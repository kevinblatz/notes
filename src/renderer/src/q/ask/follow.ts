/**
 * A question after another one: what it points at, and what it keeps of the one before.
 *
 *   "how long did I hold it"    the one trade Q named last (`its`; which one it is answer.ts looks up)
 *   "and the one before that"   the trade next to it (`step`)
 *   "how many of those won"     the trades, the days or the setups he asked about just before
 *   "and just the shorts"       the same question, with the side changed
 *
 * "It" with nothing to stand for gets that said, never another trade in its place.
 */
import { dayName } from '@shared/timeWindow'
import { addDays, mondayOf, weekdayOf } from '@shared/trades/time'
import { BREAK, short, type Line } from './line'
import type { Found } from './slots'
import { EMPTY, FILTER_SLOTS, isSet, type Ask, type Filters, type Want } from './types'
import { ITS_HOURS } from './want'
import { lastSession, type Days } from './when'
import { OF, SHORT, SMALL, unknown } from './words'

/** Wants that look for words, not numbers: what is left over is what he looks for. */
export const LOOKS_FOR: ReadonlySet<Want> = new Set(['quote', 'seen', 'rules', 'passes', 'should'])
/** "What about …", "and just the …": it goes on with the question before it. */
export const FOLLOWS = /^(?:(?:ok|and|so|now|but|yeah|cool|nice|hmm|alright|well|damn) )*(?:what about|how about|how is about|and|just|only|same (?:thing |question |one )?(?:for|on|with|but|in)|now (?:just|only)|or|versus|with|without|on|in|for|then|also|but|the (?:next )?(?:week|day|month|session)(?: before| after|$))\b/
/** A question of its own, however small its words: "have I had a red day this week". */
const OWN = /^(?:(?:ok|and|so|but|hey|yo|q) )*(?:have|has|had|did|do|does|how|what|which|when|where|who|why|am|is|are|was|were|can|could|should|would|will)\b/
/** "Which one", "how many was that": it points at the question before it. */
const POINTS = /\b(?:that|those|this|these|it|they|them|ones?)\b/
/** "Show me my trades from last Friday", "show me my losers this month": all of them, whatever he asked before it. */
const ALL_MINE = /^(?:(?:ok|and|so|now|q) )*(?:show me|give me|pull up|list) (?:all )?(?:of )?my \w+/
/** Nothing in it but what a slot took and small words: "just the ifvgs", "on the 5m", "tuesday". */
const bareSlots = (line: Line): boolean => (!OWN.test(line.words) || (POINTS.test(line.text) && !IDLE_IT.test(line.words))) && short(line.text).split(' ').every((word) => /^[A-Z]$/.test(word) || word === BREAK || SMALL.has(word) || /^(?:only|just|same|ones?)$/.test(word))

/** "The last time I was scared", "last time I took a short": the one there was, whatever he asked before it. */
const LAST_TIME = /^(?:(?:ok|and|so|but|hey|q) )*(?:the )?(?:last|first) time\b/
/** "Any London low sweeps" after a question about his rules or his notes: those answers have no trades for it to be some of. */
const ANY = /^(?:(?:ok|and|so|but|hey|q) )*any\b/
const OF_NO_TRADES: ReadonlySet<Want> = new Set(['rules', 'seen', 'level', 'memory', 'define', 'should', 'whatIf', 'account', 'act', 'feeling', 'future', 'chat', 'good', 'me'])
/** A question that needs nothing of the one before it, however small its words. */
export const byItself = (line: Line, before: Ask): boolean => !POINTS.test(line.text) && (LAST_TIME.test(line.words) || (ANY.test(line.words) && (OF_NO_TRADES.has(before.want) || (before.want === 'quote' && /\bT/.test(line.text)))))

// ---------------------------------------------------------------- what it points at

