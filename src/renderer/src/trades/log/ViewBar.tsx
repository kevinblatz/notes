/**
 * The list's one line of tools (DAY.md 5.5): search, Filter, table or pictures, and "⋯", which
 * holds what he reaches for now and then: his saved views, the grouping, the columns, the export.
 *
 * Every control changes the lens or the arrangement through actions.ts; nothing is kept here
 * but which menu is open. The search box is uncontrolled: typing redraws the list, not the box.
 */
import { Bookmark, Columns3, Images, ListFilter, MoreHorizontal, Rows3, Rows4, Search, Table2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Dimension, LogLayout } from '@shared/trades/types'
import { IconButton, MenuList, Popover, type MenuEntry } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { announce } from '../../state/actions'
import { exportCsv, setArrangement, setSearch } from '../actions'
import { dimensionName } from '../format'
import { entrySeen, logRows, useArrangement } from '../select'
import { getTrades, useTrades } from '../store'
import { ColumnsPanel } from './ColumnsPanel'
import { FilterPicker } from './FilterPicker'
import { SavedViewMenu } from './SavedViewMenu'

/** Every dimension that makes sense as a heading, in the order of the menu; null draws a separator. */
const GROUPINGS: ReadonlyArray<Dimension | null> = [
  'day', 'week', 'month', 'weekday', 'hour', null,
  'setup', 'confluence', 'timeframe', 'session', 'killzone', 'market', 'direction', null,
  'account', 'outcome', 'plan', 'state', 'mistake'
]

