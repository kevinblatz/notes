/**
 * Headlines: news feeds in (RSS or Atom text), a short ranked list out.
 *
 * The ranking is by rule, and the rules are here to be read: a headline scores for what it is
 * about (the Fed, inflation, jobs, oil, a war, tariffs: the things that move index futures), less
 * when it is about another country's economy, and less the older it is. Nothing here judges
 * whether a headline is good or bad for the market.
 */
import { HOUR_MS } from './clock'
import type { Headline } from './types'

export interface FeedItem {
  title: string
  link: string
  at: number
  summary: string
  category: string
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
    const link = webLink(clean(LINK.exec(block)?.[1] ?? '', 2000)) || webLink(decode(HREF.exec(block)?.[1] ?? ''))
    items.push({
      title,
      link,
      at,
      summary: summary === title ? '' : summary,
      category: clean(CATEGORY.exec(block)?.[1] ?? '', 80)
    })
  }
  return items
}

interface Topic {
  tag: string | null
  weight: number
  test: RegExp
}

/** What a headline can be about, and how much each counts. */
const TOPICS: readonly Topic[] = [
  {
    tag: 'Fed',
    weight: 5,
    test: /\b(fed|fomc|powell|federal reserve|rate (cut|hike|decision)s?|dot plot|fed funds)\b/i
  },
  {
    tag: 'Inflation',
    weight: 4,
    test: /\b(cpi|pce|ppi|inflation|consumer prices|producer prices)\b/i
  },
  {
    tag: 'Jobs',
    weight: 4,
    test: /\b(payrolls?|nfp|jobless|unemployment|jobs report|jolts|adp)\b/i
  },
  {
    tag: 'Geopolitics',
    weight: 4,
    test: /\b(war|attacks?|missiles?|invasion|invades?|ceasefire|sanctions|strait of hormuz|nuclear|troops)\b/i
  },
  {
    tag: 'Trade',
    weight: 4,
    test: /\b(tariffs?|trade (war|deal|talks)|export (controls?|ban))\b/i
  },
  {
    tag: 'Growth',
    weight: 3,
    test: /\b(gdp|ism|pmi|retail sales|recession|consumer (confidence|sentiment)|durable goods)\b/i
  },
  {
    tag: 'Rates',
    weight: 3,
    test: /\b(treasur(y|ies)|yields?|bond (auction|market|selloff)|10-year|2-year|30-year)\b/i
  },
  {
    tag: 'Oil',
    weight: 3,
    test: /\b(oil|crude|opec\+?|brent|wti|gasoline|eia)\b/i
  },
  {
    tag: 'Washington',
    weight: 3,
    test: /\b(white house|president|congress|senate|shutdown|debt ceiling|executive order|supreme court)\b/i
  },
  {
    tag: 'Stocks',
    weight: 2,
    test: /\b(s&p|nasdaq|dow|stocks|wall street|equities|index futures|sell-?off|rally|record high|vix)\b/i
  },
  {
    tag: 'Big tech',
    weight: 2,
    test: /\b(nvidia|apple|microsoft|amazon|alphabet|google|meta|tesla|broadcom)\b/i
  },
  {
    tag: 'Earnings',
    weight: 1,
    test: /\b(earnings|guidance|quarterly results)\b/i
  },
  {
    tag: null,
    weight: 3,
    test: /\b(breaking|just in|surges?|plunges?|soars?|tumbles?|jumps?|slumps?|spikes?|sinks?|crash(es)?|emergency|unexpected(ly)?|surprise|shock|halts?|halted)\b/i
  }
]

/** A headline about another country's economy counts half, unless it also names the US. */
const ELSEWHERE =
  /\b(china|chinese|pboc|japan|japanese|boj|eurozone|euro area|ecb|german|germany|france|french|uk|britain|british|boe|australia|australian|rba|canada|canadian|boc|new zealand|rbnz|swiss|snb|india|korea)\b/i
// "US" is matched in capitals only (the word "us" is not the country); the rest in any case.
const HOME_WORDS = /\b(united states|america|american|fed|fomc|wall street|s&p|nasdaq|dow|treasur(y|ies))\b/i
const HOME_CAPS = /\bUS\b|U\.S\./

const namesHome = (title: string): boolean => HOME_CAPS.test(title) || HOME_WORDS.test(title)

/** What a headline scores before its age is counted, and what it is about (from its title). */
export function scoreHeadline(title: string, summary: string): { score: number; tags: string[] } {
  let score = 0
  const tags: string[] = []
  for (const topic of TOPICS) {
    const inTitle = topic.test.test(title)
    if (!inTitle && !topic.test.test(summary)) continue
    score += inTitle ? topic.weight : topic.weight / 2
    if (topic.tag && inTitle && tags.length < 3) tags.push(topic.tag)
  }
  if (ELSEWHERE.test(title) && !namesHome(title)) score /= 2
  return { score, tags }
}

/** How much of its score a headline keeps at an age. */
function freshness(ageMs: number): number {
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

/**
 * The headlines to show, the ones most likely to matter first. A story two feeds both carry is
 * shown once; anything older than a day and a half is left out.
 */
export function rankHeadlines(feeds: ReadonlyArray<{ source: string; items: readonly FeedItem[] }>, now: number, limit = 14): Headline[] {
  const scored: Array<Headline & { words: Set<string> }> = []
  for (const feed of feeds) {
    for (const item of feed.items) {
      const at = Math.min(item.at, now)
      if (now - at > MAX_AGE_MS) continue
      const { score: base, tags } = scoreHeadline(item.title, item.summary)
      const score = Math.round((base + (item.weight ?? 0)) * freshness(now - at) * 100) / 100
      scored.push({
        id: `${feed.source}:${item.at}:${item.title.slice(0, 48)}`,
        title: item.title,
        link: item.link,
        at,
        source: feed.source,
        summary: item.summary,
        tags,
        score,
        tier: score >= 5 ? 'high' : score >= 2.5 ? 'medium' : 'low',
        words: wordsOf(item.title)
      })
    }
  }
  scored.sort((a, b) => b.score - a.score || b.at - a.at)
  const kept: Array<Headline & { words: Set<string> }> = []
  for (const item of scored) {
    if (kept.length >= limit) break
    if (kept.some((other) => sameStory(other.words, item.words))) continue
    kept.push(item)
  }
  return kept.map(({ words: _words, ...headline }) => headline)
}
