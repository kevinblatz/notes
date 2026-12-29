/**
 * Chicago time and the session levels. The bars are made up (tests/e2e/bias-data.ts): each level
 * is drawn to land on a known price at a known minute, so the rules can be checked exactly.
 */
import { describe, expect, it } from 'vitest'
import { clockLabel, ctClockLabel, ctMinutes, ctMoment, ctOffset, ctParts, dayLabel, daysBetween, shiftDay, spanLabel, tradeDay } from '@shared/bias/clock'
import { DEFAULT_RULES, inWindow, sessionLevels, widen } from '@shared/bias/levels'
import type { Bar, Level, LevelKey, LevelSet } from '@shared/bias/types'
import { barsThrough, MES_BARS, MNQ_BARS, NOW } from '../../e2e/bias-data'

const level = (set: LevelSet | null, key: LevelKey): Level => {
  const found = set?.levels.find((item) => item.key === key)
  if (!found) throw new Error(`no ${key}`)
  return found
}
const until = (bars: readonly Bar[], t: number): Bar[] => bars.filter((bar) => bar.t < t)
const ct = (date: number, hour: number, minute: number): number => Date.UTC(2026, 11, date, hour + 6, minute)

describe('Chicago time', () => {
  it('reads a moment on the Chicago clock, in winter and in summer', () => {
    expect(ctParts(Date.UTC(2026, 11, 9, 15, 42, 7))).toEqual({ day: '2026-12-09', minutes: 9 * 60 + 42, seconds: 7, weekday: 3 })
    expect(ctOffset(Date.UTC(2026, 11, 9, 15, 42))).toBe(-360)
    // July is on daylight time: five hours behind UTC.
    expect(ctParts(Date.UTC(2026, 6, 1, 13, 30))).toMatchObject({ day: '2026-07-01', minutes: 8 * 60 + 30 })
    expect(ctMinutes(Date.UTC(2026, 6, 1, 4, 59))).toBe(23 * 60 + 59)
  })

  it('follows the clock change on the hour it happens', () => {
    // Sunday 8 March 2026: 1:59 AM standard time is followed by 3:00 AM daylight time.
    expect(ctParts(Date.UTC(2026, 2, 8, 7, 59)).minutes).toBe(1 * 60 + 59)
    expect(ctParts(Date.UTC(2026, 2, 8, 8, 0)).minutes).toBe(3 * 60)
    // Sunday 1 November 2026: 1:59 AM daylight time is followed by 1:00 AM standard time.
    expect(ctParts(Date.UTC(2026, 10, 1, 6, 59)).minutes).toBe(1 * 60 + 59)
    expect(ctParts(Date.UTC(2026, 10, 1, 7, 0)).minutes).toBe(1 * 60)
  })

  it('starts the trading day at 5:00 PM', () => {
    expect(tradeDay(ct(8, 16, 59))).toBe('2026-12-08')
    expect(tradeDay(ct(8, 17, 0))).toBe('2026-12-09')
    expect(tradeDay(ct(9, 9, 42))).toBe('2026-12-09')
    // Sunday evening belongs to Monday; Friday afternoon to Friday.
    expect(tradeDay(ct(6, 17, 30))).toBe('2026-12-07')
    expect(tradeDay(ct(11, 15, 0))).toBe('2026-12-11')
  })

  it('names a moment from a day and a clock time, and back', () => {
    expect(ctMoment('2026-12-09', 9 * 60 + 42)).toBe(NOW)
    expect(ctMoment('2026-07-01', 8 * 60 + 30)).toBe(Date.UTC(2026, 6, 1, 13, 30))
    expect(Number.isNaN(ctMoment('soon', 0))).toBe(true)
  })

  it('writes times and spans the way he reads them', () => {
    expect(clockLabel(0)).toBe('12:00 AM')
    expect(clockLabel(7 * 60 + 5)).toBe('7:05 AM')
    expect(clockLabel(12 * 60)).toBe('12:00 PM')
    expect(clockLabel(15 * 60 + 45)).toBe('3:45 PM')
    expect(ctClockLabel(NOW)).toBe('9:42 AM')
    expect(dayLabel('2026-12-09')).toBe('Wed, Dec 9')
    expect(spanLabel(45_000)).toBe('45s')
    expect(spanLabel(12 * 60_000)).toBe('12 min')
    expect(spanLabel(3 * 3_600_000 + 18 * 60_000)).toBe('3h 18m')
    expect(spanLabel(2 * 3_600_000 + 5 * 60_000)).toBe('2h 05m')
    expect(spanLabel(5 * 86_400_000)).toBe('5 days')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysBetween('2026-12-09', '2026-12-14')).toBe(5)
  })
})

