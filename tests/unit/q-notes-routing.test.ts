/**
 * Where Q's chat sends a question about his notes (coach.ts `send`, notes/ask.ts): "what happened
 * between 9:30 and 10:15" takes the timeline lane before the timed-stats answer; "what did I trade
 * …" and win-rate questions still go to the stats exactly as before; "have I seen this before?"
 * compares the note he had open. These answers are built here even with Ollama on: the model is
 * never asked, and no word of a note is put in its context. Every note, trade and decision here is
 * made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { setQ } from '@shared/qSwitch'
import type { Entry, EntryData } from '@shared/trades/types'
import type { Note, RichNode } from '@shared/types'
import { on } from './findings-made'
import { blankData } from './trades/harness'

/** A Chicago wall-clock time in December 2026 (CST, UTC-6). */
const ct = (day: number, clock: string): number => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${clock}:00-06:00`)
/** Thursday 17 December 2026, 2:48 PM in Chicago. */
const NOW = ct(17, '14:48')

const h = vi.hoisted(() => ({
  q: { provider: 'ollama', draft: '', lane: 'ask', images: [] as string[], flow: '', lines: [] as Array<{ who: string; text: string; thread: string }>, thread: 't', prefs: {}, error: '' },
  replies: [] as Array<{ who: string; text: string; extra: Record<string, unknown> }>,
  store: { notes: {} as Record<string, unknown>, view: { mode: 'board' } as unknown, noteBesideQ: null as string | null },
  entries: [] as unknown[],
  moments: [] as unknown[],
  asked: [] as Array<{ question: string; context: string }>
}))

vi.mock('../../src/renderer/src/q/memory', () => ({
  q: () => h.q,
  patch: (p: { warning?: string }) => {
    if (p.warning) h.q.error = p.warning
  },
  addLine: (who: string, text: string, extra: Record<string, unknown> = {}) => {
    h.replies.push({ who, text, extra })
  },
  relevant: () => []
}))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => h.store, useStore: { subscribe: () => () => undefined }, appNow: () => NOW }))
vi.mock('../../src/renderer/src/trades/select', () => ({ allEntries: () => h.entries }))
vi.mock('../../src/renderer/src/trades/store', () => ({
  useTrades: { subscribe: () => () => undefined },
  getTrades: () => ({ loaded: true, entries: Object.fromEntries((h.entries as Entry[]).map((entry) => [entry.id, entry])), config: defaultJournalConfig('America/Chicago', 0), days: {} })
}))
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => h.moments }))
vi.mock('../../src/renderer/src/q/insights/evidence', async () => {
  const { indexJournal, reportEvidence } = await vi.importActual<typeof import('../../src/renderer/src/q/insights/model')>('../../src/renderer/src/q/insights/model')
  return {
    getEvidence: (text: string) => {
      const entries = h.entries as Entry[]
      const journal = indexJournal(entries, defaultJournalConfig('America/Chicago', 0), '2026-12-17', NOW)
      return { ...reportEvidence(journal, text), journal, each: () => [{ name: '', journal, entries }], loaded: true, error: null }
    }
  }
})
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => false }))
vi.mock('../../src/renderer/src/q/capture/log', () => ({}))
vi.mock('../../src/renderer/src/news/useBias', () => ({}))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => {} }))
vi.mock('../../src/renderer/src/q/QProvider', () => ({
  getStatus: async () => ({ provider: h.q.provider, model: 'gemma3:4b' }),
  ask: async (question: string, context: string) => {
    h.asked.push({ question, context })
    return { text: 'A model answer.', annotations: [] }
  }
}))

const { send } = await vi.importActual<{ send: () => Promise<void> }>('../../src/renderer/src/q/coach')
const { readsAsked, timelineAsked } = await vi.importActual<typeof import('../../src/renderer/src/q/notes/ask')>('../../src/renderer/src/q/notes/ask')

const p = (words: string, at: number): RichNode => ({ type: 'paragraph', attrs: { writtenAt: at }, content: [{ type: 'text', text: words }] })
function note(id: string, title: string, blocks: RichNode[], extra: Record<string, unknown> = {}): Note {
  const content = { type: 'doc' as const, content: blocks }
  return { id, kind: 'note', title, content, plainText: blocks.map((b) => b.content?.[0]?.text ?? '').join('\n'), captions: '', tags: [], collapsed: false, createdAt: ct(10, '07:00'), updatedAt: NOW, deletedAt: null, revision: 1, extra }
}
const EARLIER = 'Overnight high to London low range. Triple top on the 15m, 4H FVG below. The 4H closed over the .79.'
const LATEST = 'Range from the overnight high to the London low again. 15m triple top under the high, 4H FVG below.'
const earlier = note('t1', '12/14 trades', [p(EARLIER, ct(14, '09:41'))])
const read = note('r1', 'Market read', [p(LATEST, ct(17, '09:35')), p('The 4H closed back above the 0.79.', ct(17, '09:36'))], { q: { on: true, at: ct(17, '09:00') } })
const lecture = note('l1', 'Order block lecture notes', [p('A lecture line written at 9:40, never read by Q.', ct(17, '09:40'))])

const trade = (id: string, patch: Partial<EntryData>): Entry => ({ id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: blankData({ day: '2026-12-17', loggedAt: NOW, instrument: 'MES', direction: 'long', ...patch }) })
const FILLED = trade('e-file', { entryMin: 9 * 60 + 44, exitMin: 9 * 60 + 49, legs: [on('Sample-1', 4100)], imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: 'k1' }], tIn: ct(17, '09:44') + 12_000, tOut: ct(17, '09:49') } })
const SAID = trade('e-said', { entryMin: 9 * 60 + 50, direction: 'short', said: { at: ct(17, '09:51'), via: 'typed' } })
const MISSED = trade('e-missed', { entryMin: 10 * 60 + 5, missed: true })
const LATER = trade('e-later', { entryMin: 11 * 60, exitMin: 11 * 60 + 5, legs: [on('Sample-1', -2300)], imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: 'k2' }], tIn: ct(17, '11:00'), tOut: ct(17, '11:05') } })

beforeEach(() => {
  h.q = { ...h.q, provider: 'ollama', draft: '', lines: [], error: '' }
  h.replies = []
  h.asked = []
  h.store = { notes: { t1: earlier, r1: read, l1: lecture }, view: { mode: 'board' }, noteBesideQ: null }
  h.entries = [FILLED, SAID, MISSED, LATER]
  h.moments = [
    { id: 'm1', kind: 'idea', at: ct(17, '09:33'), writtenAt: ct(17, '09:33'), text: 'Looking at an MES long' },
    { id: 'm2', kind: 'pass', at: ct(17, '12:00'), writtenAt: ct(17, '12:00'), text: 'Passing' }
  ]
})

async function ask(question: string): Promise<{ text: string; extra: Record<string, unknown> }> {
  h.q.draft = question
  await send()
  expect(h.q.error).toBe('')
  const answer = h.replies.findLast((line) => line.who === 'Q')!
  expect(h.replies.findLast((line) => line.who === 'You')?.text).toBe(question)
  return answer
}

describe('what happened between X and Y: the timeline lane', () => {
  it('lists what he wrote (shared notes only), his trades and what he told Q in the window, in order, with the clock named', async () => {
    const { text, extra } = await ask('Hey Q, give me what happened between the time of 9:30 and 10:15 today')
    expect(text).toBe('Thu Dec 17 · 9:30–10:15 AM CT · 2 note entries, 2 trades (1 said only), 1 missed setup, 1 line to Q')
    expect(extra.source).toBe('Built-in')
    const timeline = extra.timeline as { label: string; items: Array<Record<string, unknown>> }
    expect(timeline.label).toBe('Thu Dec 17 · 9:30–10:15 AM CT')
    expect(timeline.items).toEqual([
      { kind: 'moment', at: ct(17, '09:33'), momentId: 'm1' },
      { kind: 'entry', at: ct(17, '09:35'), noteId: 'r1' },
      { kind: 'entry', at: ct(17, '09:36'), noteId: 'r1' },
      { kind: 'trade', at: ct(17, '09:44') + 12_000, entryId: 'e-file' },
      { kind: 'trade', at: ct(17, '09:50'), entryId: 'e-said' },
      { kind: 'trade', at: ct(17, '10:05'), entryId: 'e-missed' }
    ])
    // Ids only: no word of a note is kept, and the model was never asked.
    expect(JSON.stringify({ text, extra })).not.toMatch(/range|triple|lecture/i)
    expect(h.asked).toEqual([])
  })

  it('says plainly when nothing is in the window, and how many notes Q can see', async () => {
    const { text, extra } = await ask('what happened between 6:00 and 6:30 am today')
    expect(text).toBe('Thu Dec 17 · 6:00–6:30 AM CT · Nothing written, pictured or logged in this window. I searched the 2 notes Q can see. Q reads only notes with the q switch on; session logs and notes headed like “12/17 trades” are on by default.')
    expect(extra.timeline).toBeUndefined()
  })

  it('a note switched off is not searched, and a refusal is told plainly', async () => {
    h.store = { ...h.store, notes: { t1: earlier, r1: { ...read, revision: 2, extra: setQ(read, false, NOW) }, l1: lecture } }
    expect((await ask('what did I write between 9:30 and 10:15')).text).toBe('Thu Dec 17 · 9:30–10:15 AM CT · 2 trades (1 said only), 1 missed setup, 1 line to Q')
    expect((await ask('what happened between 9:30 and 10:15 PT')).text).toMatch(/^I read times on Chicago time \(CT\)/)
    expect((await ask('what happened between 10:15 and 9:30')).text).toMatch(/comes before the start/)
    expect(h.asked).toEqual([])
  })

  it('stats wording still goes to the time filter exactly as before', async () => {
    // The one trade his file has in it (9:44), and not the one he only told or the setup he let go.
    for (const [question, said] of [['What was my win rate on MES between 9:10 AM and 9:20 AM CT?', 'None. You have 2 MES trades, none of them 9:10–9:20 AM.'], ['what did I trade between 9:30 and 10:15 today', 'Trades 9:30–10:15 AM today: one, the 9:44 long, +$41.'], ['How did I do between 9:30 and 10:15?', '9:30–10:15 AM: once, today’s 9:44 long, +$41. One trade says nothing.']] as const) {
      const { text, extra } = await ask(question)
      expect(extra.timeline, question).toBeUndefined()
      expect(text, question).toBe(said)
    }
    expect(timelineAsked('show my pnl between 9:30 and 10:15')).toBe(false)
    expect(timelineAsked('what happened between 9:30 and 10:15')).toBe(true)
  })
})

describe('have I seen this before: the reads lane', () => {
  it('"this" is the latest read of the note he had open: the earlier reads like it, ids only', async () => {
    h.store = { ...h.store, noteBesideQ: 'r1' }
    const { text, extra } = await ask('have I seen this before?')
    expect(text).toBe('Q has seen this before: 1 earlier read like the latest one in the note you had open (written Dec 17, 9:35 AM CT).\nTimes are when you wrote them, Chicago time (CT).')
    expect(extra.reads).toEqual({ target: { noteId: 'r1', at: ct(17, '09:35') }, items: [{ noteId: 't1', at: ct(14, '09:41') }] })
    expect(JSON.stringify(extra)).not.toMatch(/range|triple/i)
    expect(h.asked).toEqual([])
  })

  it('a diary note he had open holds no market read', async () => {
    const diary = note('d1', '12/17 trades', [p('Should drop the kids off at 3.', ct(17, '08:10')), p('Might go for a run after the close.', ct(17, '08:11'))])
    h.store = { ...h.store, notes: { ...h.store.notes, d1: diary }, noteBesideQ: 'd1' }
    expect((await ask('have I seen this before?')).text).toBe('I don’t see a market read in the note you had open: no gap, level, pattern, sweep or candle close I recognise.')
    // Nor is a diary line he tells Q taken for a read.
    expect(readsAsked('I saw the kids off, should drop by the gym after the close')).toBe(false)
  })

  it('a note he had open with q off is not read: he is told so', async () => {
    h.store = { ...h.store, notes: { t1: earlier, r1: { ...read, revision: 2, extra: setQ(read, false, NOW) } }, noteBesideQ: 'r1' }
    const { text, extra } = await ask('have I seen this before?')
    expect(text).toBe('The note you had open isn’t shared with Q: its q switch is off. Switch it on, and Q can compare it with your other notes.')
    expect(extra.reads).toBeUndefined()
  })

  it('with no note open, "this" is his last message', async () => {
    h.q.lines = [{ who: 'You', thread: 't', text: 'Triple top on the 15m with a 4H FVG below, 4H closed over the 79%.' }]
    const { text, extra } = await ask('have I seen this before?')
    expect(text).toMatch(/^2 earlier reads in your notes like your last message\./)
    expect((extra.reads as { items: Array<{ noteId: string }> }).items.map((item) => item.noteId).sort()).toEqual(['r1', 't1'])
  })

  it('a question that names what he saw finds the reads that name it, the latest first for "last"', async () => {
    const { text, extra } = await ask('when did I last see a triple top?')
    expect(text).toBe('2 reads in your notes name Triple top. The latest is from Dec 17, 9:35 AM CT.\nTimes are when you wrote them, Chicago time (CT).')
    expect((extra.reads as { items: Array<{ noteId: string }> }).items.map((item) => item.noteId)).toEqual(['r1', 't1'])
    expect((await ask('have I seen a double bottom on the 5m?')).text).toMatch(/^I didn’t find a read in your notes that names 5m double bottom\. I searched the 2 notes Q can see\./)
  })

  it('a read from before times were kept is never given its note’s time as when he wrote it', async () => {
    const untimed = { ...note('u1', '12/16 trades', [{ type: 'paragraph', content: [{ type: 'text', text: 'Triple top on the 15m, 4H FVG below.' }] }]), createdAt: ct(16, '07:00') }
    h.store = { ...h.store, notes: { t1: earlier, u1: untimed } }
    const { text, extra } = await ask('when did I last see a triple top?')
    expect(text).toBe('2 reads in your notes name Triple top. The latest is in a note made Wed Dec 16 (time not known).\nTimes are Chicago time (CT). A read from before times were kept has no time of its own.')
    expect(extra.reads).toEqual({ items: [{ noteId: 'u1', at: ct(16, '07:00'), timeKnown: false }, { noteId: 't1', at: ct(14, '09:41') }] })
  })

  it('a time Q cannot read leaves a question about his reads to them; one with no read in it is refused plainly', async () => {
    const { text, extra } = await ask('what happened after I saw the triple top yesterday')
    expect(text).toBe('2 reads in your notes name Triple top.\nTimes are when you wrote them, Chicago time (CT).')
    expect(extra.reads).toEqual({ items: [{ noteId: 'r1', at: ct(17, '09:35') }, { noteId: 't1', at: ct(14, '09:41') }] })
    expect(extra.timeline).toBeUndefined()
    expect((await ask('what happened after breakfast yesterday')).text).toBe('I didn’t get “after breakfast”. Say it another way and I’ll look.')
  })

  it('trade questions keep going to Similar setups, lessons to Learn', () => {
    expect(readsAsked('have I seen this before?')).toBe(true)
    expect(readsAsked('pull up my notes about a 4H close above the 0.79')).toBe(true)
    expect(readsAsked('what happened last time the 4H closed above OTE?')).toBe(true)
    expect(readsAsked('have I traded this before?')).toBe(false)
    expect(readsAsked('have I seen this trade before?')).toBe(false)
    expect(readsAsked('explain a triple top, have I seen one before?')).toBe(false)
    // A read he tells Q pulls up the earlier ones; asking whether to take it does not.
    expect(readsAsked('I saw a triple top on the 15m and a 4H FVG below')).toBe(true)
    expect(readsAsked('I see a triple top on the 15m, should I go long?')).toBe(false)
    expect(readsAsked('what do you see?')).toBe(false)
  })

  it('a read he tells Q finds the earlier reads that name the same', async () => {
    const { text, extra } = await ask('I saw a triple top on the 15m and a 4H FVG below')
    expect(text).toBe('2 reads in your notes name 15m triple top, 4H FVG.\nTimes are when you wrote them, Chicago time (CT).')
    expect((extra.reads as { items: Array<{ noteId: string }> }).items.map((item) => item.noteId)).toEqual(['r1', 't1'])
    expect(h.asked).toEqual([])
  })
})

describe('a question about something else keeps its own answer', () => {
  beforeEach(() => {
    h.q.provider = 'off'
  })

  it('with a note open, or a market read in his last message, stats, behaviour, replay and news questions are not taken for "this"', async () => {
    const LANES: Array<[string, (answer: { text: string; extra: Record<string, unknown> }) => void]> = [
      ['Have I had a losing day this week?', ({ text }) => expect(text).toBe('No red day this week. You traded 1 day.')],
      ['When was the last time I got stopped out?', ({ text }) => expect(text).toBe('Your last loss, today’s 11:00 long: lost $23 in 5 minutes.')],
      ['Did I note my mood on red days?', ({ text }) => expect(text).toBe('Nothing tagged that lost money.')],
      ['pull up my session replay', ({ extra }) => expect(extra.research).toBe('replay')],
      ['What happened last time CPI came out?', ({ text }) => expect(text).toBe('No market snapshot is available. Check News for feed status.')]
    ]
    for (const [question, lane] of LANES) {
      expect(readsAsked(question), question).toBe(false)
      const own = await ask(question)
      lane(own)
      h.store = { ...h.store, noteBesideQ: 'r1' }
      const beside = await ask(question)
      h.store = { ...h.store, noteBesideQ: null }
      h.q.lines = [{ who: 'You', thread: 't', text: 'Triple top on the 15m with a 4H FVG below, 4H closed over the 79%.' }]
      const after = await ask(question)
      h.q.lines = []
      for (const answer of [beside, after]) {
        expect(answer.extra.reads, question).toBeUndefined()
        expect(answer.text, question).toBe(own.text)
      }
    }
  })

  it('"this" is the open note or his last message only when he points at something; a question that names nothing goes on', async () => {
    h.store = { ...h.store, noteBesideQ: 'r1' }
    expect((await ask('have I seen anything like this before?')).extra.reads).toBeDefined()
    expect((await ask('pull up my notes')).extra.reads).toBeUndefined()
  })

  it('a word of his habits in a question that names something in the market leaves it with his reads; a stop-out is about his trades', async () => {
    // "pass" and "my read" are words of the behaviour panel too.
    for (const question of ['Have I seen price pass through the 0.79 before?', 'find my read about the triple top']) {
      expect(readsAsked(question), question).toBe(true)
      expect((await ask(question)).extra.reads, question).toBeDefined()
    }
    expect(readsAsked('When was the last time I got stopped out at the London low?')).toBe(false)
    expect((await ask('When was the last time I got stopped out at the London low?')).text).toBe('None that you wrote down. No trade since Dec 17 names the London low.')
  })

  it('stats, the market brief and the replay library keep their questions, with a time in them or not', async () => {
    const [between, monday] = ['9:30–10:15 AM: once, today’s 9:44 long, +$41. One trade says nothing.', 'I don’t have Mon Dec 14. Your journal starts Dec 17.']
    for (const [question, said] of [['show me my stats between 9:30 and 10:15', between], ['show me the stats between 9:30 and 10:15', between], ['show me my stats for today', 'Today: 1 of 2 won, +$18.'], ['give me my mistakes from Monday', monday], ['give me the mistakes from Monday', monday]] as const) {
      expect(timelineAsked(question), question).toBe(false)
      const { text, extra } = await ask(question)
      expect(extra.timeline, question).toBeUndefined()
      expect(text, question).toBe(said)
    }
    // A daily rule replayed on his days stays with What if.
    for (const question of ['what happened between 9:30 and 10:15 if I stopped after 2 losses', 'simulate what happened between 9:30 and 10:15']) {
      expect(timelineAsked(question), question).toBe(false)
      expect((await ask(question)).extra.research, question).toBe('scenarios')
    }
    expect(timelineAsked('what happened in the market today')).toBe(false)
    expect((await ask('what happened in the market today')).text).toBe('No market snapshot is available. Check News for feed status.')
    for (const question of ['show me the session replay from yesterday', 'pull up the session replay from 9:30 to 10:15']) {
      expect(timelineAsked(question), question).toBe(false)
      expect((await ask(question)).extra.research, question).toBe('replay')
    }
    // The economic calendar is news; his Funded or Eval calendar is his results.
    for (const question of ['what is on the economic calendar', 'what’s on the calendar today']) expect((await ask(question)).text, question).toBe('No market snapshot is available. Check News for feed status.')
    for (const question of ['How much did I make on my Funded calendar this month?', 'how am I doing on my funded calendar', 'what is my win rate in my funded calendar?']) {
      expect(timelineAsked(question), question).toBe(false)
      expect((await ask(question)).text, question).toBe('Nothing in Funded yet. Every trade I have is on Eval.')
    }
    // His own words still ask for the timeline.
    expect(timelineAsked('Hey Q, give me what happened between the time of 9:30 and 10:15')).toBe(true)
    expect(timelineAsked('what did I write this morning')).toBe(true)
  })
})

describe('nothing he writes goes to a model', () => {
  it('a question that goes on to Ollama gets the journal and Memory as before, and no word of a note', async () => {
    h.store = { ...h.store, noteBesideQ: 'r1' }
    await ask('How should I think about the week ahead?')
    expect(h.asked).toHaveLength(1)
    expect(h.asked[0]!.context).not.toMatch(/triple|overnight high|London low|lecture/i)
  })
})
