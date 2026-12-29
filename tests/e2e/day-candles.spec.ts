/**
 * A trading day drawn by itself, from the one-minute prices the app keeps (docs/trade-journal/DAY.md
 * 5.3.4): with every trade on it and nothing asked of him, only when each of his fills lies in its own
 * minute's candle, never beside a chart he pasted, and still there when the feed is long gone. Then the
 * same candles on the trade's page, in Study (which must not show how it went before he answers) and
 * in the list of trades.
 *
 * Nothing goes online: the prices are a made-up day (tests/unit/made-candles.ts) that a stand-in for
 * the feed answers with, and his trades are made to fit it.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { ctMoment, MINUTE_MS } from '@shared/bias/clock'
import type { Candle } from '@shared/candles/day'
import type { ChartHints } from '@shared/trades/chart'
import type { EntryData } from '@shared/trades/types'
import { chartAnswer, madeDay } from '../unit/made-candles'
import { standIns, type StandIn } from './bias-data'
import { expect, test } from './fixtures'
import { copyImageToClipboard } from './helpers'
import { launch, removeDataDir, ROOT, type Launched } from './launch'
import { blankEntry, legOf, noSidewaysScroll, openCalendar, seedJournal, viewTab, type JournalHandle } from './trades-helpers'

interface Handle extends JournalHandle {
  testHooks: { biasResponses: Record<string, StandIn> | null; biasAsked: string[] }
  setNow: (ms: number) => void
  newsTick: () => Promise<void>
  candleTurn: () => Promise<void>
}

const ZONE = 'America/Chicago'
/** Wednesday 9 December 2026. */
const DAY = '2026-12-09'
const at = (min: number, day = DAY): number => ctMoment(day, min)
const clock = (text: string): number => Number(text.split(':')[0]) * 60 + Number(text.split(':')[1])

const live: Launched[] = []
test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

/** A trade out of his copier's file, in and out at the closes of two minutes of the day. */
function traded(candles: readonly Candle[], from: string, to: string, patch: Partial<EntryData> = {}): EntryData {
  const [inMin, outMin] = [clock(from), clock(to)]
  const close = (min: number): number => candles.find((candle) => candle.t === at(min))!.c
  const [entryPrice, exitPrice] = [close(inMin), close(outMin)]
  const sign = exitPrice >= entryPrice ? 1 : -1
  return blankEntry({
    day: DAY,
    loggedAt: at(clock('15:00')),
    entryMin: inMin,
    exitMin: outMin,
    instrument: 'MES',
    direction: sign === 1 ? 'long' : 'short',
    contracts: 2,
    entryPrice,
    exitPrice,
    stopPrice: entryPrice - sign * 400,
    targetPrice: entryPrice + sign * 1200,
    legs: [legOf(null, Math.abs(exitPrice - entryPrice) * 5 * 2)],
    imported: { source: 'tradesyncer', at: at(clock('15:00')), contract: 'MESZ6', trades: [{ account: 'demo', key: `demo|MES|${from}` }], tIn: at(inMin) + 21_000, tOut: at(outMin) + 9_000 },
    ...patch
  })
}

/** What the feed holds, and the app's clock. The feed runs eleven minutes behind. */
async function feed(app: ElectronApplication, candles: readonly Candle[] | null, now: number): Promise<void> {
  const others = Object.entries(standIns()).filter(([key]) => !key.includes('chart/'))
  const prices: StandIn = { status: 200, body: chartAnswer((candles ?? []).filter((candle) => candle.t < now - 11 * MINUTE_MS)) }
  const responses: Record<string, StandIn> = candles ? { ...Object.fromEntries(others), 'chart/MES%3DF': prices } : {}
  await app.evaluate(
    (_electron, input) => {
      const handle = (globalThis as unknown as { __tnTest: Handle }).__tnTest
      handle.testHooks.biasResponses = input.responses
      handle.setNow(input.now)
    },
    { responses, now }
  )
}
/** What the app's own timers do in a normal run: the free feed is read, and a finished day is kept. */
async function minutePasses(app: ElectronApplication): Promise<void> {
  await app.evaluate(async () => {
    const handle = (globalThis as unknown as { __tnTest: Handle }).__tnTest
    await handle.newsTick()
    await handle.candleTurn()
  })
}

