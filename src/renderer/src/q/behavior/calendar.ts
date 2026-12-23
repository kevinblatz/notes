/**
 * What Behavior reads from the calendar in Trades, the home of what he writes. Q asks for none of
 * it: a trade's page holds how he felt (its mindset states), his mistakes, his rules and his words,
 * and a day's page holds the plan before the open and About the day. A check-in he saved in Q
 * before fills in only what these leave unsaid (report.ts).
 *
 *   sleepOf(text)        hours slept, when one sentence says how many ("slept 6 hours", "7.5h sleep");
 *                        a rating is not hours ("sleep: 6/10")
 *   payoutOf(text)       a payout received that day, said outright ("payout came in", "got my payout");
 *                        one denied, approved or still processing is not one received, and what its
 *                        status was before ("after it was on hold all week") takes nothing away
 *   saysStopped(text)    "I got stopped out", "my stop was hit"
 *   saysExitOnPlan(text) "hit my target", "took profit at my target", "exited per my plan"
 *   feelingsOf(plan, config)   the states of mind he says he is in, in the plan before the open
 *   dayFacts(record, config)   one day's page: hours slept, the feelings in the plan before the
 *                              open (his own list of states), a payout
 *   sleptOn(record)      the hours slept alone, for every day at once (the rest of a page takes longer to read)
 *
 * Only what he says outright counts: a wish, a plan, a question, "not", "no", "should", a usual
 * habit or another day ("yesterday") says nothing, and two different hours of sleep in one day
 * say nothing either. A warning to himself says nothing of how he is ("watch out for FOMO at the
 * open", "FOMO kills"). His notes quoted in a trade's words (shared/trades/quotedNotes.ts) are not
 * his words about it. Nothing here is a guess and nothing is written back.
 */
import { marksOf } from '@shared/trades/dayreader/marks'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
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

/**
 * Words that make a sentence a warning, a reminder or an aim for himself, never how he is: "watch
 * out for FOMO at the open", "careful of FOMO", "beware of FOMO", "FOMO kills", "avoid FOMO",
 * "stay patient", "keep calm", "Rule 1: be patient".
 */
const WARNS =
  /\b(?:watch(?:ing)? (?:out|for)|look(?:ing)? out for|careful|beware|avoid(?:ing)?|kills?|stay(?:ing)?|keep|guard(?:ing)? against|resist(?:ing)?|remember|reminder|rules?|danger(?:ous)?|traps?)\b|^be\b/i

/**
 * What makes a sentence speak of another time, a wish or a plan, not of how he is now: the words
 * of NOT_SO but "not", "no" and the like, whose reach inside the sentence the trade reader works
 * out itself ("No FOMO today, feeling calm": calm).
 */
