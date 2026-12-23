/**
 * The upgrade safety copy, and the way back to it.
 *
 * What a profile holds (the folder Electron calls userData: %APPDATA%\Trading Notes):
 *   library\notes.db          notes, board, pins, Trash, the trade journal (entries and config) and
 *                             every setting row (preferences, with the words he added to the
 *                             dictionary; window, session, journal, journalHome, journalWords,
 *                             orphanedAttachments, dailyBanner, saidMarks, saidTypedNotice,
 *                             fundedEntries, fundedParts, times.<note id>). Schema 2 since 0.2.0:
 *                             0.6.x, Q 0.8.1 and 0.9.0 all write schema 2, so the database's own copy
 *                             before a migration (db.ts) does not run for this upgrade.
 *   library\attachments\      his screenshots. Written once and never changed in place.
 *   library\attachments-small\  small copies of them for cards and tiles, made again when missing.
 *                             Not copied.
 *   library\backups\          safety copies (before a restore, before a migration, and these).
 *   library\bias-cache.json   the News tab's saved copy of public headlines, calendar and delayed
 *                             prices: nothing of his, fetched again by itself. Not copied.
 *   Local Storage\            Chromium's store for the page: Q's memory and chat (tn.q.coach.1),
 *                             check-ins (tn.q.behavior.1) and how each first compared with its page
 *                             (tn.q.behavior.seen.1), recorder, replay and voice settings, study
 *                             notes, and since 0.3.0 the day write-up drafts (tn.day.draft.<day>;
 *                             the Funded calendar's: tn.day.draft.funded.<day>),
 *                             the News section and contract, and the chart's refusals.
 *   IndexedDB\                Q's research store (trading-notes.research.1: price sets, Decisions and
 *                             their chart frames) and the picture-match index (trading-notes.q-visual.1).
 *   q-provider.json           Q's AI engine, with an OpenAI key encrypted by Windows when 0.8.1 had one.
 *   trade-videos.sqlite       links from his trades to his own video files.
 *   q-replay-location.json    the folder he chose for replays, when not the default.
 *   Q Replays\                the replay videos (up to 50 GB): listed, never copied.
 *   last-run-version.json     the version and the build of it that last ran here (this file), and
 *                             the size and time of notes.db when that version last closed it.
 * The rest is Chromium's own (caches, GPU caches, cookies, Session Storage, WebStorage's quota
 * bookkeeping): nothing he wrote. A .tnbackup holds notes.db's notes, journal and settings and the
 * pictures only. 0.6.x (checked at 0.6.1, fdae72c) wrote only library\ itself: no Q stores; its
 * Local Storage held the day write-up drafts, the News choices and the chart's refusals.
 *
 * The first time a version starts on a profile another version last ran (or another build of the
 * same version: the number may stand still while the app changes), or one from before this
 * copy existed (0.8.1 and 0.6.x recorded no version: "before 0.9.0"), `prepareProfile` copies all
 * of it except the pictures and the videos, before the notes database is opened and before the
 * window loads, into library\backups\upgrade-<from>-to-<to>-<time>\, laid out as in the profile,
 * with a manifest.json (every file with its size and SHA-256, the videos by name and size) and a
 * READ ME.txt that says how to put it back by hand. A folder over the size limit is left in place
 * and named in the manifest instead, so a start never waits long. Three are kept: the newest, but
 * a copy made again for the same update never pushes out the first one (`pruneCopies`). Copies are
 * ordered by a number each one takes, not by the clock, which can be wrong.
 *
 * An older version that runs here after this one (he went back to 0.8.1, then forward again)
 * writes no version of its own, so the record would still name this one. What gives it away is
 * the session row in notes.db: each start of this version writes its version there (index.ts), and
 * an older version's start drops it (its setSession keeps only the fields it knows). That row is
 * read from a copy of notes.db in a scratch folder, and only when notes.db changed since this
 * version last closed it (`markClosed` notes its size and time at a quit, and when Windows ends the
 * session) or when there is no such note (a crash, or a kill by an installer or Task Manager). Then
 * the start copies again ("another version → 0.9.0"), and a restore asked for before that other
 * version ran is not done.
 *
 * A restore asked for in Settings is done at the next start, at the same moment: the copy is
 * checked file by file first, what is there is copied aside (a "before-restore" copy, so the
 * restore can be undone), the copy's files are written beside the live ones, and only then are
 * they swapped in, each step written down so a start cut short by a crash finishes or undoes it.
 * A restore that stops halfway and cannot be put back at once stays written down: the start says
 * so (`halfway`), the app does not open the profile (index.ts), and the next start puts it back.
 *
 * Deliberately free of any `electron` import: the unit tests drive it on made-up profiles.
 */
import { createHash } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync
} from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import {
  capitalized,
  type CloudKept,
  COPY_ITEM_IDS,
  COPY_ITEM_LABELS,
  type CopyAtStart,
  type CopyCounts,
  type CopyItemId,
  type CopyKind,
  type CopyOccasion,
  type NotesDamage,
  type RestoreReport,
  type UpgradeCopy,
  type UpgradeCopyItem
} from '@shared/upgrade'
import { isMac, systemName } from '@shared/platform'
import { timestampForFile } from './backup'
import { SCHEMA_VERSION } from './db'
import type { Library } from './library'
import { damageOf, schemaInHeader } from './notesCheck'
import { plainError as plainWords } from './plainError'

const MiB = 1024 * 1024

/** Beside the library, in the profile folder: the version that last ran here. Read before anything opens. */
export const LAST_RUN_FILE = 'last-run-version.json'
export const COPY_FORMAT = 'trading-notes-upgrade-copy'
export const COPY_FORMAT_VERSION = 1
/** Upgrade copies kept, and before-restore copies kept: three of each. */
export const KEEP_COPIES = 3
/**
 * A folder bigger than this is not copied at start-up; it stays where it is and the manifest says
 * so. Copying 512 MB takes a few seconds on a slow disk and under one on most.
 */
export const FOLDER_LIMIT_BYTES = 512 * MiB
/** In the backups folder while a restore is asked for or under way. */
export const RESTORE_REQUEST_FILE = 'restore-request.json'
const MANIFEST = 'manifest.json'
const READ_ME = 'READ ME.txt'
/** A copy's files written beside the live ones before they are swapped in. */
const STAGED = '.tn-new'
/** What a restore swapped out, until the restore is done (its copy is in the before-restore folder). */
const REPLACED = '.tn-old'
/** A restore that failed twice is not tried a third time: the profile stays as it was. */
const MAX_RESTORE_ATTEMPTS = 2
/** In the backups folder: where a copy of notes.db is read (`sessionWriter`). His own file is never opened here. */
const READING = '.tn-read'
/**
 * The undo of a restore that stopped halfway is tried again after these pauses: a virus scan or
 * the search indexer can hold a file just written for a few seconds.
 */
const UNDO_PAUSES_MS = [1000, 3000] as const

type ItemKind = 'database' | 'folder' | 'file'
interface ItemSpec {
  id: CopyItemId
  /** Under the profile folder, with "/" between parts (in manifests too). */
  path: string
  kind: ItemKind
}

const ITEMS: Record<CopyItemId, ItemSpec> = {
  notes: { id: 'notes', path: 'library/notes.db', kind: 'database' },
  localStorage: { id: 'localStorage', path: 'Local Storage', kind: 'folder' },
  indexedDB: { id: 'indexedDB', path: 'IndexedDB', kind: 'folder' },
  provider: { id: 'provider', path: 'q-provider.json', kind: 'file' },
  videoLinks: { id: 'videoLinks', path: 'trade-videos.sqlite', kind: 'database' },
  replayFolder: { id: 'replayFolder', path: 'q-replay-location.json', kind: 'file' }
}
const SPECS: ItemSpec[] = COPY_ITEM_IDS.map((id) => ITEMS[id])
/** The files SQLite keeps beside a database. The write-ahead and rollback files hold data; the shared-memory index is rebuilt. */
const SIDECARS = ['-wal', '-shm', '-journal'] as const
const DATA_SIDECARS = ['-wal', '-journal'] as const

