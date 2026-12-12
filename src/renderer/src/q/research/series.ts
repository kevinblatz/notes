import { readBars, indicators, type CandleBar } from '@shared/qCandles'
import { tapes } from '../learn/recordings'
export type Series = { id: string; symbol: string; intervalMs: number; bars: CandleBar[] }
export type SeriesInfo = Omit<Series, 'bars'> & {
  name: string
  first: number
  last: number
  count: number
  gaps: number
  savedAt: number
}
export function symbolOf(value: string): string {
  const clean = value
    .trim()
    .toUpperCase()
    .replace(/^[A-Z0-9_]+:/, '')
    .replace(/(?:1!|=F)$/, '')
  if (!/^[A-Z0-9.]{1,14}$/.test(clean)) throw new Error('Enter the market shown in this file, such as MNQ.')
  return clean
}
// Dated exports can replay an imported trade only if that exact contract agrees.
// A continuous series for the journal root remains an approximation around rollover.
export function coversMarket(symbol: string, root: string, contract?: string) {
  if (symbol === root) return true
  if (!contract) return false
  const parse = (s: string) => /^(MES|ES|MNQ|NQ)([HMUZ])(\d{1,2}|\d{4})$/.exec(s.toUpperCase().replace(/^.*?:|^\//, ''))
  const a = parse(symbol),
    b = parse(contract)
  if (!a || !b || a[1] !== root || b[1] !== root || a[2] !== b[2]) return false
  const digits = Math.min(a[3]!.length, b[3]!.length)
  return a[3]!.slice(-digits) === b[3]!.slice(-digits)
}
export function cadence(bars: CandleBar[]) {
  const gaps = new Map<number, number>()
  for (let i = 1; i < bars.length; i++) {
    const diff = bars[i]!.time - bars[i - 1]!.time
    if (diff < 1000 || diff % 1000 || !Number.isFinite(diff)) throw new Error('Use chronological bars of at least one second.')
    gaps.set(diff, (gaps.get(diff) ?? 0) + 1)
  }
  const interval = Array.from(gaps).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
  if (interval && interval > 3600000)
    throw new Error('Load source candles from one second to one hour. Switch to higher timeframes in Time Machine.')
  if (!interval || [...gaps.keys()].some((x) => x < interval || (x % interval && x < 86400000)))
    throw new Error('Multiple intervals detected. Import one timeframe at a time.')
  return interval
}
export function parseDataset(csv: string, market: string, dropLast = false) {
  const symbol = symbolOf(market)
  const bars = readBars(csv, dropLast, (fileSymbol) => {
    if (fileSymbol && symbolOf(fileSymbol) !== symbol)
      throw new Error('This CSV identifies ' + fileSymbol + '. Select the matching instrument.')
  })
  return { symbol, bars, intervalMs: cadence(bars) }
}
export function mergeBars(chunks: ReturnType<typeof parseDataset>[]) {
  if (!chunks.length) throw new Error('Choose one or more price files.')
  const { symbol, intervalMs } = chunks[0]!
  const byTime = new Map<number, CandleBar>()
  for (const part of chunks) {
    if (part.intervalMs !== intervalMs || part.symbol !== symbol)
      throw new Error('Select files for the same symbol and interval.')
    for (const bar of part.bars) {
      const old = byTime.get(bar.time)
      if (
        old &&
        (old.open !== bar.open ||
          old.high !== bar.high ||
          old.low !== bar.low ||
          old.close !== bar.close ||
          (old.volume !== null && bar.volume !== null && old.volume !== bar.volume))
      )
        throw new Error(
          'The exports disagree at ' + new Date(bar.time).toISOString() + '. Check the source and adjustment settings.'
        )
      if (!old || bar.volume !== null) byTime.set(bar.time, { ...bar, atr: null, vwap: null, ema9: null, ema21: null })
    }
  }
  const bars = Array.from(byTime.values()).sort((a, b) => a.time - b.time)
  if (bars.length > 300000) throw new Error('Keep each set under 300,000 bars. Save a second set for the next period.')
  if (cadence(bars) !== intervalMs) throw new Error('The combined intervals do not match.')
  indicators(bars)
  return { bars, symbol, intervalMs }
}
export function describeSeries(series: Series, name: string, now: number): SeriesInfo {
  const { id, symbol, intervalMs, bars } = series
  return {
    id,
    symbol,
    intervalMs,
    name,
    count: bars.length,
    first: bars[0]!.time,
    last: bars.at(-1)!.time,
    savedAt: now,
    gaps: bars.reduce((sum, b, i) => sum + Number(i > 0 && b.time - bars[i - 1]!.time > intervalMs), 0)
  }
}
// Short real excerpts already bundled with the app. Kept separate from the
// trader's own history. These bars never feed personal results or scenarios.
export function practiceBars(): Series {
  const bars: CandleBar[] = []
  for (const day of [8, 9, 10, 11] as const) {
    const start = Date.UTC(2026, 11, day, 14, 30)
    for (const [i, [open, high, low, close, volume]] of tapes[('mes' + day) as 'mes8' | 'mes9' | 'mes10' | 'mes11'].entries())
      bars.push({ time: start + i * 300000, open, high, low, close, volume, ema9: null, ema21: null, atr: null, vwap: null })
  }
  indicators(bars)
  return { id: 'practice', symbol: 'MES', intervalMs: 300000, bars }
}
