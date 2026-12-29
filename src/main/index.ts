/**
 * Main process entry point: wires the note library, the window, the tray icon, the global
 * shortcut and the IPC bridge together, and owns startup and shutdown.
 */
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, desktopCapturer, dialog, nativeImage, powerMonitor, screen, session } from 'electron'
import { ctParts } from '@shared/bias/clock'
import { type DailyState, HALFWAY_TEXT } from '@shared/upgrade'
import { bindingsFromPreferences, HOTKEY_IDS, type HotkeyId } from '@shared/hotkeys'
import type { WindowGeometry } from '@shared/pageCrop'
import type { Preferences, SessionInfo } from '@shared/types'
import appIcon from '../../resources/icon.png?asset'
import trayIco from '../../resources/tray.ico?asset'
import trayPng from '../../resources/tray.png?asset'
import trayMac from '../../resources/tray-mac.png?asset'
import { applyAutostart, AUTOSTART_ARG, followAutostart } from './autostart'
import { BannerClock } from './bannerClock'
import { BannerWindow } from './bannerWindow'
import { BiasService, type FetchText } from './bias'
import { CandleKeeper } from './candleKeeper'
import { answerFromStandIns, requestText } from './biasRequest'
import { BUILD_ID } from './buildId'
import { CandleClock } from './candleClock'
import { ERROR_LOG, ErrorLog } from './errorLog'
import { foregroundStatus, keyIsDown } from './foreground'
import { HotkeyController } from './hotkeys'
import { registerIpc } from './ipc'
import { cloudAllowed, installQAi } from './qAi'
import { installQReplay } from './qReplay'
import { installTradeVideos } from './qTradeVideo'
import { installQShell } from './qShell'
import { handleAttachmentRequests, registerAttachmentScheme } from './protocol'
import { ShortcutManager } from './shortcut'
import { captureChart, type CaptureResult, type GetSources, type ReadGeometry } from './snapshot'
import { MAC, openedAtLogin, screenAllowed, setAppMenu } from './mac'
import { recoverNotes } from './recovery'
import { dailyCopyAtStart, dailyCopyRunning } from './store/dailyCopy'
import { Library } from './store/library'
import { plainError, plainReason } from './store/plainError'
import { countMissingPictures, markClosed, prepareProfile, restoreHalfDone, startedWithoutCopy, type StartReport } from './store/upgradeCopy'
import { openSync } from './sync/engine'
import { startSync } from './syncHost'
import { TrayController } from './tray'
import { installUpgrade } from './upgrade'
import { lookUpWindowGeometry, windowGeometryStatus } from './windowGeometry'
import { lockWindowSession } from './windowLock'
import { WindowManager, type ShowMode } from './windowManager'

const isTest = process.env.TRADING_NOTES_TEST === '1'
/** Starts the line an error during Quit is written down with (the desktop tests look for it). */
const QUIT_ERROR_MARK = '[trading-notes] error while quitting:'
/** ... and one that nothing caught while the app runs. */
const ERROR_MARK = '[trading-notes] error:'
/** The app that runs is to end (the setup of a newer version asks for it). Where none runs, nothing starts. */
const QUIT_ARG = '--quit'
/** How often the running app looks whether a new trading day has begun without its copy (store/dailyCopy.ts). */
const DAILY_CHECK_MS = 10 * 60_000
/** How often the Bias sources are looked over for anything due. */
const BIAS_TICK_MS = 15_000

// Notes live under the per-user app data folder. A development run uses its own folder so it
// can never touch real notes; tests point at a throwaway directory.
const dataOverride = process.env.TRADING_NOTES_DATA_DIR
if (dataOverride) app.setPath('userData', dataOverride)
else if (!app.isPackaged) app.setPath('userData', `${app.getPath('userData')} (dev)`)

if (process.platform === 'win32') app.setAppUserModelId('com.tradingnotes.app')

registerAttachmentScheme()

const errors = new ErrorLog(join(app.getPath('userData'), 'library', ERROR_LOG), `${app.getVersion()} (${BUILD_ID})`)
/** The notes window is there: from here on a failure is not a failed start. */
let windowMade = false

// One app, one window: launching the shortcut again brings the existing notes forward.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else if (process.argv.includes(QUIT_ARG)) {
  app.exit(0)
} else {
  main().catch((error: unknown) => {
    errors.add('start', error)
    if (windowMade) console.error(`${ERROR_MARK} ${stackOf(error)}`)
    else return couldNotStart(error)
  })
}

function stackOf(error: unknown): string {
  return error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error)
}

/** Started again as he would start it, with the window up: not hidden, not from sign-in. */
function startAgain(): void {
  // The portable app runs from a folder that is gone once it ends: its own file starts it again.
  const portable = process.env.PORTABLE_EXECUTABLE_FILE
  if (isTest) app.emit('start-again')
  else app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--hidden' && arg !== AUTOSTART_ARG && arg !== '--q'), ...(portable ? { execPath: portable } : {}) })
}

/**
 * A start that fails says why, and ends. Left behind without a window the app would still hold the
 * single-instance lock, and every later start would end at once without a word.
 */
