/**
 * Answers out of what he keeps: his rules, what he asked Q to remember, what he wrote, and the levels in it.
 *
 * His notes are read through the q switch each time (`Of.lines`), and an answer holds only counts, times and
 * the number of a level: the lines themselves stand on the card, which reads them again whenever it is shown,
 * so a note switched off later is out of old answers too. His rules and what he asked Q to keep are no notes.
 */
import { CT } from '@shared/bias/clock'
import { dayName } from '@shared/timeWindow'
import { readFibs } from '@shared/reading/fib'
import { addDays, journalClock, momentOf, tradingDayAt } from '@shared/trades/time'
import { notesAroundOf } from '@shared/trades/notesAround'
import type { DayKey, Entry } from '@shared/trades/types'
import { clockName } from '../findings/cuts'
import { aroundWindow, tradeSpan } from '../notes/around'
import { tradeMoment } from '../notes/journal'
import { named, noSuch } from './days'
import { limitAsked, limitRule, rulesIn, type Limit } from './limits'
import { bestAndWorst, none, onDate, spanOf } from './figures'
import { capital, chosen, clockWords, count, dateOf, dayWords, didWords, figuresOf, lastDate, letGo, listed, moneyIn, onDay, outside, resultWords, say, scopeFor, spelled, sumOnTrades, sumWords, times, toldWords, tradeWords, under, type NoteLine, type Of } from './say'
import { scopeOf, tagName } from './scope'
import type { Taken } from './trades'
import type { Answer, Ask } from './types'
import { A_RULE, SMALL } from './words'

const isDay = (ask: Ask): boolean => !!ask.days && ask.days.from === ask.days.to
const escaped = (words: string): string => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')

// ---------------------------------------------------------------- his rules, and what Q was asked to keep

/** What the words of a question look for, without the endings: "freezing" finds "freeze". */
const stem = (word: string): string => {
  const root = word.replace(/(?:ing|ed|es|e|s)$/, '')
  return root.length >= 3 ? root : word
}
/** They say what kind of thing he looks for, not what it is about. */
const KINDS = /^(?:rules?|things?|plans?|notes?|ideas?|lines?|limits?|max|cutoff|when|what|about|that|this|said|told|wrote|up|out|the|and|for|not|did|was|had)$/
/** One test for each word he looks for: a line has to hold them all. */
const looksFor = (about: readonly string[]): RegExp[] => about.flatMap((words) => words.toLowerCase().split(/\s+/)).filter((word) => word.length > 1 && !KINDS.test(word)).map((word) => new RegExp(String.raw`(?<![\w'])${escaped(stem(word))}`, 'i'))
const holds = (text: string, words: readonly RegExp[]): boolean => words.length > 0 && words.every((word) => word.test(text))

/** The releases his rules may speak of as news. */
const NEWS = /^(?:cpi|ppi|nfp|fomc|pce|gdp|jobs|powell|fed|news)$/i
/** The rule of his that these words are about; '' for none. */
export function ruleFor(about: readonly string[], of: Of): string {
  const words = about.flatMap((said) => said.toLowerCase().split(/\s+/))
  if (!words.length) return ''
  const rules = rulesIn(of)
  const tests = looksFor(words)
  const news = words.some((word) => NEWS.test(word))
  return rules.find((rule) => holds(rule, tests)) ?? rules.find((rule) => (news && /\bnews\b|\bcpi\b|\bfomc\b|\bnfp\b/i.test(rule)) || tests.some((test) => test.test(rule))) ?? ''
}

/** "How many trades can I take today", "what's my max loss": his own limit, or the rule that sets it, and where he stands. */
function limitOf(limit: Limit, ask: Ask, of: Of): Answer {
  const { max, cutoff } = of.limits
  const day = ask.days?.from ?? of.today
  const rows = of.taken.filter((row) => row.day === day)
  const taken = rows.length ? `${count(rows.length, 'trade')} ${onDay(day, of)}.` : ''
  const rule = limitRule(limit, of)
  const says = rule && `Your rule says “${rule}”.`
  if (limit === 'time') {
    // "Did I trade past my cutoff": when his last one was, beside it.
    const last = /\b(?:did|have|was|am) i\b/.test(ask.said) ? rows.at(-1) : undefined
    return { text: say(cutoff ? `At ${clockName(cutoff)}, by your own cutoff.` : says || 'No rule of yours names a time to stop.', !!last && `Your last trade ${onDay(day, of)} was at ${clockWords(last.minute)}.`) }
  }
  if (limit === 'loss') return { text: say(says || 'No rule of yours names a loss limit.', rows.length > 0 && `${capital(sumWords(figuresOf(of, rows)))} ${onDay(day, of)}.`) }
  if (!max) return { text: say(says || 'No rule of yours names a number of trades.', taken) }
  if (/\b(?:left|more|can|may|allowed)\b/.test(ask.said)) return { text: rows.length >= max ? `None left ${onDay(day, of)}: ${rows.length} against your max of ${max}.` : `${spelled(max - rows.length)} left ${onDay(day, of)}, of your max of ${max}.` }
  return { text: say(`Your max is ${max} trades a day.`, taken) }
}
/** Did he keep to them, on which trades: a question about what he did, not about what they say. */
const KEPT_TO = /\b(?:did|have|was) i\b.*\b(?:follow\w*|stick|stuck|sticking|keep|kept|break|broke|broken|breaking|disciplined|obey\w*|respect\w*)\b|\b(?:was|were) (?:it|that|they|those)\b.*\b(?:in|within|inside|by|against|outside)\b.*\b(?:rules?|plan|playbook)\b/
const BROKEN_MOST = /\b(?:what|which)\b.*\brules?\b.*\b(?:break|broke|broken|breaking|miss|ignore|skip)\b|\brules?\b.*\bmost (?:broken|ignored)\b/
const WHEN_KEPT = /\b(?:when|if|days|trades)\b.*\b(?:follow\w*|stick|stuck|keep|kept|break|broke|broken|disciplined)\b/

