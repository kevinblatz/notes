/** The pure part of Set the scales by hand: his typed values and his lines as a fit. */
import { cleanFit, fitByHand, type ChartFit } from '@shared/trades/chart'
import { parseClock } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'

/** "7391.50", "7,391.5", "7391" in hundredths; null for anything else. */
export function readPrice(text: string): number | null {
  const clean = text.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  return Math.round(Number(clean) * 100)
}

/** A time typed on a clock `offset` minutes ahead of UTC, on the day's date, as a moment. */
export function readMoment(text: string, day: DayKey, offset: number): number | null {
  const minutes = parseClock(text)
  if (minutes === null) return null
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return Date.UTC(y, m - 1, d) + (minutes - offset) * 60000
}

/** The fit his lines and fields make, or null while something is missing or impossible. */
export function handFitOf(
  plot: ChartFit['plot'],
  lines: { y: [number, number]; x: [number, number] },
  texts: { prices: [string, string]; times: [string, string] },
  day: DayKey,
  offset: number
): ChartFit | null {
  const p0 = readPrice(texts.prices[0])
  const p1 = readPrice(texts.prices[1])
  const t0 = readMoment(texts.times[0], day, offset)
  const t1 = readMoment(texts.times[1], day, offset)
  if (p0 === null || p1 === null || t0 === null || t1 === null) return null
  // A higher price must sit higher up, and a later time further right: anything else is a slip.
  if ((p0 - p1) * (lines.y[1] - lines.y[0]) <= 0 || (t1 - t0) * (lines.x[1] - lines.x[0]) <= 0) return null
  return cleanFit(fitByHand(plot, { y0: lines.y[0], p0, y1: lines.y[1], p1 }, { x0: lines.x[0], t0, x1: lines.x[1], t1 }, offset))
}

