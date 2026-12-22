/**
 * About the day (DAY.md 5.3.6): the words that belong to no trade, his to edit, and "What you
 * typed": every write-up of the day exactly as typed, with its time. Shown once the day has
 * either; when only this date's page in the other calendar has, one dim line opens that. At the
 * foot of the page, that day's session log, read-only, with "Open the note".
 */
import { useMemo, type ReactNode } from 'react'
import { otherBook } from '@shared/trades/book'
import { journalClock, tradingDayAt } from '@shared/trades/time'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import type { RichDoc } from '@shared/types'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { NoteContent } from '../../components/NoteContent'
import { openImagePreview, openLink, openNote } from '../../state/actions'
import { updateDay } from '../actions'
import { clock, day as dayShort } from '../format'
import { useConfig, useDayRecord } from '../select'
import { sessionLogWords, useSessionLog } from '../sessionLogs'
import { Elsewhere } from './Elsewhere'
import { toldOn } from './model'
import { hasWords } from './review'
import { useSavedField } from './useSavedField'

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
                  <span className="dp-typed-start">{writeUp.text.trim().slice(0, 90)}</span>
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

const ignoreTask = (): void => undefined

/**
 * That day's session log (an ordinary note of the Notes tab), as written; its bare words when it
 * cannot be drawn. Nothing for a day without one.
 */
export function SessionLog({ day }: { day: DayKey }) {
  const note = useSessionLog(day)
  if (!note) return null
  return (
    <ErrorBoundary key={note.id} where="a session log" instead={<Log id={note.id}><div className="prose note-words">{sessionLogWords(day)}</div></Log>}>
      <WrittenLog id={note.id} content={note.content} />
    </ErrorBoundary>
  )
}

/** Whatever looks at what is in the log stands in here, behind the boundary above. */
function WrittenLog({ id, content }: { id: string; content: RichDoc }) {
  const written = useMemo(() => hasWords(content), [content])
  if (!written) return null
  return (
    <Log id={id}>
      <NoteContent doc={content} onToggleTask={ignoreTask} onOpenLink={(href) => void openLink(href)} onOpenImage={openImagePreview} />
    </Log>
  )
}

function Log({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section className="dp-log" aria-label="Session log" data-testid="day-session-log">
      <div className="dp-section-head">
        <h2 className="dp-h">Session log</h2>
        <button type="button" className="link-button dp-quiet-link" onClick={() => openNote(id)} data-testid="day-open-note">
          Open the note
        </button>
      </div>
      <div className="dp-log-body">{children}</div>
    </section>
  )
}
