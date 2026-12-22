/**
 * The note library: one object that owns the database and the attachment folder and exposes
 * the operations the app performs. No Electron imports, so it runs unchanged under the
 * unit tests and could later back a different shell.
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { countImages, emptyDoc, noteLabel, truncate } from '@shared/content'
import { loadPreferences, mergePreferences, rememberSeeThrough } from '@shared/preferences'
import { localDateKey, SESSION_LOG_FIELD, sessionLogTitle } from '@shared/sessionLog'
import { DEFAULT_TIME_ZONE } from '@shared/trades/defaults'
import { computerZone, isTimeZone } from '@shared/trades/time'
import type { CreateEntryInput, Entry, EntryData, JournalConfig, JournalSnapshot, SaveConfigResult, SaveEntryInput, SaveEntryResult } from '@shared/trades/types'
import type {
  AttachmentMeta,
  BoardLayout,
  CreateNoteInput,
  CreateNoteResult,
  LayoutResult,
  Note,
  Preferences,
  RestoreResult,
  SaveNoteInput,
  SaveNoteResult,
  SessionLogResult,
  TrashEntry
} from '@shared/types'
import type { SavedWindowState } from '@shared/windowBounds'
import { AttachmentStore, type StoreImageInput } from './attachments'
import { NotesDb, toAttachmentMeta, type AttachmentRow, type DbOptions } from './db'

/** How long an image may stay unused by any note or journal entry before startup housekeeping deletes it. */
export const ORPHAN_GRACE_MS = 14 * 24 * 60 * 60 * 1000

export interface StoredSession {
  openNoteId: string | null
  cleanExit: boolean
  /**
   * The version that started last on these notes: each start writes it (index.ts). An older
   * version's start drops it, as its setSession keeps only the fields it knows, which is how the
   * next start of this one sees that another version used the notes in between
   * (store/upgradeCopy.ts `sessionWriter`). Missing when none is written.
   */
  writer?: string
}

export class Library {
  readonly db: NotesDb
  readonly attachments: AttachmentStore

  constructor(
    public readonly dataDir: string,
    options: DbOptions = {}
  ) {
    this.db = new NotesDb(join(dataDir, 'notes.db'), { backupDir: join(dataDir, 'backups'), ...options })
    this.attachments = new AttachmentStore(join(dataDir, 'attachments'))
  }

  get backupDir(): string {
    return join(this.dataDir, 'backups')
  }

  close(): void {
    this.db.close()
  }

  // ---- notes

  listLive(): Note[] {
    return this.db.listLive()
  }

  layoutState(): LayoutResult {
    return { layout: this.db.getLayout(), pins: this.db.getPins(), trashCount: this.db.countTrash() }
  }

  createNote(input: CreateNoteInput): CreateNoteResult {
    return this.db.createNote(input)
  }

  saveNote(input: SaveNoteInput): SaveNoteResult {
    return this.db.saveNote(input)
  }

  /**
   * Today's session log: the live note marked with the local date of `at`, created at the top
   * of the board on first use of the day (and again if that day's log was moved to Trash).
   */
  ensureSessionLog(at: number, locale?: string): SessionLogResult {
    const key = localDateKey(at)
    return this.db.transaction(() => {
      const existing = this.db.findLiveByExtra(SESSION_LOG_FIELD, key)
      if (existing) return { note: existing, layout: this.db.getLayout(), created: false }
      const created = this.db.createNote(
        { id: randomUUID(), title: sessionLogTitle(at, locale), content: emptyDoc(), tags: [], placement: { kind: 'row', index: 0 } },
        { [SESSION_LOG_FIELD]: key }
      )
      return { ...created, created: true }
    })
  }

  discardEmptyNote(id: string): LayoutResult & { discarded: boolean } {
    const discarded = this.db.discardEmptyNote(id)
    return { discarded, ...this.layoutState() }
  }

  trashNote(id: string): LayoutResult {
    this.db.trashNote(id)
    return this.layoutState()
  }

  restoreNote(id: string): RestoreResult | null {
    const note = this.db.restoreNote(id)
    return note ? { note, ...this.layoutState() } : null
  }

