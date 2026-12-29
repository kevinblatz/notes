/**
 * The note library: one object that owns the database and the attachment folder and exposes
 * the operations the app performs. No Electron imports, so it runs unchanged under the
 * unit tests and could later back a different shell.
 */
import { join } from 'node:path'
import { countImages, emptyDoc, IMAGE_NODE, isContentEmpty, noteLabel, truncate } from '@shared/content'
import { DAYS_KEY, isPageKey, pageStamp, type PageStore } from '@shared/pageStore'
import { changedDay, dayRows, daysKey, type DayChanges, type DayKind, type DayRow } from '@shared/qDays'
import { loadPreferences, mergePreferences, rememberSeeThrough } from '@shared/preferences'
import { dayOfWriting, SESSION_LOG_FIELD, sessionLogTitle } from '@shared/sessionLog'
import { sessionLogId } from '@shared/sync/dayLog'
import { calendarNames, calendarsOf } from '@shared/trades/book'
import { DEFAULT_TIME_ZONE } from '@shared/trades/defaults'
import { computerZone, isTimeZone } from '@shared/trades/time'
import type { CreateEntryInput, Entry, EntryData, JournalConfig, JournalSnapshot, SaveConfigResult, SaveEntryInput, SaveEntryResult } from '@shared/trades/types'
import type {
  AttachmentMeta,
  BoardLayout,
  CreateNoteInput,
  CreateNoteResult,
  EntryRestoreResult,
  LayoutResult,
  Note,
  NoteVersion,
  Preferences,
  RestoreResult,
  RichDoc,
  RichNode,
  SaveNoteInput,
  SaveNoteResult,
  SessionLogResult,
  TrashEntry
} from '@shared/types'
import type { SavedWindowState } from '@shared/windowBounds'
import { isListedSlip } from '@shared/wordFixes'
import { AttachmentStore, type StoreImageInput } from './attachments'
import { neededPictures } from './dailyCopy'
import { NotesDb, toAttachmentMeta, type AttachmentRow, type DbOptions } from './db'
import { HISTORY_FILE, NoteHistory } from './history'

/** The names of the boxes whose words are kept before they are a note or a trade. */
export const DRAFT_KEY = /^[a-z][a-z0-9.-]{0,79}$/
/** Characters: a drawing's strokes are the longest there is. */
export const MAX_DRAFT = 16 * 1024 * 1024
/** Each draft has a row of its own in the settings; an older version of the app leaves such rows alone. */
const DRAFT_ROW = 'draft.'
/** And so has each key of the window's own stores. */
const PAGE_ROW = 'page.'
/** Set once `forgetListedSlips` has run, as `{ version: 1, at, words }`: what it took out of his dictionary. Older versions leave the row alone. */
const LISTED_SLIPS_SETTING = 'listedSlipsForgotten'

const DAY_MS = 24 * 60 * 60 * 1000
/** How long an image may stay unused by any note or journal entry before startup housekeeping deletes it. */
export const ORPHAN_GRACE_MS = 14 * DAY_MS
/**
 * The most the time between two starts counts towards it. A start with a wrong clock (months ahead)
 * is then a few days like any other gap, and never the end of a picture he cut to paste later.
 */
export const LONGEST_GAP_MS = 3 * DAY_MS
/** `{ at, waited: { [picture]: ms } }`: the last start, and how long each unused picture has waited by that count. */
const UNUSED_SETTING = 'unusedPictures'
/** `{ ids }`: see `thrownAway`. Older versions leave the row alone. */
const THROWN_AWAY_SETTING = 'thrownAway'
const MOST_THROWN_AWAY = 1000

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
  /**
   * When the window's own stores were last written here (shared/pageStore.ts `PAGE_AT`). An older
   * version's start drops it too: it does not write them here, so the browser's storage is the newer.
   */
  pageAt?: number
}

export class Library {
  readonly db: NotesDb
  readonly attachments: AttachmentStore
  /** Earlier versions of his notes, in a file of their own. */
  readonly history: NoteHistory
  /** The last things he deleted for good, for his other computer (main/sync): something that is only gone, as after an older copy was put back, is not in it. */
  readonly thrownAway: Set<string>

  constructor(
    public readonly dataDir: string,
    options: DbOptions = {}
  ) {
    this.db = new NotesDb(join(dataDir, 'notes.db'), { backupDir: join(dataDir, 'backups'), ...options })
    this.attachments = new AttachmentStore(join(dataDir, 'attachments'))
    this.history = new NoteHistory(join(dataDir, HISTORY_FILE), options.now)
    const thrown = this.db.getSetting<{ ids?: unknown }>(THROWN_AWAY_SETTING)?.ids
    this.thrownAway = new Set(Array.isArray(thrown) ? thrown.filter((id): id is string => typeof id === 'string') : [])
  }

