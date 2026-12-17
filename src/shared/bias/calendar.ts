/**
 * The economic calendar (Forex Factory's weekly export): rows in, this week's releases out.
 *
 * The export gives each release a title, the currency it is filed under, a time with its offset,
 * an impact (High, Medium, Low, Holiday) and the forecast and previous figures as loose text. It
 * holds no actual figures, and only the week in progress. Figures are shown as written.
 */
import { ctParts } from './clock'
import type { EconEvent, Impact } from './types'

const MAX_ROWS = 2000

/** The US releases that most often move the index futures. */
const KEY_TITLES = /\b(fomc|federal funds rate|fed chair|powell|cpi|non-farm|nonfarm|core pce|unemployment rate|gdp|ppi|retail sales|ism (manufacturing|services) pmi|unemployment claims|jolts)\b/i

function impactOf(value: unknown): Impact {
  const word = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return word === 'high' || word === 'medium' || word === 'holiday' ? word : 'low'
}

function text(value: unknown, max: number): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/** The releases in a calendar answer, in time order. Rows that cannot be read are skipped. */
export function parseCalendar(json: unknown): EconEvent[] {
  if (!Array.isArray(json)) return []
  const out: EconEvent[] = []
  const seen = new Set<string>()
  for (const row of json.slice(0, MAX_ROWS)) {
    if (typeof row !== 'object' || row === null) continue
    const fields = row as Record<string, unknown>
    const title = text(fields.title, 160)
    const country = text(fields.country, 8).toUpperCase()
    const at = typeof fields.date === 'string' ? Date.parse(fields.date) : Number.NaN
    if (title === '' || !Number.isFinite(at)) continue
    const id = `${at}:${country}:${title}`
    if (seen.has(id)) continue
    seen.add(id)
    const impact = impactOf(fields.impact)
    out.push({
      id,
      title,
      country,
      at,
      impact,
      forecast: text(fields.forecast, 40),
      previous: text(fields.previous, 40),
      key: country === 'USD' && impact !== 'holiday' && KEY_TITLES.test(title)
    })
  }
  return out.sort((a, b) => a.at - b.at)
}

/** A day's list (Chicago calendar day): every US release, and the high-impact ones of other currencies. */
export function eventsOn(events: readonly EconEvent[], day: string): EconEvent[] {
  return events.filter((event) => (event.country === 'USD' || event.impact === 'high') && ctParts(event.at).day === day)
}

const isRed = (event: EconEvent): boolean => event.country === 'USD' && event.impact === 'high'

/** The next high-impact US release at or after `now`; null when the week has none left. */
export function nextRed(events: readonly EconEvent[], now: number): EconEvent | null {
  return events.find((event) => isRed(event) && event.at >= now) ?? null
}

/** Every high-impact US release that came out within `withinMs` before `now`, the oldest first. */
export function redOut(events: readonly EconEvent[], now: number, withinMs: number): EconEvent[] {
  return events.filter((event) => isRed(event) && event.at < now && now - event.at <= withinMs)
}

/** The latest high-impact US release that came out within `withinMs` before `now`. */
export function justOut(events: readonly EconEvent[], now: number, withinMs: number): EconEvent | null {
  let found: EconEvent | null = null
  for (const event of events) if (isRed(event) && event.at < now && now - event.at <= withinMs) found = event
  return found
}

/** The high-impact US releases on later days of the week. */
export function redAhead(events: readonly EconEvent[], day: string): EconEvent[] {
  return events.filter((event) => isRed(event) && ctParts(event.at).day > day)
}
