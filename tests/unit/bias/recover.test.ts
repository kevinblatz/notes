/**
 * What the fetching does when things go wrong (src/main/bias.ts, src/main/biasPace.ts): a start
 * without a connection, a PC that slept, a clock set back, a source that says no for a while, a
 * Fed site too busy to answer. The network is made up and so is every answer.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ctMoment, HOUR_MS, MINUTE_MS } from '@shared/bias/clock'
import { FEEDS } from '@shared/bias/sources'
import { BiasService, type Fetched, type Validators } from '../../../src/main/bias'
import { CALENDAR_ROWS, chartJson, DECISION_AT, decisionStandIns, feedXml, MES_BARS, NOW, standIns, STATEMENT_LINK, wireStandIn } from '../../e2e/bias-data'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})
const tempFile = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'tn-bias-'))
  dirs.push(dir)
  return join(dir, 'bias-cache.json')
}

type Answers = Record<string, Fetched | Error>
interface World {
  service: BiasService
  asked: string[]
  answers: Answers
  clock: { now: number }
  /** The marks sent with each request, by address. */
  sent: Array<[url: string, held: Validators | undefined]>
  /** Turns of the app's timer, or of the window's own asking, for `ms`. */
  pass: (ms: number, watched?: boolean) => Promise<void>
}

/**
 * Every feed answers `feedXml()` unless `answers` says otherwise; an address nobody answers has no connection.
 * `late`: which of the two come in a moment after the others, the answers or the silences.
 */
function world(options: { answers?: Answers; start?: number; cacheFile?: string | null; late?: 'answers' | 'silences' } = {}): World {
  const answers: Answers = options.answers ?? everything()
  const asked: string[] = []
  const sent: World['sent'] = []
  const clock = { now: options.start ?? NOW }
  const service = new BiasService({
    now: () => clock.now,
    cacheFile: options.cacheFile ?? null,
    waitMs: 20,
    fetchText: async (url, _timeout, held) => {
      asked.push(url)
      sent.push([url, held])
      const key = Object.keys(answers).find((part) => url.includes(part))
      const answer = key === undefined ? new Error('no connection') : answers[key]!
      if (options.late === (answer instanceof Error ? 'silences' : 'answers')) await new Promise((resolve) => setImmediate(resolve))
      if (answer instanceof Error) throw answer
      return answer.etag !== undefined && held?.etag === answer.etag ? { status: 304, body: '' } : answer
    }
  })
  const pass = async (ms: number, watched = false): Promise<void> => {
    // The window asks every twenty seconds; over a longer time every minute shows the same.
    const step = !watched ? 15_000 : ms > 10 * MINUTE_MS ? MINUTE_MS : 20_000
    for (const end = clock.now + ms; clock.now < end; ) {
      clock.now += step
      if (watched) await service.snapshot({ symbol: 'MES', mode: 'fresh' })
      else await service.tick()
    }
  }
  return { service, asked, answers, clock, sent, pass }
}

/** A world in which every source on the list answers. */
function everything(): Answers {
  const answers: Answers = { ...standIns(), 'chart/': { status: 404, body: '' } }
  for (const feed of FEEDS) answers[feed.url] ??= { status: 200, body: feedXml() }
  return answers
}
const down = (answers: Answers): Answers => {
  const before = { ...answers }
  for (const key of Object.keys(answers)) delete answers[key]
  return before
}
const count = (asked: readonly string[], part: string): number => asked.filter((url) => url.includes(part)).length
const cached = (service: BiasService) => service.snapshot({ symbol: 'MES', mode: 'cached' })