const LEAD = String.raw`^(?:(?:and|so|ok|but|q|hey|yeah|cool|nice|hmm|well|damn|wait) )*`
const whole = (...ways: string[]): RegExp => new RegExp(`${LEAD}(?:${ways.join('|')})$`)

/** "How long did I hold it", "was that one a short". */
const IT = /\b(?:it|(?:that|this) (?:one|trade|short|long|entry|win|winner|loss|loser|fill|scalp)|the trade)\b/
/** The "it" that stands for nothing: "how is it going", "is it worth trading lunch", "I lost it", "it feels like". */
const IDLE_IT = /\b(?:how|where) (?:is|was|did|does) it (?:going|looking|go (?:D|today|yesterday|this|last))|\b(?:is|was|would) it (?:be |ever |even |just )?(?:worth|too|smart|dumb|stupid|good|bad|ok|okay|better|worse|safe|normal|possible|time|me|just me|the|because|that|always|usually)\b|\b(?:what|which) (?:time|day|month) is it\b|\b(?:make|makes|made|worth|call|called|get|got|lose|losing|lost|give|giving|gave|keep|kept|cut|let|figure|kill(?:ing|ed)?|crush(?:ing|ed)?|hate|love|like|think|feel|say|said|see|told|tell|write|wrote|put|remember|mean|means|work|works|seem|seems|look|looks) it (?:back|together|up|a day|real|on|out|off|go|run|down|that|like)\b|\bit (?:is|was) (?:a )?(?:rough|bad|good|slow|great|weird|wild|chop|choppy)\b|(?<!\b(?:did|does|do) )\bit (?:feels?|seems?|looks?|sounds?|matters?|makes?|helps?|pays?|always|usually|just)\b|\b(?:did|does|do) it (?:feel|seem|look|sound|matter|help)\b/
/** It can be nothing but one trade of his, whatever came before. */
const ONLY_ONE = new RegExp([
  String.raw`\b(?:hold|held|holding|in|exit|exited|close|closed|cover|covered|enter|entered|take|taken|took|sell|sold|chase|chased|size (?:was|on|of)|setup (?:was|is)|big was|long was) (?:it|that one|that trade)\b(?! (?:up|down|out|off|together|back))`,
  String.raw`\bdid (?:it|that one|that trade) (?:hit|win|lose|run)\b`,
  String.raw`\bhow did (?:that|this) (?:one|trade|long|short) (?:go|do|end|end up|turn out|work out)\b`,
  String.raw`\bwas (?:it|that)(?: one| trade)? (?:an? )?(?:short|long|buy|sell)\b`,
  String.raw`\b(?:was|were) that one\b|\bthat trade\b|\bwas (?:it|that) (?:an? |my )?(?:\w+ )?trade\b`,
  String.raw`\bwhy did i (?:take|enter|get in|buy|sell|short|hold|close|exit) that\b`,
  String.raw`\b(?:thinking|feeling|write|wrote|said|say|head|mood|mindset)\b.* (?:before|after|around) it$`
].join('|'))
/** "Where was my stop", with no trade named: of one trade too. */
const ITS_STOP = whole(String.raw`(?:what|where) (?:was|is) (?:my |the )?(?:stop|target|sl|tp)(?: (?:on|at|for|loss))?`)
/** Questions with no name in them, about what has just been told: "what size", "how did I feel", "did I follow the plan". */
const BARE = whole(
  String.raw`(?:what size|how (?:big|long)|(?:what|which) (?:setup|model|calendar|account|time|market|side)|how many (?:points|contracts|micros|minis|handles|ticks)|how much|what r)(?: (?:was|on|for|of|with|at))?`,
  String.raw`(?:what|when|where|how) (?:was|were) (?:i (?:thinking|feeling)|(?:the|my) (?:setup|r|size|head|mood|mindset|entry|exit|fill|fees?|points))`,
  String.raw`how much (?:was|were|is|of (?:that|it) (?:was|is)) (?:the |in |from |my )?(?:fees?|commissions?)`,
  String.raw`(?:when|how|why|where) did i (?:enter|exit|close|cover|get (?:in|out))`,
  String.raw`how long (?:did|was|were) i (?:hold|held|holding|in)(?: (?:it|that|them|in|for))?`,
  String.raw`(?:did|have) i (?:follow|keep to|stick to|break|respect) (?:my |the )?(?:rules?|plan)|(?:was|were|is) (?:it|that|they) (?:in|within|inside|by|against|outside)(?: of)? (?:my |the )?(?:rules?|plan|playbook)`
)
/** The same with a slot in it, which says no trade apart: "did I chase", "was I scared", "did I get stopped". */
const BARE_SLOT = whole('(?:was|did|were) i (?:get |feel |feeling |really |even |just )*[EXPY](?: or not)?', '(?:did )?Y', '(?:did|was|were) (?:it|that|they) (?:an? |all |my )?[EXPYG]')
/** "Was that a good trade", "was it dumb": his call, and what he tagged on it. */
const JUDGED = whole(String.raw`(?:was|is|were) (?:it|that|this)(?: one| trade)? (?:an? |the |my |really |even |just |worth )*(?:good|bad|smart|dumb|stupid|worth|right|wrong|mistake|ok|okay|fine|clean|solid|valid|legit|decent|shit|terrible|luck|lucky|unlucky|chase|revenge|it)(?: (?:trade|one|idea|entry|call|it|setup|exit|move|play|day|week|month|session))*`)
/** "How many of those won", "were they longs", "which one was the best": of what he asked about just before. */
const THEM = new RegExp(String.raw`\b(?:of (?:those|them|these)|those|these|them|they)\b|${LEAD}(?:how many (?:were|are|won|lost|worked|hit|had)|which (?:ones?|of them|trade) (?:was|were|is|are|did|won|lost|hurt|made|cost)|what (?:is|was) the (?:pnl|r|total|net|gross)$)|\bhow (?:much|many \w+) (?:was|is) that\b`)
/** "What's my win rate", "what is my profit factor": all of his, whatever he asked before it. */
const HIS_RATE = whole(String.raw`what (?:is|was) my (?:win ?rate|hit rate|average|avg|profit factor)`)
/** "Which day was best" after his week: a day of that week. */
const WHICH_DAY = /^(?:(?:and|so|ok|but) )*which day (?:was|is) (?:the |my )?(?:best|worst)$/
/** "What's the win rate": of them too, and never of one trade. */
const THEIR_RATE = whole(String.raw`(?:what (?:is|was) )?(?:the |my )?(?:win ?rate|hit rate|rate|average|avg|profit factor)(?: (?:on|of|for|with) (?:those|them|these|that|it|this))?`)
const BARE_WHY = whole(String.raw`(?:why|how come)(?: (?:is that|not|did it|was it|was that|did that|did i))?(?: (?:lose|win|work|fail|a loser|a winner|a loss|a win))?`)
/** "What about the one before that", "and the next one". */
export const NEXT_TO = new RegExp(String.raw`${LEAD}(?:(?:what about|how about|how (?:was|is|about|did)|show me|what was|give me) )*(?:the )?(?:(?:one|trade) (?:right |just )*(before|after)(?: (?:that|it|this)(?: one)?)?|(next|previous|prior) (?:one|trade))(?: (?:go|do|end))?$`)
/** The wants "it" can be asked with; the rest of them are how that trade went. */
const KEEPS: ReadonlySet<Want> = new Set(['hold', 'size', 'why', 'quote', 'rules', 'passes'])
const NOT_OF_ONE: ReadonlySet<Want> = new Set(['level', 'define', 'seen', 'future', 'feeling', 'act', 'memory', 'account', 'whatIf', 'good', 'me'])
/** His question before it was about one trade. */
const namesOne = (ask: Ask): boolean => ask.trade !== null || (ask.order === 'first' && ask.unit === 'trade' && ask.days !== null && ask.days.from === ask.days.to) || (ask.last !== null && Math.abs(ask.last) === 1) || (ask.want === 'biggest' && ask.unit === 'trade' && !ask.measure)

