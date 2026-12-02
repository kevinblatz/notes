/**
 * Reading one label. A word found by the scan is cut out of the grey picture, its ink is told
 * from its own background (whichever is the more common is the background, so light-on-dark reads
 * like dark-on-light), it is cut into glyphs at empty or weak columns, and every glyph is compared
 * with the shapes baked from open fonts. The result is not one string but, for every glyph, how
 * well it matches every character: the scales are decoded from those scores as a whole.
 */
import { GLYPH_BOXES, GLYPH_CHARS, GLYPH_H, GLYPH_SHAPES, GLYPH_W } from './glyphs'
import type { Grey, Word } from './scan'

// Local copies of what the inner loops read (an imported name is looked up afresh at every use).
export const CHARS = GLYPH_CHARS
const N_CHARS = GLYPH_CHARS.length
const GW = GLYPH_W
const GH = GLYPH_H
const CELL = GW * GH
const BOXES = GLYPH_BOXES
const COMMA = CHARS.indexOf(',')
const POINT = CHARS.indexOf('.')
const DASH = CHARS.indexOf('-')
/** A glyph lower than this share of the digits is a mark (comma, point, dash) and is told by where it sits, not by its shape. */
const MARK_HEIGHT = 0.5
/** Ink at this share of the label's full contrast counts as part of a glyph. */
const INK = 0.35
/** Glyphs that touch are cut apart; more than this many in one piece of ink is not a label. */
export const MAX_CUT = 4

export interface Cell {
  /** Picture pixels, inclusive. */
  x0: number
  x1: number
  y0: number
  y1: number
  /** How well it matches each of CHARS: about 1 is the shape itself, 0.5 is doubtful, below 0 is not it. */
  scores: Float32Array
  best: number
}

/** A stretch of columns with ink between two empty ones: one glyph, or several that touch. */
export interface Span {
  /** Its glyphs when it is taken as 1, 2, 3 or 4 of them (cut at its weakest columns); null where its width rules that out. */
  cuts: Array<Cell[] | null>
  /** Other cuttings worth trying: a point or comma that touches a digit, cut off where its low ink ends. */
  extra: Cell[][]
}

export interface Label {
  word: Word
  /** The brightness of its background, and whether the ink is lighter (1) or darker (-1). */
  bg: number
  sign: 1 | -1
  contrast: number
  spans: Span[]
  /** The glyphs of its likeliest cutting, and the best character of each, in order. */
  cells: Cell[]
  text: string
  /** The likeliest few readings, best first (text is the first): the scales are decoded from all of them. */
  texts: string[]
  /** The rows of its digits (inclusive) and their centre, continuous. */
  top: number
  bottom: number
  cy: number
  /** The centre of the whole label along the row, continuous. */
  cx: number
  /** Digit height in pixels. */
  height: number
}

interface Templates {
  /** fonts x chars x CELL, each zero-mean and of length 1. */
  shapes: Float32Array
  fonts: number
  aspects: Float32Array
  heights: Float32Array
  tops: Float32Array
}

let baked: Templates | null = null

function templates(): Templates {
  if (baked) return baked
  const fonts = GLYPH_SHAPES.length
  const shapes = new Float32Array(fonts * N_CHARS * CELL)
  for (let f = 0; f < fonts; f++) {
    const row = GLYPH_SHAPES[f]!
    for (let c = 0; c < N_CHARS; c++) {
      const at = (f * N_CHARS + c) * CELL
      for (let i = 0; i < CELL; i++) shapes[at + i] = parseInt(row[c * CELL + i]!, 16) / 15
      unit(shapes, at)
    }
  }
  // Each shape's proportions as baked: log of width over height, height and top as shares of the digits.
  const aspects = new Float32Array(fonts * N_CHARS)
  const heights = new Float32Array(fonts * N_CHARS)
  const tops = new Float32Array(fonts * N_CHARS)
  for (let f = 0; f < fonts; f++) {
    for (let c = 0; c < N_CHARS; c++) {
      const box = BOXES[f]![c]!
      aspects[f * N_CHARS + c] = Math.log(box[0]! / 100)
      heights[f * N_CHARS + c] = box[1]! / 100
      tops[f * N_CHARS + c] = box[2]! / 100
    }
  }
  baked = { shapes, fonts, aspects, heights, tops }
  return baked
}

