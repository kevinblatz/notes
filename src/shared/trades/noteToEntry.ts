/**
 * "Log as a trade": what a note gives a new journal entry. The note itself is never changed; the
 * entry gets its words (to be read like any paragraph), its pictures by the same attachment ids
 * (no copies), and its day. Chosen on one of its pictures: only that one, with what stands with it
 * and the words under it (pictureWords.ts).
 */
import { extractPlainText, IMAGE_NODE, isValidId, storedTime } from '../content'
import { setOfPicture } from '../pictureWords'
import { dayOfLog, dayOfWriting, SESSION_LOG_FIELD } from '../sessionLog'
import type { Note, RichNode } from '../types'
import { DEFAULT_TIME_ZONE } from './defaults'
import { isDayKey, tradingDayAt } from './time'
import type { DayKey, Shot } from './types'

export interface NoteSeed {
  rawText: string
  shots: Shot[]
  day: DayKey
}

export interface NoteSeedOptions {
  /** The journal's time zone, for the day a note was made. Without it: New York. */
  zone?: string
  /** Of the whole note only this one of its pictures, the first being 0, with the words under it. */
  only?: number
  /** Makes the id of a shot. Without it: `crypto.randomUUID()`. */
  newId?: () => string
}

const size = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null)

/**
 * The text is the note's title and its plain text (a session log's title is the app's own label,
 * not his words, so it is left out). Pictures keep their attachment ids and captions, each once,
 * in the note's order; they arrive as "entry" pictures, as on a new entry. The day is the session
 * log's date (a weekend date moved to its trading day), else the trading day the note was made on.
 * Of one picture (`only`) the words are the ones under it, without the title, and the day is the one
 * he put it in on; one without a time, or in a session log, is of the note's day.
 */
export function entryFromNote(note: Pick<Note, 'title' | 'plainText' | 'content' | 'createdAt' | 'extra'>, options: NoteSeedOptions = {}): NoteSeed {
  const newId = options.newId ?? (() => globalThis.crypto.randomUUID())
  const logDate = note.extra[SESSION_LOG_FIELD]
  const isLog = isDayKey(logDate)
  const set = options.only === undefined ? null : setOfPicture(note.content, options.only)
  const title = isLog || set ? '' : (note.title ?? '').trim()
  const body = (set ? extractPlainText({ type: 'doc', content: set.words }) : note.plainText).trim()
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
  walk(set ? set.pictures : note.content.content)
  const zone = options.zone ?? DEFAULT_TIME_ZONE
  const put = set ? storedTime(set.pictures[0]!.attrs?.writtenAt) : null
  return {
    rawText: [title, body].filter(Boolean).join('\n'),
    shots,
    day: isLog ? dayOfLog(logDate, note.createdAt, zone) : put !== null ? dayOfWriting(put) : tradingDayAt(note.createdAt, zone)
  }
}
