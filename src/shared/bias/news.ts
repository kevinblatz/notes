/**
 * Headlines: news feeds in (RSS or Atom text), one list out.
 *
 * Every feed is read into the same plain items. A story several sources carry is shown once, and
 * counts for more. The ranking is by rule, and the rules are here to be read: a headline scores
 * for what it is about (the Fed, inflation, jobs, oil, a war, tariffs: the things that move index
 * futures), for how many sources carry it, for where a front page puts it, less when it is about
 * another country's economy, and less the older it is. Nothing here judges whether a headline is
 * good or bad for the market.
 *
 * A story is also filed: under markets, stocks, the world, technology or energy, by the desk that
 * carried it and by what its title is about. Inside a section it is ranked by `heat` (how many
 * carry it, where that section's front page puts it, its age), which says how big a story it is
 * there, not what it does to the index.
 */
import { byWord } from '../byWord'
import { HOUR_MS, statedMoment } from './clock'
import { releaseRank } from './results'
import { outletName } from './sources'
import type { Headline, NewsSection, ReleaseFigure, Telling } from './types'

/** Other coverage an entry lists: a Google News page gives a few for each of its stories. */
export interface RelatedLink {
  title: string
  link: string
  outlet: string
}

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
  /** The entry's own fuller text where it has more than the summary, its paragraphs apart by a line break. */
  body?: string
  /** The other coverage the entry lists. */
  related?: RelatedLink[]
  /** When it first came in here (the service notes it): what is new to him is decided by this, not by the outlet's own stamp. */
  seen?: number
}

/** What an entry is known by for as long as its feed holds it: its page, or its title where it has none. */
export const itemKey = (item: Pick<FeedItem, 'title' | 'link'>): string => (item.link !== '' && item.link.length <= 400 ? item.link : item.title)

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

/*
 * What a site sends is read on the thread that also saves his notes, so nothing here may take long,
 * whatever arrives. Every search below moves forward only: a tag never reaches past the next "<",
 * and a part whose end is not found is looked for once, not again from each place it could start.
 */
const TAG = /<[^<>]*>/g

/** The words inside a feed's CDATA wrappers, the wrappers themselves taken away. */
function unwrapped(raw: string): string {
  let out = ''
  let from = 0
  for (;;) {
    const open = raw.indexOf('<![CDATA[', from)
    const close = open < 0 ? -1 : raw.indexOf(']]>', open + 9)
    if (close < 0) return out + raw.slice(from)
    out += raw.slice(from, open) + raw.slice(open + 9, close)
    from = close + 3
  }
}

