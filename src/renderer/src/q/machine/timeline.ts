import type { CandleBar } from '@shared/qCandles'
import { addDays, journalClock, momentOf } from '@shared/trades/time'

export type Bar = Pick<CandleBar, 'time' | 'open' | 'high' | 'low' | 'close' | 'volume'>
export const minute = 60_000
export const zone = 'America/Chicago'
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const fullClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: zone,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
})
export const ct = (time: number, seconds = false) => (seconds ? fullClock : clock).format(time)
export const price = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 8 })
export const hour = 60 * minute
export const dayMs = 24 * hour
const dates = new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric' })
export const dateLabel = (ms: number) => dates.format(ms)
// A CME session can start the evening before. Mark both calendar dates
// when a displayed span crosses Chicago midnight, including offset changes.
export function calendarSpan(first: number, through: number) {
  const start = dateLabel(first),
    end = dateLabel(through)
  if (start === end) return start
  return start + '–' + (start.split(' ')[0] === end.split(' ')[0] ? end.split(' ')[1] : end)
}
export const frameLabel = (ms: number) =>
  ms === dayMs ? '1D' : ms % 3600000 === 0 ? ms / 3600000 + 'h' : ms % minute === 0 ? ms / minute + 'm' : ms / 1000 + 's'
export type Session = { day: string; first: number; last: number; start: number }
export type Timeline = {
  bars: readonly Bar[]
  step: number
  sessions: Session[]
  minutes: number[]
  starts: number[]
  ends: number[]
  ordinal: number[]
}

// Use a fixed 17:00 Chicago rollover. Do not project a holiday calendar or
// invent missing overnight prints, and keep weekend sessions distinct.
export function timeline(bars: readonly Bar[], step: number): Timeline {
  if (!Number.isSafeInteger(step) || step < 1000 || step % 1000 || step > 3600000)
    throw new Error('Choose intraday candles from one second to one hour.')
  const sessions: Session[] = []
  const minutes: number[] = []
  let cachedHour = NaN,
    local = 0,
    day = ''
  const starts: number[] = [],
    ends: number[] = [],
    ordinal: number[] = []
  for (const [i, b] of bars.entries()) {
    if (!Number.isSafeInteger(b.time) || b.time % 1000 || (i > 0 && b.time - bars[i - 1]!.time < step))
      throw new Error('Use non-overlapping candles in time order, with whole-second opens.')
    // CT offsets change on UTC hour boundaries. Share one zone lookup
    // across the whole hour, including the two separate fall-back hours.
    const utcHour = Math.floor(b.time / 3600000) * 3600000
    if (cachedHour !== utcHour) {
      cachedHour = utcHour
      const current = journalClock(cachedHour, zone)
      local = current.minutes
      day = local >= 17 * 60 ? addDays(current.date, 1) : current.date
    }
    minutes.push(local + Math.floor((b.time - cachedHour) / minute))
    const last = sessions.at(-1)
    if (!last || last.day !== day) {
      sessions.push({ day, first: i, last: i, start: i })
      starts.push(momentOf(day, 17 * 60, zone))
      ends.push(momentOf(addDays(day, 1), 17 * 60, zone))
    } else last.last = i
    ordinal.push(sessions.length - 1)
  }
  for (const s of sessions) {
    // 08:25 CT by default, showing only candles CLOSED by then. For a
    // short intraday extract, start a little way in so there is context.
    let prior = -1
    for (let i = s.first; i < s.last; i++) {
      const m = minutes[i]!
      const relative = m >= 17 * 60 ? m - 1440 : m
      if (relative * minute + (bars[i]!.time % minute) + step <= 505 * minute) prior = i
    }
    const count = s.last - s.first + 1
    const startsAtOpen = minutes[s.first] === 510 && bars[s.first]!.time % minute === 0
    const firstHalfHour = (30 * minute) / step
    const fallback =
      startsAtOpen &&
      Number.isInteger(firstHalfHour) &&
      firstHalfHour < count &&
      bars[s.first + firstHalfHour]!.time - bars[s.first]!.time === 30 * minute
        ? s.first + firstHalfHour - 1
        : s.first + Math.min(12, Math.floor(count / 4))
    const containsCut =
      prior >= s.first && minutes[prior]! < 505 && minutes[prior]! >= Math.max(0, 505 - Math.ceil(step / minute) * 2)
    s.start = Math.min(s.last - 1, Math.max(s.first + Math.min(2, Math.floor(count / 4)), containsCut ? prior : fallback))
  }
  return { bars, step, sessions: sessions.filter((s) => s.last - s.first >= 2), minutes, starts, ends, ordinal }
}

