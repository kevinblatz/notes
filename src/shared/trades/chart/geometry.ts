/**
 * From a fit to pixels and back. Everything here is plain arithmetic on the two points of each
 * scale: nothing looks at the picture, so a fit set by hand works exactly like one read from it.
 */
import type { Hundredths } from '../types'
import type { ChartFit, TradeBox, TradeMark } from './types'

export type { TradeBox, TradeMark } from './types'

/** A trade with no Out time is drawn this many candles wide (or this share of the plot when the candles are not known). */
export const OPEN_TRADE_BARS = 12
export const OPEN_TRADE_PLOT_SHARE = 0.08
/** The smallest view `viewOf` gives when none is asked for. */
export const DEFAULT_MIN_VIEW = { width: 240, height: 160 } as const

const linear = (v: number, a0: number, b0: number, a1: number, b1: number): number => b0 + ((v - a0) * (b1 - b0)) / (a1 - a0)

/**
 * The opening time of the candle a moment belongs to. A candle is named by its opening time:
 * 09:38:20 on a 1-minute chart belongs to the 09:38 candle. The first point of the time scale is
 * always a candle's opening time (a label stands under a candle), so candles are counted from it.
 */
function candleOpen(fit: ChartFit, t: number): number {
  const { barMs } = fit
  if (barMs === null || !(barMs > 0)) return t
  return fit.time.t0 + Math.floor((t - fit.time.t0) / barMs) * barMs
}

/** The picture x of a moment. Snaps to the candle's centre when barMs is known. */
export function xOf(fit: ChartFit, t: number): number {
  const { x0, t0, x1, t1 } = fit.time
  return linear(candleOpen(fit, t), t0, x0, t1, x1)
}

/** The picture y of a price. */
export function yOf(fit: ChartFit, price: Hundredths): number {
  const { y0, p0, y1, p1 } = fit.price
  return linear(price, p0, y0, p1, y1)
}

/**
 * The moment at a picture x. When barMs is known this is the opening time of the candle under x
 * (a candle reaches half a candle to each side of its centre), so xOf(tOf(x)) is that candle's
 * centre. Otherwise it is the plain linear reading, to the millisecond.
 */
export function tOf(fit: ChartFit, x: number): number {
  const { x0, t0, x1, t1 } = fit.time
  const t = linear(x, x0, t0, x1, t1)
  const { barMs } = fit
  if (barMs === null || !(barMs > 0)) return Math.round(t)
  return t0 + Math.round((t - t0) / barMs) * barMs
}

/** The price at a picture y, to the nearest hundredth. */
export function priceOf(fit: ChartFit, y: number): Hundredths {
  const { y0, p0, y1, p1 } = fit.price
  const price = Math.round(linear(y, y0, p0, y1, p1))
  return price === 0 ? 0 : price
}

/** A fit made by hand from two price points and two time points he set. The candles are not known, so nothing snaps. */
export function fitByHand(plot: ChartFit['plot'], price: ChartFit['price'], time: ChartFit['time'], offsetMin: number): ChartFit {
  return {
    v: 1,
    plot: { x0: Math.min(plot.x0, plot.x1), y0: Math.min(plot.y0, plot.y1), x1: Math.max(plot.x0, plot.x1), y1: Math.max(plot.y0, plot.y1) },
    price: { y0: price.y0, p0: Math.round(price.p0), y1: price.y1, p1: Math.round(price.p1) },
    time: { x0: time.x0, t0: Math.round(time.t0), x1: time.x1, t1: Math.round(time.t1) },
    barMs: null,
    offsetMin,
    by: 'hand'
  }
}

/** Pixels from one candle's centre to the next; null when the candles are not known. */
export function barWidthOf(fit: ChartFit): number | null {
  if (fit.barMs === null || !(fit.barMs > 0)) return null
  const { x0, t0, x1, t1 } = fit.time
  return Math.abs(((x1 - x0) * fit.barMs) / (t1 - t0))
}

/**
 * Every trade as a position box: from the In candle to the Out candle, with the four prices as
 * picture y. A trade with no Out time gets a nominal width (OPEN_TRADE_BARS candles), never past
 * the plot's right edge: the journal does not know how long it ran and must not pretend to.
 * x0 may equal x1 (In and Out on the same candle).
 */
