import { CT } from '@shared/bias/clock'
import { useEffect, useMemo, useState } from 'react'
import { BOOK_NAME, bookOf, entriesIn, otherBook, withBook } from '@shared/trades/book'
import type { Book, Entry, JournalConfig } from '@shared/trades/types'
import { appNow } from '../../state/store'
import { ensureJournalLoaded } from '../../trades/actions'
import { allEntries, useAllEntries, useConfig, useShowingBook, useToday } from '../../trades/select'
import { getTrades, useTrades } from '../../trades/store'
import { calendarsNamed, withoutCalendar } from '../namedCalendar'
import { readDays } from '../ask/when'
import { clockChanged, indexJournal, reportEvidence, type Journal, type Stretch } from './model'
import { tradingDayAt } from '@shared/trades/time'

/** One calendar by itself (Eval | Funded): what Q reads of it, and its name before the answer ('' when no other has a trade). */
export interface NamedJournal {
  name: string
  book: Book
  journal: Journal
  entries: Entry[]
}

const indexed = (entries: readonly Entry[], config: JournalConfig): Journal => indexJournal(entries, config, tradingDayAt(appNow(), CT), appNow(), CT)
/** `book` by itself, read as it reads when it is the one showing: the parts in it, and nothing said of the other. */
function alone(all: readonly Entry[], config: JournalConfig, book: Book, name: string = BOOK_NAME[book]): NamedJournal {
  const entries = entriesIn(all, book)
  return { name, book, entries, journal: indexed(entries, { ...config, ui: withBook(config.ui, book) }) }
}

/**
 * What a page of Q that shows dollars is about: one calendar, the one its question names, else the one
 * showing in Trades (it says which beside its title: BookTag), and the question without that name.
 */
export function useAsked(asked: string): { book: Book; query: string } {
  const showing = useShowingBook()
  const named = calendarsNamed(asked)
  return named.length === 1 ? { book: named[0]!, query: withoutCalendar(asked) } : { book: showing, query: asked }
}
/** Both calendars together, as Q reads them, each trade once; `book`: one by itself (`useAsked`). */
export function useJournal(book?: Book) {
  const loaded = useTrades((s) => s.loaded)
  const error = useTrades((s) => s.loadError)
  const all = useAllEntries()
  const config = useConfig()
  const showing = useShowingBook()
  const today = useToday()
  const [turned, turn] = useState(0)
  useEffect(() => {
    if (!loaded && !error) void ensureJournalLoaded()
  }, [loaded, error])
  // Of the settings only what the journal is read with, the calendar showing included: another view, month or filter in Trades changes nothing here.
  const { setups, confluences, states, mistakes, profile } = config
  const { unit } = config.ui.lens
  const read = useMemo(
    () => ({ journal: book ? alone(all, config, book).journal : indexed(all, config), at: appNow() }),
    [all, book, showing, setups, confluences, states, mistakes, profile, unit, today, turned]
  )
  // Each minute only the clock is looked at. Every trade is gone through again when that changed something.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (clockChanged(read.journal, read.at, appNow())) turn((n) => n + 1)
    }, 60_000)
    return () => window.clearInterval(id)
  }, [read])
  return { journal: read.journal, loaded, error }
}
/** The days he names, however he names them: what a period of the report does not know is never all time. */
function daysIn(query: string): Stretch | undefined {
  const [first, ...more] = readDays(query.toLowerCase(), appNow())
  return first && !more.length ? { from: first.from, to: first.to, label: first.label.charAt(0).toUpperCase() + first.label.slice(1) } : undefined
}
/**
 * What the journal has on a question, for its matches and for a model. One that names a calendar is answered from that one, under its
 * name; one that names both, by a line for each; one that names neither, from both together: every
 * trade once, and the dollars of one calendar by its name (model.ts `moneyOf`). The shared minimum of
 * results (q/sample.ts) holds for the trades it is answered from.
 */
function evidence(journal: Journal, calendars: NamedJournal[], loaded: boolean, error: string | null, query: string) {
  const days = query ? daysIn(query) : undefined
  const data = reportEvidence(calendars.length === 1 ? calendars[0]!.journal : journal, calendars.length ? withoutCalendar(query) : query, days)
  if (calendars.length) {
    const each = calendars.map((item) => ({ name: item.name, data: calendars.length === 1 ? data : reportEvidence(item.journal, withoutCalendar(query), days) }))
    data.summary = each.map((item) => `${item.name} · ${item.data.summary}`).join('\n')
    data.context = each.map((item) => `Only his ${item.name} calendar. ${item.data.context}`.slice(0, Math.floor(3800 / each.length))).join('\n\n')
  }
  if (!loaded) {
    const status = error ? 'I could not open your journal. Retry from Trades.' : 'Your journal is loading.'
    data.summary = data.context = status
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
  const { config } = state
  const all = allEntries(state)
  const calendars = calendarsNamed(query).map((book) => alone(all, config, book))
  const journal = indexed(all, config)
  /**
   * The calendars to answer from by themselves, for an answer that is made of whole days and their
   * dollars (What if, Behavior, the patterns): the ones he names, else the one showing, as the pages
   * of those answers read it; the other one while the one showing has no trade yet.
   */
  const each = (): NamedJournal[] => {
    if (calendars.length > 0) return calendars
    const showing = bookOf(config.ui)
    const book = journal.rows.length > 0 && journal.rows.every((row) => row.away) ? otherBook(showing) : showing
    return [alone(all, config, book, journal.rows[0]?.of ? BOOK_NAME[book] : '')]
  }
  return { ...evidence(journal, calendars, state.loaded, state.loadError, query), each }
}
