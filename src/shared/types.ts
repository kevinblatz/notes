/**
 * Shared data model. Everything here is plain JSON so it can cross the IPC bridge,
 * be written to SQLite, and be exported in a backup without translation.
 */
import { DEFAULT_CANDLE_MINUTES, type CandleMinutes } from './candles'
import { DEFAULT_HOTKEYS, type HotkeyBindings, type HotkeyId } from './hotkeys'
import type { InstrumentKey, StopUnit } from './risk'
import type { NotMissed } from './notMissed'
import type { QMark } from './qSwitch'
import type { SyncApplied, SyncPage, SyncState } from './sync/types'
import type { Entry, EntryData } from './trades/types'

/** ProseMirror/Tiptap-compatible structured document. This is the source of truth for note content. */
export interface RichMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface RichNode {
  type: string
  attrs?: Record<string, unknown>
  content?: RichNode[]
  marks?: RichMark[]
  text?: string
}

export interface RichDoc {
  type: 'doc'
  content?: RichNode[]
}

export interface Note {
  id: string
  /**
   * Record type. Only 'note' exists today. A future trading journal can add kinds such as
   * 'trade' and keep their structured fields in `extra` (or a dedicated table) without
   * changing how notes are stored, laid out, pinned or searched.
   */
  kind: string
  title: string | null
  content: RichDoc
  /** Derived from content on every save; used for search, snippets and fallback labels. */
  plainText: string
  /** Image captions, derived from content on every save. */
  captions: string
  tags: string[]
  collapsed: boolean
  createdAt: number
  updatedAt: number
  deletedAt: number | null
  /** Incremented on every successful save. A save must name the revision it was based on. */
  revision: number
  /** Reserved for future structured fields (trade symbol, direction, R multiple, ...). */
  extra: Record<string, unknown>
}

/** A board row holds one note (full width) or two notes (a side-by-side pair, left to right). */
export interface BoardRow {
  id: string
  notes: string[]
}

export interface BoardLayout {
  rows: BoardRow[]
}

/**
 * Where a note goes on the board.
 *  - row:  becomes a new full-width row at `index` (0 = top, rows.length = bottom).
 *  - slot: joins the row `rowId` at position `index` (0 = left of everything in that row).
 *          If the row already holds two notes, one of them is displaced into its own adjacent
 *          row; see `insertNote` in layout.ts for the exact rule.
 */
export type Placement = { kind: 'row'; index: number } | { kind: 'slot'; rowId: string; index: number }

/** Remembered board position of a trashed note so restoring puts it back where it was. */
export interface TrashOrigin {
  rowIndex: number
  slot: number
  partnerId: string | null
  /** Last note of the row that was above it (null = it was in the top row). Absent in older records. */
  previousNoteId?: string | null
}

export interface AttachmentMeta {
  id: string
  mime: string
  width: number | null
  height: number | null
  byteSize: number
  originalName: string | null
  hasPreview: boolean
  createdAt: number
}

export type FontKey = 'sans' | 'serif' | 'mono' | 'system'
export type ThemeKey = 'charcoal' | 'midnight' | 'paper'
export type DockSide = 'left' | 'right'
export type ReducedMotion = 'system' | 'on' | 'off'

