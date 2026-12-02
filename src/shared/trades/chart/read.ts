/**
 * Reading a chart picture: its price scale, its time scale, its candles, and from those the fit
 * that says where any price and any moment lie. It is right or it says it cannot tell: every
 * step that leaves doubt ends in a refusal with its reason, never in a guess.
 */
import type { Hundredths } from '../types'
import { BAR_MINUTES, barMinutes, candleLattice, candleTest, columnProfile, inkProfile, profileStart } from './candles'
import { findTimeScale, type TimeScale } from './clock'
import { readLabel, type Label } from './labels'
import { refit } from './lattice'
import { gridAt, paneRows, plotRight, timeRowEdges } from './plot'
import { findPriceScales, type PriceScale } from './price'
import { findWords, toGrey, type Word } from './scan'
import { MIN_CONFIDENCE, type ChartFit, type ChartHints, type ChartImage, type ChartReading, type ChartRefusal, type FillPoint } from './types'

// DEBUG-BEGIN
const dbg = (...a: unknown[]): void => { if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log(...a) }
const now = (): number => performance.now()
// DEBUG-END
const MINUTE = 60_000
const DAY = 1440

/** 0 at `none` or less, 0.9 at `enough`, 1 at `full` or more, straight lines between. 0.9 is where a fit is given. */
function grade(value: number, none: number, enough: number, full: number): number {
  if (value <= none) return 0
  if (value < enough) return (0.9 * (value - none)) / (enough - none)
  if (value < full) return 0.9 + (0.1 * (value - enough)) / (full - enough)
  return 1
}

/** 'YYYY-MM-DD' as a UTC midnight, or null. */
function dayStart(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Date(ms).getUTCDate() === Number(match[3]) ? ms : null
}

function refused(refusal: ChartRefusal, seen: Partial<ChartReading> = {}): ChartReading {
  return { fit: null, refusal, price: null, time: null, covered: 0, onCandles: 0, confidence: 0, ...seen }
}

/**
 * Reads the scales of a chart picture. `hints` carries the fills of the trades to be drawn (a
 * prior and the check), the clocks the chart may be on, and the date.
 */
