/**
 * The kept candles as the window reads them: which market of a day may be drawn (trades/chart/feed.ts)
 * and what Q's Behavior takes from them (q/behavior/kept.ts). A day is his only when every fill of it,
 * in both calendars, lies in its own minute's candle. Every candle and trade is made up; the day's
 * candles come from a stand-in for the main process.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CT, ctMoment, MINUTE_MS } from '@shared/bias/clock'
import type { Candle } from '@shared/candles/day'
import { packCandles, type PackedCandles } from '@shared/candles/pack'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Entry, EntryData } from '@shared/trades/types'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { emptyCheckins } from '../../src/renderer/src/q/behavior/checkins'
import { pathAfter, pathThrough, type Bars } from '../../src/renderer/src/q/behavior/path'
import { report } from '../../src/renderer/src/q/behavior/report'
import { clearTrades, getTrades, setTrades } from '../../src/renderer/src/trades/store'
import { madeDay } from './made-candles'
import { entry } from './trades/fixtures'

const kept: Record<string, PackedCandles[]> = {}
const asked: string[] = []
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    dayCandles: vi.fn(async (day: string) => {
      asked.push(day)
      return kept[day] ?? []
    })
  }
}))

interface FeedMarket {
  root: string
  day: string
  candles: Candle[]
}
// Through vi.importActual: the node project has no DOM, so its type check does not follow these into the window's code.
const feed = await vi.importActual<{
  askFeedDay: (day: string) => Promise<void>
  feedMarkets: (day: string) => readonly FeedMarket[]
  feedOf: (entry: Entry) => FeedMarket | null
  useFeed: { setState: (state: { days: Record<string, never> }, replace: true) => void }
}>('../../src/renderer/src/trades/chart/feed')
const { keptBars } = await vi.importActual<{ keptBars: (entries: readonly Entry[], moments: readonly { at: number }[]) => Promise<Bars[]> }>('../../src/renderer/src/q/behavior/kept')

const DAY = '2026-12-09'
const config = { ...defaultJournalConfig(CT, ctMoment(DAY, 600)), profile: { ...defaultJournalConfig(CT, ctMoment(DAY, 600)).profile, timeZone: CT } }
const candles = madeDay(DAY)
const at = (hour: number, minute: number, day = DAY): number => ctMoment(day, hour * 60 + minute)
const close = (t: number, of: readonly Candle[] = candles): number => of.find((candle) => candle.t === t)!.c
const pack = (symbol: string, of: readonly Candle[]): PackedCandles => ({ symbol, bytes: packCandles(of) })

/** A trade out of his file from one minute to another, filled at those minutes' closes. */
function traded(id: string, from: number, to: number, patch: Partial<EntryData> = {}, contract = 'MESZ6'): Entry {
  return entry(id, {
    day: DAY,
    instrument: 'MES',
    direction: 'long',
    contracts: 2,
    entryPrice: close(from),
    exitPrice: close(to),
    imported: { source: 'tradesyncer', at: to, contract, trades: [{ account: 'Sample-1', key: id }], tIn: from + 21_000, tOut: to + 9_000 },
    ...patch
  })
}
const journalOf = (...entries: Entry[]): void => setTrades({ loaded: true, config, entries: Object.fromEntries(entries.map((item) => [item.id, item])) })

beforeEach(() => {
  clearTrades()
  asked.length = 0
  for (const day of Object.keys(kept)) delete kept[day]
  feed.useFeed.setState({ days: {} }, true)
})
afterEach(() => clearTrades())

describe('which markets of a day may be drawn', () => {
  const first = traded('first', at(8, 52), at(9, 14))
  const second = traded('second', at(9, 41), at(9, 47), { book: 'funded' })

  it('one whose every fill lies in its minute, with the candles from before 8:25 on', async () => {
    kept[DAY] = [pack('MES=F', candles)]
    journalOf(first, second)
    expect(feed.feedMarkets(DAY)).toEqual([])
    await feed.askFeedDay(DAY)
    const [market, ...others] = feed.feedMarkets(DAY)
    expect(others).toEqual([])
    expect(market).toMatchObject({ root: 'MES', day: DAY })
    expect(market!.candles[0]!.t).toBeLessThanOrEqual(at(8, 25))
    expect(market!.candles.find((candle) => candle.t === at(9, 14))).toEqual(candles.find((candle) => candle.t === at(9, 14)))
    expect(feed.feedOf(first)).toBe(market)
    // The same list until something changes, so nothing on screen is drawn twice.
    expect(feed.feedMarkets(DAY)).toBe(feed.feedMarkets(DAY))
  })

  it('none when one fill of the other calendar lies outside', async () => {
    kept[DAY] = [pack('MES=F', candles)]
    journalOf(first, { ...second, data: { ...second.data, exitPrice: close(at(9, 47)) + 4000 } })
    await feed.askFeedDay(DAY)
    expect(feed.feedMarkets(DAY)).toEqual([])
    expect(feed.feedOf(first)).toBeNull()
    // His words on the trade change nothing, and a figure he puts right does.
    journalOf(first, second)
    expect(feed.feedMarkets(DAY)).toHaveLength(1)
  })

  it('takes the contract his fills lie in, whatever it is called', async () => {
    const higher = candles.map((candle) => ({ t: candle.t, o: candle.o + 6500, h: candle.h + 6500, l: candle.l + 6500, c: candle.c + 6500 }))
    kept[DAY] = [pack('MESH27.CME', higher), pack('MES=F', candles)]
    journalOf(first)
    await feed.askFeedDay(DAY)
    expect(feed.feedMarkets(DAY)[0]!.candles.find((candle) => candle.t === at(9, 0))).toEqual(candles.find((candle) => candle.t === at(9, 0)))
  })

  it('a trade he only said, a missed one and one he moved to another day are never drawn on them', async () => {
    kept[DAY] = [pack('MES=F', candles)]
    const said = entry('said', { day: DAY, instrument: 'MES', direction: 'long', entryPrice: 1, entryMin: 540 })
    const moved = { ...first, id: 'moved', data: { ...first.data, day: '2026-12-08' } }
    journalOf(first, said, moved)
    await feed.askFeedDay(DAY)
    expect(feed.feedMarkets(DAY)).toHaveLength(1)
    expect([said, moved].map((item) => feed.feedOf(item))).toEqual([null, null])
  })
})

