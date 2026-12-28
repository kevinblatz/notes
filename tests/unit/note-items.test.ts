/**
 * A picture and the words under it are one row in every list of what he wrote (q/notes/items.ts,
 * NoteItem.tsx): "Your notes" on a day's page, "Your notes around this trade" and Q's cards, each
 * drawn here as he sees it. A line stands at its own time in the part of the list it is of, so one from
 * after a trade's entry, or from another day, is never read as written when its picture was put in,
 * and a picture shows nowhere before it was there. Every note, trade and price here is made up.
 */
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { setQ } from '@shared/qSwitch'
import { parseTimeWindow, type TimeWindow } from '@shared/timeWindow'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry } from '@shared/trades/types'
import type { Note, RichDoc, RichNode } from '@shared/types'
import { within } from './pace'

const DAY = '2026-12-17'
/** A Chicago wall-clock time in December 2026 (CST, UTC-6). */
const ct = (clock: string, day = DAY): number => Date.parse(`${day}T${clock}:00-06:00`)
const NOW = ct('21:30')

const h = vi.hoisted(() => ({
  store: { notes: {} as Record<string, unknown>, view: { mode: 'board' } as unknown, noteBesideQ: null as string | null },
  trades: { loaded: true, loadError: null as string | null, config: {} as unknown, entries: {} as Record<string, unknown> },
  entries: [] as unknown[],
  moments: [] as unknown[],
  opened: [] as unknown[]
}))
vi.mock('../../src/renderer/src/lib/api', () => ({ api: {} }))
// Both listen to the window as they load, which node has not got; neither is what is looked at here.
vi.mock('../../src/renderer/src/components/ErrorBoundary', () => ({ ErrorBoundary: ({ children }: { children: unknown }) => children }))
vi.mock('../../src/renderer/src/q/notes/SaidToQ', () => ({ SaidToQ: ({ moment }: { moment: { text: string } }) => moment.text }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => h.store, useStore: () => undefined, appNow: () => NOW }))
vi.mock('../../src/renderer/src/state/actions', () => ({ goToNote: async () => {}, openImagePreview: (...args: unknown[]) => h.opened.push(args) }))
vi.mock('../../src/renderer/src/components/pictureMenu', () => ({ openNotePictures: (doc: RichDoc, nth: number, noteId: string) => h.opened.push([doc, nth, noteId]) }))
vi.mock('../../src/renderer/src/trades/store', () => ({ entryById: () => null, getTrades: () => h.trades, useTrades: (pick: (s: unknown) => unknown) => pick(h.trades) }))
vi.mock('../../src/renderer/src/trades/select', () => ({ allEntries: () => h.entries, useAllEntries: () => h.entries, useConfig: () => h.trades.config }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ openEntry: () => {} }))
vi.mock('../../src/renderer/src/q/research/moments', () => ({
  loadMoments: async () => {},
  readMoments: () => h.moments,
  useMoments: () => h.moments,
  useMomentsLoaded: () => true,
  useMomentError: () => ''
}))

// Through vi.importActual: the node project has no JSX or DOM, so its type check does not follow the renderer.
interface Row {
  order: number
}
interface Parts {
  early: Row[]
  rest: Row[]
  onTrades: Row[]
}
const { NoteRows } = await vi.importActual<{ NoteRows: FunctionComponent<{ items: readonly Row[]; all?: boolean }> }>('../../src/renderer/src/trades/day/YourNotes')
const { dayItems, partsOf } = await vi.importActual<{
  dayItems: (day: string, moments: unknown[]) => Row[]
  partsOf: (items: Row[], held: { open: number | null; held: ReadonlySet<string> }) => Parts
}>('../../src/renderer/src/q/notes/dayNotes')
const { NotesAroundTrade } = await vi.importActual<{ NotesAroundTrade: FunctionComponent<{ entry: Entry }> }>('../../src/renderer/src/q/notes/AroundTrade')
type Answer = { text: string; timeline?: { items: unknown[] }; reads?: { items: unknown[] } }
const { NoteAnswerCard } = await vi.importActual<{ NoteAnswerCard: FunctionComponent<Omit<Answer, 'text'> & { nav: unknown }> }>('../../src/renderer/src/q/notes/NoteCards')
const { timelineAnswer, readsAnswer } = await vi.importActual<{
  timelineAnswer: (window: TimeWindow) => Promise<Answer>
  readsAnswer: (question: string, lastLine: string | undefined, now: number) => Answer | null
}>('../../src/renderer/src/q/notes/answers')
const { entriesIn, itemOf } = await import('../../src/renderer/src/q/notes/collect')
const { openPictureAt } = await import('../../src/renderer/src/q/notes/open')

