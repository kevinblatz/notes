/**
 * The calendar (home) and the day page of the day rebuild (DAY.md 5.2, 5.3, 5.11), on the sample
 * journal (trades-seed.ts, made up, ending Friday 27 November 2026) and on a day imported from
 * the made-up Tradesyncer file (tests/fixtures/tradesyncer/day-four-accounts.csv: Wednesday 18
 * November 2026, eight trades on four accounts, Chicago's clock).
 *
 * Every figure shown is checked against the pure modules on the same entries as stored
 * (query.ts summarize, calendar/month.ts, day/model.ts); everything the views write (his words
 * on the trades, the day's record, trades made from words, stars, pictures, the plan, the clock)
 * is checked as stored.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newAccountsFor, parseFile, planImport } from '@shared/trades/import'
import { entryNet, isSaidOnly } from '@shared/trades/math'
import { compareWhen, filterEntries, queryContext, summarize, tradeNumbers, type QueryContext } from '@shared/trades/query'
import { isEmptyDay } from '@shared/trades/sanitize'
import { sameClock } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig, Scope } from '@shared/trades/types'
import { dayOf, entriesByCell, hasStar, monthOf, monthSummary, moneyStep, tintCap, winShare, dayValue } from '../../src/renderer/src/trades/calendar/month'
import { accountFigures, accountsOfDay, cardOf } from '../../src/renderer/src/trades/day/model'
import { clock, clockRange, count, dayLine, price, pts, r as rText, shortTally, tallyOf, tradesParts, tradesShort, wholeMoney, zoneName } from '../../src/renderer/src/trades/format'
import { percent } from '../../src/renderer/src/trades/stats/figures'
import { expect, test } from './fixtures'
import { copyImageToClipboard, makePng } from './helpers'
import { launch, removeDataDir, setWindowSize, type Launched } from './launch'
import { FRIDAY, FRIDAY_MORNING, blankEntry, dayRecord, fromFile, legOf, noSidewaysScroll, openCalendar, openPieces, closePieces, scoredTrade, seedJournal, storedConfig, storedDays, storedLog, storedTrash, viewTab, drawnMoney, type JournalHandle, type JournalWindow } from './trades-helpers'
import { sampleConfig, sampleEntries } from './trades-seed'

interface Handle extends JournalHandle {
  setNow: (ms: number) => void
  testHooks: { failSaves: boolean }
}

const live: Launched[] = []

test.afterEach(async () => {
  for (const ctx of live.splice(0)) {
    await ctx.quit()
    removeDataDir(ctx.dataDir)
  }
})

const setNow = (app: ElectronApplication, ms: number): Promise<void> => app.evaluate((_electron, at) => (globalThis as unknown as { __tnTest: Handle }).__tnTest.setNow(at), ms)
const failSaves = (app: ElectronApplication, on: boolean): Promise<void> =>
  app.evaluate((_electron, value) => {
    ;(globalThis as unknown as { __tnTest: Handle }).__tnTest.testHooks.failSaves = value
  }, on)

/** The app at a size and a moment, a journal seeded, and Trades open on the calendar. */
async function start(entries: EntryData[], config: Partial<JournalConfig> = {}, options: { now?: number; size?: { width: number; height: number } } = {}): Promise<Launched> {
  const ctx = await launch({ size: options.size ?? { width: 960, height: 900 } })
  live.push(ctx)
  await setNow(ctx.app, options.now ?? FRIDAY_MORNING)
  await seedJournal(ctx.app, entries, config)
  await openCalendar(ctx.page)
  return ctx
}

const withSample = (extra: EntryData[] = [], config: Partial<JournalConfig> = {}): Promise<Launched> =>
  start([...sampleEntries(), ...extra], { ...sampleConfig(), profile: { ...defaultJournalConfig().profile, name: 'Sam' }, ...config })

// ---------------------------------------------------------------- the file's day

const ZONE = 'America/Chicago'
const WEDNESDAY = '2026-11-18'
/** 16:00 in Chicago on the fixture's day. */
const WEDNESDAY_AFTERNOON = Date.UTC(2026, 10, 18, 22, 0, 0)

/** The fixture day as the import makes it: a journal on Chicago's clock with the file's four accounts, one entry per copied trade. */
function fileDay(): { config: JournalConfig; entries: EntryData[] } {
  const text = readFileSync(resolve(__dirname, '../fixtures/tradesyncer/day-four-accounts.csv'), 'utf8')
  const parsed = parseFile(text, { name: 'orders_history_1.csv', zone: ZONE })
  if ('error' in parsed) throw new Error(parsed.error)
  const base = defaultJournalConfig(ZONE, WEDNESDAY_AFTERNOON)
  let serial = 0
  const newId = (): string => `seed-${++serial}`
  const first = planImport([parsed], { entries: [], config: base }, { now: WEDNESDAY_AFTERNOON, newId })
  const accounts = newAccountsFor(first.accounts.filter((account) => account.accountId === null).map((account) => account.name), base, { newId })
  const plan = planImport([parsed], { entries: [], config: base }, { now: WEDNESDAY_AFTERNOON, newId, accounts })
  return { config: { ...base, accounts: [...base.accounts, ...accounts] }, entries: plan.entries.map((planned) => planned.data) }
}

async function withFileDay(size?: { width: number; height: number }, extra: EntryData[] = []): Promise<Launched> {
  const { config, entries } = fileDay()
  return start([...entries, ...extra], config, { now: WEDNESDAY_AFTERNOON, size })
}
/** The day's own page with a plan he typed that morning. */
const withPlan = (morning: string): EntryData => dayRecord(WEDNESDAY, { dayNotes: { morning, writeUps: [] } })

// Typed the way he types, about the fixture day: one trade the file does not hold (8:20), then its eight, then nothing more.
const WRITE_UP =
  'slept bad and came in tired. first one 8:20 shorted 5 at 6890.00 covered at 6893.50 for a loss, chased it. ' +
  'then 8:35 long 5 at 6902.00 off the fvg, sold 6912.00 at 8:41 at the target. ' +
  'shorted 5 at 6915.50 8:44 after the sweep of the highs, covered 6913.00. ' +
  'long again 6909.75 at 8:50 got stopped out 6906.50 was impatient. ' +
  'short 6904.00 8:55 stopped 6907.00 revenge trade. ' +
  'long 5 at 6908.00 9:05 moved my stop to entry and got stopped out at 6908.00 9:09. ' +
  'bought 6 at 6911.00 9:20 sold 6913.50 9:31. ' +
  'short 6914.25 at 9:39 stopped 6916.75. ' +
  'last one short 7 at 6918.00 9:50 covered 6915.50 9:52.'

// ---------------------------------------------------------------- reading the window and the store

/** The stored entries and a context like the window's, for the pure modules. */
async function stored(app: ElectronApplication, today = FRIDAY): Promise<{ entries: Entry[]; config: JournalConfig; ctx: QueryContext }> {
  const [entries, config] = await Promise.all([storedLog(app), storedConfig(app)])
  return { entries, config, ctx: queryContext(config, entries, today, config.ui.lens.scope) }
}

/** A day's stored entries in the order the journal shows them. */
const ofDay = (entries: Entry[], day: string, config: JournalConfig): Entry[] => entries.filter((entry) => entry.data.day === day).sort((a, b) => compareWhen(a, b, config.profile.timeZone))

const cell = (page: Page, day: string): Locator => page.locator(`[data-testid="calendar-day"][data-day="${day}"]`)
const dayPage = (page: Page): Locator => page.getByTestId('day-page')
const box = (page: Page): Locator => page.getByTestId('day-box')

/** What every cell shows: its figure, its counts, its star and its wash. */
const cellFacts = (page: Page) =>
  page.getByTestId('calendar-day').evaluateAll((cells) =>
    cells.map((element) => ({
      day: (element as HTMLElement).dataset.day ?? '',
      figure: element.querySelector('[data-testid="calendar-day-figure"]')?.textContent ?? '',
      counts: Array.from(element.querySelectorAll('[data-testid="calendar-day-counts"] > span')).map((part) => part.textContent ?? ''),
      star: element.querySelector('[data-testid="calendar-star"]') !== null,
      wash: (element as HTMLElement).dataset.wash ?? ''
    }))
  )

/** What every card shows. */
const cardFacts = (page: Page) =>
  page.getByTestId('day-card').evaluateAll((cards) =>
    cards.map((element) => {
      const text = (id: string): string => element.querySelector(`[data-testid="${id}"]`)?.textContent ?? ''
      return {
        id: (element as HTMLElement).dataset.entryId ?? '',
        // Only a trade that counts goes by a number (query.ts `tradeNumbers`).
        number: (element as HTMLElement).dataset.number === undefined ? null : Number((element as HTMLElement).dataset.number),
        tone: (element as HTMLElement).dataset.tone ?? null,
        time: text('day-card-time'),
        side: element.querySelector('.side')?.getAttribute('data-side') ?? null,
        size: text('day-card-size'),
        prices: text('day-card-prices'),
        points: text('day-card-points'),
        figure: text('day-card-figure'),
        mark: element.querySelector('[data-testid="day-card-mark"]')?.getAttribute('data-result') ?? null,
        starred: element.querySelector('[data-testid="day-card-star"]')?.getAttribute('aria-pressed') === 'true',
        words: text('day-card-words'),
        fromWords: element.querySelector('[data-testid="day-card-from-words"]') !== null
      }
    })
  )

