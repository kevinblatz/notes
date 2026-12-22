/**
 * The daily banner: at 8:30 AM Chicago a big banner comes up across the top of the screen and
 * stays until its X is clicked, without ever taking the keyboard.
 *
 * The app's clock is moved to just before 8:30 and the banner's timer is started by hand (it does
 * not run by itself under test, or it would come up in every other test after 8:30 in the
 * morning). That the banner really leaves the keyboard with another program, sits above the notes
 * and closes on a real click is checked on Windows by scripts/windows-native-check.ps1.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { ctMoment } from '../../src/shared/bias/clock'
import { BANNER_TEXT, BANNER_TITLE, BANNER_WINDOW_TITLE } from '../../src/shared/dailyBanner'
import { expect, test } from './fixtures'
import { clickEmptySpace, editorBody, windowCount } from './helpers'
import { freshDataDir, launch, removeDataDir, ROOT, type Launched, type LaunchOptions } from './launch'

interface Rect { x: number; y: number; width: number; height: number }
interface BannerState { open: boolean; visible: boolean; day: string | null; bounds: Rect | null; shown: number }
interface Handle {
  library: { getBannerClosedDay: () => string | null; setPreferences: (patch: unknown) => unknown }
  banner: { state: () => BannerState }
  bannerClock: { start: () => void; state: () => { started: boolean; nextCheckAt: number | null; checks: number } }
  windows: { show: (focus: boolean) => void }
  setNow: (ms: number) => void
}

const live: Launched[] = []
const dirs = new Set<string>()

async function start(options: LaunchOptions = {}): Promise<Launched> {
  const ctx = await launch(options)
  live.push(ctx)
  dirs.add(ctx.dataDir)
  return ctx
}

async function stop(ctx: Launched): Promise<void> {
  const index = live.indexOf(ctx)
  if (index >= 0) live.splice(index, 1)
  await ctx.quit()
}

test.afterEach(async () => {
  for (const ctx of live.splice(0)) await ctx.quit()
  for (const dir of dirs) removeDataDir(dir)
  dirs.clear()
})

/** A moment on the Chicago clock. */
const chicago = (day: string, hour: number, minute: number, second = 0): number => ctMoment(day, hour * 60 + minute) + Math.round(second * 1000)

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const startTimer = (app: ElectronApplication): Promise<void> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.bannerClock.start())
const bannerState = (app: ElectronApplication): Promise<BannerState> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.banner.state())
const closedDay = (app: ElectronApplication): Promise<string | null> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.getBannerClosedDay())
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The banner's page, once it is on screen with its words in. */
async function shownBanner(app: ElectronApplication): Promise<Page> {
  await expect.poll(async () => (await bannerState(app)).visible, { timeout: 15_000 }).toBe(true)
  const page = app.windows().find((candidate) => candidate.url().includes('banner.html'))
  if (!page) throw new Error('The banner is on screen but its page was not found')
  await page.waitForFunction(() => document.documentElement.dataset.shown === 'true')
  return page
}

/** What Electron says about the banner's window and about who has the keyboard. */
const windowFacts = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, screen }, title) => {
    const banner = BrowserWindow.getAllWindows().find((win) => win.getTitle() === title) ?? null
    const focused = BrowserWindow.getFocusedWindow()
    return {
      found: banner !== null,
      focusable: banner?.isFocusable() ?? null,
      focused: banner?.isFocused() ?? null,
      onTop: banner?.isAlwaysOnTop() ?? null,
      visible: banner?.isVisible() ?? null,
      resizable: banner?.isResizable() ?? null,
      bounds: banner?.getBounds() ?? null,
      keyboardWith: focused ? focused.getTitle() : null,
      area: screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    }
  }, BANNER_WINDOW_TITLE)

/**
 * Press the banner's X. The banner's page is gone the moment its X is pressed, sometimes before
 * Playwright's own click has come back to say it was done: that is what the X is for, not an error.
 */
