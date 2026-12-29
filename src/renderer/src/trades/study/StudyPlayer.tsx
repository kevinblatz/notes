/**
 * The study player (spec 6.7) over the entries `ids` (oldest first), showing the one at `index`.
 * Opened over the strip by `openStudy(ids, index)`; moving on opens it again at the next index
 * (the page is replaced, not stacked). Three steps, each one skippable:
 *
 *   1. Shown: the HTF, before and entry pictures, the context (no result), and "What I saw" and
 *      "Why I took it" from his words. The result, the later pictures and the rest are not drawn
 *      at all until the reveal, so nothing gives them away.
 *   2. "Would I take this again?" 1 Yes · 2 With a change · 3 No, then (while he tracks his rules)
 *      the rules he left unanswered: asked BEFORE the reveal, so a win cannot flatter them.
 *   3. Space reveals the result, the later pictures and the rest of his words, with the full fact
 *      sheet; one lesson line can be added and ★ marks a model example.
 *
 * Every answer is stored the moment it is given, each as one small `updateEntry`. Moving on
 * (→ or Next) stores `review.lookedAt`; ← goes back without it. After the last one the page says
 * so calmly and leads back to Study. An entry missing something (no pictures, no result, no
 * words) is shown with what it has.
 */
import '../../styles/trades-study.css'
import { ArrowRight, Star } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { setByHand } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry } from '@shared/trades/reader/read'
import { MAX_CAPTION } from '@shared/trades/sanitize'
import type { Entry, JournalConfig, Review, RuleAnswer, Shot } from '@shared/trades/types'
import { useSoon } from '../../lib/soon'
import { openImagePreview } from '../../state/actions'
import { appNow } from '../../state/store'
import { backPage, openStudy, updateEntry } from '../actions'
import { EntryChart, useDrawnOn } from '../chart/TradeChart'
import { oneLine } from '../entry/model'
import { FactSheet } from '../facts/FactSheet'
import { useConfig, useEntry, useShowRules, useToday } from '../select'
import { getTrades } from '../store'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'
import { ShotImage } from '../ui/ShotImage'
import { arrowsAreOwn, usePageKeys } from './keys'
import { captionsBeforeReveal, contextOf, picturesOf, unansweredRules, wordsOf, type SentenceFields, type WordsPart } from './model'
import { ResultLine } from './ResultLine'
import { studyTitle } from './session'

export interface StudyPlayerProps {
  ids: string[]
  index: number
}

const TAKE_AGAIN: ReadonlyArray<{ value: NonNullable<Review['takeAgain']>; key: string; label: string }> = [
  { value: 'yes', key: '1', label: 'Yes' },
  { value: 'change', key: '2', label: 'With a change' },
  { value: 'no', key: '3', label: 'No' }
]

const ANSWERS: ReadonlyArray<{ value: RuleAnswer; label: string }> = [
  { value: 'followed', label: 'Followed' },
  { value: 'broken', label: 'Not this time' },
  { value: 'na', label: 'Did not apply' }
]

const ROLE_NAMES: Record<Shot['role'], string> = { htf: 'HTF', before: 'Before', entry: 'Entry', exit: 'Exit', after: 'After', morning: 'Before the open', chart: 'The day’s chart' }

/** The reader's fields in one sentence, read with his lists (nothing is filled: this only looks). */
function sentenceFields(config: JournalConfig, loggedAt: number): SentenceFields {
  const context = readerContext(config, [], loggedAt, null)
  return (sentence) => readEntry(sentence, context).suggestions.map((suggestion) => suggestion.field)
}

/**
 * One small change to the review, stored at once. Each answer is its own step of the journal's
 * undo (`label`), so Ctrl+Z on an earlier change never takes his study answers back with it; the
 * lesson line joins its own step while he edits it (`join`), as a caption does.
 */
function setReview(id: string, patch: Partial<Review>, label?: string, join = false): Promise<boolean> {
  return updateEntry(
    id,
    (data) => {
      const same = (Object.keys(patch) as Array<keyof Review>).every((key) => data.review[key] === patch[key])
      return same ? data : { ...data, review: { ...data.review, ...patch } }
    },
    { ...(label ? { undoLabel: label, joinUndo: join } : {}), hold: true }
  )
}

