/**
 * What he told Q, his rules and his chat live through one bad value, a restart, a crash, a restore
 * and going back a version, and are in every copy (src/renderer/src/q/saved.ts, q/memory.ts,
 * q/notesFile.ts, state/pageStore.ts, src/shared/qDays.ts). Everything here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { PAGE_KEPT, putPageBack } from '@shared/pageStore'
import { dayRows, type DayChanges, type DayKind } from '@shared/qDays'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir } from './helpers'

const world = vi.hoisted(() => ({ library: null as unknown as Library, flush: null as null | (() => Promise<boolean>), fails: false }))
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    pageStore: async () => world.library.getPageStore(false),
    loadDays: async (kind: DayKind) => structuredClone(world.library.getDays(kind)),
    savePageStore: async (changes: Record<string, string | null>, more?: { at: number; days: DayChanges }) => {
      if (world.fails) throw new Error('The notes file is held.')
      world.library.savePageStore(structuredClone(changes), structuredClone(more))
    }
  }
}))
// What he told Q he did has its own test (q-decisions-kept.test.ts).
vi.mock('../../src/renderer/src/q/research/notesFile', () => ({}))
vi.mock('../../src/renderer/src/state/actions', () => ({ registerFlusher: (flush: () => Promise<boolean>) => ((world.flush = flush), () => undefined) }))

/** The browser's storage, with room for `room` characters. */
class Storage {
  held = new Map<string, string>()
  room = Infinity
  get length(): number {
    return this.held.size
  }
  key = (index: number): string | null => [...this.held.keys()][index] ?? null
  getItem = (key: string): string | null => this.held.get(key) ?? null
  setItem = (key: string, value: string): void => {
    const others = [...this.held].reduce((sum, [name, text]) => sum + (name === key ? 0 : text.length), 0)
    if (others + value.length > this.room) throw new DOMException('full', 'QuotaExceededError')
    this.held.set(key, value)
  }
  removeItem = (key: string): void => void this.held.delete(key)
}
let storage: Storage
let dir: string

/** The memory of 0.9.0 and before, as it read it: whole, or not at all. */
const optional = z.string().optional()
const OLD = z.object({
  version: z.literal(1),
  facts: z.array(z.object({ id: z.string(), text: z.string().min(1).max(20000), at: z.number(), kind: z.enum(['Rule', 'Reference', 'Preference']) })).max(1500),
  lines: z
    .array(
      z.object({
        id: z.string(),
        thread: z.string(),
        who: z.enum(['Q', 'You']),
        text: z.string().max(24000),
        at: z.number(),
        topic: optional,
        evidence: optional,
        source: optional,
        decision: optional,
        research: z.enum(['replay', 'machine', 'matches', 'scenarios', 'behavior', 'prices', 'moments', 'home']).optional(),
        researchQuery: optional,
        entry: optional,
        chartCount: z.number().optional(),
        engine: optional,
        engineModel: optional,
        heard: z.string().max(12000).optional()
      })
    )
    .max(400),
  prefs: z.object({
    active: z.boolean(),
    events: z.boolean(),
    coach: z.boolean(),
    clock: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    daily: z.boolean(),
    limit: z.number().int().min(0).max(1000),
    streak: z.number().int().min(0).max(50),
    spoken: z.boolean(),
    cloudMemory: z.boolean(),
    cloudStats: z.boolean(),
    plan: z.string().max(260),
    watchTime: z.boolean(),
    activatedAt: z.number()
  }),
  thread: z.string(),
  reminders: z.array(z.string()).max(80)
})
type Old = z.infer<typeof OLD>

const KEY = 'tn.q.coach.1'
const DAY = 86_400_000
const MONDAY = Date.UTC(2026, 11, 7, 16) // 10:00 AM in Chicago
const PREFS: Old['prefs'] = { active: true, events: true, coach: true, clock: '16:05', daily: true, limit: 0, streak: 2, spoken: false, cloudMemory: false, cloudStats: false, watchTime: false, plan: 'made-up plan', activatedAt: 5 }
const line = (n: number, more: object = {}): Old['lines'][number] => ({ id: `line-${n}`, thread: 't', who: n % 2 ? 'You' : 'Q', text: `made-up line ${n}`, at: MONDAY + n * 60_000, ...more })
const MEMORY: Old = {
  version: 1,
  facts: [
    { id: 'a', text: 'wait for the retest', at: 1000, kind: 'Rule' },
    { id: 'b', text: 'a made-up reference', at: 1001, kind: 'Reference' }
  ],
  lines: [line(1), line(2)],
  prefs: PREFS,
  thread: 't',
  reminders: ['event-1|made up']
}
const kept = (): Old & { told?: string } => JSON.parse(storage.getItem(KEY)!) as Old
const unread = (): string[] => [...storage.held.keys()].filter((name) => name.startsWith('tn.q.coach.unread.'))

