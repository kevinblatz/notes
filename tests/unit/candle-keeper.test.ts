/**
 * The keeper of the day's candles (src/main/candleKeeper.ts) with the real News service behind it
 * and a stand-in network: what is kept, what is asked for and by which name, and what is left alone.
 * Nothing goes online. Every candle, trade and answer is made up.
 */
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ctMoment, DAY_MS, HOUR_MS, MINUTE_MS } from '@shared/bias/clock'
import { isAllowedUrl } from '@shared/bias/sources'
import type { Candle } from '@shared/candles/day'
import type { Entry } from '@shared/trades/types'
import { BiasService, type Fetched } from '../../src/main/bias'
import { CandleKeeper } from '../../src/main/candleKeeper'
import { NotesDb } from '../../src/main/store/db'
import { standIns } from '../e2e/bias-data'
import { cleanupTempDirs, tempDir } from './helpers'
import { chartAnswer, madeDay, NO_SUCH_NAME } from './made-candles'
import { entry } from './trades/fixtures'

const open: NotesDb[] = []
afterEach(() => {
  for (const db of open.splice(0)) db.close()
  cleanupTempDirs()
})

/** Wednesday 9 December 2026, 5:40 PM: that day is over, the next one has begun. */
const NOW = ctMoment('2026-12-09', 17 * 60 + 40)
/** The trading days of the four weeks before it. */
const DAYS = ['2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']
/** News holds the eight days before now; what is older has to be asked for. */
const HELD = DAYS.filter((day) => day >= '2026-12-02' && day <= '2026-12-09')
const OLDER = DAYS.filter((day) => day < '2026-12-02')

interface World {
  db: NotesDb
  keeper: CandleKeeper
  service: BiasService
  clock: { now: number }
  /** What the feed has, by its name for it. */
  source: Record<string, Candle[]>
  trades: Entry[]
  /** The one-minute asks for a span, in order: name, first and last trading day. */
  asked: string[]
  urls: string[]
  /** An answer given to every price instead of the candles. */
  says: { status: number } | null
  tick: (minutes?: number) => Promise<void>
}

function world(options: { file?: string; source?: Record<string, Candle[]>; trades?: Entry[]; now?: number } = {}): World {
  const db = new NotesDb(options.file ?? join(tempDir(), 'notes.db'))
  open.push(db)
  const clock = { now: options.now ?? NOW }
  const source = options.source ?? { 'MES=F': DAYS.flatMap((day) => madeDay(day)) }
  const made: Partial<World> = { source, says: null }
  const asked: string[] = []
  const urls: string[] = []
  const others = Object.fromEntries(Object.entries(standIns()).filter(([key]) => !key.includes('chart/')))
  const ctDay = (ms: number): string => new Date(ms - 6 * HOUR_MS).toISOString().slice(0, 10)
  const answer = (url: string): Fetched => {
    const chart = /\/chart\/([^?]+)\?(.*)$/.exec(url)
    if (!chart) return Object.entries(others).find(([key]) => url.includes(key))?.[1] ?? { status: 404, body: '' }
    const name = decodeURIComponent(chart[1]!)
    const query = new URLSearchParams(chart[2])
    const span = query.get('period1') !== null
    const [from, to] = span ? [Number(query.get('period1')) * 1000, Number(query.get('period2')) * 1000] : [clock.now - 9 * DAY_MS, clock.now]
    if (span) asked.push(`${name} ${ctDay(from + 8 * HOUR_MS)} to ${ctDay(to - MINUTE_MS)}`)
    if (made.says) return { ...made.says, body: '' }
    const candles = query.get('interval') === '1m' ? source[name] : undefined
    if (!candles) return { status: 404, body: NO_SUCH_NAME }
    // The feed runs ten minutes behind.
    return { status: 200, body: chartAnswer(candles.filter((candle) => candle.t >= from && candle.t < to && candle.t < clock.now - 10 * MINUTE_MS)) }
  }
  const service = new BiasService({
    now: () => clock.now,
    cacheFile: null,
    fetchText: async (url) => {
      urls.push(url)
      return answer(url)
    }
  })
  const trades = options.trades ?? []
  const keeper = new CandleKeeper({ rows: db.candles, feed: service, entries: () => trades, stamp: () => String(trades.length), now: () => clock.now })
  const tick = async (minutes = 0): Promise<void> => {
    // The app's own timer comes round every quarter of a minute; over a longer time a minute is close enough.
    const step = minutes > 10 ? MINUTE_MS : 15_000
    for (let passed = 0; passed <= minutes * MINUTE_MS; passed += step) {
      await service.tick()
      await keeper.tick()
      if (minutes > 0) clock.now += step
    }
  }
  return Object.assign(made, { db, keeper, service, clock, source, trades, asked, urls, tick }) as World
}

