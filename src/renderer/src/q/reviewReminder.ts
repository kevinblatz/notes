/**
 * The weekday review reminder (Q settings → Reminders → Weekday review). The calendar in Trades is
 * where a day is gone through, so the reminder says what is due and its button opens that day's
 * page there: it asks him nothing and never opens Q's chat.
 *
 * The day is the session that just ended, whatever time he set: from the evening open (5 PM
 * Chicago) the trading day has already moved on to the next session, whose page is empty, so the
 * review opens the one before it, the day he just traded.
 */
import { ctParts } from '@shared/bias/clock'
import { calendarsOf, soleBookOf } from '@shared/trades/book'
import { momentsOf } from '@shared/trades/import/entry'
import { isCounted } from '@shared/trades/query'
import { dayRollMinutes, tradingDayAt } from '@shared/trades/time'
import type { Book, Entry } from '@shared/trades/types'
import { switchTab } from '../state/actions'

/** Monday to Thursday the day, Friday (and a Thursday that ends the week, watch.ts) the week too. `weekly` is the week's summary with its counts ("This week · 6 trades · …"). */
export function reviewReminder(weekday: number, weekly: string): string {
  return weekday === 5
    ? `Weekly review. ${weekly}. Import today’s Tradesyncer orders, then go through the day in Trades.`
    : 'Time to import today’s Tradesyncer orders, then go through the day in Trades.'
}

/** The evening open, on Chicago's clock: where one trading day ends and the next begins. */
const EVENING_OPEN = dayRollMinutes('America/Chicago')

/**
 * The trading day, on the journal's clock (`zone`), of the session that had just ended at `at`:
 * the trading day at `at` before the evening open, and the one that ended at the open after it.
 * Friday's session ends with the week, so a Friday review is Friday's whatever its time.
 */
export function reviewedDay(at: number, zone: string): string {
  const { minutes } = ctParts(at)
  // The last moment before the evening open of that Chicago day (clocks move by whole minutes).
  const ended = minutes >= EVENING_OPEN ? at - (at % 60_000) - (minutes - EVENING_OPEN) * 60_000 - 1 : at
  return tradingDayAt(ended, zone)
}

/**
 * The calendar (Eval | Funded) of the last trade he had taken on `day` by `at`, on the journal's
 * clock, among the trades that count: where the trades a reminder about today speaks of are, or the
 * last of them (insights/model.ts). Undefined when none of that day has a time, and when that trade
 * is in both: the calendar showing has it.
 */
export function lastBookOf(entries: Iterable<Entry>, day: string, zone: string, at: number): Book | undefined {
  let last: { tIn: number; id: string; books: readonly Book[] } | undefined
  for (const entry of entries) {
    if (entry.data.kind !== 'trade' || entry.data.day !== day || !isCounted(entry)) continue
    const tIn = momentsOf(entry.data, zone)?.tIn
    if (tIn === undefined || !(tIn <= at)) continue
    if (!last || tIn > last.tIn || (tIn === last.tIn && entry.id < last.id)) last = { tIn, id: entry.id, books: calendarsOf(entry.data) }
  }
  return last?.books.length === 1 ? last.books[0] : undefined
}

/**
 * A day's page in Trades, with any other page closed first: `dayOf` names it on the journal's
 * clock, once the journal is read. In the calendar (Eval | Funded) that has trades that day when
 * only one has; when both have, in that of his last trade by `lastBy` (when given), else in the
 * calendar showing.
 */
export async function openDayInTrades(dayOf: (zone: string) => string, lastBy?: number): Promise<boolean> {
  const [{ closePages, ensureJournalLoaded, openDay }, { getTrades }] = await Promise.all([import('../trades/actions'), import('../trades/store')])
  await ensureJournalLoaded()
  if (!(await switchTab('trades'))) return false
  closePages()
  const { config, entries } = getTrades()
  const zone = config.profile.timeZone
  const day = dayOf(zone)
  const all = Object.values(entries)
  openDay(day, { book: soleBookOf(all, day) ?? (lastBy === undefined ? undefined : lastBookOf(all, day, zone, lastBy)) })
  return true
}

/** The review reminder's button: the page of the day he just traded (`reviewedDay`), as of when the reminder came. */
export const openReviewedDay = (at: number): Promise<boolean> => openDayInTrades((zone) => reviewedDay(at, zone))

/**
 * A reminder about today's trades: today's page on the journal's clock, as of when the reminder came.
 * It speaks of his last trades, so with trades in both calendars that day it opens the last one's.
 */
export const openTradingDay = (at: number): Promise<boolean> => openDayInTrades((zone) => tradingDayAt(at, zone), at)
