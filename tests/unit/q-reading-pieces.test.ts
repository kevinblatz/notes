/**
 * The first look at a year of notes is most of a second of work. It is done in the browser's idle
 * moments, in short pieces: a key he presses meanwhile waits for one piece, never for the rest.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setQ } from '@shared/qSwitch'
import type { Note } from '@shared/types'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown>, tab: 'notes', view: { mode: 'board' }, noteBesideQ: null } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
const read = vi.hoisted(() => ({ entries: 0, reads: [] as string[], takes: 3 }))
vi.mock('@shared/noteEntries', async (original) => {
  const real = await original<typeof import('@shared/noteEntries')>()
  return { ...real, entriesOf: (...args: Parameters<typeof real.entriesOf>) => (read.entries++, real.entriesOf(...args)) }
})
vi.mock('../../src/renderer/src/q/notes/reads', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/q/notes/reads')>()
  return {
    ...real,
    readsOf: (...args: Parameters<typeof real.readsOf>) => {
      clock += read.takes
      read.reads.push(args[0])
      return real.readsOf(...args)
    }
  }
})
const { allReads, readsReady, sharedCount } = await import('../../src/renderer/src/q/notes/collect')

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
