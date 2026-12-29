/**
 * Step one of the day reader: the write-up cut into words and numbers (each with its offsets in
 * the text as typed), the numbers given their kind (a price, a time, a size, or nothing of a
 * trade's), and the whole cut into clauses.
 */
import { byWord } from '../../byWord'
import { editDistance } from '../../dictionary'
import type { Speller } from '../../spelling'
import { plainMinus } from '../minus'
import * as LX from '../reader/lexicon'
import type { Direction, Hundredths } from '../types'
import { movesIn } from './moves'
import { levelList, setAndHit, settle, thereIn } from './ways'
import { isContractNoun, loosely, set } from './words'

export interface Tok {
  i: number
  from: number
  to: number
  raw: string
  /** Lower case, read loosely; '' for a number. */
  w: string
  kind: 'word' | 'num' | 'time' | 'punct'
  /** A number: its value, whether it is whole, the letters glued to it ("30s", "2nd", "9am"). */
  value: number
  whole: boolean
  suffix: string
  /** "$", "+", "-", "#" written before it. */
  mark: string
  /** A time: minutes after midnight as written, and whether am / pm (or a 24-hour hour) was written. */
  min: number
  fixed: boolean
  sentence: number
  sentenceFirst: boolean
  line: number
  lineFirst: boolean
}

export type Fact =
  /** `way`: what the words around it say of it (ways.ts): the way in, a way out, or one more of a list of them. */
  | { kind: 'price'; tok: number; value: Hundredths; level: boolean; way?: 'in' | 'out' | 'more' }
  | { kind: 'time'; tok: number; min: number; fixed: boolean }
  | { kind: 'size'; tok: number; value: number }
  | { kind: 'side'; tok: number; value: Direction; strong: boolean }
  | { kind: 'ordinal'; tok: number; value: number }
  | { kind: 'later'; tok: number; minutes: number }

export type Cue = 'strong' | 'weak' | null

export interface Clause {
  i: number
  /** Tokens [t0, t1). */
  t0: number
  t1: number
  from: number
  to: number
  sentence: number
  line: number
  sentenceFirst: boolean
  lineFirst: boolean
  /** It opens with words of a new start: "re entered", "second trade" (strong); "then", "after that" (weak). */
  cue: Cue
  prices: Array<Extract<Fact, { kind: 'price' }>>
  times: Array<Extract<Fact, { kind: 'time' }>>
  size: number | null
  /** The first "short" / "long" said in it. */
  side: Direction | null
  /** The first "bought" / "sold" in it, as a direction. */
  verb: Direction | null
  /** The first of them that stands right before a size or a price ("bought 8 at", "sold at 6810"): the verb of a fill. */
  fillVerb: Direction | null
  /** Every one of them, in order; none where only a part went ("sold half 7312"). */
  fills: Direction[]
  ordinal: number | null
  later: number | null
  /** A word that opens a trade stands in it: a side, "entered", "took", "bought 8". */
  entryWord: boolean
  /** It opens with a time: "9:40 short ...". */
  timeLed: boolean
  /** A verb of trading stands in it: took, went, entered, bought, sold, shorted. */
  took: boolean
  /** It says the trade ended: "stopped out", "for a loss", "closed", "cashed". */
  closing: boolean
  /** Its last token is a comma, a point or another mark: it was not cut in mid-flow. */
  closed: boolean
  /** It speaks of the day as a whole: "overall", "lesson", "tomorrow". */
  dayCue: boolean
  /** Words of the market: a level, a move, a gap. */
  market: boolean
  /** The words, lower case, one space between. */
  words: string
  /** A side or a verb of getting in with a price of its own right after it ("flipped long 6914.25", "longed it 6990"): that price. Not what he adds, and not a way out. */
  opens: Hundredths | null
  /** A row of a trade ("8:41 s 6951.25 > 6944"), or two prices joined ("7001.25 to 7009"). */
  row: boolean
  /** It points back at a trade by its side, and tells no trade: "the short was dumb". */
  points: Direction | null
  /** "The last one ...", "that last trade was ...": the last of those told. */
  last: boolean
  /** It points back at a trade by its time: "the 958 one was textbook". Minutes as written. */
  pointsAt: { min: number; fixed: boolean } | null
  /** Words of how he felt (set by read.ts, which has his list). */
  mood: boolean
}

// ("8:30-10:45", "-9:05 long": the dash before a clock is no sign of its hour.)
const TOKEN = /(\d{1,2}):(\d{2})(?::\d{2})?(?:\s?(am|pm)\b)?|([#$+\-−](?!\d{1,2}:\d{2}(?!\d)))?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|(?<![\p{L}\d.])\.\d+)((?:am|pm|st|nd|rd|th|ish|secs?|mins?|hrs?|ticks?|pts?|rr|mes|mnq|es|nq|[smhkxrdw])\b|%)?|\p{L}[\p{L}'’]*|\S/giu

const PART_OF_A_POINT = new RegExp(LX.PART_OF_A_POINT, 'iy')
/** What is said of a point right after a price that ends at `at`: how much, and how long the words are. */
export function partOfAPoint(text: string, at: number): { value: number; length: number } | null {
  PART_OF_A_POINT.lastIndex = at
  const found = PART_OF_A_POINT.exec(text)
  if (!found) return null
  const [many, typed] = [found[1]!.toLowerCase(), found[2]!.toLowerCase()]
  // "Quatrer", "hlaf", "quater": as the fingers leave it.
  const letters = (of: string): string => [...of].sort().join('')
  const value = ['quarter', 'quarters'].some((one) => editDistance(typed, one) <= 1 || letters(typed) === letters(one)) ? (many === 'three' ? 0.75 : 0.25) : letters(typed) === letters('half') && many !== 'three' ? 0.5 : null
  return value === null ? null : { value, length: found[0].length }
}

export function tokenize(given: string, speller: Speller | null | undefined): Tok[] {
  const text = plainMinus(given)
  const toks: Tok[] = []
  let sentence = 0
  let line = 0
  let cursor = 0
  let sentenceFirst = true
  let lineFirst = true
  const push = (from: number, to: number, patch: Partial<Tok>): Tok => {
    for (; cursor < from; cursor++) {
      if (text[cursor] === '\n') {
        line++
        lineFirst = true
        if (!sentenceFirst) {
          sentence++
          sentenceFirst = true
        }
      }
    }
    const tok: Tok = { i: toks.length, from, to, raw: text.slice(from, to), w: '', kind: 'punct', value: 0, whole: false, suffix: '', mark: '', min: 0, fixed: false, sentence, sentenceFirst, line, lineFirst, ...patch }
    toks.push(tok)
    cursor = to
    return tok
  }
  TOKEN.lastIndex = 0
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    let from = m.index
    const to = from + m[0].length
    if (m[1] !== undefined) {
      const h = Number(m[1])
      const min = Number(m[2])
      const half = m[3]?.toLowerCase()
      const ok = min <= 59 && (half ? h >= 1 && h <= 12 : h <= 23)
      if (ok) push(from, to, { kind: 'time', min: ((half ? h % 12 : h) + (half === 'pm' ? 12 : 0)) * 60 + min, fixed: !!half || h >= 13 || h === 0 })
      else push(from, to, { kind: 'word', w: m[0].toLowerCase() })
    } else if (m[5] !== undefined) {
      let mark = m[4] ?? ''
      // "6805-6807.25": the dash stands between two numbers, it is no sign.
      if (mark && mark !== '$' && mark !== '#' && from > 0 && /[\p{L}\d.)]/u.test(text[from - 1]!)) {
        push(from, from + 1, {})
        from++
        mark = ''
      }
      const digits = m[5].replace(/,/g, '')
      // "945ish": about then; the number is read as it stands.
      const suffix = (m[6] ?? '').toLowerCase()
      const part = Number(digits) >= 1000 && !digits.includes('.') && !suffix && !mark ? partOfAPoint(text, to) : null
      push(from, to + (part?.length ?? 0), { kind: 'num', value: Number(digits) + (part?.value ?? 0), whole: !digits.includes('.') && !part, suffix: suffix === 'ish' ? '' : suffix, mark })
      if (part) TOKEN.lastIndex = to + part.length
    } else if (/\p{L}/u.test(m[0][0]!)) push(from, to, { kind: 'word', w: loosely(m[0], speller) })
    else {
      const before = toks[toks.length - 1]
      push(from, to, {})
      if (/[.!?]/.test(m[0])) {
        // "1. short 8 at ...": the point after a list number at the head of a line or a sentence ends nothing.
        const listMark = m[0] === '.' && !!before && before.kind === 'num' && before.whole && !before.suffix && !before.mark && before.value >= 1 && before.value <= 20 && (before.sentenceFirst || before.lineFirst) && before.to === from && /[ \t]/.test(text[to] ?? '')
        if (!listMark) {
          sentence++
          sentenceFirst = true
        }
      }
      // Punctuation opens nothing: the word after it is still the first of its sentence and line.
      continue
    }
    sentenceFirst = false
    lineFirst = false
  }
  return toks
}

// ---------------------------------------------------------------- what a number is

const UNIT_NEXT = set(
  'min|mins|minute|minutes|sec|secs|second|seconds|s|hr|hrs|hour|hours|tick|ticks|pt|pts|point|points|handle|handles|dollars|bucks|usd|percent|r|rr|times|time|trades|trade|wins|win|losses|loss|' +
    'accounts|accts|account|days|day|weeks|candle|candles|scalps|scalp|x|k|m'
)
const UNIT_SUFFIX = set('s|sec|secs|m|min|mins|h|hr|hrs|k|r|rr|pt|pts|%|d|w|tick|ticks')
const MONEY_PREV = set('made|lost|up|down|netted|banked|risked|risk|plus|minus|paid|cost|profit')
const TIME_PREV = set(`${LX.TIME_PREV}|@`)
const CLOCK_NOUNS = set(LX.CLOCK_NOUNS)
const LIFE_PREV = set('woke|wake|waking|awake|alarm|bed|slept|sleep|asleep|gym|breakfast|coffee')
/** "Writing this at 1:15": when he writes, not when he traded. */
const WRITING = set(LX.WRITING)
const DURATION_NEXT = set('min|mins|minute|minutes')
const LATER = set('later|after|afterwards')
const SIZE_PREV = set('bought|sold|buy|sell|buying|selling|short|shorts|shorted|long|longs|longed|took|entered|enter|added|with|size')
const QTY_SUFFIX = set(`x|${LX.DEFAULT_INSTRUMENTS.map((instrument) => instrument.key.toLowerCase()).join('|')}`)
const INSTRUMENT_WORDS = set(`micros|micro|minis|mini|lot|lots|${LX.DEFAULT_INSTRUMENTS.map((instrument) => instrument.key.toLowerCase()).join('|')}`)
const STRONG_SIDE = byWord<Direction>({ long: 'long', longs: 'long', longed: 'long', longing: 'long', short: 'short', shorts: 'short', shorted: 'short', shorting: 'short' })
const WEAK_SIDE = byWord<Direction>({ bought: 'long', buy: 'long', buying: 'long', sold: 'short', sell: 'short', selling: 'short' })
const NOT_DIR_NEXT = set(LX.NOT_DIRECTION_NEXT)
const NOT_DIR_PREV = set(LX.NOT_DIRECTION_PREV)
const NUMBER_WORDS = byWord<number>({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 })
const ORDINAL_WORDS = byWord<number>({
  first: 1, frist: 1, second: 2, secnd: 2, secound: 2, third: 3, thrid: 3, fourth: 4, forth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12
})
const TRADE_NOUNS = set('trade|one|scalp|entry|position|attempt|try|short|long|setup')
const ORDINAL_NOT_NEXT = set('time|thing|hour|candle|off|of|half|minute|min|leg|target|tp|day|week|fvg|sweep|guess')
const LEVEL_PREPS = set('above|below|under|over|near|toward|towards|through|past|beyond')
const LEVEL_CUES = set(`${LX.STOP_CUES}|${LX.TARGET_CUES}`)
/** What the market does at a level, never he at a price: "we broke 7320", "swept 7298". */
const PASSED_THROUGH = set('broke|broken|breaking|swept|sweeping|reclaimed|cleared|raided|rejected|retested|tapped|lost')
const TOUCHED = set('tagged|hit|touched|wicked')
const MOVED = set('went|ran|dropped|fell|ripped|printed|traded')
const LEVEL_NOUNS = set('high|highs|low|lows|level|levels|pdh|pdl|pwh|pwl|onh|onl|hod|lod|open|vwap|gap|liquidity|range|midnight|consolidation|consolidating|consolidated|balance')
const MOVE_TO_PREV = set(`${LX.MOVE_VERBS}|back|up|down|way|run|rally|drop|push|reach|reached|returned|retraced|traded`)
const FILL_VERBS = set('bought|sold|hit|out|stopped|closed|filled|exited|got|took|taken|covered|triggered|tagged|buy|sell|entered|entry|in')
const SKIP_TO_PRICE = set('at|was|is|of|to|the|my|a|around|about|like|near|right|just|price|level|for|on|were|set|placed|sitting|would|should|could|be')
const ENTRY_WORDS = set('entered|enter|entering|took|went|reentered|entry|jumped|hopped|going')

export interface Level {
  /** The middle of the day's prices, in hundredths; null when nothing tells it. */
  center: number | null
  /** The same for his other market, when its prices are told as prices too ("mnq short 25410 ... short mes 6941"). */
  other?: number | null
}

const hundredths = (value: number): Hundredths => Math.round(value * 100)

/** A plain number that could be a price: no sign, no unit, at least four digits before the point. */
function priceLike(toks: Tok[], i: number): boolean {
  const tok = toks[i]!
  if (tok.kind !== 'num' || tok.suffix || tok.mark || tok.value < 1000 || tok.value > 99999) return false
  // (Of its own line: "L 7304.25 7311 / S 7319 7323" is no 7311 seconds.)
  const next = toks[i + 1]?.line === tok.line ? toks[i + 1] : undefined
  if (next && next.kind === 'word' && ((UNIT_NEXT.has(next.w) && !(next.w === 's' && toks[i + 2]?.kind === 'num')) || next.w === 'model' || isContractNoun(next.w))) return false
  const prev = toks[i - 1]
  if (prev && prev.kind === 'word' && MONEY_PREV.has(prev.w)) return false
  return true
}

