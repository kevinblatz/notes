/**
 * A trade read from the words alone (DAY.md 4.2). His verbs follow the money, not the grammar:
 * the first price of a piece is the In and the last the Out, the direction is the word said
 * (short, long), else the first verb. What the words do not say stays null.
 */
import type { Direction, Hundredths, Outcome } from '../types'
import type { Clause, Fact, Tok } from './scan'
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
}

const EXIT_ONLY = set('out|exit|exited|closed|stopped|covered|tp|target|sl|stop|cashed|flattened|scratched')
const SKIP = set('at|was|is|of|the|my|a|around|about|like|right|just|price|for|on|me')
const LOSS = /\b(?:for (?:a |the )?(?:small |tiny |quick |full )?loss|lost(?! (?:focus|confidence|sleep|patience|track|my|the plot|it))|loser|took (?:the|an|a) l)\b/
const WIN = /\b(?:for (?:a |the )?(?:small |tiny |quick |nice )?(?:win|profit|gain)|winner|won)\b/
const FLAT = /\b(?:break ?even|scratch(?:ed)?|for nothing|for be)\b/

/** A time without am or pm: 7 to 12 are the morning, 1 to 6 the afternoon. */
const asWritten = (time: { min: number; fixed: boolean }): number => (!time.fixed && time.min < 7 * 60 ? time.min + 720 : time.min)

function exitCued(toks: Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return false
    if (tok.kind === 'punct' || (tok.kind === 'word' && SKIP.has(tok.w))) continue
    return tok.kind === 'word' && EXIT_ONLY.has(tok.w)
  }
  return false
}

const ENTRY_ONLY = set('shorting|shorted|longing|longed|entered|entering|entry|from|in')

function entryCued(toks: Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return false
    if (tok.kind === 'punct' || (tok.kind === 'word' && SKIP.has(tok.w))) continue
    return tok.kind === 'word' && ENTRY_ONLY.has(tok.w)
  }
  return false
}

/**
 * `clauses` are the trade's own, in text order; `before` is the time (as written) of the trade
 * told just before, for "2 minutes later".
 */
export function wordTrade(clauses: readonly Clause[], toks: Tok[], before: number | null): RawTrade {
  const prices = clauses.flatMap((clause) => clause.prices).filter((price) => !price.level)
  const times = clauses.flatMap((clause) => clause.times)
  const trade: RawTrade = { direction: null, contracts: null, entry: null, exit: null, entryMin: null, exitMin: null, outcome: null }
  trade.direction = clauses.find((clause) => clause.side !== null)?.side ?? clauses.find((clause) => clause.fillVerb !== null)?.fillVerb ?? clauses.find((clause) => clause.verb !== null)?.verb ?? null
  trade.contracts = clauses.find((clause) => clause.size !== null)?.size ?? null
  const first = prices[0]
  const last = prices.length >= 2 ? prices[prices.length - 1]! : null
  let inPrice: Extract<Fact, { kind: 'price' }> | null = first ?? null
  let outPrice = last
  // One price, said as the way out: "took a short, stopped out at 6810".
  if (first && !last && exitCued(toks, first.tok)) {
    inPrice = null
    outPrice = first
  }
  // Told from the end: "stopped at 6790.25 after shorting 6787".
  if (first && last && prices.length === 2 && exitCued(toks, first.tok) && entryCued(toks, last.tok)) {
    inPrice = last
    outPrice = first
  }
  trade.entry = inPrice?.value ?? null
  trade.exit = outPrice?.value ?? null
  // A time belongs to the fill it stands nearest to; a fill takes the nearest of its times.
  if (prices.length > 0) {
    const nearest = new Map<number, { gap: number; min: number }>()
    for (const time of times) {
      let at = prices[0]!
      for (const price of prices) if (Math.abs(price.tok - time.tok) < Math.abs(at.tok - time.tok)) at = price
      const gap = Math.abs(at.tok - time.tok)
      const had = nearest.get(at.tok)
      if (!had || gap < had.gap) nearest.set(at.tok, { gap, min: asWritten(time) })
    }
    if (inPrice) trade.entryMin = nearest.get(inPrice.tok)?.min ?? null
    if (outPrice) trade.exitMin = nearest.get(outPrice.tok)?.min ?? null
  } else {
    trade.entryMin = times[0] ? asWritten(times[0]) : null
    trade.exitMin = times[1] && asWritten(times[1]) >= asWritten(times[0]!) ? asWritten(times[1]) : null
  }
  // "2 minutes later", "on the same minute": from the trade told before.
  const later = clauses.find((clause) => clause.later !== null)?.later ?? null
  if (trade.entryMin === null && later !== null && before !== null) trade.entryMin = (before + later) % 1440
  const words = clauses.map((clause) => clause.words).join(' . ')
  const said: Outcome[] = []
  if (LOSS.test(words)) said.push('loss')
  if (WIN.test(words)) said.push('win')
  if (FLAT.test(words)) said.push('breakeven')
  if (said.length === 1) {
    trade.outcome = said[0]!
    // Said one way and told another in numbers: the numbers tell.
    if (trade.direction !== null && trade.entry !== null && trade.exit !== null) {
      const points = (trade.exit - trade.entry) * (trade.direction === 'long' ? 1 : -1)
      const told: Outcome = points > 0 ? 'win' : points < 0 ? 'loss' : 'breakeven'
      if (told !== trade.outcome && trade.outcome !== 'breakeven') trade.outcome = null
    }
  }
  return trade
}
