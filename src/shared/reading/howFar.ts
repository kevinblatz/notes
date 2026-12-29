/**
 * Which way it went after a setup he let go, by his word for it. "It dumped 30" after a short is how far it went without him; after a long
 * it is what that trade would have cost him, and no points he missed. Asked by all three readers, so none of them can count the one for the other.
 */
import type { Direction } from '../trades/types'

const WENT = '(?:went|goes|going|go|gone|ran|runs|run|shot|shoots|moved|moves|pushed|pushes|flew|flies|came|comes|sent|straight|right|all the way|took|turned|traded|headed) (?:(?:it|right|back|straight|all the way|like|another|a|clean|quick) )*'
/** Words of a way: the last one before the number says it, else the first one right behind it. */
const UP = `(?:${WENT}up|to the upside|upwards?|higher|ripp(?:ed|ing)|rips?|rall(?:ied|ies|ying|y)|squeez(?:ed|es|ing|e)|pump(?:ed|s|ing)?|moon(?:ed|s|ing)|climb(?:ed|s|ing)?|bounc(?:ed|es|ing|e)|popp(?:ed|ing)|pops?|flew|launched|spiked|soared|exploded higher|took off)`
const DOWN = `(?:down|to the downside|downwards?|lower|dropp(?:ed|ing)|drops?|dump(?:ed|s|ing)?|fell|fall(?:s|ing)?|tank(?:ed|s|ing)?|puk(?:ed|es|ing|e)|melted|sold off|sells? off|selling off|selloff|flush(?:ed|es|ing)?|reject(?:ed|s|ing)|crash(?:ed|es|ing)?|crater(?:ed|s|ing)|nuk(?:ed|es|ing)|slid|sank|bled|rolled over|plummeted|plunged)`
const EITHER = new RegExp(`(?<![^ ])(?:(${UP})|(${DOWN}))(?![^ ])`, 'g')
const BEHIND = new RegExp(`^ (?:(?:points?|pts?|handles?|ticks?) )?(?:(?:straight|right|all the way|move|leg|push) )?(?:(up|higher|to the upside|rip|rally|squeeze|bounce|pop|pump)|(down|lower|to the downside|drop|dump|flush|selloff|sell off))(?![^ ])`)
/** What it would have cost him, whichever side it was: "would have lost 10", "saved me 20 points", "a 10 point loser". */
const WOULD_COST = /(?<![^ ])(?:would(?:ve)?|couldve|could|id|itd|it would|i would) (?:(?:have|of|a|just|prob|probably|only|easily) )*(?:lost|lose|cost|costed|been (?:down|out|stopped)|be down|taken a|gotten stopped)(?![^ ])[^,.]*$|(?<![^ ])(?:sav(?:ed|es|ing) (?:me|myself)?|dodged|avoided|pulled back|retraced|against (?:me|it|us)|the (?:other|wrong|opposite) way)(?![^ ])[^,.]*$/
const COST = /^ (?:(?:points?|pts?|handles?|ticks?|pointer) )?(?:loss|loser|against(?: (?:me|it|us)(?![^ ])| $)|the (?:other|wrong|opposite) way|in my face)(?![^ ])/

