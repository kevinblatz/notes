/**
 * Plain questions, asked where Q once had no answer or a stiff one: on a weekend, late in the evening, with an empty journal, in a journal
 * kept on New York's clock, and right after a question about something else. Every note, trade and price is made up.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry, JournalConfig } from '@shared/trades/types'
import type { Note } from '@shared/types'
import type { Answer } from '../../src/renderer/src/q/ask/types'
import type { Told } from '../../src/renderer/src/q/notes/told'
import { at, chicago } from './ask-made'
import { on, took } from './findings-made'
import { noteOf } from './tells-made'
import { account, entry } from './trades/fixtures'

vi.stubGlobal('window', { tn: {}, addEventListener: () => undefined })
vi.mock('../../src/renderer/src/lib/spelling', async () => ({ loadSpelling: async () => (await vi.importActual<typeof import('./ask-made')>('./ask-made')).speller }))
/** The zone his computer is set to; null: this machine's. */
const his = vi.hoisted((): { zone: string | null } => ({ zone: null }))
vi.mock('@shared/trades/time', async (real) => {
  const time = await real<typeof import('@shared/trades/time')>()
  return { ...time, computerZone: () => his.zone ?? time.computerZone() }
})
const clock = vi.spyOn(Date, 'now')
const { setState } = await import('../../src/renderer/src/state/store')
const { useTrades } = await import('../../src/renderer/src/trades/store')
const { askQ } = await import('../../src/renderer/src/q/ask/chat')
const { toldBetween, toldReady } = await import('../../src/renderer/src/q/notes/told')
// Through vi.importActual: the node project has no JSX, so its type check does not follow the view.
const { whenWords } = await vi.importActual<{ whenWords: (told: Told) => string }>('../../src/renderer/src/q/notes/SeenBefore')
afterAll(() => void vi.restoreAllMocks())

interface Scene {
  now: number
  notes?: readonly Note[]
  trades?: readonly Entry[]
  zone?: string
}
const HOME: JournalConfig = { ...chicago(), accounts: [account('one')] }
function set({ now, notes = [], trades = [], zone }: Scene): void {
  clock.mockReturnValue(now)
  setState({ notes: Object.fromEntries(notes.map((note) => [note.id, note])) })
  useTrades.setState({ loaded: true, entries: Object.fromEntries(trades.map((one) => [one.id, one])), config: zone ? { ...HOME, profile: { ...HOME.profile, timeZone: zone } } : HOME } as never)
}
/** The answer to the last of them, each asked after the one before it. */
async function answers(scene: Scene, ...questions: string[]): Promise<Answer> {
  set(scene)
  const lines: Array<{ who: 'You' | 'Q'; text: string; at: number; entry?: string }> = []
  let answer: Answer = { text: '' }
  for (const text of questions) {
    answer = (await askQ(text, lines as never)).answer
    lines.push({ who: 'You', text, at: scene.now }, { who: 'Q', text: answer.text, at: scene.now, ...(answer.entry ? { entry: answer.entry } : {}) })
  }
  return answer
}
const says = async (scene: Scene, ...questions: string[]): Promise<string> => (await answers(scene, ...questions)).text

// A Friday with a trade and one let go, a line on Saturday, and one on Sunday evening, which is Monday's session.
const FRIDAY = noteOf('plain-friday', '2026-12-11', [['9:58', 'missed the short at 9:52 off the asia high sweep. i hesitated']])
const SATURDAY = noteOf('plain-saturday', '2026-12-12', [['11:05', 'went through the week, too many screens open']])
const SUNDAY = noteOf('plain-sunday', '2026-12-14', [['18:20', 'marked the levels, asia looks slow']])
const WIN = took('friday-win', '2026-12-11', 600, [on('one', 4000)], { direction: 'long', instrument: 'MES' })
const LATE = took('sunday-late', '2026-12-14', 1090, [on('one', 5000)], { direction: 'long', instrument: 'MES' })
const onSaturday: Scene = { now: at('2026-12-12', '12:00'), notes: [FRIDAY, SATURDAY], trades: [WIN] }
const onSunday: Scene = { ...onSaturday, now: at('2026-12-13', '10:00') }
const sundayEvening: Scene = { now: at('2026-12-14', '18:40'), notes: [FRIDAY, SATURDAY, SUNDAY], trades: [WIN, LATE] }
const onMonday: Scene = { now: at('2026-12-14', '8:00'), notes: [FRIDAY, SATURDAY, SUNDAY], trades: [WIN] }