const NOT_NOW =
  /\b(?:almost|nearly|need(?:s|ed)?|should|would|could|might|maybe|want(?:s|ed)?|wish|hope|hoping|plan(?:ning)? to|try(?:ing)? to|aim(?:ing)?|goal|usually|normally|typically|if|until|unless|waiting|will|won['’]?t|gonna|going to|next|tomorrow|yesterday|last (?:week|month|time))\b/i

/** A rating is not hours: "sleep: 6/10", "sleep = 3 out of 5", "sleep: 70%". */
const NOT_HOURS = String.raw`(?!\d|\.\d|\s*(?:\/|out of\b)\s*\d|\s*%)`
const AMOUNT = String.raw`(\d{1,2}(?:\.\d{1,2})?)` + NOT_HOURS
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

/** Where a payout can stand short of received. */
const STATUS = String.raw`(?:denied|rejected|declined|refused|approv(?:ed|al)|processing|in process|on hold|held(?!\s+off\b)|cancell?ed|under review|in review|submitted|flagged)\b`
const LINKING = String.raw`request(?:s|ed)?|was|is|got|has been|had been|been|just|still|now|again`

/**
 * A payout asked for, refused or on its way is not one received. Only a status said of the payout
 * itself, right after it ("got my payout denied", "got my payout approved", "my payout request was
 * denied", "payout is processing") or as where it stands now ("got my payout but it's still
 * processing", "now it's under review"): what it was before ("got my payout after it was on hold
 * all week", "after 3 days processing") or "held" said of something else ("held off trading the
 * open") is not one.
 */
const NOT_RECEIVED = new RegExp(String.raw`\bpay ?outs?\b(?:\s+(?:` + LINKING + String.raw`))*\s+` + STATUS + String.raw`|\b(?:but|now)\s+(?:(?:it['’]?s|it|` + LINKING + String.raw`)\s+)*` + STATUS, 'i')

/** A payout received that day, said outright: "payout came in", "got my payout", "received a $1,500 payout". */
export function payoutOf(text: string): boolean {
  return sentences(text).some((sentence) => says(sentence) && !NOT_RECEIVED.test(sentence) && PAYOUT.some((pattern) => pattern.test(sentence)))
}

const STOPPED = /\b(?:i (?:got |was )?stopped out|got stopped(?: out)?|stopped me out|my stop (?:got |was )?(?:hit|taken)|hit my stop)\b/i

/** "I got stopped out", "my stop was hit": said of the trade, in one of his sentences (his notes quoted in them are not). */
export function saysStopped(text: string): boolean {
  return sentences(withoutQuotedNotes(text)).some((sentence) => says(sentence) && STOPPED.test(sentence))
}

const ON_PLAN = /\b(?:hit (?:my|the) (?:target|tp|take profit)|(?:target|tp) (?:got |was )?hit|took (?:profit|profits|it) at (?:my|the) (?:target|tp)|(?:exited|closed|out) at (?:my|the) (?:target|tp)|exit(?:ed)? (?:on|per|to|according to) (?:my |the )?plan|managed (?:it |the trade )?(?:per|to|according to) (?:my |the )?plan)\b/i

/** "Hit my target", "took profit at my target", "exited per my plan": the exit went as planned, in his words (his notes quoted in them are not). */
export function saysExitOnPlan(text: string): boolean {
  return sentences(withoutQuotedNotes(text)).some((sentence) => says(sentence) && ON_PLAN.test(sentence))
}

/** A sentence's clauses: split at its commas, semicolons and spaced dashes, never at "and", "but" or "so". */
const clauses = (sentence: string): string[] =>
  sentence
    .split(/[,;]|\s+[-–—]\s+/)
    .map((clause) => clause.trim())
    .filter(Boolean)

/** A clause that says outright how he feels now: "feeling anxious", "I'm tired", "and I feel calm". */
const FEELS_NOW = /^(?:(?:and|but|so|though|today|now|still)\s+)*(?:feeling|i\s+feel|i\s+am|i['’]?m)\b/i

/**
 * The states of mind he says he is in, in the plan before the open: his own list of states, read
 * in each clause that says how he is now. A question says nothing; nor does a clause that warns
 * him or sets him an aim, plans, wishes or speaks of another day ("Watch out for FOMO at the
 * open.", "FOMO kills, wait for the sweep.", "Stay patient.", "Avoid revenge and FOMO today."), nor
 * the rest of its sentence ("Avoid FOMO, revenge, rushed entries.", "Last week I was anxious, tired
 * and rushed."). The state he says outright beside it stays: before it ("Feeling anxious, need to
 * slow down.") or after it, said as how he feels ("Need to slow down, feeling anxious."). A "no" or
 * a "not" is left to the trade reader, which knows how far it reaches ("No FOMO today, feeling
 * calm": calm).
 */
export function feelingsOf(plan: string, config: JournalConfig): string[] {
  const kept: string[] = []
  for (const sentence of sentences(plan)) {
    if (sentence.endsWith('?')) continue
    let elsewhere = false
    for (const clause of clauses(sentence)) {
      if (WARNS.test(clause) || NOT_NOW.test(clause)) elsewhere = true
      else if (FEELS_NOW.test(clause)) elsewhere = false
      if (!elsewhere) kept.push(clause)
    }
  }
  if (kept.length === 0) return []
  const names = new Map(config.states.map((state) => [state.id, state.name]))
  return [...new Set(marksOf(kept.join('\n'), config).flatMap((mark) => (mark.kind === 'state' && mark.id && names.has(mark.id) ? [names.get(mark.id)!] : [])))]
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

/** The words a day's page is read by for his sleep and a payout: the plan before the open and About the day. */
const wordsOf = (record: Entry): string => [record.data.dayNotes?.morning ?? '', record.data.rawText].filter((text) => text.trim()).join('\n')

/** Hours slept by record: a record is a new object whenever it changes. */
const slept = new WeakMap<Entry, { hours: number | undefined }>()
/** Hours slept by one day's page. */
export function sleptOn(record: Entry | undefined): number | undefined {
  if (!record || record.deletedAt !== null || record.data.kind !== 'day') return undefined
  let held = slept.get(record)
  if (!held) slept.set(record, (held = { hours: sleepOf(wordsOf(record)) }))
  return held.hours
}

/** One day's page: hours slept and a payout from its words, the feelings of the plan before the open. */
export function dayFacts(record: Entry | undefined, config: JournalConfig): DayFacts {
  if (!record || record.deletedAt !== null || record.data.kind !== 'day') return NO_DAY
  const held = known.get(record)
  if (held && held.config === config) return held.facts
  const plan = record.data.dayNotes?.morning ?? ''
  const feelings = plan.trim() ? feelingsOf(plan, config) : []
  const sleep = sleptOn(record)
  const facts: DayFacts = { ...(sleep === undefined ? {} : { sleep }), feelings, payout: payoutOf(wordsOf(record)) }
  known.set(record, { config, facts })
  return facts
}

/** The texts that hold words, a blank line between them. */
const joined = (...texts: string[]): string =>
  texts
    .filter((text) => text.trim() !== '')
    .join('\n\n')

/** Two pages of one date read as one, by pair: the same pair always gives the same object, so `dayFacts` keeps its answer. */
const pairs = new WeakMap<Entry, WeakMap<Entry, Entry>>()

/**
 * The Eval and the Funded page of one date (trades/store.ts keeps them apart, by calendar) read as
 * one page for Q: his words about the day and both plans, a blank line between them. Read only,
 * never stored. Ordered by id, so it is the same whichever comes first. It last changed when the
 * page that says his hours of sleep did (the later of the two when both say them, or neither):
 * what an hour he gave in an earlier check-in is weighed by (report.ts `sleepCounts`), so words he
 * put on the other calendar's page since never make an old answer look like his later word.
 */
function bothPages(a: Entry, b: Entry): Entry {
  const [first, second] = a.id < b.id ? [a, b] : [b, a]
  let byFirst = pairs.get(first)
  if (!byFirst) {
    byFirst = new WeakMap()
    pairs.set(first, byFirst)
  }
  const held = byFirst.get(second)
  if (held) return held
  const saying = [first, second].filter((record) => sleptOn(record) !== undefined)
  const page: Entry = {
    ...first,
    updatedAt: Math.max(...(saying.length ? saying : [first, second]).map((record) => record.updatedAt)),
    data: {
      ...first.data,
      rawText: joined(first.data.rawText, second.data.rawText),
      dayNotes: { morning: joined(first.data.dayNotes?.morning ?? '', second.data.dayNotes?.morning ?? ''), writeUps: first.data.dayNotes?.writeUps ?? [] }
    }
  }
  byFirst.set(second, page)
  return page
}

/**
 * The calendar's day pages by their day: the journal store keeps them apart from its entries
 * (trades/store.ts `days`); any among `entries` count too. A date with a page in each calendar
 * (Eval | Funded) is read as one: Q reads both calendars, and his sleep, feelings or a payout
 * said on either page are his that day.
 */
export function dayRecordsOf(entries: readonly Entry[], days: Readonly<Record<string, Entry>> = {}): Map<string, Entry> {
  const found = new Map<string, Entry>()
  for (const entry of [...entries, ...Object.values(days)]) {
    if (entry.deletedAt !== null || entry.data.kind !== 'day' || entry.data.draft) continue
    const held = found.get(entry.data.day)
    found.set(entry.data.day, held && held.id !== entry.id ? bothPages(held, entry) : entry)
  }
  return found
}
