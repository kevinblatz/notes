/**
 * The setups he let go, as a day tells them: one is told three times over ("missed the long at 8:52" ... "that long i missed ran 55"),
 * with its reason in a paragraph of its own, and its side in the last of them. reading/pass.ts finds each telling by itself; here they
 * are put together, so that one setup is one, with all he says of it, whichever telling says it.
 *
 *   tellings   those pass.ts found, and the ones that only name it: "that long i missed ran 60", "missed another at 9:40"
 *   not one    a friend's, a rule to himself, the trade he was still mad about; pass.ts reads a sentence, and these take more than one
 *   goes on    the sentence after it that says why he was out, or how far it went
 *   what of it its side when he only says up or down, its time, how far it ran: never from his reason, his stop or his target
 *   the same   reading/sameSetup.ts says which are one
 */
import type { Tok } from '../trades/dayreader/scan'
import type { Direction } from '../trades/types'
import { farthest, noMove, signedFor } from './howFar'
import type { Pass, PassReading, Span } from './pass'
import { namesOf, whichSetup, type SetupTold, type ToldAs } from './sameSetup'
import { sideByTurn } from './turn'

export interface StoryContext {
  /** Every sentence as pass.ts reads it: lower case, no apostrophes, "#p" a price, "#t" a time, "#n" another number. */
  norm: readonly string[]
  /** Tokens of the sides of trades he was in. */
  took: ReadonlySet<number>
  /** Stretches that are no doing of his today: a friend's, a replay, a question, another day. */
  notHis: ReadonlyArray<Span>
  /** Is this sentence of another day? */
  otherDay: (line: string) => boolean
  practice: boolean
  written?: ReadonlyArray<Span & { minute: number }>
  /** What of the market his words name, with where. */
  market: () => ReadonlyArray<{ key: string; from: number; to: number }>
}

// ---------------------------------------------------------------- how he names one