describe('on a weekend', () => {
  it.each<[string, Scene, string, string]>([
    ['Saturday', onSaturday, 'what did i write today', 'One line today, at 11:05.'],
    ['Saturday', onSaturday, 'what did i write over the weekend', 'One line over the weekend, at 11:05.'],
    ['Saturday', onSaturday, 'how did i do today', 'No market today.'],
    ['Saturday', onSaturday, 'did i miss anything today', 'No market today.'],
    ['Saturday', onSaturday, 'how did i do over the weekend', 'No market over the weekend.'],
    ['Sunday', onSunday, 'what did i write yesterday', 'One line yesterday, at 11:05.'],
    ['Sunday', onSunday, 'what did i write on saturday', 'One line on Sat Dec 12, at 11:05.'],
    ['Sunday', onSunday, 'what did i write today', 'Nothing in the notes I can read, today.'],
    ['Sunday evening', sundayEvening, 'what did i write today', 'One line today, at 6:20.'],
    ['Sunday evening', sundayEvening, 'what did i write over the weekend', 'Two lines over the weekend, the last today at 6:20.'],
    ['Monday', onMonday, 'what did i write yesterday', 'One line yesterday, at 6:20.'],
    ['Monday', onMonday, 'what did i write over the weekend', 'Two lines over the weekend, the last yesterday at 6:20.']
  ])('%s', async (_when, scene, question, answer) => {
    expect(await says(scene, question)).toBe(answer)
  })
  it('a trade of Sunday evening stays one of Monday’s session', async () => {
    expect(await says(sundayEvening, 'how did i do today')).toBe('Today: +$50 on 1 trade. The 6:10 long made $50.')
    expect(await says({ ...sundayEvening, now: at('2026-12-14', '12:00') }, 'how did i do today')).toContain('+$50 on 1 trade')
  })
})

// at(day, '20:10') is the evening before that day, as the market counts it: Tuesday the 15th.
const TUESDAY = noteOf('plain-tuesday', '2026-12-15', [['9:58', 'missed the long at 9:31 off the london low sweep. scared, it went 40 points']])
const EVENING = noteOf('plain-evening', '2026-12-16', [['20:10', 'sat down with the chart again, i keep rushing'], ['20:14', 'tomorrow i wait for the close']])
describe('that evening', () => {
  const evening: Scene = { now: at('2026-12-16', '20:30'), notes: [TUESDAY, EVENING], trades: [WIN] }
  const morning: Scene = { ...evening, now: at('2026-12-16', '8:00') }
  it.each<[Scene, string, string]>([
    [evening, 'what did i write tonight', 'Two lines tonight, 8:10 and 8:14.'],
    [evening, 'what did i write this evening', 'Two lines this evening, 8:10 and 8:14.'],
    [morning, 'what did i write last night', 'Two lines last night, 8:10 and 8:14.'],
    [morning, 'what did i write tonight', 'Nothing in the notes I can read, tonight.'],
    [morning, 'how did i do last night', 'No trades last night.'],
    [morning, 'any longs last night', 'No longs last night.']
  ])('%#: %s %s', async (scene, question, answer) => {
    expect(await says(scene, question)).toBe(answer)
  })
})

