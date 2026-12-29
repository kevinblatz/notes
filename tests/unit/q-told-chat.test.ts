/**
 * The chat with his journal under it (src/renderer/src/q/coach.ts `send`): a trade typed into Q's own box
 * is kept like one typed anywhere else, said only until an import, with Undo; "undo that" takes back what Q
 * kept last, and "actually it was mnq" puts it right. The journal's own store does it here; the window, the
 * disk and what he told Q before are stand-ins. Every trade, price and word is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '../../src/shared/trades/defaults'
import { isSaidOnly } from '../../src/shared/trades/math'
import { sanitizeEntryData } from '../../src/shared/trades/sanitize'
import type { Entry, EntryData } from '../../src/shared/trades/types'
import { clearTrades, getTrades, setTrades } from '../../src/renderer/src/trades/store'

const world = vi.hoisted(() => ({ now: 0, stores: {} as Record<string, Map<string, unknown>>, speller: null as unknown, spoken: [] as string[], model: null as null | (() => Promise<{ text: string; annotations: [] }>) }))
const row = (id: string, data: EntryData, revision = 1) => ({ id, data: sanitizeEntryData(data, world.now), revision, createdAt: world.now, updatedAt: world.now, deletedAt: null })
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
vi.mock('../../src/renderer/src/q/tape/TapeWatch', () => ({ captureTapeFrame: async () => undefined }))
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    listImportFiles: vi.fn(async () => []),
    saveDraft: vi.fn(async () => undefined),
    trashEntry: vi.fn(async () => ({ trashCount: 1 })),
    createEntry: vi.fn(async ({ id, data }) => ({ entry: row(id, data) })),
    saveEntry: vi.fn(async ({ id, data, expectedRevision }) => ({ status: 'ok', entry: row(id, data, expectedRevision + 1) }))
  }
}))
vi.mock('../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn(async () => ({ attachment: { id: 'picture' }, width: 2, height: 1 })) }))
vi.mock('../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => world.speller, getSpeller: () => world.speller }))
vi.mock('../../src/renderer/src/state/store', async (whole) => ({ ...(await whole<object>()), appNow: () => world.now }))
vi.mock('../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), reportUnsavedFrom: vi.fn(), registerFlusher: () => () => undefined, toast: vi.fn(), switchTab: async () => true }))
vi.mock('../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))
vi.mock('../../src/renderer/src/news/useBias', () => ({ storedSymbol: () => 'MES' }))
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => true, speak: async (text: string) => void world.spoken.push(text) }))
vi.mock('../../src/renderer/src/q/QProvider', () => ({
  getStatus: async () => (world.model ? { provider: 'ollama', model: 'made-up' } : { provider: 'off', model: '' }),
  ask: () => world.model!()
}))

const { q, patch, startThread } = await vi.importActual<typeof import('../../src/renderer/src/q/memory')>('../../src/renderer/src/q/memory')
const { send } = await vi.importActual<typeof import('../../src/renderer/src/q/coach')>('../../src/renderer/src/q/coach')
const { canUndoCapture } = await vi.importActual<typeof import('../../src/renderer/src/q/capture/log')>('../../src/renderer/src/q/capture/log')
const { speller } = await import('./ask-made')

/** Each test on a Thursday of its own in Chicago, a week after the last, all of them in winter time. */
let week = -1
const at = (clock: string): number => Date.parse(`2026-11-05T${clock.padStart(5, '0')}:00-06:00`) + week * 7 * 86_400_000
/** He types it and presses Enter; what Q says to it. */
async function say(words: string, clock?: string): Promise<string> {
  if (clock) world.now = at(clock)
  vi.setSystemTime(world.now)
  patch({ draft: words })
  await send()
  return q().lines.at(-1)!.text
}
const kept = (): EntryData[] => Object.values(getTrades().entries).filter((entry) => entry.deletedAt === null).map(({ data }) => data)
const first = (text: string): string => text.split('\n')[0]!

