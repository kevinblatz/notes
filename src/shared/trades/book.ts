/**
 * Eval | Funded: the journal's two calendars (DAY.md 5.12).
 *
 * How it is stored. A Funded entry carries `book: 'funded'`; nothing else carries the key, so
 * everything from before the calendars is Eval exactly as stored. A trade from a file is ONE trade
 * with a part (a leg) for each account, and each part is in the calendar its account was in when it
 * came in. With parts in both, the entry carries no key and its Funded parts carry it themselves
 * (`Leg.book`); a part without it is where the entry's own key says, as always.
 *
 * How it is read. The trade stands in every calendar one of its parts is in, and each calendar
 * counts its own parts only. `seenIn` is the trade as one calendar sees it: the same words, tags,
 * pictures, times and prices, with that calendar's accounts alone. Every list, figure and page
 * starts from it (select.ts), so nothing after it (math.ts, query.ts, stats.ts, csv.ts) has to know
 * that there are two. `changedIn` puts what was changed on that view back on the whole trade, so no
 * change made in one calendar can touch, or lose, an account of the other.
 *
 * Day pages sit in the window's store under a slot: an Eval page under its bare day (as always), a
 * Funded page under 'funded|<day>', so the two pages of one date are never taken for duplicates.
 *
 * In the code the concept is a book; on screen it is always the calendar ("Eval", "Funded",
 * "your Funded calendar").
 */
import { isSaidOnly } from './math'
import { isCounted } from './query'
import type { AccountKind, Book, DayKey, Entry, EntryData, Leg } from './types'

export const BOOKS: readonly Book[] = ['eval', 'funded']
export const BOOK_NAME: Readonly<Record<Book, string>> = { eval: 'Eval', funded: 'Funded' }

/** Anything but 'funded' (missing, junk) is Eval. Works on EntryData and on JournalUi. The entry's own key: where a trade stands is `calendarsOf`. */
export const bookOf = (data: { book?: unknown }): Book => (data.book === 'funded' ? 'funded' : 'eval')
export const otherBook = (book: Book): Book => (book === 'funded' ? 'eval' : 'funded')

/** The same thing in `book`: the key added for Funded, taken away for Eval; the very same object when nothing changes. */
export function withBook<T extends { book?: 'funded' }>(data: T, book: Book): T {
  if (book === 'funded') return data.book === 'funded' ? data : { ...data, book: 'funded' }
  if (!('book' in data)) return data
  const { book: _gone, ...rest } = data
  return rest as T
}

// ---------------------------------------------------------------- the parts of a trade

type Parts = Pick<EntryData, 'legs' | 'book'>

/**
 * The calendar an account's trades come into: an evaluation's Eval, a funded one's Funded. His own
 * money, sim, and an account with no name yet say neither (null): there it is `otherwise`, the
 * calendar showing.
 */
export const kindBook = (kind: AccountKind | undefined): Book | null => (kind === 'evaluation' ? 'eval' : kind === 'funded' ? 'funded' : null)
export const bookOfKind = (kind: AccountKind | undefined, otherwise: Book): Book => kindBook(kind) ?? otherwise

/** The calendar an account's part of a trade is in: Funded when it says so itself, else its trade's own. */
export const legBook = (leg: Pick<Leg, 'book'>, data: { book?: unknown }): Book => (leg.book === 'funded' ? 'funded' : bookOf(data))

/** Some part says its calendar itself: only then can the trade stand anywhere but where its own key says. */
const marked = (data: Parts): boolean => data.legs.some((leg) => leg.book === 'funded')

const IN: Readonly<Record<Book, readonly Book[]>> = { eval: ['eval'], funded: ['funded'] }

/**
 * The calendars a trade stands in, Eval first: those of the accounts that took it. One nobody took
 * (every part skipped, or no part at all), and a day's page, is where its own key says.
 */
export function calendarsOf(data: Parts): readonly Book[] {
  if (!marked(data)) return IN[bookOf(data)]
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  const books = BOOKS.filter((book) => taken.some((leg) => legBook(leg, data) === book))
  return books.length === 0 ? IN[bookOf(data)] : books.length === 1 ? IN[books[0]!] : BOOKS
}

export const standsIn = (data: Parts, book: Book): boolean => calendarsOf(data).includes(book)
export const inBoth = (data: Parts): boolean => calendarsOf(data).length > 1
/** The calendar a trade is shown in: the one showing when it stands there, else the only one it is in. */
export const shownIn = (data: Parts, showing: Book): Book => (standsIn(data, showing) ? showing : calendarsOf(data)[0]!)

const seen = new WeakMap<EntryData, Partial<Record<Book, EntryData>>>()

/**
 * The trade as `book` sees it: with parts in both calendars, only this one's (and its size); in one
 * calendar, all of it. The very same object when there is nothing to leave out, and the same answer
 * for the same data every time, so lists made from it stay put.
 */
export function seenIn(data: EntryData, book: Book): EntryData {
  if (!marked(data)) return data
  const held = seen.get(data) ?? {}
  if (!held[book]) {
    const both = inBoth(data)
    const own = both ? data.legs.filter((leg) => legBook(leg, data) === book) : data.legs
    held[book] = withBook({ ...data, contracts: sizeOf(data, own), legs: own.map((leg) => withBook(leg, 'eval')) }, both ? book : calendarsOf(data)[0]!)
    seen.set(data, held)
  }
  return held[book]!
}

