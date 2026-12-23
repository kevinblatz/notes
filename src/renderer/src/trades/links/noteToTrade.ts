/**
 * "Log as a trade" in a note's menu (spec 6.9), on the card and in the open note.
 *
 *   1. The Trades tab comes forward (an open note is written and closed first, as for any
 *      switch), and the journal is fetched if it was not yet.
 *   2. `entryFromNote` gives the note's words, its pictures (the same attachments, no copies)
 *      and its day; chosen on one of its pictures (`only`), that picture with the words under it
 *      and the day he put it in. A new entry is made from them, linked with the note (`noteIds`).
 *      The note itself is never changed.
 *   3. The words are read exactly as Enter in the box reads them (box/reading.ts): his words
 *      saved, then the fill as ONE undo step, "Filled 6 from your words".
 *   4. The entry's page opens, and a toast says what was filled, with Undo for the fill.
 *
 * Resolves the new entry's id, or null when nothing was made (the note was gone, the open note
 * could not be written, the journal could not be fetched). Loaded only when first used, so the
 * notes board does not carry the journal's code at start-up.
 */
import { entryFromNote } from '@shared/trades/noteToEntry'
import { newEntryData, setByHand } from '@shared/trades/reader/apply'
import { MAX_SHOTS } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import { loadSpelling } from '../../lib/spelling'
import { switchTab, toast } from '../../state/actions'
import { appNow, getState } from '../../state/store'
import { closePages, createEntry, ensureJournalLoaded, openEntry, undoJournal, updateEntry } from '../actions'
import { filledLabel, planReading, receiptLine } from '../box/reading'
import { lastEntryWithLegs, todayOf } from '../select'
import { entryById, getTrades } from '../store'

/** A new entry's data from a note: the box's defaults, then the note's words, pictures, day and link. */
export function entryDataFromNote(seed: ReturnType<typeof entryFromNote>, noteId: string, base: EntryData, config: Parameters<typeof setByHand>[3], today: string): EntryData {
  let data: EntryData = {
    ...base,
    draft: false,
    rawText: seed.rawText,
    shots: seed.shots.slice(0, MAX_SHOTS),
    noteIds: [noteId]
  }
  // The note's day is firmer than a word like "yesterday" read against today's clock.
  if (seed.day !== today) data = setByHand(data, 'day', seed.day, config)
  return data
}

/**
 * Takes back the fill, and only the fill: steps he took on this entry after it go first, so the
 * journal's undo stays in order; if the fill is no longer on the stack, the words-only data is
 * put back directly.
 */
async function undoFill(id: string, label: string, before: EntryData): Promise<void> {
  for (let step = 0; step < 40; step++) {
    const stack = getTrades().undo
    const top = stack[stack.length - 1]
    if (!top || top.kind !== 'data' || top.id !== id) break
    await undoJournal({ quiet: true })
    if (top.label === label) return
  }
  if (entryById(id)) await updateEntry(id, () => before)
}

/** `only`: which of the note's pictures it was chosen on, the first being 0. */
export async function logNoteAsTrade(noteId: string, only?: number): Promise<string | null> {
  const before = getState()
  // A note being written for the first time is in the store only once it is written (the switch does that).
  const open = before.view.mode === 'note' && before.view.noteId === noteId
  if (!before.notes[noteId] && !open) return null
  if (!(await switchTab('trades'))) return null
  if (!(await ensureJournalLoaded())) return null
  // Read after the switch: an open note has just been written.
  const note = getState().notes[noteId]
  if (!note || note.deletedAt !== null) return null

  const state = getTrades()
  const config = state.config
  const seed = entryFromNote(note, { zone: config.profile.timeZone, only })
  const data = entryDataFromNote(seed, noteId, newEntryData(appNow(), config, lastEntryWithLegs(state)), config, todayOf(state))
  const entry = createEntry(data)
  closePages()
  openEntry(entry.id)

  if (data.rawText.trim() === '') {
    const saved = only === undefined ? 'the note’s pictures' : data.shots.length === 1 ? 'the picture' : 'the pictures'
    toast(data.shots.length > 0 ? `Saved ${saved} as a trade.` : 'Made a trade from the note. It had no words to fill in from.')
    return entry.id
  }
  // The same reading as Enter in the box: his words first, then the fill as one undo step.
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  const current = entryById(entry.id)
  if (!current) return entry.id
  const read = (next: EntryData): ReturnType<typeof planReading> => planReading({ id: entry.id, data: next }, getTrades().config, Object.values(getTrades().entries), speller)
  const plan = read(current.data)
  const filled = plan.filled.length
  const label = filledLabel(filled)
  void updateEntry(entry.id, (next) => (next === current.data ? plan.saved : read(next).saved))
  if (plan.fills) void updateEntry(entry.id, (next) => (next === plan.saved ? plan.data : read(next).data), filled > 0 ? { undoLabel: label } : {})
  const line = receiptLine(filled, 0, false)
  if (filled > 0) toast(line, { action: { label: 'Undo', run: () => void undoFill(entry.id, label, plan.saved) } })
  else toast(line)
  return entry.id
}
