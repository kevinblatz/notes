import { CT } from '@shared/bias/clock'
import { useEffect, useMemo, useState } from 'react'
import { BOOK_NAME, bookOf } from '@shared/trades/book'
import type { Book, Entry, JournalConfig } from '@shared/trades/types'
import { appNow } from '../../state/store'
import { ensureJournalLoaded } from '../../trades/actions'
import { allEntries, useAllEntries, useConfig, useToday } from '../../trades/select'
import { getTrades, useTrades } from '../../trades/store'
import { calendarsNamed, withoutCalendar } from '../namedCalendar'
import { indexJournal, reportEvidence, type Journal } from './model'
import { tradingDayAt } from '@shared/trades/time'

/** One calendar by itself (Eval | Funded), for a question that names it: what Q reads of it, and its name before the answer. */
export interface NamedJournal {
  name: string
  journal: Journal
  entries: Entry[]
}

const indexed = (entries: readonly Entry[], config: JournalConfig): Journal => indexJournal(entries, config, tradingDayAt(appNow(), CT), appNow(), CT)
const only = (entries: readonly Entry[], book: Book): Entry[] => entries.filter((entry) => bookOf(entry.data) === book)

/** Both calendars together, as Q reads them; `book`: one by itself (Insights opened from a question that names it). */
export function useJournal(book?: Book) {
  const loaded = useTrades((s) => s.loaded)
  const error = useTrades((s) => s.loadError)
  const all = useAllEntries()
  const entries = useMemo(() => (book ? only(all, book) : all), [all, book])
  const config = useConfig()
  const today = useToday()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!loaded && !error) void ensureJournalLoaded()
  }, [loaded, error])
  useEffect(() => {
    const id = window.setInterval(() => setTick((x) => x + 1), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const journal = useMemo(() => indexed(entries, config), [entries, config, today, tick])
  return { journal, loaded, error }
}
/**
 * The journal's answer to a question. One that names a calendar is answered from that one, under its
 * name; one that names both, by a line for each; one that names neither, from both together, as ever.
 * The shared minimum of results (q/sample.ts) holds for the trades it is answered from.
 */
function evidence(journal: Journal, calendars: NamedJournal[], loaded: boolean, error: string | null, query: string) {
  const data = reportEvidence(calendars.length === 1 ? calendars[0]!.journal : journal, calendars.length ? withoutCalendar(query) : query)
  if (calendars.length) {
    const each = calendars.map((item) => ({ name: item.name, data: calendars.length === 1 ? data : reportEvidence(item.journal, withoutCalendar(query)) }))
    data.answer = each.map((item) => `${item.name} · ${item.data.answer}`).join('\n')
    data.summary = each.map((item) => `${item.name} · ${item.data.summary}`).join('\n')
    data.context = each.map((item) => `Only his ${item.name} calendar. ${item.data.context}`.slice(0, Math.floor(3800 / each.length))).join('\n\n')
  }
  if (!loaded) {
    const status = error ? 'I could not open your journal. Retry from Trades.' : 'Your journal is loading.'
    data.answer = data.summary = data.context = status
  }
  return { ...data, loaded, error, journal: calendars.length === 1 ? calendars[0]!.journal : journal, calendars }
}
/** Q's standing summary: both calendars (it answers no question). */
export function useEvidence(query: string) {
  const { journal, loaded, error } = useJournal()
  return useMemo(() => evidence(journal, [], loaded, error, query), [journal, loaded, error, query])
}
export function getEvidence(query: string) {
  const state = getTrades()
  const all = allEntries(state)
  const calendars = calendarsNamed(query).map((book): NamedJournal => {
    const entries = only(all, book)
    return { name: BOOK_NAME[book], journal: indexed(entries, state.config), entries }
  })
  return evidence(indexed(all, state.config), calendars, state.loaded, state.loadError, query)
}
