/**
 * Q's patterns as the window has them (q/findings/now.ts): read from the journal's store, both calendars
 * with each trade once; his own limits from Journal setup; sleep from the day's page; what his notes say
 * only while their q switch is on; and told once. Every trade, note and word here is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CT } from '@shared/bias/clock'
import { setQ } from '@shared/qSwitch'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { addDays, momentOf } from '@shared/trades/time'
import type { Book, DayKey, Entry, JournalConfig } from '@shared/trades/types'
import type { Note, RichNode } from '@shared/types'
import { SHORT_SLEEP } from '../../src/renderer/src/q/findings/cuts'
import { faded, findingsOf, leader, type Finding, type Findings } from '../../src/renderer/src/q/findings/level'
import { tableOf } from '../../src/renderer/src/q/findings/table'
import { setState } from '../../src/renderer/src/state/store'
import { clearTrades, setTrades, splitDayRecords } from '../../src/renderer/src/trades/store'
import { entriesOf, journalOf, madeTrades, weekdays, type MadeTrade } from './findings-made'

const disk = vi.hoisted(() => new Map<string, string>())
vi.stubGlobal('localStorage', {
  getItem: (key: string) => disk.get(key) ?? null,
  setItem: (key: string, value: string) => void disk.set(key, value),
  removeItem: (key: string) => void disk.delete(key)
})
vi.mock('../../src/renderer/src/lib/api', () => ({ api: { saveJournalConfig: vi.fn(async (config: JournalConfig) => ({ config, keptAccountIds: [] })) } }))
vi.mock('../../src/renderer/src/lib/images', () => ({ importImageFile: vi.fn() }))
vi.mock('../../src/renderer/src/lib/spelling', () => ({ loadSpelling: async () => null }))
vi.mock('../../src/renderer/src/state/actions', () => ({ announce: vi.fn(), registerFlusher: vi.fn(() => () => undefined), reportUnsavedFrom: vi.fn(), switchTab: vi.fn(async () => true), toast: vi.fn() }))
vi.mock('../../src/renderer/src/state/hotkeys', () => ({ endInlineTyping: vi.fn() }))

// Through vi.importActual: the node project has no DOM, so its type check does not follow this into the window's code.
const now = await vi.importActual<{
  findingsNow: (book?: Book | null) => Findings
  findingsAt: (day: DayKey) => Findings
  patternToTell: (day: DayKey) => Finding | null
  patternTold: (finding: Finding, day: DayKey) => void
}>('../../src/renderer/src/q/findings/now')

const NOW = Date.UTC(2026, 11, 20, 18, 0)
const base = defaultJournalConfig(CT, Date.UTC(2026, 0, 1))
const byId = (entries: readonly Entry[]): Record<string, Entry> => Object.fromEntries(entries.map((entry) => [entry.id, entry]))
const has = (trades: readonly MadeTrade[], config: JournalConfig = base, pages: Entry[] = []): void => setTrades({ loaded: true, config, entries: byId(entriesOf(trades)), ...splitDayRecords(pages) })
const plain = (findings: Findings) => findings.list.map(({ id, level, leads, seen, a, b }) => [id, level, leads, seen, a.ids.length, b.ids.length])

const sweepWorks = (trade: MadeTrade): number => (trade.tags.includes('sweep') ? 0.8 : 0.35)
const trades = madeTrades(41, { days: 90, wins: sweepWorks })
/** The day the sweep was first "so far", and the last day but one before it. */
const FOUND = '2026-02-20'

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  disk.clear()
  setState({ notes: {} })
})
afterEach(() => {
  clearTrades()
  vi.useRealTimers()
})

