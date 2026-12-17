/**
 * What a reading asks of the journal (DAY.md 4.2, last rule): his words onto the day's trades,
 * the trades the journal does not have made from his words, and the day's own words and the
 * whole write-up onto the day record. Pure: the window hands the result to one batch (one Undo).
 */
import { newEntryData, readInto, setByHand, takeBack } from '../reader/apply'
import { readerContext } from '../reader/context'
import type { Entry, EntryData, JournalConfig, Leg } from '../types'
import type { DayPiece, DayPlan, DayPlanInput, DayPlanOptions, DayReading, WordTrade } from './types'

/** His words added to what is there, as a new paragraph. */
const appended = (before: string, words: string): string => (before.trim() === '' ? words : `${before.replace(/\s+$/, '')}\n\n${words}`)

export function planDay(reading: DayReading, text: string, input: DayPlanInput, options: DayPlanOptions): DayPlan {
  const { config, context } = input
  const apply = { newId: options.newId }
  const live = (entry: Entry): boolean => entry.deletedAt === null && !entry.data.draft && entry.data.kind !== 'day'
  const blankDay = (): EntryData => {
    const data = newEntryData(options.now, config, null, apply)
    return { ...data, draft: false, kind: 'day', day: context.day, legs: [], contracts: null, rules: [], origins: {}, dayNotes: { morning: '', writeUps: [] } }
  }
  const record = input.dayRecord
  const existing = record ? record.data : blankDay()
  const counts = { onTrades: 0, made: 0, toDay: false, silent: reading.silent.length }
  // Never the same words twice: a write-up already on the day changes nothing.
  if (text.trim() === '' || (existing.dayNotes?.writeUps ?? []).some((writeUp) => writeUp.text === text)) {
    return { already: text.trim() !== '', create: [], update: [], dayRecord: { id: record?.id ?? null, data: existing }, counts }
  }
  const reader = readerContext(config, input.entries.filter(live), options.now, options.speller ?? null)
  const read = (data: EntryData): EntryData => readInto(data, reader, config, apply).data
  const plan: DayPlan = { already: false, create: [], update: [], dayRecord: { id: record?.id ?? null, data: existing }, counts }
  const forDay: string[] = []

  for (const piece of reading.pieces) {
    if (piece.to.type === 'day') forDay.push(piece.text)
    else if (piece.to.type === 'trade') {
      const id = piece.to.id
      const entry = input.entries.find((item) => item.id === id && live(item))
      // A trade that is gone since the reading: his words are kept on the day.
      if (!entry) {
        forDay.push(piece.text)
        continue
      }
      const recipe = (current: EntryData): EntryData => read({ ...structuredClone(current), rawText: appended(current.rawText, piece.text) })
      plan.update.push({ id, data: recipe(entry.data), recipe })
      counts.onTrades++
    } else {
      const made = reading.made[piece.to.index]
      if (!made) {
        forDay.push(piece.text)
        continue
      }
      plan.create.push(withDayAccounts(numbersTell(oneTrade(read(entryFromWords(made, piece, input, options)), config, apply), config, apply), input, options))
      counts.made++
    }
  }

  const writeUpId = options.newId()
  const withDay = (current: EntryData): EntryData => {
    const next = structuredClone(current)
    const notes = next.dayNotes ?? { morning: '', writeUps: [] }
    if (notes.writeUps.some((writeUp) => writeUp.text === text)) return next
    next.dayNotes = { morning: notes.morning, writeUps: [...notes.writeUps, { id: writeUpId, at: options.now, text }] }
    for (const words of forDay) next.rawText = appended(next.rawText, words)
    return next
  }
  const dayData = withDay(existing)
  counts.toDay = forDay.length > 0
  plan.dayRecord = { id: record?.id ?? null, data: dayData }
  if (record) plan.update.push({ id: record.id, data: dayData, recipe: withDay })
  else plan.create.push(dayData)
  return plan
}

/**
 * On a trade made from words the numbers tell how it went: a result the one-trade reader took
 * from a turn of phrase ("stopped myself out", at his own entry) is taken back when the In, the
 * Out and the direction say otherwise. "Breakeven" for a tick or two either way is his to say.
 */