/** Plain words from a feed's field: its CDATA wrapper, markup and character codes taken away. */
export function clean(raw: string, max: number): string {
  // Decoded on both sides of the markup: feeds escape their markup, and some escape it twice.
  const words = decode(decode(unwrapped(raw)).replace(TAG, ' '))
  const flat = words.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/** Parts of a page that are not its words. */
const NOT_TEXT = ['script', 'style', 'figure', 'figcaption', 'table', 'iframe', 'noscript', 'svg', 'form', 'aside', 'picture', 'video', 'audio']
/** Markup that ends a line. */
const LINE_END = /<\/?(p|div|br|li|ul|ol|h[1-6]|blockquote|tr|section|article|hr)\b[^<>]*>/gi
/** Lines a feed puts around the story itself. */
const AROUND =
  /^(the post\b.*\bappeared first on\b|read (more|the full|full)\b|continue reading\b|click here\b|subscribe\b|sign up\b|follow us\b|©|copyright\b|images?( credit)?:|photos?( credit)?:|credit:|source:|advertisement\b|related( stories| articles| reading)?:|see also\b|read next\b|latest ratings for\b|view more\b|comments?$|this (essay|article|story|post) (originally|first) appeared\b|insider brief$|market news and data brought to you by\b|benzinga does not provide\b|©\s?20\d\d)/i
const MAX_BODY_CHARS = 900
const MAX_PARAGRAPHS = 3
/** A line this short that does not end like a sentence is a caption, a byline or a heading. */
const SHORT_LINE = 60
const SENTENCE_END = /[.!?…"”’)]$/

/** `<name ...> ... </name>` for any of the names, first to last. `after` is what may follow the name. */
function* spans(text: string, names: readonly string[], after = '\\b'): Generator<{ start: number; end: number }> {
  const open = new RegExp(`<(${names.join('|')})${after}`, 'gi')
  const neverClosed = new Set<string>()
  for (let found = open.exec(text); found; found = open.exec(text)) {
    const name = found[1]!.toLowerCase()
    if (neverClosed.has(name)) continue
    const close = new RegExp(`</${name}>`, 'gi')
    close.lastIndex = open.lastIndex
    if (!close.exec(text)) {
      neverClosed.add(name)
      continue
    }
    open.lastIndex = close.lastIndex
    yield { start: found.index, end: close.lastIndex }
  }
}

function withoutParts(text: string): string {
  let out = ''
  let from = 0
  for (const { start, end } of spans(text, NOT_TEXT)) {
    out += text.slice(from, start) + ' '
    from = end
  }
  return out + text.slice(from)
}

/**
 * The words of a feed's longer field as paragraphs: markup and the lines around the story taken
 * away, at most three paragraphs and about nine hundred characters, ended at a sentence where
 * there is one to end at.
 */
export function paragraphs(raw: string, max = MAX_BODY_CHARS): string[] {
  let text = unwrapped(raw)
  // Twice: feeds escape their markup, and some escape it twice.
  for (let pass = 0; pass < 2; pass++) text = withoutParts(decode(text)).replace(LINE_END, '\n').replace(TAG, ' ')
  const found: string[] = []
  let used = 0
  for (const line of text.split('\n')) {
    // Where a link or a name in bold stood, its markup leaves a space before the comma or the full stop.
    let flat = line.replace(/\s+/g, ' ').replace(/ ([,.;:!?)”’])/g, '$1').replace(/([(“‘]) /g, '$1').trim()
    // "[...]" and "[…]" are a feed's way of saying there is more.
    flat = flat.replace(/\s*\[(…|\.\.\.)\]$/, '…')
    if (flat.length < 25 || (flat.length < SHORT_LINE && !SENTENCE_END.test(flat)) || AROUND.test(flat)) continue
    const room = max - used
    if (flat.length > room) {
      const cut = flat.slice(0, room)
      const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
      // Ended at a sentence when that keeps a fair part of it; otherwise where the room ends.
      if (end >= 120) found.push(cut.slice(0, end + 1))
      else if (room >= 160) found.push(`${cut.slice(0, room - 1).trimEnd()}…`)
      break
    }
    found.push(flat)
    used += flat.length
    if (found.length === MAX_PARAGRAPHS) break
  }
  // A last line that only announces what comes next ("He said they include:") is left off.
  while (found.length > 1 && found[found.length - 1]!.endsWith(':')) found.pop()
  return found
}

const LINK_TAG = /<a\b[^<>]*>/gi
const LINK_HREF = /\bhref\s*=\s*["']([^"'<>]+)["']/i
/** The outlet stands straight after its link. */
const OUTLET_TAG = /(?:\s|&nbsp;)*<font\b[^<>]*>/iy
const MAX_RELATED = 6
/** Where a Google News entry lists its coverage: about 4,500 characters, never near this. */
const MAX_LISTED_CHARS = 20_000

/** The coverage a Google News entry lists under its story: each one's title, page and outlet. */
function relatedOf(raw: string): RelatedLink[] {
  const html = decode(unwrapped(raw.slice(0, MAX_LISTED_CHARS)))
  const found: RelatedLink[] = []
  for (const tag of html.matchAll(LINK_TAG)) {
    const inside = tag.index + tag[0].length
    const end = html.indexOf('</a>', inside)
    if (end < 0) break
    OUTLET_TAG.lastIndex = end + 4
    const after = OUTLET_TAG.exec(html)
    const last = after ? html.indexOf('</font>', OUTLET_TAG.lastIndex) : -1
    if (!after || last < 0) continue
    const link = webLink(decode(LINK_HREF.exec(tag[0])?.[1] ?? ''))
    const title = clean(html.slice(inside, end), 240)
    const outlet = clean(html.slice(OUTLET_TAG.lastIndex, last), 80)
    if (link !== '' && title !== '' && outlet !== '') found.push({ title, link, outlet })
    if (found.length === MAX_RELATED) break
  }
  return found
}

/** The first `<name>...</name>` of an entry: `exec(block)?.[1]` is what stands inside it. */
function field(name: string): { exec: (block: string) => [string, string] | null } {
  const open = new RegExp(`<${name}(?:\\s[^<>]*)?>`, 'i')
  return {
    exec: (block) => {
      const from = open.exec(block)
      if (!from) return null
      const start = from.index + from[0].length
      const close = new RegExp(`</${name}>`, 'gi')
      close.lastIndex = start
      const end = close.exec(block)
      return end ? [block.slice(from.index, close.lastIndex), block.slice(start, end.index)] : null
    }
  }
}
const TITLE = field('title')
const LINK = field('link')
const HREF = /<link\b[^<>]*\bhref\s*=\s*["']([^"']+)["']/i
const SUMMARY = [field('description'), field('summary')]
/** Where a feed puts the story's longer text, when it gives any. */
const CONTENT = [field('content:encoded'), field('content')]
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
  const items: FeedItem[] = []
  let read = 0
  for (const { start, end } of spans(xml, ['item', 'entry'], '[\\s>]')) {
    if (read++ === MAX_ITEMS) break
    const block = xml.slice(start, end)
    const title = clean(TITLE.exec(block)?.[1] ?? '', 240)
    let at = Number.NaN
    for (const pattern of DATES) {
      const found = pattern.exec(block)?.[1]
      if (found) at = statedMoment(clean(found, 80), 'UTC')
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
    let body = ''
    let related: RelatedLink[] = []
    if (outlet !== '') {
      // An entry that names its outlet (Google News) has no text of its own: it lists who else has the story.
      const listed = SUMMARY[0]!.exec(block)?.[1] ?? ''
      related = relatedOf(listed).filter((other) => other.link !== link)
    } else {
      // The longest of what the entry gives: its content where it carries one, else its description.
      for (const pattern of [...CONTENT, ...SUMMARY]) {
        const raw = pattern.exec(block)?.[1]
        const text = raw ? paragraphs(raw).join('\n') : ''
        if (text.length > body.length) body = text
      }
      // Kept only where it says more than the summary does.
      if (body.length <= summary.replace(/…$/, '').length || body === title) body = ''
    }
    items.push({
      title,
      link,
      at,
      summary: summary === title ? '' : summary,
      category: clean(CATEGORY.exec(block)?.[1] ?? '', 80),
      ...(outlet !== '' ? { outlet } : {}),
      ...(body !== '' ? { body } : {}),
      ...(related.length > 0 ? { related } : {})
    })
  }
  return items
}

interface Topic {
  tag: string | null
  weight: number
  test: RegExp
  /** Words that count only as written: "AI", not "ai". */
  exact?: RegExp
  /** Words that are about it only in company: "attack" beside a country or an army, and not in "cyber attack". */
  beside?: { test: RegExp; with: RegExp; not: RegExp }
  /** Counts on its own for little: politics, a company's name. A front page's place adds nothing to a story that is only this. */
  soft?: boolean
  /**
   * A subject of its own section and little to the index (one company's stock, a security hole):
   * it names what the story is about and files it, and a story about nothing else is never one of
   * the few at the top.
   */
  minor?: boolean
  /** Where a story about it is filed, whichever desk carried it. */
  sections?: readonly NewsSection[]
}

const MARKETS: readonly NewsSection[] = ['markets']
const TECH: readonly NewsSection[] = ['tech']
const STOCKS: readonly NewsSection[] = ['stocks']

/** A country, a front or an army: what makes "attack", "war" or "nuclear" a matter between states. */
const STATES =
  /\b(united states|america|china|chinese|beijing|taiwan|japan|(north|south) korean?|pyongyang|russian?|moscow|kremlin|ukrain(e|ian)|kyiv|iran(ian)?|tehran|iraqi?|israeli?|gaza|lebanon|lebanese|syrian?|yemen|saudi|gulf|middle east|mideast|hormuz|red sea|black sea|shipping|europe|allies|qatar|egypt|turkey|india|pakistan|kashmir|poland|baltic|cuba|venezuela|libya|sudan|army|navy|military|pentagon|nato|air force|marines?|militants?|rebels?|terror(ists?|ism)?|border|embassy|air ?base|warheads?|tankers?|pipelines?|oil fields?|refiner(y|ies))\b|\b[Uu]\.?[Ss]\. |\bUS\b/i
/** The same words where nobody is at war: a trade war, a cyber attack, nuclear power, a politician attacking another. */
const NOT_WAR =
  /\b(trade|price|tariff|bidding|talent|chip|culture|console|streaming|currency|word)[- ]wars?\b|\bwar (chest|room|on (drugs|inflation|cash|talent|woke))\b|\bstar wars\b|\b(cyber|phishing|ransomware|hack(er|ing)?|supply[- ]chain|side[- ]channel|malware|heart|panic|shark|short[- ]seller)[- ]?attack(s|ed)?\b|\battack(s|ed)? (surface|vectors?|ads?)\b|\b(trump|biden|president|senators?|democrats?|republicans?|ceo|chairman|critics?) attack(s|ed)\b|\bnuclear[- ](power(ed)?|energy|plants?|reactors?|fuel|fusion|stocks?|start-?ups?|developers?|medicine|family)\b|\bdrone (makers?|deliver(y|ies)|stocks?|shows?|start-?ups?)\b/gi

/** What a headline can be about, and how much each counts. */
const TOPICS: readonly Topic[] = [
  {
    tag: 'Fed',
    weight: 5,
    sections: MARKETS,
    test: /\b(fed|fomc|powell|warsh|federal reserve|rate (cut|hike|decision|move)s?|(cuts?|hikes?|raises?|holds?|lowers?) (interest )?rates|interest rates?|dot plot|fed funds|hawkish|dovish)\b/i
  },
  {
    tag: 'Inflation',
    weight: 4,
    sections: MARKETS,
    test: /\b(cpi|pce|ppi|inflation|consumer prices|producer prices)\b/i
  },
  {
    tag: 'Jobs',
    weight: 4,
    sections: MARKETS,
    test: /\b(payrolls?|nfp|jobless|unemployment|jobs report|jolts|adp|job openings|layoffs)\b/i
  },
  {
    tag: 'Geopolitics',
    weight: 4,
    sections: ['world'],
    test: /\b(missiles?|air ?strikes?|invasion|invades?|ceasefire|sanctions|strait of hormuz|troops|houthis?|hezbollah|hamas|warships?|drone (strikes?|attacks?)|declares? war|at war with|war in|world war|brink of war|acts? of war)\b/i,
    beside: { test: /\b(war|attacks?|drones?|nuclear)\b/i, with: STATES, not: NOT_WAR }
  },
  {
    tag: 'Trade',
    weight: 4,
    sections: MARKETS,
    test: /\b(tariffs?|trade (war|deal|talks)|export (controls?|ban))\b/i
  },
  {
    tag: 'Growth',
    weight: 3,
    sections: MARKETS,
    test: /\b(gdp|gdpnow|ism|pmi|retail sales|recession|consumer (confidence|sentiment|spending)|durable goods|homes? sales|housing starts|factory orders|industrial production)\b/i
  },
  {
    tag: 'Rates',
    weight: 3,
    sections: MARKETS,
    test: /\b(treasur(y|ies)|yields?|bond (auction|market|selloff)|10-year|2-year|30-year)\b/i
  },
  {
    tag: 'Oil',
    weight: 3,
    sections: ['energy'],
    test: /\b(oil|crude|opec\+?|brent|wti|gasoline|eia|tankers?|refiner(y|ies)|barrels?)\b/i
  },
  {
    tag: 'Washington',
    weight: 3,
    soft: true,
    sections: MARKETS,
    test: /\b(white house|president|trump|congress|senate|shutdown|debt ceiling|executive order|supreme court|treasury secretary)\b/i
  },
  {
    tag: 'Stocks',
    weight: 2,
    sections: MARKETS,
    test: /\b(s&p|nasdaq|dow|stocks|stock (market|futures)|wall street|equities|index futures|sell-?off|(market|relief|tech|chip|bond|santa|year-end) rall(y|ies)|rall(y|ies) (fades?|stalls?|extends?|resumes?|continues?|broadens?)|record highs?|vix)\b/i
  },
  {
    tag: 'Big tech',
    weight: 2,
    soft: true,
    sections: STOCKS,
    test: /\b(nvidia|apple|microsoft|amazon|alphabet|google|meta|tesla|broadcom)\b/i
  },
  {
    tag: 'Earnings',
    weight: 1,
    soft: true,
    sections: STOCKS,
    test: /\b(earnings|guidance|quarterly results)\b/i
  },
  {
    tag: 'AI',
    weight: 1,
    soft: true,
    minor: true,
    sections: TECH,
    test: /\b(artificial intelligence|openai|anthropic|chatgpt|deepmind|xai|llms?|chatbots?|generative|data cent(er|re)s?|superintelligence)\b/i,
    exact: /\bAI\b|\bA\.I\.|\bAGI\b|\bGPT\b/
  },
  {
    tag: 'Chips',
    weight: 1.5,
    soft: true,
    minor: true,
    sections: TECH,
    // "Blue chips" are stocks, not silicon.
    test: /\b(semiconductors?|chip ?makers?|(?<!blue[- ])chips?|tsmc|asml|amd|intel|micron|qualcomm|sk hynix|foundr(y|ies)|wafers?|gpus?)\b/i
  },
  {
    tag: 'Quantum',
    weight: 0.5,
    soft: true,
    minor: true,
    sections: TECH,
    test: /\b(quantum|qubits?|pqc)\b/i
  },
  {
    tag: 'Cyber',
    weight: 0.5,
    soft: true,
    minor: true,
    sections: TECH,
    test: /\b(hack(s|ed|ers?|ing)?|(data|security) breach(es)?|breached|ransomware|cyber ?(attacks?|security|crime)|malware|phishing|spyware|zero-day|vulnerabilit(y|ies)|encryption|cryptograph(y|ic))\b/i
  },
  {
    tag: 'Crypto',
    weight: 1,
    soft: true,
    minor: true,
    sections: MARKETS,
    test: /\b(bitcoin|btc|ethereum|ether|crypto|cryptocurrenc(y|ies)|stablecoins?|coinbase|binance|solana|xrp|dogecoin)\b/i
  },
  {
    // One company's stock on the move: the short lines a stock desk sends through the day and overnight.
    tag: 'Movers',
    weight: 1,
    soft: true,
    minor: true,
    sections: STOCKS,
    test: /\b(shares?|stock) (surg(es?|ed|ing)|jump(s|ed|ing)?|soar(s|ed|ing)?|plung(es?|ed|ing)|tumbl(es?|ed|ing)|s[iau]nks?|slid(es?|ing)?|slump(s|ed|ing)?|rall(y|ies|ied)|climb(s|ed|ing)?|spik(es?|ed|ing)|skyrockets?|craters?|pops?|rockets?|doubles?|triples?|crash(es|ed)?|dives?|leaps?|slips?|drops?|falls?|fell|rises?|rose|gains?)\b|\b(pre-?market|after-?hours|extended trading|biggest (stock )?(movers|moves|gainers|losers)|stocks making the biggest moves|short squeeze|meme stocks?|trading halt(ed)?|price target|(up|down)graded? (to|from) (buy|sell|hold|neutral|overweight|underweight|outperform|underperform))\b/i
  },
  {
    tag: 'Deals',
    weight: 1,
    soft: true,
    minor: true,
    sections: STOCKS,
    test: /\b(merger|acquisitions?|acquires?|to acquire|takeover|buyout|ipo|goes public|going public|spin-?off|tender offer|stake in)\b/i
  },
  {
    // A figure against what was expected: "3.49m vs 3.65m expected".
    tag: 'Data',
    weight: 2,
    sections: MARKETS,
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
/** Not news at all: shopping, what to watch, puzzles. A technology desk carries plenty of it. */
const FILLER =
  /\b(gift guides?|black friday|cyber monday|prime day|promo codes?|coupons?|\d+% off|(best|top|early) .{0,40}\bdeals|deals? of the (day|week)|how to (watch|stream)|where to watch|hands-on|wordle|crossword|horoscopes?|what to (watch|stream|read|play) this)\b|\breview$|\breview:|^review\b|^quiz\b|\bpodcast\b|^watch:|^listen:|^video:|^in pictures\b|^photos?:/i

interface Reading {
  score: number
  tags: string[]
  solid: boolean
  /** Its title names a subject that can lead the page (not only one of the `minor` ones). */
  lead: boolean
  /** Where its title files it. */
  sections: NewsSection[]
  /** Its title names a subject of the market's own (the Fed, jobs, oil): not only a soft one. */
  named: boolean
  /** Not a story: left out wherever it came from. */
  noise: boolean
}

function matches(topic: Topic, text: string): boolean {
  if (topic.test.test(text) || (topic.exact?.test(text) ?? false)) return true
  if (!topic.beside?.test.test(text)) return false
  const said = text.replace(topic.beside.not, ' ')
  return topic.beside.test.test(said) && topic.beside.with.test(said)
}

function readTopics(title: string, summary: string): Reading {
  if (NOISE.test(title) || FILLER.test(title)) return { score: 0, tags: [], solid: false, lead: false, sections: [], named: false, noise: true }
  let score = 0
  let solid = false
  let lead = false
  let named = false
  const tags: string[] = []
  const sections: NewsSection[] = []
  for (const topic of TOPICS) {
    const inTitle = matches(topic, title)
    if (!inTitle && !matches(topic, summary)) continue
    score += inTitle ? topic.weight : topic.weight / 2
    // A strong verb alone ("halts", "jumps") says a thing moved, not that it is a market's business.
    if (!topic.soft && topic.tag) solid = true
    if (!topic.tag || !inTitle) continue
    if (tags.length < 3) tags.push(topic.tag)
    if (!topic.minor) lead = true
    if (!topic.soft) named = true
    for (const section of topic.sections ?? []) if (!sections.includes(section)) sections.push(section)
  }
  const elsewhere = ELSEWHERE.test(title) && !namesHome(title)
  if (elsewhere) {
    score /= 2
    if (!sections.includes('world')) sections.push('world')
  }
  return { score, tags, solid, lead, sections, named, noise: false }
}

/**
 * What a headline scores before its age is counted, and what it is about (from its title).
 * `solid` is false when all it touches is a soft subject (politics, a company).
 */
export function scoreHeadline(title: string, summary: string): { score: number; tags: string[]; solid: boolean } {
  const { score, tags, solid } = readTopics(title, summary)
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

/** Words that say nothing about which story it is. */
const SMALL_WORDS = new Set(
  'the an of to in on for and or as at by with after before from into over is are be was were it its his her their our your you we they this that these those will would could may can has have had not no but than how why what who when where says say said saying tells told new more most amid wake us up out off about make makes made get gets take takes took'.split(' ')
)
/** Different words for one thing, as papers put it: a bill that "passes", "clears" or is "approved". */
const ALIKE = byWord<string>(Object.fromEntries(
  (
    [
      ['pass', 'passed passage approve approved approval vote voted voting clear cleared'],
      ['curb', 'restriction restrict restricted control controlled tighten tightened tightening crackdown'],
      ['bill', 'legislation']
    ] as const
  ).flatMap(([word, others]) => others.split(' ').map((other) => [other, word]))
))

/** A word without its ending: "chips" and "chip", "raises" and "raise", "halted" and "halt". */
function stem(word: string): string {
  let short = word
  if (word.length > 4) short = word.replace(/ies$/, 'y').replace(/(ss|sh|ch|x|z)es$/, '$1').replace(/([^s])s$/, '$1')
  if (short.length > 5) short = short.replace(/([^e])ing$/, '$1').replace(/([^e])ed$/, '$1')
  return ALIKE[short] ?? ALIKE[word] ?? short
}

/** What a title is about, as the words that carry it. */
export function termsOf(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/\ba\.i\.(?!\w)/g, 'ai')
      .replace(/\bu\.s\.(?!\w)/g, ' ')
      .replace(/[’']s\b/g, '')
      .replace(/(\d)[.,](?=\d)/g, '$1')
      .replace(/[^\p{L}\p{N} ]+/gu, ' ')
      .split(' ')
      .filter((word) => word.length > 1 && !SMALL_WORDS.has(word))
      .map(stem)
  )
}

/** Which way a title says something went, and who or what it is about: its first word that carries anything. */
interface Says {
  way: 1 | -1 | 0
  first: string
}

const UP = /(?<![-\w])(up|rises?|rose|rising|jumps?|jumped|surges?|surged|climbs?|climbed|gains?|gained|soars?|soared|rall(y|ies|ied)|higher|above|beats?|tops|raises?|raised|hikes?|hiked)(?![-\w])/i
const DOWN = /(?<![-\w])(down|falls?|fell|falling|drops?|dropped|slides?|slid|sinks?|sank|tumbles?|tumbled|plunges?|plunged|slips?|slipped|lower|below|miss(es|ed)?|cuts?)(?![-\w])/i

function saysOf(title: string): Says {
  const up = UP.test(title)
  return { way: up === DOWN.test(title) ? 0 : up ? 1 : -1, first: termsOf(title).values().next().value ?? '' }
}

/** Each begins with a name the other does not have: "Example Bank reports profit above estimates" and the next bank's, word for word but one. */
const otherNames = (a: Pick<Story, 'says' | 'terms'>, b: Pick<Story, 'says' | 'terms'>): boolean => !b.terms.has(a.says.first) && !a.terms.has(b.says.first)

/** Which of a growing list hold each word, so that one title is held against the few it shares words with and not against them all. */
class Shared {
  private readonly holding = new Map<string, number[]>()

  add(words: ReadonlySet<string>, index: number): void {
    for (const word of words) {
      const list = this.holding.get(word)
      if (list) list.push(index)
      else this.holding.set(word, [index])
    }
  }

  /** Those that share a word with these, each with how many it shares. */
  with(words: ReadonlySet<string>): Map<number, number> {
    const counts = new Map<number, number>()
    for (const word of words) for (const index of this.holding.get(word) ?? []) counts.set(index, (counts.get(index) ?? 0) + 1)
    return counts
  }
}

/** How much two titles are about the same thing, by words that count for more the fewer titles use them. */
class Likeness {
  private readonly weights = new Map<string, number>()
  private readonly masses = new Map<ReadonlySet<string>, number>()

  constructor(titles: ReadonlyArray<ReadonlySet<string>>) {
    for (const terms of titles) for (const term of terms) this.weights.set(term, (this.weights.get(term) ?? 0) + 1)
    for (const [term, uses] of this.weights) this.weights.set(term, Math.log(1 + titles.length / uses))
  }

  private weight(term: string): number {
    return this.weights.get(term) ?? 0
  }

  private mass(terms: ReadonlySet<string>): number {
    let mass = this.masses.get(terms)
    if (mass === undefined) {
      mass = 0
      for (const term of terms) mass += this.weight(term)
      this.masses.set(terms, mass)
    }
    return mass
  }

  /** The words two titles share, and the share of the lighter title's weight that is in them. */
  between(a: ReadonlySet<string>, b: ReadonlySet<string>): { words: number; share: number } {
    let words = 0
    let mass = 0
    for (const term of a) {
      if (!b.has(term)) continue
      words++
      mass += this.weight(term)
    }
    const least = Math.min(this.mass(a), this.mass(b))
    return { words, share: least > 0 ? mass / least : 0 }
  }
}

export interface FeedInput {
  /** The source's name. An entry of an 'outlets' feed goes by its own outlet's name instead. */
  source: string
  items: readonly FeedItem[]
  kind?: 'outlets'
  ranked?: boolean
  prefix?: string
  /** The part of the news its entries are filed under; markets when it is not said. */
  section?: NewsSection
  /** Every entry is kept, whatever it is about (a wire, a desk on one subject). */
  all?: boolean
}

export interface Headlines {
  /** The few that matter most right now, the biggest first. */
  top: Headline[]
  /** Everything worth a look, the newest first. */
  latest: Headline[]
}

/** One entry a story was told by. */
interface Told {
  key: string
  seen: number
  at: number
}

interface Story {
  title: string
  link: string
  /** When the first of its tellings came out, and the last: the one is shown, the other says how fresh it still is. */
  at: number
  newest: number
  /** When the telling that stands for it came out. */
  toldAt: number
  source: string
  summary: string
  /** Its fuller text and whose words they are. */
  body: string
  bodyFrom: string
  tags: string[]
  lead: boolean
  sections: Set<NewsSection>
  /** What it scores for the index before its age: topic, a market front page's place, the entry's own weight. */
  worth: number
  /** What it counts for in its own section before its age: topic and any front page's place. */
  draw: number
  words: Set<string>
  terms: ReadonlySet<string>
  figure: string
  says: Says
  told: Told[]
  /** Every source that carries it. */
  sources: Set<string>
  /** Those of them that are market desks: only they make it count for more for the index. */
  desks: Set<string>
  /** The other tellings there is a page for. */
  tellings: Telling[]
  related: readonly RelatedLink[]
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
/** Below this (before age) a headline from a paper's general feed is not shown at all. */
const STREAM_FLOOR = 1.5
/** Below this a story does not lead its section: there the newest simply come first. */
const LEAD_FLOOR = 1.5
const MAX_TELLINGS = 5
/** A telling with this much text of its own is told in its own words. */
const OWN_WORDS = 140

/** Two titles are the same story when this much of the shorter one's words are in the other. */
const SAME_STORY = 0.75
/** Or when this much of what the lighter one says, by the weight of its words, is in the other: in four words or more, or in three that are nearly all of it. */
const SAME_THING = 0.53
const NEARLY_ALL = 0.62
/** Tellings of one story come out within hours of each other; the same words a day later are the next one. */
const SAME_WITHIN_MS = 8 * HOUR_MS
/** Two of the few at the top are about one subject when they share three words, or two that are this much of the lighter one. */
const SAME_SUBJECT = 0.3
const SAME_SUBJECT_WORDS = 3
/** In its own section a story's subject counts for this much at most: there the front page and how many carry it say more. */
const SUBJECT_CAP = 3

/** A desk that writes for the market: the world and technology desks are read for their own sections. */
const isDesk = (section: NewsSection): boolean => section === 'markets' || section === 'stocks' || section === 'energy'

/** What one entry of a feed is, once: its title as shown, whose it is, what it is about, its words. */
interface Entry {
  title: string
  source: string
  summary: string
  read: Reading
  words: Set<string>
  terms: ReadonlySet<string>
  /** A wire's bare line of figures as its name and its number; '' for any other headline. */
  figure: string
  says: Says
}

/**
 * An entry is read once and remembered for as long as its feed holds it (the same feed is read
 * again at every ask, and most of it has not changed): kept by the item itself and by how its
 * feed is read, so nothing outlives the item and nothing is shared between two ways of reading.
 */
const entries = new WeakMap<FeedItem, Map<string, { title: string; summary: string; entry: Entry | null }>>()

function entryOf(item: FeedItem, feed: FeedInput, desk: boolean): Entry | null {
  const way = `${feed.source}\n${feed.kind ?? ''}\n${feed.prefix ?? ''}\n${desk ? 1 : 0}`
  let known = entries.get(item)
  if (!known) entries.set(item, (known = new Map()))
  const held = known.get(way)
  if (held && held.title === item.title && held.summary === item.summary) return held.entry
  const entry = readEntry(item, feed, desk)
  known.set(way, { title: item.title, summary: item.summary, entry })
  return entry
}

function readEntry(item: FeedItem, feed: FeedInput, desk: boolean): Entry | null {
  let title = item.title
  let source = feed.source
  let summary = item.summary
  if (feed.prefix && title.toLowerCase().startsWith(feed.prefix.toLowerCase())) title = title.slice(feed.prefix.length).trim()
  if (feed.kind === 'outlets') {
    const given = item.outlet ?? ''
    const outlet = outletName(given)
    if (outlet === null) return null
    if (title.endsWith(` - ${given}`)) title = title.slice(0, -given.length - 3).trim()
    source = outlet
    // The entry's summary is its title again with the outlet's name.
    summary = ''
  }
  if (title === '') return null
  // A market desk's first lines are about the market too. A world or technology desk's mention all sorts of things: there the title alone says what a story is about.
  const figure = parseFigure(title)
  return {
    title,
    source,
    summary,
    read: readTopics(title, desk ? summary : ''),
    words: wordsOf(title),
    terms: termsOf(title),
    figure: figure ? `${figure.name.toLowerCase()} ${figure.actual}` : '',
    says: saysOf(title)
  }
}

function storiesOf(feeds: readonly FeedInput[], now: number): Story[] {
  const found: Story[] = []
  for (const feed of feeds) {
    const home = feed.section ?? 'markets'
    const desk = isDesk(home)
    feed.items.forEach((item, place) => {
      // Nothing comes out after it has come in: an entry stamped ahead of the clock is from the moment it was first seen.
      const seen = item.seen ?? Math.min(item.at, now)
      const at = Math.min(item.at, seen, now)
      if (now - at > MAX_AGE_MS) return
      const entry = entryOf(item, feed, desk)
      if (!entry) return
      const { read } = entry
      if (read.noise && feed.all) return
      const worth = read.score + (item.weight ?? 0)
      // What is about nothing that moves the tape is left out of a paper's feed: a front page carries plenty of it.
      if (!feed.all && worth < STREAM_FLOOR) return
      const front = feed.ranked ? Math.max(0, FRONT_PAGE - place * FRONT_PAGE_STEP) : 0
      // A technology desk also carries the day's market story: that one is filed by what it is about, not under technology.
      const elsewhere = home === 'tech' && read.named && !read.sections.includes('tech')
      found.push({
        title: entry.title,
        link: item.link,
        at,
        newest: at,
        toldAt: at,
        source: entry.source,
        summary: entry.summary,
        body: item.body ?? '',
        bodyFrom: '',
        tags: read.tags,
        lead: read.lead,
        sections: new Set<NewsSection>(elsewhere ? read.sections : [home, ...read.sections]),
        // A market front page's place counts for a story a market cares about; any front page's place counts in its section.
        worth: worth + (home === 'markets' && read.solid ? front : 0),
        draw: Math.min(worth, SUBJECT_CAP) + front,
        words: entry.words,
        terms: entry.terms,
        figure: entry.figure,
        says: entry.says,
        told: [{ key: itemKey(item), seen, at }],
        sources: new Set([entry.source]),
        desks: new Set(desk ? [entry.source] : []),
        tellings: [],
        related: item.related ?? []
      })
    })
  }
  // The strongest telling of a story stands for it; the others add their names, their pages and where they file it.
  found.sort((a, b) => b.worth - a.worth || b.draw - a.draw || b.at - a.at)
  // The same story first by its words, most of the shorter title's being in the other; then, of
  // what is left, by what it says. A title is only held against the stories it shares some with.
  const told: Story[] = []
  const having = new Shared()
  for (const item of found) {
    let match = -1
    // Of several, the strongest: the first found.
    for (const [index, words] of having.with(item.words)) {
      const story = told[index]!
      if (words / Math.min(story.words.size, item.words.size) >= SAME_STORY && (match === -1 || index < match) && near(story, item) && !otherNames(story, item)) match = index
    }
    if (match !== -1) join(told[match]!, item)
    else {
      having.add(item.words, told.length)
      told.push(item)
    }
  }
  const likeness = new Likeness(found.map((item) => item.terms))
  const stories: Story[] = []
  const saying = new Shared()
  for (const item of told) {
    let match = -1
    let share = SAME_THING
    // Of several, the one it is most like. Bare lines of figures are never joined by what they sound like.
    for (const [index, words] of item.figure === '' ? saying.with(item.terms) : []) {
      const story = stories[index]!
      if (words < 3 || !near(story, item)) continue
      const like = likeness.between(story.terms, item.terms)
      if (words >= (like.share >= NEARLY_ALL ? 3 : 4) && (like.share > share || (like.share === share && match === -1))) {
        match = index
        share = like.share
      }
    }
    // A source that writes again has mostly something new to say: its own two join only when nearly all of one is in the other.
    if (match !== -1 && share < NEARLY_ALL && [...item.sources].some((source) => stories[match]!.sources.has(source))) match = -1
    if (match !== -1) join(stories[match]!, item)
    else {
      saying.add(item.terms, stories.length)
      stories.push(item)
    }
  }
  return stories
}

/** Whether two could be one story at all: hours apart at most, the same figure or none, and not one up and the other down. */
const near = (story: Story, item: Story): boolean => Math.abs(story.toldAt - item.at) <= SAME_WITHIN_MS && story.figure === item.figure && story.says.way * item.says.way !== -1

/** Another telling of a story, with whatever had joined that one. */
function join(same: Story, item: Story): void {
  same.at = Math.min(same.at, item.at)
  same.newest = Math.max(same.newest, item.newest)
  same.told.push(...item.told)
  for (const section of item.sections) same.sections.add(section)
  for (const desk of item.desks) same.desks.add(desk)
  same.draw = Math.max(same.draw, item.draw)
  if (same.related.length === 0) same.related = item.related
  for (const telling of [{ source: item.source, title: item.title, link: item.link, at: item.toldAt }, ...item.tellings]) {
    if (same.tellings.length >= MAX_TELLINGS) break
    if (telling.source !== same.source && !same.sources.has(telling.source) && telling.link !== '') same.tellings.push(telling)
    same.sources.add(telling.source)
  }
  for (const source of item.sources) same.sources.add(source)
  // Told in its own words where it has them; otherwise in those of the telling that says the
  // most, be that the story's text or the one line its source gives with the headline.
  const own = Math.max(same.bodyFrom === '' ? same.body.length : 0, same.summary.length)
  const said = item.body !== '' ? item.body : item.summary
  if (own < OWN_WORDS && said.length > Math.max(same.body.length, same.summary.length)) {
    const whose = item.body !== '' && item.bodyFrom !== '' ? item.bodyFrom : item.source
    same.body = said
    same.bodyFrom = whose === same.source ? '' : whose
  }
}

const round = (value: number): number => Math.round(value * 100) / 100

/**
 * The name each story goes by, kept from one reading of the feeds to the next: an entry's key and
 * the story it was last in. A story takes its first telling's key and keeps that name when a
 * stronger telling comes to stand for it, or when the first drops off the end of its feed.
 */
export type StoryNames = Map<string, string>
const MAX_NAMES = 12_000

function nameOf(story: Story, taken: Set<string>, names: StoryNames | undefined): string {
  const told = [...story.told].sort((a, b) => a.seen - b.seen || a.at - b.at || (a.key < b.key ? -1 : 1))
  const before = told.flatMap(({ key }) => names?.get(key) ?? [])
  const name = [...before, ...told.map(({ key }) => key)].find((key) => !taken.has(key)) ?? `${told[0]!.key}#${taken.size}`
  taken.add(name)
  if (names) {
    for (const { key } of told) {
      // Put back at the end, so the names in use are the last to go.
      names.delete(key)
      names.set(key, name)
    }
  }
  return name
}

function headlineOf(story: Story, now: number, id: string): Headline {
  const fresh = freshness(now - story.newest)
  const score = round((story.worth + Math.max(0, Math.min(3, story.desks.size - 1)) * CARRIED) * fresh)
  const heat = round((story.draw + Math.min(3, story.sources.size - 1) * CARRIED) * fresh)
  const tellings = [...story.tellings]
  // What a Google News entry lists under the story: the outlets known here, each once.
  const told = new Set([story.source, ...tellings.map((telling) => telling.source)])
  for (const other of story.related) {
    const outlet = outletName(other.outlet)
    if (tellings.length >= MAX_TELLINGS) break
    if (outlet === null || told.has(outlet)) continue
    told.add(outlet)
    const given = other.outlet
    tellings.push({ source: outlet, title: other.title.endsWith(` - ${given}`) ? other.title.slice(0, -given.length - 3).trim() : other.title, link: other.link, at: 0 })
  }
  const paragraphs = story.body === '' ? [] : story.body.split('\n')
  const headline: Headline = {
    id,
    title: story.title,
    link: story.link,
    at: story.at,
    toldAt: story.toldAt,
    seenAt: Math.min(...story.told.map((telling) => telling.seen)),
    source: story.source,
    also: [...story.sources].filter((name) => name !== story.source).slice(0, 6),
    tellings,
    summary: story.summary,
    body: paragraphs,
    bodyFrom: paragraphs.length > 0 ? story.bodyFrom : '',
    tags: story.tags,
    sections: [...story.sections],
    score,
    tier: score >= 5 ? 'high' : score >= 2.5 ? 'medium' : 'low',
    heat
  }
  // The words its title says it in were read with the entry.
  terms.set(headline, story.terms)
  return headline
}

const terms = new WeakMap<Headline, ReadonlySet<string>>()
function termsIn(headline: Headline): ReadonlySet<string> {
  let found = terms.get(headline)
  if (!found) terms.set(headline, (found = termsOf(headline.title)))
  return found
}

/**
 * The few that lead a list, the biggest first by `value`: no two of them about the same thing, and
 * a second one on the same subject (the Fed, oil) counted for less, so the few are not five
 * tellings of one thing. A story about no named subject is its own subject.
 */
function pick(from: readonly Headline[], count: number, value: (headline: Headline) => number, likeness: Likeness): Headline[] {
  let left = [...from]
  const top: Headline[] = []
  const picked = new Map<string, number>()
  while (top.length < count && left.length > 0) {
    let best = 0
    let bestValue = -1
    left.forEach((headline, index) => {
      const counted = value(headline) * SAME_TOPIC ** (picked.get(headline.tags[0] ?? headline.id) ?? 0)
      if (counted > bestValue || (counted === bestValue && headline.toldAt > left[best]!.toldAt)) {
        best = index
        bestValue = counted
      }
    })
    const headline = left[best]!
    top.push(headline)
    left = left.filter((other) => {
      if (other === headline) return false
      const { words, share } = likeness.between(termsIn(other), termsIn(headline))
      return words < SAME_SUBJECT_WORDS && (words < SAME_SUBJECT_WORDS - 1 || share < SAME_SUBJECT)
    })
    const subject = headline.tags[0] ?? headline.id
    picked.set(subject, (picked.get(subject) ?? 0) + 1)
  }
  return top
}

/**
 * The stories that lead a section right now, the biggest first: by `heat`, which counts how many
 * carry a story, where the section's front page puts it and how new it is. A wire's bare line of
 * figures does not lead, and neither does a story nothing marks out (those are in the list by time).
 */
export function leadersOf(headlines: readonly Headline[], section: NewsSection, count: number): Headline[] {
  return pick(
    headlines.filter((headline) => headline.heat >= LEAD_FLOOR && headline.sections.includes(section) && !parseFigure(headline.title)),
    count,
    (headline) => headline.heat,
    new Likeness(headlines.map(termsIn))
  )
}

// ---------------------------------------------------------------- a release's figures

/** "US CPI MoM Actual 0.3% (Forecast 0.3%, Previous 0.2%)", and where the last figure was revised "Previous 0.2% ,Revision 0.1%" (the wire's own spacing) or ", Revised 0.1%". */
const FIGURE = /^(.{2,90}?)\s+Actual\s+(\S{1,18})\s+\(Forecast\s+(\S{1,18}?)\s*,\s*Previous\s+(\S{1,18}?)(?:\s*,\s*Revis(?:ed|ion)\s+(\S{1,18}?))?\s*\)$/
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

/** Every US figure the wires carried between `from` and `to`, wire by wire, the oldest first. */
export function usFigures(feeds: readonly FeedInput[], from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY): ReleaseFigure[] {
  const found: ReleaseFigure[] = []
  for (const feed of feeds) {
    if (feed.kind === 'outlets') continue
    // A feed lists its newest entry first: read from the oldest, so entries of one second keep their order.
    for (let index = feed.items.length - 1; index >= 0; index--) {
      const item = feed.items[index]!
      if (item.at < from || item.at > to || !item.title.includes('Actual')) continue
      const title = feed.prefix && item.title.toLowerCase().startsWith(feed.prefix.toLowerCase()) ? item.title.slice(feed.prefix.length) : item.title
      const figure = parseFigure(title)
      if (figure && figure.actual !== '' && US_FIGURE.test(figure.name)) found.push({ ...figure, at: item.at, source: feed.source })
    }
  }
  return found
}

/**
 * The US figures the wires carried between `from` and `to`, each once: those whose name `first`
 * matches (the release's own) before the rest, then the ones that move the index most (see
 * `releaseRank`), and in the order they came out; a projection given for several horizons (this
 * year, next year … the long run) is listed in that order.
 */
export function releaseFigures(feeds: readonly FeedInput[], from: number, to: number, first: RegExp | null, limit = 6): ReleaseFigure[] {
  // A line sent again with another number is a correction: it takes the first one's place in the table.
  const byName = new Map<string, ReleaseFigure>()
  for (const figure of usFigures(feeds, from, to)) {
    const before = byName.get(figure.name.toLowerCase())
    if (before && (before.actual === figure.actual || figure.at < before.at)) continue
    byName.set(figure.name.toLowerCase(), before ? { ...figure, at: before.at } : figure)
  }
  const found = [...byName.values()]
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
    const rank = releaseRank(figure.name)
    return horizon && run ? [own(figure), rank, run.at, 1, run.index, horizon.rank, figure.at] : [own(figure), rank, figure.at, 0, index, 0, figure.at]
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
 * All the feeds as one list. `top`: the few that matter most to the index now, no two of them the
 * same story and a second one on the same subject counted for less, so the five are not five
 * tellings of one thing; each is carried by a market desk and names a subject that can lead, a
 * preview of one of the `passed` releases is not among them, and neither is a bare line of
 * figures. `latest`: every story, the newest first: at most `latest` of them, and of any one
 * section at most `each`. Anything older than a day and a half is left out.
 */
export function readHeadlines(
  feeds: readonly FeedInput[],
  now: number,
  limits: { top: number; latest: number; each?: number } = { top: 5, latest: 60 },
  passed: readonly PassedRelease[] = [],
  names?: StoryNames
): Headlines {
  const stories = storiesOf(feeds, now)
  const taken = new Set<string>()
  const scored = stories.map((story) => ({ story, headline: headlineOf(story, now, nameOf(story, taken, names)) }))
  if (names) {
    for (const key of names.keys()) {
      if (names.size <= MAX_NAMES) break
      names.delete(key)
    }
  }

  // One of the five is about something: a story whose title names no market subject stays in the list below.
  // Nor is a wire's bare line of figures (those are shown as figures), nor a story that waited for a release now out.
  const candidates = scored
    .filter(({ story, headline }) => headline.score >= TOP_FLOOR && story.lead && story.desks.size > 0 && !parseFigure(headline.title) && !isPreview({ title: headline.title, at: headline.toldAt }, passed))
    .map(({ headline }) => headline)
  const top = pick(candidates, limits.top, (headline) => headline.score, new Likeness(scored.map(({ headline }) => termsIn(headline))))

  const each = limits.each ?? limits.latest
  const held = new Map<NewsSection, number>()
  const latest: Headline[] = []
  for (const headline of scored.map((item) => item.headline).sort((a, b) => b.at - a.at || b.score - a.score)) {
    if (latest.length === limits.latest) break
    // Kept while any section it is filed under still has room, so a busy section does not push a quiet one off the list.
    if (!headline.sections.some((section) => (held.get(section) ?? 0) < each)) continue
    for (const section of headline.sections) held.set(section, (held.get(section) ?? 0) + 1)
    latest.push(headline)
  }
  return { top, latest }
}
