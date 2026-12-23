/**
 * Trades drawn on the day's chart (IMPORT.md 4 and 5.2, DAY.md 3, 5.3.4, 5.4, 5.7), on the chart
 * reader's synthetic charts (tests/fixtures/charts/, each with its truth: the fit, and fills that
 * sit on its candles). Every day here is made up: its trades are seeded on those fills.
 *
 * What is checked against the pure modules: the fit stored on the day's record (Shot.chart, role
 * 'chart') within a pixel of the truth; every drawn box at the pixels tradeBoxes gives on the
 * stored fit; the line under the chart; the crop of a trade's view (viewOf) and the cut of the
 * 'before' view at the entry candle.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { tradeBoxes, yOf, type ChartFit, type ChartHints, type TradeMark } from '@shared/trades/chart'
import { zoneOffsetMinutes } from '@shared/trades/time'
import type { Entry, EntryData, Shot } from '@shared/trades/types'
import { markOf } from '../../src/renderer/src/trades/chart/marks'
import { cropOf, entryCut } from '../../src/renderer/src/trades/chart/scene'
import { fitLine } from '../../src/renderer/src/trades/chart/words'
import { expect, test } from './fixtures'
import { copyImageToClipboard } from './helpers'
import { launch, removeDataDir, ROOT, setWindowSize, type Launched } from './launch'
import { blankEntry, legOf, noSidewaysScroll, openCalendar, seedJournal, storedDays, storedLog, viewTab, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
}

const CHARTS = resolve(ROOT, 'tests/fixtures/charts')
const ZONE = 'America/Chicago'

interface Truth {
  plot: ChartFit['plot']
  price: ChartFit['price']
  time: ChartFit['time']
  barMs: number
  offsetMin: number
}
interface Fixture {
  file: string
  width: number
  height: number
  truth: Truth | null
  cases: Array<{ name: string; hints: ChartHints; refusal: string | null }>
}
const FIXTURES = (JSON.parse(readFileSync(resolve(CHARTS, 'truth.json'), 'utf8')) as { pictures: Fixture[] }).pictures
const fixture = (file: string): Fixture => FIXTURES.find((each) => each.file === file)!
const png = (file: string): Buffer => readFileSync(resolve(CHARTS, file))

const live: Launched[] = []
test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** The day and the minute of a moment on Chicago's clock. */
function onClock(t: number): { day: string; min: number } {
  const local = new Date(t + zoneOffsetMinutes(t, ZONE) * 60000)
  return { day: local.toISOString().slice(0, 10), min: local.getUTCHours() * 60 + local.getUTCMinutes() }
}

/**
 * The made-up trades of a case: its fills taken two by two (In, Out), the last alone when odd
 * (still open). Long when the Out is higher, so the first wins; the second is made a short that
 * loses, the third a long that loses, and so on. 2 MES; the first has a stop and a target.
 */
function tradesOn(fills: ChartHints['fills']): EntryData[] {
  const out: EntryData[] = []
  for (let index = 0; index < fills.length; index += 2) {
    const a = fills[index]!
    const b = fills[index + 1] ?? null
    const n = out.length
    const up = b === null || b.price >= a.price
    const direction = n % 2 === 0 ? (up ? 'long' : 'short') : up ? 'short' : 'long'
    const sign = direction === 'long' ? 1 : -1
    const net = b === null ? null : (b.price - a.price) * sign * 5 * 2
    const at = onClock(a.t)
    out.push(
      blankEntry({
        day: at.day,
        loggedAt: a.t,
        entryMin: at.min,
        exitMin: b === null ? null : onClock(b.t).min,
        instrument: 'MES',
        direction,
        contracts: 2,
        entryPrice: a.price,
        exitPrice: b?.price ?? null,
        stopPrice: n === 0 ? a.price - sign * 600 : null,
        targetPrice: n === 0 ? a.price + sign * 1200 : null,
        legs: net === null ? [] : [legOf(null, net)],
        imported: { source: 'tradesyncer', at: a.t, contract: 'MESZ6', trades: [{ account: 'demo', key: `demo|MES|${direction}|${a.t}` }], tIn: a.t, tOut: b?.t ?? null }
      })
    )
  }
  return out
}

