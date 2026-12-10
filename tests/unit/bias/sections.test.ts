/**
 * The news beyond the market's own: sections, a section's leaders, each story's fuller text and
 * its other tellings (src/shared/bias/news.ts, touches.ts). Every headline here is made up.
 */
import { describe, expect, it } from 'vitest'
import { MINUTE_MS } from '@shared/bias/clock'
import { leadersOf, paragraphs, parseFeed, readHeadlines, type FeedInput, type FeedItem } from '@shared/bias/news'
import { ALLOWED_HOSTS, FEEDS } from '@shared/bias/sources'
import { SECTION_NAMES, touchesOf, TOUCHES } from '@shared/bias/touches'
import { NEWS_SECTIONS, type Headline } from '@shared/bias/types'

const NOW = Date.UTC(2026, 11, 9, 18, 0)
const item = (title: string, minutesAgo: number, more: Partial<FeedItem> = {}): FeedItem => ({
  title,
  link: `https://example.com/${encodeURIComponent(title.slice(0, 24))}`,
  at: NOW - minutesAgo * MINUTE_MS,
  summary: '',
  category: '',
  ...more
})
const titles = (list: readonly Headline[]): string[] => list.map((headline) => headline.title)
const find = (list: readonly Headline[], start: string): Headline => list.find((headline) => headline.title.startsWith(start))!

describe('the sources', () => {
  it('every feed is filed under a section, asks an address the app lists, and never faster than a wire', () => {
    for (const feed of FEEDS) {
      expect(NEWS_SECTIONS, feed.key).toContain(feed.section)
      expect(ALLOWED_HOSTS, feed.key).toContain(new URL(feed.url).hostname)
      expect(feed.openMs, feed.key).toBeGreaterThanOrEqual(60_000)
      // With the tab on screen a feed is never asked less often than with nobody looking.
      expect(feed.openMs, feed.key).toBeLessThanOrEqual(feed.everyMs)
    }
    for (const section of NEWS_SECTIONS) expect(FEEDS.some((feed) => feed.section === section), section).toBe(true)
  })
})

