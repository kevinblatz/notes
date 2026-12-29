/**
 * How a trade he took ended, where a word or a figure says it as a clause of its own: "long at 9:05, stopped",
 * "9:05 long +15", "short, be". Inside other words they say something else ("a red candle", "+20 was the target"),
 * so nothing is read there.
 */
type End = 'win' | 'loss' | 'breakeven'

/** Its sign right before it, as a dash parts one time or price from the next: "9:05 - 9:20", "long - 6910". */
const NUMBER = '\\d{1,3}(?:\\.\\d{1,2})?(?![\\d:])'
const FIGURE = `(?:\\$\\d{1,5}|${NUMBER}(?: ?(?:pts?|points?|ticks?|handles?|r))?)`
const POINTS = `(?:(?:a|an|like|about|around|another|quick|easy|nice|solid|clean|only|just) )*${NUMBER} ?(?:pts?|points?|ticks?|handles?|r)`
/** What was made on it, in a verb of the trader's own: "stopped" behind that is being done. */
const MADE = `(?:made|banked|caught|grabbed|bagged) (?:(?:a|an|like|about|around|another|quick|easy|nice|solid|only|just) )*${FIGURE}|(?:got|took) (?:my )?${POINTS}|still got ${FIGURE}`
/** "Closed it early at +5", "out at -8", "covered up 6", "closed it +14". */
const outAt = (sign: string): string => {
  const got = '(?:closed|exited|covered|cut|sold|bailed|out)(?: (?:it|them|that|there|here|(?:the|my) trade))?'
  const mark = sign === '+' ? '\\+' : '[-−]'
  return `(?:(?:${got}|(?:closed|sold|cut) half) )?(?:(?:way |far |much |a (?:bit|little) )?(?:too )?(?:early|soon) )?(?:(?:at|for|with) ${mark}|(?<=\\b${got} )(?:${mark}|${sign === '+' ? 'up' : 'down'} ))${FIGURE}`
}
/** "Was green but ...", "went red, then ...": how it stood on the way. */
const AT_LAST = '(?!,? (?:but|then)\\b)'
const ONLY_STOPPED = 'stopped(?: (?:me )?out)?'
/** "Stopped by a tick", "stopped out by 2 ticks". */
const BY_A_HAIR = '(?:(?:(?:a|an|one|two|three|like|just|only|single|half|literally|about|\\d{1,2}) )+(?:ticks?|points?|pts?|hair)|\\d{1,2}(?:ticks?|pts?))'
const WORDS: Record<End, string> = {
  win: `\\+${FIGURE}|${outAt('+')}|(?:closed|exited|covered|sold|out)(?: (?:it|them|that|there|all))? (?:at|into|off|near|by) (?:\\S+ ){1,3}?for ${NUMBER} ?(?:pts?|points?|ticks?|handles?|r)?|\\d(?:\\.\\d)?r|green${AT_LAST}|tp|held (?:it )?(?:to|till|until) (?:the |my )?(?:target|tp)|(?:got|reached|tagged|nailed) (?:(?:my|the|full|first) )*target|${MADE}|(?:(?:closed|exited|covered|sold|out)(?: (?:it|them|that|there|here|(?:the|my) trade))? )?for ${POINTS}`,
  // ("It failed", "it stopped": the move did. "Then i stopped": he was done.)
  loss: `[-−]${FIGURE}|${outAt('-')}|lost (?:(?:a|an|like|about|around|another|quick|only|just) )*${FIGURE}|red${AT_LAST}|(?<!\\b(?:it|i) )(?:${ONLY_STOPPED}|failed)|stopped(?: (?:me )?out)? by ${BY_A_HAIR}|(?:hit )?(?:my |the )?sl(?: hit)?|chopped me up|got chopped(?: up)?|ran me over|got run over`,
  breakeven: '(?:(?:(?:closed|exited|covered|out|stopped)(?: (?:it|out))? )?at )?(?:be|b/e|break ?even)(?: stop(?: (?:was|got))?(?: (?:hit|tagged|taken|triggered))?)?'
}
const of = (words: string): RegExp =>
  new RegExp(`(?:^|[,.;:!\\n–—]|\\b(?:and|then|but|(?:longs?|shorts?)(?: again)?|\\d{1,2}:\\d{2}(?: ?[ap]m)?)(?=\\s))\\s*(?:(?:i|it|got|was|went|ended|just|full|then|and|out) )*(?:${words})(?: (?:on|out of|with) (?:it|that|this))?(?: (?:tho|though|again|anyway|lol|unfortunately|sadly))*\\s*(?=$|[,.;:!\\n–—]|\\b(?:and|then|but)\\b)`, 'i')
