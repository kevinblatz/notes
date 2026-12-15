/**
 * From a fit to pixels and back: plain arithmetic, so the window's drawing can rely on it exactly.
 */
import { describe, expect, it } from 'vitest'
import { cleanFit, fitByHand, priceOf, tOf, tradeBoxes, viewOf, xOf, yOf, type ChartFit, type TradeMark } from '@shared/trades/chart'

const MIN = 60_000
const at = (hm: string): number => Date.parse(`2026-12-01T${hm}:00Z`)
/** A 1-minute chart: 15:30 UTC at x 766.5, 10 px a minute; 7,200.00 at y 98.5, 10 px a point. */
const fit: ChartFit = {
  v: 1,
  plot: { x0: 14, y0: 36, x1: 1718, y1: 815 },
  price: { y0: 98.5, p0: 720000, y1: 778.5, p1: 713200 },
  time: { x0: 766.5, t0: at('15:30'), x1: 1366.5, t1: at('16:30') },
  barMs: MIN,
  offsetMin: -360,
  by: 'auto'
}

describe('chart geometry', () => {
  it('maps prices to rows and back', () => {
    expect(yOf(fit, 720000)).toBe(98.5)
    expect(yOf(fit, 716000)).toBe(498.5)
    for (const p of [713200, 715025, 720000, 723075]) expect(priceOf(fit, yOf(fit, p))).toBe(p)
    expect(priceOf(fit, 98.5 + 2.5)).toBe(719975)
  })

  it('snaps a moment to its candle: 15:38:20 belongs to the 15:38 candle', () => {
    expect(xOf(fit, at('15:38') + 20_000)).toBe(766.5 + 80)
    expect(xOf(fit, at('15:38') + 59_999)).toBe(766.5 + 80)
    expect(xOf(fit, at('15:39'))).toBe(766.5 + 90)
    // Before the first point too.
    expect(xOf(fit, at('15:20') - 1)).toBe(766.5 - 110)
    // tOf gives the candle under x (half a candle either side of its centre); xOf of that is its centre.
    expect(tOf(fit, 766.5 + 84)).toBe(at('15:38'))
    expect(tOf(fit, 766.5 + 76)).toBe(at('15:38'))
    expect(xOf(fit, tOf(fit, 853))).toBe(856.5)
  })

  it('does not snap when the candles are not known', () => {
    const loose = { ...fit, barMs: null }
    expect(xOf(loose, at('15:38') + 30_000)).toBe(766.5 + 85)
    for (const t of [at('15:30'), at('15:38') + 20_000, at('17:01') + 1]) expect(tOf(loose, xOf(loose, t))).toBe(t)
  })

  it('a fit by hand orders the plot, rounds its numbers and never snaps', () => {
    const hand = fitByHand({ x0: 900, y0: 800, x1: 10, y1: 30 }, { y0: 100, p0: 720000.4, y1: 500, p1: 716000 }, { x0: 100, t0: at('15:00'), x1: 700, t1: at('16:00') }, -360)
    expect(hand.plot).toEqual({ x0: 10, y0: 30, x1: 900, y1: 800 })
    expect(hand.price.p0).toBe(720000)
    expect(hand.by).toBe('hand')
    expect(hand.barMs).toBeNull()
    expect(xOf(hand, at('15:30'))).toBe(400)
    expect(cleanFit(hand)).toEqual(hand)
  })

  it('draws a long with stop and target, a short, one still open, one outside the plot', () => {
    const marks: TradeMark[] = [
      { id: 'long', direction: 'long', tIn: at('15:36') + 41_000, tOut: at('15:47') + 16_000, entry: 717150, exit: 718500, stop: 716500, target: 719675 },
      { id: 'short', direction: 'short', tIn: at('15:49') + 12_000, tOut: at('15:50') + 37_000, entry: 718325, exit: 718725, stop: 718700, target: 717050 },
      { id: 'open', direction: null, tIn: at('16:10'), tOut: null, entry: 718000, exit: null, stop: null, target: null },
      { id: 'away', direction: 'long', tIn: at('19:00'), tOut: at('19:05'), entry: 738000, exit: 738100, stop: null, target: null }
    ]
    const [long, short, open, away] = tradeBoxes(fit, marks)
    expect(long).toEqual({ id: 'long', direction: 'long', x0: 826.5, x1: 936.5, yEntry: yOf(fit, 717150), yExit: yOf(fit, 718500), yStop: yOf(fit, 716500), yTarget: yOf(fit, 719675), inside: true })
    // A long's target is above its entry, its stop below.
    expect(long!.yTarget!).toBeLessThan(long!.yEntry)
    expect(long!.yStop!).toBeGreaterThan(long!.yEntry)
    expect(short!.x0).toBe(956.5)
    expect(short!.x1).toBe(966.5)
    expect(short!.yStop!).toBeLessThan(short!.yEntry)
    // Open: twelve candles wide from its entry, nothing else known.
    expect(open!.x1 - open!.x0).toBe(120)
    expect(open!.yExit).toBeNull()
    expect(away!.inside).toBe(false)
    // An open trade near the right edge stops at the plot.
    const [late] = tradeBoxes(fit, [{ ...marks[2]!, tIn: at('17:05') }])
    expect(late!.x1).toBe(fit.plot.x1)
  })

  it('frames one trade: room around it, inside the plot, at the aspect asked', () => {
    const [box] = tradeBoxes(fit, [{ id: 'a', direction: 'long', tIn: at('15:36'), tOut: at('15:47'), entry: 717150, exit: 718500, stop: 716500, target: 719675 }])
    const view = viewOf(fit, box!, { width: 1814, height: 925 }, 16 / 9)
    expect(view.width / view.height).toBeCloseTo(16 / 9, 6)
    expect(view.x).toBeLessThan(box!.x0)
    expect(view.x + view.width).toBeGreaterThan(box!.x1)
    expect(view.y).toBeLessThan(box!.yTarget!)
    expect(view.y + view.height).toBeGreaterThan(box!.yStop!)
    expect(view.x).toBeGreaterThanOrEqual(fit.plot.x0)
    expect(view.y + view.height).toBeLessThanOrEqual(fit.plot.y1)
    // Never smaller than the minimum asked.
    const [tiny] = tradeBoxes(fit, [{ id: 't', direction: 'long', tIn: at('15:36'), tOut: at('15:36'), entry: 717150, exit: 717175, stop: null, target: null }])
    const small = viewOf(fit, tiny!, { width: 1814, height: 925 }, 4 / 3, { width: 400, height: 300 })
    expect(small.width).toBeGreaterThanOrEqual(400 - 1e-9)
    expect(small.height).toBeGreaterThanOrEqual(300 - 1e-9)
    expect(small.width / small.height).toBeCloseTo(4 / 3, 6)
    // A box at the corner is clamped into the plot.
    const [corner] = tradeBoxes(fit, [{ id: 'c', direction: 'short', tIn: at('14:20'), tOut: at('14:22'), entry: 720300, exit: 720200, stop: 720400, target: null }])
    const clamped = viewOf(fit, corner!, { width: 1814, height: 925 }, 2)
    expect(clamped.x).toBe(fit.plot.x0)
    expect(clamped.y).toBe(fit.plot.y0)
    // A view larger than the plot shrinks to the plot, keeping the aspect.
    const wide = viewOf(fit, box!, { width: 1814, height: 925 }, 10, { width: 5000, height: 10 })
    expect(wide.width).toBeLessThanOrEqual(fit.plot.x1 - fit.plot.x0 + 1e-9)
    expect(wide.width / wide.height).toBeCloseTo(10, 6)
  })

  it('cleanFit keeps a good fit and rejects junk', () => {
    expect(cleanFit(fit)).toEqual(fit)
    expect(cleanFit(JSON.parse(JSON.stringify(fit)))).toEqual(fit)
    const junk: unknown[] = [
      null, 'fit', 42, [], {},
      { ...fit, v: 2 },
      { ...fit, plot: { ...fit.plot, x1: Number.NaN } },
      { ...fit, plot: { ...fit.plot, x1: 10 } },
      { ...fit, price: { ...fit.price, y1: 98.5 } },
      { ...fit, price: { ...fit.price, p1: 720000 } },
      { ...fit, price: { ...fit.price, p0: '720000' } },
      { ...fit, time: { ...fit.time, t1: fit.time.t0 } },
      { ...fit, time: { ...fit.time, x0: Infinity } },
      { ...fit, barMs: 0 },
      { ...fit, barMs: -60000 },
      { ...fit, offsetMin: 2000 },
      { ...fit, offsetMin: undefined },
      { ...fit, by: 'robot' }
    ]
    for (const value of junk) expect(cleanFit(value), JSON.stringify(value)).toBeNull()
  })
})