describe("a story's fuller text", () => {
  it('is read as paragraphs: markup, pictures, captions and the lines around the story taken away', () => {
    const html = `<figure><img src="x.png"><figcaption>A made-up caption that is long enough to be a line of its own.</figcaption></figure>
      <p><em>This article originally appeared in The Made-up Paper.</em></p>
      <p>Example Corp said on Tuesday that it would build a second plant, according to <a href="https://example.com">a filing</a>.</p>
      <h2>What it means</h2>
      <p>The plant is to open in 2028 &amp; employ 400 people.</p>
      <p>The post Example Corp builds appeared first on The Made-up Paper.</p>`
    expect(paragraphs(html)).toEqual(['Example Corp said on Tuesday that it would build a second plant, according to a filing.', 'The plant is to open in 2028 & employ 400 people.'])
    // Escaped markup, as most feeds send it, reads the same.
    expect(paragraphs(html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))).toEqual(paragraphs(html))
  })

  it('is at most three paragraphs and about nine hundred characters, ended at a sentence', () => {
    const sentence = 'This made-up sentence is here to fill the paragraph with words. '
    const long = `<p>${sentence.repeat(8)}</p><p>${sentence.repeat(8)}</p><p>${sentence.repeat(8)}</p>`
    const read = paragraphs(long)
    expect(read.join(' ').length).toBeLessThanOrEqual(900)
    expect(read.length).toBe(2)
    expect(read[1]!.endsWith('words.')).toBe(true)
    expect(paragraphs('<p>One made-up paragraph of the story.</p><p>A second made-up paragraph.</p><p>A third made-up paragraph.</p><p>A fourth made-up paragraph.</p>')).toHaveLength(3)
    // "[...]" is a feed's way of saying there is more.
    expect(paragraphs('A made-up company has stopped its cloud service after a break-in. [...]')).toEqual(['A made-up company has stopped its cloud service after a break-in.…'])
    // A last line that only announces a list is left off.
    expect(paragraphs('<p>The made-up minister named three risks in the speech.</p><p>He said they include:</p>')).toEqual(['The made-up minister named three risks in the speech.'])
  })

  it('a feed entry keeps it only where it says more than the summary', () => {
    const feed = `<rss><channel>
      <item><title>Short one</title><link>https://example.com/a</link><pubDate>Wed, 09 Dec 2026 17:00:00 GMT</pubDate><description>One made-up line about it.</description></item>
      <item><title>Long one</title><link>https://example.com/b</link><pubDate>Wed, 09 Dec 2026 17:00:00 GMT</pubDate><description>The made-up short version.</description>
        <content:encoded><![CDATA[<p>The made-up first paragraph says what happened and to whom it happened.</p><p>The made-up second paragraph says why it matters to anybody.</p>]]></content:encoded></item>
    </channel></rss>`
    const [short, long] = parseFeed(feed)
    expect(short!.body).toBeUndefined()
    expect(long!.summary).toBe('The made-up short version.')
    expect(long!.body).toBe('The made-up first paragraph says what happened and to whom it happened.\nThe made-up second paragraph says why it matters to anybody.')
  })

  it('a Google News entry has no text of its own: it lists who else has the story', () => {
    const list =
      '&lt;ol&gt;&lt;li&gt;&lt;a href="https://news.google.com/rss/articles/one" target="_blank"&gt;Made-up chip maker lifts its forecast&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Reuters&lt;/font&gt;&lt;/li&gt;' +
      '&lt;li&gt;&lt;a href="https://news.google.com/rss/articles/two" target="_blank"&gt;Chip maker sees another strong quarter&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;CNBC&lt;/font&gt;&lt;/li&gt;' +
      '&lt;li&gt;&lt;a href="javascript:alert(1)"&gt;Not a page&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Nobody&lt;/font&gt;&lt;/li&gt;&lt;/ol&gt;'
    const feed = `<rss><channel><item><title>Made-up chip maker lifts its forecast - Reuters</title><link>https://news.google.com/rss/articles/one</link><pubDate>Wed, 09 Dec 2026 17:00:00 GMT</pubDate><description>${list}</description><source url="https://example.com">Reuters</source></item></channel></rss>`
    const [entry] = parseFeed(feed)
    expect(entry!.body).toBeUndefined()
    // Its own page is not listed again, and an address that is not a web page is not kept.
    expect(entry!.related).toEqual([{ title: 'Chip maker sees another strong quarter', link: 'https://news.google.com/rss/articles/two', outlet: 'CNBC' }])
  })
})