/** "What did I trade that day": one Q's answer named, when he named none. */
const THAT_STRETCH = /\bthat (?:trading |whole |same )?(day|week|month|session)\b/
/** "The rest of the day", "what did I do after that": from the trade Q named on. */
const AFTER_IT = /\bafter (?:it|that|that one|that trade|the trade)\b(?! (?:day|week|month|session))|\brest of (?:the|that) day\b/
/** "The first hour against the rest of the day": the other side of the hour, and nothing after a trade. */
const REST = /\brest of (?:the|that) day\b/
/** Said about his notes: "what did I note after it" is what he wrote right after that trade. */
const WROTE = /\b(?:write|wrote|writing|say|said|note|noted|notes|thinking|feeling)\b/
/** "Is it better on longs": of the setup that leads. */
const IS_IT = /\b(?:is|was) it (?:any )?(?:better|worse|good|bad) (?:on|with|at|in|after|before|for|when)\b/
/** "How many times", "what's the win rate", "how much did it make": of the setup or the hour that leads. */
const OF_LEADER = whole(String.raw`how (?:many|often) (?:times|trades)(?: (?:was|is) (?:that|it))?|how many`)

/** "Which one was better" after one stretch or one kind of trade: there are no two to tell apart, so Q asks which. */
const BETTER = /\bwhich (?:one|of (?:them|the two|those)) (?:was|is|were|did|went|looks?) (?:better|worse)\b/
const OF_ONE_KIND: ReadonlySet<Want> = new Set(['record', 'recap', 'count'])

