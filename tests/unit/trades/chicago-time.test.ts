import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { momentsOf } from '@shared/trades/import/entry'
import { compareWhen, tellsOf } from '@shared/trades/query'
import { dayRollMinutes, journalClock, momentOf, tradingDayAt } from '@shared/trades/time'
import { entriesByCell, entriesOfDay } from '../../../src/renderer/src/trades/calendar/month'
import { entry, NY, trade } from './fixtures'
import { blankData } from './harness'

const CT = 'America/Chicago'
const OPEN = 17 * 60

describe('Chicago trading days', () => {
  it.each([CT, 'US/Central', 'america/chicago'])('opens Monday at 17:00 on both daylight-saving Sundays in %s', (zone) => {
    for (const [open, friday, monday] of [
      ['2026-03-08T22:00:00Z', '2026-03-06', '2026-03-09'],
      ['2026-11-01T23:00:00Z', '2026-10-30', '2026-11-02']
    ] as const) {
      const utc = Date.parse(open)
      expect(tradingDayAt(utc - 1, zone)).toBe(friday)
      expect(tradingDayAt(utc, zone)).toBe(monday)
      expect(momentOf(monday, OPEN, zone)).toBe(utc)
      expect(momentOf(monday, OPEN, zone)).toBe(momentOf(monday, 18 * 60, NY))
      expect(momentOf(monday, OPEN + 59, zone)).toBe(utc + 59 * 60_000)
    }
  })

  it('round-trips the local clock around the boundary and retains the Friday close', () => {
    const day = '2026-12-01'
    for (const minutes of [0, 450, OPEN - 1, OPEN, OPEN + 1, OPEN + 59, 18 * 60, 1439]) {
      const stamp = momentOf(day, minutes, CT)
      expect(tradingDayAt(stamp, CT)).toBe(day)
      expect(journalClock(stamp, CT).minutes).toBe(minutes)
    }
    expect(momentOf(day, OPEN - 1, CT)).toBe(Date.parse('2026-12-01T22:59Z'))
    expect(momentOf(day, OPEN, CT)).toBe(Date.parse('2026-11-30T23:00Z'))
    expect(tradingDayAt(Date.parse('2026-12-04T23:00Z'), CT)).toBe('2026-12-04')
    expect(tradingDayAt(Date.parse('2026-12-05T23:00Z'), CT)).toBe('2026-12-04')
  })

  it('keeps the default profile and all other clocks on their previous 18:00 boundary', () => {
    expect(defaultJournalConfig().profile.timeZone).toBe(NY)
    for (const zone of [NY, 'UTC', 'America/Winnipeg', 'Europe/London', 'America/Los_Angeles']) {
      expect(dayRollMinutes(zone)).toBe(18 * 60)
      expect(journalClock(momentOf('2026-12-01', OPEN, zone), zone).date).toBe('2026-12-01')
      expect(journalClock(momentOf('2026-12-01', 18 * 60, zone), zone).date).toBe('2026-11-30')
    }
  })

  it('resolves a typed evening on the prior calendar date and an exit across the next open', () => {
    const day = '2026-12-01'
    expect(momentsOf(blankData({ day, entryMin: OPEN + 5, exitMin: 510 }), CT)).toEqual({
      tIn: Date.parse('2026-11-30T23:05Z'), tOut: Date.parse('2026-12-01T14:30Z')
    })
    expect(momentsOf(blankData({ day, entryMin: 955, exitMin: OPEN + 5 }), CT)).toEqual({
      tIn: Date.parse('2026-12-01T21:55Z'), tOut: Date.parse('2026-12-01T23:05Z')
    })
  })

  it('sorts the opening hour first and detects a quick re-entry through 18:00', () => {
    const config = defaultJournalConfig(CT)
    const first = trade('first', -100, null, { entryMin: OPEN + 40, exitMin: OPEN + 55 })
    const second = trade('second', 100, null, { entryMin: 18 * 60 + 5 })
    const morning = trade('morning', 100, null, { entryMin: 510 })
    const entries = [morning, first, second]
    expect([...entries].sort((a, b) => compareWhen(a, b, CT))).toEqual([first, second, morning])
    expect(tellsOf(second, entries, entries, config)).toEqual(['second', 'after-loss', 'quick-reentry'])
    expect(compareWhen(first, second, NY)).toBeGreaterThan(0)
  })

  it('uses the profile clock for calendar cells when a Sunday date was entered by hand', () => {
    const day = '2026-11-29'
    const before = entry('before', { day, entryMin: OPEN - 1 })
    const after = entry('after', { day, kind: 'run', windowStartMin: OPEN })
    const entries = [before, after]
    expect(entriesByCell(entries, 'US/Central').get('2026-11-27')).toEqual([before])
    expect(entriesOfDay('2026-11-30', entries, CT)).toEqual([after])
    expect(entriesOfDay('2026-11-27', entries, NY)).toEqual(entries)
  })
})
