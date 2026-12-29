/**
 * A write that fails (a full disk, a backup program holding the file) and what he wrote
 * (trades/actions.ts, `hold`): his words stay in the window, are tried again by themselves, and go
 * out before anything ends. Only a step the app made of several changes goes back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { clearTrades, getTrades, setTrades } from '../../../src/renderer/src/trades/store'
import { MAX_PARAGRAPH } from '@shared/trades/sanitize'
import { entry, journal } from './fixtures'

const NOW = Date.UTC(2026, 10, 28, 1, 0)
const door = vi.hoisted(() => ({ fails: false, gone: false, slow: 0, file: new Map<string, unknown>(), left: null as unknown, config: null as unknown }))
const said = vi.hoisted(() => [] as string[])

vi.mock('../../../src/renderer/src/lib/api', () => {
  const wait = (): Promise<void> => (door.slow ? new Promise((resolve) => setTimeout(resolve, door.slow)) : Promise.resolve())
  return {
    api: {
      createEntry: vi.fn(async ({ id, data }: { id: string; data: EntryData }) => {
        await wait()
        if (door.fails) throw new Error('The disk is full.')
        door.file.set(id, data)
        return { entry: { id, data, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null } }
      }),
      saveEntry: vi.fn(async ({ id, data, expectedRevision }: { id: string; data: EntryData; expectedRevision: number }) => {
        await wait()
        if (door.fails) throw new Error('The disk is full.')
        if (door.gone) return { status: 'missing' }
        door.file.set(id, data)
        return { status: 'ok', entry: { id, data, revision: expectedRevision + 1, createdAt: NOW, updatedAt: NOW, deletedAt: null } }
      }),
      loadJournal: vi.fn(async () => {
        await wait()
        return { entries: door.left ? [door.left] : [], config: door.config }
      }),
      saveJournalConfig: vi.fn(async (config: JournalConfig) => ({ config, keptAccountIds: [] }))
    }
  }
})
vi.mock('../../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../../src/renderer/src/state/actions', () => ({
  announce: vi.fn(),
  registerFlusher: vi.fn(() => () => undefined),
  reportUnsavedFrom: vi.fn(),
  toast: (message: string) => said.push(message),
  switchTab: async () => true
}))
vi.mock('../../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

const { registerFlusher } = await import('../../../src/renderer/src/state/actions')
const { disposeJournal, draftText, ensureJournalLoaded, flushJournalNow: flushJournal, isHeld, resetJournal, setDraftText, submitDraft, trashEntry, updateEntry, whenSaved } = await import('../../../src/renderer/src/trades/actions')

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  Object.assign(door, { fails: false, gone: false, slow: 0, left: null, config: journal() })
  door.file.clear()
  said.length = 0
})
afterEach(async () => {
  clearTrades()
  await resetJournal()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

let count = 0
function holds(rawText: string): Entry {
  const held = entry(`held-${++count}`, { rawText })
  setTrades({ loaded: true, entries: { [held.id]: held }, config: journal() })
  return held
}
const words = (id: string): string => getTrades().entries[id]!.data.rawText
const inFile = (id: string): string | undefined => (door.file.get(id) as EntryData | undefined)?.rawText
const write = (id: string, rawText: string, hold = true): Promise<boolean> => updateEntry(id, (data) => ({ ...data, rawText }), { hold })

describe('what he wrote, when it cannot be stored', () => {
  it('stays in the window, is said once, and is stored by itself when the file can be written again', async () => {
    const { id } = holds('Long.')
    door.fails = true
    expect(await write(id, 'Long. Waited for the sweep.')).toBe(false)
    expect(words(id)).toBe('Long. Waited for the sweep.')
    expect(isHeld(id)).toBe(true)
    expect(getTrades().failed[id]).toBe(true)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(words(id)).toBe('Long. Waited for the sweep.')
    expect(said).toHaveLength(1)
    door.fails = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(inFile(id)).toBe('Long. Waited for the sweep.')
    expect(isHeld(id)).toBe(false)
    expect(getTrades().failed[id]).toBeUndefined()
  })

  it('is written before anything ends, without waiting for the next try', async () => {
    const { id } = holds('Long.')
    door.fails = true
    await write(id, 'Long. All of it.')
    expect(await flushJournal()).toBe(false)
    door.fails = false
    expect(await flushJournal()).toBe(true)
    expect(inFile(id)).toBe('Long. All of it.')
  })

  it('keeps the newest of what he typed on with', async () => {
    const { id } = holds('')
    door.fails = true
    door.slow = 300
    const first = write(id, 'one')
    void write(id, 'one two')
    await vi.advanceTimersByTimeAsync(350)
    expect(await first).toBe(false)
    void write(id, 'one two three')
    door.fails = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await whenSaved(id)).toBe(true)
    expect(inFile(id)).toBe('one two three')
    expect(words(id)).toBe('one two three')
  })

  it('does not come back changed: a step the app put on top goes back, his words stay', async () => {
    const { id } = holds('Long.')
    door.fails = true
    await write(id, 'Long. Mine.')
    expect(await write(id, 'the app put this', false)).toBe(false)
    expect(words(id)).toBe('Long. Mine.')
  })

  it('is written as new when the entry is gone from the file', async () => {
    const { id } = holds('Long.')
    door.gone = true
    await write(id, 'Long. Still mine.')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(inFile(id)).toBe('Long. Still mine.')
  })

  it('is not cut when it is longer than one entry can keep: it stays, and he is told', async () => {
    const { id } = holds('Long.')
    const whole = `${'word '.repeat(MAX_PARAGRAPH / 5)}THE LAST LINE`
    expect(await write(id, whole)).toBe(false)
    expect(words(id)).toBe(whole)
    expect(inFile(id)).toBeUndefined()
    expect(said[0]).toContain('longer than one entry can keep')
    // A little shorter, and it is stored whole.
    const fits = whole.slice(-MAX_PARAGRAPH)
    expect(await write(id, fits)).toBe(true)
    expect(inFile(id)).toBe(fits)
  })

  it('is not moved to Trash while the Trash would get older words', async () => {
    const { id } = holds('Long.')
    door.fails = true
    await write(id, 'Long. Not stored.')
    await trashEntry(id)
    expect(words(id)).toBe('Long. Not stored.')
  })
})

it('a step the app made goes back when it could not be stored', async () => {
  const { id } = holds('Long.')
  door.fails = true
  expect(await write(id, 'from a batch', false)).toBe(false)
  expect(words(id)).toBe('Long.')
  expect(isHeld(id)).toBe(false)
})

describe('the quick box opened before the journal is here', () => {
  it('has its words written at Quit from the first letter on, also when the journal was not asked for yet', async () => {
    vi.mocked(registerFlusher).mockClear()
    disposeJournal()
    setDraftText('apple')
    const flush = vi.mocked(registerFlusher).mock.calls[0]?.[0]
    expect(await flush?.()).toBe(true)
    expect([...door.file.values()].map((data) => (data as EntryData).rawText)).toEqual(['apple'])
  })

  const left = (): Entry => entry('left-1', { rawText: 'watching the low', draft: true })

  it('puts what he types after the words he left in it, and loses neither', async () => {
    Object.assign(door, { left: left(), slow: 200 })
    const arrived = ensureJournalLoaded()
    setDraftText('swept it')
    await vi.advanceTimersByTimeAsync(250)
    expect(await arrived).toBe(true)
    expect(draftText()).toBe('watching the low\nswept it')
    await vi.advanceTimersByTimeAsync(2000)
    expect(inFile('left-1')).toBe('watching the low\nswept it')
  })

  it('does the same for an Enter that comes first', async () => {
    Object.assign(door, { left: left(), slow: 200 })
    setDraftText('swept i')
    const sent = submitDraft({ text: 'swept it' })
    await vi.advanceTimersByTimeAsync(1000)
    expect((await sent)?.data).toMatchObject({ rawText: 'watching the low\nswept it', draft: false })
  })

  it('writes what he types with the rest when the app ends before the journal has arrived', async () => {
    const { registerFlusher } = await vi.importMock<{ registerFlusher: ReturnType<typeof vi.fn> }>('../../../src/renderer/src/state/actions')
    disposeJournal()
    registerFlusher.mockClear()
    door.slow = 200
    void ensureJournalLoaded()
    setDraftText('short, swept the high')
    // The end of the app asks for everything that is not written yet, once, and does not wait for any timer.
    const ended = Promise.all(registerFlusher.mock.calls.map(([flush]) => (flush as () => Promise<boolean>)())).then((written) => ({
      written,
      file: [...door.file.values()].map((data) => (data as EntryData).rawText)
    }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(await ended).toEqual({ written: [true], file: ['short, swept the high'] })
  })

  it('leaves them alone when he typed nothing', async () => {
    door.left = left()
    await ensureJournalLoaded()
    expect(draftText()).toBe('watching the low')
  })
})
