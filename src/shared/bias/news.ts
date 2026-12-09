/**
 * Headlines: news feeds in (RSS or Atom text), one list out.
 *
 * Every feed is read into the same plain items. A story several sources carry is shown once, and
 * counts for more. The ranking is by rule, and the rules are here to be read: a headline scores
 * for what it is about (the Fed, inflation, jobs, oil, a war, tariffs: the things that move index
 * futures), for how many sources carry it, for where a front page puts it, less when it is about
 * another country's economy, and less the older it is. Nothing here judges whether a headline is
 * good or bad for the market.
 */
import { HOUR_MS } from './clock'
import { outletName } from './sources'
import type { Headline, ReleaseFigure } from './types'

export interface FeedItem {
  title: string
  link: string
  at: number
  summary: string
  category: string
  /** The outlet the entry names as its own (a Google News entry: "CNBC"). */
  outlet?: string
  /** Added to its score: set on the one entry that is the news itself (a rate decision read from the statement). */
  weight?: number
}

const MAX_FEED_CHARS = 3_000_000
const MAX_ITEMS = 80

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  hellip: '…'
}

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, body: string) => {
    if (body[0] !== '#') return NAMED[body.toLowerCase()] ?? whole
    const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
    if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole
    return code < 32 ? ' ' : String.fromCodePoint(code)
  })
}

