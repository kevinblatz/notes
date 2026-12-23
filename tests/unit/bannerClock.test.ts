import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BANNER_RECHECK_MS, BannerClock } from '../../src/main/bannerClock'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
/** 8:30:00 AM Chicago on Thursday December 10, 2026 (winter: six hours behind UTC). */
const AT_830 = Date.UTC(2026, 11, 10, 14, 30, 0, 0)

interface Rig {
  clock: BannerClock
  /** Every banner asked for: the day, and the moment by the clock handed to the timer. */
  shown: Array<{ day: string; at: number }>
  hides: number
  enabled: boolean
  closedDay: string | null
  /** What the clock handed to the timer reads, against the timers' own. */
  lag: number
}

function rig(startAt: number, overrides: Partial<Pick<Rig, 'enabled' | 'closedDay' | 'lag'>> = {}): Rig {
  vi.setSystemTime(startAt)
  const state: Rig = { clock: null as unknown as BannerClock, shown: [], hides: 0, enabled: true, closedDay: null, lag: 0, ...overrides }
  const now = (): number => Date.now() - state.lag
  state.clock = new BannerClock({
    now,
    enabled: () => state.enabled,
    closedDay: () => state.closedDay,
    show: (day) => void state.shown.push({ day, at: now() }),
    hide: () => void state.hides++
  })
  return state
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the daily banner’s timer', () => {
  it('does nothing until it is started', () => {
    const r = rig(AT_830 + HOUR)
    r.clock.check()
    vi.advanceTimersByTime(10 * MINUTE)
    expect(r.shown).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    expect(r.clock.state()).toEqual({ started: false, nextCheckAt: null, checks: 0 })
  })

  it('asks for the banner at 8:30:00 exactly, having looked once a minute until then', () => {
    const r = rig(AT_830 - 10 * MINUTE + 7300)
    r.clock.start()
    expect(r.shown).toEqual([])
    vi.advanceTimersByTime(10 * MINUTE - 7300 - 1)
    expect(r.shown).toEqual([])
    // Nine looks a minute apart, then the last stretch is waited out to the millisecond.
    expect(r.clock.state().checks).toBe(10)
    expect(r.clock.state().nextCheckAt).toBe(AT_830)
    vi.advanceTimersByTime(1)
    expect(r.shown).toEqual([{ day: '2026-12-10', at: AT_830 }])
  })

  it('asks at once when the app starts after 8:30 with the day’s banner not yet closed', () => {
    const r = rig(AT_830 + 3 * HOUR + 12 * MINUTE)
    r.clock.start()
    expect(r.shown).toEqual([{ day: '2026-12-10', at: AT_830 + 3 * HOUR + 12 * MINUTE }])
  })

  it('keeps asking at every look while the banner is due, and stops once its X has been clicked', () => {
    const r = rig(AT_830 + 5 * SECOND)
    r.clock.start()
    vi.advanceTimersByTime(3 * MINUTE)
    expect(r.shown.map((entry) => entry.day)).toEqual(['2026-12-10', '2026-12-10', '2026-12-10', '2026-12-10'])
    // The X: the day is written down, and the window's owner asks for a look.
    r.closedDay = '2026-12-10'
    r.clock.check()
    vi.advanceTimersByTime(8 * HOUR)
    expect(r.shown).toHaveLength(4)
    expect(r.hides).toBe(0)
  })

  it('comes back at 8:30:00 the next morning, and the morning after', () => {
    const r = rig(AT_830 + 20 * SECOND, { closedDay: '2026-12-10' })
    r.clock.start()
    vi.advanceTimersByTime(24 * HOUR - 20 * SECOND - 1)
    expect(r.shown).toEqual([])
    vi.advanceTimersByTime(1)
    expect(r.shown).toEqual([{ day: '2026-12-11', at: AT_830 + 24 * HOUR }])
    r.closedDay = '2026-12-11'
    r.clock.check()
    vi.advanceTimersByTime(24 * HOUR)
    expect(r.shown.at(-1)).toEqual({ day: '2026-12-12', at: AT_830 + 48 * HOUR })
    expect(r.shown).toHaveLength(2)
  })

  it('moves an unclosed banner on to the new day at 8:30', () => {
    const r = rig(AT_830 + 30 * SECOND)
    r.clock.start()
    vi.advanceTimersByTime(24 * HOUR)
    const days = [...new Set(r.shown.map((entry) => entry.day))]
    expect(days).toEqual(['2026-12-10', '2026-12-11'])
    // Not asked for between midnight and 8:30, when nothing is due; the window stays as it is.
    const first11 = r.shown.find((entry) => entry.day === '2026-12-11')!
    expect(first11.at).toBe(AT_830 + 24 * HOUR)
    expect(r.hides).toBe(0)
  })

  it('is off when the switch is off: the banner is taken away and no timer runs', () => {
    const r = rig(AT_830 + MINUTE, { enabled: false })
    r.clock.start()
    expect(r.hides).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(3 * HOUR)
    expect(r.shown).toEqual([])
    expect(r.clock.state().checks).toBe(1)
    // Switched on: the owner asks for a look, and the banner still due today comes up.
    r.enabled = true
    r.clock.check()
    expect(r.shown).toEqual([{ day: '2026-12-10', at: AT_830 + MINUTE + 3 * HOUR }])
    // Switched off while it is up.
    r.enabled = false
    r.clock.check()
    expect(r.hides).toBe(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('waits out the rest when its timer wakes early', () => {
    // The clock the app goes by reads 2 ms behind the timers' own.
    const r = rig(AT_830 - 30 * SECOND + 2, { lag: 2 })
    r.clock.start()
    vi.advanceTimersByTime(30 * SECOND - 1)
    expect(r.shown).toEqual([])
    vi.advanceTimersByTime(1)
    expect(r.shown).toEqual([{ day: '2026-12-10', at: AT_830 }])
  })

  it('notices within a minute a clock that was changed without a word', () => {
    const r = rig(AT_830 - 5 * HOUR)
    r.clock.start()
    vi.advanceTimersByTime(10 * SECOND)
    // The computer slept, or the clock was set: it now reads 9:15 AM.
    vi.setSystemTime(AT_830 + 45 * MINUTE)
    expect(r.shown).toEqual([])
    vi.advanceTimersByTime(BANNER_RECHECK_MS)
    expect(r.shown.map((entry) => entry.day)).toEqual(['2026-12-10'])
  })

  it('looks once a minute, not in a tight loop, when the clock is not a time at all', () => {
    const r = rig(AT_830)
    r.lag = Number.NaN
    r.clock.start()
    vi.advanceTimersByTime(5 * BANNER_RECHECK_MS)
    expect(r.clock.state().checks).toBe(6)
    expect(r.shown).toEqual([])
  })

  it('never has more than one timer, however often it is asked to look', () => {
    const r = rig(AT_830 - HOUR)
    r.clock.start()
    for (let i = 0; i < 50; i++) r.clock.check()
    expect(vi.getTimerCount()).toBe(1)
    expect(r.clock.state().checks).toBe(51)
  })

  it('stops for good when disposed', () => {
    const r = rig(AT_830 - MINUTE)
    r.clock.start()
    r.clock.dispose()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(2 * HOUR)
    r.clock.check()
    expect(r.shown).toEqual([])
    expect(r.clock.state().started).toBe(false)
  })
})
