/**
 * The calendar, the headlines, the prices, the dates and the lean: each read from made-up sources
 * (tests/e2e/bias-data.ts). No figure or headline here is a real one.
 */
import { describe, expect, it } from 'vitest'
import { eventsOn, justOut, nextRed, parseCalendar, redAhead, redOut } from '@shared/bias/calendar'
import { ctClockLabel, MINUTE_MS } from '@shared/bias/clock'
import { dateNotes, FLAT_BY_MIN, futuresOpen, holidaysOf, nextHoliday, rollNote, sessionPhase, thirdFriday } from '@shared/bias/dates'
import { leanOf, signed } from '@shared/bias/lean'
import { sessionLevels } from '@shared/bias/levels'
import { parseFeed, readHeadlines, scoreHeadline } from '@shared/bias/news'
import { parseChart, quoteOf } from '@shared/bias/quotes'
import { buildSnapshot, emptyState, type BiasState } from '@shared/bias/snapshot'
import { chartUrl, FEEDS, isAllowedUrl, spanUrl, tileDef, TILES } from '@shared/bias/sources'
import type { Bar, MapSymbol } from '@shared/bias/types'
import { CALENDAR_ROWS, chartJson, feedXml, MES_BARS, MNQ_BARS, NOW, OTHER_BARS } from '../../e2e/bias-data'

const events = parseCalendar(CALENDAR_ROWS)

describe('calendar', () => {
  it('reads the rows into Chicago times, in order', () => {
    expect(events).toHaveLength(CALENDAR_ROWS.length)
    const rate = events.find((event) => event.title === 'Federal Funds Rate')!
    expect(ctClockLabel(rate.at)).toBe('1:00 PM')
    expect(rate).toMatchObject({ country: 'USD', impact: 'high', forecast: '3.75%', previous: '4.00%', key: true })
    expect(events.map((event) => event.at)).toEqual([...events.map((event) => event.at)].sort((a, b) => a - b))
    expect(events.find((event) => event.title === '10-y Bond Auction')).toMatchObject({ impact: 'medium', previous: '4.21|2.5', key: false })
  })

  it('skips what it cannot read and never throws', () => {
    expect(parseCalendar(null)).toEqual([])
    expect(parseCalendar({ rows: [] })).toEqual([])
    const odd = parseCalendar([null, 7, { title: 'No date' }, { title: '', date: '2026-12-09T08:30:00-05:00' }, { title: 'Odd impact', country: 'usd', date: '2026-12-09T08:30:00-05:00', impact: 'Purple', forecast: 3 }, ...CALENDAR_ROWS.slice(0, 1), ...CALENDAR_ROWS.slice(0, 1)])
    expect(odd.map((event) => event.title)).toEqual(['Odd impact', 'Unemployment Claims'])
    expect(odd[0]).toMatchObject({ country: 'USD', impact: 'low', forecast: '3' })
  })

  it("today's list is every US release and the high-impact ones of other currencies", () => {
    expect(eventsOn(events, '2026-12-09').map((event) => event.title)).toEqual(['Unemployment Claims', 'BOC Rate Statement', 'Crude Oil Inventories', '10-y Bond Auction', 'Federal Funds Rate', 'FOMC Press Conference'])
    expect(eventsOn(events, '2026-12-12')).toEqual([])
  })

  it('finds the next high-impact US release, the one just out, and those later in the week', () => {
    expect(nextRed(events, NOW)?.title).toBe('Federal Funds Rate')
    expect(nextRed(events, NOW + 5 * 3_600_000)?.title).toBe('CPI m/m')
    expect(nextRed(events, NOW + 7 * 86_400_000)).toBeNull()
    // Claims came out at 7:30 AM: just out at 7:36, not at 9:42.
    const claims = events.find((event) => event.title === 'Unemployment Claims')!
    expect(justOut(events, claims.at + 6 * MINUTE_MS, 10 * MINUTE_MS)?.title).toBe('Unemployment Claims')
    expect(justOut(events, NOW, 10 * MINUTE_MS)).toBeNull()
    // Every one already out, however long ago inside the reach asked for: at 9:42 claims, by 1:31 PM the decision and the press conference too.
    expect(redOut(events, NOW, 36 * 60 * MINUTE_MS).map((event) => event.title)).toEqual(['Unemployment Claims'])
    expect(redOut(events, NOW, 60 * MINUTE_MS)).toEqual([])
    expect(redOut(events, NOW + 229 * MINUTE_MS, 36 * 60 * MINUTE_MS).map((event) => event.title)).toEqual(['Unemployment Claims', 'Federal Funds Rate', 'FOMC Press Conference'])
    expect(redAhead(events, '2026-12-09').map((event) => event.title)).toEqual(['CPI m/m'])
  })
})

