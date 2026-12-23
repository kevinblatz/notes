/**
 * A trade, a missed setup or a day's page changed on both computers: field by field, its accounts,
 * pictures and lists by their own names. What he wrote on both is all there: his paragraph and his
 * lesson have the writing of both. Where both changed a field that holds one thing the later one
 * stands, and the older version as it was is the `spare`, which goes to Trash.
 *
 * Nothing worked out is written here: a field goes with where it came from, the tidied paragraph and
 * the reader's marks go with the paragraph they were made of, and money and R are worked out when
 * the entry is read, as always.
 */
import { MAX_CAPTION, MAX_SHOTS, tooLong } from '../trades/sanitize'
import type { DayNotes, EntryData, ImportMark, Leg, Origin, ReaderRecord, ScalarField, Shot } from '../trades/types'
import { mergeText } from './blocks'
import { canon } from './canon'
import { holds } from './holds'
import { picturesFor, trashed } from './mergeNote'
import { inOrder, mergeKeyed, mergeSet, pick, pickEach, same } from './three'
import type { Merged, Sides } from './types'
import type { EntryValue } from './values'

/** The fields that make one value together, under the name their origin has. */
const FIELDS: Record<ScalarField, ReadonlyArray<keyof EntryData>> = {
  kind: ['kind'],
  missed: ['missed'],
  day: ['day'],
  entryMin: ['entryMin'],
  exitMin: ['exitMin'],
  window: ['windowStartMin', 'windowEndMin'],
  instrument: ['instrument'],
  direction: ['direction'],
  bias: ['bias'],
  session: ['session'],
  setup: ['setup'],
  entryPrice: ['entryPrice'],
  stopPrice: ['stopPrice'],
  targetPrice: ['targetPrice'],
  exitPrice: ['exitPrice'],
  stopDistance: ['stopDistance'],
  resultPoints: ['resultPoints'],
  outcome: ['outcome'],
  r: ['r'],
  risk: ['riskCents'],
  contracts: ['contracts'],
  tradeCount: ['tradeCountMin', 'tradeCountMax'],
  winners: ['winners'],
  losers: ['losers'],
  breakevens: ['breakevens']
}

/** Of what both say, less was lost than there is to see in Trash: when it was looked at, a star, which calendar it is in. */
const QUIET = new Set(['loggedAt', 'starredAt', 'said', 'book', 'draft', 'lookedAt', 'model', 'origin'])

type Bag = Record<string, unknown>
type Lost = (field: string) => void

const empty = (value: unknown): boolean => value === null || value === undefined || value === ''

/** One value of the entry, with where it came from: what he set himself stands before what the app put there. */
function field(name: ScalarField, base: EntryData | null, a: EntryData, b: EntryData, lost: Lost): { data: EntryData; origin: Origin | undefined } {
  const says = (data: EntryData): unknown => FIELDS[name].map((key) => data[key] ?? null)
  const nothing = (data: EntryData): boolean => FIELDS[name].every((key) => empty(data[key]))
  const from = (data: EntryData): { data: EntryData; origin: Origin | undefined } => ({ data, origin: data.origins[name] })
  const [one, two] = [says(a), says(b)]
  if (same(one, two)) {
    // The same value: set by hand on either side, it is his.
    const origin = pick(base ? (base.origins[name] ?? null) : undefined, a.origins[name] ?? null, b.origins[name] ?? null).value
    return { data: b, origin: !base && (!a.origins[name] || !b.origins[name]) ? undefined : (origin ?? undefined) }
  }
  if (base && same(says(base), one)) return from(b)
  if (base && same(says(base), two)) return from(a)
  if (nothing(b)) return from(a)
  if (nothing(a)) return from(b)
  const [mine, theirs] = [a.origins[name]?.from === 'default', b.origins[name]?.from === 'default']
  if (mine !== theirs) return from(mine ? b : a)
  if (!mine) lost(name)
  return from(b)
}

/** Words changed on both. One that says all the other does is enough; else both stand, line by line (`join`: a field of one line). */
function bothWords(base: string | null, a: string, b: string, join: (a: string, b: string) => string = (one, two) => mergeText(base, one, two)): string {
  if (a === b || a === base) return b
  if (b === base) return a
  return holds(b, a) && b.trim() !== '' ? b : holds(a, b) ? a : join(a, b)
}

/** His paragraph. The tidied one is of the paragraph it was made of. */
function paragraph(base: EntryData | null, a: EntryData, b: EntryData): Pick<EntryData, 'rawText' | 'writeUp'> {
  const from = ({ rawText, writeUp }: EntryData): Pick<EntryData, 'rawText' | 'writeUp'> => ({ rawText, writeUp })
  if (a.rawText === b.rawText) return { rawText: b.rawText, writeUp: pick(base && base.rawText === b.rawText ? base.writeUp : undefined, a.writeUp, b.writeUp).value }
  const rawText = bothWords(base?.rawText ?? null, a.rawText, b.rawText)
  return rawText === b.rawText ? from(b) : rawText === a.rawText ? from(a) : { rawText, writeUp: null }
}

