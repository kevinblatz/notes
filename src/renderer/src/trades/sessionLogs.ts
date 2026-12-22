/**
 * A trading day's session log, for every view of the Trades tab. The log is an ordinary note
 * marked with its date (shared/sessionLog.ts); it is found in the notes' store, so it follows
 * every edit made on the board.
 *
 *   useSessionLogDays()      the days that have a live session log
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
import { dayOfLog, SESSION_LOG_FIELD } from '@shared/sessionLog'
import { isDayKey } from '@shared/trades/time'
import type { Note } from '@shared/types'
import type { DayKey } from '@shared/trades/types'
import { getState, useStore } from '../state/store'

/** The day of a live session log q may read, else null. One from before a weekend's words went to a trading day has that day too. */
const dateOf = (note: Note): DayKey | null => {
  const value = note.extra[SESSION_LOG_FIELD]
  return note.deletedAt === null && isDayKey(value) && qReads(note) ? dayOfLog(value, note.createdAt) : null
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
    // The log of the date itself, before an old weekend's; of two of the same, the newer one.
    const known = byDay.get(day)
    const own = (log: Note): boolean => log.extra[SESSION_LOG_FIELD] === day
    if (!known || (own(note) === own(known) ? known.updatedAt < note.updatedAt : own(note))) byDay.set(day, note)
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
