/**
 * The long way round, put the short way before any reader of let-go setups sees it: "didnt hesitate on the 9:42 long" is "took the 9:42
 * long", "shouldve skipped the 10:12 short" is one that was taken, "bailed on the 9:44 long before entry" is one that was not. The words
 * that say so hold "hesitate", "miss" and "skip", which alone say the opposite.
 *
 * As many words come out as went in, so that every place in the note stays where it is: a word with nothing left to say is "_".
 */
const THE = '(?:the|that|this|my|a|an|another|both|these|those)'
/** The one it is said of: "it", "that one", "the 9:42 long", "the london low sweep". */
const ONE = `(?:(?:it|them)(?= |$)(?! by )|(?:that|this)(?: one)?(?= (?:[.,;:!?)-]|today|time|and|but|so|on|at|off)|$)|(?:${THE} )?(?:(?!long |short )[\\w#]+ ){0,5}?(?:longs?|shorts?|trades?|setups?|entry|sweep|move|one|ones)(?= |$)(?! (?:thing|day|time|more)))`
const SO = '(?:(?:even|once|really|actually|ever|at all|a|that|too|so|as|get|got|feeling|feel|any|one bit|the least bit|all|longer|this time|today|finally) )*'
const NOTHING_MORE = '(?: (?:this time|today|at all|for once|once|anymore|either|one bit|again|lol|tho|though|on (?:it|that|this)(?: one)?(?! (?:[\\w#]+ ){0,4}?(?:long|short))))*'

/** Not scared and not slow. ("Never hesitate" and "dont hesitate" are rules, and nothing that was done.) */
const BOLD = `(?:(?:didnt|did not) ${SO}(?:hesitate|chicken out|pussy out|bitch out|wimp out|freeze(?: up)?|flinch|blink|balk|second guess(?: (?:it|myself))?|overthink(?: it)?|doubt(?: (?:it|myself))?|scared|nervous)`
  + `|never (?:hesitated|froze|flinched|blinked|chickened out|second guessed(?: (?:it|myself))?|doubted(?: (?:it|myself))?|got scared)`
  + `|(?:wasnt|was not|im not|not|werent) ${SO}(?:scared|afraid|nervous|hesitant|hesitating|spooked)`
  + `|(?:no|zero|without)(?: (?:any|a|the|real|more))* (?:hesitation|hesitating|second guessing|doubts?|fear|blinking|flinching))`
const PAST: Readonly<Record<string, string>> = {
  take: 'took', click: 'clicked', press: 'pressed', enter: 'entered', get: 'got', hit: 'hit', send: 'sent', pull: 'pulled', short: 'shorted', long: 'longed', buy: 'bought', sell: 'sold', go: 'went', jump: 'jumped', hop: 'hopped',
  cut: 'cut', close: 'closed', cover: 'covered', exit: 'exited', add: 'added', hold: 'held', trim: 'trimmed', skip: 'skipped', pass: 'passed', flip: 'flipped', trust: 'trusted', execute: 'executed'
}
/** What would have been better: so it was taken. */
const BETTER = '(?:shouldve|shoulda|should have|should of|wish i|wish id|wish i had|wish i would have|wish i wouldve)(?: (?:just|really|def|definitely|prob|probably|honestly|had|have))*'

const NEVER = '(?:never|didnt|did not|couldnt|wasnt|not|hasnt|hadnt)(?: (?:even|really|actually|ever|just|quite))*'
/**
 * Said behind it, and nobody was in it, whatever was said of nerves: "no hesitation on the 9:42 long, limit never filled", "... but i was
 * in a meeting". (#s: a figure with its sign. "Didnt get my target", "didnt get greedy", "didnt get stopped" say nothing of that.)
 */
