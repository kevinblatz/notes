/**
 * What a question is asked of: his trades as Q's decision table has them (findings/table.ts) with what else a
 * question can name, the setups he let go, and the trades he only told Q. And the one way to leave some out:
 *
 *   fits(idea, filters)     true, false, or null when the journal does not say ("after 10" of a trade with no time)
 *   pick(ideas, filters)    those that fit, and how many the journal leaves open
 *
 * Every slot of a question has one check here and nowhere else, so an answer cannot read "after 10" its own way,
 * and a slot without a check does not compile.
 */
import { CT } from '@shared/bias/clock'
import { readFibs } from '@shared/reading/fib'
import type { PassWhy } from '@shared/reading/pass'
import { reasonIn } from '@shared/reading/reason'
import { bookOf, calendarsOf } from '@shared/trades/book'
import { isSaidOnly } from '@shared/trades/math'
import { isLive } from '@shared/trades/query'
import { journalClock, momentOf, weekdayOf } from '@shared/trades/time'
import { joinTwins } from '@shared/trades/twins'
import type { Book, DayKey, Direction, Entry, EntryData, Hundredths, JournalConfig } from '@shared/trades/types'
import { typedOn } from '../clock'
import type { Row, Table } from '../findings/table'
import type { Told } from '../notes/told'
import { EMPTY as NOTHING, isSet, type Filters } from './types'
import { SESSION_LEVEL } from './words'

/** What a trade he took and a setup he let go have in common. */
export interface Idea {
  id: string
  day: DayKey
  /** Minutes on the Chicago clock at its entry. */
  minute: number | null
  side: Direction | null
  /** As he trades it: "MES". */
  symbol: string | null
  /** Ids of his lists, with the fibs and the session levels his words name ("ote79", "session-hl:asia-low"). */
  tags: string[]
  /** The charts a tag is on, by its id; `''`: the charts of the trade itself. */
  charts: ReadonlyMap<string, ReadonlySet<string>>
  states: string[]
  mistakes: string[]
  books: Book | 'both'
  entry: Entry | null
}
export interface Taken extends Idea, Omit<Row, 'id' | 'day' | 'minute' | 'side' | 'tags' | 'books'> {
  /** At his stop, at his target, or closed by himself; null when the prices do not say. */
  ended: 'stop' | 'target' | 'self' | null
  /** Minutes held. */
  held: number | null
  /** Contracts on each account. */
  contracts: number | null
  /** What that day's trades before it had made, in cents; null when that is not known. */
  soFar: number | null
}
export interface Passed extends Idea {
  /** Why, in his words; null when he gave none. */
  why: Exclude<PassWhy, 'said'> | null
  /** How far he wrote it went after, in hundredths of a point. */
  ran: Hundredths | null
  /** How far he wrote it went the other way ("glad i didnt take the long, it dumped 30"): nothing he missed, and in no count of it. */
  against: Hundredths | null
  /** Where a note tells of it, when his journal does not have it: `id` and `entry.id` are the note's then, opened with notes/told.ts `openTold`. */
  note: Told | null
}
/** A trade he took by a note of his that his journal does not have: in no figure. */
export interface Wrote extends Pick<Idea, 'id' | 'day' | 'minute' | 'side' | 'symbol'> {
  /** Several told as one ("took 3 and lost"). */
  count: number
  outcome: 'win' | 'loss' | 'breakeven' | null
  note: Told
}

const TICK = 25

/** Where a trade got out, against the stop and the target he gave it: at one of them or through it, within a tick. */
export function endOf(data: Pick<EntryData, 'direction' | 'exitPrice' | 'stopPrice' | 'targetPrice' | 'origins'>): Taken['ended'] {
  const { direction, exitPrice } = data
  if (direction === null || exitPrice === null) return null
  const stop = data.origins.stopPrice?.from === 'default' ? null : data.stopPrice
  const target = data.targetPrice
  const past = (price: number, way: 1 | -1): boolean => (exitPrice - price) * way * (direction === 'long' ? 1 : -1) >= -TICK
  if (stop !== null && past(stop, -1)) return 'stop'
  if (target !== null && past(target, 1)) return 'target'
  return stop !== null || target !== null ? 'self' : null
}

