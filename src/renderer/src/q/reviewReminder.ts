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
import { soleBookOf } from '@shared/trades/book'
import { dayRollMinutes, tradingDayAt } from '@shared/trades/time'
import { switchTab } from '../state/actions'

/** Monday to Thursday the day, Friday the week too. `weekly` is the week's summary with its counts ("This week · 6 trades · …"). */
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
 * A day's page in Trades, with any other page closed first: `dayOf` names it on the journal's
 * clock, once the journal is read. In the calendar (Eval | Funded) that has trades that day when
 * only one has; otherwise in the calendar showing.
 */
export async function openDayInTrades(dayOf: (zone: string) => string): Promise<boolean> {
  const [{ closePages, ensureJournalLoaded, openDay }, { getTrades }] = await Promise.all([import('../trades/actions'), import('../trades/store')])
  await ensureJournalLoaded()
  if (!(await switchTab('trades'))) return false
  closePages()
  const { config, entries } = getTrades()
  const day = dayOf(config.profile.timeZone)
  openDay(day, { book: soleBookOf(Object.values(entries), day) })
  return true
}

/** The review reminder's button: the page of the day he just traded (`reviewedDay`), as of when the reminder came. */
export const openReviewedDay = (at: number): Promise<boolean> => openDayInTrades((zone) => reviewedDay(at, zone))

/** A reminder about today's trades: today's page on the journal's clock, as of when the reminder came. */
export const openTradingDay = (at: number): Promise<boolean> => openDayInTrades((zone) => tradingDayAt(at, zone))
