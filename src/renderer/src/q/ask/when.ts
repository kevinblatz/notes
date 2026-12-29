/**
 * The days and the clock a question to Q names, for `ask/read.ts`: "last week", "in december",
 * "since monday", "on fridays", "before 9", "after lunch". One day and every clock are read by
 * shared/timeWindow.ts, the reader the notes answer with; what is read here is only what that one
 * has no answer for: more days than one, and a clock on no day at all.
 *
 *   readDays(text, now)              each stretch of days he names, left to right
 *   readWeekdays(text)               "fridays": every one of them, never the last one
 *   readClocks(text, now, sessions)  each stretch of the clock, in minutes of the Chicago day
 *   lastSession(day)                 the session a day off stands for: "yesterday" on a Monday is Friday
 *
 * Every piece comes back with where it stands in `text`, so that no word is read twice and none is
 * passed over. A week is Monday to Sunday; asked on a Sunday, last week is the one that just ended.
 */
import { byWord } from '@shared/byWord'
import { ctParts, CT } from '@shared/bias/clock'
import { dayName, dayOfWords, parseTimeWindow, type Sessions } from '@shared/timeWindow'
import { addDays, mondayOf, monthKey, weekdayOf, zonedMoment } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'

export interface Days {
  from: DayKey
  to: DayKey
  /** As an answer names it in the middle of a sentence: "today", "this week", "Tue Jan 12", "December". */
  label: string
  /** "This morning": the part of the day it names, in minutes of the Chicago day. */
  part?: readonly [number, number]
  /** Its own date, for what he wrote, where the session is another: "yesterday" on a Monday is Sunday, and Friday for his trades. */
  written?: DayKey
  /** He said "Monday" and no more: the last one, or the next one when he asks what is ahead. */
  weekday?: true
}
export interface Clock {
  /** Minutes after midnight in Chicago, [from, to); a stretch from the evening before starts below 0. */
  from: number
  to: number
  label: string
}
interface At {
  at: number
  end: number
}
export type Found<T> = T & At

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const NAME_OF_DAY = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?'
const DATE = String.raw`(?:${MONTH})\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${MONTH})|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|the\s+\d{1,2}(?:st|nd|rd|th)`
/** One day, however he says it: enough to find it; timeWindow.ts reads it. */
const DAY = String.raw`(?:the\s+)?day\s+before\s+yesterday|yesterday|today|(?:(?:last|this)\s+)?(?:${NAME_OF_DAY})|${DATE}`
const COUNTS = byWord<number>({ a: 1, one: 1, two: 2, couple: 2, few: 3, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90 })
const MANY = String.raw`\d{1,3}|${Object.keys(COUNTS).join('|')}`
const countOf = (word: string): number => (/\d/.test(word) ? Number(word) : (COUNTS[word] ?? 0))

/** "Best month so far" names no month; "month so far" does. */
const A_KIND_OF = String.raw`(?<!\b(?:best|worst|biggest|good|bad|green|red|every|each|a|per|what|which|average|typical)\s)`

const startOfWeek = (day: DayKey): DayKey => mondayOf(day)
const week = (monday: DayKey, label?: string): Days => ({ from: monday, to: addDays(monday, 6), label: label ?? `the week of ${dayName(monday).slice(4)}` })
const lastOfMonth = (month: string): DayKey => addDays(`${monthKey(addDays(`${month}-28`, 4))}-01`, -1)
const month = (key: string, label: string): Days => ({ from: `${key}-01`, to: lastOfMonth(key), label })
const monthBefore = (day: DayKey, back = 1): string => {
  let key = monthKey(day)
  for (let n = 0; n < back; n++) key = monthKey(addDays(`${key}-01`, -1))
  return key
}

