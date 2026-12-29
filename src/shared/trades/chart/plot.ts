/**
 * Where the plot is, and the grid. The plot is the rectangle inside the scales: its right edge is
 * the price scale's border, its bottom the top of the time row, its top and left the frame around
 * the chart (a toolbar, the picture's own header, or the picture's edge). And when the chart shows
 * its grid, the grid lines stand exactly on the labels' prices and times: they say to the pixel
 * what a label's text only says to about half a pixel.
 */
import type { PriceScale } from './price'
import type { Grey } from './scan'

/** Rows (or columns) that differ by this much in brightness are a border between two areas. A grid line differs from its ground by about 10. */
const EDGE = 6
/** A border runs along nearly the whole side. */
const FULL = 0.9

/** The share of columns x0..x1 on which row y differs from the row above it. */
export function rowEdge(grey: Grey, y: number, x0: number, x1: number): number {
  const { width, height, data } = grey
  if (y < 1 || y >= height || x1 < x0) return 0
  const step = Math.max(1, Math.floor((x1 - x0 + 1) / 240))
  let n = 0
  let hit = 0
  for (let x = Math.max(0, x0); x <= x1 && x < width; x += step) {
    n++
    if (Math.abs(data[y * width + x]! - data[(y - 1) * width + x]!) >= EDGE) hit++
  }
  return n === 0 ? 0 : hit / n
}

/** The share of rows y0..y1 on which column x differs from the column left of it. */
export function colEdge(grey: Grey, x: number, y0: number, y1: number): number {
  const { width, height, data } = grey
  if (x < 1 || x >= width || y1 < y0) return 0
  const step = Math.max(1, Math.floor((y1 - y0 + 1) / 240))
  let n = 0
  let hit = 0
  for (let y = Math.max(0, y0); y <= y1 && y < height; y += step) {
    n++
    if (Math.abs(data[y * width + x]! - data[y * width + x - 1]!) >= EDGE) hit++
  }
  return n === 0 ? 0 : hit / n
}

/**
 * The top and bottom of the pane a price scale belongs to: the nearest borders above its first
 * label and below its last that run through BOTH the plot and the scale's own column. A line he
 * drew across the plot ends in a label box on the scale and a grid line stops at the scale, so
 * neither is taken for the pane's edge; the frame and the line between two panes run through.
 */
export function paneRows(grey: Grey, scale: PriceScale): { y0: number; y1: number; closed: boolean } {
  const reach = Math.round(3 * scale.height)
  const plot0 = Math.max(0, scale.x0 - reach - 240)
  const plot1 = Math.max(0, scale.x0 - reach)
  const through = (y: number): boolean => rowEdge(grey, y, plot0, plot1) >= FULL && rowEdge(grey, y, scale.x0, scale.x1) >= FULL
  const first = scale.labels[0]!
  const last = scale.labels[scale.labels.length - 1]!
  let y0 = 0
  for (let y = first.top - 1; y >= 1; y--) {
    if (through(y)) {
      y0 = y
      break
    }
  }
  let y1 = grey.height
  let closed = false
  for (let y = last.bottom + 2; y < grey.height; y++) {
    if (through(y)) {
      y1 = y
      closed = true
      break
    }
  }
  return { y0, y1, closed }
}

/** The plot's right edge: the border line of the price scale when it has one, else a little left of the labels. */
export function plotRight(grey: Grey, scale: PriceScale, y0: number, y1: number): number {
  for (let x = scale.x0 - 1; x >= Math.max(1, scale.x0 - Math.round(4 * scale.height)); x--) {
    if (colEdge(grey, x, y0 + 2, y1 - 2) < FULL) continue
    // A one-pixel line has an edge on each side: the plot ends where the line begins.
    return colEdge(grey, x - 1, y0 + 2, y1 - 2) >= FULL ? x - 1 : x
  }
  return Math.max(0, scale.x0 - Math.round(0.8 * scale.height))
}

/**
 * The top of the time row (the border above its labels, else half a label above them) and the
 * plot's left edge: the nearest border left of the first label that runs through the whole time
 * row. Grid lines stop above the row; a label's own strokes are a third of its height.
 */
export function timeRowEdges(grey: Grey, labels: { x0: number; x1: number; y0: number; y1: number; height: number }, floor: number): { top: number; left: number } {
  const h = Math.round(labels.height)
  let top = Math.max(floor, labels.y0 - Math.round(h / 2))
  for (let y = labels.y0 - 2; y >= Math.max(floor, labels.y0 - 3 * h, 1); y--) {
    if (rowEdge(grey, y, labels.x0, labels.x1) >= FULL) {
      // The row begins under the line.
      top = rowEdge(grey, y + 1, labels.x0, labels.x1) >= FULL ? y + 1 : y
      break
    }
  }
  const band0 = Math.max(top + 1, labels.y0 - h)
  const band1 = Math.min(grey.height - 1, labels.y1 + h)
  let left = 0
  for (let x = labels.x0 - 2; x >= 1; x--) {
    if (colEdge(grey, x, band0, band1) >= 0.95) {
      left = x
      break
    }
  }
  return { top, left }
}

/**
 * A thin straight line near `at` (a continuous coordinate across the line), looked for along a
 * strip: its centre, or null. `across` true looks for a horizontal line (rows near y = at, over
 * columns from..to); false for a vertical one. A line is one to three pixels thick and differs
 * from the pixels four away on both sides on nearly the whole strip.
 */
export function lineNear(grey: Grey, across: boolean, at: number, from: number, to: number): number | null {
  const { width, height, data } = grey
  const limit = across ? height : width
  const span = across ? width : height
  const lo = Math.max(0, from)
  const hi = Math.min(span - 1, to)
  if (hi - lo < 8) return null
  const centre = Math.round(at - 0.5)
  if (centre - 7 < 0 || centre + 7 >= limit) return null
  const value = (line: number, along: number): number => (across ? data[line * width + along]! : data[along * width + line]!)
  let first = -1
  let last = -1
  for (let line = centre - 3; line <= centre + 3; line++) {
    let hit = 0
    let n = 0
    for (let along = lo; along <= hi; along++) {
      n++
      const v = value(line, along)
      const a = v - value(centre - 7, along)
      const b = v - value(centre + 7, along)
      if ((a >= 3 && b >= 3) || (a <= -3 && b <= -3)) hit++
    }
    if (hit < 0.8 * n) continue
    if (first < 0) first = line
    else if (line !== last + 1) return null
    last = line
  }
  if (first < 0 || last - first > 2) return null
  return (first + last + 1) / 2
}

/**
 * The grid lines at the labels of a scale, when most labels have one and all stand the same
 * distance from their label: position against step, to fit the scale to instead of the text.
 * Null when the chart shows no grid there.
 */
export function gridAt(grey: Grey, across: boolean, places: readonly number[], from: number, to: number): Array<number | null> | null {
  const found = places.map(at => lineNear(grey, across, at, from, to))
  const offsets = found.map((line, i) => (line === null ? null : line - places[i]!)).filter((d): d is number => d !== null)
  if (offsets.length < Math.max(3, Math.ceil(0.6 * places.length))) return null
  if (Math.max(...offsets) - Math.min(...offsets) > 1.5) return null
  return found
}