/** "upgrade-0.8.1-to-0.9.0-2026-12-15_093012", "before-restore-2026-12-15_094501-2", "daily-2026-12-16_080211". */
const COPY_NAME = /^(?:upgrade-[A-Za-z0-9._-]+-to-[A-Za-z0-9._-]+|before-restore|daily)-\d{4}-\d{2}-\d{2}_\d{6}(?:-\d+)?$/
/** Folders in the backups folder that hold a damaged notes file as it was found (recover.ts). */
export const DAMAGED_PREFIX = 'damaged-'
/** A replay segment as qReplayStore.ts names it: the name is its index. */
const SEGMENT = /^q-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}-\d{13}-(?:webm|vp8|vp9|h264)-(?:partial|\d{13}-[a-f0-9]{32})\.webm$/
/** Videos named in a manifest at most; the count and the size cover all of them. */
const MAX_LISTED_RECORDINGS = 100_000

// ------------------------------------------------------------------ manifest

const zRelPath = z
  .string()
  .min(1)
  .max(400)
  .refine((path) => !isAbsolute(path) && !path.includes('\\') && !path.includes(':') && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'))

const zManifest = z.object({
  format: z.literal(COPY_FORMAT),
  formatVersion: z.number().int().positive(),
  /** 'daily' since 1.0.0: an older version leaves such a copy alone, and does not list it. */
  kind: z.enum(['upgrade', 'before-restore', 'daily']),
  /**
   * The order copies were made in: each takes one more than the highest there. The clock can be
   * wrong (a PC whose clock reset), so retention and the list go by this, not by `createdAt`.
   */
  seq: z.number().int().positive().optional(),
  /** An update's copy: why it was made (shared/upgrade.ts `CopyOccasion`). Missing: 'first'. */
  occasion: z.enum(['first', 'returned', 'late']).optional(),
  from: z.string().max(80).nullable(),
  to: z.string().max(80),
  /** The build of `to` it was made for. From one build of a version to the next, `from` and `to` are the same. */
  build: z.string().max(80).optional(),
  createdAt: z.number(),
  limitBytes: z.number().nullable(),
  items: z.array(
    z.object({
      id: z.enum(COPY_ITEM_IDS),
      path: z.string().max(200),
      state: z.enum(['copied', 'skipped', 'absent']),
      bytes: z.number().int().nonnegative(),
      files: z.number().int().nonnegative(),
      note: z.string().max(600).nullable()
    })
  ),
  /** `mtimeMs`: when the file it was copied from was last written (a daily copy; the next one takes over what has not changed since). */
  files: z.array(z.object({ path: zRelPath, bytes: z.number().int().nonnegative(), sha256: z.string().regex(/^[a-f0-9]{64}$/), mtimeMs: z.number().optional() })).max(500_000),
  /** What its notes hold, counted when it was made and checked (a daily copy). */
  counts: z.object({ notes: z.number().int().nonnegative(), trades: z.number().int().nonnegative() }).optional(),
  /** A daily copy the running app made: Q's stores are not in it. */
  running: z.boolean().optional(),
  pictures: z.object({ folder: z.string(), files: z.number().int().nonnegative(), bytes: z.number().nonnegative(), note: z.string().nullable() }),
  recordings: z.object({
    folder: z.string().nullable(),
    count: z.number().int().nonnegative(),
    bytes: z.number().nonnegative(),
    files: z.array(z.object({ name: z.string(), bytes: z.number().nonnegative() })),
    note: z.string().nullable()
  })
})

export type CopyManifest = z.infer<typeof zManifest>
type ManifestItem = CopyManifest['items'][number]
type ManifestFile = CopyManifest['files'][number]

export interface StoredCopy {
  name: string
  dir: string
  manifest: CopyManifest
}

// ------------------------------------------------------------------ small helpers

export const backupDirOf = (profile: string): string => join(profile, 'library', 'backups')

/** A "/" path under `root`, in this computer's own form. */
export const under = (root: string, path: string): string => join(root, ...path.split('/'))

const sizeText = (bytes: number): string => (bytes < MiB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${Math.round(bytes / MiB)} MB`)

const exists = (path: string): boolean => {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/** Wait without a timer: everything here runs before the app is ready, in one go. */
const pause = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Plain words for the usual reasons a copy cannot be written. */
export function copyError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENOSPC') return 'The disk is full.'
  if (code === 'EACCES' || code === 'EPERM') return `${systemName(process.platform)} did not allow the copy to be written in the notes folder.`
  if (code === 'EBUSY') return 'Another program is using a file in the notes folder.'
  if (code === 'EEXIST' || code === 'ENOTDIR') return 'Something that is not a folder is in the way of the backups folder.'
  if (code === 'EROFS') return 'The notes folder is on a drive that cannot be written to.'
  return plainWords(error)
}

/** The same reason inside brackets in a longer sentence: "(the disk is full)", without its own full stop. */
export const inBrackets = (error: unknown): string => copyError(error).replace(/\.$/, '')

/** Windows can hold a file that was just written (a virus scan, the search indexer) for a moment: try again then. */
export function renameRetrying(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 20 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw error
      pause(50)
    }
  }
}

export const holdsBytes = (path: string): boolean => {
  try {
    return statSync(path).size > 0
  } catch {
    return false
  }
}

export const remove = (path: string): void => rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })

function writeAtomically(file: string, text: string, mode?: number): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, text, { mode })
  try {
    try {
      renameRetrying(temp, file)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      // A file Windows marks read-only cannot be replaced until the mark is taken off.
      if ((code !== 'EPERM' && code !== 'EACCES') || !exists(file)) throw error
      chmodSync(file, 0o666)
      renameRetrying(temp, file)
    }
  } catch (error) {
    try {
      rmSync(temp, { force: true })
    } catch {
      // A leftover temporary file is harmless.
    }
    throw error
  }
}

const CHUNK = MiB

/**
 * Copy one file, reading it once: its size and SHA-256 come from the bytes written. `durable`:
 * on disk when this returns, for a restore, which replaces live files with it. The start-up copy
 * leaves the flush to Windows: his own files are only read, so they stay as they were either way,
 * and a flush per file would make a start with many small files wait.
 *
 * The copy has the file's own permissions off Windows: Q's key file and the links to his videos
 * are readable by him alone (0600), and so are their copies, and the files a restore puts back.
 * On Windows the mode holds only the read-only mark, which a copy does not take on.
 */
export function copyHashed(source: string, target: string, durable = false): { bytes: number; sha256: string } {
  mkdirSync(dirname(target), { recursive: true })
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(CHUNK)
  const input = openSync(source, 'r')
  let output: number | null = null
  try {
    output = openSync(target, 'wx', process.platform === 'win32' ? 0o666 : fstatSync(input).mode & 0o777)
    let bytes = 0
    for (;;) {
      const read = readSync(input, buffer, 0, CHUNK, null)
      if (read === 0) break
      hash.update(buffer.subarray(0, read))
      let written = 0
      while (written < read) written += writeSync(output, buffer, written, read - written)
      bytes += read
    }
    if (durable) fsyncSync(output)
    return { bytes, sha256: hash.digest('hex') }
  } finally {
    closeSync(input)
    if (output !== null) closeSync(output)
  }
}

function hashFile(path: string): { bytes: number; sha256: string } {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(CHUNK)
  const input = openSync(path, 'r')
  try {
    let bytes = 0
    for (;;) {
      const read = readSync(input, buffer, 0, CHUNK, null)
      if (read === 0) break
      hash.update(buffer.subarray(0, read))
      bytes += read
    }
    return { bytes, sha256: hash.digest('hex') }
  } finally {
    closeSync(input)
  }
}

/** Every file under a folder, as "/" paths relative to it, in a fixed order. Links and devices are not Chromium's and are left alone. */
function walk(root: string): Array<{ rel: string; bytes: number }> {
  const found: Array<{ rel: string; bytes: number }> = []
  const visit = (dir: string, rel: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) visit(join(dir, entry.name), child)
      else if (entry.isFile()) found.push({ rel: child, bytes: statSync(join(dir, entry.name)).size })
    }
  }
  visit(root, '')
  return found.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
}

/**
 * Fold everything committed into the database file itself (a WAL checkpoint), so the file alone
 * holds it; reading the schema first also rolls back a transaction a crash left half done. False
 * when the file cannot be opened as a database.
 *
 * Only ever run on a COPY: SQLite deletes the write-ahead file beside a file it cannot read as a
 * database when it closes it, so his own database is never opened here.
 */
function checkpoint(file: string): boolean {
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(file)
    db.prepare('SELECT count(*) FROM sqlite_master').get()
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
    return true
  } catch {
    return false
  } finally {
    try {
      db?.close()
    } catch {
      // Closing is best effort; the copy below reads whatever is on disk.
    }
  }
}

// ------------------------------------------------------------------ the version that last ran

const zLastRun = z.object({
  version: z.string().regex(/^[A-Za-z0-9._+-]{1,40}$/),
  /** Which build of that version (electron.vite.config.mts). 0.9.0 wrote none. */
  build: z.string().max(80).optional(),
  at: z.number().optional(),
  /** notes.db as this version left it at its last clean quit. Null while a run is under way, and after a crash. */
  closed: z.object({ bytes: z.number().int().nonnegative(), mtimeMs: z.number() }).nullable().optional(),
  /**
   * This version ran without its safety copy: it could not be made, and he chose "Start without
   * the copy". The next start makes it, named from `from` (the version before, as the copy would
   * have been), and says it was made after this version had run.
   */
  uncopied: z.object({ from: z.string().max(80).nullable() }).nullable().optional()
})
type LastRun = z.infer<typeof zLastRun>

function readLastRunRecord(profile: string): LastRun | null {
  try {
    const parsed = zLastRun.safeParse(JSON.parse(readFileSync(join(profile, LAST_RUN_FILE), 'utf8')))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** The version that last ran on this profile, or null: a new profile, or one from before 0.9.0, which recorded none. */
export function readLastRun(profile: string): string | null {
  return readLastRunRecord(profile)?.version ?? null
}

/** At start-up: this version runs here now. A stamp of the last clean close goes: from now on this run writes notes.db. */
export function writeLastRun(profile: string, version: string, now: number, build?: string): void {
  writeAtomically(join(profile, LAST_RUN_FILE), `${JSON.stringify({ version, build, at: now, closed: null })}\n`)
}

/**
 * He starts this version although its safety copy could not be made ("Start without the copy",
 * index.ts). Written down, so the next start makes the copy and says it was made after this
 * version ran: it then holds what this version changed too. `from` is the version the copy would
 * have been named from.
 */
export function startedWithoutCopy(profile: string, version: string, from: string | null, now: number, build?: string): void {
  writeAtomically(join(profile, LAST_RUN_FILE), `${JSON.stringify({ version, build, at: now, closed: null, uncopied: { from } })}\n`)
}

export const notesFile = (profile: string): string => under(profile, ITEMS.notes.path)
/** Where a copy has it. */
export const notesFileIn = (copy: StoredCopy): string => under(copy.dir, ITEMS.notes.path)
/** A write-ahead or rollback file with something in it beside notes.db: it was not closed cleanly, or it is open. */
const notesOpen = (profile: string): boolean => DATA_SIDECARS.some((suffix) => holdsBytes(notesFile(profile) + suffix))

/**
 * Once the notes database is closed (a quit), or checkpointed when Windows ends the session (a
 * shutdown or a sign-out, when no quit comes): write down its size and time, so the next start can
 * see at a glance that nothing wrote it in between. Not after a start whose copy failed: the next
 * start makes the copy anyway.
 */
export function markClosed(profile: string, version: string, report: StartReport): void {
  if (report.atStart.state === 'failed') return
  const record = readLastRunRecord(profile)
  if (record?.version !== version || notesOpen(profile)) return
  let stat
  try {
    stat = statSync(notesFile(profile))
  } catch {
    return
  }
  writeAtomically(join(profile, LAST_RUN_FILE), `${JSON.stringify({ ...record, closed: { bytes: stat.size, mtimeMs: stat.mtimeMs } })}\n`)
}

/** Whether notes.db was written after this version last closed it. */
function changedSinceClosed(profile: string, closed: NonNullable<LastRun['closed']>): boolean {
  if (notesOpen(profile)) return true
  try {
    const stat = statSync(notesFile(profile))
    return stat.size !== closed.bytes || stat.mtimeMs !== closed.mtimeMs
  } catch {
    return true
  }
}

/**
 * Who opened the notes last: the version this app writes into the session row at each start
 * (index.ts, `StoredSession.writer`), which an older version's start drops, as its setSession keeps
 * only the fields it knows. null: none is there (or there are no notes). undefined: it could not be
 * read. Read from a copy in a scratch folder, write-ahead file and all: his own database is never
 * opened here.
 */
export function sessionWriter(profile: string): string | null | undefined {
  if (!exists(notesFile(profile))) return null
  let writer: string | null = null
  try {
    withFoldedNotes(profile, (file) => {
      const db = new DatabaseSync(file)
      try {
        const row = db.prepare(`SELECT value_json FROM settings WHERE key = 'session'`).get() as { value_json?: unknown } | undefined
        const named = typeof row?.value_json === 'string' ? (JSON.parse(row.value_json) as { writer?: unknown } | null)?.writer : null
        writer = typeof named === 'string' ? named : null
      } finally {
        db.close()
      }
    })
    return writer
  } catch {
    return undefined
  }
}

/**
 * notes.db with what a crash left beside it, both copied into a scratch folder where SQLite can
 * fold them together: `use` gets that copy, and it is gone when this returns.
 */
export function withFoldedNotes(profile: string, use: (file: string) => void): void {
  const scratch = join(backupDirOf(profile), READING)
  try {
    remove(scratch)
    for (const path of databaseFiles(profile, ITEMS.notes)) copyHashed(under(profile, path), join(scratch, basename(path)))
    use(join(scratch, basename(notesFile(profile))))
  } finally {
    try {
      remove(scratch)
    } catch {
      // Removed at the next read.
    }
  }
}

/** What is wrong with his notes file, or null (notesCheck.ts). Reads it, and changes nothing. */
export function notesDamage(profile: string): NotesDamage | null {
  return damageOf(
    join(profile, 'library'),
    () => listCopies(profile).some((copy) => copy.manifest.items.some((item) => item.id === 'notes' && item.state === 'copied')),
    (read) => withFoldedNotes(profile, read)
  )
}

/**
 * Whether something other than the version in `record` wrote the notes since it last ran here: an
 * older version (0.8.1, 0.6.x), which writes no version of its own. The stamp of the last clean
 * close settles it at a glance when notes.db has not changed since; otherwise the session row says
 * who opened the notes last. When it cannot be read, a stamp that no longer matches counts, and
 * with no stamp there is nothing to tell by.
 */
function writtenElsewhere(profile: string, record: LastRun): boolean {
  if (record.closed && !changedSinceClosed(profile, record.closed)) return false
  const writer = sessionWriter(profile)
  if (writer === undefined) return !!record.closed
  return writer !== record.version
}

/** Whether there is anything of his here at all. A new install has nothing to copy. */
export function profileHasData(profile: string): boolean {
  return exists(join(profile, 'library')) || SPECS.some((spec) => exists(under(profile, spec.path)))
}

// ------------------------------------------------------------------ making a copy

export interface CopyOptions {
  profile: string
  kind: CopyKind
  from: string | null
  to: string
  /** The build of `to`. */
  build?: string
  now: number
  /** An update's copy: why it is made. 'first' when not said. */
  occasion?: CopyOccasion
  /** A folder bigger than this is named in the manifest, not copied. Infinity for a copy that must hold everything. */
  limitBytes?: number
  /** Only these things (the copy made before a restore holds what that restore replaces). */
  only?: readonly CopyItemId[]
  /**
   * A daily copy: the last one. A file of Q's stores that has not been written since is taken over
   * from it (a hard link: no reading, no room) instead of being copied again. Null copies it all.
   */
  previous?: StoredCopy | null
  /**
   * A daily copy made while the app runs: notes.db as the database itself wrote it out just now,
   * moved into the copy. Chromium has its folders open then, so they are left to the next copy
   * made at a start; Q's memory is in notes.db as well (library.ts `savePageStore`).
   */
  running?: { notes: string }
  /** Looks the copied notes.db over before the copy counts; throws when it is not good. */
  check?: (notes: string) => CopyCounts
}

const versionPart = (version: string): string => version.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 40) || 'unknown'

function copyNameFor(kind: CopyKind, from: string | null, to: string, now: number): string {
  const stamp = timestampForFile(now)
  if (kind !== 'upgrade') return `${kind}-${stamp}`
  return `upgrade-${from === null ? `before-${versionPart(to)}` : versionPart(from)}-to-${versionPart(to)}-${stamp}`
}

/** A name nothing in the backups folder has yet (two copies in one second get "-2"). */
function freeName(backups: string, wanted: string): string {
  let name = wanted
  for (let n = 2; exists(join(backups, name)) || exists(join(backups, `${name}.partial`)); n++) name = `${wanted}-${n}`
  return name
}

/**
 * Remove what copies cut short left (a start killed part way: ".partial" folders this app named).
 * Never complete, so never one to keep; on a nearly full disk their room is what the next copy needs.
 */
function clearPartials(backups: string): void {
  let entries: string[]
  try {
    entries = readdirSync(backups)
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.endsWith('.partial') || !COPY_NAME.test(entry.slice(0, -'.partial'.length))) continue
    try {
      remove(join(backups, entry))
    } catch {
      // Tried again before the next copy.
    }
  }
}

/** The files of an SQLite database that hold data: the file, and its write-ahead or rollback file when one has bytes in it. */
function databaseFiles(profile: string, spec: ItemSpec): string[] {
  return [spec.path, ...DATA_SIDECARS.map((suffix) => spec.path + suffix).filter((path) => holdsBytes(under(profile, path)))]
}

function copyItem(spec: ItemSpec, profile: string, into: string, limit: number, options: CopyOptions, files: ManifestFile[]): ManifestItem {
  const durable = options.kind === 'before-restore'
  const source = under(profile, spec.path)
  const item = (state: ManifestItem['state'], bytes: number, count: number, note: string | null = null): ManifestItem => ({
    id: spec.id,
    path: spec.path,
    state,
    bytes,
    files: count,
    note
  })
  if (options.running && spec.id === 'notes') {
    mkdirSync(dirname(under(into, spec.path)), { recursive: true })
    renameRetrying(options.running.notes, under(into, spec.path))
    const written = hashFile(under(into, spec.path))
    files.push({ path: spec.path, ...written })
    return item('copied', written.bytes, 1)
  }
  let stat
  try {
    stat = lstatSync(source)
  } catch {
    return item('absent', 0, 0)
  }
  if (options.running && spec.kind === 'folder') return item('skipped', 0, 0, 'Not copied: it is in use while the app runs. The copy made at the next start has it.')
  if (spec.kind === 'folder') {
    if (!stat.isDirectory()) return item('skipped', 0, 0, 'Not copied: something that is not a folder has its name.')
    const found = walk(source).map((file) => ({ ...file, same: unchangedSince(options.previous, `${spec.path}/${file.rel}`, under(source, file.rel)) }))
    // What the last copy has already costs no room and no time.
    const total = found.reduce((sum, file) => sum + (file.same ? 0 : file.bytes), 0)
    if (total > limit) {
      return item('skipped', total, found.length, `Not copied: at ${sizeText(total)} it is over the ${sizeText(limit)} a copy made at start-up may take. It is still in place, unchanged.`)
    }
    let bytes = 0
    for (const file of found) {
      const path = `${spec.path}/${file.rel}`
      if (file.same && linked(under(options.previous!.dir, path), under(into, path))) {
        files.push(file.same)
        bytes += file.same.bytes
        continue
      }
      const mtimeMs = options.kind === 'daily' ? statSync(under(source, file.rel)).mtimeMs : undefined
      const copied = copyHashed(under(source, file.rel), under(into, path), durable)
      files.push({ path, ...copied, ...(mtimeMs === undefined ? {} : { mtimeMs }) })
      bytes += copied.bytes
    }
    return item('copied', bytes, found.length)
  }
  if (!stat.isFile()) return item('skipped', 0, 0, 'Not copied: something that is not a file has its name.')
  const names = spec.kind === 'database' ? databaseFiles(profile, spec) : [spec.path]
  // A database with a write-ahead or rollback file beside it (a start after a crash): the files
  // are copied to a scratch folder and folded together there, so the copy is one file that holds
  // everything committed. His own files are only ever read.
  if (names.length > 1) {
    const scratch = join(into, '.fold')
    try {
      for (const path of names) copyHashed(under(profile, path), join(scratch, basename(path)))
      const folded = join(scratch, basename(spec.path))
      if (checkpoint(folded) && !DATA_SIDECARS.some((suffix) => holdsBytes(folded + suffix))) {
        const copied = copyHashed(folded, under(into, spec.path), durable)
        files.push({ path: spec.path, ...copied })
        return item('copied', copied.bytes, 1)
      }
    } finally {
      remove(scratch)
    }
  }
  let bytes = 0
  for (const path of names) {
    const copied = copyHashed(under(profile, path), under(into, path), durable)
    files.push({ path, ...copied })
    bytes += copied.bytes
  }
  return item(
    'copied',
    bytes,
    names.length,
    names.length > 1 ? 'It could not be read as a database, so it was copied exactly as it is, with the files SQLite keeps beside it.' : null
  )
}

/** The last copy's file, when the live one is still what it was copied from: the same size, last written at the same moment. */
function unchangedSince(previous: StoredCopy | null | undefined, path: string, live: string): ManifestFile | null {
  const held = previous?.manifest.files.find((file) => file.path === path)
  if (!held || held.mtimeMs === undefined) return null
  try {
    const now = statSync(live)
    return now.size === held.bytes && now.mtimeMs === held.mtimeMs && statSync(under(previous!.dir, path)).size === held.bytes ? held : null
  } catch {
    return null
  }
}

/** One file under two names, when the drive can do that. A copy is never written to, so neither name can change the other. */
function linked(from: string, to: string): boolean {
  try {
    mkdirSync(dirname(to), { recursive: true })
    linkSync(from, to)
    return true
  } catch {
    return false
  }
}

function describePictures(profile: string): CopyManifest['pictures'] {
  const folder = join(profile, 'library', 'attachments')
  let files = 0
  let bytes = 0
  try {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.endsWith('.tmp')) continue
      files++
      bytes += statSync(join(folder, entry.name)).size
    }
  } catch {
    // No pictures yet.
  }
  return { folder: 'library/attachments', files, bytes, note: 'Not copied: an update never changes a picture, and each one stays in library\\attachments.' }
}

/** Where Q keeps the replays: the folder he chose (q-replay-location.json), else "Q Replays" in the profile. */
function replayFolder(profile: string): string {
  try {
    const saved = JSON.parse(readFileSync(join(profile, 'q-replay-location.json'), 'utf8')) as { folder?: unknown }
    if (typeof saved?.folder === 'string' && isAbsolute(saved.folder)) return saved.folder
  } catch {
    // The default folder.
  }
  return join(profile, 'Q Replays')
}

function listRecordings(profile: string): CopyManifest['recordings'] {
  const folder = replayFolder(profile)
  const listed: Array<{ name: string; bytes: number }> = []
  let count = 0
  let bytes = 0
  if (!exists(folder)) return { folder, count, bytes, files: listed, note: null }
  try {
    for (const name of readdirSync(folder).filter((item) => SEGMENT.test(item)).sort()) {
      const size = statSync(join(folder, name)).size
      count++
      bytes += size
      if (listed.length < MAX_LISTED_RECORDINGS) listed.push({ name, bytes: size })
    }
    return { folder, count, bytes, files: listed, note: 'Listed, not copied: the videos stay in their folder.' }
  } catch (error) {
    return { folder, count, bytes, files: listed, note: `The replay folder could not be read (${inBrackets(error)}).` }
  }
}

/** A "/" path as Explorer shows it: "library\notes.db". */
const shownPath = (path: string): string => (isMac(process.platform) ? path : path.split('/').join('\\'))

/**
 * The steps to put a copy back without the app, for exactly what this copy holds: what is in the
 * way is moved into a folder of its own, never deleted, and a folder the copy left out stays put.
 */
function byHand(manifest: CopyManifest): string[] {
  const copied = manifest.items.filter((item) => item.state === 'copied').map((item) => ITEMS[item.id])
  // A database goes with the files SQLite keeps beside it: left beside the copy's file, they would not belong to it.
  const inTheWay = copied.flatMap((spec) => (spec.kind === 'database' ? slotPaths(spec) : [spec.path])).map((path) => `"${shownPath(path)}"`)
  const leftOut = manifest.items.filter((item) => item.state === 'skipped' && item.bytes > 0).map((item) => `"${COPY_ITEM_LABELS[item.id].name}"`)
  const steps = [
    isMac(process.platform) ? 'Quit Trading Notes: click its icon in the menu bar, then Quit.' : 'Quit Trading Notes: right-click its tray icon, then Quit.',
    isMac(process.platform)
      ? 'Open the profile folder: the folder that holds "library" (this copy is in its library/backups folder). Usually it is ~/Library/Application Support/Trading Notes: in the Finder choose Go, Go to Folder, and type that.'
      : 'Open the profile folder: the folder that holds "library" (this copy is in its library\\backups folder). Usually it is %APPDATA%\\Trading Notes: type that in the Explorer address bar.',
    `Make a new folder there, for example "before restore", and move into it whichever of these are there: ${inTheWay.join(', ')}. Nothing is deleted, so you can go back.`,
    leftOut.length > 0 ? `Leave ${leftOut.join(' and ')} where ${leftOut.length === 1 ? 'it is' : 'they are'}: this copy does not hold ${leftOut.length === 1 ? 'it' : 'them'}.` : null,
    'Copy everything in this folder except manifest.json and this file into the profile folder.',
    'Start Trading Notes.'
  ].filter((step): step is string => step !== null)
  return steps.map((step, index) => `${index + 1}. ${step}`)
}

/** Why the copy was made and what it is, as the first lines of its READ ME. */
function introOf(manifest: CopyManifest): string {
  const when = new Date(manifest.createdAt).toString()
  const sameVersion = manifest.from === manifest.to
  const before = `The version before it: ${sameVersion ? `an earlier build of ${manifest.to}` : (manifest.from ?? `one from before ${manifest.to}, which did not record its number`)}.`
  if (manifest.kind === 'daily') return `Trading Notes made this copy on ${when}, as it does once every trading day. The last 7 days are kept, and one a week for the 4 weeks before them.`
  if (manifest.kind === 'before-restore') return `Trading Notes made this copy on ${when}, just before it restored an earlier copy, so that restore can be undone.`
  if (manifest.occasion === 'returned') {
    return `Trading Notes made this copy on ${when}, when version ${manifest.to} started again after another version of Trading Notes (an older one, which writes no version down) had used your notes, before it opened or changed anything.`
  }
  if (manifest.occasion === 'late') {
    return [
      `Trading Notes made this copy on ${when}, at a later start of version ${manifest.to}, before it opened or changed anything.`,
      `An earlier start of ${manifest.to} could not make its copy, and ${manifest.to} was started without one. So this copy also holds what ${manifest.to} changed since then: it is not exactly as the version before left your notes.`,
      before
    ].join('\r\n')
  }
  return `Trading Notes made this copy on ${when}, the first time ${sameVersion ? 'this build of ' : ''}version ${manifest.to} started on this computer, before it opened or changed anything.\r\n${before}`
}

/** Put into each copy's folder: what it is and how to put it back without the app. */
function readMe(manifest: CopyManifest): string {
  const items = manifest.items
    .map((item) => {
      const { label, name } = COPY_ITEM_LABELS[item.id]
      const state = item.state === 'copied' ? 'copied' : item.state === 'absent' ? 'there was none' : (item.note ?? 'not copied')
      return `- ${name}: ${label}. ${capitalized(state)}${/[.)]$/.test(state) ? '' : '.'}`
    })
    .join('\r\n')
  return [
    introOf(manifest),
    '',
    'What it holds, as it was then:',
    items,
    '',
    'manifest.json lists every file with its size and SHA-256.',
    `Not in it: your screenshots (${manifest.pictures.files} ${manifest.pictures.files === 1 ? 'file' : 'files'} in library\\attachments; an update never changes them) and your replay videos (${manifest.recordings.count}, listed in manifest.json by name and size, never copied).`,
    '',
    'To put it back from the app: Settings, Backup and import, then Restore beside this copy. The app restarts to do it, and first copies what is there now.',
    '',
    'To put it back by hand:',
    ...byHand(manifest),
    ''
  ].join('\r\n')
}

/** The number the next copy takes: one more than the highest there (copies go by it, not by the clock). */
const nextSeq = (profile: string): number => listCopies(profile).reduce((highest, copy) => Math.max(highest, copy.manifest.seq ?? 0), 0) + 1

/**
 * Copy what the profile holds into a new folder in the backups folder. Throws when the copy
 * cannot be made; then no part of it is left behind.
 */
export function makeCopy(options: CopyOptions): StoredCopy {
  const { profile, kind, from, to, now } = options
  const limit = options.limitBytes ?? FOLDER_LIMIT_BYTES
  const backups = backupDirOf(profile)
  mkdirSync(backups, { recursive: true })
  clearPartials(backups)
  const seq = nextSeq(profile)
  const name = freeName(backups, copyNameFor(kind, from, to, now))
  const partial = join(backups, `${name}.partial`)
  mkdirSync(partial)
  try {
    const files: ManifestFile[] = []
    const items = SPECS.map((spec) =>
      options.only && !options.only.includes(spec.id)
        ? { id: spec.id, path: spec.path, state: 'skipped' as const, bytes: 0, files: 0, note: 'Not part of this copy: the restore did not replace it.' }
        : copyItem(spec, profile, partial, limit, options, files)
    )
    const counts = items.some((item) => item.id === 'notes' && item.state === 'copied') ? options.check?.(under(partial, ITEMS.notes.path)) : undefined
    const manifest: CopyManifest = {
      format: COPY_FORMAT,
      formatVersion: COPY_FORMAT_VERSION,
      kind,
      seq,
      ...(kind === 'upgrade' ? { occasion: options.occasion ?? 'first' } : {}),
      from,
      to,
      build: options.build,
      createdAt: now,
      limitBytes: Number.isFinite(limit) ? limit : null,
      items,
      files,
      ...(counts ? { counts } : {}),
      ...(options.running ? { running: true } : {}),
      pictures: describePictures(profile),
      recordings: listRecordings(profile)
    }
    writeFileSync(join(partial, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`)
    writeFileSync(join(partial, READ_ME), readMe(manifest))
    renameRetrying(partial, join(backups, name))
    return { name, dir: join(backups, name), manifest }
  } catch (error) {
    remove(partial)
    throw error
  }
}