/** The nth such weekday of a month: Thanksgiving is the fourth Thursday of November. */
const nth = (year: number, m: number, weekday: number, count: number): DayKey => {
  const first = `${year}-${String(m).padStart(2, '0')}-01`
  return addDays(first, ((weekday - weekdayOf(first) + 7) % 7) + (count - 1) * 7)
}
const HOLIDAYS: ReadonlyArray<[words: string, day: (year: number) => DayKey]> = [
  ['(?:the )?day after thanksgiving|black friday', (y) => addDays(nth(y, 11, 4, 4), 1)],
  ['(?:the )?day before thanksgiving|thanksgiving eve', (y) => addDays(nth(y, 11, 4, 4), -1)],
  ['thanksgiving(?: day)?', (y) => nth(y, 11, 4, 4)],
  ['christmas eve|xmas eve', (y) => `${y}-12-24`],
  ['christmas(?: day)?|xmas', (y) => `${y}-12-25`],
  ["new years? eve|new year's eve|nye", (y) => `${y}-12-31`],
  ["new years?(?: day)?|new year's(?: day)?", (y) => `${y}-01-01`],
  ['halloween', (y) => `${y}-10-31`],
  ['labor day', (y) => nth(y, 9, 1, 1)],
  ['mlk(?: day)?', (y) => nth(y, 1, 1, 3)]
]
const HOLIDAY = HOLIDAYS.map(([words]) => words).join('|')

/** The session a day with no market stands for: Friday, for a Saturday or a Sunday. */
export function lastSession(day: DayKey): DayKey {
  const at = weekdayOf(day)
  return at === 0 ? addDays(day, -2) : at === 6 ? addDays(day, -1) : day
}

/**
 * Each stretch of days he names. A single day is read by timeWindow.ts; yesterday on a Monday is
 * Friday, and is named so. A day of the future comes back as it is: nothing is asked of it here.
 */
