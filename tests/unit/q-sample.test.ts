import { describe, expect, it } from 'vitest'
import { MIN_SAMPLE, countOf, enough, notYet, percent, rate, share, wilson } from '../../src/renderer/src/q/sample'
import { minimum } from '../../src/renderer/src/q/insights/model'

describe('one sample rule for every rate q shows', () => {
  it('uses a single minimum of 30 everywhere', () => {
    expect(MIN_SAMPLE).toBe(30)
    expect(minimum).toBe(MIN_SAMPLE)
    expect(enough(29)).toBe(false)
    expect(enough(30)).toBe(true)
    expect(enough(NaN)).toBe(false)
  })
  it('always gives counts with their n and withholds the rate below the minimum', () => {
    expect(countOf(7, 12)).toBe('7 of 12')
    expect(notYet(12)).toBe('not enough yet: 12 of 30')
    expect(rate(7, 12)).toBe('not enough yet: 12 of 30')
    expect(share(7, 12)).toBe('7 of 12 (not enough yet: 12 of 30)')
    expect(rate(29, 29)).toBe('not enough yet: 29 of 30')
    expect(percent(29, 29)).toBeNull()
    expect(rate(0, 0)).toBe('no results yet')
    expect(share(0, 0)).toBe('0 of 0')
  })
  it('shows a rate from 30 with its 95% range, rounded outward', () => {
    expect(share(18, 32)).toBe('18 of 32 (56%, range 39–72%)')
    expect(rate(12, 30)).toBe('40%, range 24–58%')
    expect(percent(30, 30)).toBe(100)
    expect(wilson(30, 30)).toEqual([88, 100])
    expect(wilson(0, 30)).toEqual([0, 12])
    expect(wilson(5, 0)).toEqual([0, 100])
    for (let n = 30; n <= 200; n += 17)
      for (let k = 0; k <= n; k += 7) {
        const [low, high] = wilson(k, n)
        expect(low).toBeLessThanOrEqual(percent(k, n)!)
        expect(high).toBeGreaterThanOrEqual(percent(k, n)!)
        expect(low).toBeGreaterThanOrEqual(0)
        expect(high).toBeLessThanOrEqual(100)
      }
  })
})
