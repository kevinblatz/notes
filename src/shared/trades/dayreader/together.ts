/**
 * What he tells of several trades in one go, read before any trade is told by itself:
 *
 *   list     lists that match, one entry of each for one trade: "+8 -3 -3 +12. 834 902 921 1010",
 *            "won the first two, lost the third. short short long", "3 trades, 2nd one paid, 1st and 3rd stopped",
 *            "lost three straight on shorts, 7326 7328 7331"
 *   tally    several trades counted up as one: "6 trades, 4w 2l, 9:00 to 9:40", "3 longs, every one stopped"
 *   all      said once for all of them: "3 micros on both", "all longs on mnq today"
 *
 * Nothing here is a trade yet. Whether a tally or a list is of trades he also tells one by one is
 * for read.ts to decide, which knows them. A single list with nothing beside it ("+212 +95 +160") says
 * neither what it counts nor how many, and stays with the day.
 */
import { byWord } from '../../byWord'
import type { Direction, Hundredths, Outcome } from '../types'
import { marketsNamed, type Named } from './market'
import type { Fact, Tok } from './scan'
import { isContractNoun, set } from './words'

export interface ListTrade {
  /** Its own words of the lists. */
  toks: number[]
  direction: Direction | null
  /** As written: minutes after midnight, by his own clock. */
  min: { min: number; fixed: boolean } | null
  outcome: Outcome | null
  /** In hundredths of R. */
  r: number | null
  /** Where he got in, when the list is of prices, and where out when it says so. */
  entry?: Hundredths
  exit?: Hundredths
}
export interface List {
  trades: ListTrade[]
  t0: number
  /** Every token of its sentences. */
  toks: number[]
  /** Nothing beside it says what it lists: only as many trades told one by one can take it. */
  alone: boolean
}
export interface Tally {
  t0: number
  t1: number
  count: number
  winners: number | null
  losers: number | null
  from: { min: number; fixed: boolean } | null
  to: { min: number; fixed: boolean } | null
  direction: Direction | null
  contracts: number | null
}
export interface ForAll {
  direction: Direction | null
  contracts: number | null
  market: Named | null
  /** "Both shorts": only when there are two. */
  both: boolean
  /** "2 cons on both": the size is of two trades. */
  pair: boolean
  /** "2 mnq 3 mes": how many of each market. */
  each: Map<string, number>
  toks: Set<number>
}
export interface Together {
  lists: List[]
  /** Sizes in the order told: "3 lots then 1". */
  sizes: { values: number[]; toks: number[] } | null
  tallies: Tally[]
  all: ForAll
}

const SMALL = byWord<number>({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, couple: 2 })
const NUMBER_WORDS = ['two', 'three', 'four', 'five', 'six']
const PLACE = byWord<number>({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 })
const SIDES = byWord<Direction>({ long: 'long', longs: 'long', short: 'short', shorts: 'short' })
const COUNTED = set('trades|scalps|entries|longs|shorts|trips|turns|trade|scalp')
const BETWEEN = set('quick|small|little|dumb|good|bad|mes|mnq|es|nq|fast|round|shitty|stupid|random|straight|tiny')
const NOT_AFTER = set('today|a|per|max|left|away|this|on|in')
/** "The two shorts", "after 3 trades", "max 3 trades": trades pointed at, a limit, no tally. */
const NOT_BEFORE = set('the|of|after|every|max|to|another|next|first|last|these|those|all|my|by|other|only|cap|limit|than|under|over|within')
const WON = set('w|win|wins|won|winner|winners')
const LOST = set('l|loss|losses|lost|loser|losers')
const HIT = set('hit|won|worked|paid|win|wins|winner|winners|tp|green')
const FAILED = set('didnt|didn\'t|lost|stopped|failed|loss|losses|loser|losers|red|missed')
const SESSION_HEAD = set('am|pm|morning|afternoon|lunch|open|close|london|ny|premarket')
const QUANT = set('all|both|each|every|everything|everyone|apiece|rest|others|other|throughout')
const ONLY = set('all|only|just|everything|strictly|nothing|every')
const OTHER_DAYS = /^(?:yesterday|yday|week|weeks|weekly|month|months|days|mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday)$/
/** What he planned, wanted or looks for: nothing he did. */
const PLANS = set('plan|plans|planned|planning|looking|look|want|wanted|bias|should|tomorrow|rule|rules|gonna|if|wait|waiting|next|leaning|expecting')
const SEPARATES = set('and|then|n')

/** The sentences of the write-up as [t0, t1). */
export function sentencesOf(toks: readonly Tok[]): Array<[number, number]> {
  const out: Array<[number, number]> = []
  for (let t0 = 0; t0 < toks.length; ) {
    let t1 = t0
    while (t1 < toks.length && toks[t1]!.sentence === toks[t0]!.sentence) t1++
    out.push([t0, t1])
    t0 = t1
  }
  return out
}

const isPunct = (tok: Tok | undefined): boolean => tok?.kind === 'punct'
const wordAt = (toks: readonly Tok[], i: number, t1: number): string => (i >= 0 && i < t1 && toks[i]?.kind === 'word' ? toks[i]!.w : '')
/** A small count at `i`: "7", "seven". */
function countAt(toks: readonly Tok[], i: number): number | null {
  const tok = toks[i]
  if (!tok) return null
  if (tok.kind === 'word') return SMALL[tok.w] ?? null
  return tok.kind === 'num' && tok.whole && !tok.mark && !tok.suffix && tok.value >= 1 && tok.value <= 60 ? tok.value : null
}
/** A clock at `i`, with its colon or without: "9:05", "905". */
function clockAt(toks: readonly Tok[], i: number): { min: number; fixed: boolean } | null {
  const tok = toks[i]
  if (!tok) return null
  if (tok.kind === 'time') return { min: tok.min, fixed: tok.fixed }
  if (tok.kind !== 'num' || !tok.whole || tok.mark || (tok.suffix && tok.suffix !== 'am' && tok.suffix !== 'pm') || tok.value < 100 || tok.value > 2359 || tok.value % 100 > 59) return null
  const h = Math.floor(tok.value / 100)
  const half = tok.suffix
  return { min: ((half ? h % 12 : h) + (half === 'pm' ? 12 : 0)) * 60 + (tok.value % 100), fixed: !!half || h >= 13 }
}
/** On a clock of twelve hours, minutes after 7 in the morning: 1:10 comes after 11:50. */
const later = (at: { min: number; fixed: boolean }): number => (!at.fixed && at.min < 7 * 60 ? at.min + 720 : at.min)

