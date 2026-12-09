/**
 * One snapshot for the window from everything the main process holds: the levels and candles of
 * the contract on the map, the tiles, the calendar, the ranked headlines, the lean and the notes.
 * Pure: the same things held at the same moment give the same snapshot.
 */
import { ctParts } from './clock'
import { dateNotes } from './dates'
import { leanOf } from './lean'
import { sessionLevels, widen } from './levels'
import { rankHeadlines, type FeedItem } from './news'
import { quoteOf } from './quotes'
import { FEEDS, TILES } from './sources'
import type { Bar, BiasSnapshot, EconEvent, MapSymbol, Quote, SourceStatus, TileKey } from './types'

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

const latest = (values: Array<number | null | undefined>): number | null => {
  let found: number | null = null
  for (const value of values) if (typeof value === 'number' && (found === null || value > found)) found = value
  return found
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
  const headlines = rankHeadlines(
    answered.map(({ feed, held }) => ({
      source: feed.label,
      items: held!.value!
    })),
    now
  )
  const main = feeds.find(({ feed }) => !feed.optional)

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
      label: answered.length > 0 ? answered.map(({ feed }) => feed.label).join(', ') : (main?.feed.label ?? 'News feeds'),
      at: latest(feeds.map(({ held }) => held?.at)),
      error: main?.held?.error ?? (answered.length === 0 ? (feeds.find(({ held }) => held?.error)?.held?.error ?? null) : null)
    },
    {
      key: 'prices',
      label: 'Yahoo Finance',
      at: latest(priceSlots.map((slot) => slot?.at)),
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
