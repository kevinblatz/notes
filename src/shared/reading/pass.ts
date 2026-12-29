/**
 * The setups he saw and did not take, read out of his words. Both boxes ask here, so they cannot
 * read a setup let go apart: the entry reader (trades/reader/read.ts) keeps its words out of the
 * trade, and the day reader (trades/dayreader/read.ts) keeps it as an entry of its own.
 *
 * A cue ("froze on", "was a skip", "never filled") makes none by itself. It is a setup let go only
 * when all of this holds:
 *   named    a side, a level, a confluence or a setup is told in its sentence, or the one before
 *   not his  nothing of a trade he took is told in that setup: no fill, no way out, no result
 *   not managing  the cue is not about the trade he is in ("too nervous to bank it")
 *   not after all  he does not go on to take it ("... then took it", "until 7322")
 * and it is his, of today, said as a fact: not a friend's, a question, a replay or last Tuesday's.
 * When one fails the words stay what they are without this file: a state of mind on his trade.
 *
 * Worked out from the words each time and never stored. What is written later in the same words
 * can only add to a pass (that it ran, that he took it after all), and nothing outside them is read.
 * The looser cues (`quiet`: "froze", "stood aside") count only where nothing up to the end of their
 * paragraph is a trade; "no trades today" is of the whole of his words.
 */
import { byWord } from '../byWord'
import { editDistance } from '../dictionary'
import { readMarket } from '../marketRead'
import type { InstrumentKey } from '../risk'
import type { Speller } from '../spelling'
import { allFacts, hisTaking, letGoIn, levelOf, tokenize, tookNoTrade, type Tok } from '../trades/dayreader/scan'
import { besideOnly, otherScale } from './beside'
import * as LX from '../trades/reader/lexicon'
import type { DayKey, Direction, Hundredths } from '../trades/types'
import { byResult, type ByResult } from './byResult'
import type { Fact } from './fact'
import { ofThen } from './everydayWhy'
import { aheadOf, clauseBefore, farthest, noMove, signedFor } from './howFar'
import type { ToldAs } from './sameSetup'
import { provedIn, signsIn } from './signs'
import { readAccount, type Account } from './account'
import { withAccount } from './agree'
import { mayBeNamed, personAt } from './names'
import { theShortWay } from './shortWay'
import { putTogether } from './story'
import { sideByTurn } from './turn'
import { readWhose, saysPractice, type WhoseSpan } from './whose'

/** What kept him out. said: he only says that he did not take it. */
export type PassWhy = 'fear' | 'froze' | 'doubt' | 'choice' | 'noFill' | 'neverCame' | 'away' | 'said'
export interface Span {
  from: number
  to: number
}
export interface Pass {
  why: PassWhy
  /** workedOut: a limit the market never reached, told only by the low or the high. */
  sure: 'said' | 'workedOut'
  /** Only what he said: null when he did not. */
  side: Direction | null
  market: InstrumentKey | null
  /** The level he had for it, in hundredths. */
  price: Hundredths | null
  /** Minutes after midnight, as he wrote it. */
  minute: number | null
  /** What of the market he names with it, as notes are read: sweep:pdh, fvg@15m. */
  keys: string[]
  /** How far he says it went after, in points: his words, never a result. Below zero where price went the other way (howFar.ts). */
  after: number | null
  /** Where he says how far it went. */
  afterAt: Span | null
  /** An indicator called it, and he turned it down. */
  tool: boolean
  /** The words that say he did not take it; told several times, those that give the reason. */
  cue: Span
  /** Told several times: the words that first say it. */
  firstCue?: Span
  /** Every word about it, in text order. */
  spans: Span[]
  /** "too nervous for the next two": the words that head it, when they stand with another setup. */
  heading: Span | null
  /** His words say it as often of a trade he is in ("froze on", "in my head", "not feeling it"): beside a trade the day has, they are that one's. */
  soft: boolean
  /** Named as one more, not as the one he speaks of: "a short", "another long", "the next one". */
  another: boolean
  /** Read by the words both readers always knew (LX.LET_GO); the entry reader reads those itself. */
  known: boolean
  /** The level or the chart that tells it from another (reading/sameSetup.ts), and how he brings it up. */
  names: string[]
  told: ToldAs
  /** He says no more of it than when it was, or that it was ("missed a trade at 9:40", "missed one today", "missed 3 trades today"): one setup, of no side he names. */
  when?: true
  /** One of as many as he says he let go, of which he tells no more: its words are those of the others too. */
  counted?: true
}
export interface PassContext {
  speller?: Speller | null
  /** The market when his words name none: only the scale of its prices is used. */
  instrument?: string | null
  /** Prices of the day's trades, to tell a price from another number. */
  prices?: readonly number[]
  /** The entry reader reads the words both know (LX.LET_GO) itself: with none of the others in his words, and no question, there is nothing to add. */
  othersOnly?: boolean
  /** His words as the day reader has them, when it asks: they are not cut up twice. */
  toks?: Tok[]
  /** When each stretch was written, where that is known: only to tell two setups with no time of their own apart. */
  written?: ReadonlyArray<Span & { minute: number }>
  /** The day reader asks: the words are a day told, and are also read as one (reading/account.ts). */
  day?: boolean
  /** What the day reader has read of `toks` itself, for these not to be read twice: whose words they are, and the trades told by how they went. */
  known?: { whose: () => WhoseSpan[]; results: readonly ByResult[] }
}
export interface PassReading {
  passes: Pass[]
  /**
   * Words of a setup let go that is no fact of his today: asked, practised, of another day, or a friend's. No trade stands in them.
   * `asked`: nor is he asked whether he took it ("so i never got in?", "my mentor passed on the 7334 short", "the gap never got filled").
   */
  held: Array<Span & Pick<Pass, 'known'> & { asked: boolean }>
  /** Nothing in the words is a trade he took. */
  alone: boolean
  /**
   * What he names of a first try, in words that go on to the trade he took: "missed the tap at 7316 but got long 7314.5", "froze
   * on the 7319 short at 855, then got it at 902". No number and no time of that trade; the words are its own.
   */
  first: Span[]
  /** The day clause by clause (reading/account.ts), for who asks further: the day reader, of the trades he was in. */
  account?: Account
}

// ---------------------------------------------------------------- his words, as the cues read them

