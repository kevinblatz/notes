/**
 * His market reads, from the entries of one note (shared/noteEntries.ts), and the earlier reads
 * like one of them. Entries only: which notes may be read at all is the q switch's to say, in
 * collect.ts.
 *
 *   readsOf(noteId, entries, createdAt)   the note's reads that name something (shared/marketRead.ts)
 *   latestRead(reads)                     the one he wrote last
 *   similarReads(target, all)             earlier reads like one read, best first
 *   readsAbout(features, all, latest)     reads that name what a question names
 *   laterEntries(entries, read)           what he wrote after a read, later that same day
 *   askedLabels(features)                 what a question asks about, in the fewest words
 *
 * A read is the text entries he wrote within 20 minutes of each other, in the note's order; an
 * entry with no time joins the read before it, and a note with no times at all is one read, dated
 * by when the note was made, its time not known. Nothing here is kept: every read is worked out
 * again from the note as it is.
 */
import { ctParts } from '@shared/bias/clock'
import { overlap, readMarket, type Feature, type Scenario } from '@shared/marketRead'
import type { NoteEntry } from '@shared/noteEntries'

/** Entries this close together are one read. */
export const READ_GAP_MS = 20 * 60_000

export interface MarketReadItem {
  noteId: string
  /** The note's top-level blocks it is in. */
  indexes: number[]
  /** When it was written: its first timed entry's time, or when the note was made. */
  at: number
  /** When its last entry was written (`at` when that is not known). */
  last: number
  timeKnown: boolean
  features: Feature[]
  scenarios: Scenario[]
}

export interface ReadMatch {
  read: MarketReadItem
  /** Shared weight over their whole weight (a question: over the question's weight). */
  score: number
  shared: number
}

/** One read like another needs this much of their weight in common, at least this much weight shared, and one shared feature that is not just a timeframe. */
export const MIN_SCORE = 0.5
export const MIN_SHARED = 4

/** The text entries of a note grouped into reads, kept when they name something. */
export function readsOf(noteId: string, entries: readonly NoteEntry[], createdAt: number): MarketReadItem[] {
  const groups: Array<{ entries: NoteEntry[]; at: number | null; last: number | null }> = []
  for (const entry of entries) {
    if (entry.kind !== 'text' || !entry.text) continue
    const current = groups.at(-1)
    if (entry.at === null) {
      if (current) current.entries.push(entry)
      else groups.push({ entries: [entry], at: null, last: null })
    } else if (current && current.last !== null && Math.abs(entry.at - current.last) <= READ_GAP_MS) {
      current.entries.push(entry)
      current.last = Math.max(current.last, entry.at)
    } else groups.push({ entries: [entry], at: entry.at, last: entry.at })
  }
  const reads: MarketReadItem[] = []
  for (const group of groups) {
    const read = readMarket(group.entries.map((entry) => entry.text).join('\n'))
    if (!read) continue
    const at = group.at ?? createdAt
    reads.push({ noteId, indexes: [...new Set(group.entries.map((entry) => entry.index))], at, last: group.last ?? at, timeKnown: group.at !== null, features: read.features, scenarios: read.scenarios })
  }
  return reads
}

/** The latest read he wrote of a list (the last of equal times). */
export function latestRead(reads: readonly MarketReadItem[]): MarketReadItem | null {
  let latest: MarketReadItem | null = null
  for (const read of reads) if (!latest || read.at >= latest.at) latest = read
  return latest
}

const sameRead = (a: MarketReadItem, b: MarketReadItem): boolean => a.noteId === b.noteId && a.at === b.at && a.indexes[0] === b.indexes[0]
const byScore = (a: ReadMatch, b: ReadMatch): number => b.score - a.score || b.read.at - a.read.at

/**
 * The reads written before `target` that are like it, most alike first, then the latest. A read
 * whose time is not known is dated by its note, so it counts only when the note was made before.
 */
export function similarReads(target: Pick<MarketReadItem, 'at' | 'features'> & Partial<MarketReadItem>, all: readonly MarketReadItem[]): ReadMatch[] {
  const matches: ReadMatch[] = []
  for (const read of all) {
    if (!(read.at < target.at) || (target.noteId !== undefined && sameRead(read, target as MarketReadItem))) continue
    const both = overlap(target.features, read.features)
    const score = both.shared / (both.ownA + both.ownB - both.shared)
    if (score >= MIN_SCORE && both.shared >= MIN_SHARED && both.strong) matches.push({ read, score, shared: both.shared })
  }
  return matches.sort(byScore)
}

/** The reads that name what a question names ("a triple top", "a 4H close above the 0.79"): most of it, and something more than a timeframe. */
export function readsAbout(asked: readonly Feature[], all: readonly MarketReadItem[], latestFirst: boolean): ReadMatch[] {
  const matches: ReadMatch[] = []
  for (const read of all) {
    const both = overlap(asked, read.features)
    const score = both.ownA ? both.shared / both.ownA : 0
    if (score >= MIN_SCORE && both.strong) matches.push({ read, score, shared: both.shared })
  }
  return matches.sort(latestFirst ? (a, b) => b.read.at - a.read.at : byScore)
}

/** Up to `limit` entries of the note he wrote after the read, later the same Chicago day, in the order written. */
export function laterEntries(entries: readonly NoteEntry[], read: MarketReadItem, limit = 3): Array<NoteEntry & { at: number }> {
  if (!read.timeKnown) return []
  const day = ctParts(read.at).day
  const own = new Set(read.indexes)
  return entries
    .filter((entry): entry is NoteEntry & { at: number } => entry.kind === 'text' && entry.at !== null && entry.at > read.last && !own.has(entry.index) && ctParts(entry.at).day === day)
    .sort((a, b) => a.at - b.at)
    .slice(0, limit)
}

/**
 * What a question asks about, in the fewest words: the features it names, without the ones read
 * from another ("a triple top" is also equal highs, "the 0.79" also the OTE) or inside another.
 */
export function askedLabels(asked: readonly Feature[]): string[] {
  const firsts = asked.filter((feature, i) => !feature.key.startsWith('tf:') && asked.findIndex((other) => other.from === feature.from) === i)
  const keys = firsts.map((feature) => feature.key)
  return firsts.filter((feature) => !keys.some((key) => key !== feature.key && (key.startsWith(`${feature.key}:`) || key.endsWith(`:${feature.key}`)))).map((feature) => feature.label)
}
