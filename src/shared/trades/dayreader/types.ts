/**
 * The day reader's contract (docs/trade-journal/DAY.md 4.2): one write-up of a day becomes pieces,
 * each belonging to one trade or to the day. Offsets are into the write-up exactly as typed
 * (UTF-16 units); a piece's text is never reworded.
 */
import type { Correction } from '../../reading/correction'
import type { PassWhy } from '../../reading/pass'
import type { InstrumentKey } from '../../risk'
import type { Speller } from '../../spelling'
import type { ClockMinutes, DayKey, Direction, Entry, EntryData, Hundredths, JournalConfig, Outcome, R100 } from '../types'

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
  /** Its stop, its target and its market, for a line that puts one of them right ("stop was 7299 not 7298"). */
  stop?: Hundredths | null
  target?: Hundredths | null
  market?: InstrumentKey | null
  /**
   * A setup he let go (`EntryData.missed`): no trade to the reader. It takes only words that tell the
   * same setup let go again, never an In, an Out or a result, and it is never silent.
   */
  missed?: boolean
  /** Of a setup let go: what of the market its words name (marketRead.ts: "sweep:pdh"). */
  keys?: string[]
  /** Told by his words alone, and these are they. A trade the file has says nothing here: no words of his ever take that one back. */
  said?: string
}

export interface DayContext {
  day: DayKey
  /** The journal's clock. */
  zone: string
  /** Clocks he may be writing in, minutes ahead of UTC, most likely first. */
  offsets: readonly number[]
  /** The market when the words do not say. */
  instrument: InstrumentKey | null
  /** The contract he usually trades of each family, from the trades he had by that day: whose a price is, when only the price says it. */
  usual?: Partial<Record<'ES' | 'NQ', InstrumentKey>>
  config: Pick<JournalConfig, 'states'>
  /** The app's corrector, when it has loaded: a word it knows is never read as a typo of another. */
  speller?: Speller | null
  /**
   * When each stretch of the words was written, on the journal's clock, where that is known (his notes keep it,
   * the day's box does not). Only to tell two setups let go apart, or one told twice: never the time of anything he tells.
   */
  written?: ReadonlyArray<{ from: number; to: number; minute: ClockMinutes; /** The moment itself: no trade he got into after it is told there. */ at?: number }>
}

export type PieceWhy = 'ordinal' | 'time' | 'price' | 'side' | 'size' | 'cue' | 'order' | 'carry'

export interface DayPiece {
  /** Of the write-up as typed, in order. */
  spans: Array<{ start: number; end: number }>
  /** Those spans joined by one space; never reworded. */
  text: string
  to: { type: 'trade'; id: string } | { type: 'new'; index: number } | { type: 'passed'; index: number } | { type: 'day' }
  why: PieceWhy[]
  sure: boolean
  /** What its words put right on a trade the journal has: "wrong, stop was 7299 not 7298" (reading/correction.ts). */
  fixes?: Correction[]
  /** The trade it goes to, told by his words alone, he never took: from here on it is a setup he let go. */
  letGo?: true
  /** Of a setup he let go: where he first says that he did. What stands before it in `spans` is what led up to it. */
  cue?: { start: number; end: number }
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
  /** How it went is said of it beside another ("first hit tp, second stopped"): its own words are not asked again, as the other's ending may stand in them. */
  toldApart?: true
  /** How it ended as a second reading has it, and whether that stands in the very line that tells the trade (reading/account.ts). */
  seems?: { ended: Outcome; own: boolean; words: string }
  /** What it made, when a list says it for several ("winners 2r, losers 1r"); in hundredths of R. */
  r: R100 | null
  /** Its market: told by his words or its price, or only standing in (the last one traded). Null: none, or a price that fits none of his. */
  market: { key: InstrumentKey; from: 'words' | 'default' } | null
  /** Several trades told as one ("6 trades, 4w 2l, 9:00 to 9:40"): how many, how they went, and when. Null for one trade. */
  group: { count: number; winners: number | null; losers: number | null; from: ClockMinutes | null; to: ClockMinutes | null } | null
}

/** A setup he saw and did not take (reading/pass.ts), with only what he said of it. */
export interface WordPass {
  /** Its place in `DayReading.passed`. */
  index: number
  side: Direction | null
  /** The level he had for it. */
  price: Hundredths | null
  /** On the journal's clock. */
  minute: ClockMinutes | null
  /** Null when he did not say. */
  market: InstrumentKey | null
  why: PassWhy
  /** How far he says it went without him, in points; below zero where it went the other way. Left out when he did not say. */
  after?: number
  /** One of as many as he says ("missed two longs today"), and no word more of this one: nothing tells when it was. */
  counted?: true
}

export interface DayReading {
  /** In the order written. A trade has one piece (several spans when he came back to it); the day has one per stretch. */
  pieces: DayPiece[]
  made: WordTrade[]
  /** The setups let go that the day does not have yet. */
  passed: WordPass[]
  /** The clock his times are on (minutes ahead of UTC), when the known trades tell it. */
  clock: number | null
  /** Known trades the write-up never speaks of. */
  silent: string[]
  /** Entries of his own words that go: a trade he takes back, a setup let go that he took after all. Their words stay on the day. */
  lift?: string[]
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
  /** New entries, final (already read by the one-trade reader): the trades made from words and the setups let go, then the day record when the day had none. */
  create: EntryData[]
  /** Entries that change: trades that got words, then the day record when the day had one. */
  update: Array<{ id: string; data: EntryData; recipe: (current: EntryData) => EntryData }>
  /** Entries of his own words that go, in the same step: a count whose trades the day now has one by one, their words kept on the day. Never one a file filled. */
  lift?: string[]
  /** The day record as it will be, and its id when it exists already. */
  dayRecord: { id: string | null; data: EntryData }
  /** For the one line under the box. `made`: how many trades his words made, a tally counted as the trades in it. */
  counts: { onTrades: number; made: number; passed: number; toDay: boolean; silent: number }
}
