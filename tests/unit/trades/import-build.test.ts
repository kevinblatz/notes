import { describe, expect, it } from 'vitest'
import { buildTrades, tradeKey, tradesOf } from '@shared/trades/import/build'
import type { FileFill, FileOrder, FilePair, ParsedFile } from '@shared/trades/import/types'
import { within } from '../pace'

const A1 = 'APEX-000000-01'
const A2 = 'APEX-000000-02'
/** Tuesday 1 December 2026, 09:30:00 in New York. */
const T0 = Date.UTC(2026, 11, 1, 14, 30, 0)
const at = (minutes: number, seconds = 0): number => T0 + minutes * 60_000 + seconds * 1000
/** A price as the import holds it. */
const p = (price: number): number => Math.round(price * 10_000)

let nextId = 0
function fill(t: number, side: 'buy' | 'sell', qty: number, price: number, more: Partial<FileFill> = {}): FileFill {
  return { t, account: A1, contract: 'MESZ6', side, qty, price: p(price), fillId: String(++nextId), orderId: null, feeCents: null, ...more }
}
function order(id: string, side: 'buy' | 'sell', type: FileOrder['type'], more: Partial<FileOrder> = {}): FileOrder {
  return { id, account: A1, contract: 'MESZ6', side, type, qty: 1, limit: null, stop: null, status: 'filled', placedAt: null, filledAt: null, filledQty: 0, avgFill: null, text: '', ...more }
}
function file(kind: ParsedFile['kind'], parts: Partial<ParsedFile> = {}): ParsedFile {
  const fills = parts.fills ?? []
  const orders = parts.orders ?? []
  const accounts = parts.accounts ?? [...new Set([...fills.map((f) => f.account), ...orders.map((o) => o.account)])]
  return { kind, name: `${kind}.csv`, accounts, fills, orders, pairs: parts.pairs ?? [], rows: fills.length + orders.length, skipped: 0, warnings: [], zoned: false, completeFrom: null }
}