// A linked exercise must never jump to a nearby but different session or
// reveal the OHLC of the bar that contains the original execution.
export function linkedSession(t: Timeline, at: number): Session | null {
  const { bars, step } = t
  if (!Number.isFinite(at)) return null
  const s = t.sessions.find((s) => bars[s.first]!.time <= at && at < bars[s.last]!.time + step)
  if (!s) return null
  let first = s.first
  while (first <= s.last && bars[first]!.time + step <= at) first++
  if (first > s.last || bars[first]!.time > at || first === s.first) return null
  let start = first - 1
  while (start > s.first && bars[start]!.time + step > at - 20 * minute) start--
  if (bars[start]!.time + step > at) return null
  return { ...s, start }
}

export function pickSession(
  sessions: Session[],
  seen: readonly string[],
  recent: string | undefined,
  random = Math.random()
): Session {
  const eligible = sessions.filter((s) => s.day !== recent)
  const fresh = eligible.filter((s) => !seen.includes(s.day))
  const contextual = fresh.filter((s) => s.start >= 18)
  const pool = contextual.length ? contextual : fresh.length ? fresh : eligible.length ? eligible : sessions
  if (!pool.length) throw new Error('Choose a file with at least three candles in one session.')
  return pool[Math.max(0, Math.min(pool.length - 1, Math.floor(random * pool.length)))]!
}

// Anchor longer intervals at the actual 17:00 CT rollover. A daily bar
// always ends at the next local rollover, even on a 23 or 25 hour day.
function bucket(t: Timeline, i: number, ms: number) {
  const b = t.bars[i]!.time
  if (ms === t.step) return b
  if (ms <= hour) return Math.floor(b / ms) * ms
  const start = t.starts[t.ordinal[i]!]!
  return ms === dayMs ? start : start + Math.floor((b - start) / ms) * ms
}
export function frames(t: Timeline) {
  const options = [1, 2, 3, 5, 10, 15, 30, 60, 120, 240, 1440].map((n) => n * minute)
  return [
    t.step,
    ...options.filter(
      (ms) =>
        ms > t.step &&
        ms % t.step === 0 &&
        t.bars.every((b, i) => {
          const end =
            ms > hour
              ? Math.min(bucket(t, i, ms) + (ms === dayMs ? 25 * hour : ms), t.ends[t.ordinal[i]!]!)
              : bucket(t, i, ms) + ms
          return b.time + t.step <= end
        })
    )
  ]
}

export type DisplayBar = Bar & {
  vwap: number | null
  partial: boolean
  session: boolean
  from: number
  through: number
  count: number
  ago: number
  cashOpen: boolean
}
// Only pass the revealed prefix to the chart. In particular never select the
// precomputed close/high/low of an unfinished higher-timeframe bucket. VWAP
// uses base bars, so it stays identical at the cutoff on both charts.
export function rollup(t: Timeline, s: Session, cursor: number, ms: number): DisplayBar[] {
  if (ms < t.step || ms % t.step || cursor < s.first || cursor > s.last) throw new Error('Invalid chart interval or cursor.')
  const out: DisplayBar[] = []
  let total = 0,
    value = 0,
    volumeKnown = true,
    parts = 0
  const from = Math.max(0, s.first - Math.max(10000, (1200 * ms) / t.step))
  const currentDay = t.ordinal[s.first]!
  for (let i = from; i <= cursor; i++) {
    const b = t.bars[i]!
    const current = i >= s.first
    if (current) {
      if (b.volume === null) volumeKnown = false
      else {
        total += b.volume
        value += (b.volume * (b.high + b.low + b.close)) / 3
      }
    }
    const vwap = current && volumeKnown && total > 0 ? value / total : null
    const time = bucket(t, i, ms)
    const ordinal = t.ordinal[i]!
    const through = b.time + t.step
    const end = ms === dayMs ? t.ends[ordinal]! : ms > hour ? Math.min(time + ms, t.ends[ordinal]!) : time + ms
    if (through > end) throw new Error('Choose a timeframe aligned with these candles.')
    const cashOpen = t.minutes[i] === 510 && b.time % minute === 0
    const last = out.at(-1)
    if (last && last.time === time) {
      last.close = b.close
      last.high = Math.max(last.high, b.high)
      last.low = Math.min(last.low, b.low)
      last.volume = last.volume === null || b.volume === null ? null : last.volume + b.volume
      last.vwap = vwap
      parts++
      last.partial = parts * t.step !== end - time
      last.through = through
      last.count = parts
      last.cashOpen ||= cashOpen
    } else {
      parts = 1
      out.push({
        time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        vwap,
        partial: b.time !== time || through < end,
        session: current,
        from: b.time,
        through,
        count: 1,
        ago: currentDay - ordinal,
        cashOpen
      })
    }
  }
  return out
}

