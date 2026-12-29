/**
 * What he types to Q without "log" in front: "short mes 7104, pdh swept, out at 7096", "didn't take the
 * 9:24 long, got scared". Told, not asked, so it is kept like the same words in the day's box, and the same
 * reader says what they tell (shared/trades/dayreader): a trade he took, a setup he let go, or more of a
 * trade the day has. Everything else stays what it was: a question, a plan, a read of the market, another
 * man's trade.
 *
 * It has to be plain. A trade he did not take is worse than a line Q did not keep, so a name ("mes short
 * ifvg", "my 10:17 long"), a level he waits for or a side alone makes none: his own taking said as done,
 * with a price, a market, a time or how it went.
 */
import { byResult } from '@shared/reading/byResult'
import type { Speller } from '@shared/spelling'
import { entriesIn, otherBook } from '@shared/trades/book'
import { dayContextFor, dayTradesFor, readDay, type DayContext, type DayTrade, type WordTrade } from '@shared/trades/dayreader'
import { tokenize } from '@shared/trades/dayreader/scan'
import { dayOfTold, tradingDayAt } from '@shared/trades/time'
import type { Book, DayKey, Entry, JournalConfig } from '@shared/trades/types'
import { readDays } from '../ask/when'
import { calendarSaid } from '../namedCalendar'
import { cleanSpeech } from '../research/decisions'

/** `asked`: what he asks behind it, in a sentence of its own. */
export type Telling =
  /** What the day does not have yet, each with his words of it. */
  | { kind: 'new'; pieces: Array<{ text: string; missed: boolean }>; asked: string }
  /** More of a trade the day has. */
  | { kind: 'more'; id: string; asked: string }

