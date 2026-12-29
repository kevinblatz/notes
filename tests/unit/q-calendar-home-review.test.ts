/**
 * The calendar is home (docs/Q.md "The calendar is home"), after review: the cases the first tests
 * left out. His notes quoted in a draft are context, never his words about the trade, also with
 * lines of his among them or their first line taken away; Similar setups takes only his market
 * reads written, and never changed, before the entry since the session before closed, worked out
 * from the notes as they stood then, and sees them when it picks a trade; Behavior reads his own answers only (none the app gave, no
 * warning to himself, no rating as hours, no payout refused), and his later word counts where a
 * check-in he saved before and the page differ; the weekday review opens the day he just traded;
 * no reminder asks him for a lesson; notes around a setup he did not take, or inside a typed entry
 * minute, are placed as they are; and a paste of thousands of lines is shown and keyed one by one.
 * Every word and number here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../src/renderer/src/lib/images', () => ({
  importImageFile: async () => {
    throw new Error('not in node')
  }
}))
const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown>, view: { mode: 'board' } as unknown, noteBesideQ: null as string | null } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
const ui = vi.hoisted(() => ({ tab: 'trades', opened: [] as string[] }))
vi.mock('../../src/renderer/src/state/actions', () => ({
  switchTab: async (tab: string) => {
    ui.tab = tab
    return true
  },
  toast: () => undefined,
  editorFor: () => null,
  goToNote: async () => undefined
}))
const journalStore = vi.hoisted(() => ({ config: null as unknown }))
vi.mock('../../src/renderer/src/trades/store', () => ({ entryById: () => null, getTrades: () => ({ config: journalStore.config, entries: {}, loaded: true }) }))
vi.mock('../../src/renderer/src/trades/actions', () => ({
  ensureJournalLoaded: async () => true,
  closePages: () => ui.opened.push('close'),
  openDay: (day: string) => ui.opened.push('day ' + day)
}))
// Similar setups reads Q's Moments from IndexedDB, which node has not got.
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => [] }))

import type { AnyExtension } from '@tiptap/core'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { CT } from '@shared/bias/clock'
import { sanitizeDoc } from '@shared/content'
import { setQ } from '@shared/qSwitch'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { FileFill, ParsedFile } from '@shared/trades/import/types'
import { planImport } from '@shared/trades/import/plan'
import { isSaidOnly } from '@shared/trades/math'
import { blankQuotedNotes, chatText, NOTES_AROUND_HEADER, quotedCounts, withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry } from '@shared/trades/reader/read'
import { newEntryData } from '@shared/trades/reader/apply'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { momentOf, tradingDayAt } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import type { Note, RichDoc, RichNode } from '@shared/types'
import { journal as importingJournal } from './trades/fixtures'
import { within } from './pace'

const { buildExtensions } = await vi.importActual<{ buildExtensions: (options: { onSubmit: () => void; createdAt?: () => number | null }) => AnyExtension[] }>(
  '../../src/renderer/src/components/editor/extensions'
)
const collect = await import('../../src/renderer/src/q/notes/collect')
const { firstShown, placeOf, rowKey, SHOWN, tradeSpan } = await import('../../src/renderer/src/q/notes/around')
const { prepareThought, receipt } = await import('../../src/renderer/src/q/capture/thought')
const { dayFacts } = await import('../../src/renderer/src/q/behavior/calendar')
const { pageSays, report, settle } = await import('../../src/renderer/src/q/behavior/report')
const { emptyCheckins, tradeKey } = await import('../../src/renderer/src/q/behavior/checkins')
const { indexJournal, reportEvidence } = await import('../../src/renderer/src/q/insights/model')
const { indexMarks, savedSetup } = await import('../../src/renderer/src/q/matches/model')
const { chooseReference, hasEvidence, references } = await import('../../src/renderer/src/q/matches/references')
const { notesBeforeEntry } = await vi.importActual<{ notesBeforeEntry: (config: JournalConfig) => (at: number) => readonly string[] }>('../../src/renderer/src/q/matches/search')
const { openReviewedDay, openTradingDay, reviewedDay } = await vi.importActual<{
  openReviewedDay: (at: number) => Promise<boolean>
  openTradingDay: (at: number) => Promise<boolean>
  reviewedDay: (at: number, zone: string) => string
}>('../../src/renderer/src/q/reviewReminder')
type Notice = { key: string; text: string; to: 'stats' | 'review' | 'today' }
type WatchEvidence = { loaded: boolean; weekly: string; todayCount: number; lossStreak: number; reminder: string | null }
type WatchPrefs = { daily: boolean; clock: string; watchTime: boolean; coach: boolean; limit: number; streak: number }
// Through vi.importActual: it opens pages in the window, whose code the node project's type check does not follow.
const { watchNotices } = await vi.importActual<{ watchNotices: (at: number, ev: WatchEvidence, prefs: WatchPrefs) => Notice[] }>('../../src/renderer/src/q/watch')

const MINUTE = 60_000
const NEW_YORK = 'America/New_York'
const DAY = '2026-12-17'
/** A Chicago wall-clock time (CST, UTC-6) on `day`, seconds allowed. */
const ct = (clock: string, day = DAY): number => Date.parse(`${day}T${clock.length === 5 ? clock + ':00' : clock}-06:00`)
const config = defaultJournalConfig(CT, ct('08:00'))
const quoted = (...lines: string[]): string => [NOTES_AROUND_HEADER, ...lines].join('\n')

const p = (words: string, at?: number, editedAt?: number): RichNode => ({
  type: 'paragraph',
  ...(at === undefined ? {} : { attrs: { writtenAt: at, ...(editedAt === undefined ? {} : { editedAt }) } }),
  content: [{ type: 'text', text: words }]
})
const picture = (attachmentId: string, at: number): RichNode => ({ type: 'noteImage', attrs: { attachmentId, width: 400, caption: '', naturalWidth: 800, naturalHeight: 450, writtenAt: at } })
const docOf = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })
let revision = 1
/** A note with q on, by his own hand. */
function note(id: string, content: RichDoc): Note {
  const made: Note = { id, kind: 'note', title: 'Market read', content, plainText: '', captions: '', tags: [], collapsed: false, createdAt: ct('06:00'), updatedAt: ct('11:00'), deletedAt: null, revision: revision++, extra: {} }
  return { ...made, extra: setQ(made, true, ct('06:00')) }
}
const setNotes = (...list: Note[]): void => {
  store.state = { ...store.state, notes: Object.fromEntries(list.map((n) => [n.id, n])) }
}

