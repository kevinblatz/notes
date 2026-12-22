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
import { editDistance } from '../dictionary'
import { readMarket } from '../marketRead'
import type { InstrumentKey } from '../risk'
import type { Speller } from '../spelling'
import { allFacts, hisTaking, letGoIn, levelOf, tokenize, tookNoTrade, type Tok } from '../trades/dayreader/scan'
import { besideOnly, otherScale } from './beside'
import * as LX from '../trades/reader/lexicon'
import type { DayKey, Direction, Hundredths } from '../trades/types'
import type { Fact } from './fact'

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
  /** How far he says it went after, in points: his words, never a result. */
  after: number | null
  /** Where he says how far it went. */
  afterAt: Span | null
  /** An indicator called it, and he turned it down. */
  tool: boolean
  /** The words that say he did not take it. */
  cue: Span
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
/** What else can freeze, or be the one a cue is about. */
const THINGS = set('screen|screens|chart|charts|platform|laptop|computer|pc|phone|tradingview|tv|broker|dom|internet|wifi|app|mouse')
const MARKET = set('price|market|markets|it|candle|candles|tape|es|mes|nq|mnq|algo|algos')
const BETWEEN = set('just|also|still|again|barely|only|literally|totally|completely|basically|even|kinda|prob|probably|really|finally|and|but|so|then|was|were|got|is|am|had|have|def|definitely|actually|ofc|always')
const DENIED = set('glad|never|not|didnt|dont|wasnt|isnt|aint|no|almost|nearly|wouldve|shouldve|couldve|would|should|might|if')
const NOT_FACT = set('never|didnt|not|dont|couldnt|cant|wouldnt|wasnt|wont|without|almost|nearly|shouldve|wouldve|couldve|if|would|should|could|wanted|gonna|hesitated')
const PLACES = set('on|in|with|for|to|told')

