/**
 * What Q answers (src/renderer/src/q/ask), checked against his trades counted here once more by hand: a question
 * after another one, "my last 20", two and three questions in one line, his own words for a time, a journal
 * with next to nothing in it. Every trade, price and word is made up.
 */
import { describe, expect, it } from 'vitest'
import { lessons } from '../../src/renderer/src/q/learn/catalog'
import type { Entry } from '../../src/shared/trades/types'
import { asks, at, chicago, reads, slotsOf, threeWeeks } from './ask-made'
import { numbers, on, took } from './findings-made'
import { entry } from './trades/fixtures'

const { entries, world, today: TODAY } = threeWeeks()
const YESTERDAY = '2026-12-16'
const taken = entries.filter(({ data }) => !data.missed)
const cents = ({ data }: Entry): number => data.legs.reduce((sum, leg) => sum + leg.netCents!, 0)
const has = (id: string) => ({ data }: Entry): boolean => data.confluences.some((one) => one.id === id)
const ids = (which: (entry: Entry) => boolean): string[] => taken.filter(which).map(({ id }) => id)
const long = ({ data }: Entry): boolean => data.direction === 'long'
const mnq = ({ data }: Entry): boolean => data.instrument === 'MNQ'
const between = (from: string, to: string) => ({ data }: Entry): boolean => data.day >= from && data.day <= to
/** The biggest win of its day: one trade a day is one when no other made as much. */
const only = <T,>(list: readonly T[]): T | null => (list.length === 1 ? list[0]! : null)

describe('a question that goes on with the one before it', () => {
  it('is asked of the same trades, with what it names changed', async () => {
    for (const [before, question, which] of [
      ['how did my longs do', 'and just the mnq ones', (e: Entry) => long(e) && mnq(e)],
      ['how did my longs do', 'whats the win rate on it', long],
      ['how did my longs do', 'and on 5m', (e: Entry) => long(e) && e.data.confluences.some((one) => one.tf === '5m')],
      ['my record on ifvgs this week', 'what about last week', (e: Entry) => has('ifvg')(e) && between('2026-12-07', '2026-12-11')(e)],
      ['my record on ifvgs', 'and breakers', has('breaker')],
      ['how did my mnq trades do', 'and without the shorts', (e: Entry) => mnq(e) && long(e)]
    ] as const) {
      const { counted, text, ask } = await asks(question, entries, world, before)
      expect(counted, `${before} | ${question} | ${text} | ${slotsOf(ask)}`).toEqual(ids(which))
    }
  })
  it('asks points, fees, holds and counts of each of the two sides he compared', async () => {
    for (const question of ['how many points', 'how much were the fees', 'how long do i hold them', 'which one do i trade more', 'whats the profit factor on those']) {
      const { text } = await asks(question, entries, world, 'longs or shorts')
      expect(text.split('\n').map((line) => /\blongs?\b/i.test(line)), `${question} | ${text}`).toEqual([true, false])
      expect(text.split('\n').map((line) => /\bshorts?\b/i.test(line)), `${question} | ${text}`).toEqual([false, true])
    }
    const { text } = await asks('do i trade more longs or shorts', entries, world)
    expect(text).toContain(`${ids(long).length} longs`)
    expect(text).toContain(`${ids((e) => !long(e)).length} shorts`)
  })
  it('"it" is the trade Q named last, and the ones beside it', async () => {
    const last = taken.at(-1)!
    for (const [question, before, id] of [
      ['how long did i hold it', 'what was my last trade', last.id],
      ['where was my stop', 'what was my last trade', last.id],
      ['and the one before that', 'what was my last trade', taken.at(-2)!.id],
      ['why did i enter', 'how was my first trade today', taken.find(({ data }) => data.day === TODAY)!.id],
      ['did it hit my target', 'how was the 9:50 yesterday', taken.find(({ data }) => data.day === YESTERDAY && data.entryMin === 590)!.id]
    ] as const) {
      const answer = await asks(question, entries, world, before)
      expect(answer.entry, `${before} | ${question} | ${answer.text}`).toBe(id)
    }
  })
  it('"that day" is the one Q named, and "after that" the trades of it that came later', async () => {
    const days = [...new Set(taken.map(({ data }) => data.day))]
    const made = days.map((day) => [day, taken.filter(({ data }) => data.day === day).reduce((sum, one) => sum + cents(one), 0)] as const)
    const best = made.reduce((top, one) => (one[1] > top[1] ? one : top))[0]
    expect((await asks('what did i trade that day', entries, world, 'whats my best day')).counted).toEqual(ids(({ data }) => data.day === best))
    const top = only(taken.filter((one) => one.data.day === YESTERDAY && cents(one) === Math.min(...taken.filter(({ data }) => data.day === YESTERDAY).map(cents))))!
    const { text } = await asks('how did i do after that', entries, world, 'what was my worst trade yesterday')
    const later = taken.filter(({ data }) => data.day === YESTERDAY && data.entryMin! > top.data.entryMin!)
    expect(text, `${top.data.entryMin} | ${text}`).toMatch(later.length === 1 ? /\bone\b/ : new RegExp(`\\b${later.length} trades\\b`))
    expect(text).toContain(`after the ${Math.floor(top.data.entryMin! / 60)}:${top.data.entryMin! % 60}`)
  })
  it('with nothing that it could stand for says so, and gives no figure', async () => {
    for (const [question, before, says] of [
      ['how long did i hold it', undefined, 'I don’t know which one you mean. Say its time and I’ll look.'],
      ['why did i enter that one', 'my win rate', 'I don’t know which one you mean. Say its time and I’ll look.'],
      ['what did i do after that', 'how was today', 'I don’t know which one you mean. Say its time and I’ll look.'],
      ['what did i trade that day', undefined, 'I don’t know which day you mean. Name it and I’ll look.'],
      ['how am i with it on mnq', 'which setup is my best', 'I don’t know which one you mean. Name it and I’ll look.']
    ] as const)
      expect((await asks(question, entries, world, before)).text, question).toBe(says)
  })
  it('"the rest of the week" is from the day he named on; with none named Q did not get it', async () => {
    expect((await asks('how did the rest of the week go', entries, world, 'how was monday')).text).toMatch(/\b15 trades\b/)
    for (const question of ['how did the rest of last week go', 'how was the rest of today']) expect((await asks(question, entries, world)).text, question).toBe('I didn’t get “rest”. Say it another way and I’ll look.')
  })
})

