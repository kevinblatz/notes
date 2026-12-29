/**
 * Backup export and import.
 *
 * A backup is a single zip archive (extension .tnbackup) holding:
 *   manifest.json   format name + version, counts, and one record per image with its SHA-256
 *   data.json       every note (including Trash), the board layout, pins and preferences, and
 *                   since format version 2 the trade journal: every entry (including Trash)
 *                   and its config; since 1.0.0 also what the window keeps in the browser's
 *                   storage: Q's memory, his check-ins, lesson notes (shared/pageStore.ts),
 *                   and the one-minute candles kept of each trading day (candles.ts)
 *   attachments/    the full-resolution images and their previews
 *
 * Import never trusts the archive: the manifest and data are schema-checked, note content and
 * journal entries are re-sanitised, archive paths are validated and never used as file names on
 * disk, and every image is checked against its recorded hash and its real file signature.
 *
 * What a backup leaves out: the earlier versions of notes (note-history.sqlite), price files and
 * decisions of Q's lab, and replay videos, which stay where they are on the disk. The copy a
 * Replace makes of what was here also names the videos linked to each trade.
 *
 * A version 1 file (made before the journal existed) still imports: it simply holds no journal.
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, rmSync, statSync, type ReadStream } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'
import yazl from 'yazl'
import { z } from 'zod'
import { collectAttachmentIds, IMAGE_NODE, sanitizeDoc, sanitizeTags, sanitizeTitle, withoutTimes } from '@shared/content'
import { normalizeLayout } from '@shared/layout'
import { isPageKey, MAX_PAGE_VALUE, type PageStore } from '@shared/pageStore'
import { newerQMark, qMarkOf, setQ, type QMark } from '@shared/qSwitch'
import { entryAttachmentIds, sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import { configOnAccounts, onAccounts, sameAccounts, Together } from '@shared/trades/together'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import type { BoardLayout, ImportMode, ImportResult, RichDoc, RichNode } from '@shared/types'
import { MAX_IMAGE_BYTES, sha256Hex, sniffImage } from './attachments'
import type { PackedDay } from './candles'
import { newRowId, SCHEMA_VERSION, type AttachmentRow, type NoteRecord } from './db'
import type { Library } from './library'
import { renameRetrying } from './rename'

export const BACKUP_FORMAT = 'trading-notes-backup'
export const BACKUP_FORMAT_VERSION = 2
export const BACKUP_EXTENSION = 'tnbackup'

const MAX_JSON_BYTES = 256 * 1024 * 1024
const MAX_ENTRIES = 200_000

const zId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const zArchivePath = z
  .string()
  .max(200)
  .regex(/^attachments\/[A-Za-z0-9_.-]+$/)
  .refine((p) => !p.includes('..'), 'path must not contain ".."')

const zManifestAttachment = z.object({
  id: zId,
  file: zArchivePath,
  preview: zArchivePath.nullable().default(null),
  mime: z.string().max(100),
  byteSize: z.number().int().nonnegative(),
  width: z.number().nullable().default(null),
  height: z.number().nullable().default(null),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  originalName: z.string().max(300).nullable().default(null),
  createdAt: z.number()
})

const zManifest = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.number().int().positive(),
  schemaVersion: z.number().int().nonnegative(),
  appVersion: z.string().max(40),
  createdAt: z.number(),
  counts: z.object({ notes: z.number(), trashed: z.number(), attachments: z.number(), pins: z.number(), entries: z.number() }).partial().default({}),
  attachments: z.array(zManifestAttachment).max(MAX_ENTRIES)
})

/** A moment in a backup, held to what a date can be: a damaged one never reaches the database, and never costs the words. */
const zMoment = z.number().transform((ms) => (Number.isFinite(ms) && ms >= 0 && ms <= 8.64e15 ? Math.trunc(ms) : Date.now()))
const zRevision = z.number().transform((n) => (Number.isSafeInteger(Math.trunc(n)) && n >= 1 ? Math.trunc(n) : 1))

const zNote = z.object({
  id: zId,
  kind: z.string().max(40).default('note'),
  title: z.string().nullable().default(null),
  content: z.unknown(),
  tags: z.array(z.string()).default([]),
  collapsed: z.boolean().default(false),
  createdAt: zMoment,
  updatedAt: zMoment,
  deletedAt: zMoment.nullable().default(null),
  trashOrigin: z.object({ rowIndex: z.number(), slot: z.number(), partnerId: z.string().nullable(), previousNoteId: z.string().nullable().optional() }).nullable().default(null),
  revision: zRevision.default(1),
  extra: z.record(z.string(), z.unknown()).default({})
})

/** The envelope of a journal entry. What its data may hold is decided by sanitizeEntryData. */
const zEntry = z.object({
  id: zId,
  revision: zRevision.default(1),
  createdAt: zMoment,
  updatedAt: zMoment,
  deletedAt: zMoment.nullable().default(null),
  data: z.record(z.string(), z.unknown())
})

const zJournal = z.object({
  entries: z.array(z.unknown()).max(MAX_ENTRIES).default([]),
  config: z.unknown().optional()
})

const zData = z.object({
  notes: z.array(z.unknown()).max(MAX_ENTRIES),
  layout: z.unknown(),
  pins: z.array(z.string()).default([]),
  preferences: z.unknown().optional(),
  // Since format version 2. Checked on its own, so a damaged journal never stops the notes from importing.
  journal: z.unknown().optional(),
  // Since 1.0.0, each checked on its own (`readPage`, `readVideos`, `readCandles`). An older version reads the file without them.
  page: z.unknown().optional(),
  videos: z.unknown().optional(),
  candles: z.unknown().optional()
})

