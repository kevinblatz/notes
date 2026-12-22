/**
 * Q's box is never locked and never loses his words (src/renderer/src/q/coach.ts `send`, q/memory.ts,
 * q/box.ts): what he sends is out of the box at once and he types on; a trade is saved whatever a
 * local model is doing; what could not be sent stands in the box again; the built-in answer stands in
 * for a model that fails; and what stands in the box is there after a restart, pictures too. And each
 * trading day has a chat of its own. Everything here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir } from './helpers'

const world = vi.hoisted(() => ({
  library: null as unknown as Library,
  now: 0,
  provider: 'off',
  /** What the local model does with a question. */
  model: async (_question: string): Promise<{ text: string; annotations: [] }> => ({ text: '', annotations: [] }),
  /** What saving a trade does. */
  capture: async (_body: string, _images: string[]): Promise<{ entryId?: string; message: string }> => ({ message: '' }),
  captured: [] as Array<[string, string[]]>,
  decisions: [] as Array<[string, string, number]>,
  flushers: [] as Array<() => Promise<boolean>>
}))
vi.mock('../../src/renderer/src/state/store', () => ({ appNow: () => world.now, getState: () => ({ notes: {} }), useStore: () => undefined }))
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: { saveDraft: async (key: string, text: string | null) => world.library.saveDraft(key, text) }
}))
vi.mock('../../src/renderer/src/state/actions', () => ({ registerFlusher: (flush: () => Promise<boolean>) => (world.flushers.push(flush), () => undefined), reportUnsavedFrom: () => undefined }))
vi.mock('../../src/renderer/src/news/useBias', () => ({ storedSymbol: () => 'MES' }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => true }))
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => false, speak: async () => {} }))
vi.mock('../../src/renderer/src/q/capture/log', () => ({
  captureTrade: async (body: string, images: string[]) => {
    world.captured.push([body, images])
    return world.capture(body, images)
  },
  followupTrade: async (link: string, body: string, images: string[]) => {
    world.captured.push([body, images])
    return world.capture(body, images)
  }
}))
vi.mock('../../src/renderer/src/q/research/moments', () => ({
  logDecision: async (kind: string, text: string, at: number) => {
    world.decisions.push([kind, text, at])
    return { id: 'moment-' + world.decisions.length, kind, text, at }
  }
}))
vi.mock('../../src/renderer/src/q/QProvider', () => ({
  getStatus: async () => ({ provider: world.provider, model: world.provider === 'off' ? '' : 'gemma3:4b' }),
  ask: (question: string) => world.model(question)
}))
vi.mock('../../src/renderer/src/q/insights/evidence', () => ({
  getEvidence: () => ({ loaded: false, timedStats: false, matches: [], answer: '', context: '', journal: null })
}))

type Memory = typeof import('../../src/renderer/src/q/memory')
let memory: Memory
let send: () => Promise<void>
let disk: Map<string, string>

/** The app starts: Q's memory in the browser's storage and the boxes in the notes file are as the last run left them. */
async function start(): Promise<void> {
  vi.resetModules()
  world.flushers = []
  const drafts = await import('../../src/renderer/src/state/drafts')
  drafts.receiveDrafts(world.library.getDrafts())
  memory = await import('../../src/renderer/src/q/memory')
  await import('../../src/renderer/src/q/box')
  ;({ send } = await vi.importActual<{ send: () => Promise<void> }>('../../src/renderer/src/q/coach'))
}
/** What is typed is stored about a second later; quitting stores it at once. */
const stored = async (): Promise<void> => void (await Promise.all(world.flushers.map((flush) => flush())))
const said = () => memory.q().lines.map((line) => [line.who, line.text, line.source])
/** Something that is not there yet, and the way to bring it. */
function later<T>() {
  let bring!: (value: T) => void
  let fail!: (error: Error) => void
  const value = new Promise<T>((ok, no) => {
    bring = ok
    fail = no
  })
  return { value, bring, fail }
}

const MONDAY = Date.parse('2026-12-14T10:00:00-06:00')
beforeEach(async () => {
  world.library = new Library(tempDir())
  Object.assign(world, { now: MONDAY, provider: 'off', captured: [], decisions: [] })
  world.capture = async () => ({ entryId: 'trade-1', message: 'Saved in Trades as said only.' })
  disk = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => void disk.set(key, value),
    removeItem: (key: string) => void disk.delete(key)
  })
  // What is typed is stored when a test says so (`stored`), and by no timer.
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => undefined })
  await start()
})
afterEach(() => {
  world.library.close()
  vi.unstubAllGlobals()
  cleanupTempDirs()
})

