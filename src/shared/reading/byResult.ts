/**
 * A trade he took, told by its side and how it went and by no number: "lost one forcing a long that never set up", "lost on
 * a short, chased it", "won a long off the sweep", "faded the open with a short, lost", "one short at 9:18, stopped".
 *
 * What he says he lost, won or got stopped on he was in, whatever stands beside it: "never set up" is what he thinks of it now, and
 * "ran without me" what price did once he was out. So it is never a setup he let go (reading/pass.ts), and the day reader makes it
 * a trade like any other (trades/dayreader/read.ts).
 *
 * Not one he only might have lost ("wouldve lost that short"), nor what else can be lost ("lost my focus on the long": noResult.ts).
 * Whose it is, and of which day, is the caller's to say (reading/whose.ts).
 */
import type { Tok } from '../trades/dayreader/scan'
import type { Direction } from '../trades/types'
import { noResultAt } from './noResult'
import { unquoted } from './slip'

export interface ByResult {
  /** Where its side is said. */
  side: number
  direction: Direction
  outcome: 'win' | 'loss' | 'breakeven' | null
}

const set = (list: string): Set<string> => new Set(list.split('|'))
const SIDES: Record<string, Direction> = {
  long: 'long', longs: 'long', longed: 'long', longing: 'long', buy: 'long', buys: 'long', call: 'long', calls: 'long',
  short: 'short', shorts: 'short', shorted: 'short', shorting: 'short', sell: 'short', sells: 'short', put: 'short', puts: 'short'
}
const HE_DID = set('longed|shorted')
/** He says how one of his went: the words, and what they make of it. After the first of them stands the trade, or it stood before. */
/** (A stop can be hit in the green, and the one-trade reader weighs that.) */
const RESULTS: ReadonlyArray<[RegExp, ByResult['outcome']]> = [
  [/^(?:lost|losing|blew)(?= )|^lost$/, 'loss'],
  // ("Stopped taking longs": a habit he dropped.)
  [/^(?!stopped \S+ing )(?:got |was |been |im |i am |and |just )?stopped(?: (?:out|me out))?(?! (?:trading|being|looking|working|caring|by|to|myself|short|just|right|\S+ (?:ticks?|points?|pts?) (?:short|away|before)))/, null],
  [/^(?:took|ate|taking|eating|had) (?:a|an|the|another|my) (?:(?:quick|small|big|tiny|full|fat|dumb|stupid|clean|first|second) )*(?:l|loss|loser)(?= |$)/, 'loss'],
  [/^(?:for (?:a|the) )(?:(?:quick|small|big|tiny|full) )*(?:l|loss|loser)(?= |$)/, 'loss'],
  [/^(?:got|been|was) (?:smoked|burned|burnt|cooked|run over|ran over|wrecked|rekt|smacked|steamrolled|chopped(?: up| out)?|blown out|faked out|trapped|punished)(?= |$)/, 'loss'],
  [/^won(?= |$)/, 'win'],
  [/^(?:took|had|got|banked|caught|grabbed) (?:a|an|the|another|my) (?:(?:quick|small|big|tiny|full|nice|clean|good|first|second) )*(?:w|win|winner)(?= |$)/, 'win'],
  [/^(?:for (?:a|the) )(?:(?:quick|small|big|tiny|full|nice) )*(?:w|win|winner)(?= |$)/, 'win'],
  [/^(?:loss|loser|losing trade)(?: (?:was|is|came|on|from))+(?= )/, 'loss'],
  [/^(?:win|winner|winning trade)(?: (?:was|is|came|on|from))+(?= )/, 'win'],
  // "My second was a win, long 9:55".
  [/^was (?:a|an|another|the|my) (?:(?:quick|small|big|tiny|full|dumb|stupid|clean|only) )*(?:loss|loser|l)(?= |$)/, 'loss'],
  [/^was (?:a|an|another|the|my) (?:(?:quick|small|big|tiny|full|nice|clean|only) )*(?:win|winner|w)(?= |$)/, 'win'],
  [/^(?:got |was )?in and out of(?= )/, null],
  [/^made (?:it|that|some|money|it all|some of it)(?: back)? on(?= )/, 'win'],
  // "Im down on a short rn": he is in it.
  [/^(?:im|i am|(?:i )?was|still)(?: (?:still|already|now|currently|like|a bit|way))* (?:up|down|in|red|green|holding)(?: (?:on|in))?(?= (?:a|the|my|this|that) )/, null],
  // "9:10 short, L".
  [/^l(?= ?(?:[.,!;)]|$))/, 'loss'],
  [/^w(?= ?(?:[.,!;)]|$))/, 'win'],
  [/^that one (?:paid|worked|won|hit)(?= |$)/, 'win'],
  [/^(?:scratched|broke even|(?:got )?out (?:at |for )?(?:be|even|breakeven))(?= |$)/, 'breakeven']
]
const FIRST = set('made|that|in|l|w|loss|loser|losing|win|winner|winning|im|i|still|lost|losing|blew|got|was|been|stopped|took|ate|taking|eating|had|for|won|banked|caught|grabbed|scratched|broke|out')
/** What he did that is a trade by itself where its side stands right by it, however it went: "chased a short", "fomod into a long". */
const DID = /^(?:tried(?= (?:a|an|the|another|one|that|my) )|chased|forced|fomod|fomoed|faded|revenged|revenge traded|jumped|got (?:in|into)|got caught|got trapped)(?= |$)/
/** Between the result and the side: "lost ON A QUICK 9:20 short", "lost ONE FORCING A short", "stopped OUT OF MY FIRST long". */
const TO_SIDE = set(
  'a|an|the|my|this|that|one|another|on|at|with|in|of|from|out|off|trying|to|a|for|again|just|quick|small|big|tiny|dumb|stupid|silly|bad|ugly|good|nice|clean|early|late|first|second|third|last|next|other|same|counter|trend|countertrend|revenge|fomo|scalp|trade|trades|position|entry|chasing|forcing|fading|taking|catch|chase|fade|force|get|take|go|be|entering|going|doing|catching|shorting|longing|me|mes|es|nq|mnq|micro|micros|mini|cons|con|contract|contracts|some|money|premarket|morning|afternoon|open|opening|reversal|breakout|continuation|random|little|fucking|damn|quickly|instantly|on|because|cause|cuz|bc|i|was|were|am|chased|forced|faded|fomod|fomoed|took|tried|got|into'
)
/** With one of these between, or right before, it was none: a wish, a fear, a plan, what he did not do. */
const NOT_SO = set('wouldve|would|couldve|could|might|if|dont|didnt|not|never|almost|nearly|without|afraid|scared|unless|until|till|avoid|hate|want|wanna|havent|hadnt|cant|wont|should|shouldve|no|instead|rather|than|gonna|will|ill|id|risk|worried|missed|skipped|passed|avoided|dodged|glad')
/** What a stretch about a trade ends at: another one begins, or what he let go. */
const ENDS = set('instead|missed|skipped|passed|miss|then|but|however|ignored|watched')
const word = (tok: Tok): string => (tok.kind === 'word' ? unquoted(tok.w) : tok.kind === 'num' ? '#n' : tok.kind === 'time' ? '#t' : tok.raw)