  /** Everything in Trash, notes and journal entries together, the most recently trashed first. */
  listTrash(): TrashEntry[] {
    const notes = this.db.listTrash().map((note): TrashEntry => ({
      id: note.id,
      kind: 'note',
      label: noteLabel(note),
      snippet: truncate(note.plainText.replace(/\s+/g, ' ').trim(), 160),
      imageCount: countImages(note.content),
      deletedAt: note.deletedAt ?? 0
    }))
    const entries = this.db.listTrashedEntries().map((entry): TrashEntry => ({
      id: entry.id,
      kind: 'entry',
      label: entryTrashLabel(entry.data),
      snippet: truncate(entry.data.rawText.replace(/\s+/g, ' ').trim(), 160),
      imageCount: entry.data.shots.length,
      deletedAt: entry.deletedAt ?? 0
    }))
    // Both lists arrive newest first; a stable sort keeps that order among equal times.
    return [...notes, ...entries].sort((a, b) => b.deletedAt - a.deletedAt)
  }

  /**
   * Delete trashed notes and journal entries for good, together with image files nothing else
   * uses. One transaction, so an image a purged note and a purged entry shared goes with them.
   */
  purge(ids: string[] | 'all'): LayoutResult {
    const orphans = this.db.transaction(() => [...this.db.purgeNotes(ids), ...this.db.purgeEntries(ids)])
    for (const orphan of orphans) this.attachments.remove(orphan)
    return this.layoutState()
  }

  // ---- the trade journal

  /** Every live entry (drafts and day records included) and the config, in one call: the window works everything else out. */
  loadJournal(): JournalSnapshot {
    return { entries: this.db.listLiveEntries(), config: this.db.getJournalConfig() }
  }

  /**
   * What the window asks for when the Trades tab is first shown: `loadJournal`, after a new
   * journal has been started on the computer's clock (db.ts `startJournal`). `zone` is the
   * window's own clock; one the runtime does not know falls back to this process's, then New York.
   */
  openJournal(zone?: unknown): JournalSnapshot {
    this.db.startJournal(isTimeZone(zone) ? zone : (computerZone() ?? DEFAULT_TIME_ZONE))
    return this.loadJournal()
  }

  getJournalConfig(): JournalConfig {
    return this.db.getJournalConfig()
  }

  saveJournalConfig(config: unknown): SaveConfigResult {
    return this.db.saveJournalConfig(config)
  }

  createEntry(input: CreateEntryInput): { entry: Entry } {
    return { entry: this.db.createEntry(input) }
  }

  saveEntry(input: SaveEntryInput): SaveEntryResult {
    return this.db.saveEntry(input)
  }

  trashEntry(id: string): { trashCount: number } {
    this.db.trashEntry(id)
    return { trashCount: this.db.countTrash() }
  }

  /** Null when there is no such entry in Trash. */
  restoreEntry(id: string): { entry: Entry; trashCount: number } | null {
    const entry = this.db.restoreEntry(id)
    return entry ? { entry, trashCount: this.db.countTrash() } : null
  }

  /** Throws away the box's unsent draft once it is empty; anything else is left alone (`discarded: false`). */
  discardEntry(id: string): { discarded: boolean } {
    return { discarded: this.db.discardEmptyEntry(id) }
  }

  saveLayout(layout: unknown): BoardLayout {
    return this.db.saveLayout(layout)
  }

  setPins(ids: unknown): string[] {
    return this.db.setPins(ids)
  }

  // ---- attachments

  importImage(input: StoreImageInput): AttachmentMeta {
    const row = this.attachments.store(input)
    try {
      this.db.insertAttachment(row)
    } catch (error) {
      this.attachments.remove(row)
      throw error
    }
    return toAttachmentMeta(row)
  }

  getAttachment(id: string): AttachmentRow | null {
    return this.db.getAttachment(id)
  }

  /**
   * Startup housekeeping: remove half-written temp files, and images that no note and no
   * journal entry has referred to for a while. An image is not removed the first time it is seen unused: it
   * may have been cut to the clipboard to be pasted into another note, possibly after a
   * restart. It is removed only once it has stayed unused for the whole grace period.
   */
  collectGarbage(now: number = Date.now(), graceMs: number = ORPHAN_GRACE_MS): { removed: number; waiting: number } {
    this.attachments.sweepTempFiles()
    const stored = this.db.getSetting<Record<string, unknown>>('orphanedAttachments')
    const since: Record<string, unknown> = stored && typeof stored === 'object' ? stored : {}
    const stillWaiting: Record<string, number> = {}
    let removed = 0
    for (const orphan of this.db.unreferencedAttachments()) {
      const first = since[orphan.id]
      const firstSeen = typeof first === 'number' && Number.isFinite(first) ? first : now
      if (now - firstSeen >= graceMs) {
        this.db.deleteAttachment(orphan.id)
        this.attachments.remove(orphan)
        removed++
      } else {
        stillWaiting[orphan.id] = firstSeen
      }
    }
    this.db.setSetting('orphanedAttachments', stillWaiting)
    return { removed, waiting: Object.keys(stillWaiting).length }
  }

