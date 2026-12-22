/**
 * The News tab's sources: fetched here, read by the shared code, handed to the window as one
 * snapshot. They are kept fresh for as long as the app is open, at a slow pace with the tab
 * behind another and a slower one still while the market is closed or the tab is not used.
 *
 * - The window names a contract (MES or MNQ) and nothing else. Every address is built from
 *   `@shared/bias/sources`, and one that is not on its list is refused before any request.
 * - Each source has its own pace (the calendar hourly, each feed by what it is: a wire every
 *   minute while the News tab is on screen, a technology desk every few, all of them less often
 *   with nobody looking; the contract on the chart every minute, the other tiles in turn, and a
 *   month of hourly bars for the two indexes every half hour, every two with nobody looking). A source
 *   that fails is asked less often, and what it last gave stays on show with the reason it failed.
 *   Without a connection nothing is held against anybody: see `biasPace.ts`.
 * - A source is told which copy is held, and answers "still the same" where it can: then nothing
 *   is downloaded or read again.
 * - An ask waits a couple of seconds for the sources that are due. One that takes longer finishes
 *   behind it and is on the page at the next ask, so one slow site never holds the page up.
 * - Nothing is sent but the request itself: no cookies, no account, nothing about him.
 * - What was last fetched (calendar, headlines, tiles) is kept in a small file beside the notes,
 *   so the view has something to show the moment it opens.
 *
 * No Electron imports: the caller says how to fetch, what time it is and where the file lives.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { AGENCIES, agencyFigures, agencyWanted, type AgencyDef } from '@shared/bias/agencies'
import { coversDay, parseCalendar } from '@shared/bias/calendar'
import { ctParts, DAY_MS, HOUR_MS, isMoment, MINUTE_MS } from '@shared/bias/clock'
import { marketOpen } from '@shared/bias/dates'
import { FOMC_STATEMENT_TITLE, readFomcDecision, type FomcDecision } from '@shared/bias/fed'
import { itemKey, parseFeed, type FeedItem, type RelatedLink } from '@shared/bias/news'
import { parseChart } from '@shared/bias/quotes'
import type { Result } from '@shared/bias/results'
import { buildSnapshot, emptyState, knownResults, type BiasState, type Held, type HeldBars } from '@shared/bias/snapshot'
import {
  CALENDAR_EVERY_MS,
  CALENDAR_URL,
  chartUrl,
  FEEDS,
  HOURLY_BACKGROUND_MS,
  HOURLY_EVERY_MS,
  isAllowedUrl,
  MAP_EVERY_MS,
  spanUrl,
  TILE_EVERY_MS,
  TILES,
  tileDef,
  WIDE_DAYS,
  WIDE_EVERY_MS,
  type FeedDef,
  type PriceDef
} from '@shared/bias/sources'
import { MAP_SYMBOLS, type Bar, type BiasRequest, type BiasSnapshot, type EconEvent, type Impact, type MapSymbol, type TileKey } from '@shared/bias/types'
import { FEED_BEHIND_MS } from '@shared/candles/day'
import { Pace, type Outcome } from './biasPace'

/** The marks a source puts on an answer, sent back so that it can say "still the same" (304). */
export interface Validators {
  etag?: string
  modified?: string
}
export interface Fetched extends Validators {
  status: number
  body: string
}
/**
 * Fetch an address as text. `held`: the marks of the copy already here. Rejects when nothing
 * answers; the error's name is "TimeoutError" when it took too long.
 */
export type FetchText = (url: string, timeoutMs: number, held?: Validators) => Promise<Fetched>

