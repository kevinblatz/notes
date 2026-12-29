/**
 * "Actually it was mnq", "I meant short", "no wait, 9:53": the one value of the trade he just told Q
 * that he puts right (q/coach.ts asks it only within ten minutes of the receipt). Round 1's reader
 * (shared/reading/correction.ts) knows the value; here is only how he opens it when he speaks to Q.
 */
import { readCorrections, type Correction } from '@shared/reading/correction'
import type { Speller } from '@shared/spelling'
import type { Outcome } from '@shared/trades/types'

/** "Oops", "no wait", "nah": what he says before it. */
export const SOFT = String.raw`(?:(?:no+|nah|oops|wait|sorry|ok(?:ay)?|damn|shit|my bad|q|hey|please|pls|actually|lol)[\s,.!:]+)*`
/** One value of a trade, as he puts it right: what of it, which price, and what it is. */
export type Right = Pick<Correction, 'kind' | 'role' | 'now'> | { kind: 'outcome'; role: null; now: Exclude<Outcome, null> }
const LEADS = new RegExp(`^${SOFT}(?:(?:correction|typo)\\b[\\s,:.]*)?(?:i meant(?: to (?:say|type|put))?|meant|make (?:that|it)|it(?:'s| is| was)|that(?:'s| was| is)|(?:it )?should(?:'ve| have)? (?:be|been|say|said)|i was)?[\\s,:]*(?:on |an? |at )?`, 'i')
const OF_A_PRICE = /^(?:my )?(?:stop|sl|target|tp|entry|exit|in|out|got (?:in|out))\b/i
const WENT: Readonly<Record<string, Exclude<Outcome, null>>> = { win: 'win', winner: 'win', green: 'win', loss: 'loss', loser: 'loss', red: 'loss', breakeven: 'breakeven', be: 'breakeven', scratch: 'breakeven', even: 'breakeven' }
/** Before his words, for round 1's reader: an opener it knows, and for a side or a market a trade told, for it puts those right only where one was. */
const BEFORE = ['my bad, ', 'long mes, short mnq. my bad, '] as const
/** "Actually it was mnq", "I meant short", "no wait, 9:53", "stop was 6138": the one value he puts right, null when his words are anything else. */
export function putsRight(words: string, speller: Speller | null): Right | null {
  const line = words.trim().replace(/[’]/g, "'").replace(/[\s.!]+$/, '')
  if (line.includes('?')) return null
  const opener = LEADS.exec(line)?.[0] ?? ''
  const led = /[a-z]/i.test(opener)
  // "Make that 951": a time, for no price has so few digits.
  const rest = (led ? line.slice(opener.length) : line).trim().replace(/^(\d|1[0-2])([0-5]\d)$/, '$1:$2')
  if (rest.split(/\s+/).length > 8 || (!led && !OF_A_PRICE.test(rest) && !/\bnot\b/i.test(rest))) return null
  if (led && Object.hasOwn(WENT, rest.toLowerCase())) return { kind: 'outcome', role: null, now: WENT[rest.toLowerCase()]! }
  for (const before of BEFORE) {
    const { open, edits, dead } = readCorrections(before + rest, { speller })
    const [value] = [...open, ...edits.map(({ kind, now }) => ({ kind, now, role: null }))]
    if (!value) continue
    // Nothing else may stand in the line: "it was mnq that ran first" puts nothing right.
    const after = (before + rest).slice(dead.at(-1)?.to ?? 0).replace(/\b(?:lol|sorry|my bad|pls|please|tho|though|trade|one)\b/gi, '')
    return open.length + edits.length > 1 || /[a-z\d]/i.test(after) ? null : { kind: value.kind, role: value.role, now: value.now }
  }
  return null
}