/** Plain words from a feed's field: its CDATA wrapper, markup and character codes taken away. */
export function clean(raw: string, max: number): string {
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  // Decoded on both sides of the markup: feeds escape their markup, and some escape it twice.
  const words = decode(decode(unwrapped).replace(/<[^>]*>/g, ' '))
  const flat = words.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

const field = (name: string): RegExp => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')
const TITLE = field('title')
const LINK = field('link')
const HREF = /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i
const SUMMARY = [field('description'), field('summary')]
const DATES = [field('pubDate'), field('published'), field('updated'), field('dc:date')]
const CATEGORY = field('category')
const OUTLET = field('source')

function webLink(value: string): string {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}

/** The items of a feed. Text that is not a feed gives none; an item with no title or no date is skipped. */
export function parseFeed(xml: string): FeedItem[] {
  if (typeof xml !== 'string' || xml.length > MAX_FEED_CHARS) return []
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? []
  const items: FeedItem[] = []
  for (const block of blocks.slice(0, MAX_ITEMS)) {
    const title = clean(TITLE.exec(block)?.[1] ?? '', 240)
    let at = Number.NaN
    for (const pattern of DATES) {
      const found = pattern.exec(block)?.[1]
      if (found) at = Date.parse(clean(found, 80))
      if (Number.isFinite(at)) break
    }
    if (title === '' || !Number.isFinite(at)) continue
    let summary = ''
    for (const pattern of SUMMARY) {
      summary = clean(pattern.exec(block)?.[1] ?? '', 320)
      if (summary !== '') break
    }
    const outlet = clean(OUTLET.exec(block)?.[1] ?? '', 80)
    const link = webLink(clean(LINK.exec(block)?.[1] ?? '', 2000)) || webLink(decode(HREF.exec(block)?.[1] ?? ''))
    items.push({
      title,
      link,
      at,
      summary: summary === title ? '' : summary,
      category: clean(CATEGORY.exec(block)?.[1] ?? '', 80),
      ...(outlet !== '' ? { outlet } : {})
    })
  }
  return items
}

interface Topic {
  tag: string | null
  weight: number
  test: RegExp
  /** Counts on its own for little: politics, a company's name. A front page's place adds nothing to a story that is only this. */
  soft?: boolean
}

/** What a headline can be about, and how much each counts. */
const TOPICS: readonly Topic[] = [
  {
    tag: 'Fed',
    weight: 5,
    test: /\b(fed|fomc|powell|warsh|federal reserve|rate (cut|hike|decision|move)s?|(cuts?|hikes?|raises?|holds?|lowers?) (interest )?rates|interest rates?|dot plot|fed funds|hawkish|dovish)\b/i
  },
  {
    tag: 'Inflation',
    weight: 4,
    test: /\b(cpi|pce|ppi|inflation|consumer prices|producer prices)\b/i
  },
  {
    tag: 'Jobs',
    weight: 4,
    test: /\b(payrolls?|nfp|jobless|unemployment|jobs report|jolts|adp|job openings|layoffs)\b/i
  },
  {
    tag: 'Geopolitics',
    weight: 4,
    test: /\b(war|attacks?|missiles?|drones?|air ?strikes?|invasion|invades?|ceasefire|sanctions|strait of hormuz|nuclear|troops|houthis?|hezbollah|hamas)\b/i
  },
  {
    tag: 'Trade',
    weight: 4,
    test: /\b(tariffs?|trade (war|deal|talks)|export (controls?|ban))\b/i
  },
  {
    tag: 'Growth',
    weight: 3,
    test: /\b(gdp|gdpnow|ism|pmi|retail sales|recession|consumer (confidence|sentiment|spending)|durable goods|homes? sales|housing starts|factory orders|industrial production)\b/i
  },
  {
    tag: 'Rates',
    weight: 3,
    test: /\b(treasur(y|ies)|yields?|bond (auction|market|selloff)|10-year|2-year|30-year)\b/i
  },
  {
    tag: 'Oil',
    weight: 3,
    test: /\b(oil|crude|opec\+?|brent|wti|gasoline|eia|tankers?|refiner(y|ies)|barrels?)\b/i
  },
  {
    tag: 'Washington',
    weight: 3,
    soft: true,
    test: /\b(white house|president|trump|congress|senate|shutdown|debt ceiling|executive order|supreme court|treasury secretary)\b/i
  },
  {
    tag: 'Stocks',
    weight: 2,
    test: /\b(s&p|nasdaq|dow|stocks|stock (market|futures)|wall street|equities|index futures|sell-?off|rall(y|ies)|record highs?|vix)\b/i
  },
  {
    tag: 'Big tech',
    weight: 2,
    soft: true,
    test: /\b(nvidia|apple|microsoft|amazon|alphabet|google|meta|tesla|broadcom)\b/i
  },
  {
    tag: 'Earnings',
    weight: 1,
    soft: true,
    test: /\b(earnings|guidance|quarterly results)\b/i
  },
  {
    // A figure against what was expected: "3.49m vs 3.65m expected".
    tag: 'Data',
    weight: 2,
    test: /\bvs\.? ?[+\-−]?[$€£]?\d|\b(than|as) (expected|forecast|estimated)\b|\b(expected|estimate|forecast|consensus|prior) [+\-−]?[$€£]?\d/i
  },
  {
    tag: null,
    weight: 3,
    test: /\b(breaking|just in|surg(es?|ed|ing)|plung(es?|ed|ing)|soar(s|ed|ing)?|tumbl(es?|ed|ing)|jump(s|ed|ing)?|slump(s|ed|ing)?|spik(es?|ed|ing)|s[iau]nks?|crash(es|ed|ing)?|emergency|unexpected(ly)?|surprise|shock|halts?|halted)\b/i
  }
]

/** A headline about another country's economy counts half, unless it also names the US. */
const ELSEWHERE =
  /\b(china|chinese|pboc|japan|japanese|boj|eurozone|euro area|ecb|german|germany|france|french|uk|britain|british|boe|australia|australian|rba|canada|canadian|boc|new zealand|rbnz|swiss|snb|india|korea)\b/i
// "US" is matched in capitals only (the word "us" is not the country); the rest in any case.
const HOME_WORDS = /\b(united states|america|american|fed|fomc|wall street|s&p|nasdaq|dow|treasur(y|ies))\b/i
const HOME_CAPS = /\bUS\b|U\.S\./

const namesHome = (title: string): boolean => HOME_CAPS.test(title) || HOME_WORDS.test(title)

/** Not news for the tape: one stock's move explained after the fact, a broker's own promotion. */
const NOISE = /^why\b.*\b(stock|shares)\b|\b(stock|shares) (was|is|are|were) \w+ing today\b|\bprop trading\b|\bsponsored\b/i

/**
 * What a headline scores before its age is counted, and what it is about (from its title).
 * `solid` is false when all it touches is a soft subject (politics, a company).
 */
export function scoreHeadline(title: string, summary: string): { score: number; tags: string[]; solid: boolean } {
  if (NOISE.test(title)) return { score: 0, tags: [], solid: false }
  let score = 0
  let solid = false
  const tags: string[] = []
  for (const topic of TOPICS) {
    const inTitle = topic.test.test(title)
    if (!inTitle && !topic.test.test(summary)) continue
    score += inTitle ? topic.weight : topic.weight / 2
    // A strong verb alone ("halts", "jumps") says a thing moved, not that it is a market's business.
    if (!topic.soft && topic.tag) solid = true
    if (topic.tag && inTitle && tags.length < 3) tags.push(topic.tag)
  }
  if (ELSEWHERE.test(title) && !namesHome(title)) score /= 2
  return { score, tags, solid }
}

/** How much of its score a headline keeps at an age. */
function freshness(ageMs: number): number {
  // What has only just come out leads for its first twenty minutes.
  if (ageMs < HOUR_MS / 3) return 1.15
  if (ageMs < HOUR_MS) return 1
  if (ageMs < 3 * HOUR_MS) return 0.85
  if (ageMs < 8 * HOUR_MS) return 0.6
  if (ageMs < 24 * HOUR_MS) return 0.35
  return 0.15
}

const MAX_AGE_MS = 36 * HOUR_MS

function wordsOf(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(' ')
      .filter((word) => word.length > 2)
  )
}