/** The app with the case's trades seeded and their day open on the day page. */
async function dayWith(fills: ChartHints['fills'], options: { size?: { width: number; height: number }; extra?: EntryData[] } = {}): Promise<Launched & { day: string; ids: string[] }> {
  const ctx = await launch({ size: options.size ?? { width: 1400, height: 900 } })
  live.push(ctx)
  const day = onClock(fills[0]!.t).day
  await setNow(ctx.app, fills[fills.length - 1]!.t + 3 * 3600_000)
  const ids = await seedJournal(ctx.app, [...tradesOn(fills), ...(options.extra ?? [])])
  // His journal runs on Chicago's clock, as his chart does.
  await ctx.app.evaluate((_electron, zone) => {
    const { library } = (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest
    const config = library.getJournalConfig()
    library.saveJournalConfig({ ...config, profile: { ...config.profile, timeZone: zone, clockChecked: true } })
  }, ZONE)
  await openCalendar(ctx.page, { newJournalClock: ZONE })
  await ctx.page.locator(`[data-testid="calendar-day"][data-day="${day}"]`).click()
  await expect(ctx.page.getByTestId('day-page')).toBeVisible()
  return { ...ctx, day, ids }
}

/** Paste a picture onto the day's chart with the keyboard on it. */
async function pasteChart(app: ElectronApplication, page: Page, file: string): Promise<void> {
  await page.getByTestId('day-chart-choose').focus()
  await copyImageToClipboard(app, png(file))
  await page.keyboard.press('Control+v')
}

const chartShots = async (app: ElectronApplication): Promise<Shot[]> => ((await storedDays(app))[0]?.data.shots ?? []).filter((shot) => shot.role === 'chart')

/** Every drawn trade's numbers as the DOM carries them. */
async function drawnBoxes(scope: Locator): Promise<Array<Record<string, string | null>>> {
  return scope.locator('[data-testid="chart-trade"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      id: node.getAttribute('data-entry-id'),
      x0: node.getAttribute('data-x0'),
      x1: node.getAttribute('data-x1'),
      yEntry: node.getAttribute('data-y-entry'),
      yExit: node.getAttribute('data-y-exit'),
      yStop: node.getAttribute('data-y-stop'),
      yTarget: node.getAttribute('data-y-target')
    }))
  )
}

const near = (a: string | null | undefined, b: number | null, by = 0.01): boolean => (b === null ? a == null : a != null && Math.abs(Number(a) - b) <= by)

/** The marks of the stored trades, as the window makes them. */
async function marksOf(app: ElectronApplication): Promise<Array<{ entry: Entry; mark: TradeMark }>> {
  return (await storedLog(app)).flatMap((entry) => {
    const mark = markOf(entry, ZONE)
    return mark ? [{ entry, mark }] : []
  })
}

function expectBoxesMatch(drawn: Array<Record<string, string | null>>, fit: ChartFit, marks: TradeMark[]): void {
  const boxes = tradeBoxes(fit, marks).filter((box) => box.inside)
  expect(drawn.map((each) => each.id).sort()).toEqual(boxes.map((box) => box.id).sort())
  for (const box of boxes) {
    const got = drawn.find((each) => each.id === box.id)!
    expect(near(got.x0, box.x0) && near(got.x1, box.x1) && near(got.yEntry, box.yEntry) && near(got.yExit, box.yExit) && near(got.yStop, box.yStop) && near(got.yTarget, box.yTarget), JSON.stringify({ got, box })).toBe(true)
  }
}

// ---------------------------------------------------------------- the day's chart

