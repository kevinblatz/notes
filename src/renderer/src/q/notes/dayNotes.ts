/**
 * His notes by the trading day he wrote them on (shared/sessionLog.ts `dayOfWriting`): only notes
 * with q on (collect.ts), a line without a time of its own only in that day's session log. Nothing
 * is kept but which days a note holds, and whether a line there says that he took no trade.
 *
 *   dayItems(day, moments)     what he wrote and put in his notes that day, with what he told Q at the
 *                              chart, in the order he did ("Your notes" on the day's page)
 *   partsOf(items, …)          the same in three: from before the open, the rest, on his trades' pages
 *   dayRows(items)             the rows of one of them as he reads it: a picture with the words under it is one
 *   daysWritten(from, until)   the days from `from` on that hold something he wrote, as far as they
 *                              can be told before `until`, and whether that was all of them
 *   useNoteDays(from)          the same for the Calendar, told in pieces: a year of notes is never
 *                              read between two keys
 */
import { useEffect, useState } from 'react'
import { ctParts } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import { dayOfWriting, writingSpan } from '@shared/sessionLog'
import { saysNoTrades } from '@shared/trades/noTrades'
import type { DayKey } from '@shared/trades/types'
import { whenIdle } from '../../lib/idle'
import { receiptOf, type Moment } from '../research/decisions'
import { rowKey, toldLater, writtenLater } from './around'
import { entriesBetween, entriesIn, sharedSince, useShared, type SharedNote } from './collect'
import { itemRows } from './items'

/** By day: true when a line of that day says he took no trade. */
export type NoteDays = ReadonlyMap<DayKey, boolean>

/** The longest one piece goes on for: a key he presses meanwhile waits for it. */
const PIECE_MS = 8

const daysOfNote = new WeakMap<object, NoteDays>()

function read({ noteId, logDay }: SharedNote): NoteDays {
  const days = new Map<DayKey, boolean>()
  for (const entry of entriesIn(noteId) ?? []) {
    const day = entry.at === null ? logDay : dayOfWriting(entry.at)
    if (day !== null) days.set(day, days.get(day) === true || saysNoTrades(entry.text ?? ''))
  }
  return days
}

export function daysWritten(from: DayKey, until: number): { days: NoteDays; all: boolean } {
  const days = new Map<DayKey, boolean>()
  let all = true
  for (const note of sharedSince(writingSpan(from)?.from ?? 0)) {
    let held = daysOfNote.get(note.held)
    if (!held) {
      if (performance.now() >= until) {
        all = false
        continue
      }
      held = read(note)
      daysOfNote.set(note.held, held)
    }
    for (const [day, none] of held) if (day >= from) days.set(day, days.get(day) === true || none)
  }
  return { days, all }
}

const same = (a: NoteDays, b: NoteDays): boolean => a.size === b.size && [...a].every(([day, none]) => b.get(day) === none)

export function useNoteDays(from: DayKey): NoteDays {
  const version = useShared()
  const [days, setDays] = useState<NoteDays>(() => daysWritten(from, performance.now() + PIECE_MS).days)
  useEffect(() => {
    let off: (() => void) | undefined
    const piece = (): void => {
      const found = daysWritten(from, performance.now() + PIECE_MS)
      if (!found.all) off = whenIdle(piece)
      // Told at once when all of it is known, never word by word.
      else setDays((was) => (same(was, found.days) ? was : found.days))
    }
    piece()
    return () => off?.()
  }, [from, version])
  return days
}

/** One row of a day: something in a note of his, or what he told Q at the chart. */
export type DayItem = { key: string; /** Where it stands in the day. */ order: number } & (
  | {
      noteId: string
      /** One, or a picture with the words under it (`dayRows`). */
      entries: readonly NoteEntry[]
      /** The pictures its words stand under, from before this part of the day (items.ts). */
      under?: readonly NoteEntry[]
      /** Null for a line without a time of its own. */
      at: number | null
      moment?: undefined
    }
  | { moment: Moment; at: number }
)

/** "written later, 2:14 PM CT" on a row whose words are not all from its time: changed since, or a bookmark in the replay. '' for any other. */
export function laterOf(item: DayItem): string {
  if (item.moment) return toldLater(item.moment)
  const changed = item.entries.flatMap((entry) => entry.editedAt ?? [])
  return item.at === null || changed.length === 0 ? '' : writtenLater(item.at, Math.max(...changed))
}

/**
 * A day's rows, the first he wrote first. An old session log's line without a time stands under the
 * line above it. `moments`: what he told Q that is no entry of his already (around.ts `toldApart`).
 */
export function dayItems(day: DayKey, moments: readonly Moment[]): DayItem[] {
  const span = writingSpan(day)
  if (!span) return []
  const items: DayItem[] = entriesBetween(span.from, span.to).map((found) => ({ key: rowKey(found), order: found.entry.at, noteId: found.noteId, entries: [found.entry], at: found.entry.at }))
  for (const { noteId, logDay } of sharedSince(span.from)) {
    if (logDay !== day) continue
    let order = span.from
    for (const [i, entry] of (entriesIn(noteId) ?? []).entries()) {
      if (entry.at === null) items.push({ key: `${noteId}#${i}`, order, noteId, entries: [entry], at: null })
      else order = entry.at
    }
  }
  for (const moment of moments) if (moment.at >= span.from && moment.at < span.to) items.push({ key: `q:${moment.id}`, order: moment.at, moment, at: moment.at })
  return items.sort((a, b) => a.order - b.order)
}

export interface DayParts {
  /** From before the open, for the place of a plan he did not type. */
  early: DayItem[]
  rest: DayItem[]
  /** On the pages of the day's trades already. */
  onTrades: DayItem[]
}

/**
 * `open`: the moment of the open while no typed plan stands for what came before it, else null; a
 * bookmark he made later, of a moment before it, is none of that. `held`: the keys of the rows on his
 * trades' pages.
 */
export function partsOf(items: readonly DayItem[], { open, held }: { open: number | null; held: ReadonlySet<string> }): DayParts {
  const parts: DayParts = { early: [], rest: [], onTrades: [] }
  for (const item of items) {
    const early = open !== null && item.order < open && !(item.moment && receiptOf(item.moment) !== 'live')
    ;(early ? parts.early : held.has(item.key) ? parts.onTrades : parts.rest).push(item)
  }
  return parts
}

/** Made last of all, from the part of the day a list shows: the lines from before the open and those on his trades' pages are taken out first, each by its own time. */
export function dayRows(items: readonly DayItem[]): DayItem[] {
  const rows = itemRows(items, (item) => (item.moment ? null : { noteId: item.noteId, entry: item.entries[0]!, part: ctParts(item.order).day }))
  return rows.map(({ all: [first, ...rest], under }) =>
    first.moment || rest.length + under.length === 0 ? first : { ...first, entries: [first, ...rest].flatMap((item) => (item.moment ? [] : item.entries)), under }
  )
}
