/**
 * The quick box (DAY.md 5.6): the hotkey's panel, for a thought while trading. Words and Enter.
 *
 *   <CaptureBox variant="overlay" onDone={endCapture} />   in the capture layer (Ctrl+Alt+J, the tray, the menu)
 *
 * It is the only box left outside the day page: the list holds none (DAY.md 5.5).
 *
 *   typing   writes the draft and reads nothing (actions.ts: draftText, setDraftText). Shift+Enter
 *            is a new line. A picture pasted here waits on the draft.
 *   Enter    the words are saved first, always: the draft becomes today's trade "from your words".
 *            Then they are read once by the one-trade reader, exactly as before (box/reading.ts),
 *            and what they plainly say goes in as one undo step. Nothing of that is shown here:
 *            the box empties and answers with ONE line, "Saved to today · Open the day · Undo".
 *            The trade and its facts are on the day page.
 *   Undo     (the button, or Ctrl+Z while the box is still empty) takes the whole step back: the
 *            entry leaves the journal and his words are in the box again, as the draft they were.
 *   a picture pasted or snapshot while the line shows goes onto the entry it has just saved.
 *   the next words   are the next thought: the line goes, and Enter saves a new entry.
 *   Enter on an empty box, Esc   close the panel; nothing typed is ever lost (unsent words are
 *            the draft). A write that fails keeps the words in the box and says so.
 *
 * What the shell relies on: the root carries data-testid="capture-box" and data-variant; the
 * text field carries data-capture-input="overlay"; the box shows at once, also before the
 * journal has arrived, and waits quietly for it (and for the word list) when Enter comes first.
 */
