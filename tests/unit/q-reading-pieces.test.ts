/**
 * The first look at a year of notes is most of a second of work. It is done in the browser's idle
 * moments, in short pieces: a key he presses meanwhile waits for one piece, never for the rest.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CT, ctParts } from '@shared/bias/clock'
import type { NoteEntry } from '@shared/noteEntries'
import { setQ } from '@shared/qSwitch'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { journalClock } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import type { Note, RichNode } from '@shared/types'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown>, tab: 'notes', view: { mode: 'board' }, noteBesideQ: null } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
const read = vi.hoisted(() => ({ entries: 0, looks: 0, reads: [] as string[], takes: 3, onRead: null as (() => void) | null }))
vi.mock('@shared/noteEntries', async (original) => {
  const real = await original<typeof import('@shared/noteEntries')>()
  /** The entry, each look at whether it is words or a picture counted. */
  const counted = (entry: NoteEntry): NoteEntry => {
    const { kind } = entry
    return Object.defineProperty({ ...entry }, 'kind', { enumerable: true, get: () => (read.looks++, kind) })
  }
  return { ...real, entriesOf: (...args: Parameters<typeof real.entriesOf>) => (read.entries++, real.entriesOf(...args).map(counted)) }
})
vi.mock('../../src/renderer/src/q/notes/reads', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/q/notes/reads')>()
  return {
    ...real,
    readsOf: (...args: Parameters<typeof real.readsOf>) => {
      clock += read.takes
      read.reads.push(args[0])
      read.onRead?.()
      return real.readsOf(...args)
    }
  }
})
// Q's Moments are in IndexedDB, which node has not got.
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => [] }))
const { allReads, readsBefore, readsReady, sharedCount } = await import('../../src/renderer/src/q/notes/collect')
const { search } = await vi.importActual<{ search: (args: { text: string }, entries: Entry[], config: JournalConfig, history: undefined, now: number) => Promise<{ count: number; withWords: number; matches: unknown[] }> }>('../../src/renderer/src/q/matches/search')

const DAY = 86_400_000
/** The time as the page sees it: reading one note takes `read.takes` ms of it, nothing else any. */
let clock = 0
/** How many notes each piece read, and how long it went on. */
let pieces: Array<{ notes: number; ms: number }> = []

