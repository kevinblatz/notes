/**
 * Q's chat in the notes file, whole: a row for each trading day (`tn.q.chat.<day>`, beside the
 * window's other stores, pageStore.ts), so every copy and every backup has all of it, and writing a
 * line writes one day. The rows are the notes file's own: the window says what changed.
 */
import { tradeDay } from './bias/clock'
import { CHAT_KEY } from './pageStore'

/** The row a line belongs in: the trading day it was said on. */
export const chatKeyOf = (at: number): string => CHAT_KEY + tradeDay(at)

/** A line as the notes file sees it; what else it says is the window's (q/saved.ts). */
export interface ChatRow {
  id: string
  at: number
}

/** By row: the lines that are new or say something else, and the ids of the ones he deleted. */
export type ChatChanges = Record<string, { put: ChatRow[]; drop: string[] }>

const isRow = (value: unknown): value is ChatRow =>
  typeof value === 'object' && value !== null && typeof (value as ChatRow).id === 'string' && typeof (value as ChatRow).at === 'number'

/** The lines of a stored row. */
export function chatRows(stored: string | undefined): ChatRow[] {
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
export function changedChat(stored: string | undefined, { put, drop }: ChatChanges[string]): string | null {
  const rows = new Map(chatRows(stored).map((row) => [row.id, row]))
  for (const row of put) rows.set(row.id, { ...rows.get(row.id), ...row })
  for (const id of drop) rows.delete(id)
  return rows.size === 0 ? null : JSON.stringify([...rows.values()].sort((a, b) => a.at - b.at))
}
