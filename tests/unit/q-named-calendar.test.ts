/**
 * Asked about Eval or Funded by name, Q answers for that calendar and says so (docs/Q.md "Eval and
 * Funded"); asked about both, one line for each; asked about neither, both together, word for word
 * as before. A question about his Funded calendar is never one about the economic calendar. The
 * chat runs with the real journal, evidence and rules; no model is set up. Every trade is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  q: { draft: '', lane: 'ask', images: [] as string[], flow: '', lines: [] as unknown[], prefs: {} as Record<string, unknown>, facts: [], thread: 't', link: '' },
  replies: [] as Array<{ who: string; text: string }>,
  error: '',
  provider: 'off',
  contexts: [] as string[]
}))
vi.mock('../../src/renderer/src/q/memory', () => ({
  q: () => h.q,
  patch: (p: { warning?: string }) => {
    if (p.warning) h.error = p.warning
  },
  addLine: (who: string, text: string) => void h.replies.push({ who, text }),
  relevant: () => []
}))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => ({ notes: {} }), useStore: () => undefined, appNow: () => NOW }))
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {} }))
vi.mock('../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), registerFlusher: vi.fn(() => () => undefined), reportUnsavedFrom: vi.fn(), switchTab: vi.fn(async () => true), toast: vi.fn() }))
vi.mock('../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => false }))
vi.mock('../../src/renderer/src/q/capture/log', () => ({}))
vi.mock('../../src/renderer/src/news/useBias', () => ({}))
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => [] }))
vi.mock('../../src/renderer/src/q/research/data', () => ({ getSeries: async () => undefined }))
vi.mock('../../src/renderer/src/q/QProvider', () => ({
  getStatus: async () => ({ provider: h.provider, model: h.provider }),
  ask: async (_question: string, context: string) => {
    h.contexts.push(context)
    return { text: 'From the model.', annotations: [] }
  }
}))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })

import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Entry, EntryData } from '@shared/trades/types'
import { asksBrief } from '../../src/renderer/src/q/lanes'
import { calendarSaid, calendarsNamed, withoutCalendar } from '../../src/renderer/src/q/namedCalendar'
import { clearTrades, setTrades } from '../../src/renderer/src/trades/store'
import { filed, trade } from './trades/fixtures'

const { send } = await vi.importActual<{ send: () => Promise<void> }>('../../src/renderer/src/q/coach')
const { getEvidence } = await vi.importActual<{ getEvidence: (query: string) => { answer: string; context: string; count: number } }>('../../src/renderer/src/q/insights/evidence')

/** Friday 27 November 2026, 3 PM in Chicago. */
const NOW = Date.parse('2026-11-27T15:00:00-06:00')
const DAY = '2026-11-27'
const NO_NEWS = 'No market snapshot is available. Check News for feed status.'
/** An MES long his file brought at `clock` (Chicago), in the calendar the patch names. */
const at = (id: string, clock: string, cents: number, patch: Partial<EntryData> = {}): Entry => {
  const [hours, minutes] = clock.split(':').map(Number) as [number, number]
  return filed(trade(id, cents / 100, cents, { day: DAY, entryMin: hours * 60 + minutes, exitMin: hours * 60 + minutes + 5, instrument: 'MES', direction: 'long', imported: null, ...patch }), CT)
}
const seed = (...entries: Entry[]): void => setTrades({ loaded: true, config: defaultJournalConfig(CT, NOW), entries: Object.fromEntries(entries.map((entry) => [entry.id, entry])) })
async function ask(question: string): Promise<string> {
  h.q.draft = question
  h.error = ''
  await send()
  expect(h.error).toBe('')
  return h.replies.findLast((line) => line.who === 'Q')!.text
}

beforeEach(() => {
  clearTrades()
  h.replies = []
  h.contexts = []
  h.provider = 'off'
  h.q.prefs = {}
  // Eval +$200 and −$100, Funded +$500.
  seed(at('e1', '9:35', 20_000), at('e2', '10:05', -10_000), at('f1', '9:50', 50_000, { book: 'funded' }))
})

describe('which calendar his words name', () => {
  it('a question: on, in or my Eval or Funded, a calendar or an account; getting funded is no calendar', () => {
    for (const text of ['What is my win rate on Funded?', 'how did i do in funded this week', 'my funded win rate', 'show my Funded calendar', 'how are my funded accounts doing', 'stats for the funded account', 'funded trades this month']) expect(calendarsNamed(text), text).toEqual(['funded'])
    for (const text of ['how much did I make on eval this week?', 'my evals', 'my evaluation accounts', 'eval calendar stats']) expect(calendarsNamed(text), text).toEqual(['eval'])
    for (const text of ['compare my eval and funded calendars', 'eval vs funded', 'my win rate on funded and on eval', 'funded or my eval, which is better']) expect(calendarsNamed(text), text).toEqual(['eval', 'funded'])
    for (const text of ['What is my win rate?', 'I want to get funded', 'when I’m funded, how much should I risk', "once i'm funded", 'I got funded today', 'evaluate my last trade', 'i am unfunded', '']) expect(calendarsNamed(text), text).toEqual([])
  })

  it('a trade he logs: the one he says, wherever in his words; both, or neither, is none', () => {
    for (const text of ['Long MES at 8:36 on my funded, swept the London low', 'long mes 8:36 funded', 'funded long mes 8:36, swept the low', 'took it on the funded account']) expect(calendarSaid(text), text).toBe('funded')
    for (const text of ['long mes 8:36 on my eval', 'eval: short MES 9:10', 'on my evaluation, long MES']) expect(calendarSaid(text), text).toBe('eval')
    for (const text of ['long mes 8:36', 'long MES on my eval and my funded', 'long MES 8:36, one more like this gets me funded', 'long MES, still not funded', "short MES, can't wait to be funded", 'evaluated the 15m, long MES']) expect(calendarSaid(text), text).toBeNull()
  })

  it('the question without the calendar’s name keeps everything else of it', () => {
    expect(withoutCalendar('How much did I make on my Funded calendar this month?')).toBe('How much did I make this month?')
    expect(withoutCalendar('What is my win rate on Funded?')).toBe('What is my win rate?')
    expect(withoutCalendar('compare my eval and funded calendars this week')).toBe('compare this week')
  })
})

