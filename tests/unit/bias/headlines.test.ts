/**
 * Many feeds into one list (src/shared/bias/news.ts) and the result of a release
 * (src/shared/bias/snapshot.ts). Every headline here is made up.
 */
import { describe, expect, it } from 'vitest'
import { MINUTE_MS } from '@shared/bias/clock'
import { isPreview, parseFeed, parseFigure, readHeadlines, releaseFigures, scoreHeadline, type FeedInput, type FeedItem, type PassedRelease } from '@shared/bias/news'
import { passedOf, resultOf } from '@shared/bias/snapshot'
import { ALLOWED_HOSTS, FEEDS, isAllowedUrl, outletName } from '@shared/bias/sources'
import type { EconEvent, Headline } from '@shared/bias/types'

const NOW = Date.UTC(2026, 11, 9, 18, 0)
const item = (title: string, minutesAgo: number, more: Partial<FeedItem> = {}): FeedItem => ({ title, link: `https://example.com/${encodeURIComponent(title.slice(0, 20))}`, at: NOW - minutesAgo * MINUTE_MS, summary: '', category: '', ...more })
const titles = (list: readonly Headline[]): string[] => list.map((headline) => headline.title)

describe('many feeds, one list', () => {
  it('a story several sources carry is shown once, names the others, and counts for more', () => {
    const feeds: FeedInput[] = [
      { source: 'One', items: [item('Oil jumps after a surprise inventory draw', 30)] },
      { source: 'Two', items: [item('Oil jumps after surprise inventory draw, traders say', 28)] },
      { source: 'Three', items: [item('Oil jumps after a surprise inventory draw', 25)] }
    ]
    const { top, latest } = readHeadlines(feeds, NOW)
    expect(top).toHaveLength(1)
    expect(latest).toHaveLength(1)
    expect(top[0]!.also.length).toBe(2)
    expect(new Set([top[0]!.source, ...top[0]!.also])).toEqual(new Set(['One', 'Two', 'Three']))
    const alone = readHeadlines([feeds[0]!], NOW).top[0]!
    expect(top[0]!.score).toBe(alone.score + 3)
  })

  it('an entry of a search across outlets goes by its outlet, loses the outlet from its title, and only known outlets are kept', () => {
    const feeds: FeedInput[] = [
      {
        source: 'Google News',
        kind: 'outlets',
        items: [
          item('Fed holds rates steady - Reuters', 10, { outlet: 'Reuters', summary: 'Fed holds rates steady Reuters' }),
          item('Fed holds rates steady - The Made-up Gazette', 9, { outlet: 'The Made-up Gazette' }),
          item('Oil prices rise on tanker attacks - Bloomberg.com', 20, { outlet: 'Bloomberg.com' }),
          item('Stocks rally into the close', 30)
        ]
      }
    ]
    const { latest } = readHeadlines(feeds, NOW)
    expect(latest.map((headline) => [headline.source, headline.title, headline.summary])).toEqual([
      ['Reuters', 'Fed holds rates steady', ''],
      ['Bloomberg', 'Oil prices rise on tanker attacks', '']
    ])
  })

  it('knows an outlet by the start of its name', () => {
    expect(outletName('Bloomberg.com')).toBe('Bloomberg')
    expect(outletName('ABC News - Breaking News, Latest News and Videos')).toBe('ABC News')
    expect(outletName('WSJ')).toBe('WSJ')
    expect(outletName('The Wall Street Journal')).toBe('WSJ')
    expect(outletName('Reutersish Daily')).toBeNull()
    expect(outletName('CNBCTV18')).toBeNull()
    expect(outletName('')).toBeNull()
  })

  it("a front page's first places count for more, but not for a story that is only politics, and what is about nothing is left out", () => {
    const front: FeedInput = {
      source: 'Google News',
      kind: 'outlets',
      ranked: true,
      items: [
        item('Court hears arguments on the president\'s travel order - AP News', 40, { outlet: 'AP News' }),
        item('A made-up celebrity wedding - CNN', 35, { outlet: 'CNN' }),
        item('Missiles hit a tanker in the strait of Hormuz - Reuters', 50, { outlet: 'Reuters' })
      ]
    }
    const plain: FeedInput = { source: 'Paper', items: [item('Missiles strike a port city overnight', 50)] }
    const { top, latest } = readHeadlines([front, plain], NOW)
    expect(titles(latest)).not.toContain('A made-up celebrity wedding')
    const politics = latest.find((headline) => headline.title.startsWith('Court hears'))!
    const tanker = latest.find((headline) => headline.title.startsWith('Missiles hit a tanker'))!
    const port = latest.find((headline) => headline.title.startsWith('Missiles strike a port'))!
    // Third place on the front page adds four; first place adds nothing to politics alone.
    expect(politics.score).toBe(scoreHeadline(politics.title, '').score)
    expect(tanker.score).toBe(scoreHeadline(tanker.title, '').score + 4)
    expect(port.score).toBe(scoreHeadline(port.title, '').score)
    expect(top[0]!.title).toBe(tanker.title)
  })

  it('the top five are not five tellings of one subject', () => {
    const fed = ['Fed decision due at one', 'Powell to speak after the Fed decision', 'What the FOMC dot plot may show', 'Fed governors split on the path', 'Traders bet on a Fed pause', 'Fed watchers eye the statement'].map((title, index) => item(title, 5 + index))
    const others = [item('Oil slides as inventories build', 30), item('Tariffs on chips to start next month', 45), item('Jobless claims fall to a three-month low', 50)]
    const { top, latest } = readHeadlines([{ source: 'Wire', items: [...fed, ...others] }], NOW)
    expect(top).toHaveLength(5)
    expect(top[0]!.tags[0]).toBe('Fed')
    expect(top.filter((headline) => headline.tags[0] === 'Fed').length).toBeLessThanOrEqual(3)
    expect(top.some((headline) => headline.tags.includes('Oil'))).toBe(true)
    expect(top.some((headline) => headline.tags.includes('Trade') || headline.tags.includes('Jobs'))).toBe(true)
    // Nothing is lost: the stream has them all, newest first.
    expect(latest).toHaveLength(9)
    expect(latest.map((headline) => headline.at)).toEqual([...latest.map((headline) => headline.at)].sort((a, b) => b - a))
  })

  it('what has just come out leads what is an hour old on the same subject', () => {
    const { top } = readHeadlines([{ source: 'Wire', items: [item('Fed officials see two cuts next year', 70), item('Fed chair says policy is well placed', 4)] }], NOW)
    expect(titles(top)).toEqual(['Fed chair says policy is well placed', 'Fed officials see two cuts next year'])
  })

  it("takes a wire's own name off the front of its titles", () => {
    const { latest } = readHeadlines([{ source: 'FinancialJuice', prefix: 'FinancialJuice:', items: [item('FinancialJuice: US crude inventories 2.4M vs 1.3M expected', 3)] }], NOW)
    expect(latest[0]).toMatchObject({ title: 'US crude inventories 2.4M vs 1.3M expected', source: 'FinancialJuice', tags: ['Oil', 'Data'] })
  })

  it('leaves out what is not news for the tape', () => {
    for (const title of ['Why Example Corp stock is rallying today', 'Example Corp stock was tumbling today', 'Prop trading: gold at its moving average']) expect(scoreHeadline(title, '').score, title).toBe(0)
    expect(readHeadlines([{ source: 'Wire', items: [item('Why Example Corp stock is rallying today', 3), item('A new chief executive at Example Corp', 4)] }], NOW).latest).toEqual([])
  })

  it('reads the outlet a feed entry names', () => {
    const xml = '<rss><channel><item><title>Fed holds rates steady - Reuters</title><link>https://news.google.com/rss/articles/made-up</link><pubDate>Wed, 09 Dec 2026 17:50:00 GMT</pubDate><description>&lt;a href="https://news.google.com/x"&gt;Fed holds rates steady&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Reuters&lt;/font&gt;</description><source url="https://www.reuters.com">Reuters</source></item></channel></rss>'
    expect(parseFeed(xml)[0]).toMatchObject({ title: 'Fed holds rates steady - Reuters', outlet: 'Reuters', link: 'https://news.google.com/rss/articles/made-up' })
  })

  it('every feed is on a host the app may ask, and has a pace', () => {
    for (const feed of FEEDS) {
      expect(isAllowedUrl(feed.url), feed.key).toBe(true)
      expect(feed.everyMs, feed.key).toBeGreaterThanOrEqual(5 * MINUTE_MS)
      expect(feed.hotMs, feed.key).toBeGreaterThanOrEqual(30_000)
    }
    expect(new Set(FEEDS.map((feed) => feed.key)).size).toBe(FEEDS.length)
    expect(FEEDS.filter((feed) => !feed.optional).map((feed) => feed.key)).toEqual(['financialjuice'])
    expect(ALLOWED_HOSTS).toContain('news.google.com')
  })
})

