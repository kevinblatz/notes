import { describe, expect, it } from 'vitest'
import { reading } from './harness'

/**
 * A time written bare between the side and the price ("long mes 835 at 6902"), as he writes his
 * trades at the end of the day. Without it the entry has no time and no price, and the import of the
 * day's file leaves his words beside the trade they are about.
 */
const inOf = (text: string): string[] => reading(text).filter((line) => / entry(Time|Price):/.test(line)).map((line) => line.replace(/ «.*$/, ''))

describe('a time beside the side he took', () => {
  const both = (time: string, price: number): string[] => [`high entryTime:${time}`, `high entryPrice:${price}`].sort()
  it.each([
    ['long mes 835 at 6902 off the lows, hit tp at 6912. 5 cons', '08:35', 690200],
    ['short 855 from 6904 stopped out at 6907, chased it', '08:55', 690400],
    ['long mes 920 6911 out 6913.5, 6 cons', '09:20', 691100],
    ['longed mnq 940 @ 25310 out 25350', '09:40', 2531000],
    ['took a long mes 835 at 6902', '08:35', 690200],
    ['835 long mes 6902 stop 6898', '08:35', 690200],
    ['8:35 long 6902 out 6912', '08:35', 690200],
    ['long mes 8:35 at 6902 out 6912', '08:35', 690200],
    ['long mes 835 at 6902 out 850 at 6912', '08:35', 690200]
  ])('%s', (text, time, price) => {
    expect(inOf(text).sort()).toEqual(both(time, price))
  })

  it.each([
    'took profit on my long 920 at 6911',
    'out of the long 920 at 6911',
    'added to my long 920 at 6911',
    'closed short 955 at 6911',
    'stopped on the short 855 at 6907',
    'not long mes 835 at 6902',
    'was gonna long mes 835 at 6902 but froze',
    'plan: long 835 at 6902',
    'long 1000 shares at 6902'
  ])('nothing of an entry is taken from "%s"', (text) => {
    expect(inOf(text)).toEqual([])
  })

  it('a time that stands with something he only watched is not his entry’s', () => {
    expect(inOf('845 watching 6902, 850 long 6904')).toContain('high entryPrice:690400')
    expect(inOf('845 watching 6902, 850 long 6904')).not.toContain('high entryTime:08:45')
  })
})
