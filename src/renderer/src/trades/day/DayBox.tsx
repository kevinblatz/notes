/**
 * The box (DAY.md 5.3.2): one clean writing area on the day page. He tells the day, trade by
 * trade or all at once; Enter places it (Shift+Enter is a new line) and one line answers with
 * what happened and an Undo. Nothing else lives under the box.
 *
 * The field is uncontrolled and in the note font. What he typed and has not placed is kept for
 * the day (day/writeUp.ts `keepDraft`) on every keystroke, so leaving the page, or the app, never
 * loses a word. A write that fails leaves the words in the box and says so. When a placement is
 * taken back (the line's Undo, or Ctrl+Z from anywhere) the words return to the box.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { DayKey, Entry } from '@shared/trades/types'
import { announce } from '../../state/actions'
import { undoJournal } from '../actions'
import { answerLine, wordsOnDay, type Answer } from './model'
import { draftOf, keepDraft, placeWriteUp, undoPlacing } from './writeUp'

export interface DayBoxProps {
  day: DayKey
  trades: readonly Entry[]
  record: Entry | null
  /** The keyboard starts here when the page opens (no trade of the day has words yet). */
  startHere: boolean
}

const MORE = 'More about the day, or about a trade'
const PROMPT = 'Tell me about the day. Go trade by trade or put it all down at once: I put each part on its trade.'

export function DayBox({ day, trades, record, startHere }: DayBoxProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  const hintId = useId()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [busy, setBusy] = useState(false)
  /** The write-up whose placing stands and can still be taken back from here. */
  const placed = useRef<string | null>(null)

  // After the page's own frame took the keyboard (the shell does that as the page opens).
  useEffect(() => {
    if (!startHere) return
    let showing = true
    queueMicrotask(() => {
      if (showing) field.current?.focus({ preventScroll: true })
    })
    return () => {
      showing = false
    }
    // Where the keyboard starts is decided once, as the page opens.
  }, [])

  // The placing was taken back, here or by Ctrl+Z elsewhere: his words are his again, in the box.
  useEffect(() => {
    const text = placed.current
    if (text === null) return
    if ((record?.data.dayNotes?.writeUps ?? []).some((writeUp) => writeUp.text === text)) return
    placed.current = null
    const box = field.current
    if (box && box.value.trim() === '') {
      box.value = text
      keepDraft(day, text)
    }
    setAnswer(answerLine({ kind: 'undone' }))
  }, [record, day])

  // The day is told already (words on a trade, or a write-up kept): the box asks for more, in one line.
  const more = wordsOnDay(trades) || (record?.data.dayNotes?.writeUps.length ?? 0) > 0

  const place = async (): Promise<void> => {
    const box = field.current
    if (!box || busy || box.value.trim() === '') return
    const text = box.value
    setBusy(true)
    const result = await placeWriteUp(day, text).catch(() => ({ kind: 'failed' as const }))
    setBusy(false)
    if (result.kind === 'nothing') return
    if (result.kind === 'placed') {
      placed.current = text
      // Only what was placed leaves the box: anything typed meanwhile stays.
      if (box.value === text) box.value = ''
      keepDraft(day, box.value)
    } else if (result.kind === 'already') {
      box.value = ''
      keepDraft(day, '')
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
          defaultValue={draftOf(day)}
          placeholder={more ? MORE : PROMPT}
          aria-label="Tell me about the day"
          aria-describedby={hintId}
          rows={2}
          spellCheck={false}
          autoCapitalize="off"
          readOnly={busy}
          onInput={(event) => keepDraft(day, event.currentTarget.value)}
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
          {answer.undo && placed.current !== null ? (
            <button type="button" className="link-button" onClick={() => void undoPlacing().then(() => field.current?.focus())} data-testid="day-answer-undo">
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
    </section>
  )
}
