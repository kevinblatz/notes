/**
 * The price scale: a column of short labels, equally spaced, whose values go down by one constant
 * step. A watchlist is also a column of numbers; what tells the scale apart is the arithmetic
 * progression at a constant pixel spacing. A chart with a second pane has two such runs in one
 * column: both are decoded and the caller keeps the one the fills fit into.
 */
import type { Hundredths } from '../types'
import { rank } from './decode'
import type { Label } from './labels'
import { findLattice, refit } from './lattice'
import { MAX_GLYPH_H, MIN_GLYPH_H, type Word } from './scan'

export interface PriceScale {
  /** The labels that agree with the reading, top to bottom, and the lattice step each stands on. */
  labels: Label[]
  steps: number[]
  /** Picture y of lattice step 0 and pixels from one step to the next (fitted over the agreeing labels). */
  origin: number
  pitch: number
  /** The price at step 0 and how much it falls from one label to the next. */
  top: Hundredths
  step: Hundredths
  /** Labels on the lattice, how many of them agree, and the lead over the next best reading. */
  total: number
  agree: number
  margin: number
  /** The worst distance of an agreeing label from the fitted line, in pixels. */
  worst: number
  /** The columns the labels' text covers (inclusive), their digit height and their background. */
  x0: number
  x1: number
  height: number
  bg: number
}

/** The steps a price scale uses: 1, 2, 2.5, 4 and 5 times a power of ten, in hundredths, from 0.01 to 50,000. */
export const PRICE_STEPS: readonly Hundredths[] = (() => {
  const out: number[] = []
  for (let decade = 1; decade <= 1_000_000; decade *= 10) for (const m of [1, 2, 2.5, 4, 5]) if (Number.isInteger(m * decade)) out.push(m * decade)
  return out
})()

interface Format {
  decimals: 0 | 1 | 2
  comma: boolean
}

/** A price as the scale writes it; null when it has more decimals than the scale shows, or is negative. */
export function formatPrice(value: Hundredths, format: Format): string | null {
  if (value < 0) return null
  const unit = format.decimals === 2 ? 1 : format.decimals === 1 ? 10 : 100
  if (value % unit !== 0) return null
  const whole = Math.floor(value / 100)
  let text = String(whole)
  if (format.comma) text = text.replace(/\B(?=(\d{3})+$)/g, ',')
  if (format.decimals > 0) text += '.' + String(value % 100).padStart(2, '0').slice(0, format.decimals)
  return text
}

/**
 * What a label reads as a price, by its build: groups of digits between marks. A last group of
 * one or two digits is the decimals; groups of three before it are thousands. (A mark's own shape
 * is not asked here: at 11 px a comma and a point differ by one pixel. The scoring asks it.)
 */
export function parsePrice(text: string): { value: Hundredths; format: Format } | null {
  // A tick mark beside the label reads as a dash: it is not part of the number.
  const groups = text.replace(/^-+/, '').split(/[.,]/)
  if (groups.some(g => !/^\d+$/.test(g))) return null
  let decimals: 0 | 1 | 2 = 0
  let fraction = 0
  if (groups.length > 1 && groups[groups.length - 1]!.length <= 2) {
    const last = groups.pop()!
    decimals = last.length as 1 | 2
    fraction = Number(last.padEnd(2, '0'))
  }
  const comma = groups.length > 1
  if (comma && (groups[0]!.length > 3 || groups.slice(1).some(g => g.length !== 3))) return null
  const whole = Number(groups.join(''))
  if (!Number.isSafeInteger(whole) || whole > 9_999_999) return null
  return { value: whole * 100 + fraction, format: { decimals, comma } }
}

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1]!

/** Words that could be a scale's label: digit-high, a few glyphs wide. */
export function labelWords(words: readonly Word[]): Word[] {
  return words.filter(w => {
    const h = w.bandBottom - w.bandTop + 1
    const width = w.x1 - w.x0 + 1
    return h >= MIN_GLYPH_H && h <= MAX_GLYPH_H && width >= 1.5 * h && width <= 14 * h
  })
}

