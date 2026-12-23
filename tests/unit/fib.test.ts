/**
 * The fib level he names, however he writes it (S/reading/fib.ts): ".79", "the 79 fib", "point seven
 * nine on the 5". A bare number is a level only where nothing else can stand: never a price, points,
 * money, contracts or a win rate.
 */
import { describe, expect, it } from 'vitest'
import { fibOf, readFibs } from '@shared/reading/fib'

const said = (text: string): string => readFibs(text).map((hit) => hit.level + (hit.tf ? `@${hit.tf}` : '')).join(' ')

describe('a fib level in his words', () => {
  it.each([
    ['bought the .79', '0.79'],
    ['0.79 tapped', '0.79'],
    ['the 79% held', '0.79'],
    ['.786 long', '0.79'],
    ['78.6 retrace', '0.79'],
    ['0.79fib', '0.79'],
    ['point seven nine', '0.79'],
    ['the point 79', '0.79'],
    ['count the .79s i let go', '0.79'],
    ['the 79 fib', '0.79'],
    ['right at the 79 of that leg', '0.79'],
    ['longed at the 79', '0.79'],
    ['the 79 held twice', '0.79'],
    ['closed over the 79, and then what', '0.79'],
    ['the seventy nine fib', '0.79'],
    ['.705 entries', '0.705'],
    ['the 705, am i any good there', '0.705'],
    ['.62 tap', '0.62'],
    ['bounced off the 62', '0.62']
  ])('%s', (text, level) => expect(said(text)).toBe(level))

  it.each([
    ['.79 on a 5m', '0.79@5m'],
    ['0.79 on the 5', '0.79@5m'],
    ['a 79 fib from the 5 min chart', '0.79@5m'],
    ['5m .79 and a shift', '0.79@5m'],
    ['.79 of the 15m leg', '0.79@15m'],
    ['one min point seven nine', '0.79@1m'],
    ['0.79 on a 1 min. nope', '0.79@1m'],
    ['.79 on a 5m, 1m shift', '0.79@5m'],
    ['the 4h closed over the .79', '0.79@4h'],
    ['when did the 4 hour close back over the 79', '0.79@4h'],
    ['tapped the .79 at 9:42', '0.79'],
    ['the .79 then a 1m shift', '0.79']
  ])('the chart it is on: %s', (text, level) => expect(said(text)).toBe(level))

  it.each([
    'out at 7216.79',
    'up 79 on the day',
    'made 79 today',
    'the 79 pts i left',
    '+79',
    'won 79% this month',
    '79% win rate',
    '62% of my longs',
    '79 contracts',
    '$.79',
    'the 7:05 long',
    'took the 705 short',
    'the 62 trades i took',
    'at 705 i was up'
  ])('not a level: %s', (text) => expect(said(text)).toBe(''))

  it('the one level a trade is about, and none for two', () => {
    expect(fibOf('5m .79 and a 1m shift')?.level).toBe('0.79')
    expect(fibOf('.62 then the .79')).toBeNull()
    expect(fibOf('no level here')).toBeNull()
  })

  it('a level he says was not there is not his', () => {
    expect(said('never got to the .79')).toBe('')
    expect(said('no .79 on this one')).toBe('')
    expect(said('almost tagged the .79')).toBe('')
    expect(said('didnt hold the .79')).toBe('0.79')
  })
})
