/**
 * The candles. Their spacing tells the length of one candle (with the time scale's pixels a
 * minute), their centres tell where exactly a moment lies, and whether every fill sits on a
 * candle is the check of the whole reading: on the wrong clock the fills hang in the air.
 */
import { JUMP, type Grey } from './scan'
import type { ChartImage } from './types'

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Candle lengths a chart is usually on, in minutes. */
export const BAR_MINUTES: readonly number[] = [1, 2, 3, 5, 10, 15, 30, 45, 60, 120, 180, 240]

/**
 * For every column of the plot: how many of its pixels differ from the plot's ground (its
 * commonest brightness). Between two candles there is ground; at a third of their spacing there
 * is not: that tells the true spacing from a shorter one the candles' own edges also repeat at.
 */
export function inkProfile(grey: Grey, plot: Rect): Float32Array {
  const { width, data } = grey
  const x0 = profileStart(plot)
  const x1 = Math.min(width, Math.ceil(plot.x1) - 2)
  const n = Math.max(0, x1 - x0)
  const y0 = Math.max(0, Math.floor(plot.y0))
  const y1 = Math.min(grey.height, Math.ceil(plot.y1))
  const step = y1 - y0 > 600 ? 2 : 1
  const hist = new Int32Array(256)
  for (let y = y0; y < y1; y += 4) for (let x = x0; x < x1; x += 4) hist[data[y * width + x]!]!++
  let ground = 0
  for (let v = 1; v < 256; v++) if (hist[v]! > hist[ground]!) ground = v
  const counts = new Float32Array(n)
  const jump = JUMP
  for (let y = y0; y < y1; y += step) {
    let p = y * width + x0
    for (let i = 0; i < n; i++, p++) {
      const d = data[p]! - ground
      if (d >= jump || d <= -jump) counts[i]!++
    }
  }
  return counts
}

/** Whether the ink, folded over one spacing, leaves a phase nearly empty: the gap between two candles. */
function hasGap(ink: Float32Array, spacing: number): boolean {
  const bins = Math.max(3, Math.round(spacing))
  const sum = new Float64Array(bins)
  const count = new Int32Array(bins)
  for (let i = 0; i < ink.length; i++) {
    const b = Math.floor(((i % spacing) / spacing) * bins) % bins
    sum[b] = sum[b]! + ink[i]!
    count[b]!++
  }
  let low = Infinity
  let high = 0
  for (let b = 0; b < bins; b++) {
    const mean = count[b]! > 0 ? sum[b]! / count[b]! : 0
    low = Math.min(low, mean)
    high = Math.max(high, mean)
  }
  return high > 0 && low <= 0.5 * high
}

/** For every column of the plot: on how many rows the brightness jumps there (candle edges and wicks make columns of jumps). */
export function columnProfile(grey: Grey, plot: Rect): Float32Array {
  const { width, data } = grey
  const x0 = profileStart(plot)
  const x1 = Math.min(width, Math.ceil(plot.x1) - 2)
  const n = Math.max(0, x1 - x0)
  const counts = new Int32Array(n)
  // Every second row is plenty on a big picture.
  const step = plot.y1 - plot.y0 > 1200 ? 2 : 1
  const yEnd = Math.min(grey.height, Math.ceil(plot.y1))
  // A local copy: read in the innermost loop.
  const jump = JUMP
  for (let y = Math.max(0, Math.floor(plot.y0)); y < yEnd; y += step) {
    let p = y * width + x0
    let prev = data[p - 1]!
    for (let i = 0; i < n; i++, p++) {
      const g = data[p]!
      const d = g - prev
      prev = g
      if (d >= jump || d <= -jump) counts[i]!++
    }
  }
  // A line he drew from top to bottom (or a session break) must not outweigh all the candles: cap at what the busiest candles reach.
  const out = Float32Array.from(counts)
  const sorted = Int32Array.from(counts).sort()
  const cap = sorted[Math.floor(0.98 * (sorted.length - 1))] ?? 0
  if (cap > 0) for (let i = 0; i < n; i++) if (out[i]! > cap) out[i] = cap
  return out
}

/** The first column of the profile: a little inside the plot, clear of its border. */
export function profileStart(plot: Rect): number {
  return Math.max(1, Math.floor(plot.x0) + 3)
}

