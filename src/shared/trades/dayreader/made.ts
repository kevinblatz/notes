/**
 * A trade read from the words alone (DAY.md 4.2). His verbs follow the money, not the grammar:
 * the first price of a piece is the In and the last the Out, the direction is the word said
 * (short, long), else the first verb. What the words do not say stays null.
 */
import { stillOn, withoutNoResult } from '../../reading/noResult'
import type { Direction, Hundredths, Outcome } from '../types'
import type { Clause, Fact, Tok } from './scan'
import { entryCued, exitCued, partOff, verbAt } from './ways'
import { set } from './words'

export interface RawTrade {
  direction: Direction | null
  contracts: number | null
  entry: Hundredths | null
  exit: Hundredths | null
  /** Minutes after midnight as he wrote them (his own clock). */
  entryMin: number | null
  exitMin: number | null
  outcome: Outcome | null
  /** In hundredths of R, when a list says it of each. */
  r: number | null
  /** Several trades told as one; times as he wrote them. */
  group: { count: number; winners: number | null; losers: number | null; from: number | null; to: number | null } | null
}
export const NO_TRADE: RawTrade = { direction: null, contracts: null, entry: null, exit: null, entryMin: null, exitMin: null, outcome: null, r: null, group: null }

const SKIP = set('at|was|is|of|the|my|a|around|about|like|right|just|price|for|on|me')
const LOSS = /\b(?:for (?:a |the )?(?:small |tiny |quick |full )?loss|lost(?! (?:my|it))|loser|took (?:the|an|a) l)\b/
const WIN = /\b(?:for (?:a |the )?(?:small |tiny |quick |nice )?(?:win|profit|gain)|winner|won)\b/
const FLAT = /\b(?:break ?even|scratch(?:ed)?|for nothing|for be)\b/

/** A time without am or pm: 7 to 12 are the morning, 1 to 6 the afternoon. */
export const asWritten = (time: { min: number; fixed: boolean }): number => (!time.fixed && time.min < 7 * 60 ? time.min + 720 : time.min)

/** "Out both cons at 6931", "closed all 3 at 6931": what he got out of may stand between. */
const HELD = set('both|all|half|rest|them|em|it|everything|runner|cons|con|contracts|contract|lots|lot|micros|minis|mes|mnq|es|nq')
const ENDED = set('out|exit|exited|closed|stopped|covered|cashed|flattened|flat|hit')
/** "Hit it 9:44", "stopped at 9:31", "out 10:02": when it ended, whatever price stands nearest. */
function endedAt(toks: Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence || tok.kind === 'punct') return false
    if (tok.kind === 'word' && (SKIP.has(tok.w) || HELD.has(tok.w))) continue
    return tok.kind === 'word' && ENDED.has(tok.w)
  }
  return false
}

/** "9:11 out, +6 points", "8:52 stopped out": the time a line or a sentence begins with, and then that it ended. */
function endsAt(toks: Tok[], i: number): boolean {
  if (!toks[i]!.lineFirst && !toks[i]!.sentenceFirst) return false
  const next = toks.slice(i + 1).filter((tok) => tok.kind !== 'punct').slice(0, 3)
  const at = next[0]?.kind === 'word' && ['am', 'pm', 'i', 'got', 'and', 'then', 'just'].includes(next[0].w) ? 1 : 0
  return next[at]?.kind === 'word' && next[at].line === toks[i]!.line && ENDED.has(next[at].w) && next[at + 1]?.w !== 'of'
}

const ENTERS = set('took|got|entered|reentered|shorted|longed|shorting|longing|filled|chased')
const OF_THE_FILL = set('it|that|one|on|the|a|my|retest|second|tap|try|in|at|around|like|about|long|short|mes|mnq|es|nq|again|finally|only|just')
/** "Got it on the retest at 9:02", "took the short at 9:15": when he got in. */
function enteredAt(toks: Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 8; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence || tok.kind !== 'word') return false
    if (ENTERS.has(tok.w)) return !['out', 'stopped'].includes(toks[j + 1]!.w)
    if (!OF_THE_FILL.has(tok.w)) return false
  }
  return false
}

/** "6951 to 6944 at 9:12 i got out": he goes straight on to getting out. */
const endsNext = (toks: Tok[], i: number): boolean => {
  const after = toks.slice(i + 1, i + 5).filter((tok) => tok.sentence === toks[i]!.sentence)
  const verb = after.findIndex((tok) => !(tok.kind === 'word' && ['i', 'then', 'and', 'just', 'got', 'am', 'pm', 'when'].includes(tok.w)))
  return verb >= 0 && (ENDED.has(after[verb]!.w) || ['sold', 'bought', 'took'].includes(after[verb]!.w))
}

/** "Rest 6939", "runner at 6941": what was still on, and where that went. */
const leftOver = (toks: Tok[], i: number): boolean => [1, 2, 3].some((back) => toks[i - back]?.sentence === toks[i]!.sentence && ['runner', 'runners', 'rest', 'half', 'last', 'final'].includes(toks[i - back]!.w))
/** "Gave back 2 pts from 6941": how far it had gone. */
const gaveBack = (toks: Tok[], i: number): boolean => toks[i - 1]?.w === 'from' && toks.slice(Math.max(0, i - 7), i).some((tok) => tok.sentence === toks[i]!.sentence && tok.w === 'back')

