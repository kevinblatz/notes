/**
 * The questions that are no count of his trades: his own call, where price will go, how he feels, his account,
 * what a word means, and the things Q does not do. One or two plain lines each: never a yes, never a no, never
 * a direction, never a size, no praise and no pep talk.
 */
import { INSTRUMENTS, TICKS_PER_POINT } from '@shared/risk'
import { BOOK_NAME } from '@shared/trades/book'
import { CT } from '@shared/bias/clock'
import { journalClock } from '@shared/trades/time'
import { clockName } from '../findings/cuts'
import { valueText } from '../insights/model'
import { findLesson } from '../learn/catalog'
import { levels, parts, simply, sessionLevel } from '../learn/simply'
import { named } from './days'
import { ruleFor } from './kept'
import { capital, chosen, count, dateOf, fewWords, figuresOf, letGo, moneyIn, resultWords, say, scopeFor, sumWords, tradeWords, wonWords, type Of } from './say'
import { scopeOf, tagName } from './scope'
import { FILTER_SLOTS, isSet, type Answer, type Ask } from './types'
import { strongest } from './why'

/** What he names of a trade, over his whole journal: the days he asks for are the ones to come. */
const ahead = (ask: Ask): Ask => ({ ...ask, days: null, last: null, clock: ask.clock?.label ? ask.clock : null })
const names = (ask: Ask): boolean => FILTER_SLOTS.some((slot) => isSet(ask[slot]))

/** "Should I": his call, with what his own trades and rules say of it beside it. */
export function shouldOf(ask: Ask, of: Of): Answer {
  const own = ahead({ ...ask, size: null })
  const rule = ruleFor(ask.about, of)
  const says = rule ? `Your rule says “${rule}”.` : ''
  if (ask.size || SIZE.test(ask.said)) {
    const usual = of.usual === null ? '' : `You mostly trade ${of.usual}${soleMarket(of)}.`
    return { text: say('Your call.', usual, says || 'I don’t have your eval’s limit.') }
  }
  if (ask.days && ask.days.from > of.today) {
    const strong = strongest(of)
    return { text: say(`I don’t have ${ask.days.label}’s levels yet, those are yours to mark.`, of.prefs.plan.trim() && !/\n/.test(of.prefs.plan.trim()) ? `Your plan in Q: “${of.prefs.plan.trim().slice(0, 200)}”.` : strong) }
  }
  if (names(own)) {
    const { rows } = chosen(own, of)
    const figures = figuresOf(of, rows)
    const scope = scopeFor(own, of)
    if (rows.length) return { text: say('Your call.', `${capital(scope)}: ${resultWords(figures)}.`, says || fewWords(figures.t.decided)) }
    const passes = letGo(own, of).length
    return { text: say('Your call.', `You have no ${scopeOf(own, of.config, true)} in your file yet.`, passes > 0 && `You passed on ${passes}.`, says) }
  }
  return { text: say('Your call.', says, says ? '' : todaySo(of)) }
}
const SIZE = /\b(?:size|sizing|contracts?|micros?|bigger|minis?|scale up|scale in|add)\b/i
const soleMarket = (of: Of): string => {
  const markets = new Set(of.taken.map((row) => row.symbol).filter(Boolean))
  const counts = [...markets].map((market) => [market, of.taken.filter((row) => row.symbol === market).length] as const).sort((a, b) => b[1] - a[1])
  return counts[0] ? ` ${counts[0][0]}` : ''
}
/** Where he stands today against his own limits: facts, no advice. */
function todaySo(of: Of): string {
  const today = of.taken.filter((row) => row.day === of.today)
  const minute = journalClock(of.now, CT).minutes
  const { max, cutoff } = of.limits
  const past = cutoff && minute >= cutoff && minute < 17 * 60 ? `It’s past ${clockName(cutoff)}, your own cutoff.` : ''
  if (!today.length) return say(past, !past && 'Nothing from today is in your file yet, so I have nothing to add.')
  const at = `${count(today.length, 'trade')} today, ${sumWords(figuresOf(of, today)) || wonWords(figuresOf(of, today))}.`
  return say(at, max && today.length >= max ? `Your max is ${max}.` : '', past)
}

export const futureOf = (): Answer => ({ text: 'No idea, and nothing I have can tell you.' })
export const feelingOf = (): Answer => ({ text: 'Heard.' })

