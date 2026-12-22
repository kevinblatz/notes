/**
 * Where the Bias view's numbers come from. These addresses are the only ones the app ever asks:
 * the window names a contract (MES or MNQ) and nothing else, and the main process builds every
 * address from this file.
 *
 * - Calendar: Forex Factory's weekly export. Its file changes about hourly and its server allows
 *   only a couple of requests in five minutes, so it is asked once an hour, and every five minutes
 *   only while the week held is not the one today is in.
 * - Headlines: public news feeds and a few Google News pages and searches. Each has three paces:
 *   with nobody looking, with the News tab on screen, and around a red-folder US release. The
 *   first one is the fast wire the page counts on, and is named when it stops; the others are
 *   left out quietly when they do not answer.
 * - Agencies: the BEA's and the Census Bureau's own pages, asked only in the minutes after one of
 *   their releases while no wire has given its figure (see `agencies.ts`).
 * - Prices: Yahoo Finance's chart data. It is free, unofficial and delayed (10 to 30 minutes by
 *   exchange), and it can stop answering. The TradingView chart is the real price.
 */
import { MINUTE_MS } from './clock'
import type { TileDef } from './quotes'
import type { NewsSection, TileKey } from './types'

export const CALENDAR_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json'
export const CALENDAR_EVERY_MS = 60 * MINUTE_MS

export interface FeedDef {
  key: string
  /** Whose headlines these are. For a search of many outlets each headline names its own. */
  label: string
  url: string
  /** The part of the news its entries are filed under. */
  section: NewsSection
  /** The pace with nobody looking. */
  everyMs: number
  /** The pace while the News tab is on screen. */
  openMs: number
  /** The pace around a red-folder US release. */
  hotMs: number
  /** An extra: said nothing about when it fails. */
  optional: boolean
  /**
   * 'outlets': a search across many outlets (Google News). Each entry names its outlet; only the
   * outlets in OUTLETS are kept, and the outlet's name is taken off the end of the title.
   */
  kind?: 'outlets'
  /** The feed lists its entries by importance (a front page): the first ones count for more. */
  ranked?: boolean
  /** Words the feed puts in front of every title. */
  prefix?: string
  /**
   * The feed is put together again once an hour, this long after the hour: it is asked then, and
   * a few times in between in case that changes.
   */
  hourlyAtMs?: number
  /**
   * Every entry is kept: a wire, or a desk that writes on one subject. Without it an entry has to
   * be about something that moves the market (a paper's feed carries plenty that is not).
   */
  all?: boolean
}

const SECOND = 1000
const google = (path: string): string => `https://news.google.com/rss${path}${path.includes('?') ? '&' : '?'}hl=en-US&gl=US&ceid=US:en`
const search = (words: string): string => google(`/search?q=${encodeURIComponent(`${words} when:1d`)}`)

type Pace = Pick<FeedDef, 'everyMs' | 'openMs' | 'hotMs'>
/** A wire: lines within seconds of the news. */
const WIRE: Pace = { everyMs: 5 * MINUTE_MS, openMs: 60 * SECOND, hotMs: 30 * SECOND }
/** A wire whose feed is put together once an hour: between two of them there is nothing new to fetch. */
const HOURLY_WIRE: Pace = { everyMs: 15 * MINUTE_MS, openMs: 10 * MINUTE_MS, hotMs: 5 * MINUTE_MS }
/** A paper's own feed. */
const PAPER: Pace = { everyMs: 15 * MINUTE_MS, openMs: 2 * MINUTE_MS, hotMs: MINUTE_MS }
/** A Google News page or search. */
const SEARCH: Pace = { everyMs: 15 * MINUTE_MS, openMs: 3 * MINUTE_MS, hotMs: 2 * MINUTE_MS }
/** A desk whose news is not the minute's: the world, technology. A release changes nothing for it. */
const DESK: Pace = { everyMs: 30 * MINUTE_MS, openMs: 5 * MINUTE_MS, hotMs: 5 * MINUTE_MS }
/** A site that publishes a few pieces a day. */
const SLOW: Pace = { everyMs: 30 * MINUTE_MS, openMs: 10 * MINUTE_MS, hotMs: 10 * MINUTE_MS }

const dowJones = (name: string): string => `https://feeds.content.dowjones.io/public/rss/${name}`
const bloomberg = (desk: string): string => `https://www.bloomberg.com/feeds/${desk}/news.rss`

/**
 * The headlines. Markets: the fast wire and a second one that comes out by the hour, the big financial papers' own feeds, the Fed, and what
 * Google News puts on its front pages. Stocks: the short company lines (a stock running after
 * hours, a deal, a halt). The world, technology and energy each have their own desks. All of it
 * becomes one list, a story carried by several of them shown once.
 */
