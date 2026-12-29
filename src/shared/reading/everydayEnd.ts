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
const MADE = `(?:made|banked|caught|grabbed|bagged) (?:(?:a|an|like|about|around|another|quick|easy|nice|solid|only|just) )*${FIGURE}|(?:got|took) ${POINTS}`
/** "Closed it early at +5", "out at -8", "covered up 6". */
const outAt = (sign: string): string =>
  `(?:(?:closed|exited|covered|cut|sold|bailed|out)(?: (?:it|them|that|half|(?:the|my) trade))? )?(?:(?:way |far |much |a (?:bit|little) )?(?:too )?(?:early|soon) )?(?:(?:at|for|with) ${sign === '+' ? '\\+' : '[-−]'}|(?<=\\b(?:closed|exited|covered|cut|sold|bailed|out)(?: (?:it|them|that|(?:the|my) trade))? )${sign === '+' ? 'up' : 'down'} )${FIGURE}`
/** "Was green but ...", "went red, then ...": how it stood on the way. */
const AT_LAST = '(?!,? (?:but|then)\\b)'
const WORDS: Record<End, string> = {
  win: `\\+${FIGURE}|${outAt('+')}|\\d(?:\\.\\d)?r|green${AT_LAST}|tp|held (?:it )?(?:to|till|until) (?:the |my )?(?:target|tp)|${MADE}|for ${POINTS}`,
  // ("It failed", "it stopped": the move did. "Then i stopped": he was done.)
  loss: `[-−]${FIGURE}|${outAt('-')}|lost (?:(?:a|an|like|about|around|another|quick|only|just) )*${FIGURE}|red${AT_LAST}|(?<!\\b(?:it|i) )(?:stopped|failed)|chopped me up|got chopped(?: up)?|ran me over|got run over`,
  breakeven: '(?:be|b/e|break ?even)(?: stop(?: (?:was|got))?(?: (?:hit|tagged|taken|triggered))?)?'
}
const of = (words: string): RegExp =>
  new RegExp(`(?:^|[,.;:!\\n–—]|\\b(?:and|then|but|longs?|shorts?|\\d{1,2}:\\d{2}(?: ?[ap]m)?)(?=\\s))\\s*(?:(?:i|it|got|was|went|ended|just|full|then|and|out) )*(?:${words})(?: (?:on|out of|with) (?:it|that|this))?(?: (?:tho|though|again|anyway|lol|unfortunately|sadly))*\\s*(?=$|[,.;:!\\n–—]|\\b(?:and|then|but)\\b)`, 'i')
const ENDS = (Object.keys(WORDS) as End[]).map((end) => [end, of(WORDS[end])] as const)
const HE_MADE = of(MADE)
/** "Took the 10:20 one for +9", "got the second one for 12 points". */
const FOR_IT = (figure: string): RegExp => new RegExp(`\\b(?:one|it|that|trade|them) for (?:${figure})\\s*(?=$|[,.;:!\\n–—]|\\b(?:and|then|but)\\b)`, 'i')
const FOR = { win: FOR_IT(`\\+${FIGURE}|${POINTS}`), loss: FOR_IT(`[-−]${FIGURE}`), breakeven: FOR_IT('be|breakeven') } as const
/** A loss in anything but a bare "stopped", which may be no more than being done. */
const SURELY_LOST = new RegExp(`${of(WORDS.loss.replace('stopped|', '')).source}|\\b(?:got|was|getting|been|me) (?:\\w+ )?stopped\\b|\\bstopped (?:me|out)\\b`, 'i')
const HIT = '(?:stopped(?! (?:for (?:the|today)|trading|there|looking|watching|caring|taking|after)\\b)|(?:stop|sl) (?:was |got )?(?:hit|tagged|taken|triggered)|(?:got |was )?(?:tagged|taken|wicked|knocked) out|took me out|hit my stop|got (?:hit|tagged))\\b'
/** "Trailed the stop, stop hit +6", "stopped at -4": what the stop came to. ("Stop -8, target +20" is no more than the plan.) */
const STOPPED_AT = new RegExp(`\\b(?:stopped(?: (?:out|me out))?|(?:stop|sl) (?:was |got )?(?:hit|tagged|taken|triggered)(?: out)?)(?: in (?:the )?(?:profit|green|money))?(?: (?:at|for|in))?,? (?:(\\+)|([-−]))${FIGURE}`, 'i')
const IN_PROFIT = /\bstop(?:ped)?(?: (?:was|got))?(?: (?:hit|out|tagged))* in (?:the )?(?:profit|green|money)\b/i
/** "Moved to be, stop hit", "trailed it to +5 and got tagged": where the stop stood by then, if no target came between. */
const stopStoodAt = (level: string): RegExp => new RegExp(
  `\\b(?:mov(?:ed?|ing)|trail(?:ed|ing)|put|brought|slid|dragged|stop|sl)\\b(?: (?:it|my|the|stop|sl|up|down|was|is|over))* (?:to|at) ${level}(?!\\w|\\.\\d)(?:(?! ?[-+−]\\d| (?:target|tp|win|winner|won|paid)\\b)[^\\n])*?\\b${HIT}`, 'i')
