/**
 * The luck gate: how often chance alone would make some cut of his trades look as one-sided as this
 * one does. Some cut always looks striking: of 25 days with nothing in them, nearly every journal
 * has one with a 20-point gap in wins. So a cut is judged beside all the others Q looks at.
 *
 *   lookAt(rows, seed)               the trades of one look, ready to be weighed
 *   scoresOf(look, cuts)             each cut's score and its luck among them all
 *   scoreBeside(look, cut, largest)  one more cut, held to the same bar as that list
 *
 * How it works:
 *   1. Each trade's result for one contract is ranked inside its market, so one huge day weighs no
 *      more than any other and markets of different sizes mix. (A cut that compares markets ranks
 *      across them, each result against its own market's usual one.)
 *   2. A cut's score adds up, day by day, how its trades ranked against the rest. Days, not trades:
 *      one good session is one piece of evidence, not five.
 *   3. The sign of every day is flipped at random, 2,000 times, the same flips for every cut, and the
 *      largest score of all cuts is kept each time: that is what luck can do with this list.
 *   4. A cut's luck is how often that was at least as large as its own score.
 *
 * The flips come from a fixed seed, so the same trades always give the same answer.
 * It takes days as independent of one another; a slow change of the market over months can still
 * fool it, which is why a pattern must also hold on newer trades (level.ts).
 */
import type { DayKey } from '@shared/trades/types'

/** What the gate sees of a trade. */
export interface Weighed {
  day: DayKey
  market: string | null
  unit: number | null
}
/** Which side of a cut each trade of the look is on: 1 in it, 0 on the other side, -1 left out. May run on past the look. */
export type Sides = Int8Array
export interface Weighing {
  sides: Sides
  across?: boolean
}

export const FLIPS = 2000
/** Fewer trades than this on a side, or on fewer days, and nothing can be told. */
export const SIDE_MIN = 10
export const SIDE_DAYS = 4
/** A market with fewer trades than this has no usual result to rank against. */
const MARKET_MIN = 10
/** Sums of the same numbers in another order differ in their last digits. */
const SAME = 1e-9

export interface Look {
  /** Each trade's day, as a number from 0. */
  day: Int32Array
  days: number
  /** Each trade's rank inside its market, from -0.5 to 0.5; NaN when it has none. */
  within: Float64Array
  /** The same across markets. */
  across: () => Float64Array
  /** Eight days' signs a byte, FLIPS of them after one another for each eight days. */
  signs: Uint8Array
}

/** mulberry32: the same numbers from the same seed on every machine. */
function numbers(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (t ^ (t >>> 14)) >>> 0
  }
}

/** Mid-ranks of `value` over `of`, scaled to run from -0.5 to 0.5. */
function rank(of: number[], value: (i: number) => number, into: Float64Array): void {
  const order = [...of].sort((a, b) => value(a) - value(b))
  for (let from = 0; from < order.length; ) {
    let to = from
    while (to + 1 < order.length && value(order[to + 1]!) === value(order[from]!)) to++
    for (let i = from; i <= to; i++) into[order[i]!] = ((from + to) / 2 + 0.5) / order.length - 0.5
    from = to + 1
  }
}

export function lookAt(rows: readonly Weighed[], seed: number): Look {
  const place = new Map([...new Set(rows.map((row) => row.day))].sort().map((day, i) => [day, i]))
  const markets = new Map<string, number[]>()
  rows.forEach((row, i) => {
    if (row.market === null || row.unit === null) return
    const list = markets.get(row.market)
    if (list) list.push(i)
    else markets.set(row.market, [i])
  })
  const enough = [...markets.values()].filter((list) => list.length >= MARKET_MIN)
  const within = new Float64Array(rows.length).fill(Number.NaN)
  for (const list of enough) rank(list, (i) => rows[i]!.unit!, within)
  let across: Float64Array | null = null
  const blocks = Math.ceil(place.size / 8)
  const signs = new Uint8Array(blocks * FLIPS)
  const draw = numbers(seed)
  for (let i = 0; i < signs.length; i += 4) {
    const bits = draw()
    signs[i] = bits
    signs[i + 1] = bits >>> 8
    signs[i + 2] = bits >>> 16
    signs[i + 3] = bits >>> 24
  }
  return {
    day: Int32Array.from(rows, (row) => place.get(row.day)!),
    days: place.size,
    within,
    across: () => {
      if (across) return across
      across = new Float64Array(rows.length).fill(Number.NaN)
      const scaled = new Float64Array(rows.length)
      for (const list of enough) {
        const sizes = list.map((i) => Math.abs(rows[i]!.unit!)).sort((a, b) => a - b)
        const usual = sizes[sizes.length >> 1]! || 1
        for (const i of list) scaled[i] = rows[i]!.unit! / usual
      }
      rank(enough.flat(), (i) => scaled[i]!, across)
      return across
    },
    signs
  }
}

