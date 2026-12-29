/** What a question is asked of (of.ts), read from the window's stores as they are now. */
import { entriesIn, withBook } from '@shared/trades/book'
import type { Book } from '@shared/trades/types'
import { appNow } from '../../state/store'
import { allEntries } from '../../trades/select'
import { getTrades } from '../../trades/store'
import { dayRecordsOf, sleptOn } from '../behavior/calendar'
import { findingsNow, tableNow } from '../findings/now'
import { q } from '../memory'
import { entriesBetween } from '../notes/collect'
import { toldBetween } from '../notes/told'
import { ofParts, type Of } from './of'

/** `book`: the one calendar he named, by itself; else both, each trade once. */
export function ofNow(book: Book | null, asked: string, before?: string): Of {
  const state = getTrades()
  const all = allEntries(state)
  const { table, limits } = tableNow(book)
  const pages = dayRecordsOf(all, state.days)
  const { facts, prefs } = q()
  return ofParts({
    table, limits, book, facts, prefs, asked, before,
    entries: book ? entriesIn(all, book) : all,
    // The same list as letGo.ts has: his journal's setups let go, and his notes'.
    tells: toldBetween('', table.journal.today),
    config: book ? { ...state.config, ui: withBook(state.config.ui, book) } : state.config,
    now: appNow(),
    findings: () => findingsNow(book),
    lines: (from, to) => entriesBetween(from, to).flatMap(({ noteId, entry: { at, text }, n }) => (text?.trim() ? [{ noteId, at, n, text }] : [])).sort((a, b) => a.at - b.at),
    slept: (day) => sleptOn(pages.get(day)) ?? null,
    page: (day) => {
      const page = pages.get(day)?.data
      return !!page && (page.rawText.trim() !== '' || !!page.dayNotes?.morning.trim())
    }
  })
}
