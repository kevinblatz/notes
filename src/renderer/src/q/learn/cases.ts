import { tapes, type Bar } from './recordings'

export type Tape = keyof typeof tapes
export const tapeKeys = Object.keys(tapes) as Tape[]
export function recording(key: Tape) {
  const spot = key.startsWith('btc')
  // Query one bar early because Yahoo zeros the initial volume. Clip to [08:30,10:00).
  const from = Date.UTC(2026, 11, Number(key.slice(3)), 14, 30) / 1000
  return {
    spot,
    bars: tapes[key],
    symbol: spot ? 'BTCUSDT spot' : 'MES=F',
    date: spot ? '04 Mar 2024' : key.slice(3).padStart(2, '0') + ' Dec 2026',
    zone: spot ? 'UTC' : 'Chicago',
    start: spot ? Number(key.slice(3)) * 60 : 510,
    source: spot
      ? 'https://data.binance.vision/data/spot/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-2024-03-04.zip'
      : 'https://query1.finance.yahoo.com/v8/finance/chart/MES%3DF?period1=' +
        (from - 300) +
        '&period2=' +
        (from + 5400) +
        '&interval=5m',
    method: spot
      ? 'Binance aggregate spot trades, grouped into five-minute bars. The reference high comes from the preceding UTC hour. Volume sums traded BTC in 50 USDT rows. TPO counts one visit per row per five-minute bar. Delta is taker buys minus taker sells, reset at the hour. These examples teach the method on spot crypto. They say nothing about MES liquidity.'
      : 'Yahoo Finance MES=F historical futures bars, from the five-day feed ending 11 Dec 2026. The dated query includes a warm-up bar for volume. Bars start at 08:30. Each timestamp marks the start of a five-minute bar in Chicago. The provider limits access to older intraday data. Volume is per bar in contracts. No bid, ask or volume at price can be recovered from these candles alone.'
  }
}

export function clock(minutes: number): string {
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

export function profile(bars: Bar[]) {
  const map = new Map<number, { price: number; volume: number; visits: number; buy: number }>()
  for (const bar of bars) {
    for (const [price, volume, buy] of bar[6] ?? []) {
      const row = map.get(price) ?? { price, volume: 0, visits: 0, buy: 0 }
      row.volume += volume
      row.buy += buy
      row.visits++
      map.set(price, row)
    }
  }
  return [...map.values()].sort((a, b) => a.price - b.price)
}
