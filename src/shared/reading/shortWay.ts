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
/** Of the way out, of its size, or of the next one: whoever says that was in this one. */
const OF_ONE_IN = '(?: (?:(?:my|the|any|much|a|one|single|a lot of|that much|even|full|first) )*(?:stop|sl|tp|targets?|profits?|partials?|heat|drawdown|loss|half|some|off|it off|size|contracts?|cons?|another|anything|others?|more|second|next|again|back|earlier|sooner|bigger|longer|yet)(?![^ ]))'
/**
 * Said behind it, and nobody was in it, whatever was said of nerves: "no hesitation on the 9:42 long, limit never filled", "... shouldve
 * taken it". (#s: a figure with its sign. "Didnt get my target", "didnt get greedy", "didnt take any heat" say nothing of that.)
 */
const NOT_IN = one(`(?<!(?:second|other|last|extra|runner|add|adds|next|scale|tp|targets?) (?:(?:contract|con|one|order|limit|entry|fill|half) )?)${NEVER}(?: (?:gonna|going to|able to|willing to|want to|wanna|have the \\w+ to|trust it to))* (?:(?:got|get|gets|getting)(?: (?:(?:in|it|one|any|there|filled|triggered|tagged|hit|another (?=entry|chance|fill|shot|look|pullback|retest)|to (?:take|click|enter|short|long|buy|sell|press))(?![^ ])|(?:a|an|the|my) (?:\\w+ )?(?:fill|entry|pullback|retest|chance|price|order|limit|shot)(?![^ ]))|(?= (?:[.,;:!?)/-]|and|but|so|then)|$))|take|took|taken|taking|click|clicked|press|pressed|enter|entered|fill|filled|trigger|triggered|commit|execute|pull(?! back)|buy|short|in(?! (?:(?:it |that )?(?:for )?(?:(?:very|that|too|so) )?long(?![^ ])|doubt|trouble|danger|question|red|drawdown|the (?:red|hole|mood)|a (?:rush|hurry)))|in (?:it|that)(?! (?:for )?(?:(?:very|that|too|so) )?long(?![^ ]))|in one|ready(?! to (?:sell|close|cover|exit|get out|let))|there|paying attention|watching(?! (?:it |that )?(?:anymore|any more|after|since|now))|around|at my|at the|near|by the(?! (?:book|rules|plan))|on the|home|awake)(?!${OF_ONE_IN})`
  + '|(?:no|zero|without)(?: a| an| any| my)? (?:fill|fills|entry|position|me|click)|(?:front ?ran|frontrunn?ed) (?:me|my (?!tp|targets?|stop|sl|exit)\\w+)|#n (?:ticks?|points?|pts?) (?:from|away|short|off|shy|above|below)(?! (?:(?:from|of|my|the|its|full|first) )*(?:tp|targets?|stop|sl|exit|high|low|top|bottom)(?![^ ]))'
  + '|without me|by much|(?<!(?:tp|targets?|stops?|sl|high|low|pd[hl]) (?:(?:just|only|barely|like) )*)by (?:a|one|two|#n) (?:tick|ticks|hair|point|points)'
  + '|(?:i |just |and |but )*(?:(?:skipped|passed on|missed) (?:it|that|that one|this one|the whole(?! (?:second|last|next|other)))|watched (?:it|that|that one|this one|the whole|from)(?! (?:the whole (?:time|way)(?! (?:up|down|without))|like a hawk|closely|every tick|tick by tick|hit|tag|reach|work|play|pay|print|fill|grind|climb|(?:go|run|drop|fall|rip) (?:to|into|through|right|straight)))|let (?:it|that|that one|this one) (?:go(?! (?:to|till|until|all|into|for|a bit|a little))|slip|pass|walk|leave|be(?! ))|let go)'
  + `|(?:shouldve|shoulda|should have|should of|couldve|wouldve|wish i)(?: (?:just|been|have|had|really))* (?:(?:taken|took|entered|clicked|gotten|got in)(?! (?:#n|two|a better|a worse|better|lower|higher|with|out|on the retest|off|both|the (?:second|next|other|short|long|runner))(?![^ ])|${OF_ONE_IN})|in(?! (?:earlier|sooner|bigger|with|longer|more|lower|higher)))`
  + '|still (?:mad|pissed|annoyed|sick|hurts|bothers)(?! (?:(?:me|at|myself|that|for|about|cause|because|bc) )*i (?:cut|closed|sold|covered|got out|took|exited|moved|didnt (?:hold|let)))'
  + '|(?:but|cause|because|bc|since)(?: (?:i|was|had|im|still|stuck|busy))* (?:(?:in|at|on|to) (?:a|an|the|my|another)(?: \\w+)? (?:meeting|shower|bathroom|car|gym|call|class|phone|toilet|store|kitchen|drive|appointment|lunch|line|bus|train)|driving|afk)|on purpose')
