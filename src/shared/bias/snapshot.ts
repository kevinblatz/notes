/**
 * One snapshot for the window from everything the main process holds: the levels and candles of
 * the contract on the map, the tiles, the calendar, the ranked headlines, the lean and the notes.
 * Pure: the same things held at the same moment give the same snapshot.
 */
import { agencyLines } from './agencies'
import { coversDay, isSpoken, leadAt, redOut } from './calendar'
import { ctParts, MINUTE_MS } from './clock'
import { dateNotes, marketOpen } from './dates'
import { leanOf } from './lean'
import { sessionLevels, widen } from './levels'
import { parseFigure, readHeadlines, releaseFigures, STORY_REACH_MS, usFigures, type FeedInput, type FeedItem, type PassedRelease, type StoryNames } from './news'
import { quoteOf } from './quotes'
import { chartRead, type ReadSeries } from './read'
import { figureOf, resultsFor, type Result } from './results'
import { FEEDS, TILES, tileDef } from './sources'
import type { Bar, BiasSnapshot, ChartRead, EconEvent, Headline, MapSymbol, Quote, ReleaseFigure, Silence, SourceStatus, TileKey } from './types'

export interface Held<T> {
  value: T | null
  /** When it last answered. */
  at: number | null
  /** Why the last try failed; null when it worked or was never tried. */
  error: string | null
  /** When the present run of failed tries began. */
  since?: number
}

export interface HeldBars extends Held<Bar[]> {
  standIn: string | null
}

export interface BiasState {
  calendar: Held<EconEvent[]>
  feeds: Record<string, Held<FeedItem[]>>
  /** One-minute bars of the contract on the map. */
  minute: Partial<Record<MapSymbol, HeldBars>>
  /** Five-minute bars of each tile. */
  tiles: Partial<Record<TileKey, HeldBars>>
  /** A month of hourly bars of each index contract, for the chart's read. */
  hourly: Partial<Record<MapSymbol, HeldBars>>
  /** What came out for the week's releases, by the release's id: kept after the wire's line has gone. */
  results: Record<string, Result>
  /** What the publishing offices' own pages gave for a release the wire did not carry. */
  agencies: ReleaseFigure[]
  /** Set while nothing at all answers: since when, and when anything last did (null when nothing ever has). */
  down: { since: number; answeredAt: number | null } | null
  /** The names the stories go by, from one reading to the next. */
  names: StoryNames
}

export function emptyState(): BiasState {
  return {
    calendar: { value: null, at: null, error: null },
    feeds: {},
    minute: {},
    tiles: {},
    hourly: {},
    results: {},
    agencies: [],
    down: null,
    names: new Map()
  }
}

/**
 * The last read made and what it was made from. The snapshot is asked for every few seconds and
 * the bars change once a minute: the same bars give the same read, so it is not worked out again.
 */
let readBefore: { from: readonly unknown[]; read: ChartRead | null } | null = null

function readOnce(chart: ReadSeries, other: ReadSeries | null, now: number): ChartRead | null {
  // The day it is read on is in its words ("Fri 3:59 PM"): a new day is a new read.
  const from: readonly unknown[] = [ctParts(now).day, chart.symbol, chart.bars, chart.hourly, chart.changePct, other?.bars, other?.hourly, other?.minutes, other?.changePct]
  if (readBefore && readBefore.from.length === from.length && readBefore.from.every((value, index) => value === from[index])) return readBefore.read
  const read = chartRead({ chart, other, now })
  readBefore = { from, read }
  return read
}

const MAX_CANDLES = 640
/** The map starts with the session that made the previous day's high and low, whatever day that was; where there is none, this far before the latest bar. */
const MAP_REACH_MS = 36 * 3_600_000

const newest = (values: Array<number | null | undefined>): number | null => {
  let found: number | null = null
  for (const value of values) if (typeof value === 'number' && (found === null || value > found)) found = value
  return found
}

/** How long a red-folder release counts as just out. */
export const OUT_FOR_MS = 45 * MINUTE_MS
/** A wire carries a release's figures within seconds; a few minutes covers a slow one and a clock that is off. */
const FIGURES_FOR_MS = 5 * MINUTE_MS
const TOP_COUNT = 5
/** A source is said to be silent once it has been for this long: a try that fails now and then is not worth words. */
const SILENT_FOR_MS = 10 * MINUTE_MS
/** The calendar hardly changes within the day: one that is some hours old is still today's. */
const CALENDAR_SILENT_MS = 3 * 60 * MINUTE_MS
/** How many stories the list holds: of any one section at most `EACH_COUNT`, so a busy one does not push a quiet one off. */
const LATEST_COUNT = 520
const EACH_COUNT = 160

