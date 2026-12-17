import { ctMinutes } from '@shared/bias/clock'
import { clockText, tradingDayAt } from '@shared/trades/time'
import type { Entry, EntryData } from '@shared/trades/types'
import type { Journal, Observation } from '../insights/model'
import { blank, scope, summarizeCases, type Case, type Outcome, type Span } from './research'

type Bar = { time: number; open: number; low: number; high: number; close: number }
export interface CandleSource {
  id?: string
  symbol: string
  intervalMs: number
  bars: readonly Bar[]
}
export type PlanMode = 'hold' | 'breakeven' | 'delay' | 'retry'
export interface Plan {
  kind: PlanMode
  /** Do not invent a target from a missing trade plan. Null means require the trader's recorded price. */
  targetR100: number | null
  triggerR100: number
  horizonMin: number
  /** Extra round-trip execution drag, quarter-point ticks per simulated attempt. */
  friction: number
}
export const basePlan: Plan = { kind: 'hold', targetR100: null, triggerR100: 100, horizonMin: 60, friction: 0 }
const MINUTE = 60_000
const FIVE = 5 * MINUTE
const TICK = 25
const NO_PLAN = 'Missing entry, exit, side or explicit initial stop'
const GAP = 'Missing bars before the time limit'
const BAD_ORDER = 'Both exits inside the same candle'
const timeText = (at: number) => clockText(ctMinutes(at)) + ' CT'
const fmt = (n: number) => String(n / 100)

