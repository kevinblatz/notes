/**
 * The time scale: a row of labels under the plot, equally spaced, each a time of day ("08:30 AM",
 * "8:30 AM", "08:30", "8:30", bold on the hour). Where a day begins a day number stands instead,
 * and a highlighted crosshair label may sit in the row: what is not a time of day is ignored.
 * The row is decoded as a whole like the price scale: a first time and a step in minutes.
 */
import { rank } from './decode'
import type { Label } from './labels'
import { findLattice, refit } from './lattice'
import { alignedGroups, labelWords, plainLabels } from './price'
import type { Word } from './scan'

export interface TimeScale {
  /** The labels that agree, left to right, and the lattice step each stands on. */
  labels: Label[]
  steps: number[]
  /** Picture x of lattice step 0 and pixels from one step to the next. */
  origin: number
  pitch: number
  /** Minutes after midnight at step 0, and minutes from one label to the next. Later steps may pass midnight. */
  first: number
  stepMin: number
  total: number
  agree: number
  margin: number
  worst: number
  /** The rows of the labels' text (inclusive). */
  y0: number
  y1: number
  height: number
}

export const TIME_STEPS: readonly number[] = [1, 2, 3, 5, 10, 15, 30, 45, 60, 120, 180, 240, 360, 720]
const DAY = 1440

interface Format {
  /** "08:30" rather than "8:30". */
  padded: boolean
  /** "AM" / "PM" after it. */
  twelve: boolean
}

/** A time of day as the scale writes it (without the space: glyphs only). */
export function formatTime(minutes: number, format: Format): string {
  const h = Math.floor(minutes / 60)
  const shown = format.twelve ? h % 12 || 12 : h
  const text = (format.padded ? String(shown).padStart(2, '0') : String(shown)) + ':' + String(minutes % 60).padStart(2, '0')
  return format.twelve ? text + (h < 12 ? 'AM' : 'PM') : text
}

/** What a label reads as a time of day. */
export function parseTime(text: string): { minutes: number; twelve: boolean; padded: boolean | null } | null {
  const match = /^(\d{1,2}):(\d{2})(AM|PM)?$/.exec(text)
  if (!match) return null
  let h = Number(match[1])
  const m = Number(match[2])
  const twelve = match[3] !== undefined
  if (m > 59 || h > 23 || (twelve && (h < 1 || h > 12))) return null
  if (twelve) h = (h % 12) + (match[3] === 'PM' ? 12 : 0)
  // Only an hour under ten shows whether hours are padded.
  return { minutes: h * 60 + m, twelve, padded: match[1]!.length === 2 ? (Number(match[1]) < 10 ? true : null) : false }
}

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1]!

/**
 * The time scale under row `below`, or null. Rows of words are tried from the top down; the first
 * that decodes as times of day at one step wins.
 */
export function findTimeScale(words: readonly Word[], labelOf: (word: Word) => Label | null, below: number, right: number): TimeScale | null {
  const candidates = labelWords(words).filter(w => w.bandTop > below && w.x0 < right)
  const rows = alignedGroups(candidates, w => (w.bandTop + w.bandBottom) / 2, 3).sort((a, b) => a[0]!.bandTop - b[0]!.bandTop)
  let best: TimeScale | null = null
  for (const row of rows) {
    // First the cheap test on the words: equal spacing along the row. Only those are read.
    const sorted = [...row].sort((a, b) => a.x0 - b.x0)
    // A label is centred by its glyphs' advance, its ink is not: a 1 is narrow, so "10:00" sits a
    // few pixels off "09:00" (a quarter of the text's height on a big screen).
    const h = sorted[0]!.bandBottom - sorted[0]!.bandTop + 1
    const rough = findLattice(sorted.map(w => (w.x0 + w.x1 + 1) / 2), 3 * h, Math.max(4, 0.3 * h), 3)
    if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('time words', sorted.map(w => `${w.x0}-${w.x1}@${w.bandTop}-${w.bandBottom}`).join(' '), rough?.members) // DEBUG
    if (rough === null) continue
    const all = plainLabels(rough.members.map(m => labelOf(sorted[m]!)).filter((l): l is Label => l !== null)).sort((a, b) => a.cx - b.cx)
    if (all.length < 3) continue
    const height = median(all.map(l => l.height))
    // A label's centre is known less exactly than a price label's row: glyphs have uneven sides.
    const lattice = findLattice(all.map(l => l.cx), 3 * height, Math.max(2.5, 0.25 * height), 3)
    if (lattice === null) continue
    const members = lattice.members.map(m => all[m]!)
    const { steps } = lattice

    interface Candidate {
      first: number
      stepMin: number
      format: Format
    }
    // Steps worth trying: those that at least one pair of labels, read alone, points to (each label
    // offers its likeliest few readings).
    const reads = members.map(l => l.texts.map(parseTime).filter((r): r is NonNullable<typeof r> => r !== null))
    if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('time row', members.map(l => l.word.x0 + ',' + l.word.y0 + ':' + l.texts.join('|')).join('  ')) // DEBUG
    const usual = new Set<number>()
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        for (const a of reads[i]!) {
          for (const b of reads[j]!) {
            const gap = (((b.minutes - a.minutes) % DAY) + DAY) % DAY
            for (const stepMin of TIME_STEPS) if ((stepMin * (steps[j]! - steps[i]!)) % DAY === gap) usual.add(stepMin)
          }
        }
      }
    }
    const seen = new Set<string>()
    const list: Candidate[] = []
    for (let i = 0; i < members.length; i++) {
      for (const read of reads[i]!) {
        for (const stepMin of usual) {
          const first = (((read.minutes - steps[i]! * stepMin) % DAY) + DAY) % DAY
          for (const padded of read.padded === null ? [true, false] : [read.padded]) {
            const key = `${first}/${stepMin}/${padded ? 1 : 0}/${read.twelve ? 1 : 0}`
            if (seen.has(key)) continue
            seen.add(key)
            list.push({ first, stepMin, format: { padded, twelve: read.twelve } })
          }
        }
      }
    }
    const ranked = rank(
      members,
      list,
      c =>
        steps.map(k => {
          const minutes = (c.first + k * c.stepMin) % DAY
          // Where a day begins the scale shows the day, not 00:00: nothing is predicted there.
          return minutes === 0 ? null : formatTime(minutes, c.format)
        }),
      () => 0
    )
    if ((globalThis as { __chartDebug?: boolean }).__chartDebug) console.log('time ranked', list.length, ranked && ranked.best, ranked && ranked.verdict) // DEBUG
    if (ranked === null || ranked.verdict.agree < 3) continue
    const labels = members.filter((_, i) => ranked.verdict.agrees[i])
    const kept = steps.filter((_, i) => ranked.verdict.agrees[i])
    const line = refit(labels.map(l => l.cx), kept)
    const scale: TimeScale = {
      labels,
      steps: kept,
      origin: line.origin,
      pitch: line.pitch,
      first: ranked.best.first,
      stepMin: ranked.best.stepMin,
      total: ranked.verdict.counted,
      agree: ranked.verdict.agree,
      margin: ranked.margin,
      worst: line.worst,
      y0: Math.min(...labels.map(l => l.top)),
      y1: Math.max(...labels.map(l => l.bottom)),
      height
    }
    if (best === null || scale.agree > best.agree) best = scale
    // The first row under the plot that reads as times is the scale; rows further down are toolbars.
    if (scale.agree >= 3) break
  }
  return best
}
