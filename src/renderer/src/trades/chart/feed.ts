/**
 * The candles the app kept of a day by itself (main/candleKeeper.ts), as the window has them, and
 * whether his trades may be drawn on them.
 *
 * A day is asked for when something on screen could be drawn from it: at once, when its trades
 * change, and once a minute for as long as it is not complete (the free feed runs behind, so the
 * candles of the last trades come in after the file does). Nothing here goes online.
 *
 * They are his only when every fill of the day lies in its own minute's candle (shared/candles/fits.ts),
 * both calendars together. When one does not there is no chart, and nothing is said.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { MINUTE_MS, tradeDay } from '@shared/bias/clock'
import { rootOfName } from '@shared/candles/contract'
import { between, isOver, type Candle } from '@shared/candles/day'
import { fillsOn, fits } from '@shared/candles/fits'
import { unpackCandles, type PackedCandles } from '@shared/candles/pack'
import { dayStretch, minuteOf, tradeStretch } from '@shared/candles/picture'
import type { InstrumentKey } from '@shared/risk'
import { instrumentOf } from '@shared/trades/import/products'
import { importedRoot } from '@shared/trades/import/entry'
import type { Entry, EntryData } from '@shared/trades/types'
import { api } from '../../lib/api'
import { appNow } from '../../state/store'
import { dayTradesOf } from '../select'
import { getTrades, useTrades, type TradesState } from '../store'

/** The candles of one market on one day, out of the first contract his fills lie in. */
export interface FeedMarket {
  root: InstrumentKey
  day: string
  /** From before the first trade to after the last one. */
  candles: Candle[]
}

interface Held {
  packed: readonly PackedCandles[]
  /** When it was read: an answer from before the end of the day may lack the last of it. */
  at: number
}

export const useFeed = create<{ days: Readonly<Record<string, Held>> }>()(() => ({ days: {} }))

const NOTHING: readonly FeedMarket[] = []

const same = (a: readonly PackedCandles[], b: readonly PackedCandles[]): boolean => a.length === b.length && a.every((item, index) => item.symbol === b[index]!.symbol && item.bytes.length === b[index]!.bytes.length)

const asking = new Map<string, Promise<void>>()

/** Read a day's candles from the main process, once for everything that wants them now. */
export function askFeedDay(day: string): Promise<void> {
  const under = asking.get(day)
  if (under) return under
  const at = appNow()
  const ask = api
    .dayCandles(day)
    .then((packed) => {
      const was = useFeed.getState().days[day]?.packed
      useFeed.setState((s) => ({ days: { ...s.days, [day]: { packed: was && same(was, packed) ? was : packed, at } } }))
    })
    .catch(() => undefined)
    .finally(() => asking.delete(day))
  asking.set(day, ask)
  return ask
}

/** The trading day whose candles an entry is drawn on; null for one that is not a trade out of his file. */
export const feedDayOf = (data: EntryData | null | undefined): string | null => (data?.imported && data.kind === 'trade' && !data.missed ? tradeDay(data.imported.tIn) : null)

/** The day's trades of both calendars: the check looks at every fill there is. */
const everyTrade = (day: string, state: TradesState): Entry[] => [...dayTradesOf(day, state, 'eval'), ...dayTradesOf(day, state, 'funded')]

/** What the check looks at, as one word: his words on a trade change without it. */
const fillsStamp = (trades: readonly Entry[]): string =>
  trades.flatMap(({ data }) => (data.imported ? [[data.kind, data.imported.contract, data.imported.tIn, data.imported.tOut, data.entryPrice, data.exitPrice].join(' ')] : [])).join('|')

const known = new Map<string, { packed: Held['packed']; stamp: string; markets: readonly FeedMarket[] }>()

