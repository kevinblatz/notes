/**
 * A release on the calendar and the figure a wire carried for it. The calendar holds no results
 * ("Core PCE Price Index m/m", forecast 0.2%), and the wire writes them under its own names ("US
 * Core PCE Price Index MoM Actual 0.4%"): here the two are matched, and a release that comes out
 * in the same minute as others is given its place among them.
 *
 * A match needs the same subject, the same "core" and the same period (month, quarter, year). A
 * release whose name is not known here, or that two different figures would fit, gets none: an
 * empty place on the page is right, a wrong number is not.
 */
import { MINUTE_MS } from './clock'
import type { EconEvent, ReleaseFigure } from './types'

interface Subject {
  key: string
  /** The calendar's name for it and the wires' names. */
  name: RegExp
  /** Lines that name it and are a different number. */
  not?: RegExp
}

/**
 * The US releases, in the order that says which of several out in the same minute is the one the
 * index moves on: the Fed's decision, CPI, the jobs report, PCE, PPI, retail sales, GDP, then the
 * surveys and the weekly numbers.
 */
const SUBJECTS: readonly Subject[] = [
  { key: 'fed', name: /\bfederal funds rate\b|\b(interest )?rate decision\b/i },
  { key: 'cpi', name: /\bcpi\b|\bconsumer price index\b/i, not: /\b(index nsa|real)\b/i },
  { key: 'payrolls', name: /\bnon-?farm (employment change|payrolls?)\b/i, not: /\b(adp|private|manufacturing|government|revisions?|benchmark)\b/i },
  { key: 'jobless rate', name: /\bunemployment rate\b/i, not: /\bu-?6\b/i },
  { key: 'earnings', name: /\baverage (hourly )?earnings\b/i, not: /\breal\b/i },
  { key: 'pce', name: /\bpce\b/i, not: /\breal\b|\bsupercore\b/i },
  { key: 'ppi', name: /\bppi\b|\bproducer price index\b/i, not: /\bex food.*trade\b/i },
  { key: 'retail', name: /\bretail sales\b/i, not: /\b(control|gas|real|redbook)\b/i },
  { key: 'gdp', name: /\bgdp\b/i, not: /\b(price|deflator|sales|consumer|spending|gdpnow|nowcast)\b/i },
  { key: 'ism services', name: /\bism (services|non-manufacturing) (pmi|index)\b/i },
  { key: 'ism manufacturing', name: /\bism manufacturing (pmi|index)\b/i },
  { key: 'jolts', name: /\bjolts\b/i, not: /\b(quits?|hires|layoffs)\b/i },
  { key: 'adp', name: /\badp\b/i, not: /\bweekly\b/i },
  { key: 'eci', name: /\bemployment cost index\b/i, not: /\b(wages|benefits)\b/i },
  { key: 'confidence', name: /\b(cb|conference board) consumer confidence\b|^(us )?consumer confidence\b/i },
  { key: 'sentiment', name: /\b(uom|michigan)\b.*\bsentiment\b/i },
  { key: 'claims', name: /\bunemployment claims\b|\binitial (jobless )?claims\b/i, not: /\baverage\b/i },
  { key: 'gdp price', name: /\bgdp (price index|deflator)\b/i },
  { key: 'durable', name: /\bdurable goods\b/i, not: /\b(defen[cs]e|shipments|inventories|capital)\b/i },
  { key: 'income', name: /\bpersonal income\b/i },
  { key: 'spending', name: /\bpersonal (spending|consumption)\b/i, not: /\b(real|pce)\b/i },
  { key: 'pmi services', name: /\bservices pmi\b/i, not: /\bism\b/i },
  { key: 'pmi manufacturing', name: /\bmanufacturing pmi\b/i, not: /\bism\b/i },
  { key: 'philly', name: /\b(philly|philadelphia) fed\b.*\b(index|survey)\b/i, not: /\b(prices|employment|orders|non-?manufacturing|capex|conditions)\b/i },
  { key: 'empire', name: /\bempire state\b/i, not: /\b(prices|employment|orders)\b/i },
  { key: 'new homes', name: /\bnew home sales\b/i },
  { key: 'existing homes', name: /\bexisting home sales\b/i },
  { key: 'pending homes', name: /\bpending home sales\b/i },
  { key: 'starts', name: /\bhousing starts\b/i },
  { key: 'permits', name: /\bbuilding permits\b/i },
  { key: 'factory', name: /\bfactory orders\b/i },
  { key: 'trade', name: /\btrade balance\b/i },
  { key: 'crude', name: /\bcrude oil inventories\b|\beia crude( oil)? (stocks?|stockpiles?|inventor(y|ies))\b/i, not: /\b(cushing|api)\b/i },
  { key: 'gas', name: /\bnatural gas (storage|stocks?)\b/i }
]