export function rulesOf(ask: Ask, of: Of): Answer {
  const limit = limitAsked(ask.said)
  if (limit && !ask.trade && ask.last === null && (!ask.days || isDay(ask)) && !KEPT_TO.test(ask.said)) return limitOf(limit, ask, of)
  if (BROKEN_MOST.test(ask.said)) return mostBroken(ask, of)
  if (!KEPT_TO.test(ask.said) && WHEN_KEPT.test(ask.said) && /\bhow\b|\bbetter\b|\bworse\b|\bwin\b|\bdo i do\b/.test(ask.said)) return byRules(ask, of)
  if (ask.days || ask.last !== null || ask.trade) return checked(ask, of)
  // "Did I keep to my rules": of today, or of the last day he traded.
  const last = of.taken.at(-1)?.day
  if (last && KEPT_TO.test(ask.said)) return checked(/\bhave i\b/.test(ask.said) ? ask : { ...ask, days: { from: last, to: last, label: dayWords(last, of) } }, of)
  const rules = rulesIn(of)
  const topic = ask.about.length ? ask.about : topicOf(ask.said)
  const words = looksFor(topic)
  const about = words.length ? rules.filter((rule) => holds(rule, words)) : []
  // After the ones he had Q keep, what his notes tell himself of it: how often and when. The lines stand on the card.
  const noted = tellsHimself(topic, of)
  const { text: line = '', ...shown } = noted ?? {}
  if (about.length) return { text: [...about, line].filter(Boolean).join('\n'), ...shown }
  if (!rules.length) return noted ? { text: say('You haven’t had me remember a rule yet.', line), ...shown } : { text: 'You have no rules written down. Type “remember” and the rule, and I keep it.' }
  if (words.length && noted) return { text: line, ...shown }
  // "What rule do I have on Fridays" with none about it: said, never the others in its place.
  if (words.length && A_RULE.test(ask.said)) return { text: `No rule of yours names ${listed(topic.map((word) => `“${word}”`))}.` }
  return { text: [`${rules.length === 1 ? 'Your one rule:' : `Your ${rules.length} rules:`}`, ...rules, line].filter(Boolean).join('\n'), ...shown }
}