const ABOUT = '(?: (?:was|is|were|would|wouldve|will|could|shouldve|should|have|be|been|being|only|needed|needs|need|of|at|about|like|just|a|an|around|maybe|under|over|less|than|the|size|another|for))* $'
/** Points that are no move of price: "stop would have been 8", "needed 12 of room", "the gap was 6 wide", "2 point sweep", "down 40 on the week". */
const NO_MOVE_BEFORE = new RegExp(`(?<![^ ])(?:stops?|sl|risk|risking|risked|heat|drawdown|spread|room|targets?|tp|(?:wick|gap|fvg|range)(?: of the (?:day|week|morning|session))? (?:was|is|were|of|only|like))${ABOUT}`)
/** The trader's own points, hoped for, made, lost, up or down so far: "was looking for 30", "already made 12", "had just lost 8", "was up 12". */
const HIS_OWN = new RegExp(`(?<![^ ])(?:(?:looking|aiming|hoping|hoped|gunning|waiting|shooting|planned|planning) for|(?<!(?:i|have|youd|wouldve|couldve) )(?:wanted|wanting|expected|expecting)|(?:already|had|i|ive|id|im|was|just|(?<=^ | (?:i|but|and|so|though) )still) (?:(?:already|just|only|had|still) )*(?:made|banked|booked|lost|given back)|(?<!(?:it|price|market|that|candle|bar|nq|es|mes|mnq|long|short|one) )(?:finished|finishing|(?:ended|ending)(?! up (?!with |the |green |red |positive |negative )))(?: (?:the|my|day|week|morning|session|at|up|down|green|red|positive|negative|out|with))*|(?:i|ive|im) (?:(?:still|just|actually|already|only) )*(?:ended|ending) up(?: (?:up|down|like))*|(?:totals?(?! of (?:(?:about|like|around|over|almost|nearly|maybe) )*$)|net|pnl)(?: (?:for|of|on|the|today|day|so|far))*|(?<!(?:it|price|market|that|which|es|nq|mes|mnq) )(?:was|im|been|sitting) (?:(?:already|only|just) )*(?:up|down))${ABOUT}`)
const NO_MOVE_BEHIND = /^ (?:(?:points?|pts?|handles?|ticks?|pointer) )?(?:(?:of )?(?:room|risk|heat|drawdown|slippage)|(?:stop|stops|sl|target|wide|tall|deep|sweep|wick|gap|fvg|range|candle|spread)|(?:already )?(?:on|for|this) (?:the )?(?:day|week|month|year|session|eval|account))(?![^ ])/
/** "Ended up 15 points on 2 trades", "ended up 12 points today": what the day came to. ("Ended up 40 points" is how far it went.) */
const ENDED_UP = /(?<![^ ])(?:ended|ending|finished) up (?:(?:like|about|around|only) )*$/
const OF_TODAY = /^ (?:(?:points?|pts?|handles?|ticks?) )?(?:(?:up|down|green|red|in the (?:green|red|money)|in profit|anyways?|still|on the day|for the day) )*(?:up|down|green|red|in the (?:green|red|money)|in profit|anyways?|on the day|for the day|today|this morning|(?:on|from|over|across|in) (?:#n|two|three|both|all|my|the other|the rest))(?![^ ])/
/** "Still ended up 14 points", "2 trades after that, ended up 12": the day's own, and no move. */
const STILL_ENDED = /(?<![^ ])(?:still|day) (?:ended|ending|finished) up (?:(?:like|about|around|only) )*$/
const TRADED_SINCE = /(?<![^ ])(?:trades?|more|others?) (?:after|later|since)(?![^ ])/
/** No points at all: "went 20 min later", "ran 2 hours", "3 times". */
const NO_POINTS = /^ (?:mins?|minutes?|secs?|seconds?|hours?|hrs?|days?|weeks?|times|percent|pct|dollars|bucks|grand|contracts?|cons|lots?|minis?|micros?|accounts?|trades?|setups?|candles?|bars?|am|pm|oclock)(?![^ ])/
/** What the sentence says before a figure that stands alone, where it is of all of the day: "overall green day, +10 points", "day: +14 points". */
const THE_DAY = /(?<![^ ])(?:overall|all in all|altogether|in total|total|net|pnl|(?:green|red|good|great|nice|solid|decent|bad|rough|ok|okay|small|big|winning|losing|fun) (?:\w+ )?(?:day|morning|session)(?! (?:\w+ )?(?:longs?|shorts?|move|trade|setup|run|leg|push|rip|drop|dump|rally|sweep|reversal|scalp|pop|pump|one)(?![^ ]))|(?:finished|finishing|ended|ending|closed)(?: up)?(?: the day)? (?:green|red)|(?:on|for) the (?:day|morning|session))(?![^ ])|^ (?:(?:the|my|todays|whole) )*day (?:[:=–—-] )?$/
/** "30 points to target" is what was left of it; "ran 30 points to target" is not. */
const LEFT_OF_IT = /^ (?:(?:points?|pts?|handles?|ticks?) )?(?:to|from|till|until) (?:the |my )?(?:targets?|tp|go)(?![^ ])/
const MOVED = /(?<![^ ])(?:went|ran|run|moved|dropped|dumped|ripped|flew|fell|popped|pushed|rallied|climbed|tanked|sold off|melted|squeezed|bounced|took off|left|missed)(?![^ ])/
/** Of the whole day, in a clause of its own: "overall green day", "day:". The figure behind it is the day's. */
export const saysTheDay = (clause: string): boolean => THE_DAY.test(clause)
/** `before` and `behind` as in signedFor; `ahead`: what the sentence says before that clause. */
export const noMove = (before: string, behind: string, ahead = ''): boolean =>
  (/^[\s+]*$/.test(before) && THE_DAY.test(ahead)) || NO_MOVE_BEFORE.test(before) || HIS_OWN.test(before) || NO_MOVE_BEHIND.test(behind) || (ENDED_UP.test(before) && OF_TODAY.test(behind)) || STILL_ENDED.test(before) || (ENDED_UP.test(before) && TRADED_SINCE.test(ahead)) || NO_POINTS.test(behind) || (LEFT_OF_IT.test(behind) && !MOVED.test(before))

/**
 * The points with the sign of the trade: below zero where price went the other way. `before` is what stands in the clause ahead of the
 * number, `behind` what follows it, both with a space around every word.
 */
export function signedFor(side: Direction | null, points: number, before: string, behind: string): number {
  if (WOULD_COST.test(before) || COST.test(behind)) return -points
  if (side === null) return points
  const last = [...before.matchAll(EITHER)].at(-1) ?? BEHIND.exec(behind)
  if (!last) return points
  return (last[1] !== undefined ? 'long' : 'short') === side ? points : -points
}

/** Of several: the farthest it went his way, and only where it never did, how far the other. */
export function farthest(signed: readonly number[]): number | null {
  if (signed.length === 0) return null
  const most = Math.max(...signed)
  return most > 0 ? most : Math.min(...signed)
}

/** The same, of his words as he wrote them: `at` is where he says how far, and `side` the side of the trade they stand with. Null where they are no move. */
export function signedIn(text: string, at: { from: number; to: number }, side: Direction | null, points: number): number | null {
  const plain = (words: string): string => ` ${words.toLowerCase().replace(/['\u2019]/g, '').replace(/([.,!;:?()])/g, ' $1 ').replace(/\s+/g, ' ').trim()} `
  const number = at.from + Math.max(text.slice(at.from, at.to).search(/\d/), 0)
  const past = number + (/^\d+(?:\.\d+)?/.exec(text.slice(number))?.[0].length ?? 0)
  const line = plain(text.slice(Math.max(0, number - 160), number))
  const [before, behind] = [clauseBefore(line, line.length), plain(text.slice(past, past + 60))]
  return noMove(before, behind, aheadOf(line, before)) ? null : signedFor(side, Math.abs(points), before, behind)
}

/** What stands in its sentence before that clause: `line` ends where the clause does. */
export function aheadOf(line: string, clause: string): string {
  const all = line.trimEnd().slice(0, Math.max(0, line.trimEnd().length - clause.trim().length)).trimEnd()
  return ` ${all.slice(all.search(/[^.!?]*$/)).replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim()} `
}

/** The words of a line ahead of `at`, back to where the clause begins. */
export function clauseBefore(line: string, at: number): string {
  const before = line.slice(0, at)
  const cut = Math.max(...[...before.matchAll(/(?:^| )(?:[.,!;:?–—-]|but|and|then|so)(?= )/g)].map((mark) => mark.index + mark[0].length), 0)
  return ` ${before.slice(cut).trim()} `
}