  get backupDir(): string {
    return join(this.dataDir, 'backups')
  }

  /** There again under the same id, as today's session log is: from now on it is not one he deleted for good. */
  isBack(id: string): void {
    if (this.thrownAway.delete(id)) this.db.setSetting(THROWN_AWAY_SETTING, { ids: [...this.thrownAway] })
  }

  close(): void {
    this.history.close()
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
    return this.db.saveNote(input, (stored, next) => this.history.replacing(input.id, stored, next, stored.updatedAt))
  }

  /**
   * Today's session log: the live note marked with the day `at` belongs to, created at the top
   * of the board on first use of the day (and again if that day's log was moved to Trash).
   */
  ensureSessionLog(at: number, locale?: string): SessionLogResult {
    const key = dayOfWriting(at)
    return this.db.transaction(() => {
      const existing = this.db.findLiveByExtra(SESSION_LOG_FIELD, key)
      if (existing) return { note: existing, layout: null, created: false }
      const created = this.db.createNote(
        { id: this.freeLogId(key), title: sessionLogTitle(new Date(`${key}T12:00:00`).getTime(), locale), content: emptyDoc(), tags: [], placement: { kind: 'row', index: 0 } },
        { [SESSION_LOG_FIELD]: key }
      )
      return { ...created, created: true }
    })
  }

  /** From its day, so that two computers that each make the day's log make the same note. With that one in Trash, the next number. */
  private freeLogId(day: string): string {
    for (let n = 1; ; n++) {
      const id = sessionLogId(day, n)
      if (!this.db.getNote(id)) return id
    }
  }

  /**
   * He left a note empty. One that never held anything goes without a trace. One that did goes to
   * Trash with what it last held (`trashed`): a slip of the keyboard must not be the end of a note.
   */
  discardEmptyNote(id: string): LayoutResult & { discarded: boolean; trashed: boolean } {
    const note = this.db.getNote(id)
    const last = note && note.deletedAt === null && isContentEmpty(note.title, note.content) ? this.history.lastWords(id) : null
    if (!note || !last) return { discarded: this.db.discardEmptyNote(id), trashed: false, ...this.layoutState() }
    this.db.transaction(() => {
      this.db.saveNote({ id, expectedRevision: note.revision, title: last.title, content: this.withPictures(last.content), tags: note.tags.length > 0 ? note.tags : last.tags })
      this.db.trashNote(id)
    })
    return { discarded: true, trashed: true, ...this.layoutState() }
  }

  /** The note's earlier versions, the newest first (store/history.ts). */
  noteVersions(id: string): NoteVersion[] {
    return this.history.list(id)
  }

  /** One of them, to be put back in the open note. Null when it is gone. */
  noteVersion(id: string, version: number): Pick<Note, 'title' | 'content'> | null {
    const found = this.history.get(id, version)
    const now = found && this.db.getNote(id)
    if (now) this.history.keepNow(id, now, now.updatedAt)
    return found && { title: found.title, content: this.withPictures(found.content) }
  }

  /** Without the pictures whose files are not here any more. */
  private withPictures(content: RichDoc): RichDoc {
    const here = (node: RichNode): RichNode[] => {
      if (node.type === IMAGE_NODE) return this.db.getAttachment(String(node.attrs?.attachmentId)) ? [node] : []
      return [node.content ? { ...node, content: node.content.flatMap(here) } : node]
    }
    return { ...content, content: (content.content ?? []).flatMap(here) }
  }

  trashNote(id: string): LayoutResult {
    return { layout: this.db.trashNote(id) ?? this.db.getLayout(), pins: this.db.getPins(), trashCount: this.db.countTrash() }
  }