const session = new RegExp(String.raw`(?<![\w'])(?:${SESSION_LEVEL})(?![\w'])`, 'gi')
/** The fibs and the session levels in his own words on it, which his lists have no name for. */
const inWords = new WeakMap<EntryData, { tags: string[]; charts: Map<string, Set<string>> }>()
function wordsOf(data: EntryData): { tags: string[]; charts: Map<string, Set<string>> } {
  const known = inWords.get(data)
  if (known) return known
  const text = data.rawText
  const tags = new Set<string>()
  const charts = new Map<string, Set<string>>()
  for (const hit of readFibs(text)) {
    const id = hit.level === '0.79' ? 'ote79' : hit.level === '0.705' ? 'ote705' : 'ote62'
    tags.add(id)
    if (hit.tf) charts.set(id, (charts.get(id) ?? new Set()).add(hit.tf))
  }
  for (const m of text.matchAll(session)) {
    const name = m[1]!.toLowerCase()
    tags.add(`session-hl:${name === 'asian' ? 'asia' : name === 'new york' ? 'ny' : name}-${m[2]!.toLowerCase().replace(/s$/, '')}`)
  }
  const found = { tags: [...tags], charts }
  inWords.set(data, found)
  return found
}

function ideaOf(entry: Entry | null, tags: readonly string[]): Pick<Idea, 'tags' | 'charts' | 'states' | 'mistakes'> {
  if (!entry) return { tags: [...tags], charts: new Map(), states: [], mistakes: [] }
  const { data } = entry
  const words = wordsOf(data)
  const charts = new Map(words.charts)
  // His OTE is the 0.79, unless his words name another fib.
  const ote = tags.includes('ote') && !words.tags.some((tag) => /^ote/.test(tag))
  const on = (id: string, tf: string | null): void => {
    if (tf) charts.set(id, new Set([...(charts.get(id) ?? []), tf]))
  }
  for (const item of data.confluences) {
    if (item.origin?.from === 'default') continue
    on(item.id, item.tf)
    if (ote && item.id === 'ote') on('ote79', item.tf)
  }
  for (const item of data.timeframes) if (item.origin?.from !== 'default') on('', item.id)
  return {
    tags: [...new Set([...tags, ...words.tags, ...(ote ? ['ote79'] : [])])],
    charts,
    states: data.states.filter((item) => item.origin?.from !== 'default').map((item) => item.id),
    mistakes: data.mistakes.filter((item) => item.origin?.from !== 'default').map((item) => item.id)
  }
}

/** Up or down on the day when he went in: the trades before it that were closed by then, in the money of its own calendar. */
function madeBefore(row: Row, day: readonly Row[]): number | null {
  if (row.nth === null) return null
  let sum = 0
  for (const other of day) {
    if (other.nth === null || other.nth >= row.nth || other.seen.of !== row.seen.of) continue
    const cents = other.seen.net ?? other.seen.gross
    if (typeof cents !== 'number' || other.seen.end === null || row.seen.start === null || other.seen.end > row.seen.start) return null
    sum += cents
  }
  return sum
}
/**
 * How each went by the money that is said beside it: that of its calendar's accounts. The table has a trade in both
 * calendars by all its accounts (findings compare those); here a count of wins would then differ from its own dollars.
 */