// One in October, three in November and five in December.
const PASSED: ReadonlyArray<readonly [day: string, clock: string, words: string]> = [
  ['2026-10-29', '9:58', 'missed the long at 9:40 off the london low sweep. was away from the screen'],
  ['2026-11-10', '9:58', 'missed the long at 9:41 off the london low sweep. i hesitated. it went 18 points'],
  ['2026-11-12', '9:58', 'missed the short at 9:36 off the asia high sweep. i was scared'],
  ['2026-11-19', '9:58', 'missed the long at 9:44 off the london low sweep. i hesitated'],
  ['2026-12-02', '9:58', 'missed the long at 9:33 off the london low sweep. i hesitated. it went 26 points'],
  ['2026-12-04', '9:58', 'missed the short at 9:47 off the asia high sweep. i was scared. it went 61 points'],
  ['2026-12-09', '9:58', 'missed the long at 9:38 off the london low sweep. i hesitated'],
  ['2026-12-15', '9:58', 'missed the long at 9:35 off the london low sweep. i hesitated. it went 33 points'],
  ['2026-12-16', '9:58', 'missed the short at 9:49 off the asia high sweep. was away from the screen']
]
const LET_GO = PASSED.map(([day, clock, words], i) => noteOf(`plain-passed-${i}`, day, [[clock, words]]))
const TAKEN = [took('plain-taken-1', '2026-11-11', 600, [on('one', 4000)], { direction: 'long', instrument: 'MES' }), took('plain-taken-2', '2026-12-08', 610, [on('one', -2500)], { direction: 'short', instrument: 'MES' })]
const weeks: Scene = { now: at('2026-12-17', '15:00'), notes: LET_GO, trades: TAKEN }

describe('two spans beside each other are counted whole', () => {
  it.each([
    ['did i miss less this month than last month', '5 this month, 3 last month.'],
    ['am i missing less than last month', '5 this month, 3 last month.'],
    ['did i miss more in november than in december', '3 in November, 5 in December.'],
    ['did i hesitate more this month or last month', '3 this month, 2 last month.'],
    ['did i miss more this week or last week', '2 this week, 1 last week.']
  ])('%s', async (question, answer) => {
    expect(await says(weeks, question)).toBe(answer)
  })
  it('says from when it has any, when one of them lies before that', async () => {
    expect(await says({ ...weeks, notes: LET_GO.slice(4), trades: [] }, 'did i miss less this month than last month')).toBe('5 this month, none last month. I only have it from Dec 2.')
  })
})

describe('the last time, by his own word for it', () => {
  it.each(['when did i last hesitate', 'the last time i froze', 'when did i last freeze'])('%s', async (question) => {
    expect(await says(weeks, question)).toMatch(/^Tuesday’s 9:35 long \(London low sweep, hesitated, went 33 points\)\./)
  })
  it('scared is another word than hesitating', async () => {
    expect(await says(weeks, 'when was i last scared')).toMatch(/^The 9:47 short on Dec 4 \(Asia high sweep, scared, went 61 points\)\./)
    expect(await says({ ...weeks, notes: [TUESDAY] }, 'when did i last hesitate')).toBe('The one setup you passed on doesn’t say you hesitated.')
  })
  it('calm is a tag on a trade he took', async () => {
    const calm = took('plain-calm', '2026-12-10', 600, [on('one', 2500)], { direction: 'long', instrument: 'MES', states: [{ id: 'calm', phase: null }] })
    expect(await says({ ...weeks, trades: [...TAKEN, calm] }, 'when was i last calm')).toMatch(/10:00 long/)
  })
  it('longs beside shorts, of the ones he hesitated on alone', async () => {
    expect(await says(weeks, 'do i hesitate more on longs or shorts')).toMatch(/^Longs 4 times and shorts never, of 4 setups you hesitated on/)
  })
})

