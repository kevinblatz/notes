/**
 * A question to Q as its reader (read.ts) hands it over: what he wants, the slots he filled, and the words it
 * did not get. Every answer is made from this and from nothing else he typed.
 */
import type { Speller } from '@shared/spelling'
import type { InstrumentKey } from '@shared/risk'
import type { Sessions } from '@shared/timeWindow'
import type { Book, DayKey, Direction, JournalConfig } from '@shared/trades/types'
import type { Line } from '../saved'
import type { Clock, Days } from './when'

export type Want =
  | 'record' | 'best' | 'worst' | 'compare' | 'biggest' | 'average' | 'count' | 'hold' | 'size' | 'giveback'
  | 'recap' | 'passes' | 'habits' | 'why' | 'good' | 'rules' | 'quote' | 'seen' | 'level' | 'whatIf' | 'define'
  | 'should' | 'future' | 'feeling' | 'account' | 'act' | 'chat' | 'memory' | 'me'

/** What a question leaves in: a trade that fits every slot he filled. */
export interface Filters {
  days: Days | null
  /** Minutes of the Chicago day, [from, to). */
  clock: Clock | null
  /** 0 is Sunday: "fridays". */
  weekday: number | null
  market: InstrumentKey | null
  side: Direction | null
  /** Ids out of his lists; "ote79" and "ote705" for the fib itself, "session-hl:asia-low" for one session's own. */
  tags: string[]
  without: string[]
  /** The chart his tag is on: "5m". */
  tf: string | null
  state: string | null
  mistake: string | null
  taken: 'taken' | 'passed' | null
  order: 'first' | 'later' | 'afterLoss' | 'afterWin' | 'whenUp' | 'whenDown' | null
  /** With `order`: the second trade of the day, after two losses in a row. */
  nth: number | null
  /** That one and all after it: "past my third trade". */
  onward: true | null
  outcome: 'win' | 'loss' | 'breakeven' | null
  /** `than`: more or less than he usually trades, when he names no number. */
  size: { min: number; max: number | null; than?: 'more' | 'less' } | null
  book: Book | null
  /** `any`: he asks whether it matters. */
  sleep: { how: 'less' | 'more' | 'hours' | 'any'; hours: number | null } | null
  /** How it ended: at his stop, or at his target. */
  ended: 'stop' | 'target' | null
  /** How long he held it, in minutes, [min, max): "trades under 5 minutes". */
  held: { min: number; max: number | null } | null
  /** "Everything but Fridays", "not on MNQ": what it leaves out. */
  but: Partial<Filters> | null
}
/** All that a question can fill. An answer names the ones it goes by (answer.ts), and one it leaves out stops it. */
export type Slot = keyof Filters | 'trade' | 'last' | 'measure' | 'versus' | 'rule' | 'axis' | 'unit' | 'on' | 'about'
/**
 * What he wants to hear of them, when it is not simply how they went. `ended`: whether it got to his target, his
 * stop, or neither (of a setup he let go: how far it went); `when`: at what time he began or stopped; `streak`:
 * how many in a row; `drawdown`: from his high down; `cost`: what letting one go cost him; `lessons`, `ideas`: of
 * what he wrote, those; `factor`: what the winners made beside what the losers lost; `most`, `least`: the longest or
 * the shortest hold, the largest or the smallest size, the smallest loss.
 */
export type Measure = 'rate' | 'count' | 'points' | 'fees' | 'gross' | 'r' | 'ended' | 'when' | 'streak' | 'drawdown' | 'cost' | 'lessons' | 'ideas' | 'factor' | 'most' | 'least'
export type Axis = 'setup' | 'weekday' | 'clock' | 'side' | 'market' | 'order' | 'book' | 'mistake' | 'state'
export type Rule =
  | { kind: 'losses' | 'wins' | 'trades'; n: number }
  | { kind: 'up' | 'down'; cents: number }
  | { kind: 'wait'; minutes: number }
  | { kind: 'only' | 'never' | 'target' }

