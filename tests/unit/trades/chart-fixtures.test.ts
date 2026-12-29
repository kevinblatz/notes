/**
 * The chart reader on synthetic charts (scripts/make-chart-fixtures.py draws them and writes where
 * every price and moment lies): each must be read within a pixel of its truth on both scales, on
 * the right clock, or refused for the reason its case names.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readChart } from '@shared/trades/chart'
import { readPng } from './chart-png'
import { DIR, errors, picturesIn } from './chart-truth'

const pictures = picturesIn(DIR)

describe('reading synthetic charts', () => {
  for (const picture of pictures) {
    for (const c of picture.cases) {
      it(`${picture.file}: ${c.name}`, () => {
        const reading = readChart(readPng(join(DIR, picture.file)), c.hints)
        if (c.refusal !== null) {
          expect(reading.fit).toBeNull()
          expect(reading.refusal).toBe(c.refusal)
          return
        }
        expect(reading.refusal, JSON.stringify({ ...reading, fit: null })).toBeNull()
        const fit = reading.fit!
        const truth = picture.truth!
        const off = errors(fit, truth)
        expect(off.price, 'price px').toBeLessThanOrEqual(1)
        expect(off.time, 'time px').toBeLessThanOrEqual(1)
        expect(fit.offsetMin).toBe(truth.offsetMin)
        expect(fit.barMs).toBe(truth.barMs)
        expect(reading.price!.step).toBe(truth.labels.step)
        expect(reading.time!.stepMin).toBe(truth.labels.stepMin)
        expect(reading.confidence).toBeGreaterThanOrEqual(0.9)
        expect(reading.onCandles).toBe(c.hints.fills.length)
      })
    }
  }
})
