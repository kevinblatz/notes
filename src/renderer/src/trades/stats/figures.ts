/**
 * How the Stats pages word a figure from stats.ts: its value, its range and what it left out, in
 * the three tiers (spec 4.1). Pure, so the honesty rules are tested where they are decided:
 *
 *   few     the value is not shown at all (the tile says "Too few trades to say"); counts still are
 *   early   the value muted and marked early, with its range
 *   ok      the value with its range
 *
 * Money follows the lens: with dollars hidden, `money` gives null and nothing in dollars is drawn.
 * Every text goes through format.ts; only the percent and the ratio, which it has no word for, are here.
 */
import { MULTI_VALUED } from '@shared/trades/query'
import { leftOutText, type Figure, type LeftOut } from '@shared/trades/stats'
import type { Filter } from '@shared/trades/types'
import { count, MINUS, money, r, type Unit } from '../format'

/** A rate from 0 to 1 as a whole percent: "65%". */
export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`
}

/** A ratio in hundredths, as a plain number with two places: 185 → "1.85". */
export function ratio(value: number): string {
  const whole = Math.floor(Math.abs(value) / 100)
  return `${value < 0 ? MINUS : ''}${whole}.${String(Math.abs(value) % 100).padStart(2, '0')}`
}

/** The figure's value as text, or null when it is not to be shown (few, nothing, or dollars hidden). */
export function shown(figure: Figure, write: (value: number) => string | null): string | null {
  if (figure.value === null || (!figure.fact && figure.tier === 'few')) return null
  return write(figure.value)
}

/** "likely 43 to 82%": the Wilson range of a rate. */
export function rateRange(figure: Figure): string | null {
  if (figure.tier === 'few' || figure.low === null || figure.high === null) return null
  return `likely ${Math.round(figure.low * 100)} to ${percent(figure.high)}`
}

/** "about −0.2R to +1.0R": the t range of an average R. */
export function rRange(figure: Figure): string | null {
  if (figure.tier === 'few' || figure.low === null || figure.high === null) return null
  return `about ${r(Math.round(figure.low))} to ${r(Math.round(figure.high))}`
}

/** "about +$300 to +$460": the range of an average in money; null with dollars hidden. */
export function moneyRange(figure: Figure, unit: Unit): string | null {
  if (unit === 'r' || figure.tier === 'few' || figure.low === null || figure.high === null) return null
  return `about ${money(wholeDollars(figure.low))} to ${money(wholeDollars(figure.high))}`
}

/** An average of money said to the whole dollar: "+$516" (the cents of a mean are not information). */
export function wholeDollars(cents: number): number {
  return Math.round(cents / 100) * 100
}

/** A count a figure could not use, in his words: trades, not entries; a run is trades logged as one. */
export function leftOutWords(item: LeftOut): string {
  const n = item.count
  switch (item.reason) {
    case 'no-money':
      return `${count(n, 'trade', 'trades')} without money`
    case 'no-outcome':
    case 'no-result':
      return `${count(n, 'trade', 'trades')} without a result`
    case 'run':
    case 'run-without-counts':
      return `${count(n, 'group', 'groups')} of trades logged as one`
    case 'no-r':
      return `${count(n, 'trade', 'trades')} without a stop`
    case 'no-losing-entries':
      return 'no losing trades yet'
    case 'unanswered':
      return `${count(n, 'trade', 'trades')} with no rule answered`
    default:
      return leftOutText(item)
  }
}

/** What a tile left out, with any notes of its own, in one short line (none when nothing was). */
export function leftOutLines(items: readonly LeftOut[], notes: readonly string[] = []): string[] {
  const words = [...new Set([...items.map(leftOutWords), ...notes])]
  return words.length === 0 ? [] : [words.join(' · ')]
}

/** A short cell for a table: the value, "early" folded into a muted look by the caller, or "too few" under 10. */
export function cellText(figure: Figure, write: (value: number) => string | null): { text: string; tier: Figure['tier'] } {
  const text = shown(figure, write)
  return { text: text ?? (figure.tier === 'few' && figure.n > 0 ? 'too few' : '—'), tier: figure.tier }
}

/** "13W 7L 2BE". */
export function tally(wins: number, losses: number, breakevens: number): string {
  return `${wins}W ${losses}L${breakevens > 0 ? ` ${breakevens}BE` : ''}`
}

/**
 * What no figure counts, the Log opened from a figure leaves out too (stats/open.ts): a setup he did
 * not take, a trade only said (typed, or told to Q), and a note. So the Log lists the entries the
 * figure counted, the same number of them.
 */
export const TAKEN_ONLY: Filter = { dim: 'kind', values: ['missed', 'said', 'note'], not: true }

/**
 * Whether `narrow` lets through only entries `wide` lets through, so `wide` can give way to it:
 * the same filter again, or one value of a dimension an entry has one value of, taken from the
 * values `wide` already allows. Anything else (a dimension with several values per entry, a
 * "not this") must stay beside it, or the Log would show entries the figure never counted.
 */
function within(narrow: Filter, wide: Filter): boolean {
  if (narrow.dim !== wide.dim || narrow.not !== wide.not) return false
  if (narrow.not) return narrow.values.length === wide.values.length && wide.values.every((value) => narrow.values.includes(value))
  return !MULTI_VALUED.has(narrow.dim) && narrow.values.every((value) => wide.values.includes(value))
}

/**
 * The filters that open a figure's entries in the Log: the lens's own, with the figure's added
 * (in place of a lens filter it only narrows), and what he did not take left out. So the Log
 * shows exactly the entries the figure counted.
 */
export function logFilters(current: readonly Filter[], add: readonly Filter[]): Filter[] {
  const all = [...add, TAKEN_ONLY]
  return [...current.filter((filter) => !all.some((other) => within(other, filter))), ...all]
}
