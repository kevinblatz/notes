/**
 * What the Bias view and the session map are made of. Everything here is plain data: the main
 * process fetches and reads the sources, and hands the window one snapshot.
 */

/** The two contracts he trades and watches. */
export type MapSymbol = 'MES' | 'MNQ'
export const MAP_SYMBOLS: readonly MapSymbol[] = ['MES', 'MNQ']

/** The two TradingView indicators the app carries: today's six lines, and the week's draws. */
export type IndicatorName = 'session-map' | 'key-levels'

export function isMapSymbol(value: unknown): value is MapSymbol {
  return value === 'MES' || value === 'MNQ'
}

/** One bar: the moment it opened (ms) and its four prices. */
export interface Bar {
  t: number
  o: number
  h: number
  l: number
  c: number
}

export type LevelKey = 'pdh' | 'pdl' | 'asiaHigh' | 'asiaLow' | 'londonHigh' | 'londonLow'

export interface Level {
  key: LevelKey
  /** As he writes it on his chart: PDH, London Low. */
  label: string
  price: number
  /** The minute that made it. */
  madeAt: number
  /** Still being made (its session is running) or final. */
  state: 'forming' | 'set'
  /** The first minute after its session that traded through it; null while it holds. */
  takenAt: number | null
}

/** A stretch of the chart a pair of levels was measured over. */
export interface LevelSpan {
  key: 'previousDay' | 'asia' | 'london'
  label: string
  from: number
  /** The opening moment of its last minute. */
  to: number
}

export interface LevelSet {
  /** The trading day these are for (YYYY-MM-DD). */
  tradeDay: string
  levels: Level[]
  spans: LevelSpan[]
  /** The last price in the data and the minute it is from. */
  last: number
  lastAt: number
}

export type Impact = 'high' | 'medium' | 'low' | 'holiday'

export interface EconEvent {
  id: string
  title: string
  /** The currency the calendar files it under: USD, EUR. */
  country: string
  at: number
  impact: Impact
  /** As the calendar writes them ("0.3%", "215K"); empty when it gives none. */
  forecast: string
  previous: string
  /** One of the releases that most often move the index futures (rate decision, CPI, jobs). */
  key: boolean
  /** What came out, once a wire has carried it ("0.4%"), and what the last figure was revised to; the calendar itself has neither. */
  actual?: string
  revised?: string
}

/**
 * One figure of a release, as a wire line carried it ("US CPI MoM Actual 0.3% (Forecast 0.3%,
 * Previous 0.2%)"). Each value is the wire's own text; empty where it gave none.
 */
export interface ReleaseFigure {
  name: string
  actual: string
  forecast: string
  previous: string
  revised: string
  at: number
  source: string
}

/** The parts the news is filed under. A story can be in several. */
export type NewsSection = 'markets' | 'stocks' | 'world' | 'tech' | 'energy'
export const NEWS_SECTIONS: readonly NewsSection[] = ['markets', 'stocks', 'world', 'tech', 'energy']

/** Another source's telling of the same story: its own words and its own page. */
export interface Telling {
  source: string
  title: string
  link: string
  /** When it came out; 0 when the source that listed it gave no time. */
  at: number
}

export interface Headline {
  /** The same for as long as the story is held, whoever's telling of it is shown. */
  id: string
  title: string
  link: string
  /** When the story broke: the earliest of the tellings held. */
  at: number
  /** When this telling of it, whose title is shown, came out. */
  toldAt: number
  /** When the story first came in here, whatever time its source gave it. */
  seenAt: number
  /** Whose headline it is: investingLive, MarketWatch. */
  source: string
  /** The other sources that carry the same story. */
  also: string[]
  /** The other tellings there is a page for, the strongest first. */
  tellings: Telling[]
  /** The source's own first words about it; empty when it gave only the headline. */
  summary: string
  /** The source's own fuller text, a paragraph each; empty when it gave no more than the summary. */
  body: string[]
  /** Whose words `body` is, when another source's telling had more to say than this one's. */
  bodyFrom: string
  /** What it is about: Fed, Oil, Jobs. */
  tags: string[]
  /** Where it is filed: by the desk that carried it and by what it is about. */
  sections: NewsSection[]
  /** How likely it is to matter to the index futures right now (topic and age); higher first. */
  score: number
  tier: 'high' | 'medium' | 'low'
  /** How big a story it is in its own section right now: how many carry it, where a front page puts it, its age. */
  heat: number
}

export type TileKey = 'MES' | 'MNQ' | 'oil' | 'gold' | 'vix' | 'us10y' | 'dollar'