export function readChart(image: ChartImage, hints: ChartHints): ChartReading {
  const { width, height } = image
  if (!(width >= 160 && height >= 120) || image.data.length < width * height * 4) return refused('no-price-scale')
  const T0 = now() // DEBUG
  const grey = toGrey(image)
  const T1 = now() // DEBUG
  const words = findWords(grey)
  dbg('grey', T1 - T0, 'words', now() - T1, words?.length) // DEBUG
  if (words === null) return refused('no-price-scale')
  const read = new Map<Word, Label | null>()
  const labelOf = (word: Word): Label | null => {
    let label = read.get(word)
    if (label === undefined) {
      label = readLabel(grey, word)
      read.set(word, label)
    }
    return label
  }
  const fills = hints.fills.filter(f => Number.isFinite(f.t) && Number.isFinite(f.price))

  // ---- the price scale: of all columns that decode, the one whose pane holds the most fills.
  const scales = findPriceScales(words, labelOf, fills.map(f => f.price))
  dbg('price scales', now() - T0, scales.map(s => ({ n: s.total, agree: s.agree, margin: s.margin, top: s.top, step: s.step, worst: s.worst, x0: s.x0, origin: s.origin, pitch: s.pitch }))) // DEBUG
  let chosen: { scale: PriceScale; rows: ReturnType<typeof paneRows>; held: number } | null = null
  for (const scale of scales) {
    const rows = paneRows(grey, scale)
    const priceAt = (y: number): number => scale.top - ((y - scale.origin) / scale.pitch) * scale.step
    const high = priceAt(rows.y0)
    const low = priceAt(rows.y1)
    const held = fills.filter(f => f.price >= low && f.price <= high).length
    if (chosen === null || held > chosen.held || (held === chosen.held && (scale.agree > chosen.scale.agree || (scale.agree === chosen.scale.agree && scale.margin > chosen.scale.margin)))) chosen = { scale, rows, held }
  }
  if (chosen === null) return refused('no-price-scale')
  let { scale } = chosen
  const { rows } = chosen
  const firstLabel = scale.labels[0]!
  const lastLabel = scale.labels[scale.labels.length - 1]!
  const valueAt = (step: number): Hundredths => scale.top - step * scale.step
  const price = { labels: scale.agree, step: scale.step, low: valueAt(scale.steps[scale.steps.length - 1]!), high: valueAt(scale.steps[0]!) }

  // ---- the time scale: the first row under the price labels that reads as times of day.
  const time: TimeScale | null = findTimeScale(words, labelOf, lastLabel.bottom, scale.x0)
  dbg('time', now() - T0, time && { n: time.total, agree: time.agree, margin: time.margin, first: time.first, step: time.stepMin, worst: time.worst, origin: time.origin, pitch: time.pitch }) // DEBUG
  if (time === null) return refused('no-time-scale', { price })
  const firstMin = (time.first + time.steps[0]! * time.stepMin) % DAY
  const lastMin = (time.first + time.steps[time.steps.length - 1]! * time.stepMin) % DAY
  const seen = { price, time: { labels: time.agree, stepMin: time.stepMin, fromMin: firstMin, toMin: lastMin } }

  // ---- the plot.
  const rowEdges = timeRowEdges(
    grey,
    { x0: time.labels[0]!.cells[0]!.x0, x1: time.labels[time.labels.length - 1]!.word.x1, y0: time.y0, y1: time.y1, height: time.height },
    lastLabel.bottom + 1
  )
  const plot = { x0: rowEdges.left, y0: rows.y0, x1: 0, y1: rows.closed && rows.y1 <= rowEdges.top ? rows.y1 : rowEdges.top }
  plot.x1 = plotRight(grey, scale, plot.y0, plot.y1)
  if (plot.x1 - plot.x0 < 80 || plot.y1 - plot.y0 < 60 || firstLabel.cy < plot.y0 || lastLabel.cy > plot.y1) return refused('not-sure', seen)

  dbg('t plot', now() - T0) // DEBUG
  // ---- the grid, when shown, says the labels' places to the pixel.
  const band = Math.min(80, Math.floor((plot.x1 - plot.x0) / 4))
  const rowsOfLabels = scale.steps.map(k => scale.origin + k * scale.pitch)
  const hGrid = gridAt(grey, true, rowsOfLabels, plot.x1 - band, plot.x1 - 3) ?? gridAt(grey, true, rowsOfLabels, plot.x0 + 3, plot.x0 + band)
  if (hGrid !== null) {
    const at = hGrid.flatMap((line, i) => (line === null ? [] : [{ line, step: scale.steps[i]! }]))
    const line = refit(at.map(a => a.line), at.map(a => a.step))
    scale = { ...scale, origin: line.origin, pitch: line.pitch }
  }
  let origin = time.origin
  let pitch = time.pitch
  const tall = Math.min(80, Math.floor((plot.y1 - plot.y0) / 4))
  const colsOfLabels = time.steps.map(k => origin + k * pitch)
  const vGrid = gridAt(grey, false, colsOfLabels, plot.y1 - tall, plot.y1 - 3) ?? gridAt(grey, false, colsOfLabels, plot.y0 + 3, plot.y0 + tall)
  if (vGrid !== null) {
    const at = vGrid.flatMap((line, i) => (line === null ? [] : [{ line, step: time.steps[i]! }]))
    ;({ origin, pitch } = refit(at.map(a => a.line), at.map(a => a.step)))
  }

  dbg('t grid', now() - T0) // DEBUG
  // ---- the candles: how long one is, and where exactly their centres stand.
  const pxPerMinute = pitch / time.stepMin
  const profile = columnProfile(grey, plot)
  dbg('t profile', now() - T0) // DEBUG
  // A label always stands under a candle, so the labels' step is a whole number of candles.
  const bar = barMinutes(profile, pxPerMinute, minutes => time.stepMin % minutes === 0, inkProfile(grey, plot))
  dbg('t bar', now() - T0) // DEBUG
  const barMin = bar !== null && BAR_MINUTES.includes(bar.minutes) && time.stepMin % bar.minutes === 0 ? bar.minutes : null
  let spacing = barMin === null ? null : barMin * pxPerMinute
  if (barMin !== null) {
    // The candles say the spacing and their centres more exactly than the labels' text can.
    const exact = candleLattice(profile, profileStart(plot), time.steps.map(k => origin + k * pitch), time.steps, time.stepMin / barMin)
    if (exact !== null) {
      origin = exact.origin
      spacing = exact.spacing
      pitch = (exact.spacing * time.stepMin) / barMin
    }
  }
  const pxPerMin = pitch / time.stepMin
  dbg('plot', plot, 'hGrid', hGrid, 'vGrid', vGrid, 'bar', bar, 'spacing', spacing, 'origin', time.origin, '->', origin, now() - T0) // DEBUG
  // ---- the clock: on the right one the fills sit on candles.
  const day = dayStart(hints.date)
  if (day === null || hints.offsets.length === 0) return refused('not-sure', seen)
  const yOfPrice = (p: Hundredths): number => scale.origin + ((scale.top - p) / scale.step) * scale.pitch
  const inPrice = fills.filter(f => {
    const y = yOfPrice(f.price)
    return y >= plot.y0 && y <= plot.y1
  })
  if (fills.length > 0 && inPrice.length === 0) return refused('prices-do-not-fit', seen)
  const test = candleTest(image, plot, spacing)
  const lastCandle = spacing === null ? plot.x1 : test.lastCandle(origin, spacing) + spacing / 2
  const passesMidnight = time.first + time.steps[time.steps.length - 1]! * time.stepMin >= DAY
  interface Clock {
    offset: number
    /** The moment of lattice step 0. */
    t0: number
    covered: number
    expected: number
    on: number
  }
  const tryClock = (offset: number, dayShift: number): Clock => {
    const t0 = day + (dayShift * DAY + time.first - offset) * MINUTE
    const clock: Clock = { offset, t0, covered: 0, expected: 0, on: 0 }
    for (const fill of inPrice) {
      const t = barMin === null ? fill.t : t0 + Math.floor((fill.t - t0) / (barMin * MINUTE)) * barMin * MINUTE
      const x = origin + ((t - t0) / MINUTE) * pxPerMin
      if (x < plot.x0 || x > plot.x1) continue
      clock.covered++
      // Right of the last candle the chart is empty: a fill there cannot be checked, and is not held against the reading.
      if (x <= lastCandle) clock.expected++
      if (test.on(x, yOfPrice(fill.price))) clock.on++
      else dbg('  off candle', offset, x, yOfPrice(fill.price)) // DEBUG
    }
    return clock
  }
  let clock: Clock | null = null
  // With no fill to say otherwise, a row that passes midnight ends on the date given.
  const shifts = fills.length === 0 ? [passesMidnight ? -1 : 0] : [0, -1, 1]
  for (const offset of hints.offsets) {
    if (!Number.isFinite(offset)) continue
    for (const dayShift of shifts) {
      const tried = tryClock(offset, dayShift)
      dbg('clock', offset, dayShift, tried, 'lastCandle', lastCandle) // DEBUG
      if (clock === null || tried.on > clock.on || (tried.on === clock.on && clock.on === 0 && tried.covered > clock.covered)) clock = tried
    }
    if (fills.length === 0) break
  }
  if (clock === null) return refused('not-sure', seen)
  const counts = { covered: clock.covered, onCandles: clock.on }
  if (fills.length > 0 && clock.covered === 0) return refused('times-do-not-fit', { ...seen, ...counts })

  // ---- how sure. The weakest link counts: labels agreeing, the lead over the next reading, labels on the line, fills on candles.
  const strict = fills.length === 0
  const scaleGrade = (s: { agree: number; total: number; margin: number; worst: number }, tolerance: number): number =>
    Math.min(grade(s.agree / s.total, 0.3, strict ? 0.75 : 0.6, 0.95), grade(s.margin, 0, strict ? 0.12 : 0.06, 0.3), s.worst <= tolerance ? 1 : 0.5)
  const enoughLabels = scale.agree >= (strict ? 5 : 4) && time.agree >= (strict ? 4 : 3)
  const fillGrade = strict ? 1 : clock.on === 0 ? 0 : grade(clock.on / Math.max(1, clock.expected), 0, 0.8, 1)
  const confidence = Math.max(0, Math.min(scaleGrade(scale, 1), scaleGrade(time, 2), fillGrade, enoughLabels ? 1 : 0.5))
  dbg('grades', scaleGrade(scale, 1), scaleGrade(time, 2), fillGrade, now() - T0) // DEBUG
  if (confidence < MIN_CONFIDENCE) return refused('not-sure', { ...seen, ...counts, confidence })

  const k0 = scale.steps[0]!
  const k1 = scale.steps[scale.steps.length - 1]!
  const s0 = time.steps[0]!
  const s1 = time.steps[time.steps.length - 1]!
  const fit: ChartFit = {
    v: 1,
    plot,
    price: { y0: scale.origin + k0 * scale.pitch, p0: valueAt(k0), y1: scale.origin + k1 * scale.pitch, p1: valueAt(k1) },
    time: { x0: origin + s0 * pitch, t0: clock.t0 + s0 * time.stepMin * MINUTE, x1: origin + s1 * pitch, t1: clock.t0 + s1 * time.stepMin * MINUTE },
    barMs: barMin === null ? null : barMin * MINUTE,
    offsetMin: clock.offset,
    by: 'auto'
  }
  return { fit, refusal: null, ...seen, ...counts, confidence }
}

export type { FillPoint }
