/**
 * Placing his words on a day (DAY.md 4.2, 5.3.2, 5.3.7). No React here: the page calls these and
 * shows what they answer.
 *
 *   placeWriteUp(day, text)   one write-up of the day read by the day reader and put where it
 *                             belongs (words onto trades, trades made from words, the day's own
 *                             words and the write-up whole onto the day's record), in ONE batch:
 *                             one Undo takes all of it back
 *   splitRun(day, runId)      the same over the words of an old "several trades" entry; the
 *                             entry goes to the Trash in the same step
 *   undoPlacing / undoSplit   take the step back by its label, wherever it lies on the stack
 *   draftOf / keepDraft       what he typed in the box and has not placed yet, by day: kept when
 *                             the page is left, and when the app is closed
 *
 * The reading is local and exact: nothing leaves the computer, and no number is made up. The
 * same text placed twice changes nothing; a write that fails is taken back whole, so the words
 * (still in the box) can be placed again.
 */
import { dayContextFor, dayTradesFor, planDay, readDay, type DayContext, type DayPlan, type WordTrade } from '@shared/trades/dayreader'
import { setByHand } from '@shared/trades/reader/apply'
import { computerZone } from '@shared/trades/time'
import type { DayKey, Entry, EntryData, Leg } from '@shared/trades/types'
import { newId } from '../../lib/ids'
import { loadSpelling } from '../../lib/spelling'
import { appNow } from '../../state/store'
import { applyBatch, restoreEntry, trashEntry, undoBatchStep } from '../actions'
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
 * The day reader over `text`, against the day's trades as the journal has them now. `from`: the
 * entry whose words these are (a run being split): it is left out of the day's trades, and its
 * own market is the one the words are read in.
 */
async function read(day: DayKey, text: string, state: TradesState, from: Entry | null = null): Promise<Read> {
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  const entries = Object.values(state.entries).filter((entry) => entry.id !== from?.id)
  const config = state.config
  const base = dayContextFor(day, entries, config, { computerZone: computerZone(), speller })
  const market = from?.data.instrument ?? null
  const context: DayContext = market !== null && MARKETS.includes(market) ? { ...base, instrument: market as DayContext['instrument'] } : base
  const reading = readDay(text, dayTradesFor(entries, day, config), context)
  const plan = planDay(reading, text, { entries, dayRecord: state.days[day] ?? null, config, context }, { now: appNow(), newId, speller })
  const hadFile = entries.some((entry) => entry.data.day === day && entry.data.kind === 'trade' && !!entry.data.imported)
  return { plan, made: reading.made, hadFile }
}

const batchOf = (plan: DayPlan): Parameters<typeof applyBatch>[0] => ({ create: plan.create, update: plan.update.map(({ id, recipe }) => ({ id, recipe })) })

export async function placeWriteUp(day: DayKey, text: string): Promise<PlaceResult> {
  if (text.trim() === '' || !getTrades().loaded) return { kind: 'nothing' }
  const { plan, hadFile } = await read(day, text, getTrades())
  if (plan.already) return { kind: 'already' }
  const result = await applyBatch(batchOf(plan), PLACE_LABEL)
  if (!result.ok) {
    // Part of it may be stored: all of it is taken back, so the same words can be placed again.
    await undoBatchStep(PLACE_LABEL)
    return { kind: 'failed' }
  }
  stands(day, text)
  return { kind: 'placed', counts: plan.counts, hadFile, text }
}

export function undoPlacing(): Promise<boolean> {
  return undoBatchStep(PLACE_LABEL)
}

// A placing taken back (the line's Undo, Ctrl+Z, from this page or any other) takes the write-up
// off the day's record. His words are then his again: they go back into the day's draft, so the
// box shows them, now or when the day is next opened. Nothing typed is lost to an Undo.

/** The write-ups placed since the app started, by day: the ones an Undo can still take back. */
const standing = new Map<DayKey, string[]>()
const returned = new Set<(day: DayKey) => void>()
let watching = false

function stands(day: DayKey, text: string): void {
  standing.set(day, [...(standing.get(day) ?? []), text])
  if (watching) return
  watching = true
  useTrades.subscribe((state) => {
    for (const [held, texts] of standing) {
      const kept = state.days[held]?.data.dayNotes?.writeUps ?? []
      const gone = texts.filter((text) => !kept.some((writeUp) => writeUp.text === text))
      if (gone.length === 0) continue
      standing.set(held, texts.filter((text) => !gone.includes(text)))
      const draft = draftOf(held)
      keepDraft(held, [...(draft.trim() === '' ? [] : [draft]), ...gone].join('\n\n'))
      for (const tell of returned) tell(held)
    }
  })
}

