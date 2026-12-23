/**
 * A stretch of time asked about in words: "give me what happened between the time of 9:30 and
 * 10:15", "what did I write yesterday from 2 to 3 pm", "around 9:42", "this morning".
 *
 *   parseTimeWindow(text, now, zone, sessions)   the window, a refusal with a plain reason, or null for none
 *
 * Times:   "between A and B", "from A to B", "A to B", "A-B", "A until B"; "at 9:42" and "around 9:42"
 *          are that minute and five minutes either side; "after 9:30" and "since 9:30" run to the end
 *          of the day, "before 10" and "until 10" from its start. A clock is read as typed ("9:30",
 *          "930", "9.30", "10am", "2:30 pm", "14:05", "nine thirty"); one "am" or "pm" serves both
 *          ends ("1 to 2:30 pm"). With neither, a clock is on a trader's day: 1 to 5 the afternoon,
 *          6 to 11 the morning, 12 noon; today, a window that has not begun yet is the other half
 *          of the day when that one has ("from 2 to 3" at 10 AM is 2 to 3 AM). An end before its
 *          start is the next morning only when it is clearly overnight ("from 6 pm to 2 am");
 *          otherwise it is refused. A bare "9" is a clock after "between" or "from", or with a day
 *          after "at", "around", "after", "since", "before" or "until" ("today at 9"); "yesterday
 *          9-10", "8 to 9 what happened" and "after 10" at the end of what he says are clocks too.
 * Said:    "from like 9 to around 10", "830ish", "8 30" and "eight thirty" are those clocks. The open is
 *          8:30 and the close 3:00 (Chicago); lunch, London, Asia and the New York sessions are the
 *          windows of his journal (`sessionsOf`); around the open or the close is fifteen minutes
 *          either side. "The first hour" runs from the open, "the last 30 minutes" up to now,
 *          "overnight" from 5 PM the evening before to the open, "from 9 on" to the end of the day.
 * Day:     today (the calendar date on that clock, never the trading day that starts at 5 PM),
 *          yesterday, a weekday (the latest one up to today; "last Tuesday" before today; "this
 *          Tuesday" this week), a date ("12/17", "Dec 17", "the 17th", "2026-12-17"; with no year or
 *          month, the latest one up to today), "two days ago". The morning of any of them is midnight
 *          to noon ("late morning" from 10, "early morning" to 8:30), the afternoon noon to 5 PM, the
 *          evening 5 PM to midnight, the night (and "last night") to 4 AM. With no day the clock is
 *          today's; a day alone is the whole day, unless he names a time that cannot be read ("after
 *          the sweep"): that is refused, never widened to the whole day. A day, a week or a part of a
 *          day that is left over once the window is read ("the 40th", "midday", "last week") is
 *          refused too, by its name, and never answered with another day.
 * Clock:   Chicago time (CT) unless he says ET, EST, EDT, Eastern, New York time, or NY right after a
 *          clock: then the window is read on New York's clock and its label shows both. Any other
 *          zone is refused; "pt" and "mt" are a zone only right after a clock ("10:15 PT"), since "20
 *          pt" is points.
 *
 * The window is [from, to) in ms UTC, and its label names the clock: "Thu Dec 17 · 9:30–10:15 AM CT".
 */
import { clockLabel, CT, ctParts } from './bias/clock'
import { addDays, isDayKey, journalClock, parseClock, shiftWindows, weekdayOf, zonedMoment } from './trades/time'

export const ET = 'America/New_York'

export interface TimeWindow {
  /** The first moment in it (ms UTC). */
  from: number
  /** The first moment after it (ms UTC). */
  to: number
  /** The calendar day it starts on, on its clock (YYYY-MM-DD). */
  day: string
  /** The clock it was asked on: Chicago, or New York when he said so. */
  zone: string
  /** "Thu Dec 17 · 9:30–10:15 AM CT". */
  label: string
  /** The words read as the window: "between 9:30 and 10:15 today". */
  asked: string
}

export interface WindowRefusal {
  problem: string
  asked: string
}

const DAY_MINUTES = 1440

const two = (n: number): string => (n < 10 ? `0${n}` : String(n))
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const monthOf = (name: string): number => MONTH_NAMES.findIndex((m) => name.toLowerCase().startsWith(m.toLowerCase())) + 1

// Spoken clocks: "nine thirty", "ten fifteen", "nine oh five", "ten o'clock", "eleven".
const HOUR_WORDS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ')
const UNIT_WORDS = 'one two three four five six seven eight nine'.split(' ')
const TEEN_WORDS = 'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS_WORDS = ['twenty', 'thirty', 'forty', 'fifty']
/** What he says before a clock and means nothing by: "from like 9", "at right around 9:42". */
const FILLER = '(?:like|around|about|roughly|maybe|say|approx(?:imately)?|sometime|somewhere|right|just)'
const SPOKEN_CLOCK = new RegExp(
  String.raw`\b(between|from|at|around|about|and|to|until|till|til|after|since|before|by)\s+(?:${FILLER}\s+)*(${HOUR_WORDS.join('|')})(?:\s+(o'?clock|(?:oh|o)\s+(?:${UNIT_WORDS.join('|')})|(?:${TENS_WORDS.join('|')})(?:[\s-](?:${UNIT_WORDS.join('|')}))?|${TEEN_WORDS.join('|')}))?\b`,
  'g'
)

