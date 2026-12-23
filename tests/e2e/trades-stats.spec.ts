/**
 * Stats (spec 6.6, 4.1), on the sample journal (trades-seed.ts, made up, ending Friday 27
 * November 2026) and on small made-up journals for the tiers. (The calendar and the day page
 * have their own file since the day rebuild: trades-day.spec.ts.)
 *
 * Every figure shown is checked against the pure modules on the same entries as stored
 * (query.ts summarize, stats.ts computeOverview / breakdown / processMatrix).
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { filterEntries, isCounted, queryContext, summarize, type QueryContext } from '@shared/trades/query'
import { breakdown, computeOverview, cutBreakdown, cutFilters, dailySeries, processMatrix, type BreakdownRow, type Cut, type Figure } from '@shared/trades/stats'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { money, rAverage, shortTally, tradesLine } from '../../src/renderer/src/trades/format'
import { CUT_LEAD, CUT_LINE, atLeastText, cutName, emptyText } from '../../src/renderer/src/trades/stats/cuts'
import { cellText, daysWent, madeForEach, meanCents, percent } from '../../src/renderer/src/trades/stats/figures'
import { expect, test } from './fixtures'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { drawnMoney, FRIDAY, FRIDAY_MORNING, blankEntry, fromFile, legOf, logRows, noSidewaysScroll, openTrades, scoredTrade, seedJournal, storedConfig, storedLog, type JournalHandle } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
}

const live: Launched[] = []

test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)

/** The app at a size, the clock on Friday morning, a journal seeded, and Trades open. */
async function start(entries: EntryData[], config: Partial<JournalConfig> = {}, size = { width: 960, height: 900 }): Promise<Launched> {
  const ctx = await launch({ size })
  live.push(ctx)
  await setNow(ctx.app, FRIDAY_MORNING)
  await seedJournal(ctx.app, entries, config)
  await openTrades(ctx.page)
  return ctx
}

const withSample = (extra: EntryData[] = [], size?: { width: number; height: number }): Promise<Launched> =>
  start([...sampleEntries(), ...extra], { ...sampleConfig(), profile: { ...defaultJournalConfig().profile, name: 'Sam' } }, size)

/** The stored entries and a context like the window's, for the pure modules. */
async function stored(app: ElectronApplication): Promise<{ entries: Entry[]; config: JournalConfig; ctx: QueryContext }> {
  const [entries, config] = await Promise.all([storedLog(app), storedConfig(app)])
  return { entries, config, ctx: queryContext(config, entries, FRIDAY, config.ui.lens.scope) }
}

const view = (page: Page, key: 'log' | 'calendar' | 'stats'): Promise<void> => page.getByTestId(`trades-tab-${key}`).click()
const cell = (page: Page, day: string) => page.locator(`[data-testid="calendar-day"][data-day="${day}"]`)
const tile = (page: Page, id: string) => page.getByTestId(`tile-${id}`)
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Timers, frames and animations the page asks for while nothing happens. */
async function idleFor(page: Page, ms = 1500): Promise<{ setInterval: number; setTimeout: number; requestAnimationFrame: number; animations: number }> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __calIdle?: { counts: Record<string, number>; restore: () => void } }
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
    w.__calIdle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __calIdle: { counts: Record<string, number>; restore: () => void } }).__calIdle
    idle.restore()
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      animations: document.getAnimations().filter((a) => a.playState === 'running').length
    }
  })
}

// ---------------------------------------------------------------- stats: tiers and figures

test('tiers: 9 scored trades show what they made and how they went in one row, 10 give an early average and still no rate, the sample shows ranges', async () => {
  const nine = Array.from({ length: 9 }, (_, index) => scoredTrade(`trade ${index}`, index % 3 === 0 ? -100 : 200, index % 3 === 0 ? -10_000 : 20_000, { loggedAt: FRIDAY_MORNING - (index + 1) * 60_000 }))
  let ctx = await start(nine)
  await view(ctx.page, 'stats')
  // Not six tiles that each say "too few": the money and the counts are facts, and how far the win rate is.
  await expect(ctx.page.getByTestId('stats-tiles')).toHaveCount(0)
  const start9 = ctx.page.getByTestId('stats-start')
  await expect(ctx.page.getByTestId('stats-start-figure')).toHaveText('+$900')
  await expect(ctx.page.getByTestId('stats-start-tally')).toHaveText('6 W 3 L')
  await expect(start9).toContainText('Win rate shows from 30 won or lost: 21 to go.')
  await expect(start9).not.toContainText('%')
  await expect(start9).not.toContainText('likely')
  await ctx.quit()
  live.splice(live.indexOf(ctx), 1)
  removeDataDir(ctx.dataDir)

  ctx = await start([...nine, scoredTrade('the tenth', 200, 20_000, { loggedAt: FRIDAY_MORNING - 20 * 60_000 })])
  await view(ctx.page, 'stats')
  // A rate waits for the app's one minimum of 30, as q's does: 10 trades give the counts, no "70%".
  await expect(ctx.page.getByTestId('stats-start')).toHaveCount(0)
  await expect(tile(ctx.page, 'win-rate')).toContainText('7 W 3 L')
  await expect(tile(ctx.page, 'win-rate')).toContainText('Win rate shows from 30 won or lost: 20 to go')
  await expect(tile(ctx.page, 'win-rate')).not.toContainText('%')
  await expect(tile(ctx.page, 'average-r')).toHaveAttribute('data-tier', 'early')
  await expect(tile(ctx.page, 'average-r')).toContainText(/about [+−][\d.]+R to [+−][\d.]+R/)
  await ctx.quit()
  live.splice(live.indexOf(ctx), 1)
  removeDataDir(ctx.dataDir)

  ctx = await withSample()
  await view(ctx.page, 'stats')
  await expect(tile(ctx.page, 'win-rate')).toContainText(/likely \d+ to \d+%/)
  await expect(tile(ctx.page, 'average-r')).toHaveAttribute('data-tier', 'ok')
})

