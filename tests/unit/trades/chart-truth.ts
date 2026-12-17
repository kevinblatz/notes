/**
 * The synthetic charts' truth (tests/fixtures/charts/truth.json, written by
 * scripts/make-chart-fixtures.py) and how far a fit lies from it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { yOf, type ChartFit, type ChartHints, type ChartRefusal } from '@shared/trades/chart'

export const DIR = join(__dirname, '../../fixtures/charts')

export interface Truth {
  plot: ChartFit['plot']
  price: ChartFit['price']
  time: ChartFit['time']
  barMs: number
  offsetMin: number
  labels: { price: number; step: number; time: number; stepMin: number }
}
export interface Picture {
  file: string
  truth: Truth | null
  cases: Array<{ name: string; hints: ChartHints; refusal: ChartRefusal | null }>
}

/** The pictures of a folder with a truth.json. */
export const picturesIn = (dir: string): Picture[] => (JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')) as { pictures: Picture[] }).pictures
/** The x of a moment on the time scale's line (no snapping to a candle). */
export const lineX = (fit: ChartFit, t: number): number => fit.time.x0 + ((t - fit.time.t0) / (fit.time.t1 - fit.time.t0)) * (fit.time.x1 - fit.time.x0)

/** How far, in pixels, a fit lies from the truth at the truth's own two points of each scale. */
export function errors(fit: ChartFit, truth: Truth): { price: number; time: number } {
  return {
    price: Math.max(Math.abs(yOf(fit, truth.price.p0) - truth.price.y0), Math.abs(yOf(fit, truth.price.p1) - truth.price.y1)),
    time: Math.max(Math.abs(lineX(fit, truth.time.t0) - truth.time.x0), Math.abs(lineX(fit, truth.time.t1) - truth.time.x1))
  }
}