/** True when two titles are the same story: most of the shorter one's words are in the other. */
function sameStory(a: Set<string>, b: Set<string>): boolean {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  if (small.size === 0) return false
  let shared = 0
  for (const word of small) if (large.has(word)) shared++
  return shared / small.size >= 0.75
}

export interface FeedInput {
  /** The source's name. An entry of an 'outlets' feed goes by its own outlet's name instead. */
  source: string
  items: readonly FeedItem[]
  kind?: 'outlets'
  ranked?: boolean
  prefix?: string
}

export interface Headlines {
  /** The few that matter most right now, the biggest first. */
  top: Headline[]
  /** Everything worth a look, the newest first. */
  latest: Headline[]
}

interface Story {
  title: string
  link: string
  at: number
  source: string
  summary: string
  tags: string[]
  /** What it scores before its age: topic, front-page place, the entry's own weight. */
  worth: number
  words: Set<string>
  /** Every source that carries it. */
  sources: Set<string>
}

/** What the first place on a front page adds, and how much less each place after it. */
const FRONT_PAGE = 5
const FRONT_PAGE_STEP = 0.5
/** What each further source carrying a story adds, up to three of them. */
const CARRIED = 1.5
/** A top headline about the same thing as one already picked counts this much of its score. */
const SAME_TOPIC = 0.7
/** Below this a headline is not one of the top ones, whatever else there is. */
const TOP_FLOOR = 2
/** Below this (before age) a headline is not shown at all. */
const STREAM_FLOOR = 1.5

function storiesOf(feeds: readonly FeedInput[], now: number): Story[] {
  const found: Story[] = []
  for (const feed of feeds) {
    feed.items.forEach((item, place) => {
      const at = Math.min(item.at, now)
      if (now - at > MAX_AGE_MS) return
      let title = item.title
      let source = feed.source
      let summary = item.summary
      if (feed.prefix && title.toLowerCase().startsWith(feed.prefix.toLowerCase())) title = title.slice(feed.prefix.length).trim()
      if (feed.kind === 'outlets') {
        const given = item.outlet ?? ''
        const outlet = outletName(given)
        if (outlet === null) return
        if (title.endsWith(` - ${given}`)) title = title.slice(0, -given.length - 3).trim()
        source = outlet
        // The entry's summary is its title again with the outlet's name.
        summary = ''
      }
      if (title === '') return
      const { score, tags, solid } = scoreHeadline(title, summary)
      const worth = score + (item.weight ?? 0)
      // What is about nothing that moves the tape is left out: a front page and a wire carry plenty of it.
      if (worth < STREAM_FLOOR) return
      const front = feed.ranked && solid ? Math.max(0, FRONT_PAGE - place * FRONT_PAGE_STEP) : 0
      found.push({ title, link: item.link, at, source, summary, tags, worth: worth + front, words: wordsOf(title), sources: new Set([source]) })
    })
  }
  // The strongest telling of a story stands for it; the others only add their names.
  found.sort((a, b) => b.worth - a.worth || b.at - a.at)
  const stories: Story[] = []
  for (const item of found) {
    const same = stories.find((other) => sameStory(other.words, item.words))
    if (same) same.sources.add(item.source)
    else stories.push(item)
  }
  return stories
}

