/**
 * Placing his words on a day (DAY.md 4.2, 5.3.2, 5.3.7). No React here: the page calls these and
 * shows what they answer.
 *
 *   placeWriteUp(day, text, book)   one write-up of the day read by the day reader and put where it
 *                             belongs (words onto trades, trades made from words, the day's own
 *                             words and the write-up whole onto the day's record), in ONE batch:
 *                             one Undo takes all of it back
 *   splitRun(day, runId)      the same over the words of an old "several trades" entry; the
 *                             entry goes to the Trash in the same step
 *   undoPlacing / undoSplit   take the step back by its label, wherever it lies on the stack
 *   draftOf / keepDraft       what he typed in the box and has not placed yet, by day: kept when
 *                             the page is left, and when the app is closed
 *
 * Eval | Funded (DAY.md 5.1): each calendar has its own page of a date, so everything here is of one
 * calendar (`book`, the page's own): the day's trades the words are read against, the trades they
 * make, the day's record they land on, and the box's draft.
 *
 * The reading is local and exact: nothing leaves the computer, and no number is made up. The
 * same text placed twice changes nothing; a write that fails is taken back whole, so the words
 * (still in the box) can be placed again.
 */
import { dayContextFor, dayTradesFor, planDay, readDay, type DayContext, type DayPlan, type WordTrade } from '@shared/trades/dayreader'
import { computerZone } from '@shared/trades/time'
import { bookOf, daySlot, type DaySlot } from '@shared/trades/book'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import { newId } from '../../lib/ids'
import { loadSpelling } from '../../lib/spelling'
import { draft as keptDraft, keepDraft as keepInFile } from '../../state/drafts'
import { appNow } from '../../state/store'
import { applyBatch, undoBatchStep } from '../actions'
import { bookEntries, dayRecordOf, showingBook } from '../select'
import { getTrades, useTrades, type JournalUndo, type TradesState } from '../store'

/** The undo step of a placed write-up, as Ctrl+Z says it ("Place the day’s words undone."). */
export const PLACE_LABEL = 'Place the day’s words'
/** The undo step of a run split into its trades. */
export const SPLIT_LABEL = 'Split into trades'

export type PlaceResult =
  | { kind: 'placed'; counts: DayPlan['counts']; hadFile: boolean; text: string }
  /** The same words are on the day already: nothing was changed. */
  | { kind: 'already' }
  /** Nothing to place (only spaces), or the journal is not here. */
  | { kind: 'nothing' }
  /** A write did not go through: everything was taken back, the words are the caller's to keep. */
  | { kind: 'failed' }

interface Read {
  plan: DayPlan
  /** The trades the words tell that the journal does not have, with the numbers read for each. */
  made: readonly WordTrade[]
  hadFile: boolean
}

const MARKETS: readonly string[] = ['ES', 'MES', 'NQ', 'MNQ']

/**
 * The day reader over `text`, against the day's trades in `book` as the journal has them now.
 * `from`: the entry whose words these are (a run being split): it is left out of the day's
 * trades, and its own market is the one the words are read in.
 */
async function read(day: DayKey, text: string, state: TradesState, book: Book, from: Entry | null = null): Promise<Read> {
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  const entries = bookEntries(state, book).filter((entry) => entry.id !== from?.id)
  const config = state.config
  const base = dayContextFor(day, entries, config, { computerZone: computerZone(), speller })
  const market = from?.data.instrument ?? null
  const context: DayContext = market !== null && MARKETS.includes(market) ? { ...base, instrument: market as DayContext['instrument'] } : base
  const reading = readDay(text, dayTradesFor(entries, day, config), context)
  const plan = planDay(reading, text, { entries, dayRecord: dayRecordOf(day, state, book), config, context, accountsFrom: from }, { now: appNow(), newId, speller })
  const hadFile = entries.some((entry) => entry.data.day === day && entry.data.kind === 'trade' && !!entry.data.imported)
  return { plan, made: reading.made, hadFile }
}

const batchOf = (plan: DayPlan): Parameters<typeof applyBatch>[0] => ({ create: plan.create, update: plan.update.map(({ id, recipe }) => ({ id, recipe })), trash: plan.lift ?? [] })

/**
 * His words about the day placed on its page in `book` (the day page passes its own calendar). `boxed`: typed in the
 * day's box, where an Undo puts them back; what he told Q (q/capture/log.ts) still stands in its chat.
 */
export async function placeWriteUp(day: DayKey, text: string, book: Book = showingBook(), boxed = true): Promise<PlaceResult> {
  if (text.trim() === '' || !getTrades().loaded) return { kind: 'nothing' }
  const { plan, hadFile } = await read(day, text, getTrades(), book)
  if (plan.already) return { kind: 'already' }
  const result = await applyBatch({ ...batchOf(plan), book }, PLACE_LABEL)
  if (!result.ok) {
    // Part of it may be stored: all of it is taken back, so the same words can be placed again.
    await undoBatchStep(PLACE_LABEL)
    return { kind: 'failed' }
  }
  if (boxed) stands(day, book, text)
  return { kind: 'placed', counts: plan.counts, hadFile, text }
}