const SIDED = set('long|short|longs|shorts')
/** "6951 to 6944", "6951 > 6944", "6951 6944": told in one go. */
const isPair = (toks: Tok[], from: number, to: number): boolean => from < to && to - from <= 3 && toks.slice(from + 1, to).every((tok) => tok.kind === 'punct' ? /^[-–—>=]$/.test(tok.raw) : tok.kind === 'word' && tok.w === 'to')
/** "Half came off at 7320", "first one off 7319", "trimmed at 7316". */
const cameOff = (toks: Tok[], i: number): boolean => [1, 2, 3].some((back) => toks[i - back]?.sentence === toks[i]!.sentence && ['off', 'trimmed', 'closed', 'sold', 'partial', 'partials', 'took'].includes(toks[i - back]!.w))

/**
 * `clauses` are the trade's own, in text order; `before` is the time (as written) of the trade
 * told just before, for "2 minutes later".
 */
export function wordTrade(clauses: readonly Clause[], toks: Tok[], before: number | null): RawTrade {
  const all = clauses.flatMap((clause) => clause.prices).filter((price) => !price.level)
  // "... out 6939. it touched 6950 after": once he is out, a price in a later sentence that is no way out is the market's.
  const done = all.findLastIndex((price, k) => k > 0 && exitCued(toks, price.tok))
  const prices = done < 0 ? all : all.filter((price, k) => k <= done || toks[price.tok]!.sentence === toks[all[done]!.tok]!.sentence || (entryCued(toks, price.tok) && !gaveBack(toks, price.tok)) || leftOver(toks, price.tok))
  // "... out 6944, the gap held at 9:31": when the market did something, after his prices, is no time of his.
  const priced = clauses.findIndex((clause) => clause.prices.some((price) => !price.level))
  const times = clauses.flatMap((clause, k) => (priced >= 0 && k > priced && clause.market && !clause.entryWord && !clause.took && !clause.closing && clause.prices.every((price) => price.level) ? [] : clause.times))
  const trade: RawTrade = { ...NO_TRADE }
  trade.direction = clauses.find((clause) => clause.side !== null)?.side ?? clauses.find((clause) => clause.fillVerb !== null)?.fillVerb ?? clauses.find((clause) => clause.verb !== null)?.verb ?? null
  trade.contracts = clauses.find((clause) => clause.size !== null)?.size ?? null
  const first = prices[0]
  // Out once told, a price after it with nothing said of it is no later way out: "out 7312, 7304 on the way".
  const last = prices.length >= 2 ? prices[prices.length - 1]! : null
  let inPrice: Extract<Fact, { kind: 'price' }> | null = first ?? null
  let outPrice = last
  // One price, said as the way out: "took a short, stopped out at 6810".
  if (first && !last && exitCued(toks, first.tok)) {
    inPrice = null
    outPrice = first
  }
  // Told from the end: "stopped at 6790.25 after shorting 6787", "half off at 7308, rest at 7311, in at 7304 long".
  if (first && last && first.way === 'out') {
    const into = prices.find((price) => price.way === 'in')
    const outs = prices.filter((price) => price !== into && price.way !== undefined && price.way !== 'in')
    if (into) {
      inPrice = into
      outPrice = outs[outs.length - 1]!
    } else if (outs.length === prices.length) inPrice = null
  }
  // "Runner is still on, the rest came off 7319": what came off is no way out of what he still holds.
  // ("8:50 still in it", and on a later line "9:02 out 7311": he was then, and is not now.)
  const held = clauses.findLast((clause) => stillOn(clause.words))
  const since = held ? prices.some((price) => price.way === 'out' && toks[price.tok]!.line > toks[held.t0]!.line && !partOff(toks, price.tok) && !cameOff(toks, price.tok)) : false
  const open = !since && stillOn(clauses.map((clause) => clause.words).join(' . '))
  if (open) {
    inPrice = prices.find((price) => entryCued(toks, price.tok) || SIDED.has(toks[price.tok - 1]?.w ?? '')) ?? (inPrice && !cameOff(toks, inPrice.tok) ? inPrice : null)
    outPrice = null
  }
  // "Long 7308, half off at 7312", and nothing of the rest: a part came off there, and where it ended is not said.
  if (inPrice && outPrice && partOff(toks, outPrice.tok) && !prices.some((price) => price !== outPrice && price !== inPrice && price.way === 'out')) outPrice = null
  trade.entry = inPrice?.value ?? null
  trade.exit = outPrice?.value ?? null
  // "Got 7311.5 on the retest, sold it 7319": the one verb is of the way out, so he was in the other way.
  if (inPrice && outPrice && !clauses.some((clause) => clause.side !== null) && verbAt(toks, inPrice.tok) === null) {
    const by = verbAt(toks, outPrice.tok)
    if (by !== null) trade.direction = by === 'short' ? 'long' : 'short'
  }
  // A time belongs to the fill it stands nearest to; a fill takes the nearest of its times.
  if (prices.length > 0) {
    const nearest = new Map<number, { gap: number; min: number }>()
    const end = trade.entry !== null && !outPrice && !open ? times.find((time) => endedAt(toks, time.tok) || (times.length > 1 && endsAt(toks, time.tok))) : undefined
    const start = inPrice ? times.find((time) => time !== end && enteredAt(toks, time.tok)) : undefined
    // "9:02 long 7304", and on the next line "9:08 out 7311": the time a line begins with is of the price in that line. One with none of
    // his prices in it ("8:50 still in it") tells when he wrote that, and goes to a fill only where no other time does.
    const opens = (time: (typeof times)[number]): boolean => toks[time.tok]!.lineFirst
    const inLine = (time: (typeof times)[number]): (typeof prices)[number] | undefined => prices.find((price) => price.tok > time.tok && toks[price.tok]!.line === toks[time.tok]!.line)
    for (const time of [...times.filter((time) => !opens(time) || inLine(time)), ...times.filter((time) => opens(time) && !inLine(time))]) {
      if (time === end || time === start) continue
      let at = prices[0]!
      for (const price of prices) if (Math.abs(price.tok - time.tok) < Math.abs(at.tok - time.tok)) at = price
      // "Short 7324 no sorry 7342 at 903, out 7335": of the price it stands behind, which is the one he put right.
      const said = ['at', '@', 'around'].includes(toks[time.tok - 1]?.raw.toLowerCase() ?? '') ? time.tok - 2 : time.tok - 1
      const right = toks[said]?.kind === 'num' && toks[said]!.value >= 1000 && !prices.some((price) => price.tok === said) ? prices.findLast((price) => price.tok < said) : undefined
      // "Long 7304, 9:20 out 7311": when he got out.
      const outs = toks[time.tok - 1]?.kind === 'punct' && ENDED.has(toks[time.tok + 1]?.w ?? '') ? prices.find((price) => price.tok > time.tok && price.way === 'out') : undefined
      const own = opens(time) ? inLine(time) : undefined
      at = own ?? right ?? outs ?? at
      const gap = Math.abs(at.tok - time.tok)
      const had = nearest.get(at.tok)
      if (had && opens(time) && !own) continue
      if (!had || gap < had.gap) nearest.set(at.tok, { gap, min: asWritten(time) })
    }
    if (inPrice) trade.entryMin = nearest.get(inPrice.tok)?.min ?? null
    if (outPrice) trade.exitMin = nearest.get(outPrice.tok)?.min ?? null
    if (start) trade.entryMin = asWritten(start)
    if (end) trade.exitMin = asWritten(end)
    // "Short 6951 to 6944, 9:12": the one time said, after both prices told as a pair, is when he took it.
    const only = times.length === 1 ? times[0]! : null
    if (only && inPrice && outPrice && only.tok > outPrice.tok && isPair(toks, inPrice.tok, outPrice.tok) && !endedAt(toks, only.tok) && !endsNext(toks, only.tok)) {
      trade.entryMin = asWritten(only)
      trade.exitMin = null
    }
  } else if (times.length === 1 && !open && endedAt(toks, times[0]!.tok)) trade.exitMin = asWritten(times[0]!)
  else {
    trade.entryMin = times[0] ? asWritten(times[0]) : null
    trade.exitMin = !open && times[1] && asWritten(times[1]) >= asWritten(times[0]!) ? asWritten(times[1]) : null
  }
  // "2 minutes later", "on the same minute": from the trade told before.
  const later = clauses.find((clause) => clause.later !== null)?.later ?? null
  if (trade.entryMin === null && later !== null && before !== null) trade.entryMin = (before + later) % 1440
  if (open) return trade
  const words = clauses.map((clause) => withoutNoResult(clause.words)).join(' . ')
  const said: Outcome[] = []
  if (LOSS.test(words)) said.push('loss')
  if (WIN.test(words)) said.push('win')
  if (FLAT.test(words)) said.push('breakeven')
  if (said.length === 1) {
    trade.outcome = said[0]!
    // "7544.25 to 7550 for the win, 7553.5 to 7556 for the loss": a pair and how it went say which way he was.
    if (trade.direction === null && trade.entry !== null && trade.exit !== null && trade.entry !== trade.exit && trade.outcome !== 'breakeven' && !clauses.some((clause) => clause.verb !== null)) trade.direction = trade.exit > trade.entry === (trade.outcome === 'win') ? 'long' : 'short'
    // Said one way and told another in numbers: the numbers tell.
    if (trade.direction !== null && trade.entry !== null && trade.exit !== null) {
      const points = (trade.exit - trade.entry) * (trade.direction === 'long' ? 1 : -1)
      const told: Outcome = points > 0 ? 'win' : points < 0 ? 'loss' : 'breakeven'
      if (told !== trade.outcome && trade.outcome !== 'breakeven') trade.outcome = null
    }
  }
  return trade
}
