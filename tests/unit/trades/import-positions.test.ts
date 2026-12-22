/**
 * The days an audit of the import read wrong, one by one (every number worked out by hand):
 * positions he added to, an export made while a trade was open, stops and targets placed by hand.
 * import-generated.test.ts asks the same of thousands of made-up days.
 */
import { describe, expect, it } from 'vitest'
import { buildTrades, joinPages, parseFile, type FileTrade, type ParsedFile } from '@shared/trades/import'
import { HEADER } from './generated-days'

const [A1, A2] = ['APEX-000000-01', 'APEX-000000-02'] as const

type Side = 'long' | 'short'
interface Row {
  account?: string
  symbol?: string
  leader?: string
}
let id = 0
const at = (clock: string): string => `2026-11-18 ${clock}`
const line = (cells: { side: Side; type: 'market' | 'limit' | 'stop'; price: number; status: string; qty: number; open: string; changed?: string; done: string; fill?: number } & Row): string => {
  const { side, type, price, status, qty, open, changed, done, fill, account = A1, symbol = 'MESZ6', leader = '' } = cells
  return [++id + 100_000, account.replace(/\D/g, ''), leader, symbol.slice(0, -2), symbol, side, type, price, type === 'stop' ? price : 0, status, 2, 'USD', qty, at(open), changed ? at(changed) : '', done ? at(done) : '', fill === undefined ? '' : at(done), fill ?? 0, fill === undefined ? 0 : qty, 0, '', 'x', 'Demo', account].join(',')
}
/** A market order that filled at once. */
const market = (side: Side, qty: number, clock: string, price: number, more: Row = {}): string => line({ side, type: 'market', price, status: 'Filled', qty, open: clock, done: clock, fill: price, ...more })
/** A stop or a limit: placed, then filled at its price or taken back. */
const resting = (type: 'stop' | 'limit', side: Side, qty: number, price: number, open: string, done: string, filled: boolean, more: Row & { changed?: string } = {}): string =>
  line({ side, type, price, status: filled ? 'Filled' : 'Canceled', qty, open, done, ...(filled ? { fill: price } : {}), ...more })

/** A file as he exports it: newest first by when each order was done with. `full` fills the page with orders that belong to nothing. */
function file(rows: readonly string[], full = false): ParsedFile {
  const extra = full ? Array.from({ length: 100 - rows.length }, (_, n) => resting('limit', 'long', 1, 5000, '22:00:00', `22:${String(1 + Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`, false)) : []
  const done = (row: string): string => row.split(',')[15]!
  const sorted = [...rows, ...extra].sort((a, b) => (done(a) < done(b) ? 1 : done(a) > done(b) ? -1 : 0))
  const parsed = parseFile([HEADER, ...sorted].join('\n'), { name: 'orders_history_1.csv', zone: 'America/Chicago' })
  if ('error' in parsed) throw new Error(parsed.error)
  return parsed
}
const said = (trade: FileTrade): string => `${trade.account === A1 ? '' : `${trade.account.slice(-2)} `}${trade.direction} ${trade.qty} ${trade.entry / 10_000} ${trade.exit === null ? 'open' : trade.exit / 10_000} ${trade.grossCents === null ? '' : trade.grossCents / 100}`.trim()
const trades = (rows: readonly string[]): string[] => buildTrades([file(rows)]).map(said)

/** A round trip of one contract with plain orders: 5.00 points, +$25. */
const plain = (hour: string, side: Side = 'long'): string[] => [market(side, 1, `${hour}:00:00`, 6900), market(side === 'long' ? 'short' : 'long', 1, `${hour}:04:00`, side === 'long' ? 6905 : 6895)]

describe('a position he added to', () => {
  // 1 at 6900 and 1 at 6902, out 2 at 6906: 6 + 4 points at $5 = $50.
  const oneExit = [market('long', 1, '15:00:00', 6900), market('long', 1, '15:02:00', 6902), market('short', 2, '15:06:00', 6906)]
  // The same in, out 1 at 6904 and 1 at 6908: 4 + 6 points = $50.
  const twoExits = [market('long', 1, '15:00:00', 6900), market('long', 1, '15:02:00', 6902), market('short', 1, '15:06:00', 6904), market('short', 1, '15:08:00', 6908)]

  it('added to and closed in one: one trade of 2', () => {
    expect(trades(oneExit)).toEqual(['long 2 6901 6906 50'])
    expect(file(oneExit).warnings).toEqual([])
  })

  it('added to and closed in two', () => {
    expect(trades(twoExits)).toEqual(['long 2 6901 6906 50'])
    expect(file(twoExits).warnings).toEqual([])
  })

  it('between ordinary trades, every trade is there: the day of the audit is +$130 on 5 trades, not +$5 on 1', () => {
    const day = [...plain('14'), ...twoExits, ...plain('16'), ...plain('17', 'short'), market('long', 1, '18:00:00', 6900), market('short', 1, '18:05:00', 6901)]
    const read = buildTrades([file(day)])
    expect(read.map(said)).toEqual(['long 1 6900 6905 25', 'long 2 6901 6906 50', 'long 1 6900 6905 25', 'short 1 6900 6895 25', 'long 1 6900 6901 5'])
    expect(read.reduce((sum, trade) => sum + trade.grossCents!, 0)).toBe(13_000)
    expect(file(day).completeFrom).toBeNull()
  })

  it('the same day on a full page: every trade is still there, and the page says it can hold no more', () => {
    const day = file([...plain('14'), ...oneExit, ...plain('16')], true)
    expect(day.rows).toBe(100)
    expect(buildTrades([day]).map(said)).toEqual(['long 1 6900 6905 25', 'long 2 6901 6906 50', 'long 1 6900 6905 25'])
    expect(day.completeFrom).toBeNull()
    expect(day.warnings).toEqual(['This file has exactly 100 orders, the most Tradesyncer exports at a time: if the day had more, export the next page too and drop it here with this one.'])
  })
})

