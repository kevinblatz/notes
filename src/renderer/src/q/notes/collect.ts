/**
 * Q's one reader of his notes, for his market reads ("q has seen this before") and for "what
 * happened between X and Y". Every note it reads comes through the q switch (`qNotes`,
 * shared/qSwitch.ts): only live notes with q on. Nothing is kept: the entries and reads are worked
 * out in memory from the notes as they are, remembered while the notes object is the same and per
 * note while its revision is, so a note switched off or put in the Trash is gone from every
 * answer at once, old answers included (they hold ids and times only and ask here for the words).
 * An old answer finds its entry or read again by when it was written, wherever it sits now: a line
 * added, deleted or moved above it changes nothing, and one that is gone is gone, never replaced
 * by another.
 *
 *   sharedCount()                   how many notes Q may read
 *   noteShared(id)                  'on', 'off' (q switch off) or 'gone' (deleted or in the Trash)
 *   noteExtra(id)                   what is kept with a shared note beside its words; empty for any other
 *   allReads()                      every read of every shared note (reads.ts)
 *   readsIn(id), entriesIn(id)      one shared note's reads and entries; null when not shared
 *   entryAt(id, ref)                one entry, found again by its kind and time
 *   itemOf(id, entry)               the pictures and words it stands together with (shared/pictureWords.ts)
 *   pictureAt(id, entry)            the note's content and which of its pictures this one is, to open it large
 *   readAt(id, at, timeKnown)       one read, found again by its time
 *   entriesBetween(from, to)        the timed entries and pictures written in [from, to)
 *   sharedSince(from)               the shared notes changed since then, for the readers of a day (dayNotes.ts)
 *   notesAroundTrade(data, config)  the entries and pictures written around one trade, placed against it (around.ts)
 *   readsBefore(at, zone)           his market reads written before `at` since the session before closed, no word of them at or after it
 *   readsBeforeReady(moments, zone) `readsBefore` for many moments made ready in short pieces, for a search over every trade
 *   chartsBefore(at, zone)          the pictures he had put in them by then, in the same stretch
 *   pictureIds()                    every picture of theirs with a time
 *   noteName(id)                    the shared note's name, as the board shows it
 *   besideQ()                       the note open when Q came to the front, for "this"
 *   notesVersion()                  a number that changes with the notes
 *   useShared()                     for views: draws again whenever the notes change
 */
import { CT } from '@shared/bias/clock'
import { EDIT_GRACE_MS } from '@shared/content'
import { entriesOf, type NoteEntry } from '@shared/noteEntries'
import { itemsOf, type NoteItem } from '@shared/pictureWords'
import { qHeading, qNotes } from '@shared/qSwitch'
import { saysPractice } from '@shared/reading/whose'
import { dayOfLog, SESSION_LOG_FIELD } from '@shared/sessionLog'
import { notesAroundOf } from '@shared/trades/notesAround'
import { isDayKey, momentOf, tradingDayAt } from '@shared/trades/time'
import type { DayKey, EntryData, JournalConfig } from '@shared/trades/types'
import type { Note, RichDoc } from '@shared/types'
import { idleMoment } from '../../lib/idle'
import { getState, useStore } from '../../state/store'
import { aroundWindow, placed, tradeSpan, type AroundItem } from './around'
import { hisWords, readsOf, readWords, type MarketReadItem } from './reads'

/**
 * What a note holds. One that cannot be read (a bug, one odd line) takes no other with it: it counts
 * as one line without a time, its bare words.
 */
function entriesFrom(note: Note): NoteEntry[] {
  const log = note.extra[SESSION_LOG_FIELD]
  try {
    return entriesOf(note.content, typeof log === 'string' ? { sessionLogDate: log } : {})
  } catch (error) {
    void import('../../lib/problems').then(({ reportProblem }) => reportProblem('a note, read by its lines', error))
    const text = note.plainText.trim()
    return text ? [{ index: 0, kind: 'text', at: null, atSource: null, end: 0, text }] : []
  }
}

/** Whether Q may read a note. One of which that cannot be told (a bug, one odd name) it may not, and it stops nothing that waits for the others: the whole window hears of a change through here. */
function switchedOn(note: Note): boolean {
  try {
    return qNotes([note]).length > 0
  } catch (error) {
    void import('../../lib/problems').then(({ reportProblem }) => reportProblem('the q switch of a note', error))
    return false
  }
}

