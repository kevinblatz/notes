/**
 * The decision table: what Q weighs his trading by (level.ts). One row for each trade idea of his
 * journal (insights/model.ts `indexJournal`), oldest first, however many accounts or calendars it was
 * on; a setup he passed on, a trade only said and a run are in no row, as they are in no figure.
 *
 *   factsIn(entries, config)       what the table adds to each trade, read from the whole trade: every
 *                                  account of it, in either calendar (@shared/trades/twins)
 *   tableOf(journal, source, days) the table; `days` gives what a day's page says (sleep, a plan)
 *   knownWhen(row, name, words, plan)  whether a setup on it was written before the entry
 *
 * What is not known is null, and never read as "no": a time that is missing, two trades at one
 * moment, one inside the other, a size that differs between accounts, a night he wrote nothing of.
 * A day with a run or a trade the file does not have is open: a trade may be missing between two
 * others, so nothing that needs the order of the day is known on it.
 *
 * Mistakes and moods are not in the table at all. He tags a chase as a chase because it lost, so
 * any figure of one against the other would only repeat what he knew when he tagged it.
 */
import { bookOf, inBoth } from '@shared/trades/book'
import { importedRoot } from '@shared/trades/import/entry'
import { familyOf, instrumentOf } from '@shared/trades/import/products'
import { legAccounts, legContracts, legNet, outcomeOf } from '@shared/trades/math'
import { microsPer } from '@shared/trades/query'
import { joinTwins } from '@shared/trades/twins'
import { weekdayOf } from '@shared/trades/time'
import type { Book, DayKey, Direction, Entry, EntryData, JournalConfig, Outcome } from '@shared/trades/types'
import type { Journal, Observation } from '../insights/model'

/** What the table adds to a trade of Q's journal: the same whichever calendar is showing. */
export interface Facts {
  side: Direction | null
  /** MES and ES are one market, MNQ and NQ another; any other by its root. */
  market: string | null
  /**
   * What one micro contract made on it, in cents before fees, over every account it was on. Only for
   * the luck test: never shown, never added up.
   */
  unit: number | null
  /** Contracts on each account, counted in micros. Accounts are not size; null when they differ or one is not known. */
  sizeEach: number | null
  /** The ids of his setup and his confluences on it; none the app filled in. */
  tags: string[]
  /** How a trade in both calendars went over all its accounts, so one that made $4 on one side and lost $1 on the other is one thing. */
  outcome?: Outcome | null
}
/** Where the table reads that: by the trade's row, and what the ids are called. */
export interface Source {
  of(row: Observation): Facts | undefined
  names: ReadonlyMap<string, string>
}

/** What a day's page says, as far as the table asks. */
export interface DayOf {
  /** Hours slept, when he wrote them. */
  sleep?: number
  /** Whether he wrote a plan before the open; missing when nothing shows when he wrote it. */
  plan?: boolean
}

export interface Row extends Omit<Facts, 'outcome'> {
  id: string
  day: DayKey
  /** Minutes on the Chicago clock at its entry. */
  minute: number | null
  outcome: Outcome | null
  /** The calendar it is in. */
  books: Book | 'both'
  /** Its place that day: 1 for the first. */
  nth: number | null
  /** The trade before it that day, when it had closed before this one went in. */
  prev: Row | null
  /** Minutes from that one's exit to this entry. */
  gapMin: number | null
  /** How many trades in a row had lost right before it that day. */
  lost: number | null
  /** 1 Monday to 5 Friday, of the trading day. */
  weekday: number
  sleep: number | null
  plan: boolean | null
  /** The trade as Q's journal has it: its figures are read there (insights/model.ts `totals`). */
  seen: Observation
}

export interface Table {
  /** Oldest first. */
  rows: Row[]
  /** What his setups and confluences are called, by id. */
  names: ReadonlyMap<string, string>
  journal: Journal
}