const DAYS = '(?:mon|tues|wednes|thurs|fri|satur|sun)days?|mon|tue|tues|wed|thu|thur|thurs|fri'
const OTHER_DAY = words(`yesterday(?! (?:high|low))|the other day|last (?:week|month|year|time|night|session|${DAYS})|(?:that|on|since|from|this past) (?:${DAYS})`)
const HABIT = words(`${LX.GENERAL_CLAUSE}|${LX.HYPOTHETICAL_SENTENCE}|my rule|rule|rules|lesson|remember|goal|stop doing`)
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
const THAT_ONE = set('on|of|outta|saw|had|passed|skipped|missed|ignored|trust|wanted|for|from|off')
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
const BUYS = words('buy (?:limit|order|stop)|(?:limit|order|bid) to (?:buy|go long)|limit (?:buy|long)')
const SELLS = words('sell (?:limit|order|stop)|(?:limit|order|offer) to (?:sell|short|go short)|limit (?:sell|short)')
const HAD_TO = words('(?:had|have) to (?:go|leave|run|drive|step away|pick up|take a call)')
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
const COUNTS: Record<string, number> = { both: 2, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5 }
const LIMIT_WORD = words(LX.PASS_LIMITS)
const REACHED = /(?<![^ ])(low|lows|lod|bottom|high|highs|hod|top|(?<=(?:price|it|es|mes|nq|mnq) (?:only |just )?)(?:turned|topped|bottomed|reversed|stopped|died|bounced|rejected|got)(?: (?:up|down|out|to|around))?)(?: (?:was|were|is|of|at|only|just|like|for|the|day|today)){0,4} (#p)(?![^ ])/g
const TURNED_SHORT = /(?<![^ ])(?:turned|reversed|bounced|topped|bottomed|died|rejected|stopped|left|got within)(?: (?:around|up|down|out|just|right|like))* (?:a|an|one|two|three|half a|a couple|a few|couple|few|#n)(?: (?:single|fucking|damn|lousy))? (?:ticks?|pts?|points?) (?:above|below|before|short|away|shy|off|in front|under|over)(?! (?:of |from )?(?:my|the) (?:stop|sl|tp|tp1|tp2|target|exit))(?![^ ])/
/** He says that he took none: whatever he names after it is no trade of his. */
const NO_TRADES = /(?<![^ \n])(?:no|zero|0|#n) trades(?: (?:taken|for me|on the day))?(?: today)?(?= ?(?:$|[\n.,;!:]))|(?<![^ \n])(?:didnt|did not) (?:trade|take (?:any|a single|one)(?: trades?)?) today(?= ?(?:$|[\n.,;!:]))|(?<![^ \n])took (?:nothing|none|no trades|zero trades) today(?= ?(?:$|[\n.,;!:]))/
/** The same said in fewer words, which stand beside a trade as well ("then a short at 7334, stayed out"): only where none is told. */
const NO_TRADE_DAY = /(?<![^ \n])(?:(?:flat|no trade) day|(?:stayed|sat) out(?: today| all day| the (?:whole )?(?:day|session|morning))?|(?:didnt|did not) trade)(?= ?(?:$|[\n.,;!:]))/

const INSTRUMENTS = new Map<string, InstrumentKey>(LX.DEFAULT_INSTRUMENTS.flatMap((one) => one.aliases.split('|').filter((alias) => !/[ !]/.test(alias)).map((alias) => [alias, one.key as InstrumentKey] as const)))
const NAMES = words([...LX.DEFAULT_CONFLUENCES.filter((item) => !['killzone', 'macro', 'htf-aligned', 'premium-discount'].includes(item.id)), ...LX.DEFAULT_SETUPS].map((item) => item.aliases).join('|') + '|swept|(?:#n|the|a|bullish|bearish) shift')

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
  /** Read by the words both readers know: the tokens they reach. */
  told: Set<number> | null
}
interface Found extends Omit<Pass, 'keys' | 'after' | 'afterAt' | 'cue' | 'spans' | 'heading' | 'market' | 'minute' | 'tool'> {
  on: Set<number>
  t0: number
  cueToks: [number, number]
  segs: Set<number>
  /** The tokens of `segs` that are no part of it, where only a stretch of one belongs to it. */
  only: Set<number> | null
  head: number[] | null
  mention: Mention
  keep: boolean
  asked: boolean
}

const EMPTY: PassReading = { passes: [], held: [], alone: false, first: [] }

/** Every setup let go in his words, in the order told, each once. */
export function readPasses(text: string, context: PassContext = {}): PassReading {
  if (!/[a-z]/i.test(text)) return EMPTY
  const toks = context.toks ?? tokenize(text, context.speller ?? null)
  const cache = new Map<string, string>()
  const norm = toks.map((tok, i) => {
    if (tok.kind === 'word') return plain(tok, context.speller, cache)
    if (tok.kind === 'time') return '#t'
    if (tok.kind === 'punct') return tok.raw
    const next = toks[i + 1]
    const unit = next?.kind === 'word' && next.sentence === tok.sentence && UNITS.has(next.w)
    return tok.kind === 'num' && !tok.suffix && !tok.mark && !unit && inScale(tok.value) ? '#p' : tok.suffix && UNITS.has(tok.suffix) ? `#n ${tok.suffix}` : '#n'
  })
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

  const cues: Cue[] = []
  const lines = [...sentences.values()]
  const whole = lines.map((sentence) => sentence.line).join('\n')
  const starts: number[] = []
  lines.reduce((at, sentence) => (starts.push(at), at + sentence.line.length + 1), 0)
  for (const cue of CUES) {
    for (const found of whole.matchAll(cue.find)) {
      let n = lines.length - 1
      while (n > 0 && starts[n]! > found.index) n--
      const from = found.index - starts[n]!
      if (/passed$/.test(found[0]) && PASSED_IT.test(whole.replaceAll('\n', ' '))) continue
      // ("and just... no": the marks between are sentences of their own.)
      const after = lines.slice(n + 1).find((sentence) => /[a-z#]/.test(sentence.line))
      const next = after?.line ?? ''
      if (cue.beside && !cue.beside.test(lines[n]!.line) && !cue.beside.test(next) && !(cue.quiet && cue.beside.test(lines[n - 1]?.line ?? ''))) continue
      // The word it needs, said right after: a part of it.
      const ending = after && cue.near?.startsWith('^') ? cue.beside!.exec(next) : null
      cues.push({ t0: lines[n]!.tokAt(from), t1: ending ? after!.tokAt(ending[0].length - 1) + 1 : lines[n]!.tokAt(from + found[0].length - 1) + 1, why: cue.why, firm: !!cue.firm, back: !!cue.back, regret: !!cue.regret, order: !!cue.order, quiet: !!cue.quiet, told: null })
    }
  }
  const limits = lines.some((sentence) => LIMIT_WORD.test(sentence.line))
  const labelled = lines.some((sentence) => LABEL.test(sentence.line) || LIST_HEAD.test(sentence.line) || ONLY_TOOK.test(sentence.line) || STILL_IN.test(sentence.line))
  const noneSaid = NO_TRADES.test(whole) || NO_TRADE_DAY.test(whole)
  // ("skipped the 7303 long, scared after 2 losses": whether that is all he tells is still to be said.)
  if (cues.length === 0 && context.othersOnly && !limits && !labelled && !noneSaid && !text.includes('?') && !NOT_HIS.test(whole) && !EARLIER_RESULT.test(text)) return EMPTY
  const known = context.prices ?? []
  const named = toks.map((tok) => (tok.kind === 'word' ? INSTRUMENTS.get(tok.w) : undefined)).find((key) => key !== undefined) ?? context.instrument ?? null
  const facts = allFacts(toks, levelOf(toks, known, named === null ? null : /NQ/.test(named) ? 'NQ' : 'ES'))
  for (const gone of letGoIn(toks, facts)) {
    const line = norm.slice(gone.at, gone.at + gone.length).join(' ')
    const rest = norm.slice(gone.at + gone.length, gone.at + gone.length + 12).join(' ')
    const why: PassWhy = /fill|limit|order|bid|offer/.test(line) || (/^missed/.test(line) && /(?:^| )by (?:(?:a|one|two|three|like|just) )?(?:#n )?(?:ticks?|pts?|points?|hair)/.test(rest)) ? 'noFill' : /^(?:skipped|passed|i passed|sat|stayed|cancell?ed)/.test(line) ? 'choice' : 'said'
    const had = cues.find((cue) => cue.told && cue.t0 === gone.at)
    if (had) gone.toks.forEach((k) => had.told!.add(k))
    else cues.push({ t0: gone.at, t1: gone.at + gone.length, why, firm: true, back: false, regret: false, order: false, quiet: false, told: new Set(gone.toks) })
  }
  if (cues.length === 0 && !limits && !labelled && !noneSaid) return EMPTY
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
  const verdicts: Array<0 | 1 | 2 | undefined> = []
  /** Sentences that say he was not in it: what "hit tp" there is the market's. */
  const notIn = new Set(cues.filter((cue) => NOT_IN.test(lineOf(cue.t0, cue.t1))).map((cue) => toks[cue.t0]!.sentence))
  const did = (k: number): 0 | 1 | 2 => (verdicts[k] ??= taken(k))
  const taken = (k: number): 0 | 1 | 2 => {
    if (cueTok.has(k)) return 0
    const tok = toks[k]!
    const word = norm[k]!
    // "Shouldve cut it at 7336", "didnt move my stop": what he did not do with it, he could only do in it.
    if (tok.kind === 'word' && SHOULD_MANAGE.test(lineOf(Math.max(segs[segOf[k]!]!.t0, k - 3), k + 4))) return 2
    const next = at(k + 1, k)
    const before = at(k - 1, k)
    if (tok.kind === 'num') {
      const signed = ['+', '-', '−'].includes(tok.mark) || (tok.mark === '$' && /^[+\-−]$/.test(before))
      return signed && !denied(k) && !markets(k - 1) ? 1 : 0
    }
    if (tok.kind !== 'word') return 0
    switch (word) {
      case 'shorted': case 'longed': case 'entered': case 'reentered': case 'covered': case 'exited': case 'scalped': case 'scaled': case 'trimmed': case 'trailed': case 'flattened': case 'bought': case 'sold':
        if (['off', 'into', 'above', 'below'].includes(next)) return 0
        return denied(k) || !hisTaking(toks, k) ? 0 : 1
      case 'took': case 'caught': case 'grabbed':
        if (['out', 'off', 'too', 'over', 'forever', 'liquidity', 'a while'].includes(next) || (word === 'took' && tookNoTrade(toks, k)) || denied(k) || !hisTaking(toks, k)) return 0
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
      case 'filled':
        return !denied(k) && (number(k + 1, k) || ['at', '@', 'me'].includes(next) || ['got', 'finally', 'was', 'i'].includes(before)) ? 2 : 0
      case 'stopped':
        if (/ing$/.test(next)) return 0
        return !denied(k) && (next === '' || number(k + 1, k) || ['out', 'at', '@', 'me', 'myself'].includes(next) || (next === 'for' && (number(k + 2, k) || ['a', 'be'].includes(at(k + 2, k)))) || ['got', 'was', 'and'].includes(before) || toks[k + 1]?.kind === 'punct') ? 1 : 0
      case 'closed':
        return !denied(k) && hisTaking(toks, k) && (number(k + 1, k) || ['it', 'at', '@', 'half', 'out', 'them', 'early', 'manually', 'by'].includes(next)) ? 1 : 0
      case 'out':
        if (number(k + 1, k)) return 1
        if (['at', '@', 'for', 'around'].includes(next) && (number(k + 2, k) || (next === 'for' && ['a', 'be'].includes(at(k + 2, k)) && LOSSES.has(at(k + 3, k))))) return 1
        return ['be', 'breakeven', 'flat', 'even', 'early'].includes(next) || (['got', 'im', 'was', 'all'].includes(before) && !['of', 'with', 'for', 'at', 'on', 'eating', 'getting'].includes(next)) ? 1 : 0
      case 'in':
        // "my order was in at 7417", "bid was in, never tapped": the order is in, not he.
        if (['was', 'is', 'sat', 'still', 'already'].includes(before) && norm.slice(segs[segOf[k]!]!.t0, k).some((one) => LIMITS.has(one))) return 0
        if (['#p'].includes(next) || (['at', '@', 'from'].includes(next) && at(k + 2, k) === '#p')) return 1
        if (!['im', 'was', 'already', 'still', 'finally'].includes(before) || denied(k)) return 0
        return next === '' || toks[k + 1]?.kind === 'punct' || ['it', 'already', 'from', 'with', 'long', 'short', 'now', 'one'].includes(next) || (['the', 'a', 'my', 'that'].includes(next) && ['long', 'short', 'trade', 'position'].includes(at(k + 2, k))) ? 2 : 0
      case 'for':
        if (['ran', 'went', 'good', 'dropped', 'waiting', 'looking', 'would', 'been', 'ripped'].includes(before)) return 0
        return LOSSES.has(next === 'a' || next === 'the' ? at(k + 2, k) : next) && !denied(k) ? 1 : 0
      case 'hit':
        if (notIn.has(tok.sentence)) return 0
        if (hisTaking(toks, k) && !denied(k) && ['the', 'a', 'that', 'another'].includes(next) && /^hit (?:the|a|that|another) (?:#p )?(?:long|short)(?: |$)/.test(lineOf(k, k + 5))) return 1
        if (['stop', 'sl', 'be'].includes(next === 'my' || next === 'the' ? at(k + 2, k) : next)) return next === 'the' || denied(k) ? 0 : 1
        if (['tp', 'tp1', 'tp2', 'target'].includes(next === 'my' || next === 'the' ? at(k + 2, k) : next)) return markets(k - 1) || denied(k) || ['and', 'then'].includes(before) ? 0 : 1
        return 0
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
        return !denied(k) && (next === 'me' || (/^#[nt]/.test(next) && hisTaking(toks, k) && !markets(k - 1))) ? 1 : 0
      case 'held': case 'holding':
        return ['it', 'for', 'to', 'the', 'my', 'thru', 'through', 'till', 'until', 'on'].includes(next) && hisTaking(toks, k) && !denied(k) ? 1 : 0
      case 'partials': case 'runner': case 'runners': case 'drawdown': case 'underwater':
        return denied(k) ? 0 : 1
      case 'trades': case 'scalps':
        // "then 6-7 trades in the window": what he did take, however he counts it.
        return /^#n/.test(before) && toks[k - 1]!.value > 0 && !['next', 'last', 'other', 'first'].includes(at(k - 2, k)) && !denied(k) ? 1 : 0
      case 'against':
        return next === 'me' ? 1 : 0
      case 'my':
        if (['position', 'stop', 'stops', 'sl', 'runner', 'trade', 'size', 'partials'].includes(next)) return denied(k) || ['wouldve', 'have'].includes(before) ? 0 : 1
        if (['long', 'short'].includes(next)) return ['was', 'is', 'thats', 'theres'].includes(before) || ['setup', 'limit', 'idea', 'order', 'entry'].includes(at(k + 2, k)) ? 0 : 1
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
    if (THAT_ONE.has(at(k - 2, k)) || THAT_ONE_AFTER.has(at(k + 1, k))) sideAt.set(k, word)
  })
  // "Longs from 7318, my whole plan": one setup, for all its plural.
  norm.forEach((word, k) => {
    if ((word === 'longs' || word === 'shorts') && ['at', 'from', 'off'].includes(at(k + 1, k)) && at(k + 2, k) === '#p') sideAt.set(k, word === 'longs' ? 'long' : 'short')
  })
  // "No short at 7331 for me": the side of the one he let go.
  norm.forEach((word, k) => {
    if ((word === 'long' || word === 'short') && at(k - 1, k) === 'no' && cues.some((cue) => cue.firm && cue.t0 === k - 1 && cue.t1 > k)) sideAt.set(k, word)
  })
  const priceAt = (k: number): boolean => norm[k] === '#p'
  const price = (k: number): Hundredths => Math.round(toks[k]!.value * 100)
  const itsLevel = (k: number): boolean => {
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
      const determined = lead >= last && DETERMINERS.has(norm[lead]!)
      const t0 = determined ? lead : lead + 1
      const own: number[] = []
      for (let j = t0; j < k; j++) if (priceAt(j) && !used.has(j) && itsLevel(j)) own.push(j)
      if (own.length === 0) for (let j = k + 1; j < until && own.length === 0; j++) if (priceAt(j) && itsLevel(j)) own.push(j)
      if (own.length === 0) for (let j = last; j < t0 && own.length === 0; j++) if (priceAt(j) && !used.has(j) && itsLevel(j)) own.push(j)
      // "wanted the short, 7346": the level alone in the next stretch.
      const next = segs[index + 1]
      if (own.length === 0 && n === sides.length - 1 && next && next.sentence === seg.sentence && (priceAt(next.t0) || (norm[next.t0] === 'at' && priceAt(next.t0 + 1)))) {
        const j = priceAt(next.t0) ? next.t0 : next.t0 + 1
        if (![...Array(next.t1 - next.t0).keys()].some((offset) => sideAt.has(next.t0 + offset) || did(next.t0 + offset) > 0)) own.push(j)
      }
      own.forEach((j) => used.add(j))
      const word = norm[k]!
      const before = at(t0 - 1, k)
      const near = at(k - 1, k)
      const after = at(k + 1, k)
      const line = lineOf(last, k)
      // "My bias was long": how he leaned, no setup and no trade.
      if (/(?:^| )(?:bias|lean|leaning|leaned)(?: (?:was|is|still|all|day|strong|strongly))*$/.test(line.trimEnd())) return
      let form: Form = 'plain'
      if (/ed$/.test(word)) form = cueTok.has(k) || denied(k) || !hisTaking(toks, k) ? 'wish' : 'did'
      else if (near === 'to' || (['go', 'going'].includes(near) && at(k - 2, k) === 'to')) form = 'wish'
      else if (WISHES.test(`${line} `) && !determined) form = 'wish'
      else if (near === 'my') form = ['setup', 'limit', 'idea', 'order', 'entry'].includes(after) || ['was', 'is', 'thats', 'theres'].includes(at(k - 2, k)) ? 'setup' : 'did'
      else if (IS_ONE.has(near) && !denied(k)) form = 'did'
      else if (SETUP_NOUNS.has(after) || after === 'set' || after === 'idea') form = 'setup'
      else if (!determined && (PRAISED.has(near) || (near === '+' && at(k - 2, k) === 'a'))) form = 'setup'
      else if (determined) form = HAS_ONE.has(before) && !denied(t0) && !cueTok.has(t0 - 1) ? 'did' : 'setup'
      // "Froze on nq short", "hesitated on mes long at 7308": straight after what he says of it, with no "the" at all.
      else if (['on', 'with', 'for', 'about'].includes(before) && cues.some((cue) => cue.t1 === t0 || cue.t1 === t0 - 1)) form = 'setup'
      else if (norm.slice(last, k).some((one) => LIMITS.has(one)) || (LIMITS.has(after))) form = 'limit'
      else if (norm.slice(last, t0).some((one, offset) => SEEN.has(one) && !cueTok.has(last + offset))) form = 'setup'
      else if (own.length > 0 && own[0]! < k) form = 'setup'
      // "One short 7329 to 7320": told with where it went, whatever he stayed out of before it.
      const joined = own.some((j) => ['to', '>', '-', '–', '—', 'into'].includes(at(j + 1, j)) && same(j + 2, j) && priceAt(j + 2) && !/^(?:long|short)$/.test(at(j + 3, j)))
      if (joined && (form === 'plain' || (form === 'setup' && determined && ['one', 'a', 'an', 'another'].includes(norm[lead]!))) && !cues.some((cue) => (cue.t0 >= seg.t0 && cue.t0 < k) || ((cue.firm || cue.told !== null) && cue.t0 > k && toks[cue.t0]!.sentence === seg.sentence))) form = 'did'
      mentions.push({ t0, t1: Math.max(k + 1, ...own.map((j) => j + 1)), seg: index, form, side: sideAt.get(k)!, price: own.length > 0 ? price(own[0]!) : null, limit: norm.slice(seg.t0, seg.t1).some((one) => LIMITS.has(one)), on: [k, ...own] })
    })
    if (sides.length > 0) return
    // No side: a level ("had the level at 7328", "7211 bounce"), or a setup by its name.
    const sentence = sentences.get(seg.sentence)!
    const levelish = norm.slice(seg.t0, seg.t1).some((word) => LEVEL_WORDS.has(word) || SETUP_NOUNS.has(word)) || NAMES.test(lineOf(seg.t0, seg.t1))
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
  /** A setup or a trade, never a bare price of the tape ("price turned at 7416.25"). */
  const isNamed = (mention: Mention): boolean => mention.side !== null || (mention.price !== null && mention.form !== 'plain')
  // "mnq short at 26180, had it marked": told as a trade is, and then as one he was waiting for.
  for (const mention of mentions) {
    const { sentence } = segs[mention.seg]!
    if (mention.form === 'plain' && mention.side !== null && MARKED.test(lineOf(mention.t1, sentences.get(sentence)!.t1))) mention.form = 'setup'
  }
  const inSeg = (index: number): Mention[] => mentions.filter((mention) => mention.seg === index)
  const trades = (from: number, to: number): 0 | 1 | 2 => {
    let most: 0 | 1 | 2 = 0
    for (let k = from; k < to; k++) most = Math.max(most, did(k)) as 0 | 1 | 2
    return most
  }
  const segTrades = segs.map((seg, index) => Math.max(trades(seg.t0, seg.t1), inSeg(index).some((mention) => mention.form === 'did') ? 1 : 0))
  const sentenceSegs = (sentence: number): number[] => segs.flatMap((seg, index) => (seg.sentence === sentence ? [index] : []))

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
    const start = segs[segOf[cue.t0]!]!.t0
    // "limit for the runner never filled", "my order to cover never got hit": of the trade he is in.
    if (cue.why === 'noFill' && !cue.told && ITS_LIMIT.test(lineOf(cue.t0, cue.t1))) return 'it'
    let only = true
    for (let k = cue.t0 - 1; k >= start; k--) {
      const word = norm[k]!
      if (/^#/.test(word) || BETWEEN.has(word) || toks[k]!.kind === 'punct') continue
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
  /** A blank line follows the token. */
  const partedAt = toks.map((tok, k) => !!toks[k + 1] && /\n[ \t]*\n/.test(text.slice(tok.to, toks[k + 1]!.from)))
  const parted = (k: number): boolean => partedAt[k] ?? false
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
  // "No trades today. had the 7417 short and froze": every cue is of a setup, and what has none is no trade either.
  const zero = NO_TRADES.exec(whole)
  const noTrades = (zero !== null || (NO_TRADE_DAY.test(whole) && !mentions.some((mention) => mention.form === 'plain' && mention.side !== null))) && !(zero?.[0].startsWith('#n') && toks.find((tok) => tok.kind === 'num')?.value !== 0) && !segTrades.some((how) => how > 0)
  /**
   * Nothing in his words, up to the next blank line after a token, is a trade he took, nor told as one. What he adds
   * under it later changes nothing told before.
   */
  const quietTo = (k: number): boolean => {
    let end = k
    while (toks[end + 1] && !parted(end)) end++
    return !segTrades.some((how, index) => how > 0 && segs[index]!.t0 <= end) && !mentions.some((mention) => mention.t0 <= end && (mention.form === 'did' || (mention.form === 'plain' && mention.side !== null)))
  }
  // "Had my buy limit at 7334": with no trade told that it could close, the side of the order is his.
  for (const mention of mentions) if (mention.limit && mention.side === null && quietTo(mention.t0)) mention.side = BUYS.test(lineOf(segs[mention.seg]!.t0, segs[mention.seg]!.t1)) ? 'long' : SELLS.test(lineOf(segs[mention.seg]!.t0, segs[mention.seg]!.t1)) ? 'short' : null
  const fits = (mention: Mention, cue: Cue): boolean => {
    if (cue.quiet && !quietTo(cue.t0)) return false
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
    if (toks.slice(mention.t0, mention.t1).some((tok) => tok.kind !== 'word') || !['the', 'that', 'this'].includes(norm[mention.t0]!) || /(?:next|second|other|another)/.test(lineOf(mention.t0, mention.t1))) return false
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
  const factOf = (cue: Cue): 'fact' | 'held' | 'asked' | 'none' => {
    const sentence = sentences.get(toks[cue.t0]!.sentence)!
    const seg = segs[segOf[cue.t0]!]!
    const before = norm.slice(Math.max(seg.t0, cue.t0 - 4), cue.t0)
    if (before.some((word) => DENIED.has(word))) return before.some((word) => ['if', 'would', 'wouldve'].includes(word)) ? 'held' : 'none'
    if (PRACTICE.test(sentence.line)) return 'held'
    if (toks.slice(sentence.t0, sentence.t1).some((tok) => tok.raw === '?')) return 'asked'
    if (ASKS.test(lineOf(seg.t0, cue.t0)) && /^(?:(?:so|and|but|ok) )?(?:did|do|should|was|were|could|would|am|is|have|had|what|even|only|if|unless) /.test(`${lineOf(sentence.t0, cue.t0)} `)) return 'asked'
    // "chickened out like always", "at my max trades, let it go": said of today, whatever he often does.
    if (HABIT.test(sentence.line.replace(LIKE_ALWAYS, ''))) return 'none'
    if (OTHER_DAY.test(sentence.line)) return 'held'
    return 'fact'
  }

  const soft = (cue: Cue): boolean => !cue.told && (!cue.firm || BACK_TO_IN.test(lineOf(cue.t0, cue.t1)))
  const isAnother = (mention: Mention): boolean => ['a', 'an', 'another', 'every', 'any', 'no'].includes(norm[mention.t0]!) || ['a', 'an', 'another'].includes(at(mention.t0 - 1, mention.t0)) || /(?:^| )(?:next|second|third|2nd|3rd|other|another|new)(?: |$)/.test(lineOf(Math.max(segs[mention.seg]!.t0, mention.t0 - 2), mention.t1))
  const make = (mention: Mention, cue: Cue, sure: Pass['sure'], said: 'fact' | 'held' | 'asked', own: number[], head: number[] | null, only: Set<number> | null): void => {
    // "Yesterday was one long 7304 to 7311. today i stayed out": what he let go today is not that one.
    const told = sentences.get(segs[mention.seg]!.sentence)!
    const how = said === 'fact' && toks[cue.t0]!.sentence !== segs[mention.seg]!.sentence && OTHER_DAY.test(told.line) && /(?:^| )(?:today|now|this morning)(?: |$)/.test(sentences.get(toks[cue.t0]!.sentence)!.line) ? 'held' : said
    const twin = found.find((one) => mention.on.some((k) => one.on.has(k)))
    if (twin) {
      twin.soft &&= soft(cue)
      // Told by a second cue: the one that says why wins over "didnt take it".
      if (twin.known && !cue.told && twin.why !== 'noFill' && !(cue.regret && twin.why === 'said')) Object.assign(twin, { why: cue.why, cueToks: [cue.t0, cue.t1], known: false })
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
    const head = LIST_HEAD.exec(line)
    if (!head || (toks[t0]!.sentence > 0 && !toks[t0]!.lineFirst && toks[t0 - 1]!.kind !== 'punct')) continue
    const cue: Cue = { t0, t1: t0 + head[0].trim().split(' ').length, why: 'said', firm: true, back: false, regret: false, order: false, quiet: false, told: null }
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
    const cue: Cue = { t0, t1: Math.min(from, t1), why: 'said', firm: true, back: false, regret: false, order: false, quiet: false, told: null }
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

  // ---- "7304 long and 7331 short, only took the short", "7309 long triggered but i was still in my mnq short": the other one
  for (const { t0, t1, line, tokAt } of sentences.values()) {
    const only = ONLY_TOOK.exec(line)
    const busy = only ? null : STILL_IN.exec(line)
    const said = only ?? busy
    if (!said) continue
    const at = tokAt(said.index)
    const cue: Cue = { t0: at, t1: tokAt(said.index + said[0].length - 1) + 1, why: only ? 'choice' : 'away', firm: true, back: false, regret: false, order: false, quiet: false, told: null }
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
    const end = segOf[cue.t1 - 1]!
    const follows = lineOf(cue.t1, segs[end]!.t1)
    if (!cue.told && (MANAGED.test(follows) || IN_THE_END.test(follows) || (/^(?:not|wasnt) /.test(lineOf(cue.t0, cue.t1)) && /(?:^| )(?:again|anymore|yet)(?: |$)/.test(follows)) || (['fear', 'doubt'].includes(cue.why) && /(?:^| )(?:early|too soon|at be)(?: |$)/.test(follows)))) continue
    if (!cue.told && MANAGES.test(lineOf(sentences.get(sentence)!.t0, cue.t0))) continue
    if (/^#p/.test(follows) && /talked/.test(norm[cue.t0]!)) continue
    // "Couldnt click close", "couldnt press it to get out".
    if (!cue.told && /(?:click|press|hit|push|trigger|button)$/.test(lineOf(cue.t0, cue.t1)) && /^(?:to )?(?:close|cover|flatten|exit|get out|sell the rest)(?: |$)/.test(follows)) continue
    const nothingElse = !cue.told && claimed.has(cue.t0) && !inSeg(seg).some((mention) => !found.some((one) => mention.on.some((k) => one.on.has(k))) && fits(mention, cue))
    if (nothingElse) {
      // Another word on the setup told just before: it says why, where that only said he did not take it.
      const of = found.find((one) => one.segs.has(seg))
      if (of && of.known && !cue.back && of.why !== 'noFill') Object.assign(of, { why: cue.why, cueToks: [cue.t0, cue.t1], known: false })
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
      if (ahead.length > 0) chosen = ahead
      else if (behind.length > 0) chosen = [behind[behind.length - 1]!]
      else {
        for (let index = seg - 1; index >= 0 && segs[index]!.sentence === sentence && chosen.length === 0; index--) {
          if (segTrades[index]! > 0) break
          const strong = inSeg(index).filter(isNamed)
          if (strong.length > 0) chosen = [strong[strong.length - 1]!]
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
        if (chosen.length === 0 && sentence > 0 && (cue.why !== 'away' || mentions.some((mention) => segs[mention.seg]!.sentence === prior && mention.form === 'wish') || (back > 1 && !HAD_TO.test(lineOf(cue.t0, cue.t1))))) {
          const told = sentenceSegs(prior)
          for (let n = told.length - 1; n >= 0 && chosen.length === 0; n--) {
            if (segTrades[told[n]!]! > 0) break
            const strong = inSeg(told[n]!).filter(isNamed)
            if (strong.length > 0) chosen = [strong[strong.length - 1]!]
          }
          // A trade told right before the cue is what the cue is about.
          if (segTrades[seg - 1] && segTrades[seg - 1]! > 0) chosen = []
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
    for (const mention of chosen) {
      if (read === 'fact' && who === null && tookItLater(mention, cue)) continue
      const his = inOne(mention, cue)
      // "Overthinking this mes short": the one he is in, or is looking at, and nowhere let go.
      if (soft(cue) && mention.price === null && norm[mention.t0] === 'this' && !cue.quiet) continue
      if (his === 'yes' || !fits(mention, cue) || thatTrade(mention) || !nothingTaken(mention, cue) || (cue.regret && !onlyRegret(mention, cue))) continue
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

  // ---- a limit the market never reached, told only by its low or its high
  for (const mention of mentions) {
    if (!mention.limit || mention.form === 'did' || mention.price === null || mention.on.some((k) => claimed.has(k))) continue
    const sentence = segs[mention.seg]!.sentence
    for (const s of [sentence, sentence + 1]) {
      const told = sentences.get(s)
      if (!told) continue
      // "turned 2 ticks above": as near as it came.
      const short = TURNED_SHORT.exec(told.line)
      if (short && told.tokAt(short.index) >= mention.t0) {
        const cue: Cue = { t0: told.tokAt(short.index), t1: told.tokAt(short.index + short[0].length - 1) + 1, why: 'noFill', firm: true, back: false, regret: false, order: false, quiet: false, told: null }
        const before = /(?:above|over)/.test(short[0]) ? mention.side !== 'short' : /(?:below|under)/.test(short[0]) ? mention.side !== 'long' : true
        if (before && factOf(cue) === 'fact' && nothingTaken(mention, cue)) {
          make(mention, cue, 'workedOut', 'fact', reach(mention, cue).own, null, null)
          break
        }
      }
      for (const reached of told.line.matchAll(REACHED)) {
        const at = told.tokAt(reached.index + reached[0].length - 1)
        if (at <= mention.t0) continue
        const value = price(at)
        // "price turned at 7416.25": the high of it for a short, the low for a long; with no side it may be either.
        const turn = /^(?:turned|topped|bottomed|reversed|stopped|died|bounced|rejected|got)/.test(reached[1]!)
        if (turn && mention.side === null) continue
        const low = turn ? mention.side === 'long' : /^(?:low|lod|bottom)/.test(reached[1]!)
        if (low ? mention.side === 'short' || value <= mention.price : mention.side === 'long' || value >= mention.price) continue
        const cue: Cue = { t0: told.tokAt(reached.index), t1: at + 1, why: 'noFill', firm: true, back: false, regret: false, order: false, quiet: false, told: null }
        if (mentions.some((one) => one !== mention && one.on.includes(at) && !(turn && !isNamed(one))) || factOf(cue) !== 'fact' || !nothingTaken(mention, cue)) continue
        make(mention, cue, 'workedOut', 'fact', reach(mention, cue).own, null, null)
        break
      }
      if (mention.on.some((k) => claimed.has(k))) break
    }
  }
  if (noTrades) for (const mention of mentions) {
    if (mention.side === null || mention.on.some((k) => claimed.has(k))) continue
    make(mention, { t0: mention.t0, t1: mention.t1, why: 'said', firm: true, back: false, regret: false, order: false, quiet: false, told: null }, 'said', 'held', [mention.seg], null, null)
  }
  if (found.length === 0 && !noTrades && notHis.length === 0) return firstTry.length === 0 ? EMPTY : { ...EMPTY, first: firstTry.map((k) => ({ from: toks[k]!.from, to: toks[k]!.to })) }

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
    // "it got there 1012 and i just watched": a clock with no "at", right after what price did.
    for (const index of order) {
      for (let k = segs[index]!.t0 + 1; k < segs[index]!.t1; k++) {
        const tok = toks[k]!
        if (tok.kind !== 'num' || !tok.whole || tok.suffix || tok.mark || tok.value < 800 || tok.value > 1559 || tok.value % 100 > 59 || (one.only && !one.only.has(k))) continue
        if (['it', 'there', 'around'].includes(norm[k - 1]!) && !UNITS.has(at(k + 1, k))) return Math.floor(tok.value / 100) * 60 + (tok.value % 100)
      }
    }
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
    if (twin.one.known && !item.one.known) Object.assign(twin.one, { why: item.one.why, known: false, cueToks: item.one.cueToks })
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
  const market = kept.some(({ one }) => one.keep) ? readMarket(text) : null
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
        if (after !== null || !own.includes(at) || at < one.mention.t0 || value <= 0 || value > 500 || /m|h|k|x/.test(toks[at]!.suffix) || (!move[3] && !/^(?:ran|went|dropped|dumped|ripped|climbed|moved|flew|popped|fell|rallied|puked|bounced|up|down|run|go)$/.test(norm[at - 1]!))) continue
        after = /tick/.test(move[3] ?? '') ? value / 4 : value
        afterAt = { from: toks[from]!.from, to: toks[Math.min(at + (move[3] && toks[at]!.suffix === '' ? 1 : 0), toks.length - 1)]!.to }
      }
    }
    const heading = one.head && one.head.length > 0 && !one.head.some((index) => one.segs.has(index)) ? { from: toks[segs[Math.min(...one.head)]!.t0]!.from, to: toks[segs[Math.max(...one.head)]!.t1 - 1]!.to } : null
    const from = segs[Math.min(...one.segs)]!.t0
    passes.push({
      why: one.why, sure: one.sure, side: one.side, market: name, price: one.price, minute, after, afterAt, heading, spans, known: one.known, soft: one.soft, another: one.another,
      keys: (market?.features ?? []).filter((feature) => feature.mode === 'seen' && !feature.key.startsWith('tf:') && spans.some((span) => feature.from >= span.from && feature.to <= span.to)).map((feature) => feature.key),
      tool: norm.slice(from, one.mention.t1).some((word, offset) => TOOL.has(word) && own.includes(from + offset)),
      cue: { from: toks[one.cueToks[0]]!.from, to: toks[one.cueToks[1] - 1]!.to }
    })
  }
  for (const cue of notHis) held.push({ from: toks[cue.t0]!.from, to: toks[cue.t1 - 1]!.to, known: true, asked: true })
  // "No trades today. pdl swept, 7334 held and we closed at 7351": the prices of a day he stood out of.
  if (noTrades) segs.forEach((seg) => {
    const own = Array.from({ length: seg.t1 - seg.t0 }, (_, n) => seg.t0 + n).filter((k) => !seen.has(k))
    if (own.some((k) => toks[k]!.kind === 'num')) held.push(...spansOf(own).map((span) => ({ ...span, known: false, asked: false })))
  })
  // The same setup named elsewhere in his words is no trade either: "short mes 7311" ... "loved the 7311 short, no fill".
  const sameOne = (mention: Mention): boolean => passes.some((pass) => (pass.side === null || pass.side === mention.side) && (pass.price === null || mention.price === null || pass.price === mention.price))
  const alone = passes.length > 0 && !segs.some((seg, index) => {
    for (let k = seg.t0; k < seg.t1; k++) if (!mine.has(k) && did(k) > 0) return true
    return inSeg(index).some((mention) => mention.side !== null && !mention.on.some((k) => mine.has(k)) && (mention.form === 'did' || (mention.form === 'plain' && !sameOne(mention))))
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
    if (pass.after !== null && pass.afterAt) facts.push({ ...base, type: 'after', value: { points: pass.after }, stance: 'saw', sure: 'said', span: pass.afterAt, why: 'pass:after' })
    return facts
  })
}
