/**
 * Lines written for these tests, in his way of typing, each with what the app must make of it. All
 * of it is invented: words, prices, times and results.
 *
 * `keeps` lists every trade and every setup he passed on, in the order told, as doors.ts `lineOf`
 * writes them ("took MES long in 7306 out 7301 lost"). The list is complete: a trade more or a value
 * more is wrong too. "…" stands for anything, where the test leaves a detail open.
 *
 * `waits` names the package of the Q upgrade that brings a reading the app does not have yet. Such a
 * line must fail until then: the day it holds, the test asks for `waits` to be taken off, and from
 * then on nothing may break it. `twins` does the same for one twin of a line (twins.ts).
 */
import type { Door } from './doors'
import type { TwinKind } from './twins'

export type Package = 'Q1' | 'Q2' | 'Q3' | 'Q7' | 'Q8' | 'Q9'
export interface Line {
  /** What it shows. */
  shows: string
  door: Door
  text: string
  keeps?: string[]
  /** Market keys a note must give, seen. An empty list: it reads nothing. */
  reads?: string[]
  /** What the day's page must give, all of it. */
  day?: string[]
  /** Words that must stand somewhere in the reading, tags, states and mistakes included. */
  has?: string[]
  /** And words that must not. */
  never?: string[]
  waits?: Package
  /** Twins of this line that do not hold yet, each with the package that brings it. */
  twins?: Partial<Record<TwinKind, Package>>
}

