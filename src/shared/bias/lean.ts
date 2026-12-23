/**
 * The lean: which way the tape points for the index he is looking at, by rules he can read.
 *
 * It is a count of signs, each shown with its number, not a forecast and not advice:
 * - the index against the last day's close;
 * - where price is against that day's high and low, and against the Asia and London ranges
 *   (through a range and holding, or through it and back inside: a failed break);
 * - fear (VIX), the 10-year yield and the dollar, each once it has traded in the index's own
 *   trading day: a yield that last moved this afternoon says nothing about tonight.
 * Oil is shown beside them and takes no side. A high-impact release near the clock and the two
 * indexes disagreeing are said separately as cautions. With the market closed, or prices more
 * than an hour old, the signs are still listed and no side is called.
 */
import { isSpoken, justOut, nextRed } from './calendar'
import { ctClockLabel, HOUR_MS, MINUTE_MS, spanLabel, tradeDay, whenLabel, whoseDay } from './clock'
import { marketOpen } from './dates'
import type { EconEvent, Lean, LeanReason, Level, LevelSet, MapSymbol, Quote } from './types'

export interface LeanInput {
  symbol: MapSymbol
  /** The index he is looking at, and the other one. */
  index: Quote | null
  other: Quote | null
  levels: LevelSet | null
  vix: Quote | null
  us10y: Quote | null
  dollar: Quote | null
  oil: Quote | null
  events: readonly EconEvent[]
  now: number
}

/** A move smaller than these is "flat". */
const INDEX_PCT = 0.15
const VIX_PCT = 3
const YIELD_BP = 3
const DOLLAR_PCT = 0.25
const OIL_PCT = 1.5
/** The score, from -1 to 1, a lean needs to be called bullish or bearish. */
const SIDE_AT = 0.25
/** Prices older than this are said to be old; past the second, no side is called on them. */
const OLD_MS = 45 * MINUTE_MS
const TOO_OLD_MS = HOUR_MS

export function priceText(value: number, digits: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  })
}

