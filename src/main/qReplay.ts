import {
  app,
  desktopCapturer,
  dialog,
  ipcMain,
  powerMonitor,
  session,
  shell,
  type BrowserWindow,
  type WebContents
} from 'electron'
import { z } from 'zod'
import { Q_HIDDEN, REPLAY_CHANNEL, REPLAY_STOP, REPLAY_MINUTE } from '@shared/qReplay'
import { isTradingViewWindow } from '@shared/sessionLog'
import { replayIdentity, nativeChartPresent } from './qReplayWindow'
import { SCREEN_NOT_ALLOWED } from '@shared/platform'
import { screenAllowed } from './mac'
import { ReplayError, ReplayStore, MAX_CHUNK_BYTES } from './qReplayStore'
import type { WindowManager } from './windowManager'

const zId = z.uuid()
const zUtc = z.number().int().positive()
const zCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('sources') }),
  z.strictObject({
    action: z.literal('select'),
    id: z
      .string()
      .regex(/^window:-?\d+:\d+$/)
      .max(80)
      .nullable()
  }),
  z.strictObject({ action: z.literal('arm'), maxBytes: z.number().int().positive().optional() }),
  z.strictObject({ action: z.literal('check') }),
  z.strictObject({ action: z.literal('release') }),
  z.strictObject({ action: z.literal('begin'), mime: z.string().max(64), start: zUtc }),
  z.strictObject({
    action: z.literal('append'),
    id: zId,
    end: zUtc,
    bytes: z.custom<ArrayBuffer>((v) => v instanceof ArrayBuffer && v.byteLength > 0 && v.byteLength <= MAX_CHUNK_BYTES)
  }),
  z.strictObject({ action: z.literal('finish'), id: zId, end: zUtc }),
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('read'), id: zId }),
  z.strictObject({ action: z.literal('verify'), ids: z.array(zId).max(500) }),
  z.strictObject({ action: z.literal('purge'), ids: z.array(zId).max(5000) }),
  z.strictObject({ action: z.literal('reveal') }),
  z.strictObject({ action: z.literal('chooseFolder'), reset: z.boolean().optional() })
])
const unavailable = () => new ReplayError('Choose a visible TradingView window again. Q will never switch to your entire screen.')
const denied = () => new ReplayError('Recording request refused.')
const busy = () => new ReplayError('The recorder is still busy. Try again in a moment.')
const valid = (source: { id: string; name: string }) => /^window:-?\d+:\d+$/.test(source.id) && isTradingViewWindow(source.name)

