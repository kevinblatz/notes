/**
 * The q switch: whether q may read a note. It sits at the top of every open note, with one
 * plain line beside it: "q keeps this note in its logs" or "q leaves this note alone".
 *
 * Until he flips it, a note is on when it reads as a trading day's note, and off otherwise:
 *
 *   on    a session log (his quick notes and chart snapshots of a day), and a note headed with
 *         one day and a trading word: "3/9 Trade notes", "12-14 trades", "Mar 9 session",
 *         "Mon NY AM session", "Monday's journal", "Trades 12/14", "Journal: Fri",
 *         "FOMC Dec 18 trading notes", "12/14 trades + lecture recap"
 *   off   "Order block lecture notes", "Trading psychology book notes", "12/14" alone, and a
 *         heading whose number or weekday is not a day: "Take 1/2 off at first target",
 *         "9/21 EMA trading strategy", "Silver bullet 10-11 AM trading rules", "Sunday open
 *         trading rules", "Monday range as a trading filter", "Mon-Fri trading routine",
 *         "Sun Tzu trading psychology"
 *
 * A note's heading is its title; with no title, its first line; with no words, its first
 * picture caption. That is what the board shows as its name.
 *
 * How a heading reads as a trading day's note (`tradingDayHeading`):
 *   - It starts with the day and then a trading word (trade, trades, traded, trading, session,
 *     journal): "3/9 Trade notes", "Wed NY AM trades". Only market, session and time words
 *     may come between them. Or it starts with the trading word and names the day soon after:
 *     "Trades 12/14", "Trade notes for Monday", "Session log · Wed 25 Nov". Market, session and
 *     news words may come first: "London session 12/14", "FOMC Dec 18 trading notes".
 *   - The day is a date ("12/14", "12-14", "12.14", "Dec 14", "9th of March", "2026-12-14") or a
 *     weekday ("Monday", "Mon", "Monday's").
 *   - A pair of numbers is a date only when it is a real month and day and is not a size, a part
 *     or a time: "1/2 off", "1/3 at TP1", "9/21 EMA", "1/2 R" and "10-11 AM" are not dates.
 *   - A weekday is a day only when it stands alone, not inside an idea: "Sunday open", "Monday
 *     range", "Tuesday low", "Mon-Thu", "Mon Wed Fri" and "Sun Tzu" are not days.
 *   - Study words (lecture, course, mentorship, book, ...) and rule words (rules, model,
 *     strategy, routine, ...) turn it off. When the heading starts with the day and the trading
 *     word, what comes after a break ("," "+" "(" ":" "-") is an aside: "12/14 trades + lecture
 *     recap" and "Monday trades, watched the course after" stay on. After a weekday, a rule word
 *     still turns it off anywhere: "Sunday evening session: Asia range rules".
 *
 * One predicate decides. Every q path that reads a note's words or pictures asks `qReads` (or
 * takes its notes from `qNotes`) and reads nothing of a note it says no to. What he does on
 * purpose himself is his own act and is never asked: opening a note, copying it into q's
 * Memory, linking it to a trade, "Log as a trade". The switch is for notes; the journal's own
 * pages (a trade, a day) have none yet.
 *
 * Stored per note in `note.extra.q` as { on, at } once he sets it by hand (`at`: when, on the
 * app's clock). Absent means the default above, which follows the heading until he chooses.
 * Flipping it never changes his words: it is not an edit, and it moves no Edited stamp. Of two
 * settings for one note (a merge restore meets both), the later `at` is his choice.
 *
 *   qMarkOf(note)        his own setting, or null
 *   newerQMark(a, b)     his later setting of two, or null
 *   qDefault(note)       what a note is without one
 *   qReads(note)         his setting first, else the default
 *   setQ(note, on, at)   the note's new `extra` with his setting in it, nothing else changed
 *   qNotes(notes)        only the live notes q may read
 *   qLine(on)            the plain line shown beside the switch
 */