/** "Let it run, caught the second one": this one was let go, and the next one taken. */
const TOOK_ITS_NEXT = one(`(?<!${NEVER} )(?:got|find|found|had|caught|took) the (?:second|next|other) (?:one|entry|chance)(?! too)`)
/** Price never came, or the trader never quite wanted it: not in it, unless something says of being in it: "no hesitation on the 9:42 long, never came back, +12". */
const MAY_BE_NOT = one(`${NEVER} (?:want(?! (?:to (?:miss|hold|give|lose|risk|add|let|sell|close|get|cover|exit|leave|push|cut|overstay|be greedy|see it)|it to|another|more|any)(?![^ ]))|like|feel(?! (?:rushed|scared|nervous|anything|any|pressure))|believe|trust|hear|see(?! (?:a|any) reason)|saw|notice|noticed|worth|looking|sure(?! (?:(?:why|how) (?:i|it|that)|about(?: (?:the|a|my|that))* *$))|(?:come|came|get|got)(?= (?:\\w+ ){0,2}?(?:back|down|up|to|near|close|there))(?! (?:\\w+ ){0,3}?(?:my |the )?(?:stop|sl))|(?:give|gave)(?! (?:(?:it|that|any|anything|much|a tick|one tick|all|of it) )*(?:back|up)(?![^ ]))|pull(?:ed)? back|retraced?|(?:touch(?:ed)?|tag(?:ged)?|tap(?:ped)?|reach(?:ed)?|retest(?:ed)?|hit)(?! (?:my |the )?(?:stop|sl)(?![^ ])|(?<=didnt touch) (?:it|a thing|anything)(?![^ ])))`)
/** ... and so where the trader was somewhere else: "let the 9:42 long run, was in a meeting". */
const ELSEWHERE = one('(?:in|at|on) (?:a|an|the|my|another)(?: \\w+)? (?:meeting|shower|bathroom|car|gym|call|class|phone|toilet|store|kitchen|drive|appointment|lunch|line|bus|train)|driving|afk')
/** Late, slow or scared: not in it either, unless the trader says of being in it further on. */
const NOT_READY = one('(?:(?:too|just|so|was|were|bit|little|way|super) (?:late|slow|scared|nervous|afraid|tired|busy|distracted|hesitant)|(?:got|was|too) (?:scared|nervous|cold feet)|hesitated|froze|chickened out|doubted)(?! (?:the (?:whole|entire)|at first|all the|fill|entry|on the (?:fill|entry)|to (?:hold|let|stay|keep|sit|trail|add)|(?:(?:to|for) )?(?:\\w+ ){0,3}?(?:after|afterwards|afterward|later|the rest of|since)(?![^ ])))')
/** ... and that somebody was: "got in", "took it", "+8", "tp hit". */
const WAS_IN = one('(?<!(?:never|didnt|not|couldnt|shouldve|wouldve|have|almost|nearly|wish i|even|finally) )(?:got in|got filled|filled me|got it|took it|took that|took both|took them|in it|im in|jumped in|clicked it|hit it|grabbed it|held|held it|caught the \\w+|(?:got|caught|took|made|had|grabbed|banked) (?:#n|the (?:rest|meat|middle)|most|some|a (?:\\w+ )?(?:piece|chunk|bit|fill|entry))|got out|still (?:got|caught|took|made|banked|grabbed)|set and forget|set it and forget it)|let (?:it|that) (?:run|work|ride|play out|breathe)|#s|(?:tp|target|tp1|pt)(?: \\w+)? hit|(?:hit|got|to|reached) (?:my |the |full )?(?:tp|target)|tp|(?:got |was |then )?stopped(?: (?:out|me|at))?|breakeven|b/e|(?:closed|sold|covered|exited|out) (?:at|it|be|for|half|all|some|too|early|at the)|(?:moved|trailed) (?:my |the )?(?:stop|sl)|took (?:profit|profits|partials|half|some off)|(?:got )?paid(?: me)?|made #n|(?<!run )for #n|worked out|winner|loser|against me|(?:my|the) (?:stop|sl)|(?:more|bigger|full|half) size|(?:no|zero|any) (?:heat|drawdown)|(?:right |straight )?in (?:right away|instantly|early|quick|at)|but (?:i )?(?:clicked|entered|pressed|got|went|did|pulled)')
/** "..., 18 points": what it made, where nothing says of price running off. */
const MADE = /(?:^|[.,;:-]) (?:for |about |like |a |quick |easy |nice )*#n (?:points?|pts?|ticks?|handles?)(?= [.,;:!)-]|$)/
function one(words: string): RegExp {
  return new RegExp(`(?<![^ ])(?:${words})(?![^ ])`)
}
/** Another trade begins there, and what is said from there on is said of that one. */
const ANOTHER = one('(?:longs?|shorts?) (?:(?:at|around|about) )?#t|#t (?:[\\w#]+ ){0,3}?(?:long|short)s?|(?:a|the|another|my) (?:second|next|other|later|third) (?:one|long|short|trade|setup)|another (?:one|long|short|trade|setup)')
const [ONE_LONG, ONE_SHORT] = [one('longs?'), one('shorts?')]
/** ... and so do the words that lead up to it: "... / didnt take the 10:05 short", "... but froze on the short". */
const LEADS_UP = /(?:^|(?<= )(?:[.,;:!?)/-]|and|but|then|so|while)(?= ))(?:(?! (?:[.,;:!?)/-]|and|but|then|so|while) ) [^ ]+)* ?$/
const OBJECT = new RegExp(`^ ?${ONE}(?: (?:(?:at|around|about|from) )?#t(?= |$))?`)
/** "Let the 9:42 long run, didnt chase", "missed the first 10 points of the long, didnt chase": let go. ("No hesitation on the 9:42 long, didnt chase" was a good entry.) */
const NOT_CHASED = one(`${NEVER} (?:gonna |going to |want to )?(?:chase|chasing|chased)`)
/** "Let my long run", "let the long run to pdh": one that was on, wherever the trader was meanwhile. */
const ON_TO = /^ (?:run|ride|work) (?:(?:all the way|right|straight|back|up|down) )*(?:to|till|until|into) /
/** "Didnt get filled on the first try, got it on the second". */
const AT_LAST = one('(?:got|took|caught|filled|entered|clicked)(?: (?:it|in|filled|me|that))* on (?:the|a|my) (?:(?:second|2nd|next|third|3rd)(?: (?:try|attempt|one|tap|touch|test|chance|go|entry))?|retest|pullback|way back|dip|bounce|retrace|re entry)')
/** Is it told further on that the trader was not in it after all? (`chased`: said of one that got going, "let it run", "missed the first part".) */
function notInIt(behind: string, chased: boolean): boolean {
  const object = OBJECT.exec(behind)?.[0] ?? ''
  let rest = behind.slice(object.length)
  const [mine, held] = [chased && / my /.test(object), ON_TO.test(rest)]
  if (chased && !mine && TOOK_ITS_NEXT.test(rest)) return true
  const side = / (long|short)s?(?= |$)/.exec(` ${object}`)?.[1]
  for (const next of [ANOTHER, side ? (side === 'long' ? ONE_SHORT : ONE_LONG) : null]) {
    const at = next?.exec(rest)?.index
    if (at !== undefined) rest = rest.slice(0, LEADS_UP.exec(rest.slice(0, at))?.index ?? at)
  }
  const [out, was] = [NOT_IN.exec(rest), WAS_IN.exec(rest)]
  if (!chased && AT_LAST.test(rest)) return false
  if (out) return !was || out.index <= was.index
  if (was || mine) return false
  return (chased && NOT_CHASED.test(rest)) || NOT_READY.test(rest) || (MAY_BE_NOT.test(rest) && (chased || !MADE.test(rest))) || (!held && ELSEWHERE.test(rest))
}

