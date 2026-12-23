/**
 * The import against made-up days and an independent matcher (generated-days.ts): on a whole file the
 * two agree on every trade, side, size, price, moment and cent; on a page that is cut at the start
 * the import makes no trade up, and says for which account it left something out.
 */
import { describe, expect, it } from 'vitest'
import { buildTrades, parseFile, type FileTrade, type ParsedFile } from '@shared/trades/import'
import { csvOf, exported, makeDay, matchFills, protectiveOf, type MadeDay, type MadeOrder, type MakeOptions, type MatchedTrade } from './generated-days'

const ZONE = 'America/Chicago'

const parsed = (text: string, name = 'orders_history_1.csv'): ParsedFile => {
  const file = parseFile(text, { name, zone: ZONE })
  if ('error' in file) throw new Error(file.error)
  return file
}
const mine = (trade: MatchedTrade): string => [trade.account, trade.symbol, trade.direction, trade.qty, new Date(trade.tIn).toISOString().slice(11, 19), trade.tOut === null ? 'open' : new Date(trade.tOut).toISOString().slice(11, 19), trade.entry, trade.exit, trade.cents].join(' ')
const theirs = (trade: FileTrade): string => [trade.account, trade.contract, trade.direction, trade.qty, new Date(trade.tIn).toISOString().slice(11, 19), trade.tOut === null ? 'open' : new Date(trade.tOut).toISOString().slice(11, 19), trade.entry, trade.exit, trade.grossCents].join(' ')
const show = (day: MadeDay): string => csvOf(exported(day.orders)).split('\r\n').slice(1).map((row) => row.split(',')).map((c) => [c[0]!.slice(-4), c[23]!.slice(-2), c[4], c[5], c[6], c[7], c[8], c[9], c[12], c[13]!.slice(11), c[14]!.slice(11), c[15]!.slice(11)].join(' ')).join('\n')

const KINDS: Array<[string, (seed: number) => MakeOptions]> = [
  ['market orders only', (seed) => ({ seed, style: 'bare' })],
  ['brackets', (seed) => ({ seed, style: 'bracket' })],
  ['stops and targets placed by hand 0 to 60 seconds later', (seed) => ({ seed, style: 'hand' })],
  ['everything mixed', (seed) => ({ seed, style: 'mixed', trades: 7 })],
  ['adds, parts and reversals', (seed) => ({ seed, style: 'mixed', trades: 5, adds: 0.8, partials: 0.8, flips: 0.6 })],
  ['two accounts, one copying', (seed) => ({ seed, style: 'mixed', accounts: 2 })],
  ['four accounts and two contracts', (seed) => ({ seed, style: 'mixed', accounts: 4, symbols: ['MESZ6', 'MNQZ6'], trades: 2 })],
  ['a trade still open at the end', (seed) => ({ seed, style: 'mixed', open: true, working: seed % 2 === 0 })],
  ['a trade still open, market orders only, two accounts', (seed) => ({ seed, style: 'bare', open: true, accounts: 2 })]
]
const DAYS = 300

/** An open trade's resting orders are in the file as "Working", or not in it at all. */
const given = (day: MadeDay, options: MakeOptions): MadeDay['orders'] => (options.working === false ? day.orders.filter((order) => order.status !== 'Working') : day.orders)

