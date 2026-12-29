/**
 * The Calendar, where the Trades tab opens (DAY.md 5.2): a month of days, each with what it
 * made. Monday to Friday and a week column, one month at a time, over `useScopeEntries()` (the
 * lens without its period: it follows the accounts and filters and pages by month itself). The
 * root carries data-testid="calendar". It is unmounted whenever it is not showing.
 *
 *   the month's line   its name, ‹ ›, Today, and what the month made: the money, large and
 *                      coloured, then "38 trades · 61% won"
 *                      A month whose trades his accounts or filters hide says that, with the way out
 *   a cell             the date; the day's money, large and coloured; "11 trades · 6 W 4 L"; a
 *                      star when a trade of the day is starred. The wash behind follows the amount.
 *                      A day with no trade that he wrote on says so in one dim word: "No trades" when
 *                      he wrote that he took none, else "Notes". Today with no trade says "Log today".
 *   the week           that week's money and trades; under the one he is in, a line when he let two
 *                      setups or more go in it (q/findings/WeekLine.tsx)
 *   a click, Enter     opens the day's page (day/DayPage.tsx)
 *   a .csv dropped     starts the import
 *
 * Every figure is query.ts `summarize` over the cell's entries (calendar/month.ts): nothing is
 * added up here. With the lens on R the same places show R and no dollar figure. The plan (the
 * tint switch, the plan wash) is shown only when he switched "Track my rules" on.
 *
 * Keyboard: the grid is one Tab stop. ← → move a weekday, ↑ ↓ a week, PageUp / PageDown a month,
 * Home / End the week's ends, Enter or Space opens the day. ‹ › and Today page by month.
 */
import '../../styles/trades-day.css'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Fragment, lazy, Suspense, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { QueryContext, Summary } from '@shared/trades/query'
import { addDays, mondayOf, monthKey, weekdayOf } from '@shared/trades/time'
import type { DayKey, Entry } from '@shared/trades/types'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { IconButton, Segmented } from '../../components/ui'
import { announce } from '../../state/actions'
import { useNoteDays } from '../../q/notes/dayNotes'
import { clearFilters, openDay, setCalendarTint, setLens } from '../actions'
import { day as dayLabel, daySaid, figureText, money, month as monthLabel, rShare, scopeLabel, shortTally, tallyOf, tradesLine, tradesParts, tradesShort, type Unit } from '../format'
import { useAllEntries, useBookDays, useBookEntries, useConfig, useQueryContext, useScopeEntries, useShowRules, useToday, useUnit } from '../select'
import { percent } from '../stats/figures'
import { Star } from '../ui/Star'
import { mayBeExport, takeExportDrop } from './dropFile'
import { SummaryFigure } from './Figure'
import { addMonths, dayOf, dayToOpen, dayValue, entriesByCell, hasStar, hiddenBy, monthOf, monthSummary, moneyStep, moveDay, planStep, startDayOf, tintCap, winShare, wroteWord, type CalendarDay, type CalendarWeek } from './month'

/** What Q counts under the week he is in: no part of the start, and the calendar is whole without it. */
const WeekLine = lazy(async () => {
  await new Promise((resolve) => requestIdleCallback(resolve, { timeout: 2000 }))
  return { default: (await import('../../q/findings/WeekLine')).WeekLine }
})

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** What a cell is read out as: the same facts it shows, in one sentence. */
function cellName(cell: CalendarDay, wrote: Wrote, unit: Unit, starred: boolean, today: DayKey): string {
  const parts = [dayLabel(cell.day, today)]
  if (cell.entries.length === 0) parts.push(wrote === null ? (cell.day === today ? 'nothing yet, log today' : 'nothing logged') : `${wrote.toLowerCase()}${logs(cell, wrote, today) ? ', log today' : ''}`)
  else {
    parts.push(daySaid(tallyOf(cell.summary, unit)))
    const figure = figureText(cell.summary, unit)
    if (figure) parts.push(figure)
  }
  if (starred) parts.push('has a starred trade')
  return parts.join(', ')
}

/** The exact money as a tooltip, where a narrow month may round it to whole dollars. */
function exactTitle(summary: Summary, unit: Unit): string | undefined {
  return unit === 'money' && summary.netEntries > 0 && summary.net % 100 !== 0 ? (money(summary.net) ?? undefined) : undefined
}

