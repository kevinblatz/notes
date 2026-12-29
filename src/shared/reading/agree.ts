/**
 * Two readings of the setups he let go, made one. reading/pass.ts goes by the sentence that says it, and knows the shorthand of a log and
 * the ways he takes a word back; reading/account.ts goes by the day as it is told, and knows whose words they are and which clause goes
 * on about which one.
 */
import { INSTRUMENT_KEYS } from '../risk'
import type { Tok } from '../trades/dayreader/scan'
import { isLogged, OUT_WORDS, OUTRIGHT, type Account, type Told } from './account'
import type { Pass, PassReading, Span } from './pass'
import { PLAIN } from './story'

export function withAccount(read: PassReading, account: Account, toks: readonly Tok[]): PassReading {
  const { beats, told } = account
  const mine = told.filter((one) => !one.took)
  const spanOf = (i: number): Span => ({ from: toks[beats[i]!.t0]!.from, to: toks[beats[i]!.t1 - 1]!.to })
  const covers = (pass: Pass, span: Span): boolean => pass.spans.some((own) => own.from < span.to && span.from < own.to)
  const free = [...read.passes]
  const pairs = new Map<Told, Pass>()
  const pair = (fits: (one: Told, pass: Pass) => boolean): void => {
    for (const one of mine) if (!pairs.has(one)) {
      const at = free.findIndex((pass) => fits(one, pass))
      if (at >= 0) pairs.set(one, free.splice(at, 1)[0]!)
    }
  }
  const sides = (one: Told, pass: Pass): boolean => one.side === null || pass.side === null || one.side === pass.side
  pair((one, pass) => covers(pass, spanOf(one.cue)) && sides(one, pass) && (one.minute === null || pass.minute === null || one.minute === pass.minute))
  pair((one, pass) => covers(pass, spanOf(one.cue)) && sides(one, pass))
  pair((one, pass) => one.beats.some((i) => covers(pass, spanOf(i))) && sides(one, pass))
  pair((one, pass) => !one.another && one.beats.some((i) => covers(pass, spanOf(i))))
  const beatAt = (at: number): number => beats.findIndex((beat) => toks[beat.t0]!.from <= at && toks[beat.t1 - 1]!.to > at)
  // The level he had for it stands in the sentence that says he let it go: shorthand, or as good as.
  const atItsPrice = (pass: Pass): boolean => {
    const cue = beats[beatAt(pass.cue.from)]
    return pass.price !== null && cue !== undefined && beats.some((beat) => beat.sentence === cue.sentence && beat.words.some((word) => word.said?.kind === 'p' && word.said.value === pass.price))
  }
  // Where one trade is told in full, with its way out, the words beside it are of that trade as reading/pass.ts reads them.
  const day = aDay(account)
  const priced = pricedIn(account)
  const inFull = new Set(beats.filter((beat) => OUT_WORDS.test(beat.s)).map((beat) => beat.sentence))
  // "Long 7311 to 7318", "short 6933 out 6927.50": the In and the Out both, and then what is said beside it is said of that trade.
  const full = new Set([...inFull].filter((sentence) => !beats.some((beat) => beat.sentence === sentence && / would(?:ve)? /.test(beat.s)) && beats.filter((beat) => beat.sentence === sentence).flatMap((beat) => beat.words).filter((word) => word.said?.kind === 'p').length >= 2))
  /** (Not by a clause that only leads up to the trade behind it: "not filled. price came back at 10:05 and i got in at 6014, out at 6030".) */
  const inThat = (one: Told): boolean => one.beats.some((i) => full.has(beats[i]!.sentence) && (i <= one.cue || OUT_WORDS.test(beats[i]!.s) || beats[i]!.words.some((word) => word.said?.kind === 'p')))
  const managed = beats.some((beat) => MANAGED.test(beat.s))
  const adds = (one: Told): boolean => {
    if (one.when || one.another) return true
    const cue = beats[one.cue]!
    if (inThat(one)) return false
    // "Mes long 6915.5, too scared".
    if (one.scared && one.side !== null) return true
    // "Missed a long, wasnt at the desk" and, further on, "missed a long, hesitated": told twice, unless he says it is one more.
    if (one.minute === null && one.price === null && !/(?<![^ ])(?:another|again|also|too|second|third|next|other|later|one more|both|first|last)(?![^ ])/.test(beats.filter((beat) => beat.sentence === cue.sentence).map((beat) => beat.s).join('')) && [...pairs].some(([other, pass]) => other.side === one.side && covers(pass, spanOf(one.cue)))) return false
    if (day) return one.side !== null || one.minute !== null || one.after !== null || one.price !== null
    if (one.beats.some((i) => inFull.has(beats[i]!.sentence)) || (cue.asks && !/^ (?:and |but |so )?why /.test(cue.s))) return false
    // "Short 6915.5, saw it work, passed": a log's line that reading/pass.ts, which knows them, does not take for one let go.
    if (one.beats.some((i) => beats[i]!.sentence === cue.sentence && isLogged(beats[i]!))) return false
    if (one.beats.some((i) => priced.has(beats[i]!.sentence)) && !(one.plain && !managed)) return false
    return one.side !== null || one.minute !== null || one.after !== null
  }
  /** Two that are told in one breath, and stand in one stretch of the other reading. */
  const shared = (had: Pass): boolean => told.filter((one) => covers(had, spanOf(one.cue))).length > 1
  /** How far it went, read in words that are told of another one: "missed two longs. then i took one, 14 points". */
  const ofAnother = (one: Told, { afterAt: at }: Pass): boolean => {
    const says = (other: Told): boolean => at !== null && other.beats.some((i) => spanOf(i).from < at.to && at.from < spanOf(i).to)
    return !says(one) && told.some((other) => other !== one && says(other))
  }
  const passes = mine.filter((one) => pairs.has(one) || adds(one)).map((one): Pass => {
    const found = pairs.get(one)
    const had = found && ofAnother(one, found) ? { ...found, after: null, afterAt: null } : found
    const cue = spanOf(one.cue)
    // ("Froze on the 7330 short" may be said of one he is in. "Watched the long go" is not.)
    const base: Pass = had ? { ...had, soft: had.soft && !(one.plain && OUTRIGHT.test(beats[one.cue]!.s)) } : { ...PLAIN, cue, spans: joined(one.beats.map(spanOf)) }
    // One of as many as he says: what else stands there is said of them all, and of none its time or its price.
    if (one.another || one.several) {
      const own = one.several ? [{ from: toks[one.several.from]!.from, to: toks[one.several.to - 1]!.to }, ...one.beats.filter((i) => i !== one.cue).map(spanOf)] : [...one.beats.map(spanOf), cue]
      return { ...PLAIN, cue, spans: joined(own), names: had?.names ?? [], keys: had?.keys ?? [], market: marketIn([one.cue, ...one.beats].map((i) => beats[i]!.s).join('')), why: one.why ?? had?.why ?? 'said', when: true, ...(one.minute === null ? { counted: true } : {}), told: 'another', side: one.side, minute: one.minute, after: one.after }
    }
    if (had && inThat(one)) return had
    if (had && (!day || atItsPrice(had))) return { ...had, side: had.side ?? one.side, minute: had.minute ?? one.minute, price: one.sided && one.price !== null && day ? one.price : had.price ?? one.price, after: had.after ?? one.after }
    // "The second one i let go, went 40 points": he never says which side, and it is one all the same.
    return { ...base, ...(one.when ? { when: true } : {}), told: one.side === null && one.plain && one.after !== null ? 'known' : base.told, spans: joined([...(had && !shared(had) ? [...had.spans, ...one.says.map(spanOf)] : one.beats.map(spanOf)), cue]), side: one.side, minute: one.minute ?? base.minute, price: one.price ?? base.price, after: one.after ?? base.after, afterAt: one.after === null || one.after === had?.after ? had?.afterAt ?? null : null }
  })
  // What only reading/pass.ts finds stays, but for a plan, a rule, a friend's, another day's; and of a day told at length, what the day says.
  passes.push(...free.filter((pass) => {
    const cue = beatAt(pass.cue.from)
    // ("Took nothing til 9:50. then the long off the gap": from there on he did.)
    if (told.some((one) => one.took && one.cue > 0 && UNTIL.test(beats[one.cue - 1]!.s) && covers(pass, spanOf(one.cue)))) return false
    return cue < 0 || ((!day || (pass.side !== null && atItsPrice(pass))) && account.scopes[cue] === 'his')
  }))
  passes.sort((a, b) => a.spans[0]!.from - b.spans[0]!.from)
  return { ...read, passes, account }
}

