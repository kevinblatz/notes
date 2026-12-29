/** Two records of one trading day put together: the window's (a second record found on load) and a backup's (together.ts). */
import { holds } from '../sync/holds'
import { emptyDayNotes, MAX_SHOTS, tooLong } from './sanitize'
import type { DayNotes, EntryData } from './types'

/** `addition` after `words` as a new paragraph; nothing when the words already hold it. */
function appended(words: string, addition: string): string {
  if (holds(words, addition)) return words
  return words.trim() === '' ? addition : `${words.replace(/\s+$/, '')}\n\n${addition}`
}

/**
 * A day's record with another record of the same day added to it: the other's words about the
 * day and its plan as new paragraphs, its write-ups in time order, its pictures after the day's
 * own. Nothing is added twice (the same words, the same write-up, the same picture), so adding
 * the same record again changes nothing. Null when it does not fit (a paragraph, the pictures or
 * the write-ups would pass what an entry may hold): the other record is then left as it is,
 * because nothing of his may be cut.
 */
export function mergeDayData(day: EntryData, other: EntryData): EntryData | null {
  const joined = joinDayData(day, other)
  return joined !== day && (tooLong(joined) || joined.shots.length > MAX_SHOTS) ? null : joined
}

/** `mergeDayData` whether it fits or not (a write that does not fit is refused, not cut: actions.ts `write`). */
export function joinDayData(day: EntryData, other: EntryData): EntryData {
  const mine: DayNotes = day.dayNotes ?? emptyDayNotes()
  const theirs: DayNotes = other.dayNotes ?? emptyDayNotes()
  const rawText = appended(day.rawText, other.rawText)
  const morning = appended(mine.morning, theirs.morning)
  const writeUps = [...mine.writeUps]
  for (const item of theirs.writeUps) if (!writeUps.some((held) => held.id === item.id || held.text === item.text)) writeUps.push(item)
  writeUps.sort((a, b) => a.at - b.at)
  const shots = [...day.shots]
  for (const shot of other.shots) {
    if (shots.some((held) => held.attachmentId === shot.attachmentId && held.role === shot.role)) continue
    // Two records made on different computers may have given a picture the same id.
    shots.push(shots.some((held) => held.id === shot.id) ? { ...shot, id: `${shot.id}-${shots.length}`.slice(0, 64) } : shot)
  }
  const same = rawText === day.rawText && morning === mine.morning && writeUps.length === mine.writeUps.length && shots.length === day.shots.length
  return same ? day : { ...day, rawText, shots, dayNotes: { morning, writeUps } }
}