/** When the first and the latest timed entry of a note were written; null when none has a time. */
function writtenIn(entries: readonly NoteEntry[]): { first: number; last: number } | null {
  let first = Infinity
  let last = -Infinity
  for (const entry of entries) {
    if (entry.at === null) continue
    first = Math.min(first, entry.at)
    last = Math.max(last, entry.at)
  }
  return first <= last ? { first, last } : null
}

/** A note Q may read. What it holds is worked out the first time it is asked for: all of a year's notes at once would hold the window up. */
class Shared {
  note: Note
  reads: MarketReadItem[] | null = null
  /** A replay, a sim or a backtest is named in it: which of its lines are his is then worked out over all of them. */
  practice?: boolean
  /**
   * The reads of some of its entries (readsBefore: those he had written before a moment), by which
   * entries, each worked out the first time it is asked for. Gone with the note's revision.
   */
  partReads?: Map<string, ReadonlyArray<{ at: number; words: string }>>
  private held: NoteEntry[] | null = null
  private paired: Map<NoteEntry, NoteItem> | null = null
  private span: { first: number; last: number } | null | undefined = undefined

  constructor(note: Note) {
    this.note = note
  }

  get entries(): NoteEntry[] {
    return (this.held ??= entriesFrom(this.note))
  }

  /** By entry, what it stands together with. In a note that cannot be read by its blocks each stands alone. */
  get items(): ReadonlyMap<NoteEntry, NoteItem> {
    if (this.paired) return this.paired
    this.paired = new Map()
    try {
      for (const item of itemsOf(this.note.content, this.entries)) for (const entry of [...item.pictures, ...item.words]) this.paired.set(entry, item)
    } catch {
      this.paired.clear()
    }
    return this.paired
  }

  /** Whether some of it may have been written in [from, to). The notes of other days are left out by it, unread. */
  writtenWithin(from: number, to: number): boolean {
    if (this.span === undefined) this.span = writtenIn(this.entries)
    return this.span !== null && this.span.last >= from && this.span.first < to
  }
}

let lastNotes: Record<string, Note> | null = null
/** Every note as last seen, by id: whether Q may read it, and if so what it holds. */
let seen = new Map<string, { revision: number; shared: Shared | null }>()
let shared = new Map<string, Shared>()
/** Counts each time the notes changed, so a view knows to look again. */
let version = 0

/** The notes Q may read now: asked of the switch again only for a note whose revision changed. */
function sharedNotes(): Map<string, Shared> {
  const all = getState().notes
  if (all === lastNotes) return shared
  const nextSeen = new Map<string, { revision: number; shared: Shared | null }>()
  const next = new Map<string, Shared>()
  for (const note of Object.values(all)) {
    // Moving a note to the Trash does not raise its revision, so what was known of it is not asked.
    if (note.deletedAt !== null) continue
    const known = seen.get(note.id)
    let item = known && known.revision === note.revision ? known.shared : undefined
    if (item === undefined) item = switchedOn(note) ? new Shared(note) : null
    else if (item) item.note = note
    nextSeen.set(note.id, { revision: note.revision, shared: item })
    if (item) next.set(note.id, item)
  }
  lastNotes = all
  seen = nextSeen
  shared = next
  version++
  return next
}

function readsOfShared(item: Shared): MarketReadItem[] {
  item.reads ??= readsOf(item.note.id, item.entries, item.note.createdAt)
  return item.reads
}

/** The longest one piece of the reading goes on for: a key he presses meanwhile waits for it. */
const PIECE_MS = 8

/**
 * Every shared note's reads worked out in the browser's idle moments, a few at a time: the first
 * look at a year of notes is most of a second of work, and it must never land between two keys.
 */
export async function readsReady(): Promise<void> {
  for (;;) {
    const left = [...sharedNotes().values()].filter((item) => item.reads === null)
    if (left.length === 0) return
    await idleMoment()
    const until = performance.now() + PIECE_MS
    for (const item of left) {
      readsOfShared(item)
      if (performance.now() >= until) break
    }
  }
}

export function sharedCount(): number {
  return sharedNotes().size
}

/** Whether Q may read a note: 'off' when its q switch is off, 'gone' when it is deleted or in the Trash. */
export function noteShared(noteId: string): 'on' | 'off' | 'gone' {
  if (sharedNotes().has(noteId)) return 'on'
  return getState().notes[noteId] ? 'off' : 'gone'
}

export function allReads(): MarketReadItem[] {
  return [...sharedNotes().values()].flatMap(readsOfShared)
}

