/**
 * The same trade kept twice, once in each calendar. Before a trade could stand in both (book.ts), a
 * copier's file dropped with Eval showing and once more with Funded showing left two entries of every
 * trade. The journal keeps them as they are: each calendar has its own, and nothing of his is moved.
 * Whoever counts his decisions over both calendars (Q) reads the two as the one trade they are.
 *
 * They are one when files brought both, one stands in Eval alone and the other in Funded alone, no
 * account is on both, and their fills are one copied trade by the import's own rule (import/copies.ts).
 * The nearest two go together, and each goes with one only: two quick trades taken on both stay two.
 */
import { calendarsOf, legBook, withPartBooks } from './book'
import { alike, COPY_WINDOW_MS, filledOf, nearEnough, type Filled } from './import/copies'
import { platformName } from './import/entry'
import { isCounted } from './query'
import type { Book, Entry, EntryData, EntryRule, Leg } from './types'

interface Side {
  entry: Entry
  filled: Filled
}

/** The entries with every trade kept twice as one, by its entry in `showing` and with the parts, words and tags of both; the very same list when there is none. For reading only: never saved. */
export function joinTwins(entries: readonly Entry[], showing: Book): readonly Entry[] {
  const sides: Record<Book, Side[]> = { eval: [], funded: [] }
  for (const entry of entries) {
    if (entry.data.kind !== 'trade' || !entry.data.imported || !isCounted(entry)) continue
    const calendars = calendarsOf(entry.data)
    const filled = calendars.length === 1 ? filledOf(entry.data) : null
    if (filled) sides[calendars[0]!].push({ entry, filled })
  }
  if (sides.eval.length === 0 || sides.funded.length === 0) return entries

  for (const book of ['eval', 'funded'] as const) sides[book].sort((a, b) => a.filled.tIn - b.filled.tIn)
  const near: Array<{ eval: Entry; funded: Entry; apart: number }> = []
  let from = 0
  for (const one of sides.eval) {
    while (from < sides.funded.length && sides.funded[from]!.filled.tIn < one.filled.tIn - COPY_WINDOW_MS) from++
    for (let at = from; at < sides.funded.length && sides.funded[at]!.filled.tIn <= one.filled.tIn + COPY_WINDOW_MS; at++) {
      const other = sides.funded[at]!
      if (alike(one.filled, other.filled) && nearEnough(one.filled, other.filled) && noAccountOnBoth(one.entry.data, other.entry.data)) near.push({ eval: one.entry, funded: other.entry, apart: Math.abs(one.filled.tIn - other.filled.tIn) })
    }
  }
  const twins = new Map<Entry, Entry>()
  for (const pair of near.sort((a, b) => a.apart - b.apart)) {
    if (!twins.has(pair.eval) && !twins.has(pair.funded)) twins.set(pair.eval, pair.funded).set(pair.funded, pair.eval)
  }
  if (twins.size === 0) return entries
  return entries.flatMap((entry) => {
    const twin = twins.get(entry)
    return !twin ? [entry] : calendarsOf(entry.data)[0] === showing ? [asOne(entry, twin)] : []
  })
}

const accountsOf = (data: EntryData): string[] => [...data.imported!.trades.map((item) => platformName(item.account)), ...data.legs.flatMap((leg) => (leg.accountId === null ? [] : [`id:${leg.accountId}`]))]
function noAccountOnBoth(a: EntryData, b: EntryData): boolean {
  const own = new Set(accountsOf(a))
  return !accountsOf(b).some((account) => own.has(account))
}

const joined = new WeakMap<Entry, { twin: Entry; one: Entry }>()

/** The two as the one trade: `entry`'s times and prices, every account in the calendar it is in, and what he wrote, tagged and answered on either. */
function asOne(entry: Entry, twin: Entry): Entry {
  const held = joined.get(entry)
  if (held?.twin === twin) return held.one
  const a = entry.data
  const b = twin.data
  const books = new Map<Leg, Book>(a.legs.map((leg) => [leg, legBook(leg, a)]))
  const others = b.legs.map((leg): Leg => {
    const instrument = leg.instrument ?? b.instrument
    const part = { ...leg, contracts: leg.contracts ?? b.contracts, instrument: instrument === a.instrument ? null : instrument }
    books.set(part, legBook(leg, b))
    return part
  })
  const setup = a.setup === null && b.setup !== null
  const { setup: _none, ...origins } = a.origins
  const data: EntryData = {
    ...a,
    legs: [...a.legs, ...others],
    rawText: a.rawText.includes(b.rawText.trim()) ? a.rawText : b.rawText.includes(a.rawText.trim()) ? b.rawText : `${a.rawText}\n\n${b.rawText}`,
    ...(setup ? { setup: b.setup, origins: b.origins.setup ? { ...origins, setup: b.origins.setup } : origins } : {}),
    timeframes: both(a.timeframes, b.timeframes, (item) => item.id),
    confluences: both(a.confluences, b.confluences, (item) => `${item.id}|${item.tf ?? ''}`),
    states: both(a.states, b.states, (item) => `${item.id}|${item.phase ?? ''}`),
    mistakes: both(a.mistakes, b.mistakes, (item) => item.id),
    rules: answered(a.rules, b.rules),
    shots: both(a.shots, b.shots, (item) => item.id)
  }
  const one = { ...entry, data: withPartBooks(data, (leg) => books.get(leg)!) }
  joined.set(entry, { twin, one })
  return one
}

function both<T>(a: readonly T[], b: readonly T[], key: (item: T) => string): T[] {
  const have = new Set(a.map(key))
  return [...a, ...b.filter((item) => !have.has(key(item)))]
}
const answered = (a: readonly EntryRule[], b: readonly EntryRule[]): EntryRule[] =>
  both(a.map((rule) => (rule.answer === null ? b.find((other) => other.ruleId === rule.ruleId && other.answer !== null) ?? rule : rule)), b, (rule) => rule.ruleId)