/** A day's cards as the pure model says they should read, from the stored entries. */
function expectedCards(entries: Entry[], day: string, config: JournalConfig, ctx: QueryContext, record: Entry | null, unit: 'money' | 'r' = 'money') {
  const list = ofDay(entries, day, config)
  const numbers = tradeNumbers(list)
  return list.map((entry) => {
    const card = cardOf(entry, numbers.get(entry.id) ?? null, ctx, record)
    return {
      id: entry.id,
      number: card.number,
      tone: card.tone,
      time: card.startMin === null ? '' : card.kind === 'run' && card.endMin !== null ? clockRange(card.startMin, card.endMin) : clock(card.startMin),
      side: card.direction,
      size: [card.contracts, card.instrument].filter((part) => part !== null).join(' '),
      prices: card.entryPrice === null ? '' : `${price(card.entryPrice)}${card.exitPrice === null ? '' : ` → ${price(card.exitPrice)}`}`,
      points: card.points === null || card.missed ? '' : pts(card.points),
      figure: card.missed ? '' : unit === 'money' ? (card.cents === null ? '' : drawnMoney(card.cents)) : card.r === null ? '' : rText(card.r),
      mark: card.missed ? 'missed' : card.outcome,
      starred: card.starred,
      words: card.words.trim(),
      fromWords: card.fromWords
    }
  })
}

/** The window's own store, read through the shared pieces' test page (which shows over whatever is open). */
async function windowState(page: Page): Promise<{ importing: unknown; topPage: unknown }> {
  await openPieces(page)
  const value = await page.evaluate(() => {
    const state = (window as unknown as JournalWindow).__tnJournal.getTrades() as unknown as { importing: unknown; pages: unknown[] }
    return { importing: state.importing, topPage: state.pages[state.pages.length - 1] ?? null }
  })
  await closePieces(page)
  return value
}

/** Timers, frames and animations the page asks for while nothing happens. */
async function idleFor(page: Page, ms = 1500): Promise<{ setInterval: number; setTimeout: number; requestAnimationFrame: number; animations: number }> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown> & { __dayIdle?: { counts: Record<string, number>; restore: () => void } }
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
    w.__dayIdle = { counts, restore: () => Object.assign(w, originals) }
  })
  await page.waitForTimeout(ms)
  return page.evaluate(() => {
    const idle = (window as unknown as { __dayIdle: { counts: Record<string, number>; restore: () => void } }).__dayIdle
    idle.restore()
    return {
      setInterval: idle.counts.setInterval ?? 0,
      setTimeout: idle.counts.setTimeout ?? 0,
      requestAnimationFrame: idle.counts.requestAnimationFrame ?? 0,
      animations: document.getAnimations().filter((a) => a.playState === 'running').length
    }
  })
}

/** The colour a token resolves to inside the Trades tab. */
const tokenColour = (page: Page, token: string): Promise<string> =>
  page.evaluate((name) => {
    const probe = document.createElement('span')
    probe.style.color = `var(${name})`
    document.querySelector('.trades')!.append(probe)
    const colour = getComputedStyle(probe).color
    probe.remove()
    return colour
  }, token)

async function setTheme(page: Page, theme: 'Charcoal' | 'Midnight' | 'Paper'): Promise<void> {
  await page.keyboard.press('Control+,')
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
}

// ---------------------------------------------------------------- the calendar

test('the November grid under two lenses: every cell, week and the month’s line equal to the pure figures on the stored entries', async () => {
  // A trade dated Sunday 22 November at 19:10 on the journal's clock belongs to Monday the 23rd.
  const sunday = scoredTrade('sunday evening globex long', 100, 5_000, { day: '2026-11-22', entryMin: 19 * 60 + 10, loggedAt: Date.UTC(2026, 10, 23, 0, 30) })
  const starred = scoredTrade('the one to study again', 200, 10_000, { day: '2026-11-24', entryMin: 9 * 60 + 40, starredAt: FRIDAY_MORNING - 1 })
  const { app, page } = await withSample([sunday, starred])
  await expect(page.getByTestId('calendar-month')).toHaveText('November 2026')

  const check = async (unit: 'money' | 'r', scope: Scope = { type: 'all' }): Promise<void> => {
    // What he picks shows at once and is stored a moment later. The grid is held against what is stored.
    await expect.poll(async () => (await storedConfig(app)).ui.lens).toMatchObject({ unit, scope })
    const { entries, ctx, config } = await stored(app)
    const inScope = filterEntries(entries, { ...config.ui.lens, scope: ctx.scope, period: { type: 'all' } }, ctx)
    const byCell = entriesByCell(inScope)
    const month = monthOf('2026-11', byCell, ctx)
    const cap = tintCap([...byCell].map(([day, list]) => dayValue(dayOf(day, list, ctx).summary) ?? 0))
    const figureOf = (summary: ReturnType<typeof summarize>): string => (unit === 'money' ? (summary.netEntries > 0 ? drawnMoney(summary.net) : '') : summary.rTrades > 0 ? rText(summary.r) : '')
    const partOf = (summary: ReturnType<typeof summarize>): string[] => (unit === 'r' && summary.rTrades > 0 && summary.rTrades < summary.trades ? [`${summary.rTrades} of ${summary.trades} have R`] : [])
    const expected = month.weeks
      .flatMap((week) => week.days)
      .map((day) => {
        const step = moneyStep(dayValue(day.summary), cap)
        const tally = shortTally(tallyOf(day.summary))
        return {
          day: day.day,
          figure: day.entries.length === 0 ? '' : figureOf(day.summary),
          // The wins and losses say how many trades there were too; one trade is "1 trade" (its colour and money say how it
          // went), and a day of only a setup he did not take, which is no trade, "1 not taken". In R, how many of them have one first.
          counts: day.entries.length === 0 ? [] : [...partOf(day.summary), tally === '' || day.summary.trades === 1 ? tradesShort(day.summary) : tally],
          star: hasStar(day.entries),
          wash: step === 0 ? '' : `${step > 0 ? 'gain' : 'loss'}-${Math.abs(step)}`
        }
      })
    await expect.poll(() => cellFacts(page)).toEqual(expected)

    // The week column: the week's money and trades.
    const weeks = page.getByTestId('calendar-week')
    await expect(weeks).toHaveCount(month.weeks.length)
    for (const [index, week] of month.weeks.entries()) {
      await expect(weeks.nth(index)).toHaveText(week.summary.entries === 0 ? '' : `${figureOf(week.summary)}${partOf(week.summary)[0] ?? tradesShort(week.summary)}`)
    }
    // The month's line: what the month made over its own days.
    const made = monthSummary(month, ctx)
    await expect(page.getByTestId('calendar-month-figure')).toHaveText(figureOf(made))
    // How they went, then the won share: of the trades he took, and only from the one minimum of decided trades (shared/sampleSize.ts);
    // what he did not take comes after it. A smaller month gives its counts alone.
    const { trades, beside } = tradesParts(made, unit)
    const share = winShare(made)
    await expect(page.getByTestId('calendar-month-facts')).toHaveText([trades, shortTally(tallyOf(made)), share === null ? '' : `${percent(share)} won`, ...beside].filter(Boolean).join(' · '))
  }

  // Every account, in dollars.
  await check('money')
  const { entries, ctx } = await stored(app)
  // The 11th holds only a setup he saw and did not take: an observation, never a trade. His words alone on
  // the 13th and the 20th ("didnt trade today") hold no trade of any kind: counted nowhere, so the 20th
  // counts its one trade from the file.
  await expect(cell(page, '2026-11-11').getByTestId('calendar-day-counts')).toHaveText('1 not taken')
  await expect(cell(page, '2026-11-20').getByTestId('calendar-day-counts')).toHaveText('1 trade')
  await expect(page.getByTestId('calendar-month-facts')).toHaveText(/^\d+ trades · \d+ W \d+ L( \d+ BE)? · \d+% won · 1 not taken$/)
  // The same nets straight from summarize, by the entries' own days.
  const wednesday = entries.filter((entry) => entry.data.day === '2026-11-25')
  await expect(cell(page, '2026-11-25').getByTestId('calendar-day-figure')).toHaveText(drawnMoney(summarize(wednesday, ctx).net))
  await expect(cell(page, '2026-11-25').getByTestId('calendar-day-counts')).toHaveText('1 W 1 L')
  // Thanksgiving: nothing logged, nothing drawn. Sunday evening is on Monday the 23rd. The starred trade's day has its star.
  await expect(cell(page, '2026-11-26')).toHaveClass(/is-quiet/)
  await expect(cell(page, '2026-11-26').locator('.money')).toHaveCount(0)
  await expect(cell(page, '2026-11-23').getByTestId('calendar-day-counts')).toHaveText('2 W 1 L')
  await expect(cell(page, '2026-11-24').getByTestId('calendar-star')).toHaveCount(1)
  await expect(page.getByTestId('calendar-star')).toHaveCount(1)
  // Gain and loss are coloured by the shell's inks; a wash is a token over the sheet.
  expect(await cell(page, '2026-11-02').locator('.money-figure').evaluate((element) => getComputedStyle(element).color)).toBe(await tokenColour(page, '--loss-ink'))
  expect(await cell(page, '2026-11-25').locator('.money-figure').evaluate((element) => getComputedStyle(element).color)).toBe(await tokenColour(page, '--gain-ink'))
  await expect(cell(page, '2026-11-02')).toHaveAttribute('data-wash', 'loss-3')
  expect(await cell(page, '2026-11-02').evaluate((element) => getComputedStyle(element).backgroundImage)).toContain('gradient')
  // No rule marks, no legend, no session-log sign, no pane.
  await expect(page.locator('.plan-dot, .cal-legend, .cal-log, .tape')).toHaveCount(0)

  // The second lens: the funded account alone.
  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitemcheckbox', { name: 'Funded' }).click()
  await check('money', { type: 'kind', kind: 'funded' })
  await expect(cell(page, '2026-11-25').getByTestId('calendar-day-figure')).not.toHaveText(drawnMoney(summarize(wednesday, ctx).net))

  // R: the same places show R, and no dollar figure anywhere.
  await page.getByTestId('lens-accounts').click()
  await page.getByRole('menuitemcheckbox', { name: 'All accounts' }).click()
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await check('r')
  expect(await page.getByTestId('calendar').textContent()).not.toContain('$')
})

