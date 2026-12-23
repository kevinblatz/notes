/**
 * The Bias view's fetching (src/main/bias.ts) against a stand-in network: what it asks, how often,
 * what it does when a source fails, and what it keeps on disk. Nothing here goes online, and every
 * answer is made up (tests/e2e/bias-data.ts).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MINUTE_MS } from '@shared/bias/clock'
import { CALENDAR_URL, FEEDS, isAllowedUrl } from '@shared/bias/sources'
import { BiasService, type Fetched } from '../../../src/main/bias'
import { chartJson, DECISION_AT, decisionStandIns, feedXml, frontPageStandIn, MES_BARS, NOW, standIns, wireStandIn } from '../../e2e/bias-data'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

interface World {
  service: BiasService
  asked: string[]
  answers: Record<string, Fetched | Error>
  clock: { now: number }
  cacheFile: string | null
}

/** A service whose network is `answers`: the first key an address contains answers it; no key, no connection. */
function world(options: { answers?: Record<string, Fetched | Error>; cache?: boolean; cacheFile?: string } = {}): World {
  const answers: Record<string, Fetched | Error> = options.answers ?? standIns()
  const asked: string[] = []
  const clock = { now: NOW }
  let cacheFile: string | null = options.cacheFile ?? null
  if (options.cache && !cacheFile) {
    const dir = mkdtempSync(join(tmpdir(), 'tn-bias-'))
    dirs.push(dir)
    cacheFile = join(dir, 'bias-cache.json')
  }
  const service = new BiasService({
    now: () => clock.now,
    cacheFile,
    fetchText: async (url) => {
      asked.push(url)
      const key = Object.keys(answers).find((part) => url.includes(part))
      const answer = key === undefined ? new Error('no connection') : answers[key]!
      if (answer instanceof Error) throw answer
      return answer
    }
  })
  return { service, asked, answers, clock, cacheFile }
}

const prices = (asked: readonly string[]): string[] => asked.filter((url) => url.includes('finance.yahoo.com')).map((url) => decodeURIComponent(url.split('/chart/')[1]!.split('&')[0]!))
const source = (snapshot: { sources: Array<{ key: string; at: number | null; error: string | null; label: string }> }, key: string) => snapshot.sources.find((item) => item.key === key)!

