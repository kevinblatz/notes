/**
 * Made-up sources for the News tab's tests, in the shapes the real ones answer with: a week of
 * calendar rows, news feeds, a rate statement, and chart data for each price. Every price, figure,
 * headline and statement here is invented: nothing is a real market's or a real publisher's (the
 * outlet names on the search feed are there only because the reader keeps known outlets).
 *
 * "Now" is Wednesday 9 December 2026, 9:42 AM in Chicago. The prices are drawn through hand-set
 * points, so each level lands on a known price at a known minute:
 *
 * MES   previous day session: high 7,012.50 (10:15 AM), low 6,978.25 (1:00 PM), close 6,995.00
 *       Asia: high 7,008.75 (8:30 PM), low 6,997.50 (10:15 PM)
 *       London: low 6,994.25 (2:10 AM), high 7,010.50 (3:20 AM)
 *       then 7,014.75 at 8:50 AM (through the London high and yesterday's high) and back to 7,009.00
 * MNQ   up all the way: above yesterday's high and the London and Asia highs.
 */
import type { Bar } from '@shared/bias/types'

const MINUTE = 60_000
/** Chicago is six hours behind UTC in December. */
const ct = (date: number, hour: number, minute: number): number => Date.UTC(2026, 11, date, hour + 6, minute)

export const NOW = ct(9, 9, 42)

type Point = [at: number, price: number]

/** One-minute bars along straight lines between the points, to the nearest tick, without the 4:00 to 5:00 PM break. */
export function barsThrough(points: readonly Point[], tick = 0.25): Bar[] {
  const round = (value: number): number => Math.round(value / tick) * tick
  const at = (t: number): number => {
    for (let index = 1; index < points.length; index++) {
      const [t0, p0] = points[index - 1]!
      const [t1, p1] = points[index]!
      if (t <= t1) return round(p0 + ((p1 - p0) * (t - t0)) / (t1 - t0))
    }
    return round(points[points.length - 1]![1])
  }
  const bars: Bar[] = []
  const end = points[points.length - 1]![0]
  for (let t = points[0]![0]; t < end; t += MINUTE) {
    const hourUtc = new Date(t).getUTCHours()
    if (hourUtc === 22) continue
    const o = at(t)
    const c = at(t + MINUTE)
    bars.push({ t, o, h: Math.max(o, c), l: Math.min(o, c), c })
  }
  return bars
}

export const MES_BARS = barsThrough([
  [ct(7, 17, 0), 6990],
  [ct(7, 21, 0), 6996],
  [ct(8, 2, 30), 6984],
  [ct(8, 8, 30), 6992],
  [ct(8, 10, 15), 7012.5],
  [ct(8, 13, 0), 6978.25],
  [ct(8, 16, 0), 6995],
  [ct(8, 17, 0), 6995],
  [ct(8, 19, 0), 7003],
  [ct(8, 20, 30), 7008.75],
  [ct(8, 22, 15), 6997.5],
  [ct(8, 23, 0), 7000],
  [ct(9, 1, 0), 7002],
  [ct(9, 2, 10), 6994.25],
  [ct(9, 3, 20), 7010.5],
  [ct(9, 4, 0), 7006],
  [ct(9, 8, 30), 7005],
  [ct(9, 8, 50), 7014.75],
  [NOW, 7009]
])

export const MNQ_BARS = barsThrough([
  [ct(7, 17, 0), 25_090],
  [ct(8, 8, 30), 25_100],
  [ct(8, 9, 30), 25_080],
  [ct(8, 14, 0), 25_210],
  [ct(8, 16, 0), 25_150],
  [ct(8, 17, 0), 25_150],
  [ct(8, 19, 0), 25_160],
  [ct(8, 22, 30), 25_190],
  [ct(9, 1, 0), 25_185],
  [ct(9, 3, 45), 25_240],
  [ct(9, 8, 30), 25_230],
  [NOW, 25_262.5]
])

/** A price that drifts from yesterday's close to where it is now. */
const drift = (from: number, to: number, tick: number): Bar[] =>
  barsThrough(
    [
      [ct(7, 17, 0), from],
      [ct(8, 16, 0), from],
      [ct(8, 17, 0), from],
      [NOW, to]
    ],
    tick
  )

export const OTHER_BARS: Record<string, Bar[]> = {
  'CL=F': drift(70, 71.4, 0.01),
  '^VIX': drift(17.5, 16.8, 0.01),
  '^TNX': drift(4.25, 4.26, 0.001),
  'DX-Y.NYB': drift(99.5, 99.4, 0.01),
  'GC=F': drift(4100, 4112.3, 0.1)
}

/** Chart data as the price feed answers: seconds in `timestamp`, prices beside them. */
export function chartJson(bars: readonly Bar[]): string {
  return JSON.stringify({
    chart: {
      result: [
        {
          meta: { currency: 'USD' },
          timestamp: bars.map((bar) => bar.t / 1000),
          indicators: { quote: [{ open: bars.map((bar) => bar.o), high: bars.map((bar) => bar.h), low: bars.map((bar) => bar.l), close: bars.map((bar) => bar.c), volume: bars.map(() => 1) }] }
        }
      ],
      error: null
    }
  })
}

