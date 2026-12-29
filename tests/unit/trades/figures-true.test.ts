/**
 * The figures of a day a file brought are the ones he would work out by hand, and each says only
 * what it is: the R of a stop he moved, a win that the fees took back, a fee set after the import,
 * a total in R over half of the trades, a few trades logged as one. The files are made up, row by
 * row as the copier writes them (made-files.ts); figures-agree.test.ts asks the same of generated days.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { buildTrades } from '@shared/trades/import'
import { queryContext, summarize, type QueryContext, type Summary } from '@shared/trades/query'
import { computeOverview } from '@shared/trades/stats'
import type { Entry, EntryData, JournalConfig, Profile } from '@shared/trades/types'
import { dayOf } from '../../../src/renderer/src/trades/calendar/month'
import { cardOf } from '../../../src/renderer/src/trades/day/model'
import { dayLine, rToneOf, shortTally, tallyOf, tradesLine } from '../../../src/renderer/src/trades/format'
import { idBook, readFiles, reviewOf, startingChoices, stepsOf, type Review } from '../../../src/renderer/src/trades/import/flow'
import { rowFacts } from '../../../src/renderer/src/trades/log/facts'
import { A1, A2, file, market, resting, text } from './made-files'

const NOW = Date.UTC(2026, 10, 18, 22, 0, 0)
const TODAY = '2026-11-18'
let next = 0
const newId = (): string => `made-${++next}`

interface Imported {
  entries: Entry[]
  config: JournalConfig
  sheet: Review
  ctx: QueryContext
  summary: Summary
}

const settings = (profile: Partial<Profile> = {}): JournalConfig => {
  const config = defaultJournalConfig('America/Chicago', NOW)
  return { ...config, profile: { ...config.profile, ...profile } }
}

/** The rows dropped on a journal with these settings and trades, and what is in it after. */
function imported(rows: readonly string[], start: JournalConfig = settings(), before: readonly Entry[] = []): Imported {
  const read = readFiles([{ name: 'orders_history_1.csv', text: text(rows) }], 'America/Chicago')
  expect(read.problems).toEqual([])
  const sheet = reviewOf(read.files, { config: start, entries: before }, startingChoices(), { now: NOW, newId, ids: idBook(newId), today: TODAY })
  const steps = stepsOf(sheet, [], TODAY)
  const config = steps.config(start)
  const kept = before.map((entry) => ({ ...entry, data: steps.update.find((item) => item.id === entry.id)?.data ?? entry.data }))
  const entries = [...kept, ...steps.create.map((data): Entry => ({ id: newId(), createdAt: NOW, updatedAt: NOW, revision: 1, deletedAt: null, data }))]
  return { entries, sheet, ...looked(entries, config) }
}

/** The same trades looked at with other settings. */
function looked(entries: readonly Entry[], config: JournalConfig): Pick<Imported, 'config' | 'ctx' | 'summary'> {
  const ctx = queryContext(config, entries, TODAY)
  return { config, ctx, summary: summarize(entries, ctx) }
}
const asked = (made: Imported, profile: Partial<Profile>) => looked(made.entries, { ...made.config, profile: { ...made.config.profile, ...profile } })
const changed = (entry: Entry, patch: Partial<EntryData>): Entry => ({ ...entry, data: { ...entry.data, ...patch } })

/** One long of one contract, in at 6900, out where told, with a stop placed with it. */
const long = (clock: string, out: number, more: string[] = [], account: string = A1): string[] => [market('long', 1, `${clock}:00`, 6900, { account }), market('short', 1, `${clock}:50`, out, { account }), ...more]

