/**
 * The fib level he names, however he writes it: ".79", "0.79fib", "79%", ".786", "point seven nine",
 * "the 79 off the 5m leg". The app's tags know only OTE, so whoever needs the level itself reads it
 * here, from a question as from the words of a trade.
 *
 *   readFibs(text)   each level he names, where, and the chart it is on ("0.79" on "5m")
 *   fibOf(text)      the one level it is about; null for none, or for two
 *
 * A bare number (79, 705, 62) is a level only between "the", "off" or "at" and what a level does ("fib",
 * "held", "of that leg", "on the 5m") or the end of what he says. It is never one before a unit, money or
 * a trade ("the 705 short" is a time), and a percent never is beside "win". A level he says was not
 * there ("never got to the .79") is not read.
 */
export type FibLevel = '0.79' | '0.705' | '0.62'
export interface FibHit {
  level: FibLevel
  from: number
  to: number
  /** "5m": the chart it is on, when he says so in the same breath. */
  tf: string | null
}

const LEVELS: ReadonlyArray<[FibLevel, string]> = [
  ['0.79', String.raw`0?\.79|0?\.786|79\s?%|79\s?percent|78\.6\s?%?|(?:zero\s+)?point\s+(?:seven\s+(?:nine|eight\s+six)|seventy\s*-?\s*(?:nine|eight\s+six)|79|786)`],
  ['0.705', String.raw`0?\.705|70\.5\s?%|(?:zero\s+)?point\s+(?:seven\s+(?:oh|o|zero)\s+five|705)`],
  ['0.62', String.raw`0?\.62|0?\.618|61\.8\s?%?|62\s?%|(?:zero\s+)?point\s+(?:six\s+(?:two|one\s+eight)|sixty\s*-?\s*two|62|618)`]
]
const BARE: ReadonlyArray<[FibLevel, string]> = [
  ['0.79', String.raw`79|786|78\.6|seventy\s*-?\s*nine`],
  ['0.705', String.raw`705|70\.5`],
  ['0.62', String.raw`62|618|61\.8|sixty\s*-?\s*two`]
]
/** Points, money, a while: a number before one of these is no level. */
const MEASURED = 'pts?|points?|ticks?|handles?|r|k|x|usd|dollars?|bucks|cents|mins?|minutes?|hours?'
const UNIT = String.raw`(?!\s*(?:${MEASURED})\b)`
/** A whole number can count things too: "79 trades", never ".79 trades". */
const COUNTED = String.raw`(?!\s*(?:${MEASURED}|contracts?|micros?|minis?|lots?|trades?|days?|weeks?|times)\b)`
/** Never inside a number, a clock or a price: "7216.79", "$.79", "+0.79". */
const NOT_IN_A_NUMBER = String.raw`(?<![\d$:,+−–-]|\d\.)`
/** "79% win rate", "62% of my longs": what he won. Only a percent can be that. */
const NOT_WON = String.raw`(?!(?<=%|percent)\s*(?:win\b|win\s?rate|wr\b|winrate|winners?\b|hit\s?rate|green|red|this\b|last\b|of\s+(?:my|all|them|those)\b|of\s+the\s+(?:time|trades?|longs?|shorts?|days?)\b))`
const PLAIN = LEVELS.map(([level, how]) => [level, new RegExp(String.raw`${NOT_IN_A_NUMBER}(?<![\w.])(?:${how})(?:'?s|fib)?(?![\d:]|\.\d|\w)${UNIT}${NOT_WON}`, 'g')] as const)
const OPENS = String.raw`(?<=\b(?:the|off|at|a|my|that|this|above|over|below|under|to|into|from|near|by)\s)`
/** What stands after a level and after no other number. */
const CLOSES = String.raw`(?=\s*(?:fibs?\b|levels?\b|ote\b|retrace\w*|held\b|holds\b|hold\b|holding\b|tap(?:s|ped)?\b|got\s+(?:tapped|hit|tagged)|was\s+(?:tapped|hit|tagged)|failed\b|broke\b|of\b(?!\s+(?:my|them|those|all)\b)|on\s+(?:the|a|my)\s+(?:\d{1,2}|one|five|fifteen|four|hourly|daily)\b|off\s+(?:the|that)\b|again\b|how\b|what\b|when\b|did\b|does\b|do\b|is\b|then\b|but\b|and\b|or\b|for\s+(?:me|a\s+(?:long|short))\b|(?:my|the|a)\s+(?:best|worst|strongest|weakest|favorite|main|better|good|bad|edge)\b|any\s+good\b|as\b|work|[.,;:?!)]|$))`
/** "The 79s", "only 79s", "my 705s": more than one of them is no time and no count, wherever it stands. */
const MANY = BARE.map(([level, how]) => [level, new RegExp(String.raw`${NOT_IN_A_NUMBER}(?<![\w.])(?:${how})s(?![\w:])`, 'g')] as const)
const NUMBERS = BARE.map(([level, how]) => [level, new RegExp(String.raw`${NOT_IN_A_NUMBER}${OPENS}(?:${how})s?(?![\d:%]|\.\d|\w)${COUNTED}${CLOSES}`, 'g')] as const)