export function readDays(text: string, now: number): Array<Found<Days>> {
  const today = ctParts(now).day
  const found: Array<Found<Days>> = []
  let rest = text
  const take = (pattern: string, make: (m: RegExpExecArray) => Days | null): void => {
    for (const match of rest.matchAll(new RegExp(String.raw`(?<![\w'/-])(?:${pattern})(?![\w'/])`, 'g'))) {
      const days = make(match)
      if (!days) continue
      found.push({ ...days, at: match.index, end: match.index + match[0].length })
    }
    for (const { at, end } of found) rest = rest.slice(0, at) + '\u0000'.repeat(end - at) + rest.slice(end)
  }
  /** One day out of his words, as timeWindow.ts reads it. */
  const single = (words: string): DayKey | null => dayOfWords(words.trim(), today)?.day ?? null
  // On a Sunday evening the market is open again, and what he trades then is Monday's.
  const opened = weekdayOf(today) === 0 && ctParts(now).minutes >= 17 * 60 ? addDays(today, 1) : null
  const day = (key: DayKey): Days => (key === today && opened ? { from: opened, to: opened, label: 'today', written: key } : { from: key, to: key, label: key === today ? 'today' : dayName(key) })
  const holiday = (words: string): DayKey | null => {
    const named = HOLIDAYS.find(([how]) => new RegExp(`^(?:${how})$`).test(words))?.[1]
    if (!named) return null
    const year = Number(today.slice(0, 4))
    return named(year) <= today ? named(year) : named(year - 1)
  }
  /** The start of what "since" counts from. */
  const since = (words: string): DayKey | null => {
    const said = words.replace(/^the\s+(?=start|beginning)/, '').replace(/^(?:start|beginning)\s+of\s+/, '').trim()
    if (/^(?:this|the)\s+week$/.test(said)) return startOfWeek(today)
    if (/^last\s+week$/.test(said)) return addDays(startOfWeek(today), -7)
    if (/^(?:this|the)\s+month$/.test(said)) return `${monthKey(today)}-01`
    if (/^last\s+month$/.test(said)) return `${monthBefore(today)}-01`
    if (/^(?:this|the)\s+year$/.test(said)) return `${today.slice(0, 4)}-01-01`
    const named = new RegExp(`^(${MONTH})$`).exec(said)
    if (named) return `${monthNamed(named[1]!)}-01`
    return holiday(said) ?? single(said)
  }
  /** "2027-01" for "january": the latest up to now, or the year he says. */
  const monthNamed = (name: string, year?: string): string => {
    const at = MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3))) + 1
    const of = year ? (year.length === 2 ? 2000 + Number(year) : Number(year)) : at > Number(today.slice(5, 7)) ? Number(today.slice(0, 4)) - 1 : Number(today.slice(0, 4))
    return `${of}-${String(at).padStart(2, '0')}`
  }

  // "Since monday", "from the 4th on".
  take(String.raw`(?:ever\s+)?(?:since|starting)\s+(?:last\s+week|(?:the\s+)?(?:start|beginning)\s+of\s+(?:the|this|last)\s+(?:week|month|year)|(?:this|the|last)\s+(?:week|month|year)|${MONTH}(?!\s+\d)|${HOLIDAY}|${DAY})`, (m) => {
    const from = since(m[0].replace(/^(?:ever\s+)?(?:since|starting)\s+/, ''))
    return from && from <= today ? { from, to: today, label: `since ${dayName(from)}` } : null
  })
  // "From monday to wednesday", "nov 9 to nov 20", "between the 3rd and the 10th".
  take(String.raw`(?:from\s+|between\s+)?(${DAY})\s*(?:-|to|through|until|till|til|and)\s*(${DAY})`, (m) => {
    if (/\band\b/.test(m[0]) && !/^between\b/.test(m[0])) return null
    const [from, to] = [single(m[1]!), single(m[2]!)]
    return from && to && from < to ? { from, to, label: `${dayName(from)} to ${dayName(to)}` } : null
  })
  take(String.raw`(?:the\s+)?week\s+(?:of|after|before)\s+(${HOLIDAY}|${DAY})|(${HOLIDAY})\s+week|(?:the\s+)?week\s+of\s+(${MONTH}\s+\d{1,2})`, (m) => {
    const words = (m[1] ?? m[2] ?? m[3])!
    const of = holiday(words) ?? single(words)
    const beside = /week\s+after/.test(m[0]) ? 7 : /week\s+before/.test(m[0]) ? -7 : 0
    return of ? week(addDays(startOfWeek(of), beside)) : null
  })
  take(HOLIDAY, (m) => {
    const key = holiday(m[0])
    return key ? day(key) : null
  })
  const monday = startOfWeek(today)
  // On a Sunday the week he looks back on has just ended: this week and last week are that one, unless he sets one beside the other.
  const sunday = weekdayOf(today) === 0 && !/\b(?:this|the) week\b|\bthan last week\b/.test(text)
  take(String.raw`(?:the\s+)?week\s+before\s+last|two\s+weeks\s+ago`, () => week(addDays(monday, sunday ? -7 : -14)))
  take(String.raw`(?:(?:the|this|these)\s+)?(?:last|past|previous)\s+(${MANY})(?:\s+(?:of|or\s+so))?\s+(day|week|month)s?`, (m) => {
    const n = countOf(m[1]!)
    if (!(n >= 1 && n <= 366)) return null
    if (m[2] === 'month') return { from: addDays(today, -Math.round(n * 30.5) + 1), to: today, label: `the last ${n === 1 ? 'month' : `${n} months`}` }
    const days = m[2] === 'week' ? n * 7 : n
    return { from: addDays(today, -days + 1), to: today, label: `the last ${n === 1 ? m[2] : `${n} ${m[2]}s`}` }
  })
  take(String.raw`(?:last|previous)\s+week(?:'?s)?`, () => ({ ...week(sunday ? monday : addDays(monday, -7)), label: 'last week' }))
  // "Lately" is no date: the answer says the two weeks it took.
  take(String.raw`lately|recently|(?:these|the)\s+(?:last|past)\s+few\s+days|these\s+days`, () => ({ from: addDays(today, -13), to: today, label: 'the last 2 weeks' }))
  take(String.raw`next\s+week`, () => ({ ...week(addDays(monday, 7)), label: 'next week' }))
  take(String.raw`(?:over\s+|in\s+)?(?:the|this)\s+past\s+(week|month)`, (m) => ({ from: addDays(today, m[1] === 'week' ? -6 : -30), to: today, label: `the last ${m[1] === 'week' ? 7 : 31} days` }))
  take(String.raw`(?:for\s+|of\s+)?(?:this|the|my|our)(?:\s+(?:whole|entire))?\s+week(?:'?s)?|all\s+week|weekly|(?:this|the)\s+weeks?|${A_KIND_OF}week(?=\s+(?:recap|review|summary|so\s+far|in\s+review|pnl|total)\b)|(?<=\b(?:recap|review|summary)\s+)week`, () => ({ from: monday, to: today, label: 'this week' }))
  take(String.raw`(?:last|previous)\s+month(?:'?s)?`, () => month(monthBefore(today), 'last month'))
  take(String.raw`next\s+month`, () => month(monthKey(addDays(lastOfMonth(monthKey(today)), 1)), 'next month'))
  take(String.raw`(?:this|the|my)(?:\s+(?:whole|entire))?\s+month(?:'?s)?|all\s+month|monthly|${A_KIND_OF}month(?=\s+(?:recap|review|summary|so\s+far|pnl|total)\b)`, () => ({ from: `${monthKey(today)}-01`, to: today, label: 'this month' }))
  take(String.raw`(?:last|previous)\s+year(?:'?s)?`, () => { const y = Number(today.slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, label: 'last year' } })
  take(String.raw`(?:this|the|my)(?:\s+(?:whole|entire))?\s+year(?:'?s)?|all\s+year|ytd|year\s+to\s+date|yearly`, () => ({ from: `${today.slice(0, 4)}-01-01`, to: today, label: 'this year' }))
  // Saturday and Sunday, by the date: the one he is in, else the last one.
  take(String.raw`(?:(?:over|on|during|in|for|from|of|at)\s+)?(?:(?:the|this|last|past|next|my)\s+)*(?:whole\s+)?weekend`, (m) => {
    const saturday = addDays(startOfWeek(today), 5)
    const now = today >= saturday
    const from = /\bnext\b/.test(m[0]) ? addDays(saturday, now ? 7 : 0) : addDays(saturday, now && !/\blast\b/.test(m[0]) ? 0 : -7)
    return { from, to: addDays(from, 1), label: /\b(?:next|last)\b/.exec(m[0])?.[0].concat(' weekend') ?? 'the weekend' }
  })
  // "First week of december".
  take(String.raw`(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|last)\s+week\s+(?:of|in)\s+(${MONTH})(?:\s+(\d{4}))?`, (m) => {
    const key = monthNamed(m[2]!, m[3])
    const n = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3 }[m[1]!]
    const from = n === undefined ? addDays(lastOfMonth(key), -6) : addDays(`${key}-01`, n * 7)
    return { from, to: addDays(from, 6), label: `${dayName(from)} to ${dayName(addDays(from, 6))}` }
  })
  // Single days, with a date before a bare month: "dec 17" is no December.
  take(String.raw`(?:(?:on|for|from|of|about)\s+)?(?:${DAY})\s+(?:morning|afternoon|evening|night)|(?:(?:on|for|from|of|in|about)\s+)?(?:${DAY})(?:'?s)?|(?:${MANY})\s+days?\s+ago|tomorrow|tonight|next\s+(?:${NAME_OF_DAY})|this\s+(?:morning|afternoon|evening)|last\s+night`, (m) => {
    if (/^(?:sat|sun)$/.test(m[0]) && /^\s*(?:out|there|on|in|down|back|through)\b/.test(text.slice(m.index + m[0].length))) return null
    // "Fridays" is every one of them (readWeekdays); "friday's" is one.
    if (new RegExp(`(?:${NAME_OF_DAY})s$`).test(m[0]) && !/^(?:tues|thurs|weds)$|'s$/.test(m[0].split(' ').at(-1)!)) return null
    const words = m[0].replace(/^(?:on|for|from|of|in|about)\s+(?!the\s+\d)/, '').replace(/'?s$/, (s) => (/'s$|(?:yesterday|today)s$/.test(m[0]) ? '' : s))
    const named = dayOfWords(words, today)
    if (!named) return null
    const key = named.day
    if (/tomorrow/.test(m[0])) return { ...day(key), label: 'tomorrow' }
    if (named.span) {
      const part = /morning|afternoon|evening|night/.exec(words)?.[0] ?? ''
      return { from: key, to: key, part: named.span, label: /^(?:this|last|yesterday|tonight)\b/.test(words) ? words : `${key === today ? 'this' : dayName(key)} ${part}`.trim() }
    }
    if (/yesterday/.test(m[0])) {
      const session = lastSession(key)
      return { from: session, to: session, label: session === key && !/before/.test(m[0]) ? 'yesterday' : dayName(session), ...(session === key ? {} : { written: key }) }
    }
    return new RegExp(`^(?:${NAME_OF_DAY})$`).test(words) ? { ...day(key), weekday: true } : day(key)
  })
  take(String.raw`(?:(?:in|for|of|during|back\s+in|all\s+of|all)\s+)?(${MONTH})(?:'?s)?(?:\s+(?:of\s+)?(\d{4}|'\d{2}))?`, (m) => {
    // "May" is a month only where one can stand.
    if (m[1] === 'may' && !/^(?:in|for|of|during|back|all)\b/.test(m[0]) && m[0] !== rest.trim() && !/^\s*(?:recap|pnl|\?|$)/.test(text.slice(m.index + m[0].length))) return null
    if (/^(?:mar|march)$/.test(m[0]) && /^\s+(?:on|up|down)\b/.test(text.slice(m.index + m[0].length))) return null
    const key = monthNamed(m[1]!, m[2]?.replace("'", ''))
    return month(key, MONTHS[Number(key.slice(5, 7)) - 1]!.replace(/^./, (c) => c.toUpperCase()) + (key.slice(0, 4) === today.slice(0, 4) || (key < monthKey(today) && Number(today.slice(0, 4)) - Number(key.slice(0, 4)) === 1 && !m[2]) ? '' : ` ${key.slice(0, 4)}`))
  })
  take(String.raw`(?:in|all\s+of|for|during)\s+(20\d{2})`, (m) => ({ from: `${m[1]}-01-01`, to: `${m[1]}-12-31`, label: m[1]! }))
  return found.sort((a, b) => a.at - b.at)
}

