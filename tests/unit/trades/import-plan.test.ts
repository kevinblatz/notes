import { describe, expect, it } from 'vitest'
import { calendarsOf, entriesIn, legBook, seenIn } from '@shared/trades/book'
import { tradesOf } from '@shared/trades/import/build'
import { accountIdOf, entryFromTrades, mergeTrades, momentsOf, toHundredths } from '@shared/trades/import/entry'
import { kindInName, planImport } from '@shared/trades/import/plan'
import type { FileFill, FileOrder, FileTrade, ImportPlan, ParsedFile, PlanOptions } from '@shared/trades/import/types'
import { entryNet, legNet, outcomeOf, realizedR } from '@shared/trades/math'
import { compareWhen } from '@shared/trades/query'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, EntryData, JournalConfig, Leg } from '@shared/trades/types'
import { journal as baseJournal } from './fixtures'
import { PLAIN, blankData, leg } from './harness'
import { within } from '../pace'

const NY = 'America/New_York'
const A1 = 'APEX-000000-01'
const A2 = 'APEX-000000-02'
const A3 = 'APEX-000000-03'
/** Tuesday 1 December 2026, 09:30:00 in New York. */
const T0 = Date.UTC(2026, 11, 1, 14, 30, 0)
const DAY = '2026-12-01'
const NOW = Date.UTC(2026, 11, 1, 22, 0, 0)
const at = (minutes: number, seconds = 0): number => T0 + minutes * 60_000 + seconds * 1000
const p = (price: number): number => Math.round(price * 10_000)

let nextFill = 0
function fill(t: number, side: 'buy' | 'sell', qty: number, price: number, more: Partial<FileFill> = {}): FileFill {
  return { t, account: A1, contract: 'MESZ6', side, qty, price: p(price), fillId: String(++nextFill), orderId: null, feeCents: null, ...more }
}
function file(fills: FileFill[], orders: FileOrder[] = [], kind: ParsedFile['kind'] = 'fills', warnings: string[] = []): ParsedFile {
  return { kind, name: `${kind}.csv`, accounts: [...new Set(fills.map((f) => f.account))], fills, orders, pairs: [], rows: fills.length, skipped: 0, warnings, zoned: false, completeFrom: null }
}
function options(): PlanOptions {
  let n = 0
  return { now: NOW, newId: () => `leg-new-${++n}` }
}

/** Eval 1 is APEX-…-01, Eval 2 is -02, PA 1 is -03. The copy group holds Eval 1 (2 contracts) and PA 1. */
function config(patch: (config: JournalConfig) => void = () => {}): JournalConfig {
  const made = baseJournal()
  made.accounts[0]!.platformIds = [A1]
  made.accounts[1]!.platformIds = [A2]
  made.accounts[2]!.platformIds = [A3]
  patch(made)
  return made
}

let nextEntry = 0
function entry(data: Partial<EntryData>, id = `entry-${String(++nextEntry).padStart(4, '0')}`): Entry {
  return { id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: blankData({ day: DAY, loggedAt: NOW, ...data }) }
}

/** What the window does with a plan: new entries are stored, changed ones replaced. */
function applied(entries: readonly Entry[], plan: ImportPlan): Entry[] {
  const next = [...entries]
  for (const item of plan.entries) {
    if (item.entryId === null) next.push(entry(item.data))
    else {
      const index = next.findIndex((e) => e.id === item.entryId)
      next[index] = { ...next[index]!, data: item.data }
    }
  }
  return next
}

/** A day of three round trips on one account: +$140.00, −$46.25, +$25.00. */
function day(account = A1, shift = 0): FileFill[] {
  const on = { account }
  return [
    fill(at(8, 7 + shift), 'buy', 1, 7380, on),
    fill(at(27, 12 + shift), 'sell', 1, 7408, on),
    fill(at(40, shift), 'sell', 1, 7412, on),
    fill(at(44, shift), 'buy', 1, 7421.25, on),
    fill(at(70, shift), 'buy', 2, 7400, on),
    fill(at(75, shift), 'sell', 2, 7402.5, on)
  ]
}

describe('a new entry from a file’s trade', () => {
  const [trade] = tradesOf([fill(at(8, 7), 'buy', 2, 7380, { feeCents: 124 }), fill(at(27, 12), 'sell', 2, 7388.5, { feeCents: 124 })])

  it('holds the file’s numbers, with no origin on any of them', () => {
    const data = entryFromTrades([trade!], config(), options())
    expect(data).toMatchObject({
      draft: false,
      kind: 'trade',
      missed: false,
      day: DAY,
      loggedAt: NOW,
      entryMin: 9 * 60 + 38,
      exitMin: 9 * 60 + 57,
      instrument: 'MES',
      direction: 'long',
      entryPrice: 738000,
      exitPrice: 738850,
      contracts: 2,
      stopPrice: null,
      targetPrice: null,
      stopDistance: null,
      rawText: '',
      origins: {},
      imported: { source: 'tradovate', at: NOW, contract: 'MESZ6', trades: [{ account: A1, key: `${A1}|MES|long|2026-12-01T14:38:07Z` }], tIn: at(8, 7), tOut: at(27, 12) }
    })
    // 8.5 points × $5 × 2 = $85.00, less $2.48 of fees.
    expect(data.legs).toEqual([{ id: 'leg-new-1', accountId: 'acct-eval-1', unnamed: null, contracts: 2, instrument: null, status: 'taken', netCents: 8252, netFrom: 'file', feesCents: 248, feesFrom: 'file' }])
    expect(legNet(data.legs[0]!, data, PLAIN.config.profile)).toEqual({ cents: 8252, fees: 248, beforeFees: false, basis: 'typed' })
  })

  it('carries the active rules, unanswered, as any new entry does', () => {
    const made = config()
    const data = entryFromTrades([trade!], made, options())
    const active = made.rules.filter((rule) => rule.active && !rule.archived)
    expect(data.rules.map((rule) => rule.ruleId)).toEqual(active.map((rule) => rule.id))
    expect(data.rules.every((rule) => rule.answer === null)).toBe(true)
  })

  it('lets the app answer its own rule from the file’s time', () => {
    const made = config((c) => {
      c.profile.tradingWindow = { startMin: 9 * 60 + 30, endMin: 11 * 60 }
      for (const rule of c.rules) if (rule.auto === 'time-window') rule.active = true
    })
    const inside = entryFromTrades([trade!], made, options())
    expect(inside.rules.find((rule) => made.rules.find((r) => r.id === rule.ruleId)?.auto === 'time-window')).toMatchObject({ answer: 'followed', origin: { from: 'default' } })
    const [late] = tradesOf([fill(at(200), 'buy', 1, 7380), fill(at(201), 'sell', 1, 7381)])
    const outside = entryFromTrades([late!], made, options())
    expect(outside.rules.find((rule) => made.rules.find((r) => r.id === rule.ruleId)?.auto === 'time-window')).toMatchObject({ answer: 'broken', origin: { from: 'default' } })
  })

  it('is before fees when the file has no fees, and says nothing it does not know', () => {
    const [bare] = tradesOf([fill(at(8, 7), 'buy', 1, 7380), fill(at(27, 12), 'sell', 1, 7408)])
    const data = entryFromTrades([bare!], config(), options())
    expect(data.legs[0]).toMatchObject({ netCents: 14000, netFrom: 'file', feesCents: null })
    expect(entryNet(data, { config: config() })).toMatchObject({ cents: 14000, known: true, beforeFees: true })
    expect(data.outcome).toBeNull()
    expect(data.r).toBeNull()
    expect(data.resultPoints).toBeNull()
    expect(outcomeOf(data, PLAIN)).toBe('win')
  })

  it('survives the sanitiser unchanged', () => {
    const data = entryFromTrades([trade!], config((c) => (c.profile.usualStop = { sp: 1000, nq: null })), options())
    expect(sanitizeEntryData(data, NOW)).toEqual(data)
  })

  it('leaves the account unnamed (one account) while no journal account claims the file’s name', () => {
    const data = entryFromTrades([trade!], baseJournal(), options())
    expect(data.legs).toEqual([{ id: 'leg-new-1', accountId: null, unnamed: { count: 1, kind: null, firm: null }, contracts: 2, instrument: null, status: 'taken', netCents: 8252, netFrom: 'file', feesCents: 248, feesFrom: 'file' }])
    expect(accountIdOf(A1, baseJournal())).toBeNull()
    expect(accountIdOf(` ${A1.toLowerCase()} `, config())).toBe('acct-eval-1')
    expect(accountIdOf('', config())).toBeNull()
  })

  it('takes the stop and the target from the file’s orders, and R follows', () => {
    const orders: FileOrder[] = [
      { id: '102', account: A1, contract: 'MESZ6', side: 'sell', type: 'stop', qty: 1, limit: null, stop: p(7371), status: 'canceled', placedAt: at(8, 7), filledAt: null, filledQty: 0, avgFill: null, text: '' },
      { id: '103', account: A1, contract: 'MESZ6', side: 'sell', type: 'limit', qty: 1, limit: p(7408), stop: null, status: 'filled', placedAt: at(8, 7), filledAt: at(27, 12), filledQty: 1, avgFill: p(7408), text: '' }
    ]
    const [bracket] = tradesOf([fill(at(8, 7), 'buy', 1, 7380), fill(at(27, 12), 'sell', 1, 7408, { orderId: '103' })], orders)
    const data = entryFromTrades([bracket!], config((c) => (c.profile.usualStop = { sp: 1000, nq: null })), options())
    expect(data).toMatchObject({ stopPrice: 737100, targetPrice: 740800, stopDistance: null, origins: {} })
    // 28 points over a 9 point stop.
    expect(realizedR(data, PLAIN)).toBe(311)
  })

  it('stands "my usual stop" in as a default distance when the file has no stop', () => {
    const made = config((c) => (c.profile.usualStop = { sp: 1000, nq: 4000 }))
    const [bare] = tradesOf([fill(at(8, 7), 'buy', 1, 7380), fill(at(27, 12), 'sell', 1, 7408)])
    const data = entryFromTrades([bare!], made, options())
    expect(data).toMatchObject({ stopPrice: null, stopDistance: 1000, origins: { stopDistance: { from: 'default' } } })
    // 28 points over the usual 10.
    expect(realizedR(data, PLAIN)).toBe(280)
    const [nq] = tradesOf([fill(at(8, 7), 'sell', 1, 25200, { contract: 'MNQZ6' }), fill(at(9), 'buy', 1, 25220, { contract: 'MNQZ6' })])
    expect(entryFromTrades([nq!], made, options())).toMatchObject({ stopDistance: 4000, origins: { stopDistance: { from: 'default' } } })
    expect(realizedR(entryFromTrades([nq!], made, options()), PLAIN)).toBe(-50)
    // None set for the market, or a market with no usual stop: no stop at all, and so no R.
    expect(entryFromTrades([nq!], config((c) => (c.profile.usualStop = { sp: 1000, nq: null })), options())).toMatchObject({ stopDistance: null, origins: {} })
    const [gold] = tradesOf([fill(at(8, 7), 'buy', 1, 4321.1, { contract: 'MGCG7' }), fill(at(9), 'sell', 1, 4325.6, { contract: 'MGCG7' })])
    expect(entryFromTrades([gold!], made, options())).toMatchObject({ instrument: null, stopDistance: null, entryPrice: 432110, exitPrice: 432560, origins: {} })
  })

  it('puts the other accounts of the copy group on it, by size and without money', () => {
    const made = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
    const data = entryFromTrades([trade!], made, options())
    expect(data.legs.map((l) => [l.accountId, l.contracts, l.netCents, l.netFrom])).toEqual([
      ['acct-eval-1', 2, 8252, 'file'],
      // PA 1 has no usual size in the group: the lead's.
      ['acct-pa-1', 2, null, null]
    ])
    // Its money is worked out from the prices and the size: 8.5 points × $5 × 2, before fees.
    expect(legNet(data.legs[1]!, data, PLAIN.config.profile)).toEqual({ cents: 8500, fees: null, beforeFees: true, basis: 'worked-out' })
    expect(data.legs.every((l) => l.origin === undefined)).toBe(true)
  })

  it('sizes a copy by the member’s usual size, scaled when the lead traded another size than its own', () => {
    const made = config((c) => {
      c.groups = [{ id: 'group-copy', name: 'copy', members: [{ accountId: 'acct-eval-1', contracts: 2 }, { accountId: 'acct-eval-2', contracts: 4 }, { accountId: 'acct-pa-1', contracts: 1 }, { accountId: 'acct-ts-1', contracts: null }] }]
      c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }
      c.accounts[3]!.archived = true
    })
    // The lead trades its usual 2: each copy its own usual size. The archived account gets no leg.
    expect(entryFromTrades([trade!], made, options()).legs.map((l) => [l.accountId, l.contracts])).toEqual([['acct-eval-1', 2], ['acct-eval-2', 4], ['acct-pa-1', 1]])
    // The lead trades 4, twice its usual: the copies twice theirs.
    const [double] = tradesOf([fill(at(1), 'buy', 4, 7380), fill(at(2), 'sell', 4, 7381)])
    expect(entryFromTrades([double!], made, options()).legs.map((l) => [l.accountId, l.contracts])).toEqual([['acct-eval-1', 4], ['acct-eval-2', 8], ['acct-pa-1', 2]])
    // The lead trades 1, half its usual: 2 on the account that usually has 4; half a contract is no size, so that one keeps its usual 1.
    const [half] = tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(2), 'sell', 1, 7381)])
    expect(entryFromTrades([half!], made, options()).legs.map((l) => [l.accountId, l.contracts])).toEqual([['acct-eval-1', 1], ['acct-eval-2', 2], ['acct-pa-1', 1]])
  })

  it('adds no copies when the file’s account is not in the group, or no group is chosen', () => {
    const [other] = tradesOf([fill(at(1), 'buy', 1, 7380, { account: A2 }), fill(at(2), 'sell', 1, 7381, { account: A2 })])
    const made = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
    expect(entryFromTrades([other!], made, options()).legs.map((l) => l.accountId)).toEqual(['acct-eval-2'])
    expect(entryFromTrades([trade!], config(), options()).legs.map((l) => l.accountId)).toEqual(['acct-eval-1'])
    expect(entryFromTrades([trade!], config((c) => (c.importing = { copyTo: 'group-gone', zone: null, chartOffsets: [], dismissed: [] })), options()).legs).toHaveLength(1)
  })

  it('has no exit and no money for a trade still open', () => {
    const [open] = tradesOf([fill(at(8, 7), 'buy', 1, 7380, { feeCents: 62 })])
    const data = entryFromTrades([open!], config(), options())
    expect(data).toMatchObject({ entryMin: 578, exitMin: null, entryPrice: 738000, exitPrice: null, imported: { tIn: at(8, 7), tOut: null } })
    expect(data.legs[0]).toMatchObject({ netCents: null, netFrom: null, feesCents: null })
    expect(entryNet(data, { config: config() }).known).toBe(false)
  })

  it('keeps prices off an entry whose market ticks finer than hundredths of a point, and keeps its money', () => {
    const silver = { contract: 'SIH7' }
    const [trade] = tradesOf([fill(at(1), 'buy', 1, 51.235, silver), fill(at(2), 'sell', 1, 51.24, silver)])
    const data = entryFromTrades([trade!], config(), options())
    expect(data).toMatchObject({ instrument: null, entryPrice: null, exitPrice: null, direction: 'long', contracts: 1 })
    expect(data.legs[0]).toMatchObject({ netCents: 2500, netFrom: 'file' })
    // A win by its money: rounded prices would have read as no move at all.
    expect(outcomeOf(data, PLAIN)).toBe('win')
    expect(toHundredths(p(51.235))).toBe(5124)
    expect(toHundredths(73803750)).toBe(738038)
    expect(toHundredths(73803333)).toBe(738033)
  })

  it('puts the trading day of the opening moment on it: Sunday evening is Monday', () => {
    // Sunday 29 November 2026, 19:30 New York.
    const sunday = Date.UTC(2026, 10, 30, 0, 30, 0)
    const [evening] = tradesOf([fill(sunday, 'buy', 1, 7380), fill(sunday + 60_000, 'sell', 1, 7381)])
    expect(entryFromTrades([evening!], config(), options())).toMatchObject({ day: '2026-11-30', entryMin: 19 * 60 + 30, exitMin: 19 * 60 + 31 })
  })
})

