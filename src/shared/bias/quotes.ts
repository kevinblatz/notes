/**
 * Prices from the chart feed: bars in, one tile's worth of numbers out.
 *
 * The feed's own summary fields are not used: its bars are. The change shown is from the last
 * price of the trading day before (the 4:00 PM Chicago close for futures) to the last price held,
 * so every tile is measured the same way and can be checked against a chart.
 */
import { LAST_YEAR, tradeDay } from './clock'
import type { Bar, Quote, TileKey } from './types'

const MAX_BARS = 12_000

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/**
 * The bars in a chart answer (`chart.result[0]`: seconds in `timestamp`, prices in
 * `indicators.quote[0]`). Rows the feed left empty are skipped; an answer that is not one gives
 * null.
 */
export function parseChart(json: unknown, strict = false): (Bar & { v?: number })[] | null {
  const result = (json as { chart?: { result?: unknown } } | null)?.chart?.result
  const first = Array.isArray(result) ? (result[0] as { timestamp?: unknown; indicators?: { quote?: unknown } } | undefined) : undefined
  const times = first?.timestamp
  const quotes = first?.indicators?.quote
  const quote = Array.isArray(quotes) ? (quotes[0] as Record<string, unknown> | undefined) : undefined
  if (!Array.isArray(times) || !quote) return null
  const column = (name: string): unknown[] => (Array.isArray(quote[name]) ? (quote[name] as unknown[]) : [])
  const opens = column('open')
  const highs = column('high')
  const lows = column('low')
  const closes = column('close')
  const volumes = column('volume')
  const bars: Bar[] = []
  let before = -Infinity
  for (let index = Math.max(0, times.length - MAX_BARS); index < times.length; index++) {
    const seconds = times[index]
    const close = closes[index]
    if (!finite(seconds) || seconds * 1000 >= LAST_YEAR || !finite(close) || seconds <= before) continue
    before = seconds
    if (strict) {
      // Research bars may never contain repaired OHLC values. Leave gaps visible.
      const o = opens[index], h = highs[index], l = lows[index], v = volumes[index]
      if (!finite(o) || !finite(h) || !finite(l) || h < Math.max(o,close) || l > Math.min(o,close) || seconds % 60) continue
      bars.push({t:seconds*1000,o,h,l,c:close,...(finite(v)&&v>=0 ? {v}: {})})
      continue
    }
    const open = finite(opens[index]) ? (opens[index] as number) : close
    const high = finite(highs[index]) ? (highs[index] as number) : Math.max(open, close)
    const low = finite(lows[index]) ? (lows[index] as number) : Math.min(open, close)
    // A bar whose high is under its low, or that does not hold its own open and close, is the feed's slip: it is squared up.
    bars.push({
      t: seconds * 1000,
      o: open,
      h: Math.max(high, open, close),
      l: Math.min(low, open, close),
      c: close
    })
  }
  return bars
}

export interface TileDef {
  key: TileKey
  label: string
  name: string
  digits: number
}

const SPARK_POINTS = 60

/** One tile's numbers from its bars (time order); null when there are none. */
export function quoteOf(def: TileDef, bars: readonly Bar[], standIn: string | null = null): Quote | null {
  const final = bars[bars.length - 1]
  if (!final) return null
  const today = tradeDay(final.t)
  let start = bars.length - 1
  while (start > 0 && tradeDay(bars[start - 1]!.t) === today) start--
  const before = start > 0 ? bars[start - 1]! : null
  const previousClose = before ? before.c : null
  const change = previousClose === null ? null : final.c - previousClose
  const count = bars.length - start
  const step = Math.max(1, Math.ceil(count / SPARK_POINTS))
  const spark: number[] = []
  for (let index = start; index < bars.length; index += step) spark.push(bars[index]!.c)
  if (spark[spark.length - 1] !== final.c) spark.push(final.c)
  return {
    key: def.key,
    label: def.label,
    name: def.name,
    digits: def.digits,
    last: final.c,
    at: final.t,
    previousClose,
    previousAt: before ? before.t : null,
    change,
    changePct: change === null || previousClose === null || previousClose === 0 ? null : (change / previousClose) * 100,
    spark,
    standIn
  }
}
