/**
 * The private check on the owner's own chart screenshot. It runs only when CHART_REAL names the
 * picture, and it reads the hand-measured truth from a JSON file beside it: CHART_REAL_TRUTH, or
 * the picture's path with ".truth.json" in place of its extension. Both are his own material and
 * are never committed:
 *
 *   CHART_REAL=/path/real-chart-1.png npx vitest run tests/unit/trades/chart-real.test.ts
 *
 * Nothing of his stands in this file: every price, time and pixel checked comes from the truth.
 * Its shape, with made-up numbers. Times are on the chart's own clock (offsetMin, minutes ahead of
 * UTC, as the reader's offsets are); x and y are the pixel column or row measured by hand, so the
 * reader's continuous coordinate is x + 0.5; "ink" is a label's centre measured again from its
 * ink, and a level that has one is also held to it within 1 px:
 *
 *   {
 *     "date": "2026-11-18", "offsetMin": -360, "offsets": [-300, -360, 0], "barMs": 60000,
 *     "prices": [{ "price": 6250, "y": 98, "ink": 98.5 }, { "price": 6182, "y": 774 }],
 *     "times": [{ "at": "08:30", "x": 184, "ink": 186 }, { "at": "09:00", "x": 476 }],
 *     "fills": [{ "at": "09:38:20", "price": 6243.25 }],
 *     "off": [{ "at": "09:38", "price": 6230 }]
 *   }
 *
 * "fills" are made up, each inside its candle's high and low, so every one sits on a candle;
 * "off" are fills that sit on none of its candles, so the reader must not be sure of them.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { priceOf, readChart, tOf, xOf, yOf, type ChartFit, type FillPoint } from '@shared/trades/chart'
import { readPng } from './chart-png'
import { within } from '../pace'

/** A price label: its price as the chart prints it, the pixel row measured by hand, its ink's centre. */
interface Level {
  price: number
  y: number
  ink?: number
}
/** A time label: "08:30" on the chart's clock, the pixel column measured by hand, its ink's centre. */
interface Tick {
  at: string
  x: number
  ink?: number
}
/** A fill: "09:38:20" on the chart's clock and its price. */
interface Point {
  at: string
  price: number
}
interface Truth {
  date: string
  offsetMin: number
  offsets: number[]
  barMs: number
  prices: Level[]
  times: Tick[]
  fills: Point[]
  off: Point[]
}

const file = process.env.CHART_REAL
let held: Truth | null = null
/** The truth beside the picture, read once; a picture without one is an error, never a skip. */
const truth = (): Truth => {
  if (held) return held
  const path = process.env.CHART_REAL_TRUTH ?? `${file!.replace(/\.[^./\\]+$/, '')}.truth.json`
  if (!existsSync(path)) throw new Error(`CHART_REAL names a picture, but its hand-measured truth is not at ${path} (or set CHART_REAL_TRUTH)`)
  held = JSON.parse(readFileSync(path, 'utf8')) as Truth
  return held
}
/** A moment on the chart's clock ("09:38", "09:38:20") on the truth's date, in UTC milliseconds. */
const moment = (at: string): number => Date.parse(`${truth().date}T${at.length === 5 ? `${at}:00` : at}Z`) - truth().offsetMin * 60_000
/** A price as the chart prints it (6,250.25 is 6250.25) in hundredths, as the reader keeps prices. */
const cents = (price: number): number => Math.round(price * 100)
const fillsOf = (points: Point[]): FillPoint[] => points.map((point) => ({ t: moment(point.at), price: cents(point.price) }))
/** The x of a moment on the time scale's line, without snapping to a candle: where a label stands. */
const lineX = (fit: ChartFit, t: number): number => fit.time.x0 + ((t - fit.time.t0) / (fit.time.t1 - fit.time.t0)) * (fit.time.x1 - fit.time.x0)

describe.runIf(file)('the real chart', () => {
  it('reads both scales to the hand-measured truth and picks the chart’s clock', () => {
    const { prices, times, offsets, offsetMin, barMs, date } = truth()
    const fills = fillsOf(truth().fills)
    expect(fills.length).toBeGreaterThan(0)
    const image = readPng(file!)
    const started = performance.now()
    const reading = readChart(image, { fills, offsets, date })
    const ms = performance.now() - started
    const fit = reading.fit!
    console.log(JSON.stringify({ ms: Math.round(ms), confidence: reading.confidence, covered: reading.covered, onCandles: reading.onCandles, price: reading.price, time: reading.time }))
    console.log('errors px', Object.fromEntries([...prices.map((level) => [String(level.price), yOf(fit, cents(level.price)) - level.y - 0.5]), ...times.map((tick) => [tick.at, lineX(fit, moment(tick.at)) - tick.x - 0.5])]))
    expect(reading.refusal).toBeNull()
    expect(fit.offsetMin).toBe(offsetMin)
    expect(reading.confidence).toBeGreaterThanOrEqual(0.9)
    expect(reading.onCandles).toBe(fills.length)
    expect(fit.barMs).toBe(barMs)
    // The hand truth, within 1.5 px.
    for (const level of prices) expect(Math.abs(yOf(fit, cents(level.price)) - (level.y + 0.5)), String(level.price)).toBeLessThanOrEqual(1.5)
    for (const tick of times) expect(Math.abs(lineX(fit, moment(tick.at)) - (tick.x + 0.5)), tick.at).toBeLessThanOrEqual(1.5)
    // The labels' ink, within 1 px.
    for (const level of prices) if (level.ink !== undefined) expect(Math.abs(yOf(fit, cents(level.price)) - level.ink), `ink ${level.price}`).toBeLessThanOrEqual(1)
    for (const tick of times) if (tick.ink !== undefined) expect(Math.abs(lineX(fit, moment(tick.at)) - tick.ink), `ink ${tick.at}`).toBeLessThanOrEqual(1)
    // Round trips and the candle a fill belongs to: a fill at 09:38:20 is on the 09:38 candle.
    const first = fills[0]!
    const candle = first.t - (first.t % barMs)
    expect(priceOf(fit, yOf(fit, first.price))).toBe(first.price)
    expect(Math.abs(xOf(fit, first.t) - lineX(fit, candle))).toBeLessThan(1.5)
    expect(tOf(fit, lineX(fit, candle))).toBeCloseTo(candle, -3)
    expect(ms).toBeLessThan(within(400))
  })

  it('does not draw fills that sit on none of its candles: it is not sure', () => {
    const { off, offsets, date } = truth()
    expect(off.length).toBeGreaterThan(0)
    const reading = readChart(readPng(file!), { fills: fillsOf(off), offsets, date })
    expect(reading.fit).toBeNull()
    expect(reading.refusal).toBe('not-sure')
  })

  it('reads it with no fills at all, on the first clock given', () => {
    const { prices, offsetMin, date } = truth()
    const reading = readChart(readPng(file!), { fills: [], offsets: [offsetMin], date })
    expect(reading.refusal).toBeNull()
    const top = prices[0]!
    expect(Math.abs(yOf(reading.fit!, cents(top.price)) - (top.ink ?? top.y + 0.5))).toBeLessThanOrEqual(1)
  })
})
