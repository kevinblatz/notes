/**
 * The two tiny stamps at the foot of a note: when it was first written down ("Created") and when
 * its words last changed ("Edited"). Both are read the way the clock in the corner of the screen
 * reads (the computer's own time zone), and both are whole moments, never "2 h ago": a stamp that
 * was right when it was drawn stays right for as long as it is on the screen.
 *
 * "Edited" is the note's stored `updatedAt`: a change to its text, title, tags or a ticked task
 * moves it; collapsing, pinning or moving the note does not (see NotesDb.saveNote).
 *
 * The faint time beside each entry of an open note (`entryStamps`) is read the same way.
 */

export interface NoteStamp {
  label: 'Created' | 'Edited'
  /** "Tue Dec 8, 9:41 AM"; a year that is not this one is said: "Mon Dec 8, 2025, 9:41 AM". */
  words: string
  /** The same moment to the second, with the zone, for a tooltip: "Tuesday, December 8, 2026 at 9:41:07 AM CST". */
  full: string
  /** The moment for a machine (ISO 8601, UTC). */
  iso: string
}

interface Formatters {
  short: Intl.DateTimeFormat
  full: Intl.DateTimeFormat
  /** The calendar date alone, in numbers: how many days apart two moments are. */
  date: Intl.DateTimeFormat
  /** The computer's offset when these were made (only kept for the computer's own zone). */
  offset: number
  /** What a minute reads as, kept: an open note works out its entries' labels on every change. */
  minutes: Map<number, Minute>
}

const SYSTEM = 'system'
const made = new Map<string, Formatters>()
const MINUTE_MS = 60_000
const DAY_MS = 86_400_000
/** Minutes kept per zone; a note with more entries than this is simply worked out again. */
const MINUTES_KEPT = 2000

/**
 * Making a formatter is slow next to using one, and a board draws these for every card, so they
 * are kept. One made for "the computer's zone" remembers the zone of the moment it was made;
 * when the computer's offset has changed since (the zone was changed while the app was open),
 * it is made again.
 */
function formattersFor(timeZone: string | undefined): Formatters {
  const key = timeZone ?? SYSTEM
  const offset = timeZone === undefined ? new Date().getTimezoneOffset() : 0
  const kept = made.get(key)
  if (kept && kept.offset === offset) return kept
  const fresh: Formatters = {
    short: new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }),
    full: new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'full', timeStyle: 'long' }),
    date: new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }),
    offset,
    minutes: new Map()
  }
  made.set(key, fresh)
  return fresh
}

/** The zone's formatters; a zone name this computer does not know gets its own zone, which is better than no stamp. */
function formattersOrSystem(timeZone: string | undefined): Formatters {
  try {
    return formattersFor(timeZone)
  } catch {
    return formattersFor(undefined)
  }
}

type Pieces = Partial<Record<Intl.DateTimeFormatPartTypes, string>>

/**
 * Newer versions of the date formatter put a narrow no-break space before AM and PM. A plain
 * space reads the same and is what a copy, a search or a comparison expects.
 */
export const plainSpaces = (text: string): string => text.replace(/\s/g, ' ')

/** A number a calendar can show (a date can hold 100 million days either side of 1970, no more). */
const onCalendar = (ms: number): boolean => Number.isFinite(ms) && Math.abs(ms) <= 8.64e15

function piecesOf(format: Intl.DateTimeFormat, ms: number): Pieces {
  const pieces: Pieces = {}
  for (const part of format.formatToParts(ms)) pieces[part.type] = part.value
  return pieces
}

/** "This year" by the app's clock; by the moment's own when that clock is not telling a time. */
function yearNow(formatters: Formatters, now: number, fallback: number): string | undefined {
  return onCalendar(now) ? piecesOf(formatters.short, now).year : onCalendar(fallback) ? piecesOf(formatters.short, fallback).year : ''
}

/** "Tue Dec 8", with the year when it is not `thisYear`: "Mon Dec 8, 2025". */
const dateOf = (p: Pieces, thisYear: string | undefined): string => `${p.weekday} ${p.month} ${p.day}${p.year === thisYear ? '' : `, ${p.year}`}`
/** "9:41 AM" */
const timeOf = (p: Pieces): string => `${p.hour}:${p.minute} ${p.dayPeriod}`

/**
 * The stamps of a note, "Created" first. "Edited" is given only when the words changed in a
 * later minute than the one the note was made in, so a note that was written and left alone
 * carries one stamp, not the same time twice.
 *
 * `timeZone` is for tests; the app leaves it out and gets the computer's own.
 */
