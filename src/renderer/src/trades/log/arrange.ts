/**
 * The Log's arithmetic, kept apart from the drawing so it can be tested on its own: which
 * columns fit a width, what a header click does to the sort, where every row sits in the list,
 * and which rows are near enough to the viewport to be drawn.
 *
 * Everything here is pure. Heights are fixed (a row is 34 px, a group heading 50 px), which is
 * what lets the list hold years of entries: where a row sits is a sum, never a measurement.
 */
import type { Group, Grouping } from '@shared/trades/query'
import type { ColumnKey, Entry, Lens, SortField, SortKey } from '@shared/trades/types'

// ---------------------------------------------------------------- columns

/**
 * A column of the table. The stored arrangement (types.ts `ColumnKey`) names only the columns he
 * can switch on and off; the star, the side, the size, In, Out and the name have no stored key
 * yet, so they are always part of the table and only the width decides whether they show.
 */
export type LogColumn = 'star' | 'date' | 'time' | 'side' | 'size' | 'in' | 'out' | 'setup' | 'confluences' | 'name' | 'accounts' | 'plan' | 'mind' | 'mistakes' | 'r' | 'net'

/** The columns he can switch on and off, as "Columns…" lists them. ('market' is said by the side and the size.) */
export const CHOOSABLE: readonly ColumnKey[] = ['date', 'time', 'r', 'net', 'confluences', 'setup', 'accounts', 'plan', 'mind', 'mistakes']

/** What `columns: null` stands for: the ones on when he has chosen nothing, in priority order (DAY.md 5.5). */
export const DEFAULT_COLUMNS: readonly ColumnKey[] = ['net', 'time', 'r', 'confluences', 'date']

/** Which columns give way last when the window is narrow, while he has chosen nothing. The result is always kept. */
const DEFAULT_PRIORITY: readonly LogColumn[] = ['net', 'time', 'side', 'size', 'star', 'r', 'in', 'out', 'name', 'confluences', 'date']

/** Left to right on screen: what and when, the prices, his tags and name, then the figures that end the row. */
export const VISUAL_ORDER: readonly LogColumn[] = ['star', 'date', 'time', 'side', 'size', 'in', 'out', 'setup', 'confluences', 'name', 'accounts', 'plan', 'mind', 'mistakes', 'r', 'net']

export interface ColumnSpec {
  label: string
  /** Read out and shown in "Columns…" where the heading is short. */
  name: string
  /** The least it needs, and the most it takes, in px. Equal: a fixed column. */
  min: number
  max: number
  align: 'left' | 'right'
  /** What a click on its heading sorts by; null: not sortable. */
  sort: SortField | null
}

export const COLUMNS: Record<LogColumn, ColumnSpec> = {
  star: { label: '', name: 'Starred', min: 22, max: 22, align: 'left', sort: null },
  date: { label: 'Day', name: 'Day', min: 80, max: 92, align: 'left', sort: 'when' },
  time: { label: 'Time', name: 'Time', min: 42, max: 46, align: 'right', sort: 'when' },
  side: { label: 'Side', name: 'Side', min: 58, max: 62, align: 'left', sort: null },
  size: { label: 'Size', name: 'Size', min: 54, max: 64, align: 'left', sort: 'market' },
  in: { label: 'In', name: 'In', min: 68, max: 76, align: 'right', sort: null },
  out: { label: 'Out', name: 'Out', min: 68, max: 76, align: 'right', sort: null },
  setup: { label: 'Setup', name: 'Setup', min: 108, max: 180, align: 'left', sort: 'setup' },
  confluences: { label: 'Confluences', name: 'Confluences', min: 130, max: 260, align: 'left', sort: null },
  // The name takes the stretch between the facts and the figures; this is the least worth showing.
  name: { label: 'Name', name: 'Name', min: 150, max: 150, align: 'left', sort: null },
  accounts: { label: 'Accts', name: 'Accounts', min: 72, max: 80, align: 'left', sort: 'accounts' },
  plan: { label: 'Plan', name: 'Plan', min: 40, max: 48, align: 'left', sort: 'plan' },
  mind: { label: 'Mind', name: 'Mind', min: 90, max: 160, align: 'left', sort: null },
  mistakes: { label: 'Mistakes', name: 'Mistakes', min: 100, max: 180, align: 'left', sort: null },
  r: { label: 'R', name: 'R', min: 50, max: 50, align: 'right', sort: 'r' },
  net: { label: 'Money', name: 'Money', min: 88, max: 88, align: 'right', sort: 'net' }
}

