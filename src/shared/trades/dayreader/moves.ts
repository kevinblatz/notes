/**
 * What the market did, told in prices like a trade's: "overnight 7291 to 7331", "mes ran 7304 to 7319 while i made lunch", "4h closed
 * at 7318, over the .79 of 7291 to 7331". No In and no Out of his. Read a stretch at a time, between commas, "and" and "then":
 *
 *   a session, the price or a candle, and what it did     "london ran 7291 to 7311", "cpi 830, 7291 to 7331 in one candle"
 *   a verb of moving with nobody named                    "ripped from 7304 to 7319 and i had nothing"
 *   a leg, a range, a level of a fib                      "the .79 of 7291 to 7331"
 *   stops or a high that got run                          "their stops got run at 7331"
 *
 * With a word of his in the stretch (a side, "out", "i", "took") it is his. "Sold 7331 out 7324" names nobody, and is.
 */
import type { Tok } from './scan'
import { set } from './words'

const SESSION = set('overnight|globex|premarket|asia|asian|london|range|leg|candle|cpi|nfp|fomc|ppi|powell|news|move|swing')
const SUBJECT = set('price|market|es|mes|nq|mnq|it|we|they|ny|session|tape|futures|everything|day|this|that|open|algo|algos|buyers|sellers')
const MOVED = set(
  'ran|run|runs|running|went|goes|did|bounced|bounces|ripped|rips|ripping|dumped|dumps|dumping|pumped|pumps|dropped|drops|fell|rallied|flushed|melted|squeezed|tanked|climbed|pushed|moved|popped|spiked|swept|raided|broke|traded|ranged|chopped|flew|nuked|slammed|retraced|reversed|bled|drifted|ground|grinded|exploded|launched|swung|trended|crashed|came|took|sent|expanded|sold|shot|cratered|dove|ripper'
)
/** What a candle or the price does at one price. */
const STOOD = set('closed|closes|opened|opens|topped|bottomed|peaked|printed')
const NOBODY = set('ran|bounced|ripped|dumped|pumped|dropped|fell|rallied|flushed|melted|squeezed|tanked|climbed|popped|spiked|flew|nuked|slammed|retraced|reversed|bled|drifted|exploded|launched|crashed|went|moved|sent|swept|raided|cratered')
const HIS = set(
  'i|im|ive|id|ill|me|my|mine|myself|long|longs|short|shorts|longed|shorted|longing|shorting|out|exit|exited|entered|entry|entering|enter|filled|fill|fills|caught|rode|cons|con|contracts|lots|micros|trade|trades|scalp|scalped|tp|sl|target|size|won|lost|loss|win|winner|loser|covered|grabbed|runner|partial|partials|trimmed|added|bought'
)
const SMALL = set('the|a|an|that|this|those|just|like|so|and|then|but|well|ok|today|todays|then|later|again|first|whole|big|nice|clean|literally|straight|basically|also|finally|had|has|was|were|got|on|at|in|from|by|all|way')
const PARTS = set('and|but|so|then|while|when|where|because|bc|cuz|until|til|till|before|after|n|which|what|if')
const FIB = set('fib|fibs|ote|leg|range|swing|move|eq|midpoint|mid|half|premium|discount|retrace|retracement|drop|rally')
const LIQUIDITY = set('stops|liquidity|high|highs|low|lows|eqh|eql|bsl|ssl|onh|onl|pdh|pdl|hod|lod')
const RUN = set('run|swept|raided|taken|hunted|grabbed|cleared|tagged|hit|popped')
const OUT = set('sold|covered|closed|exited|bought|cashed|flattened')
const TIME_UNIT = /^(?:min|mins|minute|minutes|sec|secs|seconds|hour|hours|candle|candles|bar|bars)$/