function spokenMinutes(words: string | undefined): number | null {
  if (!words || /o'?clock/.test(words)) return 0
  const parts = words.split(/[\s-]+/)
  if (parts[0] === 'oh' || parts[0] === 'o') return UNIT_WORDS.indexOf(parts[1]!) + 1
  const teen = TEEN_WORDS.indexOf(parts[0]!)
  if (teen >= 0) return 10 + teen
  const tens = TENS_WORDS.indexOf(parts[0]!)
  return tens < 0 ? null : (tens + 2) * 10 + (parts[1] ? UNIT_WORDS.indexOf(parts[1]) + 1 : 0)
}

/** "between nine thirty and ten fifteen" as "between 9:30 and 10:15". Bare number words elsewhere ("two trades") are left alone. */
function spokenClocks(text: string): string {
  return text.replace(SPOKEN_CLOCK, (whole, cue: string, hour: string, rest: string | undefined) => {
    const minutes = spokenMinutes(rest)
    if (minutes === null) return whole
    const clock = HOUR_WORDS.indexOf(hour) + 1
    // "After two" may count losses: a bare hour, as if typed.
    return !rest && /^(?:til|after|since|before|by)$/.test(cue) ? `${cue} ${clock}` : `${cue} ${clock}:${two(minutes)}`
  })
}

/** A clock as he typed it, with "am"/"pm" if any: "9:30", "930", "9.30", "10am", "2:30 pm", "noon". */
const CLOCK = String.raw`(?:noon|midnight|\d{3,4}(?!\d)(?:\s*[ap]m\b)?|\d{1,2}(?:[:.]\d{2})?(?!\d)(?:\s*[ap]m\b|[ap]\b)?)`
/** What makes a pair of numbers a count, not a time: "between 1 and 2 contracts", "4-5 trades". */
const COUNTED = String.raw`(?!\s*(?:contracts?|trades?|points?|pts?|ticks?|handles?|losses|loss|losers?|winners?|wins?|r\b|rr\b|minutes?|mins?|m\b|hours?|hrs?|h\b|days?|weeks?|x\b|k\b|%|percent|lots?|times|accounts?|charts?|candles?|setups?|levels?|things?|entries|examples?|micros?|minis?|(?:st|nd|rd|th)\b)\b)`
const RANGE = new RegExp(String.raw`(?:\b(between|from|around)\s+)?\b(${CLOCK})\s*(?:-|–|—|\band\b|\bto\b|\buntil\b|\btill\b|\btil\b|\bthrough\b|\bthru\b)\s*(${CLOCK})${COUNTED}`)
const AROUND = new RegExp(String.raw`\b(at|around|about|near|circa)\s+(${CLOCK})${COUNTED}`)
/** The words before a bare hour with a day that make it a clock: "today at 9", never "today about 2 things". */
const AT_WORD = /^(?:at|around)$/
/** "after 9:30", "since 930", "before 10 am", "until 11". */
const BOUND = new RegExp(String.raw`\b(after|since|before|until|till|til)\s+(${CLOCK})${COUNTED}`, 'g')
const BOUND_WORD = /\b(?:after|since|before|until|till|til)\b/
/** A clock that says it is one: "9:30", "10am", "930", "noon". A bare "9" is a clock only after "between" or "from", or with a day after "at", "around" or one side of it. */
const EXPLICIT = /[:.]\d\d|[ap]m?\b|^\d{3,4}$|noon|midnight/

// ---------------------------------------------------------------- a clock as he says it

/** The words before a clock that place it. */
const CUE = '(?:between|from|and|to|until|till|til|through|thru|after|since|before|at|around|about|near|by)'
const ISH = new RegExp(String.raw`(\b${CUE}\s+(?:${FILLER}\s+)*)?\b(\d{1,2}(?:[:.]\d{2}|\d{2})?)[\s-]?ish\b`, 'g')
const APART = new RegExp(String.raw`(\b${CUE}\s+(?:${FILLER}\s+)*)(\d{1,2})\s([0-5]\d)(?![\d:.])${COUNTED}`, 'g')
const FILLED = new RegExp(String.raw`\b(${CUE})\s+(?:${FILLER}\s+)+(?=${CLOCK}${COUNTED})`, 'g')
const LOOSELY = new RegExp(String.raw`\b(?:like|roughly|maybe|say|approx(?:imately)?|sometime|somewhere)\s+(?=${CLOCK}${COUNTED})`, 'g')

const HOUR = String.raw`(\d{1,2}|${HOUR_WORDS.join('|')})(?![:.]?\d)`
const hourOf = (word: string): number => (/\d/.test(word) ? Number(word) : HOUR_WORDS.indexOf(word) + 1)
const HALF_PAST = new RegExp(String.raw`\b(half|(?:a\s+)?quarter)\s+(past|after|to|till|til|of|before)\s+${HOUR}`, 'g')
const TO_THE_END = new RegExp(String.raw`\b(?:(?:from|starting(?:\s+at)?|since)\s+)?(${CLOCK})\s+(?:onwards?|on(?!\s+(?:the|my|a|an|mes|mnq|es|nq|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b)(?=\s*(?:$|[?.!,]|today|yesterday))|(?:and|or)\s+(?:later|after|on)\b(?!\s+${CLOCK}))`, 'g')
const FROM_THE_START = new RegExp(String.raw`\b(${CLOCK})\s+(?:and|or)\s+(?:earlier|before)\b(?!\s+${CLOCK})`, 'g')
const TILL_NOW = new RegExp(String.raw`\b(?:from|since|between)\s+(${CLOCK})\s+(?:to|until|till|til|and)\s+(?:right\s+)?now\b`, 'g')
const FIRST_APART = /\b(\d{1,2})\s([0-5]\d)(?=\s*(?:-|–|to|until|till|til)\s*\d)/g

/** "Half past nine", "quarter to ten": 9:30, 9:45. */
function partClocks(text: string): string {
  return text.replace(HALF_PAST, (whole, part: string, way: string, hour: string) => {
    const minutes = hourOf(hour) * 60 + (/^(?:to|till|til|of|before)$/.test(way) ? -1 : 1) * (part === 'half' ? 30 : 15)
    return hourOf(hour) >= 1 && hourOf(hour) <= 12 && !(part === 'half' && way !== 'past' && way !== 'after') ? `${Math.floor(minutes / 60) || 12}:${two(minutes % 60)}` : whole
  })
}

/** "From like 9 to around 10 30", "830ish", "from 9 on": the same clocks, without what he says around them. */
function plainClocks(text: string): string {
  return text
    .replace(/\b(?:up\s+)?(?:until|till|til)\s+(?:right\s+)?now\b|\bso far\b/g, ' ')
    .replace(TILL_NOW, 'since $1')
    .replace(FIRST_APART, (whole, hour: string, minutes: string) => (Number(hour) >= 1 && Number(hour) <= 12 ? `${hour}:${minutes}` : whole))
    .replace(TO_THE_END, 'since $1')
    .replace(FROM_THE_START, 'before $1')
    .replace(new RegExp(String.raw`\b(past|by)\s+(?=${CLOCK}${COUNTED})`, 'g'), (_, word: string) => (word === 'by' ? 'before ' : 'after '))
    .replace(ISH, (_, cue: string | undefined, clock: string) => `${cue ?? 'around '}${clock}`)
    .replace(APART, (whole, cue: string, hour: string, minutes: string) => (Number(hour) >= 1 && Number(hour) <= 12 ? `${cue}${hour}:${minutes}` : whole))
    .replace(FILLED, '$1 ')
    .replace(LOOSELY, 'around ')
}

/** The regular session on New York's clock is 9:30 to 4:00: 8:30 to 3:00 in Chicago. */
const OPEN_ET = 570
const CLOSE_ET = 960
/** A session's first and last minute on Chicago's clock, by the id of its window in the journal; one that starts after it ends began the evening before. */
export type Sessions = Readonly<Record<string, readonly [number, number]>>
/** The sessions a new journal starts with (trades/defaults.ts), on Chicago's clock. */
const SESSIONS: Sessions = { asia: [1020, 60], london: [60, 360], 'ny-am': [360, 660], 'ny-lunch': [660, 720], 'ny-pm': [720, 960], 'sb-am': [540, 600], 'sb-pm': [780, 840] }
/** The journal's own windows on Chicago's clock, for `parseTimeWindow`. */
export function sessionsOf(windows: ReadonlyArray<{ id: string; startMin: number; endMin: number }>, zone: string, at: number): Sessions {
  return { ...SESSIONS, ...Object.fromEntries(shiftWindows(windows, zone, CT, at).map((window) => [window.id, [window.startMin, window.endMin] as const])) }
}
/** What he calls each of them, after "during", "in" or "over". Lunch has its own rules (LUNCHTIME). */
const SESSION_WORDS: ReadonlyArray<[id: string, words: string]> = [
  ['sb-pm', '(?:the\\s+)?pm\\s+silver\\s+bullet|silver\\s+bullet\\s+pm'],
  ['sb-am', '(?:am\\s+)?silver\\s+bullet(?:\\s+am)?'],
  ['ny-am', '(?:ny|nyc|new\\s+york)\\s+am(?:\\s+(?:session|killzone|kz))?|am\\s+session|morning\\s+session'],
  ['ny-pm', '(?:ny|nyc|new\\s+york)\\s+pm(?:\\s+(?:session|killzone|kz))?|pm\\s+session|afternoon\\s+session'],
  ['london', '(?:london|ldn)(?:\\s+(?:session|killzone|kz))?'],
  ['asia', '(?:asia|asian|tokyo)(?:\\s+(?:session|killzone|kz))?']
]
/** After a session's name these make it a level or a moment of it, never the stretch itself. */
const NOT_THE_SESSION = '(?!\\s+(?:highs?|lows?|range|sweep|sweeps|open|close|liquidity|raid|was|were|swept|took|ran)\\b)'

const WHOSE = String.raw`(?:(?:ny|nyc|new york|market|markets|cash|us|stock market|rth|session)\s+)?`
const OPENING = String.raw`${WHOSE}(?:opening\s+bell|open(?:ing)?|bell)\b(?!\s+(?:range|print|gap|drive|price|candle|fvg|ifvg|high|low|interest|trades?|positions?|levels?|of|long|short)\b)`
const CLOSING = String.raw`${WHOSE}(?:closing\s+bell|close)\b(?!\s+(?:above|below|over|under|inside|outside|back|through|of|to|by|it|the|my|in|on|out)\b)`
const LUNCHTIME = String.raw`(?:(?:ny|new york)\s+)?lunch(?:\s?time|\s+hours?|\s+session)?\b(?!\s+(?:high|low|range|trades?|chop|long|short|sweep)\b)`
const PLACED_AT = String.raw`\b(?:right\s+)?(?:at|around|about|near|on)\s+(?:the\s+)?`
const PREMARKET = /\b(?:(?:in|during)\s+)?(?:the\s+)?pre[\s-]?market\b(?!\s+(?:high|low|range|levels?)\b)/g
const MANY: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, couple: 2, 'couple of': 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, 'forty-five': 45, sixty: 60, ninety: 90 }
/** "The last hour", "past 30 minutes", "the first 15 min", "the last hour of the day"; never "the last 5 minute candle". */
const STRETCH = new RegExp(
  String.raw`\b(?:(?:in|during|over|for|within)\s+)?(?:the\s+)?(last|past|first)\s+(?:(half(?:\s+an?)?|\d{1,3}|${Object.keys(MANY).sort((a, b) => b.length - a.length).join('|')})\s+)?(hours?|hrs?|minutes?|mins?)\b(\s+of\s+(?:the\s+|my\s+)?(?:day|session|rth|trading|trading day))?(?!\s+(?:candles?|charts?|fvg|ifvg|bars?|high|low|close|open|ob|tf|timeframe)\b)`
)

