/**
 * His own limits, as his rules and his settings say them: how many trades a day, how much he may lose, until when.
 * A number out of a rule is never worked with here, only the rule itself is given back: "Your rule says “…”."
 */
import type { Of } from './of'

export type Limit = 'trades' | 'loss' | 'time'
/** Which one a question is about; the first that fits is it. */
const ASKED: ReadonlyArray<readonly [Limit, RegExp]> = [
  ['loss', /\b(?:max(?:imum)?|daily|day) (?:daily |day )?loss(?:es)?\b|\bloss limit\b|\bhow much (?:more )?(?:can|may|am) i (?:still |allowed to )*(?:lose|risk)\b|\b(?:can|may) i (?:still )?lose\b/],
  ['trades', /\bhow many (?:more )?(?:trades?|shorts?|longs?|setups?)\b.*\b(?:left|can|may|allowed|limit|max|over|past)\b|\btrades? left\b|\b(?:max|limit|maximum)\b.*\btrades?\b|\btrades? (?:max|limit)\b|\b(?:over|past|under|at|hit|hits|hitting|near) (?:my|the) (?:max|limit)\b|\bwhat (?:is|are) (?:my|the) (?:max|limits?)\b/],
  ['time', /\b(?:when|what (?:time|hour)|how late)\b.*\b(?:stop|quit|done|finish)\b|\bcut ?off\b/]
]
export const limitAsked = (said: string): Limit | null => ASKED.find(([, how]) => how.test(said))?.[0] ?? null

const NUMBER = /\d|\b(?:one|two|three|four|five|six|first|second|third)\b/i
const NAMES: Readonly<Record<Limit, (rule: string) => boolean>> = {
  trades: (rule) => /\b(?:trades?|setups?|shots?|entries|tries|attempts)\b/i.test(rule) && NUMBER.test(rule) && !/\b(?:after|before|by|until|past) \d/i.test(rule),
  loss: (rule) => /\b(?:loss(?:es)?|losers?|lose|losing|lost|down|red)\b/i.test(rule) && NUMBER.test(rule),
  time: (rule) => /\b(?:after|by|past|before|until|till|at)\s+(?:\d{1,2}(?::\d\d)?\b(?!\s*(?:loss|trade|win|red|stop|contract|micro|point|min))|noon\b|lunch\b|ten\b|eleven\b|the close\b)|\bcut ?off\b/i.test(rule)
}

/** Every rule of his, once: the ones in Journal setup while he tracks them, and the ones he told Q. */
export function rulesIn(of: Of): string[] {
  const own = of.config.profile.trackRules ? of.config.rules.filter((rule) => rule.active && !rule.archived).map((rule) => rule.text.trim()) : []
  const told = of.facts.filter((fact) => fact.kind === 'Rule').map((fact) => fact.text.trim())
  const seen = new Set<string>()
  return [...own, ...told].filter((text) => {
    const key = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}
/** The rule of his that sets this limit; '' for none. */
export const limitRule = (limit: Limit, of: Of): string => rulesIn(of).find(NAMES[limit]) ?? ''
