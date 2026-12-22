/**
 * What the views read from the journal's store. Every list, sum and facet is worked out here by
 * the pure modules, and remembered for as long as what it was made from is the same object:
 * `entries` (which only changes when an entry does, never while he types in the box), the
 * config's lists, the lens, and today's trading day.
 *
 * CONTRACT for the views (stage B). Hooks re-render only when their result changes:
 *
 *   useEntry(id)            one entry (the draft included) as the calendar showing sees it, or null
 *   useAllEntries()         every live entry, in no particular order
 *   useAllRecords()         the same and the days' own pages after them: what an import is planned against
 *   useQueryContext(book?)  the QueryContext for query.ts and stats.ts (config, today, the lens's scope, tells)
 *   useLensEntries()        the entries the lens lets through (Log, Stats and Study start here)
 *   useScopeEntries()       the lens without its period (the Calendar pages by month itself)
 *   useLensSummary()        "23 entries · 61 account results · 13W 7L 2BE · +6.5R · +$3,240" as numbers
 *   useLensFacets()         every value the lens entries have, with counts (what "+ Filter" offers)
 *   useLogRows()            the Log's rows: the lens entries the search lets through, sorted and grouped by the
 *                           arrangement, and `order`, the ids as the Log shows them (the entry page's "3 of 23",
 *                           Study's "Replay these"). ONE source, so every view walks the entries the same way.
 *   useLookAlikes(id)       the earlier entries this one looks like, best first
 *   useLens(), useArrangement(), useUnit(), useToday(), useConfig(), useDraft()
 *
 * The day rebuild (DAY.md 3):
 *   useDayRecord(day, book?)  the day's own record (his words about the day, its pictures, its notes), or null
 *   useDayTrades(day, book?)  that day's entries (trades and runs, never a draft or a day record) in time order,
 *                           whatever the lens: the day page's cards and "Trade 3 of 11" count the same list
 *   useTradeNumber(id)      a trade's 1-based number among its day's trades that count, or null
 *   useClockQuestion()      { journal, computer } (two IANA zones) while the journal's clock has not been
 *                           compared with a computer on another clock; null otherwise
 *   useShowRules()          profile.trackRules === true: the plan is shown nowhere otherwise
 *
 * Eval | Funded (DAY.md 5.1, shared/trades/book.ts): the journal holds two calendars, and every view
 * of the calendar shows the one showing. `entries` and `days` hold both; the lens, the Log's rows,
 * the Calendar, Stats, Study, a day's trades and the box's starting accounts start from
 * `bookEntries` (the calendar showing unless one is named). A trade with accounts in both stands in
 * each, and is handed out with that calendar's accounts alone (book.ts `entryIn`), so no view and no
 * figure has to know. `allEntries` and `useAllEntries` are the entries as they are stored, both
 * calendars: Q, the strategy system, Find and matching (an import, Q's log) read everything.
 *   useShowingBook()        'eval' | 'funded': the calendar showing
 *   useBookEntries(book?)   one calendar's live entries
 *   useTradesOnce()         both calendars' entries, each trade once, for a list over both
 *   useBookDays(book?)      one calendar's day pages, by day
 *
 * The same answers without a hook, for actions: the functions taking a TradesState.
 */
import { useSyncExternalStore } from 'react'
import { bookOf, BOOKS, daySlot, entriesIn, entryIn, shownIn, soleBookOf } from '@shared/trades/book'
import { compareWhen, facetCounts, filterEntries, groupEntries, isLive, queryContext, searchEntries, sortEntries, summarize, tradeNumbers, type Facet, type Grouping, type QueryContext, type Summary } from '@shared/trades/query'
import { findLookAlikes, type LookAlike } from '@shared/trades/similar'
import { computerZone, sameClock, tradingDayAt } from '@shared/trades/time'
import { joinTwins } from '@shared/trades/twins'
import type { Arrangement, Book, DayKey, Dimension, Entry, JournalConfig, Lens, SortKey } from '@shared/trades/types'
import { appNow, useStore } from '../state/store'
import { entryById, getTrades, useTrades, type TradesState } from './store'

/** Remembers the last answer for as long as every input is the same object (or the same string). */
function memo<Args extends readonly unknown[], Result>(compute: (...args: Args) => Result): (...args: Args) => Result {
  let lastArgs: Args | null = null
  let last!: Result
  return (...args) => {
    if (lastArgs === null || args.some((arg, index) => arg !== lastArgs![index])) {
      last = compute(...args)
      lastArgs = args
    }
    return last
  }
}