/** Makes the CELL values at `at` zero-mean and of length 1 (so a dot product is a correlation). */
function unit(v: Float32Array, at: number): void {
  let mean = 0
  for (let i = 0; i < CELL; i++) mean += v[at + i]!
  mean /= CELL
  let norm = 0
  for (let i = 0; i < CELL; i++) {
    const d = v[at + i]! - mean
    v[at + i] = d
    norm += d * d
  }
  norm = Math.sqrt(norm)
  if (norm > 0) for (let i = 0; i < CELL; i++) v[at + i] = v[at + i]! / norm
}

/**
 * Exact area averaging of a w x h block into nw x nh, written into the middle of a GW x GH
 * cell. The baker (scripts/make-chart-glyphs.py) does the same to the font's shapes.
 */
function normalise(ink: Float32Array, stride: number, x0: number, y0: number, w: number, h: number, out: Float32Array): void {
  out.fill(0)
  const scale = Math.min(GW / w, GH / h)
  const nw = Math.max(1, Math.round(w * scale))
  const nh = Math.max(1, Math.round(h * scale))
  const ox = (GW - nw) >> 1
  const oy = (GH - nh) >> 1
  for (let j = 0; j < nh; j++) {
    const lo = (j * h) / nh
    const hi = ((j + 1) * h) / nh
    for (let i = 0; i < nw; i++) {
      const left = (i * w) / nw
      const right = ((i + 1) * w) / nw
      let sum = 0
      for (let sy = Math.floor(lo); sy < h && sy < hi; sy++) {
        const wy = Math.min(hi, sy + 1) - Math.max(lo, sy)
        if (wy <= 0) continue
        const row = (y0 + sy) * stride + x0
        for (let sx = Math.floor(left); sx < w && sx < right; sx++) {
          const wx = Math.min(right, sx + 1) - Math.max(left, sx)
          if (wx > 0) sum += ink[row + sx]! * wx * wy
        }
      }
      out[(oy + j) * GW + ox + i] = sum / ((hi - lo) * (right - left))
    }
  }
}

const scratch = new Float32Array(CELL)

/** Scores of a full-height glyph against every shaped character: correlation, less what its proportions are off by. */
function matchShape(ink: Float32Array, stride: number, x0: number, y0: number, w: number, h: number, relH: number, relTop: number, scores: Float32Array): void {
  const { shapes, fonts, aspects, heights, tops } = templates()
  normalise(ink, stride, x0, y0, w, h, scratch)
  // The shapes are zero-mean, so the correlation needs only the glyph's inked pixels: the dot
  // product with the raw cell, divided by the cell's spread about its mean.
  let mean = 0
  for (let i = 0; i < CELL; i++) mean += scratch[i]!
  mean /= CELL
  let spread = 0
  let n = 0
  for (let i = 0; i < CELL; i++) {
    const v = scratch[i]!
    spread += (v - mean) * (v - mean)
    if (v > 0) {
      sparseAt[n] = i
      sparseV[n++] = v
    }
  }
  if (spread === 0) {
    scores.fill(-1)
    return
  }
  const inv = 1 / Math.sqrt(spread)
  const aspect = Math.log(w / h)
  for (let c = 0; c < N_CHARS; c++) {
    if (c === COMMA || c === POINT || c === DASH) continue
    let best = -1
    for (let f = 0; f < fonts; f++) {
      const t = f * N_CHARS + c
      const at = t * CELL
      let dot = 0
      for (let k = 0; k < n; k++) dot += sparseV[k]! * shapes[at + sparseAt[k]!]!
      // A wrong width, a wrong height or a wrong place on the line each cost: a colon is not a short 1.
      const s = dot * inv - 0.25 * Math.abs(aspect - aspects[t]!) - 0.8 * Math.abs(relH - heights[t]!) - 0.8 * Math.abs(relTop - tops[t]!)
      if (s > best) best = s
    }
    scores[c] = best
  }
}

const sparseAt = new Int32Array(CELL)
const sparseV = new Float32Array(CELL)

/** Scores of a mark by where it sits: a point stands on the foot of the digits, a comma hangs below it, a dash floats mid-height. */
function matchMark(w: number, h: number, relTop: number, relBottom: number, scores: Float32Array): void {
  const middle = (relTop + relBottom) / 2
  if (relTop >= 0.55) {
    // How far it hangs below the digits' foot, 0 (a point) to 1 (a comma). At small sizes that is one pixel, so neither is ever ruled out.
    const hang = Math.max(0, Math.min(1, (relBottom - 1) / 0.14))
    scores[POINT] = 1 - 0.5 * hang
    scores[COMMA] = 0.5 + 0.5 * hang
  } else if (middle > 0.3 && middle < 0.8 && w >= 1.5 * h) {
    scores[DASH] = 1
  }
}