/** The markets of a day that may be drawn, each with its candles; the same list until the candles or the fills change. */
export function feedMarkets(day: string, state: TradesState = getTrades(), held: Held | undefined = useFeed.getState().days[day]): readonly FeedMarket[] {
  if (!held) return NOTHING
  const trades = everyTrade(day, state)
  const stamp = fillsStamp(trades)
  const last = known.get(day)
  if (last && last.packed === held.packed && last.stamp === stamp) return last.markets
  const markets = fillsOn(trades, day).flatMap((of): FeedMarket[] => {
    for (const { symbol, bytes } of held.packed) {
      const candles = rootOfName(symbol) === of.root ? unpackCandles(bytes) : null
      if (!candles || !fits(candles, of)) continue
      // Only the part a drawing can show stays in memory.
      const spans = of.fills.map((fill) => ({ tIn: fill.from, tOut: fill.to }))
      const from = Math.min(dayStretch(day, spans).from, ...spans.map((span) => tradeStretch(day, span).from))
      return [{ root: of.root, day, candles: between(candles, minuteOf(from), dayStretch(day, spans).to + 60 * MINUTE_MS) }]
    }
    return []
  })
  known.set(day, { packed: held.packed, stamp, markets: markets.length > 0 ? markets : NOTHING })
  return known.get(day)!.markets
}

/** The candles one entry is drawn on; null when there are none, or when they are not the ones he traded. */
export function feedOf(entry: Entry, state: TradesState = getTrades(), held?: Held): FeedMarket | null {
  const day = feedDayOf(entry.data)
  const root = instrumentOf(importedRoot(entry.data) ?? '')
  // One he moved to another day is not among the trades that were checked.
  if (day === null || root === null || entry.data.day !== day) return null
  return feedMarkets(day, state, held ?? useFeed.getState().days[day]).find((market) => market.root === root) ?? null
}

/** Nothing more can come for a day: it was over when it was read, and every market he traded on it is drawn. */
function complete(day: string): boolean {
  const held = useFeed.getState().days[day]
  return held !== undefined && isOver(day, held.at) && feedMarkets(day).length === fillsOn(everyTrade(day, getTrades()), day).length
}

/** Have a day's candles here while the caller is on screen. `day`: null when there is nothing to draw. */
export function useFeedDay(day: string | null): Held | undefined {
  const stamp = useTrades((s) => (day === null ? '' : fillsStamp(everyTrade(day, s))))
  useEffect(() => {
    if (day === null || complete(day)) return
    void askFeedDay(day)
    const timer = setInterval(() => {
      if (complete(day)) clearInterval(timer)
      else void askFeedDay(day)
    }, MINUTE_MS)
    return () => clearInterval(timer)
  }, [day, stamp])
  return useFeed((s) => (day === null ? undefined : s.days[day]))
}

/**
 * A day's candles by market for what is worked out from them and not drawn (Q's Behavior). One he
 * traded that day only when his fills lie in them; one he did not trade has nothing to be checked by.
 */
export async function checkedCandles(day: string): Promise<{ root: InstrumentKey; candles: Candle[] }[]> {
  const read = useFeed.getState().days[day]
  if (!read || !isOver(day, read.at)) await askFeedDay(day)
  const traded = new Map(fillsOn(everyTrade(day, getTrades()), day).map((of) => [of.root, of]))
  const found = new Map<InstrumentKey, Candle[]>()
  for (const { symbol, bytes } of useFeed.getState().days[day]?.packed ?? []) {
    const root = rootOfName(symbol)
    const candles = root === null || found.has(root) ? null : unpackCandles(bytes)
    const of = root === null ? undefined : traded.get(root)
    if (root !== null && candles && (!of || fits(candles, of))) found.set(root, candles)
  }
  return [...found].map(([root, candles]) => ({ root, candles }))
}

/** How many days come in before the views that count them look again. */
const AT_ONCE = 20

/** Have many days here for a view that only counts what can be drawn (Study's doors): each once, one after the other. */
export function useFeedDays(days: readonly string[]): void {
  useEffect(() => {
    let live = true
    let came: Record<string, Held> = {}
    const put = (): void => {
      const here = came
      came = {}
      if (Object.keys(here).length > 0) useFeed.setState((s) => ({ days: { ...here, ...s.days } }))
    }
    void (async () => {
      for (const day of days) {
        if (!live) return
        if (useFeed.getState().days[day]) continue
        const at = appNow()
        const packed = await api.dayCandles(day).catch(() => null)
        if (packed) came[day] = { packed, at }
        if (Object.keys(came).length >= AT_ONCE) put()
      }
      put()
    })()
    return () => {
      live = false
      put()
    }
  }, [days])
}