/** Whether he passes, his payout, his room: Q keeps no target and no drawdown, so it says what it has. */
export function accountOf(ask: Ask, of: Of): Answer {
  const book = of.book ?? (/\b(?:funded|payouts?|paid out)\b/.test(ask.said) ? 'funded' : 'eval')
  const rows = of.book ? of.taken : of.taken.filter((row) => row.books === 'both' || row.books === book)
  const lacks = book === 'funded' ? 'I can’t tell, I don’t have your funded account’s rules or balance.' : 'I can’t tell, I don’t have your eval’s target or drawdown.'
  if (!rows.length) return { text: say(lacks, `There’s nothing in ${BOOK_NAME[book]} yet.`) }
  const figures = figuresOf(of, rows, { ...moneyIn(of, rows), ...(new Set(of.taken.map((row) => row.books)).size > 1 ? { book } : {}) })
  const days = chosen(ask, of)
  const some = ask.days && days.rows.length ? `${capital(scopeFor({ ...ask, book: null }, of))}: ${sumWords(figuresOf(of, days.rows)) || wonWords(figuresOf(of, days.rows))}.` : ''
  return { text: say(lacks, some || `What I have is ${sumWords(figures) || wonWords(figures)} since ${dateOf(rows[0]!.day, of.today)}.`) }
}

const ORDERS = /\b(?:flatten|liquidate|sell|buy|execute|order|orders|stop|target|limit|trail|exit|get (?:me )?(?:in|out)|put me|close|contracts? on)\b/i
const TRADES = /\b(?:trade|trades|short|long|win|loss|loser|winner|fill|entry|one|it|that|this|him|\d{1,2}:?\d{2})\b/i
const MANY = /\b(?:everything|all|trades|losses|losers|wins|winners|reds|greens|shorts|longs|entries|fills|them|those|these|ones|days|both)\b/i
const ONE_OF = /\b(?:trade|short|long|loss|loser|win|winner|fill|entry|one|it|that|this)\b/i
const EDITS = /\b(?:delete|remove|erase|get rid|rename|edit|hide|change|fix|make|mark|tag|label|flag|count)\b/i
/** What he tells Q to do. It reads his journal: it never takes a fill out of it, and it places nothing. */
export function actOf(ask: Ask, of: Of): Answer {
  if (EDITS.test(ask.said) && (ask.trade || ask.last !== null || names(ask) || TRADES.test(ask.said))) {
    // "Hide my losses", "delete everything from today": more than one, and Q names none of them.
    if (!ask.trade && (ask.last === null || Math.abs(ask.last) > 1) && (MANY.test(ask.said) || (names(ask) && !ONE_OF.test(ask.said)))) {
      const real = chosen(ask, of).rows.some((row) => row.seen.fromFile)
      return { text: say('I don’t change your journal.', real && 'They’re real fills from your file, and your numbers count them.', 'You can change or delete a trade on its own page.') }
    }
    const { taken, passed, told } = ask.trade || ask.last !== null || names(ask) ? named(ask, of) : {}
    if (told) return { text: `That one is only in your words. You can change or delete ${tradeWords({ day: told.data.day, minute: told.data.entryMin, side: told.data.direction, symbol: told.data.instrument }, of)} on its page.`, entry: told.id }
    if (passed) return { text: `I don’t change your journal. You can do it on the page of ${tradeWords(passed, of)}.`, entry: passed.id }
    if (taken) return { text: say(`I won’t touch ${tradeWords(taken, of)}.`, taken.seen.fromFile && 'It’s a real fill from your file, and your numbers count it.', 'You can change or delete it on its page.'), entry: taken.id }
    return { text: 'I don’t change your journal. You can do that on the trade’s own page.' }
  }
  if (ORDERS.test(ask.said)) return { text: 'I can’t place, move or close anything. That’s yours to do.' }
  return { text: 'I can’t do that. I read your trades and your notes, and answer from them.' }
}