describe('round trips, flat to flat', () => {
  it('builds a long round trip: 2 MES from 7380.00 to 7388.50 is +$85.00', () => {
    const trades = tradesOf([fill(at(8, 7), 'buy', 2, 7380), fill(at(27, 12), 'sell', 2, 7388.5)])
    expect(trades).toHaveLength(1)
    const [trade] = trades
    expect(trade).toMatchObject({
      key: `${A1}|MES|long|2026-12-01T14:38:07Z`,
      account: A1,
      contract: 'MESZ6',
      root: 'MES',
      instrument: 'MES',
      direction: 'long',
      qty: 2,
      tIn: at(8, 7),
      tOut: at(27, 12),
      entry: p(7380),
      exit: p(7388.5),
      // 8.5 points × $5 × 2 contracts.
      grossCents: 8500,
      feesCents: null,
      stop: null,
      target: null,
      exitBy: null,
      warnings: []
    })
    expect(trade!.fills).toHaveLength(2)
  })

  it('builds a short round trip: 1 NQ from 25210.25 down to 25198.75 is +$230.00', () => {
    const [trade] = tradesOf([fill(at(1), 'sell', 1, 25210.25, { contract: 'NQZ6' }), fill(at(4), 'buy', 1, 25198.75, { contract: 'NQZ6' })])
    // 11.5 points × $20.
    expect(trade).toMatchObject({ direction: 'short', instrument: 'NQ', root: 'NQ', qty: 1, entry: p(25210.25), exit: p(25198.75), grossCents: 23000, key: `${A1}|NQ|short|2026-12-01T14:31:00Z` })
  })

  it('gives a loss its sign: 1 ES long from 7380.25 to 7375.00 is -$262.50, a short the other way +$262.50', () => {
    const es = { contract: 'ESZ6' }
    expect(tradesOf([fill(at(1), 'buy', 1, 7380.25, es), fill(at(2), 'sell', 1, 7375, es)])[0]!.grossCents).toBe(-26250)
    expect(tradesOf([fill(at(1), 'sell', 1, 7380.25, es), fill(at(2), 'buy', 1, 7375, es)])[0]!.grossCents).toBe(26250)
    // Out at the price in: nothing, and not minus nothing.
    expect(Object.is(tradesOf([fill(at(1), 'sell', 1, 7380.25, es), fill(at(2), 'buy', 1, 7380.25, es)])[0]!.grossCents, 0)).toBe(true)
  })

  it('keeps a scale-out in its trade: 3 MNQ in at 25200.00, 1 out at 25210.00 and 2 at 25204.25 is +$37.00', () => {
    const mnq = { contract: 'MNQZ6' }
    const trades = tradesOf([fill(at(1), 'buy', 3, 25200, mnq), fill(at(3), 'sell', 1, 25210, mnq), fill(at(6), 'sell', 2, 25204.25, mnq)])
    expect(trades).toHaveLength(1)
    // Sells 25210.00 + 2 × 25204.25 = 75618.50; buys 75600.00; 18.5 points × $2.
    // Average exit 75618.5 / 3 = 25206.1666…, to the nearest 1/10,000.
    expect(trades[0]).toMatchObject({ qty: 3, entry: p(25200), exit: 252061667, grossCents: 3700, tIn: at(1), tOut: at(6) })
    expect(trades[0]!.fills.map((f) => f.qty)).toEqual([3, 1, 2])
  })

  it('keeps a scale-in in its trade: 1 MES at 7380.00, 2 more at 7376.50, 3 out at 7381.25 is +$53.75', () => {
    const trades = tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(2), 'buy', 2, 7376.5), fill(at(9), 'sell', 3, 7381.25)])
    expect(trades).toHaveLength(1)
    // Buys 7380.00 + 14753.00 = 22133.00; sells 22143.75; 10.75 points × $5.
    // Average entry 22133 / 3 = 7377.6666…
    expect(trades[0]).toMatchObject({ qty: 3, entry: 73776667, exit: p(7381.25), grossCents: 5375, tIn: at(1), tOut: at(9) })
  })

  it('counts the largest size held, not the contracts traded', () => {
    // In 2, out 1, in 1 again, out 2: never more than 2 on.
    const [trade] = tradesOf([fill(at(1), 'buy', 2, 7380), fill(at(2), 'sell', 1, 7382), fill(at(3), 'buy', 1, 7381), fill(at(4), 'sell', 2, 7384)])
    // Buys 14760 + 7381 = 22141; sells 7382 + 14768 = 22150; 9 points × $5.
    expect(trade).toMatchObject({ qty: 2, grossCents: 4500, entry: 73803333, exit: p(7383.3333) })
  })

  it('splits a fill that takes the position through zero between the trade it closes and the one it opens', () => {
    const trades = tradesOf([
      fill(at(1), 'buy', 1, 7380, { feeCents: 62 }),
      fill(at(5), 'sell', 2, 7384, { feeCents: 124, fillId: '900' }),
      fill(at(9), 'buy', 1, 7381.5, { feeCents: 62 })
    ])
    expect(trades).toHaveLength(2)
    // Long 1 from 7380.00 to 7384.00: 4 points × $5.
    expect(trades[0]).toMatchObject({ direction: 'long', qty: 1, entry: p(7380), exit: p(7384), grossCents: 2000, feesCents: 124, tIn: at(1), tOut: at(5) })
    // Short 1 from 7384.00 to 7381.50: 2.5 points × $5. It opened at the moment of the reversing fill.
    expect(trades[1]).toMatchObject({ direction: 'short', qty: 1, entry: p(7384), exit: p(7381.5), grossCents: 1250, feesCents: 124, tIn: at(5), tOut: at(9), key: `${A1}|MES|short|2026-12-01T14:35:00Z` })
    // The reversing fill is in both, with its share only.
    expect(trades[0]!.fills[1]).toMatchObject({ fillId: '900', qty: 1, feeCents: 62 })
    expect(trades[1]!.fills[0]).toMatchObject({ fillId: '900', qty: 1, feeCents: 62 })
  })

  it('shares a reversing fill’s fee by contracts, to the cent', () => {
    // Long 1, then 3 sold for a fee of $1.87: one contract closes (62), two open (125).
    const trades = tradesOf([fill(at(1), 'buy', 1, 7380, { feeCents: 62 }), fill(at(5), 'sell', 3, 7384, { feeCents: 187 }), fill(at(9), 'buy', 2, 7381.5, { feeCents: 124 })])
    expect(trades.map((t) => t.feesCents)).toEqual([62 + 62, 125 + 124])
    expect(trades.map((t) => t.qty)).toEqual([1, 2])
    // Short 2 from 7384.00 to 7381.50: 2.5 × 2 × $5.
    expect(trades.map((t) => t.grossCents)).toEqual([2000, 2500])
  })

  it('leaves a position still open at the end as a trade with no exit and no money', () => {
    const trades = tradesOf([fill(at(1), 'buy', 1, 7380, { feeCents: 62 }), fill(at(2), 'sell', 1, 7382, { feeCents: 62 }), fill(at(5), 'buy', 2, 7381, { feeCents: 124 }), fill(at(7), 'sell', 1, 7385, { feeCents: 62 })])
    expect(trades).toHaveLength(2)
    expect(trades[0]).toMatchObject({ tOut: at(2), grossCents: 1000, feesCents: 124 })
    expect(trades[1]).toMatchObject({ direction: 'long', qty: 2, tIn: at(5), tOut: null, entry: p(7381), exit: null, grossCents: null, feesCents: null, exitBy: null })
    expect(trades[1]!.warnings.join(' ')).toMatch(/Still open at the end of the file/)
    expect(trades[1]!.fills).toHaveLength(2)
  })

  it('walks two contracts that are interleaved each on its own', () => {
    const mnq = { contract: 'MNQZ6' }
    const trades = tradesOf([
      fill(at(1), 'buy', 1, 7380),
      fill(at(2), 'sell', 2, 25200, mnq),
      fill(at(3), 'sell', 1, 7383),
      fill(at(4), 'buy', 1, 7379),
      fill(at(5), 'buy', 2, 25190.5, mnq),
      fill(at(6), 'sell', 1, 7378)
    ])
    expect(trades.map((t) => [t.root, t.direction, t.tIn, t.tOut, t.grossCents])).toEqual([
      ['MES', 'long', at(1), at(3), 1500], // 3 points × $5
      ['MNQ', 'short', at(2), at(5), 3800], // 9.5 points × $2 × 2
      ['MES', 'long', at(4), at(6), -500] // -1 point × $5
    ])
  })

  it('walks two accounts each on its own', () => {
    const second = { account: A2 }
    const trades = tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(1), 'buy', 2, 7380.25, second), fill(at(3), 'sell', 1, 7384), fill(at(3, 1), 'sell', 2, 7383.75, second)])
    expect(trades.map((t) => [t.account, t.qty, t.grossCents, t.key])).toEqual([
      [A1, 1, 2000, `${A1}|MES|long|2026-12-01T14:31:00Z`],
      [A2, 2, 3500, `${A2}|MES|long|2026-12-01T14:31:00Z`] // 3.5 points × $5 × 2
    ])
  })

  it('puts fills of one moment in the order of their ids, whatever order the file has them in', () => {
    // The exit of one trade and the entry of the next in the same second; given backwards.
    const trades = tradesOf([
      fill(at(9), 'sell', 1, 7390, { fillId: '1004' }),
      fill(at(5), 'buy', 1, 7384, { fillId: '1003' }),
      fill(at(5), 'sell', 1, 7384, { fillId: '1002' }),
      fill(at(1), 'buy', 1, 7380, { fillId: '1001' })
    ])
    expect(trades.map((t) => [t.direction, t.tIn, t.tOut, t.grossCents])).toEqual([
      ['long', at(1), at(5), 2000],
      ['long', at(5), at(9), 3000]
    ])
    // Ids are numbers: 999 comes before 1000.
    const byNumber = tradesOf([fill(at(5), 'buy', 1, 7384, { fillId: '1000' }), fill(at(5), 'sell', 1, 7384, { fillId: '999' }), fill(at(1), 'buy', 1, 7380, { fillId: '998' }), fill(at(9), 'sell', 1, 7390, { fillId: '1001' })])
    expect(byNumber.map((t) => t.grossCents)).toEqual([2000, 3000])
    expect(byNumber.every((t) => t.warnings.length === 0)).toBe(true)
  })

  it('says so when two fills of one moment on opposite sides have nothing to order them by', () => {
    const bare = { fillId: null }
    const trades = tradesOf([fill(at(1), 'buy', 1, 7380, bare), fill(at(1), 'sell', 1, 7379, bare)])
    expect(trades[0]!.warnings.join(' ')).toMatch(/share one moment/)
    // With order ids they are in the order the orders were sent.
    const ordered = tradesOf([fill(at(1), 'sell', 1, 7379, { fillId: null, orderId: '12' }), fill(at(1), 'buy', 1, 7380, { fillId: null, orderId: '11' })])
    expect(ordered[0]).toMatchObject({ direction: 'long', grossCents: -500, warnings: [] })
  })

  it('names a trade by account, root, direction and the second it opened', () => {
    expect(tradeKey(A1, 'MES', 'long', Date.UTC(2026, 11, 1, 14, 38, 7, 999))).toBe(`${A1}|MES|long|2026-12-01T14:38:07Z`)
    // Milliseconds in one file and none in another give the same key.
    const exact = tradesOf([fill(at(8, 7) + 412, 'buy', 1, 7380), fill(at(9), 'sell', 1, 7381)])
    const whole = tradesOf([fill(at(8, 7), 'buy', 1, 7380), fill(at(9), 'sell', 1, 7381)])
    expect(exact[0]!.key).toBe(whole[0]!.key)
    // Two contracts of one root opened the same way in the same second: the second says which it is.
    const both = tradesOf([fill(at(1), 'buy', 1, 7380, { contract: 'MESZ6' }), fill(at(1), 'buy', 1, 7420, { contract: 'MESH7' }), fill(at(2), 'sell', 1, 7381, { contract: 'MESZ6' }), fill(at(2), 'sell', 1, 7421, { contract: 'MESH7' })])
    expect(both.map((t) => [t.contract, t.key])).toEqual([
      ['MESH7', `${A1}|MES|long|2026-12-01T14:31:00Z`],
      ['MESZ6', `${A1}|MES|long|2026-12-01T14:31:00Z#2`]
    ])
  })

  it('builds 500 trades in well under a second', () => {
    const fills: FileFill[] = []
    for (let i = 0; i < 500; i++) {
      const account = i % 2 ? A1 : A2
      const contract = i % 3 ? 'MESZ6' : 'MNQZ6'
      const base = contract === 'MESZ6' ? 7300 : 25000
      fills.push(fill(at(i, 1), i % 5 ? 'buy' : 'sell', 2, base + (i % 40) * 0.25, { account, contract }))
      fills.push(fill(at(i, 20), i % 5 ? 'sell' : 'buy', 1, base + (i % 37) * 0.25, { account, contract }))
      fills.push(fill(at(i, 40), i % 5 ? 'sell' : 'buy', 1, base + (i % 31) * 0.25, { account, contract }))
    }
    const started = performance.now()
    const trades = tradesOf(fills)
    const took = performance.now() - started
    expect(trades).toHaveLength(500)
    expect(trades.every((t) => t.tOut !== null && t.grossCents !== null)).toBe(true)
    expect(took).toBeLessThan(within(1000))
    // The money of all of them is the money of all the fills: (sells − buys) × point value.
    const expected = fills.reduce((sum, f) => sum + (f.side === 'sell' ? 1 : -1) * f.price * f.qty * (f.contract === 'MESZ6' ? 500 : 200), 0) / 10_000
    expect(trades.reduce((sum, t) => sum + t.grossCents!, 0)).toBe(expected)
  })
})

