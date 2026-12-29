/**
 * How many he let go, where he says the number and may tell no one of them (shared/reading/howMany.ts), several at their times in one
 * breath, and the short ways of a tired evening to say that he was not in it. A count too many is worse than one too few. All made up.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, readDay } from '@shared/trades/dayreader'
import { speller } from './doors'

const context = { ...dayContextFor('2026-11-05', [], defaultJournalConfig('America/Chicago', 0), { computerZone: 'America/Chicago' }), speller }
const clock = (minute: number | null): string => (minute === null ? '' : ` ${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`)
/** "took long 9:05 win", "missed short 9:40 ran 30", "missed ? fear": what a day's words come to, the trades first; `why` only where it is asked. */
const told = (text: string, why = false): string[] => {
  const { made, passed } = readDay(text, [], context)
  return [
    ...made.map((one) => `took ${one.direction ?? '?'}${clock(one.entryMin)}${one.outcome ? ` ${one.outcome}` : ''}`),
    ...passed.map((one) => `missed ${one.side ?? '?'}${clock(one.minute)}${one.after === undefined ? '' : ` ran ${one.after}`}${why ? ` ${one.why}` : ''}`)
  ]
}
const all = (days: Record<string, string[]>): void => {
  for (const [text, wanted] of Object.entries(days)) expect(told(text), text).toEqual(wanted)
}
const none = (...days: string[]): void => all(Object.fromEntries(days.map((text) => [text, []])))
const times = (n: number, what: string): string[] => Array.from({ length: n }, () => what)

describe('as many as he says', () => {
  it('on their side, where he says one', () => {
    all({
      'missed two longs today': times(2, 'missed long'),
      'let 2 shorts go today': times(2, 'missed short'),
      'missed 3 trades today': times(3, 'missed ?'),
      'two longs i missed today': times(2, 'missed long'),
      'missed a couple shorts this morning': times(2, 'missed short'),
      'missed 2 longs and a short today': ['missed long', 'missed long', 'missed short'],
      'i watched two setups play out today': times(2, 'missed ?'),
      'didnt take either of my 2 setups today': times(2, 'missed ?')
    })
  })
  it('the rest of them, where he took some', () => {
    all({
      '4 setups today, took 1': times(3, 'missed ?'),
      'only took one of my 4 setups today': times(3, 'missed ?'),
      'had 5 A+ setups today and only took 2 of them': times(3, 'missed ?'),
      'had 4 setups today and took nothing': times(4, 'missed ?'),
      'took two longs today and missed two': [...times(2, 'took long'), ...times(2, 'missed long')]
    })
  })
  it('on a day he took none, what was there and what worked', () => {
    all({
      'no trades today. there were two good longs': times(2, 'missed long'),
      'three clean shorts this morning and i just sat there': times(3, 'missed short'),
      'didnt take a single trade today. 3 setups hit target without me': times(3, 'missed ?'),
      'no trades today, 2 longs and a short i shouldve taken': ['missed long', 'missed long', 'missed short'],
      'no trades today. longs at 8:55 and 9:35 both worked': ['missed long 8:55', 'missed long 9:35']
    })
    expect(told('stayed out all day, scared to take a trade. 3 out of 4 of my ideas worked', true)).toEqual(times(3, 'missed ? fear'))
    expect(told('missed 2 shorts today. froze on both', true)).toEqual(times(2, 'missed short froze'))
  })
  it('those he tells are among them', () => {
    all({
      'missed 2 longs today. the 8:55 one ran 40': ['missed long 8:55 ran 40', 'missed long'],
      'missed the long at 8:55. missed two longs today': ['missed long 8:55', 'missed long'],
      'missed 2 longs today. one ran 40, the other 25': ['missed long ran 40', 'missed long ran 25'],
      'missed the 8:55 long and the 9:35 short. so thats 2 setups i missed today': ['missed long 8:55', 'missed short 9:35']
    })
  })
  it('is none of another day, of a rule, of what he keeps doing, or of anything else', () => {
    none(
      'i keep missing 2 or 3 longs a week', 'missed 2 longs yesterday', 'missed 2 days this week', 'missed 2 points on my fill', 'i missed three calls from my sister today',
      'if i miss 2 longs today im done', 'max 2 trades a day, missed neither', 'missed 2 of my alarms today', 'the 2 longs i missed yesterday are still in my head',
      'no trades today, 3 setups i liked and none triggered', 'no trades today cause of news. 2 red folders', 'was too scared to take a trade today'
    )
  })
})

