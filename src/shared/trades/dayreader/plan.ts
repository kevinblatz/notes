/**
 * What a reading asks of the journal (DAY.md 4.2, last rule): his words onto the day's trades,
 * the trades the journal does not have made from his words, the setups he let go kept as such, and
 * the day's own words and the whole write-up onto the day record. Pure: the window hands the result to one batch (one Undo).
 */
import type { Correction } from '../../reading/correction'
import { everydayEnd } from '../../reading/everydayEnd'
import { defaultMarker, newEntryData, readInto, readPassInto, setByHand, takeBack, toldKey } from '../reader/apply'
import { readerContext } from '../reader/context'
import { toldOneByOne, wordsKept } from '../tally'
import type { Entry, EntryData, JournalConfig, Leg } from '../types'
import type { DayPiece, DayPlan, DayPlanInput, DayPlanOptions, DayReading, WordPass, WordTrade } from './types'

/** His words added to what is there, as a new paragraph. */
const appended = (before: string, words: string): string => (before.trim() === '' ? words : `${before.replace(/\s+$/, '')}\n\n${words}`)
/** The same, but not a line it has already. */
const addedTo = (before: string, words: string): string => (`\n${before.trim()}\n`.includes(`\n${words.trim()}\n`) ? before : appended(before, words))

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
  const counts = { onTrades: 0, made: 0, passed: 0, toDay: false, silent: reading.silent.length }
  // Never the same words twice: a write-up already on the day changes nothing.
  if (text.trim() === '' || (existing.dayNotes?.writeUps ?? []).some((writeUp) => writeUp.text === text)) {
    return { already: text.trim() !== '', create: [], update: [], dayRecord: { id: record?.id ?? null, data: existing }, counts }
  }
  // Every entry these words go to is a trade already: a size or a stop in them is that one's.
  const reader = { ...readerContext(config, input.entries.filter(live), options.now, options.speller ?? null), trade: true }
  const read = (data: EntryData): EntryData => readInto(data, reader, config, apply).data
  const gone: string[] = []
  const plan: DayPlan = { already: false, create: [], update: [], lift: gone, dayRecord: { id: record?.id ?? null, data: existing }, counts }
  const forDay: string[] = []
  const lifted: string[] = []
  const lift = (entry: Entry): void => {
    if (entry.data.imported || gone.includes(entry.id)) return
    gone.push(entry.id)
    lifted.push(entry.data.rawText)
  }

  for (const id of reading.lift ?? []) {
    const entry = input.entries.find((item) => item.id === id && live(item))
    if (entry) lift(entry)
  }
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
      const recipe = (current: EntryData): EntryData => {
        const next = { ...structuredClone(current), rawText: addedTo(current.rawText, piece.text) }
        if (next.missed) return readPassInto(next, reader, config, apply)
        if (piece.letGo && !next.imported) return readPassInto(neverTaken(next), reader, config, apply)
        return (piece.fixes ?? []).reduce((data, fix) => putRight(data, fix, config, apply), read(next))
      }
      plan.update.push({ id, data: recipe(entry.data), recipe })
      if (entry.data.missed || piece.letGo) counts.passed++
      else counts.onTrades++
    } else if (piece.to.type === 'passed') {
      const pass = reading.passed[piece.to.index]
      if (!pass) {
        forDay.push(piece.text)
        continue
      }
      plan.create.push(readPassInto(passFromWords(pass, piece, input, options), reader, config, apply))
      counts.passed++
    } else {
      const made = reading.made[piece.to.index]
      if (!made) {
        forDay.push(piece.text)
        continue
      }
      const told = made.toldApart ? wentSo(read(entryFromWords(made, piece, input, options)), made.outcome, config, apply) : read(entryFromWords(made, piece, input, options))
      // Several told as one stay that; every other is one trade, whatever its words make the one-trade reader take it for.
      plan.create.push(withDayAccounts(made.group ? told : numbersTell(oneTrade(told, config, apply), config, apply), input, options))
      // Seven told as one entry are seven trades of his.
      counts.made += made.group?.count ?? 1
    }
  }

  // "3 trades so far", and now each of them told: the count goes, its words stay on the day.
  const single = (data: EntryData): boolean => data.kind === 'trade' && !data.missed && data.day === context.day
  const ofDay = input.entries.filter((entry) => live(entry) && entry.data.day === context.day)
  const singles = ofDay.filter((entry) => single(entry.data)).length + plan.create.filter(single).length
  if (plan.create.some(single)) for (const entry of toldOneByOne(ofDay, record?.data ?? null, singles)) lift(entry)

  const writeUpId = options.newId()
  const withDay = (current: EntryData): EntryData => {
    const next = structuredClone(current)
    const notes = next.dayNotes ?? { morning: '', writeUps: [] }
    if (notes.writeUps.some((writeUp) => writeUp.text === text)) return next
    next.dayNotes = { morning: notes.morning, writeUps: [...notes.writeUps, { id: writeUpId, at: options.now, text }] }
    for (const words of lifted) next.rawText = wordsKept(next.rawText, words)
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
 * A new value ("7299 not 7298") where the old one stands: the field that still does (typed by hand, or made from an
 * earlier write-up) reads 7299. Read from his words it already does (reader/read.ts). What the file brought is never moved: his
 * words stay beside its number.
 */
function putRight(data: EntryData, fix: Correction, config: JournalConfig, apply: { newId: () => string }): EntryData {
  const FILE = ['entryPrice', 'exitPrice', 'direction', 'contracts', 'instrument'] as const
  const put = <K extends 'entryPrice' | 'exitPrice' | 'stopPrice' | 'targetPrice' | 'direction' | 'contracts' | 'instrument'>(field: K): EntryData | null =>
    data[field] === fix.was && !(data.imported && (FILE as readonly string[]).includes(field)) ? setByHand(data, field, fix.now as never, config, apply) : null
  if (fix.kind === 'side') return put('direction') ?? data
  if (fix.kind === 'size') return put('contracts') ?? data
  if (fix.kind === 'market') return put('instrument') ?? data
  if (fix.kind !== 'price') return data
  const fields = { entry: 'entryPrice', exit: 'exitPrice', stop: 'stopPrice', target: 'targetPrice' } as const
  for (const role of fix.role === null ? (['entry', 'exit', 'stop', 'target'] as const) : [fix.role]) {
    const next = put(fields[role])
    if (next) return next
  }
  return data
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

/** How it went, as his words say it. */
function wentSo(data: EntryData, outcome: EntryData['outcome'], config: JournalConfig, apply: { newId: () => string }): EntryData {
  // (Read so out of its own words, it stays a reading of them: with "-6" put in the place of "hit tp" it is no win any more.)
  if (outcome === data.outcome && (outcome === null || data.origins.outcome?.from === 'words')) return data
  const next = setByHand(data, 'outcome', outcome, config, apply)
  if (outcome === null) return next
  // (Its own words can sound otherwise, "stopped on the first, tp on the second": then they are no correction of it when they are read again.)
  const says = everydayEnd(data.rawText)
  const key = says === null || says === 'unclear' || says === outcome ? toldKey(outcome) : `${toldKey(outcome)}:apart`
  return { ...next, origins: { ...next.origins, outcome: { from: 'words', key } } }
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

/**
 * A setup he let go, from his words: the side, the level, the time and the market he said, and nothing of a
 * trade. No Out, no result, no size and no account, and no rule of his to answer: he took none of it.
 */
function passFromWords(pass: WordPass, piece: DayPiece, input: DayPlanInput, options: DayPlanOptions): EntryData {
  const { config, context } = input
  const apply = { newId: options.newId }
  let data = newEntryData(options.now, config, null, apply)
  data = { ...data, draft: false, kind: 'trade', missed: true, day: context.day, legs: [], contracts: null, rules: [], origins: {}, rawText: piece.text }
  if (pass.market !== null) data = setByHand(data, 'instrument', pass.market, config, apply)
  // The day's market when he names none: a stand-in, not his word.
  else if (context.instrument !== null) data = { ...data, instrument: context.instrument, origins: { ...data.origins, instrument: { from: 'default' } } }
  if (pass.side !== null) data = setByHand(data, 'direction', pass.side, config, apply)
  if (pass.price !== null) data = setByHand(data, 'entryPrice', pass.price, config, apply)
  if (pass.minute !== null) data = setByHand(data, 'entryMin', pass.minute, config, apply)
  // One of as many as he says: why may stand in other words of the day ("sat out, nervous all morning. 2 of my 3 ideas worked").
  const felt = pass.counted ? (pass.why === 'fear' ? 'fearful' : pass.why === 'froze' ? 'hesitant' : null) : null
  if (felt && config.states.some(({ id }) => id === felt)) data = { ...data, states: [{ id: felt, phase: null }] }
  return data
}

/** A trade told by his words that he never took: its side, its level, its time and its market stay as he gave them, and nothing else of a trade. */
function neverTaken(data: EntryData): EntryData {
  const origins = { ...data.origins }
  for (const field of ['direction', 'entryPrice', 'entryMin', 'exitPrice', 'exitMin', 'outcome', 'r', 'resultPoints', 'contracts'] as const) delete origins[field]
  return { ...data, missed: true, legs: [], contracts: null, rules: [], exitPrice: null, exitMin: null, outcome: null, r: null, resultPoints: null, origins }
}

/**
 * A trade the journal does not have, from his words: the numbers are his own (no origin), nothing is carried over. Its market is
 * read from his words or its price, or only stands in; the one-trade reader, which reads the trade's own words next, puts
 * another in its place when they name one.
 */
function entryFromWords(made: WordTrade, piece: DayPiece, input: DayPlanInput, options: DayPlanOptions): EntryData {
  const { config, context } = input
  const apply = { newId: options.newId }
  let data = newEntryData(options.now, config, null, apply)
  data = { ...data, draft: false, kind: 'trade', day: context.day, legs: [], contracts: null, origins: {}, rawText: piece.text }
  if (made.market !== null) {
    const origin = made.market.from === 'words' ? ({ from: 'words', key: `instrument:${made.market.key}` } as const) : ({ from: 'default' } as const)
    data = { ...data, instrument: made.market.key, origins: { ...data.origins, instrument: origin } }
  }
  // A price of none of his markets, or another market named: no other stands in for it.
  else if (context.instrument !== null) data = { ...data, reader: { ...data.reader, dismissed: [...data.reader.dismissed, defaultMarker('instrument')] } }
  if (made.group) {
    const { count, winners, losers, from, to } = made.group
    data = setByHand(data, 'kind', 'run', config, apply)
    data = setByHand(data, 'tradeCount', { min: count, max: count }, config, apply)
    if (winners !== null) data = setByHand(data, 'winners', winners, config, apply)
    if (losers !== null) data = setByHand(data, 'losers', losers, config, apply)
    if (from !== null && to !== null) data = setByHand(data, 'window', { startMin: from, endMin: to }, config, apply)
  }
  if (made.direction !== null) data = setByHand(data, 'direction', made.direction, config, apply)
  if (made.contracts !== null) data = setByHand(data, 'contracts', made.contracts, config, apply)
  if (made.entry !== null) data = setByHand(data, 'entryPrice', made.entry, config, apply)
  if (made.exit !== null) data = setByHand(data, 'exitPrice', made.exit, config, apply)
  if (made.entryMin !== null) data = setByHand(data, 'entryMin', made.entryMin, config, apply)
  if (made.exitMin !== null) data = setByHand(data, 'exitMin', made.exitMin, config, apply)
  // A result said in words ("for a loss") is read, not set by hand: the trade's own numbers, or
  // the file's when it fills this trade later, tell the result over it (math.ts outcomeOf).
  if (made.outcome !== null) data = wentSo(data, made.outcome, config, apply)
  if (made.r !== null) data = { ...data, r: made.r, origins: { ...data.origins, r: { from: 'words', key: `r:${made.r}` } } }
  return data
}
