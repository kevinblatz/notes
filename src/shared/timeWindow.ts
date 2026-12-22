/**
 * A stretch of time asked about in words: "give me what happened between the time of 9:30 and
 * 10:15", "what did I write yesterday from 2 to 3 pm", "around 9:42", "this morning".
 *
 *   parseTimeWindow(text, now, zone)   the window, a refusal with a plain reason, or null for none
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
 *          after "at", "around", "after", "since", "before" or "until" ("today at 9").
 * Day:     today (the calendar date on that clock, never the trading day that starts at 5 PM),
 *          yesterday, a weekday (the latest one up to today; "last Tuesday" before today; "this
 *          Tuesday" this week), a date ("12/17", "Dec 17", "2026-12-17"; with no year, the latest
 *          one up to today), "this morning" (midnight to noon), "this afternoon" (noon to 5 PM). With
 *          no day the clock is today's; a day alone is the whole day, unless he names a time that
 *          cannot be read ("after the open"): that is refused, never widened to the whole day.
 * Clock:   Chicago time (CT) unless he says ET, EST, EDT, Eastern, New York time, or NY right after a
 *          clock: then the window is read on New York's clock and its label shows both. Any other
 *          zone is refused; "pt" and "mt" are a zone only right after a clock ("10:15 PT"), since "20
 *          pt" is points.
 *
 * The window is [from, to) in ms UTC, and its label names the clock: "Thu Dec 17 · 9:30–10:15 AM CT".
 */
import { clockLabel, CT, ctParts } from './bias/clock'
import { addDays, isDayKey, journalClock, parseClock, weekdayOf, zonedMoment } from './trades/time'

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
const SPOKEN_CLOCK = new RegExp(
  String.raw`\b(between|from|at|around|about|and|to|until|till)\s+(${HOUR_WORDS.join('|')})(?:\s+(o'?clock|(?:oh|o)\s+(?:${UNIT_WORDS.join('|')})|(?:${TENS_WORDS.join('|')})(?:[\s-](?:${UNIT_WORDS.join('|')}))?|${TEEN_WORDS.join('|')}))?\b`,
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
    return `${cue} ${HOUR_WORDS.indexOf(hour) + 1}:${two(minutes)}`
  })
}

/** A clock as he typed it, with "am"/"pm" if any: "9:30", "930", "9.30", "10am", "2:30 pm", "noon". */
const CLOCK = String.raw`(?:noon|midnight|\d{3,4}(?!\d)(?:\s*[ap]m\b)?|\d{1,2}(?:[:.]\d{2})?(?!\d)(?:\s*[ap]m\b|[ap]\b)?)`
/** What makes a pair of numbers a count, not a time: "between 1 and 2 contracts", "4-5 trades". */
const COUNTED = String.raw`(?!\s*(?:contracts?|trades?|points?|pts?|ticks?|handles?|losses|wins?|r\b|rr\b|minutes?|mins?|hours?|hrs?|days?|weeks?|x\b|k\b|%|percent|lots?|times|accounts?|charts?|candles?|setups?|levels?|things?|entries)\b)`
const RANGE = new RegExp(String.raw`(?:\b(between|from)\s+)?\b(${CLOCK})\s*(?:-|–|—|\band\b|\bto\b|\buntil\b|\btill\b|\btil\b|\bthrough\b|\bthru\b)\s*(${CLOCK})${COUNTED}`)
const AROUND = new RegExp(String.raw`\b(at|around|about|near|circa)\s+(${CLOCK})${COUNTED}`)
/** The words before a bare hour with a day that make it a clock: "today at 9", never "today about 2 things". */
const AT_WORD = /^(?:at|around)$/
/** "after 9:30", "since 930", "before 10 am", "until 11". */
const BOUND = new RegExp(String.raw`\b(after|since|before|until|till|til)\s+(${CLOCK})${COUNTED}`, 'g')
const BOUND_WORD = /\b(?:after|since|before|until|till|til)\b/
/** A clock that says it is one: "9:30", "10am", "930", "noon". A bare "9" is a clock only after "between" or "from", or with a day after "at", "around" or one side of it. */
const EXPLICIT = /[:.]\d\d|[ap]m?\b|^\d{3,4}$|noon|midnight/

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
  /** The part of the day a word names on its own: "this morning". */
  span?: [number, number]
}

/** The day he names, or null for none; a refusal when he names two. Dates are taken out of `text` so their numbers are not read as clocks. */
function dayOf(text: string, today: string): { part: DayPart | null; rest: string } | WindowRefusal {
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
  take(/\bthis morning\b/g, (m) => ({ day: today, words: m[0], span: [0, 720] }))
  take(/\bthis afternoon\b/g, (m) => ({ day: today, words: m[0], span: [720, 1020] }))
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
  const part = found.find((p) => p.span) ?? found[0] ?? null
  return { part, rest }
}

