/**
 * The day reader's corpus: write-ups of made-up days in the trader's voice (fast, lower case,
 * typos, missing spaces after full stops), each with its truth: the trades the journal knows
 * that day (or none), where each stretch belongs, and what the trades made from words are.
 * Every price, time and sentence here is invented.
 */
import { expect } from 'vitest'
import type { InstrumentKey } from '@shared/risk'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { DayContext, DayReading, DayTrade } from '@shared/trades/dayreader'
import type { Direction, Outcome } from '@shared/trades/types'

export const CHICAGO = 'America/Chicago'
export const NEW_YORK = 'America/New_York'

/** A made trade's truth: direction, size, In, Out, time in, time out ("9:20" on the journal's clock; null: not said). */
export type MadeTruth = [Direction | null, number | null, number | null, number | null, string | null, string | null]

export interface CorpusDay {
  name: string
  text: string
  day: string
  zone: string
  offsets: number[]
  instrument: InstrumentKey | null
  trades: DayTrade[]
  /** The clock the reader must find; null when no known trade tells it. */
  clock: number | null
  /** Known trade id: phrases that must lie in its piece. */
  pieces: Record<string, string[]>
  made: MadeTruth[]
  /** Phrases of each made trade's piece, by index. */
  madePhrases?: string[][]
  /** Said outcomes of the made trades, by index, where one is said. */
  madeOutcome?: Array<Outcome | null>
  /** Phrases that go to the day. */
  day_: string[]
  /** The setups let go: which way, the level he had, and a phrase that must lie in each one's piece. */
  passed?: Array<[Direction | null, number | null, string]>
  silent: string[]
  /** Known trade ids whose piece is placed by order or fits another trade as well: not sure. */
  unsure?: string[]
  /** The market of each made trade: 'MNQ' when his words tell it, 'MNQ?' when it only stands in, null when a price fits none. */
  madeMarket?: Array<InstrumentKey | `${InstrumentKey}?` | null>
  /** Several trades told as one: how many, won, lost, from, to; null for one trade. */
  madeGroup?: Array<[number, number | null, number | null, string | null, string | null] | null>
}

/**
 * A trade the journal has. `at` is the clock the times are written on, in minutes ahead of UTC
 * (Chicago in winter: -360). Times are "H:MM" or "H:MM:SS".
 */
export function known(id: string, day: string, at: number, timeIn: string, timeOut: string | null, direction: Direction, contracts: number, entry: number, exit: number, hasWords = false): DayTrade {
  const moment = (time: string): number => {
    const [h, m, s] = time.split(':').map(Number)
    const [year, month, date] = day.split('-').map(Number)
    return Date.UTC(year!, month! - 1, date!, h!, m!, s ?? 0) - at * 60_000
  }
  const points = (exit - entry) * (direction === 'long' ? 1 : -1)
  return {
    id, tIn: moment(timeIn), tOut: timeOut === null ? null : moment(timeOut), direction, contracts,
    entry: Math.round(entry * 100), exit: Math.round(exit * 100), outcome: points > 0 ? 'win' : points < 0 ? 'loss' : 'breakeven', hasWords
  }
}

const config = defaultJournalConfig()
export const contextOf = (day: CorpusDay): DayContext => ({ day: day.day, zone: day.zone, offsets: day.offsets, instrument: day.instrument, config })

/** Every character that is not white space lies in exactly one piece; a piece's text is its spans as typed, in order. */
export function expectWhole(text: string, reading: DayReading): void {
  const count = new Array<number>(text.length).fill(0)
  for (const piece of reading.pieces) {
    expect(piece.spans.length).toBeGreaterThan(0)
    expect(piece.text).toBe(piece.spans.map((span) => text.slice(span.start, span.end)).join(' '))
    piece.spans.forEach((span, index) => {
      expect(span.end).toBeGreaterThan(span.start)
      if (index > 0) expect(span.start).toBeGreaterThan(piece.spans[index - 1]!.end)
      for (let i = span.start; i < span.end; i++) count[i]!++
    })
  }
  const wrong: number[] = []
  for (let i = 0; i < text.length; i++) if (count[i]! > 1 || (count[i] === 0 && /\S/.test(text[i]!))) wrong.push(i)
  expect(wrong).toEqual([])
  // In the order written; a trade has one piece, and so has a setup he let go.
  const starts = reading.pieces.map((piece) => piece.spans[0]!.start)
  expect(starts).toEqual([...starts].sort((a, b) => a - b))
  const owners = reading.pieces.filter((piece) => piece.to.type !== 'day').map((piece) => (piece.to.type === 'trade' ? `t:${piece.to.id}` : piece.to.type === 'new' ? `n:${piece.to.index}` : piece.to.type === 'passed' ? `p:${piece.to.index}` : ''))
  expect(new Set(owners).size).toBe(owners.length)
}

const D1 = '2026-11-17'
const D2 = '2026-11-18'
const D3 = '2026-11-19'
const D4 = '2026-11-20'
const D5 = '2026-11-23'
const D6 = '2026-11-24'
const D7 = '2026-11-25'