/** A window of time in [t0, t1): "830 to 855", "from 9:00 to 9:45", "9:30-10:15". */
function windowIn(toks: readonly Tok[], t0: number, t1: number): { from: { min: number; fixed: boolean }; to: { min: number; fixed: boolean } } | null {
  for (let i = t0; i + 2 < t1; i++) {
    const joined = /^[-–]$/.test(toks[i + 1]!.raw) || ['to', 'til', 'till', 'until', 'and'].includes(toks[i + 1]!.w)
    const from = joined ? clockAt(toks, i) : null
    const to = joined ? clockAt(toks, i + 2) : null
    if (!from || !to || later(to) <= later(from)) continue
    // "Up 300 to 450 dollars", "300 to 450 pts": an amount.
    if (['up', 'down', 'made', 'lost', 'risk', 'risked'].includes(wordAt(toks, i - 1, t1)) || /^(?:pts?|points?|ticks?|dollars|bucks|cons?|contracts?|usd)$/.test(wordAt(toks, i + 3, t1))) continue
    return { from, to }
  }
  return null
}

interface Signed {
  toks: number[]
  value: number
  unit: '$' | 'pts' | 'r' | null
}
/** Two or more signed numbers in a row, with only a comma, a slash or "and" between them. */
function signedIn(toks: readonly Tok[], t0: number, t1: number): Signed[] | null {
  let run: Signed[] = []
  let best: Signed[] = []
  let gap = false
  for (let i = t0; i < t1; i++) {
    const tok = toks[i]!
    const sign = tok.kind === 'punct' && /^[+\-−]$/.test(tok.raw) && toks[i + 1]?.kind === 'num' && toks[i + 1]!.mark === '$' && toks[i + 1]!.from === tok.to
    const at = sign ? i + 1 : i
    const num = toks[at]!
    if (num.kind === 'num' && num.value < 100_000 && (sign || /^[+\-−]$/.test(num.mark))) {
      const minus = /[-−]/.test(sign ? tok.raw : num.mark)
      const own = [...(sign ? [i] : []), at]
      let unit: Signed['unit'] = num.mark === '$' ? '$' : /^(?:r|rr)$/.test(num.suffix) ? 'r' : /^(?:pts?|ticks?)$/.test(num.suffix) ? 'pts' : null
      const after = wordAt(toks, at + 1, t1)
      if (['bucks', 'dollars', 'usd'].includes(after)) unit = '$'
      if (['pt', 'pts', 'point', 'points'].includes(after)) unit = 'pts'
      if (after === 'r') unit = 'r'
      if (unit !== null && after !== '' && !num.suffix && num.mark !== '$') own.push(at + 1)
      run.push({ toks: own, value: minus ? -num.value : num.value, unit })
      gap = false
      i = own[own.length - 1]!
      if (run.length > best.length) best = run
      continue
    }
    if (run.length > 0 && !gap && ((tok.kind === 'punct' && /^[,/|]$/.test(tok.raw)) || (tok.kind === 'word' && SEPARATES.has(tok.w)))) {
      gap = tok.kind === 'word'
      continue
    }
    run = []
    gap = false
  }
  if (best.length < 2) return null
  const said = best.find((one) => one.unit !== null)?.unit ?? null
  return best.map((one) => ({ ...one, unit: one.unit ?? said }))
}

/** A sentence that is nothing but clocks, each after the one before: "834 902 921 1010". */
function timesIn(toks: readonly Tok[], t0: number, t1: number): Array<{ tok: number; at: { min: number; fixed: boolean } }> | null {
  const out: Array<{ tok: number; at: { min: number; fixed: boolean } }> = []
  for (let i = t0; i < t1; i++) {
    const at = clockAt(toks, i)
    if (at) out.push({ tok: i, at })
    else if (!(isPunct(toks[i]) || SEPARATES.has(wordAt(toks, i, t1)) || (out.length === 0 && ['at', 'times', 'time', 'in', 'around'].includes(wordAt(toks, i, t1))))) return null
  }
  return out.length >= 2 && out.every((one, k) => k === 0 || later(one.at) > later(out[k - 1]!.at)) ? out : null
}

/** Sides and nothing else, two or more: "long long short short". */
function sidesIn(toks: readonly Tok[], t0: number, t1: number): Array<{ tok: number; side: Direction }> | null {
  const out: Array<{ tok: number; side: Direction }> = []
  for (let i = t0; i < t1; i++) {
    const side = SIDES[wordAt(toks, i, t1)]
    if (side) out.push({ tok: i, side })
    else if (!(isPunct(toks[i]) || SEPARATES.has(wordAt(toks, i, t1)))) return null
  }
  return out.length >= 2 ? out : null
}

/** How one of them went, and the word that is that one's own. */
interface Told {
  tok: number
  outcome: Outcome
}

/** The place in a day a word names: "first", "the 4th". */
function placeAt(toks: readonly Tok[], i: number, t1: number): number | null {
  const tok = toks[i]
  if (!tok || i >= t1) return null
  if (tok.kind === 'num') return tok.whole && /^(?:st|nd|rd|th)$/.test(tok.suffix) && tok.value <= 30 ? tok.value : tok.mark === '#' && tok.whole && tok.value <= 30 ? tok.value : null
  return tok.kind === 'word' ? PLACE[tok.w] ?? null : null
}