import { SESSION_LOG_FIELD } from './sessionLog'
import type { Note } from './types'

/** The key in Note.extra that holds his setting. */
export const Q_FIELD = 'q'

/** The switch as he set it by hand: on or off, and when (app clock, ms). */
export interface QMark {
  on: boolean
  at: number
}

/** What the switch needs to know about a note. Picture captions name a note that has no words. */
export type QSwitchable = Pick<Note, 'title' | 'plainText' | 'extra'> & Partial<Pick<Note, 'captions'>>

export const Q_ON_LINE = 'q keeps this note in its logs'
export const Q_OFF_LINE = 'q leaves this note alone'

/** "q keeps this note in its logs" or "q leaves this note alone". */
export function qLine(on: boolean): string {
  return on ? Q_ON_LINE : Q_OFF_LINE
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * His own setting, or null when he never set one. A damaged value (not { on: true|false }) is
 * no setting: the default applies. A missing or damaged time reads as 0.
 */
export function qMarkOf(note: Pick<Note, 'extra'>): QMark | null {
  const extra: unknown = note.extra
  const value = isRecord(extra) ? extra[Q_FIELD] : undefined
  if (!isRecord(value) || typeof value.on !== 'boolean') return null
  return { on: value.on, at: typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0 }
}

/**
 * His later setting of two for one note, or null when neither is set: the one with the later
 * time; at the same time, off. A merge restore keeps this one for a note it finds both here and
 * in the backup.
 */
export function newerQMark(a: QMark | null, b: QMark | null): QMark | null {
  if (!a || !b) return a ?? b
  if (a.at !== b.at) return a.at > b.at ? a : b
  return a.on ? b : a
}

/** A session log: the note quick notes and snapshots of one day go to (shared/sessionLog.ts). */
function isSessionLog(note: Pick<Note, 'extra'>): boolean {
  const extra: unknown = note.extra
  if (!isRecord(extra)) return false
  const date = extra[SESSION_LOG_FIELD]
  return typeof date === 'string' && date.length > 0
}

const MAX_HEADING = 200

/** The first line with something on it, without splitting the whole text. */
function firstLine(text: string): string {
  let start = 0
  while (start < text.length) {
    const end = text.indexOf('\n', start)
    const line = (end === -1 ? text.slice(start) : text.slice(start, end)).trim()
    if (line) return line.slice(0, MAX_HEADING)
    if (end === -1) break
    start = end + 1
  }
  return ''
}

/** The note's title; with none, its first line; with no words, its first picture caption: "3/9 Trade notes". */
export function qHeading(note: Pick<Note, 'title' | 'plainText'> & Partial<Pick<Note, 'captions'>>): string {
  const title = typeof note.title === 'string' ? note.title.trim() : ''
  if (title) return title.slice(0, MAX_HEADING)
  const line = typeof note.plainText === 'string' ? firstLine(note.plainText) : ''
  if (line) return line
  return typeof note.captions === 'string' ? firstLine(note.captions) : ''
}

// ---------------------------------------------------------------- reading a heading

/** A piece of a heading: a date, a word, a bare number or year, or a mark ("," ":" "+" "-" "("). */
interface Piece {
  kind: 'date' | 'word' | 'number' | 'year' | 'mark'
  /** Lower case; a word without its "'s" ("monday's" is "monday"). */
  text: string
}

const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`
const DAY_OF_MONTH = String.raw`(\d{1,2})(?:st|nd|rd|th)?(?!\d)`
const YEAR_AFTER = String.raw`(?:,?\s*(?:19|20)\d\d(?!\d))?`
/** "2026-03-09", "2026/3/9", "2026.03.09". */
const YEAR_FIRST = /(?<![\w$])(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?![\d])(?![-/.]\d)/y
/** "12/14", "12-14", "12.14", "20/11", "12/14/26", "12-14-2026", "14.12.2026": checked as a month and a day below. */
const NUMBER_PAIR = /(?<![\w$./])(\d{1,2})([-/.])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?!\d)(?![-/.]\d)/y
/** What makes a pair of numbers a size, a part or a time: "1/2 off", "9/21 EMA", "1/2 R", "10-11 AM", "1/3 at TP1". */
const NOT_A_DATE_AFTER = /\s*(?:(?:am|pm|a\.m|p\.m|et|est|edt|ct|cst|cdt|pt|pst|pdt|utc|gmt|ema|emas|sma|ma|wma|r|rr|size|sized|off|at|of|x|contracts?|cts?|lots?|pts?|points?|ticks?|tks?|min|mins|m|h|hrs?)\b|%|:\d)/y
/** "Mar 9", "March 9th", "Mar. 9", "mar9", "Dec 14th, 2026". */
const MONTH_DAY = new RegExp(String.raw`\b${MONTH}\.?\s*${DAY_OF_MONTH}${YEAR_AFTER}`, 'y')
/** "9 Mar", "9th of March", "25 Nov". */
const DAY_MONTH = new RegExp(String.raw`\b${DAY_OF_MONTH}\s+(?:of\s+)?${MONTH}\b\.?${YEAR_AFTER}`, 'y')
const WORD = /[\p{L}\p{N}_]+(?:['’][\p{L}\p{N}]+)*['’]?/uy
const MARK = /[,;:+&()[\]{}|!?·•/\\=<>"“”«»—–-]|\.(?!\d)/y
const SPACE = /\s+/y
const ANY = /[^]/uy

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const isMonthDay = (month: number, day: number): boolean => month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1]!
const monthNumber = (name: string): number => MONTHS.indexOf(name.slice(0, 3)) + 1

/** Try one pattern at `at`; the match, or null. */
function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at
  return pattern.exec(text)
}

/** The heading in pieces, left to right. Spaces, emoji and other symbols are left out. */
function piecesOf(heading: string): Piece[] {
  const text = heading.slice(0, MAX_HEADING).toLowerCase()
  const pieces: Piece[] = []
  let at = 0
  while (at < text.length) {
    let match = matchAt(YEAR_FIRST, text, at)
    if (match) {
      pieces.push({ kind: isMonthDay(Number(match[3]), Number(match[4])) ? 'date' : 'number', text: match[0] })
      at += match[0].length
      continue
    }
    match = matchAt(NUMBER_PAIR, text, at)
    if (match) {
      const a = Number(match[1])
      const b = Number(match[3])
      // "12/14" as month and day, or "20/11" as day and month; then not a size, a part or a time.
      // With a dot, only two-digit parts or a year make a day: "12.14 trades", "14.12.2026", never "2.5 trades a day max".
      const decimal = match[2] === '.' && match[4] === undefined && (match[1]!.length < 2 || match[3]!.length < 2)
      const date = !decimal && (isMonthDay(a, b) || isMonthDay(b, a)) && !matchAt(NOT_A_DATE_AFTER, text, at + match[0].length)
      pieces.push({ kind: date ? 'date' : 'number', text: match[0] })
      at += match[0].length
      continue
    }
    match = matchAt(MONTH_DAY, text, at)
    if (match && isMonthDay(monthNumber(match[1]!), Number(match[2]))) {
      pieces.push({ kind: 'date', text: match[0] })
      at += match[0].length
      continue
    }
    match = matchAt(DAY_MONTH, text, at)
    if (match && isMonthDay(monthNumber(match[2]!), Number(match[1]))) {
      pieces.push({ kind: 'date', text: match[0] })
      at += match[0].length
      continue
    }
    match = matchAt(WORD, text, at)
    if (match) {
      const word = match[0].replace(/['’]s?$/, '')
      const kind = /^(?:19|20)\d\d$/.test(word) ? 'year' : /^\d+$/.test(word) ? 'number' : 'word'
      pieces.push({ kind, text: word })
      at += match[0].length
      continue
    }
    match = matchAt(MARK, text, at) ?? matchAt(SPACE, text, at)
    if (match) {
      if (match[0].trim()) pieces.push({ kind: 'mark', text: match[0] })
      at += match[0].length
      continue
    }
    // An emoji or another symbol: left out.
    at += matchAt(ANY, text, at)![0].length
  }
  return pieces
}

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '))

const TRADING = words('trade trades traded trading session sessions journal journals journaling journalling')
const WEEKDAY = words('mon monday tue tues tuesday wed weds wednesday thu thur thurs thursday fri friday sat saturday sun sunday')
/** Market, session, time and news words: "NY AM", "London", "MES", "FOMC". */
const PLACE = words(
  'ny nyc new york london ldn asia asian tokyo frankfurt am pm lunch midday overnight globex rth eth pre premarket market morning afternoon evening night ' +
    'killzone kz silver bullet sb macro es mes nq mnq ym mym rty m2k cl mcl gc mgc spx spy qqq ndx futures fomc cpi ppi nfp pce gdp jobs opex fed'
)
/** "the open", "the close": fine with a date, never right after a weekday ("Sunday open" is an idea). */
const OPEN_CLOSE = words('open opening close closing')
/** Words that may sit between the trading word and the day: "Trade notes for Monday", "Session log · Wed". */
const FILLER = words('notes note log logs recap review prep summary debrief for on of from the my today eod and')
/** Words a heading may start with before its day or its trading word: "My trades 12/14", "Recap: 12/14 trades". */
const LEAD = words('my the today eod recap review debrief notes note')
/** A study note: "Order block lecture notes", "Trading in the Zone book notes". */
const STUDY = words('lecture lectures mentorship course courses episode episodes podcast podcasts webinar webinars chapter chapters tutorial tutorials book books youtube seminar seminars workshop workshops')
/** A rule or idea note: "Sunday open trading rules", "Monday range as a trading filter". */
const RULE = words(
  'rule rules model models strategy strategies filter filters routine routines checklist checklists template templates psychology management profile profiles ' +
    'playbook playbooks framework frameworks concept concepts theory structure definition definitions glossary principles guide guides'
)
const RANGE_WORD = words('to thru through till until and')
const RANGE_MARK = new Set(['-', '–', '—', '/', '&', ','])

const isWord = (piece: Piece | undefined, set: ReadonlySet<string>): boolean => piece?.kind === 'word' && set.has(piece.text)

/**
 * Whether the weekday at `index` names one day: "Monday trades", "Mon 12/14", "Wed NY AM",
 * "Journal: Fri". Not inside an idea ("Sunday open", "Monday range", "Sun Tzu") or a span or list
 * of days ("Mon-Thu", "Mon Wed Fri").
 */
function weekdayAlone(pieces: Piece[], index: number): boolean {
  const before = pieces[index - 1]
  const next = pieces[index + 1]
  const joins = (piece: Piece | undefined): boolean => (piece?.kind === 'mark' && RANGE_MARK.has(piece.text)) || isWord(piece, RANGE_WORD)
  if (isWord(before, WEEKDAY) || (joins(before) && isWord(pieces[index - 2], WEEKDAY))) return false
  if (isWord(next, WEEKDAY) || (joins(next) && isWord(pieces[index + 2], WEEKDAY))) return false
  if (!next || next.kind === 'mark' || next.kind === 'date' || next.kind === 'year') return true
  return isWord(next, TRADING) || isWord(next, PLACE)
}

type DayKind = 'date' | 'weekday' | null

function dayAt(pieces: Piece[], index: number): DayKind {
  const piece = pieces[index]
  if (piece?.kind === 'date') return 'date'
  return isWord(piece, WEEKDAY) && weekdayAlone(pieces, index) ? 'weekday' : null
}

const hasAny = (pieces: Piece[], set: ReadonlySet<string>): boolean => pieces.some((piece) => isWord(piece, set))

/** At most this many words between the day and its trading word: "Mon 12/14 NY AM silver bullet trades". */
const MAX_BETWEEN = 6

/** "3/9 Trade notes", "Monday's NY AM session": the day first, then its trading word. */
function dayFirst(pieces: Piece[], start: number, day: 'date' | 'weekday'): boolean {
  let index = start + 1
  for (let between = 0; ; index++) {
    const piece = pieces[index]
    if (!piece) return false
    if (isWord(piece, TRADING)) break
    if (piece.kind === 'mark') continue
    const fits = piece.kind === 'date' || piece.kind === 'year' || isWord(piece, WEEKDAY) || isWord(piece, PLACE) || isWord(piece, OPEN_CLOSE) || isWord(piece, FILLER)
    if (!fits || ++between > MAX_BETWEEN) return false
  }
  // The rest of the heading up to its first break; after the break is an aside.
  let end = index + 1
  while (end < pieces.length && pieces[end]!.kind !== 'mark') end++
  const head = pieces.slice(index + 1, end)
  if (hasAny(head, STUDY) || hasAny(head, RULE)) return false
  // A weekday is weaker than a date: a rule word anywhere makes the note a rule note.
  return day === 'date' || !hasAny(pieces.slice(end), RULE)
}

/** "Trades 12/14", "Trade notes for Monday", "Session log · Wed 25 Nov": the trading word first, the day soon after. */
function tradingFirst(pieces: Piece[], start: number): boolean {
  for (let index = start + 1, between = 0; index < pieces.length; index++) {
    if (dayAt(pieces, index)) return !hasAny(pieces, STUDY) && !hasAny(pieces, RULE)
    const piece = pieces[index]!
    if (piece.kind === 'mark') continue
    const fits = isWord(piece, TRADING) || isWord(piece, FILLER) || isWord(piece, PLACE) || isWord(piece, OPEN_CLOSE)
    if (!fits || ++between > MAX_BETWEEN) return false
  }
  return false
}

/** True for "3/9 Trade notes", "Monday session" and "Trades 12-14"; false for "Order block lecture notes", "12/14" and "9/21 EMA trades". */
export function tradingDayHeading(heading: string): boolean {
  const pieces = piecesOf(heading)
  // Market, session and news words, and a few plain ones, may lead: "NY AM 12/14 trades", "FOMC Dec 18 trading notes".
  let start = 0
  while (start < pieces.length && (pieces[start]!.kind === 'mark' || isWord(pieces[start], PLACE) || isWord(pieces[start], OPEN_CLOSE) || isWord(pieces[start], LEAD))) start++
  if (start >= pieces.length) return false
  const day = dayAt(pieces, start)
  if (day) return dayFirst(pieces, start, day)
  return isWord(pieces[start], TRADING) && tradingFirst(pieces, start)
}

/** What a note is before he sets the switch: on for a session log and a trading-day heading, off otherwise. */
export function qDefault(note: QSwitchable): boolean {
  return isSessionLog(note) || tradingDayHeading(qHeading(note))
}

/** Whether q may read the note: his own setting first, else the default. */
export function qReads(note: QSwitchable): boolean {
  return qMarkOf(note)?.on ?? qDefault(note)
}

/** The note's new `extra` with his setting in it: { ...extra, q: { on, at } }. The note itself is not changed. */
export function setQ(note: Pick<Note, 'extra'>, on: boolean, at: number): Record<string, unknown> {
  const extra: unknown = note.extra
  return { ...(isRecord(extra) ? extra : {}), [Q_FIELD]: { on, at: Number.isFinite(at) ? Math.max(0, Math.trunc(at)) : 0 } }
}

/** Only the notes q may read: live (not in Trash) and switched on, by hand or by default. */
export function qNotes<T extends QSwitchable & Pick<Note, 'deletedAt'>>(notes: Iterable<T>): T[] {
  const kept: T[] = []
  for (const note of notes) if (note.deletedAt === null && qReads(note)) kept.push(note)
  return kept
}