function contract(value: string) {
  const symbol = value.trim().toUpperCase().split(':').pop()!.replace(/^\//, '')
  const found = /^(MES|MNQ|ES|NQ)(?:([HMUZ])(\d{1,2}|\d{4})|\d!)?$/.exec(symbol)
  return found ? { root: found[1], month: found[2], year: found[3] } : null
}

function compatible(symbol: string, row: Observation, data: EntryData) {
  const selected = contract(symbol)
  if (!selected || row.symbol !== selected.root || data.instrument !== row.symbol) return false
  if (!data.imported?.contract || !selected.month) return true
  const source = contract(data.imported.contract)
  if (!source || source.root !== selected.root) return false
  if (!source.month) return true
  const n = Math.min(source.year!.length, selected.year!.length)
  return selected.month === source.month && source.year!.slice(-n) === selected.year!.slice(-n)
}

function units(v: number) {
  const h = Math.round(v * 100)
  return Number.isSafeInteger(h) && h > 0 && Math.abs(v * 100 - h) < 0.0001 && h % TICK === 0 ? h : NaN
}
function priced(bar: Bar) {
  const open = units(bar.open),
    high = units(bar.high),
    low = units(bar.low),
    close = units(bar.close)
  if (!(high >= Math.max(open, close) && low <= Math.min(open, close))) return null
  return { time: bar.time, open, high, low, close }
}
function firstAt(bars: readonly Bar[], at: number) {
  let lo = 0,
    hi = bars.length
  while (lo < hi) {
    const middle = Math.floor((lo + hi) / 2)
    if (bars[middle]!.time < at) lo = middle + 1
    else hi = middle
  }
  return lo
}

/** The replay is an independent, single-size idea expressed as gross price R.
 * It cannot model scaling out, copied account fills, queue position or order-book depth. */
function path(row: Observation, d: EntryData, series: CandleSource, p: Plan, zone: string, now: number): Case | string {
  if (!compatible(series.symbol, row, d)) return 'Different or unknown instrument or contract'
  const start = row.start
  if (
    start === null ||
    row.end === null ||
    row.end < start ||
    row.end > now ||
    tradingDayAt(start, zone) !== row.day ||
    tradingDayAt(row.end, zone) !== row.day
  )
    return 'Missing or cross-session fill times'
  const { intervalMs: step, bars } = series
  const entry = d.entryPrice,
    exit = d.exitPrice
  if (
    entry === null ||
    exit === null ||
    !d.direction ||
    entry <= 0 ||
    exit <= 0 ||
    [d.origins.entryPrice, d.origins.exitPrice, d.origins.direction].some((x) => x?.from === 'default')
  )
    return NO_PLAN
  const sign = d.direction === 'long' ? 1 : -1
  const rawStop =
    d.stopPrice !== null && d.origins.stopPrice?.from !== 'default'
      ? d.stopPrice
      : d.stopDistance !== null && d.origins.stopDistance?.from !== 'default'
        ? entry - d.stopDistance * sign
        : null
  if (rawStop === null) return NO_PLAN
  const risk = sign * (entry - rawStop)
  if (risk <= 0 || rawStop <= 0 || rawStop % TICK !== 0) return 'Stop on the wrong side or between ticks'
  const target =
    p.targetR100 === null
      ? d.origins.targetPrice?.from === 'default'
        ? null
        : d.targetPrice
      : sign * Math.ceil((sign * entry + (risk * p.targetR100) / 100) / TICK) * TICK
  if (target === null) return 'No recorded target'
  if (target <= 0 || sign * (target - entry) <= 0 || target % TICK !== 0) return 'Target on the wrong side or between ticks'
  if (p.kind === 'breakeven' && entry % TICK !== 0) return 'Average entry lies between ticks'
  const first = Math.floor(start / step) * step
  const until = first + p.horizonMin * MINUTE
  if (until > now || tradingDayAt(until - 1, zone) !== row.day) return 'Time limit crosses the session or current time'
  const from = firstAt(bars, first)
  const size = (until - first) / step
  if (from + size > bars.length || bars[from]?.time !== first) return GAP
  // Require the complete fixed horizon even when an exit occurs early, so an
  // incomplete export cannot selectively include only quickly resolved trades.
  const sample: Bar[] = []
  for (let i = 0; i < size; i++) {
    const bar = bars[from + i]!
    if (bar.time !== first + i * step) return GAP
    const value = priced(bar)
    if (!value) return 'Invalid candles or prices between ticks'
    sample.push(value)
  }
  const firstBar = sample[0]!
  if (firstBar.low > entry || firstBar.high < entry) return 'Entry price outside its candle'
  const partial = first !== start || entry !== firstBar.open
  const best = (b: Bar) => (sign === 1 ? b.high : b.low)
  const worst = (b: Bar) => (sign === 1 ? b.low : b.high)
  const hitTarget = (b: Bar) => sign * (best(b) - target) >= 0
  const hitStop = (b: Bar, stop: number) => sign * (worst(b) - stop) <= 0
  const activates = (b: Bar) => sign * (best(b) - entry) >= (risk * p.triggerR100) / 100
  if (partial && (hitStop(firstBar, rawStop) || hitTarget(firstBar) || (p.kind === 'breakeven' && activates(firstBar))))
    return 'Entry candle touched a level before or after the fill'

  const actual = Math.round((100 * sign * (exit - entry)) / risk)
  const details = [row.title + ' · ' + fmt(entry) + ' to ' + fmt(exit), 'Stop ' + fmt(rawStop) + ' · target ' + fmt(target)]
  const make = (priceChange: number, attempts: number, reason: string): Case => ({
    id: row.id,
    day: row.day,
    time: start,
    title: row.title,
    actual,
    replay: Math.round(((priceChange - p.friction * TICK * attempts) * 100) / risk),
    reason,
    skipped: attempts === 0,
    detail: details.join('\n')
  })
  const inside = (price: number) => sign * (price - rawStop) > 0 && sign * (target - price) > 0
  let index = 0
  if (p.kind === 'delay') {
    const afterClose = Math.floor(start / FIVE) * FIVE + FIVE
    while (index < sample.length && sample[index]!.time < afterClose) {
      const bar = sample[index++]!
      if (hitTarget(bar) || hitStop(bar, rawStop)) return make(0, 0, 'Plan ended while waiting')
    }
    if (index === sample.length || !inside(sample[index]!.open)) return make(0, 0, 'No valid entry after the close')
  }
  let attempts = 1,
    gain = 0
  let fill = p.kind === 'delay' ? sample[index]!.open : entry
  let stop = rawStop
  let waiting = false
  const noteIn = (bar: Bar, price: number) => details.push('Entry ' + fmt(price) + ' at ' + timeText(bar.time))
  noteIn(sample[index]!, fill)
  for (let i = index; i < sample.length; i++) {
    const b = sample[i]!
    if (waiting) {
      // After the stop bar, require an additional CLOSE reclaiming the
      // original entry. The first tradable price is the following open.
      if (hitTarget(b)) return make(gain, attempts, 'Target passed before re-entry')
      if (sign * (b.close - entry) < 0) continue
      const next = sample[i + 1]
      if (!next || !inside(next.open)) return make(gain, attempts, 'No valid re-entry')
      attempts++
      fill = next.open
      noteIn(next, fill)
      waiting = false
      continue
    }
    const gapStop = sign * (b.open - stop) <= 0
    const gapTarget = sign * (b.open - target) >= 0
    const toStop = hitStop(b, stop),
      toTarget = hitTarget(b)
    if (!gapStop && !gapTarget && toStop && toTarget) return BAD_ORDER
    if (toStop || toTarget) {
      const stopped = gapStop || (toStop && !gapTarget)
      const price = stopped ? (gapStop ? b.open : stop) : target
      const action = !stopped
        ? 'Target'
        : gapStop && b.open !== stop
          ? 'Gap through stop'
          : stop === entry
            ? 'Breakeven stop'
            : 'Stop'
      gain += sign * (price - fill)
      details.push(action + ' ' + fmt(price) + ' · ' + timeText(b.time) + ' bar')
      if (stopped && p.kind === 'retry' && attempts === 1) {
        waiting = true
        continue
      }
      return make(gain, attempts, (attempts === 2 ? 'Re-entry · ' : '') + action)
    }
    // Only the following candle can trade against the newly moved stop.
    if (p.kind === 'breakeven' && stop !== entry && activates(b)) {
      stop = entry
      details.push('Stop to entry from ' + timeText(b.time + step))
    }
  }
  if (waiting) return make(gain, attempts, 'Stopped · no reclaim')
  const price = sample.at(-1)!.close
  details.push('Time exit ' + fmt(price) + ' at ' + timeText(until))
  return make(gain + sign * (price - fill), attempts, (attempts === 2 ? 'Re-entry · ' : '') + 'Time exit')
}

export function priceStudy(
  j: Journal,
  entries: readonly Entry[],
  span: Span,
  series: CandleSource | undefined,
  p: Plan,
  now = Date.now()
): Outcome {
  const { sub, split, invalid } = scope(j, span)
  const result = blank('r', split)
  if (invalid) return { ...result, error: 'Check the date range and first test day.' }
  if (!series?.bars.length || series.id === 'practice')
    return { ...result, error: 'Load completed candles for the instrument and trading days you want to test.' }
  if (!contract(series.symbol)) return { ...result, error: 'Choose MES, MNQ, ES or NQ candles.' }
  const step = series.intervalMs
  if (step !== MINUTE && step !== FIVE)
    return { ...result, error: 'Use one-minute or five-minute candles with bar-open timestamps.' }
  if (
    !Number.isInteger(p.horizonMin) ||
    p.horizonMin < 10 ||
    p.horizonMin > 240 ||
    p.horizonMin % 5 !== 0 ||
    !Number.isInteger(p.friction) ||
    p.friction < 0 ||
    p.friction > 20 ||
    [p.kind === 'breakeven' ? p.triggerR100 : 100, p.targetR100 ?? 100].some((v) => !Number.isInteger(v) || v < 1 || v > 2000)
  )
    return { ...result, error: 'Use 10 to 240 minutes in five-minute steps, up to 20 ticks and 0.01 to 20R.' }
  if (
    series.bars.some(
      (b, i) => !Number.isSafeInteger(b.time) || b.time % step !== 0 || (i > 0 && b.time <= series.bars[i - 1]!.time)
    )
  )
    return { ...result, error: 'Use ordered, non-duplicated candles aligned to the minute grid.' }
  const data = new Map(entries.map((e) => [e.id, e.data]))
  const cases: Case[] = []
  for (const row of sub.rows) {
    const d = data.get(row.id)
    const value = d ? path(row, d, series, p, j.zone, now) : 'Missing journal entry'
    if (typeof value === 'string') result.excluded.push({ day: row.day, id: row.id, reason: value })
    else cases.push(value)
  }
  return summarizeCases(result, cases)
}
