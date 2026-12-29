/**
 * Told or asked (src/renderer/src/q/capture/tells.ts): what he types to Q without "log" in front is kept
 * when it tells a trade he took or a setup he let go, and answered when it asks. The day box's own reader
 * says what a line tells; a question, a plan, a read of the market and another man's trade tell none.
 * Every line, price and time here is made up.
 */
import { describe, expect, it } from 'vitest'
import { newEntryData } from '../../src/shared/trades/reader/apply'
import { setByHand } from '../../src/shared/trades/reader/apply'
import { dayContextFor, dayTradesFor } from '../../src/shared/trades/dayreader'
import type { Entry } from '../../src/shared/trades/types'
import { noTradeIn, tellsTrade, toTrades, type Telling } from '../../src/renderer/src/q/capture/tells'
import { at, chicago, speller } from './ask-made'

const DAY = '2026-12-10'
const config = chicago()
const context = { ...dayContextFor(DAY, [], config, { speller }), instrument: 'MES' as const }
const judge = (line: string): Telling | null => tellsTrade(line, [], context)
/** "2 trades", "1 let go", "nothing". */
const kept = (line: string): string => {
  const told = judge(line)
  if (told?.kind !== 'new') return told ? 'more of one' : 'nothing'
  const gone = told.pieces.filter((piece) => piece.missed).length
  return [told.pieces.length - gone && `${told.pieces.length - gone} taken`, gone && `${gone} let go`].filter(Boolean).join(', ')
}

const TAKEN = [
  'long mes 6142 out 6149.5',
  'short mes 6188.25, london high swept, covered 6181',
  'shorted 6175 at 9:12, tp hit',
  'longed 6120.5 at 1003 stopped out',
  'took the mes long at 9:20, stopped',
  'went short mnq at 10:05 for +40',
  'bought 2 mes 6133, sold 6139.25',
  'sold 3 mes at 6171.5 covered at 6166',
  'in long 6128 2 micros',
  'short 6190 off the breaker stop 6194',
  '944 short 6183 out 6176.5',
  'got in at 8:52 long 6117.25, out 6125 at 9:06',
  'mnq short 21410 got stopped at 21432',
  'got long 6140 scratched it',
  'yo long mes 6144 tp hit',
  'alright so i shorted mes at 9:38 and got stopped',
  'so i got long at 6137, cut it early at 6139',
  'went short 6166 at 10:15, closed at 6158.75',
  '1 mes long 6131.75 out for breakeven',
  'lng mes 6142.5 out 6147, cut it to early',
  'shrt 6177 stoped 6181',
  'i shorted the 5m gap at 6169 and it hit my target',
  'ok q short mes 6172, out 6165.5, felt good',
  'just got stopped on a long from 6151',
  'long mnq 21388 at the open, out 21412',
  'faded the asia high at 6185 short, out 6179',
  'took the .79 long at 6126 on the 5m, tp at 6138 hit',
  'mes long 6119 from the pdl sweep, runner stopped be',
  'entered short 6181.75 at 9:47 stop 6186 hit',
  'copied the short at 6163, lost 4 points',
  'im in short mnq 21455, stop above the high',
  '6148 long, 6155.25 out',
  '10:22 mes short 6174 covered 6170 bored',
  'long 6133 2 cons, out 6131 bc i panicked',
  'took one more long at 6129 even tho i was done, stopped at 6125',
  'today i longed 6136.5 at 8:41 and closed it at 6144',
  // How it went, and no number.
  'lost one forcing a long that never set up',
  'lost on a long, forced it',
  'got stopped on a short at 9:41, pure fomo',
  'won a short off the pdh sweep'
]
const LET_GO = [
  'didnt take the 9:12 long, got scared',
  'skipped the 10:05 short, too late in the day',
  'passed on the mnq long at 21380',
  'froze on the 6150 short, never clicked',
  'sat out the short off the pdh',
  'had the 8:47 long lined up and didnt pull the trigger',
  'saw the short at 6188 and let it go',
  'missed the 9:31 long by 2 ticks',
  'never got filled on the 6122 long',
  'hesitated on the mes short at 10:20 and it ran without me',
  'i saw a long at 6127 but i stayed out',
  'didn’t take the short at 9:50, no shift',
  'chickened out of the 6170 short',
  'wanted to short 6187 but didnt take it',
  'couldnt pull the trigger on the 9:05 long',
  'let the 10:12 long go, already had 2 losses',
  'yo i skipped the 8:55 short',
  'got scared and let the long at 6124 go',
  // Said without "log", without a time or a price, and by any name.
  'missed setup was a raid on ny high then a drop to the open, 35 points',
  'missed trade was sweep of pdl then back up',
  'that long i missed ran 60 points',
  'the short i let go was off the 15m breaker',
  'the one i didnt take went 44, short off onh',
  'missed another long, swept onl',
  'also missed a short at 10:20',
  'setup i skipped today was the 5m gap long',
  'long at 9:36 worked perfect but i wasnt in it',
  'missed the long at 9:05, if it comes back ill take it'
]
const TWO = ['long 6142 out 6149, then short 6151 stopped 6155', 'short mes 6181 out 6174 and a long 6172 out 6179.5']
const ASKED = [
  'did i miss a long today?',
  'which longs did i miss',
  'what did i miss',
  'how many trades did i miss this week',
  'show me the longs i missed',
  'is a missed trade worse than a loss',
  'the long i missed',
  'how did the 9:12 long do',
  'how come i was short by 10:05',
  'did i get stopped on the 6175 short',
  'mes short ifvg',
  'my shorts after 10',
  'mnq longs',
  'what if i cut the 6142 long at 6139',
  'show me my shorts from tuesday',
  'did the long i skipped work',
  'how often was i stopped this week',
  'what happened after i shorted 6175',
  'was the 9:20 long a good idea',
  'first trade yesterday',
  'longs or shorts',
  'the 9:42 trade',
  'my last short',
  'last time i shorted mnq at the open',
  'delete the 9:26 long',
  'change the 10:05 to a short',
  'undo that',
  'have i taken a long at 6142 before?',
  'took a short at 6181 and got stopped, do i always lose those',
  'long mes 6142 or wait for the retest?',
  'my win rate on shorts after 9:30',
  'how much did i lose on the 6190 short',
  'should i short 6190 again',
  'how am i after the first one stops me out',
  'the short i passed on at 10:05',
  'when did i last take a .79 long',
  'is 6142 the low of the day',
  'wheres my stop on the 9:38 short',
  'tell me about the long at 9:20',
  'how long did i hold the 6166 short',
  'did 6188 get swept',
  'days i lost more than 2',
  'trades i cut early this month',
  'what did i write before the 9:47 short',
  'which shorts have i skipped this week',
  'were my longs any good in november',
  'remember i dont short before the open',
  'explain a breaker short',
  'compare my longs and shorts',
  'pdh sweep shorts',
  'took any longs yesterday?',
  '.79 long on the 5m',
  'biggest loss short',
  'can you log it for me later',
  'am i overtrading',
  'my 9:12 long',
  'longs under 5 minutes',
  'is it bad that i shorted at 6175 twice',
  'what if i had held my 6137 long',
  'did i follow my plan on the 9:47',
  'how did i get out of the 6142 long',
  'worst short this week',
  'any longs after two losses',
  'ok got stopped at 6181, how do i usually do after that',
  'shorts vs longs after a loss',
  'how many points was the 6120 long',
  'when are my best shorts'
]
/** Told, and no trade of his: a plan, a level, a read, another man's trade, a day without one. */
const NEITHER = [
  'looking for a short at 6190 if we sweep the high',
  'waiting for 6133 to get long',
  'pdl swept at 8:41',
  'alert at 6175',
  'my buddy shorted 6190 and covered 6171',
  'eyes on 6210',
  'want 6128 for a long',
  'if 6142 holds ill long it',
  'replay: short 6150, covered 6142',
  'no trades today',
  'gonna short 6190 tomorrow if it gets there',
  '15m gap at 6155 to 6158 still open',
  'could have shorted 6188 for 10 points',
  'es is heavy, 4h order block at 6201',
  'thinking about a long at 6122',
  'pdh and london high both at 6188',
  'feeling tired today',
  'i dont short before 9',
  '6142 6140 6142 do something',
  'chat is all long from 6120'
]