/** A replay video linked to a trade: where it is on this PC, and how it is known again (qTradeVideoStore.ts). */
const zVideo = z.object({
  owner: zId,
  created: z.number().int().nonnegative(),
  file: z.string().max(32_767).refine(isAbsolute),
  bytes: z.number().int().positive(),
  signature: z.string().regex(/^[a-f0-9]{64}$/)
})
export type VideoLink = z.infer<typeof zVideo>

/** One trading day's candles of one contract, packed (candles.ts). Whether they are candles of that day is looked at when they are brought in. */
const zCandles = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  symbol: z.string().min(1).max(20),
  minutes: z.number().int().positive(),
  candles: z.string().max(100_000)
})

export type BackupManifest = z.infer<typeof zManifest>
type ManifestAttachment = z.infer<typeof zManifestAttachment>

export class BackupError extends Error {}

export interface ExportSummary {
  path: string
  noteCount: number
  /** Live journal entries (the box's unsent draft is not counted; it is in the file all the same). */
  entryCount: number
  attachmentCount: number
  byteSize: number
  /** Images the backup does not have whole: the file is missing here, or damaged. */
  missingFiles: number
}

/** `videos`: only for the copy a Replace makes. They name folders of his PC, and an export is a file he may take elsewhere. */
export async function exportBackup(library: Library, destPath: string, appVersion: string, videos?: VideoLink[]): Promise<ExportSummary> {
  // A picture that cannot be read costs itself, never the backup: the file is then written without it.
  const unreadable = new Set<string>()
  for (;;) {
    const failed = new PictureFailed()
    try {
      return await writeBackup(library, destPath, appVersion, videos, unreadable, failed)
    } catch (error) {
      if (failed.file === null || unreadable.has(failed.file)) throw error
      unreadable.add(failed.file)
    }
  }
}

/** Which picture's file an export stopped at, when it was one. */
class PictureFailed {
  file: string | null = null
}

async function writeBackup(library: Library, destPath: string, appVersion: string, videos: VideoLink[] | undefined, unreadable: ReadonlySet<string>, failed: PictureFailed): Promise<ExportSummary> {
  const notes = library.db.listAll()
  const entries = library.db.listAllEntries()

  const zip = new yazl.ZipFile()
  // It starts on the first picture while the next ones are still being looked at, so it can fail from here on.
  let stopped: Error | null = null
  let reading: ReadStream | null = null
  let stop = (error: Error): void => void (stopped ??= error)
  ;(zip as unknown as NodeJS.EventEmitter).on('error', (error: Error) => stop(error))
  const manifestAttachments: ManifestAttachment[] = []
  let missingFiles = 0

  for (const row of library.db.listAttachments()) {
    // Every image a note or a journal entry uses, live or trashed, and nothing else.
    if (!library.db.isAttachmentReferenced(row.id)) continue
    const file = `attachments/${row.fileName}`
    const found = unreadable.has(file) ? { is: 'missing' as const } : await library.attachments.check(row)
    if (stopped) break
    if (found.is !== 'whole') missingFiles++
    if (found.is === 'missing') continue
    // Read when its turn comes, one at a time. Images are already compressed; storing them as-is keeps export fast.
    const add = (name: string, path: string): void =>
      zip.addReadStreamLazy(name, { compress: false }, (ready) => {
        const stream = (reading = createReadStream(path))
        stream.once('error', (error) => {
          failed.file ??= name
          ;(zip as unknown as NodeJS.EventEmitter).emit('error', error)
        })
        ready(null, stream)
      })
    add(file, library.attachments.originalPath(row))
    let preview = row.previewName && existsSync(library.attachments.pathOf(row.previewName)) ? `attachments/${row.previewName}` : null
    if (preview && unreadable.has(preview)) preview = null
    if (preview && row.previewName) {
      add(preview, library.attachments.pathOf(row.previewName))
    }
    manifestAttachments.push({
      id: row.id,
      file,
      preview,
      mime: row.mime,
      // What the file is now. Of one that is no longer what was stored, the part that shows is better than nothing.
      byteSize: found.is === 'whole' ? row.byteSize : found.byteSize,
      width: row.width,
      height: row.height,
      sha256: found.is === 'whole' ? row.sha256 : found.sha256,
      originalName: row.originalName,
      createdAt: row.createdAt
    })
  }

  const live = notes.filter((n) => n.deletedAt === null).length
  const liveEntries = entries.filter(isLoggedEntry).length
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    createdAt: Date.now(),
    counts: { notes: live, trashed: notes.length - live, attachments: manifestAttachments.length, pins: library.db.getPins().length, entries: liveEntries },
    attachments: manifestAttachments
  }
  const candles = library.db.candles.all().map(({ bytes, ...day }) => ({ ...day, candles: Buffer.from(bytes).toString('base64') }))
  const data = {
    notes,
    layout: library.db.getLayout(),
    // Every pin, including those of notes in Trash, so restoring such a note later brings its pin back.
    pins: library.db.getAllPins(),
    preferences: library.getPreferences(),
    // Every entry, Trash and the box's unsent draft included.
    journal: { entries, config: library.db.getJournalConfig() },
    page: library.getPageStore(),
    ...(videos && videos.length > 0 ? { videos } : {}),
    ...(candles.length > 0 ? { candles } : {})
  }
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'manifest.json', { compress: true })
  zip.addBuffer(Buffer.from(JSON.stringify(data), 'utf8'), 'data.json', { compress: true })

  // Write beside the destination and rename at the end, so an interrupted export never
  // leaves something that looks like a complete backup.
  mkdirSync(dirname(destPath), { recursive: true })
  const partial = `${destPath}.partial`
  try {
    if (stopped) throw stopped as Error
    const broken = new Promise<never>((_resolve, reject) => {
      stop = (error) => {
        reject(error)
        ;(zip.outputStream as unknown as { destroy: (error?: Error) => void }).destroy(error)
      }
    })
    zip.end()
    await Promise.race([pipeline(zip.outputStream, createWriteStream(partial, { flush: true })), broken])
    renameRetrying(partial, destPath)
  } catch (error) {
    ;(reading as ReadStream | null)?.destroy()
    rmSync(partial, { force: true })
    throw error
  }
  return { path: destPath, noteCount: live, entryCount: liveEntries, attachmentCount: manifestAttachments.length, byteSize: statSync(destPath).size, missingFiles }
}

