/**
 * The page runs in a process of its own, which can die (a graphics driver, memory) or stop
 * answering. One that died, or could not be loaded at all, is loaded again where it was, without
 * taking the keyboard. One that keeps dying, or has not answered for ten seconds, is his to decide
 * about: it may be storing what he wrote, so it is never loaded again by itself while it may still
 * answer.
 */
import { dialog, type BrowserWindow } from 'electron'

const TRIES_A_MINUTE = 3
const STUCK_MS = 10_000
/** He chose to wait: asked again after this long. */
const WAIT_MS = 60_000

export interface PageAliveOptions {
  /** The app is on its way out: nothing is loaded or asked any more. */
  ending: () => boolean
  /** Quit, with everything stored that still can be, and start again. */
  restart: () => void
}

export function keepPageAlive(win: BrowserWindow, { ending, restart }: PageAliveOptions): void {
  let deaths: number[] = []
  let question: AbortController | null = null
  let stuck: NodeJS.Timeout | undefined

  /** One question at a time, and only over notes he is looking at: never out of nowhere onto his chart. */
  const ask = (words: { message: string; detail?: string; buttons: [string, string]; cancelId: number }, then: (choice: number) => void): void => {
    if (question || ending() || win.isDestroyed() || !win.isVisible() || win.isMinimized()) return
    const mine = (question = new AbortController())
    void dialog
      .showMessageBox(win, { type: 'warning', title: 'Trading Notes', defaultId: 0, noLink: true, signal: mine.signal, ...words })
      .then(({ response }) => {
        question = null
        if (!mine.signal.aborted && !win.isDestroyed()) then(response)
      })
  }

  /** Without its page the window is an empty dark sheet, with nothing on it to close it by. */
  let empty = false
  const revive = (): void => {
    if (!ending() && !win.isDestroyed() && empty) win.webContents.reload()
  }
  const answers = (): void => {
    clearTimeout(stuck)
    question?.abort()
  }
  const watch = (ms: number): void => {
    clearTimeout(stuck)
    stuck = setTimeout(
      () =>
        ask({ message: 'The notes window does not answer.', detail: 'Opened again, what was typed in the last seconds may be missing.', buttons: ['Wait', 'Open it again'], cancelId: 0 }, (choice) => {
          if (choice === 0) watch(WAIT_MS)
          // Its process is ended, and a new one loads the page (below).
          else win.webContents.forcefullyCrashRenderer()
        }),
      ms
    )
  }

  win.on('unresponsive', () => watch(STUCK_MS))
  win.on('responsive', answers)
  const gone = (): void => {
    answers()
    if (ending()) return
    empty = true
    const now = Date.now()
    deaths = [...deaths.filter((at) => now - at < 60_000), now]
    if (deaths.length <= TRIES_A_MINUTE) setTimeout(revive, 100)
    else setTimeout(() => ask({ message: 'The notes window keeps failing.', buttons: ['Restart Trading Notes', 'Not now'], cancelId: 1 }, (choice) => choice === 0 && restart()), 100)
  }
  win.webContents.on('render-process-gone', (_event, details) => details.reason !== 'clean-exit' && gone())
  // -3 is a load given up for the next one.
  win.webContents.on('did-fail-load', (_event, code, _text, _address, isPage) => isPage && code !== -3 && gone())
  win.webContents.on('did-navigate', () => (empty = false))
  // Left alone after that, it is tried again each time he shows the notes.
  win.on('show', revive)
  win.once('closed', () => clearTimeout(stuck))
}
