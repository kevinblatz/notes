/** The candle timer announces the closes of candles that traded, and no others. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ctParts } from '../../src/shared/bias/clock'
import { CandleClock } from '../../src/main/candleClock'
import type { CandleMinutes } from '../../src/shared/candles'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const DAY = 86_400_000
/** Every close announced from midnight UTC of a day, as Chicago "weekday HH:MM". */
function announced(from: string, days: number, minutes: CandleMinutes): string[] {
  vi.setSystemTime(new Date(`${from}T05:00:00Z`))
  const heard: string[] = []
  const clock = new CandleClock(() => Date.now(), (at) => {
    const { weekday, minutes: m } = ctParts(at)
    heard.push(`${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
  })
  clock.update(true, minutes)
  vi.advanceTimersByTime(days * DAY)
  clock.dispose()
  return heard
}

describe('the candle timer', () => {
  it('is silent at the weekend and from 4 to 5 PM Chicago', () => {
    const week = announced('2026-10-18', 7, 5)
    // 23 hours of 12 candles on five days, and nothing else.
    expect(week).toHaveLength(5 * 23 * 12)
    expect(week[0]).toBe('Sun 17:05')
    expect(week.at(-1)).toBe('Fri 16:00')
    for (const heard of week) expect(heard).not.toMatch(/^Sat|16:[0-5][1-9]|16:[1-5]0|17:00/)
    expect(week).toEqual(expect.arrayContaining(['Mon 16:00', 'Mon 17:05', 'Tue 00:00', 'Wed 08:30']))
  })

  it('knows the holidays: Thanksgiving week stops early on Thursday and Friday, Christmas Day has none', () => {
    const thanksgiving = announced('2026-11-26', 2, 15)
    expect(thanksgiving.filter((heard) => heard.startsWith('Thu') && heard < 'Thu 16:00').at(-1)).toBe('Thu 12:00')
    expect(thanksgiving.at(-1)).toBe('Fri 12:15')
    expect(announced('2026-12-25', 1, 5).filter((heard) => heard.startsWith('Fri') && heard > 'Fri 00:00')).toEqual([])
  })

  it('announces each close once, and none it slept through', () => {
    vi.setSystemTime(new Date('2026-10-20T14:58:30Z'))
    const heard: number[] = []
    const clock = new CandleClock(() => Date.now(), (at) => heard.push(at))
    clock.update(true, 1)
    vi.advanceTimersByTime(150_000)
    expect(heard).toEqual([Date.parse('2026-10-20T14:59:00Z'), Date.parse('2026-10-20T15:00:00Z'), Date.parse('2026-10-20T15:01:00Z')])
    // The computer slept for an hour: the timer comes late, and that close is old.
    vi.setSystemTime(new Date('2026-10-20T16:01:30Z'))
    vi.advanceTimersByTime(30_000)
    expect(heard).toHaveLength(3)
    clock.dispose()
  })
})