test('a chart pasted on the day page is read, stored on the day with its fit, and every trade is drawn on its candles', async () => {
  const picture = fixture('page-liberation-1080.png')
  const reads = picture.cases.find((each) => each.refusal === null)!
  const { app, page } = await dayWith(reads.hints.fills)
  const chart = page.getByTestId('day-chart')
  // A day that has its trades is asked for nothing: one quiet way to add a picture.
  await expect(chart.getByTestId('day-chart-invite')).toHaveCount(0)
  await expect(chart.getByTestId('day-chart-choose')).toHaveText('Add picture')

  await pasteChart(app, page, picture.file)
  const drawing = chart.getByTestId('day-chart-drawing')
  await expect(drawing).toBeVisible()

  // Stored on the day's own record, role 'chart', with a fit within a pixel of the truth.
  const shots = await chartShots(app)
  expect(shots).toHaveLength(1)
  const fit = shots[0]!.chart!
  const truth = picture.truth!
  expect(fit.by).toBe('auto')
  expect(fit.offsetMin).toBe(truth.offsetMin)
  for (const p of [truth.price.p0, truth.price.p1]) expect(Math.abs(yOf(fit, p) - (p === truth.price.p0 ? truth.price.y0 : truth.price.y1))).toBeLessThanOrEqual(1)
  const lineX = (t: number): number => fit.time.x0 + ((t - fit.time.t0) / (fit.time.t1 - fit.time.t0)) * (fit.time.x1 - fit.time.x0)
  expect(Math.abs(lineX(truth.time.t0) - truth.time.x0)).toBeLessThanOrEqual(1)
  expect(Math.abs(lineX(truth.time.t1) - truth.time.x1)).toBeLessThanOrEqual(1)
  // Nothing was copied onto the trades.
  for (const entry of await storedLog(app)) expect(entry.data.shots).toEqual([])

  // Every trade drawn where tradeBoxes puts it on the stored fit, numbered as the cards are.
  const marks = await marksOf(app)
  expectBoxesMatch(await drawnBoxes(drawing), fit, marks.map((each) => each.mark))
  await expect(drawing.locator('[data-testid="chart-trade"]')).toHaveCount(2)
  await expect(drawing.locator('[data-testid="chart-trade"][data-number="1"] .tc-badge')).toHaveText('1')

  // The line under it.
  await expect(chart.getByTestId('day-chart-line')).toHaveText(`${fitLine(fit)} · 2 of 2 trades on their candles`)
  // The clock that worked is remembered first.
  await expect.poll(async () => (await app.evaluate(() => (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest.library.getJournalConfig())).importing?.chartOffsets[0]).toBe(truth.offsetMin)
})

/** Press a key n times. */
async function press(page: Page, key: string, times: number): Promise<void> {
  for (let index = 0; index < times; index++) await page.keyboard.press(key)
}

/** Move the line in focus from `from` to `to` (whole pixels) with the arrow keys: ten at a time with Shift, then one. */
async function nudge(page: Page, axis: 'x' | 'y', from: number, to: number): Promise<void> {
  const delta = Math.round(to - from)
  const [less, more] = axis === 'y' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
  const key = delta < 0 ? less : more
  await press(page, `Shift+${key}`, Math.floor(Math.abs(delta) / 10))
  await press(page, key, Math.abs(delta) % 10)
}

/** Tab until the locator has the keyboard (at most `limit` presses). */
async function tabTo(page: Page, target: Locator, limit = 14, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  for (let step = 0; step < limit && !(await target.evaluate((element) => element === document.activeElement || element.contains(document.activeElement))); step++) await page.keyboard.press(key)
  await expect(target).toBeFocused()
}

/** Count timer and frame requests over a quiet moment, and the animations still running. */
async function idleFor(page: Page, ms = 1500): Promise<{ timers: number; frames: number; animations: number }> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __chartIdle?: { counts: Record<string, number>; restore: () => void } }
    const counts: Record<string, number> = { setInterval: 0, setTimeout: 0, requestAnimationFrame: 0 }
    const originals: Record<string, unknown> = {}
    for (const name of Object.keys(counts)) {
      const original = w[name] as (...args: unknown[]) => unknown
      originals[name] = original
      w[name] = (...args: unknown[]) => {
        counts[name]!++
        return original.apply(window, args)
      }
    }
    w.__chartIdle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __chartIdle: { counts: Record<string, number>; restore: () => void } }).__chartIdle
    idle.restore()
    return {
      timers: (idle.counts.setInterval ?? 0) + (idle.counts.setTimeout ?? 0),
      frames: idle.counts.requestAnimationFrame ?? 0,
      animations: document.getAnimations().filter((a) => a.playState === 'running').length
    }
  })
}