export function readsIn(noteId: string): MarketReadItem[] | null {
  const item = sharedNotes().get(noteId)
  return item ? readsOfShared(item) : null
}

export function entriesIn(noteId: string): NoteEntry[] | null {
  return sharedNotes().get(noteId)?.entries ?? null
}

/**
 * How an answer keeps an entry: its kind, its time and its picture, and its place among the note's
 * entries of that kind written at that same moment (one paste writes several) when not the first.
 */
export interface EntryRef {
  kind: NoteEntry['kind']
  at: number
  attachmentId?: string
  n?: number
}

/** The entries of a note written at the moment of `ref`, of its kind (and its picture), in the note's order. */
const twins = (entries: readonly NoteEntry[], ref: EntryRef): NoteEntry[] =>
  entries.filter((entry) => entry.kind === ref.kind && entry.at === ref.at && (ref.kind === 'text' || entry.attachmentId === ref.attachmentId))

/** One entry of a shared note, found again by its time wherever it is now; null when the note is not shared or no entry has that time any more. */
export function entryAt(noteId: string, ref: EntryRef): NoteEntry | null {
  const entries = entriesIn(noteId)
  return entries ? (twins(entries, ref)[ref.n ?? 0] ?? null) : null
}

/** His picture and the words under it, as one: what an entry of a shared note stands together with; null for one that is no longer the note's. */
export function itemOf(noteId: string, entry: NoteEntry): NoteItem | null {
  return sharedNotes().get(noteId)?.items.get(entry) ?? null
}

/** Where a picture of a shared note is: the note's content, and which of its pictures it is; null when it is no longer there. */
export function pictureAt(noteId: string, entry: NoteEntry): { doc: RichDoc; nth: number } | null {
  const item = sharedNotes().get(noteId)
  const nth = item ? item.entries.filter((one) => one.kind === 'picture' && one.attachmentId).indexOf(entry) : -1
  return item && nth >= 0 ? { doc: item.note.content, nth } : null
}

/** One read of a shared note, found again by its time (a note's one read with no times, by the note's); null when the note is not shared or the read is no longer there. */
export function readAt(noteId: string, at: number, timeKnown: boolean): MarketReadItem | null {
  return readsIn(noteId)?.find((read) => read.at === at && read.timeKnown === timeKnown) ?? null
}

/**
 * The entries and pictures of the shared notes written in [from, to), each with its place among its
 * twins (`EntryRef.n`, worked out in one pass over each note: one paste can write thousands of
 * entries at one moment); an entry whose time is not known is not placed.
 */
export function entriesBetween(from: number, to: number): Array<{ noteId: string; entry: NoteEntry & { at: number }; n: number }> {
  const found: Array<{ noteId: string; entry: NoteEntry & { at: number }; n: number }> = []
  for (const [noteId, item] of sharedNotes()) {
    if (!changedSince(item, from) || !item.writtenWithin(from, to)) continue
    const seen = new Map<string, number>()
    for (const entry of item.entries) {
      // Twins share their moment, so they are all in the stretch or all out of it: only the
      // entries in it are counted, and an entry outside it costs a comparison.
      if (entry.at === null || entry.at < from || entry.at >= to) continue
      // Its twins (`twins`): the entries of its kind, and its picture, written at that same moment.
      const key = `${entry.kind}|${entry.at}|${entry.kind === 'picture' ? (entry.attachmentId ?? '') : ''}`
      const n = seen.get(key) ?? 0
      seen.set(key, n + 1)
      found.push({ noteId, entry: entry as NoteEntry & { at: number }, n })
    }
  }
  return found.sort((a, b) => a.entry.at - b.entry.at)
}

/** Whether a note can hold something written at or after `from`: one last changed before it cannot (a day before, for a computer's clock set right since). */
const changedSince = (item: Shared, from: number): boolean => item.note.updatedAt >= from - 86_400_000

/** A shared note, for the readers of a day (dayNotes.ts). */
export interface SharedNote {
  noteId: string
  /** The day it is the session log of (shared/sessionLog.ts `dayOfLog`), or null: any other note. */
  logDay: DayKey | null
  /** Another object once the note is changed: what is worked out from the note is kept by it. */
  held: object
}

/** The shared notes that can hold something written at or after `from`. */
export function sharedSince(from: number): SharedNote[] {
  const found: SharedNote[] = []
  for (const [noteId, item] of sharedNotes()) {
    if (!changedSince(item, from)) continue
    const log = item.note.extra[SESSION_LOG_FIELD]
    found.push({ noteId, logDay: typeof log === 'string' && isDayKey(log) ? dayOfLog(log, item.note.createdAt) : null, held: item })
  }
  return found
}