/** "Group by…": what the headings of the list are. A day is the usual one. */
function GroupPanel({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const group = useArrangement().group
  const set = (next: Dimension | null): void => {
    setArrangement({ group: next })
    announce(next === null ? 'No grouping.' : `Grouped by ${dimensionName(next).toLowerCase()}.`)
    // The keyboard goes back to where the menu was opened from.
    anchor?.focus()
  }
  const entries: MenuEntry[] = [
    { label: 'No grouping', checked: group === null, onSelect: () => set(null) },
    { kind: 'separator' },
    ...GROUPINGS.map((dim): MenuEntry => (dim === null ? { kind: 'separator' } : { label: dimensionName(dim), checked: group === dim, onSelect: () => set(dim) }))
  ]
  return (
    <Popover anchor={anchor} open onClose={onClose} align="end" role="menu" label="Group by" className="log-menu">
      <MenuList entries={entries} onDone={onClose} />
    </Popover>
  )
}

function FilterButton() {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button ref={button} type="button" className="log-bar-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="log-filter">
        <ListFilter size={14} aria-hidden="true" />
        <span className="log-bar-text">Filter</span>
      </button>
      {open ? <FilterPicker anchor={button.current} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

const LAYOUTS: ReadonlyArray<{ value: LogLayout; label: string }> = [
  { value: 'table', label: 'Table' },
  { value: 'pictures', label: 'Pictures' }
]

/** Table or pictures: two small buttons that read as one switch. ← → move between them, as in any radio group. */
function LayoutSwitch() {
  const layout = useArrangement().layout
  const set = (next: LogLayout): void => {
    if (next === layout) return
    setArrangement({ layout: next })
    announce(next === 'table' ? 'Table.' : 'Pictures.')
  }
  return (
    <div
      className="log-layout"
      role="radiogroup"
      aria-label="Layout"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const next = layout === 'table' ? 'pictures' : 'table'
        set(next)
        event.currentTarget.querySelector<HTMLElement>(`[data-layout="${next}"]`)?.focus()
      }}
    >
      {LAYOUTS.map((item) => (
        <button
          key={item.value}
          type="button"
          role="radio"
          aria-checked={layout === item.value}
          aria-label={item.label}
          title={item.label}
          tabIndex={layout === item.value ? 0 : -1}
          className={layout === item.value ? 'is-selected' : ''}
          data-layout={item.value}
          data-testid={`log-layout-${item.value}`}
          onClick={() => set(item.value)}
        >
          {item.value === 'table' ? <Rows3 size={15} aria-hidden="true" /> : <Images size={15} aria-hidden="true" />}
        </button>
      ))}
    </div>
  )
}

/** A pause after the last key before the list is searched: typing stays smooth with years of entries. */
const SEARCH_PAUSE_MS = 140

/**
 * Search over the paragraphs (and what query.ts searches besides). Esc clears the text first;
 * with nothing typed it leaves the box. The text is never stored.
 */
function SearchBox() {
  const input = useRef<HTMLInputElement>(null)
  const timer = useRef<number | null>(null)
  const [focused, setFocused] = useState(false)
  const search = useTrades((s) => s.search)

  const apply = (): void => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    setSearch(input.current?.value ?? '')
  }
  const clear = (): void => {
    if (input.current) input.current.value = ''
    apply()
  }
  // Cleared from elsewhere ("Clear search" under an empty list): the box follows.
  useEffect(() => {
    if (search === '' && timer.current === null && input.current && input.current.value !== '') input.current.value = ''
  }, [search])
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )
  useEscape(focused, () => {
    if ((input.current?.value ?? '') !== '') {
      clear()
      announce('Search cleared.')
    } else input.current?.blur()
  })

  return (
    <div className={`log-search${search !== '' ? ' has-text' : ''}`}>
      <Search size={14} aria-hidden="true" />
      <input
        ref={input}
        type="text"
        defaultValue={getTrades().search}
        placeholder="Search your trades"
        aria-label="Search your trades"
        autoComplete="off"
        spellCheck={false}
        maxLength={200}
        data-testid="log-search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onInput={() => {
          if (timer.current !== null) window.clearTimeout(timer.current)
          timer.current = window.setTimeout(apply, SEARCH_PAUSE_MS)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) apply()
        }}
      />
      {search !== '' ? (
        <button type="button" className="log-search-clear" aria-label="Clear search" title="Clear search" onClick={clear}>
          <X size={12} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

type MoreOpen = 'menu' | 'views' | 'group' | 'columns' | null

/** What he reaches for now and then: saved views, the grouping, the columns, and the export of the trades showing, in the order showing. */
function MoreMenu() {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<MoreOpen>(null)
  const group = useArrangement().group
  // The saved view showing is named here, quietly: the list itself never wears a title.
  const viewName = useTrades((s) => s.config.views.find((view) => view.id === s.config.ui.activeViewId)?.name)
  const entries: MenuEntry[] = [
    { label: 'Saved views…', icon: <Bookmark size={15} />, hint: viewName, onSelect: () => setOpen('views') },
    { label: 'Group by…', icon: <Rows4 size={15} />, hint: group === null ? 'None' : dimensionName(group), onSelect: () => setOpen('group') },
    { label: 'Columns…', icon: <Columns3 size={15} />, onSelect: () => setOpen('columns') },
    { kind: 'separator' },
    {
      label: 'Export CSV',
      icon: <Table2 size={15} />,
      onSelect: () => {
        button.current?.focus()
        void exportCsv(logRows(getTrades()).order.flatMap((id) => entrySeen(id) ?? []))
      }
    }
  ]
  const close = (): void => setOpen(null)
  return (
    <>
      <IconButton ref={button} label="List options" aria-haspopup="menu" aria-expanded={open !== null} onClick={() => setOpen(open ? null : 'menu')} data-testid="log-more">
        <MoreHorizontal size={16} />
      </IconButton>
      <Popover anchor={button.current} open={open === 'menu'} onClose={close} align="end" role="menu" label="List options">
        {/* An item ending in "…" swaps the menu for its panel instead of closing. */}
        <MenuList entries={entries} onDone={() => setOpen((now) => (now === 'menu' ? null : now))} />
      </Popover>
      {open === 'views' ? <SavedViewMenu anchor={button.current} onClose={close} /> : null}
      {open === 'group' ? <GroupPanel anchor={button.current} onClose={close} /> : null}
      {open === 'columns' ? <ColumnsPanel anchor={button.current} onClose={close} /> : null}
    </>
  )
}

export function ViewBar() {
  return (
    <div className="log-bar" role="group" aria-label="Find and arrange your trades" data-testid="log-bar">
      <SearchBox />
      <FilterButton />
      <LayoutSwitch />
      <MoreMenu />
    </div>
  )
}