/** "Won the first two, lost the third", "lost the first won the next two": how each went, in the order of the day. */
function resultsInOrder(toks: readonly Tok[], t0: number, t1: number): Told[] | null {
  const out: Told[] = []
  let verbs = 0
  let i = t0
  while (i < t1) {
    const word = wordAt(toks, i, t1)
    if (isPunct(toks[i]) || SEPARATES.has(word) || word === 'i' || word === 'but') {
      i++
      continue
    }
    const outcome: Outcome | null = word === 'won' ? 'win' : word === 'lost' ? 'loss' : null
    if (!outcome) return verbs >= 2 ? out : null
    let j = i + 1
    if (wordAt(toks, j, t1) === 'the') j++
    const place = placeAt(toks, j, t1)
    const next = ['next', 'last', 'final', 'other'].includes(wordAt(toks, j, t1))
    if (place === null && !next) return verbs >= 2 ? out : null
    if (place !== null && place !== out.length + 1) return null
    j++
    let many = countAt(toks, j) ?? 1
    if (countAt(toks, j) !== null) j++
    if (['one', 'ones', 'trade', 'trades'].includes(wordAt(toks, j, t1))) j++
    many = Math.min(many, 20)
    // "Won the first two": each of the two has a word of it, from the back; the rest is the first one's.
    for (let step = 0; step < many; step++) out.push({ tok: step === 0 ? i : Math.max(i + 1, j - many + step), outcome })
    verbs++
    i = j
  }
  return verbs >= 2 ? out : null
}

/** "The 1st and 3rd hit, the 2nd didnt": which of them went which way, over one sentence or the next one too. */
function resultsByPlace(toks: readonly Tok[], t0: number, t1: number): { by: Map<number, Told>; t1: number } | null {
  const by = new Map<number, Told>()
  let groups = 0
  let places: Array<{ place: number; tok: number }> = []
  let end = t0
  for (let i = t0; i < t1; i++) {
    const word = wordAt(toks, i, t1)
    const place = placeAt(toks, i, t1)
    if (place !== null) {
      places.push({ place, tok: i })
      continue
    }
    if (isPunct(toks[i]) || ['and', 'the', 'one', 'ones', 'trade', 'trades', 'both', 'were', 'was', 'all', 'but', 'n'].includes(word)) continue
    const outcome: Outcome | null = FAILED.has(word) ? 'loss' : HIT.has(word) ? 'win' : null
    if (places.length === 0 || !outcome) {
      if (places.length > 0) return null
      if (groups > 0) break
      continue
    }
    for (const one of places) {
      if (by.has(one.place)) return null
      by.set(one.place, { tok: one.tok, outcome })
    }
    groups++
    places = []
    end = i + 1
    // "didnt hit", "stopped out".
    if (['hit', 'work', 'out', 'pay'].includes(wordAt(toks, i + 1, t1))) {
      i++
      end = i + 1
    }
  }
  return groups >= 2 && places.length === 0 ? { by, t1: end } : null
}

/** "w l l w", "WLLW", "win loss loss win": three or more. */
function resultsAsLetters(toks: readonly Tok[], t0: number, t1: number): Told[] | null {
  let run: Told[] = []
  for (let i = t0; i < t1; i++) {
    const word = wordAt(toks, i, t1)
    if (/^[wl]{3,}$/.test(word) && /w/.test(word) && /l/.test(word) && toks[i]!.raw === toks[i]!.raw.toUpperCase()) return [...word].map((letter) => ({ tok: i, outcome: letter === 'w' ? 'win' : 'loss' }))
    const outcome: Outcome | null = ['w', 'win'].includes(word) ? 'win' : ['l', 'loss'].includes(word) ? 'loss' : null
    if (outcome) run.push({ tok: i, outcome })
    else if (!isPunct(toks[i])) {
      if (run.length >= 3) return run
      run = []
    }
  }
  return run.length >= 3 ? run : null
}

const RUN = set('row|straight|times|trades|scalps|shorts|longs|losers|winners|losses|wins')
const TRADED = set('shorted|longed|short|long|shorts|longs|entries|trades|scalps|times|x')
const LEFT_AT = set('out|sold|covered|closed|exited|stopped')
/** `lead`: the words that count them, which are of none of them. */
type Priced = { toks: number[]; trades: ListTrade[]; lead?: number[] }
const outcomeOf = (value: number): Outcome => (value > 0 ? 'win' : value < 0 ? 'loss' : 'breakeven')

/** As many results as trades, in their order, right behind them: "7506 7507.5 7508.25. -4 -4 +12". */
function withResults(toks: readonly Tok[], list: Priced, from: number, t1: number): Priced {
  const signed = signedIn(toks, from, Math.min(t1, from + 3 * list.trades.length + 6))
  if (!signed || signed.length !== list.trades.length) return list
  list.trades.forEach((trade, k) => {
    trade.toks.push(...signed[k]!.toks)
    trade.outcome = outcomeOf(signed[k]!.value)
    trade.r = signed[k]!.unit === 'r' ? Math.round(signed[k]!.value * 100) : null
  })
  return { ...list, toks: [...new Set([...list.toks, ...signed.flatMap((one) => one.toks)])].sort((a, b) => a - b) }
}

/**
 * "Lost three straight on shorts, 7326 7328 7331", "shorted it 3x. 7319, 7322, 7325", "both longs, 7301 and 7304, both out at 7312":
 * as many prices as trades he counts, each the way into one; and where they ended, said of each or once for all.
 */
