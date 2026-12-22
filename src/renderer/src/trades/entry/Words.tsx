/**
 * "What I wrote" on the trade page (DAY.md 5.4): his words on this trade exactly as typed, with
 * the key ideas marked (ui/Marked with the day reader's `marksOf`).
 *
 *   a click, or Edit    makes the words a box, the caret where he clicked. A look at the chart
 *                       leaves the box open, the words stored (keptWords.ts), as they are while
 *                       he types (lib/soon.ts). Leaving it after a
 *                       change saves the words and reads them again as ONE undo step: what he set
 *                       by hand stays, what he turned down stays turned down, values whose words
 *                       are gone go. One line then says what the reading did, with Undo.
 *   a marked word       opens a small popover: the tag, how many trades have it, wins and losses,
 *                       what they made under the lens, and "Show them" (the list, filtered).
 *
 * Going through the day (`walk`): the box is open and has the keyboard. Enter saves and goes to
 * the next trade, an empty Enter skips, Shift+Enter is a new line, Esc saves and goes back.
 *
 * A trade with no words shows one quiet line to click. No offers, no "Not sure" row.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { marksOf } from '@shared/trades/dayreader'
import { MAX_PARAGRAPH } from '@shared/trades/sanitize'
import { SpellTextArea } from '../../components/SpellInput'
import { Popover } from '../../components/ui'
import { useEscape } from '../../lib/escape'
import { leftForGood } from '../../lib/leaving'
import { useSoon } from '../../lib/soon'
import { announce } from '../../state/actions'
import { showInLog, undoEntryStep } from '../actions'
import { count, r as rText, shortTally } from '../format'
import { bookEntries, queryContextOf, useConfig, useEntry, useUnit } from '../select'
import { getTrades } from '../store'
import { Marked, markKindName, type TextMark } from '../ui/Marked'
import { Money } from '../ui/Money'
import { EDIT_LABEL, keepWords, saveWords } from './keptWords'
import { markStats, type MarkStats } from './tradeview'

/** While going through the day: what Enter and Esc do beyond saving. */
export interface WalkWords {
  /** Enter: on to the next trade. `wrote` is false when nothing was typed (a skip). */
  onNext: (wrote: boolean) => void
  /** Esc: back to the day. */
  onLeave: (wrote: boolean) => void
}

/** How far into the container's text a point of the selection is (the marks split the words into several nodes). */
function offsetIn(container: HTMLElement, node: Node, offset: number): number | null {
  if (!container.contains(node)) return null
  const range = document.createRange()
  range.selectNodeContents(container)
  range.setEnd(node, offset)
  return range.toString().length
}

