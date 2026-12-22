/**
 * Eval | Funded in the window (DAY.md 5.1): the store keeps both calendars, every view of the
 * calendar reads the one showing, a flip changes only what the tab remembers and the pages open,
 * every new entry lands in the calendar showing, and an entry keeps its calendar through every
 * change but a move. Everything is made up for the test; the window's doors are stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withBook } from '@shared/trades/book'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Book, Entry, EntryData, JournalConfig } from '@shared/trades/types'
import type { TnApi } from '../../../src/preload/api'
import { allEntries, bookEntries, dayRecordOf, dayTradesOf, lastEntryWithLegs, lensEntries, lensSummary, logRows, lookAlikesOf, queryContextOf, scopeEntries, showingBook, soleBookOfDay, tradeNumberOf } from '../../../src/renderer/src/trades/select'
import { clearTrades, getTrades, setTrades, splitDayRecords, type TradesState } from '../../../src/renderer/src/trades/store'
import { TODAY, entry, journal, money, trade } from './fixtures'

const NOW = Date.UTC(2026, 10, 28, 1, 0)
const D = TODAY
const D2 = '2026-11-30'
const row = (id: string, data: EntryData, revision = 1): Entry => ({ id, data: sanitizeEntryData(data, NOW), revision, createdAt: NOW, updatedAt: NOW, deletedAt: null })

vi.mock('../../../src/renderer/src/lib/api', () => ({
  api: {
    createEntry: vi.fn(async ({ id, data }: { id: string; data: EntryData }) => ({ entry: row(id, data) })),
    saveEntry: vi.fn(async ({ id, data, expectedRevision }: { id: string; data: EntryData; expectedRevision: number }) => ({ status: 'ok', entry: row(id, data, expectedRevision + 1) })),
    trashEntry: vi.fn(async () => ({ trashCount: 1 })),
    restoreEntry: vi.fn(async () => null),
    discardEntry: vi.fn(async () => ({ discarded: true })),
    saveJournalConfig: vi.fn(async (config: JournalConfig) => ({ config, keptAccountIds: [] })),
    exportJournalCsv: vi.fn(async () => ({ path: 'trades.csv' }))
  }
}))
vi.mock('../../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../../src/renderer/src/state/actions', () => ({
  announce: vi.fn(),
  registerFlusher: vi.fn(() => () => undefined),
  reportUnsavedFrom: vi.fn(),
  toast: vi.fn(),
  switchTab: async () => true
}))
vi.mock('../../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

type Recipe = (data: EntryData) => EntryData
/** The journal's actions as these tests use them. Through vi.importActual: the node project has no DOM, so its type check does not follow these into the window's code. */
interface Actions {
  createEntry: (data: EntryData, options?: { book?: Book }) => Entry
  updateEntry: (id: string, recipe: Recipe, options?: { undoLabel?: string; joinUndo?: boolean; rebook?: boolean }) => Promise<boolean>
  updateDay: (day: string, recipe: Recipe, options?: { undoLabel?: string; joinUndo?: boolean; book?: Book }) => Promise<boolean>
  applyBatch: (
    batch: { create?: readonly EntryData[]; update?: ReadonlyArray<{ id: string; recipe: Recipe }>; days?: ReadonlyArray<{ day: string; recipe: Recipe }>; trash?: readonly string[]; book?: Book },
    undoLabel: string
  ) => Promise<{ ok: boolean; made: string[] }>
  updateDraft: (recipe: Recipe) => Promise<boolean>
  submitDraft: (options?: { text?: string; recipe?: Recipe }) => Promise<Entry | null>
  moveEntry: (id: string) => Promise<boolean>
  undoJournal: () => Promise<void>
  undoEntryStep: (id: string, label: string) => Promise<boolean>
  flipBook: (to?: Book, how?: 'switch' | 'open') => void
  toggleBook: () => void
  openEntry: (id: string, options?: { replace?: boolean }) => void
  openDay: (day: string, options?: { replace?: boolean; book?: Book }) => void
  toggleStar: (id: string) => Promise<boolean>
  whenSaved: (id: string) => Promise<boolean>
  resetJournal: () => Promise<void>
  newDayData: (day: string, book?: Book) => EntryData
}
/** The day's write-up (trades/day/writeUp.ts), the same way. */
interface WriteUp {
  placeWriteUp: (day: string, text: string, book?: Book) => Promise<{ kind: string }>
  splitRun: (day: string, runId: string) => Promise<{ kind: string }>
  keepDraft: (day: string, text: string, book?: Book) => void
  draftOf: (day: string, book?: Book) => string
}
const actions = await vi.importActual<Actions>('../../../src/renderer/src/trades/actions')
const writeUp = await vi.importActual<WriteUp>('../../../src/renderer/src/trades/day/writeUp')
const { api } = await vi.importMock<{ api: { [K in keyof TnApi]: ReturnType<typeof vi.fn> } }>('../../../src/renderer/src/lib/api')
const { announce, toast } = await vi.importMock<{ announce: ReturnType<typeof vi.fn>; toast: ReturnType<typeof vi.fn> }>('../../../src/renderer/src/state/actions')
const { createEntry, updateEntry, updateDay, applyBatch, updateDraft, submitDraft, moveEntry, undoJournal, undoEntryStep, flipBook, openEntry, openDay, toggleStar, whenSaved, resetJournal, newDayData } = actions

