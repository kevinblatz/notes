import { beforeEach, expect, it, vi } from 'vitest'
import { indexJournal, reportEvidence, type Observation } from '../../src/renderer/src/q/insights/model'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { NOTES_ANSWER, NOTES_AROUND_HEADER } from '@shared/trades/quotedNotes'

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
  getEvidence: (text: string) => ({ ...reportEvidence(journal, text), journal, each: () => [{ name: '', journal, entries: [] }], loaded: true, error: null })
}))
vi.mock('../../src/renderer/src/q/voice/VoicePicker', () => ({ stopSpeaking: () => {}, isSpeechEnabled: () => false }))
vi.mock('../../src/renderer/src/q/capture/log', () => ({}))
vi.mock('../../src/renderer/src/state/store', () => ({}))
vi.mock('../../src/renderer/src/news/useBias', () => ({}))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => {} }))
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
const journal = indexJournal([], defaultJournalConfig('America/Chicago', 0), today)
journal.runs.add('2026-12-09')
for (const [symbol, day] of [
  ['NQ', today],
  ['MES', '2026-12-10']
] as const) {
  for (const minute of [540, 550, 560]) {
    const net = minute === 560 ? (symbol === 'MES' ? -50000 : 50000) : -10000
    const row: Observation = {
      id: day + minute,
      day,
      title: symbol,
      minute,
      start: minute * 60000,
      end: (minute + 1) * 60000,
      outcome: net < 0 ? 'loss' : 'win',
      net,
      gross: null,
      r: null,
      accounts: 1,
      fees: symbol === 'NQ' ? 100 : 300,
      cues: [symbol],
      tags: [],
      rules: [],
      framed: [],
      setups: [],
      mistakes: [],
      fromFile: true
    }
    journal.rows.push(row)
  }
}
journal.rows.sort((a, b) => b.day.localeCompare(a.day) || b.minute! - a.minute!)
beforeEach(() => {
  state.provider = 'off'
  state.asked = []
})
it('keeps local stats out of a configured cloud provider when sharing is disabled', async () => {
  state.provider = 'openai'
  expect(await query('What is my win rate on MES?')).toContain('0 of 3')
  expect(await query('What if I stopped after two losses?')).toContain('+$500 across')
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
    ['remember that I wait for the retest', 'I wait for the retest'],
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
  expect(await query('remember when I traded MES?')).toContain('MES · 3 trades')
  expect(await query('Remember, how did I do on MES?')).not.toContain('From your saved memory')
  expect(await query('what do you remember?')).toBe('From your saved memory\n\nRule · MES only after nine')
  state.facts = []
})
it('reads personal numbers before teaching general definitions', async () => {
  expect(await query('What is my win rate on MES?')).toContain('0 of 3')
  expect(await query('My win rate')).toContain('You won 1 of 6 trades with results')
  expect(await query('My win rate')).toContain('Win rate: not enough yet: 6 of 30.')
  expect(await query('My win rate')).not.toMatch(/\d%/)
  expect(await query('What are my best setups?')).toContain('same tag')
  expect(await query('Teach me about win rate')).toContain('Open the topic')
})
it('keeps a question about his own calendar away from the news, and the economic calendar with it', async () => {
  const news = 'No market snapshot is available. Check News for feed status.'
  for (const question of ['How much did I make on my Funded calendar this month?', 'how am I doing on my funded calendar', 'what is my win rate in my funded calendar?', 'show my trades on the calendar']) expect(await query(question), question).not.toBe(news)
  for (const question of ['what is on the economic calendar', 'what’s on the calendar today']) expect(await query(question), question).toBe(news)
})
it('uses only the requested symbol for fee totals', async () => {
  expect(await query('How much did I pay in fees for NQ?')).toContain('−\u2060$3 in fees on 3 of 3')
  expect(await query('How much did I pay in fees for MNQ?')).toContain('didn’t find')
})
it('injects no second replay that includes the unfinished day or omits grouped days', async () => {
  const text = 'What if I stopped after two losses?'
  expect(await query(text)).toContain('+$500 across 1 eligible day (2 excluded)')
  expect(reportEvidence(journal, text).context).not.toContain('Stopping after two losses')
})
it.each([
  'stopped at noon',
  'only took longs',
  'stopped after $100 in losses',
  'set my drawdown limit to 2%',
  'stopped after 2 losses after noon'
])('does not substitute a default replay for %s', async (rule) => {
  expect(await query('What if I ' + rule + '?')).toContain('Which daily rule')
})
it('declines a symbol-filtered replay', async () => {
  expect(await query('What if I stopped after two losses on NQ?')).toContain('without those filters')
})

it('keeps Chicago entry-time questions local and uses only their matching trades', async () => {
  state.provider = 'ollama'
  expect(await query('What was my win rate on MES between 9:10 AM and 9:20 AM CT?')).toContain('0 of 1')
  expect(await query('How much did I pay in fees on NQ before 9:15 AM CT?')).toContain('−\u2060$2 in fees on 2 of 2')
  const absent = await query('How did my MNQ longs after a sweep perform before 10 AM Chicago time?')
  expect(absent).toContain('didn’t find')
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
