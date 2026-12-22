/**
 * The trade journal's window state: a store of its own, beside the notes' store.
 *
 * CONTRACT for the views (stage B). Read with `useTrades(selector)` or the hooks in select.ts;
 * change things only through actions.ts. What is here:
 *
 *   loaded, loadError   the journal is fetched on first use of the Trades tab (`ensureJournalLoaded`).
 *   entries             every live entry that is NOT a draft, by id. Its identity changes only when
 *                       an entry changes, so lists memoised on it stay put while he types in the box.
 *   draft               the unsent text and pictures of the box: a real stored entry (`data.draft`),
 *                       at most one, kept out of `entries` so that typing never recomputes a list.
 *   days                each trading day's own record (EntryData.kind 'day': his words about the day, its pictures,
 *                       its notes), by slot (shared/trades/book.ts `daySlot`): an Eval page under its bare day, a
 *                       Funded page under 'funded|<day>', so the two calendars' pages of one date never meet. Real
 *                       stored entries, kept out of `entries` as the draft is, so no list, count or figure ever
 *                       holds one. Read with select.ts `useDayRecord`, change with actions.ts `updateDay`.
 *   dayExtras           further records of a day that already has one in the same calendar (a backup brought a
 *                       second), by slot: the oldest is the day's; the others wait here until the day's next change
 *                       adds their words and pictures.
 *   config              the JournalConfig, `config.ui` included (view, lens, arrangement, tint, stats page, and
 *                       the calendar showing: Eval | Funded, select.ts `showingBook`).
 *
 * Both calendars live in `entries` and `days` together: a flip of Eval | Funded changes only
 * `config.ui` and the pages open (actions.ts `flipBook`), so Q, which reads everything, still
 * knows everything. Each view of the calendar starts from select.ts `bookEntries`.
 *   pages               the pages open over the strip, the one showing last. Empty: the strip's view shows.
 *   cameFrom            the way back when opening something of the other calendar flipped it (`WayBack`), newest last.
 *   setup               the Journal setup sheet's open section, or null.
 *   setupList           the list the Lists section opens on (from a picker's "Edit list…"), or null.
 *   search              the Log's search text (never stored).
 *   undo                the journal's own undo stack (30 deep), newest last.
 *   saving              ids of entries with a write waiting or in flight; `failed` those whose last write failed.
 *
 * Nothing derived is kept here: lists, sums and facets are worked out by select.ts.
 */
import { create } from 'zustand'
import { slotOfRecord, type DaySlot } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { MAX_SHOTS, emptyDayNotes, tooLong } from '@shared/trades/sanitize'
import type { Book, DayKey, DayNotes, Entry, EntryData, JournalConfig } from '@shared/trades/types'

/** A page over the strip, in the note editor's Back-bar pattern. */
export type TradesPage =
  | { kind: 'entry'; entryId: string }
  | { kind: 'day'; day: DayKey }
  | { kind: 'study'; ids: string[]; index: number }
  | { kind: 'compare'; pinnedId: string; otherIds: string[] }
  /** Going through trades that need notes, one at a time (IMPORT.md 5.3). */
  | { kind: 'walk'; ids: string[]; index: number }

/**
 * Where Back leads from a page that flipped Eval | Funded to open (a look-alike in the other
 * calendar): the calendar he was on and the pages he had open there. `depth`: how many pages are
 * open with that page showing; Back from any page above it is an ordinary Back.
 */
export interface WayBack {
  book: Book
  pages: TradesPage[]
  depth: number
}

/** The sections of the Journal setup sheet (spec 6.8). */
export type SetupSection = 'accounts' | 'groups' | 'rules' | 'lists' | 'times' | 'you'
export const SETUP_SECTIONS: readonly SetupSection[] = ['accounts', 'groups', 'rules', 'lists', 'times', 'you']

/** The four word lists of the Lists section ("Edit list…" in a picker opens on the right one). */
export type SetupList = 'setups' | 'confluences' | 'states' | 'mistakes'

/** One step Ctrl+Z in Trades takes back. */
export type JournalUndo =
  /** An entry moved to Trash: undo restores it. */
  | { kind: 'trash'; id: string; label: string }
  /** An entry changed: undo saves the earlier data back ("Filled 10 from your words", "Name them", bulk changes). */
  | { kind: 'data'; id: string; before: EntryData; label: string }
  /**
   * Several entries made or changed in one go (an import, a day's write-up placed on its trades):
   * undo takes all of it back. `clock` is set when the same step changed the journal's clock
   * (actions.ts `switchClock`): undo puts the clock and the windows back as well.
   */
  | { kind: 'batch'; label: string; made: string[]; changed: Array<{ id: string; before: EntryData; /** What the step left (as stored): parts changed since are his later work, and undo keeps them. */ after?: EntryData }>; clock?: ClockChange; /** Entries the step moved to the Trash (a run split into its trades): undo brings them back. */ trashed?: string[]; /** Entries the step brought back from the Trash (an import, a restore that took another's place): undo returns them. */ back?: string[] }

/** A change of the journal's clock, as its undo needs it. */
export interface ClockChange {
  from: string
  to: string
  /** The moment the windows were moved at (the two clocks' difference on that day). */
  at: number
  /** `profile.clockChecked` as it was before. */
  wasChecked: boolean | undefined
}

export const MAX_JOURNAL_UNDO = 30

