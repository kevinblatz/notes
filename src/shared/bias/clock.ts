/**
 * Chicago time for the Bias view and the session map. Every time he reads there is Chicago time
 * (CME's own clock), whatever clock the journal or the computer is on.
 *
 * The trading day starts at 5:00 PM Chicago, when CME reopens: Monday's trading day runs from
 * Sunday 5:00 PM to Monday 4:00 PM. The same rule is in the TradingView indicator
 * (`src/shared/map/session-map.pine`), so the app and the chart agree on which day a bar is in.
 */
import { zoneOffsetMinutes, zonedMoment } from '../trades/time'

export const CT = 'America/Chicago'
export const MINUTE_MS = 60_000
export const HOUR_MS = 3_600_000
export const DAY_MS = 86_400_000
/** 5:00 PM Chicago, in minutes after midnight: where one trading day ends and the next starts. */
export const GLOBEX_OPEN_MIN = 17 * 60
/** Moves 5:00 PM onto midnight, so the date of the moved moment is the trading day. */
const DAY_SHIFT_MS = 7 * HOUR_MS

const offsets = new Map<number, number>()

/**
 * Chicago's distance from UTC in minutes at a moment (-360 in winter, -300 in summer). Asked of
 * the system once per hour of UTC: the clocks change on the hour, so the answer holds for all of it.
 */
export function ctOffset(ms: number): number {
  const hour = Math.floor(ms / HOUR_MS)
  let found = offsets.get(hour)
  if (found === undefined) {
    found = zoneOffsetMinutes(hour * HOUR_MS, CT)
    if (offsets.size > 5000) offsets.clear()
    offsets.set(hour, found)
  }
  return found
}

export interface CtParts {
  /** YYYY-MM-DD on the Chicago calendar. */
  day: string
  /** Minutes after midnight. */
  minutes: number
  seconds: number
  /** 0 is Sunday. */
  weekday: number
}

const two = (value: number): string => (value < 10 ? `0${value}` : String(value))

function dayKeyOf(local: Date): string {
  return `${local.getUTCFullYear()}-${two(local.getUTCMonth() + 1)}-${two(local.getUTCDate())}`
}

/** A moment as it reads on a Chicago clock. */
export function ctParts(ms: number): CtParts {
  const local = new Date(ms + ctOffset(ms) * MINUTE_MS)
  return {
    day: dayKeyOf(local),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
    seconds: local.getUTCSeconds(),
    weekday: local.getUTCDay()
  }
}

/** Minutes after midnight in Chicago. */
export function ctMinutes(ms: number): number {
  const local = ms + ctOffset(ms) * MINUTE_MS
  return Math.floor((((local % DAY_MS) + DAY_MS) % DAY_MS) / MINUTE_MS)
}

/** The CME trading day a moment belongs to (YYYY-MM-DD). From 5:00 PM on it is the next day's. */
export function tradeDay(ms: number): string {
  return ctParts(ms + DAY_SHIFT_MS).day
}

/** The moment a Chicago calendar day and clock time name. NaN when the day is not a date. */
export function ctMoment(day: string, minutes: number): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return Number.NaN
  return zonedMoment(Number(match[1]), Number(match[2]), Number(match[3]), Math.floor(minutes / 60), minutes % 60, 0, CT)
}

const FIRST_YEAR = Date.UTC(2000, 0, 1)
/** No feed says anything about a moment past this; far enough out there is no date at all. */
export const LAST_YEAR = Date.UTC(2100, 0, 1)

/** A moment that can be one: a number, and in this century. Anything else a feed or a file on disk holds is not a time (and one far enough out cannot be written as a date at all). */
export function isMoment(value: unknown): value is number {
  return typeof value === 'number' && value >= FIRST_YEAR && value < LAST_YEAR
}

/** The time ends in its own zone: an offset, a Z or a zone's letters. */
const ZONED = /(\dZ|[+-]\d{2}:?\d{2}|\b(GMT|UTC|UT|[ECMP][SD]T))\s*(\([^()]*\))?$/i

/**
 * The moment a source's own text names. One that gives no zone is read on `zone`'s clock, never on
 * the computer's: the same text is the same moment on every PC. NaN when it is not a time.
 */