describe('one at each time', () => {
  it('let go', () => {
    all({
      'missed longs at 8:55, 9:35 and 10:10': ['missed long 8:55', 'missed long 9:35', 'missed long 10:10'],
      'missed the 8:55 and 9:35 shorts': ['missed short 8:55', 'missed short 9:35'],
      'missed the long at 8:55 and the one at 9:35': ['missed long 8:55', 'missed long 9:35'],
      'missed both the 8:55 long and the 9:35 one': ['missed long 8:55', 'missed long 9:35'],
      'longs at 8:55 and 9:35 today, didnt take either': ['missed long 8:55', 'missed long 9:35'],
      'missed longs between 8:55 and 9:35': ['missed long 8:55']
    })
  })
  it('taken, and never the way out of the one before', () => {
    all({
      'took the 8:55 long and the 9:35 one, both won': ['took long 8:55 win', 'took long 9:35 win'],
      'took shorts at 8:55 and 9:35, both stopped': ['took short 8:55 loss', 'took short 9:35 loss'],
      'took the 8:55 long, skipped the one at 9:35': ['took long 8:55', 'missed ? 9:35'],
      'took the 8:55 long and out at 9:35': ['took long 8:55']
    })
  })
})

describe('the short ways to say he was not in it', () => {
  it.each(['too scared', 'was scared', 'too scared again', 'chickened out', 'pussied out', 'too much of a pussy', 'no balls', 'froze', 'too slow', 'didnt take it', 'watched it go'])('"nice short at 9:35, %s"', (how) => {
    all({ [`nice short at 9:35, ${how}`]: ['missed short 9:35'], [`nice short at 9:35 ${how}`]: ['missed short 9:35'], [`9:35 short, ${how}`]: ['missed short 9:35'], [`another long, ${how}`]: ['missed long'] })
  })
  it('with its price as with its time', () => {
    all({
      'mes long 6812.5 too scared': ['missed long'],
      'short 6812.5, froze': ['missed short'],
      'long 6812.5 watched it go': ['missed long'],
      'mes short 6812.5. was scared. didnt take it': ['missed short'],
      'long 6812.5, scared, out 6818': ['took long'],
      'short 6812.5, too scared, got stopped': ['took short'],
      'long 6812.5, scared to hold, out for 4 points': ['took long'],
      'short 6812.5, chickened out at 6809': ['took short']
    })
  })
  it('of one he is in, or got into after all, it is none', () => {
    all({
      '9:35 short, too scared to hold it, +4': ['took short 9:35'],
      'took the 9:35 short, chickened out at +5': ['took short 9:35'],
      'short at 9:35, was scared but took it anyway': ['took short 9:35'],
      'nice short at 9:35, too scared but got in at 9:41': ['took short 9:41']
    })
  })
  it('nor where it is what he would have done with one he was in', () => {
    none('wanted to cut the short at 9:35 but was too scared', 'thought about adding to the long at 9:35, too scared', 'should have taken profit on the short at 9:35', 'shouldve taken partials on the long', 'shouldve taken half off the short at 9:35', 'wish i had taken profits on the long')
    all({
      'took the long at 8:55, up 15. shouldve taken profits on the long at 6920. gave it all back': ['took long 8:55'],
      'shouldve taken the long at 8:55': ['missed long 8:55'],
      'couldve taken the short at 9:35 for 20 points': ['missed short 9:35 ran 20']
    })
  })
  it('each line of a quick log is of its own setup', () => {
    all({
      '8:55 long +12\n9:35 short froze\n10:10 long lost 8': ['took long 8:55', 'took long 10:10 loss', 'missed short 9:35'],
      '8:55 long 12 points\n9:35 short didnt take it': ['missed short 9:35']
    })
  })
})
