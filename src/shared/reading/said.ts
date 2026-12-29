/**
 * His words as reading/account.ts goes through them: a clause at a time, without what he only says while he thinks ("like", "basically",
 * "I mean"), and with the numbers he spells out read as numbers. Dictated, a day has hardly a full stop and no figure in it: "it's nine
 * forty eight and it's already up twenty six points from fifty oh four and a quarter".
 *
 *   #t   a time      "8:41", "nine oh five", "quarter to nine", "around 9"
 *   #p   a price     "5012.25", "fifty one thirty"
 *   #n   any other   "35 pts", "sixty two points", with its unit left in the words
 */
import type { Tok } from '../trades/dayreader/scan'

export interface Said { kind: 't' | 'p' | 'n'; value: number; /** Tokens [from, to). */ from: number; to: number; /** In ticks, points, money, or nothing said. */ unit: 'points' | 'ticks' | 'other' | null; /** With a sign in front: "+20", "-8". */ plus: boolean; minus: boolean }
export interface Word { w: string; k: number; said: Said | null }

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const one = (word: string | undefined): number => (word === undefined ? -1 : ONES.indexOf(word))
const ten = (word: string | undefined): number => { const at = word === undefined ? -1 : TENS.indexOf(word); return at < 2 ? -1 : at * 10 }

/** "Thirty five", "twelve", "a hundred and ten", "ninety": its value and how many words it takes. */
function countAt(words: readonly string[], i: number): [number, number] | null {
  const tens = ten(words[i])
  if (tens > 0) { const more = one(words[i + 1]); return more > 0 && more < 10 ? [tens + more, 2] : [tens, 1] }
  const small = one(words[i])
  if (words[i + 1] === 'hundred' && (small > 0 || words[i] === 'a')) {
    const from = words[i + 2] === 'and' ? i + 3 : i + 2
    const rest = countAt(words, from)
    return rest && rest[0] < 100 ? [Math.max(1, small) * 100 + rest[0], from - i + rest[1]] : [Math.max(1, small) * 100, 2]
  }
  return small >= 0 ? [small, 1] : null
}
/** Two figures read as a pair: "oh four", "thirty", "forty eight", "fifteen". */
function pairAt(words: readonly string[], i: number): [number, number] | null {
  if (/^(?:oh|o|zero)$/.test(words[i] ?? '')) { const small = one(words[i + 1]); return small > 0 && small < 10 ? [small, 2] : null }
  const found = countAt(words, i)
  return found && found[0] >= 10 && found[0] < 100 && words[i + 1] !== 'hundred' ? found : null
}

const UNIT = /^(?:pts?|points?|pointers?|handles?|ticks?)$/
const OTHER_UNIT = /^(?:mins?|minutes?|secs?|seconds?|hours?|hrs?|days?|weeks?|months?|candles?|bars?|trades?|wins?|losses|loss|losers?|winners?|cons?|contracts?|lots?|micros?|minis?|mes|mnq|es|nq|dollars?|bucks|percent|r|rr|k|times?|years?|reps|charts|accounts?|setups?|longs|shorts|things|kinds|of|m|h|hr|min|sec|am|pm|x)$/
const BEFORE_CLOCK = /^(?:at|around|by|about|before|after|until|till|til|since|from|like|near|past|say)$/
const hourOk = (hour: number): boolean => hour >= 1 && hour <= 12
/** The clock of a trading day: one to six are after noon. */
const clock = (hour: number, minute: number): number => ((hour < 7 ? hour + 12 : hour) * 60 + minute) % 1440

