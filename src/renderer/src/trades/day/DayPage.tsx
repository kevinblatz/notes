/**
 * One trading day's page (DAY.md 5.3), opened over the strip by `openDay(day)`: where a day is
 * logged. It fills <Page testId="day-page" bar={<PageBar … />}>. From the top:
 *
 *   the bar           Back, whose calendar, ‹ › to the days before and after that have anything
 *                     (Alt+← / Alt+→ do the same)
 *   the clock line    asked once, when the journal's clock is not this computer's (5.11)
 *   the day's line    the date; the money, large and coloured; the counts; the accounts, opening to
 *                     each account's own figure; Import trades (DayLine.tsx)
 *   the trades        one card each, numbered in time order (TradeCards.tsx)
 *   the plan          what he wrote before the open, here or in his notes, when he did (Plan.tsx)
 *   the box           one writing area: his words about the day, placed on its trades (DayBox.tsx)
 *   the pictures      one place for them: the day's chart with every trade on it, and what else he
 *                     put on the day (chart/DayChart.tsx)
 *   about the day     the words that belong to no trade, and every write-up as typed (AboutDay.tsx)
 *   his notes         what he wrote and pictured in his notes that day, and told Q (YourNotes.tsx)
 *
 * The keyboard starts in the box when no trade of the day has words yet. A picture pasted or dropped
 * anywhere on the page, or snapped by the app while it shows, goes onto the day (actions.ts `attach`).
 * His name, when the journal has one, is said here once, quietly above the date ("Sam’s day").
 *
 * Eval | Funded (DAY.md 5.1): the page is the date's page in one calendar (`book`, the one showing
 * when it opened; the shell draws a new page when the switch flips). Its bar says which, and
 * everything on it (the trades, the plan, the box, the pictures) is that calendar's. Nothing is asked
 * for twice: where the other calendar's page of the date holds the trades, the plan, his words about the
 * day or the day's chart and this one has none, one dim line opens that page (Elsewhere.tsx).
 */
import '../../styles/trades-day.css'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { otherBook } from '@shared/trades/book'
import { addDays } from '@shared/trades/time'
import type { Book, DayKey } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { useNoteDays } from '../../q/notes/dayNotes'
import { cameBackFrom, dismissClockQuestion, openDay, switchClock, usedCameBackFrom } from '../actions'
import { mayBeExport, takeExportDrop } from '../calendar/dropFile'
import { DayChart } from '../chart/DayChart'
import { day as dayShort, dayLong, zoneName } from '../format'
import { BookTag } from '../BookSwitch'
import { useBookDays, useBookEntries, useClockQuestion, useConfig, useDayRecord, useDayTrades, useToday } from '../select'
import { SavedState } from '../entry/EntryBar'
import { useTrades } from '../store'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'
import { AboutDay } from './AboutDay'
import { DayBox } from './DayBox'
import { DayLine } from './DayLine'
import { holdsNothing, neighbourDays, planOn, takenOn, toldOn, wordsOnDay } from './model'
import { Plan } from './Plan'
import { TradeCards } from './TradeCards'
import { useDayNotes, YourNotes } from './YourNotes'

export interface DayPageProps {
  day: DayKey
  /** Whose page of the date: the calendar showing when it opened. */
  book: Book
}

/** How many days back the day before is looked for among his notes: the trades know the rest. */
const WRITTEN_BACK = 14

/** The one question about the clock (DAY.md 5.11): answered here, and then never asked again. */
function ClockLine() {
  const question = useClockQuestion()
  const [busy, setBusy] = useState(false)
  if (!question) return null
  const city = zoneName(question.computer)
  const answer = (run: () => Promise<boolean>): void => {
    setBusy(true)
    void run().finally(() => setBusy(false))
  }
  return (
    <p className="dp-clock" role="group" aria-label="The journal’s clock" data-testid="day-clock">
      <span>
        This journal runs on {zoneName(question.journal)} time. Your computer is on {city} time.
      </span>
      <span className="dp-clock-actions">
        <button type="button" className="link-button" disabled={busy} onClick={() => answer(() => switchClock(question.computer))} data-testid="day-clock-use">
          Use {city} time
        </button>
        <button type="button" className="link-button dp-quiet-link" disabled={busy} onClick={() => answer(dismissClockQuestion)} data-testid="day-clock-keep">
          Keep
        </button>
      </span>
    </p>
  )
}