/**
 * His notes around one trade (around.ts): the entries and pictures of the shared notes written from
 * his setting's minutes before the entry to its minutes after the exit, both ends included, each
 * placed against the trade. None for a trade with no entry time; an entry whose time is not known
 * is not placed.
 */
export function notesAroundTrade(data: EntryData, config: Pick<JournalConfig, 'profile'>): AroundItem[] {
  const span = tradeSpan(data, config.profile.timeZone)
  if (!span) return []
  const { from, to } = aroundWindow(span, notesAroundOf(config.profile))
  return placed(entriesBetween(from, to + 1), span)
}

/** Longer than any trading day: Friday's runs from Thursday's evening open over the weekend. */
const TRADING_DAY_SPAN_MS = 4 * 86_400_000
const MINUTE_MS = 60_000
/** The session closes at 4 PM on the Chicago clock (the 4–5 PM halt, and Friday's close for the weekend). */
const SESSION_CLOSE_MIN = 16 * 60

/**
 * The first minute of the trading day of `at` on `zone`'s clock. The trading day only ever moves
 * forward, and moves on a whole minute, so the minute it began is found by halving the span before
 * `at`: a few readings of the clock, not one for every entry.
 */
function tradingDayStart(at: number, zone: string): number {
  const day = tradingDayAt(at, zone)
  let before = Math.floor((at - TRADING_DAY_SPAN_MS) / MINUTE_MS)
  let within = Math.floor(at / MINUTE_MS)
  while (within - before > 1) {
    const mid = before + Math.floor((within - before) / 2)
    if (tradingDayAt(mid * MINUTE_MS, zone) === day) within = mid
    else before = mid
  }
  return within * MINUTE_MS
}

/**
 * Where his reads for a moment begin: when the session before it closed, 4 PM on the Chicago clock
 * of the trading day before (Friday's for the day that opens on Sunday evening). What he wrote
 * while the market was closed, in the 4–5 PM halt or over the weekend, is on the trading day that
 * just ended, whose trades were all over: it is read for the next session's. Read on the Chicago
 * clock, never as a fixed number of hours, so a weekend that changes the clocks is no different.
 * Never later than the first minute of the trading day of `at`.
 */
export function readsFrom(at: number, zone: string): number {
  const start = tradingDayStart(at, zone)
  const close = momentOf(tradingDayAt(start - MINUTE_MS, zone), SESSION_CLOSE_MIN, CT)
  return Number.isFinite(close) ? Math.min(start, close) : start
}

/**
 * Whether every word of an entry is sure to have been written before `at`: a line with its written
 * time kept, begun more than EDIT_GRACE_MS before `at`, whose words no mark says were changed at or
 * after it. Words added to a line within that grace of starting it carry no mark (the editor's
 * entryTimes.ts), so a line begun closer to `at` may hold words written after it; a line from
 * before times were kept (a session log's own clock included) carries none at all, whenever it was
 * changed. Neither is sure.
 */
export function provablyBefore(entry: NoteEntry, at: number): boolean {
  return entry.atSource === 'written' && entry.at !== null && entry.at < at - EDIT_GRACE_MS && (entry.editedAt === undefined || entry.editedAt < at)
}

/**
 * His market reads (reads.ts) in his shared notes written since the session before `at` closed
 * (`readsFrom`), the oldest read first: what he had read of the market before that moment, for
 * Similar setups (matches/search.ts). Only the entries he had provably written before `at`
 * (`provablyBefore`) are read, and they alone make the reads: which of their words are a read, and
 * where a read begins, are as the notes stood then. A line written or changed at or after `at`,
 * below his lines, above them or between them, changes none of it.
 */
