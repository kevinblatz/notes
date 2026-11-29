/**
 * The Log's arithmetic (trades/log/arrange.ts): which columns fit, what a heading click does to
 * the sort, where rows sit, and which of them are near the viewport.
 */
import { describe, expect, it } from 'vitest'
import { groupEntries, sortEntries } from '@shared/trades/query'
import type { ColumnKey, SortKey } from '@shared/trades/types'
import {
  COLUMNS,
  COLUMN_GAP,
  DEFAULT_COLUMNS,
  GROUP_HEIGHT,
  MARK_WIDTH,
  ROW_HEIGHT,
  SIDE_PAD,
  TILE_GAP,
  VISUAL_ORDER,
  columnOrder,
  findStop,
  fitColumns,
  isDefaultColumns,
  layoutTable,
  layoutTiles,
  moveColumn,
  nextSort,
  sortState,
  tileColumns,
  tileHeight,
  windowOf
} from '../../../src/renderer/src/trades/log/arrange'
import { contextFor, entry, generated, trade } from './fixtures'

/** The least width the given columns need, as the fit counts it. */
const needs = (keys: ColumnKey[]): number => 2 * SIDE_PAD + MARK_WIDTH + COLUMN_GAP + keys.reduce((sum, key) => sum + COLUMNS[key].min + COLUMN_GAP, 0)

describe('columns', () => {
  it('every column has a place on screen and in the default priority', () => {
    expect([...VISUAL_ORDER].sort()).toEqual(Object.keys(COLUMNS).sort())
    expect([...DEFAULT_COLUMNS].sort()).toEqual(Object.keys(COLUMNS).sort())
    expect(DEFAULT_COLUMNS.slice(0, 7)).toEqual(['time', 'market', 'setup', 'accounts', 'plan', 'r', 'net'])
  })

  it('at 420 px: the mark, time, market and the result; nothing else', () => {
    // 410: the window less a scrollbar.
    const fit = fitColumns(410, null, 'money', true)
    expect(fit.columns).toEqual(['time', 'market', 'net'])
    expect(fit.result).toBe('net')
    expect(fit.words).toBe(false)
    expect(fit.template).toBe('22px minmax(44px, 48px) minmax(92px, 104px) minmax(0, 1fr) 92px')
  })

  it('at 680 px the seven first columns; at 960 ten; wide, all of them and the words', () => {
    expect(fitColumns(670, null, 'money', true).columns).toEqual(['time', 'market', 'setup', 'accounts', 'plan', 'r', 'net'])
    expect(fitColumns(950, null, 'money', true).columns).toEqual(['time', 'market', 'setup', 'confluences', 'accounts', 'plan', 'mind', 'r', 'net'])
    const wide = fitColumns(1900, null, 'money', false)
    expect(wide.columns).toEqual(VISUAL_ORDER)
    expect(wide.words).toBe(true)
    expect(fitColumns(1300, null, 'money', true).words).toBe(false)
  })

  it('never asks for more than the width it was given, from 420 to 2600 px', () => {
    for (let width = 400; width <= 2600; width += 7) {
      for (const unit of ['money', 'r'] as const) {
        const fit = fitColumns(width, null, unit, width % 2 === 0)
        // In R mode the R column is as wide as Net.
        const least = needs(fit.columns) + (fit.result === 'r' ? COLUMNS.net.min - COLUMNS.r.min : 0)
        expect(least, `${width} ${unit}`).toBeLessThanOrEqual(width)
      }
    }
  })

  it('stops at the first column that does not fit: a lower priority never jumps a higher one', () => {
    const order: ColumnKey[] = ['confluences', 'time', 'net']
    // Room for the result and time, not for confluences: time is NOT shown in its place.
    const fit = fitColumns(needs(['net', 'time']) + 20, order, 'money', true)
    expect(fit.columns).toEqual(['net'])
    expect(fitColumns(needs(['net', 'confluences', 'time']), order, 'money', true).columns).toEqual(['time', 'confluences', 'net'])
  })

  it('with dollars hidden there is no Net column and R is the result, at the result’s width', () => {
    const fit = fitColumns(410, null, 'r', true)
    expect(fit.columns).toEqual(['time', 'market', 'r'])
    expect(fit.result).toBe('r')
    expect(fit.template.endsWith('minmax(0, 1fr) 92px')).toBe(true)
    expect(fitColumns(1900, null, 'r', false).columns).not.toContain('net')
  })

  it('under day headings the date is not repeated; without them it is fitted first', () => {
    expect(columnOrder(null, 'money', true)).not.toContain('date')
    expect(columnOrder(null, 'money', false)[0]).toBe('date')
    expect(fitColumns(410, null, 'money', false).columns).toEqual(['date', 'time', 'market', 'net'])
    expect(fitColumns(360, null, 'money', false).columns).toEqual(['date', 'time', 'net'])
    // Hidden by him: it stays hidden.
    expect(columnOrder(['time', 'net'], 'money', false)).toEqual(['time', 'net'])
  })

  it('his own choice: hidden columns stay out, and with both figures hidden nothing is pinned', () => {
    const fit = fitColumns(1900, ['setup', 'market'], 'money', true)
    expect(fit.columns).toEqual(['market', 'setup'])
    expect(fit.result).toBeNull()
    expect(fitColumns(1900, ['setup', 'r'], 'money', true).result).toBe('r')
    // Junk and repeats in a stored list are ignored.
    expect(columnOrder(['time', 'time', 'nope' as ColumnKey, 'net'], 'money', true)).toEqual(['time', 'net'])
  })

  it('grid lines: the mark at 1, facts from 2, the flexible track, then the figures', () => {
    const fit = fitColumns(670, null, 'money', true)
    expect(fit.line).toEqual({ time: 2, market: 3, setup: 4, accounts: 5, plan: 6, r: 8, net: 9 })
    expect(fit.spacer).toBe(7)
    // First words lie over market and setup (confluences is not showing).
    expect([fit.wordsFrom, fit.wordsTo]).toEqual([3, 5])
    const bare = fitColumns(1900, ['time', 'net'], 'money', true)
    expect([bare.wordsFrom, bare.wordsTo]).toEqual([bare.spacer, bare.spacer + 1])
  })

  it('moving a column and knowing the default order', () => {
    expect(moveColumn(['time', 'market', 'net'], 'net', -1)).toEqual(['time', 'net', 'market'])
    expect(moveColumn(['time', 'market', 'net'], 'time', -1)).toEqual(['time', 'market', 'net'])
    expect(moveColumn(['time', 'market', 'net'], 'net', 1)).toEqual(['time', 'market', 'net'])
    expect(moveColumn(['time'], 'setup', 1)).toEqual(['time'])
    expect(isDefaultColumns([...DEFAULT_COLUMNS])).toBe(true)
    expect(isDefaultColumns(DEFAULT_COLUMNS.slice(1))).toBe(false)
    expect(isDefaultColumns(moveColumn(DEFAULT_COLUMNS, 'time', 1))).toBe(false)
  })
})