/** An entry that shows in the journal: not in Trash, not the box's unsent draft, and not a day's own record (it travels, uncounted). */
function isLoggedEntry(entry: Entry): boolean {
  return entry.deletedAt === null && !entry.data.draft && entry.data.kind !== 'day'
}

// ------------------------------------------------------------------ reading

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error || !zip) reject(new BackupError('This file is not a readable Trading Notes backup.'))
      else resolve(zip)
    })
  })
}

function listEntries(zip: yauzl.ZipFile): Promise<Map<string, yauzl.Entry>> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, yauzl.Entry>()
    zip.on('entry', (entry: yauzl.Entry) => {
      if (entries.size >= MAX_ENTRIES) {
        reject(new BackupError('The backup contains too many files.'))
        return
      }
      // yauzl has already rejected absolute paths, backslashes and ".." segments.
      if (!entry.fileName.endsWith('/')) entries.set(entry.fileName, entry)
      zip.readEntry()
    })
    zip.once('end', () => resolve(entries))
    zip.once('error', () => reject(new BackupError('The backup archive is damaged or contains unsafe file paths.')))
    zip.readEntry()
  })
}

function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (entry.uncompressedSize > maxBytes) {
      reject(new BackupError(`"${entry.fileName}" is larger than allowed.`))
      return
    }
    zip.openReadStream(entry, (error, stream) => {
      if (error || !stream) {
        reject(new BackupError(`Could not read "${entry.fileName}" from the backup.`))
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > maxBytes) {
          stream.destroy()
          reject(new BackupError(`"${entry.fileName}" is larger than allowed.`))
          return
        }
        chunks.push(chunk)
      })
      stream.on('end', () => resolve(Buffer.concat(chunks)))
      stream.on('error', () => reject(new BackupError(`"${entry.fileName}" in the backup is damaged.`)))
    })
  })
}

export interface BackupNote extends NoteRecord {}

/** The journal as a backup holds it. `config` is null when the file has none (a version 1 file). */
export interface BackupJournal {
  entries: Entry[]
  config: JournalConfig | null
  /**
   * true when the file should hold a journal (format 2) but its journal part cannot be read.
   * Nothing of it comes in, and a Replace keeps the journal that is here (entries, config, pictures).
   */
  unreadable: boolean
}

const UNREADABLE_JOURNAL = 'The trade journal in the backup could not be read. Your journal here is kept as it is, whichever you choose.'

/**
 * Read the journal part of data.json. Each entry is checked on its own: one that is not an
 * entry at all (no usable id, no times, data that is not an object, an id met twice) is left
 * out and counted, and what the others hold goes through the same sanitiser as every save.
 */
function readJournal(raw: unknown, formatVersion: number, warnings: string[]): BackupJournal {
  // A version 1 file was made before the journal existed; a version 2 file always holds one.
  if (raw === undefined && formatVersion < 2) return { entries: [], config: null, unreadable: false }
  const parsed = zJournal.safeParse(raw)
  if (!parsed.success) {
    warnings.push(UNREADABLE_JOURNAL)
    return { entries: [], config: null, unreadable: true }
  }
  const entries: Entry[] = []
  const seen = new Set<string>()
  let unreadable = 0
  for (const item of parsed.data.entries) {
    const entry = zEntry.safeParse(item)
    if (!entry.success || seen.has(entry.data.id) || !Number.isFinite(entry.data.createdAt) || !Number.isFinite(entry.data.updatedAt)) {
      unreadable++
      continue
    }
    seen.add(entry.data.id)
    const createdAt = Math.trunc(entry.data.createdAt)
    entries.push({
      id: entry.data.id,
      revision: Math.max(1, Math.trunc(entry.data.revision) || 1),
      createdAt,
      updatedAt: Math.trunc(entry.data.updatedAt),
      deletedAt: entry.data.deletedAt === null || !Number.isFinite(entry.data.deletedAt) ? null : Math.trunc(entry.data.deletedAt),
      data: sanitizeEntryData(entry.data.data, createdAt)
    })
  }
  if (unreadable > 0) warnings.push(`${unreadable} journal ${unreadable === 1 ? 'entry' : 'entries'} in the backup could not be read and will be skipped.`)
  const config = typeof parsed.data.config === 'object' && parsed.data.config !== null ? sanitizeJournalConfig(parsed.data.config) : null
  return { entries, config, unreadable: false }
}

function readPage(raw: unknown): PageStore {
  if (typeof raw !== 'object' || raw === null) return {}
  return Object.fromEntries(Object.entries(raw).filter((pair): pair is [string, string] => isPageKey(pair[0]) && typeof pair[1] === 'string' && pair[1].length <= MAX_PAGE_VALUE))
}

function readVideos(raw: unknown): VideoLink[] {
  return (Array.isArray(raw) ? raw.slice(0, MAX_ENTRIES) : []).flatMap((item) => {
    const video = zVideo.safeParse(item)
    return video.success ? [video.data] : []
  })
}

function readCandles(raw: unknown): PackedDay[] {
  return (Array.isArray(raw) ? raw.slice(0, MAX_ENTRIES) : []).flatMap((item) => {
    const day = zCandles.safeParse(item)
    return day.success ? [{ day: day.data.day, symbol: day.data.symbol, minutes: day.data.minutes, bytes: Buffer.from(day.data.candles, 'base64') }] : []
  })
}

