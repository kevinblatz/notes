/**
 * A trade only said to Q (math.ts `isSaidOnly`), and the trade on file it turns out to be. Pure:
 * no store, no window, so every rule here is checked in the tests.
 *
 *   linkCandidates   the trades his file brought that it could be: that trading day, live, on
 *                    file, taken, of the same market family and side when his words say them,
 *                    nearest in time first
 *   linkedData       the trade on file with his words, pictures and tags added, and the moment he
 *                    told Q kept as its receipt; its numbers stay the file's own
 *
 * The import links a said-only entry by itself when its market, side and time fit one trade of the
 * file (import/plan.ts `fills`). These are for the rest: he picks the trade, his words go onto it,
 * and the said-only entry goes to the Trash in the same step, so the trade is counted once.
 */
import type { Speller } from '@shared/spelling'
import { momentsOf } from '@shared/trades/import/entry'
import { familyOf } from '@shared/trades/import/products'
import { isSaidOnly } from '@shared/trades/math'
import { isLive } from '@shared/trades/query'
import { applySuggestions, provenanceOf } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry, reconcile, type Field } from '@shared/trades/reader/read'
import { organizeWriteUp, voteFromFields } from '@shared/trades/reader/writeUp'
import { MAX_PARAGRAPH, MAX_SHOTS } from '@shared/trades/sanitize'
import type { Entry, EntryData, JournalConfig, Origin, SaidMark } from '@shared/trades/types'

/** What his words may add to a trade the file brought: what the trade was about, never a number (as Q's follow-up, q/capture/thought.ts). */
const TAGS = new Set<Field>(['setup', 'bias', 'session', 'timeframe', 'confluence', 'mindset', 'mistake', 'rule', 'rulesAll'])

/** The same words already on the trade, as a line of their own. */
function alreadyOn(data: EntryData, text: string): boolean {
  return text !== '' && `\n${data.rawText.trim()}\n`.includes(`\n${text}\n`)
}

/** When his words place the trade: the In time he gave, else when he told Q, else when it was logged. */
function placedAt(data: EntryData, zone: string): number {
  return momentsOf(data, zone)?.tIn ?? data.said?.at ?? data.loggedAt
}

/** A value his words or his hand gave, not one the app put in by default. */
const given = (data: EntryData, field: 'instrument' | 'direction'): boolean => data[field] !== null && data.origins[field]?.from !== 'default'

export function linkCandidates(said: Entry, entries: readonly Entry[], zone: string): Entry[] {
  const data = said.data
  if (!isLive(said) || !isSaidOnly(data)) return []
  const family = given(data, 'instrument') ? familyOf(data.instrument) : null
  const side = given(data, 'direction') ? data.direction : null
  const at = placedAt(data, zone)
  return entries
    .filter((other) => {
      const theirs = other.data
      if (other.id === said.id || !isLive(other) || theirs.kind !== 'trade' || !theirs.imported || theirs.missed || theirs.day !== data.day) return false
      return (family === null || familyOf(theirs.instrument) === family) && (side === null || theirs.direction === side)
    })
    .sort((a, b) => Math.abs(a.data.imported!.tIn - at) - Math.abs(b.data.imported!.tIn - at) || a.data.imported!.tIn - b.data.imported!.tIn || (a.id < b.id ? -1 : 1))
}

/** Items of `extra` whose key `items` does not hold yet, after `items`. */
function joined<T>(items: readonly T[], extra: readonly T[], key: (item: T) => string): T[] {
  const held = new Set(items.map(key))
  return [...items, ...extra.filter((item) => !held.has(key(item)))]
}

/** Set by his hand on the said-only entry: words put the rest, and the reading below reads those again. */
const byHand = <T extends { origin?: Origin }>(items: readonly T[]): T[] => items.filter((item) => item.origin === undefined)

/** The earlier of two receipts: when he first told Q. */
function firstSaid(a: SaidMark | null | undefined, b: SaidMark | null | undefined): SaidMark | null {
  if (!a) return b ?? null
  if (!b) return a
  return b.at < a.at ? b : a
}

/**
 * The trade on file once the said-only entry is linked to it. His words go after the trade's own,
 * and only they are read, as Q reads a follow-up (q/capture/thought.ts): they bring what the trade
 * was about, never a number, so the file's numbers, market, side and times stay exactly as they
 * are. He picked the trade, so a time or a market in his words is not held against the file's.
 * `{ warning }` when the two do not fit in one entry.
 */
export function linkedData(said: EntryData, onFile: EntryData, now: number, config: JournalConfig, speller: Speller | null): { data: EntryData } | { warning: string } {
  const text = said.rawText.trim()
  const words = alreadyOn(onFile, text) ? '' : text
  const shots = said.shots.filter((shot) => !onFile.shots.some((held) => held.id === shot.id))
  const prefix = onFile.rawText !== '' && words !== '' ? `${onFile.rawText}\n` : onFile.rawText
  if (prefix.length + words.length > MAX_PARAGRAPH || onFile.shots.length + shots.length > MAX_SHOTS) {
    return { warning: 'There is too much for one trade. Shorten the words or remove a picture on one of them first.' }
  }
  let next: EntryData = structuredClone(onFile)
  if (words !== '') {
    const context = readerContext(config, [], now, speller)
    const { fill } = reconcile(readEntry(words, context), onFile.reader, provenanceOf(onFile))
    // Spans count from the paragraph's first character: his words start after the trade's own.
    const picks = fill.filter(({ field }) => TAGS.has(field)).map((item) => ({ ...item, spans: item.spans.map(({ from, to }) => ({ from: prefix.length + from, to: prefix.length + to })) }))
    next = applySuggestions({ ...onFile, rawText: prefix + words }, picks, config)
    next.legs = onFile.legs
    // As Q's follow-up: a write-up that does not hold the new words is not kept.
    next.writeUp = speller?.ready ? organizeWriteUp(next.rawText, speller, (sentence) => voteFromFields(readEntry(sentence, context).suggestions.map((item) => item.field))) : null
  }
  next.shots = [...onFile.shots, ...shots]
  next.confluences = joined(next.confluences, byHand(said.confluences), (item) => `${item.id} ${item.tf ?? ''}`)
  next.timeframes = joined(next.timeframes, byHand(said.timeframes), (item) => item.id)
  next.states = joined(next.states, byHand(said.states), (item) => `${item.id} ${item.phase ?? ''}`)
  next.mistakes = joined(next.mistakes, byHand(said.mistakes), (item) => item.id)
  // A rule he answered by hand: its answer comes too, onto the trade's own copy of that rule when it has one still open.
  const answered = byHand(said.rules).filter((rule) => rule.answer !== null)
  next.rules = next.rules.map((rule) => {
    const mine = answered.find((item) => item.ruleId === rule.ruleId)
    return rule.answer === null && mine ? { ...rule, answer: mine.answer } : rule
  })
  next.rules = joined(next.rules, answered, (item) => item.ruleId)
  if (next.setup === null && said.setup !== null && said.origins.setup === undefined) next.setup = said.setup
  if (next.bias === null && said.bias !== null && said.origins.bias === undefined) next.bias = said.bias
  next.noteIds = [...new Set([...onFile.noteIds, ...said.noteIds])]
  if (!next.label && said.label) next.label = said.label
  if (next.starredAt == null && said.starredAt != null) next.starredAt = said.starredAt
  const receipt = firstSaid(onFile.said, said.said)
  if (receipt) next.said = receipt
  return { data: next }
}
