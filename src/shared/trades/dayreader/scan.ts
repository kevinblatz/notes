/**
 * Step one of the day reader: the write-up cut into words and numbers (each with its offsets in
 * the text as typed), the numbers given their kind (a price, a time, a size, or nothing of a
 * trade's), and the whole cut into clauses.
 */
import type { Speller } from '../../spelling'
import * as LX from '../reader/lexicon'
import type { Direction, Hundredths } from '../types'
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
  | { kind: 'price'; tok: number; value: Hundredths; level: boolean }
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
}

const TOKEN = /(\d{1,2}):(\d{2})(?::\d{2})?(?:\s?(am|pm)\b)?|([#$+\-−])?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)((?:am|pm|st|nd|rd|th|ish|secs?|mins?|hrs?|ticks?|pts?|rr|mes|mnq|es|nq|[smhkxrdw])\b|%)?|\p{L}[\p{L}'’]*|\S/giu

export function tokenize(text: string, speller: Speller | null | undefined): Tok[] {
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
      push(from, to, { kind: 'num', value: Number(digits), whole: !digits.includes('.'), suffix: suffix === 'ish' ? '' : suffix, mark })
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
const DURATION_NEXT = set('min|mins|minute|minutes')
const LATER = set('later|after|afterwards')
const SIZE_PREV = set('bought|sold|buy|sell|buying|selling|short|shorts|shorted|long|longs|longed|took|entered|enter|added|with|size')
const QTY_SUFFIX = set(`x|${LX.DEFAULT_INSTRUMENTS.map((instrument) => instrument.key.toLowerCase()).join('|')}`)
const INSTRUMENT_WORDS = set(`micros|micro|minis|mini|lot|lots|${LX.DEFAULT_INSTRUMENTS.map((instrument) => instrument.key.toLowerCase()).join('|')}`)
const STRONG_SIDE: Record<string, Direction> = { long: 'long', longs: 'long', longed: 'long', longing: 'long', short: 'short', shorts: 'short', shorted: 'short', shorting: 'short' }
const WEAK_SIDE: Record<string, Direction> = { bought: 'long', buy: 'long', buying: 'long', sold: 'short', sell: 'short', selling: 'short' }
const NOT_DIR_NEXT = set(LX.NOT_DIRECTION_NEXT)
const NOT_DIR_PREV = set(LX.NOT_DIRECTION_PREV)
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 }
const ORDINAL_WORDS: Record<string, number> = {
  first: 1, frist: 1, second: 2, secnd: 2, secound: 2, third: 3, thrid: 3, fourth: 4, forth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12
}
const TRADE_NOUNS = set('trade|one|scalp|entry|position|attempt|try|short|long|setup')
const ORDINAL_NOT_NEXT = set('time|thing|hour|candle|off|of|half|minute|min|leg|target|tp|day|week|fvg|sweep|guess')
const LEVEL_PREPS = set('above|below|under|over|near|toward|towards|through|past|beyond')
const LEVEL_CUES = set(`${LX.STOP_CUES}|${LX.TARGET_CUES}`)
const LEVEL_NOUNS = set('high|highs|low|lows|level|levels|pdh|pdl|pwh|pwl|onh|onl|hod|lod|open|vwap|gap|liquidity|range|midnight')
const MOVE_TO_PREV = set(`${LX.MOVE_VERBS}|back|up|down|way|run|rally|drop|push|reach|reached|returned|retraced|traded`)
const FILL_VERBS = set('bought|sold|hit|out|stopped|closed|filled|exited|got|took|taken|covered|triggered|tagged|buy|sell|entered|entry|in')
const SKIP_TO_PRICE = set('at|was|is|of|to|the|my|a|around|about|like|near|right|just|price|level|for|on|were|set|placed|sitting')
const ENTRY_WORDS = set('entered|enter|entering|took|went|reentered|entry|jumped|hopped|going')

export interface Level {
  /** The middle of the day's prices, in hundredths; null when nothing tells it. */
  center: number | null
}

const hundredths = (value: number): Hundredths => Math.round(value * 100)

/** A plain number that could be a price: no sign, no unit, at least four digits before the point. */
function priceLike(toks: Tok[], i: number): boolean {
  const tok = toks[i]!
  if (tok.kind !== 'num' || tok.suffix || tok.mark || tok.value < 1000 || tok.value > 99999) return false
  const next = toks[i + 1]
  if (next && next.kind === 'word' && (UNIT_NEXT.has(next.w) || next.w === 'model' || isContractNoun(next.w))) return false
  const prev = toks[i - 1]
  if (prev && prev.kind === 'word' && MONEY_PREV.has(prev.w)) return false
  return true
}

/** Where the day's prices are: the known trades' prices, else the numbers of the write-up that fit the market. */
export function levelOf(toks: Tok[], known: readonly number[], family: 'ES' | 'NQ' | null): Level {
  const median = (values: number[]): number => values.slice().sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]!
  if (known.length > 0) return { center: median([...known]) }
  const band = family === 'NQ' ? [10000, 49999] : family === 'ES' ? [3000, 9999] : [1000, 99999]
  const all = toks.filter((tok, i) => priceLike(toks, i) && tok.value >= band[0]! && tok.value <= band[1]!)
  if (all.length === 0) return { center: null }
  const exact = all.filter((tok) => !tok.whole)
  return { center: hundredths(median((exact.length >= 2 ? exact : all).map((tok) => tok.value))) }
}

const near = (value: Hundredths, level: Level): boolean => level.center !== null && Math.abs(value - level.center) <= level.center * 0.04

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

/** A price said as a level and not as a fill: "stop at 6800", "target 6816", "above 6805", "9am highs at 6812", "ran to 6810". */
function isLevel(toks: Tok[], i: number): boolean {
  const direct = toks[i - 1]
  if (direct && direct.kind === 'word' && direct.sentence === toks[i]!.sentence) {
    if (LEVEL_PREPS.has(direct.w)) return true
    if (direct.w === 'to' || direct.w === 'for') {
      const before = toks[i - 2]
      if (before && before.kind === 'word' && (direct.w === 'to' ? MOVE_TO_PREV.has(before.w) : before.w === 'looking' || before.w === 'aiming' || before.w === 'waiting')) return true
    }
  }
  const cue = wordBefore(toks, i, SKIP_TO_PRICE)
  if (!cue || cue.kind !== 'word') return false
  if (LEVEL_NOUNS.has(cue.w)) return true
  if (!LEVEL_CUES.has(cue.w)) return false
  // "bought at sl 6805", "hit my stop at 6801": the stop is where he got out.
  const verb = wordBefore(toks, cue.i, SKIP_TO_PRICE)
  return !(verb && verb.kind === 'word' && FILL_VERBS.has(verb.w))
}

/** Words after which a trade is only thought of: "wanted to short 6890 but didnt", "should have held to 6920", "almost got stopped at 6901". */
const UNREAL = [
  'wanted to', 'going to', 'gonna', 'thought about', 'thinking about', 'almost', 'nearly', 'should have', "should've", 'shouldve', 'shoulda', 'could have', "could've", 'couldve', 'coulda',
  'would have', "would've", 'wouldve', 'woulda', "didn't take", 'didnt take', 'did not take', 'never took', 'missed', 'if i', 'looking to', 'planned to', 'planning to', 'plan was', 'supposed to', 'hoping to'
].map((phrase) => phrase.split(' '))
const UNREAL_ENDS = set('but|so|then|instead|however')
/**
 * Words of a setup he saw and did not take: "sat out the london long", "passed on the short at
 * 6890", "skipped the 9:50 short". Not when the copier did it ("the copier skipped the short on
 * PA2": he took it, one account did not).
 */
const NOT_TAKEN = ['sat out', 'sat it out', 'stayed out', 'passed on', 'skipped', "didn't enter", 'didnt enter', 'did not enter', "didn't get in", 'didnt get in', 'did not get in'].map((phrase) => phrase.split(' '))
const COPIER = set(LX.LEG_STATUS.copier)
/** "didnt take it", "passed on that one", "sat it out": not taking what was told just before. */
const BACK = [
  ...["didn't take", 'didnt take', 'did not take', 'never took', 'passed on', 'skipped'].flatMap((verb) => ['it', 'that', 'this', 'that one', 'this one', 'them', 'those'].map((what) => `${verb} ${what}`)),
  'sat it out', 'sat that one out', 'sat this one out', 'sat them out'
]
  .map((phrase) => phrase.split(' '))
  // The longest first: "didnt take that one", not "didnt take that".
  .sort((a, b) => b.length - a.length)
/** After those, words that end what they say: "passed on it tho", "didnt take it bc of news". */
const BACK_AFTER = set('tho|though|today|again|either|lol|smh|ngl|tbh|because|bc|cause|cuz|but|so|then|instead|however|and')
/** Words of a trade he did take: what stands with them is never what he did not take. */
const TAKEN_WORDS = set('took|taken|entered|entering|bought|sold|shorted|longed|filled|exited|covered|stopped|closed|went|jumped|hopped|reentered')

const phraseAt = (toks: Tok[], i: number, phrases: readonly string[][]): number =>
  phrases.find((phrase) => phrase.every((part, offset) => toks[i + offset]?.kind === 'word' && toks[i + offset]!.w === part && toks[i + offset]!.sentence === toks[i]!.sentence))?.length ?? 0
const breaks = (tok: Tok): boolean => (tok.kind === 'punct' && /^[,;]$/.test(tok.raw)) || (tok.kind === 'word' && UNREAL_ENDS.has(tok.w))

/** The tokens of the clause before `i` in its sentence, back to a comma, "but", "then" or the sentence's start. */
function clauseBefore(toks: Tok[], i: number): number[] {
  const out: number[] = []
  for (let k = i - 1; k >= 0 && toks[k]!.sentence === toks[i]!.sentence && !breaks(toks[k]!); k--) out.push(k)
  return out
}

/**
 * What "didnt take it" points back at: the words before it in its clause ("saw a long at 7390 and
 * passed on it"), and the clause before when those hold no fact ("saw a short at 6890 but passed on
 * it", "the judas at 9:35, didnt take it"). Never words that tell a trade he took or the copier.
 */
function toldBefore(toks: Tok[], i: number, facts: ReadonlySet<number>): number[] {
  let told = clauseBefore(toks, i)
  if (!told.some((k) => facts.has(k))) {
    const start = told.length > 0 ? told[told.length - 1]! : i
    // The comma or "but" that ends the clause before.
    if (start > 0 && toks[start - 1]!.sentence === toks[i]!.sentence) told = [...told, start - 1, ...clauseBefore(toks, start - 1)]
  }
  return told.some((k) => toks[k]!.kind === 'word' && (TAKEN_WORDS.has(toks[k]!.w) || COPIER.has(toks[k]!.w))) ? [] : told
}

/**
 * The tokens that stand in words of a trade not taken: from the trigger to the next comma, "but"
 * or sentence end, and what a "didnt take it" points back at.
 */
function unrealOf(toks: Tok[], facts: readonly Fact[]): Set<number> {
  const unreal = new Set<number>()
  const factToks = new Set(facts.map((fact) => fact.tok))
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    if (tok.kind !== 'word') continue
    const back = phraseAt(toks, i, BACK)
    const after = toks[i + back]
    if (back > 0 && (!after || after.sentence !== tok.sentence || after.kind === 'punct' || (after.kind === 'word' && BACK_AFTER.has(after.w)))) for (const k of toldBefore(toks, i, factToks)) unreal.add(k)
    const length = phraseAt(toks, i, UNREAL) || (clauseBefore(toks, i).some((k) => COPIER.has(toks[k]!.w)) ? 0 : phraseAt(toks, i, NOT_TAKEN))
    if (length === 0) continue
    let j = i + length
    for (; j < toks.length; j++) {
      const other = toks[j]!
      if (other.sentence !== tok.sentence || breaks(other)) break
      unreal.add(j)
    }
    i = j - 1
  }
  return unreal
}

