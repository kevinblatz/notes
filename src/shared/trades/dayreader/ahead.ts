/**
 * What he only means to do: "levels for tomorrow: 6953 short, 6926 long", "game plan: ...", "if we open above ...". Prices with
 * a side beside them, like a trade's, and no trade. The words stay with the day.
 *
 * Told by how it opens, before its first price or side:
 *
 *   a day to come   "tmrw: ...", "plan for tomorrow: ...", "looking for shorts at ... tomorrow": all of it, to where he turns to
 *                   today or tells what he did
 *   a heading       "key levels: ...", "watchlist:": its sentence, or the lines under it to an empty one
 *   a condition     "if we open above 6953 long to 6967. below 6941 short to 6923"
 *
 * A sentence that tells something done ("took it", "got filled", "out 6943", "+9.5") is never one of these.
 */
import * as LX from '../reader/lexicon'
import { sentencesOf } from './together'
import type { Fact, Tok } from './scan'
import { set } from './words'

const TO_COME = set('tomorrow|tomorrows|tmrw|tmr|tmw|tommorow|tomorow')
/** Beside a day to come, before the first price: he looks ahead. "Off tomorrow, short 6952 to 6943" does not. */
const LOOKS = set('level|levels|plan|plans|planning|gameplan|idea|ideas|setups|watch|watching|watchlist|looking|look|want|wanting|wanna|waiting|eyeing|eyes|stalking|hoping|focus|focusing|bias|gonna|going|if|scenario|scenarios|targets')
const HEADS = set('level|levels|plan|plans|gameplan|watchlist|homework|scenario|scenarios|ideas|idea|hypothetical|hypothetically|example')
const DONE = set(
  'took|taken|entered|got|filled|shorted|longed|bought|sold|scalped|covered|exited|closed|stopped|out|won|lost|made|paid|hit|worked|was|were|did|caught|added|trimmed|cashed|ended|finished|w|win|winner|l|loss|loser'
)
const EDGE = set('above|below|over|under')
/** "If im right this runs to 7320, long 7304": what he thinks of the trade he is in, no condition (reading/whose.ts). */
const JUDGED = set(LX.SUPPOSED.judges)
/** His levels of a day are named with these before the word: "key levels", "my homework", "premarket plan", "levels for today". */
const NAMES_HEAD = set('just|an|a|only|possible|potential|another|new|rough|quick|random|for|key|my|the|main|big|game|premarket|pre|market|trade|trading|morning|days|todays|today|for|on|the|i|had|have|marked|of|day|session|ny|am|pm|open|nq|es|mnq|mes|and|to|watch|week')

const isMark = (tok: Tok | undefined): boolean => tok?.kind === 'punct' && /^[:\-–—]$/.test(tok.raw)