/**
 * By the words of a release's title on the calendar: what the headline carrying its result talks
 * about and, where that is wider than the release itself, what a story names when it is the
 * release it waits for ("the jobs report", not any story with "jobs" in it).
 */
const RESULT_WORDS: ReadonlyArray<readonly [release: RegExp, headline: RegExp, named?: RegExp]> = [
  [/fomc|federal funds|fed chair|powell/i, /\b(fed|fomc|powell|rates?)\b/i, /\b(fed|fomc|powell|rates? (decision|call|verdict))\b/i],
  [/cpi|consumer price/i, /\b(cpi|consumer prices?|inflation)\b/i, /\b(cpi|consumer prices?|inflation (report|data|reading|print|numbers?|figures?|gauge|test))\b/i],
  [/ppi|producer price/i, /\b(ppi|producer prices?)\b/i],
  [/\bpce\b/i, /\bpce\b/i],
  // ADP's count comes two days before the jobs report and is its own release: a story waiting for Friday is not made old by it.
  [/\badp\b/i, /\b(adp|private(-sector| sector)? (payrolls?|employment|employers|jobs|hiring))\b/i],
  [
    /non-?farm|employment change|unemployment rate|average hourly/i,
    /\b(payrolls?|nfp|jobs|unemployment rate)\b/i,
    /\b(payrolls?|nfp|jobs (report|data|numbers?|figures?|day)|employment report|unemployment rate)\b/i
  ],
  [/unemployment claims|jobless/i, /\b(jobless|claims)\b/i, /\b(jobless|(unemployment|initial|weekly) claims)\b/i],
  [/jolts/i, /\b(jolts|job openings)\b/i],
  [/\bgdp\b/i, /\bgdp\b/i],
  [/retail sales/i, /\bretail sales\b/i],
  [/\bism\b/i, /\bism\b/i],
  [/\bpmi\b/i, /\bpmi\b/i],
  [/consumer (confidence|sentiment)|uom/i, /\b(consumer (confidence|sentiment)|michigan|uom)\b/i],
  [/crude oil inventories/i, /\b(crude|eia|inventor(y|ies))\b/i, /\b(eia|inventor(y|ies)|stockpiles?)\b/i]
]

const wordsOf = (event: EconEvent): (typeof RESULT_WORDS)[number] | undefined => RESULT_WORDS.find(([release]) => release.test(event.title))

/** The words a headline about this release would use; null for a release this list does not know. */
const aboutOf = (event: EconEvent): RegExp | null => wordsOf(event)?.[1] ?? null

/** The words of a story that names this release as the thing it waits for; null for a release this list does not know. */
const namedOf = (event: EconEvent): RegExp | null => wordsOf(event)?.[2] ?? aboutOf(event)

/** The releases already out that a story still listed could have been a preview of. */
export function passedOf(events: readonly EconEvent[], now: number): PassedRelease[] {
  const passed: PassedRelease[] = []
  for (const event of redOut(events, now, STORY_REACH_MS)) {
    // Nothing comes out at the minute a speech starts, so nothing written before it is made old by it.
    const about = isSpoken(event) ? null : namedOf(event)
    if (about) passed.push({ at: event.at, about })
  }
  return passed
}

/**
 * The release that leads the page as just out: the latest one inside its three quarters of an
 * hour, and of several that come out in the same minute the one the index moves on (CPI before
 * the weekly claims, payrolls before the unemployment rate). A press conference or a speech does
 * not push out a release with a result that is still inside its own time, so the decision and
 * its figures stay up while the chair starts to speak.
 */
export function leadingRelease(events: readonly EconEvent[], now: number): EconEvent | null {
  const recent = redOut(events, now, OUT_FOR_MS)
  const withResult = recent.filter((event) => !isSpoken(event))
  const from = withResult.length > 0 ? withResult : recent
  return from.length > 0 ? leadAt(from, from[from.length - 1]!.at) : null
}

/**
 * The headline that carries a release's result: about the same thing as the release, and not
 * older than the release itself (a minute's grace for clocks). The strongest one; null when none
 * has come in yet.
 */
export function resultOf(event: EconEvent, headlines: readonly Headline[]): Headline | null {
  if (isSpoken(event)) return lastWordsOf(event, headlines)
  const about = aboutOf(event)
  if (!about) return null
  let best: Headline | null = null
  for (const headline of headlines) {
    // A wire's line of bare figures is shown as figures (see `releaseFigures`), not as the headline.
    if (headline.toldAt < event.at - MINUTE_MS || !about.test(headline.title) || parseFigure(headline.title)) continue
    if (!best || headline.score > best.score) best = headline
  }
  return best
}