const JUST = '(?:(?:just|also|still|totally|fully|really|completely|def|definitely|literally|basically|fucking|somehow|straight|up|ended|even|actually|kinda|stupidly|dumbly|unfortunately|sadly|then) )*'
const LET_GO = '(?:missed(?: out)?(?: on)?|skipped(?: on)?|passed(?: up)?(?: on)?|let (?:(?:it|that) )?(?:go|slip|walk|run|pass)(?: of| by| away)?|sat out|ignored|(?:didnt|did not|never)(?: even)? (?:take|took|get|got|catch|caught|enter|entered|click|clicked|trade|traded)(?: in| into)?|(?:shouldve|should have|shoulda) (?:taken|took|been in)|hesitated on|froze on|chickened out (?:of|on)|bailed on)'
const NOUN = '(?:longs?|shorts?|buys?|sells?|calls?|puts?|trades?|setups?|moves?|plays?|entry|entries|ones?|winners?|reversal|runner|opportunity)'
const TELLS = '(?!i |im |but |and |then |so |because |bc |cuz |cause |which |if )[^ .,;:!?–—-]+ '
/** "That long i missed", "the one off pdl that i let go", "trade i missed". */
const NAMED = new RegExp(`(?<![^ ])(?:(the|that|this|those|these|my|a|an|another|one|only|other|second) )?((?:(?!i |im |but |and |then |so |was |is |missed |took |lost )[^ .,;:!?–—-]+ ){0,3}?)(${NOUN}|(?<=(?:a|the|my) )(?:second|third|fourth|2nd|3rd)) (?:${TELLS}){0,6}?(?:(?:that|which) )?(?:i|ive|id) ${JUST}${LET_GO}(?![^ ])`, 'g')
/** "The missed long", "missed trade was": what he calls it. */
const CALLED = new RegExp(`(?<![^ ])(?:(the|that|this|my|a|an|another|other|one|only|biggest|main) )(?:[a-z]+ )??missed ${NOUN}(?![^ ])|(?<=^|[.,;:–—-] |^(?:and|so|but|ok|anyway|btw|today|the|#t|todays) )missed (?:trade|setup|one|opportunity|play|move)(?= (?:was|is|were|today|of|this|[:=–—-]))`, 'g')
/** "Missed a long", "missed another at 9:40", "didnt take the short". */
const LET = new RegExp(`(?<![^ ])(also |again )?${JUST}(?<!(?:the|that|this|my|a|an|another|one|other|biggest|main) )${LET_GO} (?:(another(?: one)?|(?:one|1|two|2) more|(?:a|the|my|1) (?:second|2nd|third|3rd|other)|the next|the|that|this|those|these|a|an|one|my|some) )?(?:(?:(?!i |im |but |and |then |so )[^ .,;:!?–—-]+ ){0,4}?${NOUN}(?![^ ])|(?<=(?:another|more|second|2nd|third|3rd|one) )(?!#n(?! (?:long|short))|(?:points?|pts|ticks?|handles?)(?: |$)))`, 'g')
const GOT_AWAY = /(?<![^ ])(the|that) (?:one|long|short|trade|setup|move) (?:that |which )?(?:(?:really|just|completely) )*got away(?![^ ])/g
/** "Long at 9:36 worked perfect but i wasnt in it", "shouldve been long from 9:36, it did 66". */
const NOT_IN = /(?<![^ ])(?:i )?(?:wasnt|was not|never was|wasnt even) (?:even )?in (?:it|that|that one|this one)(?= (?:[.,!;)]|and|but|so|because|bc|cuz|lol|smh|when|today|at all|anymore)|$)/g
const SHOULD_HAVE = /(?<![^ ])(?:shouldve|should have|shoulda) (?:been|gone|went|longed|shorted)(?: (?:a|the|that|just))?(?: (?:long|short))?(?![^ ])/g
/** "Another one at 11:10 on the retest, didnt click that either". */
const ANOTHER_GONE = new RegExp(`(?<![^ ])(?:then |and |got )*another (?:one|long|short|setup)(?: [^ ]+){0,9}? (?:didnt|did not|never) (?:take|took|click|clicked|press|pressed|trust|trade)(?: (?:it|that|this|one))*(?: (?:one )?either)?(?![^ ])`, 'g')
/** "Ten minutes later the same setup came again and i hesitated". */
const SAME_AGAIN = /(?<![^ ])(?:the |that )?(?:exact )?same (?:setup|idea|thing|trade|one|move|level|spot) (?:came|set up|setup|happened|showed up|printed|was there|formed|again|at #t|#t)(?: (?:up|back|again))*(?![^ ])/g
const LEFT_ALONE = new RegExp(`(?:^| )(?:i )?(?:just )?(?:hesitated|froze|watched|${LET_GO})(?: |$)`)
/** "He took the short at 9:20, i didnt take it": the letting go is his, whoever took it. */
const I_LET_GO = new RegExp(`(?:^| )i ${JUST}${LET_GO}(?: |$)`)
const OF_A_TRADE = /(?:^| )(?:exit|entry|target|tp|tp1|tp2|stop|rest|top|bottom|add|fill|get out|half|runner|on my|of my)(?: |$)/

/** Someone who does it, at the head of its clause: from there on it is theirs, till he comes back to himself. */
const SOMEONE = /^(?:he|she|they|everyone|everybody|nobody|someone|somebody|people|traders|retail|(?:(?:my|the|this|some|a|one|another|most|all) )(?:[a-z]+ )??(?:buddy|buddies|friends?|homies?|bro|brother|cousin|wife|girlfriend|gf|dad|mentor|coach|teacher|roommate|coworker|guys?|dudes?|kids?|people|traders|room|chat|discord|server|group|bots?|algos?|indicators?|signals?|scripts?|alerts?)|bots?|algos?)$/
/** To himself, or of any day: a rule, a habit, a wish. */
const RULE = /(?:^| )(?:if|when|whenever|every time|everytime|you|u|ull|youll|dont|never|always|keep|keeps|need to|gotta|got to|have to|has to|quit|stop|rather|better|usually|sometimes|tend to|most|hate|lets|let us|please|must|should|unless|until|till|til|would|might|may|could|gonna|going to|want to|wanna|will|ill|hope|hoping)(?: [^ ]+){0,3}$/
const RULE_SENTENCE = /^(?:(?:and|so|but|ok|also) )?(?:(?:my |the |a |todays |new |note |big )*(?:rules?|lessons?|reminder|note to self|takeaways?|remember)(?: |$)|(?:dont|never|always|stop|quit|wait|no more) (?!was|were))/
const TO_HIMSELF = /^(?:(?:and|so|but|ok|also) )?(?:dont|stop|quit|no more) (?!it )/
/** "Glad i dont follow that thing", "i never listen to it": of a tool, any day. */
const NEVER_HIS = /(?:^| )i (?:dont|do not|never|wont|cant) (?:even )?(?:follow|listen|trust|use|copy|care)(?: |$)/
/** Words that say he is out of everything, and of no setup by themselves. */
const OUT_ALL = /^(?:(?:im |i am |so |just )*(?:sitting|staying|stay|sat|sit|stayed)(?: (?:it|this one|today))? (?:out|flat)|no (?:trade|trades|setup|entry|position)|flat|sidelined|on the sidelines|nothing)(?: |$)/
const ONLY_IF = /(?:^| )(?:id|i would|ill|i will|im gonna|gonna|going to|want to|wanna|might|maybe|looking to|looking for|watching for|plan is|plan)(?: |$)(?=.*(?:^| )(?:if|when|once|unless|until|till|til)(?: |$))|(?:^| )(?:if|when|once)(?: |$)(?=.*(?:^| )(?:id|i would|ill|i will|gonna|might|maybe|look|looking)(?: |$))/
const A_MISSED_ONE = /^(?:a|an|every|any|one) missed (?:trade|setup|one|entry|opportunity|move) (?:is|isnt|beats|costs|doesnt|wont|will|can|hurts|never)(?: |$)/

/** `cut`: of its sentence, only its own clause. `adds`: it is a telling by itself, where pass.ts finds none. The rest only say how he brings up one that it found. */
interface Anchor { t0: number; t1: number; told: ToldAs; adds: boolean; cut: boolean }
/** `unsided`: the side in its words is what he was looking for instead. */
interface Telling { pass: Pass; toks: Set<number>; told: ToldAs; at: number; unsided?: boolean }
interface Line { t0: number; t1: number; line: string; para: number; tokAt: (char: number) => number }

const TOLD: Record<string, ToldAs> = { the: 'plain', my: 'plain', that: 'known', this: 'known', those: 'known', these: 'known', a: 'new', an: 'new', one: 'new', some: 'new' }

/** Those pass.ts found, put together. The same object when there is nothing to do. */
export function putTogether(text: string, toks: readonly Tok[], core: PassReading, context: StoryContext): PassReading {
  const { norm, took } = context
  const lines = linesOf(text, toks, norm)
  const lineOf = lines.flatMap((one) => new Array<Line>(one.t1 - one.t0).fill(one))
  const lineAt = (k: number): Line => lineOf[k]!
  const notHis = (k: number): boolean => context.notHis.some((span) => toks[k]!.from >= span.from && toks[k]!.to <= span.to)

  // ---- where he names one
  const anchors: Anchor[] = []
  let foreign = false
  for (const one of lines) {
    if (!/(?:^| )(?:same|missed|skipped|passed|let|sat|ignored|didnt|did|never|wasnt|was not|shouldve|should|shoulda|hesitated|froze|chickened|bailed|got)(?: |$)/.test(one.line)) continue
    const elsewhen = context.otherDay(one.line)
    const put = (found: RegExpMatchArray, told: ToldAs, named: boolean): void => {
      const t0 = one.tokAt(found.index!)
      const t1 = one.tokAt(found.index! + found[0].trimEnd().length - 1) + 1
      if (anchors.some((had) => had.t0 < t1 && t0 < had.t1)) return
      for (let k = t0; k < t1; k++) if (took.has(k)) return
      // "Yesterday i missed a long, today i missed the short at 9:20": only the first is of another day.
      const now = elsewhen && TODAY.test(aroundIt(norm, one, t0, t1)) && !context.otherDay(aroundIt(norm, one, t0, t1))
      if (context.practice || (notHis(t1 - 1) && !now) || theirs(norm, one, t1 - 1) || (elsewhen && !now)) {
        foreign = true
        return
      }
      const before = one.line.slice(0, found.index!).trimEnd()
      if (/\?/.test(one.line) || RULE_SENTENCE.test(one.line) || A_MISSED_ONE.test(one.line.slice(found.index!)) || (!named && RULE.test(clauseEnd(before)))) return
      // "The long i missed", when the only one told so far is a friend's or last week's: that one.
      if (told === 'known' && foreign && anchors.length === 0) return
      // "Then missed the real move, long again at 9:50".
      const which = sideNamed(norm, t0, t1) === null && WHICH_ONE.test(norm.slice(t1, t1 + 5).join(' '))
      anchors.push({ t0, t1, told, cut: now || (which && sideNamed(norm, one.t0, t0) !== null), adds: now || which || / same /.test(found[0]) || (named && told !== 'new') || told === 'another' || /(?:^| )(?:calls|puts|buys|sells)$/.test(found[0].trimEnd()) })
    }
    for (const found of one.line.matchAll(NAMED)) {
      const more = /^(?:another|second|other)$/.test(found[1] ?? '') || /(?:^| )(?:second|2nd|third|3rd|fourth|other|next)(?: |$)/.test(`${found[2] ?? ''} ${found[3]!}`)
      if (/s$/.test(found[3]!) && !/^(?:those|these|calls|puts|buys|sells)$/.test(/^(?:calls|puts|buys|sells)$/.test(found[3]!) ? found[3]! : found[1] ?? '')) continue
      put(found, more ? 'another' : /^(?:a|an|one)$/.test(found[1] ?? found[3]!) ? 'new' : 'known', true)
    }
    for (const found of one.line.matchAll(ANOTHER_GONE)) put(found, 'another', true)
    for (const found of one.line.matchAll(SAME_AGAIN)) if (LEFT_ALONE.test(one.line.slice(found.index)) || LEFT_ALONE.test(lines[lines.indexOf(one) + 1]?.line ?? '')) put(found, 'another', true)
    for (const found of one.line.matchAll(GOT_AWAY)) put(found, 'known', true)
    if (sideNamed(norm, one.t0, one.t1) !== null) for (const found of one.line.matchAll(NOT_IN)) put(found, 'plain', true)
    // (Without its time or how far it went it is what he thinks of the trade he was in.)
    if (SOME_OF_IT.test(one.line)) for (const found of one.line.matchAll(SHOULD_HAVE)) if (sideNamed(norm, one.tokAt(found.index), one.tokAt(found.index + found[0].length - 1) + 1) !== null && SOME_OF_IT.test(clauseOf(one.line, found.index))) put(found, 'plain', true)
    for (const found of one.line.matchAll(CALLED)) put(found, found[1] === undefined ? 'plain' : /^(?:another|other)$/.test(found[1]) ? 'another' : /^(?:a|an|one)$/.test(found[1]) ? 'new' : 'known', true)
    for (const found of one.line.matchAll(LET)) {
      const which = found[2] ?? ''
      const more = !!found[1] || /(?:^| )also $/.test(one.line.slice(0, found.index)) || (which !== '' && !Object.hasOwn(TOLD, which))
      const last = found[0].trimEnd().split(' ').at(-1)!
      if (/^(?:longs|shorts|trades|setups|moves|plays|entries|ones|winners)$/.test(last)) continue
      put(found, more ? 'another' : TOLD[which] ?? 'new', false)
      // "Missed the long at 9:05. got in late at 9:12, stopped", "shorted at 9:33 and won ... missed the short at 10:12": one with a time
      // of its own is one of its own, whatever he took. ("Missed the exit on my short at 9:50" is of that one, and
      // "froze on the short at 9:15" is said as often of a trade he was in.)
      const mine = anchors.at(-1)
      if (!mine || mine.t0 < one.t0 || OF_A_TRADE.test(found[0]) || /(?:^| )(?:froze|hesitated|chickened|bailed)(?: |$)/.test(found[0]) || sideNamed(norm, mine.t0, mine.t1) === null) continue
      const own = norm.slice(mine.t0, one.t1)
      const taken = own.findIndex((_, n) => took.has(mine.t0 + n))
      if ((taken < 0 ? own : own.slice(0, taken)).includes('#t')) mine.adds = true
    }
  }
  const lists = listed(text, toks, lines, norm, (k) => took.has(k) || notHis(k))
  if (core.passes.length === 0 && lists.length === 0 && !anchors.some((one) => one.adds)) return core
  anchors.sort((a, b) => a.t0 - b.t0)

  // ---- each telling
  const held = [...core.held]
  const tellings: Telling[] = []
  const used = new Set<number>()
  const dropped: Pass[] = []
  for (const item of lists) {
    item.forEach((k) => used.add(k))
    const [first, last] = [item[0]!, item.at(-1)!]
    const inIt = core.passes.find((pass) => pass.cue.from >= toks[first]!.from && pass.cue.to <= toks[last]!.to)
    tellings.push({ toks: new Set(item), told: item === lists[0] ? 'new' : 'another', at: first, pass: { ...PLAIN, side: sideNamed(norm, first, last + 1), price: priceIn(norm, toks, item), another: item !== lists[0], why: inIt?.why ?? 'said', cue: { from: toks[first]!.from, to: toks[first]!.to } } })
  }
  const tookLines = [...new Set([...took].map(lineAt))]
  for (const pass of core.passes.map((one) => ({ ...one }))) {
    if (lists.length > 0 && pass.spans.some((span) => within(toks, span).some((k) => used.has(k)))) continue
    const own = new Set<number>(pass.spans.flatMap((span) => within(toks, span)))
    // "Lost one forcing a long, gotta quit doing that" and, further on, "setup i missed was ...": of the first, nothing is this one's.
    for (const one of tookLines) {
      let here = false
      for (const anchor of anchors) if (own.has(anchor.t0)) here ||= anchor.t0 >= one.t0 && anchor.t0 < one.t1
      if (!here && [...own].some((k) => (k < one.t0 || k >= one.t1) && anchors.some((anchor) => anchor.t0 === k))) for (let k = one.t0; k < one.t1; k++) own.delete(k)
    }
    // "If we get below 7300 ill wait", and a paragraph on the long he let go: a plan, and its level is not that long's.
    const at = lineAt(tokenAt(toks, pass.cue.from))
    let ahead = false
    for (const one of new Set([...own].map(lineAt))) if (one.t0 < at.t0 && one.para < at.para && ONLY_IF.test(one.line) && own.has(one.t0) && sideNamed(norm, at.t0, at.t1) !== null) {
      for (let k = one.t0; k < one.t1; k++) ahead = own.delete(k) || ahead
    }
    if (ahead && pass.price !== null && ![...own].some((k) => norm[k] === '#p' && Math.round(toks[k]!.value * 100) === pass.price)) pass.price = null
    if (own.size === 0) continue
    // "Second one was a long and that one paid. missed the third, short at 10:22": which it was stands behind it, and the one before is another.
    const named = anchors.find((anchor) => own.has(anchor.t0) && sideNamed(norm, anchor.t0, anchor.t1) === null && WHICH_ONE.test(norm.slice(anchor.t1, anchor.t1 + 5).join(' ')))
    if (named && (!own.has(named.t1 + 1) || [...own].some((k) => k < named.t0 && (LONG.has(norm[k]!) || SHORT.has(norm[k]!)))) && pass.side !== null && sideNamed(norm, named.t1, named.t1 + 5) !== null) {
      own.clear()
      for (let k = clauseStart(norm, lineAt(named.t0), named.t0); k < lineAt(named.t0).t1; k++) if (!used.has(k) && !took.has(k)) own.add(k)
      Object.assign(pass, { side: null, minute: null, price: null, after: null, afterAt: null })
    }
    // "Skipped the first setup, short off onh, went 20": which it was, and how it went, behind a comma.
    const end = Math.max(...own) + 1
    if (pass.side === null && own.has(tokenAt(toks, pass.cue.from)) && end < toks.length && lineAt(end) === lineAt(end - 1) && WHICH_ONE.test(norm.slice(/^[,:–—-]$/.test(norm[end - 1]!) ? end - 1 : end, end + 5).join(' '))) {
      for (let k = end; k < lineAt(end).t1 && !used.has(k) && !took.has(k) && !anchors.some((anchor) => anchor.t0 === k); k++) own.add(k)
    }
    let cue = tokenAt(toks, pass.cue.from)
    const off = !own.has(cue) && tookLines.includes(lineAt(cue))
    if (off) cue = anchors.find((anchor) => own.has(anchor.t0))?.t0 ?? cue
    const line = lineAt(cue)
    const inside = anchors.filter((one) => own.has(one.t0) || own.has(one.t1 - 1))
    let told = inside[0]?.told ?? 'plain'
    let unsided = false
    if (inside.length === 0) {
      // "I was looking for shorts all morning so i missed it": it is the one he told before.
      const before = tellings.at(-1)
      if (before && pass.price === null && /(?:^| )(?:missed|didnt take|skipped|passed on) (?:it|that|that one)(?: |$)/.test(line.line) && /(?:^| )(?:looking|waiting|hunting|watching|biased|only|stuck on|focused on|thinking)(?: [^ ]+){0,3} (?:longs|shorts)(?: |$)/.test(line.line)) {
        pass.side = null
        told = 'known'
        unsided = true
        for (let k = line.t0; k < line.t1; k++) if (!used.has(k) && !took.has(k)) own.add(k)
      }
      const head = clauseEnd(norm.slice(line.t0, cue).join(' '))
      const firstSide = [...own].find((k) => took.has(k))
      // "Gotta quit forcing it", "dont chase the long after you miss it", "glad i dont follow that bot": of any day, no setup of today.
      const rule = pass.price === null && (/(?:^| )(?:(?:need|gotta|got|have|has|want) (?:to )?(?:stop|quit)|(?:stop|quit)|you|ull|youll)(?: [^ ]+){0,3}$/.test(head) || /^(?:(?:and|but|so|like|ok) )*what if (?:i|it|we)(?: |$)/.test(line.line) || (/\?/.test(line.line) && /^(?:(?:so|and|but|ok) )?(?:could|can|should|will|would|is|are|do|does|maybe|what|which|when|where) /.test(line.line)) || (TO_HIMSELF.test(line.line) && !/(?:^| )i(?: |$)/.test(norm.slice(line.t0, cue + 1).join(' '))))
        || (pass.tool && NEVER_HIS.test(line.line))
      // "Id short here if it wasnt fomc. sitting out", "gonna take a short at 9:45 if we sweep ... no shift so no trade": only ever a plan.
      const planned = pass.price === null && OUT_ALL.test(text.slice(pass.cue.from, pass.cue.to).toLowerCase().replace(/['’]/g, '')) && [...own].some((k) => (LONG.has(norm[k]!) || SHORT.has(norm[k]!)) && ONLY_IF.test(lineAt(k).line))
      // "Whole morning i wanted shorts and we went up. never took one": what he was after, and no one setup.
      const after = pass.price === null && pass.minute === null && pass.after === null && [...own].some((k) => /^(?:longs|shorts)$/.test(norm[k]!) && /(?:^| )(?:wanted|wanting|looking for|waiting for|hunting(?: for)?|biased)$/.test(norm.slice(Math.max(k - 2, 0), k).join(' ')))
        && ![...own].some((k) => /^(?:long|short)$/.test(norm[k]!))
      const inTrade = tookLines.includes(line)
      // "I only take longs above vwap. today we were below": how he trades.
      const habit = pass.price === null && pass.minute === null && [...own].some((k) => (LONG.has(norm[k]!) || SHORT.has(norm[k]!)) && /(?:^| )i (?:only|always|usually|normally|mostly) (?:take|trade|do|look for|play)(?: [^ ]+){0,3} $/.test(`${norm.slice(lineAt(k).t0, k).join(' ')} `))
      if (rule || planned || habit || (after && !unsided) || (!norm[cue]!.startsWith('i') && !pass.tool && theirs(norm, line, cue) && !I_LET_GO.test(norm.slice(cue, line.t1).join(' ')))) {
        if (!inTrade && firstSide === undefined) held.push(...pass.spans.map((span) => ({ ...span, known: pass.known, asked: true })))
        dropped.push(pass)
        continue
      }
      // "I missed it because i was still tilted from the long": the trade before it.
      if (pass.price === null && pass.minute === null && isReason(norm, lineAt(Math.min(...own)), own.has(cue) ? cue : Math.min(...own) + 1) && (tellings.length > 0 || anchors.length > 0)) {
        dropped.push(pass)
        continue
      }
    }
    // "Missed a long at 9:05. missed another at 9:40": two, where pass.ts reads on.
    const cuts = inside.slice(1).filter((one) => one.told === 'another').map((one) => clauseStart(norm, lineAt(one.t0), one.t0))
    if (cuts.length === 0) cuts.push(...inOneBreath(norm, line, cue, own))
    const parts: Array<Set<number>> = [new Set()]
    for (const k of [...own].sort((a, b) => a - b)) {
      if (cuts.includes(k)) parts.push(new Set())
      parts.at(-1)!.add(k)
    }
    parts.forEach((part, n) => {
      if (part.size === 0) return
      part.forEach((k) => used.add(k))
      tellings.push({ pass: n === 0 ? (off ? { ...pass, why: 'said', cue: { from: toks[cue]!.from, to: toks[cue]!.to } } : pass) : { ...pass, minute: null, price: null, after: null, afterAt: null, keys: [], side: sideNamed(norm, Math.min(...part), Math.max(...part) + 1) ?? pass.side }, toks: part, told: n === 0 ? told : 'another', at: Math.min(...part), unsided })
    })
  }
  for (const anchor of anchors) {
    if (!anchor.adds || used.has(anchor.t0) || used.has(anchor.t1 - 1)) continue
    const line = lineAt(anchor.t0)
    const cut = anchor.cut || ((): boolean => {
      for (let k = line.t0; k < line.t1; k++) if (took.has(k) || used.has(k) || (norm[k] === 'took' && norm[k - 1] === 'i')) return true
      return false
    })()
    const from = cut ? clauseStart(norm, line, anchor.t0) : line.t0
    let to = line.t1
    if (cut) for (let k = anchor.t1; k < line.t1; k++) if (used.has(k) || took.has(k) || (norm[k] === 'took' && norm[k - 1] === 'i')) {
      to = Math.max(anchor.t1, clauseStart(norm, line, k))
      break
    }
    const own = new Set<number>()
    for (let k = from; k < to; k++) if (!used.has(k)) own.add(k)
    own.forEach((k) => used.add(k))
    const side = sideNamed(norm, anchor.t0, anchor.t1)
    tellings.push({
      toks: own, told: anchor.told, at: from,
      pass: { ...PLAIN, side, price: priceIn(norm, toks, [...own]), another: anchor.told === 'another', told: anchor.told, cue: { from: toks[anchor.t0]!.from, to: toks[anchor.t1 - 1]!.to } }
    })
  }
  // "I didnt take the long at 9:12 and i didnt take the short": a first word left behind goes with what follows it.
  for (const telling of tellings) for (const k of [...telling.toks]) {
    if (telling.toks.size < 2 || telling.toks.has(k + 1) || telling.toks.has(k - 1) || !/^(?:i|and|but|so|then|im)$/.test(norm[k]!)) continue
    const next = tellings.find((other) => other !== telling && other.toks.has(k + 1))
    if (!next) continue
    telling.toks.delete(k)
    next.toks.add(k)
  }
  for (const telling of tellings) telling.at = Math.min(...telling.toks)
  if (tellings.length === 0) return dropped.length > 0 ? { ...core, passes: [], held } : core
  tellings.sort((a, b) => a.at - b.at)

  // ---- the sentences that go on about it
  const heldAt = (k: number): boolean => held.some((span) => toks[k]!.from >= span.from && toks[k]!.to <= span.to && span.asked)
  tellings.forEach((telling, n) => {
    let last = lineAt(Math.max(...telling.toks))
    if (last.t1 - 1 > Math.max(...telling.toks)) return
    const stop = tellings[n + 1]?.at ?? toks.length
    let gone = 0
    for (let n = lines.indexOf(last) + 1; n < lines.length; n++) {
      const next = lines[n]!
      if (next.t0 >= stop || gone >= 4 || next.para > last.para + 1) break
      const apart = next.para !== last.para
      let free = true
      for (let k = next.t0; k < next.t1; k++) if (used.has(k) || took.has(k) || heldAt(k)) free = false
      if (!free || context.otherDay(next.line) || WHOLE_DAY.test(next.line) || /\?/.test(next.line) || TOOK_ONE.test(next.line)) break
      if (!(apart ? BACK_TO_IT : GOES_ON).test(next.line)) {
        // "Didnt take the short. story of my life. 9:27": a few words by the way, and it goes on.
        const then = lines[n + 1]
        if (apart || gone > 0 || next.t1 - next.t0 > 9 || /#|(?:^| )(?:long|short|trade|took)(?: |$)/.test(next.line) || !then || then.t0 >= stop || then.para !== next.para || used.has(then.t0) || took.has(then.t0) || !SO_MUCH.test(then.line)) break
      }
      for (let k = next.t0; k < next.t1; k++) {
        telling.toks.add(k)
        used.add(k)
      }
      last = next
      gone++
    }
  })

  // ---- what each says of it, and which are one
  const market = context.market()
  const kept: Array<{ telling: Telling; setup: SetupTold }> = []
  for (const telling of tellings) {
    const pass = telling.pass
    const told = readTelling(telling, lineOf, norm, toks)
    const own = market.filter((feature) => told.told.includes(tokenAt(toks, feature.from)))
    const setup: SetupTold = {
      side: pass.side ?? told.side, price: pass.price, minute: told.heading ? told.minute ?? pass.minute ?? told.head : pass.minute ?? told.minute, heading: told.heading && told.minute === null,
      names: namesOf(own.map((feature) => feature.key)), told: telling.told,
      written: context.written?.find((one) => toks[telling.at]!.from >= one.from && toks[telling.at]!.from < one.to)?.minute ?? null
    }
    telling.pass = { ...pass, side: setup.side, minute: setup.minute, after: pass.after ?? told.after, afterAt: pass.after === null ? told.afterAt : pass.afterAt, names: [...setup.names], told: setup.told }
    const at = whichSetup(kept.map((one) => one.setup), setup)
    if (at < 0) {
      // "Missed another at 9:40", with no side: the one before it says which.
      if (setup.side === null && setup.told === 'another' && setup.names.length === 0) telling.pass.side = setup.side = kept.at(-1)?.setup.side ?? lastSide(norm, telling.at)
      kept.push({ telling, setup })
      continue
    }
    const had = kept[at]!
    const first = had.telling.pass
    const now = telling.pass
    telling.toks.forEach((k) => had.telling.toks.add(k))
    // The time in his words before one that only heads them, the farthest it went, and the reason over "missed it".
    const byNow = now.minute !== null && (first.minute === null || (had.setup.heading === true && !setup.heading))
    const farther = now.after !== null && (first.after === null || farthest([first.after, now.after]) !== first.after)
    const reason = first.why === 'said' && now.why !== 'said'
    had.telling.pass = {
      ...first,
      why: reason ? now.why : first.why,
      cue: reason ? now.cue : first.cue,
      firstCue: first.firstCue ?? first.cue,
      known: first.known && now.known,
      soft: first.soft && now.soft,
      side: first.side ?? now.side,
      price: first.price ?? now.price,
      market: first.market ?? now.market,
      minute: byNow ? now.minute : first.minute,
      after: farther ? now.after : first.after,
      afterAt: farther ? now.afterAt : first.afterAt,
      tool: first.tool && now.tool,
      names: [...new Set([...first.names, ...now.names])]
    }
    had.setup = {
      ...had.setup, side: had.telling.pass.side, price: had.telling.pass.price, minute: had.telling.pass.minute, heading: byNow ? setup.heading : had.setup.heading,
      names: had.telling.pass.names, told: had.setup.told === 'known' ? setup.told : had.setup.told
    }
  }
  const passes = kept.map(({ telling }): Pass => {
    const spans = spansOf(toks, [...telling.toks].sort((a, b) => a - b))
    return { ...telling.pass, spans, keys: [...new Set(market.filter((feature) => !feature.key.startsWith('tf:') && spans.some((span) => feature.from >= span.from && feature.to <= span.to)).map((feature) => feature.key))] }
  })
  const alone = core.alone || (core.passes.length === 0 && took.size === 0 && !lines.some((one) => TOOK_ONE.test(one.line)))
  return { ...core, passes, held: held.filter((span) => !passes.some((pass) => pass.spans.some((own) => span.from >= own.from && span.to <= own.to))), alone }
}

/** One that pass.ts did not make, before anything is read of it. */
export const PLAIN: Pass = {
  why: 'said', sure: 'said', side: null, market: null, price: null, minute: null, keys: [], after: null, afterAt: null, tool: false, heading: null, soft: false, another: false, known: false, names: [], told: 'plain',
  cue: { from: 0, to: 0 }, spans: []
}
/** The level he had for it: the first price of its words that is no stop, no target and no place it went to. */
function priceIn(norm: readonly string[], toks: readonly Tok[], own: readonly number[]): number | null {
  const at = own.find((k) => norm[k] === '#p' && !/^(?:to|stop|sl|tp|target|hit|into|reached|tagged|out|until|till)$/.test(norm[k - 1] ?? ''))
  return at === undefined ? null : Math.round(toks[at]!.value * 100)
}

const OUT_OF_IT = '(?:missed|skipped|passed(?: on)?|let go|didnt take|not taken|untaken|sat out)'
const KINDS = '(?:trades?|setups?|ones?|entries|longs?|shorts?|moves?|plays?)'
const LIST_HEAD = new RegExp(`^(?:(?:the|my|todays|a few|some|what|all) )*(?:${OUT_OF_IT}(?: (?:${KINDS}|today|this morning))*|${KINDS}(?: (?:that|which))?(?: (?:i|ive))?(?: just)? ${OUT_OF_IT}(?: today| this morning)?|what i ${OUT_OF_IT}(?: today| this morning)?)$`)
/**
 * "Missed setups today", and under it one on each line. A list ends at an empty line, at the next heading, or at a line that names no
 * side and no time of its own.
 */
function listed(text: string, toks: readonly Tok[], lines: readonly Line[], norm: readonly string[], not: (k: number) => boolean): number[][] {
  const out: number[][] = []
  const rows: number[][] = []
  for (const tok of toks) {
    if (rows.length === 0 || toks[rows.at(-1)![0]!]!.line !== tok.line) rows.push([])
    rows.at(-1)!.push(tok.i)
  }
  const wordsOf = (row: readonly number[]): string => row.map((k) => norm[k]!).filter((word) => /[a-z]/.test(word) || /^#[pt]$/.test(word)).join(' ')
  rows.forEach((row, n) => {
    if (row.length > 9 || !LIST_HEAD.test(wordsOf(row))) return
    for (let m = n + 1; m < rows.length; m++) {
      const item = rows[m]!
      const gap = text.slice(toks[rows[m - 1]!.at(-1)!]!.to, toks[item[0]!]!.from)
      if (m > n + 1 && /\n[ \t]*\n/.test(gap)) break
      const side = sideNamed(norm, item[0]!, item.at(-1)! + 1)
      if (item.some(not) || wordsOf(item).length === 0 || LIST_HEAD.test(wordsOf(item)) || /^(?:took|taken|trades taken|i took|then i|won|lost)(?: |$)/.test(wordsOf(item)) || (side === null && !item.some((k) => norm[k] === '#t'))) break
      out.push(m === n + 1 ? [...row, ...item] : item)
    }
  })
  /** Its words, with "2" and "3" as such. (As many characters as in `line`, so its tokens are found.) */
  const counted = (one: Line): string => norm.slice(one.t0, one.t1).map((word, n) => (word === '#n' && /^[23]$/.test(toks[one.t0 + n]!.raw) ? `#${toks[one.t0 + n]!.raw}` : word)).join(' ')
  // "Missed two today. long at 9:40, short at 10:20", "let 2 go, a long at 9:40 and a short at 10:20": how many first, and then which.
  if (out.length > 0 || !lines.some((one) => HOW_MANY.test(counted(one)))) return out
  for (const [n, one] of lines.entries()) {
    const head = HOW_MANY.exec(counted(one))
    if (!head) continue
    const open = one.tokAt(head[0].trimEnd().length - 1) + 1
    const line = open >= one.t1 - 1 ? lines[n + 1] : one
    if (!line || line.para !== one.para) continue
    const from = line === one ? open : line.t0
    const parts: number[][] = []
    for (let k = from; k < line.t1; k++) {
      if (k === from || (/^(?:and|,|;|&|plus)$/.test(norm[k - 1]!) && sideNamed(norm, k, Math.min(k + 4, line.t1)) !== null)) parts.push([])
      parts.at(-1)!.push(k)
    }
    if (parts.length !== COUNTS[head[1]!] || parts.some((part) => part.some(not) || sideNamed(norm, part[0]!, part.at(-1)! + 1) === null)) continue
    for (let k = one.t0; k < from; k++) parts[0]!.push(k)
    out.push(...parts.map((part) => part.sort((a, b) => a - b)))
    break
  }
  return out
}
const COUNTS: Record<string, number> = { two: 2, both: 2, three: 3, '#2': 2, '#3': 3 }
const HOW_MANY = /^(?:(?:i|so|ok|and|but|today|also|honestly|just) )*(?:missed|skipped|passed on|let|sat out|didnt take) (two|three|#2|#3)(?: (?:good|clean|nice|great|more))?(?: (?:trades|setups|moves|of them|ones))?(?: go)?(?: (?:today|this morning))?(?: [:.,–—-])*(?: |$)/

// ---------------------------------------------------------------- the words around one

function linesOf(text: string, toks: readonly Tok[], norm: readonly string[]): Line[] {
  const out: Line[] = []
  let para = 0
  for (let t0 = 0; t0 < toks.length; ) {
    let t1 = t0
    const starts: number[] = []
    let line = ''
    while (t1 < toks.length && toks[t1]!.sentence === toks[t0]!.sentence) {
      starts.push(line.length)
      line += `${norm[t1]!} `
      t1++
    }
    if (t0 > 0 && /\n[ \t]*\n/.test(text.slice(toks[t0 - 1]!.to, toks[t0]!.from))) para++
    const first = t0
    out.push({ t0, t1, line: line.trimEnd(), para, tokAt: (char) => {
      let k = starts.length - 1
      while (k > 0 && starts[k]! > char) k--
      return first + k
    } })
    t0 = t1
  }
  return out
}

/** The token a character stands in, or the next one. */
function tokenAt(toks: readonly Tok[], char: number): number {
  let [low, high] = [0, toks.length - 1]
  while (low < high) {
    const mid = (low + high) >> 1
    if (toks[mid]!.to > char) high = mid
    else low = mid + 1
  }
  return low
}
/** The tokens a stretch holds. */
function within(toks: readonly Tok[], span: Span): number[] {
  const out: number[] = []
  for (let k = tokenAt(toks, span.from); k < toks.length && toks[k]!.to <= span.to; k++) if (toks[k]!.from >= span.from) out.push(k)
  return out
}
function spansOf(toks: readonly Tok[], list: readonly number[]): Span[] {
  const out: Span[] = []
  let last = -2
  for (const k of list) {
    if (k === last + 1) out[out.length - 1]!.to = toks[k]!.to
    else out.push({ from: toks[k]!.from, to: toks[k]!.to })
    last = k
  }
  return out
}

const BREAK = /^(?:[,;:–—()-]|but|instead|then|so|and|because|bc|cuz|cause|though|tho)$/
/** Where the clause of `k` begins: after the last mark, or at the last "but", "then", "so", "and". */
function clauseStart(norm: readonly string[], line: Line, k: number): number {
  let j = k
  if (/^(?:but|then|so|and|instead)$/.test(norm[k]!)) return k
  while (j > line.t0 && !BREAK.test(norm[j - 1]!)) j--
  while (j > line.t0 && /^[a-z]+$/.test(norm[j - 1]!) && BREAK.test(norm[j - 1]!)) j--
  return j
}
/** The clause a stretch stands in, between two marks or joining words. */
function aroundIt(norm: readonly string[], line: Line, t0: number, t1: number): string {
  let to = t1
  while (to < line.t1 && !BREAK.test(norm[to]!)) to++
  return norm.slice(clauseStart(norm, line, t0), to).join(' ')
}
/** From a character of a line up to where he turns to another one. */
const clauseOf = (line: string, from: number): string => line.slice(from).split(/ (?:instead|but|not|rather)(?: |$)/, 1)[0]!
const SOME_OF_IT = /(?:^| )#t(?: |$)|(?:^| )#n (?:pts?|points?|handles?)(?: |$)/
const TODAY = /(?:^| )(?:today|this morning|now|todays)(?: |$)/
const clauseEnd = (words: string): string => words.split(/(?:^| )(?:[,;:–—()-]|but|then|so)(?= |$)/).at(-1)!.trim()

/** "Missed two today, a long at 9:05 and a short at 9:40": where the second begins, when it has a side, and a time or a level, of its own. */
function inOneBreath(norm: readonly string[], line: Line, cue: number, own: ReadonlySet<number>): number[] {
  const out: number[] = []
  const has = (from: number, to: number): boolean => norm.slice(from, to).some((word) => word === '#t' || word === '#p')
  let last = -1
  for (let k = Math.max(line.t0, cue); k < line.t1 && own.has(k); k++) {
    if (WHY.test(norm[k]!) || norm[k] === 'but') break
    if (sideNamed(norm, k, k + 1) === null) continue
    let from = k
    while (from > last + 1 && /^(?:the|a|an|another|one|#t|#p|good|clean|nice|second|other|am|pm|then)$/.test(norm[from - 1]!)) from--
    if (last >= 0 && /^(?:and|,|plus|&|then)$/.test(norm[from - 1] ?? '') && has(last - 2, from) && has(from, Math.min(line.t1, k + 8))) out.push(from)
    last = k
  }
  return out
}

/** Someone else does it: "my buddy lost a short at 9:10 and then missed the long". */
function theirs(norm: readonly string[], line: Line, k: number): boolean {
  let out = false
  for (let j = line.t0; j < k; j++) {
    if (/^(?:i|im|ive|id|me|myself|mine)$/.test(norm[j]!)) out = false
    else if (j === line.t0 || BREAK.test(norm[j - 1]!) || /^(?:when|while|after|where|if|today|yesterday|lol)$/.test(norm[j - 1]!)) {
      if ([1, 2, 3].some((n) => SOMEONE.test(norm.slice(j, j + n).join(' ')) && !BREAK.test(norm[j + n] ?? ',') && !/^(?:i|im|ive|id)$/.test(norm[j + n] ?? ''))) out = true
    }
  }
  return out
}

const WHY = /^(?:because|bc|cuz|cause|since|cus)$/
/** Is `k` in what he says kept him out: "... because i was still tilted from the long"? */
function isReason(norm: readonly string[], line: Line, k: number): boolean {
  for (let j = line.t0; j < k; j++) if (WHY.test(norm[j]!) && /(?:^| )(?:from|after|about|over|at) (?:the|that|my) (?:[a-z]+ )?$/.test(`${norm.slice(j, k).join(' ')} `)) return true
  return false
}

const TOOK_ONE = /(?:^| )(?:(?:i|then|and|so|finally) (?:just )?(?:took|entered|shorted|longed|bought|sold|got in|went (?:long|short)|won|lost)|^(?:took|entered|shorted|longed|bought|sold|lost|won))(?: |$)/
const MOVED = 'melted|sold off|ran|run|went|goes|dropped|dumped|ripped|climbed|moved|bounced|flew|popped|fell|rallied|puked|tanked|sent|pushed|gone|left|squeezed|melted|exploded|took off|shot|did|made|paid|hit|printed|traveled|travelled|gave'
const IT = '(?:it|we|price|that|this|they|the (?:move|long|short|thing|setup|trade|market)|market|that (?:one|long|short|setup|trade|thing)|the one|es|nq|mes|mnq)'
/** Said right after it, of it: why he was out of it, and how far it went. */
const GOES_ON = new RegExp(
  `^(?:(?:and|but|so|then|cause|because|bc|cuz|lol|of course|ofc|obviously|sure enough|now|ended up|again|also|yep|yeah|anyway|#t) )*(?:${IT} (?:(?:just|then|only|literally|also|ended up|easily|straight|basically|would|wouldve|has|still|already) )*(?:${MOVED}|been|going|running|ripping|dumping|worked|played out|was (?:off|at|from|right|clean|perfect|textbook|a\\+|the|a|there|gone))(?: |$)|(?:${MOVED}|up|down)(?: [^ ]+){0,4} #n|(?:like |about |over |almost |another |a |clean |easy )*#n(?: (?:pts?|points?|handles?|ticks?))(?: |$)|(?:i )?(?:(?:just|really) )*(?:didnt|did not|never|couldnt) (?:even )?(?:take|took|enter|get in|trust|like|click|press|pull)(?: |$)|(?:i )?(?:wasnt|was not) (?:sure|confident|there|ready|at)(?: |$)|(?:i was|was) (?:scared|afraid|nervous|waiting|too|away|on|in|at|not|still|worried|thinking|unsure|busy|looking|hesitant)(?: |$)|(?:i )?(?:hesitated|froze|waited|second guessed|got scared|thought|wanted|saw|kept waiting|overthought)(?: |$)|(?:(?:its|it was|just|pure|my own|my|the|old|same) )*(?:fear|nerves|hesitation|cold feet|no (?:balls|guts|nerve))(?: (?:again|today|got me|won|as always|as usual|once more|every time))*(?: ?[.!])?$|(?:i )?(?:saw|felt|knew|had|called|marked) (?:it|that)(?: |$)|(?:thats|that was) (?:the one|it)(?: |$)|wouldve|would have|the reason |reason |why |(?:${LET_GO})(?: (?:it|that|this))?(?: |$)|(?:sweep|swept|took out|off) |(?:the )?same (?:one|setup|trade|long|short|level|spot)(?: |$)|(?:at |around |like )?#t(?: ish)?(?: [.!])?$)`
)
/** Nothing but a time, or how far it went. */
const SO_MUCH = new RegExp(`^(?:(?:and|but|so|then|it|price) )*(?:(?:just|then) )?(?:(?:${MOVED}|up|down) )?(?:at |around |like |about |over |another )*(?:#n from there(?: |$)|#t(?: ish)?(?: [.!])?$|#n(?: (?:pts?|points?|handles?|ticks?))(?: |$))`)
/** The same a paragraph on, where only words that speak of it plainly go back to it. */
const BACK_TO_IT = new RegExp(
  `^(?:(?:and|but|so|yeah|yep|also|ok|honestly) )*(?:(?:i )?(?:(?:just|really) )*(?:didnt|did not|never) (?:take|took|enter|trust|click) (?:it|that|this)(?: |$)|(?:i )?wasnt (?:sure|confident) (?:about|on|in|of) (?:it|that|this)(?: |$)|(?:the )?reason (?:i|was|is|for)(?: |$)|why (?:i|:)(?: |$)|(?:i )?(?:hesitated|froze|waited|skipped it|passed on it|missed it)(?: |$)|i was (?:scared|afraid|nervous|waiting|too|away|worried|unsure|busy|hesitant)(?: |$)|(?:(?:just|pure|my own) )*(?:fear|cold feet)(?: (?:again|today|got me|won))*(?: ?[.!])?$|(?:it|that one|that (?:long|short|setup|trade)) (?:(?:just|then|only|literally|also|ended up|easily|would|wouldve) )*(?:${MOVED}|been|was (?:off|at|from))(?: |$)|(?:ended up )?(?:ran|running|went) (?:like |about |over |another )*#n(?: |$))`
)

const WHICH_ONE = /^(?:[,:–—-]|it was)(?: (?:it was|a|an|the|clean|nice|#t))* (?:long|short)(?: (?:again|off|at|from|on|out|into|under|over|above|below|after|[.,]|#t|and)|$)/
const LONG = set('long|longs|longed|longing|buy|buys|call|calls')
const SHORT = set('short|shorts|shorted|shorting|sell|sells|put|puts')
function set(list: string): Set<string> { return new Set(list.split('|')) }

/** The side he named last before `k`: "got stopped on the long ... the same setup came again". */
function lastSide(norm: readonly string[], k: number): Direction | null {
  for (let j = k - 1; j >= 0; j--) {
    const side = /^(?:longs|shorts)$/.test(norm[j]!) ? null : sideNamed(norm, j, j + 1)
    if (side) return side
  }
  return null
}

/** The one side his words name for it. "2 ticks short", "sell side", "long time": none. */
function sideNamed(norm: readonly string[], from: number, to: number): Direction | null {
  const said = new Set<Direction>()
  for (let k = from; k < to; k++) {
    const word = norm[k]!
    const [prev, next] = [norm[k - 1] ?? '', norm[k + 1] ?? '']
    if (/^(?:side|stops?|time|while|term|way|off|pressure|day|program|model|liquidity|it|squeeze)$/.test(next) && !/^(?:off|it)$/.test(next)) continue
    if (/^(?:so|too|how|as|ticks?|points?|pts?|fell|came|cut|a good|good)$/.test(prev) && /^(?:long|short)$/.test(word)) continue
    if (/^(?:call|put|buy|sell)$/.test(word) && !/^(?:a|an|the|that|this|my|another|missed|good|clean|#t|long|short)$/.test(prev)) continue
    if (word === 'call' && LONG.has(prev) || word === 'call' && SHORT.has(prev)) continue
    if (word === 'calls' && !/^(?:missed|the|those|these|some|my|took|take|for|on|and|in|buy|bought|#t|^)$/.test(prev) && prev !== '') continue
    if (LONG.has(word)) said.add('long')
    if (SHORT.has(word)) said.add('short')
  }
  return said.size === 1 ? [...said][0]! : null
}

const WAY = '(?:ride|rode|run|ran|move|moved|moving|push|pushed|leg|rally|trip|going|went|goes|go|gone|shot|straight|way|back|bounced?|reversal|reversed|reversing|turned|turn|drive|drove|expansion|expanded|displacement|displaced|leaving|left|headed|heading|sent|squeezed?|melt|melted|grind|ground|climb|climbed|flush|flushed|sell off|dump|dumped|took off|ripped|rip)'
const RISE = new RegExp(`(?<![^ ])(?:${WAY}(?: (?:right|back|all the way|straight|clean|nicely|#n (?:pts?|points?|handles?)))* (?:up|higher|upwards?)|(?:bounced?|bouncing|bounces|ripped|ripping|rip|rallied|rally|rallying|squeezed|climbed|higher|flew|mooned|reclaimed?|pumped|pump)|up (?:move|leg|to|into))(?![^ ])`, 'g')
const FALL = new RegExp(`(?<![^ ])(?:${WAY}(?: (?:right|back|all the way|straight|clean|nicely|#n (?:pts?|points?|handles?)))* (?:down|lower|downwards?)|(?:dropped|dropping|drop|dumped|dumping|dump|tanked|puked|flushed|flush|fell|sold off|sell off|selloff|lower|rejected|rejection|crashed|cratered|nuked)|down (?:move|leg|to|into))(?![^ ])`, 'g')
const LOW = '(?:lows?|pdl|pwl|pml|onl|eql|lod|ssl|sellside|sell side)'
const HIGH = '(?:highs?|pdh|pwh|pmh|onh|eqh|hod|bsl|buyside|buy side)'
const SWEPT = '(?:sweep|swept|sweeps|sweeping|raid|raided|purge|purged|grab|grabbed|ran|took out|took|run|stop hunt|taken|cleared)'
const FEW = '(?: (?!and |but |then |so |low|high|pd|pw|on[hl] )[^ .,;!?]+){0,4}?'
const LOW_GONE = new RegExp(`(?<![^ ])(?:${SWEPT}${FEW} ${LOW}|${LOW}(?: (?:got|was|were|just|finally|get))* ${SWEPT})(?![^ ])`)
const HIGH_GONE = new RegExp(`(?<![^ ])(?:${SWEPT}${FEW} ${HIGH}|${HIGH}(?: (?:got|was|were|just|finally|get))* ${SWEPT})(?![^ ])`)
const TURNED = /(?<![^ ])(?:reversal|(?<=(?:#[tn]|am) )turn|reversed|reversing|reverse|turned(?: around)?|turnaround|flipped|v (?:shape|bottom|top)|then (?:it )?(?:just )?(?:ran|went|left|flew|sent|took off|gone)|back (?:inside|into the range|in the range))(?![^ ])/

/** Up or down, for this setup, by what he says the market did. */
function sideTold(line: string): Direction | null {
  const last = (find: RegExp): number => [...line.matchAll(find)].at(-1)?.index ?? -1
  const [up, down] = [last(RISE), last(FALL)]
  const [low, high] = [LOW_GONE.test(line), HIGH_GONE.test(line)]
  // "Dropped into asia low, swept it and bounced": where it went last. "Sweep of pdl, dropped 5 more then ...": nobody can say.
  if (up >= 0 || down >= 0) return up > down ? (high && !low && down < 0 && !/(?:^| )(?:bounc|reclaim)/.test(line) ? (up > line.search(HIGH_GONE) ? 'long' : null) : 'long') : 'short'
  if (low !== high && TURNED.test(line)) return low ? 'long' : 'short'
  const turn = sideByTurn(line.split(' ').filter((word) => !/^#p$/.test(word)), new Map(), null)
  return turn !== null && low === high ? turn : null
}
/** What he thought it would do in the end, in his reason: "figured the gap gets filled first before heading down". */
const IN_THE_END = /(?:^| )(?:before|then|and then) (?:(?:it|we|price|us|they) )?(?:(?:would|wouldve|could|can|will|just|finally|actually) )*(?:go|goes|going|went|head|heads|heading|run|runs|running|ride|riding|move|moving|push|pushing|rip|ripping|drop|dropping|continue|continuing)(?: (?:back|right|all the way|straight))* (up|higher|down|lower)(?: |$)/

const NOT_A_RUN = /(?:^| )(?:he|she|they|she made|stops?|sl|risk|risking|risked|targets?|targeting|tp|tps|aim|aiming|wanted|want|wanting|gonna|going to|looking for|look for|within|by|heat|account|need|needed|max|away|only gave|hoping|hoped|sizeable|wide|under|below|above|less than|size|spread|range|im|i was|already up|already|expecting|expected)(?: [^ ]+){0,4}$/
const WENT_TO = /(?:^| )(?:went|ran|dropped|ripped|climbed|pushed|fell|rallied|dumped|moved)(?: (?:right|straight|all the way|back|up|down|over|clean|even|as far))* to$/
const WHOLE_DAY = /(?:^| )(?:(?:on|for) the (?:day|week|month)|total|in total|all together|altogether)(?: |$)/
const NOT_A_RUN_AFTER = /^(?: (?:pts?|points?|handles?|ticks?))? ?(?:stop|stops|sl|risk|target|tp|away|above|below|under|wide|range|drawdown|fvg|gap|candle|short of|from (?:my|the) (?:entry|stop)|of (?:risk|heat|drawdown)|min|mins|minutes?)(?: |$)/
const RUN_VERB = new RegExp(`(?:^| )(?:${MOVED}|ride|rode|bounce|dump|drop|rip|rally|move|leg|push|climb|been|was|for|worth|good for|easy|clean|up|down|run|running|made|missed)(?: [^ .;!?]+){0,7} $`)

/** The time a token says, by the clock of a trading day: "9:41", "1:15" after noon, "10am", "10 am". */
function minuteAt(toks: readonly Tok[], k: number): number | null {
  const tok = toks[k]!
  if (tok.kind === 'time') return !tok.fixed && tok.min < 420 ? tok.min + 720 : tok.min
  if (tok.kind !== 'num' || !Number.isInteger(tok.value) || tok.value < 1 || tok.value > 12) return null
  const half = tok.suffix || toks[k + 1]?.w
  return half === 'am' ? (tok.value % 12) * 60 : half === 'pm' ? (tok.value % 12) * 60 + 720 : null
}

/** What a telling says of its setup: its own words apart from his reason, its side, its time, how far it ran. */
function readTelling(telling: Telling, lineOf: readonly Line[], norm: readonly string[], toks: readonly Tok[]): { told: number[]; side: Direction | null; minute: number | null; heading: boolean; head: number | null; after: number | null; afterAt: Span | null } {
  const told: number[] = []
  const why: number[] = []
  let minute: number | null = null
  let heading = false
  let head: number | null = null
  let after: number | null = null
  let afterAt: Span | null = null
  for (const line of new Set([...telling.toks].sort((a, b) => a - b).map((k) => lineOf[k]!))) {
    let reason = false
    let any = false
    const own: number[] = []
    for (let k = line.t0; k < line.t1; k++) {
      if (!telling.toks.has(k)) continue
      own.push(k)
      const ahead = norm.slice(k, k + 4).join(' ')
      if (WHY.test(norm[k]!) || (norm[k] === 'but' && any && !/^but (?:it|price|that|then it) (?:just )?(?:ran|went|dropped|bounced|ripped|dumped|left|flew)/.test(ahead)) || /^(?:i (?:was|thought|wanted|saw|waited|hesitated|figured|didnt trust|kept)|(?:didnt|never) (?:take|took|trust) (?:it|that)|was (?:waiting|scared|nervous|afraid|worried|too)|waited|wanted|thought|scared|hesitated|froze|wasnt sure)(?: |$)/.test(ahead)) reason = true
      // "... but i was scared. it ran 40", "..., then it went": back to the setup.
      else if (reason && k > line.t0 && /^(?:and|then|,)$/.test(norm[k - 1]!) && new RegExp(`^(?:it|price|that) (?:just )?(?:${MOVED})(?: |$)`).test(ahead)) reason = false
      if (toks[k]!.kind === 'word') any = true
      ;(reason ? why : told).push(k)
      const tok = toks[k]!
      const clock = minuteAt(toks, k)
      if (clock !== null && !reason && !/^(?:til|till|until|since|before|by|to)$/.test(k > line.t0 ? norm[k - 1]! : '') && !(norm[k - 1] === 'from' && !/^(?:long|short)$/.test(norm[k - 2] ?? ''))) {
        const min = clock
        const first = !norm.slice(line.t0, k).some((word) => /^[a-z#]/.test(word) && !/^(?:update|edit|note|time)$/.test(word)) && (toks[k]!.lineFirst || line.t0 === k || k <= line.t0 + 1)
        if (first && (telling.told === 'known' || /^(?:[,:–—-]|am|pm)$/.test(norm[k + 1] ?? ''))) [heading, head] = [true, head ?? min]
        else minute ??= min
      }
    }
    if (own.length === 0 || (after !== null && after > 0)) continue
    // "Passed on a long at 7318. it went to 7340".
    const from = telling.pass.price
    const reached = from === null ? undefined : own.find((k) => norm[k] === '#p' && norm[k - 1] === 'to' && WENT_TO.test(norm.slice(line.t0, k).join(' ')))
    if (reached !== undefined) {
      const far = (toks[reached]!.value - from! / 100) * (telling.pass.side === 'short' ? -1 : 1)
      if (telling.pass.side !== null && Math.abs(far) >= 3 && Math.abs(far) <= 500) {
        ;[after, afterAt] = [far, { from: toks[reached]!.from, to: toks[reached]!.to }]
        continue
      }
    }
    for (const k of own) {
      const tok = toks[k]!
      if (tok.kind !== 'num' || !/^#n/.test(norm[k]!) || tok.value < 3 || tok.value > 500 || (tok.mark !== '' && tok.mark !== '+')) continue
      const glued = /^#n (?:pts?|points?|ticks?|handles?|p)$/.test(norm[k]!)
      const unit = glued ? norm[k]!.slice(3) : /^(?:pts?|points?|ponts|handles?|ticks?)$/.test(norm[k + 1] ?? '') ? norm[k + 1]! : null
      if ((tok.suffix !== '' && !glued)) continue
      const before = clauseEnd(norm.slice(line.t0, k).join(' '))
      const behind = ` ${norm.slice(k + 1, Math.min(line.t1, k + 6)).join(' ')}`
      if (WHOLE_DAY.test(behind) || NOT_A_RUN.test(before) || NOT_A_RUN_AFTER.test(behind) || noMove(` ${before} `, `${behind} `)) continue
      const verb = RUN_VERB.test(`${before} `)
      const near = /(?:^| )(?:ran|went|dropped|dumped|ripped|climbed|moved|bounced|flew|popped|fell|rallied|puked|tanked|run|paid|made|been|did|worked)(?: (?:like|about|over|another|a|an|almost|clean|full|good|easy|up|down|straight|for|it|like))* $/.test(`${before} `)
      if (tok.mark === '+' && unit === null) continue
      if (unit === null ? !(near && /^(?: (?:[.,!;:]|without|straight|and|but|right|up|down|after|lol|smh|from|in|before|on|btw|too|easy|because|bc|cuz|cause)(?: |$)| ?$)/.test(behind)) : !verb && !/^(?:(?:and|then|like|about|over|easy|another|a|clean|full|for|of|was|almost|good) )*$/.test(before === '' ? '' : `${before} `) && !/^(?: (?:pts?|points?|handles?|ticks?|ponts))? ?(?:on|off|from|straight|without|gone|later|left|easy|of|for|up|down|run|move|missed|[.,!;]|$)/.test(behind)) continue
      const went = signedFor(telling.pass.side, unit !== null && /^tick/.test(unit) ? tok.value / 4 : tok.value, ` ${before} `, `${behind} `)
      if (after !== null && farthest([after, went]) === after) continue
      after = went
      afterAt = { from: tok.from, to: toks[unit !== null && !glued ? k + 1 : k]!.to }
      if (went > 0) break
    }
  }
  const line = (list: readonly number[]): string => list.map((k, n) => (n > 0 && toks[list[n - 1]!]!.sentence !== toks[k]!.sentence ? `. ${norm[k]!}` : norm[k]!)).join(' ')
  let side: Direction | null = null
  if (telling.pass.side === null && !telling.unsided) {
    for (let from = 0; from < told.length && side === null; from = told.length) side = sideNamed(told.map((k) => norm[k]!), 0, told.length)
    const words = line(told)
    side ??= /(?:^| )(?:long|short|calls|puts)(?: |$)/.test(words) ? null : sideTold(words)
    const end = side === null ? IN_THE_END.exec(line(why)) : null
    if (end) side = /^(?:up|higher)$/.test(end[1]!) ? 'long' : 'short'
  }
  return { told, side, minute, heading, head, after, afterAt }
}
