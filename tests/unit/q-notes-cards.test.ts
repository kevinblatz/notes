/**
 * The cards under Q's answers about his notes (q/notes/NoteCards.tsx), drawn as the chat draws them
 * after the note has changed since the answer. Every word is read again from the note as it is now
 * and found by when it was written, never by where it sat, so a kept row never shows another
 * entry's words under its time. A trade or decision still loading is never called gone. Every
 * note, trade and decision here is made up.
 */
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseTimeWindow, type TimeWindow } from '@shared/timeWindow'
import type { Entry, EntryData } from '@shared/trades/types'
import type { Note, RichNode } from '@shared/types'
import { blankData } from './trades/harness'

/** A Chicago wall-clock time in December 2026 (CST, UTC-6). */
const ct = (day: number, clock: string): number => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${clock}:00-06:00`)
/** Thursday 17 December 2026, 2:48 PM in Chicago. */
const NOW = ct(17, '14:48')

const h = vi.hoisted(() => ({
  store: { notes: {} as Record<string, unknown>, view: { mode: 'board' } as unknown, noteBesideQ: null as string | null },
  trades: { loaded: true, loadError: null as string | null, config: { profile: { timeZone: 'America/Chicago' } } },
  entries: [] as unknown[],
  moments: { visible: [] as unknown[], loaded: true, error: '' }
}))
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {} }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => h.store, useStore: () => undefined, appNow: () => NOW }))
vi.mock('../../src/renderer/src/state/actions', () => ({ goToNote: async () => {} }))
vi.mock('../../src/renderer/src/trades/store', () => ({ getTrades: () => h.trades, useTrades: (pick: (s: unknown) => unknown) => pick(h.trades) }))
vi.mock('../../src/renderer/src/trades/select', () => ({ allEntries: () => h.entries, useAllEntries: () => h.entries }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ openEntry: () => {} }))
vi.mock('../../src/renderer/src/q/research/routes', () => ({ goLab: () => {} }))
vi.mock('../../src/renderer/src/q/research/moments', () => ({
  loadMoments: async () => {},
  readMoments: () => h.moments.visible,
  useMoments: () => h.moments.visible,
  useMomentsLoaded: () => h.moments.loaded,
  useMomentError: () => h.moments.error
}))

/** An answer as the chat keeps it (q/memory.ts): ids and times only. */
interface Timeline {
  from: number
  to: number
  label: string
  items: Array<Record<string, unknown>>
}
interface Reads {
  target?: Record<string, unknown>
  items: Array<Record<string, unknown>>
}
interface NoteAnswer {
  text: string
  timeline?: Timeline
  reads?: Reads
}
// Through vi.importActual: the node project has no JSX or DOM, so its type check does not follow the renderer.
const { timelineAnswer, readsAnswer } = await vi.importActual<{
  timelineAnswer: (window: TimeWindow) => Promise<NoteAnswer>
  readsAnswer: (question: string, lastLine: string | undefined, now: number) => NoteAnswer | null
}>('../../src/renderer/src/q/notes/answers')
const { NoteAnswerCard } = await vi.importActual<{
  NoteAnswerCard: FunctionComponent<{ timeline?: Timeline; reads?: Reads; nav: { openQ: () => void; openTrades: () => void; openNews: () => void } }>
}>('../../src/renderer/src/q/notes/NoteCards')

const p = (words: string, at: number): RichNode => ({ type: 'paragraph', attrs: { writtenAt: at }, content: [{ type: 'text', text: words }] })
const bullets = (...items: RichNode[]): RichNode => ({ type: 'bulletList', content: items.map((item) => ({ type: 'listItem', content: [item] })) })

let revision = 0
function put(id: string, blocks: RichNode[]): void {
  const note: Note = {
    id,
    kind: 'note',
    title: '12/17 trades',
    content: { type: 'doc', content: blocks },
    plainText: '',
    captions: '',
    tags: [],
    collapsed: false,
    createdAt: ct(10, '07:00'),
    updatedAt: NOW,
    deletedAt: null,
    revision: ++revision,
    extra: {}
  }
  h.store = { ...h.store, notes: { ...h.store.notes, [id]: note } }
}

type Answer = Parameters<typeof NoteAnswerCard>[0]
const nav = { openQ: () => {}, openTrades: () => {}, openNews: () => {} }
/** The card as the chat draws it, as text: each row on a line of its own. */
const card = (answer: Omit<Answer, 'nav'>): string[] =>
  renderToStaticMarkup(createElement(NoteAnswerCard, { ...answer, nav }))
    .replace(/<\/(?:li|p|small|time|span|figcaption)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;/g, "'")
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
const windowOf = (words: string): TimeWindow => parseTimeWindow(words, NOW) as TimeWindow

const A = 'Triple top on the 15m, 4H FVG below.'
const B = 'The 4H closed above the 0.79.'
const C = 'It dumped into the close, hindsight.'

beforeEach(() => {
  h.store = { notes: {}, view: { mode: 'board' }, noteBesideQ: null }
  h.trades = { ...h.trades, loaded: true, loadError: null }
  h.entries = []
  h.moments = { visible: [], loaded: true, error: '' }
})

describe('a list that starts with the newest', () => {
  const said = (n: number): string => `setup number ${n}`
  const items = (n: number): NonNullable<Answer['timeline']>['items'] => Array.from({ length: n }, (_, i) => ({ kind: 'entry', at: ct(17, '09:00') + (n - i) * 60_000, noteId: 'n1' }))
  const listOf = (n: number, newest = true): string[] => {
    put('n1', Array.from({ length: n }, (_, i) => p(said(i + 1), ct(17, '09:00') + (i + 1) * 60_000)))
    const all = newest ? items(n) : items(n).reverse()
    return card({ timeline: { from: ct(17, '09:00'), to: ct(17, '10:00'), label: 'Setups you let go', items: all } }).filter((line) => /^(?:setup number|Show all)/.test(line))
  }

  it('shows its first four and offers the rest; one more than that is no offer', () => {
    expect(listOf(7)).toEqual([said(7), said(6), said(5), said(4), 'Show all 7'])
    expect(listOf(5)).toEqual([said(5), said(4), said(3), said(2), said(1)])
  })
  it('what happened between two times is shown whole', () => {
    expect(listOf(7, false)).toHaveLength(7)
  })
})

describe('an old answer shows the words written at its times, however the note changed since', () => {
  it('a line deleted or moved above a kept row, or the row itself deleted', async () => {
    put('n1', [p(A, ct(17, '09:30')), p(B, ct(17, '09:40')), p(C, ct(17, '14:00'))])
    const { timeline } = await timelineAnswer(windowOf('what happened between 9:35 and 9:45'))
    expect(card({ timeline })).toContain(B)
    // He deletes the line above it.
    put('n1', [p(B, ct(17, '09:40')), p(C, ct(17, '14:00'))])
    expect(card({ timeline })).toContain(B)
    expect(card({ timeline })).not.toContain(C)
    // He moves the lines about.
    put('n1', [p(C, ct(17, '14:00')), p(A, ct(17, '09:30')), p(B, ct(17, '09:40'))])
    expect(card({ timeline })).toContain(B)
    expect(card({ timeline })).not.toContain(A)
    // He deletes it: gone, never another entry in its place.
    put('n1', [p(A, ct(17, '09:30')), p(C, ct(17, '14:00'))])
    expect(card({ timeline })).toContain('This entry is no longer in the note.')
    expect(card({ timeline }).join(' ')).not.toMatch(/Triple top|dumped/)
  })

  it('Organize puts a stray thought in a paragraph of its own after the line: the kept row still shows that line', async () => {
    const STRAY = 'Neighbor is drilling again.'
    put('n1', [p(`${A} ${STRAY} Anyway, the 4H FVG held.`, ct(17, '09:30')), p(B, ct(17, '09:40'))])
    const { timeline } = await timelineAnswer(windowOf('what happened between 9:25 and 9:45'))
    // Organize keeps every time: the stray goes out with its line's time, after it.
    put('n1', [p(`${A} Anyway, the 4H FVG held.`, ct(17, '09:30')), p(STRAY, ct(17, '09:30')), p(B, ct(17, '09:40'))])
    expect(card({ timeline }).filter((line) => line === `${A} Anyway, the 4H FVG held.` || line === B || line === STRAY)).toEqual([`${A} Anyway, the 4H FVG held.`, B])
  })

  it('a kept read: its own words, never a later line that took its place', async () => {
    put('n1', [p(A, ct(17, '09:30')), p(B, ct(17, '09:40')), p(C, ct(17, '14:00'))])
    const { reads } = readsAnswer('when did I last see a triple top?', undefined, NOW)!
    expect(card({ reads })).toEqual(expect.arrayContaining([A, B]))
    put('n1', [p(C, ct(17, '14:00')), p(A, ct(17, '09:30')), p(B, ct(17, '09:40'))])
    expect(card({ reads }).join('\n')).toContain(`${A}\n${B}`)
    // Its first line deleted: the read he was shown is no longer there, and the hindsight line is never shown as it.
    put('n1', [p(B, ct(17, '09:40')), p(C, ct(17, '14:00'))])
    expect(card({ reads })).toContain('This read is no longer in the note.')
    expect(card({ reads }).join(' ')).not.toContain(C)
  })
})

describe('words added to a line later are never shown as written at its time', () => {
  const changed = (words: string, at: number, editedAt: number): RichNode => ({ type: 'paragraph', attrs: { writtenAt: at, editedAt }, content: [{ type: 'text', text: words }] })

  it('a row and a read say when their words were changed', async () => {
    put('n1', [changed(`${A} Swept the London low, then dumped.`, ct(17, '09:30'), ct(17, '14:14')), p(B, ct(17, '09:40'))])
    const { timeline } = await timelineAnswer(windowOf('what happened between 9:25 and 9:35'))
    expect(card({ timeline })).toEqual(expect.arrayContaining(['9:30 AM CT', 'Words changed 2:14 PM CT']))
    const { text, reads } = readsAnswer('when did I last see a triple top?', undefined, NOW)!
    expect(card({ reads })).toEqual(expect.arrayContaining(['Dec 17, 9:30 AM CT', 'Words changed Dec 17, 2:14 PM CT']))
    // What Q says names the change too: the words are not passed off as written at 9:30.
    expect(text).toBe('1 read in your notes names Triple top. The latest is from Dec 17, 9:30 AM CT; its words were changed Dec 17, 2:14 PM CT.\nTimes are when you wrote them, Chicago time (CT).')
  })

  it('a read changed after the one he is looking at was written is not "seen before" it', async () => {
    const READ = 'Overnight high to London low range. 15m triple top under the high, 4H FVG below.'
    put('old', [changed(READ, ct(14, '09:41'), ct(17, '12:00'))])
    put('now', [p(READ, ct(17, '09:35'))])
    h.store = { ...h.store, noteBesideQ: 'now' }
    expect(readsAnswer('have I seen this before?', undefined, NOW)!.reads!.items).toEqual([])
    put('old', [changed(READ, ct(14, '09:41'), ct(14, '14:00'))])
    expect(readsAnswer('have I seen this before?', undefined, NOW)!.reads!.items).toEqual([{ noteId: 'old', at: ct(14, '09:41') }])
  })
})

describe('the items of a list are entries of their own', () => {
  const FIRST = 'Triple top on the 15m, 4H FVG below, the 4H closed above the 0.79.'
  const LATER = 'It swept the London low and dumped.'
  const AGAIN = '15m triple top again, 4H FVG below, 4H closed above the 0.79.'

  it('a read is its own items: never a later item of the list, and what he wrote later that day includes them', () => {
    put('l1', [bullets(p(FIRST, ct(14, '09:41')), p(LATER, ct(14, '11:30')), p(AGAIN, ct(17, '09:35')))])
    h.store = { ...h.store, noteBesideQ: 'l1' }
    const { reads } = readsAnswer('have I seen this before?', undefined, NOW)!
    const [yours, earlier] = [card({ reads: { ...reads!, items: [] } }), card({ reads: { items: reads!.items } })]
    expect(yours).toContain(AGAIN)
    expect(yours).not.toContain(FIRST)
    expect(earlier).toContain(FIRST)
    expect(earlier).not.toContain(AGAIN)
    expect(earlier).toEqual(expect.arrayContaining(['Later that day', '11:30 AM CT', LATER]))
  })

  it('a checklist is read the same way: each item on its own', () => {
    const task = (item: RichNode, checked: boolean): RichNode => ({ type: 'taskItem', attrs: { checked }, content: [item] })
    put('c1', [{ type: 'taskList', content: [task(p(FIRST, ct(14, '09:41')), true), task(p(LATER, ct(14, '11:30')), false), task(p(AGAIN, ct(17, '09:35')), false)] }])
    h.store = { ...h.store, noteBesideQ: 'c1' }
    const { reads } = readsAnswer('have I seen this before?', undefined, NOW)!
    expect(card({ reads: { ...reads!, items: [] } })).not.toContain(FIRST)
    const earlier = card({ reads: { items: reads!.items } })
    expect(earlier).toContain(FIRST)
    expect(earlier).not.toContain(AGAIN)
    expect(earlier).toEqual(expect.arrayContaining(['Later that day', '11:30 AM CT', LATER]))
  })

  it('items pasted together at one moment are told apart', async () => {
    put('l1', [bullets(p('first pasted bullet', ct(17, '09:40')), p('second pasted bullet', ct(17, '09:40')), p('third pasted bullet', ct(17, '09:40')))])
    const { timeline } = await timelineAnswer(windowOf('what happened between 9:30 and 10:15'))
    expect(card({ timeline }).filter((line) => line.endsWith('pasted bullet'))).toEqual(['first pasted bullet', 'second pasted bullet', 'third pasted bullet'])
  })
})

describe('a trade or a line he told Q still loading is not gone', () => {
  const trade = (id: string, patch: Partial<EntryData>): Entry => ({ id, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: blankData({ day: '2026-12-17', loggedAt: NOW, instrument: 'MES', direction: 'long', ...patch }) })

  it('after a restart the journal and what he told Q load: until then the card says so, and a journal that cannot be read is not an empty one', async () => {
    put('n1', [p(A, ct(17, '09:30'))])
    h.entries = [trade('e1', { entryMin: 9 * 60 + 42, missed: true })]
    h.moments.visible = [{ id: 'm1', kind: 'idea', at: ct(17, '09:33'), writtenAt: ct(17, '09:33'), text: 'Looking at an MES long' }]
    const { timeline } = await timelineAnswer(windowOf('what happened between 9:30 and 10:15'))
    const { reads } = readsAnswer('when did I last see a triple top?', undefined, NOW)!
    // A restart: nothing loaded yet.
    h.entries = []
    h.moments = { visible: [], loaded: false, error: '' }
    h.trades = { ...h.trades, loaded: false }
    expect(card({ timeline })).toEqual(expect.arrayContaining(['Loading your journal…', 'Loading what you told Q…']))
    expect(card({ reads })).toContain('That day: loading your journal…')
    expect(card({ timeline }).join(' ')).not.toMatch(/no longer/)
    // Neither could be read.
    h.trades = { ...h.trades, loadError: 'disk' }
    h.moments = { visible: [], loaded: false, error: 'Could not read the local decision log.' }
    expect(card({ timeline })).toEqual(expect.arrayContaining(['I couldn’t read your journal, so this trade can’t be shown.', 'I couldn’t read what you told Q, so this line can’t be shown.']))
    expect(card({ reads })).toContain('That day: I couldn’t read your journal or what you told Q.')
    // Loaded, and the trade deleted since: now it is gone.
    h.trades = { ...h.trades, loaded: true, loadError: null }
    h.moments = { visible: [], loaded: true, error: '' }
    expect(card({ timeline })).toEqual(expect.arrayContaining(['This trade is no longer in the journal.', 'This line is no longer there.']))
  })
})
