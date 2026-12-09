/**
 * Where the Bias view's numbers come from. These addresses are the only ones the app ever asks:
 * the window names a contract (MES or MNQ) and nothing else, and the main process builds every
 * address from this file.
 *
 * - Calendar: Forex Factory's weekly export. Its file changes about hourly and its server allows
 *   only a couple of requests in five minutes, so it is asked once an hour.
 * - Headlines: public news feeds. The first one is the one that counts; the others are extras
 *   and are left out quietly when they do not answer.
 * - Prices: Yahoo Finance's chart data. It is free, unofficial and delayed (10 to 30 minutes by
 *   exchange), and it can stop answering. The TradingView chart is the real price.
 */
import { MINUTE_MS } from './clock'
import type { TileDef } from './quotes'
import type { TileKey } from './types'

export const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json'
export const CALENDAR_EVERY_MS = 60 * MINUTE_MS

export interface FeedDef {
  key: string
  label: string
  url: string
  everyMs: number
  /** An extra: said nothing about when it fails. */
  optional: boolean
}

export const FEEDS: readonly FeedDef[] = [
  {
    key: 'investinglive',
    label: 'investingLive',
    url: 'https://investinglive.com/feed/news',
    everyMs: 5 * MINUTE_MS,
    optional: false
  },
  {
    key: 'marketwatch',
    label: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    everyMs: 10 * MINUTE_MS,
    optional: true
  },
  {
    key: 'fed',
    label: 'Federal Reserve',
    url: 'https://www.federalreserve.gov/feeds/press_monetary.xml',
    everyMs: 15 * MINUTE_MS,
    optional: true
  }
]

export interface PriceDef extends TileDef {
  /** The feed's names for it, the first that answers is used. */
  symbols: readonly string[]
  /** What a later name stands in for, said under the number ("ES, the full-size contract"). */
  standIns: readonly (string | null)[]
}

/** The tiles, in the order they are shown. */
export const TILES: readonly PriceDef[] = [
  {
    key: 'MES',
    label: 'MES',
    name: 'Micro E-mini S&P 500',
    digits: 2,
    symbols: ['MES=F', 'ES=F'],
    standIns: [null, 'ES, the full-size contract']
  },
  {
    key: 'MNQ',
    label: 'MNQ',
    name: 'Micro E-mini Nasdaq-100',
    digits: 2,
    symbols: ['MNQ=F', 'NQ=F'],
    standIns: [null, 'NQ, the full-size contract']
  },
  {
    key: 'oil',
    label: 'Crude oil',
    name: 'WTI crude futures',
    digits: 2,
    symbols: ['CL=F'],
    standIns: [null]
  },
  {
    key: 'vix',
    label: 'VIX',
    name: 'S&P 500 volatility index',
    digits: 2,
    symbols: ['^VIX'],
    standIns: [null]
  },
  {
    key: 'us10y',
    label: '10-yr yield',
    name: 'US 10-year Treasury yield',
    digits: 3,
    symbols: ['^TNX'],
    standIns: [null]
  },
  {
    key: 'dollar',
    label: 'Dollar',
    name: 'US dollar index',
    digits: 2,
    symbols: ['DX-Y.NYB', 'DX=F'],
    standIns: [null, 'dollar index futures']
  },
  {
    key: 'gold',
    label: 'Gold',
    name: 'Gold futures',
    digits: 1,
    symbols: ['GC=F'],
    standIns: [null]
  }
]

export const tileDef = (key: TileKey): PriceDef => TILES.find((tile) => tile.key === key)!

/** One-minute bars for the contract on the map, five-minute bars for the tiles; five trading days of each. */
export function chartUrl(symbol: string, interval: '1m' | '5m', host: 1 | 2 = 1): string {
  return `https://query${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=5d&includePrePost=true`
}

/** How often the contract on the map is asked for, and each tile. */
export const MAP_EVERY_MS = MINUTE_MS
export const TILE_EVERY_MS = 3 * MINUTE_MS

/** Every host the app may ask. A request to any other is refused before it is made. */
export const ALLOWED_HOSTS: readonly string[] = ['nfs.faireconomy.media', 'investinglive.com', 'feeds.content.dowjones.io', 'www.federalreserve.gov', 'query1.finance.yahoo.com', 'query2.finance.yahoo.com']

export function isAllowedUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && ALLOWED_HOSTS.includes(url.hostname) && url.username === '' && url.password === ''
  } catch {
    return false
  }
}
