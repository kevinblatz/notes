/**
 * One trading day's page (DAY.md 5.3), opened over the strip by `openDay(day)`: where a day is
 * logged. It fills <Page testId="day-page" bar={<PageBar … />}>. From the top:
 *
 *   the bar           Back, the date, ‹ › to the days before and after that have anything
 *                     (Alt+← / Alt+→ do the same)
 *   the clock line    asked once, when the journal's clock is not this computer's (5.11)
 *   the day's line    the money, large and coloured; the counts; the accounts, opening to each
 *                     account's own figure; Import trades (DayLine.tsx)
 *   the box           one writing area: his words about the day, placed on its trades (DayBox.tsx)
 *   before the open   his morning pictures and a few lines of plan (Morning.tsx)
 *   the day's chart   the chart package's <DayChart />
 *   the trades        one card each, numbered in time order (TradeCards.tsx)
 *   about the day     the words that belong to no trade, and every write-up as typed (AboutDay.tsx)
 *   the session log   that day's note, read-only, at the foot
 *
 * The keyboard starts in the box when no trade of the day has words yet. A picture pasted, or
 * snapped by the app, while the morning or the chart area has the keyboard lands there.
 * His name, when the journal has one, is said here once, quietly above the date ("Sam’s day").
 *
 * Eval | Funded (DAY.md 5.1): the page is the date's page in one calendar (`book`, the one showing
 * when it opened; the shell draws a new page when the switch flips). Its bar says which, and
 * everything on it (the trades, the plan, the box, the pictures) is that calendar's. Nothing is asked
 * for twice: where the other calendar's page of the date holds the plan, his words about the day or
 * the day's chart and this one has none, one dim line opens that page (Elsewhere.tsx).
 */
import '../../styles/trades-day.css'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent } from 'react'
import { otherBook } from '@shared/trades/book'
import type { Book, DayKey } from '@shared/trades/types'
import { IconButton } from '../../components/ui'
import { addDayShots, cameBackFrom, dismissClockQuestion, openDay, registerPictureSink, switchClock, usedCameBackFrom } from '../actions'
import { mayBeExport, takeExportDrop } from '../calendar/dropFile'
import { DayChart } from '../chart/DayChart'
import { day as dayShort, dayLong, zoneName } from '../format'
import { BookTag } from '../BookSwitch'
import { useBookDays, useBookEntries, useClockQuestion, useConfig, useDayRecord, useDayTrades, useToday } from '../select'
import { SavedState } from '../entry/EntryBar'
import { useTrades } from '../store'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'
import { AboutDay, SessionLog } from './AboutDay'
import { DayBox } from './DayBox'
import { DayLine } from './DayLine'
import { neighbourDays, toldOn, wordsOnDay } from './model'
import { Morning } from './Morning'
import { TradeCards } from './TradeCards'

export interface DayPageProps {
  day: DayKey
  /** Whose page of the date: the calendar showing when it opened. */
  book: Book
}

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

/** While the keyboard is inside one of these areas, a picture that arrives is the area's (on this page, in its calendar). */
function usePictureArea(day: DayKey, role: 'morning' | 'chart', book: Book): { onFocus: () => void; onBlur: (event: ReactFocusEvent<HTMLElement>) => void } {
  const release = useRef<(() => void) | null>(null)
  useEffect(
    () => () => {
      release.current?.()
      release.current = null
    },
    [day, book]
  )
  return {
    onFocus: () => {
      release.current ??= registerPictureSink((metas) => addDayShots(day, metas, role, book) > 0)
    },
    onBlur: (event) => {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
      // The window went behind another (he is on his chart, pressing the snapshot key): the area is still the one he was in.
      if (!document.hasFocus()) return
      release.current?.()
      release.current = null
    }
  }
}

export function DayPage({ day, book }: DayPageProps) {
  const today = useToday()
  const name = useConfig().profile.name.trim()
  const trades = useDayTrades(day, book)
  const record = useDayRecord(day, book)
  const toldElsewhere = toldOn(useDayRecord(day, otherBook(book)))
  // ‹ › and Alt+← Alt+→ walk the days of this calendar.
  const entries = useBookEntries(book)
  const days = useBookDays(book)
  const { previous, next } = useMemo(() => neighbourDays(day, entries, days), [day, entries, days])
  const morningArea = usePictureArea(day, 'morning', book)
  const chartArea = usePictureArea(day, 'chart', book)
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
          {dayShort(day, today)} <BookTag book={book} testId="day-book" />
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
          <DayLine day={day} trades={trades} />
        </header>

        <DayBox day={day} book={book} trades={trades} record={record} toldElsewhere={toldElsewhere} startHere={!wordsOnDay(trades) && !toldElsewhere && returnedFrom === null} />

        <div className="dp-area" {...morningArea}>
          <Morning day={day} book={book} record={record} />
        </div>
        <div className="dp-area" {...chartArea}>
          <DayChart day={day} />
        </div>

        <TradeCards day={day} trades={trades} record={record} />
        <AboutDay day={day} book={book} record={record} />
        <SessionLog day={day} />
      </article>
    </Page>
  )
}
