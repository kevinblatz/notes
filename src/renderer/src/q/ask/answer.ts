/**
 * `answerTo(ask, of)`: what Q says to a question it has read (read.ts). One table: every want has its answer
 * and the slots that answer goes by, and here alone is decided whether it may be given:
 *
 *   a word he typed was missed   where a slot stands ("on flurbs"): no figures at all, and which word it was;
 *                                anywhere else: which word, then the answer without it, and said so
 *   a slot the answer cannot use the answer is not given: "I can’t answer that by the chart yet."
 *   nothing was understood       one plain line, never another answer and never a menu
 */
import { averaged, compared, counted, dayByDay, heldFor, ranked, record, sized, top } from './figures'
import { dayName } from '@shared/timeWindow'
import type { DayKey } from '@shared/trades/types'
import { between, clocked, endings, gaveBack, habits, lastDay, listedOf, oneTrade, recapped } from './days'
import { readsAsked } from '../notes/ask'
import { levelOf, memoryOf, quoteOf, readsOf, RULE_TOLD, ruleFor, tellsRule, rulesOf, seenOf } from './kept'
import { byNotes } from './byNotes'
import { daysAround } from './follow'
import type { Of } from './of'
import { onePass, passesOf } from './passes'
import { capital, clockWords, count, dayWords, letGo, listed, say } from './say'
import { slotName } from './scope'
import { goodOf } from './good'
import { accountOf, actOf, chatOf, defineOf, feelingOf, futureOf, shouldOf } from './talk'
import { filled, FILTER_SLOTS, isSet, type Answer, type Ask, type Slot, type Want } from './types'
import { whatIfOf } from './whatIf'
import { aboutHim, whyOf } from './why'

export interface Way {
  to: (ask: Ask, of: Of) => Answer | null | Promise<Answer | null>
  /** The slots it goes by. One he filled that is not here stops it. */
  uses: ReadonlySet<Slot>
}
const way = (to: Way['to'], ...uses: Slot[]): Way => ({ to, uses: new Set(uses) })
/** Every slot of a trade: it is counted through trades.ts `pick`, which has a check for each. */
const TRADES: Slot[] = [...FILTER_SLOTS, 'last']
/** What a setup he let go has of them: no result, no size, no place in the day. */
const IDEAS = TRADES.filter((slot) => !['order', 'nth', 'onward', 'outcome', 'size', 'sleep', 'ended', 'held'].includes(slot))
/** What a whole day of his has: how many trades there were is told of no part of them. */
const DAYS = TRADES.filter((slot) => !['order', 'nth', 'onward', 'outcome', 'ended', 'held', 'size', 'last'].includes(slot))
/** No figure of his trades is in it, so nothing can be left out of it. */
const TALK: Slot[] = [...TRADES, 'trade', 'measure', 'versus', 'axis', 'unit', 'about', 'on', 'rule']

