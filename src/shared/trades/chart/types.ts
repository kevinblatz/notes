/**
 * The chart reader's contract (0.3.0). He pastes one TradingView screenshot of the day; the journal
 * reads the picture's own scales (the price labels on the right, the time labels along the bottom)
 * and from then on can say at which pixel any price and any moment lie. The trades are then drawn
 * on the candles from their numbers alone.
 *
 * Picture coordinates are continuous: the pixel in column c and row r covers x from c to c + 1 and
 * y from r to r + 1. A one-pixel grid line on row 98 is at y = 98.5; a candle whose wick is drawn
 * in column 184 has its centre at x = 184.5.
 */
import type { Hundredths } from '../types'

/** How a chart picture maps to prices and moments: read from its own scales, or set by hand. Stored with the picture. */
export interface ChartFit {
  v: 1
  /** The plot area in picture pixels (inside the scales). */
  plot: { x0: number; y0: number; x1: number; y1: number }
  /** Two points of the price scale: picture y (may be fractional) and the price there. Linear between and beyond. */
  price: { y0: number; p0: Hundredths; y1: number; p1: Hundredths }
  /** Two points of the time scale: picture x and the moment there (ms since 1970 UTC). Linear between and beyond. */
  time: { x0: number; t0: number; x1: number; t1: number }
  /** The length of one candle in ms when their spacing told it; null when it did not. */
  barMs: number | null
  /** The chart's clock: minutes ahead of UTC (UTC-6 is -360). */
  offsetMin: number
  by: 'auto' | 'hand'
}

export interface ChartImage {
  width: number
  height: number
  /** RGBA, row by row, 4 bytes a pixel */
  data: Uint8ClampedArray | Uint8Array
}

/** A fill of one of the trades to be drawn: the moment and the price. */
export interface FillPoint {
  t: number
  price: Hundredths
}

export interface ChartHints {
  /** Every fill of the trades to draw. A prior for the scales (the chart must show these prices at these times) and the check of the result. May be empty: then only the labels speak and the bar for certainty is higher. */
  fills: readonly FillPoint[]
  /** Clocks the chart may be on, most likely first, as minutes ahead of UTC at the trades' time, e.g. [-360, -300, 0]. */
  offsets: readonly number[]
  /** The calendar date the chart shows, on the first of 'offsets' ("2026-12-01"): the scale's labels only say the time of day. */
  date: string
}

export type ChartRefusal = 'no-price-scale' | 'no-time-scale' | 'prices-do-not-fit' | 'times-do-not-fit' | 'not-sure'

export interface ChartReading {
  fit: ChartFit | null
  refusal: ChartRefusal | null
  /** What was read, for the line under the chart ("7,352 to 7,420, 8:15 to 11:00, UTC-6") and for tests. */
  price: { labels: number; step: Hundredths; low: Hundredths; high: Hundredths } | null
  time: { labels: number; stepMin: number; fromMin: number; toMin: number } | null
  /** Fills that lie inside the plot, and how many of those sit on a candle. */
  covered: number
  onCandles: number
  /** 0 to 1. A fit is only returned at 0.9 or more. */
  confidence: number
}

/** One trade as the overlay needs it. Moments in ms UTC; prices in hundredths; null where unknown. */
export interface TradeMark {
  id: string
  direction: 'long' | 'short' | null
  tIn: number
  tOut: number | null
  entry: Hundredths
  exit: Hundredths | null
  stop: Hundredths | null
  target: Hundredths | null
}

export interface TradeBox {
  id: string
  direction: 'long' | 'short' | null
  x0: number
  x1: number
  yEntry: number
  yExit: number | null
  yStop: number | null
  yTarget: number | null
  /** the entry lies inside the plot */
  inside: boolean
}

/** A fit is only returned at this confidence or more. */
export const MIN_CONFIDENCE = 0.9
