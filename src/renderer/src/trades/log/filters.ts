/**
 * What "+ Filter" offers and what picking does, as pure functions: one type-ahead over every
 * dimension and every value his entries have, each with its count (query.ts `facetCounts`).
 */
import { fold } from '@shared/search'
import type { Facet } from '@shared/trades/query'
import type { Dimension, Filter } from '@shared/trades/types'

/** The order dimensions are offered in: the idea first, then when, then who and how it went. */
export const FILTER_ORDER: readonly Dimension[] = [
  'setup', 'confluence', 'timeframe', 'session', 'killzone', 'market', 'instrument', 'direction', 'bias',
  'outcome', 'starred', 'plan', 'rule', 'mistake', 'state', 'tell', 'account', 'kind', 'reviewed', 'noted', 'pictures',
  'weekday', 'hour', 'month', 'week', 'day'
]

/** Dimensions with a value per day or week: offered once he types, never in the untyped list. */
const ONLY_WHEN_TYPED: ReadonlySet<Dimension> = new Set<Dimension>(['day', 'week'])

/** Without typing, each dimension leads with this many values (its most common). */
export const UNTYPED_PER_DIMENSION = 6
/** However much matches, the list stays this short: typing more narrows it. */
export const MAX_CHOICES = 120

export interface ChoiceSection {
  dim: Dimension
  name: string
  choices: Facet[]
  /** Values of this dimension left out of an untyped list. */
  more: number
}

/**
 * The values to offer for what he typed. Every word typed must be in "dimension value"
 * ("setup silver", "not looked", "nov 19"), in any order and without regard to case or accents.
 */
export function filterChoices(facets: readonly Facet[], query: string, dimensionName: (dim: Dimension) => string): ChoiceSection[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const byDim = new Map<Dimension, Facet[]>()
  for (const facet of facets) {
    const list = byDim.get(facet.dim)
    if (list) list.push(facet)
    else byDim.set(facet.dim, [facet])
  }
  const sections: ChoiceSection[] = []
  let room = MAX_CHOICES
  for (const dim of FILTER_ORDER) {
    const found = byDim.get(dim)
    if (!found || room <= 0) continue
    // "No setup" and its like are offered after the values that say something.
    const all = [...found.filter((facet) => facet.key !== 'none'), ...found.filter((facet) => facet.key === 'none')]
    const name = dimensionName(dim)
    let choices: Facet[]
    let more = 0
    if (words.length === 0) {
      if (ONLY_WHEN_TYPED.has(dim)) continue
      choices = all.slice(0, UNTYPED_PER_DIMENSION)
      more = all.length - choices.length
    } else {
      const head = fold(name)
      choices = all.filter((facet) => {
        const text = `${head} ${fold(facet.label)}`
        return words.every((word) => text.includes(word))
      })
    }
    if (choices.length === 0) continue
    choices = choices.slice(0, room)
    room -= choices.length
    sections.push({ dim, name, choices, more })
  }
  return sections
}

/** Is this value in a filter of this sense already? */
export function hasFilterValue(filters: readonly Filter[], dim: Dimension, key: string, not: boolean): boolean {
  return filters.some((filter) => filter.dim === dim && filter.not === not && filter.values.includes(key))
}

/**
 * The filter to set when a value is picked: added to the values already chosen for that
 * dimension and sense ("Setup: Silver Bullet or Judas"). Picking a value that is already there
 * takes it out again; `values` is then empty when it was the last one (remove the filter).
 */
export function pickFilterValue(filters: readonly Filter[], dim: Dimension, key: string, not: boolean): Filter {
  const now = filters.find((filter) => filter.dim === dim && filter.not === not)
  if (!now) return { dim, values: [key], not }
  return { dim, values: now.values.includes(key) ? now.values.filter((value) => value !== key) : [...now.values, key], not }
}

/**
 * The lens's filters after a value is picked: the picked filter stays where it was in the row
 * of chips (a new one goes last), and a filter left with no value is gone.
 */
export function pickedFilters(filters: readonly Filter[], dim: Dimension, key: string, not: boolean): Filter[] {
  const next = pickFilterValue(filters, dim, key, not)
  const at = filters.findIndex((filter) => filter.dim === dim && filter.not === not)
  if (at === -1) return [...filters, next]
  return next.values.length === 0 ? filters.filter((_, index) => index !== at) : filters.map((filter, index) => (index === at ? next : filter))
}
