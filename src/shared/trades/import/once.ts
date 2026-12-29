/**
 * One trade of a platform's file is on one live entry, whatever path brought it: an import, Trash,
 * Undo, a backup put together with the journal. Every such path asks here, so they agree on what
 * is the same trade and on what becomes of the second copy:
 *
 *   orderKeys     the trades a file supplied to an entry, each by its account and its key;
 *   holding       the live entries that hold one of them already;
 *   comingBack    an entry that comes back while the journal holds its trade: nothing does ('free');
 *                 the one here has only the file's numbers and this one has something of his, so it
 *                 takes that one's place, with that one's numbers ('takes'); or it stays out
 *                 ('stays': the one here has his words, or neither has any).
 *
 *   broughtIn     the same for a backup's copy, where the one here always stays: it takes the copy's
 *                 words when it has none of its own, and its numbers when the copy has more accounts.
 *
 * Nothing here deletes anything of his: a copy with something on it that the kept one has not goes
 * to Trash, or stays there.
 */
import { isNoted } from '../query'
import type { Entry, EntryData, ImportMark } from '../types'
import { platformName } from './entry'

const SEPARATOR = '\u0000'

/** Whether two plain values say the same, whatever the order of their keys; a missing key and undefined are one. */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => equal(item, b[index]))
  const keysOf = (value: object): string[] => Object.keys(value).filter((key) => (value as Record<string, unknown>)[key] !== undefined)
  const keys = keysOf(a)
  return keys.length === keysOf(b).length && keys.every((key) => equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

/** A trade of a file by its account (as names are compared) and its key. */
export const orderKey = (trade: ImportMark['trades'][number]): string => `${platformName(trade.account)}${SEPARATOR}${trade.key}`

/** The trades a file supplied to this entry; none for one no file did. */
export function orderKeys(data: Pick<EntryData, 'imported'>): string[] {
  return (data.imported?.trades ?? []).map(orderKey)
}

/** In the journal: not in Trash, and not the box's unsent text. */
const live = (entry: Entry): boolean => entry.deletedAt === null && !entry.data.draft

/** The live entries, other than `entry` itself, that hold one of its trades. */
export function holding(entry: Pick<Entry, 'id' | 'data'>, entries: Iterable<Entry>): Entry[] {
  const own = new Set(orderKeys(entry.data))
  if (own.size === 0) return []
  return [...entries].filter((other) => other.id !== entry.id && live(other) && orderKeys(other.data).some((key) => own.has(key)))
}

/** Anything on an entry that is his and not the file's: words, tags, pictures, links, a name, a star, a grade, an answer. */
export function hasHisOwn(data: EntryData): boolean {
  return (
    isNoted(data) ||
    data.shots.length > 0 ||
    data.noteIds.length > 0 ||
    data.timeframes.length > 0 ||
    data.bias !== null ||
    data.session !== null ||
    data.r !== null ||
    data.outcome !== null ||
    data.riskCents !== null ||
    (data.label ?? '') !== '' ||
    data.starredAt != null ||
    !!data.said ||
    data.review.lookedAt !== null ||
    data.review.takeAgain !== null ||
    data.review.model ||
    data.review.lesson.trim() !== '' ||
    data.rules.some((rule) => rule.answer !== null && rule.origin?.from !== 'default')
  )
}

/** What a file supplies: these are taken from the entry that has the newer numbers, everything else is his. */
const FROM_THE_FILE = ['kind', 'missed', 'day', 'entryMin', 'exitMin', 'instrument', 'direction', 'entryPrice', 'exitPrice', 'contracts'] as const

/** An entry of his with another entry's numbers from the file. A stop or target of his own stays. */
export function withNumbersOf(his: EntryData, numbers: EntryData): EntryData {
  const next = structuredClone(his)
  const from = structuredClone(numbers)
  const take = (field: keyof EntryData & keyof EntryData['origins']): void => {
    ;(next as unknown as Record<string, unknown>)[field] = from[field]
    if (from.origins[field]) next.origins[field] = from.origins[field]
    else delete next.origins[field]
  }
  for (const field of FROM_THE_FILE) take(field)
  if (next.stopPrice === null && from.stopPrice !== null) {
    take('stopPrice')
    take('stopDistance')
  }
  if (next.targetPrice === null) take('targetPrice')
  next.legs = from.legs
  next.imported = from.imported ?? null
  if (from.book) next.book = from.book
  else delete next.book
  return next
}

export type ComingBack =
  | { is: 'free' }
  /** It comes back with `data`; `instead` goes to Trash. */
  | { is: 'takes'; data: EntryData; instead: Entry }
  /** It stays out: `here` is the trade. */
  | { is: 'stays'; here: Entry }

/** What becomes of an entry that comes back (from Trash, from a backup) beside the live ones. */
export function comingBack(entry: Pick<Entry, 'id' | 'data'>, entries: Iterable<Entry>): ComingBack {
  const held = holding(entry, entries)
  const here = held[0]
  if (!here) return { is: 'free' }
  if (held.length > 1 || hasHisOwn(here.data) || !hasHisOwn(entry.data)) return { is: 'stays', here }
  const own = orderKeys(entry.data)
  const its = orderKeys(here.data)
  // The one that has every account's trade has the numbers; with neither, no account's money may go missing.
  if (own.every((key) => its.includes(key))) return { is: 'takes', data: withNumbersOf(entry.data, here.data), instead: here }
  if (its.every((key) => own.includes(key))) return { is: 'takes', data: entry.data, instead: here }
  return { is: 'stays', here }
}

export type BroughtIn =
  | { is: 'free' }
  /** The trade is here with everything of the copy's: nothing to keep. */
  | { is: 'here'; here: Entry }
  /** The one here gets what only the copy has (his words, or an account's numbers): `data` is it from now on. */
  | { is: 'adds'; here: Entry; data: EntryData }
  /** Both have something of his: the one here stays, the copy goes to Trash. */
  | { is: 'extra'; here: Entry }

/** What becomes of a backup's live copy beside the live entries. */
export function broughtIn(copy: Pick<Entry, 'id' | 'data'>, entries: Iterable<Entry>): BroughtIn {
  const held = holding(copy, entries)
  const here = held[0]
  if (!here) return { is: 'free' }
  const same = (a: EntryData, b: EntryData): boolean => equal({ ...a, loggedAt: 0 }, { ...b, loggedAt: 0 })
  const his = hasHisOwn(copy.data) && !same(withNumbersOf(copy.data, here.data), here.data)
  if (his && (held.length > 1 || hasHisOwn(here.data))) return { is: 'extra', here }
  const own = orderKeys(copy.data)
  const its = orderKeys(here.data)
  const more = held.length === 1 && own.length > its.length && its.every((key) => own.includes(key))
  return his || more ? { is: 'adds', here, data: withNumbersOf(his ? copy.data : here.data, more ? copy.data : here.data) } : { is: 'here', here }
}

/**
 * The live entries that hold a trade another one holds too (an older version could store it twice):
 * the ones to keep, some with better numbers, and the ones that go to Trash. The one with something
 * of his is kept, then the one with more accounts, then the last one changed.
 */
export function doubled(entries: readonly Entry[]): { keep: Array<{ id: string; data: EntryData }>; drop: string[] } {
  const order = [...entries].sort((a, b) => Number(hasHisOwn(b.data)) - Number(hasHisOwn(a.data)) || orderKeys(b.data).length - orderKeys(a.data).length || b.updatedAt - a.updatedAt)
  const kept: Entry[] = []
  const changed = new Set<string>()
  const drop: string[] = []
  for (const entry of order) {
    const held = holding(entry, kept)
    if (held.length === 0) {
      kept.push(entry)
      continue
    }
    drop.push(entry.id)
    // The copy without words may have an account the kept one has not: its numbers are then the whole trade's.
    const back = held.length === 1 ? comingBack(held[0]!, [entry]) : null
    if (back?.is === 'takes' && orderKeys(entry.data).length > orderKeys(held[0]!.data).length) {
      kept[kept.indexOf(held[0]!)] = { ...held[0]!, data: back.data }
      changed.add(held[0]!.id)
    }
  }
  return { keep: kept.filter((entry) => changed.has(entry.id)).map(({ id, data }) => ({ id, data })), drop }
}