describe('headlines', () => {
  it('reads a feed: wrapped titles, escaped markup, character codes', () => {
    const items = parseFeed(feedXml())
    expect(items).toHaveLength(6)
    expect(items[0]).toMatchObject({ title: 'Fed seen holding rates steady as inflation cools', link: 'https://investinglive.com/news/made-up-0/', summary: 'Traders expect no change at this afternoon’s decision.', category: 'News' })
    expect(items[0]!.at).toBe(NOW - 18 * MINUTE_MS)
  })

  it('reads an Atom feed and a feed that escapes its markup twice', () => {
    const atom = `<feed><entry><title>Made-up &amp;amp; escaped</title><link rel="alternate" href="https://example.com/a?x=1&amp;y=2"/><updated>2026-12-09T15:00:00Z</updated><summary>&lt;p&gt;Body &amp;amp; more&lt;/p&gt;</summary></entry></feed>`
    expect(parseFeed(atom)).toEqual([{ title: 'Made-up & escaped', link: 'https://example.com/a?x=1&y=2', at: Date.UTC(2026, 11, 9, 15), summary: 'Body & more', category: '' }])
  })

  it('takes nothing from text that is not a feed, an item with no date, or a link that is not a web address', () => {
    expect(parseFeed('<html><body>Service unavailable</body></html>')).toEqual([])
    expect(parseFeed('<rss><item><title>No date</title></item></rss>')).toEqual([])
    expect(parseFeed('<rss><item><title>Odd link</title><link>javascript:alert(1)</link><pubDate>Wed, 09 Dec 2026 15:00:00 GMT</pubDate></item></rss>')[0]).toMatchObject({ title: 'Odd link', link: '' })
    expect(parseFeed(7 as unknown as string)).toEqual([])
  })

  it('scores a headline by what it is about', () => {
    expect(scoreHeadline('Fed seen holding rates steady as inflation cools', '')).toEqual({ score: 9, tags: ['Fed', 'Inflation'], solid: true })
    expect(scoreHeadline('Example Corp names a new chief executive', '').score).toBe(0)
    // The summary counts half, and gives no tag.
    expect(scoreHeadline('A quiet morning', 'Tariffs were mentioned.')).toEqual({ score: 2, tags: [], solid: true })
    // Politics or a company on its own is a soft subject.
    expect(scoreHeadline('The president signs an executive order', '')).toEqual({ score: 3, tags: ['Washington'], solid: false })
    // Another country's economy counts half, unless the headline is also about the US.
    expect(scoreHeadline('China inflation slows again', '').score).toBe(2)
    expect(scoreHeadline('China inflation slows as US tariffs bite', '').score).toBe(8)
    // "us" the word is not the country.
    expect(scoreHeadline('China inflation: what it means for us', '').score).toBe(2)
  })

  it('ranks by topic and age, shows a story once, and drops what is old', () => {
    const { top, latest } = readHeadlines([{ source: 'Made-up', items: parseFeed(feedXml()) }], NOW)
    expect(top.map((item) => item.title)).toEqual(['Fed seen holding rates steady as inflation cools', 'Oil jumps after a surprise inventory draw', 'Stocks edge higher before the rate decision'])
    expect(top.map((item) => item.tier)).toEqual(['high', 'high', 'high'])
    expect(top[0]).toMatchObject({ source: 'Made-up', also: [], tags: ['Fed', 'Inflation'], score: 10.35 })
    // The stream is the same stories by time; what is about nothing on the list, or two days old, is in neither.
    expect(latest.map((item) => item.title)).toEqual(['Fed seen holding rates steady as inflation cools', 'Oil jumps after a surprise inventory draw', 'Stocks edge higher before the rate decision'])
    for (const list of [top, latest]) expect(list.some((item) => /two days ago|Example Corp|China factory/.test(item.title))).toBe(false)
  })
})