/** What "any rules about being scared" is about, when the reader took the word for a mood or a setup of a trade. */
const topicOf = (said: string): string[] => (/\brules? (?:(?:do )?i have |have i got |i (?:made|set|wrote) )?(?:on|about|for|around|regarding) (.+)$/.exec(said)?.[1] ?? '').split(/[^\w'’.]+/).filter((word) => word && !SMALL.has(word))

/** Where a sentence of his starts, or goes on after a comma, "and", "so", "please". */
const CLAUSE = String.raw`(?:^|[.,;:!?\n]\s*|\b(?:and|so|but|just|please|then|rule:?)\s+)`
/** After "always" and "never" at the start of one: what was, and no rule ("never came back"). */
const WAS = 'came|comes?|got|gets|filled|went|goes|hit|hits|had|has|was|is|did|does|been|gave|gives|saw|took|ran|runs|works?|worked|happens?|happened|looked|looks|broke|breaks|touched|reached'
/** He tells himself what to do: "dont chase it", "need to stop chasing", "always wait for the close", "remember to ...". */
const TELLS_HIMSELF = new RegExp(
  [
    `${CLAUSE}(?:do not|don[’']?t) (?!(?:know|think|see|get why|have|care|like|understand|remember)\\b)[a-z]+`,
    String.raw`(?<!(?:don[’']?t|didn[’']?t|not|you|they|we|it|price) )\b(?:need|have|got|want) to (?:stop|quit|start|wait|let|be|take|trust|hold|stay|keep|stick|slow|sit|only|not)\b`,
    String.raw`\bgotta (?:stop|quit|start|wait|let|be|take|trust|hold|stay|keep|stick|slow|sit|only)\b`,
    `${CLAUSE}(?:i (?:should|must|will|have to|need to) )?(?:always|never) (?!(?:${WAS})\\b)[a-z]+`,
    String.raw`\bremember to\b`,
    `${CLAUSE}(?:stop|quit) (?!hit|out)[a-z]+ing\\b`
  ].join('|'),
  'i'
)
/** "Stop" as an order to himself is no line about his stops. */
const STOP_IT = /\b(?:to|gotta|please|just|and|so)\s+stop\b|(?:^|[.,;:!?\n]\s*)stop (?=[a-z]+ing\b)/gi

/** The lines of his notes that tell himself what to do, about these words, or all of them; null for none. */
function tellsHimself(about: readonly string[], of: Of): Answer | null {
  const words = looksFor(about)
  const lines = of.lines(0, of.now + 1).filter(({ text }) => TELLS_HIMSELF.test(text) && (!words.length || holds(text.replace(STOP_IT, ' '), words)))
  if (!lines.length) return null
  const n = lines.length
  return { text: `${linesWord(n)} in your notes ${n === 1 ? 'tells' : 'tell'} you what to do${words.length ? ' there' : ''}, ${whenOf(lines, of, true)}.`, ...card('What you tell yourself', lines.map(itemOf)) }
}

/** "Which rule do I break most": as he ticked them. */
function mostBroken(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const counts = new Map<string, number>()
  if (of.config.profile.trackRules) for (const row of chosen(ask, of).rows) for (const rule of row.entry?.data.rules ?? []) if (rule.answer === 'broken') counts.set(rule.ruleId, (counts.get(rule.ruleId) ?? 0) + 1)
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3)
  if (!top.length) return { text: under(scopeFor(ask, of), 'you haven’t ticked a rule as broken.') }
  return { text: under(scopeFor(ask, of), `${listed(top.map(([id, n]) => `“${of.config.rules.find((rule) => rule.id === id)?.text.trim() ?? 'a rule'}” ${times(n)}`))}, by what you ticked.`) }
}
/** "How good are the days I keep to my rules": only the trades he ticked them on can say. */
function byRules(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const { rows } = chosen(ask, of)
  const ticked = of.config.profile.trackRules ? rows.filter((row) => row.entry?.data.rules.some((rule) => rule.answer === 'followed' || rule.answer === 'broken')) : []
  if (!ticked.length) return { text: 'You haven’t ticked your rules on any trade, so I can’t tell.' }
  const broke = (row: Taken): boolean => row.entry!.data.rules.some((rule) => rule.answer === 'broken')
  const money = moneyIn(of, ticked)
  const side = (name: string, some: Taken[]): string => (some.length ? `${name}: ${resultWords(figuresOf(of, some, money))}.` : `${name}: none.`)
  return { text: say(side('All followed', ticked.filter((row) => !broke(row))), side('One broken', ticked.filter(broke)), rows.length > ticked.length && `You ticked none on the other ${rows.length - ticked.length}.`) }
}

/** "Did I keep to my rules today", "which ones were mistakes": by his own tags, ticks and limits, never by who won. */
function checked(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return { text: away }
  const rows = ask.trade ? [named(ask, of).taken].filter((row) => !!row) : chosen(ask, of).rows
  if (!rows.length) return ask.trade ? { text: noSuch(ask, of, named(ask, of).near) } : none(ask, of)
  const { max, cutoff } = of.limits
  const text = (id: string): string | undefined => of.config.rules.find((rule) => rule.id === id)?.text.trim()
  const marks = (row: Taken): string[] => [
    ...row.mistakes.map((id) => of.config.mistakes.find((item) => item.id === id)?.name.trim() ?? id),
    ...(of.config.profile.trackRules ? (row.entry?.data.rules ?? []).filter((rule) => rule.answer === 'broken').map((rule) => `broke “${text(rule.ruleId) ?? 'a rule'}”`) : []),
    ...(max && row.nth !== null && row.nth > max ? [`past your ${max}`] : []),
    ...(cutoff && row.minute !== null && row.minute >= cutoff && row.minute < 17 * 60 ? [`after ${clockName(cutoff)}`] : [])
  ]
  const marked = rows.map((row) => ({ row, why: marks(row) })).filter(({ why }) => why.length > 0)
  const scope = scopeFor(ask, of)
  // One day beside the rules of his that name a number of trades or a time: he sees at once whether he kept to them.
  const [often, late] = isDay(ask) && !ask.trade && ask.last === null ? [max ? '' : limitRule('trades', of), cutoff ? '' : limitRule('time', of)] : ['', '']
  const his = [...new Set([often, late].filter(Boolean))]
  const last = rows.at(-1)!
  const beside = his.length ? `${count(rows.length, 'trade')}${late && last.minute !== null ? `, the last at ${clockWords(last.minute)}` : ''}. Your ${his.length > 1 ? 'rules say' : 'rule says'} ${listed(his.map((rule) => `“${rule}”`))}.` : ''
  const ticked = of.config.profile.trackRules && rows.some((row) => row.entry?.data.rules.some((rule) => rule.answer !== null))
  const unticked = !ticked && rulesIn(of).length > 0 ? 'You haven’t ticked your rules on these, so that’s all I can say.' : ''
  if (ask.trade) {
    const it = capital(tradeWords(last, of))
    if (!marked.length) return { text: say(`${it}: you tagged no mistake on it.`, unticked && 'You haven’t ticked your rules on it, so that’s all I can say.'), entry: last.id }
    return { text: `${it}: ${listed(marked[0]!.why)}, by what you tagged${ticked ? ' and ticked' : ''}${max || cutoff ? ' and your limits' : ''}.`, entry: last.id }
  }
  if (!marked.length) return { text: say(beside && under(scope, beside), (beside ? capital : (text: string) => under(scope, text))(`nothing you tagged${ticked ? ' or ticked' : ''} says you broke a rule${beside ? '' : `, on ${count(rows.length, 'trade')}`}.`), unticked) }
  const few = marked.length < 5
  return { text: say(beside && under(scope, beside), (beside ? capital : (text: string) => under(scope, text))(`${beside ? spelled(marked.length) : `${marked.length} of your ${count(rows.length, 'trade')}`} ${marked.length === 1 ? 'has' : 'have'} a mistake${ticked || max || cutoff ? ' or a broken rule' : ''}, by what you tagged${few ? `: ${listed(marked.map(({ row, why }) => `${tradeWords(row, of, !isDay(ask))} (${why.join(', ')})`))}` : ''}.`), few ? unticked : `${capital(sumWords(figuresOf(of, marked.map(({ row }) => row))))} on those.`) }
}

/**
 * "Dont let me trade after 2 losses", "max 3 trades a day": a rule he says without "remember". It is no
 * question, and Q keeps nothing he did not ask it to: it says how, and nothing else.
 */
export const RULE_TOLD = 'That sounds like a rule. Type “remember” in front of it and I keep it.'
const NUMBER = String.raw`(?:\d{1,2}|one|two|three|four|five|six)`
const TELLS_RULE = new RegExp(
  `^(?:(?:ok(?:ay)?|hey|yo|q|and|so|please)[\\s,]+)*(?:(?:do not|don'?t|never) let me\\b|remind me\\b|(?:max(?:imum)?|no more than) (?:of )?${NUMBER} (?:\\w+ )?(?:trades?|losses|losers|longs?|shorts?)\\b|stop (?:me\\b|trading (?:at|after|if|when|once|before)\\b)|only (?:take|trade)\\b|no (?:more )?\\w+(?: \\w+){0,2} ever(?: again)?$)`
)
export const tellsRule = (asked: string): boolean => !asked.includes('?') && TELLS_RULE.test(asked.trim().toLowerCase().replace(/’/g, "'").replace(/[.! ]+$/, ''))

/** All that he asked Q to keep, one short line each: never some of it without saying so. */
export function memoryOf(ask: Ask, of: Of): Answer {
  if (!of.facts.length) return { text: 'Nothing yet. Type “remember” and what to keep.' }
  const words = looksFor(ask.about)
  const about = words.length ? of.facts.filter((fact) => holds(fact.text, words)) : []
  return { text: `From your saved memory\n\n${(about.length ? about : of.facts).map((fact) => `${fact.kind} · ${fact.text.trim()}`).join('\n')}` }
}

// ---------------------------------------------------------------- what he wrote

type Items = NonNullable<Answer['timeline']>['items']
const itemOf = (line: NoteLine): Items[number] => ({ kind: 'entry', at: line.at, noteId: line.noteId, ...(line.n ? { n: line.n } : {}) })
/** At most this many lines on one card (saved.ts). */
const MOST = 100
const card = (label: string, items: Items): Pick<Answer, 'timeline'> => {
  const shown = [...items].sort((a, b) => a.at - b.at).slice(-MOST)
  return shown.length ? { timeline: { from: shown[0]!.at, to: shown.at(-1)!.at + 1, label: label.slice(0, 200), items: shown } } : {}
}
const NOTHING = 'Nothing in the notes I can read'
const atClock = (at: number): string => clockWords(journalClock(at, CT).minutes)
const dayAt = (at: number): DayKey => journalClock(at, CT).date
/** "8:41 and 8:45 on Dec 3", "8:41 to 10:20". */
function whenOf(lines: readonly NoteLine[], of: Of, withDay: boolean): string {
  const [first, last] = [lines[0]!, lines.at(-1)!]
  if (dayAt(first.at) !== dayAt(last.at)) return `the last ${onDay(dayAt(last.at), of)} at ${atClock(last.at)}`
  const day = withDay ? ` ${onDay(dayAt(first.at), of)}` : ''
  if (lines.length === 1) return `at ${atClock(first.at)}${day}`
  return lines.length === 2 ? `${atClock(first.at)} and ${atClock(last.at)}${day}` : `${atClock(first.at)} to ${atClock(last.at)}${day}`
}
const linesWord = (n: number): string => `${spelled(n)} ${n === 1 ? 'line' : 'lines'}`

/** Words a man writes when he learned something: for choosing which of his lines to show, and nothing else. */
const LESSON = /\b(?:wait(?:ed)? for|always|never(?! (?:filled|came|got|hit|reached|touched|tapped|tagged|ran|went|gave|made it|traded|showed|happened|retraced|pulled back|closed|broke)\b)|next time|should(?:a|ve|'ve| have)|from now on|means|rules?|lessons?|learn(?:ed|t)?|remember|remind|no \w+,? no \w+|if i \w+|gotta|need to|(?:stop|quit) (?:chasing|trading|doing|taking|moving|forcing)|only (?:take|trade)|do(?:n[’']?t| not) (?:chase|trade|take|move|force|fight|rush))\b/i

