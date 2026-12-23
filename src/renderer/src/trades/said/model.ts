/**
 * A trade only said (math.ts `isSaidOnly`: typed in the journal, or told to Q), and the trade on
 * file it turns out to be. Pure: no store, no window, so every rule here is checked in the tests.
 *
 *   linkCandidates   the trades his file brought that it could be: that trading day, live, on
 *                    file, taken, of the same market family and side when his words say them,
 *                    nearest in time first
 *   linkedData       the trade on file with his words, pictures and tags added, and the moment he
 *                    told Q kept as its receipt; its numbers stay the file's own
 *   onFileFor        for a trade he tells Q about once that day's file is in: the trades of the
 *                    file it could be, and the one the import's own rule would give his words to
 *
 * The import links a said-only entry by itself when its market, side and time fit one trade of the
 * file (import/plan.ts `fills`). These are for the rest: he picks the trade, his words go onto it,
 * and the said-only entry goes to the Trash in the same step, so the trade is counted once. A run
 * he typed ("took 4-5 trades in the hour") is no one trade of the file: it is never linked, and the
 * file's trades of those minutes are the ones counted (`linkable`). One he told Q keeps its Link.
 */
import type { Speller } from '@shared/spelling'
import { momentsOf } from '@shared/trades/import/entry'
import { TYPED_WINDOW_MS } from '@shared/trades/import/plan'
import { familyOf } from '@shared/trades/import/products'
import { isSaidOnly } from '@shared/trades/math'
import { isLive, realStartMin } from '@shared/trades/query'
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

/** A trade his file brought on that trading day: live, taken, on file. */
const onFileThatDay = (other: Entry, day: string): boolean => isLive(other) && other.data.kind === 'trade' && !!other.data.imported && !other.data.missed && other.data.day === day

/** The trades of the file that day of the market family and side his words give (any, for what they leave out), nearest to `at` first. */
function fitting(data: EntryData, entries: readonly Entry[], at: number, skip: string | null): Entry[] {
  const family = given(data, 'instrument') ? familyOf(data.instrument) : null
  const side = given(data, 'direction') ? data.direction : null
  return entries
    .filter((other) => other.id !== skip && onFileThatDay(other, data.day) && (family === null || familyOf(other.data.instrument) === family) && (side === null || other.data.direction === side))
    .sort((a, b) => Math.abs(a.data.imported!.tIn - at) - Math.abs(b.data.imported!.tIn - at) || a.data.imported!.tIn - b.data.imported!.tIn || (a.id < b.id ? -1 : 1))
}

export function linkCandidates(said: Entry, entries: readonly Entry[], zone: string): Entry[] {
  if (!isLive(said) || !linkable(said.data)) return []
  return fitting(said.data, entries, placedAt(said.data, zone), said.id)
}

/**
 * Whether a said-only entry can be linked to a trade from the file: one trade, or anything he told
 * Q (told as one trade, "Several" chosen after). A run he typed ("took 4-5 trades in the hour") is
 * no one trade of the file: the file's trades of those minutes are the ones counted.
 */
export function linkable(data: EntryData): boolean {
  return isSaidOnly(data) && (data.kind === 'trade' || !!data.said)
}

/** What the file of that day already holds for a trade he tells Q about (q/capture/log.ts). */
export interface OnFile {
  /** The day's trades from the file of the market family and side his words give, nearest first: the ones Link offers. */
  could: Entry[]
  /**
   * Of those, the ones the import itself would give his words to: within five minutes of the In
   * time he gave (import/plan.ts `TYPED_WINDOW_MS`), every one when he gave none.
   */
  near: Entry[]
}

/**
 * A trade told to Q once that day's file is in: the trades it could be. Null while no trade of
 * that day came from a file, so an import may still confirm it. An import never fills a said-only
 * entry with a trade it already brought (it is "same" by its key), so Q puts his words on the one
 * trade that fits instead of keeping a twin no file will ever confirm.
 */
export function onFileFor(data: EntryData, entries: readonly Entry[], zone: string): OnFile | null {
  if (!entries.some((other) => onFileThatDay(other, data.day))) return null
  // The In time he gave (a default time places nothing).
  const typed = realStartMin(data) === null ? null : momentsOf(data, zone)?.tIn ?? null
  const could = fitting(data, entries, placedAt(data, zone), null)
  // The import's own rule: the file's minute against the minute he typed.
  const near = typed === null ? could : could.filter((other) => Math.abs(Math.floor(other.data.imported!.tIn / 60_000) * 60_000 - typed) <= TYPED_WINDOW_MS)
  return { could, near }
}

/**
 * What a said-only entry waits for before it counts, said the same way in the quick box's line, on
 * its page and in its panel:
 *   run      a run ("took 4-5 trades in the hour"): no file fills it; the trades the file brings
 *            for those minutes are the ones counted
 *   link     a trade whose day's file is in and holds a trade like it (its market family and side,
 *            that day): an import never fills it now, since that trade is on file already ("same"
 *            by its key), so he links it on its page, as Q says for a trade told to Q once the
 *            day's file is in (q/capture/thought.ts `receipt`)
 *   import   any other trade: the import fills it when its market, side and time fit one trade of
 *            a file, and a file not in yet may still hold it
 */
export type SaidWait = 'run' | 'import' | 'link'

export function saidWait(data: EntryData, entries: readonly Entry[], zone: string): SaidWait {
  if (data.kind === 'run') return 'run'
  return (onFileFor(data, entries, zone)?.could.length ?? 0) > 0 ? 'link' : 'import'
}

/** The quick box's line for a trade it kept as said only, after "Saved: " ("Saved: said only until your copier file confirms it"). */
export function savedSaidLine(wait: SaidWait): string {
  switch (wait) {
    case 'run':
      return 'said only. The trades in your copier file are the ones counted'
    case 'link':
      return 'said only. Your file for that day is in: open it and choose Link'
    default:
      return 'said only until your copier file confirms it'
  }
}

/** The head of a said-only entry's page: "Said only · counts once your Tradesyncer import confirms the fill". */
export function saidHead(wait: SaidWait): string {
  switch (wait) {
    case 'run':
      return 'Said only · the trades in your Tradesyncer file for those minutes are the ones counted'
    case 'link':
      return 'Said only · your file for that day is in: link it to its trade below'
    default:
      return 'Said only · counts once your Tradesyncer import confirms the fill'
  }
}

/** The one-time help on the day page (SaidOnlyHelp.tsx): true of a trade and a run he typed, before its file and after. */
export const SAID_ONLY_HELP = 'Said only: a trade you type is your words, not a fill. It counts in no total, win rate or R: only the trades in your copier file do. Import the day’s file, and link any it does not match on its page.'

/** The "Said only" tag's title on a day card and in the Log: who said it (`told`: to Q), and what makes it count. */
export function saidTitle(told: boolean, run: boolean): string {
  const who = told ? 'You told Q' : 'You typed it'
  return run
    ? `${who}. Your words, not fills: the trades your Tradesyncer import brings for those minutes are the ones counted.`
    : `${who}. It counts once your Tradesyncer import confirms the fill, or once you link it to the trade your file brought.`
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