export interface Preferences {
  dockSide: DockSide
  alwaysOnTop: boolean
  launchAtStartup: boolean
  /** Electron accelerator string, e.g. "`" (the default) or "Control+Shift+Space". */
  shortcut: string
  /**
   * 2 from 0.9.x, when the show/hide key moved to the backtick (`). A profile saved before has no
   * revision: if its key was still the old default, Ctrl+Shift+Space, it moves to ` once
   * (loadPreferences). Any key chosen after that stays.
   */
  shortcutRevision: number
  /** The show/hide shortcut is registered at all (it can be switched off in Settings). */
  shortcutEnabled: boolean
  /** The trading hotkeys (quick note, snapshot, risk calculator, ...). */
  hotkeys: HotkeyBindings
  fontFamily: FontKey
  fontSize: number
  theme: ThemeKey
  reducedMotion: ReducedMotion
  /** How opaque the notes window is, from MIN_WINDOW_OPACITY to 1 (solid). */
  windowOpacity: number
  /**
   * While see-through: turn solid while the pointer is over the notes or they have the keyboard.
   * Off by default, so notes taken over something stay see-through while you write them.
   */
  opacitySolidOnHover: boolean
  /** The formatting bar under an open note is folded away. */
  formatBarCollapsed: boolean
  /** The see-through opacity last chosen (below 1); the see-through hotkey goes back to it. */
  seeThroughOpacity: number
  /** The candle countdown chip is showing in the title bar. */
  candleTimer: boolean
  candleMinutes: CandleMinutes
  /** A soft chime at each candle close. */
  candleChime: boolean
  /** Risk calculator: the instrument, dollar risk (in cents) and stop unit last used. */
  riskInstrument: InstrumentKey
  riskCents: number | null
  riskUnit: StopUnit
  /** Underline misspelled words (the app's own checker; Organize works either way). */
  spellcheck: boolean
  /** Fix a word as soon as it is typed, when the checker is certain (Speller.sureFix). */
  autocorrect: boolean
  /** Words added to the spelling dictionary with "Add to dictionary": never underlined or changed. */
  spellingWords: string[]
  /**
   * On the board, a card leaves out a note's empty lines and cuts a long note short with a fade.
   * Only how the card is drawn: the note itself is never changed. Off shows every card whole.
   */
  compactCards: boolean
  /**
   * The daily banner: from 8:30 AM Chicago, a big banner across the top of the screen until its X
   * is clicked (src/shared/dailyBanner.ts).
   */
  dailyBanner: boolean
}

export const DEFAULT_PREFERENCES: Preferences = {
  dockSide: 'right',
  alwaysOnTop: true,
  launchAtStartup: false,
  shortcut: '`',
  shortcutRevision: 2,
  fontFamily: 'sans',
  fontSize: 17,
  theme: 'charcoal',
  reducedMotion: 'system',
  windowOpacity: 1,
  opacitySolidOnHover: false,
  formatBarCollapsed: false,
  shortcutEnabled: true,
  hotkeys: DEFAULT_HOTKEYS,
  seeThroughOpacity: 0.7,
  candleTimer: false,
  candleMinutes: DEFAULT_CANDLE_MINUTES,
  candleChime: true,
  riskInstrument: 'MES',
  riskCents: null,
  riskUnit: 'points',
  spellcheck: true,
  autocorrect: true,
  spellingWords: [],
  compactCards: true,
  dailyBanner: true
}

export interface ShortcutStatus {
  accelerator: string
  /** False when the user switched this shortcut off in Settings. */
  enabled: boolean
  registered: boolean
  /** Human-readable reason when registration failed. */
  error: string | null
}

/** One global hotkey as the system has it right now. */
export interface HotkeyStatus extends ShortcutStatus {
  id: HotkeyId
}

export type HotkeyStatuses = Record<HotkeyId, HotkeyStatus>

export interface WindowStatus {
  dock: DockSide | 'custom'
  alwaysOnTop: boolean
  focused: boolean
  maximized: boolean
  /** On the screen: neither hidden nor minimized. */
  shown: boolean
}

export interface SessionInfo {
  /** Note that was open in the editor when the app last stopped, if it still exists. */
  openNoteId: string | null
  /** True when the previous run did not shut down cleanly. */
  recoveredFromUncleanExit: boolean
}

export interface AppInfo {
  version: string
  /** Which build of that version: "131-4ff8f37" from GitHub, "local-…" made by hand. */
  build: string
  dataDir: string
  platform: string
  schemaVersion: number
  /** There is something in the error log (src/main/errorLog.ts). */
  errors: boolean
}

/** Whether Windows starts the app when he signs in. "switched-off": its entry is there, and Task Manager has it off. */
export type Startup = 'on' | 'off' | 'switched-off'

/** An error of the page as it is sent to the error log: its own object cannot cross over. */
export interface PageError {
  /** The part of the window it was in. */
  where: string
  name: string
  message: string
  stack: string
}