export function readsBefore(at: number, zone: string): string[] {
  const start = readsFrom(at, zone)
  const found: Array<{ at: number; words: string }> = []
  for (const item of sharedNotes().values()) {
    // A note with nothing written since then, or nothing yet at that moment, has no read of it.
    if (!item.writtenWithin(start, at)) continue
    const picked: number[] = []
    for (const [i, entry] of item.entries.entries())
      if (entry.kind === 'text' && entry.text?.trim() && entry.at !== null && entry.at >= start && provablyBefore(entry, at)) picked.push(i)
    if (!picked.length) continue
    // The line that starts a replay can stand above the ones picked; one written later never counts.
    item.practice ??= item.entries.some((entry) => entry.kind === 'text' && !!entry.text && saysPractice(entry.text))
    const written = item.practice ? item.entries.filter((entry) => entry.kind === 'text' && provablyBefore(entry, at)) : null
    const key = picked.join(',') + (written ? `|${written.map((entry) => entry.index).join(',')}` : '')
    item.partReads ??= new Map()
    let reads = item.partReads.get(key)
    if (!reads) {
      const chosen = picked.map((i) => item.entries[i]!)
      reads = readsOf(item.note.id, chosen, item.note.createdAt, hisWords(written ?? chosen)).map((read) => ({ at: read.at, words: readWords(read) }))
      item.partReads.set(key, reads)
    }
    found.push(...reads)
  }
  return found.sort((a, b) => a.at - b.at).map((read) => read.words)
}

/** The longest piece of reading he waits for himself (a search he asked for): longer than an idle one, and still nothing he can feel. */
const ASKED_PIECE_MS = 24

/**
 * `readsBefore` for each of these moments, worked out and kept, with the window free between the
 * pieces: a search asks for the reads before every trade, and with years of notes that is seconds of work.
 */
export async function readsBeforeReady(moments: readonly number[], zone: string, signal?: AbortSignal): Promise<void> {
  let until = performance.now() + ASKED_PIECE_MS
  for (const at of moments) {
    if (performance.now() >= until) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (signal?.aborted) return
      until = performance.now() + ASKED_PIECE_MS
    }
    readsBefore(at, zone)
  }
}

type TimedPicture = NoteEntry & { at: number; attachmentId: string }
/** Every picture of the shared notes whose own time was kept, by that time: worked out once for each change of the notes. */
let charted: { of: Map<string, Shared>; pictures: TimedPicture[] } | null = null
function timedPictures(): TimedPicture[] {
  const of = sharedNotes()
  if (charted?.of !== of) {
    const pictures = [...of.values()].flatMap((item) =>
      item.entries.filter((entry): entry is TimedPicture => entry.kind === 'picture' && entry.atSource === 'written' && entry.at !== null && !!entry.attachmentId)
    )
    charted = { of, pictures: pictures.sort((a, b) => a.at - b.at) }
  }
  return charted.pictures
}

/**
 * The pictures he had put in his shared notes before `at`, since the session before it closed
 * (`readsFrom`), the latest first: his charts from before an entry, for Similar setups
 * (matches/search.ts). A picture is whole the moment it is put in, so its own kept time is enough;
 * a drawing of his is left out, because he can go on drawing on it after that.
 */
export function chartsBefore(at: number, zone: string): Array<{ attachmentId: string; at: number; caption: string }> {
  const pictures = timedPictures()
  const from = readsFrom(at, zone)
  const found: Array<{ attachmentId: string; at: number; caption: string }> = []
  let i = firstFrom(pictures, at)
  while (--i >= 0 && pictures[i]!.at >= from) {
    const { attachmentId, at: put, caption = '', drawn } = pictures[i]!
    if (!drawn) found.push({ attachmentId, at: put, caption })
  }
  return found
}

/** The place of the first picture put in at or after `at`, in a list by time. */
function firstFrom(pictures: readonly TimedPicture[], at: number): number {
  let [low, high] = [0, pictures.length]
  while (low < high) {
    const mid = (low + high) >> 1
    if (pictures[mid]!.at < at) low = mid + 1
    else high = mid
  }
  return low
}

export const pictureIds = (): string[] => timedPictures().map((picture) => picture.attachmentId)

/** The shared note's name as the board shows it ("12/17 trades"), or null. */
export function noteName(noteId: string): string | null {
  const item = sharedNotes().get(noteId)
  return item ? qHeading(item.note) || null : null
}

/** The note he is in, or the one he was in when Q came to the front; null when there was none. */
export function besideQ(): string | null {
  const { tab, view, noteBesideQ } = getState()
  return tab === 'notes' && view.mode === 'note' ? view.noteId : noteBesideQ
}

/** What is kept with a shared note beside its words (its q switch, "Not a missed trade"). */
export const noteExtra = (noteId: string): Note['extra'] => (noteShared(noteId) === 'on' ? (getState().notes[noteId]?.extra ?? {}) : {})

/** A number that changes with the notes: what was worked out from them is as good as this is the same. */
export function notesVersion(): number {
  sharedNotes()
  return version
}

/** For views that show what Q read: draws again whenever the notes change, and gives a number that changes with them. */
export function useShared(): number {
  useStore((s) => s.notes)
  return notesVersion()
}