const GREETS = /^(?:hey+|hi+|hello|yo+|sup|gm|good (?:morning|afternoon|evening)|morning|what(?:'|’)?s up|wassup)\b/i
const THANKS = /\b(?:thanks?|thank you|thx|ty|appreciate)\b/i
const BYE = /^(?:bye|gn|good ?night|later|see (?:ya|you)|peace|night|cya)\b/i
const FINE = /^(?:ok(?:ay)?|k|cool|nice|got it|alright|bet|word|facts|true|lol|lmao|haha+|yes|yep|yeah|no|nah|nvm|never ?mind|good|great|perfect|damn|wow)\b[\s\w]{0,14}[.!]*$/i
const WHO = /\b(?:who|what) (?:are|r|made|built|is) (?:you|u|q)\b/i
const HERE = /^(?:(?:are )?(?:you|u|q) (?:still )?(?:there|here|up|awake|on)|how (?:are|r) (?:you|u)(?: (?:doing|today))?)\b[\s?.!]*$/i
const HELP = /^(?:help(?: me)?|what (?:can|do|does) (?:you|u|q) do|how (?:do|does) (?:you|u|q|this) work|what can i (?:ask|say)(?: you)?|what do i (?:ask|say))[\s?.!]*$/i
const ABOUT = /\b(?:you|u|q)\b/i
/** Small talk; null: it is none, and Q did not get it. */
export function chatOf(asked: string): Answer | null {
  const text = asked.trim().replace(/^(?:hey |yo )?q[,.!:]*\s+/i, '')
  if (WHO.test(text)) return { text: 'I’m Q. I read your trades and the notes you let me see, and answer from them.' }
  if (HERE.test(text)) return { text: 'Here.' }
  if (HELP.test(text)) return { text: 'Ask me about a day, a setup or a trade. Or tell me one, and it’s in your journal.' }
  if (THANKS.test(text)) return { text: 'Anytime.' }
  if (GREETS.test(text)) return { text: 'Hey.' }
  if (BYE.test(text)) return { text: 'Later.' }
  if (FINE.test(text)) return { text: 'OK.' }
  return ABOUT.test(text) && text.split(/\s+/).length < 8 ? { text: 'Noted.' } : null
}

/** The figures of a journal, each in a line: no lesson is about one. */
const FIGURES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bexpectancy\b/i, 'What one trade brings on average, winners and losers together.'],
  [/\bprofit factor\b/i, 'What your winners made, divided by what your losers lost.'],
  [/\bdrawdown\b/i, 'How far you fell from your high before you made a new one.'],
  [/\br(?: multiples?)?$|\br multiples?\b/i, 'What a trade made or lost, counted in what you risked on it. 2R is twice the risk.'],
  [/\b(?:risk (?:to )?reward|rr)\b/i, 'What a trade can make beside what it can lose. 2 to 1 is twice as much.'],
  [/\bwin ?rate\b/i, 'How many of your trades won, out of all that won or lost. Breakevens are named beside it.']
]
/** The levels he asks about, each with its own meaning: "what is bsl", "bsl vs ssl", "what is the asia high". */
function levelsIn(asked: string): Array<{ name: string; plain: string }> {
  const words = asked.toLowerCase()
  const found = [...parts.filter(([, said]) => said.test(words)).map(([name, , plain]) => ({ name, plain })), ...Object.entries(levels).filter(([id]) => new RegExp(String.raw`(?<![\w'])${id}(?:'?s)?(?![\w'])`).test(words)).map(([id, plain]) => ({ name: id.toUpperCase(), plain }))]
  const session = /\b(asian?|london|ny|new york)(?:'?s)? (?:session )?(high|low)\b/.exec(words)
  if (!session) return found
  const name = /^asia/.test(session[1]!) ? 'Asia' : session[1] === 'london' ? 'London' : 'New York'
  return [...found, { name: `${name} ${session[2]}`, plain: sessionLevel(name, session[2] as 'high' | 'low') }]
}
/** "What is an IFVG again": one plain line (learn/simply.ts), and when he last used one. */
export function defineOf(ask: Ask, of: Of): Answer {
  const worth = /\b(ticks?|points?|handles?)\b/.exec(ask.said)
  if (worth && !ask.tags.length) {
    const market = INSTRUMENTS[ask.market ?? 'MES']
    const flat = (cents: number): string => valueText(cents, 'net').replace(/^\+/, '')
    return { text: `One ${market.key} point is ${flat(market.pointValueCents)} a contract, and a tick is ${flat(market.pointValueCents / TICKS_PER_POINT)}.` }
  }
  const named = levelsIn(ask.said)
  // "What's the difference between an FVG and an IFVG": a line for each, and which of them it has none for.
  const several = [...new Set([...ask.tags, ...(ask.versus ?? []).flatMap((side) => side.tags ?? [])])]
  if (several.length > 1 && !named.length) {
    const lines = several.slice(0, 3).map((id) => {
      const name = tagName(id, of.config)
      const lesson = findLesson(name)
      return lesson ? `${name}: ${simply[lesson.id]?.plain ?? lesson.summary}` : `${name}: I don’t have a plain line for it.`
    })
    return { text: lines.join('\n') }
  }
  const last = ask.tags.length === 1 ? of.taken.filter((row) => row.tags.includes(ask.tags[0]!)).at(-1) : undefined
  const lastOne = last ? `Your last one with it was ${tradeWords(last, of)}.` : ''
  if (named.length === 1) return { text: say(named[0]!.plain, lastOne), ...(findLesson(ask.said) ? { topic: findLesson(ask.said)!.id } : {}) }
  if (named.length) return { text: named.map(({ name, plain }) => `${name}: ${plain}`).join('\n') }
  const figure = FIGURES.find(([word]) => word.test(ask.said))
  if (figure && !ask.tags.length) return { text: figure[1] }
  const found = findLesson(of.asked) ?? findLesson(ask.said) ?? ask.tags.map((id) => findLesson(tagName(id, of.config))).find(Boolean)
  // The lessons on how to work are found by words of his mind too: none of them says what "discipline" is.
  const lesson = found?.category === 'Process' && !/\b(?:r|r multiples?|risk management|sample size|backtest\w*)\b/.test(ask.said) ? undefined : found
  if (!lesson) return { text: 'I don’t have a plain line for that one. Learn may have a page on it.', lost: true }
  return { text: say(simply[lesson.id]?.plain ?? lesson.summary, lastOne), topic: lesson.id }
}
