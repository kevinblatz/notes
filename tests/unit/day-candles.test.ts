/** A trading day's one-minute candles (src/shared/candles): the contract's name at the feed, the day's hours, the packing, and whether they are the ones he traded. Everything here is made up. */
import { describe, expect, it } from 'vitest'
import { ctMoment, MINUTE_MS } from '@shared/bias/clock'
import { continuousName, datedName, frontName, rootOfName } from '@shared/candles/contract'
import { daysInReach, hoursOf, isOver, ofDay, type Candle } from '@shared/candles/day'
import { fillsOn, fits } from '@shared/candles/fits'
import { packCandles, unpackCandles } from '@shared/candles/pack'
import type { EntryData } from '@shared/trades/types'
import { pressed } from '../../src/main/store/candles'
import { madeDay } from './made-candles'
import { entry } from './trades/fixtures'

const DAY = '2026-12-01'
const at = (hour: number, minute: number, second = 0): number => ctMoment(DAY, hour * 60 + minute) + second * 1000

describe('what the feed calls a contract', () => {
  it('the file names the contract, with one digit of its year or two', () => {
    expect(datedName('MESZ6', '2026-12-01')).toBe('MESZ26.CME')
    expect(datedName('mnqz6', '2026-12-01')).toBe('MNQZ26.CME')
    expect(datedName('ESH7', '2026-12-17')).toBe('ESH27.CME')
    expect(datedName('MESH27', '2026-12-17')).toBe('MESH27.CME')
    // A contract that was traded that day had not expired: 0 after 2029 is 2030.
    expect(datedName('MESH0', '2029-12-20')).toBe('MESH30.CME')
    // A name without a month, or of a market the journal does not know, is not one to ask for.
    expect(datedName('MES', '2026-12-01')).toBeNull()
    expect(datedName('GCG7', '2026-12-01')).toBeNull()
    expect(datedName('CLF7', '2026-12-01')).toBeNull()
  })

  it('the contract in front changes over on the Monday before the third Friday', () => {
    expect(frontName('MES', '2026-12-11')).toBe('MESZ26.CME')
    expect(frontName('MES', '2026-12-14')).toBe('MESH27.CME')
    expect(frontName('MNQ', '2026-12-21')).toBe('MNQH27.CME')
    expect(frontName('MES', '2026-09-11')).toBe('MESU26.CME')
    expect(frontName('MES', '2026-09-14')).toBe('MESZ26.CME')
  })

  it('and back to its market', () => {
    for (const root of ['MES', 'ES', 'MNQ', 'NQ'] as const) {
      expect(rootOfName(continuousName(root))).toBe(root)
      expect(rootOfName(frontName(root, DAY))).toBe(root)
    }
    for (const name of ['GC=F', 'MES', 'MES.CME', '^VIX', '', 'MESZ26.CBT']) expect(rootOfName(name), name).toBeNull()
  })
})

describe('the hours of a trading day', () => {
  it('5:00 PM the evening before to 4:00 PM, Monday from Sunday evening; none on a weekend or when it is closed', () => {
    expect(hoursOf('2026-12-01')).toEqual({ open: ctMoment('2026-11-30', 17 * 60), stop: ctMoment('2026-12-01', 16 * 60) })
    expect(hoursOf('2026-11-30')!.open).toBe(ctMoment('2026-11-29', 17 * 60))
    expect(hoursOf('2026-12-05')).toBeNull()
    expect(hoursOf('2026-12-06')).toBeNull()
    expect(hoursOf('2026-12-25')).toBeNull()
  })

  it('stops where a holiday stops it', () => {
    expect(hoursOf('2026-11-27')!.stop).toBe(ctMoment('2026-11-27', 12 * 60 + 15))
    expect(hoursOf('2026-11-26')!.stop).toBe(ctMoment('2026-11-26', 12 * 60))
  })

  it('is over only when the feed, which runs behind, has caught up with its end', () => {
    expect(isOver(DAY, at(16, 0))).toBe(false)
    expect(isOver(DAY, at(16, 44))).toBe(false)
    expect(isOver(DAY, at(16, 45))).toBe(true)
  })

  it('the days within the feed’s reach are the trading days of the last four weeks, whole ones only', () => {
    const days = daysInReach(at(17, 30))
    expect(days[days.length - 1]).toBe('2026-12-01')
    expect(days[0]).toBe('2026-11-04')
    expect(days).not.toContain('2026-11-28')
    expect(days).toContain('2026-11-26')
    expect(days).toHaveLength(20)
  })

  it('takes a day out of a longer run and leaves a hole a hole', () => {
    const all = ['2026-11-30', '2026-12-01', '2026-12-02'].flatMap((day) => madeDay(day))
    const gone = (t: number): boolean => t >= at(10, 0) && t < at(10, 7)
    const bars = all.filter((candle) => !gone(candle.t)).map(({ t, o, h, l, c }) => ({ t, o: o / 100, h: h / 100, l: l / 100, c: c / 100 }))
    const candles = ofDay(bars, DAY)
    expect(candles).toEqual(madeDay(DAY, { without: gone }))
    expect(candles).toHaveLength(1380 - 7)
  })
})

