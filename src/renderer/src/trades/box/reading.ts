/**
 * The reading step behind Enter in the box, as plain functions (no React, no store).
 *
 * From an entry that already holds his words, the config, the other entries and the word list:
 *   planReading   what the reading would do, as the two recipes `updateEntry` runs (his words
 *                 saved; then the fill, which is the one undo step), how many values it fills
 *                 ("Filled 10 from your words"), and what it is not sure about.
 *   planQuickReading   the same for the quick box, which has no "Not sure" row: words of a setup
 *                 he saw and did not take are kept as that, in the fill (never as a trade).
 *   takenAfterAll "I took it": a setup kept as not taken is a trade after all.
 *   takenAndRead  the same on the quick box's line, his words read as that trade in the same step.
 *   tookIt        "I took it" chosen on the trade page: the not-taken reading turned down, whatever
 *                 the flag says now.
 *   offersOf      the "Not sure" row of an entry as it stands now (the same reading, nothing changed).
 *   takeOffer / dropOffer   what taking or dropping one "Not sure" chip does to the entry.
 *   wordPieces    the paragraph cut at the edges of the words behind each filled value, so the
 *                 box can light them.
 *
 * Nothing here decides how a value goes into an entry: that is reader/apply.ts, the only code
 * that does. This file only calls it, so provenance, reading again and "by hand" stay solved there.
 */
import type { Speller } from '@shared/spelling'
import { journalClock } from '@shared/trades/time'
import { type ApplyOptions, applySuggestions, chooseAlternative, contextFor, dismissSuggestion, hasTradeFacts, provenanceOf, readInto, readPassAgain, type ReadResult, setByHand, takeBack, withdrawKeys } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { MISSED_KEY, readEntry, reconcile, type ReaderContext, type Suggestion } from '@shared/trades/reader/read'
import type { Entry, EntryData, JournalConfig, ScalarField, Span } from '@shared/trades/types'
import { clock, price } from '../format'

/** One chip of the "Not sure" row: something the words may say, offered and never filled. */
export interface Offer {
  key: string
  /** What the chip says: "Silver Bullet?", "MES or MNQ?", "Around 9:47, when you logged it?". */
  text: string
  /** Two readings the words allow, picked with 1 and 2; null when there is one. */
  choices: Array<{ key: string; label: string }> | null
  /** What the two readings are about, when their own words do not say ("Waited for the killzone:"). */
  lead: string | null
  /**
   *   reading       an ordinary reading at medium confidence
   *   run           "Looks like 2 trades. Log as a run?"
   *   rule          a "my rule is ..." sentence: taking it adds the rule to his list
   *   logged-time   no time was read: the moment he logged it, offered as the In time
   */
  kind: 'reading' | 'run' | 'rule' | 'logged-time'
  /** The words it came from (none for the logged time). */
  spans: Span[]
  suggestion: Suggestion
}

export interface ReadPlan {
  /**
   * The entry with his words saved and nothing new filled: what was read before is kept where
   * its words still are (with fresh positions), a value whose words are gone is withdrawn, and
   * the write-up is rebuilt. This is what Undo of the fill goes back to.
   */
  saved: EntryData
  /** The entry after the reading: `saved` plus what this reading fills. */
  data: EntryData
  /** For `updateEntry`, in this order: first the words (no undo step), then the fill (ONE undo step). */
  saveRecipe: (data: EntryData) => EntryData
  fillRecipe: (data: EntryData) => EntryData
  /** True when the fill step changes anything (a value, a default that depends on the words). */
  fills: boolean
  /** Values this reading put in. */
  filled: Suggestion[]
  /** Keys whose words are gone: their values were taken back out. */
  withdrawn: string[]
  /** The "Not sure" row after the reading. */
  offers: Offer[]
}

/** In `reader.dismissed` once he turned the logged time down: it is not offered again on this entry. */
export const LOGGED_TIME_KEY = 'logged:entryTime'

/** "Filled 10 from your words": the receipt's first line and the name of the undo step. */
export function filledLabel(count: number): string {
  return `Filled ${count} from your words`
}

/** What the receipt says under a reading. `again`: the paragraph had been read before. */
export function receiptLine(filled: number, withdrawn: number, again: boolean): string {
  if (filled > 0) return again ? `Filled ${filled} more from your words` : filledLabel(filled)
  if (again) return withdrawn > 0 ? `Read again. Took back ${withdrawn} no longer in your words.` : 'Read again. Nothing new to fill in.'
  return 'Saved your words. Nothing to fill in from them yet.'
}

