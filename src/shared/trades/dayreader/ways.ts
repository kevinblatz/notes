/**
 * Which price of a trade told in words is the way in, which the way out, and which is neither:
 *
 *   out     "closed manually 7309", "took the short off at 7312", "rest at 7311", "7312 out", and each price listed after one:
 *           "out 7308 7311 7316", "out at 7308 then 7311"
 *   in      "from 7304", "in at 7304", "got in late 7316", "the 7314 long"
 *   more    what he added: "added at 7302"
 *   aside   one he did not get ("wanted 7325 got 7323.5"), one of what the market did ("low of the move was 7298", "7304 after
 *           that", "7318 never came"), one of a trade he did not take ("no reentry at 7316", "short at 7318 was the better trade")
 *
 * What none of them says stays what its place in the story makes it (made.ts).
 */
import type { Direction } from '../types'
import type { Fact, Tok } from './scan'
import { set } from './words'

type Price = Extract<Fact, { kind: 'price' }>

const EXIT_ONLY = set('out|exit|exited|closed|stopped|covered|tp|target|sl|stop|cashed|flattened|scratched|trimmed')
const SKIP = set('at|was|is|of|the|my|a|around|about|like|right|just|price|for|on|me')
/** "Out both cons at 6931", "closed all 3 at 6931": what he got out of may stand between. */
const HELD = set('both|all|half|rest|them|em|it|everything|runner|cons|con|contracts|contract|lots|lot|micros|minis|mes|mnq|es|nq')
/** How he did it, between the verb and the price: "closed manually 7309", "out by hand 7309", "got in late 7316". */
export const HOW = set('manually|manual|early|late|by|hand|market|finally|quick|quickly|fast|way|too|again|there|here|slightly|bit|perfectly|exactly|instead|only')
const ENTRY_ONLY = set('shorting|shorted|longing|longed|entered|entering|entry|from|in|filled')
/** "Got 7311.5", "second tap gave me 7311.5", "got in it at 7304": what he got is his way in, straight before the price. */
const GOT_IN = set('got|gave|grabbed|caught|snagged')
const SIDED = set('long|short|longs|shorts|longed|shorted|l|s')
const MARKETS = set('mes|mnq|es|nq')
const REST = set('rest|runner|runners')
const PART = set('half|some|most|third|quarter')

const word = (toks: readonly Tok[], i: number, of: number): string => (toks[i]?.kind === 'word' && toks[i]!.sentence === toks[of]!.sentence ? toks[i]!.w : '')
const big = (tok: Tok | undefined): boolean => tok?.kind === 'num' && tok.value >= 1000 && !tok.suffix && !tok.mark
const small = (tok: Tok): boolean => tok.kind === 'num' && tok.whole && tok.value <= 60

/** "The 7314 long", "my 7319 short": a trade by its In. */
export const namesTrade = (toks: readonly Tok[], i: number): boolean => ['the', 'my', 'that', 'this', 'a'].includes(toks[i - 1]?.w ?? '') && /^(?:long|short)$/.test(toks[i + 1]?.w ?? '') && toks[i + 1]!.sentence === toks[i - 1]!.sentence

/** What he let go of, held or took off, up to `k`: "let my long go to", "rode it to", "took the short off at", "half off at". */
function letGo(toks: readonly Tok[], k: number, i: number): boolean {
  const at = word(toks, k, i)
  const back = (from: number, verbs: readonly string[]): boolean => [1, 2, 3, 4].some((step) => verbs.includes(word(toks, from - step, i)) && !Array.from({ length: step - 1 }, (_, one) => toks[from - 1 - one]!).some((tok) => (tok.kind === 'punct' && tok.raw !== '/') || tok.w === 'in'))
  if (at === 'go') return back(k, ['let', 'letting'])
  if (at === 'off') return back(k, ['took', 'take', 'taking', 'came', 'half', 'some', 'most', 'one', 'cut', 'partials', 'partial'])
  if (at === 'profit' || at === 'profits') return ['took', 'take', 'taking', 'some', 'my'].includes(word(toks, k - 1, i))
  return at === 'to' && back(k, ['rode', 'held'])
}