describe('a packed day', () => {
  it('reads back to the hundredth, holes and all', () => {
    for (const made of [madeDay(DAY), madeDay('2026-11-27'), madeDay(DAY, { without: (t) => t % (17 * MINUTE_MS) < 5 * MINUTE_MS }), []]) expect(unpackCandles(packCandles(made))).toEqual(made)
    // A price that is no whole tick (another market, or a slip of the feed) is kept as it is.
    const odd: Candle[] = [{ t: at(9, 30), o: 700013, h: 700040, l: 699990, c: 700001 }]
    expect(unpackCandles(packCandles(odd))).toEqual(odd)
  })

  it('that is damaged is no day, and never a wrong one', () => {
    const bytes = packCandles(madeDay(DAY).slice(0, 200))
    expect(unpackCandles(bytes.subarray(0, bytes.length - 1))).toBeNull()
    expect(unpackCandles(Uint8Array.from([...bytes, 0]))).toBeNull()
    expect(unpackCandles(Uint8Array.from([9, ...bytes.subarray(1)]))).toBeNull()
    expect(unpackCandles(new Uint8Array(0))).toBeNull()
    expect(unpackCandles(Uint8Array.from([1, 25, 255, 255, 255, 255, 255, 255, 255, 255, 1]))).toBeNull()
  })

  it('a year of trading days takes about a megabyte', () => {
    const year: number[] = []
    for (let month = 1; month <= 12; month++) for (const date of ['07', '14', '21']) {
      const day = `2026-${String(month).padStart(2, '0')}-${date}`
      if (hoursOf(day)) year.push(pressed(madeDay(day)).length)
    }
    const perDay = year.reduce((sum, size) => sum + size, 0) / year.length
    expect(perDay * 252).toBeLessThan(1.5 * 1024 * 1024)
  })
})

describe('whether the candles are the ones he traded', () => {
  const candles = madeDay(DAY)
  const minute = (hour: number, min: number): Candle => candles.find((candle) => candle.t === at(hour, min))!
  const trade = (id: string, tIn: number, entryPrice: number | null, tOut: number | null, exitPrice: number | null, contract = 'MESZ6'): { data: EntryData } => ({
    data: entry(id, { day: DAY, instrument: 'MES', direction: 'long', entryPrice, exitPrice, imported: { source: 'tradovate', at: tIn, contract, trades: [], tIn, tOut } }).data
  })
  const good = trade('a', at(9, 38, 20), minute(9, 38).h, at(9, 47, 59), minute(9, 47).l)
  const check = (...entries: Array<{ data: EntryData }>): boolean => fillsOn(entries, DAY).every((of) => fits(candles, of))

  it('yes, when every fill lies in the candle of its own minute, to within one tick', () => {
    expect(check(good)).toBe(true)
    expect(check(good, trade('b', at(10, 5), minute(10, 5).h + 25, at(10, 9), minute(10, 9).l - 25))).toBe(true)
  })

  it('no, when one fill of the day lies a tick further out, whatever the others do', () => {
    expect(check(good, trade('b', at(10, 5), minute(10, 5).h + 50, at(10, 9), minute(10, 9).l))).toBe(false)
    expect(check(good, trade('b', at(10, 5), minute(10, 5).o, at(10, 9), minute(10, 9).l - 50))).toBe(false)
  })

  it('no, with the next contract’s prices, or with the clock an hour out', () => {
    const next = candles.map(({ t, o, h, l, c }) => ({ t, o: o + 6600, h: h + 6600, l: l + 6600, c: c + 6600 }))
    expect(fits(next, fillsOn([good], DAY)[0]!)).toBe(false)
    const tight = candles.map((candle) => (candle.t === at(8, 38) ? { ...candle, h: minute(9, 38).h - 200, l: minute(9, 38).h - 400, o: minute(9, 38).h - 300, c: minute(9, 38).h - 300 } : candle))
    expect(fits(tight, fillsOn([trade('a', at(8, 38, 20), minute(9, 38).h, at(9, 47), minute(9, 47).l)], DAY)[0]!)).toBe(false)
  })

  it('no, when the minute of a fill is a hole', () => {
    expect(fits(candles.filter((candle) => candle.t !== at(9, 47)), fillsOn([good], DAY)[0]!)).toBe(false)
  })

  it('an average of several fills lies somewhere in the trade, not in one minute', () => {
    const span = candles.filter((candle) => candle.t >= at(9, 38) && candle.t <= at(9, 47))
    const low = Math.min(...span.map((candle) => candle.l))
    const high = Math.max(...span.map((candle) => candle.h))
    const middle = Math.round((low + high) / 2 / 25) * 25 + 12
    expect(check(trade('a', at(9, 38), minute(9, 38).o, at(9, 47), middle))).toBe(true)
    expect(check(trade('a', at(9, 38), minute(9, 38).o, at(9, 47), high + 40))).toBe(false)
  })

  it('no fills, or a trade whose price the file does not say, are no proof', () => {
    expect(fillsOn([], DAY)).toEqual([])
    expect(fits(candles, { root: 'MES', fills: [], unsure: false })).toBe(false)
    expect(check(good, trade('b', at(10, 5), null, at(10, 9), minute(10, 9).l))).toBe(false)
  })

  it('only a file’s trades of that trading day count, each market by itself', () => {
    const typed = { data: entry('t', { day: DAY, instrument: 'MES', entryMin: 10 * 60, entryPrice: 1 }).data }
    const evening = trade('e', ctMoment(DAY, 17 * 60 + 5), 1, null, null)
    const other = trade('n', at(9, 0), 2500000, at(9, 10), 2500100, 'MNQZ6')
    const gold = trade('g', at(9, 0), 300000, at(9, 10), 300100, 'GCG7')
    const found = fillsOn([typed, evening, good, other, gold], DAY)
    expect(found.map(({ root, contracts, fills }) => [root, contracts, fills.length])).toEqual([['MNQ', ['MNQZ6'], 2], ['MES', ['MESZ6'], 2]])
  })
})