describe('where a story is filed', () => {
  const feeds: FeedInput[] = [
    {
      source: 'Wire',
      section: 'markets',
      all: true,
      items: [item('Fed holds rates steady', 5), item('Made-up minister to visit the capital on Friday', 6), item('Oil tanker attacked in the strait', 7), item('Example Corp shares surge 40% after-hours on a takeover offer', 8)]
    },
    { source: 'Paper', section: 'markets', items: [item('How to split the bill at a made-up lunch', 9), item('Treasury yields slip before the auction', 10)] },
    {
      source: 'World Desk',
      section: 'world',
      all: true,
      items: [item('Made-up election goes to a second round', 11, { summary: 'The Fed and oil and tariffs are all mentioned in passing here.' }), item('Oil tanker attacked in the strait, officials say', 12)]
    },
    {
      source: 'Tech Desk',
      section: 'tech',
      all: true,
      items: [
        item('A made-up lab shows a 1,000-qubit quantum processor', 13),
        item('The best early Black Friday deals on laptops', 14),
        item('Fed holds rates steady, a made-up desk says', 15),
        item('Made-up phone maker unveils a folding tablet', 16)
      ]
    }
  ]
  const { top, latest } = readHeadlines(feeds, NOW, { top: 5, latest: 100 })

  it('by the desk that carried it and by what its title is about', () => {
    expect(find(latest, 'Fed holds').sections).toEqual(['markets'])
    expect(find(latest, 'Made-up minister').sections).toEqual(['markets'])
    // A story two desks carry is in both sections, once.
    expect(new Set(find(latest, 'Oil tanker').sections)).toEqual(new Set(['markets', 'energy', 'world']))
    expect(latest.filter((headline) => headline.title.startsWith('Oil tanker'))).toHaveLength(1)
    expect(new Set(find(latest, 'Example Corp shares').sections)).toEqual(new Set(['markets', 'stocks']))
    expect(find(latest, 'Example Corp shares').tags).toEqual(['Movers', 'Deals'])
    expect(find(latest, 'A made-up lab').sections).toEqual(['tech'])
    expect(find(latest, 'A made-up lab').tags).toEqual(['Quantum'])
    expect(find(latest, 'Made-up phone maker').sections).toEqual(['tech'])
  })

  it('a wire and a desk on one subject keep every line; a paper keeps what the market cares about; shopping is nobody\'s news', () => {
    expect(titles(latest)).toContain('Made-up minister to visit the capital on Friday')
    expect(titles(latest)).toContain('Made-up election goes to a second round')
    expect(titles(latest)).not.toContain('How to split the bill at a made-up lunch')
    expect(titles(latest)).toContain('Treasury yields slip before the auction')
    expect(titles(latest)).not.toContain('The best early Black Friday deals on laptops')
  })

  it('a technology desk carrying the market\'s story does not make it technology, and adds nothing to its score', () => {
    const fed = find(latest, 'Fed holds')
    expect(fed.sections).toEqual(['markets'])
    expect(fed.also).toEqual(['Tech Desk'])
    expect(fed.score).toBe(readHeadlines([feeds[0]!], NOW).latest.find((headline) => headline.title.startsWith('Fed holds'))!.score)
    // In its own section the second telling does count.
    expect(fed.heat).toBeGreaterThan(fed.score - 3)
  })

  it('what a world desk mentions in passing is not what its story is about', () => {
    const election = find(latest, 'Made-up election')
    expect(election.tags).toEqual([])
    expect(election.score).toBe(0)
    expect(election.tier).toBe('low')
  })

  it('the five are the market\'s: a story only a world or technology desk carries is not one, nor one about a single stock', () => {
    expect(titles(top)).toEqual(['Fed holds rates steady', 'Oil tanker attacked in the strait', 'Treasury yields slip before the auction'])
    const world = readHeadlines([{ source: 'World Desk', section: 'world', all: true, items: [item('Missile attack hits the made-up capital', 3)] }], NOW)
    expect(world.top).toEqual([])
    expect(world.latest[0]!.tags).toEqual(['Geopolitics'])
  })

  it('a section is led by its biggest stories: the most carried and the highest on its front page first', () => {
    const tech: FeedInput[] = [
      {
        source: 'Google News',
        kind: 'outlets',
        ranked: true,
        section: 'tech',
        all: true,
        items: [item('Made-up phone maker unveils a folding tablet - The Verge', 50, { outlet: 'The Verge' }), item('A new made-up browser ships today - Wired', 30, { outlet: 'Wired' })]
      },
      { source: 'Tech Desk', section: 'tech', all: true, items: [item('Small made-up update to a mail app', 2), item('Made-up phone maker unveils folding tablet', 45)] },
      { source: 'Wire', section: 'markets', all: true, items: [item('US CPI MoM Actual 0.3% (Forecast 0.3%, Previous 0.2%)', 1)] }
    ]
    const read = readHeadlines(tech, NOW, { top: 5, latest: 100 }).latest
    // The newest is first in the list by time; the front page's first story, carried twice, leads the section.
    expect(titles(read)[0]).toBe('US CPI MoM Actual 0.3% (Forecast 0.3%, Previous 0.2%)')
    expect(titles(leadersOf(read, 'tech', 5))).toEqual(['Made-up phone maker unveils a folding tablet', 'A new made-up browser ships today'])
    // Seven hours on the same story counts for less than the newer one below it.
    const later = readHeadlines(tech, NOW + 7 * 60 * MINUTE_MS, { top: 5, latest: 100 }).latest
    expect(find(later, 'Made-up phone maker').heat).toBeLessThan(find(read, 'A new made-up browser').heat)
    // Nothing marks the small update out: it is in the list, not among the leaders. A line of figures leads nothing.
    expect(leadersOf(read, 'markets', 5)).toEqual([])
  })

  it('a busy section does not push a quiet one off the list', () => {
    const many: FeedInput[] = [
      { source: 'Wire', section: 'markets', all: true, items: Array.from({ length: 30 }, (_, index) => item(`Lineword${index} storyword${index} topicword${index}`, index + 1)) },
      { source: 'Tech Desk', section: 'tech', all: true, items: [item('A made-up gadget from this morning', 600), item('Another made-up gadget from last night', 900)] }
    ]
    const read = readHeadlines(many, NOW, { top: 5, latest: 100, each: 10 }).latest
    expect(read.filter((headline) => headline.sections.includes('markets'))).toHaveLength(10)
    expect(read.filter((headline) => headline.sections.includes('tech'))).toHaveLength(2)
    // Still the newest first.
    expect(read.map((headline) => headline.at)).toEqual([...read.map((headline) => headline.at)].sort((a, b) => b - a))
  })
})