function spanAsked(ask: Ask, of: Of): { from: number; to: number; label: string } {
  // What he wrote is of the date he wrote it on, in the evening and on a Saturday too.
  const date = dayAt(of.now)
  const [first, last] = ask.days ? [ask.days.from, ask.days.to] : [date, date]
  if (ask.clock && first === last) return { from: onDate(first, ask.clock.from), to: onDate(first, ask.clock.to), label: ask.days ? whenWords(ask, of) : `today${ask.clock.label ? `, ${ask.clock.label}` : ''}` }
  const [from, to] = spanOf(first, last)
  return { from, to, label: ask.days ? whenWords(ask, of) : 'today' }
}
/** The days and the clock he names, in words: "today before 10", "this week", "on Tue Dec 1". */
const whenWords = (ask: Ask, of: Of): string => scopeOf({ days: ask.days, clock: ask.clock }, of.config).replace(/^trades /, '')

/** "What did I write yesterday" on a Monday is of Sunday; with nothing written then, of the Friday his trades of "yesterday" are of. */
export function quoteOf(ask: Ask, of: Of): Answer {
  const date = ask.days?.written
  if (!date || ask.trade || ask.on) return quoted(ask, of)
  const own = quoted({ ...ask, days: { from: date, to: date, label: date === dayAt(of.now) ? 'today' : date === addDays(dayAt(of.now), -1) ? 'yesterday' : dayName(date) } }, of)
  if (own.timeline || ask.days!.label === 'today') return own
  const session = quoted(ask, of)
  return session.timeline && of.lines(...spanOf(date)).length === 0 ? { ...session, text: `Nothing ${onDay(date, of)}. ${session.text}` } : own
}
function quoted(ask: Ask, of: Of): Answer {
  // "What's my plan": the one he keeps in Q, before anything a note says of it.
  const plan = of.prefs.plan.trim()
  if (plan && /\bplan\b/.test(ask.said) && !/\b(?:did|was|had|wrote|write|said|say)\b/.test(ask.said) && !ask.trade && !ask.on && (!ask.days || ask.days.to >= of.today)) return { text: `Your plan in Q: “${plan.slice(0, 600)}”.` }
  if (ask.on) return onDayOf(ask, of)
  if (ask.trade) return aroundTrade(ask, of)
  if (ask.days && ask.days.from > lastDate(of)) return { text: `${capital(ask.days.label)} isn’t here yet.` }
  const words = looksFor(ask.about)
  if (words.length) return written(ask, words, of)
  if (ask.measure === 'ideas') return ideas(ask, of)
  let { from, to, label } = spanAsked(ask, of)
  // "What have I learned", "what do I keep telling myself": out of all he wrote.
  if (ask.measure === 'lessons' && !ask.days && !ask.clock) {
    const learned = of.lines(0, of.now + 1).filter((line) => LESSON.test(line.text))
    if (!learned.length) return { text: `${NOTHING} reads like a lesson to me.` }
    return { text: `${linesWord(learned.length)} ${learned.length === 1 ? 'reads' : 'read'} like a lesson, in your own words, ${whenOf(learned, of, true)}.`, ...card('Lessons', learned.map(itemOf)) }
  }
  let lines = of.lines(from, to)
  if (!lines.length && !ask.days && !ask.clock) {
    // Nothing today yet: the last day he wrote anything.
    const last = of.lines(0, from).at(-1)
    if (last) {
      ;[from, to] = spanOf(dayAt(last.at))
      lines = of.lines(from, to)
      label = onDay(dayAt(last.at), of)
    }
  }
  if (!lines.length) return { text: `${NOTHING}, ${label}.` }
  // "What's the last thing I wrote": that line, and no other.
  if (/\blast (?:thing|line|note|entry|one)\b|\bwrote last\b/.test(ask.said)) return { text: `Your last line${ask.days ? ` ${label}` : ''} is from ${atClock(lines.at(-1)!.at)}${isDay(ask) ? '' : ` ${onDay(dayAt(lines.at(-1)!.at), of)}`}.`, ...card(capital(label), [itemOf(lines.at(-1)!)]) }
  if (ask.measure === 'lessons') {
    const learned = lines.filter((line) => LESSON.test(line.text))
    if (!learned.length) return { text: `None of your ${count(lines.length, 'line')} ${label} reads like a lesson to me.`, ...card(capital(label), lines.map(itemOf)) }
    return { text: `${linesWord(learned.length)} ${label} ${learned.length === 1 ? 'reads' : 'read'} like a lesson, in your own words.`, ...card(capital(label), learned.map(itemOf)) }
  }
  return { text: `${linesWord(lines.length)} ${label}, ${whenOf(lines, of, false)}.`, ...card(capital(label), lines.map(itemOf)) }
}