test('every Overview figure equals stats.ts on the same entries; the header says what it rests on', async () => {
  // One trade his file brought with no money on it yet: the net says it left it out. (The sample's two
  // entries of only words used to be that; they hold no trade now, and are in no figure and no count.)
  const { app, page } = await withSample([scoredTrade('short es off the pm high, no money on it yet', 100, null, { day: '2026-11-24', entryMin: 15 * 60 + 5, instrument: 'ES', direction: 'short' })])
  await view(page, 'stats')
  await expect(page.getByTestId('stats-tab-overview')).toHaveAttribute('aria-selected', 'true')
  const { entries, ctx } = await stored(app)
  const overview = computeOverview(entries, ctx)
  const summary = summarize(entries, ctx)
  // In trades, as he counts them: a setup he did not take is no trade, and is said after.
  // The sample's two entries of only words hold no trade of any kind: no trade, and counted nowhere (only a file makes a trade).
  expect([summary.said, summary.wordsOnly]).toEqual([0, 2])
  await expect(page.getByTestId('stats-rests-on')).toHaveText(tradesLine(summary))
  expect(tradesLine(summary)).toBe(`${overview.trades} trades · ${summary.missed} not taken`)
  // How many trades there are is said there, once: no tile repeats it.
  await expect(page.getByTestId('stats-tiles')).not.toContainText(/from \d+ trades/)
  await expect(tile(page, 'net')).toContainText(money(overview.net.value!)!)
  await expect(tile(page, 'win-rate')).toContainText(percent(overview.winRate.value!))
  await expect(tile(page, 'win-rate')).toContainText(shortTally(overview))
  await expect(tile(page, 'average-r')).toContainText(rAverage(overview.averageR.value!))
  // What a trade makes on average, and under it what each lost dollar brought back.
  await expect(tile(page, 'average-trade')).toContainText('Average per trade')
  await expect(tile(page, 'average-trade')).toContainText(money(meanCents(overview.averageTrade.value!))!)
  await expect(tile(page, 'average-trade')).toContainText(madeForEach(overview.profitFactor)!)
  expect(madeForEach(overview.profitFactor)).toMatch(/^\$\d+\.\d\d made for each \$1 lost$/)
  await expect(tile(page, 'average-win-loss')).toContainText(money(meanCents(overview.averageWin.value!))!)
  await expect(tile(page, 'average-win-loss')).toContainText(money(meanCents(overview.averageLoss.value!))!)
  await expect(tile(page, 'drawdown')).toContainText(money(overview.drawdown.value!)!)
  // When the fall was.
  await expect(tile(page, 'drawdown')).toContainText(overview.drawdown.from === overview.drawdown.to ? 'inside ' : ' to ')
  // The strip under the line goes trade by trade like the tile: one deepest figure on the page.
  await expect(page.getByTestId('chart-under-deepest')).toHaveText(money(overview.drawdown.value!)!)
  // What each tile left out.
  await expect(tile(page, 'average-r')).toContainText('2 logged as several trades at once')
  await expect(tile(page, 'net')).toContainText('without money')
  // Each tile says what it left out in one line, and no tile speaks of entries, runs or account results.
  for (const item of await page.getByTestId('stats-tiles').locator('.tile').all()) expect(await item.locator('.tile-line.is-left-out').count()).toBeLessThanOrEqual(1)
  for (const tab of ['process', 'accounts', 'overview']) {
    await page.getByTestId(`stats-tab-${tab}`).click()
    await expect(page.getByTestId('stats')).toHaveAttribute('data-page', tab)
    // He does not track his rules here: no plan, no box and no rule on any page.
    await expect(page.getByTestId('process-box').or(page.getByTestId('process-rules')).or(tile(page, 'plan'))).toHaveCount(0)
    // ("FOMO entry" is one of his mistakes, by name.)
    expect((await page.getByTestId('stats').innerText()).replace(/FOMO entry/g, ''), tab).not.toMatch(/\bentr(y|ies)\b|account results?\b|\bruns?\b/i)
  }
  // The charts say what they read.
  await expect(page.getByTestId('chart-equity').locator('svg[role="img"]').first()).toHaveAttribute('aria-label', new RegExp(`to ${escape(money(overview.net.value!)!)}`))
  await expect(page.getByTestId('chart-day')).toHaveCount(new Set(entries.filter((entry) => !entry.data.missed && entry.data.legs.length > 0).map((entry) => entry.data.day)).size)
  await expect(page.getByTestId('chart-r-dot')).toHaveCount(overview.averageR.n)
})