/** An MES long his copier's file brought, on `day`: in at `tIn`, out sixteen minutes later. */
function fileTrade(id: string, tIn: number, patch: Partial<EntryData> = {}, zone = CT, cfg = config): Entry {
  const tOut = tIn + 16 * MINUTE
  const clock = (ms: number): number => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms))
    return Number(parts.find((x) => x.type === 'hour')!.value) * 60 + Number(parts.find((x) => x.type === 'minute')!.value)
  }
  const data: EntryData = {
    ...newEntryData(tIn, cfg),
    draft: false,
    day: tradingDayAt(tIn, zone),
    entryMin: clock(tIn),
    exitMin: clock(tOut),
    instrument: 'MES',
    direction: 'long',
    rawText: '',
    imported: { source: 'tradesyncer', at: tOut, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut },
    ...patch
  }
  return { id, revision: 1, createdAt: tIn, updatedAt: tOut, deletedAt: null, data }
}

beforeEach(() => {
  store.state = { notes: {}, view: { mode: 'board' }, noteBesideQ: null }
  ui.opened = []
  journalStore.config = config
})

// ---------------------------------------------------------------- [0] his notes, quoted, are context

describe('his notes quoted in Add context with Q are context, never his words about the trade', () => {
  /** "Log this trade. Long MES at 9:42 after the London sweep.": said only, told at 9:50. */
  const said = (cfg = config, words = 'Long MES at 9:42 after the London sweep.'): EntryData => prepareThought(words, ct('09:50'), cfg, null).data

  it('a note that says he passed on a short leaves the said-only trade a trade, and puts no tag on it', () => {
    const before = said()
    expect(before).toMatchObject({ kind: 'trade', missed: false, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42 })
    const block = quoted('9:30 AM CT, before entry: Thought about a short at the high, passed on it.', '9:50 AM CT, after entry: Felt FOMO, chased the NQ off the low.')
    const next = prepareThought(block, ct('16:00'), config, null, before)
    expect(next.warning).toBeUndefined()
    expect(next.data).toMatchObject({ kind: 'trade', missed: false, instrument: 'MES', direction: 'long', entryMin: 9 * 60 + 42 })
    expect(isSaidOnly(next.data)).toBe(true)
    // His notes are on the trade's words, as he sent them; none of their words became a tag.
    expect(next.data.rawText).toBe(before.rawText + '\n' + block)
    expect(next.data.states).toEqual(before.states)
    expect(next.data.mistakes).toEqual(before.mistakes)
    expect(next.data.confluences).toEqual(before.confluences)
    expect(receipt(next.data, config, true)).toContain('Added to the same trade in Trades. It stays said only')
  })

  it('a note whose time is a minute off, or a Chicago time on a New York journal, still saves on the same trade', () => {
    const before = said()
    const minuteOff = prepareThought(quoted('9:43 AM CT, in the trade: In long at 9:43 off the FVG.'), ct('16:00'), config, null, before)
    expect(minuteOff.warning).toBeUndefined()
    expect(minuteOff.data).toMatchObject({ entryMin: 9 * 60 + 42, missed: false })
    const york = defaultJournalConfig(NEW_YORK, ct('08:00'))
    const told = said(york, 'Long MES at 10:42 after the London sweep.')
    expect(told.entryMin).toBe(10 * 60 + 42)
    const chicago = prepareThought(quoted('9:42 AM CT, at entry: Entered long MES at 9:42 off the sweep.'), ct('16:00'), york, null, told)
    expect(chicago.warning).toBeUndefined()
    expect(chicago.data.entryMin).toBe(10 * 60 + 42)
    // Another market or the other side in his notes stands against nothing either.
    const other = prepareThought(quoted('9:44 AM CT, in the trade: MNQ short looked better, at 9:44.'), ct('16:00'), config, null, before)
    expect(other.warning).toBeUndefined()
    expect(other.data).toMatchObject({ instrument: 'MES', direction: 'long' })
  })

  it('his own words beside the block are read as ever: before it, after it, or after its first line', () => {
    const before = said()
    const after = prepareThought(quoted('9:30 AM CT, before entry: Thought about a short at the high, passed on it.') + '\nFelt rushed on the entry.', ct('16:00'), config, null, before)
    expect(after.data.states.map((s) => s.id)).toContain('impatient')
    expect(after.data.missed).toBe(false)
    // His own "I sat it out", after the block, is his: the setup was not taken.
    const sat = prepareThought(quoted('9:44 AM CT, in the trade: Long from the FVG.') + '\nActually I sat it out.', ct('16:00'), config, null, before)
    expect(sat.data.missed).toBe(true)
    expect(blankQuotedNotes('Before.\n' + quoted('9:30 AM CT, before entry: x') + ' tail')).toBe('Before.\n' + ' '.repeat(NOTES_AROUND_HEADER.length) + '\n' + ' '.repeat('9:30 AM CT, before entry: x tail'.length))
    // Every offset is kept.
    const text = 'Long MES.\n' + quoted('9:30 AM CT, before entry: a', 'and 3 more entries on the trade\'s page.') + '\nMy own line.'
    expect(blankQuotedNotes(text).length).toBe(text.length)
    expect(withoutQuotedNotes(text)).toBe('Long MES.\nMy own line.')
    expect(quotedCounts(text)).toEqual([4])
  })

  it('read again, on the trade’s page or by the import, the quoted lines still say nothing: the import confirms the trade', () => {
    const block = quoted('8:30 AM CT, before entry: Missed the NQ long off the low.', '9:20 AM CT, after exit: Sat out the afternoon, NQ short bias.')
    const reading = readEntry('Long MES after the London low sweep, entered at 10:10\n' + block, readerContext(defaultJournalConfig(), [], Date.UTC(2026, 11, 1, 22), null))
    expect(reading.notTaken).toBeUndefined()
    expect(reading.named.markets).toEqual(['MES'])
    expect(reading.suggestions.some((s) => s.field === 'missed')).toBe(false)
    // The said-only trade, its notes added, and the copier's file of that day: it is the trade on file.
    const A1 = 'DEMO-000000-01'
    const T0 = Date.UTC(2026, 11, 1, 14, 30)
    const at = (minutes: number): number => T0 + minutes * MINUTE
    const york = defaultJournalConfig()
    const told = prepareThought('Long MES after the London low sweep, entered at 10:10', at(45), york, null).data
    const withNotes = prepareThought(block, at(300), york, null, told)
    expect(withNotes.warning).toBeUndefined()
    const entry: Entry = { id: 'said-1', revision: 2, createdAt: at(45), updatedAt: at(300), deletedAt: null, data: sanitizeEntryData({ ...withNotes.data, day: '2026-12-01', said: { at: at(45), via: 'typed' } }, at(300)) }
    expect(entry.data.missed).toBe(false)
    let fillId = 0
    const fill = (t: number, side: 'buy' | 'sell', price: number): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty: 1, price: Math.round(price * 10_000), fillId: String(++fillId), orderId: null, feeCents: null })
    const file: ParsedFile = { kind: 'fills', name: 'fills.csv', accounts: [A1], fills: [fill(at(40), 'buy', 7412), fill(at(44), 'sell', 7421.25)], orders: [], pairs: [], rows: 2, skipped: 0, warnings: [], zoned: false, completeFrom: null }
    const importing = importingJournal()
    importing.accounts[0]!.platformIds = [A1]
    let leg = 0
    const plan = planImport([file], { entries: [entry], config: importing }, { now: at(400), newId: () => 'leg-' + ++leg })
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', 'said-1']])
  })

  it('Behavior reads no stop-out, target or rating from them', () => {
    const trade = fileTrade('trade-quoted', ct('09:42'), { rawText: 'Long MES off the FVG.\n' + quoted('9:58 AM CT, after exit: Got stopped out on the NQ short, confidence 2/5.', '10:05 AM CT, after exit: Hit my target on the ES runner.') })
    expect(pageSays(trade.data)).toEqual({})
    const own = { ...trade.data, rawText: trade.data.rawText + '\nGot stopped out, confidence 3/5.' }
    expect(pageSays(own)).toEqual({ exit: 'stopped', confidence: 3 })
  })

  it('Q’s chat keeps how many entries he quoted, never their words', () => {
    const text = 'Anything to work on here?\n' + quoted('9:20 AM CT, before entry: Drew the range from the overnight high.', '9:44 AM CT, in the trade: Holding, stop below the low.')
    expect(chatText(text)).toBe('Anything to work on here?\nMy notes around this trade · 2 entries, kept in my notes')
    expect(chatText('No notes in this one.')).toBe('No notes in this one.')
  })
})

