/**
 * His words on a trade while he is still writing them (trades/entry/keptWords.ts): a look at the
 * chart stores them unread, so half a sentence never fills a number that then stays; one time in
 * the box is one undo step; and what the last run kept is read when the journal next opens.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { clearTrades, getTrades, setTrades } from '../../../src/renderer/src/trades/store'
import { entry, journal } from './fixtures'

const NOW = Date.UTC(2026, 10, 28, 1, 0)
const door = vi.hoisted(() => ({ fails: false, speller: null as null | Promise<null> }))

vi.mock('../../../src/renderer/src/lib/api', () => ({
  api: {
    saveEntry: vi.fn(async ({ id, data, expectedRevision }: { id: string; data: EntryData; expectedRevision: number }) => {
      if (door.fails) throw new Error('The disk is full.')
      return { status: 'ok', entry: { id, data, revision: expectedRevision + 1, createdAt: NOW, updatedAt: NOW, deletedAt: null } }
    }),
    saveJournalConfig: vi.fn(async (config: JournalConfig) => ({ config, keptAccountIds: [] }))
  }
}))
vi.mock('../../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../../src/renderer/src/lib/spelling', () => ({ loadSpelling: () => door.speller ?? Promise.resolve(null) }))
vi.mock('../../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), registerFlusher: vi.fn(() => () => undefined), reportUnsavedFrom: vi.fn(), toast: vi.fn(), switchTab: async () => true }))
vi.mock('../../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

const { keepWords, saveWords, readKeptWords } = await import('../../../src/renderer/src/trades/entry/keptWords')
const { resetJournal, undoJournal } = await import('../../../src/renderer/src/trades/actions')

const stored = new Map<string, string>()
beforeEach(() => {
  door.fails = false
  door.speller = null
  stored.clear()
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) }
  })
})
afterEach(async () => {
  clearTrades()
  await resetJournal()
  vi.unstubAllGlobals()
})

let count = 0
function holds(rawText: string): Entry {
  const held = entry(`trade-${++count}`, { rawText })
  setTrades({ loaded: true, entries: { [held.id]: held }, config: journal() })
  return held
}
const dataOf = (id: string): EntryData => getTrades().entries[id]!.data

/** An entry without what differs from entry to entry: when it was logged, and the ids made for it. */
const bare = (data: EntryData): unknown => ({ ...data, loggedAt: 0, legs: data.legs.map((leg) => ({ ...leg, id: '' })) })

const HALF = 'took 15 contracts on it bc i was down 400'
const WHOLE = `${HALF} and wanted it back. -2100`

describe('words he is still writing', () => {
  it('are stored as typed and not read', async () => {
    const { id } = holds('')
    const before = dataOf(id)
    expect(await keepWords(id, HALF)).toBe(true)
    expect(dataOf(id)).toEqual({ ...before, rawText: HALF })
  })

  it('leave nothing behind that the whole sentence does not say', async () => {
    const through = holds('')
    await keepWords(through.id, HALF)
    await saveWords(through.id, WHOLE, true)
    const looked = dataOf(through.id)
    const straight = holds('')
    await saveWords(straight.id, WHOLE)
    const direct = dataOf(straight.id)
    expect(bare(looked)).toEqual(bare(direct))
    // Read on the way, the half is money of his, and it stays: that is what must not happen.
    const read = holds('')
    await saveWords(read.id, HALF)
    expect(dataOf(read.id).legs).toMatchObject([{ netCents: -40_000 }])
    await saveWords(read.id, WHOLE)
    expect(bare(dataOf(read.id))).not.toEqual(bare(direct))
  })

  it('are one step back, however often he looked away', async () => {
    const { id } = holds('Long.')
    await keepWords(id, 'Long. In at')
    await keepWords(id, 'Long. In at 7402', true)
    const { line } = await saveWords(id, 'Long. In at 7402.25', true)
    expect(line).toMatch(/^Filled/)
    expect(dataOf(id)).toMatchObject({ rawText: 'Long. In at 7402.25', entryPrice: 740_225 })
    await undoJournal()
    expect(dataOf(id)).toMatchObject({ rawText: 'Long.', entryPrice: null })
  })

  it('are stored before the word list has arrived', async () => {
    const { id } = holds('')
    let arrive: (speller: null) => void = () => undefined
    door.speller = new Promise((resolve) => (arrive = resolve))
    const done = saveWords(id, 'Long. In at 7402.25')
    await vi.waitFor(() => expect(getTrades().saving[id]).toBeUndefined())
    expect(dataOf(id)).toMatchObject({ rawText: 'Long. In at 7402.25', entryPrice: null })
    arrive(null)
    await done
    expect(dataOf(id).entryPrice).toBe(740_225)
  })

  it('say so when they could not be stored, and stay where he wrote them', async () => {
    const { id } = holds('Long.')
    door.fails = true
    expect(await keepWords(id, 'Long. Waited')).toBe(false)
    expect(await saveWords(id, 'Long. Waited for it')).toEqual({ stored: false, line: null })
    expect(dataOf(id).rawText).toBe('Long. Waited for it')
  })

  it('are read when the journal next opens, once', async () => {
    const { id } = holds('Long.')
    await keepWords(id, 'Long. In at 7402.25')
    // The app ended here; the next start has the stored words.
    const kept = getTrades().entries[id]!
    clearTrades()
    setTrades({ loaded: true, entries: { [id]: kept }, config: journal() })
    await readKeptWords()
    expect(dataOf(id).entryPrice).toBe(740_225)
    expect(getTrades().undo).toEqual([])
    expect(stored.size).toBe(0)
  })
})