export const WAYS: Readonly<Record<Want, Way>> = {
  record: way(record, ...TRADES, 'measure'),
  recap: way(recapped, ...TRADES),
  count: way(counted, ...TRADES, 'measure', 'axis', 'unit'),
  best: way(ranked, ...TRADES, 'axis'),
  worst: way(ranked, ...TRADES, 'axis'),
  compare: way(compared, ...TRADES, 'versus'),
  biggest: way(top, ...TRADES, 'measure', 'unit'),
  average: way(averaged, ...TRADES, 'measure', 'unit', 'versus'),
  hold: way(heldFor, ...TRADES, 'versus'),
  size: way(sized, ...TRADES),
  giveback: way(gaveBack, ...FILTER_SLOTS),
  habits: way(habits, ...DAYS),
  why: way(whyOf, ...TRADES, 'axis'),
  good: way(goodOf, 'days', 'book'),
  me: way(aboutHim, 'book'),
  passes: way(passesOf, ...IDEAS, 'measure', 'versus', 'axis', 'about'),
  rules: way(rulesOf, ...TRADES, 'trade', 'about'),
  quote: way(quoteOf, 'days', 'clock', 'trade', 'on', 'unit', 'measure', 'about'),
  seen: way(seenOf, 'days', 'clock', 'about', 'tags', 'without', 'tf', 'market', 'side'),
  level: way(levelOf, 'days', 'tags', 'tf'),
  whatIf: way(whatIfOf, ...TRADES, 'rule'),
  memory: way(memoryOf, 'about'),
  define: way(defineOf, ...TALK),
  should: way(shouldOf, ...TALK),
  future: way(futureOf, ...TALK),
  feeling: way(feelingOf, ...TALK),
  account: way(accountOf, ...TALK),
  act: way(actOf, ...TALK),
  chat: way((_ask, of) => chatOf(of.asked), ...TALK)
}
/** The same want, asked of one trade, of its end, of the clock, or between two times. */
const ONE = way(oneTrade, ...TRADES, 'trade', 'measure', 'axis')
const ONE_PASS = way(onePass, ...TRADES, 'trade', 'measure', 'about')
/** "Which setup has the best win rate": by how many won, and only then. */
const BY_RATE = way(ranked, ...TRADES, 'axis', 'measure')
const RATES = way(compared, ...TRADES, 'versus', 'measure')
const LAST_DAY = way(lastDay, ...TRADES, 'unit')
/** "Do I chase after a loss": how many of those he tagged so. */
const TAGGED = way(habits, ...TRADES)
/** How often some of them won: "won" cannot leave any out of it. */
const RATE = way(record, ...TRADES.filter((slot) => slot !== 'outcome'), 'measure')
const LONGEST = way(heldFor, ...TRADES, 'versus', 'measure')
const LARGEST = way(sized, ...TRADES, 'measure')
const LISTED = way(listedOf, ...TRADES)
const EACH_ONE = way(dayByDay, ...TRADES, 'unit')
const ENDED = way(endings, ...TRADES, 'trade', 'measure')
const CLOCKED = way(clocked, ...TRADES, 'measure', 'unit')
const BETWEEN = way(between, 'days', 'clock', 'unit')

export function wayOf(ask: Ask): Way {
  const { want, measure } = ask
  if (want === 'record' || want === 'recap' || want === 'count') {
    if (measure === 'ended') return ENDED
    if (measure === 'when') return CLOCKED
    if (ask.trade) return ONE
    if (ask.unit === 'day' && ask.outcome && ask.last === 1) return LAST_DAY
    // "Were my last 5 all losers": how many of them.
    if (ask.outcome && (ask.among || (want === 'record' && !ask.lists && ask.last === null)) && !measure && !ask.versus && !ask.axis && ask.unit === 'trade') return WAYS.count
    // "What was my last trade" is about that one, however he asks to see it.
    if (ask.lists && !measure && !ask.versus && !(ask.last !== null && Math.abs(ask.last) === 1 && ask.unit === 'trade')) return ask.unit === 'day' ? EACH_ONE : LISTED
    if (measure === 'rate' && ask.unit === 'trade' && !ask.versus && !ask.axis) return RATE
  }
  if (want === 'habits' && ((ask.mistake && ask.mistake !== 'overtraded') || ask.state)) return TAGGED
  if (measure === 'most' || measure === 'least') {
    if (want === 'hold') return LONGEST
    if (want === 'size') return LARGEST
  }
  // "How long was I in the 9:26", "why was the 9:48 a loser", "why did I let the 10:06 go": that one alone.
  if (ask.trade && (want === 'hold' || want === 'size' || want === 'why')) return ONE
  if (ask.trade && want === 'passes') return ONE_PASS
  if ((want === 'best' || want === 'worst') && measure === 'rate' && !ask.versus) return BY_RATE
  if ((want === 'record' || want === 'recap') && ask.last !== null && Math.abs(ask.last) === 1 && (!measure || measure === 'fees' || measure === 'points')) return ONE
  // "What happened between 9 and 10": what he wrote, traded and decided then. "How was 9 to 10" is how it went.
  if (want === 'recap' && ask.happened && ask.clock && (ask.days ? ask.days.from === ask.days.to : false) && filled(ask).every((slot) => BETWEEN.uses.has(slot))) return BETWEEN
  // "What did I write between 9:30 and 10:15": that stretch of the day, with what he wrote in it.
  if (want === 'quote' && ask.clock && ask.clock.to - ask.clock.from <= 180 && !ask.about.length && !ask.on && !ask.trade && !measure && (!ask.days || ask.days.from === ask.days.to)) return BETWEEN
  // "What stands out on Fridays": his Fridays, as they went.
  if (want === 'me' && filled(ask).some((slot) => slot !== 'book')) return WAYS.record
  // A side of his own trades against another is one question, whatever the verb.
  if (ask.versus && (want === 'record' || want === 'recap' || want === 'count' || want === 'best' || want === 'worst' || want === 'why')) return measure === 'rate' ? RATES : WAYS.compare
  if (want === 'compare' && measure === 'rate') return RATES
  return WAYS[want]
}