  restoreNote(id: string): RestoreResult | null {
    const back = this.db.restoreNote(id)
    return back && { ...back, pins: this.db.getPins(), trashCount: this.db.countTrash() }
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
   * uses, and with the earlier versions of the notes. One transaction, so an image a purged note
   * and a purged entry shared goes with them.
   */
  purge(ids: string[] | 'all'): LayoutResult {
    const gone = new Set(this.db.purgeable(ids))
    const all = this.db.stamps('trades')
    const kept = this.history.pictures((noteId) => !gone.has(noteId))
    const earlier = this.history.pictures((noteId) => gone.has(noteId))
    const orphans = this.db.transaction(() => {
      const dropped = [...this.db.purgeNotes([...gone], kept), ...this.db.purgeEntries(ids, kept), ...this.db.dropUnreferenced(earlier, kept)]
      this.history.forget([...gone])
      // With what it is about, or a program that is killed here has forgotten that he meant it.
      for (const id of [...gone, ...[...all.keys()].filter((id) => this.db.stampOf('trades', id) === null)]) this.thrownAway.add(id)
      for (const id of this.thrownAway) if (this.thrownAway.size > MOST_THROWN_AWAY) this.thrownAway.delete(id)
      this.db.setSetting(THROWN_AWAY_SETTING, { ids: [...this.thrownAway] })
      return dropped
    })
    this.removeFiles(orphans)
    return this.layoutState()
  }

  /**
   * The files of pictures whose records are gone. One that a kept copy still shows stays until no
   * copy does, and one another program holds is tried again: both by the housekeeping at a start.
   */
  private removeFiles(rows: readonly AttachmentRow[]): void {
    if (rows.length === 0) return
    const needed = neededPictures(this.backupDir)
    for (const row of rows) {
      if (needed(row.id)) continue
      try {
        this.attachments.remove(row)
      } catch {
        // His notes are gone as he asked; the file goes at a later start.
      }
    }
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

  /** `undone`: an import he took back moved it (db.ts). */
  trashEntry(id: string, undone = false): { trashCount: number } {
    this.db.trashEntry(id, undone)
    return { trashCount: this.db.countTrash() }
  }

  /** Null when there is no such entry in Trash. One whose trade is in the journal already may stay there (db.ts). */
  restoreEntry(id: string): EntryRestoreResult | null {
    const back = this.db.restoreEntry(id)
    if (!back) return null
    const trashCount = this.db.countTrash()
    if (back.entry === null) return { entry: null, trashCount, here: back.here.id }
    return { entry: back.entry, trashCount, ...(back.instead !== null && back.was ? { instead: { id: back.instead, was: back.was } } : {}) }
  }

  /** The trades from a file that are in Trash, for the import: one he threw away is not offered as new. */
  trashedTrades(): Entry[] {
    return this.db.listTrashedEntries().filter((entry) => !entry.data.draft && !!entry.data.imported)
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

  // ---- drafts

  /** What he typed or drew that has no note and no trade of its own yet, by the box it is in. */
  getDrafts(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(this.db.settingsUnder(DRAFT_ROW))
        .map(([key, value]) => [key.slice(DRAFT_ROW.length), value] as const)
        .filter((pair): pair is [string, string] => DRAFT_KEY.test(pair[0]) && typeof pair[1] === 'string' && pair[1] !== '')
    )
  }

  /** Null, or nothing in it, forgets it. */
  saveDraft(key: string, text: string | null): void {
    if (text === null || text === '') this.db.deleteSetting(DRAFT_ROW + key)
    else this.db.setSetting(DRAFT_ROW + key, text)
  }

  // ---- the window's own stores

  /** Q's memory and what else the window keeps in the browser's storage, mirrored here (shared/pageStore.ts); `days` with what Q keeps by the day (shared/qDays.ts). */
  getPageStore(days = true): PageStore {
    return Object.fromEntries(
      Object.entries(this.db.settingsUnder(PAGE_ROW, days ? undefined : PAGE_ROW + DAYS_KEY))
        .map(([key, value]) => [key.slice(PAGE_ROW.length), value] as const)
        .filter((pair): pair is [string, string] => isPageKey(pair[0]) && typeof pair[1] === 'string')
    )
  }

  /** `at`: when the window wrote it, and `days` what changed in what Q keeps by the day, all in one go. */
  savePageStore(changes: Record<string, string | null>, { at, days = {} }: { at?: number; days?: DayChanges } = {}): void {
    this.db.transaction(() => {
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) this.db.deleteSetting(PAGE_ROW + key)
        else this.db.setSetting(PAGE_ROW + key, value)
      }
      for (const [key, change] of Object.entries(days)) {
        const stored = this.db.getSetting<string>(PAGE_ROW + key)
        const next = changedDay(stored, change)
        if (next === null) this.db.deleteSetting(PAGE_ROW + key)
        else if (next !== stored) this.db.setSetting(PAGE_ROW + key, next)
      }
      if (at !== undefined) this.setSession({ pageAt: at })
    })
  }