export interface TradesState {
  loaded: boolean
  /** Why the journal could not be fetched; null while it has not failed. */
  loadError: string | null
  entries: Record<string, Entry>
  draft: Entry | null
  /** Each day's own record, by slot (book.ts `daySlot`: the bare day in Eval, 'funded|<day>' in Funded). Never in `entries`. */
  days: Record<DaySlot, Entry>
  /** Other records of a day that has one already in the same calendar, oldest first, by slot: added to the day's on its next change. */
  dayExtras: Record<DaySlot, Entry[]>
  config: JournalConfig
  pages: TradesPage[]
  cameFrom: WayBack[]
  setup: SetupSection | null
  /** The list the Lists section should open on, when he came from a picker's "Edit list…"; null otherwise. */
  setupList: SetupList | null
  /** The import sheet: null while closed; open with the files handed to it (none: it asks for them itself). */
  importing: { files: ImportFile[] } | null
  search: string
  undo: JournalUndo[]
  saving: Record<string, true>
  failed: Record<string, true>
}

/** A platform's file as the import takes it: its name and its text. */
export interface ImportFile {
  name: string
  text: string
}

function emptyState(): TradesState {
  return {
    loaded: false,
    loadError: null,
    entries: {},
    draft: null,
    days: {},
    dayExtras: {},
    // Only until the stored config arrives; nothing is drawn from it before `loaded`.
    config: defaultJournalConfig(),
    pages: [],
    cameFrom: [],
    setup: null,
    setupList: null,
    importing: null,
    search: '',
    undo: [],
    saving: {},
    failed: {}
  }
}

export const useTrades = create<TradesState>(() => emptyState())

export const getTrades = useTrades.getState
export const setTrades = useTrades.setState

/** Back to nothing loaded (after an import replaced the journal). */
export function clearTrades(): void {
  useTrades.setState(emptyState(), true)
}

/** The page showing, or null when the strip's view is. */
export function topPage(state: TradesState = getTrades()): TradesPage | null {
  return state.pages[state.pages.length - 1] ?? null
}

const dayIds = new WeakMap<Record<DaySlot, Entry>, Map<string, Entry>>()

/** A day's own record by its entry id; null when the id is not one. */
export function dayRecordById(id: string, state: TradesState = getTrades()): Entry | null {
  let byId = dayIds.get(state.days)
  if (!byId) {
    byId = new Map(Object.values(state.days).map((record) => [record.id, record]))
    dayIds.set(state.days, byId)
  }
  return byId.get(id) ?? null
}

/**
 * Anything stored by id: an entry, the draft, or a day's own record (so the same actions change
 * all three). Null when it is not here (trashed, or never was). A view that lists or counts
 * trades never starts from here: it reads `entries` through select.ts.
 */
export function entryById(id: string, state: TradesState = getTrades()): Entry | null {
  return state.entries[id] ?? (state.draft?.id === id ? state.draft : dayRecordById(id, state))
}

// ---------------------------------------------------------------- day records (pure)

/** Older first; two made at the same moment by id, so the choice is the same on every load. */
const olderFirst = (a: Entry, b: Entry): number => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * The day records of a journal, one per day and calendar (by slot, book.ts): when a day has
 * several in one calendar (a backup brought a second), the oldest is the day's and the others are
 * its extras, oldest first. An Eval page and a Funded page of one date are two days' records.
 */
export function splitDayRecords(records: readonly Entry[]): Pick<TradesState, 'days' | 'dayExtras'> {
  const days: Record<DaySlot, Entry> = {}
  const dayExtras: Record<DaySlot, Entry[]> = {}
  for (const record of [...records].sort(olderFirst)) {
    const slot = slotOfRecord(record.data)
    if (!(slot in days)) days[slot] = record
    else (dayExtras[slot] ??= []).push(record)
  }
  return { days, dayExtras }
}

/** `addition` after `words` as a new paragraph; nothing when the words already hold it. */
function appended(words: string, addition: string): string {
  if (addition.trim() === '' || words.includes(addition.trim())) return words
  return words.trim() === '' ? addition : `${words.replace(/\s+$/, '')}\n\n${addition}`
}

/**
 * A day's record with another record of the same day added to it: the other's words about the
 * day and its plan as new paragraphs, its write-ups in time order, its pictures after the day's
 * own. Nothing is added twice (the same words, the same write-up, the same picture), so adding
 * the same record again changes nothing. Null when it does not fit (a paragraph, the pictures or
 * the write-ups would pass what an entry may hold): the other record is then left as it is,
 * because nothing of his may be cut.
 */
export function mergeDayData(day: EntryData, other: EntryData): EntryData | null {
  const joined = joinDayData(day, other)
  return joined !== day && (tooLong(joined) || joined.shots.length > MAX_SHOTS) ? null : joined
}

/** `mergeDayData` whether it fits or not (a write that does not fit is refused, not cut: actions.ts `write`). */
export function joinDayData(day: EntryData, other: EntryData): EntryData {
  const mine: DayNotes = day.dayNotes ?? emptyDayNotes()
  const theirs: DayNotes = other.dayNotes ?? emptyDayNotes()
  const rawText = appended(day.rawText, other.rawText)
  const morning = appended(mine.morning, theirs.morning)
  const writeUps = [...mine.writeUps]
  for (const item of theirs.writeUps) if (!writeUps.some((held) => held.id === item.id || held.text === item.text)) writeUps.push(item)
  writeUps.sort((a, b) => a.at - b.at)
  const shots = [...day.shots]
  for (const shot of other.shots) {
    if (shots.some((held) => held.attachmentId === shot.attachmentId && held.role === shot.role)) continue
    // Two records made on different computers may have given a picture the same id.
    shots.push(shots.some((held) => held.id === shot.id) ? { ...shot, id: `${shot.id}-${shots.length}`.slice(0, 64) } : shot)
  }
  const same = rawText === day.rawText && morning === mine.morning && writeUps.length === mine.writeUps.length && shots.length === day.shots.length
  return same ? day : { ...day, rawText, shots, dayNotes: { morning, writeUps } }
}
