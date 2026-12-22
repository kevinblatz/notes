/**
 * The data of the day rebuild (DAY.md 3) in the pure modules: what the sanitiser keeps of a day
 * record, a star, a name, a chart's fit and the new profile switches; that a day record among
 * the entries changes no list, figure, look-alike or export; and the journal's clock (a new
 * journal on the computer's zone with its sessions at their New York hours).
 * Everything is made up for the test.
 */
import { describe, expect, it } from 'vitest'
import { entriesToCsv } from '@shared/trades/csv'
import { DEFAULT_TIME_ZONE, DEFAULT_WINDOWS, defaultJournalConfig } from '@shared/trades/defaults'
import { isTradeLike, markOf } from '@shared/trades/math'
import { facetCounts, filterEntries, groupEntries, isCounted, isLive, queryContext, searchEntries, sortEntries, summarize } from '@shared/trades/query'
import { MAX_WRITE_UPS, cleanLabel, isEmptyDay, sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import { findLookAlikes } from '@shared/trades/similar'
import { breakdown, computeOverview, dailySeries, equitySeries } from '@shared/trades/stats'
import { inWindow, sameClock, shiftWindows, zoneOffsetMinutes } from '@shared/trades/time'
import type { ChartFit } from '@shared/trades/chart/types'
import type { Entry, EntryData, JournalConfig, TimeWindow } from '@shared/trades/types'
import { TODAY, contextFor, entry, journal, money, trade } from './fixtures'
import { PLAIN, blankData } from './harness'

const NOW = Date.UTC(2026, 11, 1, 16, 0) // Tue 1 Dec 2026, 10:00 in Chicago
const ATTACHMENT = 'att-00000001'

const FIT: ChartFit = {
  v: 1,
  plot: { x0: 0, y0: 0, x1: 1200, y1: 700 },
  price: { y0: 100, p0: 740000, y1: 600, p1: 735000 },
  time: { x0: 50, t0: NOW, x1: 1100, t1: NOW + 3 * 3_600_000 },
  barMs: 60_000,
  offsetMin: -360,
  by: 'auto'
}

// ---------------------------------------------------------------- the sanitiser

describe('the sanitiser: a day record', () => {
  const sent = {
    kind: 'day',
    day: '2026-12-01',
    loggedAt: NOW,
    rawText: '  slept badly, should have stopped after the third  ',
    shots: [
      { id: 'shot-1', attachmentId: ATTACHMENT, role: 'morning', caption: 'the plan', width: 800, height: 600 },
      { id: 'shot-2', attachmentId: ATTACHMENT, role: 'chart', caption: '', width: 1200, height: 700, chart: FIT },
      { id: 'shot-3', attachmentId: ATTACHMENT, role: 'after', caption: '', width: null, height: null }
    ],
    dayNotes: {
      morning: 'bias short under the overnight high\nno trades before 8:30',
      writeUps: [
        { id: 'wu-2', at: NOW + 60_000, text: 'second trade short 3 at 6211 ' },
        { id: 'wu-1', at: NOW, text: ' first trade i sold 3 at 6214.25' }
      ]
    }
  }

  it('keeps its day, his words exactly, its pictures with their roles and fit, and its notes oldest first', () => {
    const data = sanitizeEntryData(sent, NOW)
    expect(data.kind).toBe('day')
    expect(data.day).toBe('2026-12-01')
    expect(data.rawText).toBe(sent.rawText)
    expect(data.shots.map((shot) => shot.role)).toEqual(['morning', 'chart', 'after'])
    expect(data.shots[1]!.chart).toEqual(FIT)
    expect('chart' in data.shots[0]!).toBe(false)
    expect(data.dayNotes).toEqual({ morning: sent.dayNotes.morning, writeUps: [sent.dayNotes.writeUps[1], sent.dayNotes.writeUps[0]] })
  })

  it('resets every trade field: a day record is never a trade, a draft, starred or named', () => {
    const data = sanitizeEntryData(
      { ...sent, draft: true, missed: true, entryMin: 578, instrument: 'MES', direction: 'short', entryPrice: 621425, exitPrice: 621100, outcome: 'win', r: 120, contracts: 3, legs: [{ id: 'leg-1', accountId: 'acct-1', netCents: 5000, netFrom: 'typed' }], rules: [{ ruleId: 'r1', text: 'x', answer: 'followed' }], setup: 'fvg', confluences: [{ id: 'fvg', tf: null }], starredAt: NOW, label: 'the good one', noteIds: ['note-00000001'], review: { lookedAt: NOW, model: true }, origins: { day: { from: 'default' } }, imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [], tIn: NOW, tOut: null } },
      NOW
    )
    const empty = sanitizeEntryData({ kind: 'day', day: '2026-12-01', loggedAt: NOW }, NOW)
    expect({ ...data, rawText: '', shots: [], dayNotes: empty.dayNotes }).toEqual(empty)
    expect(empty).toEqual({ ...blankData({ day: '2026-12-01', loggedAt: NOW }), kind: 'day', dayNotes: { morning: '', writeUps: [] } })
    for (const key of ['starredAt', 'label', 'imported']) expect(key in data).toBe(false)
    expect(isEmptyDay(empty)).toBe(true)
    expect(isEmptyDay(data)).toBe(false)
    expect(isEmptyDay({ ...empty, dayNotes: { morning: ' plan ', writeUps: [] } })).toBe(false)
  })

  it('is stable: sanitising what it gave changes nothing', () => {
    const once = sanitizeEntryData(sent, NOW)
    expect(sanitizeEntryData(JSON.parse(JSON.stringify(once)), NOW + 5)).toEqual(once)
  })

  it('drops write-ups without words or an id, keeps each id once, and caps their number', () => {
    const many = Array.from({ length: MAX_WRITE_UPS + 10 }, (_, index) => ({ id: `wu-${index}`, at: NOW + index, text: `write-up ${index}` }))
    const data = sanitizeEntryData({ kind: 'day', day: '2026-12-01', dayNotes: { morning: 7, writeUps: [{ id: 'a', at: NOW, text: '   ' }, { at: NOW, text: 'no id' }, { id: 'wu-0', at: 'x', text: 'no time' }, ...many, 'junk'] } }, NOW)
    expect(data.dayNotes!.morning).toBe('')
    expect(data.dayNotes!.writeUps).toHaveLength(MAX_WRITE_UPS)
    expect(data.dayNotes!.writeUps.filter((item) => item.id === 'wu-0')).toEqual([{ id: 'wu-0', at: NOW, text: 'no time' }])
  })

  it('a fit that does not hold is dropped, the picture stays', () => {
    const data = sanitizeEntryData({ kind: 'day', day: '2026-12-01', shots: [{ id: 'shot-1', attachmentId: ATTACHMENT, role: 'chart', chart: { ...FIT, offsetMin: Number.NaN } }, { id: 'shot-2', attachmentId: ATTACHMENT, role: 'chart', chart: 'nope' }] }, NOW)
    expect(data.shots).toHaveLength(2)
    expect(data.shots.every((shot) => !('chart' in shot))).toBe(true)
  })
})