test('in R, a day where only some trades have one says how many of them, in ink, and keeps the wash of its money; setting the fee corrects a day that is already here', async () => {
  const { app, page } = await withFileDay()
  const own = cell(page, WEDNESDAY)
  const { entries, ctx } = await stored(app, WEDNESDAY)
  const summary = summarize(entries, ctx)
  // The copier's day: the winners whose stop he trailed have no R, and what the others add up to is under zero on a day that made money.
  expect(summary.net).toBe(101_750)
  expect(summary.rTrades).toBeLessThan(summary.trades)
  expect(summary.r).toBeLessThan(0)
  const share = `${summary.rTrades} of 8 trades have R`
  const wash = await own.getAttribute('data-wash')
  expect(wash).toMatch(/^gain-/)

  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await expect(own.getByTestId('calendar-day-figure')).toHaveText(rText(summary.r))
  await expect(own.getByTestId('calendar-day-figure')).toHaveAttribute('data-tone', 'flat')
  await expect(own.getByTestId('calendar-day-counts')).toContainText(`${summary.rTrades} of 8 have R`)
  await expect(own).toHaveAttribute('data-wash', wash!)
  await expect(page.getByTestId('calendar-month-figure')).toHaveAttribute('data-tone', 'flat')
  await expect(page.getByTestId('calendar-month-facts')).toHaveText(`${share} · 4 W 3 L 1 BE`)
  await own.click()
  const day = dayPage(page)
  await expect(day.getByTestId('day-figure')).toHaveAttribute('data-tone', 'flat')
  await expect(day.getByTestId('day-counts')).toHaveText(`${share} · 4 W 3 L 1 BE`)
  // A trade without an R says its points, in its own colour.
  const bare = entries.map((entry) => cardOf(entry, null, ctx)).filter((card) => card.r === null)
  expect(bare.length).toBe(8 - summary.rTrades)
  for (const card of bare) await expect(day.locator(`[data-testid="day-card"][data-entry-id="${card.id}"]`).getByTestId('day-card-figure')).toHaveText(pts(card.points!))
  await page.keyboard.press('Escape')
  await viewTab(page, 'stats').click()
  await expect(page.getByTestId('stats-start-figure')).toHaveAttribute('data-tone', 'flat')
  await expect(page.getByTestId('stats-start-tally')).toHaveText(new RegExp(`^${share} · 4 W 3 L 1 BE`))
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: '$' }).click()

  // The fee, set after the file came: the calendar follows at once, and the month no longer says "before fees".
  await viewTab(page, 'calendar').click()
  await expect(page.getByTestId('calendar-month-line')).toContainText('+$1,017.50 before fees')
  await page.getByTestId('trades-more').click()
  await page.getByRole('menuitem', { name: 'Journal setup' }).click()
  await page.getByTestId('setup-tab-you').click()
  await page.getByTestId('setup-fee-MES').fill('0.62')
  await page.getByTestId('setup-fee-MES').press('Enter')
  await expect.poll(async () => (await storedConfig(app)).profile.feePerSide).toEqual({ MES: 62 })
  await page.keyboard.press('Escape')
  await expect(page.locator('.sheet')).toHaveCount(0)
  const after = await stored(app, WEDNESDAY)
  const net = summarize(after.entries, after.ctx).net
  expect(net).toBeLessThan(101_750)
  // Nothing was written on the trades for it.
  expect(after.entries.map((entry) => entry.revision)).toEqual(entries.map((entry) => entry.revision))
  await expect(own.getByTestId('calendar-day-figure')).toHaveText(drawnMoney(net))
  await expect(page.getByTestId('calendar-month-figure')).toHaveText(drawnMoney(net))
  await expect(page.getByTestId('calendar-month-line')).not.toContainText('before fees')
})

test('paging with ‹ › and Today; a month with nothing says so; today with nothing says Log today; the plan’s tint only with Track my rules', async () => {
  // Friday (today) has nothing yet.
  const entries = sampleEntries().filter((entry) => entry.day !== FRIDAY)
  const { app, page } = await start(entries, sampleConfig())
  await page.getByTestId('calendar-previous').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('October 2026')
  await expect(cell(page, '2026-10-19').getByTestId('calendar-day-counts')).toHaveText(/^\d W( \d L)?$/)
  await expect(page.getByTestId('calendar-empty')).toHaveCount(0)
  await page.getByTestId('calendar-next').click()
  await page.getByTestId('calendar-next').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('December 2026')
  await expect(page.getByTestId('calendar-empty')).toHaveText('Nothing logged in December.')
  await expect(page.getByTestId('calendar-month-figure')).toHaveCount(0)
  await page.getByTestId('calendar-today').click()
  await expect(page.getByTestId('calendar-month')).toHaveText('November 2026')
  await expect(cell(page, FRIDAY)).toHaveAttribute('tabindex', '0')
  await expect(cell(page, FRIDAY)).toHaveClass(/is-today/)

  // Without "Track my rules" nothing about the plan shows: no tint switch.
  await expect(page.getByRole('radiogroup', { name: 'Tint' })).toHaveCount(0)

  // Today with nothing yet: "Log today" opens today's page, where Import trades is the main action.
  await expect(page.getByTestId('calendar-log-today')).toHaveCount(1)
  await expect(cell(page, FRIDAY).getByTestId('calendar-log-today')).toHaveText('Log today')
  await cell(page, FRIDAY).click()
  await expect(dayPage(page)).toContainText('Friday, November 27')
  await expect(dayPage(page).getByTestId('day-empty')).toHaveText('Nothing on this day yet.')
  await expect(dayPage(page).getByTestId('day-trades')).toHaveCount(0)
  await expect(dayPage(page).getByTestId('day-import')).toHaveClass(/primary-button/)
  // With no words on the day the keyboard starts in the box.
  await expect(box(page)).toBeFocused()
  await page.keyboard.press('Escape')

  // A day with trades keeps Import trades as a quiet button.
  await cell(page, '2026-11-25').click()
  await expect(dayPage(page).getByTestId('day-import')).toHaveClass(/ghost-button/)
  await page.keyboard.press('Escape')
  await expect(dayPage(page)).toHaveCount(0)

  // A platform's file dropped on the calendar starts the import with that file (the import sheet is the import package's).
  await page.getByTestId('calendar').evaluate((element) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['id,account\n1,APEX'], 'orders_history_1.csv', { type: 'text/csv' }))
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  })
  await expect.poll(async () => (await windowState(page)).importing).toEqual({ files: [{ name: 'orders_history_1.csv', text: 'id,account\n1,APEX' }] })
  await quitNow(app)

  // With "Track my rules": the tint switch, stored, and the plan's neutral wash.
  const tracked = await start(sampleEntries(), { ...sampleConfig(), profile: { ...defaultJournalConfig().profile, trackRules: true } })
  await expect(cell(tracked.page, '2026-11-02')).toHaveAttribute('data-wash', 'loss-3')
  await tracked.page.getByRole('radiogroup', { name: 'Tint' }).getByRole('radio', { name: 'Plan' }).click()
  await expect(cell(tracked.page, '2026-11-02')).not.toHaveAttribute('data-wash', /.+/)
  await expect(cell(tracked.page, '2026-11-09')).toHaveAttribute('data-wash', 'plan-3')
  await expect.poll(async () => (await storedConfig(tracked.app)).ui.calendarTint).toBe('plan')

  // Import trades on a day page opens the import, with no file yet.
  await cell(tracked.page, '2026-11-25').click()
  await dayPage(tracked.page).getByTestId('day-import').click()
  expect((await windowState(tracked.page)).importing).toEqual({ files: [] })
})

/** Quit a launched app before the test ends (a test that starts a second one). */
async function quitNow(app: ElectronApplication): Promise<void> {
  const at = live.findIndex((ctx) => ctx.app === app)
  if (at === -1) return
  const [ctx] = live.splice(at, 1)
  await ctx!.quit()
  removeDataDir(ctx!.dataDir)
}

// ---------------------------------------------------------------- the day page

