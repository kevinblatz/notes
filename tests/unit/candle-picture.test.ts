/**
 * A stretch of a day's candles as a picture (src/shared/candles/picture.ts): how much of the day it
 * shows, where a price and a minute lie on it, a hole that stays a hole, and the view of a trade as
 * it was when he got in, which holds nothing of what came after. Every candle is made up.
 */
import { describe, expect, it } from 'vitest'
import { ctMoment, MINUTE_MS } from '@shared/bias/clock'
import type { Candle } from '@shared/candles/day'
import { beforeStretch, dayStretch, joined, minuteOf, missingIn, pictureOf, stepOf, tradeStretch } from '@shared/candles/picture'
import { xOf, yOf } from '@shared/trades/chart'
import { madeDay } from './made-candles'

const DAY = '2026-12-09'
const at = (hour: number, minute: number, second = 0): number => ctMoment(DAY, hour * 60 + minute) + second * 1000
const day = madeDay(DAY)
const LOOK = { aspect: 2, offsetMin: -360 }

describe('how much of the day a picture shows', () => {
  it('goes from 8:25 to a quarter of an hour after the last exit', () => {
    expect(dayStretch(DAY, [{ tIn: at(9, 41, 12), tOut: at(9, 47, 3) }, { tIn: at(11, 2), tOut: at(11, 9, 40) }])).toEqual({ from: at(8, 25), to: at(11, 24, 40) })
  })
  it('begins before the first entry when he traded before 8:25, and never before the day opened', () => {
    expect(dayStretch(DAY, [{ tIn: at(2, 30), tOut: at(2, 50) }]).from).toBe(at(2, 15))
    const open = ctMoment('2026-12-08', 17 * 60)
    expect(dayStretch(DAY, [{ tIn: open + 3 * MINUTE_MS, tOut: null }]).from).toBe(open)
    expect(tradeStretch(DAY, { tIn: open + 3 * MINUTE_MS, tOut: null }).from).toBe(open)
  })
  it('shows a trade with three quarters of an hour before it and a quarter after', () => {
    expect(tradeStretch(DAY, { tIn: at(9, 41), tOut: at(9, 47) })).toEqual({ from: at(8, 56), to: at(10, 2) })
  })
})

describe('where things lie on it', () => {
  const picture = pictureOf(day, { from: at(8, 25), to: at(11, 24, 40), ...LOOK })!

  it('holds the candles of the stretch and nothing else', () => {
    expect(picture.candles[0]!.t).toBe(at(8, 25))
    expect(picture.candles[picture.candles.length - 1]!.t).toBe(at(11, 24))
    expect(picture.candles).toHaveLength(180)
    expect(missingIn(picture)).toBe(0)
  })
  it('puts every candle inside the plot, the minutes evenly spaced and the higher price higher', () => {
    const { fit } = picture
    const wide = (fit.plot.x1 - fit.plot.x0) / 180
    picture.candles.forEach((candle, index) => {
      expect(xOf(fit, candle.t)).toBeCloseTo(fit.plot.x0 + wide * (index + 0.5), 6)
      expect(yOf(fit, candle.h)).toBeGreaterThan(fit.plot.y0)
      expect(yOf(fit, candle.l)).toBeLessThan(fit.plot.y1)
      expect(yOf(fit, candle.h)).toBeLessThanOrEqual(yOf(fit, candle.l))
    })
  })
  it('keeps a stop and a target in the picture, but not one so far away that the candles go flat', () => {
    const high = Math.max(...picture.candles.map((candle) => candle.h))
    const near = pictureOf(day, { from: at(8, 25), to: at(11, 24), ...LOOK, prices: [high + 500] })!
    expect(yOf(near.fit, high + 500)).toBeGreaterThanOrEqual(near.fit.plot.y0)
    const far = pictureOf(day, { from: at(8, 25), to: at(11, 24), ...LOOK, prices: [high + 900_000] })!
    expect(far.fit.price).toEqual(picture.fit.price)
  })
  it('draws at least an hour, and nothing when there is no candle', () => {
    const short = pictureOf(day, { from: at(9, 0), to: at(9, 5), ...LOOK })!
    expect(short.fit.time).toMatchObject({ t0: at(9, 0), t1: at(9, 59) })
    expect(pictureOf([], { from: at(9, 0), to: at(9, 30), ...LOOK })).toBeNull()
    expect(pictureOf(day, { from: at(17, 30), to: at(18, 30), ...LOOK })).toBeNull()
  })
})

describe('a hole in the day', () => {
  const holed = madeDay(DAY, { without: (t) => t >= at(9, 10) && t < at(9, 17) })
  const picture = pictureOf(holed, { from: at(8, 25), to: at(11, 24), ...LOOK })!

  it('keeps its room and is counted, and no candle is made up for it', () => {
    expect(missingIn(picture)).toBe(7)
    expect(picture.candles).toHaveLength(173)
    const whole = pictureOf(day, { from: at(8, 25), to: at(11, 24), ...LOOK })!
    expect(xOf(picture.fit, at(9, 17))).toBe(xOf(whole.fit, at(9, 17)))
  })
  it('does not count minutes that are still to come', () => {
    const soFar = day.filter((candle) => candle.t <= at(10, 0))
    expect(missingIn(pictureOf(soFar, { from: at(8, 25), to: at(11, 24), ...LOOK })!)).toBe(0)
  })
})

describe('a trade as it was when he got in', () => {
  const tIn = at(9, 41, 21)
  const entry = day.find((candle) => candle.t === at(9, 41))!.o
  const shown = (candles: readonly Candle[]) => pictureOf(candles.filter((candle) => candle.t < minuteOf(tIn)), { ...beforeStretch(DAY, { tIn }), ...LOOK, prices: [entry] })!

  it('ends with the last whole minute before the entry', () => {
    const picture = shown(day)
    expect(picture.candles[picture.candles.length - 1]!.t).toBe(at(9, 40))
    expect(picture.candles.every((candle) => candle.t + MINUTE_MS <= tIn)).toBe(true)
  })
  it('is the same picture whatever came after, down to its scales', () => {
    // The same day with another future: from the entry's own minute on, every minute closes 40 points higher.
    const other = day.map((candle) => (candle.t < at(9, 41) ? candle : { ...candle, h: candle.h + 4000, c: candle.c + 4000 }))
    expect(shown(other)).toEqual(shown(day))
  })
})

describe('longer candles for a long stretch', () => {
  it('joins five minutes into one, by the clock', () => {
    const five = joined(day.filter((candle) => candle.t >= at(8, 27) && candle.t < at(8, 40)), 5)
    expect(five.map((candle) => candle.t)).toEqual([at(8, 25), at(8, 30), at(8, 35)])
    const inside = day.filter((candle) => candle.t >= at(8, 30) && candle.t < at(8, 35))
    expect(five[1]).toEqual({ t: at(8, 30), o: inside[0]!.o, h: Math.max(...inside.map((candle) => candle.h)), l: Math.min(...inside.map((candle) => candle.l)), c: inside[4]!.c })
    expect(joined(day, 1)).toEqual(day)
  })
  it('picks the first step with room for its labels', () => {
    expect(stepOf([5, 10, 15, 30, 60], 4, 50)).toBe(15)
    expect(stepOf([5, 10], 1, 500)).toBe(10)
  })
})