describe('"my last 20"', () => {
  it('is those 20, and what he asks is asked of them', async () => {
    const last = (n: number, which: (entry: Entry) => boolean = () => true): Entry[] => taken.filter(which).slice(-n)
    const count = async (question: string): Promise<string> => (await asks(question, entries, world)).text
    expect(await count('how many of my last 20 were longs')).toContain(`${last(20).filter(long).length} longs`)
    expect(await count('how many of my last 10 won')).toMatch(new RegExp(`\\b${last(10).filter((one) => cents(one) > 0).length}\\b`))
    expect((await asks('win rate on my last 10 shorts', entries, world)).counted).toEqual(last(10, (one) => !long(one)).map(({ id }) => id))
    expect(await count('did i keep to my rules on my last 5')).not.toMatch(/\b65\b/)
  })
})

describe('more than one question in a line', () => {
  const ALONE = ['how was today', 'which ones did i skip today', 'did i break my rules today']
  it('each has the answer it has by itself, on a line of its own', async () => {
    const each = await Promise.all(ALONE.map(async (question) => (await asks(question, entries, world)).text))
    // What he passed on is told once: by the question about it.
    const today = each[0]!.replace(/ Passed on [^.]*\./, '')
    for (const line of ['how was today and which ones did i skip and did i break my rules', 'how was today, which ones did i skip, did i break my rules', 'how was today? which ones did i skip? did i break my rules?', 'how was today which ones did i skip did i break my rules'])
      expect((await asks(line, entries, world)).text, line).toBe([today, ...each.slice(1)].join('\n'))
  })
  it('what he says before it is let go, and "and yesterday" asks both again', async () => {
    const alone = await asks('what did i do wrong today', entries, world)
    expect((await asks('im so done, what did i do wrong today', entries, world)).text).toBe(alone.text)
    const both = await asks('and yesterday', entries, world, 'how was today and which ones did i skip')
    expect(both.text.split('\n').map((line) => /yesterday/i.test(line))).toEqual([true, true])
  })
})

