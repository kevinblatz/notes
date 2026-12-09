/**
 * One snapshot for the window from everything the main process holds: the levels and candles of
 * the contract on the map, the tiles, the calendar, the ranked headlines, the lean and the notes.
 * Pure: the same things held at the same moment give the same snapshot.
 */
import { justOut } from './calendar'
import { ctParts, MINUTE_MS } from './clock'
import { dateNotes } from './dates'
import { leanOf } from './lean'
import { sessionLevels, widen } from './levels'
import { readHeadlines, type FeedItem } from './news'
import { quoteOf } from './quotes'
import { FEEDS, TILES } from './sources'
import type { Bar, BiasSnapshot, EconEvent, Headline, MapSymbol, Quote, SourceStatus, TileKey } from './types'

export interface Held<T> {
  value: T | null
  /** When it last answered. */
  at: number | null
  /** Why the last try failed; null when it worked or was never tried. */
  error: string | null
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
}

export function emptyState(): BiasState {
  return {
    calendar: { value: null, at: null, error: null },
    feeds: {},
    minute: {},
    tiles: {}
  }
}

const MAX_CANDLES = 640
/** How far before the latest bar the map reaches when there is no previous day to start from. */
const MAP_REACH_MS = 36 * 3_600_000

const newest = (values: Array<number | null | undefined>): number | null => {
  let found: number | null = null
  for (const value of values) if (typeof value === 'number' && (found === null || value > found)) found = value
  return found
}

/** How long a red-folder release counts as just out. */
export const OUT_FOR_MS = 45 * MINUTE_MS

/** By the words of a release's title on the calendar: what the headline carrying its result talks about. */
const RESULT_WORDS: ReadonlyArray<readonly [release: RegExp, headline: RegExp]> = [
  [/fomc|federal funds|fed chair|powell/i, /\b(fed|fomc|powell|rates?)\b/i],
  [/cpi|consumer price/i, /\b(cpi|consumer prices?|inflation)\b/i],
  [/ppi|producer price/i, /\b(ppi|producer prices?)\b/i],
  [/\bpce\b/i, /\bpce\b/i],
  [/non-?farm|employment change|unemployment rate|average hourly/i, /\b(payrolls?|nfp|jobs|unemployment rate)\b/i],
  [/unemployment claims|jobless/i, /\b(jobless|claims)\b/i],
  [/jolts/i, /\b(jolts|job openings)\b/i],
  [/\bgdp\b/i, /\bgdp\b/i],
  [/retail sales/i, /\bretail sales\b/i],
  [/\bism\b/i, /\bism\b/i],
  [/\bpmi\b/i, /\bpmi\b/i],
  [/consumer (confidence|sentiment)|uom/i, /\b(consumer (confidence|sentiment)|michigan|uom)\b/i],
  [/crude oil inventories/i, /\b(crude|eia|inventor(y|ies))\b/i]
]

/**
 * The headline that carries a release's result: about the same thing as the release, and not
 * older than the release itself (a minute's grace for clocks). The strongest one; null when none
 * has come in yet.
 */
export function resultOf(event: EconEvent, headlines: readonly Headline[]): Headline | null {
  const about = RESULT_WORDS.find(([release]) => release.test(event.title))?.[1]
  if (!about) return null
  let best: Headline | null = null
  for (const headline of headlines) {
    if (headline.at < event.at - MINUTE_MS || !about.test(headline.title)) continue
    if (!best || headline.score > best.score) best = headline
  }
  return best
}

export function buildSnapshot(state: BiasState, symbol: MapSymbol, now: number): BiasSnapshot {
  const minute = state.minute[symbol]
  const minuteBars = minute?.value ?? []
  const levels = sessionLevels(minuteBars)

  let candles: Bar[] = []
  if (levels) {
    const previous = levels.spans.find((span) => span.key === 'previousDay')
    const from = Math.max(previous ? previous.from : -Infinity, levels.lastAt - MAP_REACH_MS)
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
  const events = state.calendar.value ?? []

  const feeds = FEEDS.map((feed) => ({ feed, held: state.feeds[feed.key] }))
  const answered = feeds.filter(({ held }) => held?.value)
  const { top: headlines, latest } = readHeadlines(
    answered.map(({ feed, held }) => ({
      source: feed.label,
      items: held!.value!,
      ...(feed.kind ? { kind: feed.kind } : {}),
      ...(feed.ranked ? { ranked: true } : {}),
      ...(feed.prefix ? { prefix: feed.prefix } : {})
    })),
    now
  )
  const released = justOut(events, now, OUT_FOR_MS)
  const out = released ? { event: released, headline: resultOf(released, [...headlines, ...latest]) } : null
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

  return {
    now,
    symbol,
    levels,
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
    dates: dateNotes(ctParts(now).day),
    sources
  }
}
