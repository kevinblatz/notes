/**
 * The picture viewer's arithmetic (trades/entry/zoom.ts): fit, the limits, zooming at a point,
 * panning within bounds. Every view it returns shows the picture: never smaller than fit, never
 * out of sight.
 */
import { describe, expect, it } from 'vitest'
import { boxOf, centre, clamp, CLOSE_ZOOM, fit, fitScale, isFit, MAX_ZOOM, maxScale, pan, percent, pictureAt, toggleClose, wheelFactor, zoomAt, zoomTo, type Size, type View } from '../../../src/renderer/src/trades/entry/zoom'

const wide: Size = { width: 2400, height: 1200 }
const frame: Size = { width: 800, height: 600 }

/** Every edge the picture covers stays covered; an axis it does not fill is centred. */
function inBounds(view: View, content: Size, viewport: Size): boolean {
  const w = content.width * view.scale
  const h = content.height * view.scale
  const okX = w <= viewport.width + 1e-6 ? Math.abs(view.x - (viewport.width - w) / 2) < 1e-6 : view.x <= 1e-6 && view.x + w >= viewport.width - 1e-6
  const okY = h <= viewport.height + 1e-6 ? Math.abs(view.y - (viewport.height - h) / 2) < 1e-6 : view.y <= 1e-6 && view.y + h >= viewport.height - 1e-6
  return okX && okY
}

describe('fit', () => {
  it('shows the whole picture, touching the frame on the tighter axis and centred on the other', () => {
    expect(fitScale(wide, frame)).toBeCloseTo(1 / 3)
    expect(fit(wide, frame)).toEqual({ scale: 1 / 3, x: 0, y: 100 })
    const tall: Size = { width: 600, height: 2400 }
    expect(fit(tall, frame)).toEqual({ scale: 0.25, x: 325, y: 0 })
    expect(isFit(fit(wide, frame), wide, frame)).toBe(true)
  })

  it('enlarges a picture smaller than the frame, and is 1 for sizes it cannot use', () => {
    expect(fitScale({ width: 200, height: 100 }, frame)).toBe(4)
    expect(fitScale({ width: 0, height: 100 }, frame)).toBe(1)
    expect(fitScale(wide, { width: 0, height: 0 })).toBe(1)
    expect(fitScale({ width: Number.NaN, height: 5 }, frame)).toBe(1)
  })

  it('a drawing with no pixels of its own takes the largest box of its shape', () => {
    expect(boxOf(16 / 10, frame)).toEqual({ width: 800, height: 500 })
    expect(boxOf(1, frame)).toEqual({ width: 600, height: 600 })
    expect(boxOf(0, frame)).toEqual({ width: 0, height: 0 })
    expect(fitScale(boxOf(16 / 10, frame), frame)).toBe(1)
  })
})

describe('the limits', () => {
  it('never smaller than fit, up to eight times fit', () => {
    const start = fit(wide, frame)
    expect(zoomAt(start, 0.2, centre(frame), wide, frame)).toEqual(start)
    const far = zoomAt(start, 1000, centre(frame), wide, frame)
    expect(far.scale).toBeCloseTo((1 / 3) * MAX_ZOOM)
    expect(maxScale(wide, frame)).toBeCloseTo(8 / 3)
  })

  it('a very large picture can still be seen at twice its real pixels', () => {
    const huge: Size = { width: 16000, height: 9000 }
    expect(fitScale(huge, frame)).toBe(0.05)
    expect(maxScale(huge, frame)).toBe(2)
    // On a dense screen one picture pixel is half a CSS pixel.
    expect(maxScale(huge, frame, 0.5)).toBe(1)
  })

  it('clamp repairs anything: a scale out of range, a position out of sight, numbers that are not numbers', () => {
    for (const view of [
      { scale: 0.01, x: 0, y: 0 },
      { scale: 99, x: 5000, y: -5000 },
      { scale: 1, x: 900, y: 900 },
      { scale: 1, x: -99999, y: -99999 },
      { scale: Number.NaN, x: Number.NaN, y: Number.POSITIVE_INFINITY }
    ]) {
      const fixed = clamp(view, wide, frame)
      expect(fixed.scale).toBeGreaterThanOrEqual(fitScale(wide, frame))
      expect(fixed.scale).toBeLessThanOrEqual(maxScale(wide, frame))
      expect(inBounds(fixed, wide, frame), JSON.stringify(view)).toBe(true)
    }
  })
})

