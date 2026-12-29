/**
 * The chips of the filters in force, each with its ✕, and "Clear all". Drawn under the strip for
 * Calendar, Stats and Study, and in the list under its tools.
 *
 * `tagsApart`: the list shows a picked tag as a chip that is on in its row of tags (TagRow), so
 * here it is left out: nothing is said twice. "Clear all" still clears those too.
 */
import { labelOf } from '@shared/trades/query'
import type { Filter } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { clearFilters, removeFilter } from '../actions'
import { dimensionName } from '../format'
import { useLens, useQueryContext } from '../select'
import { Chip } from '../ui/Chip'
import { isTagFilter } from './tags'

export function FilterRow({ tagsApart = false }: { tagsApart?: boolean }) {
  const filters = useLens().filters
  const ctx = useQueryContext()
  const shown = filters.map((filter, index) => ({ filter, index })).filter(({ filter }) => !(tagsApart && isTagFilter(filter)))
  if (shown.length === 0) return null
  const text = (filter: Filter): string => {
    // The star says itself: "Starred", "Not starred" (not "Starred: yes").
    if (filter.dim === 'starred' && filter.values.length === 1) return (filter.values[0] === 'yes') !== filter.not ? 'Starred' : 'Not starred'
    const values = filter.values.map((key) => labelOf(filter.dim, key, ctx)).join(' or ')
    return `${dimensionName(filter.dim)}: ${filter.not ? 'not ' : ''}${values}`
  }
  return (
    <div className="filter-row" role="group" aria-label="Filters" data-testid="filter-row">
      {shown.map(({ filter, index }) => (
        <Chip
          key={`${filter.dim}:${filter.not}:${filter.values.join(',')}`}
          onRemove={() => {
            removeFilter(index)
            announce('Filter removed.')
          }}
          removeLabel={`Remove filter ${text(filter)}`}
          testId="filter-chip"
        >
          {text(filter)}
        </Chip>
      ))}
      <button
        type="button"
        className="link-button filter-clear"
        onClick={() => {
          clearFilters()
          announce('Filters cleared.')
        }}
        data-testid="filter-clear"
      >
        Clear all
      </button>
    </div>
  )
}
