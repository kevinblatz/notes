/**
 * What he keeps letting go, counted once for everybody who says it: the quiet line in a note (notes/SeenBefore.tsx),
 * the morning reminder (watch.ts), the line under the week (findings/WeekLine.tsx) and "What you let go" on Trade
 * insights (insights/LetGo.tsx). So the same setups have the same name and the same number everywhere.
 *
 *   repeated(rows, names)     the most telling kind (setupName.ts) that is there twice or more, or null
 *   lately(rows, today)       those of the last 30 days
 *   nthOf(id, rows, names)    "4th London low sweep you let go in 30 days", or '' when he does not keep doing it
 *   weekWords(rows, today, names)  the line under the week, or ''
 *   dueNow(rows, today, names, said)  what the morning reminder says, or null
 *
 * All of it is a count of what he wrote himself: never money, never a rate, never what he would have made. Nothing here
 * knows the window, so both computers come to the same words from the same journal and notes.
 */
import { addDays, mondayOf } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { listed } from './say'
import type { NamesOf } from './scope'
import { kindsOf, oneOf, someOf, type Kind } from './setupName'
import type { Passed } from './trades'

/** What is counted: a setup he let go, with its day and how far he wrote it ran. */
export type LetGo = Pick<Passed, 'id' | 'day' | 'side' | 'tags' | 'charts' | 'ran'>

export const repeated = <T extends LetGo>(rows: readonly T[], names: NamesOf): Kind<T> | null => kindsOf(rows, names).find((kind) => kind.telling > 0 && kind.rows.length > 1) ?? null

// ---------------------------------------------------------------- the last 30 days

const SPAN = 30
/** The first of the last 30 days, today one of them, as "the last 30 days" is in a question to Q (when.ts). */
export const spanFrom = (today: DayKey): DayKey => addDays(today, 1 - SPAN)
export const lately = <T extends LetGo>(rows: readonly T[], today: DayKey): T[] => rows.filter((row) => row.day >= spanFrom(today) && row.day <= today)

const points = (hundredths: number): string => String(hundredths / 100)
/** How far they ran by his own words, the farthest first: "50, 40 and 25"; of many, from where to where. '' when he wrote none. */
export function ranWords(rows: ReadonlyArray<Pick<Passed, 'ran'>>): string {
  const far = rows.flatMap(({ ran }) => ran ?? []).sort((a, b) => b - a)
  return far.length > 5 ? `${points(far.at(-1)!)} to ${points(far[0]!)}` : listed(far.map(points))
}

/** Fewer than this and he does not keep doing it. */
const OFTEN = 3
const nth = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
/** Which one of its kind the setup `id` was, on its day: "4th London low sweep you let go in 30 days". */
export function nthOf(id: string, rows: readonly LetGo[], names: NamesOf): string {
  const at = rows.findIndex((row) => row.id === id)
  if (at < 0) return ''
  // Up to that one: what came after it that day or since is not of it.
  const kind = kindsOf(lately(rows.slice(0, at + 1), rows[at]!.day), names).find(({ telling, rows: of }) => telling > 0 && of.length >= OFTEN && of.some((row) => row.id === id))
  return kind ? `${nth(kind.rows.length)} ${oneOf(kind.name)} you let go in ${SPAN} days` : ''
}

/** "You let go 4 setups this week, 3 of them London low sweeps." One alone is no line. */
export function weekWords(rows: readonly LetGo[], today: DayKey, names: NamesOf): string {
  const week = rows.filter((row) => row.day >= mondayOf(today) && row.day <= today)
  if (week.length < 2) return ''
  const kind = repeated(week, names)
  if (kind?.rows.length === week.length) return `You let go ${someOf(kind.name, week.length)} this week.`
  return `You let go ${week.length} setups this week${kind ? `, ${kind.rows.length} of them ${someOf(kind.name, kind.rows.length).replace(/^\d+ /, '')}` : ''}.`
}

// ---------------------------------------------------------------- the morning reminder

/** What he was told, by the thing whatever its chart (`Kind.id` before the @): on which day, and at how many. */
export type SaidOf = Readonly<Record<string, { day: DayKey; at: number }>>

const STEPS = [3, 5, 8, 12, 20]
/** The number of times that is said, up to `n`: 3, 5, 8, 12, 20, then every 10. 0: none yet. */
export const stepOf = (n: number): number => (n >= 30 ? n - (n % 10) : (STEPS.findLast((step) => step <= n) ?? 0))
const anyChart = (id: string): string => id.split('@')[0]!

export interface Due {
  text: string
  /** `said` with this one in it, and the ones that are the same setups under another name: they are not said tomorrow. */
  said: SaidOf
}

/** The one thing to say this morning: a kind of setup that has come to another of those numbers in 30 days since he was last told of it. */
export function dueNow(rows: readonly LetGo[], today: DayKey, names: NamesOf, said: SaidOf): Due | null {
  const from = spanFrom(today)
  const kinds = kindsOf(lately(rows, today), names).filter((kind) => kind.telling > 0)
  const toldAt = (kind: Kind<LetGo>): number => {
    const last = said[anyChart(kind.id)]
    return last && last.day >= from ? last.at : 0
  }
  const [kind] = kinds.filter((one) => stepOf(one.rows.length) > toldAt(one)).sort((a, b) => stepOf(b.rows.length) - stepOf(a.rows.length) || b.telling - a.telling || b.rows.length - a.rows.length)
  if (!kind) return null
  const n = kind.rows.length
  const far = kind.rows.filter((row) => row.ran !== null)
  const next: Record<string, { day: DayKey; at: number }> = Object.fromEntries(Object.entries(said).filter(([, { day }]) => day >= from))
  for (const other of kinds) {
    const shared = other.rows.filter((row) => kind.rows.includes(row)).length
    if (shared * 2 >= other.rows.length) next[anyChart(other.id)] = { day: today, at: Math.max(toldAt(other), stepOf(other.rows.length)) }
  }
  return {
    text: `You let go ${someOf(kind.name, n)} in the last ${SPAN} days.${far.length ? ` By your own words ${far.length === n ? 'all' : far.length} of them ran ${ranWords(far)} points.` : ''} Keep your eye open.`,
    said: next
  }
}
