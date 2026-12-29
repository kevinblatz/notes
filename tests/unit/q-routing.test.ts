import { beforeEach, expect, it, vi } from 'vitest'
import { reportEvidence } from '../../src/renderer/src/q/insights/model'
import { NOTES_ANSWER, NOTES_AROUND_HEADER } from '@shared/trades/quotedNotes'
import { at, chicago, journalFrom, ofMade } from './ask-made'
import { on, took } from './findings-made'
import { entry } from './trades/fixtures'

const state = vi.hoisted(() => ({
  provider: 'off',
  draft: '',
  lane: 'ask',
  images: [],
  flow: '',
  lines: [],
  prefs: {},
  facts: [] as Array<{ id: string; kind: string; text: string; at: number }>,
  /** What Q's chat keeps of its answer. */
  reply: '',
  /** What Q shows of its answer without keeping it (memory.ts `Line.shown`), if anything. */
  shown: '',
  error: '',
  /** What reached a model, if anything did. */
  asked: [] as string[]
}))
vi.mock('../../src/renderer/src/q/memory', () => ({
  q: () => state,
  patch: (p: { warning?: string }) => {
    if (p.warning) state.error = p.warning
  },
  addLine: (speaker: string, text: string, extra?: { shown?: string }) => {
    if (speaker === 'Q') {
      state.reply = text
      state.shown = extra?.shown ?? ''
    }
  },
  /** The box he sent is empty at once: words that were not sent come back into it, and Q says why. */
  putBack: (box: { draft: string }, warning: string) => {
    state.draft = box.draft
    state.error = warning
  },
  relevant: (facts: Array<{ kind: string; text: string }>) => facts.map((fact) => fact.kind + ' · ' + fact.text)
}))
vi.mock('../../src/renderer/src/q/insights/evidence', () => ({
  getEvidence: (text: string) => ({ ...reportEvidence(journal, text), journal, each: () => [{ name: '', journal, entries }], loaded: true, error: null })
}))
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => false }))
vi.mock('../../src/renderer/src/q/capture/log', () => ({}))
vi.mock('../../src/renderer/src/state/store', () => ({ appNow: () => NOW, getState: () => ({ notes: {} }), useStore: () => undefined }))
vi.mock('../../src/renderer/src/news/useBias', () => ({}))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => {} }))
vi.mock('../../src/renderer/src/trades/store', () => ({ getTrades: () => ({ loaded: true, config }) }))
/** What the answers are made from (q/ask/now.ts): the entries below, in place of the window's stores. */
vi.mock('../../src/renderer/src/q/ask/now', () => ({ ofNow: (_book: unknown, asked: string, before?: string) => ofMade(entries, { now: NOW, config, facts: state.facts as never, asked, before }) }))
vi.mock('../../src/renderer/src/q/QProvider', () => ({
  getStatus: async () => ({ provider: state.provider, model: state.provider }),
  ask: async (question: string) => {
    state.asked.push(question)
    return { text: 'From the model.', annotations: [] }
  }
}))
const { intent, send } = await vi.importActual<{
  intent: (text: string, lane: string) => { lane: string; body: string }
  send: () => Promise<void>
}>('../../src/renderer/src/q/coach')