describe('the plan', () => {
  it('makes every trade of a first import a new entry, in time order, and changes nothing', () => {
    const made = config()
    const before = structuredClone(made)
    const plan = planImport([file(day())], { entries: [], config: made }, options())
    expect(made).toEqual(before)
    expect(plan.entries.map((e) => [e.action, e.entryId, e.before, e.day])).toEqual([
      ['new', null, null, DAY],
      ['new', null, null, DAY],
      ['new', null, null, DAY]
    ])
    expect(plan.entries.map((e) => e.line)).toEqual([
      { minutes: 578, market: 'MES', direction: 'long', qty: 1, entry: 738000, exit: 740800, grossCents: 14000, note: 'New' },
      { minutes: 610, market: 'MES', direction: 'short', qty: 1, entry: 741200, exit: 742125, grossCents: -4625, note: 'New' },
      { minutes: 640, market: 'MES', direction: 'long', qty: 2, entry: 740000, exit: 740250, grossCents: 2500, note: 'New' }
    ])
    expect(plan.counts).toEqual({ new: 3, fills: 0, joins: 0, refresh: 0, same: 0 })
    expect(plan.days).toEqual([DAY])
    expect(plan.accounts).toEqual([{ name: A1, accountId: 'acct-eval-1', trades: 3 }])
    expect(plan.warnings).toEqual([])
    expect(plan.entries.every((e) => e.trades.length === 1 && e.data.imported!.trades[0]!.key === e.trades[0]!.key)).toBe(true)
  })

  it('gives the totals as the file has them, per platform account', () => {
    const withFees = day().map((f) => ({ ...f, feeCents: 62 * f.qty }))
    const plan = planImport([file([...withFees, ...day(A2, 1)])], { entries: [], config: config() }, options())
    expect(plan.totals).toEqual([
      // $140.00 − $46.25 + $25.00; fees 2 × $0.62 + 2 × $0.62 + 4 × $0.62.
      { account: A1, trades: 3, grossCents: 11875, feesCents: 496, feesFrom: 'file', wins: 2, losses: 1 },
      { account: A2, trades: 3, grossCents: 11875, feesCents: null, feesFrom: null, wins: 2, losses: 1 }
    ])
  })

  it('leaves an open trade out whole, in one line, and a market with no known point value out of the totals’ money', () => {
    const fills = [...day(), fill(at(100), 'buy', 1, 7400), fill(at(110), 'buy', 1, 110.5, { contract: 'ZNH7' }), fill(at(111), 'sell', 1, 110.75, { contract: 'ZNH7' })]
    const plan = planImport([file(fills)], { entries: [], config: config() }, options())
    expect(plan.totals).toEqual([{ account: A1, trades: 4, grossCents: 11875, feesCents: null, feesFrom: null, wins: 2, losses: 1 }])
    expect(plan.entries.map((e) => e.line.grossCents)).toEqual([14000, -4625, 2500, null])
    expect(plan.entries[3]!.line).toMatchObject({ market: 'ZN', entry: 11050, exit: 11075 })
    expect(plan.warnings).toEqual([
      '1 trade is still open: import again after it closes.',
      'ZN: this journal does not know what a point of it is worth, so its trades come in without money.'
    ])
  })

  it('says "already here" for every trade when the same file is imported again', () => {
    const made = config((c) => {
      c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }
      c.profile.usualStop = { sp: 1000, nq: null }
    })
    const first = planImport([file(day())], { entries: [], config: made }, options())
    const entries = applied([], first)
    const again = planImport([file(day())], { entries, config: made }, { now: NOW + 86_400_000, newId: () => 'never' })
    expect(again.counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
    expect(again.entries.map((e) => e.line.note)).toEqual(['Already here', 'Already here', 'Already here'])
    // The entries stay exactly as they are, the moment of their import included.
    again.entries.forEach((e, index) => {
      expect(e.entryId).toBe(entries[index]!.id)
      expect(e.data).toBe(entries[index]!.data)
      expect(e.before).toBe(entries[index]!.data)
    })
  })

  it('finds a trade again in another report of the same account (Orders today, Fills tomorrow)', () => {
    const made = config()
    const entries = applied([], planImport([file(day().map((f) => ({ ...f, fillId: null, orderId: f.fillId })), [], 'orders')], { entries: [], config: made }, options()))
    const again = planImport([file(day().map((f) => ({ ...f, feeCents: 62 * f.qty })), [], 'fills')], { entries, config: made }, options())
    // The Fills report brought fees: the numbers differ.
    expect(again.counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 3, same: 0 })
    expect(again.entries.map((e) => e.line.note)).toEqual(['Updates its numbers', 'Updates its numbers', 'Updates its numbers'])
    expect(again.entries[0]!.data.legs).toEqual([{ ...entries[0]!.data.legs[0]!, netCents: 14000 - 124, feesCents: 124, feesFrom: 'file' }])
    expect(again.entries[0]!.data.imported).toEqual({ ...entries[0]!.data.imported!, at: NOW })
    expect(planImport([file(day().map((f) => ({ ...f, feeCents: 62 * f.qty })), [], 'fills')], { entries: applied(entries, again), config: made }, options()).counts.same).toBe(3)
  })

  it('refreshes an entry whose numbers differ from the file’s, and only its numbers', () => {
    const made = config()
    const entries = applied([], planImport([file(day())], { entries: [], config: made }, options()))
    // He added his words and a stop since, and someone changed the exit by hand.
    const first = entries[0]!
    entries[0] = { ...first, data: { ...first.data, rawText: 'silver bullet, calm', setup: 'silver-bullet', stopPrice: 737100, exitPrice: 740000, exitMin: 600, legs: [{ ...first.data.legs[0]!, netCents: 10000 }] } }
    const again = planImport([file(day())], { entries, config: made }, options())
    expect(again.entries.map((e) => e.action)).toEqual(['refresh', 'same', 'same'])
    const data = again.entries[0]!.data
    expect(data).toMatchObject({ rawText: 'silver bullet, calm', setup: 'silver-bullet', stopPrice: 737100, exitPrice: 740800, exitMin: 597 })
    expect(data.legs).toEqual(first.data.legs)
    expect(again.entries[0]!.before).toBe(entries[0]!.data)
  })

  it('names the leg once a journal account claims the file’s account', () => {
    const unnamed = baseJournal()
    const entries = applied([], planImport([file(day())], { entries: [], config: unnamed }, options()))
    expect(entries[0]!.data.legs[0]).toMatchObject({ accountId: null, unnamed: { count: 1 } })
    const again = planImport([file(day())], { entries, config: config() }, options())
    expect(again.counts.refresh).toBe(3)
    expect(again.entries[0]!.data.legs).toEqual([{ ...entries[0]!.data.legs[0]!, accountId: 'acct-eval-1', unnamed: null }])
    expect(again.accounts).toEqual([{ name: A1, accountId: 'acct-eval-1', trades: 3 }])
    expect(planImport([file(day())], { entries, config: unnamed }, options()).accounts).toEqual([{ name: A1, accountId: null, trades: 3 }])
  })

  it('makes one entry with two file legs of a two-account import in one go', () => {
    const made = config()
    const plan = planImport([file(day()), file(day(A2, 2).map((f) => ({ ...f, price: f.price + 2500 })))], { entries: [], config: made }, options())
    expect(plan.counts).toEqual({ new: 3, fills: 0, joins: 0, refresh: 0, same: 0 })
    expect(plan.accounts).toEqual([{ name: A1, accountId: 'acct-eval-1', trades: 3 }, { name: A2, accountId: 'acct-eval-2', trades: 3 }])
    const first = plan.entries[0]!
    expect(first.trades.map((t) => t.account)).toEqual([A1, A2])
    expect(first.data.legs.map((l) => [l.accountId, l.contracts, l.netCents, l.netFrom])).toEqual([
      ['acct-eval-1', 1, 14000, 'file'],
      ['acct-eval-2', 1, 14000, 'file']
    ])
    // The entry's own numbers are the first account's; the line's money is both files' together.
    expect(first.data).toMatchObject({ entryPrice: 738000, exitPrice: 740800, imported: { tIn: at(8, 7), trades: [{ account: A1 }, { account: A2 }] } })
    expect(first.line).toMatchObject({ entry: 738000, grossCents: 28000, qty: 1 })
    expect(entryNet(first.data, { config: made })).toMatchObject({ cents: 28000, accountResults: 2 })
    // The same two files again: all already here.
    expect(planImport([file(day()), file(day(A2, 2).map((f) => ({ ...f, price: f.price + 2500 })))], { entries: applied([], plan), config: made }, options()).counts.same).toBe(3)
  })

  it('lets a second account’s file join the entries the first one made', () => {
    const made = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
    const entries = applied([], planImport([file(day())], { entries: [], config: made }, options()))
    // PA 1 was worked out by size until now.
    expect(entries[0]!.data.legs.map((l) => [l.accountId, l.netCents])).toEqual([['acct-eval-1', 14000], ['acct-pa-1', null]])
    // Its own file: filled a second later and a tick worse, with fees.
    const pa = day(A3, 1).map((f) => ({ ...f, price: f.side === 'buy' ? f.price + 2500 : f.price, feeCents: 62 * f.qty }))
    const join = planImport([file(pa)], { entries, config: made }, options())
    expect(join.counts).toEqual({ new: 0, fills: 0, joins: 3, refresh: 0, same: 0 })
    expect(join.entries.map((e) => e.line.note)).toEqual(['Adds PA 1’s numbers', 'Adds PA 1’s numbers', 'Adds PA 1’s numbers'])
    const first = join.entries[0]!
    expect(first.entryId).toBe(entries[0]!.id)
    // Its leg gets its exact numbers (27.75 points × $5 less $1.24), in place; the first account's leg and the entry's numbers stay.
    expect(first.data.legs).toEqual([
      entries[0]!.data.legs[0],
      // PA 1 is a funded account: its part is in the Funded calendar, and says so.
      { id: entries[0]!.data.legs[1]!.id, accountId: 'acct-pa-1', unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: 13875 - 124, netFrom: 'file', feesCents: 124, feesFrom: 'file', book: 'funded' }
    ])
    expect(first.data).toMatchObject({ entryPrice: 738000, entryMin: 578, imported: { at: NOW, tIn: at(8, 7), trades: [{ account: A1 }, { account: A3, key: `${A3}|MES|long|2026-12-01T14:38:08Z` }] } })
    // Then both files are already here.
    const both = applied(entries, join)
    expect(planImport([file(pa), file(day())], { entries: both, config: made }, options()).counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
  })

  it('joins only the same trade: same root, same direction, opened within 90 seconds, overlapping', () => {
    const made = config()
    const lead = [fill(at(8, 7), 'buy', 1, 7380), fill(at(27, 12), 'sell', 1, 7408)]
    const entries = applied([], planImport([file(lead)], { entries: [], config: made }, options()))
    const other = (first: FileFill, second: FileFill): string => planImport([file([first, second])], { entries, config: made }, options()).entries[0]!.action
    const on = { account: A2 }
    expect(other(fill(at(8, 9), 'buy', 1, 7380, on), fill(at(27, 14), 'sell', 1, 7408, on))).toBe('joins')
    expect(other(fill(at(9, 37), 'buy', 1, 7380, on), fill(at(27, 14), 'sell', 1, 7408, on))).toBe('joins')
    // 91 seconds later; the other direction; another market.
    expect(other(fill(at(9, 38), 'buy', 1, 7380, on), fill(at(27, 14), 'sell', 1, 7408, on))).toBe('new')
    expect(other(fill(at(8, 9), 'sell', 1, 7380, on), fill(at(27, 14), 'buy', 1, 7408, on))).toBe('new')
    expect(other(fill(at(8, 9), 'buy', 1, 25200, { ...on, contract: 'MNQZ6' }), fill(at(27, 14), 'sell', 1, 25210, { ...on, contract: 'MNQZ6' }))).toBe('new')
    // The same account again with another key is another trade of its own, never a join.
    expect(other(fill(at(8, 30), 'buy', 1, 7380), fill(at(27, 14), 'sell', 1, 7408))).toBe('new')
  })

  it('between two trades it could join, joins the nearer one; as near to both, it is guessed onto neither', () => {
    const made = config()
    // Two accounts in the same direction, 100 seconds apart: too far to be copies, so two entries.
    const early = [fill(at(8, 0), 'buy', 1, 7380), fill(at(27, 0), 'sell', 1, 7408)]
    const late = [fill(at(9, 40), 'buy', 1, 7382, { account: A3 }), fill(at(27, 0), 'sell', 1, 7408, { account: A3 })]
    const entries = applied([], planImport([file([...early, ...late])], { entries: [], config: made }, options()))
    expect(entries).toHaveLength(2)
    const joined = (minutes: number, seconds: number): { action: string; entry: number | null } => {
      const own = [fill(at(minutes, seconds), 'buy', 1, 7381, { account: A2 }), fill(at(27, 1), 'sell', 1, 7408, { account: A2 })]
      const [item] = planImport([file(own)], { entries, config: made }, options()).entries
      return { action: item!.action, entry: item!.entryId === null ? null : entries.find((e) => e.id === item!.entryId)!.data.entryPrice }
    }
    expect(joined(8, 40)).toEqual({ action: 'joins', entry: 738000 })
    expect(joined(9, 0)).toEqual({ action: 'joins', entry: 738200 })
    expect(joined(8, 50)).toEqual({ action: 'new', entry: null })
  })

  it('still joins two copies of a trade of a few seconds, a copier’s moment apart', () => {
    const made = config()
    const lead = [fill(at(8, 7), 'buy', 1, 7380), fill(at(8, 9), 'sell', 1, 7381)]
    const copy = [fill(at(8, 11), 'buy', 1, 7380.25, { account: A2 }), fill(at(8, 13), 'sell', 1, 7381, { account: A2 })]
    expect(planImport([file([...lead, ...copy])], { entries: [], config: made }, options()).entries).toHaveLength(1)
    // A minute later the first is long over: another trade.
    const later = [fill(at(9, 20), 'buy', 1, 7380.25, { account: A2 }), fill(at(9, 25), 'sell', 1, 7381, { account: A2 })]
    expect(planImport([file([...lead, ...later])], { entries: [], config: made }, options()).entries).toHaveLength(2)
  })
})