/** Groups of at least `min` words whose `key` (an edge or a centre) is the same within a third of their height, and whose heights are alike. */
export function alignedGroups(words: readonly Word[], key: (w: Word) => number, min: number): Word[][] {
  const sorted = [...words].sort((a, b) => key(a) - key(b))
  const out: Word[][] = []
  let reached = -1
  for (let i = 0; i < sorted.length; i++) {
    const seed = sorted[i]!
    const h = seed.bandBottom - seed.bandTop + 1
    const reach = Math.max(2, 0.35 * h)
    const group: Word[] = []
    let j = i
    for (; j < sorted.length && key(sorted[j]!) - key(seed) <= reach; j++) {
      const other = sorted[j]!
      if (Math.abs(other.bandBottom - other.bandTop + 1 - h) <= Math.max(2, 0.4 * h)) group.push(other)
    }
    if (j - 1 > reached && group.length >= min) out.push(group)
    reached = Math.max(reached, j - 1)
  }
  return out
}

/** Labels that are plain text on the column's own background: boxes (last price, alerts, lines) and odd sizes are left out. */
export function plainLabels(labels: Label[]): Label[] {
  if (labels.length === 0) return labels
  const bg = median(labels.map(l => l.bg))
  const height = median(labels.map(l => l.height))
  const lighter = labels.filter(l => l.sign === 1).length * 2 > labels.length ? 1 : -1
  return labels.filter(l => Math.abs(l.bg - bg) <= 12 && l.sign === lighter && Math.abs(l.height - height) <= Math.max(1.5, 0.2 * height))
}

/** How much of a penalty, in glyph scores a label, a reading takes when the chart it describes would not hold the fills. */
const PRIOR = 0.15

/**
 * Decodes one lattice of labels as prices. Candidates come from every label that reads as a
 * number by itself, with every usual step; each is scored on all labels at once.
 */
function decode(labels: Label[], steps: number[], fillPrices: readonly Hundredths[]): Pick<PriceScale, 'top' | 'step' | 'agree' | 'margin'> & { agrees: boolean[] } | null {
  interface Candidate {
    top: Hundredths
    step: Hundredths
    format: Format
  }
  // Steps worth trying: the usual ones that at least one pair of labels, read alone, points to.
  // (Every usual step for every label would only add readings no two labels support.) Each label
  // gives its likeliest few readings: a comma read as a 1 is often the second.
  const reads = labels.map(l => l.texts.map(parsePrice).filter((r): r is NonNullable<typeof r> => r !== null))
  const usual = new Set<Hundredths>()
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      for (const a of reads[i]!) {
        for (const b of reads[j]!) {
          const step = (a.value - b.value) / (steps[j]! - steps[i]!)
          if (PRICE_STEPS.includes(step)) usual.add(step)
        }
      }
    }
  }
  const lastStep = steps[steps.length - 1]!
  const seen = new Set<string>()
  const candidates: Candidate[] = []
  const add = (top: Hundredths, step: Hundredths, format: Format): void => {
    const key = `${top}/${step}/${format.decimals}/${format.comma ? 1 : 0}`
    if (seen.has(key)) return
    seen.add(key)
    candidates.push({ top, step, format })
  }
  const formats: Format[] = []
  for (let i = 0; i < labels.length; i++) {
    for (const read of reads[i]!) {
      // A thousands separator may touch its digit and go unseen (or a speck pass for one): both builds are tried.
      const builds = read.value >= 100_000 ? [read.format, { ...read.format, comma: !read.format.comma }] : [read.format]
      for (const format of builds) {
        if (!formats.some(f => f.decimals === format.decimals && f.comma === format.comma)) formats.push(format)
        for (const step of usual) add(read.value + steps[i]! * step, step, format)
      }
    }
  }
  // And every reading whose range holds the fills: when a digit is misread on every label alike
  // (the same glyphs repeat down a scale), no label offers the right value, but the fills do.
  if (fillPrices.length > 0) {
    const highest = Math.max(...fillPrices)
    const lowest = Math.min(...fillPrices)
    for (const step of usual) {
      const from = Math.ceil((highest - step) / step) * step
      const to = lowest + (lastStep + 1) * step
      if ((to - from) / step > 64) continue
      for (let top = from; top <= to; top += step) for (const format of formats) add(top, step, format)
    }
  }
  const ranked = rank(
    labels,
    candidates,
    c => steps.map(k => formatPrice(c.top - k * c.step, c.format)),
    c => {
      if (fillPrices.length === 0) return 0
      // The pane reaches at most about one step past its outermost labels.
      const high = c.top + c.step
      const low = c.top - (lastStep + 1) * c.step
      const held = fillPrices.filter(p => p >= low && p <= high).length
      return -PRIOR * labels.length * (1 - held / fillPrices.length)
    }
  )
  if (ranked === null) return null
  return { top: ranked.best.top, step: ranked.best.step, agree: ranked.verdict.agree, margin: ranked.margin, agrees: ranked.verdict.agrees }
}