test('a day by click and by Enter: its line, its accounts and every card equal to the entries as stored; cards open their trade; ‹ › step to the days that have anything', async () => {
  const { app, page } = await withSample()
  await cell(page, '2026-11-25').click()
  const day = dayPage(page)
  await expect(day).toBeVisible()
  // The pane beside the grid is gone: a click opens the page at any width.
  await expect(page.getByTestId('calendar-day-pane')).toHaveCount(0)
  // His name, once, quietly above the date.
  await expect(day.locator('.dp-title')).toHaveText('Sam’s dayWednesday, November 25')

  const { entries, ctx, config } = await stored(app)
  const wednesday = ofDay(entries, '2026-11-25', config)
  const summary = summarize(wednesday, ctx)
  await expect(day.getByTestId('day-figure')).toHaveText(drawnMoney(summary.net))
  await expect(day.getByTestId('day-counts')).toHaveText(dayLine(tallyOf(summary)))
  await expect(day.getByTestId('day-counts')).toHaveText('2 trades · 1 W 1 L')
  // The accounts open to each account's own figure, which together are the day's money.
  const accounts = accountsOfDay(wednesday, ctx)
  expect(accounts).toBe(3)
  await expect(day.getByTestId('day-accounts')).toHaveText('on 3 accounts')
  await expect(day.getByTestId('day-account-list')).toHaveCount(0)
  await day.getByTestId('day-accounts').click()
  await expect(day.getByTestId('day-accounts')).toHaveAttribute('aria-expanded', 'true')
  const figures = accountFigures(wednesday, ctx)
  expect(figures.reduce((sum, figure) => sum + (figure.cents ?? 0), 0)).toBe(summary.net)
  await expect(day.getByTestId('day-account-list').locator('li')).toHaveText(figures.map((figure) => `${figure.name}${drawnMoney(figure.cents!)}`))

  // One card per trade, numbered in time order, each with its own numbers.
  expect(await cardFacts(page)).toEqual(expectedCards(entries, '2026-11-25', config, ctx, null))
  const cards = await cardFacts(page)
  expect(cards.map((card) => [card.number, card.time, card.side, card.mark, card.tone])).toEqual([
    [1, '9:50', 'long', 'win', 'gain'],
    [2, '11:30', 'short', 'loss', 'loss']
  ])
  expect(cards[0]!.prices).toBe('6077.25 → 6089.25')
  expect(cards[0]!.points).toBe('+12 pts')
  // His words with the key ideas marked, and the confluences as chips.
  const first = day.getByTestId('day-card').first()
  await expect(first.getByTestId('day-card-words')).toContainText('unicorn long on es')
  await expect(first.getByTestId('day-card-words').locator('.marked-mark').first()).toBeVisible()
  await expect(first.getByTestId('day-card-chip')).toHaveCount(wednesday[0]!.data.confluences.length)
  // Both have words: nothing asks to go through them, and the keyboard is not put in the box.
  await expect(day.getByTestId('day-nudge')).toHaveCount(0)
  await expect(box(page)).not.toBeFocused()

  // The whole card opens the trade; Back returns to the day.
  await first.getByTestId('day-card-open').click()
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()

  // ‹ › and Alt+← / Alt+→: the days before and after that have anything (Thursday the 26th has nothing).
  await day.getByTestId('day-next').click()
  await expect(day).toContainText('Friday, November 27')
  await expect(day.getByTestId('day-next')).toBeDisabled()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(day).toContainText('Wednesday, November 25')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(day).toContainText('Tuesday, November 24')
  // One Back leaves the day pages: stepping replaces the page, it does not stack.
  await page.keyboard.press('Escape')
  await expect(day).toHaveCount(0)
  await expect(cell(page, '2026-11-25')).toBeFocused()

  // By the keyboard: Enter on the cell.
  await page.keyboard.press('Enter')
  await expect(day).toContainText('Wednesday, November 25')
  await page.keyboard.press('Escape')

  // A missed trade says so and carries no result; a run of several trades is one card with what it has.
  await cell(page, '2026-11-11').click()
  expect(await cardFacts(page)).toEqual(expectedCards(entries, '2026-11-11', config, ctx, null))
  await expect(day.getByTestId('day-card-mark')).toHaveText('missed')
  await expect(day.getByTestId('day-card-figure')).toHaveCount(0)
  await expect(day.getByTestId('day-figure')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByTestId('calendar-previous').click()
  await cell(page, '2026-10-29').click()
  expect(await cardFacts(page)).toEqual(expectedCards(entries, '2026-10-29', config, ctx, null))
  const run = entries.find((entry) => entry.data.day === '2026-10-29')!
  await expect(day.getByTestId('day-card-run')).toHaveText('4 trades · 3 W 1 L')
  await expect(day.getByTestId('day-card-figure')).toHaveText(drawnMoney(summarize([run], ctx).net))
  await expect(day.getByTestId('day-figure')).toHaveText(drawnMoney(summarize([run], ctx).net))

  // R: the same cards show R and no dollar figure.
  await page.keyboard.press('Escape')
  await page.getByRole('radiogroup', { name: 'Results in dollars or R' }).getByRole('radio', { name: 'R' }).click()
  await page.getByTestId('calendar-next').click()
  await cell(page, '2026-11-25').click()
  expect(await cardFacts(page)).toEqual(expectedCards(entries, '2026-11-25', config, ctx, null, 'r'))
  await expect(day.getByTestId('day-figure')).toHaveText(rText(summary.r))
  expect(await day.textContent()).not.toContain('$')
})

test('a write-up typed into the box over the file’s day: words stored on the right trades, a trade made from the words, the day’s record, one Undo, Ctrl+Z, and the same text again changes nothing', async () => {
  const { app, page } = await withFileDay()
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  await expect(day).toContainText('Wednesday, November 18')
  const before = await stored(app, WEDNESDAY)
  expect(before.entries).toHaveLength(8)
  // The file's day as imported: +$1,017.50 over the four accounts, before fees.
  await expect(day.getByTestId('day-figure')).toHaveText('+$1,017.50 before fees')
  await expect(day.getByTestId('day-counts')).toHaveText('8 trades · 4 W 3 L 1 BE')
  await expect(day.getByTestId('day-accounts')).toHaveText('on 4 accounts')
  expect(await cardFacts(page)).toEqual(expectedCards(before.entries, WEDNESDAY, before.config, before.ctx, null))
  await expect(day.getByTestId('day-card-from-words')).toHaveCount(0)
  // No trade has words: the keyboard starts in the box, which says what it is for.
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveAttribute('placeholder', 'Tell me about the day. Go trade by trade or put it all down at once: I put each part on its trade.')
  await expect(day.getByTestId('day-answer')).toHaveCount(0)

  const numbers = (data: EntryData): unknown => [data.day, data.entryMin, data.exitMin, data.instrument, data.direction, data.contracts, data.entryPrice, data.exitPrice, data.stopPrice, data.targetPrice, data.outcome, data.r, data.legs, data.imported]
  const placedRight = async (): Promise<void> => {
    await expect(day.getByTestId('day-answer')).toHaveText('Your words are on 8 trades. 1 trade was not in the file and was made from your words. The rest is kept with the day.Undo')
    await expect.poll(async () => (await storedLog(app)).length).toBe(9)
    await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.rawText !== '').length).toBe(9)
    const now = await stored(app, WEDNESDAY)
    // Each imported trade: its own words (its own entry price in them), and not a number changed.
    for (const entry of before.entries) {
      const after = now.entries.find((item) => item.id === entry.id)!
      expect(numbers(after.data), entry.id).toEqual(numbers(entry.data))
      expect(after.data.rawText, entry.id).toContain(((entry.data.entryPrice ?? 0) / 100).toFixed(2))
    }
    expect(now.entries.find((entry) => entry.data.entryPrice === 690_800)!.data.rawText).toContain('moved my stop to entry')
    // The trade the file does not hold, from his words: its numbers his own, on the day's accounts.
    const made = now.entries.find((entry) => !before.entries.some((item) => item.id === entry.id))!
    expect(made.data).toMatchObject({ kind: 'trade', day: WEDNESDAY, direction: 'short', contracts: 5, entryPrice: 689_000, exitPrice: 689_350, entryMin: 8 * 60 + 20, instrument: 'MES' })
    expect(made.data.imported ?? null).toBeNull()
    expect(made.data.rawText).toContain('chased it')
    expect(made.data.legs).toHaveLength(4)
    // Made from his words alone, it is said only. What they come to (3.5 points against him on 5 contracts on 4
    // accounts, −$350) is kept on it for when a file confirms it.
    expect(isSaidOnly(made.data)).toBe(true)
    expect(entryNet(fromFile(made.data), { config: now.config }).cents).toBe(-35_000)
    // The day's own record: the write-up whole, and the words that belong to no trade.
    const records = await storedDays(app)
    expect(records).toHaveLength(1)
    expect(records[0]!.data.day).toBe(WEDNESDAY)
    expect(records[0]!.data.dayNotes?.writeUps.map((writeUp) => writeUp.text)).toEqual([WRITE_UP])
    expect(records[0]!.data.rawText).toBe('slept bad and came in tired.')
    // Shown: nine cards in time order, the made one first and saying so. Made from his words alone, it is said only
    // until a file confirms it: no points, no money, no mark, and the day's money and counts are the file's trades alone.
    await expect(day.getByTestId('day-card')).toHaveCount(9)
    expect(await cardFacts(page)).toEqual(expectedCards(now.entries, WEDNESDAY, now.config, now.ctx, records[0]!))
    const cards = await cardFacts(page)
    expect(cards.map((card) => card.fromWords)).toEqual([true, false, false, false, false, false, false, false, false])
    expect(cards[0]).toMatchObject({ time: '8:20', side: 'short', size: '5 MES', prices: '6890.00 → 6893.50', points: '', figure: '', tone: null })
    await expect(day.getByTestId('day-card').first().getByTestId('day-card-said-only')).toHaveText('Said only')
    await expect(day.getByTestId('day-card-said-only')).toHaveCount(1)
    await expect(day.getByTestId('day-figure')).toHaveText('+$1,017.50 before fees')
    await expect(day.getByTestId('day-counts')).toHaveText('8 trades · 4 W 3 L 1 BE · 1 said only')
    await expect(day.getByTestId('day-nudge')).toHaveCount(0)
    // The box is his again, empty, and asks for more in one line.
    await expect(box(page)).toHaveValue('')
    await expect(box(page)).toBeFocused()
  }
  const takenBack = async (): Promise<void> => {
    await expect.poll(async () => (await storedLog(app)).length).toBe(8)
    await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.rawText !== '').length).toBe(0)
    const now = await storedLog(app)
    for (const entry of before.entries) expect(now.find((item) => item.id === entry.id)!.data, entry.id).toEqual(entry.data)
    // The day's record holds nothing again (it shows nowhere).
    await expect.poll(async () => (await storedDays(app)).every((record) => isEmptyDay(record.data))).toBe(true)
    await expect(day.getByTestId('day-card')).toHaveCount(8)
    await expect(day.getByTestId('day-figure')).toHaveText('+$1,017.50 before fees')
    // His words are in the box again, and the line says so.
    await expect(box(page)).toHaveValue(WRITE_UP)
    await expect(day.getByTestId('day-answer')).toHaveText('Taken back. Your words are in the box again.')
    await expect(day.getByTestId('day-about')).toHaveCount(0)
  }

  // Enter places it.
  await box(page).fill(WRITE_UP)
  await box(page).press('Enter')
  await placedRight()

  // One Undo takes the whole step back.
  await day.getByTestId('day-answer-undo').click()
  await takenBack()
  await expect(box(page)).toBeFocused()

  // Again; Ctrl+Z (in the empty box) takes all of it back as one step.
  await box(page).press('Enter')
  await placedRight()
  await page.keyboard.press('Control+z')
  await takenBack()

  // Again; then the same text typed once more changes nothing and says so.
  await box(page).press('Enter')
  await placedRight()
  const once = await stored(app, WEDNESDAY)
  await box(page).fill(WRITE_UP)
  await box(page).press('Enter')
  await expect(day.getByTestId('day-answer')).toHaveText('Those words are already on this day. Nothing changed.')
  await expect(box(page)).toHaveValue('')
  await page.waitForTimeout(300)
  const twice = await stored(app, WEDNESDAY)
  expect(twice.entries.map((entry) => [entry.id, entry.revision, entry.data.rawText])).toEqual(once.entries.map((entry) => [entry.id, entry.revision, entry.data.rawText]))
  expect((await storedDays(app))[0]!.data.dayNotes?.writeUps).toHaveLength(1)

  // About the day: the day's own words are his to edit; "What you typed" keeps the write-up as typed.
  const about = day.getByTestId('day-about')
  await expect(about.getByTestId('day-about-words')).toHaveValue('slept bad and came in tired.')
  await about.getByTestId('day-about-words').fill('slept bad and came in tired. no screens after ten tonight.')
  await about.getByTestId('day-about-words').blur()
  await expect.poll(async () => (await storedDays(app))[0]!.data.rawText).toBe('slept bad and came in tired. no screens after ten tonight.')
  await expect(about.getByTestId('day-typed-item')).toHaveCount(1)
  // Longer than its line: cut with a sign that there is more.
  await expect(about.locator('.dp-typed-start')).toHaveText(`${WRITE_UP.trim().slice(0, 89).trimEnd()}…`)
  await about.getByTestId('day-typed-item').locator('summary').click()
  await expect(about.getByTestId('day-typed-item').locator('.dp-typed-text')).toHaveText(WRITE_UP)
  expect((await storedDays(app))[0]!.data.dayNotes?.writeUps[0]!.text).toBe(WRITE_UP)
  // Never a trade: the list holds nine, the counts the file's eight (the one made from his words is said only).
  expect(await storedLog(app)).toHaveLength(9)
  await page.keyboard.press('Escape')
  await expect(cell(page, WEDNESDAY).getByTestId('calendar-day-counts')).toHaveText('4 W 3 L 1 BE')
  await expect(cell(page, WEDNESDAY).getByTestId('calendar-day-figure')).toHaveText('+$1,017.50')
  // In a narrow window the counts take a second line: none of them is cut at the cell's edge.
  const wide = page.viewportSize() ?? (await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight })))
  await setWindowSize(app, page, 420, 900)
  const past = (): Promise<number> =>
    cell(page, WEDNESDAY).evaluate((day) => {
      const range = document.createRange()
      range.selectNodeContents(day.querySelector('[data-testid="calendar-day-counts"]')!)
      return Math.round(range.getBoundingClientRect().right - day.getBoundingClientRect().right)
    })
  await expect.poll(past).toBeLessThan(0)
  // And a number is never parted from its letter: each pair lies on one line.
  expect(await cell(page, WEDNESDAY).locator('.mday-pair').evaluateAll((pairs) => pairs.map((pair) => [pair.textContent, pair.getClientRects().length]))).toEqual([['4 W', 1], ['3 L', 1], ['1 BE', 1]])
  await setWindowSize(app, page, wide.width, wide.height)

  // Taken back from the calendar, with the day's page closed (Ctrl+Z twice: the edit of the day's words, then the placing):
  // his words are not lost to the Undo, they wait in the day's box.
  await expect(cell(page, WEDNESDAY)).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedDays(app))[0]!.data.rawText).toBe('slept bad and came in tired.')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  await expect(cell(page, WEDNESDAY).getByTestId('calendar-day-figure')).toHaveText('+$1,017.50')
  await page.keyboard.press('Enter')
  await expect(box(page)).toHaveValue(WRITE_UP)
})