/** The numbers of the write-up that are the market's: 'gone' where nothing in their sentence is his, else 'level'. */
export function movesIn(toks: readonly Tok[]): Map<number, 'gone' | 'level'> {
  const out = new Map<number, 'gone' | 'level'>()
  const plain = (tok: Tok | undefined): string => (tok?.kind === 'word' ? tok.w.replace(/'/g, '') : '')
  const big = (tok: Tok | undefined): boolean => tok?.kind === 'num' && tok.value >= 1000 && !tok.suffix && !tok.mark
  for (let t0 = 0; t0 < toks.length; ) {
    let t1 = t0
    while (t1 < toks.length && toks[t1]!.sentence === toks[t0]!.sentence) t1++
    if (toks.slice(t0, t1).some(big)) {
      const hisAt = (k: number): boolean => {
        const word = plain(toks[k])
        if (word === 'me') return plain(toks[k - 1]) !== 'without'
        // "In 7304", "in at 7304": he got in. "In one candle" is how long it took.
        if (word === 'in') return k + 1 < t1 && (big(toks[k + 1]) || (plain(toks[k + 1]) === 'at' && big(toks[k + 2])))
        return HIS.has(word)
      }
      const range = (a: number, b: number): number[] => Array.from({ length: Math.max(0, b - a) }, (_, step) => a + step)
      const his = range(t0, t1).some(hisAt)
      let last = false
      for (let a = t0; a < t1; ) {
        let b = a
        while (b < t1 && !(toks[b]!.kind === 'punct' && /^[,;:()]$/.test(toks[b]!.raw)) && !(b > a && PARTS.has(plain(toks[b])))) b++
        const own = range(a, b)
        const prices = own.filter((k) => big(toks[k]))
        const joined = prices.some((k) => big(toks[k + 2]) && k + 2 < b && (plain(toks[k + 1]) === 'to' || /^[-–—]$/.test(toks[k + 1]!.raw)))
        const content = own.filter((k) => toks[k]!.kind === 'word' && !SMALL.has(plain(toks[k])))
        const head = content[0]
        const lead = own.find((k) => toks[k]!.kind === 'word' && ['it', 'we', 'this', 'that', 'price'].includes(plain(toks[k])))
        // "The 4h closed", "15m candle ran": a timeframe is a candle.
        const frame = own.find((k) => toks[k]!.kind === 'num' && /^(?:m|h|min|hr|d)$/.test(toks[k]!.suffix))
        const market = ((): boolean => {
          if (prices.length === 0) return false
          const mine = own.some(hisAt)
          const first = prices[0]!
          const before = (words: Set<string>, to = first): boolean => own.some((k) => k < to && words.has(plain(toks[k])))
          // "The .79 of 7291 to 7331", "the leg from 7291 to 7331", "range today was 7304 to 7331".
          if (joined && (before(FIB) || own.some((k) => k < first && toks[k]!.kind === 'num' && (toks[k]!.value < 1 || toks[k - 1]?.raw === '.') && plain(toks[k + 1]) === 'of'))) return true
          // "Their stops got run at 7331", "liquidity swept at 7291".
          const run = own.find((k) => LIQUIDITY.has(plain(toks[k])))
          if (run !== undefined && own.some((k) => k > run && k < first && RUN.has(plain(toks[k]))) && !own.some((k) => k > run && k < first && ['i', 'my'].includes(plain(toks[k])))) return plain(toks[run - 1]) !== 'my'
          if (mine) return false
          const verbAfter = (k: number, verbs: Set<string>): boolean => [1, 2, 3].some((step) => k + step < b && verbs.has(plain(toks[k + step])))
          if (frame !== undefined && frame < first && (verbAfter(frame, MOVED) || verbAfter(frame, STOOD))) return true
          if (head !== undefined && head < first) {
            const word = plain(toks[head])
            const subject = SUBJECT.has(word) ? head : lead !== undefined && lead < head && MOVED.has(word) ? lead : undefined
            if (SESSION.has(word) && (joined || verbAfter(head, MOVED) || verbAfter(head, STOOD))) return true
            if (subject !== undefined && (verbAfter(subject, MOVED) || verbAfter(subject, STOOD))) return true
            // "Ran 7304 to 7331 without me", "dumped 40 pts off 7331"; "ran it from 7304" is his.
            if (NOBODY.has(word) && plain(toks[head + 1]) !== 'it' && (joined || last || ['to', 'off', 'from', 'into', 'through'].includes(plain(toks[first - 1])))) return true
          }
          // "7291 to 7331 in one candle", "... in 5 min", "... without me".
          const end = prices[prices.length - 1]! + 1
          return joined && !his && ((plain(toks[end]) === 'in' && [end + 1, end + 2].some((k) => k < b && (TIME_UNIT.test(plain(toks[k])) || /^(?:m|min|mins|s|sec)$/.test(toks[k]!.suffix)))) || (plain(toks[end]) === 'without' && plain(toks[end + 1]) === 'me'))
        })()
        // "It ran to 6666.50 and i sold there", "dumped to 7322 and i covered": where he got out.
        const at = prices[prices.length - 1]!
        const met = market && [1, 2, 3, 4, 5, 6].some((step) => at + step < t1 && (plain(toks[at + step]) === 'there' || (plain(toks[at + step]) === 'i' && OUT.has(plain(toks[at + step + 1])))))
        if (market) for (const k of prices) if (!(met && k === at)) out.set(k, his ? 'level' : 'gone')
        last = market
        a = Math.max(b, a + 1)
        if (b < t1 && toks[b]!.kind === 'punct') a = b + 1
      }
    }
    t0 = t1
  }
  return out
}