describe('what was written about something', () => {
  it('shows the lines, and never a card for a setup only a note tells of', async () => {
    const { text, timeline } = await answers(weeks, 'what did i write about being scared')
    expect(text).toBe('Two lines about “scared”, the last on Dec 4 at 9:58.')
    expect(timeline!.items.map(({ kind }) => kind)).toEqual(['entry', 'entry'])
  })
  it('does not stop where his trades say it and no line does', async () => {
    const quiet = entry('plain-quiet', { day: '2026-12-16', missed: true, entryMin: 580, instrument: 'MES', direction: 'long', states: [{ id: 'fearful', phase: null }], rawText: 'missed the long at 9:40, scared' })
    expect(await says({ ...weeks, notes: [], trades: [quiet] }, 'what did i write about being scared')).toMatch(/^Nothing in the notes I can read about “scared”\. 1 setup/)
  })
  it.each([
    ['took the long 9:17, stopped 9:24', 'what did i write about the 9:17 long', 'One line on yesterday’s 9:17 long, at 9:26.'],
    ['took the short at 9:06, stopped out', 'what did i write about the 9:06 short', 'One line on yesterday’s 9:06 short, at 9:26.']
  ])('one taken that only a note tells of: %s', async (words, question, answer) => {
    const { text, timeline } = await answers({ now: at('2026-12-17', '15:00'), notes: [noteOf(`plain-only-${words.length}`, '2026-12-16', [['9:26', words]])] }, question)
    expect(text).toBe(answer)
    expect(timeline!.items).toHaveLength(1)
  })
  it('a price that never came is no lesson', async () => {
    const notes = [noteOf('plain-never', '2026-12-15', [['9:20', 'limit at the low never filled'], ['9:40', 'my price never came back']]), noteOf('plain-lesson', '2026-12-16', [['10:20', 'never move the stop once it is in']])]
    expect(await says({ ...weeks, notes: notes.slice(0, 1) }, 'what do i keep telling myself')).toMatch(/^Nothing in the notes I can read/)
    expect((await answers({ ...weeks, notes }, 'what do i keep telling myself')).timeline!.items).toHaveLength(1)
  })
})

describe('hello', () => {
  it.each(['hi', 'sup', 'hey q', 'good morning', 'gm', 'hello', 'Hello!'])('%s', async (question) => {
    expect(await says(weeks, question)).toBe('Hey.')
    expect(await says(weeks, 'how many trades did i take this month', question)).toBe('Hey.')
  })
  it('is no part of what he asks after it, and the question before it still stands', async () => {
    expect(await says(weeks, 'hello q how many trades did i take this month')).toMatch(/^1 trade this month\./)
    expect(await says(weeks, 'what did i miss this week', 'hi', 'and last week')).toMatch(/^One, last week: the 9:38 long/)
  })
  it.each(['how am i doing in the morning', 'mornings'])('the morning is still an hour of the day: %s', async (question) => {
    expect(await says(weeks, question)).toMatch(/^In the morning: /)
  })
})

describe('after another question', () => {
  it('one that stands by itself is read by itself', async () => {
    expect(await says(weeks, 'when did i last miss a short', 'the last time i hesitated')).toMatch(/^Tuesday’s 9:35 long/)
    expect(await says(weeks, 'what are my rules', 'any london low sweeps')).toBe(await says(weeks, 'any london low sweeps'))
    expect(await says(weeks, 'what did i write last week', 'any london low sweeps')).toBe(await says(weeks, 'any london low sweeps'))
  })
  it('one that goes on takes over what was asked, and names the span', async () => {
    expect(await says(weeks, 'what did i miss this week', 'any london low sweeps')).toMatch(/this week: Tuesday’s 9:35 long/)
    expect(await says(weeks, 'how did i do last week', 'any london low sweeps')).toMatch(/You passed on 1 last week\.$/)
    expect(await says(weeks, 'what did i miss this month', 'what about shorts')).toMatch(/^Two shorts this month: /)
    expect(await says(weeks, 'what did i miss last week', 'same for november')).toMatch(/^Three, in November: /)
  })
})