/** Rows as the calendar's export writes them (New York offset). The figures are invented. */
export const CALENDAR_ROWS = [
  { title: 'Unemployment Claims', country: 'USD', date: '2026-12-09T08:30:00-05:00', impact: 'High', forecast: '220K', previous: '215K' },
  { title: 'Trade Balance', country: 'EUR', date: '2026-12-09T02:00:00-05:00', impact: 'Low', forecast: '', previous: '' },
  { title: 'BOC Rate Statement', country: 'CAD', date: '2026-12-09T09:45:00-05:00', impact: 'High', forecast: '', previous: '' },
  { title: 'Crude Oil Inventories', country: 'USD', date: '2026-12-09T10:30:00-05:00', impact: 'Low', forecast: '-1.2M', previous: '0.6M' },
  { title: '10-y Bond Auction', country: 'USD', date: '2026-12-09T13:01:00-05:00', impact: 'Medium', forecast: '', previous: '4.21|2.5' },
  { title: 'Federal Funds Rate', country: 'USD', date: '2026-12-09T14:00:00-05:00', impact: 'High', forecast: '3.75%', previous: '4.00%' },
  { title: 'FOMC Press Conference', country: 'USD', date: '2026-12-09T14:30:00-05:00', impact: 'High', forecast: '', previous: '' },
  { title: 'CPI m/m', country: 'USD', date: '2026-12-10T08:30:00-05:00', impact: 'High', forecast: '0.3%', previous: '0.2%' },
  { title: 'PPI m/m', country: 'USD', date: '2026-12-11T08:30:00-05:00', impact: 'Medium', forecast: '0.2%', previous: '0.1%' }
]

const rssDate = (ms: number): string => new Date(ms).toUTCString()

const HEADLINES: Array<[minutesAgo: number, title: string, summary: string]> = [
  [18, 'Fed seen holding rates steady as inflation cools', 'Traders expect no change at this afternoon&#8217;s decision.'],
  [47, 'Oil jumps after a surprise inventory draw', 'Crude rose more than two percent.'],
  [95, 'Example Corp names a new chief executive', 'The board made the appointment on Tuesday.'],
  [130, 'Stocks edge higher before the rate decision', 'Index futures were little changed overnight.'],
  [200, 'China factory prices rise for a third month', 'A made-up summary.'],
  [3000, 'A headline from two days ago about tariffs', 'Too old to be shown.']
]