describe('his notes stay quoted when he types among them, takes the first line away, or it comes after words of his', () => {
  const said = (cfg = config, words = 'Long MES at 9:42 after the London sweep.'): EntryData => prepareThought(words, ct('09:50'), cfg, null).data
  const PASSED = 'Thought about a short at the high, passed on it.'

  it('a line of his own between two quoted lines: the quoted lines after it are still quoted, for every reader', () => {
    const before = said()
    const text = quoted('9:20 AM CT, before entry: Drew the range from the overnight high.', 'This is the one I meant.', `9:30 AM CT, before entry: ${PASSED}`)
    const next = prepareThought(text, ct('16:00'), config, null, before)
    expect(next.warning).toBeUndefined()
    expect(next.data).toMatchObject({ kind: 'trade', missed: false, entryMin: 9 * 60 + 42 })
    expect(isSaidOnly(next.data)).toBe(true)
    // Another minute or another market in a quoted line after his stands against nothing.
    const minute = prepareThought(quoted('9:20 AM CT, before entry: Drew the range.', 'Good read.', '9:44 AM CT, in the trade: In long at 9:44 off the FVG.'), ct('16:00'), config, null, before)
    expect(minute.warning).toBeUndefined()
    expect(minute.data.entryMin).toBe(9 * 60 + 42)
    const market = prepareThought(quoted('9:20 AM CT, before entry: Drew the range.', 'Good read.', '9:44 AM CT, in the trade: MNQ short looked better.'), ct('16:00'), config, null, before)
    expect(market.warning).toBeUndefined()
    expect(market.data).toMatchObject({ instrument: 'MES', direction: 'long' })
    // His own line is his; the chat and the replay bookmark keep it, and how many entries, never theirs.
    expect(withoutQuotedNotes(text)).toBe('This is the one I meant.')
    expect(chatText(text)).toBe('My notes around this trade · 2 entries, kept in my notes\nThis is the one I meant.')
    expect(quotedCounts(text)).toEqual([2])
    // Behavior reads no stop-out or rating from a quoted line after a line of his.
    const page = pageSays({ ...before, rawText: before.rawText + '\n' + quoted('9:20 AM CT, before entry: Drew the range.', 'Notes from today:', '9:58 AM CT, after exit: Got stopped out on the NQ short, confidence 2/5.') })
    expect(page).toEqual({})
    // "and 3 more entries…" under the first line is quoted wherever it is, and counted.
    const more = quoted('9:20 AM CT, before entry: a', 'My line.', '9:30 AM CT, before entry: b', '', "and 3 more entries on the trade's page.")
    expect(withoutQuotedNotes(more)).toBe('My line.')
    expect(quotedCounts(more)).toEqual([5])
  })

  it('read again by the import, a block with a line of his among its lines still says nothing: the import confirms the said-only trade', () => {
    const A1 = 'DEMO-000000-01'
    const T0 = Date.UTC(2026, 11, 1, 14, 30)
    const at = (minutes: number): number => T0 + minutes * MINUTE
    const york = defaultJournalConfig()
    const told = prepareThought('Long MES after the London low sweep, entered at 10:10', at(45), york, null).data
    const block = quoted('10:02 AM CT, before entry: Watching the low.', 'This is the read I traded.', `9:58 AM CT, before entry: ${PASSED}`)
    const withNotes = prepareThought(block, at(300), york, null, told)
    expect(withNotes.warning).toBeUndefined()
    expect(receipt(withNotes.data, york, true)).toContain('Added to the same trade in Trades. It stays said only')
    const entry: Entry = { id: 'said-1', revision: 2, createdAt: at(45), updatedAt: at(300), deletedAt: null, data: sanitizeEntryData({ ...withNotes.data, day: '2026-12-01', said: { at: at(45), via: 'typed' } }, at(300)) }
    expect(entry.data.missed).toBe(false)
    let fillId = 0
    const fill = (t: number, side: 'buy' | 'sell', price: number): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty: 1, price: Math.round(price * 10_000), fillId: String(++fillId), orderId: null, feeCents: null })
    const file: ParsedFile = { kind: 'fills', name: 'fills.csv', accounts: [A1], fills: [fill(at(40), 'buy', 7412), fill(at(44), 'sell', 7421.25)], orders: [], pairs: [], rows: 2, skipped: 0, warnings: [], zoned: false, completeFrom: null }
    const importing = importingJournal()
    importing.accounts[0]!.platformIds = [A1]
    let leg = 0
    const plan = planImport([file], { entries: [entry], config: importing }, { now: at(400), newId: () => 'leg-' + ++leg })
    expect(plan.entries.map((item) => [item.action, item.entryId])).toEqual([['fills', 'said-1']])
  })

  it('a line of his own after the block and an empty line is his, even when it starts with a place: “At entry: …”', () => {
    const before = said()
    const text = quoted('9:20 AM CT, before entry: Drew the range from the overnight high.', '', 'At entry: I felt rushed and anxious.')
    expect(withoutQuotedNotes(text)).toBe('At entry: I felt rushed and anxious.')
    const next = prepareThought(text, ct('16:00'), config, null, before)
    expect(next.data.states.map((s) => s.id)).toEqual(expect.arrayContaining(['anxious']))
    // Right under a quoted line, with its time taken out, a line keeps its entry's place: still quoted.
    expect(withoutQuotedNotes(quoted('9:20 AM CT, before entry: a', 'in the trade: b'))).toBe('')
  })

  it('the first line taken away: lines in an entry’s own form are his notes still, for the reader and for Q’s chat', () => {
    const before = said()
    const lines = ['9:20 AM CT, before entry: Drew the range from the overnight high.', `9:30 AM CT, before entry: ${PASSED}`].join('\n')
    const next = prepareThought(lines, ct('16:00'), config, null, before)
    expect(next.warning).toBeUndefined()
    expect(next.data.missed).toBe(false)
    expect(isSaidOnly(next.data)).toBe(true)
    expect(chatText(lines)).toBe('My notes around this trade · 2 entries, kept in my notes')
    const asked = 'What should I have done differently here?\n' + lines
    expect(chatText(asked)).toBe('What should I have done differently here?\nMy notes around this trade · 2 entries, kept in my notes')
    expect(withoutQuotedNotes(asked)).toBe('What should I have done differently here?')
    // With its date, or written later.
    expect(withoutQuotedNotes('Dec 16, 11:40 PM CT, before entry: Gap down.\n10:10 AM CT, after exit (written later, 2:14 PM CT): Cut it early.\nMine.')).toBe('Mine.')
    // A time of his own in his words is not one of them.
    expect(withoutQuotedNotes('Entered at 9:42 AM CT, at the low.')).toBe('Entered at 9:42 AM CT, at the low.')
  })

  it('the first line after words of his on its line (“My trade · …”, as Learn puts it): his words stay, theirs do not', () => {
    const block = quoted('9:20 AM CT, before entry: Drew the range from the overnight high.', '9:44 AM CT, in the trade: Holding, stop below the low.')
    const text = 'Help me check my reading of Sweeps and liquidity pools.\nMy trade · ' + block
    expect(chatText(text)).toBe('Help me check my reading of Sweeps and liquidity pools.\nMy trade · My notes around this trade · 2 entries, kept in my notes')
    expect(withoutQuotedNotes(text)).toBe('Help me check my reading of Sweeps and liquidity pools.\nMy trade ·')
    expect(blankQuotedNotes(text).length).toBe(text.length)
    // Cut off inside a line, the rest of that line is quoted too.
    const cut = text.slice(0, text.indexOf('stop below'))
    expect(chatText(cut)).not.toContain('Holding')
  })
})