/**
 * The words under a day's figure: "2 W 1 L" says how many there were too, so nothing is said
 * twice; one trade is "1 trade" (its colour and its money say how it went). With the lens on R, a
 * day where only some trades have one says so first.
 */
function cellWords(summary: Summary, unit: Unit): string[] {
  const tally = shortTally(summary)
  const words = summary.trades === 1 || tally === '' ? tradesShort(summary) : tally
  const share = unit === 'r' ? rShare(summary) : null
  return share === null ? [words] : [share.replace(' trades', ''), words]
}

type Wrote = ReturnType<typeof wroteWord>

/** Today asks for its trades while it has none, unless he wrote that he took none. */
const logs = (cell: CalendarDay, wrote: Wrote, today: DayKey): boolean => cell.day === today && cell.entries.length === 0 && wrote !== 'No trades'

interface CellProps {
  cell: CalendarDay
  /** What a day with no trade says of what he wrote on it. */
  wrote: Wrote
  unit: Unit
  wash: string | undefined
  today: DayKey
  focused: boolean
  onPick: (cell: CalendarDay) => void
  onFocusDay: (day: DayKey) => void
}

function DayCell({ cell, wrote, unit, wash, today, focused, onPick, onFocusDay }: CellProps) {
  const starred = hasStar(cell.entries)
  const isToday = cell.day === today
  const empty = cell.entries.length === 0
  // `cal-cell` is only a hook for an older test; everything drawn is `.mday` (styles/trades-day.css).
  const state = `${cell.inMonth ? (empty ? ' is-quiet' : '') : ' is-out'}${isToday ? ' is-today' : ''}`
  return (
    <div
      role="gridcell"
      tabIndex={focused ? 0 : -1}
      aria-label={cellName(cell, wrote, unit, starred, today)}
      title={exactTitle(cell.summary, unit)}
      className={`cal-cell mday${state}`}
      data-wash={wash}
      data-day={cell.day}
      data-testid="calendar-day"
      onClick={() => onPick(cell)}
      onFocus={() => {
        if (!focused) onFocusDay(cell.day)
      }}
    >
      <span className="mday-top" aria-hidden="true">
        <span className="mday-date">{Number(cell.day.slice(8, 10))}</span>
        <Star on={starred} size={12} className="mday-star" testId="calendar-star" />
      </span>
      {empty ? (
        logs(cell, wrote, today) || wrote ? (
          <span className="mday-body" aria-hidden="true">
            {logs(cell, wrote, today) ? (
              <span className="mday-log" data-testid="calendar-log-today">
                Log today
              </span>
            ) : null}
            {wrote ? (
              <span className="mday-wrote" data-testid="calendar-day-wrote">
                {wrote}
              </span>
            ) : null}
          </span>
        ) : null
      ) : (
        <span className="mday-body" aria-hidden="true">
          <SummaryFigure summary={cell.summary} unit={unit} className="mday-figure" testId="calendar-day-figure" narrow />
          <span className="mday-counts" data-testid="calendar-day-counts">
            {cellWords(cell.summary, unit).map((words) => (
              // A number stays with its letter where a narrow cell breaks the line.
              <span key={words}>
                {words.split(/( )(?=\d+ (?:W|L|BE)\b)/).map((part, at) => (part === ' ' ? part : <span key={at} className="mday-pair">{part}</span>))}
              </span>
            ))}
          </span>
        </span>
      )}
    </div>
  )
}

function WeekCell({ week, unit }: { week: CalendarWeek; unit: Unit }) {
  const { summary } = week
  return (
    <div
      role="gridcell"
      className="mweek"
      data-testid="calendar-week"
      data-week={week.week}
      aria-label={summary.entries > 0 ? [figureText(summary, unit), tradesLine(summary, unit).replace(/ · /g, ', ')].filter(Boolean).join(', ') : undefined}
      title={exactTitle(summary, unit)}
    >
      {summary.entries > 0 ? (
        <>
          <SummaryFigure summary={summary} unit={unit} size="sm" className="mweek-figure" testId="calendar-week-figure" narrow />
          <span className="mweek-count">{(unit === 'r' ? rShare(summary) : null)?.replace(' trades', '') ?? tradesShort(summary)}</span>
        </>
      ) : null}
    </div>
  )
}

