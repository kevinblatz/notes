/**
 * Trades (DAY.md 5.5): the list of his trades, any way he wants to arrange them.
 *
 *   the tools          search, Filter, table or pictures, ⋯                     (ViewBar.tsx)
 *   what it holds      said once, with what it made: "+$4,210 · 38 trades · 23 W 13 L"
 *   his tags           a row of chips; several picked keep the trades with all   (TagRow.tsx)
 *   the list           a table (LogTable.tsx) or pictures (LogTiles.tsx), under day headings
 *
 * Nothing is typed here: a day is logged on its own page and a thought goes into the hotkey's box.
 *
 * ONE source of rows and order: select.ts `useLogRows` (the trade page's "3 of 23" and Study
 * walk the same list). The list is WINDOWED: rows and headings have fixed heights (arrange.ts),
 * so only those near the viewport are in the page, and years of trades open, sort and scroll
 * like a week of them.
 *
 * Rows by keyboard: the list is one Tab stop. ↑ ↓ move the selection (drawn in ink), Home and
 * End jump, Enter opens the trade's page, S stars it, Delete moves it to Trash (the toast offers
 * Undo). By mouse a click selects the row and opens its page; coming back, the row is still
 * selected and the keyboard carries on from it.
 */
import '../../styles/trades-log.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { groupContext, summarize, type QueryContext } from '@shared/trades/query'
import { announce } from '../../state/actions'
import { clearFilters, openDay, openEntry, setPeriod, setSearch, toggleStar, trashEntry } from '../actions'
import { useArrangement, useBookEntries, useLens, useLogRows, useQueryContext, useShowRules, useToday } from '../select'
import { useTrades } from '../store'
import { Money } from '../ui/Money'
import { Num } from '../ui/Num'
import { COMPACT_BELOW, fitColumns, findStop, layoutTable, layoutTiles, ROW_HEIGHT, tileColumns, tileHeight, TILE_GAP, windowOf, WINDOW_FROM, type Layout, type LogItem } from './arrange'
import { holds } from './facts'
import { FilterRow } from './FilterRow'
import { GroupRow, stopId, TableHead, TableRow } from './LogTable'
import { Tile } from './LogTiles'
import { selectRow, useLogSelection } from './selection'
import { TagRow } from './TagRow'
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

/** No trade in the journal yet: one calm line, and the way to the day that takes them. */
function NothingYet() {
  const name = useTrades((s) => s.config.profile.name)
  const today = useToday()
  return (
    <div className="trades-empty log-empty" data-testid="log-empty">
      <p>No trades yet{name ? `, ${name}` : ''}. They come here from the day you log.</p>
      <div className="log-empty-actions">
        <button type="button" className="link-button" onClick={() => openDay(today)} data-testid="log-open-today">
          Open today
        </button>
      </div>
    </div>
  )
}

export function LogView() {
  const rows = useLogRows()
  const ctx = useQueryContext()
  const lens = useLens()
  const arrangement = useArrangement()
  // Logged in the calendar showing.
  const logged = useBookEntries().length
  const showRules = useShowRules()
  const selected = useLogSelection((s) => s.selected)

  const root = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const { view, measure, reveal, pageRows } = useListViewport(root, top, body)

  const unit = lens.unit
  const pictures = arrangement.layout === 'pictures'
  const grouping = rows.grouping
  const summary = useMemo(() => summarize(rows.entries, ctx), [rows.entries, ctx])
  const held = useMemo(() => holds(summary, unit), [summary, unit])
  const fit = useMemo(() => fitColumns(view.width, arrangement.columns, unit, arrangement.group === 'day', showRules), [view.width, arrangement.columns, unit, arrangement.group, showRules])
  // Where a heading's own money goes: right above the result of its rows.
  const figureLine = fit.line.r ?? fit.line.net ?? null
  const across = tileColumns(view.width)
  const tile = tileHeight(view.width, across)
  // Pictures stand under the same headings as the rows, each heading with its summary.
  const layout = useMemo(() => (pictures ? layoutTiles(rows, across, tile) : layoutTable(rows)), [pictures, rows, across, tile])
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
    // Keys pressed on a day's heading or a column's heading are theirs.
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
    } else if (event.key.toLowerCase() === 's' && !event.shiftKey && stop) {
      event.preventDefault()
      void toggleStar(stop.id)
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
  const dim = grouping?.dim ?? null
  const listStyle = { height: layout.height, paddingTop: shown[0]?.top ?? 0 }
  const active = stop && stop.item >= first && stop.item < end ? stopId(stop.id, stop.group) : undefined

  const draw = (item: LogItem, index: number) => {
    const groupKey = item.group?.key ?? null
    const own = groupKey === null ? ctx : (contexts.get(groupKey) ?? ctx)
    if (item.kind === 'group') {
      return <GroupRow key={item.key} group={item.group} dim={dim ?? 'day'} unit={unit} today={ctx.today} figureLine={pictures ? null : figureLine} rowIndex={pictures ? undefined : first + index + 2} tabbable={stop ? stop.group === item.group.key : first + index === 0} plain={pictures} compact={view.width < COMPACT_BELOW} />
    }
    if (item.kind === 'row') {
      return <TableRow key={item.key} entry={item.entry} group={groupKey} ctx={own} fit={fit} unit={unit} selected={stop?.id === item.entry.id && stop.group === groupKey} rowIndex={first + index + 2} />
    }
    return (
      <div key={item.key} className="log-tile-row" role="presentation" style={{ height: item.height - TILE_GAP, gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
        {item.entries.map((entry) => (
          <Tile key={entry.id} entry={entry} group={groupKey} ctx={own} unit={unit} selected={stop?.id === entry.id && stop.group === groupKey} showDay={dim !== 'day'} />
        ))}
      </div>
    )
  }

  return (
    <div ref={root} className="log" data-testid="log" data-layout={arrangement.layout}>
      {logged === 0 ? (
        <NothingYet />
      ) : (
        <>
          <div ref={top} className="log-top" data-log-sticky>
            <ViewBar />
            {/* The filters in force that are not one of his tags below. */}
            <FilterRow tagsApart />
            <div className="log-holds">
              {/* What the list holds, said once. A grouping that repeats rows has no total: its headings would not add up to it. */}
              <p className="log-summary" data-testid="log-summary">
                {!grouping?.overlapping && held.cents !== null ? <Money cents={held.cents} size="lg" beforeFees={summary.beforeFees} testId="log-summary-money" /> : null}
                {!grouping?.overlapping && held.r !== null ? (
                  <span className="log-summary-r" data-testid="log-summary-r">
                    <Num strong>{held.r}</Num>
                  </span>
                ) : null}
                <span className="log-summary-text" data-testid="log-summary-text">
                  {grouping?.overlapping ? held.text.split(' · ')[0] : held.text}
                </span>
              </p>
              {grouping?.overlapping ? (
                <span className="log-repeat" data-testid="log-repeat" title="A trade stands under each heading it belongs to, so the headings do not add up to one total.">
                  rows repeat
                </span>
              ) : null}
            </div>
            <TagRow width={view.width} />
          </div>
          {!any ? (
            <NothingMatches />
          ) : view.width === 0 ? null : pictures ? (
            <div className="log-tiles" role="listbox" aria-label="Trades, as pictures" aria-activedescendant={active} tabIndex={0} onKeyDown={onKeyDown} onFocus={onFocus} onClick={onClick} data-testid="log-tiles">
              <div ref={body} className="log-list" role="presentation" style={listStyle}>
                {shown.map(draw)}
              </div>
            </div>
          ) : (
            <div
              className="log-table"
              role="grid"
              aria-label="Trades"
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
