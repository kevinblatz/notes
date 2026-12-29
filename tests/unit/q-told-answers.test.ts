/**
 * Q's answers about what they let go, in the evening, on a weekend and right after the app opened: the words for the day, the last
 * one, what was written about one, and when fewer of them is worth saying. Every note, trade and price is made up.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry } from '@shared/trades/types'
import type { Note } from '@shared/types'
import { at, chicago } from './ask-made'
import { on, took } from './findings-made'
import { noteOf } from './tells-made'
import { account } from './trades/fixtures'

vi.stubGlobal('window', { tn: {} })
vi.mock('../../src/renderer/src/lib/spelling', async () => ({ loadSpelling: async () => (await vi.importActual<typeof import('./ask-made')>('./ask-made')).speller }))
const clock = vi.spyOn(Date, 'now')
const { setState } = await import('../../src/renderer/src/state/store')
const { useTrades } = await import('../../src/renderer/src/trades/store')
const { askQ } = await import('../../src/renderer/src/q/ask/chat')
const told = await import('../../src/renderer/src/q/notes/told')

const DAY = '2026-12-10'
const HOUR = 3_600_000
/** That many hours after 3 PM of a day: 6 is nine in the evening. */
const after = (day: string, hours: number): void => void clock.mockReturnValue(at(day, '15:00') + hours * HOUR)
const show = (...notes: Note[]): void => setState({ notes: Object.fromEntries(notes.map((note) => [note.id, note])) })
const journal = (...entries: Entry[]): void => useTrades.setState({ loaded: true, entries: Object.fromEntries(entries.map((one) => [one.id, one])), config: { ...chicago(), accounts: [account('one')] } } as never)
const says = async (question: string): Promise<string> => (await askQ(question, [])).answer.text
const missed = (id: string, day: string, words = 'missed the short at 9:52 off the asia high sweep. i hesitated'): Note => noteOf(id, day, [['9:58', words]])

beforeEach(() => {
  after(DAY, 0)
  journal()
  show()
})
afterAll(() => void vi.restoreAllMocks())

describe('the words for a day go by the date on the calendar', () => {
  it.each([
    ['at 3 in the afternoon', 0, 'today’s 9:52 short'],
    ['at 7 in the evening, when the next trading day has begun', 4, 'today’s 9:52 short'],
    ['at 11 at night', 8, 'today’s 9:52 short'],
    ['the next morning', 18, 'yesterday’s 9:52 short'],
    ['on Saturday', 44, 'Thursday’s 9:52 short'],
    ['on Sunday evening', 74, 'Thursday’s 9:52 short']
  ])('%s', async (_when, hours, name) => {
    show(missed('day-words-01', DAY))
    after(DAY, hours)
    expect((await says('when did i last miss a short')).toLowerCase()).toContain(name.toLowerCase())
  })
  it('a trade of the evening session is today’s while that evening lasts', async () => {
    journal(took('evening', '2026-12-11', 1090, [on('one', 5000)], { direction: 'long', instrument: 'MES' }))
    after(DAY, 5)
    expect(await says('what was my last trade')).toContain('Today’s 6:10 long')
  })
})

describe('the last one', () => {
  it.each(['when did i last miss a short', 'when was the last time i missed a short', 'whens the last time i skipped one', 'last time i hesitated', 'when was the last time i hesitated on a short', 'when did i last let one go', 'when did i last pass on an asia high sweep', 'whats the last thing i missed', 'what was the last thing i let go', 'my last missed trade', 'last skipped setup'])('%s', async (question) => {
    show(missed('last-one-001', '2026-12-08'), missed('last-one-002', '2026-12-09', 'missed the short at 9:33 off the asia high sweep. i hesitated. it went 22 points'))
    expect(await says(question)).toMatch(/^Yesterday’s 9:33 short \(Asia high sweep, hesitated, went 22 points\)\./)
  })
  it('the last one they were scared on, with others after it', async () => {
    show(missed('last-fear-01', '2026-12-08', 'missed the short at 9:52 off the asia high sweep. i was scared'), missed('last-fear-02', '2026-12-09'))
    expect(await says('when was the last time i was scared')).toMatch(/^Tuesday’s 9:52 short \(Asia high sweep, scared\)\./)
  })
})

