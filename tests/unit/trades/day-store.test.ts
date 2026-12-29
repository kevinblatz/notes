/**
 * The window's side of the day rebuild, its pure parts: which of two records is a day's and how
 * another's words and pictures are added to it; a day's trades in time order and a trade's number;
 * the question about the clock; an imported entry read again on another clock; and how the day
 * rebuild writes a day, a held time and a trade in one line. Everything is made up for the test.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_TIME_ZONE } from '@shared/trades/defaults'
import { MAX_PARAGRAPH, MAX_SHOTS, sanitizeEntryData } from '@shared/trades/sanitize'
import { computerZone, journalClock, reclocked, tradingDayAt } from '@shared/trades/time'
import type { Entry, EntryData, ImportMark, Shot } from '@shared/trades/types'
import { dayLine, heldFor, pts, shortTally, tallyOf, toneOf, tradeName, tradeTitle, zoneName } from '../../../src/renderer/src/trades/format'
import { clockQuestion, dayRecordOf, dayTradesOf, lensEntries, lensSummary, tradeNumberOf } from '../../../src/renderer/src/trades/select'
import { dayRecordById, entryById, getTrades, mergeDayData, setTrades, splitDayRecords } from '../../../src/renderer/src/trades/store'
import { TODAY, entry, journal, trade } from './fixtures'
import { blankData } from './harness'

const NOW = Date.UTC(2026, 11, 1, 16, 0)
const DAY = '2026-12-01'

const shot = (id: string, attachmentId: string, role: Shot['role'] = 'morning'): Shot => ({ id, attachmentId, role, caption: '', width: 800, height: 600 })

function dayData(patch: Partial<EntryData> = {}, day = DAY): EntryData {
  return { ...sanitizeEntryData({ kind: 'day', day, loggedAt: NOW }, NOW), ...patch }
}

function dayRecord(id: string, createdAt: number, patch: Partial<EntryData> = {}, day = DAY): Entry {
  return { id, revision: 1, createdAt, updatedAt: createdAt, deletedAt: null, data: dayData(patch, day) }
}

describe('two records for one day', () => {
  it('the oldest is the day’s; the others are its extras, oldest first', () => {
    const a = dayRecord('rec-a', 300)
    const b = dayRecord('rec-b', 100)
    const c = dayRecord('rec-c', 200)
    const other = dayRecord('rec-d', 50, {}, '2026-12-02')
    const split = splitDayRecords([a, b, c, other])
    expect(split.days[DAY]).toBe(b)
    expect(split.dayExtras[DAY]).toEqual([c, a])
    expect(split.days['2026-12-02']).toBe(other)
    expect('2026-12-02' in split.dayExtras).toBe(false)
  })

  it('made at the same moment: the choice is the same whatever the order', () => {
    const a = dayRecord('rec-a', 100)
    const b = dayRecord('rec-b', 100)
    expect(splitDayRecords([a, b]).days[DAY]).toBe(a)
    expect(splitDayRecords([b, a]).days[DAY]).toBe(a)
  })

  it('the other’s words, plan, write-ups and pictures are added, in order, exactly as typed', () => {
    const mine = dayData({ rawText: 'slept badly', shots: [shot('s1', 'att-00000001')], dayNotes: { morning: 'bias short', writeUps: [{ id: 'w2', at: NOW + 10, text: 'second write-up' }] } })
    const theirs = dayData({ rawText: ' stopped after three ', shots: [shot('s1', 'att-00000002', 'chart'), shot('s9', 'att-00000001')], dayNotes: { morning: 'no trades before 8:30', writeUps: [{ id: 'w1', at: NOW, text: 'first write-up' }] } })
    const merged = mergeDayData(mine, theirs)!
    expect(merged.rawText).toBe('slept badly\n\n stopped after three ')
    expect(merged.dayNotes!.morning).toBe('bias short\n\nno trades before 8:30')
    expect(merged.dayNotes!.writeUps.map((item) => item.id)).toEqual(['w1', 'w2'])
    // The same picture in the same place is there once; a clashing id gets one of its own.
    expect(merged.shots.map((item) => [item.attachmentId, item.role])).toEqual([['att-00000001', 'morning'], ['att-00000002', 'chart']])
    expect(new Set(merged.shots.map((item) => item.id)).size).toBe(2)
    expect(merged.kind).toBe('day')
    expect(merged.day).toBe(DAY)
  })

  it('nothing is added twice: adding the same record again changes nothing', () => {
    const mine = dayData({ rawText: 'slept badly' })
    const theirs = dayData({ rawText: 'stopped after three', shots: [shot('s2', 'att-00000002')], dayNotes: { morning: 'plan', writeUps: [{ id: 'w1', at: NOW, text: 'the write-up' }] } })
    const once = mergeDayData(mine, theirs)!
    expect(mergeDayData(once, theirs)).toBe(once)
    // The same write-up under another id (a copy made by a backup) is the same write-up.
    expect(mergeDayData(once, dayData({ dayNotes: { morning: '', writeUps: [{ id: 'w1-copy', at: NOW, text: 'the write-up' }] } }))).toBe(once)
    expect(mergeDayData(mine, dayData())).toBe(mine)
  })

  it('what does not fit is not cut: the other record is left as it is', () => {
    const long = 'x'.repeat(MAX_PARAGRAPH - 5)
    expect(mergeDayData(dayData({ rawText: long }), dayData({ rawText: 'ten more words' }))).toBeNull()
    const full = Array.from({ length: MAX_SHOTS }, (_, index) => shot(`s${index}`, `att-${String(index).padStart(8, '0')}`))
    expect(mergeDayData(dayData({ shots: full }), dayData({ shots: [shot('extra', 'att-99999999')] }))).toBeNull()
  })
})

describe('a day’s trades and its record in the store', () => {
  const config = journal()
  const morning = [
    trade('late', 100, 10000, { day: DAY, entryMin: 600 }),
    trade('early', -100, -5000, { day: DAY, entryMin: 578 }),
    trade('middle', null, null, { day: DAY, entryMin: 590, missed: true }),
    entry('words-only', { day: DAY, rawText: 'just a thought' }),
    trade('other-day', 200, 20000, { day: TODAY, entryMin: 580 })
  ]
  const record = dayRecord('rec-day', 10, { rawText: 'a day to remember' })
  const draft: Entry = { ...entry('the-draft', { day: DAY, rawText: 'half typed' }), data: { ...blankData({ day: DAY, rawText: 'half typed' }), draft: true } }
  setTrades({ loaded: true, config, entries: Object.fromEntries(morning.map((item) => [item.id, item])), draft, days: { [DAY]: record }, dayExtras: {} })

  it('the day’s trades come in time order, never the draft, never the day’s record', () => {
    expect(dayTradesOf(DAY).map((item) => item.id)).toEqual(['early', 'middle', 'late', 'words-only'])
    expect(dayTradesOf(TODAY).map((item) => item.id)).toEqual(['other-day'])
    expect(dayTradesOf('2026-12-24')).toEqual([])
    expect(dayTradesOf(DAY)).toBe(dayTradesOf(DAY))
    expect(dayTradesOf('2026-12-24')).toBe(dayTradesOf('2026-12-25'))
  })

  it('a trade’s number is its place among its day’s trades that count, from 1: a setup not taken and a note have none', () => {
    expect(tradeNumberOf('early')).toBe(1)
    expect(tradeNumberOf('late')).toBe(2)
    expect(tradeNumberOf('middle')).toBeNull()
    expect(tradeNumberOf('words-only')).toBeNull()
    expect(tradeNumberOf('other-day')).toBe(1)
    expect(tradeNumberOf('the-draft')).toBeNull()
    expect(tradeNumberOf('rec-day')).toBeNull()
    expect(tradeNumberOf('nobody')).toBeNull()
  })

  it('the record is found by its day and by its id, and is in no list or sum', () => {
    expect(dayRecordOf(DAY)).toBe(record)
    expect(dayRecordOf(TODAY)).toBeNull()
    expect(dayRecordById('rec-day')).toBe(record)
    expect(entryById('rec-day')).toBe(record)
    expect(entryById('early')).toBe(morning[1])
    expect(lensEntries().some((item) => item.id === 'rec-day')).toBe(false)
    expect(lensEntries()).toHaveLength(morning.length)
    expect(lensSummary().entries).toBe(morning.length)
  })
})

describe('the question about the clock', () => {
  const computer = computerZone()!
  // A clock that is surely not this computer's.
  const elsewhere = computer === 'Pacific/Kiritimati' ? 'Pacific/Pago_Pago' : 'Pacific/Kiritimati'
  const withClock = (timeZone: string, clockChecked?: boolean): void => {
    const config = journal()
    config.profile = { ...config.profile, timeZone, ...(clockChecked === undefined ? {} : { clockChecked }) }
    setTrades({ loaded: true, config })
  }

  it('is asked while the journal’s clock differs from the computer’s and was never compared', () => {
    withClock(elsewhere)
    expect(clockQuestion()).toEqual({ journal: elsewhere, computer })
    expect(clockQuestion()).toBe(clockQuestion())
    withClock(elsewhere, false)
    expect(clockQuestion()).toEqual({ journal: elsewhere, computer })
  })

  it('is not asked once compared, on the same clock, or before the journal is here', () => {
    withClock(elsewhere, true)
    expect(clockQuestion()).toBeNull()
    withClock(computer)
    expect(clockQuestion()).toBeNull()
    withClock(elsewhere)
    setTrades({ loaded: false })
    expect(clockQuestion()).toBeNull()
    expect(clockQuestion({ ...getTrades(), loaded: true })).not.toBeNull()
  })
})

describe('an imported entry on another clock', () => {
  const NY = DEFAULT_TIME_ZONE
  const CHICAGO = 'America/Chicago'
  // Tue 1 Dec 2026, 9:38:20 to 9:39:12 in Chicago.
  const tIn = Date.UTC(2026, 11, 1, 15, 38, 20)
  const tOut = Date.UTC(2026, 11, 1, 15, 39, 12)
  const mark = (patch: Partial<ImportMark> = {}): ImportMark => ({ source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'Eval 1', key: 'k' }], tIn, tOut, ...patch })
  const imported = (patch: Partial<EntryData> = {}): EntryData => blankData({ day: tradingDayAt(tIn, NY), entryMin: journalClock(tIn, NY).minutes, exitMin: journalClock(tOut, NY).minutes, imported: mark(), ...patch })

  it('gets its minutes again from the file’s moments', () => {
    const before = imported()
    expect([before.entryMin, before.exitMin]).toEqual([10 * 60 + 38, 10 * 60 + 39])
    const after = reclocked(before, NY, CHICAGO)
    expect([after.entryMin, after.exitMin, after.day]).toEqual([9 * 60 + 38, 9 * 60 + 39, '2026-12-01'])
    expect(reclocked(after, CHICAGO, NY)).toEqual(before)
  })

  it('keeps the same evening session in Chicago and New York, retaining other local boundaries', () => {
    // Monday 30 Nov 2026, 17:30 in Chicago is 18:30 in New York. Both are Tuesday's trading day.
    const evening = Date.UTC(2026, 10, 30, 23, 30)
    const before = imported({ day: tradingDayAt(evening, NY), entryMin: journalClock(evening, NY).minutes, exitMin: null, imported: mark({ tIn: evening, tOut: null }) })
    expect(before.day).toBe('2026-12-01')
    const after = reclocked(before, NY, CHICAGO)
    expect([after.day, after.entryMin, after.exitMin]).toEqual(['2026-12-01', 17 * 60 + 30, null])
    expect(reclocked(after, CHICAGO, NY)).toEqual(before)
    expect(reclocked(before, NY, 'America/Los_Angeles')).toMatchObject({ day: '2026-11-30', entryMin: 15 * 60 + 30 })
  })

  it('what he typed stays as typed: a time typed over the file’s, and an entry no file supplied', () => {
    const typedOver = imported({ entryMin: 9 * 60 + 40 })
    const after = reclocked(typedOver, NY, CHICAGO)
    expect(after.entryMin).toBe(9 * 60 + 40)
    expect(after.exitMin).toBe(9 * 60 + 39)
    const typed = blankData({ day: '2026-12-01', entryMin: 9 * 60 + 38, exitMin: 9 * 60 + 50 })
    expect(reclocked(typed, NY, CHICAGO)).toBe(typed)
    const same = imported()
    expect(reclocked(same, NY, 'America/Toronto')).toBe(same)
  })
})

describe('how the day rebuild writes things', () => {
  it('a day’s line and its short form', () => {
    expect(dayLine({ trades: 11, wins: 6, losses: 4, flats: 1 })).toBe('11 trades · 6 W 4 L 1 BE')
    expect(dayLine({ trades: 1, wins: 1, losses: 0, flats: 0 })).toBe('1 trade · 1 W')
    expect(dayLine({ trades: 3, wins: 0, losses: 1, flats: 2 })).toBe('3 trades · 1 L 2 BE')
    expect(dayLine({ trades: 2, wins: 0, losses: 0, flats: 0 })).toBe('2 trades')
    expect(shortTally({ wins: 6, losses: 4 })).toBe('6 W 4 L')
    expect(shortTally({ wins: 0, losses: 2 })).toBe('2 L')
    expect(shortTally({ wins: 2, losses: 1, flats: 1 })).toBe('2 W 1 L 1 BE')
    expect(shortTally({ wins: 0, losses: 0, breakevens: 1 })).toBe('1 BE')
    expect(shortTally({ wins: 0, losses: 0 })).toBe('')
    expect(tallyOf({ trades: 11, wins: 6, losses: 4, breakevens: 1 })).toEqual({ trades: 11, wins: 6, losses: 4, flats: 1 })
  })

  it('how long a trade was held', () => {
    expect(heldFor(52_000)).toBe('52s')
    expect(heldFor(0)).toBe('0s')
    expect(heldFor(59_999)).toBe('59s')
    expect(heldFor(60_000)).toBe('1 min')
    expect(heldFor(11 * 60_000 + 40_000)).toBe('11 min')
    expect(heldFor(65 * 60_000)).toBe('1 h 5 min')
    expect(heldFor(2 * 3_600_000)).toBe('2 h')
    expect(heldFor(null)).toBeNull()
    expect(heldFor(-5)).toBeNull()
    expect(heldFor(Number.NaN)).toBeNull()
  })

  it('points with their sign and unit, and which way a figure is coloured', () => {
    expect(pts(1600)).toBe('+16 pts')
    expect(pts(-425)).toBe('−4.25 pts')
    expect(pts(100)).toBe('+1 pt')
    expect(pts(0)).toBe('0 pts')
    expect([toneOf(1), toneOf(-1), toneOf(0)]).toEqual(['gain', 'loss', 'flat'])
  })

  it('a trade in one line, from its facts or from his own name', () => {
    expect(tradeName(blankData({ instrument: 'MES', direction: 'long', entryMin: 578 }))).toBe('MES long at 9:38')
    expect(tradeName(blankData({ direction: 'short', entryMin: 578 }))).toBe('Short at 9:38')
    expect(tradeName(blankData({ instrument: 'NQ', direction: 'short' }))).toBe('NQ short')
    expect(tradeName(blankData({ entryMin: 578 }))).toBe('Trade at 9:38')
    expect(tradeName(blankData())).toBe('Trade')
    // A time the app filled in by default was never said: it is not written.
    expect(tradeName(blankData({ instrument: 'MES', direction: 'long', entryMin: 578, origins: { entryMin: { from: 'default' } } }))).toBe('MES long')
    expect(tradeName(blankData({ kind: 'run', instrument: 'MES', windowStartMin: 570 }))).toBe('MES run of trades at 9:30')
    expect(tradeName(blankData({ kind: 'run' }))).toBe('Run of trades')
    expect(tradeTitle(blankData({ instrument: 'MES', direction: 'long', entryMin: 578, label: 'the short off the highs' }))).toBe('the short off the highs')
    expect(tradeTitle(blankData({ instrument: 'MES', direction: 'long', entryMin: 578, label: '  ' }))).toBe('MES long at 9:38')
  })

  it('a clock by its city', () => {
    expect(zoneName('America/New_York')).toBe('New York')
    expect(zoneName('America/Chicago')).toBe('Chicago')
    expect(zoneName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
    expect(zoneName('UTC')).toBe('UTC')
  })
})