test('a setup he passed on, in the box over the file’s day: a missed card beside the trade it was told with, counted apart in the line, in no figure, and one Undo', async () => {
  const { app, page } = await withFileDay()
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  const before = await storedLog(app)
  const words = 'then 8:35 long 5 at 6902.00 off the fvg, sold 6912.00 at 8:41. froze on the 6931 short, it ran 15 without me'
  await box(page).fill(words)
  await box(page).press('Enter')
  await expect(day.getByTestId('day-answer')).toHaveText('1 trade, 1 you didn’t take.Undo')
  await expect.poll(async () => (await storedLog(app)).length).toBe(9)
  const now = await storedLog(app)
  // The trade has its own words only, and not a number changed.
  const long = now.find((entry) => entry.data.entryPrice === 690_200)!
  expect(long.data.rawText).toBe('then 8:35 long 5 at 6902.00 off the fvg, sold 6912.00 at 8:41.')
  expect(long.data.legs).toEqual(before.find((entry) => entry.id === long.id)!.data.legs)
  // The setup: his side and his level, and nothing he never had.
  const passed = now.find((entry) => !before.some((item) => item.id === entry.id))!
  expect(passed.data).toMatchObject({ kind: 'trade', missed: true, day: WEDNESDAY, direction: 'short', entryPrice: 693_100, exitPrice: null, resultPoints: null, outcome: null, r: null, contracts: null, legs: [], rawText: 'froze on the 6931 short, it ran 15 without me' })
  // On the day: a card that says missed, with no money; the day's money and counts are the file's.
  const card = day.locator(`[data-testid="day-card"][data-entry-id="${passed.id}"]`)
  await expect(card.getByTestId('day-card-mark')).toHaveText('missed')
  await expect(card.getByTestId('day-card-figure')).toHaveCount(0)
  await expect(day.getByTestId('day-figure')).toHaveText('+$1,017.50 before fees')
  await expect(day.getByTestId('day-counts')).toContainText('8 trades · 4 W 3 L 1 BE')
  // One Undo takes the setup and the words back together.
  await day.getByTestId('day-answer-undo').click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.rawText !== '').length).toBe(0)
  await expect(box(page)).toHaveValue(words)
})

test('the placing’s Undo after a card was starred: the placed words go, the star stays, and the words wait in the box', async () => {
  const { app, page } = await withFileDay()
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  await box(page).fill(WRITE_UP)
  await box(page).press('Enter')
  await expect.poll(async () => (await storedLog(app)).length).toBe(9)
  // The 8:35 long (from the file, now with his words) starred on its card, the line still showing.
  const longId = (await storedLog(app)).find((entry) => entry.data.entryPrice === 690_200)!.id
  await day.locator(`[data-testid="day-card"][data-entry-id="${longId}"]`).getByTestId('day-card-star').click()
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === longId)!.data.starredAt).toEqual(expect.any(Number))
  // The line's Undo takes the placed words and the made trade back, not what he did since.
  await day.getByTestId('day-answer-undo').click()
  await expect.poll(async () => (await storedLog(app)).length).toBe(8)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === longId)!.data.rawText).toBe('')
  expect((await storedLog(app)).find((entry) => entry.id === longId)!.data.starredAt).toEqual(expect.any(Number))
  await expect(box(page)).toHaveValue(WRITE_UP)
  // Ctrl+Z (the keyboard off the box) then takes the star back: one step per press.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === longId)!.data.starredAt ?? null).toBeNull()
})

