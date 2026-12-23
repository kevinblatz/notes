/** Holidays and early closes: what the clock beside the news says, when the market is open, and the flat-by line. */
import { describe, expect, it } from 'vitest'
import { ctMoment } from '@shared/bias/clock'
import { closedAllDay, flatByToday, holidayLine, holidayOn, holidaysOf, marketOpen, nextHoliday, phaseAt } from '@shared/bias/dates'

const at = (day: string, hour: number, minute = 0): number => ctMoment(day, hour * 60 + minute)

describe('the holiday table', () => {
  it('knows the July 3 early close in the years it applies', () => {
    const days = (year: number): string[] => holidaysOf(year).map((item) => item.day)
    // The Fourth on a Tuesday (2028) and on a Friday (2025).
    expect(days(2028)).toContain('2028-07-03')
    expect(days(2025)).toContain('2025-07-03')
    expect(holidayOn('2028-07-03')).toMatchObject({ stopsAt: 12 * 60 + 15 })
    // On a Saturday it is kept on Friday the 3rd, which is the holiday itself; after a Sunday or on a Monday there is no short 3rd.
    expect(holidayOn('2026-07-03')).toMatchObject({ name: 'Independence Day' })
    expect(days(2027)).not.toContain('2027-07-03')
    expect(days(2022)).not.toContain('2022-07-03')
  })

  it('says of every one when the futures stop', () => {
    const stops = Object.fromEntries(holidaysOf(2026).map((item) => [item.name, item.stopsAt]))
    expect(stops).toEqual({
      "New Year's Day": 0,
      'Martin Luther King Jr. Day': 720,
      "Presidents' Day": 720,
      'Good Friday': 495,
      'Memorial Day': 720,
      Juneteenth: 720,
      'Independence Day': 720,
      'Labor Day': 720,
      Thanksgiving: 720,
      'The day after Thanksgiving': 735,
      'Christmas Eve': 735,
      'Christmas Day': 0
    })
  })
})

describe('a day with no trading at all', () => {
  it('the weekend, the closed holidays and Good Friday; a day that only stops early is a trading day', () => {
    for (const day of ['2026-12-19', '2026-12-20', '2026-12-25', '2027-01-01', '2026-04-03']) expect(closedAllDay(day), day).toBe(true)
    for (const day of ['2026-12-21', '2026-12-24', '2026-12-31', '2026-11-26', '2026-11-27', '2026-05-25', '2027-01-04']) expect(closedAllDay(day), day).toBe(false)
  })
})

describe('the clock on a holiday', () => {
  it('Christmas Eve: open until 12:15 PM, closed after it and that evening', () => {
    expect(phaseAt(at('2026-12-24', 9, 30))).toBe('New York morning')
    expect(holidayLine(at('2026-12-24', 9, 30))).toBe('Christmas Eve: futures close at 12:15 PM today')
    expect(marketOpen(at('2026-12-24', 12, 14))).toBe(true)
    expect(marketOpen(at('2026-12-24', 12, 15))).toBe(false)
    expect(phaseAt(at('2026-12-24', 13, 30))).toBe('Market closed')
    expect(holidayLine(at('2026-12-24', 13, 30))).toBe('Christmas Eve: futures closed at 12:15 PM')
    // Not the daily break: Christmas Day does not trade, so nothing opens at five.
    expect(phaseAt(at('2026-12-24', 16, 10))).toBe('Market closed')
    expect(phaseAt(at('2026-12-24', 19))).toBe('Market closed')
  })

  it('Christmas Day is closed, whatever the hour, until Sunday evening', () => {
    for (const hour of [1, 9, 14, 18, 23]) {
      expect(marketOpen(at('2026-12-25', hour))).toBe(false)
      expect(phaseAt(at('2026-12-25', hour))).toBe('Market closed')
    }
    expect(holidayLine(at('2026-12-25', 9, 30))).toBe('Christmas Day')
    expect(phaseAt(at('2026-12-27', 15))).toBe('Market closed until 5:00 PM')
    expect(marketOpen(at('2026-12-27', 17))).toBe(true)
  })

  it("New Year's Eve trades to 4:00 PM and does not open again that evening", () => {
    expect(phaseAt(at('2026-12-31', 15, 30))).toBe('After the cash close')
    expect(phaseAt(at('2026-12-31', 16, 10))).toBe('Market closed')
    expect(marketOpen(at('2026-12-31', 17, 30))).toBe(false)
    expect(holidayLine(at('2026-12-31', 15, 30))).toBe('')
  })

  it('Thanksgiving stops at noon and opens again at five; the Friday is a half day', () => {
    expect(phaseAt(at('2026-11-26', 10))).toBe('New York morning')
    expect(phaseAt(at('2026-11-26', 13))).toBe('Market closed until 5:00 PM')
    expect(phaseAt(at('2026-11-26', 16, 10))).toBe('Market closed until 5:00 PM')
    expect(marketOpen(at('2026-11-26', 18))).toBe(true)
    // The evening is Friday's trading: Thanksgiving is over.
    expect(holidayLine(at('2026-11-26', 18))).toBe('')
    expect(marketOpen(at('2026-11-27', 12, 30))).toBe(false)
  })

  it('Good Friday: hours differ by the year, so none are made up', () => {
    expect(phaseAt(at('2027-03-26', 7))).toBe('Good Friday: check CME hours')
    expect(phaseAt(at('2027-03-25', 18))).toBe('Good Friday: check CME hours')
    expect(phaseAt(at('2027-03-26', 9))).toBe('Market closed')
    expect(holidayLine(at('2027-03-26', 9))).toBe('Good Friday')
  })

  it('an ordinary day reads as before', () => {
    expect(phaseAt(at('2026-12-09', 9, 42))).toBe('New York morning')
    expect(phaseAt(at('2026-12-09', 16, 10))).toBe('Daily break until 5:00 PM')
    expect(phaseAt(at('2026-12-12', 10))).toBe('Market closed')
    expect(holidayLine(at('2026-12-09', 9, 42))).toBe('')
  })
})

describe('the flat-by line', () => {
  it('is only for a day of ordinary length: no cut-off is guessed on the others', () => {
    expect(flatByToday(at('2026-12-23', 14, 30))).toBe(at('2026-12-23', 15, 45))
    expect(flatByToday(at('2026-12-24', 11))).toBeNull()
    expect(flatByToday(at('2026-12-25', 14, 30))).toBeNull()
    expect(flatByToday(at('2026-11-26', 11))).toBeNull()
    expect(flatByToday(at('2026-12-26', 14, 30))).toBeNull()
  })

  it('the holiday to come leaves out the one of today, which the clock already says', () => {
    expect(nextHoliday('2026-12-24')).toMatchObject({ name: 'Christmas Eve', daysTo: 0 })
    expect(nextHoliday('2026-12-24', true)).toMatchObject({ name: 'Christmas Day', daysTo: 1 })
  })
})