describe('Q’s box while Q works', () => {
  it('is his again at once, with a local model that never answers: he types on, and a trade he tells it is saved', async () => {
    world.provider = 'ollama'
    const answer = later<{ text: string; annotations: [] }>()
    world.model = () => answer.value
    memory.patch({ draft: 'Talk me through patience' })
    void send()
    expect(memory.q()).toMatchObject({ draft: '', images: [], working: 'Checking' })
    // The question stands in the chat, and he goes on.
    await vi.waitFor(() => expect(said()).toEqual([['You', 'Talk me through patience', undefined]]))
    memory.patch({ draft: 'log short MES, swept the high' })
    await send()
    expect(world.captured).toEqual([['short MES, swept the high', []]])
    expect(said().map(([who, text]) => [who, text])).toEqual([['You', 'Talk me through patience'], ['You', 'short MES, swept the high'], ['Q', 'Saved in Trades as said only.']])
    expect(memory.q()).toMatchObject({ draft: '', busy: '', working: 'Checking', link: 'trade-1' })
    // Its answer stands under its question, not under the trade.
    answer.bring({ text: 'Wait for the close.', annotations: [] })
    await vi.waitFor(() => expect(memory.q().working).toBe(''))
    expect(said()).toEqual([
      ['You', 'Talk me through patience', undefined],
      ['Q', 'Wait for the close.', 'gemma3:4b'],
      ['You', 'short MES, swept the high', 'Trade note'],
      ['Q', 'Saved in Trades as said only.', 'Journal']
    ])
  })

  it('a decision goes in with the moment he sent it, not the moment Q got to it', async () => {
    const first = later<{ entryId: string; message: string }>()
    world.capture = () => first.value
    memory.patch({ draft: 'log long MES' })
    void send()
    memory.patch({ draft: 'I’m out' })
    const second = send()
    world.now += 60_000
    first.bring({ entryId: 'trade-1', message: 'Saved.' })
    await second
    expect(world.decisions.find(([kind]) => kind === 'exit')).toEqual(['exit', 'I’m out', MONDAY])
  })

  it('Q answers itself when the local model fails or takes too long, without a word about it', async () => {
    world.provider = 'ollama'
    world.model = async () => {
      throw new Error('Start Ollama and check that your local model is installed.')
    }
    memory.patch({ draft: 'Explain order blocks' })
    await send()
    const [question, answer] = memory.q().lines
    expect(question!.text).toBe('Explain order blocks')
    expect(answer).toMatchObject({ who: 'Q', source: 'Built-in', topic: expect.any(String) as string })
    expect(answer!.text.length).toBeGreaterThan(20)
    expect(memory.q()).toMatchObject({ warning: '', draft: '', working: '' })
  })

  it('an answer that comes when he has gone to another chat stands in the one he asked it in; one whose question he deleted stands nowhere', async () => {
    world.provider = 'ollama'
    const answers = [later<{ text: string; annotations: [] }>(), later<{ text: string; annotations: [] }>()]
    const waiting = [...answers]
    world.model = () => waiting.shift()!.value
    const asked = memory.q().thread
    memory.patch({ draft: 'What is patience' })
    const first = send()
    await vi.waitFor(() => expect(memory.q().lines).toHaveLength(1))
    memory.startThread()
    answers[0]!.bring({ text: 'Waiting.', annotations: [] })
    await first
    expect(memory.q().lines.map((line) => line.thread)).toEqual([asked, asked])
    memory.patch({ draft: 'What is fear' })
    const second = send()
    await vi.waitFor(() => expect(memory.q().lines).toHaveLength(3))
    memory.patch({ lines: memory.q().lines.filter((line) => line.thread === asked) })
    answers[1]!.bring({ text: 'Never mind.', annotations: [] })
    await second
    expect(memory.q().lines.map((line) => line.text)).toEqual(['What is patience', 'Waiting.'])
  })

  it('gives back what could not be saved, before what he has typed since, and says why', async () => {
    const saving = later<{ message: string }>()
    world.capture = () => saving.value
    memory.patch({ draft: 'log short MES, swept the high', images: ['data:image/png;base64,AAAA'] })
    const sent = send()
    expect(memory.q()).toMatchObject({ draft: '', images: [] })
    memory.patch({ draft: 'and then I waited' })
    saving.bring({ message: 'The journal could not be opened.' })
    await sent
    expect(memory.q()).toMatchObject({ draft: 'log short MES, swept the high\nand then I waited', images: ['data:image/png;base64,AAAA'], warning: 'The journal could not be opened.' })
    expect(memory.q().lines).toEqual([])
  })

  it('takes a long paste whole for a trade; a question that is too long stays in the box with a line about it', async () => {
    const long = 'short MES at the open. ' + 'a made-up sentence about it. '.repeat(600)
    expect(long.length).toBeGreaterThan(15_000)
    memory.patch({ draft: 'log ' + long })
    await send()
    expect(world.captured).toEqual([[long.trim(), []]])
    // The bookmark beside it has room for less: it is made all the same.
    expect(world.decisions[0]![1]).toHaveLength(12_000)
    memory.patch({ draft: 'What about this? ' + long, lane: 'ask' })
    await send()
    expect(memory.q().draft).toHaveLength(('What about this? ' + long).length)
    expect(memory.q().warning).toBe('Use up to 12,000 characters.')
  })

  it('a rule is words: a chart that hangs on the box stays there for the trade', async () => {
    memory.patch({ draft: 'remember that I wait for the retest', images: ['data:image/png;base64,AAAA'] })
    await send()
    expect(memory.q().facts.map((fact) => fact.text)).toEqual(['I wait for the retest'])
    expect(memory.q()).toMatchObject({ draft: '', images: ['data:image/png;base64,AAAA'] })
  })

  it('says what it saved, with the way back, also after a restart; the same words twice are kept once', async () => {
    const tell = async (draft: string): Promise<void> => {
      memory.patch({ draft })
      await send()
    }
    await tell('remember that I wait for the retest')
    const [fact] = memory.q().facts
    expect(memory.q().lines.at(-1)).toMatchObject({ text: 'Saved on this device · “I wait for the retest”', source: 'Memory', fact: fact!.id })
    await start()
    expect(memory.q().lines.at(-1)).toMatchObject({ fact: fact!.id })
    await tell('remember that I wait for the retest')
    expect(memory.q().lines.at(-1)).toMatchObject({ text: 'That is already in my memory.', fact: undefined })
    expect(memory.q().facts).toEqual([fact])
    await tell('remember ' + 'a long one, '.repeat(40))
    expect(memory.q().lines.at(-1)!.text.length).toBeLessThan(200)
    expect(memory.q().facts[0]!.text).toHaveLength('a long one, '.length * 40 - 1)
  })
})