/** "Did I write anything on CPI": the lines that hold the words, and the trades whose own words do. */
function written(ask: Ask, words: readonly RegExp[], of: Of): Answer {
  const [from, to] = ask.days?.part && ask.clock ? [onDate(ask.days.from, ask.clock.from), onDate(ask.days.from, ask.clock.to)] : ask.days ? spanOf(ask.days.from, ask.days.to) : [0, of.now + 1]
  const inClock = (at: number): boolean => !ask.clock || !!ask.days?.part || (journalClock(at, CT).minutes >= ask.clock.from && journalClock(at, CT).minutes < ask.clock.to)
  const lines = of.lines(from, to).filter((line) => inClock(line.at) && holds(line.text, words))
  const about = listed(ask.about.filter((word) => word.toLowerCase().split(/\s+/).some((one) => one.length > 1 && !KINDS.test(one))).map((word) => `“${word}”`))
  const inDays = ask.days || ask.clock ? ` ${whenWords(ask, of)}` : ''
  const zone = of.config.profile.timeZone
  const naming = (ideas: ReadonlyArray<{ entry: Entry | null }>): Items => ideas.filter(({ entry }) => entry && holds(entry.data.rawText, words)).flatMap(({ entry }) => {
    const at = tradeMoment(entry!.data, zone)
    return at === null || at < from || at >= to || !inClock(at) ? [] : [{ kind: 'trade' as const, at, entryId: entry!.id }]
  })
  // One only a note tells of is that line of his, which is among them.
  const [took, passed] = [naming(of.taken), naming(of.passed.filter(({ note }) => !note))]
  const trades = [...took, ...passed]
  if (!lines.length && !trades.length) return { text: `${NOTHING} about ${about}${inDays}, and no trade names it.` }
  // "When did I first write about it".
  const when = /\bfirst\b/.test(ask.said) && lines.length > 1 ? `the first ${onDay(dayAt(lines[0]!.at), of)} at ${atClock(lines[0]!.at)}` : lines.length ? whenOf(lines, of, true) : ''
  const text = say(lines.length ? `${linesWord(lines.length)} about ${about}${inDays}, ${when}.` : `${NOTHING} about ${about}${inDays}.`, trades.length > 0 && `${capital(listed([took.length > 0 && count(took.length, 'trade'), passed.length > 0 && `${count(passed.length, 'setup')} you passed on`].filter((one): one is string => !!one)))} ${trades.length === 1 ? 'names' : 'name'} it${lines.length ? ' too' : ''}.`)
  return { text, ...card(`About ${ask.about.join(', ')}`, [...lines.map(itemOf), ...trades]) }
}