export const CORPUS: CorpusDay[] = [
  {
    name: 'a paragraph, every trade in the file, a line about the day at both ends',
    text:
      'slept ok but was up early. first trade 8:47 saw sweep of asia lows and a 1 min fvg so i bought 6 contracts at 6884.25, sold at 6889.50 8:52 into the 8:30 highs. then i got greedy and shorted 6 at 6891 thinking we reverse, stopped out 6893.75 at 9:01 for a loss.re entered short 9:04 at 6892.50 bc we swept the high again, this time held it and bought back 6885.25 at 9:15. after that i took a long 4 contracts 6881.75 at 9:31 and got spooked and closed at 6881.75 breakeven. last one long again 4 at 6883 9:40 after displacement, sold 6896.50 at 9:58. overall good day but need to stop the revenge entries',
    day: D1, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [
      known('a1', D1, -360, '8:47:12', '8:52:40', 'long', 6, 6884.25, 6889.5),
      known('a2', D1, -360, '8:58:03', '9:01:15', 'short', 6, 6891, 6893.75),
      known('a3', D1, -360, '9:04:30', '9:15:02', 'short', 6, 6892.5, 6885.25),
      known('a4', D1, -360, '9:31:44', '9:33:10', 'long', 4, 6881.75, 6881.75),
      known('a5', D1, -360, '9:40:05', '9:58:51', 'long', 4, 6883, 6896.5)
    ],
    clock: -360,
    pieces: {
      a1: ['first trade 8:47', 'a 1 min fvg so i bought 6 contracts at 6884.25', 'into the 8:30 highs'],
      a2: ['then i got greedy and shorted 6 at 6891', 'stopped out 6893.75 at 9:01 for a loss'],
      a3: ['re entered short 9:04 at 6892.50', 'bought back 6885.25 at 9:15'],
      a4: ['after that i took a long 4 contracts 6881.75', 'got spooked and closed at 6881.75 breakeven'],
      a5: ['last one', 'long again 4 at 6883 9:40 after displacement', 'sold 6896.50 at 9:58']
    },
    made: [], day_: ['slept ok but was up early.', 'overall good day but need to stop the revenge entries'], silent: []
  },
  {
    name: 'no file at all: one numbered line per trade, NQ prices',
    text:
      '1. 9:32 short 2 nq at 25412.50 out 25398.25 9:36 nice quick one\n2. 9:41 long 2 at 25401 stopped 25389.75 9:43, chased it\n3. 9:50 short 2 25395.50, covered 25371 at 10:04 bc we were in the 15 min fvg\n4. 10:12 long 3 contracts 25368.25 sold 25381.75 10:20 took 50 ticks and done',
    day: D2, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [['short', 2, 2541250, 2539825, '9:32', '9:36'], ['long', 2, 2540100, 2538975, '9:41', '9:43'], ['short', 2, 2539550, 2537100, '9:50', '10:04'], ['long', 3, 2536825, 2538175, '10:12', '10:20']],
    madePhrases: [['1. 9:32 short 2 nq', 'nice quick one'], ['2. 9:41 long 2 at 25401', 'chased it'], ['3. 9:50 short', 'the 15 min fvg'], ['4. 10:12 long 3 contracts', 'took 50 ticks and done']],
    day_: [], silent: []
  },
  {
    name: 'the file was cut: the first two trades are told but not in it',
    text:
      'woke up late again and rushed to the desk. First trade 8:33 right at the open, sold 5 contracts at 6712.25 and bought at 6716.00 for a loss, no plan. second trade 8:36 long 5 at 6716.50 bc of the displacement, sold 6721.75 8:41. then 8:44 i entered again long 5 contracts at 6722.00 and got stopped at 6719.25 8:46. re entered long 9:02 at 6718.50 out of the 5 min fvg, sold at 6727.00 9:11 at equal highs. yet another long 9:13 6727.50, stopped out 6725.00 at 9:14 chasing. last trade shorted 3 at 6729.75 9:25 after the sweep, bought back 6722.25 9:38.',
    day: D3, zone: CHICAGO, offsets: [-300, -360, 0], instrument: 'MES',
    trades: [
      known('c3', D3, -360, '8:44:20', '8:46:02', 'long', 5, 6722, 6719.25),
      known('c4', D3, -360, '9:02:11', '9:11:48', 'long', 5, 6718.5, 6727),
      known('c5', D3, -360, '9:13:05', '9:14:30', 'long', 5, 6727.5, 6725),
      known('c6', D3, -360, '9:25:19', '9:38:00', 'short', 3, 6729.75, 6722.25)
    ],
    clock: -360,
    pieces: {
      c3: ['then 8:44 i entered again long 5 contracts at 6722.00', 'got stopped at 6719.25 8:46'],
      c4: ['re entered long 9:02 at 6718.50', 'out of the 5 min fvg', 'at equal highs'],
      c5: ['yet another long 9:13 6727.50', 'chasing'],
      c6: ['last trade shorted 3 at 6729.75 9:25', 'bought back 6722.25 9:38']
    },
    made: [['short', 5, 671225, 671600, '8:33', null], ['long', 5, 671650, 672175, '8:36', '8:41']],
    madePhrases: [['First trade 8:33 right at the open', 'for a loss, no plan'], ['second trade 8:36 long 5 at 6716.50', 'sold 6721.75 8:41']],
    madeOutcome: ['loss', null],
    day_: ['woke up late again and rushed to the desk.'], silent: []
  },
  {
    name: 'a trade told out of order: the third before the second',
    text:
      'opened with a short 8:35 at 6951.50 4 contracts, covered 6947.25 8:39. later took a long 4 at 6944.00 9:20 off the lows and sold 6952.75 at 9:34, best trade of the day. forgot one in between, 8:50 i shorted 4 at 6949.25 and got stopped 6951.00 8:52, dumb',
    day: D4, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [
      known('d1', D4, -360, '8:35:40', '8:39:05', 'short', 4, 6951.5, 6947.25),
      known('d2', D4, -360, '8:50:10', '8:52:33', 'short', 4, 6949.25, 6951),
      known('d3', D4, -360, '9:20:02', '9:34:27', 'long', 4, 6944, 6952.75)
    ],
    clock: -360,
    pieces: {
      d1: ['opened with a short 8:35 at 6951.50 4 contracts', 'covered 6947.25 8:39'],
      d3: ['later took a long 4 at 6944.00 9:20 off the lows', 'best trade of the day'],
      d2: ['forgot one in between', '8:50 i shorted 4 at 6949.25', 'dumb']
    },
    made: [], day_: [], silent: []
  },
  {
    name: 'two trades at the same prices one minute apart, told without times',
    text: 'took a long 6 at 7021 and sold 7023.50 quick scalp. then did the exact same thing again long 6 at 7021 sold at 7023.50. after that flipped short 9:08 at 7024.25 bc of the rejection and covered 7020 at 9:12',
    day: D5, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [
      known('e1', D5, -360, '9:05:10', '9:05:50', 'long', 6, 7021, 7023.5),
      known('e2', D5, -360, '9:06:20', '9:07:30', 'long', 6, 7021, 7023.5),
      known('e3', D5, -360, '9:08:15', '9:12:40', 'short', 6, 7024.25, 7020)
    ],
    clock: -360,
    pieces: { e1: ['took a long 6 at 7021', 'quick scalp'], e2: ['then did the exact same thing again', 'sold at 7023.50'], e3: ['after that flipped short 9:08 at 7024.25', 'covered 7020 at 9:12'] },
    made: [], day_: [], silent: [], unsure: ['e1', 'e2']
  },
  {
    name: 'numbers that are no price and no time of a trade',
    text:
      'slept 5 hours. plan was to wait for the 9am highs to get taken. at 10 i was still flat. first trade 10:07 long 3 contracts at 6650.25 off the 30s fvg, wanted a 15 min candle close above 6655 but sold at 6653.00 for 11 ticks. 2 minutes later re entered long 3 at 6654, it ran 50 ticks to 6666.50 and i sold there 10:31. made about $340 on the day. 2022 model played out',
    day: D6, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', 3, 665025, 665300, '10:07', null], ['long', 3, 665400, 666650, '10:09', '10:31']],
    madePhrases: [['first trade 10:07 long 3 contracts at 6650.25', 'a 15 min candle close above 6655', 'for 11 ticks'], ['2 minutes later', 're entered long 3 at 6654', 'i sold there 10:31']],
    day_: ['slept 5 hours.', 'the 9am highs', 'at 10 i was still flat.', 'made about $340 on the day.', '2022 model played out'], silent: []
  },
  {
    name: '"trade 1:" style with no number of a trade at all: the ordinals name the known trades',
    text: 'trade 1: short off the open, rushed it and got stopped. trade 2: waited for the sweep this time, long, held to target. trade 3: revenge long right after, no reason, gave half back',
    day: D6, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [
      known('g1', D6, -360, '8:31:00', '8:33:00', 'short', 2, 6640, 6643),
      known('g2', D6, -360, '8:50:00', '9:05:00', 'long', 2, 6636.5, 6648),
      known('g3', D6, -360, '9:06:00', '9:09:00', 'long', 2, 6648.75, 6645)
    ],
    clock: null,
    pieces: { g1: ['trade 1: short off the open', 'rushed it and got stopped'], g2: ['trade 2: waited for the sweep this time', 'held to target'], g3: ['trade 3: revenge long right after', 'gave half back'] },
    made: [], day_: [], silent: []
  },
  {
    name: '"first", "second", "third" with a paragraph about the day before and a lesson after, NQ, no file',
    text:
      'today i was tired, barely slept and almost didnt trade. plan was only A+ setups in the first hour.\n\nfirst one was a short at 24885.50, 3 micros, covered 24861.25. second i went long 24858 right after the sweep of the lows but it kept dumping and i stopped out 24841.50. third was a short again 2 micros at 24836.75 out at 24810.\n\nlesson for tomorrow: one and done after a loss',
    day: D7, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [['short', 3, 2488550, 2486125, null, null], ['long', null, 2485800, 2484150, null, null], ['short', 2, 2483675, 2481000, null, null]],
    madePhrases: [['first one was a short at 24885.50', 'covered 24861.25'], ['second i went long 24858', 'i stopped out 24841.50'], ['third was a short again 2 micros', 'out at 24810.']],
    day_: ['today i was tired, barely slept and almost didnt trade.', 'plan was only A+ setups in the first hour.', 'lesson for tomorrow: one and done after a loss'], silent: []
  },
  {
    name: 'he writes Chicago times, the journal runs on New York time; the first trade is not in the file',
    text: '8:55 short 5 at 6805.75 out 6801.50 at 8:59 clean. then 9:12 long 5 at 6800.25 stopped 6797.00 9:14. 9:30 long again 5 contracts 6798.50 sold 6809.25 at 9:52',
    day: D6, zone: NEW_YORK, offsets: [-300, -360, 0], instrument: 'MES',
    trades: [known('i2', D6, -360, '9:12:31', '9:14:08', 'long', 5, 6800.25, 6797), known('i3', D6, -360, '9:30:45', '9:52:12', 'long', 5, 6798.5, 6809.25)],
    clock: -360,
    pieces: { i2: ['then 9:12 long 5 at 6800.25', 'stopped 6797.00 9:14'], i3: ['9:30', 'long again 5 contracts 6798.50', 'sold 6809.25 at 9:52'] },
    // 8:55 on his clock is 9:55 on the journal's.
    made: [['short', 5, 680575, 680150, '9:55', '9:59']],
    madePhrases: [['8:55 short 5 at 6805.75', 'clean']],
    day_: [], silent: []
  },
  {
    name: 'everything in one line with no punctuation at all, no file',
    text: 'woke up early felt good took a long 4 contracts at 6933.25 sold 6937 then shorted 4 at 6938.50 covered 6935.75 then another short 4 at 6936 got stopped 6939.25 then long 2 at 6940 held it sold 6951.75 done for the day',
    day: D1, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', 4, 693325, 693700, null, null], ['short', 4, 693850, 693575, null, null], ['short', 4, 693600, 693925, null, null], ['long', 2, 694000, 695175, null, null]],
    madePhrases: [['took a long 4 contracts at 6933.25 sold 6937'], ['then shorted 4 at 6938.50 covered 6935.75'], ['then another short 4 at 6936 got stopped 6939.25'], ['then long 2 at 6940 held it sold 6951.75']],
    day_: [], silent: []
  },
  {
    name: 'six trades in the file, he writes about two of them',
    text:
      'only want to note two today. the 9:41 short at 6772.50 was the best one, waited for the sweep and the 5 min fvg, covered 6764.25. and the last long 6761 to 6768.75 at 10:20 i sold too early bc i was scared to give it back',
    day: D2, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [
      known('k1', D2, -360, '9:31:10', '9:33:00', 'long', 4, 6779, 6776.5),
      known('k2', D2, -360, '9:35:20', '9:38:41', 'short', 4, 6775.25, 6777),
      known('k3', D2, -360, '9:41:07', '9:49:30', 'short', 4, 6772.5, 6764.25),
      known('k4', D2, -360, '9:52:00', '9:55:16', 'long', 4, 6763.5, 6762.25),
      known('k5', D2, -360, '9:58:29', '10:01:02', 'short', 4, 6765, 6766.25),
      known('k6', D2, -360, '10:05:55', '10:20:13', 'long', 4, 6761, 6768.75)
    ],
    clock: -360,
    pieces: { k3: ['the 9:41 short at 6772.50 was the best one', 'the 5 min fvg', 'covered 6764.25'], k6: ['and the last long 6761 to 6768.75 at 10:20', 'scared to give it back'] },
    made: [], day_: ['only want to note two today.'], silent: ['k1', 'k2', 'k4', 'k5']
  },
  {
    name: 'afternoon times written without pm, "on the same minute", no file',
    text: 'afternoon session. 1:15 short 3 at 6690.50 covered 6686.25 1:22. on the same minute re entered short 3 at 6686, stopped 6688.50 at 1:25pm. 2:05 long 3 at 6684.75 sold 6692 2:31',
    day: D3, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 3, 669050, 668625, '13:15', '13:22'], ['short', 3, 668600, 668850, '13:22', '13:25'], ['long', 3, 668475, 669200, '14:05', '14:31']],
    madePhrases: [['1:15 short 3 at 6690.50'], ['on the same minute', 're entered short 3 at 6686', 'stopped 6688.50 at 1:25pm'], ['2:05 long 3 at 6684.75']],
    day_: ['afternoon session.'], silent: []
  },
  {
    name: 'words for one of two equal trades, when the other already has words',
    text: 'that long at 6841.50 to 6845 i should have held, target was 6852',
    day: D4, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [known('m1', D4, -360, '9:10:00', '9:12:00', 'long', 4, 6841.5, 6845, true), known('m2', D4, -360, '9:20:00', '9:23:00', 'long', 4, 6841.5, 6845)],
    clock: null,
    pieces: { m2: ['that long at 6841.50 to 6845 i should have held', 'target was 6852'] },
    made: [], day_: [], silent: ['m1'], unsure: ['m2']
  },
  // ---------------------------------------------------------------- from attacking the reader: write-ups it first got wrong
  {
    name: 'all capitals, no price at all: the times and a side place the words',
    text: 'FIRST ONE 9:31 WAS FINE. THEN I TILTED. 9:40 REVENGE SHORT STOPPED INSTANTLY. 9:42 SHORT AGAIN STOPPED AGAIN. DONE',
    day: D7, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [known('n1', D7, -360, '9:31:05', '9:36:00', 'long', 4, 6800, 6805), known('n2', D7, -360, '9:40:10', '9:40:50', 'short', 4, 6803, 6805), known('n3', D7, -360, '9:42:01', '9:42:40', 'short', 4, 6804, 6806)],
    clock: -360,
    pieces: { n1: ['FIRST ONE 9:31 WAS FINE.'], n2: ['9:40 REVENGE SHORT STOPPED INSTANTLY.'], n3: ['9:42 SHORT AGAIN STOPPED AGAIN.', 'DONE'] },
    made: [], day_: [], silent: []
  },
  {
    name: 'a trade told from its end: stopped at one price after shorting another',
    text: 'lost on the first one, stopped at 6790.25 after shorting 6787 at 8:40. second was better, bought 6785.50 9:02 and rode it to 6799, sold there',
    day: D7, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 678700, 679025, '8:40', null], ['long', null, 678550, 679900, '9:02', null]],
    madePhrases: [['lost on the first one', 'after shorting 6787 at 8:40'], ['second was better', 'sold there']],
    madeOutcome: ['loss', null], day_: [], silent: []
  },
  {
    name: 'he comes back to a trade by its number after the last one',
    text:
      'first trade long 6750.25 at 9:35 sold 6756. second trade short 6757.50 9:41 covered 6752.25. third long 6751 10:02 stopped 6748.50.\n\nlooking back the second trade was the only one with a real setup, sweep then mss. the third was pure boredom',
    day: D5, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 675025, 675600, '9:35', null], ['short', null, 675750, 675225, '9:41', null], ['long', null, 675100, 674850, '10:02', null]],
    madePhrases: [['first trade long 6750.25 at 9:35 sold 6756.'], ['second trade short 6757.50 9:41', 'looking back the second trade was the only one with a real setup, sweep then mss.'], ['third long 6751 10:02 stopped 6748.50.', 'the third was pure boredom']],
    day_: [], silent: []
  },
  {
    name: 'a trade he only thought of taking is no trade',
    text: 'wanted to short 6890 but didnt take it. finally took a long at 6884.50 9:50, sold 6889.25. should have just shorted 6890 like i planned',
    day: D5, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 688450, 688925, '9:50', null]],
    madePhrases: [['finally took a long at 6884.50 9:50', 'should have just shorted 6890 like i planned']],
    // Kept as a setup he let go, no trade's and no longer lost among the day's words.
    day_: [], passed: [['short', 689000, 'wanted to short 6890 but didnt take it.']], silent: []
  },
  {
    name: 'three trades with no word of a new start between them, the next In at the last Out',
    text: '11:21 short 6512.25 out 6515.50 11:23 11:25 long 6515.50 out 6518 11:31 short 6518.25 out 6518.25 11:34',
    day: D4, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [known('p1', D4, -360, '11:21:03', '11:23:12', 'short', 8, 6512.25, 6515.5), known('p2', D4, -360, '11:25:04', '11:30:14', 'long', 8, 6515.5, 6518), known('p3', D4, -360, '11:31:39', '11:34:44', 'short', 8, 6518.25, 6518.25)],
    clock: -360,
    pieces: { p1: ['11:21 short 6512.25 out 6515.50 11:23'], p2: ['11:25 long 6515.50 out 6518'], p3: ['short 6518.25 out 6518.25 11:34'] },
    made: [], day_: [], silent: []
  },
  {
    name: 'a rant, three trades run together, a count of the day and a time that is tomorrow\'s plan',
    text:
      'i hate this. cant believe i did it again after saying yesterday i wouldnt. anyway. sold 3 at 6655.50 no reason no setup just bored,stopped 6658.25.then AGAIN sold 3 6657 stopped 6660.50.then again 6659.75 and finally it dropped and i covered 6651 like an idiot who got lucky. 3 trades 2 losses 1 win net basically zero. tomorrow i sit on my hands till 9:45',
    day: D3, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 3, 665550, 665825, null, null], ['short', 3, 665700, 666050, null, null], [null, null, 665975, 665100, null, null]],
    madePhrases: [['sold 3 at 6655.50 no reason no setup just bored,stopped 6658.25.'], ['then AGAIN sold 3 6657 stopped 6660.50.'], ['then again 6659.75', 'like an idiot who got lucky.']],
    day_: ['i hate this.', 'anyway.', '3 trades 2 losses 1 win net basically zero.', 'tomorrow i sit on my hands till 9:45'], silent: []
  },
  {
    name: 'words and numbers glued together, a size in letters',
    text: 'sold8 at 6471.50bought 6474.25.then long eight contracts 6473,sold6476.50',
    day: D2, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 8, 647150, 647425, null, null], ['long', 8, 647300, 647650, null, null]],
    madePhrases: [['sold8 at 6471.50bought 6474.25.'], ['then long eight contracts 6473,sold6476.50']],
    day_: [], silent: []
  },
  {
    name: 'a target that is a later trade\'s price, and a trade closed in two parts',
    text: 'long 4 at 6820, target was 6835 but i took half off at 6826 and the rest 6831.50. then short at 6835 stopped 6837.25. last long from 6831.50 to 6840 held the whole way',
    day: D1, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [known('q1', D1, -360, '9:35:00', '9:44:00', 'long', 4, 6820, 6831.5), known('q2', D1, -360, '9:50:00', '9:52:00', 'short', 4, 6835, 6837.25), known('q3', D1, -360, '10:01:00', '10:10:00', 'long', 4, 6831.5, 6840)],
    clock: null,
    pieces: { q1: ['long 4 at 6820', 'target was 6835', 'i took half off at 6826 and the rest 6831.50.'], q2: ['then short at 6835 stopped 6837.25.'], q3: ['last long from 6831.50 to 6840 held the whole way'] },
    made: [], day_: [], silent: []
  },
  {
    name: 'he writes New York times on a Chicago journal: the clock is found, a trade made from words is moved onto the journal\'s',
    text: 'first one 10:14 long 6563.75 sold 6571.25 10:22. then 10:25 short 6572.50 and it ripped on me. last one 11:02 long 3 at 6569 out 6566.50 11:05 not in the file yet',
    day: D2, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [known('r1', D2, -360, '9:14:20', '9:22:05', 'long', 3, 6563.75, 6571.25), known('r2', D2, -360, '9:25:40', '9:27:10', 'short', 3, 6572.5, 6574)],
    clock: -300,
    pieces: { r1: ['first one 10:14 long 6563.75 sold 6571.25 10:22.'], r2: ['then 10:25 short 6572.50 and it ripped on me.'] },
    made: [['long', 3, 656900, 656650, '10:02', '10:05']],
    madePhrases: [['last one 11:02 long 3 at 6569 out 6566.50 11:05 not in the file yet']],
    day_: [], silent: []
  },
  {
    name: 'how he slept and his bias first, a level said as a bias, then the trades, no file',
    text: 'slept ok, bias was long above 6650. woke up late, first trade 9:20 short 8 at 6640.75 stopped 6645.50 at 9:24 rushed it. then 9:31 long 8 6644 sold 6649.25 9:36 nice',
    day: D6, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 8, 664075, 664550, '9:20', '9:24'], ['long', 8, 664400, 664925, '9:31', '9:36']],
    madePhrases: [['first trade 9:20 short 8 at 6640.75', 'rushed it.'], ['then 9:31 long 8 6644', '9:36 nice']],
    day_: ['slept ok, bias was long above 6650.'], silent: []
  },
  {
    name: 'his bias below the open before the trades, the file holds them',
    text: 'tired today. bias short below the open 6702.50 and under the asia high. 9:40 shorted 6 at 6698.25 bought back 6690 9:47 clean, then 9:55 short again 6 at 6693.75 stopped out 6697.00 at 9:58',
    day: D6, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES',
    trades: [
      known('b1', D6, -360, '9:40:12', '9:47:30', 'short', 6, 6698.25, 6690),
      known('b2', D6, -360, '9:55:02', '9:58:40', 'short', 6, 6693.75, 6697)
    ],
    clock: -360,
    pieces: { b1: ['9:40 shorted 6 at 6698.25', 'bought back 6690 9:47 clean,'], b2: ['then 9:55 short again 6', 'stopped out 6697.00 at 9:58'] },
    made: [], day_: ['tired today.', 'bias short below the open 6702.50 and under the asia high.'], silent: []
  },
  {
    name: 'times written without their colon',
    text: 'at 930 took a short 6701.75, out at 935 6698. around 10:15ish long 6695.50 stopped 6693.25 by 1020',
    day: D6, zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 670175, 669800, '9:30', '9:35'], ['long', null, 669550, 669325, '10:15', '10:20']],
    madePhrases: [['at 930 took a short 6701.75', 'out at 935 6698.'], ['around 10:15ish long 6695.50', 'by 1020']],
    day_: [], silent: []
  },
  // ---- the day box (Q3): three days for each of its rules
  {
    name: 'market: Nasdaq prices after a week of MES are the Nasdaq’s',
    text: 'ran nasdaq again. 9:12 long 25310.25 to 25342. 9:40 short 25360.50 stopped 25371.75',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 2531025, 2534200, '9:12', null], ['short', null, 2536050, 2537175, '9:40', null]],
    madeMarket: ['MNQ', 'MNQ'], day_: ['ran nasdaq again.'], silent: []
  },
  {
    name: 'market: both in one day, one of them named and one told by its price',
    text: 'long mes 6931.25 at 8:50 sold 6938. then mnq short 25410 at 9:22 covered 25388.75. one more, short 6941 at 10:05 stopped 6943.50',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [['long', null, 693125, 693800, '8:50', null], ['short', null, 2541000, 2538875, '9:22', null], ['short', null, 694100, 694350, '10:05', null]],
    madePhrases: [['long mes 6931.25'], ['then mnq short 25410'], ['short 6941 at 10:05']],
    madeMarket: ['MES', 'MNQ', 'MES'], day_: [], silent: []
  },
  {
    name: 'market: a heading for the day counts for every trade, over the one he traded last',
    text: 'only traded mes today. shorted at 8:36 for a win, covered 8:44. then long 9:10, stopped 9:14',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [['short', null, null, null, '8:36', '8:44'], ['long', null, null, null, '9:10', '9:14']],
    madeOutcome: ['win', null], madeMarket: ['MES', 'MES'], day_: ['only traded mes today.'], silent: []
  },
  {
    name: 'market: nothing said and no price, the last one traded only stands in',
    text: 'took a short at 9:15, covered 9:21. then went long 9:40, out 9:58 for a win',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, null, null, '9:15', '9:21'], ['long', null, null, null, '9:40', '9:58']],
    madeOutcome: [null, 'win'], madeMarket: ['MES?', 'MES?'], day_: [], silent: []
  },
  {
    name: 'market: gold at a price of neither is left empty',
    text: 'went long gold 2655.50 at 9:20, out 2661 at 9:33',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, null, null, '9:20', '9:33']],
    madeMarket: [null], day_: [], silent: []
  },
  {
    name: 'rows: a time, a letter for the side, two prices, one a line',
    text: '8:41 s 6951.25 > 6944\n9:03 L 6946.50 > 6943.75\n9:37 s 6949 > 6938.25\ntook the L and moved on',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 695125, 694400, '8:41', null], ['long', null, 694650, 694375, '9:03', null], ['short', null, 694900, 693825, '9:37', null]],
    madePhrases: [['8:41 s 6951.25 > 6944'], ['9:03 L 6946.50 > 6943.75'], ['9:37 s 6949 > 6938.25']],
    madeMarket: ['MES', 'MES', 'MES'], day_: [], silent: []
  },
  {
    name: 'rows: numbered, a dash between the prices and a signed result',
    text: '1) short 6912.25 - 6905.50 +6.75\n2) long 6903.25 - 6908 +4.75\n3) short 6910 - 6911.50 -1.5',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 691225, 690550, null, null], ['long', null, 690325, 690800, null, null], ['short', null, 691000, 691150, null, null]],
    madePhrases: [['1) short', '+6.75'], ['2) long', '+4.75'], ['3) short', '-1.5']], day_: [], silent: []
  },
  {
    name: 'rows: in one breath, the times without a colon',
    text: '846 short 6930 6921.75, 902 long 6923.50 6929, 931 short 6934 6936.25',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 693000, 692175, '8:46', null], ['long', null, 692350, 692900, '9:02', null], ['short', null, 693400, 693625, '9:31', null]],
    madePhrases: [['846 short 6930'], ['902 long 6923.50'], ['931 short 6934']], day_: [], silent: []
  },
  {
    name: 'a new trade: flipped, with the first one’s way out not said',
    text: 'short 6920.50 at 8:52, flipped long 6914.25 out 6922',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 692050, null, '8:52', null], ['long', null, 691425, 692200, null, null]],
    madePhrases: [['short 6920.50 at 8:52'], ['flipped long 6914.25 out 6922']], day_: [], silent: []
  },
  {
    name: 'a new trade: what he adds is no second In, back in is a new one',
    text: 'long 6931.25, added 6928.50, out 6937. back in 6934 out 6932.75',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 693125, 693700, null, null], [null, null, 693400, 693275, null, null]],
    madePhrases: [['added 6928.50, out 6937.'], ['back in 6934 out 6932.75']], day_: [], silent: []
  },
  {
    name: 'a new trade: again, and a third time',
    text: 'short 6940.25 out 6943 for a loss. short again 6944.50 out 6947. third time 6948.25 and it worked, out 6939',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 694025, 694300, null, null], ['short', null, 694450, 694700, null, null], [null, null, 694825, 693900, null, null]],
    madePhrases: [['short 6940.25'], ['short again 6944.50'], ['third time 6948.25', 'out 6939']], day_: [], silent: []
  },
  {
    name: 'its own story: the side said first, its prices after the comma',
    text: 'first one was the short 7012 to 7004.50. for the long i only had one account on, 7001.25 to 7009',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 701200, 700450, null, null], ['long', null, 700125, 700900, null, null]],
    madePhrases: [['first one was the short'], ['for the long i only had one account on, 7001.25 to 7009']], day_: [], silent: []
  },
  {
    name: 'its own story: the time he waited for is the second trade’s',
    text: 'long 6988 at 8:52, out 6995.50. after lunch i waited til 1:10 and longed it 6990.25, rode it to 7001',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 698800, 699550, '8:52', null], ['long', null, 699025, 700100, '13:10', null]],
    madePhrases: [['long 6988 at 8:52, out 6995.50.'], ['waited til 1:10 and longed it 6990.25, rode it to 7001']], day_: [], silent: []
  },
  {
    name: 'its own story: where a gap was and where it went after are no In and no Out',
    text: 'bad short at 6984.75, stopped 6990.25 at 9:26. later the gap at 6979.50 filled and the slide to 6968 went without me',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 698475, 699025, null, '9:26']], passed: [[null, 697950, 'the slide to 6968 went without me']], day_: [], silent: []
  },
  {
    name: 'words for all: the size of both',
    text: 'short 6933 out 6927.50. long 6925 out 6930.25. 3 micros on both',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 3, 693300, 692750, null, null], ['long', 3, 692500, 693025, null, null]],
    day_: ['3 micros on both'], silent: []
  },
  {
    name: 'words for all: side, market and size said once, before the trades',
    text: 'all longs on mnq today, 2 lots each. 9:05 25120 to 25141.50. 9:48 25133 to 25121.50',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', 2, 2512000, 2514150, '9:05', null], ['long', 2, 2513300, 2512150, '9:48', null]],
    madeMarket: ['MNQ', 'MNQ'], day_: ['all longs on mnq today, 2 lots each.'], silent: []
  },
  {
    name: 'words for all: a trade that says its own size keeps it',
    text: 'short 6951 to 6946 at 8:50, 1 contract. short 6955.25 to 6949 at 9:20. long 6940 to 6944.50 at 10:02. 4 contracts on the other two',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 1, 695100, 694600, '8:50', null], ['short', 4, 695525, 694900, '9:20', null], ['long', 4, 694000, 694450, '10:02', null]],
    day_: ['4 contracts on the other two'], silent: []
  },
  {
    name: 'a tally: one entry for the lot, then a trade told by itself',
    text: 'chopped around from 9:00 to 9:45, 6 trades, 2w 4l, mes 3 lots. after that one good one, 10:12 short 6960.25 to 6948',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [[null, 3, null, null, null, null], ['short', null, 696025, 694800, '10:12', null]],
    madePhrases: [['chopped around from 9:00 to 9:45, 6 trades, 2w 4l, mes 3 lots.'], ['10:12 short 6960.25 to 6948']],
    madeGroup: [[6, 2, 4, '9:00', '9:45'], null], madeMarket: ['MES', 'MES'], day_: [], silent: []
  },
  {
    name: 'a tally: a side and a size, every one stopped',
    text: '3 longs into resistance, every one stopped, 2 contracts on mes',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [['long', 2, null, null, null, null]], madeGroup: [[3, 0, 3, null, null]], madeMarket: ['MES'], day_: [], silent: []
  },
  {
    name: 'a tally: the edges of a range are no In and no Out',
    text: '9 in 9 out between 6951 and 6957 from 9:30 to 10:15, what a mess',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [[null, null, null, null, null, null]], madeGroup: [[9, null, null, '9:30', '10:15']], madeMarket: ['MES'], day_: [], silent: []
  },
  {
    name: 'a tally of the trades he told one by one is no trade more',
    text: 'short 6933 out 6936. long 6925 out 6930.25. 2 trades, 1w 1l, whatever',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 693300, 693600, null, null], ['long', null, 692500, 693025, null, null]],
    madeGroup: [null, null], day_: ['2 trades, 1w 1l'], silent: []
  },
  {
    name: 'matching lists: what each made, when, and the side of them all',
    text: '+8 -3 -3 +12. 834 902 921 1010. all longs on mes',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MNQ', trades: [], clock: null, pieces: {},
    made: [['long', null, null, null, '8:34', null], ['long', null, null, null, '9:02', null], ['long', null, null, null, '9:21', null], ['long', null, null, null, '10:10', null]],
    madePhrases: [['+8', '834'], ['-3', '902'], ['-3', '921'], ['+12.', '1010.']],
    madeOutcome: ['win', 'loss', 'loss', 'win'], madeMarket: ['MES', 'MES', 'MES', 'MES'], day_: ['all longs on mes'], silent: []
  },
  {
    name: 'matching lists: won and lost in order, then the sides in order',
    text: 'won the first two, lost the third. short short long',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, null, null, null, null], ['short', null, null, null, null, null], ['long', null, null, null, null, null]],
    madeOutcome: ['win', 'win', 'loss'], madeMarket: ['MES?', 'MES?', 'MES?'], day_: [], silent: []
  },
  {
    name: 'matching lists: which of them hit and which did not',
    text: '4 trades today: 1st and 3rd won, 2nd and 4th lost',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [[null, null, null, null, null, null], [null, null, null, null, null, null], [null, null, null, null, null, null], [null, null, null, null, null, null]],
    madeOutcome: ['win', 'loss', 'win', 'loss'], day_: [], silent: []
  },
  {
    name: 'the day’s total is the day’s, not the last trade’s',
    text: 'long 6911 out 6917.25 at 9:02. short 6920 stopped 6922 at 9:30. so up 4.25 on the day',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 691100, 691725, null, '9:02'], ['short', null, 692000, 692200, null, '9:30']],
    day_: ['so up 4.25 on the day'], silent: []
  },
  {
    name: 'the day’s total: another account’s standing and today’s money',
    text: '9:02 long 6911 out 6917.25. still up 1100 on the bigger account. +160 today',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 691100, 691725, '9:02', null]],
    day_: ['still up 1100 on the bigger account.', '+160 today'], silent: []
  },
  {
    name: 'the day’s total: what he was up and what is left of it',
    text: 'short 6930 to 6922. long 6918 to 6915.50. peaked at +410, ended +55',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 693000, 692200, null, null], ['long', null, 691800, 691550, null, null]],
    day_: ['peaked at +410, ended +55'], silent: []
  },
  {
    name: 'pointing back: by the only side, by number, by the time',
    text: 'the short was the only clean one, waited for it. #2 i chased. the 846 one was textbook',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES',
    trades: [
      known('p1', D5, -360, '8:46:20', '8:51:00', 'long', 3, 6911, 6917),
      known('p2', D5, -360, '9:20:05', '9:24:10', 'long', 3, 6920, 6916),
      known('p3', D5, -360, '10:04:40', '10:15:00', 'short', 3, 6931, 6922)
    ],
    clock: -360,
    pieces: { p1: ['the 846 one was textbook'], p2: ['#2 i chased.'], p3: ['the short was the only clean one, waited for it.'] },
    made: [], day_: [], silent: []
  },
  {
    name: 'pointing back: to the trades he just told',
    text: 'long 6911 to 6917, then short 6920 to 6922.50. liked the long a lot. second one i forced',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 691100, 691700, null, null], ['short', null, 692000, 692250, null, null]],
    madePhrases: [['long 6911 to 6917,', 'liked the long a lot.'], ['then short 6920 to 6922.50.', 'second one i forced']], day_: [], silent: []
  },
  {
    name: 'pointing back: "the short" on a day with two is the day’s',
    text: 'the short was dumb. knew it when i clicked',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES',
    trades: [known('s1', D5, -360, '8:46', '8:51', 'short', 3, 6917, 6911), known('s2', D5, -360, '9:20', '9:24', 'short', 3, 6920, 6923)],
    clock: null, pieces: {}, made: [], day_: ['the short was dumb. knew it when i clicked'], silent: ['s1', 's2']
  },
  {
    name: 'a mood stays with the trade it is said beside, and goes no further',
    text: 'long 6911 to 6908, was pissed. made lunch and walked the dog. felt sad the whole afternoon',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 691100, 690800, null, null]],
    madePhrases: [['long 6911 to 6908, was pissed.']], day_: ['felt sad the whole afternoon'], silent: []
  },
  {
    name: 'a mood after a setup he passed on is of that',
    text: 'short 6930 to 6922. passed on the long at 6918. was scared',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 693000, 692200, null, null]],
    passed: [['long', 691800, 'was scared']], day_: [], silent: []
  },
  {
    name: 'a mood in the sentence right after a trade is of that trade',
    text: 'short 6930 to 6922 at 9:12. was calm. long 6918 to 6914 at 9:40',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 693000, 692200, '9:12', null], ['long', null, 691800, 691400, '9:40', null]],
    madePhrases: [['was calm.'], ['long 6918']], day_: [], silent: []
  },
  {
    name: 'sure: the only short of the day is evidence enough',
    text: 'loved the short. long was meh',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES',
    trades: [known('u1', D5, -360, '8:46', '8:51', 'short', 3, 6917, 6911), known('u2', D5, -360, '9:20', '9:24', 'long', 3, 6920, 6923)],
    clock: null, pieces: { u1: ['loved the short.'], u2: ['long was meh'] }, made: [], day_: [], silent: []
  },
  {
    name: 'sure: a side two trades have only goes by order',
    text: 'took a long off the open. then went long again, no reason',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES',
    trades: [known('u1', D5, -360, '8:46', '8:51', 'long', 3, 6911, 6917), known('u2', D5, -360, '9:20', '9:24', 'long', 3, 6920, 6923)],
    clock: null, pieces: { u1: ['took a long off the open.'], u2: ['then went long again, no reason'] }, made: [], day_: [], silent: [], unsure: ['u1', 'u2']
  },
  {
    name: 'sure: a price of its own is evidence, whatever else fits',
    text: 'went long 6911 at the open. then long again, no reason',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES',
    trades: [known('u1', D5, -360, '8:46', '8:51', 'long', 3, 6911, 6917), known('u2', D5, -360, '9:20', '9:24', 'long', 3, 6920, 6923)],
    clock: null, pieces: { u1: ['went long 6911 at the open.'], u2: ['then long again, no reason'] }, made: [], day_: [], silent: [], unsure: ['u2']
  },
  // ---- the same rules, said other ways
  {
    name: 'words for all: a heading, and one that holds for both told after it',
    text: 'mnq, 2 micros. 9:04 long 25212 to 25230.50. 9:51 short 25241 to 25249.25, both off the 1m',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', 2, 2521200, 2523050, '9:04', null], ['short', 2, 2524100, 2524925, '9:51', null]],
    madeMarket: ['MNQ', 'MNQ'], day_: ['mnq, 2 micros.'], silent: []
  },
  {
    name: 'words for all: a size for each market, and a trade at the same time as the one before',
    text: 'es and nq at once. nq short 25380 at 9:12 covered 25351.50. es short same time 6952 covered 6946.25. 1 nq 3 es',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 1, 2538000, 2535150, '9:12', null], ['short', 3, 695200, 694625, '9:12', null]],
    madeMarket: ['NQ', 'ES'], day_: ['es and nq at once.', '1 nq 3 es'], silent: []
  },
  {
    name: 'words for all: two shorts, the side said once, and one size for the pair',
    text: 'long 6931 to 6939, 3 lots. then two shorts, 6944 to 6937.25 and 6941 to 6943.50, both with 1 contract',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', 3, 693100, 693900, null, null], ['short', 1, 694400, 693725, null, null], ['short', 1, 694100, 694350, null, null]],
    day_: ['then two shorts,', 'both with 1 contract'], silent: []
  },
  {
    name: 'words for all: how many of each trade, in order',
    text: 'short 6931.25 to 6925 at 8:44. long 6922 to 6927 at 9:30. 3 lots, then 1, split across the accounts',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 3, 693125, 692500, '8:44', null], ['long', 1, 692200, 692700, '9:30', null]],
    day_: ['3 lots, then 1'], silent: []
  },
  {
    name: 'matching lists: the last of them told again with its prices is still the last of them',
    text: 'lost the first, won the next two. short long long. last one made my day, 6911.50 to 6930, 2 lots',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, null, null, null, null], ['long', null, null, null, null, null], ['long', 2, 691150, 693000, null, null]],
    madePhrases: [['lost the first,'], ['won the next'], ['last one made my day, 6911.50 to 6930, 2 lots']],
    madeOutcome: ['loss', 'win', 'win'], madeMarket: ['MES?', 'MES?', 'MES'], day_: [], silent: []
  },
  {
    name: 'matching lists: words about the last one, with where a gap was, are no trade more',
    text: '+6 -4 +9. 841 926 1003. all shorts. that last trade was off the 5m fvg at 6962',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, null, null, '8:41', null], ['short', null, null, null, '9:26', null], ['short', null, null, null, '10:03', null]],
    madePhrases: [['+6', '841'], ['-4', '926'], ['+9.', 'that last trade was off the 5m fvg at 6962']],
    madeOutcome: ['win', 'loss', 'win'], day_: ['all shorts.'], silent: []
  },
  {
    name: 'its own story: when a gap held is no time of his, nor is a rule he sets',
    text: 'sold 6962.50, covered 6948.25. the 1h gap overhead got tagged 9:31 and turned it. new rule, no clicks til 8:45',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 696250, 694825, null, null]], day_: ['new rule, no clicks til 8:45'], silent: []
  },
  {
    name: 'its own story: what he closed, told before where he got in, and when a target was hit',
    text: 'closed both lots at 6937, long from 6922. next short 6944 sl 6947 tp 6933, hit it 9:44',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 692200, 693700, null, null], ['short', null, 694400, null, null, '9:44']],
    day_: [], silent: []
  },
  {
    name: 'slips of the fingers in the words it goes by',
    text: 'frist shrt 6944.25 stp 6948 out 6936.50. scond one lnog 6930 to 6941. 2 lots on evreything',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', 2, 694425, 693650, null, null], ['long', 2, 693000, 694100, null, null]],
    day_: ['2 lots on evreything'], silent: []
  },
  {
    name: 'its own story: where the market went once he was out is no Out of his',
    text: 'long 6931.25 out 6939 at 9:40. 6950 at 10:15 lol. short 6944 covered 6938.50. then price went 6929',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 693125, 693900, null, '9:40'], ['short', null, 694400, 693850, null, null]],
    day_: [], silent: []
  },
  {
    name: 'its own story: what was still on, in a sentence of its own, is his Out; what he gave back is not',
    text: 'long 6931.25, half out 6935. runner 6941. next short 6944 out 6938. gave back 2 pts from 6936',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['long', null, 693125, 694100, null, null], ['short', null, 694400, 693800, null, null]],
    day_: [], silent: []
  },
  {
    name: 'a tally of another day, or of the week, makes no trade',
    text: 'took 3 longs yesterday, all stopped. the week so far is w w l. short 6944 out 6938',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 694400, 693800, null, null]],
    day_: ['took 3 longs yesterday, all stopped.', 'the week so far is w w l.'], silent: []
  },
  {
    name: 'a time after both prices is when he took it, unless he goes on to getting out',
    text: 'short 6931 > 6924.50 9:12. long 6922 to 6929 at 9:40 i sold it all. short 6935 to 6930.25, 10:15 out',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 693100, 692450, '9:12', null], ['long', null, 692200, 692900, null, '9:40'], ['short', null, 693500, 693025, null, '10:15']],
    day_: [], silent: []
  },
  {
    name: 'his levels and a plan for tomorrow make no trade beside the one he took',
    text: 'levels for today:\n6958 short\n6927 long\n\n9:12 short 6957.50 to 6948\ntomorrow: long 6927 to 6940, short 6961',
    day: D5, zone: CHICAGO, offsets: [-360], instrument: 'MES', trades: [], clock: null, pieces: {},
    made: [['short', null, 695750, 694800, '9:12', null]],
    day_: ['levels for today:', '6958 short', '6927 long', 'tomorrow: long 6927 to 6940, short 6961'], silent: []
  }
]
