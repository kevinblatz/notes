/**
 * Orders filled in several pieces (docs/trade-journal/DAY.md 4.1). The file has one row for such an
 * order: `fillPrice` is the average of its pieces, finer than any tick, and `fillSize` is the size of
 * one piece, not what the order filled. The money must be the pieces' own, to the cent, without a
 * piece being made up; and where a row cannot be read, no trade may come out wrong because of it.
 * Made-up accounts, prices and times only.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { buildTrades, joinPages, newAccountsFor, parseFile, planImport, type FileTrade, type ImportPlan, type ParsedFile } from '@shared/trades/import'
import { entryNet } from '@shared/trades/math'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, JournalConfig } from '@shared/trades/types'
import { csvOf, exported, makeDay, matchFills, random, type MadeDay, type MadeFill, type MakeOptions, type MatchedTrade } from './generated-days'
import { A1, A2 } from './made-files'

const ZONE = 'America/Chicago'
const NOW = Date.UTC(2026, 10, 18, 22, 0)

// ---------------------------------------------------------------- files, cell by cell

const HEADER = 'id,accountName,leaderOrderId,symbol,side,type,price,stopPrice,status,quantity,openTime,closingTime,fillTime,fillPrice,fillSize'
interface Cells {
  id: string
  side: 'long' | 'short'
  qty: number | string
  /** "14:35:00", or with its day "2026-11-17 23:35:00". */
  at: string
  /** The fill price as the file writes it. */
  fill: string
  /** `fillSize`; the whole order when left out. */
  size?: number
  type?: string
  open?: string
  price?: string
  stop?: string
  status?: string
  account?: string
  symbol?: string
}
const moment = (clock: string): string => (clock === '' || clock.includes(' ') ? clock : `2026-11-18 ${clock}`)
function line(cells: Cells): string {
  const { id, side, qty, at, fill, size = qty, type = 'market', open = at, price = fill, stop = '0', status = 'Filled', account = A1, symbol = 'MESZ6' } = cells
  return [id, account, '', symbol, side, type, price, stop, status, qty, moment(open), moment(at), status === 'Filled' || Number(size) > 0 ? moment(at) : '', fill, size].join(',')
}
const textOf = (rows: readonly string[]): string => [HEADER, ...rows].join('\n')
function read(text: string, name = 'orders_history.csv'): ParsedFile {
  const parsed = parseFile(text, { name, zone: ZONE })
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed
}
const file = (...cells: Cells[]): ParsedFile => read(textOf(cells.map(line)))
const said = (trade: FileTrade): string => `${trade.account.slice(-2)} ${trade.direction} ${trade.qty} ${trade.tOut === null ? 'open' : (trade.grossCents ?? 0) / 100}`

/** The pieces of one order: contracts, and the price in ticks of a quarter point. */
type Pieces = Array<[number, number]>
const contractsIn = (pieces: Pieces): number => pieces.reduce((sum, [qty]) => sum + qty, 0)
const ticksIn = (pieces: Pieces): number => pieces.reduce((sum, [qty, ticks]) => sum + qty * ticks, 0)
const ticks = (price: number): number => price * 4

/** Their average as a file writes it: with `digits` decimals, the last one rounded or the rest cut off. Whole numbers all the way. */
function average(pieces: Pieces, digits: number, cut = false): string {
  const num = BigInt(ticksIn(pieces)) * 10n ** BigInt(digits)
  const den = BigInt(contractsIn(pieces)) * 4n
  const scaled = String(cut ? num / den : (2n * num + den) / (2n * den)).padStart(digits + 1, '0')
  return `${scaled.slice(0, -digits)}.${scaled.slice(-digits)}`
}