// ---------------------------------------------------------------- [1] [11] [2] Similar setups

describe('Similar setups: his market reads that day, written and never changed before the entry, and only about this trade', () => {
  type ExtensionEditor = Editor
  const opened: ExtensionEditor[] = []
  afterEach(() => {
    for (const made of opened.splice(0)) made.destroy()
    vi.useRealTimers()
  })
  /** The note as the app's editor writes it, with its clock at `ms` for every key he presses. */
  function write(lines: Array<[number, string]>): RichDoc {
    vi.useFakeTimers({ toFake: ['Date'] })
    const e = new Editor({ extensions: buildExtensions({ onSubmit() {} }), content: docOf({ type: 'paragraph' }) })
    e.view.updateState(e.state.reconfigure({ plugins: e.extensionManager.plugins }))
    opened.push(e)
    const dispatch = (act: (state: EditorState) => ReturnType<EditorState['tr']['insertText']>): void => e.view.dispatch(act(e.state))
    dispatch((state) => state.tr.setSelection(TextSelection.create(state.doc, 1)))
    for (const [ms, words] of lines) {
      vi.setSystemTime(ms)
      dispatch((state) => closeHistory(state.tr.insertText(words)))
    }
    vi.useRealTimers()
    return sanitizeDoc(e.getJSON() as RichDoc)
  }

  it('words added to a line within five minutes of starting it, after the entry, never count before it', () => {
    // Begun at 9:39, three minutes before the 9:42 fill; finished at 9:43, after it.
    const content = write([
      [ct('09:39'), 'Watching the 5m FVG'],
      [ct('09:43'), '; in long, then IFVG formed and stopped out']
    ])
    expect(content.content![0]!.attrs).toEqual({ writtenAt: ct('09:39') })
    setNotes(note('n-grace-01', content))
    const trade = fileTrade('trade-grace', ct('09:42'))
    const j = indexJournal([trade], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)
    expect(notesBeforeEntry(config)(ct('09:42'))).toEqual([])
    expect(savedSetup(trade, j, config, undefined, indexMarks([]), notesBeforeEntry(config))!.tags).toEqual([])
    // Begun more than five minutes before the fill and left alone, it counts.
    setNotes(note('n-grace-02', write([[ct('09:30'), 'Watching the 5m FVG below']])))
    expect(notesBeforeEntry(config)(ct('09:42'))).toEqual(['Watching the 5m FVG below'])
  })

  it('a read from the morning counts for an afternoon trade; another day’s, another market’s or the other side’s does not', () => {
    setNotes(
      note('n-morning-1', docOf(p('15m FVG below, liquidity sweep of the Asia low.', ct('07:30')))),
      note('n-nq-short-1', docOf(p('NQ short off the 1h FVG, bearish order flow.', ct('09:00')))),
      note('n-yesterday', docOf(p('Swept the London high, 4H FVG above.', ct('10:00', '2026-12-16')))),
      note('n-plain-001', docOf(p('Lunch at noon, kids at three.', ct('08:00'))))
    )
    const trade = fileTrade('trade-afternoon', ct('13:00'))
    const j = indexJournal([trade], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)
    expect(notesBeforeEntry(config)(ct('13:00'))).toEqual(['15m FVG below, liquidity sweep of the Asia low.', 'NQ short off the 1h FVG, bearish order flow.'])
    const tags = savedSetup(trade, j, config, undefined, indexMarks([]), notesBeforeEntry(config))!.tags
    expect(tags).toEqual(expect.arrayContaining(['15m', 'FVG']))
    expect(tags).not.toContain('1h')
    // An MNQ short at the same time takes the NQ read, and the MES read names no market: it is its too.
    const short = fileTrade('trade-mnq-short', ct('13:00'), { instrument: 'MNQ', direction: 'short', imported: { source: 'tradesyncer', at: ct('13:16'), contract: 'MNQZ6', trades: [{ account: 'Sample-1', key: 'mnq' }], tIn: ct('13:00'), tOut: ct('13:16') } })
    const shortTags = savedSetup(short, j, config, undefined, indexMarks([]), notesBeforeEntry(config))!.tags
    expect(shortTags).toEqual(expect.arrayContaining(['1h', 'FVG']))
  })

  it('his reads for a trade begin at the close of the session before: the evening and the 4–5 PM halt count, that afternoon’s session does not', () => {
    setNotes(
      note('n-evening', docOf(p('Asia low swept, 4H FVG below.', ct('18:10', '2026-12-16')))),
      note('n-halt-01', docOf(p('London high swept, 1h FVG above.', ct('16:30', '2026-12-16')))),
      note('n-session', docOf(p('NY AM high swept, 15m FVG above.', ct('15:30', '2026-12-16'))))
    )
    const evening = ['London high swept, 1h FVG above.', 'Asia low swept, 4H FVG below.']
    expect(notesBeforeEntry(config)(ct('09:00'))).toEqual(evening)
    // On a New York journal the session closes at the same moment (5 PM there).
    expect(notesBeforeEntry(defaultJournalConfig(NEW_YORK, ct('08:00')))(ct('09:00'))).toEqual(evening)
    // Written in the halt, a read counts for the evening session's trades.
    setNotes(note('n-halt-02', docOf(p('Swept the London high, 15m FVG above for the evening.', ct('16:40', '2026-12-16')))))
    for (const cfg of [config, defaultJournalConfig(NEW_YORK, ct('08:00'))]) expect(notesBeforeEntry(cfg)(ct('17:20', '2026-12-16'))).toEqual(['Swept the London high, 15m FVG above for the evening.'])
  })

  it('Monday’s reads begin at Friday’s close: his weekend prep counts, Friday’s session does not', () => {
    setNotes(
      note('n-friday-1', docOf(p('Swept the Asia low, 4H FVG below.', ct('10:00', '2026-12-18')))),
      note('n-weekend', docOf(p('Weekly prep: 4H FVG below, expecting a sweep of the Friday low.', ct('14:00', '2026-12-20')))),
      note('n-sunday-1', docOf(p('Gap up, 15m FVG below.', ct('17:30', '2026-12-20'))))
    )
    const monday = ['Weekly prep: 4H FVG below, expecting a sweep of the Friday low.', 'Gap up, 15m FVG below.']
    expect(notesBeforeEntry(config)(ct('09:00', '2026-12-21'))).toEqual(monday)
    expect(notesBeforeEntry(defaultJournalConfig(NEW_YORK, ct('08:00')))(ct('09:00', '2026-12-21'))).toEqual(monday)
    // From Friday 4 PM CT: a read written after Friday's close counts too.
    setNotes(note('n-friday-2', docOf(p('Friday close: 1h FVG below, Asia low next.', ct('16:05', '2026-12-18')))))
    expect(notesBeforeEntry(config)(ct('09:00', '2026-12-21'))).toEqual(['Friday close: 1h FVG below, Asia low next.'])
  })

  it('a line he wrote after the entry decides nothing about what he had read before it: below, above or between his lines', () => {
    const trade = fileTrade('trade-912', ct('09:12'))
    const j = indexJournal([trade], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)
    const asOf = (): { reads: readonly string[]; tags: string[] } => ({ reads: notesBeforeEntry(config)(ct('09:12')), tags: savedSetup(trade, j, config, undefined, indexMarks([]), notesBeforeEntry(config))!.tags })
    // How he felt at 9:00 is no market read; market words he wrote at 9:18, after the entry, do not make it one.
    setNotes(note('n-later-a', docOf(p('Feeling FOMO and anxious this morning.', ct('09:00')))))
    const feeling = asOf()
    expect(feeling).toEqual({ reads: [], tags: [] })
    setNotes(note('n-later-a', docOf(p('Feeling FOMO and anxious this morning.', ct('09:00')), p('15m FVG got filled, swept the Asia low.', ct('09:18')))))
    expect(asOf()).toEqual(feeling)
    // A heading typed above his 9:00 read at 9:15 takes nothing away.
    setNotes(note('n-later-b', docOf(p('15m FVG below, liquidity sweep of the Asia low.', ct('09:00')))))
    const read = asOf()
    expect(read.reads).toEqual(['15m FVG below, liquidity sweep of the Asia low.'])
    expect(read.tags).toEqual(expect.arrayContaining(['15m', 'FVG']))
    setNotes(note('n-later-b', docOf({ type: 'heading', attrs: { level: 2, writtenAt: ct('09:15') }, content: [{ type: 'text', text: 'ES Thursday' }] }, p('15m FVG below, liquidity sweep of the Asia low.', ct('09:00')))))
    expect(asOf()).toEqual(read)
    // A line put between two of his lines after the entry splits nothing: they are one read, as they were.
    const together = docOf(p('Feeling FOMO and anxious.', ct('09:00')), p('15m FVG below, swept the Asia low.', ct('09:05')))
    setNotes(note('n-later-c', together))
    expect(notesBeforeEntry(config)(ct('09:40'))).toEqual(['Feeling FOMO and anxious.\n15m FVG below, swept the Asia low.'])
    setNotes(note('n-later-c', docOf(p('Feeling FOMO and anxious.', ct('09:00')), p('Stopped out, should have waited.', ct('09:45')), p('15m FVG below, swept the Asia low.', ct('09:05')))))
    expect(notesBeforeEntry(config)(ct('09:40'))).toEqual(['Feeling FOMO and anxious.\n15m FVG below, swept the Asia low.'])
  })

  it('a trade whose only pre-entry context is a read in his notes is ready: chosen, with its terms, like one with a Before picture', () => {
    setNotes(note('n-only-read', docOf(p('15m FVG below, liquidity sweep of the Asia low.', ct('09:20')))))
    const trade = fileTrade('trade-only-notes', ct('09:42'))
    const j = indexJournal([trade], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)
    const list = references([trade], CT, ct('16:00', '2026-12-18'))
    const chosen = chooseReference(list, undefined, j, config, undefined, [], notesBeforeEntry(config))!
    expect(chosen.ref.entry.id).toBe('trade-only-notes')
    expect(chosen.setup!.tags).toEqual(expect.arrayContaining(['15m', 'FVG']))
    expect(hasEvidence(chosen.setup)).toBe(true)
    // Switched off, the trade has nothing from before the fill again.
    setNotes({ ...note('n-only-read', docOf(p('15m FVG below, liquidity sweep of the Asia low.', ct('09:20')))), extra: { q: { on: false, at: ct('12:00') } }, revision: 500 })
    expect(hasEvidence(chooseReference(list, undefined, j, config, undefined, [], notesBeforeEntry(config))!.setup)).toBe(false)
  })
})

