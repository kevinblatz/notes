/**
 * What the notes should do when Windows, the keyboard or a screen misbehaves: a key held down, the
 * page crashing, a monitor asleep, Windows shutting down, a hotkey another app had, a hotkey pressed
 * before the page is up, a capture that never answers.
 *
 * Monitors, the end of a Windows session and a held key are stood in for (the screen module's answers,
 * Electron's own events, repeated presses): scripts/windows-native-check.ps1 does the real thing.
 */
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import type Electron from 'electron'
import { expect, test } from './fixtures'
import { clickEmptySpace, focusView, makePng, storedNotes } from './helpers'
import { APP, crash, expectWindowError, freshDataDir, launch, removeDataDir, ROOT, type Launched } from './launch'
import { FRIDAY, FRIDAY_MORNING, openCalendar, seedJournal } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Rect { x: number; y: number; width: number; height: number }
interface Screen { id: number; bounds: Rect; workArea: Rect; scaleFactor: number; size: { width: number; height: number }; rotation: number }
interface Handle {
  windows: { hide: () => void; show: (focus: boolean) => void; dockTo: (side: 'left' | 'right') => void; isShown: () => boolean; status: () => { dock: string } }
  library: { getWindowState: () => { displayId: number | null; dock: string } | null }
  shortcuts: { trigger: (id: string) => boolean; blocked: Set<string>; statuses: () => Record<string, { registered: boolean }> }
  hotkeys: { record: { snapshots: number }; options: { capture: () => Promise<unknown> } }
  /** keyDown: what GetAsyncKeyState would say of the hotkey's key (there is no real key under a virtual display). */
  testHooks: { desktopSources: Array<{ id: string; name: string; png: string }> | null; keyDown?: boolean }
  setNow: (ms: number) => void
}
declare const globalThis: { __tnTest: Handle; __screens: Screen[] } & typeof global

const live: Launched[] = []
const start = async (options: Parameters<typeof launch>[0] = {}): Promise<Launched> => {
  const ctx = await launch({ size: { width: 960, height: 900 }, ...options })
  live.push(ctx)
  return ctx
}
test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const screenAt = (id: number, x: number, width: number, height: number): Screen => ({ id, bounds: { x, y: 0, width, height }, workArea: { x, y: 0, width, height: height - 40 }, scaleFactor: 1, size: { width, height }, rotation: 0 })
/** These are the monitors from now on, and Windows says so. */
const setScreens = (app: ElectronApplication, screens: Screen[], event: 'display-added' | 'display-removed' | 'display-metrics-changed'): Promise<void> =>
  app.evaluate(({ screen }, input) => {
    globalThis.__screens = input.screens
    const share = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
    Object.assign(screen, {
      getAllDisplays: () => globalThis.__screens,
      getPrimaryDisplay: () => globalThis.__screens[0],
      getDisplayNearestPoint: () => globalThis.__screens[0],
      getDisplayMatching: (rect: Rect) => [...globalThis.__screens].sort((a, b) => share(b.bounds, rect) - share(a.bounds, rect))[0]
    })
    ;(screen as unknown as NodeJS.EventEmitter).emit(input.event, {}, input.screens[0], ['bounds', 'workArea'])
  }, { screens, event })
const bounds = (app: ElectronApplication): Promise<Rect> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds())
const place = (app: ElectronApplication, rect: Rect): Promise<void> => app.evaluate(({ BrowserWindow }, target) => BrowserWindow.getAllWindows()[0]!.setBounds(target), rect)

/** A key held for a second, as Windows delivers it: a press, then after half a second about 30 more a second. */
const hold = (app: ElectronApplication, id: string): Promise<number> =>
  app.evaluate(async ({ BrowserWindow }, which) => {
    const win = BrowserWindow.getAllWindows()[0]!
    // The window's own first showing is over (on a busy machine its event can come late).
    await new Promise((resolve) => setTimeout(resolve, 800))
    let changes = 0
    const count = (): void => void changes++
    win.on('show', count).on('hide', count)
    const { shortcuts, testHooks } = globalThis.__tnTest
    testHooks.keyDown = true
    shortcuts.trigger(which)
    await new Promise((resolve) => setTimeout(resolve, 500))
    for (let i = 0; i < 15; i++) {
      shortcuts.trigger(which)
      await new Promise((resolve) => setTimeout(resolve, 33))
    }
    testHooks.keyDown = false
    await new Promise((resolve) => setTimeout(resolve, 500))
    win.off('show', count).off('hide', count)
    return changes
  }, id)

