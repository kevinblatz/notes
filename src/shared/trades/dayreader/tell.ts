/**
 * Step two of the day reader: which trade each clause tells.
 *
 *   stories   the write-up alone is cut into trades by its own grammar: words of a new start, a
 *             third price after an In and an Out, a number that names the next trade.
 *   align     with known trades, the clauses that hold evidence are laid along them in time order
 *             (a best path: an exact price or minute of a trade pulls a clause to it, a price that
 *             is not the trade's pushes it away, a step back to an earlier trade needs two exact
 *             facts). Clauses that fit no known trade stay between them and are new trades.
 *   carry     a clause with no evidence stays with the trade being told, unless it opens a new
 *             start: then it goes with the next trade whose evidence follows.
 */
import { everydayEnd } from '../../reading/everydayEnd'
import type { Clause } from './scan'
import type { PieceWhy } from './types'
import type { Direction, Hundredths } from '../types'

export interface Known {
  entry: Hundredths | null
  exit: Hundredths | null
  direction: Direction | null
  contracts: number | null
  /** Minutes after midnight on the day's clock; null without a clock or a time. */
  inMin: number | null
  outMin: number | null
  hasWords: boolean
  /** Told by his words alone; the file has none of it. */
  said?: boolean
}

export type Target = { type: 'trade'; j: number } | { type: 'new'; n: number } | { type: 'day' }

export interface Told {
  /** One per clause. */
  targets: Target[]
  /** The clauses that hold each new trade's facts, in order. */
  groups: number[][]
  /** What placed each clause, when anything of its own did. */
  why: Array<Set<PieceWhy>>
  /** Known trades another trade fits as well as. */
  unsure: Set<number>
}

const hasEvidence = (clause: Clause): boolean => clause.prices.length > 0 || clause.times.length > 0 || clause.ordinal !== null || clause.side !== null || clause.size !== null

function minuteGap(time: { min: number; fixed: boolean }, at: number): number {
  const mod = time.fixed ? 1440 : 720
  const diff = (((time.min - at) % mod) + mod) % mod
  return Math.min(diff, mod - diff)
}

function insideSpan(time: { min: number; fixed: boolean }, known: Known): boolean {
  if (known.inMin === null || known.outMin === null) return false
  return [time.min, ...(time.fixed ? [] : [time.min + 720])].some((min) => min % 1440 > known.inMin! && min % 1440 < known.outMin!)
}

// ---------------------------------------------------------------- stories

interface Stories {
  /** The story of each clause that holds evidence; -1 otherwise. */
  story: number[]
  count: number
  /** Clauses that name an earlier trade again ("back to the first trade"): the number said. */
  back: Map<number, number>
}

