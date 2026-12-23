/**
 * His notes by the day he wrote them on (q/notes/dayNotes.ts): what stands on a day's page and where,
 * which days hold something, and the one dim word a square of the Calendar with no trade says of it
 * (trades/calendar/month.ts `wroteWord`): "No trades" when he wrote that he took none, else "Notes".
 * Every note here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { setQ } from '@shared/qSwitch'
import { emptyDayNotes, sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import type { Note, RichDoc, RichNode } from '@shared/types'
import type { Moment } from '../../src/renderer/src/q/research/decisions'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown> } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
const reportProblem = vi.hoisted(() => vi.fn())
vi.mock('../../src/renderer/src/lib/problems', () => ({ reportProblem }))

const { dayItems, daysWritten, laterOf, partsOf } = await vi.importActual<typeof import('../../src/renderer/src/q/notes/dayNotes')>('../../src/renderer/src/q/notes/dayNotes')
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

describe('what stands on a day’s page', () => {
  type Items = ReturnType<typeof dayItems>
  const said = (items: Items) => items.map((item) => (item.moment ? `Q: ${item.moment.text}` : item.entries.map((entry) => entry.attachmentId ?? entry.text).join(' + ')))
  const told = (id: string, kind: Moment['kind'], at: number, text: string, patch: Partial<Moment> = {}): Moment => ({ id, kind, at, writtenAt: at, text, ...patch }) as Moment
  const OPEN = ct(16, '08:30')
  const none = new Set<string>()

  it('his lines and pictures of that day out of every note with q on, by the time he put them there', () => {
    keep('n1', docOf(p('gave back 6 pts', ct(16, '09:16')), p('Asia swept the high', ct(16, '07:10')), picture('a1', ct(16, '08:40')), p('', ct(16, '08:41')), p('Thursday’s plan', ct(17, '07:00'))))
    keep('n2', docOf(p('going through the day', ct(16, '20:15')), p('Tuesday', ct(15, '21:00'))))
    keep('lecture', docOf(p('order blocks', ct(16, '07:30'))), { title: 'Order block lecture notes' })
    const items = dayItems('2026-12-16', [])
    expect(said(items)).toEqual(['Asia swept the high', 'a1', 'gave back 6 pts', 'going through the day'])
    expect(items.map((item) => item.at)).toEqual([ct(16, '07:10'), ct(16, '08:40'), ct(16, '09:16'), ct(16, '20:15')])
    expect(said(dayItems('2026-12-17', []))).toEqual(['Thursday’s plan'])
    const off = keep('n1', docOf(p('Asia swept the high', ct(16, '07:10'))))
    keep('n1', off.content, { extra: setQ(off, false, ct(16, '08:00')) })
    expect(said(dayItems('2026-12-16', []))).toEqual(['going through the day'])
  })

  it('a weekend’s stand on Friday, Sunday evening’s on Monday, and a weekend has no page of its own', () => {
    keep('n1', docOf(p('looking back at the week', ct(19, '11:00')), p('gap up at the open', ct(20, '17:30'))))
    expect(said(dayItems('2026-12-18', []))).toEqual(['looking back at the week'])
    expect(said(dayItems('2026-12-21', []))).toEqual(['gap up at the open'])
    expect(dayItems('2026-12-19', [])).toEqual([])
  })

  it('a line without a time stands only on the day of its session log, under the line above it', () => {
    keep('n1', docOf(p('from an old note')))
    keep('log', docOf(p('at the top'), p('08:31 — swept', ct(16, '08:31')), p('and one more thing'), p('10:12 — done', ct(16, '10:12'))), { title: 'Session log · Wed 16 Dec', extra: { sessionLog: '2026-12-16' } })
    keep('n2', docOf(p('displacement', ct(16, '08:50'))))
    const items = dayItems('2026-12-16', [])
    expect(said(items)).toEqual(['at the top', '08:31 — swept', 'and one more thing', 'displacement', '10:12 — done'])
    expect(items.map((item) => item.at === null)).toEqual([true, false, true, false, false])
    expect(new Set(items.map((item) => item.key)).size).toBe(5)
  })

  it('a note that cannot be read costs only itself: its bare words are one line without a time', async () => {
    const odd = { type: 'doc', content: [null] } as unknown as RichDoc
    keep('n1', docOf(p('displacement', ct(16, '08:50'))))
    const log = keep('log', odd, { title: 'Session log · Wed 16 Dec', plainText: '09:31 — swept\nand in', extra: { sessionLog: '2026-12-16' } })
    keep('n2', odd, { plainText: 'on no day that can be told' })
    keep('n3', odd)
    expect(said(dayItems('2026-12-16', []))).toEqual(['09:31 — swept\nand in', 'displacement'])
    expect(all()).toEqual({ '2026-12-16': false })
    // Written down once each, not at every look.
    await vi.waitFor(() => expect(reportProblem).toHaveBeenCalledTimes(3))
    expect(reportProblem).toHaveBeenCalledWith('a note, read by its lines', expect.any(TypeError))
    // Switched off, its bare words go with it.
    keep('log', odd, { ...log, extra: setQ(log, false, ct(16, '10:00')), revision: revision++ })
    expect(said(dayItems('2026-12-16', []))).toEqual(['displacement'])
  })

  it('what he told Q stands in the same list, by its time', () => {
    keep('n1', docOf(p('displacement', ct(16, '08:50'))))
    const moments = [
      told('m1', 'idea', ct(16, '08:44'), 'Looking at an MES long'),
      told('m2', 'entry', ct(16, '08:52'), 'I’m in', { entryId: 't1' }),
      told('m6', 'note', ct(16, '09:55'), 'Bookmark this'),
      told('m7', 'idea', ct(17, '08:44'), 'Tomorrow')
    ]
    expect(said(dayItems('2026-12-16', moments))).toEqual(['Q: Looking at an MES long', 'displacement', 'Q: I’m in', 'Q: Bookmark this'])
  })

  it('a bookmark he makes in the replay stands at the moment it is of, says that it was written later, and is no plan from before the open', () => {
    keep('n1', docOf({ ...p('bias long', ct(16, '08:05')), attrs: { writtenAt: ct(16, '08:05'), editedAt: ct(16, '14:14') } }, p('in off the retest', ct(16, '08:53'))))
    const items = dayItems('2026-12-16', [
      told('m1', 'idea', ct(16, '08:10'), 'Looking at an MES long'),
      told('m2', 'note', ct(16, '08:20'), 'the sweep was right here', { writtenAt: ct(16, '16:12') }),
      told('m3', 'note', ct(16, '08:25'), 'and this is where I froze', { writtenAt: ct(19, '10:00') }),
      told('m4', 'note', ct(16, '08:26'), 'from an old version', { writtenAt: undefined })
    ])
    expect(items.map(laterOf)).toEqual(['written later, 2:14 PM CT', '', 'written later, 4:12 PM CT', 'written later, Dec 19, 10:00 AM CT', 'written time unknown', ''])
    const parts = partsOf(items, { open: OPEN, held: none })
    expect(said(parts.early)).toEqual(['bias long', 'Q: Looking at an MES long'])
    expect(said(parts.rest)).toEqual(['Q: the sweep was right here', 'Q: and this is where I froze', 'Q: from an old version', 'in off the retest'])
  })

  it('from before the open they stand for a plan he did not type; those on his trades’ pages are apart', () => {
    keep('n1', docOf(p('bias long', ct(16, '08:05')), p('in off the retest', ct(16, '08:53')), p('lunch chop', ct(16, '12:05'))))
    const items = dayItems('2026-12-16', [told('m2', 'entry', ct(16, '08:52'), 'I’m in', { entryId: 't1' })])
    const held = new Set([items[1]!.key, items[2]!.key])
    const parts = partsOf(items, { open: OPEN, held })
    expect([said(parts.early), said(parts.rest), said(parts.onTrades)]).toEqual([['bias long'], ['lunch chop'], ['Q: I’m in', 'in off the retest']])
    // He typed a plan: nothing stands for one, and nothing is lost.
    const planned = partsOf(items, { open: null, held: none })
    expect([planned.early, planned.onTrades]).toEqual([[], []])
    expect(planned.rest).toEqual(items)
  })

  it('what he wrote after the open about before it never counts as from before it', () => {
    keep('n1', docOf(p('my bias before the open was long', ct(16, '10:05')), p('08:05 bias long', ct(16, '08:30'))))
    expect(partsOf(dayItems('2026-12-16', []), { open: OPEN, held: none }).early).toEqual([])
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