describe('the sanitiser: a trade of 0.3.0', () => {
  it('keeps a star, a name and a fit; a day’s roles and notes do not belong on a trade', () => {
    const data = sanitizeEntryData(
      { ...blankData(), starredAt: NOW + 0.4, label: '  the 9:38\n short   off the highs ', dayNotes: { morning: 'x', writeUps: [] }, shots: [{ id: 'shot-1', attachmentId: ATTACHMENT, role: 'chart', caption: '', width: 10, height: 10, chart: FIT }, { id: 'shot-2', attachmentId: ATTACHMENT, role: 'morning' }] },
      NOW
    )
    expect(data.starredAt).toBe(NOW)
    expect(data.label).toBe('the 9:38 short off the highs')
    expect('dayNotes' in data).toBe(false)
    expect(data.shots.map((shot) => shot.role)).toEqual(['entry', 'entry'])
    expect(data.shots[0]!.chart).toEqual(FIT)
  })

  it('a star is a finite moment or nothing; a name is one line of at most 80 characters', () => {
    for (const bad of [null, 'yes', Number.NaN, Infinity, -1, true]) expect('starredAt' in sanitizeEntryData({ ...blankData(), starredAt: bad }, NOW)).toBe(false)
    expect('label' in sanitizeEntryData({ ...blankData(), label: '   ' }, NOW)).toBe(false)
    expect(sanitizeEntryData({ ...blankData(), label: 'x'.repeat(200) }, NOW).label).toHaveLength(80)
    expect(cleanLabel(' a\tb \n c ')).toBe('a b c')
  })

  it('an import mark from Tradesyncer keeps its source', () => {
    const mark = { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'Eval 1', key: 'Eval 1|MES|short|1' }], tIn: NOW, tOut: NOW + 52_000 }
    expect(sanitizeEntryData({ ...blankData(), imported: mark }, NOW).imported).toEqual(mark)
    expect('imported' in sanitizeEntryData({ ...blankData(), imported: { ...mark, source: 'elsewhere' } }, NOW)).toBe(false)
  })

  it('an entry of 0.2.0 comes out exactly as it went in, with no new key', () => {
    const before: EntryData = blankData({
      kind: 'run',
      entryMin: 582,
      instrument: 'MES',
      direction: 'long',
      rawText: ' scalped the open, 4 trades ',
      tradeCountMin: 4,
      tradeCountMax: 4,
      legs: [{ id: 'leg-1', accountId: null, unnamed: { count: 3, kind: 'evaluation', firm: null }, contracts: null, instrument: null, status: 'taken', netCents: 42000, netFrom: 'split', feesCents: null }],
      shots: [{ id: 'shot-1', attachmentId: ATTACHMENT, role: 'before', caption: 'The sweep', width: 800, height: 600 }],
      origins: { day: { from: 'default' } }
    })
    const after = sanitizeEntryData(JSON.parse(JSON.stringify(before)), NOW)
    expect(after).toEqual(before)
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
    expect(Object.keys(after.shots[0]!).sort()).toEqual(Object.keys(before.shots[0]!).sort())
  })
})

