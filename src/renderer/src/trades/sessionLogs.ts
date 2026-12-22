/**
 * A trading day's session log, for every view of the Trades tab. The log is an ordinary note
 * marked with its date (shared/sessionLog.ts); it is found in the notes' store, so it follows
 * every edit made on the board.
 *
 *   useSessionLogDays()      the dates that have a live session log (the Calendar's sign)
 *   useSessionLog(day)       that day's log note, or null
 *   sessionLogOf(day)        the same without a hook
 *   sessionLogWords(day)     its bare words, for the moment its page cannot be drawn
 *
 * This is how the journal reads a note on its own, matched by date, with nothing asked: so only
 * a log q may read counts (the q switch, shared/qSwitch.ts). A log switched off is on no day
 * page and is not linked from that day's trades; nothing of it is kept here, so it leaves them
 * the moment the switch goes off, and comes back when it goes on again.
 */
import { qReads } from '@shared/qSwitch'
import { SESSION_LOG_FIELD } from '@shared/sessionLog'
import type { Note } from '@shared/types'
import type { DayKey } from '@shared/trades/types'
import { getState, useStore } from '../state/store'

/** The date of a live session log q may read, else null. */
const dateOf = (note: Note): string | null => {
  const value = note.extra[SESSION_LOG_FIELD]
  return note.deletedAt === null && typeof value === 'string' && qReads(note) ? value : null
}

/** Remembered while the notes object is the same, so the Calendar does not walk every note on each render. */
let lastNotes: Record<string, Note> | null = null
let lastDays: ReadonlySet<string> = new Set()
let lastById = new Map<string, Note>()

export function indexSessionLogs(notes: Record<string, Note>): void {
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
    indexSessionLogs(s.notes)
    return lastDays
  })
}

export function useSessionLog(day: DayKey): Note | null {
  return useStore((s) => {
    indexSessionLogs(s.notes)
    return lastById.get(day) ?? null
  })
}

export function sessionLogOf(day: DayKey): Note | null {
  indexSessionLogs(getState().notes)
  return lastById.get(day) ?? null
}

export const sessionLogWords = (day: DayKey): string => sessionLogOf(day)?.plainText ?? ''
