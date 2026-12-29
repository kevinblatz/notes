/**
 * Off means off (docs/Q.md "Which notes Q reads"): what Q keeps of a message that quotes his notes
 * around a trade (the drafts of Review with Q and Add context with Q, Learn's "Apply to my trade")
 * is never their words. Q's chat memory keeps how many entries were quoted, in his memory backup
 * too; a model's answer to them is shown, never kept nor sent again; the replay bookmark of a
 * follow-up keeps only his own words, or is not made when there are none; no lesson and no fact in
 * Q's memory is made from them, and with their first line taken away they still go to no cloud
 * model. What he sends with Add context with Q goes onto the trade's words, by his own act, as he
 * sent it, whatever his own words around them end with. Every word here is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => new Map<string, string>())
vi.stubGlobal('localStorage', {
  getItem: (key: string) => disk.get(key) ?? null,
  setItem: (key: string, value: string) => void disk.set(key, value),
  removeItem: (key: string) => void disk.delete(key)
})
const calls = vi.hoisted(() => ({ followup: [] as Array<[string, string]>, decisions: [] as Array<[string, string, string | undefined]>, asked: [] as string[], contexts: [] as string[], provider: 'off', echo: false, labels: [] as string[], tags: [] as string[] }))
vi.mock('../../src/renderer/src/state/store', () => ({ appNow: () => Date.now(), getState: () => ({ notes: {} }), useStore: () => undefined }))
vi.mock('../../src/renderer/src/state/pageStore', () => ({ keptPage: () => new Promise(() => undefined) }))
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {} }))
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
  ask: async (question: string, context: string) => {
    calls.asked.push(question)
    calls.contexts.push(context)
    // `echo`: a model whose answer repeats what it was sent, as a model may.
    return { text: calls.echo ? 'You wrote: ' + question : 'From the model on this PC.', annotations: calls.labels.map((label) => ({ label, x: 0.5, y: 0.5 })) }
  }
}))
vi.mock('../../src/renderer/src/q/insights/evidence', () => ({
  // `tags`: what his journal's tags match, as a label that names one does.
  getEvidence: (text: string) => ({ loaded: false, timedStats: false, matches: calls.tags.some((tag) => text.includes(tag)) ? [{ id: 'trade-0001' }] : [], answer: '', context: '', journal: null })
}))

const memory = await import('../../src/renderer/src/q/memory')
const { exported } = await import('../../src/renderer/src/q/saved')
const { restore } = await import('../../src/renderer/src/q/notesFile')
const { intent, send } = await vi.importActual<{ intent: (text: string, lane: string) => { lane: string; body: string }; send: () => Promise<void> }>('../../src/renderer/src/q/coach')
const { NOTES_AROUND_HEADER, NOTES_ANSWER } = await import('@shared/trades/quotedNotes')

const BEFORE = 'Drew the range from the overnight high to the London low.'
const IN_TRADE = 'Thought about a short at the high, passed on it.'
const block = [NOTES_AROUND_HEADER, `9:20 AM CT, before entry: ${BEFORE}`, `9:44 AM CT, in the trade: ${IN_TRADE}`].join('\n')
/** Everything Q has written to this PC's storage. */
const stored = (): string => [...disk.values()].join('\n')