/** A month that shows nothing: it has nothing, or his accounts or filters hide what it has, with the one click that shows it. */
function EmptyMonth({ month }: { month: string }) {
  const config = useConfig()
  const { scope, filters } = config.ui.lens
  const why = hiddenBy(month, useBookEntries(), { scope, filters }, config.profile.timeZone)
  const name = monthLabel(month).replace(/ \d+$/, '')
  if (why === null) {
    return (
      <p className="month-line is-empty" data-testid="calendar-empty">
        Nothing logged in {name}.
      </p>
    )
  }
  const show = (): void => {
    if (why === 'filters') clearFilters()
    else setLens({ scope: { type: 'all' }, filters: [] })
    announce(why === 'filters' ? 'Filters cleared.' : 'Showing all accounts.')
  }
  return (
    <p className="month-line is-empty" data-testid="calendar-empty">
      <span>{why === 'filters' ? `Nothing matches your filters in ${name}.` : `Nothing here for ${scopeLabel(scope, config)} in ${name}.`}</span>
      <button type="button" className="link-button" onClick={show}>
        {why === 'filters' ? 'Clear filters' : why === 'accounts' ? 'Show all accounts' : 'Show everything'}
      </button>
    </p>
  )
}

/**
 * What the month made: the money ("before fees" is said here, once for the whole page), then "38
 * trades · 23 W 14 L 1 BE · 62% won · 1 not taken" (the share is of the trades he took, from 30 of
 * them). A month with nothing says so.
 */
function MonthLine({ summary, unit, month }: { summary: Summary; unit: Unit; month: string }) {
  if (summary.entries === 0) return <EmptyMonth month={month} />
  const share = winShare(summary)
  const { trades, beside } = tradesParts(summary, unit)
  return (
    <p className="month-line" data-testid="calendar-month-line">
      <SummaryFigure summary={summary} unit={unit} size="xl" fees testId="calendar-month-figure" />
      <span className="month-facts" data-testid="calendar-month-facts">
        {[trades, shortTally(summary), share !== null ? `${percent(share)} won` : '', ...beside].filter(Boolean).join(' · ')}
      </span>
    </p>
  )
}

function washOf(cell: CalendarDay, kind: 'money' | 'plan', cap: number): string | undefined {
  const step = kind === 'plan' ? planStep(cell.plan) : moneyStep(dayValue(cell.summary), cap)
  if (step === 0) return undefined
  return `${kind === 'plan' ? 'plan' : step > 0 ? 'gain' : 'loss'}-${Math.abs(step)}`
}

/** His 90th-percentile day over every day in scope, not only this month's: the same day is the same wash in every month. */
function capOf(byCell: ReadonlyMap<DayKey, readonly Entry[]>, ctx: QueryContext): number {
  return tintCap([...byCell].map(([day, list]) => dayValue(dayOf(day, list, ctx).summary) ?? 0))
}

