/** One setup or two (src/shared/reading/sameSetup.ts), for a day's words and for one the day has already. */
import { describe, expect, it } from 'vitest'
import { namesOf, sameSetup, whichSetup, type SetupTold } from '@shared/reading/sameSetup'

const one = (over: Partial<Omit<SetupTold, 'names'>> & { keys?: string[] } = {}): SetupTold => {
  const { keys = [], ...rest } = over
  return { side: 'long', price: null, minute: null, told: 'plain', ...rest, names: namesOf(keys) }
}

describe('one setup or two', () => {
  it('two sides are two; a side one of them does not say is no other', () => {
    expect(sameSetup(one(), one({ side: 'short', told: 'known' }))).toBe(false)
    expect(sameSetup(one({ minute: 550 }), one({ side: null, told: 'known' }))).toBe(true)
  })
  it('times more than a quarter of an hour apart are two', () => {
    expect(sameSetup(one({ minute: 550 }), one({ minute: 560, told: 'new' }))).toBe(true)
    expect(sameSetup(one({ minute: 550 }), one({ minute: 580, told: 'plain' }))).toBe(false)
  })
  it('prices apart are two, and the same level is one', () => {
    expect(sameSetup(one({ price: 731_800 }), one({ price: 733_400 }))).toBe(false)
    expect(sameSetup(one({ price: 731_800 }), one({ price: 731_850, told: 'new' }))).toBe(true)
  })
  it('each told as new and naming another level are two; not sure is one', () => {
    const london = ['sweep', 'sweep:level:london-low', 'level:london-low']
    const asia = ['sweep', 'sweep:level:asia-low', 'level:asia-low']
    expect(sameSetup(one({ keys: london, told: 'new' }), one({ keys: asia, told: 'new' }))).toBe(false)
    expect(sameSetup(one({ keys: london, told: 'new' }), one({ told: 'new' }))).toBe(true)
  })
  it('"another" is one of its own', () => {
    expect(sameSetup(one({ told: 'new' }), one({ told: 'another' }))).toBe(false)
  })
  it('hours between two each told as new part them, and nothing else does it', () => {
    expect(sameSetup(one({ told: 'new', written: 520 }), one({ told: 'new', written: 715 }))).toBe(false)
    expect(sameSetup(one({ told: 'new', written: 520 }), one({ told: 'known', written: 715 }))).toBe(true)
    expect(sameSetup(one({ told: 'new', written: 520 }), one({ told: 'new', written: 540 }))).toBe(true)
  })
  it('of several it is the one that fits', () => {
    const day = [one({ minute: 521 }), one({ minute: 610 }), one({ side: 'short', minute: 640 })]
    expect(whichSetup(day, one({ minute: 612, told: 'known' }))).toBe(1)
    expect(whichSetup(day, one({ side: 'short', told: 'known' }))).toBe(2)
    expect(whichSetup(day, one({ minute: 700, told: 'new' }))).toBe(-1)
  })
})