describe('a question whose words look like another one', () => {
  it('the day before is no trade before: Q says it cannot go by it', async () => {
    for (const question of ['how do i trade after a red day', 'how was i the day after a big loss', 'my shorts after two green days', 'do i chase the day after a win'])
      expect((await asks(question, entries, world)).text, question).toBe('I can’t answer that by the day before yet.')
    expect((await asks('how do i trade after a red one', entries, world)).text).toMatch(/^Trades right after a loss: /)
  })
  it('days in a row are counted in days', async () => {
    const days = new Map<string, number>()
    for (const { data } of taken) days.set(data.day, (days.get(data.day) ?? 0) + data.legs.reduce((sum, leg) => sum + leg.netCents!, 0))
    const longest = (red: boolean): number => {
      let [run, most] = [0, 0]
      for (const sum of days.values()) most = Math.max(most, (run = (red ? sum < 0 : sum > 0) ? run + 1 : 0))
      return most
    }
    expect((await asks('how many days in a row was i red', entries, world)).text).toMatch(new RegExp(`^${longest(true)} red days? in a row, `))
    for (const question of ['most green days in a row', 'my longest green streak in days'])
      expect((await asks(question, entries, world)).text, question).toMatch(new RegExp(`^${longest(false)} green days? in a row, `))
  })
  it('being right on direction, and how soon he was back in, are left to the page that knows it', async () => {
    for (const question of ['how often is my bias right', 'how many times was i right but got stopped out', 'how fast am i back in after a loser', 'what if i never moved my stop to breakeven'])
      expect((await asks(question, entries, world)).lost, question).toBe(true)
    // His win rate, said another way.
    expect((await asks('how often am i right', entries, world)).text).toBe((await asks('what is my win rate', entries, world)).text)
  })
  it('a stop he moved or a winner he cut was taken all the same: only the prices say how it would have ended', async () => {
    for (const question of ['what if i didnt cut my winners', 'what if i held my longs longer', 'what if i had trailed my stop'])
      expect((await asks(question, entries, world)).text, question).toMatch(/^I can’t tell\. I don’t have the prices after you got out\./)
  })
  it('the first hour against the rest of the day is two halves of his days', async () => {
    const text = (await asks('first hour vs the rest of the day', entries, world)).text
    expect(text).toContain('The first hour: ')
    expect(text).toContain('Other hours: ')
  })
})

describe('a time said his way', () => {
  it('is that time of that day, and never the whole of it', async () => {
    const DAY9 = '2026-12-09'
    for (const [question, day, from, to] of [
      ['how did i do between 9 and 10 on the 9th', DAY9, 540, 600],
      ['how did i do from like 9 to 10 yesterday', YESTERDAY, 540, 600],
      ['how was yesterday afternoon', YESTERDAY, 720, 1020],
      ['how was the first hour yesterday', YESTERDAY, 510, 570],
      ['trades from 8 30 to 9 30 on dec 9', DAY9, 510, 570],
      ['how did wednesday morning go', DAY9, 0, 720],
      ['how did i do after 10 on the 9th', DAY9, 600, 1440],
      ['how did i do before 10ish yesterday', YESTERDAY, 0, 600]
    ] as const) {
      // On the 17th "wednesday" is the 16th.
      const on = question.includes('wednesday') ? YESTERDAY : day
      const those = taken.filter(({ data }) => data.day === on && data.entryMin! >= from && data.entryMin! < to)
      const { ask, text } = await asks(question, entries, world)
      expect(those.length, question).toBeGreaterThan(0)
      expect(ask.missed, question).toEqual([])
      expect(ask.days, question).toMatchObject({ from: on, to: on })
      expect(text, `${question} | ${those.map(({ data }) => data.entryMin).join()}`).toMatch(those.length === 1 ? /\b1 trade\b|\b(?:1?\d:\d\d|the only)\b/ : new RegExp(`\\b(?:on )?${those.length} trades\\b|of ${those.length} won`))
    }
  })
})

