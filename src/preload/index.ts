/**
 * The only bridge between the window and the main process. The page gets a small, fixed set
 * of functions on `window.tn`; it never sees ipcRenderer, Node, or the file system.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { BiasRequest, IndicatorName, MapSymbol } from '@shared/bias/types'
import type { HotkeyId } from '@shared/hotkeys'
import { IPC, type WindowAction } from '@shared/ipc'
import { PAGE_AT_ARG, pageStamp, putPageBack } from '@shared/pageStore'
import type { SyncSettled } from '@shared/sync/types'
import type { CreateEntryInput, JournalConfig, SaveEntryInput } from '@shared/trades/types'
import type {
  CreateNoteInput,
  EditCommand,
  ImportImageInput,
  ImportMode,
  MainEvents,
  PageError,
  Preferences,
  SaveNoteInput
} from '@shared/types'
import type { TnApi } from './api'
import { exposeQAi, invoke } from './qAi'
import { qSpeak } from './qSpeak'
import { Q_HIDDEN } from '@shared/qReplay'
import { exposeReplay } from './qReplay'
import { exposeTradeVideos } from './qTradeVideo'
import { exposeUpgrade } from './upgrade'

type Listener = (payload: unknown) => void
const listeners = new Map<string, Set<Listener>>()

ipcRenderer.on(IPC.event, (_event: IpcRendererEvent, message: { name: string; payload: unknown }) => {
  if (!message || typeof message.name !== 'string') return
  for (const listener of listeners.get(message.name) ?? []) listener(message.payload)
})

const api: TnApi = {
  loadSnapshot: () => ipcRenderer.invoke(IPC.snapshot),
  qActive: (active: boolean) => ipcRenderer.invoke(IPC.qActive, active),
  qChart: () => ipcRenderer.invoke(IPC.qChart),
  qSpeak,
  createNote: (input: CreateNoteInput) => ipcRenderer.invoke(IPC.createNote, input),
  saveNote: (input: SaveNoteInput) => ipcRenderer.invoke(IPC.saveNote, input),
  discardNote: (id: string) => ipcRenderer.invoke(IPC.discardNote, id),
  noteVersions: (id: string) => ipcRenderer.invoke(IPC.noteVersions, id),
  noteVersion: (id: string, version: number) => ipcRenderer.invoke(IPC.noteVersion, { id, version }),
  trashNote: (id: string) => ipcRenderer.invoke(IPC.trashNote, id),
  restoreNote: (id: string) => ipcRenderer.invoke(IPC.restoreNote, id),
  listTrash: () => ipcRenderer.invoke(IPC.listTrash),
  purge: (ids: string[] | 'all') => ipcRenderer.invoke(IPC.purge, ids),
  saveLayout: (layout) => ipcRenderer.invoke(IPC.saveLayout, layout),
  setPins: (ids: string[]) => ipcRenderer.invoke(IPC.setPins, ids),
  saveDraft: (key: string, text: string | null) => ipcRenderer.invoke(IPC.saveDraft, { key, text }),
  pageStore: () => ipcRenderer.invoke(IPC.pageStore),
  savePageStore: (changes, more) => ipcRenderer.invoke(IPC.savePageStore, { changes, ...more }),
  loadDays: (kind) => ipcRenderer.invoke(IPC.loadDays, kind),
  importImage: (input: ImportImageInput) => ipcRenderer.invoke(IPC.importImage, input),
  keepSmallPicture: (id: string, bytes: ArrayBuffer) => ipcRenderer.invoke(IPC.keepSmallPicture, { id, bytes }),
  setPreferences: (patch: Partial<Preferences>) => ipcRenderer.invoke(IPC.setPreferences, patch),
  setShortcut: (accelerator: string) => ipcRenderer.invoke(IPC.setShortcut, accelerator),
  suspendShortcut: (flag: boolean) => ipcRenderer.invoke(IPC.suspendShortcut, flag),
  setHotkey: (id: HotkeyId, accelerator: string) => ipcRenderer.invoke(IPC.setHotkey, { id, accelerator }),
  setHotkeyEnabled: (id: HotkeyId, enabled: boolean) => ipcRenderer.invoke(IPC.setHotkeyEnabled, { id, enabled }),
  endTyping: (token: number) => ipcRenderer.send(IPC.endTyping, token),
  ensureSessionLog: (at: number) => ipcRenderer.invoke(IPC.ensureSessionLog, at),
  copyContracts: (count: number) => ipcRenderer.invoke(IPC.copyContracts, count),
  windowAction: (action: WindowAction) => ipcRenderer.invoke(IPC.windowAction, action),
  setSession: (openNoteId: string | null) => ipcRenderer.invoke(IPC.setSession, openNoteId),
  exportBackup: () => ipcRenderer.invoke(IPC.exportBackup),
  inspectBackup: () => ipcRenderer.invoke(IPC.inspectBackup),
  runImport: (token: string, mode: ImportMode) => ipcRenderer.invoke(IPC.runImport, { token, mode }),
  loadJournal: (zone?: string) => ipcRenderer.invoke(IPC.loadJournal, zone),
  saveJournalConfig: (config: JournalConfig) => ipcRenderer.invoke(IPC.saveJournalConfig, { config }),
  createEntry: (input: CreateEntryInput) => ipcRenderer.invoke(IPC.createEntry, input),
  saveEntry: (input: SaveEntryInput) => ipcRenderer.invoke(IPC.saveEntry, input),
  trashEntry: (id: string, undone?: boolean) => ipcRenderer.invoke(IPC.trashEntry, { id, ...(undone ? { undone } : {}) }),
  restoreEntry: (id: string) => ipcRenderer.invoke(IPC.restoreEntry, { id }),
  trashedTrades: () => ipcRenderer.invoke(IPC.trashedTrades),
  discardEntry: (id: string) => ipcRenderer.invoke(IPC.discardEntry, { id }),
  listImportFiles: () => ipcRenderer.invoke(IPC.listImportFiles),
  readImportFile: (id: string) => ipcRenderer.invoke(IPC.readImportFile, id),
  exportJournalCsv: (text: string, suggestedName: string) => ipcRenderer.invoke(IPC.exportJournalCsv, { text, suggestedName }),
  copyPicture: (id: string, png?: ArrayBuffer) => ipcRenderer.invoke(IPC.copyPicture, { id, png }),
  savePicture: (id: string, suggestedName: string) => ipcRenderer.invoke(IPC.savePicture, { id, suggestedName }),
  openExternal: (url: string) => ipcRenderer.invoke(IPC.openExternal, url),
  bias: (request: BiasRequest) => ipcRenderer.invoke(IPC.bias, request),
  dayCandles: (day: string) => ipcRenderer.invoke(IPC.dayCandles, day),
  copyIndicator: (which: IndicatorName) => ipcRenderer.invoke(IPC.copyIndicator, which),
  copyRead: (symbol: MapSymbol) => ipcRenderer.invoke(IPC.copyRead, symbol),
  openDataFolder: () => ipcRenderer.invoke(IPC.openDataFolder),
  openErrors: () => ipcRenderer.invoke(IPC.openErrors),
  startup: () => ipcRenderer.invoke(IPC.startup),
  syncState: () => ipcRenderer.invoke(IPC.syncState),
  syncLook: () => ipcRenderer.invoke(IPC.syncLook),
  syncStart: (place: string | null) => ipcRenderer.invoke(IPC.syncStart, place),
  syncStop: () => ipcRenderer.invoke(IPC.syncStop),
  syncBare: () => ipcRenderer.invoke(IPC.syncBare),
  syncRead: (notes: string[]) => ipcRenderer.invoke(IPC.syncRead, notes),
  syncSettled: (said: SyncSettled) => ipcRenderer.send(IPC.syncSettled, said),
  syncPaged: (token: string, ok: boolean) => ipcRenderer.send(IPC.syncPaged, { token, ok }),
  showInFolder: (path: string) => ipcRenderer.invoke(IPC.showInFolder, path),
  edit: (command: EditCommand) => ipcRenderer.invoke(IPC.edit, command),
  flushDone: (token: string, saved: boolean) => ipcRenderer.send(IPC.flushDone, token, saved),
  reportUnsaved: (unsaved: boolean) => ipcRenderer.send(IPC.unsaved, unsaved),
  reportError: (error: PageError) => ipcRenderer.send(IPC.pageError, error),
  reportPointer: (inside: boolean) => ipcRenderer.send(IPC.pointer, inside),
  previewOpacity: (value: number | null) => ipcRenderer.send(IPC.opacityPreview, value),
  on: <K extends keyof MainEvents>(name: K, listener: (payload: MainEvents[K]) => void) => {
    let set = listeners.get(name)
    if (!set) {
      set = new Set()
      listeners.set(name, set)
    }
    const wrapped = listener as Listener
    set.add(wrapped)
    return () => {
      set.delete(wrapped)
    }
  }
}

// Before anything of the page runs: Q's memory and the rest go back into a storage that lost them, or lost the last of them.
try {
  const page = (globalThis as unknown as { localStorage: Parameters<typeof putPageBack>[0] }).localStorage
  const at = pageStamp(process.argv.find((arg) => arg.startsWith(PAGE_AT_ARG))?.slice(PAGE_AT_ARG.length))
  putPageBack(page, () => ipcRenderer.sendSync(IPC.pageStoreNow) as Record<string, string>, at)
} catch {
  // Then the page starts without them, and they are still in the notes file.
}

contextBridge.exposeInMainWorld('tn', api)
contextBridge.exposeInMainWorld('qVoice', {
  available: () => ipcRenderer.invoke(IPC.qVoiceReady),
  onHidden: (cancel: () => void) => {
    const hide = () => cancel()
    ipcRenderer.on(Q_HIDDEN, hide)
    return () => { ipcRenderer.removeListener(Q_HIDDEN, hide) }
  },
  transcribe: (wav: ArrayBuffer) => invoke<string>(IPC.qVoiceTranscribe, wav)
})
exposeQAi()
exposeReplay()
exposeTradeVideos()
exposeUpgrade()
