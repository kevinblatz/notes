/**
 * The Calendar, the day page and Stats (spec 6.5, 6.6, 4.1), on the sample journal (trades-seed.ts,
 * made up, ending Friday 27 November 2026) and on small made-up journals for the tiers.
 *
 * Every figure shown is checked against the pure modules on the same entries as stored
 * (query.ts summarize, stats.ts computeOverview / breakdown / processMatrix); what the views
 * write (the tint, the review in the session log) is checked as stored.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { filterEntries, queryContext, summarize, type QueryContext } from '@shared/trades/query'
import { breakdown, computeOverview, processMatrix } from '@shared/trades/stats'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { entriesByCell, monthOf } from '../../src/renderer/src/trades/calendar/month'
import { money, r as rText } from '../../src/renderer/src/trades/format'
import { percent, ratio, wholeDollars } from '../../src/renderer/src/trades/stats/figures'
import { expect, test } from './fixtures'
import { storedNotes } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { FRIDAY, FRIDAY_MORNING, blankEntry, legOf, logRows, noSidewaysScroll, openTrades, scoredTrade, seedJournal, storedConfig, storedLog, type JournalHandle } from './trades-helpers'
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
  start([...sampleEntries(), ...extra], { ...sampleConfig(), profile: { ...defaultJournalConfig().profile, name: 'Kev' } }, size)

/** The stored entries and a context like the window's, for the pure modules. */
async function stored(app: ElectronApplication): Promise<{ entries: Entry[]; config: JournalConfig; ctx: QueryContext }> {
  const [entries, config] = await Promise.all([storedLog(app), storedConfig(app)])
  return { entries, config, ctx: queryContext(config, entries, FRIDAY, config.ui.lens.scope) }
}

const view = (page: Page, key: 'log' | 'calendar' | 'stats'): Promise<void> => page.getByTestId(`trades-tab-${key}`).click()
const cell = (page: Page, day: string) => page.locator(`[data-testid="calendar-day"][data-day="${day}"]`)
const tile = (page: Page, id: string) => page.getByTestId(`tile-${id}`)
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What a cell shows: its marks in order and its net. */
const cellFacts = (page: Page) =>
  page.getByTestId('calendar-day').evaluateAll((cells) =>
    cells.map((element) => ({
      day: (element as HTMLElement).dataset.day ?? '',
      marks: Array.from(element.querySelectorAll('.tape .mark')).map((mark) => mark.getAttribute('data-mark')),
      net: element.querySelector('.cal-net')?.textContent ?? '',
      log: element.querySelector('.cal-log') !== null
    }))
  )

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

// ---------------------------------------------------------------- the calendar

test('the November grid: every cell and week equal to query.ts on the same entries; Thanksgiving empty; Sunday evening on Monday', async () => {
  // A trade dated Sunday 22 November at 19:10 on the journal's clock belongs to Monday the 23rd.
  const sunday = scoredTrade('sunday evening globex long', 100, 5_000, { day: '2026-11-22', entryMin: 19 * 60 + 10, loggedAt: Date.UTC(2026, 10, 23, 0, 30) })
  const { app, page } = await withSample([sunday])
  await view(page, 'calendar')
  await expect(page.getByTestId('calendar-month')).toHaveText('November 2026')

  const { entries, ctx, config } = await stored(app)
  const scope = filterEntries(entries, { ...config.ui.lens, period: { type: 'all' } }, ctx)
  const month = monthOf('2026-11', entriesByCell(scope), ctx)
  const shown = await cellFacts(page)
  const expected = month.weeks.flatMap((week) => week.days).map((day) => ({
    day: day.day,
    marks: day.marks.map((mark) => mark.mark),
    net: day.summary.netEntries > 0 ? money(day.summary.net)! : '',
    log: false
  }))
  expect(shown).toEqual(expected)
  // The same nets straight from summarize, by the entries' own days.
  const wed = entries.filter((entry) => entry.data.day === '2026-11-25')
  expect(shown.find((item) => item.day === '2026-11-25')!.net).toBe(money(summarize(wed, ctx).net))

  // Thanksgiving: nothing logged, nothing drawn.
  await expect(cell(page, '2026-11-26').locator('.mark')).toHaveCount(0)
  await expect(cell(page, '2026-11-26').locator('.cal-net')).toHaveCount(0)
  // Sunday evening is on Monday the 23rd: three marks there, the Sunday one first in time.
  const monday = shown.find((item) => item.day === '2026-11-23')!
  expect(monday.marks).toHaveLength(3)
  expect(monday.net).toBe(money(summarize(entries.filter((entry) => entry.data.day === '2026-11-23' || entry.data.day === '2026-11-22'), ctx).net))

  // The week column: net, entries, W L BE.
  const weeks = page.getByTestId('calendar-week')
  await expect(weeks).toHaveCount(month.weeks.length)
  for (const [index, week] of month.weeks.entries()) {
    const text = (await weeks.nth(index).textContent()) ?? ''
    if (week.summary.entries === 0) {
      expect(text).toBe('')
      continue
    }
    expect(text).toContain(money(week.summary.net)!)
    expect(text).toContain(`${week.summary.entries} ${week.summary.entries === 1 ? 'entry' : 'entries'}`)
    expect(text).toContain(`${week.summary.wins}W ${week.summary.losses}L`)
  }
})

