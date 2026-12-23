/**
 * "+ Filter": ONE type-ahead over every dimension and every value his entries have, each with
 * how many of the entries showing have it. Picking a value adds a filter (the shell draws it as
 * a chip above); "Is not" (or Shift+Enter) adds it as "not this". A second value of the same
 * dimension joins the first ("Setup: Silver Bullet or Judas"); a value already chosen is ticked,
 * and picking it again takes it out.
 *
 * Mounted only while open, so the counts are worked out when he asks for them and not before.
 */
import { Check } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { facetCounts, filterEntries, type Facet } from '@shared/trades/query'
import type { Dimension } from '@shared/trades/types'
import { Popover, Segmented } from '../../components/ui'
import { announce } from '../../state/actions'
import { setLens } from '../actions'
import { dimensionName } from '../format'
import { useBookEntries, useLens, useLensFacets, useQueryContext } from '../select'
import { getTrades } from '../store'
import { filterChoices, hasFilterValue, pickedFilters } from './filters'

type Sense = 'is' | 'not'

function pick(facet: Facet, not: boolean): void {
  const filters = getTrades().config.ui.lens.filters
  const next = pickedFilters(filters, facet.dim, facet.key, not)
  setLens({ filters: next })
  announce(`${next.length < filters.length || hasFilterValue(filters, facet.dim, facet.key, not) ? 'Filter value removed' : 'Filter added'}. ${dimensionName(facet.dim)}: ${not ? 'not ' : ''}${facet.label}.`)
}

/**
 * The values to offer. For a dimension that already has a filter, its values are counted
 * WITHOUT that filter: otherwise "Setup: Silver Bullet" would leave no other setup to add
 * beside it. Every other dimension is counted over the entries showing.
 */
function useChoosableFacets(): Facet[] {
  const showing = useLensFacets()
  // Every entry of the calendar showing.
  const all = useBookEntries()
  const lens = useLens()
  const ctx = useQueryContext()
  return useMemo(() => {
    const filtered = [...new Set(lens.filters.map((filter) => filter.dim))]
    const facets = showing.filter((facet) => !filtered.includes(facet.dim))
    // "Starred" is a dimension query.ts answers for but does not count by itself: counted here, once.
    for (const dim of EXTRA_DIMENSIONS) if (!filtered.includes(dim) && !facets.some((facet) => facet.dim === dim)) facets.push(...offered(facetCounts(filterEntries(all, lens, ctx), ctx, [dim])))
    for (const dim of filtered) {
      const without = { ...lens, filters: lens.filters.filter((filter) => filter.dim !== dim) }
      facets.push(...offered(facetCounts(filterEntries(all, without, ctx), ctx, [dim])))
    }
    return facets
  }, [showing, all, lens, ctx])
}

const EXTRA_DIMENSIONS: readonly Dimension[] = ['starred']
/** "Not starred" is what "Is not" says: only the star itself is offered, in words (query.ts labels it "yes"). */
const offered = (facets: Facet[]): Facet[] => facets.filter((facet) => !(facet.dim === 'starred' && facet.key === 'no')).map((facet) => (facet.dim === 'starred' ? { ...facet, label: 'Starred trades' } : facet))

export function FilterPicker({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const facets = useChoosableFacets()
  const filters = useLens().filters
  const [query, setQuery] = useState('')
  const [sense, setSense] = useState<Sense>('is')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const sections = useMemo(() => filterChoices(facets, query, dimensionName), [facets, query])
  const flat = useMemo(() => sections.flatMap((section) => section.choices), [sections])
  const index = Math.min(active, Math.max(0, flat.length - 1))

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const take = (facet: Facet | undefined, not: boolean): void => {
    if (!facet) return
    pick(facet, not)
    onClose()
    anchor?.focus()
  }
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(flat.length === 0 ? 0 : (index + 1) % flat.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(flat.length === 0 ? 0 : (index - 1 + flat.length) % flat.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      // Shift+Enter is the other sense: "not this" from "Is", and the reverse.
      take(flat[index], (sense === 'not') !== event.shiftKey)
    }
  }

  let at = -1
  return (
    <Popover anchor={anchor} open onClose={onClose} label="Add a filter" className="log-filter">
      <div className="log-filter-top">
        <input
          className="picker-search"
          type="text"
          data-autofocus
          value={query}
          placeholder="Setup, session, mistake…"
          aria-label="Filter: type a value or what it is"
          role="combobox"
          aria-expanded="true"
          aria-controls="log-filter-list"
          aria-activedescendant={flat.length > 0 ? `log-filter-${index}` : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          data-testid="log-filter-input"
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
        <Segmented
          label="Keep the entries that have it, or those that do not"
          value={sense}
          options={[
            { value: 'is', label: 'Is' },
            { value: 'not', label: 'Is not' }
          ]}
          onChange={setSense}
        />
      </div>
      <div ref={list} id="log-filter-list" className="log-filter-list" role="listbox" aria-label="Values to filter by">
        {sections.map((section) => (
          <div key={section.dim} role="group" aria-label={section.name} className="log-filter-section">
            <div className="log-filter-dim" aria-hidden="true">
              {section.name}
            </div>
            {section.choices.map((facet) => {
              at += 1
              const mine = at
              const chosen = hasFilterValue(filters, facet.dim, facet.key, sense === 'not')
              return (
                <button
                  key={`${facet.dim}:${facet.key}`}
                  type="button"
                  role="option"
                  id={`log-filter-${mine}`}
                  aria-selected={chosen}
                  aria-label={`${section.name}: ${sense === 'not' ? 'not ' : ''}${facet.label}, ${facet.count} ${facet.count === 1 ? 'entry' : 'entries'}`}
                  tabIndex={-1}
                  className={`picker-row${mine === index ? ' is-active' : ''}`}
                  data-active={mine === index}
                  data-testid="log-filter-option"
                  onMouseMove={() => setActive(mine)}
                  onClick={(event) => take(facet, (sense === 'not') !== event.shiftKey)}
                >
                  <span className="picker-check">{chosen ? <Check size={13} aria-hidden="true" /> : null}</span>
                  <span className="picker-label">{facet.label}</span>
                  <span className="log-filter-count">{facet.count}</span>
                </button>
              )
            })}
            {section.more > 0 ? <div className="log-filter-more">and {section.more} more: type to find them</div> : null}
          </div>
        ))}
        {flat.length === 0 ? <div className="picker-none">{facets.length === 0 ? 'Nothing to filter yet' : 'Nothing by that name'}</div> : null}
      </div>
      <p className="log-filter-help">{sense === 'not' ? 'Keeps the entries that do not have it.' : 'Shift+Enter picks “not this”.'}</p>
    </Popover>
  )
}