/** A cut's score by day, scaled so that its flips spread by 1; null when a side is too thin to tell anything. */
function daily(look: Look, { sides, across }: Weighing): { z: number; byDay: Float64Array } | null {
  const ranks = across ? look.across() : look.within
  const inIt = new Uint8Array(look.days)
  const outside = new Uint8Array(look.days)
  let a = 0
  let b = 0
  let sum = 0
  for (let i = 0; i < ranks.length; i++) {
    const side = sides[i]!
    const rank = ranks[i]!
    if (side < 0 || rank !== rank) continue
    sum += rank
    if (side) {
      a++
      inIt[look.day[i]!] = 1
    } else {
      b++
      outside[look.day[i]!] = 1
    }
  }
  const count = (marks: Uint8Array): number => marks.reduce((n, mark) => n + mark, 0)
  if (a < SIDE_MIN || b < SIDE_MIN || count(inIt) < SIDE_DAYS || count(outside) < SIDE_DAYS) return null
  const average = sum / (a + b)
  const share = a / (a + b)
  const byDay = new Float64Array(look.days)
  for (let i = 0; i < ranks.length; i++) {
    const side = sides[i]!
    const rank = ranks[i]!
    if (side < 0 || rank !== rank) continue
    byDay[look.day[i]!]! += (side - share) * (rank - average)
  }
  let total = 0
  let squares = 0
  for (const value of byDay) {
    total += value
    squares += value * value
  }
  if (squares === 0) return null
  const spread = Math.sqrt(squares)
  for (let d = 0; d < byDay.length; d++) byDay[d]! /= spread
  return { z: total / spread, byDay }
}

/** What the score would have been under each set of flips. Eight days at a time: their 256 possible sums are worked out once. */
function flipped(look: Look, byDay: Float64Array): Float64Array {
  const sums = new Float64Array(FLIPS)
  const table = new Float64Array(256)
  for (let block = 0; block * 8 < byDay.length; block++) {
    let all = 0
    for (let bit = 0; bit < 8; bit++) all += byDay[block * 8 + bit] ?? 0
    table[0] = all
    for (let mask = 1; mask < 256; mask++) {
      const low = 31 - Math.clz32(mask & -mask)
      table[mask] = table[mask & (mask - 1)]! - 2 * (byDay[block * 8 + low] ?? 0)
    }
    const from = block * FLIPS
    for (let flip = 0; flip < FLIPS; flip++) sums[flip]! += table[look.signs[from + flip]!]!
  }
  return sums
}

export interface Score {
  /** Above 0: the cut's own trades did better. */
  z: number
  /** How often luck alone does at least as much somewhere on the list: 0.01 is once in a hundred journals. */
  luck: number
}

/** How often the largest of a list was at least `z`; `also` counts this cut's own flips among them. */
function luckOf(z: number, largest: Float64Array, also?: Float64Array): number {
  const bar = Math.abs(z) - SAME
  let over = 0
  for (let flip = 0; flip < FLIPS; flip++) if (largest[flip]! >= bar || (also && Math.abs(also[flip]!) >= bar)) over++
  return (over + 1) / (FLIPS + 1)
}

/** The scores of a list of cuts weighed together, and the largest score luck gave anywhere on it, flip by flip. */
export function scoresOf(look: Look, cuts: readonly Weighing[]): { scores: Array<Score | null>; largest: Float64Array } {
  const largest = new Float64Array(FLIPS)
  const found = cuts.map((cut) => {
    const own = daily(look, cut)
    if (!own) return null
    const sums = flipped(look, own.byDay)
    for (let flip = 0; flip < FLIPS; flip++) {
      const size = Math.abs(sums[flip]!)
      if (size > largest[flip]!) largest[flip] = size
    }
    return own.z
  })
  return { scores: found.map((z) => (z === null ? null : { z, luck: luckOf(z, largest) })), largest }
}

/** One cut more, held to the bar of a list already weighed, as if it had stood on it. */
export function scoreBeside(look: Look, cut: Weighing, largest: Float64Array): Score | null {
  const own = daily(look, cut)
  return own && { z: own.z, luck: luckOf(own.z, largest, flipped(look, own.byDay)) }
}