/** The entries logged before this one: what "the last instrument" and "micros" go by. */
function historyBefore(entry: Pick<Entry, 'id' | 'data'>, entries: readonly Entry[]): Entry[] {
  return entries.filter((other) => other.id !== entry.id && other.data.loggedAt <= entry.data.loggedAt)
}

function offerText(suggestion: Suggestion, reading: readonly Suggestion[]): string {
  const value = suggestion.value
  if (suggestion.field === 'kind') {
    const count = reading.find((other) => other.field === 'tradeCount')?.value as { min?: unknown; max?: unknown } | undefined
    const trades = typeof count?.min === 'number' && typeof count.max === 'number' ? (count.min === count.max ? `${count.min}` : `${count.min}–${count.max}`) : 'several'
    return `Looks like ${trades} trades. Log as a run?`
  }
  // "Entry" never means a price here: the four prices are In, Stop, Target and Out.
  if (suggestion.field === 'entryPrice' && typeof value === 'number' && !suggestion.alternatives) return `In ${price(value)}?`
  if (suggestion.field === 'exitPrice' && typeof value === 'number' && !suggestion.alternatives) return `Out ${price(value)}?`
  return `${suggestion.label.replace(/[?.]+$/, '')}?`
}

/** A rule's answer in the journal's own words: a rule is followed or "not this time", never "broken". */
const answerWords = (key: string, label: string): string => (key.endsWith(':broken') ? 'Not this time' : key.endsWith(':followed') ? 'Followed' : label)

function offerOf(suggestion: Suggestion, reading: readonly Suggestion[]): Offer {
  const rule = suggestion.field === 'rule'
  const choices = suggestion.alternatives && suggestion.alternatives.length > 0 ? suggestion.alternatives.slice(0, 2).map((alternative) => ({ key: alternative.key, label: rule ? answerWords(alternative.key, alternative.label) : alternative.label })) : null
  // "Rule text: followed or broken?" names the rule before the colon.
  const colon = suggestion.label.lastIndexOf(':')
  const lead = rule && colon > 0 ? `${suggestion.label.slice(0, colon)}:` : null
  return {
    key: suggestion.key,
    text: rule && lead ? `${lead} ${choices ? `${choices.map((choice) => choice.label.toLowerCase()).join(' or ')}` : answerWords(suggestion.key, suggestion.label.slice(colon + 1).trim()).toLowerCase()}?` : offerText(suggestion, reading),
    choices,
    lead: choices ? lead : null,
    kind: suggestion.field === 'kind' ? 'run' : suggestion.field === 'newRule' ? 'rule' : 'reading',
    spans: suggestion.spans,
    suggestion
  }
}

/** The single values that make an entry a trade, with the field their origin is kept under. */
const TRADE_SCALARS: ReadonlyArray<[keyof EntryData, ScalarField]> = [
  ['instrument', 'instrument'], ['direction', 'direction'], ['setup', 'setup'],
  ['entryPrice', 'entryPrice'], ['stopPrice', 'stopPrice'], ['targetPrice', 'targetPrice'], ['exitPrice', 'exitPrice'], ['stopDistance', 'stopDistance'], ['resultPoints', 'resultPoints'],
  ['entryMin', 'entryMin'], ['exitMin', 'exitMin'], ['windowStartMin', 'window'], ['tradeCountMin', 'tradeCount'], ['winners', 'winners'], ['losers', 'losers'], ['breakevens', 'breakevens'],
  ['outcome', 'outcome'], ['r', 'r'], ['riskCents', 'risk'], ['contracts', 'contracts']
]

/** The reader's fields that make words a trade (as reader/apply.ts counts them). */
const TRADE_FIELDS: ReadonlySet<string> = new Set([
  'kind', 'instrument', 'direction', 'setup', 'confluence', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints',
  'entryTime', 'exitTime', 'window', 'tradeCount', 'winners', 'losers', 'breakevens', 'outcome', 'r', 'risk', 'accounts', 'leg', 'contracts', 'pnl'
])

/**
 * Spec 3.2: the In time is never filled silently. With one trade, no time on it and none read,
 * the moment of logging is offered; taking it sets the time by hand. Words with no trade in them
 * (how he feels, what he is working on) are not a trade: no time is offered for them.
 */