export interface Points {
  /** What Q's answer named, when that is no trade: his best setup, the day that made the most. */
  back: Ask['back']
  /** One trade: the one Q named. */
  its: boolean
  /** The ones he asked about just before. */
  them: boolean
  /** "Why", and nothing else. */
  why: boolean
  /** "Was that a good trade", "was that a bad week". */
  judged: 'one' | 'days' | null
  step: -1 | 1 | null
  /** It keeps what the question before it named. */
  follows: boolean
}

/**
 * `named`: Q's last answer named one trade. `tail`: the second half of one question, which goes on with the
 * first: "… and my average winner"; `second`: the second question of one line, which has the first to point at.
 */
export function pointing(line: Line, found: Found, previous: Ask | null, { named, tail, second }: { named: boolean; tail: boolean; second: boolean }): Points {
  const words = line.words
  const text = short(line.text)
  const theirs = THEIR_RATE.test(words) && !HIS_RATE.test(words)
  const free = !found.trade && found.last === null && !found.days.length
  const known = named && !tail && !second ? true : previous !== null && namesOne(previous)
  const stretch = found.days.length || found.last !== null ? undefined : THAT_STRETCH.exec(words)?.[1]
  // "How much did it make" after "which setup is my best": of that setup, whichever Q named.
  const leader = previous !== null && !named && (previous.want === 'best' || previous.want === 'worst') && !found.trade && !NEXT_TO.test(words) && !/^(?:(?:and|so|ok|but) )*(?:the )?(?:best|worst)\b/.test(words) && ((IT.test(words) && (!IDLE_IT.test(words) || IS_IT.test(words))) || THEM.test(words) || theirs || OF_LEADER.test(words) || BARE_WHY.test(words) || (BARE.test(words) && !/\b(?:thinking|feeling|head|mood|mindset)\b/.test(words)))
  // With no trade before it, answer.ts asks which one he means.
  const beside = REST.test(words) && (found.clocks.length > 0 || /\b(?:versus|than|or|against|compared?)\b/.test(words))
  const onward = (known || (previous?.order ?? null) === null) && free && AFTER_IT.test(words) && !beside && !WROTE.test(words)
  const back: Ask['back'] = onward ? 'after' : stretch ? (stretch === 'session' ? 'day' : (stretch as 'day' | 'week' | 'month')) : leader ? 'it' : null
  if (!tail && previous && !previous.versus && previous.unit === 'trade' && OF_ONE_KIND.has(previous.want) && BETTER.test(words)) return { its: false, them: false, back: 'it', why: false, judged: null, step: null, follows: false }
  if (back) return { its: false, them: false, back, why: BARE_WHY.test(words), judged: null, step: null, follows: false }
  const next = NEXT_TO.exec(words)
  const step = known && next ? (next[1] === 'before' || /^(?:previous|prior)$/.test(next[2] ?? '') ? -1 : 1) : null
  const ofDays = /\b(?:day|week|month|session)$/.test(words)
  const judged = JUDGED.test(words) ? (ofDays ? 'days' : 'one') : null
  const why = BARE_WHY.test(words)
  const bare = BARE.test(words) || BARE_SLOT.test(text) || judged !== null || why
  // "Does it matter if I trade after 11": a time or a day of its own is about more than one trade.
  const wide = line.pieces.some((piece) => /^[KCOHDB]$/.test(piece.mark)) && !new RegExp(`${LEAD}(?:was|is|were|did) (?:it|that|this)\\b`).test(words)
  // "When I was scared and took it anyway": the "it" of his own sentence.
  const clause = new RegExp(`${LEAD}(?:when|whenever|if|every time|each time|on the days|the times)\\b`).test(words)
  const one = (ONLY_ONE.test(words) && !line.pieces.some((piece) => /^[EXPT]$/.test(piece.mark))) || ITS_STOP.test(words)
  const its = free && !clause && ((IT.test(words) && !IDLE_IT.test(words) && !wide && known) || one || (known && judged !== 'days' && (bare ? !(why && previous?.want === 'passes' && !named) : step !== null || (previous !== null && namesOne(previous) && THEM.test(words)))))
  const alone = previous !== null && ((previous.last !== null && Math.abs(previous.last) === 1) || previous.trade !== null)
  // "What's OTE and how am I with it": what the first half names.
  const it = second && IT.test(words) && !IDLE_IT.test(words)
  const them = !its && previous !== null && !found.trade && found.last === null && (it || THEM.test(words) || bare || (ITS_HOURS.test(words) && !found.days.length) || (theirs && !alone && previous.want !== 'passes'))
  // "Which one is there more of", after two sides of his: one of the two.
  const either = previous?.versus != null && /\bwhich (?:one|side|of (?:them|the two|those))\b/.test(words)
  const ofStretch = !second && previous?.days != null && previous.days.from !== previous.days.to && OF_ONE_KIND.has(previous.want) && WHICH_DAY.test(words)
  return { its, them, back, why, judged, step, follows: previous !== null && (tail || them || either || ofStretch || FOLLOWS.test(words) || bareSlots(line)) && !(ALL_MINE.test(words) && found.days.length > 0 && !POINTS.test(words)) }
}