export const FETCH_TIMEOUT_MS = 9000
const MAX_BODY_CHARS = 6_000_000
/** The copy on disk is for the next start: every few minutes is often enough, and it is not a small file. */
const SAVE_EVERY_MS = 4 * MINUTE_MS
/** How long an ask waits for the sources that are due. */
const WAIT_FOR_MS = 2500
/** With nobody looking, prices are fetched at this pace. */
const BACKGROUND_EVERY_MS = 5 * MINUTE_MS
/** While the market is closed, or the News tab has not been opened for days, and nobody is looking. */
const QUIET_PRICES_MS = 30 * MINUTE_MS
const UNUSED_PRICES_MS = 15 * MINUTE_MS
const QUIET_WIRE_MS = 15 * MINUTE_MS
const QUIET_FEED_MS = 60 * MINUTE_MS
const UNUSED_AFTER_MS = 3 * DAY_MS
/** A price source or the fast wire that fails is not left alone for longer than this ("too many requests" apart). */
const MOST_WAIT_MS = 5 * MINUTE_MS
/** The same for the two that matter at a release, while one is on. */
const RELEASE_WAIT_MS = 2 * MINUTE_MS
/** The calendar while the week held is not the one today is in: on a trading day, and on a weekend (its file changes over then). */
const CALENDAR_MISSING_MS = 5 * MINUTE_MS
const CALENDAR_WEEKEND_MS = 30 * MINUTE_MS
const CALENDAR_LIMITED_MS = 15 * MINUTE_MS
/** An agency's page is looked at this often while its number is wanted. */
const AGENCY_EVERY_MS = MINUTE_MS
/** With a stand-in on the map, its own contract is tried first again this often; and its last bars are kept this long before a stand-in takes over. */
const OWN_NAME_EVERY_MS = 5 * MINUTE_MS
const OWN_BARS_KEPT_MS = 10 * MINUTE_MS
/** How long after the window last asked the quick pace (prices, and each feed's own open pace) is kept. */
const WATCHED_FOR_MS = 90_000
/** Around a red-folder US release (two minutes before it to twenty after) each feed goes at its quick pace. */
const RELEASE_LEAD_MS = 2 * MINUTE_MS
const RELEASE_TAIL_MS = 20 * MINUTE_MS
/** How old a statement may be for its decision still to be read, and how often a page that would not read is tried. */
const STATEMENT_MAX_AGE_MS = 48 * 60 * MINUTE_MS
const STATEMENT_TRIES = 4
/** For this long after a statement its page is asked for until it answers: the Fed's site is busiest right then. */
const STATEMENT_WANTED_MS = 45 * MINUTE_MS
const STATEMENT_EVERY_MS = 30_000
/** What a rate decision counts for among the headlines: more than any topic, so it leads while it is fresh. */
const DECISION_WEIGHT = 20
const CACHE_VERSION = 2
/** The timer comes round every few seconds: a gap longer than this is time asleep. */
const SLEPT_MS = 2 * MINUTE_MS
/** How long the price feed is left alone after it says "too many requests": doubled each time, up to half an hour. */
const COOLDOWN_STEPS_MIN = [2, 4, 8, 16, 30]

type Got = { ok: true; body: string } | { ok: false; status: number; error: string } | { ok: true; same: true }

/** What a failed answer says about its source. */
const outcomeOf = (got: { status: number }): Outcome => (got.status === 0 ? 'silent' : got.status === 429 ? 'limited' : 'refused')
const UNREADABLE = 'sent something that could not be read'

export interface BiasOptions {
  fetchText: FetchText
  now: () => number
  /** Where what was last fetched is kept; null keeps nothing. */
  cacheFile: string | null
  /** How long an ask waits for the sources that are due (a couple of seconds when it is not said). */
  waitMs?: number
}

/** The one source the page counts on for what has just happened. */
const MAIN_WIRE: FeedDef = FEEDS.find((feed) => !feed.optional)!

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const IMPACTS: readonly Impact[] = ['high', 'medium', 'low', 'holiday']

function heldFrom<T>(raw: unknown, now: number, read: (value: unknown) => T | null): Held<T> | null {
  if (!isRecord(raw) || !isMoment(raw.at)) return null
  const value = read(raw.value)
  // A copy from later than now was kept while the clock was wrong: it is not newer than this moment.
  return value === null ? null : { value, at: Math.min(raw.at, now), error: null }
}

function readBars(value: unknown): Bar[] | null {
  if (!Array.isArray(value) || value.length > 20_000) return null
  const bars: Bar[] = []
  for (const item of value) {
    if (!isRecord(item) || !isMoment(item.t) || !finite(item.o) || !finite(item.h) || !finite(item.l) || !finite(item.c)) return null
    bars.push({ t: item.t, o: item.o, h: item.h, l: item.l, c: item.c })
  }
  return bars
}

function readEvents(value: unknown): EconEvent[] | null {
  if (!Array.isArray(value) || value.length > 4000) return null
  const events: EconEvent[] = []
  for (const item of value) {
    if (!isRecord(item) || !isMoment(item.at)) return null
    const { id, title, country, impact, forecast, previous, key } = item
    if (typeof id !== 'string' || typeof title !== 'string' || typeof country !== 'string' || typeof forecast !== 'string' || typeof previous !== 'string') return null
    if (!IMPACTS.includes(impact as Impact) || typeof key !== 'boolean') return null
    events.push({
      id,
      title,
      country,
      at: item.at,
      impact: impact as Impact,
      forecast,
      previous,
      key
    })
  }
  return events
}

/** A link as the feed reader would have kept it: a web address, or none. */
function webAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2100) return null
  return value === '' || /^https?:\/\//i.test(value) ? value : null
}

