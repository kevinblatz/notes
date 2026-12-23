/**
 * Q asked the way he talks (src/renderer/src/q/ask): what went wrong in 150 short lines typed one after
 * another. The setup or the weekday that lost the most is never left out; a question that names its own trades
 * goes by nothing before it; a rule he says is no question. Every trade here is made up.
 */
import { describe, expect, it } from 'vitest'
import type { Entry } from '../../src/shared/trades/types'
import { asks, at, reads, slotsOf } from './ask-made'
import { on, took } from './findings-made'

const NOW = at('2026-12-18', '15:00')
const world = { now: NOW }
const text = async (question: string, entries: readonly Entry[], before?: string): Promise<string> => (await asks(question, entries, world, before)).text.replace(/\u2060/g, '')
const WEEKS = ['2026-11-30', '2026-12-07', '2026-12-14']
const day = (monday: string, n: number): string => new Date(Date.parse(`${monday}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** Three weeks: breakers lose the most, one trade a week has nothing written on it, and Mondays are the worst day. */
const made = WEEKS.flatMap((monday, w) =>
  [0, 1, 2, 3, 4].flatMap((n) => [
    took(`a${w}${n}`, day(monday, n), 550, [on('one', n === 0 ? -9000 : n === 1 ? 4000 : -1000)], { confluences: [{ id: 'breaker', tf: null }] }),
    ...(n === 0 ? [] : [took(`b${w}${n}`, day(monday, n), 600, [on('one', n === 3 ? 3000 : -2000)], n === 4 ? { direction: 'short' } : { setup: 'ote' })])
  ])
)

describe('his worst setup and his worst day of the week', () => {
  it('the trades with nothing written stand first only when no setup lost more', async () => {
    for (const question of ['whats my worst setup', 'which setup loses me the most money']) {
      const answer = await text(question, made)
      expect(answer, question).toContain('Breaker')
      expect(answer, question).not.toMatch(/^The \d+ with no setup written/)
    }
    const bare = made.map((one) => (one.id.startsWith('b') ? one : { ...one, data: { ...one.data, confluences: [] } }))
    expect(await text('whats my worst setup', bare)).toMatch(/^The \d+ with no setup written/)
  })
  it('all five weekdays are there, the one that lost the most among them', async () => {
    const answer = await text('whats my worst day of the week', made)
    if (!/^Mondays/.test(answer)) for (const name of ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays']) expect(answer).toContain(name)
  })
  it('one set of trades with two names stands there once', async () => {
    const answer = await text('whats my best setup', made)
    expect(answer).toContain('OTE')
    expect(answer).not.toContain('0.79:')
  })
})

describe('a question that names its own trades', () => {
  it('"show me my trades from friday" is no more about how long he held the winners', async () => {
    const answer = await asks('show me my trades from last friday', made, world, 'how long do i hold winners')
    expect(slotsOf(answer.ask)).toBe('record · Fri Dec 11 · each one')
    expect(answer.text).toMatch(/^2 trades/)
  })
  it('"show me my losers this month" lists them, whatever was asked before', async () => {
    for (const before of ['what days should i not trade', 'how long do i hold winners', 'whats my best setup']) expect(slotsOf(reads('show me my losers this month', world, before)), before).toBe('record · this month · loss · each one')
    expect(slotsOf(reads('show me my losers', world, 'whats my worst day of the week'))).toBe('record · loss · each one')
  })
  it('"why did that work" is about the trade before it, never about all of them', async () => {
    const answer = await asks('why did that work', made, world, 'what was my last trade')
    expect(slotsOf(answer.ask)).toContain('why · it')
    expect(answer.text).toContain('10:00')
  })
  it('"is friday bad for me", asked on a Friday, is about his Fridays', () => {
    expect(slotsOf(reads('is friday bad for me', world))).toBe('compare · Fridays')
    expect(slotsOf(reads('how was friday', world))).toBe('recap · today')
  })
  it('"what was my last trade" is that one trade, told as one', async () => {
    expect(await text('what was my last trade', made)).toMatch(/10:00 short: .*lost \$20/)
  })
  it('"which one was better" after one month names no month as the better one', async () => {
    expect(await text('which one was better', made, 'how was december')).toBe('I don’t know which one you mean. Name it and I’ll look.')
    expect(await text('which one was better', made, 'longs vs shorts')).toContain('Shorts')
  })
  it('"whats my win rate" is all of his, "whats the win rate" that of what he asked before', async () => {
    const all = await text('whats my win rate', made)
    expect(all).toMatch(/^\d+ of 27 won/)
    for (const before of ['whats my best setup', 'how was last week']) expect(await text('whats my win rate', made, before), before).toBe(all)
    expect(await text('whats the win rate', made, 'how was last week')).toMatch(/^Last week: \d of 9 won/)
  })
  it('"which day was best" after one week is a day of that week', async () => {
    expect(await text('which day was best', made, 'how was last week')).toMatch(/^Last week: /)
  })
  it('"pnl by week" is never answered with the whole', async () => {
    expect(await text('pnl by week', made)).toBe('I didn’t get “by week”. Say it another way and I’ll look.')
    expect(await text('win rate by setup', made)).toBe('I didn’t get “by setup”. Say it another way and I’ll look.')
  })
  it('the chart where he said something is looked for by what he said', () => {
    for (const question of ['show me the chart where i said waiting on the shift', 'show me where i said waiting on the shift']) expect(reads(question, world).about, question).toEqual(['waiting on the shift'])
  })
})

describe('money known of some of them only', () => {
  it('is said as "on 8 of 9 trades"', async () => {
    const some = made.map((one) => (one.id === 'b24' ? { ...one, data: { ...one.data, book: 'funded' as const } } : one))
    const answer = await text('hows my week going', some)
    expect(answer).toContain('on 8 of 9 trades')
    expect(answer).not.toMatch(/on \d+ on \d+/)
  })
})

describe('a rule he says without "remember"', () => {
  it('is no question: Q says how it is kept', async () => {
    for (const words of ['dont let me trade after 2 losses', 'don’t let me trade after 11', 'max 3 trades a day', 'stop trading at 11', 'no revenge trades ever', 'only take a+ setups', 'remind me not to trade during fomc'])
      expect(await text(words, made, 'what should i work on'), words).toBe('That sounds like a rule. Type “remember” in front of it and I keep it.')
  })
  it('a question with the same words stays one', async () => {
    for (const words of ['what if i stopped trading at 11', 'how do i do after 2 losses', 'should i stop trading at 11', 'how many trades a day do i take', 'no trades yesterday?', 'max 3 trades a day?']) expect(await text(words, made), words).not.toContain('sounds like a rule')
  })
})
