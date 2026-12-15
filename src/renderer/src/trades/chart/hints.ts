/**
 * The pure part of reading a day's chart: the hints the reader gets (the day's fills and the
 * clocks the chart may be on), the key a refusal is remembered under, a picture's fit put on the
 * day's data, and the calm line for each refusal.
 */
import type { ChartFit, ChartHints, ChartReading, ChartRefusal } from '@shared/trades/chart'
import { momentsOf } from '@shared/trades/import/entry'
import { inNoFigure } from '@shared/trades/math'
import { computerZone, momentOf, zoneOffsetMinutes } from '@shared/trades/time'
import type { DayKey, EntryData } from '@shared/trades/types'

const CHICAGO = 'America/Chicago'
const NEW_YORK = 'America/New_York'

/** Noon of a day on the journal's clock, as a moment: the clocks are asked what they were then. */
function noonOf(day: DayKey, zone: string): number {
  const at = momentOf(day, 12 * 60, zone)
  return Number.isFinite(at) ? at : Date.parse(`${day}T12:00:00Z`)
}

/** The clocks a chart of this day may be on, most likely first, without repeats. */
export function offsetsFor(day: DayKey, journalZone: string, remembered: readonly number[]): number[] {
  const at = noonOf(day, journalZone)
  const zones = [journalZone, computerZone(), CHICAGO, NEW_YORK]
  const out: number[] = []
  const add = (offset: number | null): void => {
    if (offset !== null && Number.isFinite(offset) && !out.includes(offset)) out.push(offset)
  }
  for (const offset of remembered) add(offset)
  for (const zone of zones) {
    if (!zone) continue
    try {
      add(zoneOffsetMinutes(at, zone))
    } catch {
      // A zone this runtime does not know adds nothing.
    }
  }
  add(0)
  return out
}

/** Every fill of the day's trades (the In and the Out, each with its moment), for the reader to check its scales against. */
export function fillsOf(trades: readonly { data: EntryData }[], zone: string): ChartHints['fills'] {
  const fills: Array<{ t: number; price: number }> = []
  for (const { data } of trades) {
    // His words are not a fill: a trade no file brought (typed, or told to Q) has none to check a scale against.
    if (data.kind !== 'trade' || inNoFigure(data)) continue
    const moments = momentsOf(data, zone)
    if (!moments) continue
    if (data.entryPrice !== null) fills.push({ t: moments.tIn, price: data.entryPrice })
    if (data.exitPrice !== null && moments.tOut !== null) fills.push({ t: moments.tOut, price: data.exitPrice })
  }
  return fills.sort((a, b) => a.t - b.t || a.price - b.price)
}

/** The day's fills as a short key: a refusal holds for the fills it was read with. */
export function fingerprint(hints: Pick<ChartHints, 'fills' | 'date'>): string {
  let hash = 5381
  const text = `${hints.date}|${hints.fills.map((fill) => `${fill.t}:${fill.price}`).join(',')}`
  for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0
  return hash.toString(36)
}

/** The day's data with one picture's fit set (or taken off with null). The same object when nothing changes. */
export function withFit(data: EntryData, shotId: string, fit: ChartFit | null): EntryData {
  let changed = false
  const shots = data.shots.map((shot) => {
    if (shot.id !== shotId) return shot
    if (fit === null && !shot.chart) return shot
    changed = true
    if (fit === null) {
      const { chart: _gone, ...rest } = shot
      return rest
    }
    return { ...shot, chart: fit }
  })
  return changed ? { ...data, shots } : data
}

// ---------------------------------------------------------------- his words

const grouped = (value: number): string => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ',')

/** One calm line for a refusal, in his words. */
export function refusalWords(refusal: ChartRefusal, reading?: Pick<ChartReading, 'price'> | null): string {
  switch (refusal) {
    case 'no-price-scale':
      return 'I could not find this chart’s price scale. Keep the prices on the right in the picture.'
    case 'no-time-scale':
      return 'I could not find this chart’s time scale. Keep the times along the bottom in the picture.'
    case 'prices-do-not-fit':
      return reading?.price
        ? `Your trades are not on this chart: its prices run from ${grouped(reading.price.low / 100)} to ${grouped(reading.price.high / 100)}.`
        : 'Your trades’ prices are not on this chart.'
    case 'times-do-not-fit':
      return 'Your trades’ times are not on this chart. Is it from another day?'
    case 'not-sure':
      return 'I could not read this chart’s scales for sure, so I did not draw on it.'
  }
}