const set = (list: string): Set<string> => new Set(list.replace(/'/g, '').split('|'))
const WORD_BEFORE = '(?<![^ ])'
const WORD_AFTER = '(?![^ ])'
const words = (source: string): RegExp => new RegExp(`${WORD_BEFORE}(?:${source.replace(/'/g, '')})${WORD_AFTER}`)
/** Read over all his words at once, a line break between sentences: no cue reaches over one. */
const NOT_TOO = (source: string): string => source.replace(/(?<![a-z])(did|could|was|would|were)nt(?![a-z])/g, '(?:$1nt|$1 not)')
const CUES = LX.PASS_CUES.map((cue) => ({ ...cue, beside: cue.near === undefined ? null : new RegExp(`(?<![^ ])(?:${NOT_TOO(cue.near)})(?![^ ])`), find: new RegExp(`(?<![^ \\n])(?:${NOT_TOO(cue.words).replaceAll('[^', '[^\\n')})(?![^ \\n])`, 'gm') }))
/** The words that head a setup he let go, a sentence of their own: "not taken.", "missed trade:", "only one setup today and i didnt take it". */
const LABEL = new RegExp(`^(?:[-–—*#] )?(?:${NOT_TOO(LX.PASS_LABELS)})(?: (?:today|lol|again|tho))?(?: [.:,;!–—-]|$)`)
/** "Passed: 7319 short, 7326 short": a heading, and what it is of runs to the end of its line. */
const LIST_HEAD = new RegExp(`^(?:[-–—*#] )?(?:${NOT_TOO(LX.PASS_LIST_HEADS)})(?: [:]| (?=#p (?:long|short)(?: |$)))`)
/** "Anything more: yeah, long 7311", "saw but only after so it doesnt count: short off 7340", "left on the table: ...". */
const SEEN_HEAD = /^(?:[-–—*#] )?(?=(?:[a-z+]+ )*?(?:saw|seen|see|watched|spotted|missed|skipped|passed|untaken|didnt|not|left|ignored|noticed|wanted|almost|shouldve|couldve)(?: |$))(?!(?:[a-z+]+ )*?(?:took|traded|long|short|rule|rules|lesson|lessons|goal|plan|tomorrow)(?: |$))(?:[a-z+]+ ){1,14}: (?!#n(?: |$))/
const ANOTHER_ONE = /(?:^| )(?:again|retest|second|2nd|next|other|another|instead|then|later|got|back|reentry)(?: |$)/
/** "I passed" of an account, never of a setup. */
const PASSED_IT = /(?:^| )(?:eval|evals|evaluation|funded|account|accounts|payout|phase|combine|challenge|target)(?: |$)/

const KEYWORDS = [...set(LX.PASS_KEYWORDS)]
const KNOWN = new Set(KEYWORDS)
const swapped = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let at = 0
  while (at < a.length && a[at] === b[at]) at++
  return a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2)
}
/** The word without its apostrophe, a slip in a word the cues need read back to it; never a word the corrector knows. */
function plain(tok: Tok, speller: Speller | null | undefined, cache: Map<string, string>): string {
  const word = tok.w.replace(/'/g, '')
  if (word.length < 5 || KNOWN.has(word) || !speller?.ready) return word
  const known = cache.get(word)
  if (known !== undefined) return known
  let read = word
  if (/^[a-z]+$/.test(word) && !speller.check(tok.raw)) {
    const near = KEYWORDS.filter((key) => key.length >= 5 && key[0] === word[0] && Math.abs(key.length - word.length) <= 1 && (swapped(word, key) || editDistance(word, key) === 1))
    if (near.length === 1) read = near[0]!
  }
  cache.set(word, read)
  return read
}

/** A number in the scale of a market he trades. */
const inScale = (value: number): boolean => value >= 3000 && value <= 49_999
const UNITS = set('min|mins|minute|minutes|sec|secs|tick|ticks|pt|pts|point|points|handle|handles|dollars|bucks|usd|percent|contracts|cons|micros|k|x')

// ---------------------------------------------------------------- the words around a cue

const SPLIT = set('but|then|so|because|bc|cuz|cause|though|tho')
const AFTER_WHICH = set('after|since|when|once')
/** After "and", another thing told, not one more thing let go: "passed on the long at 7304 and the short at 7331". */
const AND_ONE_MORE = set('the|a|an|that|this|another|long|short|mes|mnq|es|nq|my')
const OTHERS = set(LX.PASS_OTHERS)
const ACCOUNTS = set([LX.ACCOUNT_NOUNS, ...Object.values(LX.ACCOUNT_KINDS), ...Object.values(LX.FIRM_ALIASES), LX.LEG_STATUS.copier].join('|'))
/** How many, before any of them is told: "one trade and one i let go", "1 trade + one i backed out of". */
const ANNOUNCED = words('(?:one|1|#n|another|a|two)(?: (?:trade|setup|one|chance))? (?:that )?i (?:let (?:go|slip|walk|run)(?: of)?|missed|skipped|passed(?: on)?|chickened out(?: of| on)?|bailed on|froze on|hesitated on|didnt take|never took|talked myself out of|watched|left alone|ignored|(?!took|traded|won|lost|made|got|had|did|caught|shorted|longed|bought|sold|entered|scalped)[a-z]+(?:ed|ped|ted) (?:out of|on|out on|away from))(?= ?(?:$|[.,:;!]))')
/** ... and then which: "the other: same short", "the scared one: the very same long", "the one i skipped: ...". Never "the trade:", "the winner:". */
const THE_OTHER = /^(?:and )?(?!(?:the |my )?(?:trade|trades|one i (?:took|did)|taken|took|winner|loser|win|loss|good|first|real trade)(?: |$))(?:the |my )?(?:other(?: one)?(?: (?:was|is))?(?: [:=–—-])?(?= )|(?:[a-z]+ ){1,5}?(?:[:=–—-])(?= ))/
/** Where a setup was, told after it: "es 7340 was the level", "my entry was 7340". */
const WAS_THE_LEVEL = words('#p (?:was|is) (?:the|my) (?:exact |whole |actual )?(?:level|entry|spot|price|number|line|area|place|limit)|(?:the|my) (?:level|entry|spot|price|number|line|limit) (?:was|is)(?: at)?(?: (?:es|nq|mes|mnq))? #p')
/** Said by the way, between two marks: "copier, as usual, didnt fire on pa2". */
const BY_THE_WAY = /^(?:(?:and|but|so) )?(?:(?:as|like|per) (?:usual|always|ever)|of course|ofc|for (?:some|whatever) reason|(?:once |yet )?again|obviously|naturally|apparently|somehow|sadly|lol|smh)(?: again| lol)? ,$/
/** What else can freeze, or be the one a cue is about. */
const THINGS = set('screen|screens|chart|charts|platform|laptop|computer|pc|phone|tradingview|tv|broker|dom|internet|wifi|app|mouse')
const MARKET = set('price|market|markets|it|candle|candles|tape|es|mes|nq|mnq|algo|algos')
const BETWEEN = set('just|also|still|again|barely|only|literally|totally|completely|basically|even|kinda|prob|probably|really|finally|and|but|so|then|was|were|got|is|am|had|have|def|definitely|actually|ofc|always')
const DENIED = set('glad|never|not|didnt|dont|wasnt|isnt|aint|no|almost|nearly|wouldve|shouldve|couldve|would|should|might|if')
/** Before a cue that is itself a no ("no, the 7337 short i did not click", "glad i didnt"), only these take it back. */
const UNDONE = set('almost|nearly|wouldve|shouldve|couldve|would|should|might|if')
const SAYS_NO = /^(?:(?:just|and|but|i|so|then|the|had|have|put|with|got|was|button|trigger|mouse|finger) )*(?:didnt|did not|never|couldnt|could not|cant|cannot|can not|wouldnt|would not|wont|havent|hadnt|dont|wasnt|was not|isnt|not|no|nah|nope|nothing|zero|none|without|unable|failed|refused)(?: |$)/
/** Price, or a thing of the market, did not do it: "it never took the low", "price didnt hit it". */
const NO_ONE = set('price|market|markets|it|they|which|candle|candles|tape|es|mes|nq|mnq|algo|algos|high|low|hod|lod|level|gap|fvg|ifvg|ob|breaker|volume|sweep|bulls|bears|buyers|sellers|longs|shorts|bots')
const NOT_FACT = set('never|didnt|not|dont|couldnt|cant|wouldnt|wasnt|wont|without|almost|nearly|shouldve|wouldve|couldve|if|would|should|could|wanted|gonna|hesitated')
const PLACES = set('on|in|with|for|to|told')

const DAYS = '(?:mon|tues|wednes|thurs|fri|satur|sun)days?|mon|tue|tues|wed|thu|thur|thurs|fri'
const OTHER_DAY = words(`yesterday(?! (?:high|low))|the other day|last (?:week|month|year|time|night|session|${DAYS})|(?:that|on|since|from|this past|reviewing|reviewed|review of|recap of|looking back at) (?:${DAYS})`)
const HABIT = words(`${LX.GENERAL_CLAUSE}|${LX.HYPOTHETICAL_SENTENCE}|my rule|rule|rules|lesson|remember|goal|stop doing`)
/** "Had it drawn since last night": the level is older, the setup is not. */
const SINCE = /(?<![^ ])(?:since|from|(?:marked|drawn|mapped|circled|planned|had)(?: [^ .!?,]+){0,4}?) (?:yesterday|last night)(?![^ ])/g
/** "Set up exactly like yesterday": what it looked like, not when it was. */
const LIKE_THEN = /(?<![^ ])(?:like|as|than|same as|similar to|unlike)(?: [^ .!?,]+){0,2}? (?:yesterday|the other day|last (?:week|month|time|night|session|mon|tue|tues|wed|thu|thur|thurs|fri|\w+day)|(?:on )?(?:mon|tues|wednes|thurs|fri)day)s?(?![^ ])/g
const otherDay = (line: string): boolean => OTHER_DAY.test(line.replace(SINCE, '').replace(LIKE_THEN, ''))
/** "I wasnt even in": what price did after it is nothing of his. */
const NOT_IN = /^(?:(?:i|and|but) )?(?:wasnt|was not|werent|never was)(?: even| actually)? in$/
const ONE_OF_THEM = /^(?:(?:and|but|then|the) )*(?:first|second|third|fourth|1st|2nd|3rd|4th) (?:one|trade|two)(?: |$)/
const SHOULD_MANAGE = /^(?:[^ ]+ ){0,2}?(?:shouldve|should have|shoulda|didnt|did not|never|couldve) (?:just |even )?(?:(?:cut|closed|close|covered|cover|trimmed|trim|held|hold|exited|exit) (?:it|them|half|there|at|sooner|earlier|longer)|(?:moved|move) (?:my|the) (?:stop|sl)|taken? (?:profits?|partials?|some off|it off))(?: |$)/
const NAMED_RIGHT_BEFORE = /(?:^| )(?:long|short)(?: (?:at )?#p)?(?: [-–—:?])? $/
/** The price goes on, or the runner does: "it never got back to my entry", said of a trade he is in. */
const BACK_TO_IN = /(?:^| )back to my (?:entry|price|level)(?: |$)/
/** "Came within 2 ticks of tp", "missed my target by one": of his way out. */
const NEAR_ITS_END = words('(?:within|missed|short|shy|away|off|from|before|near)(?: [^ .!?,]+){0,4}? (?:of |from |by )?(?:(?:my|the) )?(?:tp|tp1|tp2|target)')
const CHANCE = /(?:got|get|had|have) (?:an? |my |the |any )?(?:good |clean |real )?(?:chance|shot)$/
/** What he says he was sorry for, he did: "wish i never took it", "wish i hadnt taken that". */
const SORRY = /(?:^| )(?:wish|wished)(?: (?:that|to god))? i$/
/** "Chickened out of the 7334 short at 7331", "... after 3 pts": where, or when, he got out. */
const LEFT_IT = /^(?:at |around |@ )?(#p)(?![^ ])|^(?:#n(?: (?:pts?|points?|ticks?|handles?))? (?:in(?:to it)?|up)|after (?:like |about |only )?#n(?= (?:pts?|points?|ticks?|handles?|min|mins|minutes)))(?![^ ])/
/** "Only took the short": of the two he named, the other one he let go. */
const ONLY_TOOK = /(?<![^ ])only (?:took|got|caught|hit|traded) (?:the )?(long|short)(?: one)?(?![^ ])/
/** "... but i was still in my mnq short": why he let the one before go. */
const STILL_IN = /(?<![^ ])(?:but|because|bc|cuz|cause|since) (?:i )?(?:was|were|am|im) (?:still |already )?in (?:my|a|the|another) (?:[^ .!?,]+ ){0,3}?(?:long|short)(?![^ ])/
/** "Next one i froze": what follows is that one. */
const NEXT_ONE = /^(?:(?:and|then|but|the) )*(?:next|second|2nd|third|3rd|last|other) (?:one|setup|trade) (?:i |was |i just )?/
/** What tells that he took one: his entry, not the end of it. */
const ENTERS = set('shorted|longed|entered|reentered|bought|sold|chased|got|took|grabbed|caught|jumped|fomod|fomoed|filled|forced')
/** What tells that he got out of one, against "no trades today". */
const LEAVES = set('out|in|covered|exited|stopped|scalped|trimmed|flattened')
/** Said of what is on his screen, never of a position. */
const OF_THE_SCREEN = /(?:^| )(?:ticket|order|window|dom|laptop|platform|app|chart|charts|tab|computer|pc|browser)(?: |$)/
/** Before a trade told as a log tells it. */
/** Signs of a setup looked at, as good of a trade he took as of one he did not: beside a price with a side behind it they leave it open. */
const SEEN_ONLY = new Set(['wanted', 'marked', 'looked', 'reason', 'ran'])
/** "There was another one at 7316": one more setup, with no side said. */
const THERE_WAS_ONE = /(?:^| )(?:there was|there were|theres|there is|saw)(?: also)? (?:another|one|a|the)(?: [^ ]+){0,2} (?:at|@|around|near|off|from) #p(?: |$)/
const LEADS_IN = set('at|@|a|and|then|ok|so|am|pm|today|now|:|-|–|.|,|1st|2nd|3rd|first|second|third|one|again|mes|es|nq|mnq|micro|micros|con|cons|lots|lot')
/** What he wanted, by a name of its own: "to short it", "to long the retest", "to get short there". */
const WANTED_IT = words('(?:long|short)(?:ed|ing)? (?:it|that|this|there|the|a|into|off|from|at|#)')
/** Price got to a level. */
const ARRIVES = words('tapped|tap|taps|hit|hits|kissed|touched|tagged|tag|came|comes|reached|rejected|reject|rejecting|rejection|bounced|bounce|bouncing|held|holding|swept|sweep|wicked|got|triggered|printed|turned|reversed|right there|was the|was my|to the tick|perfect|exact|alert')
/** The day's own numbers: its range, where it opened and closed. */
const OF_THE_DAY = words('range|ranged|between|opened|settled|closed|(?:open|close|low|high|hod|lod) (?:#p|was|of)|#p (?:open|close|low|high|hod|lod|to #p|- #p)')
/** The next one he saw, with no side or level of its own. */
const ONE_MORE = words('(?:the|another|a) (?:real|actual|good|better|clean|next|second|other|a\\+|right|best) (?:one|setup|trade|chance)|another|(?:next|second|third|other) one')
/** Right after a setup: "the long i skipped", "the short that i passed on". */
const LET_GO_ONE = /^(?:(?:that|which) )?i (?:just |really )?(?:skipped|missed|passed|passed on|didnt take|never took|let go|ignored|chickened out|bailed on|wanted|watched)(?: |$)/
/** What he plans, or would do if. */
const AHEAD = words('needs? (?:#p|it|price|the \\S+|a) to|prob(?:ably)? (?:in|by|on|around|later)|hopefully|tomorrow|tmrw|tmw|if (?:it|we|price|they|its|theres|7?#p|we get|that|this)|looking for|will|gonna look|plan (?:is|for)|next week|waiting (?:for|on)|only (?:taking|looking)|unless|once (?:it|we|price)|when (?:it|we|price) (?:gets|hits|comes|taps|breaks|sweeps)')
/** What makes a side the name of the level told before it: "that was the long", "it was my short". */
const SAYS_WHICH = /(?:^| )(?:(?:that|it|this|which|and|and that) (?:was|is|wouldve been|would have been|shouldve been)|thats|its)(?: (?:the|my|a))?(?: (?:whole|real|actual|perfect|clean|a\+|good|only))? ?$/
const WOULD = set('wouldve|would|couldve|could|shouldve|should|might')
const WITHOUT_HIM = /^(?:(?:pts?|points?|ticks?|handles?|r) )?(?:without me|w o me|no me|in #n min)(?: |$)/
/** After "that short": not a length. */
const NOT_ONE = set('of|on|a|an|amount|time|while|notice|term|staffed|circuit')
/** Between "the" and a side, what makes the side no name of that one: "the bot went short", "a bit short", "the asia low long 7304". */
const NOT_BETWEEN = set('i|im|ive|id|it|its|he|she|hes|shes|we|they|you|me|to|of|in|on|at|for|from|with|and|or|but|so|then|not|was|is|were|be|been|are|am|go|going|went|got|get|took|take|taking|did|do|didnt|if|when|while|as|by|into|off|after|before|because|cuz|bc|than|price|tp|sl|stop|target|entry|out|bias|trend|bit|little|few|couple|way|too|very|high|low|highs|lows|open|close|level|area|zone|swept|sweep|shift|bounce|tap|tapped|cover|covered|long|short|buy|sell|bought|sold|today|now|here|there')
/** Before a number it is no clock: money, points, a count. */
const NO_CLOCK = set('up|down|for|made|make|lost|won|plus|minus|paid|cost|netted|banked|risked|risk|need|needed|ran|run|went|dropped|moved|another|over|under|total|gave|back|ate|was|by|to|$|+|-')
const GONE_AFTER = set('up|down|higher|lower|to|straight|without|right|all|back')
/** A first try and the trade are no further apart than this. */
const NEAR_TRY = (price: Hundredths): number => (price >= 1_000_000 ? 4000 : 1000)
const LIKE_ALWAYS = /(?<![^ ])(?:(?:like|as) (?:i )?(?:always|usual|usually|every time)(?: do)?|(?:hit|at|reached|past|over|done|already)(?: (?:my|the|daily))* max|max (?:trades|loss|daily)(?: loss)? hit|(?:#n|one|two|three|max) (?:trades?|loss|losses) (?:rule|max|limit))(?![^ ])/g
const PRACTICE = words(LX.STUDY_WORDS)
const ASKS = words('(?:did|do|should|was|were|could|would|am|is|have|had) (?:i|that|it|this)|(?:what |even |only )?if|unless')
const MANAGED = new RegExp(`^(?:(?:of|on|my|the|a|an|any|some|this|that|at|first|second|third|last|final|other|whole|full) )*(?:${LX.PASS_MANAGED.replace(/'/g, '')})${WORD_AFTER}(?! (?:${LX.MISSED_MANAGED.notAfter}|setup|setups|long|short))`)
const MANAGED_WORD = set(LX.PASS_MANAGED)
const ITS_LIMIT = new RegExp(`^(?:${LX.PASS_LIMITS})(?: (?:for|on|to|at|the|my|a|an|other|second|final|whole|get|take|getting|taking))*(?: (?:${LX.MISSED_MANAGED.words.replace(/'/g, '')}|runner|runners|half|rest|last con|last contract|out|close|cover|trim|scale|sell the|sell my))(?![^ ])`)
const IN_THE_END = words(LX.PASS_TAKEN_AFTER)
const TOOK_AFTER_ALL = words('(?:but|then|and)(?: then)?(?: i)?(?: finally| eventually| ended up)? (?:did|clicked|pressed)|ended up (?:taking|getting|going|pressing|clicking)|(?:finally|eventually) (?:did|clicked|pressed|pulled)')
const TOOL = set(LX.TOOL_CALLS)
const NOT_A_SIDE = set(LX.NOT_DIRECTION_NEXT)
const THAT_ONE = set('take|taking|click|watch|watching|see|seeing|want|on|of|outta|saw|had|passed|skipped|missed|ignored|trust|wanted|for|from|off')
/** What a side is the name of: "the long alert", "that short idea". */
const CALLS = set('setup|setups|signal|signals|play|model|alert|alerts|call|calls|idea|ideas|trigger|entry|one|trade|scalp|opportunity|move|look')
const THAT_ONE_AFTER = set('#p|at|off|setup|up|from|entry|signal|was|limit')
const LEVEL_WORDS = set('level|levels|lvl|lvls|area|spot|zone|alert|alerts|marked|drawn|had|liked|limit|limits|order|bid|offer|waiting|waited|wait|looking|tap|tapped|bounce|bounced|reject|rejected|rejection|retest|retested|sweep|swept|gap|fvg|ifvg|ob|breaker|pullback|retrace|entry|setup|reversal|high|low|pdh|pdl|pwh|pwl|onh|onl|hod|lod|eqh|eql|poi')
const SETUP_NOUNS = set('setup|setups|signal|play|model')
const LIMITS = set(LX.PASS_LIMITS)
const SEEN = set('saw|seen|see|spotted|had|liked|like|loved|wanted|want|waiting|waited|looking|eyeing|eyed|watched|watching|stalking|marked|called|calling|flashed|flashing|fired|gave|giving|showed|shows|printed|missed|passed|skipped|marked|planned|was')
const DETERMINERS = set('the|a|an|that|this|those|these|another|every|any|no|one')
const WISHES = words('(?:(?:told|said to|telling) myself|(?:brain|gut|head|everything)(?: in me| in my head)? (?:said|says|was screaming|screaming)|wanted|want|was going|going|was about|about|was looking|looking|was ready|ready|was trying|was tryna|tryna|was gonna|gonna|supposed) (?:to )?(?:[^ ]+ ){0,6}?')
/** Between "the" and its side: "the clean 5m fvg long", "that 7337.5 short", "the first mes short". */
const DESCRIBES = set('mes|mnq|es|nq|first|second|third|next|last|other|perfect|clean|textbook|beautiful|easy|obvious|nice|whole|exact|same|fvg|ifvg|ob|breaker|sweep|pdh|pdl|onh|onl|pwh|pwl|eqh|eql|hod|lod|bpr|smt|mss|cisd|ote|gap|london|asia|ny|am|pm|judas|silver|bullet|unicorn|reversal|continuation|retest|obvious|damn|fucking|stupid|good|great|big|swing|scalp')
/** "Beautiful short at 7331, overthought it": what he saw, said without its "the". */
const PRAISED = set('perfect|clean|textbook|beautiful|gorgeous|easy|obvious|nice|great|good|a+|insane|pretty')
/** What he meant to do with a trade he is in: a cue after it is about that ("wanted to cut the 7331 short but froze"). */
const MANAGES = words('(?:to|gonna|should|shouldve|could|couldve|tried|almost|shouldnt|shouldntve) (?:(?:have|just|also|even|finally) )*(?:move|moved|close|closed|cut|trail|trailed|hold|held|take (?:profit|profits|partials|some|it off)|taken (?:profit|profits|partials|some|it off)|scale|scaled|cover|covered|get out|gotten out|exit|exited|trim|trimmed|add|added|let it|flatten|flattened|size|sized)')
const ONLY_IF = words('if')
const MARKED = words('had (?:it|that|this|the (?:level|alert|limit|order))(?: all| already| been)?(?: day| morning)? (?:marked|drawn|mapped|circled|planned|called|ready|set|lined up|on my chart)|had (?:the|an|my) alert|marked it|(?:was|been) (?:watching|waiting for|stalking) it|was there|was right there|set up|(?:on|in) (?:my|the) plan|(?:was |been )?(?:my|the) (?:whole )?plan')
/** A sentence that goes on about price or the setup, between a setup and what kept him out of it. */
const OF_PRICE = words('price|it|tapped|tap|swept|sweep|candle|shift|alert|reject|rejected|rejection|setup|everything|level|gap|fvg|ifvg|ob|mss|cisd|high|low|chart|finger|fingers|hands|button|mouse|cursor|ticket')
/** What price did, as much as what kept him out. */
const OF_THE_MARKET = new Set<PassWhy>(['neverCame', 'noFill'])
const HIS_OWN = words('i|im|ive|id|me|my|mine|myself|limit|limits|order|orders|bid|bids|offer|waited|waiting|wait|wanted|entry|skipped|passed|pass|skip|setup')
/** The side of what he meant to do, or had an order for, by the word for it. */
const BUYS = words('buy|buys|buying|bid|bids|bidding|go long|longing|limit long')
const SELLS = words('sell|sells|selling|offer|offers|go short|shorting|limit short')
const ITS_ORDER = words('(?:the|my|a|had) (?:buy|sell|bid|offer)|(?:bid|bids|offer|offers) (?:was|were|at|sat|sitting|in|is)|#p (?:bid|offer)')
const HAD_TO = words('(?:had|have) to (?:go|leave|run|drive|step away|pick up|take a call)')
const WENT_OFF = /^(?:went|ran|going|off) /
/** Beside a regret: it is about how he took one ("should have taken the 7304 long earlier"). */
const HOW_TAKEN = words('earlier|sooner|bigger|smaller|more|less|again|higher|lower|better|off|size|profit|profits|partials?|longer|stop|half|also|instead of|rather than')
const HAS_ONE = set('hit|took|taken|entered|bought|sold|caught|hold|holding|held|closed|covered|trimmed|added|in|into|during|inside|managing|exited|scalped|got|grabbed')
const IS_ONE = set('was|am|im|were|went|got|already|still|stayed|gone|being|getting|flipped')
/** Before a number, it is where he got out or what he set, never the level of a setup. */
const NOT_ITS_LEVEL = set('stop|stops|sl|stoploss|tp|tp1|tp2|target|targets|out|covered|stopped|exit|exited|closed|low|lows|high|highs|now|to|till|til|until|flat|risk|bottom|top')
const TO_NUMBER = set('at|was|is|of|the|my|a|around|about|like|near|only|just|price|hit|from|sitting|@')
/** Who else, or a gap the market left: whose words the ones both readers know may be. */
const NOT_HIS = new RegExp(`(?<![^ \\n])(?:${LX.PASS_OTHERS}|filled)(?![^ \\n])`)
const EARLIER_RESULT = /\b(?:after|from|since|already|had)\b[^.\n]{0,24}\b(?:loss|losses|loser|losers|win|wins)\b/i
/** Words that point at a setup of its own: "passed on the next one", "then i passed on a short at 7330". */
const OTHER_ONE = /\b(?:second|2nd|third|3rd|next|another|other|later|after|(?:on|of|saw|had|missed|skipped) an? (?:\w+ ){0,3}(?:long|short|setup))\b/i
const RAN_ON = /(?<![^ ])(ran|went|dropped|dumped|ripped|climbed|moved|bounced|flew|popped|fell|rallied|puked|worked|up|down|sent|been|easy|run|go)(?: (?:it|for|like|about|another|a|an|almost|over|exactly|only|straight|right|clean|full|good)){0,3} (#n)(?: (ticks?|pts?|points?|handles?))?(?![^ ])/g
const GOES_ON = words('#n (?:(?:nq|es|mes|mnq) )?(?:pts?|points?|ticks?|handles?)|without me|(?:wouldve|would have|couldve|could have) (?:been|worked|paid|hit|ran|run|made)|(?:it|that|they|both|price|thing|shit) (?:just )?(?:ran|went|worked|dropped|dumped|ripped|hit|bounced|popped|sent|puked|died|did|flew|left|won|paid|printed)|^(?:up|down) #n|(?:ran|went|dropped|dumped|ripped|climbed|flew) (?:#n|#p|like|all|straight|right|up|down|to|without)|worked|its (?:at|up|down)|(?:still )?(?:mad|pissed|annoyed) (?:i|about|that)')
const HEAD_COUNT = words('(?:next|last|other|first|following)(?: like)? (two|three|four|five|couple|few|#n)|(both)|all (three|four|five|#n)|(two|three|four|five|#n) (?:setups|ones|shorts|longs|levels|of them|clean)')
const HEAD_ALL = words('every(?: single| fucking| damn)*(?: one)?(?: of)?(?: my| the| these| those)? (?:levels?|setups?|ones?|tap|shorts?|longs?)|all(?: of)? (?:them|these|those|my levels|the levels|my setups|the setups)|(?:my|the) (?:levels|setups)|every (?:single )?one')
const COUNTS = byWord<number>({ both: 2, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5 })
const LIMIT_WORD = words(LX.PASS_LIMITS)
const REACHED = /(?<![^ ])(low|lows|lod|bottom|bottomed|high|highs|hod|top|topped|(?<=(?:price|it|es|mes|nq|mnq|and|market) (?:only |just )?)(?:turned|reversed|stopped|died|bounced|rejected|got|came)(?: (?:up|down|out|to|around|within))?)(?: (?:was|were|is|of|at|only|just|like|for|the|day|today|move|session|morning|leg|week|whole|that|this|dip|pop|run|candle|wick)){0,5} (#p)(?![^ ])/g
const TURNED_SHORT = /(?<![^ ])(?:turned|reversed|bounced|topped|bottomed|died|rejected|stopped|left|got within)(?: (?:around|up|down|out|just|right|like))* (?:a|an|one|two|three|half a|a couple|a few|couple|few|#n)(?: (?:single|fucking|damn|lousy))? (?:ticks?|pts?|points?) (?:above|below|before|short|away|shy|off|in front|under|over)(?! (?:of |from )?(?:my|the) (?:stop|sl|tp|tp1|tp2|target|exit))(?![^ ])/
/** He says that he took none (LX.PASS_NONE): whatever he names is no trade of his. */
const NO_TRADES = new RegExp(`(?<![^ \\n])(?:${NOT_TOO(LX.PASS_NONE)})(?![^ \\n])`)
const NO_TRADE_DAY = new RegExp(`(?<![^ \\n])(?:${NOT_TOO(LX.PASS_NONE_WEAK)})(?= ?(?:$|[\\n.,;!:]| (?:n|and|today|all|bc|because|cuz)(?: |$)))`)
const NO_LIVE_TRADES = new RegExp(`(?<![^ \\n])(?:${LX.PASS_NONE_LIVE})(?![^ \\n])`)

/** The setup he told before, once more: "that same level", "the exact same spot", "same thing again". */
const SAME_ONE = /(?<![^ ])(?:(?:the|that|this|at) )?(?:exact |very )?same (?:exact |damn |fucking )?(?:level|spot|price|area|zone|place|setup|trade|thing|one|idea|block|gap|ob|fvg|ifvg|breaker|entry|high|low|line|play)(?![^ ])/
/** What he waited for, or had on his chart: a level he wanted, never one he traded. */
const WAITED = words(`${LX.PASS_LIMITS}|wanted|waiting|waited|was looking|looking for|marked|circled|drawn|mapped|planned|my (?:level|price|entry|spot|buy|sell)|needed`)
/** What he wanted, in the past: he did not say that he did it. */
const WISHED = words('(?:i )?(?:(?:so |really |just )?(?:wanted|wished|meant|planned|hoped)(?: to)?|(?:was|were) (?:gonna|going to|about to|ready to|looking to|trying to|supposed to|set to|tryna)|almost|nearly|shouldve|couldve)')
/** Further than this from his level, the high or the low says nothing of it: the day went elsewhere. */
const NOT_THERE = (price: Hundredths): number => (price >= 1_000_000 ? 12000 : 3000)
/** The one word for every setup he named before it. */
const ALL_BACK = words(LX.PASS_ALL)
/** A setup that was there, whatever he calls it: "there was a long off the sweep". */
/** After words of one that got away: the next chance, which he took. */
const SECOND_CHANCE = words('retest|(?:second|2nd|next) (?:tap|touch|test|time|chance|try|one)|again|instead|anyway|anyways|on the way back|back at it')
const HIM = words('i|im|me|my|mine|id|ive')
/** Words that would read as a trade's end or its result. */
const HOW_IT_WENT = set('win|wins|won|winner|winners|loss|losses|lost|loser|losers|worked|paid|printed|stopped|scratch|scratched|breakeven|be|green|red|out|in|target|tp|stop|hit')
const THERE_WAS = words('(?:there was|was there|there is|saw|seen|had|came|set up|setup|printed|formed|triggered|fired|showed up|the one|worked|paid|ran|tapped)')

const INSTRUMENTS = new Map<string, InstrumentKey>(LX.DEFAULT_INSTRUMENTS.flatMap((one) => one.aliases.split('|').filter((alias) => !/[ !]/.test(alias)).map((alias) => [alias, one.key as InstrumentKey] as const)))
const NAMES = words([...LX.DEFAULT_CONFLUENCES.filter((item) => !['killzone', 'macro', 'htf-aligned', 'premium-discount'].includes(item.id)), ...LX.DEFAULT_SETUPS].map((item) => item.aliases).join('|') + '|swept|(?:#n|the|a|bullish|bearish) shift')

/** A question he puts to himself, not to anyone: "why did i", "who skips", "did i seriously", "was i too". */
const SELF_ASKED = /^(?:(?:so|and|but|like|ok|lol|bro|dude|man|god|wow|honestly|seriously|really|question for myself|serious question|tonight|again|\?|,|:|!|\.) )*(?:why|how|who|whos|what|whats|where|whered|did i|was i|am i|have i|do i (?:always|even|keep|ever|never|just|really)|should i(?:ve| have)|shouldnt i|couldnt i|wasnt i|how come|i let|i really|i just)(?: |$)/
const YES_OR_NO = /^(?:(?:so|and|but|like|ok|lol|bro|dude|man|god|wow|honestly|,) )*(?:did|was|am|have|do|should|shouldnt|couldnt|wasnt) i(?: |$)/
/** ... and what in it says that he let one go. */
const LETS_GO = words("didnt|did i not|not (?:take|get|be|buy|sell|short|long|click|in|on)|never|skip\\w*|pass(?:es|ed|ing)?|miss(?:es|ed|ing)?|let|lets|letting|watch(?:es|ed|ing)?|freez\\w*|froze|hesitat\\w*|scared|afraid|chicken\\w*|waiting (?:for|on)|allergic|doesnt|dont|cant|couldnt|without|sit(?:s|ting)? there|sat|blink\\w*|should i(?:ve| have)|whered i go|where was i")
/** Everybody had it "but me"; "he shorted it, i didnt". */
const BUT_ME = words('(?:but|except|besides|other than|apart from|without|minus) me(?= ?(?:$|[.,!;]))|(?:i|me i) (?:didnt|did not|never did|couldnt|wouldnt|never)(?= ?(?:$|[.,!;]))|not me(?= ?(?:$|[.,!;]))')
/** A side that is not of what he let go: "everyone was short", "instead of long". */
/** What is taken when a trade is, or a part of one, or what price gave of it. */
const TAKEN_THING = set('it|ones|them|long|longs|short|shorts|trade|trades|setup|setups|entry|entries|position|signal|signals|alert|call|idea|thing|retest|reentry|scalp|scalps|shot|stab|swing|loss|losses|loser|losers|win|wins|winner|winners|l|w|scratch|profit|profits|partial|partials|heat|stop|sl|tp|rest|runner|points|pts|ticks|handles|r|fill|sell|buy|bounce|rejection|sweep|breakout|breakdown|fade|dip|reversal|continuation|pullback|retrace|gap|fvg|ifvg|ob|breaker|bpr|bullet|model|unicorn|soup|judas|ote|cisd|mss|smt|tap|touch|test|level|play|chance|action|con|cons|contract|contracts|lot|lots|micro|micros|mini|minis|move|moves|drop|rip|run|leg|bottom|top|knife|what|size')
/** Where the thing taken has been said, and where, when or why begins. */
const TO_WHERE = set('at|@|on|in|into|to|for|from|with|of|off|instead|before|after|until|til|till|while|when|because|bc|cuz|cause|and|but|then|so|out|up|down|again|early|late|around|over|about|by|like|than|through|thru|right|just|too')
/** A count or a rank, with the trade itself left out: "took the second", "caught a few". */
const SOME_OF = set('#n|this|that|one|these|those|few|couple|two|three|four|five|six|both|some|half|most|all|another|more|first|second|third|1st|2nd|3rd|last|other|next|none')
/** "Was gonna pass on this one": and then he did not. */
const DID_JUST = /^(?:did not|didnt|didn t) just (?:buy|sell|short|long|take|chase|fomo|enter|flip|click|hit|revenge|catch|do|get|full|ape|market)(?: |$)/
const WAS_GOING = /(?:^| )(?:was|were) (?:just )?(?:gonna|going to|about to|ready to|thinking (?:of|about)) (?:just )?(?:pass|passing|skip|skipping|sit|sitting|let|letting|leave|leaving)(?: |$)/
/** "The 7329 short", "that long off the gap": a setup named as a thing. */
/** He had it on, whatever else he was doing: "wanted to hold for 7305", "let the runner go". */
const IN_HAND = words('hold|held|holding|runner|runners|partials?|rest|half|let it run|added|trailed|moved|cover|covered|out|exit|exited')
const GOAL = set('tp|tp1|tp2|target|tgt')
const TARGET_HIT = /^(?!.*(?:^| )(?:my|me|full|our|partials?|profits?|stop|sl|be|trail|moved|dragged|trailed|pulled|runner)(?: |$)).*(?:^| )(?:tp|tp1|tp2|target|tgt)(?: |$)/
const MISSED_BY = /(?:^| )(?:tp|tp1|tp2|target|tgt|stop|sl|exit)(?: (?:at|was|of|is))?(?: #p)?(?: (?:just|barely|only))?$/
/** "Short at 7331 with the stop at 7334 was perfect", "7304 long was right there": said of the setup, not of him in it. */
const WAS_THERE = /^(?:(?! (?:i|im|me|my|out|and|but) )[^.!?,]){0,60}? (?:was|were|is|looked|wouldve been|would have been|had been)(?: (?:so|just|all|right|pretty|fucking|damn|literally|actually|also|too|a|the|such|really|sitting|kinda))* (?:perfect|clean|textbook|beautiful|gorgeous|obvious|there|easy|insane|free|money|gift|layup|sitting|on my (?:chart|plan|list|screen)|play|move|setup|one|call|look|entry|pretty|nice|a\+|chef)(?: |$)/
const AND_SO = set('and|but|so|then|because|bc|cuz|since|though|tho|also|btw|lol|yeah')
/** He would have, had he: so he did not. "If i had taken the 7342 short", "would have gone long 7310 if my stop fit". */
const HAD_HE = /(?:^| )if (?:only )?i (?:had|hadve|wouldve|would have|wouldve just|just)(?: (?:just|only|actually|simply|fucking))* (?:taken|took|entered|shorted|longed|bought|sold|clicked|pressed|gone (?:long|short|in)|got(?:ten)? (?:in|long|short)|been (?:in|long|short|there|awake|at)|sent it|listened|trusted)(?! (?:profits?|partials?|some|half|it off|the (?:loss|profit|money|l)|out|the stop))(?: |$)/
/** What says that he was in it for all that: "wouldve been a winner if i held the 7342 short". */
const HAD_HELD = /(?:^| )if i(?: (?:had|just|hadve|wouldve|only|would have))* (?:held|hold|let (?:it|them) (?:run|go|work|play)|didnt (?:cut|close|move|cover|sell|bail|panic)|hadnt (?:cut|closed|moved|covered|sold|bailed|panicked)|stayed in|not (?:cut|closed|moved|covered)|kept)(?: |$)/
/** ("Would have shorted 7415 if i was patient" is a thought.) */
const hadHeBut = (line: string): boolean => HAD_HE.test(line) && !HAD_HELD.test(line)
const TURNED_AT = /(?:^| )(?:(?:swept|sweep of|ran|raided|purged|grabbed|cleared|took out|took|wicked|under|over|above|below) (?:the |those |all the )?(?:[a-z]+ )?(?:lows?|highs?) (?:at |of |around )?#p|(?:dip|dipped|dips|pop|popped|pullback|pulled back|retrace|retraced|came(?: back| right back)?|fell|dropped) (?:down |up |back )*(?:to|into) (?:my |the |that )?#p)$/
/** "7308 to 7326 without me": from the level he would have had, to where it went. */
const PAST_HIM = /#p (?:(?:straight|all the way|down|up) )*(?:to|>|-|–|—) #p(?: [^ .!?]+){0,3} (?:without me|w o me|no me)(?: |$)/
/** Price never came to it: nothing to take, and nothing let go. */
const NEVER_NEAR = /(?:^| )(?:(?:never|didnt|did not|wasnt|isnt)(?: (?:even|really|quite|ever|once|got|get|came|come|gotten|traded|went|go|made it|anywhere|back|all that|that))*|nowhere) (?:near|close|there)(?: |$)/
const NOT_THE_SIDE = /(?:^| )(?:not|no|everyone|everybody|they|room|said|says|instead of|than|or|from) ?(?:the |a |was |is |were )?$/
const WOULD_RUN = /(?:would|could|should|might)(?:ve| have| of|a)? ?(?:been |gone |ran |run )?(?:a |like |from |clean |easy )*#p (?:to|down to|up to|all the way to|>|-|–|—) #p/
const NOT_MINE = words('(?:not|wasnt|isnt|none of (?:it|this|them)) mine|not my (?:trade|trades|fill|fills)|wasnt me')
/** Signs that speak of the setup and not only of him: he had it marked, doubted it, had a reason, wanted it, let it be. */
const ABOUT_IT = new Set(['marked', 'doubt', 'reason', 'wanted', 'would', 'reject', 'self'])
/** The same of a level with no side, where "my line" is as often a plan. */
const LET_IT = new Set(['doubt', 'reason', 'wanted', 'would', 'reject', 'self'])
const IM_FLAT = /(?:^| )(?:(?:im|i am|still|was|stay|stayed|staying|sat|sitting|happy|and|be) (?:flat|out|in cash)|flat)(?: |$)/
const A_TOOL = words('(?:the |my |an |a )?(?:indicator|indicators|oracle|signal|signals|script|bot|alert|alerts|arrow|chatgpt|ai|algo|screener)')
/** What prints or fires a side: "the script printed a", "got the". */
const CALLED = words('(?:indicator|signal|signals|script|bot|alert|alerts|oracle|ai|algo)(?: [^ .!?,]+){0,3}|(?:printed|fired|flashed|flashing|got|gave|gives|called|triggered|popped)')

/** Where price is, or was, by itself: no level of a setup. */
const NOW_AT = words('now|rn|currently|already at|down to|up to|back to|sitting at|closed|opened|open|close')
const OF_A_BLOCK = '(?:[a-z0-9#]+ )?(?:ob|obs|order block|block|breaker|fvg|ifvg|gap|unicorn|mitigation|setup|one|imbalance|engulfing|shift|mss)'
const BEARISH = words(`(?:bearish|bear) ${OF_A_BLOCK}`)
const BULLISH = words(`(?:bullish|bull) ${OF_A_BLOCK}`)
/** What he did not do, by the verb: "never bought", "didnt sell it". */
const NOT_DONE = /(?:^| )(?:didnt|never|not|couldnt|wouldnt|without|wasnt)(?: (?:even|just|actually|gonna|going to|about to))* (bought|buy|buying|longed|longing|shorted|shorting|sold|sell|selling)(?! (?:the rest|half|my|out|into|off))(?: |$)/
/** A level of his own, by who marked it: "same level i had circled, 7326". */
const HIS_LEVEL = words('(?:level|spot|price|line|zone|area|one|block|ob|gap) (?:that )?(?:i|id|ive) (?:had |have |was |been )?(?:marked|circled|drew|drawn|wanted|liked|mapped|boxed|watching|waiting on|eyeing)')

/** Between a level and the side it was for: "7341 for a second short", "7301 was another long". */
const OF_IT = /^(?:for|was|is|as|=|looked like|gave)(?: (?:a|an|the|my|another|that|second|third|next|other|clean|good|perfect|easy|nice))*$/
/** After "my short": an order that never became a trade. */
const NEVER_IN = /^(?:(?:limit|order|bid|offer|entry|one|at|#p) )*(?:(?:was|got|just|only|barely|literally) )*(?:missed(?! (?:tp|target))|never (?:filled|hit|got|triggered|came|tagged)|front ?r[ua]n|not filled|unfilled|didnt (?:fill|trigger|get filled|get hit)|(?:#n|one|a|two) ticks? (?:away|short|off|shy))(?: |$)/

type Form = 'did' | 'setup' | 'limit' | 'wish' | 'level' | 'thing' | 'plain'
/** A setup or a trade named: "the 7312 long", "short at 7334", "the level at 7328", "another textbook setup". Tokens [t0, t1). */
interface Mention {
  t0: number
  t1: number
  seg: number
  form: Form
  side: Direction | null
  price: Hundredths | null
  /** An order he left there is told in its stretch: "bid 7318 for the long". */
  limit: boolean
  /** The tokens it stands on: its side, its price. */
  on: number[]
  /** The setup told before it, come back: its level is that one's. */
  again?: true
}
interface Seg {
  t0: number
  t1: number
  sentence: number
}
interface Cue {
  t0: number
  t1: number
  why: PassWhy
  firm: boolean
  back: boolean
  regret: boolean
  order: boolean
  quiet: boolean
  /** Of what he does to get in: his only when nothing of the market stands before it as who did it. */
  deed: boolean
  /** He was gone, or something of his day took him away: what set up right after it he did not take either. */
  leaves: boolean
  /** His own rule kept him out: what else says "rule" is a habit, not this day. */
  rule?: boolean
  /** Read by the words both readers know: the tokens they reach. */
  told: Set<number> | null
  /** A question of his own that he answers with a no. */
  answered?: boolean
}
interface Found extends Omit<Pass, 'keys' | 'after' | 'afterAt' | 'cue' | 'spans' | 'heading' | 'market' | 'minute' | 'tool' | 'names' | 'told'> {
  on: Set<number>
  t0: number
  cueToks: [number, number]
  /** The words that first told it, where later ones say why. */
  saidToks?: [number, number]
  segs: Set<number>
  /** The tokens of `segs` that are no part of it, where only a stretch of one belongs to it. */
  only: Set<number> | null
  head: number[] | null
  mention: Mention
  keep: boolean
  asked: boolean
}

const EMPTY: PassReading = { passes: [], held: [], alone: false, first: [] }

/** Other words of his say why he let it go; those that told it first are kept. */
function saysWhy(one: Found, why: Found['why'], cueToks: [number, number]): void {
  Object.assign(one, { why, cueToks, known: false, saidToks: one.saidToks ?? one.cueToks })
}

/** "And i just... didnt": three dots end one sentence, not three. */
function oneBreak(toks: Tok[]): Tok[] {
  let gone = 0
  let last = -1
  let words = true
  let changed = false
  const out = toks.map((tok) => {
    if (tok.sentence !== last) {
      const own = tok.kind === 'punct' && toks.every((other) => other.sentence !== tok.sentence || other.kind === 'punct')
      if (own && last >= 0) { gone++; changed = true }
      last = tok.sentence
      words = !own
    }
    return gone === 0 ? tok : { ...tok, sentence: tok.sentence - gone }
  })
  return changed || !words ? out : toks
}

/** Words without which nothing in reading/story.ts can find or change a setup let go. */
const MAY_NAME_ONE = /miss|skip|pass|let|sat|ignor|didn|did not|never|should|hesita|froze|chicken|bail|got away|same|wasn|was not/i

/** Every setup let go in his words, in the order told, each once however often he comes back to it. */
export function readPasses(text: string, context: PassContext = {}): PassReading {
  if (!/[a-z]/i.test(text)) return EMPTY
  const toks = oneBreak(context.toks ?? tokenize(text, context.speller ?? null))
  const norm = normOf(toks, context.speller)
  const known = toks === context.toks ? context.known : undefined
  let read: WhoseSpan[] | undefined
  const whoseIn = (): WhoseSpan[] => (read ??= known ? known.whose() : readWhose(text, { speller: context.speller ?? null, toks }))
  let seen: ReturnType<typeof readMarket> | undefined
  const marketIn = (): ReturnType<typeof readMarket> => (seen === undefined ? (seen = readMarket(text)) : seen)
  const took = tookByResult(toks, known?.results ?? byResult(toks), whoseIn)
  const core = readEach(text, context, toks, norm, took, whoseIn, marketIn)
  const story = core.passes.length === 0 && !MAY_NAME_ONE.test(text) ? core : putTogether(text, toks, core, {
    norm, took, otherDay, practice: saysPractice(text), written: context.written,
    notHis: whoseIn().filter((span) => span.who !== 'count' && span.who !== 'tally' && span.who !== 'crowd'),
    market: () => (marketIn()?.features ?? []).filter((feature) => feature.mode === 'seen')
  })
  if (context.day) return withAccount(story, readAccount(text, toks, norm, context.written), toks)
  // The quick box: "mes long 6915.5 too scared" is all he says, and he was not in it.
  if (context.othersOnly && story.passes.length === 0 && MAY_BE_SCARED.test(text)) {
    const account = readAccount(text, toks, norm, context.written)
    const [one, ...more] = account.told
    if (one?.scared && one.side !== null && more.length === 0) return { ...withAccount(story, account, toks), alone: true }
  }
  return story
}

/** Words without which he says of no setup that he was too scared, froze or only watched it. */
const MAY_BE_SCARED = /scare|afraid|nervous|hesita|froze|spook|chicken|puss|bitch|balls|guts|watched|too (?:slow|late)|didn|never/i

/** The sides of trades he tells by how they went ("lost one forcing a long that never set up"): he was in each of them. */
function tookByResult(toks: Tok[], results: readonly ByResult[], whoseIn: () => WhoseSpan[]): ReadonlySet<number> {
  if (results.length === 0) return new Set()
  const theirs = whoseIn().filter((span) => span.who !== 'count')
  return new Set(results.map((one) => one.side).filter((side) => {
    let [t0, t1] = [side, side + 1]
    while (t0 > 0 && toks[t0 - 1]!.sentence === toks[side]!.sentence) t0--
    while (t1 < toks.length && toks[t1]!.sentence === toks[side]!.sentence) t1++
    const own = toks.slice(t0, t1)
    return !theirs.some((span) => toks[side]!.from >= span.from && toks[side]!.to <= span.to) && !own.some((tok) => tok.raw === '?') && !otherDay(own.map((tok) => tok.w || tok.raw).join(' '))
  }))
}

/** His words as the cues read them: lower case, no apostrophes, "#p" a price, "#t" a time, "#n" any other number. */
export function normOf(toks: readonly Tok[], speller: PassContext['speller']): string[] {
  const cache = new Map<string, string>()
  const norm = toks.map((tok, i) => {
    if (tok.kind === 'word') return plain(tok, speller, cache)
    if (tok.kind === 'time') return '#t'
    if (tok.kind === 'punct') return tok.raw
    if (tok.kind === 'num' && tok.value === 0 && !tok.mark && (!tok.suffix || tok.suffix === 'r')) return 'zero'
    const next = toks[i + 1]
    const unit = next?.kind === 'word' && next.sentence === tok.sentence && UNITS.has(next.w)
    return tok.kind === 'num' && !tok.suffix && !tok.mark && !unit && inScale(tok.value) ? '#p' : tok.suffix && UNITS.has(tok.suffix) ? `#n ${tok.suffix}` : '#n'
  })
  // "Jake took the long at 9:40": somebody else's, as "he took it" is.
  for (let from = 0, k = 0; k < norm.length; k++) {
    if (toks[k]!.sentence !== toks[from]!.sentence) from = k
    if (toks[k]!.kind !== 'word' || !mayBeNamed(norm[k]!)) continue
    let to = k + 1
    while (to < toks.length && toks[to]!.sentence === toks[k]!.sentence) to++
    norm[k] = personAt(norm, k, from, to) ?? norm[k]!
  }
  // "Passed!" on a line of its own, and under it trades with how they went: the eval, and nothing he let go.
  for (const [k, word] of norm.entries()) {
    const { line } = toks[k]!
    if (word !== 'passed' || toks.some((tok, n) => tok.line === line && n !== k && (tok.kind !== 'punct' || tok.raw === ':'))) continue
    if (toks.some((tok, n) => tok.line > line && tok.line <= line + 12 && (ENDED_AS.has(norm[n]!) || (tok.kind === 'num' && /^[+-]/.test(tok.raw))))) norm[k] = 'cleared'
  }
  return theShortWay(norm, (k) => toks[k]!.sentence, (k) => toks[k]!.kind === 'num' && (toks[k]!.mark === '+' || toks[k]!.mark === '-'))
}
const ENDED_AS = set('out|won|lost|stopped|closed|covered|winner|loser')

/** Each setup let go, as its own sentences tell it. */
function readEach(text: string, context: PassContext, toks: Tok[], norm: string[], ended: ReadonlySet<number>, whoseIn: () => WhoseSpan[], marketIn: () => ReturnType<typeof readMarket>): PassReading {
  const same = (a: number, b: number): boolean => !!toks[a] && !!toks[b] && toks[a]!.sentence === toks[b]!.sentence
  const at = (k: number, from: number): string => (same(k, from) ? norm[k]! : '')

  // Each sentence as one string, and the token every character of it belongs to.
  const sentences = new Map<number, { t0: number; t1: number; line: string; tokAt: (char: number) => number }>()
  for (let i = 0; i < toks.length; ) {
    const t0 = i
    const starts: number[] = []
    let line = ''
    while (i < toks.length && toks[i]!.sentence === toks[t0]!.sentence) {
      starts.push(line.length)
      line += `${norm[i]} `
      i++
    }
    sentences.set(toks[t0]!.sentence, {
      t0, t1: i, line: line.trimEnd(),
      tokAt: (char) => {
        let k = starts.length - 1
        while (k > 0 && starts[k]! > char) k--
        return t0 + k
      }
    })
  }

  /** The word right before the no says who did not do it: price, a gap, "it". A setup or a time there is what he did not take. */
  const theMarkets = (k: number, t0: number): boolean => {
    for (let j = k - 1; j >= t0 && toks[j]!.kind !== 'punct' && !SPLIT.has(norm[j]!); j--) {
      if (BETWEEN.has(norm[j]!) || /^#/.test(norm[j]!)) continue
      return NO_ONE.has(norm[j]!)
    }
    return false
  }
  const cues: Cue[] = []
  const lines = [...sentences.values()]
  const whole = lines.map((sentence) => sentence.line).join('\n')
  const starts: number[] = []
  lines.reduce((at, sentence) => (starts.push(at), at + sentence.line.length + 1), 0)
  const unbroken = whole.replaceAll('\n', ' ')
  for (const cue of CUES) {
    for (const found of whole.matchAll(cue.find)) {
      let [n, past] = [0, lines.length]
      while (past - n > 1) {
        const mid = (n + past) >> 1
        if (starts[mid]! > found.index) past = mid
        else n = mid
      }
      const from = found.index - starts[n]!
      if (cue.deed && theMarkets(lines[n]!.tokAt(from), lines[n]!.t0)) continue
      if (/passed$/.test(found[0]) && PASSED_IT.test(unbroken)) continue
      // ("and just... no": the marks between are sentences of their own.)
      const after = lines.find((sentence, m) => m > n && /[a-z#]/.test(sentence.line))
      const next = after?.line ?? ''
      if (cue.beside && !cue.beside.test(lines[n]!.line) && !cue.beside.test(next) && !(cue.quiet && cue.beside.test(lines[n - 1]?.line ?? ''))) continue
      // The word it needs, said right after: a part of it.
      const ending = after && cue.near?.startsWith('^') ? cue.beside!.exec(next) : null
      cues.push({ t0: lines[n]!.tokAt(from), t1: ending ? after!.tokAt(ending[0].length - 1) + 1 : lines[n]!.tokAt(from + found[0].length - 1) + 1, why: cue.why, firm: !!cue.firm, back: !!cue.back, regret: !!cue.regret, order: !!cue.order, quiet: !!cue.quiet, deed: !!cue.deed, leaves: !!cue.leaves, rule: !!cue.rule, answered: !!cue.answered, told: null })
    }
  }
  const limits = lines.some((sentence) => LIMIT_WORD.test(sentence.line))
  const labelled = lines.some((sentence) => LABEL.test(sentence.line) || LIST_HEAD.test(sentence.line) || ONLY_TOOK.test(sentence.line) || STILL_IN.test(sentence.line))
  const noneSaid = NO_TRADES.test(whole) || NO_TRADE_DAY.test(whole)
  // ("skipped the 7303 long, scared after 2 losses": whether that is all he tells is still to be said.)
  const wished = lines.some((sentence) => WISHED.test(sentence.line) || WAITED.test(sentence.line) || ITS_ORDER.test(sentence.line))
  // (Nothing at all that says he let one go, or was not there for it: his words are read as they stand.)
  const signed = cues.some((cue) => cue.firm && cue.deed && !cue.back && !cue.told) || signsIn(whole).his > 0
  if (cues.length === 0 && context.othersOnly && !limits && !labelled && !noneSaid && !wished && !signed && !text.includes('?') && !NOT_HIS.test(whole) && !EARLIER_RESULT.test(text)) return EMPTY
  const known = context.prices ?? []
  const named = toks.map((tok) => (tok.kind === 'word' ? INSTRUMENTS.get(tok.w) : undefined)).find((key) => key !== undefined) ?? context.instrument ?? null
  const facts = allFacts(toks, levelOf(toks, known, named === null ? null : /NQ/.test(named) ? 'NQ' : 'ES'))
  for (const gone of letGoIn(toks, facts)) {
    // "Skipped over the fvg": what price did.
    if (/^skip/.test(norm[gone.at]!) && norm[gone.at + gone.length] === 'over') continue
    const line = norm.slice(gone.at, gone.at + gone.length).join(' ')
    // ("Missed the long. swept the low by 2 points": by how much price took the low.)
    const rest = norm.slice(gone.at + gone.length, gone.at + gone.length + 12).filter((_, n) => toks[gone.at + gone.length + n]!.sentence === toks[gone.at]!.sentence).join(' ').replace(/(?<![^ ])(?:swept|sweeping|raided|took out|ran|broke|cleared|poked|pierced|dipped) .*/, '')
    const why: PassWhy = /fill|limit|order|bid|offer/.test(line) || (/^missed/.test(line) && /(?:^| )by (?:(?:a|one|two|three|like|just) )?(?:#n )?(?:ticks?|pts?|points?|hair)/.test(rest)) ? 'noFill' : /^(?:skipped|passed|i passed|sat|stayed|cancell?ed)/.test(line) ? 'choice' : 'said'
    const had = cues.find((cue) => cue.told && cue.t0 === gone.at)
    // The words both readers always knew stand for themselves: no second cue for the same deed.
    for (let n = cues.length - 1; n >= 0; n--) if (cues[n]!.deed && !cues[n]!.told && cues[n]!.t0 === gone.at) cues.splice(n, 1)
    if (had) gone.toks.forEach((k) => had.told!.add(k))
    else cues.push({ t0: gone.at, t1: gone.at + gone.length, why, firm: true, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: new Set(gone.toks) })
  }
  if (cues.length === 0 && !limits && !labelled && !noneSaid && !wished && !signed) return EMPTY
  // The words that say most come first where two cues share them; then those that say more than that he did not take it.
  cues.sort((a, b) => a.t0 - b.t0 || Number(a.back) - Number(b.back) || Number(!!a.told) - Number(!!b.told) || b.t1 - a.t1)
  const cueTok = new Set<number>()
  for (const cue of cues) if (!cue.back) for (let k = cue.t0; k < cue.t1; k++) cueTok.add(k)

  // ---- segments: a sentence cut at its marks and at "but", "then", "so", "and i ..."
  const segs: Seg[] = []
  const segOf: number[] = []
  // "chased it after i missed the 6903 entry": what stands before "after" is not said of the setup let go, when that one is
  // named after its cue and nothing before names one.
  const names = (from: number, to: number): boolean => {
    for (let j = from; j < to; j++) if (norm[j] === 'long' || norm[j] === 'short' || (toks[j]!.kind === 'num' && inScale(toks[j]!.value))) return true
    return false
  }
  const opensLetGo = (k: number, t0: number, end: number): boolean => {
    if (!AFTER_WHICH.has(norm[k]!) || norm[k + 1] !== 'i' || names(t0, k)) return false
    let last = k + 2
    while (last < end && last < k + 5 && !cueTok.has(last)) last++
    if (!cueTok.has(last)) return false
    while (cueTok.has(last)) last++
    let stop = last
    while (stop < end && !(toks[stop]!.kind === 'punct' && /^[,;:–—()-]$/.test(norm[stop]!))) stop++
    return names(last, stop)
  }
  for (const sentence of sentences.values()) {
    let t0 = sentence.t0
    const close = (end: number): void => {
      if (end > t0) segs.push({ t0, t1: end, sentence: toks[t0]!.sentence })
      t0 = end
    }
    for (let k = sentence.t0; k < sentence.t1; k++) {
      const word = norm[k]!
      if (toks[k]!.kind === 'punct' && /^[,;:–—()-]$/.test(word)) close(k + 1)
      else if (k > t0 && toks[k]!.kind === 'word' && (SPLIT.has(word) || (word === 'and' && !AND_ONE_MORE.has(at(k + 1, k)) && !/^#/.test(at(k + 1, k)))) && !(cueTok.has(k) && cueTok.has(k - 1))) close(k)
      else if (k > t0 && opensLetGo(k, t0, sentence.t1)) close(k)
    }
    close(sentence.t1)
  }
  segs.forEach((seg, index) => { for (let k = seg.t0; k < seg.t1; k++) segOf[k] = index })
  const lineOf = (from: number, to: number): string => norm.slice(from, to).join(' ')

  // ---- a trade he took, told at a token: 2 when it is said of what was just told ("took it", "got in")
  const denied = (k: number, back = 4): boolean => {
    for (let j = k - 1; j >= segs[segOf[k]!]!.t0 && j >= k - back; j--) if (NOT_FACT.has(norm[j]!) && (!cueTok.has(j) || /^(?:would|could|should)/.test(norm[j]!))) return true
    return false
  }
  const number = (k: number, from: number): boolean => /^#[pnt]/.test(at(k, from))
  const markets = (k: number): boolean => MARKET.has(at(k, k + 1)) || ['that', 'they', 'which'].includes(at(k, k + 1))
  /**
   * What he took, caught or grabbed at `k` is a trade, or a part of one: called so before the words turn to where, when or why. "Took one
   * look at the 7304 long", "took too long to decide", "took a screenshot" and "took the dog out" name none.
   */
  const takesOne = (k: number): boolean => {
    const end = Math.min(segs[segOf[k]!]!.t1, k + 10)
    for (let j = k + 1; j < end; j++) {
      const word = norm[j]!
      if (word === 'me') return ['out', 'for', 'in'].includes(at(j + 1, k))
      if (word === '#n' && /^(?:min|mins|minutes?|candles?|tries|hours?|hrs?|seconds?|secs?|days?|weeks?|years?)$/.test(at(j + 1, k))) return false
      if (['it', 'that', 'this'].includes(word) && at(j + 1, k) === 'as') return false
      if (/^#/.test(word) || TAKEN_THING.has(word) || INSTRUMENTS.has(word)) return true
      if (sideAt.has(j)) return true
      if (toks[j]!.kind === 'punct' || TO_WHERE.has(word)) return j === k + 1 ? ['at', '@', 'from', 'again', 'early', 'late', ',', '.'].includes(word) || toks[j]!.kind === 'punct' : SOME_OF.has(norm[j - 1]!)
    }
    return end === k + 1 || SOME_OF.has(norm[end - 1]!)
  }
  /** "The long off 7301 paid 5r", "that short hit tp": what became of a setup named as a thing, whoever was in it. */
  const itsDoing = (k: number): boolean => {
    let j = segs[segOf[k]!]!.t0
    while (j < k && AND_SO.has(norm[j]!)) j++
    if (!['the', 'that', 'this', 'those', 'these'].includes(norm[j]!)) return false
    const own = lineOf(j, k)
    return /(?:^| )(?:long|short|longs|shorts|setup|entry|level|one)(?: |$)/.test(own) && !/(?:^| )(?:i|im|me|my|mine|we|took|got|shorted|longed|bought|sold|entered)(?: |$)/.test(own) && !/^[^ ]+ (?:for )?(?:me|my)(?: |$)/.test(lineOf(k, k + 4))
  }
  const verdicts: Array<0 | 1 | 2 | undefined> = []
  /** "Left it alone like a fool, target 9 min later": how the one he let go went, in the same breath and with no other side between. */
  const wentOn = (k: number): boolean => {
    const cue = cues.findLast((one) => one.firm && !one.back && one.t1 <= k && toks[one.t0]!.sentence === toks[k]!.sentence)
    return !!cue && !norm.slice(cue.t1, k).some((word, n) => !cue.told?.has(cue.t1 + n) && (/^(?:long|short|and|but|then|i|my|took)$/.test(word) || word === '#p'))
  }
  /** Sentences that say he was not in it: what "hit tp" there is the market's. */
  const notIn = new Set(cues.filter((cue) => NOT_IN.test(lineOf(cue.t0, cue.t1))).map((cue) => toks[cue.t0]!.sentence))
  const did = (k: number): 0 | 1 | 2 => (verdicts[k] ??= taken(k))
  const taken = (k: number): 0 | 1 | 2 => {
    if (ended.has(k)) return 1
    if (cueTok.has(k)) return 0
    const tok = toks[k]!
    const word = norm[k]!
    // "Shouldve cut it at 7336", "didnt move my stop": what he did not do with it, he could only do in it.
    if (tok.kind === 'word' && SHOULD_MANAGE.test(lineOf(Math.max(segs[segOf[k]!]!.t0, k - 3), k + 4))) return 2
    const next = at(k + 1, k)
    const before = at(k - 1, k)
    if (tok.kind === 'num') {
      const signed = ['+', '-', '−'].includes(tok.mark) || (tok.mark === '$' && /^[+\-−]$/.test(before))
      // ("+21 without me", "+40 in 20 min": how far it went.)
      // "I said nah looks heavy. +22": how far it went after he had let it go.
      const own = sentences.get(tok.sentence)!
      if (signed && k <= own.t0 + 1 && own.t1 - k <= 5 && cues.some((cue) => cue.firm && !cue.back && !cue.told && toks[cue.t0]!.sentence === tok.sentence - 1)) return 0
      return signed && !denied(k) && !markets(k - 1) && !WITHOUT_HIM.test(lineOf(k + 1, k + 6)) ? 1 : 0
    }
    if (tok.kind !== 'word') return 0
    switch (word) {
      case 'shorted': case 'longed': case 'entered': case 'reentered': case 'covered': case 'exited': case 'scalped': case 'scaled': case 'trimmed': case 'trailed': case 'flattened': case 'bought': case 'sold':
        if (['off', 'into', 'above', 'below'].includes(next)) return 0
        // "Sold the idea of it to myself".
        if (/^(?:sold|bought) (?:me |myself )?(?:(?:on|the|that|this) )+(?:idea|story|narrative|hype|bias)(?: |$)/.test(lineOf(k, k + 5))) return 0
        return denied(k) || !hisTaking(toks, k) ? 0 : 1
      case 'took': case 'caught': case 'grabbed':
        // "If i just let the limit sit. took it off at 9:40": the order.
        if (word === 'took' && ['it', 'that'].includes(next) && ['off', 'down', 'out'].includes(at(k + 2, k)) && norm.slice(sentences.get(tok.sentence - 1)?.t0 ?? sentences.get(tok.sentence)!.t0, k).some((one) => LIMITS.has(one))) return 0
        if (['out', 'off', 'too', 'over', 'forever', 'liquidity', 'a while', 'nothing', 'none', 'zero', 'neither', 'no'].includes(next) || (next === ':' && ['zero', 'none', 'nothing', 'no'].includes(at(k + 2, k))) || (word === 'took' && tookNoTrade(toks, k)) || denied(k) || !hisTaking(toks, k)) return 0
        if (!takesOne(k)) return 0
        return ['it', 'that', 'this'].includes(next) ? 2 : 1
      // "so chased it at 6909", "then fomod in", "forced a long": a trade, and a mistake he names it by.
      case 'chased': case 'forced': case 'fomod': case 'fomoed': case 'jumped':
        if (denied(k) || !hisTaking(toks, k)) return 0
        return number(k + 1, k) || ['long', 'short', 'in', 'into', 'at', '@'].includes(next) || (['chased', 'forced'].includes(word) && ['it', 'a', 'one', 'the', 'that', 'another'].includes(next)) ? 1 : 0
      case 'revenge':
        return !denied(k) && (['long', 'short', 'traded', 'longed', 'shorted'].includes(next) || (next === 'trade' && (number(k + 2, k) || ['at', '@', 'long', 'short'].includes(at(k + 2, k))))) ? 1 : 0
      case 'got':
        if (denied(k) || !hisTaking(toks, k)) return 0
        if (/^got (?:(?:it|one) (?:on|at|later|there|second|off|#p|#t)|the (?:retest|reentry|second|next|2nd))(?: |$)/.test(lineOf(k, k + 4))) return 2
        if (['in', 'filled', 'long', 'short'].includes(next) && !(next === 'in' && ['a', 'the', 'trouble', 'my'].includes(at(k + 2, k)))) return 2
        return ['stopped', 'out'].includes(next) ? 1 : 0
      // "Finally pressed sell at 7338", "clicked it", "sent it", "pulled the trigger".
      case 'clicked': case 'pressed': case 'smashed': case 'fired': case 'sent': case 'pulled':
        if (denied(k) || !hisTaking(toks, k)) return 0
        if (word === 'pulled') return /^pulled (?:the )?trigger(?: |$)/.test(lineOf(k, k + 3)) ? 2 : 0
        if (['fired', 'sent'].includes(word)) return next === 'it' && !GONE_AFTER.has(at(k + 2, k)) ? 2 : ['long', 'short'].includes(next) ? 1 : 0
        return ['it', 'buy', 'sell', 'in', 'long', 'short', 'that', 'the', 'at'].includes(next) ? 2 : 0
      case 'filled':
        // "Filled out a form", "got filled in on what happened".
        if (['out', 'up'].includes(next) || (next === 'in' && at(k + 2, k) === 'on')) return 0
        return !denied(k) && (number(k + 1, k) || ['at', '@', 'me'].includes(next) || ['got', 'finally', 'was', 'i'].includes(before)) ? 2 : 0
      case 'stopped':
        if (/ing$/.test(next)) return 0
        // "The 7344 short stopped being an option", "got stopped by a cop".
        if (['being', 'by', 'looking', 'working', 'caring', 'to', 'in'].includes(next)) return 0
        return !denied(k) && (next === '' || number(k + 1, k) || ['out', 'at', '@', 'me', 'myself'].includes(next) || (next === 'for' && (number(k + 2, k) || ['a', 'be'].includes(at(k + 2, k)))) || ['got', 'was', 'and'].includes(before) || toks[k + 1]?.kind === 'punct') ? 1 : 0
      case 'closed':
        // "Had the ticket ready, closed it like a coward": the ticket, the laptop.
        if (OF_THE_SCREEN.test(lineOf(sentences.get(tok.sentence)!.t0, k + 4)) && !number(k + 1, k)) return 0
        return !denied(k) && hisTaking(toks, k) && (number(k + 1, k) || ['it', 'at', '@', 'half', 'out', 'them', 'early', 'manually', 'by'].includes(next)) ? 1 : 0
      case 'out':
        // ("mes 7304 long 7311 out")
        if (number(k + 1, k) || (before === '#p' && (next === '' || toks[k + 1]?.kind === 'punct'))) return 1
        if (['at', '@', 'for', 'around'].includes(next) && (number(k + 2, k) || (next === 'for' && ['a', 'be'].includes(at(k + 2, k)) && LOSSES.has(at(k + 3, k))))) return 1
        if (['at', 'for'].includes(next) && ['be', 'breakeven', 'even', 'flat', 'entry', 'scratch'].includes(at(k + 2, k))) return 1
        return ['be', 'breakeven', 'flat', 'even', 'early'].includes(next) || (['got', 'im', 'was', 'all'].includes(before) && !['of', 'with', 'for', 'at', 'on', 'eating', 'getting'].includes(next)) ? 1 : 0
      case 'in':
        // "my order was in at 7417", "bid was in, never tapped": the order is in, not he.
        if (['was', 'is', 'sat', 'still', 'already'].includes(before) && norm.slice(segs[segOf[k]!]!.t0, k).some((one) => LIMITS.has(one))) return 0
        // "Price sat in 7308-7319": the range it was in.
        if (next === '#p' && (/^(?:[-–—]|to)$/.test(at(k + 2, k)) && at(k + 3, k) === '#p' && norm.slice(segs[segOf[k]!]!.t0, k).some((one) => MARKET.has(one)))) return 0
        if (['#p'].includes(next) || (['at', '@', 'from'].includes(next) && at(k + 2, k) === '#p')) return 1
        if (!['im', 'was', 'already', 'still', 'finally'].includes(before) || denied(k)) return 0
        return next === '' || toks[k + 1]?.kind === 'punct' || ['it', 'already', 'from', 'with', 'long', 'short', 'now', 'one'].includes(next) || (['the', 'a', 'my', 'that'].includes(next) && ['long', 'short', 'trade', 'position'].includes(at(k + 2, k))) ? 2 : 0
      case 'for':
        if (['ran', 'went', 'good', 'dropped', 'waiting', 'looking', 'would', 'been', 'ripped'].includes(before)) return 0
        return LOSSES.has(next === 'a' || next === 'the' ? at(k + 2, k) : next) && !denied(k) ? 1 : 0
      case 'hit':
        if (notIn.has(tok.sentence) || wentOn(k) || /^hit (?:[^ ]+ ){1,3}(?:without me|w o me|no me)(?: |$)/.test(lineOf(k, k + 7))) return 0
        if (hisTaking(toks, k) && !denied(k) && ['the', 'a', 'that', 'another'].includes(next) && /^hit (?:the|a|that|another) (?:#p )?(?:long|short)(?: |$)/.test(lineOf(k, k + 5))) return 1
        if (['stop', 'sl', 'be'].includes(next === 'my' || next === 'the' ? at(k + 2, k) : next)) return next === 'the' || denied(k) ? 0 : 1
        if (['tp', 'tp1', 'tp2', 'target'].includes(next === 'my' || next === 'the' ? at(k + 2, k) : next)) return itsDoing(k) || markets(k - 1) || denied(k) || ['and', 'then'].includes(before) ? 0 : 1
        return 0
      // "7340 short, 7331 cover", "short 7340. cover 7331".
      case 'cover': case 'exit':
        return (before === '#p' && (next === '' || toks[k + 1]?.kind === 'punct')) || (word === 'cover' && next === '#p' && (before === '' || toks[k - 1]?.kind === 'punct' || before === 'and')) ? 1 : 0
      case 'tp': case 'stop': case 'sl':
        return next === 'hit' && !denied(k) && !notIn.has(tok.sentence) ? 1 : 0
      // "gave it all back", "never moved to be", ", be": of a trade that was on.
      case 'gave':
        return /^gave (?:it |them )?(?:all |most of it |half |some )?back(?: |$)/.test(lineOf(k, k + 6)) && !markets(k - 1) ? 1 : 0
      case 'move': case 'moved': case 'moving':
        return /^mov(?:e|ed|ing) (?:it |(?:my |the )?(?:stop|sl) )?(?:to|into) (?:be|breakeven|even)(?: |$)/.test(lineOf(k, k + 6)) && !markets(k - 1) ? 1 : 0
      case 'be': case 'breakeven':
        return (next === '' || toks[k + 1]?.kind === 'punct') && (before === '' || (toks[k - 1]?.kind === 'punct' && /^[,;–—-]$/.test(before))) ? 1 : 0
      // "7304 long yes": of two he named, the one he took.
      case 'yes': case 'yep':
        return (next === '' || toks[k + 1]?.kind === 'punct') && NAMED_RIGHT_BEFORE.test(`${lineOf(Math.max(0, k - 5), k)} `) ? 1 : 0
      case 'cut':
        return ['it', 'the', 'my', 'half', 'them'].includes(next) && hisTaking(toks, k) ? 1 : 0
      case 'paid': case 'made': case 'banked': case 'netted':
        return !itsDoing(k) && !denied(k) && (next === 'me' || (/^#[nt]/.test(next) && hisTaking(toks, k) && !markets(k - 1))) ? 1 : 0
      case 'held': case 'holding':
        // "7305 held for the third time": the level did.
        if (before === '#p') return 0
        // "Held to the tick": the level did.
        if (next === 'to' && !(number(k + 2, k) || ['be', 'breakeven', 'target', 'tp', 'my', 'full'].includes(at(k + 2, k)) || (at(k + 2, k) === 'the' && ['target', 'close', 'end', 'bell', 'stop'].includes(at(k + 3, k))))) return 0
        return ['it', 'for', 'to', 'the', 'my', 'thru', 'through', 'till', 'until', 'on'].includes(next) && hisTaking(toks, k) && !denied(k) ? 1 : 0
      case 'partials': case 'runner': case 'runners': case 'drawdown': case 'underwater':
        return denied(k) ? 0 : 1
      case 'trades': case 'scalps':
        // "then 6-7 trades in the window": what he did take, however he counts it.
        // ("Already hit my 2 trades": his limit, whatever he took.)
        return /^#n/.test(before) && toks[k - 1]!.value > 0 && !['next', 'last', 'other', 'first', 'my', 'max', 'hit', 'the', 'only'].includes(at(k - 2, k)) && !denied(k) ? 1 : 0
      case 'against':
        return next === 'me' ? 1 : 0
      case 'my':
        // "I had 7313 as my long": what he had it down as.
        if (before === 'as') return 0
        if (['position', 'stop', 'stops', 'sl', 'runner', 'trade', 'size', 'partials'].includes(next)) return denied(k) || ['wouldve', 'have'].includes(before) || WOULD.has(at(k + 2, k)) ? 0 : 1
        // ("There goes my short", "7339 rejected, my short": the one he was waiting for.)
        if (['long', 'short'].includes(next)) return ['was', 'is', 'thats', 'theres', 'goes', 'went'].includes(before) || ['setup', 'limit', 'idea', 'order', 'entry'].includes(at(k + 2, k)) || (k === segs[segOf[k]!]!.t0 && k + 2 >= segs[segOf[k]!]!.t1) ? 0 : 1
        return ['tp', 'target'].includes(next) && !['hit', 'to', 'at', 'was'].includes(before) ? 1 : 0
      default:
        return 0
    }
  }

  // ---- what he names
  const mentions: Mention[] = []
  const cued = new Set(cues.map((cue) => toks[cue.t0]!.sentence))
  const sideAt = new Map<number, Direction>()
  for (const fact of facts) if (fact.kind === 'side' && fact.strong && !/s$/.test(norm[fact.tok]!)) sideAt.set(fact.tok, fact.value)
  // "outta that short up at 7329", "on that long at 7318": a side after "that", where nothing makes it a length ("waited that long").
  norm.forEach((word, k) => {
    if ((word !== 'short' && word !== 'long') || at(k - 1, k) !== 'that' || sideAt.has(k) || NOT_A_SIDE.has(at(k + 1, k))) return
    if (THAT_ONE.has(at(k - 2, k)) || THAT_ONE_AFTER.has(at(k + 1, k)) || (word === 'short' ? !NOT_ONE.has(at(k + 1, k)) : CALLS.has(at(k + 1, k)))) sideAt.set(k, word)
  })
  // "7340 rejected for the short while i was in the shower": not a short while.
  norm.forEach((word, k) => {
    if ((word === 'long' || word === 'short') && !sideAt.has(k) && at(k + 1, k) === 'while' && (at(k - 1, k) === '#p' || DETERMINERS.has(at(k - 1, k))) && !['a', 'any', 'no', 'every'].includes(at(k - 1, k)) && /^(?:i|im|my|price|it|the|we|they|nq|es|mes|mnq|\S+ing)$/.test(at(k + 2, k))) sideAt.set(k, word)
  })
  // "The one decent long all day": one of the day's.
  norm.forEach((word, k) => {
    if ((word === 'long' || word === 'short') && !sideAt.has(k) && /^of (?:the|my|today|this) ?(?:whole )?(?:day|week|morning|session|month|year|afternoon)?(?: |$)/.test(lineOf(k + 1, k + 5)) && [1, 2, 3, 4].some((back) => DETERMINERS.has(at(k - back, k)))) sideAt.set(k, word)
  })
  // "Longs from 7318, my whole plan": one setup, for all its plural.
  norm.forEach((word, k) => {
    if ((word === 'longs' || word === 'shorts') && ['at', 'from', 'off'].includes(at(k + 1, k)) && at(k + 2, k) === '#p') sideAt.set(k, word === 'longs' ? 'long' : 'short')
  })
  // "Wanted shorts all morning": the setup he was after, however many.
  norm.forEach((word, k) => {
    if ((word === 'longs' || word === 'shorts') && !sideAt.has(k) && /(?:^| )(?:wanted|want|(?:looking|look|looked|waiting|waited|wait|hunting|ready|set up|only|all) for|stalking|stalked|hunting|was after|needed|eyeing|liked|saw|seen|missed|skipped|passed on)(?: (?:the|my|some|only|a few|clean|easy|those))* $/.test(`${lineOf(Math.max(sentences.get(toks[k]!.sentence)!.t0, k - 5), k)} `)) sideAt.set(k, word === 'longs' ? 'long' : 'short')
  })
  // "The script printed a sell at the high", "got a buy alert at 7311": the side of what was called.
  norm.forEach((word, k) => {
    if ((word !== 'buy' && word !== 'sell') || sideAt.has(k)) return
    const called = ['alert', 'signal', 'call', 'setup', 'trigger', 'arrow'].includes(at(k + 1, k)) || (['a', 'the', 'another', 'that', 'its'].includes(at(k - 1, k)) && CALLED.test(lineOf(Math.max(segs[segOf[k]!]!.t0, k - 5), k)) && !['button', 'side', 'off', 'limit', 'order', 'stop', 'wall', 'program'].includes(at(k + 1, k)))
    // "If i just hit buy at 7305".
    const button = ['hit', 'press', 'click', 'smash', 'pressed', 'clicked', 'smashed', 'pressing', 'clicking', 'hitting'].includes(at(k - 1, k))
    if (called || button) sideAt.set(k, word === 'buy' ? 'long' : 'short')
  })
  // "No short at 7331 for me": the side of the one he let go.
  norm.forEach((word, k) => {
    if ((word === 'long' || word === 'short') && at(k - 1, k) === 'no' && cues.some((cue) => cue.firm && cue.t0 === k - 1 && cue.t1 > k)) sideAt.set(k, word)
  })
  const priceAt = (k: number): boolean => norm[k] === '#p'
  const price = (k: number): Hundredths => Math.round(toks[k]!.value * 100)
  const itsLevel = (k: number): boolean => {
    // "Took out the highs at 7346 and died", "dip to 7315 was the gift": where it turned.
    if (TURNED_AT.test(lineOf(segs[segOf[k]!]!.t0, k + 1))) return true
    let j = k - 1
    while (j >= segs[segOf[k]!]!.t0 && TO_NUMBER.has(norm[j]!)) j--
    return !(j >= segs[segOf[k]!]!.t0 && NOT_ITS_LEVEL.has(norm[j]!) && !cueTok.has(j))
  }
  segs.forEach((seg, index) => {
    const sides: number[] = []
    for (let k = seg.t0; k < seg.t1; k++) if (sideAt.has(k)) sides.push(k)
    const used = new Set<number>()
    sides.forEach((k, n) => {
      const last = n > 0 ? sides[n - 1]! + 1 : seg.t0
      const until = sides[n + 1] ?? seg.t1
      // "the clean 5m fvg long", "that 7337.5 short": back to its "the".
      let lead = k - 1
      while (lead >= last && lead >= k - 7 && (/^#/.test(norm[lead]!) || DESCRIBES.has(norm[lead]!) || INSTRUMENTS.has(norm[lead]!))) lead--
      // "a perfcet short", "the damn midday short": whatever stands between, as long as it only tells which one.
      let first = lead
      if (first >= last && !DETERMINERS.has(norm[first]!)) while (first >= last && first >= lead - 2 && toks[first]!.kind === 'word' && !NOT_BETWEEN.has(norm[first]!) && !LEVEL_WORDS.has(norm[first]!) && !DETERMINERS.has(norm[first]!)) first--
      if (first >= last && DETERMINERS.has(norm[first]!) && norm[first] !== 'no') lead = first
      const determined = lead >= last && DETERMINERS.has(norm[lead]!)
      const t0 = determined ? lead : lead + 1
      const own: number[] = []
      for (let j = t0; j < k; j++) if (priceAt(j) && !used.has(j) && itsLevel(j)) own.push(j)
      if (own.length === 0) for (let j = k + 1; j < until && own.length === 0; j++) if (priceAt(j) && itsLevel(j)) own.push(j)
      if (own.length === 0) for (let j = last; j < t0 && own.length === 0; j++) if (priceAt(j) && !used.has(j) && (itsLevel(j) || (OF_IT.test(lineOf(j + 1, t0)) && !/^(?:stop|stops|sl|tp|tp1|tp2|target|out)$/.test(at(j - 1, j))))) own.push(j)
      // "wanted the short, 7346": the level alone in the next stretch.
      const next = segs[index + 1]
      if (own.length === 0 && n === sides.length - 1 && next && next.sentence === seg.sentence && (priceAt(next.t0) || (norm[next.t0] === 'at' && priceAt(next.t0 + 1)))) {
        const j = priceAt(next.t0) ? next.t0 : next.t0 + 1
        if (![...Array(next.t1 - next.t0).keys()].some((offset) => sideAt.has(next.t0 + offset) || did(next.t0 + offset) > 0)) own.push(j)
      }
      // "swept into the 1h gap, 7345, short": or alone in the one before.
      const prior = segs[index - 1]
      if (own.length === 0 && n === 0 && prior && prior.sentence === seg.sentence && k === seg.t0 && priceAt(prior.t1 - 2) && prior.t1 - prior.t0 <= 3 && did(prior.t0) === 0 && itsLevel(prior.t1 - 2) && !mentions.some((mention) => mention.side !== null && mention.on.includes(prior.t1 - 2))) own.push(prior.t1 - 2)
      own.forEach((j) => used.add(j))
      const word = norm[k]!
      const before = at(t0 - 1, k)
      const near = at(k - 1, k)
      const after = at(k + 1, k)
      const line = lineOf(last, k)
      // "My bias was long": how he leaned, no setup and no trade.
      if (/(?:^| )(?:bias|lean|leaning|leaned)(?: (?:was|is|still|all|day|strong|strongly))*$/.test(line.trimEnd())) return
      let form: Form = 'plain'
      if (ended.has(k)) form = 'did'
      else if (/ed$/.test(word)) form = cueTok.has(k) || denied(k) || !hisTaking(toks, k) ? 'wish' : 'did'
      else if (near === 'to' || (['go', 'going'].includes(near) && at(k - 2, k) === 'to')) form = 'wish'
      else if (WISHES.test(`${line} `) && !determined) form = 'wish'
      else if (near === 'my' && /(?:^| )had #p (?:as|for|marked as|marked for) my$/.test(lineOf(last, k))) form = 'setup'
      else if (near === 'my') form = NEVER_IN.test(lineOf(k + 1, k + 9)) ? 'limit' : ['setup', 'limit', 'idea', 'order', 'entry'].includes(after) || ['was', 'is', 'thats', 'theres'].includes(at(k - 2, k)) ? 'setup' : 'did'
      else if (IS_ONE.has(near) && !denied(k)) form = 'did'
      else if (SETUP_NOUNS.has(after) || after === 'set' || after === 'idea' || (CALLS.has(after) && after !== 'trade')) form = 'setup'
      else if (!determined && (norm.slice(t0, k).some((one) => PRAISED.has(one)) || (near === '+' && at(k - 2, k) === 'a'))) form = 'setup'
      else if (determined) form = HAS_ONE.has(before) && !denied(t0) && !cueTok.has(t0 - 1) ? 'did' : 'setup'
      // "Froze on nq short", "hesitated on mes long at 7308": straight after what he says of it, with no "the" at all.
      else if (['on', 'with', 'for', 'about'].includes(before) && cues.some((cue) => cue.t1 === t0 || cue.t1 === t0 - 1)) form = 'setup'
      else if (norm.slice(last, k).some((one) => LIMITS.has(one)) || (LIMITS.has(after))) form = 'limit'
      else if (norm.slice(last, t0).some((one, offset) => SEEN.has(one) && !cueTok.has(last + offset))) form = 'setup'
      else if (own.length > 0 && own[0]! < k) form = 'setup'
      // "One short 7329 to 7320": told with where it went, whatever he stayed out of before it.
      const joined = own.some((j) => ['to', '>', '-', '–', '—', 'into'].includes(at(j + 1, j)) && same(j + 2, j) && priceAt(j + 2) && !/^(?:long|short)$/.test(at(j + 3, j)))
      if (joined && (form === 'plain' || (form === 'setup' && determined && ['one', 'a', 'an', 'another'].includes(norm[lead]!))) && !cues.some((cue) => (cue.t0 >= seg.t0 && cue.t0 < k) || ((cue.firm || cue.told !== null) && cue.t0 > k && toks[cue.t0]!.sentence === seg.sentence))) form = 'did'
      if (['plain', 'setup'].includes(form) && !did(Math.max(seg.t0, t0 - 1)) && WAS_THERE.test(` ${lineOf(k + 1, sentences.get(seg.sentence)!.t1)}`)) form = 'setup'
      mentions.push({ t0, t1: Math.max(k + 1, ...own.map((j) => j + 1)), seg: index, form, side: sideAt.get(k)!, price: own.length > 0 ? price(own[0]!) : null, limit: norm.slice(seg.t0, seg.t1).some((one) => LIMITS.has(one)), on: [k, ...own] })
    })
    if (sides.length > 0) return
    // "Came right back to that same level and i passed": the one told before it, once more.
    const again = SAME_ONE.exec(lineOf(seg.t0, seg.t1))
    const first = again ? mentions.findLast((mention) => mention.price !== null && mention.side !== null) : undefined
    // "It came back to 7303, same idea, and i was too annoyed": the side of the one before, at the price said here.
    const here = again && first ? Array.from({ length: seg.t0 - sentences.get(seg.sentence)!.t0 }, (_, n) => sentences.get(seg.sentence)!.t0 + n).filter((j) => priceAt(j) && itsLevel(j)) : []
    if (again && first && here.length === 1 && price(here[0]!) !== first.price && !mentions.some((mention) => mention.side !== null && mention.on.includes(here[0]!))) {
      const k = seg.t0 + (lineOf(seg.t0, seg.t1).slice(0, again.index).match(/ /g)?.length ?? 0)
      const at = mentions.findIndex((mention) => mention.on.includes(here[0]!))
      if (at >= 0) mentions.splice(at, 1)
      mentions.push({ t0: here[0]!, t1: k + again[0].split(' ').length, seg: index, form: 'setup', side: first.side, price: price(here[0]!), limit: false, on: [here[0]!, k] })
      return
    }
    if (again && first && !Array.from({ length: seg.t1 - seg.t0 }, (_, n) => seg.t0 + n).some(priceAt)) {
      const k = seg.t0 + (lineOf(seg.t0, seg.t1).slice(0, again.index).match(/ /g)?.length ?? 0)
      mentions.push({ t0: k, t1: k + again[0].split(' ').length, seg: index, form: 'setup', side: first.side, price: first.price, limit: false, on: [k], again: true })
      return
    }
    // No side: a level ("had the level at 7328", "7211 bounce"), or a setup by its name.
    const sentence = sentences.get(seg.sentence)!
    const levelish = norm.slice(seg.t0, seg.t1).some((word) => LEVEL_WORDS.has(word) || SETUP_NOUNS.has(word)) || NAMES.test(lineOf(seg.t0, seg.t1)) || THERE_WAS_ONE.test(lineOf(seg.t0, seg.t1))
    for (let k = seg.t0; k < seg.t1; k++) {
      if (!priceAt(k) || !itsLevel(k) || mentions.some((mention) => mention.on.includes(k))) continue
      const limit = norm.slice(seg.t0, k).some((word) => LIMITS.has(word))
      mentions.push({ t0: k, t1: k + 1, seg: index, form: limit ? 'limit' : levelish ? 'level' : 'plain', side: null, price: price(k), limit, on: [k] })
      return
    }
    // A setup by its name alone counts only beside a cue.
    if (![0, 1, 2, 3].some((more) => cued.has(seg.sentence + more))) return
    const name = NAMES.exec(lineOf(seg.t0, seg.t1))
    const noun = norm.slice(seg.t0, seg.t1).findIndex((word) => SETUP_NOUNS.has(word))
    if (!name && noun < 0) return
    let k = seg.t0 + noun
    if (noun < 0) {
      const base = sentence.line.indexOf(name![0], 0)
      k = Math.min(Math.max(sentence.tokAt(Math.max(0, base)), seg.t0), seg.t1 - 1)
    }
    mentions.push({ t0: k, t1: k + 1, seg: index, form: 'thing', side: null, price: null, limit: false, on: [k] })
  })
  // "No position when 7301 got tapped, that was the long", "7339 rejected, my short", "7303 was the spot. long.": the level first, and
  // then which side it was for.
  for (const mention of [...mentions]) {
    if (mention.side === null || mention.price !== null) continue
    const seg = segs[mention.seg]!
    const before = lineOf(sentences.get(seg.sentence)!.t0, mention.t0)
    const ends = mention.t1 >= sentences.get(seg.sentence)!.t1 || toks[mention.t1]?.kind === 'punct'
    const alone = ends && mention.t0 === seg.t0 && mention.t1 - mention.t0 <= 2
    if (!(SAYS_WHICH.test(before) || SAYS_WHICH.test(`${before} ${norm[mention.t0]}`) || alone)) continue
    const level = mentions.filter((one) => one.t0 < mention.t0 && one !== mention).pop()
    if (!level || level.side !== null || level.price === null || segs[level.seg]!.sentence < seg.sentence - 1 || Array.from({ length: mention.t0 - level.t1 }, (_, n) => level.t1 + n).some((k) => did(k) > 0)) continue
    Object.assign(mention, { t0: level.t0, seg: level.seg, price: level.price, limit: mention.limit || level.limit, on: [...mention.on, ...level.on], form: 'setup' })
    mentions.splice(mentions.indexOf(level), 1)
  }
  /** A setup or a trade, never a bare price of the tape ("price turned at 7416.25"). */
  const isNamed = (mention: Mention): boolean => mention.side !== null || (mention.price !== null && mention.form !== 'plain')
  // "mnq short at 26180, had it marked": told as a trade is, and then as one he was waiting for.
  for (const mention of mentions) {
    const { sentence } = segs[mention.seg]!
    if (mention.form === 'plain' && mention.side !== null && MARKED.test(lineOf(mention.t1, sentences.get(sentence)!.t1))) mention.form = 'setup'
  }
  // (Sorted out once: every cue and every setup asks for them, and a day can be long.)
  const bySeg = segs.map((): Mention[] => [])
  for (const mention of mentions) bySeg[mention.seg]!.push(mention)
  const inSeg = (index: number): readonly Mention[] => bySeg[index] ?? []
  const trades = (from: number, to: number): 0 | 1 | 2 => {
    let most: 0 | 1 | 2 = 0
    for (let k = from; k < to; k++) most = Math.max(most, did(k)) as 0 | 1 | 2
    return most
  }
  const segTrades = segs.map((seg, index) => Math.max(trades(seg.t0, seg.t1), inSeg(index).some((mention) => mention.form === 'did') ? 1 : 0))
  const bySentence = new Map<number, number[]>()
  segs.forEach((seg, index) => (bySentence.get(seg.sentence) ?? bySentence.set(seg.sentence, []).get(seg.sentence)!).push(index))
  const sentenceSegs = (sentence: number): readonly number[] => bySentence.get(sentence) ?? []

  const inSkipped = (mention: Mention): boolean => mention.side !== null && LET_GO_ONE.test(lineOf(mention.t1, segs[mention.seg]!.t1))
  // ---- each cue
  const found: Found[] = []
  const claimed = new Set<number>()
  const notHis: Cue[] = []
  const claim = (one: Found): void => {
    for (const index of one.segs) for (let k = segs[index]!.t0; k < segs[index]!.t1; k++) if (!one.only || one.only.has(k)) claimed.add(k)
  }
  const sideIn = (from: number, to: number): boolean => [...sideAt.keys()].some((k) => k >= from && k < to)
  /** Who or what else the cue is about: a person ('they'), a gap the market left open ('gap'), or an account, a screen, the market ('it'). */
  const elseOne = (cue: Cue): 'they' | 'gap' | 'it' | null => {
    const own = segOf[cue.t0]!
    let of = own
    if (norm.slice(segs[own]!.t0, cue.t0).every((word) => BETWEEN.has(word))) {
      while (of > 0 && segs[of - 1]!.sentence === segs[own]!.sentence && BY_THE_WAY.test(lineOf(segs[of - 1]!.t0, segs[of - 1]!.t1))) of--
      if (of < own && of > 0 && segs[of - 1]!.sentence === segs[own]!.sentence) of--
    }
    const start = segs[of]!.t0
    // "Mentor said dont short into support": what someone told him to do.
    if (/(?:^| )(?:said|says|say|told (?:me|us|him|her|everyone)|tells (?:me|us)|goes|like|rule is|advice)(?: (?:to|that|just|,|:))*$/.test(lineOf(segs[own]!.t0, cue.t0)) && /^(?:dont|do not|never|not|to not|skip|pass|avoid|stay|leave)(?: |$)/.test(lineOf(cue.t0, cue.t1)) && lineOf(segs[own]!.t0, cue.t0).split(' ').some((word) => OTHERS.has(word))) return 'they'
    // "limit for the runner never filled", "my order to cover never got hit": of the trade he is in.
    if (cue.why === 'noFill' && !cue.told && ITS_LIMIT.test(lineOf(cue.t0, cue.t1))) return 'it'
    let only = true
    for (let k = cue.t0 - 1; k >= start; k--) {
      const word = norm[k]!
      if (/^#/.test(word) || BETWEEN.has(word) || toks[k]!.kind === 'punct' || (segOf[k] !== of && segOf[k] !== own)) continue
      if (['i', 'im', 'ive', 'id'].includes(word)) return null
      if (OTHERS.has(word) || ACCOUNTS.has(word)) {
        let lead = k - 1
        while (['my', 'the', 'a', 'whole'].includes(at(lead, k)) || /^#/.test(at(lead, k))) lead--
        // "a guy in the room skipped it": where he is, not who; the one before it is.
        if (lead >= start && PLACES.has(norm[lead]!)) {
          k = lead
          continue
        }
        return OTHERS.has(word) ? 'they' : 'it'
      }
      if (THINGS.has(word) && ['fear', 'froze', 'doubt'].includes(cue.why)) return 'it'
      // "price missed my tp", "es skipped the fvg": the market's, when nothing else opens its clause.
      if (cue.told && only && MARKET.has(word) && norm.slice(start, k).every((one) => BETWEEN.has(one) || one === 'the')) return /(?:entry|entries|fill|limit|order|bid|offer)/.test(lineOf(cue.t1, Math.min(cue.t1 + 4, toks.length))) ? null : 'it'
      // "target never came", "the fvg at 7318 never filled": the trade he is in, or a gap.
      if (cue.why === 'noFill' && (!cue.told || /fill/.test(lineOf(cue.t0, cue.t1))) && (NAMES.test(word) || /^(?:gaps?|imbalance|void)$/.test(word)) && !sideIn(start, cue.t0)) return 'gap'
      if (['noFill', 'neverCame'].includes(cue.why) && !cue.told && MANAGED_WORD.has(word)) return 'it'
      only = false
      if (['noFill', 'neverCame'].includes(cue.why)) continue
      return null
    }
    return null
  }
  /** "my buddy had the long at 7318 and chickened out": who the setup was told of, before the stretch of the cue, with no "i" since. */
  const someoneElses = (mention: Mention, cue: Cue): boolean => {
    const from = segs[mention.seg]!.t0
    if (mention.seg >= segOf[cue.t0]! || segs[mention.seg]!.sentence !== toks[cue.t0]!.sentence) return false
    if (norm.slice(from, cue.t0).some((word) => ['i', 'im', 'ive', 'id'].includes(word))) return false
    let first = from
    while (['my', 'the', 'a', 'and', 'but', 'so', 'whole'].includes(norm[first]!)) first++
    return OTHERS.has(norm[first]!)
  }
  /** A level with no side: he meant to buy where the market turned up, to sell where it turned down. */
  const sideOfTurn = (mention: Mention, side: Direction): void => {
    mention.side ??= side
    for (const one of found) if (one.side === null && mention.on.some((k) => one.on.has(k))) one.side = side
  }
  /** Told of another person, in its own stretch: "my buddy had the long at 7318". */
  const someoneElse = (mention: Mention): boolean => {
    let first = segs[mention.seg]!.t0
    while (['my', 'the', 'a', 'and', 'but', 'so', 'whole', 'some'].includes(norm[first]!)) first++
    return OTHERS.has(norm[first]!)
  }
  /**
   * "was long 7302, limit at 7310 never filled": a limit with no side is his way out of the trade told before it, when it
   * stands where that one would have paid or nothing says that it was over. "long 7302 out 7308. limit at 7290 never
   * filled" is the next setup.
   */
  const ofHisTrade = (mention: Mention, cue: Cue): boolean => {
    if (cue.why !== 'noFill' || mention.side !== null) return false
    const before = mentions.filter((one) => one.t0 < mention.t0 && one.side !== null && one.price !== null && segs[one.seg]!.sentence >= segs[mention.seg]!.sentence - 1).pop()
    if (!before || (before.form !== 'did' && before.form !== 'plain') || before.on.some((k) => claimed.has(k))) return false
    if (mention.price === null || (before.side === 'long' ? mention.price > before.price! : mention.price < before.price!)) return true
    return !norm.slice(before.t1, mention.t0).some((word) => ENDED.has(word))
  }
  /** "it got there 1012 and i just watched", "the better one showed up off the pdl sweep 1010": a clock of his hours with no "at" and no ":". */
  const bareClock = (k: number): boolean => {
    const tok = toks[k]!
    if (tok.kind !== 'num' || !tok.whole || tok.suffix || tok.mark || tok.value < 800 || tok.value > 1559 || tok.value % 100 > 59) return false
    return !NO_CLOCK.has(at(k - 1, k)) && !UNITS.has(at(k + 1, k)) && !/^(?:more|to go|left|on the day|in profit|bucks|total)(?: |$)/.test(lineOf(k + 1, k + 4)) && same(k, k - 1)
  }
  const timeIn = (from: number, to: number): number | null => facts.find((fact) => fact.kind === 'time' && fact.tok >= from && fact.tok < to)?.tok ?? Array.from({ length: Math.max(0, to - from) }, (_, n) => from + n).find(bareClock) ?? null
  /** A blank line follows the token. */
  const partedAt = toks.map((tok, k) => !!toks[k + 1] && /\n[ \t]*\n/.test(text.slice(tok.to, toks[k + 1]!.from)))
  const parted = (k: number): boolean => partedAt[k] ?? false
  /** The last token before the next blank line. */
  const partEnd = new Array<number>(toks.length).fill(toks.length - 1)
  for (let k = toks.length - 1; k >= 0; k--) partEnd[k] = partedAt[k] || k === toks.length - 1 ? k : partEnd[k + 1]!
  /** Nothing of a trade he took is told in this setup, from the first of its words to what follows its cue. */
  const nothingTaken = (mention: Mention, cue: Cue): boolean => {
    if (mention.form === 'did') return false
    const lo = Math.min(mention.t0, cue.t0)
    const hi = Math.max(mention.t1, cue.t1)
    if (trades(segs[segOf[lo]!]!.t0, hi) > 0) return false
    const last = segOf[hi - 1]!
    const sentence = segs[last]!.sentence
    const others = (index: number): Mention[] => inSeg(index).filter((one) => one !== mention && (one.side !== null || one.price !== null))
    const own = (from: number, to: number, index: number): 'stop' | 'taken' | 'on' => {
      // "Passed: 7326 short / took: 7333 short out 7324": a heading, of what stands after it.
      if (index > last && toks[to - 1]!.raw === ':') return 'stop'
      const how = trades(from, to)
      const rest = others(index).filter((one) => one.t0 >= from)
      if (how === 2 && !rest.some((one) => one.side !== null && one.price !== null && one.price !== mention.price)) return 'taken'
      if (rest.length > 0) {
        const again = rest.some((one) => (one.side === null || mention.side === null || one.side === mention.side) && (one.price === null || mention.price === null || one.price === mention.price))
        const second = /(?:^| )(?:second|next|another|again|retest|later|other)(?: |$)/.test(lineOf(from, to))
        return again && !second && (how > 0 || rest.some((one) => one.form === 'did')) ? 'taken' : 'stop'
      }
      // "passed on the first short. second one i took": that is another one.
      if (how === 1 && index > last && segs[index]!.sentence !== sentence && /^(?:the )?(?:second|2nd|next|other|third) (?:one |setup )?i /.test(lineOf(from, to))) return 'stop'
      return how > 0 ? 'taken' : 'on'
    }
    // What stands after it in its own stretch, then stretch by stretch to the end of the sentence, and the head of the next.
    for (let index = last; index < segs.length && segs[index]!.sentence === sentence; index++) {
      const from = index === last ? hi : segs[index]!.t0
      if (TOOK_AFTER_ALL.test(lineOf(from, segs[index]!.t1))) return false
      const how = own(from, segs[index]!.t1, index)
      if (how === 'taken') return false
      if (how === 'stop') return true
    }
    const next = segs.findIndex((seg) => seg.sentence === sentence + 1)
    if (next < 0) return true
    // Under a blank line it is another thing told, unless it goes on: "took it".
    if (parted(segs[next]!.t0 - 1) && segTrades[next]! < 2) return true
    return own(segs[next]!.t0, segs[next]!.t1, next) !== 'taken' && !TOOK_AFTER_ALL.test(lineOf(segs[next]!.t0, segs[next]!.t1))
  }
  // A replay or a sim, from its heading on: nothing there is his day.
  const practised = saysPractice(text) ? whoseIn().filter((span) => span.who === 'practice') : []
  const isPractice = (k: number): boolean => practised.some((span) => toks[k]!.from >= span.from && toks[k]!.to <= span.to) || PRACTICE.test(sentences.get(toks[k]!.sentence)!.line)
  // "Live: nothing. sim: short 7333, 2r": he took none, whatever the practice beside it tells.
  const onlyPractice = saysPractice(text) && NO_LIVE_TRADES.test(whole)
  // "No trades today. had the 7417 short and froze": every cue is of a setup, and what has none is no trade either.
  // Against "zero trades", only what he does to get in or out says that he took one: "we closed 7351" is the market's.
  const zero = NO_TRADES.exec(whole) ?? (mentions.some((mention) => mention.form === 'plain' && mention.side !== null) ? null : NO_TRADE_DAY.exec(whole))
  const inZero = (k: number): boolean => {
    const n = sentences.get(toks[k]!.sentence)!
    const from = starts[lines.indexOf(n)]! + lineOf(n.t0, k).length
    return zero !== null && from >= zero.index && from < zero.index + zero[0].length
  }
  const tookOne = (index: number): boolean => inSeg(index).some((mention) => mention.form === 'did')
    || Array.from({ length: segs[index]!.t1 - segs[index]!.t0 }, (_, n) => segs[index]!.t0 + n).some((k) => (ENTERS.has(norm[k]!) || LEAVES.has(norm[k]!)) && did(k) > 0 && !inZero(k))
  const noTrades = onlyPractice || (zero !== null && !segs.some((seg, index) => segTrades[index]! > 0 && tookOne(index) && !isPractice(seg.t0)))
  /**
   * Nothing in his words, up to the next blank line after a token, is a trade he took, nor told as one. What he adds
   * under it later changes nothing told before.
   */
  const quietTo = (k: number, plain = false): boolean => {
    const end = partEnd[k]!
    return !segTrades.some((how, index) => how > 0 && segs[index]!.t0 <= end) && !mentions.some((mention) => mention.t0 <= end && (mention.form === 'did' || (!plain && mention.form === 'plain' && mention.side !== null)))
  }
  // "Had my buy limit at 7334": with no trade told that it could close, the side of the order is his.
  for (const mention of mentions) {
    if (mention.side !== null || mention.price === null || !quietTo(mention.t0)) continue
    const line = lineOf(segs[mention.seg]!.t0, segs[mention.seg]!.t1)
    const [buys, sells] = [BUYS.test(line), SELLS.test(line)]
    if (buys !== sells) mention.side = buys ? 'long' : 'short'
    // "Had the sell at 7344.5", "bid was 7303": the order itself.
    if (ITS_ORDER.test(line)) mention.limit = true
    if (mention.form === 'plain' && (buys || sells)) mention.form = mention.limit ? 'limit' : 'wish'
  }
  const fits = (mention: Mention, cue: Cue): boolean => {
    if (cue.quiet && !quietTo(cue.t0, cue.firm)) return false
    if (noTrades) return mention.form !== 'did'
    if (cue.order) return mention.limit && mention.form !== 'did'
    if (cue.back) return mention.form === 'wish'
    if (cue.told || cue.firm || (['noFill', 'neverCame'].includes(cue.why) && Math.max(...mention.on) + 1 === cue.t0)) return mention.form !== 'did'
    return mention.form !== 'did' && mention.form !== 'plain'
  }
  /** The tokens of a first try, before the trade he took (`PassReading.first`). */
  const firstTry: number[] = []
  /**
   * "Missed the tap at 7316 but got long 7314.5", "froze on the 7319 short at 855, then got it on the retest at 902": later in the
   * sentence he took it. Where he names the one before with its side, only "it" says so: "froze on the 7341 short, then shorted
   * 7334" are two. So are an order he had there and a trade of its own.
   */
  const tookItLater = (mention: Mention, cue: Cue): boolean => {
    if (mention.price === null || mention.limit || mention.form === 'did' || cue.regret || cue.back) return false
    const [lo, hi] = [Math.min(mention.t0, cue.t0), Math.max(mention.t1, cue.t1)]
    const { t1, sentence } = { t1: sentences.get(toks[hi - 1]!.sentence)!.t1, sentence: toks[hi - 1]!.sentence }
    if (toks[lo]!.sentence !== sentence) return false
    let entered = -1
    for (let k = hi; k < t1 && entered < 0; k++) if (ENTERS.has(norm[k]!) && did(k) > 0 && !['stopped', 'out'].includes(at(k + 1, k))) entered = k
    if (entered < 0) return false
    const it = /^\S+ (?:it|that one)(?: |$)/.test(lineOf(entered, entered + 3))
    const later = mentions.filter((one) => one.t0 >= hi && one.t0 < t1)
    if (mention.side !== null && (!it || later.some((one) => one.side !== null && one.side !== mention.side))) return false
    const prices = Array.from({ length: t1 - hi }, (_, n) => hi + n).filter(priceAt)
    if (!it && (prices.length === 0 || Math.abs(price(prices[0]!) - mention.price) > NEAR_TRY(mention.price))) return false
    const end = segs[segOf[hi - 1]!]!.t1
    const timed = (from: number, to: number): number[] => facts.flatMap((fact) => (fact.kind === 'time' && fact.tok >= from && fact.tok < to ? [fact.tok] : []))
    if (prices.some((k) => k >= end && itsLevel(k) && at(k - 1, k) !== 'to')) firstTry.push(...mention.on.filter(priceAt))
    if (timed(end, t1).length > 0) firstTry.push(...timed(segs[segOf[lo]!]!.t0, end))
    return true
  }
  /** What the words round a cue say of a trade he was in: where he got out, how near it came to his target, a runner that never came back. */
  const inOne = (mention: Mention, cue: Cue): 'yes' | 'maybe' | 'no' => {
    if (cue.told) return 'no'
    const said = lineOf(cue.t0, cue.t1)
    const { t0, line } = sentences.get(toks[cue.t0]!.sentence)!
    // "Short 6915.5, chickened out at 6912": that is where he got out.
    if (/(?:chickened|bitched|pussied|wimped|punked) out$/.test(said) && mention.t0 < cue.t0) {
      const at = [1, 2].map((n) => cue.t1 + n).find(priceAt)
      if (at !== undefined && mention.price !== null && /^(?:at|around|by|near) (?:about |like )?#p/.test(lineOf(cue.t1, at + 1)) && price(at) !== mention.price) return 'yes'
    }
    if (/(?:chickened|bitched|pussied|wimped|punked) out/.test(said) && mention.t0 >= cue.t0) {
      const left = LEFT_IT.exec(lineOf(mention.t1, segs[segOf[mention.t1 - 1]!]!.t1))
      if (left && (left[1] === undefined || price([mention.t1, mention.t1 + 1].find(priceAt)!) !== mention.price)) return 'yes'
    }
    if (['noFill', 'neverCame'].includes(cue.why) && NEAR_ITS_END.test(line)) return 'yes'
    if (CHANCE.test(said) && !/^(?:to|on|for|at)(?: |$)/.test(lineOf(cue.t1, cue.t1 + 1)) && !/(?:^| )(?:i|wanted|want|waiting|waited|looking|gonna|liked)(?: |$)/.test(lineOf(t0, cue.t0))) return 'yes'
    if (BACK_TO_IN.test(said) && mention.form === 'plain' && mention.side !== null) {
      const told = sentences.get(segs[mention.seg]!.sentence)!
      return facts.some((fact) => fact.kind === 'time' && fact.tok >= told.t0 && fact.tok < told.t1) || trades(told.t0, told.t1) > 0 ? 'yes' : 'maybe'
    }
    return 'no'
  }
  /** "chickened out of the short" right after a short he took: that one. */
  const thatTrade = (mention: Mention): boolean => {
    if (mention.price !== null || mention.side === null) return false
    // "It came back for the reentry, chickened out of the long again": another one.
    if (/(?:^| )(?:again|reentry|re entry|retest|second time|came back)(?: |$)/.test(sentences.get(segs[mention.seg]!.sentence)!.line)) return false
    if (toks.slice(mention.t0, mention.t1).some((tok) => tok.kind !== 'word') || !['the', 'that', 'this'].includes(norm[mention.t0]!) || /(?:next|second|other|another|actual|real|right|better|best|only|one|perfect|clean)/.test(lineOf(mention.t0, mention.t1))) return false
    const before = mentions.filter((one) => one.t0 < mention.t0 && one.side !== null).pop()
    return !!before && before.side === mention.side && (before.form === 'did' || segTrades.slice(before.seg, mention.seg).some((how) => how > 0))
  }
  /** "Should have taken the 7304 long": a setup let go only when no trade on its side is told, here or near its price elsewhere, and he does not say how he took it. */
  const onlyRegret = (mention: Mention, cue: Cue): boolean => {
    const { t0, t1, line } = sentences.get(toks[cue.t0]!.sentence)!
    // "Should have shorted 7304": as likely the trade he is in, and where he would rather have got in. "The 7304 long" is a setup.
    if (mention.form !== 'setup') return false
    // Told before as a setup let go: these words are what he says of the day since ("... should have just shorted 6890 like i planned").
    if (found.some((one) => one.side === mention.side && one.price !== null && one.price === mention.price)) return false
    if (ONLY_IF.test(line) || HOW_TAKEN.test(lineOf(cue.t0, t1)) || trades(t0, t1) > 0) return false
    return !mentions.some((one) => one !== mention && one.side !== null && !one.on.some((k) => claimed.has(k)) && (segs[one.seg]!.sentence === toks[cue.t0]!.sentence
      || ((one.form === 'did' || one.form === 'plain') && (one.side === mention.side || mention.side === null) && (one.price === null || mention.price === null || Math.abs(one.price - mention.price) <= 1000))))
  }
  /** "Nq never came back to the gap at 26140": what the market did, till he says that he waited, had an order there, or anything of himself. */
  const hisOwn = (mention: Mention, cue: Cue): boolean => {
    const [first, last] = [segs[mention.seg]!.sentence, toks[cue.t0]!.sentence].sort((a, b) => a - b) as [number, number]
    return HIS_OWN.test(lineOf(sentences.get(first)!.t0, sentences.get(last)!.t1))
  }
  /** "Why did i not take that short??", "who skips that long? me apparently": asked, and it says all the same that he let it go. */
  const saysItself = (sentence: { t0: number; line: string }): boolean => {
    if (!SELF_ASKED.test(sentence.line) || AHEAD.test(sentence.line)) return false
    const next = sentences.get(toks[sentence.t0]!.sentence + 1)?.line ?? ''
    // "Did i short 7334?" asks; "did i seriously just watch that short go?" and "was i too nervous for a second try? yep" do not.
    if (YES_OR_NO.test(sentence.line) && !/(?:^| )(?:seriously|really|actually|just|even|allergic)(?: |$)/.test(sentence.line) && !/^(?:yes|yep|yeah|yup|obviously|clearly|apparently|of course|ofc)(?: |$)/.test(next)) return /^(?:no|nope|nah|not me|never|of course not|ofc not|obviously not|apparently not|didnt|did not|i didnt)(?: |$)/.test(next)
    return LETS_GO.test(sentence.line)
  }
  const factOf = (cue: Cue): 'fact' | 'held' | 'asked' | 'none' => {
    const sentence = sentences.get(toks[cue.t0]!.sentence)!
    const seg = segs[segOf[cue.t0]!]!
    const before = norm.slice(Math.max(seg.t0, cue.t0 - 4), cue.t0)
    const back = SAYS_NO.test(lineOf(cue.t0, cue.t1)) ? UNDONE : DENIED
    if (WAS_GOING.test(lineOf(Math.max(seg.t0, cue.t0 - 5), cue.t1))) return 'none'
    // "Totally did not chase that one": he did.
    if (DID_JUST.test(lineOf(cue.t0, cue.t1 + 2))) return 'none'
    // "Short 7316, tp 7306 missed it": price missed his target.
    if (norm[cue.t0] === 'missed' && MISSED_BY.test(lineOf(seg.t0, cue.t0))) return 'none'
    if (hadHeBut(sentence.line) && !cue.firm && /(?:^| )(?:if|would|wouldve|woulda|should|shouldve|shoulda|could|couldve|coulda)(?: |$)/.test(lineOf(sentence.t0, cue.t0))) return otherDay(sentence.line) ? 'held' : 'fact'
    if (before.some((word) => back.has(word))) return before.some((word) => ['if', 'would', 'wouldve'].includes(word)) ? 'held' : 'none'
    if (PRACTICE.test(sentence.line)) return 'held'
    const itself = saysItself(sentence)
    if (!itself && !cue.answered && toks.slice(sentence.t0, sentence.t1).some((tok) => tok.raw === '?')) return 'asked'
    if (!itself && !cue.answered && ASKS.test(lineOf(seg.t0, cue.t0)) && /^(?:(?:so|and|but|ok) )?(?:did|do|should|was|were|could|would|am|is|have|had|what|even|only|if|unless) /.test(`${lineOf(sentence.t0, cue.t0)} `)) return 'asked'
    // "chickened out like always", "at my max trades, let it go": said of today, whatever he often does.
    if (!cue.rule && HABIT.test(sentence.line.replace(LIKE_ALWAYS, ''))) return 'none'
    if (otherDay(sentence.line)) return 'held'
    return 'fact'
  }

  /** "Missed the short at 9:40. dont trust this market now": a sentence of its own on how it feels since is no reason for it. */
  const ofThatTime = (one: Found, cue: Cue): boolean => {
    const own = toks[cue.t0]!.sentence
    return own <= toks[one.mention.t0]!.sentence || ofThen(sentences.get(own)!.line) !== ''
  }
  const soft = (cue: Cue): boolean => !cue.told && (!cue.firm || BACK_TO_IN.test(lineOf(cue.t0, cue.t1)))
  const isAnother = (mention: Mention): boolean => ['a', 'an', 'another', 'every', 'any', 'no'].includes(norm[mention.t0]!) || ['a', 'an', 'another'].includes(at(mention.t0 - 1, mention.t0)) || /(?:^| )(?:next|second|third|2nd|3rd|other|another|new)(?: |$)/.test(lineOf(Math.max(segs[mention.seg]!.t0, mention.t0 - 2), mention.t1))
  const make = (mention: Mention, cue: Cue, sure: Pass['sure'], said: 'fact' | 'held' | 'asked', own: number[], head: number[] | null, only: Set<number> | null): void => {
    // "Yesterday was one long 7304 to 7311. today i stayed out": what he let go today is not that one.
    const told = sentences.get(segs[mention.seg]!.sentence)!
    const how = said === 'fact' && toks[cue.t0]!.sentence !== segs[mention.seg]!.sentence && otherDay(told.line) && /(?:^| )(?:today|now|this morning)(?: |$)/.test(sentences.get(toks[cue.t0]!.sentence)!.line) ? 'held' : said
    const twin = found.find((one) => mention.on.some((k) => one.on.has(k)))
    if (twin) {
      twin.soft &&= soft(cue)
      // Told by a second cue: the one that says why wins over "didnt take it".
      if ((twin.known || twin.why === 'said') && !cue.told && twin.why !== 'noFill' && cue.why !== 'said' && ofThatTime(twin, cue)) saysWhy(twin, cue.why, [cue.t0, cue.t1])
      if (how === 'asked' && !twin.keep) twin.asked = true
      own.forEach((index) => twin.segs.add(index))
      if (!only) twin.only = null
      else if (twin.only) only.forEach((k) => twin.only!.add(k))
      claim(twin)
      return
    }
    const one: Found = { why: cue.why, sure, side: mention.side, price: mention.price, known: !!cue.told, soft: soft(cue), another: isAnother(mention), on: new Set(mention.on), t0: mention.t0, cueToks: [cue.t0, cue.t1], segs: new Set(own), only, head, mention, keep: how === 'fact', asked: how === 'asked' }
    found.push(one)
    claim(one)
  }
  /** The stretches of its sentences that are about it: from its setup and its cue, back over clean words and on to a trade or another setup. */
  const reach = (mention: Mention, cue: Cue): { own: number[]; only: Set<number> | null } => {
    const lo = Math.min(mention.seg, segOf[cue.t0]!)
    const hi = Math.max(mention.seg, segOf[cue.t1 - 1]!, segOf[mention.t1 - 1]!)
    const own: number[] = []
    for (let index = lo; index <= hi; index++) own.push(index)
    const before: number[] = []
    for (let index = lo - 1; index >= 0 && segs[index]!.sentence === segs[lo]!.sentence; index--) before.push(index)
    // "First one good, second one dumb, didnt take a third long": those are trades he had.
    const other = (index: number): boolean => segTrades[index]! > 0 || ONE_OF_THEM.test(lineOf(segs[index]!.t0, segs[index]!.t1)) || inSeg(index).some((one) => one !== mention && one.side !== null) || claimed.has(segs[index]!.t0)
    if (!before.some(other) && !(before.length > 0 && AFTER_WHICH.has(norm[segs[lo]!.t0]!))) own.push(...before)
    for (let index = hi + 1; index < segs.length && segs[index]!.sentence === segs[hi]!.sentence; index++) {
      if (other(index) || inSeg(index).some((one) => one !== mention && one.price !== null && one.form !== 'plain')) break
      own.push(index)
    }
    return { own, only: null }
  }

  // ---- "not taken. long 7328 off the low", "only one setup today and i didnt take it. short 7350 ...": his words open by saying it
  const headed = new Set<number>()
  for (const { t0, line } of sentences.values()) {
    const head = LIST_HEAD.exec(line) ?? (SEEN_HEAD.test(line) ? /^[^:]*:/.exec(line) : null)
    if (!head || (toks[t0]!.sentence > 0 && !toks[t0]!.lineFirst && toks[t0 - 1]!.kind !== 'punct')) continue
    const cue: Cue = { t0, t1: t0 + head[0].trim().split(' ').length, why: 'said', firm: true, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null }
    if (factOf(cue) !== 'fact') continue
    const own = mentions.filter((mention) => mention.t0 >= cue.t1 && toks[mention.t0]!.line === toks[t0]!.line && (mention.side !== null || mention.price !== null))
    for (const [n, mention] of own.entries()) {
      const end = segs[segOf[mention.t1 - 1]!]!.t1
      // "Skipped: 7334 short. took: 7341 short out 7336": to where he tells one he took.
      if (mention.form === 'did' || toks.slice(cue.t1, end).some((_, k) => did(cue.t1 + k) > 0) || !nothingTaken(mention, cue)) break
      const until = Math.max(end, Math.min(own[n + 1]?.t0 ?? sentences.get(segs[mention.seg]!.sentence)!.t1, sentences.get(segs[mention.seg]!.sentence)!.t1))
      const from = n === 0 ? t0 : mention.t0
      const only = new Set(Array.from({ length: until - from }, (_, k) => from + k))
      make(mention, { ...cue, t0: mention.t0, t1: mention.t0 + 1 }, 'said', 'fact', [...new Set([...only].map((k) => segOf[k]!))], null, only)
      for (const k of only) headed.add(k)
    }
  }
  for (const { t0, t1, line } of sentences.values()) {
    if (headed.has(t0)) continue
    const label = LABEL.exec(line)
    // "Missed it, long 7334 on the retest": and that one he may have taken.
    if (!label || (label[0].endsWith(',') && ANOTHER_ONE.test(line)) || (toks[t0]!.sentence > 0 && !toks[t0]!.lineFirst && label[0].length < line.length)) continue
    const from = t0 + label[0].split(' ').length
    const count = COUNTS[/(?:^| )(two|three|both|four)(?: |$)/.exec(label[0])?.[1] ?? ''] ?? 1
    const cue: Cue = { t0, t1: Math.min(from, t1), why: 'said', firm: true, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null }
    if (factOf(cue) !== 'fact') continue
    const after = mentions.filter((mention) => mention.t0 >= from && mention.side !== null && segs[mention.seg]!.sentence <= toks[t0]!.sentence + count).slice(0, count)
    for (const [n, mention] of after.entries()) {
      if (!nothingTaken(mention, cue)) break
      const { own } = reach(mention, { ...cue, t0: mention.t0, t1: mention.t0 + 1 })
      const shared = after.some((one) => one !== mention && own.includes(one.seg))
      const only = shared ? new Set(own.flatMap((index) => Array.from({ length: segs[index]!.t1 - segs[index]!.t0 }, (_, k) => segs[index]!.t0 + k)).filter((k) => (n === 0 || k >= mention.t0) && k < (after[n + 1]?.t0 ?? Infinity))) : null
      make(mention, cue, 'said', 'fact', shared ? own : [segOf[t0]!, ...own], null, only)
      for (let k = t0; k < cue.t1; k++) headed.add(k)
    }
  }

  // ---- "one trade and one i let go. the trade: short 7329 out 7322. the other: same short 20 min later": first how many, then which
  const announced = [...sentences.values()].find(({ t0, line }) => {
    const said = ANNOUNCED.exec(line)
    return said !== null && !mentions.some((mention) => mention.t0 >= t0 && segs[mention.seg]!.sentence === toks[t0]!.sentence && mention.side !== null)
  })
  if (announced) for (const { t0, t1, line } of sentences.values()) {
    if (t0 <= announced.t0 || headed.has(t0) || !THE_OTHER.test(line)) continue
    const mention = mentions.find((one) => one.t0 >= t0 && one.t0 < t1 && one.side !== null && one.form !== 'did')
    const from = mention ? segs[mention.seg]!.t0 : t1
    if (!mention || trades(t0, t1) > 0) continue
    const cue: Cue = { t0: announced.tokAt(ANNOUNCED.exec(announced.line)!.index), t1: announced.t1, why: 'said', firm: true, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null }
    if (factOf(cue) !== 'fact') continue
    make(mention, { ...cue, t0: mention.t0, t1: mention.t1 }, 'said', 'fact', sentenceSegs(toks[t0]!.sentence).filter((index) => segs[index]!.t0 >= t0 && segs[index]!.t1 >= from), null, null)
    for (let k = t0; k < t1; k++) headed.add(k)
    for (let k = announced.t0; k < announced.t1; k++) headed.add(k)
  }

  // ---- "7304 long and 7331 short, only took the short", "7309 long triggered but i was still in my mnq short": the other one
  for (const { t0, t1, line, tokAt } of sentences.values()) {
    const only = ONLY_TOOK.exec(line)
    const busy = only ? null : STILL_IN.exec(line)
    const said = only ?? busy
    if (!said) continue
    const at = tokAt(said.index)
    const cue: Cue = { t0: at, t1: tokAt(said.index + said[0].length - 1) + 1, why: only ? 'choice' : 'away', firm: true, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null }
    if (factOf(cue) !== 'fact') continue
    const ofSentence = (from: number, to: number): Mention[] => mentions.filter((mention) => mention.side !== null && mention.form !== 'did' && mention.t0 >= from && mention.t1 <= to)
    const here = ofSentence(t0, at)
    const before = here.length > 0 ? here : ofSentence(sentences.get(toks[t0]!.sentence - 1)?.t0 ?? t0, t0)
    const his = mentions.find((mention) => mention.t0 >= at && mention.t1 <= t1 && mention.side !== null)
    const others = only ? (before.some((mention) => mention.side === only[1]) ? before.filter((mention) => mention.side !== only[1]) : []) : his ? before.slice(-1).filter((mention) => mention.price !== null && (mention.side !== his.side || (his.price !== null && his.price !== mention.price))) : []
    for (const mention of others) {
      const until = before[before.indexOf(mention) + 1]?.t0 ?? (here.length > 0 ? at : t0)
      if (trades(mention.t0, until) > 0) continue
      const own = [...new Set(Array.from({ length: until - mention.t0 }, (_, n) => segOf[mention.t0 + n]!))]
      make(mention, { ...cue, t0: mention.t0, t1: mention.t1 }, 'said', 'fact', own, null, new Set(Array.from({ length: until - mention.t0 }, (_, n) => mention.t0 + n)))
    }
  }

  /** Of a trade he is in, or was, by what is said round them: "chickened out of the 7334 short at 7331", "overthinking this mes short". */
  const inHand = new Set<Mention>()
  const managing: number[] = []
  for (const cue of cues) {
    if (headed.has(cue.t0)) continue
    // "Wish i never took it": he did.
    if (!cue.regret && SORRY.test(lineOf(segs[segOf[cue.t0]!]!.t0, cue.t0))) continue
    const who = elseOne(cue)
    // "my buddy chickened out of the 7318 long", "the fvg at 7318 never filled": a side or a level, and no setup of his.
    const quiet = quietTo(cue.t0)
    const read = (who === 'they' || who === 'gap') && !cue.back ? (cue.told ? 'asked' : 'held') : who !== null ? 'none' : factOf(cue)
    if (read === 'none') continue
    const seg = segOf[cue.t0]!
    const sentence = segs[seg]!.sentence
    // "Nothing today. ...", "no trade. had a short at 7337 and a long at 7310": of the day, and each setup is read for itself below.
    if (noTrades && inZero(cue.t0) && !cue.told && inSeg(seg).every((mention) => mention.side === null)) continue
    const end = segOf[cue.t1 - 1]!
    const follows = lineOf(cue.t1, segs[end]!.t1)
    // "Missed my exit", "never took partials", "didnt pull the trigger until 7316": said by one who was in it.
    if (!cue.back && (MANAGED.test(follows) || IN_THE_END.test(follows))) managing.push(cue.t0)
    if (!cue.told && (MANAGED.test(follows) || IN_THE_END.test(follows) || (/^(?:not|wasnt) /.test(lineOf(cue.t0, cue.t1)) && /(?:^| )(?:again|anymore|yet)(?: |$)/.test(follows)) || (['fear', 'doubt'].includes(cue.why) && /(?:^| )(?:early|too soon|at be)(?: |$)/.test(follows)))) continue
    if (!cue.told && MANAGES.test(lineOf(sentences.get(sentence)!.t0, cue.t0))) continue
    if (/^#p/.test(follows) && /talked/.test(norm[cue.t0]!)) continue
    // "Couldnt click close", "couldnt press it to get out".
    if (!cue.told && /(?:click|press|hit|push|trigger|button)$/.test(lineOf(cue.t0, cue.t1)) && /^(?:to )?(?:close|cover|flatten|exit|get out|sell the rest)(?: |$)/.test(follows)) continue
    const nothingElse = !cue.told && claimed.has(cue.t0) && !inSeg(seg).some((mention) => !found.some((one) => mention.on.some((k) => one.on.has(k))) && fits(mention, cue))
    if (nothingElse) {
      // Another word on the setup told just before: it says why, where that only said he did not take it.
      const of = found.find((one) => one.segs.has(seg))
      if (of && (of.known || of.why === 'said') && !cue.back && of.why !== 'noFill' && cue.why !== 'said' && ofThatTime(of, cue)) saysWhy(of, cue.why, [cue.t0, cue.t1])
      continue
    }
    // "the next two i was way too scared", "both of them: ...", "every single level of mine": what follows is what he let go.
    if (!cue.back) {
      const line = sentences.get(sentence)!.line
      const counted = HEAD_COUNT.exec(line)
      const all = counted ? null : HEAD_ALL.exec(line)
      const heads = counted ?? all
      const within = inSeg(seg).filter((mention) => mention.side !== null || mention.price !== null)
      if (heads && within.length === 0 && !cue.told?.size === !cue.told) {
        const headTok = sentences.get(sentence)!.tokAt(heads.index)
        if (Math.abs(segOf[headTok]! - seg) <= 1) {
          const said = counted ? (counted[1] ?? counted[2] ?? counted[3] ?? counted[4] ?? '') : ''
          const count = !counted ? 12 : (COUNTS[said] ?? (() => {
            for (let k = headTok; k < headTok + 5; k++) if (toks[k]?.kind === 'num' && toks[k]!.whole && toks[k]!.value >= 2 && toks[k]!.value <= 9) return toks[k]!.value
            return 0
          })())
          const ahead = mentions.filter((mention) => mention.t0 >= Math.max(cue.t1, headTok) && (mention.side !== null || mention.price !== null) && mention.form !== 'thing')
          const covered: Array<{ mention: Mention; own: number[] }> = []
          let reached = sentence
          for (const [n, mention] of ahead.entries()) {
            if (covered.length >= count || segs[mention.seg]!.sentence > reached + 1 || (reached > sentence + (counted ? 4 : 1) && !counted)) break
            const next = ahead[n + 1]
            const own: number[] = []
            for (let index = mention.seg; index < segs.length && segs[index]!.sentence === segs[mention.seg]!.sentence && index < (next?.seg ?? Infinity); index++) own.push(index)
            const first = segs[own[0]!]!
            if (mention.form === 'did' || first === undefined || own.some((index) => segTrades[index]! > 0) || (own.length === 0)) break
            // Its way out may stand in the next sentence: "long 7298 at 912. out 7304".
            const after = segs[own[own.length - 1]! + 1]
            if (after && after.sentence !== first.sentence && segTrades[own[own.length - 1]! + 1]! > 0 && inSeg(own[own.length - 1]! + 1).length === 0) break
            covered.push({ mention, own })
            reached = segs[mention.seg]!.sentence
          }
          if (covered.length > 0) {
            const head = sentenceSegs(sentence).filter((index) => index < covered[0]!.mention.seg && segTrades[index] === 0 && !claimed.has(segs[index]!.t0))
            covered.forEach(({ mention, own }, n) => make(mention, cue, 'said', read, n === 0 ? [...head, ...own] : own, head, null))
            continue
          }
        }
      }
    }

    // "Had a short at 7339 and a long at 7314 and passed on both", "clicked neither": as many as the word covers, back from it.
    const every = cue.back ? null : ALL_BACK.exec(lineOf(cue.t0, segs[end]!.t1))
    if (every && read === 'fact' && !inSeg(end).some((mention) => mention.t0 >= cue.t1 && mention.side !== null)) {
      const number = every[1] === undefined ? undefined : COUNTS[every[1]] ?? toks.slice(cue.t0, segs[end]!.t1).find((tok) => tok.kind === 'num' && tok.whole)?.value
      const count = /^(?:both|neither|either)/.test(every[0]) ? 2 : number ?? 12
      const before: Mention[] = []
      for (const mention of [...mentions].reverse()) {
        if (mention.t0 >= cue.t0 || (mention.side === null && (mention.price === null || mention.form === 'plain'))) continue
        const until = before.length > 0 ? before[0]!.t0 : cue.t0
        if (before.length >= count || mention.form === 'did' || trades(mention.t1, until) > 0 || mention.on.some((k) => headed.has(k))) break
        before.unshift(mention)
      }
      if (before.length > 1 || (before.length === 1 && count === 12)) {
        before.forEach((mention, n) => {
          const stop = before[n + 1]?.t0 ?? segs[end]!.t1
          const from = n === 0 && !claimed.has(segs[mention.seg]!.t0) ? segs[mention.seg]!.t0 : mention.t0
          const only = new Set(Array.from({ length: stop - from }, (_, k) => from + k))
          make(mention, cue, 'said', read, [...new Set([...only].map((k) => segOf[k]!))], null, only)
        })
        continue
      }
    }

    let chosen: Mention[] = []
    // "Passed on a third one": one more, that he says nothing else of.
    if (!cue.back && /^(?:on )?(?:a|an|the|another) (?:(?:second|third|fourth|2nd|3rd|4th|next|last|other|different) )?(?:one|setup|trade)(?= ?(?:$|[.,!;]))/.test(follows) && /(?:^| )(?:another|second|third|fourth|2nd|3rd|4th|next|last|other|different) /.test(`${follows} `) && inSeg(seg).every((mention) => mention.side === null && mention.price === null)) {
      if (read === 'fact') notHis.push({ ...cue, t0: segs[seg]!.t0, t1: segs[seg]!.t1 })
      continue
    }
    // "Next one i froze, 7319 short": the one that follows, whatever he told before it.
    const next = NEXT_ONE.test(lineOf(segs[seg]!.t0, cue.t0)) ? mentions.find((mention) => mention.t0 >= cue.t1 && segs[mention.seg]!.sentence === sentence && mention.side !== null && mention.form !== 'did') : undefined
    if (next) {
      cue.quiet = false
      chosen = [next]
    } else if (cue.told) {
      chosen = mentions.filter((mention) => mention.on.some((k) => cue.told!.has(k)) && mention.form !== 'did')
      if (chosen.some((mention) => mention.side !== null || mention.price !== null)) chosen = chosen.filter((mention) => mention.side !== null || mention.price !== null)
      // "another one at 1120, short off the ob at 7336, passed on it": told in one breath, one setup.
      chosen = chosen.filter((mention, n) => n === 0 || mention.side !== null || chosen.every((one) => one.price !== null))
    }
    if (!next && (!cue.told || (chosen.length === 0 && quiet))) {
      const here = mentions.filter((mention) => mention.seg >= seg && mention.seg <= end)
      const ahead = here.filter((mention) => mention.t1 > cue.t0 && (mention.side !== null || mention.price !== null))
      const behind = here.filter((mention) => mention.t1 <= cue.t0 && (mention.side !== null || mention.price !== null))
      // ("let a perfect judas swing go by": named inside the cue itself.)
      const things = here.filter((mention) => mention.form === 'thing' && (!cueTok.has(mention.t0) || (quiet && mention.t0 > cue.t0 && mention.t0 < cue.t1)))
      // "Wanted the 7318 long, was at 7333 before i even sat down": where price was is no setup, when he has named one.
      const bare = [...ahead, ...behind].every((mention) => mention.side === null && mention.form === 'plain') && mentions.some((mention) => mention.seg < seg && segs[mention.seg]!.sentence === sentence && isNamed(mention) && !segTrades.slice(mention.seg, seg).some((how) => how > 0))
      if (ahead.length > 0 && !bare) chosen = ahead
      else if (behind.length > 0 && !bare) chosen = [behind[behind.length - 1]!]
      else {
        for (let index = seg - 1; index >= 0 && segs[index]!.sentence === sentence && chosen.length === 0; index--) {
          if (segTrades[index]! > 0) break
          const strong = inSeg(index).filter(isNamed)
          if (strong.length > 0) chosen = [strong[strong.length - 1]!]
        }
        // "Then the better one showed up off the pdl sweep 1010 and i left it alone": told by what the market did, and when, in the same breath.
        for (let index = seg - 1; index >= 0 && segs[index]!.sentence === sentence && chosen.length === 0 && segTrades[index] === 0; index--) {
          const thing = inSeg(index).find((mention) => mention.form === 'thing' && !cueTok.has(mention.t0))
          if (thing && (timeIn(segs[index]!.t0, segs[index]!.t1) !== null || ONE_MORE.test(lineOf(segs[index]!.t0, segs[index]!.t1)))) chosen = [thing]
        }
        if (chosen.length === 0) {
          const later = mentions.find((mention) => mention.seg > end && segs[mention.seg]!.sentence === sentence && (mention.side !== null || mention.price !== null))
          if (later && ['setup', 'limit', 'level', 'wish'].includes(later.form) && !segTrades.slice(end, later.seg + 1).some((taken) => taken > 0)) chosen = [later]
        }
        // "Was watching 7350 for a short. price came in, swept it, gave me the shift. and i just sat there": where nothing he
        // tells is a trade he took, his words may take their time to get there.
        const back = quiet ? 4 : 1
        let prior = sentence - 1
        while (prior > 0 && prior > sentence - back && !sentenceSegs(prior).some((index) => inSeg(index).some(isNamed)) && OF_PRICE.test(sentences.get(prior)!.line)) prior--
        // ("Missed the short", and a paragraph on "went for lunch": what he did after it, and not why.)
        const after = cue.why === 'away' && WENT_OFF.test(lineOf(cue.t0, cue.t1)) && parted(sentences.get(sentence)!.t0 - 1)
        if (chosen.length === 0 && sentence > 0 && !after && (cue.why !== 'away' || mentions.some((mention) => segs[mention.seg]!.sentence === prior && mention.form === 'wish') || (back > 1 && !HAD_TO.test(lineOf(cue.t0, cue.t1))))) {
          const told = sentenceSegs(prior)
          for (let n = told.length - 1; n >= 0 && chosen.length === 0; n--) {
            if (segTrades[told[n]!]! > 0) break
            const strong = inSeg(told[n]!).filter(isNamed)
            if (strong.length > 0) chosen = [strong[strong.length - 1]!]
          }
          // A trade told right before the cue is what the cue is about.
          if (segTrades[seg - 1] && segTrades[seg - 1]! > 0) chosen = []
        }
        // "Shut it down for the day. next one was a long 7311": what set up once he was gone.
        if (chosen.length === 0 && cue.leaves) {
          const after = mentions.find((mention) => mention.t0 >= cue.t1 && segs[mention.seg]!.sentence <= sentence + 1 && mention.side !== null)
          if (after && !segTrades.slice(end + 1, after.seg + 1).some((how) => how > 0)) chosen = [after]
        }
        // "7/10 look and i gave it a pass. onh swept, 7345, short": first that he let it go, and then which.
        if (chosen.length === 0 && things.length === 0 && (cue.firm || cue.quiet) && !mentions.some((mention) => mention.t0 < cue.t0 && (isNamed(mention) || mention.form === 'did')) && !found.some((one) => one.t0 < cue.t0)) {
          const after = mentions.find((mention) => mention.t0 >= cue.t1 && segs[mention.seg]!.sentence === sentence + 1 && isNamed(mention))
          if (after && after.form !== 'did' && !parted(sentences.get(sentence)!.t1 - 1)) chosen = [after]
        }
        if (chosen.length === 0 && things.length > 0) chosen = [things[0]!]
        // "Onl swept, 1m shift, all of it. froze": told by what the market did there, and nothing is a trade.
        for (let index = seg - 1; quiet && chosen.length === 0 && index >= 0 && segs[index]!.sentence >= prior; index--) {
          const thing = inSeg(index).find((mention) => mention.form === 'thing' && !cueTok.has(mention.t0))
          if (thing) chosen = [thing]
        }
      }
    }
    // "I had the long. 7328, perfect tap": the level of the setup named just before with its side.
    chosen = chosen.map((mention) => {
      const before = mention.side === null && mention.price !== null ? mentions.filter((one) => one.t0 < mention.t0).pop() : undefined
      if (!before || before.side === null || before.price !== null || !['setup', 'wish'].includes(before.form) || segs[before.seg]!.sentence < segs[mention.seg]!.sentence - 1 || before.on.some((k) => claimed.has(k))) return mention
      return { ...before, t1: mention.t1, price: mention.price, limit: before.limit || mention.limit, on: [...before.on, ...mention.on] }
    })
    // "wanted the 7290 long, limit at 7290 never filled": the limit is of the setup he named with its side.
    chosen = chosen.map((mention) => (mention.side === null && mention.form === 'limit' ? mentions.find((one) => one.side !== null && one.price !== null && mention.price !== null && Math.abs(one.price - mention.price) <= 100 && one.t0 < mention.t0 && one.form !== 'did' && segs[one.seg]!.sentence >= segs[mention.seg]!.sentence - 1 && !one.on.some((k) => claimed.has(k)) && nothingTaken(one, cue)) ?? mention : mention))
    // "The 1h gap never got filled today": of the market, with nothing named that a setup could be.
    if (read === 'asked' && cue.told && who !== null && chosen.length === 0) notHis.push(cue)
    // "If i slept badly i sit out. there was a long off the sweep": what is only supposed or asked is said of its own sentence.
    if (read !== 'fact') chosen = chosen.filter((mention) => segs[mention.seg]!.sentence === sentence)
    for (const mention of chosen) {
      if (read === 'fact' && who === null && tookItLater(mention, cue)) continue
      const his = inOne(mention, cue)
      // "Overthinking this mes short": the one he is in, or is looking at, and nowhere let go.
      if (soft(cue) && mention.price === null && norm[mention.t0] === 'this' && !cue.quiet) {
        inHand.add(mention)
        continue
      }
      if (his === 'yes' || thatTrade(mention)) {
        inHand.add(mention)
        continue
      }
      if (!fits(mention, cue) || !nothingTaken(mention, cue) || (cue.regret && !onlyRegret(mention, cue))) continue
      // "short mes 7302, my buddy never got filled": his short all the same.
      if (who === 'they' && mention.seg !== seg) continue
      const theirs = !cue.told && who === null && someoneElses(mention, cue)
      const markets = mention.side === null && (OF_THE_MARKET.has(cue.why) || lineOf(cue.t0, cue.t0 + 2) === 'too close') && !cue.told && !hisOwn(mention, cue)
      const how = theirs || markets || his === 'maybe' || ofHisTrade(mention, cue) ? 'held' : read
      if (cue.told) {
        // As far as those words reach, no further: "skipped the first short and took the second at 7412".
        const toks2 = [...cue.told, ...Array.from({ length: cue.t1 - cue.t0 }, (_, n) => cue.t0 + n)]
        const { own } = reach(mention, cue)
        const parts = chosen.length > 1 ? new Set(toks2.filter((k) => k >= (mention === chosen[0] ? 0 : mention.t0) && k < (chosen[chosen.indexOf(mention) + 1]?.t0 ?? Infinity))) : null
        make(mention, cue, 'said', how, own, null, parts)
      } else {
        const { own } = reach(mention, cue)
        const parts = chosen.length > 1 ? new Set(own.flatMap((index) => Array.from({ length: segs[index]!.t1 - segs[index]!.t0 }, (_, n) => segs[index]!.t0 + n)).filter((k) => k >= (mention === chosen[0] ? 0 : mention.t0) && k < (chosen[chosen.indexOf(mention) + 1]?.t0 ?? Infinity))) : null
        make(mention, cue, 'said', how, own, null, parts)
      }
    }
  }

  // ---- an order, or a level he wanted, that the market never reached, told only by its low or its high
  for (const mention of mentions) {
    const waited = mention.limit || mention.form === 'wish' || (mention.form !== 'plain' && WAITED.test(sentences.get(segs[mention.seg]!.sentence)!.line))
    if (!waited || mention.form === 'did' || mention.price === null || mention.on.some((k) => claimed.has(k) && !found.some((one) => one.side === null && one.on.has(k)))) continue
    const sentence = segs[mention.seg]!.sentence
    for (const s of [sentence, sentence + 1, sentence + 2]) {
      const told = sentences.get(s)
      if (!told || (s === sentence + 2 && sentences.get(sentence + 1)!.t1 - sentences.get(sentence + 1)!.t0 > 8)) continue
      const noFill = (from: number, to: number): Cue => ({ t0: from, t1: to, why: mention.limit ? 'noFill' : 'neverCame', firm: true, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null })
      // "turned 2 ticks above": as near as it came.
      const short = TURNED_SHORT.exec(told.line)
      if (short && told.tokAt(short.index) >= mention.t0) {
        const cue = noFill(told.tokAt(short.index), told.tokAt(short.index + short[0].length - 1) + 1)
        const above = /(?:above|over)/.test(short[0])
        const below = /(?:below|under)/.test(short[0])
        if ((above ? mention.side !== 'short' : below ? mention.side !== 'long' : true) && factOf(cue) === 'fact' && nothingTaken(mention, cue)) {
          if (above !== below) sideOfTurn(mention, above ? 'long' : 'short')
          make(mention, cue, 'workedOut', 'fact', reach(mention, cue).own, null, null)
          break
        }
      }
      for (const reached of told.line.matchAll(REACHED)) {
        const at = told.tokAt(reached.index + reached[0].length - 1)
        if (at <= mention.t0) continue
        const value = price(at)
        if (value === mention.price || Math.abs(value - mention.price) > NOT_THERE(mention.price)) continue
        // "price turned at 7416.25": the high of it for a short, the low for a long; with no side it is the side it stopped on.
        const turn = /^(?:turned|reversed|stopped|died|bounced|rejected|got|came)/.test(reached[1]!)
        const low = turn ? (mention.side === null ? value > mention.price : mention.side === 'long') : /^(?:low|lod|bottom)/.test(reached[1]!)
        if (low ? mention.side === 'short' || value <= mention.price : mention.side === 'long' || value >= mention.price) continue
        const cue = noFill(told.tokAt(reached.index), at + 1)
        if (mentions.some((one) => one !== mention && one.on.includes(at) && isNamed(one)) || factOf(cue) !== 'fact' || !nothingTaken(mention, cue)) continue
        sideOfTurn(mention, low ? 'long' : 'short')
        make(mention, cue, 'workedOut', 'fact', reach(mention, cue).own, null, null)
        break
      }
      if (mention.on.some((k) => claimed.has(k))) break
    }
  }
  // "Wanted to long 7308 so bad. price 7326 now": what he wanted, was about to do or nearly did, where nothing he tells is a trade.
  for (const mention of mentions) {
    if (mention.form !== 'wish' || mention.side === null || mention.on.some((k) => claimed.has(k)) || !quietTo(mention.t0) || isPractice(mention.t0)) continue
    const seg = segs[mention.seg]!
    const timed = facts.some((fact) => fact.kind === 'time' && fact.tok >= seg.t0 && fact.tok < seg.t1)
    const said = WISHED.exec(lineOf(seg.t0, mention.t1))
    if (!said || (mention.price === null && !timed)) continue
    // "Almost shorted 7316": with nothing else about it, a thought that passed.
    if (/almost|nearly/.test(said[0]) && signsIn(lineOf(seg.t0, sentences.get(seg.sentence + 1)?.t1 ?? sentences.get(seg.sentence)!.t1)).his < 1) continue
    const t0 = sentences.get(seg.sentence)!.tokAt(sentences.get(seg.sentence)!.line.indexOf(lineOf(seg.t0, mention.t1)) + said.index)
    const cue: Cue = { t0, t1: t0 + said[0].split(' ').length, why: 'said', firm: false, back: false, regret: false, order: false, quiet: true, deed: false, leaves: false, told: null }
    if (factOf(cue) !== 'fact' || someoneElse(mention) || !nothingTaken(mention, cue) || MANAGES.test(lineOf(seg.t0, mention.t1))) continue
    make(mention, cue, 'said', 'fact', reach(mention, cue).own, null, null)
  }
  // ---- does he tell a trade at all? What says that he was in one, wherever it stands: a way in or out of his, a result, how he handled it.
  const itsOwn = [...sentences.values()].filter((sentence) => toks.slice(sentence.t0, sentence.t1).some((tok) => tok.raw === '?') && saysItself(sentence))
  const hadHe = [...sentences.values()].filter((sentence) => hadHeBut(sentence.line))
  // (A setup he names as a thing, with nothing else said, is read as closely: "got the alert for the 7329 short, it was at 7318".)
    const whose = signed ? whoseIn().filter((span) => span.who !== 'other day' && span.who !== 'count' && !(span.who === 'supposed' && hadHe.some(({ t0, t1 }) => toks[t0]!.from <= span.from && span.from < toks[t1 - 1]!.to)) && !(span.who === 'asked' && itsOwn.some(({ t0, t1 }) => toks[t0]!.from <= span.from && span.from < toks[t1 - 1]!.to))) : []
  const notMine = toks.map((tok) => whose.some((span) => tok.from >= span.from && tok.to <= span.to))
  /** The words of a stretch without those of other people: "a guy in the room chickened out" says nothing of him. */
  const hisLine = (from: number, to: number): string => norm.slice(from, to).map((word, n) => (notMine[from + n] ? '_' : word)).join(' ')
  const proved = new Set<number>()
  /** "Target 7322. hit target in 6 min": how far it went. Most often he was in it; beside words that he was not at his desk, nobody can tell. */
  const arrived = new Set<number>()
  for (const proof of signed ? provedIn(whole) : []) {
    const at = (char: number): number => {
      let n = lines.length - 1
      while (n > 0 && starts[n]! > char) n--
      return lines[n]!.tokAt(char - starts[n]!)
    }
    // "Left it alone like a fool, target 9 min later": how the one he let go went.
    if (proof.id === 'his level' && wentOn(at(proof.from))) continue
    // "The long off 7301 paid 5r", "that one hit target": how the setup went.
    if (['his level', 'made', 'result'].includes(proof.id) && itsDoing(at(proof.from))) continue
    const reached = proof.id === 'his level' && TARGET_HIT.test(whole.slice(proof.from, proof.to))
    if (proof.sure) for (let k = at(proof.from); k <= at(proof.to - 1); k++) if (!notMine[k]) (reached ? arrived : proved).add(k)
  }
  for (const k of managing) if (!notMine[k]) proved.add(k)
  const inIt = (k: number): boolean => !notMine[k] && (proved.has(k) || arrived.has(k) || did(k) > 0)
  /** A sentence that goes on about the setup before it: about price, or about him and it. "Coffee was good" is another thing told. */
  const goesOn = (k: number): boolean => {
    const { t0, t1, line } = sentences.get(toks[k]!.sentence)!
    return OF_PRICE.test(line) || GOES_ON.test(line) || signsIn(line).all > 0 || cues.some((cue) => cue.t0 >= t0 && cue.t0 < t1)
  }
  /**
   * The words about a setup: its sentence from where another one ends, and on until another setup, a blank line, a sentence about something
   * else or the fourth after it. Null when they tell a trade: he got in, or out.
   */
  const around = (mention: Mention): [number, number] | null => {
    const own = sentences.get(segs[mention.seg]!.sentence)!
    // Written as a trade is, only what stands right by it says otherwise.
    const reach = logged(mention) ? 1 : 4
    const others = mentions.filter((one) => one !== mention && (one.side !== null || one.price !== null) && isNamed(one))
    let from = mention.t0
    for (let k = mention.t0 - 1; k >= own.t0; k--) {
      if (claimed.has(k) || others.some((one) => k >= one.t0 && k < one.t1)) break
      if (inIt(k)) return null
      from = k
    }
    let to = mention.t1
    let over = false
    for (let k = mention.t1; k < toks.length; k++) {
      if (toks[k]!.sentence > toks[own.t0]!.sentence + 4 || parted(k - 1) || claimed.has(k)) break
      if (toks[k]!.sentence > toks[own.t0]!.sentence + reach || (toks[k]!.sentence !== toks[k - 1]!.sentence && !goesOn(k))) over = true
      if (others.some((one) => k >= one.t0 && k < one.t1)) {
        // To the start of the stretch that names it, past the small words that lead up to it.
        to = Math.max(mention.t1, Math.min(to, Math.max(segs[segOf[k]!]!.t0, mention.t1)))
        break
      }
      if (inIt(k)) return null
      if (!over) to = k + 1
    }
    for (let k = mention.t0; k < mention.t1; k++) if (proved.has(k)) return null
    return [from, to]
  }
  /** Written as a trade is, with nothing between it and the start of its clause: "7304 long", "10:12 short mes 7331". */
  const logged = (mention: Mention): boolean => mention.form === 'plain' && mention.side !== null && !mention.on.some((k) => claimed.has(k)) && !notMine[mention.t0]
    && norm.slice(segs[mention.seg]!.t0, mention.t0).every((word) => /^#/.test(word) || INSTRUMENTS.has(word) || LEADS_IN.has(word))
  /** Enough stands against a trade told so: two signs, and one of them that he was not in it. */
  const letGo = (mention: Mention): boolean => {
    const reached = around(mention)
    if (!reached) return false
    const signs = signsIn(hisLine(reached[0], reached[1]))
    return signs.his >= 1 && signs.all >= 2 && signs.out >= 1
  }
  /** "The 7340 short off the breaker, 2 mnq, no confirmation, just fomo": the size, the account, the stop, what was wrong with taking it, and no word that he did not. */
  const owned = (mention: Mention): boolean => {
    if (mention.form !== 'setup' || mention.side === null || mention.price === null || notMine[mention.t0] || mention.on.some((k) => claimed.has(k))) return false
    const reached = around(mention)
    if (!reached) return false
    const signs = signsIn(hisLine(reached[0], reached[1]))
    return signs.soft && signs.out < 1
  }
  /** "7316 short, shouldve been bigger": the price first, and the whole clause: a log line too, where no word says that he was not in it. */
  const priceFirst = (mention: Mention): boolean => {
    if (mention.form !== 'setup' || mention.side === null || mention.price === null || notMine[mention.t0] || mention.on.some((k) => claimed.has(k))) return false
    const { t0, t1 } = sentences.get(segs[mention.seg]!.sentence)!
    if (mention.t0 !== t0 || !norm[t0]!.startsWith('#') || (mention.t1 < t1 && !/^[,.;:(–—]/.test(toks[mention.t1]!.raw))) return false
    const signs = signsIn(hisLine(t0, sentences.get(segs[mention.seg]!.sentence + 2)?.t1 ?? sentences.get(segs[mention.seg]!.sentence + 1)?.t1 ?? t1))
    return signs.out < 1 && !signs.ids.some((id) => SEEN_ONLY.has(id))
  }
  const inTold = toks.map((_, k) => inIt(k))
  // "Missed it, long 7316 on the retest": the first one got away, the one he goes on to tell is his.
  const chance = (mention: Mention): boolean => SECOND_CHANCE.test(lineOf(mention.t0, segs[mention.seg]!.t1)) && cues.some((cue) => cue.t1 <= mention.t0 && segs[segOf[cue.t0]!]!.sentence === segs[mention.seg]!.sentence)
  const firmly = cues.filter((cue) => cue.firm && !cue.back && elseOne(cue) === null && factOf(cue) === 'fact')
  // One of the trades the day has already, by its price: "first 7334 short great, second one dumb".
  for (const mention of mentions) if (mention.price !== null && known.some((price) => price === mention.price)) inHand.add(mention)
  // "Short 7316, saw it work, passed" and "short 7316. was scared. didnt take it": no word reaches a trade told so from further than the next.
  // Nor from words about another price: "long 7302, limit at 7298 never filled".
  const reaches = (cue: Cue, mention: Mention): boolean => Math.abs(toks[cue.t0]!.sentence - toks[mention.t0]!.sentence) <= 1 && (cue.t1 - cue.t0 > 1 || Math.abs(segOf[cue.t0]! - mention.seg) <= 1)
    && !inSeg(segOf[cue.t0]!).some((one) => one !== mention && one.price !== null && one.price !== mention.price)
  const logs = mentions.filter((mention) => inHand.has(mention) || (logged(mention) && (chance(mention) || (!letGo(mention) && !firmly.some((cue) => reaches(cue, mention))))) || ((owned(mention) || priceFirst(mention)) && !firmly.some((cue) => reaches(cue, mention))))
  /**
   * Up to the next blank line after a token he speaks of setups and nowhere says that he was in one. What he adds under it later
   * changes nothing told before.
   */
  const quietDays = new Map<number, boolean>()
  /** Up to `end` nothing but a target that was reached tells of a trade, and he says that he was away from it, or never got to it. */
  const nobodyKnows = (from: number, end: number): boolean => {
    const first = inTold.findIndex(Boolean)
    if (first < 0 || first > end) return false
    for (let k = first; k <= end; k++) if (inTold[k] && !(arrived.has(k) || (norm[k] === 'hit' && GOAL.has(at(k + 1, k))) || (GOAL.has(norm[k]!) && at(k + 1, k) === 'hit'))) return false
    return signsIn(hisLine(first, end + 1)).ids.includes('idle') && !IN_HAND.test(hisLine(from, end + 1))
  }
  const partFrom = (k: number): number => {
    let from = k
    while (from > 0 && !parted(from - 1)) from--
    return from
  }
  const noneTo = (k: number): boolean => {
    const end = partEnd[k]!
    const had = quietDays.get(end)
    if (had !== undefined) return had
    const from = partFrom(k)
    // (With trades on the day the words are as likely about those.)
    const none = !noTrades && signed && known.length === 0 && (nobodyKnows(from, end) || (!inTold.some((is, k) => is && k <= end) && !logs.some((mention) => mention.t0 <= end))) && (signsIn(hisLine(from, end + 1)).his >= 1 || firmly.some((cue) => cue.deed && !cue.told && cue.t0 >= from && cue.t0 <= end))
    quietDays.set(end, none)
    return none
  }
  const noneTold = noneTo(toks.length - 1)
  /** Every token about one of the setups of a sentence: from where the one before it ends, up to the next. */
  const wordsOf = (mention: Mention, among: readonly Mention[]): Set<number> => {
    const own = sentences.get(segs[mention.seg]!.sentence)!
    const before = among.filter((one) => one.t0 < mention.t0 && one.t0 >= own.t0).pop()
    const after = among.find((one) => one.t0 > mention.t0 && one.t0 < own.t1)
    const from = !before ? own.t0 : segs[mention.seg]!.t0 > before.t0 ? segs[mention.seg]!.t0 : mention.t0
    const to = !after ? own.t1 : segs[after.seg]!.t0 > mention.t0 ? segs[after.seg]!.t0 : after.t0
    return new Set(Array.from({ length: to - from }, (_, n) => from + n).filter((k) => !claimed.has(k)))
  }
  const said = (mention: Mention): Cue => ({ t0: mention.t0, t1: mention.t1, why: 'said', firm: noTrades, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null })
  const keep = (mention: Mention, how: 'fact' | 'held' | 'asked', among: readonly Mention[]): void => {
    const only = wordsOf(mention, among)
    if (only.size === 0) return
    make(mention, said(mention), 'said', how, [...new Set([...only].map((k) => segOf[k]!))].sort((a, b) => a - b), null, only)
  }
  /** The words about it say something of him: that he saw it, wanted it, was elsewhere, let it be. */
  const ofIt = (mention: Mention): boolean => {
    const reached = around(mention)
    return !!reached && (signsIn(hisLine(reached[0], reached[1])).his > 0 || cues.some((cue) => cue.t0 >= reached[0] && cue.t0 < reached[1] && elseOne(cue) === null))
  }
  /** "... a short up at 7328. coffee was good. only stared at it": he told something else in between. */
  const strays = (mention: Mention): boolean => {
    for (let n = toks[mention.t0]!.sentence + 1; ; n++) {
      const next = sentences.get(n)
      if (!next || parted(next.t0 - 1) || signsIn(next.line).his > 0 || cues.some((cue) => cue.t0 >= next.t0 && cue.t0 < next.t1)) return false
      if (!goesOn(next.t0) && !next.line.includes('#')) return true
    }
  }
  /** The one setup he names up to the next blank line: whatever he says of himself there is of it. */
  const onlyOne = (mention: Mention): boolean => {
    const inPart = mentions.filter((one) => one.side !== null && partEnd[one.t0] === partEnd[mention.t0])
    return inPart.length === 1 && !notMine[mention.t0] && ['setup', 'limit', 'wish'].includes(mention.form)
  }
  /** Something of him, not only of a price that never came: "the fvg at 7322 never got filled" is the market's. */
  const ofHim = (line: string): boolean => signsIn(line).ids.some((id) => !['left', 'ran', 'sorry'].includes(id)) || (signsIn(line).ids.includes('left') && HIM.test(line))
  /**
   * "My cousin banked 18 on the 940 short. i had it drawn too and never clicked", "signal fired long, didnt listen": what someone else took, or what
   * was called, and he says of himself that he let it be. That he was flat, or somewhere else, says so only of an alert: a friend's trade is a friend's.
   */
  const letTheirs = (mention: Mention): boolean => {
    const { t0, t1, sentence } = { ...sentences.get(segs[mention.seg]!.sentence)!, sentence: segs[mention.seg]!.sentence }
    let to = t1
    for (let next = sentence + 1; next <= sentence + 2; next++) {
      const own = sentences.get(next)
      if (!own || parted(own.t0 - 1) || mentions.some((one) => one !== mention && one.side !== null && one.t0 >= own.t0 && one.t0 < own.t1)) break
      to = own.t1
    }
    if (Array.from({ length: to - t0 }, (_, n) => t0 + n).some(inIt)) return false
    if (BUT_ME.test(lineOf(t0, to))) return true
    // "Not mine but logging it so i remember: a girl in the server nailed the 7329 short": he says whose it is.
    if (NOT_MINE.test(lineOf(Math.max(0, t0 - 12), to))) return false
    const tool = A_TOOL.test(lineOf(t0, mention.t1))
    if (cues.some((cue) => (tool || (cue.firm && !IM_FLAT.test(lineOf(cue.t0, cue.t1)))) && !cue.regret && cue.t0 >= t0 && cue.t0 < to && !notMine[cue.t0] && elseOne(cue) === null)) return true
    const { ids, his } = signsIn(hisLine(t0, to).replace(new RegExp(IM_FLAT, 'g'), ' _ '))
    if (ids.some((id) => ABOUT_IT.has(id))) return true
    return his >= (tool ? 1 : ids.includes('looked') || ids.includes('after') ? 1.5 : 9)
  }
  /**
   * "7317 on the nose and i couldnt press the button", "7331, circled since sunday. it hit, i looked, i did nothing": a level with no side, and what
   * he says from there on is that he let it be. That he is flat, or that it is a line for him, says nothing of the kind.
   */
  const spokenOf = (t0: number): boolean => {
    const own = [0, 1, 2].map((step) => sentences.get(toks[t0]!.sentence + step)).filter((one) => one !== undefined && one.t0 <= partEnd[t0]!)
    const to = own.at(-1)!.t1
    const { ids, his } = signsIn(hisLine(t0, to))
    return ids.some((id) => LET_IT.has(id)) || (ids.includes('marked') && his >= 1.5) || (ids.includes('left') && HIM.test(lineOf(t0, to)))
      || cues.some((cue) => cue.firm && !cue.regret && !cue.told && !IM_FLAT.test(lineOf(cue.t0, cue.t1)) && cue.t0 >= t0 && cue.t0 < to && !notMine[cue.t0] && elseOne(cue) === null && factOf(cue) === 'fact')
  }
  /** Which way the market went from it (reading/turn.ts): in the words of its sentence and the two after it, up to another setup of his. */
  const turnAt = (t0: number, level: number | null): Direction | null => {
    const own = sentences.get(toks[t0]!.sentence)!
    const next = mentions.find((one) => one.side !== null && one.t0 > t0)
    const to = Math.min(partEnd[t0]! + 1, next?.t0 ?? Infinity, (sentences.get(toks[t0]!.sentence + 2) ?? sentences.get(toks[t0]!.sentence + 1) ?? own).t1)
    const before = mentions.findLast((one) => one.side !== null && one.t0 < t0 && one.t0 >= own.t0)
    const from = before ? before.t1 : own.t0
    const line = Array.from({ length: to - from }, (_, n) => (notMine[from + n] ? '_' : norm[from + n]!))
    const prices = new Map(line.flatMap((_, n) => (priceAt(from + n) && !notMine[from + n] ? [[n, price(from + n)] as const] : [])))
    return sideByTurn(line, prices, level === null ? null : level - from)
  }
  /** "7304 bounced to the tick and i was still drawing lines": price turned at it, and he says he was not in it. */
  const turnedWithoutHim = (level: number): Direction | null => {
    const t0 = sentences.get(toks[level]!.sentence)!.t0
    const to = (sentences.get(toks[t0]!.sentence + 2) ?? sentences.get(toks[t0]!.sentence + 1) ?? sentences.get(toks[t0]!.sentence)!).t1
    const { ids } = signsIn(hisLine(t0, Math.min(to, partEnd[t0]! + 1)))
    // ("Ran 7308 to 7336 without me" is what price did.)
    const passing = PAST_HIM.test(sentences.get(toks[level]!.sentence)!.line)
    return ids.some((id) => LET_IT.has(id) || ['idle', 'marked', ...(passing ? [] : ['left', 'no'])].includes(id)) ? turnAt(level, level) : null
  }
  /** "Missed my entry on the unicorn. ... es 7340 was the level": where the one he has told was, and no second one. */
  const isWhere = (mention: Mention): boolean => mention.price !== null && mention.side === null && WAS_THE_LEVEL.test(lineOf(segs[mention.seg]!.t0, segs[mention.seg]!.t1)) && found.some((one) => one.side === null && one.price === null && one.t0 < mention.t0)
  // He took none that day, or tells of none that he took: a setup he names with a level, a time or a name of its own is one he let go; any other word of a side is no trade.
  if (signed || noTrades) {
    const sided = mentions.filter((mention) => mention.side !== null)
    for (const mention of sided) {
      if (mention.on.some((k) => claimed.has(k)) || !(noTrades || noneTo(mention.t0))) continue
      const { t0, t1, sentence } = segs[mention.seg]!
      const own = sentences.get(sentence)!
      const line = lineOf(t0, t1)
      // A side by itself, after what set up: "1h ob, sweep, choch, long."
      const spelled = mention.form === 'plain' && t1 - t0 <= 2 && NAMES.test(lineOf(own.t0, t0))
      const named = mention.price !== null || timeIn(t0, t1) !== null || (mention.form === 'wish' ? WANTED_IT.test(lineOf(mention.t0, own.t1)) : mention.form === 'setup' || spelled || NAMES.test(line) || THERE_WAS.test(line))
      const tried = onlyPractice || isPractice(mention.t0)
      const another = someoneElse(mention) || notMine[mention.t0]!
      const theirs = !inSkipped(mention) && (tried || another)
      if (another && !tried && !otherDay(own.line) && letTheirs(mention)) {
        keep(mention, 'fact', sided)
        continue
      }
      const from = partFrom(mention.t0)
      const end = partEnd[mention.t0]!
      // (A target that was reached: no trade can be read from it, and that he let it go neither.)
      const silent = !noTrades && nobodyKnows(from, end)
      const how = !named || theirs || silent || otherDay(own.line) || AHEAD.test(own.line) || (!noTrades && (factOf(said(mention)) !== 'fact' || !(ofIt(mention) || (onlyOne(mention) && !strays(mention))))) ? 'held' : 'fact'
      keep(mention, how === 'held' && !noTrades && factOf(said(mention)) === 'asked' ? 'asked' : how, sided)
    }
    // "First came the london low run at 8:34 ... the second a retest around 10", "8:41 gap tapped. nothing": told by what the
    // market did there, and when; or by the level alone: "it touched 7309.5, my alarm rang, and i was out walking".
    const kept = found.filter((one) => one.keep)
    // ("Missed my entry on the unicorn. ... es 7340 was the level": the one he has told already, and where it was.)
    if (kept.every((one) => one.side === null && (one.price !== null || one.known === false))) for (const { t0, t1, line } of sentences.values()) {
      if (!(noTrades || noneTo(t0)) || NEVER_NEAR.test(line)) continue
      if (Array.from({ length: t1 - t0 }, (_, n) => t0 + n).some((k) => claimed.has(k)) || (notMine[t0] && !HIS_LEVEL.test(line)) || isPractice(t0) || otherDay(line) || AHEAD.test(line) || sided.some((mention) => mention.t0 >= t0 && mention.t0 < t1)) continue
      const at = timeIn(t0, t1)
      const level = mentions.find((mention) => mention.price !== null && mention.side === null && mention.t0 >= t0 && mention.t0 < t1)
      const nth = /^(?:the )?(?:first|second|third|1st|2nd|3rd|next|last|other)(?: one)? (?:was|came)/.test(line)
      const next = sentences.get(toks[t0]!.sentence + 1)
      const alike = mentions.filter((one) => one.price !== null && !parted(Math.min(one.t0, t0)))
      const his = ofHim(line) || (!!next && (ofHim(next.line) || firmly.some((cue) => cue.t0 >= next.t0 && cue.t0 < next.t1)))
        || (alike.length <= 1 && lines.some((one) => one.t0 > t0 && one.t0 <= partEnd[t0]! && ofHim(one.line)))
        || firmly.some((cue) => toks[cue.t0]!.sentence === toks[t0]!.sentence - 1 && !parted(t0 - 1) && !mentions.some((one) => one.seg === segOf[cue.t0] && (one.side !== null || one.price !== null)))
      const turned = level && !isWhere(level) && !notMine[level.t0] && !(OF_THE_DAY.test(line) && !HIS_LEVEL.test(line) && !PAST_HIM.test(line)) ? turnedWithoutHim(level.t0) : null
      if (level && turned) level.side = turned
      const mention: Mention | null = level && isWhere(level) ? null : level && turned ? level : level && !OF_THE_DAY.test(line) && !(NOW_AT.test(line) && !HIS_LEVEL.test(line)) && ((his && (ARRIVES.test(line) || HIS_LEVEL.test(line))) || spokenOf(t0)) ? level
        : (at !== null || nth) && NAMES.test(line) && !OF_THE_DAY.test(line) && his ? { t0: at ?? t0, t1: (at ?? t0) + 1, seg: segOf[at ?? t0]!, form: 'thing', side: null, price: null, limit: false, on: [at ?? t0] } : null
      if (mention) keep(mention, 'fact', [mention])
    }
  }
  // "Short 7331 out 7324. buddy got the 10:30 long, i had it marked and didnt click": the same beside trades of his own.
  if (signed && !noTrades) for (const mention of mentions) {
    if (mention.side === null || mention.on.some((k) => claimed.has(k)) || noneTo(mention.t0) || !(someoneElse(mention) || notMine[mention.t0]) || onlyPractice || isPractice(mention.t0) || otherDay(sentences.get(segs[mention.seg]!.sentence)!.line)) continue
    if (letTheirs(mention)) keep(mention, 'fact', mentions.filter((one) => one.side !== null))
  }
  // What no cue has settled: small signs add up (reading/signs.ts). A setup named as a thing ("the 7316 long") needs one of him, one told
  // as a trade is ("7316 long, ...") needs two; and where he goes on to say that he got in, or got out, it is his trade.
  for (const mention of mentions) {
    // (A level with no side is a setup only where he tells no trade: "pdh 7344 still sitting there" beside one is where price is.)
    if (isWhere(mention) || (mention.side === null && (mention.price === null || NEVER_NEAR.test(sentences.get(segs[mention.seg]!.sentence)!.line) || mention.form === 'plain' || !(noTrades || noneTo(mention.t0)) || NOW_AT.test(lineOf(segs[mention.seg]!.t0, mention.t1)) || !spokenOf(sentences.get(segs[mention.seg]!.sentence)!.t0))) || mention.form === 'did' || inHand.has(mention) || mention.on.some((k) => claimed.has(k)) || notMine[mention.t0] || isPractice(mention.t0) || someoneElse(mention) || (logged(mention) && chance(mention))) continue
    const reached = around(mention)
    if (!reached) continue
    const [from, to] = reached
    // "The short was the only clean one": with trades on the day, one named by its side alone is most likely one of them.
    if (known.length > 0 && mention.price === null && timeIn(from, to) === null) continue
    const line = Array.from({ length: to - from }, (_, n) => from + n).map((k) => (mention.on.includes(k) && !priceAt(k) ? '' : notMine[k] ? '_' : toks[k]!.sentence !== toks[Math.max(from, k - 1)]!.sentence ? `\n${norm[k]}` : norm[k]!)).filter(Boolean).join(' ').replaceAll(' \n', '\n')
    const signs = signsIn(line)
    const firm = firmly.some((cue) => cue.t0 >= from && cue.t1 <= to && (!logged(mention) || reaches(cue, mention)))
    const named = mention.side !== null && ['setup', 'limit', 'wish', 'level'].includes(mention.form)
    const score = signs.all + (firm ? 1 : 0)
    if (signs.his + (firm ? 1 : 0) < 1 || score < (named ? 1 : 2) || (!firm && signs.out < 1 && (!named || signs.soft))) continue
    const cue: Cue = { t0: mention.t0, t1: mention.t1, why: 'said', firm: false, back: false, regret: false, order: false, quiet: false, deed: false, leaves: false, told: null }
    if (factOf(cue) !== 'fact') continue
    const own = [...new Set(Array.from({ length: to - from }, (_, n) => segOf[from + n]!))]
    make(mention, cue, 'said', 'fact', own, null, new Set(Array.from({ length: to - from }, (_, n) => from + n)))
  }
  if (found.length === 0 && !noTrades && !noneTold && notHis.length === 0) return firstTry.length === 0 ? EMPTY : { ...EMPTY, first: firstTry.map((k) => ({ from: toks[k]!.from, to: toks[k]!.to })) }

  // ---- the sentences after it that go on about it: "it ran 20", "hands wouldnt move"
  found.sort((a, b) => a.t0 - b.t0)
  for (const one of found) {
    const last = Math.max(...one.segs)
    if (segs[last + 1]?.sentence === segs[last]!.sentence) continue
    for (let sentence = segs[last]!.sentence + 1; sentence <= segs[last]!.sentence + 4 && sentences.has(sentence); sentence++) {
      const own = sentenceSegs(sentence)
      const { t0, t1, line } = sentences.get(sentence)!
      const about = GOES_ON.test(line) || cues.some((cue) => !cue.told && cue.t0 >= t0 && cue.t0 < t1)
      if (claimed.has(t0) || t1 - t0 > 18 || !about || own.some((index) => segTrades[index]! > 0 || inSeg(index).some((mention) => mention.side !== null))) break
      own.forEach((index) => one.segs.add(index))
      claim(one)
    }
  }

  // "7312 bouncing again. id be long if ...", "7331 tapped, ... no way i was shorting that": a side let go with no level of its own is of
  // the one level told right beside it, when there is one and it is where price came to.
  for (const one of found) {
    if (one.side === null || one.price !== null || !one.keep) continue
    const at = segs[one.mention.seg]!.sentence
    const around = mentions.filter((mention) => mention.price !== null && Math.abs(segs[mention.seg]!.sentence - at) <= 1 && !parted(Math.min(mention.t0, one.t0)))
    const same = around.filter((mention) => segs[mention.seg]!.sentence === at)
    // "An hour on it was 7334 for that short once more": the one level in its own sentence, before the ones beside it.
    const near = same.length === 1 && same[0]!.t0 < one.t0 ? same : around
    const [level] = near
    // "So theres the short. 7336.": by itself, right after it.
    const behind = level ? sentences.get(segs[level.seg]!.sentence)! : null
    if (near.length !== 1 || !level || !behind || level.side !== null || (segs[level.seg]!.sentence > at && behind.t1 - behind.t0 > 2) || NOW_AT.test(lineOf(segs[level.seg]!.t0, segs[level.seg]!.t1))) continue
    const line = lineOf(segs[level.seg]!.t0, segs[level.seg]!.t1)
    const named = HIS_LEVEL.test(lineOf(segs[Math.max(0, level.seg - 1)]!.t0, level.t1))
    if (one.only && !named && near !== same) continue
    if (level.on.some((k) => inHand.has(level) || inIt(k))) continue
    // "Stop hunt under the lows at 7302, i know the long, i call the long, and i dont take the long": one level and one side in one sentence.
    const oneOfEach = (near === same || segs[level.seg]!.sentence > at) && new Set(mentions.filter((mention) => mention.side !== null && segs[mention.seg]!.sentence === at).map((mention) => mention.side)).size === 1 && !/(?:^| )(?:stop|sl|tp|target|tgt|now|to|above|below|over|past|until|till|til)$/.test(lineOf(segs[level.seg]!.t0, level.t0))
    if ((claimed.has(level.t0) && !one.segs.has(level.seg)) || (level.form !== 'level' && level.form !== 'limit' && !ARRIVES.test(line) && !named && !oneOfEach)) continue
    one.price = level.price
    one.segs.add(level.seg)
    if (one.only) for (let k = level.t0; k < level.t1; k++) one.only.add(k)
    claim(one)
  }
  // "Took a pass on 7333. short was fine, i wasnt": a level let go, and right after it the one side he names, with no price of its own.
  const only = new Set(mentions.filter((mention) => mention.side !== null && !notMine[mention.t0] && !someoneElse(mention)).map((mention) => mention.side))
  if (only.size === 1 && !mentions.some((mention) => mention.side !== null && mention.price !== null)) for (const one of found) {
    if (one.side !== null || one.price === null || !one.keep || found.filter((other) => other.keep && other.price !== null).length !== 1) continue
    const beside = mentions.find((mention) => mention.side !== null && Math.abs(segs[mention.seg]!.sentence - segs[one.mention.seg]!.sentence) <= 1 && !parted(Math.min(mention.t0, one.t0)) && !NOT_THE_SIDE.test(lineOf(Math.max(0, mention.t0 - 3), mention.t0)))
    if (beside) one.side = beside.side
  }
  // "7304 bounced to the tick and i was still drawing lines", "asia high got run, shift down. froze": what the market did there says the side.
  for (const one of found) {
    // (With no level told the side is his to say: "onl swept, 1m shift, all of it. stood aside".)
    const level = one.side !== null || one.price === null || !one.keep || notMine[one.t0] || !(noTrades || noneTo(one.t0)) ? undefined : one.mention.on.find((k) => priceAt(k))
    if (level !== undefined) one.side = turnAt(level, level)
  }
  // "Would have been 7345 to 7319 if i just let the limit sit": the way it would have gone says the side.
  for (const one of found) {
    if (one.side !== null || one.price === null || !one.keep) continue
    const { line } = sentences.get(segs[one.mention.seg]!.sentence)!
    const went = WOULD_RUN.exec(line)
    if (!went) continue
    const { tokAt } = sentences.get(segs[one.mention.seg]!.sentence)!
    const [a, b] = [...went[0].matchAll(/#p/g)].map((at) => price(tokAt(went.index + at.index)))
    if (a !== undefined && b !== undefined && a !== b && a === one.price) one.side = a < b ? 'long' : 'short'
  }
  // "My buddy took the long i told him about. i didnt take it myself": which one, by what was told of them just before.
  for (const one of found) {
    if (one.side !== null || one.price !== null || !one.keep) continue
    const at = segs[one.mention.seg]!.sentence
    const theirs = mentions.filter((mention) => mention.side !== null && (notMine[mention.t0] || someoneElse(mention)) && segs[mention.seg]!.sentence <= at && segs[mention.seg]!.sentence >= at - 1)
    const [call] = theirs
    if (theirs.length !== 1 || !call || claimed.has(call.t0)) continue
    one.side = call.side
    one.price = call.price
    one.segs.add(call.seg)
    claim(one)
  }
  // "Bearish breaker 7337, stop would be 7341", "never bought the 7277 breaker": the side, in the words for the block, by where his stop
  // or his target would be, or in the verb of what he did not do. Only when all that say something say the same.
  for (const one of found) {
    if (one.side !== null || !one.keep) continue
    const line = [...one.segs].sort((a, b) => a - b).map((index) => lineOf(segs[index]!.t0, segs[index]!.t1)).join(' ')
    const says = new Set<Direction>()
    if (BEARISH.test(line)) says.add('short')
    if (BULLISH.test(line)) says.add('long')
    const verb = NOT_DONE.exec(line)
    if (verb) says.add(/^(?:s|o)/.test(verb[1]!) ? 'short' : 'long')
    if (one.price !== null) for (const index of one.segs) for (let k = segs[index]!.t0; k < segs[index]!.t1; k++) {
      const to = priceAt(k) && price(k) !== one.price ? /(?:^| )(stop|sl|tp|target|tgt)(?: (?:was|is|at|of|would|wouldve|be|been|goes|above|below|under|over|just|like|around|[-–=:]))* $/.exec(`${lineOf(segs[index]!.t0, k)} `) : null
      if (to && Math.abs(price(k) - one.price) <= NOT_THERE(one.price)) says.add((price(k) > one.price) === /^(?:stop|sl)$/.test(to[1]!) ? 'short' : 'long')
    }
    if (says.size === 1) one.side = [...says][0]!
  }

  // ---- told twice is told once
  const minuteOf = (one: Found): number | null => {
    const clock = (min: number, fixed: boolean): number => (!fixed && min < 420 ? min + 720 : min)
    const side = one.mention.side === null ? -1 : one.mention.on[0]!
    // "the 910 long": a bare clock in front of its side.
    for (let k = side - 1; k >= one.mention.t0 && side >= 0; k--) {
      const tok = toks[k]!
      if (tok.kind === 'num' && tok.whole && !tok.suffix && !tok.mark && tok.value >= 100 && tok.value <= 1659 && tok.value % 100 <= 59) return clock(Math.floor(tok.value / 100) * 60 + (tok.value % 100), false)
    }
    const order = [one.mention.seg, ...[...one.segs].filter((index) => index !== one.mention.seg && segs[index]!.sentence === segs[one.mention.seg]!.sentence), ...[...one.segs].filter((index) => segs[index]!.sentence !== segs[one.mention.seg]!.sentence)]
    for (const index of order) {
      for (const fact of facts) {
        if (fact.kind !== 'time' || fact.tok < segs[index]!.t0 || fact.tok >= segs[index]!.t1 || (one.only && !one.only.has(fact.tok))) continue
        if (['from', 'til', 'till', 'until', 'since', 'before', 'by', 'to'].includes(at(fact.tok - 1, fact.tok))) continue
        return clock(fact.min, fact.fixed)
      }
    }
    for (const index of order) for (let k = segs[index]!.t0; k < segs[index]!.t1; k++) if (bareClock(k) && (!one.only || one.only.has(k))) return Math.floor(toks[k]!.value / 100) * 60 + (toks[k]!.value % 100)
    return null
  }
  const marketOf = (one: Found): InstrumentKey | null => {
    for (const index of [one.mention.seg, ...one.segs]) for (let k = segs[index]!.t0; k < segs[index]!.t1; k++) if (INSTRUMENTS.has(norm[k]!) && (!one.only || one.only.has(k)) && !besideOnly(norm, k) && !(one.price !== null && otherScale(/NQ/.test(INSTRUMENTS.get(norm[k]!)!) ? 'NQ' : 'ES', [one.price / 100]))) return INSTRUMENTS.get(norm[k]!)!
    return null
  }
  const all = found.map((one) => ({ one, minute: minuteOf(one), market: marketOf(one) }))
  const kept: typeof all = []
  for (const item of all) {
    const twin = kept.find(({ one, minute }) => {
      if (one.keep !== item.one.keep || (one.side !== null && item.one.side !== null && one.side !== item.one.side)) return false
      if (one.price !== null && item.one.price !== null) return Math.abs(one.price - item.one.price) <= (one.price >= 1_000_000 ? 400 : 100)
      return minute !== null && item.minute !== null && Math.abs(minute - item.minute) <= 15 && one.side === item.one.side
    })
    if (!twin) {
      kept.push(item)
      continue
    }
    // Two stretches cut inside one segment stay cut; whole ones are joined.
    if (twin.one.only || item.one.only) twin.one.only = new Set([...tokensOf(twin.one, segs), ...tokensOf(item.one, segs)])
    item.one.segs.forEach((index) => twin.one.segs.add(index))
    twin.one.side ??= item.one.side
    twin.one.price ??= item.one.price
    twin.one.soft &&= item.one.soft
    twin.minute ??= item.minute
    twin.market ??= item.market
    if (twin.one.known && !item.one.known && item.one.why !== 'said') saysWhy(twin.one, item.one.why, item.one.cueToks)
  }

  // ---- as he wrote it
  const spansOf = (list: readonly number[]): Span[] => {
    const out: Span[] = []
    let last = -2
    for (const k of list) {
      if (k === last + 1) out[out.length - 1]!.to = toks[k]!.to
      else out.push({ from: toks[k]!.from, to: toks[k]!.to })
      last = k
    }
    return out
  }
  const seen = new Set<number>()
  const market = kept.some(({ one }) => one.keep) ? marketIn() : null
  const passes: Pass[] = []
  const held: PassReading['held'] = []
  const mine = new Set<number>()
  for (const { one, minute, market: name } of kept) {
    const own = tokensOf(one, segs).filter((k) => !seen.has(k))
    own.forEach((k) => { seen.add(k); mine.add(k) })
    // Told a second time inside the words of the first ("sat out the short, b fired but i passed"): nothing of its own.
    if (own.length === 0) continue
    const spans = spansOf(own)
    if (!one.keep) {
      held.push(...spans.map((span) => ({ ...span, known: one.known, asked: one.asked })))
      continue
    }
    let after: number | null = null
    let afterAt: Span | null = null
    for (const sentence of new Set(own.map((k) => toks[k]!.sentence))) {
      const { line, tokAt } = sentences.get(sentence)!
      for (const move of line.matchAll(RAN_ON)) {
        const from = tokAt(move.index)
        const at = tokAt(move.index + move[0].indexOf('#n'))
        const value = toks[at]!.value
        // "Already up 300, let it go": his day, not how far it went.
        if (/^(?:up|down)$/.test(move[1]!) && /(?:^| )(?:i|im|ive|id|already|me|was still)(?: |$)/.test(lineOf(Math.max(from - 3, sentences.get(sentence)!.t0), from))) continue
        if ((after !== null && after > 0) || !own.includes(at) || at < one.mention.t0 || value <= 0 || value > 500 || /m|h|k|x|r/.test(toks[at]!.suffix) || (!move[3] && !/^(?:ran|went|dropped|dumped|ripped|climbed|moved|flew|popped|fell|rallied|puked|bounced|up|down|run|go)$/.test(norm[at - 1]!))) continue
        const [before, behind] = [clauseBefore(line, move.index + move[0].indexOf('#n')), ` ${line.slice(move.index + move[0].indexOf('#n') + 2).trim()} `]
        if (noMove(before, behind, aheadOf(line.slice(0, move.index + move[0].indexOf('#n')), before))) continue
        const went = signedFor(one.side, /tick/.test(move[3] ?? '') ? value / 4 : value, before, behind)
        if (after !== null && farthest([after, went]) === after) continue
        after = went
        afterAt = { from: toks[from]!.from, to: toks[Math.min(at + (move[3] && toks[at]!.suffix === '' ? 1 : 0), toks.length - 1)]!.to }
      }
    }
    const heading = one.head && one.head.length > 0 && !one.head.some((index) => one.segs.has(index)) ? { from: toks[segs[Math.min(...one.head)]!.t0]!.from, to: toks[segs[Math.max(...one.head)]!.t1 - 1]!.to } : null
    const from = segs[Math.min(...one.segs)]!.t0
    passes.push({
      why: one.why, sure: one.sure, side: one.side, market: name, price: one.price, minute, after, afterAt, heading, spans, known: one.known, soft: one.soft, another: one.another, names: [], told: 'plain',
      keys: (market?.features ?? []).filter((feature) => feature.mode === 'seen' && !feature.key.startsWith('tf:') && spans.some((span) => feature.from >= span.from && feature.to <= span.to)).map((feature) => feature.key),
      tool: norm.slice(from, one.mention.t1).some((word, offset) => TOOL.has(word) && own.includes(from + offset)),
      cue: { from: toks[one.cueToks[0]]!.from, to: toks[one.cueToks[1] - 1]!.to },
      ...(one.saidToks && { firstCue: { from: toks[one.saidToks[0]]!.from, to: toks[one.saidToks[1] - 1]!.to } })
    })
  }
  for (const cue of notHis) held.push({ from: toks[cue.t0]!.from, to: toks[cue.t1 - 1]!.to, known: true, asked: true })
  // The same setup named elsewhere in his words is no trade either: "short mes 7311" ... "loved the 7311 short, no fill".
  const sameOne = (mention: Mention): boolean => passes.some((pass) => (pass.side === null || pass.side === mention.side) && (pass.price === null || mention.price === null || pass.price === mention.price))
  const alone = passes.length > 0 && (noTrades || noneTold || !segs.some((seg, index) => {
    for (let k = seg.t0; k < seg.t1; k++) if (!mine.has(k) && inIt(k)) return true
    if (inSeg(index).some((mention) => inHand.has(mention) && !mention.on.some((k) => mine.has(k)))) return true
    return inSeg(index).some((mention) => mention.side !== null && !mention.on.some((k) => mine.has(k)) && (mention.form === 'did' || (mention.form === 'plain' && !sameOne(mention))))
  }))
  const asks = toks.map((tok) => whose.some((span) => span.who === 'asked' && tok.from >= span.from && tok.to <= span.to))
  // "No trades today. pdl swept, 7334 held and we closed at 7351": the prices of a day he stood out of. So are the numbers beside a
  // setup he let go, where it is all he tells: "one lousy tick. then straight up 25".
  if (noTrades || signed || alone) segs.forEach((seg, index) => {
    if (inSeg(index).some(isWhere) || (!noTrades && !alone && !noneTo(seg.t0))) return
    const own = Array.from({ length: seg.t1 - seg.t0 }, (_, n) => seg.t0 + n).filter((k) => !seen.has(k))
    // A side, a number or a word of how a trade went would make one; what he saw and felt stays his.
    const makes = (k: number): boolean => toks[k]!.kind === 'num' || toks[k]!.kind === 'time' || (!noTrades && (sideAt.has(k) || norm[k] === 'long' || norm[k] === 'short' || HOW_IT_WENT.has(norm[k]!)))
    if (own.some(makes)) held.push(...spansOf(own).map((span) => ({ ...span, known: false, asked: own.every((k) => asks[k]!) })))
  })
  return { passes, held, alone, first: spansOf([...new Set(firstTry)].sort((a, b) => a - b)) }
}

const ENDED = set('out|stopped|covered|closed|exited|flat')
const LOSSES = set('loss|win|be|breakeven|gain|profit|scratch|winner|loser|small|tiny')
const tokensOf = (one: Pick<Found, 'segs' | 'only'>, segs: readonly Seg[]): number[] => {
  const out: number[] = []
  for (const index of [...one.segs].sort((a, b) => a - b)) for (let k = segs[index]!.t0; k < segs[index]!.t1; k++) if (!one.only || one.only.has(k)) out.push(k)
  return out
}

export const passesIn = (text: string, context: PassContext = {}): Pass[] => readPasses(text, context).passes

/**
 * Words he adds to a trade he told Q of, saying that he did not take it: "short mes 7311", then "really
 * liked that short, never got filled". Only when they are about that one (the same side, level, time and
 * market, where both say it; never "the next one", "another"), and nothing in any of them is a trade he took.
 */
export function letGoAfter(before: string, words: string, prior: { side: Direction | null; market: string | null; minute: number | null }, context: PassContext = {}): boolean {
  const { passes, alone } = readPasses(`${before}\n${words}`, context)
  const own = passes.filter((pass) => pass.cue.from > before.length)
  return alone && own.length > 0 && !OTHER_ONE.test(words) && own.every((pass) =>
    (pass.side === null || prior.side === null || pass.side === prior.side) && (pass.market === null || prior.market === null || pass.market === prior.market) && (pass.minute === null || prior.minute === null || pass.minute === prior.minute))
}

/** What the words of one setup let go say of it. `tool`: an indicator’s call he turned down, which is no hesitation of his. */
export interface PassValue {
  why: PassWhy
  price: Hundredths | null
  minute: number | null
  tool?: true
}
/** The setups let go in his words as facts, each followed by how far he says it went after. */
export function passFacts(text: string, source: { shelf: Fact['from']['shelf']; id: string; ref?: Fact['from']['ref']; day: DayKey; at?: number | null }, context: PassContext = {}): Fact[] {
  return passesIn(text, context).flatMap((pass): Fact[] => {
    const base = {
      day: source.day, market: pass.market, side: pass.side, keys: pass.keys, at: source.at ?? null,
      from: { shelf: source.shelf, id: source.id, ...(source.ref ? { ref: source.ref } : {}) }
    }
    const value: PassValue = { why: pass.why, price: pass.price, minute: pass.minute, ...(pass.tool ? { tool: true as const } : {}) }
    const span = { from: Math.min(pass.spans[0]!.from, pass.cue.from), to: Math.max(pass.spans[pass.spans.length - 1]!.to, pass.cue.to) }
    const facts: Fact[] = [{ ...base, type: 'pass', value, stance: 'saw', sure: pass.sure, span, why: `pass:${pass.why}` }]
    if (pass.after !== null && pass.after > 0 && pass.afterAt) facts.push({ ...base, type: 'after', value: { points: pass.after }, stance: 'saw', sure: 'said', span: pass.afterAt, why: 'pass:after' })
    return facts
  })
}
