/**
 * About the day (DAY.md 5.3.6): the words that belong to no trade, his to edit, and "What you
 * typed": every write-up of the day exactly as typed, with its time. Shown once the day has either;
 * when only this date's page in the other calendar has, one dim line opens that.
 */
import { otherBook } from '@shared/trades/book'
import { journalClock, tradingDayAt } from '@shared/trades/time'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import { updateDay } from '../actions'
import { clock, day as dayShort } from '../format'
import { useConfig, useDayRecord } from '../select'
import { Elsewhere } from './Elsewhere'
import { toldOn } from './model'
import { useSavedField } from './useSavedField'

/** The start of what he typed, with a sign that there is more: cut without one it looks like words of his are gone. */
const startOf = (text: string): string => (text.length > 90 ? `${text.slice(0, 89).trimEnd()}…` : text)

/** `book`: whose page of the date (DayPage's own), so his words always land in that calendar, also when saved as the page closes. */
export function AboutDay({ day, book, record }: { day: DayKey; book: Book; record: Entry | null }) {
  const zone = useConfig().profile.timeZone
  const words = record?.data.rawText ?? ''
  const writeUps = record?.data.dayNotes?.writeUps ?? []
  const { field, inside } = useSavedField(words, (text) => updateDay(day, (data) => ({ ...data, rawText: text }), { undoLabel: 'About the day', joinUndo: true, book, hold: true }))
  const elsewhere = toldOn(useDayRecord(day, otherBook(book)))
  // Emptied under his caret, the box stays until he is out of it.
  const shown = inside || words.trim() !== '' || writeUps.length > 0
  if (!shown) return elsewhere ? <Elsewhere day={day} book={otherBook(book)} what="Your words about the day are" testId="day-about-elsewhere" /> : null
  return (
    <section className="dp-about" aria-label="About the day" data-testid="day-about">
      <h2 className="dp-h">About the day</h2>
      <textarea {...field} className="dp-words-input dp-about-words" rows={1} placeholder="Anything about the day as a whole" aria-label="About the day" spellCheck={false} data-testid="day-about-words" />
      {writeUps.length > 0 ? (
        <div className="dp-typed" data-testid="day-typed">
          <h3 className="dp-h3">What you typed</h3>
          {writeUps.map((writeUp) => {
            const on = tradingDayAt(writeUp.at, zone)
            return (
              <details key={writeUp.id} className="dp-typed-item" data-testid="day-typed-item">
                <summary>
                  <span className="dp-num">
                    {on !== day ? `${dayShort(on)}, ` : ''}
                    {clock(journalClock(writeUp.at, zone).minutes)}
                  </span>
                  <span className="dp-typed-start">{startOf(writeUp.text.trim())}</span>
                </summary>
                <p className="dp-typed-text">{writeUp.text}</p>
              </details>
            )
          })}
        </div>
      ) : null}
    </section>
  )
}
