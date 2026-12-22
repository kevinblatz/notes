/** Q's memory and the window's other small stores, kept in the notes file too (src/shared/pageStore.ts). Everything here is made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPageKey, PAGE_KEPT, putPageBack, readPageStore } from '@shared/pageStore'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir } from './helpers'

const file = vi.hoisted(() => ({ rows: {} as Record<string, string>, fails: false, writes: 0, flush: null as null | (() => Promise<boolean>) }))
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    pageStore: async () => ({ ...file.rows }),
    savePageStore: async (changes: Record<string, string | null>) => {
      if (file.fails) throw new Error('The disk is full.')
      file.writes++
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) delete file.rows[key]
        else file.rows[key] = value
      }
    }
  }
}))
vi.mock('../../src/renderer/src/state/actions', () => ({ registerFlusher: (flush: () => Promise<boolean>) => ((file.flush = flush), () => undefined) }))

/** The browser's storage: emptied, it is as after a crash that cost Chromium its folder. */
class Storage {
  private readonly held = new Map<string, string>()
  get length(): number {
    return this.held.size
  }
  key = (index: number): string | null => [...this.held.keys()][index] ?? null
  getItem = (key: string): string | null => this.held.get(key) ?? null
  setItem = (key: string, value: string): void => void this.held.set(key, value)
  removeItem = (key: string): void => void this.held.delete(key)
  clear = (): void => this.held.clear()
}
const storage = new Storage()
const MEMORY = (facts: string[], plan = '') =>
  JSON.stringify({
    version: 1,
    facts: facts.map((text, n) => ({ id: `fact-${text}`, text, at: 1000 + n, kind: 'Rule' })),
    lines: [],
    prefs: { active: true, events: true, coach: true, clock: '16:05', daily: true, limit: 0, streak: 2, spoken: false, cloudMemory: false, cloudStats: false, watchTime: false, plan, activatedAt: 1 },
    thread: 't',
    reminders: []
  })
const factsOf = (raw: string | null): string[] => (JSON.parse(raw ?? '{"facts":[]}') as { facts: Array<{ text: string }> }).facts.map((fact) => fact.text).sort()

beforeEach(() => {
  Object.assign(file, { rows: {}, fails: false, writes: 0, flush: null })
  storage.clear()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', { addEventListener: () => undefined })
  vi.stubGlobal('window', Object.assign(Object.create(globalThis) as object, { localStorage: storage, setInterval: () => 0, addEventListener: () => undefined }))
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllGlobals()
  cleanupTempDirs()
})

const started = async () => {
  const module = await import('../../src/renderer/src/state/pageStore')
  module.startPageStore()
  await vi.waitFor(() => expect(file.flush).not.toBeNull())
  await file.flush!()
  return module
}

describe('the mirror', () => {
  it('has what the window has: what is there at the first start, what changes, and what goes', async () => {
    const rules = MEMORY(['a rule'])
    storage.setItem('tn.q.coach.1', rules)
    storage.setItem('tn.q.replay.queue', '[1]')
    storage.setItem('someone.else', 'x')
    file.rows = { 'tn.news.section': 'left by an older run' }
    await started()
    expect(file.rows).toEqual({ 'tn.q.coach.1': rules })
    expect(storage.getItem(PAGE_KEPT)).toBe('1')
    const writes = file.writes
    await file.flush!()
    expect(file.writes).toBe(writes)
    storage.setItem('tn.q.study.v2', '{}')
    storage.removeItem('tn.q.coach.1')
    file.fails = true
    expect(await file.flush!()).toBe(true) // the window has it itself: a quit does not wait for the mirror
    file.fails = false
    await file.flush!()
    expect(file.rows).toEqual({ 'tn.q.study.v2': '{}' })
  })

  it('goes back into a storage that came up empty, and only then', () => {
    const kept = { 'tn.q.coach.1': 'rules', 'tn.day.draft.2026-12-14': 'words', 'not a key': 'x' }
    storage.setItem('tn.q.coach.1', 'newer')
    putPageBack(storage, () => kept)
    expect(readPageStore(storage)).toEqual({ 'tn.q.coach.1': 'newer', 'tn.day.draft.2026-12-14': 'words' })
    // With its mark there, a key that is gone was taken away by him.
    storage.setItem(PAGE_KEPT, '1')
    storage.removeItem('tn.day.draft.2026-12-14')
    putPageBack(storage, () => {
      throw new Error('never asked')
    })
    expect(storage.getItem('tn.day.draft.2026-12-14')).toBeNull()
  })

  it('lives in the notes file, in rows an older version leaves alone', () => {
    const dir = tempDir()
    const lib = new Library(dir)
    lib.savePageStore({ 'tn.q.coach.1': 'rules', 'q.speech.v1': '{"voice":"a"}' })
    lib.savePageStore({ 'q.speech.v1': null })
    lib.close()
    const again = new Library(dir)
    expect(again.getPageStore()).toEqual({ 'tn.q.coach.1': 'rules' })
    expect(again.getDrafts()).toEqual({})
    again.close()
    expect(isPageKey('tn.day.draft.funded.2026-12-14') && isPageKey('q.speech.v1')).toBe(true)
    expect(isPageKey(PAGE_KEPT) || isPageKey('tn.q.replay.queue') || isPageKey('constructor')).toBe(false)
  })
})