/** A stretch he names by a word: its first and last minute on the clock he asks on, and the word. */
interface Called {
  span: [number, number]
  called: string
}

/** "The last 30 minutes": how many, and what it is counted from. Null for one with no number to it ("the last few minutes"). */
function stretchOf(text: string): { words: string; minutes: number; from: 'open' | 'close' | 'now'; called: string } | null {
  const match = STRETCH.exec(text)
  if (!match) return null
  const [words, side, many, unit, ofDay] = match as unknown as [string, string, string | undefined, string, string | undefined]
  const hours = unit.startsWith('h')
  if (!many && (!hours || unit.endsWith('s'))) return null
  const half = many?.startsWith('half') ?? false
  const count = !many ? 1 : half ? 0.5 : (MANY[many] ?? Number(many))
  const minutes = Math.round(count * (hours ? 60 : 1))
  if (!(minutes >= 1 && minutes <= 720)) return null
  const said = minutes % 60 === 0 && hours ? (minutes === 60 ? 'hour' : `${minutes / 60} hours`) : `${minutes} minutes`
  return { words: words.trim(), minutes, from: side === 'first' ? 'open' : ofDay ? 'close' : 'now', called: `the ${side === 'first' ? 'first' : 'last'} ${said}` }
}

/**
 * The open, the close and lunch as clocks, so that they are read like any other: "after the open" is
 * "after 8:30 am". A word that is a stretch of its own ("during lunch", "around the open") comes back
 * as that stretch.
 */