test('paging by month with ‹ › and Today; a month with nothing says so; the tint is stored and washes stay off the text', async () => {
  const { app, page } = await withSample()
  await view(page, 'calendar')
  await page.getByTestId('calendar-previous').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('October 2026')
  await expect(cell(page, '2026-10-19').locator('.mark')).toHaveCount(2)
  await expect(page.getByTestId('calendar-empty')).toHaveCount(0)
  await page.getByTestId('calendar-next').click()
  await page.getByTestId('calendar-next').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('December 2026')
  await expect(page.getByTestId('calendar-empty')).toHaveText('Nothing logged in December.')
  await page.getByTestId('calendar-today').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('November 2026')
  await expect(cell(page, FRIDAY)).toHaveAttribute('tabindex', '0')

  // Money tint: the losing Monday 2 November at its deepest, the text in ink.
  await expect(cell(page, '2026-11-02')).toHaveAttribute('data-tint', 'loss-3')
  await expect(cell(page, '2026-11-26')).not.toHaveAttribute('data-tint', /.+/)
  const ink = await page.evaluate(() => getComputedStyle(document.querySelector('.trades')!).getPropertyValue('--ink').trim())
  const netColour = await cell(page, '2026-11-02').locator('.cal-net').evaluate((element) => getComputedStyle(element).color)
  const probe = await page.evaluate((value) => {
    const span = document.createElement('span')
    span.style.color = value
    document.body.append(span)
    const colour = getComputedStyle(span).color
    span.remove()
    return colour
  }, ink)
  expect(netColour).toBe(probe)

  await page.getByRole('radiogroup', { name: 'Tint' }).getByRole('radio', { name: 'Plan' }).click()
  await expect(cell(page, '2026-11-02')).not.toHaveAttribute('data-tint', /.+/)
  await expect(cell(page, '2026-11-09')).toHaveAttribute('data-tint', 'plan-3')
  await expect.poll(async () => (await storedConfig(app)).ui.calendarTint).toBe('plan')
})