describe('fees', () => {
  it('adds up the fills’ own fees when every fill has one', () => {
    const [trade] = tradesOf([fill(at(1), 'buy', 2, 7380, { feeCents: 124 }), fill(at(2), 'sell', 1, 7382, { feeCents: 62 }), fill(at(3), 'sell', 1, 7383, { feeCents: 62 })])
    expect(trade).toMatchObject({ grossCents: 2500, feesCents: 248 })
  })

  it('has no fees when a single fill lacks one: never assumed zero', () => {
    const [trade] = tradesOf([fill(at(1), 'buy', 2, 7380, { feeCents: 124 }), fill(at(2), 'sell', 1, 7382), fill(at(3), 'sell', 1, 7383, { feeCents: 62 })])
    expect(trade).toMatchObject({ grossCents: 2500, feesCents: null })
    expect(tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(2), 'sell', 1, 7382)])[0]!.feesCents).toBeNull()
  })

  it('keeps a fee of nothing as nothing (a file that says $0.00)', () => {
    expect(tradesOf([fill(at(1), 'buy', 1, 7380, { feeCents: 0 }), fill(at(2), 'sell', 1, 7382, { feeCents: 0 })])[0]!.feesCents).toBe(0)
  })
})

describe('money to the cent', () => {
  it('is exact for every product with a point value', () => {
    const one = (contract: string, buy: number, sell: number, qty = 1): number | null => tradesOf([fill(at(1), 'buy', qty, buy, { contract }), fill(at(2), 'sell', qty, sell, { contract })])[0]!.grossCents
    expect(one('ESZ6', 7380.25, 7380.5)).toBe(1250) // one tick of ES
    expect(one('MESZ6', 7380.25, 7380.5)).toBe(125)
    expect(one('NQZ6', 25200, 25200.25)).toBe(500)
    expect(one('MNQZ6', 25200, 25200.25)).toBe(50)
    expect(one('M2KZ6', 2450.1, 2450.2)).toBe(50)
    expect(one('MGCG7', 4321.1, 4325.6, 3)).toBe(13500) // 4.5 × $10 × 3
    expect(one('CLF7', 61.37, 61.02, 2)).toBe(-70000) // -0.35 × $1,000 × 2
    expect(one('SIH7', 51.235, 51.24)).toBe(2500) // one tick of silver
    expect(one('RBF7', 1.9234, 1.9235)).toBe(420) // one tick of gasoline
    expect(one('6BZ6', 1.3101, 1.3089)).toBe(-7500) // 12 ticks × $6.25
  })

  it('has no money for a product it does not know', () => {
    const [trade] = tradesOf([fill(at(1), 'buy', 1, 110.5, { contract: 'ZNH7' }), fill(at(2), 'sell', 1, 110.75, { contract: 'ZNH7' })])
    expect(trade).toMatchObject({ root: 'ZN', instrument: null, grossCents: null, entry: p(110.5), exit: p(110.75) })
  })

  it('puts an order’s rounded average price back on the tick: 3 MES filled 7380.25, 7380.25, 7380.50 read 7380.3333', () => {
    const [trade] = tradesOf([fill(at(1), 'buy', 3, 7380.3333), fill(at(2), 'sell', 3, 7382)])
    // The three fills came to 22141.00; out at 22146.00; 5 points × $5, exactly.
    expect(trade).toMatchObject({ grossCents: 2500, warnings: [] })
    // The average is shown as the file had it, to the nearest 1/10,000.
    expect(trade!.entry).toBe(73803333)
    // Seven contracts whose average ends in …6429 (51663.50 over 7).
    expect(tradesOf([fill(at(1), 'sell', 7, 7380.5), fill(at(2), 'buy', 7, 7380.3571)])[0]).toMatchObject({ grossCents: 500, warnings: [] })
  })

  it('says so when a single fill’s price is not on the tick, and rounds to the cent', () => {
    const [trade] = tradesOf([fill(at(1), 'buy', 1, 7380.3333), fill(at(2), 'sell', 1, 7382)])
    // 1.6667 points × $5 = $8.3335.
    expect(trade!.grossCents).toBe(833)
    expect(trade!.warnings.join(' ')).toMatch(/not on MES's tick/)
    expect(trade!.warnings.join(' ')).toMatch(/rounded to the nearest cent/)
  })

  it('rounds a half cent away from zero, for a gain and for a loss', () => {
    // An unknown tick cannot happen for MES, so use prices that are off it by a known amount: 0.001 point × $5 = half a cent.
    expect(tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(2), 'sell', 1, 7380.001)])[0]!.grossCents).toBe(1)
    expect(tradesOf([fill(at(1), 'buy', 1, 7380.001), fill(at(2), 'sell', 1, 7380)])[0]!.grossCents).toBe(-1)
  })
})