describe('prices', () => {
  it('reads chart data into bars, skipping empty rows and squaring up odd ones', () => {
    expect(parseChart(JSON.parse(chartJson(MES_BARS)))).toEqual(MES_BARS)
    const odd = { chart: { result: [{ timestamp: [60, 120, 180, 180, 240], indicators: { quote: [{ open: [10, null, 12, 12, 13], high: [9, 11, 12.5, 12.5, null], low: [9.5, 11, 11.5, 11.5, null], close: [10.5, null, 12.25, 12.25, 12.5] }] } }] } }
    expect(parseChart(odd)).toEqual([
      // A high under the close is raised to it.
      { t: 60_000, o: 10, h: 10.5, l: 9.5, c: 10.5 },
      { t: 180_000, o: 12, h: 12.5, l: 11.5, c: 12.25 },
      { t: 240_000, o: 13, h: 13, l: 12.5, c: 12.5 }
    ])
    expect(parseChart({ chart: { result: null, error: { code: 'Not Found' } } })).toBeNull()
    expect(parseChart('nope')).toBeNull()
  })

  it("measures the change from the last price of the trading day before", () => {
    const quote = quoteOf(tileDef('MES'), MES_BARS)!
    expect(quote).toMatchObject({ key: 'MES', last: 7009, previousClose: 6995, change: 14, standIn: null })
    expect(quote.changePct).toBeCloseTo(0.2001, 3)
    expect(quote.spark.length).toBeGreaterThan(10)
    expect(quote.spark.length).toBeLessThanOrEqual(62)
    expect(quote.spark[quote.spark.length - 1]).toBe(7009)
    // One day of data has no close to measure from.
    const oneDay = MES_BARS.filter((bar: Bar) => bar.t >= Date.UTC(2026, 11, 8, 23, 0))
    expect(quoteOf(tileDef('MES'), oneDay)).toMatchObject({ last: 7009, previousClose: null, change: null, changePct: null })
    expect(quoteOf(tileDef('MES'), [])).toBeNull()
  })

  it('only asks the addresses on its list', () => {
    expect(chartUrl('MES=F', '1m')).toBe('https://query1.finance.yahoo.com/v8/finance/chart/MES%3DF?interval=1m&range=5d&includePrePost=true')
    expect(chartUrl('^VIX', '5m', 2)).toContain('https://query2.finance.yahoo.com/v8/finance/chart/%5EVIX?interval=5m')
    for (const def of TILES) for (const symbol of def.symbols) expect(isAllowedUrl(chartUrl(symbol, '5m'))).toBe(true)
    expect(spanUrl('MESZ26.CME', 1_796_000_000_999, 1_796_082_800_000, 2)).toBe('https://query2.finance.yahoo.com/v8/finance/chart/MESZ26.CME?interval=1m&period1=1796000000&period2=1796082800&includePrePost=true')
    expect(isAllowedUrl(spanUrl('MES=F', 1_796_000_000_000, 1_796_082_800_000))).toBe(true)
    expect(isAllowedUrl('http://query1.finance.yahoo.com/v8/finance/chart/ES')).toBe(false)
    expect(isAllowedUrl('https://query1.finance.yahoo.com.example.com/')).toBe(false)
    expect(isAllowedUrl('https://user:pw@investinglive.com/feed')).toBe(false)
    expect(isAllowedUrl('file:///etc/passwd')).toBe(false)
    expect(isAllowedUrl('not an address')).toBe(false)
  })
})