/** "What was on my mind before the 9:21 long": what he wrote around it, as far around as Journal setup says. */
function aroundTrade(ask: Ask, of: Of): Answer {
  const { taken, passed, told, wrote, near } = named(ask, of)
  const byNote = passed?.note ? { ...passed, note: passed.note } : wrote
  if (byNote && ask.trade!.when !== 'after') {
    const own = byNote.note.at.map(({ noteId, ref, words }): NoteLine => ({ noteId, at: ref.at, n: ref.n ?? 0, text: words })).sort((a, b) => a.at - b.at)
    return { text: `${linesWord(own.length)} on ${tradeWords(byNote, of)}, ${whenOf(own, of, false)}.`, entry: byNote.id, ...card(capital(tradeWords(byNote, of)), own.map(itemOf)) }
  }
  const entry = taken?.entry ?? passed?.entry ?? told ?? wrote?.note.entry
  if (!entry) return { text: noSuch(ask, of, near) }
  const span = tradeSpan(entry.data, of.config.profile.timeZone)
  const name = taken || passed || wrote ? tradeWords((taken ?? passed ?? wrote)!, of) : toldWords(entry, of)
  if (!span) return { text: `I don’t have the time of ${name}, so I can’t tell what you wrote around it.`, entry: entry.id }
  const { from, to } = aroundWindow(span, notesAroundOf(of.config.profile))
  const later = ask.trade!.when === 'after'
  const lines = later ? of.lines(span.tOut ?? span.tIn, to) : of.lines(from, span.tIn)
  const did = taken ? `It ${didWords(taken, moneyIn(of, [taken])) || 'has no result yet'}.` : ''
  const where = later ? 'after' : 'before'
  if (!lines.length) return { text: say(`You wrote nothing in your notes right ${where} ${name}.`, did), entry: entry.id }
  return { text: say(`${linesWord(lines.length)} right ${where} ${name}, ${whenOf(lines, of, false)}.`, did), ...card(`${capital(where)} ${name}`, [...lines.map(itemOf), { kind: 'trade', at: span.tIn, entryId: entry.id }]) }
}