export function undoPlacing(): Promise<boolean> {
  return undoBatchStep(PLACE_LABEL)
}

// A placing taken back (the line's Undo, Ctrl+Z, from this page or any other) takes the write-up
// off the day's record. His words are then his again: they go back into the day's draft, so the
// box shows them, now or when the day is next opened. Nothing typed is lost to an Undo.

/** The write-ups placed since the app started, by the day's page (its slot): the ones an Undo can still take back. */
const standing = new Map<DaySlot, { day: DayKey; book: Book; texts: string[] }>()
const returned = new Set<(day: DayKey, book: Book) => void>()
let watching = false

function stands(day: DayKey, book: Book, text: string): void {
  const slot = daySlot(book, day)
  standing.set(slot, { day, book, texts: [...(standing.get(slot)?.texts ?? []), text] })
  if (watching) return
  watching = true
  useTrades.subscribe((state) => {
    for (const [slot, held] of standing) {
      const kept = state.days[slot]?.data.dayNotes?.writeUps ?? []
      const gone = held.texts.filter((text) => !kept.some((writeUp) => writeUp.text === text))
      if (gone.length === 0) continue
      standing.set(slot, { ...held, texts: held.texts.filter((text) => !gone.includes(text)) })
      const draft = draftOf(held.day, held.book)
      keepDraft(held.day, [...(draft.trim() === '' ? [] : [draft]), ...gone].join('\n\n'), held.book)
      for (const tell of returned) tell(held.day, held.book)
    }
  })
}

/**
 * Told when a day's write-up was taken back and its words are in that page's draft again (the
 * day, and the calendar whose page it is). Returns how to stop listening.
 */
export function onWordsReturned(listener: (day: DayKey, book: Book) => void): () => void {
  returned.add(listener)
  return () => {
    returned.delete(listener)
  }
}

// ---------------------------------------------------------------- an old run, split into its trades

export type SplitResult =
  | { kind: 'split'; counts: DayPlan['counts'] }
  /** Its words do not tell its trades with their prices: the entry stays as it is (its money is not traded for a guess). */
  | { kind: 'no-trades' }
  | { kind: 'failed' }

export async function splitRun(day: DayKey, runId: string): Promise<SplitResult> {
  const state = getTrades()
  const run = state.entries[runId]
  if (!run || run.data.kind !== 'run' || run.data.rawText.trim() === '') return { kind: 'no-trades' }
  // The trades it is split into are in the run's own calendar, whichever is showing.
  const book = bookOf(run.data)
  const { plan, made } = await read(day, run.data.rawText, state, book, run)
  if (plan.already || plan.counts.made + plan.counts.onTrades === 0) return { kind: 'no-trades' }
  // A trade made without its In price would stand in for the run's money with nothing: then it is not split.
  if (made.some((trade) => trade.entry === null)) return { kind: 'no-trades' }
  // One step: the run goes to the Trash as its trades are made, and one Undo brings it back as they go.
  const batch = batchOf(plan)
  // The trades made carry the run's accounts (planDay: accountsFrom), never its size.
  const result = await applyBatch({ ...batch, trash: [...(plan.lift ?? []), runId], book }, SPLIT_LABEL)
  if (!result.ok) {
    await undoBatchStep(SPLIT_LABEL)
    return { kind: 'failed' }
  }
  return { kind: 'split', counts: plan.counts }
}

/** Take a split back: the trades it made go, the day's record is as it was, the run returns. */
export function undoSplit(): Promise<boolean> {
  return undoBatchStep(SPLIT_LABEL)
}

// ---------------------------------------------------------------- the box's draft

const DRAFT_KEY = 'tn.day.draft.'

/** Where a page's draft is kept: 'tn.day.draft.<day>' in Eval (as always, so no draft of before is lost), 'tn.day.draft.funded.<day>' in Funded. */
const draftKey = (day: DayKey, book: Book): string => DRAFT_KEY + (book === 'funded' ? `funded.${day}` : day)
/** And in the notes file (state/drafts.ts), which is on the disk a second after he typed: Local Storage can be a minute behind when the app is killed. */
const fileKey = (day: DayKey, book: Book): string => `day.${book}.${day}`

/** What he typed in the day's box and has not placed, on that date's page in `book` (the calendar showing unless given). */
export function draftOf(day: DayKey, book: Book = showingBook()): string {
  const held = keptDraft(fileKey(day, book))
  if (held !== null) return held
  try {
    return window.localStorage.getItem(draftKey(day, book)) ?? ''
  } catch {
    return ''
  }
}

/** Remember the box's words for the day's page in `book` ('' forgets them). Kept on this computer only. */
export function keepDraft(day: DayKey, text: string, book: Book = showingBook()): void {
  const key = draftKey(day, book)
  keepInFile(fileKey(day, book), text)
  try {
    if (text === '') window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, text)
  } catch {
    // The notes file has it.
  }
}