describe('a whole file gives every trade as it was', () => {
  for (const [name, make] of KINDS) {
    it(`${name}: ${DAYS} days agree with the other matcher`, () => {
      for (let seed = 1; seed <= DAYS; seed++) {
        const options = make(seed)
        const day = makeDay(options)
        const orders = exported(given(day, options), seed)
        if (orders.length === 100) continue
        const file = parsed(csvOf(orders))
        const trades = buildTrades([file])
        const truth = matchFills(day.fills)
        expect(trades.map(theirs), `${name}, day ${seed}\n${show(day)}`).toEqual(truth.map(mine))
        // A whole file is never said to begin inside a trade, and no account's orders to be in doubt.
        expect(file.completeFrom, `${name}, day ${seed}: ${file.warnings.join(' | ')}\n${show(day)}`).toBeNull()
        expect(file.warnings.filter((text) => !text.includes('status other than')), `${name}, day ${seed}\n${show(day)}`).toEqual([])
        // Every stop and target is the trade's he placed it for: the first one that says something of his risk, and never where
        // a stop he moved was at the end.
        trades.forEach((trade, index) => {
          const own = protectiveOf(day, truth[index]!).filter((order) => orders.includes(order))
          const sign = trade.direction === 'long' ? 1 : -1
          // That he moved it (changed while he was in, or taken back and placed again elsewhere), and what it was first when the file still tells.
          const stops = own.filter((order) => order.type === 'stop')
          const changed = (order: MadeOrder): boolean => order.modified !== null && order.modified > truth[index]!.tIn
          const again = stops.some((order) => order.close !== null && order.fill === null && stops.some((later) => later.open >= order.close! && later.open > order.open && later.level !== order.level))
          const moved = again || stops.some(changed)
          const taken = moved ? stops.slice(0, 1).filter((order) => !changed(order)) : stops
          const stop = taken.find((order) => (trade.entry - order.level * 10_000) * sign > 0)
          const target = own.find((order) => order.type === 'limit' && (order.level * 10_000 - trade.entry) * sign > 0)
          expect([trade.stop, trade.target], `${name}, day ${seed}, trade ${index + 1}\n${show(day)}`).toEqual([stop ? stop.level * 10_000 : null, target ? target.level * 10_000 : null])
          expect(trade.stopMoved, `${name}, day ${seed}, trade ${index + 1}\n${show(day)}`).toEqual(moved ? { first: changed(stops[0]!) ? null : stops[0]!.firstLevel * 10_000, levels: stops.map((order) => order.level * 10_000) } : undefined)
        })
      }
    }, 60_000)
  }
})

// ---------------------------------------------------------------- files that are cut at the start

let padded = 0
/** An order that never filled and belongs to nothing, after the day: enough of them make a page full (100 rows). */
function padding(day: MadeDay, n: number): MadeOrder {
  const at = Math.max(...day.orders.map((order) => order.close ?? order.open)) + 600_000 + n * 1000
  return { id: String(900_000_000_000 + ++padded), account: day.orders[0]!.account, leader: '', root: 'MES', symbol: 'MESZ6', side: 'buy', type: 'limit', level: 5000, status: 'Canceled', qty: 1, open: at, modified: null, close: at + 500, fill: null, trade: -1, opens: null, protective: false, firstLevel: 0 }
}

interface CutCount {
  /** Accounts read, accounts named as not clear, and accounts with a trade that did not happen. */
  read: number
  unclear: number
  wrong: number
  /** Trades the page holds whole, and the ones of them that were left out without a word. */
  whole: number
  lost: number
  example: string
}

/** A day cut at every row, as a full page: what each account's trades are against what happened. */
function cutEverywhere(day: MadeDay, label: string, count: CutCount): void {
  const list = exported(day.orders)
  const truth = matchFills(day.fills)
  const face = (account: string, line: string): string => `${account} ${line}`
  const all = new Set(truth.map((trade) => face(trade.account, mine(trade))))
  for (let rows = 1; rows <= Math.min(99, list.length); rows++) {
    const kept = list.slice(0, rows)
    const gone = list.slice(rows)
    const file = parsed(csvOf([...Array.from({ length: 100 - rows }, (_, n) => padding(day, n)), ...kept]))
    const trades = buildTrades([file])
    const inFile = new Set(kept.map((order) => order.id))
    const begins = kept[kept.length - 1]!.close
    for (const account of new Set(day.orders.map((order) => order.account))) {
      const said = `${label}, ${rows} of ${list.length} rows, ${account}\n${file.warnings.join('\n')}\n${show({ orders: kept.filter((order) => order.account === account), fills: [] })}`
      count.read++
      if (file.unclear?.includes(account)) {
        count.unclear++
        // Left out whole, and said for this account.
        expect(trades.filter((trade) => trade.account === account), said).toEqual([])
        expect(file.warnings.filter((warning) => warning.startsWith(`${account}: the file does not show whether it was in a trade when the file starts`)), said).toHaveLength(1)
        continue
      }
      // The cut goes through one second in which this account did more than one thing: no file can be read there.
      if (gone.some((order) => order.account === account && order.fill !== null && order.close === begins)) continue
      const own = day.fills.filter((fill) => fill.account === account)
      const held = (fills: typeof own): number => fills.reduce((sum, fill) => sum + (fill.side === 'buy' ? fill.qty : -fill.qty), 0)
      const before = held(own.filter((fill) => !inFile.has(fill.id)))
      const got = trades.filter((trade) => trade.account === account).map(theirs)
      const wrong = got.filter((line) => !all.has(face(account, line)))
      if (wrong.length > 0) {
        // Exported while a trade of exactly the size cut off at the start was open: flat at both ends for all the file shows.
        if (before !== 0 && before === held(own)) continue
        count.wrong++
        count.example ||= `${said}\n${wrong.join('\n')}`
        continue
      }
      for (const trade of truth) {
        if (trade.account !== account || !trade.ids.every((id) => inFile.has(id))) continue
        count.whole++
        // One that opened in the very second the file begins may be left with what is before it.
        if (!got.includes(mine(trade)) && trade.tIn !== begins) {
          count.lost++
          count.example ||= said
        }
      }
    }
  }
}