/** "How was my head the day I did best": that day by its result, and what he wrote on it. */
function onDayOf(ask: Ask, of: Of): Answer {
  const days = [...new Set(of.taken.map((row) => row.day))]
  const money = moneyIn(of, of.taken)
  const sums = days.map((day) => ({ day, rows: of.taken.filter((row) => row.day === day) })).map((one) => ({ ...one, sum: figuresOf(of, one.rows, money).t.total ?? 0 }))
  const [top] = sums.sort((a, b) => (ask.on === 'best' ? b.sum - a.sum : a.sum - b.sum))
  if (!top || (ask.on === 'best' ? top.sum <= 0 : top.sum >= 0)) return { text: `No ${ask.on === 'best' ? 'green' : 'red'} day yet.` }
  const [from, to] = spanOf(top.day)
  const lines = of.lines(from, to)
  const slept = of.slept(top.day)
  const states = [...new Set(top.rows.flatMap((row) => row.states))].map((id) => of.config.states.find((item) => item.id === id)?.name.trim() ?? id)
  const zone = of.config.profile.timeZone
  const trades = top.rows.flatMap((row) => {
    const at = row.entry && tradeMoment(row.entry.data, zone)
    return at === null || at === undefined ? [] : [{ kind: 'trade' as const, at, entryId: row.id }]
  })
  return {
    text: say(`${capital(dayWords(top.day, of))}: ${sumOnTrades(figuresOf(of, top.rows, money), top.rows.length)}.`, slept !== null && `You slept ${slept} hours.`, states.length > 0 && `Tagged ${listed(states)}.`, lines.length ? `You wrote ${count(lines.length, 'line')}.` : of.page(top.day) ? 'What you wrote about it is on that day’s page.' : 'No notes I can read from it.'),
    ...card(capital(dayWords(top.day, of)), [...lines.map(itemOf), ...trades])
  }
}

/** "Which ideas did I have today": the ones he took and the ones he let go, and what he wrote around them. */
function ideas(ask: Ask, of: Of): Answer {
  const days = ask.days ?? { from: of.today, to: of.today, label: 'today' }
  const asked: Ask = { ...ask, days }
  const { rows } = chosen(asked, of)
  const passes = letGo(asked, of)
  const { from, to, label } = spanAsked(asked, of)
  const lines = of.lines(from, to)
  if (!rows.length && !passes.length && !lines.length) return { text: `${NOTHING} ${label}, and no trades.` }
  const one = days.from === days.to
  const names = (some: ReadonlyArray<Pick<Taken, 'day' | 'minute' | 'side' | 'symbol'>>): string => listed(some.map((row) => tradeWords(row, of, !one)))
  return {
    text: say(`${capital(label)}:`, rows.length > 0 && `you took ${rows.length > 6 ? rows.length : names(rows)}.`, passes.length > 0 && `${rows.length ? 'You' : 'you'} passed on ${passes.length > 6 ? passes.length : names(passes)}.`, lines.length > 0 && `${rows.length + passes.length ? 'You' : 'you'} wrote ${count(lines.length, 'line')}.`),
    ...card(capital(label), lines.map(itemOf))
  }
}

// ---------------------------------------------------------------- a level, by its number

const PRICE = String.raw`(\d{1,2},?\d{3}(?:\.\d{1,2})?)(?![\d%])`
const FIBS: Readonly<Record<string, string>> = { ote79: String.raw`0?\.79`, ote705: String.raw`0?\.705`, ote62: String.raw`0?\.62` }
/** Every way he writes a level's name. */
function namesFor(id: string, of: Of): string {
  if (FIBS[id]) return FIBS[id]
  const session = /^session-hl:(asia|london|ny)-(high|low)$/.exec(id)
  if (session) return String.raw`${session[1] === 'asia' ? 'asian?' : session[1] === 'ny' ? '(?:ny|new york)' : 'london'}(?:'?s)?(?:\s+session)?\s+${session[2] === 'high' ? 'highs?' : 'lows?'}`
  const item = [...of.config.confluences, ...of.config.setups].find((one) => one.id === id)
  return `(?:${[item?.name ?? id, ...(item?.aliases ?? [])].filter((name) => name.length > 1).sort((a, b) => b.length - a.length).map(escaped).join('|')})`
}
/** Its number in a line of his: "pdh 7216", "7216 is pdh"; never the price of a trade off it ("pdh short 7214"). */
export function priceOf(line: string, id: string, of: Of): string | null {
  const name = String.raw`(?<![\w.])${namesFor(id, of)}(?![\w'])`
  const after = new RegExp(String.raw`${name}(?:\s+(?:is|was|at|around|near|of|sits|level|price|today|still|up|down|here))*[\s:=@~(-]*${PRICE}`, 'i').exec(line)
  const before = new RegExp(String.raw`(?<![\d.])${PRICE}[\s=-]*(?:(?:is|was|the|my|as|for)\s+)*${name}`, 'i').exec(line)
  const found = (after ?? before)?.[1]?.replace(',', '')
  return found && Number(found) >= 1000 ? found : null
}
/** Every way he writes a chart: "4h", "4 hour", "15m", "daily". */
function chartIn(tf: string): RegExp {
  const [, n, unit] = /^(\d+)([mh])$/i.exec(tf) ?? []
  return new RegExp(n ? String.raw`(?<![\d.:])${n}[\s-]?${unit!.toLowerCase() === 'h' ? '(?:h|hr|hour)s?' : '(?:m|min|minute)s?'}(?![a-z])` : /^d/i.test(tf) ? String.raw`\b(?:daily|1d)\b` : String.raw`(?<![\w])${escaped(tf)}(?![\w])`, 'i')
}
const LEVEL_IDS = ['pdh', 'pdl', 'pwh', 'pwl', 'onh', 'onl']