/**
 * The length of one candle in minutes, or null. The time scale says how many pixels a minute is,
 * so each usual length names one spacing. The right spacing is where the columns' pattern repeats
 * (at every multiple of it) AND does not repeat half-way between (a candle's own edges and wick
 * lend a shorter, wrong spacing some repeats, and double the true spacing repeats as well, but
 * both repeat half-way too). So each length is scored by the repeats at its multiples less those
 * half-way. `allowed` says which lengths may be (a label always stands
 * under a candle, so the labels' step is a whole number of candles).
 */
export function barMinutes(profile: Float32Array, pxPerMinute: number, allowed: (minutes: number) => boolean = () => true, ink: Float32Array | null = null): { minutes: number; score: number } | null {
  const n = profile.length
  const maxLag = Math.min(Math.floor(n / 3), 640)
  if (maxLag < 6) return null
  let mean = 0
  for (let i = 0; i < n; i++) mean += profile[i]!
  mean /= n
  const centred = new Float32Array(n)
  let power = 0
  for (let i = 0; i < n; i++) {
    centred[i] = profile[i]! - mean
    power += centred[i]! * centred[i]!
  }
  if (power === 0) return null
  const memo = new Map<number, number>()
  const raw = (lag: number): number => {
    const had = memo.get(lag)
    if (had !== undefined) return had
    let sum = 0
    for (let i = lag; i < n; i++) sum += centred[i]! * centred[i - lag]!
    // Fewer columns overlap at a long lag: scale as if all did.
    const value = (sum / power) * (n / (n - lag))
    memo.set(lag, value)
    return value
  }
  // Candles stand on whole pixels, so two of them k apart lie a pixel either side of k times the
  // spacing: the repeat is smoothed over neighbouring lags and read between them.
  const smooth = (lag: number): number => (raw(lag - 1) + 2 * raw(lag) + raw(lag + 1)) / 4
  const at = (lag: number): number => {
    const low = Math.floor(lag)
    const share = lag - low
    return smooth(low) * (1 - share) + smooth(low + 1) * share
  }
  const scores: Array<{ minutes: number; score: number }> = []
  for (const minutes of BAR_MINUTES) {
    if (!allowed(minutes)) continue
    const spacing = pxPerMinute * minutes
    const teeth = Math.min(8, Math.floor((maxLag - 2) / spacing))
    if (spacing < 3 || teeth < 3) continue
    let on = 0
    let between = 0
    for (let k = 1; k <= teeth; k++) {
      on += at(k * spacing)
      between += at((k - 0.5) * spacing)
    }
    scores.push({ minutes, score: (on - between) / teeth })
  }
  if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('bar scores', pxPerMinute, n, maxLag, scores) // DEBUG
  if (scores.length === 0) return null
  // An odd multiple of the true length (three or five candles) repeats nowhere half-way either and
  // scores about as well: of the lengths near the best score, the shortest is the candle. But a
  // candle's edges and wick can stand a third of its spacing apart and repeat at that too: the
  // shortest is taken only when there is ground between its candles; failing that, the best.
  const best = Math.max(...scores.map(s => s.score))
  if (best < 0.12) return null
  const near = scores.filter(s => s.score >= 0.75 * best)
  if (ink === null) return near[0] ?? null
  return near.find(s => hasGap(ink, s.minutes * pxPerMinute)) ?? scores.find(s => s.score === best) ?? null
}

/** The jumps of the profile folded over one spacing, in quarter-pixel bins each centred on its place past `origin`. */
function fold(profile: Float32Array, start: number, origin: number, spacing: number, bins: number): Float32Array {
  const folded = new Float32Array(bins)
  for (let i = 0; i < profile.length; i++) {
    if (profile[i] === 0) continue
    // A jump at column c lies on the line between pixels c - 1 and c: at x = c.
    const r = (((start + i - origin) % spacing) + spacing) % spacing
    const b = Math.round((r / spacing) * bins) % bins
    folded[b] = folded[b]! + profile[i]!
  }
  return folded
}

