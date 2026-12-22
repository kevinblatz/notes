/** A box storing what he types while he types (lib/soon.ts), and the drafts that have no note or trade yet (state/drafts.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const said = vi.hoisted(() => ({ unsaved: new Map<string, boolean>(), flush: null as null | (() => Promise<boolean>) }))
const disk = vi.hoisted(() => ({ fails: false, slow: 0, rows: new Map<string, string>(), writes: 0 }))

vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    saveDraft: async (key: string, text: string | null) => {
      if (disk.slow) await new Promise((resolve) => setTimeout(resolve, disk.slow))
      disk.writes++
      if (disk.fails) throw new Error('The disk is full.')
      if (text === null) disk.rows.delete(key)
      else disk.rows.set(key, text)
    }
  }
}))
vi.mock('../../src/renderer/src/state/actions', () => ({
  registerFlusher: (flush: () => Promise<boolean>) => {
    said.flush = flush
    return () => undefined
  },
  reportUnsavedFrom: (source: string, unsaved: boolean) => void said.unsaved.set(source, unsaved)
}))

const { Soon } = await import('../../src/renderer/src/lib/soon')

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.resetModules()
  Object.assign(disk, { fails: false, slow: 0, writes: 0 })
  disk.rows.clear()
  said.unsaved.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const anythingUnsaved = (): boolean => [...said.unsaved.values()].includes(true)

describe('Soon', () => {
  it('stores after a pause, and about every second while he types on', async () => {
    const stored: number[] = []
    const soon = new Soon(async () => (stored.push(Date.now()), true))
    const started = Date.now()
    soon.touch()
    expect(anythingUnsaved()).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(stored).toHaveLength(1)
    expect(anythingUnsaved()).toBe(false)
    for (let i = 0; i < 50; i++) {
      soon.touch()
      await vi.advanceTimersByTimeAsync(100)
    }
    // Five seconds without a pause.
    expect(stored.length).toBeGreaterThanOrEqual(4)
    expect(Date.now() - started).toBe(6000)
  })

  it('stores at once when asked, and not twice', async () => {
    let times = 0
    const soon = new Soon(async () => (times++, true))
    soon.touch()
    expect(soon.waiting).toBe(true)
    expect(await soon.now()).toBe(true)
    expect(await soon.now()).toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(times).toBe(1)
  })

  it('says when it could not', async () => {
    const soon = new Soon(async () => false)
    soon.touch()
    expect(await soon.now()).toBe(false)
  })
})

describe('drafts', () => {
  const load = (): Promise<typeof import('../../src/renderer/src/state/drafts')> => import('../../src/renderer/src/state/drafts')

  it('are on the disk about a second after he typed, and forgotten when empty', async () => {
    const { draft, keepDraft, receiveDrafts } = await load()
    receiveDrafts({ 'day.eval.2026-12-10': 'from the last run' })
    expect(draft('day.eval.2026-12-10')).toBe('from the last run')
    keepDraft('quick-note', 'London high')
    expect(draft('quick-note')).toBe('London high')
    await vi.advanceTimersByTimeAsync(1500)
    expect(disk.rows.get('quick-note')).toBe('London high')
    expect(anythingUnsaved()).toBe(false)
    keepDraft('quick-note', '')
    await vi.advanceTimersByTimeAsync(1500)
    expect(disk.rows.has('quick-note')).toBe(false)
    expect(draft('quick-note')).toBeNull()
  })

  it('are not put back by a later snapshot', async () => {
    const { draft, keepDraft, receiveDrafts } = await load()
    receiveDrafts({ 'quick-note': 'old' })
    keepDraft('quick-note', 'newer')
    receiveDrafts({ 'quick-note': 'old' })
    expect(draft('quick-note')).toBe('newer')
  })

  it('are tried again after a write that failed, and a flush says so', async () => {
    const { keepDraft, receiveDrafts } = await load()
    receiveDrafts({})
    disk.fails = true
    keepDraft('quick-note', 'sweep')
    expect(await said.flush!()).toBe(false)
    expect(anythingUnsaved()).toBe(true)
    disk.fails = false
    await vi.advanceTimersByTimeAsync(60_000)
    expect(disk.rows.get('quick-note')).toBe('sweep')
    expect(anythingUnsaved()).toBe(false)
  })

  it('typed on while the write was out: the newest is stored', async () => {
    const { flushDrafts, keepDraft, receiveDrafts } = await load()
    receiveDrafts({})
    disk.slow = 200
    keepDraft('quick-note', 'a')
    const flushed = flushDrafts()
    await vi.advanceTimersByTimeAsync(100)
    keepDraft('quick-note', 'ab')
    await vi.advanceTimersByTimeAsync(2000)
    expect(await flushed).toBe(true)
    expect(disk.rows.get('quick-note')).toBe('ab')
  })
})