/** Every word he says, with its number read where it is one. `norm`: the words as reading/pass.ts reads them, "#p" and "#t" among them. */
export function wordsOf(toks: readonly Tok[], norm: readonly string[]): Word[] {
  const plain = norm.map((word, i) => (word === 'lvl' ? 'level' : word === 'bot' && /^(?:the|at|it|some|more|this|that|#p)$/.test(norm[i + 1] ?? '') && !/^(?:the|a|my|this|that|his)$/.test(norm[i - 1] ?? '') ? 'bought' : word.replace(/^#n .*/, '#n')))
  const out: Word[] = []
  const hourAt = (i: number): number => {
    const tok = toks[i]
    if (tok?.kind === 'num') return tok.whole && !tok.suffix && !tok.mark && hourOk(tok.value) ? tok.value : -1
    const small = one(plain[i])
    return hourOk(small) ? small : -1
  }
  /** ("It dropped 30 / good day overall": what the next line begins with is no unit of the number that ends this one.) */
  const unitAt = (i: number, glued = ''): Said['unit'] => {
    const here = (n: number): string => (toks[n]?.sentence === toks[i - 1]?.sentence ? plain[n] ?? '' : '')
    const word = glued || (/^(?:more|easy|full|clean|whole|good|fat|big|extra|straight)$/.test(here(i)) ? here(i + 1) : here(i))
    return UNIT.test(word) ? (/^tick/.test(word) ? 'ticks' : 'points') : OTHER_UNIT.test(word) ? 'other' : null
  }
  for (let i = 0; i < toks.length; ) {
    const tok = toks[i]!
    const same = (n: number): boolean => toks[n]?.sentence === tok.sentence
    let said: Said | null = null
    const make = (kind: Said['kind'], value: number, length: number, unit: Said['unit'] = null): void => { said = { kind, value, from: i, to: i + length, unit, plus: tok.mark === '+', minus: tok.mark === '-' } }
    const spoken = tok.kind === 'word' && (one(plain[i]) >= 0 || ten(plain[i]) > 0 || /^(?:quarter|half|a|oh)$/.test(plain[i]!))
    // "Quarter to nine", "five to nine", "ten after nine", "half past 8".
    const lead = tok.kind === 'num' && tok.whole && !tok.suffix ? tok.value : plain[i] === 'quarter' ? 15 : plain[i] === 'half' ? 30 : ten(plain[i]) === 20 ? 20 : one(plain[i])
    const toOrPast = /^(?:to|till|til|before|past|after)$/.exec(plain[i + 1] ?? '')
    const hour = toOrPast && same(i + 2) ? hourAt(i + 2) : -1
    if (toOrPast && hour >= 7 && [5, 10, 15, 20, 25, 30].includes(lead) && (tok.kind === 'word' || BEFORE_CLOCK.test(plain[i - 1] ?? '')) && unitAt(i + 3) === null) make('t', /past|after/.test(toOrPast[0]) ? clock(hour, lead) : clock(hour, 0) - lead, 3)
    else if (tok.kind === 'time') make('t', !tok.fixed && tok.min < 420 ? tok.min + 720 : tok.min, 1)
    else if (tok.kind === 'num') {
      const glued = tok.suffix
      const half = glued || (same(i + 1) ? plain[i + 1] ?? '' : '')
      if (plain[i] === '#p') make('p', Math.round(tok.value * 100), 1)
      else if (tok.whole && tok.value >= 1 && tok.value <= 12 && /^(?:am|pm)$/.test(half)) make('t', (tok.value % 12) * 60 + (half === 'pm' ? 720 : 0), glued ? 1 : 2)
      else if (tok.whole && !tok.suffix && !tok.mark && tok.value >= 700 && tok.value <= 1559 && tok.value % 100 < 60 && (/^(?:at|the|around|from|that)$/.test(plain[i - 1] ?? '') || /^(?:long|short|one)$/.test(plain[i + 1] ?? ''))) make('t', Math.floor(tok.value / 100) * 60 + (tok.value % 100), 1)
      else if (tok.whole && !tok.suffix && !tok.mark && tok.value >= 7 && tok.value <= 11 && /^(?:at|around|by|before|after|until|till|til)$/.test(plain[i - 1] ?? '') && unitAt(i + 1) === null) make('t', tok.value * 60, 1)
      else make('n', tok.value, 1, unitAt(i + 1, glued))
    } else if (spoken) {
      const small = one(plain[i])
      const pair = same(i + 1) ? pairAt(plain, i + 1) : null
      // "Fifty one thirty", "fifty oh four and a quarter": the way a price is said.
      const high = countAt(plain, i)
      const low = high && high[0] >= 30 && high[0] < 80 && plain[i + 1] !== 'hundred' ? pairAt(plain, i + high[1]) : null
      if (high && low && unitAt(i + high[1] + low[1]) === null) {
        const end = i + high[1] + low[1]
        const part = plain[end] === 'and' && plain[end + 1] === 'a' && /^(?:quarter|half)$/.test(plain[end + 2] ?? '') ? (plain[end + 2] === 'half' ? 50 : 25) : plain[end] === 'and' && plain[end + 1] === 'three' && /^quarters?$/.test(plain[end + 2] ?? '') ? 75 : 0
        make('p', (high[0] * 100 + low[0]) * 100 + part, high[1] + low[1] + (part > 0 ? 3 : 0))
      } else if (small >= 7 && small <= 12 && pair && pair[0] < 60 && unitAt(i + 1 + pair[1]) === null) make('t', clock(small, pair[0]), 1 + pair[1])
      else if (small >= 7 && small <= 11 && (/^(?:at|around|by|about|before|after|until|till|til)$/.test(plain[i - 1] ?? '') || /^(?:oclock|ish|sharp)$/.test(plain[i + 1] ?? '')) && unitAt(i + 1) === null) make('t', clock(small, 0), 1)
      else if (high && (plain[i] !== 'one' || unitAt(i + 1) !== null)) make('n', high[0], high[1], unitAt(i + high[1]))
    }
    const own = said as Said | null
    if (own) {
      out.push({ w: `#${own.kind}`, k: i, said: own })
      i = own.to
    } else {
      out.push({ w: plain[i]!, k: i, said: null })
      i++
    }
  }
  return out
}

/** What he says while he thinks. "Like" is one unless it is what something looks or feels like. */
const FILLERS = new Set('like|basically|literally|actually|kinda|sorta|honestly|really|totally|obviously|whatever|man|um|uh|er|hm|hmm|okay|ok|well|yeah|yep|anyway|just|even|probably|prob|ngl|tbh|lol|lmao|lmfao|fml|smh|dude|bro|apparently|simply|freaking|fucking|fuckin|damn|def|definitely|completely|then|somehow|sadly|ofc|clearly|own'.split('|'))
const MARKETS = new Set(['es', 'mes', 'nq', 'mnq', 'ym', 'mym', 'rty', 'm2k'])
const BESIDE_A_SIDE = /^(?:longs?|shorts?|#[tp])$/
const PAIRS = /^(?:i mean|you know|of course|kind of|sort of|i guess|i think|for real|or something|or whatever|at least|pretty much)$/
const OPENS_A_PAIR = new Set(['i', 'you', 'of', 'kind', 'sort', 'for', 'or', 'at', 'pretty'])

export interface Beat {
  /** Tokens [t0, t1). */
  t0: number
  t1: number
  sentence: number
  para: number
  /** The first of its sentence, and of its line. */
  opens: boolean
  /** The time that stands in front of its line, as a log is kept. */
  stamp: number | null
  /** Its words without the fillers, one space between them and one at either end. */
  s: string
  words: Word[]
  /** Its sentence is a question. */
  asks: boolean
}

const CUT = /^(?:but|instead|because|bc|cuz|cause|though|tho|while|until)$/
/** After "and" or "so": another thing told, and not one more word of the same ("the gap and the block"). */
const NOT_CUT = /^(?:a|half|quarter|#n|everything|all|stuff)$/
/** "And then the 5m gap short at 10:45": of that size, and no figure. */
const A_ZONE = /^(?:gap|gaps|fvg|fvgs|ifvg|imbalance|block|ob|breaker|bb|swing)$/
/** "First one green" and then "second one red". */
const FIRST_WENT = /^(?:(?:and|the) )*(?:first|second|1st|2nd)(?: (?:one|trade))? (?:(?:was|got|a|the) )*(?:win|winner|won|loss|loser|lost|red|green|stopped|be|breakeven|scratch|tp|paid|worked|failed)$/
const NEXT_PLACE = new Set(['second', '2nd', 'third', '3rd', 'last', 'other'])

/** After "it", a verb of its own: "it goes", "it took". "Missed it brushing my teeth" goes on. */
const DOES = /^(?:[a-z]+(?:s|ed)|went|took|ran|fell|came|got|did|didnt|made|hit|had|was|wasnt|left|held|broke|swept|kept|never|still|again|just|even|like|literally|would|wouldve|could|couldve|doesnt|did|gave|shot|sold|flew|paid)$/

/** "Should of taken it", "shouldof". */
const SHOULD_OF = / (should|would|could)(?: of|of|ov) (?!course )/g

/** Before "so" in one clause with it. */
const HOW_MUCH = /^(?:be|been|being|was|were|wasnt|is|are|am|im|get|got|getting|felt|feel|feeling|not|never|why|always)$/
/** "Hesitated too long on the short": a length of time, which is no side of his. It reads "too lengthy" from here on. */
const HOW_LONG = / (too|how) (long|short)(?= )/g
/** "Off the stop hunt", "after a stop run", "the liquidity grab": a sweep, and nobody's own stop. */
/** "A failed breakout", "the failed reclaim": what price did. */
const FAILED_MOVE = / failed (?:breakouts?|breakdowns?|break|reclaim|auction|retest|swing|high|low|bounce|rally|push|move|sweep|hold|rejection)(?= )/g
/** "Run on buy stops", "sell stops under pdl": where the others stand. */
const BUY_STOPS = / (?:buy|sell) stops(?= )/g
const BUY_MODEL = / market makers? (?:buy|sell) models?(?= )/g
const STOP_HUNT = /(?<! my) (?:stops?|liquidity|liq) (?:hunts?|runs?|raids?|grabs?|sweeps?)(?= )/g

/** "Missed both the long at 9:20 and the short at 10:05" says no more than "missed the long at 9:20 and the short at 10:05", and "both longs" does. */
const ONE_OF_BOTH = /^(?:(?:the|my|that|a) )*(?:(?!of |longs |shorts )[^ ]+ ){0,3}?(?:long|short)(?! (?:setups|trades|ideas|entries|ones|plays|scalps|positions|sides?))(?: |$)/

/** What a time in front of it only names: "the 10am reversal", "the 9:50 macro", "9:30 low". */
const NAMED_BY_TIME = new Set('reversal|macro|macros|open|opening|candle|candles|bar|killzone|session|silver|news|cpi|ppi|fomc|range|low|high|lows|highs|drop|dump|pump|pop|spike|sweep|gap|fvg|ifvg|ob|block|breaker|box|level|wick|close|model'.split('|'))
/** "9:52 long off the 9:50 macro", "the 10am reversal long at 10:12": where a sentence tells the time of the trade, one that is part of a name is no time. */
function timesThatName(words: Word[], toks: readonly Tok[]): Word[] {
  const isTime = (word: Word | undefined): boolean => word?.said?.kind === 't'
  const isSide = (word: Word | undefined): boolean => word !== undefined && /^(?:long|short)$/.test(word.w)
  const same = (a: Word, b: Word | undefined): boolean => b !== undefined && toks[a.k]!.sentence === toks[b.k]!.sentence
  const isName = (at: number): boolean => NAMED_BY_TIME.has(words[at + 1]?.w ?? '') && same(words[at]!, words[at + 1])
  const own = new Set<number>()
  const names: number[] = []
  words.forEach((word, n) => {
    if (!isTime(word)) return
    const [next, prev] = [words[n + 1], words[n - 1]]
    if ((same(word, next) && isSide(next)) || (same(word, prev) && /^(?:at|@|around|about)$/.test(prev!.w) && isSide(words[n - 2])) || (same(word, next) && isTime(next) && NAMED_BY_TIME.has(words[n + 2]?.w ?? ''))) own.add(n)
    else if (isName(n)) names.push(n)
    // ("Short off the 10am reversal at 9:42".)
    else if (same(word, prev) && /^(?:at|@|around|about)$/.test(prev!.w) && words.some((other, at) => at !== n && isTime(other) && same(word, other) && isName(at))) own.add(n)
  })
  if (own.size === 0 || names.length === 0) return words
  const drop = new Set(names.filter((n) => {
    const word = words[n]!
    // "10:05 low sweep short": the time of that one, unless it is told behind it or right in front.
    const side = [2, 3, 4].map((far) => n + far).find((at) => isSide(words[at]) && words.slice(n + 1, at).every((one) => /[a-z]/.test(one.w)))
    const told = side !== undefined && /^(?:at|@|around|about)$/.test(words[side + 1]?.w ?? '') && isTime(words[side + 2])
    return (side === undefined || told || own.has(n - 1)) && [...own].some((at) => same(word, words[at]))
  }))
  return drop.size === 0 ? words : words.map((word, n) => (drop.has(n) ? { ...word, w: '', said: null } : word))
}
/** His words a clause at a time. */
/** A time and a side, and at most how it went. */
const LET_ONE_GO = / (?:missed|skipped|passed on|didnt (?:take|get|click)|never (?:took|got)) (?:\S+ ){0,6}?(?:long|short) /
const ONE_LOGGED = /^(?:(?:and|then|took|had|caught|got|traded|the|a|my|today) )*#t (?:long|short)(?: (?:#n(?: (?:points?|pts?|ticks?|handles?))?|win|loss|winner|loser|won|lost|tp|stopped(?: out)?|sl|be|green|red))*$/
export function beatsOf(text: string, toks: readonly Tok[], norm: readonly string[]): Beat[] {
  const words = timesThatName(wordsOf(toks, norm), toks)
  const out: Beat[] = []
  let para = 0
  let stamp: number | null = null
  let open: Word[] = []
  let opens = true
  const close = (next: number): void => {
    if (open.length > 0) {
      const kept = open.filter((word, n) => {
        if (!/[a-z#0-9]/.test(word.w)) return false
        if (word.said) return true
        if (word.w === 'both' && ONE_OF_BOTH.test(open.slice(n + 1).map((other) => other.w).join(' '))) return false
        const [prev, after] = [open[n - 1]?.w ?? '', open[n + 1]?.w ?? '']
        if ((OPENS_A_PAIR.has(word.w) && PAIRS.test(`${word.w} ${after}`)) || (OPENS_A_PAIR.has(prev) && PAIRS.test(`${prev} ${word.w}`))) return false
        // ("9:41 short nq +30": the market is told by its price, and by the day. "2 mnq" is how many, and "i only had es open" is why.)
        if (MARKETS.has(word.w) && prev !== '#n' && (BESIDE_A_SIDE.test(prev) || BESIDE_A_SIDE.test(after))) return false
        return !FILLERS.has(word.w) || (word.w === 'like' && /^(?:looks?|looked|feels?|felt|didnt|dont|i)$/.test(prev)) || (word.w === 'well' && /^(?:as|very|went)$/.test(prev))
      })
      if (kept.length > 0) out.push({ t0: open[0]!.k, t1: next, sentence: toks[open[0]!.k]!.sentence, para, opens, stamp, s: ` ${kept.map((word) => word.w).join(' ')} `.replace(SHOULD_OF, ' $1ve ').replace(STOP_HUNT, ' sweep').replace(BUY_MODEL, ' model').replace(FAILED_MOVE, ' sweep').replace(BUY_STOPS, ' liquidity').replace(HOW_LONG, (_, much: string, word: string) => ` ${much} ${word === 'long' ? 'lengthy' : 'brief'}`), words: kept, asks: false })
      else if (out.length > 0) out.at(-1)!.t1 = next
      opens = false
    }
    open = []
  }
  words.forEach((word, n) => {
    const tok = toks[word.k]!
    const before = words[n - 1]
    const last = before && toks[before.k]!
    if (last && last.sentence !== tok.sentence) {
      close(word.k)
      opens = true
    }
    if (last && tok.lineFirst && /\n[ \t]*\n/.test(text.slice(last.to, tok.from))) para++
    if (tok.lineFirst && !/^[^a-z0-9#]$/i.test(tok.raw)) stamp = word.said?.kind === 't' ? word.said.value : null
    if (tok.kind === 'punct') {
      open.push(word)
      if (/^[,;:()–—-]$/.test(tok.raw) || (/^[/|→]$/.test(tok.raw) && text[tok.from - 1] === ' ')) close(word.k + 1)
      return
    }
    const next = words[n + 1]?.w ?? ''
    // ("Dont be so nervous", "was so close": how much, and no clause of its own.)
    const joins = word.w === 'and' || word.w === 'then' || (word.w === 'so' && !HOW_MUCH.test(open.at(-1)?.w ?? ''))
    // "Didnt take the long at 9:05 or the short at 10:12": two of them.
    const either = word.w === 'or' && /^(?:the|a|that)$/.test(next) && /^(?:long|short|#t)$/.test(words[n + 2]?.w ?? '')
    if (open.length > 0 && (CUT.test(word.w) || either || (joins && (!NOT_CUT.test(next) || (next === '#n' && A_ZONE.test(words[n + 2]?.w ?? ''))) && !/^(?:and|so|but)$/.test(open.at(-1)!.w)))) close(word.k)
    // "It comes down it comes down it turns", "I had it in I had it in at 5004": said on and on with nothing between.
    else if (open.length >= 3 && (/^(?:i|im|its)$/.test(word.w) || (/^(?:it|he|she|they)$/.test(word.w) && DOES.test(next))) && next !== '' && !(word.w === 'i' && /^(?:longs?|shorts?|ones?|trades?|setups?|moves?|entry|entries|plays?|sweeps?|calls?|ideas?|chance|signal|bounce|gap)$/.test(open.at(-1)!.w)) && !/^(?:and|but|so|then|that|if|when|what|how|why|where|because|as|before|after|once|the|one|think|thought|than|did|was|do|am|month|week|day|time|said|say|says|know|knew|guess|mean|time|figured|wish|wished|i|it|for|to|see|saw|with|of|on|in|at)$/.test(open.at(-1)!.w)) close(word.k)
    // "I missed two trades one was the london low sweep and ...".
    else if (open.length >= 2 && word.w === 'one' && /^(?:was|is)$/.test(next) && (/^(?:trades|longs|shorts|setups|entries|moves|plays|ideas|today|morning)$/.test(open.at(-1)!.w) || (/^(?:long|short)$/.test(open.at(-1)!.w) && open.some((other) => other.w === 'one')))) close(word.k)
    // "Was afraid to take a trade 2 of my 3 ideas worked".
    else if (open.length >= 3 && word.said?.kind === 'n' && /^(?:trades?|today|it|them|one|anything)$/.test(open.at(-1)!.w) && / (?:ideas|setups|longs|shorts|trades|calls) /.test(` ${words.slice(n + 1, n + 6).map((other) => other.w).join(' ')} `) && !/ (?:took|missed|had|made|lost|won) /.test(` ${open.map((other) => other.w).join(' ')} `)) close(word.k)
    // "First one green second one red": one after the other.
    else if (open.length >= 2 && open.length <= 5 && NEXT_PLACE.has(word.w) && FIRST_WENT.test(open.map((other) => other.w).join(' '))) close(word.k)
    // "9:36 long 9:58 short": the next one begins there.
    else if (word.said?.kind === 't' && /^(?:long|short)$/.test(next) && ONE_LOGGED.test(open.map((other) => other.w).join(' '))) close(word.k)
    // "Missed the 9:42 long after i got stopped on a short": what kept the trader from it is another thing.
    else if (word.w === 'after' && /^(?:i|getting|being|having|taking|my)$/.test(next) && LET_ONE_GO.test(` ${open.map((other) => other.w).join(' ')} `)) close(word.k)
    // "That short ran 100 ticks wish i took it".
    else if (open.length >= 3 && word.w === 'wish' && next === 'i' && !/^(?:i|just|really|do|still|and|but|so)$/.test(open.at(-1)!.w)) close(word.k)
    open.push(word)
  })
  close(toks.length)
  const asked = new Set(toks.filter((tok) => tok.raw === '?').map((tok) => tok.sentence))
  for (const beat of out) beat.asks = asked.has(beat.sentence)
  return out
}