test('a chart whose prices do not hold the trades stays a plain picture with its reason, and is not read again', async () => {
  const picture = fixture('light-dejavu-1m.png')
  const far = picture.cases.find((each) => each.refusal === 'prices-do-not-fit')!
  const { app, page } = await dayWith(far.hints.fills, { size: { width: 960, height: 800 } })
  await pasteChart(app, page, picture.file)
  const figure = page.getByTestId('day-chart-picture')
  await expect(figure).toHaveAttribute('data-state', 'refused')
  await expect(figure).toHaveAttribute('data-refusal', 'prices-do-not-fit')
  await expect(figure.getByTestId('day-chart-why')).toHaveText(/^Your trades are not on this chart: its prices run from 7,4\d\d to 7,4\d\d\.$/)
  await expect(figure.getByTestId('day-chart-by-hand')).toHaveText('Set the scales by hand')
  await expect(figure.locator('img.day-chart-plain')).toBeVisible()
  await expect(figure.locator('[data-testid="chart-trade"]')).toHaveCount(0)
  // Kept as it is: on the day, with no fit.
  const shots = await chartShots(app)
  expect(shots).toHaveLength(1)
  expect(shots[0]!.chart).toBeUndefined()
  // Leaving the day and coming back does not read it again: the reason is there at once.
  await page.keyboard.press('Escape')
  await page.locator(`[data-testid="calendar-day"][data-day="${onClock(far.hints.fills[0]!.t).day}"]`).click()
  await expect(page.getByTestId('day-chart-picture')).toHaveAttribute('data-state', 'refused')
  await expect(page.getByTestId('day-chart-reading')).toHaveCount(0)
})

test('set the scales by hand, keyboard only: two price lines, two time lines, their values, Done stores a fit by hand and the boxes sit at its pixels; Esc changes nothing', async () => {
  const picture = fixture('light-dejavu-1m.png')
  const off = picture.cases.find((each) => each.refusal === 'not-sure')!
  const truth = picture.truth!
  const { app, page } = await dayWith(off.hints.fills, { size: { width: 1400, height: 900 } })
  await pasteChart(app, page, picture.file)
  const figure = page.getByTestId('day-chart-picture')
  await expect(figure).toHaveAttribute('data-state', 'refused')

  // Esc is Cancel: nothing stored. (From "Add picture" under the picture, back up into its line.)
  await tabTo(page, figure.getByTestId('day-chart-by-hand'), 14, 'Shift+Tab')
  await page.keyboard.press('Enter')
  const panel = page.getByTestId('hand-fit')
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect((await chartShots(app))[0]!.chart).toBeUndefined()

  await figure.getByTestId('day-chart-by-hand').focus()
  await page.keyboard.press('Enter')
  const lines = panel.getByTestId('hand-line')
  await expect(lines.nth(0)).toBeFocused()
  const at = async (index: number): Promise<number> => Number(await lines.nth(index).getAttribute('data-at'))
  await nudge(page, 'y', await at(0), truth.price.y0)
  await page.keyboard.press('Tab')
  await expect(lines.nth(1)).toBeFocused()
  await nudge(page, 'y', await at(1), truth.price.y1)
  await page.keyboard.press('Tab')
  await nudge(page, 'x', await at(2), truth.time.x0)
  await page.keyboard.press('Tab')
  await expect(lines.nth(3)).toBeFocused()
  await nudge(page, 'x', await at(3), truth.time.x1)
  // The values, typed the way the journal reads them ("850" is 8:50).
  const chicago = (t: number): string => {
    const at = onClock(t)
    return `${Math.floor(at.min / 60)}${String(at.min % 60).padStart(2, '0')}`
  }
  const prices = panel.getByTestId('hand-price')
  await tabTo(page, prices.nth(0))
  await page.keyboard.type((truth.price.p0 / 100).toFixed(2))
  await page.keyboard.press('Tab')
  await page.keyboard.type((truth.price.p1 / 100).toFixed(2))
  await page.keyboard.press('Tab')
  await page.keyboard.type(chicago(truth.time.t0))
  await page.keyboard.press('Tab')
  await page.keyboard.type(chicago(truth.time.t1))
  await expect(panel.getByTestId('hand-clock')).toHaveValue('journal')
  // The boxes are drawn live as he sets them.
  await expect(panel.locator('[data-testid="chart-trade"]').first()).toBeAttached()
  await tabTo(page, panel.getByTestId('hand-done'))
  await page.keyboard.press('Enter')
  await expect(panel).toHaveCount(0)

  const fit = (await chartShots(app))[0]!.chart!
  expect(fit.by).toBe('hand')
  expect(fit.barMs).toBeNull()
  expect(fit.offsetMin).toBe(-360)
  expect(Math.abs(yOf(fit, truth.price.p0) - truth.price.y0)).toBeLessThanOrEqual(1)
  expect(Math.abs(yOf(fit, truth.price.p1) - truth.price.y1)).toBeLessThanOrEqual(1)
  const drawing = page.getByTestId('day-chart-drawing')
  await expect(drawing).toBeVisible()
  expectBoxesMatch(await drawnBoxes(drawing), fit, (await marksOf(app)).map((each) => each.mark))
  await expect(page.getByTestId('day-chart-line')).toContainText('scales set by hand')
})