/**
 * Every price scale the picture may hold, best first is NOT decided here: the caller chooses by
 * the fills. `labelOf` reads a word (and remembers it: columns overlap).
 */
export function findPriceScales(words: readonly Word[], labelOf: (word: Word) => Label | null, fillPrices: readonly Hundredths[]): PriceScale[] {
  const candidates = labelWords(words)
  // Labels are set flush left in the scale; a scale on the left of the chart sets them flush right.
  const groups = [...alignedGroups(candidates, w => w.x0, 4), ...alignedGroups(candidates, w => w.x1, 4)]
  const out: PriceScale[] = []
  const done = new Set<string>()
  for (const group of groups) {
    // First the cheap test on the words' rows: equal spacing. Only words on a lattice are read.
    let words = [...group].sort((a, b) => a.bandTop - b.bandTop)
    // One column may hold the scales of several panes: take lattices out of it one after another.
    while (words.length >= 4) {
      // A word's rows are rough (a comma that touches its digit hangs below them): a third of the height of slack.
      const h = words[0]!.bandBottom - words[0]!.bandTop + 1
      const rough = findLattice(words.map(w => (w.bandTop + w.bandBottom + 1) / 2), 1.3 * h, Math.max(2, 0.35 * h), 4)
      if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('group', words.length, words.map(w => `${w.x0}-${w.x1}@${w.bandTop}-${w.bandBottom}`).join(' '), rough && rough.members.length) // DEBUG
      if (rough === null) break
      const onLattice = rough.members.map(m => words[m]!)
      words = words.filter(w => !onLattice.includes(w))
      const plain = plainLabels(onLattice.map(labelOf).filter((l): l is Label => l !== null)).sort((a, b) => a.cy - b.cy)
      if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('read', onLattice.map(labelOf).map(l => l && `${l.text}/${l.bg}/${l.sign}/${l.height}/${l.spans.length}/${l.cells.map(c => c.x1 - c.x0 + 1).join(',')}`).join(' '), plain.length) // DEBUG
      if (plain.length < 4) continue
      const height = median(plain.map(l => l.height))
      const lattice = findLattice(plain.map(l => l.cy), 1.3 * height, 1.5, 4)
      if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('lattice', plain.map(l => l.cy), lattice) // DEBUG
      if (lattice === null) continue
      const members = lattice.members.map(m => plain[m]!)
      const key = members.map(l => `${l.word.x0},${l.word.y0}`).join(';')
      if (done.has(key)) continue
      done.add(key)
      const read = decode(members, lattice.steps, fillPrices)
      if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('decode', lattice.steps, read) // DEBUG
      if (read === null || read.agree < 4) continue
      const labels = members.filter((_, i) => read.agrees[i])
      const steps = lattice.steps.filter((_, i) => read.agrees[i])
      const line = refit(labels.map(l => l.cy), steps)
      out.push({
        labels,
        steps,
        origin: line.origin,
        pitch: line.pitch,
        top: read.top,
        step: read.step,
        total: members.length,
        agree: read.agree,
        margin: read.margin,
        worst: line.worst,
        x0: Math.min(...labels.map(l => l.cells[0]!.x0)),
        x1: Math.max(...labels.map(l => l.cells[l.cells.length - 1]!.x1)),
        height: median(labels.map(l => l.height)),
        bg: median(labels.map(l => l.bg))
      })
    }
  }
  return out
}