describe('what a backup brings of it', () => {
  it('on a new PC: all of it', async () => {
    const module = await started()
    const page = { 'tn.q.coach.1': MEMORY(['wait for the retest'], 'made-up plan'), 'tn.q.study.v2': '{"done":["a"],"notes":{"a":"note"}}', 'tn.bias.symbol': 'MNQ', 'tn.day.draft.2026-12-14': 'words' }
    expect(await module.takePageStore('replace', page)).toBe(true)
    expect(factsOf(storage.getItem('tn.q.coach.1'))).toEqual(['wait for the retest'])
    expect((JSON.parse(storage.getItem('tn.q.coach.1')!) as { prefs: { plan: string } }).prefs.plan).toBe('made-up plan')
    expect(storage.getItem('tn.q.study.v2')).toBe(page['tn.q.study.v2'])
    expect(storage.getItem('tn.bias.symbol')).toBe('MNQ')
    expect(file.rows['tn.day.draft.2026-12-14']).toBe('words')
  })

  it.each(['merge', 'replace'] as const)('%s: nothing Q knows here is lost, nothing comes twice, and his unplaced words stay', async (mode) => {
    storage.setItem('tn.q.coach.1', MEMORY(['here', 'both'], 'mine'))
    storage.setItem('tn.q.study.v2', '{"done":["a"],"notes":{"a":"mine","b":""}}')
    storage.setItem('tn.bias.symbol', 'MES')
    storage.setItem('tn.day.draft.2026-12-14', 'typed here')
    const module = await started()
    const page = { 'tn.q.coach.1': MEMORY(['backup', 'both'], 'theirs'), 'tn.q.study.v2': '{"done":["b"],"notes":{"a":"theirs","b":"theirs"}}', 'tn.bias.symbol': 'MNQ', 'tn.day.draft.2026-12-14': 'from the backup' }
    for (let twice = 0; twice < 2; twice++) expect(await module.takePageStore(mode, page)).toBe(true)
    expect(factsOf(storage.getItem('tn.q.coach.1'))).toEqual(['backup', 'both', 'here'])
    const theirs = mode === 'replace'
    expect((JSON.parse(storage.getItem('tn.q.coach.1')!) as { prefs: { plan: string } }).prefs.plan).toBe(theirs ? 'theirs' : 'mine')
    expect(JSON.parse(storage.getItem('tn.q.study.v2')!)).toEqual({ done: expect.arrayContaining(['a', 'b']) as unknown, notes: { a: theirs ? 'theirs' : 'mine', b: 'theirs' } })
    expect(storage.getItem('tn.bias.symbol')).toBe(theirs ? 'MNQ' : 'MES')
    expect(storage.getItem('tn.day.draft.2026-12-14')).toBe('typed here')
  })

  it('one piece that cannot be read is said, and the rest still comes', async () => {
    const module = await started()
    expect(await module.takePageStore('merge', { 'tn.q.coach.1': 'not memory', 'tn.bias.symbol': 'MNQ' })).toBe(false)
    expect(storage.getItem('tn.bias.symbol')).toBe('MNQ')
  })
})
