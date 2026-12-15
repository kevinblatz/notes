/**
 * What the views read from the journal's store. Every list, sum and facet is worked out here by
 * the pure modules, and remembered for as long as what it was made from is the same object:
 * `entries` (which only changes when an entry does, never while he types in the box), the
 * config's lists, the lens, and today's trading day.
 *
 * CONTRACT for the views (stage B). Hooks re-render only when their result changes:
 *
 *   useEntry(id)            one entry (the draft included), or null
 *   useAllEntries()         every live entry, in no particular order
 *   useQueryContext()       the QueryContext for query.ts and stats.ts (config, today, the lens's scope, tells)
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
 *   useDayRecord(day)       the day's own record (his words about the day, its pictures, its notes), or null
 *   useDayTrades(day)       that day's entries (trades and runs, never a draft or a day record) in time order,
 *                           whatever the lens: the day page's cards and "Trade 3 of 11" count the same list
 *   useTradeNumber(id)      a trade's 1-based number among its day's trades that count, or null
 *   useClockQuestion()      { journal, computer } (two IANA zones) while the journal's clock has not been
 *                           compared with a computer on another clock; null otherwise
 *   useShowRules()          profile.trackRules === true: the plan is shown nowhere otherwise
 *
 * The same answers without a hook, for actions: the functions taking a TradesState.
 */
import { compareWhen, facetCounts, filterEntries, groupEntries, isLive, queryContext, searchEntries, sortEntries, summarize, tradeNumbers, type Facet, type Grouping, type QueryContext, type Summary } from '@shared/trades/query'
import { findLookAlikes, type LookAlike } from '@shared/trades/similar'
import { computerZone, sameClock, tradingDayAt } from '@shared/trades/time'
import type { Arrangement, DayKey, Dimension, Entry, JournalConfig, Lens, SortKey } from '@shared/trades/types'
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

/** Today's trading day on the journal's clock. Worked out when asked, so it is right after midnight too. */
export function todayOf(state: TradesState = getTrades()): DayKey {
  return tradingDayAt(appNow(), state.config.profile.timeZone)
}

const listEntries = memo((entries: Record<string, Entry>): Entry[] => Object.values(entries))

