/**
 * The trade journal's data contract (0.2.0). Everything the journal stores, and everything that
 * passes between the main process, the window and the pure modules, is typed here.
 *
 * Words used the same way everywhere:
 *   entry     one journal entry: ONE trade idea, or a RUN of trades logged as one (a burst of scalps).
 *   leg       one account's share of an entry (or a counted group of accounts not named yet).
 *   In / Stop / Target / Out   the four prices of a trade. "Entry" never means a price.
 *
 * Nothing is required: an entry holding only a paragraph, or only a picture, is complete.
 * Numbers are integers: prices and points in hundredths, money in cents, R in hundredths.
 */
import type { InstrumentKey } from '../risk'
import type { ChartFit } from './chart/types'

/** 'YYYY-MM-DD': a trading day on the journal's clock (New York unless changed). Sunday evening belongs to Monday. */
export type DayKey = string
/** Minutes after midnight on the journal's clock, 0 to 1439. */
export type ClockMinutes = number
/** A price or a distance in hundredths of a point (6104.25 is 610425). */
export type Hundredths = number
/** Money in cents. */
export type Cents = number
/** R in hundredths (+2.3R is 230). */
export type R100 = number

/** Offsets into the paragraph exactly as typed (UTF-16 units). */
export interface Span {
  from: number
  to: number
}

// ---------------------------------------------------------------- the trader's own lists

export type AccountKind = 'evaluation' | 'funded' | 'personal' | 'sim'
export const ACCOUNT_KINDS: readonly AccountKind[] = ['evaluation', 'funded', 'personal', 'sim']

/** Colour of an account's dot. Never teal or red: those mean gain and loss. */
export type AccountColor = 'blue' | 'violet' | 'pink' | 'amber' | 'orange' | 'gray'
export const ACCOUNT_COLORS: readonly AccountColor[] = ['blue', 'violet', 'pink', 'amber', 'orange', 'gray']

export interface Account {
  id: string
  name: string
  /** '' when not given. */
  firm: string
  kind: AccountKind
  /** Nominal size (a 50k account is 5_000_000), when given. */
  sizeCents: Cents | null
  color: AccountColor
  /** Archived accounts stay on old entries and leave the pickers. */
  archived: boolean
  /** His own words for it ("e1", "the big one"), read by the paragraph reader as its name. Missing on older configs. */
  aliases?: string[]
  /** The names this account has in the platform's files ("APEX-123456-07"): how an import knows whose trades a file holds. */
  platformIds?: string[]
}

export interface AccountGroup {
  id: string
  name: string
  /** In order. `contracts` is the usual size on that account in this group, when it has one. */
  members: Array<{ accountId: string; contracts: number | null }>
}

/** One item of a list the trader edits: a setup, a confluence, a mindset state, a mistake. */
export interface ListItem {
  id: string
  name: string
  /** "Also written as": extra words the reader matches. The name itself always counts. */
  aliases: string[]
  /** Mindset states only: words that are unmistakably a feeling (fomo, tilted). */
  strong?: string[]
  /** Archived items stay on old entries and leave the pickers; a used item is never deleted. */
  archived: boolean
}

export interface Rule {
  id: string
  /** The rule as the trader words it: "Liquidity swept first". */
  text: string
  aliases: string[]
  /** Only active rules are put on new entries. */
  active: boolean
  archived: boolean
  /** A rule the app can answer itself: from the In time and `profile.tradingWindow`, or from bias and direction. */
  auto: 'time-window' | 'with-bias' | null
}

export type WindowKind = 'session' | 'killzone' | 'macro'

/** A named stretch of the journal's clock. May cross midnight (startMin > endMin). endMin is exclusive. */
export interface TimeWindow {
  id: string
  name: string
  kind: WindowKind
  startMin: ClockMinutes
  endMin: ClockMinutes
}

/** Fixed list, smallest first. */
export const TIMEFRAMES = ['1m', '2m', '3m', '5m', '15m', '30m', '1h', '4h', 'D', 'W'] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

// ---------------------------------------------------------------- the lens and the Log's arrangement

/** Which accounts money is added over. Idea-level figures (win rate, R) need at least one leg in scope. */
export type Scope =
  | { type: 'all' }
  | { type: 'kind'; kind: AccountKind }
  | { type: 'firm'; firm: string }
  | { type: 'group'; groupId: string }
  | { type: 'accounts'; accountIds: string[] }