/** What a glyph must score to add to a reading, and what a cutting other than at the weakest columns costs (decode.ts weighs alike). */
export const BASE = 0.5
export const EXTRA_COST = 0.6
const BEAM = 4

/**
 * The likeliest few texts of a label: every cutting of every span, each glyph read as its best
 * character, kept to the best few at each span. A glyph adds its score less BASE, so a text is not
 * favoured for having more glyphs.
 */
function readings(spans: readonly Span[]): string[] {
  let beam: Array<{ text: string; score: number }> = [{ text: '', score: 0 }]
  for (const span of spans) {
    const options: Array<{ cells: Cell[]; cost: number }> = []
    for (const cells of span.cuts) if (cells !== null) options.push({ cells, cost: 0 })
    for (const cells of span.extra) options.push({ cells, cost: EXTRA_COST })
    const next: Array<{ text: string; score: number }> = []
    for (const partial of beam) {
      for (const { cells, cost } of options) {
        let text = partial.text
        let score = partial.score - cost
        for (const c of cells) {
          text += c.scores[c.best]! > 0 ? CHARS[c.best] : '?'
          score += c.scores[c.best]! - BASE
        }
        next.push({ text, score })
      }
    }
    next.sort((p, q) => q.score - p.score)
    beam = []
    for (const r of next) if (beam.length < BEAM && !beam.some(b => b.text === r.text)) beam.push(r)
  }
  return beam.map(b => b.text)
}

/**
 * Reads a word as a label. Null when it has no clear ink (too faint, or nothing but background).
 */
