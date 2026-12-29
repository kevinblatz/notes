/**
 * Why he let one go, in everyday words, and how far it went: what Q adds up by reason and in points. A reason he does
 * not give is never made up, a length of time is no side, and a stop's size is no move.
 */
import { describe, expect, it } from 'vitest'
import { readDay, dayContextFor } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { tellDay } from '../../../src/renderer/src/q/notes/tellDay'
import { speller } from '../ask-made'

const DAY = '2026-12-30'
const AT = Date.parse('2026-12-30T17:00:00Z')
const config = defaultJournalConfig('America/Chicago', 0)
const context = { ...dayContextFor(DAY, [], config, { computerZone: 'America/Chicago' }), speller }
/** Each setup a line tells of: its kind, its side, why, and how many points it went. */
const told = (text: string): string[] =>
  tellDay(DAY, [{ text, noteId: 'one', order: AT, ref: { kind: 'text', at: AT }, live: AT }] as never, { entries: [], config, context, speller } as never)
    .map(({ kind, why, ran, entry }) => [kind, entry.data.direction, why ?? 'no reason', ...(ran === null ? [] : [ran / 100])].join(' '))
const each = (lines: Readonly<Record<string, string>>): void => {
  expect(Object.fromEntries(Object.keys(lines).map((line) => [line, told(line)]))).toEqual(Object.fromEntries(Object.entries(lines).map(([line, one]) => [line, [one]])))
}
const why = (reason: string, words: readonly string[]): void => each(Object.fromEntries(words.flatMap((one) => [[`missed the long at 9:40, ${one}`, `missed long ${reason}`], [`missed the short at 9:40. ${one}`, `missed short ${reason}`]])))

describe('why he let it go, in everyday words', () => {
  it('scared', () => why('fear', ['was nervous', 'got a little nervous', 'too scared', 'nerves got me', 'chickened out']))
  it('hesitated', () => why('froze', ['hesitated', 'froze up', 'waited too long', 'took too long to click', 'just watched it', 'didnt pull the trigger']))
  it('not sure of it', () => why('doubt', ['wasnt sure', 'wasnt sure about it', 'no conviction', 'second guessed it', 'doubted it', 'wasnt confident', 'didnt believe in it', 'looked sketchy']))
  it('on purpose', () => why('choice', ['didnt like it', 'not my setup', 'didnt fit my model', 'stop was too big', 'too choppy for me', 'already hit my max loss']))
  it('too late or away', () => why('away', ['was late', 'too late', 'was busy', 'woke up late', 'wasnt paying attention', 'platform froze', 'tradovate crashed', 'was in the shower']))
  it('the limit that was never tagged is why he missed it, and no reason to forget the miss', () => {
    each({
      'missed the long at 9:40, never tagged my limit': 'missed long neverCame',
      'missed the long at 9:40, limit never got tagged': 'missed long noFill',
      'missed the long at 9:40 by 2 ticks': 'missed long noFill',
      'missed the long at 9:40. swept the low by 2 points': 'missed long no reason'
    })
  })
  it('that it went without him is no reason, and the one he gives counts', () => {
    each({
      'missed the long at 9:40, went 30 points without me': 'missed long no reason 30',
      'missed the long at 9:40. watched it run 30 points': 'missed long no reason 30',
      'missed the long at 9:40, went 30 without me, was in the shower': 'missed long away 30',
      'skipped the long at 9:40 because of news, went 30 without me': 'missed long choice 30',
      'hesitated on the long at 9:40, ran 30 without me': 'missed long froze 30',
      'missed the long at 9:40, wasnt too scared this time just late': 'missed long away'
    })
  })
  it('in the short sentence right behind it, and never in one that tells of another trade', () => {
    each({
      'missed the short at 9:40. stop was too big. lunch was good': 'missed short choice',
      'missed the short at 9:40. ran 25. was late to the desk': 'missed short away 25'
    })
    expect(told('missed the short at 9:40. took the long at 10:15, was nervous, out for +10')).toEqual(['missed short no reason', 'taken long no reason'])
  })
  it('the same words said of the market, of the day or of next time are no reason', () => {
    why('no reason', ['market was nervous all day', 'price was late to react', 'news was late', 'sellers got busy after', 'no doubt it was the best one of the day', 'it was choppy after', 'candle was green for the day', 'never too late to learn', 'dont be late tomorrow', 'not sure why', 'fits my model perfectly', 'need to trust my model', 'dont be so nervous next time'])
  })
})

describe('a length of time is no side, and no second setup', () => {
  it('"too long", "how long", "long day"', () => {
    each({
      'missed the long at 9:40. hesitated too long': 'missed long froze',
      'missed the short at 9:40. waited too long': 'missed short froze',
      'hesitated too long on the short at 9:40': 'missed short froze',
      'waited too long on the short at 9:40, missed it': 'missed short froze',
      'missed the short at 9:40. thought about it too long. ran 20': 'missed short froze 20',
      'missed the short at 9:40. bathroom break took too long': 'missed short no reason',
      'missed the short at 9:40. how long am i gonna do this': 'missed short no reason',
      'missed the short at 9:40. been a long day': 'missed short no reason'
    })
  })
})

describe('how far it went', () => {
  it('a stop, a risk, a target, the size of a gap and the week are no move of price', () => {
    why('no reason', ['stop would have been 8 points', 'my stop would be 10 pts', 'risk was 12 points', 'would have needed 12 points of room', 'heat would have been 5 points', 'target would have been 30 points', 'the gap was 6 points wide', '4 point sweep of the low', 'was down 40 points on the week'])
  })
  it('and what it did still counts beside them', () => {
    each({
      'missed the long at 9:40, 8 point stop and it ran 45': 'missed long no reason 45',
      'missed the long at 9:40 off the 5m gap, 25 points': 'missed long no reason 25',
      'missed the long at 9:40. would have been 30 points': 'missed long no reason 30',
      'missed the long at 9:40, dropped 12 points': 'missed long no reason -12'
    })
  })
})
