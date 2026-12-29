/**
 * How many, and whose: one setup told in two breaths, a friend by his first name, "didnt get in" on every side of it, one that he names by
 * its time alone, two sides in one clause, and talk that names a side and means none (shared/reading/account.ts, names.ts). All made up.
 */
import { describe, expect, it } from 'vitest'
import { NAMES, personAt } from '@shared/reading/names'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, readDay } from '@shared/trades/dayreader'
import { speller } from './doors'

const context = { ...dayContextFor('2026-11-05', [], defaultJournalConfig('America/Chicago', 0), { computerZone: 'America/Chicago' }), speller }
const clock = (minute: number | null): string => (minute === null ? '' : ` ${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`)
/** "took long 9:05 win", "missed short 9:40 ran 30", "missed ? 9:40": what a day's words come to, the trades first. */
const told = (text: string): string[] => {
  const { made, passed } = readDay(text, [], context)
  return [
    ...made.map((one) => `took ${one.direction ?? '?'}${clock(one.entryMin)}${one.outcome ? ` ${one.outcome}` : ''}`),
    ...passed.map((one) => `missed ${one.side ?? '?'}${clock(one.minute)}${one.after === undefined ? '' : ` ran ${one.after}`}`)
  ]
}
const all = (days: Record<string, string[]>): void => {
  for (const [text, wanted] of Object.entries(days)) expect(told(text), text).toEqual(wanted)
}
const none = (...days: string[]): void => all(Object.fromEntries(days.map((text) => [text, []])))

describe('"same setup" right after one he let go', () => {
  it('is that one, with its reason and what it was', () => {
    all({
      'missed the short at 10:22 man. same thing as every day, asia high sweep. couldnt click': ['missed short 10:22'],
      'skipped the long at 8:52. same setup as last time, i hesitated': ['missed long 8:52'],
      'didnt take the short at 8:52. same trade again. froze': ['missed short 8:52'],
      'missed the long at 9:55. another one. froze': ['missed long 9:55'],
      '9:55 missed the long. same setup as always. froze': ['missed long 9:55'],
      'missed the long at 9:09, same one as always. ran 40': ['missed long 9:09 ran 40']
    })
  })
  it('is one more with a time or a side of its own, and after a trade he took', () => {
    all({
      'missed the long at 8:47. same setup showed up at 9:26, froze again': ['missed long 8:47', 'missed long 9:26'],
      'missed the long at 8:47. missed another at 9:33': ['missed long 8:47', 'missed long 9:33'],
      'missed the short at 9:09. same setup. 9:52. froze again': ['missed short 9:09', 'missed short 9:52'],
      'missed the long at 8:47. same thing at 10:05 on the short, didnt click': ['missed long 8:47', 'missed short 10:05'],
      'took the short at 8:47, stopped. same setup at 9:30, didnt take it': ['took short 8:47', 'missed short 9:30']
    })
  })
  it('one more with no time has not the time of the one before', () => {
    all({ 'missed the long at 9:31. another short, froze': ['missed long 9:31', 'missed short'] })
  })
})

describe('a friend by his first name', () => {
  it('his trade and his miss are none', () => {
    none(
      'carlos shorted 9:26 and made a bag', 'emily was short from 9:18, im still flat', 'sam and tyler both took the short at 10:04', 'matt got stopped on the long at 9:27',
      'josh said he took the short at 9:20', 'dave in the discord took the long at 9:40', 'lol tom missed the short at 9:33', 'rachel’s long at 9:22 paid her', 'jen: took the short at 9:20',
      'ben missed the long at 9:40 lol. nothing for me today', 'price took the low, robin took the long at 9:14', 'mark took the long at 9:05', '9:41 dave took the long', 'nick should have taken the long at 9:20',
      'ryan took two longs and a short, all green. me nothing'
    )
  })
  it('what he did himself stands beside it', () => {
    all({
      'alex took the short at 9:14, i missed it': ['missed short 9:14'],
      'alex took the short at 9:14 and i took it too': ['took short 9:14'],
      'emma missed the long at 9:40. i took it': ['took long 9:40'],
      'steve sold the high at 9:14\ni took the long at 9:36, +12': ['took long 9:36'],
      'me and nick both took the short at 9:33': ['took short 9:33'],
      'nick and i missed the short at 9:33': ['missed short 9:33'],
      'i missed the long jake took at 9:20': ['missed long 9:20'],
      'took the long at 9:36 with josh': ['took long 9:36'],
      'jen called me at 9:20\nmissed the long at 9:25': ['missed long 9:25'],
      'kyle was late so i missed the long at 9:25': ['missed long 9:25'],
      'mark at 9:05 was the low. took the long at 9:12': ['took long 9:12']
    })
  })
  it('a name counts only as who does it, and never where it is a word of a note', () => {
    const person = (words: string, k = 0): string | null => personAt(words.split(' '), k, 0, words.split(' ').length)
    expect(person('jake took the long')).toBe('he')
    expect(person('jakes long at #t')).toBe('his')
    expect(person('jake called me')).toBeNull()
    expect(person('jake and i took it')).toBeNull()
    expect(person('me and jake took it', 2)).toBeNull()
    expect(person('will take the long')).toBeNull()
    expect(person('max loss hit')).toBeNull()
    for (const word of 'may june april chase hope faith grace drew grant sue rich bill art ray lane chance miles penny dawn summer dom sydney london asia'.split(' ')) expect(NAMES.has(word), word).toBe(false)
  })
})

