/**
 * What a market read says, in crisp keys Q can compare: "Drew the range off the overnight high.
 * The 4 hour candle traded down into it, then closed over the 0.79. Triple top on the 15m, 4H FVG
 * below. Either price rips from here or it runs the internal liquidity first and heads lower."
 *
 *   readMarket(text)       the features and scenarios of a read, or null when it names none; stretches
 *                          he only asks in (`asked`) are 'expect' and make no scenario
 *   labelOf(key)           a key in plain words: "4H candle closed above fib 0.79"
 *   featureWeight(f)       how much a feature counts when two reads are compared
 *   overlap(a, b)          what two lists of features share, by weight
 *
 * A key is a name, then its timeframe after "@", then what it says after ":":
 *   gaps and blocks   fvg@4h, fvg@4h:below, fvg@4h:filled, ifvg@15m, bpr, ob@1h, breaker@4h, nwog, ndog
 *   liquidity         bsl, ssl, eqh@15m, eql, liq:internal, liq:external, sweep, sweep:level:london-low
 *   patterns          double-top@15m, triple-top@15m (a top adds eqh, a bottom eql), double-bottom, triple-bottom
 *   levels            level:onh, level:pdl, level:asia-high, level:london-low, level:midnight-open, level:ny-open ...
 *   range and fib     range, range:from-onh-to-london-low, fib:0.5, fib:0.62, fib:0.705, fib:0.79, ote,
 *                     premium, discount, equilibrium
 *   candle events     candle@4h:dip-into:range, candle@4h:close-above:fib:0.79, candle@1h:close-below:level:pdl,
 *                     candle@4h:wick-into:fvg@1h, candle@15m:reject:level:onh, candle@5m:displace-through:range
 *   structure         mss@5m, choch, bos, cisd, displacement@1m, smt
 *   expectations      expect:up, expect:down
 *   timeframes        tf:4h, one for each timeframe named
 *
 * Fib levels are read however they are written ("0.79", ".79", "79%", "the 79", "0.786"). A level
 * inside the OTE (0.62, 0.705, 0.79) is also the OTE, and 0.5 is equilibrium, so "closed above the
 * 0.79" and "closed above OTE" share what they mean.
 *
 * A feature is 'seen' (he noted it) or 'expect' (he expects, plans or wonders it). Everything after
 * an expectation word in a sentence is expected: either, expect, looking for, should, could,
 * might, will, going to, gonna, if, probably, I think ... until "but" or "however" turns back to
 * what happened. Move words (pump, rip, rally, squeeze, run, melt up / dump, flush, sell off,
 * drop, back down, go lower) count only there, as expect:up and expect:down, and each "or" of an
 * expectation is a scenario of its own: "or it runs the internal liquidity first and heads lower"
 * is { direction: 'down', via: ['sweep:liq:internal'] }. Something negated ("didn't close above",
 * "no FVG") is not read, and a sentence that teaches ("An order block is the last ...", lecture
 * notes) reads nothing.
 *
 * Plain diary lines read nothing either. A move counts only in a read about the market: one that
 * names something else, or whose sentence says who moves (price, the market, we, ES, NQ). A move
 * or a sweep that takes a plain object, in a sentence that names nothing of the market, is about
 * his day ("drop the kids off", "squeeze in a workout", "swept the kitchen floor"), and so are "a
 * run" and "my range of emotions". What the market takes is never plain: "squeeze the shorts",
 * "flush the longs", "dump the open", "NQ could tank the whole session", "4H FVG below, should
 * squeeze the bears out".
 *
 * Words only: no note, no speller. Written-out ICT terms come from `spelledOutTerms`.
 */
import { spelledOutTerms } from './tradingTerms'

export interface Feature {
  key: string
  label: string
  /** Where it is in the text. */
  from: number
  to: number
  mode: 'seen' | 'expect'
}

export interface Scenario {
  direction: 'up' | 'down' | null
  /** What it goes through on the way: keys, the less specific ones left out. */
  via: string[]
  from: number
  to: number
}

export interface MarketRead {
  features: Feature[]
  scenarios: Scenario[]
  /** Every timeframe named, in order: '4h', '15m', 'd'. */
  timeframes: string[]
}

// ---------------------------------------------------------------- words

interface Token {
  t: string
  from: number
  to: number
}

