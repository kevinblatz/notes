/**
 * His notes by the trading day he wrote them on (shared/sessionLog.ts `dayOfWriting`): only notes
 * with q on (collect.ts), a line without a time of its own only in that day's session log. Nothing
 * is kept but which days a note holds, and whether a line there says that he took no trade.
 *
 *   daysWritten(from, until)   the days from `from` on that hold something he wrote, as far as they
 *                              can be told before `until`, and whether that was all of them
 *   useNoteDays(from)          the same for the Calendar, told in pieces: a year of notes is never
 *                              read between two keys
 */
import { useEffect, useState } from 'react'
import { dayOfWriting, writingSpan } from '@shared/sessionLog'
import { saysNoTrades } from '@shared/trades/noTrades'
import type { DayKey } from '@shared/trades/types'
import { entriesIn, sharedSince, useShared, type SharedNote } from './collect'

/** By day: true when a line of that day says he took no trade. */
export type NoteDays = ReadonlyMap<DayKey, boolean>

/** The longest one piece goes on for: a key he presses meanwhile waits for it. */
const PIECE_MS = 8

const daysOfNote = new WeakMap<object, NoteDays>()

function read({ noteId, logDay }: SharedNote): NoteDays {
  const days = new Map<DayKey, boolean>()
  for (const entry of entriesIn(noteId) ?? []) {
    const day = entry.at === null ? logDay : dayOfWriting(entry.at)
    if (day !== null) days.set(day, days.get(day) === true || saysNoTrades(entry.text ?? ''))
  }
  return days
}

export function daysWritten(from: DayKey, until: number): { days: NoteDays; all: boolean } {
  const days = new Map<DayKey, boolean>()
  let all = true
  for (const note of sharedSince(writingSpan(from)?.from ?? 0)) {
    let held = daysOfNote.get(note.held)
    if (!held) {
      if (performance.now() >= until) {
        all = false
        continue
      }
      held = read(note)
      daysOfNote.set(note.held, held)
    }
    for (const [day, none] of held) if (day >= from) days.set(day, days.get(day) === true || none)
  }
  return { days, all }
}

const same = (a: NoteDays, b: NoteDays): boolean => a.size === b.size && [...a].every(([day, none]) => b.get(day) === none)

export function useNoteDays(from: DayKey): NoteDays {
  const version = useShared()
  const [days, setDays] = useState<NoteDays>(() => daysWritten(from, performance.now() + PIECE_MS).days)
  useEffect(() => {
    let idle = 0
    const piece = (): void => {
      const found = daysWritten(from, performance.now() + PIECE_MS)
      if (!found.all) idle = requestIdleCallback(piece, { timeout: 1000 })
      // Told at once when all of it is known, never word by word.
      else setDays((was) => (same(was, found.days) ? was : found.days))
    }
    piece()
    return () => cancelIdleCallback(idle)
  }, [from, version])
  return days
}