export function readLabel(grey: Grey, word: Word): Label | null {
  const { width, height, data } = grey
  let x0 = Math.max(0, word.x0 - 3)
  let x1 = Math.min(width - 1, word.x1 + 3)
  const y0 = Math.max(0, word.y0 - 2)
  const y1 = Math.min(height - 1, word.y1 + 2)

  // The background is the most common brightness in the box (text never covers half of it).
  const hist = new Int32Array(256)
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) hist[data[y * width + x]!]!++
  let bg = 0
  for (let v = 1; v < 256; v++) if (hist[v]! > hist[bg]!) bg = v
  let above = 0
  let below = 0
  for (let v = 0; v < 256; v++) {
    if (v > bg + 8) above += hist[v]! * (v - bg)
    else if (v < bg - 8) below += hist[v]! * (bg - v)
  }
  const sign: 1 | -1 = above > below ? 1 : -1
  let contrast = 0
  for (let v = 0; v < 256; v++) if (hist[v]! > 0 && (v - bg) * sign > contrast) contrast = (v - bg) * sign
  if (contrast < 20) return null

  // The scan joins glyphs by their edges; a thick stroke's far edge can be left out of the word
  // (the flag of a bold 1). The box grows while its side column still holds ink.
  const inkAt = (x: number): boolean => {
    for (let y = y0; y <= y1; y++) if ((data[y * width + x]! - bg) * sign >= INK * contrast) return true
    return false
  }
  const reach = word.bandBottom - word.bandTop + 1
  while (x0 > 0 && word.x0 - x0 < reach && inkAt(x0)) x0--
  while (x1 < width - 1 && x1 - word.x1 < reach && inkAt(x1)) x1++
  const w = x1 - x0 + 1
  const h = y1 - y0 + 1

  const ink = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = ((data[(y0 + y) * width + x0 + x]! - bg) * sign) / contrast
      ink[y * w + x] = v <= 0 ? 0 : v >= 1 ? 1 : v
    }
  }

  // Columns with ink, cut into glyphs at the empty ones.
  const colMax = new Float32Array(w)
  const colSum = new Float32Array(w)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = ink[y * w + x]!
      if (v > colMax[x]!) colMax[x] = v
      colSum[x] = colSum[x]! + v
    }
  }
  const bounds: Array<[number, number]> = []
  for (let x = 0, start = -1; x <= w; x++) {
    const on = x < w && colMax[x]! >= INK
    if (on && start < 0) start = x
    else if (!on && start >= 0) {
      bounds.push([start, x - 1])
      start = -1
    }
  }
  if (bounds.length === 0) return null

  const rowsOf = (a: number, b: number, from = 0): [number, number] => {
    let top = -1
    let bottom = -1
    for (let y = from; y < h; y++) {
      let on = false
      for (let x = a; x <= b && !on; x++) on = ink[y * w + x]! >= INK
      if (!on) continue
      if (top < 0) top = y
      bottom = y
    }
    return [top, bottom]
  }

  // The digits' rows: the middle of what the tall glyphs say.
  const heights = bounds.map(([a, b]) => rowsOf(a, b))
  const tallest = Math.max(...heights.map(([t, b]) => b - t + 1))
  const tall = heights.filter(([t, b]) => b - t + 1 >= 0.75 * tallest)
  const median = (values: number[]): number => {
    const sorted = [...values].sort((p, q) => p - q)
    return sorted[sorted.length >> 1]!
  }
  const top = median(tall.map(([t]) => t))
  const bottom = median(tall.map(([, b]) => b))
  const digitH = bottom - top + 1
  if (digitH < 5) return null

  // Cuttings share their pieces (every dip tried, every mark width): each piece is matched once.
  const known = new Map<number, Cell | null>()
  const cellOf = (a: number, b: number, from = 0): Cell | null => {
    const id = (from * 4096 + a) * 4096 + b
    let cell = known.get(id)
    if (cell === undefined) {
      cell = shapeOf(a, b, from)
      known.set(id, cell)
    }
    return cell
  }
  const shapeOf = (a: number, b: number, from: number): Cell | null => {
    const [t, bt] = rowsOf(a, b, from)
    if (t < 0) return null
    const cw = b - a + 1
    const ch = bt - t + 1
    const scores = new Float32Array(N_CHARS).fill(-1)
    const relTop = (t - top) / digitH
    const relBottom = (bt + 1 - top) / digitH
    if (ch < MARK_HEIGHT * digitH) matchMark(cw, ch, relTop, relBottom, scores)
    else matchShape(ink, w, a, t, cw, ch, ch / digitH, relTop, scores)
    let best = 0
    for (let c = 1; c < N_CHARS; c++) if (scores[c]! > scores[best]!) best = c
    return { x0: x0 + a, x1: x0 + b, y0: y0 + t, y1: y0 + bt, scores, best }
  }

  /** A cell without the nearly empty columns at its sides. */
  const trimmed = (a: number, b: number): Cell | null => {
    while (a < b && colMax[a]! < INK) a++
    while (b > a && colMax[b]! < INK) b--
    return cellOf(a, b)
  }

  // A thousands separator may touch the digit before it (a 7's bar reaches over it): digits never
  // hang below their foot, so columns with ink down there are a comma's, and are cut off as one.
  const pieces: Array<{ a: number; b: number; mark: boolean }> = []
  const foot = bottom + Math.max(1, Math.round(0.08 * digitH))
  const low = Math.ceil(bottom - 0.35 * digitH)
  const inkIn = (x: number, from: number, to: number): boolean => {
    for (let y = Math.max(0, from); y <= Math.min(h - 1, to); y++) if (ink[y * w + x]! >= INK) return true
    return false
  }
  for (const [a, b] of bounds) {
    let ca = -1
    for (let x = a; x <= b && ca < 0; x++) if (inkIn(x, foot + 1, h - 1)) ca = x
    if (ca < 0) {
      pieces.push({ a, b, mark: false })
      continue
    }
    // The comma: from its tail rightwards while its head is there (low ink, and nothing at mid-height:
    // a 7's bar may reach over it, a digit's body may not).
    const mid = top + Math.ceil(0.3 * digitH)
    let ce = ca
    while (ce + 1 <= b && inkIn(ce + 1, low, foot) && !inkIn(ce + 1, mid, low - 1)) ce++
    if (ca - a >= 0.3 * digitH) pieces.push({ a, b: ca - 1, mark: false })
    pieces.push({ a: ca, b: ce, mark: true })
    if (b - ce >= 0.3 * digitH) pieces.push({ a: ce + 1, b, mark: false })
  }

  // Glyphs that touch make one wide span. How many it holds is not decided here: it is cut every
  // way its width allows (a digit is 0.4 to 0.85 of its height wide, an M up to 1.3), each time at
  // its weakest columns, and whoever reads the label says which cutting fits the text.
  const spans: Span[] = []
  const cells: Cell[] = []
  for (const { a, b, mark } of pieces) {
    if (mark) {
      // Read by its lower half only: a bar of the digit before may reach over it.
      const cell = cellOf(a, b, low)
      if (cell !== null) {
        spans.push({ cuts: [[cell], null, null, null], extra: [] })
        cells.push(cell)
      }
      continue
    }
    const span = b - a + 1
    const cuts: Array<Cell[] | null> = []
    let likeliest: Cell[] | null = null
    let likeliestScore = -Infinity
    for (let k = 1; k <= MAX_CUT; k++) {
      cuts.push(null)
      if (span / k > 1.35 * digitH || (k > 1 && span / k < 0.42 * digitH)) continue
      const pieces: Cell[] = []
      let from = a
      for (let j = 1; j <= k && from >= 0; j++) {
        // The last piece is what is left. Before it, the cut is tried at the dips of the ink near
        // where equal widths would put it, and the dip that leaves the best-shaped glyph on its
        // left wins: the hollow of a thin 0 is as weak a column as the place where two 0 touch.
        let cell: Cell | null = null
        let end = b
        if (j < k) {
          const centre = a + (j * span) / k
          const reach = Math.max(1, (0.3 * span) / k)
          const dips: number[] = []
          for (let x = Math.max(from + 2, Math.floor(centre - reach)); x <= Math.min(b - 1, Math.ceil(centre + reach)); x++) {
            if (colSum[x]! <= colSum[x - 1]! && colSum[x]! <= colSum[x + 1]!) dips.push(x)
          }
          if (dips.length === 0) dips.push(Math.max(from + 2, Math.min(b - 1, Math.round(centre))))
          dips.sort((p, q) => colSum[p]! - colSum[q]!)
          for (const x of dips.slice(0, 3)) {
            // The dip column goes to neither side when it is nearly empty, else to the left.
            const tried = trimmed(from, x - 1)
            if (tried !== null && (cell === null || tried.scores[tried.best]! > cell.scores[cell.best]!)) {
              cell = tried
              end = x - 1
            }
          }
        } else cell = trimmed(from, b)
        if (cell === null) {
          from = -1
          break
        }
        pieces.push(cell)
        from = end + 1
      }
      if (from < 0 || pieces.length !== k) continue
      cuts[k - 1] = pieces
      const mean = pieces.reduce((sum, c) => sum + c.scores[c.best]!, 0) / k
      if (mean > likeliestScore) {
        likeliestScore = mean
        likeliest = pieces
      }
    }
    // A mark touching a digit: columns at either side whose ink is all low (a point, a comma's head).
    const extra: Cell[][] = []
    const lowOnly = (x: number): boolean => inkIn(x, low, h - 1) && !inkIn(x, 0, low - 1)
    let left = a
    while (left <= b && lowOnly(left)) left++
    let right = b
    while (right >= a && lowOnly(right)) right--
    const narrow = 0.45 * digitH
    const rest = 0.3 * digitH
    // Where the mark ends is not sure at small sizes (the low bowl of an 8 is low ink too): every width is tried.
    for (let end = a; end < left && end - a + 1 <= narrow && b - end >= rest; end++) {
      const mark = cellOf(a, end)
      const glyph = trimmed(end + 1, b)
      if (mark !== null && glyph !== null) extra.push([mark, glyph])
    }
    for (let start = b; start > right && b - start + 1 <= narrow && start - a >= rest; start--) {
      const glyph = trimmed(a, start - 1)
      const mark = cellOf(start, b)
      if (mark !== null && glyph !== null) extra.push([glyph, mark])
    }
    if (likeliest === null) continue
    spans.push({ cuts, extra })
    cells.push(...likeliest)
  }
  if (cells.length === 0) return null
  const texts = readings(spans)
  const text = texts[0] ?? cells.map(c => (c.scores[c.best]! > 0 ? CHARS[c.best] : '?')).join('')
  // The digits' centre to a fraction of a pixel: text drawn between two rows covers its first and
  // last row only in part, and how dark those rows are says by how much.
  const cover = (y: number): number => {
    if (y < 0 || y >= h) return 0
    let most = 0
    for (const [a, b] of bounds) {
      const [t, bt] = rowsOf(a, b)
      if (bt - t + 1 < 0.75 * tallest) continue
      for (let x = a; x <= b; x++) if (ink[y * w + x]! > most) most = ink[y * w + x]!
    }
    return most
  }
  const centreRow = (top + 1 - Math.min(1, cover(top) + cover(top - 1)) + bottom + Math.min(1, cover(bottom) + cover(bottom + 1))) / 2
  const first = cells[0]!
  const last = cells[cells.length - 1]!
  return {
    word,
    bg,
    sign,
    contrast,
    spans,
    cells,
    text,
    texts,
    top: y0 + top,
    bottom: y0 + bottom,
    cy: y0 + centreRow,
    cx: (first.x0 + last.x1 + 1) / 2,
    height: digitH
  }
}