function loggedTimeOffer(data: EntryData, asked: readonly Suggestion[], reading: readonly Suggestion[], config: Pick<JournalConfig, 'profile'>): Offer | null {
  if (data.kind !== 'trade' || data.missed || data.entryMin !== null || data.rawText.trim() === '') return null
  // What the words say counts as well as what is on the entry: the row is the same before the fill lands and after.
  if (!hasTradeFacts(data) && !reading.some((suggestion) => TRADE_FIELDS.has(suggestion.field))) return null
  if (data.reader.dismissed.includes(LOGGED_TIME_KEY) || asked.some((suggestion) => suggestion.field === 'entryTime')) return null
  const minutes = journalClock(data.loggedAt, config.profile.timeZone).minutes
  const label = `Around ${clock(minutes)}, when you logged it`
  return {
    key: LOGGED_TIME_KEY,
    text: `${label}?`,
    choices: null,
    lead: null,
    kind: 'logged-time',
    spans: [],
    suggestion: { key: LOGGED_TIME_KEY, field: 'entryTime', value: minutes, label, confidence: 'medium', spans: [], why: 'logged' }
  }
}

/** A run asked about comes first (it changes what the rest means), then the readings in text order, then the logged time. */
function offersFrom(data: EntryData, asked: readonly Suggestion[], reading: readonly Suggestion[], config: Pick<JournalConfig, 'profile'>): Offer[] {
  const offers = asked.map((suggestion) => offerOf(suggestion, reading))
  offers.sort((a, b) => Number(b.kind === 'run') - Number(a.kind === 'run'))
  const logged = loggedTimeOffer(data, asked, reading, config)
  return logged ? [...offers, logged] : offers
}

/**
 * Read an entry's paragraph. `entry` holds the words already (they are saved before anything is
 * read); `entries` is the journal (the entry itself and anything logged later are passed over);
 * `speller` is the app's corrector, or null before the word list is in (typos are then read as
 * typed and the write-up waits). The moment of logging is the entry's own `loggedAt`, so
 * "yesterday" means the same day however often the paragraph is read again.
 */
export function planReading(entry: Pick<Entry, 'id' | 'data'>, config: JournalConfig, entries: readonly Entry[], speller: Speller | null, options?: ApplyOptions): ReadPlan {
  // A setup he let go, kept as that by the day box or by Q: his edited words stay one's. (The quick box's is read again whole: its words may be a trade's now.)
  // One he marked by hand after it was read as a trade is read again as the trade's words.
  const { data } = entry
  const letGo = data.missed && !data.reader.applied.includes(MISSED_KEY) && !(['direction', 'entryPrice', 'entryMin', 'exitPrice'] as const).some((field) => data.origins[field]?.from === 'words')
  return plan(entry, config, entries, speller, options, letGo ? readPassAgain : readInto)
}

/**
 * The quick box's reading (DAY.md 5.6): the same reading, for a box that answers with one line
 * and has no "Not sure" row, so an offer made there is never seen. One offer cannot wait for a
 * row: words of a setup he saw and did not take ("missed the short off the eqh sweep, didnt take
 * it", "wanted to short 6890 but didnt take it", "sat out the london long") are kept as that, in
 * the fill with the rest, and never as a trade of his; an import never gives such an entry a
 * trade's numbers (import/plan.ts). Words that only look like it ("missed my alarm": nothing in
 * them says what was not taken) stay a thought, exactly as before. "I took it" on the line
 * (`takenAfterAll`) turns the reading down for good.
 */
export function planQuickReading(entry: Pick<Entry, 'id' | 'data'>, config: JournalConfig, entries: readonly Entry[], speller: Speller | null, options?: ApplyOptions): ReadPlan {
  return plan(entry, config, entries, speller, options, readQuick)
}

type ReadStep = (data: EntryData, context: ReaderContext, config: JournalConfig, options?: ApplyOptions) => ReadResult

/** `readInto`, and a setup he did not take kept as that (`planQuickReading`). */
function readQuick(data: EntryData, context: ReaderContext, config: JournalConfig, options?: ApplyOptions): ReadResult {
  const result = readInto(data, context, config, options)
  const missed = result.ask.find((suggestion) => suggestion.key === MISSED_KEY)
  if (!missed || !result.reading.notTaken?.setup) return result
  const next = applySuggestions(result.data, [missed], config, options)
  // Nothing went in (an imported entry never becomes one he did not take): the reading stands as it was.
  if (!next.reader.applied.includes(missed.key)) return result
  return { ...result, data: next, filled: [...result.filled, missed], ask: result.ask.filter((suggestion) => suggestion !== missed) }
}

/** The not-taken reading, turned down by "I took it". */
const NOT_TAKEN_READING: Suggestion = { key: MISSED_KEY, field: 'missed', value: true, label: '', confidence: 'medium', spans: [], why: 'hand' }

/**
 * "I took it" on the quick box's line: what was kept as a setup he did not take was a trade after
 * all. It is a trade from his words again, and the reading is turned down for good: it is never
 * filled or offered again on this entry, and an import takes the words for a trade's. The next
 * reading of the words reads them as his trade's (reader/apply.ts `contextFor`).
 */