/** "In at 7304", "from 7304": the price at `i` with a word that is only ever a way in. */
const inWord = (toks: readonly Tok[], i: number): boolean => {
  const j = ['at', '@'].includes(toks[i - 1]?.raw.toLowerCase() ?? '') ? i - 2 : i - 1
  return ['in', 'from', 'entered', 'entry'].includes(word(toks, j, i))
}

const SET = set('stop|stoploss|sl|target|tgt|tp')
const GOT_THERE = set('hit|filled|tagged|reached|taken|smacked|smashed|printed|triggered')
const BEFORE_IT = set('got|was|gets|were|just|finally|then|clean|easily|both|all|perfectly|too')
/** After "hit": what came later, or was not his ("tp 7311 hit after i closed", "stop 7336 hit twice lately"), or what else was hit ("stop 7298 hit tp"). */
const NOT_HIS_HIT = set('after|later|without|once|eventually|soon|next|if|when|twice|every|often|minutes|mins|min|by|before|it|my|the|a|both|them|stop|stoploss|sl|target|tgt|tp')
const LEFT = set('rest|runner|runners|remainder')
/**
 * "Tp 7311.75 hit", "7336 stop hit", "sl 7336 got hit", "full stop 7336": the price he had set, and it was reached with him in it. That is
 * where he got out.
 */
export function setAndHit(toks: readonly Tok[], i: number): boolean {
  if (!big(toks[i])) return false
  let j = i - 1
  while (j >= i - 4 && toks[j]?.sentence === toks[i]!.sentence && ((toks[j]!.kind === 'punct' && /^[:=@-]$/.test(toks[j]!.raw)) || (toks[j]!.kind === 'word' && SKIP.has(toks[j]!.w)))) j--
  // "Tp1 7307 hit", and with something said of the rest only a part of it.
  if (toks[j]?.kind === 'num' && toks[j]!.value <= 3 && SET.has(word(toks, j - 1, i))) {
    if (toks.some((tok, k) => k > i && LEFT.has(tok.w))) return false
    j--
  }
  const named = SET.has(word(toks, j, i))
  if (named && word(toks, j - 1, i) === 'full' && !['a', 'my'].includes(word(toks, j - 2, i))) return true
  // "Long 7302, 7311 tp hit": with his way in told before it.
  const after = named ? i + 1 : SET.has(word(toks, i + 1, i)) && !big(toks[i + 2]) && toks.some((tok, k) => k < i && big(tok)) ? i + 2 : -1
  if (after < 0 || (named && ['almost', 'nearly', 'never', 'no', 'if'].includes(word(toks, j - 1, i)))) return false
  let k = after
  while (k <= after + 2 && BEFORE_IT.has(word(toks, k, i))) k++
  return GOT_THERE.has(word(toks, k, i)) && !NOT_HIS_HIT.has(word(toks, k + 1, i)) && toks[k + 1]?.raw !== '?'
}

/** The price at `i` is told as his way out. */
export function exitCued(toks: readonly Tok[], i: number): boolean {
  if (namesTrade(toks, i)) return false
  if (setAndHit(toks, i)) return true
  // "Long there, 7316 out": the word after it, where none before it says how he got in.
  if (word(toks, i + 1, i) === 'out' && (!toks[i + 2] || toks[i + 2]!.sentence !== toks[i]!.sentence || toks[i + 2]!.kind === 'punct') && !entryCued(toks, i) && !sideBefore(toks, i)) return true
  // "Half 7308, rest 7315".
  const part = ['at', '@'].includes(toks[i - 1]?.raw.toLowerCase() ?? '') ? i - 2 : i - 1
  if (PART.has(word(toks, part, i))) for (let j = i + 1; j < toks.length && j <= i + 5 && toks[j]!.sentence === toks[i]!.sentence && !big(toks[j]); j++) if (REST.has(toks[j]!.w) && (big(toks[j + 1]) || big(toks[j + 2]))) return true
  let ofTrade = false
  for (let j = i - 1; j >= 0 && j >= i - 6; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return false
    if (tok.kind === 'word' && (letGo(toks, j, i) || REST.has(tok.w))) return true
    // "Closed the long at 7311", "short 7319 at 915. covered the short 7312": the trade he got out of, and then where.
    if (SIDED.has(tok.w) && (['the', 'my', 'that'].includes(word(toks, j - 1, i)) || (big(toks[j - 1]) && namesTrade(toks, j - 1)))) {
      const at = ['at', 'around', 'near', '@'].includes(toks[j + 1]!.kind === 'punct' ? toks[j + 1]!.raw : toks[j + 1]!.w)
      if (at || toks.some((other, k) => k !== i && big(other) && other.value !== toks[i]!.value && Math.abs(other.sentence - tok.sentence) <= 2 && ((k < j && [1, 2].some((step) => toks[k - step]?.w === tok.w)) || inWord(toks, k)))) {
        ofTrade = true
        continue
      }
    }
    if (big(tok) && namesTrade(toks, j)) continue
    if (tok.kind === 'punct' || (tok.kind === 'word' && (SKIP.has(tok.w) || HELD.has(tok.w) || HOW.has(tok.w) || tok.w === 'to')) || small(tok)) continue
    // "Missed my exit on the short at 6915.5": the short he had there, and no way out of it.
    return tok.kind === 'word' && EXIT_ONLY.has(tok.w) && !(ofTrade && (tok.w === 'exit' || PLANNED.has(tok.w)))
  }
  return false
}