describe('dates', () => {
  it('finds the contract roll by rule', () => {
    expect(thirdFriday(2026, 12)).toBe('2026-12-18')
    expect(thirdFriday(2027, 3)).toBe('2027-03-19')
    expect(rollNote('2026-12-09')).toEqual({ day: '2026-12-14', expiry: '2026-12-18', daysTo: 5, active: false, next: 'March (H)' })
    expect(rollNote('2026-12-15')).toMatchObject({ day: '2026-12-14', active: true })
    expect(rollNote('2026-12-18')).toMatchObject({ expiry: '2026-12-18', active: true })
    // The day after the old contract stops, the next roll is March's.
    expect(rollNote('2026-12-19')).toMatchObject({ day: '2027-03-15', expiry: '2027-03-19', active: false, next: 'June (M)' })
  })

  it('knows the US market holidays of a year', () => {
    const days = (year: number): Record<string, string> => Object.fromEntries(holidaysOf(year).map((item) => [item.name, item.day]))
    expect(days(2026)).toMatchObject({
      "New Year's Day": '2026-01-01',
      'Martin Luther King Jr. Day': '2026-01-19',
      "Presidents' Day": '2026-02-16',
      'Good Friday': '2026-04-03',
      'Memorial Day': '2026-05-25',
      Juneteenth: '2026-06-19',
      // The Fourth is a Saturday in 2026: kept on the Friday.
      'Independence Day': '2026-07-03',
      'Labor Day': '2026-09-07',
      Thanksgiving: '2026-11-26',
      'The day after Thanksgiving': '2026-11-27',
      'Christmas Eve': '2026-12-24',
      'Christmas Day': '2026-12-25'
    })
    expect(days(2027)).toMatchObject({ 'Good Friday': '2027-03-26', Juneteenth: '2027-06-18', 'Independence Day': '2027-07-05', 'Christmas Day': '2027-12-24' })
    // Christmas kept on Friday the 24th: that day is the holiday, not a short Christmas Eve.
    expect(days(2027)['Christmas Eve']).toBeUndefined()
    // New Year's Day 2028 is a Saturday: not kept on the Friday, so it is not in the list.
    expect(days(2028)["New Year's Day"]).toBeUndefined()
  })

  it('says the next holiday only when it is near', () => {
    expect(nextHoliday('2026-12-09')).toBeNull()
    expect(nextHoliday('2026-12-11')).toMatchObject({ day: '2026-12-24', name: 'Christmas Eve', daysTo: 13 })
    expect(nextHoliday('2026-12-25')).toMatchObject({ name: 'Christmas Day', daysTo: 0 })
    expect(nextHoliday('2026-12-28')).toMatchObject({ day: '2027-01-01', name: "New Year's Day", daysTo: 4 })
    expect(dateNotes('2026-12-09').holiday).toBeNull()
  })

  it('knows when the futures trade and what part of the day it is', () => {
    expect(futuresOpen(0, 16 * 60 + 59)).toBe(false)
    expect(futuresOpen(0, 17 * 60)).toBe(true)
    expect(futuresOpen(3, 16 * 60 + 30)).toBe(false)
    expect(futuresOpen(3, 9 * 60)).toBe(true)
    expect(futuresOpen(5, 16 * 60)).toBe(false)
    expect(futuresOpen(6, 12 * 60)).toBe(false)
    expect(sessionPhase(3, 9 * 60 + 42)).toBe('New York morning')
    expect(sessionPhase(3, 2 * 60)).toBe('London session')
    expect(sessionPhase(2, 20 * 60)).toBe('Asia session')
    expect(sessionPhase(3, 16 * 60 + 10)).toBe('Daily break until 5:00 PM')
    expect(sessionPhase(6, 10 * 60)).toBe('Market closed')
    expect(sessionPhase(5, 16 * 60 + 10)).toBe('Market closed')
  })

  it('reminds prop accounts that must be flat by 3:45 PM Chicago: fifteen minutes before the futures pause', () => {
    expect(FLAT_BY_MIN).toBe(15 * 60 + 45)
    expect(futuresOpen(3, FLAT_BY_MIN)).toBe(true)
    expect(futuresOpen(3, FLAT_BY_MIN + 15)).toBe(false)
    expect(sessionPhase(3, FLAT_BY_MIN)).toBe('After the cash close')
  })
})

function stateAt(now: number): BiasState {
  const state = emptyState()
  state.calendar = { value: events, at: now, error: null }
  state.feeds.investinglive = { value: parseFeed(feedXml()), at: now, error: null }
  state.minute.MES = { value: MES_BARS, at: now, error: null, standIn: null }
  state.minute.MNQ = { value: MNQ_BARS, at: now, error: null, standIn: null }
  const five: Record<string, string> = { oil: 'CL=F', vix: '^VIX', us10y: '^TNX', dollar: 'DX-Y.NYB', gold: 'GC=F' }
  for (const [key, symbol] of Object.entries(five)) state.tiles[key as 'oil'] = { value: OTHER_BARS[symbol]!, at: now, error: null, standIn: null }
  return state
}