describe('the Bias view\'s fetching', () => {
  it('asks every source the first time, and only its own addresses', async () => {
    const { service, asked } = world()
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    // The calendar and every feed on the list, each once.
    expect(asked.filter((url) => !url.includes('finance.yahoo.com')).sort()).toEqual([CALENDAR_URL, ...FEEDS.map((feed) => feed.url)].sort())
    expect(asked.every((url) => isAllowedUrl(url))).toBe(true)
    // One-minute bars for the contract on the map, five-minute bars for each other tile.
    expect(prices(asked).filter((item) => item.includes('interval=1m'))).toEqual(['MES=F?interval=1m'])
    expect(prices(asked).filter((item) => item.includes('interval=5m')).sort()).toEqual(['CL=F?interval=5m', 'DX-Y.NYB?interval=5m', 'GC=F?interval=5m', 'MNQ=F?interval=5m', '^TNX?interval=5m', '^VIX?interval=5m'])
    // And a month of hourly bars for the two indexes, for the chart's read.
    expect(prices(asked).filter((item) => item.includes('interval=60m')).sort()).toEqual(['MES=F?interval=60m', 'MNQ=F?interval=60m'])
    expect(asked.filter((url) => url.includes('interval=60m')).every((url) => url.includes('range=1mo'))).toBe(true)
    expect(asked.filter((url) => url.includes('interval=5m')).every((url) => url.includes('range=5d'))).toBe(true)
    // The contract on the map the first time as far back as the feed goes, for the untaken levels of last week.
    expect(asked.filter((url) => url.includes('interval=1m')).every((url) => url.includes('range=8d'))).toBe(true)
    expect(snapshot.quotes.map((quote) => quote.key)).toEqual(['MES', 'MNQ', 'oil', 'vix', 'us10y', 'dollar', 'gold'])
    expect(snapshot.levels?.levels).toHaveLength(6)
    expect(snapshot.lean?.side).toBe('mixed')
    expect(snapshot.events).toHaveLength(9)
    expect(snapshot.headlines.length).toBe(3)
    // A wire's every line is in the list, also the two that are about nothing the index cares for; the one from two days ago is not.
    expect(snapshot.latest.map((headline) => headline.title)).toEqual([
      'Fed seen holding rates steady as inflation cools',
      'Oil jumps after a surprise inventory draw',
      'Example Corp names a new chief executive',
      'Stocks edge higher before the rate decision',
      'China factory prices rise for a third month'
    ])
    expect(snapshot.pending).toBe(0)
    // The extra feeds did not answer: nothing is said about them but the count.
    expect(snapshot.sources).toEqual([
      { key: 'calendar', label: 'Forex Factory', at: NOW, error: null },
      { key: 'news', label: `News (1 of ${FEEDS.length} sources)`, at: NOW, error: null },
      { key: 'prices', label: 'Yahoo Finance', at: NOW, error: null }
    ])
  })

  it('keeps each source to its own pace', async () => {
    const { service, asked, clock } = world()
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const first = asked.length
    // Twenty seconds on, nothing is due.
    clock.now += 20_000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(asked).toHaveLength(first)
    // A minute on, with the window still asking: the wire again and the contract on the chart, nothing else.
    clock.now += 45_000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(asked.slice(first)).toEqual([expect.stringContaining('financialjuice.com/feed'), expect.stringContaining('MES%3DF?interval=1m')])
    // Three minutes on, the tiles are due: two a turn, never all at once.
    clock.now += 3 * MINUTE_MS
    const before = asked.length
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(prices(asked.slice(before)).filter((item) => item.includes('interval=5m'))).toHaveLength(2)
    // The calendar is asked once an hour: not yet after five minutes, again after an hour.
    expect(asked.filter((url) => url.includes('ff_calendar'))).toHaveLength(1)
    clock.now += 61 * MINUTE_MS
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(asked.filter((url) => url.includes('ff_calendar'))).toHaveLength(2)
  })

  it('with the News tab on screen each feed goes at its own open pace: a wire every minute, a paper every two, a desk every five', async () => {
    const answers: Record<string, Fetched | Error> = { ...standIns() }
    for (const feed of FEEDS) answers[feed.url] = { status: 200, body: feedXml() }
    const { service, asked, clock } = world({ answers })
    const count = (key: string): number => asked.filter((url) => url === FEEDS.find((feed) => feed.key === key)!.url).length
    // The window asks every twenty seconds for ten minutes.
    for (let passed = 0; passed <= 10 * MINUTE_MS; passed += 20_000) {
      clock.now = NOW + passed
      await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    }
    expect(count('financialjuice')).toBe(11)
    // The other wire's feed is put together once an hour: every ten minutes is often enough.
    expect(count('investinglive')).toBe(2)
    expect(count('bloomberg-markets')).toBe(6)
    expect(count('google-business')).toBe(4)
    expect(count('bbc-world')).toBe(3)
    expect(count('techcrunch')).toBe(3)
    expect(count('wired')).toBe(2)
  })

  it('with nobody looking the feeds go at their slow pace: the wire every five minutes, a paper every quarter of an hour, a desk every half hour', async () => {
    const answers: Record<string, Fetched | Error> = { ...standIns() }
    for (const feed of FEEDS) answers[feed.url] = { status: 200, body: feedXml() }
    const { service, asked, clock } = world({ answers })
    const count = (key: string): number => asked.filter((url) => url === FEEDS.find((feed) => feed.key === key)!.url).length
    for (let passed = 0; passed <= 30 * MINUTE_MS; passed += 15_000) {
      clock.now = NOW + passed
      await service.tick()
    }
    expect(count('financialjuice')).toBe(7)
    expect(count('bloomberg-markets')).toBe(3)
    expect(count('bbc-world')).toBe(2)
    expect(count('techcrunch')).toBe(2)
    expect(count('wired')).toBe(2)
  })

  it('a source that is slow to answer does not hold the page up, and is not asked twice at once', async () => {
    const gate: { open: (() => void) | null } = { open: null }
    const slow = FEEDS.find((feed) => feed.key === 'bbc-world')!.url
    const asked: string[] = []
    const clock = { now: NOW }
    const answers = standIns()
    const service = new BiasService({
      now: () => clock.now,
      cacheFile: null,
      waitMs: 40,
      fetchText: async (url) => {
        asked.push(url)
        if (url === slow) await new Promise<void>((resolve) => (gate.open = resolve))
        const key = Object.keys(answers).find((part) => url.includes(part))
        if (key === undefined && url !== slow) throw new Error('no connection')
        return url === slow ? { status: 200, body: feedXml() } : answers[key!]!
      }
    })
    const first = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    // The page has everything else, and knows one source is still out.
    expect(first.headlines.length).toBe(3)
    expect(first.pending).toBe(1)
    // The next ask does not ask it again while it is still out.
    clock.now += 20 * MINUTE_MS
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(asked.filter((url) => url === slow)).toHaveLength(1)
    gate.open!()
    await new Promise((resolve) => setTimeout(resolve, 0))
    const later = await service.snapshot({ symbol: 'MES', mode: 'cached' })
    expect(later.pending).toBe(0)
    // What it brought is on the page now: the world desk's telling of the wire's stories adds its name.
    expect(later.latest.find((headline) => headline.title.startsWith('Fed seen'))?.also).toEqual(['BBC'])
  })

  it('answers "cached" from what is held, without asking anything', async () => {
    const { service, asked } = world()
    expect(await service.snapshot({ symbol: 'MES', mode: 'cached' })).toMatchObject({ levels: null, quotes: [], events: [], lean: null })
    expect(asked).toEqual([])
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const count = asked.length
    expect((await service.snapshot({ symbol: 'MES', mode: 'cached' })).levels?.last).toBe(7009)
    expect(asked).toHaveLength(count)
  })

  it('two requests at once fetch once', async () => {
    const { service, asked } = world()
    await Promise.all([service.snapshot({ symbol: 'MES', mode: 'fresh' }), service.snapshot({ symbol: 'MES', mode: 'fresh' })])
    expect(asked.filter((url) => url.includes('ff_calendar'))).toHaveLength(1)
    expect(prices(asked).filter((item) => item.startsWith('MES=F')).sort()).toEqual(['MES=F?interval=1m', 'MES=F?interval=60m'])
  })

  it('asks the month of hourly bars every half hour with the page on screen and every two hours behind it, and reads the chart from what is held', async () => {
    const { service, asked, clock } = world()
    const hourly = (from = 0): string[] =>
      prices(asked.slice(from))
        .filter((item) => item.includes('interval=60m'))
        .sort()
    // On the timer, with nobody looking: once, and not again for two hours.
    await service.tick()
    expect(hourly()).toEqual(['MES=F?interval=60m', 'MNQ=F?interval=60m'])
    const start = asked.length
    clock.now += 119 * MINUTE_MS
    await service.tick()
    expect(hourly(start)).toEqual([])
    clock.now += 2 * MINUTE_MS
    await service.tick()
    expect(hourly(start)).toEqual(['MES=F?interval=60m', 'MNQ=F?interval=60m'])
    clock.now += 10 * MINUTE_MS
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(hourly(start)).toHaveLength(2)
    // The read is of the contract on the chart, as of its last bar, with the other index beside it.
    expect(snapshot.read).toMatchObject({ symbol: 'MES', asOf: snapshot.levels?.lastAt })
    expect(snapshot.read?.groups.map((group) => group.key)).toEqual(['now', 'levels', 'week', 'opens', 'range', 'pair'])
    expect(snapshot.read?.groups[0]?.items[0]).toMatchObject({ label: 'MES', value: '7,009.00' })
    // The same bars give the very same read: it is not worked out again at every ask.
    expect((await service.snapshot({ symbol: 'MES', mode: 'cached' })).read).toBe(snapshot.read)
    // With the page on screen: half an hour after they were last asked (ten minutes ago), not before.
    const before = asked.length
    clock.now += 19 * MINUTE_MS
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(hourly(before)).toEqual([])
    clock.now += 2 * MINUTE_MS
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(hourly(before)).toEqual(['MES=F?interval=60m', 'MNQ=F?interval=60m'])
    // Nothing held, nothing read.
    expect((await world().service.snapshot({ symbol: 'MES', mode: 'cached' })).read).toBeNull()
  })

  it('switching the contract fetches the other one and keeps both', async () => {
    const { service, asked, clock } = world()
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const before = asked.length
    const other = await service.snapshot({ symbol: 'MNQ', mode: 'fresh' })
    expect(prices(asked.slice(before))).toEqual(['MNQ=F?interval=1m'])
    expect(other.levels?.last).toBe(25_262.5)
    expect(other.lean?.side).toBe('bullish')
    // MES is a tile now: its number comes from the bars already held, and it is asked again in its turn.
    expect(other.quotes.find((quote) => quote.key === 'MES')?.last).toBe(7009)
    clock.now += 3 * MINUTE_MS + 1000
    const later = asked.length
    await service.snapshot({ symbol: 'MNQ', mode: 'fresh' })
    expect(prices(asked.slice(later))).toContain('MES=F?interval=5m')
  })

  it('leaves the price feed alone when it says "too many requests", and keeps the last numbers', async () => {
    const { service, asked, answers, clock } = world()
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    for (const key of Object.keys(answers)) if (key.startsWith('chart/')) answers[key] = { status: 429, body: '' }
    clock.now += 61_000
    const limited = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(limited.levels?.last).toBe(7009)
    expect(source(limited, 'prices')).toMatchObject({ at: NOW, error: 'is limiting requests; trying again in a few minutes' })
    // For the next two minutes no price is asked at all.
    const before = asked.length
    clock.now += 90_000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(prices(asked.slice(before))).toEqual([])
    // Then it tries again; an answer clears the note.
    answers[`chart/${encodeURIComponent('MES=F')}`] = { status: 200, body: chartJson(MES_BARS) }
    clock.now += 2 * MINUTE_MS
    const back = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(prices(asked.slice(before))).toContain('MES=F?interval=1m')
    expect(source(back, 'prices').at).toBe(clock.now)
  })

  it('counts prices refused in the same turn once: a first open that is refused waits two minutes, not half an hour', async () => {
    const answers: Record<string, Fetched | Error> = standIns()
    for (const key of Object.keys(answers)) if (key.startsWith('chart/')) answers[key] = { status: 429, body: '' }
    const { service, asked, clock } = world({ answers })
    const refused = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    // The contract on the map, the six other tiles and the two months of hourly bars were all asked, and all refused.
    expect(prices(asked)).toHaveLength(9)
    expect(source(refused, 'prices').error).toBe('is limiting requests; trying again in a few minutes')
    const before = asked.length
    clock.now += 2 * MINUTE_MS - 1000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(prices(asked.slice(before))).toEqual([])
    clock.now += 2000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(prices(asked.slice(before))).toContain('MES=F?interval=1m')
  })

  it('falls back to the full-size contract when the micro has no data, and says so', async () => {
    const answers: Record<string, Fetched | Error> = standIns()
    answers[`chart/${encodeURIComponent('MES=F')}`] = { status: 404, body: '' }
    answers[`chart/${encodeURIComponent('ES=F')}`] = { status: 200, body: chartJson(MES_BARS) }
    const { service, asked, clock } = world({ answers })
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(snapshot.quotes.find((quote) => quote.key === 'MES')).toMatchObject({ last: 7009, standIn: 'ES, the full-size contract' })
    // The name that answered is the one asked from then on.
    clock.now += 61_000
    const before = asked.length
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(prices(asked.slice(before))).toEqual(['ES=F?interval=1m'])
  })

  it('tries the feed\'s second host when the first cannot be reached', async () => {
    const answers: Record<string, Fetched | Error> = standIns()
    const body = answers[`chart/${encodeURIComponent('MES=F')}`]!
    delete answers[`chart/${encodeURIComponent('MES=F')}`]
    answers[`query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent('MES=F')}`] = new Error('down')
    answers[`query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent('MES=F')}`] = body
    const { service } = world({ answers })
    expect((await service.snapshot({ symbol: 'MES', mode: 'fresh' })).levels?.last).toBe(7009)
  })

  it('keeps the last good answer when a source fails, and says why in plain words', async () => {
    const { service, answers, clock } = world()
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    answers.ff_calendar_thisweek = { status: 200, body: '<html>Request denied</html>' }
    delete answers['investinglive.com/feed']
    answers['financialjuice.com/feed'] = { status: 503, body: '' }
    const slow = new Error('aborted')
    slow.name = 'TimeoutError'
    answers[`chart/${encodeURIComponent('MES=F')}`] = slow
    clock.now += 61 * MINUTE_MS
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(snapshot.events).toHaveLength(9)
    // The headlines last fetched stay on show.
    expect(snapshot.headlines.length).toBe(3)
    expect(snapshot.levels?.last).toBe(7009)
    expect(source(snapshot, 'calendar')).toEqual({ key: 'calendar', label: 'Forex Factory', at: NOW, error: 'sent something that could not be read' })
    expect(source(snapshot, 'news')).toMatchObject({ at: NOW, error: 'answered with an error (503)' })
    expect(source(snapshot, 'prices')).toMatchObject({ at: expect.any(Number), error: 'took too long to answer' })
  })

  it('with no connection at all it shows nothing and says so, without throwing', async () => {
    const { service } = world({ answers: {} })
    const snapshot = await service.snapshot({ symbol: 'MNQ', mode: 'fresh' })
    expect(snapshot).toMatchObject({ levels: null, quotes: [], events: [], headlines: [], lean: null })
    expect(snapshot.sources.map((item) => item.error)).toEqual(['could not be reached', 'could not be reached', 'could not be reached'])
  })

  it('keeps the calendar, the headlines and the tiles on disk for the next start; the one-minute bars are fetched again', async () => {
    const first = world({ cache: true })
    await first.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const saved = JSON.parse(readFileSync(first.cacheFile!, 'utf8')) as { v: number; tiles: Record<string, unknown> }
    expect(saved.v).toBe(2)
    expect(Object.keys(saved.tiles).sort()).toEqual(['MNQ', 'dollar', 'gold', 'oil', 'us10y', 'vix'])

    const second = world({ answers: {}, cacheFile: first.cacheFile! })
    const snapshot = await second.service.snapshot({ symbol: 'MES', mode: 'cached' })
    expect(second.asked).toEqual([])
    expect(snapshot.events).toHaveLength(9)
    expect(snapshot.headlines.length).toBe(3)
    expect(snapshot.quotes.map((quote) => quote.key)).toEqual(['MNQ', 'oil', 'vix', 'us10y', 'dollar', 'gold'])
    expect(snapshot.levels).toBeNull()
    expect(source(snapshot, 'calendar')).toMatchObject({ at: NOW, error: null })
  })

  it('a copy on disk that cannot be read is ignored', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tn-bias-'))
    dirs.push(dir)
    const file = join(dir, 'bias-cache.json')
    for (const text of ['not json', '{"v":99}', JSON.stringify({ v: 2, calendar: { at: 1, value: [{ id: 7 }] }, feeds: { investinglive: { at: 'x' } }, tiles: { oil: { at: 2, value: [{ t: 1 }] } } })]) {
      writeFileSync(file, text)
      const { service } = world({ answers: {}, cacheFile: file })
      expect(await service.snapshot({ symbol: 'MES', mode: 'cached' })).toMatchObject({ events: [], headlines: [], quotes: [] })
    }
  })
})

