/**
 * The two tiny stamps at the foot of a note: when it was first written down ("Created") and when
 * its words last changed ("Edited"). Both are read the way the clock in the corner of the screen
 * reads (the computer's own time zone), and both are whole moments, never "2 h ago": a stamp that
 * was right when it was drawn stays right for as long as it is on the screen.
 *
 * "Edited" is the note's stored `updatedAt`: a change to its text, title, tags or a ticked task
 * moves it; collapsing, pinning or moving the note does not (see NotesDb.saveNote).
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
  /** The computer's offset when these were made (only kept for the computer's own zone). */
  offset: number
}

const SYSTEM = 'system'
const made = new Map<string, Formatters>()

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
    offset
  }
  made.set(key, fresh)
  return fresh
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

/**
 * The stamps of a note, "Created" first. "Edited" is given only when the words changed in a
 * later minute than the one the note was made in, so a note that was written and left alone
 * carries one stamp, not the same time twice.
 *
 * `timeZone` is for tests; the app leaves it out and gets the computer's own.
 */
export function noteStamps(createdAt: number, updatedAt: number, now: number, timeZone?: string): NoteStamp[] {
  if (!onCalendar(createdAt)) return []
  let formatters: Formatters
  try {
    formatters = formattersFor(timeZone)
  } catch {
    // A zone name this computer does not know: its own zone is better than no stamp.
    formatters = formattersFor(undefined)
  }
  // "This year" by the app's clock; by the note's own when that clock is not telling a time.
  const thisYear = onCalendar(now) ? piecesOf(formatters.short, now).year : onCalendar(createdAt) ? piecesOf(formatters.short, createdAt).year : ''

  const stamp = (label: NoteStamp['label'], ms: number): NoteStamp | null => {
    if (!onCalendar(ms)) return null
    const moment = new Date(ms)
    const p = piecesOf(formatters.short, ms)
    const year = p.year === thisYear ? '' : `, ${p.year}`
    return {
      label,
      words: `${p.weekday} ${p.month} ${p.day}${year}, ${p.hour}:${p.minute} ${p.dayPeriod}`,
      full: plainSpaces(formatters.full.format(ms)),
      iso: moment.toISOString()
    }
  }

  const created = stamp('Created', createdAt)
  if (!created) return []
  const edited = Number.isFinite(updatedAt) && updatedAt > createdAt ? stamp('Edited', updatedAt) : null
  return edited && edited.words !== created.words ? [created, edited] : [created]
}