test('the show/hide key held down hides the notes once, and the next press brings them back', async () => {
  const { app } = await start()
  expect(await hold(app, 'toggle')).toBe(1)
  expect(await app.evaluate(() => globalThis.__tnTest.windows.isShown())).toBe(false)
  await app.evaluate(() => void globalThis.__tnTest.shortcuts.trigger('toggle'))
  expect(await app.evaluate(() => globalThis.__tnTest.windows.isShown())).toBe(true)
})

const chart = (app: ElectronApplication): Promise<void> =>
  app.evaluate(({ nativeImage }) => {
    const png = nativeImage.createFromBitmap(Buffer.alloc(800 * 600 * 4, 90), { width: 800, height: 600 }).toPNG().toString('base64')
    globalThis.__tnTest.testHooks.desktopSources = [{ id: 'window:11:0', name: 'MES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
  })
const snapshots = (app: ElectronApplication): Promise<number> => app.evaluate(() => globalThis.__tnTest.hotkeys.record.snapshots)

test('the snapshot key held down takes one picture', async () => {
  const { app } = await start()
  await chart(app)
  await hold(app, 'snapshot')
  await pause(800)
  expect(await snapshots(app)).toBe(1)
})

test('a capture that never answers is given up on: he is told, and the key works again', async () => {
  const { app, page } = await start()
  await chart(app)
  await app.evaluate(() => {
    const { options } = globalThis.__tnTest.hotkeys
    const real = options.capture
    options.capture = () => ((options.capture = real), new Promise(() => undefined))
    globalThis.__tnTest.shortcuts.trigger('snapshot')
  })
  await expect(page.getByText(/snapshot failed/i)).toBeVisible({ timeout: 12_000 })
  await app.evaluate(() => void globalThis.__tnTest.shortcuts.trigger('snapshot'))
  await expect.poll(() => snapshots(app)).toBe(1)
})

test('a page that crashes is loaded again by itself, with the note that was open', async () => {
  expectWindowError(/page crashed/)
  const { app, page } = await start()
  await clickEmptySpace(page)
  await expect(focusView(page)).toBeVisible()
  await page.keyboard.type('Long from the sweep')
  await expect(page.locator('.save-status[data-state="saved"]')).toBeVisible()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.forcefullyCrashRenderer())
  const says = (script: string): Promise<unknown> =>
    app.evaluate(({ BrowserWindow }, code) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents
      return contents.isCrashed() || contents.isLoading() ? null : contents.executeJavaScript(code).catch(() => null)
    }, script)
  await expect.poll(() => says(`document.querySelector('.focus-editor .ProseMirror')?.textContent ?? null`), { timeout: 15_000 }).toContain('Long from the sweep')
  await app.evaluate(() => void globalThis.__tnTest.shortcuts.trigger('quickNote'))
  await expect.poll(() => says(`!!document.querySelector('[data-testid="quick-note"]')`)).toBe(true)
})

const LEFT = screenAt(1, 0, 1000, 1080)
const RIGHT = screenAt(2, 1000, 920, 1080)

test('docked on the second monitor, the notes go back to it when it wakes up', async () => {
  const { app } = await start()
  await setScreens(app, [LEFT, RIGHT], 'display-added')
  await pause(2200)
  await place(app, { x: 1200, y: 100, width: 600, height: 600 })
  await pause(900)
  await app.evaluate(() => globalThis.__tnTest.windows.dockTo('right'))
  const home = await bounds(app)
  expect(home).toEqual({ x: 1460, y: 0, width: 460, height: 1040 })
  await setScreens(app, [LEFT], 'display-removed')
  await expect.poll(async () => (await bounds(app)).x).toBe(500)
  await pause(2000)
  await setScreens(app, [LEFT, RIGHT], 'display-added')
  await expect.poll(() => bounds(app)).toEqual(home)
})

test('quit, or started, while that monitor sleeps, the notes still remember it', async () => {
  const first = await start()
  const homeOf = (app: ElectronApplication) => app.evaluate(() => globalThis.__tnTest.library.getWindowState()?.displayId)
  await setScreens(first.app, [screenAt(1, 0, 1920, 1080), screenAt(2, 1920, 920, 1080)], 'display-added')
  await pause(2200)
  await place(first.app, { x: 2000, y: 100, width: 600, height: 600 })
  await expect.poll(() => homeOf(first.app)).toBe(2)
  await setScreens(first.app, [screenAt(1, 0, 1920, 1080)], 'display-removed')
  await expect.poll(async () => (await bounds(first.app)).x).toBeLessThan(1920)
  await pause(2500)
  await first.quit()
  live.splice(live.indexOf(first), 1)
  // The computer's own screen now, and no other.
  const { app } = await start({ dataDir: first.dataDir, size: undefined })
  await pause(800)
  expect(await homeOf(app)).toBe(2)
  // Put somewhere by hand, that is where they belong now.
  await place(app, { x: 100, y: 100, width: 700, height: 700 })
  await expect.poll(() => homeOf(app)).not.toBe(2)
})

