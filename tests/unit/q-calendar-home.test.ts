/**
 * The calendar is home; Q works in the background (docs/Q.md "The calendar is home"). Q asks him
 * for nothing the calendar holds: no check-in on a trade or a day, no question at review time, no
 * plan, mood, mistake or lesson. Behavior reads the trade's and the day's pages in Trades, and a
 * check-in he saved before still counts where they say nothing. His notes count with his trades:
 * the entries of his notes with q on, written around a trade, are listed on its page, go into Q's
 * review drafts with their times, and the ones written before the entry are part of what Similar
 * setups compares. A note is never a trade. Every word and number here is made up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CT } from '@shared/bias/clock'
import { setQ } from '@shared/qSwitch'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { NOTES_AROUND_DEFAULT, notesAroundOf } from '@shared/trades/notesAround'
import { newEntryData } from '@shared/trades/reader/apply'
import { sanitizeJournalConfig } from '@shared/trades/sanitize'
import { momentOf } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import type { Note, RichDoc, RichNode } from '@shared/types'

const store = vi.hoisted(() => ({ state: { notes: {} as Record<string, unknown>, view: { mode: 'board' } as unknown, noteBesideQ: null as string | null } }))
vi.mock('../../src/renderer/src/state/store', () => ({ getState: () => store.state, useStore: () => undefined, appNow: () => Date.now() }))
const ui = vi.hoisted(() => ({ tab: 'trades', navigated: [] as Array<[string, Record<string, unknown>]>, toasts: [] as string[], provider: 'off', opened: [] as string[] }))
vi.mock('../../src/renderer/src/state/actions', () => ({
  switchTab: async (tab: string) => {
    ui.tab = tab
    return true
  },
  toast: (text: string) => ui.toasts.push(text),
  editorFor: () => null,
  returnToBoard: async () => true,
  openNote: () => undefined
}))
const journal = vi.hoisted(() => ({ entries: {} as Record<string, unknown>, config: null as unknown }))
vi.mock('../../src/renderer/src/trades/store', () => ({
  entryById: (id: string) => journal.entries[id] ?? null,
  getTrades: () => ({ config: journal.config, entries: journal.entries, loaded: true })
}))
vi.mock('../../src/renderer/src/trades/actions', () => ({
  ensureJournalLoaded: async () => true,
  closePages: () => ui.opened.push('close'),
  openDay: (day: string) => ui.opened.push('day ' + day)
}))
vi.mock('../../src/renderer/src/trades/select', () => ({ todayOf: () => '2026-12-17' }))
const qState = vi.hoisted(() => ({ busy: '', draft: '', images: [] as string[], flow: '' }))
vi.mock('../../src/renderer/src/q/memory', () => ({
  q: () => qState,
  navigate: (screen: string, extra: Record<string, unknown>) => ui.navigated.push([screen, extra]),
  startThread: () => undefined
}))
vi.mock('../../src/renderer/src/q/QProvider', () => ({ getStatus: async () => ({ provider: ui.provider }) }))
// Similar setups reads Q's Moments from IndexedDB, which node has not got.
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => [] }))

const collect = await import('../../src/renderer/src/q/notes/collect')
const { aroundWindow, draftLines, laterText, NOTES_AROUND_HEADER, placeCounts, placeOf, tradeSpan } = await import('../../src/renderer/src/q/notes/around')
// Through vi.importActual: the node project has no DOM, so its type check does not follow these into the window's code.
const { reviewWithQ } = await vi.importActual<{ reviewWithQ: (id: string, action?: 'review' | 'append') => Promise<void> }>('../../src/renderer/src/q/review')
const { openReviewedDay, reviewReminder } = await vi.importActual<{ openReviewedDay: (at: number) => Promise<boolean>; reviewReminder: (weekday: number, weekly: string) => string }>(
  '../../src/renderer/src/q/reviewReminder'
)
const { missingDetail, receipt, thought } = await import('../../src/renderer/src/q/capture/thought')
const { dayFacts, payoutOf, saysExitOnPlan, saysStopped, sleepOf } = await import('../../src/renderer/src/q/behavior/calendar')
const { report } = await import('../../src/renderer/src/q/behavior/report')
const { emptyCheckins, dayKey, tradeKey } = await import('../../src/renderer/src/q/behavior/checkins')
const { indexJournal, reportEvidence, teachingMoment } = await import('../../src/renderer/src/q/insights/model')
const { indexMarks, savedSetup } = await import('../../src/renderer/src/q/matches/model')
const { notesBeforeEntry } = await vi.importActual<{ notesBeforeEntry: (config: JournalConfig) => ((at: number) => readonly string[]) | undefined }>('../../src/renderer/src/q/matches/search')

const MINUTE = 60_000
const DAY = '2026-12-17'
/** A Chicago wall-clock time on Dec 17 2026 (CST, UTC-6), seconds allowed. */
const ct = (clock: string, day = DAY): number => Date.parse(`${day}T${clock.length === 5 ? clock + ':00' : clock}-06:00`)
const config = defaultJournalConfig(CT, ct('08:00'))