const kept = (db: NotesDb): Record<string, string[]> => Object.fromEntries([...db.candles.held('')].sort().map(([day, names]) => [day, [...names].filter(([, row]) => row.minutes > 0).map(([name]) => name).sort()]))

/** A trade a file brought in, filled inside these candles' minutes. */
function trade(id: string, day: string, candles: readonly Candle[], contract = 'MESZ6', from = 9 * 60 + 38, to = 9 * 60 + 47): Entry {
  const candle = (minutes: number): Candle => candles.find((item) => item.t === ctMoment(day, minutes))!
  const [first, last] = [candle(from), candle(to)]
  return entry(id, { day, instrument: contract.startsWith('MNQ') ? 'MNQ' : 'MES', direction: 'long', entryMin: from, exitMin: to, entryPrice: first.h, exitPrice: last.l, contracts: 1, imported: { source: 'tradovate', at: last.t, contract, trades: [{ account: 'Sample-1', key: `Sample-1|${id}` }], tIn: first.t + 20_000, tOut: last.t + 40_000 } })
}

describe('a finished trading day', () => {
  it('is kept out of what News holds, with no request for it, and is there after a restart', async () => {
    const file = join(tempDir(), 'notes.db')
    const { db, tick, asked, keeper } = world({ file, source: { 'MES=F': HELD.flatMap((day) => madeDay(day)) } })
    await tick()
    for (const day of HELD) expect(db.candles.of(day), day).toEqual([{ day, symbol: 'MES=F', candles: madeDay(day) }])
    // Today is still going: it can be read, and is not kept.
    expect(db.candles.of('2026-12-10')).toEqual([])
    expect(asked.every((ask) => !ask.includes('2026-12'))).toBe(true)
    // An older day is not here yet.
    expect(keeper.day('2026-11-20')).toEqual([])
    db.close()
    open.splice(0)
    const later = world({ file, source: {} })
    expect(later.keeper.day('2026-12-04')).toEqual([{ day: '2026-12-04', symbol: 'MES=F', candles: madeDay('2026-12-04') }])
  })

  it('only once it is over and the feed has caught up; until then what News holds is what there is', async () => {
    const day = '2026-12-09'
    const w = world({ now: ctMoment(day, 15 * 60 + 10) })
    await w.tick()
    expect(kept(w.db)[day]).toBeUndefined()
    const now = w.keeper.day(day)
    expect(now).toHaveLength(1)
    expect(now[0]!.symbol).toBe('MES=F')
    // Ten minutes behind, and the minute at its end may not be done.
    expect(now[0]!.candles[now[0]!.candles.length - 1]!.t).toBe(ctMoment(day, 14 * 60 + 58))
    w.clock.now = ctMoment(day, 16 * 60 + 20)
    await w.tick()
    expect(kept(w.db)[day]).toBeUndefined()
    w.clock.now = ctMoment(day, 16 * 60 + 50)
    await w.tick()
    // The last minute before the close is in it, with nothing traded after it.
    expect(w.db.candles.of(day)).toEqual([{ day, symbol: 'MES=F', candles: madeDay(day) }])
  })

  it('keeps a hole as a hole', async () => {
    const gone = (t: number): boolean => t >= ctMoment('2026-12-08', 9 * 60 + 40) && t < ctMoment('2026-12-08', 9 * 60 + 52)
    const { db, tick } = world({ source: { 'MES=F': HELD.flatMap((day) => madeDay(day, { without: gone })) } })
    await tick()
    const candles = db.candles.of('2026-12-08')[0]!.candles
    expect(candles).toHaveLength(1380 - 12)
    expect(candles.some((candle) => gone(candle.t))).toBe(false)
  })

  it('a fuller copy of the day takes the place of a thinner one, never the other way', () => {
    const { db } = world()
    const day = '2026-12-08'
    const whole = madeDay(day)
    expect(db.candles.keep(day, 'MES=F', whole.slice(0, 900), 1)).toBe(true)
    expect(db.candles.keep(day, 'MES=F', whole, 2)).toBe(true)
    expect(db.candles.keep(day, 'MES=F', whole.slice(100), 3)).toBe(false)
    expect(db.candles.keep(day, 'MES=F', [], 4)).toBe(false)
    expect(db.candles.of(day)[0]!.candles).toEqual(whole)
    // Candles of another day, or of no market he trades, are never put under this one.
    expect(db.candles.keep('2026-12-07', 'MES=F', whole, 5)).toBe(false)
    expect(db.candles.keep(day, 'GC=F', whole, 5)).toBe(false)
  })
})