export interface Quote {
  key: TileKey
  label: string
  /** What the number is, in a few words: "Micro E-mini S&P 500". */
  name: string
  /** Digits after the point. */
  digits: number
  last: number
  /** The moment the last price is from. Prices are delayed; this says by how much. */
  at: number
  /** The close of the trading day before; null when the data does not reach back that far. */
  previousClose: number | null
  /** The minute that close is from; null with it. */
  previousAt: number | null
  change: number | null
  changePct: number | null
  /** The trading day so far, for the small line under the number. */
  spark: number[]
  /** Set when the number comes from a stand-in (ES for MES): what it really is. */
  standIn: string | null
}

/** 'none': the prices are not from now (a closed market, an old feed), so no side is called. */
export type LeanSide = 'bullish' | 'bearish' | 'mixed' | 'none'

export interface LeanReason {
  key: string
  text: string
  /** Which way it points: up, down or neither. */
  vote: -1 | 0 | 1
  /** How much it counts next to the others. */
  weight: number
}

export interface Lean {
  side: LeanSide
  /** Why there is no side ("the market is closed"); empty when one is called. */
  why: string
  /** From -1 (everything points down) to 1 (everything points up). */
  score: number
  up: number
  down: number
  reasons: LeanReason[]
  /** Things to keep in mind that point neither way: a release in 20 minutes, the two indexes disagreeing. */
  cautions: string[]
}

export interface DateNotes {
  /** The quarterly contract change. */
  roll: {
    /** The Monday most volume moves to the next contract. */
    day: string
    /** The Friday the old contract stops trading (8:30 AM Chicago). */
    expiry: string
    daysTo: number
    /** True from the roll day until the old contract is gone. */
    active: boolean
    /** The contract volume moves to: "March (H)". */
    next: string
  }
  /** The next US market holiday or early close within two weeks; null when there is none. */
  holiday: { day: string; name: string; daysTo: number; note: string } | null
}

export interface SourceStatus {
  key: string
  label: string
  /** The last time it answered; null when it never has. */
  at: number | null
  /** Why the last try failed, in plain words; null when it worked. */
  error: string | null
}

/** How a line of the chart's read is marked: price beyond a level upward or downward, a level taken and given back, or nothing. */
export type ReadTone = 'up' | 'down' | 'swept' | 'none'

export interface ReadItem {
  key: string
  /** What it is about: "PDH", "Week so far". */
  label: string
  /** The number that goes with it (a price, a range, a share); empty when it has none. */
  value: string
  /** A word or two on where it stands: "Swept", "Holding"; empty when it has none. */
  state: string
  tone: ReadTone
  /** The sentence. */
  text: string
}

export type ReadGroupKey = 'now' | 'levels' | 'week' | 'opens' | 'range' | 'pair'

export interface ReadGroup {
  key: ReadGroupKey
  title: string
  items: ReadItem[]
  /** What the numbers are measured over, or what is left out and why; empty when there is nothing to say. */
  note: string
}

/** The written read under the chart: see `read.ts`. */
export interface ChartRead {
  symbol: MapSymbol
  /** The minute everything is as of: the last one-minute bar's. */
  asOf: number
  groups: ReadGroup[]
}

/**
 * What has stopped coming in, each as the moment it last did (0 when it never has); null while it
 * keeps coming. When nothing answers at all only `all` is set: one line says it.
 */
export interface Silence {
  all: number | null
  /** The fast wire the page counts on for what has just happened. */
  wire: number | null
  prices: number | null
  calendar: number | null
}

export interface BiasSnapshot {
  /** Strict completed bars for the explicitly requested instrument only. No proxy contracts. */
  history?: (Bar & { v?:number })[]
  now: number
  symbol: MapSymbol
  levels: LevelSet | null
  /** What the bars say in sentences, for the chart's sheet; null when there are no bars. */
  read: ChartRead | null
  /** Five-minute bars for the map: from the previous day session to now. */
  candles: Bar[]
  /** This week's releases. */
  events: EconEvent[]
  /** The few headlines that matter most right now, the biggest first. */
  headlines: Headline[]
  /** Every story from every source, the newest first. */
  latest: Headline[]
  /**
   * The red-folder US release that came out in the last while: the headline that carries its
   * result (it is then not repeated among `headlines`) and the figures the wire gave for it.
   * Null when none did.
   */
  out: { event: EconEvent; headline: Headline | null; figures: ReleaseFigure[] } | null
  quotes: Quote[]
  lean: Lean | null
  dates: DateNotes
  sources: SourceStatus[]
  silence: Silence
  /** False when the calendar held is another week's: today's releases have not come in yet. */
  calendarToday: boolean
  /** How many sources are still being asked: what they bring is on the page at the next ask. */
  pending: number
}

export interface BiasRequest {
  symbol: MapSymbol
  /** 'cached': answer at once from what is held. 'fresh': fetch whatever is due first. */
  mode: 'cached' | 'fresh'
  history?: boolean
}