export function tradeBoxes(fit: ChartFit, marks: readonly TradeMark[]): TradeBox[] {
  const { plot } = fit
  const nominal = (barWidthOf(fit) ?? 0) * OPEN_TRADE_BARS || (plot.x1 - plot.x0) * OPEN_TRADE_PLOT_SHARE
  const yOrNull = (price: Hundredths | null): number | null => (price === null ? null : yOf(fit, price))
  return marks.map(mark => {
    const xIn = xOf(fit, mark.tIn)
    const xOut = mark.tOut === null ? Math.max(xIn, Math.min(xIn + nominal, plot.x1)) : xOf(fit, mark.tOut)
    const yEntry = yOf(fit, mark.entry)
    return {
      id: mark.id,
      direction: mark.direction,
      x0: Math.min(xIn, xOut),
      x1: Math.max(xIn, xOut),
      yEntry,
      yExit: yOrNull(mark.exit),
      yStop: yOrNull(mark.stop),
      yTarget: yOrNull(mark.target),
      inside: xIn >= plot.x0 && xIn <= plot.x1 && yEntry >= plot.y0 && yEntry <= plot.y1
    }
  })
}

/**
 * The part of the picture to show for one trade: its box with room around it (time before and
 * after, price above and below), clamped to the plot, never narrower or lower than `min` pixels,
 * with the aspect ratio asked for (width over height). When the plot itself is smaller than what
 * is asked, the view is the largest rectangle of that aspect the plot holds.
 */
export function viewOf(
  fit: ChartFit,
  box: TradeBox,
  picture: { width: number; height: number },
  aspect: number,
  min: { width: number; height: number } = DEFAULT_MIN_VIEW
): { x: number; y: number; width: number; height: number } {
  // The plot, kept inside the picture (a plot set by hand may reach past it).
  const left = Math.max(0, Math.min(fit.plot.x0, picture.width))
  const right = Math.max(left, Math.min(fit.plot.x1, picture.width))
  const top = Math.max(0, Math.min(fit.plot.y0, picture.height))
  const bottom = Math.max(top, Math.min(fit.plot.y1, picture.height))
  const plotW = right - left
  const plotH = bottom - top
  const ratio = aspect > 0 && Number.isFinite(aspect) ? aspect : plotH > 0 ? plotW / plotH : 1

  const ys = [box.yEntry, box.yExit, box.yStop, box.yTarget].filter((y): y is number => y !== null)
  const boxTop = Math.min(...ys)
  const boxBottom = Math.max(...ys)
  // Room: half the box again on each side in time, a third in price, and never less than a slice of the plot.
  const padX = Math.max((box.x1 - box.x0) * 0.5, plotW * 0.06)
  const padY = Math.max((boxBottom - boxTop) * 0.35, plotH * 0.06)
  let width = Math.max(box.x1 - box.x0 + 2 * padX, min.width)
  let height = Math.max(boxBottom - boxTop + 2 * padY, min.height)
  // Grow the short side to the aspect, then shrink both when the plot cannot hold it.
  if (width / height < ratio) width = height * ratio
  else height = width / ratio
  const shrink = Math.min(1, plotW > 0 ? plotW / width : 0, plotH > 0 ? plotH / height : 0)
  width *= shrink
  height *= shrink

  const centreX = (box.x0 + box.x1) / 2
  const centreY = (boxTop + boxBottom) / 2
  const x = Math.max(left, Math.min(centreX - width / 2, right - width))
  const y = Math.max(top, Math.min(centreY - height / 2, bottom - height))
  return { x, y, width, height }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Further from UTC than any clock on earth (UTC+14, UTC-12) is junk. */
const MAX_OFFSET_MIN = 14 * 60

/** A sanitiser for stored fits: null unless every number is finite and the two points of each scale differ. */
export function cleanFit(value: unknown): ChartFit | null {
  if (!isObject(value) || value.v !== 1) return null
  const { plot, price, time, barMs, offsetMin, by } = value
  if (!isObject(plot) || !isObject(price) || !isObject(time)) return null
  if (!finite(plot.x0) || !finite(plot.y0) || !finite(plot.x1) || !finite(plot.y1)) return null
  if (!(plot.x1 > plot.x0) || !(plot.y1 > plot.y0)) return null
  if (!finite(price.y0) || !finite(price.p0) || !finite(price.y1) || !finite(price.p1)) return null
  if (price.y0 === price.y1 || Math.round(price.p0) === Math.round(price.p1)) return null
  if (!finite(time.x0) || !finite(time.t0) || !finite(time.x1) || !finite(time.t1)) return null
  if (time.x0 === time.x1 || Math.round(time.t0) === Math.round(time.t1)) return null
  if (barMs !== null && !(finite(barMs) && barMs > 0)) return null
  if (!finite(offsetMin) || Math.abs(offsetMin) > MAX_OFFSET_MIN) return null
  if (by !== 'auto' && by !== 'hand') return null
  return {
    v: 1,
    plot: { x0: plot.x0, y0: plot.y0, x1: plot.x1, y1: plot.y1 },
    price: { y0: price.y0, p0: Math.round(price.p0), y1: price.y1, p1: Math.round(price.p1) },
    time: { x0: time.x0, t0: Math.round(time.t0), x1: time.x1, t1: Math.round(time.t1) },
    barMs,
    offsetMin,
    by
  }
}