export function DayPage({ day, book }: DayPageProps) {
  const today = useToday()
  const name = useConfig().profile.name.trim()
  const trades = useDayTrades(day, book)
  const record = useDayRecord(day, book)
  // This date's page in the other calendar: what is on it is not asked for here.
  const other = otherBook(book)
  const theirs = useDayRecord(day, other)
  const theirTrades = useDayTrades(day, other)
  const taken = takenOn(theirTrades)
  const toldElsewhere = toldOn(theirs)
  const notes = useDayNotes(day, trades, planOn(record) || planOn(theirs))
  // ‹ › and Alt+← Alt+→ walk the days of this calendar, and the days he only wrote on.
  const entries = useBookEntries(book)
  const days = useBookDays(book)
  const written = useNoteDays(addDays(day, -WRITTEN_BACK))
  const { previous, next } = useMemo(() => neighbourDays(day, entries, days, written.keys()), [day, entries, days, written])
  const [dropping, setDropping] = useState(false)
  // Something he wrote on this page could not be stored: said in the bar until it is (nothing is said while all is well).
  const unsaved = useTrades((s) => record !== null && s.failed[record.id] === true)

  // Back from a trade's page: the eye and the keyboard return to that trade's card, not to the top of the day.
  const returnedFrom = useRef(cameBackFrom()).current
  useEffect(() => {
    usedCameBackFrom()
    if (returnedFrom === null) return
    let showing = true
    // After the page's own frame took the keyboard (the shell does that as the page opens).
    queueMicrotask(() => {
      if (!showing) return
      const card = document.querySelector(`[data-testid="day-card"][data-entry-id="${CSS.escape(returnedFrom)}"]`)
      if (!(card instanceof HTMLElement)) return
      card.scrollIntoView({ block: 'center' })
      card.querySelector<HTMLElement>('[data-testid="day-card-open"]')?.focus({ preventScroll: true })
    })
    return () => {
      showing = false
    }
  }, [])

  // Alt+← / Alt+→: the day before and after, as on a trade's page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
      const to = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : null
      if (to === null) return
      event.preventDefault()
      openDay(to, { replace: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previous, next])

  const steps = (
    <span className="dp-steps">
      {unsaved && record ? <SavedState entryId={record.id} /> : null}
      <IconButton label={previous ? `The day before: ${dayShort(previous, today)}` : 'No earlier day'} hint="Alt+←" disabled={!previous} onClick={() => previous && openDay(previous, { replace: true })} data-testid="day-previous">
        <ChevronLeft size={16} />
      </IconButton>
      <IconButton label={next ? `The day after: ${dayShort(next, today)}` : 'No later day'} hint="Alt+→" disabled={!next} onClick={() => next && openDay(next, { replace: true })} data-testid="day-next">
        <ChevronRight size={16} />
      </IconButton>
    </span>
  )

  return (
    <Page
      testId="day-page"
      bar={
        <PageBar backLabel="Back" end={steps}>
          <BookTag book={book} testId="day-book" />
        </PageBar>
      }
    >
      <article
        className={`dp${dropping ? ' is-dropping' : ''}`}
        data-day={day}
        onDragOver={(event) => {
          if (mayBeExport(event) && !dropping) setDropping(true)
        }}
        onDragLeave={(event) => {
          if (event.target === event.currentTarget) setDropping(false)
        }}
        onDrop={(event) => {
          setDropping(false)
          takeExportDrop(event)
        }}
      >
        <ClockLine />
        <header className="dp-head">
          <div className="dp-title">
            {name !== '' ? <p className="day-kicker dp-kicker">{name}’s day</p> : null}
            <h1 className="dp-date">{dayLong(day, today)}</h1>
          </div>
          <DayLine
            day={day}
            trades={trades}
            nothing={holdsNothing(trades, record) && holdsNothing(theirTrades, theirs) && notes.known && notes.early.length + notes.rest.length === 0}
            elsewhere={taken ? { what: taken, book: other } : null}
          />
        </header>

        <TradeCards day={day} trades={trades} record={record} />
        <Plan day={day} book={book} record={record} early={notes.early} />
        <DayBox day={day} book={book} trades={trades} record={record} toldElsewhere={toldElsewhere} startHere={!wordsOnDay(trades) && !toldElsewhere && returnedFrom === null} />
        <DayChart day={day} book={book} trades={trades} record={record} />
        <AboutDay day={day} book={book} record={record} />
        <YourNotes rest={notes.rest} onTrades={notes.onTrades} />
      </article>
    </Page>
  )
}
