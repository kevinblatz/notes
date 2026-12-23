/**
 * What the trade page (DAY.md 5.4) works out about one trade, as plain functions: no React, no
 * store. The figures themselves come from math.ts, query.ts and time.ts and are written by
 * format.ts; this only arranges them for the page:
 *
 *   the numbers     In and Out with their times, stop and target, how long it was held; a run's
 *                   window and counts
 *   the place       its session and killzones
 *   the chips       his lists as things to tick: the ones on first, then the rest, most used first
 *   a mark          what the trades with one tag made, and the filter that shows them
 *   the walk        going through a day: what was done, said in one line
 */
import { INSTRUMENTS, type InstrumentKey } from '@shared/risk'
import { riskStopOf } from '@shared/trades/math'
import { filterEntries, hasTradeFacts, realStartMin, summarize, type QueryContext, type Summary } from '@shared/trades/query'
import { setByHand } from '@shared/trades/reader/apply'
import { sessionOf, windowsAt } from '@shared/trades/time'
import type { Dimension, Entry, EntryData, Filter, JournalConfig, Lens, ListItem, Origin, Profile, ScalarField } from '@shared/trades/types'
import type { FieldId } from '../facts/model'
import { beforeFeesOf, clock, clockRange, count, distance, heldFor, price } from '../format'
import type { MarkKind, TextMark } from '../ui/marks'

// ---------------------------------------------------------------- the numbers

export interface Cell {
  /** The editor a click opens (facts/FactEditor). */
  field: FieldId
  /** What it is, for a screen reader and the tooltip: "In price". */
  name: string
  /** As drawn; '' when the trade does not have it. */
  text: string
  /** Not his own: a default (his usual stop, the time it was logged). */
  dim: boolean
  /** The reading that put it there, when it came from his words. */
  key: string | null
}

export interface NumberRow {
  id: 'in' | 'out' | 'stop' | 'target' | 'window' | 'count'
  label: string
  cells: Cell[]
  /** Worked out, beside the row: how long it was held. */
  note: string | null
}

const originOf = (data: EntryData, field: ScalarField): Origin | undefined => data.origins[field]

function cell(data: EntryData, origin: ScalarField, field: FieldId, name: string, text: string | null): Cell {
  const from = originOf(data, origin)
  return { field, name, text: text ?? '', dim: text !== null && from?.from === 'default', key: text !== null && from?.from === 'words' ? from.key : null }
}

/** How long the trade was held, in ms: exact from the file's own moments, else from the two times he gave. */
export function heldMs(data: Pick<EntryData, 'imported' | 'entryMin' | 'exitMin'>): number | null {
  const file = data.imported
  if (file && file.tOut !== null && file.tOut >= file.tIn) return file.tOut - file.tIn
  if (data.entryMin === null || data.exitMin === null) return null
  // Out before In on the clock: held over midnight.
  const minutes = data.exitMin >= data.entryMin ? data.exitMin - data.entryMin : data.exitMin + 1440 - data.entryMin
  return minutes * 60_000
}

/**
 * The rows of numbers under the money. A trade always has In, Out, Stop and Target (an empty
 * cell is drawn as a quiet dash he can click); a run has its window and its counts instead. The
 * stop is the one R rests on: with none of its own, a file's trade shows his usual stop (dim). One
 * he moved on the way is only a quiet note beside it, never the risk he took.
 */