/**
 * The candles' own lattice: their spacing to a thousandth of a pixel and the x of the candle a
 * label stands under. The labels say both only roughly (a label's centre is known to a pixel);
 * the candles say them exactly, and the trades are drawn on the candles.
 *
 * `places` are the labels' centres and `steps` the lattice step of each; one step is `perStep`
 * candles. The spacing is searched near what the labels say, for the value at which the columns
 * of jumps, folded over one spacing, pile up sharpest. A candle is symmetric about its centre
 * (edge, wick, edge), so the centre is where the pile mirrors best. The middle of the gap between
 * two candles mirrors as well; the labels are near enough to tell which.
 * Returns the x of step 0 and the spacing, or null when the candles do not say.
 */
export function candleLattice(profile: Float32Array, start: number, places: readonly number[], steps: readonly number[], perStep: number): { origin: number; spacing: number } | null {
  if (places.length < 2 || profile.length < 40) return null
  const span = places[places.length - 1]! - places[0]!
  const rough = span / ((steps[steps.length - 1]! - steps[0]!) * perStep)
  if (!(rough >= 3)) return null
  const bins = Math.round(rough * 4)
  // The labels may be a pixel and a half out at each end; try spacings fine enough that none drifts a third of a pixel across the plot.
  const slack = Math.max(0.003, 3 / span)
  const fine = 0.3 / profile.length
  let spacing = rough
  let sharpest = -1
  for (let i = -Math.ceil(slack / fine); i <= Math.ceil(slack / fine); i++) {
    const tried = rough * (1 + i * fine)
    const folded = fold(profile, start, 0, tried, bins)
    let power = 0
    for (let b = 0; b < bins; b++) power += folded[b]! * folded[b]!
    if (power > sharpest) {
      sharpest = power
      spacing = tried
    }
  }
  // Where the labels put step 0 on a lattice of this spacing.
  let origin = 0
  for (let i = 0; i < places.length; i++) origin += places[i]! - steps[i]! * perStep * spacing
  origin /= places.length
  // The labels' ink is a few pixels off their candles on a big screen: allow a quarter spacing, at least 2.5 px.
  const slackPx = Math.max(2.5, Math.min(0.25 * spacing, 6))
  for (let i = 0; i < places.length; i++) if (Math.abs(places[i]! - (origin + steps[i]! * perStep * spacing)) > slackPx) return null

  const folded = fold(profile, start, origin, spacing, bins)
  let total = 0
  for (let b = 0; b < bins; b++) total += folded[b]!
  if (total === 0) return null
  let power = 0
  for (let b = 0; b < bins; b++) {
    folded[b] = folded[b]! - total / bins
    power += folded[b]! * folded[b]!
  }
  if (power === 0) return null
  // Mirror scores for centres at every half bin within a quarter spacing (and three pixels) of the labels' place.
  const reach = Math.min(Math.floor(bins / 4), Math.ceil((3 / spacing) * bins))
  let best = -Infinity
  let bestAt = 0
  for (let c2 = -2 * reach; c2 <= 2 * reach; c2++) {
    // A centre at c2 / 2 bins mirrors bin b to bin c2 - b.
    let sum = 0
    for (let b = 0; b < bins; b++) sum += folded[b]! * folded[(((c2 - b) % bins) + bins) % bins]!
    if (sum > best || (sum === best && Math.abs(c2) < Math.abs(bestAt))) {
      best = sum
      bestAt = c2
    }
  }
  if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('lattice', { rough, spacing, origin, bestAt, mirror: best / power }) // DEBUG
  if (best < 0.5 * power) return null
  return { origin: origin + ((bestAt / 2) * spacing) / bins, spacing }
}

export interface CandleTest {
  /** Whether a candle stands at this point: ink there that runs up and down (a wick, a body), not a line or a filled area. */
  on: (x: number, y: number) => boolean
  /** The x of the last candle's centre, counted in candles from `origin` at `spacing`. */
  lastCandle: (origin: number, spacing: number) => number
}

/**
 * The test "is there a candle here". The plot's grounds are its common colours (the background,
 * a large shaded area); a candle is a short upright run of anything else whose row is not all one
 * colour (a horizontal line, a zone's fill and a grid line are all one colour along the row).
 */
