/**
 * A setup he passes on at the chart ("I'm passing on the short, no shift yet"), told to Q (q/capture/
 * told.ts, pass.ts): it is the "Didn't take it" entry the day box makes of one, there at once and once
 * only, also when he tells the same setup again in the evening. The journal's own store does it here;
 * the store of what he told Q is a stand-in. Every word is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import type { TnApi } from '../../../src/preload/api'
import type { Moment } from '../../../src/renderer/src/q/research/decisions'
import { clearTrades, getTrades, setTrades } from '../../../src/renderer/src/trades/store'

const world = vi.hoisted(() => ({ now: 0, stores: {} as Record<string, Map<string, unknown>>, frame: undefined as string | undefined, full: false }))
const row = (id: string, data: EntryData, revision = 1) => ({ id, data: sanitizeEntryData(data, world.now), revision, createdAt: world.now, updatedAt: world.now, deletedAt: null })
vi.mock('../../../src/renderer/src/q/research/db', () => ({
  readAll: async (name: string) => structuredClone([...(world.stores[name] ??= new Map()).values()]),
  readOne: async (name: string, key: string) => structuredClone((world.stores[name] ??= new Map()).get(key)),
  commit: async (...ops: Array<[string, string, unknown?]>) => {
    if (world.full) throw new Error('Local storage is full or unavailable.')
    for (const [name, key, value] of ops) {
      const store = (world.stores[name] ??= new Map())
      if (value === undefined) store.delete(key)
      else store.set(key, structuredClone(value))
    }
  }
}))
vi.mock('../../../src/renderer/src/q/tape/TapeWatch', () => ({ captureTapeFrame: async () => world.frame }))
vi.mock('../../../src/renderer/src/lib/api', () => ({
  api: {
    listImportFiles: vi.fn(async () => []),
    trashEntry: vi.fn(async () => ({ trashCount: 1 })),
    createEntry: vi.fn(async ({ id, data }) => ({ entry: row(id, data) })),
    saveEntry: vi.fn(async ({ id, data, expectedRevision }) => ({ status: 'ok', entry: row(id, data, expectedRevision + 1) }))
  }
}))
vi.mock('../../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn(async (file: File) => ({ attachment: { id: `picture-${file.size}` }, width: 2, height: 1 })) }))
vi.mock('../../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), reportUnsavedFrom: vi.fn(), toast: vi.fn(), switchTab: async () => true }))
vi.mock('../../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

const { tell } = await vi.importActual<typeof import('../../../src/renderer/src/q/capture/told')>('../../../src/renderer/src/q/capture/told')
const { canUndoCapture, captureTrade, undoCapture } = await vi.importActual<typeof import('../../../src/renderer/src/q/capture/log')>('../../../src/renderer/src/q/capture/log')
const { readMoments, relinkMoments, removeMoment } = await vi.importActual<typeof import('../../../src/renderer/src/q/research/moments')>('../../../src/renderer/src/q/research/moments')
const { placeWriteUp } = await vi.importActual<typeof import('../../../src/renderer/src/trades/day/writeUp')>('../../../src/renderer/src/trades/day/writeUp')
const { api } = await vi.importMock<{ api: TnApi }>('../../../src/renderer/src/lib/api')
const { importImageFile } = await vi.importMock<{ importImageFile: (file: File) => Promise<unknown> }>('../../../src/renderer/src/lib/images')

const FRAME = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='
const LATER = 'data:image/png;base64,iVBORw0KGgo='
/** Each test is on a Wednesday of its own in Chicago, a week after the last, so that nothing told in one is recent in the next. */
let week = -1
const at = (clock: string): number => Date.parse(`2026-11-04T${clock}:00-06:00`) + week * 7 * 86_400_000
const today = (): string => new Date(at('12:00')).toISOString().slice(0, 10)
const say = (kind: Moment['kind'], words: string, clock: string) => {
  world.now = at(clock)
  vi.setSystemTime(world.now)
  return tell(kind, words, world.now)
}
const setups = (): EntryData[] => Object.values(getTrades().entries).map(({ data }) => data)
const told = (): Moment[] => readMoments().filter((moment) => moment.at >= at('00:00'))

