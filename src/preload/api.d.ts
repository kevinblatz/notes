import type { TradeVideoApi } from '@shared/qTradeVideo'
import type { ReplayApi } from '@shared/qReplay'
import type { BiasRequest, BiasSnapshot, IndicatorName, MapSymbol } from '@shared/bias/types'
import type { PackedCandles } from '@shared/candles/pack'
import type { HotkeyId } from '@shared/hotkeys'
import type { DayChanges, DayKind, DayRow } from '@shared/qDays'
import type { ImportFileInfo, QChartResult, WindowAction } from '@shared/ipc'
import type { SyncNotes, SyncSettled, SyncState } from '@shared/sync/types'
import type { CreateEntryInput, Entry, JournalConfig, JournalSnapshot, SaveConfigResult, SaveEntryInput, SaveEntryResult } from '@shared/trades/types'
import type {
  AttachmentMeta,
  BoardLayout,
  CreateNoteInput,
  CreateNoteResult,
  CsvExportResult,
  EditCommand,
  EntryRestoreResult,
  EntryTrashResult,
  ExportResult,
  HotkeyStatus,
  HotkeyStatuses,
  ImportImageInput,
  ImportMode,
  ImportPreview,
  ImportResult,
  LayoutResult,
  MainEvents,
  NoteVersion,
  PageError,
  Startup,
  Preferences,
  RestoreResult,
  SaveNoteInput,
  SaveNoteResult,
  SessionLogResult,
  ShortcutStatus,
  Snapshot,
  TrashEntry,
  WindowStatus
} from '@shared/types'

