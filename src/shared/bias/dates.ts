/**
 * Dates that change how the index futures trade, worked out by rule (nothing is fetched): the
 * quarterly contract roll and the US market holidays.
 *
 * - The March, June, September and December contracts stop trading on the third Friday of their
 *   month at 8:30 AM Chicago. CME's roll date, when most volume has moved to the next contract,
 *   is the Monday before that Friday.
 * - Holidays are the US stock market's. On most of them the futures trade a short session; the
 *   exact hours are CME's to say, so the note says to check them.
 */
import { daysBetween, shiftDay } from './clock'
import type { DateNotes } from './types'

const two = (value: number): string => (value < 10 ? `0${value}` : String(value))
const keyOf = (year: number, month: number, date: number): string => {
  const at = new Date(Date.UTC(year, month - 1, date))
  return `${at.getUTCFullYear()}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCDate())}`
}
const weekdayOf = (year: number, month: number, date: number): number => new Date(Date.UTC(year, month - 1, date)).getUTCDay()

/** The date of the `nth` given weekday (0 Sunday) of a month. */
function nthWeekday(year: number, month: number, weekday: number, nth: number): number {
  return 1 + ((weekday - weekdayOf(year, month, 1) + 7) % 7) + (nth - 1) * 7
}

function lastWeekday(year: number, month: number, weekday: number): number {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return last - ((weekdayOf(year, month, last) - weekday + 7) % 7)
}

/** Easter Sunday (Gregorian), as month and date. */
function easter(year: number): { month: number; date: number } {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  return { month, date: ((h + l - 7 * m + 114) % 31) + 1 }
}

const CONTRACTS = [
  { month: 3, name: 'March', code: 'H' },
  { month: 6, name: 'June', code: 'M' },
  { month: 9, name: 'September', code: 'U' },
  { month: 12, name: 'December', code: 'Z' }
] as const

/** The third Friday of a month: the day a quarterly contract stops trading. */
export function thirdFriday(year: number, month: number): string {
  return keyOf(year, month, nthWeekday(year, month, 5, 3))
}

/** The contract change coming up (or under way) as of a calendar day. */
export function rollNote(today: string): DateNotes['roll'] {
  const year = Number(today.slice(0, 4))
  for (let index = 0; index < 8; index++) {
    const contract = CONTRACTS[index % 4]!
    const expiry = thirdFriday(year + Math.floor(index / 4), contract.month)
    if (expiry < today) continue
    const day = shiftDay(expiry, -4)
    const next = CONTRACTS[(index + 1) % 4]!
    return {
      day,
      expiry,
      daysTo: daysBetween(today, day),
      active: today >= day,
      next: `${next.name} (${next.code})`
    }
  }
  // Not reached: eight quarters always hold a later expiry.
  return { day: today, expiry: today, daysTo: 0, active: false, next: '' }
}

const CLOSED = 'US markets are closed.'
const SHORT = 'US stocks are closed and futures trade a short session. Check CME holiday hours.'
const EARLY = 'Early close: futures stop at 12:15 PM Chicago.'

interface Holiday {
  day: string
  name: string
  note: string
}

/** A holiday on a Saturday is kept the Friday before, one on a Sunday the Monday after. */
function observed(year: number, month: number, date: number, saturdayToFriday = true): string {
  const weekday = weekdayOf(year, month, date)
  if (weekday === 0) return keyOf(year, month, date + 1)
  if (weekday === 6 && saturdayToFriday) return keyOf(year, month, date - 1)
  return keyOf(year, month, date)
}