describe('session levels', () => {
  it('a window can run through midnight', () => {
    expect(inWindow(60, 60, 240)).toBe(true)
    expect(inWindow(240, 60, 240)).toBe(false)
    expect(inWindow(23 * 60, 22 * 60, 2 * 60)).toBe(true)
    expect(inWindow(60, 22 * 60, 2 * 60)).toBe(true)
    expect(inWindow(3 * 60, 22 * 60, 2 * 60)).toBe(false)
  })

  it('finds each level at the price and the minute it was made', () => {
    const set = sessionLevels(MES_BARS)!
    expect(set.tradeDay).toBe('2026-12-09')
    expect(set.last).toBe(7009)
    expect(ctClockLabel(set.lastAt)).toBe('9:41 AM')
    // Each level is the extreme of the bars in its window, made by the first bar that holds it.
    // The prices are the ones the bars were drawn through; the minute is the turning point, or the
    // one before it where the nearest tick is reached a minute early.
    const check = (key: LevelKey, from: number, to: number, high: boolean, price: number, turn: number): void => {
      const bars = MES_BARS.filter((bar) => bar.t >= from && bar.t < to)
      const extreme = high ? Math.max(...bars.map((bar) => bar.h)) : Math.min(...bars.map((bar) => bar.l))
      const first = bars.find((bar) => (high ? bar.h : bar.l) === extreme)!
      expect([key, level(set, key).price, level(set, key).madeAt]).toEqual([key, extreme, first.t])
      expect(extreme).toBe(price)
      expect(turn - first.t).toBeGreaterThan(0)
      expect(turn - first.t).toBeLessThanOrEqual(120_000)
    }
    check('pdh', ct(8, 8, 30), ct(8, 16, 0), true, 7012.5, ct(8, 10, 15))
    check('pdl', ct(8, 8, 30), ct(8, 16, 0), false, 6978.25, ct(8, 13, 0))
    check('asiaHigh', ct(8, 19, 0), ct(8, 23, 0), true, 7008.75, ct(8, 20, 30))
    check('asiaLow', ct(8, 19, 0), ct(8, 23, 0), false, 6997.5, ct(8, 22, 15))
    check('londonLow', ct(9, 1, 0), ct(9, 4, 0), false, 6994.25, ct(9, 2, 10))
    check('londonHigh', ct(9, 1, 0), ct(9, 4, 0), true, 7010.5, ct(9, 3, 20))
    expect(ctClockLabel(level(set, 'pdh').madeAt)).toBe('10:14 AM')
    expect(set.levels.every((item) => item.state === 'set')).toBe(true)
    expect(set.spans.map((span) => [span.key, ctClockLabel(span.from), ctClockLabel(span.to)])).toEqual([
      ['previousDay', '8:30 AM', '3:59 PM'],
      ['asia', '7:00 PM', '10:59 PM'],
      ['london', '1:00 AM', '3:59 AM']
    ])
  })

  it('says which levels price has traded through, and when', () => {
    const set = sessionLevels(MES_BARS)!
    const taken = (key: LevelKey): string | null => {
      const at = level(set, key).takenAt
      return at === null ? null : ctClockLabel(at)
    }
    // London fell through the Asia low, then rose through the Asia high.
    expect(taken('asiaLow')).toBe('1:41 AM')
    expect(taken('asiaHigh')).toBe('3:12 AM')
    // The morning push went through the London high and yesterday's high.
    expect(taken('londonHigh')).toBe('8:41 AM')
    expect(taken('pdh')).toBe('8:45 AM')
    expect(taken('pdl')).toBeNull()
    expect(taken('londonLow')).toBeNull()
  })

  it('a touch of the same price is not a take', () => {
    const flat = barsThrough([
      [ct(7, 17, 0), 100],
      [ct(8, 8, 30), 100],
      [ct(8, 12, 0), 110],
      [ct(8, 16, 0), 105],
      [ct(8, 17, 0), 105],
      [ct(9, 9, 0), 110],
      [ct(9, 9, 30), 108]
    ])
    expect(level(sessionLevels(flat), 'pdh')).toMatchObject({ price: 110, takenAt: null })
  })

  it('a session still running is forming, and nothing is taken from it yet', () => {
    const early = sessionLevels(until(MES_BARS, ct(9, 2, 0)))!
    expect(level(early, 'londonHigh').state).toBe('forming')
    expect(level(early, 'londonLow')).toMatchObject({ state: 'forming', takenAt: null })
    expect(level(early, 'asiaHigh').state).toBe('set')
    const evening = sessionLevels(until(MES_BARS, ct(8, 20, 0)))!
    expect(level(evening, 'asiaHigh').state).toBe('forming')
    expect(evening.levels.some((item) => item.key === 'londonHigh')).toBe(false)
  })

  it('at 5:00 PM the day that ended becomes the previous day and Asia and London start again', () => {
    const before = sessionLevels(until(MES_BARS, ct(8, 16, 0)))!
    expect(before.tradeDay).toBe('2026-12-08')
    // Monday evening has no day session before it in the data: there is no previous day yet.
    expect(before.levels.some((item) => item.key === 'pdh')).toBe(false)
    const after = sessionLevels(until(MES_BARS, ct(8, 17, 30)))!
    expect(after.tradeDay).toBe('2026-12-09')
    expect(level(after, 'pdh').price).toBe(7012.5)
    expect(after.levels.map((item) => item.key)).toEqual(['pdh', 'pdl'])
  })

  it('never looks ahead: a level only ever holds what had traded by then', () => {
    const full = sessionLevels(MES_BARS)!
    for (const hour of [18, 21, 23]) {
      const cut = sessionLevels(until(MES_BARS, ct(8, hour, 0)))!
      expect(level(cut, 'pdh').price).toBe(level(full, 'pdh').price)
      expect(level(cut, 'pdh').takenAt).toBeNull()
    }
    // At 1:30 AM the London low is the lowest price so far in the window, not the low still to come.
    const part = until(MES_BARS, ct(9, 1, 30))
    const lowSoFar = Math.min(...part.filter((bar) => bar.t >= ct(9, 1, 0)).map((bar) => bar.l))
    expect(level(sessionLevels(part), 'londonLow').price).toBe(lowSoFar)
    expect(lowSoFar).toBeGreaterThan(6994.25)
  })

  it('a day with no day session (a holiday) leaves the older previous day', () => {
    const holiday = [
      ...barsThrough([
        [ct(7, 17, 0), 500],
        [ct(8, 8, 30), 500],
        [ct(8, 12, 0), 520],
        [ct(8, 16, 0), 510],
        // Wednesday trades overnight only and stops at 8:00 AM.
        [ct(8, 17, 0), 510],
        [ct(9, 8, 0), 515]
      ]),
      // Thursday.
      ...barsThrough([
        [ct(9, 17, 0), 515],
        [ct(10, 9, 0), 512]
      ])
    ]
    const set = sessionLevels(holiday)!
    expect(set.tradeDay).toBe('2026-12-10')
    expect(level(set, 'pdh').price).toBe(520)
    expect(level(set, 'pdl').price).toBe(500)
    // Wednesday itself, the short day, still showed Tuesday's.
    expect(level(sessionLevels(until(holiday, ct(9, 9, 0))), 'pdh').price).toBe(520)
  })

  it('can measure the previous day over the whole trading day', () => {
    const whole = sessionLevels(MES_BARS, { ...DEFAULT_RULES, fullDay: true })!
    // Tuesday's overnight low (6,984 at 2:30 AM) is above its day-session low, so the low is the same; the high too.
    expect(level(whole, 'pdl').price).toBe(6978.25)
    expect(whole.spans[0]).toMatchObject({ key: 'previousDay', label: 'Previous day' })
    expect(ctClockLabel(whole.spans[0]!.from)).toBe('5:00 PM')
  })

  it('reads another contract from its own bars', () => {
    const set = sessionLevels(MNQ_BARS)!
    expect(level(set, 'pdh').price).toBe(25_210)
    expect(level(set, 'pdl').price).toBe(25_080)
    expect(set.last).toBe(25_262.5)
    expect(level(set, 'pdh').takenAt).not.toBeNull()
  })

  it('no bars, no levels; bars given twice change nothing', () => {
    expect(sessionLevels([])).toBeNull()
    const doubled = MES_BARS.flatMap((bar) => [bar, bar])
    expect(sessionLevels(doubled)!.levels).toEqual(sessionLevels(MES_BARS)!.levels)
  })

  it('widens one-minute bars into five-minute ones on the clock', () => {
    const five = widen(MES_BARS, 5)
    expect(five.every((bar) => bar.t % 300_000 === 0)).toBe(true)
    const first = MES_BARS.slice(0, 5)
    expect(five[0]).toEqual({ t: first[0]!.t, o: first[0]!.o, h: Math.max(...first.map((bar) => bar.h)), l: Math.min(...first.map((bar) => bar.l)), c: first[4]!.c })
    expect(Math.max(...five.map((bar) => bar.h))).toBe(Math.max(...MES_BARS.map((bar) => bar.h)))
  })
})