describe('the news brief', () => {
  it('the economic calendar is news; his own calendar is not', () => {
    for (const text of ['what is on the economic calendar', 'what’s on the calendar today', 'the news calendar', 'macro calendar this week', 'any news on my trades?', 'when is CPI', 'upcoming releases']) expect(asksBrief(text), text).toBe(true)
    for (const text of ['How much did I make on my Funded calendar this month?', 'how am I doing on my funded calendar', 'what is my win rate in my funded calendar?', 'show my trades on the calendar', 'how much was made on the calendar', 'eval calendar results']) expect(asksBrief(text), text).toBe(false)
  })
})

describe('Q answers for the calendar he names', () => {
  it('Funded, or Eval, alone and under its name; with neither named, both together as before', async () => {
    const funded = await ask('How much did I make on my Funded calendar this month?')
    expect(funded).toMatch(/^Funded · This month · 1 trade · 1W 0L 0 flat · \+\$500 net/)
    expect(await ask('What is my win rate on Funded?')).toMatch(/^Funded · All time · 1 trade · .*You won 1 of 1 trades with results/)
    expect(await ask('how much did I make on eval this week?')).toMatch(/^Eval · This week · 2 trades · 1W 1L 0 flat · \+\$100 net/)
    expect(await ask('how am I doing on my funded calendar')).toMatch(/^Funded · /)
    expect(await ask('show my trades on the calendar')).not.toBe(NO_NEWS)
    expect(await ask('what is on the economic calendar')).toBe(NO_NEWS)
    expect(await ask('What is my win rate?')).toMatch(/^All time · 3 trades · 2W 1L 0 flat · \+\$600 net/)
    // No rate from one calendar's few trades either.
    expect(await ask('What is my win rate on Funded?')).toContain('not enough yet: 1 of 30')
  })

  it('both named: a line for each, never the two added together', async () => {
    const both = await ask('compare my eval and funded calendars')
    expect(both.split('\n').map((line) => line.split(' · ').slice(0, 3).join(' · '))).toEqual(['Eval · All time · 2 trades', 'Funded · All time · 1 trade'])
    expect(both).not.toContain('3 trades')
    expect(both).not.toContain('+$600')
  })

  it('a time of day, a replayed rule, a pattern and a habit are of that calendar too', async () => {
    expect(await ask('How much did I make before 9:45 AM on my eval?')).toMatch(/^Eval · All time · Entries before 09:45 CT [\s\S]*\+\$200 net on 1 of 1/)
    // Two losses in a row in each calendar the day before: only that calendar's days are replayed.
    const day = '2026-11-25'
    seed(
      at('e1', '9:35', -10_000, { day }), at('e2', '10:05', -10_000, { day }), at('e3', '10:30', 30_000, { day }),
      at('f1', '9:40', -20_000, { day, book: 'funded' }), at('f2', '10:10', -20_000, { day, book: 'funded' }), at('f3', '10:45', -70_000, { day, book: 'funded' })
    )
    const rule = await ask('What if I stopped after two losses on my funded account?')
    expect(rule).toMatch(/^Funded · All time · Stop after 2 consecutive losses each day/)
    expect(rule).toContain('Actual −$1,100 → replay −$400')
    expect(await ask('What if I stopped after two losses on eval?')).toContain('Actual +$100 → replay −$200')
    expect(await ask('What if I only traded between 9:30 and 10:00 on my funded?')).toMatch(/^Funded · Only entries/)
    expect(await ask('Do I trade better long or short on funded?')).toMatch(/^Funded · /)
    expect(await ask('How often do I revenge trade on my funded account?')).toMatch(/^Funded · Revenge trading/)
  })

  it('with no trade in that calendar, it says so of that calendar', async () => {
    seed(at('e1', '9:35', 20_000))
    expect(await ask('What is my win rate on Funded?')).toMatch(/^Funded · I don’t see any trades with results yet/)
  })

  it('a model on this PC is given that calendar’s trades, under its name', async () => {
    h.provider = 'ollama'
    await ask('What stands out in my results on Funded?')
    const { journal } = JSON.parse(h.contexts[0]!) as { journal: string }
    expect(journal).toContain('Only his Funded calendar.')
    expect(journal).toContain('+$500')
    expect(journal).not.toContain('+$600')
    // Nothing named: as before.
    expect(getEvidence('What stands out in my results?').context).toContain('+$600')
    expect(getEvidence('What stands out in my results?').context).not.toContain('Only his')
    expect(getEvidence('').count).toBe(3)
  })
})