// ---------------------------------------------------------------- [3] [9] Behavior

describe('Behavior counts his own answers, and his later word where a check-in and the page differ', () => {
  const now = momentOf('2026-12-31', 15 * 60, CT)
  const run = (entries: Entry[], cfg: JournalConfig = config, notes = emptyCheckins()) =>
    report({ config: cfg, journal: indexJournal(entries, cfg, '2026-12-31', now, CT), entries, moments: [], notes, now })
  const tracking = { ...config, profile: { ...config.profile, trackRules: true } }

  it('a rule the app answered by itself, or any rule followed, says nothing of when he entered', () => {
    const worked = fileTrade('worked', ct('09:42'), { r: 100, rules: [{ ruleId: 'time-window', text: 'Inside my time window', answer: 'followed', origin: { from: 'default' } }] })
    const own = fileTrade('own', ct('10:30'), { r: -50, rules: [{ ruleId: 'risk-planned', text: 'Risk as planned', answer: 'followed' }] })
    const r = run([worked, own], tracking)
    expect(r.taken.map((d) => d.id).sort()).toEqual(['own', 'worked'])
    for (const d of r.taken) {
      expect(d.timing).toBeUndefined()
      expect(d.flags).not.toContain('Entry on plan')
    }
    expect(r.groups.timing.map((g) => g.items.length)).toEqual([0, 0, 0])
    // His Entered late tag still marks the entry.
    const late = fileTrade('late', ct('11:00'), { r: 100, mistakes: [{ id: 'late-entry' }] })
    expect(run([late], tracking).taken[0]!.timing).toBe('late')
  })

  it('a check-in he saved after the trade last changed counts over the page; a page changed after it counts over it; each difference is listed', () => {
    const tagged = fileTrade('tagged', ct('09:42'), { r: 150, mistakes: [{ id: 'revenge' }, { id: 'early-entry' }], rawText: 'Confidence 5/5. Hit my target.' })
    const page = pageSays(tagged.data)
    expect(page).toEqual({ revenge: true, exit: 'on plan', timing: 'early', confidence: 5 })
    const checkin = { at: tagged.updatedAt + MINUTE, revenge: 'no' as const, exit: 'cut early' as const, timing: 'late' as const, confidence: 2, feeling: 'Calm' as const }
    const later = settle(page, checkin, tagged.updatedAt)
    expect(later).toMatchObject({ revenge: false, noRevenge: true, exit: 'cut early', timing: 'late', confidence: 2, confidenceFrom: 'check-in' })
    expect(later.differs.map((d) => [d.field, d.checkin, d.page, d.counts])).toEqual([
      ['revenge', 'No revenge', 'Revenge', 'check-in'],
      ['exit', 'Exit cut early', 'Exit on plan', 'check-in'],
      ['timing', 'Entry late', 'Entry early', 'check-in'],
      ['confidence', 'Confidence 2/5', 'Confidence 5/5', 'check-in']
    ])
    const earlier = settle(page, { ...checkin, at: tagged.updatedAt - MINUTE }, tagged.updatedAt)
    expect(earlier).toMatchObject({ revenge: true, noRevenge: false, exit: 'on plan', timing: 'early', confidence: 5, confidenceFrom: 'words' })
    expect(earlier.differs.every((d) => d.counts === 'page')).toBe(true)
    // In Behavior: the check-in saved after the page counts, and its feeling goes with the page's.
    const notes = emptyCheckins()
    notes.trades[tradeKey(tagged)] = checkin
    const d = run([tagged], config, notes).taken[0]!
    expect(d).toMatchObject({ revenge: false, exit: 'cut early', earlyExit: true, timing: 'late', confidence: 2, confidenceFrom: 'check-in', mood: ['Calm'] })
    expect(d.flags).toEqual(expect.arrayContaining(['No revenge', 'Cut early', 'Entry late', 'Confidence 2/5']))
    // The trade changed after it (he edited the page): the page counts.
    notes.trades[tradeKey(tagged)] = { ...checkin, at: tagged.updatedAt - MINUTE }
    const e = run([tagged], config, notes).taken[0]!
    expect(e).toMatchObject({ revenge: true, exit: 'on plan', timing: 'early', confidence: 5, confidenceFrom: 'words', mood: ['Calm'] })
  })

  it('hours of sleep: where the day’s page and a day check-in both give them, the later counts', () => {
    const page: Entry = {
      id: 'day-2026-12-17',
      revision: 1,
      createdAt: ct('07:00'),
      updatedAt: ct('07:00'),
      deletedAt: null,
      data: { ...newEntryData(ct('07:00'), config), draft: false, kind: 'day', day: DAY, rawText: '', legs: [], rules: [], dayNotes: { morning: 'Slept 5 hours.', writeUps: [] } }
    }
    const trade = fileTrade('slept', ct('09:42'), { r: 100 })
    const runWith = (at: number) => {
      const notes = emptyCheckins()
      notes.days['America/Chicago|' + DAY] = { at, sleep: 8 }
      return report({ config, journal: indexJournal([trade], config, '2026-12-31', now, CT), entries: [trade], days: { [DAY]: page }, moments: [], notes, now }).taken[0]!.sleep
    }
    expect(runWith(ct('08:00'))).toBe(8)
    expect(runWith(ct('06:00'))).toBe(5)
  })
})