describe('zooming at a point', () => {
  it('keeps the picture point under the pointer where it is', () => {
    const start = zoomTo(fit(wide, frame), 1, centre(frame), wide, frame)
    for (const at of [{ x: 100, y: 80 }, { x: 640, y: 420 }, { x: 400, y: 300 }]) {
      const before = pictureAt(start, at)
      for (const factor of [1.15, 1.4, 0.8]) {
        const next = zoomAt(start, factor, at, wide, frame)
        const after = pictureAt(next, at)
        expect(after.x).toBeCloseTo(before.x, 6)
        expect(after.y).toBeCloseTo(before.y, 6)
        expect(inBounds(next, wide, frame)).toBe(true)
      }
    }
  })

  it('from fit the filled axis keeps the point; the other stays centred until the picture outgrows the frame', () => {
    const start = fit(wide, frame)
    const at = { x: 200, y: 150 }
    const next = zoomAt(start, 1.2, at, wide, frame)
    expect(pictureAt(next, at).x).toBeCloseTo(pictureAt(start, at).x, 6)
    expect(next.y).toBeCloseTo((frame.height - wide.height * next.scale) / 2, 6)
  })

  it('zooming out near a corner slides the picture back so no gap opens', () => {
    const corner = clamp({ scale: 2, x: -99999, y: -99999 }, wide, frame)
    expect(corner.x).toBe(frame.width - wide.width * 2)
    const out = zoomAt(corner, 0.5, { x: 10, y: 10 }, wide, frame)
    expect(out.scale).toBe(1)
    expect(inBounds(out, wide, frame)).toBe(true)
  })

  it('the wheel: a notch is a small step, a pinch a finer one, and no step is more than double or half', () => {
    expect(wheelFactor(-100, false)).toBeCloseTo(Math.exp(0.15))
    expect(wheelFactor(100, false)).toBeCloseTo(Math.exp(-0.15))
    expect(wheelFactor(-10, true)).toBeCloseTo(Math.exp(0.1))
    expect(wheelFactor(-100000, false)).toBe(2)
    expect(wheelFactor(100000, false)).toBe(0.5)
    expect(wheelFactor(0, false)).toBe(1)
    expect(wheelFactor(Number.NaN, false)).toBe(1)
  })
})

describe('panning', () => {
  it('moves by the drag while there is picture left, and stops at each edge', () => {
    const start = zoomTo(fit(wide, frame), 1, centre(frame), wide, frame)
    expect(start).toEqual({ scale: 1, x: -800, y: -300 })
    expect(pan(start, 50, -20, wide, frame)).toEqual({ scale: 1, x: -750, y: -320 })
    expect(pan(start, 5000, 5000, wide, frame)).toEqual({ scale: 1, x: 0, y: 0 })
    expect(pan(start, -5000, -5000, wide, frame)).toEqual({ scale: 1, x: -1600, y: -600 })
  })

  it('a picture that fits does not move', () => {
    const start = fit(wide, frame)
    expect(pan(start, 300, 300, wide, frame)).toEqual(start)
  })
})

describe('double click, real pixels and the readout', () => {
  it('fit goes close at the point; anything else goes back to fit', () => {
    const start = fit(wide, frame)
    const at = { x: 600, y: 300 }
    const close = toggleClose(start, at, wide, frame)
    expect(close.scale).toBeCloseTo(fitScale(wide, frame) * CLOSE_ZOOM)
    expect(pictureAt(close, at).x).toBeCloseTo(pictureAt(start, at).x, 6)
    expect(toggleClose(close, at, wide, frame)).toEqual(start)
    expect(toggleClose(pan(close, 30, 0, wide, frame), { x: 1, y: 1 }, wide, frame)).toEqual(start)
  })

  it('1:1 is one picture pixel on one screen pixel, said as 100%', () => {
    const one = zoomTo(fit(wide, frame), 1, centre(frame), wide, frame)
    expect(one.scale).toBe(1)
    expect(percent(one)).toBe('100%')
    expect(percent(fit(wide, frame))).toBe('33%')
    // Twice as dense a screen: real size is half a CSS pixel for each picture pixel.
    const dense = zoomTo(fit(wide, frame), 0.5, centre(frame), wide, frame, 0.5)
    expect(percent(dense, 0.5)).toBe('100%')
  })
})