const p = (words: string, at?: number, editedAt?: number): RichNode => ({
  type: 'paragraph',
  ...(at === undefined ? {} : { attrs: { writtenAt: at, ...(editedAt === undefined ? {} : { editedAt }) } }),
  content: [{ type: 'text', text: words }]
})
const picture = (attachmentId: string, at: number, caption = ''): RichNode => ({ type: 'noteImage', attrs: { attachmentId, width: 400, caption, naturalWidth: 800, naturalHeight: 450, writtenAt: at } })
const docOf = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

function note(id: string, title: string | null, content: RichDoc, patch: Partial<Note> = {}): Note {
  return {
    id,
    kind: 'note',
    title,
    content,
    plainText: '',
    captions: '',
    tags: [],
    collapsed: false,
    createdAt: ct('07:00'),
    updatedAt: ct('11:00'),
    deletedAt: null,
    revision: 1,
    extra: {},
    ...patch
  }
}
const on = (n: Note): Note => ({ ...n, revision: n.revision + 1, extra: setQ(n, true, ct('12:00')) })
const off = (n: Note): Note => ({ ...n, revision: n.revision + 1, extra: setQ(n, false, ct('12:00')) })
const setNotes = (...list: Note[]): void => {
  store.state = { ...store.state, notes: Object.fromEntries(list.map((n) => [n.id, n])) }
}

/** An MES long his copier's file brought: in at 9:42:00 CT, out at 9:58:30 CT. */
function fileTrade(id = 'trade-0001', patch: Partial<EntryData> = {}): Entry {
  const tIn = ct('09:42')
  const tOut = ct('09:58:30')
  const data: EntryData = {
    ...newEntryData(tIn, config),
    draft: false,
    day: DAY,
    entryMin: 9 * 60 + 42,
    exitMin: 9 * 60 + 58,
    instrument: 'MES',
    direction: 'long',
    rawText: 'Long MES off the 5m FVG.',
    imported: { source: 'tradesyncer', at: tOut, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut },
    ...patch
  }
  return { id, revision: 1, createdAt: tIn, updatedAt: tOut, deletedAt: null, data }
}

/** His trades note for the day (on by its heading), written through the morning, with a line from before times were kept. */
const tradesNote = note(
  'n-trades-1',
  '12/17 trades',
  docOf(
    p('Asia low got swept overnight.', ct('09:05')),
    p('Drew the range from the overnight high to the London low. 4H FVG below.', ct('09:20')),
    p('Long from the FVG, stop under the low.', ct('09:43')),
    picture('a-chart-0001', ct('09:50'), '09:50 · MES 5m'),
    p('Out, nice and clean.', ct('09:59')),
    p('Cut it early, should have held.', ct('10:10'), ct('14:14')),
    p('Lunch soon.', ct('10:40')),
    p('A line from before times were kept.')
  )
)
/** A market read note: off until he switches it on. */
const readNote = note('n-read-001', 'Market read', docOf(p('15m triple top under the high, 4H FVG below.', ct('09:30'))))

