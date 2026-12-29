/**
 * Three weeks of his notes (tells-made.ts), asked about as he talks: 43 questions through Q's own chat, each answer
 * held to the counts worked out by hand there, and to what must never be in it. Nobody's words or trades.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Answer } from '../../src/renderer/src/q/ask/types'
import type { Entry } from '@shared/trades/types'
import type { Note } from '@shared/types'
import { chicago } from './ask-made'
import { on, took } from './findings-made'
import { JOURNAL, noteOf, NOTES, NOW, OFF } from './tells-made'
import { account, entry } from './trades/fixtures'

vi.stubGlobal('window', { tn: {} })
vi.mock('../../src/renderer/src/lib/spelling', async () => ({ loadSpelling: async () => (await vi.importActual<typeof import('./ask-made')>('./ask-made')).speller }))
vi.spyOn(Date, 'now').mockReturnValue(NOW)
const { setState } = await import('../../src/renderer/src/state/store')
const { useTrades } = await import('../../src/renderer/src/trades/store')
const { askQ } = await import('../../src/renderer/src/q/ask/chat')

const has = (notes: readonly Note[], entries: readonly Entry[], more: Partial<ReturnType<typeof chicago>> = {}): void => {
  setState({ notes: Object.fromEntries(notes.map((note) => [note.id, note])) })
  useTrades.setState({ loaded: true, entries: Object.fromEntries(entries.map((one) => [one.id, one])), config: { ...chicago(), accounts: [account('one', { name: 'One' })], ...more } } as never)
}
const ask = async (question: string): Promise<Answer> => (await askQ(question, [])).answer
const rowsOf = ({ timeline }: Answer): number => timeline?.items.length ?? 0
/** His words, the note that is off (90 points), the replay (60), a made-up number, and a price on what he was not in. */
const NEVER = /\b[69]0 points|undefined|NaN|\bnull\b|Infinity|without me|closed back|Liquidity sweep|Session high/