  // ---- settings

  getPreferences(): Preferences {
    return loadPreferences(this.db.getSetting('preferences'))
  }

  setPreferences(patch: unknown): Preferences {
    const next = rememberSeeThrough(mergePreferences(this.getPreferences(), patch))
    this.db.setSetting('preferences', next)
    return next
  }

  getWindowState(): SavedWindowState | null {
    const value = this.db.getSetting<SavedWindowState>('window')
    if (!value || typeof value !== 'object') return null
    if (value.dock !== 'left' && value.dock !== 'right' && value.dock !== 'custom') return null
    return {
      dock: value.dock,
      bounds: isRect(value.bounds) ? value.bounds : null,
      displayId: typeof value.displayId === 'number' ? value.displayId : null,
      displayBounds: isRect(value.displayBounds) ? value.displayBounds : null,
      ...(typeof value.dockWidth === 'number' && value.dockWidth > 0 ? { dockWidth: value.dockWidth } : {})
    }
  }

  setWindowState(state: SavedWindowState): void {
    this.db.setSetting('window', state)
  }

  getSession(): StoredSession {
    const value = this.db.getSetting<Partial<StoredSession>>('session')
    return {
      openNoteId: typeof value?.openNoteId === 'string' ? value.openNoteId : null,
      // A missing record means first launch, which is not an unclean exit.
      cleanExit: value?.cleanExit !== false,
      ...(typeof value?.writer === 'string' ? { writer: value.writer } : {})
    }
  }

  setSession(patch: Partial<StoredSession>): void {
    this.db.setSetting('session', { ...this.getSession(), ...patch })
  }

  /** The day (YYYY-MM-DD, Chicago) of the daily banner last closed with its X, or null. */
  getBannerClosedDay(): string | null {
    const value = this.db.getSetting<unknown>('dailyBanner')
    const day = typeof value === 'object' && value !== null ? (value as { closedDay?: unknown }).closedDay : null
    return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null
  }

  setBannerClosedDay(day: string): void {
    this.db.setSetting('dailyBanner', { closedDay: day })
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Thu Nov 19" for a trading day ('2026-11-19'). Plain arithmetic on the date itself: no clock, no locale. */
function dayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  const at = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1))
  return Number.isNaN(at.getTime()) ? day : `${WEEKDAYS[at.getUTCDay()]} ${MONTHS[at.getUTCMonth()]} ${at.getUTCDate()}`
}

/** How a trashed entry is named in the Trash panel: its day, then how its paragraph starts. One of the Funded calendar says so first. */
export function entryTrashLabel(data: Pick<EntryData, 'day' | 'rawText' | 'shots'> & Partial<Pick<EntryData, 'kind' | 'dayNotes' | 'book'>>, max = 80): string {
  const day = `${data.book === 'funded' ? 'Funded · ' : ''}${dayLabel(data.day)}`
  // A day's own record: its words about the day, else its plan, else what it is.
  const words = data.kind === 'day' && data.rawText.trim() === '' ? (data.dayNotes?.morning ?? '') : data.rawText
  const firstLine = words.split('\n').find((line) => line.trim().length > 0)
  if (data.kind === 'day' && !firstLine) return `${day} · Notes on the day`
  if (firstLine) return truncate(`${day} · ${firstLine.replace(/\s+/g, ' ').trim()}`, max)
  return data.shots.length > 0 ? `${day} · Picture only` : day
}

function isRect(value: unknown): value is { x: number; y: number; width: number; height: number } {
  if (typeof value !== 'object' || value === null) return false
  const r = value as Record<string, unknown>
  return [r.x, r.y, r.width, r.height].every((n) => typeof n === 'number' && Number.isFinite(n))
}
