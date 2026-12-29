/**
 * What a drawing shows (pure): which of the day's chart pictures hold a trade, which trades a
 * picture holds, and the part of the picture each view shows. Built on the engine's geometry
 * (shared/trades/chart): nothing here looks at pixels.
 */
import { barWidthOf, tOf, tradeBoxes, viewOf, xOf, type ChartFit, type TradeBox, type TradeMark } from '@shared/trades/chart'
import type { Shot } from '@shared/trades/types'
import type { Rect } from './layout'

export type ChartShot = Shot & { chart: ChartFit }

/** The trade's box on this fit when the chart holds it (its In inside the plot), else null: a trade the chart does not hold is not drawn. */
export function heldBox(fit: ChartFit, mark: TradeMark): TradeBox | null {
  const box = tradeBoxes(fit, [mark])[0]
  return box && box.inside ? box : null
}

/** Milliseconds a picture pixel spans: smaller is finer. */
const msPerPixel = (fit: ChartFit): number => Math.abs((fit.time.t1 - fit.time.t0) / (fit.time.x1 - fit.time.x0))

/** The day's chart pictures with a fit that hold this trade, the finest candles first. */
export function chartsHolding(shots: readonly Shot[], mark: TradeMark): ChartShot[] {
  return shots
    .filter((shot): shot is ChartShot => shot.role === 'chart' && !!shot.chart && heldBox(shot.chart, mark) !== null)
    .sort((a, b) => (a.chart.barMs ?? msPerPixel(a.chart) * 6) - (b.chart.barMs ?? msPerPixel(b.chart) * 6) || msPerPixel(a.chart) - msPerPixel(b.chart))
}

/** The right edge of the entry candle: what he could see when he took it ends there. */
export function entryCut(fit: ChartFit, mark: TradeMark): number {
  const half = (barWidthOf(fit) ?? 4) / 2
  return xOf(fit, mark.tIn) + Math.max(1, half)
}

/**
 * The part of the picture a view shows.
 *   'trade'   viewOf around the trade's box, at the aspect asked for
 *   'before'  as wide in time as 'trade' would be, ending at the entry candle's right edge; its
 *             height from the In, the stop and the target only (nothing of how it went)
 */
export function cropOf(fit: ChartFit, mark: TradeMark, box: TradeBox, picture: { width: number; height: number }, aspect: number, view: 'trade' | 'before'): Rect {
  if (view === 'trade') return viewOf(fit, box, picture, aspect)
  const xIn = xOf(fit, mark.tIn)
  const planned: TradeBox = { ...box, x0: xIn, x1: xIn, yExit: null }
  const around = viewOf(fit, planned, picture, aspect)
  const left = Math.max(0, Math.min(fit.plot.x0, picture.width))
  const cut = Math.min(entryCut(fit, mark), picture.width)
  const x = Math.max(left, cut - around.width)
  return { x, y: around.y, width: Math.max(1, cut - x), height: around.height }
}

/** The trades a picture holds and the ones it does not, by where they fall: before it starts, after it ends, or off its prices. */
export function coverage(fit: ChartFit, marks: ReadonlyArray<{ mark: TradeMark; number: number | null }>): {
  held: string[]
  before: number[]
  after: number[]
  outside: number[]
} {
  const start = tOf(fit, fit.plot.x0)
  const end = tOf(fit, fit.plot.x1)
  const out = { held: [] as string[], before: [] as number[], after: [] as number[], outside: [] as number[] }
  for (const { mark, number } of marks) {
    if (heldBox(fit, mark)) out.held.push(mark.id)
    else if (number === null) continue
    else if (mark.tIn < start) out.before.push(number)
    else if (mark.tIn > end) out.after.push(number)
    else out.outside.push(number)
  }
  return out
}

/** "Trade 2", "Trades 1 and 2", "Trades 1 to 3", "Trades 1, 4 and 6". */
export function tradesWord(numbers: readonly number[]): string {
  const sorted = [...numbers].sort((a, b) => a - b)
  if (sorted.length === 1) return `Trade ${sorted[0]}`
  const consecutive = sorted.every((n, index) => index === 0 || n === sorted[index - 1]! + 1)
  if (consecutive && sorted.length > 2) return `Trades ${sorted[0]} to ${sorted[sorted.length - 1]}`
  return `Trades ${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1]}`
}

/** The lines naming the trades a chart does not hold: "Trades 1 to 3 are before this chart starts". */
export function missingLines(cover: ReturnType<typeof coverage>): string[] {
  const lines: string[] = []
  const verb = (numbers: number[]): string => (numbers.length === 1 ? 'is' : 'are')
  if (cover.before.length > 0) lines.push(`${tradesWord(cover.before)} ${verb(cover.before)} before this chart starts`)
  if (cover.after.length > 0) lines.push(`${tradesWord(cover.after)} ${verb(cover.after)} after this chart ends`)
  if (cover.outside.length > 0) lines.push(`${tradesWord(cover.outside)} ${verb(cover.outside)} outside its prices`)
  return lines
}