async function pressX(banner: Page): Promise<void> {
  const gone = banner.waitForEvent('close')
  await banner.locator('#banner-close').click().catch((error: unknown) => {
    if (!banner.isClosed()) throw error
  })
  await gone
}

test('at 8:30 AM Chicago a big banner comes up across the top of the screen, never takes the keyboard, and only its X closes it', async () => {
  const { app, page } = await start()
  const errors: string[] = []
  app.on('window', (opened) => {
    opened.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    opened.on('pageerror', (error) => errors.push(error.stack ?? String(error)))
  })

  // A note is being written when the banner comes.
  await clickEmptySpace(page)
  await page.keyboard.type('Waiting for the open')
  const before = await windowFacts(app)
  expect(before.found).toBe(false)

  await setNow(app, chicago('2026-12-10', 8, 29, 56.5))
  await startTimer(app)
  expect((await bannerState(app)).open).toBe(false)
  // Still nothing a second and a half before the half hour.
  await pause(2000)
  expect((await bannerState(app)).open).toBe(false)
  expect(await windowCount(app)).toBe(1)

  const banner = await shownBanner(app)
  const state = await bannerState(app)
  expect(state.day).toBe('2026-12-10')
  expect(state.shown).toBe(1)

  // Across the top of the screen, edge to edge, and big.
  const facts = await windowFacts(app)
  expect(facts.found).toBe(true)
  expect(facts.visible).toBe(true)
  expect(facts.bounds).toMatchObject({ x: facts.area.x, y: facts.area.y, width: facts.area.width })
  expect(facts.bounds!.height).toBeGreaterThanOrEqual(100)
  expect(facts.bounds!.height).toBeLessThanOrEqual(260)
  expect(facts.onTop).toBe(true)
  expect(facts.resizable).toBe(false)

  // It cannot have the keyboard, and whoever had it still does.
  expect(facts.focusable).toBe(false)
  expect(facts.focused).toBe(false)
  expect(facts.keyboardWith).toBe(before.keyboardWith)
  expect(facts.keyboardWith).not.toBe(BANNER_WINDOW_TITLE)
  await page.keyboard.type(', still typing')
  await expect(editorBody(page)).toHaveText('Waiting for the open, still typing')

  // His words, big, in the middle; the X at the right; nothing cut off; no script in the page.
  const look = await banner.evaluate(() => {
    const box = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect()
    const style = (id: string): CSSStyleDeclaration => getComputedStyle(document.getElementById(id)!)
    return {
      title: document.getElementById('banner-title')!.textContent,
      text: document.getElementById('banner-text')!.textContent,
      all: document.body.innerText.replace(/\s+/g, ' ').trim(),
      titleSize: parseFloat(style('banner-title').fontSize),
      textSize: parseFloat(style('banner-text').fontSize),
      titleWeight: Number(style('banner-title').fontWeight),
      titleMiddle: box('banner-title').left + box('banner-title').width / 2,
      titleBottom: box('banner-title').bottom,
      textTop: box('banner-text').top,
      close: { left: box('banner-close').left, right: box('banner-close').right, top: box('banner-close').top, bottom: box('banner-close').bottom },
      closeLabel: document.getElementById('banner-close')!.getAttribute('aria-label'),
      wordsRight: Math.max(box('banner-title').right, box('banner-text').right),
      bannerHeight: box('banner').height,
      inner: { width: window.innerWidth, height: window.innerHeight },
      scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      scripts: document.scripts.length,
      font: [...document.fonts].some((face) => face.status === 'loaded' && face.family.includes('Atkinson')),
      opacity: getComputedStyle(document.querySelector('.banner-words')!).opacity
    }
  })
  expect(look.title).toBe(BANNER_TITLE)
  expect(look.text).toBe(BANNER_TEXT)
  expect(look.all).toBe(`${BANNER_TITLE} ${BANNER_TEXT}`)
  expect(look.all.toLowerCase()).not.toContain('everyday')
  expect(look.titleSize).toBeGreaterThanOrEqual(28)
  expect(look.titleSize).toBeGreaterThan(look.textSize * 1.4)
  expect(look.titleWeight).toBeGreaterThanOrEqual(700)
  expect(Math.abs(look.titleMiddle - look.inner.width / 2)).toBeLessThanOrEqual(1.5)
  expect(look.textTop).toBeGreaterThanOrEqual(look.titleBottom)
  expect(look.closeLabel).toBe('Close')
  expect(look.close.right - look.close.left).toBeGreaterThanOrEqual(48)
  expect(look.close.bottom - look.close.top).toBeGreaterThanOrEqual(48)
  expect(look.inner.width - look.close.right).toBeLessThanOrEqual(40)
  expect(look.close.left).toBeGreaterThan(look.wordsRight)
  expect(Math.abs((look.close.top + look.close.bottom) / 2 - look.bannerHeight / 2)).toBeLessThanOrEqual(3)
  expect(look.inner.width).toBe(facts.bounds!.width)
  expect(look.inner.height).toBe(facts.bounds!.height)
  expect(look.inner.height).toBe(Math.ceil(look.bannerHeight))
  expect(look.scroll).toEqual(look.inner)
  expect(look.scripts).toBe(0)
  expect(look.font).toBe(true)
  await expect.poll(() => banner.evaluate(() => getComputedStyle(document.querySelector('.banner-words')!).opacity)).toBe('1')

  // Clicking the words does not close it, and the minutes going by do not either.
  await banner.locator('#banner-title').click()
  await banner.locator('#banner').click({ position: { x: 20, y: 20 } })
  await setNow(app, chicago('2026-12-10', 8, 47))
  await pause(400)
  expect(await bannerState(app)).toMatchObject({ visible: true, day: '2026-12-10', shown: 1 })
  expect(await closedDay(app)).toBeNull()

  // The X: gone, and done for the day.
  await pressX(banner)
  await expect.poll(async () => (await bannerState(app)).open).toBe(false)
  await expect.poll(() => banner.isClosed()).toBe(true)
  expect(await closedDay(app)).toBe('2026-12-10')
  expect(await windowCount(app)).toBe(1)
  await setNow(app, chicago('2026-12-10', 15, 59))
  await pause(500)
  expect(await bannerState(app)).toMatchObject({ open: false, shown: 1 })
  await setNow(app, chicago('2026-12-11', 8, 29))
  await pause(400)
  expect((await bannerState(app)).open).toBe(false)

  // The note was never disturbed.
  await expect(editorBody(page)).toHaveText('Waiting for the open, still typing')
  expect(errors).toEqual([])
})