/** "Too scared on the 10:05 short, cut it early": in it, and scared there. */
const IN_ANYHOW = one('cut|closed|covered|sold|exited|bailed|moved|trailed|out|in|it worked|worked|won|lost|fill|filled|entry|size|stop')
function wasInIt(behind: string): boolean {
  const rest = behind.slice(OBJECT.exec(behind)?.[0].length ?? 0)
  const at = ANOTHER.exec(rest)?.index
  const own = at === undefined ? rest : rest.slice(0, LEADS_UP.exec(rest.slice(0, at))?.index ?? at)
  return !NOT_IN.test(own) && (WAS_IN.test(own) || IN_ANYHOW.test(own) || MADE.test(own))
}

/** "Before entry", "before it filled": and not "before it filled the gap", "before it triggered my stop". */
const BEFORE_IN = '(?:right |just )?before (?:(?:the |my )?entry|entering|(?:i|it|my (?:order|limit|bid|entry)) (?:even |ever )?(?:got (?:in|filled)|filled|entered|clicked|triggered|got hit)|getting (?:in|filled)|the fill|a fill)(?= (?:[.,;:!?)/-]|and|but|so|cause|because|bc|today|which|ran|it|then|me|lol)|$)(?!.* #s(?: |$))'

const NOT = ['didnt', 'did', 'never', 'wasnt', 'was', 'werent', 'not', 'im', 'no', 'zero', 'without']
const WOULD = ['shouldve', 'shoulda', 'should', 'wish']