beforeEach(() => {
  week++
  vi.useFakeTimers({ toFake: ['Date'] })
  const disk = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, value: string) => void disk.set(key, value), removeItem: (key: string) => void disk.delete(key) })
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => undefined, tn: undefined })
  vi.stubGlobal('document', { visibilityState: 'visible' })
  Object.assign(world, { now: at('10:30'), speller, spoken: [], model: null })
  vi.setSystemTime(world.now)
  vi.clearAllMocks()
  clearTrades()
  setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', world.now) })
  patch({ lines: [], facts: [], draft: '', lane: 'ask', link: '', images: [], warning: '' })
  startThread()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a trade typed into Q’s own box', () => {
  it('is kept said only, in his words, with Undo', async () => {
    const answer = await say('short mes 6188.25, london high swept, out at 6181')
    expect(kept()).toMatchObject([{ direction: 'short', instrument: 'MES', missed: false, entryPrice: 618_825, exitPrice: 618_100, rawText: 'short mes 6188.25, london high swept, out at 6181' }])
    expect(kept().map(isSaidOnly)).toEqual([true])
    expect(answer).toContain('Saved in Trades as said only')
    const line = q().lines.at(-1)!
    expect(canUndoCapture(line.entry!)).toBe(true)
  })
  it('"yo", "alright" and "so" before "log" are skipped', async () => {
    for (const words of ['yo q log my trade, long mes 6142, stopped', 'alright log this trade: long mes 6142, stopped', 'so log a trade, long mes 6142, stopped']) {
      clearTrades()
      setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', world.now) })
      await say(words)
      expect(kept(), words).toMatchObject([{ direction: 'long', instrument: 'MES', rawText: 'long mes 6142, stopped' }])
    }
  })
  it('its time and its side are read as the day’s box reads them', async () => {
    await say('shorted mes 6175 at 942, tp hit')
    expect(kept()).toMatchObject([{ direction: 'short', instrument: 'MES', entryMin: 9 * 60 + 42 }])
  })
  it('a setup he let go is one he didn’t take', async () => {
    const answer = await say('didnt take the 9:12 mes long, got scared')
    expect(kept()).toMatchObject([{ missed: true, direction: 'long', instrument: 'MES', entryMin: 9 * 60 + 12, legs: [] }])
    expect(answer).toContain('Didn’t take it')
  })
  it('one he missed is kept by any name, and one he lost is taken, without "log" and without a price', async () => {
    const answer = await say('missed setup was a raid on ny high then a drop to the open, 35 points')
    expect(kept()).toMatchObject([{ missed: true, direction: 'short', legs: [] }])
    expect(answer).toContain('Didn’t take it')
    await say('lost one forcing a long that never set up')
    expect(kept()).toMatchObject([{ missed: true }, { missed: false, direction: 'long', outcome: 'loss' }])
  })
  it('a second one much like the first is kept too, and the first told again gets the words', async () => {
    await say('missed a long at 8:41, sweep of london low')
    await say('missed another long at 9:12, swept asia low')
    expect(kept().map(({ missed, direction, entryMin }) => [missed, direction, entryMin])).toEqual([[true, 'long', 521], [true, 'long', 552]])
    await say('the 8:41 long i missed ran 60')
    expect(kept()).toHaveLength(2)
    expect(kept().find(({ entryMin }) => entryMin === 521)!.rawText).toBe('missed a long at 8:41, sweep of london low\n\nthe 8:41 long i missed ran 60')
    await say('did i miss a long today?')
    await say('which longs did i miss')
    expect(kept()).toHaveLength(2)
  })
  it('two trades in a line are two, and one Undo takes both back', async () => {
    const answer = await say('long mes 6142 out 6149, then short mes 6151 stopped 6155')
    expect(kept().map(({ direction, missed }) => [direction, missed])).toEqual([['long', false], ['short', false]])
    expect(answer).toContain('2 trades')
    await say('undo that')
    expect(kept()).toEqual([])
  })
  it('one of yesterday is on yesterday', async () => {
    await say('yesterday i shorted mes 6175 at 9:12, tp hit')
    expect(kept().map(({ day }) => day)).toEqual([new Date(at('12:00') - 86_400_000).toISOString().slice(0, 10)])
  })
  it('what he asks behind it is answered after it', async () => {
    await say('short mes 6181 out 6174. how many trades today?')
    const [, receipt, answer] = q().lines
    expect(kept()).toHaveLength(1)
    expect(receipt!.text).toContain('said only')
    expect(answer!.text).not.toContain('didn’t get')
  })
  it('a day without a trade, and one that is still to come, make none', async () => {
    for (const words of ['log no trades today', 'log my trade tomorrow', 'q log no trade today, just watched']) {
      expect(first(await say(words)), words).toBe('There’s no trade in that, so I kept nothing.')
      expect(kept(), words).toEqual([])
    }
  })
  it('a question stays a question, a plan a plan', async () => {
    for (const words of ['mes short ifvg', 'how did the 9:12 long do', 'how come i was short by 10:05', 'last time i shorted mnq', 'looking for a short at 6190 if we sweep the high', 'once the asia high goes id be fine with a short from up there', 'my buddy shorted 6190 and covered 6171']) {
      await say(words)
      expect(kept(), words).toEqual([])
    }
  })
  it('told of a trade his file has, his words go onto it and no other one is made', async () => {
    const mark = { tIn: at('9:42'), tOut: at('9:50') }
    const base = { ...(await import('../../src/shared/trades/reader/apply')).newEntryData(at('10:00'), getTrades().config), draft: false, instrument: 'MES', direction: 'short', entryMin: 9 * 60 + 42, entryPrice: 618_825, exitPrice: 618_100, contracts: 1 }
    const entry: Entry = { ...row('file', base as EntryData), data: { ...(base as EntryData), imported: { ...mark, source: 'tradesyncer', key: 'k' } as never } }
    setTrades({ entries: { file: entry } })
    await say('the 942 short was a chase, got lucky')
    expect(Object.keys(getTrades().entries)).toEqual(['file'])
    expect(getTrades().entries.file!.data.rawText).toBe('the 942 short was a chase, got lucky')
    expect(getTrades().entries.file!.data).toMatchObject({ entryPrice: 618_825, exitPrice: 618_100, direction: 'short' })
    // Taken back, the trade of his file is still there, and Q does not say it is gone.
    expect(await say('undo that')).toBe('Taken back. The trade is as it was before.')
    expect(getTrades().entries.file).toMatchObject({ deletedAt: null, data: { entryPrice: 618_825 } })
    expect(getTrades().entries.file!.data.rawText).not.toContain('chase')
  })
})

