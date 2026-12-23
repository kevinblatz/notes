/**
 * The contract of the import (docs/trade-journal/IMPORT.md, section 3): what a platform's file
 * holds once read, the trades its fills make, and what an import would do to the journal. The
 * window is built against these types; nothing here touches the journal.
 */
import type { InstrumentKey } from '../../risk'
import type { Account, Book, Cents, ClockMinutes, DayKey, Direction, EntryData, Hundredths } from '../types'

/** Whose export a file is: the platform's own (Tradovate) or the copier's (Tradesyncer: every account in one file). */
export type ExportSource = 'tradovate' | 'tradesyncer'

export type ReportKind = 'orders' | 'fills' | 'performance' | 'positions'

/**
 * Prices inside the import: integers of 1/10,000 of a point. Exact for every tick of the index,
 * metal and energy futures and for an average of two fills. An average of more is the nearest one:
 * its money stays exact, because the sum it came from is a whole number of ticks (build.ts `worth`).
 * A product that ticks finer than this (products.ts marks them) is left out of an import whole, and
 * said so, rather than rounded.
 */
export type Price4 = number

/** One execution, as a file gives it. */
export interface FileFill {
  /** ms UTC. */
  t: number
  /** The platform's name for the account ("APEX-000000-01"). */
  account: string
  /** The contract as the file names it ("MESZ6"). */
  contract: string
  side: 'buy' | 'sell'
  qty: number
  price: Price4
  fillId: string | null
  orderId: string | null
  /** The fees of this fill when the file gives them; null: not in the file (never assumed zero). */
  feeCents: Cents | null
  /**
   * Its place among the fills of its file when the file's own structure tells it (an entry before
   * the exit it was bracketed with): fills of one moment are put in this order before any id.
   */
  seq?: number
}

export interface FileOrder {
  id: string
  account: string
  contract: string
  side: 'buy' | 'sell'
  type: 'market' | 'limit' | 'stop' | 'stop-limit' | 'trailing-stop' | 'other'
  qty: number
  limit: Price4 | null
  stop: Price4 | null
  status: 'filled' | 'canceled' | 'rejected' | 'working' | 'expired' | 'other'
  placedAt: number | null
  filledAt: number | null
  filledQty: number
  avgFill: Price4 | null
  /** The order's own note as the file has it ("Stop Loss", "Exit"). */
  text: string
  /** A copier's file: the leader's order this one copies; null: none named (the leader's own order, or a copy the file does not link). */
  leaderId?: string | null
  /** When it was last changed (a stop that was moved), and when it was done with: filled or canceled. Missing or null: the file does not say. */
  changedAt?: number | null
  doneAt?: number | null
  /**
   * A file whose stops and targets can be tied to their trade (position.ts): an entry order of the
   * trade this one protects or closes; null: it opened a trade itself, or its trade is not in the
   * file or not certain. Missing: the file says nothing about it.
   */
  entryId?: string | null
}

/** One matched buy and sell, as the Performance and Position History reports give them. */
export interface FilePair {
  /** null when the report does not name the account (the file is then one account's). */
  account: string | null
  contract: string
  qty: number
  buy: Price4
  sell: Price4
  boughtAt: number
  soldAt: number
  /** The pair's P&L as the file states it; null when it does not. */
  pnlCents: Cents | null
}

/** A filled order that could not be read: from that moment its account's position in the contract is not known. */
export interface FileHole {
  /** Its order id; empty when that is what is missing. */
  id: string
  account: string
  contract: string
  /** ms UTC; null: the file does not say, so none of the contract's trades is sure. */
  from: number | null
  /** Its row in the file, as a spreadsheet counts them. */
  row: number
}

export interface ParsedFile {
  kind: ReportKind
  /** The file's name, for messages. */
  name: string
  /** The platform accounts named in it, in order of first appearance. */
  accounts: string[]
  fills: FileFill[]
  orders: FileOrder[]
  pairs: FilePair[]
  /** Data rows in the file (the header not counted). */
  rows: number
  /** Rows that could not be read; each is named in `warnings`. */
  skipped: number
  warnings: string[]
  /** Its times carried no zone of their own and were read on the zone given. */
  zoned: boolean
  /** Whose export it is; missing: Tradovate's. */
  source?: ExportSource
  /**
   * null: nothing in the file shows that it begins inside a trade. Otherwise the file starts in
   * the middle of a trade (an export of the latest orders only): the moment (ms UTC) from which
   * every account's orders are whole. Orders that end a trade whose entry is not in the file are
   * in `orders` and `cut.orders`, never in `fills`: they cannot become a trade.
   */
  completeFrom: number | null
  /** With `completeFrom`: the ids of the orders left out, the accounts whose they are, and the warning that says so (it is in `warnings` too). */
  cut?: { orders: string[]; accounts: string[]; warning: string } | null
  /** Accounts left out whole: the file is cut, and does not show whether they were in a trade at its start (each is named in `warnings`). */
  unclear?: string[]
  /** Filled orders that could not be read (each account's trades from then on are left out and named in `warnings`). */
  holes?: FileHole[]
  /** The zone its warnings tell times on. */
  clock?: string
}

export interface ParseFailure {
  error: 'empty' | 'not-csv' | 'unknown-columns' | 'too-large'
  /** The first line as found (cut to a readable length), so the window can show what it was given. */
  header: string
  /** With 'unknown-columns': the columns the reader needs and did not find. */
  missing?: string[]
}

