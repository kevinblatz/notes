/**
 * His tags over the list (DAY.md 5.5), as pure functions: the confluences and setups that are on
 * at least one trade, most used first, each with what its trades made; and what picking one does
 * to the lens.
 *
 * A picked tag is ONE filter of the lens with that one value, so several picked tags keep the
 * trades that have ALL of them (the lens passes an entry only through every filter). That is the
 * same filter "Filter" makes for a single value, so a tag picked there shows as picked here, and
 * a figure in Stats that opens the list with such a filter lights its chip.
 */
import { filterEntries, groupKeysOf, labelOf, summarize, type QueryContext, type Summary } from '@shared/trades/query'
import type { Entry, Filter, Lens } from '@shared/trades/types'

export type TagDim = 'confluence' | 'setup'
const TAG_DIMS: readonly TagDim[] = ['confluence', 'setup']

export interface Tag {
  dim: TagDim
  key: string
  label: string
  /** The trades that carry it, under the lens with no tag picked, and what they made. */
  summary: Summary
  picked: boolean
  /** Picking it now would leave no trade (it never stands with the tags already picked). */
  none: boolean
}

/** A filter that is one picked tag: one value, kept (not "is not"), of a tag's dimension. */
export function isTagFilter(filter: Filter): boolean {
  return !filter.not && filter.values.length === 1 && filter.values[0] !== 'none' && (TAG_DIMS as readonly string[]).includes(filter.dim)
}

export const isPicked = (filters: readonly Filter[], dim: TagDim, key: string): boolean => filters.some((filter) => isTagFilter(filter) && filter.dim === dim && filter.values[0] === key)

/** The lens's filters after a click on a tag: on when it was off (as a filter of its own, last), off when it was on. */
export function toggledTag(filters: readonly Filter[], dim: TagDim, key: string): Filter[] {
  if (isPicked(filters, dim, key)) return filters.filter((filter) => !(isTagFilter(filter) && filter.dim === dim && filter.values[0] === key))
  return [...filters, { dim, values: [key], not: false }]
}

/** The lens with no tag picked: what the tags are counted over, so picking one never makes the others vanish. */
export function lensWithoutTags(lens: Lens): Lens {
  return { ...lens, filters: lens.filters.filter((filter) => !isTagFilter(filter)) }
}

/**
 * The tags to offer: every confluence and setup on at least one trade the lens holds (with no
 * tag picked), most used first; equal use keeps confluences before setups and then the order
 * they were first met. `entries` is every entry of the journal.
 */
export function tagsOf(entries: readonly Entry[], lens: Lens, ctx: QueryContext): Tag[] {
  const base = filterEntries(entries, lensWithoutTags(lens), ctx)
  const showing = filterEntries(base, { ...lens, filters: lens.filters.filter(isTagFilter) }, ctx)
  const tags: Tag[] = []
  for (const dim of TAG_DIMS) {
    const byKey = new Map<string, Entry[]>()
    for (const entry of base) {
      for (const key of groupKeysOf(entry, dim, ctx)) {
        if (key === 'none') continue
        const list = byKey.get(key)
        if (list) list.push(entry)
        else byKey.set(key, [entry])
      }
    }
    for (const [key, list] of byKey) {
      const picked = isPicked(lens.filters, dim, key)
      tags.push({ dim, key, label: labelOf(dim, key, ctx), summary: summarize(list, ctx), picked, none: !picked && !showing.some((entry) => groupKeysOf(entry, dim, ctx).includes(key)) })
    }
  }
  // Stable: equal counts stay as met.
  return tags.sort((a, b) => b.summary.entries - a.summary.entries)
}

/** How many tags a row of this width starts with; "More" shows the rest. Picked ones always show. */
export function tagsShown(width: number): number {
  return width >= 1100 ? 10 : width >= 700 ? 7 : 4
}

/** The tags showing before "More": the first `room`, and any picked one further down the list. */
export function leadingTags(tags: readonly Tag[], room: number): Tag[] {
  return tags.filter((tag, index) => index < room || tag.picked)
}