export class BackupReader {
  private constructor(
    public readonly filePath: string,
    private readonly zip: yauzl.ZipFile,
    private readonly entries: Map<string, yauzl.Entry>,
    public readonly manifest: BackupManifest,
    public readonly notes: BackupNote[],
    public readonly layout: unknown,
    public readonly pins: string[],
    public readonly preferences: unknown,
    public readonly journal: BackupJournal,
    /** Q's memory, his check-ins, lesson notes and the rest of the window's own stores. Empty in a file of before 1.0.0. */
    public readonly page: PageStore,
    public readonly videos: VideoLink[],
    /** The one-minute candles kept of his trading days. */
    public readonly candles: PackedDay[],
    public readonly warnings: string[]
  ) {}

  static async open(filePath: string): Promise<BackupReader> {
    const zip = await openZip(filePath)
    try {
      const entries = await listEntries(zip)
      const manifestEntry = entries.get('manifest.json')
      const dataEntry = entries.get('data.json')
      if (!manifestEntry || !dataEntry) throw new BackupError('This file is not a Trading Notes backup (manifest.json or data.json is missing).')

      const manifestRaw = parseJson(await readEntry(zip, manifestEntry, MAX_JSON_BYTES), 'manifest.json')
      if (typeof manifestRaw === 'object' && manifestRaw !== null && (manifestRaw as { format?: unknown }).format !== BACKUP_FORMAT) {
        throw new BackupError('This file is not a Trading Notes backup.')
      }
      const manifestResult = zManifest.safeParse(manifestRaw)
      if (!manifestResult.success) throw new BackupError('The backup manifest is not valid.')
      const manifest = manifestResult.data
      if (manifest.formatVersion > BACKUP_FORMAT_VERSION) {
        throw new BackupError(
          `This backup uses format version ${manifest.formatVersion}, which is newer than this app understands (${BACKUP_FORMAT_VERSION}). Update Trading Notes to import it.`
        )
      }

      const dataResult = zData.safeParse(parseJson(await readEntry(zip, dataEntry, MAX_JSON_BYTES), 'data.json'))
      if (!dataResult.success) throw new BackupError('The backup data is not valid.')

      const warnings: string[] = []
      const notes: BackupNote[] = []
      const seen = new Set<string>()
      let unreadable = 0
      for (const raw of dataResult.data.notes) {
        const parsed = zNote.safeParse(raw)
        if (!parsed.success || seen.has(parsed.data.id)) {
          unreadable++
          continue
        }
        let content: RichDoc
        try {
          content = sanitizeDoc(parsed.data.content)
        } catch {
          unreadable++
          continue
        }
        seen.add(parsed.data.id)
        notes.push({
          id: parsed.data.id,
          kind: parsed.data.kind,
          title: sanitizeTitle(parsed.data.title),
          content,
          plainText: '',
          captions: '',
          tags: sanitizeTags(parsed.data.tags),
          collapsed: parsed.data.collapsed,
          createdAt: parsed.data.createdAt,
          updatedAt: parsed.data.updatedAt,
          deletedAt: parsed.data.deletedAt,
          revision: parsed.data.revision,
          extra: parsed.data.extra,
          trashOrigin: parsed.data.trashOrigin
        })
      }
      if (unreadable > 0) warnings.push(`${unreadable} ${unreadable === 1 ? 'note' : 'notes'} in the backup could not be read and will be skipped.`)

      const journal = readJournal(dataResult.data.journal, manifest.formatVersion, warnings)

      return new BackupReader(filePath, zip, entries, manifest, notes, dataResult.data.layout, dataResult.data.pins, dataResult.data.preferences, journal, readPage(dataResult.data.page), readVideos(dataResult.data.videos), readCandles(dataResult.data.candles), warnings)
    } catch (error) {
      zip.close()
      throw error
    }
  }

  close(): void {
    this.zip.close()
  }

  private manifestIndex(): Map<string, ManifestAttachment> {
    return new Map(this.manifest.attachments.map((a) => [a.id, a]))
  }

  /** IDs of every image the notes and the journal entries refer to, each once. */
  referencedAttachmentIds(notes: BackupNote[] = this.notes, entries: Entry[] = this.journal.entries): string[] {
    const ids = new Set<string>()
    for (const note of notes) for (const id of collectAttachmentIds(note.content)) ids.add(id)
    for (const entry of entries) for (const id of entryAttachmentIds(entry.data)) ids.add(id)
    return [...ids]
  }

  /** Referenced images that the archive cannot supply. */
  missingAttachmentIds(notes: BackupNote[] = this.notes, entries: Entry[] = this.journal.entries): string[] {
    const index = this.manifestIndex()
    return this.referencedAttachmentIds(notes, entries).filter((id) => {
      const record = index.get(id)
      return !record || !this.entries.has(record.file)
    })
  }

  /** Read and verify one image. Returns null when it is absent, damaged or not an image. */
  async readAttachment(id: string): Promise<{ record: ManifestAttachment; bytes: Buffer; preview: Buffer | null } | null> {
    const record = this.manifestIndex().get(id)
    if (!record) return null
    const entry = this.entries.get(record.file)
    if (!entry) return null
    let bytes: Buffer
    try {
      bytes = await readEntry(this.zip, entry, MAX_IMAGE_BYTES)
    } catch {
      return null
    }
    if (sha256Hex(bytes) !== record.sha256 || !sniffImage(bytes)) return null
    let preview: Buffer | null = null
    const previewEntry = record.preview ? this.entries.get(record.preview) : undefined
    if (previewEntry) {
      try {
        const candidate = await readEntry(this.zip, previewEntry, MAX_IMAGE_BYTES)
        if (sniffImage(candidate)) preview = candidate
      } catch {
        preview = null
      }
    }
    return { record, bytes, preview }
  }
}