const PLURAL = /(?<![\w'])(?:(?:on|every|all|my|each)\s+)?((mon|tues|wednes|thurs|fri|satur|sun)days|(?<=every\s+|each\s+)(mon|tues|wednes|thurs|fri|satur|sun)day)(?![\w'])/g
/** "Fridays", "every monday": 0 is Sunday. */
export function readWeekdays(text: string): Array<Found<{ weekday: number; label: string }>> {
  return [...text.matchAll(PLURAL)].map((m) => {
    const name = (m[2] ?? m[3])!
    return { weekday: ['sun', 'mon', 'tues', 'wednes', 'thurs', 'fri', 'satur'].indexOf(name), label: `${name[0]!.toUpperCase()}${name.slice(1)}days`, at: m.index, end: m.index + m[0].length }
  })
}

// ---------------------------------------------------------------- the clock

const HOURS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve'
const SAID_MINUTES = String.raw`o'?clock|(?:oh|o)\s+(?:one|two|three|four|five|six|seven|eight|nine)|(?:twenty|thirty|forty|fifty)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen`
const LIKE = String.raw`(?:(?:like|around|about|roughly|maybe|say|approximately|right)\s+)*`
const TIME = String.raw`(?:noon|midnight|(?:half|(?:a\s+)?quarter)\s+(?:past|after|to|till|til|of|before)\s+(?:\d{1,2}|${HOURS})|(?:the\s+)?(?:ny\s+|new\s+york\s+|market\s+)?(?:open(?:ing)?(?:\s+bell)?|closing\s+bell|close|bell)|lunch(?:\s?time)?|now|\d{1,2}[:.]\d{2}\s*(?:[ap]m)?(?:\s?ish)?|\d{3,4}\s*(?:[ap]m)?(?:\s?ish)?|\d{1,2}\s[0-5]\d(?![\d:.])|\d{1,2}\s*(?:[ap]m)?(?:\s?ish)?|(?:${HOURS})(?:\s+(?:${SAID_MINUTES}))?)`
/** The clock he means, when he says which: one Q does not read is refused in the reader's own words, never taken for Chicago's. */
const ZONED = String.raw`(?:\s+(?:(?:ct|cst|cdt|et|est|edt|central|eastern|chicago|new\s+york|nyc?|pt|pst|pdt|pacific|mt|mst|mdt|gmt|utc|bst|cet)(?!\s+(?:session|am|pm|open|killzone|kz|high|low))(?:\s+time)?|(?:mountain|london|uk|tokyo|local|my)\s+time))?`
/** After a bare number these make it a count of something, never a clock: "after 2 losses". */
const NO_COUNT = String.raw`(?!\s*(?:-?\s?(?:losses|loss|losers?|wins?|winners?|reds?|greens?|bad|good|straight|trades?|setups?|contracts?|micros?|points?|pts|ticks|r\b|minutes?|m\b|h\b|hours?|days?|weeks?|months?|percent|in\s+a\s+row|or\s+more|consecutive|stops?|stopouts?|dollars|k\b|x\b|of\b|more\b|tries|shots|a\s+day|per\b|max\b))\b)`
const PLACE = '(?:between|from|at|around|about|near)'
const BOUND = '(?:after|since|before|until|till|til|past|by|earlier\\s+than|later\\s+than|prior\\s+to|no\\s+later\\s+than|from)'
const SESSION = String.raw`(?:london|asia|asian|ny\s+am|ny\s+pm|new\s+york\s+am|new\s+york\s+pm|am|pm|morning|afternoon)\s+(?:session|killzone|kz)|silver\s+bullet\s+(?:window|hour|time)|ny\s+am|ny\s+pm`
const PATTERNS: ReadonlyArray<[pattern: string, said: (m: RegExpExecArray) => string]> = [
  [String.raw`(?:${PLACE}\s+)?${LIKE}(${TIME})\s*(?:-|to|and|until|till|til|through)\s*${LIKE}(${TIME})(?:(?<=\d[:.]?\d\d)|${NO_COUNT})${ZONED}`, (m) => m[0]],
  [String.raw`(?:from\s+)?(${TIME})\s+(?:(?:and|or)\s+(?:on|later|after|onwards?|earlier|before)(?!\s+${LIKE}${TIME})|onwards?|on(?=\s*$))`, (m) => m[0]],
  [String.raw`(?:at\s+or\s+)?${BOUND}\s+${LIKE}(${TIME})${NO_COUNT}${ZONED}`, (m) => m[0].replace(/^at\s+or\s+/, '').replace(/^(?:earlier\s+than|prior\s+to|no\s+later\s+than)/, 'before').replace(/^later\s+than/, 'after').replace(/^from(?=\s)/, 'since')],
  [String.raw`(?:right\s+)?(?:on|off|into)\s+(?:the\s+)?(?:ny\s+|market\s+)?(?:open(?:ing\s+bell)?|close|closing\s+bell|bell)(?!\s+(?:of|to|at|position|trade|above|below|over|under)\b)`, (m) => m[0].replace(/^(?:right\s+)?(?:on|off|into)/, 'at')],
  [String.raw`(?:at|around|about|near|right\s+at)\s+${LIKE}(${TIME})${NO_COUNT}${ZONED}`, (m) => m[0]],
  [String.raw`(?:(?:in|during|over|for)\s+)?(?:the\s+|my\s+)?(?:first|last(?=[^,.?]*\sof\s+(?:the|my)\s+(?:day|session)))\s+(?:(?:half(?:\s+an?)?|\d{1,3}|two|three|ten|fifteen|twenty|thirty|forty\s?-?\s?five|sixty|ninety|couple(?:\s+of)?)\s+)?(?:hours?|minutes?)(?:\s+of\s+(?:the\s+|my\s+)?(?:day|session|trading(?:\s+day)?))?(?!\s+(?:candle|chart|fvg|ifvg|bar|high|low))`, (m) => m[0]],
  [String.raw`(?:(?:in|during|over|through|for|from|at)\s+)?(?:the\s+|my\s+)?(${SESSION})`, (m) => `during the ${m[1]!.replace(/\s+(?:window|hour|time)$/, '')}`],
  [String.raw`(?:(?:in|during|over)\s+(?:the\s+)?)(london|asia)(?!\s+(?:high|low|range))|(london|asia)(?=\s+(?:longs?|shorts?|trades?|scalps?|entries|record|versus|or|and|than)\b|\s*$|\s*\|)`, (m) => `during ${m[1] ?? m[2]}`],
  [String.raw`(?:(?:in|during|over)\s+)?(?:the\s+)?(?:overnight(?:\s+session)?|globex|eth)(?!\s+(?:highs?|lows?|range|inventory|hold))`, () => 'overnight'],
  [String.raw`(?:(?:in|during|over|at|through)\s+)?(?:the\s+)?(?:ny\s+|new\s+york\s+)?lunch(?:\s?time|\s+hours?)?`, () => 'during lunch'],
  [String.raw`(?:(?:in|during)\s+)?(?:the\s+)?pre\s?-?\s?market(?!\s+(?:high|low))`, () => 'premarket'],
  [String.raw`(?:in|during)\s+the\s+((?:early\s+|late\s+)?(?:morning|afternoon|evening))|((?:early|late)\s+(?:mornings?|afternoons?))|(?<=\bthe\s+)(mornings?|afternoons?)|(mornings|afternoons|evenings)|(morning|afternoon)(?=\s+(?:longs?|shorts?|trades?|trading|entries|session|or\b|versus\b)|\s*$)`, (m) => `in the ${(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5])!.replace(/s$/, '')}`]
]

