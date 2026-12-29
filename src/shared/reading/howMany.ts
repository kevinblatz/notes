/**
 * "Missed two longs today", "let 2 shorts go", "afraid to trade today, 2 of my 3 ideas worked": how many he let go, where he gives the
 * number and may tell no one of them. Those he does tell are among them, so only the ones left over are added (account.ts).
 *
 * A number too many is a day he never had: a week's count, another day's, points, calls from home and what he keeps doing are none of it.
 */
import type { Direction } from '../trades/types'
import type { Beat } from './said'

export interface HowMany {
  count: number
  side: Direction | null
  /** The clause ahead of it says how many there were: "4 setups today, took 1". */
  both?: boolean
}

const rx = (source: string): RegExp => new RegExp(`(?<![^ ])(?:${source})(?![^ ])`)
const THINGS = '(?:longs?|shorts?|trades?|setups?|entries|plays?|ideas?|sweeps|winners?|runners|chances|opportunities)'
const KIND = '(?:(?:of|out|my|the|these|those|todays|more|other|good|great|clean|nice|real|perfect|easy|solid|decent|separate|different|valid|a|mes|mnq|es|nq|ym|rty|gold|oil|#n) )*'
/** "Two", "both", "a couple of", "2 of my 3". */
const MANY = `(?:(?:at least|about|around|another|all|the|my|these|those|last) )*(#n|both|a couple) ${KIND}${THINGS}`
const LET_GO = '(?:missed|skipped|passed (?:on|up)|let go(?: of)?|didnt (?:take|click)|did not (?:take|click)|never (?:took|clicked)|watched|froze on|hesitated on|sat (?:out|through))'
const LET = [
  new RegExp(`(?<![^ ])${LET_GO} ${MANY}(?![^ ])`),
  new RegExp(`(?<![^ ])${MANY} (?:(?:that|which|today) )*i (?:(?:just|also|even|totally) )*${LET_GO}(?![^ ])`),
  new RegExp(`(?<![^ ])let ${MANY} (?:(?:just|all|both) )*(?:go|slip|get away|run|pass|walk)(?![^ ])`),
  new RegExp(`(?<![^ ])${MANY} (?:(?:just|all|both|today) )*(?:got away|slipped|(?:[\\w#]+ ){0,3}?without me)(?![^ ])`),
  // "Didnt take either of my 2 setups", "took none of my 4 setups".
  new RegExp(`(?<![^ ])(?:${LET_GO} (?:either|any|all|every one|a single one)|took (?:none|zero)) of ${MANY}(?![^ ])`),
  // "Missed two today."
  /^ (?:(?:and|but|so|ok|i|then|damn|yeah) )*(?:missed|skipped|passed on|let go of) (?:at least |about |another )?(#n|both)(?: of them)? (?:today|this morning) (?:again |already |too )*$/
]
/** Not of this day, or no count of what was: "2 longs a week", "missed 3 trades yesterday", "if i miss 2 longs". */
const NOT_TODAYS = rx('(?:a|per|every|each|last|past|few) (?:day|session)|(?:a|per|every|each|last|past|few|this|the) (?:week|month|year)|days|weeks|months|years|yesterday|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|always|usually|often|on average|normally|whenever|january|february|april|june|july|august|september|october|november|december')
const PLANNED = /^ (?:(?:so|and|but|even) )*(?:if|unless|when i|once i|until) /
const otherwise = (beat: Beat): boolean => beat.asks || NOT_TODAYS.test(beat.s) || PLANNED.test(beat.s)
const count = (beat: Beat, word: string): number => (word === '#n' ? (beat.words.find((one) => one.said?.kind === 'n')?.said?.value ?? 0) : 2)
const sideOf = (s: string): Direction | null => (/\blongs?\b/.test(s) === /\bshorts?\b/.test(s) ? null : /\blongs?\b/.test(s) ? 'long' : 'short')
const sane = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 9
const rest = (_beat: Beat, all: number, took: number, words: string): HowMany | null => (sane(all) && took < all ? { count: all - took, side: sideOf(words) } : null)

/** "Took 1 trade, missed 3", "took two longs and missed two": a bare number, beside one that is said of trades. */
const BARE = /^ (?:(?:and|but|i|then|so|also) )*(?:missed|skipped|passed on|let go of|didnt take) (#n|both)(?: (?:of them|of those|others?|more|today|this morning))* $/
const OF_TRADES = /(?<![^ ])(?:took|taken|traded|caught) (?:\w+ ){0,2}?(?:#n|one)(?![^ ])|(?<![^ ])(?:#n|one) (?:\w+ ){0,3}?(?:trades?|setups?|longs?|shorts?|ideas?|wins?|loss(?:es)?)(?![^ ])/
/** "Only took one of my 4 setups", and in two clauses "had 5 a+ setups today and only took 2 of them": the rest of them. */
const ONE_OF = new RegExp(`(?<![^ ])took (#n|one) (?:out )?of (?:(?:my|the|those|these|all) )*(#n) ${KIND}(?:setups|ideas|longs|shorts|chances|trades)(?![^ ])`)
const TOTAL = new RegExp(`^ (?:(?:and|so|ok|i|had|saw|got|there were|today|marked|called) )*(#n) ${KIND}(?:setups|ideas|longs|shorts|chances)(?: (?:today|this morning|total|in all))* $`)
const TOOK_FEW = /^ (?:(?:and|but|i|only|just|still) )*took (?:(?:only|just|like) )*(#n|one|none|zero|nothing)(?: (?:of them|of those|today))* $/

/** `before`: the clause ahead of it, in the same breath. */
export function letGoMany(beat: Beat, before?: Beat): HowMany | null {
  if (otherwise(beat)) return null
  const near = before && beat.sentence <= before.sentence + 1 && !otherwise(before) ? before : undefined
  const bare = near ? BARE.exec(beat.s) : null
  if (bare && OF_TRADES.test(near!.s)) {
    const n = count(beat, bare[1]!)
    return sane(n) ? { count: n, side: sideOf(near!.s) } : null
  }
  const [few, total] = [near ? TOOK_FEW.exec(beat.s) : null, near ? TOTAL.exec(near.s) : null]
  if (few && total) {
    const left = rest(near!, count(near!, total[1]!), few[1] === 'one' ? 1 : few[1] === '#n' ? count(beat, '#n') : 0, total[0])
    return left && { ...left, both: true }
  }
  const of = ONE_OF.exec(beat.s)
  if (of) {
    const [first, second] = beat.words.filter((one) => one.said?.kind === 'n').map((one) => one.said!.value)
    return of[1] === 'one' ? rest(beat, first ?? 0, 1, of[0]) : rest(beat, second ?? 0, first ?? 0, of[0])
  }
  for (const find of LET) {
    const found = find.exec(beat.s)
    if (!found) continue
    const n = count(beat, found[1]!)
    return sane(n) ? { count: n, side: sideOf(found[0]) } : null
  }
  return null
}

/** "2 out of 3 of my ideas worked", "three setups played out": let go only on a day he took none, which he says in another clause. */
const WORKED = new RegExp(`^ (?:(?:and|but|so|had|saw|there were|today|even though|though|all) )*(#n|both) ${KIND}(?:ideas|setups|longs|shorts|reads|sweeps|calls)(?: (?:of mine|i had|i saw|i liked|i called|i marked|today|this morning|and|that|all|both|every one|of them|just|would have|wouldve))* (?:worked|played|hit|ran|paid|went|were (?:right|good|perfect|winners|there)|won)(?![^ ])`)
export function ideasThatWorked(beat: Beat): HowMany | null {
  if (otherwise(beat)) return null
  const found = WORKED.exec(beat.s)
  const n = found ? count(beat, found[1]!) : 0
  return sane(n) ? { count: n, side: sideOf(found![0]) } : null
}
/** "There were two good longs", "three clean setups and i sat there", on a day he said he took none. */
const THERE_WERE = new RegExp(`^ (?:(?:and|but|so|had|saw|there were|there was|today|even though|though|still|also) )*(#n|a couple) ${KIND}(?:longs|shorts|setups|ideas)(?![^ ])`)
const NO_GOOD = rx('invalid|trash|garbage|no good|weak|ugly|failed|losers?|fake|neither|none|nothing (?:worked|valid)|(?:didnt|did not) (?:work|like|play)|took|left')
export function thereWere(beat: Beat, next: Beat | undefined): HowMany | null {
  if (otherwise(beat) || NO_GOOD.test(beat.s) || (next && next.sentence <= beat.sentence + 1 && NO_GOOD.test(next.s) && !tookNone(next, undefined))) return null
  const found = THERE_WERE.exec(beat.s)
  const n = found ? count(beat, found[1]!) : 0
  return sane(n) ? { count: n, side: sideOf(found![0]) } : null
}

/** He took none today, in the many ways he says so; `why` where he says why. */
const DAY = '(?: (?:today|at all|all day|all morning|this morning|once|again|the whole (?:day|morning|session)|the day))* $'
const TOOK_NONE = [
  new RegExp(`^ (?:(?:so|ok|well|yeah|and|but|i|today|basically|again) )*(?:didnt|did not|never) (?:trade|take (?:a|any|one|a single|single|even one) trades?|take anything|click anything)${DAY}`),
  new RegExp(`^ (?:(?:so|ok|well|yeah|and|but|i|today|basically|again) )*(?:took (?:nothing|no trades)|sat on my hands|(?:sat|stayed) (?:out|flat)(?= (?:today|all day|the whole|all morning|the day))|sat (?:today|the day|the whole day|the morning) out)${DAY}`),
  // "2 of my 3 ideas worked and i took none of them".
  /^ (?:(?:and|but|i|so|just) )*(?:took (?:none|not one|zero)|(?:didnt|did not) take (?:any|one|either|a single one)|(?:wasnt|was not) in (?:any|one|a single one)|missed (?:every one|all)|(?:just )?(?:sat|stood) there|(?:just )?watched(?: (?:them|it all|all of them))?|did nothing)(?: of (?:them|it|those))?(?: (?:like an idiot|and watched|today|all day|go|work|run))* $/
]
const TOO_SCARED = new RegExp(`(?<![^ ])(?:scared|afraid|terrified|nervous|chicken|hesitant) to (?:even |actually )?(?:take (?:a |any |one |a single )?trades?|trade|click anything|take (?:any|one|anything)|pull the trigger)${DAY}`)
export function tookNone(beat: Beat, next: Beat | undefined): { whole: boolean; why: 'fear' | 'froze' | null } | null {
  if (beat.asks || (next?.sentence === beat.sentence && /^ (?:until|till|til|before|after|on the|in the) /.test(next.s))) return null
  if (TOO_SCARED.test(beat.s) && !/(?<![^ ])(?:not|never|isnt|wasnt|dont be|stop being|dont|if|when) (?:\w+ ){0,2}?(?:scared|afraid|terrified|nervous|chicken|hesitant)/.test(beat.s)) return { whole: true, why: / hesitant to /.test(beat.s) ? 'froze' : 'fear' }
  const which = TOOK_NONE.findIndex((find) => find.test(beat.s))
  return which < 0 ? null : { whole: which < 2, why: null }
}