describe('the first start', () => {
  it('asks for what is older, a week at a time and one at a time: the contract by its own name first, then the continuous one, and never again', async () => {
    const w = world({ source: { 'MES=F': DAYS.flatMap((day) => madeDay(day)), 'MESZ26.CME': DAYS.filter((day) => day >= '2026-11-23').flatMap((day) => madeDay(day)) } })
    await w.tick()
    // Not all at once: the first turn asks for one week.
    expect(w.asked).toEqual(['MESZ26.CME 2026-11-12 to 2026-11-18'])
    await w.tick(5)
    expect(w.asked).toEqual([
      'MESZ26.CME 2026-11-12 to 2026-11-18',
      'MES=F 2026-11-12 to 2026-11-18',
      'MESZ26.CME 2026-11-19 to 2026-11-25',
      'MES=F 2026-11-19 to 2026-11-20',
      'MESZ26.CME 2026-11-26 to 2026-12-01'
    ])
    const all = kept(w.db)
    for (const day of OLDER) expect(all[day], day).toEqual(day >= '2026-11-23' ? ['MESZ26.CME'] : ['MES=F'])
    for (const day of HELD) expect(all[day], day).toEqual(['MES=F'])
    expect(w.db.candles.of('2026-11-13')[0]!.candles).toEqual(madeDay('2026-11-13'))
    // Weekends are not days, and nothing is asked twice.
    expect(Object.keys(all)).toHaveLength(OLDER.length + HELD.length)
    const asked = w.asked.length
    await w.tick(30)
    expect(w.asked).toHaveLength(asked)
  })

  it('every address names a contract and two moments, and nothing about him', async () => {
    const candles = madeDay('2026-11-20')
    const w = world({ trades: [trade('entry-of-his-own', '2026-11-20', candles)] })
    await w.tick(5)
    const spans = w.urls.filter((url) => url.includes('period1'))
    expect(spans.length).toBeGreaterThan(3)
    for (const url of spans) {
      expect(isAllowedUrl(url)).toBe(true)
      expect(url).toMatch(/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/(MESZ26\.CME|MES%3DF)\?interval=1m&period1=\d{10}&period2=\d{10}&includePrePost=true$/)
      const { searchParams } = new URL(url)
      expect(Number(searchParams.get('period2')) - Number(searchParams.get('period1'))).toBeLessThanOrEqual(7 * 86_400)
      expect(Number(searchParams.get('period1')) * 1000).toBeGreaterThanOrEqual(NOW - 29 * DAY_MS)
    }
  })

  it('waits until News has its own days: with no price from it, nothing is asked', async () => {
    const w = world({ source: { 'MESZ26.CME': DAYS.flatMap((day) => madeDay(day)) } })
    await w.tick(3)
    expect(w.asked).toEqual([])
    expect(kept(w.db)).toEqual({})
  })

  it('asks no more than a dozen times in a day, whatever is missing', async () => {
    // A file for every day, each with prices nothing at the source fits.
    const trades = DAYS.slice(0, -1).map((day, index) => trade(`t${index}`, day, madeDay(day, { at: 7300 })))
    const w = world({ trades, source: { 'MES=F': DAYS.flatMap((day) => madeDay(day)), 'MESZ26.CME': DAYS.flatMap((day) => madeDay(day)) } })
    await w.tick(60)
    expect(w.asked.length).toBeLessThanOrEqual(12)
    const asked = w.asked.length
    await w.tick(60)
    expect(w.asked).toHaveLength(asked)
  })
})

