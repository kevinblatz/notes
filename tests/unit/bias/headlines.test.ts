/**
 * Many feeds into one list (src/shared/bias/news.ts) and the result of a release
 * (src/shared/bias/snapshot.ts). Every headline here is made up.
 */
import { describe, expect, it } from 'vitest'
import { MINUTE_MS } from '@shared/bias/clock'
import { parseFeed, readHeadlines, scoreHeadline, type FeedInput, type FeedItem } from '@shared/bias/news'
import { resultOf } from '@shared/bias/snapshot'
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
    expect(FEEDS.filter((feed) => !feed.optional).map((feed) => feed.key)).toEqual(['investinglive'])
    expect(ALLOWED_HOSTS).toContain('news.google.com')
  })
})

describe('the result of a release', () => {
  const event = (title: string): EconEvent => ({ id: title, title, country: 'USD', at: NOW - 3 * MINUTE_MS, impact: 'high', forecast: '', previous: '', key: true })
  const headline = (title: string, minutesAgo: number, score: number): Headline => ({ id: title, title, link: '', at: NOW - minutesAgo * MINUTE_MS, source: 'Wire', also: [], summary: '', tags: [], score, tier: 'high' })

  it('is the strongest headline about the same thing that is not older than the release', () => {
    const list = [headline('Fed seen holding rates today', 40, 30), headline('Fed holds rates at 3.75%–4.00%', 2, 25), headline('Fed statement drops the word patient', 1, 9), headline('Oil jumps', 1, 50)]
    expect(resultOf(event('Federal Funds Rate'), list)?.title).toBe('Fed holds rates at 3.75%–4.00%')
    expect(resultOf(event('FOMC Press Conference'), list)?.title).toBe('Fed holds rates at 3.75%–4.00%')
  })

  it('knows what each kind of release is about', () => {
    const list = [headline('US CPI 0.3% vs 0.2% expected', 2, 8), headline('Initial jobless claims 219K vs 225K expected', 2, 8), headline('Nonfarm payrolls +180K vs +150K expected', 2, 8), headline('US Q3 GDP revised to 2.9%', 2, 8)]
    expect(resultOf(event('CPI m/m'), list)?.title).toContain('CPI')
    expect(resultOf(event('Unemployment Claims'), list)?.title).toContain('jobless claims')
    expect(resultOf(event('Non-Farm Employment Change'), list)?.title).toContain('payrolls')
    expect(resultOf(event('Prelim GDP q/q'), list)?.title).toContain('GDP')
  })

  it('is nothing while no such headline has come, and for a release it has no words for', () => {
    expect(resultOf(event('CPI m/m'), [headline('CPI preview: what to expect', 30, 9)])).toBeNull()
    expect(resultOf(event('Made-up Release'), [headline('Anything at all', 1, 9)])).toBeNull()
  })
})
