/**
 * Q is one brain over both calendars (DAY.md 5.1, docs/Q.md): with Eval showing, Q's evidence, its
 * Behavior pages and the tape still read the Funded calendar too. A flip changes what the Trades
 * tab shows, never what Q knows. An earlier check-in is weighed against the page that gives the
 * same answer, whichever calendar it is in, and a reminder about today opens the calendar his last
 * trades are in. Everything is made up for the test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Book, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { dayFacts, dayRecordsOf } from '../../src/renderer/src/q/behavior/calendar'
import { emptyCheckins, keepSight, tradeKey } from '../../src/renderer/src/q/behavior/checkins'
import { firstSight, report } from '../../src/renderer/src/q/behavior/report'
import { indexJournal, reportEvidence } from '../../src/renderer/src/q/insights/model'
import { tradePlans } from '../../src/renderer/src/q/tape/timeline'
import { lensEntries, showingBook } from '../../src/renderer/src/trades/select'
import { clearTrades, getTrades, setTrades, splitDayRecords } from '../../src/renderer/src/trades/store'
import { TODAY, filed, trade } from './trades/fixtures'

vi.mock('../../src/renderer/src/lib/api', () => ({ api: { saveJournalConfig: vi.fn(async (config: JournalConfig) => ({ config, keptAccountIds: [] })) } }))
vi.mock('../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), registerFlusher: vi.fn(() => () => undefined), reportUnsavedFrom: vi.fn(), switchTab: vi.fn(async () => true), toast: vi.fn() }))
vi.mock('../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

// Through vi.importActual: the node project has no DOM, so its type check does not follow these into the window's code.
const { getEvidence } = await vi.importActual<{ getEvidence: (query: string) => { journal: { rows: Array<{ id: string; net: number | null }> } } }>('../../src/renderer/src/q/insights/evidence')
const { flipBook, resetJournal } = await vi.importActual<{ flipBook: (to?: Book) => void; resetJournal: () => Promise<void> }>('../../src/renderer/src/trades/actions')
const { lastBookOf, openReviewedDay, openTradingDay } = await vi.importActual<{
  lastBookOf: (entries: Iterable<Entry>, day: string, zone: string, at: number) => Book | undefined
  openReviewedDay: (at: number) => Promise<boolean>
  openTradingDay: (at: number) => Promise<boolean>
}>('../../src/renderer/src/q/reviewReminder')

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

/** A Chicago wall-clock time on TODAY (CST, UTC-6). */
const ct = (clock: string): number => Date.parse(`${TODAY}T${clock}:00-06:00`)
/** An MES trade a file brought at `clock`, Chicago time; last changed at `updatedAt`. */
const at = (id: string, clock: string, patch: Partial<EntryData> = {}, updatedAt = ct('10:00')): Entry => {
  const [hours, minutes] = clock.split(':').map(Number) as [number, number]
  return { ...filed(trade(id, 100, 10000, { entryMin: hours * 60 + minutes, instrument: 'MES', direction: 'long', imported: null, ...patch }), CT), createdAt: ct('09:00'), updatedAt }
}

