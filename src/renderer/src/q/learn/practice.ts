/**
 * Made-up practice bars for the candle check and its lessons. None of this is market data: every
 * price is drawn here, on a quarter-point grid, by a seeded generator, and each lesson's moment is
 * drawn on purpose ("a gap that fails", "a high taken and given back"). The same seed always draws
 * the same bars, so tests and screens never change between runs.
 */

export type Row = [price: number, quantity: number, takerBuy: number]
/** One five-minute bar. Order-flow lessons add the bar's delta and its volume at price rows. */
export type Bar = [open: number, high: number, low: number, close: number, volume: number, delta?: number, profile?: Row[]]
/** A bar in ticks above the lesson's base price: open, high, low, close. */
type Ticks = [open: number, high: number, low: number, close: number]

export const TICK = 0.25
/** Every candle lesson sits near this made-up price. It is not a market level. */
const BASE = 1000

/** A tiny seeded number source (mulberry32): the same seed always gives the same numbers in [0, 1). */
export function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Builds one lesson bar by bar. Explicit bars draw the lesson; walk() fills the rest with noise. */
function story(seed: number) {
  const next = seeded(seed)
  const ticks: Ticks[] = []
  const last = () => ticks.at(-1)?.[3] ?? 0
  return {
    ticks,
    next,
    /** One explicit bar. The open defaults to the last close, as a continuous chart has it. */
    bar(high: number, low: number, close: number, open = last()) {
      if (high < Math.max(open, close) || low > Math.min(open, close)) throw new Error('A practice bar must enclose its open and close.')
      ticks.push([open, high, low, close])
    },
    /** n bars drifting about `drift` ticks a bar, each moving up to `spread` ticks, wicks of 1 to 4 ticks. */
    walk(n: number, drift = 0, spread = 6) {
      for (let i = 0; i < n; i++) {
        const open = last()
        const close = open + Math.round(drift + (next() * 2 - 1) * spread)
        const up = 1 + Math.floor(next() * 4),
          down = 1 + Math.floor(next() * 4)
        ticks.push([open, Math.max(open, close) + up, Math.min(open, close) - down, close])
      }
    }
  }
}

const price = (base: number, t: number) => base + t * TICK

/** Candle lessons: OHLC plus a made-up volume, no order flow. */
function candles(seed: number, draw: (s: ReturnType<typeof story>) => void): Bar[] {
  const s = story(seed)
  draw(s)
  return s.ticks.map(([o, h, l, c]) => [
    price(BASE, o),
    price(BASE, h),
    price(BASE, l),
    price(BASE, c),
    8000 + Math.floor(s.next() * 30000)
  ])
}

interface Flow {
  /** Two bars, from this one, that trade heavy volume on one row. */
  heavy?: { bar: number; price: number }
  /** The share of buyers on every bar. Without it, buyers lean with the bar's direction. */
  buyers?: number
}
/** Order-flow lessons: each bar gets volume at every whole-point row it traded through, and its delta. */
function flow(seed: number, base: number, draw: (s: ReturnType<typeof story>) => void, { heavy, buyers }: Flow = {}): Bar[] {
  const s = story(seed)
  draw(s)
  return s.ticks.map(([o, h, l, c], i) => {
    const high = price(base, h),
      low = price(base, l)
    const rows: Row[] = []
    for (let p = Math.floor(low); p <= Math.floor(high); p++) {
      const quantity =
        heavy && heavy.bar <= i && i <= heavy.bar + 1 && p === heavy.price
          ? 300 + Math.floor(s.next() * 100)
          : 10 + Math.floor(s.next() * 31)
      // Never all on one side of the book.
      const lean = buyers ?? (c > o ? 0.6 : c < o ? 0.4 : 0.5)
      const share = Math.min(0.85, Math.max(0.15, lean + (s.next() - 0.5) * 0.3))
      rows.push([p, quantity, Math.round(quantity * share)])
    }
    const volume = rows.reduce((n, [, q]) => n + q, 0)
    const delta = rows.reduce((n, [, q, buy]) => n + 2 * buy - q, 0)
    return [price(base, o), high, low, price(base, c), volume, delta, rows]
  })
}

export interface Lesson {
  /** What the bars show, in plain words. */
  title: string
  /** Where the lesson's moment is, bar by bar (bar 1 is the first). */
  look: string
  /** First bar open, in ms. Chicago time, five-minute bars. */
  start: number
  bars: Bar[]
}

const at = (day: number, hour: number, minute: number) => Date.UTC(2025, 1, day, hour + 6, minute) // February is CST (UTC-6)

