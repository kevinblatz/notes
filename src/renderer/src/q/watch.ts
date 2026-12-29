/**
 * What Q's reminders say at a moment (QWatch.tsx shows them, once each): the weekday review, the
 * trade limit, the loss limit, a mistake he tagged on his last two trades, and in the morning a
 * setup he keeps letting go. Q stays in the
 * background: a reminder says what is so and where to look. Only the loss limit asks a question, one
 * to pause on; none asks him for a lesson or anything to fill in, and the ones about his day open its
 * page in Trades, never Q's chat. None comes from a pattern in his trades (findings/level.ts): those
 * wait until he asks. The setup he keeps letting go is no such pattern: it is a count of the ones he
 * wrote down himself (ask/keeps.ts), and says nothing of what they would have made.
 */
import { ctParts, shiftDay } from '@shared/bias/clock'
import { closedAllDay } from '@shared/bias/dates'
import { clockText } from '@shared/trades/time'
import type { JournalConfig } from '@shared/trades/types'
import { dueNow, type LetGo, type SaidOf } from './ask/keeps'
import type { Preferences } from './memory'
import { reviewReminder } from './reviewReminder'

export interface Notice {
  /** Shown once: by this key. */
  key: string
  text: string
  /**
   * What its button opens: Q's stats ('stats'); the day he just traded, in Trades ('review',
   * reviewReminder.ts `openReviewedDay`); today's page in Trades, in the calendar of his last trade ('today');
   * "What you let go" on Trade insights ('letGo').
   */
  to: 'stats' | 'review' | 'today' | 'letGo'
}

/** What the reminders read of his journal (insights/evidence.ts `useEvidence`). */
export interface WatchEvidence {
  loaded: boolean
  weekly: string
  todayCount: number
  lossStreak: number
  /** A mistake tagged on his last two trades today (insights/model.ts), or null. */
  reminder: string | null
}

/** The reminders due at `at`, on Chicago's clock: none on a day the market is closed. */
export function watchNotices(at: number, ev: WatchEvidence, prefs: Pick<Preferences, 'daily' | 'clock' | 'coach' | 'limit' | 'streak'>): Notice[] {
  const { day, weekday, minutes } = ctParts(at)
  if (closedAllDay(day) || !ev.loaded) return []
  const due: Notice[] = []
  // The week is gone through on its last trading day: the Thursday, when the Friday is closed.
  const weekEnds = weekday === 4 && closedAllDay(shiftDay(day, 1))
  if (prefs.daily && prefs.clock === clockText(minutes)) due.push({ key: day + '-review', text: reviewReminder(weekEnds ? 5 : weekday, ev.weekly), to: 'review' })
  if (prefs.coach) {
    if (prefs.limit > 0 && ev.todayCount >= prefs.limit)
      due.push({ key: day + '-limit', text: 'Your journal has ' + ev.todayCount + ' scored trades today. Your review threshold is ' + prefs.limit + '.', to: 'stats' })
    if (prefs.streak > 0 && ev.lossStreak >= prefs.streak)
      due.push({ key: day + '-loss', text: 'The last ' + ev.lossStreak + ' recorded trades today were losses. Pause. What would invalidate your next idea?', to: 'stats' })
    else if (ev.reminder && ev.lossStreak < 2) due.push({ key: day + '-rule', text: ev.reminder, to: 'today' })
  }
  return due
}

/** Before the day begins in earnest: from 6:00 until 10:00 in the morning, Chicago's clock. */
const MORNING = [6 * 60, 10 * 60] as const
/** Whether it is a moment for the morning reminder at all: only then is what he let go counted. */
export function isMorning(at: number): boolean {
  const { day, minutes } = ctParts(at)
  return minutes >= MORNING[0] && minutes < MORNING[1] && !closedAllDay(day)
}
/** The setup he keeps letting go, when there is one to say this morning. One a day: its key is the day's. */
export function letGoNotice(at: number, rows: readonly LetGo[], names: Pick<JournalConfig, 'setups' | 'confluences' | 'states' | 'mistakes'>, said: SaidOf): (Notice & { said: SaidOf }) | null {
  if (!isMorning(at)) return null
  const { day } = ctParts(at)
  // Said today, whatever it was of.
  if (Object.values(said).some((told) => told.day === day)) return null
  const due = dueNow(rows, day, names, said)
  return due && { key: day + '-let-go', text: due.text, to: 'letGo', said: due.said }
}