export function numberRows(data: EntryData, profile: Pick<Profile, 'usualStop'>): NumberRow[] {
  if (data.kind === 'run') {
    const window = data.windowStartMin !== null && data.windowEndMin !== null ? clockRange(data.windowStartMin, data.windowEndMin) : null
    const trades =
      data.tradeCountMin !== null && data.tradeCountMax !== null ? (data.tradeCountMin === data.tradeCountMax ? count(data.tradeCountMin, 'trade', 'trades') : `${data.tradeCountMin}–${data.tradeCountMax} trades`) : null
    const counts = [
      cell(data, 'tradeCount', 'tradeCount', 'Trades', trades),
      cell(data, 'winners', 'winners', 'Winners', data.winners === null ? null : count(data.winners, 'winner', 'winners')),
      cell(data, 'losers', 'losers', 'Losers', data.losers === null ? null : count(data.losers, 'loser', 'losers')),
      cell(data, 'breakevens', 'breakevens', 'Breakeven', data.breakevens === null ? null : `${data.breakevens} breakeven`)
    ]
    return [
      { id: 'window', label: 'From', cells: [cell(data, 'window', 'window', 'Time window', window)], note: null },
      // The count leads; winners, losers and breakeven show once they are known.
      { id: 'count', label: 'Trades', cells: counts.filter((item, index) => index === 0 || item.text !== ''), note: null }
    ]
  }
  const usual = data.stopPrice === null && data.stopDistance === null ? riskStopOf(data, profile) : null
  const stop: Cell =
    data.stopPrice === null && data.stopDistance !== null
      ? cell(data, 'stopDistance', 'stopDistance', 'Stop in points', `${distance(data.stopDistance)} pts`)
      : usual !== null
        ? { field: 'stopDistance', name: 'Stop in points', text: `${distance(usual.distance)} pts`, dim: true, key: null }
      : cell(data, 'stopPrice', 'stopPrice', 'Stop', data.stopPrice === null ? null : price(data.stopPrice))
  return [
    {
      id: 'in',
      label: 'In',
      cells: [cell(data, 'entryPrice', 'entryPrice', 'In price', data.entryPrice === null ? null : price(data.entryPrice)), cell(data, 'entryMin', 'entryMin', 'Time in', data.entryMin === null ? null : clock(data.entryMin))],
      note: null
    },
    {
      id: 'out',
      label: 'Out',
      cells: [cell(data, 'exitPrice', 'exitPrice', 'Out price', data.exitPrice === null ? null : price(data.exitPrice)), cell(data, 'exitMin', 'exitMin', 'Time out', data.exitMin === null ? null : clock(data.exitMin))],
      note: heldFor(heldMs(data))
    },
    { id: 'stop', label: 'Stop', cells: [stop], note: movedNote(data) },
    { id: 'target', label: 'Target', cells: [cell(data, 'targetPrice', 'targetPrice', 'Target', data.targetPrice === null ? null : price(data.targetPrice))], note: null }
  ]
}

/** "moved to 6899.50": where the stop he moved ended, as the file tells it; null when he did not move it. */
function movedNote(data: EntryData): string | null {
  const moved = data.imported?.stopMoved
  if (!moved) return null
  return moved.last == null ? 'moved' : `moved to ${price(moved.last)}`
}

/** True when the page should draw the rows of numbers at once: a trade with facts, a run, anything from a file. */
export function hasNumbers(data: EntryData): boolean {
  return data.kind === 'run' || !!data.imported || hasTradeFacts(data)
}

/** "2 MES", "MES", "2 contracts": the size and the market on one line; null when neither is known. */
export function sizeLine(data: Pick<EntryData, 'contracts' | 'instrument'>): string | null {
  if (data.contracts === null && data.instrument === null) return null
  if (data.instrument === null) return count(data.contracts!, 'contract', 'contracts')
  return data.contracts === null ? data.instrument : `${data.contracts} ${data.instrument}`
}

// ---------------------------------------------------------------- the place

export interface Place {
  /** The session's name; null when no time places it. */
  session: string | null
  /** He said the session himself (it can be changed back to the time's own). */
  sessionSaid: boolean
  killzones: string[]
}

/** The session and the killzones the trade's time falls in, by his own windows. */
export function placeOf(data: EntryData, config: Pick<JournalConfig, 'windows'>): Place {
  const start = realStartMin(data)
  const id = data.session ?? (start === null ? null : sessionOf({ session: null, kind: 'trade', entryMin: start, windowStartMin: null }, config.windows))
  const session = id === null ? null : (config.windows.find((window) => window.id === id)?.name ?? id)
  return { session, sessionSaid: data.session !== null, killzones: windowsAt(start, config.windows, 'killzone').map((window) => window.name) }
}

/**
 * What is said of the place, the session first. A session whose name a killzone's name begins with
 * is said by that killzone, never twice: "NY AM killzone", not "NY AM · NY AM killzone".
 */