const LOOK = 'Name a day, a setup or a trade and I’ll look.'
/** Nothing in his words that Q knows. */
export const NOT_GOT = `I didn’t get that one. ${LOOK}`
/** The words Q did not get, as he typed them: those that stood together stay together, and two are enough to name. */
function phrases(missed: readonly string[], asked: string): string {
  const out: string[] = []
  const typed = asked.split(/\s+/).map((word) => word.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, ''))
  let last = -2
  for (const word of missed) {
    const at = typed.findIndex((other, n) => n > last && other.toLowerCase() === word.toLowerCase())
    if (at >= 0 && at === last + 1 && out.length) out[out.length - 1] += ` ${typed[at]}`
    else out.push(word)
    last = at >= 0 ? at : -2
  }
  return listed(out.slice(0, 2).map((words) => `“${words}”`))
}

/** These figures say nothing of which side does better: each side has its own. */
const EACH_SIDE: ReadonlySet<Want> = new Set(['average', 'hold', 'size', 'biggest', 'count'])
/**
 * The question for each of two sides, each with a line of its own: Eval beside Funded, in its own dollars and
 * never the two added up; "my average winner on longs or shorts"; "my best setup this week and last week".
 */
function eachSide(ask: Ask): Ask[] | null {
  if (!ask.versus) return null
  // Points, fees, an average, the last one, whole days: nothing that says which of the two does better.
  const apart = ask.axis || ask.unit !== 'trade' || (ask.measure && ask.measure !== 'rate') || (ask.last !== null && Math.abs(ask.last) === 1)
  if (!ask.versus[0].book && (ask.versus[0].outcome || !(EACH_SIDE.has(ask.want) || (apart && /^(?:best|worst|count|record|recap|compare|biggest|why)$/.test(ask.want))))) return null
  return ask.versus.map((side) => ({ ...ask, ...side, versus: null, want: ask.want === 'compare' ? 'record' : ask.want }))
}
async function toEach(ask: Ask, from: (ask: Ask) => Of): Promise<Answer | null> {
  const each = eachSide(ask)
  if (!each) return byNotes(ask, from(ask)) ?? wayOf(ask).to(ask, from(ask))
  const lines: string[] = []
  // What only his notes tell is on neither calendar: said once, never on both sides.
  const byBook = ask.versus![0].book != null
  for (const own of each) {
    const of = from(own)
    const answer = await wayOf(own).to(own, byBook ? { ...of, passed: of.passed.filter(({ note }) => !note), wrote: [] } : of)
    if (answer) lines.push(answer.text)
  }
  const apart = byBook && ask.want === 'passes' ? letGo({ ...ask, versus: null }, from({ ...ask, versus: null })).filter(({ note }) => note).length : 0
  if (apart) lines.push(`${count(apart, 'more setup')} you let go ${apart === 1 ? 'is' : 'are'} in your notes, on neither calendar.`)
  return lines.length ? { text: [...new Set(lines)].join('\n') } : null
}