const [AT_BREAKEVEN, AT_A_WIN] = [stopStoodAt('(?:be|b/e|break ?even)'), stopStoodAt(`\\+${FIGURE}`)]
/** "Forgot to move my stop to be", "shouldve moved it to be": it was not moved. */
const NEVER_MOVED = /\b(?:didnt|did not|dont|never|not|forgot to|shouldve|shoulda|should|couldve|could|wouldve|would|wish|if|almost|without|instead of|gonna|going to|supposed to|wanted to|meant to|tried to|before)(?: (?!and |but |then |so )[^\s,.;]+){0,5} ?$/i
/** What the stop came to, where that is told with it: it says more than that the stop was hit. */
export function stopCameTo(text: string): End | null {
  if (IN_PARTS.test(text)) return null
  const words = text.replace(/['’]/g, '')
  const at = STOPPED_AT.exec(words)
  if (at) return at[1] ? 'win' : 'loss'
  if (IN_PROFIT.test(words)) return 'win'
  const stood = (found: RegExpExecArray | null): boolean => found !== null && !NEVER_MOVED.test(words.slice(0, found.index))
  return stood(AT_A_WIN.exec(words)) ? 'win' : stood(AT_BREAKEVEN.exec(words)) ? 'breakeven' : null
}
/** Part of it came off before: which of the two is its result is not told by a word. */
const IN_PARTS = /\b(?:partials?|half|rest|runner|scaled?|trim\w*|tp ?[12])\b/i

/** "14 points" behind the line that tells the trade, and nothing else of how it went: what it made. */
const ONLY_POINTS = new RegExp(`[,.;!\\n–—]\\s*(?:and )?${POINTS}(?: (?:out of it|on it|on that|out|and out|total|easy|quick|clean|nice|done|and done|profit|in profit|baby|lol))*\\s*(?=$|[,.;!\\n–—])`, 'i')
const ITS_PLAN = /\b(?:stop|sl|risk\w*|target|tp|heat|room|drawdown)\b/i
/** "Was +10 and gave it all back": what it stood at before that is not what it came to. */
const GAVE_BACK = /\bg[ai]ve (?:it|that|them|all|most|everything)(?: (?:all|of it|of that|right))* ?back\b|\bround ?tripp?(?:ed)?(?: it)?\b/i

/** `unclear`: two of them are said, and which one it came to is not told: "+10, then stopped". */
export function everydayEnd(text: string): End | 'unclear' | null {
  if (IN_PARTS.test(text)) return null
  const words = text.replace(/['’]/g, '')
  const back = GAVE_BACK.exec(words)
  if (back) return everydayEnd(words.slice(back.index + back[0].length)) ?? 'unclear'
  const stop = stopCameTo(words)
  if (stop) return stop
  const said = ENDS.filter(([end, there]) => there.test(words) || FOR[end].test(words)).map(([end]) => end)
  if (said.length < 2) return said[0] ?? (ONLY_POINTS.test(words) && !ITS_PLAN.test(words) ? 'win' : null)
  return HE_MADE.test(words) && !said.includes('breakeven') && !SURELY_LOST.test(words) ? 'win' : 'unclear'
}
