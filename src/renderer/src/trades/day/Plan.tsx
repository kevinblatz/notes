/**
 * The plan for the day (DAY.md 5.3.3), `dayNotes.morning` on the day's own record. It stands on the
 * page when it holds something. When it does not and this date's page in the other calendar has his
 * plan, one dim line opens that. With no plan typed on either, what he wrote in his notes before the
 * open stands in its place (`early`, YourNotes.tsx): he made his plan there. With none of these, it is
 * one quiet line on the day itself until 8:30 AM Chicago; after that there is no plan left to make, and
 * the page does not ask for one.
 */
import { useEffect, useRef, useState } from 'react'
import { ctMoment } from '@shared/bias/clock'
import { otherBook } from '@shared/trades/book'
import { emptyDayNotes } from '@shared/trades/sanitize'
import type { Book, DayKey, Entry } from '@shared/trades/types'
import type { DayItem } from '../../q/notes/dayNotes'
import { appNow } from '../../state/store'
import { updateDay } from '../actions'
import { useDayRecord, useToday } from '../select'
import { Elsewhere } from './Elsewhere'
import { planOn } from './model'
import { useSavedField } from './useSavedField'
import { NoteRows, OPEN_MIN } from './YourNotes'

/** Whether this is today, before 8:30 AM Chicago; it turns by itself while the page is open. */
function useBeforeOpen(day: DayKey): boolean {
  const left = day === useToday() ? ctMoment(day, OPEN_MIN) - appNow() : 0
  const [, turn] = useState(0)
  useEffect(() => {
    if (!(left > 0)) return
    const timer = setTimeout(() => turn((n) => n + 1), left + 50)
    return () => clearTimeout(timer)
  })
  return left > 0
}

/** `book`: whose page of the date (DayPage's own), so the plan always lands in that calendar, also when saved as the page closes. */
export function Plan({ day, book, record, early }: { day: DayKey; book: Book; record: Entry | null; early: readonly DayItem[] }) {
  const plan = record?.data.dayNotes?.morning ?? ''
  const beforeOpen = useBeforeOpen(day)
  const { field, inside } = useSavedField(plan, (text) => updateDay(day, (data) => ({ ...data, dayNotes: { ...(data.dayNotes ?? emptyDayNotes()), morning: text } }), { undoLabel: 'The plan', joinUndo: true, book, hold: true }))
  // The heading comes and goes when he is out of the plan, never while he types in it.
  const empty = plan.trim() === ''
  const asEntered = useRef(empty)
  if (!inside) asEntered.current = empty
  const there = planOn(useDayRecord(day, otherBook(book)))
  if (empty && !inside && there) return <Elsewhere day={day} book={otherBook(book)} what="Your plan is" testId="day-plan-elsewhere" />
  if (empty && !inside && early.length > 0)
    return (
      <section className="dp-plan-area" aria-label="Before the open" data-testid="day-early">
        <h2 className="dp-h">Before the open</h2>
        <NoteRows items={early} />
      </section>
    )
  if (empty && !beforeOpen && !inside) return null
  return (
    <section className="dp-plan-area" aria-label="Plan" data-testid="day-morning">
      {asEntered.current ? null : <h2 className="dp-h">Plan</h2>}
      <textarea {...field} className="dp-words-input dp-plan" rows={1} placeholder="Plan" aria-label="The plan before the open" spellCheck={false} data-testid="day-plan" />
    </section>
  )
}