test('a late start still gets the day’s banner, quitting is not the X, and the morning after it is back at 8:30', async () => {
  const dataDir = freshDataDir()
  dirs.add(dataDir)

  // The computer comes on at 10:15: the banner is there at once.
  let ctx = await start({ dataDir })
  await setNow(ctx.app, chicago('2026-12-10', 10, 15))
  await startTimer(ctx.app)
  await shownBanner(ctx.app)
  expect((await bannerState(ctx.app)).day).toBe('2026-12-10')
  // The app is quit with the banner still up. That is not the X.
  await stop(ctx)

  ctx = await start({ dataDir })
  expect(await closedDay(ctx.app)).toBeNull()
  await setNow(ctx.app, chicago('2026-12-10', 13, 40))
  await startTimer(ctx.app)
  const again = await shownBanner(ctx.app)
  await pressX(again)
  await expect.poll(async () => (await bannerState(ctx.app)).open).toBe(false)
  expect(await closedDay(ctx.app)).toBe('2026-12-10')
  await stop(ctx)

  // Closed for the day: another start that afternoon shows nothing.
  ctx = await start({ dataDir })
  expect(await closedDay(ctx.app)).toBe('2026-12-10')
  await setNow(ctx.app, chicago('2026-12-10', 15, 5))
  await startTimer(ctx.app)
  await pause(900)
  expect(await bannerState(ctx.app)).toMatchObject({ open: false, shown: 0 })

  // The next morning: nothing before the half hour, the banner at it.
  await setNow(ctx.app, chicago('2026-12-11', 8, 29, 57))
  await pause(1200)
  expect((await bannerState(ctx.app)).open).toBe(false)
  await shownBanner(ctx.app)
  expect(await bannerState(ctx.app)).toMatchObject({ day: '2026-12-11', shown: 1 })
})

