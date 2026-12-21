/**
 * The weekday review reminder (Q settings → Reminders → Weekday review). The calendar in Trades is
 * where a day is gone through, so the reminder says what is due and its button opens today's page
 * there: it asks him nothing and never opens Q's chat.
 */
import { switchTab } from '../state/actions'

/** Monday to Thursday the day, Friday the week too. `weekly` is the week's summary with its counts ("This week · 6 trades · …"). */
export function reviewReminder(weekday: number, weekly: string): string {
  return weekday === 5
    ? `Weekly review. ${weekly}. Import today’s Tradesyncer orders, then go through the day in Trades.`
    : 'Time to import today’s Tradesyncer orders, then go through the day in Trades.'
}

/** The reminder's button: today's page in Trades, with any other page closed first. */
export async function openTodayInTrades(): Promise<boolean> {
  const [{ closePages, ensureJournalLoaded, openDay }, { todayOf }] = await Promise.all([import('../trades/actions'), import('../trades/select')])
  await ensureJournalLoaded()
  if (!(await switchTab('trades'))) return false
  closePages()
  openDay(todayOf())
  return true
}
