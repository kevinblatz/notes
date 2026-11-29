/**
 * The Log's arithmetic, kept apart from the drawing so it can be tested on its own: which
 * columns fit a width, what a header click does to the sort, where every row sits in the list,
 * and which rows are near enough to the viewport to be drawn.
 *
 * Everything here is pure. Heights are fixed (a row is 30 px, a group heading 36 px), which is
 * what lets the list hold years of entries: where a row sits is a sum, never a measurement.
 */
import type { Group, Grouping } from '@shared/trades/query'
import type { ColumnKey, Entry, Lens, SortField, SortKey } from '@shared/trades/types'

// ---------------------------------------------------------------- columns

/** The priority order when he has not chosen one (spec 6.4). */
export const DEFAULT_COLUMNS: readonly ColumnKey[] = ['time', 'market', 'setup', 'accounts', 'plan', 'r', 'net', 'date', 'confluences', 'mind', 'mistakes']

/** Left to right on screen. Priority decides WHICH columns show; this decides where: figures always end the row. */
export const VISUAL_ORDER: readonly ColumnKey[] = ['date', 'time', 'market', 'setup', 'confluences', 'accounts', 'plan', 'mind', 'mistakes', 'r', 'net']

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

export const COLUMNS: Record<ColumnKey, ColumnSpec> = {
  date: { label: 'Date', name: 'Date', min: 80, max: 92, align: 'left', sort: 'when' },
  time: { label: 'Time', name: 'Time', min: 44, max: 48, align: 'right', sort: 'when' },
  market: { label: 'Market', name: 'Market and direction', min: 92, max: 104, align: 'left', sort: 'market' },
  setup: { label: 'Setup', name: 'Setup', min: 108, max: 180, align: 'left', sort: 'setup' },
  confluences: { label: 'Confluences', name: 'Confluences', min: 140, max: 250, align: 'left', sort: null },
  accounts: { label: 'Accts', name: 'Accounts', min: 72, max: 80, align: 'left', sort: 'accounts' },
  plan: { label: 'Plan', name: 'Plan', min: 40, max: 48, align: 'left', sort: 'plan' },
  mind: { label: 'Mind', name: 'Mind', min: 90, max: 160, align: 'left', sort: null },
  mistakes: { label: 'Mistakes', name: 'Mistakes', min: 100, max: 180, align: 'left', sort: null },
  r: { label: 'R', name: 'R', min: 58, max: 58, align: 'right', sort: 'r' },
  net: { label: 'Net', name: 'Net', min: 92, max: 92, align: 'right', sort: 'net' }
}

export const MARK_WIDTH = 22
export const COLUMN_GAP = 10
export const SIDE_PAD = 12
/** The first words of the paragraph get a column of their own once this much is left over. */
export const WORDS_MIN = 170

const FIGURES: ReadonlySet<ColumnKey> = new Set<ColumnKey>(['r', 'net'])
/** The columns an entry's first words lie over when it has no market, direction or setup. They are neighbours on screen. */
const WORDS_OVER: readonly ColumnKey[] = ['market', 'setup', 'confluences']

export interface Fit {
  /** The columns showing, left to right. */
  columns: ColumnKey[]
  /** Room is left for the first words of every paragraph. */
  words: boolean
  /** The result column that shows at every width, when he has not hidden both. */
  result: 'net' | 'r' | null
  /** `grid-template-columns` for the heading row and every row alike. */
  template: string
  /** The grid line each showing column starts at (the mark is at line 1). */
  line: Partial<Record<ColumnKey, number>>
  /** The line the flexible track starts at: between the facts and the figures. */
  spacer: number
  /** Where the first words of an entry without market or setup go: from the first of those columns to after the last. */
  wordsFrom: number
  wordsTo: number
}

/** His priority order, as far as it applies: no Net when dollars are hidden, no Date under day headings. */
export function columnOrder(chosen: readonly ColumnKey[] | null, unit: Lens['unit'], groupedByDay: boolean): ColumnKey[] {
  const seen = new Set<ColumnKey>()
  const order: ColumnKey[] = []
  for (const key of chosen ?? DEFAULT_COLUMNS) {
    if (!(key in COLUMNS) || seen.has(key)) continue
    seen.add(key)
    if (key === 'net' && unit === 'r') continue
    if (key === 'date' && groupedByDay) continue
    order.push(key)
  }
  // Without day headings a row cannot be placed without its date: it is fitted first.
  if (!groupedByDay && seen.has('date')) return ['date', ...order.filter((key) => key !== 'date')]
  return order
}

/**
 * The columns that fit `width`, taken in priority order and stopped at the first that does not
 * fit (a lower priority never jumps a higher one). The mark and the result always show, so the
 * narrowest window still says how each entry went.
 */
export function fitColumns(width: number, chosen: readonly ColumnKey[] | null, unit: Lens['unit'], groupedByDay: boolean): Fit {
  const order = columnOrder(chosen, unit, groupedByDay)
  const result: Fit['result'] = unit === 'money' && order.includes('net') ? 'net' : order.includes('r') ? 'r' : null
  // With dollars hidden R is the result, and gets the result's width ("Not taken" has to fit).
  const least = (key: ColumnKey): number => (key === 'r' && result === 'r' ? COLUMNS.net.min : COLUMNS[key].min)
  const most = (key: ColumnKey): number => (key === 'r' && result === 'r' ? COLUMNS.net.max : COLUMNS[key].max)
  // The mark, and the flexible track between the facts and the figures, with its gap.
  const room = width - 2 * SIDE_PAD - MARK_WIDTH - COLUMN_GAP
  const shown = new Set<ColumnKey>()
  let used = 0
  if (result) {
    shown.add(result)
    used += least(result) + COLUMN_GAP
  }
  for (const key of order) {
    if (shown.has(key)) continue
    const need = least(key) + COLUMN_GAP
    if (used + need > room) break
    shown.add(key)
    used += need
  }
  const columns = VISUAL_ORDER.filter((key) => shown.has(key))
  const widest = columns.reduce((sum, key) => sum + most(key) + COLUMN_GAP, 0)
  const track = (key: ColumnKey): string => (least(key) === most(key) ? `${least(key)}px` : `minmax(${least(key)}px, ${most(key)}px)`)
  const facts = columns.filter((key) => !FIGURES.has(key))
  const figures = columns.filter((key) => FIGURES.has(key))
  const line: Fit['line'] = {}
  facts.forEach((key, index) => (line[key] = index + 2))
  const spacer = facts.length + 2
  figures.forEach((key, index) => (line[key] = spacer + 1 + index))
  const idea = WORDS_OVER.filter((key) => line[key] !== undefined)
  return {
    columns,
    words: room - widest >= WORDS_MIN,
    result,
    template: [`${MARK_WIDTH}px`, ...facts.map(track), 'minmax(0, 1fr)', ...figures.map(track)].join(' '),
    line,
    spacer,
    wordsFrom: idea.length > 0 ? line[idea[0]!]! : spacer,
    wordsTo: idea.length > 0 ? line[idea[idea.length - 1]!]! + 1 : spacer + 1
  }
}

/** Is this the default order, so nothing needs storing? */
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

export const ROW_HEIGHT = 30
export const GROUP_HEIGHT = 36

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

/** Lists this short are drawn whole: nothing is gained by leaving rows out. */
export const WINDOW_FROM = 120