/** The size the trade goes by with these parts: its own, unless every one of them traded another. */
function sizeOf(data: EntryData, own: readonly Leg[]): number | null {
  const taken = own.filter((leg) => leg.status === 'taken')
  return taken.length === 0 || taken.some((leg) => leg.contracts === null || leg.contracts === data.contracts) ? data.contracts : taken[0]!.contracts
}

const seenEntries = new WeakMap<Entry, Partial<Record<Book, Entry>>>()

/** `seenIn` for the entry: the very same one when `book` sees all of it, else the same one every time. */
export function entryIn(entry: Entry, book: Book): Entry {
  const data = seenIn(entry.data, book)
  if (data === entry.data) return entry
  const held = seenEntries.get(entry) ?? {}
  held[book] ??= { ...entry, data }
  seenEntries.set(entry, held)
  return held[book]
}

/** The entries that stand in one calendar, each as that calendar sees it. */
export const entriesIn = (entries: readonly Entry[], book: Book): Entry[] => entries.filter((entry) => standsIn(entry.data, book)).map((entry) => entryIn(entry, book))

/**
 * The trade with every part in the calendar `of` gives it, stored the one way there is: all of them
 * Funded, and the trade is (as a Funded trade always was); otherwise the Funded ones say so themselves.
 * One without parts stays where it is. The very same object when nothing changes.
 */
export function withPartBooks(data: EntryData, of: (leg: Leg) => Book): EntryData {
  if (data.legs.length === 0) return data
  const books = data.legs.map(of)
  const all = books.every((book) => book === 'funded')
  const legs = data.legs.map((leg, index) => withBook(leg, all ? 'eval' : books[index]!))
  const moved = withBook(data, all ? 'funded' : 'eval')
  return legs.every((leg, index) => leg === data.legs[index]) ? moved : { ...moved, legs }
}

/** All of the trade in one calendar ("Move to Funded"). */
export const movedTo = (data: EntryData, book: Book): EntryData => (data.legs.length === 0 ? withBook(data, book) : withPartBooks(data, () => book))

/** The trade in the calendars an earlier version of it was in, part by part; a part that version has not is where its own key says. */
export function inCalendarsOf(data: EntryData, was: Parts): EntryData {
  if (data.legs.length === 0) return withBook(data, bookOf(was))
  const books = new Map(was.legs.map((leg) => [leg.id, legBook(leg, was)]))
  return withPartBooks(data, (leg) => books.get(leg.id) ?? bookOf(was))
}

/**
 * The whole trade once `next` was made of what `book` sees of it (`seenIn`). Its words, tags, pictures
 * and prices are `next`'s; of its parts, only this calendar's are. An account put on here is in this
 * calendar; one the trade has in the other calendar already is not put on a second time. A size set here
 * is this calendar's: an account of the other that went by the trade's own keeps the one it had.
 */
export function changedIn(whole: EntryData, book: Book, next: EntryData): EntryData {
  const before = seenIn(whole, book)
  if (before === whole) return next
  if (next === before) return whole
  const here = bookOf(before)
  const sized = next.contracts !== before.contracts
  const shown = new Set(before.legs.map((leg) => leg.id))
  const changed = new Map(next.legs.map((leg) => [leg.id, leg]))
  const books = new Map<string, Book>()
  const legs: Leg[] = []
  for (const leg of whole.legs) {
    const now = shown.has(leg.id) ? changed.get(leg.id) : sized && leg.contracts === null ? { ...leg, contracts: whole.contracts } : leg
    if (!now) continue
    legs.push(now)
    books.set(leg.id, legBook(leg, whole))
  }
  const elsewhere = new Set(whole.legs.filter((leg) => !shown.has(leg.id)).map((leg) => leg.accountId))
  for (const leg of next.legs) if (!whole.legs.some((held) => held.id === leg.id) && (leg.accountId === null || !elsewhere.has(leg.accountId))) legs.push(leg)
  const merged: EntryData = { ...next, contracts: sized ? next.contracts : whole.contracts, legs }
  return legs.length === 0 ? withBook(merged, here) : withPartBooks(merged, (leg) => books.get(leg.id) ?? here)
}

/** "Eval", "Funded", "Eval and Funded". */
export const calendarNames = (books: readonly Book[]): string => BOOKS.filter((book) => books.includes(book)).map((book) => BOOK_NAME[book]).join(' and ')

// ---------------------------------------------------------------- days

/**
 * Of these entries (his trades of the journal), the calendar he traded in on `day` when it is only
 * one of the two; undefined when it is both. A trade is one that counts, or one he typed or told Q
 * that no file has yet; a setup he passed on, or words with no trade in them, says where to look only
 * when neither calendar has a trade. Where to open a day that is named without a calendar ("Open the
 * day" of the review reminder).
 */
export function soleBookOf(entries: Iterable<Entry>, day: DayKey): Book | undefined {
  const that = [...entries].filter((entry) => entry.data.day === day)
  const traded = that.filter((entry) => isCounted(entry) || isSaidOnly(entry.data))
  const books = new Set((traded.length > 0 ? traded : that).flatMap((entry) => calendarsOf(entry.data)))
  return books.size === 1 ? [...books][0] : undefined
}

/** A day page's slot in TradesState.days and dayExtras. */
export type DaySlot = string
export const daySlot = (book: Book, day: DayKey): DaySlot => (book === 'funded' ? `funded|${day}` : day)
export const slotOfRecord = (data: { day: DayKey; book?: unknown }): DaySlot => daySlot(bookOf(data), data.day)