const p = (words: string, at?: number, editedAt?: number): RichNode => ({
  type: 'paragraph',
  ...(at === undefined ? {} : { attrs: { writtenAt: at, ...(editedAt === undefined ? {} : { editedAt }) } }),
  ...(words ? { content: [{ type: 'text', text: words }] } : {})
})
const EMPTY = p('')
const chart = (id: string, at?: number, caption = ''): RichNode => ({ type: IMAGE_NODE, attrs: { attachmentId: `chart-${id}`, caption, ...(at === undefined ? {} : { writtenAt: at }) } })

let revision = 1
function keep(id: string, content: RichNode[], patch: Partial<Note> = {}, on = true): void {
  const note: Note = { id, kind: 'note', title: '12/17 trades', content: { type: 'doc', content }, plainText: '', captions: '', tags: [], collapsed: false, createdAt: ct('06:00'), updatedAt: NOW, deletedAt: null, revision: revision++, extra: {}, ...patch }
  h.store = { ...h.store, notes: { ...h.store.notes, [id]: { ...note, extra: { ...note.extra, ...setQ(note, on, ct('06:00')) } } } }
}
/** An MES long out of his file: in at 9:31, out at 9:40. */
function trade(id = 't1', tIn = ct('09:31'), tOut = ct('09:40')): Entry {
  const config = h.trades.config as ReturnType<typeof defaultJournalConfig>
  return { id, revision: 1, createdAt: tIn, updatedAt: tOut, deletedAt: null, data: { ...newEntryData(tIn, config), draft: false, day: DAY, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 31, exitMin: 9 * 60 + 40, imported: { source: 'tradesyncer', at: tOut, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut } } }
}

/** The rows of a list as they read: "9:28 | [a] | swept the low". */
const rowsIn = (html: string): string[] =>
  [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map(([row]) =>
    row
      .replace(/<img[^>]*chart-(\w+)[^>]*>/g, '[$1]')
      .replace(/<svg[\s\S]*?<\/svg>/g, '')
      .replace(/<[^>]+>/g, '|')
      .replace(/&#x27;/g, "'")
      .split('|')
      .map((words) => words.trim())
      .filter((words) => words && words !== 'Open' && words !== 'Open note')
      .join(' | ')
  )
const day = (items: readonly Row[], all = false): string[] => rowsIn(renderToStaticMarkup(createElement(NoteRows, { items, all })))
const around = (entry = trade()): string[] => rowsIn(renderToStaticMarkup(createElement(NotesAroundTrade, { entry })))
const card = ({ timeline, reads }: Answer): string[] => rowsIn(renderToStaticMarkup(createElement(NoteAnswerCard, { timeline, reads, nav: {} })))
const between = async (words: string): Promise<string[]> => card(await timelineAnswer(parseTimeWindow(words, NOW) as TimeWindow))

const zone = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'America/Chicago'
})
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})
beforeEach(() => {
  h.store = { notes: {}, view: { mode: 'board' }, noteBesideQ: null }
  h.trades = { ...h.trades, config: defaultJournalConfig('America/Chicago', ct('06:00')) }
  h.entries = []
  h.moments = []
  h.opened = []
})