export const FEEDS: readonly FeedDef[] = [
  // Markets
  { key: 'financialjuice', label: 'FinancialJuice', url: 'https://www.financialjuice.com/feed.ashx?xy=rss', section: 'markets', ...WIRE, optional: false, prefix: 'FinancialJuice:', all: true },
  { key: 'investinglive', label: 'investingLive', url: 'https://investinglive.com/feed', section: 'markets', ...HOURLY_WIRE, optional: true, hourlyAtMs: 75 * SECOND, all: true },
  { key: 'fed', label: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml', section: 'markets', ...PAPER, hotMs: 30 * SECOND, optional: true },
  { key: 'bloomberg-markets', label: 'Bloomberg', url: bloomberg('markets'), section: 'markets', ...PAPER, optional: true },
  { key: 'bloomberg-economics', label: 'Bloomberg', url: bloomberg('economics'), section: 'markets', ...PAPER, optional: true },
  { key: 'wsj-markets', label: 'WSJ', url: dowJones('RSSMarketsMain'), section: 'markets', ...PAPER, optional: true },
  { key: 'marketwatch', label: 'MarketWatch', url: dowJones('mw_topstories'), section: 'markets', ...PAPER, optional: true },
  { key: 'marketwatch-bulletins', label: 'MarketWatch', url: dowJones('mw_bulletins'), section: 'markets', ...PAPER, optional: true },
  { key: 'bbc-business', label: 'BBC', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', section: 'markets', ...DESK, optional: true },
  { key: 'google-business', label: 'Google News', url: google('/headlines/section/topic/BUSINESS'), section: 'markets', ...SEARCH, optional: true, kind: 'outlets', ranked: true },
  { key: 'google-top', label: 'Google News', url: google(''), section: 'markets', ...SEARCH, optional: true, kind: 'outlets', ranked: true },
  { key: 'google-markets', label: 'Google News', url: search('stock market today'), section: 'markets', ...SEARCH, optional: true, kind: 'outlets' },
  { key: 'google-fed', label: 'Google News', url: search('federal reserve'), section: 'markets', ...SEARCH, optional: true, kind: 'outlets' },
  // Stocks
  { key: 'seekingalpha', label: 'Seeking Alpha', url: 'https://seekingalpha.com/market_currents.xml', section: 'stocks', ...PAPER, hotMs: 2 * MINUTE_MS, optional: true, all: true },
  { key: 'benzinga', label: 'Benzinga', url: 'https://www.benzinga.com/feed', section: 'stocks', ...SEARCH, optional: true, all: true },
  { key: 'google-movers', label: 'Google News', url: search('stocks biggest moves premarket OR "after hours"'), section: 'stocks', ...DESK, optional: true, kind: 'outlets', all: true },
  // The world
  { key: 'google-world', label: 'Google News', url: google('/headlines/section/topic/WORLD'), section: 'world', ...DESK, optional: true, kind: 'outlets', ranked: true, all: true },
  { key: 'bbc-world', label: 'BBC', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', section: 'world', ...DESK, optional: true, all: true },
  { key: 'aljazeera', label: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', section: 'world', ...DESK, optional: true, all: true },
  { key: 'dw', label: 'DW', url: 'https://rss.dw.com/rdf/rss-en-all', section: 'world', ...DESK, optional: true, all: true },
  { key: 'france24', label: 'France 24', url: 'https://www.france24.com/en/rss', section: 'world', ...DESK, optional: true, all: true },
  { key: 'wsj-world', label: 'WSJ', url: dowJones('RSSWorldNews'), section: 'world', ...DESK, optional: true, all: true },
  { key: 'bloomberg-politics', label: 'Bloomberg', url: bloomberg('politics'), section: 'world', ...DESK, optional: true, all: true },
  { key: 'google-overseas', label: 'Google News', url: search('asia markets OR europe markets'), section: 'world', ...DESK, optional: true, kind: 'outlets', all: true },
  // Technology
  { key: 'google-tech', label: 'Google News', url: google('/headlines/section/topic/TECHNOLOGY'), section: 'tech', ...DESK, optional: true, kind: 'outlets', ranked: true, all: true },
  { key: 'bloomberg-tech', label: 'Bloomberg', url: bloomberg('technology'), section: 'tech', ...DESK, optional: true, all: true },
  { key: 'wsj-tech', label: 'WSJ', url: dowJones('RSSWSJD'), section: 'tech', ...DESK, optional: true, all: true },
  { key: 'techcrunch', label: 'TechCrunch', url: 'https://techcrunch.com/feed/', section: 'tech', ...DESK, optional: true, all: true },
  { key: 'verge', label: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', section: 'tech', ...DESK, optional: true, all: true },
  { key: 'arstechnica', label: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', section: 'tech', ...DESK, optional: true, all: true },
  { key: 'wired', label: 'Wired', url: 'https://www.wired.com/feed/rss', section: 'tech', ...SLOW, optional: true, all: true },
  { key: 'technologyreview', label: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/', section: 'tech', ...SLOW, optional: true, all: true },
  { key: 'bleepingcomputer', label: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/', section: 'tech', ...SLOW, optional: true, all: true },
  { key: 'schneier', label: 'Schneier on Security', url: 'https://www.schneier.com/feed/atom/', section: 'tech', ...SLOW, optional: true, all: true },
  { key: 'quantuminsider', label: 'The Quantum Insider', url: 'https://thequantuminsider.com/feed/', section: 'tech', ...SLOW, optional: true, all: true },
  { key: 'google-quantum', label: 'Google News', url: search('quantum computing OR "post-quantum"'), section: 'tech', ...DESK, optional: true, kind: 'outlets', all: true },
  { key: 'google-chips', label: 'Google News', url: search('AI chips OR semiconductors'), section: 'tech', ...DESK, optional: true, kind: 'outlets', all: true },
  // Energy
  { key: 'oilprice', label: 'OilPrice.com', url: 'https://oilprice.com/rss/main', section: 'energy', everyMs: 15 * MINUTE_MS, openMs: 5 * MINUTE_MS, hotMs: 10 * MINUTE_MS, optional: true, all: true },
  { key: 'google-oil', label: 'Google News', url: search('oil prices'), section: 'energy', ...SEARCH, optional: true, kind: 'outlets', all: true }
]

/**
 * The outlets a Google News page or search is trusted for, by the start of the name Google gives
 * them, and what each is called here. A search also turns up local papers reprinting the same
 * wire story and stock-tip sites: those are left out.
 */
export const OUTLETS: ReadonlyArray<readonly [starts: string, name: string]> = [
  ['reuters', 'Reuters'],
  ['cnbc', 'CNBC'],
  ['bloomberg', 'Bloomberg'],
  ['wsj', 'WSJ'],
  ['the wall street journal', 'WSJ'],
  ['ap news', 'AP'],
  ['associated press', 'AP'],
  ['financial times', 'Financial Times'],
  ['marketwatch', 'MarketWatch'],
  ["barron's", "Barron's"],
  ['yahoo finance', 'Yahoo Finance'],
  ['the new york times', 'New York Times'],
  ['the washington post', 'Washington Post'],
  ['axios', 'Axios'],
  ['politico', 'Politico'],
  ['bbc', 'BBC'],
  ['the guardian', 'The Guardian'],
  ['cnn', 'CNN'],
  ['fox business', 'Fox Business'],
  ['nbc news', 'NBC News'],
  ['cbs news', 'CBS News'],
  ['abc news', 'ABC News'],
  ['npr', 'NPR'],
  ['the economist', 'The Economist'],
  ['fortune', 'Fortune'],
  ['forbes', 'Forbes'],
  ["investor's business daily", "Investor's Business Daily"],
  ['investing.com', 'Investing.com'],
  ['oilprice.com', 'OilPrice.com'],
  ['oil & gas journal', 'Oil & Gas Journal'],
  ['kitco', 'Kitco'],
  ['federal reserve', 'Federal Reserve'],
  ['the hill', 'The Hill'],
  ['semafor', 'Semafor'],
  // Company news
  ['seeking alpha', 'Seeking Alpha'],
  ['benzinga', 'Benzinga'],
  ['business insider', 'Business Insider'],
  ['thestreet', 'TheStreet'],
  ['morningstar', 'Morningstar'],
  ['investopedia', 'Investopedia'],
  ['quartz', 'Quartz'],
  ['coindesk', 'CoinDesk'],
  // The world
  ['al jazeera', 'Al Jazeera'],
  ['dw', 'DW'],
  ['france 24', 'France 24'],
  ['euronews', 'Euronews'],
  ['sky news', 'Sky News'],
  ['the times of israel', 'Times of Israel'],
  ['south china morning post', 'South China Morning Post'],
  ['nikkei asia', 'Nikkei Asia'],
  ['the japan times', 'Japan Times'],
  ['the telegraph', 'The Telegraph'],
  ['the independent', 'The Independent'],
  ['foreign policy', 'Foreign Policy'],
  ['time', 'Time'],
  ['the atlantic', 'The Atlantic'],
  ['usa today', 'USA Today'],
  ['los angeles times', 'Los Angeles Times'],
  // Technology
  ['the verge', 'The Verge'],
  ['techcrunch', 'TechCrunch'],
  ['wired', 'Wired'],
  ['ars technica', 'Ars Technica'],
  ['engadget', 'Engadget'],
  ['cnet', 'CNET'],
  ['zdnet', 'ZDNET'],
  ['the register', 'The Register'],
  ['mit technology review', 'MIT Technology Review'],
  ['bleepingcomputer', 'BleepingComputer'],
  ['the information', 'The Information'],
  ['venturebeat', 'VentureBeat'],
  ["tom's hardware", "Tom's Hardware"],
  ['9to5mac', '9to5Mac'],
  ['9to5google', '9to5Google'],
  ['macrumors', 'MacRumors'],
  ['the hacker news', 'The Hacker News'],
  ['securityweek', 'SecurityWeek'],
  ['the quantum insider', 'The Quantum Insider'],
  ['ieee spectrum', 'IEEE Spectrum'],
  ['quanta magazine', 'Quanta Magazine'],
  ['nature', 'Nature'],
  ['new scientist', 'New Scientist'],
  ['scientific american', 'Scientific American'],
  ['spacenews', 'SpaceNews'],
  ['space.com', 'Space.com'],
  ['digitimes', 'DigiTimes'],
  ['ee times', 'EE Times'],
  ['data center dynamics', 'Data Center Dynamics']
]

/** The name an outlet goes by here; null when it is not one of the outlets kept. */
export function outletName(given: string): string | null {
  const name = given.trim().toLowerCase()
  if (name === '') return null
  for (const [starts, shown] of OUTLETS) if (name === starts || name.startsWith(`${starts} `) || name.startsWith(`${starts}.`) || name.startsWith(`${starts},`)) return shown
  return null
}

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

/** How far back the contract on the map is asked for at the start and once an hour: as far as the feed gives one-minute bars. */
export const WIDE_DAYS = 8
export const WIDE_EVERY_MS = 60 * MINUTE_MS

/**
 * One-minute bars for the contract on the map, five-minute bars for the tiles, five trading days
 * of each (`days` where the map asks for more); hourly bars reach back a month.
 */
export function chartUrl(symbol: string, interval: '1m' | '5m' | '60m', host: 1 | 2 = 1, days = 5): string {
  return `https://query${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${interval === '60m' ? '1mo' : `${days}d`}&includePrePost=true`
}

/** One-minute bars of one contract from one moment to another: for the days kept of it (main/candleKeeper.ts). */
export function spanUrl(symbol: string, from: number, to: number, host: 1 | 2 = 1): string {
  const seconds = (ms: number): number => Math.floor(ms / 1000)
  return `https://query${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&period1=${seconds(from)}&period2=${seconds(to)}&includePrePost=true`
}

/** How often the contract on the map is asked for, and each tile. */
export const MAP_EVERY_MS = MINUTE_MS
export const TILE_EVERY_MS = 3 * MINUTE_MS
/**
 * The month of hourly bars behind the chart's read (last week's high and low, the usual day's
 * range). They change slowly: every half hour with the News tab on screen, every two hours behind it.
 */
export const HOURLY_EVERY_MS = 30 * MINUTE_MS
export const HOURLY_BACKGROUND_MS = 120 * MINUTE_MS

/** Every host the app may ask. A request to any other is refused before it is made. */
export const ALLOWED_HOSTS: readonly string[] = [
  'nfs.faireconomy.media',
  'investinglive.com',
  'www.financialjuice.com',
  // Bloomberg's feeds moved from feeds.bloomberg.com to www.bloomberg.com/feeds; the old address
  // redirects there, and a redirect is followed only to a host on this list.
  'www.bloomberg.com',
  'feeds.bloomberg.com',
  'feeds.content.dowjones.io',
  'oilprice.com',
  'news.google.com',
  'www.federalreserve.gov',
  // The offices that publish the numbers (see agencies.ts).
  'apps.bea.gov',
  'www.census.gov',
  'feeds.bbci.co.uk',
  'seekingalpha.com',
  'www.benzinga.com',
  'www.aljazeera.com',
  'rss.dw.com',
  'www.france24.com',
  'techcrunch.com',
  'www.theverge.com',
  'feeds.arstechnica.com',
  'www.wired.com',
  'www.technologyreview.com',
  'www.bleepingcomputer.com',
  'www.schneier.com',
  'thequantuminsider.com',
  'query1.finance.yahoo.com',
  'query2.finance.yahoo.com'
]

export function isAllowedUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && ALLOWED_HOSTS.includes(url.hostname) && url.username === '' && url.password === ''
  } catch {
    return false
  }
}