describe('his journal as the window has it', () => {
  it('a trade written ahead of its time counts once its time has come, though nothing else changed', () => {
    const today = '2026-12-21'
    vi.setSystemTime(momentOf(today, 535, CT))
    has([...trades, { ...trades[0]!, day: today, minute: 540 }])
    expect(now.findingsNow().upTo).toBe(trades.at(-1)!.day)
    vi.setSystemTime(momentOf(today, 600, CT))
    expect(now.findingsNow().upTo).toBe(today)
  })

  it('the entries of a file come to the same patterns as the table alone, whichever calendar is showing', () => {
    const { journal, source } = journalOf(trades)
    const made = findingsOf(tableOf(journal, source))
    expect(made.list.map((item) => item.id)).toEqual(['tag:sweep'])
    has(trades)
    expect(plain(now.findingsNow())).toEqual(plain(made))
    has(trades, { ...base, ui: { ...base.ui, book: 'funded' } })
    expect(plain(now.findingsNow())).toEqual(plain(made))
    expect(leader(now.findingsNow().rank('setup').best!)).toBe('Your best is Liquidity sweep.')
    // The other calendar by itself has no trade.
    expect(now.findingsNow('funded')).toMatchObject({ list: [], upTo: null })
    expect(plain(now.findingsNow('eval'))).toEqual(plain(made))
  })

  it('the hours he put in Journal setup are his own limit; it may be picked from these very trades, so only later ones can confirm it', () => {
    const late = madeTrades(77, { days: 120, wins: (trade) => (trade.minute >= 600 ? 0.15 : 0.65) })
    // His journal runs on New York's clock: 11 there is 10 in Chicago.
    has(late, { ...base, profile: { ...base.profile, timeZone: 'America/New_York', tradingWindow: { startMin: 9 * 60 + 30, endMin: 11 * 60 } } })
    const [first] = now.findingsNow().list
    expect(first).toMatchObject({ id: 'after:600', own: true, level: 'early', leads: 'b', seen: late.at(-1)!.day })
    expect(first!.a.name).toBe('after 10')
  })

  it('short nights come from the day’s page, and only from days he wrote one', () => {
    const days = weekdays(120)
    const short = new Set(days.filter((_, i) => i % 4 === 0))
    const wrote = new Set(days.filter((_, i) => i % 4 < 3))
    const tired = madeTrades(12, { days: 120, wins: (trade) => (short.has(trade.day) ? 0.15 : 0.65) })
    const pages = [...wrote].map((day): Entry => ({ id: `day-${day}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: sanitizeEntryData({ kind: 'day', day, rawText: short.has(day) ? 'Slept 4 hours, rough night.' : 'Slept 7.5 hours.' }, NOW) }))
    has(tired, base, pages)
    const { list } = now.findingsNow()
    const sleep = list.find((item) => item.id === 'sleep:5')!
    expect(sleep).toMatchObject({ leads: 'b', a: { name: `${SHORT_SLEEP} hours of sleep or less` } })
    expect(sleep.a.ids.length + sleep.b.ids.length).toBe(tired.filter((trade) => wrote.has(trade.day)).length)
    has(tired)
    expect(now.findingsNow().list.some((item) => item.id === 'sleep:5')).toBe(false)
  })

  it('an earlier day has what was known at its end', () => {
    has(trades)
    expect(plain(now.findingsAt(addDays(FOUND, -1)))).toEqual([])
    expect(now.findingsAt(FOUND).list).toMatchObject([{ id: 'tag:sweep', level: 'early' }])
    expect(plain(now.findingsAt('2026-12-18'))).toEqual(plain(now.findingsNow()))
  })
})

describe('one calendar by itself, as the page of his figures asks for it', () => {
  const last = trades.at(-1)!.day
  const inFunded = (some: readonly MadeTrade[]): Entry[] => entriesOf(some).map((entry): Entry => ({ ...entry, id: `f-${entry.id}`, data: { ...entry.data, book: 'funded' } }))
  const read = (entries: Entry[], ledger: object | null): [Finding[], Finding[]] => {
    clearTrades()
    disk.clear()
    if (ledger) disk.set('tn.q.found.1', JSON.stringify({ version: 1, ran: last, rows: [], ...ledger }))
    setTrades({ loaded: true, config: base, entries: byId(entries), ...splitDayRecords([]) })
    return [now.findingsNow('eval').list, now.findingsNow().list]
  }

  it('goes by what Q kept too: a setup he wrote up later proves nothing there either', () => {
    for (const entries of [entriesOf(trades), [...entriesOf(trades), ...inFunded([{ ...trades.at(-1)!, minute: 700 }])]]) {
      // Read for the first time: the level it would have had all along.
      expect(read(entries, null)[0]).toMatchObject([{ id: 'tag:sweep', level: 'holds' }])
      // Q had read all these days while no sweep stood on them: only trades still to come can confirm it.
      for (const list of read(entries, {})) expect(list).toMatchObject([{ id: 'tag:sweep', level: 'early', seen: last }])
      // Seen back then and confirmed since.
      for (const list of read(entries, { rows: [{ id: 'tag:sweep', version: 1, firstSeen: FOUND, level: 'holds', lastTold: {} }] })) expect(list).toMatchObject([{ id: 'tag:sweep', level: 'holds', seen: FOUND }])
    }
  })

  it('takes nothing back there: what he was told was of both calendars', () => {
    const turned = madeTrades(5, { days: 260, wins: (trade) => (trade.day <= weekdays(61)[60]! ? sweepWorks(trade) : trade.tags.includes('sweep') ? 0.15 : 0.75) })
    const { journal, source } = journalOf(turned)
    const { steps } = findingsOf(tableOf(journal, source))
    const [id, since] = [...steps].flatMap(([cut, levels]) => levels.filter((step) => step.level === 'faded').map((step) => [cut, step.day] as const))[0]!
    const told = { ran: '2026-02-20', rows: [{ id, version: 1, firstSeen: '2026-01-20', level: 'early', lastTold: { early: '2026-02-20' } }] }
    const both = [...entriesOf(turned.filter((trade) => trade.day <= since)), ...inFunded([{ ...turned[0]!, day: addDays(since, 3) }])]
    const [inEval, inAll] = read(both, told).map((list) => list.find((item) => item.id === id)?.level)
    expect([inEval, inAll]).toEqual([undefined, 'faded'])
  })
})

describe('what his notes say', () => {
  const swept = trades.filter((trade) => trade.tags.includes('sweep'))
  const line = (words: string, at: number): RichNode => ({ type: 'paragraph', attrs: { writtenAt: at }, content: [{ type: 'text', text: words }] })
  let revision = 0
  /** One line at `minute` on every day he traded a sweep. */
  const note = (minute: number, words = 'Waiting for a liquidity sweep of the overnight low.'): Note => {
    const lines = [...new Set(swept.map((trade) => trade.day))].map((day) => line(words, momentOf(day, minute, CT)))
    return { id: 'n1', kind: 'note', title: '1/5 trades', content: { type: 'doc', content: lines }, plainText: words, captions: '', tags: [], collapsed: false, createdAt: NOW, updatedAt: NOW, deletedAt: null, revision: ++revision, extra: setQ({ extra: {} } as Note, true, NOW) }
  }
  const late = (): boolean => now.findingsNow().list.find((item) => item.id === 'tag:sweep')!.late

  it('words from before the trades count as known before; words from after them, or none, do not', () => {
    has(trades)
    expect(late()).toBe(true)
    setState({ notes: { n1: note(8 * 60) } })
    expect(late()).toBe(false)
    setState({ notes: { n1: note(15 * 60) } })
    expect(late()).toBe(true)
    setState({ notes: { n1: note(8 * 60, 'Waiting for the open, nothing yet.') } })
    expect(late()).toBe(true)
  })

  it('a note switched off is out of the next answer at once', () => {
    has(trades)
    const on = note(8 * 60)
    setState({ notes: { n1: on } })
    expect(late()).toBe(false)
    setState({ notes: { n1: { ...on, revision: ++revision, extra: setQ(on, false, NOW) } } })
    expect(late()).toBe(true)
    setState({ notes: { n1: { ...on, revision: ++revision, extra: setQ(on, true, NOW) } } })
    expect(late()).toBe(false)
  })
})

describe('told once', () => {
  it('in the week it got there, and not again; that week’s page keeps it', () => {
    has(trades.filter((trade) => trade.day <= FOUND))
    const early = now.patternToTell(FOUND)!
    expect(early).toMatchObject({ id: 'tag:sweep', level: 'early' })
    now.patternTold(early, FOUND)
    expect(now.patternToTell('2026-02-27')).toBeNull()
    expect(now.patternToTell(FOUND)).toMatchObject({ id: 'tag:sweep', level: 'early' })
    // Weeks later it holds: once more, and the first page still says what it said.
    has(trades)
    const holds = now.patternToTell('2026-05-08')!
    expect(holds).toMatchObject({ id: 'tag:sweep', level: 'holds' })
    now.patternTold(holds, '2026-05-08')
    expect(now.patternToTell('2026-05-15')).toBeNull()
    expect(now.patternToTell(FOUND)).toMatchObject({ id: 'tag:sweep', level: 'early' })
    // On this PC, and nothing of his in it: no word, no price, no trade.
    expect(JSON.parse([...disk.values()].join(''))).toEqual({ version: 1, ran: null, rows: [{ id: 'tag:sweep', version: 1, firstSeen: FOUND, level: 'early', lastTold: { early: FOUND, holds: '2026-05-08' } }] })
  })

  it('what turned since is taken back once, and only when he had been told', () => {
    const days = weekdays(400)
    const turned = madeTrades(5, { days: 260, wins: (trade) => (trade.day <= days[60]! ? sweepWorks(trade) : trade.tags.includes('sweep') ? 0.15 : 0.75) })
    const { journal, source } = journalOf(turned)
    const { steps } = findingsOf(tableOf(journal, source))
    const then = [...steps.values()].flat().find((step) => step.level === 'early')!.day
    has(turned.filter((trade) => trade.day <= then))
    const first = now.patternToTell(then)!
    const since = steps.get(first.id)!.find((step) => step.level === 'faded')!.day
    has(turned.filter((trade) => trade.day <= since))
    expect(now.patternToTell(since)?.level).not.toBe('faded')
    now.patternTold(first, then)
    clearTrades()
    has(turned.filter((trade) => trade.day <= since))
    const taken = now.patternToTell(since)!
    expect(taken).toMatchObject({ id: first.id, level: 'faded', leads: null })
    expect(faded(taken)).toBe(`I told you ${first.a.name} looked good. The last ${taken.newer!.a.ids.length} say no.`)
    now.patternTold(taken, since)
    expect(now.patternToTell(addDays(since, 7))?.id).not.toBe(first.id)
  })
})
