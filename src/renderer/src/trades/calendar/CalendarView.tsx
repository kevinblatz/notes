/**
 * The Calendar (spec 6.5): Monday to Friday and a week column, one month at a time, over
 * `useScopeEntries()` (the lens without its period: it follows the accounts and filters and pages
 * by month itself). The root carries data-testid="calendar". It is unmounted whenever it is not showing.
 *
 *   a cell       the date, the day's tape of marks, the net in scope ($ | R), the plan dots,
 *                and ▫ when the day has a session log. All its text stays in ink.
 *   the week     that week's net, entries and W L BE
 *   the tint     Money (three steps each way, capped at his 90th-percentile day) or Plan (neutral
 *                steps): washes from the tokens, remembered in config.ui.calendarTint
 *   selecting    from 1180 px the day shows in a pane beside the grid; narrower, its page opens
 *
 * Keyboard: the grid is one Tab stop. ← → move a weekday, ↑ ↓ a week, PageUp / PageDown a month,
 * Home / End the week's ends, Enter or Space opens the day. ‹ › and Today page by month.
 */
import '../../styles/trades-stats.css'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { addDays, monthKey, weekdayOf } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { IconButton, Segmented } from '../../components/ui'
import { openDay, setCalendarTint } from '../actions'
import { count, day as dayLabel, month as monthLabel, result, type Unit } from '../format'
import { useConfig, useQueryContext, useScopeEntries, useToday, useUnit } from '../select'
import { Num } from '../ui/Num'
import { Tape } from '../ui/Tape'
import { dayCounts, dayFigure, DayContent, useDay } from '../day/DayContent'
import { useSessionLogDays } from '../sessionLogs'
import { addMonths, dayOf, dayValue, entriesByCell, monthOf, moneyStep, moveDay, planStep, startDayOf, tintCap, type CalendarDay, type CalendarWeek, type PlanDot } from './month'