const BANDS = { ES: [3000, 9999], NQ: [10000, 49999] } as const
const MARKET_WORDS = { ES: set('es|mes'), NQ: set('nq|mnq|nasdaq|nas|naz') } as const
/** Leads straight up to a price: "short 25410", "in at 6931", "covered 6922". */
const PRICE_AFTER = set('short|long|shorts|longs|shorted|longed|bought|sold|entered|in|out|covered|stopped|closed|exited|sl|tp|s|l')

/** A number told as a price of the market he did not trade last: on its tick grid, right after a side or a fill, or in a sentence that names that market. */
function toldAsPrice(toks: Tok[], i: number, family: 'ES' | 'NQ'): boolean {
  const tok = toks[i]!
  if (tok.value < BANDS[family][0] || tok.value > BANDS[family][1] || !priceLike(toks, i)) return false
  if (!tok.whole && Math.round(tok.value * 100) % 25 === 0) return true
  const prev = toks[i - 1]
  if (prev?.kind === 'word' && prev.sentence === tok.sentence && (PRICE_AFTER.has(prev.w) || (prev.w === 'at' && PRICE_AFTER.has(toks[i - 2]?.w ?? '')))) return true
  return toks.some((other) => other.sentence === tok.sentence && ((other.kind === 'word' && MARKET_WORDS[family].has(other.w)) || (other.kind === 'num' && MARKET_WORDS[family].has(other.suffix))))
}

/** Where the day's prices are, by market: the known trades' prices, else the numbers of the write-up that fit the market. */
export function levelOf(toks: Tok[], known: readonly number[], family: 'ES' | 'NQ' | null): Level {
  const median = (values: number[]): number => values.slice().sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]!
  const inBand = (price: number, of: 'ES' | 'NQ'): boolean => price >= BANDS[of][0] * 100 && price <= BANDS[of][1] * 100
  const written = (of: 'ES' | 'NQ'): number => toks.filter((tok, i) => priceLike(toks, i) && tok.value >= BANDS[of][0] && tok.value <= BANDS[of][1]).length
  const likelier = (): 'ES' | 'NQ' | null => (written('ES') + written('NQ') === 0 ? null : written('ES') >= written('NQ') ? 'ES' : 'NQ')
  const first = known.length > 0 ? (inBand(median([...known]), 'NQ') ? 'NQ' : inBand(median([...known]), 'ES') ? 'ES' : null) : family ?? likelier()
  /** The other market's scale, from its known trades or from prices told as such. */
  const other = (of: 'ES' | 'NQ' | null): number | null => {
    if (of === null) return null
    const traded = known.filter((price) => inBand(price, of))
    if (traded.length > 0) return median(traded)
    const told = toks.filter((_, i) => toldAsPrice(toks, i, of))
    return told.length > 0 ? hundredths(median(told.map((tok) => tok.value))) : null
  }
  const second = first === 'ES' ? 'NQ' : first === 'NQ' ? 'ES' : null
  if (known.length > 0) return { center: median(first === null ? [...known] : known.filter((price) => inBand(price, first))), other: other(second) }
  const band = first === null ? [1000, 99999] : BANDS[first]
  const all = toks.filter((tok, i) => priceLike(toks, i) && tok.value >= band[0]! && tok.value <= band[1]!)
  if (all.length === 0) return { center: null, other: other(second) }
  const exact = all.filter((tok) => !tok.whole)
  return { center: hundredths(median((exact.length >= 2 ? exact : all).map((tok) => tok.value))), other: other(second) }
}

const near = (value: Hundredths, level: Level): boolean => [level.center, level.other ?? null].some((center) => center !== null && Math.abs(value - center) <= center * 0.04)

/** The word before token `i`, in its sentence, skipping what stands between a cue and its number. */
function wordBefore(toks: Tok[], i: number, skip: Set<string>): Tok | null {
  for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return null
    if (tok.kind === 'punct') continue
    if (tok.kind === 'word' && skip.has(tok.w)) continue
    return tok
  }
  return null
}

const STRUCTURES = set('fvg|ifvg|fvgs|ob|obs|block|breaker|imbalance|void|poc|eqh|eql|bos|mss|choch|fib|ote|ce|resistance|support|supply|demand|draw|pivot|magnet|settlement')
/** Words of a trade of his in the clause of two joined prices: they are its way in and out. */
const OF_A_TRADE = set('bought|sold|entered|entry|filled|got|took|in|out|stopped|covered|closed|exit|exited|win|won|winner|loss|lost|loser|scratch|scalp|scalped|trade|green|red|made|banked|tp|runner|rode|caught')
const GOT_IN = set('short|shorted|shorting|long|longed|longing|bought|sold|entered|entry|enter|filled|in|got|took')
/** He gets in at it: a side or an entry stands before `i` in its clause. */
function gotIn(toks: Tok[], i: number): boolean {
  for (let k = i - 1; k >= 0 && toks[k]!.sentence === toks[i]!.sentence && !(toks[k]!.kind === 'punct' && /^[,;:]$/.test(toks[k]!.raw)); k--) if (toks[k]!.kind === 'word' && GOT_IN.has(toks[k]!.w)) return true
  return false
}
/** One of two numbers a range runs between: "between 6951 and 6957", "within 6902-6909", "range was 6902 to 6909". */
function betweenEdges(toks: Tok[], i: number): boolean {
  const joins = (tok: Tok | undefined): boolean => !!tok && (tok.raw === '-' || tok.raw === '–' || (tok.kind === 'word' && ['and', 'to'].includes(tok.w)))
  const first = joins(toks[i - 1]) && toks[i - 2]?.kind === 'num' ? i - 2 : i
  if (first === i && !(joins(toks[i + 1]) && toks[i + 2]?.kind === 'num')) return false
  return [1, 2, 3].some((back) => toks[first - back]?.sentence === toks[i]!.sentence && ['between', 'within', 'range', 'inside'].includes(toks[first - back]!.w))
}

/** Where the market is, opened or closed: "es at 7331 right now", "we got 7336", "closed up at 7351". */
const MARKET_AT = /(?:^| )(?:(?:es|nq|price|market|we|it|futures|globex|spoos)(?: (?:is|was|were|are|still|now|just|currently|back|up|down|right|sitting|sits|sat|hovering|trading|trades|opened|opens|open|closed|close|settled|stuck|chopping|pinned|near|around|about|got|hit|tagged|only|to|at))+|(?:opened|settled)(?: [a-z]+){0,2}|closed (?:up|down|green|red|back|the day|the session)(?: [a-z]+){0,2})$/
/** Said of the price itself: "7345 is the draw", "7331 was the low", "7331 right now". */
const IT_IS = /^(?:(?:is|was|still|as|being)(?: [a-z0-9]+){0,3} (?:draw|high|low|highs|lows|hod|lod|resistance|support|magnet|level|line|top|bottom|open|close|vwap|pdh|pdl|onh|onl|pivot|poc|liquidity|gap|fvg|ob)|right now|rn|currently)(?: |$)/
/** The market's price, with nothing of a trade of his in its clause. */
function marketsPrice(toks: Tok[], i: number): boolean {
  const { sentence } = toks[i]!
  const edge = (k: number): boolean => toks[k]?.sentence !== sentence || (toks[k]!.kind === 'punct' && /^[,;:]$/.test(toks[k]!.raw))
  let from = i
  while (!edge(from - 1)) from--
  let to = i
  while (!edge(to + 1)) to++
  for (let k = from; k <= to; k++) if (toks[k]!.kind === 'word' && ((OF_A_TRADE.has(toks[k]!.w) && toks[k]!.w !== 'got' && !['closed', 'green', 'red'].includes(toks[k]!.w)) || Object.hasOwn(STRONG_SIDE, toks[k]!.w) || toks[k]!.w === 'i')) return false
  const said = (a: number, b: number): string => toks.slice(a, b).filter((tok) => tok.kind !== 'punct').map((tok) => (tok.kind === 'word' ? tok.w : tok.raw)).join(' ')
  return MARKET_AT.test(said(from, i)) || IT_IS.test(said(i + 1, to + 1))
}
/** What two prices are the edges of when no way in stands before them: "4h gap holding 7331-7336", "gap from 7331 to 7336 still open", "7331-7336 is the box". */
const ZONES = set('gap|gaps|fvg|ifvg|fvgs|bisi|sibi|imbalance|inefficiency|void|ob|obs|block|breaker|bpr|zone|area|range|box|chop|consolidation|consolidating|support|resistance|supply|demand|value|wick|pocket|nwog|ndog|pool|cluster|shelf|holding|rejecting|respecting')
/** One of the two edges of such a zone. Not a pair a trade of his is told by: a side, a fill, a result in its clause. */
function zoneEdges(toks: Tok[], i: number): boolean {
  const joins = (tok: Tok | undefined): boolean => !!tok && (/^[-–—/]$/.test(tok.raw) || (tok.kind === 'word' && ['and', 'to', 'thru', 'through'].includes(tok.w)))
  const first = joins(toks[i - 1]) && toks[i - 2]?.kind === 'num' ? i - 2 : i
  if (first === i && !(joins(toks[i + 1]) && toks[i + 2]?.kind === 'num' && toks[i + 2]!.value >= 1000)) return false
  const { sentence } = toks[i]!
  const ends = (k: number): boolean => toks[k]?.sentence !== sentence || (toks[k]!.kind === 'punct' && /^[,;:]$/.test(toks[k]!.raw))
  let named = false
  for (let k = first - 1; !ends(k); k--) {
    if (toks[k]!.kind === 'word' && (OF_A_TRADE.has(toks[k]!.w) || toks[k]!.w in STRONG_SIDE)) return false
    named ||= ZONES.has(toks[k]!.w)
  }
  for (let k = first + 3; !ends(k); k++) {
    if (toks[k]!.kind === 'word' && (OF_A_TRADE.has(toks[k]!.w) || toks[k]!.w in STRONG_SIDE)) return false
    named ||= ZONES.has(toks[k]!.w)
  }
  return named
}
/** A price said as a level and not as a fill: "stop at 6800", "target 6816", "above 6805", "9am highs at 6812", "ran to 6810". */
/** A price with the next one right behind it: "7318 down to 7311", "7318 > 7311", "7318 out 7311". */
function startsPair(toks: Tok[], i: number): boolean {
  let j = i + 1
  while (toks[j]?.sentence === toks[i]!.sentence && j <= i + 3 && (JOINS.test(toks[j]!.raw) || (toks[j]!.kind === 'word' && ['up', 'down', 'out', 'to', 'at', 'stopped', 'covered', 'sold', 'bought', 'back'].includes(toks[j]!.w)))) j++
  return j > i + 1 && toks[j]?.sentence === toks[i]!.sentence && toks[j]!.kind === 'num' && toks[j]!.value >= 1000
}

/** "6934 entry 6940 stop 6912 target": what each of them is stands behind it, as it does behind the one before. */
function namedBehind(toks: Tok[], i: number): boolean {
  const named = (k: number, names: ReadonlySet<string>): boolean => toks[k]?.kind === 'word' && toks[k]!.sentence === toks[i]!.sentence && names.has(toks[k]!.w)
  if (!named(i + 1, SET_LEVELS)) return false
  const ahead = [2, 3].find((back) => toks[i - back]?.kind === 'num' && toks[i - back]!.value >= 1000)
  return ahead !== undefined && named(i - ahead + 1, NAMED_LEVELS) && !(toks[i - ahead - 1]?.kind === 'word' && toks[i - ahead - 1]!.sentence === toks[i]!.sentence && NAMED_LEVELS.has(toks[i - ahead - 1]!.w) && !named(i - ahead - 1, SET_LEVELS))
}
const SET_LEVELS = set('stop|sl|target|tp')
const NAMED_LEVELS = set('entry|stop|sl|target|tp')

function isLevel(toks: Tok[], i: number): boolean {
  const direct = toks[i - 1]
  if (direct && direct.kind === 'word' && direct.sentence === toks[i]!.sentence) {
    // "Out 7311, no 7320 today": what did not come.
    if (LEVEL_PREPS.has(direct.w) || direct.w === 'no') return true
    if (direct.w === 'to' || direct.w === 'for') {
      const before = toks[i - 2]
      // ("7318 down to 7311": a pair, from where he got in to where he got out.)
      if (before && before.kind === 'word' && !(direct.w === 'to' && ['up', 'down'].includes(before.w) && toks[i - 3]?.kind === 'num' && toks[i - 3]!.value >= 1000) && (direct.w === 'to' ? MOVE_TO_PREV.has(before.w) : before.w === 'looking' || before.w === 'aiming' || before.w === 'waiting')) return true
    }
  }
  // "Tp 7311.75 hit": a price he had set, and where he got out.
  if (setAndHit(toks, i)) return false
  if (namedBehind(toks, i)) return true
  // "Between 6951 and 6957", "9 trades within 6902-6909": the edges of a range.
  if (betweenEdges(toks, i) || zoneEdges(toks, i) || marketsPrice(toks, i)) return true
  const cue = wordBefore(toks, i, SKIP_TO_PRICE)
  // ("Consolidation 6918 6924": both of them are its edges.)
  if (cue?.kind === 'num' && cue.i === i - 1 && cue.value >= 1000 && toks[cue.i - 1]?.kind === 'word' && toks[cue.i - 1]!.sentence === toks[i]!.sentence && ZONES.has(toks[cue.i - 1]!.w)) return true
  if (!cue || cue.kind !== 'word') return false
  // "A short off the pdh, 7318 down to 7311": a pair behind a comma is his way in and out.
  if (toks.slice(cue.i + 1, i).some((tok) => tok.raw === ',') && startsPair(toks, i)) return false
  if (LEVEL_NOUNS.has(cue.w) || PASSED_THROUGH.has(cue.w)) return true
  // "The fvg at 6981.25 held": where it was, unless he got in there ("shorted the fvg at 6981").
  if (STRUCTURES.has(cue.w) && !gotIn(toks, cue.i)) return true
  // "How many times it tagged 7310", "then price went 7302": the market's doing.
  const subject = wordIn(toks, cue.i - 1, i)
  if ((TOUCHED.has(cue.w) || MOVED.has(cue.w)) && (['it', 'we', 'they', 'market'].includes(subject) || (subject === 'price' && MOVED.has(cue.w))) && ![1, 2, 3, 4, 5, 6].some((step) => ['there', 'covered', 'sold', 'closed', 'out'].includes(wordIn(toks, i + step, i)))) return true
  if (!LEVEL_CUES.has(cue.w)) return false
  // "bought at sl 6805", "hit my stop at 6801": the stop is where he got out.
  const verb = wordBefore(toks, cue.i, SKIP_TO_PRICE)
  // ... in one breath: "sl 7336 hit, tp 7320" says nothing of the target.
  return !(verb && verb.kind === 'word' && FILL_VERBS.has(verb.w) && !toks.slice(verb.i + 1, cue.i).some((tok) => tok.kind === 'punct' && /^[,;:.]$/.test(tok.raw)))
}