const note = (n: number): Note => ({
  id: `note-${String(n).padStart(4, '0')}`,
  kind: 'note',
  title: null,
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Triple top on the 15m, 4H FVG below, read ${n}.` }] }] },
  plainText: '',
  captions: '',
  tags: [],
  collapsed: false,
  createdAt: 1_760_000_000_000 + n,
  updatedAt: 1_760_000_000_000 + n,
  deletedAt: null,
  revision: 1,
  extra: setQ({ extra: {} }, true, 1_760_000_000_000)
})

/** An MES long a file brought, in at `tIn` and out ten minutes later. */
function fileTrade(id: string, tIn: number): Entry {
  const day = ctParts(tIn).day
  const minutes = journalClock(tIn, CT).minutes
  const data: EntryData = {
    ...newEntryData(tIn, defaultJournalConfig(CT, tIn)),
    draft: false,
    day,
    entryMin: minutes,
    exitMin: minutes + 10,
    instrument: 'MES',
    direction: 'long',
    legs: [{ id: `leg-${id}`, accountId: 'Sample-1', unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: 12_500, netFrom: 'file', feesCents: 0 }],
    imported: { source: 'tradesyncer', at: tIn, contract: 'MESH6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut: tIn + 10 * 60_000 }
  }
  return { id, revision: 1, createdAt: tIn + DAY, updatedAt: tIn + DAY, deletedAt: null, data }
}

beforeEach(() => {
  clock = 0
  pieces = []
  read.entries = 0
  read.reads = []
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestIdleCallback', (run: (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void) => {
    // The browser gives an idle moment as much as 50 ms.
    setTimeout(() => {
      const from = { notes: read.reads.length, at: clock }
      run({ didTimeout: false, timeRemaining: () => 50 - (clock - from.at) })
      // What the callback started runs on in the microtasks after it.
      setTimeout(() => pieces.push({ notes: read.reads.length - from.notes, ms: clock - from.at }), 0)
    }, 0)
    return 0
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('a year of notes is read in pieces of a few milliseconds, each note once', async () => {
  read.takes = 3
  store.state.notes = Object.fromEntries(Array.from({ length: 40 }, (_, n) => [note(n).id, note(n)]))
  await readsReady()
  await new Promise((done) => setTimeout(done, 5))
  expect(read.reads).toHaveLength(40)
  expect(new Set(read.reads).size).toBe(40)
  // A piece ends with the note that takes it past 8 ms.
  expect(Math.max(...pieces.map((piece) => piece.ms))).toBeLessThanOrEqual(8 + 3)
  expect(pieces.length).toBeGreaterThanOrEqual(13)
  expect(allReads()).toHaveLength(40)
  expect(read.reads, 'nothing is read a second time').toHaveLength(40)
})

it('knowing how many notes there are takes none of them apart: that comes with the pieces', async () => {
  store.state.notes = Object.fromEntries(Array.from({ length: 25 }, (_, n) => [note(100 + n).id, note(100 + n)]))
  expect(sharedCount()).toBe(25)
  expect(read.entries).toBe(0)
  await readsReady()
  expect(read.entries).toBe(25)
})

describe('a year of days, a note of each', () => {
  /** 9:00 AM in Chicago on a Monday. */
  const monday = Date.parse('2026-01-05T15:00:00Z')
  const LINES = 6
  /** A note of the morning of day `n`: six lines, a minute apart, each with its written time. */
  const morning = (n: number): Note => {
    const at = monday + n * DAY
    const line = (i: number): RichNode => ({ type: 'paragraph', attrs: { writtenAt: at + i * 60_000 }, content: [{ type: 'text', text: `Triple top on the 15m, 4H FVG below, day ${n} line ${i}.` }] })
    return { ...note(1000 * run + n), createdAt: at, content: { type: 'doc', content: Array.from({ length: LINES }, (_, i) => line(i)) } }
  }
  const days = 250
  /** Notes of their own for each test: what one has read is kept. */
  let run = 0

  beforeEach(() => {
    run++
    store.state.notes = Object.fromEntries(Array.from({ length: days }, (_, n) => [morning(n).id, morning(n)]))
  })

  it('what he had read before one trade is looked for in the notes of its own days, not in every note written since', () => {
    // Tuesday of the second week, half an hour after his last line.
    const at = monday + 8 * DAY + 35 * 60_000
    const before = readsBefore(at, CT)
    expect(before).toHaveLength(1)
    expect(before[0]).toContain('day 8 line 0')
    expect(before[0]).toContain('day 8 line 5')
    read.looks = 0
    // A minute later the same lines are his reads; the notes of the other 249 days are not gone through for it.
    expect(readsBefore(at + 60_000, CT)).toEqual(before)
    expect(read.looks).toBeLessThanOrEqual(3 * LINES)
  })

  it('a search over every trade reads his notes in short pieces, the window free between them, and finds what it always found', async () => {
    const config = defaultJournalConfig(CT, monday)
    const trades = Array.from({ length: days }, (_, n) => fileTrade(`trade-${n}`, monday + n * DAY + 42 * 60_000))
    const now = monday + (days + 1) * DAY
    // Where each note was read: between two of the window's own turns.
    let turn = 0
    const reads = new Map<number, number>()
    read.onRead = () => void reads.set(turn, (reads.get(turn) ?? 0) + 1)
    let open = true
    const next = (): void => {
      turn++
      if (open) setImmediate(next)
    }
    setImmediate(next)
    const report = await search({ text: 'MES long, 15m FVG' }, trades, config, undefined, now)
    open = false
    read.onRead = null
    expect(report.count).toBe(days)
    expect(report.withWords).toBe(days)
    expect(report.matches.length).toBeGreaterThan(0)
    expect([...reads.values()].reduce((sum, n) => sum + n, 0)).toBe(days)
    // A piece ends with the note that takes it past 24 ms.
    expect(Math.max(...reads.values()) * read.takes).toBeLessThanOrEqual(24 + read.takes)
  })
})