test('a breakdown row, a box of the 2 × 2 (one holding a run) and a day bar each open the Log with that filter and the same count', async () => {
  // A run with a rule broken that gave money back, its file's mark on it so it counts: it is in Tuition by the sign of its money.
  const brokeRun = fromFile(blankEntry({
    kind: 'run',
    day: '2026-11-25',
    loggedAt: Date.UTC(2026, 10, 25, 15, 50),
    windowStartMin: 600,
    windowEndMin: 640,
    instrument: 'MES',
    tradeCountMin: 4,
    tradeCountMax: 4,
    legs: [legOf(null, -21000)],
    rules: [{ ruleId: 'did-not-move-stop', text: 'Did not move the stop', answer: 'broken' }],
    rawText: 'scalped the open 4 times, moved my stop on the last one, gave back 210'
  }))
  // The plan's boxes and the rules are on the page only while he tracks his rules.
  const { app, page } = await start([...sampleEntries(), brokeRun], { ...sampleConfig(), profile: { ...defaultJournalConfig().profile, name: 'Sam', trackRules: true } })
  const { entries, ctx } = await stored(app)
  await view(page, 'stats')

  await page.getByTestId('stats-tab-edge').click()
  await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'setup')
  const setups = breakdown(entries, 'setup', ctx)
  const rows = page.getByTestId('edge-row')
  await expect(rows).toHaveCount(setups.rows.length)
  // By count, never by performance.
  expect(await rows.evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.key))).toEqual(setups.rows.map((row) => row.key))
  await expect(page.getByTestId('edge-luck')).toHaveText('With this many rows, some look good or bad by luck.')
  const sb = setups.rows.find((row) => row.key === 'silver-bullet')!
  await page.locator('[data-testid="edge-row"][data-key="silver-bullet"] button').click()
  await expect(page.getByTestId('log-row').first()).toBeVisible()
  await expect(logRows(page)).toHaveCount(sb.entries)
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toContainEqual({ dim: 'setup', values: ['silver-bullet'], not: false })

  // A dimension where rows overlap says so.
  await page.getByTestId('filter-clear').click()
  await view(page, 'stats')
  await page.getByTestId('edge-dimension').click()
  await page.getByRole('option', { name: 'Confluence', exact: true }).click()
  await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'confluence')
  await expect(page.locator('#edge-lead')).toHaveAttribute('title', /One trade can sit in several rows, so they do not add up to the total\./)

  // A box of the 2 × 2.
  await page.getByTestId('stats-tab-process').click()
  const matrix = processMatrix(entries, ctx)
  const tuition = matrix.boxes.find((item) => item.key === 'broke-lost')!
  const runId = entries.find((entry) => entry.data.rawText === brokeRun.rawText)!.id
  expect(tuition.ids).toContain(runId)
  const box = page.locator('[data-testid="process-box"][data-key="broke-lost"]')
  await expect(box).toHaveAttribute('data-count', String(tuition.count))
  await expect(box).toContainText('Tuition')
  await box.click()
  await expect(logRows(page)).toHaveCount(tuition.count)
  await expect(page.locator(`[data-testid="log-row"][data-id="${runId}"]`)).toHaveCount(1)
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toContainEqual({ dim: 'mark', values: ['down'], not: false })

  // A day bar.
  await page.getByTestId('filter-clear').click()
  await view(page, 'stats')
  await page.getByTestId('stats-tab-overview').click()
  const bar = page.locator('[data-testid="chart-day"][data-day="2026-11-02"]')
  await bar.click()
  await expect(logRows(page)).toHaveCount(entries.filter((entry) => entry.data.day === '2026-11-02' && !entry.data.missed).length)
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toContainEqual({ dim: 'day', values: ['2026-11-02'], not: false })
})

test('the Accounts lens changes the numbers; $ | R hides every dollar figure on every page', async () => {
  const { app, page } = await withSample()
  await view(page, 'stats')
  const allNet = await tile(page, 'net').textContent()
  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitemcheckbox', { name: 'Funded' }).click()
  await expect(tile(page, 'net')).not.toHaveText(allNet ?? '')
  const { entries, config } = await stored(app)
  const funded = queryContext(config, entries, FRIDAY, { type: 'kind', kind: 'funded' })
  const inScope = filterEntries(entries, { ...config.ui.lens, scope: { type: 'kind', kind: 'funded' } }, funded)
  await expect(tile(page, 'net')).toContainText(money(computeOverview(inScope, funded).net.value!)!)
  await page.getByTestId('stats-tab-accounts').click()
  await expect(page.getByTestId('account-card')).toHaveCount(1)
  await expect(page.getByTestId('account-card')).toContainText('Apex PA')

  // R: no dollar sign anywhere in Stats, the Calendar or the day.
  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitemcheckbox', { name: 'All accounts' }).click()
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  for (const key of ['overview', 'edge', 'process', 'accounts'] as const) {
    await page.getByTestId(`stats-tab-${key}`).click()
    await expect(page.getByTestId('stats')).toHaveAttribute('data-page', key)
    expect(await page.getByTestId('stats').textContent()).not.toContain('$')
  }
  await page.getByTestId('stats-tab-overview').click()
  await expect(tile(page, 'net')).toContainText('Total R')
  // One page never says two things about his days: the chart says how many of the tile's days have an R.
  const went = daysWent(dailySeries(entries, queryContext(config, entries, FRIDAY, { type: 'all' })), 'r')
  expect(went.drawn).toMatch(/^\d+ of \d+ days have R$/)
  await expect(tile(page, 'days')).toContainText(`${went.days} days`)
  await expect(tile(page, 'days')).toContainText(went.went)
  await expect(page.getByTestId('chart-days')).toContainText(went.drawn)
  await view(page, 'calendar')
  expect(await page.getByTestId('calendar').textContent()).not.toContain('$')
  await cell(page, '2026-11-25').click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  expect(await page.getByTestId('day-page').textContent()).not.toContain('$')
})