function pricesIn(toks: readonly Tok[], facts: readonly Fact[], t0: number, t1: number, next: readonly [number, number] | null): Priced | null {
  const priceAt = (i: number): Hundredths | null => {
    const fact = facts.find((one) => one.tok === i && one.kind === 'price' && !one.level)
    return fact?.kind === 'price' ? fact.value : null
  }
  /** The prices from `at` on that stand side by side, and whether a mark or "and" keeps the last two apart. */
  const listAt = (at: number, end: number): { prices: number[]; apart: boolean } => {
    const prices: number[] = []
    let apart = false
    for (let k = at; k < end; k++) {
      if (priceAt(k) !== null) {
        if (prices.length > 0) apart = k - prices.at(-1)! > 1
        prices.push(k)
      } else if (prices.length === 0 || !(/^[,/&]$/.test(toks[k]!.raw) || toks[k]!.w === 'and')) break
    }
    return { prices, apart }
  }
  for (let i = t0; i < t1; i++) {
    const tok = toks[i]!
    const both = tok.w === 'both'
    const many = countAt(toks, i) ?? (tok.kind === 'num' && tok.whole && tok.suffix === 'x' && !tok.mark && tok.value <= 20 ? tok.value : both ? 2 : null)
    if (many === null || many < 2) continue
    const [before, after] = [wordAt(toks, i - 1, t1), wordAt(toks, i + 1, t1)]
    const outcome: Outcome | null = before === 'lost' || ['losers', 'losses'].includes(after) ? 'loss' : before === 'won' || ['winners', 'wins'].includes(after) ? 'win' : null
    let at = i + 1
    while (at < t1 && at < i + 9 && toks[at]!.kind !== 'num') at++
    const between = toks.slice(i + 1, at).map((one) => one.w)
    const lead = toks.slice(Math.max(t0, i - 7), i).filter((one) => one.kind === 'word').map((one) => one.w)
    const direction = [...between, ...lead.reverse()].map((word) => SIDES[word.replace(/(?:ed|ing)$/, '')]).find((side) => side !== undefined) ?? null
    const told = outcome ? between.some((word) => RUN.has(word)) : direction !== null && (tok.suffix === 'x' || between.some((word) => TRADED.has(word)))
    if (!told) continue
    // The list may be the whole of the next sentence: "shorted that range 3x. 7506, 7507.5, 7508.25."
    const over = at >= t1 && next !== null && priceAt(next[0]) !== null
    const end = over ? next[1] : t1
    const { prices, apart } = listAt(over ? next[0] : at, end)
    if (prices.length !== many || (many === 2 && !apart && !outcome)) continue
    const last = prices[many - 1]!
    if (over && toks.slice(last + 1, end).some((one) => one.kind !== 'punct')) continue
    if (toks[last + 1]?.sentence === toks[last]!.sentence && (toks[last + 1]!.w === 'to' || /^[>\-–—]$/.test(toks[last + 1]!.raw))) continue
    const first = before === 'lost' || before === 'won' ? i - 1 : i
    const trades: ListTrade[] = prices.map((price) => ({ toks: [price], direction, min: null, outcome, r: null, entry: priceAt(price)! }))
    let stop = last + 1
    // ", both out at 7312", "out 7309 and 7312".
    let k = last + 1
    while (k < end && k < last + 5 && (toks[k]!.kind === 'punct' || ['both', 'all', 'and', 'each', 'got', 'then', 'them'].includes(toks[k]!.w))) k++
    if (LEFT_AT.has(wordAt(toks, k, end))) {
      let to = k + 1
      while (to < end && to < k + 5 && ['at', '@', 'of', 'both', 'all', 'them', 'around'].includes(toks[to]!.raw.toLowerCase())) to++
      const outs = listAt(to, end).prices
      if (outs.length === 1 || outs.length === many) {
        trades.forEach((trade, n) => {
          trade.exit = priceAt(outs[outs.length === 1 ? 0 : n]!)!
          if (outs.length === many) trade.toks.push(outs[n]!)
        })
        stop = outs.at(-1)! + 1
      }
    }
    const span = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, step) => from + step)
    if (outcome) return withResults(toks, { toks: span(first, stop), trades }, stop, toks.length)
    let from = i
    while (from > t0 && toks[from - 1]!.kind === 'word' && !facts.some((fact) => fact.tok === from - 1 && fact.kind !== 'side')) from--
    return { ...withResults(toks, { toks: span(prices[0]!, stop), trades }, stop, toks.length), lead: span(from, over ? t1 : prices[0]!) }
  }
  return null
}

const DID_IT = set('it|that|them|spot|there|same|again|short|long|shorts|longs|them')
/** "Long 7311 twice, -3 both times", "two losers at one price, long 7311 each time, -3 -4": one way in, taken as often as he says. */
function timesOver(toks: readonly Tok[], facts: readonly Fact[], t0: number, t1: number): Priced | null {
  const prices = facts.filter((fact) => fact.tok >= t0 && fact.tok < t1 && fact.kind === 'price')
  const price = prices[0]
  if (prices.length !== 1 || price?.kind !== 'price' || price.level) return null
  for (let i = t0; i < t1; i++) {
    const word = wordAt(toks, i, t1)
    const next = wordAt(toks, i + 1, t1)
    const many = word === 'twice' ? 2 : word === 'both' && next === 'times' ? 2 : next === 'times' ? countAt(toks, i) : null
    if (many === null || many < 2 || many > 5) continue
    // Right behind his price or his side: "the level held twice" is the market's.
    const lead = toks[i - 1]
    if (!lead || i === t0 || !(i - 1 === price.tok || (lead.kind === 'punct' && i - 2 === price.tok) || DID_IT.has(lead.w))) continue
    const sides = [...new Set(toks.slice(t0, i).map((tok) => SIDES[tok.w]).filter((side) => side !== undefined))]
    if (sides.length !== 1 || toks.slice(t0, i).some((tok) => ['tapped', 'tagged', 'touched', 'tested', 'swept', 'hit', 'held', 'rejected'].includes(tok.w))) return null
    const span = word === 'twice' ? 1 : 2
    // Each of them needs a word of its own.
    const own = [price.tok, ...Array.from({ length: span }, (_, step) => i + step), ...(i > price.tok + 1 ? [price.tok + 1] : [])]
    const spare = toks.slice(i + span, t1).map((tok) => tok.i)
    const each = [...own, ...spare].slice(0, many)
    if (each.length < many) return null
    const result = toks.slice(i, Math.min(toks.length, t1)).find((tok) => tok.kind === 'num' && /^[+\-−]$/.test(tok.mark) && tok.value < 1000)
    const outcome = /\b(?:losers|losses|lost|stopped)\b/.test(toks.slice(t0, t1).map((tok) => tok.w).join(' ')) ? 'loss' : result ? (result.mark === '+' ? 'win' : 'loss') : null
    const trades: ListTrade[] = each.map((tok) => ({ toks: [tok], direction: sides[0]!, min: null, outcome, r: null, entry: price.value }))
    return withResults(toks, { toks: Array.from({ length: t1 - t0 }, (_, step) => t0 + step), trades }, i + span, t1)
  }
  return null
}

/** A sentence that is nothing but prices: "7512 7516.25 7519". */
function barePrices(toks: readonly Tok[], facts: readonly Fact[], t0: number, t1: number): Array<{ tok: number; entry: Hundredths }> | null {
  const out: Array<{ tok: number; entry: Hundredths }> = []
  for (let i = t0; i < t1; i++) {
    const fact = facts.find((one) => one.tok === i && one.kind === 'price')
    if (fact?.kind === 'price') out.push({ tok: i, entry: fact.value })
    else if (!(/^[,&.]$/.test(toks[i]!.raw) || SEPARATES.has(wordAt(toks, i, t1)))) return null
  }
  return out.length >= 2 ? out : null
}