describe("a story's other tellings", () => {
  it('each other source is listed with its own title and page; what a Google entry lists comes after, known outlets only', () => {
    const feeds: FeedInput[] = [
      { source: 'Wire', section: 'markets', all: true, items: [item('Oil jumps after a surprise inventory draw', 25, { link: 'https://example.com/wire' })] },
      { source: 'Paper', section: 'markets', items: [item('Oil jumps after surprise inventory draw, traders say', 28, { link: 'https://example.com/paper' })] },
      {
        source: 'Google News',
        kind: 'outlets',
        section: 'energy',
        all: true,
        items: [
          item('Oil jumps after a surprise inventory draw - Reuters', 27, {
            outlet: 'Reuters',
            link: 'https://news.google.com/rss/articles/r',
            related: [
              { title: 'Crude climbs as stockpiles fall - CNBC', link: 'https://news.google.com/rss/articles/c', outlet: 'CNBC' },
              { title: 'Oil up - A Made-up Gazette', link: 'https://news.google.com/rss/articles/g', outlet: 'A Made-up Gazette' },
              { title: 'Another Reuters piece', link: 'https://news.google.com/rss/articles/r2', outlet: 'Reuters' }
            ]
          })
        ]
      }
    ]
    const story = readHeadlines(feeds, NOW).latest[0]!
    expect(story.source).toBe('Wire')
    expect(story.also).toEqual(['Reuters', 'Paper'])
    // The newer of the other tellings first; what the Google entry lists has no time of its own.
    expect(story.tellings).toEqual([
      { source: 'Reuters', title: 'Oil jumps after a surprise inventory draw', link: 'https://news.google.com/rss/articles/r', at: NOW - 27 * MINUTE_MS },
      { source: 'Paper', title: 'Oil jumps after surprise inventory draw, traders say', link: 'https://example.com/paper', at: NOW - 28 * MINUTE_MS },
      { source: 'CNBC', title: 'Crude climbs as stockpiles fall', link: 'https://news.google.com/rss/articles/c', at: 0 }
    ])
  })

  it('a story is told in its own words where it has them, otherwise in those of the telling that says the most, and says whose', () => {
    const text = 'The made-up first paragraph says what happened and to whom it happened, at some length, so that it counts.\nThe made-up second paragraph says why it matters.'
    const feeds: FeedInput[] = [
      { source: 'Wire', section: 'markets', all: true, items: [item('Fed holds rates steady', 5)] },
      { source: 'Paper', section: 'markets', items: [item('Fed holds rates steady, a made-up paper says', 6, { summary: 'A made-up line.', body: text })] }
    ]
    const story = readHeadlines(feeds, NOW).latest[0]!
    expect(story.source).toBe('Wire')
    expect(story.body).toEqual(text.split('\n'))
    expect(story.bodyFrom).toBe('Paper')
    // With words of its own it keeps them.
    const own = readHeadlines([{ ...feeds[0]!, items: [item('Fed holds rates steady', 5, { body: `${text} And more of its own.` })] }, feeds[1]!], NOW).latest[0]!
    expect(own.bodyFrom).toBe('')
    expect(own.body[1]).toBe('The made-up second paragraph says why it matters. And more of its own.')
    // The other telling's one line is words too, when the story has none of its own.
    const line = readHeadlines([feeds[0]!, { source: 'Paper', section: 'markets', items: [item('Fed holds rates steady, a made-up paper says', 6, { summary: 'A made-up line about the decision.' })] }], NOW).latest[0]!
    expect(line.source).toBe('Wire')
    expect(line.summary).toBe('')
    expect(line.body).toEqual(['A made-up line about the decision.'])
    expect(line.bodyFrom).toBe('Paper')
    // Its own line stays its own, however short, when nobody says more.
    const short = readHeadlines([{ ...feeds[0]!, items: [item('Fed holds rates steady', 5, { summary: 'Its own made-up line, which is the longer one.' })] }, { source: 'Paper', section: 'markets', items: [item('Fed holds rates steady, a made-up paper says', 6, { summary: 'A shorter line.' })] }], NOW).latest[0]!
    expect(short.summary).toBe('Its own made-up line, which is the longer one.')
    expect(short.body).toEqual([])
    expect(short.bodyFrom).toBe('')
  })

  it('the same entry read two ways is read each way', () => {
    const shared = [item('FinancialJuice: Made-up line about oil prices - Reuters', 3, { outlet: 'Reuters' })]
    const plain = readHeadlines([{ source: 'Wire', all: true, items: shared }], NOW).latest[0]!
    const cut = readHeadlines([{ source: 'FinancialJuice', prefix: 'FinancialJuice:', all: true, items: shared }], NOW).latest[0]!
    const outlet = readHeadlines([{ source: 'Google News', kind: 'outlets', all: true, items: shared }], NOW).latest[0]!
    expect([plain.title, cut.title, outlet.title]).toEqual(['FinancialJuice: Made-up line about oil prices - Reuters', 'Made-up line about oil prices - Reuters', 'FinancialJuice: Made-up line about oil prices'])
    expect([plain.source, cut.source, outlet.source]).toEqual(['Wire', 'FinancialJuice', 'Reuters'])
  })
})