describe('the average of several pieces is worth exactly what the pieces were', () => {
  it('2 at 6901.75 and 7 at 6902.75, bought at 6890.25: 9 contracts, to the cent, on both accounts, whatever fillSize says', () => {
    const got = file(
      { id: '4', side: 'short', qty: 9, at: '13:05:41', open: '07:12:20', type: 'stop', stop: '6903', fill: '6902.527777778', size: 2, account: A2 },
      { id: '3', side: 'short', qty: 9, at: '13:05:41', open: '07:12:20', type: 'stop', stop: '6903', fill: '6902.527777778', size: 2 },
      { id: '2', side: 'long', qty: 9, at: '07:12:00', fill: '6890.25', account: A2 },
      { id: '1', side: 'long', qty: 9, at: '07:12:00', fill: '6890.25' }
    )
    expect([got.skipped, got.warnings]).toEqual([0, []])
    expect(got.fills.map((fill) => fill.qty)).toEqual([9, 9, 9, 9])
    const trades = buildTrades([got])
    // (2 × 6901.75 + 7 × 6902.75 - 9 × 6890.25) × $5
    expect(trades.map((trade) => [said(trade), trade.warnings])).toEqual([
      ['01 long 9 552.5', []],
      ['02 long 9 552.5', []]
    ])
    // Shown to the nearest 1/10,000, never moved to a tick; one exit, not two made up from it.
    expect(trades[0]).toMatchObject({ entry: 68_902_500, exit: 69_025_278, exitBy: 'stop' })
    expect(trades[0]!.fills).toHaveLength(2)
  })

  it('an entry and a stop that both filled in pieces, with one piece in fillSize: 4 of 9 and 8 of 9', () => {
    const bought: Pieces = [[4, ticks(6899.25)], [5, ticks(6900)]]
    const sold: Pieces = [[1, ticks(6904.5)], [8, ticks(6904.75)]]
    expect([average(bought, 9), average(sold, 9)]).toEqual(['6899.666666667', '6904.722222222'])
    const trades = buildTrades([
      file({ id: '1', side: 'long', qty: 9, at: '14:35:00', fill: average(bought, 9), size: 4 }, { id: '2', side: 'short', qty: 9, at: '14:41:00', type: 'stop', stop: '6904.75', fill: average(sold, 9), size: 8 })
    ])
    expect(trades.map((trade) => trade.grossCents)).toEqual([(ticksIn(sold) - ticksIn(bought)) * 125])
    expect(trades.map((trade) => trade.warnings)).toEqual([[]])
  })

  it('4,000 made-up round trips of 2 to 60 contracts over up to nine ticks, written with 4 to 14 decimals, rounded or cut off', () => {
    const next = random(20261118)
    const int = (low: number, high: number): number => low + Math.floor(next() * (high - low + 1))
    const pieces = (qty: number, around: number): Pieces => {
      const out: Pieces = []
      for (let left = qty; left > 0; ) {
        const part = int(1, left)
        out.push([part, around + int(-4, 4)])
        left -= part
      }
      return out
    }
    let fine = 0
    for (let batch = 0; batch < 160; batch++) {
      const cells: Cells[] = []
      const truth: Array<{ cents: number; qty: number; direction: string }> = []
      const mnq = batch % 4 === 3
      const base = mnq ? ticks(25_000) : ticks(6900)
      for (let trade = 0; trade < 25; trade++) {
        const qty = int(2, 60)
        const long = next() < 0.5
        const opened = pieces(qty, base + int(-200, 200))
        const ended = pieces(qty, base + int(-200, 200))
        // With only four decimals a cut-off average is no nearest one any more: those are rounded.
        const digits = int(4, 14)
        const cut = digits > 4 && next() < 0.5
        const clock = (second: number): string => new Date(Date.UTC(2026, 10, 18, 14, 0, trade * 60 + second)).toISOString().slice(11, 19)
        const symbol = mnq ? 'MNQZ6' : 'MESZ6'
        const [fillIn, fillOut] = [average(opened, digits, cut), average(ended, digits, cut)]
        if (/\d{5}$/.test(fillIn.split('.')[1]!.replace(/0+$/, ''))) fine++
        cells.push({ id: `${batch}-${trade}-a`, side: long ? 'long' : 'short', qty, at: clock(0), fill: fillIn, size: opened[opened.length - 1]![0], symbol })
        cells.push({ id: `${batch}-${trade}-b`, side: long ? 'short' : 'long', qty, at: clock(30), fill: fillOut, size: ended[ended.length - 1]![0], symbol })
        truth.push({ cents: (ticksIn(ended) - ticksIn(opened)) * (long ? 1 : -1) * (mnq ? 50 : 125), qty, direction: long ? 'long' : 'short' })
      }
      const got = file(...cells)
      expect(got.warnings, `batch ${batch}`).toEqual([])
      const trades = buildTrades([got])
      expect(trades.map((trade) => ({ cents: trade.grossCents, qty: trade.qty, direction: trade.direction })), `batch ${batch}`).toEqual(truth)
      expect(trades.flatMap((trade) => trade.warnings), `batch ${batch}`).toEqual([])
    }
    // Enough of them were finer than the four decimals a price is held in.
    expect(fine).toBeGreaterThan(2000)
  })

  it('an average the platform worked out again at every piece, rounded each time, still gives the exact cent', () => {
    const next = random(77)
    for (let round = 0; round < 300; round++) {
      const qty = 2 + Math.floor(next() * 59)
      const pieces: Pieces = Array.from({ length: qty }, () => [1, ticks(6900) + Math.floor(next() * 9) - 4])
      let running = 0
      pieces.forEach(([, at], index) => (running = Number(((running * index + at / 4) / (index + 1)).toFixed(9))))
      const got = file({ id: '1', side: 'long', qty, at: '14:35:00', fill: String(running), size: 1 }, { id: '2', side: 'short', qty, at: '14:41:00', fill: '6910' })
      expect(buildTrades([got]).map((trade) => trade.grossCents), `${qty} at ${running}`).toEqual([(qty * ticks(6910) - ticksIn(pieces)) * 125])
    }
  })

  it('reaches the journal as the same money: on the entry, on each account, on the trading day it was opened', () => {
    // Opened at 5:42 PM the evening before: the next trading day.
    const bought: Pieces = [[4, ticks(6890.25)], [3, ticks(6890.5)]]
    const sold: Pieces = [[2, ticks(6901.75)], [5, ticks(6902.75)]]
    const rows = [A1, A2].flatMap((account, at): Cells[] => [
      { id: `${at}1`, side: 'long', qty: 7, at: '2026-11-17 23:42:00', fill: average(bought, 9), size: 3, account },
      { id: `${at}2`, side: 'short', qty: 7, at: '13:05:41', fill: average(sold, 9), size: 5, account }
    ])
    const setup = config([A1, A2])
    const journal = applied([], plan([file(...rows)], [], setup))
    const cents = (ticksIn(sold) - ticksIn(bought)) * 125
    expect(journal.map(({ data }) => [data.day, data.contracts, data.legs.map((leg) => leg.netCents)])).toEqual([['2026-11-18', 7, [cents, cents]]])
    expect(entryNet(journal[0]!.data, { config: setup }).cents).toBe(2 * cents)
  })
})

