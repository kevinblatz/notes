/**
 * One trading day of one-minute candles: 5:00 PM Chicago the evening before to 4:00 PM, less where
 * a holiday stops it. Prices are whole hundredths of a point, as everywhere in the journal.
 */
import { ctMoment, DAY_MS, GLOBEX_OPEN_MIN, MINUTE_MS, shiftDay, tradeDay, weekdayOfDay } from '../bias/clock'
import { holidayOn } from '../bias/dates'
import type { Hundredths } from '../trades/types'

/** One finished minute. `t` is the moment it began (ms UTC). */
export interface Candle {
  t: number
  o: Hundredths
  h: Hundredths
  l: Hundredths
  c: Hundredths
}

/** The candles of one trading day, under the feed's own name for what they are of. */
export interface DayCandles {
  day: string
  /** "MESZ26.CME" (that contract) or "MES=F" (whichever was in front). */
  symbol: string
  candles: Candle[]
}

const CLOSE_MIN = 16 * 60
/** The feed runs ten minutes to half an hour behind. What is older than this is all it has. */
export const FEED_BEHIND_MS = 45 * MINUTE_MS
/** The feed gives one-minute candles for a month back: a day under it, so that an ask never falls off its edge. */
export const FEED_REACH_MS = 29 * DAY_MS
/** The feed's longest answer in one-minute candles. */
export const ASK_SPAN_MS = 7 * DAY_MS

/** When a trading day begins and stops; null on a day the futures do not trade (a weekend, a holiday). */
export function hoursOf(day: string): { open: number; stop: number } | null {
  const weekday = weekdayOfDay(day)
  if (weekday === 0 || weekday === 6) return null
  const stopsAt = holidayOn(day)?.stopsAt ?? CLOSE_MIN
  if (stopsAt === 0) return null
  const open = ctMoment(shiftDay(day, -1), GLOBEX_OPEN_MIN)
  const stop = ctMoment(day, stopsAt)
  return Number.isFinite(open) && Number.isFinite(stop) ? { open, stop } : null
}

/** Whether everything the feed will ever say about a day has been said by `now`. */
export function isOver(day: string, now: number): boolean {
  const hours = hoursOf(day)
  return hours !== null && now >= hours.stop + FEED_BEHIND_MS
}

/** The trading days that are over and still within the feed's reach, oldest first. */
export function daysInReach(now: number): string[] {
  const days: string[] = []
  for (let day = tradeDay(now - FEED_REACH_MS); day <= tradeDay(now); day = shiftDay(day, 1)) {
    const hours = hoursOf(day)
    if (hours && hours.open >= now - FEED_REACH_MS && isOver(day, now)) days.push(day)
  }
  return days
}

/** A bar of the feed (prices in points) as a candle; null when it is not a whole minute of whole prices. */
export function candleOf(bar: { t: number; o: number; h: number; l: number; c: number }): Candle | null {
  const cents = (value: number): number => Math.round(value * 100)
  const candle = { t: bar.t, o: cents(bar.o), h: cents(bar.h), l: cents(bar.l), c: cents(bar.c) }
  const whole = Object.values(candle).every((value) => Number.isSafeInteger(value) && value > 0)
  return whole && candle.t % MINUTE_MS === 0 && candle.h >= Math.max(candle.o, candle.c) && candle.l <= Math.min(candle.o, candle.c) ? candle : null
}

/** The candles of one trading day out of a longer run, in order. A minute the feed left out stays out. */
export function ofDay(bars: readonly { t: number; o: number; h: number; l: number; c: number }[], day: string): Candle[] {
  const hours = hoursOf(day)
  if (!hours) return []
  const candles: Candle[] = []
  for (const bar of bars) {
    if (bar.t < hours.open || bar.t >= hours.stop) continue
    const candle = candleOf(bar)
    if (candle && candle.t > (candles[candles.length - 1]?.t ?? 0)) candles.push(candle)
  }
  return candles
}

/** The day's candles from one moment to another (both may lie outside the day). */
export const between = (candles: readonly Candle[], from: number, to: number): Candle[] => candles.filter((candle) => candle.t >= from && candle.t <= to)

/** 8:25 AM Chicago on the day: five minutes before New York's stock market opens. */
export const morningOf = (day: string): number => ctMoment(day, 8 * 60 + 25)