/** Which start of the app this is: what an ended one still had to do is not done. */
let run = 0
beforeEach(() => {
  dir = tempDir()
  world.library = new Library(dir)
  Object.assign(world, { flush: null, fails: false })
  storage = new Storage()
  storage.setItem(PAGE_KEPT, '1')
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', { addEventListener: () => undefined })
})
afterEach(() => {
  run++
  world.library.close()
  vi.unstubAllGlobals()
  cleanupTempDirs()
})

/** The app starts: the notes file and the browser's storage are as the last run left them. */
async function start() {
  // As src/preload/index.ts does it before the page.
  putPageBack(storage, () => world.library.getPageStore(false), world.library.getSession().pageAt)
  const mine = ++run
  world.flush = null
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', Object.assign(Object.create(globalThis) as object, { localStorage: storage, setInterval: () => 0, setTimeout: (then: () => void, ms: number) => setTimeout(() => mine === run && then(), ms) }))
  vi.resetModules()
  const mirror = await import('../../src/renderer/src/state/pageStore')
  const [memory, notesFile] = await Promise.all([import('../../src/renderer/src/q/memory'), import('../../src/renderer/src/q/notesFile')])
  mirror.startPageStore()
  await vi.waitFor(() => expect(world.flush).not.toBeNull())
  await mirror.mirrorPage()
  return { ...memory, ...mirror, ...notesFile }
}
type App = Awaited<ReturnType<typeof start>>
const facts = (app: App): string[] => app.q().facts.map((fact) => fact.text)
const inFile = (): string[] => world.library.getDays('chat').map((row) => (row as unknown as { text: string }).text)
/** 0.9.0 opens his files, does something and closes. */
function older(change: (memory: Old) => void): void {
  const memory = OLD.parse(kept())
  change(memory)
  storage.setItem(KEY, JSON.stringify({ ...memory, lines: memory.lines.slice(-400) }))
  // Its start writes the session row anew, with the fields it knows (src/main/index.ts).
  const { openNoteId } = world.library.getSession()
  world.library.db.setSetting('session', { openNoteId, cleanExit: true, writer: '0.9.0' })
}

