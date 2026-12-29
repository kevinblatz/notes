/**
 * What he told Q he did ("I'm in", "passing on this one") is in the notes file too, so every copy and
 * backup has it (src/renderer/src/q/research/notesFile.ts, moments.ts, src/shared/qDays.ts): put
 * back when the window's own store comes up without it, each one read by itself, and merged with a
 * backup's. The window's store is a stand-in here. Everything is made up.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DayChanges, DayKind } from '@shared/qDays'
import type { Moment } from '../../src/renderer/src/q/research/decisions'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir } from './helpers'

type Row = Record<string, unknown>
const world = vi.hoisted(() => ({
  library: null as unknown as Library,
  now: 0,
  /** The window's research store: a map for each of its tables. */
  stores: {} as Record<string, Map<string, unknown>>,
  flush: null as (() => Promise<boolean>) | null,
  older: false,
  frame: undefined as string | undefined
}))
vi.mock('../../src/renderer/src/q/research/db', () => ({
  readAll: async (name: string) => structuredClone([...(world.stores[name] ??= new Map()).values()]),
  readOne: async (name: string, key: string) => structuredClone((world.stores[name] ??= new Map()).get(key)),
  commit: async (...ops: Array<[string, string, unknown?]>) => {
    for (const [name, key, value] of ops) {
      const store = (world.stores[name] ??= new Map())
      if (value === undefined) store.delete(key)
      else store.set(key, structuredClone(value))
    }
  }
}))
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    pageStore: async () => world.library.getPageStore(false),
    loadDays: async (kind: DayKind) => structuredClone(world.library.getDays(kind)),
    savePageStore: async (changes: Record<string, string | null>, more?: { at: number; days: DayChanges }) => world.library.savePageStore(structuredClone(changes), structuredClone(more))
  }
}))
vi.mock('../../src/renderer/src/state/actions', () => ({ registerFlusher: (flush: () => Promise<boolean>) => ((world.flush = flush), () => undefined) }))
vi.mock('../../src/renderer/src/state/store', () => ({ appNow: () => world.now }))
vi.mock('../../src/renderer/src/q/box', () => ({}))
vi.mock('../../src/renderer/src/q/memory', () => ({ initial: { get older() { return world.older } } }))
vi.mock('../../src/renderer/src/q/notesFile', () => ({ known: Promise.resolve() }))
vi.mock('../../src/renderer/src/q/tape/TapeWatch', () => ({ captureTapeFrame: async () => world.frame }))
vi.mock('../../src/renderer/src/trades/select', () => ({ allEntries: () => [] }))
vi.mock('../../src/renderer/src/trades/store', () => ({ getTrades: () => ({ loaded: true }) }))

const DAY = 86_400_000
const MONDAY = Date.parse('2026-12-14T09:35:00-06:00')
let disk: Map<string, string>
beforeEach(() => {
  Object.assign(world, { library: new Library(tempDir()), now: MONDAY, stores: {}, flush: null, older: false, frame: undefined })
  disk = new Map()
  vi.stubGlobal('localStorage', {
    get length() {
      return disk.size
    },
    key: (index: number) => [...disk.keys()][index] ?? null,
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => void disk.set(key, value),
    removeItem: (key: string) => void disk.delete(key)
  })
  vi.stubGlobal('document', { addEventListener: () => undefined })
  // Written when a test says so (`mirrorPage`), and by no timer.
  vi.stubGlobal('window', { get localStorage() { return localStorage }, setInterval: () => 0, setTimeout: () => 0 })
})
afterEach(() => {
  world.library.close()
  vi.unstubAllGlobals()
  cleanupTempDirs()
})

/** The app starts: the notes file and the window's store are as the last run left them. */
async function start() {
  vi.resetModules()
  world.flush = null
  const mirror = await import('../../src/renderer/src/state/pageStore')
  const moments = await import('../../src/renderer/src/q/research/moments')
  mirror.startPageStore()
  await vi.waitFor(() => expect(world.flush).not.toBeNull())
  const { restoreDecisions } = await import('../../src/renderer/src/q/research/notesFile')
  await restoreDecisions([])
  await mirror.mirrorPage()
  return { ...mirror, ...moments }
}
const inFile = (): Row[] => world.library.getDays('decided') as unknown as Row[]
const words = (moments: readonly { text?: unknown }[]): unknown[] => moments.map((moment) => moment.text)

it('goes into the notes file as he says it, a row for each trading day, without the picture', async () => {
  world.frame = 'data:image/jpeg;base64,AAAA'
  const app = await start()
  await app.logDecision('entry', 'I’m in long MES', MONDAY)
  world.now = MONDAY + DAY
  await app.logDecision('pass', 'Passing on the 9:35 long', MONDAY + DAY)
  await app.mirrorPage()
  expect(Object.keys(world.library.getPageStore()).filter((key) => key.startsWith('tn.q.days.'))).toEqual(['tn.q.days.decided.2026-12-14', 'tn.q.days.decided.2026-12-15'])
  expect(inFile()).toEqual([
    expect.objectContaining({ kind: 'entry', text: 'I’m in long MES', at: MONDAY, writtenAt: MONDAY, symbol: 'MES', direction: 'long', image: true }),
    expect.objectContaining({ kind: 'pass', text: 'Passing on the 9:35 long', at: MONDAY + DAY })
  ])
  expect(JSON.stringify(world.library.getPageStore())).not.toContain('base64')
  // It is not carried by the window at every start: only the notes file has it.
  expect(Object.keys(world.library.getPageStore(false)).filter((key) => key.startsWith('tn.q.days.'))).toEqual([])
  // The next start has nothing to write.
  const saved = vi.spyOn(world.library, 'savePageStore')
  await start()
  expect(saved.mock.calls.filter(([, more]) => Object.keys(more?.days ?? {}).length > 0)).toEqual([])
})