describe('"didnt get in"', () => {
  it('is one let go, wherever its side stands', () => {
    all(Object.fromEntries([
      'didnt get in the short at 9:12', 'i didnt get in on the short at 9:12', 'saw the short at 9:12 but didnt get in', 'wanted the short at 9:12, didnt get in', 'short at 9:12 i didnt get in',
      'couldnt get into the short at 9:12', 'never got into the short at 9:12', 'didnt end up taking the short at 9:12', 'ended up not taking the short at 9:12', 'had the short marked at 9:12 and didnt get in',
      'i was gonna short 9:12 but didnt get in', 'tried to get in the short at 9:12, didnt get in in time'
    ].map((text) => [text, ['missed short 9:12']])))
    all({ 'didnt get in. short at 9:12 dropped 40': ['missed short 9:12 ran 40'], 'didnt get in on time. long at 9:20 ran 30': ['missed long 9:20 ran 30'] })
  })
  it('until later, or at a poor price, is one he took', () => {
    all({
      'long at 9:40, didnt get in until 9:45. +20': ['took long 9:40'],
      'didnt get in the long until 9:24, made 12': ['took long 9:24'],
      'didnt get in til late on the long at 9:40, stopped': ['took long 9:40'],
      'took the long at 9:40, didnt get in at a good price': ['took long 9:40']
    })
  })
  it('of anything else is nothing', () => {
    none('didnt get in the gym today', 'didnt get in much sleep', 'couldnt get into my platform this morning', 'didnt get in until it was too late', 'didnt get in at a good price', 'didnt get in on the call with my boss')
  })
})

describe('one he names by when it was, and no more', () => {
  it('is one, of no side', () => {
    all({
      'missed a trade at 9:40': ['missed ? 9:40'], 'missed one at 9:40': ['missed ? 9:40'], '9:40 missed a trade': ['missed ? 9:40'], 'skipped a setup at 8:55': ['missed ? 8:55'], 'missed a play at 10:15': ['missed ? 10:15'],
      'missed a setup this morning': ['missed ?'], 'missed a trade today, froze': ['missed ?'], 'missed one today': ['missed ?'], 'took the long at 9:40. missed a trade at 10:20': ['took long 9:40', 'missed ? 10:20']
    })
  })
  it('told on, or told already, it is that one, once', () => {
    all({
      'missed a trade at 9:40. long off the london low': ['missed long 9:40'],
      'missed a trade at 9:40\nit was the short off pdh, froze': ['missed short 9:40'],
      'missed one today. the long at 9:40, froze': ['missed long 9:40'],
      'missed the long at 9:40. chop after\n\nmissed a trade at 9:40': ['missed long 9:40'],
      'missed the long at 9:05, froze\n\nmissed a trade today': ['missed long 9:05']
    })
  })
  it('of anything else is nothing', () => {
    none(
      'missed it', 'missed a call at 9:40', 'missed the open', 'missed a day', 'missed one of my alarms', 'missed the train at 8:40', 'i missed one rule today', 'missed one question on the quiz',
      'missed one today, my pills', 'missed an entry in my journal today', 'missed a trade review call at 9:40', 'missed a payment at 9:40', 'missed a trade at 9pm', 'missed a trade yesterday',
      'didnt miss a trade today', 'missed a trade every day this week', 'zoe missed a trade at 9:40'
    )
  })
})

describe('two sides in one breath', () => {
  it('as many as he says, each on its side, and how all of them went', () => {
    all({
      'took a long and a short. both won': ['took long win', 'took short win'],
      '2 longs and a short, all green': ['took long win', 'took long win', 'took short win'],
      'took 2 longs and 2 shorts, all lost': ['took long loss', 'took long loss', 'took short loss', 'took short loss'],
      'one long and one short, both green': ['took long win', 'took short win'],
      'took a long at 9:05 and a short at 9:40': ['took long 9:05', 'took short 9:40'],
      'took a long at 9:05, a short at 9:40 and another long at 10:10': ['took long 9:05', 'took short 9:40', 'took long 10:10'],
      'took a long at 9:05 and a short at 9:40. first one won, second one lost': ['took long 9:05 win', 'took short 9:40 loss'],
      'took a long off the low and a short off the high, both paid': ['took long win', 'took short win'],
      'took a long and a short. neither worked': ['took long', 'took short'],
      'had a long and a short, missed both': ['missed long', 'missed short'],
      'i took a long at 9:05 and missed a short at 9:40': ['took long 9:05', 'missed short 9:40']
    })
  })
  it('one trade of no side, with how it went', () => {
    all({ 'took one trade today. winner': ['took ? win'], 'took 1 trade, lost': ['took ? loss'], 'took one trade today. long at 9:40, winner': ['took long 9:40 win'], 'took one trade today': [] })
    all({ 'didnt get in the short at 9:12\n\ntook one trade today. winner': ['took ? win', 'missed short 9:12'] })
  })
  it('none that he only looks for, and no count of a study', () => {
    none('looking for a long and a short today', 'got a long and a short marked for today', '61 longs 74 shorts', '5 longs and 4 shorts this week')
  })
})

describe('a side that is only talk', () => {
  it('is no trade', () => {
    none(
      'as long as it holds 7304 im good', 'so long as i follow my rules im good', 'in short, i need sleep', 'in short: be patient', 'long day', 'long story short', 'short on sleep', 'been a long week',
      'took a long nap', 'took a short break after the open', 'took a long hard look at my trades', 'long night, short temper', 'long time no trade', 'we fell short of the high'
    )
  })
  it('and beside it a trade is still one', () => {
    all({ 'took the short break of structure at 9:20': ['took short 9:20'], 'in short at 9:40, stopped': ['took short 9:40'] })
  })
})