export type Period =
  | { type: 'all' }
  | { type: 'today' }
  | { type: 'week' }
  | { type: 'month' }
  | { type: 'last-month' }
  | { type: 'year' }
  | { type: 'range'; from: DayKey; to: DayKey }

/** Everything entries can be filtered, grouped and broken down by. */
export type Dimension =
  | 'day' | 'week' | 'month' | 'weekday' | 'hour'
  | 'setup' | 'confluence' | 'timeframe' | 'session' | 'killzone'
  | 'account' | 'market' | 'instrument' | 'direction' | 'bias'
  | 'outcome' | 'mark' | 'plan' | 'rule' | 'state' | 'mistake' | 'kind' | 'reviewed' | 'tell' | 'pictures'
  /** 'yes' | 'no': has words, a setup, a confluence, a state or a mistake. */
  | 'noted'
  /** 'yes' | 'no': he starred it. */
  | 'starred'
  /** His own name for the trade, folded (query.ts `nameKey`), so trades he named alike stand together. */
  | 'name'

export interface Filter {
  dim: Dimension
  /** Group keys as `groupKeysOf` (query.ts) gives them. An entry matches when it has any of them. */
  values: string[]
  /** true: keep the entries that do NOT match. */
  not: boolean
}

/** Set once, governs Log, Calendar (except the period), Stats and Study alike. */
export interface Lens {
  scope: Scope
  period: Period
  filters: Filter[]
  /** 'r' hides every dollar figure in the tab. */
  unit: 'money' | 'r'
}

export type SortField = 'when' | 'net' | 'r' | 'setup' | 'market' | 'plan' | 'accounts' | 'logged'
export interface SortKey {
  by: SortField
  dir: 'asc' | 'desc'
}

export type LogLayout = 'table' | 'pictures'
export type ColumnKey = 'date' | 'time' | 'market' | 'setup' | 'confluences' | 'accounts' | 'plan' | 'mind' | 'mistakes' | 'r' | 'net'

export interface Arrangement {
  group: Dimension | null
  sort: SortKey[]
  layout: LogLayout
  /** Column order by priority (the table shows as many as fit); null: the default order. */
  columns: ColumnKey[] | null
}

export interface SavedView {
  id: string
  name: string
  lens: Lens
  arrangement: Arrangement
  /** Built-in views can be hidden, not edited. */
  builtIn: boolean
}

export type TradesViewKey = 'log' | 'calendar' | 'stats' | 'study'
export type StatsPage = 'overview' | 'edge' | 'process' | 'accounts'

export interface Profile {
  /** What the journal calls the trader ('' : no name used). */
  name: string
  /** IANA zone of the journal's clock. */
  timeZone: string
  /** |R| at or under this is breakeven, in hundredths (10 = 0.10R). */
  breakevenBandR100: number
  /** "My time window" for the auto rule; null until set. */
  tradingWindow: { startMin: ClockMinutes; endMin: ClockMinutes } | null
  /**
   * "My usual stop", in points, for ES / MES and for NQ / MNQ. An imported trade whose file does not
   * tell the stop he took it with gets it as a default stop distance (dim, replaced by anything typed
   * or read), so it has an R; one that came in while none was set gets it when it is read (math.ts `riskStopOf`).
   */
  usualStop?: { sp: Hundredths | null; nq: Hundredths | null }
  /** Commission and fees for one contract, one side, per market: a trade whose file has no fees gets them from here each time its money is read (DAY.md 3). */
  feePerSide?: Partial<Record<InstrumentKey, Cents>>
  /** false or missing: the plan (his rules) is shown nowhere. */
  trackRules?: boolean
  /** The journal's clock was compared with this computer's once (DAY.md 5.11). */
  clockChecked?: boolean
  /**
   * How far around a trade his notes count with it, in minutes before the entry and after the
   * exit (notesAround.ts). Missing: 30 each side.
   */
  notesAround?: { beforeMin: number; afterMin: number }
}

/** What importing remembers (docs/trade-journal/IMPORT.md). */
export interface ImportPrefs {
  /** A group id: imported trades are also put on its other accounts, by size. null: only the file's account. */
  copyTo: string | null
  /** The clock a file's times are on when the file does not say (an IANA zone); null: this computer's. */
  zone: string | null
  /** The chart clocks that worked before, as minutes ahead of UTC, most recent first. */
  chartOffsets: number[]
  /** Files in Downloads he said "not now" to ("name|size|mtime"), newest last, at most 40. */
  dismissed: string[]
}