describe('a stop he moved is not the risk he took', () => {
  // In at 6900 with a stop 5 points under it, trailed to half a point under, and out 10 points up.
  const trailed = [market('long', 1, '09:00:00', 6900), resting('stop', 'short', 1, 6899.5, '09:00:00', '09:10:00', false, { changed: '09:05:00' }), market('short', 1, '09:10:00', 6910)]

  it('gives no R from where the stop ended (+20R of a 2R trade)', () => {
    const made = imported(trailed)
    const data = made.entries[0]!.data
    expect([data.stopPrice, data.stopDistance]).toEqual([null, null])
    expect(rowFacts(made.entries[0]!, made.ctx).r).toBeNull()
    expect([made.summary.r, made.summary.rTrades, made.summary.trades]).toEqual([0, 0, 1])
    expect(made.summary.net).toBe(5000)
    // Where it ended is kept, for the page of the trade.
    expect(data.imported!.stopMoved).toEqual({ first: null, last: 689_950 })
  })

  it('his usual stop stands in when it is set, and the stop he types is the one that counts', () => {
    const made = imported(trailed, settings({ usualStop: { sp: 500, nq: null } }))
    expect(rowFacts(made.entries[0]!, made.ctx).r).toBe(200)
    const typed = changed(made.entries[0]!, { stopPrice: 689_600, stopDistance: null, origins: {} })
    expect(rowFacts(typed, made.ctx).r).toBe(250)
    // Dropped again, his stays.
    const again = imported(trailed, made.config, [typed])
    expect(rowFacts(again.entries[0]!, again.ctx).r).toBe(250)
  })

  it('the first stop is the risk when the file still tells it: taken back and placed again', () => {
    const replaced = [market('long', 1, '09:00:00', 6900), resting('stop', 'short', 1, 6895, '09:00:00', '09:05:00', false), resting('stop', 'short', 1, 6899.5, '09:05:00', '09:10:00', false), market('short', 1, '09:10:00', 6910)]
    const made = imported(replaced)
    expect(made.entries[0]!.data.stopPrice).toBe(689_500)
    expect(rowFacts(made.entries[0]!, made.ctx).r).toBe(200)
  })

  it('widened and hit is not −1R, and a stop never touched is as it was', () => {
    const widened = [market('long', 1, '09:00:00', 6900), resting('stop', 'short', 1, 6888, '09:00:00', '09:10:00', true, { changed: '09:05:00' })]
    expect(imported(widened).summary.rTrades).toBe(0)
    const still = [market('long', 1, '09:00:00', 6900), resting('stop', 'short', 1, 6895, '09:00:00', '09:10:00', true)]
    const made = imported(still)
    expect([made.summary.r, made.summary.rTrades]).toEqual([-100, 1])
    expect(made.entries[0]!.data.imported!.stopMoved).toBeUndefined()
  })

  it('one stored by an earlier version with the moved stop on it is put right when its file is dropped again', () => {
    const made = imported(trailed)
    const old = changed(made.entries[0]!, { stopPrice: 689_950, imported: { ...made.entries[0]!.data.imported!, stopMoved: undefined } })
    expect(rowFacts(old, made.ctx).r).toBe(2000)
    const again = imported(trailed, made.config, [old])
    expect(again.entries).toHaveLength(1)
    expect(again.entries[0]!.data.stopPrice).toBeNull()
    expect(again.summary.rTrades).toBe(0)
    // And once: a third drop has nothing to do.
    expect(imported(trailed, again.config, again.entries).sheet.count).toBe(0)
  })

  it('the engine says that it was moved, and its levels', () => {
    expect(buildTrades([file(trailed)])[0]).toMatchObject({ stop: null, stopMoved: { first: null, levels: [68_995_000] } })
  })
})

describe('a win is a trade whose shown money is up', () => {
  // One MES: up a tick (+$1.25), up two ticks (+$2.50), up ten points (+$50).
  const rows = [...long('09:00', 6900.25), ...long('10:00', 6900.5), ...long('11:00', 6910)]

  it('what the fees took back is no win, and the sheet, the day, the list and Stats count the same', () => {
    const made = imported(rows, settings({ feePerSide: { MES: 137 } }))
    // $2.74 in fees on each: −$1.49, −$0.24, +$47.26.
    expect(made.entries.map((entry) => cardOf(entry, null, made.ctx).cents).sort((a, b) => a! - b!)).toEqual([-149, -24, 4726])
    const figures = { trades: 3, wins: 1, losses: 0, flats: 2 }
    expect(made.sheet.tally).toEqual(figures)
    expect(tallyOf(made.summary)).toMatchObject(figures)
    const overview = computeOverview(made.entries, made.ctx)
    expect([overview.wins, overview.losses, overview.breakevens, overview.averageWin.n, overview.averageLoss.n]).toEqual([1, 0, 2, 1, 0])
    for (const entry of made.entries) {
      const card = cardOf(entry, null, made.ctx)
      expect(rowFacts(entry, made.ctx).outcome).toBe(card.outcome)
      if (card.cents! < 0) expect(card.outcome).not.toBe('win')
    }
  })

  it('a copy that lost what the leader made is a loss, and its R says so too', () => {
    const stop = (account: string): string => resting('stop', 'short', 1, 6895, '09:00:00', '09:00:50', false, { account })
    // The leader makes a point and the copy, filled late, loses fifty.
    const both = [...long('09:00', 6901, [stop(A1)]), ...long('09:00', 6850, [stop(A2)], A2)]
    const made = imported(both)
    expect(made.entries).toHaveLength(1)
    const facts = rowFacts(made.entries[0]!, made.ctx)
    expect([facts.net.cents, facts.outcome]).toEqual([-24_500, 'loss'])
    expect(facts.r).toBeLessThan(0)
    // On the leader alone it is what the leader did.
    const leader = made.config.accounts.find((account) => account.platformIds!.includes(A1))!
    const alone = queryContext(made.config, made.entries, TODAY, { type: 'accounts', accountIds: [leader.id] })
    expect([rowFacts(made.entries[0]!, alone).net.cents, rowFacts(made.entries[0]!, alone).r]).toEqual([500, 20])
  })

  it('what he set by hand stands, unless the money says the opposite; words never decide it', () => {
    const made = imported(long('11:00', 6910))
    const entry = made.entries[0]!
    const outcome = (patch: Partial<EntryData>): string | null => rowFacts(changed(entry, patch), made.ctx).outcome
    expect(outcome({ outcome: 'breakeven' })).toBe('breakeven')
    expect(outcome({ outcome: 'loss' })).toBe('win')
    expect(outcome({ outcome: 'loss', origins: { outcome: { from: 'words', key: 'outcome:loss' } } })).toBe('win')
  })
})