describe('what a word means', () => {
  it('every name of a lesson can be asked for, and has a line', async () => {
    const wrong: string[] = []
    for (const lesson of lessons) {
      if (lesson.category === 'Process' || lesson.id === 'model2022') continue
      for (const name of [lesson.title, ...lesson.aliases])
        for (const question of [`what is ${name.toLowerCase()}`, `what does ${name.toLowerCase()} mean`]) {
          const ask = reads(question, world)
          if (ask.want !== 'define' || ask.missed.length) wrong.push(`${question}: ${slotsOf(ask)}`)
        }
    }
    expect(wrong).toEqual([])
    for (const [question, says] of [
      ['what is ote', /^Optimal trade entry: the deep part of a pullback/],
      ['whats the ce of a gap', /^Consequent encroachment: the middle of a gap/],
      ['explain ifvg again', /^A gap that price closed through\. It flips/],
      ['what is the asia high', /^The highest price of the Asia session/]
    ] as const)
      expect((await asks(question, entries, world)).text, question).toMatch(says)
  })
})

describe('a journal with next to nothing in it', () => {
  const draw = numbers(5)
  const one = took('one', TODAY, 552, [on('one', -4000)], { contracts: 1 })
  const JOURNALS: Array<[name: string, entries: Entry[]]> = [
    ['empty', []],
    ['one trade', [one]],
    ['told only', [entry('told', { day: TODAY, entryMin: 555, direction: 'short', instrument: 'MES', rawText: 'short mes at 9:15, stopped' })]],
    ['passed only', [entry('let', { day: TODAY, missed: true, entryMin: 600, direction: 'long', instrument: 'MES', rawText: 'didnt take it, scared' })]]
  ]
  const ASKED = [
    'how was today', 'my win rate', 'which setup is my best', 'longs vs shorts', 'how did last week go', 'how many trades did i take', 'what did i skip', 'my biggest win', 'whats my average r', 'how long do i hold',
    'did i keep to my rules', 'whats my worst day', 'what if i stopped after 2 losses', 'do i overtrade', 'why do i lose', 'when should i stop trading', 'which hour is my best', 'how did my ifvgs do', 'what did i write today', 'have i seen this before',
    'how was my last trade', 'and the one before that', 'how am i doing', 'am i improving', 'pnl by day', 'whats my max drawdown', 'did i chase', 'what size do i trade', 'how much did i give back', 'what do my green days have in common'
  ]
  for (const [name, made] of JOURNALS)
    it(name, async () => {
      void draw
      for (const question of ASKED) {
        const { text } = await asks(question, made, { now: at(TODAY, '15:00') })
        const why = `${question} | ${text}`
        expect(text.length, why).toBeGreaterThan(8)
        // No rate, nothing called best or worst out of one trade, and nothing invented.
        expect(text, why).not.toMatch(/\d%|NaN|undefined|null|Infinity|Your (?:best|worst) (?:setup|hour|side) is/)
        if (name !== 'one trade') expect(text, why).not.toMatch(/\$[1-9]/)
        expect(text, why).not.toContain('at 9:15, stopped')
      }
    })
})

describe('a trade on both calendars, made on one and lost on the other', () => {
  it('went as the money said beside it went, in every answer', async () => {
    // Two trades on both: the eval made on the first and lost on the second, the funded one the other way round, by more.
    const made = [took('b1', TODAY, 570, [on('one', 5000), on('two', -20000, { book: 'funded' })]), took('b2', TODAY, 600, [on('one', -4000), on('two', 20000, { book: 'funded' })]), took('b3', TODAY, 630, [on('one', 6000)])]
    const config = { ...world.config!, ui: { ...chicago().ui } }
    const say = async (question: string, book?: 'funded'): Promise<string> => (await asks(question, made, { ...world, config: book ? { ...config, ui: { ...config.ui, book } } : config })).text
    expect(await say('how did i do today')).toMatch(/\+\$70 in Eval on 3 trades/)
    expect(await say('how many trades did i lose today')).toMatch(/1 of 3 lost, .*\$40/)
    expect(await say('average winner today')).toMatch(/\+\$55\b.*2 won, 1 lost/)
    expect(await say('how do i do after a loss')).toMatch(/after a loss: once, .*\$60/)
    expect(await say('how many trades did i lose today', 'funded')).toMatch(/1 of 3 lost, .*\$200/)
  })
})