// ---------------------------------------------------------------- [6] what a day's page says (sleep ratings [7] and payouts [12]: q-calendar-home.test.ts)

describe('a day’s page: how he is, said outright; a warning to himself is not', () => {
  const dayPage = (morning: string, about = ''): Entry => ({
    id: 'day-x',
    revision: 1,
    createdAt: ct('07:00'),
    updatedAt: ct('07:00'),
    deletedAt: null,
    data: { ...newEntryData(ct('07:00'), config), draft: false, kind: 'day', day: DAY, rawText: about, legs: [], rules: [], dayNotes: { morning, writeUps: [] } }
  })

  it.each([
    ['Watch out for FOMO at the open.', []],
    ['Careful of FOMO at the open.', []],
    ['Beware of FOMO.', []],
    ['FOMO kills, wait for the sweep.', []],
    ['Stay patient, let it come to me.', []],
    ['Last week I was anxious all week.', []],
    ['Avoid revenge and FOMO today.', []],
    ['No FOMO today, feeling calm.', ['Calm']],
    ['Feeling tired. Watch out for FOMO at the open.', ['Tired']],
    ['Slept 5 hours, feeling tired.', ['Tired']],
    // A state said outright stays, with an aim or a reminder after it in the same sentence.
    ['Feeling anxious, need to slow down.', ['Anxious']],
    ['Tired, keep size small today.', ['Tired']],
    ['Feeling calm, waiting for the open.', ['Calm']],
    ['Feeling confident, will only take A+ setups.', ['Confident']],
    ['Anxious about CPI, staying small.', ['Anxious']],
    ['Feeling focused - stay patient at the open.', ['Focused']],
    ['Am I anxious, or just tired?', []],
    // A warning, or another day, holds for the list after it: only what he says he feels now is kept.
    ['Last week I was anxious, tired and rushed.', []],
    ['Avoid FOMO, revenge, rushed entries.', []],
    ['Watch out for FOMO, getting anxious and overtrading.', []],
    ['Need to slow down, feeling anxious.', ['Anxious']],
    ['Avoid FOMO today, I’m tired.', ['Tired']]
  ])('the plan “%s” says he goes into the day %j', (morning, feelings) => {
    expect(dayFacts(dayPage(morning), config).feelings).toEqual(feelings)
  })
})