describe('the calendar', () => {
  it('one failed try at the start does not leave him without it for two hours', async () => {
    const answers = everything()
    const calendar = answers.ff_calendar_thisweek!
    answers.ff_calendar_thisweek = new Error('network not up yet')
    const { service, asked, clock } = world({ answers, start: ctMoment('2026-12-09', 6 * 60) })
    const start = clock.now
    await service.tick()
    answers.ff_calendar_thisweek = calendar
    while ((await cached(service)).events.length === 0 && clock.now - start < 3 * HOUR_MS) {
      clock.now += 15_000
      await service.tick()
    }
    expect((clock.now - start) / MINUTE_MS).toBeLessThanOrEqual(2)
    expect(count(asked, 'ff_calendar')).toBe(2)
  })

  it('is never asked more than twice in five minutes, however often it says no', async () => {
    for (const answer of [{ status: 503, body: '' }, { status: 200, body: '<html>Request denied</html>' }, { status: 429, body: '' }]) {
      const answers: Answers = { ...everything(), ff_calendar_thisweek: answer }
      const times: number[] = []
      const { service, asked, clock } = world({ answers })
      await service.tick()
      for (let turn = 0; turn < 4 * 60; turn++) {
        clock.now += 15_000
        const before = count(asked, 'ff_calendar')
        await service.tick()
        if (count(asked, 'ff_calendar') > before) times.push(clock.now)
      }
      expect(times.length).toBeGreaterThanOrEqual(1)
      for (let index = 1; index < times.length; index++) expect(times[index]! - times[index - 1]!).toBeGreaterThanOrEqual(5 * MINUTE_MS)
    }
  })

  it('a week that is over is asked for again until the new one is there, and until then the page is told that today is missing', async () => {
    const answers = everything()
    // Monday morning, and the file is still last week's.
    const { service, asked, clock, pass } = world({ answers, start: ctMoment('2026-12-14', 6 * 60 + 45) })
    await service.tick()
    expect((await cached(service)).calendarToday).toBe(false)
    await pass(10 * MINUTE_MS)
    expect(count(asked, 'ff_calendar')).toBe(3)
    const monday = [{ title: 'CPI m/m', country: 'USD', date: '2026-12-15T08:30:00-05:00', impact: 'High', forecast: '', previous: '' }]
    answers.ff_calendar_thisweek = { status: 200, body: JSON.stringify(monday) }
    await pass(6 * MINUTE_MS)
    const got = await cached(service)
    expect(got.calendarToday).toBe(true)
    expect(got.events).toHaveLength(1)
    // The right week held, once an hour is enough again.
    const before = count(asked, 'ff_calendar')
    clock.now += MINUTE_MS
    await pass(50 * MINUTE_MS)
    expect(count(asked, 'ff_calendar')).toBe(before)
  })
})

