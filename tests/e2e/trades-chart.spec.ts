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
  await expect(chart.getByTestId('day-chart-invite')).toContainText('Paste the day’s chart and I draw every trade on it')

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