const today = '2026-12-11'
const NOW = at(today, '14:00')
/** Three on each of two markets: $100 lost, $100 lost, then $500 made on NQ today and lost on MES the day before. */
const entries = [
  ...(['MES', 'NQ'] as const).flatMap((symbol) =>
    [540, 550, 560].map((minute) =>
      took(`${symbol}-${minute}`, symbol === 'NQ' ? today : '2026-12-10', minute, [on('x', minute === 560 ? (symbol === 'MES' ? -50000 : 50000) : -10000, { feesCents: symbol === 'NQ' ? 100 : 300 })], { held: 1, instrument: symbol, contract: `${symbol}Z6` })
    )
  ),
  // A day he only told Q about: nobody knows the order of it.
  entry('told', { day: '2026-12-09', entryMin: 555, instrument: 'MES', direction: 'long', legs: [on('x', -2000, { netFrom: 'typed' })], said: { at: at('2026-12-09', '10:00'), via: 'typed' } })
]
const config = chicago()
const journal = journalFrom(entries, config, NOW)
beforeEach(() => {
  state.provider = 'off'
  state.asked = []
})
it('keeps local stats out of a configured cloud provider when sharing is disabled', async () => {
  state.provider = 'openai'
  expect(await query('What is my win rate on MES?')).toContain('0 of 3')
  expect(await query('What if I stopped after two losses?')).toContain('$500 better over 1 day')
})
async function query(text: string) {
  state.draft = text
  state.reply = state.error = ''
  await send()
  expect(state.error).toBe('')
  return state.reply
}
it('keeps signs and decimal points in logged results', () => {
  for (const body of ['-2R, I chased', '-$500 MES', '.5R', '-.25R']) {
    expect(intent('Log trade ' + body, 'ask')).toEqual({ lane: 'log', body })
    expect(intent('Log ' + body, 'ask')).toEqual({ lane: 'log', body })
  }
})
it('routes questions out of automatic follow-up', () => {
  for (const verb of ['explain', 'describe', 'analyze', 'analyse', 'review'])
    expect(intent(verb + ' the setup', 'followup').lane).toBe('ask')
})
it('asks about what was are questions; only "remember" and a statement is something to keep', async () => {
  for (const text of [
    'remember when i shorted the pdh?',
    'Remember when I shorted the high',
    'remember the time i overtraded',
    'remember that time I got stopped twice',
    'remember that trade on Tuesday',
    'Remember that trade',
    'remember how I did last Friday',
    'Remember, how did I do on Tuesday?',
    'hey q, remember what happened at the open?',
    'do you remember when I took the MES short'
  ]) {
    expect(intent(text, 'ask'), text).toEqual({ lane: 'ask', body: text })
    // Asked while Q waits for more on a trade, it is not written onto that trade.
    expect(intent(text, 'followup').lane, text).toBe('ask')
  }
  for (const [text, body] of [
    ['remember that I wait for a retest', 'I wait for a retest'],
    ['Remember, no trades in the first five minutes', 'no trades in the first five minutes'],
    ['remember to size down after two losses', 'to size down after two losses'],
    ['remember when in doubt stay out', 'when in doubt stay out'],
    ['remember when price runs the high wait for the close', 'when price runs the high wait for the close'],
    ['remember the time is always Chicago', 'the time is always Chicago'],
    ['remember my plan is one trade a day', 'my plan is one trade a day'],
    ['please remember that time spent waiting is free', 'time spent waiting is free']
  ] as const)
    expect(intent(text, 'ask'), text).toEqual({ lane: 'remember', body })
  // He chose "Remember a rule": it is one, however it reads.
  expect(intent('when I doubted it, was it a trade?', 'remember')).toEqual({ lane: 'remember', body: 'when I doubted it, was it a trade?' })
})
it('answers "remember when" from his trades, never by reciting his rules', async () => {
  state.facts = [{ id: 'a', kind: 'Rule', text: 'MES only after nine', at: 0 }]
  expect(await query('remember when I traded MES?')).toContain('MES trades: 0 of 3 won')
  expect(await query('Remember, how did I do on MES?')).not.toContain('From your saved memory')
  expect(await query('what do you remember?')).toBe('From your saved memory\n\nRule · MES only after nine')
  state.facts = []
})
it('reads personal numbers before teaching general definitions', async () => {
  expect(await query('What is my win rate on MES?')).toContain('0 of 3')
  expect(await query('My win rate')).toContain('1 of 6 won')
  expect(await query('My win rate')).toContain('No rate yet. Only 6 so far.')
  expect(await query('My win rate')).not.toMatch(/\d%/)
  // Nothing is written on them, so there is no setup to lead: said so, and never one picked out.
  expect(await query('What are my best setups?')).toBe('You wrote no setup on these trades, so there’s nothing to pick from.')
  expect(await query('Teach me about win rate')).toBe('How many of your trades won, out of all that won or lost. Breakevens are named beside it.')
})
it('keeps a question about his own calendar away from the news, and the economic calendar with it', async () => {
  const news = 'No market snapshot is available. Check News for feed status.'
  for (const question of ['How much did I make on my Funded calendar this month?', 'how am I doing on my funded calendar', 'what is my win rate in my funded calendar?', 'show my trades on the calendar']) expect(await query(question), question).not.toBe(news)
  for (const question of ['what is on the economic calendar', 'what’s on the calendar today']) expect(await query(question), question).toBe(news)
})
it('uses only the requested symbol for fee totals', async () => {
  expect(await query('How much did I pay in fees for NQ?')).toContain('−\u2060$3 in fees on 3 of 3')
  expect(await query('How much did I pay in fees for MNQ?')).toBe('No MNQ trades since Dec 9.')
})
it('injects no second replay that includes the unfinished day or omits grouped days', async () => {
  const text = 'What if I stopped after two losses?'
  // Today is not over, and nobody knows the order of the day he only told: one day is left.
  expect(await query(text)).toBe('Stopping after 2 losses in a row: $500 better over 1 day, 1 trade skipped. I left out 1 day I can’t put in order. Only 1 day, so it says little.')
  expect(reportEvidence(journal, text).context).not.toContain('Stopping after two losses')
})
it.each([
  ['stopped at noon', 'Without the ones after 12 PM: '],
  ['only took longs', 'Only longs: '],
  ['stopped after $100 in losses', 'Stopping once down $100: $600 better over 1 day, 2 trades skipped.'],
  ['set my drawdown limit to 2%', 'I can’t run that one.'],
  ['stopped after 2 losses after noon', 'I can only run “']
])('does not substitute a default replay for %s', async (rule, said) => {
  const answer = await query('What if I ' + rule + '?')
  expect(answer.startsWith(said), answer).toBe(true)
  // The rule Q would fall back on is never the one it answers.
  expect(answer).not.toContain('after 2 losses in a row: ')
})
it('declines a symbol-filtered replay', async () => {
  expect(await query('What if I stopped after two losses on NQ?')).toMatch(/^I can only run “[^”]+” on whole days, with every trade in them\. Ask it without the rest\.$/)
})

