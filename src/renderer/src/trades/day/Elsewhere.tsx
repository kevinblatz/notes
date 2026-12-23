/**
 * In place of an empty prompt of the day page: what it asks for is on this date's page in the other
 * calendar already (DAY.md 5.3), so he is not asked for it twice. One dim line that opens that page;
 * Back returns here.
 */
import { BOOK_NAME } from '@shared/trades/book'
import type { Book, DayKey } from '@shared/trades/types'
import { openDay } from '../actions'

export function Elsewhere({ day, book, what, testId }: { day: DayKey; book: Book; what: string; testId: string }) {
  return (
    <button type="button" className="link-button dp-quiet-link dp-elsewhere" onClick={() => openDay(day, { book })} data-testid={testId}>
      {what} in {BOOK_NAME[book]}
    </button>
  )
}