describe('sorting by a heading', () => {
  const when: SortKey[] = [{ by: 'when', dir: 'desc' }]

  it('a click sorts down, up, off', () => {
    const down = nextSort([], 'net', false)
    expect(down).toEqual([{ by: 'net', dir: 'desc' }])
    const up = nextSort(down, 'net', false)
    expect(up).toEqual([{ by: 'net', dir: 'asc' }])
    expect(nextSort(up, 'net', false)).toEqual([])
  })

  it('a plain click on another heading replaces the sort', () => {
    expect(nextSort(when, 'net', false)).toEqual([{ by: 'net', dir: 'desc' }])
    expect(nextSort([{ by: 'setup', dir: 'asc' }, { by: 'net', dir: 'desc' }], 'net', false)).toEqual([{ by: 'net', dir: 'asc' }])
  })

  it('Shift adds a second key, steps it, and takes it off again without touching the first', () => {
    const two = nextSort([{ by: 'setup', dir: 'asc' }], 'net', true)
    expect(two).toEqual([{ by: 'setup', dir: 'asc' }, { by: 'net', dir: 'desc' }])
    const stepped = nextSort(two, 'net', true)
    expect(stepped).toEqual([{ by: 'setup', dir: 'asc' }, { by: 'net', dir: 'asc' }])
    expect(nextSort(stepped, 'net', true)).toEqual([{ by: 'setup', dir: 'asc' }])
    // Shift on the first key steps it in place.
    expect(nextSort(two, 'setup', true)).toEqual([{ by: 'net', dir: 'desc' }])
  })

  it('what a heading shows: its direction, and its place only among several keys', () => {
    expect(sortState(when, 'when')).toEqual({ dir: 'desc', place: null })
    expect(sortState(when, 'net')).toBeNull()
    expect(sortState(when, null)).toBeNull()
    expect(sortState([{ by: 'setup', dir: 'asc' }, { by: 'net', dir: 'desc' }], 'net')).toEqual({ dir: 'desc', place: 2 })
  })
})