/** What the reader did: its marks lie in the paragraph as it was typed, so they are of the side whose paragraph stands. */
function reader(base: ReaderRecord | undefined, a: EntryData, b: EntryData, rawText: string): ReaderRecord {
  const applied = mergeSet(base?.applied, a.reader.applied, b.reader.applied)
  const spans: ReaderRecord['spans'] = {}
  for (const side of [a, b]) if (side.rawText === rawText) for (const key of applied) if (side.reader.spans[key]) spans[key] = side.reader.spans[key]
  return { ...pickEach(base, a.reader, b.reader), applied, dismissed: mergeSet(base?.dismissed, a.reader.dismissed, b.reader.dismissed), spans }
}

/** An object's fields; `pairs`: the ones that make one value together. */
function each<T extends object>(base: T | undefined, a: T, b: T, pairs: string[][], lost: Lost): T {
  const quiet = (name: string): void => (QUIET.has(name) ? undefined : lost(name))
  const single = pickEach(base, a, b, (name) => (pairs.some((pair) => pair.includes(name)) ? undefined : quiet(name))) as Bag
  for (const pair of pairs) {
    const says = (from: T): Bag => Object.fromEntries(pair.filter((key) => (from as Bag)[key] !== undefined).map((key) => [key, (from as Bag)[key]]))
    const main = pair[0]!
    let from = pick(base ? says(base) : undefined, says(a), says(b)).value
    const changedBoth = !same(says(a), says(b)) && (!base || (!same(says(base), says(a)) && !same(says(base), says(b))))
    if (changedBoth && !empty(says(a)[main])) {
      if (empty(says(b)[main])) from = says(a)
      else if (!same(says(a)[main], says(b)[main])) quiet(main)
    }
    for (const key of pair) delete single[key]
    Object.assign(single, from)
  }
  return single as T
}

/** By id; what one computer put there by itself has another id on the other and is known by `alike`, when that is one thing on each side. */
function named<T extends { id: string }>(base: readonly T[] | undefined, a: readonly T[], b: readonly T[], alike: (item: T) => string | null, merge: (base: T | undefined, a: T, b: T) => T): T[] {
  const name = new Map<string, string>()
  const ids = (list: readonly T[]): Set<string> => new Set(list.map((item) => item.id))
  const [inA, inB, was] = [ids(a), ids(b), ids(base ?? [])]
  const once = (list: readonly T[], key: string): T | null => {
    const found = list.filter((item) => alike(item) === key)
    return found.length === 1 ? found[0]! : null
  }
  for (const item of a) {
    const key = alike(item)
    const other = key === null || inB.has(item.id) || was.has(item.id) ? null : once(b, key)
    if (!other || !once(a, key!) || inA.has(other.id) || was.has(other.id)) continue
    const [first, second] = [item.id, other.id].sort()
    name.set(second!, first!)
  }
  const known = (list: readonly T[]): T[] => list.map((item) => (name.has(item.id) ? { ...item, id: name.get(item.id)! } : item))
  return mergeKeyed(base, known(a), known(b), (item) => item.id, merge)
}

function dayNotes(base: DayNotes | null | undefined, a: DayNotes | null | undefined, b: DayNotes | null | undefined, lost: Lost): DayNotes | null | undefined {
  if (!a || !b) return a ?? b
  const said = new Set<string>()
  const writeUps = mergeKeyed(base?.writeUps, a.writeUps, b.writeUps, (item) => item.id, (was, one, two) => each(was, one, two, [], lost))
    .sort((one, two) => one.at - two.at || (one.id < two.id ? -1 : 1))
    .filter(({ text }) => !said.has(text) && said.add(text))
  return { ...pickEach(base, a, b), morning: mergeText(base ? base.morning : null, a.morning, b.morning), writeUps }
}

/** The file that told its numbers last, with every account a file told of. */
function importMark(base: ImportMark | null | undefined, a: ImportMark | null | undefined, b: ImportMark | null | undefined, live: boolean): ImportMark | null | undefined {
  if (!a || !b) {
    const [mark, wasThere] = [a ?? b, base ?? null]
    // Taken away on one side, and the other left it as it was.
    return mark && wasThere && same(mark, wasThere) ? null : mark
  }
  const [first, last] = a.at > b.at ? [b, a] : [a, b]
  const mark: ImportMark = { ...pickEach(base, first, last), at: last.at, trades: mergeKeyed(base?.trades, first.trades, last.trades, canon, (_was, _one, two) => two) }
  if (live) delete mark.undone
  return mark
}

