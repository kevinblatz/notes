/**
 * The one minimum sample for any share the app shows: a win rate, a plan followed, a box's part of
 * the whole, a month's "won". Below it a share is withheld and only its counts show ("7 of 12");
 * from it, the share shows. In the journal its range shows on the Stats Overview tiles and in the
 * Edge cells, and only the bare percentage on the calendar's month line and in the Process boxes
 * (trade-journal SPEC.md 4.1). q (q/sample.ts) and the journal's Stats and calendar read this one
 * number, so the same trades never give two answers.
 */
export const MIN_SAMPLE = 30
