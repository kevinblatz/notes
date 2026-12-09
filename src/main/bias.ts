/**
 * The Bias view's sources: fetched here, read by the shared code, handed to the window as one
 * snapshot. This is the only part of the app that goes online, and only while the Bias view asks.
 *
 * - The window names a contract (MES or MNQ) and nothing else. Every address is built from
 *   `@shared/bias/sources`, and one that is not on its list is refused before any request.
 * - Each source has its own pace (the calendar hourly, headlines every few minutes, the contract
 *   on the map every minute, the other tiles in turn). A source that fails is asked less often,
 *   and what it last gave stays on show with the reason it failed.
 * - Nothing is sent but the request itself: no cookies, no account, nothing about him.
 * - What was last fetched (calendar, headlines, tiles) is kept in a small file beside the notes,
 *   so the view has something to show the moment it opens.
 *
 * No Electron imports: the caller says how to fetch, what time it is and where the file lives.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseCalendar } from '@shared/bias/calendar'
import { MINUTE_MS } from '@shared/bias/clock'
import { FOMC_STATEMENT_TITLE, readFomcDecision, type FomcDecision } from '@shared/bias/fed'
import { parseFeed, type FeedItem } from '@shared/bias/news'
import { parseChart } from '@shared/bias/quotes'
import { buildSnapshot, emptyState, type BiasState, type Held, type HeldBars } from '@shared/bias/snapshot'
import { CALENDAR_EVERY_MS, CALENDAR_URL, chartUrl, FEEDS, isAllowedUrl, MAP_EVERY_MS, TILE_EVERY_MS, TILES, tileDef, type FeedDef, type PriceDef } from '@shared/bias/sources'
import type { Bar, BiasRequest, BiasSnapshot, EconEvent, Impact, MapSymbol, TileKey } from '@shared/bias/types'

export interface Fetched {
  status: number
  body: string
}
/** Fetch an address as text. Rejects when nothing answers; the error's name is "TimeoutError" when it took too long. */
export type FetchText = (url: string, timeoutMs: number) => Promise<Fetched>

export const FETCH_TIMEOUT_MS = 9000
const MAX_BODY_CHARS = 6_000_000
const SAVE_EVERY_MS = 30_000
/** With nobody looking, prices are fetched at this pace. */
const BACKGROUND_EVERY_MS = 5 * MINUTE_MS
/** How long after the window last asked the quick pace for prices is kept. */
const WATCHED_FOR_MS = 90_000
/** Around a red-folder US release (two minutes before it to twenty after) the headlines are asked this often. */
const RELEASE_FEED_EVERY_MS = 30_000
const RELEASE_LEAD_MS = 2 * MINUTE_MS
const RELEASE_TAIL_MS = 20 * MINUTE_MS
/** How old a statement may be for its decision still to be read, and how often a page that would not read is tried. */
const STATEMENT_MAX_AGE_MS = 48 * 60 * MINUTE_MS
const STATEMENT_TRIES = 4
/** What a rate decision counts for among the headlines: more than any topic, so it leads while it is fresh. */
const DECISION_WEIGHT = 20
const CACHE_VERSION = 1
/** How long the price feed is left alone after it says "too many requests": doubled each time, up to half an hour. */
const COOLDOWN_STEPS_MIN = [2, 4, 8, 16, 30]

type Got = { ok: true; body: string } | { ok: false; status: number; error: string }

interface Attempt {
  tried: number
  fails: number
}