test('a day: the pane beside the grid from 1180 px, the day page below; its entries open; the session log and Review this day, saved once', async () => {
  const { app, page } = await withSample([], { width: 1280, height: 900 })
  await view(page, 'calendar')
  await cell(page, '2026-11-25').click()
  const pane = page.getByTestId('calendar-day-pane')
  await expect(pane).toHaveAttribute('data-day', '2026-11-25')
  await expect(pane.getByTestId('day-entry')).toHaveCount(2)
  await expect(page.getByTestId('day-page')).toHaveCount(0)
  await pane.getByTestId('calendar-open-day').click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('day-page')).toHaveCount(0)

  await setWindowSize(app, page, 680, 900)
  await expect(pane).toHaveCount(0)
  await cell(page, FRIDAY).click()
  const day = page.getByTestId('day-page')
  await expect(day).toBeVisible()
  // His name, once, on the day page's heading.
  await expect(day.locator('.day-heading')).toHaveText('Kev’s dayFriday, November 27')
  const { entries, ctx } = await stored(app)
  const friday = entries.filter((entry) => entry.data.day === FRIDAY)
  await expect(day.getByTestId('day-counts')).toHaveText(`${friday.length} entries · 1W 1L`)
  await expect(day.getByTestId('day-facts')).toContainText(money(summarize(friday, ctx).net)!)
  await expect(day.getByTestId('day-session-log')).toContainText('No session log this day.')

  // Its entries open their page; Back returns to the day.
  await day.getByTestId('day-entry').first().click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()

  // Review this day: waits behind its button; saving writes the answers under "Review" in that day's session log.
  await expect(day.getByTestId('day-review-form')).toHaveCount(0)
  await day.getByTestId('day-review-open').click()
  await expect(day.getByTestId('day-review-1')).toBeFocused()
  await day.getByTestId('day-review-1').fill('Waited for the retrace on the first one.')
  await day.getByTestId('day-review-3').fill('Done after the first winner.')
  await day.getByTestId('day-review-save').click()
  await expect(day.getByTestId('day-review-answers')).toContainText('Waited for the retrace on the first one.')
  await expect(day.getByTestId('day-review-open')).toBeFocused()

  const logOf = async () => {
    const notes = await storedNotes(app)
    return notes.filter((note) => /^Session log/.test(note.title ?? ''))
  }
  await expect.poll(async () => (await logOf()).length).toBe(1)
  const reviewCount = (content: unknown): number => JSON.stringify(content).split('"text":"Review"').length - 1
  let [log] = await logOf()
  expect(reviewCount(log!.content)).toBe(1)
  expect(log!.plainText).toContain('What did I do well?')
  expect(log!.plainText).toContain('Waited for the retrace on the first one.')
  expect(log!.plainText).not.toContain('What would I do differently?')
  expect(log!.plainText).toContain('Done after the first winner.')

  // Saving again replaces it: still one Review, the new words in it.
  await day.getByTestId('day-review-open').click()
  await expect(day.getByTestId('day-review-1')).toHaveValue('Waited for the retrace on the first one.')
  await day.getByTestId('day-review-2').fill('Respect the bias.')
  await day.getByTestId('day-review-save').click()
  await expect(day.getByTestId('day-review-answers')).toContainText('Respect the bias.')
  await expect.poll(async () => (await logOf())[0]?.plainText ?? '').toContain('Respect the bias.')
  ;[log] = await logOf()
  expect(await logOf()).toHaveLength(1)
  expect(reviewCount(log!.content)).toBe(1)

  // Back on the grid the day has its session-log sign.
  await page.keyboard.press('Escape')
  await expect(cell(page, FRIDAY).getByTestId('calendar-log-sign')).toHaveCount(1)
})

// ---------------------------------------------------------------- stats: tiers and figures

test('tiers: 9 scored trades show counts only, 10 are early with a range, the sample shows ranges', async () => {
  const nine = Array.from({ length: 9 }, (_, index) => scoredTrade(`trade ${index}`, index % 3 === 0 ? -100 : 200, index % 3 === 0 ? -10_000 : 20_000, { loggedAt: FRIDAY_MORNING - (index + 1) * 60_000 }))
  let ctx = await start(nine)
  await view(ctx.page, 'stats')
  for (const id of ['win-rate', 'average-r', 'profit-factor']) {
    await expect(tile(ctx.page, id)).toHaveAttribute('data-tier', 'few')
    await expect(tile(ctx.page, id)).toContainText('Too few trades to say')
    await expect(tile(ctx.page, id)).not.toContainText('likely')
  }
  // Counts are facts and always show.
  await expect(tile(ctx.page, 'win-rate')).toContainText('6W 3L')
  await expect(tile(ctx.page, 'win-rate')).not.toContainText('%')
  await ctx.quit()
  live.splice(live.indexOf(ctx), 1)
  removeDataDir(ctx.dataDir)

  ctx = await start([...nine, scoredTrade('the tenth', 200, 20_000, { loggedAt: FRIDAY_MORNING - 20 * 60_000 })])
  await view(ctx.page, 'stats')
  await expect(tile(ctx.page, 'win-rate')).toHaveAttribute('data-tier', 'early')
  await expect(tile(ctx.page, 'win-rate')).toContainText('70%')
  await expect(tile(ctx.page, 'win-rate')).toContainText('early')
  await expect(tile(ctx.page, 'win-rate')).toContainText(/likely \d+ to \d+%/)
  await expect(tile(ctx.page, 'average-r')).toHaveAttribute('data-tier', 'early')
  await expect(tile(ctx.page, 'average-r')).toContainText(/about [+−][\d.]+R to [+−][\d.]+R/)
  await ctx.quit()
  live.splice(live.indexOf(ctx), 1)
  removeDataDir(ctx.dataDir)

  ctx = await withSample()
  await view(ctx.page, 'stats')
  await expect(tile(ctx.page, 'win-rate')).toHaveAttribute('data-tier', 'ok')
  await expect(tile(ctx.page, 'win-rate')).toContainText(/likely \d+ to \d+%/)
  await expect(tile(ctx.page, 'average-r')).toHaveAttribute('data-tier', 'ok')
})