/** Told as the way out of a trade, or as more of the same one: never the opening of the next. */
const STILL = /\b(?:out|covered|closed|exited|stopped|added|add|trimmed|sold|bought|tp|sl|stop|target)\b/
/** A clause that is its side and its time before anything else: "short at 9:15", "9:15 short", "then took the short at 9:15". */
const OPENS_WITH_SIDE = /^(?:(?:and|then|so|i|went|got|took|flipped|the|a|my|at|#t|\d{1,2}:\d{2}|again|also|next|another|quick|small|nice) )*(?:long|short)\b/
/** One only spoken of, and not taken: "short at 9:15 was cleaner", "the short was there too". */
const ONLY_SEEN = /\b(?:was|were|is|looked|looks) (?:\w+ )?(?:cleaner|better|nicer|prettier|clean|perfect|beautiful|textbook|obvious|there|right|the|also)\b|\b(?:would|could|should|might)(?:ve|nt)?\b/
const AGAIN = /\b(?:again|another|one more|back in|re ?entered|re ?entry)\b/
const SPOKEN_OF = /\b(?:that|besides|except(?: for)?|apart from|other than) (?:the |that |my )?(?:first|second|third|fourth|1st|2nd|3rd|4th|last)\b/
/** Two Ins so close are one told twice ("long 6911.25 ... got in at 6911"). */
const TWICE = 50

/** How a trade ended, said in the shorthand of a log or in plain words: "stopped out", "tp", "target hit". */
const endedIn = (clause: Clause): boolean => clause.closing || (clause.prices.length === 0 && (/\b(?:target|tp) (?:was |got )?hit\b/.test(clause.words) || CAME_TO.test(clause.words) || clause.words === 'tagged' || everydayEnd(clause.words) !== null))
/** "... then tp, 9:55 long". */
const ONLY_AN_END = /^(?:(?:and|then|finally|got|was|out|it) )*(?:tp|tpd|be|breakeven|target hit|hit (?:my |the )?target|tp hit|hit tp|stopped|stopped out|worked|stop hit|tagged)$/
/** "6 points of heat then tp", "stop got tagged at be", "rest be": nothing but how the one told before came to its end. */
const CAME_TO = /^(?:(?:and|then|the|my|points?|pts?|ticks?|of|took|some|a|bit|little|no|sat|through|with) )*(?:heat|drawdown)\b.* (?:tp|tpd|be|target|stopped)$|^(?:(?:and|then|the|my) )*(?:stop|sl) (?:was |got )?(?:hit|tagged|taken|triggered)(?: out)?(?: (?:at|for) (?:be|breakeven))?$|^(?:(?:and|then|the|my) )*(?:rest|runner|other half) (?:(?:was|went|got|stopped|out|closed|at|hit|to) )*(?:be|breakeven|tp|target|stopped|out)$/

function storiesOf(clauses: Clause[], held: ReadonlySet<number>, alone: boolean): Stories {
  const story = clauses.map(() => -1)
  /** The number each story was told under, when it was. */
  const numbers: Array<number | null> = []
  const back = new Map<number, number>()
  let count = 0
  let prices: Hundredths[] = []
  let closing = false
  let direction: Direction | null = null
  let pending = false
  let times = 0
  let absorbed = -1
  /** His way in was told: a side, a verb of entering or a row. Before that, a price is no In ("not taking profit till 7325, short 7339"). */
  let entered = false
  /** The sentence and the line the trade told began in, and whether every price of it so far is a way out. */
  let since = -1
  let line = -1
  let outs = false
  /** "Sold 7331 bought 7324": the verbs of its fills so far. */
  let fills: Direction[] = []
  const ownOf = (clause: Clause): Hundredths[] => clause.prices.filter((price) => !price.level).map((price) => price.value)
  /** A row, or a side or an entry with a price of its own: one trade never takes a second In. */
  const opensAnew = (clause: Clause, side: Direction | null): boolean => {
    const own = ownOf(clause)
    if (prices.length === 0 || !(entered || prices.length >= 2) || own.length === 0 || !(clause.row || clause.opens !== null)) return false
    const at = clause.opens ?? own[0]!
    if (side !== null && direction !== null && side !== direction) return true
    return Math.abs(at - prices[0]!) > TWICE || (prices.length >= 2 && clause.row && own.length >= 2 && own[1] !== prices[prices.length - 1])
  }
  for (const clause of clauses) {
    if (held.has(clause.i)) continue
    const evidence = hasEvidence(clause)
    const own = ownOf(clause)
    const next = clauses[clause.i + 1]
    // "9:42 | short again ...": words cut off in mid-flow by a new start are its opening.
    const leads = evidence && !clause.closed && clause.cue === null && own.length === 0 && !!next && !held.has(next.i) && next.sentence === clause.sentence && next.cue === 'strong' && next.ordinal === null
    const cue = leads ? 'strong' : clause.i === absorbed ? null : clause.cue
    if (leads) absorbed = next.i
    // The trade told so far that a number names: the one told under it, else the one at that place; none for "the first one", said
    // after the second when the first was not told.
    const place = clause.ordinal === null ? 0 : !alone ? clause.ordinal : numbers.includes(clause.ordinal) ? numbers.indexOf(clause.ordinal) + 1 : clause.ordinal <= count && numbers[clause.ordinal - 1] !== null ? count + 1 : clause.ordinal
    // A number that names an earlier trade, with no fill of its own: he comes back to it.
    if (clause.ordinal !== null && own.length === 0 && clause.times.length === 0 && place < count) {
      back.set(clause.i, place)
      continue
    }
    // "For the long i only had one account on, 7001.25 to 7009": the side or the time said before the prices of the next trade.
    const ahead = clauses.slice(clause.i + 1).find((other) => other.sentence !== clause.sentence || held.has(other.i) || ownOf(other).length > 0)
    const heads = evidence && own.length === 0 && count > 0 && !STILL.test(clause.words) && (clause.side !== null ? clause.side !== direction || prices.length >= 2 : clause.times.length > 0 && prices.length >= 2) && !!ahead && ahead.sentence === clause.sentence && !held.has(ahead.i) && !STILL.test(ahead.words.split(' ', 1)[0]!) && opensAnew(ahead, ahead.side ?? clause.side)
    const ways = clause.prices.filter((price) => !price.level).map((price) => price.way)
    const sameWay = clause.side === null || direction === null || clause.side === direction
    // "Closed both at 6937, long from 6922", "let the runner go to 7330. long 7317": told from the end, one trade. Not where the way
    // in goes on to its own way out ("stopped 7299. long 7304, out 7311").
    const goesOut = clauses.slice(clause.i + 1).find((other) => !held.has(other.i) && ownOf(other).length > 0)
    const fromEnd = outs && own.length === 1 && ways[0] === 'in' && sameWay && clause.cue === null && clause.ordinal === null && (clause.sentence === since || clause.line === line) && !(goesOut && goesOut.line === clause.line && goesOut.prices.find((price) => !price.level)!.way === 'out')
    // "Out at 7308 then 7311 then 7316": more of one list of ways out.
    const more = own.length > 0 && prices.length > 0 && ways.every((way) => way === 'more') && sameWay && clause.ordinal === null
    // "Took a long at 8:47 and won. shorted at 9:31 and lost": how the one told went is said, and here is the other side, or another time.
    const nextOne = closing && own.length === 0 && prices.length !== 1 && entered && clause.side !== null && (clause.took || clause.times.length > 0) && clause.entryWord && !STILL.test(clause.words.split(' ', 1)[0]!)
      && ((direction !== null && clause.side !== direction) || (clause.times.length > 0 && times >= 1))
    // "Stopped, took it again at 9:15 and it worked": the same once more, at a time of its own.
    const onceMoreAt = closing && own.length === 0 && entered && clause.side === null && clause.took && clause.times.length > 0 && times >= 1 && AGAIN.test(clause.words)
    // "Long at 9:05. short at 9:15": the other side at a time of its own, and no word that it is the way out of the first.
    const otherAt = own.length === 0 && prices.length === 0 && entered && clause.side !== null && direction !== null && clause.side !== direction && clause.times.length > 0 && times >= 1 && clause.entryWord && OPENS_WITH_SIDE.test(clause.words) && !ONLY_SEEN.test(clause.words) && !STILL.test(clause.words.split(' ', 1)[0]!)
    let starts = false
    if (count === 0) starts = evidence
    else if (fromEnd || more) starts = false
    // "Good day besides that second one": one he speaks of, never one more.
    else if (clause.ordinal !== null && clause.side === null && clause.times.length === 0 && own.length === 0 && SPOKEN_OF.test(clause.words)) starts = false
    else if (nextOne || onceMoreAt || otherAt) starts = true
    else if (clause.ordinal !== null) starts = place > count
    else if (cue === 'strong') starts = true
    else if (heads) starts = true
    else if (opensAnew(clause, clause.side)) starts = true
    // "Sold 7331 bought 7324 sold 7328 bought 7330": out of one by the other verb, and the first verb again.
    else if (fills.length >= 2 && fills.includes(fills[0] === 'long' ? 'short' : 'long') && clause.fills[0] === fills[0] && own.length > 0) starts = true
    // A sentence that opens with a time and names a side is a trade of its own: "9:40 revenge short ...".
    else if (clause.sentenceFirst && clause.timeLed && clause.side !== null && (prices.length >= 1 || times >= 1)) starts = true
    else if (cue === 'weak' || (clause.lineFirst && evidence)) starts = prices.length >= 2 || closing || (clause.side !== null && direction !== null && clause.side !== direction && clause.entryWord) || (clause.entryWord && clause.side !== null && clause.times.length > 0 && times >= 1)
    else if (clause.entryWord && own.length > 0) starts = prices.length >= 2 || (prices.length >= 1 && closing)
    // A new sentence that opens the other way with a fill of its own: "long 2 @ ... . short 2 @ ...".
    if (!starts && count > 0 && clause.sentenceFirst && clause.side !== null && direction !== null && clause.side !== direction && clause.entryWord && own.length > 0 && prices.length >= 1) starts = true
    if (pending && evidence) starts = true
    if (starts && !evidence) {
      pending = true
      continue
    }
    if (!evidence) {
      closing = closing || (count > 0 && !pending && endedIn(clause))
      continue
    }
    if (starts) {
      count++
      prices = []
      times = 0
      closing = false
      direction = null
      pending = false
      entered = false
      since = clause.sentence
      line = clause.line
      outs = true
      fills = []
      numbers.push(null)
    }
    if (clause.ordinal !== null) numbers[count - 1] ??= clause.ordinal
    entered = entered || clause.entryWord || clause.side !== null || clause.verb !== null || clause.opens !== null || clause.row
    story[clause.i] = count - 1
    prices = [...prices, ...own]
    fills = [...fills, ...clause.fills]
    outs = outs && ways.every((way) => way === 'out' || way === 'more')
    times += clause.times.length
    closing = closing || endedIn(clause)
    direction = direction ?? clause.side ?? null
  }
  return { story, count, back }
}

// ---------------------------------------------------------------- evidence for a known trade

interface Score {
  total: number
  why: PieceWhy[]
}

function scoreFor(clause: Clause, known: Known, ordinalOf: number | null, hasClock: boolean): Score {
  let total = 0
  const why: PieceWhy[] = []
  for (const price of clause.prices) {
    const gaps = [known.entry, known.exit].filter((value): value is number => value !== null).map((value) => Math.abs(value - price.value))
    const gap = gaps.length > 0 ? Math.min(...gaps) : Infinity
    if (gap === 0) {
      total += 10
      why.push('price')
    } else if (gap <= 50) {
      total += 4
      why.push('price')
    } else if (!price.level) total -= 4
  }
  if (hasClock) {
    for (const time of clause.times) {
      const gap = Math.min(known.inMin === null ? Infinity : minuteGap(time, known.inMin), known.outMin === null ? Infinity : minuteGap(time, known.outMin))
      if (gap === 0) {
        total += 8
        why.push('time')
      } else if (gap === 1) {
        total += 4
        why.push('time')
      } else if (insideSpan(time, known)) total += 1
      else if (gap > 3) total -= 3
    }
  }
  if (clause.ordinal !== null && ordinalOf !== null) {
    if (clause.ordinal === ordinalOf) {
      total += 6
      why.push('ordinal')
    } else total -= 2
  }
  if (clause.side !== null && known.direction !== null) {
    if (clause.side === known.direction) {
      total += 2
      why.push('side')
    } else total -= 2
  }
  if (clause.size !== null && known.contracts !== null) {
    if (clause.size === known.contracts) {
      total += 1
      why.push('size')
    } else total -= 1
  }
  return { total, why }
}

// ---------------------------------------------------------------- the telling

/**
 * Before the first sentence that tells a trade (a price that is a fill, an ordinal, a time with
 * a trade's words or a known trade's minute), a sentence with none of that and no verb of trading
 * is about the day: how he slept, his bias ("long above 6900", "short below the open"). Its side
 * and size are no trade's. The indexes of such clauses.
 */
function beforeTheTrades(clauses: readonly Clause[], known: readonly Known[], hasClock: boolean): Set<number> {
  const minutes = known.flatMap((trade) => [trade.inMin, trade.outMin]).filter((value): value is number => value !== null)
  const tells = (clause: Clause): boolean =>
    clause.prices.some((price) => !price.level) ||
    clause.ordinal !== null ||
    clause.times.some((time) => clause.entryWord || clause.took || (hasClock && minutes.some((minute) => minuteGap(time, minute) <= 1)))
  const first = clauses.find(tells)
  const quiet = new Set<number>()
  if (!first) return quiet
  for (const clause of clauses) {
    if (clause.sentence >= first.sentence) break
    if (!tells(clause) && !clause.took && (clause.side !== null || clause.size !== null || clause.verb !== null || clause.times.length > 0 || clause.prices.length > 0)) quiet.add(clause.i)
  }
  return quiet
}

/** Told and pointed at no further apart than this: "the 958 one" of a trade at 9:55. */
const NEAR_POINTED = 5

/**
 * Clauses that only point back at a trade: "the short was dumb", "the 958 one was textbook". Not when its sentence goes on to tell
 * it ("the short i took late, 6931 to 6925").
 */
function pointersOf(clauses: readonly Clause[]): Set<number> {
  const tells = (clause: Clause): boolean => clause.prices.some((price) => !price.level) || clause.times.length > 0 || clause.ordinal !== null
  const goesOn = (clause: Clause): boolean => clause.cue === 'strong' || clauses.some((other) => other.sentence === clause.sentence && other.i > clause.i && tells(other))
  return new Set(clauses.filter((clause) => clause.pointsAt !== null || (clause.points !== null && !goesOn(clause)) || (clause.last && !tells(clause) && !goesOn(clause))).map((clause) => clause.i))
}

const TRADE_NOUN = /\b(?:trades?|scalps?|entry|entries|position|runners?|tp|mine|paid|profits?)\b/
/**
 * A price by itself is the market's: "es at 7331 right now", "7345 is the draw". It is a trade's where his side stands by it, or
 * what he did, how it ended, how many he had, that it was another one, or a second price it went to.
 */
const ofATrade = (clause: Clause): boolean =>
  clause.side !== null || clause.verb !== null || clause.entryWord || clause.took || clause.closing || clause.row || clause.ordinal !== null || clause.size !== null || clause.cue !== null ||
  TRADE_NOUN.test(clause.words) || clause.prices.some((price) => !price.level && price.way !== undefined)

/**
 * `pins`: clauses whose place is known before anything is told (together.ts: a tally, a list, words said for all of them): they
 * hold no evidence for a trade told by itself, and nothing before them runs on past them.
 */
export function tell(given: Clause[], known: readonly Known[], hasClock: boolean, shared: ReadonlyMap<number, Target> = new Map(), apartTimes: ReadonlySet<number> = new Set()): Told {
  const pins = new Map(shared)
  const m = known.length
  const quiet = beforeTheTrades(given.filter((clause) => !pins.has(clause.i)), known, hasClock)
  const clauses = quiet.size === 0 ? given : given.map((clause) => (quiet.has(clause.i) ? { ...clause, side: null, verb: null, fillVerb: null, size: null, prices: [], times: [], entryWord: false } : clause))
  const pointers = pointersOf(given)
  for (const i of [...pointers]) if (pins.has(i)) pointers.delete(i)
  // "Took the 9:42 long, +12", and no trade of the day near that time: it points at none, and tells one.
  for (const i of [...pointers]) {
    const { pointsAt: at, took } = given[i]!
    if (at === null || !took) continue
    const near = (time: { min: number; fixed: boolean }): boolean => minuteGap(at, time.min) <= NEAR_POINTED
    const has = known.some((trade) => !hasClock || [trade.inMin, trade.outMin].some((minute) => minute !== null && minuteGap(at, minute) <= NEAR_POINTED)) || given.some((other) => other.i !== i && !pointers.has(other.i) && other.times.some(near))
    if (!has) pointers.delete(i)
  }
  let stories = storiesOf(clauses, new Set([...pins.keys(), ...pointers]), m === 0)
  const later = m > 0 ? laterLines(clauses, stories, known, hasClock, apartTimes) : null
  const anew = later?.anew ?? new Set<number>()
  if (later && later.pins.size > 0) {
    for (const [i, target] of later.pins) pins.set(i, target)
    stories = storiesOf(clauses, new Set([...pins.keys(), ...pointers]), false)
  }
  const evidence = clauses.filter((clause) => stories.story[clause.i]! >= 0)
  const anyPrice = new Set<number>()
  const anyMinute: number[] = []
  for (const trade of known) {
    for (const value of [trade.entry, trade.exit]) if (value !== null) anyPrice.add(value)
    for (const value of [trade.inMin, trade.outMin]) if (value !== null) anyMinute.push(value)
  }
  const foreignPrices = (clause: Clause): number => clause.prices.filter((price) => !price.level && !anyPrice.has(price.value)).length
  const foreignTime = (time: { tok: number; min: number; fixed: boolean }): boolean => apartTimes.has(time.tok) || (hasClock && !anyMinute.some((minute) => minuteGap(time, minute) === 0))

  // The state of each evidence clause: 2j + 1 is known trade j, 2g the gap before trade g.
  const states = 2 * m + 1
  const path = (ordinalOf: (j: number) => number | null): number[] => {
    if (evidence.length === 0) return []
    if (m === 0) return evidence.map(() => 0)
    const emit = (clause: Clause, state: number): number => {
      if (state % 2 === 0) return foreignPrices(clause) + clause.times.filter(foreignTime).length
      const trade = known[(state - 1) / 2]!
      if (anew.has(clause.i)) return -50
      return -3 * clause.times.filter((time) => apartTimes.has(time.tok)).length + scoreFor(clause, trade, ordinalOf((state - 1) / 2), hasClock).total + (trade.hasWords ? 0 : 0.3)
    }
    /** The known trades passed over on the way from one state to a later one. */
    const tradesBetween = (from: number, to: number): number => Math.floor(to / 2) - Math.floor((from + 1) / 2)
    let best = new Array<number>(states)
    const from: number[][] = []
    for (let state = 0; state < states; state++) best[state] = emit(evidence[0]!, state) - 0.5 * tradesBetween(-1, state)
    for (let t = 1; t < evidence.length; t++) {
      const clause = evidence[t]!
      const boundary = stories.story[clause.i] !== stories.story[evidence[t - 1]!.i]
      const next = new Array<number>(states)
      const came = new Array<number>(states)
      for (let state = 0; state < states; state++) {
        let top = -Infinity
        let arg = 0
        for (let prev = 0; prev < states; prev++) {
          let step: number
          if (prev === state) step = state % 2 === 1 && boundary ? -3 : 0
          else if (state > prev) step = (boundary ? 3 : -1.5) - 0.5 * tradesBetween(prev, state)
          // "#2 i chased", after a later one: the number names it.
          else if (state % 2 === 1 && clause.ordinal !== null && clause.ordinal === ordinalOf((state - 1) / 2)) step = 0
          else if (state % 2 === 1) step = -15 + (boundary ? 3 : -1.5)
          else continue
          const value = best[prev]! + step
          // On a tie the clause stays where the telling is, else moves on by the smallest step.
          if (value > top + 1e-9 || (Math.abs(value - top) <= 1e-9 && Math.abs(prev - state) < Math.abs(arg - state))) {
            top = value
            arg = prev
          }
        }
        next[state] = top + emit(clause, state)
        came[state] = arg
      }
      best = next
      from.push(came)
    }
    let state = 0
    for (let other = 1; other < states; other++) if (best[other]! > best[state]! + 1e-9) state = other
    const out = new Array<number>(evidence.length)
    for (let t = evidence.length - 1; t >= 0; t--) {
      out[t] = state
      if (t > 0) state = from[t - 1]![state]!
    }
    return out
  }

  /** New trades among the clauses a path left between the known ones. */
  const groupsOf = (assigned: number[]): { groups: number[][]; gapOf: number[] } => {
    const groups: number[][] = []
    const gapOf: number[] = []
    let last = { story: -2, state: -2 }
    evidence.forEach((clause, t) => {
      const state = assigned[t]!
      if (state % 2 === 1) {
        last = { story: -2, state: -2 }
        return
      }
      const story = stories.story[clause.i]!
      if (story === last.story && state === last.state) groups[groups.length - 1]!.push(clause.i)
      else {
        groups.push([clause.i])
        gapOf.push(state / 2)
      }
      last = { story, state }
    })
    const keep = groups.map((group) => {
      const inside = group.map((i) => clauses[i]!)
      // "7343, 1h ob, sweep of the highs before it. ... 7320 at noon": prices, and no word of his that a trade is told by.
      if (!inside.some((clause) => anew.has(clause.i) || ofATrade(clause))) return false
      if (m === 0) {
        // "Long 7304 out 7311. long again, out for a win": told with nothing but its side, and another one all the same.
        if (onceMore(clauses, inside[0]!)) return true
        return inside.some((clause) => clause.prices.some((price) => !price.level) || clause.ordinal !== null || ((clause.side !== null || clause.verb !== null) && clause.took) || (clause.times.length > 0 && clause.entryWord))
      }
      if (inside.some((clause) => foreignPrices(clause) > 0 || anew.has(clause.i))) return true
      // A time no known trade has, away from all of them, said with a trade's own words.
      const apart = (time: { tok: number; min: number; fixed: boolean }): boolean => apartTimes.has(time.tok) || (foreignTime(time) && known.every((trade) => !insideSpan(time, trade) && anyMinute.every((minute) => minuteGap(time, minute) > 3)))
      return inside.some((clause) => clause.times.some(apart)) && inside.some((clause) => (clause.took && (clause.side !== null || clause.verb !== null)) || (clause.side !== null && clause.entryWord && inside.some((other) => other.closing)))
    })
    return { groups: groups.filter((_, index) => keep[index]), gapOf: gapOf.filter((_, index) => keep[index]) }
  }

  let assigned = path(() => null)
  let made = groupsOf(assigned)
  /** The place of known trade j in the day as told: the new trades before it count. */
  const placeOf = (j: number): number => j + 1 + made.gapOf.filter((gap) => gap <= j).length
  if (m > 0 && evidence.some((clause) => clause.ordinal !== null)) {
    assigned = path(placeOf)
    made = groupsOf(assigned)
  }

  // Anchors: the clauses whose own evidence placed them.
  const targets: Array<Target | null> = clauses.map(() => null)
  const why: Array<Set<PieceWhy>> = clauses.map(() => new Set<PieceWhy>())
  evidence.forEach((clause, t) => {
    const state = assigned[t]!
    if (state % 2 === 1) {
      const j = (state - 1) / 2
      targets[clause.i] = { type: 'trade', j }
      for (const kind of scoreFor(clause, known[j]!, m > 0 ? placeOf(j) : null, hasClock).why) why[clause.i]!.add(kind)
    }
  })
  made.groups.forEach((group, n) => {
    for (const i of group) {
      const clause = clauses[i]!
      targets[i] = { type: 'new', n }
      if (clause.prices.length > 0) why[i]!.add('price')
      if (clause.times.length > 0) why[i]!.add('time')
      if (clause.ordinal !== null) why[i]!.add('ordinal')
      if (clause.side !== null) why[i]!.add('side')
      if (clause.size !== null) why[i]!.add('size')
    }
  })
  // "back to the first trade": the trade at that place of the day as told.
  const order: Target[] = []
  for (let gap = 0; gap <= m; gap++) {
    made.gapOf.forEach((at, n) => {
      if (at === gap) order.push({ type: 'new', n })
    })
    if (gap < m) order.push({ type: 'trade', j: gap })
  }
  for (const [i, ordinal] of stories.back) {
    const named = order[ordinal - 1]
    if (!named) continue
    targets[i] = named
    why[i]!.add('ordinal')
  }

  for (const [i, target] of pins) {
    targets[i] = target
    if (target.type !== 'day') why[i]!.add(later?.pins.has(i) ? 'price' : 'ordinal')
  }
  // "The short was dumb": the only short of the day, or the one he is telling of; "the 958 one": the one within five minutes of it.
  for (const i of pointers) {
    const clause = given[i]!
    // "That last one i liked": the last one told, or the day's last when none is.
    if (clause.last && clause.pointsAt === null) {
      let at = i - 1
      while (at >= 0 && (targets[at] === null || targets[at]!.type === 'day')) at--
      targets[i] = at >= 0 ? targets[at]! : m > 0 ? { type: 'trade', j: m - 1 } : { type: 'day' }
      if (targets[i]!.type !== 'day') why[i]!.add('ordinal')
      continue
    }
    const side = clause.points
    const at = clause.pointsAt
    const candidates: Array<{ target: Target; gap: number }> = []
    known.forEach((trade, j) => {
      const gap = at === null || !hasClock ? Infinity : Math.min(...[trade.inMin, trade.outMin].map((minute) => (minute === null ? Infinity : minuteGap(at, minute))))
      if (at !== null ? gap <= NEAR_POINTED : trade.direction === side) candidates.push({ target: { type: 'trade', j }, gap })
    })
    made.groups.forEach((group, n) => {
      const own = group.map((index) => clauses[index]!)
      const direction = own.find((one) => one.side !== null)?.side ?? own.find((one) => one.verb !== null)?.verb ?? null
      const gap = at === null ? Infinity : Math.min(...own.flatMap((one) => one.times.map((time) => minuteGap(at, time.min))), Infinity)
      if (at !== null ? gap <= NEAR_POINTED : direction === side) candidates.push({ target: { type: 'new', n }, gap })
    })
    candidates.sort((a, b) => a.gap - b.gap)
    let last = i - 1
    while (last >= 0 && (targets[last] === null || pointers.has(last))) last--
    const telling = last >= 0 ? candidates.find((one) => sameTarget(one.target, targets[last]!)) : undefined
    const one = candidates.length === 1 || (candidates.length > 1 && candidates[0]!.gap < candidates[1]!.gap) ? candidates[0]! : at === null ? telling : undefined
    targets[i] = one ? one.target : { type: 'day' }
    if (one) why[i]!.add(at !== null ? 'time' : 'side')
  }

  for (const clause of clauses) if (targets[clause.i] !== null && clause.cue !== null) why[clause.i]!.add('cue')
  carry(clauses, targets, why, quiet)
  feelings(clauses, targets, why)

  // Two known trades fit the same words equally: order decided.
  const unsure = new Set<number>()
  if (m > 1) {
    for (let j = 0; j < m; j++) {
      const own = evidence.filter((_, t) => assigned[t] === 2 * j + 1)
      if (own.length === 0) continue
      const totals = known.map((trade, k) => own.reduce((sum, clause) => sum + scoreFor(clause, trade, placeOf(k), hasClock).total, 0))
      if (totals.some((total, k) => k !== j && total >= totals[j]! - 1e-9)) unsure.add(j)
    }
  }
  return { targets: targets.map((target) => target ?? { type: 'day' }), groups: made.groups, why, unsure }
}

/**
 * How he felt does not travel: it stays on a trade in the sentence that tells it, or the next one, or while he is still telling
 * it. Further on it is the day's, with what follows it up to the next trade.
 */
function feelings(clauses: readonly Clause[], targets: Array<Target | null>, why: ReadonlyArray<ReadonlySet<PieceWhy>>): void {
  const carried = (i: number): boolean => targets[i]!.type !== 'day' && [...why[i]!].every((kind) => kind === 'carry')
  for (const clause of clauses) {
    if (!clause.mood || !carried(clause.i)) continue
    const target = targets[clause.i]!
    let last = clause.i - 1
    while (last >= 0 && carried(last)) last--
    if (last < 0 || clause.sentence - clauses[last]!.sentence <= 1) continue
    let end = clause.i + 1
    while (end < clauses.length && carried(end) && sameTarget(targets[end]!, target)) end++
    // He goes on telling the same trade after it.
    if (end < clauses.length && sameTarget(targets[end]!, target)) continue
    for (let i = clause.i; i < end; i++) targets[i] = { type: 'day' }
  }
}

export const sameTarget = (a: Target | null, b: Target | null): boolean =>
  !!a && !!b && a.type === b.type && (a.type === 'day' || (a.type === 'trade' && b.type === 'trade' && a.j === b.j) || (a.type === 'new' && b.type === 'new' && a.n === b.n))

/** "Long again, out for a win", "another long, stopped": a trade of its own, told with nothing but its side and how it ended. */
export function onceMore(clauses: readonly Clause[], first: Clause): boolean {
  if (first.cue !== 'strong' || first.ordinal !== null || !/\b(?:again|another|next|reentered|re entered)\b/.test(first.words)) return false
  const own = clauses.filter((clause) => clause.i >= first.i && clause.sentence === first.sentence)
  return own.some((clause) => clause.side !== null) && own.some((clause) => clause.closing) && !own.some((clause) => clause.i > first.i && (clause.cue === 'strong' || clause.prices.length > 0))
}

/**
 * A story told on another day-box line, about the trades the day has. "Out 7311", with no side and no way in: of the one trade that
 * is still on, else the day's. "Long again, out for a win": never the finished long he told before; a trade of its own (null), or the
 * day's where the file has the day's trades and this names none of them.
 */
function laterLines(clauses: readonly Clause[], stories: Stories, known: readonly Known[], hasClock: boolean, apart: ReadonlySet<number>): { pins: Map<number, Target>; anew: Set<number> } {
  const pins = new Map<number, Target>()
  const anew = new Set<number>()
  const on = known.flatMap((trade, j) => (trade.exit === null && trade.outMin === null ? [j] : []))
  for (let n = 0; n < stories.count; n++) {
    const own = clauses.filter((clause) => stories.story[clause.i] === n)
    const prices = own.flatMap((clause) => clause.prices.filter((price) => !price.level))
    const matched = prices.some((price) => known.some((trade) => [trade.entry, trade.exit].some((value) => value !== null && Math.abs(value - price.value) <= TWICE))) || (hasClock && own.some((clause) => clause.times.some((time) => known.some((trade) => [trade.inMin, trade.outMin].some((minute) => minute !== null && minuteGap(time, minute) <= 1)))))
    if (matched || own.some((clause) => clause.ordinal !== null)) continue
    const side = own.find((clause) => clause.side !== null)?.side ?? null
    if (prices.length > 0 && prices.every((price) => price.way === 'out' || price.way === 'more') && !own.some((clause) => clause.cue === 'strong')) {
      // "Covered the short at 7312" says which of two; "out 7311" only where one is on.
      const fits = on.filter((j) => (side === null ? on.length === 1 : known[j]!.direction === null || known[j]!.direction === side))
      for (const clause of own) pins.set(clause.i, fits.length === 1 ? { type: 'trade', j: fits[0]! } : { type: 'day' })
      continue
    }
    // "Covered the short 7312", where one short is on and it was not from there.
    const ofSide = side === null || prices.length !== 1 ? [] : on.filter((j) => known[j]!.direction === side && known[j]!.entry !== null)
    if (ofSide.length === 1 && own.some((clause) => /\b(?:covered|closed|exited|flattened|out of|stopped)(?: out)?(?: of)? (?:the|my|that) (?:long|short)\b/.test(clause.words))) {
      for (const clause of own) pins.set(clause.i, { type: 'trade', j: ofSide[0]! })
      continue
    }
    // "Short at 1005 out for a loss", where the file has none near it: none of these, and the file will bring it.
    const times = own.flatMap((clause) => clause.times)
    if (side !== null && prices.length === 0 && times.length > 0 && times.every((time) => apart.has(time.tok)) && known.some((trade) => !trade.said)) {
      for (const clause of own) pins.set(clause.i, { type: 'day' })
      continue
    }
    if (side === null || prices.length > 0 || !own[0] || !onceMore(clauses, own[0])) continue
    const same = known.filter((trade) => trade.direction === side)
    if (known.every((trade) => trade.said)) for (const clause of own) anew.add(clause.i)
    else if (same.length === 1) for (const clause of own) pins.set(clause.i, { type: 'day' })
  }
  return { pins, anew }
}

/** "Took the short at 9:05, then stopped": what came of the trade it stands behind, where the next one is told on a line or in a sentence of its own. */
/** "+8 on the first, -4 | on the second": the figure right ahead of it is of that one. */
const OF_WHICH = /^(?:(?:and|but) )*(?:on|off|with|from|for) (?:the|my) (?:first|second|third|last|other|1st|2nd|3rd|long|short)(?: (?:one|trade))?\b/
const endsIt = (clause: Clause, of: Clause, next: Clause): boolean =>
  clause.cue === 'weak' && clause.line === of.line && (next.line !== clause.line || next.sentence !== clause.sentence || ONLY_AN_END.test(clause.words)) && endedIn(clause)

/** The clauses without evidence of their own: with the trade being told, with the next one after a new start, or with the day. */
function carry(clauses: Clause[], targets: Array<Target | null>, why: Array<Set<PieceWhy>>, quiet: ReadonlySet<number>): void {
  const anchors = clauses.filter((clause) => targets[clause.i] !== null).map((clause) => clause.i)
  const day: Target = { type: 'day' }
  if (anchors.length === 0) {
    clauses.forEach((clause) => (targets[clause.i] = day))
    return
  }
  const put = (i: number, target: Target, kind: PieceWhy | null): void => {
    targets[i] = target
    if (kind && target.type !== 'day') why[i]!.add(kind)
  }
  // Before the first trade: the day, but for the lead-up to the trade itself.
  const first = anchors[0]!
  let lead = first
  while (lead > 0) {
    const before = clauses[lead - 1]!
    const sameSentence = before.sentence === clauses[first]!.sentence
    if (before.dayCue || quiet.has(before.i) || !(sameSentence || before.cue !== null || (before.market && before.sentence >= clauses[first]!.sentence - 2))) break
    lead--
    if (before.cue !== null) break
  }
  for (let i = 0; i < first; i++) put(i, i >= lead ? targets[first]! : day, i >= lead ? 'cue' : null)
  // Between two anchors.
  for (let a = 0; a + 1 < anchors.length; a++) {
    const p = anchors[a]!
    const q = anchors[a + 1]!
    if (q === p + 1) continue
    const from = targets[p]!
    const to = targets[q]!
    let boundary = q
    if (!sameTarget(from, to)) {
      let cue = -1
      for (let i = p + 1; i <= q && cue < 0; i++) if (clauses[i]!.cue !== null && !(i < q && endsIt(clauses[i]!, clauses[p]!, clauses[q]!))) cue = i
      if (cue >= 0) {
        boundary = cue
        // "last one | long again ...": words cut off in mid-flow by the new start go with it.
        while (boundary - 1 > p && !clauses[boundary - 1]!.closed && clauses[boundary - 1]!.sentence === clauses[boundary]!.sentence && ((boundary === cue && OF_WHICH.test(clauses[boundary]!.words)) || !(from.type !== 'day' && endedIn(clauses[boundary - 1]!)))) boundary--
      }
      else {
        // The reason before the numbers, in one sentence: "saw displacement, took the long at ...".
        let start = q
        while (start - 1 > p && clauses[start - 1]!.sentence === clauses[q]!.sentence) start--
        // ("Long at 9:39, target hit, short at 10:02 ...": how the one before it ended is no reason for the next.)
        // ("Long at 9:39, moved to be, stop hit, 9:53 long ...": and what led up to that end.)
        // ("10:04 long. perfect entry. +20, took the 10:12 long ...": so is what it made, where nothing said so before.)
        const open = (i: number): boolean => i === p || !endedIn(clauses[i]!)
        if (from.type !== 'day' && clauses[start]!.line === clauses[p]!.line && (start === p + 1 || (!endedIn(clauses[p]!) && clauses.slice(p, start).every((clause) => open(clause.i))))) for (let i = start; i < q; i++) if (endedIn(clauses[i]!)) start = i + 1
        boundary = start
      }
    }
    let toDay = false
    for (let i = p + 1; i < q; i++) {
      const clause = clauses[i]!
      // "overall ..." in the middle: that sentence is the day's.
      if (clause.dayCue && clause.sentenceFirst) toDay = true
      else if (clause.sentenceFirst) toDay = false
      if (toDay) put(i, day, null)
      else if (i < boundary) put(i, from, 'carry')
      else put(i, to, clause.cue !== null ? 'cue' : 'carry')
    }
  }
  // After the last trade: its own words, until he turns to the day.
  const last = anchors[anchors.length - 1]!
  let toDay = false
  for (let i = last + 1; i < clauses.length; i++) {
    if (clauses[i]!.dayCue) toDay = true
    put(i, toDay ? day : targets[last]!, toDay ? null : 'carry')
  }
}