export interface BiasOptions {
  fetchText: FetchText
  now: () => number
  /** Where what was last fetched is kept; null keeps nothing. */
  cacheFile: string | null
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const IMPACTS: readonly Impact[] = ['high', 'medium', 'low', 'holiday']

function heldFrom<T>(raw: unknown, read: (value: unknown) => T | null): Held<T> | null {
  if (!isRecord(raw) || !finite(raw.at)) return null
  const value = read(raw.value)
  return value === null ? null : { value, at: raw.at, error: null }
}

function readBars(value: unknown): Bar[] | null {
  if (!Array.isArray(value) || value.length > 20_000) return null
  const bars: Bar[] = []
  for (const item of value) {
    if (!isRecord(item) || !finite(item.t) || !finite(item.o) || !finite(item.h) || !finite(item.l) || !finite(item.c)) return null
    bars.push({ t: item.t, o: item.o, h: item.h, l: item.l, c: item.c })
  }
  return bars
}

function readEvents(value: unknown): EconEvent[] | null {
  if (!Array.isArray(value) || value.length > 4000) return null
  const events: EconEvent[] = []
  for (const item of value) {
    if (!isRecord(item) || !finite(item.at)) return null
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

function readItems(value: unknown): FeedItem[] | null {
  if (!Array.isArray(value) || value.length > 400) return null
  const items: FeedItem[] = []
  for (const item of value) {
    if (!isRecord(item) || !finite(item.at)) return null
    const { title, link, summary, category, weight } = item
    if (typeof title !== 'string' || typeof link !== 'string' || typeof summary !== 'string' || typeof category !== 'string') return null
    items.push({ title, link, at: item.at, summary, category, ...(finite(weight) && weight > 0 && weight <= DECISION_WEIGHT ? { weight } : {}) })
  }
  return items
}

export class BiasService {
  private readonly state: BiasState = emptyState()
  private readonly attempts = new Map<string, Attempt>()
  /** Which of a tile's names the feed answered to, so the others are not asked again. */
  private readonly answeredAs = new Map<string, number>()
  private pricesFrom = 0
  private cooldowns = 0
  private queue: Promise<void> = Promise.resolve()
  private savedAt = 0
  private dirty = false
  /** The contract the window last asked about: the one kept fresh in the background. */
  private symbol: MapSymbol = 'MES'
  /** When the window last asked for fresh numbers. */
  private watchedAt = Number.NEGATIVE_INFINITY
  /** The rate decision read from each statement (by its address); null while its page has not given one. */
  private readonly decisions = new Map<string, { decision: FomcDecision | null; tries: number }>()

  constructor(private readonly options: BiasOptions) {
    this.load()
  }

  /** The snapshot for a contract. 'fresh' first fetches whatever is due; 'cached' answers from what is held. */
  async snapshot(request: BiasRequest): Promise<BiasSnapshot> {
    this.symbol = request.symbol
    if (request.mode === 'fresh') {
      this.watchedAt = this.options.now()
      // One refresh at a time: a second request waits, then finds nothing left to fetch.
      this.queue = this.queue.then(() => this.refresh(request.symbol)).catch(() => undefined)
      await this.queue
    }
    return buildSnapshot(this.state, request.symbol, this.options.now())
  }

  /**
   * Called on a timer for as long as the app runs, so the view is already filled when it is
   * opened: fetches whatever is due for the contract last looked at. With nobody looking, prices
   * go at the slow pace; around a red-folder US release the headlines go at the quick one.
   */
  tick(): Promise<void> {
    this.queue = this.queue.then(() => this.refresh(this.symbol)).catch(() => undefined)
    return this.queue
  }

  /** A red-folder US release is about to come out or just has. */
  private releaseNear(now: number): boolean {
    return (this.state.calendar.value ?? []).some((event) => event.impact === 'high' && event.country === 'USD' && now >= event.at - RELEASE_LEAD_MS && now <= event.at + RELEASE_TAIL_MS)
  }

  private due(name: string, everyMs: number): boolean {
    const attempt = this.attempts.get(name)
    if (!attempt) return true
    // After a failure the wait doubles each time, up to eight times the usual pace.
    return this.options.now() - attempt.tried >= everyMs * Math.min(8, 2 ** attempt.fails)
  }

  private mark(name: string, ok: boolean): void {
    const before = this.attempts.get(name)
    this.attempts.set(name, {
      tried: this.options.now(),
      fails: ok ? 0 : (before?.fails ?? 0) + 1
    })
  }

  private async refresh(symbol: MapSymbol): Promise<void> {
    const now = this.options.now()
    const jobs: Promise<void>[] = []
    if (this.due('calendar', CALENDAR_EVERY_MS)) jobs.push(this.loadCalendar())
    const release = this.releaseNear(now)
    const quick = release || now - this.watchedAt < WATCHED_FOR_MS
    const mapEvery = quick ? MAP_EVERY_MS : BACKGROUND_EVERY_MS
    const tileEvery = quick ? TILE_EVERY_MS : BACKGROUND_EVERY_MS
    for (const feed of FEEDS) if (this.due(`feed:${feed.key}`, release ? Math.min(feed.everyMs, RELEASE_FEED_EVERY_MS) : feed.everyMs)) jobs.push(this.loadFeed(feed))
    if (now >= this.pricesFrom) {
      if (this.due(`minute:${symbol}`, mapEvery)) jobs.push(this.loadBars(`minute:${symbol}`, tileDef(symbol), '1m'))
      const tried = (def: PriceDef): number => this.attempts.get(`tile:${def.key}`)?.tried ?? 0
      // A contract that was on the map a moment ago has fresher bars than its tile would get: it waits its turn.
      const fresh = (def: PriceDef): boolean => {
        const at = def.key === 'MES' || def.key === 'MNQ' ? this.state.minute[def.key]?.at : null
        return typeof at === 'number' && now - at < tileEvery
      }
      const waiting = TILES.filter((def) => def.key !== symbol && !fresh(def) && this.due(`tile:${def.key}`, tileEvery)).sort((a, b) => tried(a) - tried(b))
      // Tiles with nothing to show yet are all fetched; after that two a turn, the longest-waiting first.
      const empty = waiting.filter((def) => !this.state.tiles[def.key]?.value)
      for (const def of empty.length > 0 ? empty : waiting.slice(0, 2)) jobs.push(this.loadBars(`tile:${def.key}`, def, '5m'))
    }
    if (jobs.length === 0) return
    await Promise.all(jobs)
    this.dirty = true
    this.save()
  }

  private async get(url: string): Promise<Got> {
    if (!isAllowedUrl(url)) return { ok: false, status: 0, error: 'is not an address this app asks' }
    try {
      const answer = await this.options.fetchText(url, FETCH_TIMEOUT_MS)
      if (answer.status === 200) return answer.body.length > MAX_BODY_CHARS ? { ok: false, status: 200, error: 'sent more than expected' } : { ok: true, body: answer.body }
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

  private async loadCalendar(): Promise<void> {
    const got = await this.get(CALENDAR_URL)
    let events: EconEvent[] | null = null
    let error = got.ok ? null : got.error
    if (got.ok) {
      try {
        events = parseCalendar(JSON.parse(got.body))
      } catch {
        events = null
      }
      // A week with no releases at all is not a week: the answer was something else.
      if (!events || events.length === 0) {
        events = null
        error = 'sent something that could not be read'
      }
    }
    this.mark('calendar', events !== null)
    this.state.calendar = events ? { value: events, at: this.options.now(), error: null } : { ...this.state.calendar, error }
  }

  private async loadFeed(feed: FeedDef): Promise<void> {
    const got = await this.get(feed.url)
    const items = got.ok ? parseFeed(got.body) : []
    if (feed.key === 'fed') await this.readDecisions(items)
    const ok = items.length > 0
    this.mark(`feed:${feed.key}`, ok)
    const before = this.state.feeds[feed.key] ?? {
      value: null,
      at: null,
      error: null
    }
    this.state.feeds[feed.key] = ok
      ? { value: items, at: this.options.now(), error: null }
      : {
          ...before,
          error: got.ok ? 'sent something that could not be read' : got.error
        }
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
        known = { decision: got.ok ? readFomcDecision(got.body) : null, tries: (known?.tries ?? 0) + 1 }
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
    if (now < this.pricesFrom) return
    const minutes = COOLDOWN_STEPS_MIN[Math.min(this.cooldowns, COOLDOWN_STEPS_MIN.length - 1)]!
    this.cooldowns++
    this.pricesFrom = now + minutes * MINUTE_MS
  }

  private async loadBars(name: string, def: PriceDef, interval: '1m' | '5m'): Promise<void> {
    const slots = interval === '1m' ? this.state.minute : this.state.tiles
    const before: HeldBars = (slots as Partial<Record<TileKey, HeldBars>>)[def.key] ?? { value: null, at: null, error: null, standIn: null }
    const put = (next: HeldBars): void => {
      ;(slots as Partial<Record<TileKey, HeldBars>>)[def.key] = next
    }
    const first = this.answeredAs.get(def.key) ?? 0
    let error = 'could not be reached'
    for (let index = first; index < def.symbols.length; index++) {
      const symbol = def.symbols[index]!
      let got = await this.get(chartUrl(symbol, interval, 1))
      // The feed has two hosts: when the first is down, the second is tried once.
      if (!got.ok && (got.status === 0 || got.status >= 500)) got = await this.get(chartUrl(symbol, interval, 2))
      if (!got.ok) {
        error = got.error
        if (got.status === 429) {
          this.coolDown()
          break
        }
        // An unknown name (404, or 400 from this feed) falls through to the next one; anything else ends the try.
        if (got.status === 404 || got.status === 400) continue
        break
      }
      let bars: Bar[] | null = null
      try {
        bars = parseChart(JSON.parse(got.body))
      } catch {
        bars = null
      }
      if (!bars || bars.length === 0) {
        error = 'sent no prices'
        continue
      }
      this.answeredAs.set(def.key, index)
      this.cooldowns = 0
      this.mark(name, true)
      put({
        value: bars,
        at: this.options.now(),
        error: null,
        standIn: def.standIns[index] ?? null
      })
      return
    }
    this.mark(name, false)
    put({ ...before, error })
  }

  private load(): void {
    const file = this.options.cacheFile
    if (!file) return
    try {
      const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isRecord(raw) || raw.v !== CACHE_VERSION) return
      const calendar = heldFrom(raw.calendar, readEvents)
      if (calendar) this.state.calendar = calendar
      if (isRecord(raw.feeds)) {
        for (const feed of FEEDS) {
          const held = heldFrom(raw.feeds[feed.key], readItems)
          if (held) this.state.feeds[feed.key] = held
        }
      }
      if (isRecord(raw.tiles)) {
        for (const def of TILES) {
          const slot = raw.tiles[def.key]
          const held = heldFrom(slot, readBars)
          if (held)
            this.state.tiles[def.key] = {
              ...held,
              standIn: isRecord(slot) && typeof slot.standIn === 'string' ? slot.standIn.slice(0, 80) : null
            }
        }
      }
    } catch {
      // No file yet, or one that cannot be read: the view starts empty and fetches.
    }
  }

  /** Writes what is held, at most every half minute. The one-minute bars are not kept: they are large and a minute old at once. */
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
          tiles
        })
      )
      renameSync(temp, file)
    } catch {
      // The copy is a convenience: a disk that will not take it changes nothing on screen.
    }
  }
}