/** Every rewrite: a sentence with none of the words `of` is not looked at; what stands there, and the word that is left of it, on the last of them. */
/**
 * (`ifIn`: only where nothing behind it says that the trader was not in it. Else it stays, or goes: "no hesitation on the 9:42 long, but i was
 * in a meeting" is one let go, and nobody froze on it.)
 */
const REWRITES: ReadonlyArray<{ of: readonly string[]; find: RegExp; put: string | ((found: RegExpExecArray) => string); ifIn?: 'else stays' | 'else goes'; ifOut?: true }> = [
  // "Didnt hesitate to short it", "wasnt scared to click": what was done.
  { of: NOT, find: rx(`${BOLD} to (${Object.keys(PAST).join('|')})`), put: (found) => PAST[found[1]!]!, ifIn: 'else goes' },
  // (And "next time no hesitation on the short" is what is to come.)
  { of: NOT, find: rx(`(?<!(?:^| )(?:next time|tomorrow|if|when|need|want|be|with) (?:i |theres |there is |there was )?)${BOLD}(?: (?:on|with|about|of|at|in|for|taking|clicking|entering|pressing|getting in(?:to)?|and (?:took|clicked|got in(?:to)?|entered|hit)))+(?= ${ONE})`), put: 'took', ifIn: 'else goes' },
  { of: NOT, find: rx(`${BOLD}${NOTHING_MORE}`), put: '' },
  // "Didnt miss the 9:42 long today". ("If i didnt miss it", "thought i didnt miss it": it was missed. "Didnt miss it by much" too.)
  { of: ['didnt', 'did'], find: rx(`(?<!(?:^| )(?:if|wish|hope|hopefully|hoping|thought|unless|pretend) (?:we |i )?)(?:didnt|did not) (?:even )?(?:miss(?: out on)?|skip|pass (?:on|up)|sleep on)(?= ${ONE})(?!(?: [\\w#]+){1,7}? by (?:much|a|one|two|#n) )`), put: 'took', ifIn: 'else stays' },
  { of: ['not'], find: rx(`(?:im |i am |was |wasnt )?not missing(?= ${ONE})`), put: '' },
  // "Shouldve skipped the 10:12 short, -5".
  { of: WOULD, find: rx(`${BETTER} (?:skipped|passed (?:on|up)|avoided|sat out|stayed out of|stayed away from|never took|never taken|not taken|not took|left)(?= ${ONE})(?!(?: [^ .!?]+)* (?:taken|been|waited) )`), put: 'took' },
  { of: WOULD, find: rx(`${BETTER} (?:skipped|passed|stayed (?:out|flat|away|patient)|sat (?:out|on my hands))(?= (?:[.,;:!?)-]|today|but|and|lol)|$)(?!(?: [^ .!?]+)* (?:taken|been|waited) )`), put: '' },
  // "Let the 9:42 long run to pdh, +22", "... run today": in it. ("Let it run without me" is one let go, and so is "let the long run, never got in".)
  { of: ['let', 'letting'], find: rx('(?:let|letting)(?= (?:the|my) (?:(?!long |short )[\\w#]+ ){0,3}?(?:long|short) (?:run|ride|work|play out|breathe)(?: (?:to|till|until|into|all|for|a bit|and|today|this time|instead|[.,;:!-])|$))(?!.* (?:without me|no me|and watched|just watched)(?: |$))'), put: 'took', ifIn: 'else stays' },
  { of: ['let', 'letting'], find: rx('(?:let|letting)(?= (?:the|my|that) (?:(?!long |short )[\\w#]+ ){0,3}?(?:long|short) (?:run|go|rip|fly|work|leave) (?:without me|no me)(?: |$))'), put: 'missed' },
  // "Missed the first 10 points of the long at 9:42 but got the rest": late, and in it.
  { of: ['missed'], find: rx('missed (?:the )?(?:first|last|initial|start|beginning|top|bottom|best part|middle)(?: (?:#n|few|couple))?(?: (?:points?|pts?|ticks?|part|leg|half|bit|push))? of(?= (?:the|that|my) (?:[\\w#]+ ){0,4}?(?:long|short)(?: |$))(?=.*(?<!never |didnt |not |couldnt )(?<![^ ])(?:(?:got|caught|took|rode|grabbed) (?:it|the rest|the (?:second|back|other|last|next) (?:half|part|leg|bit|#n)|the (?:meat|middle)|some|most|in|out|stopped|paid|profits?|partials?|#n|a (?:(?:late|worse|bad|better|small|good|nice) )?(?:piece|chunk|bit|fill|entry)|part)|in late|still (?:got|caught|took|made|had|banked|grabbed|paid|a (?:win|winner|green|good|nice)|was a|green|ended green|came out)|(?<!(?:never|didnt|not|couldnt|wouldnt|without|missed|skipped|watched) (?:[\\w#]+ ){0,3})the rest|made #n|(?:closed|sold|covered|exited|out) (?:at|it|early|too)|tp|chased it|#s)(?: |$))'), put: 'took', ifIn: 'else stays' },
  // "Let the 9:42 long run to pdh, didnt take another trade": no more of them, and none missed.
  { of: ['didnt', 'did', 'never'], find: rx('(?<=(?:let|took|on|in|[.,;:+-]|#s|and|but|pdh|pdl|target|tp|points|today) (?:[\\w#]+ ){0,3}?[.,;:!-] |(?:and|but|so) )(?:i )?(?:didnt|did not|never) (?:even )?(?:take|took|taken) (?:another (?:trade|one)|any (?:other|more) (?:trades?|ones?)|anything else)(?= (?:[.,;:!-]|after|today|the rest|all day|lol|and|but|so)|$)'), put: '' },
  // "Wasnt in it long": a short time, and no long.
  { of: ['wasnt', 'was'], find: rx('(?:i )?(?:wasnt|was not|not) in (?:it|that|that one|this one) (?:for )?(?:(?:very|that|too|so|for) )*long(?= (?:[.,;:!-]|but|and|so|today|lol|at all|either|tho|though)|$)'), put: '' },
  // "Too scared for the 10:05 short": let go, unless it is said further on that the trader was in it.
  { of: ['too', 'so'], find: rx(`(?<!(?:^| )(?:was|not|be|get|im|dont|never|why|if|when|been|being) )(?:too|so) (?:scared|nervous|afraid|spooked)(?: (?:for|on|of))(?= ${ONE})`), put: 'missed', ifOut: true },
  // "Bailed on the 9:44 long before entry": out of it before being in.
  { of: ['bailed', 'backed', 'pulled'], find: rx(`(?:bailed|backed out|pulled out)(?: (?:on|of|out of))?(?= (?:(?!before )[\\w#]+ ){1,8}(?:, )?${BEFORE_IN})`), put: 'skipped' },
  { of: ['before'], find: rx(`(?<=(?:^| )skipped (?:[\\w#,]+ ){1,8})${BEFORE_IN}`), put: '' },
  // "In the afternoon i finally got one, long at 1:05".
  { of: ['finally'], find: rx('finally (?:got|hit|nailed|found|landed|had|caught)(?= one (?:[.,;:-]|at|off|on|today|long|short|a))'), put: 'took', ifIn: 'else stays' },
  // "Missed both. then i got one, long at 1:05".
  { of: ['then', 'later', 'after', 'afterwards', 'eventually', 'afternoon'], find: rx('(?<=(?:^| )(?:then|later|after (?:that|lunch)|afterwards|eventually|in the afternoon) (?:, )?)i (?:got|caught|had)(?= one (?:[.,;:-] )?(?:(?:a|nice|good|clean|quick|small) )*(?:long|short)(?: |$))'), put: 'took', ifIn: 'else stays' }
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
  for (const [n, { find, put, ifIn, ifOut }] of REWRITES.entries()) {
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
      let instead = typeof put === 'string' ? put : put(found)
      if (ifIn || ifOut) {
        let behind = line.slice(end)
        if (after > to) behind += ' .'
        for (let k = to; k < after; k++) behind += ` ${word(k)}`
        if (ifOut) {
          if (wasInIt(behind)) continue
        } else
        if (notInIt(behind, line.startsWith('let', first) || line.startsWith('missed', first))) {
          if (ifIn === 'else stays') continue
          instead = ''
        }
      }
      const mine = starts.flatMap((at, n) => (at >= first && at < end ? [from + n] : []))
      for (const k of mine) norm[k] = '_'
      if (instead && mine.length > 0) norm[mine.at(-1)!] = instead
    }
  }
}