export function placeParts({ session, killzones }: Place): string[] {
  const name = session?.trim().toLowerCase() ?? ''
  const own = name === '' ? undefined : killzones.find((zone) => zone.trim().toLowerCase().startsWith(name))
  return [own ?? session, ...killzones.filter((zone) => zone !== own)].filter((part): part is string => !!part)
}

/** The same in one line: "NY AM killzone", "London · Silver bullet"; '' when no time places the trade. */
export const placeLine = (place: Place): string => placeParts(place).join(' · ')

// ---------------------------------------------------------------- micro or mini

/**
 * The one question the page may ask: a trade made from his words (no file) that does not say
 * which contract. With a market only assumed, the two sizes of that market; with none, all four.
 * Null when there is nothing to ask.
 */
export function sizeQuestion(data: EntryData): InstrumentKey[] | null {
  if (data.kind !== 'trade' || data.missed || data.imported || !hasTradeFacts(data)) return null
  if (data.instrument === null) return ['MES', 'ES', 'MNQ', 'NQ']
  if (data.origins.instrument?.from !== 'default') return null
  return data.instrument === 'MES' || data.instrument === 'ES' ? ['MES', 'ES'] : ['MNQ', 'NQ']
}

/** "MES · micro, $5 a point". */
export function contractHint(key: InstrumentKey): string {
  const micro = key === 'MES' || key === 'MNQ'
  return `${micro ? 'Micro' : 'Mini'}, $${INSTRUMENTS[key].pointValueCents / 100} a point`
}

// ---------------------------------------------------------------- the chips

export type ChipList = 'confluences' | 'setups' | 'states' | 'mistakes'

export interface TickChip {
  /** The list item's id. */
  id: string
  /** Unique among the chips of one row (a confluence said on two timeframes is two chips). */
  key: string
  text: string
  on: boolean
  /** Ticked by the reader, from his words (it can be unticked like any other). */
  fromWords: boolean
}

const nameOf = (list: readonly ListItem[], id: string): string => list.find((item) => item.id === id)?.name ?? id

/** How many entries use each item of a list (the most used lead the unticked chips). */
export function usageOf(entries: readonly Entry[], list: ChipList): Map<string, number> {
  const counts = new Map<string, number>()
  const add = (id: string): void => void counts.set(id, (counts.get(id) ?? 0) + 1)
  for (const entry of entries) {
    const data = entry.data
    if (data.draft || data.kind === 'day') continue
    if (list === 'setups') {
      if (data.setup) add(data.setup)
    } else for (const id of new Set(data[list].map((item) => item.id))) add(id)
  }
  return counts
}

/**
 * One row of chips: what is on the trade first, in the order it was put on; then the rest of his
 * list (never an archived item), most used first, the list's own order on a tie.
 */
export function tickChips(data: EntryData, config: JournalConfig, list: ChipList, counts: ReadonlyMap<string, number>): TickChip[] {
  const items = config[list]
  const on: TickChip[] =
    list === 'setups'
      ? data.setup === null
        ? []
        : [{ id: data.setup, key: data.setup, text: nameOf(items, data.setup), on: true, fromWords: data.origins.setup?.from === 'words' }]
      : list === 'confluences'
        ? data.confluences.map((item) => ({ id: item.id, key: `${item.id}@${item.tf ?? ''}`, text: item.tf ? `${nameOf(items, item.id)} ${item.tf}` : nameOf(items, item.id), on: true, fromWords: item.origin?.from === 'words' }))
        : list === 'states'
          ? data.states.map((item) => ({ id: item.id, key: `${item.id}@${item.phase ?? ''}`, text: item.phase ? `${nameOf(items, item.id)} · ${item.phase}` : nameOf(items, item.id), on: true, fromWords: item.origin?.from === 'words' }))
          : data.mistakes.map((item) => ({ id: item.id, key: item.id, text: nameOf(items, item.id), on: true, fromWords: item.origin?.from === 'words' }))
  const taken = new Set(on.map((chip) => chip.id))
  const rest = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.archived && !taken.has(item.id))
    .sort((a, b) => (counts.get(b.item.id) ?? 0) - (counts.get(a.item.id) ?? 0) || a.index - b.index)
    .map(({ item }): TickChip => ({ id: item.id, key: item.id, text: item.name, on: false, fromWords: false }))
  return [...on, ...rest]
}