describe('the list', () => {
  const a = trade('a', 100, 10_000, { day: '2026-11-27' })
  const b = trade('b', -100, -10_000, { day: '2026-11-27' })
  const c = trade('c', 200, 20_000, { day: '2026-11-25' })
  const entries = [a, b, c]
  const ctx = contextFor(entries)

  it('ungrouped: one 30 px row per entry, in the order given', () => {
    const layout = layoutTable({ entries, grouping: null })
    expect(layout.items.map((item) => [item.kind, item.top])).toEqual([['row', 0], ['row', 30], ['row', 60]])
    expect(layout.height).toBe(3 * ROW_HEIGHT)
    expect(layout.stops).toEqual([{ id: 'a', group: null, item: 0 }, { id: 'b', group: null, item: 1 }, { id: 'c', group: null, item: 2 }])
  })

  it('grouped: a 36 px heading before each group’s rows', () => {
    const layout = layoutTable({ entries, grouping: groupEntries(entries, 'day', ctx) })
    expect(layout.items.map((item) => item.kind)).toEqual(['group', 'row', 'row', 'group', 'row'])
    expect(layout.items.map((item) => item.top)).toEqual([0, 36, 66, 96, 132])
    expect(layout.height).toBe(2 * GROUP_HEIGHT + 3 * ROW_HEIGHT)
    expect(layout.stops.map((stop) => [stop.id, stop.group, stop.item])).toEqual([['a', '2026-11-27', 1], ['b', '2026-11-27', 2], ['c', '2026-11-25', 4]])
  })

  it('a grouping that repeats rows gives every place its own key', () => {
    const both = entry('both', { confluences: [{ id: 'fvg', tf: null }, { id: 'sweep', tf: null }] })
    const layout = layoutTable({ entries: [both], grouping: groupEntries([both], 'confluence', contextFor([both])) })
    const rows = layout.items.filter((item) => item.kind === 'row')
    expect(rows).toHaveLength(2)
    expect(new Set(layout.items.map((item) => item.key)).size).toBe(layout.items.length)
    // The selection is found under the heading it was made under, else at the entry's first place.
    expect(findStop(layout.stops, { id: 'both', group: 'sweep' })).toBe(1)
    expect(findStop(layout.stops, { id: 'both', group: 'gone' })).toBe(0)
    expect(findStop(layout.stops, { id: 'both', group: null })).toBe(0)
    expect(findStop(layout.stops, { id: 'nobody', group: null })).toBe(-1)
    expect(findStop(layout.stops, null)).toBe(-1)
  })

  it('pictures: rows of tiles under the same headings; every entry is a stop', () => {
    const layout = layoutTiles({ entries, grouping: groupEntries(entries, 'day', ctx) }, 2, 200)
    expect(layout.items.map((item) => item.kind)).toEqual(['group', 'tiles', 'group', 'tiles'])
    expect(layout.items[1]).toMatchObject({ top: 36, height: 200 + TILE_GAP })
    expect(layout.stops.map((stop) => [stop.id, stop.item])).toEqual([['a', 1], ['b', 1], ['c', 3]])
    const flat = layoutTiles({ entries, grouping: null }, 2, 200)
    expect(flat.items.map((item) => (item.kind === 'tiles' ? item.entries.length : 0))).toEqual([2, 1])
  })

  it('two tiles across in a narrow window, three from about 900 px, four from a 1280 px window; a tile is a 16:10 picture and two lines', () => {
    // Widths of the Log itself: the window less an 11 px scrollbar.
    expect([409, 669, 879, 880, 949, 1259, 1269, 1909].map(tileColumns)).toEqual([2, 2, 2, 3, 3, 3, 4, 4])
    expect(tileHeight(680, 2)).toBe(Math.round(((680 - 24 - 10) / 2) * 0.625) + 54)
    expect(tileHeight(0, 2)).toBeGreaterThan(100)
  })

  it('windowOf: exactly the items touching a stretch, found by halving', () => {
    const many = generated(2000)
    const sorted = sortEntries(many, [{ by: 'when', dir: 'desc' }], contextFor(many))
    const layout = layoutTable({ entries: sorted, grouping: groupEntries(sorted, 'day', contextFor(many)) })
    for (const [from, to] of [[0, 900], [12_345, 13_200], [layout.height - 500, layout.height + 400], [-300, 10]] as const) {
      const [first, end] = windowOf(layout.items, from, to)
      const expected = layout.items.map((item, index) => (item.top + item.height > from && item.top < to ? index : -1)).filter((index) => index !== -1)
      expect([first, end]).toEqual([expected[0], expected[expected.length - 1]! + 1])
      // A viewport of rows, never the journal.
      expect(end - first).toBeLessThan(60)
    }
    expect(windowOf(layout.items, 500, 500)).toEqual([0, 0])
    expect(windowOf([], 0, 900)).toEqual([0, 0])
    expect(windowOf(layout.items, layout.height + 10, layout.height + 900)).toEqual([layout.items.length, layout.items.length])
  })

  it('2,000 entries are laid out in a few milliseconds', () => {
    const many = generated(2000)
    const ctxMany = contextFor(many)
    const grouping = groupEntries(many, 'day', ctxMany)
    const started = performance.now()
    for (let round = 0; round < 20; round++) layoutTable({ entries: many, grouping })
    expect((performance.now() - started) / 20).toBeLessThan(10)
  })
})