const plain = (text: string): string => text.toLowerCase().replace(/[’`]/g, "'")
/** "Yo", "alright", "so", "ok q": what he says before he says it. */
export const LEAD = /^(?:(?:yo+|alright|aight|so|ok(?:ay)?|well|um+|uh+|hey|and|but|damn|bruh?|dude|man|lol|pls|please|q)\b[\s,.!:]*)+/i
const OPENS = /^(?:what|whats|what's|how|hows|how's|why|whys|when|whens|where|wheres|which|who|whose|show|give|tell|list|compare|explain|find|count|check|pull|remind|open|read|teach|define|review|last time|did|do|does|can|could|would|should|will|have i|has|is|isn't|are|am i|any|anything|(?:was|were) (?:i|my|it|that|the|this|there|those|we))\b/
const ASKS = /\?|\b(?:how (?:do|did|does|is|are|was|were|am|much|many|often|long|come|would|have|has|usually)|hows|how's|did (?:i|it|my|we|that|they|the)|do i|does (?:it|that|my)|should i|can i|could i|would i|will i|have i|am i|is it|was it|what (?:happens?|happened|was|is|did|do|does|if|about|are|time|day|kind)|whats|what's|which (?:one|ones)|why (?:did|do|does|is|was|am)|tell me|show me|remind me|wondering|vs|versus|compared)\b/
/** What he wants done to one that is there. */
const ACTS = /^(?:(?:can|could) (?:you|u) )?(?:delete|remove|change|edit|move|rename|fix|make|set|undo|scratch|cancel|forget|ignore|remember|take (?:out|off|away|back)|get rid|put|add|import|export|start|turn|save|note)\b/
const NOT_LIVE = /\b(?:replay|sim|paper|backtest(?:ed|ing)?|practi[cs]e|demo|hypothetical(?:ly)?|imaginary|not my trade)\b/
/** Ahead of him, wished for or never filled: no taking, whatever numbers stand with it. */
const AHEAD =
  /\b(?:tomorrow|tmrw?|tmw|if (?:we|it|price|this|that|they|pdh|pdl|es|mes|nq|mnq|i)|looking (?:for|to|at)|waiting (?:for|on)|want(?:ed|ing)?|wanna|gonna|going to|about to|planning|plan (?:is|to|was)|thinking (?:of|about|id|i'd|i)|might|maybe|could|would(?:'ve|ve)?|i'd|i'll|(?:id|ill) (?:short|long|buy|sell|take|wait|rather|be)|say i|need(?:s)?|eyes on|watching|hoping|marked|never (?:got|came|hit|filled|saw|tapped|touched)|limit|alert|next (?:week|time)|only (?:if|when)|unless|until|on my (?:chart|list))\b/
const SIDE = '(?:longs?|shorts?|buys?|sells?)'
const MARKET = '(?:m?es|m?nq)'
/** His own taking or his way out, said as done. */
const DONE = new RegExp(
  `\\b(?:(?:i |just |i just )?(?:shorted|longed|bought|sold|faded|entered)|(?:took|taken|caught|copied|grabbed|hit) (?:a|an|the|my|that|this|one|another|some|\\d+)\\b[^.?!\\n]{0,40}\\b${SIDE}|(?:got|went|was|am|i'm|im|in|now|still) (?:in )?(?:(?:a|an|the|that|this|on a|on the) )?(?:\\d+ )?(?:${MARKET} )?${SIDE}|got (?:in|filled|stopped|out|tagged|tapped)|stopped|(?:out|off|cover|closed|covered|exited|cut|cashed|bailed|sold)(?: (?:it|half|all|of (?:it|both|all|them|that|the rest)))?(?: at| @| around| near)? [\\d.,]+|(?:tp|target|sl|stop)(?: got| was)? hit|hit (?:my |the |full )?(?:tp|target|stop|sl)|full tp|scratched|(?:out|closed|exited) (?:at |for )?(?:be|b\\/e|breakeven|even|entry)|(?:won|lost|made|banked|gave back|up|down) (?:\\$? ?\\d|like|about))\\b`
)
/** "short 7104", "mes long from 7102", "942 long 2 mes 7102", "7104 short": he is in it, and writes no more than that. */
const LEVEL = '\\d{4,5}(?:\\.\\d+)?'
const TERSE = new RegExp(
  `(?:^|[.:;!\\n] ?)(?:(?:in|now|im in|i'm in|just|got|ok|one|\\d{3,4}|\\d{1,2}:\\d\\d) )?(?:${MARKET} )?(?:\\d{1,2} (?:${MARKET} )?)?(?:${SIDE}(?: \\d{1,2})?(?: ${MARKET})?(?:,? (?:at|from|off|@|in|in at|here at|again))? ?@? ?${LEVEL}|${LEVEL} ${SIDE})\\b`
)
/** A plan, whatever he says he leaves alone in it. */
const RULE = /\b(?:if (?:we|it|price|this|that|they|there|pdh|pdl|es|mes|nq|mnq)|only (?:if|when)|unless|otherwise|goal|nothing (?:before|til|till|until))\b/

/** Said as done, so whatever he plans beside it, that one is gone. */
const LET_GO = /\b(?:missed|skipped|passed on|didn'?t take|did not take|never took|sat out)\b/

/** "The short i passed on at 10:05": the name of one, and nothing told of it. */
const NAMED = new RegExp(`^(?:the|that|this|those|these|my|any|every|all|both)\\b[^.!,;]{0,40}\\bi (?:passed on|skipped|missed|sat out|let go|took|didn'?t (?:take|click))(?: (?:at|on|from|this|last|today|yesterday|morning|week|\\d\\S*|\\w+day))*[.! ]*$`)
/** What is said of a trade, beside its name. */
const SAID = /\b(?:was|were|wasn'?t|is|felt|should|shouldn'?t|did|didn'?t|got|ran|paid|worked|hit|held|moved|sucked|chased|rushed|because|bc|cuz|cause|too)\b/
/** Where he got in and where he got out. */
const IN_AND_OUT = /\b(\d{4,5}(?:\.\d+)?)\b[^\d]*\b(?:out|sold|covered|closed|exited)\b[^\d]*(\d{4,5}(?:\.\d+)?)\b/
/** He names what he let go as a trade, a setup or a move, and says no side: "missed trade was the sweep of pdl", "that setup i skipped ran 40". */
const LET_ONE_GO = /\b(?:missed|skipped|passed on|sat out|let go|didn'?t take|never took)\b[^.!?\n]{0,30}\b(?:trade|setup|move|reversal|play|entry|one)\b|\b(?:trade|setup|move|reversal|play|entry|one)\b[^.!?\n]{0,40}\bi (?:\w+ )?(?:missed|skipped|passed on|sat out|let go|didn'?t take|never took)\b/
/** What he asks beside it, in sentences of their own: "short mes 6181 out 6174. how am i doing today?" */
function parted(text: string): { told: string; asked: string } {
  const sentences = text.match(/[^?!\n]*?(?:[?!]+|\n|\.(?=\s)|$)\s*/g)?.filter((part) => part.trim()) ?? []
  const asks = (part: string): boolean => /\?/.test(part)
  return { told: sentences.filter((part) => !asks(part)).join('').trim(), asked: sentences.filter(asks).join('').trim() }
}

/** What he tells, and null when he asks, plans or speaks of something else. `given`: the day's trades as the journal has them. */
export function tellsTrade(text: string, given: readonly DayTrade[], context: DayContext): Telling | null {
  const { told: line, asked } = parted(cleanSpeech(text).replace(LEAD, ''))
  // As the reader has them: a slip read right ("shrt", "stoped"), a price as he typed it.
  const toks = tokenize(line, context.speller)
  const words = plain(toks.map((tok) => (/\d/.test(tok.raw) ? tok.raw : tok.w)).join(' ').replace(/ ([.,;:!)])/g, '$1'))
  if (!words || OPENS.test(words) || ASKS.test(words) || ACTS.test(words) || NOT_LIVE.test(words) || NAMED.test(words)) return null
  const { made, passed, pieces } = readDay(line, given, context)
  /** The sides he says he lost, won or was stopped on: he was in those, with no price and whatever he wishes beside it. */
  const ends = byResult(toks).filter((one) => one.outcome !== null || /\bstopped\b/.test(words)).map((one) => one.direction)
  const done = DONE.test(words)
  const ahead = AHEAD.test(words)
  const taken = (trade: WordTrade): boolean => {
    if (trade.group) return false
    const ended = trade.exit !== null || trade.outcome !== null || trade.r !== null
    if (trade.direction === null) return done && !ahead && trade.entry !== null && ended
    if (ends.includes(trade.direction)) return true
    const priced = trade.entry !== null || trade.exit !== null
    if (!done) return priced && !ahead && TERSE.test(words)
    if (ahead) return priced && ended
    return priced || ended || trade.entryMin !== null || trade.contracts !== null || trade.market?.from === 'words'
  }
  // One that is none here, and none of them is sure.
  if (!made.every(taken)) return null
  // With no side it has to be his own choice, or called a trade he missed: a level the market never reached is one he did not have to let go.
  const planned = (index: number): boolean => RULE.test(plain(pieces.find(({ to }) => to.type === 'passed' && to.index === index)?.text ?? words)) && !LET_GO.test(words)
  const letGo = passed.filter((pass) => !planned(pass.index) && (pass.side !== null || LET_ONE_GO.test(words) || ((pass.price !== null || pass.minute !== null) && !['noFill', 'neverCame', 'away'].includes(pass.why)))).map((pass) => pass.index)
  const told = pieces.flatMap(({ text, to }) => (to.type === 'new' ? [{ text, missed: false }] : to.type === 'passed' && letGo.includes(to.index) ? [{ text, missed: true }] : []))
  if (told.length > 0) return { kind: 'new', pieces: told, asked }
  // "That long i missed ran 60", and the day has it: more of that one.
  const again = new Set(pieces.flatMap(({ to }) => (to.type === 'trade' && given.some((trade) => trade.missed && trade.id === to.id) ? [to.id] : [])))
  if (again.size === 1 && made.length === 0 && pieces.every(({ to }) => to.type !== 'trade' || again.has(to.id))) return { kind: 'more', id: [...again][0]!, asked }
  const on = pieces.flatMap(({ to, sure, why }) => (to.type === 'trade' ? [{ id: to.id, sure: sure && why.some((one) => one === 'time' || one === 'price' || one === 'ordinal') }] : []))
  if (new Set(on.map((piece) => piece.id)).size !== 1 || !on.some((piece) => piece.sure)) return null
  // "Shorted 6870" at the price his long got out: a price alone never puts a short on a long of his.
  const file = given.find((trade) => trade.id === on[0]!.id)
  const his = file?.direction
  const said = [/\bshort(?:ed)?\b/.test(words) && 'short', /\blong(?:ed)?\b/.test(words) && 'long'].filter(Boolean)
  const byPrice = !pieces.some(({ why }) => why.includes('time') || why.includes('ordinal'))
  if (byPrice && his && said.length === 1 && said[0] !== his) return null
  // "Long 6870 out 6875" beside one that got in at 6875: neither end is that trade's.
  const both = IN_AND_OUT.exec(words)
  const off = (typed: string, price: number | null): boolean => price !== null && Math.abs(Number(typed) * 100 - price) > price * 0.0003
  if (byPrice && file && both && off(both[1]!, file.entry) && off(both[2]!, file.exit)) return null
  return done || SAID.test(words) ? { kind: 'more', id: on[0]!.id, asked } : null
}

export interface ToTrades {
  /** His words without what he says to Q first ("yo q"), and without the day, which is the page they go to. */
  words: string
  day: DayKey
  book: Book
  asked: string
}

/**
 * What of a message goes to Trades, and nothing when it asks. The calendar is the one his words name, else the
 * one showing; the other one only when it has the trade he speaks of. "Yesterday", "on monday": that day's page.
 */
export function toTrades(text: string, entries: readonly Entry[], config: JournalConfig, showing: Book, now: number, speller: Speller | null): ToTrades | null {
  const today = tradingDayAt(now, config.profile.timeZone)
  let words = cleanSpeech(text).replace(LEAD, '').trim()
  const past = readDays(words.toLowerCase(), now).filter((days) => days.from === days.to && days.from < today)
  if (past.length > 1) return null
  if (past[0]) words = (words.slice(0, past[0].at) + words.slice(past[0].end)).replace(/\s+([.,;!?])/g, '$1').replace(/^[\s,.;:]+/, '').replace(/ {2,}/g, ' ').trim()
  // No day named: the time he got in, or let one go, says whether it is still the day behind him.
  const { made, passed } = past[0] ? { made: [], passed: [] } : readDay(words, [], dayContextFor(today, [], config, { speller }))
  const minutes = [...made.map((trade) => trade.entryMin), ...passed.map((pass) => pass.minute)].filter((minute) => minute !== null)
  const day = past[0]?.from ?? (minutes.length > 0 ? dayOfTold(now, Math.min(...minutes), config.profile.timeZone) : today)
  const inBook = (book: Book): Telling | null => {
    const own = entriesIn(entries, book)
    return tellsTrade(words, dayTradesFor(own, day, config), dayContextFor(day, own, config, { speller }))
  }
  const named = calendarSaid(words)
  const here = inBook(named ?? showing)
  if (!here) return null
  const there = named === null && here.kind === 'new' && inBook(otherBook(showing))?.kind === 'more'
  return { words: here.asked ? words.replace(here.asked, '').trim() || words : words, day, book: there ? otherBook(showing) : (named ?? showing), asked: here.asked }
}

/** "No trades today", "tomorrow": told to log it, and there is none in it. */
export function noTradeIn(text: string, speller: Speller | null, config: JournalConfig, now: number): boolean {
  const words = plain(cleanSpeech(text)).replace(LEAD, '')
  if (!/\b(?:tomorrow|tmrw?|tmw)\b|^(?:(?:i|we) )?(?:(?:had|took|made|have) )?(?:no|zero|0|not (?:a|one)(?: single)?) trades?\b(?! (?:on|at|in|for|from) (?:the|that|this|my|an?|\d))|\b(?:didn'?t|did not) trade\b/.test(words)) return false
  const { made, passed } = readDay(text, [], dayContextFor(tradingDayAt(now, config.profile.timeZone), [], config, { speller }))
  return made.length + passed.length === 0
}