/** Words after which a trade is only thought of: "wanted to short 6890 but didnt", "should have held to 6920", "almost got stopped at 6901". */
const UNREAL = [
  'wanted to', 'meant to', 'going to', 'gonna', 'thought about', 'thinking about', 'almost', 'nearly', 'should have', "should've", 'shouldve', 'shoulda', 'could have', "could've", 'couldve', 'coulda',
  'would have', "would've", 'wouldve', 'woulda', "didn't take", 'didnt take', 'did not take', 'never took', 'missed', 'if i', 'looking to', 'planned to', 'planning to', 'plan was', 'supposed to', 'hoping to',
  'looking for', 'waiting for', 'waiting on', 'wait for', 'if', "i'll", 'i will',
  'didnt cut', "didn't cut", 'never cut', 'didnt close', "didn't close", 'didnt cover', "didn't cover", 'didnt exit', "didn't exit", 'didnt get out', "didn't get out"
].map((phrase) => phrase.split(' '))
/** "If i remember right i shorted 7330": told, not supposed (LX.SUPPOSED). */
const REMEMBERED = LX.SUPPOSED.not.split('|').flatMap((phrase) => ['if i', 'if im', "if i'm", 'if i am'].map((lead) => `${lead} ${phrase}`.split(' ')))
const UNREAL_ENDS = set('but|so|then|instead|however')
/** A phrase of the lexicon as the day reader matches it: as written, and without its apostrophe ("didnt get in"). */
const spellings = (phrases: readonly string[]): string[][] => [...new Set(phrases.flatMap((phrase) => [phrase, phrase.replace(/'/g, '')]))].map((phrase) => phrase.split(' ')).sort((a, b) => b.length - a.length)
/**
 * Words of a setup he saw and did not take (LX.LET_GO, as the entry reader reads them): "sat out the
 * london long", "passed on the short at 6890", "skipped the 9:50 short", "never got in on the short",
 * "didnt short MES at 6915.5", "my limit didnt fill on the MES short". Not when the copier or an account
 * did it ("the copier skipped the short on PA2", "PA2 skipped the short at 7412": he took it, one account
 * did not).
 */
const NOT_TAKEN = spellings([...LX.LET_GO.ahead.split('|'), ...LX.LET_GO.aheadOf.split('|')])
const COPIER = set(LX.LEG_STATUS.copier)
/** Of UNREAL, the words of a setup he saw and let go (not a wish, a plan or a regret). */
const PASSED_OVER = ['missed', "didn't take", 'didnt take', 'did not take', 'never took'].map((phrase) => phrase.split(' '))
/** Words that name who else did not take it: an account, its kind, a firm, the copier, a person ("PA2 didnt take it", "one account passed on it", "he passed on it"). */
const OTHER_TAKER = set([LX.ACCOUNT_NOUNS, ...Object.values(LX.ACCOUNT_KINDS), ...Object.values(LX.FIRM_ALIASES), LX.LEG_STATUS.copier, LX.OTHER_PEOPLE].join('|'))
/** Between who did not take it and the cue: "PA2 also skipped it" (as reader/read.ts reads it). */
const SUBJECT_BETWEEN = set('just|also|still|again|barely|only|literally|totally|completely|basically|even|kinda|prob|probably')
/**
 * "didnt take it", "passed on that one", "sat it out", "didnt pull the trigger" (LX.LET_GO_BACK), and at
 * the end of their clause "skipped", "not taken", "missed it" (LX.LET_GO.backBare): not taking what was
 * told just before. And the day reader's own bare "passed" ("saw a short at 7412, passed"), which points
 * back only at a setup seen (SEEN), never at a trade's end or result ("long 6884.50 out 6889.25 +$500,
 * passed!!", "short 7412 out 7400, eval passed").
 */
const BACK = [...spellings([...LX.LET_GO_BACK, ...LX.LET_GO.backBare.split('|')]), ['i', 'passed'], ['passed']]
  // The longest first: "didnt take that one", not "didnt take that".
  .sort((a, b) => b.length - a.length)
/** Of BACK, those that point back only when they end their clause ("MES short 6915.5, skipped": LX.LET_GO.backBare). */
const BARE = spellings(LX.LET_GO.backBare.split('|'))
/** After those, words that end what they say: "passed on it tho", "didnt take it bc of news", "skipped it out of fear" (LX.LET_GO_BACK_AFTER). */
const BACK_AFTER = [...spellings(LX.LET_GO_BACK_AFTER.split('|')), ...'but|so|then|instead|however|and'.split('|').map((word) => [word])]
/** A setup seen, that a bare "passed" can point back at; and words of a trade's end or result, that it never does. */
const SEEN = set('saw|seen|see|spotted|watched|signal|fired|setup|setups|formed|printed|gave')
const OUT_WORDS = set('out|exit|exited|covered|stopped|closed|for|profit|eval|evals|account|pa|combine|challenge|funded|min|mins|minutes|time')
/** Words of a trade he did take: what stands with them is never what he did not take (when he took it: LX.EXECUTED.by). */
const TAKEN_WORDS = set('took|taken|entered|entering|bought|sold|shorted|longed|filled|exited|covered|stopped|closed|went|jumped|hopped|reentered')
/** After "took" ("a", "my", "quick" between), no trade: "took a look", "took a quick break", "took forever" (LX.EXECUTED, as the entry reader reads them). */
const TOOK_NOT = spellings(LX.EXECUTED.tookNot.split('|'))
/** Who took it (LX.EXECUTED.by, as the entry reader reads it): he, when the clause opens with the verb or one of `him` stands before it. */
const BY = { him: set(`${LX.EXECUTED.by.him}|${LX.EXECUTED.by.him.replace(/'/g, '')}`), between: set(LX.EXECUTED.by.between), own: set(LX.EXECUTED.by.own) }
/** "missed my exit", "never took partials at 6908", "skipped the be move": the managing of a trade he was in (LX.MISSED_MANAGED). */
const MANAGED = { cues: spellings(LX.MISSED_MANAGED.cues.split('|')), owners: set(LX.MISSED_MANAGED.owners), order: set(LX.MISSED_MANAGED.order), words: spellings(LX.MISSED_MANAGED.words.split('|')), notAfter: set(LX.MISSED_MANAGED.notAfter) }
const MANAGED_NOUNS = set('move|level|price|point|area')
const PRICE_LEADS = set('at|@|of|near|around|to')
const PREPOSITIONS = set('on|in|at|by|for|to|from|of|with|@|into|off')
/** What he only watches (LX.WATCHING, as the entry reader reads it): "eyeing the MES short at 7412", "watching for a long at 7400". */
const WATCHING = { words: spellings(LX.WATCHING.words.split('|')), took: spellings(LX.WATCHING.took.split('|')), own: set(LX.WATCHING.own), manage: set(LX.WATCHING.manage) }
/** After a cue, he took it in the end; before one, it nearly happened, so it did not: "didnt pull the trigger until 6915.5", "almost passed on it". */
const TAKEN_LATER = spellings(LX.TAKEN_LATER.split('|'))
const ALMOST_BEFORE = set('almost|nearly')
/** "the MES short at 6915.5 would have worked": the setup said before a result he would have had (LX.MISSED_RESULT_BACK). */
const RESULT_BACK = spellings(LX.MISSED_RESULT_BACK.split('|'))
/** At the head of a sentence, before ":" these head what follows (with "," only those about trading by themselves): "Missed: MES short 6915.5", "no entry, MES short 6915.5". */
const HEADS = spellings(LX.MISSED.split('|'))
const HEAD_TRADING = spellings(LX.MISSED_TRADING.split('|'))
const IDEAS = spellings(LX.IDEA_HEADS.split('|'))
/** After "hit", "for" or before "hit": a trade's result ("hit tp", "tp hit", "for a loss"). */
const RESULT_WORDS = set('tp|tp1|tp2|target|stop|sl|loss|win|winner|loser|breakeven|be|scratch')
/** "short 6915.5 sl 6920 tp 6905. didnt take it tho": the level told last is what he did not take (LX.MANAGED_BACK). */
const MANAGED_BACK = { levels: set(LX.MANAGED_BACK.levels), after: spellings(LX.MANAGED_BACK.after.split('|')) }

/** Each list of phrases by the first word of its phrases, in their order: matched at every token, a list is looked up, not walked. */
const byFirst = new WeakMap<readonly string[][], Map<string, string[][]>>()
function phraseAt(toks: Tok[], i: number, phrases: readonly string[][]): number {
  const tok = toks[i]
  if (!tok || tok.kind !== 'word') return 0
  let index = byFirst.get(phrases)
  if (!index) {
    index = new Map()
    for (const phrase of phrases) index.set(phrase[0]!, [...(index.get(phrase[0]!) ?? []), phrase])
    byFirst.set(phrases, index)
  }
  return index.get(tok.w)?.find((phrase) => phrase.every((part, offset) => toks[i + offset]?.kind === 'word' && toks[i + offset]!.w === part && toks[i + offset]!.sentence === tok.sentence))?.length ?? 0
}
/** The word at `j` when it is one in the sentence of `k`; '' when not. */
const wordIn = (toks: Tok[], j: number, k: number): string => (toks[j]?.kind === 'word' && toks[j]!.sentence === toks[k]!.sentence ? toks[j]!.w : '')
const numberIn = (toks: Tok[], j: number, k: number): boolean => !!toks[j] && toks[j]!.sentence === toks[k]!.sentence && (toks[j]!.kind === 'num' || toks[j]!.kind === 'time')
/** A verb of TAKEN_WORDS that tells no trade: "took a look at the short at 6890", "took a break", "took forever". Not "took a second long". */
export function tookNoTrade(toks: Tok[], k: number): boolean {
  if (wordIn(toks, k, k) !== 'took') return false
  let j = k + 1
  if (['a', 'my', 'some', 'its'].includes(wordIn(toks, j, k))) j++
  if (j > k + 1 && ['quick', 'little', 'short'].includes(wordIn(toks, j, k))) j++
  const length = wordIn(toks, j, k) ? phraseAt(toks, j, TOOK_NOT) : 0
  const then = wordIn(toks, j + length, k)
  return length > 0 && !Object.hasOwn(STRONG_SIDE, then) && !TRADE_NOUNS.has(then)
}
/**
 * He is who did what the word at `k` says (LX.EXECUTED.by): the clause opens with it, or "i", "and", "so" stand before it, or his
 * own order or position ("my order got filled"), or it was done to his ("filled my order", "stopped me out"). "my buddy took the
 * short", "es went up into 6920", "the gap filled", "longs got stopped out" are someone else's.
 */
export function hisTaking(toks: Tok[], k: number, length = 1): boolean {
  const then = wordIn(toks, k + length, k)
  if (then === 'me' || (then === 'my' && BY.own.has(wordIn(toks, k + length + 1, k)))) return true
  for (let j = k - 1; j >= 0 && toks[j]!.sentence === toks[k]!.sentence && !breaks(toks[j]!); j--) {
    const tok = toks[j]!
    if (tok.kind === 'punct') return true
    if (tok.kind === 'num' || tok.kind === 'time') continue
    // "So i market sold 7332.5": how he got in, not what the market did.
    if (j === k - 1 && tok.w === 'market' && ['i', 'just'].includes(wordIn(toks, j - 1, k))) return true
    if (BY.him.has(tok.w)) return true
    if (BY.between.has(tok.w) || (['at', '@', 'around', 'about'].includes(tok.w) && numberIn(toks, j + 1, k))) continue
    return BY.own.has(tok.w) && wordIn(toks, j - 1, k) === 'my'
  }
  return true
}
/** A trade he took is told at `k`: a verb of TAKEN_WORDS, or "got in", "got filled", said by him. */
function taking(toks: Tok[], k: number): boolean {
  const word = wordIn(toks, k, k)
  if (TAKEN_WORDS.has(word)) return !tookNoTrade(toks, k) && hisTaking(toks, k)
  return word === 'got' && ['in', 'filled'].includes(wordIn(toks, k + 1, k)) && hisTaking(toks, k, 2)
}
/** What he does to get into a trade or out of one, whatever stands beside it. "Went", "closed" and "stopped" need a trade beside them. */
const TAKES_ONE = set('took|taken|entered|reentered|bought|sold|shorted|longed|covered|exited|filled|scalped|chased|scaled|trimmed|flattened|traded|revenged')
export function takesOne(toks: Tok[], k: number): boolean {
  const word = wordIn(toks, k, k)
  if (TAKES_ONE.has(word)) return !tookNoTrade(toks, k) && hisTaking(toks, k) && !['didnt', 'never', 'not', 'havent', 'if', 'wont', 'dont', "didn't", "haven't", "won't", "don't"].includes(wordIn(toks, k - 1, k))
  if (word === 'got') return ['in', 'filled', 'out', 'stopped', 'long', 'short'].includes(wordIn(toks, k + 1, k)) && hisTaking(toks, k, 2)
  if (word === 'in') return wordIn(toks, k + 1, k) === 'and' && wordIn(toks, k + 2, k) === 'out'
  // "2 mnq, stopped", "stopped out at 7322"; not "stopped trading at 11", "it stopped 2 ticks short".
  return word === 'stopped' && ['', 'out', 'me'].includes(wordIn(toks, k + 1, k)) && hisTaking(toks, k)
}
/** A trade's end or its result is told at `k`: "out 6913", "hit 6913", "hit tp", "tp hit", "for a loss", "+10", "+2r" (LX.TOLD_OUT). */
function toldOut(toks: Tok[], k: number): boolean {
  const tok = toks[k]!
  if (tok.kind === 'num') return tok.mark === '+' || tok.mark === '-' || tok.mark === '−' || (tok.mark === '$' && toks[k - 1]?.kind === 'punct' && /^[+\-−]$/.test(toks[k - 1]!.raw))
  const word = wordIn(toks, k, k)
  const next = wordIn(toks, k + 1, k)
  if (word === 'out' || word === 'hit') return numberIn(toks, k + 1, k) || (['at', '@'].includes(next) && numberIn(toks, k + 2, k)) || (word === 'hit' && (RESULT_WORDS.has(next) || (next === 'my' && RESULT_WORDS.has(wordIn(toks, k + 2, k)))))
  if (RESULT_WORDS.has(word) && next === 'hit') return true
  // "for a loss", "for 8 pts", "for 2r".
  if (word === 'for' && numberIn(toks, k + 1, k) && (/^(r|rr|pts?|ticks?)$/.test(toks[k + 1]!.suffix) || /^(pts?|points?|ticks?|handles?|r|rr)$/.test(wordIn(toks, k + 2, k)))) return true
  return word === 'for' && RESULT_WORDS.has(next === 'a' ? wordIn(toks, k + 2, k) : next)
}
/**
 * "missed my exit at 6900", "never took partials at 6908", "skipped the be move at 6910": the managing of a trade he was in, not a
 * setup not taken. The last token of what it manages (and the price said with it, no fill of his), or -1. Not "missed the stop
 * hunt long", "missed the add short at 7412": a setup.
 */
function managedEnd(toks: Tok[], i: number): number {
  const cue = phraseAt(toks, i, MANAGED.cues)
  if (cue === 0) return -1
  let at = i + cue
  // "my first tp", "half my size", "the 1m confirmation": an owner and an order (or a timeframe), either way round.
  for (let step = 0; step < 2; step++) {
    if (MANAGED.owners.has(wordIn(toks, at, i))) at++
    if (MANAGED.order.has(wordIn(toks, at, i)) || (toks[at]?.kind === 'num' && toks[at]!.sentence === toks[i]!.sentence && /^(m|h|min|mins|hr|hrs)$/.test(toks[at]!.suffix))) at++
  }
  const length = wordIn(toks, at, i) ? phraseAt(toks, at, MANAGED.words) : 0
  if (length === 0) return -1
  let end = at + length - 1
  if (MANAGED.notAfter.has(wordIn(toks, end + 1, i))) return -1
  for (let k = end + 1; k <= end + 2; k++) {
    const word = wordIn(toks, k, i)
    if (!word || PREPOSITIONS.has(word)) break
    if (Object.hasOwn(STRONG_SIDE, word)) return -1
  }
  if (MANAGED_NOUNS.has(wordIn(toks, end + 1, i))) end++
  if (PRICE_LEADS.has(wordIn(toks, end + 1, i)) && numberIn(toks, end + 2, i)) end += 2
  else if (numberIn(toks, end + 1, i)) end++
  return end
}
/** What he watches is his own position or its managing: "watching my short work", "eyeing 6913 for tp", "watching the short from 7412". */
function ownWatched(toks: Tok[], from: number, to: number): boolean {
  for (let k = from; k <= to; k++) {
    const word = wordIn(toks, k, from)
    if (word === 'my' && (WATCHING.own.has(wordIn(toks, k + 1, from)) || (INSTRUMENT_WORDS.has(wordIn(toks, k + 1, from)) && WATCHING.own.has(wordIn(toks, k + 2, from))))) return true
    if (Object.hasOwn(STRONG_SIDE, word) && wordIn(toks, k + 1, from) === 'from' && numberIn(toks, k + 2, from)) return true
    if (WATCHING.manage.has(word) && (wordIn(toks, k - 1, from) === 'for' || wordIn(toks, k - 2, from) === 'for' || wordIn(toks, k + 1, from) === 'on')) return true
  }
  return false
}
/** After a word he watched with (LX.WATCHING), he tells a trade he took, in his sentence or at the head of the next: "stalking the short at 7412 and got filled", "eyeing the short at 7412, im in", "saw a short at 7412. Took it." */
function tookLater(toks: Tok[], i: number): boolean {
  const sentence = toks[i]!.sentence
  for (let k = i + 1; k < toks.length && (toks[k]!.sentence === sentence || (toks[k]!.sentence === sentence + 1 && headOf(toks, k))); k++) {
    if (taking(toks, k)) return true
    const length = phraseAt(toks, k, WATCHING.took)
    if (length > 0 && (/^i'?m$/.test(wordIn(toks, k, k)) || hisTaking(toks, k, length))) return true
  }
  return false
}
/** From `j` to the end of its clause, he says he took it in the end: "didnt pull the trigger until 6915.5", "... right away". */
function laterTaken(toks: Tok[], j: number): boolean {
  for (let k = j; k < toks.length && toks[k]!.sentence === toks[j - 1]!.sentence && !breaks(toks[k]!); k++) if (phraseAt(toks, k, TAKEN_LATER) > 0) return true
  return false
}
/** Token `k` is in the first clause of its sentence. */
function headOf(toks: Tok[], k: number): boolean {
  for (let j = k - 1; j >= 0 && toks[j]!.sentence === toks[k]!.sentence; j--) if (breaks(toks[j]!)) return false
  return true
}
const breaks = (tok: Tok): boolean => (tok.kind === 'punct' && (tok.raw === ',' || tok.raw === ';')) || (tok.kind === 'word' && UNREAL_ENDS.has(tok.w))
/** "passed on the first and took the second": "and" ("and i") before a verb of a trade he took. */
const andTaken = (toks: Tok[], j: number): boolean => {
  const at = toks[j]!
  if (at.kind !== 'word' || at.w !== 'and') return false
  const next = toks[j + 1]?.kind === 'word' && toks[j + 1]!.w === 'i' ? toks[j + 2] : toks[j + 1]
  return !!next && next.kind === 'word' && next.sentence === at.sentence && TAKEN_WORDS.has(next.w)
}
/** "watching the 5m and short from 7412": "and" or "then" before a side ("in short") and its number, no longer what he watched. */
const andSide = (toks: Tok[], j: number): boolean => {
  if (!['and', 'then'].includes(wordIn(toks, j, j))) return false
  const at = wordIn(toks, j + 1, j) === 'in' ? j + 2 : j + 1
  return Object.hasOwn(STRONG_SIDE, wordIn(toks, at, j)) && [1, 2, 3].some((step) => numberIn(toks, at + step, j))
}
/**
 * Someone else is who did not take it: the word right before `i` in its clause (numbers and "just", "also" passed) is an account,
 * its kind, a firm, the copier or a person ("PA2 didnt take it", "eval 2 didnt take it", "my second account didnt take it"),
 * never a place he names before "i" ("on my eval i passed on the short").
 */
const otherSubject = (toks: Tok[], i: number): boolean => {
  for (let k = i - 1; k >= 0 && toks[k]!.sentence === toks[i]!.sentence && !breaks(toks[k]!); k--) {
    const tok = toks[k]!
    if (tok.kind === 'num' || (tok.kind === 'word' && SUBJECT_BETWEEN.has(tok.w))) continue
    if (tok.kind !== 'word' || !OTHER_TAKER.has(tok.w)) return false
    // "saw the short at 6915.5 on eval didnt take it": where he saw it, not who did not take it.
    let lead = k - 1
    while (['my', 'the', 'a'].includes(wordIn(toks, lead, k))) lead--
    return !['on', 'in', 'for', 'with'].includes(wordIn(toks, lead, k))
  }
  return false
}

/** The tokens of the clause before `i` in its sentence, back to a comma, "but", "then" or the sentence's start. */
function clauseBefore(toks: Tok[], i: number): number[] {
  const out: number[] = []
  for (let k = i - 1; k >= 0 && toks[k]!.sentence === toks[i]!.sentence && !breaks(toks[k]!); k--) out.push(k)
  return out
}

/**
 * What "didnt take it" (`n` words at `i`) points back at: the words before it in its clause ("saw a long at 7390 and passed on
 * it"), and the clause before when those hold no fact ("saw a short at 6890 but passed on it", "the judas at 9:35, didnt take
 * it"). With nothing of its own before it in its sentence, the sentence before ("MES short 6915.5. I didnt take it.", "Saw MES
 * short 6915.5, stop 6920. Scared, passed on that one."), from its end back to a trade he took, its end or its result ("Short MES
 * 6915.50 out 6913, then saw a long at 6908. Didnt take it.": only the long); not when "again" follows ("MES short 6915.5 out 6913.
 * Didnt take it again.": he took it once). Never words that tell a trade he took, its end or its result ("out 6913", "hit tp",
 * "+$40"), never when the copier or an account is who did not take it ("PA2 didnt take it"), and never a stop or a target told
 * before, when that is what it was ("short 6915.5 sl 6920 tp 6905. didnt take it tho", "tp at 6905, missed": a trade he managed).
 */
function toldBefore(toks: Tok[], i: number, n: number, facts: ReadonlySet<number>, far = true): number[] {
  if (otherSubject(toks, i)) return []
  let head = i
  while (head > 0 && toks[head - 1]!.sentence === toks[i]!.sentence) head--
  const nothing = toks.slice(head, i).every((tok, k) => tok.kind === 'punct' || (tok.kind === 'word' && !facts.has(head + k) && !TAKEN_WORDS.has(tok.w) && !INSTRUMENT_WORDS.has(tok.w) && !TRADE_NOUNS.has(tok.w) && !Object.hasOwn(STRONG_SIDE, tok.w)))
  let at = head > 0 && nothing && wordIn(toks, i + n, i) !== 'again' ? head - 1 : i
  // "MES short 6915.5... didnt take it": a run of marks ends one sentence.
  while (at < i && at > 0 && toks[at]!.kind === 'punct' && toks[at - 1]!.kind === 'punct') at--
  const stops = (k: number): boolean => taking(toks, k) || toldOut(toks, k) || (toks[k]!.kind === 'word' && COPIER.has(toks[k]!.w))
  const manages = (told: readonly number[]): boolean => told.some((k) => toks[k]!.kind === 'word' && WATCHING.manage.has(toks[k]!.w))
  if (at !== i) {
    // The sentence before, clause by clause from its end, up to a trade he took, its end or its result.
    const last = [at, ...clauseBefore(toks, at)]
    if (last.some((k) => MANAGED_BACK.levels.has(wordIn(toks, k, k))) && toks.slice(i + n).some((tok, k) => tok.sentence === toks[i]!.sentence && phraseAt(toks, i + n + k, MANAGED_BACK.after) > 0)) return []
    const told: number[] = []
    for (let end = at; ; ) {
      const clause = [end, ...clauseBefore(toks, end)]
      if (clause.some(stops)) break
      told.push(...clause)
      const start = clause[clause.length - 1]!
      if (!(start > 0 && toks[start - 1]!.sentence === toks[at]!.sentence)) break
      end = start - 1
    }
    return told
  }
  let told = clauseBefore(toks, i)
  // The clause before when those hold no fact; when the cue stands alone in its clause, the one before that too ("saw the MES
  // short at 6915.5 but it took too long, passed on it").
  const steps = far && told.every((k) => toks[k]!.kind === 'punct') ? 2 : 1
  for (let step = 0; step < steps && !told.some((k) => facts.has(k)); step++) {
    const start = told.length > 0 ? told[told.length - 1]! : i
    // The comma or "but" that ends the clause before.
    if (!(start > 0 && toks[start - 1]!.sentence === toks[i]!.sentence)) break
    told = [...told, start - 1, ...clauseBefore(toks, start - 1)]
  }
  if (manages(told) && phraseAt(toks, i, BARE) === n) return []
  return told.some(stops) ? [] : told
}

/**
 * The tokens that stand in words of a trade not taken: from the trigger to the next comma, "but"
 * or sentence end (or, for a setup let go, an "and" before a trade he took: "skipped the first and
 * shorted the second at 7412"), and what a "didnt take it" points back at. What he only watched, to
 * the end of its clause; the setup a result he would have had is said of ("the MES short at 6915.5
 * would have worked"); and of a trade he managed, only what was managed ("missed my exit at 6900").
 */
function unrealOf(toks: Tok[], facts: readonly Fact[], letGone?: LetGo[]): Set<number> {
  const unreal = new Set<number>()
  /** The words of one setup let go: its cue, and the tokens it reads. */
  const gone = (at: number, length: number, told: readonly number[]): void => {
    if (letGone && told.length > 0) letGone.push({ at, length, toks: [...told].sort((a, b) => a - b) })
  }
  const factToks = new Set(facts.map((fact) => fact.tok))
  const letGo = (k: number): number => phraseAt(toks, k, NOT_TAKEN) || phraseAt(toks, k, PASSED_OVER) || phraseAt(toks, k, BACK)
  // The sentences with a cue of a setup let go: what he watched there is read with it ("saw a short at 6890 but passed on it").
  const cued = new Set(toks.filter((tok, k) => tok.kind === 'word' && letGo(k) > 0).map((tok) => tok.sentence))
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    if (tok.kind !== 'word') continue
    // "almost passed on the short at 6915.5", "nearly didnt take it": he took it. "didnt pull the trigger until 6915.5": he did, later.
    if (ALMOST_BEFORE.has(tok.w) && letGo(i + 1) > 0) {
      i += letGo(i + 1)
      continue
    }
    // "Wish i never took it": he did.
    if ((tok.w === 'wish' || tok.w === 'wished') && wordIn(toks, i + 1, i) === 'i' && letGo(i + 2) > 0) {
      i += 1 + letGo(i + 2)
      continue
    }
    const cue = letGo(i)
    if (cue > 0 && laterTaken(toks, i + cue)) {
      i += cue - 1
      continue
    }
    // "Missed: MES short 6915.5", "Not taken: ...", "no entry, MES short 6915.5": a cue that heads its sentence, up to a trade he took.
    const head = firstWordOfSentence(toks, i) ? cue || phraseAt(toks, i, HEADS) : 0
    const headEnd = toks[i + head]
    // "idea: short MES at 6915.5", "potential MES short at 6915.5": a plan (LX.IDEA_HEADS), as the entry reader reads it.
    const idea = firstWordOfSentence(toks, i) ? phraseAt(toks, i, IDEAS) : 0
    const then = toks[i + idea]
    if (idea > 0 && then && then.sentence === tok.sentence && ((then.kind === 'punct' && then.raw === ':') || Object.hasOwn(STRONG_SIDE, then.w) || INSTRUMENT_WORDS.has(then.w))) {
      let j = i + idea
      for (; j < toks.length && toks[j]!.sentence === tok.sentence; j++) unreal.add(j)
      i = j - 1
      continue
    }
    if (head > 0 && headEnd?.kind === 'punct' && headEnd.sentence === tok.sentence && (headEnd.raw === ':' || (headEnd.raw === ',' && phraseAt(toks, i, HEAD_TRADING) === head))) {
      let j = i + head
      const told: number[] = []
      for (; j < toks.length && toks[j]!.sentence === tok.sentence && !taking(toks, j); j++) {
        unreal.add(j)
        told.push(j)
      }
      gone(i, head, told)
      i = j - 1
      continue
    }
    const back = phraseAt(toks, i, BACK)
    const after = toks[i + back]
    const ends = !after || after.sentence !== tok.sentence || after.kind === 'punct' || (after.kind === 'word' && phraseAt(toks, i + back, BACK_AFTER) > 0)
    // A bare "passed" ("i passed") points back only at a setup seen, never at a trade's end, its result, an account or a time.
    const bare = back > 0 && back <= 2 && toks[i + back - 1]!.w === 'passed'
    const told = back > 0 && ends ? toldBefore(toks, i, back, factToks, !bare) : []
    // "for" ends a trade only before its result ("for +500", "for a loss"), not "for the retest".
    const out = (k: number): boolean => toks[k]!.kind === 'word' && OUT_WORDS.has(toks[k]!.w) && (toks[k]!.w !== 'for' || toldOut(toks, k) || (!['looking', 'aiming', 'waiting', 'watching'].includes(wordIn(toks, k - 1, k)) && (numberIn(toks, k + 1, k) || ['+', '-', '−'].includes(toks[k + 1]?.raw ?? ''))))
    if (!bare || (told.some((k) => toks[k]!.kind === 'word' && SEEN.has(toks[k]!.w)) && !told.some(out))) {
      for (const k of told) unreal.add(k)
      if (back > 0) gone(i, back, told)
    }
    // "missed my exit at 6900 on the short at 7412": the trade he was in, managed; only what was managed is no fill of his.
    const managed = managedEnd(toks, i)
    if (managed >= 0) {
      for (let k = i; k <= managed; k++) unreal.add(k)
      i = managed
      continue
    }
    // "the MES short at 6915.5 would have worked": the setup before a result he would have had, in its clause, unless he took it.
    if (phraseAt(toks, i, RESULT_BACK) > 0) {
      const before = clauseBefore(toks, i)
      if (!before.some((k) => taking(toks, k) || toldOut(toks, k))) for (const k of before) unreal.add(k)
    }
    // "eyeing the MES short at 7412": watched, not taken (to the end of its clause, or an "and" before a side and its number),
    // unless he took it, or it is his own, or a cue in its sentence reads it.
    const watch = phraseAt(toks, i, WATCHING.words)
    let end = i
    if (watch > 0) while (toks[end + 1] && toks[end + 1]!.sentence === tok.sentence && !breaks(toks[end + 1]!)) end++
    const watched = watch > 0 && phraseAt(toks, i, UNREAL) === 0 && !cued.has(tok.sentence) && !ownWatched(toks, i + watch, end) && !tookLater(toks, i)
    const unrealLength = phraseAt(toks, i, REMEMBERED) > 0 ? 0 : phraseAt(toks, i, UNREAL) || (watched ? watch : 0)
    const length = unrealLength || (clauseBefore(toks, i).some((k) => COPIER.has(toks[k]!.w)) || otherSubject(toks, i) ? 0 : phraseAt(toks, i, NOT_TAKEN))
    if (length === 0) continue
    // Only a setup let go ends at "and took ..."; a wish or a regret runs on ("should have shorted 7412 and covered 7390").
    const letGoHere = unrealLength === 0 || phraseAt(toks, i, PASSED_OVER) > 0
    // "never shorted MES at 6915.5": the side in the cue itself is the one not taken.
    for (let k = i; k < i + length; k++) if (Object.hasOwn(STRONG_SIDE, toks[k]!.w)) unreal.add(k)
    let j = i + length
    for (; j < toks.length; j++) {
      const other = toks[j]!
      if (other.sentence !== tok.sentence || breaks(other) || (letGoHere && andTaken(toks, j)) || (watched && andSide(toks, j))) break
      unreal.add(j)
    }
    if (letGoHere) gone(i, length, toks.slice(i, j).map((other) => other.i))
    i = j - 1
  }
  return unreal
}

/** One setup let go, by the words both readers know (LX.LET_GO): where its cue stands, and the tokens it reads. */
export interface LetGo {
  at: number
  length: number
  toks: number[]
}
/** Every setup let go by those words, in text order (reading/pass.ts, which reads the other ways he says it too). */
export function letGoIn(toks: Tok[], facts: readonly Fact[]): LetGo[] {
  const out: LetGo[] = []
  unrealOf(toks, facts, out)
  return out
}

/** Every fact of the write-up, in text order. */
export function factsOf(toks: Tok[], level: Level): Fact[] {
  const all = allFacts(toks, level)
  const unreal = unrealOf(toks, all)
  // What the market did is none of his (moves.ts).
  const moves = movesIn(toks)
  const levels = levelList(toks)
  const there = [...thereIn(toks)].map(([tok, of]): Fact => ({ kind: 'price', tok, value: hundredths(toks[of]!.value), level: false })).filter((fact) => fact.kind === 'price' && near(fact.value, level))
  // What he only thought of doing is no fill, no side and no time of a trade.
  const his = [...all, ...there].filter((fact) => !unreal.has(fact.tok) && moves.get(fact.tok) !== 'gone' && !(fact.kind === 'time' && ofARule(toks, fact.tok))).map((fact) => (fact.kind === 'price' && (moves.has(fact.tok) || levels.has(fact.tok)) ? { ...fact, level: true } : fact))
  return settle(toks, his.sort((a, b) => a.tok - b.tok))
}

/** "No clicks til 8:45", "nothing before 9", "done after 11": a rule of his about the clock, and no time of a trade. */
function ofARule(toks: Tok[], i: number): boolean {
  if (!['til', 'till', 'until', 'before', 'after', 'past'].includes(wordIn(toks, i - 1, i))) return false
  for (let j = i - 2; j >= 0 && j >= i - 7 && toks[j]!.sentence === toks[i]!.sentence && !(toks[j]!.kind === 'punct' && /^[,;:]$/.test(toks[j]!.raw)); j--) if (['no', 'nothing', 'never', 'dont', 'not', 'zero'].includes(wordIn(toks, j, i).replace(/'/g, ''))) return true
  return false
}

const SETUPS = set('setups|signals|trades|entries|opportunities|chances|ideas|scalps')
/** "6 setups, took 2, passed on 4": how many of them he took, no size. */
function countsTrades(toks: Tok[], i: number): boolean {
  const next = toks[i + 1]
  if (next && next.sentence === toks[i]!.sentence && next.kind !== 'punct' && !['and', 'but', 'of'].includes(next.w)) return false
  return toks.some((tok, k) => tok.kind === 'num' && k !== i && tok.sentence === toks[i]!.sentence && tok.whole && tok.value <= 60 && (SETUPS.has(wordIn(toks, k + 1, i)) || ['passed', 'skipped', 'missed'].includes(wordIn(toks, k - 1, i)) || (wordIn(toks, k - 1, i) === 'on' && wordIn(toks, k - 2, i) === 'passed')))
}

const LEAD_PUNCT = /^[.,;:)!?\-–]$/
const LEAD_WORDS = set('then|and|also|next|plus|so|again|now|later|first')
/** "846 short 6930", "then 950 long off the lows": a clock with no colon at the head of a clause, straight before the side. */
function leadsTrade(toks: Tok[], i: number): boolean {
  const tok = toks[i]!
  const next = toks[i + 1]
  const prev = toks[i - 1]
  if (!next || next.sentence !== tok.sentence || next.kind !== 'word') return false
  const head = !prev || prev.sentence !== tok.sentence || tok.lineFirst || (prev.kind === 'punct' && LEAD_PUNCT.test(prev.raw)) || (prev.kind === 'word' && LEAD_WORDS.has(prev.w))
  if (!head) return false
  const then = toks[i + 2]
  const letter = (next.w === 's' || next.w === 'l') && then?.kind === 'num' && then.value >= 1000
  return letter || (Object.hasOwn(STRONG_SIDE, next.w) && !NOT_DIR_NEXT.has(then?.sentence === tok.sentence && then.kind === 'word' ? then.w : ''))
}

/** Every number and word of a trade, whatever is said of it: of his own, only wished for, or let go. */
export function allFacts(toks: Tok[], level: Level): Fact[] {
  const facts: Fact[] = []
  const taken = new Set<number>()
  const same = (a: Tok | undefined, b: Tok): a is Tok => !!a && a.sentence === b.sentence
  const lifeBefore = (i: number): boolean => [1, 2, 3].some((back) => same(toks[i - back], toks[i]!) && LIFE_PREV.has(toks[i - back]!.w)) || (toks[i - 1]?.w === 'at' && [2, 3, 4, 5].some((back) => same(toks[i - back], toks[i]!) && WRITING.has(toks[i - back]!.w)))
  toks.forEach((tok, i) => {
    const next = toks[i + 1]
    const prev = toks[i - 1]
    const nextWord = same(next, tok) && next.kind === 'word' ? next.w : ''
    const prevWord = same(prev, tok) && prev.kind === 'word' ? prev.w : ''
    if (tok.kind === 'time') {
      taken.add(i)
      // "9:30 open", "10:00 candle", "woke up at 6:30": no time of a trade.
      if (!CLOCK_NOUNS.has(nextWord) && !lifeBefore(i)) facts.push({ kind: 'time', tok: i, min: tok.min, fixed: tok.fixed })
      return
    }
    if (tok.kind === 'num') {
      const value = tok.value
      // "9am", "930am", "9 am".
      const half = tok.suffix === 'am' || tok.suffix === 'pm' ? tok.suffix : !tok.suffix && (nextWord === 'am' || nextWord === 'pm') && tok.whole && value <= 1259 ? nextWord : ''
      if (half && !tok.mark) {
        taken.add(i)
        const packed = tok.whole ? (value >= 100 ? [Math.floor(value / 100), value % 100] : [value, 0]) : [Math.floor(value), Math.round((value % 1) * 100)]
        const [h, m] = packed as [number, number]
        const after = toks[i + (tok.suffix ? 1 : 2)]
        const afterWord = same(after, tok) && after.kind === 'word' ? after.w : ''
        if (h >= 1 && h <= 12 && m <= 59 && !CLOCK_NOUNS.has(afterWord) && !lifeBefore(i)) facts.push({ kind: 'time', tok: i, min: ((h % 12) + (half === 'pm' ? 12 : 0)) * 60 + m, fixed: true })
        return
      }
      if (/^(st|nd|rd|th)$/.test(tok.suffix) || tok.mark === '#') return
      // "4/5 setup", "trimmed 2/3", "on 11/24/2026": a rating, a share or a day.
      const slashed = [i - 1, i + 1].some((at) => toks[at]?.raw === '/' && [at - 1, at + 1].every((side) => toks[side]?.kind === 'num' && toks[side]!.whole) && Math.min(toks[at - 1]!.value, toks[at + 1]!.value) < 100)
      if (slashed) {
        taken.add(i)
        return
      }
      if (tok.suffix && QTY_SUFFIX.has(tok.suffix) && tok.whole && value >= 1 && value <= 500 && !tok.mark) {
        taken.add(i)
        facts.push({ kind: 'size', tok: i, value })
        return
      }
      if (tok.suffix || tok.mark) return
      if (priceLike(toks, i) && near(hundredths(value), level)) {
        taken.add(i)
        facts.push({ kind: 'price', tok: i, value: hundredths(value), level: isLevel(toks, i) })
        return
      }
      // "2 minutes later", "a minute later".
      if (tok.whole && DURATION_NEXT.has(nextWord)) {
        const after = toks[i + 2]
        if (same(after, tok) && LATER.has(after.w)) facts.push({ kind: 'later', tok: i, minutes: value })
        return
      }
      // "912 S 7322": his letter for the side, no seconds.
      if ((UNIT_NEXT.has(nextWord) && !leadsTrade(toks, i)) || UNIT_SUFFIX.has(tok.suffix)) return
      // "8 contracts", "8 micros", "sold 10 at", "long 8 at".
      if (tok.whole && value >= 1 && value <= 500) {
        if (same(next, tok) && next.kind === 'word' && (isContractNoun(next.w) || INSTRUMENT_WORDS.has(next.w))) {
          facts.push({ kind: 'size', tok: i, value })
          return
        }
        if (value <= 99 && SIZE_PREV.has(prevWord) && !CLOCK_NOUNS.has(nextWord) && !countsTrades(toks, i)) {
          facts.push({ kind: 'size', tok: i, value })
          return
        }
      }
      // "at 930", "around 1002": a time written without its colon, when the word before says so.
      if (tok.whole && value >= 100 && value <= 2359 && value % 100 <= 59 && ((TIME_PREV.has(prevWord) && !CLOCK_NOUNS.has(nextWord)) || leadsTrade(toks, i) || namedByTime(toks, i)) && !lifeBefore(i)) {
        const h = Math.floor(value / 100)
        facts.push({ kind: 'time', tok: i, min: h * 60 + (value % 100), fixed: h >= 13 || h === 0 })
      }
      return
    }
    if (tok.kind !== 'word') return
    // "8:41 s 6951.25 > 6944", "L 6946.50": a letter for the side, only straight before a price. "Took the L" is a loss.
    if ((tok.w === 's' || tok.w === 'l') && same(next, tok) && next.kind === 'num' && priceLike(toks, next.i) && near(hundredths(next.value), level) && !['the', 'an', 'a', 'took', 'another'].includes(prevWord) && (i === 0 || toks[i - 1]!.to < tok.from)) {
      facts.push({ kind: 'side', tok: i, value: tok.w === 's' ? 'short' : 'long', strong: true })
      return
    }
    const strong = STRONG_SIDE[tok.w]
    if (strong && !NOT_DIR_NEXT.has(nextWord) && !NOT_DIR_PREV.has(prevWord)) {
      facts.push({ kind: 'side', tok: i, value: strong, strong: true })
      return
    }
    const weak = WEAK_SIDE[tok.w]
    if (weak) {
      facts.push({ kind: 'side', tok: i, value: weak, strong: false })
      return
    }
    // "eight contracts", "two micros".
    if (NUMBER_WORDS[tok.w] !== undefined && tok.w !== 'one' && same(next, tok) && next.kind === 'word' && (isContractNoun(next.w) || INSTRUMENT_WORDS.has(next.w))) {
      facts.push({ kind: 'size', tok: i, value: NUMBER_WORDS[tok.w]! })
      return
    }
    // "a minute later", "same minute", "same time". Not "same time as yesterday".
    if (tok.w === 'time' && prevWord === 'same' && !['as', 'tomorrow', 'next', 'every', 'frame'].includes(nextWord) && wordIn(toks, i - 2, i) !== 'the') {
      facts.push({ kind: 'later', tok: i, minutes: 0 })
      return
    }
    if ((tok.w === 'minute' || tok.w === 'min') && (prevWord === 'same' || (prevWord === 'a' && LATER.has(nextWord)))) {
      facts.push({ kind: 'later', tok: i, minutes: prevWord === 'same' ? 0 : 1 })
      return
    }
    const ordinal = ordinalAt(toks, i)
    if (ordinal !== null) facts.push({ kind: 'ordinal', tok: i, value: ordinal })
  })
  // "2nd trade", "#3", "trade 2", "1." at the start of a line or a sentence.
  toks.forEach((tok, i) => {
    if (tok.kind !== 'num' || taken.has(i) || !tok.whole || tok.value < 1 || tok.value > 30) return
    const next = toks[i + 1]
    const prev = toks[i - 1]
    const nextIsNoun = !!next && next.kind === 'word' && TRADE_NOUNS.has(next.w) && next.sentence === tok.sentence
    if (/^(st|nd|rd|th)$/.test(tok.suffix) && (nextIsNoun || inSeries(toks, i, tok.value))) facts.push({ kind: 'ordinal', tok: i, value: tok.value })
    else if (tok.mark === '#' && !tok.suffix) facts.push({ kind: 'ordinal', tok: i, value: tok.value })
    else if (!tok.suffix && !tok.mark && prev && prev.kind === 'word' && (prev.w === 'trade' || prev.w === 'scalp') && prev.sentence === tok.sentence && !(next && next.kind === 'word' && UNIT_NEXT.has(next.w))) facts.push({ kind: 'ordinal', tok: prev.i, value: tok.value })
    // "t2 short 2 at ...", "T3:" at the head of a sentence or a line.
    else if (!tok.suffix && !tok.mark && prev && prev.kind === 'word' && prev.w === 't' && prev.to === tok.from && (prev.sentenceFirst || prev.lineFirst) && tok.value <= 30) facts.push({ kind: 'ordinal', tok: prev.i, value: tok.value })
    else if (!tok.suffix && !tok.mark && tok.value <= 20 && (tok.sentenceFirst || tok.lineFirst) && next && next.kind === 'punct' && /^[.):]$/.test(next.raw) && next.from === tok.to) {
      const after = toks[i + 2]
      if (after && after.from > next.to) facts.push({ kind: 'ordinal', tok: i, value: tok.value })
    }
  })
  return facts.sort((a, b) => a.tok - b.tok)
}

const SERIES_NEXT = set('was|is|were|i|same|again|another|got|went|took|ended|just|also|long|short|longed|shorted|bought|sold|in|out|stopped|won|lost|worked')
/** How a word or a number names a place: "second", "2nd". */
const placeOf = (tok: Tok): number | null => (tok.kind === 'word' ? ORDINAL_WORDS[tok.w] ?? null : tok.kind === 'num' && tok.whole && /^(?:st|nd|rd|th)$/.test(tok.suffix) ? tok.value : null)
/** "1st a short from the sweep. 2nd the same, higher. third i left alone": counted through, each at the head of its words. */
function inSeries(toks: Tok[], i: number, value: number): boolean {
  const heads = (k: number): boolean => {
    const tok = toks[k]!
    const lead = toks[k - 1]
    const next = toks[k + 1]
    const opens = tok.sentenceFirst || tok.lineFirst || lead?.kind === 'punct' || (!!lead && ['the', 'my', 'and', 'then'].includes(lead.w) && (lead.sentenceFirst || lead.lineFirst || toks[k - 2]?.kind === 'punct'))
    return opens && !!next && next.sentence === tok.sentence && (next.kind === 'punct' ? /^[:,\-–]$/.test(next.raw) : next.kind === 'num' ? next.value >= 1000 : next.kind === 'word' && SERIES_NEXT.has(next.w))
  }
  return heads(i) && toks.some((tok, k) => k !== i && placeOf(tok) === (value === 1 ? 2 : value - 1) && (value === 1 ? k > i : k < i) && (heads(k) || TRADE_NOUNS.has(toks[k + 1]?.w ?? '')))
}

const OF_THE_LEVEL = set('tap|touch|test|sweep|push|attempt|try|visit|rejection|wick|leg')
/** "first trade", "the second one", "third was", "trade two", "last trade" is not counted: only a number names a trade. */
function ordinalAt(toks: Tok[], i: number): number | null {
  const tok = toks[i]!
  const next = toks[i + 1]
  const prev = toks[i - 1]
  const nextWord = next && next.sentence === tok.sentence && next.kind === 'word' ? next.w : ''
  const value = ORDINAL_WORDS[tok.w]
  if (value !== undefined) {
    if (ORDINAL_NOT_NEXT.has(nextWord)) return null
    if (prev && prev.kind === 'word' && prev.sentence === tok.sentence && (prev.w === 'at' || prev.w === 'a' || prev.w === 'for')) return null
    if (TRADE_NOUNS.has(nextWord)) return value
    // "First 7319 short great, second 7319 short dumb".
    if (next?.kind === 'num' && next.sentence === tok.sentence && next.value >= 1000 && /^(?:long|short)$/.test(wordIn(toks, i + 2, i))) return value
    // "First one 7304 to 7311, second 7319 to 7312": the next one by its number, at the head of its words.
    if (value >= 2 && next?.kind === 'num' && next.sentence === tok.sentence && next.value >= 1000 && (tok.sentenceFirst || tok.lineFirst || prev?.kind === 'punct' || ['and', 'then', 'the'].includes(prev?.w ?? '')) && toks.slice(0, i).some((other, k) => ORDINAL_WORDS[other.w] === value - 1 && (TRADE_NOUNS.has(toks[k + 1]!.w) || (toks[k + 1]!.kind === 'num' && toks[k + 1]!.value >= 1000)))) return value
    // "Froze on the first tap, got short on the second": the second tap, not a second trade.
    for (let j = i - 1; j > 0 && toks[j]!.sentence === tok.sentence; j--) if (OF_THE_LEVEL.has(toks[j]!.w) && ORDINAL_WORDS[toks[j - 1]!.w] !== undefined) return null
    // "Lost it all on the second, ...", "loved the first but ...": pointed at, with nothing after it that it could be of.
    const lead = toks[i - 2]
    const ends = !next || next.sentence !== tok.sentence || (next.kind === 'punct' && /^[,.;()!?]$/.test(next.raw)) || ['but', 'and', 'cuz', 'bc', 'because', 'so', 'tho', 'though'].includes(nextWord)
    if (ends && prev && prev.kind === 'word' && prev.w === 'the' && prev.sentence === tok.sentence && lead?.kind === 'word' && ['on', 'after', 'before', 'took', 'loved', 'hated'].includes(lead.w)) return value
    // "Second, i waited": only at the head of a sentence, before "was", "i" or a mark.
    const opens = tok.sentenceFirst || tok.lineFirst || (!!prev && prev.kind === 'word' && (prev.w === 'the' || prev.w === 'my' || prev.w === 'that') && (prev.sentenceFirst || prev.lineFirst))
    if (inSeries(toks, i, value)) return value
    if (opens && (nextWord === 'was' || nextWord === 'is' || nextWord === 'i' || (next && next.kind === 'punct' && /^[:,\-–]$/.test(next.raw)))) return value
    return null
  }
  if ((tok.w === 'trade' || tok.w === 'scalp') && NUMBER_WORDS[nextWord] !== undefined) {
    const after = toks[i + 2]
    // "trade one", never "trade one more time".
    if (!after || after.kind !== 'word' || after.sentence !== tok.sentence || after.w !== 'more') return NUMBER_WORDS[nextWord]!
  }
  return null
}

// ---------------------------------------------------------------- clauses

const CONNECTIVES = set('and|so|but|i|then|also|well|ok|okay|we')
const THEN_NOT_PREV = set('since|back|by|until|till|til|from|before|than|if|and then')
const MARKET_SUBJECTS = set('it|price|market|we|they|that|nq|es|mnq|mes|the|candle')
const THEN_NOT_NEXT = set('reversal|continuation|expansion|retracement|rejection|reaction|came|ran|dropped|dumped|pumped|ripped|rallied|sold off|reversed')
const AGAIN_HEADS = set('entered|enter|shorted|longed|bought|sold|went|short|long|shorts|longs|in|tried|took|reentered|entering|going|got')
const ANOTHER_NEXT = set('trade|short|long|one|scalp|entry|attempt|position|try|shorts|longs|go|loss|loser|win|winner')
const REENTRY = set('reentered|reentry|reenter|reentering')
const RE_NEXT = set('entered|enter|entry|entering')
const NEXT_NOUNS = set('trade|one|scalp|entry|position|attempt|was|i')
const ON_THAT_NEXT = set('i|my|note|same')

/** "The last one" at the head of its sentence, with a side or a price of his told in it: a trade of its own. Not "last one was at the 5m fvg, 6931". */
function lastTold(toks: Tok[], i: number): boolean {
  for (let k = i - 1; k >= 0 && toks[k]!.sentence === toks[i]!.sentence; k--) if (toks[k]!.kind !== 'punct' && !CONNECTIVES.has(toks[k]!.w) && !['the', 'that', 'my'].includes(toks[k]!.w)) return false
  return toks.some((tok) => tok.sentence === toks[i]!.sentence && tok.i > i && (Object.hasOwn(STRONG_SIDE, tok.w) || (tok.kind === 'num' && tok.value >= 1000 && !STRUCTURES.has(toks[tok.i - (/^(?:at|@)$/.test(toks[tok.i - 1]!.raw.toLowerCase()) ? 2 : 1)]?.w ?? ''))))
}

const SAME_NEXT = set('idea|thing|trade|setup|spot|play|level|side|entry|one')
const NAMES_ONE = set('a|an|the|another|one|my|that|this')
/** After "and" or "then": a word for one, up to three words on it, its side, and right behind it where or when it was. */
function andAnother(toks: Tok[], i: number): boolean {
  const tok = toks[i]!
  const same = (k: number): boolean => toks[k]?.sentence === tok.sentence
  let j = i + 1
  while (same(j) && toks[j]!.kind === 'word' && ['then', 'also', 'i', 'and', 'had', 'took', 'got', 'did', 'was'].includes(toks[j]!.w)) j++
  if (!same(j) || toks[j]!.kind !== 'word' || !NAMES_ONE.has(toks[j]!.w)) return false
  let timed = false
  for (let k = j + 1; k <= j + 6 && same(k); k++) {
    const one = toks[k]!
    if (one.kind === 'time' || (one.kind === 'num' && one.whole && one.value >= 700 && one.value <= 1600 && !one.mark)) timed = true
    else if (one.kind === 'punct' ? one.raw !== ',' : one.kind !== 'word') return false
    else if (/^(?:long|short)$/.test(one.w)) return timed || [1, 2, 3].some((step) => same(k + step) && toks[k + step]!.kind === 'num' && toks[k + step]!.value >= 1000 && toks.slice(k + 1, k + step).every((between) => between.kind === 'word' && TO_PRICE.has(between.w)))
    else if (one.kind === 'word' && (MARKET.test(one.w) || CONNECTIVES.has(one.w))) return false
  }
  return false
}

/** Words of a new start beginning at token `i`: how strong, or null. */
function cueAt(toks: Tok[], i: number): Cue {
  const tok = toks[i]!
  if (tok.kind !== 'word') return null
  const word = (offset: number): string => {
    const other = toks[i + offset]
    return other && other.sentence === tok.sentence && other.kind === 'word' ? other.w : ''
  }
  const next = word(1)
  if (REENTRY.has(tok.w)) return ['no', 'without', 'any'].includes(word(-1)) ? null : 'strong'
  if (tok.w === 're') {
    const after = toks[i + 1]?.raw === '-' ? word(2) : next
    if (RE_NEXT.has(after)) return 'strong'
  }
  if (AGAIN_HEADS.has(tok.w) && (next === 'again' || ((STRONG_SIDE[next] || next === 'in') && word(2) === 'again'))) return 'strong'
  if (tok.w === 'another' && (ANOTHER_NEXT.has(next) || ANOTHER_NEXT.has(word(2)))) return 'strong'
  if (tok.w === 'yet' && next === 'another') return 'strong'
  const numberAt = (offset: number): boolean => toks[i + offset]?.sentence === tok.sentence && toks[i + offset]?.kind === 'num' && toks[i + offset]!.value >= 1000
  // "Back in 6934", "got back in at 6934", "flipped long 6914.25", "flipped it short": out of one and into the next.
  if (tok.w === 'back' && next === 'in' && (numberAt(2) || (['at', '@', 'short', 'long'].includes(word(2)) && (numberAt(3) || !!STRONG_SIDE[word(2)])))) return 'strong'
  if (tok.w === 'flipped' && (STRONG_SIDE[next] || (['it', 'to', 'and'].includes(next) && STRONG_SIDE[word(2)] !== undefined) || (word(1) === 'to' && word(2) === 'a' && STRONG_SIDE[word(3)]))) return 'strong'
  // "Third time 6948.25 and it worked".
  if ((ORDINAL_WORDS[tok.w] ?? 0) >= 2 && next === 'time' && [2, 3, 4, 5, 6].some(numberAt)) return 'strong'
  // "Last one, ... short 6931.50": the last of them, when it is told and not looked back at.
  if ((tok.w === 'last' || tok.w === 'final') && next === 'one' && lastTold(toks, i)) return 'strong'
  if (tok.w === 'one' && next === 'more' && ANOTHER_NEXT.has(word(2))) return 'strong'
  if ((tok.w === 'next' || tok.w === 'last' || tok.w === 'final') && NEXT_NOUNS.has(next) && (tok.w !== 'last' || (next === 'trade' && (word(-1) !== 'that' || lastTold(toks, i))))) return 'strong'
  // "Next long, out for a win": told, and not the one he will take next.
  if (tok.w === 'next' && STRONG_SIDE[next] && (tok.sentenceFirst || tok.lineFirst)) return 'strong'
  // "Short 7334 for 2 and a dumb short 7331", "... and at last a good one, 10:10 long from 7317": named like one more.
  if ((tok.w === 'and' || tok.w === 'then' || tok.w === 'plus') && andAnother(toks, i)) return 'weak'
  // "Same again 7341 to 7336", "same thing again, higher": as the one before it.
  if (tok.w === 'same' && (next === 'again' || (SAME_NEXT.has(next) && word(2) === 'again')) && !['the', 'at', 'of', 'on'].includes(word(-1)) && toks.slice(i + 1, i + 9).some((other) => other.sentence === tok.sentence && (other.kind === 'time' || other.kind === 'num'))) return 'strong'
  if (tok.w === 'one' && next === 'more' && (numberAt(2) || (['at', '@', 'from', 'on', 'in'].includes(word(2)) && numberAt(3)))) return 'strong'
  if (tok.w === 'then') {
    const before = word(-1)
    // "sweep then mss", "then it dumped": the market's order of things, not his.
    if (THEN_NOT_PREV.has(before) || MARKET_SUBJECTS.has(next) || MARKET.test(next) || THEN_NOT_NEXT.has(next)) return null
    return 'weak'
  }
  if (tok.w === 'after' && (next === 'that' || next === 'this' || next === 'which') && !MARKET_SUBJECTS.has(word(2))) return 'weak'
  if (tok.w === 'afterwards' || tok.w === 'afterward') return 'weak'
  if (tok.w === 'on' && next === 'that' && ON_THAT_NEXT.has(word(2))) return 'weak'
  return null
}

const CLOSING = /\b(?:stopped(?! (?:trading|for the day|there|here))|stopped(?: \S+){0,2} out|got stopped|stop(?:ped)? out|for (?:a |the |small |tiny |quick )*(?:loss|win|profit|gain)|closed|exited|got out|cashed|covered|took profits?|tp hit|hit (?:my |the )?(?:tp|target|stop|sl)|stop hit|scratch(?:ed)?|break ?even|lost|loss|won|loser|winner)\b|\b(?:worked|failed|paid)(?: (?:out|great|good|well|fine|perfectly|perfect|beautifully|nicely|too|again))*$/
const TOOK = /\b(?:took|take|went|entered|enter|reentered|bought|sold|shorted|longed|scalped|traded|got in|jumped in|hopped in|filled)\b/
/** Words that turn to the day wherever they stand, and ones that do so only at the head of a sentence ("today was rough", "ended the day green"). */
const DAY_CUE = /\b(?:overall|all in all|lessons?|takeaways?|tomorrow|next time|note to self|going forward|moving forward|from now on|in total|total for)\b/
const DAY_HEAD = /^(?:\S+ ){0,3}(?:today|the day|this week|the week|day)\b/
const DAY_OPEN = /^(?:so |and |but )?(?:net|total|totals|pnl|ended|finished|all in|trades|wins|losses)\b/
/** What he will do, not what he did: a number in such words is no fact of a trade ("tomorrow i wait till 9:45"). */
const AHEAD = /\b(?:tomorrow|next time|going forward|moving forward|from now on|note to self|lessons?|takeaways?)\b/
/** "Rule: nothing before 8:45": a rule he sets, no time of a trade. */
const RULE_HEAD = /^(?:new |my )?rules?\b/
const NOT_DAY = /\bof the (?:day|week)\b/
const MARKET = /\b(?:price|displace\w*|fvg|ifvg|sweep|swept|liquidity|highs?|lows?|candles?|setup|order ?block|ob|breaker|structure|consol\w*|reaction|reacted|reacting|imbalance|gap|bullish|bearish|trend|level|rejection|wick|killzone|macro|open|mss|bos|choch|smt|retrace\w*|pullback|bias)\b/

/**
 * A total of the day, the week or an account, never one trade's: "so up 4.25 on the day", "peaked at +410, ended +55", "still up
 * 1100 on the bigger account", "+62 gross". Its whole sentence is the day's, when no trade is told in it.
 */
const TOTAL_OF = /\b(?:(?:on|for|over) the (?:day|week|month|session|morning)|gross|all together|altogether)\b/
const STANDING = new RegExp(`\\b(?:evals?|funded|combine|${LX.ACCOUNT_NOUNS})\\b(?: \\S+){0,4} (?:up|down|at|sits|sitting)\\b|\\b(?:up|down|green|red)(?: \\S+){0,3} (?:on|in) (?:\\S+ ){0,3}(?:evals?|funded|combine|${LX.ACCOUNT_NOUNS})\\b`)
const RUNNING = /\b(?:was|were|im|i'm|been|be) (?:\S+ ){0,2}(?:up|down)\b.*\b(?:now|then|ended|finished|and gave|gave)\b|\bpeaked\b.*\b(?:now|ended|finished|closed|gave)\b/
/** "Stopped out for 8. still green by 5 points": how the day stands. */
const STILL_GREEN = /^(?:(?:and|but|so|im|i|am|was|were|thats|that|leaves|me|at|least) )*still (?:green|red|positive|negative|profitable|in the (?:green|red))\b/
/** "2 winners 1 loser", "one win and one loss": how many of each, and not how one of them went. */
const SO_MANY_EACH = /^(?:(?:so|and|today|total|overall|went|day|the|of|with|for|one|two|three) )*(?:wins?|winners?|green|won|loss(?:es)?|losers?|red|lost) (?:(?:and|then|today|on|the|day|total|overall|one|two|three) )*(?:wins?|winners?|green|won|loss(?:es)?|losers?|red|lost|be|breakeven)(?: (?:today|on|the|day|total|overall))*$/
const COUNT_WORDS = new Set(['one', 'two', 'three'])
function soManyEach(toks: Tok[], t0: number, t1: number): boolean {
  let counts = 0
  for (let k = t0; k < t1; k++) if (toks[k]!.kind === 'num' || COUNT_WORDS.has(toks[k]!.w)) counts++
  if (counts < 2) return false
  const own = toks.slice(t0, t1)
  if (!SO_MANY_EACH.test(own.filter((tok) => tok.kind === 'word').map((tok) => tok.w).join(' '))) return false
  // ("1st and 3rd won, 2nd and 4th lost" says which.)
  return !own.some((tok) => /^\d+(?:st|nd|rd|th)$/i.test(tok.raw))
}
function saysTotal(toks: Tok[], t0: number, t1: number): boolean {
  const own = toks.slice(t0, t1)
  if (!own.some((tok) => tok.kind === 'num')) return false
  const words = own.filter((tok) => tok.kind === 'word').map((tok) => tok.w).join(' ')
  if (STILL_GREEN.test(words)) return true
  // "New highs on the day": how far the market went. A total has a sign, a currency, or "up" and "down" before its number.
  const counted = own.some((tok, k) => tok.kind === 'num' && (!!tok.mark && tok.mark !== '#' || (own[k - 1]?.kind === 'word' && MONEY_PREV.has(own[k - 1]!.w))))
  return counted && (TOTAL_OF.test(words) || STANDING.test(words) || RUNNING.test(words))
}

const THEN_NEXT = new Set(['and', 'then', 'plus', 'but'])
const HOW_ENDED = new Set(['tp', 'tpd', 'be', 'breakeven', 'stopped', 'win', 'winner', 'loss', 'loser', 'worked', 'won', 'lost', 'sl', 'scratched', 'scratch', 'pts', 'points', 'ticks'])
/** `edges`: tokens a clause must start at, whatever stands there (where the words of a setup he passed on start and end). */
export function clausesOf(text: string, toks: Tok[], facts: Fact[], edges: ReadonlySet<number> = new Set()): Clause[] {
  if (toks.length === 0) return []
  const cut = new Map<number, Cue>()
  const factAt = new Map<number, Fact>()
  for (const fact of facts) if (!factAt.has(fact.tok)) factAt.set(fact.tok, fact)
  const open = (i: number, cue: Cue): void => {
    const had = cut.get(i)
    cut.set(i, had === 'strong' || cue === 'strong' ? 'strong' : had ?? cue)
  }
  const starts = (i: number): boolean => i === 0 || edges.has(i) || toks[i]!.sentenceFirst || toks[i]!.lineFirst || (toks[i - 1]!.kind === 'punct' && (toks[i - 1]!.raw === ',' || toks[i - 1]!.raw === ';'))
  let lastCue = -1
  let lastCut = 0
  toks.forEach((tok, i) => {
    if (tok.kind === 'punct') return
    if (starts(i)) open(i, null)
    let cue = cueAt(toks, i)
    const ordinal = factAt.get(i)
    if (ordinal?.kind === 'ordinal') cue = 'strong'
    // "yet another", "re entered another short": one new start, cut once.
    if (!cue) return
    if (lastCue >= 0 && i - lastCue <= 3 && toks[lastCue]!.sentence === tok.sentence) {
      if (cue === 'strong') open(lastCut, 'strong')
      return
    }
    lastCue = i
    // The cut goes before the small words that lead up to it: "and then i re entered", "the second trade".
    let at = i
    while (at > 0 && !cut.has(at)) {
      const before = toks[at - 1]!
      if (before.kind !== 'word' || before.sentence !== tok.sentence) break
      if (!(CONNECTIVES.has(before.w) || (ordinal && (before.w === 'the' || before.w === 'my' || before.w === 'that' || before.w === 'for' || before.w === 'on')))) break
      at--
    }
    // "9:58 short again, +7": the time at the head of its line is of it.
    if (at > 0 && toks[at - 1]!.kind === 'time' && toks[at - 1]!.sentence === tok.sentence && starts(at - 1) && (cut.get(at - 1) ?? null) === null) at--
    // "B minus on the second, ...": a few words before the number that open its sentence are of it too.
    if (ordinal?.kind === 'ordinal') {
      let head = at
      while (head > 0 && at - head < 4 && toks[head - 1]!.sentence === tok.sentence && !cut.has(head) && !factAt.has(head - 1) && !/^[,;:]$/.test(toks[head - 1]!.raw)) head--
      if (head < at && firstWordOfSentence(toks, head) && !toks.slice(head, at).some((lead) => CLOSING.test(lead.w))) at = head
    }
    open(at, cue)
    lastCut = at
  })
  // "9:44 long +9 and 9:50 short -8", "tp and nice long at 9:57": behind how one ended the "and" begins the next.
  toks.forEach((tok, i) => {
    if (i === 0 || cut.has(i) || tok.kind !== 'word' || !THEN_NEXT.has(tok.w) || toks[i - 1]!.sentence !== tok.sentence) return
    const before = toks[i - 1]!
    const ended = before.kind === 'num' ? before.mark === '+' || before.mark === '-' || before.mark === '−' : before.kind === 'word' && (HOW_ENDED.has(before.w) || (before.w === 'tagged' && toks[i - 2]?.raw === ',') || (['hit', 'out', 'tagged'].includes(before.w) && ['target', 'tp', 'stop', 'sl', 'got', 'stopped', 'taken', 'knocked', 'wicked', 'tagged'].includes(toks[i - 2]?.w ?? '')))
    if (!ended) return
    const ahead = [1, 2, 3, 4, 5].map((n) => factAt.get(i + n)).filter((fact, n) => fact !== undefined && toks[i + 1 + n]!.sentence === tok.sentence && !toks.slice(i + 1, i + 1 + n).some((other) => other.kind === 'punct' && /^[,;]$/.test(other.raw)))
    if (ahead.some((fact) => fact!.kind === 'time') && ahead.some((fact) => fact!.kind === 'side')) cut.set(i, null)
  })
  // "Confidence 4/5 on the long 2/5 on the short": what he says of each of two, side by side.
  let named = -1
  toks.forEach((tok, i) => {
    if (cut.has(i) || (named >= 0 && toks[named]!.sentence !== tok.sentence)) named = -1
    const side = tok.kind === 'word' ? STRONG_SIDE[tok.w] : undefined
    if (!side || !['on', 'for'].includes(wordIn(toks, i - 2, i)) || !['the', 'that'].includes(wordIn(toks, i - 1, i)) || toks[i + 1]?.value! >= 1000) return
    if (named >= 0 && STRONG_SIDE[toks[named]!.w] !== side) {
      const start = [...cut.keys()].filter((at) => at <= named).reduce((a, b) => Math.max(a, b), 0)
      const at = toks.slice(start, named).some((other) => other.kind === 'num') ? named + 1 : i - 2
      if (!cut.has(at)) cut.set(at, null)
    }
    named = i
  })
  // "6951 6944 / 6938 6941", "7336 7331 short | 7320 7326 long": a mark between pairs.
  toks.forEach((tok, i) => {
    if (tok.kind !== 'punct' || !/^[/|]$/.test(tok.raw) || toks[i + 1]?.sentence !== tok.sentence || cut.has(i + 1)) return
    const pairs = [[-1, i - 1], [1, i + 1]].map(([step, from]) => {
      let seen = 0
      for (let k = from!; k >= 0 && k < toks.length && toks[k]!.sentence === tok.sentence && !(toks[k]!.kind === 'punct' && /^[/|;]$/.test(toks[k]!.raw)); k += step!) {
        const fact = factAt.get(k)
        if (fact?.kind === 'price' && !fact.level) seen++
      }
      return seen
    })
    if (pairs[0] === 2 && pairs[1] === 2) cut.set(i + 1, null)
  })
  // A stretch with three prices and no cut: the third opens a new trade where an entry word leads up to it.
  const points = [...cut.keys()].sort((a, b) => a - b)
  points.forEach((start, index) => {
    const end = points[index + 1] ?? toks.length
    const every = facts.filter((fact): fact is Extract<Fact, { kind: 'price' }> => fact.kind === 'price' && !fact.level && fact.tok >= start && fact.tok < end)
    // One more of a list of ways out ("out 7308 7311 7316") is of the trade it is told of.
    const prices = every.filter((price) => price.way !== 'more')
    // Told from the end, he gets to his way in last: "half off 7308 rest 7311 in at 7304".
    if (prices.slice(0, -1).every((price) => price.way === 'out') && prices.at(-1)?.way === 'in') return
    for (let k = 2; k < prices.length; k += 2) {
      const from = every.findLast((price) => price.tok < prices[k]!.tok)!.tok + 1
      let at = -1
      for (let j = from; j < prices[k]!.tok; j++) {
        if (entryStarter(toks, j, factAt)) {
          at = j
          break
        }
      }
      if (at < 0) {
        // No word says so: the cut goes after the second price and the time said with it.
        at = from
        while (at < prices[k]!.tok && (toks[at]!.kind === 'time' || factAt.get(at)?.kind === 'time' || toks[at]!.kind === 'punct' || toks[at]!.w === 'am' || toks[at]!.w === 'pm')) at++
        // "7302 to 7307 for the win and 7316 to 7319 for the loss": what stands before the "and" is of the first.
        const joins = [1, 2].map((back) => prices[k]!.tok - back).find((j) => j > at && toks[j]!.kind === 'word' && ['and', 'then', 'plus'].includes(toks[j]!.w))
        if (joins !== undefined && k + 1 < prices.length) at = joins
      } else {
        while (at > from && toks[at - 1]!.kind === 'word' && CONNECTIVES.has(toks[at - 1]!.w)) at--
        // "... out 6405 9:53 9:55 long 6405": of two times side by side the second leads the new trade.
        if (at - 2 >= from && factAt.get(at - 1)?.kind === 'time' && factAt.get(at - 2)?.kind === 'time') at--
      }
      if (!cut.has(at)) cut.set(at, null)
    }
  })
  const order = [...cut.keys()].sort((a, b) => a - b)
  if (order[0] !== 0) order.unshift(0)
  // The sentences that tell a total and no trade.
  const totals = new Set<number>()
  for (let t0 = 0; t0 < toks.length; ) {
    let t1 = t0
    while (t1 < toks.length && toks[t1]!.sentence === toks[t0]!.sentence) t1++
    const told = facts.some((fact) => fact.tok >= t0 && fact.tok < t1 && ((fact.kind === 'price' && !fact.level) || fact.kind === 'side' || fact.kind === 'time' || fact.kind === 'ordinal'))
    if ((!told && saysTotal(toks, t0, t1)) || (t0 > 0 && soManyEach(toks, t0, t1))) totals.add(toks[t0]!.sentence)
    t0 = t1
  }
  const clauses: Clause[] = []
  order.forEach((t0, index) => {
    const t1 = order[index + 1] ?? toks.length
    const first = toks[t0]!
    const words = toks.slice(t0, t1).filter((tok) => tok.kind === 'word').map((tok) => tok.w).join(' ')
    const total = totals.has(first.sentence)
    const inside = total || AHEAD.test(words) || RULE_HEAD.test(words) ? [] : facts.filter((fact) => fact.tok >= t0 && fact.tok < t1)
    const sides = inside.filter((fact): fact is Extract<Fact, { kind: 'side' }> => fact.kind === 'side')
    const one = <K extends Fact['kind']>(kind: K): Extract<Fact, { kind: K }> | undefined => inside.find((fact): fact is Extract<Fact, { kind: K }> => fact.kind === kind)
    let entryWord = false
    for (let j = t0; j < t1 && !entryWord; j++) entryWord = entryStarter(toks, j, factAt)
    const last = /^(?:(?:and|but|then|so|the|that|this|my) )*last (?:one|trade|short|long|scalp)\b/.test(words)
    clauses.push({
      i: clauses.length, t0, t1, from: first.from, to: toks[t1 - 1]!.to, sentence: first.sentence, line: first.line,
      sentenceFirst: firstWordOfSentence(toks, t0),
      lineFirst: first.lineFirst, cue: total ? null : cut.get(t0) ?? null,
      prices: inside.filter((fact): fact is Extract<Fact, { kind: 'price' }> => fact.kind === 'price'),
      times: inside.filter((fact): fact is Extract<Fact, { kind: 'time' }> => fact.kind === 'time'),
      size: one('size')?.value ?? null,
      side: sides.find((fact) => fact.strong)?.value ?? null,
      verb: sides.find((fact) => !fact.strong)?.value ?? null,
      fillVerb: sides.find((fact) => !fact.strong && inside.some((other) => (other.kind === 'price' || other.kind === 'size') && other.tok > fact.tok && other.tok <= fact.tok + 3))?.value ?? null,
      fills: sides.filter((fact) => !fact.strong && inside.some((other) => other.kind === 'price' && other.tok > fact.tok && other.tok <= fact.tok + 4 && toks.slice(fact.tok + 1, other.tok).every((tok) => tok.kind !== 'word' || ['at', 'mes', 'mnq', 'es', 'nq', 'back', 'it'].includes(tok.w)))).map((fact) => fact.value),
      ordinal: one('ordinal')?.value ?? null,
      later: one('later')?.minutes ?? null,
      entryWord, closed: toks[t1 - 1]!.kind === 'punct', timeLed: inside[0]?.kind === 'time' && inside[0].tok === t0, took: TOOK.test(words),
      // A result in figures closes a trade too: "+5.75", "-$500".
      closing: CLOSING.test(words) || toks.slice(t0, t1).some((tok) => tok.kind === 'num' && (tok.mark === '+' || tok.mark === '-' || tok.mark === '−' || tok.mark === '$')),
      // A sentence that opens with a setup let go and names one of its own (a side or a time) is the day's, never the trade told
      // before it ("... stopped at 7421.25. skipped the long at 7400 after, was scared"); words on the trade stay on it ("missed the
      // runner, was mad", "Missed the runner to 6890.", "Never took partials at 6908 though.", "Didn't take the first tp at 6913").
      dayCue: total || DAY_CUE.test(words) || (firstWordOfSentence(toks, t0) && (RULE_HEAD.test(words) || DAY_OPEN.test(words) || (DAY_HEAD.test(words) && !NOT_DAY.test(words)) || (inside.length === 0 && (phraseAt(toks, t0, NOT_TAKEN) > 0 || phraseAt(toks, t0, PASSED_OVER) > 0) && managedEnd(toks, t0) < 0 && !MANAGING.test(words) && namesSetup(toks, t0, t1)))), market: MARKET.test(words), words,
      opens: opensAt(toks, t0, t1, inside), row: rowIn(toks, t0, t1, inside), points: pointsAt(toks, t0, t1, inside), pointsAt: pointsAtTime(toks, inside), last, mood: false
    })
  })
  return clauses
}

/** Before a price it is no way in: what he adds, cuts or gets out at. */
const NO_WAY_IN = set('added|add|adding|adds|scaled|covered|cover|covering|closed|close|closing|out|exited|exit|stopped|trimmed|trim|cut|sold|bought|stop|sl|tp|target|avg|average|averaged|runner|rest')
const ENTERS = set('entered|enter|reentered|entering|in|filled')
const TO_PRICE = set('at|@|from|it|the|a|my|mes|mnq|es|nq|in|around|like|again|one|was|this|that|off|here|there|right')
/** The price of a side or an entry in [t0, t1) that stands right before it: "short mes 6941", "longed it 6990.25", "back in 6934". */
function opensAt(toks: Tok[], t0: number, t1: number, facts: readonly Fact[]): Hundredths | null {
  for (const fact of facts) {
    if (fact.kind !== 'price' || fact.level) continue
    for (let k = fact.tok - 1; k >= t0 && k >= fact.tok - 7; k--) {
      const tok = toks[k]!
      const at = facts.find((other) => other.tok === k)
      if (at?.kind === 'side' && at.strong ? true : tok.kind === 'word' && ENTERS.has(tok.w) && (tok.w !== 'in' || toks[k - 1]?.w === 'back' || toks[k - 1]?.w === 'got')) {
        // "Added a long 6928", "covered to long 6922": what stands right before the side, up to a number, a mark or "and".
        for (let lead = k - 1; lead >= t0 && lead >= k - 3; lead--) {
          const other = toks[lead]!
          if (other.kind !== 'word' || ['and', 'then', 'so', 'but', 'i'].includes(other.w)) break
          if (NO_WAY_IN.has(other.w)) return null
        }
        return fact.value
      }
      // Between the side and its price: its size, its time, its market, small words.
      if (at?.kind === 'size' || at?.kind === 'time' || at?.kind === 'ordinal' || tok.kind === 'punct' || tok.kind === 'time') continue
      if (tok.kind === 'word' && (TO_PRICE.has(tok.w) || isContractNoun(tok.w) || INSTRUMENT_WORDS.has(tok.w))) continue
      break
    }
    return null
  }
  return null
}

const JOINS = /^(?:>|→|-|–|—|\/)$/
/** "7341 bought back 7337", "7316 long out at 7319": the way out, right after where he got in. */
const JOINED_BY = set('bought|covered|sold|closed|exited|out|stopped')
/** `[1)] [time] side price (> to - out) price [result]`, with at least two of a time, a side, two prices and a signed result; or two prices joined, told by themselves. */
function rowIn(toks: Tok[], t0: number, t1: number, facts: readonly Fact[]): boolean {
  const prices = facts.filter((fact): fact is Extract<Fact, { kind: 'price' }> => fact.kind === 'price' && !fact.level)
  const first = prices[0]
  if (!first) return false
  // Nothing before the price but the row's own: "added 7184", "out 7179" are no row.
  for (let k = t0; k < first.tok; k++) if (toks[k]!.kind === 'word' && NO_WAY_IN.has(toks[k]!.w)) return false
  const second = prices[1]
  const between = second ? toks.slice(first.tok + 1, second.tok) : []
  // "7001.25 to 7009", "6951.25 > 6944", "6930 6921.75".
  const joined = !!second && ((between.length <= 2 && between.every((tok) => (tok.kind === 'punct' && JOINS.test(tok.raw)) || (tok.kind === 'word' && ['to', 'out', 'x'].includes(tok.w)))) || (between.length <= 4 && between.some((tok) => JOINED_BY.has(tok.w)) && between.every((tok) => JOINED_BY.has(tok.w) || (tok.kind === 'word' && ['at', '@', 'it', 'back', 'up', 'down', 'to', 'and', 'at'].includes(tok.w)))))
  const lead = toks.slice(t0, first.tok).filter((tok) => tok.kind === 'word' && !TO_PRICE.has(tok.w) && !Object.hasOwn(STRONG_SIDE, tok.w) && !CONNECTIVES.has(tok.w) && tok.w !== 's' && tok.w !== 'l').length
  const side = facts.some((fact) => fact.kind === 'side' && fact.strong && fact.tok < first.tok)
  const time = facts.some((fact) => fact.kind === 'time' && fact.tok < first.tok)
  const signed = toks.slice(t0, t1).some((tok) => tok.kind === 'num' && /^[+\-−]$/.test(tok.mark) && tok.value < 1000)
  if (lead > 0 && !side) return false
  return joined || [side, time, signed].filter(Boolean).length >= 2
}

/** "The short was dumb", "that long i forced": a trade pointed at by its side, with nothing told of it but what he thinks. */
function pointsAt(toks: Tok[], t0: number, t1: number, facts: readonly Fact[]): Direction | null {
  if (facts.some((fact) => (fact.kind === 'price' && !fact.level) || fact.kind === 'time' || fact.kind === 'size' || fact.kind === 'ordinal')) return null
  const sides = facts.filter((fact) => fact.kind === 'side')
  const side = sides[0]
  if (sides.length !== 1 || side?.kind !== 'side' || !side.strong || !/(?:long|short)$/.test(toks[side.tok]!.w)) return null
  let k = side.tok - 1
  // "the dumb short", "that second long".
  if (k > t0 && toks[k]!.kind === 'word' && !['the', 'that'].includes(toks[k]!.w)) k--
  if (k < t0 || !['the', 'that'].includes(toks[k]!.w)) return null
  // "took the short", "went for the long": told, not pointed at.
  return toks.slice(t0, k).some((tok) => tok.kind === 'word' && (TOOK.test(tok.w) || ['got', 'in', 'for'].includes(tok.w))) ? null : side.value
}

/** "The 958 one", "that 9:40 trade": a trade named by its time, with no price of its own. */
function pointsAtTime(toks: Tok[], facts: readonly Fact[]): { min: number; fixed: boolean } | null {
  if (facts.some((fact) => (fact.kind === 'price' && !fact.level) || fact.kind === 'size' || fact.kind === 'ordinal')) return null
  const times = facts.filter((fact) => fact.kind === 'time')
  const time = times[0]
  return times.length === 1 && time?.kind === 'time' && namedByTime(toks, time.tok) ? { min: time.min, fixed: time.fixed } : null
}
/** The clock at `i` stands between "the" or "that" and a word for a trade: "the 958 one". */
function namedByTime(toks: Tok[], i: number): boolean {
  if (!['the', 'that', 'my'].includes(wordIn(toks, i - 1, i))) return false
  if (BY_TIME.has(wordIn(toks, i + 1, i))) return true
  // "The 944 one was a+. the 902 was a 1/5": the other one, named the same way. "The 930 was a mess" alone may be the open.
  return ['was', 'is', 'were', 'felt'].includes(wordIn(toks, i + 1, i)) && toks.some((tok, k) => k !== i && (tok.kind === 'time' || (tok.kind === 'num' && tok.whole && tok.value >= 100 && tok.value <= 2359)) && ['the', 'that', 'my'].includes(wordIn(toks, k - 1, k)) && BY_TIME.has(wordIn(toks, k + 1, k)))
}
const BY_TIME = set('one|trade|short|long|scalp|entry')

/** Words of a setup in [t0, t1): a side ("the long") or a time. A price alone names none ("missed the runner to 6890"). */
function namesSetup(toks: Tok[], t0: number, t1: number): boolean {
  for (let j = t0; j < t1; j++) {
    const tok = toks[j]!
    if (tok.kind === 'time') return true
    if (tok.kind === 'word' && Object.hasOwn(STRONG_SIDE, tok.w)) return true
  }
  return false
}
/** Words of managing a trade he was in: a sentence with them stays on the trade told before it ("Never took partials at 6908 though."). */
const MANAGING = /\b(?:exits?|tp[123]?|targets?|take profit|profit target|partials?|scale out|breakeven|b\/e|trail|trailing stop|runners?|stop|sl|stoploss)\b/

/** Token `i` is the first word of its sentence (only punctuation stands before it there). */
function firstWordOfSentence(toks: Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && toks[j]!.sentence === toks[i]!.sentence; j--) if (toks[j]!.kind !== 'punct') return false
  return true
}

/** A word that opens a trade: "short", "long", "entered", "took", "went", "bought 8". */
export function entryStarter(toks: Tok[], i: number, factAt: Map<number, Fact>): boolean {
  const tok = toks[i]!
  if (tok.kind !== 'word') return false
  const fact = factAt.get(i)
  if (fact?.kind === 'side') {
    if (fact.strong) return true
    const next = toks[i + 1]
    return !!next && factAt.get(next.i)?.kind === 'size'
  }
  return ENTRY_WORDS.has(tok.w)
}
