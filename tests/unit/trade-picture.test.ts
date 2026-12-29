/**
 * A trade with no picture of its own shows the one he put in his notes nearest its entry
 * (q/notes/around.ts `pictureFor`, q/notes/tradePicture.ts `notePictureOf`): from while it was open,
 * else before, else after; never the chart of another trade; a link, so with q off or the picture
 * gone it is gone. Every trade, note and price here is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { setQ } from '@shared/qSwitch'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry, EntryData, Shot } from '@shared/trades/types'
import type { Note, RichNode } from '@shared/types'

const notes = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown> } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => notes.state, useStore: () => undefined, appNow: () => Date.now() }))
const journal = vi.hoisted(() => ({ state: { config: null as unknown, entries: {} as Record<string, unknown> } }))
vi.mock('../../src/renderer/src/trades/store', () => ({ entryById: (id: string) => journal.state.entries[id] ?? null, getTrades: () => journal.state, useTrades: () => undefined }))
// The day's trades of a calendar, one list as long as nothing changes, as select.ts keeps them.
const lists = vi.hoisted(() => ({ of: new Map<unknown, unknown[]>() }))
vi.mock('../../src/renderer/src/trades/select', () => ({
  dayTradesOf: (day: string, state: { entries: Record<string, { data: { day: string; book?: string } }> }, book: string) => {
    const key = `${day}|${book}`
    const had = lists.of.get(state.entries) as unknown as Map<string, unknown[]> | undefined
    const byKey = had ?? new Map<string, unknown[]>()
    if (!had) lists.of.set(state.entries, byKey as never)
    if (!byKey.has(key)) byKey.set(key, Object.values(state.entries).filter((entry) => entry.data.day === day && (entry.data.book ?? 'eval') === book))
    return byKey.get(key)
  }
}))

const { notePictureOf } = await import('../../src/renderer/src/q/notes/tradePicture')

const ZONE = 'America/Chicago'
const DAY = '2026-12-17'
const ct = (clock: string): number => Date.parse(`${DAY}T${clock}:00-06:00`)
const config = defaultJournalConfig(ZONE, ct('06:00'))

let revision = 1
const picture = (attachmentId: string, clock: string, caption = ''): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId, caption, writtenAt: ct(clock) } })
function keep(id: string, content: RichNode[], on = true): void {
  const made: Note = { id, kind: 'note', title: 'Thursday', content: { type: 'doc', content }, plainText: '', captions: '', tags: [], collapsed: false, createdAt: ct('06:00'), updatedAt: ct('16:00'), deletedAt: null, revision: revision++, extra: {} }
  notes.state = { notes: { ...notes.state.notes, [id]: { ...made, extra: setQ(made, on, ct('06:00')) } } }
}
/** A trade out of his file, from `tIn` to `tOut` on Chicago's clock. */
function trade(id: string, tIn: string, tOut: string, patch: Partial<EntryData> = {}): Entry {
  const [inAt, outAt] = [ct(tIn), ct(tOut)]
  const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
  const data: EntryData = {
    ...newEntryData(inAt, config),
    draft: false,
    day: DAY,
    instrument: 'MES',
    direction: 'long',
    entryMin: minutes(tIn),
    exitMin: minutes(tOut),
    imported: { source: 'tradesyncer', at: outAt, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn: inAt, tOut: outAt },
    ...patch
  }
  const entry: Entry = { id, revision: 1, createdAt: inAt, updatedAt: outAt, deletedAt: null, data }
  journal.state = { config, entries: { ...journal.state.entries, [id]: entry } }
  return entry
}
const shown = (entry: Entry): string | null => notePictureOf(entry)?.entry.attachmentId ?? null

beforeEach(() => {
  notes.state = { notes: {} }
  journal.state = { config, entries: {} }
})

describe('the picture of his notes on a trade without one', () => {
  it('is the one from while it was open; else the nearest before it; else the first after it', () => {
    const entry = trade('t1', '08:35', '08:41')
    keep('n1', [picture('early', '08:10'), picture('before', '08:33'), picture('during', '08:40'), picture('after', '08:43')])
    expect(shown(entry)).toBe('during')
    expect(notePictureOf(entry)).toMatchObject({ noteId: 'n1', place: 'in the trade', entry: { at: ct('08:40') } })
    keep('n1', [picture('early', '08:10'), picture('before', '08:33'), picture('after', '08:43'), picture('later', '08:50')])
    expect(shown(entry)).toBe('before')
    keep('n1', [picture('after', '08:43'), picture('later', '08:50')])
    expect(shown(entry)).toBe('after')
  })

  it('is none of a time too far from it, and words alone are no picture', () => {
    const entry = trade('t1', '08:35', '08:41')
    keep('n1', [picture('dawn', '06:30'), { type: 'paragraph', attrs: { writtenAt: ct('08:36') }, content: [{ type: 'text', text: 'in at the low' }] }, picture('night', '20:15')])
    expect(notePictureOf(entry)).toBeNull()
  })

  it('is never the chart he put in while another trade was open', () => {
    const first = trade('t1', '08:35', '08:41')
    const second = trade('t2', '08:50', '08:55')
    keep('n1', [picture('of-the-first', '08:40')])
    expect(shown(first)).toBe('of-the-first')
    expect(shown(second)).toBeNull()
    // Between the two it can stand for both: after the one, before the other.
    keep('n1', [picture('between', '08:46')])
    expect([shown(first), shown(second)]).toEqual(['between', 'between'])
    // Put in as the first closed, it is how the first went, not what he saw before the second.
    keep('n1', [picture('how-it-went', '08:43')])
    expect([shown(first), shown(second)]).toEqual(['how-it-went', null])
    keep('n1', [picture('how-it-went', '08:43'), picture('the-second', '08:58')])
    expect([shown(first), shown(second)]).toEqual(['how-it-went', 'the-second'])
    // One from after them both shows them both.
    keep('n1', [picture('end', '09:00')])
    expect([shown(first), shown(second)]).toEqual(['end', 'end'])
  })

  it('a trade on the other calendar is another trade too; a setup he did not take was never open', () => {
    const entry = trade('t1', '08:50', '08:55')
    trade('funded', '08:35', '08:41', { book: 'funded' })
    keep('n1', [picture('funded-chart', '08:40')])
    expect(shown(entry)).toBeNull()
    journal.state = { config, entries: { t1: entry } }
    const missed = trade('pass', '08:40', '08:40', { missed: true, imported: undefined, exitMin: null })
    expect(shown(entry)).toBe('funded-chart')
    expect(shown(missed)).toBe('funded-chart')
  })

  it('his own picture on the trade takes its place', () => {
    const own: Shot = { id: 's1', attachmentId: 'own', role: 'entry', caption: '', width: 800, height: 500 }
    keep('n1', [picture('during', '08:40')])
    expect(notePictureOf(trade('t1', '08:35', '08:41', { shots: [own] }))).toBeNull()
  })

  it('is a link: gone with q off, with the picture deleted, and back with it', () => {
    const entry = trade('t1', '08:35', '08:41')
    keep('n1', [picture('during', '08:40')])
    expect(shown(entry)).toBe('during')
    keep('n1', [picture('during', '08:40')], false)
    expect(shown(entry)).toBeNull()
    keep('n1', [picture('during', '08:40')])
    expect(shown(entry)).toBe('during')
    keep('n1', [])
    expect(shown(entry)).toBeNull()
  })
})
