/**
 * One story, one row (src/shared/bias/news.ts): two papers' tellings of the same thing join, two
 * things of the same subject do not, and a story keeps its name and the time it broke whoever
 * tells it next. Every headline is made up.
 */
import { describe, expect, it } from 'vitest'
import { HOUR_MS, MINUTE_MS } from '@shared/bias/clock'
import { leadersOf, readHeadlines, type FeedInput, type FeedItem, type StoryNames } from '@shared/bias/news'
import { NOW } from '../../e2e/bias-data'

const item = (title: string, minutesAgo: number, more: Partial<FeedItem> = {}): FeedItem => ({
  title,
  link: `https://example.com/${encodeURIComponent(title)}`,
  at: NOW - minutesAgo * MINUTE_MS,
  summary: '',
  category: '',
  ...more
})
const wire = (...items: FeedItem[]): FeedInput => ({ source: 'Wire', all: true, items })
const paper = (source: string, ...items: FeedItem[]): FeedInput => ({ source, all: true, items })
/** The rest of a day's news: what a word counts for depends on how many other titles use it. */
const DAY = [
  'A made-up airline adds flights to three northern cities',
  'Example Foods closes its oldest plant',
  'Made-up Motors names a new finance chief',
  'Copper slips as inventories build',
  'Gold holds near its record',
  'Example Retail opens its first store abroad',
  'A judge delays the made-up merger case',
  'Heavy snow shuts roads across the plains',
  'Farmers expect a smaller wheat harvest',
  'A made-up streaming service raises its price',
  'Mortgage rates ease for a second week',
  'Teachers and the city reach a contract',
  'Example Airlines cancels its order for jets',
  'The made-up city council votes on parking',
  'Researchers map a glacier from orbit',
  'A made-up pharmacy chain sells its labs',
  'Lumber prices steady after a quiet month',
  'A bridge reopens after two years of work',
  'Example Hotels sees more winter bookings',
  'A made-up drug maker wins approval for a vaccine',
  'Shipping rates fall on the northern route',
  'A museum returns a painting to its owners',
  'Voters choose a new mayor in a made-up town',
  'Example Energy signs a contract for turbines',
  'A made-up lender tightens its credit card terms',
  'Coffee climbs as rain misses the growers',
  'A regulator fines an insurer over late claims',
  'Factory output is flat in the made-up region',
  'A union calls off its walkout at the port',
  'Example Media sells two magazines'
].map((title, index) => item(title, 60 + index * 7))
/** The rows two tellings make beside the day's own: one when they are the same story. */
const rows = (one: string, two: string, apart = 20): number => readHeadlines([wire(item(one, 30), ...DAY), paper('Paper', item(two, 30 + apart))], NOW).latest.length - DAY.length

describe('the same story in other words', () => {
  it('is one row', () => {
    for (const [one, two] of [
      ['Examplia and Madeupland agree 60-day ceasefire after talks in Geneva', 'Madeupland, Examplia reach a two-month ceasefire deal in Geneva talks'],
      ['Example Motors recalls 480,000 pickups over brake fault', 'Example Motors to recall nearly 480,000 pickup trucks for faulty brakes'],
      ['Made-up Chips shares jump 12% after record data-center sales', 'Made-up Chips stock surges 12% on record data center revenue']
    ] as const) {
      expect(rows(one, two), `${one} / ${two}`).toBe(1)
    }
  })

  it('and the longer of two things about one subject is not swallowed by the other', () => {
    for (const [one, two] of [
      ['Example Bank says a data breach exposed 3 million customers', 'Made-up Telecom says a data breach hit its billing system'],
      ['Example Bank reports quarterly profit above estimates', 'Made-up Bank reports quarterly profit below estimates'],
      ['Oil rises 2% as tankers turn back from Madeupland', 'Oil falls 3% as Madeupland pipeline reopens'],
      ['Examplia votes on its budget bill today', 'Examplia says Madeupland tariffs will hurt its exporters']
    ] as const) {
      expect(rows(one, two), `${one} / ${two}`).toBe(2)
    }
  })

  it('a source that writes again about the same people has something new to say, and that is a row of its own', () => {
    const first = 'Example Labs shows an AI model that writes its own tests'
    const next = 'Example Labs opens its AI model to everyone'
    const desk = (...items: FeedItem[]): FeedInput => paper('Desk', ...items)
    const got = readHeadlines([desk(item(next, 2), item(first, 38)), paper('Second desk', item(first, 28)), wire(...DAY)], NOW).latest.filter((headline) => headline.title.startsWith('Example Labs'))
    expect(got.map((headline) => [headline.title, [headline.source, ...headline.also].sort()])).toEqual([
      [next, ['Desk']],
      [first, ['Desk', 'Second desk']]
    ])
  })

  it('a figure is only joined with the very same figure', () => {
    expect(rows('US CPI MoM Actual 0.5% (Forecast 0.3%, Previous 0.2%)', 'US Core CPI MoM Actual 0.4% (Forecast 0.3%, Previous 0.2%)', 0)).toBe(2)
  })

  it('and what is told again a day later is a story of its own', () => {
    const title = 'Example Motors recalls 480,000 pickups over brake fault'
    expect(rows(title, 'Example Motors to recall nearly 480,000 pickup trucks for faulty brakes', 10 * 60)).toBe(2)
  })
})