const NOT_IN = one(`${NEVER}(?: (?:gonna|going to|able to|willing to|want to|wanna|have the \\w+ to|trust it to))* (?:(?:got|get|gets|getting)(?: (?:(?:in|it|one|any|there|filled|triggered|tagged|hit|another|to (?:take|click|enter|short|long|buy|sell|press))(?![^ ])|(?:a|an|the|my) (?:\\w+ )?(?:fill|entry|pullback|retest|chance|price|order|limit|shot)(?![^ ]))|(?= (?:[.,;:!?)/-]|and|but|so|then)|$))|take|took|taken|taking|click|clicked|press|pressed|enter|entered|fill|filled|trigger|triggered|commit|execute|pull(?! back)|buy|short|in|in it|in that|in one|ready|there|paying attention|watching(?! (?:it |that )?(?:anymore|any more|after|since|now))|around|at my|at the|near|by the|on the|home|awake)(?! (?:my |the )?(?:stop|sl|profits?|partials?|heat|half|some|it off)(?![^ ]))`
  + '|(?:no|zero|without)(?: a| an| any| my)? (?:fill|fills|entry|position|me|click)|front ?ran (?:me|my \\w+)|frontrunn?ed (?:me|my \\w+)|#n (?:ticks?|points?|pts?) (?:from|away|short|off|shy|above|below)|by much|by (?:a|one|two|#n) (?:tick|ticks|hair|point|points)'
  + '|(?:i |just |and |but )*(?:skipped|passed on|missed|watched|let) (?:it|that|that one|this one|the whole|from|go)|(?:shouldve|shoulda|should have|should of|couldve|wouldve|wish i)(?: (?:just|been|have|had|really))* (?:(?:taken|took)(?! (?:more|bigger|full|half|some|it off|profits?|partials|a bigger|less))|in|clicked|entered|gotten|got in)|still (?:mad|pissed|annoyed|sick|hurts|bothers)'
  + '|(?:in|at|on) (?:a|an|the|my|another)(?: \\w+)? (?:meeting|shower|bathroom|car|gym|call|class|phone|toilet|store|kitchen|drive|appointment|lunch|line|bus|train)|driving|afk|on purpose|(?:got|get|find|found|had|catch|caught|took|take) the (?:second|next|other) (?:one|entry|leg|push|chance)')