function readRelated(value: unknown): RelatedLink[] {
  if (!Array.isArray(value)) return []
  const related: RelatedLink[] = []
  for (const item of value.slice(0, 6)) {
    if (!isRecord(item)) continue
    const link = webAddress(item.link)
    if (typeof item.title === 'string' && typeof item.outlet === 'string' && link) related.push({ title: item.title.slice(0, 240), link, outlet: item.outlet.slice(0, 80) })
  }
  return related
}

function readItems(value: unknown): FeedItem[] | null {
  if (!Array.isArray(value) || value.length > 400) return null
  const items: FeedItem[] = []
  for (const item of value) {
    if (!isRecord(item) || !isMoment(item.at)) return null
    const { title, summary, category, weight, outlet, body, seen } = item
    const link = webAddress(item.link)
    if (typeof title !== 'string' || link === null || typeof summary !== 'string' || typeof category !== 'string') return null
    const related = readRelated(item.related)
    items.push({
      title,
      link,
      at: item.at,
      summary,
      category,
      ...(typeof outlet === 'string' && outlet !== '' ? { outlet: outlet.slice(0, 80) } : {}),
      ...(finite(weight) && weight > 0 && weight <= DECISION_WEIGHT ? { weight } : {}),
      ...(typeof body === 'string' && body !== '' ? { body: body.slice(0, 1200) } : {}),
      ...(related.length > 0 ? { related } : {}),
      ...(isMoment(seen) ? { seen } : {})
    })
  }
  return items
}

function readResults(value: unknown): Record<string, Result> {
  const results: Record<string, Result> = {}
  if (!isRecord(value)) return results
  for (const [id, item] of Object.entries(value).slice(0, 400)) {
    if (isRecord(item) && typeof item.actual === 'string' && typeof item.revised === 'string') results[id] = { actual: item.actual.slice(0, 40), revised: item.revised.slice(0, 40) }
  }
  return results
}

/** What is held with the newer bars in place of its end; nothing older than the feed's own reach. */
function joinBars<T extends Bar>(held: readonly T[], next: readonly T[]): T[] {
  const from = next[0]
  if (!from) return [...held]
  const oldest = next[next.length - 1]!.t - WIDE_DAYS * DAY_MS
  return [...held.filter((bar) => bar.t < from.t && bar.t >= oldest), ...next]
}

