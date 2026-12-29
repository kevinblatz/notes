import { describe, expect, it } from 'vitest'
import { everydayEnd } from '@shared/reading/everydayEnd'

describe('how a trade he took ended, said as a clause of its own', () => {
  it.each([
    ['took the long at 9:05, stopped', 'loss'],
    ['9:05 long stopped', 'loss'],
    ['short at 10:12 -8', 'loss'],
    ['9:05 long, chopped me up', 'loss'],
    ['9:05 long, got chopped up', 'loss'],
    ['9:05 long, failed', 'loss'],
    ['9:05 long, -$250', 'loss'],
    ['9:05 long, +$1200', 'win'],
    ['9:05 long, then got stopped', 'loss'],
    ['9:05 long +15', 'win'],
    ['9:05 long, +15 pts on it', 'win'],
    ['short at 10:12, 2r', 'win'],
    ['short at 10:12, held it to target', 'win'],
    ['9:05 long be', 'breakeven'],
    ['up 10 points then be', 'breakeven']
  ])('%s', (text, end) => expect(everydayEnd(text)).toBe(end))

  it.each([
    'took the long at 9:05, red candle right after',
    'took the long at 9:05, +20 was the target',
    'took the long at 9:05, stop at be',
    'took the long at 9:05, stopped at a level first',
    'took the short at 9:05 on the red folder',
    'took the short at 9:05, stopped trading after',
    'took the short at 9:05, failed to hold the low',
    'took the short at 9:05, should be fine',
    'took the long at 9:05, wanted 2r',
    'half off at 10 points, rest be',
    // A dash is no minus: from when to when, or before a price.
    'took the long 9:05 - 9:20',
    'took the long 9:05 -9:20, off the low',
    '9:05 long - 6910',
    'short 9:05 -6915.50, off the high',
    '9:05 long - 8 of them today',
    // The market's, or that he was done.
    'took the short at 9:05 up there, it failed',
    'took the short at 9:05, it chopped up',
    'took the short at 9:05, then i stopped',
    'took the long at 9:05, got flat'
  ])('nothing in “%s”', (text) => expect(everydayEnd(text)).toBeNull())

  it('of two that do not go together, which one it came to is not told', () => {
    expect(everydayEnd('took the long at 9:05, was red then green')).toBe('unclear')
  })
})