/**
 * One click on a chip: on becomes off, off becomes on, set by hand (reader/apply `setByHand`), so
 * a value the reader ticked and he unticked is remembered as turned down and is not read again.
 * A setup is one of: ticking another replaces it.
 */
export function tickChip(data: EntryData, list: ChipList, chip: Pick<TickChip, 'id' | 'key' | 'on'>, config: Pick<JournalConfig, 'rules' | 'profile'>): EntryData {
  if (list === 'setups') return setByHand(data, 'setup', chip.on ? null : chip.id, config)
  if (list === 'confluences') {
    const next = chip.on ? data.confluences.filter((item) => `${item.id}@${item.tf ?? ''}` !== chip.key) : [...data.confluences, { id: chip.id, tf: null }]
    return setByHand(data, 'confluences', next, config)
  }
  if (list === 'states') {
    const next = chip.on ? data.states.filter((item) => `${item.id}@${item.phase ?? ''}` !== chip.key) : [...data.states, { id: chip.id, phase: null }]
    return setByHand(data, 'states', next, config)
  }
  const next = chip.on ? data.mistakes.filter((item) => item.id !== chip.id) : [...data.mistakes, { id: chip.id }]
  return setByHand(data, 'mistakes', next, config)
}

/** "Tick FVG", "Untick FVG": the undo step's name. */
export function tickLabel(chip: Pick<TickChip, 'text' | 'on'>): string {
  return `${chip.on ? 'Untick' : 'Tick'} ${chip.text}`
}

// ---------------------------------------------------------------- a mark on his words

const MARK_DIMENSION: Partial<Record<MarkKind, Dimension>> = { confluence: 'confluence', setup: 'setup', state: 'state', mistake: 'mistake' }
const MARK_LIST: Partial<Record<MarkKind, ChipList>> = { confluence: 'confluences', setup: 'setups', state: 'states', mistake: 'mistakes' }

/** The filter that shows every trade with the tag a mark stands for; null for a mark that is no tag. */
export function markFilter(mark: Pick<TextMark, 'kind' | 'id'>): Filter | null {
  const dim = MARK_DIMENSION[mark.kind]
  return dim && mark.id ? { dim, values: [mark.id], not: false } : null
}

export interface MarkStats {
  /** The tag's name in his list. */
  name: string
  filter: Filter
  /** Trades with the tag under the lens's accounts and period, the ones he did not take left out. */
  trades: number
  wins: number
  losses: number
  /** What they made; null when none of them has a money result. */
  netCents: number | null
  beforeFees: boolean | 'some'
  summary: Summary
}

/**
 * What the trades with this tag made, under the lens's accounts and period (its other filters
 * are left out: "Show them" replaces them with this one). The figures are `summarize`'s own.
 */
export function markStats(mark: Pick<TextMark, 'kind' | 'id'>, entries: readonly Entry[], lens: Pick<Lens, 'scope' | 'period'>, ctx: QueryContext): MarkStats | null {
  const filter = markFilter(mark)
  const list = MARK_LIST[mark.kind]
  if (!filter || !list) return null
  const tagged = filterEntries(entries, { scope: lens.scope, period: lens.period, filters: [filter], unit: 'money' }, ctx)
  const summary = summarize(tagged, ctx)
  return {
    name: nameOf(ctx.config[list], mark.id!),
    filter,
    trades: summary.trades,
    wins: summary.wins,
    losses: summary.losses,
    netCents: summary.netEntries > 0 ? summary.net : null,
    beforeFees: beforeFeesOf(summary),
    summary
  }
}

// ---------------------------------------------------------------- going through the day

export interface WalkTally {
  written: number
  skipped: number
}

/** The one line after the last trade: "Notes on 3 trades. 2 skipped." */
export function walkLine(tally: WalkTally): string {
  const wrote = tally.written === 0 ? 'No notes added' : `Notes on ${count(tally.written, 'trade', 'trades')}`
  return tally.skipped > 0 ? `${wrote}. ${tally.skipped} skipped.` : `${wrote}.`
}