function namedClocks(text: string, zone: string, sessions: Sessions): { text: string; stretch: Called | null } {
  const ahead = zone === ET ? 60 : 0
  const [open, close] = [OPEN_ET - 60 + ahead, CLOSE_ET - 60 + ahead]
  const lunch = sessions['ny-lunch'] ?? SESSIONS['ny-lunch']!
  const [noon, after] = [lunch[0] + ahead, lunch[1] + ahead]
  const say = (minutes: number): string => clockLabel(minutes).toLowerCase()
  let stretch: Called | null = null
  /** `called`: the word for the label, else the one he used. */
  const whole = (pattern: RegExp, span: [number, number], called: string | null): void => {
    text = text.replace(pattern, (_: string, said: unknown) => {
      stretch ??= { span, called: called ?? String(said).trim() }
      return ' '
    })
  }
  const first = stretchOf(text)
  if (first && first.from !== 'now') {
    text = text.replace(first.words, ' ')
    stretch = { span: first.from === 'open' ? [open, open + first.minutes] : [close - first.minutes, close], called: first.called }
  }
  text = text
    .replace(/\bopen to close\b/g, `from ${say(open)} to ${say(close)}`)
    .replace(PREMARKET, `before ${say(open)}`)
    .replace(new RegExp(String.raw`\b(after|since|before|until|till|til|by)\s+(?:the\s+)?${OPENING}`, 'g'), (_, word: string) => `${word === 'by' ? 'before' : word} ${say(open)}`)
    .replace(new RegExp(String.raw`\b(after|since|before|until|till|til|by)\s+(?:the\s+)?${CLOSING}`, 'g'), (_, word: string) => `${word === 'by' ? 'before' : word} ${say(close)}`)
    .replace(new RegExp(String.raw`\b(from|between)\s+(?:the\s+)?${OPENING}`, 'g'), (_, word: string) => `${word} ${say(open)}`)
    .replace(new RegExp(String.raw`\b(and|to)\s+the\s+${OPENING}`, 'g'), (_, word: string) => `${word} ${say(open)}`)
    .replace(new RegExp(String.raw`\b(and|to)\s+(?:the\s+)?${CLOSING}`, 'g'), (_, word: string) => `${word} ${say(close)}`)
    .replace(new RegExp(String.raw`\b(before|until|till|til|by)\s+(?:the\s+)?${LUNCHTIME}`, 'g'), (_, word: string) => `${word === 'by' ? 'before' : word} ${say(noon)}`)
    .replace(new RegExp(String.raw`\bafter\s+(?:the\s+)?${LUNCHTIME}`, 'g'), `after ${say(after)}`)
    .replace(new RegExp(String.raw`\b(since|from|and|to)\s+(?:the\s+)?${LUNCHTIME}`, 'g'), (_, word: string) => `${word} ${say(noon)}`)
  whole(new RegExp(PLACED_AT + OPENING, 'g'), [open - NEARBY, open + NEARBY], 'around the open')
  whole(new RegExp(PLACED_AT + CLOSING, 'g'), [close - NEARBY, close + NEARBY], 'around the close')
  whole(new RegExp(String.raw`\b(?:(?:during|at|over|in|through|around|for)\s+)?(?:the\s+)?${LUNCHTIME}`, 'g'), [noon, after], 'lunch')
  for (const [id, words] of SESSION_WORDS) {
    const span = sessions[id]
    if (span) whole(new RegExp(String.raw`\b(?:during|in|over|through|throughout)\s+(?:the\s+)?(${words})\b${NOT_THE_SESSION}`, 'g'), [(span[0] > span[1] ? span[0] - DAY_MINUTES : span[0]) + ahead, span[1] + ahead], null)
  }
  return { text, stretch }
}
/** "Around the open": this many minutes either side of it. */
const NEARBY = 15

interface Clock {
  minutes: number
  /** 'am' or 'pm' when he said which; null when read as typed. */
  half: 'am' | 'pm' | null
  /** No am or pm, on a clock that could be either: 1 to 12, not written with a leading zero. */
  twelve: boolean
}

function readClock(raw: string): Clock | null {
  const text = raw.trim()
  if (text === 'noon') return { minutes: 720, half: 'pm', twelve: false }
  if (text === 'midnight') return { minutes: 0, half: 'am', twelve: false }
  const minutes = parseClock(text.replace(/([ap])$/, '$1m'))
  if (minutes === null) return null
  const half = /a\.?m?\.?$/.test(text) ? 'am' : /p\.?m?\.?$/.test(text) ? 'pm' : null
  return { minutes, half, twelve: !half && minutes >= 60 && minutes < 780 && !text.startsWith('0') }
}

/** A clock with no am or pm on a trader's day: 1 to 5 is the afternoon, 6 to 11 the morning, 12 noon. */
const tradersClock = (clock: Clock): number => (clock.twelve && clock.minutes < 360 ? clock.minutes + 720 : clock.minutes)

/** Both ends with no am or pm: on a trader's day, the end in the afternoon or evening after an afternoon start ("from 5:30 to 7"). */
function tradersRange(a: Clock, b: Clock): [number, number] {
  const start = tradersClock(a)
  let end = tradersClock(b)
  if (end <= start && start >= 720 && end + 720 > start && end + 720 <= DAY_MINUTES) end += 720
  return [start, end]
}

/**
 * One "am" or "pm" serves both ends: "9:30 to 10:15 am", "1 to 2:30 pm"; "11 to 1 pm" is 11 AM to
 * 1 PM, "11 am to 1" too. A clock past 12:59 is a 24-hour time and stays as it is.
 */
function shareHalf(a: Clock, b: Clock): [number, number] {
  let start = a.minutes
  let end = b.minutes
  if (!a.half && b.half && start < 780) {
    const same = (start % 720) + (b.half === 'pm' ? 720 : 0)
    start = same < end ? same : start % 720
  } else if (a.half && !b.half && end < 780) {
    end = (end % 720) + (a.half === 'pm' ? 720 : 0)
    if (end <= start && end + 720 < DAY_MINUTES) end += 720
  }
  return [start, end]
}

// ---------------------------------------------------------------- days

interface DayPart {
  /** The calendar day (YYYY-MM-DD). */
  day: string
  words: string
  /** The part of the day a word names on its own: "this morning", "yesterday afternoon". Past midnight is the next day's. */
  span?: [number, number]
  /** The word for that part on the label: "this morning", "afternoon". */
  called?: string
}