test('sized by hand, the notes have his size and place again after the screen slept', async () => {
  const { app } = await start()
  const screen = screenAt(1, 0, 1920, 1080)
  await setScreens(app, [screen], 'display-metrics-changed')
  await pause(2200)
  const his = { x: 1100, y: 60, width: 780, height: 900 }
  await place(app, his)
  await pause(1200)
  // What Windows falls back to while the monitor sleeps, squeezing every window onto it.
  await setScreens(app, [screenAt(9, 0, 1024, 768)], 'display-metrics-changed')
  await place(app, { x: 244, y: 0, width: 780, height: 728 })
  await pause(2500)
  await setScreens(app, [screen], 'display-metrics-changed')
  await expect.poll(() => bounds(app)).toEqual(his)
})

test('made narrower but still against the edge, the notes stay docked when the screen changes', async () => {
  const { app } = await start()
  await setScreens(app, [screenAt(1, 0, 1920, 1080)], 'display-metrics-changed')
  await pause(2200)
  await app.evaluate(() => globalThis.__tnTest.windows.dockTo('right'))
  await pause(1200)
  await place(app, { x: 1280, y: 0, width: 640, height: 1040 })
  await pause(1200)
  await setScreens(app, [screenAt(1, 0, 1600, 900)], 'display-metrics-changed')
  await expect.poll(() => bounds(app)).toEqual({ x: 960, y: 0, width: 640, height: 860 })
  // Still docked, so a picture of the whole screen leaves them out, and the half is one press away.
  expect(await app.evaluate(() => globalThis.__tnTest.windows.status().dock)).toBe('right')
  await app.evaluate(() => globalThis.__tnTest.windows.dockTo('right'))
  expect(await bounds(app)).toEqual({ x: 800, y: 0, width: 800, height: 860 })
})

test('minimized while the screen changes, the notes fit it once they are restored', async () => {
  const { app } = await start()
  await setScreens(app, [screenAt(1, 0, 1920, 1080)], 'display-metrics-changed')
  await pause(2200)
  await app.evaluate(() => globalThis.__tnTest.windows.dockTo('right'))
  await pause(900)
  // There is no window manager under the virtual display to minimize it, so the window says it is.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.isMinimized = () => true
    ;(win as unknown as NodeJS.EventEmitter).emit('minimize')
  })
  await setScreens(app, [screenAt(1, 0, 1280, 800)], 'display-metrics-changed')
  await pause(2200)
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.isMinimized = () => false
    ;(win as unknown as NodeJS.EventEmitter).emit('restore')
  })
  await expect.poll(() => bounds(app)).toEqual({ x: 640, y: 0, width: 640, height: 760 })
})

for (const [when, what] of [
  ['the notes are shown', () => (globalThis.__tnTest.windows.hide(), globalThis.__tnTest.windows.show(true))],
  ['the computer wakes', null]
] as const) {
  test(`a hotkey another app had is taken back when ${when}`, async () => {
    const { app } = await start({ env: { TRADING_NOTES_TEST_BLOCKED_SHORTCUTS: '`' } })
    const registered = (): Promise<boolean> => app.evaluate(() => globalThis.__tnTest.shortcuts.statuses().toggle!.registered)
    expect(await registered()).toBe(false)
    await app.evaluate(() => globalThis.__tnTest.shortcuts.blocked.clear())
    if (what) await app.evaluate(what)
    else await app.evaluate(({ powerMonitor }) => void (powerMonitor as unknown as NodeJS.EventEmitter).emit('resume'))
    await expect.poll(registered).toBe(true)
  })
}

/** Started without waiting for the page; `early` runs, with a picture of a chart, at the first moment the hotkeys are there. */
async function whileStarting(early: (electron: typeof Electron, chart: string) => boolean, then: (page: Page, app: ElectronApplication) => Promise<void>): Promise<void> {
  const dataDir = freshDataDir()
  const chart = makePng(800, 600, [40, 160, 150]).toString('base64')
  const app = await electron.launch({ args: [APP, '--no-sandbox'], cwd: ROOT, env: { ...(process.env as Record<string, string>), TRADING_NOTES_TEST: '1', TRADING_NOTES_DATA_DIR: dataDir } })
  try {
    await expect.poll(() => app.evaluate(early, chart).catch(() => false), { intervals: [5] }).toBe(true)
    const page = await app.firstWindow()
    await page.waitForSelector('.app[data-ready="true"]')
    await then(page, app)
  } finally {
    const closed = app.waitForEvent('close').catch(() => undefined)
    await app.evaluate(() => (globalThis.__tnTest as unknown as { quit: () => Promise<void> }).quit()).catch(() => undefined)
    await closed
    removeDataDir(dataDir)
  }
}

