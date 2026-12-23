/**
 * The one-minute prices the app kept of his own trading days (main/candleKeeper.ts), as Behavior
 * reads them: a day he traded counts when his fills lie in them (trades/chart/feed.ts), a day he only
 * passed on has no fill to check them by and is taken as it is. Of each day only the stretch around
 * what he did stays in memory. A price set he chose himself is asked first (path.ts `pathThrough`).
 */
import { useEffect, useState } from 'react'
import { HOUR_MS, MINUTE_MS, tradeDay } from '@shared/bias/clock'
import { between } from '@shared/candles/day'
import type { Entry } from '@shared/trades/types'
import { isLive } from '@shared/trades/query'
import { checkedCandles } from '../../trades/chart/feed'
import { getTrades } from '../../trades/store'
import type { Bars } from './path'
import { entryClock } from './time'

/** The longest move Behavior looks at, and the candle it starts in. */
const AFTER_MS = HOUR_MS + 5 * MINUTE_MS

export async function keptBars(entries: readonly Entry[], moments: readonly { at: number }[]): Promise<Bars[]> {
  const days = new Map<string, { from: number; to: number }>()
  const want = (from: number | null | undefined, to: number = from ?? NaN): void => {
    if (from == null || !Number.isFinite(from) || !Number.isFinite(to)) return
    const day = tradeDay(from)
    const span = days.get(day)
    days.set(day, { from: Math.min(span?.from ?? from, from), to: Math.max(span?.to ?? to, to) })
  }
  const zone = getTrades().config.profile.timeZone
  for (const entry of entries) {
    const { data } = entry
    if (!isLive(entry) || data.kind !== 'trade') continue
    if (data.imported) want(data.imported.tIn, data.imported.tOut ?? undefined)
    else if (data.missed) want(entryClock(entry, zone).at)
  }
  for (const moment of moments) want(moment.at)
  const byMarket = new Map<string, Bars['bars'][number][]>()
  for (const [day, { from, to }] of [...days].sort(([a], [b]) => (a < b ? -1 : 1)))
    for (const { root, candles } of await checkedCandles(day)) {
      const bars = byMarket.get(root) ?? []
      byMarket.set(root, bars)
      for (const { t, o, h, l, c } of between(candles, from - MINUTE_MS, to + AFTER_MS)) bars.push({ time: t, open: o / 100, high: h / 100, low: l / 100, close: c / 100 })
    }
  return [...byMarket].filter(([, bars]) => bars.length > 0).map(([symbol, bars]) => ({ symbol, intervalMs: MINUTE_MS, bars }))
}

/** `keptBars` for a page: nothing until they are read, and read again when his trades change. */
export function useKeptBars(entries: readonly Entry[], moments: readonly { at: number }[]): readonly Bars[] {
  const [kept, setKept] = useState<readonly Bars[]>([])
  useEffect(() => {
    let live = true
    void keptBars(entries, moments).then(
      (bars) => {
        if (live) setKept((was) => (was.length === 0 && bars.length === 0 ? was : bars))
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [entries, moments])
  return kept
}
