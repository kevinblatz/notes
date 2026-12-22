/**
 * The economic calendar (Forex Factory's weekly export): rows in, this week's releases out.
 *
 * The export gives each release a title, the currency it is filed under, a time with its offset,
 * an impact (High, Medium, Low, Holiday) and the forecast and previous figures as loose text. It
 * holds no actual figures, and only the week in progress. Figures are shown as written.
 */
import { ctParts, shiftDay, statedMoment } from './clock'
import { releaseRank } from './results'
import type { EconEvent, Impact } from './types'

const MAX_ROWS = 2000

/** The US releases that most often move the index futures. */
const KEY_TITLES = /\b(fomc|federal funds rate|fed chair|powell|cpi|non-farm|nonfarm|core pce|unemployment rate|gdp|ppi|retail sales|ism (manufacturing|services) pmi|unemployment claims|jolts)\b/i

/** The file's own word for it ("High", "High Impact Expected"); null for one not known here. */
function impactOf(value: unknown): Impact | null {
  const word = typeof value === 'string' ? value.toLowerCase() : ''
  return /\bholiday\b/.test(word) ? 'holiday' : /\bhigh\b/.test(word) ? 'high' : /\bmedium\b/.test(word) ? 'medium' : /\blow\b/.test(word) ? 'low' : null
}

function text(value: unknown, max: number): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/**
 * The releases in a calendar answer, in time order. Rows that cannot be read are skipped. An answer
 * in which no row's impact is a word known here is one that cannot be read, and gives nothing:
 * a week with its red folders gone must not pass for a calm one.
 */
export function parseCalendar(json: unknown): EconEvent[] {
  if (!Array.isArray(json)) return []
  const out: EconEvent[] = []
  const seen = new Set<string>()
  let known = false
  for (const row of json.slice(0, MAX_ROWS)) {
    if (typeof row !== 'object' || row === null) continue
    const fields = row as Record<string, unknown>
    const title = text(fields.title, 160)
    const country = text(fields.country, 8).toUpperCase()
    const at = typeof fields.date === 'string' ? statedMoment(fields.date, 'America/New_York') : Number.NaN
    if (title === '' || !Number.isFinite(at)) continue
    const id = `${at}:${country}:${title}`
    if (seen.has(id)) continue
    seen.add(id)
    const said = impactOf(fields.impact)
    if (said !== null) known = true
    const impact = said ?? 'low'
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
  return known ? out.sort((a, b) => a.at - b.at) : []
}

/**
 * True when a held calendar is the week a day is in. The export holds one week, Sunday to Saturday,
 * and the last one stays on disk: a day outside it has not come in yet, which is not the same as a
 * day with nothing on it.
 */
export function coversDay(events: readonly EconEvent[], day: string): boolean {
  const middle = events[Math.floor(events.length / 2)]
  if (!middle) return false
  const of = ctParts(middle.at)
  const sunday = shiftDay(of.day, -of.weekday)
  return day >= sunday && day <= shiftDay(sunday, 6)
}

/** What is left of a day's US releases that can move the index, those of one minute together: "9:30 AM", its names. `but`: the one already on show. */
export function restOfDay(events: readonly EconEvent[], now: number, but: EconEvent | null): EconEvent[][] {
  const { day } = ctParts(now)
  const minutes: EconEvent[][] = []
  for (const event of events) {
    if (event.country !== 'USD' || (event.impact !== 'high' && event.impact !== 'medium') || event.at <= now || event === but || ctParts(event.at).day !== day) continue
    const last = minutes[minutes.length - 1]
    if (last && last[0]!.at === event.at) last.push(event)
    else minutes.push([event])
  }
  return minutes
}

/** A day's list (Chicago calendar day): every US release, and the high-impact ones of other currencies. */
export function eventsOn(events: readonly EconEvent[], day: string): EconEvent[] {
  return events.filter((event) => (event.country === 'USD' || event.impact === 'high') && ctParts(event.at).day === day)
}

/** A speech, testimony or a press conference: it starts at its minute and has no figure to give. */
export const isSpoken = (event: Pick<EconEvent, 'title'>): boolean => /\b(speaks?|speech|press conference|testif(y|ies)|testimony|remarks)\b/i.test(event.title)

const isRed = (event: EconEvent): boolean => event.country === 'USD' && event.impact === 'high'

/** Of the releases that come out at `at`, the one the index moves on: the first by rank, two alike in the calendar's own order. */
export function leadAt(events: readonly EconEvent[], at: number): EconEvent | null {
  return events.filter((event) => event.at === at).reduce<EconEvent | null>((best, event) => (best === null || releaseRank(event.title) < releaseRank(best.title) ? event : best), null)
}

/** The next high-impact US release at or after `now` (of several in one minute, the one that leads it); null when the week has none left. */
export function nextRed(events: readonly EconEvent[], now: number): EconEvent | null {
  const ahead = events.filter((event) => isRed(event) && event.at >= now)
  return ahead.length > 0 ? leadAt(ahead, ahead[0]!.at) : null
}

/** Every high-impact US release that came out within `withinMs` before `now`, the oldest first. */
export function redOut(events: readonly EconEvent[], now: number, withinMs: number): EconEvent[] {
  return events.filter((event) => isRed(event) && event.at < now && now - event.at <= withinMs)
}

/** The latest high-impact US release that came out within `withinMs` before `now` (of several in one minute, the one that leads it). */
export function justOut(events: readonly EconEvent[], now: number, withinMs: number): EconEvent | null {
  const out = redOut(events, now, withinMs)
  return out.length > 0 ? leadAt(out, out[out.length - 1]!.at) : null
}

/** The high-impact US releases on later days of the week. */
export function redAhead(events: readonly EconEvent[], day: string): EconEvent[] {
  return events.filter((event) => isRed(event) && ctParts(event.at).day > day)
}