export type Level = { name: string; price: number; color: string }
export function levels(t: Timeline, s: Session, cursor: number): Level[] {
  const result: Level[] = []
  const previous = t.sessions.find((p) => p.last === s.first - 1)
  const ranges: [string, number, number, number, number, string][] = [
    ['Asia', s.first, cursor, 1140, 1380, '#99643f'],
    ['London', s.first, cursor, 60, 240, '#426bb0'],
    ['US open', s.first, cursor, 510, 525, '#7e549d']
  ]
  if (previous) ranges.unshift(['Prior', previous.first, previous.last, 0, 1440, '#5e7181'])
  for (const [name, a, z, from, to, color] of ranges) {
    let high = -Infinity,
      low = Infinity
    for (let i = a; i <= z; i++) {
      const b = t.bars[i]!
      const m = t.minutes[i]!
      if (m < from || m * minute + (b.time % minute) + t.step > to * minute) continue
      high = Math.max(high, b.high)
      low = Math.min(low, b.low)
    }
    if (Number.isFinite(high)) result.push({ price: high, name: name + ' H', color }, { price: low, name: name + ' L', color })
  }
  return result
}
export type Gap = { start: number; end: number; high: number; low: number; up: boolean }
export type Event = { time: number; label: string; up: boolean }
export function structure(bars: DisplayBar[], ms: number) {
  let pivotHigh: number | undefined, pivotLow: number | undefined
  const gaps: Gap[] = []
  const events: Event[] = []
  let since = 0
  for (let i = Math.max(0, bars.length - 360); i < bars.length; i++) {
    const b = bars[i]!
    if (b.partial) continue
    const prev = bars[i - 1]
    if (!prev || prev.partial || prev.time + ms !== b.time) {
      since = i
      pivotHigh = pivotLow = undefined
      gaps.length = 0
    }
    // Display only untouched gaps. Do not credit a forming higher interval
    // with a confirmed pattern before its final source candle closes.
    for (let n = gaps.length - 1; n >= 0; n--) {
      const gap = gaps[n]!
      if ((b.high >= gap.low && b.low <= gap.high) || (gap.up ? b.high < gap.low : b.low > gap.high)) gaps.splice(n, 1)
      else gap.end = b.time
    }
    if (i - since >= 2) {
      const left = bars[i - 2]!
      if (b.low > left.high) gaps.push({ start: left.time, end: b.time, low: left.high, high: b.low, up: true })
      if (b.high < left.low) gaps.push({ start: left.time, end: b.time, low: b.high, high: left.low, up: false })
      if (i - since >= 4) {
        const sides = [bars[i - 4]!, bars[i - 3]!, prev!, b]
        if (sides.every((x) => x.high < left.high)) pivotHigh = left.high
        if (sides.every((x) => x.low > left.low)) pivotLow = left.low
      }
    }
    if (pivotHigh !== undefined && b.high > pivotHigh) {
      if (b.close !== pivotHigh)
        events.push({ time: b.time, label: b.close > pivotHigh ? 'Break' : 'Sweep', up: b.close > pivotHigh })
      pivotHigh = undefined
    }
    if (pivotLow !== undefined && b.low < pivotLow) {
      if (b.close !== pivotLow)
        events.push({ time: b.time, label: b.close < pivotLow ? 'Break' : 'Sweep', up: b.close > pivotLow })
      pivotLow = undefined
    }
  }
  return { gaps: gaps.slice(-6), events: events.slice(-12) }
}

// Recent loaded ranges use source candles and stop exactly at the replay
// cursor. No daily/session totals are read from a completed day in advance.
export function recentRanges(t: Timeline, s: Session, cursor: number) {
  if (cursor < s.first || cursor > s.last) throw new Error('Invalid session cursor.')
  const result: { first: number; last: number; ago: number; high: number; low: number; count: number }[] = []
  const current = t.ordinal[s.first]!
  for (let i = cursor; i >= 0; i--) {
    const ago = current - t.ordinal[i]!
    if (ago >= 4) break
    const b = t.bars[i]!
    const active = result.at(-1)
    if (active && active.ago === ago) {
      active.first = b.time
      active.high = Math.max(b.high, active.high)
      active.low = Math.min(b.low, active.low)
      active.count++
    } else result.push({ first: b.time, last: b.time, high: b.high, low: b.low, count: 1, ago })
  }
  return result
}