export function Words({ entryId, walk }: { entryId: string; walk?: WalkWords }) {
  const entry = useEntry(entryId)
  const config = useConfig()
  const [editing, setEditing] = useState(walk !== undefined)
  const [text, setText] = useState(() => entry?.data.rawText ?? '')
  const [line, setLine] = useState<string | null>(null)
  const [pop, setPop] = useState<{ mark: TextMark; anchor: HTMLElement } | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const caret = useRef<number | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)

  const data = entry?.data ?? null
  const rawText = data?.rawText ?? ''
  // Not worked out under his fingers: the box shows none.
  const marks = useMemo(() => (editing ? [] : marksOf(rawText, config)), [editing, rawText, config])

  useEffect(() => {
    if (!editing) return
    const focus = (): void => {
      const element = field.current
      if (!element || document.activeElement === element) return
      element.focus({ preventScroll: walk === undefined })
      const at = caret.current ?? element.value.length
      element.setSelectionRange(at, at)
    }
    focus()
    if (!walk) return
    // The page that has just opened takes the keyboard for itself once: ask for it back after that.
    const frame = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  /** What he has typed since the box opened; null when nothing, and once he is done with it. */
  const typed = useRef<string | null>(null)
  /** All of `typed` is stored already (he looked at the chart), though not read. */
  const kept = useRef(false)
  /** This time in the box has its undo step. */
  const stepped = useRef(false)
  /** Words were written on this trade while this box was open (the walk counts it). */
  const wrote = useRef(false)
  /** Store what the box holds; he is still in it. Resolves false when it could not be. */
  const keep = async (): Promise<boolean> => {
    const words = typed.current
    if (words === null || kept.current || (!stepped.current && words === rawText)) return true
    kept.current = true
    if (words.trim() !== '') wrote.current = true
    const joins = stepped.current
    stepped.current = true
    const stored = await keepWords(entryId, words, joins)
    // Not stored: they are still in the box, and the next look away or Quit tries again.
    if (!stored && typed.current === words) kept.current = false
    return stored
  }
  /** He is done with the box: store what it holds and read it. */
  const save = async (say: boolean): Promise<void> => {
    soon.settled()
    const words = typed.current
    const joins = stepped.current
    typed.current = null
    kept.current = stepped.current = false
    if (words === null || (!joins && words === rawText)) return
    if (words.trim() !== '') wrote.current = true
    const { stored, line } = await saveWords(entryId, words, joins)
    if (!stored && !walk && typed.current === null) {
      // Back in the box: his words are not read until they are stored, and leaving it again tries both.
      typed.current = words
      stepped.current = true
      setText(words)
      setEditing(true)
    }
    if (line && say) {
      setLine(line)
      announce(line)
    }
  }
  // The page replaced under the box (Alt+→, the next trade): what was typed is still saved.
  useEffect(
    () => () => {
      if (typed.current === null) return
      soon.settled()
      void saveWords(entryId, typed.current, stepped.current)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entryId]
  )
  const soon = useSoon(keep)
  const finish = (): void => {
    if (!walk) setEditing(false)
    void save(!walk)
  }
  // Esc while the words are a box leaves the box (saving them); the next Esc goes back.
  // Going through the day there is no box to leave: Esc saves and goes back to the day.
  // (Armed one step after the page opens, so this Esc sits above the page's own "back".)
  const [armed, setArmed] = useState(false)
  useEffect(() => setArmed(true), [])
  useEscape(editing && armed, () => {
    if (walk) {
      void save(false)
      walk.onLeave(wrote.current)
      return
    }
    finish()
    backToButton.current = true
  })
  // Out of the box by Esc, the keyboard goes to the button that opens it again: "Edit", or the
  // quiet line of a trade with no words (and on to "Edit" once the words just saved are shown).
  const backToButton = useRef(false)
  const emptyButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!backToButton.current || editing) return
    const active = document.activeElement
    if (active && active !== document.body && active !== emptyButton.current && !active.classList.contains('trades-page')) {
      backToButton.current = false
      return
    }
    const target = editButton.current ?? emptyButton.current
    target?.focus({ preventScroll: true })
    if (editButton.current) backToButton.current = false
  })

  if (!data) return null

  const edit = (at: number | null): void => {
    caret.current = at
    typed.current = null
    setText(data.rawText)
    setLine(null)
    setEditing(true)
  }

  const box = (
    <SpellTextArea
      ref={field}
      multiline
      value={text}
      className={`entry-words-input${walk ? ' is-walk' : ''}`}
      maxLength={MAX_PARAGRAPH}
      placeholder={walk ? 'What happened on this trade? Enter saves and goes to the next one.' : 'Write about this trade'}
      aria-label="Your words on this trade"
      data-testid="entry-words-input"
      onChange={(event) => {
        typed.current = event.target.value
        kept.current = false
        setText(event.target.value)
        soon.touch()
      }}
      onBlur={(event) => {
        // He looks at the chart mid-sentence: the words are stored, the box stays open, and the
        // keyboard is still in it when he comes back.
        if (leftForGood(event)) finish()
        else void soon.now()
      }}
      onKeyDown={
        walk
          ? (event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              void save(false)
              walk.onNext(wrote.current)
            }
          : undefined
      }
    />
  )

  if (walk) {
    return (
      <section className="entry-words-section is-walk" aria-label="What I wrote" data-testid="walk-words">
        {box}
        <p className="walk-keys">Enter saves and goes on · an empty Enter skips · Shift+Enter for a new line · Esc goes back</p>
      </section>
    )
  }

  if (data.rawText.trim() === '' && !editing) {
    return (
      <section className="entry-words-section is-empty" aria-label="What I wrote">
        <button ref={emptyButton} type="button" className="entry-words-empty" data-testid="entry-add-words" onClick={() => edit(0)}>
          Write about this trade
        </button>
      </section>
    )
  }

  return (
    <section className="entry-words-section" aria-labelledby={`entry-words-title-${entryId}`}>
      <div className="entry-section-head">
        <h2 className="entry-section-title" id={`entry-words-title-${entryId}`}>
          What I wrote
        </h2>
        {!editing ? (
          <button ref={editButton} type="button" className="entry-quiet" data-testid="entry-edit-words" onClick={() => edit(null)}>
            Edit
          </button>
        ) : null}
      </div>

      {editing ? (
        box
      ) : (
        <p
          className="entry-words"
          onClick={(event) => {
            // A marked word opens its own popover; choosing words to copy is not a click either.
            if (event.target instanceof Element && event.target.closest('button')) return
            const selection = window.getSelection()
            if (selection && !selection.isCollapsed) return
            edit(selection?.anchorNode ? offsetIn(event.currentTarget, selection.anchorNode, selection.anchorOffset) : null)
          }}
        >
          <Marked text={data.rawText} marks={marks} onMark={(mark, anchor) => setPop({ mark, anchor })} testId="entry-words" />
        </p>
      )}
      {line && !editing ? (
        <p className="entry-words-line" data-testid="entry-words-line" role="status">
          {line}
          <button
            type="button"
            className="link-button"
            data-testid="entry-words-undo"
            onClick={() => {
              setLine(null)
              void undoEntryStep(entryId, EDIT_LABEL)
            }}
          >
            Undo
          </button>
        </p>
      ) : null}
      <Popover anchor={pop?.anchor ?? null} open={pop !== null} onClose={() => setPop(null)} label={pop ? markKindName(pop.mark.kind) : undefined} className="mark-pop-layer">
        {pop ? <MarkPop mark={pop.mark} /> : null}
      </Popover>
    </section>
  )
}