function parseJson(buffer: Buffer, name: string): unknown {
  try {
    return JSON.parse(buffer.toString('utf8'))
  } catch {
    throw new BackupError(`${name} in the backup is not valid JSON.`)
  }
}

// ------------------------------------------------------------------ importing

function remapAttachments(doc: RichDoc, map: Map<string, string>): RichDoc {
  if (map.size === 0) return doc
  const walk = (nodes: RichNode[] | undefined): RichNode[] | undefined =>
    nodes?.map((node) => {
      if (node.type === IMAGE_NODE && typeof node.attrs?.attachmentId === 'string' && map.has(node.attrs.attachmentId)) {
        return { ...node, attrs: { ...node.attrs, attachmentId: map.get(node.attrs.attachmentId)! } }
      }
      return node.content ? { ...node, content: walk(node.content) } : node
    })
  return { type: 'doc', content: walk(doc.content) }
}

/** An entry's data with its pictures pointed at the attachments, and its links at the notes, as they were imported. */
function remapEntryData(data: EntryData, attachmentIds: Map<string, string>, noteIds: Map<string, string>): EntryData {
  if (attachmentIds.size === 0 && noteIds.size === 0) return data
  return {
    ...data,
    shots: data.shots.map((shot) => ({ ...shot, attachmentId: attachmentIds.get(shot.attachmentId) ?? shot.attachmentId })),
    noteIds: [...new Set(data.noteIds.map((id) => noteIds.get(id) ?? id))]
  }
}

/** Both sides come out of the same sanitiser, which writes every key in one fixed order, so their JSON can be compared. */
function sameEntryData(a: EntryData, b: EntryData): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** `current` followed by the items of `incoming` whose id it does not have yet: what is here already always wins. */
function uniteById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const have = new Set(current.map((item) => item.id))
  return [...current, ...incoming.filter((item) => !have.has(item.id))]
}

/**
 * The config after a merge: every list gains the backup's items it did not have, so the entries
 * that come in still find their accounts, rules and list items. Who the trader is and how the
 * tab is arranged (`profile`, `ui`) stay as they are here. A computer with no journal yet has
 * neither: there the backup's config comes in whole, or its times would be read on another clock.
 */
export function mergeJournalConfig(current: JournalConfig, incoming: JournalConfig): JournalConfig {
  return {
    ...current,
    accounts: uniteById(current.accounts, incoming.accounts),
    groups: uniteById(current.groups, incoming.groups),
    rules: uniteById(current.rules, incoming.rules),
    setups: uniteById(current.setups, incoming.setups),
    confluences: uniteById(current.confluences, incoming.confluences),
    states: uniteById(current.states, incoming.states),
    mistakes: uniteById(current.mistakes, incoming.mistakes),
    windows: uniteById(current.windows, incoming.windows),
    views: uniteById(current.views, incoming.views)
  }
}

/** A note line by line: each paragraph's words, each picture. */
function linesOf(note: NoteRecord): Array<{ type: string; words: string | null; picture: string | null; json: string }> {
  const lines: ReturnType<typeof linesOf> = []
  const walk = (nodes: RichNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      const inline = node.content?.every((child) => child.type === 'text' || child.type === 'hardBreak') ?? false
      if (node.content && !inline) walk(node.content)
      else if (inline || node.type !== 'paragraph') {
        const picture = node.type === IMAGE_NODE ? String(node.attrs?.attachmentId) + '\n' + String(node.attrs?.caption ?? '') : null
        lines.push({ type: node.type, picture, words: inline ? node.content!.map((child) => child.text ?? '\n').join('').trim() : null, json: JSON.stringify(node) })
      }
    }
  }
  walk(withoutTimes(note.content).content)
  return lines.filter((line) => line.words !== '')
}

/**
 * Whether the note here still has everything the backup's says: the same lines in the same order,
 * each the same or written on since. The backup's is then only how the note was before.
 */
function saysAll(here: NoteRecord, theirs: NoteRecord): boolean {
  if ((theirs.title ?? '') !== '' && theirs.title !== here.title) return false
  if (theirs.tags.some((tag) => !here.tags.includes(tag))) return false
  const lines = linesOf(here)
  let next = 0
  return linesOf(theirs).every((line) => {
    while (next < lines.length) {
      const mine = lines[next++]!
      if (mine.type !== line.type) continue
      if (line.picture !== null ? mine.picture === line.picture : line.words !== null ? mine.words?.startsWith(line.words) : mine.json === line.json) return true
    }
    return false
  })
}

/** The id a backup's version of something here comes in under: the same each time, so it comes in once. */
function copyIdOf(id: string, says: unknown): string {
  return `copy-${createHash('sha256').update(JSON.stringify([id, says])).digest('hex').slice(0, 32)}`
}

/**
 * The same title, words, pictures and tags. When each entry was written is not part of it: the
 * same note with its times (or without them, as an older version saved it) is not another copy.
 */
function sameWriting(a: NoteRecord, b: NoteRecord): boolean {
  return (
    (a.title ?? '') === (b.title ?? '') &&
    JSON.stringify(withoutTimes(a.content)) === JSON.stringify(withoutTimes(b.content)) &&
    JSON.stringify(a.tags) === JSON.stringify(b.tags)
  )
}

/** A name for a backup in the folder that no file has yet: of two made in one second, both stay. */
function freePath(folder: string, name: string): string {
  for (let n = 1; ; n++) {
    const path = join(folder, `${name}${n > 1 ? `-${n}` : ''}.${BACKUP_EXTENSION}`)
    if (!existsSync(path)) return path
  }
}

