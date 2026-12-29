import type { ChartImage } from '@shared/trades/chart/types'

// A small, local descriptor of the visible path, not a forecast. It deliberately
// loses text and absolute prices. Recompute on format changes in imageCache.ts.
export interface PictureShape {
  track: number[]
  range: number[]
  color: number[]
  grid: number[]
  colored: boolean
}

const slices = 24
const cells = 8
const clip = (x: number) => Math.min(1, Math.max(0, x))

export function validPicture(v: PictureShape | null | undefined): v is PictureShape {
  const bounded = (a: number[], n: number) =>
    Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && x >= -1 && x <= 1)
  return (
    !!v &&
    typeof v.colored === 'boolean' &&
    bounded(v.track, slices) &&
    bounded(v.range, slices) &&
    bounded(v.color, slices) &&
    bounded(v.grid, slices * cells)
  )
}

function percentile(values: number[], fraction: number) {
  const sum = values.reduce((s, x) => s + x, 0)
  let at = 0
  for (let i = 0; i < values.length; i++) {
    at += values[i]!
    if (at > fraction * sum) return i
  }
  return values.length - 1
}

/** Strip common chrome and suppress grid lines, flat fills and large overlays.
 * Prefer saturated candle colors when usable. For grayscale charts use local
 * contrast. Vertical flip, slope and recession of the last swing all matter. */
export function pictureShape(image: ChartImage): PictureShape | null {
  const { data, width, height } = image
  if (width < 96 || height < 60 || data.length !== width * height * 4) return null
  const left = Math.round(0.05 * width),
    right = Math.round(0.92 * width)
  const top = Math.round(0.14 * height),
    bottom = Math.round(0.85 * height)
  const w = right - left,
    h = bottom - top
  const power = new Float32Array(w * h)
  const red = new Int8Array(w * h)
  const yInk = new Array<number>(h).fill(0),
    xInk = new Array<number>(w).fill(0)
  let rich = 0,
    all = 0
  for (let y = 0; y < h; y++) {
    let i = ((top + y) * width + left) * 4
    for (let x = 0; x < w; x++, i += 4) {
      if (data[i + 3]! < 160) continue
      const r = data[i]!,
        g = data[i + 1]!,
        b = data[i + 2]!
      const diff = (p: number) => Math.max(Math.abs(data[p]! - r), Math.abs(data[p + 1]! - g), Math.abs(data[p + 2]! - b))
      const jump = Math.max(diff(i - 8), diff(i + 8), diff(i - 8 * width), diff(i + 8 * width))
      const tall = Math.max(r, g, b) - Math.min(r, g, b)
      const strength = Math.max(clip((jump - 25) / 85), clip((tall - 32) / 95))
      if (strength <= 0.08) continue
      const offset = y * w + x
      power[offset] = strength
      if (tall > 40 && Math.abs(r - g) > 23 && b < Math.max(g, r) + 24) {
        red[offset] = r > g ? -1 : 1
        rich += strength
      }
      all += strength
      xInk[x]! += strength
      yInk[y]! += strength
    }
  }
  if (all < 65 || all > w * h * 0.6) return null
  const colored = rich > all * 0.09 && rich > 50
  const ys = Array.from({ length: h }, () => 0)
  const xs = Array.from({ length: w }, () => 0)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (yInk[y]! > w * 0.63 || xInk[x]! > h * 0.65) {
        power[i] = 0
        continue
      }
      const weight = power[i]! * (colored && !red[i] ? 0.11 : 1)
      power[i] = weight
      ys[y]! += weight
      xs[x]! += weight
    }
  const x0 = percentile(xs, 0.015),
    x1 = percentile(xs, 0.985)
  const y0 = percentile(ys, 0.035),
    y1 = percentile(ys, 0.965)
  if (x1 - x0 < w * 0.3 || y1 - y0 < h * 0.055) return null
  const track: number[] = [],
    range: number[] = [],
    color: number[] = [],
    grid: number[] = []
  let covered = 0
  for (let j = 0; j < slices; j++) {
    const start = x0 + Math.floor(((x1 + 1 - x0) * j) / slices)
    const end = x0 + Math.floor(((x1 + 1 - x0) * (j + 1)) / slices)
    const weights = new Array<number>(h).fill(0)
    let sum = 0,
      sign = 0
    for (let y = 0; y < h; y++)
      for (let x = start; x < end; x++) {
        const i = y * w + x
        const ink = power[i]!
        sum += ink
        weights[y]! += ink
        sign += ink * red[i]!
      }
    const value = (p: number) => clip((percentile(weights, p) - y0) / (y1 - y0))
    if (sum > 1.5) covered++
    track.push(sum > 0 ? value(0.5) : -1)
    range.push(sum > 0 ? value(0.9) - value(0.1) : 0)
    color.push(sum ? sign / sum : 0)
    const cell = new Array<number>(cells).fill(0)
    if (sum > 0)
      for (let y = 0; y < h; y++) {
        const k = Math.round(clip((y - y0) / (y1 - y0)) * (cells - 1))
        cell[k]! += weights[y]! / sum
      }
    grid.push(...cell.map((x) => Math.min(1, Math.sqrt(x))))
  }
  if (covered < slices * 0.55) return null
  const centers = track.filter((x) => x >= 0)
  if (Math.max(...centers) - Math.min(...centers) < 0.23) return null
  return { track, range, color, grid, colored }
}

/** Compare the normalized paths with a one-bin tolerance for chart panning.
 * Newer regions carry more weight. Empty regions never add evidence. */
export function pictureSimilarity(a: PictureShape, b: PictureShape) {
  let best = 0
  for (let shift = -1; shift <= 1; shift++) {
    let score = 0,
      total = 0,
      count = 0
    for (let i = 0; i < slices; i++) {
      const j = i + shift
      if (j < 0 || j >= slices || a.track[i]! < 0 || b.track[j]! < 0) continue
      const wt = 1 + i / slices
      let overlap = 0
      for (let k = 0; k < cells; k++) overlap += a.grid[i * cells + k]! * b.grid[j * cells + k]!
      const center = clip(1 - 2.2 * Math.abs(a.track[i]! - b.track[j]!))
      const span = clip(1 - 2 * Math.abs(a.range[i]! - b.range[j]!))
      const body = 0.56 * center + 0.28 * clip(overlap) + 0.16 * span
      const similarity = a.colored && b.colored ? body * 0.9 + 0.1 * (1 - Math.abs(a.color[i]! - b.color[j]!) / 2) : body
      score += similarity * wt
      total += wt
      count++
    }
    if (count >= 12) best = Math.max(best, score / total - 0.02 * Math.abs(shift))
  }
  return clip(best)
}