// ---------------------------------------------------------------- the breakdown (DAY.md 5.8)

/** The sample with his own names on some trades and a few stars, which the seed does not give. */
const withNamesAndStars = (size?: { width: number; height: number }): Promise<Launched> =>
  start(
    sampleEntries().map((data, index) => ({
      ...data,
      ...(data.setup === 'silver-bullet' && !data.missed ? { label: index % 2 ? 'A+ window trade' : 'a+ window trade' } : data.setup === 'judas' ? { label: 'Open fake-out' } : data.setup === 'unicorn' ? { label: `One of a kind ${index}` } : {}),
      ...(index % 6 === 2 ? { starredAt: FRIDAY_MORNING } : {})
    })),
    { ...sampleConfig(), profile: { ...defaultJournalConfig().profile, name: 'Sam' } },
    size
  )

const edgeRow = (page: Page, key: string) => page.locator(`[data-testid="edge-row"][data-key="${key}"]`)

async function pickCut(page: Page, cut: Cut): Promise<void> {
  await page.getByTestId('edge-dimension').click()
  await page.locator(`[data-testid="edge-cuts"] [data-cut="${cut}"]`).click()
  await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', cut)
  await expect(page.getByTestId('edge-cuts')).toHaveCount(0)
}

/** What a row of the breakdown shows, from the pure figures: trades, won and lost, win rate, what they made, the average. */
function rowTexts(row: BreakdownRow): { trades: string; tally: string; rate: string; made: string; average: string } {
  const quiet = (figure: Figure, write: (value: number) => string | null): string => {
    const text = cellText(figure, write).text
    return text === 'too few' ? '—' : text
  }
  return {
    trades: String(row.trades),
    tally: shortTally(row),
    rate: cellText(row.winRate, percent).text,
    made: row.net.value !== null && row.net.n > 0 ? drawnMoney(row.net.value) : '',
    average: quiet(row.average, (cents) => money(meanCents(cents)))
  }
}