/** Local storage for the day box's drafts, kept in memory. */
const stored = new Map<string, string>()
const localStorage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key)
}

function configShowing(book: 'eval' | 'funded' = 'eval'): JournalConfig {
  const config = journal()
  return book === 'funded' ? { ...config, ui: { ...config.ui, book: 'funded' } } : config
}

/** The journal as loaded: these entries and day pages, the calendar showing as given. */
function seed(over: { entries?: Entry[]; days?: Entry[]; draft?: Entry | null; showing?: 'eval' | 'funded'; pages?: TradesState['pages'] } = {}): void {
  setTrades({
    loaded: true,
    config: configShowing(over.showing),
    entries: Object.fromEntries((over.entries ?? []).map((item) => [item.id, item])),
    draft: over.draft ?? null,
    ...splitDayRecords(over.days ?? []),
    pages: over.pages ?? [],
    undo: []
  })
}

const dayPage = (id: string, patch: Partial<EntryData> = {}, day = D): Entry => ({ ...row(id, sanitizeEntryData({ kind: 'day', day, loggedAt: NOW, ...patch }, NOW)), createdAt: NOW - 1000 })
const plan = (text: string) => (data: EntryData): EntryData => ({ ...data, dayNotes: { morning: text, writeUps: data.dayNotes?.writeUps ?? [] } })
const lastSent = (fn: ReturnType<typeof vi.fn>): EntryData => (fn.mock.calls.at(-1)![0] as { data: EntryData }).data
const settle = async (): Promise<void> => {
  for (let round = 0; round < 5; round++) await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout, localStorage })
  stored.clear()
  clearTrades()
  await resetJournal()
  vi.clearAllMocks()
})
afterEach(async () => {
  // Nothing is left waiting to be written once the window is gone.
  clearTrades()
  await resetJournal()
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------- day pages

describe('each calendar has its own page of a date', () => {
  it('an Eval and a Funded page of one date are two days’ records, never a day and its extra', () => {
    const evalPage = dayPage('page-eval-1')
    const fundedPage = dayPage('page-funded-1', { book: 'funded' })
    const both = splitDayRecords([evalPage, fundedPage])
    expect(both.days[D]).toBe(evalPage)
    expect(both.days[`funded|${D}`]).toBe(fundedPage)
    expect(both.dayExtras).toEqual({})
    // Two Funded pages of one date (a backup brought a second): the older is the day's, the other its extra.
    const later = { ...dayPage('page-funded-2', { book: 'funded' }), createdAt: NOW + 5000 }
    const two = splitDayRecords([later, fundedPage, evalPage])
    expect(two.days[`funded|${D}`]).toBe(fundedPage)
    expect(two.dayExtras[`funded|${D}`]).toEqual([later])
    expect(two.days[D]).toBe(evalPage)
  })

  it('updateDay into Funded makes the Funded page and leaves the Eval page of the date as it is', async () => {
    const evalPage = dayPage('page-eval-1', { dayNotes: { morning: 'Eval plan.', writeUps: [] } })
    seed({ days: [evalPage] })
    expect(await updateDay(D, plan('Funded plan: one trade.'), { book: 'funded' })).toBe(true)
    expect(api.createEntry).toHaveBeenCalledTimes(1)
    expect(lastSent(api.createEntry)).toMatchObject({ kind: 'day', day: D, book: 'funded', dayNotes: { morning: 'Funded plan: one trade.' } })
    expect(getTrades().days[D]).toBe(evalPage)
    expect(dayRecordOf(D)).toBe(evalPage)
    const funded = dayRecordOf(D, getTrades(), 'funded')!
    expect(funded.data).toMatchObject({ book: 'funded', dayNotes: { morning: 'Funded plan: one trade.' } })
    // A second change to the Funded page saves that page: no second create, nothing merged or trashed.
    expect(await updateDay(D, plan('Funded plan: one trade, small.'), { book: 'funded' })).toBe(true)
    expect(api.createEntry).toHaveBeenCalledTimes(1)
    expect(api.saveEntry).toHaveBeenCalledTimes(1)
    expect(lastSent(api.saveEntry)).toMatchObject({ book: 'funded', dayNotes: { morning: 'Funded plan: one trade, small.' } })
    expect(api.trashEntry).not.toHaveBeenCalled()
    expect(getTrades().days[D]).toBe(evalPage)
    expect(getTrades().dayExtras).toEqual({})
  })

  it('a batch into Funded changes only the Funded page of the date, whether by days or by create', async () => {
    const evalPage = dayPage('page-eval-1', { rawText: 'Eval words.' })
    seed({ days: [evalPage] })
    await applyBatch({ days: [{ day: D, recipe: (data) => ({ ...data, rawText: 'Funded words.' }) }], book: 'funded' }, 'Words')
    expect(getTrades().days[D]).toBe(evalPage)
    expect(dayRecordOf(D, getTrades(), 'funded')!.data).toMatchObject({ rawText: 'Funded words.', book: 'funded' })
    // A day record among `create` goes onto the Funded page.
    await applyBatch({ create: [{ ...newDayData(D), rawText: 'More funded words.' }], book: 'funded' }, 'More words')
    expect(getTrades().days[D]).toBe(evalPage)
    expect(dayRecordOf(D, getTrades(), 'funded')!.data.rawText).toBe('Funded words.\n\nMore funded words.')
    expect(Object.keys(getTrades().days).sort()).toEqual([D, `funded|${D}`])
    expect(api.trashEntry).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------- new entries

describe('a new entry goes to the calendar showing', () => {
  const words = (rawText: string): EntryData => sanitizeEntryData({ kind: 'trade', day: D, loggedAt: NOW, rawText }, NOW)

  it('createEntry: Eval showing sends no key; Funded showing sends Funded; a named calendar wins', async () => {
    seed()
    await whenSaved(createEntry(words('an eval thought')).id)
    expect('book' in lastSent(api.createEntry)).toBe(false)
    seed({ showing: 'funded' })
    await whenSaved(createEntry(words('a funded thought')).id)
    expect(lastSent(api.createEntry).book).toBe('funded')
    await whenSaved(createEntry(words('named eval')).id)
    expect(lastSent(api.createEntry).book).toBe('funded')
    const named = createEntry({ ...words('named eval'), book: 'funded' }, { book: 'eval' })
    await whenSaved(named.id)
    expect('book' in lastSent(api.createEntry)).toBe(false)
    expect('book' in named.data).toBe(false)
  })

  it('the box’s draft is in no calendar until it is sent; then it is in the one showing', async () => {
    seed({ showing: 'funded' })
    expect(await updateDraft((data) => ({ ...data, rawText: 'long MES 6100 out 6110' }))).toBe(true)
    expect(getTrades().draft!.data.draft).toBe(true)
    expect('book' in getTrades().draft!.data).toBe(false)
    expect('book' in lastSent(api.createEntry)).toBe(false)
    const sent = await submitDraft()
    expect(sent!.data.book).toBe('funded')
    expect(lastSent(api.saveEntry).book).toBe('funded')

    // With Eval showing: no key.
    seed()
    await updateDraft((data) => ({ ...data, rawText: 'short MES 6120 out 6110' }))
    expect((await submitDraft())!.data.book).toBeUndefined()

    // A reader's recipe that rebuilds the data without the key cannot drop it.
    seed({ showing: 'funded' })
    await updateDraft((data) => ({ ...data, rawText: 'long MES 6090' }))
    const rebuilt = await submitDraft({ recipe: ({ book: _dropped, ...rest }) => rest })
    expect(rebuilt!.data.book).toBe('funded')
  })
})

// ---------------------------------------------------------------- keeping the calendar

describe('an entry keeps its calendar', () => {
  it('through any recipe and any batch: only a move or an undo changes it, and a day page never moves', async () => {
    const funded = trade('funded-1', 100, 10000, { book: 'funded', rawText: 'funded trade' })
    const page = dayPage('page-funded-1', { book: 'funded', rawText: 'a funded day' })
    seed({ entries: [funded], days: [page] })
    expect(await updateEntry('funded-1', ({ book: _gone, ...rest }) => ({ ...rest, rawText: 'funded trade, more words' }))).toBe(true)
    expect(getTrades().entries['funded-1']!.data).toMatchObject({ book: 'funded', rawText: 'funded trade, more words' })
    await applyBatch({ update: [{ id: 'funded-1', recipe: (data) => withBook({ ...data, rawText: 'funded trade, batch' }, 'eval') }] }, 'A batch')
    expect(getTrades().entries['funded-1']!.data).toMatchObject({ book: 'funded', rawText: 'funded trade, batch' })
    // A day page never moves, even when asked.
    await updateEntry('page-funded-1', (data) => withBook({ ...data, rawText: 'a funded day, more' }, 'eval'), { rebook: true })
    expect(dayRecordOf(D, getTrades(), 'funded')!.data).toMatchObject({ book: 'funded', rawText: 'a funded day, more' })
    expect(dayRecordOf(D)).toBeNull()
  })

  it('Move to Funded: stored in Funded, one undo step, its page closes; Ctrl+Z and the toast’s Undo bring it back to Eval', async () => {
    const evalTrade = trade('eval-1', 100, 10000, { rawText: 'eval trade' })
    const page = dayPage('page-eval-1')
    const draft: Entry = { ...row('draft-1', sanitizeEntryData({ draft: true, day: D, loggedAt: NOW, rawText: 'half typed' }, NOW)) }
    seed({ entries: [evalTrade], days: [page], draft, pages: [{ kind: 'day', day: D }, { kind: 'entry', entryId: 'eval-1' }] })
    expect(await moveEntry('eval-1')).toBe(true)
    expect(lastSent(api.saveEntry).book).toBe('funded')
    expect(getTrades().entries['eval-1']!.data.book).toBe('funded')
    expect(getTrades().undo.map((step) => [step.kind, step.label])).toEqual([['data', 'Move to Funded']])
    expect(getTrades().pages).toEqual([{ kind: 'day', day: D }])
    expect(toast).toHaveBeenCalledWith('Moved to Funded', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }))
    expect(bookEntries().map((item) => item.id)).toEqual([])

    await undoJournal()
    expect('book' in getTrades().entries['eval-1']!.data).toBe(false)
    expect(lastSent(api.saveEntry).book).toBeUndefined()

    // Again, then the toast's Undo.
    expect(await moveEntry('eval-1')).toBe(true)
    expect(getTrades().entries['eval-1']!.data.book).toBe('funded')
    expect(await undoEntryStep('eval-1', 'Move to Funded')).toBe(true)
    expect('book' in getTrades().entries['eval-1']!.data).toBe(false)

    // Never the draft or a day page.
    const writes = api.saveEntry.mock.calls.length + api.createEntry.mock.calls.length
    expect(await moveEntry('draft-1')).toBe(false)
    expect(await moveEntry('page-eval-1')).toBe(false)
    expect(api.saveEntry.mock.calls.length + api.createEntry.mock.calls.length).toBe(writes)
  })

  it('a star, then a move: Ctrl+Z takes back the move (still starred), then the star', async () => {
    seed({ entries: [trade('eval-1', 100, 10000, { rawText: 'eval trade' })] })
    await toggleStar('eval-1')
    expect(getTrades().entries['eval-1']!.data.starredAt).toBeTypeOf('number')
    await moveEntry('eval-1')
    expect(getTrades().entries['eval-1']!.data).toMatchObject({ book: 'funded', starredAt: expect.any(Number) })
    await undoJournal()
    expect(getTrades().entries['eval-1']!.data.book).toBeUndefined()
    expect(getTrades().entries['eval-1']!.data.starredAt).toBeTypeOf('number')
    await undoJournal()
    expect(getTrades().entries['eval-1']!.data.book).toBeUndefined()
    expect(getTrades().entries['eval-1']!.data.starredAt ?? null).toBeNull()
  })
})

// ---------------------------------------------------------------- the flip

describe('the flip', () => {
  it('changes what the tab remembers and the pages open, and nothing Q reads', () => {
    const evalTrade = trade('eval-1', 100, 10000)
    const draft: Entry = row('draft-1', sanitizeEntryData({ draft: true, day: D, loggedAt: NOW, rawText: 'half typed' }, NOW))
    seed({ entries: [evalTrade, trade('eval-2', 50, 5000)], days: [dayPage('page-eval-1')], draft, pages: [{ kind: 'day', day: D }, { kind: 'compare', pinnedId: 'eval-1', otherIds: ['eval-2'] }, { kind: 'entry', entryId: 'eval-1' }] })
    setTrades({ undo: [{ kind: 'trash', id: 'gone-1', label: 'Move to Trash' }] })
    const before = getTrades()
    flipBook('funded')
    const after = getTrades()
    for (const key of ['entries', 'days', 'dayExtras', 'draft', 'undo'] as const) expect(after[key], key).toBe(before[key])
    expect(after.config.ui.book).toBe('funded')
    expect(showingBook()).toBe('funded')
    expect(after.pages).toEqual([{ kind: 'day', day: D }])
    expect(announce).toHaveBeenCalledTimes(1)
    expect(announce).toHaveBeenCalledWith('Funded calendar.')
    // Already there: nothing.
    flipBook('funded')
    expect(announce).toHaveBeenCalledTimes(1)
    expect(getTrades()).toBe(after)
    // Back to Eval: the key is gone, so the stored config is as before the calendars.
    flipBook('eval')
    expect('book' in getTrades().config.ui).toBe(false)
    expect(announce).toHaveBeenLastCalledWith('Eval calendar.')
    // No argument: the other one.
    actions.toggleBook()
    expect(showingBook()).toBe('funded')
  })

  it('does nothing before the journal is loaded', () => {
    clearTrades()
    flipBook('funded')
    expect('book' in getTrades().config.ui).toBe(false)
    expect(announce).not.toHaveBeenCalled()
  })

  it('opening a trade of the other calendar flips to it; a day page can be opened in a named calendar', () => {
    seed({ entries: [trade('eval-1', 100, 10000), trade('funded-1', 100, 10000, { book: 'funded' })] })
    openEntry('funded-1')
    expect(showingBook()).toBe('funded')
    expect(getTrades().pages.at(-1)).toEqual({ kind: 'entry', entryId: 'funded-1' })
    flipBook('eval')
    expect(getTrades().pages).toEqual([])
    openEntry('eval-1')
    expect(showingBook()).toBe('eval')
    expect(getTrades().pages).toEqual([{ kind: 'entry', entryId: 'eval-1' }])
    openDay(D, { book: 'funded' })
    expect(showingBook()).toBe('funded')
    expect(getTrades().pages).toEqual([{ kind: 'day', day: D }])
    openDay(D2, { book: 'funded' })
    expect(getTrades().pages.at(-1)).toEqual({ kind: 'day', day: D2 })
  })
})

// ---------------------------------------------------------------- every view of the calendar

describe('the views read the calendar showing; Q’s door reads both', () => {
  const together = { setup: 'silver-bullet', confluences: [{ id: 'fvg', tf: '5m' as const }, { id: 'sweep', tf: null }], instrument: 'MES' as const, direction: 'long' as const }
  function journalOfFour(): void {
    seed({
      entries: [
        trade('e1', 100, 10000, { entryMin: 9 * 60 + 40, legs: [money(10000, 'acct-eval-1')], ...together }),
        trade('e2', -50, -5000, { entryMin: 10 * 60 + 5, legs: [money(-5000, 'acct-eval-2')] }),
        trade('f1', 200, 20000, { entryMin: 9 * 60 + 50, legs: [money(20000, 'acct-pa-1')], book: 'funded' }),
        trade('f2', 100, 10000, { day: D2, entryMin: 9 * 60 + 45, legs: [money(10000, 'acct-pa-1')], book: 'funded', ...together })
      ]
    })
  }

  it('Eval showing: the list, the calendar, the sums, the day and its numbers are Eval’s; after a flip, Funded’s', () => {
    journalOfFour()
    const ids = (list: readonly Entry[]): string[] => list.map((item) => item.id).sort()
    expect(ids(lensEntries())).toEqual(['e1', 'e2'])
    expect(ids(scopeEntries())).toEqual(['e1', 'e2'])
    expect([...logRows().order].sort()).toEqual(['e1', 'e2'])
    expect(lensSummary().entries).toBe(2)
    expect(dayTradesOf(D).map((item) => item.id)).toEqual(['e1', 'e2'])
    expect(tradeNumberOf('e2')).toBe(2)
    // A trade's number is in its own calendar, whichever shows.
    expect(tradeNumberOf('f1')).toBe(1)
    expect(queryContextOf().tells.get('f1')).toBeUndefined()
    expect(queryContextOf().tells.get('e1')).toContain('first')
    expect(lastEntryWithLegs()?.id).toBe('e2')

    flipBook('funded')
    expect(ids(lensEntries())).toEqual(['f1', 'f2'])
    expect(ids(scopeEntries())).toEqual(['f1', 'f2'])
    expect([...logRows().order].sort()).toEqual(['f1', 'f2'])
    expect(lensSummary().entries).toBe(2)
    expect(dayTradesOf(D).map((item) => item.id)).toEqual(['f1'])
    expect(tradeNumberOf('f1')).toBe(1)
    expect(tradeNumberOf('e2')).toBe(2)
    // The first trade of its day in its calendar, although e1 was earlier that day in Eval.
    expect(queryContextOf().tells.get('f1')).toContain('first')
    expect(lastEntryWithLegs()?.id).toBe('f2')

    // Q's door, and pattern memory: both calendars.
    expect(ids(allEntries())).toEqual(['e1', 'e2', 'f1', 'f2'])
    expect(lookAlikesOf('f2').map((found) => found.entry.id)).toContain('e1')
  })

  it('each calendar keeps its own answers: the same arrays after flipping there and back, and stable side by side', () => {
    journalOfFour()
    const evalEntries = bookEntries()
    const evalDay = dayTradesOf(D)
    flipBook('funded')
    const fundedEntries = bookEntries()
    expect(fundedEntries).not.toBe(evalEntries)
    flipBook('eval')
    expect(bookEntries()).toBe(evalEntries)
    expect(dayTradesOf(D)).toBe(evalDay)
    // A compare page of one over a day page of the other: each asks in turn, each gets its own answer every time.
    const state = getTrades()
    const a = dayTradesOf(D, state, 'eval')
    const b = dayTradesOf(D, state, 'funded')
    for (let round = 0; round < 3; round++) {
      expect(dayTradesOf(D, state, 'eval')).toBe(a)
      expect(dayTradesOf(D, state, 'funded')).toBe(b)
    }
    expect(soleBookOfDay(D2)).toBe('funded')
    expect(soleBookOfDay(D)).toBeUndefined()
    expect(soleBookOfDay('2026-12-24')).toBeUndefined()
  })
})

// ---------------------------------------------------------------- the day's words

describe('the day’s words land in the calendar they were written in', () => {
  it('a write-up placed on the Funded page goes onto Funded’s trades and page only', async () => {
    const e1 = trade('e1', 100, 10000, { entryMin: 9 * 60 + 40, instrument: 'MES', direction: 'long', entryPrice: 610000, exitPrice: 610400, contracts: 1 })
    const e2 = trade('e2', -50, -5000, { entryMin: 10 * 60 + 5, instrument: 'MES', direction: 'short', entryPrice: 611000, exitPrice: 611200, contracts: 1 })
    const f1 = trade('f1', 200, 20000, { entryMin: 9 * 60 + 50, instrument: 'MES', direction: 'long', entryPrice: 610200, exitPrice: 610800, contracts: 1, book: 'funded' })
    const evalPage = dayPage('page-eval-1', { rawText: 'Eval day.' })
    seed({ entries: [e1, e2, f1], days: [evalPage] })
    const text = 'Long MES at 9:50 off the London low sweep, felt calm the whole time.'
    const result = await writeUp.placeWriteUp(D, text, 'funded')
    expect(result.kind).toBe('placed')
    const state = getTrades()
    expect(state.entries.e1).toBe(e1)
    expect(state.entries.e2).toBe(e2)
    expect(state.days[D]).toBe(evalPage)
    expect(state.entries.f1!.data.rawText).toContain('London low sweep')
    expect(state.entries.f1!.data.book).toBe('funded')
    const page = dayRecordOf(D, state, 'funded')!
    expect(page.data.book).toBe('funded')
    expect(page.data.dayNotes!.writeUps.map((item) => item.text)).toEqual([text])
    // Whatever the reader made from the words is Funded too.
    for (const made of Object.values(state.entries).filter((item) => !['e1', 'e2', 'f1'].includes(item.id))) expect(made.data.book).toBe('funded')
  })

  it('the box’s words are kept per page: Funded under its own key, Eval under the key it always had', () => {
    seed()
    writeUp.keepDraft(D, 'x', 'funded')
    writeUp.keepDraft(D, 'y', 'eval')
    expect(stored.get(`tn.day.draft.funded.${D}`)).toBe('x')
    expect(stored.get(`tn.day.draft.${D}`)).toBe('y')
    expect(writeUp.draftOf(D, 'funded')).toBe('x')
    expect(writeUp.draftOf(D, 'eval')).toBe('y')
    // Without a calendar: the one showing.
    expect(writeUp.draftOf(D)).toBe('y')
    writeUp.keepDraft(D, '', 'funded')
    expect(stored.has(`tn.day.draft.funded.${D}`)).toBe(false)
    expect(stored.get(`tn.day.draft.${D}`)).toBe('y')
  })

  it('an old run of the Funded calendar is split into Funded trades, whichever calendar shows', async () => {
    const run = entry('run-funded-1', {
      kind: 'run',
      day: D,
      book: 'funded',
      instrument: 'MES',
      legs: [money(30000, 'acct-pa-1')],
      rawText: 'took 2 trades. 9:41 long MES 6104.25, out 6110.25. 10:02 short MES 6112.00, out 6108.00.'
    })
    seed({ entries: [run] })
    expect(showingBook()).toBe('eval')
    const result = await writeUp.splitRun(D, 'run-funded-1')
    expect(result.kind).toBe('split')
    await settle()
    const made = Object.values(getTrades().entries)
    expect(made.map((item) => [item.data.direction, item.data.entryMin])).toEqual([
      ['long', 9 * 60 + 41],
      ['short', 10 * 60 + 2]
    ])
    expect(made.some((item) => item.id === 'run-funded-1')).toBe(false)
    for (const item of made) expect(item.data.book, item.id).toBe('funded')
    expect(bookEntries()).toEqual([])
    expect(bookEntries(getTrades(), 'funded')).toHaveLength(2)
  })
})