/** Price never came, or the trader never quite wanted it: not in it, unless something says of being in it: "no hesitation on the 9:42 long, never came back, +12". */
const MAY_BE_NOT = one(`${NEVER} (?:want(?! (?:to (?:miss|hold|give|lose|risk|add|let)|another|more)(?![^ ]))|like|feel|believe|trust|hear|see|saw|notice|noticed|worth|looking|sure(?! about(?: (?:the|a|my|that))* *$)|(?:come|came|get|got)(?= (?:\\w+ ){0,2}?(?:back|down|up|to|near|close|there))(?! (?:\\w+ ){0,3}?(?:my |the )?(?:stop|sl))|give|gave|pull(?:ed)? back|retraced?|(?:touch(?:ed)?|tag(?:ged)?|tap(?:ped)?|reach(?:ed)?|retest(?:ed)?|hit)(?! (?:my |the )?(?:stop|sl)(?![^ ])))`)
/** Late, slow or scared: not in it either, unless the trader says of being in it further on. */
const NOT_READY = one('(?:(?:too|just|so|was|were|bit|little|way|super) (?:late|slow|scared|nervous|afraid|tired|busy|distracted|hesitant)|(?:got|was|too) (?:scared|nervous|cold feet)|hesitated|froze|chickened out|doubted)(?! (?:the (?:whole|entire)|at first|all the|fill|entry|on the (?:fill|entry)))')
/** ... and that somebody was: "got in", "took it", "+8", "tp hit". */
const WAS_IN = one('(?<!(?:never|didnt|not|couldnt|shouldve|wouldve|have|almost|nearly|wish i|even|finally) )(?:got in|got filled|filled me|got it|took it|took that|took both|took them|in it|im in|jumped in|clicked it|hit it|grabbed it|held|held it|caught the \\w+)|#s|(?:tp|target|tp1|pt)(?: \\w+)? hit|(?:hit|got|to|reached) (?:my |the |full )?(?:tp|target)|tp|(?:got |was |then )?stopped(?: (?:out|me|at))?|breakeven|b/e|(?:closed|sold|covered|exited|out) (?:at|it|be|for|half|all|some|too|early|at the)|(?:moved|trailed) (?:my |the )?(?:stop|sl)|took (?:profit|profits|partials|half|some off)|(?:got )?paid(?: me)?|made #n|(?<!run )for #n|worked out|winner|loser|against me|(?:my|the) (?:stop|sl)|(?:more|bigger|full|half) size|(?:no|zero|any) (?:heat|drawdown)|(?:right |straight )?in (?:right away|instantly|early|quick|at)|but (?:i )?(?:clicked|entered|pressed|got|went|did|pulled)')
/** "..., 18 points": what it made, where nothing says of price running off. */
const MADE = /(?:^|[.,;:-]) (?:for |about |like |a |quick |easy |nice )*#n (?:points?|pts?|ticks?|handles?)(?= [.,;:!)-]|$)/
function one(words: string): RegExp {
  return new RegExp(`(?<![^ ])(?:${words})(?![^ ])`)
}
/** Another trade begins there, and what is said from there on is said of that one. */
const ANOTHER = one('(?:longs?|shorts?) (?:(?:at|around|about) )?#t|#t (?:[\\w#]+ ){0,3}?(?:long|short)s?|(?:a|the|another|my) (?:second|next|other|later|third) (?:one|long|short|trade|setup)|another (?:one|long|short|trade|setup)')
const OBJECT = new RegExp(`^ ?${ONE}(?: (?:(?:at|around|about|from) )?#t(?= |$))?`)
/** "Let the 9:42 long run, didnt chase", "missed the first 10 points of the long, didnt chase": let go. ("No hesitation on the 9:42 long, didnt chase" was a good entry.) */
const NOT_CHASED = one(`${NEVER} (?:gonna |going to |want to )?(?:chase|chasing|chased)`)
/** Is it told further on that the trader was not in it after all? */
function notInIt(behind: string, chased: boolean): boolean {
  const object = OBJECT.exec(behind)?.[0] ?? ''
  let rest = behind.slice(object.length)
  const next = ANOTHER.exec(rest)
  if (next && !/(?:got|get|found|had|caught|took|take) $/.test(rest.slice(0, next.index))) rest = rest.slice(0, next.index)
  const side = / (long|short)s?(?= |$)/.exec(` ${object}`)?.[1]
  const other = side ? new RegExp(`(?<![^ ])${side === 'long' ? 'shorts?' : 'longs?'}(?![^ ])`).exec(rest) : null
  if (other) rest = rest.slice(0, other.index)
  const [out, was] = [NOT_IN.exec(rest), WAS_IN.exec(rest)]
  if (out) return !was || out.index <= was.index
  return !was && ((chased && NOT_CHASED.test(rest)) || NOT_READY.test(rest) || (MAY_BE_NOT.test(rest) && (chased || !MADE.test(rest))))
}

/** "Before entry", "before it filled": and not "before it filled the gap", "before it triggered my stop". */
const BEFORE_IN = '(?:right |just )?before (?:(?:the |my )?entry|entering|(?:i|it|my (?:order|limit|bid|entry)) (?:even |ever )?(?:got (?:in|filled)|filled|entered|clicked|triggered|got hit)|getting (?:in|filled)|the fill|a fill)(?= (?:[.,;:!?)/-]|and|but|so|cause|because|bc|today|which|ran|it|then|me|lol)|$)(?!.* #s(?: |$))'

const NOT = ['didnt', 'did', 'never', 'wasnt', 'was', 'werent', 'not', 'im', 'no', 'zero', 'without']
const WOULD = ['shouldve', 'shoulda', 'should', 'wish']

