/**
 * The contract of the import (docs/trade-journal/IMPORT.md, section 3): what a platform's file
 * holds once read, the trades its fills make, and what an import would do to the journal. The
 * window is built against these types; nothing here touches the journal.
 */
import type { InstrumentKey } from '../../risk'
import type { Cents, ClockMinutes, DayKey, Direction, EntryData, Hundredths } from '../types'

export type ReportKind = 'orders' | 'fills' | 'performance' | 'positions'

/**
 * Prices inside the import: integers of 1/10,000 of a point. Exact for every tick of the index,
 * metal and energy futures and for an average of two fills; a product that ticks finer than this
 * (products.ts marks them) is left out of an import whole, and said so, rather than rounded.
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
}

export interface ParseFailure {
  error: 'empty' | 'not-csv' | 'unknown-columns' | 'too-large'
  /** The first line as found (cut to a readable length), so the window can show what it was given. */
  header: string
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
  /** The first protective stop placed while the trade was open (Orders report). */
  stop: Price4 | null
  target: Price4 | null
  /** Which order closed it, by the order of its last closing fill. */
  exitBy: 'stop' | 'target' | 'market' | null
  warnings: string[]
}

export type ImportAction = 'new' | 'fills' | 'joins' | 'refresh' | 'same'

export interface PlannedEntry {
  action: ImportAction
  /** The existing entry it changes or equals; null for a new one (the window makes its id). */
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
  /** The platform accounts in the files, and the journal account each belongs to (through Account.platformIds); null: not known yet. */
  accounts: Array<{ name: string; accountId: string | null; trades: number }>
  days: DayKey[]
  counts: Record<ImportAction, number>
  /** For the sheet's totals line: the files' own sum, per platform account. */
  totals: Array<{ account: string; trades: number; grossCents: Cents | null; feesCents: Cents | null; wins: number; losses: number }>
  warnings: string[]
}

export interface PlanOptions {
  /** The moment of the import (ms): the mark's `at`, and a new entry's log time. */
  now: number
  /** Ids for the legs an import makes. */
  newId: () => string
}