describe('"undo that"', () => {
  it('does what the button on the receipt does, and says so', async () => {
    for (const words of ['undo that', 'undo', 'scratch that', 'delete that', 'nah undo that', 'take that back', 'oops undo']) {
      await say('long mes 6142 out 6149.5')
      expect(kept(), words).toHaveLength(1)
      const answer = await say(words)
      expect(kept(), words).toEqual([])
      expect(answer, words).toBe('Taken back. It’s out of Trades.')
      expect(q().lines.at(-3), words).toMatchObject({ who: 'Q', source: 'Undone', entry: undefined })
    }
  })
  it('takes back a rule he told Q to remember', async () => {
    await say('remember i wait until a 5m bar is closed')
    expect(q().facts).toHaveLength(1)
    expect(await say('undo that')).toBe('Taken back. It’s out of my memory.')
    expect(q().facts).toHaveLength(0)
  })
  it('only the last thing kept, only for ten minutes, and never a guess at another', async () => {
    await say('long mes 6142 out 6149.5', '9:45')
    await say('undo that', '9:46')
    expect(await say('undo that', '9:47')).toBe('There’s nothing left of mine to take back.')
    await say('short mes 6181 out 6174', '9:50')
    expect(await say('undo that', '10:01')).toBe('That was more than ten minutes ago. Open the trade in Trades to change it.')
    expect(kept()).toHaveLength(1)
  })
  it('still takes the trade back after a correction Q could not place', async () => {
    await say('long mes 6142 out 6149.5')
    expect(await say('no it was 6147')).toContain('I can’t tell which price that is')
    expect(kept()).toMatchObject([{ entryPrice: 614_200, exitPrice: 614_950 }])
    expect(await say('undo that')).toBe('Taken back. It’s out of Trades.')
    expect(kept()).toEqual([])
  })
  it('with nothing kept there is nothing to take back', async () => {
    expect(await say('undo that')).toBe('There’s nothing left of mine to take back.')
  })
})

