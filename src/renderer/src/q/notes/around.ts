/**
 * His notes around one trade: the entries and pictures of his notes written from a while before
 * the trade's entry to a while after its exit (Journal setup → Times → Notes around a trade, 30
 * minutes each side unless he changed it), each placed against the trade's own times. Pure: the
 * entries come from the one reader of his notes (collect.ts), which takes only notes with q on, so
 * a note switched off or put in the Trash is in none of this. Nothing is kept here either.
 *
 *   tradeSpan(data, zone)          the trade's entry and exit, or null without an entry time
 *   aroundWindow(span, setting)    from how long before the entry to how long after the exit
 *   placeOf(at, span)              'before entry', 'at entry', 'in the trade', 'after exit' ('after entry'
 *                                  with no exit time); for a setup he did not take, 'before the setup',
 *                                  'at the setup', 'after the setup'
 *   placed(found, span)            the found entries, placed, in time order
 *   toldApart(moments, wordsOf)    what he told Q at the chart that no entry holds as its own words
 *   toldAround(moments, entry, …)  what of it belongs on the trade's page
 *   pictureFor(items, span, others)  the one picture among them that stands for a trade with none of its own
 *   draftLines(items)              his words with their times, for a draft he reads before sending
 *
 * A note is never a trade: the calendar's entry is the trade, these are its context, and nothing
 * here makes, counts or changes one.
 */
import { ctParts } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import { ctStamp, ctTime } from '@shared/timeWindow'
import { momentsOf } from '@shared/trades/import/entry'
import { notesAroundOf, type NotesAround } from '@shared/trades/notesAround'
import { NOTES_AROUND_HEADER, type QUOTED_PLACES } from '@shared/trades/quotedNotes'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { receiptOf, writtenTime, type Moment } from '../research/decisions'

/** Where an entry falls against the trade, or against a setup he did not take. */
export type Place = (typeof QUOTED_PLACES)[number]

/** A trade's own times (ms UTC). `tOut` is null when its exit time is not known. */
export interface TradeSpan {
  tIn: number
  tOut: number | null
  /**
   * True when the times are the file's, to the second. A time he typed names a whole minute: the
   * fill came somewhere inside the entry minute he named ("at entry"), and anything written inside
   * the exit minute he named still counts as in the trade.
   */
  exact: boolean
  /** A setup he did not take (a missed setup): there is no trade to be in, only its time. */
  missed: boolean
}

export interface AroundItem {
  noteId: string
  entry: NoteEntry & { at: number }
  /** Its place among the entries of its note written at that same moment (collect.ts `EntryRef.n`). */
  n: number
  place: Place
  /** When its words were changed, well after he wrote them (noteEntries.ts `editedAt`); null when they were not. */
  later: number | null
}

const MINUTE = 60_000

/** The trade's entry and exit: the file's, else the times he gave on the journal's clock. Null without an entry time. */
export function tradeSpan(data: EntryData, zone: string): TradeSpan | null {
  if (data.kind === 'day') return null
  const moments = momentsOf(data, zone)
  if (!moments || !Number.isFinite(moments.tIn)) return null
  return { tIn: moments.tIn, tOut: moments.tOut, exact: !!data.imported, missed: data.missed }
}

/** The end of the trade as notes are placed against it: a typed exit minute runs to its last second. */
const lastMoment = (span: TradeSpan): number | null => (span.tOut === null ? null : span.exact ? span.tOut : span.tOut + MINUTE - 1)

/** From `beforeMin` before the entry to `afterMin` after the exit (after the entry when the exit is not known), both ends included. */
export function aroundWindow(span: TradeSpan, setting: NotesAround): { from: number; to: number } {
  return { from: span.tIn - setting.beforeMin * MINUTE, to: (lastMoment(span) ?? span.tIn) + setting.afterMin * MINUTE }
}

/**
 * Where a moment falls against the trade. Inside an entry minute he typed, the fill may have come
 * before or after it: "at entry", never "in the trade". A setup he did not take has no trade to be
 * in: before it, at it (inside its typed minute), or after it.
 */
