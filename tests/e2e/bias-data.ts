/**
 * Made-up sources for the Bias view's tests, in the shapes the real ones answer with: a week of
 * calendar rows, a news feed, and chart data for each price. Every price, figure and headline
 * here is invented: nothing is a real market's or a real publisher's.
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

/** Every source answering, keyed by a piece of its address (see `testHooks.biasResponses`). */
export function standIns(): Record<string, StandIn> {
  const ok = (body: string): StandIn => ({ status: 200, body })
  const out: Record<string, StandIn> = {
    ff_calendar_thisweek: ok(JSON.stringify(CALENDAR_ROWS)),
    'investinglive.com/feed/news': ok(feedXml()),
    [`chart/${encodeURIComponent('MES=F')}`]: ok(chartJson(MES_BARS)),
    [`chart/${encodeURIComponent('MNQ=F')}`]: ok(chartJson(MNQ_BARS))
  }
  for (const [symbol, bars] of Object.entries(OTHER_BARS)) out[`chart/${encodeURIComponent(symbol)}`] = ok(chartJson(bars))
  return out
}