/** Every fact of the write-up, in text order. */
export function factsOf(toks: Tok[], level: Level): Fact[] {
  const all = allFacts(toks, level)
  const unreal = unrealOf(toks, all)
  if (unreal.size === 0) return all
  // What he only thought of doing is no fill, no side and no time of a trade.
  return all.filter((fact) => !unreal.has(fact.tok))
}

function allFacts(toks: Tok[], level: Level): Fact[] {
  const facts: Fact[] = []
  const taken = new Set<number>()
  const same = (a: Tok | undefined, b: Tok): a is Tok => !!a && a.sentence === b.sentence
  const lifeBefore = (i: number): boolean => [1, 2, 3].some((back) => same(toks[i - back], toks[i]!) && LIFE_PREV.has(toks[i - back]!.w))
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
      if (UNIT_NEXT.has(nextWord) || UNIT_SUFFIX.has(tok.suffix)) return
      // "8 contracts", "8 micros", "sold 10 at", "long 8 at".
      if (tok.whole && value >= 1 && value <= 500) {
        if (same(next, tok) && next.kind === 'word' && (isContractNoun(next.w) || INSTRUMENT_WORDS.has(next.w))) {
          facts.push({ kind: 'size', tok: i, value })
          return
        }
        if (value <= 99 && SIZE_PREV.has(prevWord) && !CLOCK_NOUNS.has(nextWord)) {
          facts.push({ kind: 'size', tok: i, value })
          return
        }
      }
      // "at 930", "around 1002": a time written without its colon, when the word before says so.
      if (tok.whole && value >= 100 && value <= 2359 && value % 100 <= 59 && TIME_PREV.has(prevWord) && !CLOCK_NOUNS.has(nextWord) && !lifeBefore(i)) {
        const h = Math.floor(value / 100)
        facts.push({ kind: 'time', tok: i, min: h * 60 + (value % 100), fixed: h >= 13 || h === 0 })
      }
      return
    }
    if (tok.kind !== 'word') return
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
    // "a minute later", "same minute".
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
    if (/^(st|nd|rd|th)$/.test(tok.suffix) && nextIsNoun) facts.push({ kind: 'ordinal', tok: i, value: tok.value })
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
    // "Second, i waited": only at the head of a sentence, before "was", "i" or a mark.
    const opens = tok.sentenceFirst || tok.lineFirst || (!!prev && prev.kind === 'word' && (prev.w === 'the' || prev.w === 'my' || prev.w === 'that') && (prev.sentenceFirst || prev.lineFirst))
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

