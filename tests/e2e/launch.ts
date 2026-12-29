import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

export const ROOT = resolve(__dirname, '../..')
/** The build every test starts: this folder's, or another one TRADING_NOTES_E2E_ENTRY names, to see a test fail there. */
export const APP = process.env.TRADING_NOTES_E2E_ENTRY ?? ROOT

export interface Launched {
  app: ElectronApplication
  page: Page
  dataDir: string
  /** Quit through the app's own shutdown path (flushes pending edits, closes the database). */
  quit: () => Promise<void>
}

export function freshDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'tn-e2e-'))
}

export function removeDataDir(dir: string): void {
  // On Windows a file can stay locked for a moment after the app's processes exit.
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  } catch {
    // A leftover temp folder is not worth failing a test over.
  }
}

const mainPids = new WeakMap<ElectronApplication, number>()

/** What the app starts the line with when it writes down an error that came up during Quit. */
const QUIT_ERROR_MARK = '[trading-notes] error while quitting:'

/**
 * End the app the hard way, as a crash or a power cut would. On Windows the process handle
 * Playwright holds is a shell wrapper, so the app's own main process is killed by its PID.
 */
export async function crash(app: ElectronApplication): Promise<void> {
  const closed = app.waitForEvent('close', { timeout: 20_000 }).catch(() => undefined)
  killHard(app)
  await closed
  await waitForExit(app)
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Wait until the app's main process has really ended. Playwright reports "close" when the
 * process it started ends and its output pipes close; on Windows that process is a cmd.exe
 * wrapper, and on a busy machine the app's own main process was seen still shutting down after
 * that, holding the single-instance lock on its data folder. A start on the same folder in that
 * gap is refused by the lock and exits at once (code 0), which failed a restart test in CI. A
 * quit that never finishes is reported as such instead of surfacing as a confusing failed start.
 */
async function waitForExit(app: ElectronApplication, timeoutMs = 60_000): Promise<void> {
  const pid = mainPids.get(app)
  if (typeof pid !== 'number') return
  const deadline = Date.now() + timeoutMs
  while (isAlive(pid)) {
    if (Date.now() > deadline) throw new Error(`The app's main process (pid ${pid}) was still running ${timeoutMs / 1000} s after it quit`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** Until the window is on the screen; one that stays away is for the test itself to find. */
async function waitForWindow(app: ElectronApplication): Promise<void> {
  const deadline = Date.now() + 5_000
  while (Date.now() < deadline && !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((win) => win.isVisible())))) await new Promise((resolve) => setTimeout(resolve, 50))
}

function killHard(app: ElectronApplication): void {
  const pid = mainPids.get(app)
  for (const target of [pid, app.process().pid]) {
    if (typeof target !== 'number') continue
    try {
      process.kill(target, 'SIGKILL')
    } catch {
      // Already gone.
    }
  }
}

/** The app and every process it started (on Windows the wrapper's whole tree), gone at once. */
function killTree(app: ElectronApplication): void {
  const wrapper = app.process().pid
  if (process.platform === 'win32' && typeof wrapper === 'number') spawnSync('taskkill', ['/T', '/F', '/PID', String(wrapper)], { stdio: 'ignore' })
  killHard(app)
}

/** A key as he presses it on this computer: "Control+Z" is Command+Z on a Mac, and the line's end is Command+Right. */
export function keyHere(key: string): string {
  if (process.platform !== 'darwin' || key.startsWith('Control+Alt+')) return key
  if (/^Control\+y$/i.test(key)) return 'Meta+Shift+z'
  const mac = key.replace(/^Control(?=\+|$)/, 'Meta')
  if (mac === 'Meta+Home' || mac === 'Meta+End') return mac === 'Meta+End' ? 'Meta+ArrowDown' : 'Meta+ArrowUp'
  return mac.replace(/(^|\+)End$/, '$1Meta+ArrowRight').replace(/(^|\+)Home$/, '$1Meta+ArrowLeft')
}

/** The one place where the tests' keys become a Mac's. */
function pressAsHere(page: Page): void {
  if (process.platform !== 'darwin') return
  const { keyboard } = page
  for (const name of ['press', 'down', 'up'] as const) {
    const plain = keyboard[name].bind(keyboard) as (key: string, options?: object) => Promise<void>
    keyboard[name] = (key: string, options?: object) => plain(keyHere(key), options)
  }
}

const running = new Set<ElectronApplication>()

/** What went wrong inside the app's windows during this test, and what the test said it expects. */
const windowErrors: string[] = []
/** Everything the main processes of this test said on their error output. An error nothing caught starts with this mark (src/main/index.ts). */
let mainsSaid: Array<() => string> = []
const MAIN_ERRORS = /\[trading-notes\] error: .*(?:\n\s+at .*){0,6}/g
const expectedErrors: RegExp[] = []

/** This test makes the window log an error on purpose (a picture that is gone, a refused paste). */
export function expectWindowError(pattern: RegExp): void {
  expectedErrors.push(pattern)
}

/** The errors no test asked for, and a clean slate for the next test. */
export function takeWindowErrors(): string[] {
  const expected = expectedErrors.splice(0)
  const inMain = mainsSaid.flatMap((said) => said().match(MAIN_ERRORS) ?? [])
  mainsSaid = []
  return [...windowErrors.splice(0), ...inMain].filter((text) => !expected.some((pattern) => pattern.test(text)))
}

export function watchWindow(page: Page): void {
  page.on('pageerror', (error) => windowErrors.push(error.stack ?? String(error)))
  page.on('crash', () => windowErrors.push('The window\u2019s page crashed'))
  page.on('console', (message) => {
    if (message.type() === 'error') windowErrors.push(`${message.text()} (${message.location().url})`)
  })
}

/** Force-close anything a failed test left running, so it cannot disturb the next test. */
export async function closeLeftovers(): Promise<void> {
  for (const app of [...running]) {
    running.delete(app)
    killHard(app)
  }
}

export interface LaunchOptions {
  dataDir?: string
  env?: Record<string, string>
  args?: string[]
  /** A script that runs in the main process before the app's own. */
  first?: string
  /** Window size to apply after launch (the app otherwise docks to half the screen). */
  size?: { width: number; height: number }
}

/** Start the built app against a throwaway data directory. */
export async function launch(options: LaunchOptions = {}): Promise<Launched> {
  const dataDir = options.dataDir ?? freshDataDir()
  const app = await electron.launch({
    args: [...(options.first ? ['-r', options.first] : []), APP, '--no-sandbox', ...(options.args ?? [])],
    cwd: ROOT,
    env: {
      ...(process.env as Record<string, string>),
      TRADING_NOTES_TEST: '1',
      TRADING_NOTES_DATA_DIR: dataDir,
      ...options.env
    }
  })
  running.add(app)
  // From the first moment of every window, the banner's and the replay's too.
  for (const opened of app.windows()) watchWindow(opened)
  app.on('window', watchWindow)
  app.on('close', () => running.delete(app))
  // With a debugger attached, as these tests are, the app's main process prints this line while
  // it ends and then waits until the debugger lets go of it. When it was printed tells a quit
  // that hangs inside the app from one that hangs on its way out.
  let debuggerLineAt: number | null = null
  // Everything the main process says on its error output. An error that nothing catches while
  // the app quits is written there, after QUIT_ERROR_MARK (see src/main/index.ts).
  let said = ''
  mainsSaid.push(() => said)
  app.process().stderr?.on('data', (chunk: Buffer) => {
    said += chunk.toString()
    if (debuggerLineAt === null && said.includes('Waiting for the debugger to disconnect')) debuggerLineAt = Date.now()
  })
  mainPids.set(app, await app.evaluate(() => process.pid))
  const page = await app.firstWindow()
  pressAsHere(page)
  await page.waitForSelector('.app[data-ready="true"]')
  // The window shows itself a moment after its page is ready. On a busy machine a test's first hotkey came in between, and hid the window again when it was done.
  if (!options.args?.includes('--hidden')) await waitForWindow(app)
  if (options.size) await setWindowSize(app, page, options.size.width, options.size.height)
  const quit = async (): Promise<void> => {
    const started = Date.now()
    const marks: string[] = []
    const mark = (what: string): void => void marks.push(`${what} +${Date.now() - started} ms`)
    let closedSeen = false
    const closed = app.waitForEvent('close', { timeout: 0 }).then(
      () => {
        closedSeen = true
        mark('close')
      },
      () => undefined
    )
    // The answer to this call may never come once the process is ending, so it is not waited
    // for on its own: what counts is that the app's main process ends.
    void app.evaluate(() => (globalThis as unknown as { __tnTest: { quit: () => Promise<void> } }).__tnTest.quit()).then(
      () => mark('quit answered'),
      () => mark('quit call ended')
    )
    try {
      await waitForExit(app, 45_000)
      mark('main process gone')
    } catch (error) {
      // A real failure: Quit did not end the app. Say how far it got, then clear it away so the
      // next test starts clean.
      marks.push(debuggerLineAt === null ? 'never reached the end of its shutdown (no debugger line)' : `reached the end of its shutdown +${debuggerLineAt - started} ms (debugger line)`)
      marks.push(page.isClosed() ? 'window closed' : 'window still open')
      const answer = await Promise.race([
        app.evaluate(() => 'main process still answers').catch(() => 'main process no longer answers'),
        new Promise<string>((resolve) => setTimeout(() => resolve('main process silent for 3 s'), 3000))
      ])
      marks.push(answer)
      killTree(app)
      throw new Error(`${(error as Error).message} (${marks.join(', ')})`)
    }
    // Playwright's "close" waits for the process it started (a shell wrapper on Windows) and its
    // output pipes. A helper process of Chromium that outlives the app can hold those open; it is
    // cleared away, and that is noted, not failed: the app itself has quit.
    await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 10_000))])
    if (!closedSeen) {
      console.warn(`[launch] the app quit but its helper processes were still running 10 s later; cleared them (${marks.join(', ')})`)
      killTree(app)
    } else if (Date.now() - started > 15_000) {
      console.warn(`[launch] a slow quit: ${marks.join(', ')}`)
    }
    // The app has ended; whether it ended cleanly is another matter. An error on the way is a
    // fault of its own, even though it no longer keeps the app from ending.
    const fault = said.indexOf(QUIT_ERROR_MARK)
    if (fault >= 0) throw new Error(`The app quit, but with an error on the way: ${said.slice(fault + QUIT_ERROR_MARK.length, fault + 1200).trim()}`)
  }
  return { app, page, dataDir, quit }
}

export async function setWindowSize(app: ElectronApplication, page: Page, width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.setBounds({ x: 0, y: 0, width: size.width, height: size.height })
  }, { width, height })
  await page.waitForFunction((w) => Math.abs(window.innerWidth - w) <= 2, width)
}
