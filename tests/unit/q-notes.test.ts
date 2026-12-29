/**
 * Q and his notes (q/notes): his market reads grouped from a note's entries, the earlier reads
 * like one, and the one reader that takes them from his notes through the q switch. Every note
 * here is made up. Nothing is kept: switch a note off, or put it in the Trash, and it is gone from
 * every result at once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoteEntry } from '@shared/noteEntries'
import type { ReadMatch } from '../../src/renderer/src/q/notes/reads'
import { setQ } from '@shared/qSwitch'
import type { Note, RichDoc, RichNode } from '@shared/types'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown>, tab: 'notes', view: { mode: 'board' } as unknown, noteBesideQ: null as string | null } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
const app = vi.hoisted(() => ({ did: [] as unknown[] }))
vi.mock('../../src/renderer/src/state/actions', () => ({ goToNote: async (noteId: string, caret: unknown) => app.did.push(['go', noteId, caret]) }))
// The line under the note counts with his journal too: here it is empty.
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {} }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => true }))

const { laterEntries, latestRead, readsAbout, readsOf, readWords, similarReads, askedLabels, READ_GAP_MS } = await import('../../src/renderer/src/q/notes/reads')
const collect = await import('../../src/renderer/src/q/notes/collect')
const { readMarket } = await import('@shared/marketRead')

const MINUTE = 60_000
/** A Chicago wall-clock time in December 2026 (CST, UTC-6). */
const ct = (day: number, clock: string): number => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${clock}:00-06:00`)

const text = (index: number, words: string, at: number | null): NoteEntry => ({ index, kind: 'text', at, atSource: at === null ? null : 'written', end: words.length, text: words })

describe('his reads, from the entries of one note', () => {
  it('entries within 20 minutes of each other are one read; a longer gap starts the next', () => {
    const reads = readsOf(
      'n1',
      [
        text(0, 'Range from the overnight high to the London low.', ct(14, '09:41')),
        text(1, 'Triple top on the 15m, 4H FVG below.', ct(14, '09:55')),
        text(2, 'The 4H closed over the .79.', ct(14, '10:12')),
        text(3, 'Asia low got swept overnight.', ct(14, '10:40')),
        text(4, 'Lunch, then the gym.', ct(14, '12:30'))
      ],
      ct(14, '09:00')
    )
    expect(reads.map((read) => ({ indexes: read.entries.map((entry) => entry.index), at: read.at, last: read.last, timeKnown: read.timeKnown }))).toEqual([
      { indexes: [0, 1, 2], at: ct(14, '09:41'), last: ct(14, '10:12'), timeKnown: true },
      { indexes: [3], at: ct(14, '10:40'), last: ct(14, '10:40'), timeKnown: true }
    ])
    // The diary line names nothing: it is no read.
    expect(reads[0]!.features.map((f) => f.key)).toEqual(expect.arrayContaining(['range:from-onh-to-london-low', 'triple-top@15m', 'fvg@4h:below', 'candle@4h:close-above:fib:0.79']))
    expect(READ_GAP_MS).toBe(20 * MINUTE)
  })

  it('an entry with no time joins the read before it; a note with no times is one read, dated by the note, its time not known', () => {
    const mixed = readsOf('n2', [text(0, 'Triple top on the 15m.', ct(15, '09:30')), text(1, 'And a 4H FVG below it.', null), text(2, 'Sweep of the London low.', ct(15, '11:00'))], ct(15, '08:00'))
    const indexes = (read: { entries: NoteEntry[] }): number[] => read.entries.map((entry) => entry.index)
    expect(mixed.map(indexes)).toEqual([[0, 1], [2]])
    const legacy = readsOf('n3', [text(0, 'Triple top on the 15m.', null), text(1, '4H FVG below.', null)], ct(10, '08:00'))
    expect(legacy).toHaveLength(1)
    expect(legacy[0]).toMatchObject({ at: ct(10, '08:00'), timeKnown: false })
    expect(indexes(legacy[0]!)).toEqual([0, 1])
    // List items share their block, and each is an entry of the read.
    const list = readsOf('n4', [text(3, 'Triple top on the 15m', ct(15, '09:30')), text(3, '4H FVG below', ct(15, '09:31'))], ct(15, '08:00'))
    expect(indexes(list[0]!)).toEqual([3, 3])
    expect(readWords(list[0]!)).toBe('Triple top on the 15m\n4H FVG below')
    expect(indexes(latestRead([...mixed, ...legacy])!)).toEqual([2])
  })
})

describe('earlier reads like this one', () => {
  const read = (noteId: string, words: string, at: number, timeKnown = true) => readsOf(noteId, [text(0, words, timeKnown ? at : null)], at)[0]!
  const first = read('a', 'Range from the overnight high to the London low. Triple top on the 15m, 4H FVG below. The 4H closed above the 0.79.', ct(14, '09:41'))
  const other = read('b', 'Asia low got swept, then a 5m MSS.', ct(15, '10:00'))
  const legacy = read('c', 'Triple top on the 15m with a 4H FVG under it. 4H candle closed over the 79%.', ct(10, '08:00'), false)
  const later = read('d', 'Overnight high to London low range again. 15m triple top right under the high, 4H FVG still below.', ct(18, '09:30'))
  const today = read('e', 'Overnight high to London low range. 15m triple top under the high. 4H closed back above the 0.79, 4H FVG below.', ct(17, '09:35'))
  const all = [first, other, legacy, later, today]

  it('finds the earlier reads that share most of what this one names, most alike first', () => {
    const found = similarReads(today, all)
    expect(found.map((match) => match.read.noteId)).toEqual(['a', 'c'])
    for (const match of found) {
      expect(match.score).toBeGreaterThanOrEqual(0.5)
      expect(match.shared).toBeGreaterThanOrEqual(4)
    }
    expect(found[0]!.score).toBeGreaterThan(found[1]!.score)
  })

  it('only reads written before it: never itself, never a later one; a read with no time only when its note is older', () => {
    expect(similarReads(today, all).map((match) => match.read.noteId)).not.toContain('d')
    expect(similarReads(first, all).map((match) => match.read.noteId)).toEqual(['c'])
    expect(similarReads(legacy, all)).toEqual([])
  })

  it('a timeframe or one shared word is not enough', () => {
    const thin = read('f', 'Something on the 4H, sweep of the lows maybe.', ct(16, '09:00'))
    expect(similarReads(thin, all)).toEqual([])
  })

  it('reads that name what a question names: the latest first when he asks for the last time', () => {
    const asked = readMarket('when did I last see a triple top?')!.features
    expect(askedLabels(asked)).toEqual(['Triple top'])
    expect(readsAbout(asked, all, true).map((match) => match.read.noteId)).toEqual(['d', 'e', 'a', 'c'])
    const close = readMarket('pull up my notes about a 4H close above the 0.79')!.features
    expect(askedLabels(close)).toEqual(['4H candle closed above fib 0.79'])
    expect(readsAbout(close, all, false).map((match) => match.read.noteId).sort()).toEqual(['a', 'c', 'e'])
  })

  it('what he wrote after a read: later that same Chicago day only, in the order written, three at most', () => {
    const entries = [
      text(0, 'Triple top on the 15m, 4H FVG below.', ct(14, '09:41')),
      text(1, 'It swept the internal liquidity first.', ct(14, '10:30')),
      text(2, 'Then it dumped into the London low.', ct(14, '11:10')),
      text(3, 'A line from the next morning.', ct(15, '08:00'))
    ]
    const [own] = readsOf('n', entries.slice(0, 1), ct(14, '09:00'))
    expect(laterEntries(entries, own!).map((entry) => entry.index)).toEqual([1, 2])
    expect(laterEntries(entries, { ...own!, timeKnown: false })).toEqual([])
  })
})

describe('the line under the note', () => {
  it('"last" is when he wrote the latest read; one from before times were kept says the day its note was made, never a time', async () => {
    // Through vi.importActual: the node project has no JSX, so its type check does not follow the view.
    const { seenLine } = await vi.importActual<{ seenLine: (matches: ReadMatch[]) => string }>('../../src/renderer/src/q/notes/SeenBefore')
    const timed = readsOf('a', [text(0, 'Triple top on the 15m, 4H FVG below.', ct(8, '09:41'))], ct(8, '09:00'))[0]!
    const old = readsOf('b', [text(0, 'Triple top on the 15m, 4H FVG below.', null)], ct(10, '07:00'))[0]!
    const match = (read: typeof timed) => ({ read, score: 1, shared: 5 })
    expect(seenLine([match(timed)])).toBe('q has seen this before · 1 earlier read, last Dec 8, 9:41 AM CT')
    expect(seenLine([match(timed), match(old)])).toBe('q has seen this before · 2 earlier reads, last in a note made Thu Dec 10 (time not known)')
  })
})

// ---------------------------------------------------------------- the one reader of his notes

const p = (words: string, at?: number): RichNode => ({ type: 'paragraph', ...(at === undefined ? {} : { attrs: { writtenAt: at } }), content: [{ type: 'text', text: words }] })
const docOf = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

function note(id: string, title: string | null, content: RichDoc, patch: Partial<Note> = {}): Note {
  return {
    id,
    kind: 'note',
    title,
    content,
    plainText: content.content?.map((block) => block.content?.map((child) => child.text ?? '').join('') ?? '').join('\n') ?? '',
    captions: '',
    tags: [],
    collapsed: false,
    createdAt: ct(10, '07:00'),
    updatedAt: ct(17, '10:00'),
    deletedAt: null,
    revision: 1,
    extra: {},
    ...patch
  }
}

describe('the collector (q/notes/collect.ts) sees only notes with q on, never one in the Trash', () => {
  const trades = note('t1', '12/14 trades', docOf(p('Triple top on the 15m, 4H FVG below.', ct(14, '09:41')), p('The 4H closed over the .79.', ct(14, '09:43'))))
  const read = note('r1', 'Market read', docOf(p('Triple top on the 15m under the high, 4H FVG below.', ct(17, '09:35')), p('4H closed back above the 0.79.', ct(17, '09:36'))))
  const lecture = note('l1', 'Order block lecture notes', docOf(p('Triple top on the 15m, 4H FVG below, closed above the 0.79.', ct(16, '19:00'))))
  const log = note('s1', 'Session log · Tue 15 Dec', docOf(p('09:31:10 — Asia low got swept.')), { extra: { sessionLog: '2026-12-15' } })
  const on = (n: Note): Note => ({ ...n, revision: n.revision + 1, extra: setQ(n, true, ct(17, '10:00')) })
  const off = (n: Note): Note => ({ ...n, revision: n.revision + 1, extra: setQ(n, false, ct(17, '10:00')) })
  const set = (...list: Note[]): void => {
    store.state = { ...store.state, notes: Object.fromEntries(list.map((n) => [n.id, n])) }
  }
  const noteIds = (): string[] => [...new Set(collect.allReads().map((r) => r.noteId))].sort()

  beforeEach(() => {
    store.state = { notes: {}, tab: 'notes', view: { mode: 'board' }, noteBesideQ: null }
  })

  it('a dated trades note and a session log are on by default; a read or a lecture note only when he switches it on', () => {
    set(trades, read, lecture, log)
    expect(collect.sharedCount()).toBe(2)
    expect(noteIds()).toEqual(['s1', 't1'])
    expect(collect.noteShared('r1')).toBe('off')
    expect(collect.readsIn('r1')).toBeNull()
    expect(collect.entriesIn('l1')).toBeNull()
    set(trades, on(read), lecture, log)
    expect(noteIds()).toEqual(['r1', 's1', 't1'])
    expect(collect.noteShared('r1')).toBe('on')
  })

  it('switched off, a note is gone from every result at once; switched on again, it is back', () => {
    // The hour he wrote it in. (A log's line is placed by the computer's own clock: in Tokyo it is on the 14th in Chicago too.)
    const thatHour = (): string[] => collect.entriesBetween(ct(14, '09:00'), ct(14, '10:00')).map(({ noteId }) => noteId)
    set(trades, on(read), log)
    expect(noteIds()).toContain('t1')
    expect(thatHour()).toEqual(['t1', 't1'])
    const offTrades = off(trades)
    set(offTrades, on(read), log)
    expect(noteIds()).not.toContain('t1')
    expect(collect.readAt('t1', ct(14, '09:41'), true)).toBeNull()
    expect(thatHour()).toEqual([])
    set(on(offTrades), on(read), log)
    expect(noteIds()).toContain('t1')
    expect(readWords(collect.readAt('t1', ct(14, '09:41'), true)!)).toBe('Triple top on the 15m, 4H FVG below.\nThe 4H closed over the .79.')
  })

  it('a note in the Trash, or deleted, gives nothing', () => {
    set({ ...trades, deletedAt: ct(17, '11:00') }, log)
    expect(noteIds()).toEqual(['s1'])
    set(log)
    expect(collect.noteShared('t1')).toBe('gone')
  })

  it('places the timed entries of shared notes in a window, a session log line by its own clock on its date', () => {
    set(trades, on(read), lecture, log)
    expect(collect.entriesBetween(ct(17, '09:30'), ct(17, '10:15')).map(({ noteId, entry }) => [noteId, entry.index, entry.at])).toEqual([
      ['r1', 0, ct(17, '09:35')],
      ['r1', 1, ct(17, '09:36')]
    ])
    const logDay = Date.UTC(2026, 11, 15)
    const logged = collect.entriesBetween(logDay - 86_400_000, logDay + 2 * 86_400_000).filter(({ noteId }) => noteId === 's1')
    expect(logged.map(({ entry }) => entry.atSource)).toEqual(['log-stamp'])
    // The lecture note is off: none of its entries are placed, though one is in the window.
    expect(collect.entriesBetween(ct(16, '18:00'), ct(16, '20:00'))).toEqual([])
  })

  it('works a note out again only when its revision changes', () => {
    set(trades, on(read))
    const before = collect.readsIn('t1')
    set(trades, on(read))
    expect(collect.readsIn('t1')).toBe(before)
    set({ ...trades, revision: 9, content: docOf(p('Asia low got swept.', ct(14, '09:41'))) }, on(read))
    expect(collect.readsIn('t1')).not.toBe(before)
    expect(collect.readsIn('t1')![0]!.features.map((f) => f.key)).toContain('sweep:level:asia-low')
  })

  it('"this" is the note he is in, else the one he was in when Q came to the front', () => {
    store.state = { ...store.state, noteBesideQ: 'r1' }
    expect(collect.besideQ()).toBe('r1')
    store.state = { ...store.state, view: { mode: 'note', noteId: 't1' } }
    expect(collect.besideQ()).toBe('t1')
    // A note open under the tabs that he did not come from is not "this".
    store.state = { ...store.state, tab: 'q', noteBesideQ: null }
    expect(collect.besideQ()).toBeNull()
    store.state = { ...store.state, tab: 'notes', view: { mode: 'board' } }
  })
})

// ---------------------------------------------------------------- opening a note at an entry

describe('Open puts the caret at the end of the entry', () => {
  // That the note already open stays open, and another one is behind it: open-notes.test.ts and keep.spec.ts.
  it('goes to the note, with the block and the character the entry ends at', async () => {
    // Through vi.importActual: the node project has no DOM, so its type check does not follow the editor's actions.
    const { openNoteAt } = await vi.importActual<{ openNoteAt: (noteId: string, entry: Pick<NoteEntry, 'index' | 'end'>) => Promise<void> }>('../../src/renderer/src/q/notes/open')
    app.did = []
    await openNoteAt('t1', { index: 2, end: 12 })
    expect(app.did).toEqual([['go', 't1', { blockIndex: 2, textOffset: 12 }]])
  })

  it('the end of an entry is counted as the caret counts: a list item after the ones before it, a line break not at all', async () => {
    const { entriesOf } = await import('@shared/noteEntries')
    const item = (words: string): RichNode => ({ type: 'listItem', content: [p(words, ct(17, '09:40'))] })
    const doc = docOf(p('First line', ct(17, '09:30')), { type: 'bulletList', content: [item('abc'), item('defg')] }, {
      type: 'paragraph',
      attrs: { writtenAt: ct(17, '09:50') },
      content: [{ type: 'text', text: 'two' }, { type: 'hardBreak' }, { type: 'text', text: 'lines' }]
    })
    expect(entriesOf(doc).map(({ index, end }) => [index, end])).toEqual([
      [0, 10],
      [1, 3],
      [1, 7],
      [2, 8]
    ])
  })
})

// ---------------------------------------------------------------- what a chat line keeps

describe('a chat line keeps ids only, and an older version reads it', () => {
  it('a line without the new fields parses as before; a line with them keeps them; a damaged one drops only itself', async () => {
    const { chatLine } = await vi.importActual<{ chatLine: import('zod').ZodType<Record<string, unknown>> }>('../../src/renderer/src/q/memory')
    const old = { id: 'l1', thread: 't', who: 'Q', text: 'Today · You won 1 of 2 trades with results.', at: 1, source: 'Built-in', evidence: 'win rate' }
    expect(chatLine.parse(old)).toEqual(old)
    const timeline = {
      from: ct(17, '09:30'),
      to: ct(17, '10:15'),
      label: 'Thu Dec 17 · 9:30–10:15 AM CT',
      items: [
        { kind: 'entry', at: ct(17, '09:35'), noteId: 'r1' },
        { kind: 'entry', at: ct(17, '09:35'), noteId: 'r1', n: 1 },
        { kind: 'picture', at: ct(17, '09:40'), noteId: 'r1', attachmentId: 'a1' },
        { kind: 'trade', at: ct(17, '09:42'), entryId: 'e1' },
        { kind: 'moment', at: ct(17, '09:50'), momentId: 'm1' }
      ]
    }
    const reads = { target: { noteId: 'r1', at: ct(17, '09:35') }, items: [{ noteId: 't1', at: ct(14, '09:41') }, { noteId: 'c1', at: ct(10, '07:00'), timeKnown: false }] }
    const line = { ...old, text: 'Thu Dec 17 · 9:30–10:15 AM CT · 1 note entry, 1 picture, 1 trade (1 said only), 1 Lab decision', timeline, reads }
    const kept = chatLine.parse(JSON.parse(JSON.stringify(line)))
    expect(kept).toEqual(line)
    // Ids and times only: no word of a note is in it.
    expect(JSON.stringify(kept)).not.toMatch(/triple|FVG|range/i)
    // A value it cannot read is dropped, and the line is kept; an item it cannot read drops only itself.
    expect(chatLine.parse({ ...old, timeline: { from: 1 } })).toEqual(old)
    expect(chatLine.parse({ ...old, timeline: { ...timeline, items: [{ kind: 'sound', at: 1 }, ...timeline.items] } })).toEqual({ ...old, timeline })
    expect(chatLine.parse({ ...old, reads: { target: { noteId: 7 }, items: [{ noteId: 'c1' }, ...reads.items] } })).toEqual({ ...old, reads: { items: reads.items } })
    // A read is kept by its note and time only: a long one (an old note of 201 blocks) keeps no list of blocks to outgrow.
    expect(chatLine.parse({ ...old, reads: { items: [{ noteId: 'c2', indexes: Array.from({ length: 201 }, (_, i) => i), at: ct(10, '07:00'), timeKnown: false }, reads.items[0]] } })).toEqual({
      ...old,
      reads: { items: [{ noteId: 'c2', at: ct(10, '07:00'), timeKnown: false }, reads.items[0]] }
    })
    // An older version, which knows neither field, reads the same line without them.
    const older = (chatLine as unknown as { omit: (keys: Record<string, true>) => import('zod').ZodType<Record<string, unknown>> }).omit({ timeline: true, reads: true })
    expect(older.parse(line)).toEqual({ ...old, text: line.text })
  })
})
