/**
 * Whether a day's candles are the ones he traded. The feed is a free one, a contract changes four
 * times a year and a file can carry another clock, so nothing here goes by a name: his own fills say
 * it. Every fill of the day has to lie inside the candle of its own minute, to within one tick. One
 * that does not, or a minute that is not there, and the day is not drawn.
 */
import { MINUTE_MS, tradeDay } from '../bias/clock'
import type { InstrumentKey } from '../risk'
import { contractRoot, instrumentOf, tick4Of } from '../trades/import/products'
import type { EntryData, Hundredths } from '../trades/types'
import type { Candle } from './day'

export interface Fill {
  /** Where it happened: one moment, or the first and the last minute of the trade for a price that is an average of several fills. */
  from: number
  to: number
  price: Hundredths
}

/** What a file says he traded of one market on one trading day. */
export interface DayFills {
  root: InstrumentKey
  /** The contracts as the file names them ("MESZ6"), nearly always one. */
  contracts: string[]
  fills: Fill[]
  /** The file has a trade here whose price it does not say: nothing can be checked against it. */
  unsure: boolean
}

/** The smallest step of a market's price, in hundredths of a point. */
const tickOf = (root: InstrumentKey): Hundredths => (tick4Of(root) ?? 0) / 100

/**
 * The fills of one trading day (5:00 PM Chicago to 4:00 PM), by market, in the order of the first
 * one. Only a platform's file counts: a time he typed is a minute from memory, and a trade that is
 * only said has no fill at all.
 *
 * A price that is no whole tick is an average of several fills, whose own moments the journal does
 * not have: it has to lie between the lowest and the highest price of the trade.
 */
export function fillsOn(entries: readonly { data: EntryData }[], day: string): DayFills[] {
  const byRoot = new Map<InstrumentKey, DayFills>()
  for (const { data } of entries) {
    const mark = data.imported
    if (!mark || data.kind !== 'trade' || tradeDay(mark.tIn) !== day) continue
    const root = instrumentOf(contractRoot(mark.contract))
    // A market the feed is never asked for says nothing about the others.
    if (root === null) continue
    const of = byRoot.get(root) ?? { root, contracts: [], fills: [], unsure: false }
    byRoot.set(root, of)
    if (!of.contracts.includes(mark.contract)) of.contracts.push(mark.contract)
    const { tIn, tOut } = mark
    const add = (at: number, price: Hundredths | null): void => {
      if (price === null) of.unsure = true
      else if (price % tickOf(root) !== 0) of.fills.push({ from: tIn, to: tOut ?? tIn, price })
      else of.fills.push({ from: at, to: at, price })
    }
    add(tIn, data.entryPrice)
    if (tOut !== null) add(tOut, data.exitPrice)
  }
  const first = (of: DayFills): number => Math.min(...of.fills.map((fill) => fill.from), Number.POSITIVE_INFINITY)
  return [...byRoot.values()].sort((a, b) => first(a) - first(b))
}

const minuteOf = (t: number): number => Math.floor(t / MINUTE_MS) * MINUTE_MS

/** Whether every one of the fills lies in these candles. With no fills nothing says they are his: that is no. */
export function fits(candles: readonly Candle[], { root, fills, unsure }: Pick<DayFills, 'root' | 'fills' | 'unsure'>): boolean {
  if (fills.length === 0 || unsure) return false
  const at = new Map(candles.map((candle) => [candle.t, candle]))
  const tick = tickOf(root)
  return fills.every(({ from, to, price }) => {
    // Both ends have to be there; between them, what is there is looked at.
    if (!at.has(minuteOf(from)) || !at.has(minuteOf(to))) return false
    let low = Number.POSITIVE_INFINITY
    let high = Number.NEGATIVE_INFINITY
    for (let t = minuteOf(from); t <= to; t += MINUTE_MS) {
      const candle = at.get(t)
      if (!candle) continue
      low = Math.min(low, candle.l)
      high = Math.max(high, candle.h)
    }
    return price >= low - tick && price <= high + tick
  })
}
