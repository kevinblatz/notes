/**
 * One journal, one set of figures. Weeks of made-up days (generated-days.ts) are dropped on the app
 * the way he does it, some of the trades are then touched the way he touches them (a result said,
 * a stop typed, an account that missed it, a few logged as one), and every place that says how
 * many trades there were, how they went and what they made is asked: the import sheet, the trade
 * card, the list's row, the day, the calendar's cells, the weeks, the month, the headings of the
 * list and Stats. They must agree in both calendars (the days are on evaluations and on funded
 * accounts, so most trades stand in both, each calendar with its own part), on every choice of
 * accounts, under every filter and in both units:
 *
 *   wins + losses + breakevens are never more than the trades
 *   the parts add up to the whole, to the cent
 *   no W stands beside money lost and no L beside money made
 *   a total in R never says the opposite of the money in the money's own colours
 */
import { describe, expect, it } from 'vitest'
import { entriesIn, inBoth, legBook } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { filterEntries, groupContext, groupEntries, queryContext, summarize, type QueryContext, type Summary } from '@shared/trades/query'
import { computeOverview, cutBreakdown, dailySeries, equitySeries } from '@shared/trades/stats'
import type { AccountKind, DayKey, Entry, EntryData, Filter, JournalConfig, Scope } from '@shared/trades/types'
import { entriesByCell, dayOf, monthOf, monthSummary } from '../../../src/renderer/src/trades/calendar/month'
import { cardOf } from '../../../src/renderer/src/trades/day/model'
import { rToneOf, shortTally, tallyOf, tradesShort } from '../../../src/renderer/src/trades/format'
import { idBook, readFiles, reviewOf, startingChoices, stepsOf } from '../../../src/renderer/src/trades/import/flow'
import { rowFacts } from '../../../src/renderer/src/trades/log/facts'
import { blankData } from './harness'
import { csvOf, exported, makeDay, random } from './generated-days'

const ZONE = 'America/Chicago'
const TODAY = '2026-11-28'
const NOW = Date.UTC(2026, 10, 28, 18, 0, 0)
/** Trading days in three weeks and two months. */
const DAYS: DayKey[] = ['2026-10-29', '2026-10-30', '2026-11-02', '2026-11-03', '2026-11-18', '2026-11-20']

let next = 0
const newId = (): string => `made-${String(++next).padStart(8, '0')}`

interface Made {
  config: JournalConfig
  entries: Entry[]
}

/** A journal of made-up days, imported file by file, on accounts of both kinds. */
function journalOf(seed: number): Made {
  const pick = random(seed)
  const kinds: AccountKind[] = ['evaluation', 'evaluation', 'funded', 'funded']
  const base = defaultJournalConfig(ZONE, NOW)
  let config: JournalConfig = {
    ...base,
    profile: {
      ...base.profile,
      feePerSide: pick() < 0.5 ? { MES: [62, 137, 210][Math.floor(pick() * 3)]!, ...(pick() < 0.5 ? { MNQ: 62 } : {}) } : {},
      usualStop: pick() < 0.4 ? { sp: 500, nq: null } : base.profile.usualStop,
      breakevenBandR100: pick() < 0.5 ? 10 : 25
    },
    accounts: ['01', '02', '03', '04'].map((n, index) => ({ id: `acct-${n}`, name: `Account ${index + 1}`, firm: index % 2 ? 'Firm B' : 'Firm A', kind: kinds[index]!, sizeCents: null, color: 'blue' as const, archived: false, platformIds: [`APEX-000000-${n}`] })),
    groups: [{ id: 'group-1', name: 'All', members: ['01', '02', '03', '04'].map((n) => ({ accountId: `acct-${n}`, contracts: null })) }]
  }
  const entries: Entry[] = []
  const keep = (data: EntryData): void => void entries.push({ id: newId(), createdAt: NOW + entries.length, updatedAt: NOW, revision: 1, deletedAt: null, data })
  DAYS.forEach((day, index) => {
    const made = makeDay({ seed: seed * 100 + index, accounts: 1 + Math.floor(pick() * 4), style: pick() < 0.3 ? 'bracket' : 'mixed', trades: 4, symbols: pick() < 0.3 ? ['MESZ6', 'MNQZ6'] : ['MESZ6'], from: Date.parse(`${day}T14:30:00Z`) })
    const read = readFiles([{ name: `${day}.csv`, text: csvOf(exported(made.orders)) }], ZONE)
    const sheet = reviewOf(read.files, { config, entries: [] }, startingChoices(), { now: NOW, newId, ids: idBook(newId), today: TODAY })
    const steps = stepsOf(sheet, [], TODAY)
    config = steps.config(config)
    // The sheet and the day it makes say the same, in each calendar.
    const own = steps.create.map((data): Entry => ({ id: newId(), createdAt: NOW, updatedAt: NOW, revision: 1, deletedAt: null, data }))
    for (const made of sheet.also ? [sheet, sheet.also] : [sheet]) {
      const stored = summarize(entriesIn(own, made.of), queryContext(config, own, TODAY))
      expect(made.tally, `journal ${seed}, ${day}: the sheet, ${made.of}`).toEqual({ trades: stored.trades, wins: stored.wins, losses: stored.losses, flats: stored.breakevens })
      expect(made.sum ?? 0, `journal ${seed}, ${day}: the sheet, ${made.of}`).toBe(stored.net)
    }
    for (const data of steps.create) keep(touched(data, pick))
  })
  // What counts nowhere, and a few trades logged as one.
  keep(blankData({ day: DAYS[4], missed: true, direction: 'long', instrument: 'MES' }))
  keep(blankData({ day: DAYS[4], rawText: 'long mes 6915, out 6920', direction: 'long', instrument: 'MES', entryPrice: 691_500, exitPrice: 692_000, legs: [{ id: 'x', accountId: 'acct-01', unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null }] }))
  keep(blankData({ day: DAYS[5], rawText: 'slept badly' }))
  const file = entries.find((entry) => entry.data.imported)!.data
  keep({ ...file, kind: 'run', day: DAYS[5]!, winners: 1, losers: 2, breakevens: null, tradeCountMin: null, tradeCountMax: null, entryPrice: null, exitPrice: null, stopPrice: null, r: null, outcome: null, direction: null })
  return { config, entries }
}