vi.stubGlobal('requestAnimationFrame', () => 0)

beforeEach(() => {
  store.state = { notes: {}, view: { mode: 'board' }, noteBesideQ: null }
  ui.navigated = []
  ui.toasts = []
  ui.opened = []
  ui.provider = 'off'
  journal.entries = {}
  journal.config = config
})

// ---------------------------------------------------------------- Q asks for nothing the calendar holds

describe('Q no longer asks what the calendar holds', () => {
  it('after "Log a trade" Q asks only the market and the side, never the planned stop or why he took it', () => {
    const now = ct('10:30')
    expect(missingDetail(thought('felt uncertain', now, config, null))).toBe('Which market was this?')
    expect(missingDetail({ ...thought('felt uncertain', now, config, null), instrument: 'MES' })).toBe('Were you long or short?')
    const told = thought('Long MES, felt rushed', now, config, null)
    expect(missingDetail(told)).toBe('')
    const said = receipt(told, config, false)
    expect(said).not.toMatch(/planned stop|invalidated|What made you take/)
    expect(said).not.toMatch(/\?$/)
  })

  it('the weekday review reminder asks nothing and its button opens the day’s page in Trades', async () => {
    for (const weekday of [1, 2, 3, 4, 5]) {
      const text = reviewReminder(weekday, 'This week · 6 trades')
      expect(text).not.toContain('?')
      expect(text).toContain('in Trades')
    }
    expect(reviewReminder(5, 'This week · 6 trades')).toContain('This week · 6 trades')
    // Its button opens the day he traded, as of when the reminder came (reviewReminder.ts `reviewedDay`).
    expect(await openReviewedDay(ct('16:05'))).toBe(true)
    expect(ui.tab).toBe('trades')
    expect(ui.opened).toEqual(['close', 'day 2026-12-17'])
  })

  it('a review answer asks no lesson, and an answer about mistakes or rules points at the trade’s page instead of asking', () => {
    const trade = fileTrade('trade-0002', { r: -100, outcome: 'loss', mistakes: [{ id: 'chased', origin: { from: 'words', key: 'mistake:chased' } }] })
    const j = indexJournal([trade], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)
    const answer = teachingMoment(j, 'Review my MES long on 2026-12-17 at 09:42 CT. What can I learn from this trade?', trade.id)!
    expect(answer).toContain('You flagged Chased.')
    expect(answer).not.toContain('?')
    const untagged = indexJournal([fileTrade('trade-0003', { r: 100, outcome: 'win' })], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)
    const mistakes = reportEvidence(untagged, 'what mistakes do I make').answer
    expect(mistakes).toContain('No mistakes tagged here. Mistakes are tags on the trade’s page in Trades.')
    expect(mistakes).not.toContain('hardest to follow')
  })
})

// ---------------------------------------------------------------- Behavior reads the calendar