/** A weekday in the winter: a clock is read on it alone, so that no day of his turns it round. */
const A_DAY = '2026-01-14'
const DAY_START = zonedMoment(2026, 1, 14, 0, 0, 0, CT)
const DAY_AFTER = zonedMoment(2026, 1, 16, 12, 0, 0, CT)

/** Each stretch of the clock he names, by the one reader of clocks. A clock in no words of it ("9:26" alone) is a trade's, and is not read here. */
export function readClocks(text: string, sessions?: Sessions): Array<Found<Clock> | (At & { problem: string })> {
  const found: Array<Found<Clock> | (At & { problem: string })> = []
  let rest = text
  for (const [pattern, said] of PATTERNS) {
    for (const match of rest.matchAll(new RegExp(String.raw`(?<![\w'.:/-])(?:${pattern})(?![\w':/])`, 'g'))) {
      const place = { at: match.index, end: match.index + match[0].length }
      if (found.some((other) => place.at < other.end && other.at < place.end)) continue
      const words = said(match)
      const window = parseTimeWindow(`${A_DAY} ${words}`, DAY_AFTER, CT, sessions)
      if (!window) continue
      if ('problem' in window) {
        found.push({ ...place, problem: window.problem })
        continue
      }
      const label = words === 'overnight' ? words : /^during\s/.test(words) ? sessionName(words.replace(/^during\s+(?:the\s+)?/, '')) : clockWords(window.label)
      // One side of a day runs to its end, on whichever clock he asks.
      const from = /^(?:before|until)\b/.test(label) ? 0 : Math.round((window.from - DAY_START) / 60_000)
      const to = /^(?:after|since)\b/.test(label) ? 1440 : Math.round((window.to - DAY_START) / 60_000)
      if (from <= 0 && to >= 1440) continue
      found.push({ ...place, from, to, label: label.replace(/^since\b/, 'from') + (label.startsWith('since') ? ' on' : '') })
    }
    for (const { at, end } of found) rest = rest.slice(0, at) + '\u0000'.repeat(end - at) + rest.slice(end)
  }
  return found.sort((a, b) => a.at - b.at)
}