// ------------------------------------------------------------------ the copies there are

function readManifest(dir: string): CopyManifest | null {
  try {
    const parsed = zManifest.safeParse(JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')))
    return parsed.success && parsed.data.formatVersion <= COPY_FORMAT_VERSION ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * Every copy this app made that is still in the backups folder, newest first: by the number each
 * took when it was made, then by the clock. A folder without a readable manifest is never one.
 */
export const listCopies = (profile: string): StoredCopy[] => listCopiesIn(backupDirOf(profile))

export function listCopiesIn(backups: string): StoredCopy[] {
  let entries
  try {
    entries = readdirSync(backups, { withFileTypes: true })
  } catch {
    return []
  }
  const copies: StoredCopy[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !COPY_NAME.test(entry.name)) continue
    const dir = join(backups, entry.name)
    const manifest = readManifest(dir)
    if (manifest) copies.push({ name: entry.name, dir, manifest })
  }
  return copies.sort(
    (a, b) => (b.manifest.seq ?? 0) - (a.manifest.seq ?? 0) || b.manifest.createdAt - a.manifest.createdAt || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)
  )
}

/** A copy as Settings shows it. */
export function describeCopy(copy: StoredCopy): UpgradeCopy {
  const { manifest } = copy
  const items: UpgradeCopyItem[] = manifest.items.map((item) => ({ id: item.id, state: item.state, bytes: item.bytes, files: item.files, note: item.note }))
  return {
    name: copy.name,
    kind: manifest.kind,
    occasion: manifest.kind === 'upgrade' ? (manifest.occasion ?? 'first') : null,
    from: manifest.from,
    to: manifest.to,
    createdAt: manifest.createdAt,
    bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0),
    items,
    pictures: { files: manifest.pictures.files, bytes: manifest.pictures.bytes },
    recordings: { files: manifest.recordings.count, bytes: manifest.recordings.bytes },
    counts: manifest.counts ?? null
  }
}

