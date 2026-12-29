/**
 * The patterns of his journal as it stands (level.ts), for the window. The one file here that knows the
 * window's stores.
 *
 *   findingsNow(book?)       for an answer: both calendars, each trade once; `book`: one by itself
 *   useFindings(book?)       the same for a view
 *   tableNow(book?)          the trades they are read from, and his limits
 *   findingsAt(day)          as they stood at the end of that day, for the page of an earlier week
 *   patternToTell(day)       the one pattern a line under that day's week may tell, and
 *   patternTold(finding, day)  that it did (ledger.ts). Nothing draws one yet: the line that stands there
 *                            (WeekLine.tsx) counts what he let go. A pattern would come before it.
 *   useFindingsReady()       QWatch.tsx: read again after a change, in the window's idle moments, and noted
 *
 * They are worked out from his journal each time it changed, and only the ledger is kept. What his notes
 * say comes through the q switch (notes/collect.ts) every time a pattern is asked for: a note switched
 * off is out of the next answer.
 */
import { CT } from '@shared/bias/clock'
import { bookOf, entriesIn, withBook } from '@shared/trades/book'
import { journalClock, momentOf, tradingDayAt } from '@shared/trades/time'
import type { Book, DayKey, JournalConfig } from '@shared/trades/types'
import { useEffect, useMemo } from 'react'
import { appNow } from '../../state/store'
import { allEntries, useAllEntries, useConfig, useToday } from '../../trades/select'
import { getTrades, useTrades } from '../../trades/store'
import { dayRecordsOf, sleptOn } from '../behavior/calendar'
import { clockChanged, cuesOf, indexJournal, type Journal } from '../insights/model'
import { q, useQ } from '../memory'
import { entriesBetween, provablyBefore, readsFrom, useShared } from '../notes/collect'
import type { Limits } from './cuts'
import { emptyLedger, FOUND_KEY, heldFrom, noted, readLedger, toTell, told, writeLedger, type Ledger } from './ledger'
import { findingsOf, reading, type Finding, type Findings, type Held, type Words } from './level'
import { factsIn, tableOf, type Row, type Table } from './table'

// ---------------------------------------------------------------- what was kept

let stored: { raw: string | null; ledger: Ledger } | null = null
function ledgerNow(): Ledger {
  try {
    const raw = localStorage.getItem(FOUND_KEY)
    if (stored?.raw !== raw) stored = { raw, ledger: readLedger(localStorage) }
  } catch {
    stored ??= { raw: null, ledger: emptyLedger() }
  }
  return stored!.ledger
}
function keep(ledger: Ledger): void {
  if (ledger !== ledgerNow()) writeLedger(localStorage, ledger)
}

// ---------------------------------------------------------------- his limits

/** The app's own reminder after this many losses, until he changes it (memory.ts): no limit of his. */
const APPS_STREAK = 2

/** The hours in Journal setup and the thresholds of Q's reminders, on the Chicago clock. When he set them is not known. */
function limitsOf({ profile }: JournalConfig, today: DayKey): Limits {
  const { limit, streak } = q().prefs
  const hours = profile.tradingWindow
  const chicago = (minute: number): number => journalClock(momentOf(today, minute, profile.timeZone), CT).minutes
  return {
    ...(limit > 0 ? { max: limit } : {}),
    ...(streak > 0 && streak !== APPS_STREAK ? { losses: streak } : {}),
    ...(hours ? { start: chicago(hours.startMin), cutoff: chicago(hours.endMin) } : {})
  }
}

// ---------------------------------------------------------------- the reading

/** One reading of the journal, as far as it has come. */
interface Job {
  /** What it was read from, and when: the same objects, the same patterns, until the clock alone changes the journal. */
  from: readonly unknown[]
  at: number
  table: Table
  limits: Limits
  held: Held
  work: Generator<void, Findings, void>
  findings: Findings | null
  past: Map<DayKey, Findings>
}
const jobs = new Map<Book | null, Job>()