/** "It" with no trade before it, or one that is no longer there. */
const WHICH = 'I don’t know which one you mean. Say its time and I’ll look.'

/** One day as an answer names it. */
const labelOf = (day: DayKey, of: Of): string => (dayWords(day, of) === 'today' ? 'today' : dayName(day))

/** The question about that one trade, or what Q says when there is none. */
function pointedAt(asked: Ask, id: string | null, of: Of): Ask | string {
  const passed = of.passed.some((pass) => pass.id === id)
  const rows: ReadonlyArray<{ id: string }> = passed ? of.passed : of.taken
  const at = rows.findIndex((row) => row.id === id)
  const { step = 0, ...trade } = asked.trade ?? {}
  if (id === null || (at < 0 && (step || ![...of.told, ...of.wrote].some((one) => one.id === id)))) return WHICH
  const row = step ? rows[at + step] : { id }
  if (!row) return `That’s the ${step < 0 ? 'first' : 'last'} one I have.`
  // A setup he let go has why he did, and no result: only what he wrote around it is asked the same way.
  return { ...asked, trade: { ...trade, id: row.id }, ...(passed && asked.want !== 'quote' ? { want: 'passes' as const, taken: 'passed' as const } : {}) }
}

/** "What did I trade that day", "how much did it make": with what the answer before it named, or null when it named none. */
function placed(ask: Ask, first: Answer | undefined, of: Of): Ask | null {
  const named = first?.names ?? (first ? null : of.named) ?? null
  if (ask.back === 'it') return named ? { ...ask, ...Object.fromEntries(Object.entries(named).filter(([slot]) => !isSet(ask[slot as keyof Ask]))), back: null } : null
  const id = first ? first.entry : of.it
  if (ask.back === 'after') {
    // "What did I do after that": from that trade on, the same day.
    const it = of.taken.find((row) => row.id === id) ?? of.passed.find((pass) => pass.id === id)
    if (!it || it.minute === null) return null
    return { ...ask, back: null, days: { from: it.day, to: it.day, label: labelOf(it.day, of) }, clock: { from: it.minute + 1, to: 1440, label: `after the ${clockWords(it.minute)}` } }
  }
  const day = named?.days ? null : (of.taken.find((row) => row.id === id) ?? of.passed.find((pass) => pass.id === id))?.day
  const days = named?.days ?? (day ? { from: day, to: day, label: labelOf(day, of) } : null)
  const around = days && daysAround(days, ask.back!)
  return around ? { ...ask, days: around, back: null } : null
}

/** What Behavior can tell and no figure of his trades can: how his call of direction went, and what came after. */
const ON_BEHAVIOR = /^(?:bias|calls|stopped|afterExit|afterWins|reentry|frequency|payout)$/
/** Another page answers it, with a door to it (research/answers.ts): What if, on his candles, or Behavior. */
async function onPage(ask: Ask, of: Of): Promise<boolean> {
  if (ask.want === 'whatIf') return (await import('../scenarios/answer')).isPriceScenario(of.asked)
  if (!ask.missed.length && !ask.problem) return false
  const { isBehaviorQuestion, topicOf } = await import('../behavior/questions')
  return isBehaviorQuestion(of.asked) && ON_BEHAVIOR.test(topicOf(of.asked) ?? '')
}