test('a write that fails leaves the words in the box and says so, with nothing half placed; a draft survives leaving the page', async () => {
  const { app, page } = await withFileDay()
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  const before = await storedLog(app)

  // A draft: typed, the page left, the page opened again.
  await box(page).fill('then 8:35 long 5 at 6902.00 off the fvg')
  await page.keyboard.press('Escape')
  await expect(day).toHaveCount(0)
  await cell(page, WEDNESDAY).click()
  await expect(box(page)).toHaveValue('then 8:35 long 5 at 6902.00 off the fvg')
  expect(await storedLog(app)).toEqual(before)

  await failSaves(app, true)
  await box(page).fill(WRITE_UP)
  await box(page).press('Enter')
  await expect(day.getByTestId('day-answer')).toHaveText('That could not be saved. Your words are still in the box.')
  await expect(day.getByTestId('day-answer')).toHaveClass(/is-failed/)
  await expect(day.getByTestId('day-answer-undo')).toHaveCount(0)
  await expect(box(page)).toHaveValue(WRITE_UP)
  // Nothing half placed, in the window or in the store.
  await expect(day.getByTestId('day-card')).toHaveCount(8)
  await expect(day.getByTestId('day-card-words')).toHaveCount(0)
  expect(await storedLog(app)).toEqual(before)
  expect((await storedDays(app)).filter((record) => !isEmptyDay(record.data))).toEqual([])

  // The disk is back: the same Enter places the same words.
  await failSaves(app, false)
  await box(page).press('Enter')
  await expect(day.getByTestId('day-answer')).toContainText('Your words are on 8 trades.')
  await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.rawText !== '').length).toBe(9)
  await expect(box(page)).toHaveValue('')
  // The draft is gone with it.
  await page.keyboard.press('Escape')
  await cell(page, WEDNESDAY).click()
  await expect(box(page)).toHaveValue('')
})

test('the star on a card is stored and shown on the calendar; pictures of the day and the plan are stored on the day’s record and never counted as a trade', async () => {
  const { app, page } = await withFileDay(undefined, [withPlan('bias long above 6900')])
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  const before = await stored(app, WEDNESDAY)
  const second = ofDay(before.entries, WEDNESDAY, before.config)[1]!

  // The star is its own button: it does not open the trade.
  const star = day.getByTestId('day-card').nth(1).getByTestId('day-card-star')
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('entry-page')).toHaveCount(0)
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === second.id)!.data.starredAt ?? null).not.toBeNull()
  expect((await storedLog(app)).filter((entry) => entry.data.starredAt != null).map((entry) => entry.id)).toEqual([second.id])

  // One place for pictures, and it is not the plan's: a chosen one, then one pasted with the keyboard in the plan.
  const morning = day.getByTestId('day-morning')
  await expect(morning.locator('h2')).toHaveText('Plan')
  await expect(day.locator('input[type="file"]')).toHaveCount(1)
  await day.getByTestId('day-chart-file').setInputFiles({ name: 'day.png', mimeType: 'image/png', buffer: makePng(640, 360, [40, 90, 120]) })
  await expect(day.getByTestId('day-chart-picture')).toHaveCount(1)
  await morning.getByTestId('day-plan').click()
  await copyImageToClipboard(app, makePng(640, 360, [120, 90, 40]))
  await page.keyboard.press('Control+v')
  await expect(day.getByTestId('day-chart-picture')).toHaveCount(2)
  await expect.poll(async () => (await storedDays(app))[0]?.data.shots.map((shot) => shot.role)).toEqual(['chart', 'chart'])
  // One can be taken off again.
  await day.getByTestId('day-chart-picture').nth(1).getByTestId('day-chart-remove').click()
  await expect(day.getByTestId('day-chart-picture')).toHaveCount(1)
  await expect.poll(async () => (await storedDays(app))[0]!.data.shots.length).toBe(1)

  // A few lines of plan, saved as the keyboard leaves the field.
  await morning.getByTestId('day-plan').fill('bias long above 6900\ntwo losses and i am done')
  await morning.getByTestId('day-plan').blur()
  await expect.poll(async () => (await storedDays(app))[0]!.data.dayNotes?.morning).toBe('bias long above 6900\ntwo losses and i am done')

  // None of it is a trade: the day's record is kept apart, and every count and figure is as before.
  const record = (await storedDays(app))[0]!
  expect(record.data.kind).toBe('day')
  expect(record.data.day).toBe(WEDNESDAY)
  expect(await storedLog(app)).toHaveLength(8)
  await expect(day.getByTestId('day-counts')).toHaveText('8 trades · 4 W 3 L 1 BE')
  await expect(day.getByTestId('day-figure')).toHaveText('+$1,017.50 before fees')
  await expect(day.getByTestId('day-card')).toHaveCount(8)

  // Back on the calendar the day has its star, and still eight trades.
  await page.keyboard.press('Escape')
  await expect(cell(page, WEDNESDAY).getByTestId('calendar-star')).toHaveCount(1)
  await expect(cell(page, WEDNESDAY).getByTestId('calendar-day-counts')).toHaveText('4 W 3 L 1 BE')
  await expect(cell(page, WEDNESDAY).getByTestId('calendar-day-figure')).toHaveText('+$1,017.50')
  await expect(cell(page, WEDNESDAY)).toHaveAttribute('aria-label', /8 trades, 4 wins, 3 losses, 1 breakeven, \+\$1,017\.50, has a starred trade/)
  // The plan typed with the page left by Esc (no blur) is kept as well.
  await cell(page, WEDNESDAY).click()
  await day.getByTestId('day-plan').fill('bias long above 6900')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await storedDays(app))[0]!.data.dayNotes?.morning).toBe('bias long above 6900')
})

test('an old run with words is split into its trades: the run in the Trash, its words on the day, one Undo and one Ctrl+Z', async () => {
  const words = 'scalped the open on mnq. first one 9:40 shorted 2 at 21640.00 covered at 21630.00. then 9:55 long 2 at 21620.00 sold 21635.00 at 10:05. ended +180 on the eval'
  // Its money counted as a trade from a file's would (a run he only typed is said only: tests/unit/trades/said-typed.test.ts).
  const run = fromFile(blankEntry({ kind: 'run', day: FRIDAY, windowStartMin: 9 * 60 + 30, windowEndMin: 10 * 60 + 15, instrument: 'MNQ', tradeCountMin: 2, tradeCountMax: 2, winners: 2, losers: 0, legs: [legOf('acct-apex-e1', 18_000, { contracts: 2 })], rawText: words }))
  // A run that says too little to be split.
  const vague = blankEntry({ kind: 'run', day: '2026-11-25', instrument: 'ES', legs: [legOf('acct-apex-e1', -8_000)], rawText: 'took 3 trades in the am. first two were losers. third one i flipped long and it paid' })
  const { app, page } = await start([run, vague], sampleConfig())

  await cell(page, '2026-11-25').click()
  const day = dayPage(page)
  await day.getByTestId('day-split').click()
  await expect(day.getByTestId('day-split-answer')).toHaveText('Its words do not tell each trade with its prices, so it stays as it is.')
  expect((await storedLog(app)).map((entry) => entry.data.kind).sort()).toEqual(['run', 'run'])
  expect(await storedTrash(app)).toHaveLength(0)
  await page.keyboard.press('Escape')

  await cell(page, FRIDAY).click()
  await expect(day.getByTestId('day-card')).toHaveCount(1)
  await expect(day.getByTestId('day-card-run')).toHaveText('2 trades · 2 W')
  await expect(day.getByTestId('day-figure')).toHaveText('+$180')
  const [stored0] = (await storedLog(app)).filter((entry) => entry.data.day === FRIDAY)

  const split = async (): Promise<void> => {
    await day.getByTestId('day-split').click()
    await expect(day.getByTestId('day-split-answer')).toHaveText('Split into 2 trades. The old entry is in the Trash.Undo')
    await expect(day.getByTestId('day-card')).toHaveCount(2)
    await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.day === FRIDAY).map((entry) => entry.data.kind)).toEqual(['trade', 'trade'])
    const made = ofDay(await storedLog(app), FRIDAY, await storedConfig(app))
    expect(made[0]!.data).toMatchObject({ direction: 'short', contracts: 2, entryPrice: 2_164_000, exitPrice: 2_163_000, entryMin: 9 * 60 + 40, instrument: 'MNQ' })
    expect(made[1]!.data).toMatchObject({ direction: 'long', contracts: 2, entryPrice: 2_162_000, exitPrice: 2_163_500, entryMin: 9 * 60 + 55, exitMin: 10 * 60 + 5, instrument: 'MNQ' })
    expect(made[0]!.data.rawText).toContain('first one 9:40 shorted 2')
    // The run's account, with no money typed: each trade's money is worked out from its own prices.
    for (const entry of made) expect(entry.data.legs.map((leg) => [leg.accountId, leg.netCents, leg.status])).toEqual([['acct-apex-e1', null, 'taken']])
    // The run is in the Trash; its words are kept whole on the day.
    expect((await storedTrash(app)).map((item) => item.id)).toContain(stored0!.id)
    const record = (await storedDays(app)).find((item) => item.data.day === FRIDAY)!
    expect(record.data.dayNotes?.writeUps.map((writeUp) => writeUp.text)).toEqual([words])
    expect(record.data.rawText).toBe('ended +180 on the eval')
    await expect(day.getByTestId('day-card-from-words')).toHaveCount(2)
    await expect(day.getByTestId('day-split')).toHaveCount(0)
  }
  const whole = async (): Promise<void> => {
    await expect.poll(async () => (await storedLog(app)).filter((entry) => entry.data.day === FRIDAY).map((entry) => entry.data.kind)).toEqual(['run'])
    await expect.poll(async () => (await storedTrash(app)).filter((item) => item.id === stored0!.id)).toEqual([])
    const back = (await storedLog(app)).find((entry) => entry.id === stored0!.id)!
    expect(back.data).toEqual(stored0!.data)
    await expect.poll(async () => (await storedDays(app)).every((record) => isEmptyDay(record.data))).toBe(true)
    await expect(day.getByTestId('day-card')).toHaveCount(1)
    await expect(day.getByTestId('day-figure')).toHaveText('+$180')
    await expect(day.getByTestId('day-split')).toHaveCount(1)
  }

  await split()
  await day.getByTestId('day-split-undo').click()
  await whole()

  // Ctrl+Z, with the keyboard on nothing in particular: one press brings all of it back.
  await split()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await whole()
})