function jobOf(book: Book | null): Job {
  const state = getTrades()
  const all = allEntries(state)
  const { config } = state
  const now = appNow()
  const today = tradingDayAt(now, CT)
  const limits = limitsOf(config, today)
  const from = [all, state.days, config.setups, config.confluences, config.profile, bookOf(config.ui), config.ui.lens.unit, JSON.stringify(limits)]
  const last = jobs.get(book)
  if (last && from.every((part, i) => part === last.from[i]) && !clockChanged(last.table.journal, last.at, now)) return last
  const entries = book ? entriesIn(all, book) : all
  // All he has is in that calendar: the one reading of everything serves both.
  if (book && entries.length === all.length && entries.every((entry, i) => entry === all[i])) {
    const whole = jobOf(null)
    jobs.set(book, whole)
    return whole
  }
  const own = book ? { ...config, ui: withBook(config.ui, book) } : config
  const pages = dayRecordsOf(all, state.days)
  const table = tableOf(indexJournal(entries, own, today, now, CT), factsIn(entries, own), (day) => ({ sleep: sleptOn(pages.get(day)) }))
  const kept = heldFrom(ledgerNow())
  // What he was told was of the whole journal: one calendar by itself takes nothing back.
  const held: Held = book ? { ...kept, rows: new Map([...kept.rows].map(([key, row]) => [key, { ...row, told: false }])) } : kept
  const job: Job = { from, at: now, table, limits, held, work: reading(table, limits, { held }), findings: null, past: new Map() }
  jobs.set(book, job)
  return job
}
function goOn(job: Job): void {
  const step = job.work.next()
  if (step.done) job.findings = step.value
}
function finished(job: Job): Findings {
  while (!job.findings) goOn(job)
  return job.findings
}

/**
 * The names of the setups in the notes he had provably written before a trade went in, since the session
 * before it closed. Read anew for each answer.
 */
function wordsBefore(journal: Journal): Words {
  const held = new Map<string, ReadonlySet<string>>()
  return ({ id, seen: { start } }: Row) => {
    let names = held.get(id)
    if (!names) {
      const before = start === null ? [] : entriesBetween(readsFrom(start, CT), start).filter(({ entry }) => entry.text && provablyBefore(entry, start))
      held.set(id, (names = new Set(before.flatMap(({ entry }) => cuesOf(entry.text!, journal.lists)))))
    }
    return names
  }
}

/** The trades those patterns are read from, and his limits: for an answer that counts them itself (ask/now.ts). */
export const tableNow = (book: Book | null = null): Pick<Job, 'table' | 'limits'> => jobOf(book)

export function findingsNow(book: Book | null = null): Findings {
  const job = jobOf(book)
  return finished(job).knowing(wordsBefore(job.table.journal))
}

export function findingsAt(day: DayKey): Findings {
  const job = jobOf(null)
  const last = job.table.rows.at(-1)?.day
  if (last === undefined || day >= last) return findingsNow()
  let then = job.past.get(day)
  if (!then) job.past.set(day, (then = findingsOf(job.table, job.limits, { held: job.held, upTo: day })))
  return then.knowing(wordsBefore(job.table.journal))
}

export function useFindings(book: Book | null = null): Findings {
  const all = useAllEntries()
  const days = useTrades((s) => s.days)
  const config = useConfig()
  const today = useToday()
  const limit = useQ((s) => s.prefs.limit)
  const streak = useQ((s) => s.prefs.streak)
  const notes = useShared()
  return useMemo(() => findingsNow(book), [all, days, config, today, limit, streak, notes, book])
}

export const patternToTell = (day: DayKey): Finding | null => toTell(findingsAt(day), ledgerNow(), day)
export const patternTold = (finding: Finding, day: DayKey): void => keep(told(ledgerNow(), finding, day))

// ---------------------------------------------------------------- idle moments

/** He may still be writing, or the rest of an import coming in. */
const QUIET_MS = 3000
/** Where the window has only short idle moments, or none (lib/idle.ts), there is a look this often all the same. */
const LOOK_MS = 1000

/** Read a look at a time while the window has nothing else to do; what it found is noted at the end. */
function whenIdle(last = performance.now()): void {
  requestIdleCallback(
    (idle) => {
      const job = jobOf(null)
      while (!job.findings && (idle.timeRemaining() > 8 || performance.now() - last >= LOOK_MS)) {
        goOn(job)
        last = performance.now()
      }
      if (job.findings) keep(noted(ledgerNow(), job.findings))
      else whenIdle(last)
    },
    { timeout: LOOK_MS }
  )
}

export function useFindingsReady(): void {
  const loaded = useTrades((s) => s.loaded)
  const all = useAllEntries()
  const days = useTrades((s) => s.days)
  const { setups, confluences, profile } = useConfig()
  const today = useToday()
  const limit = useQ((s) => s.prefs.limit)
  const streak = useQ((s) => s.prefs.streak)
  useEffect(() => {
    if (!loaded) return
    const timer = window.setTimeout(whenIdle, QUIET_MS)
    return () => window.clearTimeout(timer)
  }, [loaded, all, days, setups, confluences, profile, today, limit, streak])
}
