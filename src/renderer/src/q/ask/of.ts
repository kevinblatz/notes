/**
 * All an answer is made from, read once for each question: his trades as the decision table has them, the
 * setups he let go, what he only told Q or his notes, his limits, what Q was asked to keep, and his notes through the q
 * switch. now.ts reads it from the window's stores; a test makes one from entries of its own.
 */
import type { Book, DayKey, Entry, JournalConfig } from '@shared/trades/types'
import type { Limits } from '../findings/cuts'
import { findingsOf, type Findings } from '../findings/level'
import type { Table } from '../findings/table'
import type { Journal } from '../insights/model'
import type { Fact, Preferences } from '../saved'
import type { Filters } from './types'
import type { Told } from '../notes/told'
import { passedOf, takenOf, toldOf, usualSize, wroteOf, type Passed, type Taken, type Wrote } from './trades'

/** A line of his notes, as the q switch lets Q see it now. */
export interface NoteLine {
  noteId: string
  at: number
  /** Among the lines he wrote in that note at the same moment. */
  n: number
  text: string
}
export interface Of {
  now: number
  today: DayKey
  config: JournalConfig
  journal: Journal
  /** Oldest first. */
  taken: Taken[]
  /** His journal's and his notes', each once (trades.ts `passedOf`). */
  passed: Passed[]
  /** Trades he only told Q: in no count. */
  told: Entry[]
  /** Trades only his notes tell of: in no count either. */
  wrote: Wrote[]
  /** The first day anything of his is on in the journal; null when there is nothing. His notes may go back further. */
  starts: DayKey | null
  /** The contracts he trades most. */
  usual: number | null
  /** The one calendar it is all read from, when he named it. */
  book: Book | null
  limits: Limits
  facts: readonly Fact[]
  prefs: Pick<Preferences, 'plan'>
  findings: () => Findings
  /** What he wrote between two moments, oldest first. */
  lines: (from: number, to: number) => NoteLine[]
  /** The hours he wrote he slept before that day. */
  slept: (day: DayKey) => number | null
  /** Whether he wrote anything on that day's page. */
  page: (day: DayKey) => boolean
  /** His question as he typed it, and the one before it. */
  asked: string
  before?: string
  /** The trade Q's last answer named: "how long did I hold it". */
  it?: string | null
  /** The setup, the hour or the day it named: "how much did it make", "what did I trade that day". */
  named?: Partial<Filters> | null
}

/** `entries`: those of the calendar the table is of. `tells`: what his notes tell of his trading (notes/told.ts), which no calendar has. */
export type Parts = Pick<Of, 'now' | 'config'> & Partial<Pick<Of, 'book' | 'limits' | 'facts' | 'prefs' | 'findings' | 'lines' | 'slept' | 'page' | 'asked' | 'before' | 'it' | 'named'>> & { table: Table; entries: readonly Entry[]; tells?: readonly Told[] }

export function ofParts({ table, entries, tells = [], config, now, ...rest }: Parts): Of {
  const { journal } = table
  const today = journal.today
  const taken = takenOf(table, entries, config)
  const passed = passedOf(entries, config, today, tells)
  const told = toldOf(entries, today)
  const days = [taken[0]?.day, passed.find(({ note }) => !note)?.day, ...told.map((entry) => entry.data.day)].filter((day): day is DayKey => day !== undefined).sort()
  const limits = rest.limits ?? {}
  return {
    now, today, config, journal, taken, passed, told, limits,
    wrote: wroteOf(tells, today, config.profile.timeZone),
    starts: days[0] ?? null,
    usual: usualSize(taken),
    book: rest.book ?? null,
    facts: rest.facts ?? [],
    prefs: { plan: rest.prefs?.plan ?? '' },
    findings: rest.findings ?? (() => findingsOf(table, limits)),
    lines: rest.lines ?? (() => []),
    slept: rest.slept ?? (() => null),
    page: rest.page ?? (() => false),
    asked: rest.asked ?? '',
    before: rest.before,
    it: rest.it ?? null,
    named: rest.named ?? null
  }
}