export function mergeEntry(sides: Sides<EntryValue>): Merged<EntryValue> {
  const { base, a, b } = inOrder(sides)
  if (same(a, b)) return { value: b }
  const [was, one, two] = [base?.data ?? null, a.data, b.data]
  let spare = false
  const lost: Lost = () => (spare = true)
  // As for a note: thrown away since on one, and the other says what it said then.
  const thrownAway = base === null && a.deletedAt === null && b.deletedAt !== null && same({ ...one, loggedAt: 0 }, { ...two, loggedAt: 0 })
  const deletedAt = thrownAway ? b.deletedAt : trashed(a.deletedAt, b.deletedAt)

  /** The fields a newer version of the app put there, and the few with nothing of their own to know. */
  const own = new Set<string>([...Object.values(FIELDS).flat(), 'origins', 'rawText', 'writeUp', 'reader', 'legs', 'shots', 'timeframes', 'confluences', 'states', 'mistakes', 'rules', 'noteIds', 'review', 'imported', 'dayNotes'])
  const data = pickEach(was, one, two, (name) => (own.has(name) || QUIET.has(name) ? undefined : lost(name)))
  // Sent on one computer is sent.
  data.draft = one.draft && two.draft

  data.origins = {}
  for (const name of Object.keys(FIELDS) as ScalarField[]) {
    const found = field(name, was, one, two, lost)
    for (const key of FIELDS[name]) (data as unknown as Bag)[key] = found.data[key]
    if (found.origin) data.origins[name] = found.origin
  }

  Object.assign(data, paragraph(was, one, two))
  data.reader = reader(was?.reader, one, two, data.rawText)

  // A thing of a list is the same thing with another origin: what he set himself stands.
  const listed = <T extends { origin?: Origin }>(base: readonly T[] | undefined, mine: readonly T[], theirs: readonly T[], keyOf: (item: T) => string): T[] =>
    mergeKeyed(base, mine, theirs, keyOf, (before, x, y) => {
      if (before) return each(before, x, y, [], () => undefined)
      const { origin: _origin, ...plain } = y
      return x.origin && y.origin ? y : (plain as T)
    })
  data.timeframes = listed(was?.timeframes, one.timeframes, two.timeframes, (item) => item.id)
  data.confluences = listed(was?.confluences, one.confluences, two.confluences, (item) => `${item.id} ${item.tf ?? ''}`)
  data.states = listed(was?.states, one.states, two.states, (item) => `${item.id} ${item.phase ?? ''}`)
  data.mistakes = listed(was?.mistakes, one.mistakes, two.mistakes, (item) => item.id)
  data.rules = mergeKeyed(was?.rules, one.rules, two.rules, (item) => item.ruleId, (before, x, y) => each(before, x, y, [['answer', 'origin']], lost))
  data.noteIds = mergeSet(was?.noteIds, one.noteIds, two.noteIds)

  const account = (leg: Leg): string | null => leg.accountId
  data.legs = named(was?.legs, one.legs, two.legs, account, (before, x, y) => each(before, x, y, [['accountId', 'unnamed'], ['netCents', 'netFrom'], ['feesCents', 'feesFrom']], lost))
  data.shots = named(was?.shots, one.shots, two.shots, (shot: Shot) => `${shot.attachmentId} ${shot.role}`, (before, x, y) => each(before, x, y, [], lost))

  data.review = each(was?.review, one.review, two.review, [], (name) => (name === 'lesson' ? undefined : lost(name)))
  data.review.lesson = bothWords(was?.review.lesson ?? null, one.review.lesson, two.review.lesson, (a, b) => `${a} · ${b}`)
  if (data.review.lesson.length > MAX_CAPTION) {
    lost('lesson')
    data.review.lesson = two.review.lesson
  }
  data.review.lookedAt = Math.max(one.review.lookedAt ?? 0, two.review.lookedAt ?? 0) || null
  const imported = importMark(was?.imported, one.imported, two.imported, deletedAt === null)
  // Not there at all when it says nothing, as the app stores it.
  if (imported) data.imported = imported
  else delete data.imported
  const notes = dayNotes(was?.dayNotes, one.dayNotes, two.dayNotes, lost)
  if (notes) data.dayNotes = notes
  else delete data.dayNotes

  const value: EntryValue = { ...pickEach(base, a, b), data, createdAt: Math.min(a.createdAt, b.createdAt), deletedAt, pictures: picturesFor(data.shots.map((shot) => shot.attachmentId), base?.pictures, a.pictures, b.pictures) }
  // More than an entry can hold: nothing is cut, the later one stands and the older one is kept whole.
  if (!tooLong(one) && !tooLong(two) && (tooLong(data) || data.shots.length > MAX_SHOTS)) return { value: { ...b, deletedAt }, spare: a }
  return spare ? { value, spare: a } : { value }
}