function numbersTell(data: EntryData, config: JournalConfig, apply: { newId: () => string }): EntryData {
  if (data.outcome === null || data.outcome === 'breakeven' || data.origins.outcome?.from !== 'words') return data
  if (data.direction === null || data.entryPrice === null || data.exitPrice === null) return data
  const points = (data.exitPrice - data.entryPrice) * (data.direction === 'long' ? 1 : -1)
  const told = points > 0 ? 'win' : points < 0 ? 'loss' : 'breakeven'
  return told === data.outcome ? data : setByHand(data, 'outcome', null, config, apply)
}

/**
 * A trade the day reader made is one trade: its piece has one In and one Out, whatever words such
 * as "some scalps" make the one-trade reader take it for (a run of trades). That reading is taken
 * back, the run's counts with it.
 */
function oneTrade(data: EntryData, config: JournalConfig, apply: { newId: () => string }): EntryData {
  if (data.kind === 'trade') return data
  const keys = new Set<string>()
  for (const field of ['kind', 'tradeCount', 'winners', 'losers', 'breakevens'] as const) {
    const origin = data.origins[field]
    if (origin?.from === 'words') keys.add(origin.key)
  }
  let next = data
  for (const key of keys) next = takeBack(next, key, config, apply)
  return next.kind === 'trade' ? next : setByHand(next, 'kind', 'trade', config, apply)
}

/**
 * The accounts of the day's other trades (else of the run these words are split from) on a trade
 * made from words that names none of its own: who took it, by default, no money typed and no
 * size. The trade's own size decides each leg's; with no size said, no money is worked out rather
 * than money at a size nobody said. By default, not his: a file that holds the trade puts its own
 * accounts in their place, and one that brings the day's accounts gives them to it (import/plan.ts).
 */
function withDayAccounts(data: EntryData, input: DayPlanInput, options: DayPlanOptions): EntryData {
  const { config, context } = input
  if (data.legs.some((leg) => leg.origin?.from !== 'default')) return data
  const source = input.entries
    .filter((entry) => entry.deletedAt === null && !entry.data.draft && entry.data.kind === 'trade' && !entry.data.missed && entry.data.day === context.day && entry.data.legs.some((leg) => leg.status === 'taken'))
    .sort((a, b) => (a.data.entryMin ?? 1440) - (b.data.entryMin ?? 1440) || a.createdAt - b.createdAt)[0] ?? input.accountsFrom ?? null
  const legs: Leg[] = []
  for (const leg of source?.data.legs ?? []) {
    if (leg.status !== 'taken') continue
    if (leg.accountId !== null && !config.accounts.some((account) => account.id === leg.accountId && !account.archived)) continue
    if (leg.accountId === null && (!leg.unnamed || leg.unnamed.count < 1)) continue
    legs.push({ id: options.newId(), accountId: leg.accountId, unnamed: leg.unnamed ? { ...leg.unnamed } : null, contracts: null, instrument: leg.instrument, status: 'taken', netCents: null, netFrom: null, feesCents: null, origin: { from: 'default' } })
  }
  return legs.length === 0 ? data : { ...data, legs }
}

/** A trade the journal does not have, from his words: the numbers are his own (no origin), nothing is carried over. */
function entryFromWords(made: WordTrade, piece: DayPiece, input: DayPlanInput, options: DayPlanOptions): EntryData {
  const { config, context } = input
  const apply = { newId: options.newId }
  let data = newEntryData(options.now, config, null, apply)
  data = { ...data, draft: false, kind: 'trade', day: context.day, legs: [], contracts: null, origins: {}, rawText: piece.text }
  if (context.instrument !== null) data = setByHand(data, 'instrument', context.instrument, config, apply)
  if (made.direction !== null) data = setByHand(data, 'direction', made.direction, config, apply)
  if (made.contracts !== null) data = setByHand(data, 'contracts', made.contracts, config, apply)
  if (made.entry !== null) data = setByHand(data, 'entryPrice', made.entry, config, apply)
  if (made.exit !== null) data = setByHand(data, 'exitPrice', made.exit, config, apply)
  if (made.entryMin !== null) data = setByHand(data, 'entryMin', made.entryMin, config, apply)
  if (made.exitMin !== null) data = setByHand(data, 'exitMin', made.exitMin, config, apply)
  // A result said in words ("for a loss") is read, not set by hand: the trade's own numbers, or
  // the file's when it fills this trade later, tell the result over it (math.ts outcomeOf).
  if (made.outcome !== null) {
    data = setByHand(data, 'outcome', made.outcome, config, apply)
    data = { ...data, origins: { ...data.origins, outcome: { from: 'words', key: `outcome:${made.outcome}` } } }
  }
  return data
}
