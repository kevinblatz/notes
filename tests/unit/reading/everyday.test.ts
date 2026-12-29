/**
 * The plain ways to say it: one short line each, and what q makes of it. Then a day that has trades from the file as well, a trade
 * logged line by line as it went, and a setup told over several sentences. Every line here is made up.
 */
import { describe, expect, it } from 'vitest'
import type { Entry } from '@shared/trades/types'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { dayContextFor, dayTradesFor, readDay } from '@shared/trades/dayreader'
import { tokenize } from '@shared/trades/dayreader/scan'
import { speller } from '../ask-made'
import { entry } from '../trades/fixtures'

const DAY = '2026-11-05'
const config = defaultJournalConfig('America/Chicago', 0)
const clock = (minute: number | null): string => (minute === null ? '-' : `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`)
const minuteOf = (time: string): number => Number(time.split(':')[0]) * 60 + Number(time.split(':')[1])

/** A trade of the file: "long 9:02 9:10". */
const ofFile = (row: string, i: number): Entry => {
  const [direction, from, to] = row.split(' ') as ['long' | 'short', string, string]
  return entry(`file-${i}`, { day: DAY, direction, entryMin: minuteOf(from), exitMin: minuteOf(to), instrument: 'MES' })
}
function dayOf(text: string, file: string[] = [], written?: Array<{ words: string; at: string }>) {
  const entries = file.map(ofFile)
  const lines = written?.map(({ words, at }) => ({ from: text.indexOf(words), to: text.indexOf(words) + words.length, minute: minuteOf(at), at: Date.parse(`${DAY}T${at.padStart(5, '0')}:00-06:00`) }))
  const day = readDay(text, dayTradesFor(entries, DAY, config), { ...dayContextFor(DAY, entries, config, { computerZone: 'America/Chicago' }), speller, ...(lines ? { written: lines } : {}) })
  return {
    is: [...day.passed.map((one) => `missed ${one.side} ${clock(one.minute)}`), ...day.made.map((one) => `took ${one.direction} ${clock(one.entryMin ?? one.exitMin)}`)].join(', ') || 'nothing',
    ran: day.passed.map((one) => one.after ?? null),
    why: day.passed.map((one) => one.why),
    times: day.made.map((one) => `${clock(one.entryMin)} to ${clock(one.exitMin)}`),
    /** The words that went to each trade of the file, and to each setup let go. */
    of: (to: 'trade' | 'passed'): string[] => day.pieces.filter((piece) => piece.to.type === to).map((piece) => piece.text.replace(/\s+/g, ' '))
  }
}