it('keeps Chicago entry-time questions local and uses only their matching trades', async () => {
  state.provider = 'ollama'
  expect(await query('What was my win rate on MES between 9:10 AM and 9:20 AM CT?')).toContain('0 of 1')
  expect(await query('How much did I pay in fees on NQ before 9:15 AM CT?')).toContain('−\u2060$2 in fees on 2 of 2')
  const absent = await query('How did my MNQ longs after a sweep perform before 10 AM Chicago time?')
  expect(absent).toBe('None that you wrote down. No trade since Dec 9 names a sweep.')
  expect(absent).not.toContain('$')
})

it('his notes around a trade, put in a draft for him, never go to a cloud model; a model on this PC may read them', async () => {
  const { NOTES_AROUND_HEADER } = await import('../../src/renderer/src/q/notes/around')
  // As he may leave it after editing the draft: the block with no clock left in it.
  const draft = 'Anything to work on in this setup?\n' + NOTES_AROUND_HEADER + '\nbefore entry: drew the range from the overnight high to the London low'
  state.provider = 'openai'
  state.draft = draft
  state.reply = state.error = ''
  await send()
  expect(state.asked).toEqual([])
  expect(state.error).toContain('Your notes around this trade stay on this PC')
  state.provider = 'ollama'
  state.draft = draft
  state.reply = state.error = ''
  await send()
  expect(state.error).toBe('')
  expect(state.asked).toHaveLength(1)
  // Its answer may repeat their words: shown, and Q's chat keeps only that it answered.
  expect(state.shown).toBe('From the model.')
  expect(state.reply).toBe(NOTES_ANSWER)
})
it('his own words with his notes go on like any message he types: the times in his notes are no time filter, and the model on this PC answers', async () => {
  const notes = [NOTES_AROUND_HEADER, '8:28 AM CT, before entry: Asia swept the highs, 15m FVG below.', '8:38 AM CT, in the trade: Holding above the FVG.', '8:43 AM CT, after exit: Out at the target.']
  state.provider = 'ollama'
  for (const draft of ['Talk me through this one, be blunt.\n' + notes.join('\n'), 'Talk me through this one, be blunt.\n' + notes.slice(0, 2).join('\n'), notes.join('\n')]) {
    state.asked = []
    state.draft = draft
    state.reply = state.shown = state.error = ''
    await send()
    expect(state.error).toBe('')
    expect(state.asked).toEqual([draft])
    expect(state.shown).toBe('From the model.')
    expect(state.reply).toBe(NOTES_ANSWER)
  }
  // His own words still ask for his stats by time, and get them here.
  state.draft = 'What was my win rate on MES between 9:10 AM and 9:20 AM CT?\n' + notes.join('\n')
  state.asked = []
  state.reply = state.shown = state.error = ''
  await send()
  expect(state.asked).toEqual([])
  expect(state.reply).toContain('0 of 1')
})
it('a follow-up that starts with his notes around the trade stays words for the trade, even when a line of them ends with a question', async () => {
  const { NOTES_AROUND_HEADER } = await import('../../src/renderer/src/q/notes/around')
  const block = NOTES_AROUND_HEADER + '\n9:44 AM CT, in the trade: Holding, stop below the low. Is this the top?'
  expect(intent(block, 'followup')).toEqual({ lane: 'followup', body: block })
  expect(intent('Is this the top?', 'followup').lane).toBe('ask')
})