const ENDS = (Object.keys(WORDS) as End[]).map((end) => [end, of(WORDS[end])] as const)
const HE_MADE = of(MADE)
/** "Took the 10:20 one for +9", "got the second one for 12 points". */
const FOR_IT = (figure: string): RegExp => new RegExp(`\\b(?:one|it|that|trade|them) for (?:${figure})\\s*(?=$|[,.;:!\\n–—]|\\b(?:and|then|but)\\b)`, 'i')
const FOR = { win: FOR_IT(`\\+${FIGURE}|${POINTS}`), loss: FOR_IT(`[-−]${FIGURE}`), breakeven: FOR_IT('be|breakeven') } as const
/** A loss in anything but a bare "stopped", which may be no more than being done. */
const SURELY_LOST = new RegExp(`${of(WORDS.loss.replace(`${ONLY_STOPPED}|`, '')).source}|\\b(?:got|was|getting|been|me) (?:\\w+ )?stopped\\b|\\bstopped (?:me|out)\\b`, 'i')
/** Of "got tagged" and "got taken out": the trade's stop, unless a level, an order or price stands ahead of it ("pdh got tagged", "6020 got hit"). */
const ITS_STOP = '(?<!\\b(?:pdh|pdl|pwh|pwl|onh|onl|hod|lod|highs?|lows?|opens?|close|levels?|vwap|poc|vah|val|bsl|ssl|liquidity|gap|fvg|ifvg|block|breaker|ob|limit|order|entry|target|tp|price|\\d{4,5}(?:\\.\\d+)?) (?:(?:got|was|just|then|also|finally|has|had|been) )*)'
/** The stop was hit. */
const HIT = `(?:(?:got|was) stopped(?= there\\b)|stopped(?! (?:for (?:the|today)|trading|there|looking|watching|caring|taking|after)\\b)|(?:stop|sl) (?:was |got )?(?:hit|tagged|taken|triggered)|(?:took|tagged|wicked|knocked) me out|hit my stop|${ITS_STOP}(?:(?:got|was) )?(?:tagged|taken|wicked|knocked) out|${ITS_STOP}(?:got|was) (?:hit|tagged)|(?<=[,;] *)(?:tagged|hit)(?= *(?:$|[,.;!\\n])))\\b`
/** "Trailed the stop, stop hit +6", "stopped at -4": what the stop came to. ("Stop -8, target +20" is no more than the plan, and "stop hit, +30 after" is the move.) */
const STOPPED_AT = new RegExp(`\\b(?:stopped(?: (?:out|me out))?|(?:stop|sl) (?:was |got )?(?:hit|tagged|taken|triggered)(?: out)?)(?: in (?:the )?(?:profit|green|money))?(?: (?:at|for|in))?,? (?:(\\+)|([-−]))${FIGURE}(?= *(?:$|[,.;:!\\n–—]))`, 'i')
/** "Stopped in profit", "stop in profit got hit". (Where it only stands there, the trade is still on.) */
const IN_PROFIT = /\b(?:stopped(?: (?:me )?out)?|(?:stop|sl) (?:was |got )?(?:hit|tagged|taken(?: out)?|triggered)) in (?:the )?(?:profit|green|money)\b|\b(?:stop|sl) in (?:the )?(?:profit|green|money) (?:was |got )?(?:hit|tagged|taken|triggered)\b/i
/** "Had my stop in profit", and further on "out", "got stopped", "22 points". */
const STOP_IS_SAFE = /\b(?:stop|sl) (?:(?:was|is|already|well|now|sitting) )*in(?:to)? (?:the )?(?:profit|green|money)\b/i
const OUT_SINCE = new RegExp(`(?:^|[,.;!\\n–—]|\\b(?:and|then|got|finally))\\s*(?:(?:i|it|got|was|and|then|finally|just) )*(?:out|closed|exited|covered|sold|took it off|took me out|stopped|tagged|hit|tp(?! ?\\d)|(?:tp|target) (?:got |was )?hit|made|${POINTS}(?=\\s*(?:$|[,.;!\\n–—])))\\b`, 'i')
/** Out of that one, or in another, before the stop is spoken of. ("After it made 10" is when the stop was moved.) */
const NOT_BETWEEN = ' ?[-+−]\\d| (?:target|tp|win|winner|won|paid|re ?entered|re ?entry|tried again)\\b| (?:next|another|other|second|2nd)\\b(?! (?:push|leg|candle|bar|move|high|low|tap|touch|test|drive|wave|bounce|pullback|pop|drop|minute)\\b)|(?<!\\b(?:it|price|trade|after|once|when|took|taken|takes|taking)) (?:made|banked|caught|grabbed|bagged|closed|covered|exited|sold|took|out)\\b[^,.;\\n]*\\d'
/** "Moved to be, stop hit", "trailed it to +5 and got tagged", "moved my stop in profit, stopped": where the stop stood by then, if no target came between. */
const stopStoodAt = (level: string): RegExp => new RegExp(
  `\\b(?:mov(?:ed?|ing)|trail(?:ed|ing)|put|brought|slid|dragged|stop|sl)\\b(?: (?:it|my|the|stop|sl|up|down|was|is|over))* ${level}(?!\\w|\\.\\d)(?:(?!${NOT_BETWEEN})[^\\n])*?\\b${HIT}`, 'i')
