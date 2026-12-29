/**
 * The reader beside the window (q/notes/tell.worker.ts) does the reading, so the window is never held by it: the days of
 * the notes, and why trades of the journal were let go. Here it is the real one, in this window: what goes to it and
 * what comes back is copied, as it is on the way to another. Every note, trade and price is made up.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DayAsked, ReasonsAsked } from '../../src/renderer/src/q/notes/told'
import type { Entry } from '@shared/trades/types'
import { chicago } from './ask-made'
import { noteOf, NOTES, NOW } from './tells-made'
import { entry } from './trades/fixtures'

vi.stubGlobal('window', { addEventListener: () => undefined })
const asked: Array<DayAsked | ReasonsAsked> = []
let hears: (event: { data: unknown }) => void = () => undefined
let answers: (data: unknown) => void = () => undefined
let odd = false
/** One it never comes back from, by a word in it. */
let stuck = ''
let stopped = 0
vi.stubGlobal('addEventListener', (_: string, heard: typeof hears) => (hears = heard))
vi.stubGlobal('postMessage', (data: unknown) => setTimeout(answers, 0, structuredClone(data)))
await import('../../src/renderer/src/q/notes/tell.worker')
vi.stubGlobal(
  'Worker',
  class {
    onmessage: (event: { data: unknown }) => void = () => undefined
    postMessage(data: DayAsked | ReasonsAsked): void {
      asked.push(data)
      answers = (found) => this.onmessage({ data: found })
      if (stuck && JSON.stringify(data).includes(stuck)) return
      setTimeout(() => (odd ? answers({ problem: 'made to fail' }) : hears({ data: structuredClone(data) })), 0)
    }
    terminate(): void {
      stopped++
    }
  }
)
const problems: string[] = []
vi.mock('../../src/renderer/src/lib/problems', () => ({ reportProblem: (_: string, error: Error) => problems.push(error.message) }))

const { setState } = await import('../../src/renderer/src/state/store')
const { useTrades } = await import('../../src/renderer/src/trades/store')
const { toldBetween, toldReady } = await import('../../src/renderer/src/q/notes/told')
const { reasonIn, reasonKnown } = await import('@shared/reading/reason')

const journal = (entries: readonly Entry[]): void => useTrades.setState({ loaded: true, entries: Object.fromEntries(entries.map((one) => [one.id, one])), config: chicago() } as never)
const letGo = (id: string, rawText: string, day = '2026-12-10'): Entry => entry(id, { day, missed: true, entryMin: 552, direction: 'long', instrument: 'MES', rawText })
const reasons = (): ReasonsAsked[] => asked.filter((one) => 'reasons' in one)

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  asked.length = problems.length = stopped = 0
  odd = false
  stuck = ''
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('reads the days of the notes and why those of the journal were let go, and only what is new', async () => {
  setState({ notes: Object.fromEntries(NOTES.map((note) => [note.id, note])) })
  const missed = [letGo('m1', 'missed the long at 9:12, was busy, ran 30 points without me'), letGo('m2', 'missed the long at 9:12, too scared')]
  journal(missed)
  await toldReady(true)
  expect(toldBetween('', '2027-01-01').length).toBeGreaterThan(5)
  expect(asked.filter((one) => 'day' in one).length).toBeGreaterThan(5)
  // All of them in one go, with nothing but what tells why.
  expect(reasons().map((one) => one.reasons.map((data) => data.rawText))).toEqual([missed.map((one) => one.data.rawText)])
  expect(Object.keys(reasons()[0]!.reasons[0]!).sort()).toEqual(['direction', 'instrument', 'rawText', 'states'])
  expect(missed.map(({ data }) => [reasonKnown(data), reasonIn(data)])).toEqual([
    [true, { why: 'away', ran: 3000 }],
    [true, { why: 'fear', ran: null }]
  ])
  asked.length = 0
  const third = letGo('m3', 'missed the long at 9:12, wasnt sure')
  journal([...missed, third])
  await toldReady(true)
  expect(reasons().map((one) => one.reasons.map((data) => data.rawText))).toEqual([[third.data.rawText]])
  expect(reasonIn(third.data).why).toBe('doubt')
})

it('goes on where it finds nothing: the reason is then read where it is asked of', async () => {
  odd = true
  const one = letGo('m4', 'missed the long at 9:12, froze')
  journal([one])
  await toldReady(true)
  expect(problems).toContain('made to fail')
  expect(reasonKnown(one.data)).toBe(false)
  expect(reasonIn(one.data).why).toBe('froze')
})

it('gives up a day it stays at, and reads all the others', async () => {
  const days = [noteOf('stuck-one-001', '2026-12-08', [['9:30', 'missed a long at 9:05']]), noteOf('stuck-two-001', '2026-12-09', [['9:50', 'missed a short at 9:40, zzyzx']]), noteOf('stuck-three-1', '2026-12-10', [['10:30', 'missed a long at 10:15']])]
  setState({ notes: Object.fromEntries(days.map((note) => [note.id, note])) })
  const [held, other] = [letGo('m5', 'missed the long at 9:12, zzyzx', '2026-12-03'), letGo('m6', 'missed the long at 9:12, froze', '2026-12-03')]
  journal([held])
  stuck = 'zzyzx'
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  let done = false
  const reading = toldReady(true).then(() => (done = true))
  while (!done) {
    await vi.advanceTimersByTimeAsync(1000)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  await reading
  expect(toldBetween('2026-12-08', '2026-12-10').map(({ entry: { data } }) => data.day)).toEqual(['2026-12-08', '2026-12-10'])
  expect(stopped).toBe(2)
  expect(problems).toEqual(['not read in 30 seconds', 'not read in 30 seconds'])
  // The window is not held by it either, and it is not asked again and again.
  expect([reasonKnown(held.data), reasonIn(held.data)]).toEqual([true, { why: null, ran: null }])
  asked.length = 0
  journal([held, other])
  await toldReady(true)
  expect(JSON.stringify(asked)).not.toContain('zzyzx')
  expect(reasonIn(other.data).why).toBe('froze')
})