function asSeen(rows: readonly Row[]): Row[] {
  const done = new Map<string, Row>()
  for (const row of rows) {
    const prev = row.prev && done.get(row.prev.id)!
    const lost = !prev || row.lost === null ? row.lost : prev.outcome === null ? null : prev.outcome !== 'loss' ? 0 : prev.lost === null ? null : prev.lost + 1
    done.set(row.id, { ...row, outcome: row.seen.outcome, prev, lost })
  }
  return [...done.values()]
}
/** The trades that count, oldest first, as the table has them. */
export function takenOf(table: Table, entries: readonly Entry[], config: JournalConfig): Taken[] {
  const whole = new Map(joinTwins(entries, bookOf(config.ui)).map((entry) => [entry.id, entry]))
  const days = new Map<DayKey, Row[]>()
  const rows = asSeen(table.rows)
  for (const row of rows) days.set(row.day, [...(days.get(row.day) ?? []), row])
  return rows.map((row) => {
    const entry = whole.get(row.id) ?? null
    const { start, end } = row.seen
    return {
      ...row,
      ...ideaOf(entry, row.tags),
      entry,
      side: row.side ?? (['long', 'short'] as const).find((side) => row.seen.cues.includes(side)) ?? null,
      symbol: row.seen.symbol || (['MES', 'MNQ', 'ES', 'NQ'].find((key) => row.seen.cues.includes(key)) ?? null),
      ended: entry ? endOf(entry.data) : null,
      held: start !== null && end !== null && end >= start ? (end - start) / 60_000 : null,
      contracts: row.seen.size ?? null,
      soFar: madeBefore(row, days.get(row.day)!)
    }
  })
}

/** What his words say of one he let go, or of a trade only his notes tell of. */
export function passOf(entry: Entry, zone: string, note: Told | null = null): Passed {
  const { data } = entry
  const books = calendarsOf(data)
  const setup = data.setup !== null && data.origins.setup?.from !== 'default' ? [data.setup] : []
  const { why, ran: went } = note ?? reasonIn(data)
  return {
    id: entry.id,
    day: data.day,
    minute: minuteOf(data, zone),
    side: data.direction,
    symbol: data.origins.instrument?.from === 'default' ? null : data.instrument,
    // His notes belong to neither calendar: one told there is in the answer whichever he names.
    books: note || books.length > 1 ? 'both' : books[0]!,
    entry,
    note,
    ...ideaOf(entry, [...setup, ...data.confluences.filter((item) => item.origin?.from !== 'default').map((item) => item.id)]),
    why,
    ran: went !== null && went > 0 ? went : null,
    against: went !== null && went < 0 ? -went : null
  }
}
/** The minute he wrote it as he traded, when he named no time: said as "written 9:34", and in no count by the hour. */
export const writtenAt = ({ note }: { note: Told | null }): number | null => (note?.timeFrom === 'written' ? journalClock(note.at[0]!.ref.at, CT).minutes : null)
/** The minute he named, on Chicago's clock as every time in Q's words, whatever clock (`zone`) his journal is kept on. */
export function minuteOf({ day, entryMin, origins, imported }: Pick<EntryData, 'day' | 'entryMin' | 'origins' | 'imported'>, zone: string): number | null {
  if (entryMin === null || origins.entryMin?.from === 'default') return null
  if (zone === CT) return entryMin
  // A platform's file brings the moment itself, kept in minutes on the journal's clock.
  if (imported && entryMin === journalClock(imported.tIn, zone).minutes) return journalClock(imported.tIn, CT).minutes
  return typedOn(zone) === CT ? entryMin : journalClock(momentOf(day, entryMin, zone), CT).minutes
}
const whenOf = (pass: Passed): number => pass.minute ?? writtenAt(pass) ?? 1440
/** He said that of it himself: scared, or that he froze. One he was scared on and hesitated has both words. */
export const saysWhy = ({ why, entry }: Pick<Passed, 'why' | 'entry'>, fear: 'fear' | 'froze'): boolean => why === fear || !!entry?.data.states.some(({ id }) => id === (fear === 'fear' ? 'fearful' : 'hesitant'))
/** The setups he saw and did not take, oldest first, each once: his journal's, and what his notes (`told`) tell of that the journal does not have. */
export function passedOf(entries: readonly Entry[], config: JournalConfig, until: DayKey, told: readonly Told[] = []): Passed[] {
  const zone = config.profile.timeZone
  return [
    ...joinTwins(entries, bookOf(config.ui))
      .filter((entry) => isLive(entry) && entry.data.missed && entry.data.kind === 'trade')
      .map((entry) => passOf(entry, zone)),
    ...told.filter(({ kind, known }) => kind === 'missed' && known === null).map((one) => passOf(one.entry, zone, one))
  ]
    .filter(({ day }) => day <= until)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : whenOf(a) - whenOf(b)))
}
/** The trades his notes tell of that his journal does not have, oldest first. */
export const wroteOf = (told: readonly Told[], until: DayKey, zone: string): Wrote[] =>
  told
    .filter(({ kind, known, entry: { data } }) => kind === 'taken' && known === null && data.day <= until)
    .map((note) => {
      const { data } = note.entry
      const outcome = data.outcome === 'win' || data.outcome === 'loss' || data.outcome === 'breakeven' ? data.outcome : null
      return {
        id: note.id,
        day: data.day,
        minute: note.timeFrom === 'said' ? minuteOf(data, zone) : null,
        side: data.direction,
        symbol: data.origins.instrument?.from === 'default' ? null : data.instrument,
        count: data.kind === 'run' ? (data.tradeCountMin ?? 1) : 1,
        outcome,
        note
      }
    })

