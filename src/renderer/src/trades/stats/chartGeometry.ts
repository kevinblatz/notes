/**
 * The geometry of the Stats charts, kept apart from React so it can be tested: scales, a few
 * round axis values, the stepped equity line and its underwater strip, the day columns and the
 * piles of the R distribution. Everything is in the integer units of stats.ts (cents, hundredths
 * of R); nothing here works out a figure, it only places the ones stats.ts gave.
 */

export type Scale = (value: number) => number

/** A straight map from a domain onto pixels. A domain of one value maps onto the middle. */
export function linear(d0: number, d1: number, r0: number, r1: number): Scale {
  if (d1 === d0) return () => (r0 + r1) / 2
  const k = (r1 - r0) / (d1 - d0)
  return (value) => r0 + (value - d0) * k
}

/** The smallest and largest value, always taking in zero (every chart here is drawn from zero). */
export function extentWithZero(values: readonly number[]): [number, number] {
  let min = 0
  let max = 0
  for (const value of values) {
    if (value < min) min = value
    if (value > max) max = value
  }
  return [min, max]
}

/** A round step (1, 2 or 5 times a power of ten) that cuts `span` into about `target` parts. */
export function niceStep(span: number, target = 3): number {
  if (!(span > 0)) return 1
  const raw = span / Math.max(1, target)
  const power = 10 ** Math.floor(Math.log10(raw))
  const unit = raw / power
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power
}

/**
 * A few round values for an axis, zero always among them. The domain is the data's own (with a
 * little room at both ends), not widened to the next round value, so the line fills the chart;
 * labels are only the round values that fall inside it. Few on purpose: a chart is read by its shape.
 */
export function niceAxis(min: number, max: number, target = 3, minStep = 1): { min: number; max: number; ticks: number[] } {
  const span = max - min
  const step = Math.max(minStep, niceStep(span, target))
  const room = span > 0 ? span * 0.06 : step
  const low = min < 0 ? min - room : 0
  const high = max > 0 ? max + room : min < 0 ? 0 : step
  const ticks: number[] = []
  for (let value = Math.ceil(low / step) * step; value <= high; value += step) ticks.push(Math.round(value) || 0)
  if (!ticks.includes(0)) ticks.push(0)
  ticks.sort((a, b) => a - b)
  return { min: low, max: high, ticks }
}

/**
 * The running total as a stepped line: it starts at zero, and after the i-th entry it steps to
 * its value. x(i) is the place of the step; the line ends at x(values.length).
 */
export function steppedPath(values: readonly number[], x: Scale, y: Scale): string {
  if (values.length === 0) return ''
  const parts = [`M${r(x(0))} ${r(y(0))}`]
  values.forEach((value, index) => {
    parts.push(`H${r(x(index + 1))}`, `V${r(y(value))}`)
  })
  parts.push(`H${r(x(values.length + 1))}`)
  return parts.join(' ')
}

/** The underwater strip: the area between zero and how far the running total is under its best, stepped like the line. */
export function underwaterPath(unders: readonly number[], x: Scale, y: Scale): string {
  if (unders.length === 0 || unders.every((value) => value === 0)) return ''
  const top = r(y(0))
  const parts = [`M${r(x(0))} ${top}`]
  unders.forEach((value, index) => {
    parts.push(`H${r(x(index + 1))}`, `V${r(y(value))}`)
  })
  parts.push(`H${r(x(unders.length + 1))}`, `V${top}`, 'Z')
  return parts.join(' ')
}

export interface Column {
  index: number
  x: number
  width: number
  /** Top edge and height, in pixels: above the zero line for a gain, hanging below it for a loss. */
  y: number
  height: number
  sign: 1 | -1 | 0
}

/**
 * One column per value from a shared zero line, evenly spaced across `width`. A value of zero is a
 * short flat tick on the line (2 px), so a flat day is still there and still a target.
 */
export function columnsOf(values: readonly number[], width: number, y: Scale, gap = 2): Column[] {
  if (values.length === 0 || width <= 0) return []
  const slot = width / values.length
  const barWidth = Math.max(1, Math.min(24, slot - gap))
  const zero = y(0)
  return values.map((value, index) => {
    const top = value === 0 ? zero - 1 : Math.min(zero, y(value))
    const height = value === 0 ? 2 : Math.max(1, Math.abs(y(value) - zero))
    return { index, x: r(index * slot + (slot - barWidth) / 2), width: r(barWidth), y: r(top), height: r(height), sign: value > 0 ? 1 : value < 0 ? -1 : 0 }
  })
}

export interface DotPlace {
  index: number
  cx: number
  cy: number
}

/**
 * The R distribution's piles: one dot per trade, its bin (a half R) along the bottom, its place in
 * the pile upwards. Bins from `fromBin` to `toBin` share the width. A pile taller than `maxRows`
 * folds into columns side by side inside its bin (oldest on the left), so no pile is a tall,
 * crowded column and every dot is still its own target; only when even that does not fit the
 * bin's width is the pile squeezed, so every dot stays inside.
 */
export function pileDots(dots: ReadonlyArray<{ bin: number; stack: number }>, fromBin: number, toBin: number, binSize: number, width: number, height: number, radius: number, maxRows = 8): DotPlace[] {
  const bins = Math.round((toBin - fromBin) / binSize) + 1
  const slot = width / Math.max(1, bins)
  const full = radius * 2 + 1.5
  const tallest = dots.reduce((most, dot) => Math.max(most, dot.stack + 1), 1)
  const sizes = new Map<number, number>()
  for (const dot of dots) sizes.set(dot.bin, Math.max(sizes.get(dot.bin) ?? 0, dot.stack + 1))
  // How many rows a pile may have: maxRows, unless the widest pile's columns would not fit its bin.
  const columnsFit = Math.max(1, Math.floor((slot - 2) / full))
  const rows = Math.max(Math.min(tallest, maxRows), Math.ceil(tallest / columnsFit))
  const pitch = Math.min(full, (height - radius * 2) / Math.max(1, rows - 1 || 1))
  return dots.map((dot, index) => {
    const size = sizes.get(dot.bin) ?? 1
    const columns = Math.ceil(size / rows)
    const column = Math.floor(dot.stack / rows)
    const row = dot.stack % rows
    return {
      index,
      cx: r(((dot.bin - fromBin) / binSize) * slot + slot / 2 + (column - (columns - 1) / 2) * full),
      cy: r(height - radius - row * pitch)
    }
  })
}

/** The span of bins to draw: from the lowest to the highest dot, and always the bins on both sides of zero. */
export function binSpan(bins: readonly number[], binSize: number): { from: number; to: number } {
  let from = -binSize
  let to = 0
  for (const bin of bins) {
    if (bin < from) from = bin
    if (bin > to) to = bin
  }
  return { from, to }
}

/** Half a pixel is as fine as the screen draws; fewer digits keep the paths short. */
function r(value: number): number {
  return Math.round(value * 2) / 2
}
