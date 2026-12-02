/**
 * The owner's own screenshot, never in the repository: these run only when CHART_REAL names the file.
 *   CHART_REAL=/path/real-chart-1.png npx vitest run tests/unit/trades/chart-real.test.ts
 *
 * The hand-measured truth (pixel rows and columns, so +0.5 in the reader's continuous coordinates):
 * 7,420.00 at y 98, 7,352.00 at y 774; 08:30 AM at x 184, 09:00 at 476, 09:30 at 766, 10:00 at 1059,
 * 10:30 at 1350, 11:00 at 1641; the chart is on UTC-6. Measured again from the labels' ink, the 08:30
 * and 09:30 labels are centred at 186.0 and 768.0 (the hand values are 2 px off there), and the
 * 7,352.00 label at 775.5: the second check holds the reader to those within 1 px.
 */
import { describe, expect, it } from 'vitest'
import { priceOf, readChart, tOf, xOf, yOf, type ChartFit } from '@shared/trades/chart'
import { readPng } from './chart-png'

const file = process.env.CHART_REAL
const utc = (hms: string): number => Date.parse(`2026-12-01T${hms}Z`)
/** The x of a moment on the time scale's line, without snapping to a candle: where a label stands. */
const lineX = (fit: ChartFit, t: number): number => fit.time.x0 + ((t - fit.time.t0) / (fit.time.t1 - fit.time.t0)) * (fit.time.x1 - fit.time.x0)
// Made-up fills checked against the picture: each lies within its candle's high and low.
const fills = [
  { t: utc('15:38:20'), price: 739700 },
  { t: utc('15:55:04'), price: 740500 },
  { t: utc('15:57:30'), price: 741800 }
]

describe.runIf(file)('the real chart', () => {
  it('reads both scales to the hand-measured truth and picks UTC-6', () => {
    const image = readPng(file!)
    const started = performance.now()
    const reading = readChart(image, { fills, offsets: [-300, -360, 0], date: '2026-12-01' })
    const ms = performance.now() - started
    const fit = reading.fit!
    console.log(JSON.stringify({ ms: Math.round(ms), confidence: reading.confidence, covered: reading.covered, onCandles: reading.onCandles, price: reading.price, time: reading.time }))
    console.log('errors px', { p7420: yOf(fit, 742000) - 98.5, p7352: yOf(fit, 735200) - 774.5, ...Object.fromEntries([['08:30', 184], ['09:00', 476], ['09:30', 766], ['10:00', 1059], ['10:30', 1350], ['11:00', 1641]].map(([hm, x]) => [hm, lineX(fit, utc(`${Number(String(hm).slice(0, 2)) + 6}:${String(hm).slice(3)}:00`)) - (x as number) - 0.5])) })
    expect(reading.refusal).toBeNull()
    expect(fit.offsetMin).toBe(-360)
    expect(reading.confidence).toBeGreaterThanOrEqual(0.9)
    expect(reading.onCandles).toBe(3)
    expect(fit.barMs).toBe(60_000)
    // The hand truth, within 1.5 px.
    expect(Math.abs(yOf(fit, 742000) - 98.5)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(yOf(fit, 735200) - 774.5)).toBeLessThanOrEqual(1.5)
    const hand: Array<[string, number]> = [['14:30', 184], ['15:00', 476], ['15:30', 766], ['16:00', 1059], ['16:30', 1350], ['17:00', 1641]]
    for (const [hm, x] of hand) expect(Math.abs(lineX(fit, utc(`${hm}:00`)) - (x + 0.5)), hm).toBeLessThanOrEqual(1.5)
    // The labels' ink, within 1 px.
    expect(Math.abs(yOf(fit, 742000) - 98.5)).toBeLessThanOrEqual(1)
    expect(Math.abs(yOf(fit, 735200) - 775.5)).toBeLessThanOrEqual(1)
    expect(Math.abs(lineX(fit, utc('14:30:00')) - 186)).toBeLessThanOrEqual(1)
    expect(Math.abs(lineX(fit, utc('15:30:00')) - 768)).toBeLessThanOrEqual(1)
    expect(Math.abs(lineX(fit, utc('17:00:00')) - 1641.5)).toBeLessThanOrEqual(1)
    // Round trips and the candle a fill belongs to: 09:38:20 is on the 09:38 candle.
    expect(priceOf(fit, yOf(fit, 739700))).toBe(739700)
    expect(Math.abs(xOf(fit, utc('15:38:20')) - lineX(fit, utc('15:38:00')))).toBeLessThan(1.5)
    expect(tOf(fit, lineX(fit, utc('15:38:00')))).toBeCloseTo(utc('15:38:00'), -3)
    expect(ms).toBeLessThan(400)
  })

  it('does not draw the README fills: they do not sit on its candles, so it is not sure', () => {
    // 7,380.00 at 09:38 and 7,408.00 at 09:57: those candles span about 7,394-7,402 and 7,417-7,421.
    const reading = readChart(readPng(file!), { fills: [{ t: utc('15:38:00'), price: 738000 }, { t: utc('15:57:00'), price: 740800 }], offsets: [-300, -360, 0], date: '2026-12-01' })
    expect(reading.fit).toBeNull()
    expect(reading.refusal).toBe('not-sure')
  })

  it('reads it with no fills at all, on the first clock given', () => {
    const reading = readChart(readPng(file!), { fills: [], offsets: [-360], date: '2026-12-01' })
    expect(reading.refusal).toBeNull()
    expect(Math.abs(yOf(reading.fit!, 742000) - 98.5)).toBeLessThanOrEqual(1)
  })
})
