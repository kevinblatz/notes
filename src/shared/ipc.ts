/** IPC channel names shared by the main process and the preload bridge. */
export const IPC = {
  snapshot: 'tn:snapshot',
  qChart: 'tn:q:chart',
  qActive: 'tn:q:active',
  qVoiceReady: 'tn:q:voice-ready',
  qVoiceTranscribe: 'tn:q:voice-transcribe',
  createNote: 'tn:note:create',
  saveNote: 'tn:note:save',
  discardNote: 'tn:note:discard',
  noteVersions: 'tn:note:versions',
  noteVersion: 'tn:note:version',
  trashNote: 'tn:note:trash',
  restoreNote: 'tn:note:restore',
  listTrash: 'tn:trash:list',
  purge: 'tn:trash:purge',
  saveLayout: 'tn:layout:save',
  saveDraft: 'tn:draft:save',
  /** What the window keeps in the browser's storage, as the notes file has it (shared/pageStore.ts). */
  pageStore: 'tn:page:load',
  /** The same, answered before the page starts (preload). */
  pageStoreNow: 'tn:page:load-now',
  savePageStore: 'tn:page:save',
  /** Every line of Q's chat, or of what he told it he did (shared/qDays.ts). */
  loadDays: 'tn:page:days',
  setPins: 'tn:pins:set',
  importImage: 'tn:image:import',
  keepSmallPicture: 'tn:image:small',
  setPreferences: 'tn:prefs:set',
  setShortcut: 'tn:shortcut:set',
  suspendShortcut: 'tn:shortcut:suspend',
  setHotkey: 'tn:hotkey:set',
  setHotkeyEnabled: 'tn:hotkey:enable',
  /** window -> main, no reply: quick note or the risk calculator is done; give the keyboard back. */
  endTyping: 'tn:hotkey:end-typing',
  ensureSessionLog: 'tn:session-log:ensure',
  copyContracts: 'tn:risk:copy',
  windowAction: 'tn:window:action',
  setSession: 'tn:session:set',
  exportBackup: 'tn:backup:export',
  inspectBackup: 'tn:backup:inspect',
  runImport: 'tn:backup:import',
  loadJournal: 'tn:journal:load',
  saveJournalConfig: 'tn:journal:config',
  exportJournalCsv: 'tn:journal:export-csv',
  createEntry: 'tn:entry:create',
  saveEntry: 'tn:entry:save',
  trashEntry: 'tn:entry:trash',
  restoreEntry: 'tn:entry:restore',
  /** The trades from a file that are in Trash (the import knows them). */
  trashedTrades: 'tn:entry:trashed-trades',
  discardEntry: 'tn:entry:discard',
  /** The copier's exports waiting in the Downloads folder (ids, names, sizes, times: never a path). */
  listImportFiles: 'tn:import:list',
  /** The text of one of them, by the id the listing gave. */
  readImportFile: 'tn:import:read',
  openExternal: 'tn:open-external',
  /** Put a stored picture on the clipboard. The window names it by its id. */
  copyPicture: 'tn:picture:copy',
  /** Save a stored picture, as it was added, to the place he picks in a save dialog. */
  savePicture: 'tn:picture:save',
  /** The Bias view's market snapshot. */
  bias: 'tn:bias',
  /** The one-minute candles there are of a trading day. */
  dayCandles: 'tn:day-candles',
  /** Put a TradingView indicator's code on the clipboard. The window names which of the two; the code is the app's own. */
  copyIndicator: 'tn:bias:copy-indicator',
  /** Put the chart's written read for a contract on the clipboard, as plain text. The window names the contract only. */
  copyRead: 'tn:bias:copy-read',
  openDataFolder: 'tn:open-data-folder',
  showInFolder: 'tn:show-in-folder',
  edit: 'tn:edit',
  flushDone: 'tn:flush-done',
  unsaved: 'tn:unsaved',
  /** window -> main, no reply: an error in the page, for the error log. */
  pageError: 'tn:page-error',
  openErrors: 'tn:open-errors',
  startup: 'tn:startup',
  /** Keeping his computers the same (shared/sync/types.ts). `look`: also look for cloud folders again. */
  syncState: 'tn:sync:state',
  syncLook: 'tn:sync:look',
  /** Through a place found here, by its id; null: he picks a folder. */
  syncStart: 'tn:sync:start',
  syncStop: 'tn:sync:stop',
  /** Nothing of his in this app yet. */
  syncBare: 'tn:sync:bare',
  /** The notes that came in, and the board as it is now. */
  syncRead: 'tn:sync:read',
  /** window -> main, no reply: the answers to 'sync-settle' and 'sync-page'. */
  syncSettled: 'tn:sync:settled',
  syncPaged: 'tn:sync:paged',
  /** window -> main, no reply: the pointer came onto the page (true) or left it (false). */
  pointer: 'tn:window:pointer',
  /** window -> main, no reply: show this opacity now because the user is adjusting it (null: done). */
  opacityPreview: 'tn:window:opacity-preview',
  /** main -> window */
  event: 'tn:event'
} as const

export type QChartResult =
  | { ok: true; dataUrl: string; title: string; width: number; height: number; pageOnly: boolean }
  | { ok: false; message: string }

export type WindowAction = 'hide' | 'minimize' | 'toggle-maximize' | 'reload' | 'quit' | 'dock-left' | 'dock-right'

/** A platform's export found in the Downloads folder, as the window sees it: no path, only an id to read it by. */
export interface ImportFileInfo {
  id: string
  name: string
  /** Bytes. */
  size: number
  /** When it was last changed (ms). */
  modifiedAt: number
}