/** Newest first when no column is sorted: the Log is never in "no particular order". */
const WHEN_DESC: SortKey[] = [{ by: 'when', dir: 'desc' }]

/** Today's trading day on the journal's clock. Worked out when asked, so it is right after midnight too. */
export function todayOf(state: TradesState = getTrades()): DayKey {
  return tradingDayAt(appNow(), state.config.profile.timeZone)
}

const listEntries = memo((entries: Record<string, Entry>): Entry[] => Object.values(entries))

/** Every live entry (no draft, nothing from Trash), in no particular order: both calendars. */
export function allEntries(state: TradesState = getTrades()): Entry[] {
  return listEntries(state.entries)
}

const listRecords = memo((entries: Entry[], days: TradesState['days']): Entry[] => [...entries, ...Object.values(days)])

/** Every live entry, and every day's own page: an import needs the words he placed there (a count of his goes once its trades are in). */
export function allRecords(state: TradesState = getTrades()): Entry[] {
  return listRecords(allEntries(state), state.days)
}

// ---------------------------------------------------------------- Eval | Funded

/** The calendar showing: Eval unless he chose Funded. */
export const showingBook = (state: TradesState = getTrades()): Book => (state.config.ui.book === 'funded' ? 'funded' : 'eval')

/**
 * One memo per calendar. A view of each can be on screen at once (a compare page over a day page),
 * and each hook must get the same answer every time it asks (useSyncExternalStore): never share one memo.
 */
const perBook = <Args extends readonly unknown[], R>(make: (book: Book) => (...args: Args) => R): Record<Book, (...args: Args) => R> => ({ eval: memo(make('eval')), funded: memo(make('funded')) })

const bookLists = perBook((book) => (entries: Entry[]): Entry[] => entriesIn(entries, book))

/** One calendar's live entries (the one showing unless named). Every view of the calendar starts here; Q never does. */
export function bookEntries(state: TradesState = getTrades(), book: Book = showingBook(state)): Entry[] {
  return bookLists[book](allEntries(state))
}

/** An entry as it is shown: a trade with accounts in both calendars, with those of the one showing. What is stored is `entryById`. */
export function entrySeen(id: string | null, state: TradesState = getTrades()): Entry | null {
  const entry = id === null ? null : entryById(id, state)
  return entry && entryIn(entry, shownIn(entry.data, showingBook(state)))
}

const onceLists = perBook((book) => (entries: Entry[]): Entry[] => joinTwins(entries, book).map((entry) => entryIn(entry, shownIn(entry.data, book))))

/** The entries of both calendars for one list: each trade once, also one kept twice (twins.ts), as `entrySeen` gives it. Never to save from. */
export function tradesOnce(state: TradesState = getTrades()): Entry[] {
  return onceLists[showingBook(state)](allEntries(state))
}

const bookPages = perBook(
  (book) =>
    (days: Record<string, Entry>): Record<DayKey, Entry> =>
      Object.fromEntries(Object.values(days).filter((record) => bookOf(record.data) === book).map((record) => [record.data.day, record]))
)

/** One calendar's day pages, by day (the one showing unless named). */
export function bookDays(state: TradesState = getTrades(), book: Book = showingBook(state)): Record<DayKey, Entry> {
  return bookPages[book](state.days)
}

/**
 * The config with the `ui` of the first time it was seen with these lists: what the tab
 * remembers (view, lens, tint) changes often and matters to no query, so a change there must not
 * make the tells of every entry be worked out again.
 */
const stableConfig = (() => {
  let last: JournalConfig | null = null
  const keys = ['profile', 'accounts', 'groups', 'rules', 'setups', 'confluences', 'states', 'mistakes', 'windows', 'views'] as const
  return (config: JournalConfig): JournalConfig => {
    if (last === null || keys.some((key) => config[key] !== last![key])) last = config
    return last
  }
})()

const contexts = perBook(() => (entries: Entry[], config: JournalConfig, today: DayKey, scope: Lens['scope']): QueryContext => queryContext(config, entries, today, scope))

/** The tells (first trade of the day, after a loss, a quick re-entry) are worked out within one calendar: the one showing, unless named. */
export function queryContextOf(state: TradesState = getTrades(), book: Book = showingBook(state)): QueryContext {
  return contexts[book](bookEntries(state, book), stableConfig(state.config), todayOf(state), state.config.ui.lens.scope)
}

// Keyed on the parts of the lens that choose entries, never on the lens object: $ | R makes a new
// lens and must leave the same entries array (and so the Log, Stats and Study as they are).
const filterMemo = memo((entries: Entry[], scope: Lens['scope'], period: Lens['period'], filters: Lens['filters'], ctx: QueryContext): Entry[] =>
  filterEntries(entries, { scope, period, filters, unit: 'money' }, ctx)
)