test('the breakdown says what it does: its question, what the rows are when he points at it, and the cuts under When, What, Me and Accounts', async () => {
  const { page } = await withNamesAndStars()
  await view(page, 'stats')
  await page.getByTestId('stats-tab-edge').click()
  const edge = page.getByTestId('stats-edge')
  await expect(edge.getByRole('heading', { name: CUT_LEAD })).toBeVisible()
  expect(CUT_LEAD).toBe('Break my results down by')
  await expect(page.getByTestId('edge-dimension')).toHaveText('Setup')
  await expect(page.getByTestId('edge-dimension')).toHaveAccessibleName('Break my results down by: Setup')
  // What the rows are, how they are ordered and from when a figure shows is said when he points at the question, not over every table.
  expect(CUT_LINE).toBe('Each row is the trades that share it, and what they made.')
  await expect(edge.getByRole('heading', { name: CUT_LEAD })).toHaveAttribute('title', `${CUT_LINE} Most trades first. Averages show from 10 trades (early until 30), the win rate from 30.`)
  // The control sits above the table.
  const tops = await edge.evaluate((element) => ['[data-testid="edge-dimension"]', '[data-testid="edge-table"]'].map((selector) => Math.round(element.querySelector(selector)!.getBoundingClientRect().top)))
  expect(tops[0]!).toBeLessThan(tops[1]!)

  // The picker: four plain groups, each with its cuts; no plan and no rules unless he tracks them.
  await page.getByTestId('edge-dimension').click()
  const groups = await page.getByTestId('edge-cuts').getByRole('group').evaluateAll((items) => items.map((item) => [item.querySelector('.cut-group-name')!.textContent, Array.from(item.querySelectorAll('[role="option"]')).map((option) => option.textContent)]))
  expect(groups).toEqual([
    ['When', ['Session', 'Killzone', 'Hour of the day', 'Day of the week']],
    ['What', ['Setup', 'Confluence', 'Confluences together', 'Direction', 'Market']],
    ['Me', ['State of mind', 'Mistake', 'Starred', 'Name']],
    ['Accounts', ['Account']]
  ])
  await expect(page.getByRole('option', { name: 'Setup', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('option', { name: 'Confluences together' }).click()
  await expect(page.getByTestId('edge-dimension')).toHaveText('Confluences together')
  await expect(edge.getByRole('columnheader').first()).toHaveText('Confluences together')
  await expect(edge.getByRole('columnheader')).toHaveText(['Confluences together', 'Trades', 'Won, lost', 'Win rate', 'Made', 'Average', 'Average R'])
  await expect(page.getByTestId('edge-at-least')).toHaveText(atLeastText({ cut: 'together', atLeast: 3 })!)
  await expect(page.locator('#edge-lead')).toHaveAttribute('title', /One trade can sit in several rows/)

  // The cut is kept while he looks elsewhere.
  await page.getByTestId('stats-tab-overview').click()
  await page.getByTestId('stats-tab-edge').click()
  await expect(edge).toHaveAttribute('data-dim', 'together')
})

test('each new cut has the rows of the pure figures: confluence, confluences together, direction, hour, starred and name', async () => {
  const { app, page } = await withNamesAndStars()
  const { entries, ctx } = await stored(app)
  await view(page, 'stats')
  await page.getByTestId('stats-tab-edge').click()
  for (const cut of ['confluence', 'together', 'direction', 'hour', 'starred', 'name'] as const) {
    await pickCut(page, cut)
    const table = cutBreakdown(entries, cut, ctx)
    expect(table.rows.length, cut).toBeGreaterThan(1)
    const rows = page.getByTestId('edge-row')
    await expect(rows).toHaveCount(table.rows.length)
    expect(await rows.evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.key)), cut).toEqual(table.rows.map((row) => row.key))
    for (const row of table.rows) {
      const shown = edgeRow(page, row.key)
      const texts = rowTexts(row)
      await expect(shown.getByRole('rowheader'), `${cut} ${row.key}`).toHaveText(row.label)
      await expect(shown.getByTestId('edge-trades'), `${cut} ${row.key}`).toHaveText(texts.trades)
      await expect(shown.getByTestId('edge-tally'), `${cut} ${row.key}`).toHaveText(texts.tally)
      await expect(shown.getByTestId('edge-rate'), `${cut} ${row.key}`).toHaveText(texts.rate)
      await expect(shown.getByTestId('edge-made'), `${cut} ${row.key}`).toHaveText(texts.made)
      await expect(shown.getByTestId('edge-average'), `${cut} ${row.key}`).toHaveText(texts.average)
      // The same filters applied by hand give the same trades and the same money: the trades a file brought (no setup not taken, no note).
      const byHand = filterEntries(entries, { ...ctx.config.ui.lens, filters: cutFilters(cut, row.key) }, ctx).filter(isCounted)
      expect([byHand.length, summarize(byHand, ctx).net], `${cut} ${row.key}`).toEqual([row.entries, row.net.value ?? 0])
    }
    // Money is the shell's: coloured by its sign.
    const tones = await page.locator('[data-testid="edge-made"] .money').evaluateAll((items) => items.map((item) => [(item as HTMLElement).dataset.tone, item.textContent]))
    expect(tones, cut).toEqual(table.rows.filter((row) => row.net.n > 0).map((row) => [row.net.value! > 0 ? 'gain' : row.net.value! < 0 ? 'loss' : 'flat', drawnMoney(row.net.value!)]))
  }

  // What the rows are, cut by cut.
  const together = cutBreakdown(entries, 'together', ctx)
  expect(together.rows.every((row) => row.entries >= 3)).toBe(true)
  expect(together.rows.map((row) => row.label)).toContain('FVG + Liquidity sweep')
  expect(together.rows.some((row) => row.key.split('+').length === 3)).toBe(true)
  const names = cutBreakdown(entries, 'name', ctx)
  // Two spellings of one name are one row; a name on one trade has none.
  expect(names.rows.map((row) => row.key)).toEqual(['a+ window trade', 'open fake-out'])
  expect(cutBreakdown(entries, 'starred', ctx).rows.map((row) => row.label).sort()).toEqual(['Not starred', 'Starred'])
  expect(cutBreakdown(entries, 'direction', ctx).rows.map((row) => row.label)).toEqual(expect.arrayContaining(['Long', 'Short']))
  // The hours read as his clock goes.
  const hours = cutBreakdown(entries, 'hour', ctx).rows.map((row) => row.key).filter((key) => key !== 'none')
  expect(hours).toEqual([...hours].sort())
  expect(hours).toContain('09')
})

test('a "together" row opens the list with a filter for each confluence and the same count; a name row and a starred row too', async () => {
  const { app, page } = await withNamesAndStars()
  const { entries, ctx } = await stored(app)
  await view(page, 'stats')
  await page.getByTestId('stats-tab-edge').click()
  await pickCut(page, 'together')
  const table = cutBreakdown(entries, 'together', ctx)
  const pair = table.rows.find((row) => row.label === 'FVG + Liquidity sweep')!
  const triple = table.rows.find((row) => row.key.split('+').length === 3)!
  expect(pair.key).toBe('fvg+sweep')
  for (const row of [pair, triple]) {
    await edgeRow(page, row.key).getByRole('button').click()
    await expect(logRows(page).first()).toBeVisible()
    await expect(logRows(page)).toHaveCount(row.entries)
    expect(await logRows(page).evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.id).sort())).toEqual([...row.ids].sort())
    // One filter per confluence, so the list shows the trades that have all of them.
    await expect
      .poll(async () => (await storedConfig(app)).ui.lens.filters.filter((filter) => filter.dim === 'confluence'))
      .toEqual(row.key.split('+').map((id) => ({ dim: 'confluence', values: [id], not: false })))
    // Back in Stats the cut is still the one he picked.
    await page.getByTestId('filter-clear').click()
    await view(page, 'stats')
    await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'together')
  }

  for (const [cut, key] of [['name', 'a+ window trade'], ['starred', 'yes'], ['hour', '10'], ['direction', 'short']] as const) {
    await pickCut(page, cut)
    const row = cutBreakdown(entries, cut, ctx).rows.find((item) => item.key === key)!
    await edgeRow(page, key).getByRole('button').click()
    await expect(logRows(page).first()).toBeVisible()
    await expect(logRows(page), `${cut} ${key}`).toHaveCount(row.entries)
    await expect.poll(async () => (await storedConfig(app)).ui.lens.filters).toContainEqual({ dim: cut, values: [key], not: false })
    await page.getByTestId('filter-clear').click()
    await view(page, 'stats')
  }
})

