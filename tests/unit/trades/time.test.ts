import { describe, expect, it } from 'vitest'
import { DEFAULT_WINDOWS } from '@shared/trades/defaults'
import { addDays, clockText, daysOfMonthGrid, inWindow, isDayKey, journalClock, mondayOf, monthKey, parseClock, periodRange, sessionOf, tradingDayAt, weekdayOf, weekKey, windowsAt } from '@shared/trades/time'
import { blankData } from './harness'

const NY = 'America/New_York'
const utc = (y: number, m: number, d: number, h = 0, min = 0): number => Date.UTC(y, m - 1, d, h, min)

describe('the journal clock', () => {
  it('reads the date, the minutes and the weekday in the journal’s zone', () => {
    // Wednesday 25 November 2026, 09:42 in New York (EST, UTC-5).
    expect(journalClock(utc(2026, 11, 25, 14, 42), NY)).toEqual({ date: '2026-11-25', minutes: 9 * 60 + 42, weekday: 3 })
    // The same moment is Wednesday 23:42 in Tokyo.
    expect(journalClock(utc(2026, 11, 25, 14, 42), 'Asia/Tokyo')).toEqual({ date: '2026-11-25', minutes: 23 * 60 + 42, weekday: 3 })
    // 02:00 UTC is still the evening before in New York.
    expect(journalClock(utc(2026, 11, 26, 2, 0), NY)).toEqual({ date: '2026-11-25', minutes: 21 * 60, weekday: 3 })
    // Midnight is 0, never 24:00.
    expect(journalClock(utc(2026, 11, 25, 5, 0), NY).minutes).toBe(0)
  })

  it('follows daylight saving when the clocks go forward (Sunday 8 March 2026)', () => {
    expect(journalClock(utc(2026, 3, 8, 6, 59), NY)).toEqual({ date: '2026-03-08', minutes: 119, weekday: 0 })
    // One minute later it is 03:00: the hour from 2 to 3 does not exist.
    expect(journalClock(utc(2026, 3, 8, 7, 0), NY)).toEqual({ date: '2026-03-08', minutes: 180, weekday: 0 })
    // 09:30 on the Friday before is 14:30 UTC, on the Monday after 13:30 UTC.
    expect(journalClock(utc(2026, 3, 6, 14, 30), NY).minutes).toBe(570)
    expect(journalClock(utc(2026, 3, 9, 13, 30), NY).minutes).toBe(570)
  })

  it('follows daylight saving when the clocks go back (Sunday 1 November 2026)', () => {
    expect(journalClock(utc(2026, 11, 1, 5, 59), NY)).toEqual({ date: '2026-11-01', minutes: 119, weekday: 0 })
    // 01:00 comes round a second time.
    expect(journalClock(utc(2026, 11, 1, 6, 0), NY)).toEqual({ date: '2026-11-01', minutes: 60, weekday: 0 })
    expect(journalClock(utc(2026, 10, 30, 13, 30), NY).minutes).toBe(570)
    expect(journalClock(utc(2026, 11, 2, 14, 30), NY).minutes).toBe(570)
  })

  it('reads an unknown zone as New York instead of failing', () => {
    expect(journalClock(utc(2026, 11, 25, 14, 42), 'Mars/Olympus')).toEqual(journalClock(utc(2026, 11, 25, 14, 42), NY))
  })
})

