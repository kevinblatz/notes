/**
 * The one pass over the whole picture. It turns the picture to grey and finds every small piece
 * of "ink": places where the brightness jumps along a row. Jumps are polarity-free (dark text on
 * a light theme and light text on a dark one jump alike), and a solid horizontal line makes none
 * (so a grid line that runs up to a label does not glue itself to it). Pieces that touch become
 * components; components that stand side by side on one line become words: the candidates for
 * the labels of the two scales. Everything later looks only at small strips.
 */
import type { ChartImage } from './types'

export interface Grey {
  width: number
  height: number
  /** One byte a pixel: perceived brightness. */
  data: Uint8Array
}

/** A word: glyphs side by side on one line. Bounds are pixel indexes, inclusive. */
export interface Word {
  x0: number
  x1: number
  y0: number
  y1: number
  /** The rows of its full-height glyphs (digits, capitals): commas and the like hang outside. */
  bandTop: number
  bandBottom: number
  /** How many components it was made of. */
  parts: number
}

/** A brightness jump of this much between neighbours is ink. The faintest scale text seen (grey on beige) jumps by about 35. */
export const JUMP = 12
/** Jumps this close on a row belong to one piece. */
const JOIN = 2
/** Glyphs are between these heights (a 11 px label at scale 1 has digits 8 px high; 16 px at scale 2 about 24). */
export const MIN_GLYPH_H = 6
export const MAX_GLYPH_H = 44

export function toGrey(image: ChartImage): Grey {
  const { width, height, data } = image
  const out = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = (data[p]! * 77 + data[p + 1]! * 150 + data[p + 2]! * 29) >> 8
  return { width, height, data: out }
}

interface Component {
  x0: number
  x1: number
  y0: number
  y1: number
}

/**
 * Every component of ink that could be a glyph or a few glyphs. Null when the picture is so busy
 * (a photograph, noise) that it cannot be a chart: the caller refuses rather than grinding on.
 */
function components(grey: Grey): Component[] | null {
  const { width, height, data } = grey
  const cap = Math.max(60_000, Math.floor((width * height) / 6))
  let size = 1 << 15
  let rx0: Int32Array = new Int32Array(size)
  let rx1: Int32Array = new Int32Array(size)
  let parent: Int32Array = new Int32Array(size)
  const rowStart = new Int32Array(height + 1)
  let n = 0

  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }

  const push = (start: number, last: number): void => {
    if (n === size) {
      size *= 2
      const grow = (a: Int32Array): Int32Array => {
        const b = new Int32Array(size)
        b.set(a)
        return b
      }
      rx0 = grow(rx0)
      rx1 = grow(rx1)
      parent = grow(parent)
    }
    rx0[n] = start
    rx1[n] = last
    parent[n] = n
    n++
  }

  for (let y = 0; y < height; y++) {
    rowStart[y] = n
    const row = y * width
    let prev = data[row]!
    let start = -1
    let last = -1
    for (let x = 1; x < width; x++) {
      const g = data[row + x]!
      const d = g - prev
      prev = g
      if (d < JUMP && d > -JUMP) continue
      if (start >= 0 && x - last > JOIN) {
        push(start, last)
        start = x
      } else if (start < 0) start = x
      last = x
    }
    if (start >= 0) push(start, last)
    if (n > cap) return null
    // Join with the pieces of the row above that touch (corners count).
    if (y > 0) {
      let a = rowStart[y - 1]!
      const aEnd = rowStart[y]!
      for (let b = aEnd; b < n; b++) {
        while (a < aEnd && rx1[a]! < rx0[b]! - 1) a++
        for (let k = a; k < aEnd && rx0[k]! <= rx1[b]! + 1; k++) {
          const ra = find(k)
          const rb = find(b)
          if (ra !== rb) parent[ra] = rb
        }
      }
    }
  }
  rowStart[height] = n

  // Bounds of every component. A jump at x lies between pixel x - 1 and x: the ink of a piece from x0 to x1 is x0 .. x1 - 1 (or x0 itself for a single jump).
  const cx0 = new Int32Array(n).fill(1 << 30)
  const cx1 = new Int32Array(n).fill(-1)
  const cy0 = new Int32Array(n).fill(1 << 30)
  const cy1 = new Int32Array(n).fill(-1)
  for (let y = 0; y < height; y++) {
    for (let i = rowStart[y]!; i < rowStart[y + 1]!; i++) {
      const r = find(i)
      if (rx0[i]! < cx0[r]!) cx0[r] = rx0[i]!
      if (rx1[i]! > cx1[r]!) cx1[r] = rx1[i]!
      if (y < cy0[r]!) cy0[r] = y
      if (y > cy1[r]!) cy1[r] = y
    }
  }
  const out: Component[] = []
  for (let i = 0; i < n; i++) {
    if (parent[i] !== i) continue
    const h = cy1[i]! - cy0[i]! + 1
    const w = Math.max(1, cx1[i]! - cx0[i]!)
    // Far too tall or too long to be text: candles, borders, lines, pictures.
    if (h > MAX_GLYPH_H || w > 16 * MAX_GLYPH_H) continue
    out.push({ x0: cx0[i]!, x1: Math.max(cx0[i]!, cx1[i]! - 1), y0: cy0[i]!, y1: cy1[i]! })
  }
  return out
}