/** What the tab remembers between restarts. */
export interface JournalUi {
  view: TradesViewKey
  lens: Lens
  arrangement: Arrangement
  activeViewId: string | null
  calendarTint: 'money' | 'plan'
  statsPage: StatsPage
  /** The calendar showing. Missing: Eval. Never written as 'eval'. */
  book?: 'funded'
}

/** Stored as one settings row ('journal'); travels in backups. */
export interface JournalConfig {
  version: 1
  profile: Profile
  accounts: Account[]
  groups: AccountGroup[]
  rules: Rule[]
  setups: ListItem[]
  confluences: ListItem[]
  states: ListItem[]
  mistakes: ListItem[]
  windows: TimeWindow[]
  views: SavedView[]
  ui: JournalUi
  /** Missing until he imports for the first time. */
  importing?: ImportPrefs
}

// ---------------------------------------------------------------- an entry

/** 'day' is a trading day's own record (DAY.md 3): never a trade, kept out of every list and figure. */
export type EntryKind = 'trade' | 'run' | 'day'
/**
 * The two calendars (book.ts): Eval or Funded. A trade he types is in the one he made it in. A trade from
 * a file is ONE trade, and each account's part of it is in the calendar of that account's kind when it came
 * in (`Leg.book`): it stands in every calendar one of its parts is in, and each counts only its own parts.
 */
export type Book = 'eval' | 'funded'
export type Direction = 'long' | 'short'
export type Bias = 'bullish' | 'bearish' | 'neutral'
export type Outcome = 'win' | 'loss' | 'breakeven'
export type Phase = 'before' | 'during' | 'after'
export type ShotRole = 'htf' | 'before' | 'entry' | 'exit' | 'after' | 'morning' | 'chart'
/** The roles a trade's picture can have, in the order they are offered. */
export const SHOT_ROLES: readonly ShotRole[] = ['htf', 'before', 'entry', 'exit', 'after']
/** The roles of a day record's pictures: before the open, and the day's chart. */
export const DAY_SHOT_ROLES: readonly ShotRole[] = ['morning', 'chart']
/** Shown as: followed / not this time / did not apply. null: not answered (unknown, never counted as broken). */
export type RuleAnswer = 'followed' | 'broken' | 'na'

/** The single-valued fields of an entry. */
export type ScalarField =
  | 'kind' | 'missed' | 'day' | 'entryMin' | 'exitMin' | 'window'
  | 'instrument' | 'direction' | 'bias' | 'session' | 'setup'
  | 'entryPrice' | 'stopPrice' | 'targetPrice' | 'exitPrice' | 'stopDistance' | 'resultPoints'
  | 'outcome' | 'r' | 'risk' | 'contracts' | 'tradeCount' | 'winners' | 'losers' | 'breakevens'

/**
 * Where a value came from when the trader did not set it by hand.
 *   words     read from the paragraph; `key` is the reader's suggestion key (its words are in `reader.spans[key]`).
 *   default   carried over or worked out by the app (today, the log time, last time's accounts): shown dim,
 *             replaced by anything read or typed, and left out of hour and session figures when it is a time.
 * A field with no origin is empty or was set by hand; the reader never overwrites a hand-set value.
 */
export type Origin = { from: 'words'; key: string } | { from: 'default' }

export interface EntryTimeframe {
  id: Timeframe
  origin?: Origin
}

export interface EntryConfluence {
  /** A `JournalConfig.confluences` id. */
  id: string
  /** The timeframe said with it ("5m FVG"), when one was. */
  tf: Timeframe | null
  origin?: Origin
}

export interface EntryState {
  /** A `JournalConfig.states` id. */
  id: string
  /** When it was felt; null: not said. */
  phase: Phase | null
  origin?: Origin
}

export interface EntryMistake {
  /** A `JournalConfig.mistakes` id. */
  id: string
  origin?: Origin
}

/** A rule as it stood when the entry was made: later edits to the list never rewrite an old "5 of 6". */
export interface EntryRule {
  ruleId: string
  text: string
  answer: RuleAnswer | null
  origin?: Origin
}