function answerRule(id: string, ruleId: string, answer: RuleAnswer): void {
  void updateEntry(
    id,
    (data) => {
      const rule = data.rules.find((item) => item.ruleId === ruleId)
      if (!rule || rule.answer === answer) return data
      return setByHand(data, 'rules', data.rules.map((item) => (item.ruleId === ruleId ? { ...item, answer } : item)), getTrades().config)
    },
    { undoLabel: 'Rule answer', hold: true }
  )
}

/** ‹ › or Next pressed: the new page puts the keyboard back on the same kind of button, so Enter can go on. */
let stepButton: 'Previous' | 'Next' | null = null

export function StudyPlayer({ ids, index }: StudyPlayerProps) {
  const [finished, setFinished] = useState<number | null>(null)
  const done = finished === index
  const id = ids[index] ?? ''
  const entry = useEntry(id)
  const lesson = useRef<() => void>(() => undefined)

  const moveOn = (button: 'Next' | null = null): void => {
    lesson.current()
    if (getTrades().entries[id]) void setReview(id, { lookedAt: appNow() })
    stepButton = button
    if (index < ids.length - 1) openStudy(ids, index + 1)
    else setFinished(index)
  }
  const goBack = index > 0 ? () => openStudy(ids, index - 1) : null

  return (
    <Page
      testId="study-player"
      className="study-page"
      bar={
        <PageBar
          backLabel="Study"
          position={{
            index,
            total: ids.length,
            onPrevious: done ? () => setFinished(null) : goBack,
            onNext: done ? null : () => moveOn('Next')
          }}
        >
          {studyTitle()}
        </PageBar>
      }
    >
      {done ? (
        <TheEnd />
      ) : entry ? (
        <StudyCard key={id} entry={entry} onNext={() => moveOn()} onPrevious={goBack} last={index === ids.length - 1} keepLesson={lesson} />
      ) : (
        <Gone onNext={() => moveOn()} />
      )}
    </Page>
  )
}

/** After the last one: a calm line and the way back. */
function TheEnd() {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus({ preventScroll: true }), [])
  return (
    <div className="study-end" data-testid="study-end">
      <p>That was the last one.</p>
      <button ref={back} type="button" className="ghost-button" onClick={backPage}>
        Back to Study
      </button>
    </div>
  )
}

/** Trashed since the player opened: said plainly, and the player goes on. */
function Gone({ onNext }: { onNext: () => void }) {
  return (
    <div className="study-end">
      <p>This one is no longer in the journal.</p>
      <button type="button" className="ghost-button" onClick={onNext}>
        Next
      </button>
    </div>
  )
}

interface StudyCardProps {
  entry: Entry
  onNext: () => void
  onPrevious: (() => void) | null
  last: boolean
  /** Set to a function that stores the lesson line as typed (moving on calls it first). */
  keepLesson: { current: () => void }
}