describe('coming back', () => {
  for (const [label, out] of [
    ['the PC wakes and the Wi-Fi takes 30 seconds', 30_000],
    ['ten minutes without a connection', 10 * MINUTE_MS],
    ['an hour', HOUR_MS],
    ['three hours', 3 * HOUR_MS]
  ] as const) {
    for (const watched of [false, true]) {
      it(`${label}, News ${watched ? 'in front' : 'behind'}: everything is there again within the minute`, async () => {
        const { service, asked, answers, clock, pass } = world({ start: ctMoment('2026-12-09', 6 * 60 + 20) })
        await service.tick()
        await pass(HOUR_MS, watched)
        const good = down(answers)
        const lost = asked.length
        await pass(out, watched)
        // Without a connection it is tried again and again, but only a few sources are.
        expect((asked.length - lost) / (out / MINUTE_MS)).toBeLessThan(out < HOUR_MS ? 200 : 25)
        Object.assign(answers, good)
        const back = clock.now
        const from = asked.length
        await pass(MINUTE_MS, watched)
        const again = asked.slice(from)
        expect(count(again, 'financialjuice')).toBeGreaterThanOrEqual(1)
        expect(count(again, 'MES%3DF?interval=1m')).toBeGreaterThanOrEqual(1)
        // Nothing it asked for while it was away waits any longer than it would have.
        if (out >= HOUR_MS) for (const feed of FEEDS) expect(count(again, feed.url), feed.key).toBeGreaterThanOrEqual(1)
        if (out >= HOUR_MS) expect(count(again, 'ff_calendar')).toBe(1)
        expect(back).toBeLessThan(clock.now)
      })
    }
  }

  it('waking up asks at once for what failed before he closed the lid', async () => {
    const { service, asked, answers, clock, pass } = world()
    await service.tick()
    const good = down(answers)
    await pass(6 * MINUTE_MS)
    Object.assign(answers, good)
    clock.now += 7 * HOUR_MS
    const from = asked.length
    await service.wake()
    await service.tick()
    for (const part of ['financialjuice', 'MES%3DF?interval=1m', 'ff_calendar', 'bloomberg.com/feeds/markets']) expect(count(asked.slice(from), part), part).toBeGreaterThanOrEqual(1)
  })

  it('a few sources that never answer are not taken for a lost connection, and are not asked over and over', async () => {
    const answers = everything()
    const blocked = ['bloomberg.com', 'news.google.com', 'dowjones.io', 'financialjuice.com']
    for (const key of Object.keys(answers)) if (blocked.some((host) => key.includes(host))) delete answers[key]
    const { service, asked, pass } = world({ answers })
    await service.tick()
    await pass(3 * HOUR_MS)
    const snapshot = await cached(service)
    expect(snapshot.silence.all).toBeNull()
    // At first twice as long each time, then once an hour or so.
    expect(count(asked, 'bloomberg.com/feeds/markets')).toBeLessThanOrEqual(6)
    // The fast wire is named, since it is the one the page counts on.
    expect(snapshot.silence.wire).toBe(0)
    expect(snapshot.sources.find((source) => source.key === 'wire')).toMatchObject({ label: 'FinancialJuice', error: 'could not be reached' })
  })

  const few = ['bloomberg.com', 'news.google.com', 'dowjones.io']
  for (const late of ['answers', 'silences'] as const) {
    it(`opening the tab waits for no source that is down: none is asked again for it (${late === 'answers' ? 'their silence came in before the first answer' : 'the first answer came in before their silence'})`, async () => {
      const answers = everything()
      for (const key of Object.keys(answers)) if (few.some((host) => key.includes(host))) delete answers[key]
      const { service, asked, clock } = world({ answers, late })
      await service.tick()
      const turn = asked.length
      clock.now += 5000
      await service.snapshot({ symbol: 'MES', mode: 'fresh' })
      expect(asked.slice(turn)).toEqual([])
    })
  }

  for (const watched of [false, true]) {
    it(`the connection comes up in the middle of the first turn: what missed it is asked again ${watched ? 'within the minute when only the page asks' : 'at the next'}, once`, async () => {
      const answers = everything()
      const good = { ...answers }
      const missed = FEEDS.filter(({ url }) => few.some((host) => url.includes(host)))
      for (const key of Object.keys(answers)) if (few.some((host) => key.includes(host))) delete answers[key]
      const { service, asked, pass } = world({ answers, late: 'answers' })
      await service.tick()
      Object.assign(answers, good)
      await pass(watched ? 60_000 : 15_000, watched)
      for (const feed of missed) expect(count(asked, feed.url), feed.key).toBe(2)
      await pass(60_000, watched)
      for (const feed of missed) expect(count(asked, feed.url), feed.key).toBe(2)
    })
  }

  it('a dropped second: what was asked in it is asked again at the turn after the next answer', async () => {
    const { service, asked, answers, clock, pass } = world({ start: ctMoment('2026-12-09', 9 * 60 + 1) })
    await service.tick()
    await pass(4 * MINUTE_MS + 45_000)
    // One turn in which nothing answers, then everything does again.
    const good = down(answers)
    const from = asked.length
    clock.now += 15_000
    await service.tick()
    Object.assign(answers, good)
    const lost = [...new Set(asked.slice(from).filter((url) => !url.includes('query2')))]
    expect(lost.length).toBeGreaterThan(2)
    const back = asked.length
    await pass(30_000)
    for (const url of lost) expect(count(asked.slice(back), url), url).toBe(1)
  })

  it('a source that says "no" keeps its wait when the connection comes back', async () => {
    const answers: Answers = { ...everything(), 'techcrunch.com/feed': { status: 429, body: '' } }
    const { service, asked, pass } = world({ answers })
    await service.tick()
    const good = down(answers)
    await pass(12 * MINUTE_MS)
    Object.assign(answers, good)
    await pass(10 * MINUTE_MS)
    expect(count(asked, 'techcrunch.com/feed')).toBe(1)
  })

  it('a clock set back does not stop every source until it catches up', async () => {
    const { service, asked, clock, pass } = world()
    await service.tick()
    clock.now = NOW - 3 * HOUR_MS
    const from = asked.length
    await pass(2 * MINUTE_MS)
    for (const part of ['financialjuice', 'MES%3DF?interval=1m', 'ff_calendar', 'interval=5m']) expect(count(asked.slice(from), part), part).toBeGreaterThanOrEqual(1)
  })
})