describe('a picture and the words under it are one row', () => {
  const MORNING = [p('one idea at a time', ct('08:02')), chart('a', ct('08:52')), p('swept the low', ct('08:52')), p('waiting on the retest', ct('08:54')), p('no hurry', ct('08:54')), EMPTY, p('water', ct('08:56'))]

  it('on the day, at the picture’s time: a line says its own when its minute is another than the one above it', () => {
    keep('n1', MORNING)
    expect(day(dayItems(DAY, []))).toEqual(['8:02 | one idea at a time', '8:52 | [a] | swept the low | waiting on the retest | 8:54 | no hurry', '8:56 | water'])
  })

  it('around a trade, and in what Q says happened: the same rows, in each list’s own clock', async () => {
    keep('n1', MORNING)
    expect(around(trade('t1', ct('09:10'), ct('09:20')))).toEqual([
      '8:52 AM CT | before entry | [a] | swept the low | waiting on the retest | 8:54 AM CT | no hurry',
      '8:56 AM CT | before entry | water'
    ])
    expect(await between('what happened between 8:00 and 9:00')).toEqual([
      '8:02 AM CT | Note | one idea at a time',
      '8:52 AM CT | Picture | [a] | swept the low | waiting on the retest | 8:54 AM CT | no hurry',
      '8:56 AM CT | Note | water'
    ])
  })

  it('pictures with nothing between them share the words under the last, and the caption he typed comes first', () => {
    keep('n1', [chart('a', ct('10:11')), chart('b', ct('10:12'), 'the 5m'), p('same idea on both', ct('10:13'))])
    expect(day(dayItems(DAY, []))).toEqual(['10:11 | [a] | [b] | 10:12 | the 5m | same idea on both | 10:13'])
    expect(around(trade('t1', ct('10:20'), ct('10:30')))).toEqual(['10:11 AM CT | before entry | [a] | [b] | the 5m | 10:12 AM CT | same idea on both | 10:13 AM CT'])
  })

  it('words above a picture, and words after two empty lines, stand alone; a picture without words too', () => {
    keep('n1', [p('above it', ct('10:00')), chart('a', ct('10:01')), EMPTY, EMPTY, p('loose', ct('10:02'))])
    expect(day(dayItems(DAY, []))).toEqual(['10:00 | above it', '10:01 | [a] | 12/17 trades', '10:02 | loose'])
  })

  it('a line changed later says so beside itself, and nothing else in the row does', () => {
    keep('n1', [chart('a', ct('09:20')), p('long off the gap', ct('09:21')), p('stop under the wick, moved it', ct('09:22'), ct('14:14'))])
    expect(day(dayItems(DAY, []))).toEqual(['9:20 | [a] | long off the gap | 9:21 | stop under the wick, moved it | 9:22 | written later, 2:14 PM CT'])
    expect(around()).toEqual(['9:20 AM CT | before entry | [a] | long off the gap | 9:21 AM CT | stop under the wick, moved it | 9:22 AM CT | written later, 2:14 PM CT'])
  })

  it('a picture opens large as it does in the note, among its others; one that is gone opens alone', async () => {
    keep('n1', [chart('a', ct('09:20')), { type: 'blockquote', content: [chart('b', ct('09:21')), chart('c', ct('09:22'))] }, chart('d', ct('09:23'))])
    const pictures = entriesIn('n1')!
    await openPictureAt('n1', pictures[2]!)
    expect(h.opened).toEqual([[expect.objectContaining({ type: 'doc' }), 2, 'n1']])
    keep('n1', [p('all gone', ct('09:20'))])
    await openPictureAt('n1', pictures[2]!)
    expect(h.opened[1]).toEqual(['chart-c', ''])
  })

  it('a paste of thousands of lines under a picture: one row, its first lines, all of them once he asks', () => {
    keep('n1', [chart('a', ct('09:20')), ...Array.from({ length: 3000 }, (_, i) => p(`line ${i + 1}`, ct('09:21')))])
    const items = dayItems(DAY, [])
    const began = performance.now()
    expect(day(items)).toEqual(['9:20 | [a] | line 1 | 9:21 | line 2 | line 3 | line 4 | line 5'])
    expect(performance.now() - began).toBeLessThan(within(500))
    expect(renderToStaticMarkup(createElement(NoteRows, { items }))).toContain('Show all 3001')
    expect(day(items, true)[0]).toContain('line 3000')
  })
})