// ---------------------------------------------------------------- whole made-up days

/** A day whose orders filled in pieces near their price: the rows then hold averages and one piece's size, and the fills are what really happened. */
function inPieces(day: MadeDay, seed: number): MadeDay {
  const next = random(seed * 7919)
  const int = (low: number, high: number): number => low + Math.floor(next() * (high - low + 1))
  const real = new Map<string, MadeFill[]>()
  const orders = day.orders.map((order) => {
    if (!order.fill || order.qty < 2 || next() < 0.2) return order
    const parts: Pieces = []
    for (let left = order.qty; left > 0; ) {
      const part = int(1, left)
      parts.push([part, ticks(order.fill.price) + int(-3, 3)])
      left -= part
    }
    const { id, account, symbol, root, side } = order
    real.set(id, parts.map(([qty, at]) => ({ id, account, symbol, root, side, qty, price: at / 4, at: order.fill!.at })))
    return { ...order, piece: parts[parts.length - 1]![0], fill: { at: order.fill.at, price: Number(average(parts, next() < 0.5 ? 9 : 12)) } }
  })
  return { orders, fills: day.fills.flatMap((fill) => real.get(fill.id) ?? [fill]) }
}
const face = (account: string, contract: string, direction: string, qty: number, tIn: number, tOut: number | null, entry: number, exit: number | null, cents: number | null): string =>
  [account, contract, direction, qty, new Date(tIn).toISOString().slice(11, 19), tOut === null ? 'open' : new Date(tOut).toISOString().slice(11, 19), entry, exit, cents].join(' ')
const mine = (trade: MatchedTrade): string => face(trade.account, trade.symbol, trade.direction, trade.qty, trade.tIn, trade.tOut, trade.entry, trade.exit, trade.cents)
const theirs = (trade: FileTrade): string => face(trade.account, trade.contract, trade.direction, trade.qty, trade.tIn, trade.tOut, trade.entry, trade.exit, trade.grossCents)

