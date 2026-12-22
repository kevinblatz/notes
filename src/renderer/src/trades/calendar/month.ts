/**
 * The Calendar's month, worked out from his entries and nothing else (spec 6.5). Pure: no store,
 * no DOM, so every cell can be checked against query.ts in the unit tests.
 *
 *   cellDayOf      the weekday cell an entry is drawn in (the grid has Monday to Friday only)
 *   monthOf        the weeks of a month: each cell's entries, tape, plan dots and summary, each
 *                  week's summary over its five days
 *   dayValue       what a cell is tinted by: the day's money, whichever unit the lens shows
 *   tintCap        his 90th-percentile day: the money tint stops getting deeper there
 *   moneyStep      0 to 3 each way, capped at that day
 *   planStep       0 to 3, neutral: how much of the day's answered plan was followed
 *
 * Every figure is query.ts `summarize` over the cell's entries: the Calendar never adds money up
 * itself, so a cell and the Log's day heading always agree.
 *
 * For the day rebuild (DAY.md 5.2): `monthSummary` (what the month made, over its own days),
 * `hiddenBy` (why a month with trades shows none), `winShare` (the "61 %" of the month's line), `hasStar` (a cell's star) and `dayToOpen` (the day
 * page a cell leads to), `wroteWord` (the word of a square with no trade).
 */
import { DEFAULT_TIME_ZONE } from '@shared/trades/defaults'
import { inNoFigure, markOf, planOf, type Mark } from '@shared/trades/math'
import { saysNoTrades } from '@shared/trades/noTrades'
import { compareWhen, summarize, type QueryContext, type Summary } from '@shared/trades/query'
import { isEmptyDay } from '@shared/trades/sanitize'
import { addDays, dayRollMinutes, daysOfMonthGrid, monthKey, weekdayOf } from '@shared/trades/time'
import type { DayKey, Entry, EntryData, Lens } from '@shared/trades/types'
import { MIN_SAMPLE } from '@shared/sampleSize'

/**
 * The weekday cell an entry belongs in. An entry's `day` is already its trading day (time.ts puts
 * Sunday evening on Monday when it is logged). Weekend dates set by hand are shown on Friday
 * until the Sunday open on the journal clock, then on Monday.
 */
export function cellDayOf(data: Pick<EntryData, 'day' | 'entryMin' | 'windowStartMin' | 'kind'>, zone = DEFAULT_TIME_ZONE): DayKey {
  const weekday = weekdayOf(data.day)
  if (weekday === 6) return addDays(data.day, -1)
  if (weekday !== 0) return data.day
  const start = data.kind === 'run' ? data.windowStartMin : data.entryMin
  return start !== null && start >= dayRollMinutes(zone) ? addDays(data.day, 1) : addDays(data.day, -2)
}

/** A mark of the day's tape (the shape ui/Tape draws). */
export interface TapeMark {
  id: string
  mark: Mark
  run: boolean
}

/** One plan dot per entry he took: every answered rule followed, one broken, or none answered. */
export type PlanDot = 'followed' | 'broke' | 'none'

export interface CalendarDay {
  day: DayKey
  inMonth: boolean
  /** The day's entries in the order he took them. */
  entries: Entry[]
  marks: TapeMark[]
  plan: PlanDot[]
  summary: Summary
}

export interface CalendarWeek {
  week: string
  days: CalendarDay[]
  /** The five days together. */
  summary: Summary
}

export interface CalendarMonth {
  month: string
  weeks: CalendarWeek[]
  /** Entries on the month's own days (not the neighbouring days that fill its first and last rows). */
  entries: number
}

/** The entries of the scope by the cell they are drawn in. */
export function entriesByCell(entries: readonly Entry[], zone = DEFAULT_TIME_ZONE): Map<DayKey, Entry[]> {
  const byDay = new Map<DayKey, Entry[]>()
  for (const entry of entries) {
    const day = cellDayOf(entry.data, zone)
    const list = byDay.get(day)
    if (list) list.push(entry)
    else byDay.set(day, [entry])
  }
  return byDay
}