test('the switch in Settings takes the banner away and brings it back, and it wears the app’s theme', async () => {
  const { app, page } = await start()
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.library.setPreferences({ theme: 'paper' }))
  await page.reload()
  await page.waitForSelector('.app[data-ready="true"]')

  await setNow(app, chicago('2026-07-14', 9, 0))
  await startTimer(app)
  let banner = await shownBanner(app)
  const paint = (target: Page): Promise<{ theme: string | undefined; ground: string; ink: string }> =>
    target.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      ground: getComputedStyle(document.body).backgroundColor,
      ink: getComputedStyle(document.getElementById('banner-title')!).color
    }))
  expect(await paint(banner)).toEqual({ theme: 'paper', ground: 'rgb(245, 243, 237)', ink: 'rgb(37, 39, 43)' })

  // Settings says what it is, in his words, and has the switch.
  await page.keyboard.press('Control+,')
  const settings = page.getByTestId('settings')
  const toggle = settings.getByRole('switch', { name: 'Daily banner' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  const help = settings.getByTestId('daily-banner-help')
  await expect(help).toContainText('8:30 AM Chicago')
  await expect(help).toContainText(`${BANNER_TITLE} ${BANNER_TEXT}`)

  // Off: the banner goes, and that is not the X.
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect.poll(async () => (await bannerState(app)).open).toBe(false)
  expect(await closedDay(app)).toBeNull()
  await setNow(app, chicago('2026-07-14', 9, 20))
  await pause(500)
  expect((await bannerState(app)).open).toBe(false)

  // On again: it is still due today, so it is back.
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  banner = await shownBanner(app)
  expect(await bannerState(app)).toMatchObject({ day: '2026-07-14', shown: 2 })

  // The theme is changed while it is up. (First past the banner's own second measuring, which
  // writes the theme in as well: after it, only the change itself can repaint the banner.)
  await pause(900)
  expect((await paint(banner)).theme).toBe('paper')
  await settings.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: 'Midnight' }).click()
  await expect.poll(async () => (await paint(banner)).theme).toBe('midnight')
  expect(await paint(banner)).toEqual({ theme: 'midnight', ground: 'rgb(26, 27, 30)', ink: 'rgb(235, 229, 217)' })
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()

  // Left up overnight, it stands for the new day from 8:30, and its X closes that day.
  await setNow(app, chicago('2026-07-15', 8, 30, 5))
  await expect.poll(async () => (await bannerState(app)).day).toBe('2026-07-15')
  expect((await bannerState(app)).shown).toBe(2)
  // The notes come forward: the banner stays up.
  await app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.windows.show(true))
  await pause(300)
  expect((await windowFacts(app)).visible).toBe(true)
  await pressX(banner)
  await expect.poll(async () => (await bannerState(app)).open).toBe(false)
  expect(await closedDay(app)).toBe('2026-07-15')
})

test('the banner page in the build has the content security policy and no script', async () => {
  const html = readFileSync(join(ROOT, 'out/renderer/banner.html'), 'utf8')
  expect(html).toContain('http-equiv="Content-Security-Policy"')
  expect(html).toContain("script-src 'self'")
  expect(html).toContain("font-src 'self'")
  expect(html).not.toMatch(/<script/i)
  expect(html).toMatch(/<link rel="stylesheet"[^>]*href="\.\/assets\/banner-[^"]+\.css"/)
})