beforeEach(() => {
  week++
  vi.useFakeTimers({ toFake: ['Date'] })
  // The day box keeps the words of a write-up taken back; no timer of it runs here.
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => undefined })
  Object.assign(world, { now: at('08:00'), frame: undefined, full: false })
  vi.setSystemTime(world.now)
  vi.clearAllMocks()
  clearTrades()
  setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', world.now) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a setup he tells Q he passes on', () => {
  it('is one "Didn’t take it" entry with the idea before it, the minute he said it, and nothing of a trade', async () => {
    await say('idea', 'Looking at an MNQ short off the London high', '09:31')
    const { entryId, decision, message } = await say('pass', 'I’m passing, no shift yet', '09:36')
    const [data, ...more] = setups()
    expect(more).toEqual([])
    expect(data).toMatchObject({ missed: true, draft: false, day: today(), entryMin: 9 * 60 + 36, instrument: 'MNQ', direction: 'short', rawText: 'Looking at an MNQ short off the London high\nI’m passing, no shift yet' })
    expect(data).toMatchObject({ exitMin: null, exitPrice: null, outcome: null, r: null, contracts: null, legs: [], rules: [] })
    expect(data!.imported).toBeFalsy()
    expect(message).toMatch(/^MNQ short at 9:36 · .*\nSaved as “Didn’t take it” in Trades\. Excluded from results/)
    // The moment is kept with its time and its idea: the proof that he said it then, and the idea is over.
    expect(told().map(({ kind, text, entryId: of, group }) => [kind, text, of, group === told()[0]!.group])).toEqual([
      ['idea', 'Looking at an MNQ short off the London high', undefined, true],
      ['pass', 'I’m passing, no shift yet', entryId, true]
    ])
    expect(told()[1]).toMatchObject({ id: decision, writtenAt: at('09:36') })
    expect((await say('entry', 'I’m in', '09:40')).entryId).toBeUndefined()
    expect(told()[2]!.group).not.toBe(told()[0]!.group)
  })

  it('what he says with it counts before the idea: his level, his time, the other side', async () => {
    await say('idea', 'Looking at an MES long at 6890 off the FVG', '09:31')
    await say('pass', 'I’m passing', '09:36')
    expect(setups()[0]).toMatchObject({ instrument: 'MES', direction: 'long', entryPrice: 689000, entryMin: 9 * 60 + 36 })
    await say('idea', 'Looking at an MES long', '10:01')
    await say('pass', 'Passing on the 10:04 short at 6893.25, too late', '10:09')
    expect(setups()[1]).toMatchObject({ direction: 'short', entryPrice: 689325, entryMin: 10 * 60 + 4, rawText: 'Passing on the 10:04 short at 6893.25, too late' })
  })

  it('a pass he makes now has its minute from the clock; one he tells of afterwards has the time he says, else none', async () => {
    for (const [words, minute] of [
      ['Passing on the MNQ long, choppy', 10 * 60 + 30],
      ['I’m passing on this one', 10 * 60 + 30],
      ['Mark a pass on the MES short', 10 * 60 + 30],
      ['just passed on the MES short', 10 * 60 + 30],
      ['Passed on the MES short this morning, no shift', null],
      ['skipped the 9:20 MES short, scared', 9 * 60 + 20]
    ] as const) {
      await say('pass', words, '10:30')
      expect(setups().at(-1)!.entryMin, words).toBe(minute)
      clearTrades()
      setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', world.now) })
    }
    // What became of an idea is of now, however he says it.
    await say('idea', 'Looking at an MES long', '10:40')
    await say('pass', 'passed on that one, no displacement', '10:44')
    expect(setups()[0]).toMatchObject({ instrument: 'MES', direction: 'long', entryMin: 10 * 60 + 44 })
  })

  it('logged with "Log trade" it is the same entry: its side, level, time and tags are in no trade', async () => {
    const log = async (words: string) => {
      vi.setSystemTime(at('15:10'))
      const { entryId } = await captureTrade(words)
      return getTrades().entries[entryId!]!.data
    }
    expect(await log('a setup I passed on: MES short at 6890 at 9:20, no shift')).toMatchObject({ missed: true, instrument: 'MES', direction: 'short', entryPrice: 689000, entryMin: 9 * 60 + 20, outcome: null, contracts: null })
    const swept = await log('missed the MNQ short off the eqh sweep, didnt take it')
    expect(swept).toMatchObject({ missed: true, instrument: 'MNQ', direction: 'short', entryMin: null })
    expect(swept.confluences.map((tag) => tag.id)).toContain('eqh')
    // What Q reads of it as of a trade stays, where he does not say it as of a pass.
    expect(await log('I missed this trade. MES long.')).toMatchObject({ missed: true, instrument: 'MES', direction: 'long', entryMin: null })
  })

  it('a market he does not name is the day’s, as a stand-in; with none, it is left open', async () => {
    await say('pass', 'Passing on the short, chop', '09:36')
    expect(setups()[0]).toMatchObject({ instrument: null, direction: 'short' })
    await say('pass', 'Passing on the MES long', '09:50')
    await say('pass', 'Passing on this one, chop', '10:10')
    expect(setups()[2]).toMatchObject({ instrument: 'MES', direction: null })
    expect(setups()[2]!.origins.instrument).toEqual({ from: 'default' })
  })

  it('told twice at once it is one; Undo takes the entry back, and the chat the moment with it', async () => {
    const first = await say('pass', 'I’m passing', '09:36')
    const again = await say('pass', 'I’m passing', '09:36')
    expect(again).toMatchObject({ entryId: first.entryId, decision: first.decision })
    expect([setups().length, told().length]).toEqual([1, 1])
    const next = await say('pass', 'I’m passing', '10:20')
    expect(setups()).toHaveLength(2)
    expect(canUndoCapture(next.entryId!)).toBe(true)
    expect(await undoCapture(next.entryId!)).toBe(true)
    await removeMoment(next.decision!)
    expect(setups()).toHaveLength(1)
    expect(told().map((moment) => moment.id)).toEqual([first.decision])
  })

  it('goes where Funded is showing, or where his words say', async () => {
    const { config } = getTrades()
    setTrades({ config: { ...config, ui: { ...config.ui, book: 'funded' } } })
    expect((await say('pass', 'Passing on the MES long', '09:36')).message).toContain('In your Funded calendar.')
    await say('pass', 'Passing on the MES short on my eval', '10:36')
    expect(setups().map((data) => data.book)).toEqual(['funded', undefined])
  })

  it('has the charts he had before him, when the recorder was on; one that cannot be kept costs him no words', async () => {
    world.frame = FRAME
    await say('idea', 'Looking at an MES long', '09:31')
    world.frame = LATER
    await say('pass', 'I’m passing', '09:36')
    expect(importImageFile).toHaveBeenCalledTimes(2)
    expect(setups()[0]!.shots.map((shot) => shot.role)).toEqual(['entry', 'entry'])
    expect(new Set(setups()[0]!.shots.map((shot) => shot.id)).size).toBe(2)
    // Not kept a second time beside it.
    expect(told()[1]!.image).toBeFalsy()
    vi.mocked(importImageFile).mockRejectedValueOnce(new Error('disk full'))
    world.frame = LATER.replace('KGgo', 'KGgs')
    await say('pass', 'Passing on the MNQ long', '10:36')
    expect(setups()[1]).toMatchObject({ direction: 'long', shots: [] })
  })

  it('when Trades cannot keep it, his words are kept with their time all the same', async () => {
    vi.mocked(api.createEntry).mockRejectedValueOnce(new Error('disk full'))
    const { entryId, decision, message } = await say('pass', 'I’m passing on the MES long', '09:36')
    expect(entryId).toBeUndefined()
    expect(message).toMatch(/^Pass · MES long · .*9:36 AM CT\nSaved with your notes\.$/)
    expect(setups()).toEqual([])
    expect(told()).toMatchObject([{ id: decision, kind: 'pass', text: 'I’m passing on the MES long' }])
  })

  it('in the Trash it is no entry, and what he told Q stands by itself again', async () => {
    const { entryId } = await say('pass', 'I’m passing', '09:36')
    const { entries } = getTrades()
    setTrades({ entries: { ...entries, [entryId!]: { ...entries[entryId!]!, deletedAt: at('16:00') } } })
    relinkMoments()
    expect(told().map((moment) => moment.entryId)).toEqual([undefined])
  })

  it('an idea, "I’m in", "I’m out" and a bookmark make no entry', async () => {
    const replies = [await say('idea', 'Looking at an MES long', '09:31'), await say('entry', 'I’m in', '09:33'), await say('exit', 'I’m out', '09:41'), await say('note', 'Bookmark this', '09:45')]
    expect(replies.map((reply) => reply.entryId)).toEqual([undefined, undefined, undefined, undefined])
    expect(replies.map((reply) => reply.message.split('\n')[0]!.replace(/ · [A-Z][a-z]{2} \d+, /, ' · '))).toEqual(['Idea · MES long · 9:31 AM CT', 'Entry · MES long · 9:33 AM CT', 'Exit · MES long · 9:41 AM CT', 'Note · 9:45 AM CT'])
    expect(setups()).toEqual([])
  })
})

