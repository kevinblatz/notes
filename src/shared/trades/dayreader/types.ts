/**
 * The day reader's contract (docs/trade-journal/DAY.md 4.2): one write-up of a day becomes pieces,
 * each belonging to one trade or to the day. Offsets are into the write-up exactly as typed
 * (UTF-16 units); a piece's text is never reworded.
 */
import type { InstrumentKey } from '../../risk'
import type { Speller } from '../../spelling'
import type { ClockMinutes, DayKey, Direction, Entry, EntryData, Hundredths, JournalConfig, Outcome } from '../types'

/** A trade the journal already has that day (from a file, or typed), as the reader needs it. */
export interface DayTrade {
  id: string
  /** ms UTC. */
  tIn: number | null
  tOut: number | null
  direction: Direction | null
  contracts: number | null
  entry: Hundredths | null
  exit: Hundredths | null
  outcome: 'win' | 'loss' | 'breakeven' | null
  hasWords: boolean
}

export interface DayContext {
  day: DayKey
  /** The journal's clock. */
  zone: string
  /** Clocks he may be writing in, minutes ahead of UTC, most likely first. */
  offsets: readonly number[]
  /** The market when the words do not say. */
  instrument: InstrumentKey | null
  config: JournalConfig
  /** The app's corrector, when it has loaded: a word it knows is never read as a typo of another. */
  speller?: Speller | null
}

export type PieceWhy = 'ordinal' | 'time' | 'price' | 'side' | 'size' | 'cue' | 'order' | 'carry'

export interface DayPiece {
  /** Of the write-up as typed, in order. */
  spans: Array<{ start: number; end: number }>
  /** Those spans joined by one space; never reworded. */
  text: string
  to: { type: 'trade'; id: string } | { type: 'new'; index: number } | { type: 'day' }
  why: PieceWhy[]
  sure: boolean
}

/** A trade read from the words alone. Times on the journal's clock. */
export interface WordTrade {
  /** Its place in `DayReading.made`. */
  index: number
  direction: Direction | null
  contracts: number | null
  entry: Hundredths | null
  exit: Hundredths | null
  entryMin: ClockMinutes | null
  exitMin: ClockMinutes | null
  /** Only when said ("for a loss"); otherwise the numbers tell. */
  outcome: Outcome | null
}

export interface DayReading {
  /** In the order written. A trade has one piece (several spans when he came back to it); the day has one per stretch. */
  pieces: DayPiece[]
  made: WordTrade[]
  /** The clock his times are on (minutes ahead of UTC), when the known trades tell it. */
  clock: number | null
  /** Known trades the write-up never speaks of. */
  silent: string[]
}

export type MarkKind = 'confluence' | 'setup' | 'state' | 'mistake' | 'why'
export interface TextMark {
  start: number
  end: number
  kind: MarkKind
  /** The list item's id; null for 'why'. */
  id: string | null
}

export interface DayPlanInput {
  /** The day's entries (trades the reading names by id are looked up here). */
  entries: readonly Entry[]
  dayRecord: Entry | null
  config: JournalConfig
  /** The context the reading was made with: the day, the clock and the market of a trade made from words. */
  context: DayContext
  /** The entry these words are split from (an old run): its accounts go onto the trades made, when the day has no other trade's. */
  accountsFrom?: Entry | null
}

export interface DayPlanOptions {
  now: number
  newId: () => string
  /** The app's corrector for the one-trade reader; null or missing: typos are read as typed. */
  speller?: Speller | null
}

/**
 * What a reading asks of the journal, ready for one batch: `create` and `update` go to the store
 * as they are ({ id, recipe } takes `() => data`, or `recipe` itself to redo the step on the entry
 * as it stands then).
 */
export interface DayPlan {
  /** This exact write-up is already on the day: nothing is created or changed. */
  already: boolean
  /** New entries, final (already read by the one-trade reader): the trades made from words, then the day record when the day had none. */
  create: EntryData[]
  /** Entries that change: trades that got words, then the day record when the day had one. */
  update: Array<{ id: string; data: EntryData; recipe: (current: EntryData) => EntryData }>
  /** The day record as it will be, and its id when it exists already. */
  dayRecord: { id: string | null; data: EntryData }
  /** For the one line under the box. */
  counts: { onTrades: number; made: number; toDay: boolean; silent: number }
}