describe('what he tells Q, and what he asks it', () => {
  it('a line that tells one he took keeps that trade', () => {
    expect(TAKEN.filter((line) => kept(line) !== '1 taken').map((line) => `${line}: ${kept(line)}`)).toEqual([])
  })
  it('keeps the setup in a line that tells one he let go', () => {
    expect(LET_GO.filter((line) => kept(line) !== '1 let go').map((line) => `${line}: ${kept(line)}`)).toEqual([])
  })
  it('two trades in a line are two', () => {
    expect(TWO.map(kept)).toEqual(TWO.map(() => '2 taken'))
  })
  it('keeps nothing of a question', () => {
    expect(ASKED.length).toBeGreaterThanOrEqual(60)
    expect(TAKEN.length + LET_GO.length + TWO.length).toBeGreaterThanOrEqual(56)
    expect(ASKED.filter((line) => judge(line)).map((line) => `${line}: ${kept(line)}`)).toEqual([])
  })
  it('nor of a plan, a level, a read, another man’s trade or a day without one', () => {
    expect(NEITHER.filter((line) => judge(line)).map((line) => `${line}: ${kept(line)}`)).toEqual([])
  })
  it('a trade told with a question behind it is a trade; the question alone is none', () => {
    expect(kept('got in long 6118.25, out 6122. why didnt i wait??')).toBe('1 taken')
    expect(judge('short mes 6181 out 6174. how am i doing today?')).toMatchObject({ kind: 'new', pieces: [{ missed: false }], asked: 'how am i doing today?' })
    expect(kept('did i short 6181? i dont remember')).toBe('nothing')
  })
  it('one of another day is told too, and goes to that day’s page', () => {
    const goes = (line: string) => toTrades(line, [], config, 'eval', at(DAY, '15:30'), speller)
    expect(goes('yesterday i shorted 6175 at 9:12, tp hit')).toEqual({ words: 'i shorted 6175 at 9:12, tp hit', day: '2026-12-09', book: 'eval', asked: '' })
    expect(goes('yo q shorted mes yesterday at 9:12, stopped')).toMatchObject({ words: 'shorted mes at 9:12, stopped', day: '2026-12-09' })
    expect(goes('took the mnq long on monday at 10:05, stopped')).toMatchObject({ words: 'took the mnq long at 10:05, stopped', day: '2026-12-07' })
    expect(goes('long mes 6142 out 6149.5')).toMatchObject({ words: 'long mes 6142 out 6149.5', day: DAY })
    expect(goes('long mes 6142 out 6149.5 on my funded')).toMatchObject({ day: DAY, book: 'funded' })
    expect(goes('did i short 6175 yesterday')).toBeNull()
  })
  it('a day without a trade is known when he logs it', () => {
    const none = (line: string): boolean => noTradeIn(line, speller, config, at(DAY, '15:30'))
    expect(['no trades today', 'no trade today, just watched', 'tomorrow', 'i had no trades', 'didnt trade today', 'took no trades'].map(none)).toEqual(Array(6).fill(true))
    expect(['long mes after the sweep, felt rushed', 'felt uncertain', 'no trade on the 9:12 long, got scared', 'short 6181 out 6174, no trades after that'].map(none)).toEqual(Array(4).fill(false))
  })
  it('a setup let go that the day has gets the words, and another one is kept beside it', () => {
    let data = { ...newEntryData(at(DAY, '9:50'), config), draft: false, day: DAY, missed: true, rawText: 'missed a long at 8:41, sweep of london low' }
    data = setByHand(setByHand(data, 'direction', 'long', config), 'entryMin', 8 * 60 + 41, config)
    const entry: Entry = { id: 'the 8:41', data, revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null }
    const told = (line: string): Telling | null => tellsTrade(line, dayTradesFor([entry], DAY, config), dayContextFor(DAY, [entry], config, { speller }))
    for (const line of ['that long i missed ran 60 points', 'the long i missed at 8:41 was clean', 'the trade i missed was that london low sweep']) expect(told(line), line).toEqual({ kind: 'more', id: 'the 8:41', asked: '' })
    for (const line of ['missed another long at 9:12, swept asia low', 'missed a long at 9:12, swept asia low', 'missed a long, asia low sweep', 'missed a short at 8:44', 'also missed a long off the 1h breaker']) {
      expect(told(line), line).toMatchObject({ kind: 'new', pieces: [{ missed: true }] })
    }
    for (const line of ['did i miss a long today?', 'which longs did i miss', 'that long i missed', 'why did i miss the 8:41 long']) expect(told(line), line).toBeNull()
  })
  it('more of a trade the day has is no other one', () => {
    let data = { ...newEntryData(at(DAY, '9:50'), config), draft: false, day: DAY, rawText: 'short mes 6188 at 9:42' }
    data = setByHand(setByHand(setByHand(data, 'direction', 'short', config), 'instrument', 'MES', config), 'entryMin', 9 * 60 + 42, config)
    const entry: Entry = { id: 'the 9:42', data, revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null }
    const given = dayTradesFor([entry], DAY, config)
    const more = (line: string): Telling | null => tellsTrade(line, given, dayContextFor(DAY, [entry], config, { speller }))
    expect(['the 9:42 short got stopped', '942 short was a chase'].map(more)).toEqual([{ kind: 'more', id: 'the 9:42', asked: '' }, { kind: 'more', id: 'the 9:42', asked: '' }])
    expect(['the 9:42 short', 'how was the 9:42 short', 'delete the 9:42 short'].map(more)).toEqual([null, null, null])
    expect(more('long mes 6171 at 10:15 out 6177')).toMatchObject({ kind: 'new' })
  })
})