describe('told to Q at the chart and again in the evening', () => {
  it('the day box finds the entry that is there: the same setup is one', async () => {
    for (const words of ['skipped the 9:36 MNQ short, no shift', 'sat out the short off the london high', 'passed on that MNQ short at 936, never got the shift I wanted']) {
      clearTrades()
      setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', world.now) })
      await say('idea', 'Looking at an MNQ short off the London high', '09:31')
      const { entryId } = await say('pass', 'I’m passing, no shift yet', '09:36')
      world.now = at('15:40')
      vi.setSystemTime(world.now)
      expect(await placeWriteUp(today(), words), words).toMatchObject({ kind: 'placed', counts: { passed: 1, made: 0 } })
      expect(setups(), words).toHaveLength(1)
      expect(getTrades().entries[entryId!]!.data.rawText, words).toBe(`Looking at an MNQ short off the London high\nI’m passing, no shift yet\n\n${words}`)
      week++
    }
  })

  it('another one is another', async () => {
    await say('pass', 'Passing on the MNQ short off the London high', '09:36')
    world.now = at('15:40')
    vi.setSystemTime(world.now)
    await placeWriteUp(today(), 'skipped the 1:20 MNQ long, scared')
    expect(setups().map(({ direction, entryMin }) => [direction, entryMin])).toEqual([['short', 9 * 60 + 36], ['long', 13 * 60 + 20]])
  })
})