function headlineOf(story: Story, now: number): Headline {
  const carried = Math.min(3, story.sources.size - 1) * CARRIED
  const score = Math.round((story.worth + carried) * freshness(now - story.at) * 100) / 100
  return {
    id: `${story.source}:${story.at}:${story.title.slice(0, 48)}`,
    title: story.title,
    link: story.link,
    at: story.at,
    source: story.source,
    also: [...story.sources].filter((name) => name !== story.source).slice(0, 6),
    summary: story.summary,
    tags: story.tags,
    score,
    tier: score >= 5 ? 'high' : score >= 2.5 ? 'medium' : 'low'
  }
}

// ---------------------------------------------------------------- a release's figures

/** "US CPI MoM Actual 0.3% (Forecast 0.3%, Previous 0.2%)", with ", Revised 0.1%" at times. */
const FIGURE = /^(.{2,90}?)\s+Actual\s+(\S{1,18})\s+\(Forecast\s+(\S{1,18}?),\s+Previous\s+(\S{1,18}?)(?:,\s+Revised\s+(\S{1,18}?))?\)$/
/** On the wire a US release goes by the country's name or by the body that publishes it. */
const US_FIGURE = /^(US|U\.S\.|Fed|FOMC|EIA|API)\b/

/** A value as the wire wrote it: a true minus sign, and nothing where it wrote a dash for "none". */
const figureText = (value: string | undefined): string => (value === undefined || /^[-–—]$/.test(value) ? '' : value.replace(/^-/, '−'))

/** The figures in a wire line of that shape; null for any other headline. */
export function parseFigure(title: string): Pick<ReleaseFigure, 'name' | 'actual' | 'forecast' | 'previous' | 'revised'> | null {
  const found = FIGURE.exec(title.replace(/\s+/g, ' ').trim())
  if (!found) return null
  return { name: found[1]!.trim(), actual: figureText(found[2]), forecast: figureText(found[3]), previous: figureText(found[4]), revised: figureText(found[5]) }
}

/** The horizons a projection is given for, as wires name them, in the order of the years. */
const HORIZONS = ['current', 'next yr', 'next 2 yrs', 'next 3 yrs', 'long run']

/** "Fed Median Rate Forecast (Next Yr)": which projection, and which of its horizons; null for any other name. */
function horizonOf(name: string): { series: string; rank: number } | null {
  const found = /^(.+?)\s*\(([^()]+)\)$/.exec(name)
  const rank = found ? HORIZONS.indexOf(found[2]!.trim().toLowerCase()) : -1
  return found && rank >= 0 ? { series: found[1]!.toLowerCase(), rank } : null
}

/**
 * The US figures the wires carried between `from` and `to`, each once: those whose name `first`
 * matches (the release's own) before the rest, and in the order they came out; a projection given
 * for several horizons (this year, next year … the long run) is listed in that order.
 */
export function releaseFigures(feeds: readonly FeedInput[], from: number, to: number, first: RegExp | null, limit = 6): ReleaseFigure[] {
  const found: ReleaseFigure[] = []
  const seen = new Set<string>()
  for (const feed of feeds) {
    if (feed.kind === 'outlets') continue
    // A feed lists its newest entry first: read from the oldest, so entries of one second keep their order.
    for (let index = feed.items.length - 1; index >= 0; index--) {
      const item = feed.items[index]!
      if (item.at < from || item.at > to) continue
      const title = feed.prefix && item.title.toLowerCase().startsWith(feed.prefix.toLowerCase()) ? item.title.slice(feed.prefix.length) : item.title
      const figure = parseFigure(title)
      if (!figure || figure.actual === '' || !US_FIGURE.test(figure.name) || seen.has(figure.name.toLowerCase())) continue
      seen.add(figure.name.toLowerCase())
      found.push({ ...figure, at: item.at, source: feed.source })
    }
  }
  const own = (figure: ReleaseFigure): number => (first?.test(figure.name) ? 0 : 1)
  // One projection given for several horizons is one run of rows, in the order of the years. The run
  // stands where its first row came out, after a single figure of the same second.
  const runs = new Map<string, { at: number; index: number }>()
  found.forEach((figure, index) => {
    const series = horizonOf(figure.name)?.series
    if (series === undefined) return
    const run = runs.get(series)
    if (run) run.at = Math.min(run.at, figure.at)
    else runs.set(series, { at: figure.at, index })
  })
  const keyOf = (figure: ReleaseFigure, index: number): number[] => {
    const horizon = horizonOf(figure.name)
    const run = horizon ? runs.get(horizon.series)! : null
    return horizon && run ? [own(figure), run.at, 1, run.index, horizon.rank, figure.at] : [own(figure), figure.at, 0, index, 0, figure.at]
  }
  return found
    .map((figure, index) => ({ figure, key: keyOf(figure, index) }))
    .sort((a, b) => a.key.reduce((order, part, at) => order || part - b.key[at]!, 0))
    .map(({ figure }) => figure)
    .slice(0, limit)
}