export function placeOf(at: number, span: TradeSpan): Place {
  const inEntryMinute = !span.exact && at >= span.tIn && at < span.tIn + MINUTE
  if (span.missed) return at < span.tIn ? 'before the setup' : inEntryMinute ? 'at the setup' : 'after the setup'
  if (at < span.tIn) return 'before entry'
  if (inEntryMinute) return 'at entry'
  const end = lastMoment(span)
  if (end === null) return 'after entry'
  return at <= end ? 'in the trade' : 'after exit'
}

/** The entries found in the window, each placed against the trade, in the order he wrote them. */
export function placed(found: ReadonlyArray<{ noteId: string; entry: NoteEntry & { at: number }; n: number }>, span: TradeSpan): AroundItem[] {
  return found
    .map(({ noteId, entry, n }) => ({ noteId, entry, n, place: placeOf(entry.at, span), later: entry.editedAt ?? null }))
    .sort((a, b) => a.entry.at - b.entry.at)
}

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean)

/**
 * What he told Q that no entry holds as its own words. The rest is listed nowhere a second time: a
 * trade he logged with Q, and a setup he passed on with the idea he told Q before it, which are one
 * "Didn't take it" entry (capture/told.ts). `wordsOf`: an entry's own words, '' when it is not there.
 */
export function toldApart(moments: readonly Moment[], wordsOf: (entryId: string) => string): Moment[] {
  const kept = (m: Moment): boolean => (m.kind === 'pass' && !m.manual) || (m.kind === 'note' && receiptOf(m) === 'live')
  const passed = new Set(moments.flatMap((m) => (m.kind === 'pass' && m.entryId && kept(m) && m.group ? [m.group] : [])))
  return moments.filter((m) => {
    if (m.group && passed.has(m.group)) return false
    if (!m.entryId) return true
    if (kept(m)) return false
    const own = linesOf(wordsOf(m.entryId))
    return !linesOf(m.text).every((line) => own.includes(line))
  })
}

/**
 * What he told Q at the chart that belongs on a trade's page, beside his notes: what is linked to the
 * trade, and from the same stretch as his notes what is linked to none, unless he said that it is not of
 * a trade (`manual`).
 */
export function toldAround(moments: readonly Moment[], { id, data }: Pick<Entry, 'id' | 'data'>, profile: JournalConfig['profile']): Moment[] {
  const span = tradeSpan(data, profile.timeZone)
  const window = span && aroundWindow(span, notesAroundOf(profile))
  return toldApart(moments, (entryId) => (entryId === id ? data.rawText : '')).filter((m) => (m.entryId ? m.entryId === id : !m.manual && window !== null && m.at >= window.from && m.at <= window.to))
}

/** The places in the order a trade's own picture is looked for in: while it was open, then from before it, then after. */
const NEAREST: Readonly<Record<Place, number>> = { 'in the trade': 0, 'at entry': 0, 'at the setup': 0, 'before entry': 1, 'before the setup': 1, 'after entry': 2, 'after exit': 2, 'after the setup': 2 }
const whileOpen = (at: number, span: TradeSpan): boolean => NEAREST[placeOf(at, span)] === 0

/** Whether a picture put in at `at` is another trade's: put in while that one was open, or, before this one's entry, nearer the other one, just closed. */
const ofAnother = (at: number, span: TradeSpan, other: TradeSpan): boolean =>
  !other.missed && (whileOpen(at, other) || (at < span.tIn && other.tIn <= at && at - (other.tOut ?? other.tIn) < span.tIn - at))

/**
 * The picture of his notes that stands for a trade with none of its own: the one nearest its entry,
 * from while it was open, else from before it, else from after; never one of another trade's
 * (`others`).
 */
export function pictureFor(items: readonly AroundItem[], span: TradeSpan, others: readonly TradeSpan[]): AroundItem | null {
  let best: AroundItem | null = null
  const nearer = (a: AroundItem, b: AroundItem): boolean => NEAREST[a.place] < NEAREST[b.place] || (NEAREST[a.place] === NEAREST[b.place] && Math.abs(a.entry.at - span.tIn) < Math.abs(b.entry.at - span.tIn))
  for (const item of items) {
    if (item.entry.kind !== 'picture' || !item.entry.attachmentId) continue
    if (!whileOpen(item.entry.at, span) && others.some((other) => ofAnother(item.entry.at, span, other))) continue
    if (best === null || nearer(item, best)) best = item
  }
  return best
}

