/**
 * Asked about Eval or Funded by name, Q answers for that calendar and says so (docs/Q.md "Eval and
 * Funded"); asked about both, one line for each; asked about neither, every trade of both once, and
 * the dollars of the calendar showing by its name. With one calendar traded, nothing is named. A question about his Funded calendar is never one about the economic calendar. The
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
import { withBook } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Book, Entry, EntryData, Leg } from '@shared/trades/types'
import { asksBrief } from '../../src/renderer/src/q/lanes'
import { calendarSaid, calendarsNamed, withoutCalendar } from '../../src/renderer/src/q/namedCalendar'
import { clearTrades, getTrades, setTrades } from '../../src/renderer/src/trades/store'
import { filed, trade } from './trades/fixtures'
import { leg } from './trades/harness'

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
/** The calendar showing in Trades. */
const show = (book: Book): void => setTrades({ config: { ...getTrades().config, ui: withBook(getTrades().config.ui, book) } })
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
  it('Funded, or Eval, alone and under its name; with neither named, both counted together and the dollars of the one showing', async () => {
    const funded = await ask('How much did I make on my Funded calendar this month?')
    expect(funded).toMatch(/^Trades on Funded this month: once, today’s 9:50 long, \+\$500\./)
    expect(await ask('What is my win rate on Funded?')).toMatch(/^On Funded: 1 of 1 won: today’s 9:50 long, \+\$500\./)
    expect(await ask('how much did I make on eval this week?')).toMatch(/^Trades on Eval this week: \+\$100, 1 of 2 won\./)
    expect(await ask('how am I doing on my funded calendar')).toMatch(/^On Funded: /)
    expect(await ask('show my trades on the calendar')).not.toBe(NO_NEWS)
    expect(await ask('what is on the economic calendar')).toBe(NO_NEWS)
    expect(await ask('What is my win rate?')).toBe('2 of 3 won, +$100 in Eval on 2. No rate yet. Only 3 so far.')
    show('funded')
    expect(await ask('What is my win rate?')).toBe('2 of 3 won, +$500 in Funded on 1. No rate yet. Only 3 so far.')
    show('eval')
    // No rate from one calendar's few trades either.
    expect(await ask('What is my win rate on Funded?')).toMatch(/One trade says nothing\.$/)
    expect(await ask('What is my win rate on Funded?')).not.toContain('%')
  })

  it('both named: a line for each, never the two added together', async () => {
    const both = await ask('compare my eval and funded calendars')
    expect(both.split('\n')).toEqual([expect.stringMatching(/^On Eval: 1 of 2 won, \+\$100\./), expect.stringMatching(/^On Funded: .*\+\$500\./)])
    expect(both).not.toMatch(/of 3|3 trades/)
    expect(both).not.toContain('+$600')
  })

  it('a time of day, a replayed rule, a pattern and a habit are of that calendar too', async () => {
    expect(await ask('How much did I make before 9:45 AM on my eval?')).toMatch(/^Trades before 9:45 AM on Eval: once, today’s 9:35 long, \+\$200\./)
    // Two losses in a row in each calendar the day before: only that calendar's days are replayed.
    const day = '2026-11-25'
    seed(
      at('e1', '9:35', -10_000, { day }), at('e2', '10:05', -10_000, { day }), at('e3', '10:30', 30_000, { day }),
      at('f1', '9:40', -20_000, { day, book: 'funded' }), at('f2', '10:10', -20_000, { day, book: 'funded' }), at('f3', '10:45', -70_000, { day, book: 'funded' })
    )
    const rule = await ask('What if I stopped after two losses on my funded account?')
    // −$1,100 as it was, −$400 with the rule; on Eval +$100, and −$200 with it.
    expect(rule).toMatch(/^On Funded: stopping after 2 losses in a row: \$700 better over 1 day, 1 trade skipped\./)
    expect(await ask('What if I stopped after two losses on eval?')).toMatch(/^On Eval: stopping after 2 losses in a row: \$300 worse over 1 day, 1 trade skipped\./)
    expect(await ask('What if I only traded between 9:30 and 10:00 on my funded?')).toMatch(/^On Funded: only 9:30–10 AM: \$900 better over 1 day, 2 trades skipped\./)
    expect(await ask('Do I trade better long or short on funded?')).toMatch(/^On Funded: Longs: 0 of 3 won, −\u2060\$1,100\. Shorts: none\./)
    expect(await ask('How often do I revenge trade on my funded account?')).toBe('On Funded: none of your 3 trades is marked Revenge trade.')
  })

  it('with no trade in that calendar, it says so of that calendar', async () => {
    seed(at('e1', '9:35', 20_000))
    expect(await ask('What is my win rate on Funded?')).toBe('Nothing in Funded yet. Every trade I have is on Eval.')
  })

  it('a model on this PC is given that calendar’s trades, under its name', async () => {
    h.provider = 'ollama'
    // Open talk is all that goes to a model: his figures Q tells itself.
    await ask('How should I think about my results on Funded?')
    const { journal } = JSON.parse(h.contexts[0]!) as { journal: string }
    expect(journal).toContain('Only his Funded calendar.')
    expect(journal).toContain('+$500')
    expect(journal).not.toContain('+$600')
    // Nothing named: every trade of both, the dollars of one by its name, and never the two added.
    expect(getEvidence('What stands out in my results?').context).toContain('3 trades · 2 W 1 L · +$100 net in Eval on 2')
    expect(getEvidence('What stands out in my results?').context).not.toContain('+$600')
    expect(getEvidence('What stands out in my results?').context).not.toContain('Only his')
    expect(getEvidence('').count).toBe(3)
  })
})