const asked = (app: ElectronApplication): Promise<number> => app.evaluate(() => (globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.biasAsked.length)

/** The app at ten past three on the day, his file brought in, News never opened. */
async function evening(trades: EntryData[], candles: readonly Candle[], options: { now?: number; size?: { width: number; height: number } } = {}): Promise<Launched & { ids: string[] }> {
  const ctx = await launch({ size: options.size ?? { width: 1200, height: 1000 } })
  live.push(ctx)
  await feed(ctx.app, candles, options.now ?? at(clock('15:10')))
  await minutePasses(ctx.app)
  const ids = await seedJournal(ctx.app, trades)
  await ctx.app.evaluate((_electron, zone) => {
    const { library } = (globalThis as unknown as { __tnTest: JournalHandle }).__tnTest
    const config = library.getJournalConfig()
    library.saveJournalConfig({ ...config, profile: { ...config.profile, timeZone: zone, clockChecked: true } })
  }, ZONE)
  await openCalendar(ctx.page, { newJournalClock: ZONE })
  return { ...ctx, ids }
}
async function openDay(page: Page, day = DAY): Promise<void> {
  await page.locator(`[data-testid="calendar-day"][data-day="${day}"]`).click()
  await expect(page.getByTestId('day-page')).toBeVisible()
}

const candles = madeDay(DAY)
const three = [traded(candles, '8:52', '9:14'), traded(candles, '9:41', '9:47'), traded(candles, '11:02', '11:09')]

test('the day is drawn by itself with every trade on it, and he is asked for nothing', async () => {
  const { app, page, ids } = await evening(three, candles)
  const before = await asked(app)
  await openDay(page)
  const chart = page.getByTestId('day-chart')
  const drawn = chart.getByTestId('day-chart-feed')
  await expect(drawn).toBeVisible()
  // 8:25 to a quarter of an hour after the last exit, every minute of it.
  await expect(drawn.getByTestId('chart-candles')).toHaveAttribute('data-count', '180')
  await expect(drawn.getByTestId('chart-candles')).toHaveAttribute('data-first', String(at(clock('8:25'))))
  await expect(drawn.getByTestId('chart-candles')).toHaveAttribute('data-last', String(at(clock('11:24'))))
  expect(await drawn.getByTestId('chart-trade').evaluateAll((all) => all.map((each) => each.getAttribute('data-entry-id')))).toEqual(ids)
  // One dim line says where it is from, and there is nothing to adjust or to paste.
  await expect(drawn.getByTestId('day-chart-feed-line')).toHaveText('Drawn from the free feed')
  await expect(drawn.locator('button')).toHaveCount(0)
  await expect(chart.getByTestId('day-chart-invite')).toHaveCount(0)
  await expect(page.getByTestId('day-page')).not.toContainText(/paste|before the entry/i)

  // A card and its box light together, and a click on the box opens the trade.
  await page.locator(`[data-testid="day-card"][data-entry-id="${ids[1]}"]`).hover()
  await expect(drawn.locator(`[data-testid="chart-trade"][data-entry-id="${ids[1]}"]`)).toHaveClass(/is-lifted/)
  await drawn.locator(`[data-testid="chart-trade"][data-entry-id="${ids[0]}"]`).click()
  await expect(page.getByTestId('entry-page')).toBeVisible()

  // The trade's own page shows it on the same candles, from three quarters of an hour before.
  const stage = page.getByTestId('entry-shots')
  await expect(stage.getByTestId('chart-candles')).toHaveAttribute('data-first', String(at(clock('8:07'))))
  await expect(stage.getByTestId('chart-candles')).toHaveAttribute('data-last', String(at(clock('9:29'))))
  await expect(stage).toContainText('Drawn from the free feed')
  expect(await noSidewaysScroll(page)).toEqual([])
  // Neither page went online for it: only the timer's own turn did.
  expect(await asked(app)).toBe(before)
})

test('a day whose fills do not lie in the prices is not drawn, and nothing is said about it', async () => {
  // The second trade's exit is ten points off its minute, as after a change of contract or on another clock.
  const wrong = { ...three[1]!, exitPrice: three[1]!.exitPrice! + 1000 }
  const { page } = await evening([three[0]!, wrong, three[2]!], candles)
  await openDay(page)
  await expect(page.getByTestId('day-card')).toHaveCount(3)
  // A minute's time for the page to ask, and it has asked.
  await expect.poll(() => page.evaluate(async (day) => (await (window as unknown as { tn: { dayCandles: (day: string) => Promise<unknown[]> } }).tn.dayCandles(day)).length, DAY)).toBeGreaterThan(0)
  await expect(page.getByTestId('day-chart-feed')).toHaveCount(0)
  await expect(page.getByTestId('day-chart')).toHaveText('Add picture')
  await page.getByTestId('day-card-open').first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await expect(page.getByTestId('chart-candles')).toHaveCount(0)
})

test('a hole in the day is shown as one, and its line says how long it is', async () => {
  const holed = madeDay(DAY, { without: (t) => t >= at(clock('10:20')) && t < at(clock('10:27')) })
  const { page } = await evening(three, holed)
  await openDay(page)
  await expect(page.getByTestId('day-chart-feed-line')).toHaveText('Drawn from the free feed · 7 minutes missing')
  await expect(page.getByTestId('chart-candles')).toHaveAttribute('data-count', '173')
})

test('the candles come in while he looks at the page: the feed runs behind his last trade', async () => {
  // Ten past eleven: the file is in, the feed is still at 10:59.
  const { app, page } = await evening(three, candles, { now: at(clock('11:10')) })
  await page.clock.install()
  await openDay(page)
  await expect(page.getByTestId('day-card')).toHaveCount(3)
  await expect(page.getByTestId('day-chart-feed')).toHaveCount(0)
  await feed(app, candles, at(clock('11:40')))
  await minutePasses(app)
  await expect(page.getByTestId('day-chart-feed')).toHaveCount(0)
  // The page asks again by itself within the minute.
  await page.clock.fastForward(61_000)
  await expect(page.getByTestId('day-chart-feed')).toBeVisible()
})

test('kept: a week later, with no feed, the day is still drawn; the player ends at the entry until he has answered', async () => {
  const { app, page, dataDir, quit } = await evening(three, candles)
  await openDay(page)
  await expect(page.getByTestId('day-chart-feed')).toBeVisible()
  // The day is over at four: the next turn of the timer keeps it.
  await feed(app, candles, at(clock('18:00')))
  await minutePasses(app)
  live.splice(0)
  await quit()

  const again = await launch({ dataDir, size: { width: 1200, height: 1000 } })
  live.push(again)
  await feed(again.app, null, at(clock('9:00'), '2026-12-16'))
  await openCalendar(again.page, { newJournalClock: ZONE })
  await openDay(again.page)
  await expect(again.page.getByTestId('day-chart-feed').getByTestId('chart-candles')).toHaveAttribute('data-count', '180')
  await again.page.keyboard.press('Escape')

  // In Study a trade with neither a picture nor a word is worth a look now.
  await viewTab(again.page, 'study').click()
  const study = again.page.getByTestId('study')
  await expect(study.getByTestId('study-door-replay')).toHaveAttribute('data-count', '3')
  await study.getByTestId('study-door-replay').click()
  const card = again.page.getByTestId('study-player').locator('.study-card')
  const shown = card.getByTestId('chart-candles')
  await expect(shown).toHaveAttribute('data-last', String(at(clock('8:51'))))
  // The room to the right of it is the same whatever came after, and nothing of the exit is there.
  await expect(card.getByTestId('study-chart')).toHaveAttribute('data-view', 'before')
  await expect(card.getByTestId('chart-trade')).not.toHaveAttribute('data-y-exit', /./)
  await card.getByTestId('study-reveal').click()
  await expect(card.getByTestId('chart-candles')).toHaveAttribute('data-last', String(at(clock('9:29'))))
})

// ---------------------------------------------------------------- his own chart

interface Fixture {
  file: string
  cases: Array<{ hints: ChartHints; refusal: string | null }>
}
const PICTURE = 'page-liberation-1080.png'
const CHARTS = resolve(ROOT, 'tests/fixtures/charts')

test('a chart he pasted always wins: the drawn one makes way for it, and is back when he removes it', async () => {
  const { hints } = (JSON.parse(readFileSync(resolve(CHARTS, 'truth.json'), 'utf8')) as { pictures: Fixture[] }).pictures.find((each) => each.file === PICTURE)!.cases.find((each) => each.refusal === null)!
  const [a, b] = hints.fills as [ChartHints['fills'][number], ChartHints['fills'][number]]
  const local = new Date(a.t - 6 * 3_600_000)
  const day = local.toISOString().slice(0, 10)
  const minute = (t: number): number => Math.round((t - ctMoment(day, 0)) / MINUTE_MS)
  // A made-up day in which every minute holds both of his fills.
  const [low, high] = [Math.min(a.price, b.price), Math.max(a.price, b.price)]
  const wide = madeDay(day).map((candle) => ({ t: candle.t, o: low, h: high, l: low, c: high }))
  const trade = blankEntry({
    day,
    loggedAt: b.t,
    entryMin: minute(a.t),
    exitMin: minute(b.t),
    instrument: 'MES',
    direction: 'long',
    contracts: 1,
    entryPrice: a.price,
    exitPrice: b.price,
    legs: [legOf(null, 1000)],
    imported: { source: 'tradesyncer', at: b.t, contract: 'MESZ6', trades: [{ account: 'demo', key: 'demo|MES|1' }], tIn: a.t, tOut: b.t }
  })
  const { app, page } = await evening([trade], wide, { now: b.t + 3 * 3_600_000 })
  await openDay(page, day)
  const chart = page.getByTestId('day-chart')
  await expect(chart.getByTestId('day-chart-feed')).toBeVisible()

  await copyImageToClipboard(app, readFileSync(resolve(CHARTS, PICTURE)))
  await page.getByTestId('day-chart-choose').focus()
  await page.keyboard.press('Control+v')
  await expect(chart.getByTestId('day-chart-picture')).toHaveAttribute('data-state', 'drawn')
  await expect(chart.getByTestId('day-chart-feed')).toHaveCount(0)
  await page.getByTestId('day-card-open').first().click()
  await expect(page.getByTestId('entry-shot')).toHaveAttribute('data-shot', 'drawn')
  await expect(page.getByTestId('entry-shot').getByTestId('chart-trade')).toHaveCount(1)
  await expect(page.getByTestId('entry-shots').getByTestId('chart-candles')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await chart.getByTestId('day-chart-remove').click()
  await expect(chart.getByTestId('day-chart-picture')).toHaveCount(0)
  await expect(chart.getByTestId('day-chart-feed')).toBeVisible()
})
