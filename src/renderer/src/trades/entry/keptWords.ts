/**
 * His words on a trade, written down in two steps (Words.tsx is the box they are typed in):
 *
 *   keepWords   the words exactly as typed, stored at once and not read. He is still writing: he
 *               looked at the chart, or the app is closing. Half a sentence read as a whole one
 *               gives numbers that stay ("i was down 400" on the way to "down 400 and got it back").
 *   saveWords   he is done with the box: stored, and read again.
 *
 * One time in the box is ONE undo step however often it was kept on the way (`joins`). Words kept
 * and never read, because the app ended first, are read when the journal is next opened
 * (`readKeptWords`); which trades those are is remembered on this computer (Local Storage).
 */
import type { Speller } from '@shared/spelling'
import { loadSpelling } from '../../lib/spelling'
import { updateEntry } from '../actions'
import { planReading, receiptLine } from '../box/reading'
import { getTrades } from '../store'

export const EDIT_LABEL = 'Edit your words'
const KEPT_KEY = 'tn.trades.kept-words.1'

function keptIds(): string[] {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function remember(entryId: string, kept: boolean): void {
  const before = keptIds()
  if (before.includes(entryId) === kept) return
  const ids = kept ? [...before, entryId] : before.filter((id) => id !== entryId)
  try {
    if (ids.length === 0) window.localStorage.removeItem(KEPT_KEY)
    else window.localStorage.setItem(KEPT_KEY, JSON.stringify(ids))
  } catch {
    // Then only an app that ends before the reading leaves these words unread.
  }
}

/** Resolves false when they could not be stored. */
export function keepWords(entryId: string, typed: string, joins = false): Promise<boolean> {
  remember(entryId, true)
  return updateEntry(entryId, (data) => (data.rawText === typed ? data : { ...data, rawText: typed }), { undoLabel: EDIT_LABEL, joinUndo: joins, hold: true })
}

/** `line` says what the reading did ("Filled 2 more from your words"); null when it did not run. */
export async function saveWords(entryId: string, typed: string, joins = false): Promise<{ stored: boolean; line: string | null }> {
  if (!joins && getTrades().entries[entryId]?.data.rawText === typed) return { stored: true, line: null }
  // Stored before anything is read: the word list may still be on its way.
  if (!(await keepWords(entryId, typed, joins))) return { stored: false, line: null }
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  return readWords(entryId, typed, speller, true)
}

async function readWords(entryId: string, typed: string, speller: Speller | null, undo: boolean): Promise<{ stored: boolean; line: string | null }> {
  let line: string | null = null
  const stored = await updateEntry(
    entryId,
    (data) => {
      // Written on since: the words there now are read when he is done with them.
      if (data.rawText !== typed) return data
      const state = getTrades()
      const plan = planReading({ id: entryId, data }, state.config, Object.values(state.entries), speller)
      line = receiptLine(plan.filled.length, plan.withdrawn.length, true)
      return plan.data
    },
    undo ? { undoLabel: EDIT_LABEL, joinUndo: true, hold: true } : { hold: true }
  )
  if (line !== null && stored) remember(entryId, false)
  return { stored, line: stored ? line : null }
}

/** Read the words a last run kept and did not get to read. Once, when the journal opens. */
export async function readKeptWords(): Promise<void> {
  const ids = keptIds()
  if (ids.length === 0) return
  const speller = await loadSpelling({ urgent: true }).catch(() => null)
  for (const id of ids) {
    const entry = getTrades().entries[id]
    if (entry) await readWords(id, entry.data.rawText, speller, false)
    else remember(id, false)
  }
}
