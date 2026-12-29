/**
 * "No trades" on a square of the Calendar: said only when he said it of the whole day
 * (shared/trades/noTrades.ts). A rule, a part of a day or a trade that went badly is not that.
 */
import { describe, expect, it } from 'vitest'
import { saysNoTrades } from '@shared/trades/noTrades'

describe('he says he took no trade that day', () => {
  it.each([
    'no trades today',
    'No trades.',
    'no trades',
    'chop all morning, no trades',
    'took no trades today bc of fomc',
    '0 trades',
    'zero trades today lol',
    'no trade day',
    'no trades for me today',
    'didnt trade today',
    "I didn't trade.",
    'so i did not trade today',
    'didn’t take any trades',
    'didnt take a trade today',
    'took nothing today',
    'price ran without me - took nothing',
    'sat out today',
    'sat out the whole session',
    'sat this one out',
    'stayed out all day',
    'not trading today, cpi',
    'no trading today',
    'Asia range was tight\nno trades\nback tomorrow',
    'ok so no trades today and thats fine'
  ])('%s', (text) => expect(saysNoTrades(text)).toBe(true))

  it.each([
    'no trades before 8:30',
    'rule: no trades after 11',
    'no trades on fomc days',
    'no trades yet',
    'no trades so far',
    'no trades just yet',
    'no trade unless it sweeps first',
    'didnt trade well',
    "didn't trade my plan",
    'didnt take the long at 7304',
    'took nothing off at the first target',
    'took none of the runners off',
    'sat out the first hour then took a long',
    'stayed out of the chop until 9',
    'i should have taken no trades today',
    'my friend took no trades',
    'only took 1 trade',
    'took 10 trades',
    '10 trades',
    'he didnt trade',
    'long 7304 out 7310',
    ''
  ])('not: %s', (text) => expect(saysNoTrades(text)).toBe(false))
})