const KINDS: Array<[string, (seed: number) => MakeOptions]> = [
  ['brackets, two accounts', (seed) => ({ seed, style: 'bracket', accounts: 2, flips: 0 })],
  ['adds and parts taken off', (seed) => ({ seed, style: 'mixed', trades: 5, adds: 0.8, partials: 0.8, flips: 0 })],
  ['two contracts, one trade still open', (seed) => ({ seed, style: 'mixed', symbols: ['MESZ6', 'MNQZ6'], open: true, flips: 0 })]
]

describe('days of orders filled in pieces', () => {
  for (const [name, make] of KINDS) {
    it(`${name}: 200 days agree with the other matcher on every trade, price and cent`, () => {
      for (let seed = 1; seed <= 200; seed++) {
        const day = inPieces(makeDay(make(seed)), seed)
        const orders = exported(day.orders, seed)
        if (orders.length === 100) continue
        const got = read(csvOf(orders))
        expect(got.skipped, `day ${seed}`).toBe(0)
        expect(buildTrades([got]).map(theirs), `day ${seed}`).toEqual(matchFills(day.fills).map(mine))
      }
    }, 60_000)
  }

  it('one filled row that cannot be read, anywhere in 600 days: no trade comes out wrong, every other account and everything before it is there', () => {
    let kept = 0
    let lost = 0
    for (let seed = 1; seed <= 600; seed++) {
      const day = inPieces(makeDay({ seed, style: 'mixed', accounts: 2, trades: 5, adds: 0.4, partials: 0.4, flips: 0 }), seed)
      const orders = exported(day.orders, seed)
      const filled = orders.filter((order) => order.fill)
      const broken = filled[seed % filled.length]!
      // An average of another number of contracts, or no price at all.
      const bad = seed % 3 === 0 ? 'n/a' : `${Math.floor(broken.fill!.price)}.${seed % 3 === 1 ? '123456789' : '98765'}`
      const got = read(csvOf(orders.map((order) => (order === broken ? { ...order, fill: { at: order.fill!.at, price: bad as unknown as number } } : order))))
      expect(got.skipped, `day ${seed}`).toBe(1)
      expect(got.completeFrom, `day ${seed}: ${got.warnings.join(' | ')}`).toBeNull()
      const truth = matchFills(day.fills)
      const trades = buildTrades([got]).filter((trade) => trade.tOut !== null)
      const real = new Set(truth.map(mine))
      expect(trades.map(theirs).filter((trade) => !real.has(trade)), `day ${seed}: a trade that never happened`).toEqual([])
      const sure = truth.filter((trade) => trade.account !== broken.account || (trade.tOut !== null && trade.tOut < broken.fill!.at))
      const there = new Set(trades.map(theirs))
      expect(sure.map(mine).filter((trade) => !there.has(trade)), `day ${seed}: a trade that was left out for nothing`).toEqual([])
      kept += trades.length
      lost += truth.length - trades.length
    }
    expect(kept).toBeGreaterThan(3000)
    expect(lost).toBeGreaterThan(500)
  }, 60_000)
})

// ---------------------------------------------------------------- how many contracts a price is of