test('the clock line is asked once on the day page: Use the computer’s time switches the journal’s clock, Keep leaves it', async () => {
  const ctx = await launch({ size: { width: 960, height: 900 } })
  live.push(ctx)
  const { app, page } = ctx
  await setNow(app, FRIDAY_MORNING)
  // A journal on a clock that is certainly not this computer's, never compared with it.
  const computer = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const journal = sameClock(computer, 'Asia/Tokyo', FRIDAY_MORNING) ? 'America/New_York' : 'Asia/Tokyo'
  const base = defaultJournalConfig()
  await seedJournal(app, sampleEntries(), { ...sampleConfig(), profile: { ...base.profile, timeZone: journal } })
  await openCalendar(page)
  await page.locator('[data-testid="calendar-day"]:not(.is-out)').first().click()
  const line = dayPage(page).getByTestId('day-clock')
  await expect(line).toContainText(`This journal runs on ${zoneName(journal)} time. Your computer is on ${zoneName(computer)} time.`)
  await expect(line.getByTestId('day-clock-use')).toHaveText(`Use ${zoneName(computer)} time`)

  await line.getByTestId('day-clock-use').click()
  await expect(line).toHaveCount(0)
  await expect.poll(async () => (await storedConfig(app)).profile.timeZone).toBe(computer)
  expect((await storedConfig(app)).profile.clockChecked).toBe(true)

  // One Ctrl+Z puts the clock back, and the question with it; Keep answers it without changing the clock.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(line).toBeVisible()
  await expect.poll(async () => (await storedConfig(app)).profile.timeZone).toBe(journal)
  await line.getByTestId('day-clock-keep').click()
  await expect(line).toHaveCount(0)
  await expect.poll(async () => (await storedConfig(app)).profile.clockChecked).toBe(true)
  expect((await storedConfig(app)).profile.timeZone).toBe(journal)
  // Not asked again, on this day or another.
  await page.keyboard.press('Escape')
  await cell(page, '2026-11-25').click()
  await expect(dayPage(page)).toBeVisible()
  await expect(line).toHaveCount(0)
})

test('"Go through them" opens the trades without words, the first of them first, in time order', async () => {
  const { app, page } = await withFileDay()
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  const config = await storedConfig(app)
  const ids = ofDay(await storedLog(app), WEDNESDAY, config).map((entry) => entry.id)
  await expect(day.getByTestId('day-nudge')).toHaveText('No trade has notes yet' + 'Go through them')
  await day.getByTestId('day-go-through').click()
  await expect(page.getByTestId('walk-page')).toBeVisible()
  expect((await windowState(page)).topPage).toEqual({ kind: 'walk', ids, index: 0 })
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()

  // With words on six of them, the two left are the ones to go through.
  await box(page).fill(WRITE_UP.split('short 6914.25')[0]!.replace('slept bad and came in tired. first one 8:20 shorted 5 at 6890.00 covered at 6893.50 for a loss, chased it. ', ''))
  await box(page).press('Enter')
  await expect(day.getByTestId('day-answer')).toHaveText('Your words are on 6 trades.Undo')
  await expect(day.getByTestId('day-nudge')).toHaveText('2 trades have no notes yet' + 'Go through them')
  await day.getByTestId('day-go-through').click()
  await expect(page.getByTestId('walk-page')).toBeVisible()
  expect((await windowState(page)).topPage).toEqual({ kind: 'walk', ids: ids.slice(6), index: 0 })
})

// ---------------------------------------------------------------- keyboard, widths, themes, idle

test('back from a trade’s page the day returns to that trade’s card: in view and with the keyboard, not at the top with the box', async () => {
  // A short window: the last cards are below the fold.
  const ctx = await withFileDay({ width: 960, height: 620 })
  const { page } = ctx
  await cell(page, WEDNESDAY).click()
  const day = page.getByTestId('day-page')
  await expect(day).toBeVisible()
  // No trade has words, so the page opens with the keyboard in the box.
  await expect(box(page)).toBeFocused()
  const seventh = day.locator('[data-testid="day-card"][data-number="7"]')
  await seventh.getByTestId('day-card-open').click()
  await expect(day).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()
  await expect(seventh.getByTestId('day-card-open')).toBeFocused()
  await expect(seventh).toBeInViewport({ ratio: 1 })
  // Only once: leaving for the calendar and coming again starts at the top as before.
  await page.keyboard.press('Escape')
  await cell(page, WEDNESDAY).click()
  await expect(box(page)).toBeFocused()
})

test('keyboard only: the grid by arrows and PageUp / PageDown, a day by Enter, a write-up placed and taken back, a card opened, and back to the cell', async () => {
  const { app, page } = await withFileDay()
  await viewTab(page, 'calendar').focus()
  await expect(page.getByTestId('calendar')).toBeVisible()
  // The grid is one Tab stop and starts on today.
  for (let step = 0; step < 12 && !(await cell(page, WEDNESDAY).evaluate((element) => element === document.activeElement)); step++) await page.keyboard.press('Tab')
  await expect(cell(page, WEDNESDAY)).toBeFocused()
  expect(await page.getByTestId('calendar-day').evaluateAll((cells) => cells.filter((element) => element.getAttribute('tabindex') === '0').length)).toBe(1)
  await page.keyboard.press('ArrowLeft')
  await expect(cell(page, '2026-11-17')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(cell(page, '2026-11-10')).toBeFocused()
  await page.keyboard.press('End')
  await expect(cell(page, '2026-11-13')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(cell(page, '2026-11-09')).toBeFocused()
  await page.keyboard.press('PageUp')
  await expect(page.getByTestId('calendar-month')).toHaveText('October 2026')
  await page.keyboard.press('PageDown')
  await expect(page.getByTestId('calendar-month')).toHaveText('November 2026')
  // Back on today (the month's start day), then one day on and back.
  await expect(cell(page, WEDNESDAY)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await expect(cell(page, WEDNESDAY)).toBeFocused()

  // Enter opens the day; the keyboard is in the box; typing and Enter places the words.
  await page.keyboard.press('Enter')
  const day = dayPage(page)
  await expect(day).toBeVisible()
  await expect(box(page)).toBeFocused()
  await page.keyboard.type('then 8:35 long 5 at 6902.00 off the fvg')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('sold 6912.00 at the target')
  await expect(box(page)).toHaveValue('then 8:35 long 5 at 6902.00 off the fvg\nsold 6912.00 at the target')
  await page.keyboard.press('Enter')
  await expect(day.getByTestId('day-answer')).toHaveText('Your words are on 1 trade.Undo')
  const first = ofDay(await storedLog(app), WEDNESDAY, await storedConfig(app))[0]!
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === first.id)!.data.rawText).toContain('off the fvg')
  expect((await storedLog(app)).find((entry) => entry.id === first.id)!.data.rawText).toContain('sold 6912.00 at the target')
  // Tab reaches Undo; Enter takes it back and the keyboard is in the box again, with the words.
  await page.keyboard.press('Tab')
  await expect(day.getByTestId('day-answer-undo')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await storedLog(app)).find((entry) => entry.id === first.id)!.data.rawText).toBe('')
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue('then 8:35 long 5 at 6902.00 off the fvg\nsold 6912.00 at the target')
  await page.keyboard.press('Enter')
  await expect(day.getByTestId('day-answer')).toHaveText('Your words are on 1 trade.Undo')

  // Tab on to the first card and its star; Enter opens the trade, Esc returns, Esc again is the calendar with the cell focused.
  const open = day.getByTestId('day-card-open').first()
  for (let step = 0; step < 30 && !(await open.evaluate((element) => element === document.activeElement)); step++) await page.keyboard.press('Tab')
  await expect(open).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(day.getByTestId('day-card-star').first()).toBeFocused()
  await page.keyboard.press('Space')
  await expect(day.getByTestId('day-card-star').first()).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('entry-page')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day).toHaveCount(0)
  await expect(cell(page, WEDNESDAY)).toBeFocused()
})

