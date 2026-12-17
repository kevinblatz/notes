/**
 * An entry as the chart overlay needs it: a TradeMark for the engine (shared/trades/chart) and the
 * few words its tags and its name say. Everything comes from the entry's own numbers, so a stop
 * typed on the trade page moves the box at once.
 *
 *   a run, a missed trade, an entry without an In price or without an In moment   no mark at all
 *   a stop given as a distance ("10 pt stop")                                     a stop price on the losing side of the In
 */
import type { TradeMark } from '@shared/trades/chart'
import { momentsOf } from '@shared/trades/import/entry'
import { inNoFigure, outcomeOf } from '@shared/trades/math'
import { netOf, realEndMin, realStartMin, tradeR, type QueryContext } from '@shared/trades/query'
import type { Entry, EntryData, Hundredths } from '@shared/trades/types'
import { clock, money, price, r as rText, type Unit } from '../format'

/** Whether an entry can be drawn at all (before any chart is looked at). A trade only said (typed, or told to Q) is not drawn as a fill. */
export function drawable(data: EntryData): boolean {
  return data.kind === 'trade' && !inNoFigure(data) && !data.draft && data.entryPrice !== null
}

/** The stop as a price: the one typed, else the distance put on the losing side of the In. */
export function stopPriceOf(data: Pick<EntryData, 'entryPrice' | 'stopPrice' | 'stopDistance' | 'direction'>): Hundredths | null {
  if (data.stopPrice !== null) return data.stopPrice
  if (data.entryPrice === null || data.stopDistance === null || data.direction === null) return null
  const distance = Math.abs(data.stopDistance)
  if (distance === 0) return null
  return data.direction === 'long' ? data.entryPrice - distance : data.entryPrice + distance
}

/** The trade as a mark for the engine, with its moments read on the journal's clock `zone`. Null when it cannot be drawn. */
export function markOf(entry: Pick<Entry, 'id' | 'data'>, zone: string): TradeMark | null {
  const data = entry.data
  if (!drawable(data) || data.entryPrice === null) return null
  const moments = momentsOf(data, zone)
  if (!moments) return null
  return {
    id: entry.id,
    direction: data.direction,
    tIn: moments.tIn,
    tOut: moments.tOut,
    entry: data.entryPrice,
    exit: data.exitPrice,
    stop: stopPriceOf(data),
    target: data.targetPrice
  }
}

export type MarkTone = 'gain' | 'loss' | 'flat'

/** The words one drawn trade carries. `result` and `out` are what the reveal shows: never put in the DOM before it. */
export interface MarkTexts {
  id: string
  number: number | null
  /** "Long 6 MES" */
  side: string
  /** "In 7171.50 · 9:36" */
  inText: string
  /**
   * "Out 7185.00 · 9:47 · +$405 · +0.66R", or null with no Out price: 13.5 points up on 6 MES at $5 a
   * point is $405, and 13.5 of the 20.5 points risked to the stop is 0.66R.
   */
  outText: string | null
  /** "Stop 7151.00" */
  stopText: string | null
  /** "Target 7196.75" */
  targetText: string | null
  /** The result's colour (the zone of a trade with neither stop nor target, the exit marker) */
  tone: MarkTone | null
  /** "Trade 3 · Long 6 MES at 9:36 · +$405 · +0.66R": what a pointer or a screen reader is told. */
  name: string
  /** The same without anything of the result: "Trade 3 · Long 6 MES at 9:36". */
  nameBefore: string
}

/** The texts of one entry's tags. `number` as tradeNumberOf gives it. */
export function textsOf(entry: Entry, number: number | null, ctx: Pick<QueryContext, 'config' | 'scope' | 'account'>, unit: Unit = 'money'): MarkTexts {
  const data = entry.data
  const start = realStartMin(data)
  const end = realEndMin(data)
  const sideWord = data.direction === 'long' ? 'Long' : data.direction === 'short' ? 'Short' : 'Trade'
  const size = [data.contracts !== null ? String(data.contracts) : '', data.instrument ?? ''].filter(Boolean).join(' ')
  const side = size ? `${sideWord} ${size}` : sideWord
  const inText = ['In', data.entryPrice !== null ? price(data.entryPrice) : null, start !== null ? `· ${clock(start)}` : null].filter(Boolean).join(' ')
  const net = netOf(entry, ctx)
  const cash = net.known ? money(net.cents, unit) : null
  const rValue = tradeR(entry)
  const result = [cash, rValue !== null ? rText(rValue) : null].filter((part): part is string => part !== null)
  const outText =
    data.exitPrice !== null ? [`Out ${price(data.exitPrice)}`, end !== null ? clock(end) : null, ...result].filter(Boolean).join(' · ') : null
  const stop = stopPriceOf(data)
  const outcome = outcomeOf(data, ctx.config.profile.breakevenBandR100)
  const tone: MarkTone | null =
    outcome === 'win' ? 'gain' : outcome === 'loss' ? 'loss' : outcome === 'breakeven' ? 'flat' : net.known ? (net.cents > 0 ? 'gain' : net.cents < 0 ? 'loss' : 'flat') : null
  const head = number !== null ? `Trade ${number}` : 'The trade'
  const nameBefore = `${head} · ${side}${start !== null ? ` at ${clock(start)}` : ''}`
  return {
    id: entry.id,
    number,
    side,
    inText,
    outText,
    stopText: stop !== null ? `Stop ${price(stop)}` : null,
    targetText: data.targetPrice !== null ? `Target ${price(data.targetPrice)}` : null,
    tone,
    name: result.length > 0 ? `${nameBefore} · ${result.join(' · ')}` : nameBefore,
    nameBefore
  }
}