/** The entries of the calendar showing that the lens lets through. */
export function lensEntries(state: TradesState = getTrades()): Entry[] {
  const lens = state.config.ui.lens
  return filterMemo(bookEntries(state), lens.scope, lens.period, lens.filters, queryContextOf(state))
}

/**
 * Both calendars under the lens, in the Log's order (More › Export CSV). Each calendar is asked by
 * itself, with its own tells, so the file holds exactly what the two of them list (a trade in both
 * is there twice, each time with that calendar's accounts); only the order is over both (no sort
 * reads the tells).
 */
export function bothCalendarsUnderLens(state: TradesState = getTrades()): Entry[] {
  const { lens, arrangement } = state.config.ui
  const listed = BOOKS.flatMap((book) => filterEntries(bookEntries(state, book), { ...lens, unit: 'money' }, queryContextOf(state, book)))
  return sortEntries(listed, arrangement.sort.length > 0 ? arrangement.sort : WHEN_DESC, queryContextOf(state))
}

const ALL_TIME: Lens['period'] = { type: 'all' }
const scopeMemo = memo((entries: Entry[], scope: Lens['scope'], filters: Lens['filters'], ctx: QueryContext): Entry[] =>
  filterEntries(entries, { scope, period: ALL_TIME, filters, unit: 'money' }, ctx)
)

/** The lens without its period: the Calendar shows every month of the calendar showing under the same accounts and filters. */
export function scopeEntries(state: TradesState = getTrades()): Entry[] {
  const lens = state.config.ui.lens
  return scopeMemo(bookEntries(state), lens.scope, lens.filters, queryContextOf(state))
}

const summaryMemo = memo((entries: Entry[], ctx: QueryContext): Summary => summarize(entries, ctx))

export function lensSummary(state: TradesState = getTrades()): Summary {
  return summaryMemo(lensEntries(state), queryContextOf(state))
}

const facetMemo = memo((entries: Entry[], ctx: QueryContext): Facet[] => facetCounts(entries, ctx))

export function lensFacets(state: TradesState = getTrades()): Facet[] {
  return facetMemo(lensEntries(state), queryContextOf(state))
}

/** The Log's rows, as every view that walks "the entries showing" must see them. */
export interface LogRows {
  /** The lens's entries that the search text lets through, in the arrangement's order. */
  entries: Entry[]
  /** The same under the arrangement's grouping; null when the Log is not grouped. */
  grouping: Grouping | null
  /** Ids in the order the Log shows them, each once (a grouping that repeats rows counts the first place). */
  order: string[]
}

const logRowsMemo = memo((entries: Entry[], sort: SortKey[], group: Dimension | null, search: string, ctx: QueryContext): LogRows => {
  let rows = entries
  if (search.trim() !== '') {
    const found = new Set(searchEntries(entries, search, ctx).map((result) => result.id))
    rows = entries.filter((entry) => found.has(entry.id))
  }
  const sorted = sortEntries(rows, sort.length > 0 ? sort : WHEN_DESC, ctx)
  if (group === null) return { entries: sorted, grouping: null, order: sorted.map((entry) => entry.id) }
  const grouping = groupEntries(sorted, group, ctx)
  const seen = new Set<string>()
  const order: string[] = []
  for (const each of grouping.groups) {
    for (const entry of each.entries) {
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      order.push(entry.id)
    }
  }
  return { entries: sorted, grouping, order }
})

export function logRows(state: TradesState = getTrades()): LogRows {
  const { sort, group } = state.config.ui.arrangement
  return logRowsMemo(lensEntries(state), sort, group, state.search, queryContextOf(state))
}

const lastWithLegs = memo((entries: Entry[]): Entry | null => {
  let last: Entry | null = null
  for (const entry of entries) if (entry.data.legs.length > 0 && (!last || entry.data.loggedAt > last.data.loggedAt)) last = entry
  return last
})

/** The entry logged last among those with accounts, in the calendar showing: a new entry starts with its accounts and size (spec 3.3). */
export function lastEntryWithLegs(state: TradesState = getTrades()): Entry | null {
  return lastWithLegs(bookEntries(state))
}

/** Look-alikes are asked for one entry at a time (a receipt, an entry page); kept until an entry or the config changes. */
const lookAlikeCache = { entries: null as Entry[] | null, config: null as JournalConfig | null, found: new Map<string, LookAlike[]>() }
const NO_LOOK_ALIKES: LookAlike[] = []