/** The W / L mark ends every row, after the result. */
export const MARK_WIDTH = 32
export const COLUMN_GAP = 10
export const SIDE_PAD = 12

const FIGURES: ReadonlySet<LogColumn> = new Set<LogColumn>(['r', 'net'])
/** Right of the name: what he added to the table himself. */
const AFTER_NAME: ReadonlySet<LogColumn> = new Set<LogColumn>(['accounts', 'plan', 'mind', 'mistakes'])
/** The columns an entry's first words lie over when it says nothing about a trade. They are neighbours on screen. */
const WORDS_OVER: readonly LogColumn[] = ['side', 'size', 'in', 'out', 'setup', 'confluences']

export interface Fit {
  /** The columns showing, left to right (the name among them when there is room for it). */
  columns: LogColumn[]
  /** The stretch between the facts and the figures is wide enough to hold the trade's name. */
  name: boolean
  /** The result column that shows at every width, when he has not hidden both. */
  result: 'net' | 'r' | null
  /** `grid-template-columns` for the heading row and every row alike. */
  template: string
  /** The grid line each showing column starts at. */
  line: Partial<Record<LogColumn, number>>
  /** The line the flexible track starts at: between the facts and the figures. */
  spacer: number
  /** Where the first words of an entry with no trade facts go: from here to the end of the flexible track. */
  wordsFrom: number
  /** The line of the W / L mark, and of the last line of the grid. */
  mark: number
}

/** The columns that have a stored key. */
const STORED: Partial<Record<LogColumn, true>> = { date: true, time: true, setup: true, confluences: true, accounts: true, plan: true, mind: true, mistakes: true, r: true, net: true }

/** The columns he switched on, as far as they apply: no money when dollars are hidden, no plan while rules are not tracked. */
function chosenColumns(chosen: readonly ColumnKey[] | null, unit: Lens['unit'], showRules: boolean): LogColumn[] {
  const seen = new Set<LogColumn>()
  for (const key of chosen ?? DEFAULT_COLUMNS) {
    // 'market' is what the side and the size say now; an unknown key is skipped.
    if (key === 'market' || !(key in COLUMNS)) continue
    if (key === 'net' && unit === 'r') continue
    if (key === 'plan' && !showRules) continue
    seen.add(key)
  }
  return [...seen]
}

/**
 * The order in which columns are given room. Nothing chosen: DAY.md's columns. A stored
 * arrangement of his: what he chose, in his order, with the parts every row has (side, size,
 * star) before it and In, Out and the name after.
 */
export function columnOrder(chosen: readonly ColumnKey[] | null, unit: Lens['unit'], groupedByDay: boolean, showRules = false): LogColumn[] {
  const on = chosenColumns(chosen, unit, showRules)
  const order = chosen === null ? DEFAULT_PRIORITY.filter((key) => !(key in STORED) || on.includes(key)) : (['side', 'size', 'star', ...on, 'in', 'out', 'name'] as LogColumn[])
  const kept = order.filter((key) => !(key === 'date' && groupedByDay))
  // Without day headings a row cannot be placed without its day: it is fitted first.
  return !groupedByDay && kept.includes('date') ? ['date', ...kept.filter((key) => key !== 'date')] : kept
}

/**
 * The columns that fit `width`, taken in priority order and stopped at the first that does not
 * fit (a lower priority never jumps a higher one). The result and the W / L mark always show,
 * so the narrowest window still says how each trade went.
 */