/** For each token whether it is of a plan. `known`: the prices of trades he has; words that name one are about that trade. */
export function aheadIn(toks: readonly Tok[], facts: readonly Fact[], known: readonly number[]): boolean[] {
  const out = toks.map(() => false)
  if (!toks.some((tok) => tok.kind === 'word' && (TO_COME.has(tok.w) || HEADS.has(tok.w) || tok.w === 'if' || tok.w === 'next'))) return out
  /**
   * "Long 7305 if we get there", "had two ideas, long 7306 if it swept, short 7334 off the breaker": a side with its price, and then what has
   * to happen first. Not once he says that he got it.
   */
  const onlyIf = (t0: number, t1: number): void => {
    for (let a = t0; a < t1; ) {
      let b = a
      while (b < t1 && !/^[,;]$/.test(toks[b]!.raw)) b++
      const cut = Math.min(b + 1, t1)
      const at = toks.slice(a, b).findIndex((tok) => tok.kind === 'word' && ['if', 'unless'].includes(tok.w))
      const own = facts.filter((fact) => fact.tok >= a && fact.tok < a + at)
      const then = toks[a + at + 1]
      const later = toks.slice(a, toks.length).findIndex((tok, k) => tok.line !== toks[t0]!.line || (k < 60 && ((tok.w === 'got' && ['it', 'filled', 'in', 'that', 'the'].includes(toks[a + k + 1]?.w ?? '')) || (tok.w === 'took' && ['it', 'that'].includes(toks[a + k + 1]?.w ?? '')) || ['filled', 'triggered'].includes(tok.w))))
      const got = later >= 0 && toks[a + later]!.line === toks[t0]!.line
      if (at > 0 && then && !got && !JUDGED.has(then.w === 'i' || then.w === 'im' ? toks[a + at + 2]?.w ?? '' : then.w) && !['only', 'you', 'anything', 'that', 'not', 'im', 'even'].includes(then.w) && own.some((fact) => fact.kind === 'side') && own.some((fact) => fact.kind === 'price' && !known.includes(fact.value)) && !toks.slice(a, a + at).some((tok) => tok.kind === 'word' && DONE.has(tok.w))) out.fill(true, a, cut)
      a = cut
    }
  }
  /** What the sentences after it are still under: a heading's lines, a day to come, or the other half of a condition. */
  let under: 'lines' | 'day' | 'if' | null = null
  let line = -1
  for (const [t0, t1] of sentencesOf(toks)) {
    const own = toks.slice(t0, t1)
    const inside = facts.filter((fact) => fact.tok >= t0 && fact.tok < t1)
    const priced = inside.some((fact) => fact.kind === 'price')
    const first = Math.min(t1, ...inside.filter((fact) => fact.kind === 'price' || fact.kind === 'side').map((fact) => fact.tok))
    const head = toks.slice(t0, first)
    const word = (tok: Tok): string => (tok.kind === 'word' ? tok.w : '')
    const today = own.some((tok) => ['today', 'todays'].includes(word(tok)))
    const done = own.some((tok) => DONE.has(word(tok)) || (tok.kind === 'num' && /^[+\-−$]$/.test(tok.mark) && tok.value < 1000) || (tok.kind === 'num' && /^[wl]$/.test(tok.suffix)))
    const timed = inside.some((fact) => fact.kind === 'time')
    const toCome = head.some((tok, k) => TO_COME.has(word(tok)) || (tok.w === 'next' && ['week', 'session', 'day'].includes(word(head[k + 1] ?? tok))))
    const marked = head.findIndex((tok) => isMark(tok))
    // With its mark ("levels:", "ideas -"), or alone on its line: "watchlist".
    const alone = first === t1 && toks[t0]!.lineFirst && toks[t1]?.line !== toks[t0]!.line && own.length <= 5 && !/^[.!?]$/.test(own.at(-1)!.raw)
    const heading = (marked >= 0 && marked === head.length - 1) || alone
    // "Tomorrow" may come last when he says at once that he looks for it: "want shorts from 6953 tomorrow".
    const wants = head.some((tok) => LOOKS.has(word(tok))) && own.some((tok) => TO_COME.has(word(tok)))
    const named = head.some((tok) => HEADS.has(word(tok))) && head.every((tok) => tok.kind === 'punct' || HEADS.has(word(tok)) || NAMES_HEAD.has(word(tok)))
    let plan = false
    if (toCome && !today && !done && (heading || wants || head.some((tok) => LOOKS.has(word(tok))))) {
      plan = true
      under = priced || heading ? 'day' : null
    } else if (wants && !today && !done) plan = true
    else if (named && heading && !done && !timed) {
      plan = true
      // "Watchlist:" with its lines below; one that tells its own prices is done with its sentence.
      under = priced ? null : 'lines'
    } else if (word(own[0]!) === 'if' && !JUDGED.has(word(own[2] ?? own[0]!)) && !done && !today && own.some((tok) => tok.kind === 'num' && tok.value >= 1000)) {
      plan = true
      under = 'if'
    } else if (under !== null) {
      const goesOn = !done && !today && !timed && (under === 'if' ? EDGE.has(word(own[0]!)) || word(own[0]!) === 'if' : toks[t0]!.line <= line + 1) && !(first === t1 && marked >= 0)
      plan = goesOn && inside.some((fact) => fact.kind === 'price' || fact.kind === 'side')
      if (!goesOn) under = null
    }
    // "Levels 7305 7311 7322": named, and nothing but prices behind it.
    if (!plan && named && !done && !timed && inside.filter((fact) => fact.kind === 'price').length >= 2 && toks.slice(first, t1).every((tok) => tok.kind !== 'word' || ['and', 'then', 'maybe'].includes(tok.w))) plan = true
    line = toks[t1 - 1]!.line
    if (!plan) {
      onlyIf(t0, t1)
      continue
    }
    // "Tmrw: long 7300 if it sweeps, tp 7311": from there to the end of its line it is that day's, whatever trade has its price.
    if (toCome && marked >= 0 && head.slice(0, marked).some((tok) => TO_COME.has(word(tok)))) {
      let end = t1
      while (end < toks.length && toks[end]!.line === toks[t0]!.line && !DONE.has(word(toks[end]!)) && !['today', 'todays'].includes(word(toks[end]!))) end++
      out.fill(true, t0, end === toks.length || toks[end]!.line !== toks[t0]!.line ? end : t1)
      continue
    }
    // Part by part: one with the price of a trade he has is about that trade.
    for (let a = t0; a < t1; ) {
      let b = a
      while (b < t1 && !/^[,;]$/.test(toks[b]!.raw)) b++
      b = Math.min(b + 1, t1)
      if (!inside.some((fact) => fact.kind === 'price' && fact.tok >= a && fact.tok < b && known.includes(fact.value))) out.fill(true, a, b)
      a = b
    }
  }
  return out
}