/** The US market holidays and early closes of a year, in date order. */
export function holidaysOf(year: number): Holiday[] {
  const spring = easter(year)
  const thanksgiving = nthWeekday(year, 11, 4, 4)
  const list: Holiday[] = [
    // New Year's Day on a Saturday is not kept on the Friday (the stock exchange's rule).
    { day: observed(year, 1, 1, false), name: "New Year's Day", note: CLOSED },
    {
      day: keyOf(year, 1, nthWeekday(year, 1, 1, 3)),
      name: 'Martin Luther King Jr. Day',
      note: SHORT
    },
    {
      day: keyOf(year, 2, nthWeekday(year, 2, 1, 3)),
      name: "Presidents' Day",
      note: SHORT
    },
    {
      day: keyOf(year, spring.month, spring.date - 2),
      name: 'Good Friday',
      note: 'US stocks are closed. Check CME holiday hours.'
    },
    {
      day: keyOf(year, 5, lastWeekday(year, 5, 1)),
      name: 'Memorial Day',
      note: SHORT
    },
    { day: observed(year, 6, 19), name: 'Juneteenth', note: SHORT },
    { day: observed(year, 7, 4), name: 'Independence Day', note: SHORT },
    {
      day: keyOf(year, 9, nthWeekday(year, 9, 1, 1)),
      name: 'Labor Day',
      note: SHORT
    },
    { day: keyOf(year, 11, thanksgiving), name: 'Thanksgiving', note: SHORT },
    {
      day: keyOf(year, 11, thanksgiving + 1),
      name: 'The day after Thanksgiving',
      note: EARLY
    },
    { day: observed(year, 12, 25), name: 'Christmas Day', note: CLOSED }
  ]
  // Christmas Eve is a short day when it is a weekday and not itself the day Christmas is kept.
  const eve = weekdayOf(year, 12, 24)
  if (eve >= 1 && eve <= 5 && observed(year, 12, 25) !== keyOf(year, 12, 24)) list.push({ day: keyOf(year, 12, 24), name: 'Christmas Eve', note: EARLY })
  return list
    .filter((item) => {
      const weekday = new Date(`${item.day}T00:00:00Z`).getUTCDay()
      return weekday >= 1 && weekday <= 5
    })
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** The next holiday or early close from a calendar day on, when it is within two weeks. */
export function nextHoliday(today: string): DateNotes['holiday'] {
  const year = Number(today.slice(0, 4))
  for (const item of [...holidaysOf(year), ...holidaysOf(year + 1)]) {
    const daysTo = daysBetween(today, item.day)
    if (daysTo < 0) continue
    return daysTo <= 14 ? { day: item.day, name: item.name, daysTo, note: item.note } : null
  }
  return null
}

export function dateNotes(today: string): DateNotes {
  return { roll: rollNote(today), holiday: nextHoliday(today) }
}

/** True when the index futures are trading: Sunday 5:00 PM to Friday 4:00 PM Chicago, less the daily 4:00 to 5:00 PM break. Holidays are not counted. */
export function futuresOpen(weekday: number, minutes: number): boolean {
  if (weekday === 6) return false
  if (weekday === 0) return minutes >= 17 * 60
  if (weekday === 5) return minutes < 16 * 60
  return minutes < 16 * 60 || minutes >= 17 * 60
}

/** For prop accounts that must be flat by 3:45 PM: that time, in minutes after midnight Chicago. Shorter days end earlier. */
export const FLAT_BY_MIN = 15 * 60 + 45

/** The part of the trading day a Chicago clock time is in. */
export function sessionPhase(weekday: number, minutes: number): string {
  if (!futuresOpen(weekday, minutes)) return weekday >= 1 && weekday <= 4 && minutes >= 960 && minutes < 1020 ? 'Daily break until 5:00 PM' : 'Market closed'
  if (minutes >= 1020 && minutes < 1140) return 'Evening open'
  if (minutes >= 1140 && minutes < 1380) return 'Asia session'
  if (minutes >= 1380 || minutes < 60) return 'Between Asia and London'
  if (minutes < 240) return 'London session'
  if (minutes < 510) return 'Before the New York open'
  if (minutes < 660) return 'New York morning'
  if (minutes < 750) return 'New York lunch'
  if (minutes < 900) return 'New York afternoon'
  return 'After the cash close'
}
