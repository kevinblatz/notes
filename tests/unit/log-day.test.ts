/**
 * The day of the calendar something he writes belongs to (shared/sessionLog.ts). The calendar has
 * Monday to Friday; a quick note on a Saturday, or at Sunday's open, used to go into a log dated a
 * day that has no square.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { dayOfLog, dayOfWriting, SESSION_LOG_FIELD, writingSpan } from '@shared/sessionLog'
import { entryFromNote } from '@shared/trades/noteToEntry'
import { addDays, zonedMoment } from '@shared/trades/time'
import type { Note } from '@shared/types'
import { Library } from '../../src/main/store/library'
import { setState } from '../../src/renderer/src/state/store'
import { sessionLogOf } from '../../src/renderer/src/trades/sessionLogs'
import { cleanupTempDirs, tempDir } from './helpers'

const zoneBefore = process.env.TZ
afterEach(() => {
  if (zoneBefore === undefined) delete process.env.TZ
  else process.env.TZ = zoneBefore
  cleanupTempDirs()
})

const CHICAGO = 'America/Chicago'
/** December 2026 on a clock: the 18th is a Friday. */
const at = (date: number, hour: number, minute = 0, zone = CHICAGO): number => zonedMoment(2026, 12, date, hour, minute, 0, zone)

const note = (id: string, extra: Note['extra'], createdAt: number, patch: Partial<Note> = {}): Note => ({
  id,
  kind: 'note',
  title: 'Session log',
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one line' }] }] },
  plainText: 'one line',
  captions: '',
  tags: [],
  collapsed: false,
  createdAt,
  updatedAt: createdAt,
  deletedAt: null,
  revision: 1,
  extra,
  ...patch
})

describe('the day a quick note or a snapshot goes to', () => {
  it('is its date from Monday to Friday, the evening included; a weekend goes to Friday, Sunday’s open to Monday', () => {
    process.env.TZ = CHICAGO
    expect(dayOfWriting(at(17, 0, 1))).toBe('2026-12-17')
    // After the close he writes about the day behind him.
    expect(dayOfWriting(at(17, 19, 30))).toBe('2026-12-17')
    expect(dayOfWriting(at(18, 23, 59))).toBe('2026-12-18')
    expect(dayOfWriting(at(19, 10))).toBe('2026-12-18')
    expect(dayOfWriting(at(19, 23, 59))).toBe('2026-12-18')
    expect(dayOfWriting(at(20, 16, 59))).toBe('2026-12-18')
    expect(dayOfWriting(at(20, 17))).toBe('2026-12-21')
    expect(dayOfWriting(at(20, 19))).toBe('2026-12-21')
    expect(dayOfWriting(at(21, 0, 5))).toBe('2026-12-21')
  })

  it('goes by the same open on a computer in another zone', () => {
    process.env.TZ = 'America/New_York'
    expect(dayOfWriting(at(20, 17, 59, 'America/New_York'))).toBe('2026-12-18')
    expect(dayOfWriting(at(20, 18, 0, 'America/New_York'))).toBe('2026-12-21')
  })

  it('and the span of a day holds exactly the moments that go to it, over a clock change too', () => {
    for (const zone of [CHICAGO, 'America/New_York']) {
      process.env.TZ = zone
      for (const first of ['2026-10-29', '2027-03-11', '2026-12-17']) {
        const days = Array.from({ length: 8 }, (_, i) => addDays(first, i))
        const spans = days.map((day) => ({ day, span: writingSpan(day) }))
        const from = Date.parse(`${first}T00:00:00`)
        for (let ms = from; ms < from + 6 * 86_400_000; ms += 7 * 60_000) {
          const holding = spans.filter(({ span }) => span !== null && ms >= span.from && ms < span.to).map(({ day }) => day)
          expect(holding, `${zone} ${new Date(ms).toISOString()}`).toEqual([dayOfWriting(ms)])
        }
      }
    }
    expect(writingSpan('2026-12-19')).toBeNull()
    expect(writingSpan('2026-12-20')).toBeNull()
  })

  it('one log for Friday and the weekend after it, titled Friday; Sunday’s open begins Monday’s', () => {
    process.env.TZ = CHICAGO
    const library = new Library(tempDir())
    const saturday = library.ensureSessionLog(at(19, 10), 'en-US')
    expect(saturday).toMatchObject({ created: true, note: { title: 'Session log · Fri, Dec 18', extra: { sessionLog: '2026-12-18' } } })
    expect(library.ensureSessionLog(at(18, 9), 'en-US')).toMatchObject({ created: false, note: { id: saturday.note.id } })
    const sunday = library.ensureSessionLog(at(20, 19), 'en-US')
    expect(sunday).toMatchObject({ created: true, note: { title: 'Session log · Mon, Dec 21', extra: { sessionLog: '2026-12-21' } } })
    expect(library.ensureSessionLog(at(21, 8, 40), 'en-US')).toMatchObject({ created: false, note: { id: sunday.note.id } })
    library.close()
  })
})

describe('a log kept under a Saturday or a Sunday before that rule', () => {
  it('stands on the day its words would go to now', () => {
    expect(dayOfLog('2026-12-17', at(17, 19, 30), CHICAGO)).toBe('2026-12-17')
    expect(dayOfLog('2026-12-19', at(19, 10), CHICAGO)).toBe('2026-12-18')
    expect(dayOfLog('2026-12-20', at(20, 9), CHICAGO)).toBe('2026-12-18')
    expect(dayOfLog('2026-12-20', at(20, 19), CHICAGO)).toBe('2026-12-21')
    // Made on another date (brought in from another copy): the Friday before.
    expect(dayOfLog('2026-12-20', at(28, 9), CHICAGO)).toBe('2026-12-18')
    // "Log as a trade" goes by the same rule.
    expect(entryFromNote(note('log-sun-00000001', { [SESSION_LOG_FIELD]: '2026-12-20' }, at(20, 19)), { zone: CHICAGO }).day).toBe('2026-12-21')
  })

  it('is that day’s log in the journal, unless the day has one of its own', () => {
    process.env.TZ = CHICAGO
    const saturday = note('log-sat-00000001', { [SESSION_LOG_FIELD]: '2026-12-19' }, at(19, 10))
    const sunday = note('log-sun-00000001', { [SESSION_LOG_FIELD]: '2026-12-20' }, at(20, 19))
    const friday = note('log-fri-00000001', { [SESSION_LOG_FIELD]: '2026-12-18' }, at(18, 9))
    setState({ notes: { [saturday.id]: saturday, [sunday.id]: sunday } })
    expect(sessionLogOf('2026-12-18')?.id).toBe(saturday.id)
    expect(sessionLogOf('2026-12-21')?.id).toBe(sunday.id)
    expect(sessionLogOf('2026-12-19')).toBeNull()
    setState({ notes: { [friday.id]: friday, [saturday.id]: saturday, [sunday.id]: sunday } })
    expect(sessionLogOf('2026-12-18')?.id).toBe(friday.id)
  })
})
