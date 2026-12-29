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
const WOULD_COST = /(?<![^ ])(?:would(?:ve)?|couldve|could|id|itd|it would|i would) (?:(?:have|of|a|just|prob|probably|only|easily) )*(?:lost|lose|cost|costed|been (?:down|out|stopped)|be down|taken a|gotten stopped)(?![^ ])[^,.]*$|(?<![^ ])(?:sav(?:ed|es|ing) (?:me|myself)?|dodged|avoided|pulled back|retraced|against (?:me|it|us))(?![^ ])[^,.]*$/
const COST = /^ (?:(?:points?|pts?|handles?|ticks?|pointer) )?(?:loss|loser|against (?:me|it|us)|in my face)(?![^ ])/

/** Points that are no move of price: "stop would have been 8", "needed 12 of room", "the gap was 6 wide", "2 point sweep", "down 40 on the week". */
const NO_MOVE_BEFORE = /(?<![^ ])(?:stops?|sl|risk|risking|risked|heat|drawdown|spread|room|targets?|tp|(?:wick|gap|fvg|range) (?:was|is|were|of|only|like))(?: (?:was|is|were|would|wouldve|will|could|shouldve|should|have|be|been|being|only|needed|needs|need|of|at|about|like|just|a|an|around|maybe|under|over|less|than|the|size))* $/
const NO_MOVE_BEHIND = /^ (?:(?:points?|pts?|handles?|ticks?|pointer) )?(?:(?:of )?(?:room|risk|heat|drawdown|slippage)|(?:stop|stops|sl|target|wide|tall|deep|sweep|wick|gap|fvg|range|candle|spread)|(?:on|for|this) (?:the )?(?:day|week|month|year|session|eval|account))(?![^ ])/
/** `before` and `behind` as in signedFor. */
export const noMove = (before: string, behind: string): boolean => NO_MOVE_BEFORE.test(before) || NO_MOVE_BEHIND.test(behind)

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
  return noMove(before, behind) ? null : signedFor(side, Math.abs(points), before, behind)
}

/** The words of a line ahead of `at`, back to where the clause begins. */
export function clauseBefore(line: string, at: number): string {
  const before = line.slice(0, at)
  const cut = Math.max(...[...before.matchAll(/(?:^| )(?:[.,!;:?–—-]|but|and|then|so)(?= )/g)].map((mark) => mark.index + mark[0].length), 0)
  return ` ${before.slice(cut).trim()} `
}
