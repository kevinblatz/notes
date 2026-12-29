/**
 * The arithmetic of the picture viewer (ui/Stage.tsx), as plain functions: no React, no DOM.
 *
 * A picture of `content` pixels is shown in a `viewport` of screen pixels. A `View` says how:
 * `scale` screen pixels for one picture pixel, and where the picture's top left corner sits in
 * the viewport (`x`, `y`). Every function returns a view that is within bounds:
 *
 *   - never smaller than fit (the whole picture in the viewport);
 *   - never larger than `maxScale` (eight times fit, and always at least twice its real pixels);
 *   - never out of sight: an axis the picture fills cannot show a gap, an axis it does not fill
 *     is centred.
 */

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface View {
  scale: number
  x: number
  y: number
}

/** How far past fit the viewer goes. */
export const MAX_ZOOM = 8
/** Double click: this many times fit, at the point. */
export const CLOSE_ZOOM = 2.5
/** One press of + or −. */
export const ZOOM_STEP = 1.4
/** One press of an arrow key, in screen pixels. */
export const PAN_STEP = 80

const usable = (size: Size): boolean => size.width > 0 && size.height > 0 && Number.isFinite(size.width) && Number.isFinite(size.height)

/** The scale at which the whole picture is in the viewport, touching it on one axis. */
export function fitScale(content: Size, viewport: Size): number {
  if (!usable(content) || !usable(viewport)) return 1
  return Math.min(viewport.width / content.width, viewport.height / content.height)
}

/**
 * The largest scale. `real` is the scale at which one picture pixel is one pixel of the screen
 * (1 on an ordinary screen, less on a dense one): a large picture can always be looked at twice
 * its real size, however small it is at fit.
 */
export function maxScale(content: Size, viewport: Size, real = 1): number {
  const fit = fitScale(content, viewport)
  return Math.max(fit * MAX_ZOOM, real * 2, fit)
}

/** Within `low` and `high`. */
const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** One axis: centred while the picture is shorter than the viewport, else no gap at either end. */
function axis(offset: number, extent: number, room: number): number {
  if (extent <= room) return (room - extent) / 2
  return between(offset, room - extent, 0)
}

/** The same view, brought within bounds. */
export function clamp(view: View, content: Size, viewport: Size, real = 1): View {
  const fit = fitScale(content, viewport)
  const scale = between(Number.isFinite(view.scale) ? view.scale : fit, fit, maxScale(content, viewport, real))
  return {
    scale,
    x: axis(Number.isFinite(view.x) ? view.x : 0, content.width * scale, viewport.width),
    y: axis(Number.isFinite(view.y) ? view.y : 0, content.height * scale, viewport.height)
  }
}

/** The whole picture, centred. */
export function fit(content: Size, viewport: Size): View {
  return clamp({ scale: fitScale(content, viewport), x: 0, y: 0 }, content, viewport)
}

/** True when the view shows the whole picture (nothing to pan, nothing to zoom out of). */
export function isFit(view: View, content: Size, viewport: Size): boolean {
  return view.scale <= fitScale(content, viewport) * 1.0005
}

/**
 * A new scale, keeping the picture's point under `at` (a point of the viewport) where it is,
 * as far as the bounds allow.
 */
export function zoomTo(view: View, scale: number, at: Point, content: Size, viewport: Size, real = 1): View {
  const from = clamp(view, content, viewport, real)
  const next = between(scale, fitScale(content, viewport), maxScale(content, viewport, real))
  const ratio = next / from.scale
  return clamp({ scale: next, x: at.x - (at.x - from.x) * ratio, y: at.y - (at.y - from.y) * ratio }, content, viewport, real)
}

/** Zoom by a factor (above 1: closer) at a point of the viewport. */
export function zoomAt(view: View, factor: number, at: Point, content: Size, viewport: Size, real = 1): View {
  return zoomTo(view, view.scale * factor, at, content, viewport, real)
}

/** Move the picture by screen pixels (a drag, an arrow key). */
export function pan(view: View, dx: number, dy: number, content: Size, viewport: Size, real = 1): View {
  return clamp({ scale: view.scale, x: view.x + dx, y: view.y + dy }, content, viewport, real)
}

/** Double click: from fit to close at the point, from anywhere else back to fit. */
export function toggleClose(view: View, at: Point, content: Size, viewport: Size, real = 1): View {
  if (!isFit(view, content, viewport)) return fit(content, viewport)
  return zoomTo(view, fitScale(content, viewport) * CLOSE_ZOOM, at, content, viewport, real)
}

/** The middle of the viewport: where the buttons and the keys zoom. */
export function centre(viewport: Size): Point {
  return { x: viewport.width / 2, y: viewport.height / 2 }
}

/** The factor of one wheel notch or pinch step: smooth, and never more than double or half at once. */
export function wheelFactor(deltaY: number, pinch: boolean): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1
  return between(Math.exp(-deltaY * (pinch ? 0.01 : 0.0015)), 0.5, 2)
}

/** The point of the picture (in its own pixels) under a point of the viewport. */
export function pictureAt(view: View, at: Point): Point {
  return { x: (at.x - view.x) / view.scale, y: (at.y - view.y) / view.scale }
}

/** "140%": the scale against the picture's real pixels. */
export function percent(view: View, real = 1): string {
  return `${Math.round((view.scale / real) * 100)}%`
}

/** The largest box of this width over height that fits the viewport (a drawing with no pixels of its own). */
export function boxOf(aspect: number, viewport: Size): Size {
  if (!usable(viewport) || !(aspect > 0)) return { width: 0, height: 0 }
  const width = Math.min(viewport.width, viewport.height * aspect)
  return { width, height: width / aspect }
}