describe('the trading day', () => {
  it('turns over at 18:00', () => {
    // Thursday 26 November 2026 (EST).
    expect(tradingDayAt(utc(2026, 11, 26, 22, 59), NY)).toBe('2026-11-26')
    expect(tradingDayAt(utc(2026, 11, 26, 23, 0), NY)).toBe('2026-11-27')
    expect(tradingDayAt(utc(2026, 11, 26, 14, 30), NY)).toBe('2026-11-26')
  })

  it('keeps Friday evening on Friday', () => {
    expect(tradingDayAt(utc(2026, 11, 27, 23, 0), NY)).toBe('2026-11-27')
    expect(tradingDayAt(utc(2026, 11, 28, 4, 59), NY)).toBe('2026-11-27')
  })

  it('gives Saturday, at any hour, to the Friday before', () => {
    expect(tradingDayAt(utc(2026, 11, 28, 5, 0), NY)).toBe('2026-11-27')
    expect(tradingDayAt(utc(2026, 11, 28, 19, 0), NY)).toBe('2026-11-27')
    expect(tradingDayAt(utc(2026, 11, 29, 1, 0), NY)).toBe('2026-11-27')
  })

  it('gives Sunday before 18:00 to Friday and Sunday evening to Monday', () => {
    expect(tradingDayAt(utc(2026, 11, 29, 15, 0), NY)).toBe('2026-11-27')
    expect(tradingDayAt(utc(2026, 11, 29, 22, 59), NY)).toBe('2026-11-27')
    expect(tradingDayAt(utc(2026, 11, 29, 23, 0), NY)).toBe('2026-11-30')
    expect(tradingDayAt(utc(2026, 11, 30, 4, 0), NY)).toBe('2026-11-30')
  })

  it('finds 18:00 on the Sundays the clocks change', () => {
    // 8 March 2026: already daylight time in the evening, so 18:00 is 22:00 UTC.
    expect(tradingDayAt(utc(2026, 3, 8, 21, 59), NY)).toBe('2026-03-06')
    expect(tradingDayAt(utc(2026, 3, 8, 22, 0), NY)).toBe('2026-03-09')
    // 1 November 2026: back on standard time, so 18:00 is 23:00 UTC.
    expect(tradingDayAt(utc(2026, 11, 1, 22, 0), NY)).toBe('2026-10-30')
    expect(tradingDayAt(utc(2026, 11, 1, 22, 59), NY)).toBe('2026-10-30')
    expect(tradingDayAt(utc(2026, 11, 1, 23, 0), NY)).toBe('2026-11-02')
  })

  it('carries a month and a year over', () => {
    // Thursday 31 December 2026, 19:00: Friday 1 January.
    expect(tradingDayAt(utc(2027, 1, 1, 0, 0), NY)).toBe('2027-01-01')
    // Sunday 31 January 2027, 18:30: Monday 1 February.
    expect(tradingDayAt(utc(2027, 1, 31, 23, 30), NY)).toBe('2027-02-01')
  })
})

