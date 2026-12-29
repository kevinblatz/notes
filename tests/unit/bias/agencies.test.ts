/**
 * The second source for a release's number (src/shared/bias/agencies.ts): the publishing office's
 * own page, in the shape such a page has. Every number and every date is made up.
 */
import { describe, expect, it } from 'vitest'
import { AGENCIES, agencyFigures } from '@shared/bias/agencies'
import { MINUTE_MS } from '@shared/bias/clock'
import { isAllowedUrl } from '@shared/bias/sources'
import { BiasService, type Fetched } from '../../../src/main/bias'
import { standIns } from '../../e2e/bias-data'

const bea = (rows: Array<[title: string, text: string, date: string]>): string =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up releases</title>${rows
    .map(([title, text, date]) => `<item name="x"><title>${title}</title><link>https://www.bea.gov/news/made-up</link><description><![CDATA[<p>${text}</p>]]></description><data><main><current><percentChange>+9.9</percentChange></current></main></data><pubDate>${date}</pubDate></item>`)
    .join('')}</channel></rss>`
const census = (rows: Array<[title: string, text: string, date: string]>): string =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>Made-up indicators</title>${rows.map(([title, text, date]) => `<item><title>${title}</title><link>https://www.census.gov/made-up</link><description><![CDATA[${text}]]></description><pubDate>${date}</pubDate></item>`).join('')}</channel></rss>`

const OUTLAYS =
  'Personal income decreased $10.0 billion (0.2 percent at a monthly rate) in November, according to made-up estimates. Disposable personal income increased $80.0 billion (0.4 percent) and personal consumption expenditures (PCE) increased $90.0 billion (0.5 percent).'
const GDP = 'Real gross domestic product (GDP) increased at an annual rate of 3.7 percent in the third quarter, according to a made-up estimate. In the second quarter, real GDP increased 1.1 percent.'
const RETAIL = 'Made-up advance estimates for November.<p><br>November 2026: -0.3* % Change<br>October 2026 (r): +0.4 % Change<br></p>'
const HOMES = 'Sales of new houses in November 2026 were at a seasonally adjusted annual rate of 812,000. This is 5.1 percent above October.<p><br>November 2026: +5.1* % Change<br></p>'
const DURABLE = 'New orders for manufactured durable goods increased.<p><br>October 2026: +0.6° % Change<br>September 2026 (r): +2.0° % Change<br></p>'

describe("an agency's page", () => {
  it('gives the numbers its sentences carry, under the names a wire would use, and only the newest of each', () => {
    const page = bea([
      ['Personal Income and Outlays, November 2026', OUTLAYS, 'Wed, 23 Dec 2026 08:30:00 EST'],
      ['GDP (Third Estimate), 3rd Quarter 2026', GDP, 'Wed, 23 Dec 2026 08:30:00 EST'],
      ['GDP (Second Estimate), 3rd Quarter 2026', GDP.replace('3.7', '3.5'), 'Wed, 25 Nov 2026 08:30:00 EST'],
      ['International Transactions, 3rd Quarter 2026', 'A made-up deficit.', 'Tue, 22 Dec 2026 08:30:00 EST']
    ])
    const figures = agencyFigures(AGENCIES[0]!, page)
    expect(figures.map((figure) => [figure.name, figure.actual])).toEqual([
      ['US Personal Income MoM', '−0.2%'],
      ['US Personal Spending MoM', '0.5%'],
      ['US GDP QoQ', '3.7%']
    ])
    expect(new Set(figures.map((figure) => figure.at))).toEqual(new Set([Date.parse('2026-12-23T08:30:00-05:00')]))
    const other = agencyFigures(AGENCIES[1]!, census([['Advance Monthly Sales for Retail and Food Services', RETAIL, 'Tue, 15 Dec 2026 08:30:00 -0500'], ['New Home Sales', HOMES, 'Wed, 23 Dec 2026 10:00:00 -0500'], ["Advance Monthly Manufacturers' Shipments, Inventories, and Orders", DURABLE, 'Wed, 23 Dec 2026 08:30:00 -0500']]))
    expect(other.map((figure) => [figure.name, figure.actual])).toEqual([
      ['US Retail Sales MoM', '−0.3%'],
      ['US New Home Sales', '812K'],
      ['US Durable Goods Orders MoM', '0.6%']
    ])
  })

  it('that says nothing it knows gives nothing', () => {
    expect(agencyFigures(AGENCIES[0]!, bea([['GDP (Third Estimate), 3rd Quarter 2026', 'Real GDP was little changed.', 'Wed, 23 Dec 2026 08:30:00 EST']]))).toEqual([])
    expect(agencyFigures(AGENCIES[1]!, '<html><body>Access denied</body></html>')).toEqual([])
  })

  it('is on the list of addresses the app may ask', () => {
    for (const agency of AGENCIES) expect(isAllowedUrl(agency.url)).toBe(true)
  })
})

