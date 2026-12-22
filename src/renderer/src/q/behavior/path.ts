import type { CandleBar } from '@shared/qCandles'

export type Bars = {
  bars: readonly Pick<CandleBar, 'open' | 'high' | 'low' | 'close' | 'time'>[]
  intervalMs: number
  symbol: string
}
export type Side = 'long' | 'short'
export type Horizon = 15 | 30 | 60
export interface PathRead {
  at: number
  until: number
  open: number
  close: number
  low: number
  high: number
  move: number
  aligned: boolean | null
  adverse: number
  favorable: number
}
export type Coverage = 'missing' | 'market' | 'interval' | 'time' | 'outside' | 'gap' | 'future' | 'bad prices'
export const issues: Record<Coverage, string> = {
  missing: 'No candles selected',
  market: 'Symbol differs or is missing',
  interval: 'Need 1–5 min candles fitting the window',
  time: 'Missing time',
  outside: 'Outside file dates',
  gap: 'Gap in candles',
  future: 'Window still open',
  'bad prices': 'Invalid OHLC'
}
// Starts at a full bar boundary, never inside an entry or exit candle.
// A strict step check prevents skipping the overnight break, a gap or bad row.
export function pathAfter(
  data: Bars | undefined,
  symbol: string | undefined,
  at: number | null,
  side: Side,
  horizon: Horizon,
  now: number
): PathRead | Coverage {
  if (!data || !data.bars.length) return 'missing'
  if (!symbol || symbol.toUpperCase() !== data.symbol.toUpperCase()) return 'market'
  const bars = data.bars,
    step = data.intervalMs
  if (!Number.isSafeInteger(step) || step < 60_000 || step > 300_000 || (horizon * 60_000) % step !== 0) return 'interval'
  if (at === null || !Number.isFinite(at)) return 'time'
  let left = 0,
    right = bars.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (bars[mid]!.time < at) left = mid + 1
    else right = mid
  }
  const start = bars[left],
    count = (horizon * 60_000) / step
  if (!start || start.time - at >= step) return !start || at < bars[0]!.time ? 'outside' : 'gap'
  if (start.time + count * step > now) return 'future'
  if (left + count > bars.length) return 'outside'
  let lo = Infinity,
    hi = -Infinity
  for (let i = 0; i < count; i++) {
    const b = bars[left + i]!
    if (b.time !== start.time + i * step) return 'gap'
    if (
      ![b.open, b.close, b.high, b.low].every(Number.isFinite) ||
      b.low > Math.min(b.open, b.close) ||
      b.high < Math.max(b.open, b.close)
    )
      return 'bad prices'
    lo = Math.min(lo, b.low)
    hi = Math.max(hi, b.high)
  }
  const open = start.open,
    close = bars[left + count - 1]!.close,
    move = (close - open) * (side === 'long' ? 1 : -1)
  return {
    at: start.time,
    until: start.time + count * step,
    open,
    close,
    low: lo,
    high: hi,
    move,
    aligned: move === 0 ? null : move > 0,
    adverse: side === 'long' ? open - lo : hi - open,
    favorable: side === 'long' ? hi - open : open - lo
  }
}

/**
 * The same out of several sets of candles, his own choice first: the first one that holds the whole
 * move. When none does, the reason of the one that came closest (a hole in the right market says
 * more than another market).
 */
export function pathThrough(
  sets: readonly (Bars | undefined)[],
  ...[symbol, at, side, horizon, now]: [symbol: string | undefined, at: number | null, side: Side, horizon: Horizon, now: number]
): PathRead | Coverage {
  let reason: Coverage = 'missing'
  for (const data of sets) {
    const read = pathAfter(data, symbol, at, side, horizon, now)
    if (typeof read === 'object') return read
    if (reason === 'missing' || (reason === 'market' && read !== 'missing')) reason = read
  }
  return reason
}