describe('days, weeks and months', () => {
  it('moves days as calendar dates', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
    expect(addDays('2026-10-31', 2)).toBe('2026-11-02')
    expect(addDays('not a day', 3)).toBe('not a day')
    expect(weekdayOf('2026-11-25')).toBe(3)
    expect(weekdayOf('2026-11-29')).toBe(0)
    expect(mondayOf('2026-11-29')).toBe('2026-11-23')
    expect(mondayOf('2026-11-23')).toBe('2026-11-23')
    expect(monthKey('2026-11-25')).toBe('2026-11')
    expect(isDayKey('2026-02-30')).toBe(false)
    expect(isDayKey('2026-02-28')).toBe(true)
    expect(isDayKey(20260228)).toBe(false)
  })

  it('names ISO weeks', () => {
    expect(weekKey('2026-11-25')).toBe('2026-W48')
    expect(weekKey('2026-01-01')).toBe('2026-W01')
    expect(weekKey('2025-12-29')).toBe('2026-W01')
    expect(weekKey('2027-01-01')).toBe('2026-W53')
    expect(weekKey('2027-01-04')).toBe('2027-W01')
    expect(weekKey('2024-12-30')).toBe('2025-W01')
    // Monday to Sunday share a week.
    expect(weekKey('2026-11-23')).toBe(weekKey('2026-11-29'))
  })

  it('lays a month out Monday to Friday', () => {
    // November 2026 starts on a Sunday and ends on a Monday.
    const november = daysOfMonthGrid('2026-11')
    expect(november.map((week) => week.days[0]!.day)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'])
    expect(november.map((week) => week.week)).toEqual(['2026-W45', '2026-W46', '2026-W47', '2026-W48', '2026-W49'])
    expect(november[4]!.days).toEqual([
      { day: '2026-11-30', inMonth: true },
      { day: '2026-12-01', inMonth: false },
      { day: '2026-12-02', inMonth: false },
      { day: '2026-12-03', inMonth: false },
      { day: '2026-12-04', inMonth: false }
    ])
    // October 2026 starts on a Thursday.
    expect(daysOfMonthGrid('2026-10')[0]!.days.map((cell) => cell.inMonth)).toEqual([false, false, false, true, true])
    expect(daysOfMonthGrid('2026-10')).toHaveLength(5)
    // A month whose weekdays fill four rows exactly: February 2027 (Monday 1 to Sunday 28).
    expect(daysOfMonthGrid('2027-02')).toHaveLength(4)
    expect(daysOfMonthGrid('2026-13')).toEqual([])
  })

  it('gives each period its first and last day', () => {
    const today = '2026-11-25'
    expect(periodRange({ type: 'all' }, today)).toBeNull()
    expect(periodRange({ type: 'today' }, today)).toEqual({ from: today, to: today })
    expect(periodRange({ type: 'week' }, today)).toEqual({ from: '2026-11-23', to: '2026-11-29' })
    expect(periodRange({ type: 'month' }, today)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodRange({ type: 'last-month' }, today)).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(periodRange({ type: 'last-month' }, '2027-01-04')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodRange({ type: 'month' }, '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(periodRange({ type: 'year' }, today)).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(periodRange({ type: 'range', from: '2026-11-20', to: '2026-11-02' }, today)).toEqual({ from: '2026-11-02', to: '2026-11-20' })
  })
})

describe('windows and sessions', () => {
  const asia = DEFAULT_WINDOWS.find((window) => window.id === 'asia')!

  it('holds a time from its start up to, not at, its end', () => {
    expect(inWindow(510, { startMin: 510, endMin: 660 })).toBe(true)
    expect(inWindow(659, { startMin: 510, endMin: 660 })).toBe(true)
    expect(inWindow(660, { startMin: 510, endMin: 660 })).toBe(false)
    expect(inWindow(509, { startMin: 510, endMin: 660 })).toBe(false)
    expect(inWindow(600, { startMin: 600, endMin: 600 })).toBe(false)
  })

  it('crosses midnight', () => {
    expect(inWindow(18 * 60, asia)).toBe(true)
    expect(inWindow(23 * 60 + 59, asia)).toBe(true)
    expect(inWindow(0, asia)).toBe(true)
    expect(inWindow(119, asia)).toBe(true)
    expect(inWindow(120, asia)).toBe(false)
    expect(inWindow(17 * 60 + 59, asia)).toBe(false)
  })

  it('finds the killzones and macros a time is in', () => {
    expect(windowsAt(9 * 60 + 42, DEFAULT_WINDOWS, 'killzone').map((window) => window.id)).toEqual(['kz-ny-am'])
    expect(windowsAt(10 * 60 + 15, DEFAULT_WINDOWS, 'macro').map((window) => window.id)).toEqual(['sb-am'])
    expect(windowsAt(12 * 60 + 30, DEFAULT_WINDOWS, 'killzone')).toEqual([])
    expect(windowsAt(null, DEFAULT_WINDOWS, 'session')).toEqual([])
  })

  it('takes the session said in words, else the one holding the time, else none', () => {
    expect(sessionOf(blankData({ session: 'london', entryMin: 9 * 60 + 42 }), DEFAULT_WINDOWS)).toBe('london')
    expect(sessionOf(blankData({ entryMin: 9 * 60 + 42 }), DEFAULT_WINDOWS)).toBe('ny-am')
    expect(sessionOf(blankData({ entryMin: 3 * 60 }), DEFAULT_WINDOWS)).toBe('london')
    expect(sessionOf(blankData({ entryMin: 23 * 60 }), DEFAULT_WINDOWS)).toBe('asia')
    // The daily break belongs to no session.
    expect(sessionOf(blankData({ entryMin: 17 * 60 + 30 }), DEFAULT_WINDOWS)).toBeNull()
    expect(sessionOf(blankData(), DEFAULT_WINDOWS)).toBeNull()
    // A run is placed by the start of its window.
    expect(sessionOf(blankData({ kind: 'run', windowStartMin: 8 * 60 + 45, windowEndMin: 13 * 60 + 30 }), DEFAULT_WINDOWS)).toBe('ny-am')
  })
})

describe('a typed time', () => {
  it('reads the ways a time is typed', () => {
    const cases: Array<[string, number | null]> = [
      ['942', 582], ['0942', 582], ['9:42', 582], ['9.42', 582], ['09:42', 582], [' 9:42 ', 582], ['1015', 615], ['10', 600], ['9', 540],
      ['10am', 600], ['10 AM', 600], ['2:30pm', 870], ['230 pm', 870], ['2:30 p.m.', 870], ['12am', 0], ['12pm', 720], ['12:05 am', 5],
      ['14:05', 845], ['0', 0], ['2359', 1439], ['00:00', 0],
      ['2400', null], ['960', null], ['9:60', null], ['13pm', null], ['0am', null], ['', null], ['soon', null], ['9:4', null], ['12345', null], ['-930', null], ['9:42:10', null]
    ]
    for (const [typed, minutes] of cases) expect(parseClock(typed), typed).toBe(minutes)
  })

  it('never moves a bare time to the afternoon', () => {
    expect(parseClock('230')).toBe(150)
  })

  it('writes minutes back as a clock', () => {
    expect(clockText(582)).toBe('09:42')
    expect(clockText(0)).toBe('00:00')
    expect(clockText(1439)).toBe('23:59')
  })
})