/** Told when a day's write-up was taken back and its words are in the day's draft again. Returns how to stop listening. */
export function onWordsReturned(listener: (day: DayKey) => void): () => void {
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

/** The run's accounts for a trade made from its words that has none: who took it and how big, no money typed. */
function withRunAccounts(data: EntryData, run: Entry, state: TradesState): EntryData {
  if (data.kind !== 'trade' || data.legs.length > 0) return data
  const legs: Leg[] = run.data.legs
    .filter((leg) => leg.status === 'taken')
    .map((leg) => ({ id: newId(), accountId: leg.accountId, unnamed: leg.unnamed ? { ...leg.unnamed } : null, contracts: leg.contracts, instrument: leg.instrument, status: 'taken', netCents: null, netFrom: null, feesCents: null }))
  return legs.length === 0 ? data : setByHand(data, 'legs', legs, state.config, { newId })
}

/**
 * The run and the batch are two steps of the journal's undo (the batch cannot move an entry to
 * the Trash). They are tied here so that either one taken back takes the other with it: Ctrl+Z,
 * the line's Undo and the Trash's own Undo all leave the day as it was, never with the run and
 * its trades side by side.
 */
function tie(runId: string, step: JournalUndo | undefined, made: readonly string[]): void {
  if (!step) return
  let takenBack = false
  const stop = useTrades.subscribe((state, before) => {
    const stands = state.undo.includes(step)
    const back = runId in state.entries
    if (back) {
      // The run was restored on its own (the Trash's Undo): its trades go.
      stop()
      if (stands) void undoBatchStep(SPLIT_LABEL)
      return
    }
    if (stands) return
    // Gone from the stack: taken back (the stack got shorter), or only pushed off its far end by newer steps.
    if (!takenBack && before.undo.includes(step)) {
      if (state.undo.length >= before.undo.length) return stop()
      takenBack = true
    }
    // Its trades leave one by one: the run returns once the last has gone.
    if (takenBack && made.every((id) => !(id in state.entries))) {
      stop()
      void restoreEntry(runId)
    }
  })
}

export async function splitRun(day: DayKey, runId: string): Promise<SplitResult> {
  const state = getTrades()
  const run = state.entries[runId]
  if (!run || run.data.kind !== 'run' || run.data.rawText.trim() === '') return { kind: 'no-trades' }
  const { plan, made } = await read(day, run.data.rawText, state, run)
  if (plan.already || plan.counts.made + plan.counts.onTrades === 0) return { kind: 'no-trades' }
  // A trade made without its In price would stand in for the run's money with nothing: then it is not split.
  if (made.some((trade) => trade.entry === null)) return { kind: 'no-trades' }
  if (!(await trashEntry(runId))) return { kind: 'failed' }
  const batch = batchOf(plan)
  const result = await applyBatch({ ...batch, create: plan.create.map((data) => withRunAccounts(data, run, state)) }, SPLIT_LABEL)
  if (!result.ok) {
    await undoBatchStep(SPLIT_LABEL)
    await restoreEntry(runId)
    return { kind: 'failed' }
  }
  const undo = getTrades().undo
  tie(runId, undo.findLast((step) => step.kind === 'batch' && step.label === SPLIT_LABEL), result.made)
  return { kind: 'split', counts: plan.counts }
}

/** Take a split back: the trades it made go, the day's record is as it was, the run returns (the tie above brings it back). */
export function undoSplit(): Promise<boolean> {
  return undoBatchStep(SPLIT_LABEL)
}

// ---------------------------------------------------------------- the box's draft

const DRAFT_KEY = 'tn.day.draft.'
const drafts = new Map<DayKey, string>()

/** What he typed in the day's box and has not placed. */
export function draftOf(day: DayKey): string {
  const held = drafts.get(day)
  if (held !== undefined) return held
  try {
    return window.localStorage.getItem(DRAFT_KEY + day) ?? ''
  } catch {
    return ''
  }
}

/** Remember the box's words for the day ('' forgets them). Kept on this computer only. */
export function keepDraft(day: DayKey, text: string): void {
  drafts.set(day, text)
  try {
    if (text === '') window.localStorage.removeItem(DRAFT_KEY + day)
    else window.localStorage.setItem(DRAFT_KEY + day, text)
  } catch {
    // Still kept for as long as the window is open.
  }
}
