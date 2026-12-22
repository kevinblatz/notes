/**
 * Eval | Funded: the journal's two calendars (DAY.md 5.1). A Funded entry carries `book: 'funded'`;
 * nothing else carries the key, so everything from before the calendars is Eval exactly as stored.
 * Day pages sit in the window's store under a slot: an Eval page under its bare day (as always), a
 * Funded page under 'funded|<day>', so the two pages of one date are never taken for duplicates.
 *
 * In the code the concept is a book; on screen it is always the calendar ("Eval", "Funded",
 * "your Funded calendar").
 */
import { isSaidOnly } from './math'
import { isCounted } from './query'
import type { Book, DayKey, Entry } from './types'

export const BOOKS: readonly Book[] = ['eval', 'funded']
export const BOOK_NAME: Readonly<Record<Book, string>> = { eval: 'Eval', funded: 'Funded' }

/** Anything but 'funded' (missing, junk) is Eval. Works on EntryData and on JournalUi. */
export const bookOf = (data: { book?: unknown }): Book => (data.book === 'funded' ? 'funded' : 'eval')
export const otherBook = (book: Book): Book => (book === 'funded' ? 'eval' : 'funded')

/** The same thing in `book`: the key added for Funded, taken away for Eval; the very same object when nothing changes. */
export function withBook<T extends { book?: 'funded' }>(data: T, book: Book): T {
  if (book === 'funded') return data.book === 'funded' ? data : { ...data, book: 'funded' }
  if (!('book' in data)) return data
  const { book: _gone, ...rest } = data
  return rest as T
}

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
  const books = new Set((traded.length > 0 ? traded : that).map((entry) => bookOf(entry.data)))
  return books.size === 1 ? [...books][0] : undefined
}

/** A day page's slot in TradesState.days and dayExtras. */
export type DaySlot = string
export const daySlot = (book: Book, day: DayKey): DaySlot => (book === 'funded' ? `funded|${day}` : day)
export const slotOfRecord = (data: { day: DayKey; book?: unknown }): DaySlot => daySlot(bookOf(data), data.day)