test('every Overview figure equals stats.ts on the same entries; the header says what it rests on', async () => {
  const { app, page } = await withSample()
  await view(page, 'stats')
  await expect(page.getByTestId('stats-tab-overview')).toHaveAttribute('aria-selected', 'true')
  const { entries, ctx } = await stored(app)
  const overview = computeOverview(entries, ctx)
  const summary = summarize(entries, ctx)
  await expect(page.getByTestId('stats-rests-on')).toHaveText(`${summary.entries} entries · ${summary.accountResults} account results · ${summary.missed} not taken, in no figure`)
  await expect(tile(page, 'net')).toContainText(money(overview.net.value!)!)
  await expect(tile(page, 'net')).toContainText(`${overview.net.n} entries`)
  await expect(tile(page, 'win-rate')).toContainText(percent(overview.winRate.value!))
  await expect(tile(page, 'win-rate')).toContainText(`${overview.wins}W ${overview.losses}L ${overview.breakevens}BE`)
  await expect(tile(page, 'average-r')).toContainText(rText(overview.averageR.value!))
  await expect(tile(page, 'average-r')).toContainText(`from ${overview.averageR.n} trades`)
  await expect(tile(page, 'profit-factor')).toContainText(ratio(overview.profitFactor.value!))
  await expect(tile(page, 'average-win-loss')).toContainText(money(wholeDollars(overview.averageWin.value!))!)
  await expect(tile(page, 'average-win-loss')).toContainText(money(wholeDollars(overview.averageLoss.value!))!)
  await expect(tile(page, 'drawdown')).toContainText(money(overview.drawdown.value!)!)
  // The days it rests on, not how long the fall lasted.
  await expect(tile(page, 'drawdown')).toContainText(`· from ${overview.drawdown.n} days`)
  // The underwater strip is drawn by day like the tile: one deepest figure on the page.
  await expect(page.getByTestId('chart-under-deepest')).toHaveText(money(overview.drawdown.value!)!)
  // What each tile left out.
  await expect(tile(page, 'average-r')).toContainText('2 runs')
  await expect(tile(page, 'net')).toContainText('with no money result')
  // The charts say what they read.
  await expect(page.getByTestId('chart-equity').locator('svg[role="img"]').first()).toHaveAttribute('aria-label', new RegExp(`to ${escape(money(overview.net.value!)!)}`))
  await expect(page.getByTestId('chart-day')).toHaveCount(new Set(entries.filter((entry) => !entry.data.missed && entry.data.legs.length > 0).map((entry) => entry.data.day)).size)
  await expect(page.getByTestId('chart-r-dot')).toHaveCount(overview.averageR.n)
})

test('a breakdown row, a box of the 2 × 2 (one holding a run) and a day bar each open the Log with that filter and the same count', async () => {
  // A run with a rule broken that gave money back: it is in Tuition by the sign of its money.
  const brokeRun = blankEntry({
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
  })
  const { app, page } = await withSample([brokeRun])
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
  await page.getByRole('option', { name: 'Confluence' }).click()
  await expect(page.getByTestId('stats-edge')).toHaveAttribute('data-dim', 'confluence')
  await expect(page.getByTestId('edge-overlap')).toBeVisible()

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
  await view(page, 'calendar')
  expect(await page.getByTestId('calendar').textContent()).not.toContain('$')
  await cell(page, '2026-11-25').click()
  await expect(page.getByTestId('day-page')).toBeVisible()
  expect(await page.getByTestId('day-page').textContent()).not.toContain('$')
})

// ---------------------------------------------------------------- budgets: idle, widths, themes, keyboard

test('nothing left running on any page: no interval, no frame loop, no animation', async () => {
  const { page } = await withSample()
  await view(page, 'calendar')
  await page.waitForTimeout(700)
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
})

