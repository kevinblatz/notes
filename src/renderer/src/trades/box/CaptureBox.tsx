/**
 * STUB (shell). Stage B1 "Capture" replaces this file; the name and the props are the contract.
 *
 *   <CaptureBox variant="inline" onDone={inlineBoxDone} />   at the top of the Log
 *   <CaptureBox variant="overlay" onDone={...} />            in the capture layer, for the global hotkey
 *
 * Both show the same draft (actions.ts: draftText, setDraftText, updateDraft, submitDraft).
 * What the shell relies on, and the real box must keep:
 *   - the root carries data-testid="capture-box" and data-variant;
 *   - the text box carries data-capture-input={variant}: the shell puts the caret there (Ctrl+N,
 *     the hotkey) and takes "the box has the caret" from it for chart snapshots;
 *   - `onDone()` is called when he is finished with the box (Enter on unchanged text, Esc): from
 *     the hotkey that gives the keyboard back to the chart;
 *   - the box handles its own Esc (through lib/escape) and never loses words;
 *   - it shows at once, also before the journal has arrived (the hotkey opens it on first use).
 *
 * This stand-in is a plain multi-line box: Enter turns the draft into an entry holding the
 * words (nothing is read), Shift+Enter is a new line.
 */
import '../../styles/trades-box.css'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useEscape } from '../../lib/escape'
import { draftText, setDraftText, submitDraft } from '../actions'
import { useTrades } from '../store'

export interface CaptureBoxProps {
  variant: 'inline' | 'overlay'
  /** He is finished with the box. */
  onDone: () => void
}

export function CaptureBox({ variant, onDone }: CaptureBoxProps) {
  const box = useRef<HTMLTextAreaElement>(null)
  const [focused, setFocused] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const loaded = useTrades((s) => s.loaded)
  const stored = useTrades((s) => s.draft?.data.rawText ?? '')

  // The draft changed elsewhere (it arrived with the journal, or the other box wrote it): show it,
  // unless he is typing here.
  useEffect(() => {
    const element = box.current
    if (element && document.activeElement !== element && element.value !== draftText()) element.value = draftText()
  }, [loaded, stored])

  // The overlay is opened to be typed into.
  useEffect(() => {
    if (variant === 'overlay') box.current?.focus({ preventScroll: true })
  }, [variant])

  const done = (): void => {
    if (variant === 'inline') box.current?.blur()
    onDone()
  }
  useEscape(variant === 'overlay' || focused, done)

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    const element = event.currentTarget
    if (element.value.trim() === '') {
      done()
      return
    }
    void submitDraft({ text: element.value }).then((entry) => {
      if (!entry) return
      element.value = ''
      setNote('Saved your words.')
      if (variant === 'overlay') onDone()
    })
  }

  return (
    <div className="stub-box" data-testid="capture-box" data-variant={variant}>
      <textarea
        ref={box}
        className="stub-input"
        data-capture-input={variant}
        defaultValue={draftText()}
        rows={variant === 'overlay' ? 4 : 2}
        maxLength={20000}
        spellCheck={false}
        placeholder="What happened? Type it all, messy is fine."
        aria-label="What happened?"
        onInput={(event) => {
          setDraftText(event.currentTarget.value)
          if (note) setNote(null)
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
      />
      <p className="stub-line" role="status">
        {note ?? 'Enter saves it. Shift+Enter for a new line.'}
      </p>
    </div>
  )
}
