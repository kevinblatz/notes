/**
 * Which days his notes hold something of (q/notes/dayNotes.ts), and the one dim word a square of the
 * Calendar with no trade says of it (trades/calendar/month.ts `wroteWord`): "No trades" when he
 * wrote that he took none, else "Notes". Every note here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { setQ } from '@shared/qSwitch'
import { emptyDayNotes, sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import type { Note, RichDoc, RichNode } from '@shared/types'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown> } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))

const { daysWritten } = await vi.importActual<typeof import('../../src/renderer/src/q/notes/dayNotes')>('../../src/renderer/src/q/notes/dayNotes')
const { wroteWord } = await import('../../src/renderer/src/trades/calendar/month')

const zone = process.env.TZ
beforeEach(() => {
  process.env.TZ = 'America/Chicago'
  store.state = { notes: {} }
})
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

/** A moment of December 2026 on Chicago's clock (CST). */
const ct = (day: number, clock: string): number => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${clock}:00-06:00`)
const p = (words: string, at?: number): RichNode => ({ type: 'paragraph', ...(at === undefined ? {} : { attrs: { writtenAt: at } }), content: words ? [{ type: 'text', text: words }] : [] })
const picture = (attachmentId: string, at: number): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId, caption: '', writtenAt: at } })
const docOf = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

let revision = 1
function keep(id: string, content: RichDoc, patch: Partial<Note> = {}): Note {
  const note: Note = { id, kind: 'note', title: '12/16 Trade notes', content, plainText: '', captions: '', tags: [], collapsed: false, createdAt: ct(16, '06:00'), updatedAt: ct(21, '20:00'), deletedAt: null, revision: revision++, extra: {}, ...patch }
  store.state = { notes: { ...store.state.notes, [id]: note } }
  return note
}
const all = (from = '2026-11-30') => {
  const found = daysWritten(from, Number.POSITIVE_INFINITY)
  expect(found.all).toBe(true)
  return Object.fromEntries([...found.days].sort(([a], [b]) => (a < b ? -1 : 1)))
}

describe('the days his notes hold', () => {
  it('each line and picture is of the day he wrote it; a weekend’s are Friday’s, Sunday evening’s Monday’s', () => {
    keep('n1', docOf(p('Asia swept the high', ct(16, '07:10')), picture('a1', ct(17, '08:40')), p('', ct(15, '08:00')), p('looking back at the week', ct(19, '11:00')), p('gap up at the open', ct(20, '17:30'))))
    expect(all()).toEqual({ '2026-12-16': false, '2026-12-17': false, '2026-12-18': false, '2026-12-21': false })
    expect(all('2026-12-17')).toEqual({ '2026-12-17': false, '2026-12-18': false, '2026-12-21': false })
  })

  it('a line with no time of its own is of no day, but in a day’s session log it is of that day', () => {
    keep('n1', docOf(p('from an old note')))
    keep('log', docOf(p('quick note without a time')), { title: 'Session log · Wed 16 Dec', extra: { sessionLog: '2026-12-16' } })
    expect(all()).toEqual({ '2026-12-16': false })
  })

  it('a day he wrote that he took none is told apart, whichever note says it', () => {
    keep('n1', docOf(p('Asia range is tight', ct(16, '07:10')), p('no trades before 8:30', ct(17, '07:10'))))
    keep('n2', docOf(p('chop. no trades today', ct(16, '15:10'))))
    expect(all()).toEqual({ '2026-12-16': true, '2026-12-17': false })
  })

  it('q off means not here: from the start, and at once when he switches it off', () => {
    keep('lecture', docOf(p('order blocks', ct(16, '07:10'))), { title: 'Order block lecture notes' })
    const log = keep('n1', docOf(p('Asia swept the high', ct(16, '07:10'))))
    expect(all()).toEqual({ '2026-12-16': false })
    keep('n1', log.content, { extra: setQ(log, false, ct(16, '08:00')) })
    expect(all()).toEqual({})
    keep('n1', log.content, { deletedAt: ct(16, '09:00') })
    expect(all()).toEqual({})
  })

  it('a year of notes is read in pieces: what is not told yet is said to be missing, and nothing is read twice', () => {
    for (let i = 0; i < 40; i++) keep(`n${i}`, docOf(p(`line ${i}`, ct(1 + (i % 4), '07:10'))))
    expect(daysWritten('2026-11-30', performance.now() - 1)).toEqual({ days: new Map(), all: false })
    expect(Object.keys(all())).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
    // Known now: told even with no time left.
    expect(daysWritten('2026-11-30', performance.now() - 1).all).toBe(true)
  })
})

describe('the word of a square with no trade', () => {
  const page = (patch: Partial<EntryData>) => ({ data: sanitizeEntryData({ kind: 'day', day: '2026-12-16', ...patch }, ct(16, '15:00')) })

  it('nothing when he wrote nothing, "Notes" for notes, a plan, words of the day or a picture', () => {
    expect(wroteWord(null, undefined)).toBeNull()
    expect(wroteWord(page({}), undefined)).toBeNull()
    expect(wroteWord(null, false)).toBe('Notes')
    expect(wroteWord(page({ dayNotes: { ...emptyDayNotes(), morning: 'Long over the London high' } }), undefined)).toBe('Notes')
    expect(wroteWord(page({ rawText: 'slow day' }), undefined)).toBe('Notes')
  })

  it('"No trades" when he wrote it, in a note, in the day’s box or in his plan', () => {
    expect(wroteWord(null, true)).toBe('No trades')
    expect(wroteWord(page({ dayNotes: { ...emptyDayNotes(), writeUps: [{ id: 'w1', at: ct(16, '15:00'), text: 'no trades today, chop' }] } }), false)).toBe('No trades')
    expect(wroteWord(page({ dayNotes: { ...emptyDayNotes(), morning: 'CPI at 7:30. Not trading today.' } }), undefined)).toBe('No trades')
    expect(wroteWord(page({ rawText: 'didnt trade' }), undefined)).toBe('No trades')
  })
})
