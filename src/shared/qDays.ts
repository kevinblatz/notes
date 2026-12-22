/**
 * What Q keeps by the trading day, in the notes file, whole: its chat, and what he told it he did
 * ("I'm in", "passing on this one"). Each has a row a day (`tn.q.days.chat.<day>`, beside the window's
 * other stores, pageStore.ts), so every copy and every backup has all of it, and writing a line
 * writes one day. The rows are the notes file's own: the window says what changed.
 */
import { tradeDay } from './bias/clock'
import { DAYS_KEY } from './pageStore'

export const DAY_KINDS = ['chat', 'decided'] as const
export type DayKind = (typeof DAY_KINDS)[number]
export const daysKey = (kind: DayKind): string => DAYS_KEY + kind + '.'
/** The row a line belongs in: the trading day it was said on. */
export const dayKeyOf = (kind: DayKind, at: number): string => daysKey(kind) + tradeDay(at)

/** A line as the notes file sees it; what else it says is the window's (q/saved.ts, q/research/decisions.ts). */
export interface DayRow {
  id: string
  at: number
}

/** By row: the lines that are new or say something else, and the ids of the ones he deleted. */
export type DayChanges = Record<string, { put: DayRow[]; drop: string[] }>

const isRow = (value: unknown): value is DayRow =>
  typeof value === 'object' && value !== null && typeof (value as DayRow).id === 'string' && typeof (value as DayRow).at === 'number'

/** The lines of a stored row. */
export function dayRows(stored: string | undefined): DayRow[] {
  try {
    const rows: unknown = JSON.parse(stored ?? '[]')
    return Array.isArray(rows) ? rows.filter(isRow) : []
  } catch {
    return []
  }
}

/**
 * A stored row with its changes in it, each line once, in the order they were said. Null: nothing
 * is left of it. What a later version said of a line and this one does not know stays with it.
 */
export function changedDay(stored: string | undefined, { put, drop }: DayChanges[string]): string | null {
  const rows = new Map(dayRows(stored).map((row) => [row.id, row]))
  for (const row of put) rows.set(row.id, { ...rows.get(row.id), ...row })
  for (const id of drop) rows.delete(id)
  return rows.size === 0 ? null : JSON.stringify([...rows.values()].sort((a, b) => a.at - b.at))
}