test('the first time: with no tags on any trade the breakdown opens on the session, and a tag cut says what to do instead of an empty table', async () => {
  // Trades as a file brings them: times, sides and money, and nothing of his yet.
  const bare = Array.from({ length: 6 }, (_, index) =>
    scoredTrade('', index % 3 === 0 ? -100 : 100, index % 3 === 0 ? -5000 : 7500, { day: '2026-11-2' + (3 + (index % 3)), entryMin: 9 * 60 + 35 + index * 20, instrument: 'MES', direction: index % 2 ? 'short' : 'long' })
  )
  const { app, page } = await start(bare, { profile: { ...defaultJournalConfig().profile, trackRules: true } })
  const { entries, ctx } = await stored(app)
  await view(page, 'stats')
  await page.getByTestId('stats-tab-edge').click()
  const edge = page.getByTestId('stats-edge')
  // Not his setups (there are none): the session, which every timed trade has.
  await expect(edge).toHaveAttribute('data-dim', 'session')
  await expect(page.getByTestId('edge-row')).toHaveCount(cutBreakdown(entries, 'session', ctx).rows.length)
  await expect(page.locator('#edge-lead')).toHaveAttribute('title', new RegExp(`^${escape(CUT_LINE)}`))

  for (const cut of ['setup', 'confluence', 'together', 'state', 'mistake', 'starred', 'name', 'rule'] as const) {
    await pickCut(page, cut)
    const table = cutBreakdown(entries, cut, ctx)
    expect(table.empty, cut).toBe('no-tags')
    await expect(page.getByTestId('edge-empty'), cut).toHaveText(emptyText(table)!)
    await expect(page.getByTestId('edge-table'), cut).toHaveCount(0)
    await expect(page.getByTestId('edge-row'), cut).toHaveCount(0)
    // The question stays.
    await expect(page.getByTestId('edge-dimension')).toHaveText(cutName(cut))
  }
  await pickCut(page, 'confluence')
  await expect(page.getByTestId('edge-empty')).toContainText('No trade here has a confluence yet. Write about a day on its page')
  // He tracks rules here, so the plan and the rules are offered, under Me.
  await page.getByTestId('edge-dimension').click()
  await expect(page.getByTestId('edge-cuts').getByRole('group', { name: 'Me' }).getByRole('option')).toHaveText(['State of mind', 'Mistake', 'Starred', 'Name', 'Plan', 'Rule'])
  await page.keyboard.press('Escape')
  // The cuts that need nothing from him have their rows.
  for (const cut of ['hour', 'direction', 'weekday', 'market'] as const) {
    await pickCut(page, cut)
    await expect(page.getByTestId('edge-row'), cut).toHaveCount(cutBreakdown(entries, cut, ctx).rows.length)
    await expect(page.getByTestId('edge-empty')).toHaveCount(0)
  }

  // Two confluences on two trades: there are tags now, but nothing is on 3 trades together.
  const few = await start([
    scoredTrade('', 100, 5000, { entryMin: 600, confluences: [{ id: 'fvg', tf: null }, { id: 'sweep', tf: null }] }),
    scoredTrade('', -100, -2500, { entryMin: 620, confluences: [{ id: 'sweep', tf: null }, { id: 'fvg', tf: null }], label: 'Only one' })
  ])
  await view(few.page, 'stats')
  await few.page.getByTestId('stats-tab-edge').click()
  await expect(few.page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'confluence')
  await expect(few.page.getByTestId('edge-row')).toHaveCount(2)
  await pickCut(few.page, 'together')
  await expect(few.page.getByTestId('edge-empty')).toHaveText('No two confluences are on 3 trades together yet. A combination shows up from 3.')
  await expect(few.page.getByTestId('edge-empty')).toHaveAttribute('data-empty', 'too-few')
  await pickCut(few.page, 'name')
  await expect(few.page.getByTestId('edge-empty')).toContainText('No name is on 2 trades yet.')

  // The words wrap inside a narrow window.
  await setWindowSize(few.app, few.page, 420, 900)
  expect(await noSidewaysScroll(few.page)).toEqual([])
  await expect(few.page.getByTestId('edge-empty')).toBeVisible()

  // Only something he watched and did not take: no trade to break down.
  const none = await start([blankEntry({ missed: true, entryMin: 600, rawText: 'watched it go without me' })])
  await view(none.page, 'stats')
  await none.page.getByTestId('stats-tab-edge').click()
  await expect(none.page.getByTestId('edge-empty')).toHaveText('No trades in this view yet.')
  await expect(none.page.getByTestId('edge-table')).toHaveCount(0)
})