/**
 * A row's key on the trade's page: its note, and its place among that note's entries of its kind
 * and picture written at that moment (`n`), so two pictures pasted or dropped at once, or a line
 * pasted with thousands of others, never share one.
 */
export const rowKey = (item: Pick<AroundItem, 'noteId' | 'entry' | 'n'>): string => `${item.noteId}:${item.entry.kind}:${item.entry.at}:${item.entry.attachmentId ?? ''}:${item.n}`

/** How many entries the trade's page shows before Show all: one paste can write thousands at once. */
export const SHOWN = 40

/** The entries the trade's page shows: the first SHOWN, or all once he asked; and how many more there are. */
export function firstShown<T>(items: readonly T[], all: boolean): { shown: readonly T[]; more: number } {
  const shown = all ? items : items.slice(0, SHOWN)
  return { shown, more: items.length - shown.length }
}

/** "9:31 AM CT", or "Dec 16, 11:40 PM CT" when written on another Chicago day than the entry. */
export function aroundTime(at: number, span: TradeSpan): string {
  return ctParts(at).day === ctParts(span.tIn).day ? ctTime(at) : ctStamp(at)
}

/** "written later, 2:14 PM CT" (with the date when on another day than `at`). */
export const writtenLater = (at: number, later: number): string => `written later, ${ctParts(later).day === ctParts(at).day ? ctTime(later) : ctStamp(later)}`

/** The same for an entry whose words were changed well after he wrote them, else ''. */
export const laterText = ({ entry, later }: Pick<AroundItem, 'entry' | 'later'>): string => (later === null ? '' : writtenLater(entry.at, later))

/** The same for what he told Q: a bookmark made while he watched the replay stands at the moment it is of. '' when he said it then. */
export function toldLater(moment: Moment): string {
  const receipt = receiptOf(moment)
  return receipt === 'live' ? '' : receipt === 'unknown' ? 'written time unknown' : writtenLater(moment.at, writtenTime(moment)!)
}

/**
 * The first line of the block in a draft. With the lines in an entry's own form that `draftLines`
 * writes under it, it is how the chat knows a message carries his notes (coach.ts keeps it from a
 * cloud model, and a follow-up that quotes them stays a follow-up), and how every reader of his
 * words knows which lines quote his notes (shared/trades/quotedNotes.ts), with this line or without.
 */
export { NOTES_AROUND_HEADER }

/** One entry's words at most this long in a draft, and the block at most this long. */
const MAX_ENTRY = 400
const MAX_BLOCK = 2_400

const clip = (text: string, length: number): string => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)

/**
 * His words with their times, one line to each entry, under NOTES_AROUND_HEADER: "9:31 AM CT,
 * before entry: Drew the range…". Text entries only (pictures stay on the trade's page). Empty when
 * there are none. A long block stops at a whole line and says how many entries it left out.
 */
export function draftLines(items: readonly AroundItem[], span: TradeSpan): string {
  const lines: string[] = []
  let length = NOTES_AROUND_HEADER.length
  const words = items.filter((item) => item.entry.kind === 'text' && item.entry.text?.trim())
  for (const [i, item] of words.entries()) {
    const later = item.later === null ? '' : ` (${laterText(item)})`
    const line = `${aroundTime(item.entry.at, span)}, ${item.place}${later}: ${clip(item.entry.text!.replace(/\s*\n\s*/g, ' ').trim(), MAX_ENTRY)}`
    if (length + line.length + 1 > MAX_BLOCK) {
      lines.push(`and ${words.length - i} more ${words.length - i === 1 ? 'entry' : 'entries'} on the trade's page.`)
      break
    }
    lines.push(line)
    length += line.length + 1
  }
  return lines.length ? [NOTES_AROUND_HEADER, ...lines].join('\n') : ''
}

/** "2 before entry, 1 in the trade": how many of each, in the order of the trade. */
export function placeCounts(items: readonly AroundItem[]): string {
  const order: Place[] = ['before the setup', 'at the setup', 'after the setup', 'before entry', 'at entry', 'in the trade', 'after entry', 'after exit']
  return order
    .map((place) => [place, items.filter((item) => item.place === place).length] as const)
    .filter(([, n]) => n > 0)
    .map(([place, n]) => `${n} ${place}`)
    .join(', ')
}