/** "at 705", "since 62": a time or a count, unless a level's word follows. */
const LEVEL_WORD = /^\s*(?:fib|level|ote|retrace|of\b|held|tap|on\s+(?:the|a|my)\s)/
const UP_OR_DOWN = /(?:\b(?:up|down|made|make|lost|won|win|gained|banked|plus|minus|paid|cost)\s+(?:like\s+|about\s+|only\s+)?(?:the\s+)?|[+−$])$/
/** It was not reached, or is not there: "never got to the .79", "no .79 on this one". */
const NOT_THERE = /\b(?:never\s+(?:got|came|tapped|reached|hit|made\s+it)|(?:didn'?t|did\s+not|doesn'?t|wouldn'?t)\s+(?:even\s+)?(?:get|come|tap|reach|hit|make\s+it|touch|tag)|almost|nearly|just\s+missed|short\s+of|no|without(?:\s+an?)?|not\s+(?:an?|the)|missed)(?:\s+(?:back|to|at|it|into|up|down|quite|tagged|tapped|hit|touched|reached|got|the|a|my|of)){0,4}\s*$/

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, five: 5, fifteen: 15, thirty: 30, four: 4 }
const NUMBER = String.raw`(\d{1,2}|${Object.keys(WORDS).join('|')})`
const MINUTES = 'm|min|mins|minute|minutes'
const HOURS = 'h|hr|hrs|hour|hours'
/** The chart named after the level: "on the 5m", "of the 15 min leg", "on the 5". */
const AFTER = new RegExp(String.raw`^(?:\s+(?:fibs?|levels?|ote|setups?|longs?|shorts?|taps?|retrace\w*|again|one|ones|entry|entries)){0,2}\s*(?:(?:on|of|off|from|in)\s+)?(?:(?:the|a|an|my|that)\s+)?(?:${NUMBER}[\s-]?(${MINUTES}|${HOURS})\b|(?<=\b(?:on|of|off)\s+(?:the|a|my)\s+)${NUMBER}\b(?!\s*[:.]\d)|(hourly|daily)\b)`)
/** The chart named before it: "5m .79", "the 4h closed back over the .79". */
const BEFORE = new RegExp(String.raw`(?:${NUMBER}[\s-]?(${MINUTES}|${HOURS})|(hourly|daily))(?:\s+(?:chart|candle|bar))?(?:\s+(?:closed?|closes|closing|broke|got|went|tapped|held|came|sitting|back|right|just|is|was|and|over|above|below|under|through|into|at|to|off|the|a|my|that)){0,6}\s*$`)

function chart(number: string | undefined, unit: string | undefined, word?: string): string | null {
  if (word) return word === 'daily' ? 'D' : '1h'
  if (!number) return null
  const n = WORDS[number] ?? Number(number)
  if (!unit) return [1, 2, 3, 5, 15, 30].includes(n) ? `${n}m` : null
  if (new RegExp(`^(?:${HOURS})$`).test(unit)) return n >= 1 && n <= 12 ? `${n}h` : null
  return n === 60 ? '1h' : n >= 1 && n <= 45 ? `${n}m` : null
}

export function readFibs(text: string): FibHit[] {
  const words = text.toLowerCase().replace(/’/g, "'")
  const found: FibHit[] = []
  const add = (level: FibLevel, from: number, to: number): void => {
    if (found.some((hit) => from < hit.to && hit.from < to)) return
    const start = Math.max(words.lastIndexOf('\n', from), ...['.', '?', '!', ';', ','].map((mark) => (words.lastIndexOf(`${mark} `, from - 1) < from ? words.lastIndexOf(`${mark} `, from - 1) : -1)))
    const before = words.slice(start + 1, from)
    const rest = words.slice(to)
    const stop = /[,;?!\n]|\.(?!\d)/.exec(rest)?.index ?? rest.length
    const after = rest.slice(0, stop)
    if (UP_OR_DOWN.test(before) || NOT_THERE.test(before)) return
    const on = AFTER.exec(after)
    const of = BEFORE.exec(before)
    found.push({ level, from, to, tf: (on && (chart(on[1], on[2], on[4]) ?? chart(on[3], undefined))) || (of && chart(of[1], of[2], of[3])) || null })
  }
  for (const [level, how] of PLAIN) for (const match of words.matchAll(how)) add(level, match.index, match.index + match[0].length)
  for (const [level, how] of MANY) for (const match of words.matchAll(how)) add(level, match.index, match.index + match[0].length)
  for (const [level, how] of NUMBERS) {
    for (const match of words.matchAll(how)) {
      const to = match.index + match[0].length
      // "At 705", "from 62": a clock or a count on its own; a level only with a level's word after it.
      if (/(?:^|\s)(?:at|from|by|near)\s$/.test(words.slice(0, match.index)) && !LEVEL_WORD.test(words.slice(to))) continue
      add(level, match.index, to)
    }
  }
  return found.sort((a, b) => a.from - b.from)
}

/** The one level his words are about; null for none, or for more than one. */
export function fibOf(text: string): FibHit | null {
  const hits = readFibs(text)
  return hits.length && hits.every((hit) => hit.level === hits[0]!.level) ? (hits.find((hit) => hit.tf) ?? hits[0]!) : null
}
