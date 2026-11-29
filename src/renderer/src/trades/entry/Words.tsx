/**
 * "In your words" on the entry page (spec 6.3), with Organized | As typed.
 *
 *   As typed    his paragraph exactly as typed, in the note font. A click on it (or Edit) makes
 *               it a box; leaving the box after a change saves the words and reads them again
 *               with the box's own reading step, as ONE undo step: what he set by hand stays,
 *               what he turned down stays turned down, values whose words are gone go.
 *   Organized   the write-up (entry.data.writeUp): the same sentences under headings. Offered
 *               only when there is one; it is rebuilt from the paragraph, never edited itself.
 *
 * As typed comes first: it is what he wrote. The choice is remembered on this computer.
 * An entry with no words shows "+ Add words".
 */
import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { HEADINGS } from '@shared/trades/reader/writeUp'
import { MAX_PARAGRAPH } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import { SpellTextArea } from '../../components/SpellInput'
import { Segmented } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { loadSpelling } from '../../lib/spelling'
import { announce } from '../../state/actions'
import { updateEntry } from '../actions'
import { planReading, receiptLine } from '../box/reading'
import { useEntry } from '../select'
import { getTrades } from '../store'

type WordsMode = 'organized' | 'typed'
const MODE_KEY = 'tn.trades.entryWords'

function rememberedMode(): WordsMode {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'organized' ? 'organized' : 'typed'
  } catch {
    return 'typed'
  }
}

function rememberMode(mode: WordsMode): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode)
  } catch {
    // Not remembered this time; nothing else depends on it.
  }
}

/** True when the write-up has sentences to show. */
const hasWriteUp = (data: EntryData): boolean => !!data.writeUp && data.writeUp.sections.some((section) => section.sentences.length > 0)

/**
 * Save edited words and read them again, as one undo step. Resolves the line that says what the
 * reading did ("Filled 2 more from your words"), or null when nothing was saved.
 */
export async function saveWords(entryId: string, typed: string): Promise<string | null> {
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  let filled = 0
  let withdrawn = 0
  let changed = false
  const ok = await updateEntry(
    entryId,
    (data) => {
      if (data.rawText === typed) return data
      const state = getTrades()
      const plan = planReading({ id: entryId, data: { ...data, rawText: typed } }, state.config, Object.values(state.entries), speller)
      filled = plan.filled.length
      withdrawn = plan.withdrawn.length
      changed = true
      return plan.data
    },
    { undoLabel: 'Edit your words' }
  )
  return ok && changed ? receiptLine(filled, withdrawn, true) : null
}

export function Words({ entryId }: { entryId: string }) {
  const entry = useEntry(entryId)
  const [mode, setMode] = useState<WordsMode>(rememberedMode)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [line, setLine] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const caret = useRef<number | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)

  const data = entry?.data ?? null
  const organized = data !== null && hasWriteUp(data)
  const shown: WordsMode = organized ? mode : 'typed'

  useEffect(() => {
    if (!editing) return
    const element = field.current
    if (!element) return
    element.focus({ preventScroll: true })
    const at = caret.current ?? element.value.length
    element.setSelectionRange(at, at)
  }, [editing])

  const finish = async (): Promise<void> => {
    setEditing(false)
    if (!data || text === data.rawText) return
    const said = await saveWords(entryId, text)
    if (said) {
      setLine(said)
      announce(said)
    }
  }
  // Esc while the words are a box leaves the box (saving them); the next Esc goes back.
  useEscape(editing, () => {
    void finish()
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }))
  })

  if (!data) return null

  const edit = (at: number | null): void => {
    caret.current = at
    setText(data.rawText)
    setLine(null)
    setEditing(true)
  }

  if (data.rawText.trim() === '' && !editing) {
    return (
      <section className="entry-words-section is-empty" aria-label="In your words">
        <button type="button" className="entry-quiet" data-testid="entry-add-words" onClick={() => edit(0)}>
          <Plus size={14} aria-hidden="true" />
          Add words
        </button>
      </section>
    )
  }

  return (
    <section className="entry-words-section" aria-labelledby={`entry-words-title-${entryId}`}>
      <div className="entry-section-head">
        <h2 className="entry-section-title" id={`entry-words-title-${entryId}`}>
          In your words
        </h2>
        {organized && !editing ? (
          <Segmented
            label="Show your words"
            value={shown}
            options={[
              { value: 'organized', label: 'Organized' },
              { value: 'typed', label: 'As typed' }
            ]}
            onChange={(next) => {
              setMode(next)
              rememberMode(next)
            }}
          />
        ) : null}
        {!editing && shown === 'typed' ? (
          <button ref={editButton} type="button" className="entry-quiet" data-testid="entry-edit-words" onClick={() => edit(null)}>
            Edit
          </button>
        ) : null}
      </div>

      {editing ? (
        <SpellTextArea
          ref={field}
          multiline
          value={text}
          className="entry-words-input"
          maxLength={MAX_PARAGRAPH}
          aria-label="Your words"
          data-testid="entry-words-input"
          onChange={(event) => setText(event.target.value)}
          onBlur={() => void finish()}
        />
      ) : shown === 'organized' && data.writeUp ? (
        <div className="entry-writeup" data-testid="entry-writeup">
          {data.writeUp.sections
            .filter((section) => section.sentences.length > 0)
            .map((section, index) => (
              <div key={index} className={`entry-writeup-part${section.heading ? '' : ' is-plain'}`}>
                {section.heading ? <h3 className="entry-writeup-heading">{HEADINGS[section.heading]}</h3> : null}
                <p className="entry-writeup-text">{section.sentences.join(' ')}</p>
              </div>
            ))}
        </div>
      ) : (
        <p
          className="entry-words"
          data-testid="entry-words"
          onClick={() => {
            // The caret goes where he clicked, unless he was choosing words to copy.
            const selection = window.getSelection()
            if (selection && !selection.isCollapsed) return
            edit(selection?.anchorNode?.nodeType === Node.TEXT_NODE ? selection.anchorOffset : null)
          }}
        >
          {data.rawText}
        </p>
      )}
      {line && !editing ? (
        <p className="entry-words-line" data-testid="entry-words-line" role="status">
          {line}
        </p>
      ) : null}
    </section>
  )
}