describe('fees are worked out when the money is read', () => {
  const rows = [...long('09:00', 6910), ...long('10:00', 6890, [], A1), ...long('09:00', 6910, [], A2)]

  it('a fee set, changed or cleared after the import corrects every day at once', () => {
    const made = imported(rows)
    expect([made.summary.net, made.summary.beforeFees]).toEqual([5000, true])
    // Three legs of one contract, in and out: six sides.
    const fee = (cents: number) => asked(made, { feePerSide: { MES: cents } }).summary
    expect([fee(137).net, fee(137).beforeFees]).toEqual([5000 - 6 * 137, false])
    expect(fee(62).net).toBe(5000 - 6 * 62)
    expect(asked(made, { feePerSide: {} }).summary.net).toBe(5000)
    // It is not written down, so an entry stored with one of an earlier version follows the setting too.
    const written = made.entries.map((entry) => changed(entry, { legs: entry.data.legs.map((leg) => ({ ...leg, netCents: leg.netCents! - 274, feesCents: 274, feesFrom: 'setting' as const })) }))
    expect(summarize(written, asked(made, { feePerSide: { MES: 62 } }).ctx).net).toBe(5000 - 6 * 62)
    expect(summarize(written, made.ctx).net).toBe(5000)
    // Dropping the file again under another fee has nothing to change.
    expect(imported(rows, { ...made.config, profile: { ...made.config.profile, feePerSide: { MES: 62 } } }, made.entries).sheet.count).toBe(0)
  })

  it('the fees he typed for a trade stay, through the setting and a second drop of the file', () => {
    const made = imported(rows)
    const own = made.entries.map((entry, index) => (index === 0 ? changed(entry, { legs: entry.data.legs.map((leg) => ({ ...leg, netCents: leg.netCents! - 500, feesCents: 500 })) }) : entry))
    const net = summarize(own, made.ctx).net
    expect(net).toBe(5000 - 500 * own[0]!.data.legs.length)
    const with62 = (entries: readonly Entry[]): number => summarize(entries, asked(made, { feePerSide: { MES: 62 } }).ctx).net
    expect(with62(own)).toBe(net - 62 * 2 * (3 - own[0]!.data.legs.length))
    const again = imported(rows, made.config, own)
    expect(again.summary.net).toBe(net)
    expect(with62(again.entries)).toBe(with62(own))
  })

  it('"before fees" and "some before fees" are each said only when true', () => {
    const mixed = imported([...rows, market('long', 1, '11:00:00', 21000, { symbol: 'MNQZ6' }), market('short', 1, '11:01:00', 21010, { symbol: 'MNQZ6' })])
    const flags = (profile: Partial<Profile>): boolean[] => {
      const { ctx } = asked(mixed, profile)
      const overview = computeOverview(mixed.entries, ctx)
      return [overview.beforeFees, overview.afterFees]
    }
    expect(flags({ feePerSide: {} })).toEqual([true, false])
    expect(flags({ feePerSide: { MES: 62 } })).toEqual([true, true])
    expect(flags({ feePerSide: { MES: 62, MNQ: 62 } })).toEqual([false, true])
  })
})