describe('a price that a trade of his has too', () => {
  const file = (direction: 'long' | 'short'): Entry => ({ id: 'file', createdAt: at(DAY, '10:00'), updatedAt: at(DAY, '10:00'), deletedAt: null, revision: 1, data: { ...newEntryData(at(DAY, '10:00'), config), draft: false, day: DAY, instrument: 'MES', direction, entryMin: 583, exitMin: 595, entryPrice: 614_200, exitPrice: 613_500, contracts: 1 } }) as Entry
  const told = (line: string, direction: 'long' | 'short'): Telling | null => tellsTrade(line, dayTradesFor([file(direction)], DAY, config), dayContextFor(DAY, [file(direction)], config, { speller }))
  it('never puts his short on a long', () => {
    expect(told('shorted 6135, out be', 'long')).not.toMatchObject({ kind: 'more' })
  })
  it('never puts a trade with two other ends on it', () => {
    expect(told('long 6130 out 6142, felt rushed', 'long')).not.toMatchObject({ kind: 'more' })
    expect(told('long 6142 out 6135, felt rushed', 'long')).toMatchObject({ kind: 'more', id: 'file' })
  })
  it('his words still go onto the trade when he names its time', () => {
    expect(told('got stopped on my 9:43 long, chased it', 'long')).toMatchObject({ kind: 'more', id: 'file' })
  })
})