describe('what Q’s Behavior reads of them', () => {
  const now = ctMoment('2026-12-11', 600)

  it('a day he traded and a day he only passed on, each only around what he did', async () => {
    const other = '2026-12-08'
    kept[DAY] = [pack('MES=F', candles)]
    kept[other] = [pack('MES=F', madeDay(other))]
    const trade = traded('one', at(9, 41), at(9, 47))
    journalOf(trade)
    const [bars, ...rest] = await keptBars([trade], [{ at: at(10, 5, other) + 20_000 }])
    expect(rest).toEqual([])
    expect(bars).toMatchObject({ symbol: 'MES', intervalMs: MINUTE_MS })
    expect(asked).toEqual([other, DAY])
    // An hour's move after the exit is in it, the rest of the day is not.
    const mine = bars!.bars.filter((bar) => bar.time >= at(0, 0))
    expect(mine[0]!.time).toBe(at(9, 41))
    expect(mine[mine.length - 1]!.time).toBeGreaterThanOrEqual(at(10, 48))
    expect(mine[mine.length - 1]!.time).toBeLessThan(at(11, 0))
    expect(mine[0]!.close * 100).toBe(close(at(9, 41)))
    expect(pathAfter(bars, 'MES', at(10, 5, other), 'long', 60, now)).toMatchObject({ at: at(10, 5, other) })
  })

  it('nothing of a day whose fills do not lie in them', async () => {
    kept[DAY] = [pack('MES=F', candles)]
    const trade = traded('one', at(9, 41), at(9, 47), { exitPrice: 100 })
    journalOf(trade)
    expect(await keptBars([trade], [])).toEqual([])
  })

  it('Taken vs. passed counts without a price file of his', async () => {
    kept[DAY] = [pack('MES=F', candles)]
    const trade = traded('one', at(9, 41), at(9, 47))
    journalOf(trade)
    const pass = { id: 'pass', kind: 'pass' as const, at: at(10, 5), writtenAt: at(10, 5), symbol: 'MES', direction: 'short' as const, text: 'passed on the short' }
    const input = { journal: indexJournal([trade], getTrades().config, '2026-12-11', now, CT), entries: [trade], config: getTrades().config, notes: emptyCheckins(), moments: [pass], now }
    const count = (r: ReturnType<typeof report>): number[] => r.groups.taken.map((group) => group.items.length)
    expect(count(report(input))).toEqual([0, 0])
    expect(count(report({ ...input, kept: await keptBars([trade], [pass]) }))).toEqual([1, 1])
  })

  it('asks the price set he chose first, and says the reason that is closest', () => {
    const minutes = (from: number, count: number, up: number): Bars => ({ symbol: 'MES', intervalMs: MINUTE_MS, bars: Array.from({ length: count }, (_, i) => ({ time: from + i * MINUTE_MS, open: 100, high: 101, low: 99, close: 100 + (up * i) / 100 })) })
    const his = minutes(at(9, 0), 60, 1)
    const app = minutes(at(9, 0), 60, -1)
    expect(pathThrough([his, app], 'MES', at(9, 10), 'long', 30, now)).toMatchObject({ aligned: true })
    expect(pathThrough([undefined, app], 'MES', at(9, 10), 'long', 30, now)).toMatchObject({ aligned: false })
    expect(pathThrough([{ ...his, symbol: 'MNQ' }, minutes(at(9, 0), 20, 1)], 'MES', at(9, 10), 'long', 30, now)).toBe('outside')
    expect(pathThrough([], 'MES', at(9, 10), 'long', 30, now)).toBe('missing')
  })
})