export function lookAlikesOf(entryId: string, state: TradesState = getTrades()): LookAlike[] {
  const entries = tradesOnce(state)
  const config = stableConfig(state.config)
  if (lookAlikeCache.entries !== entries || lookAlikeCache.config !== config) {
    lookAlikeCache.entries = entries
    lookAlikeCache.config = config
    lookAlikeCache.found.clear()
  }
  let found = lookAlikeCache.found.get(entryId)
  if (!found) {
    const entry = entrySeen(entryId, state)
    found = entry ? findLookAlikes(entry, entries, config) : NO_LOOK_ALIKES
    lookAlikeCache.found.set(entryId, found.length > 0 ? found : NO_LOOK_ALIKES)
  }
  return found.length > 0 ? found : NO_LOOK_ALIKES
}

// ---------------------------------------------------------------- days

/**
 * A day's own record in a calendar (the one showing unless named), or null when nothing was ever
 * put on that day there. (One that holds nothing is not shown: sanitize.ts `isEmptyDay`.)
 */
export function dayRecordOf(day: DayKey, state: TradesState = getTrades(), book: Book = showingBook(state)): Entry | null {
  return state.days[daySlot(book, day)] ?? null
}

const NO_TRADES: Entry[] = []

/**
 * Every entry of one calendar by its day, each day in time order (the Log's "when"), and each
 * trade's number in its day (query.ts `tradeNumbers`). One memo per calendar (see `perBook`).
 */
const dayIndexes = perBook(() => (entries: Entry[], zone: string): { byDay: Map<DayKey, Entry[]>; numbers: Map<string, number> } => {
  const byDay = new Map<DayKey, Entry[]>()
  for (const entry of entries) {
    if (!isLive(entry)) continue
    const list = byDay.get(entry.data.day)
    if (list) list.push(entry)
    else byDay.set(entry.data.day, [entry])
  }
  const numbers = new Map<string, number>()
  for (const list of byDay.values()) {
    list.sort((a, b) => compareWhen(a, b, zone))
    for (const [id, number] of tradeNumbers(list)) numbers.set(id, number)
  }
  return { byDay, numbers }
})

/**
 * A day's entries in a calendar (the one showing unless named), the first of the day first: its
 * trades and runs (and anything he only wrote or pictured), never the box's draft, never the day's
 * own record. Not narrowed by the lens, so a trade's number is the same wherever it is shown.
 */
export function dayTradesOf(day: DayKey, state: TradesState = getTrades(), book: Book = showingBook(state)): Entry[] {
  return dayIndexes[book](bookEntries(state, book), state.config.profile.timeZone).byDay.get(day) ?? NO_TRADES
}

/**
 * A trade's number in its day, from 1 ("Trade 3 of 11"), among the trades that count in the
 * calendar it is shown in; null for anything else (a trade only said, a setup not taken, a note, a draft).
 */
export function tradeNumberOf(id: string, state: TradesState = getTrades()): number | null {
  const entry = state.entries[id]
  const book = entry ? shownIn(entry.data, showingBook(state)) : showingBook(state)
  return dayIndexes[book](bookEntries(state, book), state.config.profile.timeZone).numbers.get(id) ?? null
}

/** The calendar that has trades on `day` when only one has; undefined when both or neither do (book.ts `soleBookOf`). */
export function soleBookOfDay(day: DayKey, state: TradesState = getTrades()): Book | undefined {
  return soleBookOf(allEntries(state), day)
}

// ---------------------------------------------------------------- the journal's clock

export interface ClockQuestion {
  /** The journal's clock (an IANA zone; format.ts `zoneName` says it as a city). */
  journal: string
  /** This computer's clock. */
  computer: string
}

const questionOf = memo((journal: string, computer: string): ClockQuestion => ({ journal, computer }))

/**
 * The one question about the clock (DAY.md 5.11): asked while the journal's clock has not been
 * compared with this computer's and the two differ ("This journal runs on New York time. Your
 * computer is on Chicago time."). Answer with actions.ts `switchClock(question.computer)` or
 * `dismissClockQuestion()`. Null otherwise, and always null for a journal started on 0.3.0.
 */
export function clockQuestion(state: TradesState = getTrades()): ClockQuestion | null {
  if (!state.loaded || state.config.profile.clockChecked === true) return null
  const journal = state.config.profile.timeZone
  const computer = computerZone()
  if (computer === null || sameClock(journal, computer, appNow())) return null
  return questionOf(journal, computer)
}

// ---------------------------------------------------------------- hooks