const [AT_BREAKEVEN, AT_A_WIN] = [stopStoodAt('(?:to|at) (?:be|b/e|break ?even)'), stopStoodAt(`(?:(?:to|at) \\+${FIGURE}|in(?:to)? (?:the )?(?:profit|green|money))`)]
/** "Forgot to move my stop to be", "shouldve moved it to be": it was not moved. */
const NEVER_MOVED = /\b(?:didnt|did not|dont|never|not|forgot to|shouldve|shoulda|should|couldve|could|wouldve|would|wish|if|almost|without|instead of|gonna|going to|supposed to|wanted to|meant to|tried to|before)(?: (?!and |but |then |so )[^\s,.;]+){0,5} ?$/i
/** What the stop came to, where that is told with it: it says more than that the stop was hit. */
export function stopCameTo(text: string): End | null {
  if (IN_PARTS.test(text)) return null
  const words = text.replace(/['’]/g, '')
  const at = STOPPED_AT.exec(words)
  if (at) return at[1] ? 'win' : 'loss'
  const stood = (found: RegExpExecArray | null): boolean => found !== null && !NEVER_MOVED.test(words.slice(0, found.index))
  if (stood(IN_PROFIT.exec(words))) return 'win'
  if (stood(AT_A_WIN.exec(words))) return 'win'
  if (stood(AT_BREAKEVEN.exec(words))) return 'breakeven'
  // ("Stop in profit, closed at pdh for 22", "... let it run, 22 points": out of it since, and it could not lose.)
  const safe = STOP_IS_SAFE.exec(words)
  return safe && stood(safe) && OUT_SINCE.test(words.slice(safe.index + safe[0].length)) ? 'win' : null
}
/** Part of it came off before: which of the two is its result is not told by a word. */
const IN_PARTS = /\b(?:partials?|(?<!\bmissed (?:the )?(?:first |second |top |bottom |last |back )?)half(?! (?:the |my )?(?:usual |normal )?size\b)|rest|runner|scaled?|trim\w*|tp ?[12])\b/i

/** "14 points" behind the line that tells the trade, and nothing else of how it went: what it made. */
const ONLY_POINTS = new RegExp(`(?:^|[,.;!\\n–—])\\s*(?:and )?${POINTS}(?: (?:out of it|on it|on that|out|and out|total|easy|quick|clean|nice|done|and done|profit|in profit|in (?:the|my) (?:pocket|bank|bag)(?: after [\\w ]{1,24})?|baby|lol))*\\s*(?=$|[,.;!\\n–—])`, 'i')
const ITS_PLAN = /\b(?:stop|sl|risk\w*|target|tp|heat|room|drawdown)\b/i
/** ... unless something ahead of them is of a trade that went wrong, or of one that was not taken. */
const AGAINST = new RegExp(`\\b(?:${[
  '(?<!\\b(?:nothing|anything|not|wasnt) )wrong',
  // ("Went against me first, 14 points" came good.)
  '(?<!\\bnever (?:\\w+ ){0,2})against(?! (?:me |us )?(?:(?:at |for )?(?:a |the )?(?:first|start|bit|little|few|sec|second|min|minute|while|tick|couple)|\\d+|initially|early|but|then|before)\\b)',
  'never (?:moved|worked|got going|went anywhere)',
  '(?<!\\b(?:(?:not|wasnt|isnt|aint)(?: (?:too|that|so|half|a))?) )bad',
  '(?:dumb|stupid)(?! (?:easy|good|clean|nice|simple|fast|quick)\\b)',
  // ("After a loser", "no losses today", "made back the loss": another one.)
  '(?<!\\b(?:after|since|from|following|no|zero|without|despite|back) (?:(?:a|an|the|my|that|those|two|three|\\d|first|last|early|morning|earlier|small|big|quick) ){0,3})los(?:t|s|er|ers|ses|ing)',
  '(?<!\\b(?:didnt|almost|nearly|never) )miss(?:ed)?(?! (?:the |a |my )?(?:first|start|beginning|top|bottom|part|bit|few|last (?:part|leg|push|bit|few|\\d+)|second (?:leg|push|part)|exact|big (?:move|leg|push)|high|low|end)\\b)',
  `didnt(?! (?:(?:even|really|ever) )?(?:${[
    'panic|flinch|blink|sweat|hesitate|freeze|chase|rush|force|overthink|think|fold|let|care|mind|miss|skip|touch|move (?:my|the) (?:stop|sl)|second guess',
    'get (?:stopped|scared|greedy|shaken|nervous|faked|wicked|shook|out|cute|in my (?:own )?(?:head|way))',
    'add|(?:give|go|come|look) (?:(?:it|that|any(?:thing)?|much|a tick|one tick|all|of it) )*(?:back|against)|take (?:(?:any|much|a (?:lot|bit|tick) of|one tick of|even a tick of) )*(?:heat|off)|(?:exit|bail|close|cut|sell|cover)(?: (?:it|out))? (?:too )?(?:early|short|soon)|hold (?:it )?(?:long|longer|all|for the|to|till|until)|expect (?:much|that|it to (?:run|go|work))'
  ].join('|')})\\b)`,
  // ("Too scared to hold it, 14 points", "a little scared": in it, and paid.)
  'too scared(?! to (?:hold|let|stay|keep|sit|trail|take (?:more|size|full|\\d))\\b)|scared (?:me |myself )?out|(?<!\\b(?:not|wasnt|werent|never|never got|didnt get|no longer) )scared to (?:take|click|press|enter|get in|pull|short|long|buy|sell)\\b(?! (?:more|size|full|\\d))',
  '(?<!\\b(?:before|after|during|into|for) (?:(?:my|the|a) )?)meeting',
  '(?<!\\bthrough (?:\\w+ ){0,3})chop\\w*(?! (?:a (?:while|bit|little)|around|at first|for (?:a|like|\\d)))',
  // ("Reversed right off pdh": what it was taken for.)
  'reversed(?! (?:(?:right|straight|hard|perfectly|clean|nicely|exactly) )*(?:off|at|from|there|where|like|as|in my|out of|on cue)\\b)',
  'chas\\w+(?! (?:(?:it|in|the (?:entry|fill)) )*(?:(?:a|just a) (?:little|bit|tad|tick|few)|kinda|slightly|\\d)\\b)',
  '(?<!\\b(?:not|no|wasnt|isnt) (?:a )?)revenge|(?<!\\b(?:not|nothing|wasnt|didnt feel) )forced|mistake|(?<!\\bnot )too late|not in(?! (?:a (?:rush|hurry)|the mood)\\b)|wasnt in(?! (?:a (?:rush|hurry)|the mood)\\b)',
  'couldnt(?! (?:have )?(?:be|been|ask|asked|hold|sit|resist|believe|help|timed|gone)\\b)|without me|watched|hurts?|ouch|painful|ugh|smh',
  'fuck(?! (?:yeah|yea|yes|yep)\\b)|(?<!\\b(?:hot|god) )damn(?! (?:nice|good|clean|easy|perfect|fine|fast|quick|near|right|straight|that was)\\b)'
].join('|')})\\b`, 'i')
function onlyPoints(words: string): boolean {
  const found = ONLY_POINTS.exec(words)
  if (!found || ITS_PLAN.test(words)) return false
  return !AGAINST.test(words.slice(0, found.index))
}
/** "Was +10 and gave it all back": what it stood at before that is not what it came to. Not on another one, nor later that day. */
const GAVE_BACK = /\b(?:(?:gave|ended up giving|(?:had|having|got) to give|(?:watched|let|saw|had) (?:it|that|price) give) (?:it|that|them|all|most|everything)(?: (?:all|of it|of that|right))* ?back|round ?tripped(?: it)?|(?:full|complete|total|whole) round ?trip|(?<=(?:[,.;!\n]|\b(?:and|then|a)) ?)round ?trip(?= *(?:$|[,.;!\n])))\b(?! (?:later|today|after (?:lunch|noon|hours|\d|the (?:open|morning))|in the (?:afternoon|morning|am|pm)|(?:on|in|with) (?:the|my|that|a|an|another) (?!(?:way|pullback|reversal|bounce|retrace)\b)))/i
/** "Let it round trip from +15 to be". */
const ROUND_TRIP_TO_BE = /\bround ?trip(?:ped)?\b[^,.;\n]*\b(?:to|at) (?:be|b\/e|break ?even|entry|my entry|even)\b/i
const NOT_GIVEN = /\b(?:never|not|before|without|usually|always|almost|nearly|if|wouldve|would have|couldve) (?:(?:i|it|we) )?$/i

/** "9:40 long tp +12", "+12 tp", "sl -5": where it got out, and with how much. ("Stop -8, tp +20" is the plan.) */
const TP_WITH = new RegExp(`\\b(?:tp|target)(?: hit)?,? ?\\+${FIGURE}(?= *(?:$|[,.;:!\\n–—]))|\\+${FIGURE},? (?:(?:at|to|full|my|hit|the) )*(?:tp|target)\\b(?= *(?:$|[,.;:!\\n–—]))`, 'i')
const SL_WITH = new RegExp(`\\bsl(?: hit)?,? ?[-−]${FIGURE}(?= *(?:$|[,.;:!\\n–—]))|[-−]${FIGURE},? (?:(?:at|to|full|my|hit|the) )*sl\\b(?= *(?:$|[,.;:!\\n–—]))`, 'i')
/** "Stop 6908, hit", "target 6925, there we go", "sl 6899. ouch", "tp 6916. done": the last level that is named, and that it came. */
const LEVEL_CAME = /\b(stop|sl|target|tp)(?: (?:at|was|is))? \d{4,5}(?:\.\d{1,2})? ?[,.;]? (?:(?:and|it|got|was|did) )*(hit|tagged|reached|there we go|there it (?:is|went)|boom|bang|ez|nailed it|got it|done|ouch|damn|rip|ugh)(?: (?:at |around )?\d{1,2}:\d{2})?(?= *(?:$|[,.;:!\n–—]))/i
function levelCame(words: string): End | null {
  const [, level, how] = LEVEL_CAME.exec(words) ?? []
  if (!level || !how) return null
  const [aim, hurts, came] = [/^t/i.test(level), /^(?:ouch|damn|rip|ugh)$/i.test(how), /^(?:hit|tagged|reached|got it)$/i.test(how)]
  return aim ? (hurts ? null : 'win') : hurts || came ? 'loss' : null
}
function withFigure(words: string): End | null {
  const [tp, sl] = [TP_WITH.test(words), SL_WITH.test(words)]
  if (tp) return /\b(?:stop|sl|risk\w*|looking for|wanted|plan\w*|aim\w*|was)\b/i.test(words) ? null : 'win'
  return sl && !/\b(?:tp|target|risk\w*|plan\w*|was)\b/i.test(words) ? 'loss' : null
}

/** `unclear`: two of them are said, and which one it came to is not told: "+10, then stopped". */
export function everydayEnd(text: string): End | 'unclear' | null {
  if (IN_PARTS.test(text)) return null
  const words = text.replace(/['’]/g, '')
  const back = GAVE_BACK.exec(words)
  if (back && !NOT_GIVEN.test(words.slice(0, back.index))) {
    // ("-8. gave it all back" is of the day: this one lost as the words say.)
    const [before, after] = [everydayEnd(words.slice(0, back.index)), everydayEnd(words.slice(back.index + back[0].length))]
    // (So is "+4", and "gave it all back" on a line of its own behind it.)
    const ofTheDay = /\b(?:all|everything)\b/i.test(back[0]) && /(?:^|[.!\n])\s*(?:(?:and|then|but|so|ended up) )*$/i.test(words.slice(0, back.index))
    return after ?? (before === 'loss' || (before === 'win' && ofTheDay) ? before : 'unclear')
  }
  if (ROUND_TRIP_TO_BE.test(words)) return 'breakeven'
  const stop = stopCameTo(words)
  if (stop) return stop
  const said = ENDS.filter(([end, there]) => there.test(words) || FOR[end].test(words)).map(([end]) => end)
  if (said.length < 2) return said[0] ?? withFigure(words) ?? levelCame(words) ?? (onlyPoints(words) ? 'win' : null)
  return HE_MADE.test(words) && !said.includes('breakeven') && !SURELY_LOST.test(words) ? 'win' : 'unclear'
}