/** Every live entry (no draft, nothing from Trash), in no particular order. */
export function allEntries(state: TradesState = getTrades()): Entry[] {
  return listEntries(state.entries)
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

const contextOf = memo((entries: Entry[], config: JournalConfig, today: DayKey, scope: Lens['scope']): QueryContext => queryContext(config, entries, today, scope))

export function queryContextOf(state: TradesState = getTrades()): QueryContext {
  return contextOf(allEntries(state), stableConfig(state.config), todayOf(state), state.config.ui.lens.scope)
}

// Keyed on the parts of the lens that choose entries, never on the lens object: $ | R makes a new
// lens and must leave the same entries array (and so the Log, Stats and Study as they are).
const filterMemo = memo((entries: Entry[], scope: Lens['scope'], period: Lens['period'], filters: Lens['filters'], ctx: QueryContext): Entry[] =>
  filterEntries(entries, { scope, period, filters, unit: 'money' }, ctx)
)

/** The entries the lens lets through. */
export function lensEntries(state: TradesState = getTrades()): Entry[] {
  const lens = state.config.ui.lens
  return filterMemo(allEntries(state), lens.scope, lens.period, lens.filters, queryContextOf(state))
}

const ALL_TIME: Lens['period'] = { type: 'all' }
const scopeMemo = memo((entries: Entry[], scope: Lens['scope'], filters: Lens['filters'], ctx: QueryContext): Entry[] =>
  filterEntries(entries, { scope, period: ALL_TIME, filters, unit: 'money' }, ctx)
)

/** The lens without its period: the Calendar shows every month under the same accounts and filters. */
export function scopeEntries(state: TradesState = getTrades()): Entry[] {
  const lens = state.config.ui.lens
  return scopeMemo(allEntries(state), lens.scope, lens.filters, queryContextOf(state))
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

/** Newest first when no column is sorted: the Log is never in "no particular order". */
const WHEN_DESC: SortKey[] = [{ by: 'when', dir: 'desc' }]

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

/** The entry logged last among those with accounts: a new entry starts with its accounts and size (spec 3.3). */
export function lastEntryWithLegs(state: TradesState = getTrades()): Entry | null {
  return lastWithLegs(allEntries(state))
}

/** Look-alikes are asked for one entry at a time (a receipt, an entry page); kept until an entry or the config changes. */
const lookAlikeCache = { entries: null as Entry[] | null, config: null as JournalConfig | null, found: new Map<string, LookAlike[]>() }
const NO_LOOK_ALIKES: LookAlike[] = []

export function lookAlikesOf(entryId: string, state: TradesState = getTrades()): LookAlike[] {
  const entries = allEntries(state)
  const config = stableConfig(state.config)
  if (lookAlikeCache.entries !== entries || lookAlikeCache.config !== config) {
    lookAlikeCache.entries = entries
    lookAlikeCache.config = config
    lookAlikeCache.found.clear()
  }
  let found = lookAlikeCache.found.get(entryId)
  if (!found) {
    const entry = state.entries[entryId]
    found = entry ? findLookAlikes(entry, entries, config) : NO_LOOK_ALIKES
    lookAlikeCache.found.set(entryId, found.length > 0 ? found : NO_LOOK_ALIKES)
  }
  return found.length > 0 ? found : NO_LOOK_ALIKES
}

// ---------------------------------------------------------------- days

/** A day's own record, or null when nothing was ever put on the day. (One that holds nothing is not shown: sanitize.ts `isEmptyDay`.) */
export function dayRecordOf(day: DayKey, state: TradesState = getTrades()): Entry | null {
  return state.days[day] ?? null
}

const NO_TRADES: Entry[] = []

/** Every entry by its day, each day in time order (the Log's "when"), and each trade's number in its day (query.ts `tradeNumbers`). */
const dayIndex = memo((entries: Entry[], zone: string): { byDay: Map<DayKey, Entry[]>; numbers: Map<string, number> } => {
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
 * A day's entries, the first of the day first: its trades and runs (and anything he only wrote
 * or pictured), never the box's draft, never the day's own record. Not narrowed by the lens, so
 * a trade's number is the same wherever it is shown.
 */
export function dayTradesOf(day: DayKey, state: TradesState = getTrades()): Entry[] {
  return dayIndex(allEntries(state), state.config.profile.timeZone).byDay.get(day) ?? NO_TRADES
}

/** A trade's number in its day, from 1 ("Trade 3 of 11"), among the trades that count; null for anything else (a trade only said, a setup not taken, a note, a draft). */
export function tradeNumberOf(id: string, state: TradesState = getTrades()): number | null {
  return dayIndex(allEntries(state), state.config.profile.timeZone).numbers.get(id) ?? null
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

/**
 * The app's clock is only ever moved by the automated tests; reading it through the notes'
 * store makes the day-dependent hooks follow when it is.
 */
function useClockOffset(): void {
  useStore((s) => s.clockOffsetMs)
}

export const useEntry = (id: string | null): Entry | null => useTrades((s) => (id === null ? null : entryById(id, s)))
export const useDraft = (): Entry | null => useTrades((s) => s.draft)
export const useConfig = (): JournalConfig => useTrades((s) => s.config)
export const useLens = (): Lens => useTrades((s) => s.config.ui.lens)
export const useArrangement = (): Arrangement => useTrades((s) => s.config.ui.arrangement)
/** 'r' hides every dollar figure in the tab. */
export const useUnit = (): Lens['unit'] => useTrades((s) => s.config.ui.lens.unit)
export const useAllEntries = (): Entry[] => useTrades(allEntries)

export function useToday(): DayKey {
  useClockOffset()
  return useTrades(todayOf)
}

export function useQueryContext(): QueryContext {
  useClockOffset()
  return useTrades(queryContextOf)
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

export const useDayRecord = (day: DayKey): Entry | null => useTrades((s) => dayRecordOf(day, s))
export const useDayTrades = (day: DayKey): Entry[] => useTrades((s) => dayTradesOf(day, s))
export const useTradeNumber = (id: string): number | null => useTrades((s) => tradeNumberOf(id, s))
export const useClockQuestion = (): ClockQuestion | null => useTrades((s) => clockQuestion(s))
/** Whether his rules (the plan) are shown at all: only when he switched "Track my rules" on. */
export const useShowRules = (): boolean => useTrades((s) => s.config.profile.trackRules === true)