/** Makes it a question about that one trade; false when it is none ("what does it mean"). */
export function ofOne(ask: Ask, line: Line, want: Want, { why, step }: { why: boolean; step: -1 | 1 | null }): boolean {
  if (NOT_OF_ONE.has(want) || (want === 'should' && !why && !new RegExp(`${LEAD}(?:is|was|were) (?:it|that|this)\\b`).test(line.words))) return false
  const words = line.words
  // What he asks of it is no slot: its side, its market and how it ended are all in the answer.
  // "Was I scared" of a trade he took is what he tagged on it, and no setup he let go.
  const own: Want = step ? 'recap' : why || want === 'habits' || (want === 'passes' && ask.fear && BARE_SLOT.test(short(line.text).replace(/\bE\b/, 'P'))) ? 'why' : KEEPS.has(want) ? want : 'recap'
  const also: Ask['also'] = /\b(?:what|where) (?:was|is) (?:my |the )?(?:stop|target|sl|tp)\b/.test(words) ? 'stop' : ask.state || ask.mistake ? 'why' : ask.measure === 'ended' || ask.ended || /\b(?:target|stop|stopped|tp|sl)\b/.test(words) ? 'ended' : ask.measure === 'points' ? 'points' : ask.measure === 'fees' ? 'fees' : ask.order ? 'order' : ask.tags.length || /\b(?:setup|model)\b/.test(words) ? 'setup' : null
  const after = own === 'quote' && /\bafter(?: it| that)?$/.test(words)
  Object.assign(ask, EMPTY, { its: true, trade: { ...(step ? { step } : {}), ...(after ? { when: 'after' } : {}) }, also, want: own, measure: null, versus: null, axis: null, unit: 'trade', rule: null, on: null, taken: own === 'passes' ? 'passed' : null, about: [], missed: [...ask.missed, ...ask.about].filter(unknown), stops: false, lost: false })
  return true
}