export function levelOf(ask: Ask, of: Of): Answer {
  if (ask.days && ask.days.from > of.today) return { text: `I don’t have ${ask.days.label}’s levels yet, those are yours to mark.` }
  const ids = ask.tags.filter((id) => id !== 'sweep')
  // The evening before belongs to the day: his levels are often written then.
  const [from, to] = ask.days ? [momentOf(ask.days.from, -7 * 60, CT), spanOf(ask.days.to)[1]] : [0, of.now + 1]
  // "The 4h FVG": out of the lines that name that chart.
  const chart = ask.tf === null ? null : chartIn(ask.tf)
  const lines = [...of.lines(from, to)].reverse().filter((line) => !chart || chart.test(line.text))
  const name = (id: string): string => `${ask.tf === null ? '' : `${ask.tf} `}${tagName(id, of.config)}`
  const find = (id: string): { line: NoteLine; price: string } | null => {
    for (const line of lines) {
      const price = priceOf(line.text, id, of)
      if (price) return { line, price }
    }
    return null
  }
  const source = ({ line }: { line: NoteLine }): string => `from your ${atClock(line.at)} note${tradingDayAt(line.at, CT) === of.today ? '' : ` ${onDay(dayAt(line.at), of)}`}`
  if (!ids.length) {
    const all = LEVEL_IDS.map((id) => ({ id, found: find(id) })).filter((one): one is { id: string; found: { line: NoteLine; price: string } } => one.found !== null && (!!ask.days || tradingDayAt(one.found.line.at, CT) === tradingDayAt(lines[0]!.at, CT)))
    if (!all.length) return { text: `No level with a number in the notes I can read${ask.days ? `, ${ask.days.label}` : ''}.` }
    return { text: `${listed(all.map(({ id, found }) => `${tagName(id, of.config)} ${found.price}`))}, from your notes ${onDay(dayAt(all[0]!.found.line.at), of)}.`, ...card('Your levels', all.map(({ found }) => itemOf(found.line))) }
  }
  const found = ids.map((id) => ({ id, found: find(id) }))
  const has = found.filter((one): one is { id: string; found: { line: NoteLine; price: string } } => one.found !== null)
  const lacks = found.filter((one) => !one.found).map(({ id }) => name(id))
  if (!has.length) return { text: `I don’t see a number for ${listed(lacks)} in the notes I can read${ask.days ? `, ${ask.days.label}` : ''}.` }
  return { text: say(has.length === 1 ? `${has[0]!.found.price}, ${source(has[0]!.found)}.` : `${listed(has.map(({ id, found: one }) => `${tagName(id, of.config)} ${one.price}`))}, from your notes.`, lacks.length > 0 && `No number for ${listed(lacks)}.`), ...card(listed(has.map(({ id }) => tagName(id, of.config))), has.map(({ found: one }) => itemOf(one.line))) }
}

/** "Have I seen this before", "when did I last see a triple top": the reads in his notes (notes/answers.ts), else the lines that hold the words. */
/** As a note says it: "4h over .79" is a 4H close above the 0.79 (shared/marketRead.ts reads notes, where he writes it out). */
export function asRead(asked: string): string {
  let text = asked
  for (const hit of readFibs(asked).toReversed()) text = `${text.slice(0, hit.from)}${hit.level}${text.slice(hit.to)}`
  return text.replace(/\b(\d{1,2}) ?(?:hours?|hr|h)\b(?= (?:candle |bar )?(?:clos|over|above|under|below|back))/gi, '$1h').replace(/\b(\d{1,2}[hm]|daily|weekly)( candle| bar)? (?:back )?(over|above|under|below)\b/gi, (_, tf, bar, where) => `${tf}${bar ?? ''} closed ${/over|above/i.test(where) ? 'above' : 'below'}`)
}
export async function readsOf(of: Of): Promise<Answer | null> {
  const { readsAnswer } = await import('../notes/answers')
  return readsAnswer(asRead(of.asked), of.before, of.now)
}
/** "Have I taken a long like this": trades like one, which Similar setups finds (coach.ts asks it next). */
const TAKEN = /\b(?:trad(?:e|ed|es)|taken?|took|played|done|been in)\b/i
export async function seenOf(ask: Ask, of: Of): Promise<Answer> {
  const reads = !ask.days && !ask.clock && (await readsOf(of))
  if (reads) return reads
  const words = TAKEN.test(of.asked) ? [] : looksFor(ask.about)
  if (words.length) return written(ask, words, of)
  return { text: 'I can’t tell what to look for. Name the level or the pattern, or open the note it’s in.', lost: true }
}