describe('the sanitiser: the profile of 0.3.0', () => {
  const base = (): JournalConfig => defaultJournalConfig()

  it('fees per side are cents for the markets it knows, from 0 to 5000', () => {
    const config = sanitizeJournalConfig({ ...base(), profile: { ...base().profile, feePerSide: { MES: 62, ES: 0, MNQ: 5001, NQ: -1, CL: 100, __proto__: 5 } } })
    expect(config.profile.feePerSide).toEqual({ MES: 62, ES: 0 })
    expect(sanitizeJournalConfig({ ...base(), profile: { ...base().profile, feePerSide: 'none' } }).profile.feePerSide).toBeUndefined()
  })

  it('the rules switch and the clock check are kept as sent, and only as booleans', () => {
    const on = sanitizeJournalConfig({ ...base(), profile: { ...base().profile, trackRules: true, clockChecked: true } }).profile
    expect([on.trackRules, on.clockChecked]).toEqual([true, true])
    const off = sanitizeJournalConfig({ ...base(), profile: { ...base().profile, trackRules: false, clockChecked: 'yes' } }).profile
    expect(off.trackRules).toBe(false)
    expect('clockChecked' in off).toBe(false)
  })

  it('a config of 0.2.0 passes through unchanged, its view included', () => {
    const stored: JournalConfig = { ...base(), ui: { ...base().ui, view: 'log' }, accounts: journal().accounts, groups: journal().groups }
    stored.profile.usualStop = { sp: 1000, nq: null }
    const after = sanitizeJournalConfig(JSON.parse(JSON.stringify(stored)))
    expect(after).toEqual(stored)
    expect(Object.keys(after.profile).sort()).toEqual(Object.keys(stored.profile).sort())
  })

  it('a stored journal that never chose a view opens on the calendar', () => {
    const { ui: _ui, ...rest } = base()
    expect(sanitizeJournalConfig(rest).ui.view).toBe('calendar')
    expect(sanitizeJournalConfig({ ...rest, ui: { lens: base().ui.lens } }).ui.view).toBe('calendar')
    expect(sanitizeJournalConfig(undefined).ui.view).toBe('calendar')
  })
})

// ---------------------------------------------------------------- the second guard