async function one(question: Ask, from: (ask: Ask) => Of, first?: Answer): Promise<Answer> {
  const of = from(question)
  if (!first && !question.then && tellsRule(of.asked)) return { text: RULE_TOLD }
  const asked = question.back ? placed(question, first, of) : question
  if (!asked) return { text: question.back === 'after' ? WHICH : question.back === 'it' ? 'I don’t know which one you mean. Name it and I’ll look.' : `I don’t know which ${question.back} you mean. Name it and I’ll look.` }
  // "How long did I hold it": the trade the first half of his question named, else the one of Q's last answer.
  const about = asked.its ? pointedAt(asked, first?.entry ?? of.it ?? null, of) : asked
  if (typeof about === 'string') return { text: asked.missed.length ? `I didn’t get ${phrases(asked.missed, of.asked)}. Say it another way and I’ll look.` : about }
  // "Should I trade the open drive": a word of one of his rules is one Q can go by.
  const ask = /^(?:rules|should)$/.test(about.want) ? { ...about, missed: about.missed.filter((word) => !ruleFor([word], of)) } : about
  // A read he names or tells, or "this" in the note he has open: what his notes have of it (notes/answers.ts).
  if ((ask.lost || ask.missed.length > 0 || ask.want === 'seen' || ask.want === 'quote') && !ask.on && readsAsked(of.asked)) {
    const reads = await readsOf(of)
    // What he wrote about something is looked for in every line of his, not in his market reads alone.
    if (reads && (ask.want !== 'quote' || ask.missed.length > 0 || reads.reads?.items.length)) return reads
  }
  if (await onPage(ask, of)) return { text: ask.problem ?? NOT_GOT, lost: true }
  if (ask.problem) return { text: ask.problem }
  if (ask.lost) return chatOf(of.asked) ?? { text: ask.missed.length ? `I didn’t get ${phrases(ask.missed, of.asked)}. ${LOOK}` : NOT_GOT, lost: true }
  if (ask.missed.length && ask.stops) return { text: `I didn’t get ${phrases(ask.missed, of.asked)}. Say it another way and I’ll look.` }
  const asks = eachSide(ask)?.[0] ?? ask
  const { uses } = wayOf(asks)
  const left = filled(asks).filter((slot) => !uses.has(slot))
  if (left.length) return { text: `I can’t answer that by ${slotName(left[0]!)} yet.` }
  const answer = (await toEach(ask, from)) ?? { text: NOT_GOT, lost: true }
  if (!ask.missed.length || answer.lost) return answer
  return { ...answer, text: say(`I didn’t get ${phrases(ask.missed, of.asked)}. Without it:`, answer.text) }
}

/** The second half asks what the first has told: how many they were, or how many won. */
function told(first: Ask, second: Ask): boolean {
  const plain = (ask: Ask): boolean => ask.unit === 'trade' && !ask.trade && !ask.versus && !ask.axis && (ask.measure === null || ask.measure === 'rate') && !ask.missed.length
  if (!plain(first) || !plain(second) || !/^(?:record|recap|count)$/.test(first.want) || !/^(?:record|count)$/.test(second.want) || (second.outcome !== null && second.outcome !== 'win')) return false
  return FILTER_SLOTS.every((slot) => slot === 'outcome' || JSON.stringify(first[slot]) === JSON.stringify(second[slot]))
}

/** `from`: what each question of the line is asked of. */
export async function answerTo(ask: Ask, from: (ask: Ask) => Of): Promise<Answer> {
  const first = await one(ask, from)
  let all = first
  let [before, last] = [ask, first]
  for (let next = ask.then; next; next = next.then) {
    const answer = await one(next, from, last)
    // Two questions with one answer hear it once.
    if (!all.text.split('\n').includes(answer.text) && !told(before, next)) {
      // "How was today and which ones did I let go": the setups he let go stand in the second line alone.
      const head = next.want === 'passes' && !answer.lost ? all.text.replace(/ ?Passed on [^.]*\.(?=\s|$)/, '').trim() : all.text
      // "It" and "that day" stand for what was named last.
      const { lost, ...both } = { ...answer, ...all, ...(answer.entry ? { entry: answer.entry } : {}), ...(answer.names ? { names: answer.names } : {}), text: `${head}\n${capital(answer.text)}` }
      all = lost && answer.lost ? { ...both, lost } : both
    }
    ;[before, last] = [next, { ...answer, entry: answer.entry ?? last.entry, names: answer.names ?? last.names }]
  }
  return all
}