describe('a trade still open when he exported', () => {
  const open = (side: Side): string => market(side, 1, '17:30:00', 6890)

  it.each(['long', 'short'] as const)('one round trip, then a %s still open', (side) => {
    expect(trades([...plain('15', side), open(side)])).toEqual([side === 'long' ? 'long 1 6900 6905 25' : 'short 1 6900 6895 25', `${side} 1 6890 open`])
  })

  it.each(['long', 'short'] as const)('two round trips, then a %s still open: never the day inside out', (side) => {
    const day = file([...plain('15', side), ...plain('16', side), open(side)])
    const out = side === 'long' ? 6905 : 6895
    expect(buildTrades([day]).map(said)).toEqual([`${side} 1 6900 ${out} 25`, `${side} 1 6900 ${out} 25`, `${side} 1 6890 open`])
    expect(day.completeFrom).toBeNull()
    expect(day.warnings).toEqual([])
  })
})

describe('a stop or a target he placed by hand', () => {
  const after = (seconds: number): string => `15:00:${String(seconds).padStart(2, '0')}`

  it.each([0, 1, 2, 5, 30])('%i seconds after the entry: it is that trade’s, and the file is whole', (seconds) => {
    const day = file([market('long', 2, '15:00:00', 6900), resting('stop', 'short', 2, 6895, after(seconds), '15:10:00', false), resting('limit', 'short', 2, 6910, after(seconds), '15:10:00', true)])
    const [trade, ...more] = buildTrades([day])
    expect(more).toEqual([])
    expect(trade).toMatchObject({ direction: 'long', qty: 2, stop: 68_950_000, target: 69_100_000, exitBy: 'target', grossCents: 10_000 })
    expect(day.completeFrom).toBeNull()
    expect(day.warnings).toEqual([])
  })

  it('a stop only, or a target only, closed by hand', () => {
    const stop = file([market('short', 1, '15:00:00', 6900), resting('stop', 'long', 1, 6906, '15:00:07', '15:10:01', false), market('long', 1, '15:10:00', 6896)])
    expect(buildTrades([stop])[0]).toMatchObject({ direction: 'short', stop: 69_060_000, target: null, exitBy: 'market' })
    expect(stop.warnings).toEqual([])
    const target = file([market('short', 1, '15:00:00', 6900), resting('limit', 'long', 1, 6890, '15:00:07', '15:10:01', false), market('long', 1, '15:10:00', 6896)])
    expect(buildTrades([target])[0]).toMatchObject({ direction: 'short', stop: null, target: 68_900_000, exitBy: 'market' })
    expect(target.warnings).toEqual([])
  })

  it('a stop taken back and placed again: the first one is the trade’s stop, and that he moved it is kept', () => {
    const day = file([market('long', 1, '15:00:00', 6900), resting('stop', 'short', 1, 6894, '15:00:05', '15:03:00', false), resting('stop', 'short', 1, 6898, '15:03:02', '15:09:00', true)])
    expect(buildTrades([day])[0]).toMatchObject({ stop: 68_940_000, exitBy: 'stop', grossCents: -1000, stopMoved: { first: 68_940_000 } })
    expect(day.warnings).toEqual([])
  })

  it('a stop the platform changed: moved, and the file no longer tells what it was first', () => {
    const day = file([market('long', 1, '15:00:00', 6900), resting('stop', 'short', 1, 6898, '15:00:05', '15:09:00', true, { changed: '15:05:00' })])
    expect(buildTrades([day])[0]).toMatchObject({ stop: 68_980_000, stopMoved: { first: null } })
    const still = file([market('long', 1, '15:00:00', 6900), resting('stop', 'short', 1, 6898, '15:00:05', '15:09:00', true)])
    expect(buildTrades([still])[0]!.stopMoved).toBeUndefined()
  })

  it('three trades with their stops by hand: the day of the audit has every stop and no word of a cut', () => {
    const day = file(
      ['14', '15', '16'].flatMap((hour) => [
        market('long', 1, `${hour}:10:00`, 6900),
        resting('stop', 'short', 1, 6895, `${hour}:10:05`, `${hour}:20:00`, false),
        resting('limit', 'short', 1, 6910, `${hour}:10:09`, `${hour}:20:00`, true)
      ])
    )
    expect(buildTrades([day]).map((trade) => [trade.stop, trade.target, trade.exitBy])).toEqual(Array(3).fill([68_950_000, 69_100_000, 'target']))
    expect(day.completeFrom).toBeNull()
    expect(day.warnings).toEqual([])
  })

  it('one that two trades could own is neither’s', () => {
    // Placed in the second one trade ended and the next one of the same side began.
    const day = file([
      market('long', 1, '15:00:00', 6900),
      market('short', 1, '15:05:00', 6905),
      market('long', 1, '15:05:00', 6905.25),
      resting('stop', 'short', 1, 6899, '15:05:00', '15:09:00', false),
      market('short', 1, '15:09:00', 6908)
    ])
    const orders = day.orders.filter((order) => order.type === 'stop')
    const [first, second] = buildTrades([day])
    // Its own second ties it to the entry it came with, never to the trade that was over.
    expect(first).toMatchObject({ grossCents: 2500, stop: null })
    expect(second).toMatchObject({ grossCents: 1375, stop: 68_990_000 })
    expect(orders).toHaveLength(1)
  })

  it('one waiting while he is flat, for no entry that came, is nobody’s and no sign of a cut', () => {
    const day = file([...plain('14'), resting('limit', 'long', 1, 6880, '14:30:00', '14:50:00', false), ...plain('15')])
    expect(buildTrades([day]).map((trade) => [trade.stop, trade.target])).toEqual([[null, null], [null, null]])
    expect(day.warnings).toEqual([])
  })

  it('a file that really starts inside a trade still says so', () => {
    // The stop and the target of a long whose entry is not in the file: the target filled.
    const rest = [resting('stop', 'short', 2, 6890, '14:20:05', '14:40:00', false), resting('limit', 'short', 2, 6900, '14:20:05', '14:40:00', true)]
    const day = file([...rest, ...plain('15')])
    expect(day.warnings).toEqual(['This file starts in the middle of a trade. It is complete from 9:00 on: the orders before that are missing, and 2 orders that ended an earlier trade were left out. Export the earlier orders too if those trades should be in the journal.'])
    expect(day.cut?.accounts).toEqual([A1])
    expect(buildTrades([day]).map(said)).toEqual(['long 1 6900 6905 25'])
  })
})