describe('a price that is not one of the contracts the row names', () => {
  const before: Cells[] = [{ id: '1', side: 'long', qty: 2, at: '14:31:00', fill: '6900' }, { id: '2', side: 'short', qty: 2, at: '14:33:00', fill: '6905' }]
  const other: Cells[] = [{ id: '21', side: 'long', qty: 2, at: '14:50:00', fill: '6900', account: A2 }, { id: '22', side: 'short', qty: 2, at: '15:20:00', fill: '6904', account: A2 }]
  // 6910.527777778 is an average of 9 contracts (or 18, 27): never of 5.
  const wrong: Cells = { id: '3', side: 'long', qty: 5, at: '14:40:00', fill: '6910.527777778', size: 5 }
  const after: Cells[] = [{ id: '4', side: 'short', qty: 9, at: '14:45:00', fill: '6912' }, { id: '5', side: 'short', qty: 1, at: '15:00:00', fill: '6912' }, { id: '6', side: 'long', qty: 1, at: '15:10:00', fill: '6900' }]

  it('is left out and named, with that account’s trades from then on; what was over before it and the other account stand', () => {
    const got = file(...before, wrong, ...after, ...other)
    expect(got.skipped).toBe(1)
    expect(buildTrades([got]).map(said)).toEqual(['01 long 2 50', '02 long 2 40'])
    expect(got.warnings).toEqual([
      '1 row could not be read and was left out: row 4 (an average price that does not fit 5 contracts).',
      `${A1}: a filled order (row 4) could not be read, so its MES trades that were open at 8:40 or came later are left out: without it their money would be wrong.`
    ])
  })

  it('an exit that cannot be read is not "still open"', () => {
    const got = file({ id: '1', side: 'long', qty: 5, at: '14:31:00', fill: '6900' }, { ...wrong, side: 'short' }, ...other)
    const done = plan([got], [], config([A1, A2]))
    expect(done.warnings.filter((text) => text.includes('still open'))).toEqual([])
    expect(done.warnings.filter((text) => text.includes('could not be read'))).toHaveLength(2)
    expect(done.entries.map((item) => item.line.grossCents)).toEqual([4000])
  })

  it('the entry it cannot read takes its stop and target with it: the file does not begin inside a trade because of them', () => {
    const got = file(
      ...before,
      wrong,
      { id: '7', side: 'short', qty: 5, at: '14:52:00', open: '14:40:00', type: 'stop', price: '0', stop: '6905', status: 'Canceled', fill: '0', size: 0 },
      { id: '8', side: 'short', qty: 5, at: '14:52:00', open: '14:40:00', type: 'limit', fill: '6915' },
      ...other
    )
    expect([got.completeFrom, got.cut]).toEqual([null, null])
    expect(buildTrades([got]).map(said)).toEqual(['01 long 2 50', '02 long 2 40'])
  })

  it('an order filled with neither a price nor a time counts from when it was placed', () => {
    const got = file(...before, { id: '3', side: 'long', qty: 5, at: '', open: '14:32:00', fill: '0', size: 5 }, ...after)
    expect(buildTrades([got]).filter((trade) => trade.tOut !== null)).toEqual([])
    expect(got.warnings.some((text) => text.includes('open at 8:32'))).toBe(true)
  })
})

describe('a canceled order that filled in part', () => {
  const out: Cells = { id: '2', side: 'short', qty: 3, at: '14:45:00', fill: '6904' }

  it('at one price: read as the file says, and he is told that can be its last piece alone', () => {
    const got = file({ id: '1', side: 'long', qty: 4, at: '14:35:00', type: 'limit', status: 'Canceled', fill: '6900', size: 3 }, out)
    expect(buildTrades([got]).map(said)).toEqual(['01 long 3 60'])
    expect(got.warnings).toEqual([`${A1}: a canceled MES order (row 2) was filled in part. The file says 3 of 4, and that can be its last piece alone: check this trade against the platform.`])
  })

  it('at an average: its digits say whether the size is the whole of it', () => {
    // 6900.083333333 is of 3 contracts: two at 6900 and one at 6900.25.
    const fits = file({ id: '1', side: 'long', qty: 4, at: '14:35:00', type: 'limit', price: '6900.25', status: 'Canceled', fill: '6900.083333333', size: 3 }, out)
    expect(buildTrades([fits]).map(said)).toEqual(['01 long 3 58.75'])
    expect(fits.warnings).toEqual([])
    const last = file({ id: '1', side: 'long', qty: 4, at: '14:35:00', type: 'limit', price: '6900.25', status: 'Canceled', fill: '6900.083333333', size: 1 }, out)
    expect(buildTrades([last])).toEqual([])
    expect(last.warnings[0]).toContain('row 2 (an average price that does not fit 1 contract)')
  })
})

