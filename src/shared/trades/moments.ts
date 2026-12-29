/** When a trade was on. A small file of its own: the window needs it from its start, and the reader and the import later. */
import { realEndMin, realStartMin } from './query'
import { addDays, momentOf } from './time'
import type { EntryData } from './types'

/**
 * The trade's two moments (ms UTC): from the file when it was imported, to the second; otherwise
 * from its day and the clock minutes he gave. An Out time that would lie before the In time is
 * on the next trading day. Null without a time in. A legacy Chicago import can have an older
 * day key for a 17:xx fill. Its recorded timestamps still identify the original trade.
 */
export function momentsOf(data: EntryData, zone: string): { tIn: number; tOut: number | null } | null {
  if (data.imported) return { tIn: data.imported.tIn, tOut: data.imported.tOut }
  const start = realStartMin(data)
  if (start === null) return null
  const tIn = momentOf(data.day, start, zone)
  if (!Number.isFinite(tIn)) return null
  const end = realEndMin(data)
  if (end === null) return { tIn, tOut: null }
  let tOut = momentOf(data.day, end, zone)
  if (tOut < tIn) tOut = momentOf(addDays(data.day, 1), end, zone)
  return { tIn, tOut: Number.isFinite(tOut) && tOut >= tIn ? tOut : null }
}