/** The trades he told Q that no file has: they are in no count. */
export const toldOf = (entries: readonly Entry[], until: DayKey): Entry[] => entries.filter((entry) => isLive(entry) && entry.data.day <= until && !entry.data.missed && isSaidOnly(entry.data))

// ---------------------------------------------------------------- one check for each slot

type Check<S extends keyof Filters> = (idea: Taken | Passed, want: NonNullable<Filters[S]>, all: Filters, usual: number | null) => boolean | null
const asTaken = (idea: Taken | Passed): Taken | null => ('seen' in idea ? idea : null)

/** On that chart: by the tag's own, else by the only chart the trade is on. */
function onChart(idea: Idea, tag: string, tf: string): boolean | null {
  const own = idea.charts.get(tag)
  if (own?.size) return own.has(tf)
  const trade = idea.charts.get('')
  return trade?.size === 1 ? trade.has(tf) : null
}
/** The session opens at 5 PM: an evening trade is early in its trading day, so it is not "after 10" (findings/cuts.ts has it so too). */
const EVENING = 17 * 60
function inClock(minute: number, from: number, to: number): boolean {
  const until = to >= 1440 && from < EVENING ? EVENING : to
  return (minute >= from && minute < until) || (minute - 1440 >= from && minute - 1440 < until)
}

const CHECKS: { readonly [S in keyof Filters]: Check<S> } = {
  days: (idea, days) => idea.day >= days.from && idea.day <= days.to,
  clock: (idea, clock) => (idea.minute === null ? null : inClock(idea.minute, clock.from, clock.to)),
  weekday: (idea, weekday) => weekdayOf(idea.day) === weekday,
  market: (idea, market) => (idea.symbol === null ? null : idea.symbol === market),
  side: (idea, side) => (idea.side === null ? null : idea.side === side),
  tags: (idea, tags, { tf }) => (!tags.every((tag) => idea.tags.includes(tag)) ? false : !tf ? true : some(tags.map((tag) => onChart(idea, tag, tf)))),
  // A trade with no setup written may well have had one: never counted as without it.
  without: (idea, tags) => (tags.includes('*') ? idea.tags.length === 0 : idea.tags.length === 0 ? null : !tags.some((tag) => idea.tags.includes(tag))),
  tf: (idea, tf, { tags }) => (tags.length > 0 ? true : [...idea.charts.values()].some((charts) => charts.has(tf))),
  state: (idea, state) => idea.states.includes(state),
  mistake: (idea, mistake) => idea.mistakes.includes(mistake),
  taken: (idea, taken) => (taken === 'taken') === (asTaken(idea) !== null),
  order: (idea, order, { nth, onward }) => {
    const trade = asTaken(idea)
    if (!trade) return null
    if (order === 'whenUp' || order === 'whenDown') return trade.soFar === null ? null : order === 'whenUp' ? trade.soFar > 0 : trade.soFar < 0
    if (order === 'afterLoss' || order === 'afterWin') {
      if (trade.nth === null) return null
      if (trade.nth === 1) return false
      if (!trade.prev) return null
      if (order === 'afterWin') return trade.prev.outcome === null ? null : trade.prev.outcome === 'win'
      return nth ? (trade.lost === null ? null : trade.lost >= nth) : trade.prev.outcome === null ? null : trade.prev.outcome === 'loss'
    }
    if (trade.nth === null) return null
    if (order === 'first') return trade.nth === 1
    return nth === null ? trade.nth > 1 : onward ? trade.nth >= nth : trade.nth === nth
  },
  // Both are read with the order they belong to.
  nth: () => true,
  onward: () => true,
  outcome: (idea, outcome) => {
    const trade = asTaken(idea)
    return !trade || trade.outcome === null ? null : trade.outcome === outcome
  },
  size: (idea, size, _all, usual) => {
    const each = asTaken(idea)?.contracts ?? null
    if (each === null) return null
    if (size.than) return usual === null ? null : size.than === 'more' ? each > usual : each < usual
    return each >= size.min && (size.max === null || each <= size.max)
  },
  book: (idea, book) => idea.books === 'both' || idea.books === book,
  sleep: (idea, sleep) => {
    const slept = asTaken(idea)?.sleep ?? null
    if (slept === null) return null
    if (sleep.how === 'any') return true
    const hours = sleep.hours ?? SHORT_NIGHT
    return sleep.how === 'less' ? slept <= hours : sleep.how === 'more' ? slept > hours : Math.round(slept) === Math.round(hours)
  },
  ended: (idea, ended) => {
    const trade = asTaken(idea)
    return !trade || trade.ended === null ? null : trade.ended === ended
  },
  held: (idea, held) => {
    const minutes = asTaken(idea)?.held ?? null
    return minutes === null ? null : minutes >= held.min && (held.max === null || minutes < held.max)
  },
  but: (idea, but, _all, usual) => {
    const fit = fitsAll(idea, but, usual)
    return fit === null ? null : !fit
  }
}
/** This many hours or less is a short night (findings/cuts.ts weighs the same). */
export const SHORT_NIGHT = 5