/** The day, the week or the month some days of his lie in; null when they are of more than one. */
export function daysAround({ from, to, label }: Days, unit: 'day' | 'week' | 'month'): Days | null {
  if (unit === 'day') return from === to ? { from, to, label } : null
  const start = unit === 'week' ? mondayOf(from) : `${from.slice(0, 7)}-01`
  const end = unit === 'week' ? addDays(start, 6) : addDays(`${addDays(start, 31).slice(0, 7)}-01`, -1)
  if (to > end) return null
  if (from === start && to === end) return { from, to, label }
  return { from: start, to: end, label: unit === 'week' ? `the week of ${dayName(start).replace(/^[A-Z][a-z]{2} /, '')}` : new Date(`${start}T12:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }) }
}

/** "How was the rest of that week" after a question about Monday: from the day after it to the end of that week. */
export function restOf(days: Days, unit: 'week' | 'month'): Days | null {
  const around = daysAround(days, unit)
  return around && days.to < around.to ? { from: addDays(days.to, 1), to: around.to, label: `the rest of ${unit === 'week' ? 'that week' : around.label}` } : null
}

/** The stretch of days after one: the next session, the week after a week. */
function later(days: Days): Days {
  const next = addDays(days.to, 1)
  if (days.from === days.to) {
    const day = [0, 1, 2].map((n) => addDays(next, n)).find((one) => weekdayOf(one) % 6 !== 0)!
    return { from: day, to: day, label: dayName(day) }
  }
  if (days.from.endsWith('-01') && days.to.slice(0, 7) === days.from.slice(0, 7) && next.endsWith('-01')) return { from: next, to: addDays(`${addDays(next, 31).slice(0, 7)}-01`, -1), label: 'the month after' }
  if (mondayOf(days.from) === days.from && days.to <= addDays(days.from, 6)) return { from: addDays(days.from, 7), to: addDays(days.from, 13), label: 'the week after' }
  const span = Math.round((Date.parse(days.to) - Date.parse(days.from)) / 86_400_000) + 1
  return { from: next, to: addDays(days.to, span), label: `the ${span} days after` }
}

// ---------------------------------------------------------------- a question after another one

/** The stretch of days before one: the week before a week, the session before a day. */
function earlier(days: Days): Days {
  if (days.from === days.to) {
    const day = lastSession(addDays(days.from, -1))
    return { from: day, to: day, label: dayName(day) }
  }
  const before = addDays(days.from, -1)
  if (days.from.endsWith('-01') && days.to.slice(0, 7) === days.from.slice(0, 7)) return { from: `${before.slice(0, 7)}-01`, to: before, label: 'the month before' }
  if (mondayOf(days.from) === days.from && days.to <= addDays(days.from, 6)) return { from: addDays(days.from, -7), to: before, label: 'the week before' }
  const span = Math.round((Date.parse(days.to) - Date.parse(days.from)) / 86_400_000) + 1
  return { from: addDays(days.from, -span), to: before, label: `the ${span} days before` }
}

/** Wants that are asked of some of his trades: "how long did I hold" after "how did my last 20 go" is about those 20. */
const OF_SOME: ReadonlySet<Want> = new Set(['record', 'recap', 'count', 'best', 'worst', 'compare', 'biggest', 'average', 'hold', 'size', 'why', 'rules', 'habits'])

/** Answers with no result in them: "how did that go" after one of these is a question of its own. */
const WORDS_ONLY: ReadonlySet<Want> = new Set(['rules', 'quote', 'seen', 'level', 'hold', 'size', 'habits', 'giveback', 'memory', 'define', 'should', 'whatIf'])

const OF_AXIS: Readonly<Record<NonNullable<Ask['axis']>, keyof Filters>> = { setup: 'tags', clock: 'clock', weekday: 'weekday', side: 'side', market: 'market', order: 'order', book: 'book', mistake: 'mistake', state: 'state' }

/** Fills what this question leaves open from the one before it, and says which slots those were. */
export function carryOver(ask: Ask, before: Ask, line: Line, own: Want | null): Want {
  // "Without it": the tag before it, turned round.
  if (/\bwithout(?: it| that| one)?$/.test(line.words) && before.tags.length && !ask.without.length) {
    ask.without = [...before.tags]
    ask.tags = []
    ask.missed = ask.missed.filter((word) => word !== 'without')
    ask.stops = ask.missed.length > 0 && ask.stops
  }
  // "And the week before that": as long a stretch, right before the one he asked about.
  const beside = before.days && (!ask.days || /\bthe (?:week|month) (?:before|after)(?: (?:that|it))?$/.test(line.words)) ? /\b(before|after)(?: (?:that|it))?$|\b(next) (?:one|day|week|month|session)$/.exec(line.words) : null
  if (beside) {
    ask.days = beside[1] === 'before' ? earlier(before.days!) : later(before.days!)
    ask.missed = ask.missed.filter((word) => !/^(?:before|after|next)$/.test(word))
    ask.stops = ask.stops && ask.missed.length > 0
  }
  const named = FILTER_SLOTS.filter((slot) => isSet(ask[slot]))
  // "Why" after the setups he let go is why he let them go.
  if (own === 'why' && before.want === 'passes' && /^(?:(?:but|and|so|ok) )*why(?: (?:is that|not|though|did i|do i))*$/.test(line.words)) {
    ask.want = 'passes'
    ask.missed = []
    ask.stops = false
  }
  // "Did I keep to my rules today and how did that go": how those days went.
  const fresh = (own === 'recap' || own === 'record') && WORDS_ONLY.has(before.want) && /\bhow (?:did|do|does|is|are|was|were)\b/.test(line.words)
  // "What's the win rate" is a question of its own, asked of the same trades.
  // "What about breakers" after "which setup is my best": how those do, not the best of them.
  const axis = before.want === 'best' || before.want === 'worst' ? OF_AXIS[before.axis ?? 'setup'] : undefined
  const weak = !fresh && (own === null || (own === 'recap' && ask.measure !== 'when') || (own === 'record' && !(ask.measure === 'rate' && before.want === 'biggest')) || own === 'chat' || own === 'define' || own === 'feeling' || own === 'level')
  const day = own === 'recap' || (named.length === 1 && named[0] === 'days')
  if (weak) {
    ask.want = ask.lists && ALL_MINE.test(line.words) && before.want !== 'passes' ? 'record' : before.want === 'act' || before.want === 'feeling' ? (own ?? 'record') : axis && named.includes(axis) ? 'record' : before.want === 'recap' && !day ? 'record' : before.want
    if (before.want === 'compare' && before.versus) {
      const kind = Object.keys(before.versus[0])[0] as keyof Filters
      if (named.includes(kind) || (kind === 'without' && named.includes('tags'))) ask.want = 'record'
      else if (!ask.versus) ask.versus = before.versus
    } else if (before.want === 'compare' && named.length) ask.want = 'record'
  } else if (before.want === 'compare' && before.versus && !ask.versus && !ask.axis && OF_SOME.has(ask.want) && !named.some((slot) => slot in before.versus![0])) {
    // "How long do I hold them", "how many points" after "longs or shorts": of the one and of the other.
    ask.versus = before.versus
  } else if ((own === 'best' || own === 'worst') && before.want === 'biggest') {
    ask.want = 'biggest'
    ask.unit = before.unit
    ask.outcome = own === 'best' ? 'win' : 'loss'
  }
  if ((ask.want === 'best' || ask.want === 'worst') && (before.want === 'best' || before.want === 'worst')) ask.axis = before.axis
  if (ask.want === 'biggest' && before.want === 'biggest' && weak) ask.unit = before.unit
  if (weak && !ask.measure) ask.measure = before.measure
  if (weak && LOOKS_FOR.has(ask.want) && before.want === ask.want && !ask.about.length) {
    // "And about shorts" after "what have I said about longs" looks for the new word; "and yesterday" keeps the old one.
    const about = line.pieces.filter((piece) => /^[TEXMPKSZOGYF]$/.test(piece.mark)).map((piece) => piece.words)
    ask.about = ask.want === 'quote' && about.length ? about : before.about
  }
  // "And the longs" after "how did my last 20 go": out of those 20.
  if (before.last !== null && Math.abs(before.last) > 1 && ask.last === null && !ask.days && !ask.allTime && OF_SOME.has(ask.want) && before.want !== 'passes') {
    ask.last = before.last
    ask.among = before.among ?? Object.fromEntries(FILTER_SLOTS.filter((slot) => isSet(before[slot])).map((slot) => [slot, before[slot]]))
  }
  for (const slot of FILTER_SLOTS) {
    if (isSet(ask[slot]) || !isSet(before[slot])) continue
    if (slot === 'days' && ask.allTime) continue
    // "How did I feel" after his shorts: what he wrote has a day and an hour, and no side.
    if (ask.want === 'quote' && slot !== 'days' && slot !== 'clock') continue
    // A mistake asked in place of a feeling, an outcome turned round: the new one stands alone.
    if ((slot === 'state' && ask.mistake) || (slot === 'mistake' && ask.state) || (slot === 'without' && ask.tags.length) || (slot === 'tags' && ask.without.length)) continue
    if ((slot === 'nth' || slot === 'onward') && ask.order && ask.order !== before.order) continue
    if (slot === 'taken' && ask.want !== 'passes' && before.want === 'passes' && !weak) continue
    // "Biggest win this month", "what's the win rate": which end he asked for chose no trades.
    if (slot === 'outcome' && before.want === 'biggest' && ask.want !== 'biggest') continue
    // A side of the comparison before it is no slot of this one.
    if (ask.versus && Object.keys(ask.versus[0]).includes(slot)) continue
    Object.assign(ask, { [slot]: before[slot] })
    ask.carried.push(slot)
  }
  // "Just the ifvgs" after his shorts keeps both; "ok and with a sweep" after his IFVGs too.
  if (ask.tags.length && before.tags.length && /\b(?:and|also|plus)\b.*\bwith\b|\bwith\b/.test(line.words) && !before.tags.every((id) => ask.tags.includes(id))) {
    ask.tags = [...new Set([...before.tags, ...ask.tags])]
    ask.carried.push('tags')
  }
  if (own === null && ask.want !== 'chat') {
    // Read as words of the question before it, not as talk.
    const belongs = OF[ask.want]
    ask.missed = ask.missed.filter((raw) => !belongs?.has(SHORT[raw.toLowerCase()] ?? raw.toLowerCase()))
    if (!ask.missed.length) ask.stops = false
  }
  if (!ask.trade && before.trade && !named.length) ask.trade = before.trade
  return ask.want
}
