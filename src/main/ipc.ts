/**
 * Every request the window can make of the main process. Each handler checks that the
 * request really comes from the app's own page and validates its arguments before use.
 */
import { copyFile, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { app, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { isValidAccelerator } from '@shared/accelerator'
import { readText } from '@shared/bias/read'
import { packCandles, type PackedCandles } from '@shared/candles/pack'
import { openableUrl } from '@shared/content'
import { bindingsFromPreferences, HOTKEY_IDS, preferencesFromBindings } from '@shared/hotkeys'
import { IPC, type QChartResult } from '@shared/ipc'
import type { QResult } from '@shared/qAi'
import keyLevelsPine from '@shared/map/key-levels.pine?raw'
import sessionMapPine from '@shared/map/session-map.pine?raw'
import { NOT_MISSED_EDGES, NOT_MISSED_KEY } from '@shared/notMissed'
import { isDayKey, isPageKey, MAX_PAGE_VALUE } from '@shared/pageStore'
import { DAY_KINDS } from '@shared/qDays'
import { MAX_USER_WORD_LENGTH, MAX_USER_WORDS } from '@shared/preferences'
import { MAX_CONTRACTS } from '@shared/risk'
import type { SyncNotes, SyncState } from '@shared/sync/types'
import type { CreateEntryInput, EntryData, JournalSnapshot, SaveConfigResult, SaveEntryInput, SaveEntryResult } from '@shared/trades/types'
import type {
  AppInfo,
  CsvExportResult,
  EntryRestoreResult,
  EntryTrashResult,
  ExportResult,
  ImportPreview,
  ImportResult,
  HotkeyStatus,
  HotkeyStatuses,
  Preferences,
  RichDoc,
  SessionInfo,
  SessionLogResult,
  ShortcutStatus,
  Snapshot
} from '@shared/types'
import { autostartSupported, startupState } from './autostart'
import type { BiasService } from './bias'
import type { CandleKeeper } from './candleKeeper'
import { BUILD_ID } from './buildId'
import type { ErrorLog } from './errorLog'
import type { HotkeyController } from './hotkeys'
import type { installTradeVideos } from './qTradeVideo'
import { ImportFiles } from './importFiles'
import type { ShortcutManager } from './shortcut'
import { MAX_IMAGE_BYTES, MAX_PREVIEW_BYTES, sniffImage } from './store/attachments'
import { BACKUP_EXTENSION, BackupReader, exportBackup, importBackup, summarize, timestampForFile } from './store/backup'
import { isHeldElsewhere, SCHEMA_VERSION } from './store/db'
import { DRAFT_KEY, MAX_DRAFT, type Library } from './store/library'
import { plainError, said } from './store/plainError'
import { MAX_TEXT_FILE_BYTES, safeFileName, writeTextFile } from './store/textFile'
import type { SyncRunner } from './syncHost'
import type { WindowManager } from './windowManager'

const zId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const zDoc = z.custom<RichDoc>((value) => typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'doc')
const zTitle = z.string().max(2000).nullable()
const zTags = z.array(z.string().max(200)).max(100)
const zPlacement = z.union([
  z.object({ kind: z.literal('row'), index: z.number().int() }),
  z.object({ kind: z.literal('slot'), rowId: z.string().min(1).max(64), index: z.number().int() })
])
// The q switch as he set it (shared/qSwitch.ts): on or off, and when, on the app's clock.
const zQMark = z.object({ on: z.boolean(), at: z.number().int().nonnegative().max(8.64e15) }).strict()
const zNotMissed = z.object({ key: z.string().regex(NOT_MISSED_KEY), not: z.boolean(), at: z.number().int().nonnegative().max(8.64e15), edges: z.string().regex(NOT_MISSED_EDGES), mine: z.literal(true).optional() }).strict()
const zCreate = z.object({ id: zId, title: zTitle, content: zDoc, tags: zTags, placement: zPlacement, q: zQMark.optional() })
const zSave = z.object({
  id: zId,
  expectedRevision: z.number().int().nonnegative(),
  title: zTitle.optional(),
  content: zDoc.optional(),
  tags: zTags.optional(),
  collapsed: z.boolean().optional(),
  q: zQMark.optional(),
  notMissed: zNotMissed.optional()
})
const zBinary = z.custom<ArrayBuffer | ArrayBufferView>((value) => value instanceof ArrayBuffer || ArrayBuffer.isView(value))
const zImage = z.object({
  bytes: zBinary,
  name: z.string().max(400).nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  preview: z.object({ bytes: zBinary, width: z.number(), height: z.number() }).nullable()
})
const zWindowAction = z.enum(['hide', 'minimize', 'toggle-maximize', 'reload', 'quit', 'dock-left', 'dock-right'])
const zEdit = z.enum(['cut', 'copy', 'paste', 'pastePlain', 'selectAll', 'undo', 'redo'])
const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const zBias = z.object({ symbol: z.enum(['MES', 'MNQ']), mode: z.enum(['cached', 'fresh']), history: z.boolean().optional() }).strict()
const zIndicator = z.enum(['session-map', 'key-levels'])
const zImport = z.object({ token: z.string().max(100), mode: z.enum(['merge', 'replace']) })
const zPointer = z.boolean()
const zPageError = z.object({ where: z.string().max(40), name: z.string().max(100), message: z.string().max(4000), stack: z.string().max(20_000) })
// Any finite number is accepted and then held to the allowed range by the window manager.
const zOpacityPreview = z.number().nullable()
const zHotkeyId = z.enum(HOTKEY_IDS)
const zSetHotkey = z.object({ id: zHotkeyId, accelerator: z.string().max(64) })
const zSetHotkeyEnabled = z.object({ id: zHotkeyId, enabled: z.boolean() })
const zMoment = z.number().int().nonnegative().max(8.64e15)
const zContracts = z.number().int().nonnegative().max(MAX_CONTRACTS)
const zToken = z.number().int().positive()
// The spelling dictionary: a list of short strings. Each word is then checked again (and the
// list capped) by mergePreferences, as every other preference is.
const zSpellingWords = z.array(z.string().max(MAX_USER_WORD_LENGTH * 4)).max(MAX_USER_WORDS * 2)

// The journal. These envelopes check shape and size only: what an entry or the config may hold
// is decided field by field by the sanitisers the store runs on every write (trades/sanitize.ts).
const MAX_ENTRY_JSON = 32 * 1024 * 1024
const MAX_CONFIG_JSON = 4 * 1024 * 1024
/** A plain object whose JSON is no longer than `max` characters. */
const zSizedObject = <T>(max: number): z.ZodType<T> =>
  z.custom<T>((value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
    try {
      return JSON.stringify(value).length <= max
    } catch {
      return false
    }
  })
const zEntryData = zSizedObject<EntryData>(MAX_ENTRY_JSON)
const zCreateEntry = z.object({ id: zId, data: zEntryData })
const zSaveEntry = z.object({ id: zId, expectedRevision: z.number().int().nonnegative(), data: zEntryData })
const zEntryRef = z.object({ id: zId })
const zDraft = z.object({ key: z.string().regex(DRAFT_KEY), text: z.string().max(MAX_DRAFT).nullable() })
const zTrashEntry = z.object({ id: zId, undone: z.boolean().optional() })
const zSaveConfig = z.object({ config: zSizedObject<Record<string, unknown>>(MAX_CONFIG_JSON) })
const zCopyPicture = z.object({ id: zId, png: z.union([z.instanceof(ArrayBuffer), z.instanceof(Uint8Array)]).optional() })
const zSavePicture = z.object({ id: zId, suggestedName: z.string().max(4000) })
const zSmallPicture = z.object({ id: zId, bytes: zBinary })
const zCsvExport = z.object({ text: z.string().max(MAX_TEXT_FILE_BYTES), suggestedName: z.string().max(200) })

function toBytes(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
}

/** Another program holds the notes file: asked again so many times, about four seconds in all, with the app free in between. */
const HELD_TRIES = 12
const HELD_PAUSE_MS = 100

const zPageChanges = z.record(z.string().refine((key) => isPageKey(key) && !isDayKey(key)), z.string().max(MAX_PAGE_VALUE).nullable())
const zDayRow = z.looseObject({ id: z.string().min(1).max(200), at: z.number() })
const zSavePage = z.object({
  changes: zPageChanges,
  at: z.number().int().positive().optional(),
  days: z.record(z.string().refine((key) => isPageKey(key) && isDayKey(key)), z.object({ put: z.array(zDayRow).max(100000), drop: z.array(z.string().max(200)).max(100000) })).optional()
})

/** What the window writes into the collection a backup replaces or adds to. */
const WRITES = new Set<string>([
  IPC.createNote,
  IPC.saveNote,
  IPC.discardNote,
  IPC.trashNote,
  IPC.restoreNote,
  IPC.purge,
  IPC.saveLayout,
  IPC.setPins,
  IPC.importImage,
  IPC.ensureSessionLog,
  IPC.saveJournalConfig,
  IPC.createEntry,
  IPC.saveEntry,
  IPC.trashEntry,
  IPC.restoreEntry,
  IPC.discardEntry
])

export interface IpcContext {
  library: Library
  windows: WindowManager
  shortcuts: ShortcutManager
  hotkeys: HotkeyController
  session: SessionInfo
  /** Apply preference side effects (topmost flag, startup entry, shortcut). */
  applyPreferences: (previous: Preferences, next: Preferences) => void
  quit: () => void
  /** The window reports whether the open note holds writing that is not stored yet. */
  setUnsaved: (unsaved: boolean) => void
  videos: ReturnType<typeof installTradeVideos>
  qActive: (active: boolean) => void
  qChart: () => Promise<QChartResult>
  qVoiceReady: () => boolean
  qVoiceTranscribe: (wav: unknown) => Promise<QResult<string>>
  /** The Bias view’s sources. */
  bias: BiasService
  /** The kept one-minute candles of each trading day. */
  candleKeeper: CandleKeeper
  errors: ErrorLog
  sync: SyncRunner
  /** Test-only switches; all false in normal use. */
  testHooks: { failSaves: boolean; quitChoice: 'ask' | 'keep' | 'quit'; clockOffsetMs: number }
}

/** `busy`: a backup is being written or put in place, or a file dialog is open: nothing may come in from his other computer. */
export function registerIpc(context: IpcContext): { busy: () => boolean } {
  const { library, windows, shortcuts, hotkeys } = context
  // Only the path is remembered between the preview and the import. The archive itself is
  // closed in between, so the file is never held open while the user decides (on Windows an
  // open file cannot be moved, renamed or deleted).
  let pendingImport: { token: string; filePath: string } | null = null
  /** Settles when the import that is running is done; null when none is. */
  let importing: Promise<unknown> | null = null
  /** Requests that open a file dialog, or work on the whole collection, and are not over yet: meanwhile nothing comes in from his other computer. */
  let engaged = 0
  const engage = async <T>(work: () => Promise<T>): Promise<T> => {
    engaged++
    try {
      return await work()
    } finally {
      engaged--
    }
  }
  /** Files written by this run (backups, a CSV export); the only paths "Show file" may reveal. */
  const revealable = new Set<string>()

  const appInfo = (): AppInfo => ({
    version: app.getVersion(),
    build: BUILD_ID,
    dataDir: library.dataDir,
    platform: process.platform,
    schemaVersion: SCHEMA_VERSION,
    errors: context.errors.any
  })

  /** True only for the app's own top-level page in the notes window. */
  const fromApp = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => {
    const frame = event.senderFrame
    return !!frame && frame === event.sender.mainFrame && event.sender === windows.window?.webContents && windows.isTrustedFrameUrl(frame.url)
  }

  /** Register a handler that refuses calls from anything but the app's own top-level page. */
  const handle = <T>(channel: string, fn: (payload: unknown, event: IpcMainInvokeEvent) => T | Promise<T>): void => {
    ipcMain.handle(channel, async (event, payload: unknown) => {
      if (!fromApp(event)) throw new Error('Request refused.')
      // While a backup is being put in place, what he writes waits: it goes into the collection that is there afterwards.
      if (importing && WRITES.has(channel)) await importing
      for (let tries = 1; ; tries++) {
        try {
          return await fn(payload, event)
        } catch (error) {
          if (tries === HELD_TRIES || !isHeldElsewhere(error)) throw said(error, channel === IPC.saveNote)
          await new Promise((resolve) => setTimeout(resolve, HELD_PAUSE_MS))
        }
      }
    })
  }

  const assertWritable = (): void => {
    if (context.testHooks.failSaves) throw new Error('The notes file could not be written (simulated disk failure).')
  }

  handle(IPC.qActive, (active) => context.qActive(z.boolean().parse(active)))
  handle(IPC.qChart, () => context.qChart())
  handle(IPC.qVoiceReady, () => context.qVoiceReady())
  handle(IPC.qVoiceTranscribe, (wav) => context.qVoiceTranscribe(wav))

  handle(IPC.snapshot, (): Snapshot => {
    const state = library.layoutState()
    return {
      notes: library.listLive(),
      layout: state.layout,
      pins: state.pins,
      trashCount: state.trashCount,
      preferences: library.getPreferences(),
      session: context.session,
      drafts: library.getDrafts(),
      shortcut: shortcuts.status(),
      hotkeys: shortcuts.statuses(),
      window: windows.status(),
      app: appInfo(),
      clockOffsetMs: context.testHooks.clockOffsetMs
    }
  })

  handle(IPC.createNote, (payload) => {
    assertWritable()
    return library.createNote(zCreate.parse(payload))
  })

  handle(IPC.saveNote, (payload) => {
    assertWritable()
    return library.saveNote(zSave.parse(payload))
  })

  handle(IPC.discardNote, (payload) => library.discardEmptyNote(zId.parse(payload)))
  handle(IPC.noteVersions, (payload) => library.noteVersions(zId.parse(payload)))
  handle(IPC.noteVersion, (payload) => {
    const { id, version } = z.object({ id: zId, version: z.number().int().positive() }).parse(payload)
    return library.noteVersion(id, version)
  })
  handle(IPC.trashNote, (payload) => library.trashNote(zId.parse(payload)))
  handle(IPC.restoreNote, (payload) => library.restoreNote(zId.parse(payload)))
  handle(IPC.listTrash, () => library.listTrash())
  handle(IPC.purge, (payload) => {
    const ids = z.union([z.literal('all'), z.array(zId).max(100000)]).parse(payload)
    const result = library.purge(ids)
    context.videos.purgeVideoLinks(ids)
    return result
  })
  handle(IPC.saveLayout, (payload) => {
    assertWritable()
    const stored = library.saveLayout(payload)
    return isDeepStrictEqual(stored, payload) ? null : stored
  })
  handle(IPC.pageStore, () => library.getPageStore(false))
  handle(IPC.loadDays, (kind) => library.getDays(z.enum(DAY_KINDS).parse(kind)))
  ipcMain.on(IPC.pageStoreNow, (event) => {
    // The page waits for this answer: there is always one.
    let kept: Record<string, string> = {}
    try {
      if (fromApp(event)) kept = library.getPageStore(false)
    } catch {
      // It starts without.
    }
    event.returnValue = kept
  })
  handle(IPC.savePageStore, (payload) => {
    const { changes, at, days } = zSavePage.parse(payload)
    library.savePageStore(changes, { at, days })
  })

  handle(IPC.saveDraft, (payload) => {
    assertWritable()
    const { key, text } = zDraft.parse(payload)
    library.saveDraft(key, text)
  })
  handle(IPC.setPins, (payload) => library.setPins(z.array(z.string().max(64)).max(100000).parse(payload)))

  handle(IPC.importImage, (payload) => {
    assertWritable()
    const input = zImage.parse(payload)
    const bytes = toBytes(input.bytes)
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error(`The image is larger than ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB.`)
    const preview = input.preview ? toBytes(input.preview.bytes) : null
    return library.importImage({
      bytes,
      name: input.name,
      width: input.width,
      height: input.height,
      preview: preview && preview.byteLength <= MAX_PREVIEW_BYTES && input.preview ? { bytes: preview, width: input.preview.width, height: input.preview.height } : null
    })
  })

  handle(IPC.keepSmallPicture, (payload) => {
    const { id, bytes } = zSmallPicture.parse(payload)
    const row = library.getAttachment(id)
    // While a backup is being put in place, the picture may be another one afterwards.
    if (row && !importing) library.attachments.keepSmall(row, toBytes(bytes))
  })

  handle(IPC.setPreferences, (payload): Preferences => {
    const previous = library.getPreferences()
    const patch = z.record(z.string(), z.unknown()).parse(payload)
    // Hotkeys have their own channels because changing them can fail.
    delete patch.shortcut
    delete patch.shortcutEnabled
    delete patch.hotkeys
    if ('spellingWords' in patch && !zSpellingWords.safeParse(patch.spellingWords).success) delete patch.spellingWords
    if (patch.launchAtStartup === true && !autostartSupported()) delete patch.launchAtStartup
    const next = library.setPreferences(patch)
    // Turned on here while Windows had it switched off: nothing changed in the notes, but it is applied.
    context.applyPreferences('launchAtStartup' in patch ? { ...previous, launchAtStartup: !next.launchAtStartup } : previous, next)
    return next
  })
  handle(IPC.startup, () => startupState())

  /** Store what the hotkeys now are, and let the window know. */
  const storeBindings = (): void => {
    const previous = library.getPreferences()
    context.applyPreferences(previous, library.setPreferences(preferencesFromBindings(shortcuts.bindings())))
  }

  // The show/hide shortcut alone, as before there were several.
  handle(IPC.setShortcut, (payload): { status: ShortcutStatus; accepted: boolean } => {
    const accelerator = z.string().max(64).parse(payload)
    if (!isValidAccelerator(accelerator)) {
      return { status: { accelerator, enabled: true, registered: false, error: 'That key combination cannot be used as a global shortcut.' }, accepted: false }
    }
    const result = shortcuts.change('toggle', accelerator)
    if (result.accepted) storeBindings()
    const { id: _id, ...status } = result.status
    return { status, accepted: result.accepted }
  })

  handle(IPC.setHotkey, (payload) => {
    const { id, accelerator } = zSetHotkey.parse(payload)
    const result = shortcuts.change(id, accelerator)
    if (result.accepted) storeBindings()
    return { ...result, statuses: shortcuts.statuses() }
  })

  handle(IPC.setHotkeyEnabled, (payload): { status: HotkeyStatus; accepted: boolean; statuses: HotkeyStatuses } => {
    const { id, enabled } = zSetHotkeyEnabled.parse(payload)
    const result = shortcuts.setEnabled(id, enabled)
    if (result.accepted) storeBindings()
    return { ...result, statuses: shortcuts.statuses() }
  })

  handle(IPC.suspendShortcut, (payload) => {
    shortcuts.suspend(z.boolean().parse(payload))
    return shortcuts.status()
  })

  handle(IPC.ensureSessionLog, (payload): SessionLogResult => {
    assertWritable()
    return library.ensureSessionLog(zMoment.parse(payload))
  })

  // Only a whole number of contracts, never anything else: the calculator does arithmetic only.
  handle(IPC.copyContracts, async (payload) => {
    await clipboard.writeText(String(zContracts.parse(payload)))
  })

  handle(IPC.windowAction, (payload) => {
    const action = zWindowAction.parse(payload)
    if (action === 'hide') windows.hide()
    else if (action === 'minimize') windows.minimize()
    else if (action === 'toggle-maximize') windows.toggleMaximize()
    else if (action === 'reload') windows.reload()
    else if (action === 'dock-left' || action === 'dock-right') {
      const side = action === 'dock-left' ? 'left' : 'right'
      library.setPreferences({ dockSide: side })
      windows.dockTo(side)
    } else if (action === 'quit') context.quit()
    return windows.status()
  })

  handle(IPC.setSession, (payload) => {
    const openNoteId = zId.nullable().parse(payload)
    library.setSession({ openNoteId })
  })

  handle(IPC.exportBackup, () => engage(async (): Promise<ExportResult> => {
    const win = windows.window
    if (!win) return { ok: false, error: 'The notes window is not available.' }
    const chosen = await dialog.showSaveDialog(win, {
      title: 'Export backup',
      defaultPath: join(app.getPath('documents'), `Trading Notes ${timestampForFile(Date.now()).slice(0, 10)}.${BACKUP_EXTENSION}`),
      filters: [{ name: 'Trading Notes backup', extensions: [BACKUP_EXTENSION] }]
    })
    if (chosen.canceled || !chosen.filePath) return { ok: false, canceled: true }
    try {
      await windows.requestFlush(1500)
      const summary = await exportBackup(library, chosen.filePath, app.getVersion())
      revealable.add(summary.path)
      return {
        ok: true,
        path: summary.path,
        noteCount: summary.noteCount,
        entryCount: summary.entryCount,
        attachmentCount: summary.attachmentCount,
        byteSize: summary.byteSize,
        missingFiles: summary.missingFiles
      }
    } catch (error) {
      return { ok: false, error: `The backup could not be written: ${plainError(error)}` }
    }
  }))

  handle(IPC.inspectBackup, () => engage(async (): Promise<ImportPreview | { error: string } | null> => {
    const win = windows.window
    if (!win) return null
    const chosen = await dialog.showOpenDialog(win, {
      title: 'Import backup',
      properties: ['openFile'],
      filters: [{ name: 'Trading Notes backup', extensions: [BACKUP_EXTENSION, 'zip'] }]
    })
    const filePath = chosen.filePaths[0]
    if (chosen.canceled || !filePath) return null
    pendingImport = null
    try {
      const reader = await BackupReader.open(filePath)
      try {
        const token = randomUUID()
        pendingImport = { token, filePath }
        return { token, ...summarize(library, reader, app.getVersion()) }
      } finally {
        reader.close()
      }
    } catch (error) {
      return { error: plainError(error) }
    }
  }))

  handle(IPC.runImport, async (payload): Promise<ImportResult> => {
    const { token, mode } = zImport.parse(payload)
    const failed = (error: string): ImportResult => ({
      ok: false, mode, added: 0, skipped: 0, copied: 0, entriesAdded: 0, entriesSkipped: 0, entriesCopied: 0, attachmentsImported: 0, missingAttachments: 0, safetyBackupPath: null, inTrash: { notes: [], entries: [] }, error
    })
    if (!pendingImport || pendingImport.token !== token) return failed('Choose the backup file again.')
    const { filePath } = pendingImport
    pendingImport = null
    const previous = library.getPreferences()
    let reader: BackupReader | null = null
    let result: Awaited<ReturnType<typeof importBackup>>
    let over = (): void => undefined
    try {
      await windows.requestFlush(1500)
      // From here on, so also while a big file is read once more: written now, it would be replaced.
      importing = new Promise<void>((resolve) => (over = resolve))
      // What was just coming in from his other computer is in before the backup's safety copy is made.
      await context.sync.idle(10_000)
      library.db.waitLonger(true)
      // Opened again here, which also re-validates the file in case it changed since the preview.
      reader = await BackupReader.open(filePath)
      result = await importBackup(library, reader, mode, { appVersion: app.getVersion(), videos: context.videos.videoLinks })
    } catch (error) {
      return failed(`Nothing was changed. ${plainError(error)}`)
    } finally {
      importing = null
      over()
      library.db.waitLonger(false)
      reader?.close()
    }
    const { videos } = reader
    // What was in the backup is his collection now: whatever fails from here on, the window shows it.
    try {
      if (result.safetyBackupPath) revealable.add(result.safetyBackupPath)
      context.videos.putVideoLinksBack(videos)
      if (mode === 'replace') {
        if (result.ok) context.videos.purgeVideoLinks('all')
        // A restored hotkey may be taken on this machine; the working one is kept in that case.
        shortcuts.apply(bindingsFromPreferences(library.getPreferences()))
        library.setPreferences(preferencesFromBindings(shortcuts.bindings()))
        context.applyPreferences(previous, library.getPreferences())
        library.setSession({ openNoteId: null })
      }
    } catch (error) {
      console.error('After an import:', error)
    }
    windows.send('data-replaced', null)
    return result
  })

  // ---- the trade journal

  // Every live entry and the config in one answer. Asked for when the Trades tab is first
  // opened, never as part of the start-up snapshot. The window sends its clock's zone: a new
  // journal starts on it (anything that is not a zone falls back to this process's own).
  handle(IPC.loadJournal, (payload): JournalSnapshot => library.openJournal(payload))

  handle(IPC.saveJournalConfig, (payload): SaveConfigResult => {
    assertWritable()
    return library.saveJournalConfig(zSaveConfig.parse(payload).config)
  })

  handle(IPC.createEntry, (payload) => {
    assertWritable()
    const input: CreateEntryInput = zCreateEntry.parse(payload)
    return library.createEntry(input)
  })

  handle(IPC.saveEntry, (payload): SaveEntryResult => {
    assertWritable()
    const input: SaveEntryInput = zSaveEntry.parse(payload)
    return library.saveEntry(input)
  })

  handle(IPC.trashEntry, (payload): EntryTrashResult => {
    assertWritable()
    const input = zTrashEntry.parse(payload)
    return library.trashEntry(input.id, input.undone)
  })

  handle(IPC.trashedTrades, () => library.trashedTrades())

  handle(IPC.restoreEntry, (payload): EntryRestoreResult | null => {
    assertWritable()
    return library.restoreEntry(zEntryRef.parse(payload).id)
  })

  // Like discarding an empty note: tidying up, so it is not held back when saving is failing.
  handle(IPC.discardEntry, (payload) => library.discardEntry(zEntryRef.parse(payload).id))

  // The window builds the CSV from the entries it is showing; here it is only written to the
  // place the user picks. The window suggests a name, never a path.
  // The copier's exports in Downloads. In a test run the folder is the one the test names, and
  // without one nothing is looked at: a test never reads the machine's own Downloads.
  const importFiles = new ImportFiles(
    () => {
      if (process.env.TRADING_NOTES_TEST === '1') return process.env.TRADING_NOTES_DOWNLOADS_DIR || null
      try {
        return app.getPath('downloads')
      } catch {
        return null
      }
    },
    () => Date.now() + context.testHooks.clockOffsetMs
  )
  handle(IPC.listImportFiles, () => importFiles.list())
  handle(IPC.readImportFile, (payload) => importFiles.read(zId.parse(payload)))

  handle(IPC.exportJournalCsv, async (payload): Promise<CsvExportResult> => {
    const { text, suggestedName } = zCsvExport.parse(payload)
    const win = windows.window
    if (!win) throw new Error('The notes window is not available.')
    const chosen = await dialog.showSaveDialog(win, {
      title: 'Export CSV',
      defaultPath: join(app.getPath('documents'), safeFileName(suggestedName, 'csv', `Trading Notes trades ${timestampForFile(Date.now()).slice(0, 10)}`)),
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (chosen.canceled || !chosen.filePath) return { canceled: true }
    try {
      writeTextFile(chosen.filePath, text)
    } catch (error) {
      throw new Error(`The file could not be written: ${plainError(error)}`)
    }
    revealable.add(chosen.filePath)
    return { path: chosen.filePath }
  })

  /** A picture he keeps, by its id; the files are found by its row, never by a name the window gives. */
  const picture = (id: string): { path: string; mime: string; createdAt: number } => {
    const row = library.getAttachment(id)
    if (!row || !library.attachments.hasOriginal(row)) throw new Error('The picture’s file is missing.')
    return { path: library.attachments.originalPath(row), mime: row.mime, createdAt: row.createdAt }
  }

  handle(IPC.copyPicture, async (payload) => {
    const { id, png } = zCopyPicture.parse(payload)
    const stored = picture(id)
    let bytes: Uint8Array
    if (png) {
      bytes = toBytes(png)
      if (bytes.byteLength > MAX_IMAGE_BYTES || sniffImage(bytes)?.mime !== 'image/png') throw new Error('That is not a picture.')
    } else if (stored.mime === 'image/png') bytes = await readFile(stored.path)
    else {
      const read = nativeImage.createFromPath(stored.path)
      if (read.isEmpty()) return false
      bytes = read.toPNG()
    }
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(bytes)], { type: 'image/png' }) })])
    return true
  })

  handle(IPC.savePicture, async (payload) => {
    const { id, suggestedName } = zSavePicture.parse(payload)
    const stored = picture(id)
    const win = windows.window
    if (!win) throw new Error('The notes window is not available.')
    const kind = extname(stored.path).slice(1)
    const chosen = await dialog.showSaveDialog(win, {
      title: 'Save picture as',
      defaultPath: join(app.getPath('pictures'), safeFileName(suggestedName.slice(0, 80), kind, `Chart ${timestampForFile(stored.createdAt)}`)),
      filters: [{ name: 'Picture', extensions: [kind] }]
    })
    if (chosen.canceled || !chosen.filePath) return { canceled: true }
    try {
      await copyFile(stored.path, chosen.filePath)
    } catch (error) {
      throw new Error(`The file could not be written: ${plainError(error)}`)
    }
    revealable.add(chosen.filePath)
    return { path: chosen.filePath }
  })

  handle(IPC.openExternal, async (payload) => {
    const url = openableUrl(payload)
    if (url === null) return false
    await shell.openExternal(url)
    return true
  })

  // The window names a contract and nothing else: no address ever crosses over.
  handle(IPC.bias, (payload) => context.bias.snapshot(zBias.parse(payload)))
  handle(IPC.dayCandles, (payload): PackedCandles[] => context.candleKeeper.day(zDay.parse(payload)).map(({ symbol, candles }) => ({ symbol, bytes: packCandles(candles) })))
  // An indicator's code is the app's own file: the window names which of the two, and nothing it
  // sends reaches the clipboard. (A Windows checkout may hold the file with CRLF line ends; the
  // clipboard always gets plain ones.)
  handle(IPC.copyIndicator, async (payload) => {
    const code = zIndicator.parse(payload) === 'key-levels' ? keyLevelsPine : sessionMapPine
    await clipboard.writeText(code.replace(/\r\n/g, '\n'))
  })
  // The read is worked out here, from the bars held: the window names a contract and no text of its own reaches the clipboard.
  handle(IPC.copyRead, async (payload) => {
    const snapshot = await context.bias.snapshot({ symbol: zBias.shape.symbol.parse(payload), mode: 'cached' })
    if (!snapshot.read) return false
    await clipboard.writeText(readText(snapshot.read))
    return true
  })

  handle(IPC.openDataFolder, async () => (await shell.openPath(library.dataDir)) === '')
  handle(IPC.openErrors, async () => (await shell.openPath(context.errors.file)) === '')

  // ---- keeping his computers the same

  handle(IPC.syncState, (): SyncState => context.sync.state())
  handle(IPC.syncLook, (): Promise<SyncState> => context.sync.look())
  handle(IPC.syncStop, (): Promise<SyncState> => context.sync.stop())
  // The window names a place by its id. A path only ever comes from a dialog here.
  handle(IPC.syncStart, async (payload): Promise<SyncState> => {
    const id = z.string().max(200).nullable().parse(payload)
    if (id !== null) {
      const place = context.sync.state().places.find((one) => one.id === id)
      if (!place) throw new Error('That folder is not there any more.')
      return context.sync.start(place.path, place.name)
    }
    const win = windows.window
    if (!win) throw new Error('The notes window is not available.')
    const chosen = await engage(() => dialog.showOpenDialog(win, { title: 'The folder both computers have', buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory'] }))
    if (chosen.canceled || !chosen.filePaths[0]) return context.sync.state()
    const { folder, name } = context.sync.picked(chosen.filePaths[0])
    return context.sync.start(folder, name)
  })
  handle(IPC.syncBare, () => library.db.countTrash() === 0 && library.listLive().length === 0 && library.db.listLiveEntries().every((entry) => entry.data.draft))
  handle(IPC.syncRead, (payload): SyncNotes => {
    const ids = new Set(z.array(zId).max(100_000).parse(payload))
    return { notes: ids.size === 0 ? [] : library.listLive().filter((note) => ids.has(note.id)), ...library.layoutState() }
  })

  handle(IPC.showInFolder, (payload) => {
    const target = z.string().max(4000).parse(payload)
    // Only files this app itself wrote during this run can be revealed: the exported backup,
    // the automatic safety copies, the journal's CSV export and a picture he saved. The window cannot make Explorer open any other path.
    if (revealable.has(target)) shell.showItemInFolder(target)
  })

  handle(IPC.edit, (payload, event) => {
    const command = zEdit.parse(payload)
    const contents = event.sender
    if (command === 'cut') contents.cut()
    else if (command === 'copy') contents.copy()
    else if (command === 'paste') contents.paste()
    else if (command === 'pastePlain') contents.pasteAndMatchStyle()
    else if (command === 'selectAll') contents.selectAll()
    else if (command === 'undo') contents.undo()
    else contents.redo()
  })

  ipcMain.on(IPC.flushDone, (event, token: unknown, saved: unknown) => {
    if (event.sender !== windows.window?.webContents || typeof token !== 'string') return
    // Anything other than an explicit "false" counts as saved (nothing was pending).
    windows.confirmFlush(token, saved !== false)
  })

  ipcMain.on(IPC.endTyping, (event, token: unknown) => {
    if (!fromApp(event)) return
    const parsed = zToken.safeParse(token)
    if (parsed.success) hotkeys.endTyping(parsed.data)
  })

  ipcMain.on(IPC.unsaved, (event, unsaved: unknown) => {
    if (event.sender !== windows.window?.webContents || typeof unsaved !== 'boolean') return
    context.setUnsaved(unsaved)
  })

  ipcMain.on(IPC.pageError, (event, value: unknown) => {
    if (!fromApp(event)) return
    const parsed = zPageError.safeParse(value)
    if (parsed.success) context.errors.add(parsed.data.where, parsed.data)
  })

  // "Solid while I use it": the page says when the pointer comes onto it and leaves it.
  ipcMain.on(IPC.pointer, (event, inside: unknown) => {
    if (!fromApp(event)) return
    const parsed = zPointer.safeParse(inside)
    if (parsed.success) windows.reportPointer('page', parsed.data)
  })

  // The value being adjusted, at most once a frame while a slider moves; null when done.
  ipcMain.on(IPC.opacityPreview, (event, value: unknown) => {
    if (!fromApp(event)) return
    const parsed = zOpacityPreview.safeParse(value)
    if (parsed.success) windows.previewOpacity(parsed.data)
  })

  return { busy: () => engaged > 0 || importing !== null }
}