const WIDE = '(min-width: 1180px)'
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** True from 1180 px: a change listener, nothing that polls. */
function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches)
  useEffect(() => {
    const query = window.matchMedia(WIDE)
    const onChange = (): void => setWide(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return wide
}

function PlanDots({ plan, max = 6 }: { plan: readonly PlanDot[]; max?: number }) {
  if (plan.length === 0) return null
  const more = plan.length - max
  return (
    <span className="plan-dots" aria-hidden="true">
      {plan.slice(0, max).map((dot, index) => (
        <span key={index} className={`plan-dot is-${dot}`} />
      ))}
      {more > 0 ? <span className="plan-more">+{more}</span> : null}
    </span>
  )
}

/** What a cell is read out as: the same facts it shows, in one sentence. */
function cellName(cell: CalendarDay, unit: Unit, hasLog: boolean, today: DayKey): string {
  const parts = [dayLabel(cell.day, today)]
  if (cell.entries.length === 0) parts.push('nothing logged')
  else {
    parts.push(dayCounts(cell).replace(' · ', ', '))
    const figure = dayFigure(cell, unit)
    if (figure) parts.push(figure)
    const answered = cell.plan.filter((dot) => dot !== 'none').length
    if (answered > 0) parts.push(`${cell.plan.filter((dot) => dot === 'followed').length} of ${answered} on plan`)
  }
  if (hasLog) parts.push('has a session log')
  return parts.join(', ')
}

interface CellProps {
  cell: CalendarDay
  unit: Unit
  tint: number
  tintKind: 'money' | 'plan'
  hasLog: boolean
  today: DayKey
  focused: boolean
  selected: boolean
  onPick: (day: DayKey) => void
  onFocusDay: (day: DayKey) => void
}

function DayCell({ cell, unit, tint, tintKind, hasLog, today, focused, selected, onPick, onFocusDay }: CellProps) {
  const figure = dayFigure(cell, unit)
  return (
    <div
      role="gridcell"
      tabIndex={focused ? 0 : -1}
      aria-selected={selected}
      aria-label={cellName(cell, unit, hasLog, today)}
      className={`cal-cell${cell.inMonth ? (cell.entries.length === 0 ? ' is-empty' : '') : ' is-other'}${cell.day === today ? ' is-today' : ''}${selected ? ' is-selected' : ''}`}
      data-tint={tint === 0 ? undefined : `${tintKind === 'plan' ? 'plan' : tint > 0 ? 'gain' : 'loss'}-${Math.abs(tint)}`}
      data-day={cell.day}
      data-testid="calendar-day"
      onClick={() => onPick(cell.day)}
      onFocus={() => {
        if (!focused) onFocusDay(cell.day)
      }}
    >
      <span className="cal-cell-top" aria-hidden="true">
        <span className="cal-date num">{Number(cell.day.slice(8, 10))}</span>
        {hasLog ? <span className="cal-log" title="This day has a session log" data-testid="calendar-log-sign" /> : null}
      </span>
      <span className="cal-cell-body" aria-hidden="true">
        <Tape marks={cell.marks} max={6} />
        <Num strong className="cal-net">
          {figure}
        </Num>
        <PlanDots plan={cell.plan} />
      </span>
    </div>
  )
}

function WeekCell({ week, unit }: { week: CalendarWeek; unit: Unit }) {
  const { summary } = week
  const value = dayValue(summary, unit)
  const figure = value === null ? null : result(unit === 'money' ? { cents: value, known: true } : null, unit === 'r' ? value : null, unit)
  const tally = summary.wins + summary.losses + summary.breakevens > 0 ? `${summary.wins}W ${summary.losses}L${summary.breakevens > 0 ? ` ${summary.breakevens}BE` : ''}` : null
  const taken = summary.entries
  return (
    <div role="gridcell" className="cal-week" data-testid="calendar-week" data-week={week.week}>
      {taken > 0 ? (
        <>
          <Num strong className="cal-net">
            {figure}
          </Num>
          <span className="cal-week-line">{count(taken, 'entry', 'entries')}</span>
          {tally ? <span className="cal-week-line num">{tally}</span> : null}
        </>
      ) : null}
    </div>
  )
}

/** The day pane, from 1180 px: the day page in small, beside the grid. */
function DayPane({ day }: { day: DayKey }) {
  const today = useToday()
  const unit = useUnit()
  const cell = useDay(day)
  const figure = dayFigure(cell, unit)
  return (
    <aside className="cal-pane" aria-label={`${dayLabel(day, today)}`} data-testid="calendar-day-pane" data-day={day}>
      <header className="cal-pane-head">
        <h2>
          {dayLabel(day, today)}
          {cell.entries.length > 0 ? <span className="cal-pane-sub"> · {count(cell.entries.length, 'entry', 'entries')}</span> : null}
          {figure ? <span className="cal-pane-sub num"> · {figure}</span> : null}
        </h2>
        <button type="button" className="link-button" onClick={() => openDay(day)} data-testid="calendar-open-day">
          Open day page
        </button>
      </header>
      <DayContent day={day} />
    </aside>
  )
}

export function CalendarView() {
  const today = useToday()
  const entries = useScopeEntries()
  const ctx = useQueryContext()
  const unit = useUnit()
  const tintKind = useConfig().ui.calendarTint
  const logDays = useSessionLogDays()
  const wide = useWide()

  const [focusDay, setFocusDay] = useState<DayKey>(() => startDayOf(monthKey(today), today))
  const [month, setMonth] = useState<string>(() => monthKey(focusDay))
  const [selected, setSelected] = useState<DayKey>(focusDay)
  const grid = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)

  const byCell = useMemo(() => entriesByCell(entries), [entries])
  const page = useMemo(() => monthOf(month, byCell, ctx), [month, byCell, ctx])
  // His 90th-percentile day over every day in scope, not only this month's: the same day is the same wash in every month.
  const cap = useMemo(() => tintCap([...byCell].map(([day, list]) => dayValue(dayOf(day, list, ctx).summary, unit) ?? 0)), [byCell, ctx, unit])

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
  const pick = (day: DayKey): void => {
    setFocusDay(day)
    if (monthKey(day) !== month) setMonth(monthKey(day))
    if (wide) setSelected(day)
    else openDay(day)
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
      pick(focusDay)
      return
    }
    if (next === null) return
    event.preventDefault()
    moveFocus.current = true
    setFocusDay(next)
    if (monthKey(next) !== month) setMonth(monthKey(next))
  }

  const tintOf = (cell: CalendarDay): number => (tintKind === 'plan' ? planStep(cell.plan) : moneyStep(dayValue(cell.summary, unit), cap))
  const showPane = wide

  return (
    <div className={`calendar${showPane ? ' has-pane' : ''}`} data-testid="calendar" data-month={month}>
      <div className="cal-main">
        <div className="cal-bar">
          <div className="cal-paging">
            <IconButton label="Previous month" hint="PageUp" onClick={() => goMonth(addMonths(month, -1))} data-testid="calendar-previous">
              <ChevronLeft size={16} />
            </IconButton>
            <h2 className="cal-month" aria-live="polite" data-testid="calendar-month">
              {monthLabel(month)}
            </h2>
            <IconButton label="Next month" hint="PageDown" onClick={() => goMonth(addMonths(month, 1))} data-testid="calendar-next">
              <ChevronRight size={16} />
            </IconButton>
            <button
              type="button"
              className="ghost-button cal-today"
              onClick={() => {
                const day = startDayOf(monthKey(today), today)
                goMonth(monthKey(day), day)
                setSelected(day)
              }}
              data-testid="calendar-today"
            >
              Today
            </button>
          </div>
          <div className="cal-tint">
            <span className="cal-tint-label" aria-hidden="true">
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
        </div>

        <div ref={grid} className="cal-grid" role="grid" aria-label={monthLabel(month)} aria-describedby="cal-legend" onKeyDown={onKeyDown}>
          <div className="cal-row cal-head" role="row">
            {WEEKDAYS.map((name) => (
              <span key={name} role="columnheader" className="cal-head-cell">
                {name}
              </span>
            ))}
            <span role="columnheader" className="cal-head-cell is-week">
              Week
            </span>
          </div>
          {page.weeks.map((week) => (
            <div key={week.week} className="cal-row" role="row">
              {week.days.map((cell) => (
                <DayCell
                  key={cell.day}
                  cell={cell}
                  unit={unit}
                  tint={tintOf(cell)}
                  tintKind={tintKind}
                  hasLog={logDays.has(cell.day)}
                  today={today}
                  focused={cell.day === focusDay}
                  selected={showPane && cell.day === selected}
                  onPick={pick}
                  onFocusDay={setFocusDay}
                />
              ))}
              <WeekCell week={week} unit={unit} />
            </div>
          ))}
        </div>

        {page.entries === 0 ? (
          <p className="cal-empty" data-testid="calendar-empty">
            Nothing logged in {monthLabel(month).replace(/ \d+$/, '')}.
          </p>
        ) : null}
        <p className="cal-legend" id="cal-legend">
          <span>
            <span className="plan-dot is-followed" aria-hidden="true" /> answered rules all followed
          </span>
          <span>
            <span className="plan-dot is-broke" aria-hidden="true" /> a rule broken
          </span>
          <span>
            <span className="plan-dot is-none" aria-hidden="true" /> none answered
          </span>
          <span>
            <span className="cal-log" aria-hidden="true" /> a session log
          </span>
        </p>
      </div>
      {showPane ? <DayPane key={selected} day={selected} /> : null}
    </div>
  )
}