describe('too many requests', () => {
  it('said to the keeper stops News’ prices as well, and the other way round', async () => {
    const w = world()
    await w.tick()
    expect(w.asked).toHaveLength(1)
    w.says = { status: 429 }
    w.clock.now += 5 * MINUTE_MS
    await w.keeper.tick()
    expect(w.asked).toHaveLength(2)
    const before = w.urls.length
    // Every price waits: neither of them asks for one until the time is over.
    await w.service.tick()
    await w.keeper.tick()
    expect(w.urls.slice(before).filter((url) => url.includes('finance.yahoo.com'))).toEqual([])
    // News is told so next: the keeper waits with it.
    w.clock.now += 11 * MINUTE_MS
    await w.service.tick()
    const asked = w.asked.length
    await w.keeper.tick()
    expect(w.asked).toHaveLength(asked)
    // What was not answered was not written down as "nothing there".
    w.says = null
    w.clock.now += 40 * MINUTE_MS
    await w.tick(5)
    for (const day of OLDER) expect(kept(w.db)[day], day).toEqual(['MES=F'])
  })

  it('an answer that says nothing is tried again ten minutes on, on the other host too', async () => {
    const w = world()
    await w.tick()
    w.says = { status: 503 }
    w.clock.now += MINUTE_MS
    await w.keeper.tick()
    expect(w.asked).toHaveLength(3)
    expect(w.urls[w.urls.length - 1]).toContain('query2.')
    w.clock.now += 9 * MINUTE_MS
    await w.keeper.tick()
    expect(w.asked).toHaveLength(3)
    w.says = null
    w.clock.now += 2 * MINUTE_MS
    await w.keeper.tick()
    expect(w.asked).toHaveLength(4)
  })
})