/** A feed in the usual shape: CDATA titles, escaped markup in the description. */
export function feedXml(now: number = NOW): string {
  const items = HEADLINES.map(
    ([minutesAgo, title, summary], index) =>
      `<item><title><![CDATA[${title}]]></title><link>https://investinglive.com/news/made-up-${index}/</link><pubDate>${rssDate(now - minutesAgo * MINUTE)}</pubDate><category><![CDATA[News]]></category><description><![CDATA[<p>${summary}</p>]]></description></item>`
  ).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Made-up feed</title>\n${items}\n</channel></rss>`
}

export interface StandIn {
  status: number
  body: string
}

const ok = (body: string): StandIn => ({ status: 200, body })

/**
 * A front page in the shape of a news search: each item ends with its outlet's name and carries
 * it in `<source>`. One story is the wire's own lead under another outlet's name, one comes from
 * an outlet the reader does not know, and the rest are a front page's usual mix.
 */
const FRONT_PAGE: Array<[minutesAgo: number, title: string, outlet: string]> = [
  [16, 'Fed seen holding rates steady as inflation cools', 'Reuters'],
  [33, 'Treasury yields slip before the Fed decision', 'CNBC'],
  [70, 'Gold steadies as the dollar eases', 'Bloomberg'],
  [12, 'Ten gadgets we loved this year', 'A Made-up Gadget Blog'],
  [150, 'Jobless claims fall to 205K vs 220K expected', 'MarketWatch']
]

export function frontPageXml(now: number = NOW): string {
  const items = FRONT_PAGE.map(
    ([minutesAgo, title, outlet], index) =>
      `<item><title>${title} - ${outlet}</title><link>https://news.google.com/rss/articles/made-up-${index}</link><pubDate>${rssDate(now - minutesAgo * MINUTE)}</pubDate><description>&lt;a href="https://news.google.com/rss/articles/made-up-${index}"&gt;${title}&lt;/a&gt;</description><source url="https://example.com">${outlet}</source></item>`
  ).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Made-up front page</title>\n${items}\n</channel></rss>`
}

/** The calendar, the wire and every price answering, keyed by a piece of the address (see `testHooks.biasResponses`). */
export function standIns(): Record<string, StandIn> {
  const out: Record<string, StandIn> = {
    ff_calendar_thisweek: ok(JSON.stringify(CALENDAR_ROWS)),
    'investinglive.com/feed': ok(feedXml()),
    [`chart/${encodeURIComponent('MES=F')}`]: ok(chartJson(MES_BARS)),
    [`chart/${encodeURIComponent('MNQ=F')}`]: ok(chartJson(MNQ_BARS))
  }
  for (const [symbol, bars] of Object.entries(OTHER_BARS)) out[`chart/${encodeURIComponent(symbol)}`] = ok(chartJson(bars))
  return out
}

/** The front page as well: a second source, so one story is carried twice. */
export const frontPageStandIn = (now: number = NOW): Record<string, StandIn> => ({ 'section/topic/BUSINESS': ok(frontPageXml(now)) })

/**
 * A technology desk, and a second one that carries its lead: made-up stories, the first with the
 * story's own text as such a feed carries it, one with a line of summary, the rest a bare
 * headline. Three are from hours ago, so the page has older news to fold away.
 */
const TECH: Array<[minutesAgo: number, title: string, summary: string, text: string[]]> = [
  [
    25,
    'Example Labs shows an AI model that writes its own tests',
    'Example Labs said its new model can test the code it produces.',
    ['Example Labs said on Wednesday that its new model can write and run tests for the code it produces.', 'The company, which is made up, said the model would reach its customers early next year.']
  ],
  [64, 'A made-up chip maker opens a second plant', 'The plant is to open in 2028.', []],
  [80, 'A made-up studio delays its next game', '', []],
  [110, 'Made-up Phones ships a folding handset', '', []],
  [185, 'Researchers describe a post-quantum signature scheme', 'A made-up summary about cryptography.', []],
  [420, 'A made-up browser adds a reading mode', '', []],
  [800, 'An old made-up console gets a last update', '', []]
]

const slug = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '-')

/** Both desks answering. `later` adds stories to the first one: minutes after `now`, and the title. */
export function techStandIn(now: number = NOW, later: Array<[minutesAfter: number, title: string]> = []): Record<string, StandIn> {
  const rows: Array<[number, string, string, string[]]> = [...later.map(([minutesAfter, title]): [number, string, string, string[]] => [-minutesAfter, title, '', []]), ...TECH]
  const items = rows
    .map(
      ([minutesAgo, title, summary, text]) =>
        `<item><title>${title}</title><link>https://techcrunch.com/2026/12/09/${slug(title)}/</link><pubDate>${rssDate(now - minutesAgo * MINUTE)}</pubDate><description><![CDATA[${summary === '' ? '' : `<p>${summary}</p>`}]]></description>${
          text.length > 0 ? `<content:encoded><![CDATA[${text.map((paragraph) => `<p>${paragraph}</p>`).join('')}]]></content:encoded>` : ''
        }</item>`
    )
    .join('\n')
  const second = `<item><title>${TECH[0]![1]}</title><link>https://www.theverge.com/2026/12/9/${slug(TECH[0]![1])}</link><pubDate>${rssDate(now - 28 * MINUTE)}</pubDate><description></description></item>`
  const feed = (title: string, body: string): StandIn => ok(`<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>${title}</title>\n${body}\n</channel></rss>`)
  return { 'techcrunch.com/feed': feed('Made-up technology desk', items), 'theverge.com/rss': feed('A second made-up technology desk', second) }
}

/** The made-up rate decision: out at 1:00 PM in Chicago, on the central bank's own feed and page. */
export const DECISION_AT = ct(9, 13, 0)
export const STATEMENT_LINK = 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm'

/**
 * A wire in the minute after that decision, newest first as a feed lists them: the figures in the
 * shape wires give them, one line from abroad, and a sentence of its own.
 */
const WIRE_LINES: Array<[secondsAfter: number, title: string]> = [
  [40, 'Made-up Wire: Central bank chair to speak at the half hour'],
  [9, 'Made-up Wire: German Exports MoM Actual -2.1% (Forecast 0.3%, Previous 2.0%)'],
  [6, 'Made-up Wire: Fed Median Rate Forecast (Next Yr) Actual 3.375% (Forecast 3.375%, Previous 3.625%)'],
  [5, 'Made-up Wire: US Interest Rate Decision Actual 3.75% (Forecast 3.75%, Previous 4%)']
]

/** The wire as the second required source would answer (the app takes "FinancialJuice:" off its titles; here the made-up name stays on). */
export function wireStandIn(): Record<string, StandIn> {
  const items = WIRE_LINES.map(
    ([secondsAfter, title], index) =>
      `<item><title>${title.replace('Made-up Wire:', 'FinancialJuice:')}</title><link>https://www.financialjuice.com/News/made-up-${index}</link><pubDate>${rssDate(DECISION_AT + secondsAfter * 1000)}</pubDate><description>${title}</description></item>`
  ).join('')
  return { 'financialjuice.com/feed': ok(`<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up wire</title>${items}</channel></rss>`) }
}

export function decisionStandIns(): Record<string, StandIn> {
  const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up press releases</title><item><title>Federal Reserve issues FOMC statement</title><link>${STATEMENT_LINK}</link><pubDate>${rssDate(DECISION_AT)}</pubDate><description>Federal Reserve issues FOMC statement</description></item></channel></rss>`
  const statement =
    '<html><body><p>A made-up statement. In support of its goals, the Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent. More follows.</p></body></html>'
  return { 'feeds/press_monetary.xml': ok(feed), 'monetary20261209a.htm': ok(statement) }
}
