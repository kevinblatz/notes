/**
 * The Log (spec 6.4): the journal's main list, where he arranges his trades any way he wants.
 *
 *   the box            <CaptureBox variant="inline">: another package's; it only gets room here
 *   the view bar       saved view, + Filter, Group, layout, search, ⋯          (ViewBar.tsx)
 *   the summary line   the same rows as the list, in the lens's unit ($ | R)
 *   the list           a table (LogTable.tsx) or pictures (LogTiles.tsx)
 *
 * ONE source of rows and order: select.ts `useLogRows` (the entry page's "3 of 23" and Study
 * walk the same list). The list is WINDOWED: rows and headings have fixed heights (arrange.ts),
 * so only those near the viewport are in the page, and years of entries open, sort and scroll
 * like a week of them.
 *
 * Rows by keyboard: the list is one Tab stop. ↑ ↓ move the selection (drawn in ink), Home and
 * End jump, Enter opens the entry's page, Delete moves it to Trash (the toast offers Undo).
 * By mouse a click selects the row and opens its page, as a click opens a note on the board;
 * coming back, the row is still selected and the keyboard carries on from it.
 */
import '../../styles/trades-log.css'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { groupContext, summarize, type QueryContext } from '@shared/trades/query'
import { announce } from '../../state/actions'
import { CaptureBox } from '../box/CaptureBox'
import { clearFilters, inlineBoxDone, openEntry, setPeriod, setSearch, trashEntry } from '../actions'
import { count, summaryLine } from '../format'
import { useAllEntries, useArrangement, useLens, useLogRows, useQueryContext } from '../select'
import { useTrades } from '../store'
import { fitColumns, findStop, layoutTable, layoutTiles, ROW_HEIGHT, tileColumns, tileHeight, TILE_GAP, windowOf, WINDOW_FROM, type Layout, type LogItem } from './arrange'
import { FilterRow } from './FilterRow'
import { GroupRow, stopId, TableHead, TableRow } from './LogTable'
import { Tile } from './LogTiles'
import { selectRow, useLogSelection } from './selection'
import { ViewBar } from './ViewBar'
import { useListViewport } from './viewport'

/** Nothing matches the lens or the search: one calm line, and the way back. */
function NothingMatches() {
  const lens = useLens()
  const searching = useTrades((s) => s.search.trim() !== '')
  return (
    <div className="trades-empty log-empty" data-testid="log-empty">
      <p>Nothing matches.</p>
      <div className="log-empty-actions">
        {lens.filters.length > 0 ? (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              clearFilters()
              announce('Filters cleared.')
            }}
          >
            Clear filters
          </button>
        ) : null}
        {searching ? (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setSearch('')
              announce('Search cleared.')
            }}
          >
            Clear search
          </button>
        ) : null}
        {lens.filters.length === 0 && !searching && lens.period.type !== 'all' ? (
          <button type="button" className="link-button" onClick={() => setPeriod({ type: 'all' })}>
            Show all time
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** The context of each heading: inside one account's group the money is that account's alone. */
function useGroupContexts(layout: Layout, ctx: QueryContext): Map<string, QueryContext> {
  return useMemo(() => {
    const byGroup = new Map<string, QueryContext>()
    for (const item of layout.items) if (item.kind === 'group') byGroup.set(item.group.key, groupContext(item.group, ctx))
    return byGroup
  }, [layout, ctx])
}

/** A line of " · " parts that wraps only between parts, so "+$5,470" never stands alone half-split. */
function Unbroken({ text }: { text: string }) {
  const parts = text.split(' · ')
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? ' · ' : null}
          <span className="log-part">{part}</span>
        </Fragment>
      ))}
    </>
  )
}

