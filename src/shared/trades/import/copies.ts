/**
 * When two accounts' fills are one trade that was copied, by their times and market alone. One rule
 * for every place that asks: the import, putting the accounts of a file together (plan.ts), and
 * whoever finds the same trade kept twice (../twins.ts).
 */
import type { Direction, EntryData } from '../types'
import { importedRoot } from './entry'
import { familyOf, instrumentOf } from './products'

/** Two accounts' trades are one copied trade when they opened within this of each other. */
export const COPY_WINDOW_MS = 90_000
/** A copier is a moment behind its lead: two trades of a few seconds still count as overlapping when one ends this shortly before the other begins. */
const COPY_LAG_MS = 5_000
/** Two contracts of one family (MES and ES) that no order links are one copied trade only when opened within this. */
const FAMILY_WINDOW_MS = 5_000

export interface Span {
  tIn: number
  tOut: number | null
}
/** One account's trade, as far as this asks: the root of its contract ("MES"), its side and its moments. */
export interface Filled extends Span {
  root: string
  direction: Direction | null
}

/** The trade an import put on an entry, the same way; null for one no file brought. */
export function filledOf(data: EntryData): Filled | null {
  const root = importedRoot(data)
  return data.imported && root !== null ? { root, direction: data.direction, tIn: data.imported.tIn, tOut: data.imported.tOut } : null
}

export const overlapping = (a: Span, b: Span): boolean => a.tIn <= (b.tOut ?? Number.POSITIVE_INFINITY) + COPY_LAG_MS && b.tIn <= (a.tOut ?? Number.POSITIVE_INFINITY) + COPY_LAG_MS

export const oneFamily = (a: string, b: string): boolean => a === b || (familyOf(instrumentOf(a)) !== null && familyOf(instrumentOf(a)) === familyOf(instrumentOf(b)))

/** They can be copies of one trade whatever their orders say: one side, one family, held at the same time. */
export const alike = (a: Filled, b: Filled): boolean => a.direction !== null && a.direction === b.direction && oneFamily(a.root, b.root) && overlapping(a, b)

/** Opened near enough to be copies when nothing else links them: within 90 seconds on one contract, within five on the family's two. */
export const nearEnough = (a: Filled, b: Filled): boolean => Math.abs(a.tIn - b.tIn) <= (a.root === b.root ? COPY_WINDOW_MS : FAMILY_WINDOW_MS)