describe('what the page is told when nothing comes in', () => {
  it('no connection: since when, once it has been ten minutes; nothing as soon as it is back', async () => {
    const { service, answers, clock, pass } = world()
    await service.tick()
    await pass(5 * MINUTE_MS)
    const last = clock.now
    const good = down(answers)
    await pass(8 * MINUTE_MS, true)
    expect((await cached(service)).silence).toEqual({ all: null, wire: null, prices: null, calendar: null })
    await pass(2 * HOUR_MS, true)
    const out = await cached(service)
    expect(out.silence).toEqual({ all: last, wire: null, prices: null, calendar: null })
    // What was there is still on show.
    expect(out.levels?.last).toBe(7009)
    Object.assign(answers, good)
    await pass(20_000, true)
    expect((await cached(service)).silence).toEqual({ all: null, wire: null, prices: null, calendar: null })
  })

  it('only the prices, only the wire, only the calendar: each is named on its own', async () => {
    const { service, answers, clock, pass } = world()
    await service.tick()
    await pass(MINUTE_MS, true)
    const at = clock.now
    for (const key of Object.keys(answers)) if (key.startsWith('chart/')) answers[key] = { status: 500, body: '' }
    await pass(20 * MINUTE_MS, true)
    const prices = (await cached(service)).silence
    expect(prices).toMatchObject({ all: null, wire: null, calendar: null })
    expect(at - prices.prices!).toBeLessThanOrEqual(MINUTE_MS)
    answers['financialjuice.com/feed'] = new Error('down')
    delete answers[FEEDS.find((feed) => feed.key === 'financialjuice')!.url]
    answers.ff_calendar_thisweek = { status: 503, body: '' }
    await pass(25 * MINUTE_MS, true)
    const both = (await cached(service)).silence
    expect(both.wire).toBeGreaterThan(at)
    // A calendar some minutes old is still today's: said after three hours.
    expect(both.calendar).toBeNull()
    await pass(4 * HOUR_MS, true)
    expect((await cached(service)).silence.calendar).toBeGreaterThan(0)
  })
})

