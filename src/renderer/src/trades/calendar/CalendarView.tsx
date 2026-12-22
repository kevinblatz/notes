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
 *                      Today with nothing yet says "Log today".
 *   the week           that week's money and trades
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
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { QueryContext, Summary } from '@shared/trades/query'
import { addDays, monthKey, weekdayOf } from '@shared/trades/time'
import type { DayKey, Entry } from '@shared/trades/types'
import { IconButton, Segmented } from '../../components/ui'
import { announce } from '../../state/actions'
import { clearFilters, openDay, setCalendarTint, setLens } from '../actions'
import { day as dayLabel, dayLine, money, month as monthLabel, scopeLabel, shortTally, tallyOf, tradesLine, tradesParts, tradesShort, type Unit } from '../format'
import { useBookEntries, useConfig, useQueryContext, useScopeEntries, useShowRules, useToday, useUnit } from '../select'
import { percent } from '../stats/figures'
import { Star } from '../ui/Star'
import { mayBeExport, takeExportDrop } from './dropFile'
import { Figure, figureText } from './Figure'
import { addMonths, dayOf, dayToOpen, dayValue, entriesByCell, hasStar, hiddenBy, monthOf, monthSummary, moneyStep, moveDay, planStep, startDayOf, tintCap, winShare, type CalendarDay, type CalendarWeek } from './month'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** The money and the R a summary shows, each null when it has none. */
const centsOf = (summary: Summary): number | null => (summary.netEntries > 0 ? summary.net : null)
const rOf = (summary: Summary): number | null => (summary.rTrades > 0 ? summary.r : null)

/** What a cell is read out as: the same facts it shows, in one sentence. */
function cellName(cell: CalendarDay, unit: Unit, starred: boolean, today: DayKey): string {
  const parts = [dayLabel(cell.day, today)]
  if (cell.entries.length === 0) parts.push(cell.day === today ? 'nothing yet, log today' : 'nothing logged')
  else {
    parts.push(dayLine(tallyOf(cell.summary)).replace(/ · /g, ', '))
    const figure = figureText(centsOf(cell.summary), rOf(cell.summary), unit, (cents) => money(cents))
    if (figure) parts.push(figure)
  }
  if (starred) parts.push('has a starred trade')
  return parts.join(', ')
}

/** The exact money as a tooltip, where a narrow cell may round it to whole dollars. */
function exactTitle(summary: Summary, unit: Unit): string | undefined {
  const cents = centsOf(summary)
  return unit === 'money' && summary.entries > 0 && cents !== null && cents % 100 !== 0 ? (money(cents) ?? undefined) : undefined
}

interface CellProps {
  cell: CalendarDay
  unit: Unit
  wash: string | undefined
  today: DayKey
  focused: boolean
  onPick: (cell: CalendarDay) => void
  onFocusDay: (day: DayKey) => void
}

function DayCell({ cell, unit, wash, today, focused, onPick, onFocusDay }: CellProps) {
  const starred = hasStar(cell.entries)
  const isToday = cell.day === today
  const empty = cell.entries.length === 0
  const tally = shortTally(tallyOf(cell.summary))
  // `cal-cell` is only a hook for an older test; everything drawn is `.mday` (styles/trades-day.css).
  const state = `${cell.inMonth ? (empty ? ' is-quiet' : '') : ' is-out'}${isToday ? ' is-today' : ''}`
  return (
    <div
      role="gridcell"
      tabIndex={focused ? 0 : -1}
      aria-label={cellName(cell, unit, starred, today)}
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
        isToday ? (
          <span className="mday-log" aria-hidden="true" data-testid="calendar-log-today">
            Log today
          </span>
        ) : null
      ) : (
        <span className="mday-body" aria-hidden="true">
          <Figure cents={centsOf(cell.summary)} r={rOf(cell.summary)} unit={unit} className="mday-figure" testId="calendar-day-figure" narrow />
          <span className="mday-counts" data-testid="calendar-day-counts">
            <span>{tradesShort(cell.summary)}</span>
            {tally !== '' ? <span className="mday-tally">{tally}</span> : null}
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
      aria-label={summary.entries > 0 ? [figureText(centsOf(summary), rOf(summary), unit, (cents) => money(cents)), tradesLine(summary).replace(/ · /g, ', ')].filter(Boolean).join(', ') : undefined}
      title={exactTitle(summary, unit)}
    >
      {summary.entries > 0 ? (
        <>
          <Figure cents={centsOf(summary)} r={rOf(summary)} unit={unit} size="sm" className="mweek-figure" narrow />
          <span className="mweek-count">{tradesShort(summary)}</span>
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

/** What the month made: the money, then "38 trades · 61% won · 1 not taken" (the share is of the trades he took). A month with nothing says so. */
function MonthLine({ summary, unit, month }: { summary: Summary; unit: Unit; month: string }) {
  if (summary.entries === 0) return <EmptyMonth month={month} />
  const share = winShare(summary)
  const { trades, beside } = tradesParts(summary)
  return (
    <p className="month-line" data-testid="calendar-month-line">
      <Figure cents={centsOf(summary)} r={rOf(summary)} unit={unit} size="xl" testId="calendar-month-figure" />
      <span className="month-facts" data-testid="calendar-month-facts">
        {[trades, share !== null ? `${percent(share)} won` : '', ...beside].filter(Boolean).join(' · ')}
      </span>
    </p>
  )
}

function washOf(cell: CalendarDay, kind: 'money' | 'plan', unit: Unit, cap: number): string | undefined {
  const step = kind === 'plan' ? planStep(cell.plan) : moneyStep(dayValue(cell.summary, unit), cap)
  if (step === 0) return undefined
  return `${kind === 'plan' ? 'plan' : step > 0 ? 'gain' : 'loss'}-${Math.abs(step)}`
}

/** His 90th-percentile day over every day in scope, not only this month's: the same day is the same wash in every month. */
function capOf(byCell: ReadonlyMap<DayKey, readonly Entry[]>, ctx: QueryContext, unit: Unit): number {
  return tintCap([...byCell].map(([day, list]) => dayValue(dayOf(day, list, ctx).summary, unit) ?? 0))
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
  const made = useMemo(() => monthSummary(page, ctx), [page, ctx])
  const cap = useMemo(() => capOf(byCell, ctx, unit), [byCell, ctx, unit])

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
          <div key={week.week} className="month-row" role="row">
            {week.days.map((cell) => (
              <DayCell key={cell.day} cell={cell} unit={unit} wash={washOf(cell, tintKind, unit, cap)} today={today} focused={cell.day === focusDay} onPick={pick} onFocusDay={setFocusDay} />
            ))}
            <WeekCell week={week} unit={unit} />
          </div>
        ))}
      </div>
    </div>
  )
}
