/**
 * One sample rule for every rate or ranking q shows from his trades.
 *
 * - Counts always carry their n: "7 of 12".
 * - A win rate, and every "N of M won", is wins out of wins + losses, the breakevens named beside it:
 *   the same as in the calendar, the trade list and Stats (@shared/trades/stats).
 * - A rate (a percentage) shows only from MIN_SAMPLE decided items, with its 95% range:
 *   "18 of 32 (56%, range 39–72%)". Below that it is withheld: "not enough yet: 12 of 30".
 * - Any "best" or "worst" claim needs MIN_SAMPLE in every group it compares, and a group comparison
 *   also needs each group's items over MIN_DAYS trading days.
 *
 * Every screen uses this one minimum, the journal's Stats and calendar too (@shared/sampleSize).
 * None sets its own.
 */
import { MIN_SAMPLE } from '@shared/sampleSize'

export { MIN_SAMPLE }

/** Enough items for a rough read. */
export const enough = (n: number) => Number.isSafeInteger(n) && n >= MIN_SAMPLE

/**
 * A group in a comparison also needs its items spread over MIN_DAYS trading days or more, so that one
 * session cannot carry a whole group: 31 trades tagged revenge, all on one tilt day, compare nothing.
 */
export const MIN_DAYS = 5

/** Enough items over enough trading days for one group of a comparison. */
export const enoughGroup = (n: number, days: number) => enough(n) && Number.isSafeInteger(days) && days >= MIN_DAYS

/** "7 of 12" */
export const countOf = (k: number, n: number) => k + ' of ' + n

/** "not enough yet: 12 of 30" */
export const notYet = (n: number) => 'not enough yet: ' + n + ' of ' + MIN_SAMPLE

/** The 95% Wilson range of k in n, as whole percents: [low, high]. */
export function wilson(k: number, n: number): [number, number] {
  if (!(n > 0) || k < 0 || k > n) return [0, 100]
  const z = 1.959964
  const p = k / n
  const centre = p + (z * z) / (2 * n)
  const spread = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  const scale = 1 + (z * z) / n
  return [Math.max(0, Math.floor((100 * (centre - spread)) / scale)), Math.min(100, Math.ceil((100 * (centre + spread)) / scale))]
}

/** A percentage of k in n, or null below the minimum. */
export function percent(k: number, n: number): number | null {
  return enough(n) && k >= 0 && k <= n ? Math.round((100 * k) / n) : null
}

/** Only the rate: "56%, range 39–72%", "not enough yet: 12 of 30", or "no results yet" at 0. */
export function rate(k: number, n: number) {
  if (!n) return 'no results yet'
  const p = percent(k, n)
  if (p === null) return notYet(n)
  const [low, high] = wilson(k, n)
  return p + '%, range ' + low + '–' + high + '%'
}

/** The count with its rate: "18 of 32 (56%, range 39–72%)" or "7 of 12 (not enough yet: 12 of 30)". */
export function share(k: number, n: number) {
  return countOf(k, n) + (n ? ' (' + rate(k, n) + ')' : '')
}