/** What he does to some of the trades after a file brought them. */
function touched(data: EntryData, pick: () => number): EntryData {
  const roll = pick()
  const out: EntryData = { ...data, setup: pick() < 0.5 ? 'silver-bullet' : 'judas' }
  if (roll < 0.08) return { ...out, outcome: 'win' }
  if (roll < 0.16) return { ...out, outcome: 'loss', origins: { ...out.origins, outcome: { from: 'words', key: 'outcome:loss' } } }
  if (roll < 0.24) return { ...out, r: 200, origins: { ...out.origins, r: { from: 'words', key: 'r:200' } } }
  if (roll < 0.32) return { ...out, stopPrice: null, stopDistance: 300, origins: { ...out.origins, stopDistance: undefined } }
  if (roll < 0.4) return { ...out, legs: out.legs.map((leg, index) => (index === 0 && out.legs.length > 1 ? { ...leg, status: 'copier-missed' as const } : leg)) }
  if (roll < 0.48) return { ...out, legs: out.legs.map((leg) => ({ ...leg, netCents: leg.netCents === null ? null : leg.netCents - 400, feesCents: 400, feesFrom: undefined })) }
  // The copies lost what the leader made.
  if (roll < 0.56) return { ...out, legs: out.legs.map((leg, index) => (index === 0 ? leg : { ...leg, netCents: -25_000 })) }
  return out
}

const SCOPES: Scope[] = [
  { type: 'all' },
  { type: 'kind', kind: 'evaluation' },
  { type: 'kind', kind: 'funded' },
  { type: 'firm', firm: 'Firm B' },
  { type: 'group', groupId: 'group-1' },
  { type: 'accounts', accountIds: ['acct-02'] },
  { type: 'accounts', accountIds: ['acct-01', 'acct-03'] }
]
const FILTERS: Filter[][] = [
  [],
  [{ dim: 'outcome', values: ['win'], not: false }],
  [{ dim: 'outcome', values: ['loss'], not: true }],
  [{ dim: 'mark', values: ['down'], not: false }],
  [{ dim: 'direction', values: ['long'], not: false }],
  [{ dim: 'setup', values: ['judas'], not: false }],
  [{ dim: 'day', values: ['2026-11-18'], not: false }],
  [{ dim: 'kind', values: ['missed', 'said', 'note'], not: true }],
  [{ dim: 'kind', values: ['run'], not: true }, { dim: 'direction', values: ['short'], not: false }]
]

interface Figures {
  trades: number
  wins: number
  losses: number
  breakevens: number
  net: number
}
const ZERO: Figures = { trades: 0, wins: 0, losses: 0, breakevens: 0, net: 0 }
const of = (item: Figures): Figures => ({ trades: item.trades, wins: item.wins, losses: item.losses, breakevens: item.breakevens, net: item.net })
const add = (items: readonly Figures[]): Figures =>
  items.reduce((sum, item) => ({ trades: sum.trades + item.trades, wins: sum.wins + item.wins, losses: sum.losses + item.losses, breakevens: sum.breakevens + item.breakevens, net: sum.net + item.net }), ZERO)