describe('Behavior reads the trade’s and the day’s pages in Trades', () => {
  it.each([
    ['Slept 6 hours, feeling okay.', 6],
    ['Only 4.5h of sleep last night', 4.5],
    ['sleep: 7', 7],
    ['slept for about 5.5 hrs', 5.5],
    ['Got 8 hours of sleep. Slept 8 hours again, I think.', 8],
    ['Slept 8 hours?', undefined],
    ['Need 8 hours of sleep.', undefined],
    ['I usually sleep 8 hours.', undefined],
    ['Slept 5 hours. Slept 7 hours.', undefined],
    ['No sleep at all.', undefined],
    ['Had 2 hours to trade.', undefined],
    // A rating is not hours.
    ['Sleep: 6/10', undefined],
    ['Sleep: 8/10, mood 6/10', undefined],
    ['sleep = 3/5', undefined],
    ['Sleep: 7/10 quality', undefined],
    ['sleep: 7 out of 10', undefined],
    ['Sleep: 70%', undefined],
    ['sleep: 100', undefined],
    ['Sleep: 7.', 7],
    ['sleep: 6.5h', 6.5]
  ])('hours slept in “%s”', (text, hours) => {
    expect(sleepOf(text)).toBe(hours)
  })

  it.each([
    ['Payout came in today!', true],
    ['Got my $1,500 payout.', true],
    ['got paid out on the funded account', true],
    ['Requested a payout.', false],
    ['Waiting on my payout.', false],
    ['Got my payout yesterday.', false],
    ['No payout this month.', false],
    ['Hoping the payout hits tomorrow.', false],
    ['Did my payout come in?', false],
    // Asked for, refused or on its way is not received.
    ['Got my payout denied.', false],
    ['Got my payout approved.', false],
    ['Payout is processing.', false],
    ['Got my payout rejected again.', false],
    ['Payout came in, finally.', true],
    // What its status was before, or "held" said of something else, takes nothing from one received.
    ['Got my payout after it was on hold all week.', true],
    ['Received my $2,000 payout after 3 days processing.', true],
    ['Got my first payout, it was under review since Monday.', true],
    ['Got my payout today, held off trading the open.', true],
    ['Got my payout request denied.', false],
    ['Got my payout approval email.', false],
    ['My payout has been approved.', false],
    // Where it stands now, said after it, still does.
    ['Got my payout but it’s still processing.', false],
    ['Got my payout, now it’s under review again.', false],
    ['Got my payout but it got denied.', false],
    ['Got my payout but held off trading the open.', true]
  ])('a payout in “%s”', (text, said) => {
    expect(payoutOf(text)).toBe(said)
  })

  it('stopped out and exits to plan, in his own words; a wish or a “no” says nothing', () => {
    expect(saysStopped('Entered on the retest. Got stopped out at the low.')).toBe(true)
    expect(saysStopped('Almost got stopped out, then it ran.')).toBe(false)
    expect(saysStopped('If I get stopped out I am done for the day.')).toBe(false)
    expect(saysExitOnPlan('Held it and hit my target.')).toBe(true)
    expect(saysExitOnPlan('Should have hit my target.')).toBe(false)
    expect(saysExitOnPlan('Exited per my plan at the session high.')).toBe(true)
  })

  /** One day's page: the plan before the open and About the day. */
  const dayPage = (day: string, morning: string, about = ''): Entry => {
    const at = momentOf(day, 7 * 60, CT)
    return {
      id: 'day-' + day,
      revision: 1,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
      data: { ...newEntryData(at, config), draft: false, kind: 'day', day, rawText: about, legs: [], rules: [], dayNotes: { morning, writeUps: [] } }
    }
  }
  /** A trade his file brought, on `day` at `minute` CT, two minutes long. */
  const taken = (id: string, day: string, minute: number, r: number, patch: Partial<EntryData> = {}): Entry => {
    const tIn = momentOf(day, minute, CT)
    const data: EntryData = { ...newEntryData(tIn, config), draft: false, day, entryMin: minute, exitMin: minute + 2, instrument: 'MES', direction: 'long', r, ...patch }
    data.imported = { source: 'tradesyncer', at: tIn, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut: tIn + 2 * MINUTE }
    return { id, revision: 1, createdAt: tIn, updatedAt: tIn, deletedAt: null, data }
  }
  /** As Behavior reads them: the journal store keeps the day pages apart from its entries (trades/store.ts `days`). */
  const run = (all: Entry[], cfg: JournalConfig = config, notes = emptyCheckins()) => {
    const now = momentOf('2026-12-31', 15 * 60, CT)
    const entries = all.filter((entry) => entry.data.kind !== 'day')
    const days = Object.fromEntries(all.filter((entry) => entry.data.kind === 'day').map((entry) => [entry.data.day, entry]))
    return report({ config: cfg, journal: indexJournal(entries, cfg, '2026-12-31', now, CT), entries, days, moments: [], notes, now })
  }

  it('a day’s page gives hours slept and how he went into the day; its feelings join every trade of that day', () => {
    const page = dayPage('2026-12-14', 'Slept 5 hours, feeling tired. Plan: wait for the London low sweep.', 'Payout came in today.')
    expect(dayFacts(page, config)).toEqual({ sleep: 5, feelings: ['Tired'], payout: true })
    // A plan that says he is not tired gives no feeling of the kind.
    expect(dayFacts(dayPage('2026-12-15', 'Not tired today. Calm.'), config).feelings).toEqual(['Calm'])
    const r = run([page, taken('a', '2026-12-14', 570, 100), taken('b', '2026-12-14', 600, -50)])
    for (const d of r.taken) expect(d).toMatchObject({ sleep: 5, mood: ['Tired'] })
    expect(r.groups.sleep[0]!.items.map((d) => d.id).sort()).toEqual(['a', 'b'])
  })

  it('a payout written on a day’s page counts for the next session, as a day check-in did', () => {
    const r = run([
      taken('a', '2026-12-14', 570, 100),
      dayPage('2026-12-15', '', 'Got my payout, nice.'),
      taken('b', '2026-12-15', 570, 100),
      taken('c', '2026-12-16', 570, -50),
      taken('d', '2026-12-17', 570, 120)
    ])
    expect(r.seq.payoutDays).toEqual(['2026-12-15'])
    expect(r.groups.payout[0]!.items.map((d) => d.id)).toEqual(['c'])
  })

  it('his words give an exit to plan and a stop-out, his tags the entry (a rule followed says nothing of when he entered); his tags win over a check-in saved before the trade last changed', () => {
    const ruled = { ...config, profile: { ...config.profile, trackRules: true } }
    const followed = [{ ruleId: 'sweep-first', text: 'Liquidity swept first', answer: 'followed' as const }]
    const broken = [{ ruleId: 'sweep-first', text: 'Liquidity swept first', answer: 'broken' as const }]
    const entries = [
      taken('plan', '2026-12-14', 570, 200, { rules: followed, rawText: 'Waited for the sweep and hit my target.' }),
      taken('broke', '2026-12-14', 600, -100, { rules: broken, rawText: 'Got stopped out.' }),
      taken('early', '2026-12-15', 570, -100, { rules: followed, mistakes: [{ id: 'early-entry', origin: { from: 'words', key: 'mistake:early-entry' } }] })
    ]
    const r = run(entries, ruled)
    const by = (id: string) => r.taken.find((d) => d.id === id)!
    // His rules followed say nothing of his entry: only his Entered early or late tag, or a check-in, does.
    expect(by('plan')).toMatchObject({ exit: 'on plan', stopped: false })
    expect(by('plan').timing).toBeUndefined()
    expect(by('broke')).toMatchObject({ exit: 'stopped', stopped: true })
    expect(by('broke').timing).toBeUndefined()
    expect(by('early').timing).toBe('early')
    expect(r.groups.exits[2]!.items.map((d) => d.id)).toEqual(['plan'])
    expect(r.groups.timing.map((g) => g.items.map((d) => d.id))).toEqual([['early'], [], []])
    // With Track my rules off his rules are shown nowhere, so they give no "on plan".
    expect(run(entries).taken.find((d) => d.id === 'plan')!.timing).toBeUndefined()
    // A check-in he saved before: its "late" and "no revenge" give way to his tags, and fill in where there are none.
    const notes = emptyCheckins()
    notes.trades[tradeKey(entries[2]!)] = { at: 1, timing: 'late', revenge: 'no', feeling: 'Calm' }
    notes.trades[tradeKey(entries[1]!)] = { at: 1, timing: 'late' }
    notes.days[dayKey(CT, '2026-12-14')] = { at: 1, sleep: 6 }
    const mixed = run(entries, ruled, notes)
    const of = (id: string) => mixed.taken.find((d) => d.id === id)!
    expect(of('early')).toMatchObject({ timing: 'early', mood: ['Calm'] })
    expect(of('early').flags).toContain('No revenge')
    expect(of('broke')).toMatchObject({ timing: 'late', sleep: 6 })
  })
})