function StudyCard({ entry, onNext, onPrevious, last, keepLesson }: StudyCardProps) {
  const config = useConfig()
  const today = useToday()
  const root = useRef<HTMLDivElement>(null)
  const [revealed, setRevealed] = useState(false)
  // Asked as the entry was when it came up: a rule answered here stays in its row until he moves on.
  const [asked] = useState(() => unansweredRules(entry.data))
  // His answer from an earlier look waits for the reveal (spec 6.7: he judges it fresh); one given now replaces it.
  const [earlier] = useState(() => entry.data.review.takeAgain)
  const [answered, setAnswered] = useState(false)
  const data = entry.data
  const fields = useMemo(() => sentenceFields(config, data.loggedAt), [config, data.loggedAt])
  const pictures = useMemo(() => picturesOf(data), [data])
  const drawn = useDrawnOn(entry.id)
  const words = useMemo(() => wordsOf(data, fields), [data, fields])
  // A caption on a picture shown first can tell how it went: it waits for the reveal too.
  const firstShown = useMemo(() => (revealed ? pictures.first : captionsBeforeReveal(pictures.first, fields)), [revealed, pictures, fields])
  const context = useMemo(() => contextOf(data, config, today), [data, config, today])
  // His rules are asked only while he tracks them (Journal setup), as everywhere else.
  const showRules = useShowRules()
  const rulesAsked = showRules ? data.rules.filter((rule) => asked.includes(rule.ruleId)) : []

  // A new trade came up: the keyboard stays on the page (or on the button that moved it), never lost to the window.
  useEffect(() => {
    const layer = root.current?.closest<HTMLElement>('.trades-page')
    const button = stepButton
    stepButton = null
    if (!layer || !(document.activeElement === null || document.activeElement === document.body)) return
    const same = button ? layer.querySelector<HTMLButtonElement>(`.page-position button[aria-label="${button}"]:not(:disabled)`) : null
    ;(same ?? layer).focus({ preventScroll: true })
  }, [])

  const takeAgain = (value: NonNullable<Review['takeAgain']>): void => {
    setAnswered(true)
    void setReview(entry.id, { takeAgain: value }, 'Study answer')
  }
  const chosen = answered ? data.review.takeAgain : null
  const lastTime = revealed && !answered ? TAKE_AGAIN.find((option) => option.value === earlier) : undefined

  // The trade on the day's chart: up to the entry until the reveal, the whole trade after. Drawn on
  // the candles the app kept it comes after the pictures he made himself.
  const chart = (
    <figure className="study-drawn" data-testid="study-chart" data-view={revealed ? 'trade' : 'before'}>
      <EntryChart key={revealed ? 'trade' : 'before'} entryId={entry.id} view={revealed ? 'trade' : 'before'} />
    </figure>
  )

  const reveal = (): void => {
    setRevealed(true)
    // The keyboard goes to what was just shown, so Tab carries on from there.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-testid="study-revealed"]')?.focus({ preventScroll: true }))
  }

  usePageKeys(root, (event) => {
    if (event.shiftKey) return false
    const choice = TAKE_AGAIN.find((option) => option.key === event.key)
    if (choice) {
      takeAgain(choice.value)
      return true
    }
    if (event.key === ' ' && !revealed) {
      // A focused button keeps its own Space.
      if (event.target instanceof Element && event.target.closest('button, [role="radio"], [role="tab"], a')) return false
      reveal()
      return true
    }
    if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !arrowsAreOwn(event.target)) {
      if (event.key === 'ArrowRight') onNext()
      else onPrevious?.()
      return event.key === 'ArrowRight' || onPrevious !== null
    }
    return false
  })

  return (
    <div ref={root} className="study-card" data-entry={entry.id} data-revealed={revealed}>
      <p className="study-context" data-testid="study-context">
        <span className="study-context-facts">{context.join(' · ')}</span>
        {revealed ? null : <span className="study-hidden">result hidden</span>}
      </p>

      {drawn === 'his' ? chart : null}
      <Pictures shots={firstShown} testId="study-pictures" />
      {drawn === 'feed' ? chart : null}
      <Words parts={words.first} testId="study-words" />
      {words.first.length === 0 && words.later.length > 0 && !revealed ? <p className="study-quiet">Your words about this one come with the result.</p> : null}

      <section className="study-ask" aria-label="Before the result">
        <div className="study-question" role="radiogroup" aria-labelledby={`study-again-${entry.id}`} data-testid="study-take-again">
          <span className="study-question-text" id={`study-again-${entry.id}`}>
            Would I take this again?
          </span>
          <span className="study-options">
            {TAKE_AGAIN.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={chosen === option.value}
                className="study-option"
                data-value={option.value}
                onClick={() => takeAgain(option.value)}
              >
                <kbd>{option.key}</kbd>
                {option.label}
              </button>
            ))}
          </span>
          {lastTime ? (
            <span className="study-last-time" data-testid="study-last-time">
              Last time: {lastTime.label}
            </span>
          ) : null}
        </div>
        {rulesAsked.length > 0 ? (
          <ul className="study-rules" aria-label="Rules not answered yet" data-testid="study-rules">
            {rulesAsked.map((rule) => (
              <li key={rule.ruleId} className="study-rule" data-rule={rule.ruleId}>
                <span className="study-rule-text" id={`study-rule-${entry.id}-${rule.ruleId}`}>
                  {rule.text}
                </span>
                <span className="study-options is-small" role="radiogroup" aria-labelledby={`study-rule-${entry.id}-${rule.ruleId}`}>
                  {ANSWERS.map((answer) => (
                    <button
                      key={answer.value}
                      type="button"
                      role="radio"
                      aria-checked={rule.answer === answer.value}
                      className="study-option"
                      data-value={answer.value}
                      onClick={() => answerRule(entry.id, rule.ruleId, answer.value)}
                    >
                      {answer.label}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {revealed ? (
        <Revealed entry={entry} later={pictures.later} words={words.later} keepLesson={keepLesson} />
      ) : (
        <div className="study-reveal-row">
          <button type="button" className="primary-button study-reveal" data-testid="study-reveal" onClick={reveal}>
            Show the result
            <kbd>Space</kbd>
          </button>
          <span className="study-quiet">Nothing here is required.</span>
        </div>
      )}

      <div className="study-foot">
        <button type="button" className="ghost-button study-next" data-testid="study-next" onClick={onNext}>
          {last ? 'Finish' : 'Next'}
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

function Revealed({ entry, later, words, keepLesson }: { entry: Entry; later: Shot[]; words: WordsPart[]; keepLesson: StudyCardProps['keepLesson'] }) {
  const data = entry.data
  const field = useRef<HTMLInputElement>(null)
  /** What was typed and is not with the entry yet; null when all of it is. */
  const typed = useRef<string | null>(null)
  const store = async (): Promise<boolean> => {
    const lesson = typed.current
    typed.current = null
    return lesson === null ? true : setReview(entry.id, { lesson: oneLine(lesson).slice(0, MAX_CAPTION) }, 'Lesson', true)
  }
  const soon = useSoon(store)
  const keep = (): void => void soon.now()
  keepLesson.current = keep
  // Changed behind the field (Ctrl+Z took it back): the field shows what is stored, so leaving it never writes the old line again.
  useEffect(() => {
    const input = field.current
    if (input && typed.current === null && oneLine(input.value) !== data.review.lesson) input.value = data.review.lesson
  }, [data.review.lesson])
  useEffect(
    () => () => {
      keepLesson.current = () => undefined
    },
    [keepLesson]
  )
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      keep()
    }
  }
  return (
    <section className="study-revealed" data-testid="study-revealed" tabIndex={-1} aria-label="The result">
      <ResultLine entry={entry} testId="study-result" />
      <Pictures shots={later} testId="study-later-pictures" />
      <Words parts={words} testId="study-later-words" />
      <FactSheet entryId={entry.id} mode="compare" />
      <div className="study-after">
        <input
          ref={field}
          className="study-lesson"
          type="text"
          data-testid="study-lesson"
          defaultValue={data.review.lesson}
          placeholder="One lesson from this one (optional)"
          aria-label="One lesson from this one"
          maxLength={MAX_CAPTION}
          spellCheck
          onInput={(event) => {
            typed.current = event.currentTarget.value
            soon.touch()
          }}
          onBlur={keep}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className={`ghost-button study-model${data.review.model ? ' is-on' : ''}`}
          data-testid="study-model"
          aria-pressed={data.review.model}
          onClick={() => void setReview(entry.id, { model: !data.review.model }, 'Model example')}
          title="A model example of its setup"
        >
          <Star size={15} aria-hidden="true" fill={data.review.model ? 'currentColor' : 'none'} />
          Model example
        </button>
      </div>
    </section>
  )
}

function Words({ parts, testId }: { parts: WordsPart[]; testId: string }) {
  if (parts.length === 0) return null
  return (
    <div className="study-words" data-testid={testId}>
      {parts.map((part, index) => (
        <div key={index} className={`study-words-part${part.label ? '' : ' is-plain'}`}>
          {part.label ? <h3 className="study-words-heading">{part.label}</h3> : null}
          <p className="study-words-text">{part.text}</p>
        </div>
      ))}
    </div>
  )
}

/** Pictures with their roles as tabs (← → step through them); a click zooms. Nothing when there are none. */
function Pictures({ shots, testId }: { shots: Shot[]; testId: string }) {
  const [at, setAt] = useState(0)
  const tabs = useRef<HTMLDivElement>(null)
  if (shots.length === 0) return null
  const index = Math.min(at, shots.length - 1)
  const shot = shots[index]!
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + shots.length) % shots.length
    setAt(next)
    tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }
  return (
    <figure className="study-pictures" data-testid={testId}>
      <ShotImage key={shot.id} shot={shot} variant="full" className="study-shot" onOpen={() => openImagePreview(shot.attachmentId, shot.caption)} />
      {shots.length > 1 ? (
        <div ref={tabs} className="study-shot-tabs" role="tablist" aria-label="Pictures" onKeyDown={onKeyDown}>
          {shots.map((each, at2) => (
            <button key={each.id} type="button" role="tab" aria-selected={at2 === index} tabIndex={at2 === index ? 0 : -1} className="study-shot-tab" onClick={() => setAt(at2)}>
              {ROLE_NAMES[each.role]}
            </button>
          ))}
        </div>
      ) : null}
      {shot.caption ? <figcaption className="study-caption">{shot.caption}</figcaption> : null}
    </figure>
  )
}