const some = (all: Array<boolean | null>): boolean | null => (all.includes(true) ? true : all.includes(null) ? null : false)

function fitsAll(idea: Taken | Passed, filters: Partial<Filters>, usual: number | null): boolean | null {
  let open = false
  for (const slot of Object.keys(CHECKS) as Array<keyof Filters>) {
    const want = filters[slot]
    if (want === null || want === undefined || (Array.isArray(want) && want.length === 0)) continue
    const fit = (CHECKS[slot] as Check<keyof Filters>)(idea, want as never, { ...NONE, ...filters }, usual)
    if (fit === false) return false
    if (fit === null) open = true
  }
  return open ? null : true
}
const NONE = { tags: [], without: [], tf: null, nth: null, onward: null } as unknown as Filters

/** The contracts he trades most; null when he has none or two as often. */
export function usualSize(taken: readonly Taken[]): number | null {
  const counts = new Map<number, number>()
  for (const { contracts } of taken) if (contracts !== null) counts.set(contracts, (counts.get(contracts) ?? 0) + 1)
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1])
  return first && first[1] !== second?.[1] ? first[0] : null
}

export interface Picked<T> {
  rows: T[]
  /** Those that fit in everything else and that the journal leaves open, by what is not known of them: no entry time, no chart, no order of the day. */
  open: Array<{ slot: keyof Filters; n: number }>
}
export function pick<T extends Taken | Passed>(ideas: readonly T[], filters: Partial<Filters>, usual: number | null = null): Picked<T> {
  const rows: T[] = []
  const open = new Map<keyof Filters, number>()
  const set = (Object.keys(CHECKS) as Array<keyof Filters>).filter((slot) => isSet(filters[slot]))
  for (const idea of ideas) {
    const fit = fitsAll(idea, filters, usual)
    if (fit) rows.push(idea)
    else if (fit === null) {
      const slot = set.find((one) => fitsAll(idea, alone(one, filters), usual) === null) ?? set[0]!
      open.set(slot, (open.get(slot) ?? 0) + 1)
    }
  }
  return { rows, open: [...open].map(([slot, n]) => ({ slot, n })) }
}
/** One slot by itself, with what is read together with it. */
const alone = (slot: keyof Filters, filters: Partial<Filters>): Partial<Filters> => ({ ...NOTHING, [slot]: filters[slot], ...(slot === 'tags' ? { tf: filters.tf } : slot === 'order' ? { nth: filters.nth, onward: filters.onward } : {}) })
