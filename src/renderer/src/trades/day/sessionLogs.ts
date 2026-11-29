/**
 * A trading day's session log, as the Calendar and the day page see it. The log is an ordinary
 * note marked with its date (shared/sessionLog.ts); it is found in the notes' store, made by the
 * same call the hotkeys use (state/sessionLog.ts `ensureSessionLog`), and saved through the
 * ordinary save path, naming the revision it is based on.
 *
 *   (the lookup itself, useSessionLogDays and useSessionLog, is the shell's: trades/sessionLogs.ts)
 *   saveReview(day, a)       write "Review" into that day's log (made when there is none); an
 *                            earlier review of the day is replaced, never added to
 */
import type { Note } from '@shared/types'
import type { DayKey } from '@shared/trades/types'
import { api } from '../../lib/api'
import { ensureSessionLog } from '../../state/sessionLog'
import { setState } from '../../state/store'
import { sessionLogOf } from '../sessionLogs'
import { withReview, type ReviewAnswers } from './review'

/** A moment on that date on this computer's clock: session logs are kept by local date. */
function noonOf(day: DayKey): number {
  return new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 12).getTime()
}

function keep(note: Note): void {
  setState((s) => ({ notes: { ...s.notes, [note.id]: note } }))
}

/** Saved: the note as stored. Throws when it could not be written (the caller says so and keeps his words). */
export async function saveReview(day: DayKey, answers: ReviewAnswers): Promise<Note> {
  let note = sessionLogOf(day)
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
