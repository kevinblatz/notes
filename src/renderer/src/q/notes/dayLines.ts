/**
 * A note's lines by the trading day they are of, for the reader of what he tells of his trading (told.ts): the same
 * ones `dayItems` (dayNotes.ts) has for a day, each with what of it is his. A line of a replay, a sim or a backtest is
 * none of it, as it is no market read of his (reads.ts).
 */
import { saidOf, sentencesOf } from '@shared/notMissed'
import type { NoteEntry } from '@shared/noteEntries'
import { dayOfWriting, LOG_LINE, startsWithOwnClock, writingSpan } from '@shared/sessionLog'
import type { DayKey } from '@shared/trades/types'
import type { EntryRef } from './collect'
import { hisWords } from './reads'

/** One line of his notes, as the day's write-up has it. */
export interface DayLine {
  noteId: string
  ref: EntryRef
  /** Where it stands in the day: a line without a time of its own stands under the one above it. */
  order: number
  /** What of it is his. */
  text: string
  /** When he wrote it, live: null for a paste, a line with no time kept, and one changed on a later day. */
  live: number | null
}

/** A line of a note with no time of its own is found again by its place among those (told.ts `openTold`): no line was written at 0. */
export const UNTIMED = 0

/** `entries`: all of one note, in its order. */
export function linesOf(noteId: string, entries: readonly NoteEntry[], logDay: DayKey | null): Map<DayKey, DayLine[]> {
  const his = hisWords(entries)
  const at = new Map<number, number>()
  for (const entry of entries) if (entry.kind === 'text' && entry.at !== null) at.set(entry.at, (at.get(entry.at) ?? 0) + 1)
  const days = new Map<DayKey, DayLine[]>()
  const nth = new Map<number, number>()
  let order = logDay === null ? 0 : (writingSpan(logDay)?.from ?? 0)
  for (const entry of entries) {
    const day = entry.at === null ? logDay : dayOfWriting(entry.at)
    if (entry.at !== null && day === logDay) order = entry.at
    if (entry.kind !== 'text') continue
    const time = entry.at ?? UNTIMED
    const n = nth.get(time) ?? 0
    nth.set(time, n + 1)
    const words = his.get(entry)
    if (day === null || !words?.trim()) continue
    // "10:32:14 — …": the clock a quick note starts with is when he wrote it, never a time he names.
    const text = entry.at !== null && LOG_LINE.test(words) && startsWithOwnClock(words, entry.at) ? words.replace(LOG_LINE, '') : words
    if (!text.trim()) continue
    const changed = entry.editedAt !== undefined && dayOfWriting(entry.editedAt) !== day
    const live = entry.at !== null && entry.atSource !== 'caption' && at.get(entry.at) === 1 && !changed ? entry.at : null
    const line: DayLine = { noteId, ref: { kind: 'text', at: time, ...(n ? { n } : {}) }, order: entry.at ?? order, text: text.trim(), live }
    const held = days.get(day)
    if (held) held.push(line)
    else days.set(day, [line])
  }
  return days
}

/** A sentence pointed at as a missed trade ("Count as a missed trade", shared/notMissed.ts): of which line, and where it stands in it. */
export interface Pointed {
  line: number
  start: number
  end: number
}
/** `lines`: of one day, each with the `extra` of its note. */
export function pointedIn(lines: readonly DayLine[], extraOf: (noteId: string) => Record<string, unknown>): Pointed[] {
  return [...new Set(lines.map(({ noteId }) => noteId))].flatMap((noteId) => {
    const places = lines.flatMap((one, line) => (one.noteId === noteId ? sentencesOf(one.text).map(({ start, end }) => ({ line, start, end, at: one.ref.at, words: one.text.slice(start) })) : []))
    const said = saidOf(extraOf(noteId), places, true)
    return places.flatMap(({ line, start, end }, i) => (said[i] && !said[i].not ? [{ line, start, end }] : []))
  })
}