describe('stops, targets and what closed the trade', () => {
  const entry = (): FileFill => fill(at(8, 7), 'buy', 1, 7380, { orderId: '101' })
  const entryOrder = order('101', 'buy', 'market', { placedAt: at(8, 7), filledAt: at(8, 7), filledQty: 1, avgFill: p(7380) })

  it('reads a bracket whose target filled and whose stop was cancelled', () => {
    const orders = [
      entryOrder,
      order('102', 'sell', 'stop', { stop: p(7371), status: 'canceled', placedAt: at(8, 7) }),
      order('103', 'sell', 'limit', { limit: p(7408), status: 'filled', placedAt: at(8, 7), filledAt: at(27), filledQty: 1, avgFill: p(7408) })
    ]
    const [trade] = tradesOf([entry(), fill(at(27), 'sell', 1, 7408, { orderId: '103' })], orders)
    // 28 points × $5.
    expect(trade).toMatchObject({ stop: p(7371), target: p(7408), exitBy: 'target', grossCents: 14000 })
  })

  it('reads a stop-out', () => {
    const orders = [
      entryOrder,
      order('102', 'sell', 'stop', { stop: p(7371), status: 'filled', placedAt: at(8, 8), filledAt: at(12), filledQty: 1, avgFill: p(7370.75) }),
      order('103', 'sell', 'limit', { limit: p(7408), status: 'canceled', placedAt: at(8, 8) })
    ]
    const [trade] = tradesOf([entry(), fill(at(12), 'sell', 1, 7370.75, { orderId: '102' })], orders)
    // Slipped a tick: -9.25 points × $5.
    expect(trade).toMatchObject({ stop: p(7371), target: p(7408), exitBy: 'stop', grossCents: -4625 })
  })

  it('leaves out a stop that was moved to breakeven or beyond: it is not the stop the trade was taken with', () => {
    const atEntry = order('102', 'sell', 'stop', { stop: p(7380), status: 'filled', placedAt: at(8, 7), filledAt: at(15), filledQty: 1 })
    const [flat] = tradesOf([entry(), fill(at(15), 'sell', 1, 7380, { orderId: '102' })], [entryOrder, atEntry])
    expect(flat).toMatchObject({ stop: null, exitBy: 'stop', grossCents: 0 })
    const beyond = order('102', 'sell', 'stop', { stop: p(7384.25), status: 'filled', placedAt: at(8, 7), filledAt: at(15), filledQty: 1 })
    expect(tradesOf([entry(), fill(at(15), 'sell', 1, 7384.25, { orderId: '102' })], [entryOrder, beyond])[0]).toMatchObject({ stop: null, exitBy: 'stop' })
  })

  it('takes the first stop placed when the stop was replaced by a new order', () => {
    const orders = [
      entryOrder,
      order('105', 'sell', 'stop', { stop: p(7376), status: 'filled', placedAt: at(11), filledAt: at(14), filledQty: 1 }),
      order('102', 'sell', 'stop', { stop: p(7371), status: 'canceled', placedAt: at(8, 7) }),
      order('106', 'sell', 'limit', { limit: p(7400), status: 'canceled', placedAt: at(11) }),
      order('103', 'sell', 'limit', { limit: p(7408), status: 'canceled', placedAt: at(8, 7) })
    ]
    expect(tradesOf([entry(), fill(at(14), 'sell', 1, 7376, { orderId: '105' })], orders)[0]).toMatchObject({ stop: p(7371), target: p(7408), exitBy: 'stop' })
  })

  it('reads a short’s stop above its entry and its target below', () => {
    const orders = [
      order('201', 'sell', 'market', { placedAt: at(1), filledAt: at(1), filledQty: 2 }),
      order('202', 'buy', 'stop-limit', { stop: p(7390), limit: p(7390.5), status: 'canceled', placedAt: at(1), qty: 2 }),
      order('203', 'buy', 'limit', { limit: p(7360), status: 'filled', placedAt: at(1), filledAt: at(20), filledQty: 2, qty: 2 }),
      // A buy stop under a short's entry protects nothing; a buy limit above it is no target.
      order('204', 'buy', 'stop', { stop: p(7379), status: 'canceled', placedAt: at(0, 59, ) }),
      order('205', 'buy', 'limit', { limit: p(7385), status: 'canceled', placedAt: at(0, 59, ) })
    ]
    const [trade] = tradesOf([fill(at(1), 'sell', 2, 7380, { orderId: '201' }), fill(at(20), 'buy', 2, 7360, { orderId: '203' })], orders)
    // 20 points × $5 × 2.
    expect(trade).toMatchObject({ direction: 'short', stop: p(7390), target: p(7360), exitBy: 'target', grossCents: 20000 })
  })

  it('says a market order closed it', () => {
    const orders = [entryOrder, order('102', 'sell', 'stop', { stop: p(7371), status: 'canceled', placedAt: at(8, 7) }), order('110', 'sell', 'market', { placedAt: at(10), filledAt: at(10), filledQty: 1 })]
    expect(tradesOf([entry(), fill(at(10), 'sell', 1, 7383, { orderId: '110' })], orders)[0]).toMatchObject({ stop: p(7371), target: null, exitBy: 'market' })
  })

  it('uses only orders of its own account and contract, on the closing side, placed while it was open, that rested', () => {
    const fills = (): FileFill[] => [entry(), fill(at(27), 'sell', 1, 7385)]
    const stop = (more: Partial<FileOrder>): FileOrder => order('150', 'sell', 'stop', { stop: p(7371), status: 'canceled', placedAt: at(9), ...more })
    expect(tradesOf(fills(), [stop({})])[0]!.stop).toBe(p(7371))
    expect(tradesOf(fills(), [stop({ account: A2 })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ contract: 'MESH7' })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ side: 'buy' })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ status: 'rejected' })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ status: 'other' })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ placedAt: null })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ stop: null })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ type: 'trailing-stop' })])[0]!.stop).toBeNull()
    // A second of tolerance on either side, and no more.
    expect(tradesOf(fills(), [stop({ placedAt: at(8, 6) })])[0]!.stop).toBe(p(7371))
    expect(tradesOf(fills(), [stop({ placedAt: at(8, 5) })])[0]!.stop).toBeNull()
    expect(tradesOf(fills(), [stop({ placedAt: at(27, 1) })])[0]!.stop).toBe(p(7371))
    expect(tradesOf(fills(), [stop({ placedAt: at(27, 2) })])[0]!.stop).toBeNull()
    // No order id on the closing fill: what closed it is not known.
    expect(tradesOf(fills(), [stop({})])[0]!.exitBy).toBeNull()
  })

  it('gives each of two trades in a row its own stop and target', () => {
    const orders = [
      order('1', 'buy', 'market', { placedAt: at(1) }),
      order('2', 'sell', 'stop', { stop: p(7375), status: 'canceled', placedAt: at(1) }),
      order('3', 'sell', 'limit', { limit: p(7390), status: 'filled', placedAt: at(1) }),
      order('4', 'sell', 'market', { placedAt: at(30) }),
      order('5', 'buy', 'stop', { stop: p(7396), status: 'filled', placedAt: at(30) }),
      order('6', 'buy', 'limit', { limit: p(7370), status: 'canceled', placedAt: at(30) })
    ]
    const trades = tradesOf([fill(at(1), 'buy', 1, 7380, { orderId: '1' }), fill(at(9), 'sell', 1, 7390, { orderId: '3' }), fill(at(30), 'sell', 1, 7388, { orderId: '4' }), fill(at(33), 'buy', 1, 7396.25, { orderId: '5' })], orders)
    expect(trades.map((t) => [t.direction, t.stop, t.target, t.exitBy])).toEqual([
      ['long', p(7375), p(7390), 'target'],
      ['short', p(7396), p(7370), 'stop']
    ])
  })
})