test('1280, 680 and 420 px: no sideways scroll on the calendar, the day page or any Stats page; three themes', async () => {
  const { app, page } = await withSample([], { width: 1280, height: 900 })
  for (const width of [1280, 680, 420]) {
    await setWindowSize(app, page, width, 900)
    await view(page, 'calendar')
    await expect(page.getByTestId('calendar')).toBeVisible()
    expect(await noSidewaysScroll(page), `calendar at ${width}`).toEqual([])
    if (width >= 1180) {
      await cell(page, '2026-11-25').click()
      await expect(page.getByTestId('calendar-day-pane')).toBeVisible()
      expect(await noSidewaysScroll(page), `pane at ${width}`).toEqual([])
      await page.getByTestId('calendar-open-day').click()
    } else {
      await cell(page, '2026-11-25').click()
    }
    await expect(page.getByTestId('day-page')).toBeVisible()
    expect(await noSidewaysScroll(page), `day page at ${width}`).toEqual([])
    // "Review this day" starts at the column's left edge, like the words above it.
    const [textLeft, columnLeft] = await page.getByTestId('day-page').getByTestId('day-review-open').evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      return [Math.round(range.getBoundingClientRect().left), Math.round(element.parentElement!.getBoundingClientRect().left)]
    })
    expect(Math.abs(textLeft - columnLeft), `review button at ${width}`).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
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
    await view(page, 'calendar')
    await expect(cell(page, '2026-11-02')).toHaveAttribute('data-tint', 'loss-3')
    // The wash is a token, and the text on it stays in ink.
    const [background, ink, net] = await cell(page, '2026-11-02').evaluate((element) => [getComputedStyle(element).backgroundImage, getComputedStyle(element).getPropertyValue('--ink'), getComputedStyle(element.querySelector('.cal-net')!).color])
    expect(background).toContain('gradient')
    expect(ink.trim()).not.toBe('')
    expect(net).not.toBe('')
    // A day with nothing logged (Thanksgiving) is the quietest cell: never brighter than the sheet, in Paper recessed below it.
    await expect(cell(page, '2026-11-26')).toHaveClass(/is-empty/)
    const [empty, sheet] = await cell(page, '2026-11-26').evaluate((element) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--sheet)'
      element.append(probe)
      const sheetColor = getComputedStyle(probe).color
      probe.remove()
      const light = (color: string): number => (color.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((sum, value) => sum + Number(value), 0)
      return [light(getComputedStyle(element).backgroundColor), light(sheetColor)]
    })
    if (theme === 'Paper') expect(empty).toBeLessThan(sheet)
    else expect(empty).toBe(sheet)
    await view(page, 'stats')
    await page.getByTestId('stats-tab-overview').click()
    await expect(page.getByTestId('chart-equity').locator('.chart-line')).toHaveCount(1)
    const stroke = await page.getByTestId('chart-equity').locator('.chart-line').evaluate((element) => getComputedStyle(element).stroke)
    expect(stroke).not.toBe('none')
  }
})

test('keyboard only: the grid by arrows and PageUp / PageDown, a day by Enter, a review by keys, Stats pages by arrows', async () => {
  const { app, page } = await withSample()
  await page.getByTestId('trades-tab-calendar').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('calendar')).toBeVisible()
  // The grid is one Tab stop and starts on today.
  await cell(page, FRIDAY).focus()
  await expect(cell(page, FRIDAY)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(cell(page, '2026-11-26')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(cell(page, '2026-11-19')).toBeFocused()
  await page.keyboard.press('PageUp')
  await expect(page.getByTestId('calendar-month')).toHaveText('October 2026')
  await page.keyboard.press('PageDown')
  await expect(page.getByTestId('calendar-month')).toHaveText('November 2026')
  await cell(page, '2026-11-25').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(cell(page, '2026-11-25')).toBeFocused()
  await expect(cell(page, '2026-11-25')).toHaveAttribute('tabindex', '0')
  expect(await page.getByTestId('calendar-day').evaluateAll((cells) => cells.filter((element) => element.getAttribute('tabindex') === '0').length)).toBe(1)

  await page.keyboard.press('Enter')
  const day = page.getByTestId('day-page')
  await expect(day).toBeVisible()
  await day.getByTestId('day-review-open').focus()
  await page.keyboard.press('Enter')
  await expect(day.getByTestId('day-review-1')).toBeFocused()
  await page.keyboard.type('Took the unicorn without hesitating.')
  await page.keyboard.press('Control+Enter')
  await expect(day.getByTestId('day-review-answers')).toContainText('Took the unicorn without hesitating.')
  await expect.poll(async () => (await storedNotes(app)).some((note) => note.plainText.includes('Took the unicorn without hesitating.'))).toBe(true)
  // Esc in an open review closes it and keeps the page; Esc again goes back with the keyboard on the day.
  await expect(day.getByTestId('day-review-open')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(day.getByTestId('day-review-form')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day.getByTestId('day-review-form')).toHaveCount(0)
  await expect(day).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day).toHaveCount(0)
  await expect(cell(page, '2026-11-25')).toBeFocused()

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
