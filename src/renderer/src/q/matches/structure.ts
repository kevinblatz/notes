import type { CandleBar } from '@shared/qCandles'
import type { EntryData } from '@shared/trades/types'
import { ctParts, ctMoment, GLOBEX_OPEN_MIN, shiftDay } from '@shared/bias/clock'

type Bar = Pick<CandleBar, 'open' | 'close' | 'high' | 'low' | 'time' | 'volume'>
export type History = { bars: readonly Bar[]; symbol: string; intervalMs: number }

export interface Structure {
  bars: readonly Bar[]
  closes: number[]
  bodies: number[]
  displacement: number
  pullback: number
  gap: number
  sweep: number
  alignment: number | null
  highDistance: number | null
  lowDistance: number | null
  vwapDistance: number | null
  features: string[]
}

export const windowSize = 24
const clamp = (x: number, limit = 1) => Math.max(-limit, Math.min(limit, x))
const hi = (bars: readonly Bar[]) => Math.max(...bars.map((b) => b.high))
const lo = (bars: readonly Bar[]) => Math.min(...bars.map((b) => b.low))
const valid = (b: Bar) =>
  [b.open, b.high, b.low, b.close, b.time].every(Number.isFinite) &&
  b.high >= Math.max(b.open, b.close) &&
  b.low <= Math.min(b.open, b.close)

function firstAt(bars: readonly Bar[], at: number) {
  let l = 0,
    h = bars.length
  while (l < h) {
    const m = l + Math.floor((h - l) / 2)
    if (bars[m]!.time < at) l = m + 1
    else h = m
  }
  return l
}

function continuous(bars: readonly Bar[], step: number) {
  return bars.length > 0 && bars.every((b, i) => valid(b) && (!i || b.time - bars[i - 1]!.time === step))
}

/** 17:00 CT through the last full bar available at the decision. VWAP is
 * explicitly a candle approximation. Never project the end-of-day range back. */
function levels(bars: readonly Bar[], end: number, intervalMs: number, close: number, atr: number) {
  const missing = { highDistance: null, lowDistance: null, vwapDistance: null }
  if (intervalMs < 30_000 || intervalMs > 3_600_000) return missing
  const local = ctParts(bars[end - 1]!.time)
  const anchor = ctMoment(local.minutes >= GLOBEX_OPEN_MIN ? local.day : shiftDay(local.day, -1), GLOBEX_OPEN_MIN)
  const i = firstAt(bars, anchor)
  if (i >= end - 3 || bars[i]!.time !== anchor || end - i > 3000) return missing
  const session = bars.slice(i, end)
  if (!continuous(session, intervalMs)) return missing
  const sum = session.reduce((a, b) => a + (b.volume ?? NaN), 0)
  const weight = session.reduce((a, b) => a + ((b.high + b.low + b.close) / 3) * (b.volume ?? NaN), 0)
  return {
    highDistance: (hi(session) - close) / atr,
    lowDistance: (close - lo(session)) / atr,
    vwapDistance: sum > 0 && Number.isFinite(weight) ? (close - weight / sum) / atr : null
  }
}

/** All bars are stamped at their opening. Require 24 consecutive *closed* bars
 * immediately before the decision, on the exact symbol and at the same cadence. */
export function structureAt(series: History | undefined, symbol: string | undefined, at: number | null): Structure | null {
  if (!series || !symbol || symbol !== series.symbol || at === null || !Number.isFinite(at)) return null
  const { intervalMs: step, bars: all } = series
  if (!Number.isSafeInteger(step) || step < 1000 || step > 3_600_000) return null
  const end = firstAt(all, at - step + 1)
  if (end < windowSize) return null
  const bars = all.slice(end - windowSize, end)
  const last = bars.at(-1)!
  if (last.time + step > at || last.time + 2 * step <= at || !continuous(bars, step)) return null
  const base = lo(bars),
    range = hi(bars) - base
  const atr =
    bars.reduce((sum, b, i) => {
      const prior = bars[i - 1]?.close ?? b.open
      return sum + Math.max(b.high, prior) - Math.min(b.low, prior)
    }, 0) / bars.length
  if (!(range > 0 && atr > 0)) return null
  const closes = bars.map((b) => (b.close - base) / range)
  const bodies = bars.map((b) => clamp((b.close - b.open) / atr, 3))
  const displacement = (last.close - bars.at(-4)!.close) / atr
  const move = last.close - bars[0]!.open
  const pullback = move >= 0 ? 1 - closes.at(-1)! : closes.at(-1)!
  let sweep = 0,
    gap = 0
  for (let i = windowSize - 5; i < windowSize; i++) {
    const b = bars[i]!,
      prior = bars[i - 2]!,
      swing = bars.slice(i - 8, i)
    const high = hi(swing),
      low = lo(swing)
    const sweptHigh = b.high > high && b.close < high
    const sweptLow = b.low < low && b.close > low
    if (sweptHigh !== sweptLow) sweep = sweptHigh ? -1 : 1
    if (b.low > prior.high) gap = (b.low - prior.high) / atr
    else if (b.high < prior.low) gap = (b.high - prior.low) / atr
  }
  // Compare the latest window to the preceding 24 bars.
  const wider = all.slice(Math.max(0, end - 2 * windowSize), end - windowSize)
  const alignment =
    wider.length === windowSize && continuous(wider, step) && wider.at(-1)!.time + step === bars[0]!.time
      ? Math.sign(move) * Math.sign(wider.at(-1)!.close - wider[0]!.open)
      : null
  const distances = levels(all, end, step, last.close, atr)
  const features = [
    sweep > 0 ? 'Low swept' : sweep < 0 ? 'High swept' : '',
    gap > 0 ? 'Bullish FVG' : gap < 0 ? 'Bearish FVG' : '',
    displacement >= 1.5 ? 'Strong push up' : displacement <= -1.5 ? 'Strong push down' : '',
    alignment === 1 ? 'Aligned moves' : alignment === -1 ? 'Opposing moves' : '',
    distances.highDistance !== null && distances.highDistance < 1 ? 'Near session high' : '',
    distances.lowDistance !== null && distances.lowDistance < 1 ? 'Near session low' : '',
    distances.vwapDistance === null
      ? ''
      : Math.abs(distances.vwapDistance) < 0.5
        ? 'Near VWAP'
        : distances.vwapDistance > 0
          ? 'Above VWAP'
          : 'Below VWAP'
  ].filter(Boolean)
  return { bars, closes, bodies, displacement, pullback, gap, sweep, alignment, ...distances, features }
}