describe('a P&L the file states', () => {
  const pair = (more: Partial<FilePair & { account: string }> = {}): FilePair & { account: string } => ({ account: A1, contract: 'MESZ6', qty: 1, buy: p(7380), sell: p(7384), boughtAt: at(1), soldAt: at(5), pnlCents: 2000, ...more })

  it('says nothing when it agrees with the fills', () => {
    expect(tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(5), 'sell', 1, 7384)], [], [pair()])[0]).toMatchObject({ grossCents: 2000, warnings: [] })
    // A cent per contract of difference is rounding, not a disagreement.
    expect(tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(5), 'sell', 1, 7384)], [], [pair({ pnlCents: 2001 })])[0]!.warnings).toEqual([])
  })

  it('warns when it differs from the fills by more than a cent per contract, and keeps the fills’ arithmetic', () => {
    const [trade] = tradesOf([fill(at(1), 'buy', 1, 7380), fill(at(5), 'sell', 1, 7384)], [], [pair({ pnlCents: 1876 })])
    expect(trade!.grossCents).toBe(2000)
    expect(trade!.warnings).toEqual(['The report states $18.76 for it; its fills add up to $20.00.'])
  })

  it('is the money of a product with no known point value', () => {
    const zn = { contract: 'ZNH7' }
    const [trade] = tradesOf([fill(at(1), 'buy', 2, 110.5, zn), fill(at(5), 'sell', 2, 110.75, zn)], [], [pair({ ...zn, qty: 2, pnlCents: 50000 })])
    expect(trade).toMatchObject({ grossCents: 50000, warnings: [] })
  })

  it('is used only when the pairs cover exactly the contracts the trade closed', () => {
    const zn = { contract: 'ZNH7' }
    const fills = (): FileFill[] => [fill(at(1), 'buy', 2, 110.5, zn), fill(at(5), 'sell', 2, 110.75, zn)]
    expect(tradesOf(fills(), [], [pair({ ...zn, qty: 1, pnlCents: 25000 })])[0]!.grossCents).toBeNull()
    expect(tradesOf(fills(), [], [pair({ ...zn, qty: 2, pnlCents: null })])[0]!.grossCents).toBeNull()
    // A pair of another time, account or contract is another trade's.
    expect(tradesOf(fills(), [], [pair({ ...zn, qty: 2, boughtAt: at(40), soldAt: at(45) })])[0]!.grossCents).toBeNull()
    expect(tradesOf(fills(), [], [pair({ ...zn, qty: 2, account: A2 })])[0]!.grossCents).toBeNull()
  })
})

