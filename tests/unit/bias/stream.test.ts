/**
 * The list of stories as the News page lays it out (src/shared/bias/stream.ts): which section is
 * on, what is found, which few lead, what is recent and what is from hours ago. Every headline
 * here is made up.
 */
import { describe, expect, it } from 'vitest'
import { HOUR_MS, MINUTE_MS } from '@shared/bias/clock'
import { byAge, inFilter, isNewsFilter, leadersFor, matchesQuery, RECENT_MS, standing } from '@shared/bias/stream'
import { NEWS_SECTIONS, type Headline } from '@shared/bias/types'

const NOW = Date.UTC(2026, 11, 9, 18, 0)
const story = (title: string, minutesAgo: number, more: Partial<Headline> = {}): Headline => ({
  id: title,
  title,
  link: `https://example.com/${encodeURIComponent(title)}`,
  at: NOW - minutesAgo * MINUTE_MS,
  toldAt: NOW - minutesAgo * MINUTE_MS,
  seenAt: NOW - minutesAgo * MINUTE_MS,
  source: 'Made-up Wire',
  also: [],
  tellings: [],
  summary: '',
  body: [],
  bodyFrom: '',
  tags: [],
  sections: ['markets'],
  score: 1,
  tier: 'low',
  heat: 1,
  ...more
})
const titles = (list: readonly Headline[]): string[] => list.map((headline) => headline.title)

describe('the section that is on', () => {
  it('is everything or one of the sections, and nothing else', () => {
    for (const value of ['all', ...NEWS_SECTIONS]) expect(isNewsFilter(value), value).toBe(true)
    for (const value of ['', 'sports', 'ALL', null, undefined, 3]) expect(isNewsFilter(value), String(value)).toBe(false)
  })

  it('shows a story under every section it is filed in', () => {
    const chips = story('A made-up chip maker lifts its forecast', 5, { sections: ['stocks', 'tech'] })
    expect(inFilter(chips, 'all')).toBe(true)
    expect(inFilter(chips, 'stocks')).toBe(true)
    expect(inFilter(chips, 'tech')).toBe(true)
    expect(inFilter(chips, 'markets')).toBe(false)
    expect(inFilter(chips, 'world')).toBe(false)
  })

  it('marks a story by what it means to the index, or in another section by how big it is there', () => {
    const quiet = story('A made-up phone maker shows a new phone', 5, { sections: ['tech'], tier: 'low', heat: 6 })
    // Everything and the markets go by the index.
    expect(standing(quiet, 'all')).toBe('low')
    expect(standing(quiet, 'markets')).toBe('low')
    // Technology goes by the story's own size there.
    expect(standing(quiet, 'tech')).toBe('high')
    expect(standing({ ...quiet, heat: 5 }, 'tech')).toBe('high')
    expect(standing({ ...quiet, heat: 4.9 }, 'tech')).toBe('medium')
    expect(standing({ ...quiet, heat: 2.5 }, 'world')).toBe('medium')
    expect(standing({ ...quiet, heat: 2.4 }, 'world')).toBe('low')
    expect(standing({ ...quiet, tier: 'high', heat: 0 }, 'all')).toBe('high')
  })
})

describe('finding', () => {
  const fed = story('Central bank holds its rate', 5, { source: 'Made-up Wire', also: ['The Made-up Paper'], tags: ['Fed', 'Rates'] })

  it('wants every word typed, in the title, the source, the others that carry it or what it is about', () => {
    expect(matchesQuery(fed, '')).toBe(true)
    expect(matchesQuery(fed, '   ')).toBe(true)
    expect(matchesQuery(fed, 'bank')).toBe(true)
    expect(matchesQuery(fed, 'BANK  rate')).toBe(true)
    expect(matchesQuery(fed, 'wire')).toBe(true)
    expect(matchesQuery(fed, 'paper')).toBe(true)
    expect(matchesQuery(fed, 'fed')).toBe(true)
    expect(matchesQuery(fed, 'bank oil')).toBe(false)
    expect(matchesQuery(fed, 'oil')).toBe(false)
  })

  it('does not join the end of one field to the start of the next', () => {
    // "rate" ends the title and "Made-up" starts the source: "ratemade" is in neither.
    expect(matchesQuery(fed, 'ratemade')).toBe(false)
  })
})

