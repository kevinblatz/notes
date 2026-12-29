/**
 * The daily banner: once a day, from 8:30 AM Chicago on, a big banner across the top of the screen
 * says the words below, and stays until its X is clicked. These are the rules only; the timer is
 * src/main/bannerClock.ts and the window is src/main/bannerWindow.ts.
 *
 * The day is the Chicago calendar day, as everywhere else the app reads a clock for trading. If
 * the app is not running at 8:30 AM (the computer is off or asleep), the banner comes up the
 * first time it is running after that, the same day: a day is never skipped by being late.
 */
import { ctMoment, ctParts, shiftDay } from './bias/clock'
import type { ThemeKey } from './types'

/** 8:30 AM Chicago, in minutes after midnight. */
export const BANNER_MINUTES = 8 * 60 + 30

/** The banner window's title: how the Windows check finds it, and never "Trading Notes" itself. */
export const BANNER_WINDOW_TITLE = 'Trading Notes reminder'

export const BANNER_TITLE = 'If you’re not patient, you’ll never make it.'
export const BANNER_TEXT = 'Read your rules. Take a breath.'

/**
 * What the banner is painted on, per theme: the sheet colour of app.css. The window is given this
 * colour before its page has loaded, so it never flashes another one (banner.css says the same).
 */
export const BANNER_GROUND: Record<ThemeKey, string> = {
  charcoal: '#25262a',
  midnight: '#1a1b1e',
  paper: '#f5f3ed'
}

/**
 * The day (YYYY-MM-DD on the Chicago calendar) whose banner belongs on screen at `now`: today's,
 * from 8:30 AM until its X has been clicked. Null before 8:30 AM, and once today's is closed.
 * `closedDay` is the day of the banner last closed with its X.
 */
export function bannerDue(now: number, closedDay: string | null): string | null {
  if (!Number.isFinite(now)) return null
  const { day } = ctParts(now)
  const at = ctMoment(day, BANNER_MINUTES)
  if (!Number.isFinite(at) || now < at) return null
  return closedDay === day ? null : day
}

/** The next moment the Chicago clock reads 8:30 AM, after `now`. NaN when `now` is not a time. */
export function nextBannerAt(now: number): number {
  if (!Number.isFinite(now)) return Number.NaN
  const { day } = ctParts(now)
  const today = ctMoment(day, BANNER_MINUTES)
  return now < today ? today : ctMoment(shiftDay(day, 1), BANNER_MINUTES)
}
