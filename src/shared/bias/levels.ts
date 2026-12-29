/**
 * The session levels he marks on his chart: the previous day's high and low, the Asia high and
 * low and the London high and low, measured from one-minute bars.
 *
 * The rules are the ones in the TradingView indicator (`src/shared/map/session-map.pine`), kept
 * the same on purpose so the app and the chart show the same prices:
 * - every time is Chicago time;
 * - a trading day starts at 5:00 PM; at that moment the day that ended becomes "previous day"
 *   and the Asia and London levels start again;
 * - a day with no bars in the day session (a holiday) leaves the older previous-day levels.
 *
 * A level is "taken" by the first bar after its session that trades through it. A touch of the
 * same price is not through it.
 */
import { ctMinutes, tradeDay } from './clock'
import type { Bar, Level, LevelKey, LevelSet, LevelSpan } from './types'

export interface SessionRules {
  /** The day session, in minutes after midnight Chicago: 8:30 AM to 4:00 PM. */
  dayStart: number
  dayEnd: number
  /** Asia: 7:00 PM to 11:00 PM (8:00 PM to midnight New York). */
  asiaStart: number
  asiaEnd: number
  /** London: 1:00 AM to 4:00 AM (2:00 AM to 5:00 AM New York). */
  londonStart: number
  londonEnd: number
  /** Previous day from the whole trading day instead of the day session. */
  fullDay: boolean
}

export const DEFAULT_RULES: SessionRules = {
  dayStart: 510,
  dayEnd: 960,
  asiaStart: 1140,
  asiaEnd: 1380,
  londonStart: 60,
  londonEnd: 240,
  fullDay: false
}

/** True when minute `m` is in the window from `a` to just before `b`; a window may run through midnight. */
export function inWindow(m: number, a: number, b: number): boolean {
  return a < b ? m >= a && m < b : m >= a || m < b
}

interface Span {
  hi: number
  lo: number
  hiAt: number
  loAt: number
  from: number
  to: number
  /** The index of its last bar. */
  end: number
}

function take(span: Span | null, bar: Bar, index: number): Span {
  if (!span)
    return {
      hi: bar.h,
      lo: bar.l,
      hiAt: bar.t,
      loAt: bar.t,
      from: bar.t,
      to: bar.t,
      end: index
    }
  if (bar.h > span.hi) {
    span.hi = bar.h
    span.hiAt = bar.t
  }
  if (bar.l < span.lo) {
    span.lo = bar.l
    span.loAt = bar.t
  }
  span.to = bar.t
  span.end = index
  return span
}

const LABELS: Record<LevelKey, string> = {
  pdh: 'PDH',
  pdl: 'PDL',
  asiaHigh: 'Asia High',
  asiaLow: 'Asia Low',
  londonHigh: 'London High',
  londonLow: 'London Low'
}

/**
 * The levels as of the last bar given. `bars` are one-minute bars in time order (any gaps are
 * fine); null when there are none.
 */
export function sessionLevels(bars: readonly Bar[], rules: SessionRules = DEFAULT_RULES): LevelSet | null {
  const final = bars[bars.length - 1]
  if (!final) return null
  let today = ''
  let dayStart = 0
  let day: Span | null = null
  let asia: Span | null = null
  let london: Span | null = null
  let previous: Span | null = null
  for (let index = 0; index < bars.length; index++) {
    const bar = bars[index]!
    const key = tradeDay(bar.t)
    if (key !== today) {
      if (today !== '') {
        if (day) previous = day
        day = null
        asia = null
        london = null
      }
      today = key
      dayStart = index
    }
    const minute = ctMinutes(bar.t)
    if (rules.fullDay || inWindow(minute, rules.dayStart, rules.dayEnd)) day = take(day, bar, index)
    if (inWindow(minute, rules.asiaStart, rules.asiaEnd)) asia = take(asia, bar, index)
    if (inWindow(minute, rules.londonStart, rules.londonEnd)) london = take(london, bar, index)
  }

  const nowMinute = ctMinutes(final.t)
  const levels: Level[] = []
  const spans: LevelSpan[] = []
  /** The first bar from `start` on that trades through `price`: above it for a high, below it for a low. */
  const takenAfter = (start: number, price: number, high: boolean): number | null => {
    for (let index = start; index < bars.length; index++) {
      const bar = bars[index]!
      if (high ? bar.h > price : bar.l < price) return bar.t
    }
    return null
  }
  const add = (span: Span | null, highKey: LevelKey, lowKey: LevelKey, forming: boolean, watchFrom: number): void => {
    if (!span) return
    const state = forming ? 'forming' : 'set'
    levels.push({
      key: highKey,
      label: LABELS[highKey],
      price: span.hi,
      madeAt: span.hiAt,
      state,
      takenAt: forming ? null : takenAfter(watchFrom, span.hi, true)
    })
    levels.push({
      key: lowKey,
      label: LABELS[lowKey],
      price: span.lo,
      madeAt: span.loAt,
      state,
      takenAt: forming ? null : takenAfter(watchFrom, span.lo, false)
    })
  }
  // The previous day is final by definition; today's bars are what can take it.
  add(previous, 'pdh', 'pdl', false, dayStart)
  add(asia, 'asiaHigh', 'asiaLow', inWindow(nowMinute, rules.asiaStart, rules.asiaEnd), asia ? asia.end + 1 : 0)
  add(london, 'londonHigh', 'londonLow', inWindow(nowMinute, rules.londonStart, rules.londonEnd), london ? london.end + 1 : 0)
  if (previous)
    spans.push({
      key: 'previousDay',
      label: rules.fullDay ? 'Previous day' : 'Previous day session',
      from: previous.from,
      to: previous.to
    })
  if (asia) spans.push({ key: 'asia', label: 'Asia', from: asia.from, to: asia.to })
  if (london)
    spans.push({
      key: 'london',
      label: 'London',
      from: london.from,
      to: london.to
    })
  return { tradeDay: today, levels, spans, last: final.c, lastAt: final.t }
}

/** Bars joined into wider ones (`minutes` each), for drawing. The buckets start on the clock: :00, :05. */
export function widen(bars: readonly Bar[], minutes: number): Bar[] {
  const size = minutes * 60_000
  const out: Bar[] = []
  let current: Bar | null = null
  for (const bar of bars) {
    const start = Math.floor(bar.t / size) * size
    if (current && current.t === start) {
      if (bar.h > current.h) current.h = bar.h
      if (bar.l < current.l) current.l = bar.l
      current.c = bar.c
    } else {
      current = { t: start, o: bar.o, h: bar.h, l: bar.l, c: bar.c }
      out.push(current)
    }
  }
  return out
}

/** The nearest level over the last price and the nearest under it that price has not taken, of the sessions that are over. */
export function nearestUntaken(set: LevelSet): { above: Level | null; below: Level | null } {
  let above: Level | null = null
  let below: Level | null = null
  for (const level of set.levels) {
    if (level.state !== 'set' || level.takenAt !== null) continue
    if (level.price > set.last && (above === null || level.price < above.price)) above = level
    if (level.price < set.last && (below === null || level.price > below.price)) below = level
  }
  return { above, below }
}