/** Resolves when `work` is done or `ms` have passed, whichever is first. */
function within(work: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    void work.finally(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

export class BiasService {
  private readonly state: BiasState = emptyState()
  private readonly pace: Pace
  /** The marks of the copy held of each source. */
  private readonly validators = new Map<string, Validators>()
  /** The sources being asked right now: none is asked twice at once. */
  private readonly flying = new Set<string>()
  /** Which of a tile's names the feed answered to, so the others are not asked again; and when the first of them was last tried. */
  private readonly answeredAs = new Map<string, { index: number; ownAt: number }>()
  /** When the contract on the map was last fetched as far back as the feed goes. */
  private readonly wideAt = new Map<string, number>()
  /** When the timer last came round. */
  private tickedAt: number | null = null
  /** When the News tab was last on screen. */
  private openedAt: number
  private pricesFrom = 0
  private cooldowns = 0
  private queue: Promise<void> = Promise.resolve()
  private savedAt = 0
  private dirty = false
  /** The contract the window last asked about: the one kept fresh in the background. */
  private symbol: MapSymbol = 'MES'
  /** When the window last asked for fresh numbers. */
  private watchedAt = Number.NEGATIVE_INFINITY
  /** Only original, completed bars of the contract itself, as far back as the feed went; and when it last answered. */
  private readonly history = new Map<string, NonNullable<BiasSnapshot['history']>>()
  private readonly historyAt = new Map<string, number>()
  /** The rate decision read from each statement (by its address); null while its page has not given one. */
  private readonly decisions = new Map<string, { decision: FomcDecision | null; tries: number }>()

  constructor(private readonly options: BiasOptions) {
    this.pace = new Pace(options.now)
    this.openedAt = options.now()
    this.load()
  }

  /** The snapshot for a contract. 'fresh' first fetches whatever is due; 'cached' answers from what is held. */
  async snapshot(request: BiasRequest): Promise<BiasSnapshot> {
    this.symbol = request.symbol
    if (request.mode === 'fresh') {
      this.watchedAt = this.options.now()
      this.openedAt = this.watchedAt
      // One refresh at a time: a second request waits, then finds nothing left to fetch.
      this.queue = this.queue.then(() => this.refresh(request.symbol)).catch(() => undefined)
      await this.queue
      // The connection came back with this very ask: everything else has been asked since.
      await this.queue
    }
    const history = request.history ? this.history.get(request.symbol) ?? [] : undefined
    return { ...buildSnapshot(this.state, request.symbol, this.options.now()), pending: this.flying.size, ...(history ? {history}: {}) }
  }

  /**
   * Called on a timer for as long as the app runs, so the view is already filled when it is
   * opened: fetches whatever is due for the contract last looked at. With nobody looking, prices
   * go at the slow pace; around a red-folder US release the headlines go at the quick one.
   */
  tick(): Promise<void> {
    const now = this.options.now()
    // The timer stood still for a while: the PC slept, and what failed before says nothing about now.
    if (this.tickedAt !== null && now - this.tickedAt > SLEPT_MS) this.pace.askAgain()
    this.tickedAt = now
    this.queue = this.queue
      .then(() => {
        this.pace.askDropped()
        return this.refresh(this.symbol)
      })
      .catch(() => undefined)
    return this.queue
  }

  /** The PC woke up, or he is back at it: what is due is asked now and not at the timer's next turn. */
  wake(): Promise<void> {
    this.pace.askAgain()
    return this.tick()
  }

  /** A red-folder US release is about to come out or just has. */
  private releaseNear(now: number): boolean {
    return (this.state.calendar.value ?? []).some((event) => event.impact === 'high' && event.country === 'USD' && now >= event.at - RELEASE_LEAD_MS && now <= event.at + RELEASE_TAIL_MS)
  }

  /** Within `ms` of `at`. A moment that is still to come (the clock was set back) is not. */
  private since(at: number | null | undefined, ms: number): boolean {
    const elapsed = this.options.now() - (at ?? Number.NEGATIVE_INFINITY)
    return elapsed >= 0 && elapsed < ms
  }

  /** Asks a source, and remembers that it is being asked until it has answered. */
  private ask(name: string, job: (began: number) => Promise<Outcome>): Promise<void> {
    this.flying.add(name)
    const began = this.options.now()
    return job(began)
      .then((outcome) => {
        this.pace.mark(name, outcome, began)
        this.pace.judge(this.probes())
        this.state.down = this.pace.down
      })
      .finally(() => this.flying.delete(name))
  }

  /** The contract on the map, the fast wire, and of the others the one that answered last: when none of them says anything, nothing will. */
  private probes(): string[] {
    const heldAt = (feed: FeedDef): number => this.state.feeds[feed.key]?.at ?? 0
    const last = FEEDS.filter((feed) => feed.optional).reduce((best, feed) => (heldAt(feed) > heldAt(best) ? feed : best))
    const names = [`feed:${MAIN_WIRE.key}`, `feed:${last.key}`]
    return this.pricesWait() ? names : [`minute:${this.symbol}`, ...names]
  }

  /** The price feed said "too many requests" and its time is not over. */
  private pricesWait(): boolean {
    const left = this.pricesFrom - this.options.now()
    // More than the longest wait there is: the clock was set back.
    return left > 0 && left <= COOLDOWN_STEPS_MIN[COOLDOWN_STEPS_MIN.length - 1]! * MINUTE_MS
  }

  private calendarDue(now: number): boolean {
    const today = ctParts(now)
    const covered = coversDay(this.state.calendar.value ?? [], today.day)
    const weekend = today.weekday === 0 || today.weekday === 6
    const every = covered || this.state.calendar.value === null ? CALENDAR_EVERY_MS : weekend ? CALENDAR_WEEKEND_MS : CALENDAR_MISSING_MS
    return this.pace.due('calendar', every, { soon: true, most: CALENDAR_MISSING_MS, mostLimited: CALENDAR_LIMITED_MS })
  }

  /** A statement is out and its page has not given the decision yet. */
  private statementWanted(now: number): boolean {
    return (this.state.feeds.fed?.value ?? []).some((item) => FOMC_STATEMENT_TITLE.test(item.title) && now - item.at < STATEMENT_WANTED_MS)
  }

  private feedDue(feed: FeedDef, now: number, watched: boolean, release: boolean, quiet: boolean): boolean {
    const main = feed.key === MAIN_WIRE.key
    // Its usual pace by whether anybody is looking; around a release its quick one where that is quicker.
    let every = watched ? feed.openMs : quiet ? Math.max(feed.everyMs, main ? QUIET_WIRE_MS : QUIET_FEED_MS) : feed.everyMs
    if (release) every = Math.min(feed.hotMs, every)
    if (feed.key === 'fed' && this.statementWanted(now)) every = Math.min(every, STATEMENT_EVERY_MS)
    const name = `feed:${feed.key}`
    const most = release && (main || feed.key === 'fed') ? RELEASE_WAIT_MS : main ? MOST_WAIT_MS : undefined
    if (this.pace.due(name, every, { soon: main, ...(most === undefined ? {} : { most }) })) return true
    if (feed.hourlyAtMs === undefined || quiet || this.state.feeds[feed.key]?.error) return false
    // A feed that is put together by the hour: asked once more as soon as the new one is there.
    const rebuilt = Math.floor((now - feed.hourlyAtMs) / HOUR_MS) * HOUR_MS + feed.hourlyAtMs
    return this.pace.tried(name) < rebuilt
  }

  private refresh(symbol: MapSymbol): Promise<void> {
    const now = this.options.now()
    const jobs: Promise<void>[] = []
    const add = (name: string, job: () => Promise<Outcome>): void => {
      if (!this.flying.has(name)) jobs.push(this.ask(name, job))
    }
    const minute = `minute:${symbol}`
    const loaders = new Map<string, () => Promise<Outcome>>([[minute, () => this.loadBars(tileDef(symbol), '1m')], ...FEEDS.map((feed): [string, () => Promise<Outcome>] => [`feed:${feed.key}`, () => this.loadFeed(feed)])])
    // Nothing has answered for a while: the few that would tell are asked at every turn, and while there is no connection no others.
    if (this.pace.suspect) for (const name of this.probes()) if (this.pace.probeDue(name)) add(name, loaders.get(name)!)
    if (!this.pace.down) this.askWhatIsDue(symbol, now, add, loaders)
    if (jobs.length === 0) return Promise.resolve()
    const done = Promise.all(jobs)
      .then(() => {
        this.dirty = true
        this.save()
      })
      .catch(() => undefined)
    return within(done, this.options.waitMs ?? WAIT_FOR_MS)
  }

  private askWhatIsDue(symbol: MapSymbol, now: number, add: (name: string, job: () => Promise<Outcome>) => void, loaders: ReadonlyMap<string, () => Promise<Outcome>>): void {
    const watched = this.since(this.watchedAt, WATCHED_FOR_MS)
    const unused = !this.since(this.openedAt, UNUSED_AFTER_MS)
    const release = !unused && this.releaseNear(now)
    // An hour on each side of the session, and the daily break between two of them, count as open.
    const trading = [0, -HOUR_MS, HOUR_MS].some((near) => marketOpen(now + near))
    const quiet = !watched && !release && (unused || !trading)
    if (this.calendarDue(now)) add('calendar', () => this.loadCalendar())
    for (const feed of FEEDS) {
      const name = `feed:${feed.key}`
      if (this.feedDue(feed, now, watched, release, quiet)) add(name, loaders.get(name)!)
    }
    const events = this.state.calendar.value ?? []
    for (const agency of AGENCIES) {
      const name = `agency:${agency.key}`
      if (agencyWanted(agency, events, (event) => this.state.results[event.id] !== undefined, now) && this.pace.due(name, AGENCY_EVERY_MS)) add(name, () => this.loadAgency(agency))
    }
    if (this.pricesWait()) return
    // Prices that no longer move are not fetched every minute, whoever is looking.
    const quick = (release || watched) && trading
    const slow = !quiet ? BACKGROUND_EVERY_MS : trading ? UNUSED_PRICES_MS : QUIET_PRICES_MS
    const mapEvery = quick ? MAP_EVERY_MS : slow
    const tileEvery = quick ? TILE_EVERY_MS : slow
    const minute = `minute:${symbol}`
    if (this.pace.due(minute, mapEvery, { soon: true, most: MOST_WAIT_MS })) add(minute, loaders.get(minute)!)
    // A contract that was on the map a moment ago has fresher bars than its tile would get: it waits its turn.
    const fresh = (def: PriceDef): boolean => (def.key === 'MES' || def.key === 'MNQ') && this.since(this.state.minute[def.key]?.at, tileEvery)
    const waiting = TILES.filter((def) => def.key !== symbol && !this.flying.has(`tile:${def.key}`) && !fresh(def) && this.pace.due(`tile:${def.key}`, tileEvery)).sort(
      (a, b) => this.pace.tried(`tile:${a.key}`) - this.pace.tried(`tile:${b.key}`)
    )
    // Tiles with nothing to show yet are all fetched; after that two a turn, the longest-waiting first.
    const empty = waiting.filter((def) => !this.state.tiles[def.key]?.value)
    for (const def of empty.length > 0 ? empty : waiting.slice(0, 2)) add(`tile:${def.key}`, () => this.loadBars(def, '5m'))
    // The month of hourly bars behind the chart's read, for both indexes.
    for (const key of MAP_SYMBOLS) {
      const name = `hour:${key}`
      if (this.pace.due(name, watched ? HOURLY_EVERY_MS : HOURLY_BACKGROUND_MS)) add(name, () => this.loadBars(tileDef(key), '60m'))
    }
  }

  /** The completed one-minute bars held of a contract, and when the feed last gave them: what the kept days are made of (candleKeeper.ts). */
  minutes(symbol: MapSymbol): { bars: readonly Bar[]; at: number } | null {
    const bars = this.history.get(symbol)
    const at = this.historyAt.get(symbol)
    return bars && bars.length > 0 && at !== undefined ? { bars, at } : null
  }

  /**
   * One-minute bars of one contract between two moments, for a day that is not held. 'none': the
   * feed has nothing under that name for it. 'later': it did not say; its "too many requests" is
   * shared with every other price, in both directions.
   */
  async minutesBetween(name: string, from: number, to: number): Promise<{ bars: Bar[] } | 'none' | 'later'> {
    if (this.pricesWait() || this.pace.down) return 'later'
    let got = await this.get(spanUrl(name, from, to))
    if (!got.ok && (got.status === 0 || got.status >= 500)) got = await this.get(spanUrl(name, from, to, 2))
    if (!got.ok) {
      if (got.status === 429) this.coolDown()
      return got.status === 404 || got.status === 400 || got.status === 422 ? 'none' : 'later'
    }
    let json: unknown = null
    try {
      json = JSON.parse('body' in got ? got.body : '')
    } catch {
      return 'later'
    }
    this.cooldowns = 0
    const bars = parseChart(json, true)
    return bars && bars.length > 0 ? { bars } : 'none'
  }

  /** Something answered. When there was no connection until now, everything is asked at once and not at the timer's next turn. */
  private heard(): void {
    if (!this.pace.heard()) return
    this.state.down = null
    void this.tick()
  }

  /** `source`: the name of what is held from it, when an answer of "still the same" is of use. */
  private async get(url: string, source?: string): Promise<Got> {
    if (!isAllowedUrl(url)) return { ok: false, status: 0, error: 'is not an address this app asks' }
    try {
      const held = source === undefined ? undefined : this.validators.get(source)
      const answer = await this.options.fetchText(url, FETCH_TIMEOUT_MS, held)
      this.heard()
      if (answer.status === 304 && held) return { ok: true, same: true }
      if (answer.status === 200) {
        if (answer.body.length > MAX_BODY_CHARS) return { ok: false, status: 200, error: 'sent more than expected' }
        if (source !== undefined) {
          if (answer.etag || answer.modified) this.validators.set(source, { ...(answer.etag ? { etag: answer.etag } : {}), ...(answer.modified ? { modified: answer.modified } : {}) })
          else this.validators.delete(source)
        }
        return { ok: true, body: answer.body }
      }
      if (answer.status === 429)
        return {
          ok: false,
          status: 429,
          error: 'is limiting requests; trying again in a few minutes'
        }
      return {
        ok: false,
        status: answer.status,
        error: `answered with an error (${answer.status})`
      }
    } catch (error) {
      const slow = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      return {
        ok: false,
        status: 0,
        error: slow ? 'took too long to answer' : 'could not be reached'
      }
    }
  }

  /** What is held of a source after a try that gave nothing: the last good answer, why this one failed, and since when they have. */
  private failed<T extends Held<unknown>>(before: T, error: string): T {
    return { ...before, error, since: before.error !== null && before.since !== undefined ? before.since : this.options.now() }
  }

  private async loadCalendar(): Promise<Outcome> {
    const got = await this.get(CALENDAR_URL, 'calendar')
    const before = this.state.calendar
    if (!got.ok) {
      this.state.calendar = this.failed(before, got.error)
      return outcomeOf(got)
    }
    if ('same' in got) {
      this.state.calendar = { value: before.value, at: this.options.now(), error: null }
      return 'ok'
    }
    let events: EconEvent[] = []
    try {
      events = parseCalendar(JSON.parse(got.body))
    } catch {
      events = []
    }
    // A week with no releases at all is not a week: the answer was something else.
    if (events.length === 0) {
      this.validators.delete('calendar')
      this.state.calendar = this.failed(before, UNREADABLE)
      return 'refused'
    }
    this.state.calendar = { value: events, at: this.options.now(), error: null }
    this.keepResults()
    return 'ok'
  }

  private async loadFeed(feed: FeedDef): Promise<Outcome> {
    const name = `feed:${feed.key}`
    const got = await this.get(feed.url, name)
    const before = this.state.feeds[feed.key] ?? { value: null, at: null, error: null }
    const same = got.ok && 'same' in got && before.value !== null
    const items = got.ok && !('same' in got) ? parseFeed(got.body) : []
    // An entry is new to him from the moment it came in here; the first copy of a feed holds what was there before he looked.
    const now = this.options.now()
    const known = new Map((before.value ?? []).map((item) => [itemKey(item), item.seen ?? item.at]))
    for (const item of items) item.seen = known.get(itemKey(item)) ?? (before.value === null ? Math.min(item.at, now) : now)
    // Also when the feed itself has nothing new or does not answer: the statement it told of may have a page by now.
    if (feed.key === 'fed') await this.readDecisions(items.length > 0 ? items : (before.value ?? []))
    if (items.length === 0 && !same) {
      this.validators.delete(name)
      this.state.feeds[feed.key] = this.failed(before, got.ok ? UNREADABLE : got.error)
      return got.ok ? 'refused' : outcomeOf(got)
    }
    this.state.feeds[feed.key] = { value: same ? before.value : items, at: this.options.now(), error: null }
    if (!same && items.some((item) => item.title.includes('Actual'))) this.keepResults()
    return 'ok'
  }

  /** What came out is kept beside the calendar: the wire's own line of it is gone from its feed within the hour. */
  private keepResults(): void {
    const all = knownResults(this.state)
    const kept: Record<string, Result> = {}
    for (const event of this.state.calendar.value ?? []) if (all[event.id]) kept[event.id] = all[event.id]!
    this.state.results = kept
  }

  private async loadAgency(agency: AgencyDef): Promise<Outcome> {
    const name = `agency:${agency.key}`
    const got = await this.get(agency.url, name)
    if (!got.ok) return outcomeOf(got)
    if ('same' in got) return 'ok'
    const figures = agencyFigures(agency, got.body)
    this.state.agencies = [...this.state.agencies.filter((figure) => figure.source !== agency.label), ...figures]
    this.keepResults()
    return 'ok'
  }

  /**
   * The Fed's feed only says that a statement is out. Its page is read once, and the entry then
   * carries the decision itself ("Fed holds rates at …") with the statement's sentence under it.
   */
  private async readDecisions(items: FeedItem[]): Promise<void> {
    const now = this.options.now()
    for (const item of items) {
      if (!FOMC_STATEMENT_TITLE.test(item.title) || now - item.at > STATEMENT_MAX_AGE_MS || !isAllowedUrl(item.link)) continue
      let known = this.decisions.get(item.link)
      if (!known || (known.decision === null && known.tries < STATEMENT_TRIES)) {
        const got = await this.get(item.link)
        // A page that came and could not be read is tried a few times. One that did not come does
        // not count while the release is new: the site is at its busiest right then.
        const counts = got.ok || now - item.at > STATEMENT_WANTED_MS
        known = { decision: got.ok && 'body' in got ? readFomcDecision(got.body) : null, tries: (known?.tries ?? 0) + (counts ? 1 : 0) }
        this.decisions.set(item.link, known)
      }
      if (known.decision) {
        item.title = known.decision.title
        item.summary = known.decision.sentence
        item.weight = DECISION_WEIGHT
      }
    }
  }

  /** The price feed said "too many requests": every price waits. Several prices refused in the same turn count once. */
  private coolDown(): void {
    const now = this.options.now()
    if (this.pricesWait()) return
    const minutes = COOLDOWN_STEPS_MIN[Math.min(this.cooldowns, COOLDOWN_STEPS_MIN.length - 1)]!
    this.cooldowns++
    this.pricesFrom = now + minutes * MINUTE_MS
  }

  /** The chart data under one of the feed's names. The feed has two hosts: when the first is down, the second is tried once. */
  private async getChart(symbol: string, interval: '1m' | '5m' | '60m', days?: number): Promise<Got> {
    const got = await this.get(chartUrl(symbol, interval, 1, days))
    return !got.ok && (got.status === 0 || got.status >= 500) ? this.get(chartUrl(symbol, interval, 2, days)) : got
  }

  private async loadBars(def: PriceDef, interval: '1m' | '5m' | '60m'): Promise<Outcome> {
    const slots = (interval === '1m' ? this.state.minute : interval === '5m' ? this.state.tiles : this.state.hourly) as Partial<Record<TileKey, HeldBars>>
    const before: HeldBars = slots[def.key] ?? { value: null, at: null, error: null, standIn: null }
    const as = this.answeredAs.get(def.key)
    // A stand-in answers for its contract only until that one answers again.
    const first = as && this.since(as.ownAt, OWN_NAME_EVERY_MS) ? as.index : 0
    // The contract on the map is fetched as far back as the feed goes at the start and once an hour; in between the usual five days are put in place of the end of it.
    const wide = interval === '1m' && !this.since(this.wideAt.get(def.key), WIDE_EVERY_MS)
    let error = 'could not be reached'
    let outcome: Outcome = 'refused'
    for (let index = first; index < def.symbols.length; index++) {
      const symbol = def.symbols[index]!
      let got = await this.getChart(symbol, interval, wide ? WIDE_DAYS : undefined)
      if (wide && !got.ok && (got.status === 400 || got.status === 422)) got = await this.getChart(symbol, interval)
      const own = index === 0
      // One slip of the feed does not put another contract on the map: what is held of this one is good for a few minutes.
      const keepsOwn = own && before.value !== null && before.standIn === null && this.since(before.at, OWN_BARS_KEPT_MS)
      if (!got.ok) {
        error = got.error
        outcome = outcomeOf(got)
        if (got.status === 429) {
          this.coolDown()
          break
        }
        // An unknown name (404, or 400 from this feed) falls through to the next one; anything else ends the try.
        if ((got.status === 404 || got.status === 400) && !keepsOwn) continue
        break
      }
      let json: unknown = null
      try {
        json = JSON.parse('body' in got ? got.body : '')
      } catch {
        json = null
      }
      const bars = parseChart(json)
      if (!bars || bars.length === 0) {
        error = 'sent no prices'
        outcome = 'refused'
        if (keepsOwn) break
        continue
      }
      const standIn = def.standIns[index] ?? null
      this.answeredAs.set(def.key, { index, ownAt: first === 0 ? this.options.now() : as!.ownAt })
      this.cooldowns = 0
      if (interval === '1m') {
        if (wide) this.wideAt.set(def.key, this.options.now())
        // Never relabel the full-size fallback as the selected micro contract: the history waits for its own.
        // The latest interval is dropped, which may be partial even on a delayed feed; not when it is
        // so old that nothing can come to it any more (the last minute before a close).
        const newest = bars[bars.length - 1]!.t
        const now = this.options.now()
        if (standIn === null) {
          const completed = (parseChart(json, true) ?? []).filter((bar) => bar.t + MINUTE_MS <= now && (bar.t + MINUTE_MS <= newest || bar.t + MINUTE_MS + FEED_BEHIND_MS <= now))
          this.history.set(def.key, joinBars(wide ? [] : (this.history.get(def.key) ?? []), completed))
          this.historyAt.set(def.key, now)
        }
      }
      slots[def.key] = {
        value: interval === '1m' && !wide && before.value !== null && before.standIn === standIn ? joinBars(before.value, bars) : bars,
        at: this.options.now(),
        error: null,
        standIn
      }
      return 'ok'
    }
    slots[def.key] = this.failed(before, error)
    return outcome
  }

  private load(): void {
    const file = this.options.cacheFile
    if (!file) return
    try {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      const now = this.options.now()
      if (!isRecord(raw) || raw.v !== CACHE_VERSION) return
      const calendar = heldFrom(raw.calendar, now, readEvents)
      if (calendar) this.state.calendar = calendar
      if (isRecord(raw.feeds)) {
        for (const feed of FEEDS) {
          const held = heldFrom(raw.feeds[feed.key], now, readItems)
          if (held) this.state.feeds[feed.key] = held
        }
      }
      this.state.results = readResults(raw.results)
      if (isMoment(raw.openedAt)) this.openedAt = Math.min(raw.openedAt, now)
      if (isRecord(raw.tiles)) {
        for (const def of TILES) {
          const slot = raw.tiles[def.key]
          const held = heldFrom(slot, now, readBars)
          if (held)
            this.state.tiles[def.key] = {
              ...held,
              standIn: isRecord(slot) && typeof slot.standIn === 'string' ? slot.standIn.slice(0, 80) : null
            }
        }
      }
      for (const held of [this.state.calendar, ...Object.values(this.state.feeds), ...Object.values(this.state.tiles)]) if (held?.at) this.pace.remember(held.at)
    } catch {
      // No file yet, or one that cannot be read: the view starts empty and fetches.
    }
  }

  /** Writes what is held, at most every few minutes. The one-minute bars are not kept: they are large and a minute old at once. */
  private save(): void {
    const file = this.options.cacheFile
    const now = this.options.now()
    if (!file || !this.dirty || Math.abs(now - this.savedAt) < SAVE_EVERY_MS) return
    this.savedAt = now
    this.dirty = false
    const keep = <T>(held: Held<T> | undefined): { at: number; value: T } | null => (held && held.value !== null && held.at !== null ? { at: held.at, value: held.value } : null)
    const tiles: Record<string, unknown> = {}
    for (const def of TILES) {
      const held = this.state.tiles[def.key]
      const kept = keep(held)
      if (kept) tiles[def.key] = { ...kept, standIn: held?.standIn ?? null }
    }
    const feeds: Record<string, unknown> = {}
    for (const feed of FEEDS) feeds[feed.key] = keep(this.state.feeds[feed.key])
    try {
      mkdirSync(dirname(file), { recursive: true })
      const temp = `${file}.tmp`
      writeFileSync(
        temp,
        JSON.stringify({
          v: CACHE_VERSION,
          calendar: keep(this.state.calendar),
          feeds,
          tiles,
          // Read by this version on; an older one passes over them.
          results: this.state.results,
          openedAt: this.openedAt
        })
      )
      renameSync(temp, file)
    } catch {
      // The copy is a convenience: a disk that will not take it changes nothing on screen.
    }
  }
}