/** The one day a text names ("monday", "12/21", "dec 21"), the words that name it, and the text without them. Null for none, or more than one. */
export function dayNamed(text: string, now: number): { day: string; words: string; rest: string } | null {
  const named = dayOf(text.toLowerCase(), onClock(now, CT).day)
  return 'problem' in named || !named.part ? null : { day: named.part.day, words: named.part.words, rest: named.rest }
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

export function parseTimeWindow(text: string, now: number, zone: string = CT): TimeWindow | WindowRefusal | null {
  let words = spokenClocks(
    text
      .toLowerCase()
      .replace(/’/g, "'")
      .replace(/\b([ap])\.m\.?/g, '$1m')
      .replace(/\bthe time of\b|\bthe time\b/g, ' ')
      .replace(/\s+/g, ' ')
  )
  const chicago = CHICAGO_WORDS.test(words)
  const newYork = NEW_YORK_WORDS.test(words)
  const other = OTHER_ZONES.test(words)
  const clockZone = newYork ? ET : chicago ? CT : zone
  const today = onClock(now, clockZone).day
  // Which clock is settled; its words are not read again as anything else.
  words = words.replace(new RegExp(`${CHICAGO_WORDS.source}|${NEW_YORK_WORDS.source}|${OTHER_ZONES.source}`, 'g'), ' ')
  const named = dayOf(words, today)
  if ('problem' in named) return named
  words = named.rest
  const part = named.part

  let start: number
  let end: number
  let clockWords: string
  /** His words after the clocks read. */
  let following = ''
  /** Which ends are his clocks with no am or pm, so either half of the day: the start, the end. */
  let loose: [boolean, boolean] = [false, false]
  /** "after 9:30" or "before 10" on its own: the word, for the label. */
  let side: string | null = null
  const range = RANGE.exec(words)
  const around = range ? null : AROUND.exec(words)
  const bounds = range || around ? [] : [...words.matchAll(BOUND)].filter((m) => part || EXPLICIT.test(m[2]!))
  if (range && (range[1] || EXPLICIT.test(range[2]!) || EXPLICIT.test(range[3]!))) {
    const a = readClock(range[2]!)
    const b = readClock(range[3]!)
    if (!a || !b) return null
    loose = [a.twelve && b.twelve, a.twelve && b.twelve]
    ;[start, end] = loose[0] ? tradersRange(a, b) : shareHalf(a, b)
    clockWords = range[0].trim()
    following = words.slice(range.index + range[0].length)
  } else if (around && (EXPLICIT.test(around[2]!) || (part && AT_WORD.test(around[1]!)))) {
    const at = readClock(around[2]!)
    if (!at) return null
    loose = [at.twelve, at.twelve]
    start = tradersClock(at) - 5
    end = tradersClock(at) + 6
    clockWords = around[0].trim()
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
    const last = bounds.at(-1)!
    following = words.slice(last.index + last[0].length)
  } else if (part) {
    // A time he named that is no clock ("after the open"): not the whole day.
    if (BOUND_WORD.test(words)) return { problem: 'Ask for a range, like “between 9:30 and 10:15”.', asked: part.words }
    ;[start, end] = part.span ?? [0, DAY_MINUTES]
    clockWords = ''
  } else return null

  const asked = [clockWords, part?.words].filter(Boolean).join(' ').replace(/\s+/g, ' ')
  if (other || (chicago && newYork) || SHORT_ZONE.test(following)) return { problem: ZONE_HELP, asked }
  if (start === end) return { problem: `The start and the end are the same time. Ask for a stretch, like “between 9:30 and 10:15”.`, asked }
  if (end < start) {
    // Clearly overnight: an afternoon or evening start and a morning end.
    if (start >= 720 && end < 720) end += DAY_MINUTES
    else if (loose[1] && end + 720 > start && end + 720 <= DAY_MINUTES)
      return { problem: `The end (${clockLabel(end)}) comes before the start (${clockLabel(start)}). Say am or pm, like “from ${clockLabel(start).toLowerCase()} to ${clockLabel(end + 720).toLowerCase()}”.`, asked }
    else return { problem: `The end (${clockLabel(end)}) comes before the start (${clockLabel(start)}). Ask with the earlier time first, like “between ${clockLabel(end).replace(/ [AP]M$/, '')} and ${clockLabel(start).replace(/ [AP]M$/, '')}”.`, asked }
  }
  /** The moment `minutes` after the start of a calendar day on the clock (past midnight is the next day's). */
  const moment = (day: string, minutes: number): number => {
    const date = addDays(day, Math.floor(minutes / DAY_MINUTES))
    const left = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
    return zonedMoment(Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10)), Math.floor(left / 60), left % 60, 0, clockZone)
  }
  let day = part?.day ?? today
  // An overnight window with no day named is the latest one that has begun.
  if (!part && end > DAY_MINUTES && moment(day, start) > now) day = addDays(day, -1)
  // No am or pm: the half of the day he named ("this morning"), else today the latest that has begun.
  if (loose[0] && start >= 720 && end <= DAY_MINUTES) {
    const span = part?.span
    const inSpan = (minutes: number): boolean => !!span && minutes >= span[0] && minutes < span[1]
    if (span ? !inSpan(start) && inSpan(start - 720) : day === today && moment(day, start) > now && moment(day, start - 720) <= now) {
      start -= 720
      if (loose[1]) end -= 720
    }
  }
  const from = moment(day, start)
  const to = moment(day, end)
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  if (from > now) return { problem: `That hasn’t happened yet: it is ${clockLabel(onClock(now, clockZone).minutes)} ${zoneName(clockZone)} now.`, asked }
  const whole = !clockWords && !part?.span
  const label = whole
    ? `${dayName(day)} · all day, ${zoneName(clockZone)}`
    : side
      ? boundLabel(side, side === 'after' || side === 'since' ? from : to, clockZone)
      : windowLabel(from, to, clockZone, clockWords ? undefined : part?.words)
  return { from, to, day, zone: clockZone, label, asked }
}