export function fitColumns(width: number, chosen: readonly ColumnKey[] | null, unit: Lens['unit'], groupedByDay: boolean, showRules = false): Fit {
  const order = columnOrder(chosen, unit, groupedByDay, showRules)
  const result: Fit['result'] = unit === 'money' && order.includes('net') ? 'net' : order.includes('r') ? 'r' : null
  // With dollars hidden R is the result, and gets the result's width ("Not taken" has to fit).
  const least = (key: LogColumn): number => (key === 'r' && result === 'r' ? COLUMNS.net.min : COLUMNS[key].min)
  const most = (key: LogColumn): number => (key === 'r' && result === 'r' ? COLUMNS.net.max : COLUMNS[key].max)
  // The mark, and the flexible track between the facts and the figures, each with its gap.
  const room = width - 2 * SIDE_PAD - MARK_WIDTH - COLUMN_GAP
  const shown = new Set<LogColumn>()
  let used = 0
  if (result) {
    shown.add(result)
    used += least(result) + COLUMN_GAP
  }
  for (const key of order) {
    if (shown.has(key)) continue
    // The name lies in the flexible track, whose gap is already counted.
    const need = key === 'name' ? least(key) : least(key) + COLUMN_GAP
    if (used + need > room) break
    shown.add(key)
    used += need
  }
  const columns = VISUAL_ORDER.filter((key) => shown.has(key))
  const track = (key: LogColumn): string => (least(key) === most(key) ? `${least(key)}px` : `minmax(${least(key)}px, ${most(key)}px)`)
  const before = columns.filter((key) => key !== 'name' && !FIGURES.has(key) && !AFTER_NAME.has(key))
  const after = columns.filter((key) => AFTER_NAME.has(key))
  const figures = columns.filter((key) => FIGURES.has(key))
  const line: Fit['line'] = {}
  before.forEach((key, index) => (line[key] = index + 1))
  const spacer = before.length + 1
  if (shown.has('name')) line.name = spacer
  after.forEach((key, index) => (line[key] = spacer + 1 + index))
  figures.forEach((key, index) => (line[key] = spacer + 1 + after.length + index))
  const over = WORDS_OVER.filter((key) => line[key] !== undefined)
  return {
    columns,
    name: shown.has('name'),
    result,
    // The name keeps the room it was fitted with: a long list of confluences gives way to it, not the other way round.
    template: [...before.map(track), shown.has('name') ? `minmax(${COLUMNS.name.min}px, 1fr)` : 'minmax(0, 1fr)', ...after.map(track), ...figures.map(track), `${MARK_WIDTH}px`].join(' '),
    line,
    spacer,
    wordsFrom: over.length > 0 ? line[over[0]!]! : spacer,
    mark: spacer + 1 + after.length + figures.length
  }
}

/** Is this what `null` stands for, so nothing needs storing? */
export function isDefaultColumns(columns: readonly ColumnKey[]): boolean {
  return columns.length === DEFAULT_COLUMNS.length && columns.every((key, index) => key === DEFAULT_COLUMNS[index])
}

/** Move one column a place up or down his priority order. Out of range: unchanged. */
export function moveColumn(columns: readonly ColumnKey[], key: ColumnKey, by: -1 | 1): ColumnKey[] {
  const at = columns.indexOf(key)
  const to = at + by
  if (at === -1 || to < 0 || to >= columns.length) return [...columns]
  const next = [...columns]
  next[at] = next[to]!
  next[to] = key
  return next
}

// ---------------------------------------------------------------- sorting

/**
 * What a click on a heading does: down, up, off. A plain click makes it the only key; with
 * Shift it is added after the keys already there (and steps or leaves on its own).
 */
export function nextSort(sort: readonly SortKey[], by: SortField, additive: boolean): SortKey[] {
  const now = sort.find((key) => key.by === by)
  const step: SortKey | null = !now ? { by, dir: 'desc' } : now.dir === 'desc' ? { by, dir: 'asc' } : null
  if (!additive) return step ? [step] : []
  if (!now) return [...sort, step!]
  return step ? sort.map((key) => (key.by === by ? step : key)) : sort.filter((key) => key.by !== by)
}

/** How a column stands in the sort: its direction and, with several keys, its place among them. */
export function sortState(sort: readonly SortKey[], by: SortField | null): { dir: SortKey['dir']; place: number | null } | null {
  if (by === null) return null
  const at = sort.findIndex((key) => key.by === by)
  if (at === -1) return null
  return { dir: sort[at]!.dir, place: sort.length > 1 ? at + 1 : null }
}

// ---------------------------------------------------------------- the list

export const ROW_HEIGHT = 34
export const GROUP_HEIGHT = 50

/** One thing in the list, with where it sits (px from the top of the list). */
export type LogItem =
  | { kind: 'group'; key: string; top: number; height: number; group: Group }
  | { kind: 'row'; key: string; top: number; height: number; group: Group | null; entry: Entry }
  | { kind: 'tiles'; key: string; top: number; height: number; group: Group | null; entries: Entry[] }