/** "FVG · 14 trades · 9 W 5 L · +$1,240 · Show them": what the trades with this tag made in the calendar showing, under the lens. */
function MarkPop({ mark }: { mark: TextMark }) {
  const unit = useUnit()
  // Worked out once, when the popover opens.
  const stats: MarkStats | null = useMemo(() => {
    const state = getTrades()
    return markStats(mark, bookEntries(state), state.config.ui.lens, queryContextOf(state))
  }, [mark])
  if (!stats) return null
  const tally = shortTally(stats)
  return (
    <div className="mark-pop" data-testid="mark-pop" data-dim={stats.filter.dim} data-id={mark.id ?? undefined}>
      <p className="mark-pop-name">
        <span data-testid="mark-pop-name">{stats.name}</span>
        <span className="mark-pop-kind">{markKindName(mark.kind)}</span>
      </p>
      <p className="mark-pop-line">
        <span className="num" data-testid="mark-pop-count">
          {count(stats.trades, 'trade', 'trades')}
        </span>
        {tally ? (
          <span className="num" data-testid="mark-pop-tally">
            {tally}
          </span>
        ) : null}
      </p>
      {unit === 'money' ? (
        <Money cents={stats.netCents} size="md" beforeFees={stats.beforeFees} testId="mark-pop-net" />
      ) : stats.summary.rTrades > 0 ? (
        <span className="num is-strong" data-testid="mark-pop-r">
          {rText(stats.summary.r)} over {count(stats.summary.rTrades, 'trade', 'trades')}
        </span>
      ) : null}
      <button type="button" className="link-button mark-pop-show" data-autofocus data-testid="mark-pop-show" onClick={() => showInLog([stats.filter])}>
        Show them
      </button>
    </div>
  )
}
