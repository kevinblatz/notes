/**
 * Q is one brain over both calendars (DAY.md 5.1, docs/Q.md): with Eval showing, Q's evidence, its
 * Behavior pages and the tape still read the Funded calendar too. A flip changes what the Trades
 * tab shows, never what Q knows. Everything is made up for the test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Book, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { dayFacts, dayRecordsOf } from '../../src/renderer/src/q/behavior/calendar'
import { tradePlans } from '../../src/renderer/src/q/tape/timeline'
import { lensEntries, showingBook } from '../../src/renderer/src/trades/select'
import { clearTrades, getTrades, setTrades, splitDayRecords } from '../../src/renderer/src/trades/store'
import { TODAY, filed, trade } from './trades/fixtures'

vi.mock('../../src/renderer/src/lib/api', () => ({ api: { saveJournalConfig: vi.fn(async (config: JournalConfig) => ({ config, keptAccountIds: [] })) } }))
vi.mock('../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), registerFlusher: vi.fn(() => () => undefined), reportUnsavedFrom: vi.fn(), toast: vi.fn() }))
vi.mock('../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

// Through vi.importActual: the node project has no DOM, so its type check does not follow these into the window's code.
const { getEvidence } = await vi.importActual<{ getEvidence: (query: string) => { journal: { rows: Array<{ id: string; net: number | null }> } } }>('../../src/renderer/src/q/insights/evidence')
const { flipBook, resetJournal } = await vi.importActual<{ flipBook: (to?: Book) => void; resetJournal: () => Promise<void> }>('../../src/renderer/src/trades/actions')

const config = defaultJournalConfig(CT, Date.UTC(2026, 10, 27, 14, 0))
const NOW = Date.UTC(2026, 10, 28, 1, 0)
const page = (id: string, morning: string, patch: Partial<EntryData> = {}, day = TODAY): Entry => ({
  id,
  revision: 1,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  data: sanitizeEntryData({ kind: 'day', day, loggedAt: NOW, dayNotes: { morning, writeUps: [] }, ...patch }, NOW)
})

beforeEach(() => {
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  clearTrades()
})
afterEach(async () => {
  // Nothing of the flip is left waiting to be written once the window is gone.
  clearTrades()
  await resetJournal()
  vi.unstubAllGlobals()
})

describe('Q reads both calendars, whichever is showing', () => {
  const e1 = trade('e1', 100, 10000, { entryMin: 9 * 60 + 40, instrument: 'MES', direction: 'long' })
  const f1 = trade('f1', 200, 20000, { entryMin: 9 * 60 + 50, instrument: 'MES', direction: 'long', book: 'funded' })

  it('evidence: with Eval showing, Q’s journal holds the Funded trade too', () => {
    setTrades({ loaded: true, config, entries: { e1, f1 } })
    expect(showingBook()).toBe('eval')
    expect(lensEntries().map((entry) => entry.id)).toEqual(['e1'])
    const { journal } = getEvidence('')
    expect(journal.rows.map((row) => row.id).sort()).toEqual(['e1', 'f1'])
    // A flip changes the tab, never Q.
    flipBook('funded')
    expect(lensEntries().map((entry) => entry.id)).toEqual(['f1'])
    expect(getEvidence('').journal.rows.map((row) => row.id).sort()).toEqual(['e1', 'f1'])
  })

  it('the tape: with Eval showing, a Funded trade’s footage is planned and protected too', () => {
    setTrades({ loaded: true, config, entries: { e1, f1 } })
    const plans = tradePlans(Object.values(getTrades().entries), [], config.profile.timeZone)
    expect(plans.map((plan) => plan.id).sort()).toEqual(['e1', 'f1'])
    expect(plans.find((plan) => plan.id === 'f1')!.basis).toBe('import')
  })
})

describe('Behavior reads the two pages of one date as one', () => {
  it('his feelings from one calendar’s plan, his sleep and a payout from the other’s', () => {
    const evalPage = page('page-a-eval', 'Feeling calm.')
    const fundedPage = page('page-b-funded', 'Slept 7 hours. Payout came in.', { book: 'funded' })
    const days = splitDayRecords([evalPage, fundedPage]).days
    expect(Object.keys(days).sort()).toEqual([TODAY, `funded|${TODAY}`])
    const found = dayRecordsOf([], days)
    expect([...found.keys()]).toEqual([TODAY])
    const both = found.get(TODAY)!
    expect(dayFacts(both, config)).toEqual({ sleep: 7, feelings: ['Calm'], payout: true })
    // Read only: neither page changed.
    expect(evalPage.data.dayNotes!.morning).toBe('Feeling calm.')
    expect(fundedPage.data.dayNotes!.morning).toBe('Slept 7 hours. Payout came in.')
    // The same pair gives the same page, whichever order the store holds them in, so Behavior's memory of it holds.
    expect(dayRecordsOf([], days).get(TODAY)).toBe(both)
    expect(dayRecordsOf([], { b: fundedPage, a: evalPage }).get(TODAY)).toBe(both)
    expect(dayFacts(dayRecordsOf([], days).get(TODAY), config)).toBe(dayFacts(both, config))
  })

  it('a date with one page is that page itself', () => {
    const only = page('page-only-funded', 'Slept 7 hours.', { book: 'funded' }, '2026-11-30')
    const evalPage = page('page-a-eval', 'Feeling calm.')
    const found = dayRecordsOf([], splitDayRecords([only, evalPage]).days)
    expect(found.get('2026-11-30')).toBe(only)
    expect(found.get(TODAY)).toBe(evalPage)
    expect(dayFacts(only, config).sleep).toBe(7)
  })

  it('his words about the day on both pages are both read', () => {
    const evalPage = page('page-a-eval', '', { rawText: 'Got my payout today.' })
    const fundedPage = page('page-b-funded', 'Feeling tired.', { rawText: 'Slept 6 hours.', book: 'funded' })
    const both = dayRecordsOf([], splitDayRecords([fundedPage, evalPage]).days).get(TODAY)!
    expect(dayFacts(both, config)).toEqual({ sleep: 6, feelings: ['Tired'], payout: true })
  })
})

describe('the trades Q counts are the same in both calendars', () => {
  it('a Funded trade a file brought counts for Q as an Eval one does', () => {
    const evalOne = filed(trade('e9', 100, 10000, { entryMin: 600 }))
    const fundedOne = filed(trade('f9', 100, 10000, { entryMin: 610, book: 'funded' }))
    setTrades({ loaded: true, config, entries: { e9: evalOne, f9: fundedOne } })
    const rows = getEvidence('').journal.rows
    expect(rows.find((row) => row.id === 'f9')?.net).toBe(rows.find((row) => row.id === 'e9')?.net)
  })
})
