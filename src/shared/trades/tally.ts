/**
 * "3 trades so far, 2w 1l": what the day box makes of a count is one entry for all of them (DAY.md 4.2). Once those trades
 * are on the day one by one, told or from the file, that entry says them twice: it goes, and its words stay on the day.
 */
import type { Entry, EntryData } from './types'

/** Holds nothing but the count its words tell: made by the day box, no trade's price or money, no tag, picture, note, star or answer of his. */
function onlyTold(data: EntryData, writeUps: readonly string[]): boolean {
  if (data.kind !== 'run' || data.imported || data.tradeCountMax === null || data.said) return false
  if (data.entryPrice !== null || data.exitPrice !== null || data.r !== null || data.resultPoints !== null) return false
  const words = data.rawText.trim()
  if (words === '' || !writeUps.some((text) => text.includes(words))) return false
  if (data.setup !== null || data.confluences.length + data.mistakes.length + data.states.length + data.shots.length + data.noteIds.length > 0) return false
  if (data.rules.some((rule) => rule.answer !== null) || data.legs.some((leg) => leg.netCents !== null)) return false
  return !data.starredAt && !data.label && data.review.lookedAt === null && !data.review.model && data.review.lesson === ''
}

/**
 * The counts of a day that its own trades now tell one by one. `entries`: the calendar's own of that day; `singles`: how many
 * trades that day has one by one, with what is being added.
 */
export function toldOneByOne(entries: readonly Entry[], record: EntryData | null, singles: number): Entry[] {
  const writeUps = (record?.dayNotes?.writeUps ?? []).map((writeUp) => writeUp.text)
  if (writeUps.length === 0) return []
  return entries.filter((entry) => entry.deletedAt === null && !entry.data.draft && onlyTold(entry.data, writeUps) && singles >= entry.data.tradeCountMax!)
}

/** The day's own words with those of an entry that goes added, never twice. */
export function wordsKept(dayWords: string, words: string): string {
  const kept = words.trim()
  if (kept === '' || dayWords.includes(kept)) return dayWords
  return dayWords.trim() === '' ? kept : `${dayWords.replace(/\s+$/, '')}\n\n${kept}`
}