/** What the list, the calendar and Stats say of these trades, each asked its own way. */
function agree(list: readonly Entry[], ctx: QueryContext, said: string): Summary {
  const whole = summarize(list, ctx)
  const figures = of(whole)
  expect(whole.wins + whole.losses + whole.breakevens, `${said}: more results than trades`).toBeLessThanOrEqual(whole.trades)
  const line = tallyOf(whole)
  expect([line.trades, line.wins, line.losses, line.flats], said).toEqual([whole.trades, whole.wins, whole.losses, whole.breakevens])

  // Row by row and card by card: the same money, the same result, and never one against the other.
  const rows = list.map((entry): Figures => {
    const facts = rowFacts(entry, ctx)
    const card = cardOf(entry, null, ctx)
    const name = `${said}: ${entry.id}`
    expect(card.cents, name).toBe(facts.net.known ? facts.net.cents : null)
    expect(card.outcome, name).toBe(facts.outcome)
    expect(card.r, name).toBe(facts.r)
    const counts = !!entry.data.imported && !entry.data.missed
    if (!counts) {
      expect([facts.net.known, facts.r, card.cents], name).toEqual([false, null, null])
      return ZERO
    }
    if (entry.data.kind === 'run') return { trades: 3, wins: 1, losses: 2, breakevens: 0, net: facts.net.cents }
    if (facts.outcome === 'win') expect(facts.net.known ? facts.net.cents : 1, `${name}: a W beside money lost`).toBeGreaterThan(0)
    if (facts.outcome === 'loss') expect(facts.net.known ? facts.net.cents : -1, `${name}: an L beside money made`).toBeLessThan(0)
    if (facts.outcome === 'win' && facts.r !== null) expect(facts.r, `${name}: a W beside a losing R`).toBeGreaterThanOrEqual(0)
    if (facts.outcome === 'loss' && facts.r !== null) expect(facts.r, `${name}: an L beside a winning R`).toBeLessThanOrEqual(0)
    return { trades: 1, wins: facts.outcome === 'win' ? 1 : 0, losses: facts.outcome === 'loss' ? 1 : 0, breakevens: facts.outcome === 'breakeven' ? 1 : 0, net: facts.net.cents }
  })
  expect(add(rows), `${said}: the rows`).toEqual(figures)

  // The calendar: its cells, its weeks, and each month's own line.
  const byCell = entriesByCell(list, ZONE)
  const cells = [...byCell].map(([day, own]) => dayOf(day, own, ctx).summary)
  expect(add(cells), `${said}: the cells`).toEqual(figures)
  const months = ['2026-10', '2026-11'].map((month) => monthOf(month, byCell, ctx))
  expect(add(months.map((month) => monthSummary(month, ctx))), `${said}: the months`).toEqual(figures)
  for (const month of months) for (const week of month.weeks) expect(of(week.summary), `${said}: week ${week.week}`).toEqual(add(week.days.map((day) => day.summary)))
  // In R nothing wears the money's colours that says the other thing, or that is only a part.
  for (const summary of [...cells, whole]) {
    const tone = rToneOf(summary)
    if (summary.rTrades < summary.trades) expect(tone, `${said}: a part in the colour of a result`).toBe('flat')
    if (summary.netEntries > 0 && summary.net !== 0) expect(tone, `${said}: ${summary.r} against ${summary.net}`).not.toBe(summary.net > 0 ? 'loss' : 'gain')
    // The few words of a cell never say more results than trades.
    const words = `${tradesShort(summary)} ${shortTally(tallyOf(summary))}`
    expect(words, said).not.toMatch(/\b0 (W|L|BE)\b/)
  }

  // The list's headings: by day they add up; by account each says that account's money alone.
  expect(add(groupEntries(list, 'day', ctx).groups.map((group) => group.summary)), `${said}: the day headings`).toEqual(figures)
  const byAccount = groupEntries(list, 'account', ctx)
  expect(byAccount.groups.reduce((sum, group) => sum + summarize(group.entries, groupContext(group, ctx)).net, 0), `${said}: the accounts`).toBe(whole.net)

  // Stats.
  const overview = computeOverview(list, ctx)
  expect(of({ ...overview, net: overview.net.value ?? 0 }), `${said}: Stats`).toEqual(figures)
  expect(overview.winRate.n, said).toBe(whole.wins + whole.losses)
  expect(overview.averageTrade.n, said).toBeLessThanOrEqual(whole.trades)
  if (whole.netEntries > 0) expect(Math.abs(overview.averageTrade.value! * overview.averageTrade.n - whole.net), `${said}: the average`).toBeLessThanOrEqual(overview.averageTrade.n)
  const days = dailySeries(list, ctx)
  expect([days.reduce((sum, day) => sum + day.trades, 0), days.reduce((sum, day) => sum + day.net, 0)], `${said}: the day bars`).toEqual([whole.trades, whole.net])
  const line2 = equitySeries(list, ctx)
  expect(line2.points.at(-1)?.value ?? 0, `${said}: the line`).toBe(whole.net)
  expect(Math.min(0, ...line2.points.map((point) => point.under)), `${said}: the fall under the line`).toBe(overview.drawdown.value ?? 0)
  const sides = cutBreakdown(list, 'direction', ctx).rows.map((row): Figures => ({ ...row, net: row.net.value ?? 0 }))
  expect(add(sides), `${said}: the breakdown`).toEqual(figures)
  return whole
}