/** The update a copy was made for: copies made again for it (the record could not be written, or he went back and forward again) share it. */
const updateOf = ({ manifest }: StoredCopy): string => [manifest.from ?? '', manifest.to, manifest.from === manifest.to ? (manifest.build ?? '') : ''].join('\u0000')

/**
 * Keep `keep` copies of a kind and remove the others, and any copy a start left unfinished. Only
 * folders this app made (the name and a readable manifest) are ever removed. What stays: the ones
 * in `protect` (the copy just made); for updates, the first copy made for each update, newest
 * update first, so a copy made again for the same update never pushes out the one that holds the
 * notes as they were before it; then the newest.
 */
export function pruneCopies(profile: string, kind: CopyKind, keep: number = KEEP_COPIES, protect: readonly string[] = []): string[] {
  const copies = listCopies(profile).filter((item) => item.manifest.kind === kind)
  const kept = new Set(copies.filter((copy) => protect.includes(copy.name)).map((copy) => copy.name))
  if (kind === 'upgrade') {
    // Newest first, so the last one seen for an update is its first copy.
    const firsts = new Map<string, StoredCopy>()
    for (const copy of copies) firsts.set(updateOf(copy), copy)
    for (const copy of copies) if (kept.size < keep && firsts.get(updateOf(copy)) === copy) kept.add(copy.name)
  }
  for (const copy of copies) if (kept.size < keep) kept.add(copy.name)
  const removed: string[] = []
  for (const copy of copies) {
    if (kept.has(copy.name)) continue
    remove(copy.dir)
    removed.push(copy.name)
  }
  clearPartials(backupDirOf(profile))
  return removed
}