export function installQReplay(manager: WindowManager, indicator: (recording: boolean) => void) {
  const store = new ReplayStore(app.getPath('userData'))
  const testing = process.env.TRADING_NOTES_TEST === '1'
  // Window identifiers may be reused. Never persist a grant beyond this app run.
  let candidates = new Map<string, string>()
  let identity = ''
  let selected: string | null = null
  let reservation: { id: string; expires: number; approved: boolean } | null = null
  let minuteTimer: NodeJS.Timeout | undefined
  let asleep = false
  let locked = false
  let streaming = false
  let previousThrottle = true
  let closing = false
  let requiresStop = false
  let grant = 0
  let watchdog: NodeJS.Timeout | undefined
  let stopTimer: NodeJS.Timeout | undefined
  let lastCheck = 0
  let lastWrite = 0
  let writing = false
  let verifying = false
  let reading = false
  let choosing = false
  let queued = 0
  let finishQuit: (() => void) | undefined
  const trusted = (wc: WebContents | null, url: string | undefined) =>
    !!wc && wc === manager.window?.webContents && !!url && manager.isTrustedFrameUrl(url)
  const desktop = async (preview = false) => {
    if (testing) return []
    const allowed = screenAllowed()
    const sources = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: preview ? { width: 280, height: 158 } : { width: 0, height: 0 },
      fetchWindowIcons: false
    }).catch((error: unknown) => {
      throw allowed ? error : new ReplayError(SCREEN_NOT_ALLOWED)
    })
    if (!allowed) throw new ReplayError(SCREEN_NOT_ALLOWED)
    return sources.filter(valid)
  }
  const source = async (id: string | null) => {
    if (!id) return null
    const item = (await desktop()).find((s) => s.id === id)
    return selected === id && item && replayIdentity(id) === identity ? item : null
  }
  const stillChart = async (id: string) => {
    if (selected !== id) return false
    return nativeChartPresent(id, identity) ?? !!(await source(id))
  }
  // Hidden Chromium timers can drift by a minute or more. Deliver the
  // minute boundary from Node, but only while a chart is selected.
  function scheduleCheck() {
    clearTimeout(minuteTimer)
    if (!selected || closing) return
    minuteTimer = setTimeout(
      () => {
        if (!selected || closing) return
        if (!asleep && !locked) manager.window?.webContents.send(REPLAY_MINUTE)
        scheduleCheck()
      },
      60_010 - (Date.now() % 60_000)
    )
    minuteTimer.unref()
  }
  function reset() {
    grant++
    reservation = null
    clearTimeout(stopTimer)
    clearInterval(watchdog)
    requiresStop = false
    writing = false
    if (!streaming) return
    streaming = false
    indicator(false)
    const wc = manager.window?.webContents
    if (wc && !wc.isDestroyed()) wc.setBackgroundThrottling(previousThrottle)
  }
  async function release() {
    reset()
    try {
      await store.queue(() => store.recover())
    } finally {
      finishQuit?.()
    }
  }
  function stop(reason: string) {
    reservation = null
    if (!streaming || requiresStop) return
    requiresStop = true
    manager.window?.webContents.send(REPLAY_STOP, reason)
    // Broken renderers cannot keep writing indefinitely after a tray stop.
    stopTimer = setTimeout(() => {
      void release().catch(() => {})
    }, 5000)
  }
  function invalidate() {
    selected = null
    clearTimeout(minuteTimer)
    writing = false
    stop('The selected window is no longer a visible TradingView chart. Recording stopped.')
  }
  function markStreaming(contents: WebContents) {
    previousThrottle = contents.getBackgroundThrottling()
    contents.setBackgroundThrottling(false)
    streaming = true
    writing = true
    lastCheck = lastWrite = Date.now()
    indicator(true)
    watchdog = setInterval(
      () => {
        if (!requiresStop && selected && nativeChartPresent(selected, identity) === false) return invalidate()
        const now = Date.now()
        if (now - lastCheck > 10_000 || now - lastWrite > 25_000 || now < lastWrite) {
          writing = false
          stop('Recording was interrupted. Check your saved footage before resuming.')
        }
      },
      process.platform === 'win32' ? 350 : 2000
    )
  }
  // A permission is single-use and video-only. The source picker and
  // getDisplayMedia handler never enumerate screens or request system audio.
  function permit(contents: WebContents, url: string | undefined, main: boolean) {
    if (!reservation || !main || !trusted(contents, url) || reservation.approved || Date.now() > reservation.expires || closing)
      return false
    reservation.approved = true
    return true
  }
  session.defaultSession.setDisplayMediaRequestHandler(
    (request, callback) => {
      const token = reservation
      reservation = null
      const contents = manager.window?.webContents
      const frame = request.frame
      const current = grant
      const ok = () =>
        !!contents &&
        !contents.isDestroyed() &&
        !!frame &&
        !frame.isDestroyed() &&
        frame === contents.mainFrame &&
        trusted(contents, frame.url) &&
        current === grant &&
        !closing &&
        !locked &&
        !asleep &&
        !streaming &&
        !!token &&
        token.approved &&
        token.id === selected &&
        Date.now() <= token.expires
      if (!token || !contents || !request.videoRequested || request.audioRequested || !ok()) return callback(null)
      void source(token.id)
        .then(
          (window) => {
            if (!window || !ok()) return callback(null)
            markStreaming(contents)
            try {
              callback({ video: window })
            } catch {
              reset()
            }
          },
          () => {
            try {
              callback(null)
            } catch {
              /* frame already gone */
            }
          }
        )
        .catch(() => reset())
    },
    { useSystemPicker: false }
  )

  async function run(input: z.infer<typeof zCommand>) {
    switch (input.action) {
      case 'sources': {
        if (!manager.isShown()) throw denied()
        const windows = (await desktop(true)).slice(0, 32)
        candidates = new Map()
        for (const w of windows) {
          const owner = replayIdentity(w.id)
          if (owner) candidates.set(w.id, owner)
        }
        return windows
          .filter((w) => candidates.has(w.id))
          .map((w) => ({
            id: w.id,
            title: w.name.slice(0, 300),
            thumbnail: w.thumbnail.isEmpty() ? '' : w.thumbnail.toDataURL()
          }))
      }
      case 'select': {
        if (streaming || choosing) throw busy()
        reset()
        selected = null
        clearTimeout(minuteTimer)
        if (input.id === null) return
        if (!manager.isShown() || !candidates.has(input.id) || !(await desktop()).some((s) => s.id === input.id))
          throw unavailable()
        identity = candidates.get(input.id)!
        if (replayIdentity(input.id) !== identity) throw unavailable()
        selected = input.id
        scheduleCheck()
        return
      }
      case 'arm': {
        if (choosing || streaming || closing) throw busy()
        if (locked || asleep) throw new ReplayError('Unlock this computer and try the recording again.')
        reset()
        const id = selected
        if (!id || !(await source(id))) throw unavailable()
        await store.arm(input.maxBytes)
        if (closing || locked || asleep || selected !== id) throw unavailable()
        reservation = { id, expires: Date.now() + 7500, approved: false }
        return
      }
      case 'check': {
        if (!selected) return false
        const id = selected
        if (!(await stillChart(id))) {
          if (id === selected) invalidate()
          return false
        }
        lastCheck = Date.now()
        return !requiresStop
      }
      case 'begin': {
        if (!streaming || !writing || requiresStop || !selected) throw denied()
        return store.begin(input.start, input.mime)
      }
      case 'append': {
        if (!streaming || !writing || !selected) throw denied()
        // Never append the last timeslice after a browser tab change was
        // detected. Earlier completed segments remain available for review.
        if (!(await stillChart(selected))) {
          invalidate()
          throw unavailable()
        }
        if (!streaming || !writing) throw denied()
        await store.append(input.id, input.bytes, input.end)
        lastWrite = Date.now()
        return
      }
      case 'finish':
        return store.finish(input.id, input.end)
      case 'list':
        return store.info(selected)
      case 'read': {
        if (reading) throw busy()
        reading = true
        try {
          return await store.read(input.id)
        } finally {
          reading = false
        }
      }
      case 'verify': {
        if (verifying || choosing) throw busy()
        verifying = true
        try {
          return await store.verify(input.ids)
        } finally {
          verifying = false
        }
      }
      case 'purge': {
        if (choosing || streaming || verifying) throw busy()
        return store.purge(input.ids)
      }
      case 'reveal': {
        if (!manager.isShown()) throw denied()
        const info = await store.info(selected)
        if (await shell.openPath(info.folder)) throw new ReplayError('Could not open the recording folder.')
        return
      }
      case 'chooseFolder': {
        const win = manager.window
        if (!win || !manager.isShown() || testing) throw denied()
        if (choosing || streaming || verifying || (reservation && reservation.expires > Date.now())) throw busy()
        choosing = true
        try {
          if (input.reset) return await store.choose(null)
          const result = await dialog.showOpenDialog(win, {
            title: 'Choose where to keep Q Replays',
            buttonLabel: 'Use this location',
            properties: ['openDirectory', 'createDirectory', 'dontAddToRecent']
          })
          if (!result.canceled && result.filePaths[0]) await store.choose(result.filePaths[0])
        } finally {
          choosing = false
        }
        return
      }
      case 'release':
        return release()
    }
  }
  ipcMain.handle(REPLAY_CHANNEL, async (event, payload: unknown) => {
    const frame = event.senderFrame
    if (!frame || frame !== event.sender.mainFrame || !trusted(event.sender, frame.url))
      return { ok: false, message: 'Request refused.' }
    const parsed = zCommand.safeParse(payload)
    if (!parsed.success) return { ok: false, message: 'Invalid recording request.' }
    if (queued >= 12) return { ok: false, message: busy().message }
    queued++
    try {
      const input = parsed.data
      const quick = input.action === 'release' || input.action === 'verify' || input.action === 'check'
      const value = await (quick ? run(input) : store.queue(() => run(input)))
      return { ok: true, value }
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof ReplayError
            ? error.message
            : 'Unable to access the chart or recording drive. Check the window, permissions and free space.'
      }
    } finally {
      queued--
    }
  })
  powerMonitor.on('suspend', () => {
    asleep = true
    stop('Recording stopped when the computer went to sleep.')
  })
  powerMonitor.on('lock-screen', () => {
    locked = true
    stop('Recording stopped when the computer locked.')
  })
  powerMonitor.on('resume', () => {
    asleep = false
    scheduleCheck()
  })
  powerMonitor.on('unlock-screen', () => {
    locked = false
    scheduleCheck()
  })
  return {
    permit,
    trayStop: () => stop('Stopped from tray.'),
    attach(win: BrowserWindow) {
      const hide = () => {
        if (!win.webContents.isDestroyed()) win.webContents.send(Q_HIDDEN)
      }
      win.on('hide', hide)
      win.on('minimize', hide)
      const disconnected = () => {
        candidates.clear()
        clearTimeout(minuteTimer)
        selected = null
        void release().catch(() => {})
      }
      win.webContents.on('render-process-gone', disconnected)
      win.webContents.on('did-start-loading', disconnected)
      win.webContents.on('destroyed', disconnected)
    },
    async shutdown() {
      closing = true
      clearTimeout(minuteTimer)
      if (!streaming) return
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2200)
        finishQuit = () => {
          clearTimeout(timer)
          resolve()
        }
        stop('Closing Trading Notes.')
      })
    }
  }
}
