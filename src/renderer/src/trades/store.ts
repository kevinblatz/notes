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
 *   config              the JournalConfig, `config.ui` included (view, lens, arrangement, tint, stats page).
 *   pages               the pages open over the strip, the one showing last. Empty: the strip's view shows.
 *   setup               the Journal setup sheet's open section, or null.
 *   setupList           the list the Lists section opens on (from a picker's "Edit list…"), or null.
 *   search              the Log's search text (never stored).
 *   undo                the journal's own undo stack (30 deep), newest last.
 *   saving              ids of entries with a write waiting or in flight; `failed` those whose last write failed.
 *
 * Nothing derived is kept here: lists, sums and facets are worked out by select.ts.
 */
import { create } from 'zustand'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { DayKey, Entry, EntryData, JournalConfig } from '@shared/trades/types'

/** A page over the strip, in the note editor's Back-bar pattern. */
export type TradesPage =
  | { kind: 'entry'; entryId: string }
  | { kind: 'day'; day: DayKey }
  | { kind: 'study'; ids: string[]; index: number }
  | { kind: 'compare'; pinnedId: string; otherIds: string[] }
  /** Going through trades that need notes, one at a time (IMPORT.md 5.3). */
  | { kind: 'walk'; ids: string[]; index: number }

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
  /** Several entries made or changed in one go (an import, a chart put on every trade of a day): undo takes all of it back. */
  | { kind: 'batch'; label: string; made: string[]; changed: Array<{ id: string; before: EntryData }> }

export const MAX_JOURNAL_UNDO = 30

export interface TradesState {
  loaded: boolean
  /** Why the journal could not be fetched; null while it has not failed. */
  loadError: string | null
  entries: Record<string, Entry>
  draft: Entry | null
  config: JournalConfig
  pages: TradesPage[]
  setup: SetupSection | null
  /** The list the Lists section should open on, when he came from a picker's "Edit list…"; null otherwise. */
  setupList: SetupList | null
  search: string
  undo: JournalUndo[]
  saving: Record<string, true>
  failed: Record<string, true>
}

function emptyState(): TradesState {
  return {
    loaded: false,
    loadError: null,
    entries: {},
    draft: null,
    // Only until the stored config arrives; nothing is drawn from it before `loaded`.
    config: defaultJournalConfig(),
    pages: [],
    setup: null,
    setupList: null,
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

/** An entry by id, the draft included; null when it is not here (trashed, or never was). */
export function entryById(id: string, state: TradesState = getTrades()): Entry | null {
  return state.entries[id] ?? (state.draft?.id === id ? state.draft : null)
}