// ------------------------------------------------------------------ checking a copy

/** The manifest says where an item's files live; a file named anywhere else is refused. */
function belongs(file: ManifestFile, manifest: CopyManifest): boolean {
  return manifest.items.some((item) => {
    if (item.state !== 'copied') return false
    const spec = ITEMS[item.id]
    if (spec.kind === 'folder') return file.path.startsWith(`${spec.path}/`)
    if (spec.kind === 'database') return file.path === spec.path || DATA_SIDECARS.some((suffix) => file.path === spec.path + suffix)
    return file.path === spec.path
  })
}

/** The first thing wrong with a copy, or null. `full` reads every file for its SHA-256; otherwise sizes only (quick, while the window waits). */
export function checkCopy(copy: StoredCopy, full: boolean): string | null {
  for (const file of copy.manifest.files) {
    if (!belongs(file, copy.manifest)) return `The copy names a file where it keeps none (${file.path}).`
    const path = under(copy.dir, file.path)
    if (!full) {
      try {
        if (statSync(path).size !== file.bytes) return `${file.path} in the copy has changed since it was made.`
      } catch {
        return `${file.path} is missing from the copy.`
      }
      continue
    }
    let found
    try {
      found = hashFile(path)
    } catch {
      return `${file.path} is missing from the copy.`
    }
    if (found.bytes !== file.bytes || found.sha256 !== file.sha256) return `${file.path} in the copy has changed since it was made.`
  }
  const notes = copy.manifest.items.find((item) => item.id === 'notes')
  if (notes?.state === 'copied') {
    const schema = schemaInHeader(under(copy.dir, ITEMS.notes.path))
    if (schema !== null && schema > SCHEMA_VERSION) {
      return `Its notes were written by a newer version of Trading Notes (format ${schema}; this version reads up to ${SCHEMA_VERSION}). Install that version to restore it.`
    }
  }
  return null
}