describe('a total in R over a part of the trades is not the day', () => {
  // A winner whose stop he trailed (no R), and a loser stopped where he said: +$50 and −$25, −1R from one of two.
  const rows = [
    market('long', 1, '09:00:00', 6900),
    resting('stop', 'short', 1, 6905, '09:00:00', '09:10:00', false, { changed: '09:05:00' }),
    market('short', 1, '09:10:00', 6910),
    market('long', 1, '10:00:00', 6900),
    resting('stop', 'short', 1, 6895, '10:00:00', '10:05:00', true)
  ]

  it('takes no colour, says how many of them have R, and the day keeps the colour of its money', () => {
    const made = imported(rows)
    expect([made.summary.net, made.summary.r, made.summary.rTrades, made.summary.trades]).toEqual([2500, -100, 1, 2])
    expect(rToneOf(made.summary)).toBe('flat')
    expect(tradesLine(made.summary, 'r')).toBe('1 of 2 trades have R')
    expect(dayLine(tallyOf(made.summary, 'r'))).toBe('1 of 2 trades have R · 1 W 1 L')
    // In dollars nothing is said of it.
    expect(tradesLine(made.summary)).toBe('2 trades')
    expect(dayOf(TODAY, made.entries, made.ctx).summary.net).toBeGreaterThan(0)
  })

  it('a trade without an R says its points', () => {
    const made = imported(rows)
    const bare = made.entries.map((entry) => rowFacts(entry, made.ctx)).find((facts) => facts.r === null)!
    expect(bare.points).toBe(1000)
  })

  it('with an R on every trade the total has its colour, unless the money went the other way', () => {
    const made = imported(rows, settings({ usualStop: { sp: 500, nq: null } }))
    expect([made.summary.r, made.summary.rTrades]).toEqual([100, 2])
    expect(rToneOf(made.summary)).toBe('gain')
    expect(rToneOf({ ...made.summary, net: -100 })).toBe('flat')
  })
})

describe('a few trades logged as one count as the trades they were', () => {
  const run = (patch: Partial<EntryData>): Entry => {
    const entry = imported(long('09:00', 6910)).entries[0]!
    return changed(entry, { kind: 'run', direction: null, entryPrice: null, exitPrice: null, winners: null, losers: null, breakevens: null, tradeCountMin: null, tradeCountMax: null, ...patch })
  }
  const line = (entry: Entry): string => {
    const summary = summarize([entry], queryContext(settings(), [entry], TODAY))
    return dayLine(tallyOf(summary))
  }

  it('by the number he gave, never fewer than its wins, losses and breakevens', () => {
    expect(line(run({ winners: 1, losers: 2 }))).toBe('3 trades · 1 W 2 L')
    expect(line(run({ tradeCountMin: 5, tradeCountMax: 5, winners: 1, losers: 2 }))).toBe('5 trades · 1 W 2 L')
    expect(line(run({ tradeCountMin: 4, tradeCountMax: 5 }))).toBe('4 trades')
    expect(line(run({ tradeCountMin: 2, tradeCountMax: 2, winners: 1, losers: 2, breakevens: 1 }))).toBe('4 trades · 1 W 2 L 1 BE')
    expect(line(run({}))).toBe('1 trade')
  })

  it('Stats counts them the same, and its average is of the trades', () => {
    const entry = run({ winners: 1, losers: 2 })
    const overview = computeOverview([entry], queryContext(settings(), [entry], TODAY))
    expect([overview.trades, overview.wins, overview.losses]).toEqual([3, 1, 2])
    // +$50 over three trades.
    expect([Math.round(overview.averageTrade.value!), overview.averageTrade.n]).toEqual([1667, 3])
  })
})

describe('wins and losses are written one way', () => {
  it('"2 W 1 L", with "1 BE" only when there is one, and never a zero', () => {
    expect(shortTally({ wins: 2, losses: 1, breakevens: 0 })).toBe('2 W 1 L')
    expect(shortTally({ wins: 2, losses: 1, breakevens: 1 })).toBe('2 W 1 L 1 BE')
    expect(shortTally({ wins: 2, losses: 0, breakevens: 0 })).toBe('2 W')
    expect(shortTally({ wins: 0, losses: 3, breakevens: 0 })).toBe('3 L')
    expect(shortTally({ wins: 0, losses: 0, breakevens: 0 })).toBe('')
  })
})

describe('the largest fall is of the line he sees', () => {
  it('counts a fall inside one day that ended up, from and to that day', () => {
    // +$50, then −$25 and −$25, then +$100: the day is up, and the line fell $50 on the way.
    const made = imported([...long('09:00', 6910), ...long('10:00', 6895), ...long('11:00', 6895), ...long('12:00', 6920)])
    const { drawdown } = computeOverview(made.entries, made.ctx)
    expect([drawdown.value, drawdown.from, drawdown.to]).toEqual([-5000, TODAY, TODAY])
  })
})
