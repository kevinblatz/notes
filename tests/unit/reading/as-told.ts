/**
 * What Q tells of a day of a few lines, short enough to stand beside them in a test: taken or let go, which side and when, why, how
 * far it went and how it ended. Behind a "?": said so, or nothing said of it, and never something else.
 */
import { expect } from 'vitest'
import { dayContextFor } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { tellDay } from '../../../src/renderer/src/q/notes/tellDay'
import { speller } from '../ask-made'

const DAY = '2026-12-30'
const AT = Date.parse('2026-12-30T17:00:00Z')
const config = defaultJournalConfig('America/Chicago', 0)
const context = { ...dayContextFor(DAY, [], config, { computerZone: 'America/Chicago' }), speller }
const clock = (minute: number): string => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`

/** "missed long 9:12: fear, ran 30 | taken short 9:40: win". */
function told(text: string): string[][] {
  const lines = text.split('\n').map((words, i) => ({ text: words, noteId: 'one', order: AT + i, ref: { kind: 'text', at: AT + i }, live: AT + i }))
  return tellDay(DAY, lines as never, { entries: [], config, context, speller } as never).map(({ kind, why, ran, timeFrom, entry: { data } }) => [
    [kind, ...(data.direction ? [data.direction] : []), ...(timeFrom === 'said' && data.entryMin !== null ? [clock(data.entryMin)] : [])].join(' '),
    ...(why ? [why] : []),
    ...(ran === null ? [] : [`ran ${ran / 100}`]),
    ...(data.outcome ? [data.outcome] : [])
  ])
}
/** `want`: "nothing" where Q has nothing to tell. */
export const says = (text: string, want: string): void => {
  const wanted = (want === 'nothing' ? [] : want.split(' | ')).map((one) => one.split(/: |, /))
  // What may be left unsaid is wanted where it is said.
  const got = told(text)
  expect(got).toEqual(wanted.map((one, i) => one.flatMap((word) => (word.startsWith('?') ? (got[i]?.includes(word.slice(1)) ? [word.slice(1)] : []) : [word]))))
}
