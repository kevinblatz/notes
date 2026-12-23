/**
 * How the Stats pages word a figure from stats.ts: its value, its range and what it left out, in
 * the three tiers (spec 4.1). Pure, so the honesty rules are tested where they are decided:
 *
 *   few     the value is not shown at all (the tile says "Too few trades to say"); counts still are
 *   early   the value muted and marked early, with its range
 *   ok      the value with its range
 *
 * Money follows the lens: with dollars hidden, `money` gives null and nothing in dollars is drawn.
 * Every text goes through format.ts; only the percent, which it has no word for, is here.
 */
import { MULTI_VALUED } from '@shared/trades/query'
import { MIN_SAMPLE } from '@shared/sampleSize'
import { leftOutText, type DayPoint, type Figure, type LeftOut, type Overview } from '@shared/trades/stats'
import type { Filter } from '@shared/trades/types'
import { amount, count, money, rAverage, type Unit } from '../format'

/** A rate from 0 to 1 as a whole percent: "65%". 23 of 40 is 58%: 0.575 × 100 falls just under 57.5 in the computer's own sums. */
export function percent(rate: number): string {
  return `${Math.round(Number((rate * 100).toFixed(6)))}%`
}

/**
 * The money made against the money lost, in words that need no working out: "$1.80 made for each $1
 * lost" ("no losing trades yet" while there is nothing to divide by). Null under 10 trades.
 */
export function madeForEach(figure: Figure): string | null {
  if (figure.tier === 'few') return null
  if (figure.value === null) return figure.leftOut.some((item) => item.reason === 'no-losing-entries') ? 'no losing trades yet' : null
  return `${amount(figure.value)} made for each $1 lost`
}

/** How far the win rate is from being one (it needs `MIN_SAMPLE` trades won or lost): "Win rate shows from 30 won or lost: 23 to go". Null once it shows. */
export function rateToGo(winRate: Figure): string | null {
  return winRate.tier === 'few' ? `Win rate shows from ${MIN_SAMPLE} won or lost: ${MIN_SAMPLE - winRate.n} to go` : null
}

/**
 * How his days went, the same words wherever they are said: "22 up, 4 down, 1 flat". A day is up or
 * down by its money, in $ and in R alike, as the calendar tints it. `drawn` is what the chart in R
 * says when some of them have no R and so no column: "25 of 27 days have R".
 */
export function daysWent(days: readonly DayPoint[], unit: Unit): { days: number; went: string; drawn: string } {
  const known = days.filter((point) => point.moneyEntries > 0)
  const up = known.filter((point) => point.net > 0).length
  const down = known.filter((point) => point.net < 0).length
  const flat = known.length - up - down
  const went = `${up} up, ${down} down${flat > 0 ? `, ${flat} flat` : ''}`
  const withR = days.filter((point) => point.rTrades > 0).length
  return { days: known.length, went, drawn: unit === 'r' && withR < known.length ? `${withR} of ${count(known.length, 'day', 'days')} have R` : `${count(known.length, 'day', 'days')} · ${went}` }
}

/** "last 3 lost": said beside the wins and losses from three in a row. */
export function streakText(streak: Overview['streak']): string | null {
  return streak === null || streak.n < 3 ? null : `last ${streak.n} ${streak.outcome === 'win' ? 'won' : 'lost'}`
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
  return `about ${rAverage(figure.low)} to ${rAverage(figure.high)}`
}

/** "about +$300 to +$460": the range of an average in money; null with dollars hidden. */
export function moneyRange(figure: Figure, unit: Unit): string | null {
  if (unit === 'r' || figure.tier === 'few' || figure.low === null || figure.high === null) return null
  return `about ${money(meanCents(figure.low))} to ${money(meanCents(figure.high))}`
}

/** An average of money said to the whole dollar: "+$516" (the cents of a mean are not information), but for one under ten dollars: "+$3.40". */
export function meanCents(cents: number): number {
  return Math.abs(cents) < 1000 ? Math.round(cents) : Math.round(cents / 100) * 100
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
      return `${n} logged as several trades at once`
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