describe('a line stands where he wrote it, never where its picture is', () => {
  it('a line from after the entry is never in the row from before it, though its picture was there before', async () => {
    keep('n1', [chart('a', ct('09:28')), p('long off the gap', ct('09:29')), p('added here', ct('09:35')), p('should have held it', ct('09:50'))])
    expect(around()).toEqual([
      '9:28 AM CT | before entry | [a] | long off the gap | 9:29 AM CT',
      '9:35 AM CT | in the trade | [a] | 9:28 AM CT | added here',
      '9:50 AM CT | after exit | [a] | 9:28 AM CT | should have held it'
    ])
    // Q's answer has the trade itself among the rows: what he wrote after it stands after it, and says whose words they are.
    h.entries = [trade()]
    expect(await between('what happened between 9:00 and 10:00')).toEqual([
      '9:28 AM CT | Picture | [a] | long off the gap | 9:29 AM CT',
      expect.stringMatching(/^9:31 AM CT \| Trade \| /),
      '9:35 AM CT | Note | Under your 9:28 AM chart you wrote | [a] | added here | should have held it | 9:50 AM CT'
    ])
  })

  it('what he told Q in between parts them too: “I’m in” stands before the line he wrote after it', async () => {
    keep('n1', [chart('a', ct('09:28')), p('long off the gap', ct('09:29')), p('added here', ct('09:35'))])
    h.moments = [{ id: 'm1', kind: 'entry', at: ct('09:31'), writtenAt: ct('09:31'), text: "I'm in." }]
    const rows = await between('what happened between 9:00 and 10:00')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toContain("I'm in.")
    expect(rows[2]).toBe('9:35 AM CT | Note | Under your 9:28 AM chart you wrote | [a] | added here')
  })

  it('a picture put in later never shows beside the line from before it, on either side of the entry', () => {
    keep('n1', [chart('late', ct('09:36')), p('long off the gap', ct('09:29'))])
    expect(around()).toEqual(['9:29 AM CT | before entry | long off the gap', '9:36 AM CT | in the trade | [late]'])
    // Both from before it: one row, at the picture's time, the line with its own.
    keep('n1', [chart('late', ct('09:30')), p('long off the gap', ct('09:29'))])
    expect(around()).toEqual(['9:30 AM CT | before entry | [late] | long off the gap | 9:29 AM CT'])
  })

  it('two pictures of one set on either side of the entry: each where it was put in, the words with the one of their part', () => {
    keep('n1', [chart('a', ct('09:28')), chart('b', ct('09:33')), p('same idea on both', ct('09:34'))])
    expect(around()).toEqual(['9:28 AM CT | before entry | [a]', '9:33 AM CT | in the trade | [b] | same idea on both | 9:34 AM CT'])
  })

  it('the lines from after the open under a chart from before it: the chart stands with the morning, and beside them at its own time', () => {
    keep('n1', [chart('a', ct('08:10')), p('watching the low', ct('08:12')), p('they took it', ct('09:05'))])
    const parts = partsOf(dayItems(DAY, []), { open: ct('08:30'), held: new Set() })
    expect(day(parts.early)).toEqual(['8:10 | [a] | watching the low | 8:12'])
    expect(day(parts.rest)).toEqual(['9:05 | [a] | 8:10 | they took it'])
  })

  it('a line of another day stands on that day, beside the chart of the day before; the chart is on its own day only', async () => {
    keep('n1', [chart('a', ct('14:50', '2026-12-16')), p('gave it all back', ct('14:52', '2026-12-16')), p('still the level that matters', ct('08:40'))])
    expect(day(dayItems('2026-12-16', []))).toEqual(['14:50 | [a] | gave it all back | 14:52'])
    expect(day(dayItems(DAY, []))).toEqual(['8:40 | [a] | Wed Dec 16, 14:50 | still the level that matters'])
    expect(await between('what happened today between 8:00 and 9:00')).toEqual(['8:40 AM CT | Note | Under your Dec 16, 2:50 PM chart you wrote | [a] | still the level that matters'])
    // Saturday's words are on Friday's page, and stand by themselves there too.
    keep('n1', [chart('a', ct('14:50', '2026-12-18')), p('gave it all back', ct('14:52', '2026-12-18')), p('it was the news', ct('10:05', '2026-12-19'))])
    expect(day(dayItems('2026-12-18', []))).toEqual(['14:50 | [a] | gave it all back | 14:52', '10:05 | [a] | Fri Dec 18, 14:50 | it was the news'])
  })

  it('a picture or a line without a time is given none: in a session log it stands under the line above it', () => {
    keep('log', [p('08:31:10 — swept', ct('08:31')), chart('old'), p('from before times were kept'), chart('a', ct('09:20')), p('no time of its own')], { title: 'Session log · Thu 17 Dec', extra: { sessionLog: DAY } })
    expect(day(dayItems(DAY, []))).toEqual(['8:31 | swept', '[old] | from before times were kept', '9:20 | [a] | no time of its own'])
    // In any other note it is on no day, and its picture is not said to have been there first.
    keep('n2', [chart('old'), p('they took the low', ct('10:00'))])
    expect(day(dayItems(DAY, [])).at(-1)).toBe('10:00 | they took the low')
  })
})