describe('one value that cannot be read', () => {
  const prefs = (change: object): object => ({ ...MEMORY, prefs: { ...PREFS, ...change } })
  it.each<[string, object, string]>([
    ['a number too high', prefs({ streak: 51 }), 'One setting could not be read. Your rules are all here.'],
    ['a review time that is none', prefs({ clock: '9:5' }), 'One setting could not be read. Your rules are all here.'],
    ['two settings', prefs({ limit: -1, plan: 7 }), '2 settings could not be read. Your rules are all here.'],
    ['a time of first use that is none', prefs({ activatedAt: 'x' }), ''],
    ['no settings at all', { ...MEMORY, prefs: undefined }, ''],
    ['settings that are none', { ...MEMORY, prefs: [] }, 'One setting could not be read. Your rules are all here.'],
    ['a reminder', { ...MEMORY, reminders: [7, ...MEMORY.reminders] }, ''],
    ['the version', { ...MEMORY, version: 2 }, ''],
    ['the chat he was in', { ...MEMORY, thread: 5 }, ''],
    ['a chat line without words', { ...MEMORY, lines: [...MEMORY.lines, { id: 'x', who: 'Q' }] }, 'One chat line could not be read. Your rules are all here.'],
    ['what hangs on a chat line', { ...MEMORY, lines: [line(1, { research: 'a later page', chartCount: 'two', heard: 'x'.repeat(12001), timeline: 5 }), line(2)] }, ''],
    ['the kind and the time of a rule', { ...MEMORY, facts: [{ id: 'a', text: 'wait for the retest', kind: 'Law' }, MEMORY.facts[1]] }, ''],
    ['a rule without words', { ...MEMORY, facts: [...MEMORY.facts, { id: 'c', at: 1 }] }, 'One of your rules could not be read. A copy is kept.'],
    ['more chat than 0.9.0 takes', { ...MEMORY, lines: [...Array.from({ length: 450 }, (_, n) => line(n - 450, { text: 'earlier' })), ...MEMORY.lines] }, '']
  ])('%s: the rest is all there, and what he tells Q from then on is kept', async (_what, stored, told) => {
    const raw = JSON.stringify(stored)
    storage.setItem(KEY, raw)
    const app = await start()
    expect(facts(app)).toEqual(['wait for the retest', 'a made-up reference'])
    expect(app.q().lines.slice(-2).map((l) => l.text)).toEqual(['made-up line 1', 'made-up line 2'])
    expect(app.q().prefs.clock).toBe('16:05')
    expect(app.q().prefs.activatedAt).toBeGreaterThan(0)
    expect([app.q().told, app.q().error]).toEqual([told, ''])
    // As it was, under a second key, before anything is written over it.
    expect(unread().map((name) => storage.getItem(name))).toEqual(told ? [raw] : [])

    app.remember('one more rule')
    expect(OLD.safeParse(kept()).error).toBeUndefined()
    const again = await start()
    expect(facts(again)).toEqual(['one more rule', 'wait for the retest', 'a made-up reference'])
    expect(again.q().told).toBe(told) // until he has seen it
    expect(unread()).toHaveLength(told ? 1 : 0)
    expect(world.library.getPageStore()[KEY]).toBe(storage.getItem(KEY))
  })

  it('a backup goes in over it', async () => {
    storage.setItem(KEY, JSON.stringify(prefs({ streak: 51 })))
    const app = await start()
    const backup = { [KEY]: JSON.stringify({ ...MEMORY, facts: [{ id: 'z', text: 'from the backup', at: 1, kind: 'Rule' }] }) }
    expect(await app.takePageStore('replace', backup)).toBe(true)
    expect(facts(app)).toEqual(['from the backup', 'wait for the retest', 'a made-up reference'])
    expect(app.q().prefs.streak).toBe(2)
  })

  it('all of it: what the notes file has comes back, with a copy of what was there', async () => {
    storage.setItem(KEY, JSON.stringify(MEMORY))
    const before = await start()
    before.remember('told a minute ago')
    await before.mirrorPage()
    storage.setItem(KEY, '{"version":1,"facts":[{"id"')
    const app = await start()
    expect(facts(app)).toEqual(['told a minute ago', 'wait for the retest', 'a made-up reference'])
    expect(app.q().told).toBe('What Q remembered could not be read. A copy is kept.')
    expect(unread().map((name) => storage.getItem(name))).toEqual(['{"version":1,"facts":[{"id"'])
    expect(facts(await start())).toEqual(['told a minute ago', 'wait for the retest', 'a made-up reference'])
  })

  it('no room for the copy: nothing is written over it, here or in the notes file', async () => {
    storage.setItem(KEY, JSON.stringify(MEMORY))
    await start()
    const good = world.library.getPageStore()[KEY]
    const bad = JSON.stringify(prefs({ streak: 51 }))
    storage.setItem(KEY, bad)
    storage.room = bad.length + 200
    const app = await start()
    expect(facts(app)).toEqual(['wait for the retest', 'a made-up reference'])
    expect(app.q().error).toContain('Storage is paused')
    app.remember('one more')
    await app.mirrorPage()
    expect(storage.getItem(KEY)).toBe(bad)
    expect(world.library.getPageStore()[KEY]).toBe(good)
  })
})