test('the breakdown by keyboard: the picker opens, moves and picks by keys, and a "together" row opens by Enter', async () => {
  const { app, page } = await withNamesAndStars()
  const { entries, ctx } = await stored(app)
  await page.getByTestId('trades-tab-stats').focus()
  await page.keyboard.press('Enter')
  await page.getByTestId('stats-tab-overview').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('stats')).toHaveAttribute('data-page', 'edge')
  // The tab the arrow went to takes the keyboard a frame later: only then is it free to be moved on.
  await expect(page.getByTestId('stats-tab-edge')).toBeFocused()
  const control = page.getByTestId('edge-dimension')
  await control.focus()
  await page.keyboard.press('Enter')
  const list = page.getByTestId('edge-cuts')
  await expect(list).toBeFocused()
  const active = (): Promise<string | null> => list.evaluate((element) => element.querySelector('[data-active="true"]')?.getAttribute('data-cut') ?? null)
  // It opens on the cut in use; arrows move through every cut, across the groups, and wrap.
  expect(await active()).toBe('setup')
  expect(await list.getAttribute('aria-activedescendant')).toBe(await list.locator('[data-cut="setup"]').getAttribute('id'))
  await page.keyboard.press('ArrowDown')
  expect(await active()).toBe('confluence')
  await page.keyboard.press('ArrowDown')
  expect(await active()).toBe('together')
  await page.keyboard.press('Home')
  expect(await active()).toBe('session')
  await page.keyboard.press('ArrowUp')
  expect(await active()).toBe('account')
  await page.keyboard.press('End')
  expect(await active()).toBe('account')
  // A letter jumps to the next cut that starts with it.
  await page.keyboard.press('n')
  expect(await active()).toBe('name')
  await page.keyboard.press('c')
  expect(await active()).toBe('confluence')
  await page.keyboard.press('c')
  expect(await active()).toBe('together')
  // Esc closes and changes nothing; the control has the keyboard again.
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  await expect(control).toBeFocused()
  await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'setup')
  // Enter picks.
  await page.keyboard.press('Enter')
  await expect(list).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'together')
  await expect(list).toHaveCount(0)
  await expect(control).toBeFocused()
  await expect(control).toHaveAttribute('aria-expanded', 'false')
  // Tab reaches the first row; Enter opens its trades.
  const table = cutBreakdown(entries, 'together', ctx)
  await page.keyboard.press('Tab')
  await expect(edgeRow(page, table.rows[0]!.key).getByRole('button')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(logRows(page).first()).toBeVisible()
  await expect(logRows(page)).toHaveCount(table.rows[0]!.entries)
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters.filter((filter) => filter.dim === 'confluence').length).toBe(2)
})

test('the breakdown at 1400, 680 and 420 px and in three themes: nothing sideways, money in the colour of its sign', async () => {
  const { app, page } = await withNamesAndStars({ width: 1400, height: 900 })
  await view(page, 'stats')
  await page.getByTestId('stats-tab-edge').click()
  for (const width of [1400, 680, 420]) {
    await setWindowSize(app, page, width, 900)
    for (const cut of ['together', 'name', 'hour', 'mistake'] as const) {
      await pickCut(page, cut)
      await expect(page.getByTestId('edge-row').first()).toBeVisible()
      expect(await noSidewaysScroll(page), `${cut} at ${width}`).toEqual([])
      // The question and what each row made are there at every width.
      await expect(page.getByTestId('edge-dimension'), `${cut} at ${width}`).toBeVisible()
      await expect(page.getByTestId('edge-made').first(), `${cut} at ${width}`).toBeVisible()
      await expect(page.getByTestId('edge-trades').first(), `${cut} at ${width}`).toBeVisible()
      // The control is never cut short: it shows the whole name of the cut.
      expect(await page.getByTestId('edge-dimension').locator('.lens-button-text').evaluate((element) => element.scrollWidth <= element.clientWidth), `${cut} at ${width}`).toBe(true)
    }
    // The picker fits the window too.
    await page.getByTestId('edge-dimension').click()
    const fits = await page.getByTestId('edge-cuts').evaluate((element) => {
      const box = element.parentElement!.getBoundingClientRect()
      return box.left >= 0 && box.right <= window.innerWidth && box.top >= 0 && box.bottom <= window.innerHeight
    })
    expect(fits, `picker at ${width}`).toBe(true)
    await page.keyboard.press('Escape')
    // The cut with the most rows and the longest labels.
    await pickCut(page, 'state')
    expect(await noSidewaysScroll(page), `state at ${width}`).toEqual([])
  }

  await setWindowSize(app, page, 960, 800)
  await pickCut(page, 'setup')
  const seen = new Set<string>()
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    const colours = await page.getByTestId('stats-edge').evaluate((element) => {
      const colour = (selector: string): string => getComputedStyle(element.querySelector(selector)!).color
      const token = (name: string): string => {
        const probe = document.createElement('span')
        probe.style.color = `var(${name})`
        element.appendChild(probe)
        const value = getComputedStyle(probe).color
        probe.remove()
        return value
      }
      return {
        gain: colour('.money[data-tone="gain"] .money-figure'),
        loss: colour('.money[data-tone="loss"] .money-figure'),
        gainInk: token('--gain-ink'),
        lossInk: token('--loss-ink'),
        ink: colour('[data-testid="edge-trades"]'),
        line: colour('[data-testid="edge-luck"]')
      }
    })
    expect([colours.gain, colours.loss], theme).toEqual([colours.gainInk, colours.lossInk])
    expect(colours.gain, theme).not.toBe(colours.loss)
    expect(colours.gain, theme).not.toBe(colours.ink)
    expect(colours.line, theme).not.toBe(colours.ink)
    seen.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor))
  }
  expect(seen.size).toBe(3)
})

// ---------------------------------------------------------------- budgets: idle, widths, themes, keyboard

