/**
 * A stretch of a day's candles as a picture to draw trades on: its size, and the fit that says where
 * a price and a moment lie on it. It is the same fit a chart he pasted is given (shared/trades/chart),
 * so one drawing serves both. Here the scales are exact, because they are made and not read. A minute
 * with no candle keeps its room: a hole in the day shows as one.
 */
import { MINUTE_MS } from '../bias/clock'
import type { ChartFit } from '../trades/chart'
import type { Hundredths } from '../trades/types'
import { between, hoursOf, morningOf, type Candle } from './day'

export interface CandlePicture {
  /** What it shows, oldest first. */
  candles: readonly Candle[]
  fit: ChartFit
  size: { width: number; height: number }
}

export interface Stretch {
  from: number
  to: number
}

export interface Span {
  tIn: number
  tOut: number | null
}

const WIDTH = 1200
const EDGE = 8
/** Room for the prices beside the candles, and for the times under them. */
const PRICES = 84
const TIMES = 44
/** A shorter stretch is drawn this long, so that a candle does not become a block. */
const LEAST_MINUTES = 60
/** The least height of a picture, in hundredths of a point: a quiet hour is not blown up into a big one. */
const LEAST_RANGE = 400

const AFTER_MS = 15 * MINUTE_MS
const BEFORE_MS = 45 * MINUTE_MS
/** Empty room after the entry while it is not said how it went: always the same, so that it says nothing. */
const AHEAD_MS = 10 * MINUTE_MS

export const minuteOf = (t: number): number => Math.floor(t / MINUTE_MS) * MINUTE_MS

/** Nothing before the day opened. */
const inDay = (day: string, { from, to }: Stretch): Stretch => ({ from: Math.max(from, hoursOf(day)?.open ?? from), to })

/** What the day page shows: 8:25 AM (a quarter of an hour before the first entry when that is earlier) to a quarter of an hour after the last exit. */
export function dayStretch(day: string, spans: readonly Span[]): Stretch {
  const first = Math.min(...spans.map((span) => span.tIn))
  const last = Math.max(...spans.map((span) => span.tOut ?? span.tIn))
  return inDay(day, { from: Math.min(morningOf(day), first - AFTER_MS), to: last + AFTER_MS })
}

/** What one trade is shown with: three quarters of an hour before it, a quarter after. */
export const tradeStretch = (day: string, { tIn, tOut }: Span): Stretch => inDay(day, { from: tIn - BEFORE_MS, to: (tOut ?? tIn) + AFTER_MS })

/**
 * The same stretch as it was when he got in. The candle of the entry's own minute is left out: it
 * was not finished, and how it ended is already part of what came after.
 */
export const beforeStretch = (day: string, { tIn }: Pick<Span, 'tIn'>): Stretch => inDay(day, { from: tIn - BEFORE_MS, to: minuteOf(tIn) + AHEAD_MS })

export interface PictureOptions extends Stretch {
  /** Width over height. */
  aspect: number
  /** The clock of the times he reads, in minutes ahead of UTC. */
  offsetMin: number
  /** Prices to keep in the picture (a stop, a target) as long as they do not press the candles flat. */
  prices?: readonly Hundredths[]
}

/** The candles of a stretch with their scales; null when there are none. */
export function pictureOf(candles: readonly Candle[], { from, to, aspect, offsetMin, prices = [] }: PictureOptions): CandlePicture | null {
  const t0 = minuteOf(from)
  const t1 = Math.max(minuteOf(to), t0 + (LEAST_MINUTES - 1) * MINUTE_MS)
  const shown = between(candles, t0, t1)
  if (shown.length === 0) return null
  const low = Math.min(...shown.map((candle) => candle.l))
  const high = Math.max(...shown.map((candle) => candle.h))
  const reach = Math.max(high - low, LEAST_RANGE)
  const near = prices.filter((price) => price >= low - reach && price <= high + reach)
  const bottom = Math.min(low, ...near)
  const top = Math.max(high, ...near)
  const pad = Math.max((top - bottom) * 0.06, (LEAST_RANGE - (top - bottom)) / 2)
  const height = Math.round(WIDTH / aspect)
  const plot = { x0: EDGE, y0: EDGE, x1: WIDTH - PRICES, y1: height - TIMES }
  const minutes = (t1 - t0) / MINUTE_MS + 1
  const bar = (plot.x1 - plot.x0) / minutes
  return {
    candles: shown,
    size: { width: WIDTH, height },
    fit: {
      v: 1,
      plot,
      price: { y0: plot.y0, p0: Math.ceil(top + pad), y1: plot.y1, p1: Math.floor(bottom - pad) },
      time: { x0: plot.x0 + bar / 2, t0, x1: plot.x1 - bar / 2, t1 },
      barMs: MINUTE_MS,
      offsetMin,
      by: 'auto'
    }
  }
}

/** The minutes of a picture the feed left out, up to its last candle. */
export function missingIn({ candles, fit }: Pick<CandlePicture, 'candles' | 'fit'>): number {
  const last = candles[candles.length - 1]
  return last ? (last.t - fit.time.t0) / MINUTE_MS + 1 - candles.length : 0
}

/** One-minute candles joined into longer ones, each named by the clock minute it begins in (9:30, 9:35 …). */
export function joined(candles: readonly Candle[], minutes: number): Candle[] {
  if (minutes <= 1) return [...candles]
  const length = minutes * MINUTE_MS
  const out: Candle[] = []
  for (const candle of candles) {
    const t = Math.floor(candle.t / length) * length
    const last = out[out.length - 1]
    if (last?.t === t) out[out.length - 1] = { t, o: last.o, h: Math.max(last.h, candle.h), l: Math.min(last.l, candle.l), c: candle.c }
    else out.push({ ...candle, t })
  }
  return out
}

/** The first of these steps that keeps two marks at least `least` apart when one unit is `per` wide. */
export const stepOf = (steps: readonly number[], per: number, least: number): number => steps.find((step) => step * per >= least) ?? steps[steps.length - 1]!