test('Adjust starts from the fit and stores a hand fit; Remove takes the chart off the day and one Ctrl+Z brings it back with its fit', async () => {
  const picture = fixture('page-liberation-1080.png')
  const reads = picture.cases.find((each) => each.refusal === null)!
  const { app, page } = await dayWith(reads.hints.fills)
  await pasteChart(app, page, picture.file)
  await expect(page.getByTestId('day-chart-drawing')).toBeVisible()
  const read = (await chartShots(app))[0]!.chart!

  await page.getByTestId('day-chart-adjust').click()
  const panel = page.getByTestId('hand-fit')
  await expect(panel.getByTestId('hand-price').nth(0)).toHaveValue((read.price.p0 / 100).toFixed(2))
  await expect(panel.getByTestId('hand-price').nth(1)).toHaveValue((read.price.p1 / 100).toFixed(2))
  await expect(panel.getByTestId('hand-status')).toHaveText('2 of 2 trades on this chart')
  // One price label off by a point: Done stores it, by hand, the rest as it was.
  await panel.getByTestId('hand-price').nth(0).fill(((read.price.p0 + 100) / 100).toFixed(2))
  await panel.getByTestId('hand-done').click()
  await expect(panel).toHaveCount(0)
  const adjusted = (await chartShots(app))[0]!.chart!
  expect(adjusted.by).toBe('hand')
  expect(adjusted.price.p0).toBe(read.price.p0 + 100)
  expect(adjusted.time).toEqual(read.time)
  expect(adjusted.offsetMin).toBe(read.offsetMin)

  // Remove: off the day in one step; Ctrl+Z brings the picture back with its fit.
  await page.getByTestId('day-chart-remove').click()
  await expect(page.getByTestId('day-chart-picture')).toHaveCount(0)
  await expect.poll(async () => (await chartShots(app)).length).toBe(0)
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('day-chart-drawing')).toBeVisible()
  await expect.poll(async () => (await chartShots(app))[0]?.chart).toEqual(adjusted)
})