/** Every rewrite: a sentence with none of the words `of` is not looked at; what stands there, and the word that is left of it, on the last of them. */
/** (`ifIn`: only where nothing behind it says that the trader was not in it.) */
const REWRITES: ReadonlyArray<{ of: readonly string[]; find: RegExp; put: string | ((found: RegExpExecArray) => string); ifIn?: true }> = [
  // "Didnt hesitate to short it", "wasnt scared to click": what was done.
  { of: NOT, find: rx(`${BOLD} to (${Object.keys(PAST).join('|')})`), put: (found) => PAST[found[1]!]!, ifIn: true },
  // (And "next time no hesitation on the short" is what is to come.)
  { of: NOT, find: rx(`(?<!(?:^| )(?:next time|tomorrow|if|when|need|want|be|with) (?:i |theres |there is |there was )?)${BOLD}(?: (?:on|with|about|of|at|in|for|taking|clicking|entering|pressing|getting in(?:to)?|and (?:took|clicked|got in(?:to)?|entered|hit)))+(?= ${ONE})`), put: 'took', ifIn: true },
  { of: NOT, find: rx(`${BOLD}${NOTHING_MORE}`), put: '' },
  // "Didnt miss the 9:42 long today". ("If i didnt miss it", "thought i didnt miss it": it was missed. "Didnt miss it by much" too.)
  { of: ['didnt', 'did'], find: rx(`(?<!(?:^| )(?:if|wish|hope|hopefully|hoping|thought|unless|pretend) (?:we |i )?)(?:didnt|did not) (?:even )?(?:miss(?: out on)?|skip|pass (?:on|up)|sleep on)(?= ${ONE})(?!(?: [\\w#]+){1,7}? by (?:much|a|one|two|#n) )`), put: 'took', ifIn: true },
  { of: ['not'], find: rx(`(?:im |i am |was |wasnt )?not missing(?= ${ONE})`), put: '' },
  // "Shouldve skipped the 10:12 short, -5".
  { of: WOULD, find: rx(`${BETTER} (?:skipped|passed (?:on|up)|avoided|sat out|stayed out of|stayed away from|never took|never taken|not taken|not took|left)(?= ${ONE})(?!(?: [^ .!?]+)* (?:taken|been|waited) )`), put: 'took' },
  { of: WOULD, find: rx(`${BETTER} (?:skipped|passed|stayed (?:out|flat|away|patient)|sat (?:out|on my hands))(?= (?:[.,;:!?)-]|today|but|and|lol)|$)(?!(?: [^ .!?]+)* (?:taken|been|waited) )`), put: '' },
  // "Let the 9:42 long run to pdh, +22", "... run today": in it. ("Let it run without me" is one let go, and so is "let the long run, never got in".)
  { of: ['let', 'letting'], find: rx('(?:let|letting)(?= (?:the|my) (?:(?!long |short )[\\w#]+ ){0,3}?(?:long|short) (?:run|ride|work|play out|breathe)(?: (?:to|till|until|into|all|for|a bit|and|today|this time|instead|[.,;:!-])|$))(?!.* (?:without me|no me|and watched|just watched)(?: |$))'), put: 'took', ifIn: true },
  { of: ['let', 'letting'], find: rx('(?:let|letting)(?= (?:the|my|that) (?:(?!long |short )[\\w#]+ ){0,3}?(?:long|short) (?:run|go|rip|fly|work|leave) (?:without me|no me)(?: |$))'), put: 'missed' },
  // "Missed the first 10 points of the long at 9:42 but got the rest": late, and in it.
  { of: ['missed'], find: rx('missed (?:the )?(?:first|last|initial|start|beginning|top|bottom|best part|middle)(?: (?:#n|few|couple))?(?: (?:points?|pts?|ticks?|part|leg|half|bit|push))? of(?= (?:the|that|my) (?:[\\w#]+ ){0,4}?(?:long|short)(?: |$))(?=.*(?<!never |didnt |not |couldnt )(?<![^ ])(?:(?:got|caught|took|rode|grabbed) (?:it|the rest|the (?:second|back|other|last|next) (?:half|part|leg|bit|#n)|the (?:meat|middle)|some|most|in|#n|a (?:piece|chunk|bit)|part)|in late|still (?:got|caught|took|made|had|banked|grabbed|paid|a (?:win|winner|green|good|nice)|was a|green|ended green|came out)|(?<!(?:never|didnt|not|couldnt|wouldnt|without|missed|skipped) (?:[\\w#]+ ){0,3})the rest|made #n|#s)(?: |$))'), put: 'took', ifIn: true },
  // "Bailed on the 9:44 long before entry": out of it before being in.
  { of: ['bailed', 'backed', 'pulled'], find: rx(`(?:bailed|backed out|pulled out)(?: (?:on|of|out of))?(?= (?:(?!before )[\\w#]+ ){1,8}(?:, )?${BEFORE_IN})`), put: 'skipped' },
  { of: ['before'], find: rx(`(?<=(?:^| )skipped (?:[\\w#,]+ ){1,8})${BEFORE_IN}`), put: '' },
  // "In the afternoon i finally got one, long at 1:05".
  { of: ['finally'], find: rx('finally (?:got|hit|nailed|found|landed|had|caught)(?= one (?:[.,;:-]|at|off|on|today|long|short|a))'), put: 'took', ifIn: true },
  // "Missed both. then i got one, long at 1:05".
  { of: ['then', 'later', 'after', 'afterwards', 'eventually', 'afternoon'], find: rx('(?<=(?:^| )(?:then|later|after (?:that|lunch)|afterwards|eventually|in the afternoon) (?:, )?)i (?:got|caught|had)(?= one (?:[.,;:-] )?(?:(?:a|nice|good|clean|quick|small) )*(?:long|short)(?: |$))'), put: 'took', ifIn: true }
]
function rx(words: string): RegExp {
  return new RegExp(`(?<![^ ])(?:${words})(?![^ ])`, 'g')
}
/** Which of them a word may begin. Most sentences have none of these, and are not looked at any closer. */
const BY_WORD = new Map<string, number[]>()
for (const [n, { of }] of REWRITES.entries()) for (const word of of) BY_WORD.set(word, [...(BY_WORD.get(word) ?? []), n])