/** Words of a new start beginning at token `i`: how strong, or null. */
function cueAt(toks: Tok[], i: number): Cue {
  const tok = toks[i]!
  if (tok.kind !== 'word') return null
  const word = (offset: number): string => {
    const other = toks[i + offset]
    return other && other.sentence === tok.sentence && other.kind === 'word' ? other.w : ''
  }
  const next = word(1)
  if (REENTRY.has(tok.w)) return 'strong'
  if (tok.w === 're') {
    const after = toks[i + 1]?.raw === '-' ? word(2) : next
    if (RE_NEXT.has(after)) return 'strong'
  }
  if (AGAIN_HEADS.has(tok.w) && (next === 'again' || ((STRONG_SIDE[next] || next === 'in') && word(2) === 'again'))) return 'strong'
  if (tok.w === 'another' && (ANOTHER_NEXT.has(next) || ANOTHER_NEXT.has(word(2)))) return 'strong'
  if (tok.w === 'yet' && next === 'another') return 'strong'
  if (tok.w === 'one' && next === 'more' && ANOTHER_NEXT.has(word(2))) return 'strong'
  if ((tok.w === 'next' || tok.w === 'last' || tok.w === 'final') && NEXT_NOUNS.has(next) && (tok.w !== 'last' || next === 'trade')) return 'strong'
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

const CLOSING = /\b(?:stopped(?: \S+){0,2} out|got stopped|stop(?:ped)? out|for (?:a |the |small |tiny |quick )*(?:loss|win|profit|gain)|closed|exited|got out|cashed|covered|took profits?|tp hit|hit (?:my |the )?(?:tp|target|stop|sl)|stop hit|scratch(?:ed)?|break ?even|lost|loss|won|loser|winner)\b/
const TOOK = /\b(?:took|take|went|entered|enter|reentered|bought|sold|shorted|longed|scalped|traded|got in|jumped in|hopped in|filled)\b/
/** Words that turn to the day wherever they stand, and ones that do so only at the head of a sentence ("today was rough", "ended the day green"). */
const DAY_CUE = /\b(?:overall|all in all|lessons?|takeaways?|tomorrow|next time|note to self|going forward|moving forward|from now on|in total|total for)\b/
const DAY_HEAD = /^(?:\S+ ){0,3}(?:today|the day|this week|the week|day)\b/
const DAY_OPEN = /^(?:so |and |but )?(?:net|total|totals|pnl|ended|finished|all in|trades|wins|losses)\b/
/** What he will do, not what he did: a number in such words is no fact of a trade ("tomorrow i wait till 9:45"). */
const AHEAD = /\b(?:tomorrow|next time|going forward|moving forward|from now on|note to self|lessons?|takeaways?)\b/
const NOT_DAY = /\bof the (?:day|week)\b/
const MARKET = /\b(?:price|displace\w*|fvg|ifvg|sweep|swept|liquidity|highs?|lows?|candles?|setup|order ?block|ob|breaker|structure|consol\w*|reaction|reacted|reacting|imbalance|gap|bullish|bearish|trend|level|rejection|wick|killzone|macro|open|mss|bos|choch|smt|retrace\w*|pullback|bias)\b/

export function clausesOf(text: string, toks: Tok[], facts: Fact[]): Clause[] {
  if (toks.length === 0) return []
  const cut = new Map<number, Cue>()
  const factAt = new Map<number, Fact>()
  for (const fact of facts) if (!factAt.has(fact.tok)) factAt.set(fact.tok, fact)
  const open = (i: number, cue: Cue): void => {
    const had = cut.get(i)
    cut.set(i, had === 'strong' || cue === 'strong' ? 'strong' : had ?? cue)
  }
  const starts = (i: number): boolean => i === 0 || toks[i]!.sentenceFirst || toks[i]!.lineFirst || (toks[i - 1]!.kind === 'punct' && /^[,;]$/.test(toks[i - 1]!.raw))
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
    open(at, cue)
    lastCut = at
  })
  // A stretch with three prices and no cut: the third opens a new trade where an entry word leads up to it.
  const points = [...cut.keys()].sort((a, b) => a - b)
  points.forEach((start, index) => {
    const end = points[index + 1] ?? toks.length
    const prices = facts.filter((fact) => fact.kind === 'price' && !fact.level && fact.tok >= start && fact.tok < end)
    for (let k = 2; k < prices.length; k += 2) {
      const from = prices[k - 1]!.tok + 1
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
  const clauses: Clause[] = []
  order.forEach((t0, index) => {
    const t1 = order[index + 1] ?? toks.length
    const first = toks[t0]!
    const words = toks.slice(t0, t1).filter((tok) => tok.kind === 'word').map((tok) => tok.w).join(' ')
    const inside = AHEAD.test(words) ? [] : facts.filter((fact) => fact.tok >= t0 && fact.tok < t1)
    const sides = inside.filter((fact): fact is Extract<Fact, { kind: 'side' }> => fact.kind === 'side')
    const one = <K extends Fact['kind']>(kind: K): Extract<Fact, { kind: K }> | undefined => inside.find((fact): fact is Extract<Fact, { kind: K }> => fact.kind === kind)
    let entryWord = false
    for (let j = t0; j < t1 && !entryWord; j++) entryWord = entryStarter(toks, j, factAt)
    clauses.push({
      i: clauses.length, t0, t1, from: first.from, to: toks[t1 - 1]!.to, sentence: first.sentence,
      sentenceFirst: firstWordOfSentence(toks, t0),
      lineFirst: first.lineFirst, cue: cut.get(t0) ?? null,
      prices: inside.filter((fact): fact is Extract<Fact, { kind: 'price' }> => fact.kind === 'price'),
      times: inside.filter((fact): fact is Extract<Fact, { kind: 'time' }> => fact.kind === 'time'),
      size: one('size')?.value ?? null,
      side: sides.find((fact) => fact.strong)?.value ?? null,
      verb: sides.find((fact) => !fact.strong)?.value ?? null,
      fillVerb: sides.find((fact) => !fact.strong && inside.some((other) => (other.kind === 'price' || other.kind === 'size') && other.tok > fact.tok && other.tok <= fact.tok + 3))?.value ?? null,
      ordinal: one('ordinal')?.value ?? null,
      later: one('later')?.minutes ?? null,
      entryWord, closed: toks[t1 - 1]!.kind === 'punct', timeLed: inside[0]?.kind === 'time' && inside[0].tok === t0, took: TOOK.test(words),
      // A result in figures closes a trade too: "+5.75", "-$500".
      closing: CLOSING.test(words) || toks.slice(t0, t1).some((tok) => tok.kind === 'num' && (tok.mark === '+' || tok.mark === '-' || tok.mark === '−' || tok.mark === '$')), dayCue: DAY_CUE.test(words) || (firstWordOfSentence(toks, t0) && (DAY_OPEN.test(words) || (DAY_HEAD.test(words) && !NOT_DAY.test(words)))), market: MARKET.test(words), words
    })
  })
  return clauses
}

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