export function takenAfterAll(data: EntryData, config: JournalConfig, options?: ApplyOptions): EntryData {
  if (!data.missed) return data
  const origin = data.origins.missed
  const next = origin?.from === 'words' ? takeBack(data, origin.key, config, options) : setByHand(data, 'missed', false, config, options)
  return next.reader.dismissed.includes(MISSED_KEY) ? next : dismissSuggestion(next, NOT_TAKEN_READING)
}

/**
 * "I took it" on the quick box's line, and the reading it allows at once: in the same step, his
 * words are read as the trade they tell ("missed the MES long at 6915.50": MES, long, 6915.50),
 * as Enter would read them again. Nothing changes on an entry not kept as missed.
 */
export function takenAndRead(entry: Pick<Entry, 'id' | 'data'>, config: JournalConfig, entries: readonly Entry[], speller: Speller | null, options?: ApplyOptions): EntryData {
  const took = takenAfterAll(entry.data, config, options)
  return took === entry.data ? took : planQuickReading({ id: entry.id, data: took }, config, entries, speller, options).data
}

/**
 * "I took it" chosen on the trade page (the "Taken or not" menu, or the bar's "Didn’t take it"
 * turned off): always his answer, whatever the flag says now. The not-taken reading is turned down
 * for good, so an entry saved before the quick box kept such words ("missed the short off the eqh
 * sweep, didnt take it", saved as a trade) is given its trade by an import too.
 */
export function tookIt(data: EntryData, config: JournalConfig, options?: ApplyOptions): EntryData {
  const next = takenAfterAll(data, config, options)
  return next.reader.dismissed.includes(MISSED_KEY) ? next : dismissSuggestion(next, NOT_TAKEN_READING)
}

function plan(entry: Pick<Entry, 'id' | 'data'>, config: JournalConfig, entries: readonly Entry[], speller: Speller | null, options: ApplyOptions | undefined, read: ReadStep): ReadPlan {
  const context = readerContext(config, historyBefore(entry, entries), entry.data.loggedAt, speller)
  const steps = (data: EntryData): { saved: EntryData; result: ReadResult } => {
    const result = read(data, context, config, options)
    // The same reading without its new fills: withdrawals and what was kept, as apply.ts does them.
    const asked = reconcile(result.reading, { dismissed: data.reader.dismissed, applied: data.reader.applied }, provenanceOf(data))
    const saved = applySuggestions(withdrawKeys(data, result.withdrawn, config, options), asked.kept, config, options)
    saved.writeUp = result.data.writeUp
    return { saved, result }
  }
  const before = entry.data
  const { saved, result } = steps(before)
  return {
    saved,
    data: result.data,
    // The entry may have moved on by the time a recipe runs (a picture arrived): then it is read as it is then.
    saveRecipe: (data) => (data === before ? saved : steps(data).saved),
    fillRecipe: (data) => (data === saved ? result.data : read(data, context, config, options).data),
    fills: result.filled.length > 0 || !sameButSpans(saved, result.data),
    filled: result.filled,
    withdrawn: result.withdrawn,
    offers: offersFrom(result.data, result.ask, result.reading.suggestions, config)
  }
}

/** Two entries that differ at most in where their words were found. */
function sameButSpans(a: EntryData, b: EntryData): boolean {
  const strip = (data: EntryData): string => JSON.stringify({ ...data, reader: { ...data.reader, spans: null } })
  return strip(a) === strip(b)
}

/** The "Not sure" row of an entry as it stands: what a reading of its words would still ask. */
export function offersOf(entry: Pick<Entry, 'id' | 'data'>, config: JournalConfig, entries: readonly Entry[], speller: Speller | null): Offer[] {
  const data = entry.data
  if (data.rawText.trim() === '') return []
  // Only the asking half of a reading: nothing is applied and no write-up is built.
  const reading = readEntry(data.rawText, contextFor(data, readerContext(config, historyBefore(entry, entries), data.loggedAt, speller)))
  const asked = reconcile(reading, { dismissed: data.reader.dismissed, applied: data.reader.applied }, provenanceOf(data)).ask
  return offersFrom(data, asked, reading.suggestions, config)
}

/**
 * Take a "Not sure" chip: its value goes in as read from his words (the logged time: by hand,
 * as spec 3.2 says). `choice` is the key of the reading picked when the chip holds two. For a
 * rule offer the rule must already be in `config` (`ruleFromWords`, through `saveConfig`).
 * Returns the same data when there is nothing to take.
 */