export interface Leg {
  id: string
  /** A named account, or null when `unnamed` is set. Exactly one of the two is set. */
  accountId: string | null
  /** Accounts that are counted but not named yet ("across all 3 accounts", "on 2 evals"). */
  unnamed: { count: number; kind: AccountKind | null; firm: string | null } | null
  /** Contracts on each account of this leg; null: the entry's `contracts`. */
  contracts: number | null
  /** The contract on this leg when it differs from the entry's (minis here, micros there); null: the entry's. */
  instrument: InstrumentKey | null
  status: 'taken' | 'skipped' | 'copier-missed'
  /**
   * Net result of the whole leg (all its accounts together) when typed, read, or shared out of a
   * total; null: worked out from the prices (math.ts), or unknown.
   */
  netCents: Cents | null
  /**
   * 'split': shared out of a total by size, shown as such until typed over.
   * 'file': what the platform's file says this account made on this trade (its fills add up to it),
   * less `feesCents`. The fills' own sum is always `netCents` + `feesCents` (math.ts `fileGross`).
   */
  netFrom: 'typed' | 'split' | 'file' | null
  /** Fees of the whole leg; null: unknown (results then read "before fees"). Never assumed zero. */
  feesCents: Cents | null
  /**
   * Where an imported leg's fees are from: the platform's file, or his fee per side
   * (Profile.feePerSide). Missing: typed or unknown. What 'setting' wrote down is only what the fee
   * was that day: the money is always worked out with the fee as it is set now (math.ts `legNet`).
   */
  feesFrom?: 'file' | 'setting'
  /** On a leg from a file, when it is not twice the size: every contract bought and sold on this trade, which is what a fee is paid on (he added to it on the way). */
  sides?: number
  /** This account's part is in the Funded calendar, on a trade that has parts in Eval (book.ts `legBook`). Missing: it is where its trade's own `book` says. */
  book?: 'funded'
  origin?: Origin
}

export interface Shot {
  id: string
  attachmentId: string
  role: ShotRole
  caption: string
  width: number | null
  height: number | null
  /** How the picture's pixels map to prices and moments (IMPORT.md 4), when it is a chart that was read or set by hand. */
  chart?: ChartFit | null
}

/** A day record's own notes (DAY.md 3). */
export interface DayNotes {
  /** Before the open: his plan or bias, free text. */
  morning: string
  /** Every write-up of the day exactly as typed, oldest first. Never edited by the journal. */
  writeUps: Array<{ id: string; at: number; text: string }>
}

export type HeadingKey = 'saw' | 'why' | 'happened' | 'felt' | 'lesson' | 'also'

/** The paragraph tidied and sorted under headings. Always rebuilt from `rawText`, never edited itself. */
export interface WriteUp {
  tidy: string
  /** One section with a null heading when the sentences cannot be told apart. */
  sections: Array<{ heading: HeadingKey | null; sentences: string[] }>
  wordsFixed: number
}

/** What the paragraph reader has done on this entry, so a second reading is stable. */
export interface ReaderRecord {
  /** Keys of the suggestions whose values are in the fields now. */
  applied: string[]
  /** Keys the trader turned down: never offered again on this entry. */
  dismissed: string[]
  /** The words behind each applied key at the last reading. */
  spans: Record<string, Span[]>
}

export interface Review {
  /** When the entry was last gone through in Study; null: not looked at yet. */
  lookedAt: number | null
  takeAgain: 'yes' | 'change' | 'no' | null
  /** Starred as a model example of its setup. */
  model: boolean
  /** One line added in Study. */
  lesson: string
}

export interface EntryData {
  /** true while the entry is still the unsent text of the box: kept out of every view and figure. */
  draft: boolean
  kind: EntryKind
  /** Seen but not taken: studied like the rest, kept out of every money, win-rate and R figure. */
  missed: boolean

  // when
  day: DayKey
  /** When it was logged (the window's clock, ms). */
  loggedAt: number
  /** Time in and out (a trade), on the journal's clock. */
  entryMin: ClockMinutes | null
  exitMin: ClockMinutes | null
  /** A run's time window. */
  windowStartMin: ClockMinutes | null
  windowEndMin: ClockMinutes | null

  // the idea
  instrument: InstrumentKey | null
  direction: Direction | null
  bias: Bias | null
  /** A `TimeWindow` id of kind 'session' when said in words; otherwise worked out from the In time (time.ts). */
  session: string | null
  /** A `JournalConfig.setups` id. */
  setup: string | null
  timeframes: EntryTimeframe[]
  confluences: EntryConfluence[]

  // prices
  entryPrice: Hundredths | null
  stopPrice: Hundredths | null
  targetPrice: Hundredths | null
  exitPrice: Hundredths | null
  /** "10 pt stop", when no stop price is known. */
  stopDistance: Hundredths | null
  /** "+22 points", when no In and Out are known. Signed. */
  resultPoints: Hundredths | null

