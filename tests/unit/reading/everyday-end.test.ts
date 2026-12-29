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
    ['up 10 points then be', 'breakeven'],
    // What was made on it, and then being done.
    ['took the long at 9:05, made 15 points, then stopped', 'win'],
    ['took the long at 9:05, banked 12 and stopped', 'win'],
    ['took the long at 9:05, lost 8 points, then stopped', 'loss'],
    ['took the long at 9:05, made 5 on the first one, got stopped', 'loss'],
    // Where it was at the way out.
    ['took the long at 9:05, closed it early at +5', 'win'],
    ['took the long at 9:05, out at -8', 'loss'],
    ['took the short at 9:05, covered it up 6', 'win'],
    ['took the short at 9:05, covered down 6', 'loss'],
    // How it stood on the way is not how it ended.
    ['took the long at 9:05, was red then green', 'win'],
    ['took the long at 9:05, was green but lost 6', 'loss']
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
    'took the long at 9:05, got flat',
    'took the long at 9:05, closed it early at 9:20',
    'took the long at 9:05, went up 6 at first'
  ])('nothing in “%s”', (text) => expect(everydayEnd(text)).toBeNull())

  it('of two that do not go together, which one it came to is not told', () => {
    expect(everydayEnd('took the long at 9:05, +10, then stopped')).toBe('unclear')
  })
})
