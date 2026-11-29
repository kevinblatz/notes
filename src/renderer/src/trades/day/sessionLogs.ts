/**
 * A trading day's session log, as the Calendar and the day page see it. The log is an ordinary
 * note marked with its date (shared/sessionLog.ts); it is found in the notes' store, made by the
 * same call the hotkeys use (state/sessionLog.ts `ensureSessionLog`), and saved through the
 * ordinary save path, naming the revision it is based on.
 *
 *   useSessionLogDays()      the dates that have a live session log (the Calendar's ▫)
 *   useSessionLog(day)       that day's log note, or null
 *   saveReview(day, a)       write "Review" into that day's log (made when there is none); an
 *                            earlier review of the day is replaced, never added to
 */
import { SESSION_LOG_FIELD } from '@shared/sessionLog'
import type { Note } from '@shared/types'
import type { DayKey } from '@shared/trades/types'
import { api } from '../../lib/api'
import { ensureSessionLog } from '../../state/sessionLog'
import { getState, setState, useStore } from '../../state/store'
import { withReview, type ReviewAnswers } from './review'

const dateOf = (note: Note): string | null => {
  const value = note.extra[SESSION_LOG_FIELD]
  return note.deletedAt === null && typeof value === 'string' ? value : null
}

/** Remembered while the notes object is the same, so the Calendar does not walk every note on each render. */
let lastNotes: Record<string, Note> | null = null
let lastDays: ReadonlySet<string> = new Set()
let lastById = new Map<string, Note>()

function index(notes: Record<string, Note>): void {
  if (notes === lastNotes) return
  const days = new Set<string>()
  const byDay = new Map<string, Note>()
  for (const note of Object.values(notes)) {
    const day = dateOf(note)
    if (day === null) continue
    days.add(day)
    // Two logs for one date should not happen; the newer one is the one shown.
    const known = byDay.get(day)
    if (!known || known.updatedAt < note.updatedAt) byDay.set(day, note)
  }
  lastNotes = notes
  lastDays = days
  lastById = byDay
}

export function useSessionLogDays(): ReadonlySet<string> {
  return useStore((s) => {
    index(s.notes)
    return lastDays
  })
}

export function useSessionLog(day: DayKey): Note | null {
  return useStore((s) => {
    index(s.notes)
    return lastById.get(day) ?? null
  })
}

/** A moment on that date on this computer's clock: session logs are kept by local date. */
function noonOf(day: DayKey): number {
  return new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 12).getTime()
}

function keep(note: Note): void {
  setState((s) => ({ notes: { ...s.notes, [note.id]: note } }))
}

/** Saved: the note as stored. Throws when it could not be written (the caller says so and keeps his words). */
export async function saveReview(day: DayKey, answers: ReviewAnswers): Promise<Note> {
  index(getState().notes)
  let note = lastById.get(day) ?? null
  for (let attempt = 0; attempt < 5; attempt++) {
    if (!note) note = await ensureSessionLog(noonOf(day))
    const result = await api.saveNote({ id: note.id, expectedRevision: note.revision, content: withReview(note.content, answers) })
    if (result.ok) {
      keep(result.note)
      return result.note
    }
    // Written elsewhere meanwhile: replace the review on top of what is stored now. Gone: a new log is made.
    note = result.reason === 'stale' ? result.current : null
  }
  throw new Error('The review could not be saved.')
}
