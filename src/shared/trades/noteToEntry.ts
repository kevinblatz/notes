/**
 * "Log as a trade": what a note gives a new journal entry. The note itself is never changed; the
 * entry gets its words (to be read like any paragraph), its pictures by the same attachment ids
 * (no copies), and its day.
 */
import { IMAGE_NODE, isValidId } from '../content'
import { SESSION_LOG_FIELD } from '../sessionLog'
import type { Note, RichNode } from '../types'
import { DEFAULT_TIME_ZONE } from './defaults'
import { addDays, isDayKey, journalClock, tradingDayAt, weekdayOf } from './time'
import type { DayKey, Shot } from './types'

export interface NoteSeed {
  rawText: string
  shots: Shot[]
  day: DayKey
}

export interface NoteSeedOptions {
  /** The journal's time zone, for the day a note was made. Without it: New York. */
  zone?: string
  /** Makes the id of a shot. Without it: `crypto.randomUUID()`. */
  newId?: () => string
}

const size = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null)

/**
 * The text is the note's title and its plain text (a session log's title is the app's own label,
 * not his words, so it is left out). Pictures keep their attachment ids and captions, each once,
 * in the note's order; they arrive as "entry" pictures, as on a new entry. The day is the session
 * log's date (a weekend date moved to its trading day), else the trading day the note was made on.
 */
export function entryFromNote(note: Pick<Note, 'title' | 'plainText' | 'content' | 'createdAt' | 'extra'>, options: NoteSeedOptions = {}): NoteSeed {
  const newId = options.newId ?? (() => globalThis.crypto.randomUUID())
  const logDate = note.extra[SESSION_LOG_FIELD]
  const isLog = isDayKey(logDate)
  const title = isLog ? '' : (note.title ?? '').trim()
  const body = note.plainText.trim()
  const shots: Shot[] = []
  const seen = new Set<string>()
  const walk = (nodes: RichNode[] | undefined): void => {
    for (const node of nodes ?? []) {
      const id = node.attrs?.attachmentId
      if (node.type === IMAGE_NODE && isValidId(id) && !seen.has(id)) {
        seen.add(id)
        const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption.trim() : ''
        shots.push({ id: newId(), attachmentId: id, role: 'entry', caption, width: size(node.attrs?.naturalWidth), height: size(node.attrs?.naturalHeight) })
      }
      walk(node.content)
    }
  }
  walk(note.content.content)
  const zone = options.zone ?? DEFAULT_TIME_ZONE
  return {
    rawText: [title, body].filter(Boolean).join('\n'),
    shots,
    day: isLog ? logDay(logDate, note.createdAt, zone) : tradingDayAt(note.createdAt, zone)
  }
}

/**
 * A session log's date as a trading day. A weekday is its own; a weekend has none (weeks run
 * Monday to Friday), so a log dated Saturday or Sunday goes where the note was made: the Friday
 * before, or Monday once Sunday's evening session has opened.
 */
function logDay(date: DayKey, createdAt: number, zone: string): DayKey {
  const weekday = weekdayOf(date)
  if (weekday !== 0 && weekday !== 6) return date
  if (journalClock(createdAt, zone).date === date) return tradingDayAt(createdAt, zone)
  return addDays(date, weekday === 6 ? -1 : -2)
}