describe('the time and the name of a story', () => {
  const broke = item('Made-up Bank halts all dollar trading after outage', 65)
  const again = item('Made-up Bank halts dollar trading after outage, Fed says', 2, { summary: 'The Fed and the Treasury are in touch about rates.' })

  it('it is from when it broke, not from when a bigger paper repeated it', () => {
    const { latest } = readHeadlines([wire(broke), paper('Bloomberg', again)], NOW)
    expect(latest).toHaveLength(1)
    expect(latest[0]).toMatchObject({ at: broke.at, seenAt: broke.at })
    // The telling on show keeps its own time for the row that names it.
    expect([broke.at, again.at]).toContain(latest[0]!.toldAt)
  })

  it('it keeps its name when another paper joins it, and when the first telling has left its feed', () => {
    const names: StoryNames = new Map()
    const limits = { top: 5, latest: 520, each: 160 }
    const first = readHeadlines([wire(broke)], NOW - 3 * MINUTE_MS, limits, [], names).latest[0]!.id
    const joined = readHeadlines([wire(broke), paper('Bloomberg', again)], NOW, limits, [], names).latest.map((story) => story.id)
    expect(joined).toEqual([first])
    const left = readHeadlines([wire(), paper('Bloomberg', again)], NOW + MINUTE_MS, limits, [], names).latest.map((story) => story.id)
    expect(left).toEqual([first])
  })

  it('a stamp ahead of the clock is taken for the moment it came in, and stays that', () => {
    const ahead = { ...item('A made-up story stamped five hours ahead', -5 * 60), seen: NOW }
    const now = readHeadlines([wire(ahead)], NOW).latest[0]!
    const later = readHeadlines([wire(ahead)], NOW + 2 * HOUR_MS).latest[0]!
    expect(now.at).toBe(NOW)
    expect([later.at, later.id]).toEqual([now.at, now.id])
  })

  it('what came in after he looked is new to him, whatever its paper stamped on it', () => {
    const looked = NOW - 2 * MINUTE_MS
    const { latest } = readHeadlines([wire({ ...item('A made-up story written at 9:38 and carried at 9:41', 4), seen: NOW - MINUTE_MS })], NOW)
    expect(latest.filter((story) => story.seenAt > looked)).toHaveLength(1)
    expect(latest[0]!.at).toBe(NOW - 4 * MINUTE_MS)
  })
})

describe('the five', () => {
  it('are five subjects: three tellings of one big story that do not join still take one place', () => {
    const { top } = readHeadlines(
      [
        wire(
          item('Placeholder says tariffs on Examplia chips start in January', 5),
          item('Examplia vows answer to Placeholder chip tariffs', 9),
          item('Chip stocks fall as Placeholder sets January tariffs on Examplia', 14),
          item('Fed official: rates can stay where they are for some time', 21),
          item('Oil jumps 4% after Madeupland halts exports', 33),
          item('Treasury yields slip after a strong 10-year auction', 41),
          item('Jobless claims fall to a made-up low', 55)
        )
      ],
      NOW
    )
    expect(top).toHaveLength(5)
    expect(top.filter((story) => /tariffs/.test(story.title))).toHaveLength(1)
  })
})

describe('geopolitics', () => {
  const tagged = (title: string): boolean => readHeadlines([wire(item(title, 5))], NOW).latest[0]!.tags.includes('Geopolitics')

  it('is war and states, and not every fight, attack or strike', () => {
    for (const title of ['Israel and Hamas agree on a ceasefire', 'Russia launches a drone attack on Ukraine', 'Iran threatens to close the Strait of Hormuz']) expect(tagged(title), title).toBe(true)
    for (const title of ['A made-up star dies of a heart attack at 71', 'Example Retail and Made-up Mart in a price war before the holidays', 'Example Labs shows a drone that delivers coffee', 'Actors go on strike at a made-up studio']) expect(tagged(title), title).toBe(false)
  })
})

describe("a section's leaders", () => {
  it('are each about something else', () => {
    const { latest } = readHeadlines(
      [
        {
          source: 'Desk',
          section: 'tech',
          ranked: true,
          all: true,
          items: [
            item('Example Labs shows an AI model that writes its own tests', 5),
            item('What the Example Labs AI model means for people who write tests', 8),
            item('A made-up chip maker opens a second plant in Ohio', 12),
            item('A made-up browser adds a reading mode', 16)
          ]
        }
      ],
      NOW
    )
    const leaders = leadersOf(latest, 'tech', 3).map((story) => story.title)
    expect(leaders.filter((title) => title.includes('Example Labs'))).toHaveLength(1)
    expect(leaders).toHaveLength(3)
  })
})