/** "Missed 2 mnq longs": the market he names of them. */
const marketIn = (words: string): Pass['market'] => {
  const named = / (es|mes|nq|mnq) /.exec(words)?.[1]?.toUpperCase()
  return INSTRUMENT_KEYS.find((key) => key === named) ?? null
}

/** A day told, and not one line in the shorthand of a log: there the clauses around one say more of it than any sentence does. */
export const aDay = ({ beats, scopes }: Account): boolean => {
  return scopes.filter((scope) => scope === 'his').length >= 5 || pricedIn({ beats }).size === 0
}

const UNTIL = /(?<![^ ])(?:un)?till? #t(?![^ ])/
/** Words of a trade he is in, or was. */
const MANAGED = /(?<![^ ])(?:stop|stops|stopped|cut|covered|closed|out|back|in|got|took|entry|filled|tp|target|exit|hit)(?![^ ])/

/** The sentences that give a price: of those the reader of a log's shorthand knows more. */
export const pricedIn = ({ beats }: Pick<Account, 'beats'>): ReadonlySet<number> => new Set(beats.filter((beat) => beat.words.some((word) => word.said?.kind === 'p')).map((beat) => beat.sentence))

/** Stretches in text order, those with nothing but a space between them as one. */
function joined(spans: readonly Span[]): Span[] {
  const out: Span[] = []
  for (const span of [...spans].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const last = out.at(-1)
    if (last && span.from <= last.to + 1) last.to = Math.max(last.to, span.to)
    else out.push({ ...span })
  }
  return out
}