describe('only the cells an order uses can make its row unreadable', () => {
  const bought: Cells = { id: '1', side: 'long', qty: 9, at: '14:35:00', fill: '6900' }

  it('a filled stop whose price cell holds its average again: its level is stopPrice', () => {
    const got = file(bought, { id: '2', side: 'short', qty: 9, at: '14:41:00', open: '14:35:00', type: 'stop', price: '6895.527777778', stop: '6895.75', fill: '6895.527777778', size: 2 })
    expect(got.skipped).toBe(0)
    expect(buildTrades([got])[0]).toMatchObject({ grossCents: -20_125, stop: 68_957_500, exitBy: 'stop' })
  })

  it('a filled limit whose price cell does: no target is made up from it, and the fill counts', () => {
    const got = file(bought, { id: '2', side: 'short', qty: 9, at: '14:41:00', open: '14:35:00', type: 'limit', fill: '6910.527777778', size: 2 })
    expect(buildTrades([got])[0]).toMatchObject({ grossCents: 47_375, target: null })
  })

  it('a stop that never filled, with a number in the price cell it does not use', () => {
    const got = file(bought, { id: '2', side: 'short', qty: 9, at: '14:41:00', fill: '6910' }, { id: '3', side: 'short', qty: 9, at: '14:41:00', open: '14:35:00', type: 'stop', price: '6900.123456789', stop: '6895', status: 'Canceled', fill: '0', size: 0 })
    expect([got.skipped, got.warnings]).toEqual([0, []])
    expect(buildTrades([got])[0]).toMatchObject({ grossCents: 45_000, stop: 68_950_000 })
  })

  it('a level that was never there is still no level: one finer than a price can be is left out and named', () => {
    const got = file(bought, { id: '2', side: 'short', qty: 9, at: '14:41:00', fill: '6910' }, { id: '3', side: 'short', qty: 9, at: '14:41:00', open: '14:35:00', type: 'stop', price: '0', stop: '6895.123456789', status: 'Canceled', fill: '0', size: 0 })
    expect(got.warnings).toEqual(['1 row could not be read and was left out: row 4 (a price that cannot be read exactly).'])
    // It never filled: the trade stands, without a stop.
    expect(buildTrades([got])[0]).toMatchObject({ grossCents: 45_000, stop: null })
  })
})

it('an order that closes one trade and opens the next at an average: both are there, and it says the split is not exact', () => {
  // Sold 8 at an average of 6910.4375 while long 5: which pieces closed the long, the file does not say.
  const got = file({ id: '1', side: 'long', qty: 5, at: '14:35:00', fill: '6900' }, { id: '2', side: 'short', qty: 8, at: '14:41:00', fill: '6910.43750', size: 3 }, { id: '3', side: 'long', qty: 3, at: '14:50:00', fill: '6908' })
  const trades = buildTrades([got])
  expect(trades.map((trade) => [trade.direction, trade.qty])).toEqual([['long', 5], ['short', 3]])
  expect(trades.every((trade) => trade.warnings.some((text) => text.includes('not on MES\'s tick')))).toBe(true)
})

// ---------------------------------------------------------------- the same day again

