/**
 * The box (DAY.md 5.3.2): one clean writing area on the day page. He tells the day, trade by
 * trade or all at once; Enter places it (Shift+Enter is a new line) and one line answers with
 * what happened and an Undo. Nothing else lives under the box.
 *
 * The field is uncontrolled and in the note font. What he typed and has not placed is kept for
 * the day (day/writeUp.ts `keepDraft`) on every keystroke, so leaving the page, or the app, never
 * loses a word. A write that fails leaves the words in the box and says so. When a placing is
 * taken back (the line's Undo, or Ctrl+Z from anywhere) the words return to the day's draft, and
 * so to the box.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { takeBoxWanted, undoJournal } from '../actions'
import { answerLine, wordsOnDay, type Answer } from './model'
import { draftOf, keepDraft, onWordsReturned, placeWriteUp, undoPlacing } from './writeUp'

export interface DayBoxProps {
  day: DayKey
  /** Whose page of the date (DayPage's own): its draft, and where the words are placed. */
  book: Book
  trades: readonly Entry[]
  record: Entry | null
  /** This date's page in the other calendar has his words about the day: this one does not ask for them again. */
  toldElsewhere: boolean
  /** The keyboard starts here when the page opens (no trade of the day has words yet). */
  startHere: boolean
}

const MORE = 'More about the day, or about a trade'
const PROMPT = 'Tell me about the day. Go trade by trade or put it all down at once: I put each part on its trade.'

export function DayBox({ day, book, trades, record, toldElsewhere, startHere }: DayBoxProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  const hintId = useId()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [busy, setBusy] = useState(false)
  // Ctrl+N asked for the box: it takes the keyboard even on a day that is told already.
  const [wanted] = useState(takeBoxWanted)
  // After the page's own frame took the keyboard (the shell does that as the page opens).
  useEffect(() => {
    if (!startHere && !wanted) return
    let showing = true
    queueMicrotask(() => {
      if (showing) field.current?.focus({ preventScroll: true })
    })
    return () => {
      showing = false
    }
    // Where the keyboard starts is decided once, as the page opens.
  }, [])

  // A placing was taken back, here or by Ctrl+Z elsewhere: his words are in the day's draft again, and so in the box.
  useEffect(
    () =>
      onWordsReturned((of, ofBook) => {
        // Another page's words (another date, or this date in the other calendar) are not this box's.
        if (of !== day || ofBook !== book) return
        if (field.current) field.current.value = draftOf(day, book)
        setAnswer(answerLine({ kind: 'undone' }))
      }),
    [day, book]
  )

  // The day is told already (words on a trade, or a write-up kept, here or in the other calendar): the box asks for more, in one line.
  const more = wordsOnDay(trades) || (record?.data.dayNotes?.writeUps.length ?? 0) > 0 || toldElsewhere

  const place = async (): Promise<void> => {
    const box = field.current
    if (!box || busy || box.value.trim() === '') return
    const text = box.value
    setBusy(true)
    const result = await placeWriteUp(day, text, book).catch(() => ({ kind: 'failed' as const }))
    setBusy(false)
    if (result.kind === 'nothing') return
    if (result.kind === 'placed') {
      // Only what was placed leaves the box: anything typed meanwhile stays.
      if (box.value === text) box.value = ''
      keepDraft(day, box.value, book)
    } else if (result.kind === 'already') {
      box.value = ''
      keepDraft(day, '', book)
    }
    const next = answerLine(result)
    setAnswer(next)
    announce(next.text)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      void place()
      return
    }
    // An empty box has nothing of its own to undo: Ctrl+Z is the journal's (the placing just made).
    if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.currentTarget.value === '') {
      event.preventDefault()
      void undoJournal()
    }
  }

  return (
    <section className="dp-box-wrap" aria-label="About the day">
      <div className={`dp-box${busy ? ' is-busy' : ''}${more ? ' is-more' : ''}`}>
        <textarea
          ref={field}
          className="dp-box-input"
          defaultValue={draftOf(day, book)}
          placeholder={more ? MORE : PROMPT}
          aria-label="Tell me about the day"
          aria-describedby={hintId}
          rows={2}
          spellCheck={false}
          autoCapitalize="off"
          readOnly={busy}
          onInput={(event) => keepDraft(day, event.currentTarget.value, book)}
          onKeyDown={onKeyDown}
          data-testid="day-box"
        />
        <p id={hintId} className="dp-box-hint">
          Enter places it · Shift+Enter for a new line
        </p>
      </div>
      {answer ? (
        <p className={`dp-answer is-${answer.tone}`} role="status" data-testid="day-answer">
          <span>{answer.text}</span>
          {answer.undo ? (
            <button type="button" className="link-button" onClick={() => void undoPlacing().then(() => field.current?.focus())} data-testid="day-answer-undo">
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </section>
  )
}