describe('one line, one setup let go', () => {
  it.each([
    'missed the long at 9:05', 'missed long 9:05', 'missed the 905 long', 'misssed the long at 9:05', 'missed: 9:05 long', 'my miss today: long 9:05', 'miss: long 9:05', '9:05 long - missed', '9:05 long, didnt take',
    '9:05 long, +40 ticks, missed it', '9:05 long +40 ticks. didnt take it', 'long 9:05 not taken',
    'never got in the long at 9:05', 'didnt get filled on the long at 9:05', 'no fill on the 9:05 long', 'missed the fill on the long at 9:05 by 1 tick', 'no entry on the long at 9:05, just watched',
    'too scared to take the long at 9:05', 'was scared to click the long at 9:05', 'too nervous to buy it at 9:05, that long', 'the long at 9:05, i was too afraid to press it', 'pussied out of the long at 9:05', 'was a chicken on the long at 9:05',
    'was about to click the long at 9:05 and got scared', 'i was gonna long at 9:05 but didnt', 'wanted to buy at 9:05 but was too nervous',
    'was waiting for confirmation on the long at 9:05 and it left', 'waited too long on the 9:05 long', 'saw the long at 9:05 and did nothing', '9:05 long was the trade, i just sat there',
    'watched the long run at 9:05', 'watched my long leave at 9:05', 'the 9:05 long went without me',
    'should of taken the long at 9:05', 'shouldof taken the long at 9:05', 'regret not taking the long at 9:05', 'mad about not clicking the long at 9:05',
    'that long at 9:05 wouldve been 50 points', 'wouldve been a nice long at 9:05', 'wouldve made 50 points on the long at 9:05',
    'asia low swept at 9:05, shifted up, i just watched', 'swept asia low at 9:05 then straight to the highs. i was flat', 'the 9:05 was a long not a short, and i missed it'
  ])('%s', (text) => {
    expect(dayOf(text).is).toBe('missed long 9:05')
  })
  it.each([
    ['missed a long at 9:05 and another one at 9:40', 'missed long 9:05, missed long 9:40'],
    ['didnt take the long at 9:05 or the short at 10:12', 'missed long 9:05, missed short 10:12'],
    ['missed 2 shorts today, 9:05 and 10:12', 'missed short 9:05, missed short 10:12'],
    ['missed the short at 10:12, took the long at 9:05', 'missed short 10:12, took long 9:05']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
})

describe('one line, one trade taken', () => {
  it.each([
    '9:05 long +40 ticks', '9:05 long, +40 ticks', '9:05 long, -12 pts', 'executed the long at 9:05, +20 ticks', "fomo'd into a long at 9:05, stopped", 'talked myself into a long at 9:05 and lost',
    'long at 9:05, got out too early, it ran another 40 without me', 'was scared but took the long at 9:05', 'hesitated but took the long at 9:05'
  ])('%s', (text) => {
    expect(dayOf(text).is).toBe('took long 9:05')
  })
  it.each([
    ['took 2 longs today, 9:05 and 10:12, both won', 'took long 9:05, took long 10:12'],
    ['took a short at 9:05 and another at 9:40', 'took short 9:05, took short 9:40'],
    ['got stopped twice, short at 9:05 and short at 9:20', 'took short 9:05, took short 9:20']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
  it.each([
    ['froze on the long, got in late', 'took long -'],
    ['hesitated on the long at 9:05, got in late at 9:09', 'took long 9:09'],
    ['hesitated at 9:05 on the short. finally got in at 9:12. +30 ticks', 'took short 9:12'],
    ['was too nervous to click the long at 9:05, ended up chasing it at 9:11 and got stopped', 'took long 9:11']
  ])('slow, and then in it, is no miss: %s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
  it.each([
    ['too nervous to take the long at 9:05. it ran without me. took a long at 9:40, +20 ticks', 'missed long 9:05, took long 9:40'],
    ['couldnt click the long, then it ran 40 points and i chased it at 9:20 and lost', 'missed long -, took long 9:20'],
    ['i could have shorted the retest at 9:33 too but i had enough. 12 points on the first short was plenty', 'missed short 9:33, took short -']
  ])('it left without them first, and that is one: %s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
})

describe('talk, and nothing told', () => {
  it.each([
    'the 9:05 was a short not a long', 'the 9:05 was a short, not a long', 'nervous to size up today', 'watching for a long at 9:05', 'waiting for confirmation on a long at 9:05', 'missed my alarm', 'missed my target by 2 points',
    'my buddy missed the long at 9:05', 'i keep missing the first move', 'no long at 9:05, price never came back', 'long day', 'it took out the lows then the highs', 'chop all day, no setups', 'last week i missed three of these',
    'would of course be long above 5040'
  ])('%s', (text) => {
    expect(dayOf(text).is).toBe('nothing')
  })
})

describe('a day that has trades from the file', () => {
  it.each([
    ['almost took the short at 9:10. glad i didnt, it ripped', ['long 9:07 9:16', 'short 10:18 10:27'], 'missed short 9:10'],
    ['lost on a short at 9:05, chased it. then sat there and watched the long i really wanted go from the gap', ['long 9:49 9:58', 'short 8:50 8:59'], 'missed long -'],
    ['missed the long off the asia low sweep', ['long 9:02 9:10'], 'missed long -'],
    ['took the first long. didnt take the second one, ran 40', ['long 9:02 9:10'], 'missed long -'],
    ['swept asia low at 9:05 and i just watched the long go 50 points. then i forced a short and lost', ['short 9:31 9:40'], 'missed long 9:05']
  ])('what they were not in stays let go: %s', (text, file, is) => {
    expect(dayOf(text, file).is).toBe(is)
  })
  it('a word of doubt on the one trade there is stays with it', () => {
    const day = dayOf('froze on the long', ['long 9:02 9:10'])
    expect(day.is).toBe('nothing')
    expect(day.of('trade')).toEqual(['froze on the long'])
  })
  it('words written before they got into it are of another', () => {
    const early = 'froze on the long here'
    expect(dayOf(early, ['long 10:20 10:31'], [{ words: early, at: '9:06' }]).is).toBe('missed long -')
    expect(dayOf(early, ['long 10:20 10:31'], [{ words: early, at: '10:40' }]).is).toBe('nothing')
  })
  it('putting a missed one right changes no trade of the file', () => {
    const day = dayOf('the one i missed at 9:20 was a short not a long. wrote it wrong before', ['long 8:49 8:58', 'short 10:00 10:09'])
    expect(day.is).toBe('missed short 9:20')
    expect(day.of('trade')).toEqual([])
  })
})

describe('a trade logged line by line as it went', () => {
  it.each([
    ['9:03 short 5044\n9:11 out 5038', ['9:03 to 9:11']],
    ['9:03 am short 5044\n9:11 am out 5038', ['9:03 to 9:11']],
    ['9:03 AM: in short 5044\n\n9:11 AM: out 5038. nice', ['9:03 to 9:11']],
    ['9:03 im short from 5044.\n\n9:11 out, +6 points.', ['9:03 to 9:11']],
    ['9:03 short 5044\n9:05 added 5046\n9:11 out 5038', ['9:03 to 9:11']],
    ['8:41 long 7304\n8:50 moved stop to 7306\n9:02 out 7311', ['8:41 to 9:02']],
    ['8:41 long 7304\n8:50 still in it, chop\n9:02 out 7311', ['8:41 to 9:02']],
    ['8:35 took a long at 5012. 8:52 stopped out', ['8:35 to 8:52']],
    ['9:03 bought 5044\n9:11 sold 5050\n9:40 bought 5051\n9:52 sold 5047', ['9:03 to 9:11', '9:40 to 9:52']],
    ['9:15 out of the gate i took a long 5044, stopped 5040', ['9:15 to -']]
  ])('%s', (text, times) => {
    expect(dayOf(text).times).toEqual(times)
  })
})

describe('a list under a heading', () => {
  it.each([
    ['missed trades:\n9:05 long off the london low sweep, 30 points\n9:40 short off the 5m fvg', 'missed long 9:05, missed short 9:40'],
    ['missed:\n\n9:05 long off the london low sweep\n\n9:40 short off the 5m fvg\n\n1:15 long, order block', 'missed long 9:05, missed short 9:40, missed long 13:15'],
    ['missed 2 trades today:\n9:05 long off the london low sweep\n9:40 short off the 5m fvg', 'missed long 9:05, missed short 9:40'],
    ['missed both today\n9:05 long\n9:40 short', 'missed long 9:05, missed short 9:40'],
    ['missed longs:\n9:05 off the london low\n9:40 5m fvg', 'missed long 9:05, missed long 9:40'],
    ['missed trades:\nlondon low sweep long 9:05\n5m fvg short 9:40', 'missed long 9:05, missed short 9:40'],
    ['trades today:\n9:05 long +12\n9:40 short -6\nmissed:\n10:15 long off the breaker', 'missed long 10:15, took long 9:05, took short 9:40'],
    ['Took:\n10:15 long, breaker, +12\n10:40 short, 5m fvg, -6', 'took long 10:15, took short 10:40'],
    ['trades i want today:\nlong at 5050 if we sweep the low\nshort at 5110 if we take the high', 'nothing'],
    ['missed trades: none\n9:05 long won', 'took long 9:05'],
    ['missed:\n9:05 long, ran 40\n10:15 long, took it, +12', 'missed long 9:05, took long 10:15'],
    ['passed on:\n9:05 long off the asia low', 'missed long 9:05'],
    // The eval, and no setup.
    ['Passed!\n9:05 long +12\n9:40 short +20', 'took long 9:05, took short 9:40'],
    ['PASSED\n9:05 long 5044 out 5058', 'took long 9:05']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
})

describe('which way it went after one he let go', () => {
  it.each<[string, number | null]>([
    // His way: how far it ran without him.
    ['missed the long at 9:20, went up 25 after', 25],
    ['missed the short at 9:20, sold off 25 points', 25],
    ['didnt take the short at 9:20. it squeezed 15 points first and then dropped 45', 45],
    ['didnt take the long at 9:20. it dipped 10 points and then ran 45', 45],
    ['didnt take the short at 9:20, down 25 now', 25],
    // The other way: nothing he missed.
    ['didnt take the long at 9:20, it dumped 25 points', -25],
    ['glad i skipped the long at 9:20, it dropped 25', -25],
    ['skipped the short at 9:20 and it went up 25 points', -25],
    ['passed on the short at 9:20, it ripped 25 points in my face', -25],
    ['didnt take the long at 9:20, wouldve lost 10 points', -10],
    ['skipped the short at 9:20. saved me 10 points', -10],
    ['skipped the long at 9:20, it failed', null]
  ])('%s: %s', (text, points) => {
    expect(dayOf(text).ran).toEqual([points])
  })
})

describe('one he is glad about is one he let go on purpose', () => {
  it.each<[string, string[]]>([
    ['almost took the long at 9:20, glad i didnt', ['choice']],
    ['thank god i didnt take that short', ['choice']],
    ['good thing i skipped the 9:20 long, wouldve been stopped', ['choice']],
    ['glad i passed on the 9:20 short, it squeezed 25', ['choice']],
    ['almost passed on the 9:20 long, glad i didnt', []],
    ['took the 9:20 long for 12. glad i didnt chase the second leg', []],
    ['took the 9:20 long for 12, glad i didnt sell early', []],
    ['thank god i took the 9:20 long', []]
  ])('%s', (text, why) => {
    expect(dayOf(text).why).toEqual(why)
  })
  it('and one he almost passed on is one he took', () => {
    expect(dayOf('almost passed on the long at 9:20, glad i didnt. +12').is).toBe('took long 9:20')
    expect(dayOf('almost took the long at 9:20, glad i didnt').is).toBe('missed long 9:20')
  })
})

describe('two or three told by "one was ..."', () => {
  it.each([
    ['i missed two trades today. one was the asia low sweep at 8:50 and the other one was the 10am pdh short', 'missed long 8:50, missed short 10:00'],
    ['yeah so today i missed two setups one was the london low sweep and the other one was the 10am reversal short', 'missed long -, missed short 10:00'],
    ['missed three trades today one was the 8:50 long one was the 9:20 short and the last one was the 10:15 long', 'missed long 8:50, missed short 9:20, missed long 10:15'],
    ['took two trades today. one was a long at 8:50 and the other one was a short at 9:20', 'took long 8:50, took short 9:20'],
    ['two trades today. one was the london low sweep long at 8:50, won. the other was a short, lost', 'took long 8:50, took short -'],
    // (Of the first he says no more than that it was one.)
    ['missed two setups. one was too fast. the other one was the 9:20 long', 'missed long 9:20, missed null -'],
    // The first he was in; what he says of the next one is of that.
    ['so the first trade was a long at 8:50 i got out at 8:58 for 12 points and then there was another long at 9:20 that i didnt take because i was up already', 'missed long 9:20, took long 8:50'],
    ['first trade was a short at 8:50. didnt take it', 'missed short 8:50'],
    ['first trade i saw was a short at 8:50 and i froze', 'missed short 8:50']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
  it('the time of the other one is not when he got out', () => {
    expect(dayOf('took two trades today. one was a long at 8:50 and the other one was a short at 9:20').times).toEqual(['8:50 to -', '9:20 to -'])
    expect(dayOf('shorted at 8:50, covered 9:05 and went long at 9:05').times).toEqual(['8:50 to 9:05', '9:05 to -'])
  })
})

describe('out of it, and then it ran without him', () => {
  it.each([
    ['got stopped at 8:20 on a long. the 9:20 short i missed ran 40', 'missed short 9:20, took long 8:20'],
    ['stopped at 8:20 on my short. then missed the 9:20 long', 'missed long 9:20, took short 8:20'],
    ['wouldve gotten stopped at 8:20 on that long', 'missed long 8:20'],
    ['dont get stopped at 8:20 on a long again', 'nothing'],
    ['my buddy got stopped at 8:20 on a long', 'nothing'],
    ['moved my stop to breakeven got tagged out and it ran 40 without me', 'nothing'],
    ['got wicked out at breakeven and it ran 40 without me', 'nothing'],
    ['moved my stop to breakeven on the 9:20 long, got tagged and it ran 40 without me', 'took long 9:20'],
    ['took profit too early on the 9:20 long, left 25 points on the table', 'took long 9:20'],
    ['took partials too soon on my 9:20 short and it kept going', 'took short 9:20']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
})

describe('said without a stop between', () => {
  it.each([
    // What he wishes is the next thing he says, and not how the trade went.
    ['the short it called at 9:20 ran 60 ticks wish i took it', 'missed short 9:20'],
    ['that long off the asia low went straight up lol wish i took it', 'missed long -'],
    ['took the short at 9:20, made 12 points wish i held it longer', 'took short 9:20'],
    ['green day wish i took the 9:20 long too', 'missed long 9:20'],
    // "The idea i missed" is one thing.
    ['lost one shorting at 9:20. price came all the way back so that long idea i missed worked', 'missed long -, took short 9:20'],
    ['that short call i skipped at 9:20 worked out', 'missed short 9:20'],
    // How many he missed is no count of what he took.
    ['two longs i missed today, 9:05 and 9:40', 'missed long 9:05, missed long 9:40'],
    ['the 2 shorts i skipped were 9:05 and 9:40', 'missed short 9:05, missed short 9:40'],
    ['two longs today, 9:05 and 9:40', 'took long 9:05, took long 9:40']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
  it('from one time to another is two times, and no price or distance', () => {
    const toks = (text: string) => tokenize(text, speller).filter((tok) => tok.kind !== 'word').map((tok) => (tok.kind === 'time' ? clock(tok.min) : tok.raw))
    expect(toks('clean from 8:40-10:55')).toEqual(['8:40', '-', '10:55'])
    expect(toks('clean from 840-10:55')).toEqual(['840', '-', '10:55'])
    expect(toks('8:40am–10:55am')).toEqual(['8:40', '–', '10:55'])
    // A sign before any other number stays its own.
    expect(toks('9:05 long -12')).toEqual(['9:05', '-12'])
    expect(toks('sold 5080-5090')).toEqual(['5080', '-', '5090'])
  })
})

describe('a setup told over several sentences', () => {
  it.each([
    ['stopped on the 8:50 short. after that the 9:25 long went without me', 'missed long 9:25, took short 8:50'],
    ['stopped on the 8:50 short. the real long off the gap at 9:25 i let go', 'missed long 9:25, took short 8:50'],
    ['missed a long at 9:05, swept the overnight low. lunch, went for a walk. about that long i missed. sweep of the low again. i just froze', 'missed long 9:05']
  ])('%s', (text, is) => {
    expect(dayOf(text).is).toBe(is)
  })
  it('one with no side but a distance counts', () => {
    const day = dayOf('took the first short and won. the second one i let go, went 40 points')
    expect(day.is).toBe('missed short -, took short -')
    expect(day.ran).toEqual([40])
  })
  it('what is said of it later stays with it, and what stands between does not', () => {
    expect(dayOf('missed a long at 9:05. lunch was good. that long ran 45 points').of('passed')).toEqual(['missed a long at 9:05. that long ran 45 points'])
  })
})
