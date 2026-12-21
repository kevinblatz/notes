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
 *   allReads()                      every read of every shared note (reads.ts)
 *   readsIn(id), entriesIn(id)      one shared note's reads and entries; null when not shared
 *   entryAt(id, ref)                one entry, found again by its kind and time
 *   readAt(id, at, timeKnown)       one read, found again by its time
 *   entriesBetween(from, to)        the timed entries and pictures written in [from, to)
 *   notesAroundTrade(data, config)  the entries and pictures written around one trade, placed against it (around.ts)
 *   wordsBefore(from, at)           the words he wrote in [from, at), none changed at or after `at`
 *   noteName(id)                    the shared note's name, as the board shows it
 *   besideQ()                       the note open when Q came to the front, for "this"
 *   useShared()                     for views: draws again whenever the notes change
 */
import { entriesOf, type NoteEntry } from '@shared/noteEntries'
import { qHeading, qNotes } from '@shared/qSwitch'
import { SESSION_LOG_FIELD } from '@shared/sessionLog'
import { notesAroundOf } from '@shared/trades/notesAround'
import type { EntryData, JournalConfig } from '@shared/trades/types'
import type { Note } from '@shared/types'
import { getState, useStore } from '../../state/store'
import { aroundWindow, placed, tradeSpan, type AroundItem } from './around'
import { readsOf, type MarketReadItem } from './reads'

interface Shared {
  note: Note
  entries: NoteEntry[]
  /** Worked out the first time they are asked for. */
  reads: MarketReadItem[] | null
}

let lastNotes: Record<string, Note> | null = null
/** Every note as last seen, by id: whether Q may read it, and if so what it holds. */
let seen = new Map<string, { revision: number; shared: Shared | null }>()
let shared = new Map<string, Shared>()
/** Counts each time the notes changed, so a view knows to look again. */
let version = 0

/** The notes Q may read now, each with its entries: asked of the switch again only for a note whose revision changed. */
function sharedNotes(): Map<string, Shared> {
  const all = getState().notes
  if (all === lastNotes) return shared
  const nextSeen = new Map<string, { revision: number; shared: Shared | null }>()
  const next = new Map<string, Shared>()
  for (const note of Object.values(all)) {
    const known = seen.get(note.id)
    let item = known && known.revision === note.revision ? known.shared : undefined
    if (item === undefined) {
      const log = note.extra[SESSION_LOG_FIELD]
      item = qNotes([note]).length > 0 ? { note, entries: entriesOf(note.content, typeof log === 'string' ? { sessionLogDate: log } : {}), reads: null } : null
    } else if (item) item.note = note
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

/** One read of a shared note, found again by its time (a note's one read with no times, by the note's); null when the note is not shared or the read is no longer there. */
export function readAt(noteId: string, at: number, timeKnown: boolean): MarketReadItem | null {
  return readsIn(noteId)?.find((read) => read.at === at && read.timeKnown === timeKnown) ?? null
}

/** The entries and pictures of the shared notes written in [from, to), each with its place among its twins (`EntryRef.n`); an entry whose time is not known is not placed. */
export function entriesBetween(from: number, to: number): Array<{ noteId: string; entry: NoteEntry & { at: number }; n: number }> {
  const found: Array<{ noteId: string; entry: NoteEntry & { at: number }; n: number }> = []
  for (const [noteId, item] of sharedNotes()) {
    for (const entry of item.entries) {
      if (entry.at === null || entry.at < from || entry.at >= to) continue
      const timed = entry as NoteEntry & { at: number }
      found.push({ noteId, entry: timed, n: twins(item.entries, timed).indexOf(entry) })
    }
  }
  return found.sort((a, b) => a.entry.at - b.entry.at)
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

/**
 * The words he wrote in his shared notes from `from` up to `at`, oldest first: what he had written
 * down before that moment. An entry whose words were changed at or after `at` is left out, so
 * nothing he wrote later is taken for what he had written before.
 */
export function wordsBefore(from: number, at: number): string[] {
  if (!(from < at)) return []
  return entriesBetween(from, at).flatMap(({ entry }) => (entry.kind === 'text' && entry.text?.trim() && (entry.editedAt === undefined || entry.editedAt < at) ? [entry.text] : []))
}

/** The shared note's name as the board shows it ("12/17 trades"), or null. */
export function noteName(noteId: string): string | null {
  const item = sharedNotes().get(noteId)
  return item ? qHeading(item.note) || null : null
}

/** The note open in the editor, or the one that was open when Q came to the front; null when none was. */
export function besideQ(): string | null {
  const { view, noteBesideQ } = getState()
  return view.mode === 'note' ? view.noteId : noteBesideQ
}

/** For views that show what Q read: draws again whenever the notes change, and gives a number that changes with them. */
export function useShared(): number {
  useStore((s) => s.notes)
  sharedNotes()
  return version
}