/** "One trade, and it cost me 3 and a quarter": one, by itself, and how it went. */
function oneIn(toks: readonly Tok[], t0: number, t1: number): ListTrade | null {
  const line = toks.slice(t0, t1).map((tok) => (tok.kind === 'word' ? tok.w : tok.kind === 'num' ? (/^[+\-−]$/.test(tok.mark) ? tok.mark.replace('−', '-') : '') + (tok.value === 1 && !tok.mark ? 'one' : '#') : tok.raw)).join(' ')
  const said = /(?:^| )(?:took|had|made|got|did|only) (?:just |only |literally )?(?:one|a single) (?:trade|scalp|(?:long|short)(?! (?:setup|idea)))(?: (?:today|all day|total|this morning|the whole day|all morning))?(?: ,| and| but|,)?(?: (?:it|i|got|was|and|then|just|a|for))* (won|lost|made|stopped|winner|loser|win|loss|\+#|-#)(?: |$)/.exec(line)
  if (!said || /(?:^| )(?:if|would|wouldve|yesterday|week|he|she|they|max)(?: |$)/.test(line)) return null
  const at = toks.slice(t0, t1).findIndex((tok) => tok.w === 'one' || tok.w === 'single' || (tok.kind === 'num' && tok.value === 1 && !tok.mark)) + t0
  const direction = toks.slice(at, Math.min(t1, at + 4)).map((tok) => SIDES[tok.w]).find((side) => side !== undefined) ?? null
  return { toks: [at], direction, min: null, outcome: /^(?:won|made|winner|win|\+#)$/.test(said[1]!) ? 'win' : 'loss', r: null }
}

/** What a sentence counts up: how many trades, and what it says of them. */
function tallyIn(toks: readonly Tok[], facts: readonly Fact[], t0: number, t1: number, after: number): (Tally & { session: boolean; of: boolean }) | null {
  let count: number | null = null
  let of = false
  let detail = false
  let at = -1
  let direction: Direction | null = null
  let counts = 0
  let winners: number | null = null
  let losers: number | null = null
  for (let i = t0; i < t1; i++) {
    const many = countAt(toks, i)
    if (many === null) {
      // "5w": the letter is glued to the number.
      const tok = toks[i]!
      if (tok.kind === 'num' && tok.suffix === 'w' && tok.whole && !tok.mark) winners = tok.value
      continue
    }
    const before = wordAt(toks, i - 1, t1)
    const next = wordAt(toks, i + 1, t1)
    // "9 in 9 out".
    if (many >= 2 && next === 'in' && countAt(toks, i + 2) === many && wordAt(toks, i + 3, t1) === 'out') {
      count = many
      at = i
      detail = true
      counts++
      i += 3
      continue
    }
    // "0 for 3", "2 for 2".
    const rest = countAt(toks, i + 2)
    if (toks[i]!.kind === 'num' && next === 'for' && rest !== null && toks[i + 2]!.kind === 'num' && rest >= 2 && many <= rest) {
      count = rest
      winners = many
      losers = null
      at = i
      of = true
      detail = true
      counts++
      i += 2
      continue
    }
    let j = i + 1
    while (BETWEEN.has(wordAt(toks, j, t1))) j++
    const noun = wordAt(toks, j, t1)
    if (many >= 2 && COUNTED.has(noun) && /s$/.test(noun) && !NOT_BEFORE.has(before) && !(NOT_AFTER.has(wordAt(toks, j + 1, t1)) && !(wordAt(toks, j + 1, t1) === 'on' && !['the', 'day'].includes(wordAt(toks, j + 2, t1))) && !(wordAt(toks, j + 1, t1) === 'in' && clockAt(toks, j + 2)))) {
      const turns = noun === 'trips' || noun === 'turns'
      if (turns && toks.slice(i + 1, j).every((tok) => tok.w !== 'round')) continue
      counts++
      // "9 trades, 4 longs 5 shorts": of that many, and no one side.
      if (count === null || count < many) {
        count = many
        at = i
        direction = SIDES[noun] ?? null
      }
      if (SIDES[noun] || turns) detail = true
      i = j
      continue
    }
    if (many >= 1 && SIDES[next] && count !== null) counts++
    if (WON.has(next) && next !== 'won') winners = many
    else if (LOST.has(next) && next !== 'lost') losers = many
    else if (before === 'won') winners = many
    else if (before === 'lost' && next !== 'pts' && next !== 'points') losers = many
  }
  // "10 in 0 out"...: zero is a count of wins too ("0 for 3").
  for (let i = t0; i < t1; i++) {
    const tok = toks[i]!
    if (tok.kind !== 'num' || !tok.whole || tok.value !== 0 || tok.mark) continue
    const rest = countAt(toks, i + 2)
    if (wordAt(toks, i + 1, t1) === 'for' && rest !== null && rest >= 2) {
      count = rest
      winners = 0
      at = i
      of = true
      detail = true
      counts++
    } else if (tok.suffix === 'w' || WON.has(wordAt(toks, i + 1, t1))) winners = 0
    else if (LOST.has(wordAt(toks, i + 1, t1))) losers = 0
  }
  if (count === null) return null
  if (counts > 1) direction = null
  // "Every one stopped", "all of em hit": the lot of them, here or in the sentence after.
  const words = toks.slice(t0, after).filter((tok) => tok.kind === 'word').map((tok) => tok.w).join(' ')
  const lot = /\b(?:every (?:single )?one|all|both|each)(?: of (?:em|them|those))?(?: (?:got|were|was|just|hit))? (stopped|losers|lost|losses|red|failed|winners|won|green|worked|paid|hit)\b/.exec(words)
  if (lot && winners === null && losers === null) {
    const won = HIT.has(lot[1]!)
    winners = won ? count : 0
    losers = won ? 0 : count
  }
  if (of && winners !== null) losers = count - winners
  if (winners !== null || losers !== null) detail = true
  if ((winners ?? 0) + (losers ?? 0) > count) return null
  const window = windowIn(toks, t0, t1)
  if (window) detail = true
  const size = facts.find((fact) => fact.kind === 'size' && fact.tok >= t0 && fact.tok < t1 && fact.tok !== at)
  if (!detail) return null
  return {
    t0, t1, count, winners, losers, from: window?.from ?? null, to: window?.to ?? null, direction, contracts: size?.kind === 'size' ? size.value : null,
    session: SESSION_HEAD.has(wordAt(toks, t0, t1)) && toks[t0 + 1]?.raw === ':', of
  }
}

/** Sizes in order, for as many trades: "3 lots then 1", "3 lots, 1 lot, 1". */
function sizesIn(toks: readonly Tok[], facts: readonly Fact[], t0: number, t1: number): { values: number[]; toks: number[] } | null {
  for (let i = t0; i < t1; i++) {
    const size = countAt(toks, i)
    if (size === null || !(isContractNoun(wordAt(toks, i + 1, t1)) || ['micros', 'minis', 'lots', 'cons'].includes(wordAt(toks, i + 1, t1)))) continue
    const values = [size]
    let last = i + 1
    for (let j = i + 2; j < t1; ) {
      if (!['then', 'and'].includes(wordAt(toks, j, t1)) && toks[j]!.raw !== ',') break
      while (j < t1 && (['then', 'and'].includes(wordAt(toks, j, t1)) || toks[j]!.raw === ',')) j++
      const next = countAt(toks, j)
      if (next === null || facts.some((fact) => fact.tok === j && fact.kind !== 'size')) break
      const noun = isContractNoun(wordAt(toks, j + 1, t1))
      const end = noun ? j + 2 : j + 1
      if (!noun && end < t1 && !isPunct(toks[end]) && !['so', 'then', 'and', 'for'].includes(wordAt(toks, end, t1))) break
      values.push(next)
      last = end - 1
      j = end
    }
    if (values.length >= 2) return { values, toks: Array.from({ length: last - i + 1 }, (_, step) => i + step) }
  }
  return null
}

/** "2 mnq 3 mes", "2 on mnq, 3 on mes": a size for each market, and nothing else. */
function perMarket(toks: readonly Tok[], t0: number, t1: number): Map<string, number> | null {
  const out = new Map<string, number>()
  let size: number | null = null
  for (let i = t0; i < t1; i++) {
    const tok = toks[i]!
    if (isPunct(tok) || ['and', 'on', 'of', 'cons', 'contracts', 'lots', 'each'].includes(tok.w)) continue
    const glued = tok.kind === 'num' && tok.whole && !tok.mark && MICRO.has(tok.suffix) ? tok.suffix : null
    if (glued) out.set(glued.toUpperCase(), tok.value)
    else if (size !== null && tok.kind === 'word' && MICRO.has(tok.w)) {
      out.set(tok.w.toUpperCase(), size)
      size = null
    } else if (size === null && countAt(toks, i) !== null) size = countAt(toks, i)
    else return null
  }
  return size === null && out.size >= 2 ? out : null
}
const MICRO = set('mes|mnq|es|nq')

const CONTRACT_KEYS = ['mes', 'mnq', 'es', 'nq']
/** Of every trade, past any doubt: "both with 2 cons", "2 lots per trade", "all of them". "2 cons each" may be of each account. */
const PLAINLY_ALL = /\b(?:both(?! (?:my |the |of my )?(?:accounts?|accts?|evals?|pas?|combines?|funded|copies)\b)|all (?:of (?:them|em)|two|three|four|five|six)|(?:each|every|per) (?:trade|one|time|entry)|the whole (?:day|session|morning)|all (?:day|morning)|everything)\b/
const PAIR = /\bboth(?! (?:my |the |of my )?(?:accounts?|accts?|evals?|pas?|combines?|funded|copies)\b)/
/** The words a heading of the day is made of: "mes, 2 cons.", "trading 2 mnq today". */
const HEADING = set('trading|traded|today|day|todays|size|sizing|sized|was|is|on|with|in|contracts|contract|cons|con|cntrs|lots|lot|micros|micro|minis|mini|mes|mnq|es|nq|only|just|ran|running|the|and|full|normal|usual|my')

/** Said once for every trade: a size, a side or a market, in a sentence that tells none. `within`: a part of one that does. */
function allIn(toks: readonly Tok[], facts: readonly Fact[], t0: number, t1: number, all: ForAll, within = false): void {
  const inside = facts.filter((fact) => fact.tok >= t0 && fact.tok < t1)
  if (inside.some((fact) => fact.kind === 'price' || fact.kind === 'time' || fact.kind === 'ordinal' || fact.kind === 'later')) return
  const words = toks.slice(t0, t1).map((tok) => (tok.kind === 'word' ? tok.w : ''))
  if (words.some((word) => PLANS.has(word))) return
  const numbered = toks.slice(t0, t1).map((tok) => (tok.kind === 'word' ? tok.w : tok.kind === 'num' && tok.whole && tok.value >= 2 && tok.value <= 6 ? NUMBER_WORDS[tok.value - 2]! : '')).filter(Boolean).join(' ')
  const plainly = PLAINLY_ALL.test(numbered)
  if (within && !plainly) return
  const heading = !facts.some((fact) => fact.kind === 'price' && fact.tok < t0) && words.every((word) => word === '' || HEADING.has(word))
  let found = false
  const each = perMarket(toks, t0, t1)
  if (each) {
    for (const [key, size] of each) all.each.set(key, size)
    for (let i = t0; i < t1; i++) all.toks.add(i)
    return
  }
  // "3 micros on both", "2 cons all 3", "4 contracts on the other two", "2 lots each". Not "took all 3 cons off".
  for (let i = t0; i < t1; i++) {
    const many = countAt(toks, i)
    const noun = wordAt(toks, i + 1, t1)
    const glued = toks[i]!.kind === 'num' && toks[i]!.whole && !toks[i]!.mark && CONTRACT_KEYS.includes(toks[i]!.suffix)
    // "Size was 2 on both": no word for contracts, but for the size.
    const sized = many !== null && [1, 2, 3].some((back) => /^siz(?:e|ed|ing)$/.test(wordAt(toks, i - back, t1))) && (noun === '' || ['on', 'for', 'each', 'all', 'both', 'the', 'every', 'per', 'today'].includes(noun))
    if (!glued && !sized && (many === null || !(isContractNoun(noun) || CONTRACT_KEYS.includes(noun)))) continue
    if (/^(?:all|both|each|every)$/.test(wordAt(toks, i - 1, t1)) || ['off', 'out'].includes(wordAt(toks, i + 2, t1))) continue
    const lot = heading || plainly || words.slice(i - t0 + 1).some((word) => QUANT.has(word)) || /^(?:all|everything|both|each|every)(?: \S+){0,3}$/.test(words.slice(0, i - t0).filter(Boolean).join(' '))
    if (!lot || all.contracts !== null) continue
    all.contracts = glued ? toks[i]!.value : many
    all.pair = PAIR.test(numbered)
    found = true
  }
  // "All longs on mnq", "only shorts today", "both short".
  const sides = [...new Set(words.map((word) => SIDES[word]).filter((side): side is Direction => side !== undefined))]
  const at = words.findIndex((word) => SIDES[word] !== undefined)
  if (sides.length === 1 && at > 0) {
    const lead = words.slice(Math.max(0, at - 3), at)
    const quantified = lead.some((word) => ONLY.has(word) || word === 'both')
    // "All of them were shorts".
    const lot = /(?:^| )(?:every (?:single )?one|all of (?:them|em)|each(?: one)?|all (?:three|four|five|3|4|5))(?: of (?:them|em))?(?: \S+){0,3}$/.test(words.slice(0, at).filter(Boolean).join(' '))
    if ((quantified || lot) && !lead.some((word) => ['not', 'the'].includes(word))) {
      all.direction = all.direction === null || all.direction === sides[0] ? sides[0]! : null
      all.both = lead.includes('both')
      found = true
    }
  }
  const named = marketsNamed(toks, t0, t1).filter((one) => one.key !== null || one.family !== null)
  const every = words.some((word) => ONLY.has(word) || word === 'today' || word === 'throughout') && !words.some((word) => ['mostly', 'couple', 'some', 'few', 'except', 'watched', 'watching'].includes(word))
  if (every && new Set(named.map((one) => one.key ?? one.family)).size === 1) {
    all.market ??= named[0]!
    // "Ran mes today" is his day; the words are the day's all the same.
    found = true
  }
  if (found) for (let i = t0; i < t1; i++) all.toks.add(i)
}

/** Read what is told together. `skip`: a token whose words are not his, or of a setup he let go. */
export function togetherIn(toks: readonly Tok[], facts: readonly Fact[], skip: (i: number) => boolean): Together {
  const sentences = sentencesOf(toks).filter(([t0, t1]) => !toks.slice(t0, t1).some((_, step) => skip(t0 + step)))
  const range = (t0: number, t1: number): number[] => Array.from({ length: t1 - t0 }, (_, step) => t0 + step)
  const out: Together = { lists: [], sizes: null, tallies: [], all: { direction: null, contracts: null, market: null, both: false, pair: false, each: new Map(), toks: new Set() } }
  const priced = (t0: number, t1: number): boolean => facts.some((fact) => fact.kind === 'price' && fact.tok >= t0 && fact.tok < t1)
  const blank = (): ListTrade => ({ toks: [], direction: null, min: null, outcome: null, r: null })
  const used = new Set<number>()

  const times = sentences.flatMap(([t0, t1]) => (priced(t0, t1) ? [] : [timesIn(toks, t0, t1)])).filter((one) => one !== null)
  const sides = sentences.flatMap(([t0, t1]) => (priced(t0, t1) ? [] : [sidesIn(toks, t0, t1)])).filter((one) => one !== null)
  const levels = sentences.map(([t0, t1]) => barePrices(toks, facts, t0, t1)).filter((one) => one !== null)
  const tallies = sentences.map(([t0, t1], k) => {
    // Up to a trade told by itself in the same sentence.
    const own = facts.find((fact) => fact.tok > t0 && fact.tok < t1 && fact.kind === 'price' && !fact.level)
    let end = t1
    if (own) for (end = own.tok; end > t0 && !(isPunct(toks[end - 1]) && /^[,;]$/.test(toks[end - 1]!.raw)) && wordAt(toks, end, t1) !== 'then'; end--);
    return end > t0 ? tallyIn(toks, facts, t0, end, own ? end : sentences[k + 1] && !priced(sentences[k + 1]![0], sentences[k + 1]![1]) ? sentences[k + 1]![1] : t1) : null
  })

  // Of another day, or of more days than this one: no trades of today.
  const elsewhen = (t0: number, t1: number): boolean => {
    const words = toks.slice(t0, t1).map((tok) => tok.w)
    return words.some((word) => OTHER_DAYS.test(word)) && !words.includes('today')
  }
  sentences.forEach(([t0, t1], k) => {
    if (elsewhen(t0, t1)) {
      // "Took 3 longs yesterday, all stopped": the day's words, and no trade of it.
      if (tallies[k] && !priced(t0, t1)) for (const tok of range(t0, t1)) out.all.toks.add(tok)
      tallies[k] = null
    }
    const after = sentences[k + 1] && sentences[k + 1]![0] === t1 ? sentences[k + 1]! : null
    const prices = elsewhen(t0, t1) || out.lists.some((list) => list.toks.includes(t0)) ? null : pricesIn(toks, facts, t0, t1, after) ?? timesOver(toks, facts, t0, t1)
    if (prices) {
      tallies[k] = null
      out.lists.push({ t0: prices.toks[0]!, toks: prices.toks, trades: prices.trades, alone: false })
      for (const tok of prices.lead ?? []) out.all.toks.add(tok)
    }
    if (priced(t0, t1) || elsewhen(t0, t1)) return
    const tally = tallies[k]
    const signed = signedIn(toks, t0, t1)
    const letters = resultsAsLetters(toks, t0, t1)
    const place = resultsByPlace(toks, t0, sentences[k + 1] && sentences[k + 1]![0] === t1 && !priced(sentences[k + 1]![0], sentences[k + 1]![1]) ? sentences[k + 1]![1] : t1)
    const order = resultsInOrder(toks, t0, t1)
    const said = tally?.count ?? (() => {
      // "3 trades, the 1st and 3rd hit".
      for (let i = t0; i < t1; i++) if ((countAt(toks, i) ?? 0) >= 2 && COUNTED.has(wordAt(toks, i + 1, t1))) return countAt(toks, i)
      return null
    })()
    let trades: ListTrade[] | null = null
    let own = range(t0, t1)
    if (place && [...place.by.keys()].every((one) => one <= place.by.size) && (said === null || said === place.by.size) && place.by.size >= 2) {
      trades = Array.from({ length: place.by.size }, (_, one) => ({ ...blank(), toks: [place.by.get(one + 1)!.tok], outcome: place.by.get(one + 1)!.outcome }))
      own = range(t0, Math.max(t1, place.t1))
    } else if (order && order.length >= 2 && (said === null || said === order.length)) trades = order.map((one) => ({ ...blank(), toks: [one.tok], outcome: one.outcome }))
    else if (letters && (said === null || said === letters.length)) trades = letters.map((one, at) => ({ ...blank(), toks: letters.every((other, i) => i === at || other.tok !== one.tok) ? [one.tok] : [], outcome: one.outcome }))
    if (signed && (trades === null || trades.length === signed.length)) {
      const beside = trades !== null || said === signed.length || times.some((one) => one.length === signed.length) || sides.some((one) => one.length === signed.length) || levels.some((one) => one.length === signed.length)
      // Days, weeks or accounts told in a row are no trades.
      const others = toks.slice(t0, t1).some((tok) => tok.kind === 'word' && /^(?:days?|weeks?|months?|evals?|accounts?|accts?)$/.test(tok.w))
      if (beside && !others && (tally?.winners == null || !tally.of || signed.filter((one) => one.value > 0).length === tally.winners)) {
        trades = signed.map((one, at) => ({
          ...(trades?.[at] ?? blank()), toks: [...(trades?.[at]?.toks ?? []), ...one.toks], outcome: outcomeOf(one.value),
          r: one.unit === 'r' ? Math.round(one.value * 100) : null
        }))
      } else if (!others) {
        // Of as many trades told one by one, perhaps: read.ts knows.
        out.lists.push({ t0, toks: own, alone: true, trades: signed.map((one) => ({ ...blank(), toks: one.toks, outcome: outcomeOf(one.value), r: one.unit === 'r' ? Math.round(one.value * 100) : null })) })
        return
      }
    }
    const single = trades === null && !tally ? oneIn(toks, t0, t1) : null
    if (single) {
      out.lists.push({ t0, toks: own, trades: [single], alone: false })
      return
    }
    if (!trades || trades.length < 2) return
    const n = trades.length
    const when = times.find((one) => one.length === n && !used.has(one[0]!.tok))
    const ways = sides.find((one) => one.length === n && !used.has(one[0]!.tok))
    const where = levels.find((one) => one.length === n && !used.has(one[0]!.tok))
    if (where) {
      where.forEach((one, at) => {
        trades![at]!.toks.push(one.tok)
        trades![at]!.entry = one.entry
        used.add(one.tok)
      })
      own.push(...range(...sentences.find(([a, b]) => a <= where[0]!.tok && where[0]!.tok < b)!))
    }
    if (when) {
      when.forEach((one, at) => {
        trades![at]!.toks.push(one.tok)
        trades![at]!.min = one.at
        used.add(one.tok)
      })
      own.push(...range(...sentences.find(([a, b]) => a <= when[0]!.tok && when[0]!.tok < b)!))
    }
    if (ways) {
      ways.forEach((one, at) => {
        trades![at]!.toks.push(one.tok)
        trades![at]!.direction = one.side
        used.add(one.tok)
      })
      own.push(...range(...sentences.find(([a, b]) => a <= ways[0]!.tok && ways[0]!.tok < b)!))
    }
    // "3r winners, 1r losers": what each that won, and each that lost, made.
    for (const [a, b] of sentences.filter(([a]) => a >= t0 && a <= t1 + 40)) {
      for (let i = a; i < b; i++) {
        const tok = toks[i]!
        if (tok.kind !== 'num' || !/^(?:r|rr)$/.test(tok.suffix) || tok.mark) continue
        const noun = wordAt(toks, i + 1, b)
        const way: Outcome | null = ['winners', 'winner', 'wins'].includes(noun) ? 'win' : ['losers', 'loser', 'losses'].includes(noun) ? 'loss' : null
        if (way) for (const trade of trades) if (trade.outcome === way && trade.r === null) trade.r = Math.round(tok.value * 100) * (way === 'win' ? 1 : -1)
      }
    }
    // Each of them needs a word of its own, to be kept with.
    if (trades.some((trade) => trade.toks.length === 0)) return
    tallies[k] = null
    out.lists.push({ t0, toks: [...new Set(own)].sort((a, b) => a - b), trades, alone: false })
  })
  sentences.forEach(([t0, t1], k) => {
    const tally = tallies[k]
    const listed = out.lists.some((list) => list.toks.includes(t0))
    // "2 for 3" alone is a count of the day; under the head of a session, or with a window, it is that session's trades.
    if (tally && !listed && (!tally.of || tally.session || tally.from)) out.tallies.push({ t0: tally.t0, t1: tally.t1, count: tally.count, winners: tally.winners, losers: tally.losers, from: tally.from, to: tally.to, direction: tally.direction, contracts: tally.contracts })
    if (priced(t0, t1)) {
      // "..., both with 2 cons", "both longs, 6931 to ...": a part of it, between its commas.
      for (let a = t0; a < t1 && !listed; ) {
        let b = a
        while (b < t1 && !/^[,;]$/.test(toks[b]!.raw)) b++
        if ((a > t0 || b < t1 - 1) && (!tally || a >= tally.t1)) allIn(toks, facts, a, Math.min(b + 1, t1), out.all, true)
        a = b + 1
      }
      return
    }
    if (tally) return
    const sizes = perMarket(toks, t0, t1) ? null : sizesIn(toks, facts, t0, t1)
    if (sizes) out.sizes ??= sizes
    else if (!listed) allIn(toks, facts, t0, t1, out.all)
  })
  return out
}
