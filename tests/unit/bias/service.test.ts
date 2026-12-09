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
import { BiasService, type Fetched } from '../../../src/main/bias'
import { chartJson, MES_BARS, NOW, standIns } from '../../e2e/bias-data'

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
    expect(asked.filter((url) => !url.includes('finance.yahoo.com')).sort()).toEqual([
      'https://feeds.content.dowjones.io/public/rss/mw_topstories',
      'https://investinglive.com/feed/news',
      'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
      'https://www.federalreserve.gov/feeds/press_monetary.xml'
    ])
    // One-minute bars for the contract on the map, five-minute bars for each other tile.
    expect(prices(asked).filter((item) => item.includes('interval=1m'))).toEqual(['MES=F?interval=1m'])
    expect(prices(asked).filter((item) => item.includes('interval=5m')).sort()).toEqual(['CL=F?interval=5m', 'DX-Y.NYB?interval=5m', 'GC=F?interval=5m', 'MNQ=F?interval=5m', '^TNX?interval=5m', '^VIX?interval=5m'])
    expect(snapshot.quotes.map((quote) => quote.key)).toEqual(['MES', 'MNQ', 'oil', 'vix', 'us10y', 'dollar', 'gold'])
    expect(snapshot.levels?.levels).toHaveLength(6)
    expect(snapshot.lean?.side).toBe('mixed')
    expect(snapshot.events).toHaveLength(9)
    expect(snapshot.headlines.length).toBeGreaterThan(3)
    // The two extra feeds did not answer: nothing is said about them.
    expect(snapshot.sources).toEqual([
      { key: 'calendar', label: 'Forex Factory', at: NOW, error: null },
      { key: 'news', label: 'investingLive', at: NOW, error: null },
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
    // A minute on, the contract on the map is asked again and nothing else.
    clock.now += 45_000
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(asked.slice(first)).toEqual([expect.stringContaining('MES%3DF?interval=1m')])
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
    expect(asked.filter((url) => url.includes('MES%3DF'))).toHaveLength(1)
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
    // The contract on the map and the six other tiles were all asked, and all refused.
    expect(prices(asked)).toHaveLength(7)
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
    answers['investinglive.com/feed/news'] = { status: 503, body: '' }
    const slow = new Error('aborted')
    slow.name = 'TimeoutError'
    answers[`chart/${encodeURIComponent('MES=F')}`] = slow
    clock.now += 61 * MINUTE_MS
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(snapshot.events).toHaveLength(9)
    // The headlines last fetched stay on show.
    expect(snapshot.headlines.length).toBeGreaterThan(3)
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
    expect(saved.v).toBe(1)
    expect(Object.keys(saved.tiles).sort()).toEqual(['MNQ', 'dollar', 'gold', 'oil', 'us10y', 'vix'])

    const second = world({ answers: {}, cacheFile: first.cacheFile! })
    const snapshot = await second.service.snapshot({ symbol: 'MES', mode: 'cached' })
    expect(second.asked).toEqual([])
    expect(snapshot.events).toHaveLength(9)
    expect(snapshot.headlines.length).toBeGreaterThan(3)
    expect(snapshot.quotes.map((quote) => quote.key)).toEqual(['MNQ', 'oil', 'vix', 'us10y', 'dollar', 'gold'])
    expect(snapshot.levels).toBeNull()
    expect(source(snapshot, 'calendar')).toMatchObject({ at: NOW, error: null })
  })

  it('a copy on disk that cannot be read is ignored', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tn-bias-'))
    dirs.push(dir)
    const file = join(dir, 'bias-cache.json')
    for (const text of ['not json', '{"v":99}', JSON.stringify({ v: 1, calendar: { at: 1, value: [{ id: 7 }] }, feeds: { investinglive: { at: 'x' } }, tiles: { oil: { at: 2, value: [{ t: 1 }] } } })]) {
      writeFileSync(file, text)
      const { service } = world({ answers: {}, cacheFile: file })
      expect(await service.snapshot({ symbol: 'MES', mode: 'cached' })).toMatchObject({ events: [], headlines: [], quotes: [] })
    }
  })
})
