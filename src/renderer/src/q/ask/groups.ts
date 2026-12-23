/**
 * His trades sorted by one thing: by setup, by hour, by weekday. For "what is my best …", "which do I take
 * most" and "what went wrong": the groups as he would name them, each with its trades. Which of them does
 * better is never told from here (findings/level.ts does that); a group is only counted.
 */
import { BOOK_NAME } from '@shared/trades/book'
import { weekdayOf } from '@shared/trades/time'
import type { Kind } from '../findings/cuts'
import { tagName } from './scope'
import type { Of } from './say'
import type { Idea, Taken } from './trades'
import type { Axis, Filters } from './types'

/** What the patterns are ranked by (findings/level.ts `rank`); mistakes and moods never are: he tags them knowing the result. */
export const KIND: Readonly<Partial<Record<Axis, Kind>>> = { setup: 'setup', clock: 'clock', weekday: 'weekday', side: 'side', market: 'market', order: 'order', book: 'calendar' }

export interface Group<T extends Idea = Taken> {
  name: string
  rows: T[]
}
const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'] as const
const EVENING = 17 * 60
/** The hours as the patterns have them (findings/cuts.ts). */
const hourOf = (minute: number): string => (minute >= EVENING ? 'the evening' : minute < 540 ? 'before 9' : minute < 600 ? '9 to 10' : minute < 660 ? '10 to 11' : 'after 11')
const HOURS = ['before 9', '9 to 10', '10 to 11', 'after 11', 'the evening']
const PLACES = ['the first', 'the second', 'the third and after']

/** The names each has under one heading; a setup he let go has no place in the day. */
const KEYS: Readonly<Record<Axis, (row: Idea & Partial<Pick<Taken, 'nth'>>, of: Of) => string[]>> = {
  setup: (row, of) => row.tags.map((id) => tagName(id, of.config)),
  clock: (row) => (row.minute === null ? [] : [hourOf(row.minute)]),
  weekday: (row) => [DAYS[weekdayOf(row.day)]!],
  side: (row) => (row.side ? [`${row.side}s`] : []),
  market: (row) => (row.symbol ? [row.symbol] : []),
  order: (row) => (row.nth === null || row.nth === undefined ? [] : [PLACES[Math.min(row.nth, 3) - 1]!]),
  book: (row) => (row.books === 'both' ? [BOOK_NAME.eval, BOOK_NAME.funded] : [BOOK_NAME[row.books]]),
  mistake: (row, of) => row.mistakes.map((id) => of.config.mistakes.find((item) => item.id === id)?.name.trim() ?? id),
  state: (row, of) => row.states.map((id) => of.config.states.find((item) => item.id === id)?.name.trim() ?? id)
}
const CLOCKS: Readonly<Record<string, readonly [number, number]>> = { 'before 9': [0, 540], '9 to 10': [540, 600], '10 to 11': [600, 660], 'after 11': [660, EVENING] }
/** One group as slots of a question, for the next one about it: "how much did it make" after his best setup. */
export function slotOf(axis: Axis, name: string, rows: readonly Taken[], of: Of): Partial<Filters> | undefined {
  const [first] = rows
  const all = (is: (row: Taken) => boolean): boolean => rows.length > 0 && rows.every(is)
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
  if (!first) return undefined
  if (axis === 'setup') {
    const id = first.tags.find((tag) => same(tagName(tag, of.config), name) && all((row) => row.tags.includes(tag)))
    return id ? { tags: [id] } : undefined
  }
  if (axis === 'weekday') return all((row) => weekdayOf(row.day) === weekdayOf(first.day)) ? { weekday: weekdayOf(first.day) } : undefined
  if (axis === 'side') return first.side && all((row) => row.side === first.side) ? { side: first.side } : undefined
  if (axis === 'market') return first.symbol && all((row) => row.symbol === first.symbol) ? { market: first.symbol as Filters['market'] } : undefined
  if (axis === 'clock') {
    const hours = Object.entries(CLOCKS).find(([hour]) => same(hour, name))?.[1]
    return hours && all((row) => row.minute !== null && row.minute >= hours[0] && row.minute < hours[1]) ? { clock: { from: hours[0], to: hours[1], label: name.toLowerCase() } } : undefined
  }
  if (axis === 'order') return all((row) => row.nth === 1) ? { order: 'first' } : all((row) => row.nth === 2) ? { order: 'later', nth: 2 } : all((row) => row.nth !== null && row.nth > 2) ? { order: 'later', nth: 3, onward: true } : undefined
  return undefined
}
/** The order of the day and the week, for what has one. */
const ORDER: Partial<Record<Axis, readonly string[]>> = { clock: HOURS, weekday: DAYS, order: PLACES }

/** The groups there are: in their own order, or the one with the most trades first. */
export function groupsBy<T extends Idea>(axis: Axis, rows: readonly T[], of: Of): Array<Group<T>> {
  const groups = new Map<string, T[]>()
  for (const row of rows) for (const name of new Set(KEYS[axis](row, of))) groups.set(name, [...(groups.get(name) ?? []), row])
  const order = ORDER[axis]
  return [...groups].map(([name, of]) => ({ name, rows: of })).sort((a, b) => (order ? order.indexOf(a.name) - order.indexOf(b.name) : b.rows.length - a.rows.length || (a.name < b.name ? -1 : 1)))
}