describe('an earlier check-in, with a page of its day in each calendar', () => {
  const slept = (entries: Entry[], days: Record<string, Entry>, notes = checkin()): number | undefined =>
    report({ journal: indexJournal(entries, config, TODAY, NOW, CT), entries, days, config, moments: [], notes, now: NOW }).taken[0]!.sleep
  const sight = (entries: Entry[], days: Record<string, Entry>, notes: ReturnType<typeof emptyCheckins>): boolean =>
    keepSight(notes, firstSight({ journal: indexJournal(entries, config, TODAY, NOW, CT), entries, days, config, moments: [], notes, now: NOW }))
  /** 8 hours of sleep, saved in Q at 9 AM. */
  const checkin = (): ReturnType<typeof emptyCheckins> => ({ ...emptyCheckins(), days: { ['America/Chicago|' + TODAY]: { at: ct('09:00'), sleep: 8 } } })
  const day = (id: string, morning: string, updatedAt: number, book?: 'funded'): Entry => ({ ...page(id, morning, book ? { book } : {}), updatedAt })
  const days = (...pages: Entry[]): Record<string, Entry> => splitDayRecords(pages).days
  const one = at('t-slept', '9:42')

  it.each([
    ['page-1', 'page-2'],
    ['page-2', 'page-1']
  ])('his hours are weighed by the page that gives them, not by words he put on the other calendar’s page since (%s, %s)', (evalId, fundedId) => {
    // 5 hours on the Eval page at 7 AM, before the check-in: the check-in is his later word.
    const evalPage = day(evalId, 'Slept 5 hours.', ct('07:00'))
    expect(slept([one], days(evalPage))).toBe(8)
    // A plan on the Funded page at 4 PM, with nothing of his sleep, changes nothing of that.
    const funded = day(fundedId, 'One clean trade.', ct('16:00'), 'funded')
    expect(slept([one], days(evalPage, funded))).toBe(8)
    // His hours on the page that changed after the check-in are the page's, in either calendar.
    expect(slept([one], days(day(evalId, 'Wait for the sweep.', ct('07:00')), day(fundedId, 'Slept 5 hours.', ct('16:00'), 'funded')))).toBe(5)
    expect(slept([one], days(day(evalId, 'Slept 5 hours.', ct('16:00')), day(fundedId, 'One clean trade.', ct('07:00'), 'funded')))).toBe(5)
  })

  it('its first sight reads both calendars, and a page made later in the other one moves no answer it does not give', () => {
    const notes = checkin()
    const funded = day('page-funded', 'Slept 5 hours.', ct('07:00'), 'funded')
    expect(sight([one], days(funded), notes)).toBe(true)
    expect(notes.days['America/Chicago|' + TODAY]!.seen).toEqual({ at: NOW, sleep: 5, counts: 'check-in' })
    expect(slept([one], days(funded), notes)).toBe(8)
    // An Eval page of the same date, later that day.
    expect(slept([one], days(funded, day('page-eval', 'Wait for the sweep.', ct('16:00'))), notes)).toBe(8)
    // He puts 6 hours on the Funded page: the page's now.
    expect(slept([one], days(day('page-funded', 'Slept 6 hours.', ct('16:30'), 'funded')), notes)).toBe(6)
  })

  it('a trade moved to the other calendar is the same trade to its check-in: no answer moves', () => {
    const tagged = at('t-moved', '9:42', { mistakes: [{ id: 'revenge' }], rawText: 'Hit my target.' })
    const notes = emptyCheckins()
    notes.trades[tradeKey(tagged)] = { at: ct('12:00'), revenge: 'no', exit: 'cut early' }
    const flags = (entry: Entry): string[] => report({ journal: indexJournal([entry], config, TODAY, NOW, CT), entries: [entry], days: {}, config, moments: [], notes, now: NOW }).taken[0]!.flags
    expect(sight([tagged], {}, notes)).toBe(true)
    const before = flags(tagged)
    expect(before).toEqual(expect.arrayContaining(['No revenge', 'Cut early']))
    expect(flags({ ...tagged, updatedAt: ct('17:00'), data: { ...tagged.data, book: 'funded' } })).toEqual(before)
  })
})