/** Four candle lessons (08:30 to 10:00 CT) and two order-flow lessons (one hour each). */
export const lessons = {
  gap: {
    title: 'A gap that fails',
    look: 'Bars 1 to 3 set the 08:30–08:45 range. Bar 4 closes above it. Bar 5 leaves a bullish gap above bar 3’s high, and bar 6 closes back through the whole gap.',
    start: at(11, 8, 30),
    bars: candles(11, (s) => {
      s.bar(14, -10, 6, 0)
      s.bar(22, 2, 20)
      s.bar(24, 12, 21, 19) // the opening range high
      s.bar(38, 19, 37, 21) // first close above the range
      s.bar(46, 36, 40, 37) // its low stays above bar 3's high: a gap from 24 to 36 ticks
      s.bar(42, 10, 12, 40) // closes back through the gap
      s.walk(12, -1)
    })
  },
  retest: {
    title: 'An old high retested',
    look: 'The high of bars 1 to 5 breaks on bar 6. The pullback holds above it through bar 15, two ticks clear. Bar 18 trades one tick through it.',
    start: at(12, 8, 30),
    bars: candles(12, (s) => {
      s.bar(8, -6, 5, 0)
      s.bar(12, 1, 9)
      s.bar(16, 6, 14) // the early high
      s.bar(15, 4, 7)
      s.bar(11, 2, 10)
      s.bar(24, 9, 23) // closes above it
      s.bar(31, 20, 29)
      s.bar(36, 26, 34)
      s.bar(37, 28, 30)
      s.bar(32, 24, 26)
      s.bar(28, 21, 22)
      s.bar(25, 19, 24)
      s.bar(27, 18, 20)
      s.bar(23, 18, 21)
      s.bar(26, 18, 25) // the retest holds two ticks above the old high
      s.bar(30, 23, 28)
      s.bar(29, 20, 21)
      s.bar(23, 15, 19) // one tick through
    })
  },
  sweep: {
    title: 'A high taken and given back',
    look: 'Bar 3 trades above bar 2’s high and closes back under it. Later, bar 12 takes the swing high of bar 8 and closes back under it too.',
    start: at(13, 8, 30),
    bars: candles(13, (s) => {
      s.bar(10, -4, 8, 0)
      s.bar(18, 5, 15)
      s.bar(26, 12, 13) // above bar 2's high, closes back under it
      s.bar(16, 4, 6)
      s.bar(9, -3, 0)
      s.bar(5, -7, 3) // a swing low
      s.bar(11, 1, 10)
      s.bar(20, 9, 17) // a swing high, confirmed two bars later
      s.bar(19, 10, 12)
      s.bar(14, 6, 8)
      s.bar(13, 5, 11)
      s.bar(23, 10, 15) // takes the swing high and closes back under it
      s.bar(17, 2, 4)
      s.walk(5, -2)
    })
  },
  breakout: {
    title: 'A range break and retest',
    look: 'Bars 1 to 12 stay in a range. Bar 13 closes above its high. Bar 14 dips back under that high and still closes above it.',
    start: at(14, 8, 30),
    bars: candles(14, (s) => {
      s.bar(6, -5, 3, 0)
      s.bar(9, -2, 7)
      s.bar(10, 1, 2)
      s.bar(5, -7, -4)
      s.bar(1, -9, -1)
      s.bar(6, -3, 5)
      s.bar(11, 2, 9) // the range high
      s.bar(10, 0, 1)
      s.bar(4, -6, -2)
      s.bar(3, -8, 2)
      s.bar(8, -1, 6)
      s.bar(10, 3, 8)
      s.bar(20, 7, 18) // closes above the range
      s.bar(21, 9, 15) // dips back under the old high, closes above it
      s.bar(24, 14, 22)
      s.walk(3, 2)
    })
  },
  tpo: {
    title: 'Time against volume',
    look: 'Bars 1 to 9 trade back and forth across the same four rows. Bars 10 and 11 jump higher and trade their heaviest volume on one row.',
    start: at(10, 8, 0),
    bars: flow(
      10,
      2000,
      (s) => {
        // Nine bars across the rows 2000 to 2003, then a jump that trades heavy on 2007.
        for (let i = 0; i < 9; i++) s.bar(15, 1, i % 2 ? 4 : 12, i ? undefined : 8)
        s.bar(31, 16, 29, 16)
        s.bar(32, 21, 25)
        s.bar(26, 16, 18)
      },
      { heavy: { bar: 9, price: 2007 } }
    )
  },
  delta: {
    title: 'Buying that does not lift price',
    look: 'Buyers lead most bars, so the hour’s delta is positive, yet the last close is below bar 1’s high.',
    start: at(10, 13, 0),
    bars: flow(
      16,
      2010,
      (s) => {
        s.bar(6, -3, 4, 0)
        for (const close of [6, 3, 5, 1, 2, -2, 0, -4, -3, -6, -5]) {
          const open = s.ticks.at(-1)![3]
          s.bar(Math.max(open, close) + 2, Math.min(open, close) - 2, close)
        }
      },
      { buyers: 0.62 }
    )
  }
} satisfies Record<string, Lesson>

export type LessonKey = keyof typeof lessons

/**
 * A long seeded walk of one-minute bars for tests that need many swings, gaps and breaks. Starts
 * at 08:30 CT on a made-up weekday. Volatility changes in bursts, so displacement and gaps appear.
 */
export function practiceWalk(seed: number, count: number, startAt = at(11, 8, 30)) {
  const next = seeded(seed)
  const bars: { time: number; open: number; high: number; low: number; close: number; volume: number }[] = []
  let close = BASE / TICK
  let burst = 0,
    trend = 1
  for (let i = 0; i < count; i++) {
    if (burst === 0 && next() < 0.08) {
      burst = 2 + Math.floor(next() * 3)
      trend = next() < 0.5 ? -1 : 1
    }
    const strong = burst > 0
    if (strong) burst--
    const size = strong ? 24 : 5
    const direction = strong ? trend : next() < 0.5 ? -1 : 1
    const open = close
    close = open + direction * Math.floor(next() * size) + Math.round((next() - 0.5) * 4)
    const high = Math.max(open, close) + Math.floor(next() * 5),
      low = Math.min(open, close) - Math.floor(next() * 5)
    bars.push({
      time: startAt + i * 60_000,
      open: open * TICK,
      high: high * TICK,
      low: low * TICK,
      close: close * TICK,
      volume: 100 + Math.floor(next() * 900)
    })
  }
  return bars
}