export function LogView() {
  const rows = useLogRows()
  const ctx = useQueryContext()
  const lens = useLens()
  const arrangement = useArrangement()
  const logged = useAllEntries().length
  const name = useTrades((s) => s.config.profile.name)
  const selected = useLogSelection((s) => s.selected)

  const root = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const { view, measure, reveal, pageRows } = useListViewport(root, top, body)

  const unit = lens.unit
  const pictures = arrangement.layout === 'pictures'
  const grouping = rows.grouping
  const summary = useMemo(() => summarize(rows.entries, ctx), [rows.entries, ctx])
  const fit = useMemo(() => fitColumns(view.width, arrangement.columns, unit, arrangement.group === 'day'), [view.width, arrangement.columns, unit, arrangement.group])
  const across = tileColumns(view.width)
  const tile = tileHeight(view.width, across)
  // Pictures under day headings would be a tile or two per heading and a lot of empty page: the
  // chart book runs on as one grid there, each tile carrying its day. Other headings stay.
  const tiled = useMemo(() => (rows.grouping?.dim === 'day' ? { entries: rows.entries, grouping: null } : rows), [rows])
  const layout = useMemo(() => (pictures ? layoutTiles(tiled, across, tile) : layoutTable(rows)), [pictures, rows, tiled, across, tile])
  const contexts = useGroupContexts(layout, ctx)
  const at = findStop(layout.stops, selected)
  const stop = at === -1 ? null : layout.stops[at]!
  const any = rows.entries.length > 0

  // The list was swapped for another (table for pictures, rows after none): read its place again.
  useLayoutEffect(measure, [measure, pictures, any])

  // Keep the selection in view when it moves, and when a new sort or grouping moves it; never
  // because an entry changed elsewhere (a new entry at the top must not pull the list down).
  const latest = useRef({ layout, at })
  latest.current = { layout, at }
  useEffect(() => {
    const { layout: now, at: index } = latest.current
    if (index === -1) return
    const item = now.items[now.stops[index]!.item]!
    // The first row under a heading brings its heading along.
    const before = now.items[now.stops[index]!.item - 1]
    const from = before?.kind === 'group' ? before.top : item.top
    reveal(from, item.top + item.height - from)
  }, [selected, arrangement.sort, arrangement.group, pictures, reveal])

  const move = useCallback(
    (to: number): void => {
      const stops = latest.current.layout.stops
      if (stops.length === 0) return
      const next = stops[Math.max(0, Math.min(to, stops.length - 1))]!
      selectRow({ id: next.id, group: next.group })
    },
    []
  )

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // Keys pressed on a heading's button or "Day page" are theirs.
    if (event.target !== event.currentTarget || event.ctrlKey || event.altKey || event.metaKey) return
    const down = pictures ? across : 1
    const steps: Record<string, number | undefined> = {
      ArrowDown: down,
      ArrowUp: -down,
      ArrowRight: pictures ? 1 : undefined,
      ArrowLeft: pictures ? -1 : undefined,
      PageDown: pictures ? down * 2 : pageRows(ROW_HEIGHT),
      PageUp: pictures ? -down * 2 : -pageRows(ROW_HEIGHT)
    }
    const step = steps[event.key]
    if (step !== undefined) {
      event.preventDefault()
      move(at === -1 ? 0 : at + step)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      move(event.key === 'Home' ? 0 : layout.stops.length - 1)
    } else if (event.key === 'Enter' && stop) {
      event.preventDefault()
      openEntry(stop.id)
    } else if (event.key === 'Delete' && stop) {
      event.preventDefault()
      // The selection moves to the row that takes its place (the one above when it was the last).
      const next = layout.stops.find((each, index) => index > at && each.id !== stop.id) ?? [...layout.stops].reverse().find((each) => each.id !== stop.id) ?? null
      selectRow(next ? { id: next.id, group: next.group } : null)
      void trashEntry(stop.id)
    }
  }
  // Reached by Tab with nothing selected: the first row, so the keyboard has a place to start from.
  const onFocus = (event: ReactFocusEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget && at === -1 && event.currentTarget.matches(':focus-visible')) move(0)
  }
  // One listener for every row: a click selects the row and opens its page.
  const onClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const hit = (event.target as HTMLElement).closest<HTMLElement>('[data-stop]')
    if (!hit || !hit.dataset.id) return
    selectRow({ id: hit.dataset.id, group: hit.dataset.group || null })
    openEntry(hit.dataset.id)
  }

  const [first, end] = layout.items.length <= WINDOW_FROM ? [0, layout.items.length] : windowOf(layout.items, view.from, view.to)
  const shown = layout.items.slice(first, end)
  const dim = pictures ? (tiled.grouping ? grouping!.dim : null) : (grouping?.dim ?? null)
  const listStyle = { height: layout.height, paddingTop: shown[0]?.top ?? 0 }
  const active = stop && stop.item >= first && stop.item < end ? stopId(stop.id, stop.group) : undefined

  const draw = (item: LogItem, index: number) => {
    const groupKey = item.group?.key ?? null
    const own = groupKey === null ? ctx : (contexts.get(groupKey) ?? ctx)
    if (item.kind === 'group') {
      return <GroupRow key={item.key} group={item.group} dim={dim ?? 'day'} unit={unit} today={ctx.today} rowIndex={pictures ? undefined : first + index + 2} tabbable={stop ? stop.group === item.group.key : first + index === 0} plain={pictures} />
    }
    if (item.kind === 'row') {
      return <TableRow key={item.key} entry={item.entry} group={groupKey} ctx={own} fit={fit} unit={unit} selected={stop?.id === item.entry.id && stop.group === groupKey} rowIndex={first + index + 2} />
    }
    return (
      <div key={item.key} className="log-tile-row" role="presentation" style={{ height: item.height - TILE_GAP, gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
        {item.entries.map((entry) => (
          <Tile key={entry.id} entry={entry} group={groupKey} ctx={own} unit={unit} selected={stop?.id === entry.id && stop.group === groupKey} />
        ))}
      </div>
    )
  }

  return (
    <div ref={root} className="log" data-testid="log" data-layout={arrangement.layout}>
      <CaptureBox variant="inline" onDone={inlineBoxDone} />
      {logged === 0 ? (
        <div className="trades-empty log-empty" data-testid="log-empty">
          <p>Nothing logged yet{name ? `, ${name}` : ''}. Type what happened and press Enter.</p>
        </div>
      ) : (
        <>
          <div ref={top} className="log-top" data-log-sticky>
            <ViewBar />
            {/* The filters in force, under "+ Filter" that made them. */}
            <FilterRow />
            <div className="log-summary-line">
              {/* A grouping that repeats rows has no grand total: its headings would not add up to it. */}
              <p className="log-summary" data-testid="log-summary">
                <Unbroken text={grouping?.overlapping ? count(summary.entries, 'entry', 'entries') : summaryLine(summary, unit)} />
              </p>
              {grouping?.overlapping ? (
                <span className="log-repeat" data-testid="log-repeat" title="An entry stands under each heading it belongs to, so the headings do not add up to one total.">
                  rows repeat
                </span>
              ) : null}
            </div>
          </div>
          {!any ? (
            <NothingMatches />
          ) : view.width === 0 ? null : pictures ? (
            <div className="log-tiles" role="listbox" aria-label="Entries, as pictures" aria-activedescendant={active} tabIndex={0} onKeyDown={onKeyDown} onFocus={onFocus} onClick={onClick} data-testid="log-tiles">
              <div ref={body} className="log-list" role="presentation" style={listStyle}>
                {shown.map(draw)}
              </div>
            </div>
          ) : (
            <div
              className="log-table"
              role="grid"
              aria-label="Entries"
              aria-rowcount={layout.items.length + 1}
              aria-activedescendant={active}
              tabIndex={0}
              style={{ ['--log-columns' as string]: fit.template }}
              onKeyDown={onKeyDown}
              onFocus={onFocus}
              data-testid="log-table"
            >
              <TableHead fit={fit} sort={arrangement.sort} />
              <div ref={body} className="log-list" role="rowgroup" style={listStyle} onClick={onClick}>
                {shown.map(draw)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