// ------------------------------------------------------------------ restoring

/**
 * One place a restore changes: the live path, the copy's file or folder written beside it (null
 * when the copy had none there, so it goes), and what the swap found there before.
 */
interface Slot {
  /** Under the profile, "/" form. */
  path: string
  staged: boolean
}

/** Each slot, written down before it is swapped: whether something was there (now under its ".tn-old" name). */
interface Swap {
  path: string
  had: boolean
}

/** What is written down while a restore runs (the backups folder's restore-request.json). */
const zRequest = z.object({
  name: z.string().max(200),
  requestedAt: z.number(),
  attempts: z.number().int().nonnegative().default(0),
  /** requested: asked for, nothing done. swapping: the copy's files are being swapped in (see `swaps`). swapped: all of them are in. */
  state: z.enum(['requested', 'swapping', 'swapped']).default('requested'),
  safety: z.string().max(200).nullable().default(null),
  swaps: z.array(z.object({ path: zRelPath, had: z.boolean() })).default([]),
  /** Swapped, and he was told so: only tidying is left, which a held file put off. */
  told: z.boolean().default(false)
})
type Request = z.infer<typeof zRequest>

const requestFile = (profile: string): string => join(backupDirOf(profile), RESTORE_REQUEST_FILE)

function readRequest(profile: string): Request | null {
  try {
    const parsed = zRequest.safeParse(JSON.parse(readFileSync(requestFile(profile), 'utf8')))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

const writeRequest = (profile: string, request: Request): void => writeAtomically(requestFile(profile), `${JSON.stringify(request)}\n`)

/**
 * A restore stopped halfway and is not put back yet: part of the profile is the copy's and part
 * his. Nothing may open it until a start has put it back (index.ts asks him to try again or quit).
 */
export function restoreHalfDone(profile: string): boolean {
  return readRequest(profile)?.state === 'swapping'
}

/**
 * Ask for a restore at the next start (Settings → Backup and import → Restore). Refused while an
 * earlier one is half done: its record of what it swapped is what puts the profile back.
 */
export function requestRestore(profile: string, name: string, now: number): void {
  if (restoreHalfDone(profile)) throw new Error('An earlier restore is still half done. Quit Trading Notes and start it again first: that puts everything back as it was.')
  writeRequest(profile, { name, requestedAt: now, attempts: 0, state: 'requested', safety: null, swaps: [], told: false })
}

/** The restart did not happen (he chose to keep editing): forget the request. */
export function cancelRestore(profile: string): void {
  const request = readRequest(profile)
  if (request && request.state === 'requested') remove(requestFile(profile))
}

/** Every path an item takes up in the profile: the file or folder, and an SQLite database's sidecars. */
function slotPaths(spec: ItemSpec): string[] {
  return spec.kind === 'database' ? [spec.path, ...SIDECARS.map((suffix) => spec.path + suffix)] : [spec.path]
}

/** Write the copy's files for one item beside the live ones, under their ".tn-new" names, each checked against the manifest. */
function stage(spec: ItemSpec, copy: StoredCopy, profile: string): Slot[] {
  const item = copy.manifest.items.find((entry) => entry.id === spec.id)
  const inCopy = new Set(copy.manifest.files.map((file) => file.path))
  const slots: Slot[] = []
  for (const path of slotPaths(spec)) {
    const target = under(profile, path) + STAGED
    // Leftovers of an earlier restore whose tidying failed: what they held is in its before-restore copy.
    remove(target)
    remove(under(profile, path) + REPLACED)
    let staged = false
    if (item?.state === 'copied') {
      if (spec.kind === 'folder' && path === spec.path) {
        mkdirSync(target, { recursive: true })
        for (const file of copy.manifest.files.filter((entry) => entry.path.startsWith(`${spec.path}/`))) {
          const written = copyHashed(under(copy.dir, file.path), under(target, file.path.slice(spec.path.length + 1)), true)
          if (written.sha256 !== file.sha256) throw new Error(`${file.path} changed while it was being restored.`)
        }
        staged = true
      } else if (inCopy.has(path)) {
        const file = copy.manifest.files.find((entry) => entry.path === path)!
        const written = copyHashed(under(copy.dir, path), target, true)
        if (written.sha256 !== file.sha256) throw new Error(`${path} changed while it was being restored.`)
        staged = true
      }
    }
    slots.push({ path, staged })
  }
  return slots
}

/** Put one slot back as it was before the swap (the swap is written down first, so this also works after a crash). */
function undoSwap(profile: string, swap: Swap): void {
  const live = under(profile, swap.path)
  if (swap.had) {
    if (!exists(live + REPLACED)) return // The swap had not begun, or is undone: what is live is what was there.
    remove(live)
    renameRetrying(live + REPLACED, live)
  } else {
    remove(live)
  }
}

/** Remove every ".tn-new" and, once a restore is done, every ".tn-old" left beside the items. */
function clearAside(profile: string, which: 'staged' | 'both'): void {
  for (const spec of SPECS) {
    for (const path of slotPaths(spec)) {
      const live = under(profile, path)
      remove(live + STAGED)
      if (which === 'both') remove(live + REPLACED)
    }
  }
}

/**
 * Put every swap back, last first. Each step is safe to repeat, so when a file is still held the
 * whole undo is tried again after a pause. Throws when it still cannot be done: the swaps stay
 * written down for the next start. The copy's files written beside the live ones go after, as
 * far as they can: they are copies of the copy's own files.
 */
function undoAll(profile: string, swaps: readonly Swap[]): void {
  for (let round = 0; ; round++) {
    try {
      for (const swap of [...swaps].reverse()) undoSwap(profile, swap)
      break
    } catch (error) {
      if (round >= UNDO_PAUSES_MS.length) throw error
      pause(UNDO_PAUSES_MS[round]!)
    }
  }
  try {
    clearAside(profile, 'staged')
  } catch {
    // Cleared by the next restore.
  }
}

/**
 * Pictures the restored notes and entries use whose files are gone: deleted for good (Trash
 * emptied) after the copy was made; their notes show an empty frame. Counted once the library is
 * open (the restore itself never opens a database).
 */
export function countMissingPictures(library: Pick<Library, 'db' | 'attachments'>): number {
  return library.db.listAttachments().filter((row) => library.db.isAttachmentReferenced(row.id) && !library.attachments.hasOriginal(row)).length
}

/**
 * Every swap is in: the restore is done. Tidying away what was swapped out (it is in the
 * before-restore copy) can be put off by a file still held; then the request stays as 'swapped'
 * and the next start tidies, without saying the restore again. Null when he was told already.
 */
function finished(profile: string, request: Request, copy: StoredCopy | null, safety: string): RestoreReport | null {
  try {
    clearAside(profile, 'both')
    remove(requestFile(profile))
  } catch {
    try {
      writeRequest(profile, { ...request, state: 'swapped', safety, told: true })
    } catch {
      // Then the next start says it once more.
    }
  }
  try {
    pruneCopies(profile, 'before-restore', KEEP_COPIES, [safety])
  } catch {
    // Tidying only.
  }
  if (request.told) return null
  return {
    ok: true,
    name: request.name,
    safety,
    kept: (copy?.manifest.items ?? []).filter((item) => item.state === 'skipped').map((item) => item.id),
    // Counted by the main process once the library is open (countMissingPictures).
    missingPictures: 0
  }
}

/**
 * Restore a copy into the profile. Runs at start-up only, before the notes database is opened and
 * before the window loads (nothing else has these files open then). Writes the request down as it
 * goes; on any failure the profile is put back as it was and the reason is returned. When even
 * that cannot be done yet, the request stays written down as 'swapping' (`restoreHalfDone`).
 */
function runRestore(profile: string, request: Request, version: string, now: number): RestoreReport | null {
  const name = request.name
  const fail = (error: string): RestoreReport => {
    remove(requestFile(profile))
    return { ok: false, name, error }
  }
  const copy = COPY_NAME.test(name) ? (listCopies(profile).find((item) => item.name === name) ?? null) : null
  if (!copy) return fail('The copy is no longer in the backups folder, or its manifest.json cannot be read. Nothing was changed.')
  const problem = checkCopy(copy, true)
  if (problem) return fail(`${problem} Nothing was changed.`)

  // 1. What is here now, so the restore can be undone: everything the restore replaces, whatever its size.
  const replaced = copy.manifest.items.filter((item) => item.state !== 'skipped').map((item) => item.id)
  let safety: StoredCopy
  try {
    safety = makeCopy({ profile, kind: 'before-restore', from: version, to: version, now, limitBytes: Infinity, only: replaced })
  } catch (error) {
    return fail(`What is here now could not be copied aside first (${inBrackets(error)}), so nothing was restored.`)
  }

  // 2. The copy's files beside the live ones. Nothing live has changed yet.
  const slots: Slot[] = []
  try {
    for (const id of replaced) slots.push(...stage(ITEMS[id], copy, profile))
  } catch (error) {
    clearAside(profile, 'staged')
    return fail(`The copy could not be written back (${inBrackets(error)}). Nothing was changed.`)
  }

  // 3. Swap them in, writing each swap down before it is made.
  const progress: Request = { ...request, state: 'swapping', safety: safety.name, swaps: [] }
  try {
    for (const slot of slots) {
      const live = under(profile, slot.path)
      const had = exists(live)
      progress.swaps.push({ path: slot.path, had })
      writeRequest(profile, progress)
      if (had) renameRetrying(live, live + REPLACED)
      if (slot.staged) renameRetrying(live + STAGED, live)
    }
  } catch (error) {
    try {
      undoAll(profile, progress.swaps)
    } catch {
      // Written down as 'swapping': the app does not open the profile, and the next start puts the rest back.
      return { ok: false, name, error: `The restore stopped halfway (${inBrackets(error)}), and what it changed could not all be put back yet.` }
    }
    return fail(`The restore could not be finished (${inBrackets(error)}). Everything is as it was before it.`)
  }
  writeRequest(profile, { ...progress, state: 'swapped' })
  return finished(profile, progress, copy, safety.name)
}

/** Why a restore asked for before another version used the notes is not done. */
const STALE =
  'Not done: another version of Trading Notes used your notes after you asked for this restore, and putting the copy back now would replace what it wrote. Nothing was changed. Ask for it again under Backup and import if you still want it.'

/**
 * At start-up: finish or undo a restore a crash cut short, then do a restore asked for in the
 * last run. Null when none was asked for (or only tidying was left). `stale`: another version used
 * the notes since this one last ran (`writtenElsewhere`), so a restore asked for then is not done.
 */
export function finishPendingRestore(profile: string, version: string, now: number, stale = false): RestoreReport | null {
  const request = readRequest(profile)
  if (!request) {
    if (exists(requestFile(profile))) {
      remove(requestFile(profile))
      return { ok: false, name: '', error: 'A restore was asked for, but the request could not be read. Nothing was changed.' }
    }
    return null
  }
  if (request.state === 'swapped' && request.safety) {
    const copy = listCopies(profile).find((item) => item.name === request.name) ?? null
    return finished(profile, request, copy, request.safety)
  }
  if (request.state === 'swapping') {
    try {
      undoAll(profile, request.swaps)
    } catch (error) {
      return { ok: false, name: request.name, error: `A restore cut short could not be put back yet (${inBrackets(error)}).` }
    }
  } else if (stale) {
    remove(requestFile(profile))
    return { ok: false, name: request.name, error: STALE }
  }
  if (request.attempts >= MAX_RESTORE_ATTEMPTS) {
    remove(requestFile(profile))
    return { ok: false, name: request.name, error: 'The restore could not be finished after two tries. Everything is as it was before it.' }
  }
  const attempt: Request = { ...request, attempts: request.attempts + 1, state: 'requested', safety: null, swaps: [], told: false }
  writeRequest(profile, attempt)
  return runRestore(profile, attempt, version, now)
}

// ------------------------------------------------------------------ at start-up

export interface StartOptions {
  /** The profile folder (Electron's userData). */
  profile: string
  /** This app's version. */
  version: string
  /** Which build of that version. Not given: only the version counts. */
  build?: string
  now: number
  limitBytes?: number
}

export interface StartReport {
  atStart: CopyAtStart
  restore: RestoreReport | null
  /**
   * A restore stopped halfway and could not be put back yet (`restoreHalfDone`): part of the
   * profile is the copy's and part his. The app must not open it; the next start puts it back.
   */
  halfway: boolean
  /** The notes file is missing, empty or damaged: nothing is copied and nothing may open it until he has chosen (store/recover.ts). */
  damage?: NotesDamage | null
}

/**
 * Everything that must happen before the notes database is opened and the window loads:
 *   1. a restore asked for in the last run (or one a crash cut short), unless another version used
 *      the notes since it was asked for;
 *   2. the upgrade copy: the first time this version starts on a profile another version last ran
 *      (or another build of this one, or one from before 0.9.0, which recorded none), when another version used the notes since
 *      this one last ran, or at the start after one that ran without its copy. A new profile has
 *      nothing to copy.
 * The version is written down only once the copy is made, so a copy that failed is tried again
 * at the next start. Nothing is copied or written down while a restore is half done. Never throws.
 */
export function prepareProfile(options: StartOptions): StartReport {
  const { profile, version, build, now } = options
  const record = readLastRunRecord(profile)
  const last = record?.version ?? null
  const pending = readRequest(profile)
  // Looked at before anything here changes the notes, and not while a restore is part way or done
  // at the last start without being said yet: that moved the notes itself. A restore done and said,
  // with only tidying left, changes nothing more.
  const settled = pending === null || pending.state === 'requested' || (pending.state === 'swapped' && pending.told)
  const elsewhere = record !== null && settled && profileHasData(profile) && writtenElsewhere(profile, record)
  let restore: RestoreReport | null = null
  try {
    restore = finishPendingRestore(profile, version, now, elsewhere)
  } catch (error) {
    restore = { ok: false, name: pending?.name ?? '', error: `The restore could not be done (${inBrackets(error)}).` }
  }
  if (restoreHalfDone(profile)) return { atStart: { state: 'none' }, restore, halfway: true }
  // Before a copy is made of it, and before the copies a new one would push out are gone.
  const damage = notesDamage(profile)
  if (damage) return { atStart: { state: 'none' }, restore, halfway: false, damage }
  // A restore at this start put a copy back itself: nothing to copy again for it.
  const restored = restore?.ok === true
  const startRecorded = (): void => {
    try {
      writeLastRun(profile, version, now, build)
    } catch {
      // The next start copies once more. Retention keeps the first copy of this update all the same.
    }
  }
  let occasion: CopyOccasion | null = null
  let from: string | null = null
  if (last !== version) {
    occasion = 'first'
    // Another version used the notes after the recorded one: its number is not known.
    from = elsewhere ? null : last
  } else if (record?.uncopied && !restored) {
    occasion = 'late'
    from = record.uncopied.from
  } else if (elsewhere && !restored) {
    occasion = 'returned'
  } else if (build !== undefined && record?.build !== build) {
    occasion = 'first'
    from = version
  }
  if (occasion === null || !profileHasData(profile)) {
    startRecorded()
    return { atStart: { state: 'none' }, restore, halfway: false }
  }
  let made: StoredCopy
  try {
    made = makeCopy({ profile, kind: 'upgrade', from, to: version, build, now, limitBytes: options.limitBytes, occasion })
  } catch (error) {
    return { atStart: { state: 'failed', from, to: version, error: copyError(error) }, restore, halfway: false }
  }
  try {
    pruneCopies(profile, 'upgrade', KEEP_COPIES, [made.name])
  } catch {
    // Older copies stay until the next one; the new copy is what counts.
  }
  startRecorded()
  const skipped = made.manifest.items.filter((item) => item.state === 'skipped').map((item) => item.id)
  return { atStart: { state: 'made', name: made.name, from, to: version, occasion, skipped }, restore, halfway: false }
}

/**
 * An engine saved as OpenAI by an earlier version, still in q-provider.json (with its key, when it
 * had one) and not used: only the developer setting turns that path on (src/main/qAi.ts). The file
 * is never changed here.
 */
export function cloudKept(profile: string, cloudAllowed: boolean): CloudKept | null {
  if (cloudAllowed) return null
  try {
    const saved = JSON.parse(readFileSync(join(profile, 'q-provider.json'), 'utf8')) as { provider?: unknown; encrypted?: unknown }
    const key = typeof saved?.encrypted === 'string' && saved.encrypted.length > 0
    if (saved?.provider === 'openai') return key ? 'setting-and-key' : 'setting'
    // Another engine chosen since: the key stays in the file, unused.
    return key ? 'key' : null
  } catch {
    return null
  }
}

/** The key in a q-provider.json, encrypted by Windows: null when the file is not there or cannot be read, '' when it holds none. */
function keyIn(file: string): string | null {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { encrypted?: unknown }
    return typeof saved.encrypted === 'string' ? saved.encrypted : ''
  } catch {
    return null
  }
}

/**
 * He removed Q's saved key: it goes from every copy too. The rest of each copy stays as it was,
 * and its manifest names the file as it is now, so the copy can still be restored. Written so that
 * one cut short is finished by the next: the manifest first, then the file.
 */
export function forgetKeyInCopies(profile: string): void {
  for (const copy of listCopies(profile)) {
    const path = ITEMS.provider.path
    const file = under(copy.dir, path)
    if (!keyIn(file)) continue
    try {
      const text = JSON.stringify({ ...(JSON.parse(readFileSync(file, 'utf8')) as object), encrypted: '' })
      const bytes = Buffer.byteLength(text)
      const sha256 = createHash('sha256').update(text).digest('hex')
      const manifest: CopyManifest = {
        ...copy.manifest,
        items: copy.manifest.items.map((item) => (item.id === 'provider' ? { ...item, bytes } : item)),
        files: copy.manifest.files.map((entry) => (entry.path === path ? { ...entry, bytes, sha256 } : entry))
      }
      writeAtomically(join(copy.dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`)
      writeAtomically(file, text, 0o600)
    } catch {
      // Held just now: with the next day's copy it is tried again (dailyCopy.ts).
    }
  }
}

/** The same, for a copy that could not be written when he removed it: only once the key is gone here. */
export function finishForgettingKey(profile: string): void {
  if (keyIn(under(profile, ITEMS.provider.path)) === '') forgetKeyInCopies(profile)
}