/** The price at `i` is told as his way in. */
export function entryCued(toks: readonly Tok[], i: number): boolean {
  if (namesTrade(toks, i)) return true
  for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return false
    if (tok.kind === 'punct' || (tok.kind === 'word' && (SKIP.has(tok.w) || HOW.has(tok.w)))) continue
    return tok.kind === 'word' && (ENTRY_ONLY.has(tok.w) || (GOT_IN.has(tok.w) && !['never', 'didnt', 'it', 'price', 'they', 'what'].includes(word(toks, j - 1, i))))
  }
  return false
}

/** "Sold 7319", "bought it back at 7304": the side of the verb he did the price at `i` with. */
export function verbAt(toks: readonly Tok[], i: number): Direction | null {
  for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return null
    if (tok.kind === 'word' && (tok.w === 'sold' || tok.w === 'bought')) return tok.w === 'sold' ? 'short' : 'long'
    if (!(tok.raw === '@' || small(tok) || (tok.kind === 'word' && (SKIP.has(tok.w) || HELD.has(tok.w) || tok.w === 'back')))) return null
  }
  return null
}

const OUT_AFTER = set('out|cover|covered|exit|exited|closed|flat|sold|bought|stopped')
/** Both prices of a trade with words of their own: what each is needs no guess. */
export const bothTold = (toks: readonly Tok[], into: number, out: number): boolean =>
  (entryCued(toks, into) || sideBefore(toks, into) || SIDED.has(word(toks, into + 1, into)) || verbAt(toks, into) !== null || (into < out && out - into <= 3 && verbAt(toks, out) !== null)) && (exitCued(toks, out) || verbAt(toks, out) !== null || OUT_AFTER.has(word(toks, out + 1, out)))

/** "Short mes 7319", "long 2 at 7304": a side right before it. */
export function sideBefore(toks: readonly Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence || (tok.kind === 'punct' && tok.raw !== '@')) return false
    if (tok.kind === 'word' && SIDED.has(tok.w)) return true
    if (!(tok.raw === '@' || small(tok) || MARKETS.has(tok.w) || ['at', 'from', 'around', 'the', 'cons', 'con', 'contracts', 'micros'].includes(tok.w) || HOW.has(tok.w))) return false
  }
  return false
}