// ---------------------------------------------------------------- his notes around a trade

describe('his notes around a trade (q/notes/collect.ts, around.ts)', () => {
  const trade = fileTrade()
  const rows = () =>
    collect.notesAroundTrade(trade.data, config).map((item) => [item.entry.kind === 'text' ? item.entry.text : `picture ${item.entry.attachmentId}`, item.place, item.later])

  it('from 30 minutes before the entry to 30 minutes after the exit, each placed against the trade, a change made long after marked', () => {
    setNotes(tradesNote, readNote)
    expect(notesAroundOf(config.profile)).toEqual(NOTES_AROUND_DEFAULT)
    expect(rows()).toEqual([
      ['Drew the range from the overnight high to the London low. 4H FVG below.', 'before entry', null],
      ['Long from the FVG, stop under the low.', 'in the trade', null],
      ['picture a-chart-0001', 'in the trade', null],
      ['Out, nice and clean.', 'after exit', null],
      ['Cut it early, should have held.', 'after exit', ct('14:14')]
    ])
    const later = collect.notesAroundTrade(trade.data, config).at(-1)!
    expect(laterText(later)).toBe('written later, 2:14 PM CT')
  })

  it('only notes with q on: a read is placed once switched on and leaves at once when switched off or put in the Trash', () => {
    setNotes(tradesNote, on(readNote))
    expect(rows().map(([words]) => words)).toContain('15m triple top under the high, 4H FVG below.')
    setNotes(tradesNote, off(on(readNote)))
    expect(rows().map(([words]) => words)).not.toContain('15m triple top under the high, 4H FVG below.')
    setNotes(off(tradesNote), on(readNote))
    expect(rows()).toEqual([['15m triple top under the high, 4H FVG below.', 'before entry', null]])
    // In the Trash (a change of its own, so a new revision).
    setNotes({ ...tradesNote, revision: 99, deletedAt: ct('12:00') })
    expect(rows()).toEqual([])
  })

  it('his setting: 45 minutes before and none after the exit', () => {
    setNotes(tradesNote)
    const wide = { ...config, profile: { ...config.profile, notesAround: { beforeMin: 45, afterMin: 0 } } }
    expect(collect.notesAroundTrade(trade.data, wide).map((item) => item.place)).toEqual(['before entry', 'before entry', 'in the trade', 'in the trade'])
  })

  it('a trade with no exit time: after the entry is "after entry", up to 30 minutes after it; none without an entry time', () => {
    setNotes(tradesNote)
    const open = fileTrade('trade-0004', { imported: null, exitMin: null })
    expect(collect.notesAroundTrade(open.data, config).map((item) => [item.entry.at, item.place])).toEqual([
      [ct('09:20'), 'before entry'],
      [ct('09:43'), 'after entry'],
      [ct('09:50'), 'after entry'],
      [ct('09:59'), 'after entry'],
      [ct('10:10'), 'after entry']
    ])
    expect(collect.notesAroundTrade(fileTrade('trade-0005', { imported: null, entryMin: null, exitMin: null }).data, config)).toEqual([])
  })

  it('times he typed name whole minutes: a line inside the exit minute is still in the trade', () => {
    const span = tradeSpan(fileTrade('trade-0006', { imported: null }).data, CT)!
    expect(span).toEqual({ tIn: ct('09:42'), tOut: ct('09:58'), exact: false, missed: false })
    expect(placeOf(ct('09:58:40'), span)).toBe('in the trade')
    expect(placeOf(ct('09:59:01'), span)).toBe('after exit')
    expect(placeOf(ct('09:41:59'), span)).toBe('before entry')
    expect(aroundWindow(span, { beforeMin: 30, afterMin: 30 })).toEqual({ from: ct('09:12'), to: ct('10:28:59.999') })
  })

  it('a note is never a trade: nothing here makes, changes or counts one', () => {
    setNotes(tradesNote)
    const scored = fileTrade('trade-0008', { r: 150, outcome: 'win' })
    const before = JSON.stringify(scored)
    expect(collect.notesAroundTrade(scored.data, config)).toHaveLength(5)
    expect(JSON.stringify(scored)).toBe(before)
    // One trade on the calendar, counted once: the notes about it add none.
    expect(indexJournal([scored], config, '2026-12-18', ct('16:00', '2026-12-18'), CT).rows.map((row) => row.id)).toEqual(['trade-0008'])
  })
})