describe('a full page that is cut at the start', () => {
  const closed: Array<[string, (seed: number) => MakeOptions]> = [
    ['brackets on four accounts', (seed) => ({ seed, style: 'bracket', accounts: 4, trades: 5 })],
    ['stops and targets by hand on four accounts', (seed) => ({ seed, style: 'hand', accounts: 4, trades: 5 })],
    ['everything mixed on four accounts', (seed) => ({ seed, style: 'mixed', accounts: 4, trades: 5 })],
    ['market orders only', (seed) => ({ seed, style: 'bare', trades: 6 })]
  ]
  for (const [name, make] of closed) {
    it(`${name}: cut at any row, no trade is made up and none that is in the file is left out without a word`, () => {
      const count: CutCount = { read: 0, unclear: 0, wrong: 0, whole: 0, lost: 0, example: '' }
      for (let seed = 1; seed <= 15; seed++) cutEverywhere(makeDay(make(seed)), `${name}, day ${seed}`, count)
      expect([count.wrong, count.lost], count.example).toEqual([0, 0])
      expect(count.whole).toBeGreaterThan(50)
    }, 60_000)
  }

  it('market orders only and a trade still open: nothing says which end is open, so nothing is guessed', () => {
    const count: CutCount = { read: 0, unclear: 0, wrong: 0, whole: 0, lost: 0, example: '' }
    for (let seed = 1; seed <= 30; seed++) cutEverywhere(makeDay({ seed, style: 'bare', trades: 6, open: true }), `day ${seed}`, count)
    expect([count.wrong, count.lost], count.example).toEqual([0, 0])
    expect(count.unclear).toBeGreaterThan(count.read * 0.8)
  }, 60_000)

  // Cut at the start and open at the end, both inside a trade he scaled: what is resting is all there is to go by.
  it('cut at the start and still open at the end: at most one account in a hundred is read wrong', () => {
    const count: CutCount = { read: 0, unclear: 0, wrong: 0, whole: 0, lost: 0, example: '' }
    for (let seed = 1; seed <= 40; seed++) cutEverywhere(makeDay({ seed, style: 'mixed', accounts: 2, trades: 5, open: true }), `day ${seed}`, count)
    expect(count.wrong, count.example).toBeLessThanOrEqual(count.read / 100)
  }, 60_000)

  it('brackets decide nearly every cut: at most one account in twenty is left out as not clear', () => {
    const count: CutCount = { read: 0, unclear: 0, wrong: 0, whole: 0, lost: 0, example: '' }
    for (let seed = 101; seed <= 115; seed++) cutEverywhere(makeDay({ seed, style: 'bracket', accounts: 4, trades: 5 }), `day ${seed}`, count)
    expect(count.unclear).toBeLessThanOrEqual(count.read / 20)
  }, 60_000)
})