/**
 * The entries a day page shows. A weekday: its Calendar cell (a weekend entry included where the
 * grid draws it). A weekend date he set by hand has no cell; the Log still heads its entries with
 * that date, and its "Day page" shows exactly those.
 */
export function entriesOfDay(day: DayKey, entries: readonly Entry[], zone = DEFAULT_TIME_ZONE): Entry[] {
  const weekday = weekdayOf(day)
  if (weekday === 0 || weekday === 6) return entries.filter((entry) => entry.data.day === day)
  return entriesByCell(entries, zone).get(day) ?? []
}

/** One day's cell (also the day page's list): its entries in time order, their marks and plan dots. */
export function dayOf(day: DayKey, entries: readonly Entry[], ctx: QueryContext, inMonth = true): CalendarDay {
  const zone = ctx.config.profile.timeZone
  const sorted = [...entries].sort((a, b) => compareWhen(a, b, zone))
  return {
    day,
    inMonth,
    entries: sorted,
    marks: sorted.map((entry) => ({ id: entry.id, mark: markOf(entry, ctx), run: entry.data.kind === 'run' })),
    plan: sorted.filter((entry) => !inNoFigure(entry.data)).map((entry) => planOf(entry.data).status),
    summary: summarize(sorted, ctx)
  }
}

export function monthOf(month: string, byCell: ReadonlyMap<DayKey, readonly Entry[]>, ctx: QueryContext): CalendarMonth {
  let inMonth = 0
  const weeks = daysOfMonthGrid(month).map((week): CalendarWeek => {
    const days = week.days.map((cell) => dayOf(cell.day, byCell.get(cell.day) ?? [], ctx, cell.inMonth))
    for (const cell of days) if (cell.inMonth) inMonth += cell.entries.length
    return { week: week.week, days, summary: summarize(days.flatMap((cell) => cell.entries), ctx) }
  })
  return { month, weeks, entries: inMonth }
}

/** What the month made: `summarize` over the entries on the month's own days (never the grey days at its edges). */
export function monthSummary(page: CalendarMonth, ctx: QueryContext): Summary {
  return summarize(page.weeks.flatMap((week) => week.days.filter((cell) => cell.inMonth).flatMap((cell) => cell.entries)), ctx)
}

/**
 * An empty month of the calendar showing, said truly: null when that calendar has nothing in it,
 * else what keeps its trades from showing. The accounts and the filters he chose are one choice
 * over both calendars, so "Evals" left on over Funded hides every trade there: such a month never
 * says "Nothing logged". `entries` are the calendar's own, before the lens.
 */
export function hiddenBy(month: string, entries: readonly Entry[], lens: Pick<Lens, 'scope' | 'filters'>, zone = DEFAULT_TIME_ZONE): 'accounts' | 'filters' | 'both' | null {
  if (!entries.some((entry) => monthKey(cellDayOf(entry.data, zone)) === month)) return null
  if (lens.scope.type === 'all') return lens.filters.length > 0 ? 'filters' : null
  return lens.filters.length > 0 ? 'both' : 'accounts'
}

/**
 * Wins out of the trades that were won or lost, from 0 to 1 (as Stats counts its win rate); null
 * under the app's one minimum of decided trades (shared/sampleSize.ts): a month of 3 trades shows
 * "3 trades", never "67% won".
 */
export function winShare(summary: Pick<Summary, 'wins' | 'losses'>): number | null {
  const decided = summary.wins + summary.losses
  return decided < MIN_SAMPLE ? null : summary.wins / decided
}

/** True when a trade among these is starred. */
export function hasStar(entries: readonly Entry[]): boolean {
  return entries.some((entry) => entry.data.starredAt != null)
}