test('the trade page draws the trade on the day’s chart, cropped around it, zooms, and a typed stop moves the box; the Log’s picture tile shows it too', async () => {
  const picture = fixture('page-liberation-1080.png')
  const reads = picture.cases.find((each) => each.refusal === null)!
  const { app, page } = await dayWith(reads.hints.fills)
  await pasteChart(app, page, picture.file)
  await expect(page.getByTestId('day-chart-drawing')).toBeVisible()
  const shot = (await chartShots(app))[0]!
  const fit = shot.chart!
  const [first] = await marksOf(app)
  const box = tradeBoxes(fit, [first!.mark])[0]!

  // A box is a link to its trade: by keyboard.
  const link = page.locator(`[data-testid="chart-trade"][data-entry-id="${first!.entry.id}"]`)
  await tabTo(page, link, 30)
  await page.keyboard.press('Enter')
  const stage = page.getByTestId('entry-stage')
  const drawn = stage.getByTestId('entry-chart')
  await expect(drawn).toBeVisible()
  await expect(drawn).toHaveAttribute('data-view', 'trade')
  const crop = cropOf(fit, first!.mark, box, { width: picture.width, height: picture.height }, 16 / 10, 'trade')
  expect((await drawn.getAttribute('data-crop'))!.split(' ').map(Number)).toEqual([crop.x, crop.y, crop.width, crop.height].map((n) => Number(n.toFixed(3))))
  await expect(drawn.getByTestId('chart-tags').locator('[data-tag]')).toHaveCount(4)
  await expect(drawn.locator('[data-tag="in"]')).toContainText(`Long 2 MES · In`)
  // Zoom: the stage zooms the drawing.
  await page.getByTestId('stage-frame').focus()
  await page.keyboard.press('+')
  await expect.poll(async () => Number(await page.getByTestId('stage-layer').getAttribute('data-scale'))).toBeGreaterThan(1.1)
  await page.keyboard.press('0')

  // A typed stop moves the box at once.
  await page.getByTestId('trade-stopPrice').click()
  await page.getByTestId('fact-field').fill(((first!.mark.entry - 300) / 100).toFixed(2))
  await page.keyboard.press('Enter')
  const moved = tradeBoxes(fit, [{ ...first!.mark, stop: first!.mark.entry - 300 }])[0]!
  await expect.poll(async () => Number(await drawn.locator('[data-testid="chart-trade"]').getAttribute('data-y-stop'))).toBeCloseTo(moved.yStop!, 2)

  // The Log's picture tile of a trade with no picture of its own shows it drawn.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await viewTab(page, 'log').click()
  await page.getByTestId('log-layout-pictures').click()
  await expect(page.getByTestId('log')).toHaveAttribute('data-layout', 'pictures')
  const tile = page.locator(`[data-testid="log-tile"][data-id="${first!.entry.id}"]`)
  await expect(tile.getByTestId('log-tile-chart')).toBeVisible()
  await expect(tile.getByTestId('log-tile-chart')).toHaveAttribute('data-view', 'trade')
})

test('a trade moved to the Funded calendar keeps the chart of its day, which is on the Eval page', async () => {
  const picture = fixture('page-liberation-1080.png')
  const { app, page } = await dayWith(picture.cases.find((each) => each.refusal === null)!.hints.fills)
  await pasteChart(app, page, picture.file)
  await expect(page.getByTestId('day-chart-drawing')).toBeVisible()
  const [first] = await marksOf(app)
  await tabTo(page, page.locator(`[data-testid="chart-trade"][data-entry-id="${first!.entry.id}"]`), 30)
  await page.keyboard.press('Enter')
  const drawn = page.getByTestId('entry-stage').getByTestId('entry-chart')
  await expect(drawn).toBeVisible()
  const crop = await drawn.getAttribute('data-crop')
  await page.getByTestId('entry-menu').click()
  await page.getByRole('menuitem', { name: 'Move to Funded' }).click()
  await expect(page.getByTestId('entry-page')).toHaveCount(0)

  // Opened in Funded, where that day's page has no chart of its own: the same candles, cut the same.
  await page.locator('.dp-date').click()
  await page.keyboard.press('Control+Shift+E')
  await expect(page.getByTestId('day-book')).toHaveText('Funded')
  await expect(page.getByTestId('day-card')).toHaveCount(1)
  await page.getByTestId('day-card-open').click()
  await expect(page.getByTestId('entry-book')).toHaveText('Funded')
  await expect(drawn).toBeVisible()
  await expect(drawn).toHaveAttribute('data-crop', crop!)
  expect((await storedDays(app)).map((record) => record.data.book ?? 'eval')).toEqual(['eval'])
})

