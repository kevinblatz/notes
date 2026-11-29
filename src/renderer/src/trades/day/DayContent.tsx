/**
 * What one trading day holds (spec 6.5), drawn the same in the day page and, narrower, in the
 * Calendar's day pane beside the grid:
 *
 *   the facts         entries, W L BE, net in scope, plan, the states he named
 *   the entries       each opens its entry page
 *   the pictures      every picture of the day's entries (click to zoom)
 *   the session log   that day's note, read-only, with "Open the note"
 *   Review this day   behind a button, three optional prompts, good first on purpose
 *
 * The day's entries are the Calendar's: the lens's accounts and filters, not its period.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Chip } from '../ui/Chip'
import { realStartMin, labelOf, netOf, tradeR, type QueryContext } from '@shared/trades/query'
import type { DayKey, Entry } from '@shared/trades/types'
import { api } from '../../lib/api'
import { useEscape } from '../../lib/escape'
import { NoteContent } from '../../components/NoteContent'
import { announce, openImagePreview, openNote, toast } from '../../state/actions'
import { openEntry } from '../actions'
import { clock, count, result, type Unit } from '../format'
import { useQueryContext, useScopeEntries, useUnit } from '../select'
import { dayOf, entriesByCell, dayValue, type CalendarDay } from '../calendar/month'
import { Mark, markName } from '../ui/Mark'
import { Num } from '../ui/Num'
import { SectionRow } from '../ui/SectionRow'
import { ShotImage } from '../ui/ShotImage'
import { hasWords, reviewOf, REVIEW_PROMPTS, withoutReview, type ReviewAnswers } from './review'
import { useSessionLog } from '../sessionLogs'
import { saveReview } from './sessionLogs'

/** The day's cell as the Calendar works it out, for the day and the scope showing. */
export function useDay(day: DayKey): CalendarDay {
  const entries = useScopeEntries()
  const ctx = useQueryContext()
  return useMemo(() => dayOf(day, entriesByCell(entries).get(day) ?? [], ctx), [day, entries, ctx])
}

/** "2 entries · 1W 1L 1BE": the counts, which are facts and always show. */
export function dayCounts(cell: CalendarDay): string {
  const { summary } = cell
  const parts = [count(cell.entries.length, 'entry', 'entries')]
  if (summary.wins + summary.losses + summary.breakevens > 0) parts.push(`${summary.wins}W ${summary.losses}L${summary.breakevens > 0 ? ` ${summary.breakevens}BE` : ''}`)
  return parts.join(' · ')
}

/** The day's figure in the lens's unit: "+$1,880", "+2.6R"; null when it has none. */
export function dayFigure(cell: CalendarDay, unit: Unit): string | null {
  const value = dayValue(cell.summary, unit)
  if (value === null) return null
  return result(unit === 'money' ? { cents: value, known: true } : null, unit === 'r' ? value : null, unit)
}

function planLine(cell: CalendarDay): string | null {
  const answered = cell.plan.filter((dot) => dot !== 'none').length
  if (answered === 0) return null
  const followed = cell.plan.filter((dot) => dot === 'followed').length
  return `${followed} of ${answered} on plan`
}

/** The states he named that day, each once, in the order they first came. */
function statesOf(entries: readonly Entry[], ctx: QueryContext): Array<{ id: string; label: string }> {
  const seen = new Map<string, string>()
  for (const entry of entries) for (const state of entry.data.states) if (!seen.has(state.id)) seen.set(state.id, labelOf('state', state.id, ctx))
  return [...seen].map(([id, label]) => ({ id, label }))
}

