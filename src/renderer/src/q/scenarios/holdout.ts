/**
 * The held-out test: the latest 30% of closed trading days are kept aside, and a finding from
 * the days before them counts only if it holds up on them. Days split whole, so ties and copies
 * never cross over. Today is in neither set.
 */
export const HELD_OUT_SHARE = 0.3

/**
 * The first held-out day of sorted past days, or null. The latest HELD_OUT_SHARE of the days are
 * held out, rounded up to whole days ("3 of 10", "4 of 11"), and at least one earlier day stays for
 * learning.
 */
export function heldOutFrom(days: readonly string[]): string | null {
  const boundary = Math.max(1, days.length - Math.ceil(days.length * HELD_OUT_SHARE))
  return days[boundary] ?? null
}