export function byResult(toks: readonly Tok[]): ByResult[] {
  const out: ByResult[] = []
  const words = toks.map(word)
  /** "Lost a trade at 9:16.", with no side in it: the next sentence may say which. */
  let open: ByResult['outcome'] = null
  /** The side of the one he missed just before: "missed a long at 9:05. chased it at 9:15 and lost". */
  let gone: { direction: Direction; line: number } | null = null
  for (let t0 = 0; t0 < toks.length; ) {
    let t1 = t0
    while (t1 < toks.length && toks[t1]!.sentence === toks[t0]!.sentence) t1++
    const line = words.slice(t0, t1).join(' ')
    for (let k = t0; k < t1; k++) {
      if ((words[k] === 'long' || words[k] === 'short') && MISSED_IT.test(words.slice(t0, k).join(' '))) gone = { direction: SIDES[words[k]!]!, line: k }
      if (!gone || k <= gone.line || !GETS_IN_BY.test(words[k]!)) continue
      const after = GOT_IN_AFTER.exec(words.slice(k, t1).join(' '))
      if (!after || NOT_SO.has(words[k - 1] ?? '') || words[k - 1] === 'he' || words.slice(k, t1).some((one) => Object.hasOwn(SIDES, one)) || toks.slice(k, t1).some((tok, n) => tok.kind === 'num' && !tok.suffix && !UNIT.test(words[k + n + 1] ?? ''))) continue
      const how = /(?:^| )(?:lost|stopped|loss|smoked|cooked|burned)(?: |$)/.test(after[0]) ? /stopped/.test(after[0]) ? null : 'loss' : /(?:^| )(?:won|win|paid|worked)(?: |$)/.test(after[0]) ? 'win' : null
      const named = words.slice(k, k + 4).findIndex((one) => /^(?:it|another|second|2nd|next|other)$/.test(one))
      out.push({ side: k + Math.max(0, named), direction: gone.direction, outcome: how })
      gone = null
    }
    if (words.slice(t0, t1).some((one) => Object.hasOwn(SIDES, one))) {
      read(words, t0, t1, out)
      const which = open === null ? null : WHICH.exec(line)
      if (which) {
        const side = t0 + which[0].trimEnd().split(' ').length - 1
        const had = out.find((one) => one.side === side)
        if (had) had.outcome ??= open
        else out.push({ side, direction: SIDES[words[side]!]!, outcome: open })
      }
      open = null
    } else {
      // "I cant believe i took that short. lost obviously".
      const how = SO_IT_WENT.exec(line)
      const took = how && t0 > 0 ? THAT_ONE.exec(words.slice(Math.max(0, t0 - 8), t0).join(' ')) : null
      if (took) {
        let side = t0 - 1
        while (!Object.hasOwn(SIDES, words[side]!)) side--
        if (!out.some((one) => one.side === side)) out.push({ side, direction: SIDES[words[side]!]!, outcome: how![1] === 'won' ? 'win' : how![1] === 'lost' ? 'loss' : null })
      }
      open = ONE_LOST.test(line) ? 'loss' : ONE_WON.test(line) ? 'win' : null
    }
    t0 = t1
  }
  return out
}
const THEIRS = /(?:^| )(?:buyers|sellers|bulls|bears|everyone|everybody|people|retail|they)(?: (?:all|just|really|finally|probably))?$/
const HE_TOOK = /^(?:(?:at )?#t )?(?:(?:that|which) )?i (?:did )?(?:(?:just|actually) )?(?:took|take|caught)(?: (?!off|profit|it off)|$)/
const UNIT = /^(?:pts?|points?|handles?|ticks?|r)$/
const MISSED_IT = /(?:^| )(?:missed|skipped|(?:didnt|never|not) (?:take|get|got)(?: filled)?|never filled|passed on|hesitated on|froze on)(?: (?:out|on|filled|the|a|an|my|that|first|1st|early|clean|good|#t))* ?$/
/** The words the next pattern can begin with. */
const ON_IMPULSE = new Set(['chased', 'forced', 'fomod', 'fomoed', 'faded', 'revenged', 'revenge', 'jumped', 'tried'])
const GETS_IN_BY = /^(?:chased|took|caught|grabbed|got|jumped|fomod|fomoed|entered)/
/** He got in after all, on the next one or too late, and says when or how it went. */
const GOT_IN_AFTER = /^(?:(?:chased|took|caught|grabbed) (?:it|another(?: one)?|the (?:second|2nd|next|other)(?: one)?)|got (?:another(?: one)?|the (?:second|2nd|next|other)(?: one)?|(?:back )?in)|(?:jumped|fomod|fomoed|chased) in|entered)(?: (?:late|after|again|anyway|at the (?:top|high|low|bottom)))*(?:(?: at)? #t.*|.*(?:^| )(?:lost|stopped|loss|smoked|cooked|burned|won|win|paid|worked)(?= |$).*)$/
const SO_IT_WENT = /^(?:(?:and|of course|ofc|obviously|so|it|sure enough) )*(lost|won|stopped|got stopped)(?: (?:out|it|obviously|of course|ofc|lol|again|too|right away))*(?: [.,!])?$/
const THAT_ONE = /(?:^| )i (?:(?:actually|even|still|just|really) )?took (?:that|this|a|the|another) (?:[a-z]+ )?(?:long|short)(?: [.,!])?$/
const WHICH = /^(?:[-–—] )?(?:(?:it|that|this|which) was )?(?:(?:a|an|the|my|another|quick|dumb|stupid|small|#t|at) )*(?:longs?|shorts?)(?= (?:at |off |from |into |on |again|again |[.,!;]|cause |bc |because |#)|$)/
const ONE_LOST = /^(?:(?:ok|so|i|just|and|well|yeah|today|this morning) )*(?:lost (?:a|an|one|my|the|another)(?: (?:first|second|third|last|quick|dumb|stupid|small|early))*(?: (?:trade|one|scalp))?|(?:(?:a|my|another|first|second|quick|one|the) )+(?:loss|loser)|(?:the )?(?:one|trade) i took lost)(?: (?:already|today|at #t|early|of the (?:day|week|month)|this morning|right away|again))*(?: [.,!:;])?$/
const ONE_WON = /^(?:(?:ok|so|i|just|and|well|yeah|today|this morning) )*(?:won (?:a|an|one|my|the|another)(?: (?:first|second|third|last|quick|small|early))*(?: (?:trade|one|scalp))?|(?:(?:a|my|another|first|second|quick|one|the) )+(?:win|winner)|(?:the )?(?:one|trade) i took won)(?: (?:already|today|at #t|early|of the (?:day|week|month)|this morning|right away|again))*(?: [.,!:;])?$/

function read(words: readonly string[], t0: number, t1: number, out: ByResult[]): void {
  const none = noResultAt(words.slice(t0, t1))
  const used = new Set<number>()
  /** Where the words turn to something else before `k`, back to there; and after it, up to there. */
  const from = (k: number): number => {
    let j = k
    while (j > t0 && !ENDS.has(words[j - 1]!) && !/^[;:]$/.test(words[j - 1]!) && k - j < 14) j--
    return j
  }
  const isSide = (k: number): boolean => {
    const one = words[k]!
    if (!Object.hasOwn(SIDES, one) || used.has(k)) return false
    // "2 ticks short", "that long to fill", "a short while": a length.
    if ((one === 'long' || one === 'short') && (/^(?:while|time|day|days|night|week|weekend|morning|term|of|break|staffed|ago|enough|mood|game|meeting|walk|drive|nap|list|way|run|haul|story|wait|bias|biased)$/.test(words[k + 1] ?? '') || /^(?:so|too|how|as|very|ticks?|points?|pts?|cut|fell|came|just|stopped)$/.test(words[k - 1] ?? ''))) return false
    return !/^(?:buy|sell|call|put|calls|puts|buys|sells)$/.test(one) || /^(?:a|an|the|my|another|on|some|those|\S*ing|quick)$/.test(words[k - 1] ?? '')
  }
  /** The side is of one he saw and let go: "the long i missed". */
  const letGo = (k: number): boolean => /^(?:(?:setup|trade|call|idea|entry|one) )?(?:(?:that|which) )?i (?:\S+ ){0,2}?(?:missed|skipped|passed|didnt|never|let|ignored|watched|sat|wanted|liked|saw|shouldve)(?: |$)/.test(words.slice(k + 1, Math.min(t1, k + 8)).join(' '))
    || /^(?:missed|skipped)$/.test(words[k - 1] ?? '') || /(?:^| )(?:missed|skipped|passed on|let|sat out)(?: \S+){0,3}$/.test(words.slice(Math.max(t0, k - 5), k).join(' '))
  const put = (side: number, outcome: ByResult['outcome']): void => {
    used.add(side)
    const had = out.find((one) => one.side === side)
    if (had) had.outcome ??= outcome
    else out.push({ side, direction: SIDES[words[side]!]!, outcome })
  }
  // "The short at 9:20 that i took was fine".
  for (let k = t0; k < t1; k++) if (isSide(k) && HE_TOOK.test(words.slice(k + 1, k + 8).join(' '))) put(k, null)
  for (let k = t0; k < t1; k++) {
    // "Tried a long 9:41, didnt work": of one he was in, never of one he saw.
    const his = words[k] === 'didnt' && words[k + 1] === 'work' ? out.filter((one) => one.side >= t0 && one.side < k).at(-1) : undefined
    if (his) his.outcome ??= 'loss'
    if (none.has(k - t0) || !(FIRST.has(words[k]!) || ON_IMPULSE.has(words[k]!))) continue
    // ("Took the short, buyers got trapped": theirs.)
    if (THEIRS.test(words.slice(Math.max(t0, k - 2), k).join(' '))) continue
    const ahead = words.slice(k, Math.min(t1, k + 8)).join(' ')
    const said = RESULTS.find(([find]) => find.test(ahead))
    const does = !said && DID.test(ahead)
    if (!said && !does) continue
    // "I would have lost", "almost got stopped", "dont wanna lose a short".
    const start = from(k)
    if (words.slice(Math.max(start, k - 4), k).some((one) => NOT_SO.has(one))) continue
    const length = (said ? said[0] : DID).exec(ahead)![0].trim().split(' ').length
    // After it: "lost one forcing a short", "stopped out on my first long".
    let side = -1
    for (let j = k + length; j < Math.min(t1, k + length + 12); j++) {
      // ("Jumped on a call with my mom".)
      if (isSide(j) && !(does && /^calls?$/.test(words[j]!))) {
        side = j
        break
      }
      // "Won my first trade, long off onl": which one.
      if (words[j] === ':' && j === k + length) continue
      if (/^[,:–—-]$/.test(words[j]!) && words.slice(k + length, j).some((one) => /^(?:trade|one|position|scalp|first|second|third|last)$/.test(one)) || (words[j] === ',' && j === k + length && words[k] === 'was')) continue
      if (!TO_SIDE.has(words[j]!) && !/^#[nt]$/.test(words[j]!)) break
    }
    if (side >= 0 && !letGo(side) && !(side === k + length && does && words[side] === 'short' && /^(?:of|on)$/.test(words[side + 1] ?? ''))) {
      put(side, said ? said[1] : null)
      k = side
      continue
    }
    if (!said) continue
    // Before it: "one short at 9:18, lost", "shorted at 9:31 and lost", "my long got stopped". The nearest, and in no other's words.
    for (let j = k - 1; j >= start; j--) {
      const own = out.find((one) => one.side === j)
      if (!own && !isSide(j)) continue
      // "Longs won that one", "shorts got smoked": everyone's.
      if (!own && /^(?:(?:got|get|were|are|all|just) ?)*$/.test(words.slice(j + 1, k).join(' ')) && /^(?:longs|shorts)$/.test(words[j]!) && !/^(?:my|both|the|two|#n)$/.test(words[j - 1] ?? '')) break
      const lead = words.slice(Math.max(start, j - 4), j)
      const his = own || HE_DID.has(words[j]!) || /(?:^| )(?:a|an|one|my|another|quick|took|tried|caught|second|first|with|the|#n|#t|into|went|got)(?: \S+)?$|(?:^| )(?:i was|im|i am)$/.test(lead.join(' ')) || j === start || /^[,.:–—-]$/.test(words[j - 1]!)
      if (his && !letGo(j) && !lead.some((one) => NOT_SO.has(one)) && !words.slice(j + 1, k).some((one) => NOT_SO.has(one))) put(j, said[1])
      break
    }
  }
}