function DayFacts({ cell, unit }: { cell: CalendarDay; unit: Unit }) {
  const ctx = useQueryContext()
  const states = statesOf(cell.entries, ctx)
  const figure = dayFigure(cell, unit)
  const plan = planLine(cell)
  return (
    <div className="day-facts" data-testid="day-facts">
      <SectionRow label="Entries">
        <span data-testid="day-counts">{dayCounts(cell)}</span>
      </SectionRow>
      <SectionRow label={unit === 'r' ? 'R' : 'Net'} empty={figure === null}>
        <Num strong>{figure}</Num>
        {unit === 'money' && cell.summary.accountResults > 0 ? <span className="day-quiet">{count(cell.summary.accountResults, 'account result', 'account results')}</span> : null}
        {unit === 'money' && cell.summary.beforeFees ? <span className="day-quiet">some before fees</span> : null}
      </SectionRow>
      <SectionRow label="Plan" empty={plan === null}>
        {plan}
      </SectionRow>
      <SectionRow label="Mind" empty={states.length === 0}>
        <span className="day-chips">
          {states.map((state) => (
            <Chip key={state.id}>{state.label}</Chip>
          ))}
        </span>
      </SectionRow>
    </div>
  )
}

/** One line per entry: time, market, setup, its mark and result. Opens its page. */
function DayEntries({ cell, unit }: { cell: CalendarDay; unit: Unit }) {
  const ctx = useQueryContext()
  const band = ctx.config.profile.breakevenBandR100
  if (cell.entries.length === 0) return <p className="day-quiet day-none">Nothing logged this day.</p>
  return (
    <ul className="day-entries" aria-label="Entries this day">
      {cell.entries.map((entry, index) => {
        const data = entry.data
        const start = realStartMin(data)
        const market = [data.instrument, data.direction === 'long' ? '↑' : data.direction === 'short' ? '↓' : null].filter(Boolean).join(' ')
        const name = data.setup !== null ? labelOf('setup', data.setup, ctx) : data.kind === 'run' ? 'Run of trades' : firstLine(data.rawText)
        const figure = data.missed ? null : result(netOf(entry, ctx), tradeR(entry), unit)
        const mark = cell.marks[index]!.mark
        return (
          <li key={entry.id}>
            <button type="button" className="day-entry" onClick={() => openEntry(entry.id)} data-testid="day-entry" data-entry-id={entry.id}>
              <span className="day-entry-time num">{start !== null ? clock(start) : ''}</span>
              <span className="day-entry-market">{market}</span>
              <span className="day-entry-name">
                {name}
                {data.missed ? <span className="day-quiet"> · not taken</span> : null}
              </span>
              <span className="day-entry-result">
                <Mark mark={mark} run={data.kind === 'run'} label={data.missed ? 'Not taken' : markName(mark)} />
                <Num strong>{figure}</Num>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function firstLine(text: string): string {
  const line = text.trim().split(/\n/)[0] ?? ''
  return line.length > 80 ? `${line.slice(0, 80).trimEnd()}…` : line
}

function DayPictures({ cell }: { cell: CalendarDay }) {
  const shots = cell.entries.flatMap((entry) => entry.data.shots)
  if (shots.length === 0) return null
  return (
    <section className="day-section" aria-label="Pictures">
      <h2 className="day-section-title">Pictures</h2>
      <div className="day-shots">
        {shots.map((shot) => (
          <ShotImage key={shot.id} shot={shot} onOpen={() => openImagePreview(shot.attachmentId, shot.caption)} className="day-shot" />
        ))}
      </div>
    </section>
  )
}

const ignoreTask = (): void => undefined

function SessionLog({ day }: { day: DayKey }) {
  const note = useSessionLog(day)
  const shown = useMemo(() => (note ? withoutReview(note.content) : null), [note])
  return (
    <section className="day-section" aria-label="Session log" data-testid="day-session-log">
      <div className="day-section-head">
        <h2 className="day-section-title">Session log</h2>
        {note ? (
          <button type="button" className="link-button" onClick={() => openNote(note.id)} data-testid="day-open-note">
            Open the note
          </button>
        ) : null}
      </div>
      {note && shown && hasWords(shown) ? (
        <div className="day-log">
          <NoteContent doc={shown} onToggleTask={ignoreTask} onOpenLink={(href) => void api.openExternal(href)} onOpenImage={openImagePreview} />
        </div>
      ) : (
        <p className="day-quiet">{!note ? 'No session log this day.' : reviewOf(note.content) ? 'Nothing else in it yet.' : 'Nothing written in it yet.'}</p>
      )}
    </section>
  )
}

/** "Review this day": waits behind its button; saved under "Review" in the day's session log. */
function DayReview({ day }: { day: DayKey }) {
  const note = useSessionLog(day)
  const stored = useMemo(() => (note ? reviewOf(note.content) : null), [note])
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  const close = (): void => {
    returnFocus.current = true
    setOpen(false)
  }
  // Back to the button that opened it, which is there again once the form has gone.
  useEffect(() => {
    if (open || !returnFocus.current) return
    returnFocus.current = false
    opener.current?.focus()
  }, [open])
  useEscape(open && !saving, close)

  const save = async (): Promise<void> => {
    const fields = Array.from(form.current?.querySelectorAll('textarea') ?? [])
    const answers = REVIEW_PROMPTS.map((_, index) => fields[index]?.value ?? '') as ReviewAnswers
    setSaving(true)
    try {
      await saveReview(day, answers)
      announce('Review saved in the session log.')
      setSaving(false)
      close()
    } catch {
      setSaving(false)
      toast('The review could not be saved. Your words are still here.', { kind: 'error' })
    }
  }

  const answered = stored ? stored.some((answer) => answer !== '') : false
  return (
    <section className="day-section day-review" aria-label="Review" data-testid="day-review">
      {answered && !open ? (
        <>
          <div className="day-section-head">
            <h2 className="day-section-title">Review</h2>
          </div>
          <dl className="day-review-answers" data-testid="day-review-answers">
            {REVIEW_PROMPTS.map((prompt, index) =>
              stored![index] ? (
                <div key={prompt}>
                  <dt>{prompt}</dt>
                  <dd>{stored![index]}</dd>
                </div>
              ) : null
            )}
          </dl>
        </>
      ) : null}
      {open ? (
        <form
          ref={form}
          className="day-review-form"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
          data-testid="day-review-form"
        >
          <h2 className="day-section-title">Review this day</h2>
          {REVIEW_PROMPTS.map((prompt, index) => (
            <label key={prompt} className="day-review-field">
              <span>{prompt}</span>
              <textarea
                rows={2}
                defaultValue={stored?.[index] ?? ''}
                autoFocus={index === 0}
                spellCheck
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.ctrlKey) {
                    event.preventDefault()
                    void save()
                  }
                }}
                data-testid={`day-review-${index + 1}`}
              />
            </label>
          ))}
          <p className="day-quiet">Each one is optional. Saved under “Review” in this day’s session log.</p>
          <div className="day-review-actions">
            <button type="button" className="ghost-button" onClick={close} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={saving} data-testid="day-review-save">
              Save
            </button>
          </div>
        </form>
      ) : (
        <button ref={opener} type="button" className="ghost-button day-review-open" onClick={() => setOpen(true)} aria-expanded={false} data-testid="day-review-open">
          {answered ? 'Change the review' : 'Review this day'}
        </button>
      )}
    </section>
  )
}

export interface DayContentProps {
  day: DayKey
}

/** The day's facts, entries, pictures, session log and review. */
export function DayContent({ day }: DayContentProps) {
  const cell = useDay(day)
  const unit = useUnit()
  return (
    <div className="day-content">
      <DayFacts cell={cell} unit={unit} />
      <section className="day-section" aria-label="Entries">
        <DayEntries cell={cell} unit={unit} />
      </section>
      <DayPictures cell={cell} />
      <SessionLog day={day} />
      <DayReview day={day} />
    </div>
  )
}