export function candleTest(image: ChartImage, plot: Rect, spacing: number | null): CandleTest {
  const { width, data } = image
  const px0 = Math.max(0, Math.ceil(plot.x0))
  const px1 = Math.min(width - 1, Math.floor(plot.x1) - 1)
  const py0 = Math.max(0, Math.ceil(plot.y0))
  const py1 = Math.min(image.height - 1, Math.floor(plot.y1) - 1)
  const key = (x: number, y: number): number => {
    const p = (y * width + x) * 4
    return ((data[p]! >> 4) << 8) | ((data[p + 1]! >> 4) << 4) | (data[p + 2]! >> 4)
  }
  // Colours on a grid of points; those that cover a twentieth of the plot or more are ground.
  const counts = new Int32Array(4096)
  let samples = 0
  for (let y = py0; y <= py1; y += 4) {
    for (let x = px0; x <= px1; x += 4) {
      counts[key(x, y)]!++
      samples++
    }
  }
  const ground = new Uint8Array(4096)
  for (let k = 0; k < 4096; k++) if (counts[k]! >= 0.05 * samples) ground[k] = 1
  const inside = (x: number, y: number): boolean => x >= px0 && x <= px1 && y >= py0 && y <= py1
  const ink = (x: number, y: number): boolean => inside(x, y) && ground[key(x, y)] === 0
  const half = spacing === null ? 3 : Math.max(1, 0.4 * spacing)
  const wide = spacing === null ? 9 : Math.max(4, Math.round(1.5 * spacing))

  /** Whether the row is one colour from `wide` left of x to `wide` right of it. */
  const flat = (x: number, y: number): boolean => {
    const k = key(x, y)
    for (let c = Math.max(px0, x - wide); c <= Math.min(px1, x + wide); c++) if (key(c, y) !== k) return false
    return true
  }
  // A column inked over most of the plot in one colour is a line (a vertical grid line, a session
  // break), not a candle; a candle that stands on it shows in its own colour. -1: no line.
  const lineCols = new Map<number, number>()
  const lineKey = (c: number): number => {
    let line = lineCols.get(c)
    if (line === undefined) {
      const seen = new Map<number, number>()
      let rows = 0
      for (let y = py0; y <= py1; y += 4, rows++) {
        if (!ink(c, y)) continue
        const k = key(c, y)
        seen.set(k, (seen.get(k) ?? 0) + 1)
      }
      line = -1
      for (const [k, n] of seen) if (n > 0.6 * rows) line = k
      lineCols.set(c, line)
    }
    return line
  }
  /** How many pixels of ink run along row r through c, up to `limit`. */
  const across = (c: number, r: number, limit: number): number => {
    let run = 1
    for (let x = c - 1; run <= limit && ink(x, r); x--) run++
    for (let x = c + 1; run <= limit && ink(x, r); x++) run++
    return run
  }
  /**
   * Ink at (c, r) that belongs to a candle: it runs at least three pixels up and down, or it is a
   * short body (a candle of one tick is a pixel or two high) no wider than a candle; and its row
   * is not one colour (a horizontal line, a zone's fill and a grid line are) and it is not part of a vertical line.
   */
  const upright = (c: number, r: number): boolean => {
    if (!ink(c, r)) return false
    let run = 1
    for (let y = r - 1; run < 3 && ink(c, y); y--) run++
    for (let y = r + 1; run < 3 && ink(c, y); y++) run++
    if (run < 3 && across(c, r, wide) > Math.max(3, 1.2 * (spacing ?? 6))) return false
    return !flat(c, r) && key(c, r) !== lineKey(c)
  }
  const on = (x: number, y: number): boolean => {
    const row = Math.floor(y)
    for (let c = Math.floor(x - half); c <= Math.floor(x + half); c++) {
      // A couple of pixels of tolerance above and below.
      for (let r = row - 2; r <= row + 2; r++) if (upright(c, r)) return true
    }
    return false
  }
  const lastCandle = (origin: number, gap: number): number => {
    let seen = 0
    for (let k = Math.floor((px1 - origin) / gap); origin + k * gap >= px0; k--) {
      const c = Math.floor(origin + k * gap)
      let found = false
      for (let y = py0; y <= py1 && !found; y++) found = upright(c, y)
      if (!found) {
        seen = 0
        continue
      }
      // Two candles side by side: the chart has begun (one alone may be a vertical line he drew).
      if (++seen === 2) return origin + (k + 1) * gap
    }
    return px0
  }
  return { on, lastCandle }
}