  /** Every line of it, from the first: Q's chat, or what he told it he did. */
  getDays(kind: DayKind): DayRow[] {
    return Object.entries(this.db.settingsUnder(PAGE_ROW + daysKey(kind)))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .flatMap(([, stored]) => (typeof stored === 'string' ? dayRows(stored) : []))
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
   * Startup housekeeping: remove half-written temp files, pictures that no note and no journal
   * entry has referred to for a while, and picture files that have no record at all (their delete
   * was cut short, or a copy still showed them). A picture is not removed the first time it is seen
   * unused: it may have been cut to the clipboard to be pasted into another note, possibly after a
   * restart. It is removed only once it has stayed unused for the whole grace period, counted from
   * start to start (LONGEST_GAP_MS), and once no kept copy shows it. One that an earlier version of
   * a note shows is in use.
   */
  collectGarbage(now: number = Date.now(), graceMs: number = ORPHAN_GRACE_MS): { removed: number; waiting: number } {
    this.attachments.sweepTempFiles()
    const stored = this.db.getSetting<{ at?: unknown; waited?: unknown }>(UNUSED_SETTING)
    const before = (isRecord(stored?.waited) ? stored.waited : {}) as Record<string, unknown>
    const gap = typeof stored?.at === 'number' ? now - stored.at : 0
    const passed = Math.min(Math.max(gap, 0), LONGEST_GAP_MS)
    // A clock that went back, or forward by more than any pause of his: nothing is thrown away by it.
    if (gap >= 0 && gap <= 60 * DAY_MS) this.history.forgetStrangers(new Set(this.db.listAll().map((note) => note.id)), now - graceMs)

    const waited: Record<string, number> = {}
    const due = (key: string): boolean => {
      const so = before[key]
      waited[key] = typeof so === 'number' && so >= 0 ? so + passed : 0
      return waited[key] >= graceMs
    }
    const earlier = this.history.pictures()
    const orphans = this.db.unreferencedAttachments().filter((row) => !earlier.has(row.id))
    const orphansDue = orphans.filter((row) => due(row.id))
    const pictures = this.db.listAttachments()
    this.attachments.sweepSmall(new Set(pictures.map((row) => row.id)))
    const known = new Set(pictures.flatMap((row) => [row.fileName, row.previewName]))
    const straysDue = this.attachments.fileNames().filter((name) => !known.has(name) && due(name))
    let removed = 0
    if (orphansDue.length + straysDue.length > 0) {
      const needed = neededPictures(this.backupDir)
      for (const row of orphansDue) {
        if (needed(row.id)) continue
        this.db.deleteAttachment(row.id)
        delete waited[row.id]
        removed++
        try {
          this.attachments.remove(row)
        } catch {
          // Without a record now: it goes as a stray.
        }
      }
      for (const name of straysDue) if (!needed(pictureOf(name)) && this.attachments.removeFile(name)) delete waited[name]
    }
    this.db.setSetting(UNUSED_SETTING, { at: now, waited })
    // How 0.9.0 counted it: left behind, a start of 0.9.0 would go by an old date.
    this.db.deleteSetting('orphanedAttachments')
    return { removed, waiting: orphans.filter((row) => row.id in waited).length }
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

  /**
   * Once in the life of a notes file: the slips autocorrect always fixes (teh, didnt, im) that an
   * earlier version put in his dictionary when he deleted the space after a fix. They are taken
   * out, so they are fixed again. One he adds himself after this stays. Returns what was taken out.
   */
  forgetListedSlips(at: number = Date.now()): string[] {
    if (this.db.getSetting<unknown>(LISTED_SLIPS_SETTING) != null) return []
    const { spellingWords } = this.getPreferences()
    const slips = spellingWords.filter(isListedSlip)
    if (slips.length > 0) this.setPreferences({ spellingWords: spellingWords.filter((word) => !isListedSlip(word)) })
    this.db.setSetting(LISTED_SLIPS_SETTING, { version: 1, at, words: slips })
    return slips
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
      ...(typeof value?.writer === 'string' ? { writer: value.writer } : {}),
      ...(pageStamp(value?.pageAt) > 0 ? { pageAt: value!.pageAt } : {})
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

  /** The copy of the app that was entered to start with Windows (src/main/autostart.ts). */
  readonly startupCopy = {
    get: (): string | null => {
      const copy = this.db.getSetting<unknown>('startupCopy')
      return typeof copy === 'string' ? copy : null
    },
    set: (copy: string): void => this.db.setSetting('startupCopy', copy)
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whose file it is: they are named by the picture's id ("<id>.png", "<id>.preview.webp"). */
const pictureOf = (fileName: string): string => fileName.split('.')[0]!

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Thu Nov 19" for a trading day ('2026-11-19'). Plain arithmetic on the date itself: no clock, no locale. */
function dayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number)
  const at = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1))
  return Number.isNaN(at.getTime()) ? day : `${WEEKDAYS[at.getUTCDay()]} ${MONTHS[at.getUTCMonth()]} ${at.getUTCDate()}`
}

/** How a trashed entry is named in the Trash panel: its day, then how its paragraph starts. One of the Funded calendar, or of both, says so first. */
export function entryTrashLabel(data: Pick<EntryData, 'day' | 'rawText' | 'shots'> & Partial<Pick<EntryData, 'kind' | 'dayNotes' | 'book' | 'legs'>>, max = 80): string {
  const books = calendarsOf({ legs: data.legs ?? [], ...(data.book ? { book: data.book } : {}) })
  const day = `${books.includes('funded') ? `${calendarNames(books)} · ` : ''}${dayLabel(data.day)}`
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