/** A decimal written ".79", a number (with its letters: "4h", "15m", "10am") or percent, a word, or a mark. */
const TOKEN = /(?<![\p{L}\p{N}.])\.\d+%?|\d+(?:[.:,]\d+)*%?\p{L}*|\p{L}[\p{L}\p{N}]*(?:['’]\p{L}+)*|[.!?;:\n,()—–]|(?<=\s)-(?=\s)/gu
/** "." ends a sentence, "," a part of one. */
const MARKS: Record<string, '.' | ','> = { '.': '.', '!': '.', '?': '.', ';': '.', '\n': '.', ',': ',', ':': ',', '(': ',', ')': ',', '—': ',', '–': ',', '-': ',' }
/** A written-out term as one word: "fair value gap" reads as "fvg", "breaker block" as "breaker". */
const TERM_WORDS: Record<string, string> = { BB: 'breaker' }

/** Words the rules below go by that he says without their last g as well ("sweepin the lows", "expectin a pump"): read with it. */
const WITH_G: ReadonlySet<string> = new Set(
  ('anticipating closing coming crashing dealing dipping displacing dropping dumping expanding expecting failing falling filling flushing going grabbing heading holding hoping hunting inverting looking melting mooning ' +
    'moving nothing opening planning pumping purging pushing raiding rallying reclaiming rejecting respecting ripping running selling squeezing sweeping taking tanking tapping targeting trading waiting watching wicking wishing').split(' ')
)

function tokenize(text: string): Token[] {
  const terms = spelledOutTerms(text)
  const out: Token[] = []
  let next = 0
  for (const match of text.matchAll(TOKEN)) {
    const from = match.index
    while (next < terms.length && terms[next]!.to <= from) next++
    const term = terms[next]
    if (term && from >= term.from) {
      if (out.at(-1)?.from !== term.from) out.push({ t: TERM_WORDS[term.code] ?? term.code.toLowerCase(), from: term.from, to: term.to })
      continue
    }
    const raw = match[0]
    // "London's low" reads as "London low".
    const word = MARKS[raw] ?? raw.toLowerCase().replace(/’/g, "'").replace(/'s$/, '')
    out.push({ t: WITH_G.has(`${word}g`) ? `${word}g` : word, from, to: from + raw.length })
  }
  return out
}

// ---------------------------------------------------------------- pieces

type Piece =
  | { kind: 'mark' | 'word'; t: string }
  | { kind: 'tf'; tf: string }
  | { kind: 'level'; id: string }
  | { kind: 'fib'; value: string }
  | { kind: 'gap'; id: string; side?: string }
  | { kind: 'liq'; id: string }
  | { kind: 'pattern'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'struct'; id: string }
  | { kind: 'sweep'; weak: boolean }
  | { kind: 'event'; event: string }
  | { kind: 'move'; dir: 'up' | 'down' }
  | { kind: 'candle' }
  | { kind: 'cue' }

type Chunk = Piece & { from: number; to: number }
type WordChunk = Chunk & { kind: 'word'; t: string }

/** The words around a match: the two before it and the one after it. */
interface Around {
  prev: string | undefined
  prev2: string | undefined
  next: string | undefined
}

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))

/** Before "15m" these make it a stretch of time, not a chart: "for 15m", "first 15m". */
const DURATION_BEFORE = set('for after within waited wait took lasted in over under about around every past first last next another only like than')
const DURATION_AFTER = set('later ago after before earlier')
/** After a decimal these make it a size or a result, not a fib level: "0.5 R", "0.5 contracts". */
const SIZE_AFTER = set('r rr x contract contracts lot lots pt pts point points tick ticks handle handles k')
const FIB_BEFORE = set('the above below under over into at to through from of near past beyond fib fibonacci between and or')
const FIB_AFTER = set('of fib fibonacci retracement retrace level line mark area zone')
const BARE_FIB_AFTER = new Set([...FIB_AFTER, 'and', 'or', 'to', 'but', 'then', 'again', 'too', 'as'])
/** What a level like the New York open must follow to be a price, not a time: "above the NY open". */
const LEVEL_BEFORE = set('above below under over into through to from reclaim reclaimed reclaiming swept sweep took tapped tap retest retested rejected rejecting off back')

const minutesTf = (minutes: number): string => (minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`)
const SPOKEN: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, thirty: 30, sixty: 60 }
const NAMED_TF: Record<string, string> = { hourly: '1h', daily: 'd', weekly: 'w', monthly: 'mo' }
const SESSIONS: Record<string, string> = { asia: 'asia', asian: 'asia', london: 'london', ldn: 'london', lon: 'london', ny: 'ny', nyc: 'ny', 'new york': 'ny' }
const FIB: Record<string, string> = { '5': '0.5', '50': '0.5', '618': '0.62', '62': '0.62', '61.8': '0.62', '705': '0.705', '70.5': '0.705', '786': '0.79', '79': '0.79', '78.6': '0.79' }
const GAPS: Record<string, string> = { imbalance: 'fvg', bisi: 'fvg', sibi: 'fvg', 'order block': 'ob', 'breaker block': 'breaker' }
const SIDES: Record<string, string> = { bullish: 'bull', bull: 'bull', bearish: 'bear', bear: 'bear', bisi: 'bull', sibi: 'bear' }
const CLOSES: Record<string, string> = { above: 'close-above', over: 'close-above', below: 'close-below', under: 'close-below', beneath: 'close-below', inside: 'close-inside', within: 'close-inside', in: 'close-inside', into: 'close-inside' }

const prevIs = (around: Around, words: ReadonlySet<string>): boolean => (around.prev !== undefined && words.has(around.prev)) || (around.prev === 'the' && around.prev2 !== undefined && words.has(around.prev2))

/** Each kind of piece, tried in this order on the same words. A builder may refuse (null). */
const PIECES: Array<[RegExp, (m: RegExpExecArray, around: Around) => Piece | null]> = [
  // Candle events first, so "swept into" and "dropped into" are not a sweep or a move.
  [
    /^(dipped|dips|dip|dipping|dropped|drops|dropping|traded|trades|trading|came|comes|coming|tapped|taps|tapping|pushed|pushes|pushing|ran|runs|running|swept|sweeps|sweeping|wicked|wicks|wick|wicking)(?: (?:down|back|up|right|straight|deep|all the way))* (?:into|in to)$/,
    (m) => ({ kind: 'event', event: m[1]!.startsWith('wick') ? 'wick-into' : 'dip-into' })
  ],
  [/^(?:closed|closes|close|closing)(?: (?:back|right|just|firmly|strongly|cleanly|well|decisively))* (above|over|below|under|beneath|inside|within|in|into)$/, (m) => ({ kind: 'event', event: CLOSES[m[1]!]! })],
  [/^(?:displaced|displaces|displacing|displacement)(?: (?:down|up|lower|higher))? (?:through|thru)$/, () => ({ kind: 'event', event: 'displace-through' })],
  [/^(?:rejected|rejects|rejecting|reject|rejection)(?: (?:from|off|at|of))?$/, () => ({ kind: 'event', event: 'reject' })],
  // Timeframes: "4h", "4 hour", "4-hour", "15m", "15 minute", "h4", "hourly", "four hour". Never "4 hours" or "15 minutes".
  [
    /^(?:(\d{1,3}) ?(m|min|minute|h|hr|hour)|(\d{1,2})(d|w)|([hm])(\d{1,3})|(hourly|daily|weekly|monthly)|(one|two|three|four|five|ten|fifteen|thirty|sixty) (minute|min|hour|hr))$/,
    (m, around) => {
      if ((around.prev && DURATION_BEFORE.has(around.prev)) || (around.next && DURATION_AFTER.has(around.next))) return null
      if (m[7]) return { kind: 'tf', tf: NAMED_TF[m[7]]! }
      if (m[3]) return { kind: 'tf', tf: m[4]! }
      const count = m[1] ? Number(m[1]) : m[6] ? Number(m[6]) : SPOKEN[m[8]!]!
      const unit = (m[2] ?? m[5] ?? m[9])!
      return count > 0 ? { kind: 'tf', tf: minutesTf(unit.startsWith('h') ? count * 60 : count) } : null
    }
  ],
  // Levels.
  [/^(onh|onl|pdh|pdl|pwh|pwl)s?$/, (m) => ({ kind: 'level', id: m[1]! })],
  [/^(asia|asian|london|ldn|lon|ny|nyc|new york)(?: am| pm)?(?: session)?(?: range)? (high|low)s?$/, (m) => ({ kind: 'level', id: `${SESSIONS[m[1]!]}-${m[2]}` })],
  [/^midnight (?:open|opening)(?: price)?$/, () => ({ kind: 'level', id: 'midnight-open' })],
  [/^(?:ny|nyc|new york|rth|cash|9:30|930|8:30|830) (?:open|opening)(?: price)?$/, (_m, around) => (prevIs(around, LEVEL_BEFORE) ? { kind: 'level', id: 'ny-open' } : null)],
  // Fib levels: "0.79", ".79", "0.786" (0.5 only beside a fib word: it is often a size); "79%", "79 percent"; "the 79".
  [
    /^0?\.(5|50|618|62|705|786|79)$/,
    (m, around) => {
      if (around.next && SIZE_AFTER.has(around.next)) return null
      const value = FIB[m[1]!]!
      if (value === '0.5' && !prevIs(around, FIB_BEFORE) && !(around.next && FIB_AFTER.has(around.next))) return null
      return { kind: 'fib', value }
    }
  ],
  [/^(50|61\.8|62|70\.5|78\.6|79)(?:%| percent)$/, (m, around) => (prevIs(around, FIB_BEFORE) || (around.next && FIB_AFTER.has(around.next)) ? { kind: 'fib', value: FIB[m[1]!]! } : null)],
  [/^(50|618|62|705|786|79)$/, (m, around) => (around.prev === 'the' && (!around.next || BARE_FIB_AFTER.has(around.next)) ? { kind: 'fib', value: FIB[m[1]!]! } : null)],
  // Gaps and blocks, with a side when one is said: "bullish FVG", "BISI".
  [
    /^(?:(bullish|bull|bearish|bear) )?(fvgs?|ifvgs?|imbalances?|bprs?|obs?|order blocks?|breakers?|breaker blocks?|nwogs?|ndogs?|bisi|sibi)$/,
    (m) => {
      const word = m[2]!.replace(/s$/, '')
      const side = SIDES[m[1] ?? m[2]!]
      return { kind: 'gap', id: GAPS[word] ?? word, ...(side ? { side } : {}) }
    }
  ],
  // Liquidity.
  [/^(?:relative )?(eqhs?|eqls?|equal highs|equal lows)$/, (m) => ({ kind: 'liq', id: m[1]!.startsWith('eqh') || m[1]!.endsWith('highs') ? 'eqh' : 'eql' })],
  [/^(bsl|ssl|buy stops|sell stops|buyside|sellside)$/, (m) => ({ kind: 'liq', id: m[1]!.startsWith('b') ? 'bsl' : 'ssl' })],
  [/^(?:irl|internal(?: range)? (?:liquidity|liq))$/, () => ({ kind: 'liq', id: 'liq:internal' })],
  [/^(?:erl|external(?: range)? (?:liquidity|liq))$/, () => ({ kind: 'liq', id: 'liq:external' })],
  // Patterns.
  [/^(double|triple) (top|bottom)(?:s|ped)?$/, (m) => ({ kind: 'pattern', id: `${m[1]}-${m[2]}` })],
  // Range, OTE, premium and discount.
  [/^ote(?: (?:range|zone|area|level|levels))?$/, () => ({ kind: 'zone', id: 'ote' })],
  [/^(premium|discount)(?: (?:array|arrays|zone|area|side))?$/, (m) => ({ kind: 'zone', id: m[1]! })],
  [/^equilibrium$/, () => ({ kind: 'zone', id: 'equilibrium' })],
  [/^(?:dealing |trading )?ranges?$/, () => ({ kind: 'zone', id: 'range' })],
  // Structure.
  [/^(mss|choch|bos|cisd|smt)(?: divergence)?$/, (m) => ({ kind: 'struct', id: m[1]! })],
  [/^(?:displacement|displaced|displacing|displaces)$/, () => ({ kind: 'struct', id: 'displacement' })],
  // Sweeps. A grab, a raid or a purge needs what it took after it.
  [/^(?:liquidity )?(?:sweep|sweeps|swept|sweeping)$/, () => ({ kind: 'sweep', weak: false })],
  [/^(liquidity )?(?:raid|raids|raided|raiding|purge|purges|purged|purging|grab|grabs|grabbed|grabbing)$/, (m) => ({ kind: 'sweep', weak: !m[1] })],
  [/^stop (?:hunt|hunted|hunting|run)$/, () => ({ kind: 'sweep', weak: false })],
  [/^(?:took|take|takes|taking|taken) out$/, () => ({ kind: 'sweep', weak: true })],
  [/^(?:ran|run|runs|running) (?:the )?stops$/, () => ({ kind: 'sweep', weak: false })],
  // Moves: what an expectation says price does.
  [/^(?:go|goes|going|head|heads|heading|push|pushes|pushing|trade|trades|move|moves|moving|expand|expands|expanding|run|runs|running|come|comes|coming)(?: (?:back|right|straight))? (up|higher|down|lower)$/, (m) => ({ kind: 'move', dir: m[1] === 'up' || m[1] === 'higher' ? 'up' : 'down' })],
  [/^(?:melt|melts|melting) up$/, () => ({ kind: 'move', dir: 'up' })],
  [/^(?:sell|sells|selling|sold) off$/, () => ({ kind: 'move', dir: 'down' })],
  [/^(?:back down|lower prices?)$/, () => ({ kind: 'move', dir: 'down' })],
  [/^higher prices?$/, () => ({ kind: 'move', dir: 'up' })],
  [/^(?:pump|pumps|pumping|rip|rips|ripping|rally|rallies|rallying|squeeze|squeezes|squeezing|moon|mooning)$/, () => ({ kind: 'move', dir: 'up' })],
  [/^(?:dump|dumps|dumping|flush|flushes|flushing|tank|tanks|tanking|crash|crashes|crashing|drop|drops|dropping|selloff|fall|falls|falling)$/, () => ({ kind: 'move', dir: 'down' })],
  // "Run" as a move, never "a run" (go for a run).
  [/^(?:run|runs)$/, (_m, around) => ((around.next && /^(?:on|the|through|into|stops|out)$/.test(around.next)) || /^(?:a|an|the)$/.test(around.prev ?? '') ? null : { kind: 'move', dir: 'up' })],
  [/^(?:candle|candles|candlestick|candlesticks)$/, () => ({ kind: 'candle' })],
  // What makes the rest of a sentence an expectation.
  [/^(?:going to|gonna|wanted|hoped for|looking for|look for|want to see|wanna see|waiting for|wait for|watching for|watch for|next time|in case|i think|i thought|i believe|i feel like)$/, () => ({ kind: 'cue' })],
  [
    /^(?:either|if|expect|expects|expecting|expected|expectation|should|could|might|would|will|likely|probably|possibly|maybe|perhaps|potential|potentially|possible|anticipate|anticipating|anticipated|hoping|hope|hopefully|plan|planning|targeting|always|whenever|unless|must)$/,
    () => ({ kind: 'cue' })
  ],
  [/^\p{L}+'ll$/u, () => ({ kind: 'cue' })],
  [/^may$/, (_m, around) => (around.prev && /^(?:we|it|price|market|they|this|that|i|es|nq|there)$/.test(around.prev) ? { kind: 'cue' } : null)]
]

/** Whether any piece could start with these words: one test before the list is walked. */
const ANY_PIECE = new RegExp(PIECES.map(([pattern]) => `(?:${pattern.source})`).join('|'), 'u')

/** The same of a longer run: does any piece stand at its head? */
const ANY_HEAD = new RegExp(PIECES.map(([pattern]) => `(?:${pattern.source.replace(/\$$/, '(?= |$)')})`).join('|'), 'u')

/** The longest run of words read as one piece. */
const LOOK = 6

const isMark = (token: Token | undefined): boolean => token?.t === '.' || token?.t === ','

/** The text's pieces: marks, words and what each run of words names, the longest run first. */
function chunksOf(tokens: Token[]): Chunk[] {
  const out: Chunk[] = []
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]!
    if (isMark(token)) {
      out.push({ kind: 'mark', t: token.t, from: token.from, to: token.to })
      i++
      continue
    }
    let end = i
    while (end < tokens.length && end - i < LOOK && !isMark(tokens[end])) end++
    const word = (at: number): string | undefined => (at >= 0 && at < tokens.length && !isMark(tokens[at]) ? tokens[at]!.t : undefined)
    let found: Chunk | null = null
    // The longest run of words; every shorter one is how it starts.
    let longest = ''
    const ends: number[] = []
    for (let k = i; k < end; k++) ends.push((longest += k > i ? ` ${tokens[k]!.t}` : tokens[k]!.t).length)
    for (let length = ANY_HEAD.test(longest) ? end - i : 0; length > 0 && !found; length--) {
      const words = longest.slice(0, ends[length - 1])
      if (!ANY_PIECE.test(words)) continue
      const around = { prev: word(i - 1), prev2: word(i - 1) === undefined ? undefined : word(i - 2), next: word(i + length) }
      for (const [pattern, build] of PIECES) {
        const match = pattern.exec(words)
        const piece = match ? build(match, around) : null
        if (piece) {
          found = { ...piece, from: token.from, to: tokens[i + length - 1]!.to }
          i += length
          break
        }
      }
    }
    if (found) out.push(found)
    else {
      out.push({ kind: 'word', t: token.t, from: token.from, to: token.to })
      i++
    }
  }
  return out
}

// ---------------------------------------------------------------- reading a sentence

/** Words that make what follows them untrue: "didn't close above", "no FVG", "failed to sweep". */
const NEGATIONS = set("no not didn't didnt never without hasn't hasnt haven't havent wasn't wasnt weren't isn't isnt doesn't doesnt don't dont won't wont can't cant nothing failed fails failing none")
/** Small words skipped when looking for what a word is about. */
const SKIP = set('the a an any this that these those its our my to of')
/** Where looking for what a verb acted on stops. */
const STOPS = set('and then but or so because before after while which when as until')
/** After "but" what happened is told again. */
const CONTRASTS = set('but however instead although though yet whereas')
/** Who did something, when it is not a candle: "price closed above", "we swept". "It" is the last candle. */
const SUBJECTS = set('price market we es nq mes mnq spx it that which they')
const CARRIED = set('it that which')
/** A sentence that teaches rather than reads: "An order block is the last opposing candle ...". */
const TEACHES = set('is are means mean refers forms form happens occurs represents')
const TEACHES_ALONE = set('means mean refers forms form happens occurs represents')
const DEFINES = set('a an the when where what basically just simply')
const STUDY = set('lecture lectures lesson lessons course courses mentorship episode episodes chapter chapters definition definitions defined glossary podcast webinar youtube textbook')
/** A gap's state: "the 4H FVG got filled", "respected the 15m FVG". */
const STATES: Record<string, string> = {
  filled: 'filled',
  fill: 'filled',
  fills: 'filled',
  filling: 'filled',
  respected: 'respected',
  respecting: 'respected',
  respects: 'respected',
  held: 'respected',
  holding: 'respected',
  holds: 'respected',
  inverted: 'inverted',
  inverting: 'inverted',
  inverts: 'inverted',
  inversed: 'inverted'
}
const BELOW = set('below under underneath beneath')
const ABOVE = set('above over')
const ON = set('on in')
const FROM = set('from between')
const TO = set('to and')
const TO_BE = set('to be')
const OR = set('or')
const JOINS = set('either or and')
const BEFORE_SWEPT = set('got was were been is are had has just finally already get gets')
/** "Almost swept pdl", "pdl nearly got swept": it was not. */
const NEARLY = set('almost nearly')
/** "Need pdl swept first", "wish pdl got swept": what he waits for or would have liked. */
const WISHED = set('need needs needed wish wished wishing')
/** "swept the highs": the buy stops above them. */
const SWEPT: Record<string, string> = { highs: 'bsl', high: 'bsl', lows: 'ssl', low: 'ssl' }
/** Words that took liquidity when it follows them at once: "took the London low", "ran the highs", "ran on the ONH". */
const TAKES = set('took take takes taking taken ran run runs running raided cleared clears')
/** What he takes off is his trade: "took it off", "took half off". */
const CLOSED = set('it half some most rest one all that the my a')
const OFF = set('off')
/** A level inside the OTE. */
const OTE_LEVELS = set('0.62 0.705 0.79')
/** Who moves, when a sentence says the market does: "price rips", "we dump". */
const MOVERS = set('price market we es nq mes mnq spx')
/** Who moves that can only be the market ("we" can be him and the kids). */
const MARKET_MOVERS = set('price market es nq mes mnq spx')
/** What a sentence names that is the market's own: a timeframe, a level, a fib, a gap, liquidity, a pattern, a zone, structure, a candle and what it did. */
const MARKET_KINDS: ReadonlySet<string> = set('tf level fib gap liq pattern zone struct event candle')
/** What comes before a plain object: "drop the kids off", "squeeze in a workout", "swept the kitchen floor". */
const PARTICLES = set('in off by out')
const ARTICLES = set('the a an my our his her their your some')
/** What a move or a sweep takes as its object in a read: "pump the market", "flush the lows", "squeeze the shorts", "dump the open", "swept the high of the day" (hod). */
const MARKET_OBJECTS = set('market price highs lows high low hod lod level levels stops liquidity shorts longs bulls bears buyers sellers bids offers buy sell open close session')
/** "My range of emotions": his own, not a price range. */
const OWNERS = set('my his her your their')
const OF = set('of')

const isWord = (chunk: Chunk | undefined, words: ReadonlySet<string>): chunk is WordChunk => chunk?.kind === 'word' && words.has(chunk.t)

interface Found {
  key: string
  from: number
  to: number
  mode: 'seen' | 'expect'
  /** The piece it was read at, in its sentence. */
  at: number
  /** A move in a sentence that does not say who moves: it counts only in a read that names something else. */
  alone?: boolean
}

/**
 * What carries from one sentence to the next: the last candle's timeframe ("it closed above"), the
 * last thing named ("closed above it"), and the last area named (a range, a gap, the OTE: what a
 * candle "dipped into").
 */
interface Carry {
  candleTf: string | null
  target: string | null
  area: string | null
}

/** A sentence that teaches: "An FVG is a three candle pattern", "Order blocks are the last ...", lecture notes. */
function teaches(chunks: Chunk[]): boolean {
  if (chunks.some((c) => isWord(c, STUDY))) return true
  const first = chunks.findIndex((c) => c.kind !== 'mark' && !isWord(c, SKIP))
  const lead = chunks[first]
  const verb = chunks[first + 1]
  const concept = lead?.kind === 'gap' || lead?.kind === 'pattern' || lead?.kind === 'struct' || lead?.kind === 'liq'
  if (!concept || !isWord(verb, TEACHES)) return false
  const article = chunks[first - 1]
  if (article && !isWord(article, set('a an'))) return false
  return TEACHES_ALONE.has(verb.t) || isWord(chunks[first + 2], DEFINES)
}

function readSentence(chunks: Chunk[], carry: Carry, scenarios: Scenario[], asked: ReadonlyArray<{ from: number; to: number }>): Found[] {
  const found: Found[] = []
  if (teaches(chunks)) return found

  // Seen until an expectation word, expected from there until "but".
  const modes: Array<'seen' | 'expect'> = []
  let mode: 'seen' | 'expect' = 'seen'
  for (const chunk of chunks) {
    if (chunk.kind === 'cue') mode = 'expect'
    else if (isWord(chunk, CONTRASTS)) mode = 'seen'
    modes.push(mode)
  }
  // "Did we sweep PDH yet?": he wonders it, and names nowhere price goes.
  const wondered = chunks.map((chunk) => asked.some((span) => chunk.to > span.from && chunk.from < span.to))
  wondered.forEach((one, i) => void (one && (modes[i] = 'expect')))

  const negated = (i: number): boolean => {
    for (let j = i - 1, words = 0; j >= 0 && words < 3; j--) {
      const chunk = chunks[j]!
      // A negation before a verb belongs to the verb: "didn't close above the 0.79" still names the 0.79.
      if (chunk.kind === 'mark' || chunk.kind === 'event' || chunk.kind === 'sweep' || chunk.kind === 'move') return false
      if (isWord(chunk, NEGATIONS)) return true
      if (!isWord(chunk, SKIP)) words++
    }
    return false
  }

  /** The timeframe a run of words is about: "4H FVG", "4H unfilled FVG", "triple top on the 15m". */
  const tfOf = (i: number): string | null => {
    const before = chunks[i - 1]
    if (before?.kind === 'tf') return before.tf
    const twoBefore = chunks[i - 2]
    if (before?.kind === 'word' && !STOPS.has(before.t) && !SKIP.has(before.t) && twoBefore?.kind === 'tf') return twoBefore.tf
    return tfAfter(i)
  }
  /** "... on the 15m", "... in the 5 minute". */
  const tfAfter = (i: number): string | null => {
    for (let j = i + 1; j < chunks.length && j <= i + 4; j++) {
      const chunk = chunks[j]!
      if (chunk.kind !== 'word' && chunk.kind !== 'tf') return null
      if (isWord(chunk, ON)) {
        const at = isWord(chunks[j + 1], SKIP) ? chunks[j + 2] : chunks[j + 1]
        return at?.kind === 'tf' ? at.tf : null
      }
    }
    return null
  }
  /** A timeframe followed by what it names ("4H FVG") belongs to that, not to a candle. */
  const namesSomething = (i: number): boolean => {
    const named = (c: Chunk | undefined): boolean => c?.kind === 'gap' || c?.kind === 'pattern' || c?.kind === 'struct' || c?.kind === 'liq'
    const next = chunks[i + 1]
    return named(next) || (next?.kind === 'word' && named(chunks[i + 2]))
  }

  /** The key of a piece that can be named or acted on: a gap, a level, a fib, a zone ... */
  const keyAt = (i: number): string | null => {
    const chunk = chunks[i]!
    const withTf = (name: string): string => {
      const tf = tfOf(i)
      return tf ? `${name}@${tf}` : name
    }
    switch (chunk.kind) {
      case 'gap':
      case 'pattern':
      case 'struct':
        return withTf(chunk.id)
      case 'liq':
        return chunk.id === 'eqh' || chunk.id === 'eql' ? withTf(chunk.id) : chunk.id
      case 'level':
        return `level:${chunk.id}`
      case 'fib':
        return `fib:${chunk.value}`
      case 'zone':
        return chunk.id
      default:
        return null
    }
  }

  /** What a verb at `i` acted on: the next thing named before the sentence turns ("and", "then", a comma), within `reach` other words. */
  const targetAfter = (i: number, sweeping: boolean, reach: number, into = false): { key: string; at: number } | null => {
    for (let j = i + 1, words = 0; j < chunks.length; j++) {
      const chunk = chunks[j]!
      if (chunk.kind === 'mark' || chunk.kind === 'event' || chunk.kind === 'sweep' || chunk.kind === 'move' || chunk.kind === 'cue') return null
      if (chunk.kind === 'tf' && !namesSomething(j)) return null
      const key = keyAt(j)
      if (key) return { key, at: j }
      if (chunk.kind !== 'word') continue
      // "Pdl swept not pdh": the other one was not.
      if (STOPS.has(chunk.t) || (sweeping && NEGATIONS.has(chunk.t))) return null
      if (sweeping && SWEPT[chunk.t]) return { key: SWEPT[chunk.t]!, at: j }
      if (chunk.t === 'it' || chunk.t === 'them') {
        const named = (into && carry.area) || carry.target
        return named ? { key: named, at: j } : null
      }
      if (!SKIP.has(chunk.t) && ++words > reach) return null
    }
    return null
  }

  /** The candle's timeframe for a verb at `i`: "the 4H candle dipped", "the 4H closed"; "it", or no one, is the last candle. */
  const candleTf = (i: number): string | null => {
    for (let j = i - 1; j >= 0; j--) {
      const chunk = chunks[j]!
      if (chunk.kind === 'tf' && !namesSomething(j)) return chunk.tf
      if (chunk.kind === 'candle') {
        const before = chunks[j - 1]
        return before?.kind === 'tf' ? before.tf : carry.candleTf
      }
      if (isWord(chunk, SUBJECTS)) return CARRIED.has(chunk.t) ? carry.candleTf : null
    }
    return carry.candleTf
  }

  const add = (key: string, i: number, to = chunks[i]!.to): void => {
    found.push({ key, from: chunks[i]!.from, to, mode: modes[i]!, at: i })
  }

  /**
   * The sentence is about the market whatever a move or a sweep in it takes: it names something of
   * the market's ("4H FVG below, should squeeze the shorts"), says the market moves ("NQ could
   * tank the whole session"), or sweeps something ("could drop off a cliff after the sweep of the lows").
   */
  let market: boolean | undefined
  const aboutMarket = (): boolean =>
    (market ??= chunks.some((chunk, k) => MARKET_KINDS.has(chunk.kind) || isWord(chunk, MARKET_MOVERS) || (chunk.kind === 'sweep' && targetAfter(k, true, 4) !== null)))
  /** A plain object after the word at `i`, in a sentence about something else: "drop the kids", "squeeze in a workout", "swept the kitchen floor". */
  const plainObject = (i: number): boolean => {
    const j = isWord(chunks[i + 1], PARTICLES) ? i + 2 : i + 1
    const object = chunks[j + 1]
    return isWord(chunks[j], ARTICLES) && object?.kind === 'word' && !MARKET_OBJECTS.has(object.t) && !aboutMarket()
  }
  const moverSaid = chunks.some((chunk) => isWord(chunk, MOVERS))

  /** "4H FVG below", "FVG right under us". */
  const sideOf = (i: number): string | null => {
    for (let j = i + 1; j < chunks.length && j <= i + 3; j++) {
      const chunk = chunks[j]!
      if (chunk.kind !== 'word') return null
      if (BELOW.has(chunk.t)) return 'below'
      if (ABOVE.has(chunk.t)) return 'above'
    }
    return null
  }
  /** "the 4H FVG got filled", "respected the 15m FVG". */
  const stateOf = (i: number): string | null => {
    for (let j = i + 1; j < chunks.length && j <= i + 5; j++) {
      const chunk = chunks[j]!
      if (chunk.kind === 'tf') continue
      if (chunk.kind !== 'word' || STOPS.has(chunk.t)) break
      if (STATES[chunk.t]) return STATES[chunk.t]!
    }
    for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
      const chunk = chunks[j]!
      if (chunk.kind === 'tf') continue
      if (chunk.kind !== 'word' || STOPS.has(chunk.t)) break
      if (STATES[chunk.t]) return STATES[chunk.t]!
    }
    return null
  }
  /** "a range from the overnight high to the London low", "overnight high to London low range". */
  const anchorsOf = (i: number): [string, string] | null => {
    const level = (j: number): [string, number] | null => {
      const at = isWord(chunks[j], SKIP) ? j + 1 : j
      const chunk = chunks[at]
      return chunk?.kind === 'level' ? [chunk.id, at] : null
    }
    if (isWord(chunks[i + 1], FROM)) {
      const a = level(i + 2)
      const b = a && isWord(chunks[a[1] + 1], TO) ? level(a[1] + 2) : null
      if (a && b) return [a[0], b[0]]
    }
    const back = isWord(chunks[i - 1], SKIP) ? i - 2 : i - 1
    const b = chunks[back]
    if (b?.kind === 'level' && isWord(chunks[back - 1], TO)) {
      const a = chunks[isWord(chunks[back - 2], SKIP) ? back - 3 : back - 2]
      if (a?.kind === 'level') return [a.id, b.id]
    }
    return null
  }

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!
    if (chunk.kind === 'tf') {
      add(`tf:${chunk.tf}`, i)
      continue
    }
    if (chunk.kind === 'mark' || chunk.kind === 'cue' || chunk.kind === 'candle' || negated(i)) continue
    if (chunk.kind === 'move') {
      if (modes[i] === 'expect' && !plainObject(i)) {
        add(`expect:${chunk.dir}`, i)
        if (!moverSaid) found.at(-1)!.alone = true
      }
      continue
    }
    if (chunk.kind === 'event') {
      const target = targetAfter(i, false, 4, /into|inside/.test(chunk.event))
      if (!target) continue
      const tf = candleTf(i) ?? tfAfter(target.at)
      const head = tf ? `candle@${tf}` : 'candle'
      const to = chunks[target.at]!.to
      add(`${head}:${chunk.event}:${target.key}`, i, to)
      if (target.key.startsWith('fib:') && OTE_LEVELS.has(target.key.slice(4))) add(`${head}:${chunk.event}:ote`, i, to)
      if (chunk.event === 'displace-through') add(tf ? `displacement@${tf}` : 'displacement', i)
      if (tf) carry.candleTf = tf
      continue
    }
    // "Took it off 7311", "took half off": his own trade, closed.
    const closes = isWord(chunk, TAKES) && [2, 3].some((step) => isWord(chunks[i + step], OFF)) && isWord(chunks[i + 1], CLOSED)
    if ((chunk.kind === 'sweep' || isWord(chunk, TAKES)) && !closes) {
      let target = targetAfter(i, true, chunk.kind === 'sweep' ? 4 : 1)
      // "the Asia low got swept": what it took comes first.
      if (!target && chunk.kind === 'sweep') {
        let j = i - 1
        while (j >= 0 && isWord(chunks[j], BEFORE_SWEPT)) j--
        const before = chunks[j]
        const key = before && (before.kind === 'level' || before.kind === 'liq') ? keyAt(j) : null
        if (key) target = { key, at: j }
      }
      const taken = target ? chunks[target.at]!.kind : null
      if (chunk.kind === 'word' && taken !== 'level' && taken !== 'liq' && taken !== 'word') continue
      if (chunk.kind === 'sweep' && !target && (chunk.weak || plainObject(i))) continue
      if (chunk.kind === 'sweep') {
        let j = i - 1
        while (isWord(chunks[j], BEFORE_SWEPT) || isWord(chunks[j], TO_BE)) j--
        if (isWord(chunks[j], NEARLY)) continue
        if (chunks[j]?.kind === 'level' || chunks[j]?.kind === 'liq') j--
        while (isWord(chunks[j], SKIP)) j--
        if (isWord(chunks[j], WISHED)) modes[i] = 'expect'
      }
      add('sweep', i)
      if (target) add(`sweep:${target.key}`, i, Math.max(chunks[target.at]!.to, chunk.to))
      continue
    }
    const key = keyAt(i)
    if (!key || (key === 'range' && isWord(chunks[i - 1], OWNERS) && isWord(chunks[i + 1], OF))) continue
    carry.target = key
    if (chunk.kind === 'gap' || chunk.kind === 'zone') carry.area = key
    add(key, i)
    if (chunk.kind === 'gap') {
      const side = chunk.side ?? sideOf(i)
      if (side) add(`${key}:${side}`, i)
      const state = stateOf(i)
      if (state) add(`${key}:${state}`, i)
    } else if (chunk.kind === 'pattern') {
      add(key.replace(chunk.id, chunk.id.endsWith('top') ? 'eqh' : 'eql'), i)
    } else if (chunk.kind === 'fib') {
      if (OTE_LEVELS.has(chunk.value)) add('ote', i)
      if (chunk.value === '0.5') add('equilibrium', i)
    } else if (chunk.kind === 'zone' && chunk.id === 'range') {
      const anchors = anchorsOf(i)
      if (anchors) add(`range:from-${anchors[0]}-to-${anchors[1]}`, i)
    }
  }

  // Each "or" of an expectation is a scenario: its direction, and what it goes through.
  const scenarioOf = (from: number, to: number): Scenario | null => {
    let direction: 'up' | 'down' | null = null
    for (let i = from; i < to; i++) {
      const chunk = chunks[i]!
      if (chunk.kind === 'move' && !negated(i) && !plainObject(i)) direction = chunk.dir
    }
    const keys = [...new Set(found.filter((f) => f.at >= from && f.at < to && f.mode === 'expect' && !/^(?:expect|tf):/.test(f.key)).map((f) => f.key))]
    const via = keys.filter((k) => !keys.some((other) => other !== k && (other.startsWith(`${k}:`) || other.startsWith(`${k}@`) || other.endsWith(`:${k}`))))
    if (!direction && via.length === 0) return null
    const words = chunks.slice(from, to).filter((c) => c.kind !== 'mark' && !isWord(c, JOINS))
    while (words.length > 1 && words[0]!.kind === 'cue') words.shift()
    return { direction, via, from: (words[0] ?? chunks[from]!).from, to: (words.at(-1) ?? chunks[to - 1]!).to }
  }
  let start = -1
  for (let i = 0; i <= chunks.length; i++) {
    const inScope = i < chunks.length && modes[i] === 'expect' && !wondered[i]
    const splits = inScope && isWord(chunks[i], OR)
    if (start >= 0 && (!inScope || splits)) {
      const scenario = scenarioOf(start, i)
      if (scenario) scenarios.push(scenario)
      start = -1
    }
    if (inScope && start < 0) start = splits ? i + 1 : i
  }
  return found
}

/** A quick look for anything a read could name, so a note of plain words costs next to nothing. */
const MARKET_WORDS =
  /fvg|ifvg|imbalance|order block|\bobs?\b|breaker|bpr|nwog|ndog|bisi|sibi|liquidity|\b(?:irl|erl|bsl|ssl|eq[hl]s?|on[hl]|pd[hl]|pw[hl]|ote|mss|choch|bos|cisd|smt)\b|equal|swe[ep]|raid|purge|grab|stop|took out|double|triple|high|low|open|range|\.\d|\d%|percent|the (?:50|62|705|79)\b|premium|discount|equilibrium|displac|structure|candle|clos|dip|wick|reject|fair value|gap|optimal|pump|dump|\brip|rall|squeez|melt|flush|sell|drop|tank|crash|\brun|down|\bup\b|fall|moon/i

/** The features and scenarios of a read; null when it names no gap, level, pattern, candle close or other market feature. */
export function readMarket(text: string, asked: ReadonlyArray<{ from: number; to: number }> = []): MarketRead | null {
  if (!MARKET_WORDS.test(text)) return null
  const chunks = chunksOf(tokenize(text))
  const found: Found[] = []
  const scenarios: Scenario[] = []
  const carry: Carry = { candleTf: null, target: null, area: null }
  let start = 0
  for (let i = 0; i <= chunks.length; i++) {
    const chunk = chunks[i]
    if (chunk && !(chunk.kind === 'mark' && chunk.t === '.')) continue
    if (i > start) found.push(...readSentence(chunks.slice(start, i), carry, scenarios, asked))
    start = i + 1
  }
  // A move alone counts only in a read that names something else.
  const named = found.some((f) => !f.alone && !f.key.startsWith('tf:'))
  // One feature per key, in the order first read; seen beats expected.
  const byKey = new Map<string, Feature>()
  for (const f of named ? found : found.filter((f) => !f.alone)) {
    const known = byKey.get(f.key)
    if (!known || (known.mode === 'expect' && f.mode === 'seen')) byKey.set(f.key, { key: f.key, label: labelOf(f.key), from: f.from, to: f.to, mode: f.mode })
  }
  const features = [...byKey.values()].sort((a, b) => a.from - b.from)
  if (!features.some((f) => !f.key.startsWith('tf:'))) return null
  const timeframes = features.filter((f) => f.key.startsWith('tf:')).map((f) => f.key.slice(3))
  return { features, scenarios, timeframes }
}

// ---------------------------------------------------------------- labels

const TF_NAMES: Record<string, string> = { d: 'Daily', w: 'Weekly', mo: 'Monthly' }
/** "4H", "15m", "Daily". */
export const tfLabel = (tf: string): string => TF_NAMES[tf] ?? (tf.endsWith('h') ? tf.toUpperCase() : tf)
const NAMES: Record<string, string> = {
  fvg: 'FVG',
  ifvg: 'IFVG',
  bpr: 'BPR',
  ob: 'order block',
  breaker: 'breaker',
  nwog: 'NWOG',
  ndog: 'NDOG',
  bsl: 'buy-side liquidity',
  ssl: 'sell-side liquidity',
  eqh: 'equal highs',
  eql: 'equal lows',
  'liq:internal': 'internal liquidity',
  'liq:external': 'external liquidity',
  'double-top': 'double top',
  'triple-top': 'triple top',
  'double-bottom': 'double bottom',
  'triple-bottom': 'triple bottom',
  onh: 'overnight high',
  onl: 'overnight low',
  pdh: 'previous day high',
  pdl: 'previous day low',
  pwh: 'previous week high',
  pwl: 'previous week low',
  'asia-high': 'Asia high',
  'asia-low': 'Asia low',
  'london-high': 'London high',
  'london-low': 'London low',
  'ny-high': 'New York high',
  'ny-low': 'New York low',
  'midnight-open': 'midnight open',
  'ny-open': 'New York open',
  range: 'range',
  ote: 'OTE',
  premium: 'premium',
  discount: 'discount',
  equilibrium: 'equilibrium',
  mss: 'MSS',
  choch: 'CHoCH',
  bos: 'BOS',
  cisd: 'CISD',
  smt: 'SMT',
  displacement: 'displacement'
}
const EVENTS: Record<string, string> = {
  'dip-into': 'dipped into',
  'wick-into': 'wicked into',
  'close-above': 'closed above',
  'close-below': 'closed below',
  'close-inside': 'closed inside',
  reject: 'rejected',
  'displace-through': 'displaced through'
}
const DETAILS: Record<string, string> = { bull: '(bullish)', bear: '(bearish)' }

/** A key in words, as it would sit inside a sentence: "4H FVG below", "sweep of internal liquidity". */
function phrase(key: string): string {
  if (NAMES[key]) return NAMES[key]
  const { name, tf, detail } = keyParts(key)
  const time = tf ? `${tfLabel(tf)} ` : ''
  switch (name) {
    case 'level':
      return NAMES[detail] ?? detail
    case 'fib':
      return `fib ${detail}`
    case 'tf':
      return tfLabel(detail)
    case 'expect':
      return detail === 'up' ? 'expecting higher' : 'expecting lower'
    case 'sweep':
      return detail ? `sweep of ${phrase(detail)}` : 'liquidity sweep'
    case 'range': {
      const [, a, b] = /^from-(.+)-to-(.+)$/.exec(detail) ?? []
      return a && b ? `range from ${phrase(`level:${a}`)} to ${phrase(`level:${b}`)}` : 'range'
    }
    case 'candle': {
      const [event, ...target] = detail.split(':')
      return `${time}candle ${EVENTS[event!] ?? event} ${phrase(target.join(':'))}`
    }
    default:
      return `${time}${NAMES[name] ?? name}${detail ? ` ${DETAILS[detail] ?? detail}` : ''}`
  }
}

/** The plain words for a key: "4H FVG below", "15m triple top", "4H candle closed above fib 0.79". */
export function labelOf(key: string): string {
  const words = phrase(key)
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// ---------------------------------------------------------------- comparing

/** Remembered: comparing the reads of a year asks for the same few keys very many times. */
const partsOf = new Map<string, { name: string; tf: string | null; detail: string }>()
/** A key's parts: "candle@4h:close-above:fib:0.79" is candle, 4h and "close-above:fib:0.79". */
export function keyParts(key: string): { name: string; tf: string | null; detail: string } {
  let parts = partsOf.get(key)
  if (!parts) {
    const match = /^([^@:]+)(?:@([^:]+))?(?::(.*))?$/.exec(key)
    parts = { name: match?.[1] ?? key, tf: match?.[2] ?? null, detail: match?.[3] ?? '' }
    if (partsOf.size < 5000) partsOf.set(key, parts)
  }
  return parts
}

const HEAVY = set('double-top triple-top double-bottom triple-bottom candle')
const LIGHT = set('expect tf mss choch bos cisd smt displacement')

/**
 * How much a feature counts: patterns and candle events 3; gaps and blocks, liquidity, levels,
 * fib and range 2; structure, expectations and a bare timeframe 1. Anything only expected counts 1.
 */
export function featureWeight(feature: Pick<Feature, 'key' | 'mode'>): number {
  const { name } = keyParts(feature.key)
  if (feature.mode === 'expect' || LIGHT.has(name)) return 1
  return HEAVY.has(name) ? 3 : 2
}

/** Two keys name the same thing: the same name and detail, and the same timeframe unless one names none ("FVG" and "4H FVG"). */
export function sameFeature(a: string, b: string): boolean {
  if (a === b) return true
  const x = keyParts(a)
  const y = keyParts(b)
  return x.name === y.name && x.detail === y.detail && (x.tf === null || y.tf === null || x.tf === y.tf)
}

export interface Overlap {
  /** The weight both have, each pair counted at the smaller of its two weights. */
  shared: number
  /** Each side's whole weight. */
  ownA: number
  ownB: number
  /** The keys of A that B has too. */
  keys: string[]
  /** At least one shared feature of weight 2 or more that is not a bare timeframe. */
  strong: boolean
}

interface Weighed {
  key: string
  name: string
  tf: string | null
  detail: string
  weight: number
}

/** Each list with its keys taken apart and weighed, kept with the list: a year of reads is compared after every save of an open log. */
const weighed = new WeakMap<readonly Feature[], { items: Weighed[]; heaviest: Weighed[]; own: number }>()

function weigh(list: readonly Feature[]): { items: Weighed[]; heaviest: Weighed[]; own: number } {
  let known = weighed.get(list)
  if (!known) {
    const items = list.map((feature) => ({ key: feature.key, ...keyParts(feature.key), weight: featureWeight(feature) }))
    known = { items, heaviest: [...items].sort((x, y) => y.weight - x.weight), own: items.reduce((sum, item) => sum + item.weight, 0) }
    weighed.set(list, known)
  }
  return known
}

/** What two lists of features share: each of A's features pairs with one of B's at most, the heaviest first, the same key before a looser one. */
export function overlap(a: readonly Feature[], b: readonly Feature[]): Overlap {
  const mine = weigh(a)
  const theirs = weigh(b)
  const used: boolean[] = []
  let shared = 0
  let strong = false
  const keys: string[] = []
  for (const feature of mine.heaviest) {
    let best = -1
    for (let j = 0; j < theirs.items.length; j++) {
      const other = theirs.items[j]!
      // The same thing as `sameFeature` says it.
      if (other.name !== feature.name || other.detail !== feature.detail || used[j] || !(feature.tf === null || other.tf === null || feature.tf === other.tf)) continue
      best = j
      if (other.key === feature.key) break
    }
    if (best < 0) continue
    used[best] = true
    const weight = Math.min(feature.weight, theirs.items[best]!.weight)
    shared += weight
    keys.push(feature.key)
    if (weight >= 2 && !feature.key.startsWith('tf:')) strong = true
  }
  return { shared, ownA: mine.own, ownB: theirs.own, keys, strong }
}