export function statedMoment(text: string, zone: string): number {
  const said = text.trim()
  const zoned = ZONED.test(said) && !/^\d{4}-\d{2}-\d{2}$/.test(said)
  let at = Date.parse(said)
  if (!zoned && isMoment(at)) {
    // Read as if it were UTC, and the clock it then shows is the one meant on the zone's wall.
    const wall = new Date(/^\d{4}-\d{2}-\d{2}([T ]\d|$)/.test(said) ? Date.parse(said.length > 10 ? `${said.replace(' ', 'T')}Z` : said) : Date.parse(`${said} GMT`))
    at = isMoment(wall.getTime())
      ? zonedMoment(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate(), wall.getUTCHours(), wall.getUTCMinutes(), wall.getUTCSeconds(), zone)
      : Number.NaN
  }
  return isMoment(at) ? at : Number.NaN
}

/** A calendar day some days on. */
export function shiftDay(day: string, count: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return day
  return dayKeyOf(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + count)))
}

/** 0 (Sunday) to 6 for a calendar day. */
export function weekdayOfDay(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay() : 0
}

/** Whole days from one calendar day to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / DAY_MS) : 0
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** "7:30 AM" for minutes after midnight. */
export function clockLabel(minutes: number): string {
  const wrapped = ((Math.floor(minutes) % 1440) + 1440) % 1440
  const hour = Math.floor(wrapped / 60)
  return `${hour % 12 === 0 ? 12 : hour % 12}:${two(wrapped % 60)} ${hour < 12 ? 'AM' : 'PM'}`
}

/** "7:30 AM" for a moment, on the Chicago clock. */
export function ctClockLabel(ms: number): string {
  return clockLabel(ctMinutes(ms))
}

/** "7:30:05 AM" for a moment: the running clock in the header. */
export function ctClockSeconds(ms: number): string {
  const parts = ctParts(ms)
  const hour = Math.floor(parts.minutes / 60)
  return `${hour % 12 === 0 ? 12 : hour % 12}:${two(parts.minutes % 60)}:${two(parts.seconds)} ${hour < 12 ? 'AM' : 'PM'}`
}

/** "Wed, Dec 9" for a calendar day. */
export function dayLabel(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return day
  return `${WEEKDAYS[weekdayOfDay(day)]}, ${MONTHS[Number(match[2]) - 1] ?? ''} ${Number(match[3])}`
}

/** "Wed" for a calendar day. */
export function weekdayLabel(day: string): string {
  return WEEKDAYS[weekdayOfDay(day)] ?? ''
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** "Dec 9" for a calendar day. */
export function dateLabel(day: string): string {
  return dayLabel(day).replace(/^\w+, /, '')
}

/**
 * A moment as it is said on the page: "9:42 AM" when it is today's, "Fri 3:59 PM" when it is not,
 * "Dec 1, 3:59 PM" when it is far enough off that a weekday would be taken for a nearer one. A
 * bare clock time is always today's.
 */
export function whenLabel(ms: number, now: number): string {
  const day = ctParts(ms).day
  const off = Math.abs(daysBetween(day, ctParts(now).day))
  return off === 0 ? ctClockLabel(ms) : off <= 6 ? `${weekdayLabel(day)} ${ctClockLabel(ms)}` : `${dateLabel(day)}, ${ctClockLabel(ms)}`
}

/** Whose a price was, by the day it is from: "yesterday's", "Friday's" on a Monday, "today's" in the evening. */
export function whoseDay(ms: number, now: number): string {
  const day = ctParts(ms).day
  const off = daysBetween(day, ctParts(now).day)
  return off <= 0 ? "today's" : off === 1 ? "yesterday's" : off <= 6 ? `${WEEKDAY_NAMES[weekdayOfDay(day)]!}'s` : `${dateLabel(day)}'s`
}

/**
 * How long until (or since) a moment, in the fewest words: "45s", "12 min", "2h 05m", "3 days".
 * The caller adds "in" or "ago".
 */
export function spanLabel(ms: number): string {
  const seconds = Math.max(0, Math.round(Math.abs(ms) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h ${two(minutes % 60)}m`
  return `${Math.floor(hours / 24)} days`
}