describe('what the five are made of', () => {
  it('a story whose title names no market subject is not one of the five, front page or not, and a strong verb alone earns no front-page place', () => {
    const feeds: FeedInput[] = [
      {
        source: 'Front page',
        kind: 'outlets',
        ranked: true,
        items: [item('Example Corp halts its supply chain changes - Reuters', 40, { outlet: 'Reuters' }), item('Treasury yields slip before the auction - Reuters', 45, { outlet: 'Reuters' })]
      },
      { source: 'Wire', items: [item('Gold steadies as the dollar eases', 50)] }
    ]
    const { top, latest } = readHeadlines(feeds, NOW)
    expect(titles(top)).toEqual(['Treasury yields slip before the auction'])
    // It is still in the list of everything, at what its verb alone is worth: the front page added nothing.
    const plain = latest.find((headline) => headline.title.startsWith('Example Corp'))!
    expect(plain.tags).toEqual([])
    expect(plain.score).toBe(scoreHeadline(plain.title, '').score)
    expect(scoreHeadline(plain.title, '').solid).toBe(false)
    expect(scoreHeadline('Stocks halt their slide', '').solid).toBe(true)
  })
})

describe('a bare line of figures', () => {
  it('is not one of the five: it is shown as figures, and stays in the list of everything', () => {
    const line = 'US Made-up Index MoM Actual 0.3% (Forecast 0.2%, Previous 0.1%)'
    const feeds: FeedInput[] = [{ source: 'Wire', prefix: 'Made-up Wire:', items: [item(`Made-up Wire: ${line}`, 2), item('Made-up Wire: US inflation rises 0.3%, more than forecast', 1)] }]
    // On its own words it would have been one of them.
    expect(scoreHeadline(line, '').score).toBeGreaterThanOrEqual(2)
    expect(scoreHeadline(line, '').tags.length).toBeGreaterThan(0)
    const { top, latest } = readHeadlines(feeds, NOW)
    expect(titles(top)).toEqual(['US inflation rises 0.3%, more than forecast'])
    expect(titles(latest)).toContain(line)
  })
})