describe('a day record among the entries changes nothing', () => {
  const config = journal()
  const dayRecord = (id: string, patch: Partial<EntryData> = {}): Entry =>
    entry(id, { ...sanitizeEntryData({ kind: 'day', day: TODAY, rawText: 'fvg sweep silver bullet long mes, a day to remember', dayNotes: { morning: 'plan', writeUps: [] } }, NOW), ...patch })
  const real: Entry[] = [
    trade('a', 200, 40000, { setup: 'fvg', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }], instrument: 'MES', direction: 'long', entryMin: 582, rawText: 'fvg after the sweep', day: '2026-11-20' }),
    trade('b', -100, -20000, { setup: 'fvg', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }], instrument: 'MES', direction: 'long', entryMin: 590, rawText: 'fvg again' }),
    trade('c', 150, 30000, { instrument: 'MNQ', direction: 'short', entryMin: 600 })
  ]
  // Even one that somehow carries trade facts (it cannot, through the sanitiser) is left out.
  const loud = dayRecord('day-loud', { setup: 'fvg', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }], instrument: 'MES', direction: 'long', entryMin: 585, r: 900, outcome: 'win', legs: [money(999900)] })
  const mixed = [dayRecord('day-1'), ...real, loud]

  it('isTradeLike tells them apart, and a day record is neither live nor counted', () => {
    expect(real.every((item) => isTradeLike(item) && isTradeLike(item.data))).toBe(true)
    expect(isTradeLike(loud)).toBe(false)
    expect(isLive(loud)).toBe(false)
    expect(isCounted(loud)).toBe(false)
    expect(markOf(loud, PLAIN)).toBe('none')
  })

  it('query: the lens, the summary, the order, the groups, the facets and the search are the same', () => {
    const ctx = contextFor(real, config)
    const withDay = queryContext(config, mixed, TODAY)
    expect([...withDay.tells.entries()]).toEqual([...ctx.tells.entries()])
    const lens = config.ui.lens
    expect(filterEntries(mixed, lens, withDay)).toEqual(filterEntries(real, lens, ctx))
    expect(summarize(mixed, withDay)).toEqual(summarize(real, ctx))
    expect(sortEntries(mixed, [{ by: 'when', dir: 'asc' }], withDay)).toEqual(sortEntries(real, [{ by: 'when', dir: 'asc' }], ctx))
    for (const dim of ['day', 'setup', 'confluence', 'kind', 'outcome', 'starred', 'noted'] as const) expect(groupEntries(mixed, dim, withDay)).toEqual(groupEntries(real, dim, ctx))
    expect(facetCounts(mixed, withDay)).toEqual(facetCounts(real, ctx))
    expect(searchEntries(mixed, 'fvg', withDay).map((found) => found.id)).toEqual(searchEntries(real, 'fvg', ctx).map((found) => found.id))
    expect(searchEntries(mixed, 'remember', withDay)).toEqual([])
  })

  it('stats: every figure is the same', () => {
    const ctx = contextFor(real, config)
    const withDay = queryContext(config, mixed, TODAY)
    expect(computeOverview(mixed, withDay)).toEqual(computeOverview(real, ctx))
    expect(dailySeries(mixed, withDay)).toEqual(dailySeries(real, ctx))
    expect(equitySeries(mixed, withDay)).toEqual(equitySeries(real, ctx))
    expect(breakdown(mixed, 'setup', withDay)).toEqual(breakdown(real, 'setup', ctx))
  })

  it('look-alikes: a day record is never one, and has none', () => {
    const later = trade('later', 100, 10000, { setup: 'fvg', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }], instrument: 'MES', direction: 'long', entryMin: 584, day: '2026-11-30' })
    const earlierDay = dayRecord('day-early', { ...loud.data, day: '2026-11-20' })
    const found = findLookAlikes(later, [...mixed, earlierDay, later], config)
    expect(found.map((match) => match.entry.id).sort()).toEqual(findLookAlikes(later, [...real, later], config).map((match) => match.entry.id).sort())
    expect(found.length).toBeGreaterThan(0)
    expect(findLookAlikes({ ...loud, data: { ...loud.data, day: '2026-11-30' } }, real, config)).toEqual([])
  })

  it('the export holds no row for it', () => {
    expect(entriesToCsv(mixed, config)).toBe(entriesToCsv(real, config))
  })
})

// ---------------------------------------------------------------- the journal's clock

