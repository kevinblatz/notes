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
  silent: string[]
  /** Known trade ids whose piece is placed by order or fits another trade as well: not sure. */
  unsure?: string[]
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
  // In the order written; a trade has one piece.
  const starts = reading.pieces.map((piece) => piece.spans[0]!.start)
  expect(starts).toEqual([...starts].sort((a, b) => a - b))
  const owners = reading.pieces.filter((piece) => piece.to.type !== 'day').map((piece) => (piece.to.type === 'trade' ? `t:${piece.to.id}` : piece.to.type === 'new' ? `n:${piece.to.index}` : ''))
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
    day_: ['wanted to short 6890 but didnt take it.'], silent: []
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
  }
]