describe('Chicago’s clock, whatever clock the journal is kept on', () => {
  const NY = 'America/New_York'
  // 10:55 in New York.
  const typed = entry('plain-ny', { day: '2026-12-17', missed: true, entryMin: 655, instrument: 'MES', direction: 'long', rawText: 'missed the long' })
  const written = noteOf('plain-ny-note', '2026-12-16', [['9:41', 'missed the short off the asia high sweep, it went 12 points']])
  const scene: Scene = { now: at('2026-12-17', '15:00'), notes: [written], trades: [typed], zone: NY }
  beforeEach(() => void (his.zone = NY))
  afterEach(() => void (his.zone = null))
  it('in the chat, in the sentence and on the card', async () => {
    const { text, timeline } = await answers(scene, 'what did i miss this week')
    expect(text).toMatch(/the short from yesterday \(written 9:41, .*today’s 9:55 long/)
    expect(timeline!.items.map((item) => item.at).sort((a, b) => a - b)).toEqual([at('2026-12-16', '9:41'), at('2026-12-17', '9:55')])
  })
  it('in the line in the note', async () => {
    set({ ...scene, notes: [noteOf('plain-ny-said', '2026-12-16', [['9:58', 'missed the short at 10:52 off the asia high sweep']])] })
    await toldReady(true)
    const [one] = toldBetween('2026-12-16', '2026-12-16')
    expect(whenWords(one!)).toContain('9:52')
  })
  it('on a computer in Chicago a time he types is Chicago’s, also where the journal was never moved off New York’s clock', async () => {
    his.zone = 'America/Chicago'
    const said = noteOf('plain-chicago-said', '2026-12-16', [['9:58', 'missed the short at 9:52 off the asia high sweep']])
    const { text, timeline } = await answers({ ...scene, notes: [said] }, 'what did i miss this week')
    expect(text).toMatch(/yesterday’s 9:52 short.*today’s 10:55 long/)
    expect(timeline!.items.map((item) => item.at).sort((a, b) => a - b)).toEqual([at('2026-12-16', '9:58'), at('2026-12-17', '10:55')])
    const [one] = toldBetween('2026-12-16', '2026-12-16')
    expect(whenWords(one!)).toContain('9:52')
  })
})

describe('as many as he says, and no one of them told', () => {
  const day = (words: string): Scene => ({ now: at('2026-12-17', '15:30'), notes: [noteOf(`plain-many-${words.length}`, '2026-12-15', [['15:10', words]])] })
  it.each([
    ['stayed out all day, scared to take a trade. 3 out of 4 of my ideas worked', 'Three, on Tue Dec 15. You were scared. You didn’t write which ones.'],
    ['missed two longs today. froze on both', 'Two, on Tue Dec 15: both longs. You hesitated. You didn’t write which ones.'],
    ['missed 2 longs and a short today', 'Three, on Tue Dec 15: two longs and a short.'],
    ['missed 2 longs today. one ran 40, the other 25', 'Two, on Tue Dec 15: a long (went 40 points) and another long (went 25 points).']
  ])('%s', async (line, answer) => {
    expect(await says(day(line), 'what did i miss on tuesday')).toBe(answer)
  })
  it('counts as so many in how many', async () => {
    expect(await says(day('missed two longs today. froze on both'), 'how many longs did i miss this week')).toMatch(/^Two|^2/)
  })
})

describe('plain questions about what he let go', () => {
  it.each([
    ['whats the main reason i miss them', 'Mostly you hesitated: 4 of the 6 where you wrote why.'],
    ['whats the most i missed', 'The one that went the farthest, in the last 30 days: the 9:47 short on Dec 4, 61 points by your own words. On 3 you didn’t say.'],
    ['the most points i missed', 'The one that went the farthest, in the last 30 days: the 9:47 short on Dec 4, 61 points by your own words. On 3 you didn’t say.'],
    ['biggest runner i missed', 'The one that went the farthest, in the last 30 days: the 9:47 short on Dec 4, 61 points by your own words. On 3 you didn’t say.'],
    ['how much money did i leave on the table', 'You weren’t in them, so no dollars. By your own words 3 of 6 setups in the last 30 days ran 61, 33 and 26 points.'],
    ['did i take more than i skipped', 'You took 2 and passed on 9.'],
    ['how many did i take vs miss this month', 'This month: you took 1 and passed on 5.']
  ])('%s', async (question, answer) => {
    expect(await says(weeks, question)).toBe(answer)
  })
  it('how many times comes first of all', async () => {
    expect(await says(weeks, 'how many times did i hesitate this month')).toMatch(/^Three times this month|^3 times this month/)
    expect(await says(weeks, 'how many times was i scared')).toMatch(/^Once/)
  })
  it('"mostly" is more than half of them', async () => {
    expect(await says({ ...weeks, notes: [4, 5, 6, 8].map((i) => LET_GO[i]!) }, 'whats the main reason i miss them')).toBe('Most often you hesitated: 2 of the 4 where you wrote why.')
  })
  it('two reasons as often are both said', async () => {
    expect(await says({ ...weeks, notes: LET_GO.slice(4, 6) }, 'whats the main reason i miss them')).not.toContain('Mostly')
  })
})

describe('with an empty journal', () => {
  const TOOK = [
    noteOf('plain-took-1', '2026-12-08', [['9:30', 'took the long at 9:12, tp hit']]),
    noteOf('plain-took-2', '2026-12-10', [['9:40', 'took the short at 9:22, stopped out']]),
    noteOf('plain-took-3', '2026-12-14', [['9:40', 'took the long at 9:25, stopped out']]),
    noteOf('plain-took-4', '2026-12-15', [['9:15', 'took the short at 9:05, tp hit']])
  ]
  const noFile: Scene = { now: at('2026-12-17', '15:00'), notes: [...TOOK, LET_GO[8]!, LET_GO[6]!] }
  it('says once, in short, what the notes tell of', async () => {
    expect(await says(noFile, 'how am i doing')).toBe('No trades in your journal yet. Your notes tell of 4 you took and 2 you let go.')
  })
  it.each([
    ['when did i last take a short', 'Tuesday, the 9:05 short, by your notes. It isn’t in your journal.'],
    ['how many longs did i take', '2 by your notes, none in your journal yet.'],
    ['how many trades did i take in november', 'None by your notes, and none in your journal yet.']
  ])('%s', async (question, answer) => {
    expect(await says(noFile, question)).toBe(answer)
  })
  it('never a rate, and never a dollar, from what a note tells of', async () => {
    for (const question of ['whats my win rate', 'how are my longs doing', 'how much did i make on shorts']) expect(await says(noFile, question)).not.toMatch(/%|\$/)
  })
  it('with no note that tells of one either, says only that', async () => {
    expect(await says({ now: noFile.now }, 'how am i doing')).toBe('There’s no trade in your journal yet.')
  })
})

describe('one he let go that went the other way', () => {
  const monday = noteOf('other-way', '2026-12-14', [
    ['9:30', 'didnt take the long at 9:05, it dumped 25 points right after'],
    ['10:30', 'missed the short at 10:05 off the asia high sweep, ran 40']
  ])
  const scene: Scene = { now: at('2026-12-14', '12:00'), notes: [monday] }
  it('is told so beside it, and is in no count of what ran', async () => {
    expect(await says(scene, 'what did i miss today')).toBe('Two, today: the 9:05 long (went 25 points the other way) and the 10:05 short (Asia high sweep, went 40 points).')
    expect(await says(scene, 'how far did they run')).not.toMatch(/25/)
    expect(await says(scene, 'how much money did i leave on the table today')).toMatch(/1 of 2 setups .*ran 40 points\. One went the other way\./)
    expect(await says(scene, 'did the ones i passed on today work')).toMatch(/^Today: 1 of 2 ran, going by your own words: 40 points\. One went the other way\.$/)
  })
  it('and of that one alone Q says how far, never that nothing was written', async () => {
    expect(await says(scene, 'why did i pass on the 9:05 long')).toBe('You passed on today’s 9:05 long. I found no reason in your words. You wrote it went 25 points the other way.')
    const only: Scene = { now: scene.now, notes: [noteOf('other-way-only', '2026-12-14', [['9:30', 'didnt take the long at 9:05, it dumped 25 points right after']])] }
    expect(await says(only, 'what did i miss today')).toBe('One, today: the 9:05 long (went 25 points the other way).')
    expect(await says(only, 'how much money did i leave on the table today')).toMatch(/the other way, by your own words\.$/)
  })
})