test('1400, 680 and 420 px: nothing scrolls sideways on the calendar or the day page; three themes; nothing left running', async () => {
  const { app, page } = await withFileDay({ width: 1400, height: 900 }, [withPlan('bias long above 6900')])
  // A full day: words placed, a picture, a plan, the accounts open.
  await cell(page, WEDNESDAY).click()
  const day = dayPage(page)
  await box(page).fill(WRITE_UP)
  await box(page).press('Enter')
  await expect(day.getByTestId('day-card')).toHaveCount(9)
  await day.getByTestId('day-chart-file').setInputFiles({ name: 'day.png', mimeType: 'image/png', buffer: makePng(1280, 420, [40, 90, 120]) })
  await expect(day.getByTestId('day-chart-picture')).toHaveCount(1)
  await day.getByTestId('day-plan').fill('bias long above 6900, only the 8:30 to 10 window, two losses and i am done for the day and that is that')
  await day.getByTestId('day-plan').blur()
  await page.keyboard.press('Escape')

  for (const width of [1400, 680, 420]) {
    await setWindowSize(app, page, width, 900)
    await expect(page.getByTestId('calendar')).toBeVisible()
    expect(await noSidewaysScroll(page), `calendar at ${width}`).toEqual([])
    // The day's money is never cut: the figure fits its cell.
    const fits = await cell(page, WEDNESDAY).evaluate((element) => {
      const figure = element.querySelector('.money-figure')!.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      return figure.left >= box.left && figure.right <= box.right + 0.5
    })
    expect(fits, `the cell's figure at ${width}`).toBe(true)
    // The week's money is never cut either, and its column has room for "+$9,999".
    const week = await page.getByTestId('calendar-week').evaluateAll((weeks) =>
      weeks
        .filter((element) => element.querySelector('.money-figure'))
        .map((element) => {
          const box = element.getBoundingClientRect()
          const figure = element.querySelector('.money-figure')!
          const shown = figure.getBoundingClientRect()
          const probe = figure.cloneNode(false) as HTMLElement
          probe.removeAttribute('data-whole')
          probe.textContent = '+$9,999'
          probe.style.position = 'absolute'
          figure.parentElement!.append(probe)
          const room = probe.getBoundingClientRect().width
          probe.remove()
          const style = getComputedStyle(element)
          return { inside: shown.left >= box.left - 0.5 && shown.right <= box.right + 0.5, roomy: room <= box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 0.5 }
        })
    )
    expect(week.length, `weeks with money at ${width}`).toBeGreaterThan(0)
    expect(week, `the week's money at ${width}`).toEqual(week.map(() => ({ inside: true, roomy: true })))
    // A narrow cell shows whole dollars, rounded, never cut; the exact figure stays in its name and title.
    const exact = (await cell(page, WEDNESDAY).getByTestId('calendar-day-figure').textContent()) ?? ''
    expect(exact).toMatch(/\.\d\d$/)
    const shownFigure = await cell(page, WEDNESDAY).evaluate((element) => {
      const figure = element.querySelector('.money-figure')!
      const exactPart = figure.querySelector('.money-exact')
      const narrow = exactPart !== null && getComputedStyle(exactPart).display === 'none'
      return { narrow, text: narrow ? getComputedStyle(figure, '::after').content.replace(/^"|"$/g, '') : (figure as HTMLElement).innerText }
    })
    // Every day and every week of the month is written to the cent, or none is: a week reads as the days beside it.
    const rounded = await page.getByTestId('calendar').locator('.money-figure[data-whole] .money-exact').evaluateAll((parts) => parts.map((part) => getComputedStyle(part).display === 'none'))
    expect(new Set(rounded).size, `days and weeks at ${width}`).toBe(1)
    const whole = wholeMoney(Math.round(Number(exact.replace(/[^\d.]/g, '')) * 100) * (exact.startsWith('−') ? -1 : 1))
    expect(shownFigure, `the cell's figure at ${width}`).toEqual({ narrow: width < 1400, text: width < 1400 ? whole : exact })
    await expect(cell(page, WEDNESDAY)).toHaveAttribute('aria-label', new RegExp(exact.replace(/[$+.]/g, '\\$&')))
    await expect(cell(page, WEDNESDAY)).toHaveAttribute('title', new RegExp(exact.replace(/[$+.]/g, '\\$&')))
    await cell(page, WEDNESDAY).click()
    await expect(day).toBeVisible()
    await day.getByTestId('day-accounts').click()
    await expect(day.getByTestId('day-account-list')).toBeVisible()
    expect(await noSidewaysScroll(page), `day page at ${width}`).toEqual([])
    // Every card's money stays inside its card, at the right.
    const inside = await day.getByTestId('day-card').evaluateAll((cards) =>
      cards.every((card) => {
        const box = card.getBoundingClientRect()
        const figure = card.querySelector('[data-testid="day-card-figure"]')?.getBoundingClientRect()
        return !figure || (figure.left >= box.left && figure.right <= box.right)
      })
    )
    expect(inside, `cards at ${width}`).toBe(true)
    // The column reads even: wide, a card's facts are one line; narrower, every card puts its prices and points on a second line together.
    const lines = await day.getByTestId('day-card').evaluateAll((cards) =>
      cards
        .filter((card) => card.querySelector('[data-testid="day-card-prices"]') && card.querySelector('[data-testid="day-card-points"]'))
        .map((card) => {
          const top = (id: string): number => Math.round(card.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top)
          return { second: top('day-card-prices') > top('day-card-time'), together: top('day-card-points') === top('day-card-prices') }
        })
    )
    expect(lines.length, `cards with prices at ${width}`).toBeGreaterThan(1)
    expect(lines, `card lines at ${width}`).toEqual(lines.map(() => ({ second: width < 1400, together: true })))
    await page.keyboard.press('Escape')
    await expect(day).toHaveCount(0)
  }

  await setWindowSize(app, page, 960, 800)
  for (const theme of ['Charcoal', 'Midnight', 'Paper'] as const) {
    await setTheme(page, theme)
    await expect(page.getByTestId('calendar')).toBeVisible()
    // The wash is a token over the sheet, the money wears the gain ink, the month's figure is the largest thing.
    const [wash, colour] = await cell(page, WEDNESDAY).evaluate((element) => [getComputedStyle(element).backgroundImage, getComputedStyle(element.querySelector('.money-figure')!).color])
    expect(wash).toContain('gradient')
    expect(colour).toBe(await tokenColour(page, '--gain-ink'))
    const sizes = await page.getByTestId('calendar').evaluate((element) => [...element.querySelectorAll('.money-figure')].map((figure) => parseFloat(getComputedStyle(figure).fontSize)))
    expect(Math.max(...sizes)).toBe(parseFloat(await page.getByTestId('calendar-month-figure').locator('.money-figure').evaluate((element) => getComputedStyle(element).fontSize)))
    // A day with nothing logged is the quietest cell: never brighter than the sheet in the dark themes, recessed below it in Paper.
    // (A mixed colour is reported as color(srgb r g b) from 0 to 1, a token as rgb() from 0 to 255.)
    const light = (colourText: string): number => (colourText.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((sum, value) => sum + Number(value), 0) * (colourText.startsWith('color(') ? 255 : 1)
    const quiet = light(await cell(page, '2026-11-17').evaluate((element) => getComputedStyle(element).backgroundColor))
    expect(quiet, `an empty day in ${theme}`).toBeLessThan(light(await tokenColour(page, '--sheet')))
    await cell(page, WEDNESDAY).click()
    await expect(day.getByTestId('day-card')).toHaveCount(9)
    // The card's edge and its money say the same thing in the theme's own colours.
    const loss = day.locator('[data-testid="day-card"][data-tone="loss"]').first()
    expect(await loss.locator('.money-figure').evaluate((element) => getComputedStyle(element).color)).toBe(await tokenColour(page, '--loss-ink'))
    expect(await loss.evaluate((element) => getComputedStyle(element).boxShadow)).toContain('inset')
    expect(await noSidewaysScroll(page), `day page in ${theme}`).toEqual([])
    await page.keyboard.press('Escape')
    await expect(day).toHaveCount(0)
  }

  // Nothing left running, on the calendar or on a day (the keyboard in the box or not).
  await page.waitForTimeout(700)
  // After the start the word list is read in, a little at a time while nothing else is going on: a slow machine is still at it here.
  await expect.poll(async () => (await idleFor(page, 700)).setTimeout, { timeout: 30_000 }).toBe(0)
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
  await cell(page, WEDNESDAY).click()
  await expect(day).toBeVisible()
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
  await box(page).click()
  await page.keyboard.type('a thought')
  await page.waitForTimeout(700)
  expect(await idleFor(page)).toEqual({ setInterval: 0, setTimeout: 0, requestAnimationFrame: 0, animations: 0 })
})