const LISTED = set('and|then|at|also|n|the|last|rest|one|con|cons|contract|contracts|half|another|final|finally|runner|runners|on|for|with|other|second|third|some|micro|micros')
const NOT_LISTED = set('after|later|was|is|were|would|wouldve|couldve|could|never|didnt|next|tagged|hit|came|got|printed|traded|went|ran|held|high|low|highs|lows|level|area|zone|target|stop|tp|sl|before')
/** Between two prices of one list of ways out: "out 7308, 7311 and 7316", "out 1 at 7308 then the rest at 7311". */
function listed(toks: readonly Tok[], a: number, b: number): boolean {
  if (toks[a]!.line !== toks[b]!.line || toks[a]!.sentence !== toks[b]!.sentence) return false
  for (let k = a + 1; k < b; k++) {
    const tok = toks[k]!
    if (!(tok.kind === 'punct' ? /^[,/&+@()]$/.test(tok.raw) : small(tok) || LISTED.has(tok.w))) return false
  }
  // "Out 7312, 7334 short out 7327", "out 7312, 7334 to 7327": the next trade's.
  const next = toks[b + 1]
  if (!next || next.sentence !== toks[b]!.sentence) return true
  // "Out 7312, 7320 tagged after": what the market did next.
  if (NOT_LISTED.has(next.w.replace(/'/g, ''))) return false
  return !SIDED.has(next.w) && !((['to', 'out'].includes(next.w) || /^(?:>|→|-|–|—)$/.test(next.raw)) && (big(toks[b + 2]) || (word(toks, b + 2, b) === 'at' && big(toks[b + 3]))))
}

const WANTED = set('wanted|want|wished|hoped|tried|asked|aimed|waited|hesitated|froze|missed|slow|get|getting|got')
const NOT_GOT = set('didnt|never|couldnt|not|cant|wasnt|without')
const GOT = set('got|filled|took|instead|entered|settled|paid|chased|shorted|longed|gave')
const NOT_TAKEN = set('entry|reentry|trade|fill|add|position|short|long|scalp|entries|chase')
const BETTER = set('better|smarter|obvious|easier|cleaner')
const PLANNED = set('stop|stoploss|sl|target|tp')
const HINDSIGHT = set('better|best|real|good|ideal|cleaner|right|correct|actual|smarter|dream|optimal|perfect|proper')
const NOT_TAKEN_AT = set('entry|entries|fill|price|spot|level|one|short|long|buy|sell|trade')
const EXTREME = set('low|lows|high|highs|top|bottom|lod|hod|peak')
const COME = set('tagged|came|come|hit|got|printed|filled|traded|reached|touched|tagged|saw|happened|triggered|gave')
const MY = set('i|my|me|out|in|long|short|entry|exit|exited|closed|covered|stopped|longed|shorted|entered')

/** From a mark or a "but" to the next one: the stretch the token stands in. */
function stretch(toks: readonly Tok[], i: number): [number, number] {
  const ends = (tok: Tok): boolean => tok.sentence !== toks[i]!.sentence || (tok.kind === 'punct' && /^[,;:]$/.test(tok.raw))
  const turns = (tok: Tok): boolean => ['but', 'then', 'so', 'and'].includes(tok.w)
  let a = i
  while (a > 0 && !ends(toks[a - 1]!) && !turns(toks[a - 1]!)) a--
  let b = i + 1
  while (b < toks.length && !ends(toks[b]!) && !turns(toks[b]!)) b++
  return [a, b]
}

/** The prices (by their tokens, in order) that he wanted and did not get: "wanted 7325 got 7323.5", "didnt get my 7300 entry, got 7302 instead", "hesitated on the 7319 short, got in late 7316". */
export function notGot(toks: readonly Tok[], prices: readonly number[]): Set<number> {
  const out = new Set<number>()
  prices.forEach((i, k) => {
    const next = prices[k + 1]
    if (next === undefined || toks[next]!.sentence !== toks[i]!.sentence || exitCued(toks, i) || exitCued(toks, next)) return
    const [a] = stretch(toks, i)
    const before = toks.slice(a, i)
    const lead = before.findLastIndex((tok) => WANTED.has(tok.w))
    if (lead < 0 || before.slice(lead + 1).some((tok) => big(tok) || ['to', 'out', 'in'].includes(tok.w))) return
    if (['get', 'getting', 'got'].includes(before[lead]!.w) && !before.slice(Math.max(0, lead - 2), lead).some((tok) => NOT_GOT.has(tok.w.replace(/'/g, '')))) return
    const between = toks.slice(i + 1, next)
    const got = between.findIndex((tok) => GOT.has(tok.w))
    if (got >= 0 && !between.slice(0, got).some((tok) => NOT_GOT.has(tok.w.replace(/'/g, '')))) out.add(i)
  })
  return out
}

/** Prices of the story that are of no trade of his, and with them the side said of one: by the token. */
function asides(toks: readonly Tok[], prices: ReadonlyArray<{ tok: number }>): Set<number> {
  const out = notGot(toks, prices.map((price) => price.tok))
  const own = (from: number, to: number): Tok[] => toks.slice(Math.max(0, from), to)
  const says = (from: number, to: number, words: Set<string>): boolean => own(from, to).some((tok) => tok.kind === 'word' && words.has(tok.w.replace(/'/g, '')))
  prices.forEach(({ tok: i }) => {
    const [a, b] = stretch(toks, i)
    const plain = (j: number): string => word(toks, j, i).replace(/'/g, '')
    const ends = (j: number): boolean => toks[j]?.sentence !== toks[i]!.sentence || toks[j]!.kind === 'punct'
    // "No reentry at 7316".
    for (let j = i - 1; j >= i - 4 && j > a; j--) if (NOT_TAKEN.has(plain(j)) && ['no', 'without', 'zero'].includes(plain(j - 1))) out.add(i)
    // "Actually short at 7318 was the better trade".
    if (['was', 'is', 'wouldve', 'would'].includes(plain(i + 1)) && says(i + 2, Math.min(b, i + 6), BETTER) && !own(a, i).some((tok) => ['the', 'my', 'that', 'this'].includes(tok.w))) for (let j = a; j < b; j++) out.add(j)
    // "Out 7311 7298 stop", "out 7311, 7298 was my stop": told as his stop or his target after it, and where neither side nor out is said of it.
    const named = [i + 1, i + 2, i + 3].findIndex((j) => PLANNED.has(plain(j)))
    const planned = named === 0 || (named > 0 && ['was', 'is', 'being', 'as'].includes(plain(i + 1)))
    // "7334 short 7339 stop 7327 out": every word after its price.
    const next = i + named + 2
    const theirs = big(toks[next]) && !(['out', ...PLANNED].includes(word(toks, next + 1, i)) && !big(toks[next + 2]))
    const sideOfOther = SIDED.has(plain(i - 1)) && big(toks[i - 2]) && toks[i - 2]!.sentence === toks[i]!.sentence && !exitCued(toks, i - 2)
    if (planned && !theirs && !exitCued(toks, i) && !entryCued(toks, i) && (sideOfOther || !sideBefore(toks, i))) out.add(i)
    // "Was in at 7304 before that", beside the In he tells: of an earlier trade.
    const earlier = plain(i + 1) === 'beforehand' ? ends(i + 2) : plain(i + 1) === 'before' && ['that', 'this', 'then'].includes(plain(i + 2)) && ends(i + 3)
    if (earlier && [exitCued, (of: readonly Tok[], j: number) => entryCued(of, j) || sideBefore(of, j)].some((way) => way(toks, i) && prices.some((price) => price.tok !== i && way(toks, price.tok)))) out.add(i)
    // "The better entry was 7309", "real short would have been 7346": where he should have been, and was not.
    const hind = own(a, i).findLastIndex((tok) => HINDSIGHT.has(tok.w))
    const copula = hind >= 0 ? own(a, i).slice(hind + 1) : []
    if (hind >= 0 && NOT_TAKEN_AT.has(copula[0]?.w ?? '') && copula.some((tok) => ['was', 'is', 'been', 'be'].includes(tok.w)) && !copula.some((tok) => tok.kind === 'num' || ['my', 'i', 'out', 'in', 'took'].includes(tok.w)) && !['my', 'a', 'took'].includes(own(a, i)[hind - 1]?.w ?? '')) for (let j = a + hind; j <= i; j++) out.add(j)
    // "7322 high of day", "7298 low of the move".
    if (EXTREME.has(plain(i + 1)) && (plain(i + 2) === 'of' || (ends(i + 2) && ends(i - 1))) && !says(a, i, MY)) out.add(i)
    // "Out just before the 7322": how near it came to a level.
    const from = ['the', 'my', 'that'].includes(plain(i - 1)) ? i - 2 : i - 1
    if (['before', 'shy'].includes(plain(from)) && (from === i - 2 || ['just', 'right', 'ticks', 'pts', 'points'].includes(plain(from - 1)))) out.add(i)
    // "Low of the move was 7298".
    const head = own(a, i).find((tok) => tok.kind === 'word' && !['the', 'and', 'my'].includes(tok.w))
    if (head && EXTREME.has(head.w) && toks[head.i + 1]?.w === 'of' && !says(a, b, MY)) out.add(i)
    // "7304 after that lol", "7318 never came", "7315 was the high".
    const leads = !own(a, i).some((tok) => tok.kind === 'num' || tok.kind === 'time' || !['the', 'it', 'hit', 'then', 'and', 'but', 'my'].includes(tok.w))
    if (leads && !says(a, b, MY)) {
      const later = COME.has(plain(i + 1)) ? i + 2 : i + 1
      const after = ['after', 'later', 'afterwards', 'soon', 'next'].includes(plain(later)) && b - i <= 5
      const never = ['never', 'didnt', 'nvr', 'wasnt'].includes(plain(i + 1)) && COME.has(plain(i + 2).replace(/^get$/, 'got'))
      const was = ['was', 'is'].includes(plain(i + 1)) && [plain(i + 2), plain(i + 3)].some((said) => EXTREME.has(said))
      if (after || never || was) out.add(i)
    }
  })
  return out
}

/** "Added at 7302", "added 1 more 7302": more of the trade he is in. */
function adds(toks: readonly Tok[], i: number): boolean {
  for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
    const tok = toks[j]!
    if (tok.sentence !== toks[i]!.sentence) return false
    if (tok.kind === 'word' && ['added', 'adding', 'add', 'adds'].includes(tok.w)) return word(toks, j - 1, i) !== 'no'
    if (!(small(tok) || (tok.kind === 'word' && (SKIP.has(tok.w) || HELD.has(tok.w) || ['more', 'another', 'again', 'one'].includes(tok.w))))) return false
  }
  return false
}

const OF_LEVEL = set('bounce|bounced|reject|rejected|rejection|retest|retested|flip|flipped|hold|held|fade|faded|tap|tapped|tag|tagged|sweep|swept|area|zone|level|support|resistance')
const RESTS = set('lined|resting|sitting|stacked|parked|piled|up|right|just|all|are|were|at|above|below|under|over|beneath')
/**
 * "7304 hold, 7331 fade, 7318 flip": two or more prices in a row, each with what it did and nothing of him, are his levels.
 * "Stops lined up at 7302", "my stops at 7302": where stops are, no way into a trade.
 */
export function levelList(toks: readonly Tok[]): Set<number> {
  const out = new Set<number>()
  let run: number[] = []
  const end = (): void => {
    if (run.length > 1) for (const i of run) out.add(i)
    run = []
  }
  const edge = (tok: Tok | undefined, of: Tok): boolean => !tok || tok.sentence !== of.sentence || tok.line !== of.line || tok.kind === 'punct'
  toks.forEach((tok, i) => {
    if (!big(tok)) return
    let from = i - 1
    while (from > i - 6 && RESTS.has(word(toks, from, i))) from--
    if (from < i - 1 && ['stops', 'liquidity'].includes(word(toks, from, i))) out.add(i)
    const own = edge(toks[i - 1], tok) && OF_LEVEL.has(word(toks, i + 1, i)) && edge(toks[i + 2], tok)
    // Straight after the one before it: nothing else between them.
    if (own && run.length > 0 && !toks.slice(run.at(-1)! + 2, i).every((between) => between.kind === 'punct')) end()
    if (own) run.push(i)
    else end()
  })
  end()
  return out
}

const WAITED = set('wait|waiting|waited|watching|watched|eyeing|level|for')
/** "Told me to wait for 7304. i did. long there, 7312 out": the one price named just before is where "there" is. The token of "there", with the price. */
export function thereIn(toks: readonly Tok[]): Map<number, number> {
  const out = new Map<number, number>()
  toks.forEach((tok, i) => {
    if (tok.kind !== 'word' || !['there', 'here'].includes(tok.w) || !SIDED.has(word(toks, i - 1, i)) || ['the', 'was', 'were', 'my', 'is'].includes(word(toks, i - 2, i))) return
    const next = toks[i + 1]
    if (next && next.sentence === tok.sentence && next.kind !== 'punct') return
    const named = toks.slice(0, i).filter((other) => big(other) && other.sentence >= tok.sentence - 2 && other.line >= tok.line - 1)
    if (named.length === 1 && WAITED.has(word(toks, named[0]!.i - 1, named[0]!.i))) out.set(i, named[0]!.i)
  })
  return out
}

/** "Half 7308", "half off at 7308", "trimmed 7308", "took one off 7308", with nothing said of the rest: not where the trade ended. */
export function partOff(toks: readonly Tok[], i: number): boolean {
  if (PART.has(word(toks, ['at', '@'].includes(toks[i - 1]?.raw.toLowerCase() ?? '') ? i - 2 : i - 1, i))) return true
  for (let j = i - 1; j >= 0 && j >= i - 5 && toks[j]!.sentence === toks[i]!.sentence; j--) {
    if (['trimmed', 'trim', 'partials', 'partial'].includes(toks[j]!.w)) return true
    if (toks[j]!.w === 'off') return [1, 2, 3].some((step) => ['half', 'some', 'most', 'one', 'partial', 'partials', 'third', 'quarter'].includes(word(toks, j - step, i)) || (toks[j - step]?.kind === 'num' && toks[j - step]!.value < 60))
  }
  return false
}

/** The word that leads up to the price at `i`: "stop at" gives "stop". */
function cueOf(toks: readonly Tok[], i: number): string {
  let j = i - 1
  while (j > i - 5 && toks[j]?.sentence === toks[i]!.sentence && (toks[j]!.kind === 'punct' ? !/^[,;]$/.test(toks[j]!.raw) : SKIP.has(toks[j]!.w))) j--
  return word(toks, j, i)
}

/** The prices (by their tokens, in order) that are ways out of one trade, list by list: "out 7308 7311 and 7316" is one list of three. */
export function outsOf(toks: readonly Tok[], all: readonly number[]): number[][] {
  const out: number[][] = []
  const aside = asides(toks, all.map((tok) => ({ tok })))
  const prices = all.filter((tok) => !aside.has(tok))
  prices.forEach((i, k) => {
    const list = out.at(-1)
    const last = list?.at(-1)
    // "Trimmed 2/3 at 7312, rest out 7308": told apart, and of one trade all the same.
    const rest = (from: number): boolean => toks[i]!.sentence - toks[from]!.sentence <= 1 && exitCued(toks, i) && toks.slice(from + 1, i).some((tok) => REST.has(tok.w)) && !toks.slice(from + 1, i).some((tok) => SIDED.has(tok.w))
    const goesOn = list !== undefined && last === prices[k - 1] && (listed(toks, last!, i) || rest(last!))
    if (goesOn) list.push(i)
    else if (exitCued(toks, i) && !PLANNED.has(cueOf(toks, i))) out.push([i])
  })
  return out
}

/** Every price of the story with what is said of it; those of no trade of his become levels, and a side said of one is dropped. */
export function settle(toks: readonly Tok[], facts: Fact[]): Fact[] {
  const prices = facts.filter((fact): fact is Price => fact.kind === 'price' && !fact.level)
  if (prices.length === 0) return facts
  const aside = asides(toks, prices)
  const told = prices.filter((price) => !aside.has(price.tok))
  const way = new Map<number, NonNullable<Price['way']>>()
  told.forEach((price, k) => {
    const before = told[k - 1]
    if (exitCued(toks, price.tok)) way.set(price.tok, before && way.has(before.tok) && way.get(before.tok) !== 'in' && listed(toks, before.tok, price.tok) ? 'more' : 'out')
    else if (before && ['out', 'more'].includes(way.get(before.tok) ?? '') && listed(toks, before.tok, price.tok)) way.set(price.tok, 'more')
    else if (entryCued(toks, price.tok) || sideBefore(toks, price.tok)) way.set(price.tok, 'in')
  })
  const sides = facts.filter((fact): fact is Extract<Fact, { kind: 'side' }> => fact.kind === 'side' && fact.strong)
  const sideOf = (i: number): string | null => sides.findLast((side) => side.tok < i)?.value ?? null
  // What he added is no trade by itself, where the trade he is in is told before it.
  const added = new Set(told.flatMap((price, k) => (k > 0 && adds(toks, price.tok) && !sides.some((side) => toks[side.tok]!.sentence === toks[price.tok]!.sentence && side.value !== sideOf(told[k - 1]!.tok)) ? [price.tok] : [])))
  return facts.flatMap((fact): Fact[] => {
    if (fact.kind === 'side') return aside.has(fact.tok) ? [] : [fact]
    if (fact.kind !== 'price' || fact.level) return [fact]
    if (aside.has(fact.tok) || added.has(fact.tok)) return [{ ...fact, level: true }]
    const how = way.get(fact.tok)
    return [how ? { ...fact, way: how } : fact]
  })
}