describe('the few that lead', () => {
  const five = [
    story('Central bank holds its rate', 20, { tier: 'high', score: 9, heat: 9, tags: ['Fed'] }),
    story('A made-up oil producer cuts output', 30, { tier: 'high', score: 7, heat: 7, sections: ['energy'], tags: ['Oil'] }),
    story('Index futures slip before the open', 40, { tier: 'medium', score: 5, heat: 5, sections: ['markets', 'stocks'], tags: ['Stocks'] }),
    story('A made-up chip maker lifts its forecast', 50, { tier: 'medium', score: 4, heat: 4, sections: ['stocks', 'tech'], tags: ['Chips'] }),
    story('Factory orders fall for a second month', 60, { tier: 'medium', score: 3, heat: 3, tags: ['Growth'] })
  ]
  const latest = [
    ...five,
    story('A made-up phone maker shows a new phone', 10, { sections: ['tech'], heat: 6, tags: ['Big tech'] }),
    story('A made-up lab reports a quantum result', 15, { sections: ['tech'], heat: 3, tags: ['Quantum'] }),
    story('A made-up gadget review', 5, { sections: ['tech'], heat: 0.5 }),
    story('Made-up Index Actual 51.2 (Forecast 50.8, Previous 50.1)', 2, { sections: ['tech'], heat: 8 })
  ]

  it('with everything on are the five that matter most to the index, as they were ranked', () => {
    expect(titles(leadersFor(five, latest, 'all', 5))).toEqual(titles(five))
    expect(titles(leadersFor(five, latest, 'all', 3))).toEqual(titles(five.slice(0, 3)))
  })

  it('with the markets on are those of the five filed there, in the same order', () => {
    expect(titles(leadersFor(five, latest, 'markets', 5))).toEqual(['Central bank holds its rate', 'Index futures slip before the open', 'Factory orders fall for a second month'])
  })

  it('in any other section are its own biggest: a small story and a bare line of figures do not lead', () => {
    expect(titles(leadersFor(five, latest, 'tech', 5))).toEqual(['A made-up phone maker shows a new phone', 'A made-up chip maker lifts its forecast', 'A made-up lab reports a quantum result'])
    expect(titles(leadersFor(five, latest, 'energy', 5))).toEqual(['A made-up oil producer cuts output'])
    expect(leadersFor(five, latest, 'world', 5)).toEqual([])
  })
})

describe('recent, and from hours ago', () => {
  /** One story for each age in minutes, the newest first. */
  const aged = (...minutes: number[]): Headline[] => minutes.map((age) => story(`A made-up story from ${age} minutes ago`, age))

  it('recent is the last two hours; older stories fall in groups by their age', () => {
    const busy = aged(1, 5, 20, 45, 60, 75, 90, 100, 110, 119, 121, 240, 359, 361, 700, 721, 1400, 1441, 2800)
    const { recent, earlier } = byAge(busy, NOW)
    expect(recent).toHaveLength(10)
    expect(recent.every((headline) => NOW - headline.at < RECENT_MS)).toBe(true)
    expect(earlier.map((group) => [group.key, group.label, group.headlines.length])).toEqual([
      ['2-6', '2 to 6 hours ago', 3],
      ['6-12', '6 to 12 hours ago', 2],
      ['12-24', '12 to 24 hours ago', 2],
      ['24+', 'Over a day ago', 2]
    ])
    // Every story is in one place, and the order by time is kept through all of it.
    expect(titles([...recent, ...earlier.flatMap((group) => group.headlines)])).toEqual(titles(busy))
  })

  it('a story exactly on an edge belongs to the older side', () => {
    const { recent, earlier } = byAge(aged(1, 2, 3, 4, 5, 6, 7, 8, 120, 360, 720, 1440), NOW)
    expect(recent).toHaveLength(8)
    expect(earlier.map((group) => [group.key, titles(group.headlines)])).toEqual([
      ['2-6', ['A made-up story from 120 minutes ago']],
      ['6-12', ['A made-up story from 360 minutes ago']],
      ['12-24', ['A made-up story from 720 minutes ago']],
      ['24+', ['A made-up story from 1440 minutes ago']]
    ])
  })

  it('each group says the stretch of the clock it covers; the last one has no start', () => {
    const { earlier } = byAge(aged(1, 2, 3, 4, 5, 6, 7, 8, 200, 2000), NOW)
    expect(earlier.map((group) => [group.key, group.from, group.to])).toEqual([
      ['2-6', NOW - 6 * HOUR_MS, NOW - 2 * HOUR_MS],
      ['24+', null, NOW - 24 * HOUR_MS]
    ])
  })

  it('on a quiet day the newest eight are shown as recent, and the groups start after them', () => {
    const quiet = aged(30, 90, 150, 200, 300, 400, 500, 600, 650, 800, 1500)
    const { recent, earlier } = byAge(quiet, NOW)
    expect(titles(recent)).toEqual(titles(quiet.slice(0, 8)))
    expect(earlier.map((group) => [group.key, titles(group.headlines)])).toEqual([
      ['6-12', ['A made-up story from 650 minutes ago']],
      ['12-24', ['A made-up story from 800 minutes ago']],
      ['24+', ['A made-up story from 1500 minutes ago']]
    ])
    // Fewer than eight in all: every one is recent and nothing is folded away.
    expect(byAge(aged(300, 900), NOW)).toEqual({ recent: aged(300, 900), earlier: [] })
    expect(byAge([], NOW)).toEqual({ recent: [], earlier: [] })
  })

  it('reads the same list the same way at the same moment, and moves a story on as time passes', () => {
    const list = aged(10, 100, 118)
    const padded = [...list, ...aged(130, 140, 150, 160, 170, 180, 190)]
    expect(byAge(padded, NOW)).toEqual(byAge(padded, NOW))
    // Five minutes on, the one from 118 minutes ago has left the last two hours.
    const later = byAge(padded, NOW + 5 * MINUTE_MS)
    expect(later.recent).toHaveLength(8)
    expect(byAge([...aged(1, 2, 3, 4, 5, 6, 7, 8), ...list], NOW + 5 * MINUTE_MS).earlier.map((group) => titles(group.headlines))).toEqual([['A made-up story from 118 minutes ago']])
  })
})