async function couldNotStart(error: unknown): Promise<void> {
  const message = 'Trading Notes could not start.'
  const detail = `${plainError(error)}\n\nNotes folder: ${join(app.getPath('userData'), 'library')}`
  if (isTest) {
    console.error(`[trading-notes] ${message} ${detail}`)
    app.exit(3)
    return
  }
  await app.whenReady()
  const answer = dialog.showMessageBoxSync({ type: 'error', buttons: ['Try again', 'Quit'], defaultId: 0, cancelId: 1, noLink: true, title: 'Trading Notes', message, detail })
  if (answer === 0) startAgain()
  app.exit(answer === 0 ? 0 : 1)
}

async function main(): Promise<void> {
  let windows: WindowManager | null = null
  let tray: TrayController | null = null
  let banner: BannerWindow | null = null
  let library: Library | null = null
  let quitConfirmed = false
  let quitInProgress = false
  /** Started again while it was still quitting: that start ended at the lock, so this one starts anew once it is gone. */
  let startOnceGone = false

  // An error nothing caught is written down (errorLog.ts) and said in one quiet line, and the notes
  // go on. Electron's own way, a box that waits for a click, holds up the window and every hotkey
  // until then: it is only for a start that has no window yet. Once Quit has begun nobody could
  // answer it at all, and the app would wait on it for good, still holding the single-instance lock.
  let toldAt = -Infinity
  process.on('uncaughtException', (error) => {
    const isNew = errors.add(quitInProgress ? 'main, quitting' : 'main', error)
    console.error(`${quitInProgress ? QUIT_ERROR_MARK : ERROR_MARK} ${stackOf(error)}`)
    if (quitInProgress) return
    if (!windows?.window) dialog.showErrorBox('Something went wrong', plainError(error))
    else if (isNew && Date.now() - toldAt > 600_000) {
      toldAt = Date.now()
      windows.send('trouble', { text: 'Something went wrong. Trading Notes keeps running.' })
    }
  })
  process.on('unhandledRejection', (error) => {
    errors.add('main, a promise', error)
    console.error(`${quitInProgress ? QUIT_ERROR_MARK : ERROR_MARK} ${stackOf(error)}`)
  })
  const ended = (what: string, { reason, exitCode }: { reason: string; exitCode: number }): void => {
    if (!quitInProgress && reason !== 'clean-exit') errors.note(`${what} ended: ${reason} (${exitCode})`)
  }
  app.on('render-process-gone', (_event, _contents, details) => ended('the page', details))
  app.on('child-process-gone', (_event, details) => ended(details.name ? `${details.type} ${details.name}` : details.type, details))
  /** What a hotkey or a choice in the tray does. One that fails says so in the window, and nothing stops for it. */
  const attempt =
    <A extends unknown[]>(work: (...args: A) => unknown) =>
    (...args: A): void => {
      const failed = (error: unknown): void => {
        errors.add('a hotkey or the tray', error)
        console.error(`${ERROR_MARK} ${stackOf(error)}`)
        windows?.send('trouble', { text: `That did not work. ${plainReason(error) ?? 'Try it again.'}` })
      }
      try {
        const result = work(...args)
        if (result instanceof Promise) result.catch(failed)
      } catch (error) {
        failed(error)
      }
    }

  // Cold starts and a second launch during startup both wait until the renderer has
  // loaded the library. The normal launcher also leads back from Q to Notes.
  let pendingQ = process.argv.includes('--q')
  let shellReady = false
  /** Quit, once the app can: asked for earlier, it is done then. */
  let quitNow: (() => void) | null = null
  let pendingQuit = false
  app.on('second-instance', (_event, argv) => {
    if (argv.includes(QUIT_ARG)) {
      pendingQuit = true
      quitNow?.()
      return
    }
    if (quitConfirmed) return startAgain()
    if (quitInProgress) startOnceGone = true
    const openQ = argv.includes('--q')
    windows?.show(true)
    if (!shellReady) pendingQ = openQ
    else windows?.send('hotkey', { action: openQ ? 'askQ' : 'backToNotes' })
  })
  // Staying in the tray with no visible window is the normal resting state.
  app.on('window-all-closed', () => undefined)

  // Before anything writes, before the notes database opens and before Chromium opens the page's
  // storage: finish a restore asked for in the last run, and when this version starts here for the
  // first time, copy everything of his first (store/upgradeCopy.ts). A few seconds at most, once.
  const profile = app.getPath('userData')
  const prepare = (): StartReport => {
    try {
      return prepareProfile({ profile, version: app.getVersion(), build: BUILD_ID, now: Date.now() })
    } catch (error) {
      return { atStart: { state: 'failed', from: null, to: app.getVersion(), error: plainError(error) }, restore: null, halfway: restoreHalfDone(profile) }
    }
  }
  // And once every trading day the copy of that day (store/dailyCopy.ts), as silently.
  const copyToday = (report: StartReport): DailyState =>
    report.halfway || report.damage || report.atStart.state === 'failed' ? { state: 'none' } : dailyCopyAtStart({ profile, version: app.getVersion(), build: BUILD_ID, now: Date.now() })
  let startReport = prepare()
  let dailyState = copyToday(startReport)

  await app.whenReady()

  // A restore stopped halfway and could not be put back yet: part of the profile is the copy's and
  // part his. Nothing opens it, so nothing he writes can land in files the next start puts back;
  // that start (Try again) puts everything back first.
  if (startReport.halfway) {
    if (isTest) {
      console.error(`[trading-notes] ${HALFWAY_TEXT.message} ${startReport.restore?.ok === false ? startReport.restore.error : ''}`)
      app.exit(3)
      return
    }
    const answer = dialog.showMessageBoxSync({
      type: 'error',
      buttons: ['Try again', 'Quit'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: 'Trading Notes',
      message: HALFWAY_TEXT.message,
      detail: `${startReport.restore?.ok === false ? `${startReport.restore.error}\n\n` : ''}${HALFWAY_TEXT.detail}`
    })
    if (answer === 0) startAgain()
    app.exit(0)
    return
  }

  // The notes file is missing, empty or damaged: he sees what there is to go on with, and nothing
  // opens it until he has said so (recovery.ts).
  if (startReport.damage) {
    if (!(await recoverNotes(profile, startReport.damage, isTest))) {
      app.exit(isTest ? 3 : 0)
      return
    }
    startReport = { ...prepare(), restore: startReport.restore }
    dailyState = copyToday(startReport)
  }

  // No copy and no change yet: he decides. Under test the start goes on, and Settings says so.
  if (startReport.atStart.state === 'failed') {
    if (!isTest) {
      const answer = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: ['Quit', 'Start without the copy'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: 'Trading Notes',
        message: `Trading Notes could not make its safety copy before starting version ${app.getVersion()}.`,
        detail: `${startReport.atStart.error}\n\nNothing has been changed yet. Quit, make some room or check the notes folder, and start again. Or start now: the copy is tried again at the next start.`
      })
      if (answer === 0) {
        app.exit(0)
        return
      }
    }
    // Written down, so the copy the next start makes says it came after this version ran.
    try {
      startedWithoutCopy(profile, app.getVersion(), startReport.atStart.from, Date.now(), BUILD_ID)
    } catch {
      // Then the next start copies as if this version had not run.
    }
  }

  library = new Library(join(app.getPath('userData'), 'library'))
  const lib = library
  errors.tidy()
  // The database closes last of all: "quit" comes once every window is gone (after app.exit
  // too). It used to close before the window did, and a closing window still has things to say
  // (the pointer left it, it lost the keyboard), each of which looks up a setting. On a slow
  // machine one of them came after the database had closed: an error nothing caught, whose
  // error box nobody saw, and the app never ended.
  app.on('quit', () => {
    try {
      lib.db.wipeOldRemains()
    } catch {
      // At the next quit then: no room for it just now, or another program holds the file.
    }
    lib.close()
    // Its size and time as closed, so the next start can tell an older version wrote it in between
    // (he went back to 0.8.1, then forward again) and copy everything first (store/upgradeCopy.ts).
    try {
      markClosed(profile, app.getVersion(), startReport)
    } catch {
      // Then the next start only copies for a new version, as before.
    }
  })

  // Work out whether the last run ended cleanly, then mark this run as in progress.
  const stored = lib.getSession()
  const openNote = stored.openNoteId ? lib.db.getNote(stored.openNoteId) : null
  const sessionInfo: SessionInfo = {
    openNoteId: openNote && openNote.deletedAt === null ? openNote.id : null,
    recoveredFromUncleanExit: !stored.cleanExit
  }
  // This version's name in the session row: an older version's start drops it, which is how the
  // next start of this one sees that another version used the notes (store/upgradeCopy.ts). When it
  // cannot be written now (another program holds the file, the disk is full), the notes open all the
  // same and it is tried again until it is in.
  const markRunning = (openNoteId: string | null | undefined): void => {
    try {
      lib.setSession({ cleanExit: false, writer: app.getVersion(), ...(openNoteId === undefined ? {} : { openNoteId }) })
    } catch {
      setTimeout(() => {
        if (!quitInProgress) markRunning(undefined)
      }, 5000)
    }
  }
  markRunning(sessionInfo.openNoteId)
  // Trades he only told Q that an older version (0.8.1) saved without their said-only mark get it
  // back before the window loads (store/db.ts restoreSaidMarks).
  let remarked = 0
  try {
    remarked = lib.db.restoreSaidMarks()
  } catch {
    // Tried again at the next start: the marks are kept beside the trades until then.
  }
  // Trades, day pages and single accounts' parts of the Funded calendar that an older version saved
  // without it go back to Funded before the window loads (store/db.ts restoreFundedEntries).
  try {
    lib.db.restoreFundedEntries()
  } catch {
    // Tried again at the next start: the ids are kept beside the trades until then.
  }
  // The times of lines and pictures of a note that an older version (0.8.1) saved without them
  // (store/db.ts restoreLineTimes).
  try {
    lib.db.restoreLineTimes()
  } catch {
    // Tried again at the next start: the times are kept beside the notes until then.
  }
  // At the first start with the rule that a trade he typed is said only until a file confirms it:
  // how many he has, said once in the window (store/db.ts noticeTypedSaid). After the marks are
  // back, so a trade he told Q is not counted as typed.
  let typedSaid = 0
  try {
    typedSaid = lib.db.noticeTypedSaid()
  } catch {
    // Counted at the next start instead: nothing was written.
  }
  // A trade of a file that an older version stored twice counts once (store/db.ts settleDoubled).
  let doubled = 0
  try {
    doubled = lib.db.settleDoubled()
  } catch {
    // Tried again at the next start: nothing was changed.
  }
  // The slips an earlier version learned as his words go out of his dictionary, once.
  let forgottenWords: string[] = []
  try {
    forgottenWords = lib.forgetListedSlips()
  } catch {
    // Tried again at the next start: nothing was written.
  }
  try {
    lib.collectGarbage()
  } catch {
    // Housekeeping only; never block startup on it.
  }

  // Deny by default. Only Q's trusted, visible tab may request microphone audio (qShell).
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  // The app has its own spelling checker (src/shared/spelling.ts). Chromium's is switched off
  // for the whole session, not only in the page (webPreferences.spellcheck), and given no
  // languages, so it never downloads a dictionary. The News and optional Q services
  // issue their requests separately in the main process.
  session.defaultSession.setSpellCheckerEnabled(false)
  if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages([])
  handleAttachmentRequests(lib)
  await lockWindowSession(join(__dirname, '../renderer'), !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL)

  /** A desktopCapturer source as a test describes it: a known picture under a known title. */
  interface TestSource {
    id: string
    name: string
    display_id?: string
    png: string
  }
  const testHooks: {
    failSaves: boolean
    quitChoice: 'ask' | 'keep' | 'quit'
    /** Added to the clock the hotkeys, the session log and the candle timer go by. */
    clockOffsetMs: number
    /** Stand-ins for desktopCapturer's sources; null uses the real thing. */
    desktopSources: TestSource[] | null
    /** Makes capturing fail with this message. */
    captureError: string | null
    /** What Windows would say about the stand-in windows, by source id (frame, GDI region and pages, physical pixels). */
    windowGeometry: Record<string, WindowGeometry> | null
    /** The size the last window pictures were asked for at (set by the stand-in sources). */
    lastWindowThumbnailSize: { width: number; height: number } | null
    /**
     * Stand-ins for the Bias view's sources, by a piece of the address (the first that the address
     * contains answers). Under test nothing is ever fetched: an address with no stand-in fails as
     * if there were no connection.
     */
    biasResponses: Record<string, { status: number; body: string; etag?: string }> | null
    /** The addresses the Bias view asked for, in order. */
    biasAsked: string[]
    /** Everything the last request for each of them carried. */
    biasSent: Record<string, Record<string, string>>
    /** What Windows would say of the pressed hotkey's own key: still down. */
    keyDown: boolean
  } = { failSaves: false, quitChoice: 'ask', clockOffsetMs: 0, desktopSources: null, captureError: null, windowGeometry: null, lastWindowThumbnailSize: null, biasResponses: null, biasAsked: [], biasSent: {}, keyDown: false }
  const now = (): number => Date.now() + testHooks.clockOffsetMs

  // Whether the window holds something of his that is not stored yet: kept up to date by the window,
  // so that it can be read at a moment when there is no time to ask.
  let unsavedInWindow = false
  /** A backup or a file dialog is open (ipc.ts). */
  let engaged = (): boolean => false

  /**
   * Quit, or with `restart` quit and start again (a restore is done at the next start; under test
   * there is no new start, the test starts the app itself). False when he chose to keep editing.
   */
  const quit = async (options: { restart?: boolean } = {}): Promise<boolean> => {
    if (quitInProgress) return true
    quitInProgress = true
    // Give the window a moment to write the edit in progress, and words that are still on their way longer.
    const outcome = (await windows?.requestFlush(2500, true, () => unsavedInWindow)) ?? 'unavailable'
    if (outcome === 'failed') {
      // The note could not be written. Never drop it silently: bring the notes forward and ask.
      windows?.show(true)
      let choice = testHooks.quitChoice
      if (choice === 'ask') {
        const win = windows?.window
        const options = {
          type: 'warning' as const,
          buttons: ['Keep editing', 'Quit anyway'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
          title: 'Trading Notes',
          message: 'What you were writing could not be saved.',
          detail: 'If you quit now, what you typed since the last successful save will be lost. Keep editing to try again or to copy the text somewhere safe.'
        }
        const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
        choice = answer.response === 1 ? 'quit' : 'keep'
      }
      if (choice === 'keep') {
        quitInProgress = false
        startOnceGone = false
        return false
      }
    }
    try {
      // Only a confirmed write counts as a clean exit; otherwise the next start says so.
      if (outcome === 'saved' || outcome === 'unavailable') lib.setSession({ cleanExit: true })
    } catch {
      // If this write fails the next start simply reports an unclean exit.
    }
    // What he just wrote still goes to his other computer when that is quick; else at the next start.
    await sync.close(1500)
    await replay.shutdown()
    windows?.prepareToQuit()
    shortcuts.dispose()
    candles.dispose()
    // The banner goes with the app. Quitting is not its X: a start later the same day shows it again.
    bannerClock.dispose()
    banner?.dispose()
    tray?.destroy()
    quitConfirmed = true
    if (options.restart || startOnceGone) startAgain()
    app.quit()
    // Everything is written (the database closes when "quit" comes). If a window or a helper
    // process still keeps the app from ending (seen now and then on a slow Windows machine), end
    // it anyway: a quit must never leave a process behind that holds the single-instance lock. The timer is
    // kept referenced: in Electron's main process an unreferenced timer may never be woken for
    // (libuv then has nothing it waits on), which is how a quit was still seen hanging after 45 s.
    // Electron ends the process on quit whatever timers are pending, so this one never delays it.
    setTimeout(() => app.exit(0), 5000)
    return true
  }

  const blocked = isTest ? new Set((process.env.TRADING_NOTES_TEST_BLOCKED_SHORTCUTS ?? '').split(',').filter(Boolean)) : new Set<string>()
  // Filled in once the window manager and the hotkey actions exist (they need each other).
  const hotkeyHandlers: Partial<Record<HotkeyId, () => void>> = {}
  const shortcuts = new ShortcutManager(
    Object.fromEntries(HOTKEY_IDS.map((id) => [id, attempt(() => hotkeyHandlers[id]?.())])) as Record<HotkeyId, () => void>,
    blocked,
    () => {
      windows?.send('hotkey-status', shortcuts.statuses())
      windows?.send('shortcut-status', shortcuts.status())
    },
    isTest ? () => testHooks.keyDown : keyIsDown
  )
  // The candle timer keeps time here, because the window's timers slow down while it is hidden.
  const candles = new CandleClock(now, (at, minutes) => windows?.send('candle-close', { at, minutes }))

  const onStatusChange = (): void => {
    if (!windows) return
    windows.send('window-status', windows.status())
    tray?.refresh()
    // The notes come to the front when they are shown or clicked; the banner stays above them.
    banner?.raise()
  }

  // Optional start-up report and keyboard event log, used by scripts/windows-native-check.ps1
  // to confirm on real Windows what the packaged app did.
  const diagnosticsFile = process.env.TRADING_NOTES_DIAGNOSTICS
  const keyboardLog = (how: string): void => {
    if (!diagnosticsFile) return
    try {
      appendFileSync(`${diagnosticsFile}.keyboard.log`, `${JSON.stringify({ at: Date.now(), how })}\n`)
    } catch {
      // Diagnostics are best effort.
    }
  }
  // One line per snapshot: what was captured and what was kept of it (never the picture or its title).
  const snapshotLog = (result: CaptureResult): void => {
    if (!diagnosticsFile) return
    try {
      const line = result.ok ? { at: Date.now(), ok: true, from: result.from, crop: result.crop } : { at: Date.now(), ok: false, message: result.message }
      appendFileSync(`${diagnosticsFile}.snapshot.log`, `${JSON.stringify(line)}\n`)
    } catch {
      // Diagnostics are best effort.
    }
  }

  const manager = new WindowManager({
    library: lib,
    preloadPath: join(__dirname, '../preload/index.js'),
    rendererUrl: !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null,
    rendererFile: join(__dirname, '../renderer/index.html'),
    iconPath: appIcon,
    getPreferences: () => lib.getPreferences(),
    onStatusChange,
    onKeyboardReleased: keyboardLog,
    restart: () => void quit({ restart: true }),
    allowDevTools: !app.isPackaged || isTest,
    pageAt: stored.pageAt ?? 0
  })
  windows = manager
  // Load user32 now rather than at the first hotkey, which must act at once.
  const keyboardReturn = foregroundStatus()
  const snapshotPage = windowGeometryStatus()

  // The daily banner (src/shared/dailyBanner.ts): the window, and the timer that says when.
  const bannerWindow = new BannerWindow({
    rendererUrl: !app.isPackaged && process.env.ELECTRON_RENDERER_URL ? process.env.ELECTRON_RENDERER_URL : null,
    rendererFile: join(__dirname, '../renderer/banner.html'),
    iconPath: appIcon,
    theme: () => lib.getPreferences().theme,
    reducedMotion: () => manager.reducedMotion(),
    allowDevTools: !app.isPackaged || isTest,
    onClosed: (day) => {
      lib.setBannerClosedDay(day)
      bannerClock.check()
    }
  })
  banner = bannerWindow
  const bannerClock = new BannerClock({
    now,
    enabled: () => lib.getPreferences().dailyBanner,
    closedDay: () => lib.getBannerClosedDay(),
    show: (day) => bannerWindow.show(day),
    hide: () => bannerWindow.hide()
  })

  const applyPreferences = (previous: Preferences, next: Preferences): void => {
    if (previous.alwaysOnTop !== next.alwaysOnTop) manager.setAlwaysOnTop(next.alwaysOnTop)
    candles.update(next.candleTimer, next.candleMinutes)
    if (previous.dailyBanner !== next.dailyBanner) bannerClock.check()
    if (previous.theme !== next.theme || previous.reducedMotion !== next.reducedMotion) bannerWindow.refresh()
    if (previous.launchAtStartup !== next.launchAtStartup) applyAutostart(next.launchAtStartup, lib.startupCopy)
    if (previous.dockSide !== next.dockSide) manager.dockTo(next.dockSide)
    if (previous.windowOpacity !== next.windowOpacity || previous.opacitySolidOnHover !== next.opacitySolidOnHover) manager.updateOpacity()
    manager.send('preferences-changed', next)
    tray?.refresh()
  }

  // Stand-in sources for the automated tests. Zero-size requests get no picture, as for real.
  const testSources: GetSources = async (options) => {
    if (testHooks.captureError) throw new Error(testHooks.captureError)
    const wanted = options.types
    if (wanted.includes('window') && options.thumbnailSize && options.thumbnailSize.width > 0) testHooks.lastWindowThumbnailSize = { ...options.thumbnailSize }
    return (testHooks.desktopSources ?? [])
      .filter((source) => wanted.includes(source.id.startsWith('screen:') ? 'screen' : 'window'))
      .map((source) => ({
        id: source.id,
        name: source.name,
        display_id: source.display_id ?? '',
        thumbnail: options.thumbnailSize?.width === 0 ? nativeImage.createEmpty() : nativeImage.createFromBuffer(Buffer.from(source.png, 'base64'))
      }))
  }
  // Stand-in geometry for the stand-in windows: never the real windows of the test machine.
  const testGeometry: ReadGeometry = (sourceId) => {
    const geometry = testHooks.windowGeometry?.[sourceId]
    return geometry ? { ok: true, geometry } : { ok: false, reason: 'no window geometry was given for this stand-in window' }
  }

  const capture = async (chartOnly = false): Promise<CaptureResult> => {
    const standIn = isTest
    const result = await captureChart({
      chartOnly,
      getSources: standIn ? testSources : (options) => desktopCapturer.getSources(options),
      displays: screen.getAllDisplays(),
      cursorDisplay: screen.getDisplayNearestPoint(screen.getCursorScreenPoint()),
      docked: manager.dockedRect(),
      ownTitle: 'Trading Notes',
      allowed: standIn || screenAllowed(),
      readGeometry: standIn ? testGeometry : lookUpWindowGeometry
    })
    snapshotLog(result)
    return result
  }

  const hotkeys = new HotkeyController({
    windows: manager,
    library: lib,
    now,
    applyPreferences,
    capture: () => capture(),
    onSnapshotState: (text) => tray?.setStatus(text)
  })
  // If pressed while the notes library is still loading, deliver one request only
  // once the renderer has installed its listeners.
  const askQ = (): void => {
    if (!shellReady) pendingQ = true
    else hotkeys.askQ()
  }
  Object.assign(hotkeyHandlers, hotkeys.handlers(() => manager.toggle()), { askQ })

  // The Bias view's sources: see biasRequest.ts. Under test the same requests are made, and
  // answered from stand-ins instead of the network.
  if (isTest) {
    answerFromStandIns((url, headers) => {
      testHooks.biasAsked.push(url)
      testHooks.biasSent[url] = Object.fromEntries(headers)
      const key = Object.keys(testHooks.biasResponses ?? {}).find((part) => url.includes(part))
      return key === undefined ? null : testHooks.biasResponses![key]!
    })
  }
  const fetchText: FetchText = requestText
  const bias = new BiasService({ fetchText, now, cacheFile: join(lib.dataDir, 'bias-cache.json') })
  // Each finished trading day's candles are kept out of what News holds (candleKeeper.ts).
  const candleKeeper = new CandleKeeper({ rows: lib.db.candles, feed: bias, entries: () => lib.db.listLiveEntries(), stamp: () => lib.db.entriesStamp(), now })
  const newsTurn = (): Promise<void> => bias.tick().then(() => candleKeeper.tick())
  // The sources are kept fresh for as long as the app runs, each at its own pace (see
  // BiasService.tick), so the view is already filled when it is opened. Tests ask by hand.
  if (!isTest) {
    setTimeout(() => void newsTurn(), 4000)
    const keepFresh = setInterval(() => void newsTurn(), BIAS_TICK_MS)
    app.on('before-quit', () => clearInterval(keepFresh))
  }

  // Left open past 5 PM, the new trading day's copy is made while he works: SQLite writes it out
  // on another thread. At a sleep missed in between, when the computer wakes.
  let copying = false
  const copyRunning = async (): Promise<void> => {
    if (copying || quitInProgress) return
    copying = true
    dailyState = await dailyCopyRunning({ profile, version: app.getVersion(), build: BUILD_ID, now: now() }, (file) => lib.db.copyTo(file))
    copying = false
  }
  setInterval(() => void copyRunning(), DAILY_CHECK_MS)

  installQAi(manager)
  installUpgrade(manager, {
    profile,
    version: app.getVersion(),
    report: startReport,
    cloudAllowed,
    restart: () => quit({ restart: true }),
    now,
    missingPictures: () => countMissingPictures(lib),
    remarked,
    typedSaid,
    doubled,
    daily: () => dailyState,
    forgottenWords
  })
  const videos = installTradeVideos(manager, lib)
  const replay = installQReplay(manager, (active) => tray?.setRecording(active))
  const q = installQShell(manager, appIcon, () => capture(true), () => {
    shellReady = true
    if (pendingQ) {
      pendingQ = false
      hotkeys.askQ()
    }
  }, replay.permit)
  const sync = startSync({
    library: lib,
    windows: manager,
    appVersion: app.getVersion(),
    isTest,
    now: () => Date.now(),
    busy: () => quitInProgress || engaged(),
    open: openSync,
    failed: (what, error) => errors.add(what, error)
  })
  const requests = registerIpc({
    ...q,
    // The page says which tab is in front once it is up (and after every reload): a hotkey pressed before that is answered now.
    qActive: (active) => {
      q.qActive(active)
      hotkeys.pageReady()
    },
    videos,
    library: lib,
    windows: manager,
    shortcuts,
    hotkeys,
    session: sessionInfo,
    applyPreferences,
    quit: () => void quit(),
    setUnsaved: (unsaved) => {
      unsavedInWindow = unsaved
    },
    bias,
    candleKeeper,
    errors,
    sync,
    testHooks
  })
  engaged = requests.busy

  let prefs = lib.getPreferences()
  try {
    if (prefs.launchAtStartup && !followAutostart(lib.startupCopy)) prefs = lib.setPreferences({ launchAtStartup: false })
  } catch (error) {
    // Another program holds the notes file just now. The notes open without it, and the next start sees to it.
    errors.add('start with Windows', error)
  }

  shortcuts.start(bindingsFromPreferences(prefs))
  candles.update(prefs.candleTimer, prefs.candleMinutes)
  // After sleep the next close is worked out afresh (timers do not count time asleep reliably),
  // and the banner's clock looks at once: 8:30 AM may have passed while the computer slept.
  powerMonitor.on('resume', () => {
    candles.reschedule()
    bannerClock.check()
    shortcuts.retry()
    void copyRunning()
    void sync.round()
    // Last night's news and prices are asked for again now, and not when their turn comes.
    if (!isTest) void bias.wake()
  })
  powerMonitor.on('unlock-screen', () => {
    bannerClock.check()
    shortcuts.retry()
    if (!isTest) void bias.wake()
  })

  const startMode: ShowMode = process.argv.includes('--hidden') ? 'hidden' : process.argv.includes(AUTOSTART_ARG) || openedAtLogin() ? 'inactive' : 'focus'
  const win = manager.create(startMode)
  windowMade = true
  replay.attach(win)
  win.webContents.on('did-start-loading', () => hotkeys.pageReset())
  // A page that starts anew holds nothing yet, whatever the one before it last said.
  win.webContents.on('did-navigate', () => (unsavedInWindow = false))
  // The page is handed the session as it was at start-up; loaded again after a crash it needs the note open now.
  win.webContents.on('render-process-gone', () => {
    const id = lib.getSession().openNoteId
    const note = id ? lib.db.getNote(id) : null
    sessionInfo.openNoteId = note && note.deletedAt === null ? note.id : null
    sessionInfo.recoveredFromUncleanExit = false
  })
  // Chromium writes the page's own storage (Q's memory, the day's unplaced write-up) about once a
  // minute: written now, before anything that may be the last chance.
  const storeNow = (): void => win.webContents.session.flushStorageData()
  // Going to sleep, the battery may be empty before it wakes: what he is writing is stored too.
  powerMonitor.on('suspend', () => {
    storeNow()
    void manager.requestFlush(1000).then(storeNow)
  })
  win.on('show', () => {
    shortcuts.retry()
    void sync.round()
  })
  win.on('hide', () => {
    storeNow()
    hotkeys.windowHidden()
    // A shortcut being recorded in Settings has every hotkey released; hidden, the window
    // cannot record anything, and show/hide must work to bring it back.
    shortcuts.suspend(false)
  })

  // Windows is logging off or shutting down: there is no time to ask anything. Have the window
  // write what is pending, and record a clean exit unless the window last reported writing
  // that is not stored. (The answer to the request may not arrive before Windows ends the
  // session, so the decision rests on what the window has already reported.)
  win.on('query-session-end', () => {
    void manager.requestFlush(1000, true).then(storeNow)
    storeNow()
  })
  win.on('session-end', () => {
    storeNow()
    try {
      if (!unsavedInWindow) lib.setSession({ cleanExit: true })
      lib.db.checkpoint()
      // No "quit" comes when Windows ends the session: how the notes were left is noted here, as
      // at a quit, so the next start sees at a glance whether another version used them since.
      markClosed(profile, app.getVersion(), startReport)
    } catch {
      // Nothing more can be done this late.
    }
  })

  const choose = attempt((patch: Partial<Preferences>) => {
    const previous = lib.getPreferences()
    applyPreferences(previous, lib.setPreferences(patch))
  })
  tray = new TrayController(process.platform === 'win32' ? trayIco : MAC ? trayMac : trayPng, {
    toggle: attempt(() => manager.toggle()),
    isShown: () => manager.isShown(),
    quickNote: attempt(() => hotkeys.beginTyping('quickNote')),
    logTrade: attempt(() => hotkeys.beginTyping('logTrade')),
    askQ: attempt(askQ),
    stopReplay: attempt(replay.trayStop),
    snapshot: attempt(() => hotkeys.snapshot()),
    dock: attempt((side) => {
      lib.setPreferences({ dockSide: side })
      manager.dockTo(side)
      manager.send('preferences-changed', lib.getPreferences())
    }),
    isAlwaysOnTop: () => lib.getPreferences().alwaysOnTop,
    setAlwaysOnTop: (flag) => choose({ alwaysOnTop: flag }),
    opacity: () => lib.getPreferences().windowOpacity,
    setOpacity: (value) => choose({ windowOpacity: value }),
    quit: attempt(() => quit())
  }, MAC)
  try {
    tray.create()
  } catch {
    // Some Linux desktops have no tray; the window and shortcut still work.
    tray = null
  }

  // The daily banner. TRADING_NOTES_BANNER is for the checks on a real Windows machine
  // (scripts/windows-native-check.ps1), which cannot wait for 8:30 AM: "now" puts today's banner
  // up at start-up whatever the time, "off" keeps the timer from starting. The desktop tests
  // start the timer themselves, after setting the clock.
  const bannerSwitch = process.env.TRADING_NOTES_BANNER
  if (bannerSwitch === 'now') bannerWindow.show(ctParts(now()).day)
  if (!isTest && bannerSwitch !== 'off') bannerClock.start()

  if (diagnosticsFile) {
    try {
      writeFileSync(
        diagnosticsFile,
        JSON.stringify({
          version: app.getVersion(),
          build: BUILD_ID,
          packaged: app.isPackaged,
          electron: process.versions.electron,
          tray: tray ? tray.state() : { created: false, iconLoaded: false },
          shortcut: shortcuts.status(),
          hotkeys: shortcuts.statuses(),
          keyboardReturn,
          snapshotPage,
          alwaysOnTop: win.isAlwaysOnTop(),
          bounds: win.getBounds(),
          dataDir: lib.dataDir
        })
      )
    } catch {
      // Diagnostics are best effort.
    }
  }

  app.on('before-quit', (event) => {
    if (quitConfirmed) return
    event.preventDefault()
    void quit()
  })
  quitNow = () => void quit()
  if (MAC) {
    setAppMenu({
      show: attempt(() => manager.show(true)),
      hide: attempt(() => manager.hide()),
      minimize: attempt(() => manager.minimize()),
      quit: attempt(() => quit()),
      edit: (command) => manager.send('menu-edit', { command })
    })
    // A click on the icon in the Dock. It also comes with the start itself, which shows the notes its own way.
    app.on('activate', () => {
      if (!manager.arriving && !manager.isShown()) manager.show(true)
    })
    // The Mac is shut down or he logs out: it waits while everything is stored, as at any Quit.
    powerMonitor.on('shutdown', ((event: Electron.Event) => {
      event.preventDefault()
      void quit()
    }) as () => void)
  }
  if (pendingQuit) quitNow()

  if (isTest) {
    // Handles for the automated desktop tests. Never present in a normal run.
    ;(globalThis as Record<string, unknown>).__tnTest = {
      library: lib,
      windows: manager,
      shortcuts,
      hotkeys,
      candles,
      banner: bannerWindow,
      bannerClock,
      tray,
      testHooks,
      quit,
      /** What the upgrade copy and a restore did at this start. */
      startReport,
      /** One look whether a new trading day has begun without its copy (every ten minutes in a real run). */
      copyToday: copyRunning,
      /** Keeping his computers the same: a round by hand (its timer runs only when a test sets its pace). */
      sync,
      /** One turn of the News tab's background refresh (its timer does not run under test). */
      newsTick: () => bias.tick(),
      /** One turn of the keeper of the day's candles, which follows it. */
      candleTurn: () => candleKeeper.tick(),
      /** Move the app's clock to `ms` (the hotkeys, the session log and the candle timer follow). Over once the page has it too: words typed before that were stamped with the old time. */
      setNow: async (ms: number) => {
        const offsetMs = (testHooks.clockOffsetMs = ms - Date.now())
        manager.send('clock', { offsetMs })
        candles.reschedule()
        bannerClock.check()
        const wait = (time: number): Promise<false> => new Promise((resolve) => setTimeout(() => resolve(false), time))
        const hasIt = async (): Promise<boolean> => !manager.window || Promise.race([manager.window.webContents.executeJavaScript(`document.documentElement.dataset.clock === '${offsetMs}'`), wait(1000)])
        for (let tries = 0; tries < 200 && !(await hasIt().catch(() => true)); tries++) await wait(10)
      },
      now
    }
  }
}
