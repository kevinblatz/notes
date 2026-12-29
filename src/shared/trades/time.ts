/**
 * The journal's clock and calendar. Every time in the journal is a time on ONE clock, the zone in
 * the trader's profile (New York unless changed), read with Intl only so daylight saving follows
 * by itself. Days are 'YYYY-MM-DD' keys and are moved about as plain calendar dates (worked in
 * UTC, where no day is ever 23 or 25 hours long).
 */
import type { ClockMinutes, DayKey, EntryData, Period, TimeWindow, WindowKind } from './types'

/** The clock of a journal that names no other. */
export const DEFAULT_TIME_ZONE = 'America/New_York'

export const MINUTES_PER_DAY = 1440
/** Default trading day boundary. Use dayRollMinutes for a journal's own clock. */
export const DAY_ROLL_MIN = 18 * 60

/** The CME evening open is 17:00 Chicago, the same instant as 18:00 New York.
 * Other journal clocks retain their existing 18:00 local boundary. */
export function dayRollMinutes(zone: string): ClockMinutes {
  return /^(?:America\/Chicago|US\/Central)$/i.test(zone) ? 17 * 60 : DAY_ROLL_MIN
}

/** Sunday first, as `Date.getDay()` counts. */
export const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number]

export interface JournalClock {
  /** The calendar date on the journal's clock (not yet the trading day). */
  date: DayKey
  minutes: ClockMinutes
  /** 0 Sunday to 6 Saturday. */
  weekday: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

/** One formatter per zone; a zone the runtime does not know reads as New York rather than throwing. */
function formatterFor(zone: string): Intl.DateTimeFormat {
  const cached = formatters.get(zone)
  if (cached) return cached
  let made: Intl.DateTimeFormat
  try {
    made = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  } catch {
    made = zone === DEFAULT_TIME_ZONE ? new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : formatterFor(DEFAULT_TIME_ZONE)
  }
  formatters.set(zone, made)
  return made
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0')

function dayKey(year: number, month: number, day: number): DayKey {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

/** A day key as a UTC midnight, or null when it is not a real date. */
function utcOf(day: DayKey): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return null
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const ms = Date.UTC(year, month - 1, date)
  const back = new Date(ms)
  return back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === date ? ms : null
}

function keyOfUtc(ms: number): DayKey {
  const date = new Date(ms)
  return dayKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function isDayKey(value: unknown): value is DayKey {
  return typeof value === 'string' && utcOf(value) !== null
}

/** What the journal's clock shows at a moment. */
export function journalClock(ms: number, zone: string): JournalClock {
  const parts: Record<string, number> = {}
  for (const part of formatterFor(zone).formatToParts(new Date(ms))) if (part.type !== 'literal') parts[part.type] = Number(part.value)
  const date = dayKey(parts.year ?? 1970, parts.month ?? 1, parts.day ?? 1)
  return { date, minutes: ((parts.hour ?? 0) % 24) * 60 + (parts.minute ?? 0), weekday: weekdayOf(date) }
}

/** 0 Sunday to 6 Saturday. */
export function weekdayOf(day: DayKey): number {
  const ms = utcOf(day)
  return ms === null ? 0 : new Date(ms).getUTCDay()
}

/** The day `count` calendar days later (earlier when negative). An unreadable day comes back as it is. */
export function addDays(day: DayKey, count: number): DayKey {
  const ms = utcOf(day)
  return ms === null ? day : keyOfUtc(ms + Math.trunc(count) * 86_400_000)
}

/**
 * The trading day advances at the local evening open. Friday evening, Saturday and Sunday
 * before the open belong to Friday. Sunday evening belongs to Monday.
 */
export function tradingDayAt(ms: number, zone: string): DayKey {
  return dayOfClock(journalClock(ms, zone), dayRollMinutes(zone))
}

function dayOfClock({ date, minutes, weekday }: JournalClock, roll: ClockMinutes): DayKey {
  if (weekday === 6) return addDays(date, -1)
  if (weekday === 5) return date
  if (minutes >= roll) return addDays(date, 1)
  return weekday === 0 ? addDays(date, -2) : date
}

/** Older imports could file a 17:xx Chicago fill under the previous session. Preserve the
 * saved day on re-import only when the original fill timestamp verifies the old boundary.
 * A typed time alone cannot distinguish the two calendars. */
export function hasLegacyTradingDay(data: Pick<EntryData, 'day' | 'imported'>, zone: string): boolean {
  const roll = dayRollMinutes(zone)
  if (!data.imported || roll === DAY_ROLL_MIN) return false
  const clock = journalClock(data.imported.tIn, zone)
  return data.day === dayOfClock(clock, DAY_ROLL_MIN) && data.day !== dayOfClock(clock, roll)
}

/** How far a zone's clock is ahead of UTC at a moment, in ms (New York in winter: minus five hours). */
function zoneOffsetAt(ms: number, zone: string): number {
  // The formatter reads to the minute, and every zone in use today is a whole number of minutes from UTC.
  const minute = Math.floor(ms / 60_000) * 60_000
  const clock = journalClock(minute, zone)
  return (utcOf(clock.date) ?? 0) + clock.minutes * 60_000 - minute
}

/** How far a zone's clock is ahead of UTC at a moment, in minutes (New York in winter: -300; Chicago: -360). */
export function zoneOffsetMinutes(ms: number, zone: string): number {
  return Math.round(zoneOffsetAt(ms, zone) / 60_000)
}

/** Whether the runtime knows a clock by this name (an IANA zone). */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** This computer's clock as an IANA zone ("America/Chicago"); null when the runtime does not say. */
export function computerZone(): string | null {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone
    return isTimeZone(zone) ? zone : null
  } catch {
    return null
  }
}

const HALF_YEAR_MS = 182 * 86_400_000

/**
 * Whether two zones are the same clock to him: the same time now, and half a year before and
 * after (so the same daylight saving too). "America/Chicago" and "US/Central" are one clock.
 */
export function sameClock(a: string, b: string, atMs: number): boolean {
  if (a === b) return true
  return [atMs - HALF_YEAR_MS, atMs, atMs + HALF_YEAR_MS].every((ms) => zoneOffsetMinutes(ms, a) === zoneOffsetMinutes(ms, b))
}

/**
 * Stretches of one clock as the same stretches of the day on another: a session that runs 7:00
 * to 12:00 in New York is 6:00 to 11:00 in Chicago. Moved by the difference between the two
 * clocks at `atMs` (the two may change to summer time on different dates, so the day matters);
 * a stretch pushed past midnight wraps (`inWindow` reads start > end as crossing midnight).
 * Everything else about each item is kept; nothing is changed when the clocks agree.
 */
export function shiftWindows<T extends { startMin: ClockMinutes; endMin: ClockMinutes }>(windows: readonly T[], fromZone: string, toZone: string, atMs: number): T[] {
  const delta = zoneOffsetMinutes(atMs, toZone) - zoneOffsetMinutes(atMs, fromZone)
  if (delta === 0) return [...windows]
  const move = (min: ClockMinutes): ClockMinutes => (((min + delta) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return windows.map((window) => ({ ...window, startMin: move(window.startMin), endMin: move(window.endMin) }))
}

/**
 * A wall-clock time on a zone, as ms UTC: the inverse of what Intl gives. `month` is 1 to 12.
 *
 * The zone's offset is taken a day before and a day after, so the answer is right on the days the
 * clocks change. Two wall-clock times are special on those days, and both are read the way a
 * JavaScript Date reads them:
 *   an hour that is skipped (02:30 when the clocks go forward) is read on the clock from before
 *   the change, which lands the same distance past it (03:30);
 *   an hour that comes twice (01:30 when they go back) is the first of the two.
 * US and European clocks change early on a Sunday, while the futures market is closed, so no fill
 * can carry such a time.
 */
export function zonedMoment(year: number, month: number, date: number, hour: number, minute: number, second: number, zone: string): number {
  const wall = Date.UTC(year, month - 1, date, hour, minute, second)
  if (!Number.isFinite(wall)) return Number.NaN
  const before = zoneOffsetAt(wall - 86_400_000, zone)
  const after = zoneOffsetAt(wall + 86_400_000, zone)
  // The earlier moment first: the larger offset.
  for (const offset of before >= after ? [before, after] : [after, before]) {
    if (zoneOffsetAt(wall - offset, zone) === offset) return wall - offset
  }
  return wall - before
}

/**
 * A moment from a trading day and clock minutes on the journal's clock. Evening minutes
 * from the open belong to the preceding calendar date. NaN for a day that is not a date.
 */
export function momentOf(day: DayKey, minutes: ClockMinutes, zone: string): number {
  const date = minutes >= dayRollMinutes(zone) ? addDays(day, -1) : day
  const ms = utcOf(date)
  if (ms === null) return Number.NaN
  const at = new Date(ms)
  return zonedMoment(at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate(), Math.floor(minutes / 60), minutes % 60, 0, zone)
}

/**
 * The day of a trade he tells with no day named: the trading day of `now`. In the evening that is
 * already tomorrow's, and a time of it that has not come yet is one of the day behind him ("took a
 * long at 9:35", told at 6 PM on Thursday, is Thursday's; on Sunday evening, Friday's).
 */
export function dayOfTold(now: number, minutes: ClockMinutes | null, zone: string): DayKey {
  const day = tradingDayAt(now, zone)
  const { date, weekday } = journalClock(now, zone)
  if (minutes === null || date >= day || !(momentOf(day, minutes, zone) > now)) return day
  return weekday === 0 ? addDays(date, -2) : date
}

/**
 * An entry as it reads after the journal's clock changed from one zone to another. Only what a
 * platform's file supplied moves: an entry with an import mark gets its day and its In and Out
 * minutes again from the mark's two moments. A value he typed over the file's stays as typed (it
 * no longer equals what the file gives on the old clock), and an entry without a mark is his
 * typing throughout: it comes back as the same object.
 */
export function reclocked<T extends Pick<EntryData, 'day' | 'entryMin' | 'exitMin' | 'imported'>>(data: T, fromZone: string, toZone: string): T {
  const mark = data.imported
  if (!mark) return data
  const patch: Partial<Pick<EntryData, 'day' | 'entryMin' | 'exitMin'>> = {}
  if (data.day === tradingDayAt(mark.tIn, fromZone)) patch.day = tradingDayAt(mark.tIn, toZone)
  if (data.entryMin === journalClock(mark.tIn, fromZone).minutes) patch.entryMin = journalClock(mark.tIn, toZone).minutes
  if (mark.tOut !== null && data.exitMin === journalClock(mark.tOut, fromZone).minutes) patch.exitMin = journalClock(mark.tOut, toZone).minutes
  const same = (patch.day ?? data.day) === data.day && (patch.entryMin ?? data.entryMin) === data.entryMin && (patch.exitMin ?? data.exitMin) === data.exitMin
  return same ? data : { ...data, ...patch }
}

/** 'YYYY-MM'. */
export function monthKey(day: DayKey): string {
  return day.slice(0, 7)
}

/** The Monday of a day's week. */
export function mondayOf(day: DayKey): DayKey {
  return addDays(day, -((weekdayOf(day) + 6) % 7))
}

/** 'YYYY-Www', the ISO week (Monday first; the week belongs to the year its Thursday is in). */
export function weekKey(day: DayKey): string {
  const thursday = addDays(mondayOf(day), 3)
  const year = Number(thursday.slice(0, 4))
  const firstThursday = addDays(mondayOf(dayKey(year, 1, 4)), 3)
  const week = Math.round(((utcOf(thursday) ?? 0) - (utcOf(firstThursday) ?? 0)) / (7 * 86_400_000)) + 1
  return `${pad(year, 4)}-W${pad(week)}`
}

export interface GridWeek {
  /** 'YYYY-Www'. */
  week: string
  /** Monday to Friday. Days of a neighbouring month are there so every row has five cells. */
  days: Array<{ day: DayKey; inMonth: boolean }>
}

/** The calendar page of a month ('YYYY-MM'): every week that has a weekday in it, Monday to Friday. */
export function daysOfMonthGrid(month: string): GridWeek[] {
  const first = `${month}-01`
  if (utcOf(first) === null) return []
  const weeks: GridWeek[] = []
  for (let monday = mondayOf(first); ; monday = addDays(monday, 7)) {
    const days = [0, 1, 2, 3, 4].map((offset) => {
      const day = addDays(monday, offset)
      return { day, inMonth: monthKey(day) === month }
    })
    if (days.some((cell) => cell.inMonth)) weeks.push({ week: weekKey(monday), days })
    else if (monday > first) break
  }
  return weeks
}

/**
 * The first and last day of a period, both included; null for all time. A week runs from its
 * Monday to its Sunday here, so an entry given a weekend date by hand still falls inside its week.
 */
export function periodRange(period: Period, today: DayKey): { from: DayKey; to: DayKey } | null {
  switch (period.type) {
    case 'all':
      return null
    case 'today':
      return { from: today, to: today }
    case 'week': {
      const monday = mondayOf(today)
      return { from: monday, to: addDays(monday, 6) }
    }
    case 'month':
      return monthRange(monthKey(today))
    case 'last-month':
      return monthRange(monthKey(addDays(`${monthKey(today)}-01`, -1)))
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }
    case 'range':
      return period.from <= period.to ? { from: period.from, to: period.to } : { from: period.to, to: period.from }
  }
}

function monthRange(month: string): { from: DayKey; to: DayKey } {
  const first = `${month}-01`
  // Day 28 plus four days is always in the next month; its first day less one is this month's last.
  const next = `${monthKey(addDays(`${month}-28`, 4))}-01`
  return { from: first, to: addDays(next, -1) }
}

/** Whether a time lies in a stretch of the clock. The end is exclusive; a stretch may cross midnight. */
export function inWindow(min: ClockMinutes, window: Pick<TimeWindow, 'startMin' | 'endMin'>): boolean {
  const { startMin, endMin } = window
  if (startMin === endMin) return false
  return startMin < endMin ? min >= startMin && min < endMin : min >= startMin || min < endMin
}

/** The windows of one kind that hold a time, in list order. */
export function windowsAt(min: ClockMinutes | null, windows: readonly TimeWindow[], kind: WindowKind): TimeWindow[] {
  if (min === null) return []
  return windows.filter((window) => window.kind === kind && inWindow(min, window))
}

/**
 * An entry's session: the one said in words; otherwise the session holding its In time (a run:
 * the start of its window); otherwise none. A time that was never given places nothing.
 */
export function sessionOf(data: Pick<EntryData, 'session' | 'kind' | 'entryMin' | 'windowStartMin'>, windows: readonly TimeWindow[]): string | null {
  if (data.session !== null) return data.session
  const min = data.kind === 'run' ? data.windowStartMin ?? data.entryMin : data.entryMin ?? data.windowStartMin
  return windowsAt(min, windows, 'session')[0]?.id ?? null
}

/**
 * A time as typed into a field, on the journal's clock: "942", "9:42", "0942", "9.42", "10am",
 * "2:30 pm", "14:05". Read as written: a time without am or pm is never moved to the afternoon.
 * Null for anything that is not a time of day.
 */
export function parseClock(text: string): ClockMinutes | null {
  const match = /^(\d{1,2})(?:[:.\s]?(\d{2}))?\s*(a|am|a\.m\.|p|pm|p\.m\.)?$/i.exec(text.trim())
  if (!match) return null
  let hours = Number(match[1])
  const minutes = match[2] === undefined ? 0 : Number(match[2])
  const half = match[3]?.[0]?.toLowerCase()
  if (minutes > 59) return null
  if (half) {
    if (hours < 1 || hours > 12) return null
    hours = (hours % 12) + (half === 'p' ? 12 : 0)
  } else if (hours > 23) return null
  return hours * 60 + minutes
}

/** "09:42" (24-hour, as the reader's keys write a time). */
export function clockText(min: ClockMinutes): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
}