/** A place the selection can be: an entry under a heading (the same entry can stand under several). */
export interface Stop {
  id: string
  group: string | null
  /** Index of the item that draws it. */
  item: number
}

export interface Layout {
  items: LogItem[]
  /** Height of the whole list. */
  height: number
  stops: Stop[]
}

interface Rows {
  entries: Entry[]
  grouping: Pick<Grouping, 'groups'> | null
}

/** The key of a row or a tile: unique also when a grouping repeats rows. */
export const stopKey = (id: string, group: string | null): string => `${group ?? ''}/${id}`

function build(rows: Rows, perItem: number, itemHeight: number, tiles: boolean): Layout {
  const items: LogItem[] = []
  const stops: Stop[] = []
  let top = 0
  const add = (entries: Entry[], group: Group | null): void => {
    for (let at = 0; at < entries.length; at += perItem) {
      const slice = tiles ? entries.slice(at, at + perItem) : null
      const first = entries[at]!
      const groupKey = group?.key ?? null
      if (slice) {
        for (const entry of slice) stops.push({ id: entry.id, group: groupKey, item: items.length })
        items.push({ kind: 'tiles', key: `t:${stopKey(first.id, groupKey)}`, top, height: itemHeight, group, entries: slice })
      } else {
        stops.push({ id: first.id, group: groupKey, item: items.length })
        items.push({ kind: 'row', key: stopKey(first.id, groupKey), top, height: itemHeight, group, entry: first })
      }
      top += itemHeight
    }
  }
  if (!rows.grouping) add(rows.entries, null)
  else {
    for (const group of rows.grouping.groups) {
      items.push({ kind: 'group', key: `g:${group.key}`, top, height: GROUP_HEIGHT, group })
      top += GROUP_HEIGHT
      add(group.entries, group)
    }
  }
  return { items, height: top, stops }
}

/** The table: one row per entry, under its heading when grouped. */
export function layoutTable(rows: Rows): Layout {
  return build(rows, 1, ROW_HEIGHT, false)
}

export const TILE_GAP = 10
/** The two lines under a tile's picture, and its frame. */
export const TILE_TEXT = 54

/**
 * How many tiles across, for the Log's own width (the window less a scrollbar): two in a
 * narrow window, three from about 900 px, four from a 1280 px window.
 */
export function tileColumns(width: number): number {
  return width >= 1260 ? 4 : width >= 880 ? 3 : 2
}

/** A tile's height for the width it gets: a 16:10 picture and its two lines. */
export function tileHeight(width: number, columns: number): number {
  const tile = Math.max(120, (width - 2 * SIDE_PAD - (columns - 1) * TILE_GAP) / columns)
  return Math.round((tile * 10) / 16) + TILE_TEXT
}

/** The pictures: rows of tiles, under the same headings. */
export function layoutTiles(rows: Rows, columns: number, height: number): Layout {
  return build(rows, Math.max(1, columns), height + TILE_GAP, true)
}

/** Where the selection is in `stops`: the same entry under the same heading, else the entry's first place, else -1. */
export function findStop(stops: readonly Stop[], selected: { id: string; group: string | null } | null): number {
  if (!selected) return -1
  let first = -1
  for (let index = 0; index < stops.length; index++) {
    const stop = stops[index]!
    if (stop.id !== selected.id) continue
    if (stop.group === selected.group) return index
    if (first === -1) first = index
  }
  return first
}

/**
 * The items that touch the stretch `from`..`to` (px from the top of the list): [first, end).
 * A binary search, since the items are in order of `top`.
 */
export function windowOf(items: readonly LogItem[], from: number, to: number): [number, number] {
  if (items.length === 0 || to <= from) return [0, 0]
  let low = 0
  let high = items.length
  // The first item whose bottom is below `from`.
  while (low < high) {
    const middle = (low + high) >> 1
    if (items[middle]!.top + items[middle]!.height <= from) low = middle + 1
    else high = middle
  }
  const first = low
  high = items.length
  // The first item that starts at or below `to`.
  while (low < high) {
    const middle = (low + high) >> 1
    if (items[middle]!.top < to) low = middle + 1
    else high = middle
  }
  return [first, low]
}

/** Under this width a heading says only how many trades it holds: the tally would be cut in half. */
export const COMPACT_BELOW = 520

/** Lists this short are drawn whole: nothing is gained by leaving rows out. */
export const WINDOW_FROM = 120
