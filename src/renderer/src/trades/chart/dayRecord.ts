/**
 * Whose day page a trade's chart comes from (Eval | Funded, DAY.md 5.1). Each calendar has its own
 * page of a date with its own pictures, but the chart of a date is one market's day: a trade moved
 * to the other calendar, or one whose chart he put only on the other page, is still drawn on it.
 */
import { bookOf, otherBook } from '@shared/trades/book'
import type { Entry } from '@shared/trades/types'
import { dayRecordOf } from '../select'
import type { TradesState } from '../store'
import { markOf } from './marks'
import { chartsHolding } from './scene'

/**
 * The day page this trade's chart is read from: its own calendar's when a chart there holds the
 * trade, else the other calendar's when one there does. With no chart that holds it: its own page,
 * or the other's when only that one has a chart picture (it stands in, undrawn). One answer for
 * every place that shows a trade's chart. Only read: nothing is copied, and the other page is never
 * written to.
 */
export function dayChartRecordFor(entry: Entry | null, state: TradesState): Entry | null {
  if (!entry) return null
  const book = bookOf(entry.data)
  const own = dayRecordOf(entry.data.day, state, book)
  const other = dayRecordOf(entry.data.day, state, otherBook(book))
  if (!other) return own
  const mark = markOf(entry, state.config.profile.timeZone)
  const holds = (record: Entry | null): boolean => mark !== null && record !== null && chartsHolding(record.data.shots, mark).length > 0
  if (holds(own)) return own
  if (holds(other)) return other
  const charted = (record: Entry | null): boolean => record !== null && record.data.shots.some((shot) => shot.role === 'chart')
  return !charted(own) && charted(other) ? other : own
}