describe('"actually it was ..."', () => {
  it('puts one thing of the trade he just told right, with Undo', async () => {
    for (const [words, field] of [
      ['actually it was mnq', { instrument: 'MNQ' }],
      ['i meant short', { direction: 'short' }],
      ['no wait, 9:51', { entryMin: 9 * 60 + 51 }],
      ['sorry, mnq not mes', { instrument: 'MNQ' }],
      ['it was a short', { direction: 'short' }],
      ['stop was 6138', { stopPrice: 613_800 }],
      ['actually out at 6148', { exitPrice: 614_800 }],
      ['make that 951', { entryMin: 9 * 60 + 51 }],
      ['it was 2 micros', { contracts: 2 }],
      ['actually it was a loss', { outcome: 'loss' }]
    ] as const) {
      clearTrades()
      setTrades({ loaded: true, config: defaultJournalConfig('America/Chicago', world.now) })
      await say('long mes 6142 at 9:42 out 6149.5')
      const answer = await say(words)
      expect(kept(), words).toHaveLength(1)
      expect(kept()[0], words).toMatchObject({ instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42, ...field })
      expect(answer, words).toContain('Changed.')
      await say('undo that')
      expect(kept()[0], words).toMatchObject({ instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42 })
    }
  })
  it('never changes a trade his file has', async () => {
    const base = { ...(await import('../../src/shared/trades/reader/apply')).newEntryData(at('10:00'), getTrades().config), draft: false, instrument: 'MES', direction: 'short', entryMin: 9 * 60 + 42, entryPrice: 618_825, exitPrice: 618_100, contracts: 1 }
    setTrades({ entries: { file: { ...row('file', base as EntryData), data: { ...(base as EntryData), imported: { tIn: at('9:42'), tOut: at('9:50'), source: 'tradesyncer', key: 'k' } as never } } } })
    await say('the 942 short was a chase')
    const answer = await say('actually that was long')
    expect(getTrades().entries.file!.data).toMatchObject({ direction: 'short', instrument: 'MES' })
    expect(answer).toBe('That one is from your file, so it stays as the file has it.')
  })
})

describe('an answer read aloud', () => {
  /** A made-up model at work: what it says comes when the test lets it. */
  const later = (): { text: (said: string) => void } => {
    let done: (value: { text: string; annotations: [] }) => void = () => undefined
    const answer = new Promise<{ text: string; annotations: [] }>((resolve) => (done = resolve))
    world.model = () => answer
    return { text: (said) => done({ text: said, annotations: [] }) }
  }
  const ask = (words: string): Promise<unknown> => {
    patch({ draft: words })
    return send()
  }
  it('is read when the question still stands in the chat he is in', async () => {
    const model = later()
    const asked = ask('talk me through being patient at the open')
    await vi.waitFor(() => expect(q().lines).toHaveLength(1))
    model.text('Let it come to you.')
    await asked
    expect(q().lines.at(-1)!.text).toBe('Let it come to you.')
    expect(world.spoken).toEqual(['Let it come to you.'])
  })
  it('is not read when he has deleted the question or gone to another chat meanwhile', async () => {
    for (const meanwhile of [() => patch({ lines: [] }), startThread]) {
      world.spoken = []
      patch({ lines: [] })
      const model = later()
      const asked = ask('talk me through being patient at the open')
      await vi.waitFor(() => expect(q().lines).toHaveLength(1))
      meanwhile()
      model.text('Let it come to you.')
      await asked
      expect(world.spoken).toEqual([])
    }
  })
  it('Q’s own answers are read too, each once', async () => {
    await say('how was today')
    expect(world.spoken).toEqual([q().lines.at(-1)!.text])
  })
})