function factsOf(data: EntryData, config: JournalConfig): Facts {
  let made = 0
  let micros = 0
  const sizes: Array<number | null> = []
  for (const leg of data.legs) {
    if (leg.status !== 'taken') continue
    const contracts = legContracts(leg, data)
    const each = contracts === null ? null : contracts * microsPer(leg.instrument ?? data.instrument)
    sizes.push(each)
    const net = legNet(leg, data, config.profile)
    if (!net || !each) continue
    // What it moved, whatever the account pays: fees differ between firms and say nothing of the trade.
    made += net.cents + (net.beforeFees ? 0 : (net.fees ?? 0))
    micros += each * legAccounts(leg)
  }
  const market = data.instrument === null || data.origins.instrument?.from === 'default' ? null : data.instrument
  const root = importedRoot(data)
  return {
    side: data.origins.direction?.from === 'default' ? null : data.direction,
    market: familyOf(market) ?? familyOf(root === null ? null : instrumentOf(root)) ?? root,
    unit: micros > 0 ? made / micros : null,
    sizeEach: sizes.length > 0 && sizes.every((size) => size !== null && size === sizes[0]) ? sizes[0]! : null,
    ...(inBoth(data) ? { outcome: outcomeOf(data, { config }) } : {}),
    tags: [...new Set([...(data.setup !== null && data.origins.setup?.from !== 'default' ? [data.setup] : []), ...data.confluences.filter((item) => item.origin?.from !== 'default').map((item) => item.id)])]
  }
}

/** The facts of every trade `indexJournal` reads from these entries. */
export function factsIn(entries: readonly Entry[], config: JournalConfig): Source {
  const whole = new Map(joinTwins(entries, bookOf(config.ui)).map((entry) => [entry.id, entry]))
  const names = new Map([...config.setups, ...config.confluences].map((item) => [item.id, item.name.replace(/\s+/g, ' ').trim()]))
  return {
    names,
    of(row) {
      const entry = whole.get(row.id)
      if (!entry) return undefined
      const facts = factsOf(entry.data, config)
      return { ...facts, tags: facts.tags.filter((tag) => names.has(tag)) }
    }
  }
}

const NOTHING: Facts = { side: null, market: null, unit: null, sizeEach: null, tags: [] }

export function tableOf(journal: Journal, source: Source, days: (day: DayKey) => DayOf = () => ({})): Table {
  const rows = journal.rows
    .map((seen): Row => {
      const { sleep, plan } = days(seen.day)
      const { outcome = seen.outcome, ...facts } = source.of(seen) ?? NOTHING
      return {
        ...facts,
        id: seen.id,
        day: seen.day,
        minute: seen.minute,
        outcome,
        books: seen.both ? 'both' : seen.funded ? 'funded' : 'eval',
        nth: null,
        prev: null,
        gapMin: null,
        lost: null,
        weekday: weekdayOf(seen.day),
        sleep: sleep ?? null,
        plan: plan ?? null,
        seen
      }
    })
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.seen.start ?? 0) - (b.seen.start ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))
  for (let from = 0; from < rows.length; ) {
    let to = from
    while (to < rows.length && rows[to]!.day === rows[from]!.day) to++
    if (!journal.runs.has(rows[from]!.day)) placeInDay(rows.slice(from, to))
    from = to
  }
  return { rows, names: source.names, journal }
}

const timed = (row: Row): boolean => row.seen.start !== null && Number.isFinite(row.seen.start)

/** The order of one whole day, as far as its times tell it. */
function placeInDay(day: Row[]): void {
  if (!day.every(timed)) return
  for (const [i, row] of day.entries()) {
    const start = row.seen.start!
    const tied = day[i - 1]?.seen.start === start || day[i + 1]?.seen.start === start
    if (tied) continue
    row.nth = i + 1
    if (i === 0) {
      row.lost = 0
      continue
    }
    const before = day[i - 1]!
    // The one before is only the one before when every trade so far had closed by then, and it alone went in last.
    if (before.nth === null || day.slice(0, i).some((other) => other.seen.end === null || !(other.seen.end <= start))) continue
    row.prev = before
    row.gapMin = (start - before.seen.end!) / 60_000
    row.lost = before.outcome === null ? null : before.outcome !== 'loss' ? 0 : before.lost === null ? null : before.lost + 1
  }
}

/** When he wrote a setup down, against the trade it is on. */
export type Known = 'before' | 'after' | 'unknown'

/**
 * Whether a setup on a trade was on his mind before it. `before`: his words from before the entry name
 * it (`words`: what his notes prove was written by then, notes/collect.ts `readsBefore`). `unknown`:
 * only the day's plan names it, which does not say when it was written. Everything else was put on the
 * trade's page once it was over, which is where most of it comes from: he writes at night.
 */
export const knownWhen = (row: Row, name: string, words: (row: Row) => ReadonlySet<string>, plan?: (day: DayKey) => ReadonlySet<string>): Known =>
  words(row).has(name) ? 'before' : plan?.(row.day).has(name) ? 'unknown' : 'after'