const NUMBER_DAYS = 'one two three four five six seven eight nine ten'.split(' ')
/** After "the 2nd" these make it a count, never a date: "my 2nd trade", "the 1st short". */
const ORDINAL_OF = String.raw`(?!\s+(?:trades?|one|ones|time|loss|losses|win|wins|winner|loser|entry|entries|try|attempt|short|long|setup|leg|half|target|tp|touch|tap|tests?|candle|push|sweep|day|week|month|hour|chance|quarter|of)\b)`
/** The parts of a day, in minutes after its midnight. */
const PARTS: Record<string, [number, number]> = {
  morning: [0, 720],
  'early morning': [0, 510],
  'late morning': [600, 720],
  afternoon: [720, 1020],
  'early afternoon': [720, 840],
  'late afternoon': [840, 1020],
  evening: [1020, 1440],
  night: [1020, 1680]
}
const PART_OF_DAY = /\b(?:(early|late)\s+)?(?:(?:in|on|during|of)\s+)?(?:(?:the|that|this)\s+)?(?:(early|late)\s+)?(morning|afternoon|evening|night)\b/
/** "Monday am", "yesterday pm", "the 16th pm": the half of that day, never a clock's own am or pm. */
const HALF_OF_DAY = /\b(today|yesterday|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|\d{1,2}(?:st|nd|rd|th)|\d{1,2}\/\d{1,2})\s+(am|pm)\b/g

/**
 * The day he names, or null for none; a refusal when he names two. Dates are taken out of `text` so
 * their numbers are not read as clocks. `spoken`: also the ways he says one that only a question about
 * a time may hold ("the 17th", "two days ago", "last night", "the morning").
 */