test('quick note pressed while the notes are still starting opens its strip', async () => {
  await whileStarting(
    () => (globalThis.__tnTest ? globalThis.__tnTest.shortcuts.trigger('quickNote') : false),
    async (page, app) => {
      await expect(page.getByTestId('quick-note')).toBeVisible()
      await page.keyboard.type('alert at 7410')
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('quick-note')).toHaveCount(0)
      // The line is in; the window he just started is still there.
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible())).toBe(true)
    }
  )
})

test('a snapshot taken while the notes are still starting is in the day’s log', async () => {
  await whileStarting(
    (_electron, png) => {
      if (!globalThis.__tnTest) return false
      globalThis.__tnTest.testHooks.desktopSources = [{ id: 'window:11:0', name: 'ES1! 6,123.25 ▲ +0.35% Unnamed - Google Chrome', png }]
      return globalThis.__tnTest.shortcuts.trigger('snapshot')
    },
    async (_page, app) => {
      await expect.poll(async () => JSON.stringify(await storedNotes(app)).match(/"type":"noteImage"/g)?.length).toBe(1)
    }
  )
})

test('the day’s write-up is whole after Windows shuts down', async () => {
  const words = 'waited for the sweep of the overnight low, long off the fifteen minute gap, moved my stop too soon and got taken out'
  const first = await start()
  await first.app.evaluate((_electron, at) => globalThis.__tnTest.setNow(at), FRIDAY_MORNING)
  await seedJournal(first.app, sampleEntries(), sampleConfig())
  await openCalendar(first.page)
  await first.page.locator(`[data-testid="calendar-day"][data-day="${FRIDAY}"]`).click()
  await pause(6000)
  await first.page.getByTestId('day-box').click()
  await first.page.keyboard.type(words, { delay: 50 })
  live.splice(live.indexOf(first), 1)
  await first.app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]! as unknown as NodeJS.EventEmitter
    win.emit('query-session-end', { reasons: ['shutdown'], preventDefault: () => undefined })
    await new Promise((resolve) => setTimeout(resolve, 400))
    win.emit('session-end', { reasons: ['shutdown'] })
    await new Promise((resolve) => setTimeout(resolve, 400))
  })
  await crash(first.app)
  const again = await start({ dataDir: first.dataDir })
  await again.app.evaluate((_electron, at) => globalThis.__tnTest.setNow(at), FRIDAY_MORNING)
  await openCalendar(again.page)
  await again.page.locator(`[data-testid="calendar-day"][data-day="${FRIDAY}"]`).click()
  await expect(again.page.getByTestId('day-box')).toHaveValue(words)
})

test('Start with Windows says what Windows says, also while he looks, and turning it on lifts what Task Manager switched off', async () => {
  const { app, page } = await start()
  // The installed app on Windows, with Windows' own list of what it starts.
  await app.evaluate(({ app }) => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    Object.defineProperty(app, 'isPackaged', { value: true })
    const list: { entry: { enabled: boolean } | null } = { entry: null }
    ;(globalThis as unknown as { __startup: typeof list }).__startup = list
    app.setLoginItemSettings = ({ openAtLogin }) => void (list.entry = openAtLogin ? { enabled: true } : null)
    app.getLoginItemSettings = () => ({ openAtLogin: list.entry !== null, executableWillLaunchAtLogin: list.entry?.enabled === true }) as unknown as Electron.LoginItemSettings
  })
  const list = (): Promise<{ enabled: boolean } | null> => app.evaluate(() => (globalThis as unknown as { __startup: { entry: { enabled: boolean } | null } }).__startup.entry)
  await page.reload()
  await page.keyboard.press('Control+,')
  const toggle = page.getByRole('switch', { name: 'Start with Windows' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(await list()).toEqual({ enabled: true })
  // He goes to Task Manager, switches it off there, and comes back.
  await app.evaluate(() => void ((globalThis as unknown as { __startup: { entry: { enabled: boolean } } }).__startup.entry.enabled = false))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByText('Windows has it switched off. Turn it on here, and it starts again.')).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(await list()).toEqual({ enabled: true })
  await app.evaluate(() => void Object.defineProperty(process, 'platform', { value: 'linux' }))
})