export function takeOffer(data: EntryData, offer: Offer, choice: string | null, config: JournalConfig, options?: ApplyOptions): EntryData {
  if (offer.kind === 'logged-time') return setByHand(data, 'entryMin', offer.suggestion.value as number, config, options)
  let suggestion: Suggestion | null = offer.suggestion
  if (offer.choices) {
    if (choice === null) return data
    suggestion = chooseAlternative(offer.suggestion, choice)
  }
  if (!suggestion) return data
  const next = applySuggestions(data, [suggestion], config, options)
  // Nothing went in (his lists have no such item, or the field is his): the entry stays as it was.
  return next.reader.applied.includes(suggestion.key) ? next : data
}

/** Drop a "Not sure" chip: it is not offered again on this entry, whatever is typed later. */
export function dropOffer(data: EntryData, offer: Offer): EntryData {
  return dismissSuggestion(data, offer.suggestion)
}

/**
 * One trade or several, set on the switch. "Several" is a value set by hand. "One trade" is
 * what an entry is when nothing says otherwise, so choosing it also turns the run reading down:
 * the next reading must not flip the switch back.
 */
export function setKindByHand(data: EntryData, kind: EntryData['kind'], config: JournalConfig, options?: ApplyOptions): EntryData {
  // A trade from a file is one trade: nothing to set.
  if (data.imported && data.kind === 'trade') return data
  if (kind === 'run') return data.kind === 'run' && !data.origins.kind ? data : setByHand(data, 'kind', 'run', config, options)
  const key = data.origins.kind?.from === 'words' ? data.origins.kind.key : 'kind:run'
  const next = data.origins.kind?.from === 'words' ? takeBack(data, key, config, options) : setByHand(data, 'kind', 'trade', config, options)
  return next.reader.dismissed.includes('kind:run') ? next : dismissSuggestion(next, { key: 'kind:run', field: 'kind', value: 'run', label: '', confidence: 'medium', spans: [], why: 'hand' })
}

/** Leave last time's accounts and size off this entry ("same 3 evals as last time", switched off). */
export function withoutLastAccounts(data: EntryData, config: JournalConfig, options?: ApplyOptions): EntryData {
  let next = data
  if (next.legs.some((leg) => leg.origin?.from === 'default')) next = setByHand(next, 'legs', next.legs.filter((leg) => leg.origin?.from !== 'default'), config, options)
  if (next.origins.contracts?.from === 'default') next = setByHand(next, 'contracts', null, config, options)
  return next
}

// ---------------------------------------------------------------- the words behind the values

/** A stretch of the paragraph and the keys of the readings whose words it holds. */
export interface WordPiece {
  from: number
  to: number
  keys: string[]
}

/**
 * Cut the paragraph where the words of any reading begin or end. Only stretches that belong to
 * at least one reading are returned, in text order; words shared by two readings ("5 min fvg":
 * the timeframe and the confluence) come back once, carrying both keys. Spans that do not fit
 * the text (it changed since the reading) are left out.
 */
export function wordPieces(text: string, spans: Readonly<Record<string, readonly Span[]>>): WordPiece[] {
  const marks: Array<{ at: number; key: string; open: boolean }> = []
  for (const [key, list] of Object.entries(spans)) {
    for (const span of list) {
      if (!Number.isInteger(span.from) || !Number.isInteger(span.to) || span.from < 0 || span.to > text.length || span.from >= span.to) continue
      marks.push({ at: span.from, key, open: true }, { at: span.to, key, open: false })
    }
  }
  // At the same place, ends come before starts: two spans that touch do not overlap.
  marks.sort((a, b) => a.at - b.at || Number(a.open) - Number(b.open))
  const pieces: WordPiece[] = []
  const open = new Map<string, number>()
  let cursor = 0
  for (const mark of marks) {
    if (mark.at > cursor && open.size > 0) pieces.push({ from: cursor, to: mark.at, keys: [...open.keys()] })
    cursor = mark.at
    const count = (open.get(mark.key) ?? 0) + (mark.open ? 1 : -1)
    if (count > 0) open.set(mark.key, count)
    else open.delete(mark.key)
  }
  return pieces
}

/** The words a value was read from, as a tooltip quotes them: "ssl got swept … 5 min fvg". */
export function quoteOf(text: string, spans: readonly Span[] | undefined): string {
  if (!spans) return ''
  const parts = spans.filter((span) => span.from >= 0 && span.to <= text.length && span.from < span.to).map((span) => text.slice(span.from, span.to).replace(/\s+/g, ' ').trim())
  const quote = parts.filter(Boolean).join(' … ')
  return quote.length > 120 ? `${quote.slice(0, 117)}…` : quote
}