  // result
  /** Typed or read; otherwise worked out (math.ts `outcomeOf`). */
  outcome: Outcome | null
  /** Typed or read; otherwise worked out from In, Stop and Out. */
  r: R100 | null
  /** "risked 150", per account. */
  riskCents: Cents | null
  /** Contracts per account (per trade, in a run). Legs may differ. */
  contracts: number | null
  legs: Leg[]

  // a run
  tradeCountMin: number | null
  tradeCountMax: number | null
  winners: number | null
  losers: number | null
  breakevens: number | null

  // process and mind
  rules: EntryRule[]
  mistakes: EntryMistake[]
  states: EntryState[]

  // words and pictures
  /** The paragraph exactly as typed. */
  rawText: string
  writeUp: WriteUp | null
  shots: Shot[]
  /** Notes this entry is linked with. (A day's session log is linked by its date; nothing is stored.) */
  noteIds: string[]

  review: Review
  reader: ReaderRecord
  /** Origins of the single-valued fields. */
  origins: Partial<Record<ScalarField, Origin>>
  /** Set when the entry's numbers came from the platform's file; missing or null otherwise. */
  imported?: ImportMark | null
  /**
   * Set when Q kept the entry from his words alone: the record of when and how he told Q, kept
   * after a file brings its numbers too. It is not what makes an entry said only: any trade from
   * his words that no file has confirmed is (math.ts `isSaidOnly`), typed in the journal or told to Q.
   */
  said?: SaidMark | null
  /** When he starred it (ms); missing or null: not starred. */
  starredAt?: number | null
  /** A few words of his naming the trade (at most 80 characters). */
  label?: string
  /** On a day record only. */
  dayNotes?: DayNotes | null
  /**
   * In the Funded calendar (book.ts). Missing: Eval (everything from before the calendars). Never
   * written as 'eval'. On trades, runs and day pages; the box's draft has none until it is sent.
   */
  book?: 'funded'
}

/**
 * An entry whose numbers a platform's file supplied (docs/trade-journal/IMPORT.md). Those numbers
 * carry no origin: they are facts, and the paragraph reader never overwrites a value without one.
 */
export interface ImportMark {
  source: 'tradovate' | 'tradesyncer'
  /** When a file last supplied it (ms). */
  at: number
  /** The contract as the file names it ("MESZ6"). */
  contract: string
  /**
   * One per account whose own file supplied this trade. `key` names the trade in that account's
   * files, the same on every import: account | contract root | direction | the second it opened.
   */
  trades: Array<{ account: string; key: string }>
  /** The trade's own moments from the file (ms UTC): exact where entryMin and exitMin are whole minutes. */
  tIn: number
  tOut: number | null
  /**
   * There only when the file shows that he moved his stop: the level it had first (null: the file no
   * longer tells it), and the one it had at the end. Only the first is a stop he took the trade with,
   * so only the first ever becomes `stopPrice`: the last is no risk of his, and no R comes from it.
   */
  stopMoved?: { first: Hundredths | null; last?: Hundredths | null }
  /** There only in Trash: an import he took back (Undo) put it there, he did not throw it away. The same file again brings it as new. */
  undone?: true
}

/**
 * A trade he reported to Q, by voice or typed ("Log a trade. Long MES after the London low
 * sweep"). His words are not a fill: only a platform's file confirms that a trade was taken.
 */
export interface SaidMark {
  /** When Q kept it (ms, the window's clock). */
  at: number
  /** How he told Q. */
  via: 'voice' | 'typed'
}

/** A stored entry. */
export interface Entry {
  id: string
  revision: number
  createdAt: number
  updatedAt: number
  /** null while live. */
  deletedAt: number | null
  data: EntryData
}

// ---------------------------------------------------------------- between window and main

export interface JournalSnapshot {
  /** Live entries, drafts included. */
  entries: Entry[]
  config: JournalConfig
}

export interface CreateEntryInput {
  /** Made in the window (crypto.randomUUID()). */
  id: string
  data: EntryData
}

export interface SaveEntryInput {
  id: string
  expectedRevision: number
  data: EntryData
}

export type SaveEntryResult =
  | { status: 'ok'; entry: Entry }
  | { status: 'stale'; current: Entry }
  | { status: 'missing' }

export interface SaveConfigResult {
  /** The config as stored after sanitising. */
  config: JournalConfig
  /** Accounts the request tried to remove while entries still use them: they were kept. */
  keptAccountIds: string[]
}
