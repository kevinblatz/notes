/**
 * What one clause says of how a trade ended. The same words are used for the chart, for a setup and for another trade, and there they
 * say nothing of this one. (`#t`, `#n` and `#p` stand for a time, a figure and a price, as the reader cuts them.)
 */
import { describe, expect, it } from 'vitest'
import { endedIn } from '../../../src/shared/reading/howItEnded'

const ends = (clause: string): string => endedIn(` ${clause} `) ?? 'nothing'

describe('how a clause says that a trade ended', () => {
  it.each([
    ['stopped out', 'loss'],
    ['got stopped at pdl', 'loss'],
    ['it stopped me out by a tick', 'loss'],
    ['stopped by #n ticks', 'loss'],
    ['stopped for nothing', 'loss'],
    ['lost #n', 'loss'],
    ['failed right away', 'loss'],
    ['got smoked', 'loss'],
    ['made #n points', 'win'],
    ['stopped out in profit', 'win'],
    ['stopped in the green', 'win']
  ])('%s: %s', (clause, how) => expect(ends(clause)).toBe(how))

  it.each([
    'short off the failed breakout',
    'long off the green candle close',
    'price never saw a green tick',
    'after we lost #p',
    'lost the low',
    'red to green',
    'green the whole time',
    'red at first'
  ])('%s: that is the chart, and no result', (clause) => expect(ends(clause)).toBe('nothing'))

  it.each([
    'took the #t short after a loser',
    'made back the loss',
    'didnt get stopped',
    'shouldve taken profit',
    'moved my stop to be after i made #n',
    'lost half of it',
    'paid attention',
    'lost #n won one'
  ])('%s: another one, or not so', (clause) => expect(ends(clause)).toBe('nothing'))
})