describe('a reminder about today opens the calendar his trades are in', () => {
  const chased = (id: string, clock: string, book?: 'funded'): Entry => at(id, clock, { mistakes: [{ id: 'chased', origin: { from: 'words', key: 'mistake:chased' } }], ...(book ? { book } : {}) })
  const show = (...entries: Entry[]): void => setTrades({ loaded: true, config, pages: [], entries: Object.fromEntries(entries.map((entry) => [entry.id, entry])) })
  const opened = (): [Book, unknown] => [showingBook(), getTrades().pages]
  const today = [{ kind: 'day', day: TODAY }]

  it('the only calendar with trades that day, for the review and for his last trades', async () => {
    show(chased('f1', '9:35', 'funded'), chased('f2', '10:05', 'funded'))
    expect(await openTradingDay(ct('10:30'))).toBe(true)
    expect(opened()).toEqual(['funded', today])
    show(chased('e1', '9:35'))
    flipBook('funded')
    expect(await openReviewedDay(ct('15:30'))).toBe(true)
    expect(opened()).toEqual(['eval', today])
  })

  it('with trades in both, his last trades’ calendar for a reminder about them; the review stays on the calendar showing', async () => {
    const list = [chased('e1', '8:40'), chased('f1', '9:35', 'funded'), chased('f2', '10:05', 'funded')]
    show(...list)
    expect(await openReviewedDay(ct('15:30'))).toBe(true)
    expect(opened()).toEqual(['eval', today])
    expect(await openTradingDay(ct('10:30'))).toBe(true)
    expect(opened()).toEqual(['funded', today])
    // As of when the reminder came: a trade taken since is not one of those it spoke of.
    expect(lastBookOf(list, TODAY, CT, ct('09:00'))).toBe('eval')
    expect(lastBookOf([...list, chased('e2', '11:00')], TODAY, CT, ct('10:30'))).toBe('funded')
    // A setup he did not take, and a trade only said, are not trades he took.
    expect(lastBookOf([...list, at('e3', '10:20', { missed: true }), { ...at('e4', '10:25'), data: { ...at('e4', '10:25').data, imported: null } }], TODAY, CT, ct('10:30'))).toBe('funded')
    expect(lastBookOf([], TODAY, CT, ct('10:30'))).toBeUndefined()
  })

  it('a setup he passed on, or words with no trade in them, is no trade of a calendar: the review opens the one he traded in', async () => {
    const funded = [chased('f1', '9:35', 'funded'), chased('f2', '10:05', 'funded'), chased('f3', '10:20', 'funded')]
    /** One no file brought. */
    const typed = (id: string, patch: Partial<EntryData>): Entry => ({ ...at(id, '9:00'), data: { ...at(id, '9:00', patch).data, imported: null } })
    show(at('e-missed', '9:00', { missed: true }), ...funded)
    expect(await openReviewedDay(ct('15:30'))).toBe(true)
    expect(opened()).toEqual(['funded', today])
    show(typed('e-words', { entryMin: null, instrument: null, direction: null, legs: [], r: null, rawText: 'felt tired today' }), ...funded)
    expect(await openReviewedDay(ct('15:30'))).toBe(true)
    expect(opened()).toEqual(['funded', today])
    // One he typed and no file has yet is a trade of his: it is what the review is for.
    show(typed('e-said', { rawText: 'long MES 6915 out 6920' }), ...funded)
    expect(await openReviewedDay(ct('15:30'))).toBe(true)
    expect(opened()).toEqual(['eval', today])
    // With no trade in either, where the day's words are.
    show(at('f-missed', '9:00', { missed: true, book: 'funded' }))
    expect(await openReviewedDay(ct('15:30'))).toBe(true)
    expect(opened()).toEqual(['funded', today])
  })

  it('says where the two trades are: today’s page, or one in each calendar', () => {
    const reminder = (...entries: Entry[]): string | null => reportEvidence(indexJournal(entries, config, TODAY, ct('10:30'), CT), '').reminder
    expect(reminder(chased('f1', '9:35', 'funded'), chased('f2', '10:05', 'funded'))).toBe('You tagged Chased on your last two trades today. They are on today’s page in Trades.')
    expect(reminder(chased('e1', '9:35'), chased('f1', '10:05', 'funded'))).toBe('You tagged Chased on your last two trades today. One is on today’s page in Eval, one in Funded.')
  })
})