/** Who is speaking, as headlines name them; null when the calendar's title does not say. */
function speakerOf(event: EconEvent): string | null {
  if (/\bpress conference\b/i.test(event.title)) return 'fed chair(?:man|woman)?|chair(?:man|woman)? \\w+|powell|warsh'
  return /\b([A-Z][\p{L}'’-]+) (?:speaks?|speech|testif(?:y|ies)|testimony|remarks)\b/iu.exec(event.title)?.[1] ?? null
}

/**
 * While somebody speaks there is no result to wait for: the newest line of what they said, and
 * where no line quotes them ("Name: ...", "Name says ...") the newest that names them.
 */
function lastWordsOf(event: EconEvent, headlines: readonly Headline[]): Headline | null {
  const name = speakerOf(event)
  if (name === null) return null
  const named = new RegExp(`\\b(?:${name})\\b`, 'i')
  const quoted = new RegExp(`\\b(?:${name})(?: on [^:]{1,40})?(?::| (?:says?|said|tells|warns|sees|repeats)\\b)`, 'i')
  let best: Headline | null = null
  let bestQuotes = false
  for (const headline of headlines) {
    if (headline.toldAt < event.at || !named.test(headline.title)) continue
    const quotes = quoted.test(headline.title)
    if (!best || (quotes && !bestQuotes) || (quotes === bestQuotes && headline.toldAt > best.toldAt)) {
      best = headline
      bestQuotes = quotes
    }
  }
  return best
}

const NO_BARS: readonly Bar[] = []

/** The figures under a release: the wire's lines of its minutes, and an office's own number where the wire gave none for it. */
function figuresOf(released: EconEvent, events: readonly EconEvent[], inputs: readonly FeedInput[], agencies: readonly ReleaseFigure[]): ReleaseFigure[] {
  const from = released.at - MINUTE_MS
  const to = released.at + FIGURES_FOR_MS
  const wire = releaseFigures(inputs, from, to, aboutOf(released))
  const own = agencyLines(agencies, events, wire, from, to)
  return figureOf(released, own) ? [...own, ...wire] : [...wire, ...own]
}

/** The feeds held, as the readers take them. */
export function feedInputs(feeds: BiasState['feeds']): FeedInput[] {
  const inputs: FeedInput[] = []
  for (const feed of FEEDS) {
    const items = feeds[feed.key]?.value
    if (!items) continue
    inputs.push({
      source: feed.label,
      items,
      section: feed.section,
      ...(feed.kind ? { kind: feed.kind } : {}),
      ...(feed.ranked ? { ranked: true } : {}),
      ...(feed.prefix ? { prefix: feed.prefix } : {}),
      ...(feed.all ? { all: true } : {})
    })
  }
  return inputs
}

/** Every result known for the calendar held: those kept, and what the sources carry now. */
export function knownResults(state: BiasState, inputs: readonly FeedInput[] = feedInputs(state.feeds)): Record<string, Result> {
  const events = state.calendar.value ?? []
  // The wire's figure stands before an office's own: it has the forecast and the revision with it.
  return { ...state.results, ...resultsFor(events, state.agencies), ...resultsFor(events, usFigures(inputs)) }
}

/** When a source last answered, once its tries have failed for `forMs`; null while it answers. */
const silentSince = (held: Held<unknown> | undefined, now: number, forMs: number): number | null => (held && held.error !== null && held.since !== undefined && now - held.since >= forMs ? (held.at ?? 0) : null)

export function buildSnapshot(state: BiasState, symbol: MapSymbol, now: number): BiasSnapshot {
  const minute = state.minute[symbol]
  const minuteBars = minute?.value ?? NO_BARS
  const levels = sessionLevels(minuteBars)

  let candles: Bar[] = []
  if (levels) {
    const previous = levels.spans.find((span) => span.key === 'previousDay')
    const from = previous ? previous.from : levels.lastAt - MAP_REACH_MS
    let start = 0
    while (start < minuteBars.length && minuteBars[start]!.t < from) start++
    candles = widen(minuteBars.slice(start), 5).slice(-MAX_CANDLES)
  }

  const quotes: Quote[] = []
  for (const def of TILES) {
    // The contract on the map is read from its one-minute bars: they are the freshest held.
    const own = def.key === symbol && minuteBars.length > 0 ? minute : undefined
    // A contract that was on the map a moment ago may have fresher one-minute bars than its tile.
    const tile = state.tiles[def.key]
    const spare = def.key === 'MES' || def.key === 'MNQ' ? state.minute[def.key] : undefined
    const held = own ?? (spare?.value && (spare.at ?? 0) > (tile?.at ?? 0) ? spare : tile)
    const quote = held?.value ? quoteOf(def, held.value, held.standIn) : null
    if (quote) quotes.push(quote)
  }
  const quote = (key: TileKey): Quote | null => quotes.find((item) => item.key === key) ?? null
  const inputs = feedInputs(state.feeds)
  const results = knownResults(state, inputs)
  const events = (state.calendar.value ?? []).map((event) => {
    const result = results[event.id]
    return result ? { ...event, ...result } : event
  })

  // The chart's read: this contract's one-minute bars, and the other index from the freshest bars held for it.
  const otherKey: MapSymbol = symbol === 'MES' ? 'MNQ' : 'MES'
  const otherMinute = state.minute[otherKey]
  const otherTile = state.tiles[otherKey]
  const otherFine = Boolean(otherMinute?.value && (otherMinute.at ?? 0) > (otherTile?.at ?? 0))
  const otherBars = (otherFine ? otherMinute?.value : otherTile?.value) ?? NO_BARS
  const series = (key: MapSymbol, bars: readonly Bar[], minutes: 1 | 5): ReadSeries => ({
    symbol: key,
    digits: tileDef(key).digits,
    bars,
    minutes,
    hourly: state.hourly[key]?.value ?? NO_BARS,
    changePct: quote(key)?.changePct ?? null,
    closeAt: quote(key)?.previousAt ?? null
  })
  const read = readOnce(series(symbol, minuteBars, 1), otherBars.length > 0 ? series(otherKey, otherBars, otherFine ? 1 : 5) : null, now)

  const feeds = FEEDS.map((feed) => ({ feed, held: state.feeds[feed.key] }))
  // One more than is shown: the headline that leads the page as just out is not said again among the five.
  const { top, latest } = readHeadlines(inputs, now, { top: TOP_COUNT + 1, latest: LATEST_COUNT, each: EACH_COUNT }, passedOf(events, now), state.names)
  const released = leadingRelease(events, now)
  const out = released
    ? {
        event: released,
        headline: resultOf(released, [...top, ...latest]),
        figures: figuresOf(released, events, inputs, state.agencies)
      }
    : null
  const headlines = top.filter((headline) => headline.id !== out?.headline?.id).slice(0, TOP_COUNT)
  // The wire the page counts on: named when it stops, whatever the others do.
  const main = feeds.find(({ feed }) => !feed.optional)
  /** The feeds whose last try answered. */
  const working = feeds.filter(({ held }) => held?.value && held.error === null).length

  const priceSlots = [minute, ...TILES.map((def) => state.tiles[def.key])]
  const sources: SourceStatus[] = [
    {
      key: 'calendar',
      label: 'Forex Factory',
      at: state.calendar.at,
      error: state.calendar.error
    },
    {
      key: 'news',
      label: `News (${working} of ${feeds.length} sources)`,
      at: newest(feeds.map(({ held }) => held?.at)),
      // One source of many not answering is not worth words: the count above says it.
      error: working === 0 ? (main?.held?.error ?? feeds.find(({ held }) => held?.error)?.held?.error ?? null) : null
    },
    {
      key: 'prices',
      label: 'Yahoo Finance',
      at: newest(priceSlots.map((slot) => slot?.at)),
      error: minute?.error ?? priceSlots.find((slot) => slot?.error)?.error ?? null
    }
  ]

  const today = ctParts(now).day
  const quietAll = state.down !== null && now - (state.down.answeredAt ?? state.down.since) >= SILENT_FOR_MS
  const silence: Silence = quietAll
    ? { all: state.down!.answeredAt ?? 0, wire: null, prices: null, calendar: null }
    : {
        all: null,
        wire: silentSince(main?.held, now, SILENT_FOR_MS),
        prices: marketOpen(now) ? silentSince(minute, now, SILENT_FOR_MS) : null,
        calendar: silentSince(state.calendar, now, CALENDAR_SILENT_MS)
      }
  if (silence.wire !== null && main) sources.push({ key: 'wire', label: main.feed.label, at: main.held?.at ?? null, error: main.held?.error ?? null })

  return {
    now,
    symbol,
    levels,
    read,
    candles,
    events,
    headlines,
    latest,
    out,
    quotes,
    lean: leanOf({
      symbol,
      index: quote(symbol),
      other: quote(symbol === 'MES' ? 'MNQ' : 'MES'),
      levels,
      vix: quote('vix'),
      us10y: quote('us10y'),
      dollar: quote('dollar'),
      oil: quote('oil'),
      events,
      now
    }),
    dates: dateNotes(today),
    sources,
    silence,
    calendarToday: coversDay(events, today),
    pending: 0
  }
}