/** `norm`: each word plain, as the readers know it; `sentence`: the one each stands in; `signed`: a figure with its plus or minus. */
export function theShortWay(norm: string[], sentence: (k: number) => number, signed: (k: number) => boolean): string[] {
  for (let from = 0; from < norm.length; ) {
    let to = from
    let may: Set<number> | null = null
    for (; to < norm.length && sentence(to) === sentence(from); to++) for (const n of BY_WORD.get(norm[to]!) ?? []) (may ??= new Set()).add(n)
    if (may) {
      let after = to
      while (after < norm.length && sentence(after) === sentence(to)) after++
      oneSentence(norm, from, to, after, may, signed)
    }
    from = to
  }
  return norm
}

function oneSentence(norm: string[], from: number, to: number, after: number, may: ReadonlySet<number>, signed: (k: number) => boolean): void {
  const word = (k: number): string => (signed(k) ? '#s' : norm[k]!)
  for (const [n, { find, put, ifIn }] of REWRITES.entries()) {
    // ("Before it filled" is taken off behind a "skipped" that one ahead of it has put there.)
    if (!may.has(n)) continue
    const starts: number[] = []
    let line = ''
    for (let k = from; k < to; k++) {
      starts.push(line.length)
      line += `${word(k)} `
    }
    line = line.trimEnd()
    find.lastIndex = 0
    for (let found = find.exec(line); found; found = find.exec(line)) {
      const [first, end] = [found.index, found.index + found[0].length]
      if (found[0] === '') find.lastIndex++
      if (ifIn) {
        let behind = line.slice(end)
        for (let k = to; k < after; k++) behind += ` ${word(k)}`
        if (notInIt(behind, (line.startsWith('let', first) || line.startsWith('missed', first)))) continue
      }
      const mine = starts.flatMap((at, n) => (at >= first && at < end ? [from + n] : []))
      const instead = typeof put === 'string' ? put : put(found)
      for (const k of mine) norm[k] = '_'
      if (instead && mine.length > 0) norm[mine.at(-1)!] = instead
    }
  }
}