describe('the last time they were calm, or chased', () => {
  const tagged = (id: string, day: string, data: object): Entry => took(id, day, 600, [on('one', 2500)], { direction: 'long', instrument: 'MES', ...data })
  it.each([
    ['when was the last time i was calm', /^Tuesday’s 10:00 long: made \$25/],
    ['last time i was calm did i win', /^Tuesday’s 10:00 long: made \$25/],
    ['when did i last chase', /^Monday’s 10:00 long: made \$25/],
    ['the last time i felt confident', /^No trades tagged Confident/]
  ])('%s', async (question, answer) => {
    journal(
      tagged('chased', '2026-12-07', { mistakes: [{ id: 'chased' }] }),
      tagged('calm', '2026-12-08', { states: [{ id: 'calm', phase: 'before' }] }),
      tagged('plain', '2026-12-09', {})
    )
    expect(await says(question)).toMatch(answer)
  })
  it.each(['when did i last have a red day', 'the last time i had a red day'])('%s', async (question) => {
    journal(tagged('red', '2026-12-07', { }), took('lost', '2026-12-08', 600, [on('one', -2500)], { direction: 'long', instrument: 'MES' }), tagged('green', '2026-12-09', {}))
    expect(await says(question)).toMatch(/^Tue Dec 8: −/)
  })
})

describe('what was written about one that only a note tells of', () => {
  it.each(['what did i write about the 9:52 short', 'what was on my mind before the 9:52 short', 'what did i say about the 9:52 short'])('%s', async (question) => {
    show(missed('wrote-about1', DAY))
    const { answer } = await askQ(question, [])
    expect(answer.text).toBe('One line on today’s 9:52 short, at 9:58.')
    expect(answer.timeline?.items).toEqual([{ kind: 'entry', at: at(DAY, '9:58'), noteId: 'wrote-about1' }])
  })
})

describe('fewer let go than before', () => {
  const before = ['2026-11-16', '2026-11-17', '2026-11-19', '2026-11-20'].map((day, i) => missed(`fewer-then-${i}`, day))
  const trades = ['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-08'].map((day, i) => took(`t${i}`, day, 600, [on('one', i % 2 ? 1500 : -1500)], { direction: 'long', instrument: 'MES' }))
  it('is said when they wrote on as many days', async () => {
    show(...before, ...['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-09'].map((day, i) => noteOf(`fewer-now-00${i}`, day, [['10:05', 'slow morning, stuck to the plan']])))
    journal(...trades)
    expect(await says('what am i doing good')).toContain('You let go 0 setups in the last 2 weeks, and 4 in the 2 weeks before.')
  })
  it('two weeks with no word written say nothing', async () => {
    show(...before)
    journal(...trades)
    expect(await says('what am i doing good')).not.toContain('let go')
  })
})

describe('right after the app opened, with the notes still to be read', () => {
  it('an answer that looks at nothing they tell does not wait for them', async () => {
    show(missed('not-read-yet', DAY))
    journal(took('one', '2026-12-08', 600, [on('one', 4500)], { direction: 'long', instrument: 'MES' }))
    expect(told.toldDone()).toBe(false)
    expect(await says('what was my last trade')).toContain('10:00 long')
    expect(told.toldDone()).toBe(false)
  })
  it('one that does waits, and has them all', async () => {
    show(missed('to-be-read-1', DAY), missed('to-be-read-2', '2026-12-09'))
    expect(await says('how many shorts did i miss')).toMatch(/^Two/)
    expect(told.toldDone()).toBe(true)
  })
})