describe('a preview of a release that is out', () => {
  const FED = /\b(fed|fomc|powell|rates?)\b/i
  // The decision came out a quarter of an hour ago.
  const out: PassedRelease[] = [{ at: NOW - 15 * MINUTE_MS, about: FED }]
  const story = (title: string, minutesAgo: number): { title: string; at: number } => ({ title, at: NOW - minutesAgo * MINUTE_MS })

  it('is a story written before the release, about it, in words of waiting', () => {
    for (const title of [
      'Stocks drift as investors await the Fed decision',
      'Fed Meeting Today: Investors Await Fed Decision — Live Updates',
      'Dow slips ahead of the Fed',
      'Fed seen holding rates steady as inflation cools',
      'Wall Street braces for Powell',
      'Fed set to raise rates, traders say',
      'Five things to watch at the Fed meeting',
      'Will the Fed raise rates today?'
    ])
      expect(isPreview(story(title, 70), out), title).toBe(true)
  })

  it('is not the result, not a story about something else, and not one that waits for nothing', () => {
    // Written after the release: whatever its words, it knows the result.
    expect(isPreview(story('Fed raises rates; markets await Powell', 10), out)).toBe(false)
    expect(isPreview({ title: 'Investors await the Fed decision', at: out[0]!.at }, out)).toBe(false)
    // A wire's clock can run a little ahead: a line from the release's last minute is on the result's side, one from before it is not.
    expect(isPreview({ title: 'Fed raises rates; Powell due at the half hour', at: out[0]!.at - 20_000 }, out)).toBe(false)
    expect(isPreview({ title: 'Fed decision due in two minutes', at: out[0]!.at - 2 * MINUTE_MS }, out)).toBe(true)
    // Written before it, in words of waiting, about something else.
    expect(isPreview(story('Oil climbs ahead of the producers meeting', 70), out)).toBe(false)
    // Written before it and about rates, with nothing waited for; the words of a result are not words of waiting.
    expect(isPreview(story('Mortgage rates fall to a two-year low', 70), out)).toBe(false)
    expect(isPreview(story('Rates fell more than expected at the auction, as expected', 70), out)).toBe(false)
    // No release out, no previews.
    expect(isPreview(story('Investors await the Fed decision', 70), [])).toBe(false)
  })

  it('is not one of the five once the release is out, and stays in the list of everything', () => {
    const feeds: FeedInput[] = [
      {
        source: 'Front page',
        kind: 'outlets',
        ranked: true,
        items: [item('Stocks slide as investors await the Fed decision - Reuters', 70, { outlet: 'Reuters' }), item('Fed raises rates by a quarter point - Reuters', 10, { outlet: 'Reuters' })]
      },
      { source: 'Wire', items: [item('Oil jumps ahead of the producers meeting', 90), item('Treasury yields fall as mortgage rates ease', 120), item('Fed seen raising rates today', 200)] }
    ]
    const waiting = ['Stocks slide as investors await the Fed decision', 'Fed seen raising rates today']
    // Before anything is out, both are among the five.
    for (const title of waiting) expect(titles(readHeadlines(feeds, NOW).top), title).toContain(title)
    const { top, latest } = readHeadlines(feeds, NOW, { top: 5, latest: 60 }, out)
    expect([...titles(top)].sort()).toEqual(['Fed raises rates by a quarter point', 'Oil jumps ahead of the producers meeting', 'Treasury yields fall as mortgage rates ease'])
    for (const title of waiting) expect(titles(latest), title).toContain(title)
  })
})