describe('a trade he typed himself', () => {
  const made = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
  const shot = { id: 'shot-1', attachmentId: 'att-00000001', role: 'entry' as const, caption: 'the sweep', width: 800, height: 600 }
  const rules = made.rules.filter((rule) => rule.active).map((rule, index) => ({ ruleId: rule.id, text: rule.text, answer: index === 0 ? ('followed' as const) : index === 1 ? ('broken' as const) : null }))
  const typed = (patch: Partial<EntryData> = {}): Entry =>
    entry({
      instrument: 'MES',
      direction: 'long',
      entryMin: 9 * 60 + 40,
      rawText: 'silver bullet after the sweep, 5m fvg, felt calm. moved my stop though',
      setup: 'silver-bullet',
      confluences: [{ id: 'fvg', tf: '5m', origin: { from: 'words', key: 'confluence:fvg' } }],
      timeframes: [{ id: '5m' }],
      states: [{ id: 'calm', phase: null, origin: { from: 'words', key: 'mindset:calm' } }],
      mistakes: [{ id: 'moved-stop' }],
      rules,
      shots: [shot],
      noteIds: ['note-00000001'],
      bias: 'neutral',
      r: 250,
      review: { lookedAt: NOW - 5, takeAgain: 'yes', model: true, lesson: 'wait for the sweep' },
      reader: { applied: ['confluence:fvg', 'mindset:calm'], dismissed: ['direction:short'], spans: { 'confluence:fvg': [{ from: 31, to: 37 }], 'mindset:calm': [{ from: 44, to: 48 }] } },
      ...patch
    })

  it('gets the file’s numbers and keeps every word, setup, feeling, rule answer and picture', () => {
    const his = typed({ entryPrice: 737900, origins: { entryPrice: { from: 'words', key: 'entryPrice:737900' }, entryMin: { from: 'words', key: 'entryTime:09:40' }, instrument: { from: 'default' } }, exitMin: 600 })
    his.data.reader.applied.push('entryPrice:737900', 'entryTime:09:40')
    const plan = planImport([file(day())], { entries: [his], config: made }, options())
    expect(plan.counts).toEqual({ new: 2, fills: 1, joins: 0, refresh: 0, same: 0 })
    const filled = plan.entries[0]!
    expect(filled).toMatchObject({ action: 'fills', entryId: his.id, before: his.data, day: DAY })
    expect(filled.line.note).toBe('Adds numbers to your 9:40 MES long')
    const data = filled.data
    // His.
    for (const field of ['rawText', 'setup', 'confluences', 'timeframes', 'states', 'mistakes', 'rules', 'shots', 'noteIds', 'bias', 'r', 'review', 'writeUp', 'loggedAt', 'session', 'outcome', 'resultPoints'] as const) expect(data[field], field).toEqual(his.data[field])
    // The file's, with no origin.
    expect(data).toMatchObject({ entryMin: 578, exitMin: 597, instrument: 'MES', direction: 'long', entryPrice: 738000, exitPrice: 740800, contracts: 1, origins: {}, imported: { contract: 'MESZ6', tIn: at(8, 7), tOut: at(27, 12), trades: [{ account: A1 }] } })
    expect(data.legs.map((l) => [l.accountId, l.contracts, l.netCents, l.netFrom])).toEqual([['acct-eval-1', 1, 14000, 'file'], ['acct-pa-1', 1, null, null]])
    // The reader's record keeps what still owns something, and what he turned down.
    expect(data.reader).toEqual({ applied: ['confluence:fvg', 'mindset:calm'], dismissed: ['direction:short'], spans: { 'confluence:fvg': [{ from: 31, to: 37 }], 'mindset:calm': [{ from: 44, to: 48 }] } })
    expect(sanitizeEntryData(data, NOW)).toEqual(data)
    // His typed R stays his.
    expect(realizedR(data, PLAIN)).toBe(250)
  })

  it('is then already here on the next import', () => {
    const his = typed()
    const entries = applied([his], planImport([file(day())], { entries: [his], config: made }, options()))
    expect(entries).toHaveLength(3)
    expect(planImport([file(day())], { entries, config: made }, options()).counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
  })

  it('is matched by his time within five minutes, by the market family, and by a direction equal or unsaid', () => {
    const actionFor = (patch: Partial<EntryData>): string => planImport([file(day())], { entries: [typed(patch)], config: made }, options()).entries[0]!.action
    expect(actionFor({ entryMin: 578 + 5 })).toBe('fills')
    expect(actionFor({ entryMin: 578 - 5 })).toBe('fills')
    expect(actionFor({ entryMin: 578 + 6 })).toBe('new')
    expect(actionFor({ entryMin: 578 - 6 })).toBe('new')
    // He wrote ES, the file says MES: the same market family.
    expect(actionFor({ instrument: 'ES' })).toBe('fills')
    expect(planImport([file(day())], { entries: [typed({ instrument: 'ES' })], config: made }, options()).entries[0]!.data.instrument).toBe('MES')
    expect(actionFor({ instrument: 'MNQ' })).toBe('new')
    expect(actionFor({ instrument: null })).toBe('new')
    expect(actionFor({ direction: null })).toBe('fills')
    expect(actionFor({ direction: 'short' })).toBe('new')
    expect(actionFor({ day: '2026-11-30' })).toBe('new')
    // Not a trade of his to fill: a run, something he did not take, a draft, one in the bin.
    expect(actionFor({ kind: 'run' })).toBe('new')
    expect(actionFor({ missed: true })).toBe('new')
    expect(actionFor({ draft: true })).toBe('new')
    expect(planImport([file(day())], { entries: [{ ...typed(), deletedAt: NOW }], config: made }, options()).entries[0]!.action).toBe('new')
    // A time the app put there itself is not a time he gave.
    // (The file's one short is then his untimed short.)
    expect(planImport([file(day())], { entries: [typed({ direction: 'short', entryMin: 578, origins: { entryMin: { from: 'default' } } })], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'fills', 'new'])
  })

  it('pairs by the nearest minute, one to one, and is never guessed between two of his entries as near: the trade comes in new, and the plan says why', () => {
    // 9:37 is nearer the 9:38 trade than 9:40: that one is filled, the other left as it is.
    const near = planImport([file(day())], { entries: [typed({ entryMin: 577 }), typed({ entryMin: 580, rawText: 'second try' })], config: made }, options())
    expect(near.entries.map((e) => [e.action, e.data.rawText === 'second try'])).toEqual([['fills', false], ['new', false], ['new', false]])
    expect(near.warnings).toEqual([])
    const one = typed({ entryMin: 577 })
    const two = typed({ entryMin: 579, rawText: 'second try' })
    const plan = planImport([file(day())], { entries: [one, two], config: made }, options())
    expect(plan.entries.map((e) => e.action)).toEqual(['new', 'new', 'new'])
    expect(plan.warnings).toEqual(['9:38 MES long could be more than one of your entries (9:37 MES long, 9:39 MES long): it comes in as a new entry.'])
  })

  it('is never guessed between two trades as near either: his entry is left as it is', () => {
    const fills = [fill(at(8, 7), 'buy', 1, 7380), fill(at(9), 'sell', 1, 7381), fill(at(10), 'buy', 1, 7382), fill(at(12), 'sell', 1, 7383)]
    const his = typed({ entryMin: 579 })
    const plan = planImport([file(fills)], { entries: [his], config: made }, options())
    expect(plan.entries.map((e) => e.action)).toEqual(['new', 'new'])
    expect(plan.warnings).toEqual(['Your 9:39 MES long could be more than one trade in the file (9:38 MES long, 9:40 MES long): it is left as it is.'])
    // At 9:41 the 9:40 trade is the nearer.
    expect(planImport([file(fills)], { entries: [typed({ entryMin: 581 })], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'fills'])
  })

  it('takes a trade whose In (and Out, when he gave one) is the file’s to the tick for that trade, before any time rule', () => {
    // Three shorts within five minutes, as he trades them; his were made from his words, one with no time.
    const shorts = [
      fill(at(27, 14), 'sell', 6, 7191.25), fill(at(28, 1), 'buy', 6, 7189.75),
      fill(at(28, 40), 'sell', 6, 7188.5), fill(at(29, 12), 'buy', 6, 7191.75),
      fill(at(30, 5), 'sell', 6, 7187), fill(at(32, 26), 'buy', 6, 7190.25)
    ]
    const words = (patch: Partial<EntryData>): Entry => typed({ direction: 'short', contracts: 6, ...patch })
    const scalp = words({ entryMin: null, entryPrice: 719125, exitPrice: 718975, rawText: 'the scalp' })
    const second = words({ entryMin: 9 * 60 + 58, exitMin: 9 * 60 + 59, entryPrice: 718850, exitPrice: 719175, rawText: 'the second' })
    const third = words({ entryMin: 10 * 60, exitMin: 10 * 60 + 2, entryPrice: 718700, exitPrice: 719025, rawText: 'the third' })
    const plan = planImport([file(shorts)], { entries: [third, scalp, second], config: made }, options())
    expect(plan.entries.map((e) => [e.action, e.data.rawText])).toEqual([['fills', 'the scalp'], ['fills', 'the second'], ['fills', 'the third']])
    expect(plan.warnings).toEqual([])
    // His time a minute off, the price his: still that trade.
    const off = planImport([file(shorts)], { entries: [words({ entryMin: 9 * 60 + 59, entryPrice: 718850, rawText: 'off' })], config: made }, options())
    expect(off.entries.map((e) => [e.action, e.data.rawText])).toEqual([['new', ''], ['fills', 'off'], ['new', '']])
    // An Out that is not the file's: no price match; then the nearest minute (10:00 to 10:00).
    const out = planImport([file(shorts)], { entries: [words({ entryMin: 10 * 60, entryPrice: 718700, exitPrice: 718400, rawText: 'out' })], config: made }, options())
    expect(out.entries.map((e) => e.action)).toEqual(['new', 'new', 'fills'])
  })

  it('with no time typed, is filled only when it is the only candidate either way', () => {
    const untimed = (patch: Partial<EntryData> = {}): Entry => typed({ entryMin: null, ...patch })
    // One short in the file, one untimed short of his.
    const short = planImport([file(day())], { entries: [untimed({ direction: 'short' })], config: made }, options())
    expect(short.entries.map((e) => e.action)).toEqual(['new', 'fills', 'new'])
    expect(short.entries[1]!.line.note).toBe('Adds numbers to your MES short')
    // Two longs in the file: his untimed long could be either.
    expect(planImport([file(day())], { entries: [untimed()], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'new', 'new'])
    // Two untimed shorts of his for the one short: neither.
    expect(planImport([file(day())], { entries: [untimed({ direction: 'short' }), untimed({ direction: 'short' })], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'new', 'new'])
    // One long taken by his timed entry leaves one long for his untimed one.
    const pair = planImport([file(day())], { entries: [typed({ entryMin: 578 }), untimed({ rawText: 'the later one' })], config: made }, options())
    expect(pair.entries.map((e) => [e.action, e.data.rawText === 'the later one'])).toEqual([['fills', false], ['new', false], ['fills', true]])
    // A short imported earlier that day could have been the one he wrote about.
    const earlier = applied([], planImport([file([fill(at(1), 'sell', 1, 7380), fill(at(2), 'buy', 1, 7379)])], { entries: [], config: made }, options()))
    expect(planImport([file(day())], { entries: [...earlier, untimed({ direction: 'short' })], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'new', 'new'])
  })

  it('names the note with no time that stays apart though it could be one of these trades, so he can still give it its time', () => {
    const untimed = (patch: Partial<EntryData> = {}): Entry => typed({ entryMin: null, ...patch })
    const named = (...entries: Entry[]): string[] => planImport([file(day())], { entries, config: made }, options()).warnings
    // Two longs in the file, and nothing says which one it was.
    expect(named(untimed())).toEqual([`Your MES long note on ${DAY} has no entry time and will stay separate. If it belongs to a trade below, add its entry time in Trades before importing.`])
    // Given its trade (the only long left; the long that was open when he wrote it), there is nothing to say;
    // nor of one with a price, which no fill had; nor of one with nothing of his on it.
    expect(named(typed({ entryMin: 578 }), untimed())).toEqual([])
    expect(named(untimed({ loggedAt: at(72) }))).toEqual([])
    expect(named(untimed({ entryPrice: 739000 }))).toEqual([])
    expect(named(entry({ instrument: 'MES', direction: 'long', entryMin: null }))).toEqual([])
  })

  it('with no time typed but his prices (a trade made from his words), is filled by the In price, and the Out when he gave one', () => {
    const untimed = (patch: Partial<EntryData> = {}): Entry => typed({ entryMin: null, ...patch })
    // Two longs in the file; his says it went in at 7400: the second one, not a new entry beside it.
    const byIn = planImport([file(day())], { entries: [untimed({ entryPrice: 740000, exitPrice: 740250, rawText: 'long 7400 out 7402.5' })], config: made }, options())
    expect(byIn.entries.map((e) => [e.action, e.data.rawText])).toEqual([['new', ''], ['new', ''], ['fills', 'long 7400 out 7402.5']])
    expect(byIn.entries[2]!.data).toMatchObject({ entryPrice: 740000, exitPrice: 740250, entryMin: 9 * 60 + 30 + 70 })
    // An Out that is not the file's: not this trade.
    expect(planImport([file(day())], { entries: [untimed({ entryPrice: 740000, exitPrice: 741000 })], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'new', 'new'])
    // Two of his at the same In: neither is guessed.
    expect(planImport([file(day())], { entries: [untimed({ entryPrice: 740000 }), untimed({ entryPrice: 740000 })], config: made }, options()).entries.map((e) => e.action)).toEqual(['new', 'new', 'new'])
    // Imported again: already here, nothing doubled.
    const his = untimed({ entryPrice: 740000 })
    const first = planImport([file(day())], { entries: [his], config: made }, options())
    expect(first.entries.map((e) => [e.action, e.entryId])).toEqual([['new', null], ['new', null], ['fills', his.id]])
    const once = applied([his], first)
    expect(planImport([file(day())], { entries: once, config: made }, options()).counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
    expect(planImport([file(day())], { entries: once, config: made }, options()).counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
  })

  it('a thought from the quick box, saved while a trade of the file was open, gets that trade’s numbers and keeps its words', () => {
    const thought = (loggedAt: number, patch: Partial<EntryData> = {}): Entry => entry({ instrument: null, direction: null, entryMin: null, rawText: 'holding it, stop under the fvg, feels good', loggedAt, ...patch })
    // Typed at 10:12, while the short (10:10 to 10:14) was open.
    const during = thought(at(42))
    const plan = planImport([file(day())], { entries: [during], config: made }, options())
    expect(plan.entries.map((e) => [e.action, e.entryId])).toEqual([['new', null], ['fills', during.id], ['new', null]])
    expect(plan.entries[1]!.data).toMatchObject({ rawText: 'holding it, stop under the fvg, feels good', instrument: 'MES', direction: 'short', entryPrice: 741200, exitPrice: 742125, entryMin: 10 * 60 + 10 })
    // A minute after it closed: still that one. Between two trades, or of another market: none.
    expect(planImport([file(day())], { entries: [thought(at(44, 50))], config: made }, options()).counts.fills).toBe(1)
    expect(planImport([file(day())], { entries: [thought(at(33))], config: made }, options()).counts.fills).toBe(0)
    expect(planImport([file(day())], { entries: [thought(at(42), { instrument: 'NQ' })], config: made }, options()).counts.fills).toBe(0)
    // Two thoughts in the same trade: neither is guessed.
    expect(planImport([file(day())], { entries: [thought(at(41)), thought(at(43))], config: made }, options()).counts.fills).toBe(0)
  })

  it('keeps an account he said the copier missed, drops last time’s accounts, and clears a total shared out of his words', () => {
    const legs: Leg[] = [
      leg('l1', 'acct-eval-1', { netCents: 30000, netFrom: 'split', origin: { from: 'default' } }),
      leg('l2', 'acct-eval-2', { netCents: 30000, netFrom: 'split', origin: { from: 'words', key: 'accounts:acct-eval-2' } }),
      leg('l3', 'acct-pa-1', { status: 'copier-missed', origin: { from: 'words', key: 'leg:copier-missed:acct-pa-1' } }),
      leg('l4', 'acct-ts-1', { netCents: -20000, netFrom: 'typed', origin: { from: 'words', key: 'leg:acct-ts-1:-20000' } }),
      leg('l5', 'acct-own', { status: 'skipped' })
    ]
    const his = typed({ legs, contracts: 3, origins: { contracts: { from: 'default' } } })
    his.data.reader.applied.push('pnl:60000/total', 'accounts:acct-eval-2', 'leg:copier-missed:acct-pa-1', 'leg:acct-ts-1:-20000')
    const data = planImport([file(day())], { entries: [his], config: made }, options()).entries[0]!.data
    expect(data.legs.map((l) => [l.accountId, l.status, l.netCents, l.netFrom, l.origin?.from ?? null])).toEqual([
      // The file's leg replaces last time's default on the same account.
      ['acct-eval-1', 'taken', 14000, 'file', null],
      // The other account he named took it too: its share of the total goes, to be worked out.
      ['acct-eval-2', 'taken', null, null, 'words'],
      // The copy group's PA 1 is the one the copier missed: his words stand, no copy leg is made.
      ['acct-pa-1', 'copier-missed', null, null, 'words'],
      // An account read with its own result keeps it.
      ['acct-ts-1', 'taken', -20000, 'typed', 'words'],
      ['acct-own', 'skipped', null, null, null]
    ])
    expect(data.contracts).toBe(1)
    expect(data.origins).toEqual({})
    expect(data.reader.applied).toEqual(['confluence:fvg', 'mindset:calm', 'accounts:acct-eval-2', 'leg:copier-missed:acct-pa-1', 'leg:acct-ts-1:-20000'])
  })

  it('drops the accounts he only counted: the file names who took it', () => {
    const counted = (count: number): Leg => leg('l1', null, { unnamed: { count, kind: 'evaluation', firm: 'Apex' }, netCents: 45000 * count, netFrom: 'typed', origin: { from: 'words', key: 'accounts:3' } })
    const his = (count: number): Entry => {
      const made = typed({ legs: [counted(count)] })
      made.data.reader.applied.push('accounts:3', 'pnl:45000/account')
      return made
    }
    // "On 3 accounts": the file's and the copy group's other one are named; a leg with no account goes.
    expect(planImport([file(day())], { entries: [his(3)], config: made }, options()).entries[0]!.data.legs.map((l) => [l.accountId, l.unnamed?.count ?? null, l.netCents])).toEqual([
      ['acct-eval-1', null, 14000],
      ['acct-pa-1', null, null]
    ])
    expect(planImport([file(day())], { entries: [his(2)], config: made }, options()).entries[0]!.data.legs.map((l) => l.accountId)).toEqual(['acct-eval-1', 'acct-pa-1'])
  })

  it('on a fill, the file’s accounts replace the ones the trade only had by default (an old run split into trades)', () => {
    const solo = config()
    // A trade made from his words when an old run was split: the run's account, no size, no money (no origin: set as his).
    const fromRun = (legs: Leg[]): Entry => typed({ entryPrice: 738000, exitPrice: 740800, contracts: 8, legs })
    const plain = [leg('l1', 'acct-own'), leg('l2', null, { unnamed: { count: 1, kind: null, firm: null } })]
    const filled = planImport([file(day())], { entries: [fromRun(plain)], config: solo }, options()).entries[0]!
    expect(filled.action).toBe('fills')
    expect(filled.data.legs.map((l) => [l.accountId, l.contracts, l.netCents, l.netFrom])).toEqual([['acct-eval-1', 1, 14000, 'file']])
    // Something of his own on an account the file does not name stays: money he typed, a status.
    const own = [leg('l1', 'acct-own', { netCents: 9000, netFrom: 'typed' }), leg('l2', 'acct-ts-1', { status: 'skipped' }), leg('l3', 'acct-pa-1', { status: 'copier-missed' }), leg('l4', null, { unnamed: { count: 2, kind: null, firm: null }, netCents: 500, netFrom: 'typed' })]
    expect(planImport([file(day())], { entries: [fromRun(own)], config: solo }, options()).entries[0]!.data.legs.map((l) => [l.accountId, l.status, l.netCents])).toEqual([
      ['acct-eval-1', 'taken', 14000], ['acct-own', 'taken', 9000], ['acct-ts-1', 'skipped', null], ['acct-pa-1', 'copier-missed', null]
    ])
    // On an account the file names, the file's leg is the only one.
    expect(planImport([file(day())], { entries: [fromRun([leg('l1', 'acct-eval-1', { contracts: 8, netCents: 54000, netFrom: 'typed' })])], config: solo }, options()).entries[0]!.data.legs.map((l) => [l.accountId, l.contracts, l.netCents])).toEqual([['acct-eval-1', 1, 14000]])
  })

  it('gives a trade of that day the file does not hold, on accounts it had only by default, the accounts the file brings', () => {
    const solo = config()
    // Made from his words when an old run was split: In and Out his, the run's account by default, no size on it.
    const earlier = typed({ entryMin: 9 * 60 + 18, entryPrice: 736325, exitPrice: 737050, direction: 'short', contracts: 8, legs: [leg('l1', 'acct-own', { origin: { from: 'default' } })] })
    const bare = typed({ entryMin: 9 * 60 + 22, entryPrice: 736500, exitPrice: 736600, direction: 'short', contracts: 8, legs: [] })
    const his = typed({ entryMin: 9 * 60 + 24, entryPrice: 736000, exitPrice: 736100, direction: 'short', contracts: 8, legs: [leg('l2', 'acct-ts-1', { netCents: 5000, netFrom: 'typed' })] })
    const two = [...day(A1), ...day(A2)]
    const plan = planImport([file(two)], { entries: [earlier, bare, his], config: solo }, options())
    expect(plan.counts.new).toBe(3)
    expect(plan.alongside.map((item) => [item.entryId, item.day, item.before === earlier.data || item.before === bare.data])).toEqual([[earlier.id, DAY, true], [bare.id, DAY, true]])
    for (const item of plan.alongside) {
      expect(item.data.legs.map((l) => [l.accountId, l.contracts, l.netCents, l.status, l.origin])).toEqual([['acct-eval-1', null, null, 'taken', { from: 'default' }], ['acct-eval-2', null, null, 'taken', { from: 'default' }]])
      // Nothing else of the trade changes.
      expect({ ...item.data, legs: [] }).toEqual({ ...item.before, legs: [] })
    }
    // Then the same file again changes nothing.
    const entries = applied([earlier, bare, his], plan).map((e) => ({ ...e, data: plan.alongside.find((item) => item.entryId === e.id)?.data ?? e.data }))
    const again = planImport([file(two)], { entries, config: solo }, options())
    expect([again.counts.same, again.alongside]).toEqual([3, []])
  })

  it('Eval | Funded: a trade the file does not hold takes accounts only from the file’s trades of its own calendar', () => {
    const solo = config()
    const bare = { entryMin: 9 * 60 + 22, entryPrice: 736500, exitPrice: 736600, direction: 'short' as const, contracts: 8, legs: [] }
    const ofEval = typed(bare)
    const ofFunded = typed({ ...bare, book: 'funded' })
    const both = [ofEval, ofFunded]
    // The evaluation account's file, new trades going to Eval: his Funded trade of that day is left exactly as it is.
    const toEval = planImport([file(day())], { entries: both, config: solo }, options())
    expect(toEval.alongside.map((item) => [item.entryId, item.data.legs.map((l) => l.accountId)])).toEqual([[ofEval.id, ['acct-eval-1']]])
    // The same with Funded showing, for the funded account's file: his Eval trade is left as it is.
    const toFunded = planImport([file(day(A3))], { entries: both, config: solo }, { ...options(), book: 'funded' })
    expect(toFunded.alongside.map((item) => [item.entryId, item.data.legs.map((l) => l.accountId)])).toEqual([[ofFunded.id, ['acct-pa-1']]])
    expect(toFunded.alongside[0]!.data.book).toBe('funded')
    // A trade already on file counts in its own calendar, whichever is showing: Eval's file again, with Funded showing.
    const stored = applied(both, toEval)
    const again = planImport([file(day())], { entries: stored, config: solo }, { ...options(), book: 'funded' })
    expect(again.counts.new).toBe(0)
    expect(again.alongside.map((item) => item.entryId)).toEqual([ofEval.id])
  })

  it('keeps a stop he gave when the file has none, and takes the file’s when it has one', () => {
    const usual = config((c) => (c.profile.usualStop = { sp: 1000, nq: null }))
    const said = typed({ stopDistance: 800, origins: { stopDistance: { from: 'words', key: 'stopDistance:8' } }, r: null })
    said.data.reader.applied.push('stopDistance:8')
    const kept = planImport([file(day())], { entries: [said], config: usual }, options()).entries[0]!.data
    expect(kept).toMatchObject({ stopPrice: null, stopDistance: 800, origins: { stopDistance: { from: 'words', key: 'stopDistance:8' } } })
    // 28 points over his 8.
    expect(realizedR(kept, PLAIN)).toBe(350)
    // With none of his, the usual stop stands in.
    expect(planImport([file(day())], { entries: [typed({ r: null })], config: usual }, options()).entries[0]!.data).toMatchObject({ stopDistance: 1000, origins: { stopDistance: { from: 'default' } } })
    const orders: FileOrder[] = [{ id: '102', account: A1, contract: 'MESZ6', side: 'sell', type: 'stop', qty: 1, limit: null, stop: p(7371), status: 'canceled', placedAt: at(8, 7), filledAt: null, filledQty: 0, avgFill: null, text: '' }]
    const fromFile = planImport([file(day(), orders, 'orders')], { entries: [typed({ stopPrice: 737500, r: null })], config: usual }, options()).entries[0]!.data
    expect(fromFile).toMatchObject({ stopPrice: 737100, stopDistance: null })
  })
})

describe('Eval | Funded: one trade, each account’s part in the calendar of its kind', () => {
  // Eval 1 and Eval 2 are evaluations, PA 1 is funded.
  const solo = config()
  let legIds = 0
  const showing = (book: 'eval' | 'funded', more: Partial<PlanOptions> = {}): PlanOptions => ({ now: NOW, newId: () => `leg-${++legIds}`, book, ...more })
  const typed = (patch: Partial<EntryData> = {}): Entry => entry({ instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 38, rawText: 'swept london low, felt calm', ...patch })
  /** What a calendar counts: its trades, and the money of its own accounts. */
  const counts = (entries: readonly Entry[], book: 'eval' | 'funded'): { trades: number; cents: number; accounts: string[] } => {
    const own = entriesIn(entries, book)
    return { trades: own.length, cents: own.reduce((sum, item) => sum + (entryNet(item.data, { config: solo }).cents ?? 0), 0), accounts: [...new Set(own.flatMap((item) => item.data.legs.map((l) => l.accountId ?? '?')))].sort() }
  }
  const EVALS = { trades: 3, cents: 23750, accounts: ['acct-eval-1', 'acct-eval-2'] }
  const FUNDED = { trades: 3, cents: 11875, accounts: ['acct-pa-1'] }
  const whole = (): ParsedFile => file([...day(A1), ...day(A2, 1), ...day(A3, 2)])

  it('one file of evaluations and a funded account: the same trades in both calendars, each with its own money, whichever is showing', () => {
    for (const book of ['eval', 'funded'] as const) {
      const plan = planImport([whole()], { entries: [], config: solo }, showing(book))
      expect(plan.counts, book).toEqual({ new: 3, fills: 0, joins: 0, refresh: 0, same: 0 })
      const all = applied([], plan)
      expect([counts(all, 'eval'), counts(all, 'funded')], book).toEqual([EVALS, FUNDED])
      for (const item of all) expect(item.data.legs.map((l) => legBook(l, item.data)), book).toEqual(['eval', 'eval', 'funded'])
      expect(plan.entries.map((item) => item.line.note), book).toEqual(['New', 'New', 'New'])
      // The same file again, whichever calendar shows then: nothing is written.
      for (const next of ['eval', 'funded'] as const) expect(planImport([whole()], { entries: all, config: solo }, showing(next)).counts, `${book} ${next}`).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
    }
  })

  it('a funded account’s file after the evaluations’ one joins their trades, in Funded, and changes nothing in Eval', () => {
    for (const given of [file(day(A3, 2)), whole()]) {
      for (const book of ['eval', 'funded'] as const) {
        const first = applied([], planImport([file([...day(A1), ...day(A2, 1)])], { entries: [], config: solo }, showing('eval')))
        const plan = planImport([given], { entries: first, config: solo }, showing(book))
        expect(plan.counts, book).toEqual({ new: 0, fills: 0, joins: 3, refresh: 0, same: 0 })
        const all = applied(first, plan)
        expect([counts(all, 'eval'), counts(all, 'funded')], book).toEqual([EVALS, FUNDED])
        for (const [at, item] of all.entries()) expect(seenIn(item.data, 'eval').legs, item.id).toEqual(first[at]!.data.legs)
      }
    }
  })

  it('an account whose kind says neither, or that has no name yet, goes to the calendar showing', () => {
    const own = config((c) => {
      c.accounts[0]!.kind = 'personal'
      c.accounts[1]!.kind = 'sim'
      c.accounts[2]!.platformIds = []
    })
    for (const book of ['eval', 'funded'] as const) {
      const all = applied([], planImport([whole()], { entries: [], config: own }, showing(book)))
      expect(all.map((item) => calendarsOf(item.data)), book).toEqual([[book], [book], [book]])
      // All of it in Funded is stored as a Funded trade always was: on the trade, none on its parts.
      expect(all.every((item) => ('book' in item.data) === (book === 'funded') && item.data.legs.every((l) => !('book' in l))), book).toBe(true)
    }
  })

  it('a kind changed since counts for what comes in: the parts that are here stay where they are', () => {
    const first = applied([], planImport([whole()], { entries: [], config: config((c) => (c.accounts[2]!.kind = 'evaluation')) }, showing('eval')))
    expect(first.every((item) => !('book' in item.data) && item.data.legs.every((l) => !('book' in l)))).toBe(true)
    // PA 1 is Funded now. The same file: nothing moves, nothing is written.
    const again = planImport([whole()], { entries: first, config: solo }, showing('funded'))
    expect(again.counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 3 })
    expect(again.entries.map((item) => item.line.note)).toEqual(['Already here, in Eval', 'Already here, in Eval', 'Already here, in Eval'])
    // The next day's trades are in both.
    const next = whole()
    const later = { ...next, fills: next.fills.map((f) => ({ ...f, t: f.t + 86_400_000 })) }
    const all = applied(first, planImport([later], { entries: first, config: solo }, showing('eval')))
    expect([counts(all, 'eval').trades, counts(all, 'funded')]).toEqual([6, FUNDED])
    // Numbers that changed in the file are put right where the part is, not moved.
    const fees = { ...next, fills: next.fills.map((f) => ({ ...f, feeCents: 62 * f.qty })) }
    const refreshed = planImport([fees], { entries: first, config: solo }, showing('eval'))
    expect(refreshed.counts.refresh).toBe(3)
    expect(refreshed.entries.every((item) => calendarsOf(item.data).join() === 'eval')).toBe(true)
  })

  it('a trade he threw away comes back with each part where its account’s kind says now', () => {
    const first = applied([], planImport([whole()], { entries: [], config: config((c) => (c.accounts[2]!.kind = 'evaluation')) }, showing('eval')))
    const thrown = first.map((item) => ({ ...item, deletedAt: NOW, data: { ...item.data, rawText: 'mine' } }))
    const back = planImport([whole()], { entries: thrown, config: solo }, showing('eval'))
    expect(back.entries.map((item) => [item.action, item.data.rawText, item.data.legs.map((l) => legBook(l, item.data))])).toEqual(Array(3).fill(['back', 'mine', ['eval', 'eval', 'funded']]))
    // An account Trash does not know is the same trade: it goes with it.
    const evals = applied([], planImport([file([...day(A1), ...day(A2, 1)])], { entries: [], config: solo }, showing('eval'))).map((item) => ({ ...item, deletedAt: NOW, data: { ...item.data, rawText: 'mine' } }))
    const joined = planImport([whole()], { entries: evals, config: solo }, showing('funded'))
    expect(joined.counts).toMatchObject({ back: 3, new: 0 })
    expect(joined.entries.every((item) => calendarsOf(item.data).length === 2)).toBe(true)
  })

  it('a journal an older version kept a trade in twice, once in each calendar: a new account joins the one in its own', () => {
    const twice = [
      ...applied([], planImport([file(day(A1))], { entries: [], config: solo }, showing('eval'))),
      ...applied([], planImport([file(day(A3, 2))], { entries: [], config: solo }, showing('eval')))
    ]
    expect([counts(twice, 'eval').trades, counts(twice, 'funded').trades]).toEqual([3, 3])
    for (const given of [file(day(A2, 3)), whole()]) {
      const plan = planImport([given], { entries: twice, config: solo }, showing('funded'))
      expect(plan.counts.joins).toBe(3)
      expect(plan.counts.new).toBe(0)
      const all = applied(twice, plan)
      expect(all).toHaveLength(6)
      expect([counts(all, 'eval'), counts(all, 'funded')]).toEqual([EVALS, FUNDED])
    }
  })

  it('a line whose trade is in the other calendar only says which; one he typed there that is not in it any more says so', () => {
    const first = applied([], planImport([file(day(A1))], { entries: [], config: solo }, showing('eval')))
    const notes = (book: 'eval' | 'funded', entries: readonly Entry[], fills = day(A1)): string[] => planImport([file(fills)], { entries, config: solo }, showing(book)).entries.map((item) => item.line.note)
    expect(notes('funded', first)).toEqual(['Already here, in Eval', 'Already here, in Eval', 'Already here, in Eval'])
    expect(notes('eval', first)).toEqual(['Already here', 'Already here', 'Already here'])
    expect(notes('funded', [])).toEqual(['New, in Eval', 'New, in Eval', 'New, in Eval'])
    expect(notes('funded', [typed()])[0]).toBe('Adds numbers to your 9:38 MES long, in Eval')
    expect(notes('eval', [typed()])[0]).toBe('Adds numbers to your 9:38 MES long')
    // Typed with Funded showing, and taken on an evaluation: the file knows.
    expect(notes('eval', [typed({ book: 'funded', said: { at: NOW, via: 'typed' } })])[0]).toBe('Confirms what you told Q: your 9:38 MES long, now in Eval')
    expect(notes('funded', [typed({ book: 'funded' })])[0]).toBe('Adds numbers to your 9:38 MES long, now in Eval')
    // On both, it stays where he typed it, and is in the other too: nothing to say.
    expect(notes('funded', [typed({ book: 'funded' })], [...day(A1), ...day(A3, 1)])[0]).toBe('Adds numbers to your 9:38 MES long')
    expect(notes('eval', first, day(A3, 1))[0]).toBe('Adds PA 1’s numbers')
  })

  it('what he typed becomes the trade in every calendar an account of it is in, with his words on it once', () => {
    for (const book of ['eval', 'funded'] as const) {
      const his = typed(book === 'funded' ? { book } : {})
      const [first] = planImport([whole()], { entries: [his], config: solo }, showing(book)).entries
      expect([first!.action, first!.entryId, first!.data.rawText], book).toEqual(['fills', his.id, 'swept london low, felt calm'])
      expect(first!.data.legs.map((l) => legBook(l, first!.data)), book).toEqual(['eval', 'eval', 'funded'])
    }
  })

  it('typed in both calendars: the file’s fill goes to the one in its account’s calendar, the one showing when it has both, and nothing is taken for a tie', () => {
    const inEval = typed()
    const inFunded = typed({ book: 'funded' })
    const cases: Array<[FileFill[], 'eval' | 'funded', string]> = [[day(), 'eval', inEval.id], [day(), 'funded', inEval.id], [day(A3), 'eval', inFunded.id], [[...day(), ...day(A3, 1)], 'eval', inEval.id], [[...day(), ...day(A3, 1)], 'funded', inFunded.id]]
    for (const [fills, book, id] of cases) {
      const plan = planImport([file(fills)], { entries: [inEval, inFunded], config: solo }, showing(book))
      expect(plan.entries.map((item) => [item.action, item.entryId]), book).toEqual([['fills', id], ['new', null], ['new', null]])
      expect(plan.warnings, book).toEqual([])
    }
    // Two in its own calendar are still never guessed between, whatever the other one holds.
    const tie = planImport([file(day(A3))], { entries: [inEval, typed({ entryMin: 577, book: 'funded' }), typed({ entryMin: 579, book: 'funded' })], config: solo }, showing('funded'))
    expect(tie.entries.map((item) => item.action)).toEqual(['new', 'new', 'new'])
    expect(tie.warnings).toEqual(['9:38 MES long could be more than one of your entries (9:37 MES long, 9:39 MES long): it comes in as a new entry.'])
  })

  it('a trade typed only in the other calendar is still that trade, with another one of its side typed in the calendar showing', () => {
    // 9:38 in Eval; 10:40 (the file's other long) in Funded, which is showing.
    const early = typed()
    const late = typed({ entryMin: 10 * 60 + 40, book: 'funded', rawText: 'second try' })
    const plan = planImport([file(day())], { entries: [early, late], config: solo }, showing('funded'))
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', early.id], ['new', null], ['fills', late.id]])
    // And with that other one at a time no trade of the file has.
    const off = typed({ entryMin: 13 * 60, book: 'funded', rawText: 'second try' })
    expect(planImport([file(day())], { entries: [early, off], config: solo }, showing('funded')).entries.map((item) => [item.action, item.entryId])).toEqual([['fills', early.id], ['new', null], ['new', null]])
  })

  it('an evaluation’s trade and the funded account’s own one a minute later, typed in their calendars: each gets its own', () => {
    // Not copies: opened two minutes apart. The times he typed are both nearer the funded one.
    const evals = [fill(at(8, 0), 'buy', 1, 7380), fill(at(27, 0), 'sell', 1, 7408)]
    const own = [fill(at(10, 0), 'buy', 1, 7381, { account: A3 }), fill(at(28, 0), 'sell', 1, 7409, { account: A3 })]
    const inEval = typed({ entryMin: 9 * 60 + 40 })
    const inFunded = typed({ entryMin: 9 * 60 + 40, book: 'funded', rawText: 'the funded one' })
    for (const book of ['eval', 'funded'] as const) {
      const plan = planImport([file([...evals, ...own])], { entries: [inEval, inFunded], config: solo }, showing(book))
      expect(plan.entries.map((item) => [item.action, item.entryId, item.data.legs.map((l) => l.accountId)]), book).toEqual([['fills', inEval.id, ['acct-eval-1']], ['fills', inFunded.id, ['acct-pa-1']]])
      expect(plan.warnings, book).toEqual([])
    }
  })

  it('a price in the other calendar does not outweigh a time in the trade’s own', () => {
    const priced = typed({ entryPrice: 738000, entryMin: null })
    const timed = typed({ book: 'funded' })
    const actions = (fills: FileFill[], book: 'eval' | 'funded'): unknown[] => planImport([file(fills)], { entries: [priced, timed], config: solo }, showing(book)).entries.map((item) => [item.action, item.entryId])
    expect(actions(day(A3), 'eval')).toEqual([['fills', timed.id], ['new', null], ['new', null]])
    expect(actions([...day(), ...day(A3, 1)], 'funded')).toEqual([['fills', timed.id], ['new', null], ['new', null]])
    expect(actions([...day(), ...day(A3, 1)], 'eval')).toEqual([['fills', priced.id], ['new', null], ['new', null]])
    expect(actions(day(), 'funded')).toEqual([['fills', priced.id], ['new', null], ['new', null]])
  })

  it('a trade with no time is weighed against the trades of its own calendar only', () => {
    // The Eval calendar holds the evaluation's one short already; he typed the funded account's own one without a time.
    const first = applied([], planImport([file(day(A1))], { entries: [], config: solo }, showing('eval')))
    const short = typed({ direction: 'short', entryMin: null, book: 'funded', rawText: 'faded the high' })
    const own = [fill(at(50), 'sell', 1, 7410, { account: A3 }), fill(at(55), 'buy', 1, 7405, { account: A3 })]
    const plan = planImport([file([...day(A1), ...own])], { entries: [...first, short], config: solo }, showing('funded'))
    expect(plan.entries.filter((item) => item.action === 'fills').map((item) => [item.entryId, item.data.legs.map((l) => l.accountId)])).toEqual([[short.id, ['acct-pa-1']]])
    expect(plan.counts).toMatchObject({ same: 3, new: 0, fills: 1 })
  })

  it('an account left out brings no trade, no leg, no accounts to his other trades; its row stays, and its part comes in the next time', () => {
    const copying = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
    const byHand = typed({ entryMin: 13 * 60, entryPrice: 736500, exitPrice: 736600, legs: [] })
    const plan = planImport([whole()], { entries: [byHand], config: copying }, showing('eval', { without: new Set([` ${A3.toLowerCase()} `]) }))
    expect(plan.counts).toMatchObject({ new: 3, joins: 0 })
    // PA 1 is in his copy group: left out, it is not put back as a copy either.
    for (const item of plan.entries) expect(item.data.legs.map((l) => l.accountId)).toEqual(['acct-eval-1', 'acct-eval-2'])
    expect(plan.alongside.map((item) => item.data.legs.map((l) => l.accountId))).toEqual([['acct-eval-1', 'acct-eval-2']])
    // Its row stays, as the file has it.
    expect(plan.accounts.map((item) => [item.name, item.trades])).toEqual([[A1, 3], [A2, 3], [A3, 3]])
    expect(plan.totals.map((item) => [item.account, item.grossCents])).toEqual([[A1, 11875], [A2, 11875], [A3, 11875]])
    // Then the same file whole: the funded account's part comes in, in Funded, and the evaluations' trades are as they were.
    const all = applied([byHand], plan)
    const second = planImport([whole()], { entries: all, config: solo }, showing('funded'))
    expect(second.counts).toEqual({ new: 0, fills: 0, joins: 3, refresh: 0, same: 0 })
    const after = applied(all, second).filter((item) => item.data.imported)
    expect([counts(after, 'eval'), counts(after, 'funded')]).toEqual([EVALS, FUNDED])
  })

  it('a file of one account copied to the others: each copy in the calendar of its account', () => {
    const copying = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
    const plan = planImport([file(day())], { entries: [], config: copying }, showing('eval'))
    for (const item of plan.entries) expect(item.data.legs.map((l) => [l.accountId, legBook(l, item.data)])).toEqual([['acct-eval-1', 'eval'], ['acct-pa-1', 'funded']])
  })
})

describe('what a platform’s own name says of the account', () => {
  it('only when it says it plainly', () => {
    const names: Array<[string, ReturnType<typeof kindInName>]> = [
      ['PA-APEX-000000-04', 'funded'],
      ['pa 000000 04', 'funded'],
      ['Funded 50K #2', 'funded'],
      ['XFA-000000', 'funded'],
      ['50K-EVAL-000000', 'evaluation'],
      ['Combine 000000', 'evaluation'],
      ['CHALLENGE_000000', 'evaluation'],
      ['APEX-000000-01', null],
      ['000000', null],
      ['', null],
      // Letters that only happen to be in a word.
      ['PALM-000000', null],
      ['MEDIEVAL-000000', null],
      // Both: it says neither.
      ['EVAL-TO-FUNDED-000000', null]
    ]
    for (const [name, kind] of names) expect(kindInName(name), name).toBe(kind)
  })

  it('PA before the name his other accounts have, written as one word', () => {
    expect(kindInName('PAAPEX000000004', ['APEX000000001', 'APEX000000002'])).toBe('funded')
    expect(kindInName('PAAPEX000000004', ['OTHER000000001'])).toBeNull()
    expect(kindInName('PAAPEX000000004')).toBeNull()
  })
})

describe('an import after the first', () => {
  it('brings a stop from the Orders report to an entry the Fills report made, without touching one he typed since', () => {
    const made = config((c) => (c.profile.usualStop = { sp: 1000, nq: null }))
    const orders: FileOrder[] = [
      { id: '102', account: A1, contract: 'MESZ6', side: 'sell', type: 'stop', qty: 1, limit: null, stop: p(7371), status: 'canceled', placedAt: at(8, 7), filledAt: null, filledQty: 0, avgFill: null, text: '' },
      { id: '103', account: A1, contract: 'MESZ6', side: 'sell', type: 'limit', qty: 1, limit: p(7408), stop: null, status: 'filled', placedAt: at(8, 7), filledAt: at(27, 12), filledQty: 1, avgFill: p(7408), text: '' }
    ]
    const entries = applied([], planImport([file(day())], { entries: [], config: made }, options()))
    expect(entries[0]!.data).toMatchObject({ stopPrice: null, stopDistance: 1000 })
    const asOrders = (): ParsedFile => file(day().map((f) => ({ ...f, fillId: null })), orders, 'orders')
    const again = planImport([asOrders()], { entries, config: made }, options())
    expect(again.entries.map((e) => e.action)).toEqual(['refresh', 'same', 'same'])
    expect(again.entries[0]!.data).toMatchObject({ stopPrice: 737100, targetPrice: 740800, stopDistance: null, origins: {} })
    // A stop he typed in the meantime is his.
    const typedStop = [{ ...entries[0]!, data: { ...entries[0]!.data, stopPrice: 737500, stopDistance: null, origins: {} } }, ...entries.slice(1)]
    const kept = planImport([asOrders()], { entries: typedStop, config: made }, options())
    expect(kept.entries[0]!.data).toMatchObject({ stopPrice: 737500, targetPrice: 740800 })
  })

  it('does not rewrite old trades when "my usual stop" changes', () => {
    const made = config((c) => (c.profile.usualStop = { sp: 1000, nq: null }))
    const entries = applied([], planImport([file(day())], { entries: [], config: made }, options()))
    const changed = config((c) => (c.profile.usualStop = { sp: 800, nq: null }))
    const again = planImport([file(day())], { entries, config: changed }, options())
    expect(again.counts.same).toBe(3)
    expect(again.entries[0]!.data.stopDistance).toBe(1000)
  })

  it('says once that a file does not name its account, unless another file names the only one there is', () => {
    const report = (): ParsedFile => {
      const pair = (buy: number, sell: number, minute: number) => ({ account: null, contract: 'MESZ6', qty: 1, buy: p(buy), sell: p(sell), boughtAt: at(minute), soldAt: at(minute + 4), pnlCents: null })
      return { ...file([], [], 'performance'), pairs: [pair(7380, 7384, 1), pair(7390, 7392, 20)] }
    }
    const alone = planImport([report()], { entries: [], config: config() }, options())
    expect(alone.entries).toHaveLength(2)
    expect(alone.warnings).toEqual(['One file does not say which account it is from: its trades are on an account not named yet.'])
    const beside = planImport([report(), file([fill(at(60), 'buy', 1, 25_200, { contract: 'MNQZ6' }), fill(at(62), 'sell', 1, 25_210, { contract: 'MNQZ6' })])], { entries: [], config: config() }, options())
    expect(beside.entries.map((item) => item.data.imported!.trades.map((trade) => trade.account))).toEqual([[A1], [A1], [A1]])
    expect(beside.warnings).toEqual([])
  })

  it('passes a file’s own warnings on, with its name', () => {
    const plan = planImport([file(day(), [], 'fills', ['row 14: no price'])], { entries: [], config: config() }, options())
    expect(plan.warnings).toEqual(['fills.csv: row 14: no price'])
  })

  it('plans 500 trades against a full journal in well under a second', () => {
    const fills: FileFill[] = []
    for (let i = 0; i < 500; i++) {
      fills.push(fill(at(i * 3, 1), i % 2 ? 'buy' : 'sell', 1, 7300 + (i % 40) * 0.25))
      fills.push(fill(at(i * 3 + 1), i % 2 ? 'sell' : 'buy', 1, 7300 + (i % 37) * 0.25))
    }
    const made = config((c) => (c.importing = { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] }))
    const first = planImport([file(fills)], { entries: [], config: made }, options())
    expect(first.counts.new).toBe(500)
    const entries = applied([], first)
    const started = performance.now()
    const again = planImport([file(fills)], { entries, config: made }, options())
    const took = performance.now() - started
    expect(again.counts.same).toBe(500)
    expect(took).toBeLessThan(within(1000))
  })
})

describe('the two moments of a trade', () => {
  it('pairs a Chicago Sunday 17:xx fill with a Monday note, preserving seconds and legacy day keys', () => {
    const chicago = config((made) => { made.profile.timeZone = 'America/Chicago' })
    const tIn = Date.parse('2026-11-29T23:12:38Z')
    const tOut = Date.parse('2026-11-29T23:20:12Z')
    const report = file([fill(tIn, 'buy', 1, 7380), fill(tOut, 'sell', 1, 7381)])
    const note = entry({ day: '2026-11-30', instrument: 'MES', entryMin: 17 * 60 + 12 })
    const plan = planImport([report], { entries: [note], config: chicago }, options())
    expect(plan.entries[0]).toMatchObject({ action: 'fills', entryId: note.id, day: '2026-11-30' })
    expect(momentsOf(plan.entries[0]!.data, 'US/Central')).toEqual({ tIn, tOut })

    // The old boundary filed this same fill under Friday. It must not become a duplicate or a refresh.
    const legacy = entry({ ...plan.entries[0]!.data, day: '2026-11-27' })
    const again = planImport([report], { entries: [legacy], config: chicago }, options())
    expect(again.entries).toHaveLength(1)
    expect(again.entries[0]).toMatchObject({ action: 'same', entryId: legacy.id, day: '2026-11-27' })
    expect(again.entries[0]!.data).toBe(legacy.data)
    expect(momentsOf(legacy.data, 'America/Chicago')).toEqual({ tIn, tOut })
    const friday = entry({ day: '2026-11-27', entryMin: 510 })
    expect(compareWhen(legacy, friday, 'America/Chicago')).toBeGreaterThan(0)
  })

  it('are the file’s own, to the second, when it was imported', () => {
    const [trade] = tradesOf([fill(at(8, 7), 'buy', 1, 7380), fill(at(27, 12), 'sell', 1, 7408)]) as [FileTrade]
    const data = entryFromTrades([trade], config(), options())
    expect(momentsOf(data, NY)).toEqual({ tIn: at(8, 7), tOut: at(27, 12) })
    expect(momentsOf({ ...data, imported: { ...data.imported!, tOut: null } }, NY)).toEqual({ tIn: at(8, 7), tOut: null })
  })

  it('come from the day and the clock minutes he gave otherwise', () => {
    expect(momentsOf(blankData({ day: DAY, entryMin: 578, exitMin: 597 }), NY)).toEqual({ tIn: at(8), tOut: at(27) })
    expect(momentsOf(blankData({ day: DAY, entryMin: 578 }), NY)).toEqual({ tIn: at(8), tOut: null })
    // The same wall clock in Chicago is an hour later.
    expect(momentsOf(blankData({ day: DAY, entryMin: 578 }), 'America/Chicago')).toEqual({ tIn: at(68), tOut: null })
    // Minutes from 18:00 on are the evening before.
    expect(momentsOf(blankData({ day: DAY, entryMin: 19 * 60 }), NY)).toEqual({ tIn: Date.UTC(2026, 11, 1, 0, 0), tOut: null })
  })

  it('put an Out before the In on the next day', () => {
    // In at 16:55, out at 18:05: held across the roll of the trading day.
    expect(momentsOf(blankData({ day: DAY, entryMin: 16 * 60 + 55, exitMin: 18 * 60 + 5 }), NY)).toEqual({ tIn: Date.UTC(2026, 11, 1, 21, 55), tOut: Date.UTC(2026, 11, 1, 23, 5) })
  })

  it('are null without a time in, and for a time the app only guessed', () => {
    expect(momentsOf(blankData({ day: DAY }), NY)).toBeNull()
    expect(momentsOf(blankData({ day: DAY, exitMin: 600 }), NY)).toBeNull()
    expect(momentsOf(blankData({ day: DAY, entryMin: 578, origins: { entryMin: { from: 'default' } } }), NY)).toBeNull()
  })

  it('take a run’s window', () => {
    expect(momentsOf(blankData({ day: DAY, kind: 'run', windowStartMin: 570, windowEndMin: 630 }), NY)).toEqual({ tIn: at(0), tOut: at(60) })
  })
})

describe('merging by hand', () => {
  it('gives back the entry as it is when there is nothing to merge', () => {
    const data = blankData({ rawText: 'x' })
    expect(mergeTrades(data, [], config(), options())).toBe(data)
  })
})