export interface Ask extends Filters {
  want: Want
  /** `when`: the time before it or after it is asked about, not the trade. `id`: the one Q named last (`its`); `step`: the one next to it. */
  trade: { minute?: number; side?: Direction; day?: DayKey; when?: 'before' | 'after'; id?: string; step?: -1 | 1 } | null
  /** "How long did I hold it": about the trade Q named last, which the answer looks up (answer.ts). */
  its: boolean
  /** "What did I trade that day", "what did I do after that", "how much did it make" after his best setup: what Q's last answer named, looked up there too. */
  back: 'day' | 'week' | 'month' | 'after' | 'it' | null
  /** "My last 5 trades"; 1 for "my last loss", and -1 for "my first loss today", counted from the start. */
  last: number | null
  /** What those last ones are of, when he asks something of them: "how many of my last 20 longs won" takes 20 longs first. Null: they are of all that he names. */
  among: Partial<Filters> | null
  measure: Measure | null
  /** Why he let them go, when he names fear or freezing: no slot, since the others are still his passes. */
  fear: 'fear' | 'froze' | null
  /** Best or worst of what: his setups when he names nothing. */
  axis: Axis | null
  /** Trades, or whole days: "best day", "how many green days". */
  unit: 'trade' | 'day' | 'week' | 'month'
  versus: [Partial<Filters>, Partial<Filters>] | null
  /** "My biggest day": that trade or that day (`unit`), by how it went. */
  on: 'best' | 'worst' | null
  /** What if he had …: with the slots, what the days would have been. */
  rule: Rule | null
  /** Words to look for in what he wrote. */
  about: string[]
  missed: string[]
  /** A missed word stands in a slot's place: no figures at all. */
  stops: boolean
  /** He says a count of Q's is off: "you said 2, I took 3". */
  doubts: boolean
  /** What went on, not how it went: "what happened between 9 and 10". */
  happened: boolean
  /** He wants to see which ones: "show me my losers this week". */
  lists: boolean
  /** What else he asks of the one trade the answer names: "and what setup was it", "and why". */
  also: 'setup' | 'why' | 'ended' | 'points' | 'fees' | 'stop' | 'order' | null
  /** His words, written out: slips mended, "whats" as "what is". */
  said: string
  carried: Slot[]
  /** His days or his clock could not be read: the line that says so. */
  problem: string | null
  then: Ask | null
  /** Asked on its own: "all time", so no days are carried over. */
  allTime: boolean
  /** Nothing told what he wants, and nothing before it did. */
  lost: boolean
}
export interface AskWorld {
  now: number
  config: JournalConfig
  speller?: Speller | null
  sessions?: Sessions
  /** The question just before this one, when it was asked in the same thread and not long ago. */
  previous?: string | Ask | null
  /** The trade Q's last answer named, by its id. */
  it?: string | null
}

/** A question that leaves nothing out. */
export const EMPTY: Filters = { days: null, clock: null, weekday: null, market: null, side: null, tags: [], without: [], tf: null, state: null, mistake: null, taken: null, order: null, nth: null, onward: null, outcome: null, size: null, book: null, sleep: null, ended: null, held: null, but: null }
export const FILTER_SLOTS = Object.keys(EMPTY) as Array<keyof Filters>
export const isSet = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== false)
const OTHERS = ['trade', 'last', 'measure', 'versus', 'rule', 'axis', 'on', 'about'] as const
/** The slots he filled. */
export const filled = (ask: Ask): Slot[] => [...[...FILTER_SLOTS, ...OTHERS].filter((slot) => isSet(ask[slot])), ...(ask.unit === 'trade' ? [] : ['unit' as const])]

/** What Q answers: words, and what can stand under them (saved.ts `Line`). */
export interface Answer extends Partial<Pick<Line, 'timeline' | 'reads' | 'entry' | 'topic' | 'research' | 'researchQuery'>> {
  text: string
  /** Nothing in his words was understood, or nothing here answers it: the one case something else may take it (coach.ts). */
  lost?: true
  /** The one thing it named, as slots: the setup that leads, the day that made the most. What "it" and "that day" are asked of next. */
  names?: Partial<Filters>
  /** The trades in its figures, by id, when they are one set of them: what "View matches" may show (coach.ts). */
  counted?: readonly string[]
}