let made = 0
function config(accounts: readonly string[]): JournalConfig {
  const base = defaultJournalConfig(ZONE, NOW)
  return { ...base, accounts: newAccountsFor(accounts, base, { newId: () => `acct-${++made}` }) }
}
const plan = (files: ParsedFile[], entries: readonly Entry[], setup: JournalConfig): ImportPlan => planImport(files, { entries, config: setup }, { now: NOW, newId: () => `leg-${++made}` })
function applied(entries: readonly Entry[], done: ImportPlan): Entry[] {
  const next = [...entries]
  for (const item of done.entries) {
    const data = sanitizeEntryData(item.data, NOW)
    const at = next.findIndex((entry) => entry.id === item.entryId)
    if (at < 0) next.push({ id: `entry-${++made}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data })
    else next[at] = { ...next[at]!, deletedAt: null, data }
  }
  return next
}
const live = (entries: readonly Entry[]): Entry[] => entries.filter((entry) => entry.deletedAt === null)
const shown = (entries: readonly Entry[]): string[] => live(entries).map(({ data }) => `${data.direction} ${data.contracts} ${data.legs.map((leg) => (leg.netCents ?? 0) / 100).join('/')}`).sort()

describe('a day an older version read without its averages', () => {
  // Long 9 overnight, out at an average; then a short and a long, each with an average on one side. Both accounts.
  const rows = [A1, A2].flatMap((account, at): Cells[] => [
    { id: `${at}1`, side: 'long', qty: 9, at: '07:12:00', fill: '6890.25', account },
    { id: `${at}2`, side: 'short', qty: 9, at: '13:05:41', open: '07:13:00', type: 'stop', stop: '6903', fill: '6902.527777778', size: 2, account },
    { id: `${at}3`, side: 'short', qty: 9, at: '14:35:00', fill: '6905', account },
    { id: `${at}4`, side: 'long', qty: 9, at: '14:41:00', fill: '6907.138888889', size: 5, account },
    { id: `${at}5`, side: 'long', qty: 9, at: '15:02:00', fill: '6900', account },
    { id: `${at}6`, side: 'short', qty: 9, at: '15:09:00', fill: '6903.25', account }
  ])
  const setup = config([A1, A2])
  const now = file(...rows)
  // What the older version made of it: every row with an average left out.
  const then = file(...rows.filter((cells) => !/\.\d{5}/.test(cells.fill)))
  const RIGHT = ['long 9 146.25/146.25', 'long 9 552.5/552.5', 'short 9 -96.25/-96.25']

  it('read whole, the day is its three trades on each account', () => {
    expect(shown(applied([], plan([now], [], setup)))).toEqual(RIGHT)
    // The older reading was another day altogether.
    expect(shown(applied([], plan([then], [], setup)))).not.toEqual(RIGHT)
  })

  it('the same file twice adds nothing', () => {
    const journal = applied([], plan([now], [], setup))
    const twice = plan([now], journal, setup)
    expect(twice.entries.map((item) => item.action)).toEqual(['same', 'same', 'same'])
    expect(shown(applied(journal, twice))).toEqual(RIGHT)
    // Nor do two copies of it dropped together.
    expect(shown(applied([], plan([now, { ...now, name: 'orders_history (1).csv' }], [], setup)))).toEqual(RIGHT)
  })

  it('imported over that wrong day it puts it right: no trade twice, none of the wrong ones left, and his words kept', () => {
    const wrong = applied([], plan([then], [], setup)).map((entry, at) => ({ ...entry, data: { ...entry.data, rawText: `his words ${at + 1}` } }))
    expect(wrong.length).toBeGreaterThan(0)
    const right = applied(wrong, plan([now], wrong, setup))
    expect(shown(right)).toEqual(RIGHT)
    for (const entry of wrong) expect(right.some(({ id, data }) => id === entry.id && data.rawText === entry.data.rawText), entry.data.rawText).toBe(true)
    expect(plan([now], right, setup).entries.map((item) => item.action)).toEqual(['same', 'same', 'same'])
  })

  it('a position still open at the end stays open, and is not imported', () => {
    const open = file(...rows, ...[A1, A2].map((account, at): Cells => ({ id: `${at}7`, side: 'long', qty: 9, at: '15:30:00', fill: '6901.138888889', size: 5, account })))
    const done = plan([open], [], setup)
    expect(done.warnings).toEqual(['1 trade is still open: import again after it closes.'])
    expect(shown(applied([], done))).toEqual(RIGHT)
  })
})

describe('an order one file could not tell and another does', () => {
  const bought: Cells = { id: '1', side: 'long', qty: 9, at: '14:35:00', fill: '6900' }
  // Exported in the very moment it filled: no price and no time yet.
  const early = file(bought, { id: '2', side: 'short', qty: 9, at: '', open: '14:35:00', type: 'stop', stop: '6895', fill: '0', size: 9 })
  const later = file(bought, { id: '2', side: 'short', qty: 9, at: '14:41:00', open: '14:35:00', type: 'stop', stop: '6895', fill: '6894.527777778', size: 2 })

  it('is read from the file that tells it, in either order', () => {
    for (const files of [[early, later], [later, early]]) {
      const [joined] = joinPages(files)
      expect(joined!.holes).toBeUndefined()
      expect(buildTrades(files).map(said)).toEqual(['01 long 9 -246.25'])
    }
  })

  it('and is one missing order, not two, when neither does', () => {
    const [joined] = joinPages([early, { ...early, name: 'again.csv' }])
    expect(joined!.holes).toHaveLength(1)
  })
})

it('a file of 108 orders is whole: nothing says it was cut at 100', () => {
  const rows: Cells[] = Array.from({ length: 54 }, (_, at) => at).flatMap((at): Cells[] => {
    const clock = (second: number): string => new Date(Date.UTC(2026, 10, 18, 14, 0, at * 60 + second)).toISOString().slice(11, 19)
    return [{ id: `${at}a`, side: 'long', qty: 1, at: clock(0), fill: '6900' }, { id: `${at}b`, side: 'short', qty: 1, at: clock(30), fill: '6901' }]
  })
  const got = file(...rows)
  expect([got.rows, got.warnings, buildTrades([got]).length]).toEqual([108, [], 54])
})