/** Everything the window needs at startup, in one round trip. */
export interface Snapshot {
  notes: Note[]
  layout: BoardLayout
  pins: string[]
  preferences: Preferences
  trashCount: number
  session: SessionInfo
  /** What he typed or drew that has no note or trade yet, by its box (main/store/library.ts `saveDraft`). */
  drafts: Record<string, string>
  shortcut: ShortcutStatus
  hotkeys: HotkeyStatuses
  window: WindowStatus
  app: AppInfo
  /** Test runs can set the app's clock; 0 in normal use. */
  clockOffsetMs: number
}

/** One thing in Trash: a note, or a journal entry. */
export interface TrashEntry {
  id: string
  kind: 'note' | 'entry'
  /** A note's title or first line; an entry's day and the start of its paragraph. */
  label: string
  snippet: string
  imageCount: number
  deletedAt: number
}

export interface CreateNoteInput {
  id: string
  title: string | null
  content: RichDoc
  tags: string[]
  placement: Placement
  /** The q switch, when he flipped it before the note was first written (shared/qSwitch.ts). */
  q?: QMark
}

/** A note as it was before an edit (main/store/history.ts). */
export interface NoteVersion {
  id: number
  /** When the note was last edited before that. */
  at: number
  title: string | null
  /** Its words, or with none its captions. */
  text: string
  words: number
  pictures: number
}

export interface SaveNoteInput {
  id: string
  /** Revision the edit was based on. A mismatch means the save is stale and is rejected. */
  expectedRevision: number
  title?: string | null
  content?: RichDoc
  tags?: string[]
  collapsed?: boolean
  /**
   * The q switch, as he just set it (shared/qSwitch.ts). Stored in the note's extra.q; like
   * collapsing, it is not an edit of his words.
   */
  q?: QMark
  /** What he said of a setup Q read out of the note (shared/notMissed.ts): kept in extra too, and no edit of his words either. */
  notMissed?: NotMissed
}

export type SaveNoteResult =
  | { ok: true; note: Note }
  | { ok: false; reason: 'stale'; current: Note }
  | { ok: false; reason: 'missing' }

export interface CreateNoteResult {
  note: Note
  layout: BoardLayout
}

export interface LayoutResult {
  layout: BoardLayout
  pins: string[]
  trashCount: number
}

export interface RestoreResult extends LayoutResult {
  note: Note
}

export interface ImportImageInput {
  bytes: ArrayBuffer
  name: string | null
  width: number | null
  height: number | null
  preview: { bytes: ArrayBuffer; width: number; height: number } | null
}

export interface ExportResult {
  ok: boolean
  canceled?: boolean
  path?: string
  noteCount?: number
  /** Journal entries in the backup that show in the journal (not in Trash, not the box's unsent draft). */
  entryCount?: number
  attachmentCount?: number
  byteSize?: number
  /** Images a note refers to whose file was missing on disk, so they are not in the backup. */
  missingFiles?: number
  error?: string
}

export interface ImportPreview {
  /** Opaque handle to the inspected file, valid until the next inspection or app exit. */
  token: string
  fileName: string
  createdAt: number | null
  appVersion: string | null
  noteCount: number
  trashedCount: number
  /** Journal entries in the backup that show in the journal (not in Trash, not the box's unsent draft). */
  entryCount: number
  trashedEntryCount: number
  attachmentCount: number
  pinCount: number
  /** Images that notes or journal entries reference but the archive does not contain. */
  missingAttachments: number
  /** Notes in the backup whose ID already exists in the current collection. */
  overlappingNotes: number
  /** Journal entries in the backup whose ID already exists in the current collection. */
  overlappingEntries: number
  warnings: string[]
  currentNoteCount: number
  /** Journal entries here now, counted the same way as `entryCount`. */
  currentEntryCount: number
}

export type ImportMode = 'merge' | 'replace'