describe('Q’s box after a restart', () => {
  it('has the words, what they were for, and the pictures', async () => {
    memory.patch({ draft: 'short MES, swept the', lane: 'followup', link: 'trade-1', flow: 'Candle review\nmade up', images: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'] })
    await stored()
    await start()
    expect(memory.q()).toMatchObject({ draft: 'short MES, swept the', lane: 'followup', link: 'trade-1', flow: 'Candle review\nmade up', images: ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'], warning: '' })
    // Sent, it is gone from there too.
    await send()
    await stored()
    await start()
    expect(memory.q()).toMatchObject({ draft: '', lane: 'ask', images: [], flow: '' })
    expect(world.library.getDrafts()).toEqual({})
  })

  it('stands before what he typed while the app was still starting', async () => {
    memory.patch({ draft: 'long MES after the' })
    await stored()
    vi.resetModules()
    const drafts = await import('../../src/renderer/src/state/drafts')
    drafts.receiveDrafts(world.library.getDrafts())
    memory = await import('../../src/renderer/src/q/memory')
    memory.patch({ draft: 'sweep' })
    await import('../../src/renderer/src/q/box')
    expect(memory.q().draft).toBe('long MES after the\nsweep')
  })

  it('one damaged value in it costs only itself', async () => {
    world.library.saveDraft('q', JSON.stringify({ draft: 'my half trade', lane: 'someday', link: 7, review: 'x', pendingVoice: { raw: 1 } }))
    await start()
    expect(memory.q()).toMatchObject({ draft: 'my half trade', lane: 'ask', link: '', review: undefined, pendingVoice: undefined })
    world.library.saveDraft('q', 'not json')
    world.library.saveDraft('q-picture-1', 'data:image/png;base64,AAAA')
    await start()
    expect(memory.q()).toMatchObject({ draft: '', images: ['data:image/png;base64,AAAA'] })
  })
})

describe('A chat for each trading day', () => {
  const FRIDAY = Date.parse('2026-12-11T09:00:00-06:00')
  const ask = async (draft: string): Promise<void> => {
    memory.patch({ draft })
    await send()
  }
  beforeEach(async () => {
    world.now = FRIDAY
    await ask('Explain order blocks')
  })

  it('Monday opens on a clean page; Friday’s chat is still there', async () => {
    const friday = memory.q().thread
    world.now = MONDAY
    await start()
    expect(memory.q().thread).toBe(friday)
    memory.newDay()
    expect(memory.q().thread).not.toBe(friday)
    expect(memory.q().lines).toHaveLength(2)
    // And the rest of the day stays in that one, through a restart too.
    await ask('Explain liquidity')
    const monday = memory.q().thread
    world.now += 4 * 3_600_000
    await start()
    memory.newDay()
    expect(memory.q().thread).toBe(monday)
  })

  it('5 PM in Chicago is the new day, but never in the middle of a chat, nor under what stands in the box', async () => {
    const friday = memory.q().thread
    world.now = Date.parse('2026-12-11T16:40:00-06:00')
    await ask('Explain liquidity')
    world.now = Date.parse('2026-12-11T17:10:00-06:00')
    memory.newDay()
    expect(memory.q().thread).toBe(friday)
    memory.patch({ draft: 'a half thought', lane: 'log' })
    world.now = Date.parse('2026-12-11T18:00:00-06:00')
    memory.newDay()
    expect(memory.q().thread).not.toBe(friday)
    expect(memory.q()).toMatchObject({ draft: 'a half thought', lane: 'log' })
  })

  it('an old chat he opens from History stays open until he goes back to today’s', async () => {
    const friday = memory.q().thread
    world.now = MONDAY
    memory.newDay()
    await ask('Explain liquidity')
    const monday = memory.q().thread
    memory.startThread(friday)
    memory.newDay()
    expect(memory.q().thread).toBe(friday)
    memory.toToday()
    expect(memory.q().thread).toBe(monday)
    memory.toToday()
    expect(memory.q().thread).toBe(monday)
  })
})