export function noteStamps(createdAt: number, updatedAt: number, now: number, timeZone?: string): NoteStamp[] {
  if (!onCalendar(createdAt)) return []
  const formatters = formattersOrSystem(timeZone)
  const thisYear = yearNow(formatters, now, createdAt)

  const stamp = (label: NoteStamp['label'], ms: number): NoteStamp | null => {
    if (!onCalendar(ms)) return null
    const p = piecesOf(formatters.short, ms)
    return { label, words: `${dateOf(p, thisYear)}, ${timeOf(p)}`, full: plainSpaces(formatters.full.format(ms)), iso: new Date(ms).toISOString() }
  }

  const created = stamp('Created', createdAt)
  if (!created) return []
  const edited = Number.isFinite(updatedAt) && updatedAt > createdAt ? stamp('Edited', updatedAt) : null
  return edited && edited.words !== created.words ? [created, edited] : [created]
}

/** One minute as the entry labels read it. */
interface Minute {
  pieces: Pieces
  /** Its calendar date as a day count from 1970, so two dates can be told apart and counted between. */
  day: number
}

function minuteOf(formatters: Formatters, ms: number): Minute {
  const key = Math.floor(ms / MINUTE_MS)
  const kept = formatters.minutes.get(key)
  if (kept) return kept
  const date = piecesOf(formatters.date, ms)
  const minute = { pieces: piecesOf(formatters.short, ms), day: Date.UTC(Number(date.year), Number(date.month) - 1, Number(date.day)) / DAY_MS }
  if (formatters.minutes.size >= MINUTES_KEPT) formatters.minutes.clear()
  formatters.minutes.set(key, minute)
  return minute
}

/** What the labels need to know of one entry of a note. */
export interface EntryMoment {
  /** When it was written; null when that is not known (written before times were kept). */
  at: number | null
  /** Its words start with a clock already (a session log line, a snapshot's caption), so it needs no label. */
  ownClock?: boolean
}

/** The faint time beside one entry of an open note. */
export interface EntryStamp {
  /** The day, when the label says one: the weekday ("Wed"), or a week or more away the date ("Tue Dec 8"). */
  day: string | null
  /** The day is a date, said as the note's own stamps say it: "Tue Dec 8, 9:41 AM". */
  dated: boolean
  /** "9:41 AM" */
  time: string
  /** All the label reads: "Wed 9:41 AM". */
  words: string
  /** The moment to the second, with the zone, for a tooltip: "Written Thursday, December 17, 2026 at 9:41:12 AM CST". */
  full: string
  /** The moment for a machine (ISO 8601, UTC). */
  iso: string
}

/**
 * The labels beside a note's entries, in order (null where an entry has none).
 *
 * An entry gets a label when its minute differs from the label before it, so entries written in
 * the same minute share one. The label says the time ("9:41 AM"), and the day too when that
 * differs from the day of the label before (for the first label, the day the note was created):
 * "Wed 9:41 AM" within a week of it, the whole date as the note's own stamps read it
 * ("Tue Dec 8, 9:41 AM") further off. An entry whose words start with a clock shows that clock
 * instead: it gets no label, and counts as the label before the next one. An entry whose time is
 * not known gets none and changes nothing.
 *
 * `timeZone` is for tests; the app leaves it out and gets the computer's own.
 */
export function entryStamps(entries: readonly EntryMoment[], createdAt: number, now: number, timeZone?: string): Array<EntryStamp | null> {
  const formatters = formattersOrSystem(timeZone)
  const thisYear = yearNow(formatters, now, createdAt)
  let lastMinute: number | null = null
  let lastDay: number | null = onCalendar(createdAt) ? minuteOf(formatters, createdAt).day : null
  return entries.map(({ at, ownClock }) => {
    if (at === null || !onCalendar(at)) return null
    const minute = Math.floor(at / MINUTE_MS)
    const { pieces: p, day: dayCount } = minuteOf(formatters, at)
    const sameMinute = minute === lastMinute
    const daysAway = lastDay === null ? 0 : Math.abs(dayCount - lastDay)
    lastMinute = minute
    lastDay = dayCount
    if (ownClock || sameMinute) return null
    const time = timeOf(p)
    const dated = daysAway >= 7
    const day = daysAway === 0 ? null : dated ? dateOf(p, thisYear) : (p.weekday ?? null)
    const words = day === null ? time : `${day}${dated ? ',' : ''} ${time}`
    return { day, dated, time, words, full: `Written ${plainSpaces(formatters.full.format(at))}`, iso: new Date(at).toISOString() }
  })
}