export interface ImportResult {
  ok: boolean
  mode: ImportMode
  /** Notes. */
  added: number
  skipped: number
  copied: number
  /** Journal entries: brought in (or added to the page a day has here), and here already. */
  entriesAdded: number
  entriesSkipped: number
  /** Entries here of which the backup says something else: the ones here stayed, the backup's version went to Trash. */
  entriesCopied: number
  attachmentsImported: number
  missingAttachments: number
  /** Where the automatic safety copy of the previous collection was written (replace only). */
  safetyBackupPath: string | null
  /** Notes and entries of the backup that are in Trash here, and stayed there. */
  inTrash: { notes: string[]; entries: string[] }
  /** Q's memory and the window's other small stores as the backup has them, for the window to put in place (state/pageStore.ts). */
  page?: Record<string, string>
  error?: string
}

/** Trashing a journal entry: what Trash holds now, notes and entries together. */
export interface EntryTrashResult {
  trashCount: number
}

export interface EntryRestoreResult extends EntryTrashResult {
  /** The entry, live again; null: it stays in Trash, because its trade is in the journal already (`here`). */
  entry: Entry | null
  /** With no entry: the live one that is this trade. */
  here?: string
  /** It took the place of a live one that had its trade and nothing of his: that one is in Trash now. `was`: its own data before it took that one's numbers. */
  instead?: { id: string; was: EntryData }
}

/** The journal's CSV export: where the file was written, or that the save dialog was closed. */
export type CsvExportResult = { path: string } | { canceled: true }

export type EditCommand = 'cut' | 'copy' | 'paste' | 'pastePlain' | 'selectAll' | 'undo' | 'redo'

/** Events pushed from the main process to the window. */
export interface MainEvents {
  /** Write what is pending. `last`: the app is about to end (Quit, or Windows shutting down). */
  'flush-request': { token: string; last: boolean }
  'shortcut-status': ShortcutStatus
  'window-status': WindowStatus
  'preferences-changed': Preferences
  'data-replaced': null
  'command': { name: 'find' | 'settings' | 'new-note' }
  'hotkey-status': HotkeyStatuses
  /** A hotkey that the window acts on was pressed (or chosen in the tray). */
  'hotkey': HotkeyEvent
  'snapshot': SnapshotEvent
  /** A candle closed (sent by the main process, which keeps time while the window is hidden). */
  'candle-close': { at: number; minutes: CandleMinutes }
  /** Test runs only: the app's clock was moved. */
  'clock': { offsetMs: number }
  /** Undo or Redo in the Mac's menu bar. */
  'menu-edit': { command: 'undo' | 'redo' }
  /** Something failed outside the window: one plain line for him. It is written down already. */
  'trouble': { text: string }
  /** What the "Sync computers" panel shows has changed. */
  'sync-state': SyncState
  /** Something may come in from his other computer: store what he is typing, and say whether it may now. */
  'sync-settle': { token: string }
  'sync-applied': SyncApplied
  'sync-page': SyncPage
}

export type HotkeyEvent =
  /** Typing hotkeys: the window has the keyboard until it calls endTyping(token). */
  | { action: 'quickNote' | 'risk' | 'logTrade'; token: number; at: number }
  | { action: 'openLog'; at: number }
  | { action: 'askQ' | 'backToNotes' }
  | { action: 'seeThrough'; opacity: number }

export type SnapshotEvent =
  | { ok: true; at: number; attachment: AttachmentMeta; width: number; height: number; caption: string; windowShown: boolean; /** No chart was in sight: the picture is of the whole screen. */ wholeScreen: boolean }
  | { ok: false; at: number; message: string; windowShown: boolean }

export interface SessionLogResult {
  note: Note
  /** The board with the log that was made now; null when there was one, and the board is as it was. */
  layout: BoardLayout | null
  created: boolean
}

export const ATTACHMENT_SCHEME = 'tn-attachment'

/** `small`: at most 720 pixels, for a card or a tile (smallPicture.ts); the preview while there is none. */
export function attachmentUrl(id: string, variant: 'small' | 'preview' | 'full'): string {
  return `${ATTACHMENT_SCHEME}://file/${encodeURIComponent(id)}?v=${variant}`
}