test('Study: before the reveal the trade is cut at its entry candle with nothing of the result in the DOM; after it, the whole trade', async () => {
  const picture = fixture('page-liberation-1080.png')
  const reads = picture.cases.find((each) => each.refusal === null)!
  const { app, page } = await dayWith(reads.hints.fills)
  await pasteChart(app, page, picture.file)
  await expect(page.getByTestId('day-chart-drawing')).toBeVisible()
  const fit = (await chartShots(app))[0]!.chart!
  const marks = await marksOf(app)

  await page.keyboard.press('Escape')
  await viewTab(page, 'study').click()
  await page.getByTestId('study-door-replay').click()
  const card = page.getByTestId('study-player').locator('.study-card')
  const id = await card.getAttribute('data-entry')
  const { entry, mark } = marks.find((each) => each.entry.id === id)!
  const chart = card.getByTestId('study-chart')
  await expect(chart).toHaveAttribute('data-view', 'before')
  const svg = chart.getByTestId('entry-chart')
  await expect(svg).toBeVisible()
  // Nothing right of the entry candle is in view.
  const [x, , width] = (await svg.getAttribute('data-crop'))!.split(' ').map(Number)
  expect(x! + width!).toBeLessThanOrEqual(Number(entryCut(fit, mark).toFixed(3)) + 0.001)
  // Nothing of the result anywhere in it: no exit, no money, no R, in text, titles or labels.
  const html = await chart.evaluate((element) => element.outerHTML)
  const exit = (entry.data.exitPrice! / 100).toFixed(2)
  for (const secret of [exit, 'Out ', '$', 'R ·', 'data-x1', 'data-y-exit', 'tc-exit', 'Stop ', 'Target ']) expect(html, secret).not.toContain(secret)
  expect(html).toContain('In ')
  await expect(chart.locator('[data-tag]')).toHaveCount(1)

  await page.getByTestId('study-reveal').click()
  await expect(chart).toHaveAttribute('data-view', 'trade')
  await expect(chart.getByTestId('entry-chart').locator('[data-tag="out"]')).toContainText(`Out ${exit}`)
})

test('at 1400, 680 and 420 px and in the three themes the chart fits its column, nothing scrolls sideways, and nothing runs at rest', async () => {
  const picture = fixture('page-liberation-1080.png')
  const reads = picture.cases.find((each) => each.refusal === null)!
  const { app, page } = await dayWith(reads.hints.fills)
  await pasteChart(app, page, picture.file)
  const drawing = page.getByTestId('day-chart-drawing')
  await expect(drawing).toBeVisible()
  for (const width of [1400, 680, 420]) {
    await setWindowSize(app, page, width, 860)
    for (const theme of ['charcoal', 'midnight', 'paper']) {
      await page.evaluate((name) => document.documentElement.setAttribute('data-theme', name), theme)
      expect(await noSidewaysScroll(page)).toEqual([])
      const sizes = await drawing.evaluate((svg) => [svg.getBoundingClientRect().width, svg.closest('.day-chart')!.getBoundingClientRect().width])
      expect(Math.abs(sizes[0]! - sizes[1]!)).toBeLessThanOrEqual(2)
      // The gain and loss washes come from the tokens.
      const fill = await drawing.locator('.tc-zone.is-gain').first().evaluate((rect) => getComputedStyle(rect).fill)
      const gain = await page.evaluate(() => getComputedStyle(document.querySelector('.day-chart')!).getPropertyValue('--gain').trim())
      expect(fill.replace(/\s/g, '')).toBe(
        await page.evaluate((hex) => {
          const probe = document.createElement('span')
          probe.style.color = hex
          document.body.append(probe)
          const colour = getComputedStyle(probe).color
          probe.remove()
          return colour.replace(/\s/g, '')
        }, gain)
      )
    }
  }
  const idle = await idleFor(page)
  expect(idle).toEqual({ timers: 0, frames: 0, animations: 0 })
})