/** A release that is out: when it came out, and the words a headline about it uses. */
export interface PassedRelease {
  at: number
  about: RegExp
}

/**
 * How a story says that something is still to come ("await", "ahead of", "seen holding", "set to").
 * Wide on purpose: it is only ever asked of a story written before a release and about it. The
 * words of a result ("as expected", "than expected") are not among them.
 */
const WAITING =
  /\b(awaits?|awaiting|awaited|ahead of|before|braces?|bracing|looms?|looming|nears?|nearing|approach(es|ing)?|on deck|on tap|countdown|preview|what to (expect|watch|know)|things to (watch|know)|to watch|eyes?|eyeing|in focus|seen|expects?|expecting|expected to|set to|poised|about to|likely|will|could|might|due|wait(s|ing)? for|(week|day) ahead|decision day)\b/i

/** A wire's clock can run a little ahead of the calendar's: a line stamped inside the release's last minute may be the result. */
const CLOCK_GRACE_MS = 60_000

/**
 * Written before a release that is now out, about that release, in words of waiting ("investors
 * await the Fed"): old news the moment the release is out. Anything from the release's last
 * minute on is taken for the result's side of the line, the same minute `resultOf` allows.
 */
export function isPreview(headline: Pick<Headline, 'title' | 'at'>, passed: readonly PassedRelease[]): boolean {
  if (passed.length === 0 || !WAITING.test(headline.title)) return false
  return passed.some((release) => headline.at < release.at - CLOCK_GRACE_MS && release.about.test(headline.title))
}

/** How far back a story can be from: what `passed` needs to cover. */
export const STORY_REACH_MS = MAX_AGE_MS

/**
 * All the feeds as one list. `top`: the few that matter most now, no two of them the same story
 * and a second one on the same subject counted for less, so the five are not five tellings of one
 * thing; a preview of one of the `passed` releases is not among them, and neither is a bare line
 * of figures. `latest`: every market story, the newest first. Anything older than a day and a
 * half is left out.
 */
export function readHeadlines(
  feeds: readonly FeedInput[],
  now: number,
  limits: { top: number; latest: number } = { top: 5, latest: 60 },
  passed: readonly PassedRelease[] = []
): Headlines {
  const stories = storiesOf(feeds, now)
  const scored = stories.map((story) => ({ story, headline: headlineOf(story, now) }))

  const top: Headline[] = []
  const picked = new Map<string, number>()
  // One of the five is about something: a story whose title names no market subject stays in the list below.
  // Nor is a wire's bare line of figures (those are shown as figures), nor a story that waited for a release now out.
  const left = scored.filter(({ headline }) => headline.score >= TOP_FLOOR && headline.tags.length > 0 && !parseFigure(headline.title) && !isPreview(headline, passed))
  while (top.length < limits.top && left.length > 0) {
    let best = 0
    let bestScore = -1
    left.forEach(({ headline }, index) => {
      const subject = headline.tags[0] ?? ''
      const counted = headline.score * SAME_TOPIC ** (picked.get(subject) ?? 0)
      if (counted > bestScore || (counted === bestScore && headline.at > left[best]!.headline.at)) {
        best = index
        bestScore = counted
      }
    })
    const headline = left.splice(best, 1)[0]!.headline
    top.push(headline)
    const subject = headline.tags[0] ?? ''
    picked.set(subject, (picked.get(subject) ?? 0) + 1)
  }

  const latest = scored
    .map(({ headline }) => headline)
    .sort((a, b) => b.at - a.at || b.score - a.score)
    .slice(0, limits.latest)
  return { top, latest }
}
