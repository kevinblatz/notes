/**
 * Three weeks of a trader's notes and his journal beside them, made up by hand, for what Q reads out of his notes
 * (q/notes/told.ts) and what it answers from it. Nobody's words, trades or prices.
 *
 * By hand, of the twelve days: nine setups let go, eight of them only in his notes and the ninth in the journal and in
 * a note; four of the nine a long off a London low sweep, two a 5m FVG, one each a 15m order block, a 1m breaker and a
 * PDH sweep; six longs and three shorts; five named with a time, three of those from 9 to 10; six with how far it
 * went (40, 35, 30, 25, 20 and 15). Five trades in the journal. One short today that only his note tells of.
 */
import type { DayKey, Entry } from '@shared/trades/types'
import type { Note, RichNode } from '@shared/types'
import { at } from './ask-made'
import { on, took } from './findings-made'
import { entry } from './trades/fixtures'

export const TODAY: DayKey = '2026-12-17'
export const NOW = at(TODAY, '15:30')

/** One note with the paragraphs he wrote and when: "9:34" of that day. */
export function noteOf(id: string, day: DayKey, written: ReadonlyArray<readonly [clock: string, words: string]>, extra: Note['extra'] = {}): Note {
  const blocks = written.map(([clock, words]): RichNode => ({ type: 'paragraph', attrs: { writtenAt: at(day, clock) }, content: [{ type: 'text', text: words }] }))
  const first = at(day, written[0]?.[0] ?? '8:00')
  return {
    id, kind: 'note', title: null, content: { type: 'doc', content: blocks }, plainText: written.map(([, words]) => words).join('\n'), captions: '', tags: [], collapsed: false,
    createdAt: first, updatedAt: at(day, written.at(-1)?.[0] ?? '8:00'), deletedAt: null, revision: 1, extra: { q: { on: true, at: first }, ...extra }
  }
}

export const NOTES: readonly Note[] = [
  noteOf('day-one-0001', '2026-12-01', [
    ['8:20', 'overnight we ran up to the asia high and came back into the range. looking to see if london low gets taken first'],
    ['9:34', 'missed the long off the london low sweep. i was scared to take it. it went 30 points without me']
  ]),
  noteOf('day-two-0001', '2026-12-02', [
    ['9:20', 'took the long at 9:12 off the 1m breaker and it paid'],
    ['10:40', 'price is just sitting in the middle now, done for the day']
  ]),
  noteOf('day-three-01', '2026-12-03', [['10:12', 'didnt take the short at 10:05 off the 5m fvg. i hesitated. it went 20 points']]),
  noteOf('day-four-001', '2026-12-04', [
    ['8:10', 'if we sweep the london low i want a long back into the range, and if we dont i stay out'],
    ['11:15', 'slow day. always wait for the 5m to close before i do anything']
  ]),
  noteOf('day-five-001', '2026-12-07', [['9:48', 'missed the long at 9:40 off the london low sweep. i was scared. it went 40 points']]),
  noteOf('day-six-0001', '2026-12-08', [['8:35', 'passed on the short off the 15m order block on purpose, news in five minutes']]),
  noteOf('day-seven-01', '2026-12-09', [['9:58', 'missed the long at 9:50 off the london low sweep. i was scared']]),
  noteOf('day-eight-01', '2026-12-10', [['9:52', 'missed the long at 9:45 off the 1m breaker. it went 15 points']]),
  noteOf('day-nine-001', '2026-12-14', [
    ['9:37', 'missed the long off the london low sweep. i was scared. it went 25 points'],
    ['12:30', 'need to stop moving my stop to breakeven so early']
  ]),
  noteOf('day-ten-0001', '2026-12-15', [
    ['15:10', 'replay session. missed the short at 9:33 off the pdh sweep, it went 60 points'],
    ['15:40', 'dont hesitate on the first one']
  ]),
  noteOf('day-eleven-1', '2026-12-16', [['9:41', 'missed the short off the pdh sweep. it went 35 points']]),
  noteOf('day-twelve-1', '2026-12-17', [
    ['9:29', 'took a short at 9:20 off the 5m fvg and lost'],
    ['10:20', 'missed the long at 10:15 off the 5m fvg. i hesitated']
  ])
]
/** Another day of the same, with its q switch off: not a word of it is ever Q's. */
export const OFF: Note = noteOf('switched-off', '2026-12-16', [['9:50', 'missed the long at 9:44 off the london low sweep, it went 90 points']], { q: { on: false, at: at('2026-12-16', '9:51') } })

const tags = (...ids: string[]): Pick<Entry['data'], 'confluences'> => ({ confluences: ids.map((id) => ({ id, tf: null })) }) as never
export const JOURNAL: readonly Entry[] = [
  took('t1', '2026-12-02', 552, [on('one', 6000)], { direction: 'long', instrument: 'MES', ...tags('breaker') }),
  took('t2', '2026-12-04', 590, [on('one', -2500)], { direction: 'short', instrument: 'MES' }),
  took('t3', '2026-12-08', 600, [on('one', 4000)], { direction: 'long', instrument: 'MES' }),
  took('t4', '2026-12-14', 615, [on('one', 3000)], { direction: 'long', instrument: 'MES' }),
  took('t5', '2026-12-15', 580, [on('one', 5000)], { direction: 'short', instrument: 'MES' }),
  // He logged this one, and wrote of it in that day's note too.
  entry('p1', { day: '2026-12-09', missed: true, entryMin: 590, instrument: 'MES', direction: 'long', rawText: 'missed the long at 9:50 off the london low sweep. i was scared', states: [{ id: 'fearful', phase: 'before' }], ...tags('sweep') })
]