it('a link by hand, taken off again, and a deletion are the same there', async () => {
  const app = await start()
  const first = await app.logDecision('entry', 'I’m in', MONDAY)
  const second = await app.logDecision('pass', 'I’m passing', MONDAY + 60_000)
  await app.linkMoment(first.id, 'trade-1')
  await app.mirrorPage()
  expect(inFile()[0]).toMatchObject({ entryId: 'trade-1', manual: true })
  await app.linkMoment(first.id, undefined)
  await app.removeMoment(second.id)
  await app.mirrorPage()
  expect(inFile()).toEqual([expect.not.objectContaining({ entryId: expect.anything() as unknown })])
  expect(words(inFile())).toEqual(['I’m in'])
})

it('when the window’s store comes up empty, they are all back, and say nothing of a picture that is gone', async () => {
  world.frame = 'data:image/jpeg;base64,AAAA'
  let app = await start()
  await app.logDecision('entry', 'I’m in long MES', MONDAY)
  await app.logDecision('exit', 'I’m out', MONDAY + 600_000)
  await app.mirrorPage()
  world.stores = {}
  app = await start()
  expect(words(app.readMoments())).toEqual(['I’m in long MES', 'I’m out'])
  expect(app.readMoments()[0]).toMatchObject({ at: MONDAY, writtenAt: MONDAY, symbol: 'MES', direction: 'long', group: app.readMoments()[1]!.group })
  expect(app.readMoments()[0]!.image).toBeUndefined()
  expect([...world.stores['ideas']!.values()]).toHaveLength(2)
})

it('one that is gone here is lost, unless an older version ran since: then he deleted it there', async () => {
  let app = await start()
  const first = await app.logDecision('entry', 'I’m in', MONDAY)
  await app.logDecision('exit', 'I’m out', MONDAY + 600_000)
  await app.mirrorPage()
  world.stores['ideas']!.delete(first.id)
  app = await start()
  expect(words(app.readMoments())).toEqual(['I’m in', 'I’m out'])
  world.stores['ideas']!.delete(first.id)
  world.older = true
  app = await start()
  expect(words(app.readMoments())).toEqual(['I’m out'])
  expect(words(inFile())).toEqual(['I’m out'])
  // Nothing at all there is no deletion.
  world.stores = {}
  app = await start()
  expect(words(app.readMoments())).toEqual(['I’m out'])
})

it('each is read by itself: a bad one is left where it is, and a bad field costs only that field', async () => {
  const good = { id: 'good', kind: 'entry', at: MONDAY, writtenAt: MONDAY, text: 'I’m in', group: 'good' }
  world.stores['ideas'] = new Map<string, unknown>([
    ['good', { ...good, symbol: 7, direction: 'sideways' }],
    ['bad', { id: 'bad', kind: 'entry', at: 'soon', text: 'I’m in' }],
    ['later', { id: 'later', kind: 'hold', at: MONDAY, text: 'made by a later version' }],
    ['none', null]
  ])
  const app = await start()
  expect(app.readMoments()).toEqual([good])
  expect(world.stores['ideas']!.size).toBe(4)
  expect(words(inFile())).toEqual(['I’m in'])
  // The notes file: a day that cannot be read costs that day, a row that cannot be read stays where it is.
  world.library.savePageStore({ 'tn.q.days.decided.2026-12-11': '[{"id":' }, {})
  world.library.savePageStore({ 'tn.q.days.decided.2026-12-10': JSON.stringify([{ id: 'odd', at: 1, kind: 'hold' }, { ...good, id: 'thursday', at: MONDAY - 4 * DAY }]) }, {})
  world.stores = {}
  const again = await start()
  expect(again.readMoments().map((moment: Moment) => moment.id)).toEqual(['thursday', 'good'])
  expect(world.library.getDays('decided').map((row) => row.id)).toContain('odd')
})

it('a backup brings its own, once, over nothing that is here', async () => {
  const app = await start()
  const mine = await app.logDecision('entry', 'I’m in', MONDAY)
  await app.mirrorPage()
  const theirs = { id: 'theirs', kind: 'pass', at: MONDAY - DAY, writtenAt: MONDAY - DAY, text: 'Passed on the open', image: true }
  const page = { 'tn.q.days.decided.2026-12-14': JSON.stringify([{ ...inFile()[0], text: 'an older wording' }]), 'tn.q.days.decided.2026-12-11': JSON.stringify([theirs]) }
  for (const mode of ['merge', 'replace', 'merge'] as const) expect(await app.takePageStore(mode, page)).toBe(true)
  expect(app.readMoments().map((moment: Moment) => [moment.id, moment.text])).toEqual([['theirs', 'Passed on the open'], [mine.id, 'I’m in']])
  expect(words(inFile())).toEqual(['Passed on the open', 'I’m in'])
})