describe('the journal’s clock', () => {
  const WINTER = Date.UTC(2026, 11, 1, 16, 0) // 1 Dec 2026: New York UTC-5, Chicago UTC-6, London UTC+0, Sydney UTC+11
  const byId = (windows: readonly TimeWindow[], id: string): [number, number] => {
    const window = windows.find((item) => item.id === id)!
    return [window.startMin, window.endMin]
  }
  const h = (hours: number, minutes = 0): number => hours * 60 + minutes

  it('offsets come from the zone on that day', () => {
    expect(zoneOffsetMinutes(WINTER, 'America/New_York')).toBe(-300)
    expect(zoneOffsetMinutes(WINTER, 'America/Chicago')).toBe(-360)
    expect(zoneOffsetMinutes(Date.UTC(2026, 6, 1, 16, 0), 'America/Chicago')).toBe(-300)
    expect(zoneOffsetMinutes(WINTER, 'Australia/Sydney')).toBe(660)
  })

  it('Chicago: every window an hour earlier, the same stretch of the day', () => {
    const moved = shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'America/Chicago', WINTER)
    expect(byId(moved, 'ny-am')).toEqual([h(6), h(11)])
    expect(byId(moved, 'kz-ny-am')).toEqual([h(7, 30), h(10)])
    expect(byId(moved, 'asia')).toEqual([h(17), h(1)])
    // Midnight in New York is 23:00 in Chicago: the Asia killzone no longer ends on the hour 0.
    expect(byId(moved, 'kz-asia')).toEqual([h(19), h(23)])
    expect(moved.map((window) => [window.id, window.name, window.kind])).toEqual(DEFAULT_WINDOWS.map((window) => [window.id, window.name, window.kind]))
    // 8:40 in Chicago is 9:40 in New York: inside the NY AM killzone on both clocks.
    expect(inWindow(h(8, 40), moved.find((window) => window.id === 'kz-ny-am')!)).toBe(true)
  })

  it('London and Sydney: stretches pushed past midnight wrap', () => {
    const london = shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'Europe/London', WINTER)
    expect(byId(london, 'ny-am')).toEqual([h(12), h(17)])
    expect(byId(london, 'asia')).toEqual([h(23), h(7)])
    expect(byId(london, 'kz-asia')).toEqual([h(1), h(5)])
    const sydney = shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'Australia/Sydney', WINTER)
    // New York 7:00 is 23:00 in Sydney (16 hours ahead in December); noon is 4:00 the next morning.
    expect(byId(sydney, 'ny-am')).toEqual([h(23), h(4)])
    expect(inWindow(h(1, 30), sydney.find((window) => window.id === 'ny-am')!)).toBe(true)
    expect(byId(sydney, 'asia')).toEqual([h(10), h(18)])
  })

  it('across a daylight-saving difference the day decides', () => {
    // 20 March 2026: New York is already on summer time (UTC-4), London is not yet (UTC+0): four hours apart, not five.
    const march = Date.UTC(2026, 2, 20, 15, 0)
    expect(byId(shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'Europe/London', march), 'ny-am')).toEqual([h(11), h(16)])
    // 1 July: both on summer time, five hours again.
    expect(byId(shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'Europe/London', Date.UTC(2026, 6, 1, 15, 0)), 'ny-am')).toEqual([h(12), h(17)])
  })

  it('there and back gives the same windows; the same clock changes nothing', () => {
    const there = shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'Australia/Sydney', WINTER)
    expect(shiftWindows(there, 'Australia/Sydney', 'America/New_York', WINTER)).toEqual(DEFAULT_WINDOWS)
    expect(shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'America/New_York', WINTER)).toEqual(DEFAULT_WINDOWS)
    expect(shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'America/Toronto', WINTER)).toEqual(DEFAULT_WINDOWS)
  })

  it('sameClock: another name for the same clock is the same clock', () => {
    expect(sameClock('America/Chicago', 'America/Chicago', WINTER)).toBe(true)
    expect(sameClock('America/New_York', 'America/Toronto', WINTER)).toBe(true)
    expect(sameClock('America/New_York', 'America/Chicago', WINTER)).toBe(false)
    // Phoenix has Denver's time in winter only.
    expect(sameClock('America/Phoenix', 'America/Denver', WINTER)).toBe(false)
  })

  it('a new journal starts on the computer’s zone with its sessions at their New York hours', () => {
    const config = defaultJournalConfig('America/Chicago', WINTER)
    expect(config.profile.timeZone).toBe('America/Chicago')
    expect(config.profile.clockChecked).toBe(true)
    expect(config.windows).toEqual(shiftWindows(DEFAULT_WINDOWS, 'America/New_York', 'America/Chicago', WINTER))
    expect(config.ui.view).toBe('calendar')
    // It is a complete config: storing it changes nothing.
    expect(sanitizeJournalConfig(JSON.parse(JSON.stringify(config)))).toEqual(config)
  })

  it('without a zone, or with one the runtime does not know, it is the New York journal', () => {
    const plain = defaultJournalConfig()
    expect(plain.profile.timeZone).toBe(DEFAULT_TIME_ZONE)
    expect('clockChecked' in plain.profile).toBe(false)
    expect(plain.windows).toEqual(DEFAULT_WINDOWS)
    const unknown = defaultJournalConfig('Mars/Olympus', WINTER)
    expect(unknown.profile.timeZone).toBe(DEFAULT_TIME_ZONE)
    expect(unknown.windows).toEqual(DEFAULT_WINDOWS)
  })
})