export function signed(value: number, digits: number, unit = ''): string {
  const shown = priceText(Math.abs(value), digits)
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${shown}${unit}`
}

const levelOf = (levels: LevelSet, key: Level['key']): Level | null => levels.levels.find((level) => level.key === key) ?? null

/** Price against one range: through it and holding, through it and back (a failed break), or inside. */
function rangeRead(key: string, name: string, high: Level | null, low: Level | null, last: number, weight: number, now: number): LeanReason | null {
  if (!high || !low || high.state !== 'set') return null
  const top = priceText(high.price, 2)
  const bottom = priceText(low.price, 2)
  if (last > high.price) return { key, text: `Above ${name} high (${top})`, vote: 1, weight }
  if (last < low.price) return { key, text: `Below ${name} low (${bottom})`, vote: -1, weight }
  const tookHigh = high.takenAt
  const tookLow = low.takenAt
  if (tookHigh !== null && (tookLow === null || tookHigh > tookLow)) {
    return {
      key,
      text: `Took ${name} high (${top}) at ${whenLabel(tookHigh, now)} and is back under it`,
      vote: -1,
      weight
    }
  }
  if (tookLow !== null)
    return {
      key,
      text: `Took ${name} low (${bottom}) at ${whenLabel(tookLow, now)} and is back over it`,
      vote: 1,
      weight
    }
  const middle = (high.price + low.price) / 2
  return {
    key,
    text: `Inside ${name} range, ${last >= middle ? 'upper' : 'lower'} half (${bottom} to ${top})`,
    vote: 0,
    weight
  }
}

/** Whose the previous day's levels are: the close's own day where that is the day that made them. */
function whoseLevels(levels: LevelSet, whose: string, now: number): string {
  const made = levels.spans.find((span) => span.key === 'previousDay')
  return made ? whoseDay(made.to, now) : whose
}

const pct = (quote: Quote): string => signed(quote.changePct ?? 0, 2, '%')
/** The size of a move with no sign, for a sentence that already says up or down. */
const size = (quote: Quote): string => `${priceText(Math.abs(quote.changePct ?? 0), 2)}%`

/** The lean for one index; null until there is a price for it with a close to measure from. */
export function leanOf(input: LeanInput): Lean | null {
  const { index, other, levels, vix, us10y, dollar, oil, now, symbol } = input
  if (!index || index.changePct === null) return null
  const reasons: LeanReason[] = []
  const cautions: string[] = []
  /** Whose close the change is from; the previous day's levels are the same day's. */
  const whose = index.previousAt === null ? "yesterday's" : whoseDay(index.previousAt, now)
  const day = tradeDay(index.at)
  /** False for a price from an earlier trading day than the index's: it is said, and counts for nothing. */
  const current = (quote: Quote): boolean => tradeDay(quote.at) === day
  const old = (key: string, name: string, quote: Quote): void => {
    reasons.push({ key, text: `${name}: last price is from ${whenLabel(quote.at, now)}, not counted`, vote: 0, weight: 0 })
  }

  const move = index.changePct
  reasons.push({
    key: 'index',
    text: Math.abs(move) < INDEX_PCT ? `${symbol} is flat on the day (${pct(index)})` : `${symbol} is ${move > 0 ? 'up' : 'down'} ${size(index)} since ${whose} close`,
    vote: move >= INDEX_PCT ? 1 : move <= -INDEX_PCT ? -1 : 0,
    weight: 2
  })

  if (levels) {
    const reads = [
      rangeRead('previousDay', whoseLevels(levels, whose, now), levelOf(levels, 'pdh'), levelOf(levels, 'pdl'), levels.last, 2, now),
      rangeRead('london', 'the London', levelOf(levels, 'londonHigh'), levelOf(levels, 'londonLow'), levels.last, 1, now),
      rangeRead('asia', 'the Asia', levelOf(levels, 'asiaHigh'), levelOf(levels, 'asiaLow'), levels.last, 1, now)
    ]
    for (const read of reads) if (read) reasons.push(read)
  }

  if (vix && !current(vix)) old('vix', 'VIX', vix)
  else if (vix && vix.changePct !== null) {
    const vote = vix.changePct <= -VIX_PCT ? 1 : vix.changePct >= VIX_PCT ? -1 : 0
    const level = priceText(vix.last, 2)
    reasons.push({
      key: 'vix',
      text: vote === 0 ? `VIX is steady at ${level} (${pct(vix)})` : `VIX is ${vote > 0 ? 'down' : 'up'} ${size(vix)} to ${level}: fear is ${vote > 0 ? 'easing' : 'rising'}`,
      vote,
      weight: 1
    })
    if (vix.last >= 25) cautions.push(`VIX is above 25 (${level}): ranges are wide and fast.`)
  }

  if (us10y && !current(us10y)) old('us10y', '10-year yield', us10y)
  else if (us10y && us10y.change !== null) {
    // The yield is quoted in percent: a change of 0.05 is five basis points.
    const points = us10y.change * 100
    const vote = points <= -YIELD_BP ? 1 : points >= YIELD_BP ? -1 : 0
    const level = `${priceText(us10y.last, 2)}%`
    const move10 = `${signed(points, 1)} bp`
    reasons.push({
      key: 'us10y',
      text:
        vote === 0
          ? `10-year yield is steady at ${level} (${move10})`
          : `10-year yield is ${vote > 0 ? 'down' : 'up'} ${priceText(Math.abs(points), 1)} bp to ${level}: a ${vote > 0 ? 'tailwind' : 'headwind'}${symbol === 'MNQ' ? ', more so for MNQ' : ''}`,
      vote,
      weight: symbol === 'MNQ' ? 1.5 : 1
    })
  }

  if (dollar && !current(dollar)) old('dollar', 'Dollar', dollar)
  else if (dollar && dollar.changePct !== null) {
    const vote = dollar.changePct <= -DOLLAR_PCT ? 1 : dollar.changePct >= DOLLAR_PCT ? -1 : 0
    reasons.push({
      key: 'dollar',
      text: vote === 0 ? `Dollar is steady (${pct(dollar)})` : `Dollar is ${vote > 0 ? 'down' : 'up'} ${size(dollar)}: a mild ${vote > 0 ? 'tailwind' : 'headwind'}`,
      vote,
      weight: 0.5
    })
  }

  if (oil && current(oil) && oil.changePct !== null && Math.abs(oil.changePct) >= OIL_PCT) {
    reasons.push({
      key: 'oil',
      text: `Crude oil is ${oil.changePct > 0 ? 'up' : 'down'} ${size(oil)} to $${priceText(oil.last, 2)}: it feeds inflation talk, and takes no side here`,
      vote: 0,
      weight: 0
    })
  }

  if (other && current(other) && other.changePct !== null && Math.abs(move) >= INDEX_PCT && Math.abs(other.changePct) >= INDEX_PCT && Math.sign(move) !== Math.sign(other.changePct)) {
    cautions.push(`${symbol} and ${other.label} disagree (${symbol} ${pct(index)}, ${other.label} ${pct(other)}).`)
  }

  const ahead = nextRed(input.events, now)
  if (ahead && ahead.at - now <= 90 * MINUTE_MS) cautions.push(`${ahead.title} at ${ctClockLabel(ahead.at)} (in ${spanLabel(ahead.at - now)}). ${isSpoken(ahead) ? 'It' : 'The number'} can flip this.`)
  const out = justOut(input.events, now, 10 * MINUTE_MS)
  if (out) cautions.push(`${out.title} ${isSpoken(out) ? 'started' : 'came out'} ${spanLabel(now - out.at)} ago. Let the first move settle.`)

  const age = now - index.at
  const closed = !marketOpen(now)
  const why = closed ? 'the market is closed' : age > TOO_OLD_MS ? `prices are ${spanLabel(age)} old` : ''
  if (closed) cautions.push('This is where it stood at the close.')
  else if (age > OLD_MS) cautions.push(`Prices are ${spanLabel(age)} old.`)

  let total = 0
  let sum = 0
  let up = 0
  let down = 0
  for (const reason of reasons) {
    total += reason.weight
    sum += reason.vote * reason.weight
    if (reason.vote > 0) up++
    if (reason.vote < 0) down++
  }
  const score = total > 0 ? Math.round((sum / total) * 100) / 100 : 0
  return {
    side: why !== '' ? 'none' : score >= SIDE_AT ? 'bullish' : score <= -SIDE_AT ? 'bearish' : 'mixed',
    why,
    score,
    up,
    down,
    reasons,
    cautions
  }
}
