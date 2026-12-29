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

const NOT = ['didnt', 'did', 'never', 'wasnt', 'was', 'werent', 'not', 'im', 'no', 'zero', 'without']
const WOULD = ['shouldve', 'shoulda', 'should', 'wish']

/** Every rewrite: a sentence with none of the words `of` is not looked at; what stands there, and the word that is left of it, on the last of them. */
const REWRITES: ReadonlyArray<{ of: readonly string[]; find: RegExp; put: string | ((found: RegExpExecArray) => string) }> = [
  // "Didnt hesitate to short it", "wasnt scared to click": what was done.
  { of: NOT, find: rx(`${BOLD} to (${Object.keys(PAST).join('|')})`), put: (found) => PAST[found[1]!]! },
  { of: NOT, find: rx(`${BOLD}(?: (?:on|with|about|of|at|in|for|taking|clicking|entering|pressing|getting in(?:to)?|and (?:took|clicked|got in(?:to)?|entered|hit)))+(?= ${ONE})(?!.* (?:(?:just|still|but|also|i) )+(?:didnt|passed|skipped|missed|let it go) )`), put: 'took' },
  { of: NOT, find: rx(`${BOLD}${NOTHING_MORE}`), put: '' },
  // "Didnt miss the 9:42 long today". ("If i didnt miss it", "thought i didnt miss it": it was missed. "Didnt miss it by much" too.)
  { of: ['didnt', 'did'], find: rx(`(?<!(?:^| )(?:if|wish|hope|hopefully|hoping|thought|unless|pretend) (?:we |i )?)(?:didnt|did not) (?:even )?(?:miss(?: out on)?|skip|pass (?:on|up)|sleep on)(?= ${ONE})`), put: 'took' },
  { of: ['not'], find: rx(`(?:im |i am |was |wasnt )?not missing(?= ${ONE})`), put: '' },
  // "Shouldve skipped the 10:12 short, -5".
  { of: WOULD, find: rx(`${BETTER} (?:skipped|passed (?:on|up)|avoided|sat out|stayed out of|stayed away from|never took|never taken|not taken|not took|left)(?= ${ONE})(?!(?: [^ .!?]+)* (?:taken|been|waited) )`), put: 'took' },
  { of: WOULD, find: rx(`${BETTER} (?:skipped|passed|stayed (?:out|flat|away|patient)|sat (?:out|on my hands))(?= (?:[.,;:!?)-]|today|but|and|lol)|$)(?!(?: [^ .!?]+)* (?:taken|been|waited) )`), put: '' },
  // "Let the 9:42 long run to pdh, +22": still in it. ("Let it run without me" is one let go.)
  { of: ['let', 'letting'], find: rx('(?:let|letting)(?= (?:the|my) (?:(?!long |short )[\\w#]+ ){0,3}?(?:long|short) (?:run|ride|work|play out|breathe)(?: (?:to|till|until|into|all|for|a bit|and|[.,;:!-])|$))(?!.* (?:without me|no me|and watched|just watched) )'), put: 'took' },
  { of: ['let', 'letting'], find: rx('(?:let|letting)(?= (?:the|my|that) (?:(?!long |short )[\\w#]+ ){0,3}?(?:long|short) (?:run|go|rip|fly|work|leave) (?:without me|no me)(?: |$))'), put: 'missed' },
  // "Missed the first 10 points of the long at 9:42 but got the rest": late, and in it.
  { of: ['missed'], find: rx('missed (?:the )?(?:first|last|initial|start|beginning|top|bottom|best part|middle)(?: (?:#n|few|couple))?(?: (?:points?|pts?|ticks?|part|leg|half|bit|push))? of(?= (?:the|that|my) (?:[\\w#]+ ){0,4}?(?:long|short)(?: |$))(?=.* (?:got|caught|took|the rest|in late|still) )'), put: 'took' },
  // "Bailed on the 9:44 long before entry": out of it before being in.
  { of: ['bailed', 'backed', 'pulled'], find: rx(`(?:bailed|backed out|pulled out)(?: (?:on|of|out of))?(?= (?:(?!before )[\\w#]+ ){1,8}(?:, )?(?:right |just )?before (?:(?:the |my )?entry|entering|(?:i|it|my (?:order|limit|bid|entry)) (?:even |ever )?(?:got (?:in|filled)|filled|entered|clicked|triggered|got hit)|getting (?:in|filled)|the fill|a fill))`), put: 'skipped' },
  { of: ['before'], find: rx('(?<=(?:^| )skipped (?:[\\w#,]+ ){1,8})(?:right |just )?before (?:(?:the |my )?entry|entering|(?:i|it|my (?:order|limit|bid|entry)) (?:even |ever )?(?:got (?:in|filled)|filled|entered|clicked|triggered|got hit)|getting (?:in|filled)|the fill|a fill)'), put: '' },
  // "In the afternoon i finally got one, long at 1:05".
  { of: ['finally'], find: rx('finally (?:got|hit|nailed|found|landed|had|caught)(?= one (?:[.,;:-]|at|off|on|today|long|short|a))'), put: 'took' },
  // "Missed both. then i got one, long at 1:05".
  { of: ['then', 'later', 'after', 'afterwards', 'eventually', 'afternoon'], find: rx('(?<=(?:^| )(?:then|later|after (?:that|lunch)|afterwards|eventually|in the afternoon) (?:, )?)i (?:got|caught|had)(?= one (?:[.,;:-] )?(?:(?:a|nice|good|clean|quick|small) )*(?:long|short)(?: |$))'), put: 'took' }
]
function rx(words: string): RegExp {
  return new RegExp(`(?<![^ ])(?:${words})(?![^ ])`, 'g')
}
/** Which of them a word may begin. Most sentences have none of these, and are not looked at any closer. */
const BY_WORD = new Map<string, number[]>()
for (const [n, { of }] of REWRITES.entries()) for (const word of of) BY_WORD.set(word, [...(BY_WORD.get(word) ?? []), n])

/** `norm`: each word plain, as the readers know it; `sentence`: the one each stands in. */
export function theShortWay(norm: string[], sentence: (k: number) => number): string[] {
  for (let from = 0; from < norm.length; ) {
    let to = from
    let may: Set<number> | null = null
    for (; to < norm.length && sentence(to) === sentence(from); to++) for (const n of BY_WORD.get(norm[to]!) ?? []) (may ??= new Set()).add(n)
    if (may) oneSentence(norm, from, to, may)
    from = to
  }
  return norm
}

function oneSentence(norm: string[], from: number, to: number, may: ReadonlySet<number>): void {
  for (const [n, { find, put }] of REWRITES.entries()) {
    // ("Before it filled" is taken off behind a "skipped" that one ahead of it has put there.)
    if (!may.has(n)) continue
    const starts: number[] = []
    let line = ''
    for (let k = from; k < to; k++) {
      starts.push(line.length)
      line += `${norm[k]} `
    }
    line = line.trimEnd()
    find.lastIndex = 0
    for (let found = find.exec(line); found; found = find.exec(line)) {
      const [first, end] = [found.index, found.index + found[0].length]
      const mine = starts.flatMap((at, n) => (at >= first && at < end ? [from + n] : []))
      const word = typeof put === 'string' ? put : put(found)
      for (const k of mine) norm[k] = '_'
      if (word && mine.length > 0) norm[mine.at(-1)!] = word
      if (found[0] === '') find.lastIndex++
    }
  }
}