describe('the releases a story could have been a preview of', () => {
  const event = (title: string, minutesAgo: number, more: Partial<EconEvent> = {}): EconEvent => ({ id: title, title, country: 'USD', at: NOW - minutesAgo * MINUTE_MS, impact: 'high', forecast: '', previous: '', key: true, ...more })

  it('are the red-folder US releases already out whose words are known: no speech or press conference, none still to come, none older than any story listed', () => {
    const events = [
      event('CPI m/m', 50 * 60),
      event('Unemployment Claims', 300),
      event('Made-up Survey', 200),
      event('BOC Rate Statement', 180, { country: 'CAD' }),
      event('Crude Oil Inventories', 150, { impact: 'medium' }),
      event('Federal Funds Rate', 30),
      event('FOMC Press Conference', 5),
      event('Fed Chair Powell Speaks', 4),
      event('Retail Sales m/m', -60)
    ]
    const passed = passedOf(events, NOW)
    expect(passed.map((release) => (NOW - release.at) / MINUTE_MS)).toEqual([300, 30])
    expect(passed[0]!.about.test('Jobless claims fall')).toBe(true)
    expect(passed[1]!.about.test('Fed raises rates')).toBe(true)
  })

  it('knows a release by its name, not by any story on its subject', () => {
    const named = (title: string): RegExp => passedOf([event(title, 20)], NOW)[0]!.about
    const cases: Array<[release: string, waiting: string[], other: string[]]> = [
      ['Federal Funds Rate', ['Fed seen holding rates', 'Stocks edge higher before the rate decision', 'All eyes on Powell'], ['Mortgage rates will fall further, lenders say']],
      ['CPI m/m', ['Markets await the inflation report', 'CPI preview: what to expect'], ['Tariffs will lower inflation, the White House says']],
      ['Non-Farm Employment Change', ['Stocks muted ahead of the jobs report', 'Payrolls seen rising by 150K'], ['Example Corp will cut 14,000 jobs']],
      ['Unemployment Claims', ['Jobless claims due at 8:30'], ['Insurers brace for storm claims']],
      ['Crude Oil Inventories', ['Oil steady ahead of the EIA inventories'], ['Crude could climb on the supply risk']]
    ]
    for (const [release, waiting, other] of cases) {
      for (const title of waiting) expect(named(release).test(title), title).toBe(true)
      for (const title of other) expect(named(release).test(title), title).toBe(false)
    }
    // Put together: a company cutting jobs is not a story that waited for the jobs report.
    const out = passedOf([event('Non-Farm Employment Change', 20)], NOW)
    expect(isPreview({ title: 'Example Corp will cut 14,000 jobs', at: NOW - 90 * MINUTE_MS }, out)).toBe(false)
    expect(isPreview({ title: 'Stocks muted ahead of the jobs report', at: NOW - 90 * MINUTE_MS }, out)).toBe(true)
  })

  it("keeps ADP's count apart from the jobs report two days later", () => {
    const [adp] = passedOf([event('ADP Non-Farm Employment Change', 20)], NOW)
    expect(adp!.about.test('ADP private payrolls rise 150K')).toBe(true)
    expect(adp!.about.test('Private-sector hiring slows')).toBe(true)
    expect(adp!.about.test('What to expect from the jobs report on Friday')).toBe(false)
    const [jobs] = passedOf([event('Non-Farm Employment Change', 20)], NOW)
    expect(jobs!.about.test('What to expect from the jobs report on Friday')).toBe(true)
  })
})