describe('Q’s earlier reads', () => {
  const READ = 'Triple top on the 15m, 4H FVG below.'

  it('words under a picture are shown with it, and Q says that they stand under it, never what it shows', () => {
    keep('n1', [chart('a', ct('08:52')), p(READ, ct('08:55')), p('waiting on the retest', ct('08:56')), EMPTY, EMPTY, p('water', ct('08:57'))])
    const answer = readsAnswer('when did I last see a triple top?', undefined, NOW)!
    expect(answer.text).toContain('The latest is from Dec 17, 8:55 AM CT, under your 8:52 AM chart.')
    expect(answer.text).not.toMatch(/\babout your\b/)
    expect(card(answer)[0]).toContain(`Dec 17, 8:55 AM CT | Under your 8:52 AM chart you wrote | [a] | ${READ}\nwaiting on the retest | water`)
  })

  it('a read under many charts shows the first of them, and that there is more', () => {
    keep('n1', Array.from({ length: 6 }, (_, i) => [chart(String(i + 1), ct(`09:${10 + i * 5}`)), p(i ? `line ${i + 1}` : READ, ct(`09:${11 + i * 5}`))]).flat())
    const [row] = card(readsAnswer('when did I last see a triple top?', undefined, NOW)!)
    expect(row!.match(/\[\d\]/g)).toEqual(['[1]', '[2]', '[3]'])
    expect(row).toContain('line 3 | …')
  })

  it('what he wrote later that day under a chart has it too', () => {
    keep('n1', [p(READ, ct('08:55')), chart('a', ct('11:10')), p('out, nice and clean', ct('11:12'))])
    expect(card(readsAnswer('when did I last see a triple top?', undefined, NOW)!)[0]).toContain('Later that day | [a] | 11:12 AM CT | out, nice and clean')
  })
})

describe('q off on the note', () => {
  it('nothing of it shows anywhere: no row, no words, no picture beside them, and an old answer has none either', async () => {
    const his = [chart('a', ct('09:28')), p('Triple top on the 15m, 4H FVG below.', ct('09:29')), p('added here', ct('09:35'))]
    keep('n1', his)
    const old = await timelineAnswer(parseTimeWindow('what happened between 9:00 and 10:00', NOW) as TimeWindow)
    const reads = readsAnswer('when did I last see a triple top?', undefined, NOW)!
    const [picture, line] = entriesIn('n1')!
    expect(itemOf('n1', line!)).toEqual({ pictures: [picture], words: [line, entriesIn('n1')![2]] })
    keep('n1', his, {}, false)
    expect([day(dayItems(DAY, [])), around(), await between('what happened between 9:00 and 10:00')]).toEqual([[], [], []])
    expect(card(old).join(' ')).not.toMatch(/\[a\]|Triple|added|Under your/)
    expect(card(reads).join(' ')).not.toMatch(/\[a\]|Triple|added|Under your/)
    expect(itemOf('n1', line!)).toBeNull()
    await openPictureAt('n1', picture!)
    expect(h.opened).toEqual([['chart-a', '']])
  })
})