describe('the lean and the snapshot', () => {
  const snap = (symbol: MapSymbol, now = NOW) => buildSnapshot(stateAt(now), symbol, now)

  it('counts the signs for MES, each with its number', () => {
    const lean = snap('MES').lean!
    expect(lean.reasons.map((reason) => [reason.key, reason.vote, reason.text])).toEqual([
      ['index', 1, "MES is up 0.20% since yesterday's close"],
      ['previousDay', -1, "Took yesterday's high (7,012.50) at 8:45 AM and is back under it"],
      ['london', -1, 'Took the London high (7,010.50) at 8:41 AM and is back under it'],
      ['asia', 1, 'Above the Asia high (7,008.75)'],
      ['vix', 1, 'VIX is down 4.00% to 16.80: fear is easing'],
      ['us10y', 0, '10-year yield is steady at 4.26% (+1.0 bp)'],
      ['dollar', 0, 'Dollar is steady (−0.10%)'],
      ['oil', 0, 'Crude oil is up 2.00% to $71.40: it feeds inflation talk, and takes no side here']
    ])
    // +2 (index) -2 (yesterday) -1 (London) +1 (Asia) +1 (VIX) over 8.5 of weight.
    expect(lean).toMatchObject({ side: 'mixed', up: 3, down: 2, score: 0.12, cautions: [] })
  })

  it('reads MNQ from its own numbers, and weighs the yield more for it', () => {
    const lean = snap('MNQ').lean!
    expect(lean.side).toBe('bullish')
    expect(lean.reasons.find((reason) => reason.key === 'previousDay')).toMatchObject({ vote: 1, text: "Above yesterday's high (25,210.00)" })
    expect(lean.reasons.find((reason) => reason.key === 'us10y')!.weight).toBe(1.5)
    expect(lean.score).toBeGreaterThan(0.6)
  })

  it('says what to keep in mind: a release near the clock, old prices, a closed market, the indexes disagreeing', () => {
    const rate = events.find((event) => event.title === 'Federal Funds Rate')!
    const input = (now: number) => {
      const made = snap('MES', NOW)
      const quote = (key: string) => made.quotes.find((item) => item.key === key) ?? null
      return { symbol: 'MES' as const, index: quote('MES'), other: quote('MNQ'), levels: made.levels, vix: quote('vix'), us10y: quote('us10y'), dollar: quote('dollar'), oil: quote('oil'), events, now }
    }
    expect(leanOf(input(rate.at - 40 * MINUTE_MS))!.cautions).toContain('Federal Funds Rate at 1:00 PM (in 40 min). The number can flip this.')
    expect(leanOf(input(rate.at + 4 * MINUTE_MS))!.cautions).toContain('Federal Funds Rate came out 4 min ago. Let the first move settle.')
    expect(leanOf(input(NOW + 50 * MINUTE_MS))!.cautions).toEqual(['Prices are 51 min old.'])
    // Saturday.
    expect(leanOf(input(NOW + 3 * 86_400_000))!).toMatchObject({ side: 'none', why: 'the market is closed', cautions: ['This is where it stood at the close.'] })
    const base = input(NOW)
    const split = leanOf({ ...base, other: { ...base.other!, changePct: -0.4 } })!
    expect(split.cautions).toEqual([`MES and MNQ disagree (MES ${signed(base.index!.changePct!, 2, '%')}, MNQ −0.40%).`])
  })

  it('no price, no lean', () => {
    const state = stateAt(NOW)
    delete state.minute.MES
    expect(buildSnapshot(state, 'MES', NOW)).toMatchObject({ lean: null, levels: null, candles: [] })
    expect(buildSnapshot(emptyState(), 'MES', NOW)).toMatchObject({ lean: null, quotes: [], headlines: [], events: [] })
  })

  it('builds everything the view shows', () => {
    const made = snap('MES')
    expect(made.quotes.map((quote) => quote.key)).toEqual(['MES', 'MNQ', 'oil', 'vix', 'us10y', 'dollar', 'gold'])
    expect(made.levels).toEqual(sessionLevels(MES_BARS))
    // The map starts at the previous day session and is drawn in five-minute bars.
    expect(ctClockLabel(made.candles[0]!.t)).toBe('8:30 AM')
    expect(made.candles.length).toBeLessThanOrEqual(640)
    expect(made.candles[made.candles.length - 1]!.c).toBe(7009)
    expect(made.headlines[0]!.title).toBe('Fed seen holding rates steady as inflation cools')
    expect(made.dates.roll.day).toBe('2026-12-14')
    expect(made.sources.map((source) => [source.key, source.label, source.error])).toEqual([
      ['calendar', 'Forex Factory', null],
      ['news', `News (1 of ${FEEDS.length} sources)`, null],
      ['prices', 'Yahoo Finance', null]
    ])
  })
})
