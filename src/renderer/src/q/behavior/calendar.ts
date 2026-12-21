/**
 * What Behavior reads from the calendar in Trades, the home of what he writes. Q asks for none of
 * it: a trade's page holds how he felt (its mindset states), his mistakes, his rules and his words,
 * and a day's page holds the plan before the open and About the day. A check-in he saved in Q
 * before fills in only what these leave unsaid (report.ts).
 *
 *   sleepOf(text)        hours slept, when one sentence says how many ("slept 6 hours", "7.5h sleep")
 *   payoutOf(text)       a payout received that day, said outright ("payout came in", "got my payout")
 *   saysStopped(text)    "I got stopped out", "my stop was hit"
 *   saysExitOnPlan(text) "hit my target", "took profit at my target", "exited per my plan"
 *   dayFacts(record, config)   one day's page: hours slept, the feelings in the plan before the
 *                              open (his own list of states), a payout
 *
 * Only what he says outright counts: a wish, a plan, a question, "not", "no", "should", a usual
 * habit or another day ("yesterday") says nothing, and two different hours of sleep in one day
 * say nothing either. Nothing here is a guess and nothing is written back.
 */
import { marksOf } from '@shared/trades/dayreader/marks'
import type { Entry, JournalConfig } from '@shared/trades/types'

/** Words that make a sentence say nothing about what happened. */
const NOT_SO =
  /\b(?:not|never|no|almost|nearly|didn['’]?t|did not|don['’]?t|haven['’]?t|hasn['’]?t|wasn['’]?t|won['’]?t|need(?:s|ed)?|should|would|could|might|maybe|want(?:s|ed)?|wish|hope|hoping|plan(?:ning)? to|try(?:ing)? to|aim(?:ing)?|goal|usually|normally|typically|if|until|unless|waiting|requested|request(?:ing)?|applied|apply(?:ing)?|pending|will|gonna|going to|next|tomorrow|yesterday|last (?:week|month|time))\b/i

/** One sentence at a time: a full stop, a question or an exclamation mark, a semicolon or a line ends one. */
const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)

/** A sentence that says what happened: no wish, plan, habit, other day or "not", and no question. */
const says = (sentence: string): boolean => !NOT_SO.test(sentence) && !sentence.endsWith('?')

const AMOUNT = String.raw`(\d{1,2}(?:\.\d{1,2})?)`
const UNIT = String.raw`\s*(?:hours?|hrs?|h)\b`
const ROUGHLY = String.raw`(?:(?:only|just|about|around|like|roughly|barely|a solid|a good)\s+)?`
const SLEEP = [
  // "slept 6 hours", "slept for about 5.5 hrs"
  new RegExp(String.raw`\bslept\s+(?:for\s+)?` + ROUGHLY + AMOUNT + UNIT, 'i'),
  // "6 hours of sleep", "got 7.5h sleep"
  new RegExp(String.raw`\b` + AMOUNT + UNIT + String.raw`\s+(?:of\s+)?sleep\b`, 'i'),
  // "sleep: 6", "sleep = 7h"
  new RegExp(String.raw`\bsleep\s*[:=]\s*` + AMOUNT + String.raw`(?:` + UNIT + String.raw`)?`, 'i')
]

/** Hours slept, when the words say so once: "slept 6 hours", "7.5h sleep", "sleep: 6". One number from 0 to 24. */
export function sleepOf(text: string): number | undefined {
  const found = new Set<number>()
  for (const sentence of sentences(text)) {
    if (!says(sentence)) continue
    for (const pattern of SLEEP) {
      const match = pattern.exec(sentence)
      if (!match) continue
      const hours = Number(match[1])
      if (Number.isFinite(hours) && hours >= 0 && hours <= 24) found.add(hours)
      break
    }
  }
  return found.size === 1 ? [...found][0] : undefined
}

const PAYOUT = [
  /\b(?:got|received|recieved|receiving|collected|cashed)\s+(?:(?:my|a|the|another|first|second|third|1st|2nd|3rd|big|nice|\$?[\d,.]+k?)\s+)*pay ?outs?\b/i,
  /\bpay ?outs?\s+(?:just\s+)?(?:came in|came through|hit|landed|arrived|received|cleared|went through|is in|was in|paid)\b/i,
  /\bgot paid out\b/i
]

/** A payout received that day, said outright: "payout came in", "got my payout", "received a $1,500 payout". */
export function payoutOf(text: string): boolean {
  return sentences(text).some((sentence) => says(sentence) && PAYOUT.some((pattern) => pattern.test(sentence)))
}

const STOPPED = /\b(?:i (?:got |was )?stopped out|got stopped(?: out)?|stopped me out|my stop (?:got |was )?(?:hit|taken)|hit my stop)\b/i

/** "I got stopped out", "my stop was hit": said of the trade, in one of his sentences. */
export function saysStopped(text: string): boolean {
  return sentences(text).some((sentence) => says(sentence) && STOPPED.test(sentence))
}

const ON_PLAN = /\b(?:hit (?:my|the) (?:target|tp|take profit)|(?:target|tp) (?:got |was )?hit|took (?:profit|profits|it) at (?:my|the) (?:target|tp)|(?:exited|closed|out) at (?:my|the) (?:target|tp)|exit(?:ed)? (?:on|per|to|according to) (?:my |the )?plan|managed (?:it |the trade )?(?:per|to|according to) (?:my |the )?plan)\b/i

/** "Hit my target", "took profit at my target", "exited per my plan": the exit went as planned, in his words. */
export function saysExitOnPlan(text: string): boolean {
  return sentences(text).some((sentence) => says(sentence) && ON_PLAN.test(sentence))
}

export interface DayFacts {
  /** Hours slept, from the plan before the open or About the day. */
  sleep?: number
  /** His own state names said in the plan before the open: how he went into the day. */
  feelings: string[]
  /** A payout received that day, from either. */
  payout: boolean
}

const NO_DAY: DayFacts = { feelings: [], payout: false }

/** Remembered per day record and config: a record is a new object whenever it changes. */
const known = new WeakMap<Entry, { config: JournalConfig; facts: DayFacts }>()

/** One day's page: hours slept and a payout from its words, the feelings of the plan before the open. */
export function dayFacts(record: Entry | undefined, config: JournalConfig): DayFacts {
  if (!record || record.deletedAt !== null || record.data.kind !== 'day') return NO_DAY
  const held = known.get(record)
  if (held && held.config === config) return held.facts
  const plan = record.data.dayNotes?.morning ?? ''
  const words = [plan, record.data.rawText].filter((text) => text.trim()).join('\n')
  const names = new Map(config.states.map((state) => [state.id, state.name]))
  const feelings = plan.trim()
    ? [...new Set(marksOf(plan, config).flatMap((mark) => (mark.kind === 'state' && mark.id && names.has(mark.id) ? [names.get(mark.id)!] : [])))]
    : []
  const sleep = sleepOf(words)
  const facts: DayFacts = { ...(sleep === undefined ? {} : { sleep }), feelings, payout: payoutOf(words) }
  known.set(record, { config, facts })
  return facts
}

/**
 * The calendar's day pages by their day: the journal store keeps them apart from its entries
 * (trades/store.ts `days`); any among `entries` count too.
 */
export function dayRecordsOf(entries: readonly Entry[], days: Readonly<Record<string, Entry>> = {}): Map<string, Entry> {
  const found = new Map<string, Entry>()
  for (const entry of [...entries, ...Object.values(days)]) if (entry.deletedAt === null && entry.data.kind === 'day' && !entry.data.draft) found.set(entry.data.day, entry)
  return found
}