import '../../styles/trades-box.css'
import { Check, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { DayKey, EntryData } from '@shared/trades/types'
import { SpellTextArea } from '../../components/SpellInput'
import { api } from '../../lib/api'
import { useEscape } from '../../lib/escape'
import { imageFilesFrom } from '../../lib/images'
import { loadSpelling } from '../../lib/spelling'
import { announce, switchTab } from '../../state/actions'
import { addShots, draftText, openDay, setBoxBusy, setBoxReceipt, setDraftText, submitDraft, undoEntryStep, updateDraft, updateEntry } from '../actions'
import { useEntry } from '../select'
import { entryById, getTrades, useTrades } from '../store'
import { ShotImage } from '../ui/ShotImage'
import { filledLabel, planReading } from './reading'

export interface CaptureBoxProps {
  /** Only the hotkey's panel is left; the name is kept for the shell that mounts it. */
  variant: 'overlay'
  /** He is finished with the box. */
  onDone: () => void
}

/** What the box has just saved and still answers for. */
interface Saved {
  id: string
  day: DayKey
  /** The label of the undo step that holds what was read from his words; null when nothing was. */
  fill: string | null
  /** The entry as it was saved: his words and pictures, nothing read. */
  before: EntryData
}

const NOT_SAVED = 'That could not be saved yet. Your words are still here.'
const TAKEN_BACK = 'Taken back. Your words are here again.'

export function CaptureBox({ variant, onDone }: CaptureBoxProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  /** Enter is being handled: a second press waits its turn. */
  const working = useRef(false)
  /** Enter came again while the first was being handled: it runs once that one is finished. */
  const enterAgain = useRef(false)

  const [text, setText] = useState(draftText)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [saved, setSaved] = useState<Saved | null>(null)

  const loaded = useTrades((s) => s.loaded)
  const draft = useTrades((s) => s.draft)
  const entries = useTrades((s) => s.entries)
  const entry = useEntry(saved?.id ?? null)
  const savedRef = useRef(saved)
  savedRef.current = saved

  const storedDraft = draft?.data.rawText ?? ''
  // The draft changed elsewhere (it arrived with the journal, or was saved as an entry from
  // another place): show it, unless he is typing here or an Enter is being handled.
  useEffect(() => {
    if (working.current) return
    const element = field.current
    if (element && document.activeElement !== element && element.value !== draftText()) setText(draftText())
  }, [loaded, storedDraft, entries])

  // The entry the line answers for left the journal (moved to Trash elsewhere): nothing to answer for.
  useEffect(() => {
    if (saved && loaded && !entry) setSaved(null)
  }, [saved, loaded, entry])

  // A chart snapshot goes onto the entry just saved while its line shows (actions.ts attachSnapshot).
  const savedId = saved?.id ?? null
  useEffect(() => {
    setBoxReceipt(variant, savedId)
    return () => setBoxReceipt(variant, null)
  }, [variant, savedId])

  // The panel is opened to be typed into.
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])

  // The hotkey pressed again is the next thought: the line of the last one goes.
  useEffect(
    () =>
      api.on('hotkey', (event) => {
        if (event.action !== 'logTrade') return
        setSaved(null)
        setNote(null)
      }),
    []
  )

  const finish = useCallback((): void => onDone(), [onDone])
  useEscape(true, finish)

  /** Read his words into the entry they were saved as: the one-trade reader, unchanged. Resolves the fill's undo label. */
  const read = async (id: string): Promise<string | null> => {
    const speller = await loadSpelling({ urgent: true }).catch(() => null)
    const now = entryById(id)
    if (!now) return null
    const plan = (data: EntryData) => planReading({ id, data }, getTrades().config, Object.values(getTrades().entries), speller)
    const base = now.data
    const first = plan(base)
    const filled = first.filled.length
    const label = filledLabel(filled)
    // His words first (kept as typed); then the fill, as the one step Ctrl+Z in the journal takes back.
    let written = updateEntry(id, (data) => (data === base ? first.saved : plan(data).saved))
    if (first.fills) written = updateEntry(id, (data) => (data === first.saved ? first.data : plan(data).data), filled > 0 ? { undoLabel: label } : {})
    await written
    return filled > 0 ? label : null
  }

  /** Enter: the words are saved first, always; then they are read. */
  const submit = async (typed: string): Promise<void> => {
    setNote(null)
    setSaved(null)
    // The word list is fetched while the words are being saved; neither waits for the other.
    void loadSpelling({ urgent: true }).catch(() => null)
    const made = await submitDraft({ text: typed })
    if (!made) {
      setNote(NOT_SAVED)
      return
    }
    // Saved: the box is free for the next thought. (Words typed meanwhile are a new draft already.)
    if ((field.current?.value ?? '') === typed) setText('')
    const answer: Saved = { id: made.id, day: made.data.day, fill: null, before: made.data }
    setSaved(answer)
    savedRef.current = answer
    const fill = await read(made.id)
    if (fill !== null) setSaved((now) => (now?.id === made.id ? { ...now, fill } : now))
  }

  /** One Enter at a time; a press that came meanwhile is handled once this one is finished. */
  const work = (job: () => Promise<unknown>): void => {
    working.current = true
    setBusy(true)
    setBoxBusy(variant, true)
    void job()
      .catch(() => setNote(NOT_SAVED))
      .finally(() => {
        working.current = false
        setBusy(false)
        // A snapshot that came meanwhile goes onto the entry just saved.
        setBoxBusy(variant, false, savedRef.current?.id ?? null)
        if (!enterAgain.current) return
        enterAgain.current = false
        onEnterRef.current()
      })
  }

  const onEnter = (): void => {
    const element = field.current
    if (!element) return
    if (working.current) {
      enterAgain.current = true
      return
    }
    const typed = element.value
    // Nothing to save: Enter leaves the box.
    if (typed.trim() === '' && (getTrades().draft?.data.shots.length ?? 0) === 0) return finish()
    work(() => submit(typed))
  }
  const onEnterRef = useRef(onEnter)
  onEnterRef.current = onEnter

  /** The whole step back: the entry is the draft again, with his words in the box. */
  const undo = async (): Promise<void> => {
    const answer = savedRef.current
    if (!answer || working.current || !entryById(answer.id)) return
    // New words are in the box already: they are the draft now, and the saved entry stays saved.
    if (getTrades().draft || draftText() !== '') return
    setSaved(null)
    // What was read goes first (and leaves the journal's undo stack), then the entry itself.
    if (answer.fill) await undoEntryStep(answer.id, answer.fill)
    const ok = await updateEntry(answer.id, () => ({ ...answer.before, draft: true }))
    if (!ok) {
      setNote(NOT_SAVED)
      return
    }
    setText(draftText())
    setNote(TAKEN_BACK)
    announce('Taken back.')
    field.current?.focus({ preventScroll: true })
  }

  const openTheDay = async (): Promise<void> => {
    const answer = savedRef.current
    if (!answer) return
    finish()
    if (await switchTab('trades')) openDay(answer.day)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      onEnter()
    } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z' && saved && event.currentTarget.value === '') {
      // The box is still empty after the save: Ctrl+Z takes the save back, as the button does.
      event.preventDefault()
      void undo()
    }
  }

  // ---------------------------------------------------------------- pictures

  // While the line shows and nothing new is typed, a picture is about the entry just saved.
  const onSaved = saved !== null && entry !== null && text === ''
  const shots = (onSaved ? entry.data.shots : draft?.data.shots) ?? []
  const onPaste = (event: ReactClipboardEvent): void => {
    const files = imageFilesFrom(event.clipboardData)
    if (files.length === 0 || event.clipboardData.getData('text/plain') !== '') return
    // Ours: the tab underneath must not add it a second time.
    event.preventDefault()
    event.stopPropagation()
    void addShots(files, onSaved ? { entryId: saved.id } : 'draft')
  }
  const removeShot = (id: string): void => {
    const without = (data: EntryData): EntryData => ({ ...data, shots: data.shots.filter((shot) => shot.id !== id) })
    if (onSaved) void updateEntry(saved.id, without, { undoLabel: 'Remove picture' })
    else void updateDraft(without)
    field.current?.focus({ preventScroll: true })
  }

  const status = note ?? (busy && !saved ? 'Saving…' : saved ? 'Saved to today' : '')
  return (
    <div className={`capture-box is-${variant}${saved ? ' has-saved' : ''}`} data-testid="capture-box" data-variant={variant} data-saved={saved?.id} onPaste={onPaste}>
      <SpellTextArea
        ref={field}
        multiline
        value={text}
        className="box-input"
        data-capture-input={variant}
        maxLength={20000}
        placeholder="A thought about a trade. Enter saves it to today."
        aria-label="A thought about a trade"
        aria-describedby="box-status"
        onChange={(event) => {
          const value = event.target.value
          setText(value)
          setDraftText(value)
          if (note) setNote(null)
          // The next thought has begun: the last one's line has said its piece.
          if (value !== '' && savedRef.current) setSaved(null)
        }}
        onKeyDown={onKeyDown}
      />
      {shots.length > 0 ? (
        <span className="box-shots" role="list" aria-label="Pictures" data-testid="box-shots">
          {shots.map((shot, index) => (
            <span key={shot.id} className="box-shot" role="listitem">
              <ShotImage shot={shot} />
              <button type="button" className="box-shot-remove" aria-label={`Remove picture ${index + 1}`} title="Remove picture" onClick={() => removeShot(shot.id)}>
                <X size={10} aria-hidden="true" />
              </button>
            </span>
          ))}
        </span>
      ) : null}
      {/* The one line. Always in the page, so what it comes to say is read out. */}
      <div className={`box-answer${status === '' ? ' is-empty' : ''}`} data-testid="box-answer">
        <span id="box-status" className={`box-status${note === NOT_SAVED ? ' is-note' : ''}${saved && !note ? ' is-saved' : ''}`} role="status" data-testid="box-status">
          {saved && !note ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
          {status}
        </span>
        {saved && !note ? (
          <>
            <button type="button" className="box-link" data-testid="box-open-day" onClick={() => void openTheDay()}>
              Open the day
            </button>
            <button type="button" className="box-quiet" data-testid="box-undo" onClick={() => void undo()}>
              Undo
            </button>
          </>
        ) : null}
      </div>
    </div>
  )
}