describe('the chat', () => {
  it('is all in the notes file, a row for each trading day, and all there in History', async () => {
    let app = await start()
    for (let day = 0; day < 5; day++) for (let n = 0; n < 150; n++) app.addLine(n % 2 ? 'Q' : 'You', `day ${day} line ${n}`, { at: MONDAY + day * DAY + n * 1000, thread: `chat ${day}` })
    // 5:30 PM in Chicago is the next trading day's.
    app.addLine('You', 'after the close', { at: MONDAY + 4 * DAY + 7.5 * 3_600_000, thread: 'chat 5' })
    await app.mirrorPage()
    expect(kept().lines).toHaveLength(400)
    expect(OLD.safeParse(kept()).error).toBeUndefined()
    const days = Object.keys(world.library.getPageStore()).filter((key) => key.startsWith('tn.q.days.chat.'))
    expect(days.sort()).toEqual(['07', '08', '09', '10', '11', '12'].map((day) => `tn.q.days.chat.2026-12-${day}`))
    expect(inFile()).toHaveLength(751)

    app = await start()
    expect(app.q().lines).toHaveLength(400)
    app.addLine('You', 'today', { at: MONDAY + 7 * DAY })
    await app.wholeChat()
    expect(app.q().lines).toHaveLength(752)
    expect(app.q().lines[0]!.text).toBe('day 0 line 0')
    expect(app.q().lines.at(-1)!.text).toBe('today')
    await app.mirrorPage()
    expect(inFile()).toHaveLength(752)
    expect(kept().lines).toHaveLength(400)
  })

  it('a chat he deletes is gone everywhere, and Undo brings all of it back', async () => {
    let app = await start()
    for (let n = 0; n < 420; n++) app.addLine('You', `old ${n}`, { at: MONDAY + n * 1000, thread: 'old' })
    for (let n = 0; n < 30; n++) app.addLine('You', `new ${n}`, { at: MONDAY + DAY + n * 1000, thread: 'new' })
    await app.mirrorPage()
    app = await start()
    // Only 370 of its lines are here until History is opened.
    const back = await app.takeLines((l) => l.thread === 'old')
    await app.mirrorPage()
    expect(inFile()).toHaveLength(30)
    expect(kept().lines).toHaveLength(30)
    back()
    await app.mirrorPage()
    expect(app.q().lines).toHaveLength(450)
    expect(inFile().slice(0, 2)).toEqual(['old 0', 'old 1'])
    expect(inFile()).toHaveLength(450)
  })

  it('a rule he forgets comes back to its place with Undo', async () => {
    storage.setItem(KEY, JSON.stringify(MEMORY))
    const app = await start()
    const back = app.forget('a')
    expect(facts(app)).toEqual(['a made-up reference'])
    expect(kept().facts).toHaveLength(1)
    back()
    back()
    expect(facts(app)).toEqual(['wait for the retest', 'a made-up reference'])
    expect(kept().facts).toHaveLength(2)
  })

  it('goes there with the memory of an earlier version at the first start', async () => {
    storage.setItem(KEY, JSON.stringify(MEMORY))
    world.library.savePageStore({ [KEY]: JSON.stringify(MEMORY) }) // a build that had the mirror and not the chat
    await start()
    expect(inFile()).toEqual(['made-up line 1', 'made-up line 2'])
  })

  it('a line changed in the window is changed there, and what it lost is gone', async () => {
    const app = await start()
    app.addLine('Q', 'Logged.', { entry: 'trade-1', at: MONDAY })
    await app.mirrorPage()
    app.patch({ lines: app.q().lines.map((l) => ({ ...l, entry: undefined, source: 'Undone' })) })
    app.save()
    await app.mirrorPage()
    expect(world.library.getDays('chat')).toEqual([expect.objectContaining({ source: 'Undone' })])
    expect(world.library.getDays('chat')[0]).not.toHaveProperty('entry')
  })

  it('is written a second after he says something, and tried again when the file is held', async () => {
    vi.useFakeTimers()
    try {
      const starting = start()
      await vi.advanceTimersByTimeAsync(100)
      const app = await starting
      app.addLine('You', 'one', { at: MONDAY })
      expect(inFile()).toEqual([])
      await vi.advanceTimersByTimeAsync(1000)
      expect(inFile()).toEqual(['one'])
      world.fails = true
      app.addLine('You', 'two', { at: MONDAY + 1 })
      await vi.advanceTimersByTimeAsync(1000)
      world.fails = false
      await app.mirrorPage()
      expect(inFile()).toEqual(['one', 'two'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('with the browser’s storage nearly full, a shorter chat stays there and the notes file has it all', async () => {
    const app = await start()
    for (let n = 0; n < 300; n++) app.addLine('You', 'x'.repeat(500), { at: MONDAY + n, thread: 'long' })
    storage.room = 60_000
    app.remember('still kept')
    expect(app.q().error).toBe('')
    expect([kept().facts.length, kept().lines.length]).toEqual([1, 60])
    await app.mirrorPage()
    expect(inFile()).toHaveLength(300)
    const again = await start()
    expect(facts(again)).toEqual(['still kept'])
    await again.wholeChat()
    expect(again.q().lines).toHaveLength(300)
  })
})

describe('after a crash', () => {
  it('what the browser’s storage lost of the last minute is back, and what he took away stays away', async () => {
    storage.setItem(KEY, JSON.stringify(MEMORY))
    const app = await start()
    const onDisk = new Map(storage.held)
    app.forget('b')
    app.remember('told right before the power cut')
    app.addLine('You', 'and said', { at: MONDAY + DAY })
    storage.setItem('tn.q.study.v2', '{"done":["a"]}')
    storage.setItem('tn.day.draft.2026-12-07', 'words')
    await app.mirrorPage()
    storage.removeItem('tn.day.draft.2026-12-07')
    await app.mirrorPage()

    storage.held = onDisk
    storage.held.set('tn.day.draft.2026-12-07', 'words')
    const again = await start()
    expect(facts(again)).toEqual(['told right before the power cut', 'wait for the retest'])
    expect(again.q().lines.map((l) => l.text)).toEqual(['made-up line 1', 'made-up line 2', 'and said'])
    expect(storage.getItem('tn.q.study.v2')).toBe('{"done":["a"]}')
    expect(storage.getItem('tn.day.draft.2026-12-07')).toBeNull()
    expect(inFile()).toHaveLength(3)
  })

  it('what the notes file had no time to take is kept too', async () => {
    const app = await start()
    app.remember('first')
    await app.mirrorPage()
    app.remember('second')
    app.addLine('You', 'said', { at: MONDAY })
    // The app is killed here; the browser's storage had its write.
    const again = await start()
    expect(facts(again)).toEqual(['second', 'first'])
    expect(inFile()).toEqual(['said'])
  })
})

describe('going back to 0.9.0 and forward again', () => {
  it('it reads everything, and what he told, changed and deleted there is so here', async () => {
    let app = await start()
    for (const thread of ['one', 'two', 'three']) for (let n = 0; n < 10; n++) app.addLine('You', `${thread} ${n}`, { at: MONDAY + ['one', 'two', 'three'].indexOf(thread) * DAY + n, thread })
    app.remember('rule one')
    app.remember('rule two')
    await app.mirrorPage()
    older((memory) => {
      expect(memory.lines).toHaveLength(30)
      memory.facts = [{ id: 'old', text: 'told there', at: 1, kind: 'Rule' }, ...memory.facts.filter((fact) => fact.text !== 'rule one')]
      memory.lines = [...memory.lines.filter((l) => l.thread !== 'one'), line(1, { at: MONDAY + 9 * DAY, thread: 'there' })]
      memory.prefs.streak = 5
    })
    app = await start()
    expect(facts(app)).toEqual(['told there', 'rule two'])
    expect(app.q().prefs.streak).toBe(5)
    await app.wholeChat()
    expect(new Set(app.q().lines.map((l) => l.thread))).toEqual(new Set(['two', 'three', 'there']))
    expect(inFile()).toHaveLength(21)
  })

  it('the oldest lines it cut from a full list were not deleted', async () => {
    let app = await start()
    for (let n = 0; n < 500; n++) app.addLine('You', `line ${n}`, { at: MONDAY + n * 1000, thread: `chat ${Math.floor(n / 50)}` })
    await app.mirrorPage()
    older((memory) => {
      expect(memory.lines).toHaveLength(400)
      memory.lines.push(...Array.from({ length: 30 }, (_, n) => line(n, { at: MONDAY + DAY + n, thread: 'there' })))
      memory.lines = memory.lines.slice(-400).filter((l) => l.thread !== 'chat 5')
    })
    app = await start()
    await app.wholeChat()
    expect(app.q().lines.filter((l) => l.thread === 'chat 5')).toEqual([])
    expect(app.q().lines).toHaveLength(500 + 30 - 50)
    await app.mirrorPage()
    expect(inFile()).toHaveLength(480)
  })
})

describe('in every copy', () => {
  it('a backup has the whole chat, on a new PC and beside what is there, never twice', async () => {
    const app = await start()
    app.remember('from the backup')
    for (let n = 0; n < 450; n++) app.addLine('You', `line ${n}`, { at: MONDAY + n * 60_000 })
    await app.mirrorPage()
    const page = world.library.getPageStore()

    world.library.close()
    dir = tempDir()
    world.library = new Library(dir)
    storage = new Storage()
    let other = await start()
    other.remember('told here')
    other.addLine('You', 'said here', { at: MONDAY + 9 * DAY })
    for (let twice = 0; twice < 2; twice++) expect(await other.takePageStore('merge', page)).toBe(true)
    expect(facts(other)).toEqual(['from the backup', 'told here'])
    expect(inFile()).toHaveLength(451)
    other = await start()
    expect(facts(other)).toEqual(['from the backup', 'told here'])
    await other.wholeChat()
    expect(other.q().lines).toHaveLength(451)
  })

  it('a damaged day of it is said, and the rest comes', async () => {
    const app = await start()
    expect(await app.takePageStore('merge', { [KEY]: JSON.stringify(MEMORY), 'tn.q.days.chat.2026-12-01': '[{"id":"x","at":1}', 'tn.q.days.chat.2026-12-02': JSON.stringify([line(-5000)]) })).toBe(false)
    expect(app.q().lines).toHaveLength(3)
    expect(dayRows('nothing')).toEqual([])
  })

  it('Export has all of it, in a file 0.9.0 opens too', async () => {
    const app = await start()
    app.remember('exported')
    for (let n = 0; n < 450; n++) app.addLine('You', `line ${n}`, { at: MONDAY + n * 60_000 })
    const text = await app.exportMemory()
    expect(OLD.parse(JSON.parse(text)).lines).toHaveLength(400)
    storage = new Storage()
    world.library.close()
    dir = tempDir()
    world.library = new Library(dir)
    const other = await start()
    expect(await other.restore(text)).toBe('')
    expect(facts(other)).toEqual(['exported'])
    expect(other.q().lines).toHaveLength(450)
    await expect(other.restore('{"facts":"no"}')).rejects.toThrow()
    await expect(other.restore('[]')).rejects.toThrow()
  })

  it('Export takes the patterns Q found along, and Restore puts them with the ones here: what he was told once is not told again', async () => {
    const FOUND = 'tn.q.found.1'
    const pattern = (id: string, firstSeen: string, level: string, lastTold: object = {}) => ({ id, version: 1, firstSeen, level, lastTold })
    const app = await start()
    expect(JSON.parse(await app.exportMemory())).not.toHaveProperty('found')
    storage.setItem(FOUND, JSON.stringify({ version: 1, ran: '2026-11-20', rows: [pattern('after:600', '2026-11-06', 'holds', { early: '2026-11-06', holds: '2026-11-20' }), pattern('tag:sweep', '2026-11-13', 'early')] }))
    const text = await app.exportMemory()
    expect(OLD.safeParse(JSON.parse(text)).error).toBeUndefined()

    // Here Q met one of them later and has not told him.
    storage.setItem(FOUND, JSON.stringify({ version: 1, ran: '2026-11-27', rows: [pattern('side:long', '2026-11-27', 'early'), pattern('after:600', '2026-11-27', 'early')] }))
    expect(await app.restore(text)).toBe('')
    const { ran, rows } = JSON.parse(storage.getItem(FOUND)!)
    expect(ran).toBe('2026-11-27')
    expect(rows).toHaveLength(3)
    expect(rows).toEqual(expect.arrayContaining([pattern('side:long', '2026-11-27', 'early'), pattern('after:600', '2026-11-06', 'early', { early: '2026-11-06', holds: '2026-11-20' }), pattern('tag:sweep', '2026-11-13', 'early')]))
    // A file without them, or with something else there, takes nothing away.
    for (const found of [undefined, 7, { version: 2, rows: [] }]) await app.restore(JSON.stringify({ ...MEMORY, found }))
    expect(JSON.parse(storage.getItem(FOUND)!).rows).toHaveLength(3)
  })
})
