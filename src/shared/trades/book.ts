/**
 * Eval | Funded: the journal's two calendars (DAY.md 5.1). A Funded entry carries `book: 'funded'`;
 * nothing else carries the key, so everything from before the calendars is Eval exactly as stored.
 * Day pages sit in the window's store under a slot: an Eval page under its bare day (as always), a
 * Funded page under 'funded|<day>', so the two pages of one date are never taken for duplicates.
 *
 * In the code the concept is a book; on screen it is always the calendar ("Eval", "Funded",
 * "your Funded calendar").
 */
import type { Book, DayKey } from './types'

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
 * Of these entries (his trades of the journal), the calendar that has some on `day` when only one
 * of the two has; undefined when both or neither do. Where to open a day that is named without
 * a calendar ("Open the day" of the review reminder).
 */
export function soleBookOf(entries: Iterable<{ data: { day: DayKey; book?: unknown } }>, day: DayKey): Book | undefined {
  let found: Book | undefined
  for (const entry of entries) {
    if (entry.data.day !== day) continue
    const book = bookOf(entry.data)
    if (found === undefined) found = book
    else if (found !== book) return undefined
  }
  return found
}

/** A day page's slot in TradesState.days and dayExtras. */
export type DaySlot = string
export const daySlot = (book: Book, day: DayKey): DaySlot => (book === 'funded' ? `funded|${day}` : day)
export const slotOfRecord = (data: { day: DayKey; book?: unknown }): DaySlot => daySlot(bookOf(data), data.day)
