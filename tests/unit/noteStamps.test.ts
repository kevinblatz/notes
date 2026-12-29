import { describe, expect, it } from 'vitest'
import { noteStamps, plainSpaces } from '../../src/shared/noteStamps'

const CHICAGO = 'America/Chicago'
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** A moment said in UTC; Chicago is six hours behind in winter and five in summer. */
const utc = (year: number, month: number, day: number, hour: number, minute = 0, second = 0): number => Date.UTC(year, month - 1, day, hour, minute, second)

const NOW = utc(2026, 12, 10, 18) // Thursday 10 December 2026, noon in Chicago
const words = (created: number, updated: number, now = NOW, zone: string = CHICAGO): string[] => noteStamps(created, updated, now, zone).map((stamp) => `${stamp.label} ${stamp.words}`)

describe('the stamps on a note', () => {
  it('a note that was written and left alone carries one stamp, labelled', () => {
    const created = utc(2026, 12, 8, 15, 41, 7)
    expect(words(created, created)).toEqual(['Created Tue Dec 8, 9:41 AM'])
  })

  it('an edit in a later minute adds when, also labelled', () => {
    const created = utc(2026, 12, 8, 15, 41, 7)
    expect(words(created, created + 3 * MINUTE)).toEqual(['Created Tue Dec 8, 9:41 AM', 'Edited Tue Dec 8, 9:44 AM'])
    expect(words(created, utc(2026, 12, 9, 20, 15))).toEqual(['Created Tue Dec 8, 9:41 AM', 'Edited Wed Dec 9, 2:15 PM'])
  })

  it('an edit within the minute the note was made in is not said twice', () => {
    const created = utc(2026, 12, 8, 15, 41, 7)
    expect(words(created, created + 40_000)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    // 15 seconds later, but the clock on the wall has moved on a minute: that is a later time.
    expect(words(utc(2026, 12, 8, 15, 41, 50), utc(2026, 12, 8, 15, 42, 5))).toEqual(['Created Tue Dec 8, 9:41 AM', 'Edited Tue Dec 8, 9:42 AM'])
  })

  it('reads the clock the way a wall clock does: noon, midnight, single-digit hours, two-digit minutes', () => {
    expect(words(utc(2026, 12, 8, 18, 0), 0)).toEqual(['Created Tue Dec 8, 12:00 PM'])
    expect(words(utc(2026, 12, 8, 6, 5), 0)).toEqual(['Created Tue Dec 8, 12:05 AM'])
    expect(words(utc(2026, 12, 8, 7, 9), 0)).toEqual(['Created Tue Dec 8, 1:09 AM'])
    expect(words(utc(2026, 12, 9, 5, 59), 0)).toEqual(['Created Tue Dec 8, 11:59 PM'])
    expect(words(utc(2026, 12, 8, 19, 30), 0)).toEqual(['Created Tue Dec 8, 1:30 PM'])
  })

  it('the day is the zone’s day, not the day in UTC', () => {
    // 03:30 on the 9th in UTC is still the evening of the 8th in Chicago.
    expect(words(utc(2026, 12, 9, 3, 30), 0)).toEqual(['Created Tue Dec 8, 9:30 PM'])
    expect(words(utc(2026, 12, 9, 3, 30), 0, NOW, 'Europe/London')).toEqual(['Created Wed Dec 9, 3:30 AM'])
    expect(words(utc(2026, 12, 9, 3, 30), 0, NOW, 'Asia/Tokyo')).toEqual(['Created Wed Dec 9, 12:30 PM'])
  })

  it('follows the clock change: the same wall time in summer and in winter', () => {
    expect(words(utc(2026, 7, 1, 14, 41), 0)).toEqual(['Created Wed Jul 1, 9:41 AM'])
    expect(words(utc(2026, 12, 1, 15, 41), 0)).toEqual(['Created Tue Dec 1, 9:41 AM'])
    // The night the clocks go back (1 November 2026): 1:30 AM happens twice, an hour apart.
    expect(words(utc(2026, 11, 1, 6, 30), utc(2026, 11, 1, 7, 30))).toEqual(['Created Sun Nov 1, 1:30 AM'])
    expect(words(utc(2026, 11, 1, 6, 30), utc(2026, 11, 1, 8, 30))).toEqual(['Created Sun Nov 1, 1:30 AM', 'Edited Sun Nov 1, 2:30 AM'])
  })

  it('says the year when it is not this one, and only then', () => {
    const lastYear = utc(2025, 12, 8, 15, 41)
    expect(words(lastYear, lastYear)).toEqual(['Created Mon Dec 8, 2025, 9:41 AM'])
    expect(words(lastYear, utc(2026, 1, 5, 16, 0))).toEqual(['Created Mon Dec 8, 2025, 9:41 AM', 'Edited Mon Jan 5, 10:00 AM'])
    // The year turns by the zone's clock: 9:00 PM on 31 December in Chicago is already 2027 in UTC.
    const newYearsEve = utc(2027, 1, 1, 3, 0)
    expect(words(newYearsEve, 0, utc(2027, 1, 1, 4, 0))).toEqual(['Created Thu Dec 31, 9:00 PM'])
    expect(words(newYearsEve, 0, utc(2027, 1, 2, 18, 0))).toEqual(['Created Thu Dec 31, 2026, 9:00 PM'])
    expect(words(utc(2027, 1, 1, 7, 0), 0, utc(2027, 1, 2, 18, 0))).toEqual(['Created Fri Jan 1, 1:00 AM'])
  })

  it('gives the whole moment for the tooltip and a machine’s form of it', () => {
    const created = utc(2026, 12, 8, 15, 41, 7)
    const both = noteStamps(created, utc(2026, 7, 1, 14, 5, 9) + 366 * DAY, NOW + 400 * DAY, CHICAGO)
    expect(both.map((one) => one.label)).toEqual(['Created', 'Edited'])
    const stamp = both[0]!
    const edited = both[1]!
    expect(stamp.iso).toBe('2026-12-08T15:41:07.000Z')
    expect(stamp.full).toContain('Tuesday, December 8, 2026')
    expect(stamp.full).toContain('9:41:07 AM')
    expect(stamp.full).toContain('CST')
    expect(edited.full).toContain('9:05:09 AM')
    expect(edited.full).toContain('CDT')
    // Plain spaces only (no narrow or no-break ones): nothing a copy or a test would trip over.
    for (const text of [stamp.words, stamp.full, edited.words, edited.full]) expect(text).not.toMatch(/[^\S ]/)
  })

  it('a narrow or no-break space from the date formatter becomes a plain one', () => {
    const narrow = String.fromCharCode(0x202f)
    const fixed = String.fromCharCode(0xa0)
    expect(plainSpaces(`Tuesday, December 8, 2026 at 9:41:07${narrow}AM${fixed}CST`)).toBe('Tuesday, December 8, 2026 at 9:41:07 AM CST')
    expect(plainSpaces('nothing to change')).toBe('nothing to change')
  })

  it('never shows an edit from before the note was made, and nothing at all for a time that is not one', () => {
    const created = utc(2026, 12, 8, 15, 41)
    expect(words(created, created - DAY)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    expect(words(created, Number.NaN)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    expect(words(created, Number.POSITIVE_INFINITY)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    expect(noteStamps(Number.NaN, created, NOW, CHICAGO)).toEqual([])
    expect(noteStamps(Number.POSITIVE_INFINITY, created, NOW, CHICAGO)).toEqual([])
    // Too far out for a calendar: no stamp, not an error.
    expect(noteStamps(9e15, 9e15, NOW, CHICAGO)).toEqual([])
    expect(words(created, 9e15)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    // A clock that is not telling the time: the note's own year is "this year".
    expect(words(created, created, Number.NaN)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    expect(words(created, created, 9e15)).toEqual(['Created Tue Dec 8, 9:41 AM'])
    expect(words(created, utc(2027, 3, 1, 16, 0), Number.NaN)).toEqual(['Created Tue Dec 8, 9:41 AM', 'Edited Mon Mar 1, 2027, 10:00 AM'])
  })

  it('without a zone it is the computer’s own, and a zone the computer does not know falls back to it', () => {
    const created = utc(2026, 12, 8, 15, 41, 7)
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone
    expect(noteStamps(created, created + HOUR, NOW)).toEqual(noteStamps(created, created + HOUR, NOW, own))
    expect(noteStamps(created, created + HOUR, NOW, 'Not/AZone')).toEqual(noteStamps(created, created + HOUR, NOW))
  })

  it('every minute of a week reads as its own wall-clock minute', () => {
    // Held against a second, separate reading of the same clock (hour and minute by themselves).
    const check = new Intl.DateTimeFormat('en-GB', { timeZone: CHICAGO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short', day: 'numeric', month: 'short' })
    const start = utc(2026, 10, 29, 0)
    for (let step = 0; step < 7 * 24 * 60; step += 7) {
      const ms = start + step * MINUTE + 31_000
      const parts = Object.fromEntries(check.formatToParts(ms).map((part) => [part.type, part.value]))
      const hour24 = Number(parts.hour)
      const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
      const expected = `Created ${parts.weekday} ${parts.month} ${Number(parts.day)}, ${hour12}:${parts.minute} ${hour24 < 12 ? 'AM' : 'PM'}`
      expect(words(ms, 0)).toEqual([expected])
    }
  })
})