describe('the Fed decision', () => {
  it('a site that is overloaded for three minutes at the release still gives the decision once it answers', async () => {
    const answers: Answers = { ...everything(), ...decisionStandIns(), ...wireStandIn() }
    const page = answers['monetary20261209a.htm']!
    answers['monetary20261209a.htm'] = { status: 503, body: '' }
    const { service, asked, clock, pass } = world({ answers, start: DECISION_AT })
    delete answers[FEEDS.find((feed) => feed.key === 'fed')!.url]
    await pass(3 * MINUTE_MS)
    expect(count(asked, STATEMENT_LINK)).toBeGreaterThan(4)
    expect((await cached(service)).out?.headline?.title ?? '').not.toContain('Fed cuts')
    answers['monetary20261209a.htm'] = page
    await pass(MINUTE_MS)
    expect((await cached(service)).out?.headline?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
    expect(clock.now - DECISION_AT).toBeLessThanOrEqual(4 * MINUTE_MS)
    // Read once, it is not asked for again.
    const read = count(asked, STATEMENT_LINK)
    await pass(10 * MINUTE_MS)
    expect(count(asked, STATEMENT_LINK)).toBe(read)
  })

  it('also when the feed that told of the statement has nothing new to say', async () => {
    const decision = decisionStandIns()
    const answers: Answers = { ...everything(), ...decision, 'feeds/press_monetary.xml': { ...decision['feeds/press_monetary.xml']!, etag: '"made-up"' }, 'monetary20261209a.htm': { status: 503, body: '' } }
    delete answers[FEEDS.find((feed) => feed.key === 'fed')!.url]
    const { service, pass } = world({ answers, start: DECISION_AT })
    await pass(2 * MINUTE_MS)
    answers['monetary20261209a.htm'] = decision['monetary20261209a.htm']!
    await pass(MINUTE_MS)
    expect((await cached(service)).out?.headline?.title).toBe('Fed cuts rates 25 bps to 3.50%–3.75%')
  })
})

describe('the contract on the map', () => {
  const mes = `chart/${encodeURIComponent('MES=F')}`
  const empty: Fetched = { status: 200, body: JSON.stringify({ chart: { result: [{ timestamp: [], indicators: { quote: [{}] } }], error: null } }) }
  const standIn = (snapshot: Awaited<ReturnType<typeof cached>>): string | null | undefined => snapshot.quotes.find((quote) => quote.key === 'MES')?.standIn

  it('one empty answer does not leave the page on the full-size contract for the rest of the run', async () => {
    const answers: Answers = { [`chart/${encodeURIComponent('ES=F')}`]: { status: 200, body: chartJson(MES_BARS) }, ...everything() }
    const good = answers[mes]!
    answers[mes] = empty
    const { service, asked, pass } = world({ answers })
    expect(standIn(await service.snapshot({ symbol: 'MES', mode: 'fresh' }))).toBe('ES, the full-size contract')
    answers[mes] = good
    await pass(6 * MINUTE_MS, true)
    const later = await service.snapshot({ symbol: 'MES', mode: 'cached', history: true })
    expect(standIn(later)).toBeNull()
    expect(later.history?.length).toBeGreaterThan(0)
    // From then on the stand-in is not asked any more.
    const from = asked.length
    await pass(5 * MINUTE_MS, true)
    expect(count(asked.slice(from), encodeURIComponent('/ES=F'))).toBe(0)
  })

  it('a slip while its own prices are held changes nothing on the page; only when it lasts does the stand-in take over, and the history stays', async () => {
    const answers: Answers = { [`chart/${encodeURIComponent('ES=F')}`]: { status: 200, body: chartJson(MES_BARS) }, ...everything() }
    const { service, pass } = world({ answers })
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    answers[mes] = empty
    await pass(3 * MINUTE_MS, true)
    expect(standIn(await cached(service))).toBeNull()
    await pass(15 * MINUTE_MS, true)
    const later = await service.snapshot({ symbol: 'MES', mode: 'cached', history: true })
    expect(standIn(later)).toBe('ES, the full-size contract')
    expect(later.history?.length).toBeGreaterThan(0)
  })

  it('reaches back eight days at the start and once an hour, five in between, and the older days stay', async () => {
    const older = MES_BARS.slice(0, 600).map((bar) => ({ ...bar, t: bar.t - 5 * 24 * HOUR_MS }))
    const answers: Answers = { 'MES%3DF?interval=1m&range=8d': { status: 200, body: chartJson([...older, ...MES_BARS]) }, ...everything() }
    const { service, asked, pass } = world({ answers })
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const first = await service.snapshot({ symbol: 'MES', mode: 'cached', history: true })
    await pass(10 * MINUTE_MS, true)
    expect(count(asked, 'MES%3DF?interval=1m&range=8d')).toBe(1)
    expect(count(asked, 'MES%3DF?interval=1m&range=5d')).toBeGreaterThanOrEqual(9)
    const later = await service.snapshot({ symbol: 'MES', mode: 'cached', history: true })
    expect(later.history?.[0]?.t).toBe(older[0]!.t)
    expect(later.history?.length).toBe(first.history?.length)
    await pass(HOUR_MS, true)
    expect(count(asked, 'MES%3DF?interval=1m&range=8d')).toBe(2)
  })

  it('a feed that no longer gives eight days is asked for five at once', async () => {
    const answers: Answers = { 'range=8d': { status: 422, body: '' }, ...everything() }
    const { service, asked } = world({ answers })
    expect((await service.snapshot({ symbol: 'MES', mode: 'fresh' })).levels?.last).toBe(7009)
    expect(count(asked, 'MES%3DF?interval=1m')).toBe(2)
  })
})

describe('asking for less', () => {
  it('a source is told which copy is held, and "still the same" keeps it and counts as an answer', async () => {
    const answers = everything()
    const wire = FEEDS.find((feed) => feed.key === 'financialjuice')!.url
    answers[wire] = { status: 200, body: feedXml(), etag: '"one"', modified: 'Wed, 09 Dec 2026 15:41:00 GMT' }
    const { service, sent, clock, pass } = world({ answers })
    await service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const before = (await cached(service)).latest.length
    await pass(MINUTE_MS, true)
    const marks = sent.filter(([url]) => url === wire).map(([, held]) => held)
    expect(marks).toEqual([undefined, { etag: '"one"', modified: 'Wed, 09 Dec 2026 15:41:00 GMT' }])
    const same = await cached(service)
    expect(same.latest).toHaveLength(before)
    expect(same.sources.find((source) => source.key === 'news')?.at).toBe(clock.now)
  })

  it('while the market is closed and nobody is looking, it hardly asks at all; on the hour before the open it is itself again', async () => {
    // Saturday noon.
    const saturday = ctMoment('2026-12-12', 12 * 60)
    const { service, asked, pass } = world({ start: saturday })
    await service.tick()
    const from = asked.length
    await pass(HOUR_MS)
    // The usual hour behind another tab is several times this.
    expect(asked.length - from).toBeLessThan(80)
    expect(count(asked.slice(from), 'MES%3DF?interval=1m')).toBe(2)
    const sunday = world({ start: ctMoment('2026-12-13', 16 * 60 + 5) })
    await sunday.service.tick()
    const before = sunday.asked.length
    await sunday.pass(20 * MINUTE_MS)
    expect(count(sunday.asked.slice(before), 'MES%3DF?interval=1m')).toBe(4)
  })

  it('a News tab he has not opened for days is not kept filled every five minutes; the calendar is, for the reminder', async () => {
    const cacheFile = tempFile()
    const first = world({ cacheFile })
    await first.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const kept = JSON.parse(readFileSync(cacheFile, 'utf8')) as Record<string, unknown>
    expect(kept.openedAt).toBe(NOW)
    writeFileSync(cacheFile, JSON.stringify({ ...kept, openedAt: NOW - 5 * 24 * HOUR_MS }))
    const later = world({ cacheFile })
    await later.service.tick()
    const from = later.asked.length
    await later.pass(HOUR_MS)
    expect(count(later.asked.slice(from), 'financialjuice')).toBe(4)
    expect(count(later.asked.slice(from), 'ff_calendar')).toBe(1)
    // Opened, everything goes at its quick pace at once.
    later.clock.now += 5 * MINUTE_MS
    const opened = later.asked.length
    await later.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    expect(count(later.asked.slice(opened), 'bloomberg.com/feeds/markets')).toBe(1)
  })

  it('the wire that is put together once an hour is asked just after the hour', async () => {
    const at: number[] = []
    const { service, asked, clock } = world({ start: ctMoment('2026-12-09', 9 * 60 + 50) })
    for (let turn = 0; turn < 4 * 60; turn++) {
      const before = count(asked, 'investinglive')
      await service.tick()
      if (count(asked, 'investinglive') > before) at.push(clock.now)
      clock.now += 15_000
    }
    const hour = ctMoment('2026-12-09', 10 * 60)
    expect(at.some((ms) => ms >= hour + 75_000 && ms <= hour + 90_000)).toBe(true)
    expect(at.length).toBeLessThanOrEqual(6)
  })
})

describe('the kept copy', () => {
  it('a time that is no time is left out with what it belongs to, and the rest is read', async () => {
    const cacheFile = tempFile()
    const first = world({ cacheFile })
    await first.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const kept = JSON.parse(readFileSync(cacheFile, 'utf8')) as { calendar: { at: number; value: Array<{ at: number }> }; feeds: Record<string, { at: number; value: Array<{ at: number }> }>; tiles: Record<string, { at: number; value: Array<{ t: number }> }> }
    kept.calendar.at = 9e18
    kept.feeds.financialjuice!.value[0]!.at = 9e18
    kept.tiles.oil!.value[0]!.t = -9e18
    writeFileSync(cacheFile, JSON.stringify(kept))
    const { service } = world({ cacheFile, answers: {} })
    const snapshot = await cached(service)
    expect(snapshot.events).toEqual([])
    expect(snapshot.quotes.map((quote) => quote.key)).not.toContain('oil')
    expect(snapshot.quotes.map((quote) => quote.key)).toContain('gold')
    expect(snapshot.latest.length).toBeGreaterThan(0)
    const times = [...snapshot.latest.flatMap((story) => [story.at, story.toldAt, story.seenAt]), ...snapshot.sources.map((source) => source.at ?? NOW)]
    for (const at of times) expect(Math.abs(at - NOW)).toBeLessThan(5 * 24 * HOUR_MS)
  })

  it('a copy from later than now is not taken for fresher than now', async () => {
    const cacheFile = tempFile()
    const first = world({ cacheFile, start: NOW + 5 * HOUR_MS })
    await first.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    const { service } = world({ cacheFile, answers: {} })
    expect((await cached(service)).sources.find((source) => source.key === 'calendar')?.at).toBe(NOW)
  })

  it('keeps what came out after the wire has dropped its line, and through a restart', async () => {
    const cacheFile = tempFile()
    const wire = FEEDS.find((feed) => feed.key === 'financialjuice')!.url
    const at = Date.parse('2026-12-10T08:30:00-05:00')
    const line = (title: string, ms: number): string => `<item><title>FinancialJuice: ${title}</title><link>https://www.financialjuice.com/News/${ms}</link><pubDate>${new Date(ms).toUTCString()}</pubDate><description></description></item>`
    const feed = (items: string): Fetched => ({ status: 200, body: `<rss version="2.0"><channel><title>Made-up wire</title>${items}</channel></rss>` })
    const answers: Answers = { ...everything(), [wire]: feed(line('US CPI MoM Actual 0.5% (Forecast 0.3%, Previous 0.1% ,Revision 0.2%)', at + 3000)) }
    const first = world({ answers, start: at + MINUTE_MS, cacheFile })
    await first.service.snapshot({ symbol: 'MES', mode: 'fresh' })
    answers[wire] = feed(line('A made-up line about something else', at + 60 * MINUTE_MS))
    await first.pass(70 * MINUTE_MS, true)
    const cpi = (snapshot: Awaited<ReturnType<typeof cached>>) => snapshot.events.find((event) => event.title === 'CPI m/m')
    expect(cpi(await cached(first.service))).toMatchObject({ actual: '0.5%', previous: '0.2%', revised: '0.2%' })
    const { service } = world({ cacheFile, answers: {}, start: at + 90 * MINUTE_MS })
    expect(cpi(await cached(service))).toMatchObject({ actual: '0.5%', revised: '0.2%' })
    expect(CALENDAR_ROWS.length).toBe((await cached(service)).events.length)
  })
})