export function timestampForFile(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/** How often the safety copy is taken again because something was written meanwhile, before giving up with nothing changed. */
const MAX_SAFETY_TURNS = 8

export interface ImportOptions {
  appVersion: string
  /** The replay videos linked to his trades, for the copy a Replace makes of what was here. */
  videos?: () => VideoLink[]
}

/**
 * Apply an inspected backup.
 *
 * merge    Adds the backup's notes to the current collection. A note whose ID already exists
 *          keeps its writing; if the backup's version of it says something that is not in it, that
 *          version is added as a separate copy, once. One in Trash here stays there, and is told
 *          (`inTrash`). Nothing existing is removed, and preferences are untouched. Added notes
 *          go to the bottom of the board in the backup's order, keeping their side-by-side pairs.
 *          The q switch (shared/qSwitch.ts) is his choice for the note, not part of its
 *          writing: when the note is both here and in the backup, his later setting of the two
 *          holds for the note here and for the copy, if one comes in. "Off" on Monday's log
 *          here keeps an older copy of it off; "off" set later in the backup turns the note
 *          here off. Neither set: each follows its heading, as before.
 *          Journal entries: an unknown one is added; a trade, a day page and their money are never
 *          in the journal twice (shared/trades/together.ts). What the backup says besides about one
 *          that is here goes to Trash (`entriesCopied`). The journal's lists gain the backup's items
 *          they did not have; the profile and the tab's arrangement are untouched. The box holds
 *          one unsent text, so the backup's is not brought in when there is one here already.
 *
 * both     A picture of the backup whose file here is missing or damaged is put back.
 *
 * replace  Restores the collection to exactly what the backup holds: notes, Trash, layout,
 *          pins and preferences, journal entries and (when the backup has one) the journal's
 *          config. The current collection is first written to an automatic safety backup,
 *          whenever it holds a note or a journal entry, and only then replaced: what is written
 *          while the restore is at work is in the safety backup too. A backup made
 *          before the journal existed holds no entries, so none are left after it. A version 2
 *          backup whose journal cannot be read restores the notes only: the journal here (its
 *          entries, Trash, config and their pictures) is kept as it is.
 */
export async function importBackup(library: Library, reader: BackupReader, mode: ImportMode, options: ImportOptions): Promise<ImportResult> {
  const { db, attachments } = library
  const result: ImportResult = {
    ok: true, mode, added: 0, skipped: 0, copied: 0, entriesAdded: 0, entriesSkipped: 0, entriesCopied: 0, attachmentsImported: 0, missingAttachments: 0, safetyBackupPath: null,
    inTrash: { notes: [], entries: [] }
  }

  // 1. Decide which notes come in, and under which IDs.
  const noteIdMap = new Map<string, string>()
  const incoming: BackupNote[] = []
  // Notes here whose q switch the merge changes: his later setting came from the backup.
  const switches = new Map<string, QMark>()
  if (mode === 'replace') {
    incoming.push(...reader.notes)
  } else {
    for (const note of reader.notes) {
      const existing = db.getNote(note.id)
      if (!existing) {
        incoming.push(note)
        continue
      }
      // His later q setting of the two holds for the note here and for any copy of it.
      const here = qMarkOf(existing)
      const mark = newerQMark(here, qMarkOf(note))
      if (mark && (mark.on !== here?.on || mark.at !== here.at)) switches.set(existing.id, mark)
      if (sameWriting(existing, note) || saysAll(existing, note)) {
        result.skipped++
        if (existing.deletedAt !== null && note.deletedAt === null) result.inTrash.notes.push(note.id)
      } else {
        const copyId = copyIdOf(note.id, [note.title ?? '', withoutTimes(note.content), note.tags])
        if (db.getNote(copyId)) {
          result.skipped++
          continue
        }
        noteIdMap.set(note.id, copyId)
        incoming.push({ ...note, id: copyId, extra: mark ? setQ(note, mark.on, mark.at) : note.extra })
        result.copied++
      }
    }
  }

  // The same for journal entries. A Replace from a file whose journal cannot be read keeps the
  // journal here: its entries go back in as they are, with the pictures they use.
  const incomingEntries: Entry[] = []
  /** Of those, the versions of entries here that go to Trash. */
  const spares = new Set<string>()
  /** Entries here that gain something of the backup's. */
  const gains = new Map<string, EntryData>()
  const accountMap = mode === 'merge' && reader.journal.config ? sameAccounts(db.getJournalConfig().accounts, reader.journal.config.accounts) : new Map<string, string>()
  const keptEntries = mode === 'replace' && reader.journal.unreadable ? db.listAllEntries() : []
  if (mode === 'replace') {
    incomingEntries.push(...reader.journal.entries)
  } else {
    const theirs = reader.journal.entries.map((entry) => ({ ...entry, data: onAccounts(entry.data, accountMap) }))
    const here = db.listAllEntries()
    const together = new Together(here, theirs)
    const had = new Set(here.map((entry) => entry.id))
    let boxInUse = here.some((entry) => entry.deletedAt === null && entry.data.draft)
    for (const entry of theirs) {
      const isDraft = entry.deletedAt === null && entry.data.draft
      if (isDraft && boxInUse) {
        // The text here stays in the box; the backup's is still in the backup file.
        result.entriesSkipped++
        continue
      }
      const beside = together.beside(entry)
      if (beside.is === 'new') {
        if (isDraft) boxInUse = true
        incomingEntries.push(entry)
        continue
      }
      if (beside.is === 'gains') {
        gains.set(beside.id, beside.data)
        result.entriesAdded++
      } else result.entriesSkipped++
      if (beside.is === 'in trash') result.inTrash.entries.push(entry.id)
      if (beside.is === 'other' || ((beside.is === 'gains' || beside.is === 'in trash') && beside.spare)) {
        // Another computer's page of a day here goes to Trash as that page, and is not counted: its words are on the page here.
        const isPage = beside.is === 'gains' && beside.id !== entry.id
        const id = had.has(entry.id) ? copyIdOf(entry.id, { ...entry.data, loggedAt: 0 }) : entry.id
        if (db.getEntry(id)) continue
        incomingEntries.push({ ...entry, id, deletedAt: Date.now() })
        spares.add(id)
        if (!isPage) result.entriesCopied++
      }
    }
  }

  // 2. Safety copy before anything destructive, whenever there is a note or a journal entry to lose.
  let copied: string | null = null
  /** Take the copy, and again when something was written since: what is replaced is what it holds. */
  const takeSafetyCopy = async (): Promise<void> => {
    for (let turn = 0; copied !== db.collectionStamp(); turn++) {
      if (turn === MAX_SAFETY_TURNS) throw new Error('Your notes kept changing while the safety backup was made.')
      copied = db.collectionStamp()
      if (db.listAll().length === 0 && db.countEntries() === 0) continue
      const safetyPath = result.safetyBackupPath ?? freePath(library.backupDir, `before-restore-${timestampForFile(Date.now())}`)
      await exportBackup(library, safetyPath, options.appVersion, options.videos?.())
      result.safetyBackupPath = safetyPath
    }
  }
  if (mode === 'replace') await takeSafetyCopy()

  // 3. Bring image files in. Files are written first; database rows follow in one transaction.
  const attachmentIdMap = new Map<string, string>()
  const newRows: AttachmentRow[] = []
  const writtenRows: AttachmentRow[] = []
  const keepIds = new Set<string>()
  /** Pictures that are here, and whose file is not what it was. */
  const mended: AttachmentRow[] = []
  try {
    const coming = new Set(reader.referencedAttachmentIds(incoming, [...incomingEntries, ...[...gains].map(([id, data]) => ({ ...db.getEntry(id)!, data }))]))
    for (const id of new Set([...coming, ...reader.referencedAttachmentIds()])) {
      const existing = db.getAttachment(id)
      const found = existing ? await attachments.check(existing) : null
      // Everything the backup has of a picture here is here.
      if (!coming.has(id) && (!existing || found!.is === 'whole')) continue
      const loaded = await reader.readAttachment(id)
      if (!loaded) {
        if (existing && found!.is !== 'missing') {
          keepIds.add(id)
          if (mode === 'replace') newRows.push(existing)
        } else if (coming.has(id)) result.missingAttachments++
        continue
      }
      const same = existing?.sha256 === loaded.record.sha256
      if (existing && same && found!.is === 'whole') {
        keepIds.add(id)
        if (mode === 'replace') newRows.push(existing)
        continue
      }
      const mends = !!existing && (found!.is === 'missing' || (same && found!.is === 'changed'))
      if (!mends && !coming.has(id)) continue
      // Same ID but different bytes can only happen with a hand-edited archive; keep both.
      const targetId = existing && mode === 'merge' && !mends ? randomUUID() : id
      if (targetId !== id) attachmentIdMap.set(id, targetId)
      const row = attachments.store({
        id: targetId,
        bytes: loaded.bytes,
        name: loaded.record.originalName,
        width: loaded.record.width,
        height: loaded.record.height,
        preview: loaded.preview ? { bytes: loaded.preview, width: 0, height: 0 } : null,
        createdAt: loaded.record.createdAt
      })
      if (mends) mended.push(row)
      else writtenRows.push(row)
      newRows.push(row)
      keepIds.add(targetId)
      result.attachmentsImported++
    }
    for (const id of new Set(keptEntries.flatMap((e) => entryAttachmentIds(e.data)))) {
      if (keepIds.has(id)) continue
      const existing = db.getAttachment(id)
      if (!existing) continue
      keepIds.add(id)
      newRows.push(existing)
    }

    if (mode === 'replace') {
      // Pictures an earlier version of a note shows (store/history.ts) stay for as long as it is kept.
      for (const id of library.history.pictures()) {
        const existing = keepIds.has(id) ? null : db.getAttachment(id)
        if (!existing) continue
        keepIds.add(id)
        newRows.push(existing)
      }
      // Bringing the pictures in took a while. From here to the end of the transaction nothing else runs.
      await takeSafetyCopy()
    }

    // 4. One transaction for every database change.
    const oldAttachments = mode === 'replace' ? db.listAttachments() : []
    // Nothing of a journal here yet, not even its clock: the backup's setup is the only one there is.
    const newJournal = db.journalIsNew()
    db.transaction(() => {
      if (mode === 'replace') db.clearCollection()
      for (const row of newRows) if (!db.getAttachment(row.id)) db.insertAttachment(row)
      if (mode === 'merge') for (const row of mended) db.mendAttachment(row)
      for (const note of incoming) {
        db.insertImportedNote({ ...note, content: remapAttachments(note.content, attachmentIdMap) })
      }
      for (const [id, mark] of switches) db.setNoteQ(id, mark)
      for (const entry of incomingEntries) {
        // A trade of a file that is here already is never a second one (db.ts): it is counted with the ones he has.
        const became = db.insertImportedEntry({ ...entry, data: remapEntryData(entry.data, attachmentIdMap, noteIdMap) })
        if (spares.has(entry.id)) continue
        if (became === 'trash') result.entriesCopied++
        if (became === 'in') result.entriesAdded++
        else result.entriesSkipped++
      }
      for (const [id, data] of gains) db.gainFromBackup(id, remapEntryData(data, attachmentIdMap, noteIdMap))
      for (const entry of keptEntries) db.insertImportedEntry(entry)
      // What the market did is the same in both: the days here stay, also at a Replace, and the backup's come beside them.
      db.candles.bringIn(reader.candles, reader.manifest.createdAt)
      if (reader.journal.config) {
        db.replaceJournalConfig(mode === 'replace' || newJournal ? reader.journal.config : mergeJournalConfig(db.getJournalConfig(), configOnAccounts(reader.journal.config, accountMap)))
      }

      const addedLive = new Set(incoming.filter((n) => n.deletedAt === null).map((n) => n.id))
      const backupLayout = normalizeLayout(reader.layout, reader.notes.filter((n) => n.deletedAt === null).map((n) => n.id), newRowId)
      const mapped: BoardLayout = {
        rows: backupLayout.rows
          .map((row) => ({ id: newRowId(), notes: row.notes.map((id) => noteIdMap.get(id) ?? id).filter((id) => addedLive.has(id)) }))
          .filter((row) => row.notes.length > 0)
      }
      const incomingIds = new Set(incoming.map((n) => n.id))
      if (mode === 'replace') {
        db.replaceLayout(mapped)
        db.importPins(reader.pins)
        if (reader.preferences !== undefined) library.setPreferences(reader.preferences)
      } else {
        const current = db.getLayout([...addedLive])
        db.replaceLayout({ rows: [...current.rows, ...mapped.rows] })
        const addedPins = reader.pins.map((id) => noteIdMap.get(id) ?? id).filter((id) => incomingIds.has(id))
        db.importPins([...db.getAllPins(), ...addedPins])
      }
    })

    // 5. After a restore, drop image files the restored collection no longer uses.
    for (const old of oldAttachments) {
      if (keepIds.has(old.id)) continue
      try {
        attachments.remove(old)
      } catch {
        // Held by another program: the notes are in place, and the file is only left over.
      }
    }
    result.added = incoming.length - result.copied
    if (Object.keys(reader.page).length > 0) result.page = reader.page
    return result
  } catch (error) {
    // The transaction rolled back; remove image files written for it that nothing references.
    for (const row of writtenRows) if (!db.getAttachment(row.id)) attachments.remove(row)
    throw error
  }
}

export interface InspectSummary {
  fileName: string
  createdAt: number
  appVersion: string
  noteCount: number
  trashedCount: number
  /** Journal entries in the backup that show in the journal (not in Trash, not the box's unsent draft). */
  entryCount: number
  trashedEntryCount: number
  attachmentCount: number
  pinCount: number
  missingAttachments: number
  overlappingNotes: number
  /** Journal entries in the backup whose ID already exists in the current collection. */
  overlappingEntries: number
  warnings: string[]
  currentNoteCount: number
  /** Journal entries here now, counted the same way as `entryCount`. */
  currentEntryCount: number
}

/** "1.10.0" after "1.9.2"; false for anything that is not such a number. */
function isNewer(version: string, than: string): boolean {
  const parts = (text: string): number[] | null => (/^\d+\.\d+\.\d+/.test(text) ? text.split(/[.-]/).slice(0, 3).map(Number) : null)
  const [a, b] = [parts(version), parts(than)]
  const at = a && b ? a.findIndex((part, index) => part !== b[index]) : -1
  return at >= 0 && a![at]! > b![at]!
}

export function summarize(library: Library, reader: BackupReader, appVersion?: string): InspectSummary {
  const live = reader.notes.filter((n) => n.deletedAt === null)
  const missingInNotes = reader.missingAttachmentIds(reader.notes, [])
  const missingInEntries = reader.missingAttachmentIds([], reader.journal.entries).filter((id) => !missingInNotes.includes(id))
  const warnings = [...reader.warnings]
  if (appVersion && isNewer(reader.manifest.appVersion, appVersion)) {
    warnings.push(`This backup was made with a newer version of the app (${reader.manifest.appVersion}). Update this one first: what it does not know yet may not come in.`)
  }
  if (missingInNotes.length > 0) {
    const missing = missingInNotes.length
    warnings.push(`${missing} ${missing === 1 ? 'image is' : 'images are'} referenced by notes but missing from the backup. Those notes will import with an empty image placeholder.`)
  }
  if (missingInEntries.length > 0) {
    const missing = missingInEntries.length
    warnings.push(`${missing} ${missing === 1 ? 'picture of a journal entry is' : 'pictures of journal entries are'} missing from the backup. Those entries will import with an empty picture placeholder.`)
  }
  // A file with no journal (made before the journal existed): Replace restores exactly what a
  // backup holds, so say what that means here. A journal that could not be read is kept by
  // Replace, and the reader's one line already says so.
  if (!reader.journal.unreadable && reader.journal.config === null && reader.journal.entries.length === 0 && library.db.countEntries() > 0) {
    warnings.push(
      reader.manifest.formatVersion < 2
        ? 'This backup was made before the trade journal existed, so it holds no journal entries. Replace would leave the journal empty; Add to my notes keeps the entries you have.'
        : 'Replace would leave the journal empty; Add to my notes keeps the entries you have.'
    )
  }
  const loggedEntries = reader.journal.entries.filter(isLoggedEntry)
  const currentEntryCount = library.db.listLiveEntries().filter(isLoggedEntry).length
  return {
    fileName: basename(reader.filePath),
    createdAt: reader.manifest.createdAt,
    appVersion: reader.manifest.appVersion,
    noteCount: live.length,
    trashedCount: reader.notes.length - live.length,
    entryCount: loggedEntries.length,
    trashedEntryCount: reader.journal.entries.filter((e) => e.deletedAt !== null).length,
    attachmentCount: reader.manifest.attachments.length,
    pinCount: reader.pins.filter((id) => live.some((n) => n.id === id)).length,
    missingAttachments: missingInNotes.length + missingInEntries.length,
    overlappingNotes: reader.notes.filter((n) => library.db.getNote(n.id) !== null).length,
    overlappingEntries: reader.journal.entries.filter((e) => library.db.getEntry(e.id) !== null).length,
    warnings,
    currentNoteCount: library.db.countLive(),
    currentEntryCount
  }
}