describe('the contract his file names', () => {
  const next = (day: string): Candle[] => madeDay(day, { at: 7066 })

  it('is asked for when his fills do not lie in what is held, and both are kept', async () => {
    // On the Friday before the change he was in the next contract already.
    const day = '2026-12-04'
    const w = world({ trades: [trade('a', day, next(day), 'MESH7')], source: { 'MES=F': DAYS.flatMap((item) => madeDay(item)), 'MESH27.CME': DAYS.flatMap(next) } })
    await w.tick(5)
    expect(w.asked.filter((ask) => ask.startsWith('MESH27'))).toEqual([`MESH27.CME ${day} to ${day}`])
    expect(w.keeper.day(day).map((item) => item.symbol)).toEqual(['MESH27.CME', 'MES=F'])
    expect(w.db.candles.of(day).find((item) => item.symbol === 'MESH27.CME')!.candles).toEqual(next(day))
    // The days beside it are what they were.
    expect(kept(w.db)['2026-12-03']).toEqual(['MES=F'])
  })

  it('is not asked for when they do', async () => {
    const w = world({ trades: HELD.map((day, index) => trade(`t${index}`, day, madeDay(day))) })
    await w.tick(5)
    expect(w.asked.filter((ask) => ask.includes('2026-12-0') && !ask.includes('2026-12-01'))).toEqual([])
  })

  it('an import from an older day makes the keeper look again, without a restart', async () => {
    const day = '2026-12-04'
    const w = world({ source: { 'MES=F': DAYS.flatMap((item) => madeDay(item)), 'MESH27.CME': DAYS.flatMap(next) } })
    await w.tick(5)
    const before = w.asked.length
    w.trades.push(trade('a', day, next(day), 'MESH7'))
    await w.tick()
    expect(w.asked.slice(before)).toEqual([`MESH27.CME ${day} to ${day}`])
  })

  it('another market is asked for by itself, on the days he traded it, and is the one kept from then on', async () => {
    const nasdaq = (day: string): Candle[] => madeDay(day, { at: 25000 })
    const w = world({ trades: [trade('a', '2026-11-20', nasdaq('2026-11-20'), 'MNQZ6')], source: { 'MES=F': DAYS.flatMap((day) => madeDay(day)), 'MNQ=F': DAYS.flatMap(nasdaq), 'MNQZ26.CME': DAYS.flatMap(nasdaq) } })
    await w.tick(8)
    expect(w.keeper.day('2026-11-20').map((item) => item.symbol)).toEqual(['MNQZ26.CME'])
    expect(kept(w.db)['2026-12-08']).toEqual(['MNQZ26.CME'])
  })

  it('a contract that has expired is gone from the feed: the continuous name is asked, and kept as that', async () => {
    const day = '2026-11-18'
    const w = world({ trades: [trade('a', day, madeDay(day), 'MESZ6')] })
    await w.tick(6)
    expect(w.asked.slice(0, 2)).toEqual(['MESZ26.CME 2026-11-12 to 2026-11-18', 'MES=F 2026-11-12 to 2026-11-18'])
    expect(kept(w.db)[day]).toEqual(['MES=F'])
  })

  it('"nothing there" is asked once more the next day, and not at every turn', async () => {
    const day = '2026-12-04'
    const w = world({ trades: [trade('a', day, next(day), 'MESH7')] })
    await w.tick(10)
    const mine = (): number => w.asked.filter((ask) => ask.startsWith('MESH27')).length
    expect(mine()).toBe(1)
    w.clock.now += 19 * HOUR_MS
    await w.tick()
    expect(mine()).toBe(1)
    w.clock.now += 2 * HOUR_MS
    await w.tick(1)
    expect(mine()).toBe(2)
  })

  it('today, once the feed has caught up with his last fill: it can be read, and is kept when the day is over', async () => {
    const day = '2026-12-09'
    const w = world({ now: ctMoment(day, 10 * 60 + 5), trades: [trade('a', day, next(day), 'MESH7')], source: { 'MES=F': DAYS.flatMap((item) => madeDay(item)), 'MESH27.CME': DAYS.flatMap(next) } })
    await w.tick(5)
    const mine = (): string[] => w.asked.filter((ask) => ask.startsWith('MESH27'))
    expect(mine()).toEqual([])
    w.clock.now = ctMoment(day, 15 * 60 + 10)
    await w.tick(2)
    expect(mine()).toEqual([`MESH27.CME ${day} to ${day}`])
    expect(w.keeper.day(day).map((item) => item.symbol)).toEqual(['MESH27.CME', 'MES=F'])
    expect(kept(w.db)[day]).toBeUndefined()
    // Its fills are in there: nothing more is asked for it until the day is over.
    await w.tick(40)
    expect(mine()).toHaveLength(1)
    w.clock.now = ctMoment(day, 17 * 60)
    await w.tick(2)
    expect(mine()).toHaveLength(2)
    expect(w.db.candles.of(day).find((item) => item.symbol === 'MESH27.CME')!.candles).toEqual(next(day))
  })
})

describe('days that are not trading days', () => {
  it('are never asked for, and a short day is as long as it was', async () => {
    const w = world({ now: ctMoment('2026-12-02', 17 * 60 + 40) })
    await w.tick(6)
    expect(w.db.candles.of('2026-11-27')[0]!.candles).toHaveLength(19 * 60 + 15)
    expect(Object.keys(kept(w.db)).filter((day) => [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()))).toEqual([])
  })
})