/** "London", "New York AM", "lunch": a session as an answer names it. */
const sessionName = (words: string): string =>
  words
    .replace(/\s+(?:session|killzone|kz)$/, '')
    .replace(/^(?:ny|new\s+york)\s+(am|pm)$/, (_, half: string) => `New York ${half.toUpperCase()}`)
    .replace(/^(am|pm)$/, (half) => `the ${half.toUpperCase()} session`)
    .replace(/^asian$/, 'asia')
    .replace(/^(?:london|asia)$/, (name) => name[0]!.toUpperCase() + name.slice(1))
/** "Wed Jan 14 · before 9:00 AM CT" as an answer says it: "before 9 AM"; a stretch as "9:30–10:15 AM", a word as his: "lunch". */
const clockWords = (label: string): string =>
  label
    .replace(/^[^·]*·\s*/, '')
    .replace(/\s*\([^)]*\)$/, '')
    .replace(/ CT$/, '')
    .replace(/^([a-z][^,]*), .*$/i, '$1')
    .replace(/(\d):00(?=\s?[AP]M|–)/g, '$1')

/** "Monday" when he asks what is ahead: the next one, never the one behind him. */
export function ahead(days: Days, today: DayKey): Days {
  if (!days.weekday || days.from > today) return days
  const from = addDays(days.from, 7 * Math.ceil((Date.parse(today) - Date.parse(days.from) + 86_400_000) / (7 * 86_400_000)))
  return { from, to: from, label: dayName(from).slice(0, 3) === dayName(days.from).slice(0, 3) ? WEEKDAY[weekdayOf(from)]! : dayName(from) }
}
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