/**
 * What a square with no trade says of what he wrote that day: that he took none, that there is
 * something, or nothing. `record` is the day's own page, `inNotes` his notes of that day
 * (q/notes/dayNotes.ts): undefined for none, true when a line there says he took none.
 */
export function wroteWord(record: Pick<Entry, 'data'> | null, inNotes: boolean | undefined): 'No trades' | 'Notes' | null {
  const page = record?.data
  const words = page ? [page.rawText, page.dayNotes?.morning ?? '', ...(page.dayNotes?.writeUps ?? []).map((writeUp) => writeUp.text)] : []
  if (inNotes === true || words.some(saysNoTrades)) return 'No trades'
  return inNotes !== undefined || (page && !isEmptyDay(page)) ? 'Notes' : null
}

/**
 * The day page a cell opens. Its own date, except when everything in it was dated on one weekend
 * day by hand (the grid draws those on the Friday or the Monday): then that day, where they are.
 */
export function dayToOpen(cell: Pick<CalendarDay, 'day' | 'entries'>): DayKey {
  const days = new Set(cell.entries.map((entry) => entry.data.day))
  if (days.size !== 1 || days.has(cell.day)) return cell.day
  return [...days][0]!
}

/**
 * What a cell is tinted by: the money the day made, in $ and in R alike (the wash says no amount).
 * A day he made money on is never red because the trades that did best have no R. Null when no
 * money is known.
 */
export function dayValue(summary: Pick<Summary, 'net' | 'netEntries'>): number | null {
  return summary.netEntries > 0 ? summary.net : null
}

/**
 * His 90th-percentile day by size (nearest rank, over the days that moved), so one outsized day
 * does not leave every other day pale. Zero when no day moved.
 */
export function tintCap(values: readonly number[]): number {
  const sizes = values.filter((value) => value !== 0).map(Math.abs).sort((a, b) => a - b)
  if (sizes.length === 0) return 0
  return sizes[Math.max(0, Math.ceil(sizes.length * 0.9) - 1)]!
}

/** −3 to +3: the sign of the day, and how deep its wash is, in thirds of the cap. */
export function moneyStep(value: number | null, cap: number): number {
  if (value === null || value === 0 || cap <= 0) return 0
  const share = Math.min(Math.abs(value), cap) / cap
  const step = share > 2 / 3 ? 3 : share > 1 / 3 ? 2 : 1
  return value > 0 ? step : -step
}

/**
 * 0 to 3, one neutral wash: none answered is no wash; then how much of what he answered was
 * followed (some, at least half, all). Plan is not money, so it never takes gain or loss.
 */
export function planStep(plan: readonly PlanDot[]): number {
  const answered = plan.filter((dot) => dot !== 'none').length
  if (answered === 0) return 0
  const followed = plan.filter((dot) => dot === 'followed').length / answered
  return followed === 1 ? 3 : followed >= 0.5 ? 2 : followed > 0 ? 1 : 0
}

/** Months as 'YYYY-MM' move by whole months. */
export function addMonths(month: string, count: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** The weekday a keyboard move lands on: ← → step over the weekend, ↑ ↓ move a week. */
export function moveDay(day: DayKey, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): DayKey {
  if (key === 'ArrowUp') return addDays(day, -7)
  if (key === 'ArrowDown') return addDays(day, 7)
  let next = addDays(day, key === 'ArrowLeft' ? -1 : 1)
  while (weekdayOf(next) === 0 || weekdayOf(next) === 6) next = addDays(next, key === 'ArrowLeft' ? -1 : 1)
  return next
}

/** The day the grid's keyboard starts on in a month: today when it is in it, else its first weekday. */
export function startDayOf(month: string, today: DayKey): DayKey {
  const weekdayToday = cellDayOf({ day: today, entryMin: null, windowStartMin: null, kind: 'trade' })
  if (monthKey(weekdayToday) === month) return weekdayToday
  let day = `${month}-01`
  while (weekdayOf(day) === 0 || weekdayOf(day) === 6) day = addDays(day, 1)
  return day
}