export function CalendarView() {
  const today = useToday()
  const entries = useScopeEntries()
  const ctx = useQueryContext()
  const unit = useUnit()
  const showRules = useShowRules()
  const storedTint = useConfig().ui.calendarTint
  // The plan wash is part of the plan: without "Track my rules" the wash is always the amount.
  const tintKind = showRules ? storedTint : 'money'

  const [focusDay, setFocusDay] = useState<DayKey>(() => startDayOf(monthKey(today), today))
  const [month, setMonth] = useState<string>(() => monthKey(focusDay))
  const [dropping, setDropping] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)

  const zone = ctx.config.profile.timeZone
  const byCell = useMemo(() => entriesByCell(entries, zone), [entries, zone])
  const page = useMemo(() => monthOf(month, byCell, ctx), [month, byCell, ctx])
  // A trade his accounts or filters hide, or one in the other calendar, makes the day no day without a trade.
  const every = useAllEntries()
  const traded = useMemo(() => new Set(entriesByCell(every, zone).keys()), [every, zone])
  const records = useBookDays()
  const noteDays = useNoteDays(page.weeks[0]!.days[0]!.day)
  const made = useMemo(() => monthSummary(page, ctx), [page, ctx])
  const cap = useMemo(() => capOf(byCell, ctx), [byCell, ctx])

  // After a key moved the day, the keyboard follows it (into the next month too).
  useLayoutEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    grid.current?.querySelector<HTMLElement>(`[data-day="${focusDay}"][role="gridcell"]`)?.focus({ preventScroll: false })
  }, [focusDay, month])

  const goMonth = (next: string, day?: DayKey): void => {
    setMonth(next)
    setFocusDay(day ?? startDayOf(next, today))
  }
  const pick = (cell: CalendarDay): void => {
    setFocusDay(cell.day)
    if (monthKey(cell.day) !== month) setMonth(monthKey(cell.day))
    openDay(dayToOpen(cell))
  }

  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    let next: DayKey | null = null
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown') next = moveDay(focusDay, event.key)
    else if (event.key === 'Home') next = addDays(focusDay, 1 - weekdayOf(focusDay))
    else if (event.key === 'End') next = addDays(focusDay, 5 - weekdayOf(focusDay))
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault()
      moveFocus.current = true
      goMonth(addMonths(month, event.key === 'PageUp' ? -1 : 1))
      return
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const cell = page.weeks.flatMap((week) => week.days).find((item) => item.day === focusDay)
      if (cell) pick(cell)
      return
    }
    if (next === null) return
    event.preventDefault()
    moveFocus.current = true
    setFocusDay(next)
    if (monthKey(next) !== month) setMonth(monthKey(next))
  }

  return (
    <div
      className={`month${dropping ? ' is-dropping' : ''}`}
      data-testid="calendar"
      data-month={month}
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
      <header className="month-head">
        <div className="month-bar">
          <h2 className="month-name" aria-live="polite" data-testid="calendar-month">
            {monthLabel(month)}
          </h2>
          <div className="month-paging">
            <IconButton label="Previous month" hint="PageUp" onClick={() => goMonth(addMonths(month, -1))} data-testid="calendar-previous">
              <ChevronLeft size={16} />
            </IconButton>
            <IconButton label="Next month" hint="PageDown" onClick={() => goMonth(addMonths(month, 1))} data-testid="calendar-next">
              <ChevronRight size={16} />
            </IconButton>
            <button
              type="button"
              className="ghost-button month-today"
              onClick={() => {
                const day = startDayOf(monthKey(today), today)
                goMonth(monthKey(day), day)
              }}
              data-testid="calendar-today"
            >
              Today
            </button>
          </div>
          {showRules ? (
            <div className="month-tint">
              <span className="month-tint-label" aria-hidden="true">
                Tint
              </span>
              <Segmented
                value={tintKind}
                label="Tint"
                options={[
                  { value: 'money', label: unit === 'r' ? 'R' : 'Money' },
                  { value: 'plan', label: 'Plan' }
                ]}
                onChange={setCalendarTint}
              />
            </div>
          ) : null}
        </div>
        <MonthLine summary={made} unit={unit} month={month} />
      </header>

      <div ref={grid} className="month-grid" role="grid" aria-label={monthLabel(month)} onKeyDown={onKeyDown}>
        <div className="month-row month-days" role="row">
          {WEEKDAYS.map((name) => (
            <span key={name} role="columnheader" className="month-dayname">
              {name}
            </span>
          ))}
          <span role="columnheader" className="month-dayname is-week">
            Week
          </span>
        </div>
        {page.weeks.map((week) => (
          <Fragment key={week.week}>
            <div className="month-row" role="row">
              {week.days.map((cell) => (
                <DayCell
                  key={cell.day}
                  cell={cell}
                  wrote={traded.has(cell.day) ? null : wroteWord(records[cell.day] ?? null, noteDays.get(cell.day))}
                  unit={unit}
                  wash={washOf(cell, tintKind, cap)}
                  today={today}
                  focused={cell.day === focusDay}
                  onPick={pick}
                  onFocusDay={setFocusDay}
                />
              ))}
              <WeekCell week={week} unit={unit} />
            </div>
            {week.days[0]!.day === mondayOf(today) ? (
              <ErrorBoundary where="what he let go this week" instead={null}>
                <Suspense fallback={null}>
                  <WeekLine />
                </Suspense>
              </ErrorBoundary>
            ) : null}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
