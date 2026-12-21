/**
 * Off means off (docs/Q.md "Which notes Q reads"): what Q keeps of a message that quotes his notes
 * around a trade (the drafts of Review with Q and Add context with Q) is never their words. Q's chat
 * memory keeps how many entries were quoted, in his memory backup too, and the replay bookmark of a
 * follow-up keeps only his own words, or is not made when there are none. What he sends with Add
 * context with Q goes onto the trade's words, by his own act, as he sent it. Every word here is
 * made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => new Map<string, string>())
vi.stubGlobal('localStorage', {
  getItem: (key: string) => disk.get(key) ?? null,
  setItem: (key: string, value: string) => void disk.set(key, value),
  removeItem: (key: string) => void disk.delete(key)
})
const calls = vi.hoisted(() => ({ followup: [] as Array<[string, string]>, decisions: [] as Array<[string, string, string | undefined]>, asked: [] as string[], provider: 'off' }))
vi.mock('../../src/renderer/src/state/store', () => ({ appNow: () => Date.now(), getState: () => ({ notes: {} }), useStore: () => undefined }))
vi.mock('../../src/renderer/src/news/useBias', () => ({ storedSymbol: () => 'MES' }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => true }))
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => false, speak: async () => {} }))
vi.mock('../../src/renderer/src/q/capture/log', () => ({
  captureTrade: async () => ({ message: 'Not used here.' }),
  followupTrade: async (link: string, body: string) => {
    calls.followup.push([link, body])
    return { entryId: link, message: 'MES long · 2026-12-17\nAdded to the same trade in Trades. It stays said only until your import confirms the fill.' }
  }
}))
vi.mock('../../src/renderer/src/q/research/moments', () => ({
  logDecision: async (kind: string, text: string, at: number, entryId?: string) => {
    calls.decisions.push([kind, text, entryId])
    return { id: 'moment-' + calls.decisions.length, kind, text, at, entryId }
  }
}))
vi.mock('../../src/renderer/src/q/QProvider', () => ({
  getStatus: async () => ({ provider: calls.provider, model: calls.provider }),
  ask: async (question: string) => {
    calls.asked.push(question)
    return { text: 'From the model on this PC.', annotations: [] }
  }
}))
vi.mock('../../src/renderer/src/q/insights/evidence', () => ({
  getEvidence: () => ({ loaded: false, timedStats: false, matches: [], answer: '', context: '', journal: null })
}))

const memory = await import('../../src/renderer/src/q/memory')
const { send } = await vi.importActual<{ send: () => Promise<void> }>('../../src/renderer/src/q/coach')
const { NOTES_AROUND_HEADER } = await import('@shared/trades/quotedNotes')

const BEFORE = 'Drew the range from the overnight high to the London low.'
const IN_TRADE = 'Thought about a short at the high, passed on it.'
const block = [NOTES_AROUND_HEADER, `9:20 AM CT, before entry: ${BEFORE}`, `9:44 AM CT, in the trade: ${IN_TRADE}`].join('\n')
/** Everything Q has written to this PC's storage. */
const stored = (): string => [...disk.values()].join('\n')

beforeEach(() => {
  calls.followup = []
  calls.decisions = []
  calls.asked = []
  calls.provider = 'off'
  memory.patch({ lines: [], busy: '', images: [], flow: '', pendingVoice: undefined, review: undefined })
})

describe('off means off: Q keeps no copy of his notes’ words', () => {
  it('Add context with Q: his notes go onto the trade as he sent them; Q’s chat and memory keep how many, and no bookmark is made of them', async () => {
    memory.patch({ lane: 'followup', link: 'trade-0001', draft: block })
    await send()
    expect(calls.followup).toEqual([['trade-0001', block]])
    expect(calls.decisions).toEqual([])
    const lines = memory.q().lines
    expect(lines.map((line) => [line.who, line.text])).toEqual([
      ['You', 'My notes around this trade · 2 entries, kept in my notes'],
      ['Q', 'MES long · 2026-12-17\nAdded to the same trade in Trades. It stays said only until your import confirms the fill.']
    ])
    expect(stored()).not.toContain(BEFORE)
    expect(stored()).not.toContain(IN_TRADE)
    expect(JSON.stringify(memory.snapshot())).not.toContain(IN_TRADE)
  })

  it('his own words with them: the bookmark and the chat keep his words, never the notes', async () => {
    memory.patch({ lane: 'followup', link: 'trade-0001', draft: block + '\nMy stop was below the London low.' })
    await send()
    expect(calls.decisions).toEqual([['note', 'My stop was below the London low.', 'trade-0001']])
    expect(memory.q().lines[0]!.text).toBe('My notes around this trade · 2 entries, kept in my notes\nMy stop was below the London low.')
    expect(stored()).not.toContain(IN_TRADE)
  })

  it('a question with them to a model on this PC: the model reads them, Q’s chat keeps how many', async () => {
    calls.provider = 'ollama'
    const question = 'Anything to work on in this setup?\n' + block
    memory.patch({ lane: 'ask', link: '', draft: question })
    await send()
    expect(calls.asked).toEqual([question])
    expect(memory.q().lines.map((line) => line.text)).toEqual(['Anything to work on in this setup?\nMy notes around this trade · 2 entries, kept in my notes', 'From the model on this PC.'])
    expect(stored()).not.toContain(BEFORE)
  })

  it('a memory backup brought back keeps none of their words either', () => {
    const backup = memory.snapshot()
    backup.lines = [{ id: 'old-line-1', thread: backup.thread, who: 'You', text: 'Review my MES long.\n' + block, at: 1 }]
    memory.restore(JSON.stringify(backup))
    expect(memory.q().lines.find((line) => line.id === 'old-line-1')!.text).toBe('Review my MES long.\nMy notes around this trade · 2 entries, kept in my notes')
    expect(stored()).not.toContain(IN_TRADE)
  })
})