describe('a full page that does not say what an account held at its start', () => {
  // Plain orders on both accounts; the second one's first order can be the end of a trade the page before holds, or the start of one still open.
  const first = [...plain('14'), ...plain('15')]
  const second = [market('short', 1, '14:30:00', 6903, { account: A2 }), market('long', 1, '15:00:00', 6900, { account: A2 }), market('short', 1, '15:04:00', 6905, { account: A2 })]

  it('leaves out that account and names it; the other account’s trades are all there', () => {
    const page = file([...first, ...second], true)
    expect(buildTrades([page]).map(said)).toEqual(['long 1 6900 6905 25', 'long 1 6900 6905 25'])
    expect(page.unclear).toEqual([A2])
    expect(page.warnings).toEqual([`${A2}: the file does not show whether it was in a trade when the file starts, so its trades are left out. Export the next page too and drop it here with this one.`])
  })

  it('the next page settles it', () => {
    const page = file([...first, ...second], true)
    const before = file([market('long', 1, '14:10:00', 6899, { account: A2 })])
    const [joined] = joinPages([page, { ...before, name: 'orders_history_2.csv' }])
    expect(joined!.unclear).toBeUndefined()
    expect(buildTrades([page, before]).map(said)).toEqual(['long 1 6900 6905 25', '02 long 1 6899 6903 20', 'long 1 6900 6905 25', '02 long 1 6900 6905 25'])
  })

  it('not a full page: read from flat, whatever it leaves open at the end', () => {
    expect(trades(second)).toEqual(['02 short 1 6903 6900 15', '02 short 1 6905 open'])
  })

  it('held through the hour the market is shut is no reading: the day before must end flat', () => {
    // The short closes a long the page does not begin; the next day is a day of its own.
    const page = file([market('short', 1, '14:30:00', 6903), market('long', 1, '23:10:00', 6900), market('short', 1, '23:14:00', 6905)], true)
    expect(page.unclear).toBeUndefined()
    expect(buildTrades([page]).map(said)).toEqual(['long 1 6900 6905 25'])
    expect(page.cut?.accounts).toEqual([A1])
  })
})
