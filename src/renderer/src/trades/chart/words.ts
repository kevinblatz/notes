/** The few words the chart views say about a fit (pure). */
import { priceOf, tOf, type ChartFit } from '@shared/trades/chart'

const grouped = (value: number): string => String(value).replace(/\B(?=(\d{3})+$)/g, ',')

/** "UTC−6", "UTC+5:30", "UTC". */
export function clockName(offsetMin: number): string {
  if (offsetMin === 0) return 'UTC'
  const sign = offsetMin > 0 ? '+' : '−'
  const abs = Math.abs(offsetMin)
  return `UTC${sign}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : ''}`
}

/** A moment on the chart's own clock: "8:15". */
export function chartTime(t: number, offsetMin: number): string {
  const minutes = (((Math.floor(t / 60000) + offsetMin) % 1440) + 1440) % 1440
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** What the fit says: "7,352 to 7,420 · 8:15 to 11:00 · chart clock UTC−6". */
export function fitLine(fit: ChartFit): string {
  const low = Math.round(priceOf(fit, fit.plot.y1) / 100)
  const high = Math.round(priceOf(fit, fit.plot.y0) / 100)
  return `${grouped(Math.min(low, high))} to ${grouped(Math.max(low, high))} · ${chartTime(tOf(fit, fit.plot.x0), fit.offsetMin)} to ${chartTime(tOf(fit, fit.plot.x1), fit.offsetMin)} · chart clock ${clockName(fit.offsetMin)}`
}