// ---------------------------------------------------------------- [5] [8] reminders

describe('reminders: the weekday review opens the day he just traded, and none asks him for a lesson', () => {
  /** Tuesday 15 December 2026 on Chicago's clock. */
  const tue = (clock: string): number => ct(clock, '2026-12-15')

  it('from 5 PM CT the trading day has moved on; the review is still the day he traded, on a Chicago or New York journal', () => {
    expect(tradingDayAt(tue('18:30'), CT)).toBe('2026-12-16')
    for (const zone of [CT, NEW_YORK]) {
      expect(reviewedDay(tue('18:30'), zone)).toBe('2026-12-15')
      expect(reviewedDay(tue('17:00'), zone)).toBe('2026-12-15')
      expect(reviewedDay(tue('16:05'), zone)).toBe('2026-12-15')
      expect(reviewedDay(ct('19:00', '2026-12-17'), zone)).toBe('2026-12-17')
      expect(reviewedDay(ct('18:30', '2026-12-18'), zone)).toBe('2026-12-18')
    }
  })

  it('its button opens that day’s page in Trades; a reminder about today’s trades opens today’s', async () => {
    expect(await openReviewedDay(tue('18:30'))).toBe(true)
    expect(ui.tab).toBe('trades')
    expect(ui.opened).toEqual(['close', 'day 2026-12-15'])
    ui.opened = []
    journalStore.config = defaultJournalConfig(NEW_YORK, tue('08:00'))
    expect(await openReviewedDay(tue('18:30'))).toBe(true)
    expect(ui.opened).toEqual(['close', 'day 2026-12-15'])
    ui.opened = []
    expect(await openTradingDay(tue('10:15'))).toBe(true)
    expect(ui.opened).toEqual(['close', 'day 2026-12-15'])
  })

  it('a mistake tagged on his last two trades is said as it is, with today’s page; only the loss limit asks a question', () => {
    const chased = (id: string, tIn: number, r: number) => fileTrade(id, tIn, { r, outcome: r > 0 ? 'win' : 'loss', mistakes: [{ id: 'chased', origin: { from: 'words', key: 'mistake:chased' } }] })
    const today = '2026-12-15'
    const j = indexJournal([chased('a', tue('09:35'), 100), chased('b', tue('10:05'), 50)], config, today, tue('10:30'), CT)
    const ev = reportEvidence(j, '')
    expect(ev.reminder).toBe('You tagged Chased on your last two trades today. They are on today’s page in Trades.')
    const prefs = { daily: true, clock: '10:30', watchTime: false, coach: true, limit: 0, streak: 0 }
    const due = watchNotices(tue('10:30'), { ...ev, loaded: true }, prefs)
    expect(due.map((n) => [n.key, n.to])).toEqual([
      ['2026-12-15-review', 'review'],
      ['2026-12-15-rule', 'today']
    ])
    for (const n of due) expect(n.text).not.toMatch(/\?/)
    // The trade and loss limits: only the loss limit ends with a question to pause on.
    const limits = watchNotices(tue('10:30'), { ...ev, loaded: true, todayCount: 3, lossStreak: 2 }, { ...prefs, limit: 3, streak: 2 })
    expect(limits.filter((n) => n.text.endsWith('?')).map((n) => n.key)).toEqual(['2026-12-15-loss'])
    expect(watchNotices(ct('10:30', '2026-12-19'), { ...ev, loaded: true }, prefs)).toEqual([])
  })
})