describe('every place says the same of the same trades', () => {
  it('both calendars, every choice of accounts, every filter', () => {
    const seen = { trades: 0, runs: 0, partOfR: 0, flats: 0, both: 0 }
    for (let seed = 1; seed <= 24; seed++) {
      const { config, entries } = journalOf(seed)
      seen.both += entries.filter((entry) => inBoth(entry.data)).length
      for (const book of [null, 'eval', 'funded'] as const) {
        const own = book === null ? entries : entriesIn(entries, book)
        for (const scope of SCOPES) {
          for (const filters of FILTERS) {
            const ctx = queryContext(config, own, TODAY, scope)
            const list = filterEntries(own, { ...config.ui.lens, scope, filters, period: { type: 'all' } }, ctx)
            const whole = agree(list, ctx, `journal ${seed}, ${book ?? 'both'}, ${JSON.stringify(scope)}, ${JSON.stringify(filters)}`)
            seen.trades += whole.trades
            seen.flats += whole.breakevens
            if (whole.rTrades > 0 && whole.rTrades < whole.trades) seen.partOfR++
            if (list.some((entry) => entry.data.kind === 'run')) seen.runs++
          }
        }
      }
    }
    // The journals held what the rules are about.
    expect(seen.trades).toBeGreaterThan(5000)
    expect(seen.runs).toBeGreaterThan(100)
    expect(seen.partOfR).toBeGreaterThan(100)
    expect(seen.flats).toBeGreaterThan(100)
    expect(seen.both).toBeGreaterThan(100)
  }, 60_000)

  it('the two calendars are the whole journal between them: every account’s part in one of them, and a trade in both counted once', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const { config, entries } = journalOf(seed)
      const ctx = queryContext(config, entries, TODAY)
      const [ofEval, ofFunded] = (['eval', 'funded'] as const).map((book) => entriesIn(entries, book))
      const [inEval, inFunded, all] = [ofEval!, ofFunded!, entries].map((list) => summarize(list, ctx))
      expect(inEval!.net + inFunded!.net, `journal ${seed}`).toBe(all!.net)
      const twice = summarize(entries.filter((entry) => inBoth(entry.data)), ctx).trades
      expect(inEval!.trades + inFunded!.trades - twice, `journal ${seed}`).toBe(all!.trades)
      // No calendar counts a dollar of an account of the other.
      for (const [list, kind] of [[ofEval!, 'evaluation'], [ofFunded!, 'funded']] as const) {
        const kinds = new Set(list.filter((entry) => entry.data.imported).flatMap((entry) => entry.data.legs.filter((leg) => leg.status === 'taken' || inBoth(entry.data)).map((leg) => config.accounts.find((account) => account.id === leg.accountId)?.kind)))
        expect([...kinds].filter((other) => other !== kind), `journal ${seed}, ${kind}`).toEqual([])
      }
      for (const entry of entries) for (const leg of entry.data.legs) if (entry.data.imported) expect(legBook(leg, entry.data) === 'funded', `journal ${seed}`).toBe(config.accounts.find((account) => account.id === leg.accountId)?.kind === 'funded')
    }
  }, 60_000)

  it('the fee is taken off when the money is read: set, changed or cleared, every day follows at once', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const { config, entries } = journalOf(seed)
      const withFee = (cents: number | null): Summary => {
        const now = { ...config, profile: { ...config.profile, feePerSide: cents === null ? {} : { MES: cents, MNQ: cents } } }
        return summarize(entries, queryContext(now, entries, TODAY))
      }
      const before = withFee(null)
      // Contracts bought and sold, over the accounts whose fees he did not type himself.
      const sides = before.net - withFee(1).net
      expect(sides, `journal ${seed}`).toBeGreaterThan(0)
      for (const fee of [62, 137]) expect(withFee(fee).net, `journal ${seed}, ${fee} a side`).toBe(before.net - fee * sides)
      expect(withFee(null).net, `journal ${seed}, cleared`).toBe(before.net)
      expect([before.beforeFees, withFee(62).beforeFees], `journal ${seed}`).toEqual([true, false])
    }
  }, 60_000)
})