const NINE = 'You let go 9 setups in the last 30 days'
const LOW = 'London low sweep 4 times'
const WHY = 'scared 4 times, hesitated twice and on purpose once'
const FAR = 'Six of them ran 15 to 40 points'
/** The question, what must be in the answer, what must not, and how many can be opened from its card. */
const ASKED: ReadonlyArray<readonly [question: string, must: readonly string[], not?: RegExp | null, rows?: number]> = [
  ['what am I missing?', [NINE, 'of the 5 with a time, 3 were between 9 and 10', LOW, '5m FVG twice', WHY, FAR], /\$/, 9],
  ['what have i been missing', [NINE, LOW], /\$/, 9],
  ['what do i keep missing', [NINE, LOW], /\$/, 9],
  ['what have i been leaving on the table', [NINE, LOW, FAR], /\$/, 9],
  ['which setups do i let go most', ['London low sweep 4 times, 5m FVG twice'], /\$/, 9],
  ['show me the ones i missed', [NINE], /\$/, 9],
  ['how many setups did i miss', [NINE], /\$/, 9],
  ['how many longs did i miss this month', ['6 longs this month', LOW], /\$|short/, 6],
  ['how many shorts did i let go this month', ['Three shorts this month', '10:05', 'written 8:35', '15m order block, on purpose', 'PDH sweep, went 35 points'], /\$|long\b/, 3],
  ['why do i keep missing them', [`${NINE}`, `By your own words: ${WHY}`], /\$/, 9],
  ['how far did they go', ['6 of 9 ran', '15 to 40 points', 'The other 3 you never said'], /\$|%/, 9],
  ['what should i keep my eye open for', [NINE, LOW], /\$/, 9],
  ['how many london low sweeps did i miss', ['4 setups after a London low sweep', 'scared 4 times', '40, 30 and 25 points'], /FVG/, 4],
  ['did i miss any order blocks', ['One', 'Dec 8', 'on purpose'], /\$|FVG/],
  ['when do i miss them', ['of the 5 with a time, 3 were between 9 and 10'], /written/, 9],
  ['do i skip more longs or shorts', ['Longs 6 times and shorts 3 times'], /\$/],
  ['what did i skip today', ['One, today: the 10:15 long (5m FVG, hesitated)'], /lost/],
  ['what did i let go yesterday', ['One, yesterday', 'written 9:41, PDH sweep, went 35 points'], /London/],
  ['what did i miss this week', ['Three, this week', 'London low sweep, scared, went 25 points', 'PDH sweep', '10:15 long'], /Dec 8|replay/, 3],
  ['what did i miss last week', ['Four, last week', '9:40 long on Dec 7', '9:50 long on Dec 9', '1m breaker', 'Two were London low sweeps'], /Monday|yesterday/, 4],
  ['was i scared this week', ['One, this week', 'London low sweep, scared'], /\$/],
  ['why did i let the 9:37 go', ['Monday’s long', 'scared', '25 points'], /\$/],
  ['whats the best setup i missed', ['the 9:40 long on Dec 7, 40 points by your own words'], /\$/],
  ['what did letting them go cost me', ['Nine setups', 'No dollars on trades you weren’t in'], /\$\d/, 9],
  ['how many did i miss on funded', ['You let go 8 setups', 'None logged on Funded, 8 in your notes, on neither calendar'], /\$/, 8],
  ['how did i do today?', ['No trade in your journal today yet. Your notes tell of a short you lost.', 'You passed on 1.'], /\$|%|\bwon\b/],
  ['did i trade today', ['No trade in your journal today yet. Your notes tell of a short you lost.'], /\$/],
  ['how many trades did i take today', ['No trade in your journal today yet. Your notes tell of a short you lost.'], /\$/],
  ['how was yesterday', ['Nothing in your file for yesterday', 'You passed on 1'], /\$/],
  ['how did monday go', ['+$30 on 1 trade', 'Passed on the long'], /short/],
  ['how am i doing', ['+$155', 'on 5 trades'], /6 trades/],
  ['how many trades have i taken', ['5 trades since Dec 2'], /\b6 trades/],
  ['whats my win rate', ['4 of 5 won', 'Only 5 so far'], /4 of 6/],
  ['what am i doing good?', ['You made money on each of your last 3 trading days'], /\$|great|nice|keep it up/i],
  ['whats working', ['last 3 trading days'], /\$/],
  ['what am i doing well this week', ['None of your trades have a setup on them; from 30 I can compare'], /\$|great/],
  ['what should i work on?', ['Nothing in your trades stands out yet', 'You let go 4 London low sweeps in the last 30 days', '40, 30 and 25 points'], /\$/, 4],
  ['what am i doing wrong', ['You let go 4 London low sweeps in the last 30 days'], /\$/, 4],
  ['what are my rules', ['Three lines in your notes tell you what to do'], /5m to close|dont hesitate/, 3],
  ['what are my rules on stops?', ['One line in your notes tells you what to do there', 'on Monday'], /breakeven|Three/, 1],
  ['any rules about hesitating', ['One line in your notes', 'on Tuesday'], /first one/, 1],
  ['any rules about size', ['You have no rules written down'], /lines?\b/],
  ['what do you know about me', ['5 trades since Dec 2', 'You passed on 9 setups'], /14/]
]

describe('three weeks of his notes, asked as he talks', () => {
  beforeAll(() => has([...NOTES, OFF], JOURNAL))
  for (const [question, must, not, rows] of ASKED)
    it(question, async () => {
      const answer = await ask(question)
      for (const words of must) expect(answer.text).toContain(words)
      expect(answer.text).not.toMatch(NEVER)
      if (not) expect(answer.text).not.toMatch(not)
      if (rows !== undefined) expect(rowsOf(answer)).toBe(rows)
      // Short: four sentences of his answer, and one that says which words of his it did not get.
      expect(answer.text.split(/(?<=[.?!])\s+(?=[A-Z0-9])/).length, answer.text).toBeLessThanOrEqual(5)
    })

  it('one of a note opens in the note, one of the journal in the journal', async () => {
    expect((await ask('what did i skip today')).entry).toMatch(/^note:day-twelve-1:/)
    const { timeline } = await ask('how many london low sweeps did i miss')
    // The newest first: that is what he looks for.
    expect(timeline!.items.map(({ kind }) => kind)).toEqual(['entry', 'trade', 'entry', 'entry'])
    expect(timeline!.items.map(({ at }) => at)).toEqual([...timeline!.items.map(({ at }) => at)].sort((a, b) => b - a))
    expect(timeline!.items.filter(({ kind }) => kind === 'trade').map(({ entryId }) => entryId)).toEqual(['p1'])
  })
})

