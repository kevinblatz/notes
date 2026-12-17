/**
 * The list of stories as the News page shows it: which section is on, which few lead it, what is
 * recent and what is from hours ago. Pure: the same stories at the same moment give the same page.
 */
import { HOUR_MS } from './clock'
import { leadersOf } from './news'
import type { Headline, NewsSection } from './types'

/** What the page is showing: everything, or one section. */
export type NewsFilter = NewsSection | 'all'

export function isNewsFilter(value: unknown): value is NewsFilter {
  return value === 'all' || value === 'markets' || value === 'stocks' || value === 'world' || value === 'tech' || value === 'energy'
}

export const inFilter = (headline: Headline, filter: NewsFilter): boolean => filter === 'all' || headline.sections.includes(filter)

/**
 * How much a story stands out in the list it is shown in. With everything or the markets on, by
 * what it means to the index; in any other section by how big a story it is there.
 */
export function standing(headline: Headline, filter: NewsFilter): Headline['tier'] {
  if (filter === 'all' || filter === 'markets') return headline.tier
  return headline.heat >= 5 ? 'high' : headline.heat >= 2.5 ? 'medium' : 'low'
}

/** Every word typed is somewhere in the story's title, its source, the others that carry it, or what it is about. */
export function matchesQuery(headline: Headline, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const text = [headline.title, headline.source, ...headline.also, ...headline.tags].join('\n').toLowerCase()
  return words.every((word) => text.includes(word))
}

/**
 * The few that lead the page. With everything on: the five that matter most to the index. With
 * the markets on: those of the five that are filed there. Any other section: its own biggest.
 */
export function leadersFor(top: readonly Headline[], latest: readonly Headline[], filter: NewsFilter, count: number): Headline[] {
  if (filter === 'all') return top.slice(0, count)
  if (filter === 'markets') return top.filter((headline) => headline.sections.includes('markets')).slice(0, count)
  return leadersOf(latest, filter, count)
}

export interface AgeGroup {
  key: string
  /** "2 to 6 hours ago". */
  label: string
  /** The stretch of the clock it covers; `from` is null for the last one, which has no start. */
  from: number | null
  to: number
  headlines: Headline[]
}

/** What counts as recent, and how many stories are shown as recent even on a quiet day. */
export const RECENT_MS = 2 * HOUR_MS
const MIN_RECENT = 8
/** The groups of older stories, by hours of age. */
const EDGES: ReadonlyArray<readonly [key: string, label: string, fromHours: number, toHours: number]> = [
  ['2-6', '2 to 6 hours ago', 2, 6],
  ['6-12', '6 to 12 hours ago', 6, 12],
  ['12-24', '12 to 24 hours ago', 12, 24],
  ['24+', 'Over a day ago', 24, Number.POSITIVE_INFINITY]
]

/**
 * A list (the newest first) as the recent stories and the groups of older ones. Recent is the
 * last two hours, or the newest eight when those two hours were quiet. A group with nothing in it
 * is left out.
 */
export function byAge(headlines: readonly Headline[], now: number): { recent: Headline[]; earlier: AgeGroup[] } {
  let count = 0
  while (count < headlines.length && now - headlines[count]!.at < RECENT_MS) count++
  count = Math.max(count, Math.min(MIN_RECENT, headlines.length))
  const earlier: AgeGroup[] = []
  for (const [key, label, fromHours, toHours] of EDGES) {
    const found = headlines.slice(count).filter((headline) => {
      const age = now - headline.at
      // What is newer than two hours and not among the recent (there is none) would fall in the first group.
      return age < toHours * HOUR_MS && (fromHours === 2 || age >= fromHours * HOUR_MS)
    })
    if (found.length > 0) earlier.push({ key, label, from: Number.isFinite(toHours) ? now - toHours * HOUR_MS : null, to: now - fromHours * HOUR_MS, headlines: found })
  }
  return { recent: headlines.slice(0, count), earlier }
}