describe("a release's figures", () => {
  it('reads a wire line of figures, with a revision and with no forecast, and nothing else', () => {
    expect(parseFigure('US Made-up Index MoM Actual 0.3% (Forecast 0.2%, Previous 0.1%)')).toEqual({ name: 'US Made-up Index MoM', actual: '0.3%', forecast: '0.2%', previous: '0.1%', revised: '' })
    expect(parseFigure('US Made-up Sales Actual 3.49M (Forecast 3.65M, Previous 3.75M, Revised 3.72M)')).toMatchObject({ actual: '3.49M', previous: '3.75M', revised: '3.72M' })
    // Two spaces before "Actual", a dash for no forecast, and a true minus sign on what is shown.
    expect(parseFigure('EIA Made-up Inventories  Actual -0.530M (Forecast -, Previous -0.590M)')).toEqual({ name: 'EIA Made-up Inventories', actual: '−0.530M', forecast: '', previous: '−0.590M', revised: '' })
    expect(parseFigure('Fed Made-up Rate Forecast (Next 2 Yrs) Actual 4.125% (Forecast 3.93%, Previous 3.875%)')).toMatchObject({ name: 'Fed Made-up Rate Forecast (Next 2 Yrs)', actual: '4.125%' })
    for (const title of ['Fed holds rates steady', 'Actual results beat the forecast', 'US index rose 0.3% (forecast 0.2%)']) expect(parseFigure(title), title).toBeNull()
  })

  it("keeps the US figures of the minutes around the release, the release's own first, each once, in the order they came", () => {
    const at = NOW - 10 * MINUTE_MS
    const line = (title: string, secondsAfter: number): FeedItem => ({ ...item(title, 0), at: at + secondsAfter * 1000 })
    const feeds: FeedInput[] = [
      {
        source: 'Wire',
        prefix: 'Wire:',
        // Newest first, as a feed lists them; the two of one second are in the order they came out when read from the end.
        items: [
          line('Wire: US Made-up Orders Actual 1.1% (Forecast 0.8%, Previous 2.8%)', 400),
          line('Wire: German Made-up Exports Actual -2.1% (Forecast 0.3%, Previous 2.0%)', 9),
          line('Wire: Fed Median Rate Forecast (Long Run) Actual 3.4% (Forecast 3.4%, Previous 3.3%)', 8),
          line('Wire: US Made-up Inventories Actual 1% (Forecast 0.9%, Previous 0.9%)', 6),
          line('Wire: Fed Median Rate Forecast (Next Yr) Actual 4.6% (Forecast 4.4%, Previous 4.1%)', 5),
          line('Wire: US Interest Rate Decision Actual 4.25% (Forecast 4.25%, Previous 4%)', 5),
          line('Wire: Fed speaker says nothing new', 4),
          line('Wire: US Made-up Claims Actual 205K (Forecast 220K, Previous 215K)', -200)
        ]
      },
      { source: 'Other wire', items: [line('US Interest Rate Decision Actual 4.25% (Forecast 4.25%, Previous 4%)', 7)] },
      { source: 'Search', kind: 'outlets', items: [line('US Made-up Gauge Actual 1 (Forecast 2, Previous 3) - Reuters', 3)] }
    ]
    const figures = releaseFigures(feeds, at - MINUTE_MS, at + 5 * MINUTE_MS, /\b(fed|rates?)\b/i)
    expect(figures.map((figure) => figure.name)).toEqual(['US Interest Rate Decision', 'Fed Median Rate Forecast (Next Yr)', 'Fed Median Rate Forecast (Long Run)', 'US Made-up Inventories'])
    expect(figures[0]).toMatchObject({ actual: '4.25%', forecast: '4.25%', previous: '4%', source: 'Wire', at: at + 5000 })
    expect(releaseFigures(feeds, at - MINUTE_MS, at + 5 * MINUTE_MS, null, 2).map((figure) => figure.name)).toEqual(['US Interest Rate Decision', 'Fed Median Rate Forecast (Next Yr)'])
    expect(releaseFigures(feeds, at + 10 * MINUTE_MS, at + 20 * MINUTE_MS, null)).toEqual([])
  })

  it('lists a projection given for several horizons in the order of the years, wherever the wire put them', () => {
    const at = NOW - 10 * MINUTE_MS
    const line = (title: string, secondsAfter: number): FeedItem => ({ ...item(title, 0), at: at + secondsAfter * 1000 })
    const rate = (horizon: string): string => `Fed Made-up Rate Forecast (${horizon}) Actual 4% (Forecast 4%, Previous 4%)`
    const growth = (horizon: string): string => `Fed Made-up Growth Forecast (${horizon}) Actual 2% (Forecast 2%, Previous 2%)`
    const feeds: FeedInput[] = [
      {
        source: 'Wire',
        // Newest first. The wire sent the horizons out of order, the decision in the same second as the first of them.
        items: [
          line(growth('Next Yr'), 9),
          line(growth('Current'), 9),
          line(rate('Next 2 Yrs'), 7),
          line('US Made-up Inventories Actual 1% (Forecast 0.9%, Previous 0.9%)', 6),
          line(rate('Next 3 Yrs'), 6),
          line(rate('Long Run'), 6),
          line(rate('Current'), 5),
          line('US Made-up Rate Decision Actual 4.25% (Forecast 4.25%, Previous 4%)', 5),
          line(rate('Next Yr'), 5)
        ]
      }
    ]
    const names = (limit: number): string[] => releaseFigures(feeds, at - MINUTE_MS, at + 5 * MINUTE_MS, /\b(fed|rates?)\b/i, limit).map((figure) => figure.name)
    expect(names(6)).toEqual([
      'US Made-up Rate Decision',
      'Fed Made-up Rate Forecast (Current)',
      'Fed Made-up Rate Forecast (Next Yr)',
      'Fed Made-up Rate Forecast (Next 2 Yrs)',
      'Fed Made-up Rate Forecast (Next 3 Yrs)',
      'Fed Made-up Rate Forecast (Long Run)'
    ])
    // The second projection is its own run after the first; the figure that is not the release's own comes last.
    expect(names(9).slice(6)).toEqual(['Fed Made-up Growth Forecast (Current)', 'Fed Made-up Growth Forecast (Next Yr)', 'US Made-up Inventories'])
  })
})