const difference = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]!), 0) / a.length
export function structuralSimilarity(a: Structure, b: Structure) {
  let total = 0,
    score = 0
  function compare(x: number | null, y: number | null, limit: number, weight: number) {
    if (x === null || y === null) return
    score += Math.max(0, 1 - Math.abs(x - y) / limit) * weight
    total += weight
  }
  compare(difference(a.closes, b.closes), 0, 0.48, 40)
  compare(difference(a.bodies, b.bodies), 0, 1.2, 12)
  compare(a.displacement, b.displacement, 4, 12)
  compare(a.pullback, b.pullback, 0.75, 8)
  if (a.gap || b.gap) compare(a.gap, b.gap, 0.75, 7)
  if (a.sweep || b.sweep) compare(a.sweep, b.sweep, 1.15, 7)
  compare(a.alignment, b.alignment, 2, 6)
  compare(a.highDistance, b.highDistance, 5, 4)
  compare(a.lowDistance, b.lowDistance, 5, 4)
  compare(a.vwapDistance, b.vwapDistance, 3, 6)
  return score / total
}

/** Post-ranking diagnostic only. Discard the entry and exit bars if not wholly
 * inside the position, and never infer risk from a default stop distance. */
export function adverseR(
  series: History | undefined,
  d: EntryData,
  symbol: string | undefined,
  start: number | null,
  end: number | null
) {
  if (
    !series ||
    !symbol ||
    series.symbol !== symbol ||
    !d.direction ||
    d.entryPrice === null ||
    start === null ||
    end === null ||
    end <= start ||
    d.origins.direction?.from === 'default' ||
    d.origins.entryPrice?.from === 'default'
  )
    return null
  const { bars, intervalMs: step } = series
  if (!(step > 0)) return null
  const price = d.entryPrice / 100,
    side = d.direction === 'long' ? 1 : -1
  const risk =
    d.stopPrice !== null && d.origins.stopPrice?.from !== 'default'
      ? (price - d.stopPrice / 100) * side
      : d.stopDistance !== null && d.origins.stopDistance?.from !== 'default'
        ? d.stopDistance / 100
        : 0
  if (!(risk > 0)) return null
  const i = firstAt(bars, start),
    j = firstAt(bars, end - step + 1)
  if (i >= j || bars[i]!.time - start >= step || end - (bars[j - 1]!.time + step) >= step) return null
  let adverse = 0
  for (let p = i; p < j; p++) {
    const b = bars[p]!
    if (!valid(b) || (p > i && b.time - bars[p - 1]!.time !== step)) return null
    adverse = Math.max(adverse, side > 0 ? price - b.low : b.high - price)
  }
  return adverse / risk
}

/** Optional context shown alongside a score. Resample only fully observed bars
 * ending before the decision. A missing bar stops the window. The score keeps
 * its own original 24 bars, regardless of the viewing interval. */
export function contextBars(series: History, at: number, interval: number, count = 96): Bar[] {
  const { bars, intervalMs: base } = series
  if (!Number.isInteger(interval / base) || base < 1000 || interval < base || interval > 3600000 || !Number.isFinite(at))
    return []
  const next = interval === base ? at : Math.floor(at / interval) * interval
  const right = firstAt(bars, next - base + 1)
  if (!right) return []
  const last = bars[right - 1]!.time + base
  if (last > next || (interval === base ? next - last >= base : next !== last)) return []
  const step = interval / base
  const result: Bar[] = []
  for (let i = right; i >= step && result.length < count; i -= step) {
    const group = bars.slice(i - step, i)
    const first = group[0]!,
      end = group.at(-1)!
    if (!continuous(group, base) || end.time + base !== last - result.length * interval) break
    if (step === 1) result.push(first)
    else
      result.push({
        time: first.time,
        open: first.open,
        high: hi(group),
        low: lo(group),
        close: end.close,
        volume: group.every((b) => b.volume !== null && Number.isFinite(b.volume))
          ? group.reduce((sum, b) => sum + b.volume!, 0)
          : null
      })
  }
  return result.reverse()
}