beforeEach(() => {
  calls.followup = []
  calls.decisions = []
  calls.asked = []
  calls.contexts = []
  calls.provider = 'off'
  calls.echo = false
  calls.labels = []
  calls.tags = []
  memory.patch({ lines: [], facts: [], busy: '', images: [], flow: '', pendingVoice: undefined, review: undefined, warning: '' })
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
    expect(exported(memory.q())).not.toContain(IN_TRADE)
  })

  it('his own words with them: the bookmark and the chat keep his words, never the notes', async () => {
    memory.patch({ lane: 'followup', link: 'trade-0001', draft: block + '\nMy stop was below the London low.' })
    await send()
    expect(calls.decisions).toEqual([['note', 'My stop was below the London low.', 'trade-0001']])
    expect(memory.q().lines[0]!.text).toBe('My notes around this trade · 2 entries, kept in my notes\nMy stop was below the London low.')
    expect(stored()).not.toContain(IN_TRADE)
  })

  it('a question with them to a model on this PC: the model reads them; Q’s chat keeps how many, and shows the answer without keeping it', async () => {
    calls.provider = 'ollama'
    const question = 'Anything to work on in this setup?\n' + block
    memory.patch({ lane: 'ask', link: '', draft: question })
    await send()
    expect(calls.asked).toEqual([question])
    // An answer to them may repeat their words: Q shows it in this window and keeps only that it answered.
    expect(memory.q().lines.map((line) => line.text)).toEqual(['Anything to work on in this setup?\nMy notes around this trade · 2 entries, kept in my notes', NOTES_ANSWER])
    expect(memory.q().lines[1]!.shown).toBe('From the model on this PC.')
    expect(stored()).not.toContain(BEFORE)
    expect(stored()).not.toContain('From the model on this PC.')
  })

  it('a model that repeats them: its answer is shown, never kept, and never sent to a model again', async () => {
    calls.provider = 'ollama'
    calls.echo = true
    memory.patch({ lane: 'ask', link: '', draft: 'Talk me through this one, be blunt.\n' + block })
    await send()
    const answer = memory.q().lines.at(-1)!
    expect(answer.shown).toContain(IN_TRADE)
    expect(answer.text).toBe(NOTES_ANSWER)
    expect(stored()).not.toContain(IN_TRADE)
    expect(exported(memory.q())).not.toContain(IN_TRADE)
    // The next message to the model carries none of it in its conversation.
    calls.echo = false
    memory.patch({ lane: 'ask', draft: 'And what about my exit?' })
    await send()
    expect(calls.asked.at(-1)).toBe('And what about my exit?')
    const sent = JSON.parse(calls.contexts.at(-1)!) as { conversation: Array<[string, string]> }
    expect(JSON.stringify(sent.conversation)).not.toContain(IN_TRADE)
    expect(sent.conversation.map(([, text]) => text)).not.toContain(NOTES_ANSWER)
  })

  it('a label the model puts on his chart can repeat them too: it is on the picture, and Q’s chat and memory backup keep none of it', async () => {
    calls.provider = 'ollama'
    calls.labels = ['Range: ' + BEFORE]
    calls.tags = ['Range']
    memory.patch({ lane: 'ask', link: '', draft: 'What do you see here?\n' + block, images: ['data:image/png;base64,AAAA'] })
    await send()
    const answer = memory.q().lines.at(-1)!
    expect(answer.text).toBe(NOTES_ANSWER)
    expect(answer.marks).toHaveLength(1)
    expect(answer.evidence ?? '').not.toContain(BEFORE)
    expect(stored()).not.toContain(BEFORE)
    expect(exported(memory.q())).not.toContain(BEFORE)
    // With no notes in his message the label finds his trades, as before.
    memory.patch({ lane: 'ask', draft: 'What do you see here?', images: ['data:image/png;base64,AAAA'] })
    calls.labels = ['Range high']
    await send()
    expect(memory.q().lines.at(-1)!.evidence).toBe('Range high')
  })

  it('Learn’s “Apply to my trade” with his notes on the trade’s words: Q’s chat keeps how many, never their words', async () => {
    for (const provider of ['off', 'ollama']) {
      calls.provider = provider
      memory.patch({ lines: [], lane: 'ask', link: '', draft: 'Help me check my reading of Sweeps and liquidity pools. Ask for missing evidence before drawing a conclusion.\nMy trade · ' + block.slice(0, 450) })
      await send()
      expect(memory.q().lines[0]!.text).toBe('Help me check my reading of Sweeps and liquidity pools. Ask for missing evidence before drawing a conclusion.\nMy trade · My notes around this trade · 2 entries, kept in my notes')
      expect(stored()).not.toContain(BEFORE)
      expect(stored()).not.toContain(IN_TRADE)
    }
  })

  it('a reply to his notes takes no lesson from them; his own words can name one', async () => {
    const swept = [NOTES_AROUND_HEADER, '8:28 AM CT, before entry: Asia swept the highs, liquidity sweep of the London low.'].join('\n')
    memory.patch({ lane: 'followup', link: 'trade-0001', draft: swept })
    await send()
    expect(memory.q().lines.at(-1)!.topic).toBeUndefined()
    calls.provider = 'ollama'
    memory.patch({ lane: 'ask', link: '', draft: 'Talk me through this one.\n' + swept })
    await send()
    expect(memory.q().lines.at(-1)!.topic).toBeUndefined()
    calls.provider = 'off'
    memory.patch({ lane: 'followup', link: 'trade-0001', draft: swept + '\nIt was a liquidity sweep, not a breakout.' })
    await send()
    expect(memory.q().lines.at(-1)!.topic).toBe('sweep')
  })

  it('Add context with his own words above his notes stays Add context, whatever his notes end with; “Remember that…” keeps no note', async () => {
    const turn = [NOTES_AROUND_HEADER, '9:20 AM CT, before entry: Drew the range from the overnight high.', '9:41 AM CT, before entry: Is this the turn?'].join('\n')
    const draft = 'Felt rushed on the entry, should have waited for the retest.\n' + turn
    expect(intent(draft, 'followup')).toEqual({ lane: 'followup', body: draft })
    expect(intent('Moved my stop too early.\n' + turn, 'followup').lane).toBe('followup')
    for (const provider of ['off', 'openai']) {
      calls.provider = provider
      calls.followup = []
      memory.patch({ lane: 'followup', link: 'trade-0001', draft })
      await send()
      expect(calls.followup).toEqual([['trade-0001', draft]])
      expect(calls.asked).toEqual([])
    }
    // "Remember that…" above them in Add context: words for the trade too, never a fact in Q's memory.
    const remembering = 'Remember that I was patient today.\n' + block
    expect(intent(remembering, 'followup').lane).toBe('followup')
    // Asked to remember outside Add context, Q keeps his words, never his notes.
    calls.provider = 'off'
    memory.patch({ lane: 'ask', link: '', draft: remembering })
    await send()
    expect(memory.q().facts.map((fact) => fact.text)).toEqual(['I was patient today.'])
    expect(stored()).not.toContain(IN_TRADE)
    memory.patch({ lane: 'ask', draft: 'Remember that\n' + block })
    await send()
    expect(memory.q().facts).toHaveLength(1)
    expect(stored()).not.toContain(BEFORE)
  })

  it('his notes with the first line taken away: never to a cloud model; in Add context they go onto the trade, and Q’s chat keeps how many', async () => {
    const lines = [`9:20 AM CT, before entry: ${BEFORE}`, '9:41 AM CT, before entry: Short the high, stop above the wick.'].join('\n')
    const question = 'What should I have done differently here?\n' + lines
    calls.provider = 'openai'
    memory.patch({ lane: 'ask', link: '', draft: question })
    await send()
    expect(calls.asked).toEqual([])
    expect(memory.q().warning).toContain('Your notes around this trade stay on this PC')
    memory.patch({ lane: 'followup', link: 'trade-0001', draft: question, warning: '' })
    await send()
    expect(calls.asked).toEqual([])
    expect(calls.followup).toEqual([['trade-0001', question]])
    expect(memory.q().lines[0]!.text).toBe('What should I have done differently here?\nMy notes around this trade · 2 entries, kept in my notes')
    expect(stored()).not.toContain(BEFORE)
  })

  it('a memory backup brought back keeps none of their words either', async () => {
    const backup = JSON.parse(exported(memory.q())) as { thread: string; lines: unknown[] }
    backup.lines = [{ id: 'old-line-1', thread: backup.thread, who: 'You', text: 'Review my MES long.\n' + block, at: 1 }]
    await restore(JSON.stringify(backup))
    expect(memory.q().lines.find((line) => line.id === 'old-line-1')!.text).toBe('Review my MES long.\nMy notes around this trade · 2 entries, kept in my notes')
    expect(stored()).not.toContain(IN_TRADE)
  })
})