describe('the result of a release', () => {
  const event = (title: string): EconEvent => ({ id: title, title, country: 'USD', at: NOW - 3 * MINUTE_MS, impact: 'high', forecast: '', previous: '', key: true })
  const headline = (title: string, minutesAgo: number, score: number): Headline => ({ id: title, title, link: '', at: NOW - minutesAgo * MINUTE_MS, toldAt: NOW - minutesAgo * MINUTE_MS, seenAt: NOW - minutesAgo * MINUTE_MS, source: 'Wire', also: [], tellings: [], summary: '', body: [], bodyFrom: '', tags: [], sections: ['markets'], score, tier: 'high', heat: score })

  it('is the strongest headline about the same thing that is not older than the release', () => {
    const list = [headline('Fed seen holding rates today', 40, 30), headline('Fed holds rates at 3.75%–4.00%', 2, 25), headline('Fed statement drops the word patient', 1, 9), headline('Oil jumps', 1, 50)]
    expect(resultOf(event('Federal Funds Rate'), list)?.title).toBe('Fed holds rates at 3.75%–4.00%')
    // A press conference has no result: what the chair last said, and nothing until a line names the chair.
    expect(resultOf(event('FOMC Press Conference'), list)).toBeNull()
    expect(resultOf(event('FOMC Press Conference'), [...list, headline('Fed Chair Example: the made-up path is not set', 1, 3)])?.title).toBe('Fed Chair Example: the made-up path is not set')
  })

  it('knows what each kind of release is about', () => {
    const list = [headline('US CPI 0.3% vs 0.2% expected', 2, 8), headline('Initial jobless claims 219K vs 225K expected', 2, 8), headline('Nonfarm payrolls +180K vs +150K expected', 2, 8), headline('US Q3 GDP revised to 2.9%', 2, 8)]
    expect(resultOf(event('CPI m/m'), list)?.title).toContain('CPI')
    expect(resultOf(event('Unemployment Claims'), list)?.title).toContain('jobless claims')
    expect(resultOf(event('Non-Farm Employment Change'), list)?.title).toContain('payrolls')
    expect(resultOf(event('Prelim GDP q/q'), list)?.title).toContain('GDP')
  })

  it('is never a bare line of figures: those are shown as figures', () => {
    const figures = headline('US Interest Rate Decision Actual 4.25% (Forecast 4.25%, Previous 4%)', 1, 30)
    const words = headline('Fed raises rates by a quarter point', 1, 6)
    expect(resultOf(event('Federal Funds Rate'), [figures, words])).toBe(words)
    expect(resultOf(event('Federal Funds Rate'), [figures])).toBeNull()
  })

  it('is nothing while no such headline has come, and for a release it has no words for', () => {
    expect(resultOf(event('CPI m/m'), [headline('CPI preview: what to expect', 30, 9)])).toBeNull()
    expect(resultOf(event('Made-up Release'), [headline('Anything at all', 1, 9)])).toBeNull()
  })
})
