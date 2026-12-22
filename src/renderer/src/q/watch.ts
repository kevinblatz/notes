/**
 * What Q's reminders say at a moment (QWatch.tsx shows them, once each): the weekday review, the
 * hour that held up on the held-out days, the trade limit, the loss limit, and a mistake he tagged
 * on his last two trades. Q stays in the background: a reminder says what is so and where to look.
 * Only the loss limit asks a question, one to pause on; none asks him for a lesson or anything to
 * fill in, and the ones about his day open its page in Trades, never Q's chat.
 */
import { ctParts, shiftDay } from '@shared/bias/clock'
import { closedAllDay } from '@shared/bias/dates'
import { clockText } from '@shared/trades/time'
import type { Preferences } from './memory'
import { reviewReminder } from './reviewReminder'

export interface Notice {
  /** Shown once: by this key. */
  key: string
  text: string
  /**
   * What its button opens: Q's stats ('stats'); the day he just traded, in Trades ('review',
   * reviewReminder.ts `openReviewedDay`); today's page in Trades, in the calendar of his last trade ('today').
   */
  to: 'stats' | 'review' | 'today'
}

/** What the reminders read of his journal (insights/evidence.ts `useEvidence`). */
export interface WatchEvidence {
  loaded: boolean
  weekly: string
  bestHour: string | null
  bestHourNote: string | null
  /** The clock the best hour is on. */
  clock: string
  todayCount: number
  lossStreak: number
  /** A mistake tagged on his last two trades today (insights/model.ts), or null. */
  reminder: string | null
}

/** The reminders due at `at`, on Chicago's clock: none on a day the market is closed. */
export function watchNotices(at: number, ev: WatchEvidence, prefs: Pick<Preferences, 'daily' | 'clock' | 'watchTime' | 'coach' | 'limit' | 'streak'>): Notice[] {
  const { day, weekday, minutes } = ctParts(at)
  if (closedAllDay(day) || !ev.loaded) return []
  const due: Notice[] = []
  // The week is gone through on its last trading day: the Thursday, when the Friday is closed.
  const weekEnds = weekday === 4 && closedAllDay(shiftDay(day, 1))
  if (prefs.daily && prefs.clock === clockText(minutes)) due.push({ key: day + '-review', text: reviewReminder(weekEnds ? 5 : weekday, ev.weekly), to: 'review' })
  // Only an hour that led on older days and held up on the held-out latest 30% of days.
  if (prefs.watchTime && ev.bestHour && ev.bestHourNote) {
    const zoneTime = new Intl.DateTimeFormat('en-GB', { timeZone: ev.clock, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at))
    if (zoneTime === ev.bestHour) due.push({ key: day + '-hour', text: ev.bestHourNote, to: 'stats' })
  }
  if (prefs.coach) {
    if (prefs.limit > 0 && ev.todayCount >= prefs.limit)
      due.push({ key: day + '-limit', text: 'Your journal has ' + ev.todayCount + ' scored trades today. Your review threshold is ' + prefs.limit + '.', to: 'stats' })
    if (prefs.streak > 0 && ev.lossStreak >= prefs.streak)
      due.push({ key: day + '-loss', text: 'The last ' + ev.lossStreak + ' recorded trades today were losses. Pause. What would invalidate your next idea?', to: 'stats' })
    else if (ev.reminder && ev.lossStreak < 2) due.push({ key: day + '-rule', text: ev.reminder, to: 'today' })
  }
  return due
}