describe('one decision counts once, on however many accounts and in whichever calendars it was', () => {
  const DAYS = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '16', '17'].map((day) => `2026-11-${day}`)
  const part = (accountId: string, cents: number, contracts: number, patch: Partial<Leg> = {}): Leg => ({ ...leg(`${accountId}-leg`, accountId, { netCents: cents, netFrom: 'file', feesCents: 0, feesFrom: 'file' }), contracts, ...patch })
  /** 16 trades over 12 days, 12 won: +$100 or −$90 on the eval, half of it on the funded account. `stamp`: how much later its copy opened. */
  const sixteen = (made: (id: string, clock: string, day: string, won: boolean) => Entry[]): Entry[] =>
    Array.from({ length: 16 }, (_, i) => made(String(i).padStart(2, '0'), i < 12 ? '8:40' : '9:20', DAYS[i % 12]!, i % 4 !== 0)).flat()
  const on = (entry: Entry, account: string, later: number): Entry => ({
    ...entry,
    data: { ...entry.data, imported: { ...entry.data.imported!, tIn: entry.data.imported!.tIn + later, tOut: entry.data.imported!.tOut! + later, trades: [{ account, key: `${account}|${entry.id}` }] } }
  })
  const evalOnly = (id: string, clock: string, day: string, won: boolean): Entry => on(at(`e${id}`, clock, 0, { day, legs: [part('e1', won ? 10_000 : -9_000, 2)] }), 'EVAL-1', 0)
  const fundedOnly = (id: string, clock: string, day: string, won: boolean): Entry => on(at(`f${id}`, clock, 0, { day, book: 'funded', legs: [part('pa', won ? 5_000 : -4_500, 1)] }), 'PA-1', 700)
  const inBoth = (id: string, clock: string, day: string, won: boolean): Entry => {
    const one = evalOnly(id, clock, day, won)
    return { ...one, data: { ...one.data, legs: [...one.data.legs, part('pa', won ? 5_000 : -4_500, 1, { book: 'funded' })] } }
  }
  const answers = async (): Promise<string[]> => [await ask('What is my win rate?'), await ask('What if I stopped after one loss?'), await ask('What stands out in my results?')]

  it('the same count, the same rate line and the same What if, with the Funded copies and without', async () => {
    seed(...sixteen((...one) => [evalOnly(...one)]))
    const [rate, whatIf] = await answers()
    expect(rate).toBe('12 of 16 won, +$840. No rate yet. Only 16 so far.')
    expect(whatIf).toMatch(/^Stopping after the first loss: \$90 better over 12 days, 1 trade skipped\./)
    expect(whatIf).not.toContain('left out')

    for (const copies of [
      // Kept twice: the file was dropped on each calendar.
      sixteen((...one) => [evalOnly(...one), fundedOnly(...one)]),
      // One trade that stands in both.
      sixteen((...one) => [inBoth(...one)])
    ]) {
      seed(...copies)
      const both = await answers()
      // Only the words that say whose dollars they are come with the second calendar.
      expect(both[0]!.replace(' in Eval', '')).toBe(rate)
      expect(both[1]!.replace(' in Eval', '')).toBe(whatIf)
      expect(both[1]).toContain('better in Eval over')
      expect(both.join('\n')).not.toMatch(/32 trades|32 of|24 of|of 32/)
      // With Funded showing: the same decisions, that account's dollars.
      show('funded')
      const funded = await answers()
      expect(funded[0]).toBe('12 of 16 won, +$420 in Funded. No rate yet. Only 16 so far.')
      expect(funded[1]).toMatch(/^Stopping after the first loss: \$45 better in Funded over 12 days, 1 trade skipped\./)
    }
  })

  it('two trades a minute apart on both calendars stay two, each with its own copy; one on Funded alone is one more', async () => {
    const day = DAYS[0]!
    seed(
      evalOnly('1', '8:40', day, true), fundedOnly('1', '8:40', day, true),
      evalOnly('2', '8:41', day, false), fundedOnly('2', '8:41', day, false),
      fundedOnly('3', '10:00', day, true)
    )
    expect(getEvidence('').count).toBe(3)
  })
})