export const LINES: Line[] = [
  // ---- Setups he did not take: never his trade, never a fill from the next import.
  { shows: 'fear: chickened out', door: 'quick', text: 'chickened out of the long off 7308.5, pdl had only just swept', keeps: ['passed … long …'] },
  { shows: 'froze: could not press', door: 'quick', text: 'couldnt press buy on the 7316 long, sat there watching it climb', keeps: ['passed … long …'] },
  { shows: 'froze: hands', door: 'quick', text: 'hands wouldnt move on that 26240 mnq short', keeps: ['passed MNQ short …'] },
  { shows: 'doubt: talked himself out of it', door: 'quick', text: 'talked myself outta that short up at 7329.75', keeps: ['passed … short …'] },
  { shows: 'choice: a skip', door: 'quick', text: 'short at 7334 was a skip, no shift on the 1m', keeps: ['passed … short …'] },
  { shows: 'a limit that never filled', door: 'quick', text: 'limit long 7301.25 never filled, it turned 3 ticks above', keeps: ['passed … long …'] },
  { shows: 'away from the desk', door: 'quick', text: 'phone rang right when the 7312 long set up so i never got in', keeps: ['passed … long …'] },
  { shows: 'its side is kept with it', door: 'quick', text: 'passed on the 7318 long, nothing under it had been swept', keeps: ['passed … long …'] },
  { shows: 'his plainest words for it', door: 'quick', text: 'didnt take the onh short, news was 5 min out', keeps: ['passed …'] },
  { shows: 'the day box keeps it beside his trade', door: 'day', text: 'long mes 7305 at 846 out 7312.5\nthen i froze on a short at 7321, it went 14 without me', keeps: ['took MES long in 7305 out 7312.5 from 8:46 won', 'passed … short …'] },
  { shows: 'a heading reaches the next two', door: 'day', text: 'too nervous for the next two. 7298 long off the 5m gap, 7327 short off onh. then shorted 7319 at 1018 out 7311', keeps: ['passed … long …', 'passed … short …', 'took MES short in 7319 out 7311 from 10:18 won'] },
  { shows: 'a setup he passed on and a later trade near its price stay two', door: 'day', text: 'passed on the 7331 short this morning. short mes 7330.25 at 1006 out 7322', keeps: ['passed … short …', 'took MES short in 7330.25 out 7322 from 10:06 won'] },

  // ---- The same words inside a trade he did take. It stays his trade, and the import may fill it.
  { shows: 'froze in the trade', door: 'quick', text: 'long 7306, it dropped hard and i froze, stopped out 7301', keeps: ['took MES long in 7306 out 7301 lost'] },
  { shows: 'froze in the trade, in the day box', door: 'day', text: 'long mes 7306 at 851, it dropped hard and i froze, stopped out 7301', keeps: ['took MES long in 7306 out 7301 from 8:51 lost'] },
  { shows: 'could not click out', door: 'quick', text: 'couldnt click out of the 7325 short fast enough, covered 7329.5', keeps: ['took … out 7329.5 …'] },
  { shows: 'too nervous to hold', door: 'quick', text: 'too nervous to hold for the target, short 7333 out 7324.25', keeps: ['took MES short in 7333 out 7324.25 won'] },
  { shows: 'never again', door: 'quick', text: 'not taking that setup again. long 7317 out 7313.5', keeps: ['took MES long in 7317 out 7313.5 lost'] },
  { shows: 'chickened out of the rest of it', door: 'quick', text: 'long 7302 out 7309, chickened out of the runner', keeps: ['took MES long in 7302 out 7309 won'] },
  { shows: 'second guessed it and stayed in', door: 'quick', text: 'second guessed it the whole way, short 7328 out 7319.75', keeps: ['took MES short in 7328 out 7319.75 won'] },
  { shows: 'it left without him adding', door: 'quick', text: 'shorted 7323 and it left without me adding, out 7314', keeps: ['took MES short in 7323 out 7314 won'], twins: { typo: 'Q7' } },
  { shows: 'froze, then took it', door: 'quick', text: 'froze for a second then took the 7311 long, out 7318', keeps: ['took MES long … out 7318 …'] },
  { shows: 'missed the first, took the next', door: 'quick', text: 'missed the first tap, finally got the 7315 short, out 7306.5', keeps: ['took MES short … out 7306.5 …'] },

  // ---- Ratings, shares, other people, practice, jokes, corrections.
  { shows: 'a rating is no date', door: 'quick', text: 'conviction 4/5 on this one, long mes 7311 out 7318.75', keeps: ['took MES long in 7311 out 7318.75 won …'], never: [' on 2026-'] },
  { shows: 'a grade is no date', door: 'quick', text: 'grade 3/10. short mes 7324 out 7327', keeps: ['took MES short in 7324 out 7327 lost'] },
  { shows: 'a share of the size is no date', door: 'quick', text: 'short mes 7330, trimmed 2/3 at 7321, rest out 7326', keeps: ['took MES short in 7330 out 7326 won'] },
  { shows: 'a date is still a date', door: 'quick', text: 'on 12/2 i went long mes 7296 out 7303.5', keeps: ['took MES long in 7296 out 7303.5 won on 2026-12-02'] },
  { shows: 'a weekday in passing is no date', door: 'quick', text: 'monday me would have held it. long 7309 out 7314', keeps: ['took MES long in 7309 out 7314 won'] },
  { shows: 'praise beside a loss is a joke', door: 'quick', text: '10/10 discipline lol. shorted the low again, 7296 out 7301', keeps: ['took MES short … out 7301 …'], never: [' on 2026-', 'disciplined'] },
  { shows: 'a friend’s trade', door: 'quick', text: 'my buddy was long 26180 and got smoked, i stayed flat', keeps: [] },
  { shows: 'the indicator’s call', door: 'quick', text: 'indicator called a short at 7326 and it worked', keeps: [] },
  { shows: 'his trade beside a friend’s', door: 'quick', text: 'he bought 7300, i sold 7312 short and covered 7306', keeps: ['took MES short in 7312 out 7306 won'] },
  { shows: 'replay', door: 'quick', text: 'in replay i went long 7288 out 7301', keeps: [] },
  { shows: 'a wish', door: 'quick', text: 'need a green day tomorrow', keeps: [] },
  { shows: 'he lost the plot, not a trade', door: 'quick', text: 'lost the plot after lunch', keeps: [] },
  { shows: 'a correction makes no trade', door: 'quick', text: 'scratch that, thats a short not a long', keeps: [] },
  { shows: 'a corrected price makes no trade', door: 'day', text: 'wrong, the stop was 7304.5 not 7340.5', keeps: [] },
  { shows: 'what he will not do is no mistake', door: 'quick', text: 'not gonna revenge trade this one, flat for the day', keeps: [], never: ['revenge'] },

  // ---- The day box.
  { shows: 'rows, each with its own side and market', door: 'day', text: '1) 846 L 7305.25 > 7311\n2) 912 S 7322 > 7325.5\n3) 1004 S 26210 > 26174.5', keeps: ['took MES long in 7305.25 out 7311 from 8:46 won', 'took MES short in 7322 out 7325.5 from 9:12 lost', 'took MNQ short in 26210 out 26174.5 from 10:04 won'] },
  { shows: 'the market he names, after a week of the other', door: 'day', text: 'mnq today. short 26255 at 833 out 26219', keeps: ['took MNQ short in 26255 out 26219 from 8:33 won'] },
  { shows: 'words for all of them', door: 'day', text: 'all shorts on mes, 2 cons each. 7331 to 7324. then 7328.5 to 7330', keeps: ['took MES short x2 in 7331 out 7324 won', 'took MES short x2 in 7328.5 out 7330 lost'] },
  { shows: 'a tally is one entry', door: 'day', text: '5 trades, 3w 2l, +$118 between 832 and 1011', keeps: ['took … 5 trades 3 won 2 lost … from 8:32 to 10:11 …'] },
  { shows: 'lists that match, one trade each', door: 'day', text: '+95 -45 -45. in at 838 851 1003', keeps: ['took … from 8:38 won …', 'took … from 8:51 lost …', 'took … from 10:03 lost …'] },
  { shows: 'three in one breath', door: 'day', text: 'long 7303.5 out 7309, short 7318 out 7321.25, long again 7311 out 7316.5', keeps: ['took MES long in 7303.5 out 7309 won', 'took MES short in 7318 out 7321.25 lost', 'took MES long in 7311 out 7316.5 won'] },
  { shows: 'two lines, two trades', door: 'day', text: 'short mes 7327 at 902 out 7319.5\nlong mes 7314 at 940 out 7310.25', keeps: ['took MES short in 7327 out 7319.5 from 9:02 won', 'took MES long in 7314 out 7310.25 from 9:40 lost'] },
  { shows: 'the day’s total is not the trade’s', door: 'day', text: 'long mes 7306 out 7313. up 9 points on the day', keeps: ['took MES long in 7306 out 7313 won'] },

  // ---- His numbers and times.
  { shows: 'capitals, apostrophes, still open', door: 'quick', text: 'I’m long MES 7303.25 at 8:47, stop 7299, didn’t rush it', keeps: ['took MES long in 7303.25 stop 7299 from 8:47'] },
  { shows: 'told in full, from “i”', door: 'quick', text: 'i shorted mes 7327.5 off the overnight high, out 7320', keeps: ['took MES short in 7327.5 out 7320 won'] },
  { shows: 'all of it said', door: 'quick', text: 'long mes 7304 at 942 out 7311.25, 2 mes', keeps: ['took MES long x2 in 7304 out 7311.25 from 9:42 won'] },
  { shows: 'the time after his Out is the time out', door: 'quick', text: 'short mnq 26305.5 out 26268 at 914, 1 con', keeps: ['took MNQ short x1 in 26305.5 out 26268 to 9:14 won'] },
  { shows: '“hit tp” is his Out', door: 'quick', text: 'short 7326 stop 7330.25 tp 7315, hit tp', keeps: ['took MES short in 7326 out 7315 stop 7330.25 target 7315 won'], waits: 'Q7' },
  { shows: '“full stop” is his Out', door: 'quick', text: 'long mes 7309 stop 7305, full stop', keeps: ['took MES long in 7309 out 7305 stop 7305 lost'], waits: 'Q7' },
  { shows: '“same price” is his Out', door: 'quick', text: 'long 7307 stop to breakeven, stopped same price', keeps: ['took MES long in 7307 out 7307 even'], waits: 'Q7' },
  { shows: 'a bare time after @', door: 'quick', text: 'long 7312.25 @ 1026 out 7317', keeps: ['took MES long in 7312.25 out 7317 from 10:26 won'], waits: 'Q7' },
  { shows: 'quarters and halves in words', door: 'quick', text: 'short 7323 and a quarter out 7318 and a half', keeps: ['took MES short in 7323.25 out 7318.5 won'] },
  { shows: 'a short price is only offered', door: 'quick', text: 'short mes 7320 stop 48.5, out 7316', keeps: ['took MES short in 7320 out 7316 won'], waits: 'Q7' },

  // ---- The market, in his notes and on his trades.
  { shows: 'the 0.79 as a tag', door: 'quick', text: 'long 7299 at the 5m .79, out 7306', keeps: ['took MES long in 7299 out 7306 won'], has: ['ote79'], waits: 'Q8' },
  { shows: 'the 0.79', door: 'note', text: 'tapped the .79 and held', reads: ['fib:0.79'] },
  { shows: 'the 0.79 as a bare 79', door: 'note', text: 'price came right back to the 79', reads: ['fib:0.79'] },
  { shows: 'a bare 79 that held', door: 'note', text: '79 held on this 5m leg', reads: ['fib:0.79'], waits: 'Q8' },
  { shows: '79 as money', door: 'note', text: 'up 79 on the day', reads: [] },
  { shows: 'a sweep and what it left', door: 'note', text: 'onh swept, 1m fvg left behind', reads: ['sweep:level:onh', 'fvg@1m'] },
  { shows: 'a pattern under a level', door: 'note', text: '15m triple top under the overnight high', reads: ['triple-top@15m', 'level:onh'], twins: { typo: 'Q8' } },
  { shows: 'other words for a shift and a sweep', door: 'note', text: '1m structure shift once london low got raided', reads: ['mss@1m', 'sweep:level:london-low'], waits: 'Q8' },
  { shows: 'a sweep that did not come', door: 'note', text: 'asia low hasnt been swept', reads: ['level:asia-low'], never: ['sweep'] },
  { shows: 'a question sees nothing', door: 'note', text: 'was pdh taken already?', reads: [] },
  { shows: 'his exit is no sweep', door: 'note', text: 'took it off, 7314 is enough', reads: [] },
  { shows: 'a trade in a note is kept by nothing', door: 'note', text: 'long 7308 out 7313, clean one', reads: [] },

  // ---- The plan before the open.
  { shows: 'hours in full', door: 'plan', text: 'slept 7 hours. calm', day: ['slept 7', 'feels Calm'] },
  { shows: 'a bare number of hours', door: 'plan', text: 'slept 5', day: ['slept 5'], waits: 'Q9' },
  { shows: 'half an hour in words', door: 'plan', text: 'slept 6 and a half, feel ok', day: ['slept 6.5'], waits: 'Q9' },
  { shows: 'hours with no “slept”', door: 'plan', text: '7 hrs, calm', day: ['slept 7', 'feels Calm'], waits: 'Q9' },
  { shows: 'a question he sleeps on', door: 'plan', text: 'gonna sleep on the size question', day: [] },
  { shows: 'hours in a trade', door: 'plan', text: 'held one for 4 hours yesterday', day: [] },
  { shows: 'the time he got up', door: 'plan', text: 'up at 5, coffee, ready', day: [] },
  { shows: 'a bad night with no hours', door: 'plan', text: 'slept like garbage', never: ['slept'] }
]