describe('a day the market is closed', () => {
  // What an older version's reminder of his best hour went by is still in its evidence and his choices: it is not read.
  const ev: WatchEvidence & Record<string, unknown> = { loaded: true, weekly: 'This week · 6 trades', bestHour: '10:00', bestHourNote: 'made up', clock: CT, todayCount: 4, lossStreak: 3, reminder: 'made up too' }
  const prefs: WatchPrefs = { daily: true, clock: '16:05', watchTime: true, coach: true, limit: 3, streak: 2 }
  const keys = (day: string, clock: string): string[] => watchNotices(ct(clock, day), ev, prefs).map((n) => n.key.slice(day.length + 1))

  it('no reminder comes: Christmas, New Year’s Day, Good Friday, the weekend', () => {
    for (const day of ['2026-12-25', '2027-01-01', '2026-04-03', '2026-12-19', '2026-12-20']) for (const clock of ['10:00', '16:05']) expect(keys(day, clock), day).toEqual([])
    // Every other weekday, half days too, at the time he set.
    for (const day of ['2026-12-24', '2026-12-31', '2026-11-26', '2026-11-27', '2026-12-21']) expect(keys(day, '16:05'), day).toEqual(['review', 'limit', 'loss'])
    // At ten, the hour once called his best, no more than at any other time.
    expect(keys('2026-12-24', '10:00')).toEqual(['limit', 'loss'])
  })

  it('the week is gone through on its last trading day', () => {
    const weekly = (day: string): boolean => watchNotices(ct('16:05', day), ev, prefs)[0]!.text.includes('This week')
    expect(['2026-12-18', '2026-12-24', '2026-12-31', '2026-11-27'].map(weekly)).toEqual([true, true, true, true])
    expect(['2026-12-17', '2026-12-23', '2026-12-30', '2026-11-26'].map(weekly)).toEqual([false, false, false, false])
  })
})

// ---------------------------------------------------------------- [13] [14] [15] the trade's page

describe('notes around a trade on its page: placed as they are, keyed one by one, shown a page at a time', () => {
  it('a setup he did not take has no trade to be in: before, at or after the setup', () => {
    const missed = fileTrade('missed-1', ct('09:42'), { imported: null, missed: true, exitMin: null })
    const span = tradeSpan(missed.data, CT)!
    expect(span).toEqual({ tIn: ct('09:42'), tOut: null, exact: false, missed: true })
    expect(placeOf(ct('09:41:59'), span)).toBe('before the setup')
    expect(placeOf(ct('09:42:30'), span)).toBe('at the setup')
    expect(placeOf(ct('09:50'), span)).toBe('after the setup')
  })

  it('inside an entry minute he typed, a note is at entry: the fill may have come later in that minute', () => {
    const typed = fileTrade('typed-1', ct('09:42'), { imported: null })
    const span = tradeSpan(typed.data, CT)!
    expect(span.exact).toBe(false)
    expect(placeOf(ct('09:42:30'), span)).toBe('at entry')
    expect(placeOf(ct('09:43'), span)).toBe('in the trade')
    // To the second from his file, inside the trade.
    expect(placeOf(ct('09:42:30'), tradeSpan(fileTrade('file-1', ct('09:42')).data, CT)!)).toBe('in the trade')
  })

  it('a trade’s notes cost the entries of its stretch, not every entry of every note', () => {
    // 750 days of notes, 150 timed lines each: one trade's stretch holds a few of them.
    const notes: Note[] = []
    for (let d = 0; d < 750; d++) {
      const day = new Date(Date.UTC(2024, 0, 1) + d * 86_400_000).toISOString().slice(0, 10)
      notes.push(note(`n-day-${String(d).padStart(4, '0')}`, docOf(...Array.from({ length: 150 }, (_, i) => p(`Line ${i + 1} of the day.`, ct('06:00', day) + i * 2 * MINUTE)))))
    }
    setNotes(...notes)
    const trade = fileTrade('trade-many', ct('09:42', '2025-06-03'))
    const first = collect.notesAroundTrade(trade.data, config)
    expect(first.length).toBeGreaterThan(0)
    expect(first.every((item) => item.entry.at >= ct('09:12', '2025-06-03') && item.entry.at <= ct('10:28', '2025-06-03'))).toBe(true)
    // Counted, not timed: each entry of the stretch is placed among its twins with a key, and an
    // entry outside it is passed over (on a busy machine a time says little).
    const keyed = vi.spyOn(Map.prototype, 'set')
    try {
      expect(collect.notesAroundTrade(trade.data, config)).toEqual(first)
      expect(keyed.mock.calls.length).toBeLessThan(1_000)
    } finally {
      keyed.mockRestore()
    }
  })

  it('two pictures put in at one moment, and a paste of thousands of lines, each have a key of their own, worked out in one pass', () => {
    setNotes(note('n-pics-001', docOf(picture('a-pic-0001', ct('09:45')), picture('a-pic-0002', ct('09:45')), p('Out.', ct('09:50')))))
    const trade = fileTrade('trade-pics', ct('09:42'))
    const items = collect.notesAroundTrade(trade.data, config)
    expect(items.map((item) => item.entry.attachmentId ?? item.entry.text)).toEqual(['a-pic-0001', 'a-pic-0002', 'Out.'])
    expect(new Set(items.map(rowKey)).size).toBe(3)
    // One paste writes every line at one moment: placed one by one in one pass, never each against all the others.
    const lines = 12_000
    setNotes(note('n-paste-01', docOf(...Array.from({ length: lines }, (_, i) => p(`Pasted line ${i + 1}`, ct('09:45'))))))
    collect.notesAroundTrade(trade.data, config)
    const started = performance.now()
    const pasted = collect.notesAroundTrade(trade.data, config)
    const took = performance.now() - started
    expect(pasted).toHaveLength(lines)
    expect(pasted.map((item) => item.n)).toEqual(Array.from({ length: lines }, (_, i) => i))
    expect(new Set(pasted.map(rowKey)).size).toBe(lines)
    expect(took).toBeLessThan(within(200))
    // The page shows the first of them, and the rest on Show all.
    expect(firstShown(pasted, false)).toMatchObject({ more: lines - SHOWN })
    expect(firstShown(pasted, false).shown).toHaveLength(SHOWN)
    expect(firstShown(pasted, true)).toMatchObject({ more: 0 })
    expect(firstShown(items, false)).toEqual({ shown: items, more: 0 })
  })
})