/** Less food and energy, cars or transport: the wires name what is left out, the calendar says "core". */
const CORE = /\bcore\b|\bex[-. ]*(autos?|transport(ation)?|food)\b/i

function periodOf(name: string): 'month' | 'quarter' | 'year' | null {
  if (/\bm\/m\b|\bmom\b/i.test(name)) return 'month'
  if (/\bq\/q\b|\bqoq\b/i.test(name)) return 'quarter'
  if (/\by\/y\b|\byoy\b/i.test(name)) return 'year'
  return null
}

const placeOf = (name: string): number => {
  const found = SUBJECTS.findIndex((subject) => subject.name.test(name) && !subject.not?.test(name))
  return found < 0 ? SUBJECTS.length : found
}

/** Where a release stands among those of its minute: the smaller first. The same for the calendar's name and a wire's. */
export const releaseRank = placeOf

/** A wire is seconds behind a release; some of the smaller ones are a few minutes late. */
const FIGURE_WITHIN_MS = 20 * MINUTE_MS

/**
 * The figure that is this release's result, out of those a wire carried; null when none is, or
 * when two different ones would do.
 */
export function figureOf(event: Pick<EconEvent, 'title' | 'country' | 'at' | 'forecast'>, figures: readonly ReleaseFigure[]): ReleaseFigure | null {
  if (event.country !== 'USD') return null
  const place = placeOf(event.title)
  if (place === SUBJECTS.length) return null
  const core = CORE.test(event.title)
  const period = periodOf(event.title)
  // Of one name the newest: a line sent again with another number corrects the first.
  const latest = new Map<string, ReleaseFigure>()
  const fitting = figures.filter((figure) => {
    if (figure.actual === '' || figure.at < event.at - MINUTE_MS || figure.at > event.at + FIGURE_WITHIN_MS) return false
    if (placeOf(figure.name) !== place || CORE.test(figure.name) !== core) return false
    const given = periodOf(figure.name)
    return given === period || given === null || period === null
  })
  for (const figure of fitting) {
    const before = latest.get(figure.name.toLowerCase())
    if (!before || figure.at >= before.at) latest.set(figure.name.toLowerCase(), figure)
  }
  let fits = [...latest.values()]
  // Told apart by the period where only one gives it, then by the forecast both were measured against.
  const narrow = (test: (figure: ReleaseFigure) => boolean): void => {
    const kept = fits.filter(test)
    if (kept.length > 0) fits = kept
  }
  narrow((figure) => periodOf(figure.name) === period)
  if (new Set(fits.map((figure) => figure.actual)).size > 1 && event.forecast !== '') {
    const forecast = event.forecast.replace(/^-/, '−')
    narrow((figure) => figure.forecast === forecast)
  }
  return new Set(fits.map((figure) => figure.actual)).size === 1 ? fits[0]! : null
}

/** What came out for a release, kept beside the calendar for as long as the week is held. */
export interface Result {
  actual: string
  revised: string
}

/** The results the wires carried for the releases of a calendar, by the release's id. */
export function resultsFor(events: readonly EconEvent[], figures: readonly ReleaseFigure[]): Record<string, Result> {
  const found: Record<string, Result> = {}
  if (figures.length === 0) return found
  for (const event of events) {
    const figure = figureOf(event, figures)
    if (figure) found[event.id] = { actual: figure.actual, revised: figure.revised }
  }
  return found
}