// ---------------------------------------------------------------- Review with Q and Add context with Q

describe('the review drafts carry his notes around the trade, with their times', () => {
  const trade = fileTrade()

  it('his own words with their times and places; pictures stay on the trade’s page; counted for the answer', () => {
    setNotes(tradesNote)
    const items = collect.notesAroundTrade(trade.data, config)
    const span = tradeSpan(trade.data, CT)!
    expect(draftLines(items, span).split('\n')).toEqual([
      NOTES_AROUND_HEADER,
      '9:20 AM CT, before entry: Drew the range from the overnight high to the London low. 4H FVG below.',
      '9:43 AM CT, in the trade: Long from the FVG, stop under the low.',
      '9:59 AM CT, after exit: Out, nice and clean.',
      '10:10 AM CT, after exit (written later, 2:14 PM CT): Cut it early, should have held.'
    ])
    expect(placeCounts(items)).toBe('1 before entry, 2 in the trade, 2 after exit')
    expect(draftLines([], span)).toBe('')
  })

  it('a long block stops at a whole line and says how many it left out', () => {
    const span = tradeSpan(trade.data, CT)!
    const long = Array.from({ length: 12 }, (_, i) => ({
      noteId: 'n',
      n: 0,
      place: 'before entry' as const,
      later: null,
      entry: { index: i, kind: 'text' as const, at: ct('09:30') + i * 1000, atSource: 'written' as const, end: 1, text: 'word '.repeat(120) }
    }))
    const lines = draftLines(long, span).split('\n')
    expect(lines.at(-1)).toMatch(/^and \d+ more entries on the trade's page\.$/)
    expect(lines.slice(1, -1).every((line) => line.endsWith('…'))).toBe(true)
    expect(draftLines(long, span).length).toBeLessThanOrEqual(2_500)
  })

  it('Review with Q: the draft holds them; a note switched off is not in it; with OpenAI chosen they stay out and it says so', async () => {
    journal.entries = { [trade.id]: trade }
    setNotes(tradesNote)
    await reviewWithQ(trade.id)
    const [screen, extra] = ui.navigated.at(-1)!
    expect(screen).toBe('home')
    const draft = String(extra.draft)
    expect(draft.split('\n')[0]).toBe('Review my MES long on 2026-12-17 at 09:42 CT. What can I learn from this trade?')
    expect(draft).toContain(NOTES_AROUND_HEADER + '\n9:20 AM CT, before entry: Drew the range')
    expect(draft).toContain('My notes · Long MES off the 5m FVG.')

    setNotes(off(tradesNote))
    await reviewWithQ(trade.id)
    expect(String(ui.navigated.at(-1)![1].draft)).not.toContain(NOTES_AROUND_HEADER)

    setNotes(tradesNote)
    ui.provider = 'openai'
    await reviewWithQ(trade.id)
    const cloud = ui.navigated.at(-1)![1]
    expect(String(cloud.draft)).not.toContain(NOTES_AROUND_HEADER)
    expect(String(cloud.draft)).not.toContain('Drew the range')
    expect(String(cloud.warning)).toContain('Your notes around this trade stay out of it while OpenAI is your engine.')
  })

  it('Add context with Q: the draft for the trade starts with them, ready to keep, change or clear; none when there are none', async () => {
    journal.entries = { [trade.id]: trade }
    setNotes(tradesNote)
    await reviewWithQ(trade.id, 'append')
    const [, extra] = ui.navigated.at(-1)!
    expect(extra).toMatchObject({ link: trade.id, lane: 'followup' })
    expect(String(extra.draft).split('\n')[0]).toBe(NOTES_AROUND_HEADER)
    setNotes()
    await reviewWithQ(trade.id, 'append')
    expect(ui.navigated.at(-1)![1]).toEqual({ link: trade.id, lane: 'followup' })
  })

  it('added to the trade, the block changes none of its times and makes no trade', () => {
    setNotes(tradesNote)
    const typed = fileTrade('trade-0007', { imported: null, origins: {} })
    const block = draftLines(collect.notesAroundTrade(typed.data, config), tradeSpan(typed.data, CT)!)
    const next = thought(block, ct('16:00'), config, null, typed.data)
    expect(next).toMatchObject({ kind: 'trade', entryMin: typed.data.entryMin, exitMin: typed.data.exitMin, instrument: 'MES', direction: 'long', missed: false })
    expect(next.rawText.endsWith(block)).toBe(true)
  })
})

// ---------------------------------------------------------------- Similar setups

describe('Similar setups: a read he wrote before the entry is part of what he saw before it', () => {
  const trade = fileTrade()
  const j = indexJournal([trade], config, '2026-12-18', ct('16:00', '2026-12-18'), CT)

  it('his market reads of that day, written and never changed before the entry, whatever stretch the trade’s page shows', () => {
    const changed = note('n-changed-1', '12/17 trades notes', docOf(p('15m triple top, IFVG below.', ct('09:25'), ct('09:50'))))
    setNotes(tradesNote, on(changed))
    // The read from 9:05 and 9:20 (one read: written within 20 minutes), not the one changed at 9:50, nor anything from 9:43 on.
    const reads = ['Asia low got swept overnight.\nDrew the range from the overnight high to the London low. 4H FVG below.']
    expect(collect.readsBefore(ct('09:42'), CT)).toEqual(reads)
    const before = notesBeforeEntry(config)!
    expect(before(ct('09:42'))).toEqual(reads)
    // The stretch the trade's page shows (Notes around a trade) is its own setting: a read from the morning still counts.
    expect(notesBeforeEntry({ ...config, profile: { ...config.profile, notesAround: { beforeMin: 0, afterMin: 30 } } })!(ct('09:42'))).toEqual(reads)
  })

  it('their words become the trade’s pre-entry tags, like a Before picture; without them the trade has none of its own', () => {
    setNotes(tradesNote)
    const without = savedSetup(trade, j, config, undefined, indexMarks([]))!
    expect(without.tags).toEqual([])
    const withNotes = savedSetup(trade, j, config, undefined, indexMarks([]), notesBeforeEntry(config))!
    expect(withNotes.tags).toEqual(expect.arrayContaining(['FVG', '4h']))
    // Switched off, its words are gone from the comparison at once.
    setNotes(off(tradesNote))
    expect(savedSetup(trade, j, config, undefined, indexMarks([]), notesBeforeEntry(config))!.tags).toEqual([])
  })
})

// ---------------------------------------------------------------- the setting

describe('Notes around a trade, in Journal setup', () => {
  it('kept when both sides are whole minutes up to four hours; otherwise left out, and the default is 30 each side', () => {
    const base = defaultJournalConfig(CT, ct('08:00'))
    const withSetting = (notesAround: unknown) => sanitizeJournalConfig({ ...base, profile: { ...base.profile, notesAround } }).profile
    expect(withSetting({ beforeMin: 45, afterMin: 0 }).notesAround).toEqual({ beforeMin: 45, afterMin: 0 })
    for (const bad of [{ beforeMin: -5, afterMin: 30 }, { beforeMin: 30, afterMin: 241 }, { beforeMin: 2.5, afterMin: 30 }, { beforeMin: '30', afterMin: 30 }, 'thirty']) {
      expect(withSetting(bad).notesAround).toBeUndefined()
    }
    expect(notesAroundOf(sanitizeJournalConfig(base).profile)).toEqual({ beforeMin: 30, afterMin: 30 })
  })
})