describe('what a story touches', () => {
  it('there is a line for every subject a headline can be tagged with, and none of them says which way', () => {
    const tagged = readHeadlines(
      [
        {
          source: 'Wire',
          all: true,
          items: [
            'Fed holds rates as inflation cools and payrolls rise',
            'Missile attack near the strait as tariffs bite and GDP slows',
            'Treasury yields rise as oil falls after the White House statement',
            'Stocks rise as Nvidia reports earnings',
            'OpenAI orders chips from a made-up foundry',
            'A quantum lab reports a ransomware break-in',
            'Bitcoin falls as Example Corp shares plunge after a takeover collapses',
            'Jobless claims 205K vs 220K expected'
          ].map((title, index) => item(title, index + 1))
        }
      ],
      NOW,
      { top: 5, latest: 50 }
    ).latest.flatMap((headline) => headline.tags)
    // Every subject there is, and a line for each.
    expect([...new Set(tagged)].sort()).toEqual(Object.keys(TOUCHES).sort())
    expect(new Set(tagged).size).toBe(20)
    for (const text of Object.values(TOUCHES)) expect(text).not.toMatch(/\b(bullish|bearish|good for|bad for|will (rise|fall|rally|drop)|goes? (up|down)|should (buy|sell))\b/i)
  })

  it('a headline gets a line for each of its subjects; one with none gets its section\'s; a market story with none gets nothing', () => {
    expect(touchesOf({ tags: ['Fed', 'Oil'], sections: ['markets', 'energy'] }).map((line) => line.about)).toEqual(['Fed', 'Oil'])
    expect(touchesOf({ tags: [], sections: ['tech'] })).toEqual([{ about: SECTION_NAMES.tech, text: expect.stringContaining('Nasdaq') }])
    expect(touchesOf({ tags: [], sections: ['markets'] })).toEqual([])
  })
})