/** One round trip of one account in one contract, flat to flat (or still open at the end of the file). */
export interface FileTrade {
  /** Names the trade in its account's files, the same on every import: account | root | direction | the opening second (UTC, ISO). */
  key: string
  account: string
  contract: string
  root: string
  /** One of the journal's four markets, or null. */
  instrument: InstrumentKey | null
  direction: Direction
  /** The largest position held. */
  qty: number
  tIn: number
  /** null: still open at the end of the file. */
  tOut: number | null
  /** Average over the fills that added to the position. */
  entry: Price4
  /** Average over the fills that reduced it; null while open. */
  exit: Price4 | null
  /** The trade's fills in time order (a fill that reversed the position is here with its share only). */
  fills: FileFill[]
  /** (sells − buys) × point value; null while open, and for a product whose point value is not known (unless the file states a P&L). */
  grossCents: Cents | null
  /** The fills' fees added up when every fill has one; otherwise null. */
  feesCents: Cents | null
  /** The protective stop he took the trade with (Orders report): the first one placed while it was open. Null when he moved it and the file no longer tells where it was. */
  stop: Price4 | null
  target: Price4 | null
  /** Only when the file shows that he moved his stop: the level it had first (null: the file no longer tells), and the levels his stop orders had at the end, in the order he placed them. */
  stopMoved?: { first: Price4 | null; levels: Price4[] }
  /** Which order closed it, by the order of its last closing fill. */
  exitBy: 'stop' | 'target' | 'market' | null
  warnings: string[]
  /** Whose export it came from; missing: Tradovate's. */
  source?: ExportSource
  /** A copier's file: this account is the leader the other accounts copy (their orders name its orders). */
  leader?: boolean
  /** A copier's file: the leader's orders that opened it (a copy's orders name them; its own for the leader). Two trades that share one are one copied trade. Missing: the file links none. */
  follows?: string[]
}

/** 'back': it is in Trash, and comes back with everything of his when he ticks it. */
export type ImportAction = 'new' | 'fills' | 'joins' | 'refresh' | 'same' | 'back'

export interface PlannedEntry {
  action: ImportAction
  /** The existing entry it changes or equals, in Trash with 'back'; null for a new one (the window makes its id). */
  entryId: string | null
  /** One per account whose file holds this trade. */
  trades: FileTrade[]
  day: DayKey
  /** The entry as it will be. */
  data: EntryData
  /** An existing entry's data now. */
  before: EntryData | null
  /** One line for the review list. */
  line: { minutes: ClockMinutes; market: string; direction: Direction; qty: number; entry: Hundredths; exit: Hundredths | null; grossCents: Cents | null; note: string }
}

export interface ImportPlan {
  /** In time order. */
  entries: PlannedEntry[]
  /**
   * His trades of those days that the files do not hold, on accounts they had only by default (or
   * none): they take the accounts the file's trades that day were on, in their own calendar only
   * (Eval | Funded: an evaluation is never put on a Funded trade). Written with
   * the entries, in the same step, for each day Import writes.
   */
  alongside: Array<{ entryId: string; day: DayKey; before: EntryData; data: EntryData }>
  /**
   * Counts of his ("3 trades so far, 2w 1l", dayreader) whose trades the day has one by one with these files: they go in the
   * same step, and their words stay on the day's page. Each in its own calendar (`book`), against the trades that one shows;
   * only his own words, and only with nothing else put on them (tally.ts). `back`: how many of that day's trades in Trash must
   * come back with it before the day holds as many as the count says (0: none; the count stays when he leaves them in Trash).
   */
  lifted: Array<{ entryId: string; day: DayKey; book: Book; words: string; back: number }>
  /** The platform accounts in the files, and the journal account each belongs to (through Account.platformIds); null: not known yet. */
  accounts: Array<{ name: string; accountId: string | null; trades: number }>
  days: DayKey[]
  /** `back` only when something in Trash is among them. */
  counts: Record<Exclude<ImportAction, 'back'>, number> & { back?: number }
  /** For the sheet's totals line: the files' own sum, per platform account. */
  totals: Array<{
    account: string
    trades: number
    grossCents: Cents | null
    feesCents: Cents | null
    /** Where `feesCents` is from: the file's own fees, or his fee per side (Profile.feePerSide) where the file has none. */
    feesFrom: 'file' | 'setting' | null
    wins: number
    losses: number
  }>
  warnings: string[]
  /** As ParsedFile.completeFrom, over the files given (pages of one export are read as one). */
  completeFrom: number | null
  /** The accounts whose trade the start of the files cuts off, as the files name them. Not one whose cut trade an earlier file brought: nothing is missing then. */
  cut: string[]
}

export interface PlanOptions {
  /** The moment of the import (ms): the mark's `at`, and a new entry's log time. */
  now: number
  /** Ids for the legs an import makes. */
  newId: () => string
  /**
   * Accounts the window is about to add for platform accounts the journal does not know yet
   * (each with its `platformIds`): the plan is made as if they were in the config already, so
   * every leg is on its account. Import then stores them with the entries.
   */
  accounts?: readonly Account[]
  /**
   * The calendar showing (Eval | Funded, book.ts). Missing: Eval. An account's part of a trade goes to
   * the calendar of its kind; this one is for an account whose kind says neither (his own money, sim, an
   * account with no name yet), and where his own entries are looked for first when a trade is in both.
   */
  book?: Book
  /**
   * Platform accounts he left out on the sheet, as the files name them (however they are spaced or
   * written): none of their trades is imported and no leg is put on them, and each keeps its row in
   * `accounts` and `totals`.
   */
  without?: ReadonlySet<string>
  /** False: the accounts of "Also on" (ImportPrefs.copyTo) get no leg worked out by size. `planImport` says it: they do only beside a file of one account. */
  copies?: boolean
}