test('nothing left running on any page: no interval, no frame loop, no animation', async () => {
  const { page } = await withSample()
  await view(page, 'calendar')
  // After the start the word list is read in, a little at a time while nothing else is going on: a slow machine is still at it here.
  await expect.poll(async () => (await idleFor(page, 700)).setTimeout, { timeout: 30_000 }).toBe(0)
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
  await cell(page, '2026-11-25').click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
  await page.keyboard.press('Escape')
  await view(page, 'stats')
  for (const key of ['overview', 'edge', 'process', 'accounts'] as const) {
    await page.getByTestId(`stats-tab-${key}`).click()
    await page.waitForTimeout(700)
    expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
  }
  // The breakdown on another cut, after its picker has been open and closed.
  await page.getByTestId('stats-tab-edge').click()
  await pickCut(page, 'together')
  await page.getByTestId('edge-dimension').click()
  await expect(page.getByTestId('edge-cuts')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('edge-cuts')).toHaveCount(0)
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
})

test('1280, 680 and 420 px: no sideways scroll on any Stats page; three themes', async () => {
  const { app, page } = await withSample([], { width: 1280, height: 900 })
  for (const width of [1280, 680, 420]) {
    await setWindowSize(app, page, width, 900)
    await view(page, 'stats')
    const rights: number[] = []
    for (const key of ['overview', 'edge', 'process', 'accounts'] as const) {
      await page.getByTestId(`stats-tab-${key}`).click()
      await expect(page.getByTestId('stats')).toHaveAttribute('data-page', key)
      expect(await noSidewaysScroll(page), `stats ${key} at ${width}`).toEqual([])
      rights.push(await page.getByTestId('stats-rests-on').evaluate((element) => Math.round(element.getBoundingClientRect().right)))
      if (key === 'overview') {
        // "Average win, loss" never breaks inside a figure: each stays with its word, the slash with the loss.
        const pair = await tile(page, 'average-win-loss').locator('.tile-pair').evaluate((element) => {
          const box = (selector: string): DOMRect => element.querySelector(selector)!.getBoundingClientRect()
          const halves = Array.from(element.querySelectorAll('.tile-half')).map((half) => half.getClientRects().length)
          return { halves, sepTop: Math.round(box('.tile-sep').top), lossTop: Math.round(box('.tile-pair-second .tile-half').top), lossBottom: Math.round(box('.tile-pair-second .tile-half').bottom), sepBottom: Math.round(box('.tile-sep').bottom) }
        })
        expect(pair.halves, `average win, loss at ${width}`).toEqual([1, 1])
        expect(Math.abs(pair.sepBottom - pair.lossBottom), `the slash sits with the loss at ${width}`).toBeLessThanOrEqual(4)
      }
    }
    // The header stays put from page to page, whether a page scrolls or not.
    expect(new Set(rights).size, `stats header at ${width}: ${rights.join(', ')}`).toBe(1)
  }
  // A page that does not fill the window keeps the scrollbar's room all the same.
  await setWindowSize(app, page, 1280, 2000)
  await page.getByTestId('stats-tab-accounts').click()
  expect(await page.locator('.trades-view').evaluate((element) => [getComputedStyle(element).scrollbarGutter, element.scrollHeight > element.clientHeight])).toEqual(['stable', false])
  const roomy = await page.getByTestId('stats-rests-on').evaluate((element) => Math.round(element.getBoundingClientRect().right))
  await page.getByTestId('stats-tab-overview').click()
  expect(await page.getByTestId('stats-rests-on').evaluate((element) => Math.round(element.getBoundingClientRect().right))).toBe(roomy)
  await view(page, 'calendar')
  expect(await page.locator('.trades-view').evaluate((element) => getComputedStyle(element).scrollbarGutter)).toBe('stable')

  await setWindowSize(app, page, 960, 800)
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await page.keyboard.press('Control+,')
    await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    await view(page, 'stats')
    await page.getByTestId('stats-tab-overview').click()
    await expect(page.getByTestId('chart-equity').locator('.chart-line')).toHaveCount(1)
    const stroke = await page.getByTestId('chart-equity').locator('.chart-line').evaluate((element) => getComputedStyle(element).stroke)
    expect(stroke).not.toBe('none')
  }
})

test('keyboard only: Stats pages by arrows, a row and a day column by Enter', async () => {
  const { app, page } = await withSample()
  await page.getByTestId('trades-tab-stats').focus()
  await page.keyboard.press('Enter')
  await page.getByTestId('stats-tab-overview').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('stats-tab-edge')).toBeFocused()
  await expect(page.getByTestId('stats')).toHaveAttribute('data-page', 'edge')
  await expect.poll(async () => (await storedConfig(app)).ui.statsPage).toBe('edge')
  // A row opens by Enter.
  await page.locator('[data-testid="edge-row"][data-key="silver-bullet"] button').focus()
  await page.keyboard.press('Enter')
  await expect(logRows(page).first()).toBeVisible()
  // A day column by arrows and Enter.
  await page.getByTestId('filter-clear').click()
  await page.getByTestId('trades-tab-stats').click()
  await page.getByTestId('stats-tab-overview').click()
  await page.getByTestId('chart-day').first().focus()
  await page.keyboard.press('End')
  await expect(page.getByTestId('chart-day').last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedConfig(app)).ui.lens.filters.some((filter) => filter.dim === 'day')).toBe(true)
})
