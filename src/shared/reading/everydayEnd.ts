/**
 * How a trade he took ended, where a word or a figure says it as a clause of its own: "long at 9:05, stopped",
 * "9:05 long +15", "short, be". Inside other words they say something else ("a red candle", "+20 was the target"),
 * so nothing is read there.
 */
type End = 'win' | 'loss' | 'breakeven'

/** Its sign right before it, as a dash parts one time or price from the next: "9:05 - 9:20", "long - 6910". */
const FIGURE = '(?:\\$\\d{1,5}|\\d{1,3}(?:\\.\\d{1,2})?(?![\\d:])(?: ?(?:pts?|points?|ticks?|handles?|r))?)'
const WORDS: Record<End, string> = {
  win: `\\+${FIGURE}|\\d(?:\\.\\d)?r|green|tp|held (?:it )?(?:to|till|until) (?:the |my )?(?:target|tp)`,
  // ("It failed", "it stopped": the move did. "Then i stopped": he was done.)
  loss: `[-−]${FIGURE}|red|(?<!\\b(?:it|i) )(?:stopped|failed)|chopped me up|got chopped(?: up)?|ran me over|got run over`,
  breakeven: 'be|be stop'
}
const of = (words: string): RegExp =>
  new RegExp(`(?:^|[,.;:!\\n–—]|\\b(?:and|then|but|longs?|shorts?|\\d{1,2}:\\d{2}(?: ?[ap]m)?)(?=\\s))\\s*(?:(?:i|it|got|was|went|ended|just|full|then|and|out) )*(?:${words})(?: (?:on|out of|with) (?:it|that|this))?\\s*(?=$|[,.;:!\\n–—]|\\b(?:and|then|but)\\b)`, 'i')
const ENDS = (Object.keys(WORDS) as End[]).map((end) => [end, of(WORDS[end])] as const)
/** Part of it came off before: which of the two is its result is not told by a word. */
const IN_PARTS = /\b(?:partials?|half|rest|runner|scaled?|trim\w*|tp ?[12])\b/i

/** `unclear`: two of them are said, and which one it came to is not told: "was red then green". */
export function everydayEnd(text: string): End | 'unclear' | null {
  if (IN_PARTS.test(text)) return null
  const words = text.replace(/[’']/g, '')
  const said = ENDS.filter(([, there]) => there.test(words))
  return said.length > 1 ? 'unclear' : (said[0]?.[0] ?? null)
}