describe('an empty journal with notes full of it', () => {
  beforeAll(() => has([...NOTES, OFF], []))
  for (const [question, must] of [
    ['what am i missing', [NINE, LOW]],
    ['what should i work on', ['You let go 4 London low sweeps']],
    ['what are my rules on stops?', ['One line in your notes']],
    ['what am i doing good', ['Nothing I can say and mean yet. There’s no trade in your journal, and from 30']],
    ['how did i do today', ['No trade in your journal today yet. Your notes tell of a short you lost and a setup you let go.']],
    ['whats my win rate', ['No trades in your journal yet.', 'Your notes tell of']]
  ] as const)
    it(question, async () => {
      const { text } = await ask(question)
      for (const words of must) expect(text).toContain(words)
      expect(text).not.toMatch(/\$|%/)
      if (/missing|work on|rules/.test(question)) expect(text).not.toContain('no trade in your journal')
    })
})

describe('setups with nothing in common', () => {
  const APART: readonly Note[] = [
    noteOf('apart-one-01', '2026-12-08', [['9:48', 'missed the long at 9:40 off the london low sweep. i was scared']]),
    noteOf('apart-two-01', '2026-12-09', [['10:12', 'didnt take the short at 10:05 off the 5m fvg. i hesitated']]),
    noteOf('apart-three1', '2026-12-10', [['8:35', 'passed on the short off the 15m order block on purpose, news in five minutes']]),
    noteOf('apart-four-1', '2026-12-11', [['9:20', 'missed the long at 9:12']]),
    noteOf('apart-five-1', '2026-12-14', [['11:20', 'missed the short at 11:10']])
  ]
  it('no setup and no reason twice: that is said once, and the reasons only when he asks for them', async () => {
    has(APART, [])
    const { text } = await ask('what am i missing')
    expect(text).toContain('You let go 5 setups in the last 30 days. You named a setup on 3 of them, no two the same.')
    expect(text).not.toMatch(/own words|scared|hesitated|on purpose/)
    expect((await ask('why do i keep missing them')).text).toMatch(/You let go 5 setups in the last 30 days\. You wrote why on 3 of them: (?:scared|hesitated|on purpose), (?:scared|hesitated|on purpose) and (?:scared|hesitated|on purpose)\./)
  })
  it('one of them with a setup: which', async () => {
    has([APART[0]!, APART[3]!, APART[4]!], [])
    expect((await ask('what am i missing')).text).toContain('You named a setup on only one of them: London low sweep.')
  })
})

describe('what speaks for him, and the rules he had Q keep', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-14', '2026-12-15']
  const breaker = { confluences: [{ id: 'breaker', tf: null }] } as never as Partial<Entry['data']>

  it('green days out of ten, a mistake he stopped tagging, a setup he takes now: each with its span, three at most', async () => {
    const made = days.map((day, i) => took(`d${i}`, day, 570, [on('one', i % 3 === 0 ? -2000 : 3000)], { ...breaker, mistakes: i < 3 ? [{ id: 'chased', phase: null }] : [] } as never))
    const passed = ['2026-11-26', '2026-11-27'].map((day, i) => entry(`x${i}`, { day, missed: true, entryMin: 580, direction: 'long', rawText: 'let it go', ...breaker }))
    has([], [...made, ...passed])
    const { text } = await ask('what am i doing good')
    expect(text).toContain('6 of your last 10 trading days made money.')
    expect(text).toMatch(/3 times up to Dec 3, and on none of the 7 trades you wrote up since\./)
    expect(text).toContain('You took 10 breakers since Nov 27. Before that you let go 2.')
  })

  it('nothing honest to say: it says so, and what it takes', async () => {
    has([], days.slice(0, 4).map((day, i) => took(`n${i}`, day, 570, [on('one', i % 2 ? 1000 : -1000)], i ? breaker : {})))
    expect((await ask('what am i doing good')).text).toBe('Nothing I can say and mean yet. 3 of your trades have a setup on them; from 30 I can compare.')
  })

  it('the rules he had Q keep come first, then the lines of his notes; none of his notes’ words are in the answer', async () => {
    has([noteOf('rules-in-one', '2026-12-15', [['9:10', 'dont chase the open'], ['9:20', 'it never came back to my entry'], ['9:30', 'i didnt take it and price dont care'], ['9:41', 'remember to move the alert, never chase a candle']])], JOURNAL, {
      rules: [{ id: 'r1', text: 'No chasing after 10', active: true, archived: false }],
      profile: { ...chicago().profile, trackRules: true }
    } as never)
    const answer = await ask('do i have any rules about chasing')
    expect(answer.text).toBe('No chasing after 10\nTwo lines in your notes tell you what to do there, 9:10 and 9:41 on Tuesday.')
    expect(rowsOf(answer)).toBe(2)
  })
})
