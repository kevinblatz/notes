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

function storiesOf(clauses: Clause[]): Stories {
  const story = clauses.map(() => -1)
  const back = new Map<number, number>()
  let count = 0
  let prices = 0
  let closing = false
  let direction: Direction | null = null
  let pending = false
  let times = 0
  let absorbed = -1
  for (const clause of clauses) {
    const evidence = hasEvidence(clause)
    const own = clause.prices.filter((price) => !price.level).length
    const next = clauses[clause.i + 1]
    // "9:42 | short again ...": words cut off in mid-flow by a new start are its opening.
    const leads = evidence && !clause.closed && clause.cue === null && own === 0 && !!next && next.sentence === clause.sentence && next.cue === 'strong' && next.ordinal === null
    const cue = leads ? 'strong' : clause.i === absorbed ? null : clause.cue
    if (leads) absorbed = next.i
    // A number that names an earlier trade, with no fill of its own: he comes back to it.
    if (clause.ordinal !== null && own === 0 && clause.times.length === 0 && clause.ordinal < count) {
      back.set(clause.i, clause.ordinal)
      continue
    }
    let starts = false
    if (count === 0) starts = evidence
    else if (clause.ordinal !== null) starts = clause.ordinal > count
    else if (cue === 'strong') starts = true
    // A sentence that opens with a time and names a side is a trade of its own: "9:40 revenge short ...".
    else if (clause.sentenceFirst && clause.timeLed && clause.side !== null && (prices >= 1 || times >= 1)) starts = true
    else if (cue === 'weak' || (clause.lineFirst && evidence)) starts = prices >= 2 || closing || (clause.side !== null && direction !== null && clause.side !== direction && clause.entryWord)
    else if (clause.entryWord && own > 0) starts = prices >= 2 || (prices >= 1 && closing)
    // A new sentence that opens the other way with a fill of its own: "long 2 @ ... . short 2 @ ...".
    if (!starts && count > 0 && clause.sentenceFirst && clause.side !== null && direction !== null && clause.side !== direction && clause.entryWord && own > 0 && prices >= 1) starts = true
    if (pending && evidence) starts = true
    if (starts && !evidence) {
      pending = true
      continue
    }
    if (!evidence) {
      closing = closing || (clause.closing && count > 0 && !pending)
      continue
    }
    if (starts) {
      count++
      prices = 0
      times = 0
      closing = false
      direction = null
      pending = false
    }
    story[clause.i] = count - 1
    prices += own
    times += clause.times.length
    closing = closing || clause.closing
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

export function tell(given: Clause[], known: readonly Known[], hasClock: boolean): Told {
  const m = known.length
  const quiet = beforeTheTrades(given, known, hasClock)
  const clauses = quiet.size === 0 ? given : given.map((clause) => (quiet.has(clause.i) ? { ...clause, side: null, verb: null, fillVerb: null, size: null, prices: [], times: [], entryWord: false } : clause))
  const stories = storiesOf(clauses)
  const evidence = clauses.filter((clause) => stories.story[clause.i]! >= 0)
  const anyPrice = new Set<number>()
  const anyMinute: number[] = []
  for (const trade of known) {
    for (const value of [trade.entry, trade.exit]) if (value !== null) anyPrice.add(value)
    for (const value of [trade.inMin, trade.outMin]) if (value !== null) anyMinute.push(value)
  }
  const foreignPrices = (clause: Clause): number => clause.prices.filter((price) => !price.level && !anyPrice.has(price.value)).length
  const foreignTime = (time: { min: number; fixed: boolean }): boolean => hasClock && !anyMinute.some((minute) => minuteGap(time, minute) === 0)

  // The state of each evidence clause: 2j + 1 is known trade j, 2g the gap before trade g.
  const states = 2 * m + 1
  const path = (ordinalOf: (j: number) => number | null): number[] => {
    if (evidence.length === 0) return []
    if (m === 0) return evidence.map(() => 0)
    const emit = (clause: Clause, state: number): number => {
      if (state % 2 === 0) return foreignPrices(clause) + clause.times.filter(foreignTime).length
      const trade = known[(state - 1) / 2]!
      return scoreFor(clause, trade, ordinalOf((state - 1) / 2), hasClock).total + (trade.hasWords ? 0 : 0.3)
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
      if (m === 0) {
        return inside.some((clause) => clause.prices.some((price) => !price.level) || clause.ordinal !== null || ((clause.side !== null || clause.verb !== null) && clause.took) || (clause.times.length > 0 && clause.entryWord))
      }
      if (inside.some((clause) => foreignPrices(clause) > 0)) return true
      // A time no known trade has, away from all of them, said with a trade's own words.
      const apart = (time: { min: number; fixed: boolean }): boolean => foreignTime(time) && known.every((trade) => !insideSpan(time, trade) && anyMinute.every((minute) => minuteGap(time, minute) > 3))
      return inside.some((clause) => clause.times.some(apart)) && inside.some((clause) => clause.took && (clause.side !== null || clause.verb !== null))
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

  for (const clause of clauses) if (targets[clause.i] !== null && clause.cue !== null) why[clause.i]!.add('cue')
  carry(clauses, targets, why, quiet)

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

const sameTarget = (a: Target | null, b: Target | null): boolean =>
  !!a && !!b && a.type === b.type && (a.type === 'day' || (a.type === 'trade' && b.type === 'trade' && a.j === b.j) || (a.type === 'new' && b.type === 'new' && a.n === b.n))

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
      for (let i = p + 1; i <= q && cue < 0; i++) if (clauses[i]!.cue !== null) cue = i
      if (cue >= 0) {
        boundary = cue
        // "last one | long again ...": words cut off in mid-flow by the new start go with it.
        while (boundary - 1 > p && !clauses[boundary - 1]!.closed && clauses[boundary - 1]!.sentence === clauses[boundary]!.sentence) boundary--
      }
      else {
        // The reason before the numbers, in one sentence: "saw displacement, took the long at ...".
        let start = q
        while (start - 1 > p && clauses[start - 1]!.sentence === clauses[q]!.sentence) start--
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
