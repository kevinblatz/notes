/**
 * The chips of the filters in force, each with its ✕, and "Clear all". Drawn under the strip for
 * Calendar, Stats and Study, and in the Log under its own view bar, beside "+ Filter".
 */
import { labelOf } from '@shared/trades/query'
import type { Filter } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { clearFilters, removeFilter } from '../actions'
import { dimensionName } from '../format'
import { useLens, useQueryContext } from '../select'
import { Chip } from '../ui/Chip'

export function FilterRow() {
  const filters = useLens().filters
  const ctx = useQueryContext()
  if (filters.length === 0) return null
  const text = (filter: Filter): string => {
    const values = filter.values.map((key) => labelOf(filter.dim, key, ctx)).join(' or ')
    return `${dimensionName(filter.dim)}: ${filter.not ? 'not ' : ''}${values}`
  }
  return (
    <div className="filter-row" role="group" aria-label="Filters" data-testid="filter-row">
      {filters.map((filter, index) => (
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