interface Line extends Word {
  /** Whether it still takes glyphs: nothing further right can join once the gap is too wide. */
  open: boolean
}

/**
 * Components side by side on one line, joined into words. A glyph joins the word to its left when
 * the gap is under 0.7 of the word's height (a space is about 0.4, the next label is further) and
 * it is either a peer (the same height, on the same rows) or a mark (a comma, a point, half a colon).
 */
export function findWords(grey: Grey): Word[] | null {
  const comps = components(grey)
  if (comps === null) return null
  comps.sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0)
  const BUCKET = 16
  const buckets: Line[][] = Array.from({ length: Math.ceil(grey.height / BUCKET) + 1 }, () => [])
  const lines: Line[] = []
  for (const c of comps) {
    const h = c.y1 - c.y0 + 1
    let joined: Line | null = null
    const b0 = Math.max(0, Math.floor((c.y0 - MAX_GLYPH_H) / BUCKET))
    const b1 = Math.min(buckets.length - 1, Math.floor((c.y1 + MAX_GLYPH_H) / BUCKET))
    for (let b = b0; b <= b1 && joined === null; b++) {
      const bucket = buckets[b]!
      for (let i = 0; i < bucket.length; i++) {
        const line = bucket[i]!
        const H = line.bandBottom - line.bandTop + 1
        const gap = c.x0 - line.x1 - 1
        if (gap > 0.7 * H) {
          // Sorted by x: nothing later can reach this word either.
          line.open = false
          bucket[i] = bucket[bucket.length - 1]!
          bucket.pop()
          i--
          continue
        }
        const overlap = Math.min(c.y1, line.bandBottom) - Math.max(c.y0, line.bandTop) + 1
        const peer = Math.abs(h - H) <= Math.max(1, 0.3 * Math.max(h, H)) && overlap >= 0.7 * Math.min(h, H)
        const mark = h <= 0.6 * H && c.y0 >= line.bandTop - 0.15 * H && c.y1 <= line.bandBottom + 0.4 * H
        // A thick stroke (bold text on a big screen) has no jumps inside it: a glyph's hole is a
        // component of its own, inside the glyph's box.
        const inside = c.x0 > line.x0 && c.x1 <= line.x1 && c.y0 > line.bandTop && c.y1 < line.bandBottom
        if (!peer && !mark && !inside) continue
        joined = line
        break
      }
    }
    if (joined !== null) {
      joined.x0 = Math.min(joined.x0, c.x0)
      joined.x1 = Math.max(joined.x1, c.x1)
      joined.y0 = Math.min(joined.y0, c.y0)
      joined.y1 = Math.max(joined.y1, c.y1)
      joined.parts++
      if (h > 0.6 * (joined.bandBottom - joined.bandTop + 1)) {
        joined.bandTop = Math.min(joined.bandTop, c.y0)
        joined.bandBottom = Math.max(joined.bandBottom, c.y1)
      }
      continue
    }
    if (h < MIN_GLYPH_H) continue
    const line: Line = { x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, bandTop: c.y0, bandBottom: c.y1, parts: 1, open: true }
    lines.push(line)
    buckets[Math.floor(((c.y0 + c.y1) >> 1) / BUCKET)]!.push(line)
  }
  return lines
}