describe('keeping the sources fresh with nobody looking', () => {
  const news = (asked: readonly string[]): number => asked.filter((url) => url.includes('financialjuice.com/feed')).length
  /** The same world with the fast wire answering. */
  const wired = (): World => world({ answers: { ...standIns(), 'financialjuice.com/feed': { status: 200, body: feedXml() } } })
  /** The prices asked for, by name: 'MES=F'. */
  const names = (asked: readonly string[]): string[] => prices(asked).map((name) => name.split('?')[0]!)

  it('a tick fetches everything the first time, so the view is filled before it is ever opened', async () => {
    const { service, asked } = world()
    await service.tick()
    expect(asked.some((url) => url.includes('ff_calendar_thisweek'))).toBe(true)
    expect(news(asked)).toBe(1)
    // Each price once, and the two indexes once more for their month of hourly bars.
    expect(names(asked).sort()).toEqual(['CL=F', 'DX-Y.NYB', 'GC=F', 'MES=F', 'MES=F', 'MNQ=F', 'MNQ=F', '^TNX', '^VIX'])
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'cached' })
    expect(snapshot.read?.symbol).toBe('MES')
    expect(snapshot.headlines.length).toBeGreaterThan(0)
    expect(snapshot.quotes.map((quote) => quote.key).sort()).toEqual(['MES', 'MNQ', 'dollar', 'gold', 'oil', 'us10y', 'vix'])
    expect(snapshot.levels).not.toBeNull()
  })

  it('ticks every 15 seconds fetch nothing until something is due: prices every five minutes, the news at its own pace', async () => {
    const { service, asked, clock } = wired()
    await service.tick()
    asked.length = 0
    for (let passed = 15_000; passed < 5 * MINUTE_MS; passed += 15_000) {
      clock.now = NOW + passed
      await service.tick()
    }
    expect(asked).toEqual([])
    clock.now = NOW + 5 * MINUTE_MS
    await service.tick()
    expect(news(asked)).toBe(1)
    expect(names(asked)).toContain('MES=F')
    // The other prices follow two a tick.
    expect(names(asked).length).toBe(3)
    for (const passed of [15_000, 30_000, 45_000]) {
      clock.now = NOW + 5 * MINUTE_MS + passed
      await service.tick()
    }
    expect(names(asked).sort()).toEqual(['CL=F', 'DX-Y.NYB', 'GC=F', 'MES=F', 'MNQ=F', '^TNX', '^VIX'])
  })

  it('keeps the contract he last looked at', async () => {
    const { service, asked, clock } = world()
    await service.snapshot({ symbol: 'MNQ', mode: 'cached' })
    await service.tick()
    expect(asked.some((url) => url.includes(encodeURIComponent('MNQ=F')) && url.includes('interval=1m'))).toBe(true)
    asked.length = 0
    clock.now = NOW + 6 * MINUTE_MS
    await service.tick()
    expect(asked.some((url) => url.includes(encodeURIComponent('MNQ=F')) && url.includes('interval=1m'))).toBe(true)
    expect(asked.some((url) => url.includes(encodeURIComponent('MES=F')) && url.includes('interval=1m'))).toBe(false)
  })

  it('while the window keeps asking, prices keep their quick pace', async () => {
    const { service, asked, clock } = world()
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    asked.length = 0
    clock.now = NOW + 61_000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(names(asked)).toContain('MES=F')
  })

  it('around a red-folder US release the headlines are asked every 30 seconds, from two minutes before to twenty after', async () => {
    // The made-up calendar has the rate decision at 1:00 PM Chicago.
    const release = Date.UTC(2026, 11, 9, 19, 0)
    const { service, asked, clock } = wired()
    clock.now = release - 10 * MINUTE_MS
    await service.tick()
    asked.length = 0
    // Eight minutes before: the usual pace (five minutes), so one fetch in the next three minutes at most.
    for (let at = release - 8 * MINUTE_MS; at < release - 2 * MINUTE_MS; at += 15_000) {
      clock.now = at
      await service.tick()
    }
    expect(news(asked)).toBe(1)
    asked.length = 0
    for (let at = release - 2 * MINUTE_MS; at <= release + 2 * MINUTE_MS; at += 15_000) {
      clock.now = at
      await service.tick()
    }
    // Four minutes at one every 30 seconds.
    expect(news(asked)).toBeGreaterThanOrEqual(8)
    expect(news(asked)).toBeLessThanOrEqual(9)
    // The press conference at 1:30 keeps the quick pace going until 1:50; after that it is over.
    asked.length = 0
    for (let at = release + 51 * MINUTE_MS; at < release + 55 * MINUTE_MS; at += 15_000) {
      clock.now = at
      await service.tick()
    }
    expect(news(asked)).toBeLessThanOrEqual(1)
  })

  it('the Fed\'s "issues FOMC statement" entry becomes the decision itself, read from the statement once', async () => {
    const link = 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm'
    const item = (title: string, address: string, minutesAgo: number): string =>
      `<item><title>${title}</title><link>${address}</link><pubDate>${new Date(NOW - minutesAgo * MINUTE_MS).toUTCString()}</pubDate><description>${title}</description></item>`
    const fedFeed = `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up press releases</title>${item('Federal Reserve issues FOMC statement', link, 1)}${item('Minutes of the Federal Open Market Committee, a made-up meeting', 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261124a.htm', 600)}</channel></rss>`
    const statement = '<html><body><p>In support of its goals, the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent. More follows.</p></body></html>'
    const answers = { ...standIns(), 'feeds/press_monetary.xml': { status: 200, body: fedFeed }, 'monetary20261209a.htm': { status: 200, body: statement } }
    const { service, asked, clock } = world({ answers })
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const decision = snapshot.headlines.find((headline) => headline.source === 'Federal Reserve')
    expect(decision?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
    expect(decision?.summary).toContain('the Committee decided to lower the target range')
    expect(decision?.link).toBe(link)
    expect(snapshot.headlines[0]?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
    // The statement's page is read once, however often the feed is.
    clock.now = NOW + 16 * MINUTE_MS
    const later = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(asked.filter((url) => url === link).length).toBe(1)
    expect(later.headlines.some((headline) => headline.title === 'Fed cuts rates 25 bps to 3.50%–3.75%')).toBe(true)
  })

  it("a minute after the release: the decision leads as just out with the wire's figures under it, and the five do not say it again", async () => {
    const { service, clock } = world({ answers: { ...standIns(), ...decisionStandIns(), ...wireStandIn() } })
    clock.now = DECISION_AT + MINUTE_MS
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(snapshot.out?.event.title).toBe('Federal Funds Rate')
    expect(snapshot.out?.headline?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
    // The US figures of that minute, the release's own, in the order they came; the one from abroad is not among them.
    expect(snapshot.out?.figures.map((figure) => [figure.name, figure.actual, figure.forecast, figure.previous, figure.source])).toEqual([
      ['US Interest Rate Decision', '3.75%', '3.75%', '4%', 'FinancialJuice'],
      ['Fed Median Rate Forecast (Next Yr)', '3.375%', '3.375%', '3.625%', 'FinancialJuice']
    ])
    expect(snapshot.headlines.map((headline) => headline.title)).not.toContain('Fed cuts rates 25 bps to 3.50%–3.75%')
    expect(snapshot.latest.map((headline) => headline.title)).toContain('Fed cuts rates 25 bps to 3.50%–3.75%')
    // Forty-six minutes on nothing is "just out" any more, and the decision is back among the five.
    clock.now = DECISION_AT + 76 * MINUTE_MS
    const later = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(later.out).toBeNull()
    expect(later.headlines[0]?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
  })

  it('once the decision is out, the stories that waited for it and the bare lines of figures are not among the five', async () => {
    const waiting = ['Fed seen holding rates steady as inflation cools', 'Treasury yields slip before the Fed decision']
    // The morning of: both are among the five, and rightly.
    const morning = world({ answers: { ...standIns(), ...frontPageStandIn() } })
    const early = await morning.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    for (const title of waiting) expect(early.headlines.map((headline) => headline.title), title).toContain(title)

    const { service, clock } = world({ answers: { ...standIns(), ...frontPageStandIn(), ...decisionStandIns(), ...wireStandIn() } })
    clock.now = DECISION_AT + MINUTE_MS
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const five = snapshot.headlines.map((headline) => headline.title)
    const all = snapshot.latest.map((headline) => headline.title)
    for (const title of waiting) {
      expect(five, title).not.toContain(title)
      expect(all, title).toContain(title)
    }
    // The wire's figures are under the decision as figures; as headlines they stay in the list of everything.
    expect(five.filter((title) => / Actual /.test(title))).toEqual([])
    expect(all).toContain('US Interest Rate Decision Actual 3.75% (Forecast 3.75%, Previous 4%)')
    // Claims came out in the morning with its result: not a story that waited for anything.
    expect(five).toContain('Jobless claims fall to 205K vs 220K expected')
  })

  it('the press conference does not push the decision out: its figures stay up until its own time is over, then the press conference leads', async () => {
    const { service, clock } = world({ answers: { ...standIns(), ...decisionStandIns(), ...wireStandIn() } })
    // A minute into the press conference, half an hour after the decision.
    clock.now = DECISION_AT + 31 * MINUTE_MS
    const during = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(during.out?.event.title).toBe('Federal Funds Rate')
    expect(during.out?.headline?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
    expect(during.out?.figures.map((figure) => figure.name)).toEqual(['US Interest Rate Decision', 'Fed Median Rate Forecast (Next Yr)'])
    // Forty-six minutes after the decision its time is over: the press conference, sixteen minutes old, leads, and the decision is first of the five.
    clock.now = DECISION_AT + 46 * MINUTE_MS
    const after = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(after.out?.event.title).toBe('FOMC Press Conference')
    expect(after.out?.figures).toEqual([])
    expect(after.headlines[0]?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
  })

  it('a statement whose page cannot be read keeps the feed\'s own words, and is tried a few times, not for ever', async () => {
    const link = 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm'
    const fedFeed = `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Federal Reserve issues FOMC statement</title><link>${link}</link><pubDate>${new Date(NOW - 60_000).toUTCString()}</pubDate><description>x</description></item></channel></rss>`
    const answers = { ...standIns(), 'feeds/press_monetary.xml': { status: 200, body: fedFeed }, 'monetary20261209a.htm': { status: 200, body: '<html><body><p>Nothing of the kind.</p></body></html>' } }
    const { service, asked, clock } = world({ answers })
    for (let turn = 0; turn < 8; turn++) {
      clock.now = NOW + turn * 16 * MINUTE_MS
      const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
      expect(snapshot.headlines.some((headline) => headline.title === 'Federal Reserve issues FOMC statement')).toBe(true)
    }
    expect(asked.filter((url) => url === link).length).toBe(4)
  })
})