const dayWatchers = new Set<() => void>()
let dayTimer = 0

/** Every clock's evening open is on a quarter of an hour. */
const DAY_LOOK_MS = 900_000

function lookAtDay(): void {
  window.clearTimeout(dayTimer)
  dayTimer = window.setTimeout(lookAtDay, DAY_LOOK_MS - (appNow() % DAY_LOOK_MS) + 20)
  for (const changed of dayWatchers) changed()
}

/**
 * The trading day turns while the window stays open (5:00 PM Chicago), and nothing else tells the
 * page: a real clock sends no event. One timer for the whole tab looks at each quarter of an hour,
 * and again when the window comes forward or the computer wakes. A view is drawn again only when
 * the day is another one.
 */
function followDay(changed: () => void): () => void {
  dayWatchers.add(changed)
  if (dayWatchers.size === 1) {
    document.addEventListener('visibilitychange', lookAtDay)
    window.addEventListener('focus', lookAtDay)
    lookAtDay()
  }
  return () => {
    dayWatchers.delete(changed)
    if (dayWatchers.size > 0) return
    window.clearTimeout(dayTimer)
    document.removeEventListener('visibilitychange', lookAtDay)
    window.removeEventListener('focus', lookAtDay)
  }
}

/**
 * The app's clock is only ever moved by the automated tests; reading it through the notes'
 * store makes the day-dependent hooks follow when it is.
 */
function useClockOffset(): void {
  useStore((s) => s.clockOffsetMs)
  useSyncExternalStore(followDay, () => todayOf())
}

export const useEntry = (id: string | null): Entry | null => useTrades((s) => entrySeen(id, s))
export const useDraft = (): Entry | null => useTrades((s) => s.draft)
export const useConfig = (): JournalConfig => useTrades((s) => s.config)
export const useLens = (): Lens => useTrades((s) => s.config.ui.lens)
export const useArrangement = (): Arrangement => useTrades((s) => s.config.ui.arrangement)
/** 'r' hides every dollar figure in the tab. */
export const useUnit = (): Lens['unit'] => useTrades((s) => s.config.ui.lens.unit)
export const useAllEntries = (): Entry[] => useTrades(allEntries)
/** Both calendars' entries, each trade once (`tradesOnce`). */
export const useTradesOnce = (): Entry[] => useTrades(tradesOnce)
/** The same as they are stored, and the days' own pages (`allRecords`). */
export const useAllRecords = (): Entry[] => useTrades(allRecords)
/** The calendar showing: Eval | Funded. */
export const useShowingBook = (): Book => useTrades(showingBook)
/** One calendar's live entries (the one showing unless named). */
export const useBookEntries = (book?: Book): Entry[] => useTrades((s) => bookEntries(s, book ?? showingBook(s)))
/** One calendar's day pages, by day (the one showing unless named). */
export const useBookDays = (book?: Book): Record<DayKey, Entry> => useTrades((s) => bookDays(s, book ?? showingBook(s)))

export function useToday(): DayKey {
  useClockOffset()
  return useTrades(todayOf)
}

export function useQueryContext(book?: Book): QueryContext {
  useClockOffset()
  return useTrades((s) => queryContextOf(s, book ?? showingBook(s)))
}

export function useLensEntries(): Entry[] {
  useClockOffset()
  return useTrades(lensEntries)
}

export function useScopeEntries(): Entry[] {
  useClockOffset()
  return useTrades(scopeEntries)
}

export function useLensSummary(): Summary {
  useClockOffset()
  return useTrades(lensSummary)
}

export function useLensFacets(): Facet[] {
  useClockOffset()
  return useTrades(lensFacets)
}

export function useLogRows(): LogRows {
  useClockOffset()
  return useTrades(logRows)
}

export function useLookAlikes(entryId: string): LookAlike[] {
  return useTrades((s) => lookAlikesOf(entryId, s))
}

export const useDayRecord = (day: DayKey, book?: Book): Entry | null => useTrades((s) => dayRecordOf(day, s, book ?? showingBook(s)))
export const useDayTrades = (day: DayKey, book?: Book): Entry[] => useTrades((s) => dayTradesOf(day, s, book ?? showingBook(s)))
export const useTradeNumber = (id: string): number | null => useTrades((s) => tradeNumberOf(id, s))
export const useClockQuestion = (): ClockQuestion | null => useTrades((s) => clockQuestion(s))
/** Whether his rules (the plan) are shown at all: only when he switched "Track my rules" on. */
export const useShowRules = (): boolean => useTrades((s) => s.config.profile.trackRules === true)