describe('when it is asked', () => {
  const at = Date.parse('2026-12-23T08:30:00-05:00')
  const rows = [
    { title: 'Final GDP q/q', country: 'USD', date: '2026-12-23T08:30:00-05:00', impact: 'High', forecast: '3.6%', previous: '3.5%' },
    { title: 'Core PCE Price Index m/m', country: 'USD', date: '2026-12-23T08:30:00-05:00', impact: 'High', forecast: '0.2%', previous: '0.2%' }
  ]
  const wireFeed = (title: string): string => `<rss version="2.0"><channel><title>Made-up wire</title><item><title>FinancialJuice: ${title}</title><link>https://www.financialjuice.com/News/1</link><pubDate>${new Date(at + 2000).toUTCString()}</pubDate></item></channel></rss>`

  async function morning(wire: string): Promise<{ asked: string[]; service: BiasService; clock: { now: number } }> {
    const answers: Record<string, Fetched> = {
      ...standIns(),
      ff_calendar_thisweek: { status: 200, body: JSON.stringify(rows) },
      'financialjuice.com/feed': { status: 200, body: wire },
      'apps.bea.gov': { status: 200, body: bea([['GDP (Third Estimate), 3rd Quarter 2026', GDP, 'Wed, 23 Dec 2026 08:30:00 EST']]) }
    }
    const asked: string[] = []
    const clock = { now: at - 2 * MINUTE_MS }
    const service = new BiasService({
      now: () => clock.now,
      cacheFile: null,
      waitMs: 20,
      fetchText: async (url) => {
        asked.push(url)
        const key = Object.keys(answers).find((part) => url.includes(part))
        if (key === undefined) throw new Error('no connection')
        return answers[key]!
      }
    })
    for (; clock.now < at + 25 * MINUTE_MS; clock.now += 15_000) await service.tick()
    return { asked, service, clock }
  }

  it('only after the release, only while no wire has the number; the number then stands with what was expected of it', async () => {
    const { asked, service, clock } = await morning(wireFeed('A made-up line about something else'))
    // Once: it had the number the first time.
    expect(asked.filter((url) => url.includes('apps.bea.gov'))).toHaveLength(1)
    expect(asked.filter((url) => url.includes('census.gov'))).toHaveLength(0)
    const snapshot = await service.snapshot({ symbol: 'MES', mode: 'cached' })
    expect(clock.now - at).toBeLessThan(45 * MINUTE_MS)
    expect(snapshot.out?.figures).toEqual([expect.objectContaining({ name: 'US GDP QoQ', actual: '3.7%', forecast: '3.6%', previous: '3.5%', source: 'BEA' })])
    expect(snapshot.events.map((event) => [event.title, event.actual])).toEqual([
      ['Final GDP q/q', '3.7%'],
      ['Core PCE Price Index m/m', undefined]
    ])
  })

  it('and not at all when the wire has it', async () => {
    const { asked } = await morning(wireFeed('US GDP QoQ Final Actual 3.7% (Forecast 3.6%, Previous 3.5%)'))
    expect(asked.filter((url) => url.includes('apps.bea.gov'))).toHaveLength(0)
  })
})