function dayOf(text: string, today: string, spoken = false): { part: DayPart | null; rest: string } | WindowRefusal {
  const found: DayPart[] = []
  let rest = text
  /** Each match `make` takes is a day, and leaves the text. */
  const take = (pattern: RegExp, make: (m: RegExpMatchArray) => DayPart | null): void => {
    let kept = ''
    let at = 0
    for (const match of rest.matchAll(pattern)) {
      const part = make(match)
      if (!part) continue
      found.push(part)
      kept += `${rest.slice(at, match.index)} `
      at = match.index + match[0].length
    }
    rest = kept + rest.slice(at)
  }
  const dated = (year: number, month: number, date: number, words: string): DayPart | null => {
    const key = `${year}-${two(month)}-${two(date)}`
    if (!isDayKey(key)) return null
    // With no year, the latest such date up to today.
    return { day: key > today && !/\d{4}/.test(words) ? `${year - 1}-${key.slice(5)}` : key, words }
  }
  const thisYear = Number(today.slice(0, 4))
  take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => dated(Number(m[1]), Number(m[2]), Number(m[3]), m[0]))
  take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (m) => dated(m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : thisYear, Number(m[1]), Number(m[2]), m[0]))
  take(new RegExp(String.raw`\b(${MONTHS})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b`, 'g'), (m) => dated(m[3] ? Number(m[3]) : thisYear, monthOf(m[1]!), Number(m[2]), m[0]))
  take(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTHS})\b(?:,?\s+(\d{4}))?`, 'g'), (m) => dated(m[3] ? Number(m[3]) : thisYear, monthOf(m[2]!), Number(m[1]), m[0]))
  if (spoken) {
    /** The date of the month he says, the latest up to today; a month without that date is passed over. */
    const ofMonth = (date: number, words: string): DayPart | null => {
      for (let back = 0; back < 4; back++) {
        const month = Number(today.slice(5, 7)) - 1 - back
        const key = `${thisYear + Math.floor(month / 12)}-${two(((month % 12) + 12) % 12 + 1)}-${two(date)}`
        if (isDayKey(key) && key <= today) return { day: key, words }
      }
      return null
    }
    take(new RegExp(String.raw`\b(?:(?:on|for|of)\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b${ORDINAL_OF}`, 'g'), (m) => (Number(m[1]) >= 1 ? ofMonth(Number(m[1]), m[0]) : null))
    // "On the 17" with no "th": never "on the 15", which is a chart.
    take(/\bon the (1[6-9]|2\d|31)\b(?!\s*(?:m|min|mins|minutes?|h|hr|hours?|pts?|points?|ticks?)\b|[:.]\d)/g, (m) => ofMonth(Number(m[1]), m[0]))
    take(/\bthe day before yesterday\b/g, (m) => ({ day: addDays(today, -2), words: m[0] }))
    take(new RegExp(String.raw`\b(${NUMBER_DAYS.join('|')}|a couple(?: of)?|\d{1,2})\s+days?\s+ago\b`, 'g'), (m) => ({ day: addDays(today, -(m[1]!.startsWith('a') ? 2 : /\d/.test(m[1]!) ? Number(m[1]) : NUMBER_DAYS.indexOf(m[1]!) + 1)), words: m[0] }))
    take(/\btomorrow\b/g, (m) => ({ day: addDays(today, 1), words: m[0] }))
    take(/\bnext (monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g, (m) => ({ day: addDays(today, (WEEKDAYS.indexOf(m[1]!) - weekdayOf(today) + 7) % 7 || 7), words: m[0] }))
    take(/\b(early|late)\s+this\s+(morning|afternoon)\b/g, (m) => ({ day: today, words: m[0], span: PARTS[`${m[1]} ${m[2]}`], called: `${m[1]} ${m[2]}` }))
    // "Wed 9-10", "mon morning": in a question about a time they are the days, not the words.
    take(/\b(mon|wed)\b(?!\s+(?:back|down))/g, (m) => ({ day: addDays(today, -((weekdayOf(today) - (m[1] === 'mon' ? 1 : 3) + 7) % 7)), words: m[0] }))
    take(/\blast night\b/g, (m) => ({ day: addDays(today, -1), words: m[0], span: PARTS.night, called: m[0] }))
    take(/\btonight\b|\bthis evening\b/g, (m) => ({ day: today, words: m[0], span: PARTS.night, called: m[0] }))
    take(/\bthis am\b/g, (m) => ({ day: today, words: m[0], span: PARTS.morning, called: 'this morning' }))
    take(/\bthis pm\b/g, (m) => ({ day: today, words: m[0], span: PARTS.afternoon, called: 'this afternoon' }))
  }
  take(/\bthis morning\b/g, (m) => ({ day: today, words: m[0], span: PARTS.morning, called: m[0] }))
  take(/\bthis afternoon\b/g, (m) => ({ day: today, words: m[0], span: PARTS.afternoon, called: m[0] }))
  take(/\btoday\b/g, (m) => ({ day: today, words: m[0] }))
  take(/\byesterday\b/g, (m) => ({ day: addDays(today, -1), words: m[0] }))
  take(/\b(?:(last|this|on)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tues?|thu(?:rs)?|fri|(?:(?<=(?:last|this|on)\s+)(?:mon|wed|sat|sun)))\b/g, (m) => {
    const name = m[2]!
    const weekday = WEEKDAYS.findIndex((w) => w.startsWith(name.slice(0, 3)))
    const todayIs = weekdayOf(today)
    let back = (todayIs - weekday + 7) % 7
    if (m[1] === 'last' && back === 0) back = 7
    // "this Tuesday": the one in this week, Monday to Sunday.
    if (m[1] === 'this') back = ((todayIs + 6) % 7) - ((weekday + 6) % 7)
    return { day: addDays(today, -back), words: m[0] }
  })
  const days = new Set(found.map((part) => part.day))
  if (days.size > 1) return { problem: 'Ask about one day at a time, like “what happened yesterday between 9:30 and 10:15”.', asked: found.map((part) => part.words).join(', ') }
  let part = found.find((p) => p.span) ?? found[0] ?? null
  if (spoken && !part?.span) {
    rest = rest.replace(/\s+/g, ' ')
    // "Tuesday morning", "the 16th in the morning"; with no day, today's: "what did I write in the morning".
    const said = PART_OF_DAY.exec(rest)
    if (said && (part || /\b(?:in|during|of|the|that)\s+(?:the\s+)?(?:early\s+|late\s+)?(?:morning|afternoon|evening|night)$/.test(said[0]))) {
      const exact = [said[1] ?? said[2], said[3]].filter(Boolean).join(' ')
      const name = PARTS[exact] ? exact : said[3]!
      part = { day: part?.day ?? today, words: [part?.words, said[3]].filter(Boolean).join(' '), span: PARTS[name], called: name }
      rest = rest.replace(said[0], ' ')
    }
  }
  return { part, rest }
}

/** The one day a text names ("monday", "12/21", "dec 21"), the words that name it, and the text without them. Null for none, or more than one. */
export function dayNamed(text: string, now: number): { day: string; words: string; rest: string } | null {
  const named = dayOf(text.toLowerCase(), onClock(now, CT).day)
  return 'problem' in named || !named.part ? null : { day: named.part.day, words: named.part.words, rest: named.rest }
}

/** The one day these words are, as a question says it ("monday", "the 17th", "two days ago", "last night"), counted from `today`; null for none, or two. */
export function dayOfWords(words: string, today: string): { day: string; span?: readonly [number, number] } | null {
  const named = dayOf(words, today, true)
  return 'problem' in named || !named.part || /\w/.test(named.rest) ? null : { day: named.part.day, ...(named.part.span ? { span: named.part.span } : {}) }
}

// ---------------------------------------------------------------- the clock he asks on

const CHICAGO_WORDS = /\b(?:ct|cst|cdt|central(?: time)?|chicago(?: time)?)\b/
/** New York time: said as a zone, or "NY" right after a clock ("10:15 NY"); "the NY open" and "the NY session" are not a clock. */
const NEW_YORK_WORDS = /\b(?:et|est|edt|eastern(?: time)?|new york time|nyc? time)\b|(?<=\d(?:\s*[ap]m)?\s*)\b(?:nyc?|new york)\b(?!\s+(?:session|open|opening|am|pm|killzone|kz|lunch|high|low))/
const OTHER_ZONES = /\b(?:pst|pdt|pacific(?: time)?|mst|mdt|mountain time|utc|gmt|bst|cet|london time|uk time|tokyo time|local time|my time)\b|(?<=\d(?:[:.]\d\d\s*|\s*[ap]m\s*))\b(?:pt|mt)\b/
/** A short zone right after the clocks read: "between 9 and 10 mt". */
const SHORT_ZONE = /^\s*(?:pt|mt)\b/
const ZONE_HELP = 'I read times on Chicago time (CT), or on New York time when you say ET. Ask again with CT or ET.'

const zoneName = (zone: string): string => (zone === ET ? 'ET' : 'CT')

/** "Thu Dec 17". */
export function dayName(day: string): string {
  return `${DAY_NAMES[weekdayOf(day)]} ${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`
}

/** "9:41 AM CT": a moment on the Chicago clock. */
export function ctTime(ms: number): string {
  return `${clockLabel(ctParts(ms).minutes)} CT`
}

/** "Dec 17, 9:41 AM CT". */
export function ctStamp(ms: number): string {
  const { day, minutes } = ctParts(ms)
  return `${MONTH_NAMES[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}, ${clockLabel(minutes)} CT`
}

/** "9:30–10:15 AM", "11:30 AM–1:15 PM". */
function clockRange(start: number, end: number): string {
  const a = clockLabel(start)
  const b = clockLabel(end)
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`
}

/** Where a moment sits on a clock: its calendar day and minutes after midnight. */
const onClock = (ms: number, zone: string): { day: string; minutes: number } => {
  const clock = journalClock(ms, zone)
  return { day: clock.date, minutes: clock.minutes }
}

function windowLabel(from: number, to: number, zone: string, words?: string): string {
  const name = zoneName(zone)
  const a = onClock(from, zone)
  const b = onClock(to, zone)
  const head = words ? `${dayName(a.day)} · ${words}, ` : `${dayName(a.day)} · `
  const own = a.day === b.day || (b.minutes === 0 && addDays(a.day, 1) === b.day) ? `${head}${clockRange(a.minutes, b.minutes)} ${name}` : `${dayName(a.day)} ${clockLabel(a.minutes)} – ${dayName(b.day)} ${clockLabel(b.minutes)} ${name}`
  if (zone === CT) return own
  const c = onClock(from, CT)
  const d = onClock(to, CT)
  return `${own} (${clockRange(c.minutes, d.minutes)} CT)`
}

/** "Thu Dec 17 · after 9:30 AM CT": one side of a day, by the word he used. */
function boundLabel(word: string, at: number, zone: string): string {
  const a = onClock(at, zone)
  const own = `${dayName(a.day)} · ${word} ${clockLabel(a.minutes)} ${zoneName(zone)}`
  return zone === CT ? own : `${own} (${word} ${clockLabel(onClock(at, CT).minutes)} CT)`
}

// ---------------------------------------------------------------- the window

/** "Last week", "in november", "on fridays": more than one day. */
const DAYS_LONG = new RegExp(String.raw`\b(?:(?:last|this|next|past|all|the)\s+(?:\w+\s+)?(?:weeks?|months?|years?|weekend)|week|month|weekends?|every day|(?:mon|tues|wednes|thurs|fri|satur|sun)days|in\s+(?:${MONTHS}))\b`)
/** What may not be left over once a window is read: another day, or a part of the day it does not say. */
const LEFT_OVER = new RegExp(
  [
    String.raw`\b(the other day|the day (?:before|after)|the next day)\b`,
    String.raw`\b(\d{1,2}(?:st|nd|rd|th))\b${ORDINAL_OF}`,
    String.raw`\b((?:last|past|first)\s+(?:(?!trade|time)\w+\s+)?(?:hours?|hrs?|minutes?|mins?))\b(?!\s+(?:candles?|charts?|bars?)\b)`,
    String.raw`\b(mid[\s-]?(?:day|morning|afternoon)|(?:early|late)?\s?(?:morning|afternoon|evening|night)|over\s?night|noon|midnight)\b(?!\s+(?:high|low|range|levels?|session|routine|plan|read|notes?)\b)`,
    String.raw`\bon\s+(?:the\s+)?(\d{1,2})\b(?![:.]\d)(?!\s*(?:m|min|mins|minutes?|h|hr|hours?|pts?|points?|ticks?|contracts?|micros?|of)\b)`
  ].join('|')
)
const ONE_DAY = 'Ask about one day at a time, like “what happened yesterday between 9:30 and 10:15”.'
const RANGE_HELP = 'Ask for a range, like “between 9:30 and 10:15”.'
/** After a bare "after 10" or "9 to 10" with no day in what he says, only this makes it a clock: the end, or the question itself. */
const NOTHING_COUNTED = /^\s*(?:$|[?.!,]|(?:what|show|give|and|today|yesterday|please|pls|ct|cst|cdt)\b)/
/** "I went 3-2", "finished 1-2": trades won and lost. */
const A_SCORE = /\b(?:went|was|were|im|i'm|am|finished|ended|record|score|risk|took|take)\s*$/
const ASKS_WHEN = /\b(?:what (?:happened|did i|was)|give me|gimme|show me|pull up|my notes)\b/

export function parseTimeWindow(text: string, now: number, zone: string = CT, sessions: Sessions = SESSIONS): TimeWindow | WindowRefusal | null {
  const typed = text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\b([ap])\.m\.?/g, '$1m')
    .replace(/\bthe time of\b|\bthe time\b/g, ' ')
    .replace(HALF_OF_DAY, (_, day: string, half: string) => `${day} ${half === 'am' ? 'morning' : 'afternoon'}`)
    .replace(/\s+/g, ' ')
  let words = plainClocks(spokenClocks(partClocks(typed)))
  const chicago = CHICAGO_WORDS.test(words)
  const newYork = NEW_YORK_WORDS.test(words)
  const other = OTHER_ZONES.test(words)
  const clockZone = newYork ? ET : chicago ? CT : zone
  const today = onClock(now, clockZone).day
  // Which clock is settled; its words are not read again as anything else.
  words = words.replace(new RegExp(`${CHICAGO_WORDS.source}|${NEW_YORK_WORDS.source}|${OTHER_ZONES.source}`, 'g'), ' ')
  const named = dayOf(words, today, true)
  if ('problem' in named) return named
  words = named.rest
  const part = named.part
  /** The moment `minutes` after the start of a calendar day on the clock (past midnight is the next day's). */
  const moment = (day: string, minutes: number): number => {
    const date = addDays(day, Math.floor(minutes / DAY_MINUTES))
    const left = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
    return zonedMoment(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)), Math.floor(left / 60), left % 60, 0, clockZone)
  }
  const later = (asked: string): WindowRefusal => ({ problem: `That hasn’t happened yet: it is ${clockLabel(onClock(now, clockZone).minutes)} ${zoneName(clockZone)} now.`, asked })
  /** What is left once `used` is read: a day, or a part of one, that the window would be silent about. */
  const leftover = (used: string[], asked: string): WindowRefusal | null => {
    let rest = words
    for (const piece of used) rest = rest.replace(piece, ' ')
    if (DAYS_LONG.test(rest)) return { problem: ONE_DAY, asked }
    const missed = LEFT_OVER.exec(rest)?.slice(1).find((word) => word !== undefined)
    return missed ? { problem: `I didn’t get “${missed.trim()}”. Say the day and the times, like “Tuesday between 9:30 and 10:15”.`, asked } : null
  }

  // "The last 30 minutes": up to now, whatever day it began on.
  const lately = stretchOf(words)
  if (lately?.from === 'now' && !part?.span && (!part || part.day === today)) {
    const minute = Math.floor(now / 60_000) * 60_000
    const from = minute - lately.minutes * 60_000
    if (other || (chicago && newYork)) return { problem: ZONE_HELP, asked: lately.words }
    return leftover([lately.words], lately.words) ?? { from, to: minute + 60_000, day: onClock(from, clockZone).day, zone: clockZone, label: windowLabel(from, minute, clockZone, lately.called), asked: [lately.words, part?.words].filter(Boolean).join(' ') }
  }

  // "Overnight": from 5 PM on Chicago's clock the evening before to the open.
  const overnight = /\b(?:during\s+)?over\s?night\b(?!\s+(?:high|low|range|levels?|inventory)\b)/.exec(words)
  if (overnight && !part?.span) {
    const ahead = clockZone === ET ? 60 : 0
    const from = moment(addDays(part?.day ?? today, -1), 1020 + ahead)
    const to = moment(part?.day ?? today, OPEN_ET - 60 + ahead)
    const asked = [overnight[0], part?.words].filter(Boolean).join(' ')
    if (from > now) return later(asked)
    return leftover([overnight[0]], asked) ?? { from, to, day: addDays(part?.day ?? today, -1), zone: clockZone, label: windowLabel(from, to, clockZone), asked }
  }

  let start: number
  let end: number
  let clockWords: string
  /** Every piece of his words the clocks were read from. */
  let used: string[] = []
  /** His words after the clocks read. */
  let following = ''
  /** Which ends are his clocks with no am or pm, so either half of the day: the start, the end. */
  let loose: [boolean, boolean] = [false, false]
  /** "after 9:30" or "before 10" on its own: the word, for the label. */
  let side: string | null = null
  /** The stretch a word names, for the label: "lunch", "the first hour". */
  let called: string | null = null
  const accepted = (match: RegExpExecArray | null): boolean => {
    if (!match) return false
    if (match[1] || EXPLICIT.test(match[2]!) || EXPLICIT.test(match[3]!)) return true
    // "Yesterday 9-10", "8 to 9 what happened": two hours in order, that count nothing and are no score.
    const [a, b] = [readClock(match[2]!), readClock(match[3]!)]
    if (!a || !b || !(tradersClock(a) < tradersClock(b)) || /\band\b/.test(match[0]) || A_SCORE.test(words.slice(0, match.index))) return false
    return (!!part || ASKS_WHEN.test(words)) && NOTHING_COUNTED.test(words.slice(match.index + match[0].length))
  }
  let range = RANGE.exec(words)
  let stretch: Called | null = null
  // The open, the close and lunch are clocks of their own, unless he gives both ends in numbers ("at the NY open between 9:30 and 10:15").
  if (!accepted(range)) {
    ;({ text: words, stretch } = namedClocks(words, clockZone, sessions))
    range = RANGE.exec(words)
  }
  const around = accepted(range) || stretch ? null : AROUND.exec(words)
  const bounds = accepted(range) || stretch || around ? [] : [...words.matchAll(BOUND)].filter((m) => part || EXPLICIT.test(m[2]!) || NOTHING_COUNTED.test(words.slice(m.index + m[0].length)))
  if (range && accepted(range)) {
    const a = readClock(range[2]!)
    const b = readClock(range[3]!)
    if (!a || !b) return null
    loose = [a.twelve && b.twelve, a.twelve && b.twelve]
    ;[start, end] = loose[0] ? tradersRange(a, b) : shareHalf(a, b)
    clockWords = range[0].trim()
    used = [range[0]]
    following = words.slice(range.index + range[0].length)
  } else if (stretch) {
    ;[start, end] = stretch.span
    called = stretch.called
    clockWords = stretch.called
  } else if (around && (EXPLICIT.test(around[2]!) || (part && AT_WORD.test(around[1]!)))) {
    const at = readClock(around[2]!)
    if (!at) return null
    loose = [at.twelve, at.twelve]
    start = tradersClock(at) - 5
    end = tradersClock(at) + 6
    clockWords = around[0].trim()
    used = [around[0]]
    following = words.slice(around.index + around[0].length)
  } else if (bounds.length) {
    ;[start, end] = part?.span ?? [0, DAY_MINUTES]
    for (const [, word, raw] of bounds) {
      const clock = readClock(raw!)
      if (!clock) return null
      const from = word === 'after' || word === 'since'
      if (from) start = tradersClock(clock)
      else end = tradersClock(clock)
      loose[from ? 0 : 1] = clock.twelve
      side = word!.startsWith('til') ? 'until' : word!
    }
    if (bounds.length > 1 || part?.span) side = null
    clockWords = bounds.map((m) => m[0].trim()).join(' ')
    used = bounds.map((m) => m[0])
    const last = bounds.at(-1)!
    following = words.slice(last.index + last[0].length)
  } else if (part) {
    // A time he named that is no clock ("after the sweep"): not the whole day.
    if (BOUND_WORD.test(words)) return { problem: RANGE_HELP, asked: part.words }
    ;[start, end] = part.span ?? [0, DAY_MINUTES]
    clockWords = ''
  } else return null

  const asked = [clockWords, part?.words].filter(Boolean).join(' ').replace(/\s+/g, ' ')
  if (other || (chicago && newYork) || SHORT_ZONE.test(following)) return { problem: ZONE_HELP, asked }
  const missed = leftover(used, asked)
  if (missed) return missed
  if (start === end) return { problem: `The start and the end are the same time. Ask for a stretch, like “between 9:30 and 10:15”.`, asked }
  if (end < start) {
    // Clearly overnight: an afternoon or evening start and a morning end.
    if (start >= 720 && end < 720) end += DAY_MINUTES
    else if (loose[1] && end + 720 > start && end + 720 <= DAY_MINUTES)
      return { problem: `The end (${clockLabel(end)}) comes before the start (${clockLabel(start)}). Say am or pm, like “from ${clockLabel(start).toLowerCase()} to ${clockLabel(end + 720).toLowerCase()}”.`, asked }
    else return { problem: `The end (${clockLabel(end)}) comes before the start (${clockLabel(start)}). Ask with the earlier time first, like “between ${clockLabel(end).replace(/ [AP]M$/, '')} and ${clockLabel(start).replace(/ [AP]M$/, '')}”.`, asked }
  }
  let day = part?.day ?? today
  // An overnight window with no day named is the latest one that has begun.
  if (!part && end > DAY_MINUTES && moment(day, start) > now) day = addDays(day, -1)
  const span = clockWords ? part?.span : undefined
  const inSpan = (minutes: number): boolean => !!span && minutes >= span[0] && minutes < span[1]
  // No am or pm: the half of the day he named ("this morning"), else today the latest that has begun.
  if (loose[0] && start >= 720 && end <= DAY_MINUTES) {
    if (span ? !inSpan(start) && inSpan(start - 720) : day === today && moment(day, start) > now && moment(day, start - 720) <= now) {
      start -= 720
      if (loose[1]) end -= 720
    }
  }
  // "Last night at 9", "yesterday evening from 6 to 7": the evening's hours, past midnight too.
  if (loose[0] && loose[1] && span && span[0] >= 1020 && !inSpan(start) && inSpan(start + 720)) {
    start += 720
    end += 720
  }
  const from = moment(day, start)
  const to = moment(day, end)
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  if (from > now) return later(asked)
  const whole = !clockWords && !part?.span
  const label = whole
    ? `${dayName(day)} · all day, ${zoneName(clockZone)}`
    : side
      ? boundLabel(side, side === 'after' || side === 'since' ? from : to, clockZone)
      : windowLabel(from, to, clockZone, called ?? (clockWords ? undefined : part?.called))
  return { from, to, day, zone: clockZone, label, asked }
}