/** The complete surface the window can use. Everything else stays in the main process. */
export interface TnApi {
  loadSnapshot(): Promise<Snapshot>
  qActive(active: boolean): Promise<void>
  qChart(): Promise<QChartResult>
  qSpeak(voice: string, text: string): Promise<Uint8Array>
  createNote(input: CreateNoteInput): Promise<CreateNoteResult>
  saveNote(input: SaveNoteInput): Promise<SaveNoteResult>
  /** A note left empty: dropped when it never held anything, else moved to Trash with what it last held (`trashed`). */
  discardNote(id: string): Promise<LayoutResult & { discarded: boolean; trashed: boolean }>
  /** The note as it was before big changes and on earlier days, the newest first. */
  noteVersions(id: string): Promise<NoteVersion[]>
  noteVersion(id: string, version: number): Promise<Pick<CreateNoteInput, 'title' | 'content'> | null>
  trashNote(id: string): Promise<LayoutResult>
  restoreNote(id: string): Promise<RestoreResult | null>
  /** Everything in Trash, notes and journal entries together, newest first. */
  listTrash(): Promise<TrashEntry[]>
  /** Delete from Trash for good. The ids may name notes, journal entries or both. */
  purge(ids: string[] | 'all'): Promise<LayoutResult>
  /** Null: stored just so. Else the board as it had to be put right, so that every note is on it. */
  saveLayout(layout: BoardLayout): Promise<BoardLayout | null>
  setPins(ids: string[]): Promise<string[]>
  /** Keep what a box holds that has no note or trade of its own yet; null forgets it. */
  saveDraft(key: string, text: string | null): Promise<void>
  /** Q's memory and the window's other small stores as the notes file has them (shared/pageStore.ts). */
  pageStore(): Promise<Record<string, string>>
  /** Null forgets a key. `at`: when this was; `days`: what changed in what Q keeps by the day (shared/qDays.ts). */
  savePageStore(changes: Record<string, string | null>, more?: { at: number; days: DayChanges }): Promise<void>
  /** Every line of it, from the first. */
  loadDays(kind: DayKind): Promise<DayRow[]>
  importImage(input: ImportImageInput): Promise<AttachmentMeta>
  /** The small copy of a stored picture (a WebP), made here because only the window can draw. */
  keepSmallPicture(id: string, bytes: ArrayBuffer): Promise<void>
  setPreferences(patch: Partial<Preferences>): Promise<Preferences>
  setShortcut(accelerator: string): Promise<{ status: ShortcutStatus; accepted: boolean }>
  /** Release every global hotkey while a new combination is recorded (false: take them back). */
  suspendShortcut(flag: boolean): Promise<ShortcutStatus>
  /** Give a hotkey a new combination. One another hotkey of this app had is taken from it (`takenFrom`). */
  setHotkey(id: HotkeyId, accelerator: string): Promise<{ status: HotkeyStatus; accepted: boolean; takenFrom: HotkeyId[]; statuses: HotkeyStatuses }>
  setHotkeyEnabled(id: HotkeyId, enabled: boolean): Promise<{ status: HotkeyStatus; accepted: boolean; statuses: HotkeyStatuses }>
  /** Quick note or the risk calculator is closed: the main process gives the keyboard back to where it was. */
  endTyping(token: number): void
  /** The session log of the day `at` belongs to, created at the top of the board if there is none. */
  ensureSessionLog(at: number): Promise<SessionLogResult>
  /** Put a contract count from the risk calculator on the clipboard, as plain text. */
  copyContracts(count: number): Promise<void>
  windowAction(action: WindowAction): Promise<WindowStatus>
  setSession(openNoteId: string | null): Promise<void>
  exportBackup(): Promise<ExportResult>
  inspectBackup(): Promise<ImportPreview | { error: string } | null>
  runImport(token: string, mode: ImportMode): Promise<ImportResult>
  /**
   * Every live journal entry (drafts and day records included) and the journal's config. Asked for on
   * first use of the Trades tab. `zone` is this computer's clock: a new journal starts on it.
   */
  loadJournal(zone?: string): Promise<JournalSnapshot>
  /** Store the config. An account an entry still has a leg on is kept and named in `keptAccountIds`. */
  saveJournalConfig(config: JournalConfig): Promise<SaveConfigResult>
  /** Store a new entry under an id made here (crypto.randomUUID()). The data comes back as stored. */
  createEntry(input: CreateEntryInput): Promise<{ entry: Entry }>
  /** Save an entry on the revision the edit was based on: `stale` brings the stored entry, `missing` means gone or in Trash. */
  saveEntry(input: SaveEntryInput): Promise<SaveEntryResult>
  /** `undone`: an import he took back moves it, he does not throw it away. */
  trashEntry(id: string, undone?: boolean): Promise<EntryTrashResult>
  /** Null when there is no such entry in Trash. With no entry in the result it stays there: its trade is in the journal already. */
  restoreEntry(id: string): Promise<EntryRestoreResult | null>
  /** The trades from a file that are in Trash. */
  trashedTrades(): Promise<Entry[]>
  /** Delete the box's unsent draft for good, only when it is a draft with no words and no picture. */
  discardEntry(id: string): Promise<{ discarded: boolean }>
  /**
   * The copier's exports in the Downloads folder: `.csv` files of the last two days whose first line is a
   * known export's header, newest first. Looked up when asked, never watched. No path crosses over.
   */
  listImportFiles(): Promise<ImportFileInfo[]>
  /** The text of one of those files, by the id the listing gave; null when it is not one of them or is gone. */
  readImportFile(id: string): Promise<{ name: string; text: string } | null>
  /** Write CSV text to a file the user picks in a save dialog. Rejects when the file cannot be written. */
  exportJournalCsv(text: string, suggestedName: string): Promise<CsvExportResult>
  openExternal(url: string): Promise<boolean>
  /**
   * Put a stored picture on the clipboard, for any app. False when it is of a kind the clipboard
   * does not take as it is stored (WebP, GIF): asked again with the same picture as a PNG.
   */
  copyPicture(id: string, png?: ArrayBuffer): Promise<boolean>
  /** Save a stored picture, as it was added, where he picks in a save dialog. */
  savePicture(id: string, suggestedName: string): Promise<{ path: string } | { canceled: true }>
  /**
   * The Bias view's snapshot for a contract. 'fresh' fetches whatever is due first (the only
   * request that goes online); 'cached' answers at once from what was last fetched.
   */
  bias(request: BiasRequest): Promise<BiasSnapshot>
  /** The one-minute candles there are of a trading day (YYYY-MM-DD), each contract by itself and packed (shared/candles/pack.ts); an empty list when there are none. Asks nothing online. */
  dayCandles(day: string): Promise<PackedCandles[]>
  /**
   * Put an indicator's code (for TradingView's Pine Editor) on the clipboard: Session Map (today's
   * six lines) or Key Levels (the week's draws).
   */
  copyIndicator(which: IndicatorName): Promise<void>
  /**
   * Put the chart's written read for a contract on the clipboard as plain text, to paste into a
   * note. False when there is nothing to copy yet.
   */
  copyRead(symbol: MapSymbol): Promise<boolean>
  openDataFolder(): Promise<boolean>
  /** Open the error log beside the notes, when there is one. */
  openErrors(): Promise<boolean>
  /** Whether Windows starts the app when he signs in: asked of Windows. */
  startup(): Promise<Startup>
  /** Keeping his computers the same, as the panel shows it. */
  syncState(): Promise<SyncState>
  /** The same, after looking for cloud folders again. */
  syncLook(): Promise<SyncState>
  /** Go through this place from now on, by its id; null: he picks a folder first. */
  syncStart(place: string | null): Promise<SyncState>
  syncStop(): Promise<SyncState>
  /** Nothing of his is in this app yet. */
  syncBare(): Promise<boolean>
  /** Notes that came in, as they are stored now (those in Trash are left out), and the board. */
  syncRead(notes: string[]): Promise<SyncNotes>
  syncSettled(said: SyncSettled): void
  syncPaged(token: string, ok: boolean): void
  showInFolder(path: string): Promise<void>
  edit(command: EditCommand): Promise<void>
  /** Answer a flush request: `saved` is false when the pending edit could not be written. */
  flushDone(token: string, saved: boolean): void
  /** Tell the main process whether the open note holds writing that is not stored yet. */
  reportUnsaved(unsaved: boolean): void
  /** Write an error of the page into the error log. Quoted text is left out there: it may be his. */
  reportError(error: PageError): void
  /** Tell the main process the pointer came onto the page or left it ("solid while I use it"). */
  reportPointer(inside: boolean): void
  /**
   * Show this window opacity right away, without storing it, because the user is adjusting it
   * (it wins over "solid while I use it" so they can see what they pick). Null ends the preview.
   */
  previewOpacity(value: number | null): void
  on<K extends keyof MainEvents>(name: K, listener: (payload: MainEvents[K]) => void): () => void
}

declare global {
  interface Window {
    tn: TnApi
    qReplay: ReplayApi
    qTradeVideo: TradeVideoApi
    qVoice: {
      onHidden(cancel: () => void): () => void
      available(): Promise<boolean>
      transcribe(wav: ArrayBuffer): Promise<string>
    }
  }
}