describe('trades from files', () => {
  const day = (): FileFill[] => [fill(at(1), 'buy', 1, 7380, { orderId: '11', feeCents: 62 }), fill(at(5), 'sell', 1, 7384, { orderId: '13', feeCents: 62 })]
  const dayOrders = (): FileOrder[] => [
    order('11', 'buy', 'market', { placedAt: at(1), filledAt: at(1), filledQty: 1, avgFill: p(7380) }),
    order('12', 'sell', 'stop', { stop: p(7374), status: 'canceled', placedAt: at(1) }),
    order('13', 'sell', 'limit', { limit: p(7384), status: 'filled', placedAt: at(1), filledAt: at(5), filledQty: 1, avgFill: p(7384) })
  ]
  /** What the Orders report gives as fills: one per filled order, no fill id, no fee. */
  const orderFills = (): FileFill[] => day().map((f) => ({ ...f, fillId: null, feeCents: null }))

  it('gives the trades of an Orders file alone, with stops and targets', () => {
    const trades = buildTrades([file('orders', { fills: orderFills(), orders: dayOrders() })])
    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({ grossCents: 2000, feesCents: null, stop: p(7374), target: p(7384), exitBy: 'target' })
  })

  it('gives the trades of a Fills file alone, with fees', () => {
    expect(buildTrades([file('fills', { fills: day() })])[0]).toMatchObject({ grossCents: 2000, feesCents: 124, stop: null, target: null })
  })

  it('lets the two complement each other: fills and fees from Fills, stop and target from Orders, each fill once', () => {
    const trades = buildTrades([file('orders', { fills: orderFills(), orders: dayOrders() }), file('fills', { fills: day() })])
    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({ qty: 1, grossCents: 2000, feesCents: 124, stop: p(7374), target: p(7384), exitBy: 'target' })
    expect(trades[0]!.fills.every((f) => f.fillId !== null)).toBe(true)
  })

  it('gives the same key from the Orders file, the Fills file and the pairs', () => {
    const fromOrders = buildTrades([file('orders', { fills: orderFills(), orders: dayOrders() })])
    const fromFills = buildTrades([file('fills', { fills: day() })])
    const fromPairs = buildTrades([file('performance', { accounts: [A1], pairs: [{ account: A1, contract: 'MESZ6', qty: 1, buy: p(7380), sell: p(7384), boughtAt: at(1), soldAt: at(5), pnlCents: 2000 }] })])
    expect(fromOrders[0]!.key).toBe(fromFills[0]!.key)
    expect(fromPairs[0]!.key).toBe(fromFills[0]!.key)
    expect(fromPairs[0]).toMatchObject({ direction: 'long', qty: 1, entry: p(7380), exit: p(7384), grossCents: 2000, feesCents: null })
  })

  it('adds an order’s fill where the Fills file does not reach (another contract, a later hour)', () => {
    const later = fill(at(120), 'sell', 1, 7390, { fillId: null, orderId: '31' })
    const laterOut = fill(at(125), 'buy', 1, 7386, { fillId: null, orderId: '32' })
    const other = [fill(at(2), 'buy', 1, 25200, { contract: 'MNQZ6', fillId: null, orderId: '21' }), fill(at(3), 'sell', 1, 25210, { contract: 'MNQZ6', fillId: null, orderId: '22' })]
    const trades = buildTrades([file('fills', { fills: day() }), file('orders', { fills: [...orderFills(), later, laterOut, ...other] })])
    expect(trades.map((t) => [t.root, t.direction, t.grossCents, t.feesCents])).toEqual([
      ['MES', 'long', 2000, 124],
      ['MNQ', 'long', 2000, null],
      ['MES', 'short', 2000, null]
    ])
  })

  it('counts a fill once when two files of the same report hold it', () => {
    const morning = day()
    const afternoon = [fill(at(200), 'sell', 1, 7390), fill(at(205), 'buy', 1, 7391)]
    const trades = buildTrades([file('fills', { fills: morning }), file('fills', { fills: [...morning.map((f) => ({ ...f })), ...afternoon] })])
    expect(trades.map((t) => [t.direction, t.qty, t.grossCents])).toEqual([
      ['long', 1, 2000],
      ['short', 1, -500]
    ])
    // Without ids too: the same lines of two files are the same fills, two alike lines of one file are two fills.
    const bare = (): FileFill[] => [fill(at(1), 'buy', 1, 7380, { fillId: null }), fill(at(1), 'buy', 1, 7380, { fillId: null }), fill(at(5), 'sell', 2, 7384, { fillId: null })]
    const twice = buildTrades([file('fills', { fills: bare() }), file('fills', { fills: bare() })])
    expect(twice.map((t) => [t.qty, t.grossCents])).toEqual([[2, 4000]])
    const ordersTwice = buildTrades([file('orders', { fills: orderFills(), orders: dayOrders() }), file('orders', { fills: orderFills(), orders: dayOrders() })])
    expect(ordersTwice.map((t) => [t.qty, t.grossCents, t.stop])).toEqual([[1, 2000, p(7374)]])
  })

  it('takes an order from the export that saw it filled, whichever of the two he gives first', () => {
    const entry = order('11', 'buy', 'market', { placedAt: at(1), filledAt: at(1), filledQty: 1, avgFill: p(7380) })
    const into = { ...day()[0]!, fillId: null, feeCents: null }
    // Exported while the trade was on, and again after he had moved the stop and it was hit.
    const early = file('orders', { fills: [into], orders: [entry, order('12', 'sell', 'stop', { stop: p(7374), status: 'working', placedAt: at(1) })] })
    const late = file('orders', {
      fills: [into, { ...day()[1]!, price: p(7376), orderId: '12', fillId: null, feeCents: null }],
      orders: [entry, order('12', 'sell', 'stop', { stop: p(7376), status: 'filled', placedAt: at(1), filledAt: at(5), filledQty: 1, avgFill: p(7376) })]
    })
    const [alone] = buildTrades([late])
    expect(alone).toMatchObject({ stop: p(7376), exitBy: 'stop', grossCents: -2000 })
    expect(buildTrades([early, late])).toEqual([alone])
    expect(buildTrades([late, early])).toEqual([alone])
  })

  it('uses pairs as fills only for an account and contract with no fills, and otherwise as a check', () => {
    const pairs: FilePair[] = [
      { account: A1, contract: 'MESZ6', qty: 1, buy: p(7380), sell: p(7384), boughtAt: at(1), soldAt: at(5), pnlCents: 1900 },
      { account: A1, contract: 'MNQZ6', qty: 2, buy: p(25190.5), sell: p(25200), boughtAt: at(8), soldAt: at(2), pnlCents: 3800 }
    ]
    const trades = buildTrades([file('fills', { fills: day() }), file('performance', { accounts: [A1], pairs })])
    expect(trades.map((t) => [t.root, t.direction, t.qty, t.grossCents, t.tIn, t.tOut])).toEqual([
      ['MES', 'long', 1, 2000, at(1), at(5)],
      // Sold first, bought back later: a short.
      ['MNQ', 'short', 2, 3800, at(2), at(8)]
    ])
    expect(trades[0]!.warnings).toEqual(['The report states $19.00 for it; its fills add up to $20.00.'])
    expect(trades[1]!.warnings).toEqual([])
  })

  it('builds a scale-out and a reversal from pairs as from fills', () => {
    const pairs: FilePair[] = [
      // 2 in at once, out in two steps.
      { account: A1, contract: 'MESZ6', qty: 1, buy: p(7380), sell: p(7384), boughtAt: at(1), soldAt: at(5), pnlCents: 2000 },
      { account: A1, contract: 'MESZ6', qty: 1, buy: p(7380), sell: p(7386), boughtAt: at(1), soldAt: at(7), pnlCents: 3000 },
      // Sold 2 at 10:00 while long 1: one closes the long, one opens a short.
      { account: A1, contract: 'MESZ6', qty: 1, buy: p(7388), sell: p(7390), boughtAt: at(20), soldAt: at(30), pnlCents: 1000 },
      { account: A1, contract: 'MESZ6', qty: 1, buy: p(7387), sell: p(7390), boughtAt: at(36), soldAt: at(30), pnlCents: 1500 }
    ]
    const trades = buildTrades([file('performance', { accounts: [A1], pairs })])
    expect(trades.map((t) => [t.direction, t.qty, t.tIn, t.tOut, t.grossCents])).toEqual([
      ['long', 2, at(1), at(7), 5000],
      ['long', 1, at(20), at(30), 1000],
      ['short', 1, at(30), at(36), 1500]
    ])
  })

  it('gives pairs of a report that names no account to the one account the other files name', () => {
    const pairs: FilePair[] = [{ account: null, contract: 'MNQZ6', qty: 1, buy: p(25190), sell: p(25200), boughtAt: at(2), soldAt: at(8), pnlCents: 2000 }]
    const withOther = buildTrades([file('fills', { fills: day() }), file('performance', { accounts: [], pairs })])
    expect(withOther.map((t) => t.account)).toEqual([A1, A1])
    // Alone, or beside two accounts, it stays unnamed rather than guessed.
    expect(buildTrades([file('performance', { accounts: [], pairs })])[0]!.account).toBe('')
    const two = buildTrades([file('fills', { fills: [...day(), fill(at(1), 'buy', 1, 7380, { account: A2 }), fill(at(5), 'sell', 1, 7384, { account: A2 })] }), file('performance', { accounts: [], pairs })])
    expect(two.find((t) => t.root === 'MNQ')!.account).toBe('')
  })

  it('gives nothing for no files and for files with nothing in them', () => {
    expect(buildTrades([])).toEqual([])
    expect(buildTrades([file('orders'), file('fills'), file('performance')])).toEqual([])
  })
})
