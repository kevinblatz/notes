/**
 * The day as he tells it, one clause after another: what each is (something he did, something he let go, a plan, a rule, a habit, somebody
 * else's, what the market did, a word more on the one before), and from that the trades he was in and the setups he let go.
 *
 * The other readers of these words go by the sentence that says it: "missed the long at 8:41". He says it over five of them as often, and
 * never that he missed it: "it took the low. i had the order typed in. thought about cpi. by the time i was done it was up 30". Here a
 * setup is there (a side, a sweep, a level that was tapped) and then he is not in it (a doubt, the shower, a finger on the mouse, no fill)
 * or price leaves; and a trade is there when he gets in. One is open at a time, and what follows is about it until another begins.
 *
 * Whose words a clause is comes first (`Scope`), and nothing is counted out of one that is not his doing of today.
 */
import type { Tok } from '../trades/dayreader/scan'
import * as LX from '../trades/reader/lexicon'
import type { Direction, Hundredths } from '../trades/types'
import { farthest, noMove, saysTheDay, signedFor } from './howFar'
import { endedIn } from './howItEnded'
import { ideasThatWorked, letGoMany, thereWere, tookNone, type HowMany } from './howMany'
import { listsUnder } from './listHead'
import { beatsOf, type Beat, type Said } from './said'
import { unquoted } from './slip'

/** talk: a plan, a rule, a habit, a wish, what trading is like. gone: another day, or practice. */
export type Scope = 'his' | 'plan' | 'talk' | 'theirs' | 'gone'
export interface Told {
  took: boolean
  side: Direction | null
  minute: number | null
  price: Hundredths | null
  /** How far it went, in points, by his own words: below zero where price went the other way. */
  after: number | null
  outcome: 'win' | 'loss' | 'breakeven' | null
  /** The clauses about it, by their place in `beats`. */
  beats: number[]
  /** Those of them that say something of it, and do not only stand after it ("lunch", "chop now"). */
  says: number[]
  /** The clause that says it: he got in, or he did not. */
  cue: number
  /** Its side is said in words, and not put together from which way it went. */
  sided: boolean
  /** How it ended is told. */
  ended: boolean
  /** It is said outright: "i bought it", "i never clicked". Else it is put together from what stands around it. */
  plain: boolean
  /** All he says of it is when: "missed a trade at 9:40". */
  when?: boolean
  /** One of several told in one clause ("2 longs and a short"): the tokens [from, to) that name it. */
  several?: { from: number; to: number }
  /** One of as many as he says he let go ("missed two longs today"), of which he tells no more: never one he told. */
  another?: boolean
  /** He says outright that he was too scared, or froze, or watched it: "nice short at 9:40, too scared". */
  scared?: boolean
  /** Why, where he says it once for the whole day ("afraid to trade today, 3 good ideas and all of them worked"). */
  why?: 'fear' | 'froze' | 'choice' | 'noFill'
  /** The one trade of the day, and how it went, with no side: "took one trade today. winner". */
  unsided?: boolean
  /** Written the way a log is, where "missed" after it says that it was never taken. */
  log: boolean
  /** How it went is said of it beside others: "both stopped", "first hit tp, second stopped". (With no outcome: which way it went is not said.) */
  alike?: boolean
  /** How it went stands in the line that tells it: "9:42 long, +12", "10:01 long win". */
  own?: boolean
}
export interface Account { beats: Beat[]; scopes: Scope[]; told: Told[] }

const rx = (source: string): RegExp => new RegExp(`(?<![^ ])(?:${source})(?![^ ])`)

// ---------------------------------------------------------------- whose words, and of when

const PEOPLE = '(?:he|she|hes|shes|hed|his|her|buddy|buddies|friend|friends|homie|homies|guy|guys|girl|mentor|coach|teacher|dad|mom|gf|girlfriend|bf|boyfriend|wife|husband|brother|bro|sister|cousin|roommate|coworker|boss|landlord|everyone|everybody|people|somebody|someone|nobody|anybody|anyone|whoever|kid|kids|streamer|stream|room|chat|discord|server|twitter|group|caller|youtube|online|bot|bots|indicator|traders|trader|retail|copier|pa\\d*|accounts?|accts?|evals?|funded)'
/** Somebody else is who the clause is about: he stands at its head, before any "i". */
const THEIRS = new RegExp(`^ (?:(?:and|but|so|that|because|also|then|now|today|yesterday|this morning|my|the|a|an|some|one|of|in|on|from|other|another|old|#t|half|all|every|two|#n|:|good|same|best|new|\\w+s) )*${PEOPLE} `)
const HE_IS_BACK = /(?<![^ ])(?:i|im|ive|id|me|my|mine|myself)(?![^ ])/
const THEY_ON = /^ (?:(?:and|but|so|then|also|later) )*(?:they|them|theirs|their|he|she|his|hes|shes|took|made|got|lost|won|sold|bought|shorted|longed|said|says|calls|called|half|all)(?= )/

const OTHER_DAY = rx('(?<!(?:like|as|than|from|of|same as|off) )yesterday(?! (?:high|low|highs|lows|afternoon|morning|close|open)s?)|(?:last|next|this|the|all|per|a|every) (?:week|weeks|month|months|year|quarter)|last (?:night|mon|tue|tues|wed|thu|thur|thurs|fri|monday|tuesday|wednesday|thursday|friday|session)|the other day|(?:on |every |last |since |til |from )?(?:monday|tuesday|wednesday|thursday|friday|sunday|saturday)s?|(?:in )?(?:january|february|april|june|july|august|september|october|november|december)|weekend|(?:#n|few|couple) (?:days|weeks|months) (?:ago|of)|month ago|tomorrow|tomorrows|tmrw|tmr|tmw')
/** What an older level is called by: "the block from friday", "sundays gap". The setup is of today all the same. */
const OLD_LEVEL = /(?<![^ ])(?:(?:high|low|highs|lows|gap|gaps|block|ob|fvg|level|levels|breaker|range|close|plan|afternoon|one|line|it|marked|drawn) (?:from|since|of|off) )(?:last |this |on )?(?:\w+ )?(?:yesterday|night|week|weeks|month|months|monday|tuesday|wednesday|thursday|friday|sunday|weekend)s?(?![^ ])|(?:last|this|fridays|mondays|sundays|thursdays|wednesdays|tuesdays|yesterdays|weekly|monthly) (?:\w+s? )?(?:high|low|highs|lows|gap|open|close|range|level|block|plan|idea)(?![^ ])|(?:drew|drawn|marked|mapped|wrote|written|had|planned|purple|red|blue|plan) (?:\w+ ){0,4}?(?:last night|yesterday|on sunday)(?![^ ])|(?:waiting|wanted|watching|marked|eyeing|had|been|looking|on my \w+) (?:\w+ ){0,4}?since (?:last )?\w+(?![^ ])|(?:keep |replaying )(?:\w+ )*in my head(?![^ ])|(?:cleanest|best|worst|biggest|prettiest|nicest|easiest|only|first|dumbest|trade|move|setup|long|short|one|better|time) (?:\w+ ){0,5}?(?:of |in |all |this )+(?:the )?(?:week|month|year)(?![^ ])/g
const PRACTICE = rx('sim only|sim|simmed|simulated|simulator|paper|replay(?! (?:it )?in my)|replays|replayed|replaying(?! (?:\\w+ )?in my (?:head|mind))|backtest|backtested|backtesting|backtests|demo|hypothetical|hypothetically|went back through|screen recording|on paper')
const LIVE_AGAIN = rx('live|real (?:money|one|account)|today|this morning|for real')

/** What has to happen first, or what he means to do. */
const IF = /^ (?:(?:what|and|but|so|also|now|today|only|plan|the plan|is|was|:|#t|i) )*(?:if(?! i (?:had|was|were|wasnt|hadnt|didnt|did|would))|(?:as|so) long as|(?<!#t )when|once|unless|whenever|as soon as|in case|should it)(?= )/
const IF_IT = rx('(?:if|unless|once|until|when) (?:it|we|they|price|the|that|this|its|theres|there|you|ny|london|asia|pdh|pdl|es|nq|mes|mnq|cpi|news) (?!(?:went|took|ran|came|left|did|was|had|got|dropped|swept|hit|tapped|bounced|fell|broke|held|lost|gave|made|stood|shot|flew|spiked|reversed|rejected|finally|short|long|move|market|setup|worked|paid|\\w+ed) )(?!goes |comes )(?:\\w+ )?|if i(?! (?:had|was|were|wasnt|hadnt|didnt|did|would))|if theyre|if not|if so')
const WANTS = rx('i would (?:short|long|buy|sell|take|go)|(?:i |id |ill |we |ima |im )?(?:want|wanna|(?<!(?:was|were|been|wasnt|am) )(?:looking (?:for|to)|hoping|(?:gonna|going to)(?! (?:say|be honest|write|tell|argue|leave|keep it|put|admit|count|lie))|planning|watching for|waiting (?:for|on|to)|eyeing|stalking)|ill(?! (?:go|start|take it|write|keep|leave|admit|say))|i will|id (?:rather|like|love|want|look|buy|sell|short|long|take(?! (?:that|it|this) (?:\\w+ |#t ){0,3}?again)|be)|we need|need (?:it|them|price|a|to see)|might|maybe|expecting|would like|plan is|plan|planned|game ?plan|ideally|hopefully|targeting|bias)')
const RULE = /^ (?:(?:and|so|but|also|new|my|the|a|big|one|only|other|main|#n|biggest|next|:|today|for tomorrow|same|old|still) )*(?:rule|rules|lesson|lessons|reminder|reminders|remember|note|takeaway|takeaways|goal|goals|homework|dont|do not|never|always|no more|(?<!(?:the|my|a) )(?:stop|quit)(?= (?:\w+ing|being))|gotta|need to|have to|i need|i gotta|i have to|i should(?! have)|you(?! can see| see| know)|avoid|be patient|let the(?! (?:[^ ]+ ){1,5}(?:go|pass|run|walk|slip) )|trust the|things i|what i take)(?= )(?! (?:looked|saw|felt|did|had|made|left|\w+ed|was|got|hit|ran|out|at|be|above|below|under|over|#p|went|even|filled|came|took|clicked|pressed|bought|sold|gave|touched|tagged|triggered)(?= ))/
const RULES_HEAD = /^ (?:(?:my|the|new|todays|some|so|a|for|tomorrow|next|week|of|and) )*(?:rules?|lessons?|reminders?|notes? to self|takeaways?|goals?|homework|things)(?= )/
const HABIT = rx('no (?:longs?|shorts?|trades?) for me (?:under|below|above|over|until|before|after)|(?:thats|this is|its) (?:the|my) rule|(?:i|it|they|this|that|we|market|price) (?:always|usually|normally|often|tend|keep|sometimes|never (?:take|trade|short|long|buy|sell|chase|touch|look|enter))|i keep|keep (?:missing|doing|taking|chasing|waiting|getting|making|telling)|every (?:single )?(?:time|day|morning|week|trade)|each time|whenever|most (?:days|people|of the time)|all the time|some days|the kind|kinds|no matter|you (?:cant|can(?! see)|get|need|have|dont|are|do|wait|want|gotta|should|miss|take|just)|every (?:setup|one i|trade i|long i|short i)|if you|when you|a missed trade|missing (?:a|one|is)|a (?:good|bad|losing|missed) trade (?:is|costs|followed)|longs and shorts|shorts (?:are|under|above|work|do|did)|longs (?:are|under|above|work|do|did)|trades (?:i (?!missed|skipped|let|didnt|passed)|that|before|after)|stop (?:chasing|taking|waiting|trading|doing|forcing)')
const THE_PAST = rx('today|this morning|didnt|couldnt|wasnt|was|took|went|got|did|had|missed|froze|watched|hesitated|sat|saw|came|ran|dropped|shorted|bought|sold|swept|passed|skipped|left')

// ---------------------------------------------------------------- what a clause says

const NOT = '(?:not|never|didnt|dont|wasnt|cant|couldnt|wouldnt|wont|almost|nearly|wouldve|shouldve|couldve|would|could|should|shoulda|coulda|woulda|if|want|wanted|wanting|gonna|going to|about to|ready to|trying to|tried to|instead of|before|without|no|isnt|havent|hadnt|supposed to|thought about|thinking about|thinking of|thought of|considered|considering|wish|wished|hoping to|looking to|afraid to|scared to|refused to|tempted to|need to|have to|had to|hesitated to|forgot to|too \\w+ to|told myself to|when to|where to|debated|debating|whether to|why)'
const NOT_BEFORE = new RegExp(`(?<![^ ])${NOT} (?:(?:even|just|really|still|have|been|be|i|to|ever|actually|go|get|gone|like|a|the) )*$`)
/** What the market takes, sells and buys is no trade. */
const MARKET = '(?:gap|fvg|void|block|level|limit|it|they|price|market|es|nq|mes|mnq|buyers|sellers|bulls|bears|london|asia|ny|that|this|which|we|thing|candle|algos?|news|everything|dip)'
const LEVEL = '(?:highs?|lows?|pdh|pdl|pwh|pwl|onh|onl|hod|lod|eqh|eql|open|gap|fvg|ifvg|ob|block|breaker|level|range|extreme|wick|vwap|79|ote|zone|poi|box|line|equal highs|equal lows|liquidity|stops|dip|pop|bounce|bottom|top|rip|drop|rejection|retest|reclaim|sweep|breakout|breakdown|candle|move|knife|hole|push|spike|pullback|rally|leg)'
const TRADE = '(?:longs?|shorts?|trades?|scalps?|entry|entries|setups?|ones?|it|that|this|both|them|two|three|#n|shot|stab|swing|position|first|second|third|another|something|1st|2nd|3rd|reversal|fade|continuation|retest|#p)'
/** What a trade is named by, ahead of its side: "pdh short", "london low long", "5m gap long". */
const WHAT_IT_WAS = 'vwap|ema|poc|orb|trendline|bounce|pullback|breakout|breakdown|continuation|pdh|pdl|pwh|pwl|onh|onl|hod|lod|eqh|eql|equal (?:highs?|lows?)|(?:london|asia|asian|ny|overnight) (?:highs?|lows?)|london|asia|asian|ny|gap|fvg|ifvg|ob|order block|block|breaker|sweep|reversal|retest|reclaim|judas|unicorn|silver bullet|ote|#n m|\\d+[mh]'
const SAYS_WHAT = rx(WHAT_IT_WAS)
/** ... and of those, the ones that are a setup and no bare level: "10:05 gap -5", not "10:30 ny low +40 points". */
const A_SETUP = 'gap|fvg|ifvg|ob|order block|block|breaker|sweep|reversal|retest|reclaim|judas|unicorn|silver bullet|ote'
const FEW = `(?:(?:a|an|the|my|that|this|one|first|second|third|another|other|same|same exact|quick|small|big|little|late|early|dumb|stupid|nice|good|clean|real|next|#t|#p|#n|very|only|some|of|off|yesterdays|overnight|london|asia|ny|green|red|daily|1m|5m|15m|hourly|deep|last|opening|morning|bad|revenge|random|scared|lazy|tiny|decent|actual|easy|obvious|mes|mnq|es|nq|micro|\\w+est|(?:${WHAT_IT_WAS})(?= (?:[\\w#]+ )?(?:longs?|shorts?)(?: |$))) )*`
/** He gets in, by a verb of his. */
const GETS_IN: ReadonlyArray<[RegExp, Direction | null]> = [
  [/^ (?:#t )?filled(?= $)/, null],
  [/(?<![^ ])i was chasing (?:the|a|that|another) (?:\w+ )?(?:long|short)(?= )/, null],
  [/(?<![^ ])(?:sold|closed|covered|cut|dumped) (?:it|that one|this one) (?:way |far |much )?too (?:early|soon)(?= )/, null],
  [/(?<![^ ])(?:won|lost) (?:the|my) (?:first|second|third|last|next|other)(?= $)/, null],
  // ("Sold the 9:05 long way too early", "bought back my short": out of that one, and into none.)
  [/(?<![^ ])(?:sold|selling) (?:the|my|that|this) (?:(?!short )[\w#]+ ){0,2}?longs?(?= )/, 'long'],
  [/(?<![^ ])(?:bought|buying) (?:back )?(?:the|my|that|this) (?:(?!long )[\w#]+ ){0,2}?shorts?(?= )/, 'short'],
  [/(?<![^ ])(?:took|ate|booked|banked|got|had) (?:the|a|my|another|one) (?:\w+ )?(?:loss|loser|l|win|winner|w|stop|profit|#n) (?:at #t |there )?(?:on|with|from) (?:the|my|a|that) (?:\w+ )?(?:long|short)(?= )/, null],
  [new RegExp(`(?<![^ ])(?:bought|buy|buying|longed|longing)(?= (?:${FEW}(?:${TRADE}|${LEVEL}|back|again|in|at|off|there|here|there|#n|more)(?: |$)|$))(?! (?:the story|lunch|coffee|food|it (?:some|a)|myself|them a|some))`), 'long'],
  [new RegExp(`(?<![^ ])(?:sold|sell|selling|shorted|shorting|faded|fade|fading)(?= (?:${FEW}(?:${TRADE}|${LEVEL}|into|again|at|off|there|here|more)(?: |$)|$))(?! (?:off(?: |$)|half|rest|the rest|some|my|out))`), 'short'],
  [new RegExp(`(?<![^ ])(?:lost|won|scalped|banked|nabbed|squeezed|stole|closed|covered|exited|cut|bailed on|(?:got|bailed) out of) (?:#n )?(?:quickly )?(?:a|another|one|the|my|on a) (?:(?!i |and |because |but )[\\w#]+ ){0,3}?(?:long|short)(?= )(?! (?:game|i |it was not|squeeze|story|time|bias))`), null],
  [/(?<![^ ])(?:lost|won) (?:a trade|one|another one|another|my first|my first trade|my only trade|the first one|the only one)(?= )(?! (?:account|eval|day|follower|contract))/, null],
  [/(?<![^ ])(?:my |the )?(?:first|second|third|fourth|last|only)(?: trade| one)? was (?:a |an |my )?(?:\w+ )?(?:loss|win|winner|loser|scratch|stop|stop out|breakeven)(?= )/, null],
  [/(?<![^ ])(?:shorted|longed)(?= (?!it |that |the ))/, null],
  [/(?<![^ ])(?:(?:tried|went|shot|jumped in|got in|went in|did|longed|shorted|bought|faded) (?:(?:it|that|one|them) )?again|gave it another (?:go|shot|try)|took another (?:shot|stab|swing|try|go)|(?:went|got|jumped|hopped|climbed) back in)(?= )(?! (?:the same|to|for (?:a walk|coffee)|(?:the|my) (?:house|room|office|car|chair|desk|bed|kitchen|zone|groove|game)))/, null],
  [new RegExp(`(?<![^ ])(?:took|take|taking|grabbed|grab|caught|catch|got|snagged|entered|enter|reentered|chased|forced|fomod|fomoed|executed|tried|had|traded|hit|sent|pressed|clicked|smashed|made|did|jumped (?:in|on|into)|got (?:in|into|on)|rode|played|opened|put on|threw on|flipped(?: to| into)?|(?:fomod|fomoed|aped|piled|chased|forced (?:my way )?|sucked|talked myself|tilted|revenged) ?into|went for|fired(?: off)?|added|scaled in(?: to|to)?|scaled into|built|sized into|leaned into) ${FEW}(?:long|short|buy|sell)(?! (?:marked|drawn|drawn up|mapped|on my|setup|setups|idea|in my|in mind|ready|planned|bias|because|while|term|side|time|list|written|alert|limit|circled|lined|right there)(?: |$))(?= )`), null],
  [new RegExp(`(?<![^ ])(?:took|grabbed|caught|entered|chased|traded|reentered) (?:it|that|one|this|them|that one|this one|the (?:first|second|third|next|last|other|better|bad|good|late|#t|#p(?= one )|trade|setup|entry|retest|bounce|sweep|fade|reversal|breaker|gap|one|breakout)(?: one)?|a (?:second|third|trade|scalp|shot|stab|quick|small|late|punt|swing at)|another|both|two|three|one trade|#n trades?|my (?:one|only|first|second|third) ?(?:trade|one)?|my shot|something)(?= )(?! (?:off(?: |$)|out(?: |$)|down|personally|easy|long(?:er)? (?:to|than)|back|for granted|as|slow|screenshot|look|minute|while|second to|break|day|hour|walk|nap|call|picture|breath|month|week))`), null],
  [/(?<![^ ])(?:went|go|goes|going|got|get|flipped|flip|im|i was|i am|was|am|be|been|still|stayed|already|and|then|now|its|reentered|in|back|back in) (?:back )?(?:in )?(?:long|short)(?= )(?! (?:marked|drawn|setup|setups|idea|by|side|bias|biased|term|time|while|on (?:time|sleep|patience|cash)|squeeze|staffed|there|that|i|was|right there|triggered|worked|went|ran|is|has|did|would|wouldve|and im not|from (?:there|here) (?:would|was)|set|if|when|above|below|unless|alert|signal|call|thesis|only))/, null],
  [/(?<![^ ])(?:got (?:in(?! on nothing)|filled|(?:the|my|a) fill)|im in|i was in(?! (?:none|nothing|no|mes|mnq|es|nq|(?:the|a|an|my)(?! (?:\w+ )?(?:long|short) )|bed|line|traffic))|jumped in|hopped in|climbed in|am in|in at|in from|filled at|pulled the trigger|pressed (?:buy|sell|the button)|clicked (?:buy|sell|it)|hit (?:buy|sell|the button|the ask)|back in|we in|reentered|entry(?: was| at)?(?= #p)|in(?= #p))(?= )(?! (?:bed|the (?:shower|car|middle|trade of|gym|kitchen|chat|room|range|way)|a (?:meeting|class|range|loop)|my|class|time|trouble|late to|front|on it for|between|and out|discount|premium|profit))/, null]
]
/** How one ended, and on which: "lost on a short", "made it back on the second long", "won another long". */
const ENDED_ON = /(?<![^ ])(?:lost|won|win|wins|loss|losses|loser|winner|made|stopped|stop|smoked|cooked|burned|chopped|run over|killed|wrecked|greedy|cute|cocky|bored|impatient|revenge|back|paid|green|red|breakeven|be|scratch|scratched|#n) (?:out )?(?:some |most |#n |points |pts |ticks |of it |it |back |(?:at |around )?#t |at #p )*(?:on|off|with|from|out of|in) (?:(a|an|another|my|one|the|both|that|this) )?((?:(?!(?:gap|sweep|break|bounce|high|low|open|side|setup)) ?[\w#]+ ){0,3}?)(long|short)s?(?![^ ])/
/** "The first one was a long", "second trade: short off the high". */
const ORDINAL = /^ (?:(?:and|so|but|the|my|of|ok) )*(?:first|second|third|fourth|last|next|1st|2nd|3rd|other|one)(?: (?:one|trade|entry|try|time))? (?:(?:was|is|one|were) )(?:(?:a|an|the|another|also|again|quick|small) )*(?:\w+ )?(long|short)(?![^ ])/
/** What he has or had on, named by the way: "i should have held my short", "closed the long". */
const HAS_ON = /(?<![^ ])(?:stopped|knocked|took|shook|chopped|wicked)(?: me)?(?: out)?(?: by #n ticks?)? (?:on|of|off|in|out of) (?:my|the|a|that) (?:[\w#]+ )?(long|short)(?![^ ])|(?<![^ ])(?:sold|closed|covered|got|out|exited|cut|bailed|took profits?|took partials|scaled out|tpd)(?: \w+)? (?:early|late|soon|quick)(?: on| of| in| out of)+ (?:my|the|that|a) (?:[\w#]+ )?(long|short)(?![^ ])|(?<![^ ])(?:held|hold|holding|trailed|trail|closed|covered|cut|exited|sold|out of|in) (?:on to |onto |out of )?my (?:[\w#]+ )?(long|short)(?![^ ])|(?<![^ ])(?:held|trailed|closed|covered|rode) (?:the|that|a) (long|short)(?= )(?! (?:side|idea|bias))|(?<![^ ])my (long|short) (?:got|hit|ran|worked|stopped|paid|lost|won|went)(?![^ ])/
/** Where he got out of one, as a log has it. */
const OUT_AT = /(?<![^ ])(?:out|covered|closed|exited|tp|stopped|stop hit|got out|sold|flat)(?: \w+){0,4}? (?:#p|be|breakeven|even)(?![^ ])|(?<![^ ])(?:stopped out|got stopped|stopped|tp hit|hit tp|hit target|hit my target|worked|covered|closed it)(?![^ ])/
/** Out of one before its time: "closed it too early", "cut it early", "got out way too soon". Nobody says that of one let go. */
const OUT_EARLY = /(?<![^ ])(?:sold|selling|closed|closing|covered|covering|cut|cutting|dumped|exited|exiting|exit|bailed|flattened|got out|out|took (?:profits?|it off))(?: (?:it|that|them|that one|this one|of it|the trade|my trade|(?:at |for )?#[pn](?: (?:points?|pts|ticks?))?))*(?: (?:way|far|much|a (?:bit|little)|just))* (?:too )?(?:early|soon|quick|quickly|fast)(?![^ ])/
/** "Missed the last leg down": of the trade one is in. With no trade told before it, or with a time of its own, the leg itself was the setup. */
const A_PART = '(?:missed|didnt (?:get|catch|have)|let go of) (?:out on )?(?:the |a |my )?(?:first |second |third |last |final |other |next |big |whole |bottom |top )*(?:part|leg|push|half|piece|chunk|bit|wave|stretch)(?! (?:of|on) (?:the|that|my) (?:[\\w#]+ )?(?:long|short|setup|trade)(?![^ ]))'
const PART_ALONE = rx(A_PART)
/** "... but got the second": in it after all. */
const THEN_GOT = /^ (?:(?:but|and|then|still|i) )+(?:got|caught|took|rode|made|grabbed|nailed) /
/** What he did not do there is a part of a trade he is in: his way out, his size, his checklist. */
const MANAGES = rx('giv(?:e|ing) (?:it|that|them|any|some|all|too much|much)(?: of (?:it|that))? back|' + A_PART + '|missed (?:out on )?(?:another |over |like |about |the last |the other )*(?:#n(?: points?| pts| ticks?| more)|(?:the )?rest)|too early|(?:my |the |a |first |full |half )*(?:exit|tp|tp1|tp2|target|targets|partials?|runner|stop|sl|checklist|rules|size|add|confirmation|eyes)|adding|add|hold|holding|held|earlier|sooner|cut|cutting|closing|close it|(?:scared|afraid|nervous|too \\w+) to (?:size|move|trail|let it|scale|press)|cover|covering|closed by hand|trust(?:ed)? it so|(?:more|longer|less) than|get out|getting out|got out|the last (?:con|contract)|as planned|took it off|breakeven|(?:overthinking|watching|managing|loving|hating) (?:this|my)')
/** "Missed the long when pdl held", "after they ran the stops", "a runner": the level's, the market's, and a setup that ran. */
const OF_PRICE = / (?:(?:pdh|pdl|pwh|pwl|onh|onl|hod|lod|vwap|poc|lows?|highs?|gap|fvg|ifvg|block|ob|level|support|resistance|breaker|price|it|we|#p) (?:perfectly |clearly |just |barely |never |finally |cleanly )?(?:held|holds?|holding|failed to hold|couldnt hold|didnt hold)|failed to hold|(?:held|holding) (?:the|#p|pdh|pdl|vwap|above|below|over|under)|stops (?:(?:got|were|was|all|just) )*(?:run|ran|taken|swept|hit|raided|hunted|cleared)|(?:ran|run|took|taking|swept|hit|cleared|raided|grabbed|running) (?:out )?(?:the |all the |those |all those )?stops|(?:a|big|huge|clean|nice|real|monster|massive|easy) runner)(?= )/g
const manages = (s: string): boolean => MANAGES.test(s.replace(OF_PRICE, ' _'))
/** That he was not in it, in words that are said of nothing else. */
export const OUTRIGHT = rx('(?:long|short) (?:(?:at |around )?#t )?(?:that )?i watched(?= $)|missed|skipped|passed on|let (?:it|that|that one|this one|the \\w+) go|let go|didnt (?:take|click|short|long|buy|sell)|(?:almost|nearly) (?:took|shorted|longed|bought|sold|clicked)|(?:glad|and|but) i didnt(?= $)|never (?:took|clicked|got in)|without me|not in it|wasnt in it|watched (?:[^ ]+ ){1,6}?(?:go|run|leave|rip|drop|fly|work)')
/** The market does these too: "price skipped the fvg", "the gap never got filled". */
const NOT_HIS_DOING = /(?<![^ ])(?:price|es|nq|mes|mnq|it|market|gap|fvg|ifvg|void|tape|the \w+|this|that) (?:never |never got |didnt get |hasnt |isnt |wasnt |just |also )?(?:skipped|missed|passed|ignored|filled|get filled|in sync)(?! (?:i|me|my)(?![^ ]))(?![^ ])/
const HELD_TO = /(?<![^ ])(?:held|rode)(?: \w+){0,2} (?:to|till|until|into) (?:(?:my|the|full) )*(?:target|tp|close|pdh|pdl)(?![^ ])/
/** A side with its time right at it, and nothing of a trade that is on or over. */
const ITS_OWN_TIME = /^(?!.* (?:out|covered|closed|exited|sold|flat|still|held|holding|hold|till|until|since|from|half|rest|runner|added|add|stop|target) )(?=.* (?:#t (?:[^ ]+ ){0,3}?(?:long|short)|(?:long|short) (?:[^ ]+ ){0,2}?(?:(?:at|around|about) )?#t) )/
/** ("Chickened out of the 10:19 long" gets nobody out of a trade.) */
const byItsTime = (s: string): boolean => ITS_OWN_TIME.test(s.replace(/ (?:chickened|bailed|psyched myself|talked myself|scared myself|missed) out (?:of |on )?/, ' missed '))
/** "Got back in at 9:51": that says it outright. */
const BACK_IN = /(?<![^ ])(?:(?:got|went|jumped|hopped|climbed) back in|re ?entered) (?:at |around |about )?#t /
/** "Long 6902 short 6940", "longs above 6940, shorts below 6902". */
export const EITHER_SIDE = /^ (?:(?:and|or|then) )*(?:longs?|shorts?) (?:at |from |off |above |below |under |over )?#p(?: (?:and |or |then )*(?:longs?|shorts?) (?:at |from |off |above |below |under |over )?#p)? $/
const ONCE_MORE = /^ (?:(?:and|then|so|but|i|just|got|went|jumped|hopped|came|#t) )*(?:again|once more|one more|another(?: one)?|same (?:long|short|thing|one|trade)(?: again)?|second (?:one|try|attempt)|back in|in again|re ?entered|re ?entry|tried again) (?:(?:at |around |about )?#t )?(?:(?:for )?#n (?:(?:points?|pts?|ticks?|handles?) )?)?(?:same (?:idea|side|spot|level|setup|thing|direction|trade) )?$/
/** Says no more than that it went on after him. */
/** "Missed everything after 10", "missed whatever came after": the rest of the day, and no setup. */
const REST_OF_THE_DAY = /^ (?:(?:and|but|so|then|i|also|probably|of course) )*(?:missed|slept through|skipped|sat out|didnt (?:see|catch|trade|watch)) (?:out on )?(?:everything|whatever|anything|all|came)(?: (?:that|which|came|happened|went|moved))* (?:after|afterwards|before|later|past|since|else|until|till)(?: (?:that|it|this|then|lunch|#t|#n|the \w+|on|today|tho|anyway))* $/
/** "Missed london cause of the alarm": a session, and no setup of it. */
const SLEPT_THROUGH = /^ (?:(?:and|but|so|i|also|of course) )*(?:missed|slept through|skipped|sat out) (?:all of |most of |the whole )?(?:the )?(?:london|asia|ny|new york|premarket|pre market|am|pm|morning|afternoon)(?: (?:session|open|close|killzone|kill zone|hours?|today|again|completely|entirely))*(?: (?:cause|because|bc|due to|thanks to)(?: [\w#]+){1,6})? $/
const WENT_ON = rx('(?:the )?(?:whole|rest|real) (?:move|thing|of it|run)|(?:the )?rest(?: of (?:it|the move))?|without me|after (?:that|i|me)')

/** "Second one 9:58 long +20". */
const WHICH_ONE = '(?:(?:(?:the |my )?(?:first|second|third|fourth|last|next|1st|2nd|3rd|4th) (?:one |trade )?(?:was )?(?:the |a )?)|(?:trade|setup) (?:one|two|three|four|#n) |#n (?=#t (?:long|short) ))?'
/** A log line: "long 5012", "#t short #p from the breaker", "real one now, long 5064 at the 79". */
const LOGGED = new RegExp(`^ (?:(?:(?:the )?(?:ny|new york|london|cash|am|pm|morning|open|session) ){0,3}(?:and |then )*${WHICH_ONE}(?:at |around |by )?#t (?:am |pm )?)?(?:(?:(?:mes|mnq|es|nq) )?#p (?=(?:long|short) (?:(?:(?:at|around|about|@) )?#t|#n (?:cons?|mes|mnq|micros?|contracts?|lots?)|$)))?(?:(?:ok|and|so|now|again|first|second|third|1st|2nd|3rd|one|trade|time|try|quick|small|tiny|late|early|revenge|flipped|back|in|#n|mes|mnq|es|nq|micro|micros|cons?|for|a|attempt|same|same (?:idea|spot|level|setup|thing|place)|fomo|scalp|re|entry|another|real|the|bought|sold|dumb|nice|clean|${WHAT_IT_WAS}) )*(long|short)(?= (?:(?:again|here|same (?:idea|spot|level|setup|thing|place|area)|early|now|mes|mnq|es|nq|x|#n|cons?|micros?|contracts?|quick|scalp|small|add|late|there|trade|right after|straight after|instantly|${WHAT_IT_WAS}) )*(?:(?:(?:got |was )?stopped |lost |won |(?:winner|loser|win|loss|scratch|scratched) (?!of )|be |tp |tpd |sl |taken |at |@ |from |off |on |into |after |to )|#p |#t |$))`)
/** "Pdh sweep short", "short pdh sweep": a line that says what it was. */
const NAMES_WHAT = new RegExp(`(?<![^ ])(?:${WHAT_IT_WAS}) (?:[\\w#]+ )*?(?:long|short)$`)
const BARE_LINE = new RegExp(`^ (?:${WHAT_IT_WAS}) (?:(?:sweep|gap|block) )?(?:long|short) (?:at )?#t $`)
const SAID_BEHIND = new RegExp(`^(?: (?:again|here|early|now|quick|scalp|small|late|there|trade))* (?:${WHAT_IT_WAS})(?![^ ])`)
/** "Breaker 10:40 -5", a line of the same list with no side: one more, and none of what the line above tells. */
const TALLY_OF_ONE = new RegExp(`^ (?=(?:[\\w#]+ )*?(?:${A_SETUP}) )(?:(?:at |around )?#t )?(?:(?:a|the|my|first|second|third|${WHAT_IT_WAS}) )+(?:(?:at |around )?#t )?#n(?: (?:ticks?|points?|pts?|handles?|r))? $`)
/** "9:05 long +40 ticks", "took pdh short 9:50 +10": the whole of it in one line, with its sign. */
const TALLY = new RegExp(`^ (?:(?:and |then )*${WHICH_ONE}(?:at |around )?#t )?(?:(?:a|one|my|the|nice|small|quick|first|second|third|another|next|last|took|${WHAT_IT_WAS}) )*(long|short) (?:(?:(?:at |around |from )?#[tp]|(?:at|from|off|on) (?:[\\w#]+ ){1,4}?) ?){0,3}#n(?: (?:ticks?|points?|pts?|handles?|r))?(?: (?:clean|nice|easy|quick|scalp|finally|boom|baby|and done|and out))* $`)
/** Words with which a side at the head of its clause is what he sees, or what he would do. */
const SEEN = rx('was the (?:better|real|right|one|trade|play|move|best|cleaner)|(?:was|looked|is) (?:\\w+ )?(?:cleaner|better|nicer|prettier)|there|setup|setups|setting up|was right|is there|marked|if|would|wouldve|could|should|above|below|valid|triggered|worked|played|alert|printed|limit|bid|bidding|order(?! blocks?(?![^ ]))|idea|but|call|looks|looked|looking|perfect|clean|textbook|obvious|only|bias|saw|went|ran|had|gone|again was|possible|potential|maybe|\\?|without|missed|skipped|passed|let|letting|didnt|never|not|no')
const STOPPED = rx('haircut|(?<=^ (?:(?:and|then|but|just) )*)(?:took|knocked|kicked|shook|wicked|tagged) me out|puked(?: it| out)?|stopped (?:\\w+ )?by #n ticks?|(?:got |was |im |been |and |just )?(?:stopped|stoped|wicked|tagged|taken(?= (?:me )?out(?![^ ]))|knocked|chopped|shaken|kicked)(?: me)?(?: out)?(?! (?:looking|trading|caring|watching|there|before|short|#n (?:pts?|points?|ticks?)))|stop (?:got |was )?(?:hit|out|tagged|run)|hit (?:my |the )?(?:stop|sl|be)|(?:it|that|which|they) (?:\\w+ )?(?:stopped|took|knocked|kicked|shook|wicked) me(?: out)?|takes me out|got (?:run over|smoked|cooked|wrecked|burned|steamrolled|squeezed|killed|chopped(?: up)?|punished|destroyed|crushed|rekt)|one got run over|(?:was|for|a|another|took|ate|full|small) (?:a )?(?:full |small |quick |tiny )?(?:loss|loser|l|stop)|lost(?! (?:my|it|focus|track|interest|patience|the|in|connection))|minus (?:a |#n)|be stop(?: hit)?|didnt work|failed|loss')
const ENDED = rx('(?:im |i was |i got |got |was |and |all |then |half )?(?<!(?:sat|sit|sitting) (?:(?:that|it|this|this one|that one) )?)out(?! (?:of (?:it|bed|here|the (?:shower|range|gap|house|room))|there|with|loud|on|to (?:eat|lunch)|and about|walking|the door|for (?:a (?:walk|run|smoke)|lunch|coffee|food)))|flat|covered|covering|closed(?! (?:the (?:laptop|platform|app|chart|charts|day|computer|gap)|my (?:laptop|platform)|above|below|back|inside|under|over|at the|green|red|strong|weak))|exited|scratch|scratched|cashed|tp(?:d| hit| #p|1|2)?|hit (?:my |the |full )?(?:tp|target|targets)|target (?:hit|got hit)|took (?:it |half |all of it |some |most |the rest |them |partials|profits?|everything )+(?:off|out|at)?|held (?:it )?(?:to|till|until) (?:target|tp|the close)|took (?:partials|profits?|#n (?:points?|pts|ticks?|handles?))|(?:sold|bought) (?:it |half |the rest |them |back |some )+|sold (?:what i had|everything|the other half|the rest)|half (?:off|at|out)|breakeven|be|green|won|win|winner|paid(?! (?:for (?:that|it)|the|attention))|banked|made (?:it back|#n|a bit|back)|got (?:my |me )#n|(?<=^ )target(?= $)|(?:for|plus|at) (?:a )?(?:\\+|plus )?#n(?: points?| pts| ticks?| handles?)?(?= )|good for #n|small win|closed (?:it|half|out)|profit|rest be')

/** He says it outright: he did not take it. */
const GONE = rx([
  // ("Didnt touch the 10:30 short": and not "didnt touch the high", which is of price.)
  '(?:didnt|never|did not) (?:even )?touch(?:ed)? (?:the |that |a |any )?(?:#t )?(?:long|short)s?',
  '(?:didnt|did not|never) (?:\\w+ )?have the (?:nerve|guts|balls|stomach|heart|courage)|only had (?:\\w+ ){1,2}(?:open|up|on)(?= $)',
  '(?:long|short|move|drop|run|show|whole thing|it|thing) (?:\\w+ ){0,4}?(?:was|is|had been) (?:already )?(?:over|finished)|(?:had to|needed to|went to) (?:restart|reboot|reset|fix|update|charge)|(?:my \\w+|the \\w+) (?:calls|called|rang|rings|knocks|knocked|walks in|walked in|needed me)(?! (?:it|the|a|out|for|that))',
  'had none of (?:it|that)|got none of (?:it|that)|none of it was mine|not (?:in|on) the (?:long|short|second one|other one|first one|next one)|why (?:am|was) i (?:flat|not in|on the sidelines)|sulking|pouting|licking my wounds|still (?:mad|tilted|angry|salty|upset|fuming|annoyed|recovering|shaken)(?! (?:from|about|at|over|with))',
  'busy (?:being|with|doing|trying|fighting|chasing|nursing|managing|arguing|looking)|(?:shut|closed|turned|switched) (?:everything|it all|the platform|the laptop|the screens?|the charts?) (?:down|off)|already (?:shut|closed) (?:everything|it all|it|down|up|the \\w+)',
  '(?:went|had|ran|walked|got up|left) to (?:refill|get|grab|make|pee|fetch|pick|walk|feed|check|answer|open|let the|pay|move the|drop)|(?:was |were |am |im )?(?:out|off|busy|away) (?:getting|walking|buying|picking|running|having|grabbing|paying)|doorbell|signing for|hung up',
  'gave (?:it|that|that one|this one) (?:to the market|away|up)|(?:i|just|but|but i|and i|simply) (?:didnt|did not|never did|wasnt|couldnt)(?= $)|(?:got|was|felt|got too|was too) (?:too |so |really )?(?:scared|nervous|afraid|shook|spooked)(?= $)|(?:i was|was|im|stayed|sat|still) flat(?= $)|i (?:didnt|never) (?:do|did)(?= $)|in none of|(?:not|never|wasnt|isnt) (?:\\w+ )?part of|hands (?:were |are )?full|full of|too \\w+ to (?:take|click|press|buy|sell|short|long|get in|enter|pull|do it|trust)|i needed',
  '(?:could|should|would)(?: still)?(?:ve| have) (?:shorted|longed|bought|gone (?:long|short|in)|been (?:long|short|in)|taken (?:the|that|it|a|this|another))',  '(?:got|get|gets|slipped|slip) away(?: from me)?|slipped by(?: me)?|on hold|would(?:ve| have) been (?:in|short|long|filled)|didnt get (?:my |the |a )?(?:price|fill|entry|order|touch)|snoring|(?:no|zero|#n) clicks?',
  'miss(?:ed|ing)?(?! (?:(?:my|the|a) (?:tp|target|exit|stop|partial|partials|top|bottom)|nothing|being|you|her|him|calls? (?:from|with)|(?:the|my|a|another) (?:open|bus|train|call|meeting|class|alarm|appointment|flight|gym|lunch|workout|party|point|payment)(?= $)))',
  'skip(?:ped|ping)?(?! (?:breakfast|lunch|the gym))', '(?:i |ill |im |we )?pass(?:ed|ing)?(?: on)?(?! (?:me|by|the (?:time|eval|high|low)|out|my))|gave it a pass',
  '(?:didnt|did not|never|couldnt) (?:get in(?! (?:until|till|at|on time))|put (?:it|that|this|one) on)|(?:didnt|did not|never|couldnt|could not|wouldnt|cant|didnt go|not|forgot to|failed to) (?:(?:get|even|just|to|actually|really|have|the|my|a|been|do|got|manage|quite|finger|time) )*?(?:click(?:ed)?|take|took|taken|buy|bought|sell|sold|short|shorted|long|longed|press(?:ed)?|pull(?:ed)?|in(?! (?:the|a|my))|enter(?:ed)?|fill(?:ed)?|trigger|trust|send|sent|act|execute|commit|fire|catch|caught|join|follow|hop|jump|participate|part of it|do it|do anything|touch it|on it|get anything|bite|bothered?)(?! (?:profit|profits|partials?|it (?:off|down|back)|them off|out|me|half|liquidity|the (?:low|lows|high|highs|stop|loss)|back|be))',
  '(?:im|i was|am|was|were|wasnt|not|still|and|again|never) (?:again |still |even |really |actually )*not (?:in|short|long|there|on|at)|(?:i )?(?:wasnt|was not|aint|am not) (?:\\w+ )?(?:in|short|long|in it|on it|there|at (?:the|my)|around|awake|home|ready|paying|looking|watching|fast|quick|up|back|even)|not (?:in it|in on it|in that|short|long|there|feeling it|at the desk|at my desk|taking (?:it|that|this|another|one|any)|doing (?:that|it|this)|touching (?:it|that))',
  'hesitat(?:ed|ing|e|ion)|froze|frozen|freeze|chicken(?:ed)?(?: out)?(?! (?:too (?:early|soon)|early|at|for|around|with|on (?:the|my) (?:runner|rest)))|bailed on|bitched out|pussied out|wimped out|got cold feet|blinked|flinched|balked|second guess(?:ed|ing)?|overthought|overthinking|over thought|over thinking|talked myself out|talked me out|psyched myself out|argued with myself',
  '(?:let|letting|lets) (?:it|that|this|her|them|that one|this one|(?:the|a) (?:[^ ]+ ){0,2}?[^ ]+)(?: one)? (?:go|be|slip|walk|run|pass|fly|leave|die)|let go(?: of)?|left (?:it|that|that one|this one) (?:alone|there|be|on the table)|(?:points?|pts|money|#n) (?:i )?left (?:there|on the table)',
  `(?:almost|nearly|(?:was |came |so |this )?close to|about to|was (?:gonna|going to|ready to|supposed to|meant to)|wanted to|tried to|meant to|had to|should have) (?:just )?(?:took|take|taking|taken|bought|buy|buying|sold|sell|selling|shorted|short|shorting|long|longed|longing|clicked|click|clicking|press|pressing|pull|pulling|hit|enter|entering|go (?:long|short)|get in|be in|do it)`,
  'without me|w o me|no me in it|minus me|(?:was|were|kept|still|sat|just) (?:\\w+ )?waiting (?:for|on) (?:[\\w#]+ ){0,3}?(?:confirmation|retest|entry|pullback|candle|close|tap|signal|displacement|shift|dip|bounce|price|gap|it)',
  'no (?:fill|fills|trade on it|position|click|entry for me|trade to show)|(?:not|un|never|wasnt|cant get|couldnt get|didnt get)(?: )?filled|cancel(?:l)?ed(?: it)?|pulled (?:it|the order|my order|the limit|my limit|my bid)|(?:turns?|turned|reversed|bounced|stopped|died|front ?ran|low was|high was|missed) (?:\\w+ ){0,3}?(?:by )?#n ticks?(?: (?:above|below|away|short|from|before|over|under|shy))?|one tick|(?<!(?:me|me out|my stop) )by a tick|a tick (?:away|short|above|below)|front ?ran me|front ?run',
  '(?:too|so) (?:slow|late|scared|nervous|busy|tired|chicken|afraid)(?! (?:to (?:close|cover|sell the|hold|cut|get out)))|(?:was|got there|got back|came back|showed up|sat down) (?:too |a bit |\\w+ min(?:utes)? )?late|(?:way |a (?:bit|little|minute|second|candle) )?(?:slow|late) (?:on|to|again|for)|late to the desk',
  'by the time|(?:its|it was|was|im|price was|and|all|long|already|just|of) gone|^ (?:#t )?(?:and )?gone|gone (?:before|already|by|without)|(?:already|had) (?:gone|left|happened|moved|ran|run|dropped|up|down|at|there|done|over)|(?:had|it) already|left (?:me|without)|there it (?:goes|went)|there (?:he|she) goes|while i (?:was|had|ate|made|got|took a|sat|went|did|talked|stood|argued|looked|checked|cooked|drove)',
  'sat (?:there|on my hands|it out|that out|that one out|out|here|and watched|frozen|through)|sitting (?:there|here|on my hands|out|it out)|(?:stayed|stay|staying|stood|sidelined|on the) (?:out|flat|aside|down|away|sidelines?|put)|stood there',
  '(?:just |only |i |and |to |then )*(?:watched|watching|watch|stared at|staring at|looked at|looking at|admired|admiring)(?: me| myself)? (?:it|that|this|them|the (?:whole )?(?:\\w+ )?(?:thing|move|long|short|drop|run|bounce|setup|sweep|sweeps|reversal|rally|train)|every|all of it)(?! (?:\\w+ ){0,3}play(?:ed)? out)|just watched|only watched|watched from|(?:did|was|do) nothing|did absolutely nothing',
  'ignored|turned (?:it |that )?down|no thanks|no thank you|not today|nah|hard pass|i said no|said no|im good|not for me|rather not|declined|refused',
  'locked out|maxed out|max(?: daily)? loss|daily (?:loss|limit)|hit my (?:limit|max)|(?:i was|im|was|were|cause i was|call(?:ed)? it|finished|done) (?:done|finished)|(?:done|finished) for (?:the day|today|the morning)|got mine|had my (?:trade|one|fill|win)|hands off|laptop (?:was )?closed|(?:already|was) (?:shut|logged) (?:down|off|out)|called it a day',
  '(?:was|were|im|am|while|still|me|stuck|been|i|busy|out|and) (?:\\w+ )?(?:in|at|on|taking|making|having|getting|walking|driving|eating|sleeping|asleep|brushing|showering|cooking|parking|talking|arguing|feeding|picking|dropping|standing|sitting|stuck|busy|outside|afk|away|upstairs|downstairs|buying|pouring|folding|doing|fixing|helping|changing|paying|ordering|loading|updating|rebooting|restarting) (?:\\w+ ){0,4}?(?:shower|bathroom|toilet|kitchen|gym|work|class|meeting|call|phone|traffic|train|bus|tunnel|store|doctor|dentist|bed|breakfast|lunch|coffee|teeth|dog|mom|dad|school|desk|car|airport|elevator|laundry|dishes|kid|kids|door|trash|garage|groceries|haircut|parking|street|line|fridge|toast|eggs|sandwich|tea|internet|router|computer|laptop|platform|zoom|landlord|interview|couch|garden|road|stairs|package|sink|baby)|driving|asleep|overslept|slept (?:through|in|thru)|afk|away from (?:the|my) (?:desk|screen|screens|computer)|(?:in|on|to|at) my (?:mouth|ear|lap|arms|hands? full)|(?:train|bus|flight|uber|meeting|class|call) (?:was|ran) (?:late|long|over)|(?:internet|platform|wifi|computer|laptop|charts?|broker|power|screen|tradingview|feed|mouse) (?:was |went |had |is )?(?:down|out|froze|frozen|crashed|crashing|died|dead|frozen up|updating|rebooting|restarting|logged me out|lagging|lagged)',
  'should(?:ve| have|a)(?: \\w+)? (?:been|taken|bought|sold|shorted|longed|clicked|gone|got|trusted|pressed|sent)|shoulda|wouldve been in|couldve (?:been|had|taken|bought|sold|shorted)|could (?:still )?have (?:been|had|taken|bought|sold|shorted)|wish i (?:had|took|was|wouldve|bought|sold|shorted|clicked)',
  '(?:no|zero|and no|got no|have no|with no) (?:trade|position|entry|fill|shares|contracts)(?! (?:today|this|yesterday|on days|until|before|is|costs))|(?:i |we )?never got around|never happened for me|to whoever (?:took|had|got)|for whoever|everybody but me|everyone but me|(?:not|wasnt) me|but me|but not (?:me|mine)',
  '(?:not|didnt|wont|wasnt|never|dont|refuse to|too late to|im not|i dont|i didnt) (?:gonna |going to |wanna |want to |about to |even )?chas(?:e|ing|ed)(?: it| that)?|(?:felt|feels|would (?:have )?be(?:en)?|(?<!i )was) (?:like |just )?chasing|not chasing',
  'gun ?shy|spooked|scared(?: (?:of|to|after|because|out))?|afraid|(?:got|was|too) nervous|didnt (?:like|want|feel|believe|have the|see it|see that|notice|dare|even see|even notice|hear|get the)|(?:lost|no) (?:the )?(?:nerve|balls|confidence)|wanted (?:to see|a|one more|the|confirmation|more|better|it to|price|deeper)|(?:was |kept |i )?wait(?:ed|ing) (?:for|on|to)|i waited|figured|(?:kept|still|used to|just) waiting|convinced myself|decided (?:not|against|to (?:skip|pass|wait|sit)|(?:that )?i was)|thought (?:it|that|about|it was)|assumed'
].join('|'))
/** ... and of those, the ones that say no more than that he thought, waited or was somewhere: they need the market to leave as well. */
const HALF = rx('(?:kept|still|used to|just) waiting|(?:i was|was|im|stayed|sat|still) flat|watched (?:it|that|this|them|every|all of it|the (?:whole )?(?:\\w+ )?(?:thing|sweeps?|setup|train))|while i (?:was|had|got|did|looked|checked|sat|went)|#n ticks?|scared|afraid|nervous|didnt (?:like|want|feel|see|believe|notice|hear|get)|wanted (?:to see|a|one more|the|confirmation|more|better|it to|price|deeper)|(?:was |kept |i )?wait(?:ed|ing) (?:for|on|to)|i waited|figured|thought (?:it(?! (?:would|will|might|was gonna) (?:go|come|get|dip|drop|push) )|that|about|it was)|assumed|already (?:up|down|at|there|done|over)|had already|(?:not|didnt|wont|wasnt|never|dont|im not) (?:gonna |going to |wanna |want to )?chas(?:e|ing|ed)|(?:did|do|was) nothing|(?:sat|sitting|stood) (?:here|through|there)|im good|not today|(?:i was|im|was|were) (?:done|finished)|daily (?:loss|limit)|wasnt (?:ready|fast|quick|up|even)|on (?:my|the) phone|scared (?:of|to|after)|it already|there it (?:goes|went)|could (?:still )?have (?:had|sold)|couldve (?:had|sold)|i needed|full of|dont chase|(?:no|zero) (?:position|trade|entry)|and no trade|no trade$|not (?:short|long)|looking at (?:it|that|this|them)|(?:(?<!(?:wasnt|not) )(?:watching|looking at)|looked at|watch) .*|(?:almost|nearly|close to|was (?:gonna|going to|ready to|supposed to|meant to)|wanted to|tried to|meant to|had to|about to) (?:just )?\\w+(?: (?:long|short|in|it))?')
/** "The long at 9:05 worked", with what it made behind it: one that was taken. Not one that would have. */
const IT_WENT = /^ (?!.* (?:would|could|should|might|wouldve|couldve|shouldve|if) )(?:(?:and|but|then|so) )*(?:the|my|that) (?:[\w#]+ )?(?:long|short) (?:(?:at|from|off) )?(?:[\w#]+ ){0,3}(?:worked|paid|won|lost|failed|hit|was (?:good|great|a (?:winner|loser|win|loss)))(?: (?:out|great|perfect|perfectly|well|nice|nicely|target|tp|again))* $/
/** Behind what a trade made, and said of what came after it, of the day, or of how it felt: "skipped the next one", "ran 30 more without me", "im done", "hesitated at first". */
const NOT_OF_IT = / (?:anything|nothing|any|another|others?|next|rest|else|more|heat|drawdown|contracts|cons|micros|minis|lots|cars|size|first|whole|entire|second(?! guess)|third|last|later|after|afterwards|since|done|finished|goal|mine|good|day|now|bit|little|entry|way|early|runner|rest of (?:it|the \w+)|had my \w+|hands off|(?:didnt|never|dont|almost|nearly|glad|not) (?:\w+ )?(?:didnt|miss|missed|skip|skipped|pass|passed|hesitate|freeze|froze|chicken|second guess)) |^ (?:and )?then /
/** "Let it run to pdh", "didnt take long": said behind a trade that was taken, that is how it went, and no "pdh" and no "long" let go. */
const OF_THE_ONE_ON = /(?<![^ ])(?:let|letting) (?:it|that|them|this) (?:run|go|ride|work|fly|rip) (?:(?:all|the|way|right|straight|back|up|down|on) )*(?:to|till|until|into|through|past) |^ (?:(?:and|but|so|it|that|this|price|which) )*(?:didnt|did not|never) (?:even )?(?:take|took) (?:(?:very|that|too|so) )?long (?:(?:at all|either|lol|tho|though|today|this time) )*(?:(?:to|for|before|till|until) .*)?$/
/** "Still in", "in the red", "small green": somebody is in it, or was. */
const STILL_IN = /^ (?:(?:and|im|i|was|still|got|it|finished|ended|closed|small|a|little|bit|out) )*(?:in|in it|holding|holding it|(?:in )?(?:the |a )?(?:red|green)|in (?:profit|the money))(?: (?:now|still|on it|again|lol))* $/
/** "14 points" and no word more. */
const ONLY_POINTS = /^ (?:(?:for|about|like|got|made|and|a|quick|easy|nice) )*#n (?:points?|pts?|ticks?|handles?|r) $/
/** "2 contracts", "5 micros": nobody says how many of one that was only seen. */
const SO_MANY = / (?:#n (?:contracts?|cons?|micros?|minis?|lots?|mnq|mes|nq|es|cars?)|(?:small|tiny|half|full|quarter|normal|usual|regular|min|max|double|big) size) /
/** Said outright of the one just told: "didnt take it", "too scared", "no fill", "i was in the shower". */
/** "Already hit my max loss": the day's, so out of the market. */
const DAYS_LIMIT = /^ (?:(?:and|but|so|because|bc|i) )*(?:(?:was|had|have|been) )?(?:already (?:(?:hit|at|over|past|been|down|reached) )*(?:my |the )?(?:max|daily|max daily) (?:loss|drawdown|dd|limit|loss limit|stop)(?: (?:for the day|by then|limit|today))*|(?:hit|at|over|past|reached) (?:my |the )?(?:max|daily|max daily) (?:loss|drawdown|dd|limit|loss limit|stop)(?: limit)? (?:already|by then|before that)) $/
/** "Was flat", "was already done", "had already quit": behind a setup that worked, somebody out of the market. */
const OUT_OF_IT = /^ (?:(?:and|but|so|because|bc|cause|i|we) )*(?:(?:was|were) (?:(?:already|just|long|still) )*flat|(?:was|were|had|id) already (?:done|finished|quit|logged (?:off|out)|shut (?:it )?down|closed (?:up|the laptop|my laptop|the charts|my charts|the platform)|stopped(?: trading)?|packed (?:it )?(?:up|in)|called it(?: a day)?))(?: (?:by then|at that point|for the day|today))* $/
/** "Good fill", "2 contracts", "cut it", "quick scalp", "loser": behind a setup that has a name, the words of somebody who was in it. */
const AS_IN_IT = /^ (?:(?:and|but|with|only|just|a|an|the|my|got|had|was|it|i|really|very|pretty|nice|good|great|perfect|solid|small|quick|easy|bad|shitty|awful|terrible|late|early|clean|full|decent|little|tiny|half|green|red) )*(?:fill|filled(?: (?:at #p|late|early|right away|instantly|perfectly))?|scalp|winner|loser|win|loss|(?:my|got (?:a|an) (?:\w+ )?) ?entry) $|^ (?:(?:and|but|it|i|price) )*(?:almost|nearly|just missed|never|didnt|didnt quite) (?:(?:got|get|hit|hitting|reached|reach|made it|make it|tagged|tag) )?(?:to )?(?:my |the |full |first )*(?:target|tp) $/
/** "Half size", "with 1 con": of a trade one is in. */
const SIZED = /^ (?:(?:and|but|so|with|only|just|went|took|in|it|on|a|very|super|really|was) )*(?:(?:half|small|smaller|smallest|tiny|min|minimum|light|lighter|low|reduced|full|normal|quarter|third) (?:size|sized|sizing|risk|position)|sized (?:down|small|up)|size was (?:small|tiny|half|down)|(?:#n|one|two) (?:cons?|contracts?|micros?|mes|mnq|lots?)(?: only)?) $/
/** "Cut at +2". */
const CUT_FOR = /^ (?:(?:and|then|so|but|i|just|finally|ended up) )*(?:cut|cutting|closed|bailed|scratched)(?: (?:it|that|out|early|quick|fast))* (?:at|for|with) #n(?: (?:points?|pts?|ticks?))? $/
const CUT_IT = /^ (?:(?:and|then|so|but|i|had to|just|finally|ended up) )*(?:cut|cutting|bailed|scratched|trailed|managed|added|scaled|moved (?:my |the )?(?:stop|sl))(?: (?:it|that|out|on it|half|some|to|too|way|early|be|breakeven|in|at #p|for #n|short|quick|fast|my|the|loss|losses))* $/
/** Slow, and no more than that. */
const ONLY_SLOWLY = /^ (?:(?:and|but|was|i|got|just|a|little|bit|kinda|so) )*(?:hesitated|hesitant|nervous|late|slow|scared)(?: (?:on it|on that|tho|though|a bit|a little|again|lol|as usual|like always))* $/
/** "Had a dentist appointment". */
const HAD_TO_GO = /^ (?:(?:and|but|so|because|bc|cause|while|i) )*had (?:(?:a|an|my|to) )?(?:(?:get|go|be|run|leave|take|pick|drop|up|off|to|at|for|the|my|a) )*(?:\w+ )?(?:appointment|appt|meeting|class|interview|exam|flight|dentist|doctors?|shift|errands?)(?: (?:then|at #t|at that time|at the time|right then|today))* $/
const neverIn = (s: string): boolean => !NOT_OF_IT.test(s) && !SCARED_IN.test(s) && (DAYS_LIMIT.test(s) || HAD_TO_GO.test(s) || SURELY.test(s) || FEARED.test(s) || SCARED_OFF.test(s) || WATCHED.test(s) || ELSEWHERE.test(s) || OUTRIGHT.test(s) || / would(?:ve)? (?:have )?been /.test(s) || (GONE.test(s) && GONE.test(s.replace(EVERY_HALF, ' _ '))))
/** "There was talk in the group of a long": of others, and nothing to let go. */
const SOMEBODYS = /(?<![^ ])(?:talk|group|chat|discord|room|alerts?|called|callouts?|calls|stream|twitter|people|everyone)(?![^ ])/
/** "There was a long at 11:30 but i was done by then", "clean short at 11:05. i was done for the day", "... was already flat". */
const DONE = /^ (?:(?:and|but|so|because|bc|cause|by then|then) )*(?:i was|i had|was|were) (?:(?:already|all|basically|pretty much|just|long) )*(?:done|finished|flat|logged off|shut down)(?: (?:by|then|for|the|day|today|already|with|trading|morning|at that point))* $/
/** ("Nice long at 9:42 and i was done for the day", "hit my target. i was done for the day": it ended with that very one.) */
const BEFORE_IT = /(?<![^ ])(?:but|because|bc|cause|by then|already|at that point)(?![^ ])/
/** He was doing something, and it is nothing of his trading. */
/** "In the car", "at lunch", "no hands": behind a setup, where the trader was. */
const AWAY_THEN = /^ (?:(?:and|but|was|were|still|just|im|me|i was) )*(?:(?:in|at|on|under) (?:(?:my|the|a) )?(?:car|gym|shower|meeting|bathroom|toilet|kitchen|phone|call|store|dentist|doctors?|bed|road|train|bus|school|work|garage|truck|class|couch|lunch|breakfast)|driving|eating|asleep|afk|cooking|showering|walking (?:the|my) \w+|no hands)(?: (?:then|again|at the time|of course|rip|smh|by then))* $/
/** "Kinda hurts but i kept my rule". */
const KEPT_RULE = /^ (?:(?:and|but|so|because|i|just) )*(?:kept|followed|respected|stuck (?:to|with)|obeyed) (?:to )?(?:my|the) (?:\w+ )?(?:rules?|max|limit|plan) $/
const ELSEWHERE = /^ (?:(?:and|but|so|because|while|me) )*(?:i was|im) (?:(?:still|busy|out|already|too|stuck|back) )*(?:(?:in|at|on|under|behind) (?:my|the|a) (?!trade|short|long|position|green|red|profit|loss|hole|zone|mood|draw|chart|charts|money|lead|run|plan|discount|middle|other|wrong|right|same|edge|fence|sweep|level|desk|screen|mouse|button|hunt|clock|low|high)|(?!waiting|looking|watching|thinking|trying|trading|sitting|holding|scaling|selling|buying|shorting|longing|hoping|expecting|going|getting|being|feeling|staring|eyeing|stalking|targeting|fading|chasing|risking|managing|trailing|planning|hunting|wanting|leaning|nothing|anything|counting|fighting|losing|winning|bidding|telling|guessing|starting)[a-z]+ing )/
const EVERY_HALF = new RegExp(HALF.source, 'g')
/** "Too scared to take it", "was scared to click": he did not, whatever it did after. */
const FEARED = rx('(?:too \\w+|scared|afraid|nervous|terrified) to (?:(?:actually|even|just|go and) )?(?:take|click|press|enter|get in|pull|short|long|buy|sell|go (?:long|short|in|for it)|hit (?:it|buy|sell)|touch|commit|execute|act|do it|flip|reverse|switch sides)')
/** ... and the other ways to say that he was not in it which leave no doubt, whatever else the clause holds. */
const SURELY = rx([
  '(?:didnt|did not|never|couldnt) (?:get|got) (?:filled|a fill|the fill|my fill)|never got in(?! (?:until|till|trouble))|(?:was|being) (?:such )?(?:a|too much of a) (?:\\w+ )?(?:pussy|bitch|coward|chicken|wuss)|(?:wait(?:ed|ing)|hesitat(?:ed|ing)) (?:way |far )?too lengthy(?! to (?:get out|exit|sell|cover|close|cut|take|move|trim))',
  'watched (?:the|that|a|my) (?:[\\w#]+ ){0,3}?(?:long|short|trade|setup) (?:\\w+ )?(?:go|run|leave|rip|drop|fly|work|pay|play out|take off)',
  '(?:long|short) (?:(?:at|off|from|on|there|#t|#p) ){0,3}would(?:ve| have) (?:been|made|paid|run|worked|hit)(?! (?:a |another |my )?(?:stopped|stop|loss|loser|lost|losing|dumb|bad|chasing|late|too|if))',
  'would(?:ve| have) been (?:a|an|my) (?:\\w+ ){0,2}?(?:long|short|winner|trade)|would(?:ve| have) (?:made|paid|banked|caught|got|gotten)(?: [\\w#]+){0,4}? (?:on|off|from|with) (?:the|that) (?:\\w+ |#t )?(?:long|short)',
  '(?:regret|regretting|hate|hurts|(?:mad|pissed|upset|sick|annoyed|kicking myself)(?: at myself)?(?: about| for| over)?) not (?:taking|clicking|buying|shorting|longing|getting in|being in|trusting)',
  'too (?:fast|quick) (?:for me|to (?:get|click|catch|take|react|enter))|no way (?:im|i was|am i|id|i am) (?:touching|taking|getting|shorting|longing|buying|selling|trading|chasing|going|touch|take|short|long|chase)',
  'didnt want (?:it|that|that one|this one|in|any part of it)(?! to (?:end|stop|go against))(?= $)',
  'order (?:was |got |is )?(?:rejected|denied|blocked)|(?:rejected|blocked|denied) my order|i (?:dont|never) (?:short|long|trade|take|buy|sell|touch|do) (?:\\w+ ){0,2}?(?:on|in|at|before|after|during|against|into|near)'
].join('|'))
/** "Nice short at 9:40, too scared", "another long, chickened out": all he says behind a setup he has just named, and he was not in it. */
const SCARED_TAIL = '(?: (?:again|as|usual|always|like|today|of it|on it|a bitch|a pussy|an idiot|man|bro|af|asf))* $'
const SCARED_WORDS = '(?:(?:too|so) (?:much of a (?:pussy|bitch|coward)|scared|nervous|afraid|hesitant|spooked|chicken|weak|shook)|(?:chickened|pussied|bitched|wimped|punked|noped|puss) out|no (?:balls|guts|nerve|conviction|confidence))'
const SCARED_OFF = /^ (?:(?:and|but|i|just|was|were|got|im|honestly|still|then|way|again|straight up) )*(?:(?:too|so) (?:much of a (?:pussy|bitch|coward)|scared|nervous|afraid|hesitant|spooked|chicken|weak|shook)|scared(?: money)?|afraid|froze(?: up)?|spooked|shook|doubted (?:it|myself)|a (?:pussy|bitch|coward)|(?:chickened|pussied|bitched|wimped|punked|noped|puss) out|no (?:balls|guts|nerve|conviction|confidence))(?: (?:again|as|usual|always|like|today|of it|on it|a bitch|a pussy|an idiot|man|bro|af|asf))* $/
/** The same with no comma ahead of it: "long off the 5m gap at 9:20 too scared", "nice short at 9:40 froze". */
const LET_GO_END = new RegExp(`(?<![^ ])(?:longs?|shorts?|setup|sweep|swept|#t|#p|gap|lows?|highs?|block|breaker|level|open) (?:(?:but|and|i|was|got|just|then|so|it|ran) )*(?:${SCARED_WORDS}|scared|froze(?: up)?|hesitated|too (?:slow|late)|(?:too \\w+|scared|afraid) to (?:click|take|press|pull|enter|get in)(?: it| the trigger| in)?|(?:couldnt|didnt|did not|never) (?:take|took|click|clicked|get in|got in|trust|press|pull the trigger|enter)(?: it)?|second guessed(?: it| myself)?|sat there|(?:just )?watched(?: (?:it|that)(?: (?:go|run|leave|rip|drop|fly|work)(?: [\\w#]+){0,5}?)?)?|missed(?: it)?|(?:wasnt|not) in it)${SCARED_TAIL}`)
/** What he does with one he is in: "wanted to cut the short but froze", "thought about adding to the long, too scared". */
const MANAGING = rx('(?:to|about|of|gonna|shouldve|should have|couldve|could have) (?:\\w+ )?(?:cut|cutting|close|closing|cover|covering|add|adding|trim|trimming|hold|holding|trail|trailing|scale|scaling|exit|exiting|get out|getting out|bail|bailing|flatten|size|sizing|move|moving|take profits?|taking profits?|taken profits?|take partials|bank)(?: (?:on|to|of|out|down|up|out of))?|holding|held|cut|closed|covered|trimmed|added')
/** A line of a log: the time and the side before anything else. */
/** "10:16 short, froze": a line that begins with its time and side. */
const HEADED = /^ #t (?:(?:a|the|nice|clean|good|another|pdh|pdl|gap|#n) )*(?:long|short)(?![^ ])/
/** "And i was asleep", "while i was at the store". */
const AWAY = /^ (?:(?:and|but|while|because|since|as|me) )*(?:(?:i|we) )?(?:was|were|am|im) (?:(?:still|out|fast|already|busy) )*(?:asleep|sleeping|in bed|afk|away|driving|working|at work|at lunch|busy|eating|(?:in|at|on) (?:a|the|my) (?:meeting|call|class|shower|gym|store|bathroom|toilet|phone|car|road|dentist|doctors?|kitchen|couch|train|bus|plane))(?: (?:lol|smh|of course|as usual|today|again|by then))* $/
const LOG_LINE = /^ (?:(?:and|then|a|an|the|nice|clean|good|another) )*(?:#t (?:(?:a|the|nice|clean|good|another) )*(?:long|short)|(?:long|short) (?:at |around |about )?#t)(?![^ ])/
/** He got in, in so many words. */
const GOT_IN = rx('took|entered|got in|get in|went in|in at|im in|in the|filled|shorted|longed|bought|sold|clicked|pressed|pulled the trigger')
/** He was in it, by his own word: "too scared to hold it", "scared the whole time". */
const SCARED_IN = rx('(?:scared|nervous|afraid|terrified|shaking|sweating) (?:to (?:hold|keep|stay|add|trail|let (?:it|the|them|my)|move)|(?:the )?(?:whole|entire) (?:time|way|trade|thing)|(?:while )?(?:in|holding) (?:it|the))')
/** Not that one, and nothing more. */
const NOT_IT = /^ (?:(?:and|but|i|just) )*(?:missed|skipped|passed|passed on|never took|didnt take|did not take|didnt click|let|not taken|wasnt in)(?: (?:it|that|this|that one|this one|go|too|again|on))* $/
/** And did nothing with it, right after he named it. */
/** "Didnt short the fake move", "stayed out of the chop". */
const KEPT_OFF = /^ (?:(?:and|but|so|i|then) )*(?:(?:didnt|never) (?:short|long|buy|sell|chase|take|fall for|trade|get caught in)|stayed out of|avoided|sat out) (?:the |that |any |all the |a )?(?:\w+ )?(?:fake(?:out)?|fake move|trap|judas|manipulation|chop|news spike|stop hunt|stop run)(?: (?:move|today|at #t|this time|again))* $/
/** "Shouldve flipped sooner". */
const SHOULD_HAVE_TURNED = /^ (?:(?:and|but|so|i) )*(?:shouldve|should have|shoulda|wish i) (?:just )?(?:flipped|switched|turned|gone (?:long|short)|shorted|longed|bought|sold|seen it)(?: (?:\w+ )?(?:sooner|earlier|faster|before|way before))? $/
const SHOULD_HAVE_HELD = /^ (?:(?:and|so|i) )*(?:shouldve|should have|shoulda|wish i) (?:just )?(?:held|kept|let it|stayed in|trusted|waited|left)(?= )/
/** "The no fill one", "the one i missed", with what it would have made. */
const THE_UNFILLED = /^ (?:(?:and|but|of course) )*the (?:no fill|unfilled|missed|skipped) (?:one|trade|setup|long|short) (?:wouldve|would|went|ran|was|paid|made|hit)(?= )/
/** "Long setup, but i just wanted a break". */
const RESTED = /^ (?:(?:and|but|so|i|just|really) )*(?:wanted|needed|was taking) (?:to take )?a (?:break|breather|walk|rest)(?: .*)? $/
/** "Saw the 9:46 long but the spread was crazy": what kept somebody out of it. */
const NOW_THE_MARKET = /^ but (?:the |my )?(?:spread|stop|risk|candle|volume|news|price|size|r|rr) (?:was|were|looked|felt) (?:(?:too|so|way|just|kinda|really) )*(?:crazy|big|wide|huge|insane|bad|far|weird|ugly|high|low|close|late|dead|thin|off|stupid)(?: .*)? $/
const IDLE = /^ (?:(?:and|but|then|i|just|only|so) )*(?:did nothing|didnt do anything|did not do anything|sat there|sat on my hands|watched|stared at it|watched it|sat and watched)(?: (?:it|there|with it|about it|like an idiot|again))* $/
/** He was slow to it: that is no miss yet, where he goes on to get in. */
const SLOW = new RegExp(`${FEARED.source}|${rx('hesitat(?:ed|ing|e|ion)|froze|frozen|blinked|flinched|balked|second guess(?:ed|ing)?|overthought|overthinking|doubted(?: it)?|(?:couldnt|didnt) pull the trigger|(?:was |too )?slow').source}`)
/** He is at it, and does not say that he did not: his hand on the mouse, the size half typed, a look at the calendar. */
const DITHERS = rx('(?:order |buy |sell )?ticket (?:was |still )?open|(?:order|it) typed in|looking (?:right |straight |dead )?at (?:it|that|this)|looking straight|star(?:ed|ing)|(?:finger|fingers|hand|hands|cursor|thumb)|(?:the |my |on the |on )?(?:mouse|button|trigger)|(?:order|ticket|size|stop|limit) (?:\\w+ )?(?:typed|ready|open|up|filled|set|in|loaded|size)|(?:typed|typing|sizing|calculating|calculator|working out|adjusting|filling|dragging|resizing)|size $|size \\?|check(?:ed|ing) (?:the|if|my|one|on)|thinking about|started thinking|think about|counting|debat(?:ed|ing)|argument|arguing|decid(?:ed|ing)|looked for|looked away|looked at (?:the size|it again|my)|changed it|got distracted|doubted?|not sure|wasnt sure|unsure|weird|trap|too obvious|looked (?:scary|heavy|weird|weak|ugly)|out loud|called it|i said|told (?:my|the|him|her|everyone)|on (?:my|the) phone|had it (?:marked|drawn|written|planned|on)|and me|instead i|blah|busy (?:being|with|doing)|hovering|(?:go|going|went to|hop in the|in the) shower|sat on it|and then i|by the time')

/** Price went, and he was not in it. */
const RAN = '(?:ran|run|runs|went|goes|go|gone|dropped|drops|drop|dumped|dumps|dump|fell|falls|falling|ripped|rips|rip|bounced|bounces|flew|flies|climbed|climbs|rallied|rallies|popped|pushed|pushes|moved|moves|made|makes|did|does|paid|pays|gave|tanked|tanks|puked|melted|squeezed|shot|took off|takes off|left|leaves|leaving|sold off|topped|bottomed|worked|works|works out|played out|hit|hits|printed|slid|sank|crashed|cratered|rolled|rolled over|reversed|reverses|turned|turns|sent|exploded|launched|traveled|travelled|covered|extended|kept going|never looked back|still going|still falling|lets go|let go)'
const LEFT = rx(`#n in it|#n (?:points?|pts?|handles?|ticks?) (?:later|away|lower|higher)|(?:left|gone|went) (?:for|to) #p|#p (?:to|down to|up to|all the way to) #p|(?:points?|pts?) (?:gone|lower|higher|later)|${RAN}(?: (?:up|down|out|off|all|the|way|to|for|over|about|around|almost|nearly|another|a|full|straight|right|back|exactly|from|there|it|that|easy|clean|at least|more than|maybe|an|time|so|too|only|in|of|without|on|my|me|fine|perfectly|great|beautifully|again|like)){0,6} #n|(?:up|down|\\+|plus|another|over|about|worth|good for|easy|clean|by) (?:\\w+ )?#n|#n (?:points?|pts?|handles?|ticks?|pointer|pts)(?! (?:stop|above|below|away|of heat|fvg|gap|candle|range))|#p (?:now|by)|(?:its|is|now|already) (?:at |now |already )?#p|never looked back|took off|(?:it|price|that|thing|market) (?:just )?${RAN}|(?:all )?the way (?:up|down|to)|straight (?:up|down|to|into|through)|(?:it|that|the thing) (?:did|does) (?:the whole|the move|exactly|everything|it)|(?:the )?whole (?:move|thing)|of course it|(?:both )?worked|moved on|melted|tanked|ripped`)

const LOW_NAME = '(?:lows?|pdl|pwl|pml|onl|eql|lod|ssl|sellside|discount)'
const HIGH_NAME = '(?:highs?|pdh|pwh|pmh|onh|eqh|hod|bsl|buyside|premium)'
const TAKEN = '(?:sweep|swept|sweeps|sweeping|raid|raided|purged?|grab|grabbed|grabs|ran|run|runs|takes?|took|taken|takes out|took out|taken out|taking|cleaned|cleaned out|cleans|cleared|clears|got|gets|stop run|hunt|hunted|under|below|above|over|poked|wicked|dipped|spiked|broke|tagged|tapped|hit|through|failed|reject|rejects|rejected|rejection|rejecting|bounce|bounced|bounces|short|long|held|holds)'
const BETWEEN = '(?: (?!and |but |then |so |because |low|high|pd|pw|on[hl])[^ ]+){0,6}?'
const LOW_SWEPT = rx(`${TAKEN}${BETWEEN} ${LOW_NAME}|${LOW_NAME}(?: (?:got|was|were|just|finally|get|gets|is|had|#p))* (?:${TAKEN}|gone)`)
const HIGH_SWEPT = rx(`${TAKEN}${BETWEEN} ${HIGH_NAME}|${HIGH_NAME}(?: (?:got|was|were|just|finally|get|gets|is|had|this|time|#p))* (?:${TAKEN}|gone)`)
const UP = rx(`(?:to the )?upside|(?:${RAN}|going|its|was|been|already|straight|right|all the way|back|way|headed|heading|sent) (?:\\w+ )?(?:up|higher|upwards?)|(?:up|\\+) (?:#n|to|off|over|about|like|from)|bounced?|bounces|bouncing|rallied|rally|ripped|rip|ripping|squeezed|climbed|flew|mooned|pumped|buyers|higher|reclaimed?|topped|rides? up|gone up|took off|up`)
const DOWN = rx(`(?:to the )?downside|(?:${RAN}|going|its|was|been|already|straight|right|all the way|back|way|headed|heading|sent) (?:\\w+ )?(?:down|lower|downwards?)|down (?:#n|to|off|over|about|like|from)|dropped|drops|drop|dumped|dumps|dump|dumping|fell(?! (?:asleep|in|for|behind|apart|out))|falls|falling|tanked|puked|melted|sold off|flushed|rejected|rejects|rejection|rejecting|crashed|cratered|nuked|sellers|lower|slid|sank|rolled over|bottomed|bled|downside|under it|closed back under|back under|down`)

/** What the trader was up or down by then: "already down 200 on the day", "was up 300", "down 2R". A price that "was already down 25" is not that. */
const HIS_OWN = /(?<![^ ])(?<!(?:it|price|market|that|es|nq|mes|mnq|thing|which) (?:(?:was|is|already|went|had|been|gone|all|just|like) )*)(?:up|down) (?:(?:like|about|around|over|almost|another|already|by|a|my|good|bad) )*(?:#n (?:r|trades?|bucks|dollars|usd|losses|wins|in a row)|(?:two|three|a) (?:r|trades?|losses|wins)|on (?:the|my) (?:day|week|morning|session|account)|for the (?:day|week)|today|this morning|money|bad|good|big)(?![^ ])|(?<![^ ])(?:up|down) #n (?:on|for) (?:the|my) (?:day|week|morning|session|account)(?![^ ])/
const hisOwn = (beat: Beat): boolean => HIS_OWN.test(beat.s) || beat.words.some(({ said }, at) => {
  if (/ (?:without|no) me /.test(beat.s) || said?.kind !== 'n' || !(said.unit === 'other' || (said.unit === null && said.value >= 100))) return false
  const before = ` ${beat.words.slice(0, at).map((other) => other.w).join(' ')} `
  return / (?:up|down) (?:(?:like|about|around|over|almost|another) )*$/.test(before) && !/ (?:it|price|market|that|which|es|nq|mes|mnq|thing|ran|went|dropped|dumped|ripped|pushed|moved) (?:\w+ )*(?:up|down) (?:\w+ )*$/.test(before)
})
/** A setup was there: price came to a level of his, or did what he waits for. */
const THERE = rx(`(?:perfect|clean|beautiful|pretty|textbook|gorgeous|obvious|clear|ugly) (?:long|short)|(?:better|worse|real|best) one (?:was|came|is)|(?:that|this|there) (?:was|is) my (?:long|short|setup|trade|entry|level)|(?:that|this|the) one was (?:a|the) (?:\\w+ )?(?:long|short)|had the (?:long|short)|played out|gave (?:me |us )?(?:a|the) (?:\\w+ )?(?:long|short)|showed up|there again|(?:first|second|third|next|last) push|there was (?:a|an|another) (?:second|third|one|good|clean|nice|perfect)|(?:swept|sweep|sweeps|raid|raided|tapped|tagged|tap|touched|touches|rejects?|rejected|rejection|retest|retested|reversal|reversed|reclaim(?:ed)?|bounced?|bounces|shift|shifted|mss|cisd|choch|displacement|setup|setups|sets up|set up|setting up|triggered|trigger|pattern|printed|prints|formed|breaker|fvg|ifvg|gap|block|ob|order block|unicorn|judas|entry|limit|bid|bidding|offer|order|level|#p)|there it is|here we go|this is it|(?:was|is|its|it was|sitting|right) (?:right )?there|(?:the|that|a|an|another) (?:\\w+ )*?(?:long|short|one|move|trade|drop|bounce|reversal|setup)|(?:took|takes|ran|runs|grabbed|cleaned out|got|cleared|hit|under|above) (?:\\w+ ){0,4}?(?:highs?|lows?|pdh|pdl|onh|onl|hod|lod|stops)|(?:lows?|highs?|stops|liquidity) (?:(?:got|was|is|were|just|finally|been) )*(?:taken|swept|gone|cleared|hit|tagged|tapped|raided|ran|run|cleaned)|(?:pdh|pdl|onh|onl|hod|lod|pwh|pwl)|(?:previous|prior|yesterdays|overnight|asia|asian|london|ny|session|premarket|weekly|daily|equal|day) (?:day )?(?:lows?|highs?)|(?:low|high) (?:was|came|got|at) (?:\\w+ )*(?:at )?#t|long|short|(?:did|does|made) (?:it|the (?:whole |same |exact )*(?:thing|move|trade|one)) (?:all )?(?:over )?again|same (?:thing|one|setup|pattern|idea|spot|level)|(?:they|it|price) (?:took|tapped|got|hit|touched|swept|ran|grabbed|reached) (?:it|that|them)|exactly my|my (?:line|level|spot|entry|setup|model)|everything was there|gave|stepped in|(?:came|comes) (?:back )?(?:to|into|down|up)|at the #n|#n of (?:the )?range`)
/** One more, by the word for it. */
const ANEW = rx('(?:second|third|fourth|next|last|2nd|3rd) (?:time|push|leg|chance)|another|second|2nd|third|3rd|fourth|next(?: one)?|again(?! \\?)|one more|also|the other|later|same (?:thing|setup|pattern|idea|spot|trade|short|long|freaking)|the (?:actual|real) (?:one|trade|move)|came back|comes back|too(?= $)')

const BUYS = rx('long|longs|longed|bought|buy|buying|bid|bidding|calls?|buyers')
const SELLS = rx('short|shorts|shorted|sold|sell|selling|offer|offering|puts?|sellers|fade|faded')

/** The side its words name; none where they name both, or a length of time. */
export function sideWord(s: string): Direction | null {
  const known = SIDE_OF.get(s)
  if (known !== undefined) return known
  // (The same few lines are asked for again and again while a day is read, and seldom after it.)
  if (SIDE_OF.size > 2000) SIDE_OF.clear()
  const side = sideIn(s)
  SIDE_OF.set(s, side)
  return side
}
const SIDE_OF = new Map<string, Direction | null>()
function sideIn(s: string): Direction | null {
  // ("Sold it too early" is said of a long as well as of a short.)
  // ("Watched the long run": it ran, and he watched.)
  const line = s.replace(/(?<= (?:(?:watched|watching|watch|saw|let|missed) (?:the|that|a|my) (?:#t )?|the #t ))long run(?= )/, 'long go').replace(/(?<![^ ])sold (?=(?:it|that one|this one) (?:\w+ )?too (?:early|soon))/, ' _ ').replace(/(?<![^ ])(?:(?:so|too|how|as|very|all \w+|all) long(?= (?:time|while|as|to |ago|story|day|way|week|enough|morning|run|night|it|and|i|$))|(?:that|a|the) long (?=(?:time|while|story|day|way|week|run|night|game|weekend) )|long game|long (?:day|time|week|story|way|ago|enough|run|night|weekend|morning|red|green|wick)|short (?:while|time|term|week|day|break|notice|answer|version|story|and sweet|summary|staffed|squeeze|of(?! the (?:day|week|month|year)))|not (?:a|the) (?:long|short)|sell side|buy side|call (?:it|tonight|with|from|me|at|was|ran)|(?:the|a|on a|my|phone|on the|zoom) calls?|sold on|(?:ticks?|points?|pts?|fell|cut|came|keep it|stop) short|buy lunch)(?![^ ])/g, ' _ ')
  const [long, short] = [BUYS.test(line), SELLS.test(line)]
  if (long === short) {
    const only = [...line.matchAll(/(?<![^ ])(long|short)(?![^ ])/g)].map((one) => one[1])
    return new Set(only).size === 1 ? (only[0] as Direction) : null
  }
  return long ? 'long' : 'short'
}

/** "The 8:49 was a short not a long", "was a short, not a long": the side it was not is no side of his, and nothing he let go. */
function putRight(beats: Beat[]): Beat[] {
  return beats.map((beat, i): Beat => {
    const s = beat.s.replace(/(?<= (?:was|is|its|were|a|actually|really) )(long|short) (?:and )?not (?:a |the )?(?!\1)(?:long|short)(?= )/g, '$1')
    const other = /^ (?:and |its |it was |was )?not (?:a |the )?(long|short) $/.exec(s)?.[1]
    const before = other === undefined ? null : sideWord(beats[i - 1]?.s ?? ' ')
    return before !== null && before !== other ? { ...beat, s: ' _ ' } : s === beat.s ? beat : { ...beat, s }
  })
}

const NOT_GOT = '(?:didnt|did not|never|couldnt|could not|cant|wasnt able to|failed to) (?:(?:ever|even|quite|actually|manage to|end up|ended up) )*'
const NOT_GOT_IN = `${NOT_GOT}(?:get|got|getting|make it) (?:in|into)`
const ONE_THERE = '(?:it|that|this|(?:(?:the|that|this|a|an|my|another|any|either) )?(?:[\\w#]+ ){0,3}?(?:longs?|shorts?|trade|setup|move|one|entry))'
/** "Didnt get in until 9:45": then he did. Of "until it was too late" nothing is sure. */
const NOT_IN_YET = new RegExp(` ${NOT_GOT_IN}(?: (?:it|on it))?(?=(?: (?:on )?${ONE_THERE})? $)`)
const THEN_HE_DID = /^ (?:until|till|til) (?:(?:about|around|like|way|a bit|a little|\w+ min(?:utes?)?) )*(?:#t|#p|late|later) /
const HELD_OFF: ReadonlyArray<[RegExp, string]> = [
  [new RegExp(`(?<![^ ])${NOT_GOT_IN}(?: (?:it|on it))? (?:till|til|until) (?:(?:about|around|like|way|a bit|a little) )*(?=late )`), 'got in '],
  [new RegExp(`(?<![^ ])${NOT_GOT_IN}(?: (?:it|on it))? (?:till|til|until) (?:(?:about|around|like) )*(?=#t )`), 'got in at '],
  [new RegExp(`(?<![^ ])${NOT_GOT_IN}(?: (?:it|on it))? (?:till|til|until)(?= )`), '_'],
  [new RegExp(`(?<![^ ])${NOT_GOT_IN}(?: (?:it|on it))? (?:(?:at|for|with) (?:a|the|my) (?:\\w+ )?(?:price|spot|entry|level|fill|size)|early|clean|cleanly|well)(?= )`), '_'],
  // "Didnt get in on the short", "never got into it": he did not take it.
  [new RegExp(`(?<![^ ])${NOT_GOT_IN} (?:(?:on|to) )?(?=${ONE_THERE}(?= ))`), 'didnt take '],
  [new RegExp(`(?<![^ ])${NOT_GOT_IN}(?: (?:in )?time| on time)?(?= (?:$|#t |at #t |though |again |either |too ))`), 'didnt take it'],
  [/(?<![^ ])(?:(?:didnt|did not|never|couldnt) (?:end|ended|wind|wound) up (?:taking|getting(?: in(?:to)?)?(?: on)?|clicking|entering|trading)|(?:ended|wound) up not (?:taking|clicking|entering|trading|getting (?:in(?:to)?|on)(?: on)?)) (?=\w)/, 'didnt take ']
]
/** "Took a long nap", "a short break after the open". */
const NO_SIDE = /(?<![^ ])(?:long|short)(?= (?:(?:hard |good )?look|nap|walk|lunch|shower|drive|bath|weekend|vacation|holiday|trip|video|list|chat|rest|stretch|smoke|breather|breath|meeting|sleep|breakfast|commute|podcast|temper|fuse|break(?! (?:of|below|above|under|over|and|at #p)))(?![^ ]))/
const NO_SIDE_ALL = new RegExp(NO_SIDE.source, 'g')
/** The long ways to say that he was not in it, as the short one: "didnt get in on the short" is "didnt take the short". */
function plainly(told: Beat, i: number, beats: readonly Beat[]): Beat {
  const beat = NO_SIDE.test(told.s) ? { ...told, s: told.s.replace(NO_SIDE_ALL, '_') } : told
  // "In short, i need sleep."
  if (/^ (?:so |but |and )?in short $/.test(beat.s) && beat.words[0]!.k === beat.t0 && !beat.words.some((word) => word.said) && beats[i + 1]?.sentence === beat.sentence && !/#|(?<![^ ])(?:stopped|out|lost|won|made|got|paid|long)(?![^ ])/.test(beats[i + 1]!.s)) return { ...beat, s: ' _ ' }
  // ("Until" begins a clause of its own.)
  const next = beats[i + 1]
  if (next?.sentence === beat.sentence && /^ (?:until|till|til) /.test(next.s) && NOT_IN_YET.test(beat.s)) return { ...beat, s: beat.s.replace(NOT_IN_YET, !THEN_HE_DID.test(next.s) ? ' _' : / late(?:r)? /.test(next.s) ? ' got in late' : ' got in') }
  const last = beats[i - 1]
  if (last?.sentence === beat.sentence && THEN_HE_DID.test(beat.s) && NOT_IN_YET.test(last.s)) return { ...beat, s: / later? /.test(beat.s) ? ` _${beat.s.replace(/^.*? later? /, ' ')}` : beat.s.replace(/^ \w+/, ' at') }
  if (!/(?<![^ ])(?:in|into|end|ended|wind|wound)(?![^ ])/.test(beat.s)) return beat
  const s = HELD_OFF.reduce((line, [find, put]) => line.replace(find, put), beat.s)
  return s === beat.s ? beat : { ...beat, s }
}

/** What stands between a side and its figure, or behind "shorted the", when it says more than a setup's name. */
const SAYS_MORE = /(?<![^ ])(?:its?|them|him|her|me|you|we|they|he|she|i|im|ive|my|his|their|missed|skipped|passed|didnt|dont|never|not|no|would|wouldve|could|couldve|should|shouldve|might|if|when|while|until|because|but|and|or|then|ran|run|runs|went|goes|moved|dropped|rallied|ripped|came|hit|was|is|were|been|be|got|get|took|take|taken|maybe|possible|potential|idea|ideas|bias|plan|planned|planning|watching|watched|looking|waiting|waited|wanted|want|hesitated|froze|scared|almost|nearly|tomorrow|yesterday|stop|stopped|sl|tp|tp1|tp2|target|targets|risk|out|exit|exited|closed|covered|sold|bought|loss|win|lost|won|paid|made|longs?|shorts?|buys?|sells?|half|rest|runner|back|off|too|way|day|week|month|total|overall|pnl|account|eval|contracts?|cons?|lots?|size|heat|points?|pts?|ticks?|handles?|min|mins|minutes?|hours?|per|each|r|x|#t|#p)(?![^ ])/
/** ... and only with a word of the chart in it: "9:42 long miss" names no setup. */
const OF_THE_CHART = /(?<![^ ])(?:size|sweeps?|raids?|grabs?|purge|highs?|lows?|pdh|pdl|pwh|pwl|pmh|pml|onh|onl|hod|lod|eqh|eql|bsl|ssl|liquidity|liq|rejections?|reversals?|reversal|breakouts?|breakdowns?|reclaims?|retests?|bounces?|pullbacks?|continuations?|displacement|deviation|sd|expansion|distribution|accumulation|manipulation|inducement|idm|judas|soup|po3|amd|mss|bos|choch|cisd|smt|divergence|div|structure|premium|discount|equilibrium|eq|ote|fib|79|\.?\d{3}|fvgs?|ifvgs?|bpr|gaps?|void|imbalance|inefficiency|ndog|nwog|obs?|blocks?|breakers?|bb|mitigation|propulsion|unicorn|bullet|macro|killzone|kz|model|quasimodo|qm|tops?|bottoms?|shoulders|flags?|pennant|wedge|triangle|channel|cup|handle|patterns?|trendlines?|tl|line|support|resistance|supply|demand|zones?|poi|levels?|number|range|box|area|edge|extreme|open|close|settle|settlement|profile|vwap|avwap|ema|sma|ma|poc|vpoc|npoc|vah|val|hvn|lvn|vwaps?|bands?|bollinger|rsi|macd|delta|cvd|absorption|tape|orb|ib|candles?|wicks?|engulfing|hammer|doji|pin|bars?|spring|upthrust|utad|wyckoff|exhaustion|climax|capitulation|traps?|squeeze|fade|chop|spikes?|news|cpi|ppi|nfp|fomc|ism|pmi|gdp|jobs|stops|rule|swing|leg|structure|asia|london|overnight)(?![^ ])/
/** What was let go, or never real: "9:42 long skip +20", "9:42 long on paper +20". */
const NOT_MADE = /(?<![^ ])(?:miss|misses|skip|skips|pass|nope?|nah|alert|signal|call|paper|sim|demo|hypothetical|backtest|replay|practice|watch|late to|without|untraded|unfilled|nofill|cancel(?:l?ed)?|invalid|valid|scenario|marked|tapped|triggered|friend|buddy|jake|discord|chat|room|guru)(?![^ ])/
/** The names of setups with such a word in them. */
const NAME_OF_MORE = /(?<![^ ])(?:(?:buy|sell) side|head and shoulders|run on (?:the )?liquidity|(?:previous|prior|prev) days? (?:highs?|lows?)|(?:high|low) of (?:the )?(?:day|week|session)|blow off top|sweep and (?:reverse|reversal|go)|break and retest|(?:half|full|small|smaller|big|bigger|less|more|normal|usual|tiny|max|min)(?: the)? size|trend day|range day|(?:low|lower|high|higher|less|more) risk|no (?:confirmation|patience|plan|setup|reason|edge|displacement|sweep)|(?:way |far |a bit |bit |a little )?too (?:early|soon|greedy|big|tight|wide))(?![^ ])/g
const NAMED_SIDE = /^( (?:(?:and|then|also) )*#t (?:long|short) )((?:[a-z][\w.]*|#n)(?: (?:[a-z][\w.]*|#n)){0,5}?)(?= #n $| #n (?:points?|pts?|ticks?|handles?) $| $)/
/** ... or how it ended: "9:42 short pdh rejection tp", "9:42 long breaker loss" are read without the name. */
const NAMED_AND_ENDED = /^( (?:(?:and|then|also) )*#t (?:long|short)) ((?:[a-z][\w.]*|#n)(?: (?:[a-z][\w.]*|#n)){0,5}?)(?= (?:(?:got |was )?stopped(?: out)?|(?:hit |full )?tp|tp hit|hit target|target hit|sl|be|breakeven|scratch|won|lost|win|winner|loss|loser|green|red)(?: (?:for )?#n(?: (?:points?|pts?|ticks?|handles?))?)? $)/
const SIDED_THE = /(?<![^ ])((?:shorted|longed) (?:the|that|a|an) )((?:[a-z][\w.]*|#n)(?: (?:[a-z][\w.]*|#n)){0,4}?)(?= (?:at|around) #t | $)/
/** "9:42 short pdh rejection +15", "shorted the double top at 9:42": whatever the setup is called, it is read like one with a name known here. */
function bySetup(beat: Beat): Beat {
  // ("9:42 long fomo -5": with what it made or lost behind it, any word of praise or blame will do.)
  const sum = beat.words.findLast((word) => word.said !== null)?.said
  const told = sum?.kind === 'n' && (sum.plus || sum.minus)
  const swap = (all: string, lead: string, name: string): string => ((!told && !OF_THE_CHART.test(name)) || NOT_MADE.test(name) || SAYS_MORE.test(name.replace(NAME_OF_MORE, 'sweep')) ? all : `${lead}sweep`)
  const ended = beat.s.replace(NAMED_AND_ENDED, (all: string, lead: string, name: string) => (swap(all, '', name) === all || / (?:win|loss|lost|won|be|green|red|tp|stopped) /.test(` ${name} `) ? all : lead))
  const s = ended !== beat.s ? ended.replace(/ (?:(?:hit|full) tp|tp hit|hit target|target hit)(?= )/, ' tp') : LOGGED.test(beat.s) ? beat.s : beat.s.replace(NAMED_SIDE, swap)
  const named = s.replace(SIDED_THE, swap)
  return named === beat.s ? beat : { ...beat, s: named }
}

/** "Took a long and a short", "2 longs and a short", "a long at 9:05 and a short at 9:40": each of them, with how many and its time. */
const NEXT_ONE = '(?:and|then|plus|just|only|like|a|an|one|another|two)'
const OF_THEM = `(?:(?:(?:just|only|like) )?(?:a|an|one|another|two|#n) (?:(?:quick|small|good|nice|clean|late|early|dumb|tiny|little|more) )*(?:longs?|shorts?)(?: (?:(?:at|around) )?#t| (?:off|from|on|at) (?:the |my )?(?!the |my )(?:(?!${NEXT_ONE} )[a-z]+ ){0,2}?(?!${NEXT_ONE} )[a-z]+)?)`
const SEVERAL = new RegExp(`^ (?:(?:and|so|ok|then|later|also|after|today|this morning|i|had|did|got|only|just) )*?((?:took|traded|had|did|scalped|caught|got|missed|skipped|passed on|didnt take) )?(?:#n trades? )?(${OF_THEM}(?: (?:(?:and|then|plus|&) )*${OF_THEM})+) (?:(?:today|this morning|so far|total|in all) )*(?:(?:that |which )?(?:i (?:just |also )?(?:should(?:ve| have) (?:taken|been in|had|gotten)|could(?:ve| have) (?:taken|had)|didnt (?:take|click)|never took|missed|skipped|passed on|let go)|(?:all |both )?(?:worked|ran|paid|hit)) (?:(?:today|this morning) )*)?$`)
/** "Shouldve taken profit on the long". */
const TAKES_OFF = rx(`(?:should|could|would|wish i|wish id)(?:ve|a| have| had| of)? (?:(?:just|really|def|definitely|prob|probably|at least|have) )*${LX.TAKES_OFF}`)
/** "Shouldve taken more", "shouldve held them longer": of what he took. */
const MORE_OF_IT = rx('(?:should|could|would|wish i)(?:ve| have| had|d)? (?:\\w+ ){1,3}?(?:more|longer|bigger|sooner|earlier|less|profits?|partials|off)')
/** "... and the one at 9:40", "9:40 and": a time more, and nothing else. */
const ONE_MORE_TIME = /^ (?:(?:and|then|plus|or|also) )*(?:(?:the|a|an|another|one) )*(?:(?:other|second|third) )?(?:(?:one|longs?|shorts?|setup) )?(?:(?:at|around) )?#t(?: (?:ones?|longs?|shorts?|setups?|too|also|as well|both|today))*(?: (?:both|all|each) (?:of them )?(?:worked|ran|paid|won|hit|lost|failed|stopped|green|red))? $/
/** "Took a long at 9:05, a short at 9:40 and another long at 10:10": the commas part one clause. */
const FIRST_OF_THEM = new RegExp(`^ (?:(?:and|so|ok|today|this morning|i|had|did|got|only|just) )*(?:took|traded|had|missed|skipped) ${OF_THEM}(?: (?:and |then |plus )*${OF_THEM})* $`)
const MORE_OF_THEM = new RegExp(`^ (?:(?:and|then|plus) )*${OF_THEM}(?: (?:and |then |plus )*${OF_THEM})* (?:(?:today|this morning) )?$`)
/** "Took longs at 9:05 and 9:40": the first of a run of them. */
/** "Missed longs at 9:05", "skipped the short at 9:40". */
const MISSED_AT = /(?<![^ ])(?:missed|skipped|passed (?:on|up)|let go of|didnt (?:take|click)|never took|froze on|hesitated on) (?:[\w#]+ ){0,3}?(?:longs?|shorts?|trades?|setups?|ones?) (?:(?:at|around|by) )?#t(?![^ ])/
const LONGS_AT = /^ (?:(?:and|so|ok|i|today|this morning) )*(?:(?:took|had|caught|traded|got) )?(?:(?:the|my|both|two|three|#n|good|nice|quick) )*(?:longs|shorts) (?:(?:in total|total|altogether|today|this morning) )*(?:at |around )?#t $/
/** "One long and one short, both green". */
const ONE_BARE = /^ (?:(?:and|then|plus|today|had) )*(?:a|one|two|#n) (?:longs?|shorts?) $/
function inOne(beats: Beat[]): Beat[] {
  const out: Beat[] = []
  for (const beat of beats) {
    const last = out.at(-1)
    if (last?.sentence === beat.sentence && / (?:longs?|shorts?) /.test(beat.s) && MORE_OF_THEM.test(beat.s) && (FIRST_OF_THEM.test(last.s) || (ONE_BARE.test(last.s) && ONE_BARE.test(beat.s) && !signed(last) && !signed(beat)))) out[out.length - 1] = { ...last, t1: beat.t1, s: `${last.s}${beat.s.trimStart()}`, words: [...last.words, ...beat.words] }
    else out.push(beat)
  }
  return out
}
/** "Had a long and a short, missed both". */
const BOTH_GONE = /^ (?:(?:and|but|i|just) )*(?:(?:missed|skipped|passed on|didnt (?:take|click|get in)|never took) (?:both|them|all #n|either)|let (?:both|them) go|took neither|(?:(?:was|got|im) )?(?:froze|hesitated|choked|chickened|(?:too )?(?:scared|nervous|afraid|slow|late)|sat|watched) (?:(?:out|on|of|for|to take|to click) )*(?:both|either)|(?:(?:was|were) )?(?:afk|away|asleep|driving|working|busy|out|(?:in|at|on) (?:a|the|my) \w+|(?:not|wasnt) (?:at|by|near) (?:my|the) \w+) (?:for|during|through) (?:both|either|them)|slept through (?:both|them)|both (?:(?:(?:ran|went|left|worked|dropped|ripped|dumped|flew) )?(?:#n )?without me|missed|skipped|got away|not taken|never (?:got )?filled|no fills?))(?: (?:of them|one))?(?: (?:today|again|lol|smh))*(?: (?:cause|because|bc|since|as|while|when) .*)? $/
/** "Was late on both", "scared on both of them". */
const SLOW_ON_BOTH = /^ (?:(?:and|but|i|was|got|just|a|little|bit|kinda|way|so) )*(?:late|slow|scared|nervous|hesitant|hesitated|froze) (?:on|for|with|to) (?:both|either|all #n)(?: of (?:them|those))?(?: (?:tho|though|again|today))*(?: (?:but|and) .*)? $/
const BOTH_TAKEN = /^ (?:(?:and|but|so|i|just) )*(?:took|got|hit|caught|traded|clicked|nailed|was in|held|rode|closed|sat through) (?:both|them both|all #n|all|each)(?: of (?:them|those))?(?: (?:today|again|too|though|right))* $/
/** "Got stopped on both", "lost both". */
/** "Closed both green", "took both for a loss". */
const BOTH_CLOSED = /^ (?:(?:and|but|so|then|i) )*(?:closed|took|had|ended|finished|got out of|cashed|held|rode)(?: out)? (?:both|them both|all #n|all)(?: of (?:them|those))? (?:(?:out|in|at|for|a|the|small|nice|to|till|until|into|my|full) )*(green|red|profit|be|breakeven|tp|target|loss|losses|win|wins|winners|losers)(?: (?:today|again))* $/
const OF_BOTH_KINDS = /(?<![^ ])(?:wins?|winners?|won|green)(?![^ ]).*(?<![^ ])(?:loss|losses|losers?|lost|red)(?![^ ])|(?<![^ ])(?:loss|losses|losers?|lost|red)(?![^ ]).*(?<![^ ])(?:wins?|winners?|won|green)(?![^ ])/
const SO_MANY_EACH = /^ (?:(?:so|and|today|total|overall|went|day) )*(?:(?:#n|one|two|three) (?:wins?|winners?|green|loss(?:es)?|losers?|red) (?:and )?(?:#n|one|two|three) (?:wins?|winners?|green|loss(?:es)?|losers?|red|be|breakeven)|(?:won|lost) (?:#n|one|two|three) (?:and )?(?:won|lost) (?:#n|one|two|three))(?: (?:today|total|overall|on the day))* $/
/** "First two stopped". */
/** "Only took the first one", "hit tp on both": of one of those named, or of all, and not of the one that stands ahead of it. */
const OF_ONE_OF_THEM = /(?<![^ ])(?:the|my|only) (?:first|second|third|fourth|last|other|1st|2nd|3rd) (?:(?:one|two|trade|setup|long|short)(?![^ ])|$)|(?<![^ ])(?:(?:both|either|neither)(?! (?:targets?|tps?|times|contracts?|cons|halves|ways|legs|entries|sides))|all #n|all of them)(?![^ ])/
/** "Both off the 5m gap": where they stood, and not how they went. */
const AT_A_PLACE = /^ (?:and )?(?:both|all)(?: of (?:them|those))? (?:(?:were|came|was) )?(?:off|from|at|in|on|into|with|after) /
/** "One win one loss", "2 wins, 1 loss", "won one lost one", "1w 1l", "one green one red", "1 for 2": how many each way. */
const SO_MANY_WON = /^ (?:(?:and|so|day|today|went|ended|finished|had|got|was|with|up) )*(#n|one|two|three|no|zero) (?:(?:hit|got|was|went|came|out|a|for|the|full|small|ended|up|my) )*(?:wins?|w|winners?|green|won|worked|tps?|targets?|good)(?: (?:trades?|today))?(?: (?:and|but))? (#n|one|two|three|no|zero) (?:(?:hit|got|was|went|came|out|a|for|the|full|small|ended|up|my) )*(?:loss|losses|l|losers?|red|lost|failed|stopped|stops?|sls?|didnt|bad)(?: (?:out|trades?|today|smh|lol))* $/
const SO_MANY_LOST = /^ (?:(?:and|so|day|today|went|ended|finished|had|got|was|with|up) )*(#n|one|two|three|no|zero) (?:(?:hit|got|was|went|came|out|a|for|the|full|small|ended|up|my) )*(?:loss|losses|l|losers?|red|lost|failed|stopped|sls?|bad)(?: (?:trades?|out|today))*(?: (?:and|but))? (#n|one|two|three|no|zero) (?:(?:hit|got|was|went|came|out|a|for|the|full|small|ended|up|my) )*(?:wins?|w|winners?|green|won|worked|tps?|targets?|good)(?: (?:trades?|today|lol))* $/
/** "2w 1l": the way it is written in a hurry. */
const W_AND_L = /^ (?:(?:and|so|day|today|went|record) )*(#n) (?:w )?(#n) l(?: (?:today|smh|lol))* $/
/** "2 for 2", "went 1 for 2", "1 out of 2". */
const OUT_OF_SO_MANY = /^ (?:(?:and|so|day|today|went|was|im|i|hit|won) )*(#n) (?:for|of|out of) (#n)(?: (?:worked|won|green|winners?|wins?|today|on the day|smh|lol))* $/
const WON_SO_MANY = /^ (?:(?:and|so|today|i) )*won (#n|one|two|three)(?: (?:and|but))? lost (#n|one|two|three)(?: (?:today|smh|lol))* $/
const LOST_SO_MANY = /^ (?:(?:and|so|today|i) )*lost (#n|one|two|three)(?: (?:and|but))? won (#n|one|two|three)(?: (?:today|smh|lol))* $/
/** How many won and how many lost, where the clause says just that. */
function eachWay(beat: Beat, next?: Beat): { won: number; lost: number; over: boolean } | null {
  const one = eachWayIn(beat.s, beat.words)
  if (one) return { ...one, over: false }
  const two = next && next.sentence === beat.sentence && beat.words.length <= 5 && next.words.length <= 5 ? eachWayIn(`${beat.s.trimEnd()}${next.s}`, [...beat.words, ...next.words]) : null
  return two && { ...two, over: true }
}
function eachWayIn(told: string, words: Beat['words']): { won: number; lost: number } | null {
  // ("One got stopped and the other hit tp", "one of them worked".)
  const s = told.replace(/ (?:the )?other(?: one)? /, ' one ').replace(/ one of (?:them|those) /, ' one ')
  const [ahead, back] = [SO_MANY_WON.exec(s) ?? WON_SO_MANY.exec(s), SO_MANY_LOST.exec(s) ?? LOST_SO_MANY.exec(s)]
  const found = ahead ?? back ?? W_AND_L.exec(s) ?? OUT_OF_SO_MANY.exec(s)
  if (!found) return null
  const figures = words.filter((one) => one.said?.kind === 'n').map((one) => one.said!.value)
  const [first, second] = [found[1]!, found[2]!].map((word) => (word === '#n' ? figures.shift() ?? 0 : { one: 1, two: 2, three: 3 }[word] ?? 0))
  if (back && !ahead) return { won: second!, lost: first! }
  return { won: first!, lost: ahead || W_AND_L.test(s) ? second! : second! - first! }
}
const FEW_WENT = /^ (?:(?:and|but|the|my) )*(first|last) (?:#n|two|three|couple) (?:(?:were|was|got|are|both|all|ended|came out|went|for|a|small|full|nice|quick) )*(\w+)(?: (?:out|me|off|today))* $/
/** What goes on about those named before it: "both good". */
const OF_THOSE = /^ (?:(?:and|but|so|the) )*(?:both|all|first|second|third|last|other|1st|2nd|3rd) /
/** "Hit tp", "went to target": the way a trade ends, of one that somebody was in. */
const TO_TARGET = '(?:hit|made|reached|ran|went|got)(?: (?:to|it|my|the|full|first|its|all|way|straight|right|clean))* (?:tp|tp1|tp2|targets?)|made (?:it|that|them|everything|the loss) (?:all )?back'
const TO_STOP = '(?:hit|ran|went|took)(?: (?:to|into|my|the|its|their|straight|right|full))* (?:sl|stops?|stop loss)'
/** "Lost both", "stopped on both", "hit target on both". */
const ON_BOTH = new RegExp(`^ (?:(?:and|but|so|then|i|got|was|a|both) )*(lost|won|stopped|be|breakeven|scratched|smoked|cooked|tp|tpd|green|red|winners?|losers?|${TO_TARGET}|${TO_STOP}) (?:(?:out|on|of|with|from) )*(?:both|them both|all|all #n)(?: (?:of (?:them|those)|today|again))* $`)
/** "First one won, second one lost", "the long won, the short lost", "first hit tp", after them. */
const WHICH_WENT = new RegExp(`^ (?:(?:and|but|the|my) )*(?:(first|second|third|last|other|1st|2nd|3rd)(?: (?:one|trade))?|(long|short)(?: (?:one|trade))?) (?:(?:was|got|a|the|only|small|quick|came out|ended) )*(${TO_TARGET}|${TO_STOP}|\\w+)(?: (?:out|me|today|trade))* $`)
/** "Stopped on the first, tp on the second", "made 10 on the long, lost 5 on the short". */
const WENT_ON_WHICH = new RegExp(`^ (?:(?:and|but|then|i|got|was|a|small|quick) )*(${TO_TARGET}|${TO_STOP}|\\w+)(?: (?:out|me))?(?: (?:(?:about|like|only|a quick) )?#n(?: (?:points?|pts?|ticks?|handles?|r))?)?(?: (?:on|off|with|from))? (?:the |my )?(?:(first|second|third|last|other|1st|2nd|3rd)(?: (?:one|trade))?|(long|short)(?: (?:one|trade))?)(?: (?:today|trade))* $`)
/** "First one +10", "the short -5". */
const MADE_ON_WHICH = /^ (?:(?:and|but|then|i|got|made) )*#n(?: (?:points?|pts?|ticks?|handles?|r))? (?:on|off|with|from) (?:the |my )?(?:(first|second|third|last|other|1st|2nd|3rd)(?: (?:one|trade))?|(long|short)(?: (?:one|trade))?) $/
const WENT = '(won|lost|stopped|tp|tpd|paid|worked|failed|scratched|green|red|be)(?: out)?'
const WHICH = '(?:the |my )?(?:(first|second|third|last|other|1st|2nd|3rd)(?: one)?|(long|short)(?: one)?)'
/** "Won the long lost the short", and the other way about: "first won second lost". */
const WON_ONE_LOST_ONE = new RegExp(`^ (?:(?:and|but|so|i) )*${WENT} (?:on )?${WHICH} (?:(?:and|but|then) )*${WENT} (?:on )?${WHICH} $`)
const ONE_WON_ONE_LOST = new RegExp(`^ (?:(?:and|but|so) )*${WHICH} ${WENT} (?:(?:and|but|then) )*${WHICH} ${WENT} $`)
const WHICH_MADE = /^ (?:(?:and|but|the|my) )*(?:(first|second|third|last|other|1st|2nd|3rd)(?: (?:one|trade))?|(long|short)(?: (?:one|trade))?) (?:(?:was|for|made|lost) )?#n(?: (?:points?|pts?|ticks?|handles?|r))? $/
/** A side and a time and nothing more. */
const BARE_ONE = /^ (?:and |then )?(?:#t (?:long|short)|(?:long|short) (?:at )?#t) $/
const NTH = '(first|second|third|fourth|last|other|1st|2nd|3rd|4th)(?: (?:one|(long|short)|trade|setup))?'
const LET_IT = '(?:(?:(?:was|got|were) )?(?:(?:too|so|way too|a bit|a little) )?(?:late|slow|scared|nervous|afraid) (?:on|for|to|of)|missed|skipped|passed (?:on|up)|sat out|didnt (?:take|click|get|fill)|never (?:took|filled|got filled|clicked)|wasnt filled|let go(?: of)?|froze on|hesitated on|chickened out (?:of|on)|got away)'
const TOOK_THE = '(?:took|got|caught|hit|nailed|traded|clicked|entered|was in|held|let(?= (?:the |my )?(?:\\w+ ){1,2}run))'
/** "Missed the first two". */
const FIRST_FEW = new RegExp(`^ (?:(?:and|but|then|so|i|just) )*(?:${LET_IT}|${TOOK_THE}) (?:the |my )?(first|last) (?:#n|couple|few)(?: of them)? $`)
/** What may stand behind a bare "the first", for it to be the first of those trades and no "first target", "second leg", "last part". */
const NO_PART = '(?:$|(?:cause|because|bc|since|and|but|then|also|again|though|tho|for|at|by|on purpose|on the|today|this morning|out|run|ride|it|as|off|with|when|while|was|due|lol|smh|afk|small|entirely|completely|totally|#[tp]|#n(?= $)|too(?! (?:early|soon))) )'
/** "Missed the first", "second one didnt fill", "third one i got", "took the long for 10", "missed the first one entirely". */
const BY_PLACE = new RegExp(`^ (?:(?:and|but|then|so|i|just|only|also) )*(?:(?:${LET_IT}|${TOOK_THE}) (?:the |my )?(?:${NTH}|(long|short))|(?:the |my )?(?:${NTH}|(long|short)) (?:(?:i|just|also|was) )*(?:${LET_IT}|${TOOK_THE}))(?= (?:(?<= (?:one|long|short|trade|setup) )(?!(?:way |far |much )?(?:too )?(?:early|soon) |(?:side|idea|bias|term|sellers|entry|target) )|${NO_PART}))`)
const GONE_BY_PLACE = new RegExp(`(?<![^ ])${LET_IT}(?![^ ])`)
/** "Sat out both", "both without me": as outright as "missed both". */
const BUT_GONE = / (?:sat out|without me|not in|wasnt in|no fill|chickened out|let) /
/** "Missed the last one", "passed on the long at lunch": no one of those told before it with what they made. */
const AT_A_LEVEL = / (?:long|short|one|trade|setup) (?:at|off|from|into|under|above|below) (?:(?:the|a|my) )?(?:(?:session|morning|london|asia|overnight|5m|15m|1h) )?(vwap|low|high|pd[hl]|on[hl]|[hl]od|pw[hl]|i?fvg|gap|ob|breaker|block|support|resistance|poc|vah|val|eq[hl]|#p)/
const ONE_MORE_GONE = / (?:the|my) last (?:one|long|short|trade|setup) | (?:at|after|before|around|into|over|during) (?:the )?(?:lunch|noon|open|close|news|that|cpi|fomc|power hour) | (?:later|afterwards|this afternoon|in the afternoon) /
const PLACES: Readonly<Record<string, number>> = { first: 0, '1st': 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, last: -1 }
const whyIn = (words: string): 'fear' | 'froze' | 'choice' | null => (FEARED.test(words) || SCARED.test(words) ? 'fear' : FROZE.test(words) ? 'froze' : LEFT_IT.test(words) ? 'choice' : null)
/** Which of those just told a clause is about; none where that is not clear. */
function pickedOf(s: string, those: readonly Open[], beat: Beat): Open[] {
  const few = FIRST_FEW.exec(s)
  if (few) {
    const count = beat.words.find((one) => one.said?.kind === 'n')?.said?.value ?? 2
    return count >= those.length ? [] : few[1] === 'first' ? those.slice(0, count) : those.slice(-count)
  }
  const found = BY_PLACE.exec(s)
  if (!found) return []
  const [nth, ofSide, side] = found[1] !== undefined || found[3] !== undefined ? found.slice(1, 4) : found.slice(4, 7)
  if (side) {
    const same = those.filter((one) => one.side === side)
    return same.length === 1 ? same : []
  }
  // ("The last long" is the last of the longs.)
  const from = ofSide ? those.filter((one) => one.side === ofSide) : those
  const one = nth === 'other' ? (those.length === 2 ? those[1] : undefined) : from.at(PLACES[nth!]!)
  return one ? [one] : []
}
/** "Took one trade today", with how it went told after it: one, on a side he does not say. */
const ONE_TRADE = /^ (?:(?:so|ok|and|but|today|this morning|i|only|just|had|well) )*(?:took|had|did|traded) (?:(?:just|only) )?(?:one|#n|a single) (?:(?:quick|small|little|good|bad|clean|single) )?trade(?: (?:today|this morning|for the day|all day|and done))* $/

/** "Both lost", "all green", "all of them stopped": how every one of them went. */
const ALL_WENT = new RegExp(`^ (?:(?:and|they|so|but) )*(?:both|all|each|every one)(?: (?:of (?:them|em|those|which)|#n|two|three|one|trades))* (?:(?:were|was|got|are|ended|came out|went|closed|finished|at|in|the|for|a|small|full|nice|quick) )*(${TO_TARGET}|${TO_STOP}|\\w+)(?: (?:out|me|off|today|trades?|this morning|nicely|great|money|too|target|tp|for #n))* $`)
const ALL_LOST = /^(?:lost|loss|losses|losers?|red|stopped|smoked|cooked|failed|chopped)$/
const ALL_WON = /^(?:won|win|wins|winners?|green|paid|worked|profit|profitable|tp|tpd|target)$/
const ALL_EVEN = /^(?:be|breakeven|even|scratch|scratched|scratches)$/
const howOf = (word: string): Told['outcome'] => (ALL_LOST.test(word) || HIT_STOP.test(word) ? 'loss' : ALL_WON.test(word) || HIT_TARGET.test(word) ? 'win' : ALL_EVEN.test(word) ? 'breakeven' : null)
const HIT_TARGET = / (?:tp\d?|targets?|back)$/
const HIT_STOP = / (?:sl|stops?|stop loss)$/
/** "Made 10 on the long": with a number behind it. */
const MADE = /^(?:made|got|banked|caught|took|grabbed|nailed)$/
/** Said of trades alone: a setup that nobody took can have "worked" or "failed" as well. */
const OF_A_TRADE = /^(?:lost|loss|losses|losers?|red|stopped|smoked|cooked|won|win|wins|winners?|green|profit|profitable|be|breakeven|scratch|scratched|scratches|tp|tpd)$/
/** In so many words, and not by standing in a log: "took the short at 10:20". */
const SAID_TAKEN = /(?<![^ ])(?:took|take|taken|grabbed|caught|entered|shorted|longed|bought|sold|filled|traded|clicked)(?![^ ])/
/** "All stopped but the last". */
const BUT_ONE = /^ (?:but|except)(?: for)?(?: the)? (first|second|third|last|1st|2nd|3rd)(?: one)? $/

/** "Missed a trade at 9:40", "skipped one today": no side and no level, and one setup let go all the same, by its time or its day. */
const WHEN = '(?:(?:at |around |about |by |like )*#t|(?:earlier |early )?(?:today|this morning))'
const ONE_LET_GO = new RegExp(`^ (?:(?:and|but|so|ok|then|also|later|later on|after that|damn|shit|ugh|yeah|well|i|ive|again|${WHEN}) )*(?:missed|skipped|passed on|passed up)(?: out)?(?: on)? (?:(?:a|an|one|#n|another|one more|my|the only|the first|the second) )(?:(?:good|clean|nice|real|great|perfect|easy|beautiful|big|huge|solid|decent|whole|really) )*(?:trade|setup|entry|play|one)(?: ${WHEN})*(?: (?:again|too|also|earlier|froze|hesitated))* $`)
const ANOTHER_LET_GO = new RegExp(`^ (?:(?:and|but|so|then|also|later|later on|after that|i|${WHEN}) )*(?:missed|skipped|passed on|passed up) (?:one|another|#n)(?: ${WHEN})*(?: (?:again|too|also|earlier))* $`)
/** "Skipped the one at 9:40", "missed the 9:40 one". */
const THAT_ONE_LET_GO = /^ (?:(?:and|but|so|then|also|i|just) )*(?:missed|skipped|passed on|passed up|didnt take|never took) (?:the|that) (?:#t (?:one|setup|trade|entry)|(?:one|setup|trade|entry) (?:at |around |from )?#t)(?: (?:again|too|also|though|today|this morning))* $/
/** "Missed the 5m gap at 10:05", "skipped the retest at 9:40": what it was and when, and no side. */
const SETUP_LET_GO = /^ (?:(?:and|but|so|then|also|i|just) )*(?:missed|skipped|passed on|passed up|didnt take|never took|let) (?:the|that|this|a|my|another) (?=(?:[\w#]+ )*#t )(?:[\w#]+ ){0,4}?(?:gap|fvg|ifvg|retest|sweep|raid|breaker|block|ob|reversal|bounce|rejection|reclaim|unicorn|judas|turtle soup|ote|mss|cisd|model)(?: (?:at |around |from )?#t)?(?: (?:go|again|too|also|though|today|this morning))* $/
/** "Shouldve taken the next one at 10:05": one he was not in, whatever he told right before it. */
const WISHED_FOR = /^ (?:(?:and|but|so|then|also|i|just|def|definitely|really|honestly) )*(?:(?:should|could)(?:ve| have)|wish i(?:d| had| wouldve| would have| have)?) (?:(?:just|really|def|have) )*(?:taken|took|clicked) (?:the|that) (?:(?:next|second|third|fourth|fifth|last|first|other) )?(?:one|setup|trade|entry) (?:at |around |from )?#t(?: (?:instead|too|also|though|today|this morning))* $/
/** What holds without anybody being in it: "pdl held", "didnt trust the high to hold", "buyers held it", "thought it would hold". */
const HOLDS_ITSELF = '(?:it|price|that|which|they|he|she|levels?|lows?|highs?|opens?|close|gaps?|fvg|ifvg|blocks?|ob|breaker|zone|line|trend\\w*|structure|support|resistance|vwap|poc|vah|val|ote|market|buyers|sellers|bulls|bears|thing|bid|bids|offers|pd[hl]|pw[hl]|on[hl]|[hl]od|eq[hl]|es|nq|mes|mnq|would|will|to|#\\w)'
/** In it all the same: "scared but held it", "hesitated so got a worse entry", "scared, shouldve held it". Their own doing, and no level's: "too scared, pdl held". */
const HELD_ON = new RegExp(`(?:^ |(?<![^ ])(?:and|but|then|so|though|i) )(?:(?!${HOLDS_ITSELF} )\\w+ ){0,5}?(?:(?:held|hold|holding)(?: (?:on|it|through|on to it|onto it|in|the trade|the whole \\w+|long|long enough|longer|to target|all the way|for more))* $|(?:stayed|stuck) (?:in|with it|to it|through it|in it) $|sat (?:through it|in it|with it) $|rode it(?: out)?(?![^ ])|trusted it(?![^ ])|let it (?:work|play out|run) $|managed it(?![^ ]))|(?:^ |(?<![^ ])(?:and|but|then|so|though|i) )(?:(?!(?:never|didnt|not|wouldve|would|couldve|almost|nearly|before) )\\w+ ){0,4}?got (?:(?:in|filled) )?(?:(?:at|with|for) )?(?:a |an )?(?:much |way |really )?(?:worse|late|later|bad|shitty|terrible|horrible|awful) (?:entry|fill|price)(?![^ ])`)
/** Slow at the button, and then how it ended: "hesitated a bit on entry / +9". */
const ON_ENTRY = /(?<![^ ])(?:hesitat\w+|slow|late|nervous|scared|shaky|froze) (?:\w+ ){0,2}?(?:on|at) (?:(?:the|my) )?(?:entry|fill|button)(?![^ ])/
/** Said of one that it was no good to take: so it was taken. */
const REGRETS = /(?<![^ ])(?:shouldnt have|should have never|should not have|regret|wish i hadnt|wish i never|never should have) (?:taken|taking|took|bought|buying|sold|selling|shorted|shorting|longed|longing)(?= )/
/** "Pdh sweep short at 8:45", "then the 5m gap long at 10:10": what it was, its side and its time, and nothing he did or thinks. */
const NAMED_ONE = /^(?!.* (?:i|im|ive|id|is|are|was|were|be|going|gonna|think|thought|took|got|get|if|will|would|might|could|should|tomorrow|yesterday|watch|watching|want|wanted|for|until|till) ) (?:[\w#]+ ){0,6}?(?:long|short) (?:(?:off|from|on|into|of|after|in) (?:[\w#]+ ){1,5}?)?(?:at |around )?#t $/
/** He writes of the session: a time of the night is of something else. */
const inSession = (minute: number): boolean => minute >= 7 * 60 && minute < 15 * 60
const whenOnly = (beat: Beat, next?: Beat): boolean => {
  if (THAT_ONE_LET_GO.test(beat.s) || SETUP_LET_GO.test(beat.s)) return inSession(timeIn(beat) ?? 0)
  if (!/ (?:missed|skipped|passed) /.test(beat.s) || !ONE_LET_GO.test(beat.s) && !ANOTHER_LET_GO.test(beat.s)) return false
  // "Missed one today, my pills".
  if (next?.sentence === beat.sentence && /^ (?:my|a|the|some) /.test(next.s) && sideWord(next.s) === null && !/ (?:setup|trade|entry|sweep|fvg|gap|block) /.test(next.s)) return false
  const many = beat.words.find((word) => word.said?.kind === 'n')?.said?.value ?? 1
  const time = timeIn(beat) ?? beat.stamp
  return many === 1 && (time === null ? / (?:today|this morning) /.test(beat.s) : inSession(time))
}

/** "Same setup as always", "same thing. froze", "another one. froze", straight after one he let go: that one, and not one more. */
const THAT_SAME = /^ (?:(?:and|but|so|it was|was|its|thats|that was|the|exact|exactly|very|yeah|nah|with|again|of course|always) )*(?:same (?:(?:old|exact|damn|dumb|stupid|freaking) )*(?:thing|setup|pattern|idea|spot|trade|one|story|level|play|move|entry|reason)|another one)(?= )/
const ONE_MORE_CAME = /(?<![^ ])(?:later|came|comes|showed|shows|set up|sets up|setting up|next|then|second|third|after|formed|printed|gave|there|another (?:time|chance)|(?:in|by) the|side|minutes|mins|hour)(?![^ ])/

interface Open extends Told {
  /** How his side is known: 3 a word for it, 2 the way it went, 1 the level that was swept. */
  sure: number
  /** How well the clause that gave its time speaks of it. */
  timed: number
  there: number
  /** Said outright 2, half said 1. */
  let: number
  dithers: number
  /** Every distance he tells of it, with the words around it: which way each went is known once its side is. */
  moves: Move[]
  ran: boolean
  /** Picked out of those just told by its place or its side: "missed the first, took the second". */
  placed?: boolean
  /** Closed by no more than what it made: "9:05 long, +40 ticks". */
  tallied?: boolean
  /** The clause that says how it ended. */
  endedIn?: Beat
  /** Stopped at a price, and what that came to is not said yet. */
  atStop?: boolean
  /** The stop was moved to where it was taken. */
  stopAtBe?: boolean
  closed: boolean
  para: number
  last: number
  /** What he bought or sold, in his words: "the open", "the first dip". */
  of: string
}

/** `written`: when each stretch was, where that is known. */
export function readAccount(text: string, toks: readonly Tok[], norm: readonly string[], written: ReadonlyArray<{ from: number; to: number; minute: number }> = []): Account {
  const beats = putRight(inOne(answered(beatsOf(text, toks, norm)).map(plainly))).map(bySetup)
  const scopes = scopesOf(beats, toks)
  const told: Open[] = []
  /** The clauses that say it outright: "too scared", "chickened out", "froze". */
  const offs = new Set<number>()
  let now: Open | null = null
  /** What somebody else took, in case he goes on to say that he did not. */
  let theirs: { side: Direction; at: number; beat: number; sentence: number } | null = null
  /** The one somebody else spoke of, in case he took it: "he called the long at 9:40 and i took it". */
  let offered: { side: Direction; at: number | null; sentence: number } | null = null
  /** What he is about to tell one by one, by how he began: "took two today", "missed two". */
  let lists: 'took' | 'gone' | null = null
  let listSide: Direction | null = null
  /** The side he spoke of on another day or in a plan: "yesterday i missed the long. today i took it". */
  let spoke: Direction | null = null
  /** The time he says just before he says what was there: "it's 8:55 and it takes the low". */
  let said: { value: number; at: number} | null = null
  /** Where he says that he is off, or busy, before there is anything to miss. */
  let off = -9
  /** He has said that he took none today, and why where he says it with that. */
  let none = false
  /** The last clause of a run of times: "longs at 9:05, 9:40 and 10:15". */
  let run = -2
  /** The last clause that says how many he let go, or something of them all. */
  let ofCount = -2
  let letRun = false
  let noneWhy: 'fear' | 'froze' | null = null
  /** How many he says he let go, and how many worked on a day he may have taken none. */
  const counts: Array<HowMany & { at: number }> = []
  const worked: Array<HowMany & { at: number }> = []
  let sat = false
  /** Where such a heading stands. */
  let headed = -9
  /** The sentence such a heading shares with what it heads. */
  let headedIn = -1
  /** The paragraph that list reaches to, by the last of its lines. */
  let listTo = -1
  /** "Took nothing til 9:50": what he names next he took. */
  let until = -9
  /** "Trade 2:" stood there. */
  let numbered = -9
  /** The side of what he keeps missing: "i keep missing these longs ... today was the same". */
  let keeps: Direction | null = null
  /** How many he says before he tells them, all on one side: "two entries on the long today". */
  let counted: { count: number; side: Direction | null; at: number; how: Told['outcome']; both?: boolean } | null = null
  /** Those that have their ending from that count alone. */
  const byCount: Open[] = []
  /** Told under a count of both kinds, "2 losses in a row then a win". */
  const unsaid: Open[] = []
  /** The sentence that says of all it names that they were lost. */
  let lostAll = -1
  /** The line in which he comes back to one he has told: "about that long i missed. sweep of the low again. i just froze". */
  let retold = -1
  const lines = lineOf(beats, toks)
  const theirLists = listsUnder(toks, norm).filter(({ of }) => of === 'theirs')
  const friends = (n: number): boolean => theirLists.some(({ t0, t1 }) => beats[n]!.t0 >= t0 && beats[n]!.t0 < t1)
  const writtenAt = (i: number): number | null => written.find((one) => toks[beats[i]!.t0]!.from >= one.from && toks[beats[i]!.t0]!.from < one.to)?.minute ?? null
  const fresh = (took: boolean, i: number): Open => ({ took, side: null, minute: null, price: null, after: null, outcome: null, beats: [], says: [], cue: i, sided: false, ended: false, plain: false, sure: 0, timed: 0, there: 0, let: 0, dithers: 0, moves: [], ran: false, closed: false, log: false, para: beats[i]!.para, last: i, of: '' })
  /** Does the line that begins with clause i go on to a side, and to what that made, with nothing let go in it? */
  const tellsOne = (i: number): boolean => {
    let sided = false
    for (let n = i; n < beats.length && beats[n]!.sentence === beats[i]!.sentence; n++) {
      const s = beats[n]!.s
      if (scopes[n] !== 'his' || GONE.test(s) || SURELY.test(s) || WATCHED.test(s) || COND.test(s)) return false
      sided ||= /^ (?:(?:a|the|my|and|then|took|went) )*(?:long|short)(?: (?:at|off|from) .*)? $/.test(s)
      if (sided && signed(beats[n]!)) return true
    }
    return false
  }
  const isLetGo = (one: Open): boolean => !one.took && one.there > 0 && (one.let >= 2 || (one.let === 1 && (one.ran || one.dithers > 0)) || (one.dithers > 0 && one.ran))
  /** Named by a side and a time and nothing more: "9:27 long, 10:36 short, 11:02 long. missed the first two, took the last one". */
  const loose: Open[] = []
  const done = (): void => {
    if (now && !now.took && isLetGo(now) && !told.includes(now)) told.push(now)
    if (now && !now.took && now.let === 0 && now.dithers === 0 && now.sure === 3 && now.minute !== null && !told.includes(now)) loose.push(now)
    now = null
  }
  /** ("9:42 long +12, 10:05 short -5. missed the long after": the time at the head of the line is that of the one told there.) */
  const oneLater = (one: Open, beat: Beat, i: number): boolean => {
    const here = told.filter((other) => other !== one && other.took && other.cue < i && lines[other.cue] === lines[i])
    return here.some((other) => other.minute === beat.stamp) && (here.some((other) => other.minute !== null && other.minute !== beat.stamp) || / (?:after|afterwards|later|next|another|other|second|last) /.test(beat.s))
  }
  /** What a clause says of the one it is about. */
  const add = (one: Open, i: number, { side = true } = {}): void => {
    const beat = beats[i]!
    const s = beat.s
    if (!one.beats.includes(i)) one.beats.push(i)
    if (!one.says.includes(i) && (beat.words.some((word) => word.said && word.said.unit !== 'other') || THERE.test(s) || GONE.test(s) || LEFT.test(s) || DITHERS.test(s))) one.says.push(i)
    one.last = i
    if (!side && one.took && one.side === null) one.side = sideWord(s)
    if (side) {
      // "... because i was just long", "after the long": the one before it.
      const word = /(?<![^ ])(?:because|after|from|since|cause) (?:\w+ ){0,4}?(?:long|short)(?![^ ])/.test(s) && one.sure === 3 ? null : sideWord(s)
      if (word && one.sure < 3) [one.side, one.sure] = [word, 3]
      else if (!word && !one.took && one.sure < 3) {
        const reason = /(?<![^ ])(?:thought|figured|because|hoping|hoped|wanted|expected|assumed|first|before|middle|still open)(?![^ ])/.test(s)
        const own = hisOwn(beat)
        const [up, down] = [!reason && !own && UP.test(s) && !/(?<![^ ])(?:set|setting|sets|came|come|comes|look|looked|looks|looking|pick|picked|sit|stood|stand|right|wake|woke|showed|get|got|filled|blew|gave|give|up there|up here|messed|fucked|screwed|froze|locked) up/.test(s), !reason && !own && DOWN.test(s) && !/(?<![^ ])(?:sat|sit|write|wrote|written|sitting|sized?|lie|lay|came|comes|come|broke|calm|calmed|write|slow|coming|upside) down/.test(s)]
        const [low, high] = [LOW_SWEPT.test(s), HIGH_SWEPT.test(s)]
        const run = beat.words.some((word) => word.said?.kind === 'n' && word.said.value >= 5 && word.said.unit !== 'other')
        if (up !== down && (one.let > 0 || one.dithers > 0 || run) && !(low || high)) { if (one.sure < 2 || run) [one.side, one.sure] = [up ? 'long' : 'short', 2] }
        else if (low !== high && one.sure < 1) [one.side, one.sure] = [low ? 'long' : 'short', 1]
        else if (low === high && one.sure < 1 && /(?<![^ ])(?:the (?:\w+ )?(?:drop|dump|selloff|fall|flush|slide|rejection)|(?:gap|move|shift|displacement|break) to the downside)(?![^ ])/.test(s)) [one.side, one.sure] = ['short', 1]
        else if (low === high && one.sure < 1 && /(?<![^ ])(?:the (?:\w+ )?(?:rip|rally|bounce|squeeze|pump|climb|reclaim)|(?:gap|move|shift|displacement|break) to the upside)(?![^ ])/.test(s)) [one.side, one.sure] = ['long', 1]
        // A limit it never reached: it turned above a bid, below an offer.
        else if (/(?<![^ ])ticks? (?:above|over)(?![^ ])/.test(s) && one.sure < 1) [one.side, one.sure] = ['long', 1]
        else if (/(?<![^ ])ticks? (?:below|under)(?![^ ])/.test(s) && one.sure < 1) [one.side, one.sure] = ['short', 1]
        else if (low === high && one.sure === 0) {
          const [lowest, highest] = [/(?<![^ ])(?:lows?|pdl|onl|pwl|lod|discount)(?![^ ])/.test(s), /(?<![^ ])(?:highs?|pdh|onh|pwh|hod|premium)(?![^ ])/.test(s)]
          if (lowest !== highest) [one.side, one.sure] = [lowest ? 'long' : 'short', 0.4]
        }
      }
    }
    // Where price was, and where it is now.
    const prices = beat.words.filter((word) => word.said?.kind === 'p')
    prices.forEach((word) => {
      const at = beat.words.indexOf(word)
      const before = ` ${beat.words.slice(0, at).map((other) => other.w).join(' ')} `
      const after = ` ${beat.words.slice(at + 1).map((other) => other.w).join(' ')} `
      const value = word.said!.value
      if (/ (?:high of|low of|lows? (?:was|were)|highs? (?:was|were)|of the day|now|its|currently|topped|bottomed|reached|made|went|all the way|ran|dropped|up|down|was at|is at|target|tp|stop|sl|stopped|trailed|trailing|dragged|locked|out|half|covered|by|moved it) (?:(?:at|to|the|all|of|around|just|like|only|in|a) )*$/.test(before) || /^ (?:now|by|already|high|low|btw) /.test(after) || (one.price !== null && / (?:to|into) (?:the )?$/.test(before))) {
        // "5110 to 5079", "5036 now": which way it went from it says the side.
        if (one.price !== null && one.sure < 3 && Math.abs(value - one.price) >= 300) [one.side, one.sure] = [value > one.price ? 'long' : 'short', 2]
        return
      }
      if (one.took && one.closed) return
      // ("9:37 long / 9:50 at 6912": where price was by then.)
      if (one.took && one.minute !== null && beat.opens && beat.stamp !== null && beat.stamp !== one.minute && sideWord(s) === null) return
      if (one.price === null || / level (?:was|is) $/.test(before)) one.price = value
      else if (one.sure < 3 && Math.abs(value - one.price) >= 1000 && !one.took) [one.side, one.sure] = [value > one.price ? 'long' : 'short', 2]
    })
    // Its time: the one said where price came to it, before the one said of him.
    for (const word of beat.words) if (word.said?.kind === 't') {
      const at = beat.words.indexOf(word)
      const before = ` ${beat.words.slice(0, at).map((other) => other.w).join(' ')} `
      if (word === beat.words[0] && beat.stamp === word.said.value && at === 0 && beat.opens) continue
      // ("Sweep of the 9:30 low", "10am open at 10:12": that is the name of a level.)
      const levelsName = /^ (?:am |pm |et |est |ct )?(?:low|high|lows|highs|candle|open|close|range|levels?)(?![^ ])/.exec(` ${beat.words.slice(at + 1).map((other) => other.w).join(' ')} `)
      if (levelsName && (/low|high|candle/.test(levelsName[0]) || beat.words.some((other) => other !== word && other.said?.kind === 't'))) continue
      if (one.minute !== null && !one.took && (one.let > 0 || one.dithers > 0) && LEFT.test(s) && !HIM_AT.test(s)) continue
      if (/ (?:closed|shut|turned off|logged off|logged out|quit|left) (?:down )?(?:of )?(?:the |my )?(?:platform|laptop|computer|app|charts?|screens?|desk|pc|house|office|tradovate|tradingview) /.test(s)) continue
      // ("Setup at 9:53, long 6909 / target 6925, got it 10:14": when it came there, and not when it was taken.)
      if (one.minute !== null && one.took && /^ (?:(?:and|then|it|price) )*(?:got|hit|tagged|reached|made) (?:it|that|there|target|tp|my target|the target) (?:at |around |by )?#t $/.test(s) && / (?:targets?|tp1?) /.test(` ${beats[i - 1]?.s ?? ''} ${s}`)) continue
      // ("Never filled me. price came back at 10:05 and i got in": that is when the next one was taken.)
      if (!one.took && one.let > 0 && !sideWord(s) && beat.sentence !== beats[one.cue]!.sentence && beats[i + 1]?.sentence === beat.sentence && scopes[i + 1] === 'his' && GOT_IN.test(beats[i + 1]!.s)) continue
      if (/ (?:news|cpi|fomc|nfp|ppi|speech|powell|meeting|class|alarm|until|till|til|bed|woke|(?:woke|got|get) up at|sleep|slept) (?:\w+ ){0,2}$/.test(before) || / (?:since|by|before|after) (?:the |about |around )?$/.test(before) || (/ (?:news|cpi|fomc|nfp|ppi) /.test(s) && !THERE_AT.test(s))) continue
      const beside = one.took || !/(?<![^ ])(?:longs?|shorts?) (?:(?:was|is|came|set up|setup|there|right|again|entry|trade|side) )?(?:(?:at|around|about|like) )*$/.test(before) && !/^ (?:am |pm )?(?:(?:a|the|nice|clean|pretty|perfect|second|other|another) )?(?:[\w]+ ){0,2}?(?:longs?|shorts?)(?![^ ])/.test(` ${beat.words.slice(at + 1).map((other) => other.w).join(' ')} `) ? 0 : 1
      const rank = HIM_AT.test(s) && !beside ? (beat.stamp !== null ? 0.9 : 2) : beside ? 5 : THERE_AT.test(s) || sideWord(s) ? 4 : 3
      // "Sweep at 8:42, gap at 8:44, tapped at 8:47": where it came back to is where he would have got in.
      if (rank > one.timed || (rank >= 3 && one.timed >= 4 && !one.took && / #t $/.test(s) && s.length < 6 && /(?<![^ ])(?:it|price) (?:came|tapped|got there|did|returned|came back)(?![^ ])/.test(beats[i - 1]?.s ?? '')) || (rank === 4 && one.timed >= 4 && !one.took && /(?<![^ ])(?:tapped|tagged|retest(?:ed)?|back (?:in|into|to)|filled) (?:\w+ ){0,3}?(?:at |around )?#t(?![^ ])/.test(s))) [one.minute, one.timed] = [word.said.value, rank]
    }
    if (beat.stamp !== null && beat.opens && one.timed < 1 && !one.took && HEADED.test(s)) [one.minute, one.timed] = [beat.stamp, 3.5]
    else if (beat.stamp !== null && one.timed < 1 && (one.took || ((THERE.test(s) || GONE.test(s)) && !oneLater(one, beat, i) && (beat.opens || !told.some((other) => other !== one && other.took && other.minute === beat.stamp && other.cue < i && lines[other.cue] === lines[i]))))) [one.minute, one.timed] = [beat.stamp, 1]
    // "8:39 5078 taken, 8:43 thats a short": when he saw it for one.
    else if (beat.stamp !== null && one.timed === 1 && !one.took && one.let === 0 && /^ (?:#t )?(?:(?:and|ok|so|now) )*(?:thats|this is|there is|theres|here is|its) (?:a|the|my) (?:\w+ )?(?:long|short) /.test(s)) one.minute = beat.stamp
    // "Price back in the gap, didnt click": where he would have got in, and not where it first showed.
    else if (beat.stamp !== null && one.timed === 1 && !one.took && one.let === 0 && /(?<![^ ])(?:back (?:in|into|to|at) (?:the|my)|tapped|retest(?:ed)?|tagged (?:the|my))(?![^ ])/.test(s) && beat.stamp !== one.minute) one.minute = beat.stamp
    if (!one.took) {
      const far = ranIn(beat, one.let > 0 && one.after === null, beats[i - 1]?.sentence === beat.sentence ? beats[i - 1]!.s : '')
      if (far !== null) one.moves.push(far)
      if (far !== null && (one.after === null || far.points > one.after)) one.after = far.points
    }
  }
  /** Does he say further on how it ended, before another begins? */
  const outAfter: boolean[] = []
  /** ("10:30 gap short, watched it go. good long at 10:48, hit target": that is how the next one ended.) */
  const nextOne = (beat: Beat): boolean => sideWord(beat.s) !== null && timeIn(beat) !== null && byItsTime(beat.s) && !OUT_AT.test(beat.s)
  /** Do two setups stand ahead of clause n, each with a side and a time of its own? */
  const ofTwo = (n: number): boolean => [n - 1, n - 2].every((k) => beats[k] !== undefined && sideWord(beats[k]!.s) !== null && (timeIn(beats[k]!) ?? (beats[k]!.opens ? beats[k]!.stamp : null)) !== null)
  for (let n = beats.length - 1; n >= 0; n--) {
    const next = beats[n + 1]
    // ("9:37 long, stop 6894 / 10:02 stopped at 6906": every line of a note is a paragraph of its own.)
    const nextLine = next !== undefined && next.para === beats[n]!.para + 1 && next.opens && next.stamp !== null && sideWord(next.s) === null && scopes[n + 1] === 'his'
    outAfter[n] = next !== undefined && (next.para === beats[n]!.para || nextLine) && (scopes[n + 1] !== 'his' ? outAfter[n + 1]! : !LOGGED.test(next.s) && !GOT_IN.test(next.s) && !nextOne(next) && !(OF_ONE_OF_THEM.test(next.s) && ofTwo(n + 1) && /(?<![^ ])(?:both|either|neither|all|only|took|got|caught|missed|skipped)(?![^ ])/.test(next.s) && !AT_A_PLACE.test(next.s)) && (OUT_AT.test(next.s) || OUT_EARLY.test(next.s) || HELD_TO.test(next.s) || outAfter[n + 1]!))
  }
  const outLater = (i: number): boolean => outAfter[i]!
  /** "... and i was done", "... so i sat there": what follows from the words before it. */
  const joined = (beat: Beat): boolean => [beat.t0 - 1, beat.t0].some((k) => /^(?:and|so)$/.test(toks[k]?.w ?? ''))
  /** ("Long at 9:05 +5, was scared so i closed it early": only one who was in it closes it.) */
  const cutShort = (i: number): boolean => {
    for (let n = i; n < beats.length && beats[n]!.sentence === beats[i]!.sentence && (n === i || !LOGGED.test(beats[n]!.s)); n++) if (scopes[n] === 'his' && OUT_EARLY.test(beats[n]!.s)) return true
    return false
  }
  /** ("10:35 long, was scared, half size, -3", "no conviction, cut at +2": in it, with what it made.) */
  const sizedIn = (i: number): boolean => {
    let [size, made] = [false, false]
    for (let n = i; n < beats.length && beats[n]!.sentence === beats[i]!.sentence; n++) {
      const { s } = beats[n]!
      if (scopes[n] !== 'his' || OUTRIGHT.test(s) || (n > i && sideWord(s) !== null && timeIn(beats[n]!) !== null)) break
      size ||= SIZED.test(s) || CUT_FOR.test(s)
      made ||= signed(beats[n]!)
    }
    return size && made
  }
  /** ("Long at 9:42, was scared but held it": only one who was in it holds it.) */
  const heldOn = (i: number): boolean => {
    for (let n = i + 1; n < beats.length && n <= i + 3 && beats[n]!.sentence <= beats[i]!.sentence + 1 && scopes[n] === 'his' && !LOGGED.test(beats[n]!.s); n++) {
      if (HELD_ON.test(beats[n]!.s)) return true
      // ("9:56 long, watched it go. got in long at 10:23, held to target": that is the next one.)
      if (sideWord(beats[n]!.s) !== null && (timeIn(beats[n]!) !== null || GOT_IN.test(beats[n]!.s))) return false
    }
    return false
  }
  /** ("2 trades today, pdl long 9:40 and gap short 10:20": the setups named straight behind it, as many as it says.) */
  const ofTheCount = (i: number): boolean => {
    if (counted === null || counted.how !== null || !/ trades? /.test(beats[counted.at]!.s) || counted.at >= i || beats[i]!.words.filter((one) => one.said?.kind === 't').length > 1 || beats[i]!.para > beats[counted.at]!.para + 1) return false
    let named = 0
    for (let n = counted.at + 1; n < i; n++) {
      const own = sideWord(beats[n]!.s) !== null && (timeIn(beats[n]!) ?? (beats[n]!.opens ? beats[n]!.stamp : null)) !== null
      if (own) named++
      else if (named === 0 || scopes[n] !== 'his' || !beats.slice(counted.at + 1, n).some((other) => other.sentence === beats[n]!.sentence)) return false
    }
    return named < counted.count
  }
  /** ("Gap long 9:42, wrong side, hit my stop", "pdh short 9:42" and under it "still in": what stands behind a setup says that somebody was in it. A bare "14 points" says so of a setup with a name, and leaves it open of a "9:41 long".) */
  const wasIn = (i: number): 'outright' | 'points' | null => {
    if (ofTheCount(i)) return 'outright'
    let [made, inIt] = [false, false]
    for (let n = i + 1; n < beats.length && n <= i + 3 && beats[n]!.sentence <= beats[i]!.sentence + 1 && beats[n]!.para <= beats[i]!.para + 1; n++) {
      const [one, s] = [beats[n]!, beats[n]!.s]
      if (scopes[n] !== 'his' || timeIn(one) !== null || (one.stamp !== null && one.stamp !== beats[i]!.stamp) || OF_ONE_OF_THEM.test(s)) break
      if (OUT_EARLY.test(s) || CUT_IT.test(s)) return 'outright'
      if (sideWord(s) !== null) break
      if (neverIn(s) || (made && GONE.test(s) && !AFTER_IT.test(s))) return null
      if (STOPPED.test(s) || ENDED.test(s) || HELD_ON.test(s) || AFTER_IT.test(s) || STILL_IN.test(s)) return 'outright'
      inIt ||= AS_IN_IT.test(s) || (SO_MANY.test(s) && !COND.test(s))
      made ||= inIt || (one.sentence === beats[i]!.sentence && ONLY_POINTS.test(s))
    }
    return inIt ? 'outright' : made ? 'points' : null
  }
  /** ("10:02 short, small, +4", "9:44 long. good fill. +15": what it made stands behind a remark.) */
  const madeLater = (i: number): boolean => {
    let [underway, stood, level] = [false, false, false]
    for (let n = i + 1; n < beats.length && n <= i + 3 && beats[n]!.para === beats[i]!.para && beats[n]!.sentence <= beats[i]!.sentence + 2 && scopes[n] === 'his'; n++) {
      const [one, s] = [beats[n]!, beats[n]!.s]
      if (/^ (?:(?:for|and|out|made|got|took) )*#n(?: (?:points?|pts?|ticks?|handles?|r))? $/.test(s) && signed(one)) {
        const next = beats[n + 1]
        return !(next && scopes[n + 1] === 'his' && !AFTER_IT.test(next.s) && next.sentence <= one.sentence + 1 && timeIn(next) === null && sideWord(next.s) === null && (GONE.test(next.s) || SURELY.test(next.s) || WATCHED.test(next.s)) && !manages(next.s))
      }
      if (GOT_MINE.test(s)) return true
      if (OF_ONE_OF_THEM.test(s)) return false
      if (NEUTRAL.test(s)) continue
      if (UNDERWAY.test(s)) { underway = true; continue }
      if (STOP_STOOD.test(s)) { [underway, stood] = [true, true]; continue }
      if (LEVEL_HELD.test(s)) { level = true; continue }
      if ((underway && AT_ITS_END.test(s)) || (stood && STOP_CAME.test(s)) || (level && / (?:tp|tpd) /.test(s) && AT_ITS_END.test(s))) return true
      if (timeIn(one) !== null || sideWord(s) !== null || one.words.some((word) => word.said?.kind === 'p') || [GONE, SURELY, FEARED, DITHERS, LEFT, NOTHING, COND, SCARED_OFF, WATCHED].some((not) => not.test(s))) return false
    }
    return false
  }
  /** "Long 6912 at 9:38, stop 6904, target 6930": where it stood, and not the way out. */
  // ("Stop -8 tp +20, hit tp": both are where they were set.)
  const setOnly = (i: number): boolean => / (?:stop|sl|risk) #n /.test(beats[i]!.s) && !/ (?:hit|stopped|tagged|out) /.test(beats[i]!.s) && (/ (?:tp|target|tgt) #n /.test(beats[i]!.s) || (beats[i + 1]?.sentence === beats[i]!.sentence && /^ (?:(?:and|my|the) )*(?:tp|target|tgt) #n $/.test(beats[i + 1]!.s)))
  const planned = (i: number): boolean => setOnly(i) || / stop #p $/.test(beats[i]!.s) && !beats[i]!.s.includes(' #t ') && [i - 1, i + 1].some((n) => beats[n]?.sentence === beats[i]!.sentence && (/^ (?:(?:and|my|the|first|full) )*(?:targets?|tp1?|tgt|t1) (?:\w+ )*#[pn] /.test(beats[n]!.s) || (n < i && LOGGED.test(beats[n]!.s) && (timeIn(beats[n]!) ?? (beats[n]!.opens ? beats[n]!.stamp : null)) !== null) || (n < i && /^ (?:and |then |went |got )*(?:long|short)(?: (?:at |from |off )?(?:the )?#p(?: (?!stopped|out|closed|be |tp )[a-z]+){0,2})? $/.test(beats[n]!.s))))
  /** "Took two. pdh short 9:50 and gap long 10:15, both worked": said of each of them. */
  const bothWent = (i: number): boolean => {
    for (let n = i + 1; n < beats.length && n <= i + 4 && beats[n]!.sentence === beats[i]!.sentence && scopes[n] === 'his'; n++) {
      if (/ (?:both|all) /.test(beats[n]!.s) && ALL_WENT.test(beats[n]!.s)) return !(scopes[n + 1] === 'his' && beats[n + 1]!.sentence <= beats[n]!.sentence + 1 && AWAY.test(beats[n + 1]!.s))
      if (sideWord(beats[n]!.s) === null || timeIn(beats[n]!) === null) return false
    }
    return false
  }
  /** "9:40 long off pdl and 10:20 short off pdh, +8 on the first, -4 on the second": how each of them went. */
  const eachWent = (i: number): boolean => {
    let found = 0
    for (let n = i + 1; n < beats.length && n <= i + 4 && beats[n]!.para <= beats[i]!.para + 1 && scopes[n] === 'his'; n++) {
      const s = beats[n]!.s
      if (signed(beats[n]!) && (WHICH_MADE.test(s) || MADE_ON_WHICH.test(s))) found++
      else if (found > 0 || sideWord(s) === null || timeIn(beats[n]!) === null) break
    }
    return found > 1
  }
  /** "Missed both, was scared": the reason behind it is of both. */
  const sayWhy = (all: readonly Open[], i: number): void => {
    const next = beats[i + 1]
    const why = next?.sentence === beats[i]!.sentence && scopes[i + 1] === 'his' && JUST_WHY.test(next.s) ? whyIn(next.s) : null
    if (why) for (const one of all) one.why = why
  }
  const start = (took: boolean, i: number): Open => {
    done()
    now = fresh(took, i)
    const before = said as { value: number; at: number } | null
    // (The time of one he has told is that one's: "missed the long at 9:31. another short, froze".)
    if (before && before.at < i && !(beats[i]!.opens && HEADED.test(beats[i]!.s)) && !told.some((one) => one !== now && one.minute === before.value && one.beats.includes(before.at)) && (before.at >= i - 2 || (before.at >= i - 4 && beats[before.at]!.sentence === beats[i]!.sentence))) [now.minute, now.timed] = [before.value, 1.5]
    if (!took && off >= i - 4) now.dithers++
    if (took) told.push(now)
    return now
  }

  /** ("+30. i missed it": what stood there as made is how far it went.) */
  const asFarAsMade = (one: Open): void => {
    for (const n of one.beats) {
      const far = ranIn(beats[n]!, true, beats[n - 1]?.sentence === beats[n]!.sentence ? beats[n - 1]!.s : '')
      if (far === null) continue
      one.moves.push(far)
      if (one.after === null || far.points > one.after) one.after = far.points
    }
  }
  /** What clause i says of some of those named before it: that they were taken, or that they were let go. */
  const pick = (picked: readonly Open[], taken: boolean, beat: Beat, i: number): void => {
    const here = now as Open | null
    if (loose.length > 0 && here && !told.includes(here) && !loose.includes(here)) loose.push(here)
    const why = taken || !BOTH_GONE.test(beat.s) ? null : whyIn(beat.s)
    if (why) for (const one of picked) one.why = why
    else if (BOTH_GONE.test(beat.s)) sayWhy(picked, i)
    for (const one of picked) {
      one.placed = true
      if (!told.includes(one)) {
        told.push(one)
        if (taken) [one.took, one.log] = [true, true]
      }
      if (!taken) {
        if (one.took && one.tallied) asFarAsMade(one)
        ;[one.took, one.there, one.let, one.plain, one.closed] = [false, 1, 2, true, false]
      }
      add(one, i, { side: false })
      if (taken) {
        one.plain = true
        closing(one, beat.s, beat, planned(i))
        const made = beat.words.find((word) => word.said?.kind === 'n' && (word.said.plus || word.said.minus))
        if (made) [one.closed, one.outcome, one.alike] = [true, one.outcome ?? (made.said!.minus ? 'loss' : 'win'), true]
      }
      if (!taken && / (?:didnt (?:get )?fill(?:ed)?|never (?:got )?filled|wasnt filled|no fills?) /.test(beat.s)) one.why = 'noFill'
      now = one
    }
  }
  /** Those named last, one straight after the other, each with a side and a time of its own; and the last clause that tells of them together. */
  const NONE: readonly Open[] = []
  let row = NONE
  let rowTo = -9
  /** The second half of "one win, one loss", read with the first. */
  let countedTo = -9
  let lastSo = -9
  const justNamed = (i: number): readonly Open[] => {
    const before = (one: Open | null | undefined): boolean => one?.cue === i - 1
    if (!before(now as Open | null) && !told.slice(-12).some(before) && !loose.some(before)) return NONE
    const found: Open[] = []
    const lately = [...told.slice(-12), ...loose.slice(-12), ...(now ? [now as Open] : [])]
    for (const one of [...new Set(lately)].sort((a, b) => b.cue - a.cue || (b.several?.from ?? 0) - (a.several?.from ?? 0))) {
      const next = found[0]?.cue ?? i
      // ("Took a long at 9:36 and a short at 9:58": both in one clause.)
      const beside = next === one.cue && one.several !== undefined && found[0]?.several !== undefined
      if (one.side === null || one.sure < 2.5 || one.minute === null || (next - one.cue !== 1 && !beside) || beats[next]!.para - beats[one.cue]!.para > 1) break
      found.unshift(one)
    }
    return found
  }
  /** Said outright to have been taken: "took the long at 9:40 and the short at 10:20". */
  const stays = (one: Open): boolean => one.took && beats.some((other, n) => n <= one.cue && scopes[n] === 'his' && other.sentence === beats[one.cue]!.sentence && SAID_TAKEN.test(other.s))
  /**
   * Taken all the same, whatever is said behind it: with an ending of its own ("... stopped / missed the last one by a tick"); with what it
   * made, where the trader was only slow on both ("+12 / +8 / hesitated on both") or speaks of one more ("missed the last one", "passed on
   * the long at lunch"). ("+12 / +8 / missed both" takes them back: so far they ran.)
   */
  const onlySlow = (s: string): boolean => / (?:(?:both|either|all)|on (?:the |my )?(?:first|second|third|last|other|1st|2nd|3rd|long|short)) /.test(s) && !OUTRIGHT.test(s) && !FEARED.test(s) && !BUT_GONE.test(s)
  // ("Missed the long at the lows", where no word at the one taken is of the lows.)
  const atOther = (one: Open, s: string): boolean => {
    const at = AT_A_LEVEL.exec(s)?.[1]
    return at !== undefined && !beats[one.cue]!.s.includes(` ${at}`)
  }
  // ("+12 / -5 / missed the long, was at lunch": with its sign that is what it made, so one more long. "Missed the second one" is of those.)
  const oneMore = (s: string): boolean => {
    const found = BY_PLACE.exec(s)
    return found !== null && !/^(?:first|second|third|fourth|[1-4](?:st|nd|rd|th))$/.test(found[1] ?? found[4] ?? '')
  }
  const endedSo = (one: Open, s: string): boolean => stays(one) || (one.took && one.closed && (!one.tallied || onlySlow(s) || oneMore(s) || ONE_MORE_GONE.test(s) || atOther(one, s)))
  /** "Two trades today, long at 9:42 and short at 10:05. late on both": slow, and in both of them all the same. */
  // ("Took a long at 9:42 and a short at 10:05. hesitated on the second one" too.)
  const slowInAll = (all: readonly Open[], s: string): boolean => all.length > 0 && all.every((one) => one.took && one.several !== undefined) && (SLOW_ON_BOTH.test(s) || ((BOTH_GONE.test(s) || all.length === 1) && onlySlow(s)))
  /** Does clause i tell how all of them went, or how one of them did, or which were taken? */
  const ofThem = (all: readonly Open[], beat: Beat, i: number): boolean => {
    const s = beat.s
    const some = / (?:both|either|neither) /.test(s) ? all.slice(-2) : all
    const letGo = (one: Open): boolean => !one.took && (one.let > 0 || one.dithers > 0)
    const wentSo = (one: Open, how: Told['outcome'], said = how !== null): void => {
      if (!told.includes(one)) told.push(one)
      if (!one.took) [one.took, one.log] = [true, true]
      one.plain = true
      if (said && (one.outcome === null || one.outcome === how)) [one.closed, one.outcome, one.alike] = [true, how, true]
    }
    /** "The first", "the long", among them. */
    const theOne = (nth: string | undefined, side: string | undefined): Open | undefined => {
      const same = all.filter((one) => one.side === side)
      return side ? (same.length === 1 ? same[0] : undefined) : all.at(PLACES[nth!] ?? -1)
    }
    const next = beats[i + 1]
    // ("The second one worked but i wasnt in it": how the setup went, and no trade.)
    const notIn = next !== undefined && !eachWay(beat, next)?.over && next.sentence <= beat.sentence + 1 && scopes[i + 1] === 'his' && sideWord(next.s) === null && timeIn(next) === null && (GONE.test(next.s) || SURELY.test(next.s) || WATCHED.test(next.s) || AWAY.test(next.s)) && !manages(next.s)
    const may = (one: Open, word: string): boolean => !letGo(one) && (OF_A_TRADE.test(word) || ((one.took || HIT_TARGET.test(word) || HIT_STOP.test(word)) && !notIn))
    if (BOTH_TAKEN.test(s)) {
      if (some.some(letGo)) return false
      for (const one of some) wentSo(one, null)
      now = some.at(-1)!
      add(now, i, { side: false })
      return true
    }
    // "9:40 long / 10:20 short / one win one loss": both of them taken, and which was which it does not say. ("2 wins 0 losses" does.)
    const ways = eachWay(beat, beats[i + 1])
    if (ways && all.length > 1 && ways.won + ways.lost === all.length) {
      // ("9:40 long and 10:20 short were there, one worked one didnt": and nobody says that they were taken.)
      if (all.some(letGo) || notIn || / (?:were|was|are) (?:(?:both|all|right|just|also|sitting) )*there /.test(beats[i - 1]!.s)) return false
      const how = ways.lost === 0 ? 'win' : ways.won === 0 ? 'loss' : null
      for (const one of all) {
        wentSo(one, how)
        // (And so nothing that is read out of "one worked one didnt" alone.)
        if (how === null && !one.closed) one.alike = true
      }
      now = all.at(-1)!
      if (how !== null) add(now, i, { side: false })
      return true
    }
    const few = FEW_WENT.exec(s)
    const word = few ? few[2] : ALL_WENT.exec(s)?.[1] ?? ON_BOTH.exec(s)?.[1] ?? BOTH_CLOSED.exec(s)?.[1]
    const how = word === undefined ? null : howOf(word)
    if (how !== null) {
      const count = few ? beat.words.find((one) => one.said?.kind === 'n')?.said?.value ?? (/ three /.test(s) ? 3 : 2) : some.length
      const those = !few ? some : few[1] === 'first' ? all.slice(0, count) : all.slice(-count)
      // ("9:42 long, 10:05 short, both hit target and i was asleep": both of them let go.)
      if (notIn && those.length > 1 && those.every((one) => !one.took && !letGo(one)) && AWAY.test(next!.s)) {
        pick(those, false, beat, i)
        return true
      }
      if (count > all.length || !those.every((one) => (BOTH_CLOSED.test(s) ? !letGo(one) : may(one, word!)))) return false
      const but = next?.sentence === beat.sentence ? BUT_ONE.exec(next.s)?.[1] : undefined
      const not = but === undefined ? undefined : those.at(PLACES[but]!)
      for (const one of those) wentSo(one, one === not ? null : how)
      now = those.at(-1)!
      add(now, i, { side: false })
      return true
    }
    // "Won the long lost the short", "first won second lost", with no comma.
    const twice = WON_ONE_LOST_ONE.exec(s) ?? ONE_WON_ONE_LOST.exec(s)?.map((word, n, all) => (n === 0 ? word : all[[0, 3, 1, 2, 6, 4, 5][n]!]))
    if (twice) {
      const [one, other] = [theOne(twice[2], twice[3]), theOne(twice[5], twice[6])]
      if (!one || !other || one === other || letGo(one) || letGo(other)) return false
      wentSo(one, howOf(twice[1]!))
      wentSo(other, howOf(twice[4]!))
      now = other
      add(other, i, { side: false })
      return true
    }
    const [, nth, side, went] = WHICH_WENT.exec(s) ?? []
    const [, wentSoOn, ofNth, ofSide] = went === undefined ? WENT_ON_WHICH.exec(s) ?? [] : []
    const which = went !== undefined ? { nth, side, word: went } : wentSoOn !== undefined ? { nth: ofNth, side: ofSide, word: wentSoOn } : null
    const so = which ? howOf(which.word) ?? (ofSide ?? ofNth ? (MADE.test(which.word) && / #n /.test(s) ? 'win' : null) : null) : null
    // ("Long hit target, short didnt": and which way that went it does not say.)
    if (which && which.word === 'didnt' && lastSo === i - 1) {
      const one = theOne(which.nth, which.side)
      if (!one || letGo(one)) return false
      wentSo(one, null, true)
      add(one, i, { side: false })
      now = one
      return true
    }
    if (which && so !== null) {
      const one = theOne(which.nth, which.side)
      // ("Long worked, short stopped": what is said of the other one next is of a trade, and so is this.)
      const goesOn = next !== undefined && next.sentence === beat.sentence ? WHICH_WENT.exec(next.s)?.[3] : undefined
      if (!one || !(may(one, which.word) || (!letGo(one) && ((goesOn !== undefined && OF_A_TRADE.test(goesOn)) || MADE.test(which.word))))) return false
      wentSo(one, so)
      add(one, i, { side: false })
      now = one
      return true
    }
    const made = signed(beat) ? WHICH_MADE.exec(s) ?? MADE_ON_WHICH.exec(s) : null
    if (made) {
      const one = theOne(made[1], made[2])
      if (!one || letGo(one)) return false
      wentSo(one, beat.words.some((each) => each.said?.kind === 'n' && each.said.minus) ? 'loss' : 'win')
      add(one, i, { side: false })
      now = one
      return true
    }
    const both = BOTH_GONE.test(s)
    const count = both ? beat.words.find((one) => one.said?.kind === 'n')?.said?.value : undefined
    const picked = both ? some : pickedOf(s, all, beat)
    const gone = both || GONE_BY_PLACE.test(s)
    // ("+12 / +8 / hesitated on the second one": slow, and in it all the same.)
    if (gone && !both && picked.length === 1 && picked[0]!.took && picked[0]!.closed && onlySlow(s) && endedSo(picked[0]!, s)) {
      add(picked[0]!, i, { side: false })
      return true
    }
    if (slowInAll(picked, s)) return true
    if (picked.length === 0 || (count !== undefined && count !== picked.length) || (gone && picked.some((one) => endedSo(one, s)))) return false
    // ("Long at 9:40 and short at 10:20, missed the short": so the other was taken.)
    if (gone && !both) for (const one of all) if (!picked.includes(one) && !letGo(one)) wentSo(one, null)
    pick(picked, !gone, beat, i)
    return true
  }

  beats.forEach((beat, i) => {
    const s = beat.s
    if (scopes[i] !== 'his') {
      spoke = scopes[i] === 'theirs' ? spoke : sideWord(s) ?? spoke
      if (scopes[i] === 'theirs') {
        const side = sideWord(s)
        if (side && /(?<![^ ])(?:took|had|got|caught|called|calls|shorted|longed|bought|sold|nailed|in|calling|hit)(?![^ ])/.test(s)) theirs = { side, at: beat.words.find((word) => word.said?.kind === 't')?.said?.value ?? -1, beat: i, sentence: beat.sentence }
        if (side) offered = { side, at: beat.words.find((word) => word.said?.kind === 't')?.said?.value ?? null, sentence: beat.sentence }
        // "He took it, i didnt. he made 24": how far it went.
        const paid = /(?<![^ ])(?:he|she|they|her|him) (?:made|got|caught|banked|took)(?: \w+)? #n /.test(s) ? beat.words.find((word) => word.said?.kind === 'n')?.said : null
        const mine = now as Open | null
        if (paid && paid.unit !== 'other' && mine && !mine.took && mine.let === 2 && mine.after === null) {
          mine.after = paid.unit === 'ticks' ? paid.value / 4 : paid.value
          mine.moves.push({ points: mine.after, before: ' ', behind: ' ' })
        }
      } else if (scopes[i] === 'talk' && /(?<![^ ])(?:miss|missing|missed)(?![^ ])/.test(s)) keeps = sideWord(s)
      return
    }
    if (/^ (?:so |and |but )?(?:did|should|could|would|do|can|am|was|were) i /.test(s)) return
    // "Still green by 5 points", "overall green day, +10 points": the day's, and no setup's.
    if (/^ (?:(?:and|but|so|im|was|thats|that|leaves|me) )*still (?:green|red|positive|negative|profitable|in the (?:green|red)) (?:[\w]+ ){0,3}#n /.test(s)) return
    if (/^ (?:and )?#n(?: (?:points?|pts?|ticks?|handles?))? $/.test(s) && beats[i - 1]?.sentence === beat.sentence && saysTheDay(beats[i - 1]!.s)) return
    // ("9:42 long / 10:05 short / +4 on the day": of the two together.)
    if (/^ (?:(?:and|but|so|up|made|thats|total) )*#n(?: (?:points?|pts?|ticks?|handles?|r))? (?:on|for|in) the (?:day|session|morning|week) $/.test(s) && new Set([...told, ...(now ? [now as Open] : [])].filter((one) => one.took)).size > 1) return
    // ("9:42 long / 10:05 short / green day" too.)
    if (/^ (?:(?:and|but|so|still|overall|another|a|nice|small|solid|good|first|finally) )*(?:green|red|winning|losing|profitable) (?:day|morning|week|session)(?: (?:overall|today|again|tho|though|finally|lol))* $/.test(s) && (new Set([...told, ...(now ? [now as Open] : [])].filter((one) => one.took)).size > 1 || justNamed(i).length > 1)) return
    // "One winner one loser", "won 2 lost 1", behind those it counts: which of them was which it does not say.
    if (i === countedTo) return
    const bothWays = eachWay(beat, beats[i + 1])
    if (bothWays) {
      const those = justNamed(i)
      if (those.length > 1 && ofThem(those, beat, i)) {
        ;[row, rowTo, lastSo] = [those, i, i]
        if (bothWays.over) countedTo = i + 1
        return
      }
      // ("2 for 2" at the end of the day: of all that were taken.)
      const his = [...new Set([...told, ...(now ? [now as Open] : [])])].filter((one) => one.took)
      if (those.length < 2 && his.length > 1 && (bothWays.won === 0 || bothWays.lost === 0) && bothWays.won + bothWays.lost === his.length && his.every((one) => one.outcome === null || one.outcome === (bothWays.lost === 0 ? 'win' : 'loss')) && ofThem(his, beat, i)) {
        ;[row, rowTo, lastSo] = [his, i, i]
        if (bothWays.over) countedTo = i + 1
        return
      }
    }
    if (told.some((one) => one.took) && SO_MANY_EACH.test(s)) return
    const open = now as Open | null
    // ("There was a short but i dont short on fridays" is one let go. "I dont short before 9:30" by itself is a rule.)
    const byRule = A_RULE.test(s) && !(i > 0 && scopes[i - 1] === 'his' && beats[i - 1]!.para >= beat.para - 1 && (sideWord(beats[i - 1]!.s) !== null || THERE.test(beats[i - 1]!.s)))
    const surely = (SURELY.test(s) && !byRule) || FEARED.test(s)
    const outright = (GONE.test(s) || surely) && !NOT_HIS_DOING.test(s) && !SCARED_IN.test(s) && !TAKES_OFF.test(s) && !(open?.took === true && OF_THE_ONE_ON.test(s)) && !((FEARED.test(s) || HALF.test(s) || DITHERS.test(s) || SCARED_OFF.test(s)) && sizedIn(i))
    // "Wanted to short but was scared".
    const flipLate = i > 0 && beats[i - 1]!.sentence === beat.sentence && scopes[i - 1] === 'his' && SHOULD_HAVE_TURNED.test(beats[i - 1]!.s) && sideWord(s) !== null && timeIn(beat) !== null && / (?:was|were) (?:\w+ )?(?:there|clean|perfect|obvious|the (?:one|trade|move)) $/.test(s)
    const wanted = i > 0 && beats[i - 1]!.sentence === beat.sentence && scopes[i - 1] === 'his' && /(?<![^ ])(?:(?:wanted|meant|tried|was going|was about|was ready|was trying) to|was gonna) (?:short|long|buy|sell|take|enter|get in|go|click|press|hit) /.test(`${beats[i - 1]!.s}`) && /^ (?:but|and) /.test(s)
    // "A beautiful long at 8:36. i was still in my pajamas making pancakes": he was at something else when it came.
    const elsewhere = open !== null && !open.took && open.there > 0 && open.sure === 3 && open.last >= i - 2 && (ELSEWHERE.test(s) || AWAY_THEN.test(s) || KEPT_RULE.test(s) || (DONE.test(s) && (BEFORE_IT.test(s) || !(joined(beat) || open.beats.some((n) => ENDED.test(beats[n]!.s) || GOT_MINE.test(beats[n]!.s) || signed(beats[n]!) || / for (?:\w+ )?#n /.test(beats[n]!.s)))) && !SOMEBODYS.test(beats[open.last]!.s)))
    const idle = open !== null && !open.took && (open.sure === 3 ? open.there > 0 : open.there >= 2 && open.side !== null) && open.last === i - 1 && beats[i - 1]!.sentence === beat.sentence && (IDLE.test(s) || RESTED.test(s) || NOW_THE_MARKET.test(s))
    // "Nice short at 9:40, too scared", unless he goes on to get in all the same.
    const [ahead, next] = [beats[i - 1], beats[i + 1]]
    const onEntry = ON_ENTRY.test(s) && next !== undefined && next.para <= beat.para + 1 && signed(next) && next.words.length === 1
    // ("9:50 long i just watched then took the 10:17 long": into another one.)
    const [mineAt, nextAt] = [timeIn(beat) ?? (beat.opens ? beat.stamp : null), next ? timeIn(next) : null]
    const another = next !== undefined && sideWord(next.s) !== null && nextAt !== null && mineAt !== null && Math.abs(nextAt - mineAt) > 5
    const anyway = next !== undefined && !another && next.sentence === beat.sentence && (TOOK_IT.test(next.s) || GOT_IN.test(next.s) || STOPPED.test(next.s) || HELD_ON.test(next.s))
    const behind = SCARED_OFF.test(s) && ahead !== undefined && scopes[i - 1] === 'his' && ahead.para === beat.para && beat.sentence <= ahead.sentence + 1 && !(open?.took === true && open.last >= i - 1) && (sideWord(ahead.s) !== null || THERE.test(ahead.s)) && ![TOOK_IT, GOT_IN, MANAGING].some((his) => his.test(ahead.s)) && !manages(ahead.s)
    const scaredOff = !anyway && !cutShort(i) && !sizedIn(i) && !beat.words.some((one) => one.said?.plus || one.said?.minus) && (behind || (LET_GO_END.test(s) && !GOT_IN.test(s.replace(LET_GO_END, ' ')) && (sideWord(s) !== null || THERE.test(s))))
    if (scaredOff) offs.add(i)
    const gone = elsewhere || idle || scaredOff || flipLate ? 2 : !outright ? 0 : wanted || surely ? 2 : HALF.test(s) && !GONE.test(s.replace(EVERY_HALF, ' _ ')) ? 1 : 2
    const dithers = DITHERS.test(s)
    // "The real short off the gap at 9:10 i let go", after the 8:44 he took: a side and a time of its own, and that he was not in it.
    const rest = beats.slice(i + 1, i + 3).filter((next, n) => next.sentence === beat.sentence && scopes[i + 1 + n] === 'his')
    const ownTime = timeIn(beat) ?? (beat.opens ? beat.stamp : null)
    const named = open?.took === true && gone === 0 && sideWord(s) !== null && /(?<![^ ])(?:long|short)(?![^ ])/.test(s) && !OUT_AT.test(s)
      && ((ownTime !== null && (open.minute === null || Math.abs(ownTime - open.minute) > 5) && rest.some((next) => GONE.test(next.s) && !manages(next.s) && !STOPPED.test(next.s)))
        || (/^ (?:and |then |but |so )*(?:the|a|an|another|that) (?:\w+ ){0,3}?(?:long|short)(?![^ ])/.test(s) && !!rest[0] && /^ i (?:just )?(?:let (?:it )?go|let it (?:walk|run)|missed|skipped|passed(?: on)?|didnt (?:take|click)|never (?:took|clicked))(?: it)?(?![^ ])/.test(rest[0].s)))
    const there = named || (THERE.test(s) && !/(?<![^ ])(?:that|which) (?:wasnt|isnt|was never|never was) there(?![^ ])/.test(s))
    const far = beat.words.find((one) => one.said?.kind === 'p')?.said?.value
    const left = LEFT.test(s.replace(/(?<![^ ])(?:let|lets|letting) (?:it|that|this|them|the \w+|that one|this one)(?: \w+)? go(?![^ ])/, ' _ ')) || (open !== null && !open.took && (open.let > 0 || beat.words.some((one) => one.said?.plus || one.said?.minus) || open.dithers > 0) && /^ (?:#t )?#n $/.test(s)) || (open !== null && !open.took && open.price !== null && far !== undefined && /^ (?:#t )?#p(?: gg| now| lol| wow| of course)? $/.test(s) && Math.abs(far - open.price) >= 300)
    // (In the line that goes back to one he has told, "again" is that one's: as it was on another day.)
    const word = sideWord(s)
    // ("Same setup as always, froze", right after one he let go and with no time or side of its own, is what he says of that one.)
    const same = open !== null && !open.took && open.let === 2 && open.last >= i - 1 && word === null && THAT_SAME.test(s) && !ONE_MORE_CAME.test(s)
      // ("Same setup again", written half an hour on, is one more.)
      && !(!/ (?:always|usual|every) /.test(s) && Math.abs((writtenAt(i) ?? 0) - (writtenAt(open.last) ?? 0)) >= 30 && writtenAt(i) !== null && writtenAt(open.last) !== null)
      && !beats.slice(i, i + 4).some((next, n) => next.sentence <= beat.sentence + 1 && (timeIn(next) !== null || (n > 0 && scopes[i + n] === 'his' && next.sentence === beat.sentence && (ONE_MORE_CAME.test(next.s) || (sideWord(next.s) ?? open.side) !== open.side))))
    const anew = ANEW.test(s) && !same && !(retold === lines[i] && timeIn(beat) === null)
    const own = beat.words.find((one) => one.said?.kind === 't' && !(one === beat.words[0] && beat.stamp === one.said.value))
    if (NOT_THERE_AT_ALL.test(s)) theirs = null
    // ("Long from 9:42, +15 / mike called a short, i skipped it. it lost": nothing of that is of the long.)
    const calledBy = theirs as { side: Direction; at: number; beat: number; sentence: number } | null
    if (calledBy && calledBy.sentence === beat.sentence && open?.took && open.last < calledBy.beat && /^ (?:(?:and|but|so) )*i (?:just )?(?:skipped|passed on|didnt take|ignored|didnt touch|let)(?: (?:it|that|that one|go))* $/.test(s)) { done(); return }
    const time = own?.said?.value ?? beat.stamp
    // "Missed:" and "took:", over what stands under them.
    const under = beats[i + 1]?.s === ' instead ' ? beats[i + 2] : beats[i + 1]
    const itsLine = under !== undefined && under.sentence === beat.sentence && HEADS_ITS_LINE.test(s) && sideWord(under.s) !== null && timeIn(under) !== null
    // (Of a list of somebody else, two or more, "didnt take any of them" says so of those above it.)
    const closesTheirs = i > 1 && friends(i - 1) && beats[i - 1]!.sentence < beat.sentence && NOT_THESE.test(s)
    // ("Setups that worked today, didnt take any" too.)
    const ofSetups = !beat.opens && !!beats[i - 1]?.opens && beats[i - 1]!.sentence === beat.sentence && NONE_OF_THEM.test(s) && ONES_THAT.test(beats[i - 1]!.s)
    const heads = !closesTheirs && (beat.opens || ofSetups) && under && (under.sentence > beat.sentence || toks[beat.t1 - 1]!.raw === ':' || itsLine || under !== beats[i + 1]) && under.para <= beat.para + 1 && (/^ (?:#n |the |a |one )*(?:#t )?(?:long|short|#t|#n) /.test(under.s) || (sideWord(under.s) !== null && timeIn(under) !== null && !COND.test(under.s))) ? /^ (?:(?:the|my|todays|trades|setups|ones|what|that|longs|shorts|i|ive) )*(missed|miss|misses|skipped|passed|let go|not taken|didnt take|never took|watched|took|taken|traded|lost|won|trades|wins|losses|winners|losers)(?: (?:trades|setups|ones|today|this morning|longs|shorts))* $/.exec(s) ?? GONE_HEAD.exec(s) ?? (ofSetups || NOT_THESE.test(s) || SHOULD_HAVE.test(s) || SHOULD_HAVE_TAKEN.test(s) || HEADS_ITS_LINE.test(s) ? ['', 'missed'] : null) : null
    if (heads) {
      done()
      lists = /^(?:missed|miss|misses|skipped|passed|let go|not taken|didnt take|didnt click|never took|watched)$/.test(heads[1]!) ? 'gone' : 'took'
      listSide = word ?? (/ longs /.test(s) ? 'long' : / shorts /.test(s) ? 'short' : null)
      // ("Missed 2 longs today.", and only one of them told under it.)
      const howMany = lists === 'gone' ? letGoMany(beat, beats[i - 1]) : null
      if (howMany) counts.push({ ...howMany, at: i })
      headed = i
      headedIn = under!.sentence === beat.sentence ? beat.sentence : -1
      listTo = beat.para + 1
      return
    }
    // "9:40 long / 10:20 short / both green", "... first a winner, second a loser", "... missed the short": said of those named right before it.
    const lately = own !== undefined || far !== undefined ? [] : rowTo === i - 1 ? row : justNamed(i)
    if (lately.length > 1) {
      const so = ofThem(lately, beat, i)
      if (so || (word === null && OF_THOSE.test(s))) [row, rowTo] = [lately, i]
      if (so) { lastSo = i; return }
    }
    // A line of that list: a blank line may stand between any two of them.
    const inList = headed >= 0 && beat.para <= listTo && (headed === i - 1 || beats[i - 1]!.sentence !== beat.sentence || (headedIn === beat.sentence && own !== undefined)) && gone < 2 && !COND.test(s)
    // "Missed two longs today": as many as he says, of which he may tell no one (howMany.ts).
    // "Missed two longs today. froze on both": what he says of them all, and not of the one he tells next.
    if (ofCount === i - 1 && scopes[i - 1] === 'his' && own === undefined && word === null && (JUST_WHY.test(s) ? beat.para <= beats[i - 1]!.para + 1 : beat.para === beats[i - 1]!.para && OF_ALL.test(s) && !letGoMany(beat, beats[i - 1]))) {
      ofCount = i
      return
    }
    const nothing = tookNone(beat, beats[i + 1])
    if (nothing) {
      sat = true
      // "Had 4 setups today and took nothing", "two good longs today, just sat there": said just before it.
      const ahead = [i - 1, i - 2].find((n) => scopes[n] === 'his' && beats[n]!.para === beat.para && !counts.some(({ at }) => at === n) && !worked.some(({ at }) => at === n) && thereWere(beats[n]!, n === i - 1 ? undefined : beats[n + 1]))
      // (He may have been in one before them: "2 more longs after that and i just watched".)
      if (ahead !== undefined && (!told.some((one) => one.took) || / of (?:them|those) /.test(s) || /(?<![^ ])(?:more|others?|after)(?![^ ])/.test(beats[ahead]!.s))) counts.push({ ...thereWere(beats[ahead]!, undefined)!, at: ahead })
      if (nothing.whole) {
        ;[none, noneWhy] = [true, noneWhy ?? nothing.why]
        // (Right after one he names it is of that one: "the 9:05 long was right there. too scared to take a trade".)
        if (word === null && !(open && !open.took && open.side !== null && open.last >= i - 2)) return
      } else if (ahead !== undefined || worked.some(({ at }) => at >= i - 2)) return
    }
    const sidesToo = / (?:longs?|shorts?) .*(?:longs?|shorts?) /.test(s)
    // ("Both longs worked" is what he took, where he does not say that he took none.)
    const ideas = gone === 0 && (none || !/^ (?:\w+ ){0,3}?both /.test(s) || [i + 1, i + 2].some((n) => scopes[n] === 'his' && tookNone(beats[n]!, undefined) !== null)) ? ideasThatWorked(beat) : null
    if (ideas) {
      worked.push({ ...ideas, at: i })
      if (none || own === undefined) return
    }
    const howMany = inList || sidesToo ? null : letGoMany(beat, scopes[i - 1] === 'his' ? beats[i - 1] : undefined) ?? (none && gone === 0 && !told.some((one) => one.took) && (own === undefined || / (?:at|around|about) #t /.test(s)) ? thereWere(beat, beats[i + 1]) : null)
    if (howMany) {
      counts.push({ ...howMany, at: i })
      ofCount = i
      const listed = own === undefined || (none && gone === 0)
      if (listed) [lists, listSide] = ['gone', howMany.side]
      if (own === undefined) return
      // "There were two longs at 9:05 and 9:40", on a day he took none.
      if (listed) {
        const one = start(false, i)
        ;[one.there, one.let, one.plain] = [1, 2, true]
        add(one, i)
        return
      }
    }
    if (/(?<![^ ])(?:missed|skipped|passed on|let go|let go of|didnt take|let) (?:of )?(?:all |the |these |those |them )?(?:#n|both|two|a couple)(?! (?:points?|pts?|ticks?))(?![^ ])|(?<![^ ])(?:#n|both|two|setups|ones|trades) (?:\w+ )?i (?:missed|skipped|passed|let go|didnt take|never took)(?![^ ])/.test(s) || /(?<![^ ])(?:both|two|all|#n|three) (?:of )?(?:todays |my |the |them )*(?:\w+ )?(?:longs|shorts|setups|ones|trades) (?:\w+ )?(?:got away|without me|slipped|i (?:missed|skipped|passed))|(?<![^ ])(?:no|zero|#n) clicks?(?![^ ])/.test(s)) {
      lists = 'gone'
      listSide = word
      // (How many, and no one of them yet: "today i missed 2 setups".)
      if ((/(?<![^ ])(?:both|all|clicks?)(?![^ ])/.test(s) && !(own !== undefined && word !== null)) || (own === undefined && word === null && /(?<![^ ])(?:#n|two|a couple)(?: of)? (?:\w+ ){0,2}?(?:setups|trades|ones|plays|entries|moves|ideas|chances)(?: today| this morning)* $/.test(s))) {
        if (BOTH_GONE.test(s)) sayWhy(told.filter((one) => !one.took && one.several && one.cue >= i - 3), i)
        return
      }
    }
    else if (/(?<![^ ])(?:took|traded|had) (?:\w+ )?#n(?: trades?| shots?| today)?(?= )/.test(s) || COUNTED.test(s)) lists = 'took'
    if (/(?<![^ ])(?:no|wasnt|isnt|werent) (?:\w+ )?(?:a |any )?(?:short|long|setup|trade there)(?![^ ])/.test(s) && / (?:there was|there were|was|theres) no | (?:wasnt|isnt) (?:a|any|one) /.test(s) && !/ trap /.test(s)) {
      if (now && !now.took) now = null
      return
    }
    const here = now as Open | null
    // "9:57 short was there, didnt take it / 10:15 ok one trade, short, +9": a line with a time, a side and a result of its own is no more of the one let go.
    if (here && !here.took && isLetGo(here) && beat.opens && beat.stamp !== null && here.minute !== null && Math.abs(beat.stamp - here.minute) > 5 && word === null && tellsOne(i)) { done(); said = { value: beat.stamp, at: i }; return }
    // "10:15 short, +9 / came back, 11:05, long at the lows": when the next one was, and nothing of the one that is over.
    if (here?.took && here.closed && !beat.opens && /^ (?:(?:and|then|at|around|by) )*#t $/.test(s) && next !== undefined && next.sentence === beat.sentence && scopes[i + 1] === 'his' && sideWord(next.s) !== null && timeIn(next) === null) {
      done()
      said = { value: timeIn(beat)!, at: i }
      return
    }
    // One tick off his order: that is no fill.
    const tick = beat.words.find((one) => one.said?.kind === 'n' && one.said.unit === 'ticks' && one.said.value <= 3)
    const order = here && !here.took && here.beats.some((n) => /(?<![^ ])(?:limit|bid|bidding|offer|order|orders|resting)(?![^ ])/.test(beats[n]!.s))
    if (here && !here.took && tick && here.price !== null && order) {
      here.let = 2
      here.cue = i
    }
    // The level that price never came to: there was nothing to take.
    if ((gone === 0 || order) && /(?<![^ ])(?:never|didnt|didnt even|not) (?:\w+ )?(?:got (?:there|to|down|up|near|hit|tagged|touched)|get hit|get (?:there|to|down|up|near)|reached?|touch(?:ed)?|tap(?:ped)?|tag(?:ged)?|came (?:back|down|up|to)|come (?:back|down|up|to)|trigger(?:ed)?)(?![^ ])|(?<![^ ])(?:stopped|turned|reversed|died|stalled) (?:\w+ )?#n (?:points?|pts) (?:before|short|shy|away|from|above|below)(?![^ ])|(?<![^ ])none of (?:them|my \w+) (?:\w+ )?(?:touched|tagged|tapped|hit|reached|filled)(?![^ ])/.test(s) && !/(?<![^ ])i (?:never|didnt)(?![^ ])/.test(s) && !(here && !here.took && here.there > 1 && !order)) {
      // ("I had an order in for the retest and it never came back.")
      if (here && order) { here.let = 2; here.cue = i; add(here, i) }
      // ("Missed the long at 9:40, never tagged my limit": he missed it, and that is why.)
      else if (here && !here.took && here.let === 2 && / missed /.test(beats[here.cue]!.s)) add(here, i, { side: false })
      else if (here && !here.took) now = null
      return
    }
    if (REST_OF_THE_DAY.test(s) && !(here && !here.took && here.let === 0)) { done(); return }
    if (SLEPT_THROUGH.test(s) && !(here && !here.took) && !(next !== undefined && next.sentence === beat.sentence && sideWord(next.s) !== null)) { done(); return }
    // "Judas at 9:46, waited, didnt short the fake move": well done, and nothing that was missed.
    if (KEPT_OFF.test(s)) { if (here && !here.took) now = null; return }
    // "It ran without me to 6960, should have held": of the one that was closed too early.
    if (gone === 2 && / without me /.test(s) && next !== undefined && next.sentence === beat.sentence && SHOULD_HAVE_HELD.test(next.s) && told.some((one) => one.took)) return
    // "Long setup, but i just took profits and wanted a break".
    if (here && !here.took && here.there > 0 && here.last === i - 1 && next !== undefined && next.sentence === beat.sentence && /^ but (?:i )?(?:had )?(?:took|taken) (?:my )?(?:profits?|partials?) $/.test(s) && RESTED.test(next.s)) { here.let = 2; add(here, i, { side: false }); return }
    // "The no fill one would have been the best one, 70 points".
    const unfilled = THE_UNFILLED.test(s) ? told.filter((one) => !one.took) : []
    if (unfilled.length === 1) { done(); now = unfilled[0]!; add(unfilled[0]!, i, { side: false }); return }
    if (/(?<![^ ])wasnt (?:short|long) (?:\w+ )?i wasnt (?:short|long)(?![^ ])/.test(s)) { now = null; return }
    if (/(?<![^ ])wasnt (?:short|long)(?![^ ])/.test(s) && beats.some((near, n) => n !== i && Math.abs(n - i) <= 2 && /(?<![^ ])wasnt (?:short|long)(?![^ ])/.test(near.s) && sideWord(near.s) !== word)) {
      now = null
      return
    }
    const soon = beats.slice(i + 1, i + 4).filter((next, n) => scopes[i + 1 + n] === 'his' && next.sentence <= beat.sentence + 1)
    // "Took a long and a short. both won", "2 longs and a short, all green": as many as he says, each on its side.
    // ("There was a long at 9:05 and a short at 9:40", on a day he took none: he let both go.)
    const wereThere = gone === 0 && (none || (soon[0] !== undefined && BOTH_GONE.test(soon[0].s))) && /^ (?:\w+ ){0,2}?there (?:was|were) /.test(s)
    const several = sidesToo ? SEVERAL.exec(wereThere ? s.replace(/^.*? there (?:was|were) /, ' ') : s) : null
    const went = several === null ? undefined : beats.slice(i + 1, i + 3).map((next, n) => (scopes[i + 1 + n] === 'his' && next.para === beat.para && next.sentence <= beat.sentence + 1 ? ALL_WENT.exec(next.s)?.[1] : undefined)).find((how) => how !== undefined && howOf(how) !== null)
    // ("Took two longs, 9:42 and 10:05. hesitated on both": slow, and in both of them all the same.)
    const saidTaken = beats.slice(Math.max(0, i - 2), i + 1).some((near) => near.sentence >= beat.sentence - 1 && near.para === beat.para && (SAID_TAKEN.test(near.s) || /(?<![^ ])trades?(?![^ ])/.test(near.s)) && !GONE.test(near.s))
    const slowInBoth = (next: Beat): boolean => saidTaken && (onlySlow(next.s) || SLOW_ON_BOTH.test(next.s))
    const bothGone = (next: Beat): boolean => BOTH_GONE.test(next.s) && !slowInBoth(next)
    const letBoth = several !== null && (gone === 2 || none || wereThere || (soon[0] !== undefined && tookNone(soon[0], soon[1]) !== null) || (lists === 'gone' && (inList || counts.at(-1)?.at === i - 1)) || (soon[0] !== undefined && bothGone(soon[0])))
    if (several && beat.words.every((one) => one.said?.kind !== 'n' || one.said.value <= 6) && (gone === 0 || gone === 2) && (several[1] !== undefined || went !== undefined || letBoth || / #n (?:longs|shorts) /.test(s)) && (letBoth || !soon.some((next) => GONE.test(next.s) && !slowInBoth(next) && !MORE_OF_IT.test(next.s) && sideWord(next.s) === null && timeIn(next) === null)) && !told.some((one) => one.took !== letBoth)) {
      const said = beat.words.map((one) => one.said)
      let n = beat.words.findIndex((one) => /^(?:longs?|shorts?)$/.test(one.w))
      const trades = beat.words.findIndex((one) => /^trades?$/.test(one.w))
      let from = trades >= 0 && trades < n ? trades + 1 : 0
      while (n >= 0) {
        const count = beat.words.slice(from, n).some((one) => one.w === 'two') ? 2 : said.slice(from, n).find((one) => one?.kind === 'n')?.value ?? 1
        const next = beat.words.findIndex((one, k) => k > n && /^(?:longs?|shorts?)$/.test(one.w))
        // Its words end where those of the next begin: at its "a", "and a" or number.
        let end = next < 0 ? beat.words.length : next
        while (next >= 0 && end > n + 1 && !said[end - 1]?.kind.startsWith('t') && !/^(?:and|then|plus)$/.test(beat.words[end]!.w)) end--
        const at = said.slice(n + 1, next < 0 ? undefined : next).find((one) => one?.kind === 't')?.value ?? null
        for (let k = 0; k < Math.min(count, 6); k++) {
          const one = start(!letBoth, i)
          if (letBoth) [one.there, one.let] = [1, 2]
          // (The second of "2 longs and a short" is another one, whatever he tells of the first.)
          if (letBoth && k > 0) one.another = true
          ;[one.side, one.sure, one.plain, one.minute, one.timed] = [beat.words[n]!.w.startsWith('long') ? 'long' : 'short', 3, true, count === 1 ? at : null, 4]
          if (!letBoth) [one.closed, one.outcome] = [went !== undefined, went === undefined ? null : howOf(went)]
          one.several = { from: beat.words[from]!.k, to: end >= beat.words.length ? beat.t1 : beat.words[end]!.k }
          one.beats.push(i)
          one.says.push(i)
        }
        ;[from, n] = [end, next]
      }
      return
    }
    // "Took longs at 9:05 and 9:40, both paid": one at each time.
    // ("Took two longs, 9:05 and 9:40" too. On a day he took none, or where he says so of them right after, he let them go.)
    const goes = run === i - 1 && ONE_MORE_TIME.test(s)
    const first = LONGS_AT.test(s) ? soon[0] !== undefined && soon[0].sentence === beat.sentence && ONE_MORE_TIME.test(soon[0].s) : counted !== null && counted.at === i - 1 && !told.some((one) => one.took) && ((counted.count > 1 && ahead!.sentence === beat.sentence && ONE_MORE_TIME.test(s))
      // ("2 trades today. 9:36 long and 9:58 short", "one loser today, 9:36 long": a side and a time, in the next words or under them.)
      || (beat.sentence <= ahead!.sentence + 1 && beat.para <= ahead!.para + 1 && BARE_ONE.test(s) && !(next && scopes[i + 1] === 'his' && next.sentence <= beat.sentence + 1 && GONE.test(next.s) && !manages(next.s))))
    if (gone === 0 && time !== null && (goes || first)) {
      const how = first && counted?.at === i - 1 ? counted.how : goes ? counted?.how ?? null : null
      if (!goes) letRun = none || soon.some((next) => bothGone(next) || tookNone(next, undefined) !== null)
      const side = word ?? (goes ? told.at(-1)?.side ?? null : counted?.at === i - 1 ? counted.side : null)
      const one = start(!letRun, i)
      ;[one.side, one.sure, one.plain, one.minute, one.timed, one.several] = [side, 3, true, time, 4, { from: beat.t0, to: beat.t1 }]
      if (letRun) [one.there, one.let] = [1, 2]
      else if (how !== null) {
        ;[one.closed, one.outcome] = [true, how]
        byCount.push(one)
      }
      // ("2 losses in a row then a win", over three of them: which was which it does not say.)
      else if (first && counted?.at === i - 1 && counted.both && beats[i + 1]?.sentence !== beat.sentence) unsaid.push(one)
      add(one, i)
      done()
      run = i
      const all = letRun ? undefined : / (?:both|all|each) (?:of them )?(\w+) $/.exec(s)?.[1]
      if (all) for (const each of told) if (each.took && each.several) [each.closed, each.outcome] = [true, howOf(all)]
      return
    }
    const them = told.filter((one) => one.several && one.cue >= i - 3)
    const both = them.length > 1 && them[0]!.took && them.at(-1)!.cue === i - 1 ? ALL_WENT.exec(s)?.[1] : undefined
    if (both && howOf(both) !== null) for (const one of them) if (one.outcome === null) [one.closed, one.outcome] = [true, howOf(both)]
    if (them.length > 1 && (them[0]!.took ? them.at(-1)!.cue === i - 1 && ALL_WENT.test(s) : BOTH_GONE.test(s))) {
      if (!them[0]!.took) sayWhy(them, i)
      return
    }
    const which = them.length > 1 && them[0]!.took ? WHICH_WENT.exec(s) : null
    if (which && howOf(which[3]!) !== null) {
      const named = which[2] ? them.filter((one) => one.side === which[2]) : [/^(?:first|1st)$/.test(which[1]!) ? them[0]! : /^(?:third|3rd)$/.test(which[1]!) ? them[2] ?? them.at(-1)! : /^(?:second|2nd)$/.test(which[1]!) ? them[1]! : them.at(-1)!]
      if (named.length === 1) {
        ;[named[0]!.closed, named[0]!.outcome] = [true, howOf(which[3]!)]
        named[0]!.beats.push(i)
      }
      return
    }
    // "Took two today", "two entries on the long": how many, before he tells them.
    const many = COUNTED.exec(s)
    if (many && !told.some((one) => one.took)) {
      const count = beat.words.find((one) => one.said?.kind === 'n')?.said?.value ?? 0
      if (count >= 1 && count <= 9) counted = { count, side: word, at: i, how: countsAll(s), both: OF_BOTH_KINDS.test(s) }
      if (word || count > 1) return
    }
    // "Me chasing the one i missed": it has been told.
    if (gone === 2 && /(?<![^ ])(?:chasing|because of|over|about|from|after|for|mad at|of) (?:the|that|those|my) (?:\w+ ){0,2}?i (?:just )?(?:missed|skipped|didnt take|passed on|let go)(?![^ ])/.test(s) && told.some((one) => !one.took)) return
    // "That long i missed", once more: the one of that side he has told.
    if (gone === 2 && word !== null && own === undefined && !anew && /(?<![^ ])(?:the|that|this) (?:\w+ )?(?:long|short) (?:\w+ )?i (?:missed|skipped|didnt take|passed on|let go)(?![^ ])/.test(s)) {
      const same = [...told, ...(here ? [here] : [])].filter((one) => !one.took && one.side === word)
      if (same.length === 1) {
        add(same[0]!, i)
        if (now !== same[0]) { done(); now = same[0]! }
        retold = lines[i]!
        return
      }
    }
    const nth = gone === 0 ? ORDINAL.exec(s) : null
    const has = HAS_ON.exec(s)
    // "Trade 2:", and then that one.
    if (/^ (?:my )?trade #n $/.test(s)) { done(); numbered = i; return }
    if (/^ (?:(?:so|ok|today|had|took) )*(?:no|zero|#n) (?:trades?|clicks?)(?: for me| taken| today| this morning| none)* $/.test(s) && !(/#n/.test(s) && beat.words.find((one) => one.said?.kind === 'n')?.said?.value !== 0)) none = true
    // "Zero trades. short at onh 7338, dropped 17": he took none, and names what was there.
    if (/(?<![^ ])(?:nothing|no trades?|flat) (?:un)?till? #t(?![^ ])/.test(s) && !word) { until = i; return }
    if (none && word && gone < 2 && (LOGGED.test(s) || /(?<![^ ])there was (?:a|an|the)(?![^ ])/.test(s))) {
      const one = start(false, i)
      ;[one.there, one.let, one.plain] = [1, 2, true]
      add(one, i)
      return
    }
    // ("Nice short at 9:40, chickened out": that is no way out of a trade.)
    const scaredNext = !cutShort(i) && !sizedIn(i) && scopes[i + 1] === 'his' && soon[0] === next && !GOT_IN.test(s) && !REGRETS.test(s) && SCARED_OFF.test(next!.s) && !(beats[i + 2]?.sentence === next!.sentence && (TOOK_IT.test(beats[i + 2]!.s) || GOT_IN.test(beats[i + 2]!.s) || HELD_ON.test(beats[i + 2]!.s)))
    /** Do the next words, up to the next setup, say that this one was never taken? */
    const wasNot = (wide = false): boolean => {
      if (sizedIn(i)) return false
      const nextUp = soon.findIndex((one) => {
        const [side, at] = [sideWord(one.s), timeIn(one) ?? one.stamp]
        return word !== null && ((side ?? word) !== word || (side !== null && at !== null && (time === null || Math.abs(at - time) > 2)) || /(?<![^ ])(?:there was|theres|saw|had) (?:a|an|another|one more)(?![^ ])/.test(one.s) && !HAD_TO_GO.test(one.s))
      })
      // ("Perfect short at 10:05, +40, jake took it".)
      if (beats.slice(i + 1, i + 4).some((one, n) => scopes[i + 1 + n] === 'theirs' && one.sentence === beat.sentence && TOOK_IT.test(one.s))) return true
      const said = nextUp < 0 ? soon : soon.slice(0, nextUp)
      // ("... +12, was scared but held", "hesitated but took it": in it all the same.)
      const anyhow = (next: Beat | undefined, of: Beat): boolean => next?.sentence === of.sentence && (TOOK_IT.test(next.s) || GOT_IN.test(next.s) || HELD_ON.test(next.s)) && !GONE.test(next.s) && !SURELY.test(next.s)
      // ("My 9:42 long worked, +12, hesitated on it tho".)
      const mine = / my (?:[\w#]+ ){0,3}?(?:long|short) /.test(s)
      return said.some((one, n) => (neverIn(one.s) || (wide && (OUT_OF_IT.test(one.s) || (GONE.test(one.s) && !NOT_OF_IT.test(one.s))))) && !(mine && ONLY_SLOWLY.test(one.s)) && !anyhow(said[n + 1], one)
        && !manages(one.s) && (!STOPPED.test(one.s) || DAYS_LIMIT.test(one.s)) && timeIn(one) === null && (sideWord(one.s) ?? word) === word && toks[one.t0 - 1]?.w !== 'then' && toks[one.t0]?.w !== 'then')
    }
    let into = scaredNext || scaredOff ? null : getsIn(beat, beats[i - 1], beats[i + 1], () => outLater(i) || heldOn(i) || madeLater(i) || bothWent(i) || eachWent(i) || sizedIn(i), scopes[i + 1] === 'his', () => lists !== 'took' && bothWent(i), wasNot, () => wasIn(i))
    // "9:35 long stopped out / 9:41 again, +12", "... got back in at 9:41": one more, on the side of the one before.
    if (here?.took && here.closed && here.side !== null && time !== null && time !== here.minute && (into ? into.side === null : BACK_IN.test(s) || signed(beat) || (soon[0] !== undefined && (signed(soon[0]) || STOPPED.test(soon[0].s) || ENDED.test(soon[0].s)))) && ONCE_MORE.test(s)) into = { side: here.side, log: into?.log ?? true, exits: false, priced: false, of: '' }
    // "Almost passed on the long at 9:05, glad i didnt": he was in it.
    if (!into && word !== null && !beat.asks && /(?<![^ ])(?:almost|nearly) (?:passed (?:on|up)|skipped|missed|didnt take) (?:on |out on )?(?:the|that|a|my) (?:[\w#]+ ){0,2}?(?:long|short)(?![^ ])/.test(s)) into = { side: word, log: false, exits: false, priced: false, of: '' }
    // (And one of the missed ones that says he took it after all: "10:15 long, took it, +12".)
    const tookIt = lists === 'gone' && inList && beats.slice(i, i + 4).some((next) => next.sentence === beat.sentence && TOOK_IT.test(next.s))
    const line = (numbered >= i - 3 && gone < 2) || (lists === 'took' && inList) || tookIt ? LOGGED.exec(s) : null
    if (line) numbered = -9
    if (line && inList) listTo = beat.para + 1
    // "9:36 short, +10 / then a long at 10:01 for 15".
    if (!into && here?.took && here.closed && word !== null && own !== undefined && /^ (?:(?:and|then|next|later|after that) )*(?:a|another|one more|one) (?:[\w#]+ ){0,2}?(?:long|short) (?:at |around )?#t for (?:a )?#n(?: (?:points?|pts?|ticks?|handles?|more))? $/.test(s)) into = { side: word, log: true, exits: false, priced: false, of: '' }
    // "Waiting for a short at 6940 / got it 9:52, +12": the one waited for came, and was taken.
    if (!into && here && !here.took && here.let < 2 && here.side !== null && here.last === i - 1 && /^ (?:(?:and|then|finally|i) )*got (?:it|one|that|my fill|filled|in) (?:at |around )?#t $/.test(s) && / (?:waiting|waited|looking|hunting|stalking) for /.test(beats[here.cue]!.s)) {
      into = { side: here.side, log: true, exits: false, priced: false, of: '' }
      now = null
    }
    if (line && !into) into = { side: line[1] as Direction, log: true, exits: false, priced: false, of: '' }
    // "Took both longs today:" and under it "9:05 won", "9:40 lost".
    if (!into && !line && lists === 'took' && inList && listSide && !word && (own || (beat.opens && beat.stamp !== null))) {
      into = { side: listSide, log: true, exits: false, priced: false, of: '' }
      listTo = beat.para + 1
    }
    // "Took two today. first one was a long": one of the two. "Missed two. first one was a long": as well, and he was in neither.
    if (nth && lists === 'gone') {
      const one = start(false, i)
      ;[one.there, one.let, one.plain, one.sure, one.side] = [1, 2, true, 3, nth[1] as Direction]
      add(one, i)
      return
    }
    // (What he says next of it counts: "i got out at 9:10. then there was another long that i didnt take".)
    const [how] = nth ? soon.filter((next) => STOPPED.test(next.s) || ENDED.test(next.s) || GONE.test(next.s)) : []
    const letGo = how !== undefined && GONE.test(how.s)
    if (nth && !into && !letGo && gone === 0 && (lists === 'took' || ENDED.test(s) || STOPPED.test(s) || how !== undefined || /(?<![^ ])trade (?:was|is) /.test(nth[0]))) into = { side: nth[1] as Direction, log: false, exits: false, priced: false, of: nth[0] }
    // "Two trades today. one was the london low sweep long at 9:05".
    const swept: Direction | null = LOW_SWEPT.test(s) === HIGH_SWEPT.test(s) ? null : LOW_SWEPT.test(s) ? 'long' : 'short'
    if (!into && !nth && lists === 'took' && gone === 0 && ONE_WAS.test(s) && (word ?? swept) !== null && !(soon[0] && GONE.test(soon[0].s))) into = { side: word ?? swept, log: false, exits: false, priced: false, of: s }
    if (has && !into) {
      const side = (has[1] ?? has[2] ?? has[3] ?? has[4] ?? has[5]) as Direction
      const mine = told.findLast((one) => one.took && (one.side === side || one.side === null))
      if (mine) { add(mine, i, { side: false }); closing(mine, s); return }
      into = { side, log: false, exits: false, priced: false, of: '' }
    }
    // "Both of todays shorts got away. first at 8:52, second at 9:47".
    // "Missed both of my setups. pdh sweep short at 8:45, gap long at 10:10": named one by one, by what they were.
    const lastCount = counts.at(-1)
    const byName = (!into || (into.log && SAYS_WHAT.test(s))) && gone === 0 && lastCount !== undefined && beats[lastCount.at]!.para === beat.para && own !== undefined && word !== null && (lastCount.side ?? word) === word && NAMED_ONE.test(s) && told.filter((one) => !one.took && one.cue > lastCount.at).length < lastCount.count
    // ("Then i got one, long at 1:05" names the one just taken, and ends that list.)
    const namesIt = here?.took === true && here.sure < 3 && here.minute === null && here.last === i - 1 && beats[i - 1]!.sentence === beat.sentence && LOGGED.test(s)
    if (namesIt) lists = null
    const listed = byName || (lists === 'gone' && inList && !tookIt && !(into && !into.log) && (LOGGED.test(s) || ((word ?? listSide) !== null && (own !== undefined || (beat.opens && beat.stamp !== null))))) || lists === 'gone' && !(into && !into.log) && (ONE_WAS.test(s) || (own !== undefined && /^ (?:#n )?(?:(?:and|the|then|one|at|a) )*(?:(?:first|second|third|fourth|last|other|1st|2nd|3rd|#t|long|short) )/.test(s))
      // ("Passed on two. pdh short 9:50 and gap long 10:15, both worked": named by what they were.)
      || (own !== undefined && word !== null && !signed(beat) && NAMED_ONE.test(s) && beats.slice(Math.max(0, i - 3), i).some((near) => near.sentence >= beat.sentence - 1 && / (?:missed|skipped|passed on|let go of|didnt take) (?:#n|both|two|a couple)(?: of them)? $/.test(near.s)))) && (listSide !== null || word !== null || swept !== null)
    if (listed) {
      if (inList) listTo = beat.para + 1
      const one = start(false, i)
      ;[one.there, one.let, one.plain, one.sure, one.side] = [1, 2, true, (word ?? listSide) === null ? 0 : 3, word ?? listSide]
      add(one, i)
      return
    }
    if (own !== undefined && WISHED_FOR.test(s) && inSession(own.said!.value)) {
      const one = start(false, i)
      ;[one.there, one.let, one.plain, one.when] = [1, 2, true, true]
      add(one, i)
      return
    }
    // "Missed a long at 9:05 and another one at 9:40", "took a long at 9:05 and another at 9:40", "took 2 longs today, 9:05 and 10:12".
    const near = here ?? told.at(-1) ?? null
    const more = own !== undefined && !(into && !into.log) && near !== null && near.last === i - 1 && beats[i - 1]!.sentence === beat.sentence && /^ (?:(?:and|then|plus|also) )*(?:another|one more|a second|the second|a third|the third)(?: one)? (?:(?:at|around|by) )?#t (?:too |also )?$/.test(s)
      || (own !== undefined && near !== null && near.cue === i - 1 && beats[i - 1]!.sentence === beat.sentence && sideWord(beats[i - 1]!.s) !== null && timeIn(beats[i - 1]!) !== null && /^ (?:(?:and|then) )*again (?:(?:at|around|about) )?#t $/.test(s))
    const bare = counted !== null && counted.count > 1 && own !== undefined && beats[counted.at]!.para === beat.para && /^ (?:(?:and|at|then|the|one|other|first|second|around|a|another) )*#t $/.test(s) && told.filter((one) => one.took).length < counted.count
    if ((more && (near.took || near.let >= 2)) || (bare && !(here && !here.took && here.let > 0))) {
      const took = more ? near.took : true
      const side: Direction | null = more ? near.side : counted!.side
      const one = start(took, i)
      ;[one.side, one.sure, one.plain] = [side, side ? 3 : 0, true]
      if (!took) [one.there, one.let] = [1, 2]
      add(one, i, { side: false })
      return
    }
    // "I was on the bus. long from the overnight low, 41 points": what he was not in.
    if (into?.log && here && !here.took && here.let > 0 && here.last >= i - 3 && !(beat.stamp !== null && beat.opens) && (here.side === null || here.sure < 3 || (here.side === into.side && own === undefined && !into.priced)) && !soon.some((next) => STOPPED.test(next.s) || ENDED.test(next.s))) into = null
    // "My second was a win, long at 9:55", "lost one at 9:18. short off pdh": which it was.
    if (into?.log && here?.took && here.sure < 1 && here.last >= i - 2) {
      add(here, i)
      closing(here, s, beat, planned(i))
      return
    }
    const by = offered as { side: Direction; at: number | null; sentence: number } | null
    const alsoIn = SAME_AS_THEIRS.test(s) && (here ? !here.took && here.let === 0 && here.side !== null && here.last >= i - 2 : by !== null && beat.sentence <= by.sentence + 1)
    if (alsoIn) into ??= { side: null, log: false, exits: false, priced: false, of: '' }
    const theirOne = into !== null && into.side === null && !here && by !== null && beat.sentence <= by.sentence + 1 && (alsoIn || /(?<![^ ])i (?:\w+ )?(?:took|grabbed|caught|got|traded|entered) (?:it|that|that one|the trade)(?![^ ])/.test(s)) ? by : null
    if (into && theirOne) into.side = theirOne.side
    if (into?.refers && told.some((one) => one.took && one.side === into!.side)) into = null
    if (into && into.side === null && !(here && here.side) && told.every((one) => !one.took)) into.side = spoke
    if (!into && !word && gone === 0 && beat.opens && time !== null && signed(beat) && TALLY_OF_ONE.test(s) && told.some((one) => one.tallied || (one.minute !== null && !one.took)) && !told.some((one) => one.minute === time)) {
      const one = start(true, i)
      ;[one.unsided, one.plain, one.log] = [true, true, true]
      add(one, i)
      closing(one, s, beat, planned(i))
      done()
      return
    }
    // "Missed the sweep, missed the retest. same long."
    if (/^ (?:the |all |both )*(?:same |both |all )(?:long|short)s? $/.test(s) && word) {
      const bare = [...told, ...(here ? [here] : [])].filter((one) => one.side === null)
      for (const one of bare) [one.side, one.sure] = [word, 3]
      if (bare.length) return
    }
    // "Both longs worked", and then how each went.
    const pair = /^ (?:(?:and|so|my|yeah) )*(?:both|all #n) (?:of )?(?:my |the |todays |of them )*(longs|shorts|trades|of them) (?:worked|paid|won|hit|lost|failed|ran|got stopped|stopped|were (?:good|winners|losers|green|red))(?![^ ])/.exec(s)
    if (pair && !told.length && !here) {
      const count = s.includes(' both ') ? 2 : beat.words.find((one) => one.said?.kind === 'n')?.said?.value ?? 2
      for (let n = 0; n < Math.min(count, 6); n++) {
        const one = start(true, i)
        ;[one.side, one.sure, one.plain, one.closed] = [word, word ? 3 : 0, true, true]
        add(one, i, { side: false })
      }
      return
    }
    // "The long would have made 28": the one he let go.
    const wouldBe = /(?<![^ ])(?:the|that) (long|short) would(?:ve)?(?![^ ])/.exec(s)
    const missed = wouldBe && [...told, ...(here ? [here] : [])].findLast((one) => !one.took && one.side === wouldBe[1])
    if (missed) { add(missed, i); return }
    // "Got chopped twice on the long side": how often.
    const often = /(?<![^ ])(?:stopped|chopped|lost|smoked|cooked|burned|run over)(?: out| up)? (twice|two times|three times|#n times)(?![^ ])/.exec(s)
    // (And where he names them one by one, they are those: "stopped twice, short at 9:05 and short at 9:20".)
    if (often && !into && soon.filter((next) => LOGGED.test(next.s) && next.words.some((one) => one.said?.kind === 't')).length >= 2) { lostAll = beat.sentence; return }
    if (often && !into && !told.some((one) => one.took)) {
      const count = often[1] === '#n times' ? beat.words.find((one) => one.said?.kind === 'n')?.said?.value ?? 2 : often[1] === 'three times' ? 3 : 2
      for (let n = 0; n < Math.min(count, 6); n++) {
        const one = start(true, i)
        ;[one.side, one.sure, one.plain, one.closed, one.outcome] = [word, word ? 3 : 0, true, true, 'loss']
        add(one, i, { side: false })
      }
      return
    }
    if (!into && here?.took && /(?<![^ ])(?:got|nailed|made|caught|had) (?:the|my) (?:first|second|third|fourth|last|next|other) (?:one|trade|try|time|attempt)(?: right| for|$)?(?![^ ])/.test(s) && here.closed) into = { side: here.side, log: false, exits: false, priced: false, of: 'the next' }
    // "The long at 9:05 worked, +10": one that was taken, as it says what it made.
    // (Not where the next words say it was never taken: "... +40, didnt take it", "... +40. i was in the shower".)
    if (!into && word !== null && lists !== 'gone' && IT_WENT.test(s) && next?.sentence === beat.sentence && scopes[i + 1] === 'his' && signed(next) && /^ (?:(?:and|for|made|got) )*#n(?: (?:points?|pts?|ticks?|handles?|r))? $/.test(next.s) && !wasNot()) into = { side: word, log: false, exits: false, priced: false, of: '' }
    // "Nice long this morning, 20 points and out": it was his.
    if (here && !here.took && here.let === 0 && here.dithers === 0 && !into && /(?:^ (?:and |then )?|points |pts |and )out(?: (?:before|at|by|for|with|flat|in|#n|#t|early)|(?= $))|(?<![^ ])(?:covered|tpd|took partials|stopped out|got stopped|(?:i|and) closed it|took profits?|(?<!(?:could|would|should|might)(?:ve| have)? (?:have )?)(?:got|made|took|caught|banked|grabbed) #n (?:(?:points?|pts?|ticks?|handles?) )?(?:out of|on|from|off) (?:it|that))(?![^ ])/.test(s)) into = { side: null, log: false, exits: false, priced: false, of: '' }
    if (!into && !here && !told.length && /(?<![^ ])(?:my |the )?stop (?:got |was )?(?:hit|tagged|run)(?![^ ])|^ (?:#t )?(?:(?:i|just|and|then|so|again|got|was|im) )*stopped out(?![^ ])|(?<![^ ])(?:hit|ran|tagged) my stop(?![^ ])|(?<![^ ])took me out(?![^ ])|(?<![^ ])(?:(?:got|was) (?:tagged|wicked|knocked|shaken|kicked|taken) out|(?:moved|trailed|dragged|brought) my stop)(?![^ ])/.test(s)) into = { side: null, log: false, exits: false, priced: false, of: '' }
    // "Two shorts today, 9:27 and 10:36. missed the first, took the second": each of them by its place, or by its side.
    const lastOne = told.at(-1)
    const namedLately = loose.length > 0 || (told.length > 1 && beat.sentence <= beats[lastOne!.cue]!.sentence + 3 && beat.para <= beats[lastOne!.cue]!.para + 1)
    const goneNow = namedLately && (BOTH_GONE.test(s) || GONE_BY_PLACE.test(s))
    const oneOf = namedLately && own === undefined && far === undefined && (goneNow || FIRST_FEW.test(s) || BY_PLACE.test(s))
    const setups = !oneOf ? [] : loose.length > 0 ? [...new Set([...told, ...loose, ...(here && !here.took && here.let === 0 && here.sure === 3 && here.minute !== null ? [here] : [])])].sort((a, b) => a.cue - b.cue) : told
    const latest = setups.at(-1)
    const those = latest && (beat.sentence > beats[latest.cue]!.sentence || (loose.length > 0 && beat.sentence === beats[latest.cue]!.sentence && latest.cue < i)) && beat.sentence <= beats[latest.cue]!.sentence + 3 && beat.para <= beats[latest.cue]!.para + 1 ? setups.filter((one) => beats[one.cue]!.sentence === beats[latest.cue]!.sentence && !beats.some((other) => other.sentence === beats[one.cue]!.sentence && other !== beat && !(loose.length > 0 && BY_PLACE.test(other.s)) && (GONE.test(other.s) || STOPPED.test(other.s) || ENDED.test(other.s)))) : []
    const picked = those.length >= 2 ? (BOTH_GONE.test(s) ? those : pickedOf(s, those, beat)) : []
    if (slowInAll(picked, s)) return
    if (picked.length > 0 && !(goneNow && picked.some((one) => endedSo(one, s)))) {
      pick(picked, !goneNow, beat, i)
      return
    }
    // "Long 9:40, short 10:20. caught the last push on the short": how much of that one it was.
    const partly = own === undefined && far === undefined ? PART_OF.exec(s)?.[1] : undefined
    const wholeOne = partly && told.findLast((one) => one.took && one.side === partly && beats[one.cue]!.para >= beat.para - 1)
    if (wholeOne) {
      done()
      add(wholeOne, i, { side: false })
      closing(wholeOne, s, beat, planned(i))
      now = wholeOne
      if (lately.length > 1) [row, rowTo] = [lately, i]
      return
    }
    // "No regrets about the 9:40 long. i lost the flip."
    const liked = /(?<![^ ])(?:proud of|happy (?:with|about)|loved|liked|no regrets (?:on|about|with)|the) (?:the |that |this )?(?:\w+ |#t ){0,2}?(long|short) (?:today |trade |this morning |#t )*$/.exec(s)
    if (!into && !here && liked && gone === 0 && soon.some((next) => /(?<![^ ])(?:i |and i |we )(?:lost|won|made|got (?:paid|stopped|#n)|closed|covered|took (?:profits?|partials))(?![^ ])/.test(next.s))) into = { side: liked[1] as Direction, log: false, exits: false, priced: false, of: '' }
    // "Took the 8:50 long for 14 and the 9:35 short for 9": in both of them.
    if (!into && here?.took && here.last === i - 1 && beats[i - 1]!.sentence === beat.sentence && here.cue === i - 1 && /^ (?:and |then |plus )+(?:the|a|an|another|one) (?:#t )?(?:\w+ )?(?:long|short) (?:at |for |off |from |#t |#n |$)/.test(s)) into = { side: word, log: false, exits: false, priced: false, of: 'the other' }
    if (!into && until === i - 1 && /^ (?:and |then )*(?:the|a|one|my) (?:\w+ |#t )?(?:long|short)(?![^ ])/.test(s) && gone === 0 && !soon.some((next) => GONE.test(next.s))) into = { side: word, log: false, exits: false, priced: false, of: '' }
    // "One and done. it was a long"
    if (!into && /^ (?:one )?and done $/.test(s) && (s.startsWith(' one') || beats[i - 1]?.s === ' one ') && !told.some((one) => one.took)) into = { side: null, log: false, exits: false, priced: false, of: '' }
    // "Short the open and hope. thats what i did."
    if (!into && !here?.took && /^ (?:thats|that is|this is|which is) (?:exactly |just )?what i did (?:today )?$/.test(s)) {
      const named = beats.slice(Math.max(0, i - 3), i).findLastIndex((near) => sideWord(near.s) !== null)
      if (named >= 0) into = { side: sideWord(beats[Math.max(0, i - 3) + named]!.s), log: false, exits: false, priced: false, of: '' }
    }
    // "I was up two trades by nine, a long and another long", "today: -1 long, +1 short".
    if (word && (!into || into.log) && ((/^ (?:and |then )*(?:a|an|one|another) (?:\w+ )?(?:long|short) $/.test(s) && beats.slice(0, i).some((near) => near.sentence === beat.sentence && /(?<![^ ])#n (?:trades|scalps|entries)(?![^ ])/.test(near.s))) || (/^ #n (?:long|short)s? $/.test(s) && beat.words.some((one) => one.said?.plus || one.said?.minus)))) into = { side: word, log: false, exits: false, priced: false, of: s }
    // "Took one trade today": whichever it was, not the one he has just let go.
    if (into?.side === null && ONE_TRADE.test(s)) done()
    const again = into && /(?<![^ ])(?:twice|two times)(?![^ ])/.test(s) ? 1 : 0
    // "9:36 long and 10:20 short, first a winner, second a loser": the one ahead of the "and" is as much a trade as this one.
    if (into?.log && here && !here.took && here.last === i - 1 && here.let === 0 && here.dithers === 0 && here.side !== null && here.minute !== null && own !== undefined && /^ (?:and|then|plus) /.test(s) && ahead!.sentence === beat.sentence && LOGGED.test(ahead!.s)) {
      ;[here.took, here.plain, here.log] = [true, true, true]
      told.push(here)
      now = null
    }
    // "Took the 9:42 long, +12 / i took the 9:42 long cause the gap held": that one once more.
    const onceMore = into && own !== undefined && word !== null && beat.opens && / (?:took|traded|entered|got into) (?:the|that|my) #t (?:long|short) /.test(s) ? told.find((other) => other.took && other.closed && other.side === word && other.minute === own.said!.value) : undefined
    if (onceMore) {
      done()
      now = onceMore
      add(onceMore, i, { side: false })
      return
    }
    if (into) {
      // "Missed the long. took it on the retest": the one he let go stays one only where he had said so outright.
      const had = now
      // ("9:41 long 6902 / 9:44 bought another at 6899": more of the one that is on.)
      if (had?.took && !had.closed && into.side === had.side && BOUGHT_MORE.test(s) && (own === undefined || had.minute === null || Math.abs(own.said!.value - had.minute) <= 20)) return add(had, i, { side: false })
      // ("Hesitated on the long at 9:05, got in late at 9:09": he was slow, and in it.)
      const slow = had !== null && !had.took && (into.side === null || into.side === had.side) && !anew && !had.ran && had.after === null && beat.sentence <= beats[had.last]!.sentence + 1
        && ((own === undefined && !beat.opens) || time === null || had.minute === null || Math.abs(time - had.minute) <= 20) && !(into.log && time !== null && had.minute !== null && Math.abs(time - had.minute) > 5 && LOGGED.test(s.replace(PRAISED, '')) && !/ (?:late|finally|eventually|anyway|anyways|still|chased|then) /.test(s)) && !(own !== undefined && had.minute !== null && own.said!.value !== had.minute && / (?:the|that|another) #t (?:one|long|short|setup|trade) /.test(s)) && !(far !== undefined && had.price !== null && far !== had.price && / (?:the|that|another) #p (?:one|long|short|setup|trade) /.test(s)) && SLOW.test(beats[had.cue]!.s) && ![had.cue, ...had.says].some((n) => OUTRIGHT.test(beats[n]!.s))
      if (had && !had.took && !(had.let >= 2 && isLetGo(had) && !slow)) {
        if (slow) now = null
        const one = start(true, i)
        if (slow) one.beats.push(...had.beats)
        one.side = into.side ?? (had.sure >= 1 ? had.side : null)
        one.sure = into.side ? 3 : had.sure
        // ("9:40 long / 10:20 long, first won, second lost": this line has a time of its own.)
        if ((into.side === null || into.side === had.side) && !(beat.opens && beat.stamp !== null && had.minute !== null && beat.stamp !== had.minute && HEADED.test(s))) [one.minute, one.timed, one.price] = [had.minute, Math.min(had.timed, 1), had.price]
        one.plain = !into.log || CLICKED.test(beats[i + 1]?.s ?? '')
        one.log = into.log
        add(one, i)
      }
      // "Because i was long": the one he has just told.
      else if (/(?<![^ ])(?:because|since|cause|from when|when|while) (?:\w+ ){0,2}?(?:was|am|im|still)(?![^ ])/.test(s) && told.some((other) => other.took && other.side === into.side)) return
      // "Bought the open, bought the first dip": one after another.
      else if (had?.took && !had.closed && into.of !== '' && had.of !== '' && into.of !== had.of && beat.sentence === beats[had.cue]!.sentence && had.cue === i - 1) {
        const one = start(true, i)
        ;[one.side, one.sure, one.plain, one.of] = [into.side ?? had.side, 3, true, into.of]
        add(one, i)
      }
      else if (had?.took && !had.closed && into.side === null) add(had, i)
      // "Sold it at 5071" out of a long, "i took the short there" of the one just told.
      // ("Sold one at 21410 / sold the other at 21432": and out of what was left of it.)
      else if (had?.took && (!had.closed || THE_REST_OUT.test(s) || ((ANOTHER_OUT.test(s) || (PIECE_OUT.test(s) && !GETS_FLAT.test(beats[i + 1]?.s ?? ''))) && ONE_OUT.test(beats[had.last]!.s))) && into.exits && into.side !== had.side) { had.closed = true; add(had, i, { side: false }) }
      else if (had?.took && !anew && !(!into.log && ((own !== undefined && (had.closed || (had.minute !== null && Math.abs(own.said!.value - had.minute) > 5))) || (into.of !== '' && had.of !== '' && into.of !== had.of && had.closed))) && (into.side === null || into.side === had.side) && had.last >= i - 3 && !(into.log && had.closed) && !(beat.stamp !== null && beat.opens) && (had.closed ? beat.sentence === beats[had.last]!.sentence && !into.log : true) && !(into.priced && had.price !== null)
        // ("9:40 long, 10:05 long, 10:31 short, all green": each at its own time.)
        && !(into.log && own !== undefined && had.minute !== null && Math.abs(own.said!.value - had.minute) > 5 && LOGGED.test(s) && !/ (?:still|same|in|out|held|holding) /.test(s))) add(had, i)
      else {
        const one = start(true, i)
        one.side = into.side ?? (had && !had.took ? had.side : null)
        one.sure = into.side ? 3 : 0
        // (Under "took:" a side and a time say it, and so does "clicked" behind them.)
        one.plain = !into.log || (lists === 'took' && headed >= 0 && beat.para <= listTo) || CLICKED.test(beats[i + 1]?.s ?? '')
        one.log = into.log
        add(one, i)
        // "Third time long 4979", "again at 9:50": the side of the one before.
        if (one.side === null && anew) [one.side, one.sure] = [told.filter((other) => other !== one).at(-1)?.side ?? null, 0.5]
      }
      // "Took the 8:50 long for 14 and the 9:35 short for 9".
      const mine = now as Open | null
      if (mine?.took) {
        if (theirOne && mine.minute === null) mine.minute = theirOne.at
        if (into.of !== '') mine.of = into.of
        closing(mine, s, beat, planned(i))
        if (lostAll === beat.sentence) [mine.closed, mine.outcome] = [true, 'loss']
        for (let n = 0; n < again; n++) {
          mine.closed = true
          told.push({ ...mine, beats: [i], says: [i], outcome: null, closed: false })
        }
      }
      return
    }
    // A log line, and then that he never was in it: "9:20 short off pdh, missed it".
    // (Not where he goes on to say how it ended: "long 7304, hesitated, out 7311".)
    // ("9:05 long, +40 ticks, missed it" too: what it would have made him.)
    if (here?.took && !here.closed && own !== undefined && here.last === i - 1 && ahead!.sentence === beat.sentence && ONE_MORE_TIME.test(s) && / (?:ones?|longs?|shorts?|another) /.test(s) && here.minute !== null && Math.abs(own.said!.value - here.minute) > 2) {
      const one = start(true, i)
      ;[one.side, one.sure, one.plain, one.minute, one.timed] = [word ?? here.side, word ? 3 : here.sure, true, own.said!.value, 4]
      add(one, i)
      return
    }
    // ("Long at 9:05. short at 9:15 would have been better" is said of the other one.)
    // ("Nice long at 10:13, tp. missed the 10:27 long": by its time that is another one.)
    const elsewhen = here !== null && here.minute !== null && own !== undefined && word !== null && Math.abs(own.said!.value - here.minute) > 2 && byItsTime(s)
    if (here?.took && !elsewhen && !((here.closed || here.tallied) && /^ (?:(?:and|but|the|my|then) )*(?:second|third|fourth|fifth|last|next|other|2nd|3rd|4th) (?:one|trade|setup) /.test(s)) && here.log && (!here.closed || (here.tallied && NOT_IT.test(s))) && gone === 2 && !(word !== null && here.side !== null && word !== here.side) && !outLater(i) && !manages(s) && !(next?.sentence === beat.sentence && HELD_ON.test(next.s)) && !onEntry && !NOTHING.test(s) && !/(?<![^ ])(?:without me|by the time|left|chas\w+|late|gone|maxed out|locked out|done|finished|(?:platform|pc|computer|laptop|internet|wifi|charts?|broker) \w+|i needed|while i \w+|should\w* .*|could\w* .*)(?![^ ])/.test(s) && !STOPPED.test(s) && !ENDED.test(s)
      && (beat.sentence <= beats[here.cue]!.sentence + 1 || (beat.para === beats[here.cue]!.para && beat.sentence <= beats[here.cue]!.sentence + 4 && /(?<![^ ])(?:nerve|guts|balls|courage|click(?:ed)?|trigger)(?![^ ])/.test(s)))) {
      told.splice(told.indexOf(here), 1)
      here.took = false
      asFarAsMade(here)
      here.there = 1
      here.let = 2
      here.cue = i
      here.plain = true
      add(here, i)
      return
    }
    // "Hesitated a bit on entry / +9": slow, and in it.
    if (here?.took && !here.closed && onEntry && own === undefined) { add(here, i, { side: false }); return }
    // ("Took the 9:42 long, +12", and on the next line "pdh sweep short at 10:05".)
    const ownLine = !!here?.took && there && beat.opens && own !== undefined && word !== null && here.minute !== null && Math.abs(own.said!.value - here.minute) > 2 && NAMED_ONE.test(s)
    const other = named || ownLine || !!here?.took && there && ((word !== null && here.side !== null && word !== here.side && /(?<![^ ])(?:was|gave|theres|there|real|showed|came|had|printed|made|opposite|missed|passed|skipped)(?![^ ])/.test(s)) || (anew && (own !== undefined || LOW_SWEPT.test(s) || HIGH_SWEPT.test(s))))
    if (here?.took && other && !STOPPED.test(s)) here.closed = true
    // "In the trade i was anxious": he is in one, whichever it is.
    if (/(?<![^ ])(?:in|during|through) (?:the|my|that) (?:whole )?(?:trade|position|long|short)(?![^ ])/.test(s) && gone === 0 && !(here?.took && !here.closed)) {
      done()
      now = fresh(true, i)
      add(now, i, { side: false })
      return
    }
    // A word on the trade he told, and no setup of its own: "long 7306 out 7311, hesitated on the entry".
    if (here?.took && gone > 0 && own === undefined && far === undefined && !(anew && !manages(s)) && (manages(s) || (word === null && !there && beat.para === beats[here.last]!.para))) {
      add(here, i, { side: false })
      if (!here.closed) closing(here, s, beat, planned(i))
      return
    }
    if (gone > 0 && manages(s.replace(/ wait(?:ed|ing) (?:for|on) (?:\w+ ){0,2}?confirmation(?= )/, ' _ ')) && (!here || here.took) && !(PART_ALONE.test(s) && (own !== undefined || (!here && counted === null && !told.some((one) => one.took))) && !(next !== undefined && next.sentence === beat.sentence && THEN_GOT.test(next.s))) && !/(?<![^ ])(?:stop|size) (?:was |is |would |too |looked )/.test(s)) return
    if (here?.took && !here.closed) {
      const ends = STOPPED.test(s) || ENDED.test(s)
      // While he is in one, another is let go only where he says so of one more: "passed on the second one".
      // ("Took the 9:05 long, the 9:40 one i skipped": by its time it is another one.)
      const later = own !== undefined && here.minute !== null && Math.abs(own.said!.value - here.minute) > 2 && /(?<![^ ])(?:the|that|another) (?:#t (?:one|setup|trade|long|short)|(?:one|setup|trade|long|short) (?:at |around )?#t)(?![^ ])/.test(s)
      if (!(gone === 2 && !ends && (anew || later || (word !== null && word !== here.side)))) {
        if (ends || !here.beats.length || gone < 2 || !there) {
          add(here, i, { side: false })
          closing(here, s, beat, planned(i))
          return
        }
      }
    }
    if (here?.took && here.closed && !anew && (gone < 2 || (word === null && far === undefined && own === undefined && WENT_ON.test(s)))) {
      // What he says of the one he is out of: how it went, how far it would have gone.
      // ("10:04 short, small, +4 / wanted the 10:20 short but froze", "... and 10:16 long, order never hit".)
      const more = !elsewhen && (STOPPED.test(s) || ENDED.test(s))
      const another = elsewhen || other || (word !== null && here.side !== null && there && /(?<![^ ])(?:was|is|the|a|there|had)(?![^ ])/.test(s) && word !== here.side) || (beat.stamp !== null && beat.stamp !== beats[here.last]!.stamp && there && !left) || /(?<![^ ])(?:the|a) (?:better|real|next|best|clean|cleaner|good|bigger) (?:one|setup|trade) (?:showed|came|set up|was|printed|hit)(?![^ ])/.test(s)
      if (more || !another) {
        if (beat.para === beats[here.last]!.para || more || left) { add(here, i, { side: false }); closing(here, s, here.atStop === true && ONLY_ITS_FIGURE.test(s) ? beat : undefined) }
        return
      }
    }
    // Somebody else took it, and he says of himself that he did not.
    if (gone === 2 && !there && !here && theirs && beat.sentence <= theirs.sentence + 2 && !NOT_THERE_AT_ALL.test(s)) {
      const one = start(false, i)
      ;[one.side, one.sure, one.there, one.let, one.plain] = [theirs.side, 3, 1, 2, true]
      if (theirs.at >= 0) [one.minute, one.timed] = [theirs.at, 3]
      theirs = null
      add(one, i)
      return
    }
    // "Today was the same, 8:38": what he keeps doing, once more.
    if (/(?<![^ ])(?:today|this morning) (?:was |is |its |it was )?(?:the |another |again |no )*(?:same|different|one|again)(?![^ ])/.test(s) && scopes.slice(0, i).includes('talk') && /(?<![^ ])(?:miss|missing|missed|late|hesitat\w*|wait|froze|freeze)(?![^ ])/.test(beats.slice(0, i).map((other) => other.s).join(' '))) {
      const one = start(false, i)
      ;[one.side, one.sure, one.there, one.let, one.plain] = [keeps, keeps ? 3 : 0, 1, 2, true]
      add(one, i)
      return
    }
    const back = known(s, beat, told, here)
    // ("Wanted the 10:16 long but froze. the 10:24 long went 30 without me": by its time it is another one.)
    const notThat = back !== null && back.minute !== null && own !== undefined && word !== null && Math.abs(own.said!.value - back.minute) > 2 && byItsTime(s)
    if (back && !notThat && (back !== here || LEFT.test(s))) {
      add(back, i, { side: back.sure < 3 })
      return
    }
    if (!there && gone === 0 && !dithers && !left && !here) {
      if (own) said = { value: own.said!.value, at: i }
      return
    }
    // "Missed longs at 9:05, 9:40 and 10:15", "missed the 9:05 and 9:40 longs": one at each time.
    if (here && !here.took && own !== undefined && isLetGo(here) && here.last === i - 1 && ahead!.sentence === beat.sentence && ONE_MORE_TIME.test(s) && here.minute !== null && Math.abs(own.said!.value - here.minute) > 2 && !/(?<![^ ])(?:between|from|since|till|until)(?![^ ])/.test(ahead!.s)) {
      if (here.side === null && word !== null) [here.side, here.sure] = [word, 3]
      const one = start(false, i)
      ;[one.side, one.sure, one.there, one.let, one.plain, one.minute, one.timed, one.when] = [word ?? here.side, word ? 3 : here.sure, 1, 2, true, own.said!.value, 4, true]
      add(one, i)
      return
    }
    // Which one it is about.
    let one = here && !here.took ? here : null
    if (one && (gone > 0 || there) && isLetGo(one)) {
      const other = (word !== null && one.sure === 3 && word !== one.side) || (time !== null && one.minute !== null && Math.abs(time - one.minute) > 5 && there && (beat.stamp === null || anew || word !== null) && one.let >= 2 && (one.timed >= 3 || beat.stamp !== null) && !SO_FAR.test(s) && !(left && !anew))
        || (anew && there && one.let >= 2 && !/(?<![^ ])(?:too|also) $/.test(s) && !/(?<![^ ])(?:in the |every |split |a |one |for a )second(?![^ ])/.test(s) && beat.sentence !== beats[one.cue]!.sentence && !WHY_AGAIN.test(s))
        || (anew && there && one.ran)
        // "Missed a trade at 9:40", and later "missed longs at 9:05 and 10:15": no one is missed at two times.
        || (gone === 2 && one.let >= 2 && own !== undefined && one.minute !== null && Math.abs(own.said!.value - one.minute) > 5 && beat.sentence !== beats[one.cue]!.sentence && MISSED_AT.test(s))
        // "Pretty short at the open, passed, ugly short at 9:45".
        || (one.let >= 2 && there && own !== undefined && one.cue !== i && one.minute === null && one.sure === 3 && /^ (?:and |then )*(?:a |an |the |another )?(?:\w+ )?(?:long|short) (?:at|off|from) /.test(s))
        // "Missed a long at 9:04. missed another at 9:40", "passed on the long at 7304, passed on the long at 7331".
        || (one.let >= 2 && gone === 2 && one.cue !== i && (NEW_ONE.test(s) || (far !== undefined && one.price !== null && Math.abs(far - one.price) > 200 && /(?<![^ ])(?:missed|skipped|passed on|let|didnt take) (?:the|that)(?![^ ])/.test(s))))
      if (other) one = null
    }
    // "Stopped on the 8:50 short. after that the 9:25 long went without me": the one he only spoke of is not it.
    if (one && !isLetGo(one) && gone === 2 && word !== null && one.sure === 3 && one.side !== null && word !== one.side && /(?<![^ ])(?:missed|skipped|passed on|let|didnt take|never took|watched|watching) (?:[\w#]+ ){0,3}?(?:long|short)(?![^ ])/.test(s)) one = null
    // "The long at 9:05 worked. there was a short later but i was done": one more, on the other side.
    if (one && !isLetGo(one) && there && word !== null && one.sure === 3 && one.side !== null && word !== one.side && beat.sentence !== beats[one.cue]!.sentence && /^ (?:(?:and|but|then|later|also|after that) )*(?:there (?:was|is)|theres|saw|had) (?:a|an|another|one more|also a) (?:[\w#]+ ){0,3}?(?:long|short) /.test(s)) one = null
    // "10:08 long, order never hit / hesitated on the 10:14 long".
    if (one && elsewhen && one.sure === 3 && one.cue !== i && (gone > 0 || there) && (isLetGo(one) || (one.let === 0 && one.dithers === 0))) one = null
    // "9:05 long 12 points / 9:40 short froze": a line of its own in a log, with its own time and side.
    if (one && !isLetGo(one) && one.minute !== null && one.sure === 3 && time !== null && word !== null && Math.abs(time - one.minute) > 5 && beat.sentence !== beats[one.cue]!.sentence && LOG_LINE.test(s)) one = null
    // "Wanted to buy at 9:05 but was too nervous": the one he wanted.
    if (!one && wanted && gone === 2 && !there && sideWord(beats[i - 1]!.s) !== null) {
      one = start(false, i)
      ;[one.there, one.let, one.plain] = [1, 2, true]
      add(one, i - 1)
      add(one, i)
      return
    }
    if (!one) {
      // A setup begins where price comes to something, or where he says that he let one go.
      if (own) said = { value: own.said!.value, at: i }
      if (NOTHING.test(s)) return
      if ((gone === 1 && !there && /(?<![^ ])(?:while i (?:was|had|sat|went)|(?:had|needed|went) to (?!wait|see)\w+)(?![^ ])/.test(s)) || (!there && !/(?<![^ ])(?:missed|skipped|passed on|let (?:it|that|one|this) go|late|hesitated|froze|didnt (?:take|click)|one i|(?:second|third|fourth|next|last) time|almost|nearly|too \w+ to|could have|couldve|should have|shouldve)(?![^ ])/.test(s) && gone === 2) || (dithers && !there)) off = i
      if (!there && (gone < 2 || off === i)) return
      one = start(false, i)
      if (!there && (NEW_ONE.test(s) || own !== undefined || whenOnly(beat, beats[i + 1]) || /(?<![^ ])(?:(?:the|a) (?:second|third|next|other|last)(?: one)?|(?:second|third|fourth|next|last) time)(?![^ ])/.test(s))) one.there = 1
      // "The short is there too", "later another one": as the one before it, where he says no side.
      const before = told.at(-1)
      if (before && before.price !== null && /(?<![^ ])same (?:level|spot|price|line)(?![^ ])/.test(s)) one.price = before.price
      if (word === null && anew && before && !before.took && !LOW_SWEPT.test(s) && !HIGH_SWEPT.test(s)) [one.side, one.sure] = [before.side, before.sure === 3 && !/(?<![^ ])(?:second|third|next|other)(?![^ ])/.test(s) ? 2.5 : 0.5]
      if (word === null && before?.took && /(?<![^ ])(?:same|again)(?![^ ])/.test(`${s}${beat.sentence === beats[i + 1]?.sentence ? beats[i + 1]!.s : ''}${beats[i - 1]?.stamp === beat.stamp && beat.stamp !== null ? beats[i - 1]!.s : ''}`) && !LOW_SWEPT.test(s) && !HIGH_SWEPT.test(s)) [one.side, one.sure] = [before.side, 2.5]
      else if (word === null && before?.took && /(?<![^ ])(?:second|third|fourth|another|next|last) (?:entry|chance|shot|try|opportunity|leg|push|time)(?![^ ])|(?<![^ ])the (?:second|third|fourth|next) (?:one )?(?:which |that |and |but |i |$)/.test(s)) [one.side, one.sure] = [before.side, 0.5]
    }
    // "Swept the low at 9:55 / 10:16 short, froze": the way in is where that line says.
    if (one.cue !== i && !isLetGo(one) && one.sure < 3 && beat.opens && beat.stamp !== null && HEADED.test(s) && beat.sentence !== beats[one.cue]!.sentence) [one.minute, one.timed] = [beat.stamp, 5]
    if (there) one.there++
    // "Passed on the long at 9:31 and the short at 10:05": both.
    const prior = told.at(-1)
    if (gone === 0 && prior && !prior.took && prior !== one && prior.last === i - 1 && sideWord(beats[i - 1]!.s) && beats[i - 1]!.sentence === beat.sentence && /^ (?:and |or |then |plus )*(?:the|a|an|another|one)? ?(?:[\w#]+ )?(?:long|short) /.test(s)) one.let = 2
    if (gone > one.let) [one.let, one.cue] = [gone, i]
    // ("Two setups today, 9:40 long and 10:20 short": told from here on.)
    else if (one.cue !== i && !one.took && one.let === 0 && one.side === null && one.minute === null && word !== null && own !== undefined) one.cue = i
    // "Pdh short at 9:50 and gap long at 10:15 both ran without me": the one before it as well.
    if (gone === 2 && loose.length > 0 && / both (?:\w+ )?(?:without me|got away)(?![^ ])/.test(s)) for (const other of loose.splice(0)) if (beats[other.cue]!.sentence === beat.sentence && !told.includes(other)) {
      ;[other.there, other.let, other.plain] = [1, 2, true]
      told.push(other)
    }
    if (gone === 2) one.plain = true
    if (whenOnly(beat, beats[i + 1])) one.when = true
    if (dithers || (left && order)) one.dithers++
    if (left && (one.there > (there ? 1 : 0) || one.let > 0)) one.ran = true
    add(one, i)
    // ("9:42 long, didnt take it / 10:08 long, didnt take it / both went 30": so far each of them.)
    if (/^ (?:(?:and|they|of course) )*both (?:of them )?(?:ran|went|did|made|moved|dropped|paid|worked)(?= )/.test(s)) {
      const far = ranIn(beat, true)
      const before = told.findLast((other) => other !== one)
      if (far && before && !before.took && isLetGo(before) && before.after === null) before.moves.push(far)
    }
  })
  done()
  // "Shouldve been 3 for 3 but i skipped the last one", and under it which that was.
  const nameless = told.filter((one) => !one.took && one.side === null && one.minute === null && one.price === null && one.beats.some((n) => /(?<![^ ])(?:the|my) (?:first|second|third|last|other|best) (?:one|trade|setup)(?![^ ])/.test(beats[n]!.s)))
  for (const one of nameless) if (told.some((other) => !other.took && other.side !== null && isLetGo(other) && other.cue > one.cue && beats[other.cue]!.para <= beats[one.cue]!.para + 5)) told.splice(told.indexOf(one), 1)
  // "Both on the same level", "same line twice".
  if (beats.some((beat, i) => scopes[i] === 'his' && /(?<![^ ])(?:both|two|#n|same) (?:\w+ ){0,4}?(?:same )?(?:level|line|price|spot)(?: twice| again)?(?![^ ])/.test(beat.s) && /(?<![^ ])(?:both|twice|#n)(?![^ ])/.test(beat.s) && / same /.test(beat.s))) {
    const missed = told.filter((one) => !one.took)
    const price = missed.find((one) => one.price !== null)?.price ?? null
    for (const one of missed) one.price ??= price
  }
  // "Three losses, all of them longs. bought the open, bought the first dip": as many as he says, where he tells fewer.
  const taken = told.filter((one) => one.took)
  const many = counted as { count: number; side: Direction | null; at: number } | null
  // ("2 wins today", and three trades under it: which two it does not say.)
  if (many && byCount.length !== many.count) for (const one of byCount) [one.closed, one.outcome] = [false, null]
  for (const one of unsaid) if (!one.closed) one.alike = true
  if (many) {
    const same = taken.length > 0 && taken.every((one) => one.side === taken[0]!.side) ? taken[0]!.side : null
    const all: Direction | null = many.side ?? same ?? allOf(beats, scopes)
    for (const one of taken) if (one.side === null) one.side = all
    // (Those of them let go are of that number: "two longs, 9:27 and 10:36. missed both".)
    const had = taken.length + told.filter((one) => !one.took && one.cue > many.at && (one.several !== undefined || one.placed === true)).length
    if (had < many.count && all) for (let n = had; n < many.count; n++) told.push({ ...fresh(true, many.at), side: all, sure: 3, beats: [many.at], says: [many.at], plain: true })
  }
  // "Missed two longs today": those of them he tells nowhere. On a day he took none, the ideas that worked are let go too.
  if (sat && !taken.length) counts.push(...worked)
  for (const { count, side, at, both } of counts) {
    const have = told.filter((one) => !one.took && isLetGo(one) && (side === null || one.side === null || one.side === side)).length
    // What he says of them all ("froze on both", "both off the london low", "because of the news"), and how far each went ("one ran 40, the other 25").
    const about = both ? [at - 1, at] : [at]
    const went: Move[] = []
    for (let n = at + 1; n < beats.length && n <= at + 4; n++) {
      const next = beats[n]!
      const why = JUST_WHY.test(next.s)
      if (scopes[n] !== 'his' || next.para > beats[at]!.para + (why ? 1 : 0) || timeIn(next) !== null || told.some((one) => one.beats.includes(n))) break
      const [all, each] = [OF_ALL.test(next.s) || why, EACH_WENT.test(next.s)]
      if (next.sentence !== beats[at]!.sentence && !all && !each) break
      about.push(n)
      if (each) went.push(...ranEach(next))
    }
    const moves = about.filter((n) => n > at).flatMap((n) => (OF_ALL.test(beats[n]!.s) ? ranIn(beats[n]!, true) ?? [] : []))
    const words = about.map((n) => beats[n]!.s).join('')
    const said = whyIn(words)
    const why = said === 'choice' ? noneWhy ?? said : said ?? noneWhy
    for (let n = have; n < count; n++) told.push({ ...fresh(false, at), side, sure: side === null ? 0 : 3, beats: about, says: about, plain: true, there: 1, let: 2, moves: went.length === count ? [went[n]!] : moves, another: true, ...(why ? { why } : {}) })
  }
  // "The market gave a long at 8:33, gave a short at 9:18. i was in the long, not in the short": when each of them was.
  const about = new Set(told.flatMap((one) => one.beats))
  for (const one of told) if (one.minute === null && one.side !== null && one.sure === 3) {
    // ("The setup came at 9:57, short off the breaker".)
    const ahead = beats[one.cue - 1]
    if (ahead && ahead.sentence === beats[one.cue]!.sentence && scopes[one.cue - 1] === 'his' && / (?:setup|entry|signal|trigger|chance) (?:(?:came|was|showed|showed up|hit|fired|formed|printed) )*(?:at |around )?#t $/.test(ahead.s)) {
      one.minute = timeIn(ahead) ?? ahead.stamp
      continue
    }
    const seen = beats.findLast((beat, i) => i < one.cue && i >= one.cue - 6 && scopes[i] === 'his' && !about.has(i) && sideWord(beat.s) === one.side && /(?<![^ ])(?:gave|showed|came|set up|there was|was there|at #t)(?![^ ])/.test(beat.s) && beat.words.some((word) => word.said?.kind === 't'))
    // ("A long at 9:27 and a short at 10:36": of the two, the time behind its own side.)
    const both = beats.findLast((beat, i) => i < one.cue && i >= one.cue - 3 && scopes[i] === 'his' && !told.some((other) => other !== one && other.beats.includes(i)) && new RegExp(` ${one.side} (?:(?:at|around|about) )?#t `).test(beat.s))
    const at = both ? both.words.findIndex((word) => word.w === one.side) : -1
    one.minute = seen?.words.find((word) => word.said?.kind === 't')?.said?.value ?? (at >= 0 ? both!.words.slice(at).find((word) => word.said?.kind === 't')?.said?.value ?? null : null)
  }
  for (const one of told) if (!one.took && (offs.has(one.cue) || one.says.some((i) => offs.has(i)))) one.scared = true
  for (const one of told) [one.sided, one.ended, one.plain, one.after] = [one.sure >= 2.5, one.closed, one.plain || one.closed, farthest(one.moves.map((move) => signedFor(one.side, move.points, move.before, move.behind)))]
  // "Missed one today", where he tells of others: which of them it is he does not say. "Missed a trade at 9:40": the one he told at that time.
  const others = (one: Open): boolean => told.some((other) => other !== one && !other.took && (one.minute === null || (other.minute !== null && Math.abs(one.minute - other.minute) <= 5 && !(other.when && told.indexOf(other) > told.indexOf(one)))))
  const only = told.filter((one) => one.took)
  if (only.length === 1 && only[0]!.side === null && only[0]!.outcome !== null && ONE_TRADE.test(beats[only[0]!.cue]!.s) && beats[only[0]!.cue]!.words.find((word) => word.said?.kind === 'n')?.said?.value === 1) only[0]!.unsided = true
  for (const one of told) if (one.took && one.outcome !== null && one.endedIn && lines[beats.indexOf(one.endedIn)] === lines[one.cue]) one.own = true
  return { beats, scopes, told: told.filter((one) => one.took ? one.side !== null || one.plain : one.side !== null || (one.there > 0 && !(one.when && others(one)))).sort((a, b) => Math.min(...a.beats, a.cue) - Math.min(...b.beats, b.cue)) }
}

/** The line of his that each clause stands in. */
function lineOf(beats: readonly Beat[], toks: readonly Tok[]): number[] {
  let line = 0
  let k = 0
  return beats.map((beat) => {
    for (; k < beat.t0 + 1; k++) if (toks[k]!.lineFirst) line++
    return line
  })
}

/** The time a clause names, and not the one that stands in front of its line. */
const timeIn = (beat: Beat): number | null => beat.words.find((one) => one.said?.kind === 't' && !(one === beat.words[0] && beat.stamp === one.said.value))?.said?.value ?? null

/** Told on after a plan in one breath, and no plan: "by the time im done thinking its up 30". */
const BREAKS_PLAN = rx('by the time|(?:its|it is|price is) (?:already )?(?:up|down|at) #n.*|already|and im not in|not in')
const NEW_ONE = /(?<![^ ])(?:missed|skipped|passed on|let|didnt take|froze on|hesitated on) (?:a|an|another|one more|the (?:same|next|second|third|other)|(?:a|the|another) \w+ (?:long|short))(?![^ ])(?! (?:lot|bit|few|good|great|chance|ton|beautiful|clean|#n))/
const HIM_AT = rx('sat down|looked up|got back|came back|come back|back at|got home|woke|at the desk|its #t (?:now)?|now|when i|i was|gone|checked|sitting|measured|update|noticed|saw it at|got to')
const THERE_AT = rx('touched|took|takes|taken|swept|hit|tapped|triggered|tagged|reached|got there|came|comes|went at|dropped|rejects?|rejected|bounced?|setup|set up|sweep|gap|block|breaker|entry|formed|printed|pattern|low|lows|high|highs|one|it was')
/** Said of all of them, or of each by itself: "both ran 40", "one ran 40 the other one 25". */
const OF_ALL = rx('both|all|each|every')
/** "Froze", "too scared again": nothing but why, right behind them. */
const JUST_WHY = /^ (?:(?:and|but|i|just|was|were|got|im|again|bc|because|cuz|honestly|straight up) )*(?:froze(?: up)?|hesitated|scared|afraid|(?:too|so) (?:scared|nervous|slow|hesitant)|(?:chickened|pussied|bitched|wimped|punked) out|no (?:balls|guts|nerve|conviction|confidence)|(?:doubted|second guessed) (?:it|them|myself)|couldnt (?:click|press|pull the trigger)|didnt trust (?:it|them|myself))(?: (?:again|today|as usual|like always|(?:every|each) time|on (?:it|them|all of them|both(?: of them)?|every one)|both times|to (?:click|take|press)(?: (?:it|them))?))* $/
const EACH_WENT = /^ (?:(?:and|the|then|i think) )*(?:(?:first|second|third|other|last) )?(?:one|first|second|third|other|last)(?: one)? (?:(?:ran|went|did|made|moved|paid|gave|was good for|wouldve been|only|like|about) )*#n(?![^ ])/
const SCARED = rx('scared|afraid|fear|fearful|nervous|terrified|chickened')
const FROZE = rx('froze|frozen|hesitated|hesitating|hesitation|hesitant')
/** He says it as his own doing: "skipped both", "glad i did". */
const LEFT_IT = rx('skipped|passed (?:on|up)|sat (?:out|through)|on purpose|glad i|happy i')
const COUNTED = /^ (?:(?:and|traded|so|ok|today|i|had|we|well|only|just|about|like|took|was|it|a|of|day) )*#n (?:(?:quick|small|dumb|bad|good|of|them|separate|full|little) )*(?:trades?|loss(?:es)?|losers?|wins?|winners?|entries|longs|shorts|scalps|stops)(?= )(?! (?:a |per |max|limit|is|are|rule|before|in june|this|(?:that |which )?(?:i|ive) (?:just |even |also )?(?:missed|skipped|passed|let|didnt|never|shouldve|couldve|wanted|sat|was too)))/
/** "2 losers today": how each of them ended. ("1 win 1 loss", "3 trades 2 wins" say not which, and "1 win already" is of those before.) */
function countsAll(s: string): Told['outcome'] {
  const [lost, won] = [/ (?:loss|losses|losers?) /.test(s), / (?:wins?|winners?) /.test(s)]
  return lost === won || / (?:trades?|entries|already|so far|#n (?:.* )?#n) /.test(s) ? null : lost ? 'loss' : 'win'
}
/** Between a log line and what it made: "half size", "waited for it", "good fill". */
/** "+20, im done", "-9. waited for the next one": what the trader did with the rest of the day. */
const AFTER_IT = /^ (?:(?:and|so|then|now|i) )*(?:(?:im|am|call(?:ed|ing)? it) )?(?:done|finished|a day)(?: (?:for (?:the day|today|now|the morning|the week)|now|today|trading|with (?:it|today)|here|after (?:that|this)))* $|^ (?:(?:and|so|then|i|now) )*wait(?:ed|ing) (?:for|on) (?:the next|another) (?:one|setup|trade)(?![^ ])/
/** "Caught most of the short", "got the first half of the long". */
const PART_OF = /(?<![^ ])(?:caught|got|took|had|held|nailed|rode) (?:(?:only|just|about|like) )?(?:(?:the|a) )?(?:(?:first|second|last|final|big|good|nice|small|whole|best|top|bottom) )?(?:most|half|part|piece|leg|push|bulk|chunk|meat|bit|middle|all) (?:of|on) (?:the|that|my) (long|short) $/
/** "Got my 20 points". */
const GOT_MINE = /^ (?:(?:and|then|i) )*(?:got|took|made|banked|caught|grabbed) (?:my|the|a (?:quick|easy|nice)) #n(?: (?:points?|pts?|ticks?|handles?))?(?: (?:and|out|on it|done|then|im))* $/
/** "6 points of heat then tp", "had 12, gave it back, be": how it stood on the way, which only one who is in it knows. */
const UNDERWAY = /^ (?:(?:i|and|then|but|just|only|was|took|had|got|with|about|like|some|a|little|bit|lot|of|no|zero|barely|any|to|sit|through|sat|#n|points?|pts?|ticks?|handles?) )*(?:heat|drawdown|had (?:about |like )?#n(?: (?:points?|pts?|ticks?|handles?))?|gave (?:it|some|most|all)(?: of it| all)? back) $/
/** "Theo short at 10:21 stopped, i was in the same one". */
const SAME_AS_THEIRS = /^ (?:(?:and|but|then|so|well) )*i (?:(?:just|also|actually) )?(?:(?:took|grabbed|caught|got|traded|entered) (?:the )?same (?:one|trade|thing|long|short)|was in (?:it|that one|that trade|the same (?:one|trade|thing)))(?: too| as well| also)? $/
/** "10:17 long, clicked, 15 points". */
/** "Bought another at 6899", in one already. */
export const BOUGHT_MORE = / (?:bought|sold|shorted|longed|got|grabbed) (?:another|one more|some more|two more|more)(?: (?:one|cons?|contracts?|micros?))?(?: (?:at|#p|#t|here|there|lower|higher|again))*(?: (?:on|off|at) (?:the|a) (?:retest|dip|pullback|lows?|highs?|way (?:up|down)|second (?:tap|touch|push)))?(?: (?:at|#p|#t))* $/
/** "Sold 1 at 6912 / sold 1 at 6920": the second of them is a short only where the next words get out of it again. */
const PIECE_OUT = / sold (?:one|two|#n)(?: (?:cons?|contracts?|micros?|more|mes|mnq|es|nq))?(?: (?:at|for|#p|#t|#n|points?|pts?|ticks?))* $/
const GETS_FLAT = /^ (?:(?:and|then|i|got|was|#t) )*(?:covered|bought|closed|stopped|out|tp|flat|sl) /
const A_RULE = / i (?:dont|never) (?:short|long|trade|take|buy|sell|touch|do) /
/** "Nq was green", "shorts got squeezed": of the market, or of everybody on the other side. */
const BEEN = '(?:(?:all|just|really|then|even|probably|was|were|is|are|got|getting|closed|opened|went) )+'
const OF_THE_MARKET = new RegExp(` (?:es|mes|nq|mnq|ym|spy|qqq|vix|dxy|markets?|tape|futures|candles?|bars?|indices|semis|tech|everyone|everybody|people|friends?|buddy) ${BEEN}(?:green|red|flat|squeezed|trapped|cooked|smoked|wrecked|stopped|killed|burned|run over|rekt|destroyed|crushed|punished|chopped|steamrolled) `
  + `|(?<! (?:my|both|all|two|three|the)) (?:shorts|longs|bears|bulls|sellers|buyers) ${BEEN}(?:squeezed|trapped|cooked|smoked|wrecked|killed|burned|run over|rekt|destroyed|crushed|punished|steamrolled) `)
const [THE_REST_OUT, ANOTHER_OUT, ONE_OUT] = [
  / (?:sold|bought|closed|covered) (?:the|my) (?:other|rest|last|second|third|final|runner|runners|remaining|half)(?: (?:one|half|cons?|contracts?|micros?|#n))*(?: back)?(?: (?:at|for|#p|#t|#n|points?|pts?|ticks?|up|here|there|be|out))* $/,
  / (?:sold|bought|closed|covered) (?:another|one more)(?: (?:one|half|con|contract|micro))?(?: back)?(?: (?:at|for|#p|#t|#n|points?|pts?|ticks?|up|here|there|be|out))* $/,
  / (?:sold|bought|closed|covered) (?:one|half|some|another|two|#n|the first)(?: (?:one|half|cons?|contracts?|micros?|of (?:it|them)))?(?: back)?(?: (?:at|for|#p|#t|#n|points?|pts?|ticks?|up|here|there|be|out))* $/
] as const
/** "Didnt hit target", "never got to my target": and how it ended is not said. */
const NOT_AT_TARGET = /^ (?:(?:and|but|it|i|just|so|price) )*(?:didnt|did not|never|almost|nearly|couldnt) (?:(?:quite|even|ever|get|got|hit|reach|reached|make|made|touch|touched|tag|tagged|come|came|fill|filled|to|it|at|all|the|my|full) )+(?:tp|target|targets)(?: (?:tho|though|by #n (?:ticks?|points?|pts?)))? $/
const CLICKED = /^ (?:(?:and|then|i|just|actually|finally|even) )*(?:clicked|pressed|got filled|filled|got in|pulled the trigger|sent it)(?: (?:it|this time|instantly|right away|finally|immediately|for once|today))* $/
/** "9:50 long, sl". */
const SL_ALONE = /^ (?:(?:and|then|got|my|full|was|hit) )*sl(?: (?:hit|again|smh|lol|tho|today))* $/
const AT_ITS_END = /^ (?:(?:and|then|finally|got|was|out|stopped|closed|closed it|at) )*(?:tp|tpd|sl|sl hit|hit sl|full sl|be|b e|breakeven|target hit|hit (?:my |the )?target|hit tp|tp hit|stopped|stopped out|worked) $/
/** "Low held, tp": of the market, and then what only one who is in it says. */
const LEVEL_HELD = /^ (?:(?:and|then|the|it|price|my) )*(?:low|lows|high|highs|level|gap|fvg|ob|block|zone|support|resistance|vwap|pdl|pdh|open|it) held(?: (?:nicely|perfectly|up|well))? $/
/** "Stop trailed to +8, tagged", "moved it to be, took me out". */
const STOP_STOOD = /^ (?:(?:i|and|then) )*(?:(?:stop|sl) (?:was |got )?(?:trailed|moved|brought|dragged|slid)|(?:trailed|moved|brought|dragged|slid) (?:my |the )?(?:stop|sl|it)) (?:up |down )?(?:to|at) (?:#n|be|b e|breakeven|even) $/
const STOP_CAME = /^ (?:(?:and|then|finally|got|was|it|stop|sl) )*(?:tagged|hit|taken out|knocked out|wicked out|stopped|stopped out|took me out|tagged me)(?: out)? $/
const NEUTRAL = /^ (?:(?:with|only|just|a|an|on|and|was|very|nice|good|great|perfect|solid|small|quick) )*(?:(?:half|full|quarter|small|smaller|tiny|min|max|normal|usual|less|#n)(?: (?:size|sized|cons?|contracts?|micros?|lots?|risk|one))?|waited(?: (?:for it|patiently))?|patient|patience|fill|entry|execution|scalp|small one|quick one) $/
const WATCHED = /^ (?:(?:and|but|so|i|we) )*(?:watched|was watching|stared)(?: (?:it|that|the|this)(?: \w+){0,4}| from(?: \w+)+|) $|(?<![^ ])wasnt in (?:it|that|on it)(?![^ ])/
/** "Missed 2 trades today", "both longs i let go", over the lines that tell them. */
const TOOK_IT = /(?<!(?:didnt|never|not|couldnt|shouldve|wouldve|have|nearly|almost) )(?<![^ ])(?:took|got|grabbed|caught) (?:it|that|this)(?: one)?(?![^ ])/
const GONE_HEAD = /^ (?:(?:the|my|todays|trades|setups|ones|what|that|longs|shorts|i|ive|both|all|few|other|#n) )*(missed|skipped|passed|let go|not taken|didnt take|didnt click|never took|watched)(?: (?:on|of|the|these|those|all|both|#n|clean|good|real|nice|trades|setups|ones|longs|shorts|today|this morning))* $/
/** "Didnt take any of these", "shouldve taken these", "wish i took both of these". */
/** "Setups that worked today, didnt take any". */
const ONES_THAT = /^ (?:(?:the|all|some|of|here|are|these|good|clean|nice|best) )*(?:setups|trades|longs|shorts|ones|plays|ideas)(?: (?!i )[a-z]+)* $/
const NONE_OF_THEM = /^ (?:(?:and|but|i|just|of course) )*(?:(?:didnt|did not|never) (?:take|took|get|got|click|catch|trade|touch) (?:any|either|one|a single one)|(?:took|got|caught) (?:none|neither)|(?:missed|skipped|passed on|sat out) (?:all|both|every one|everything|them all|them both))(?: of (?:them|these|those|it))?(?: (?:today|this morning|smh|lol|tho|though|again))* $/
/** "What i should have taken", "the ones i shouldve been in". */
const SHOULD_HAVE_TAKEN = /^ (?:(?:what|i|the ones?|trades|setups) )*(?:shouldve|should have|shoulda|couldve|could have) (?:taken|took|been in|had)(?: (?:today|these|those|this morning))* $/
const SHOULD_HAVE = /^ (?:(?:the|all|some|of|here|is|are|stuff|things|ones|trades|setups|longs|shorts) )*(?:what|that|which|ones|trades|setups|longs|shorts) i (?:shouldve|shoulda|should have|couldve|could have|wouldve|would have|wish i|wish i had|wish i wouldve) (?:just )?(?:taken|took|been in|clicked|gotten|got|traded)(?: (?:today|this morning|instead|smh|lol))* $/
/** "Everything i didnt take worked, 9:41 short, 10:15 short", "trades i didnt: 9:58 short": over what stands behind it on its own line too. */
const HEADS_ITS_LINE = /^ (?:(?:so|and|of course) )*(?:everything|every (?:one|trade|setup|long|short)|(?:(?:all|the|my|todays|other) )*(?:trades|setups|ones|longs|shorts|stuff|all)) (?:that |which )?i (?:didnt|never|missed|skipped|passed on|sat out|let go(?: of)?|shouldve|should have)(?: (?:take|took|taken|click|get|got|in))?(?: (?:today|this morning|worked|hit|ran|went|won|paid|of course|perfectly|was a winner|were winners))* $/
/** "Didnt take any of them", right under the list of somebody else: it closes that list. */
const NOT_THESE = /^ (?:(?:and|but|i|we|really|just|def|definitely|also) )*(?:(?:didnt|never|did not) (?:even )?(?:take|took|taken|click|clicked|get|got|follow|followed|copy|copied|trade|traded|touch|touched)|(?:missed|skipped|passed on|sat out|let go of|watched)|(?:shouldve|shoulda|should have|couldve|could have|wouldve|wish i|wish id|wish i had|wish i wouldve) (?:just )?(?:taken|took|been in|clicked|gotten|got)|none of|not) (?:(?:a single|any|either|one|all|both|two|#n) (?:of )?)?(?:these|them|those)(?: (?:two|#n|ones?|trades|setups|longs|shorts|today|this morning|either|tho|though|smh|lol))* $/
/** "Missed two today. one was the london low sweep and the other one was ...". */
const ONE_WAS = /^ (?:(?:and|the|then) )*(?:(?:other|first|second|third|last) )?(?:one|other|first|second) (?:was|is|off|from|at) (?!(?:good|bad|fine|enough|better|worse|too|not|just|because|bc|my|when|on) )/
/** What he would do, and no line of what he did. */
const COND = rx('if|when|once|unless|would|want|looking|maybe|waiting')
const NOTHING = rx('(?:didnt|did not) miss (?:any|anything|(?:a|one|any) (?:trade|setup|thing)|one(?= $))|(?:didnt|did not) take (?:a single|any|a|#n) trades?|none of (?:them|it|my \\w+) (?:\\w+ )?(?:touched|tagged|tapped|hit|reached|triggered|filled)|no trades?(?: today)?|did not trade|didnt trade|nothing (?:for me|at any|set up|there|to|today|clean|happened)|#n trades|took nothing|missed nothing|no setups?|no level|not a single|no regrets|nothing')
const NOT_THERE_AT_ALL = rx('flat all day|no chart|didnt have a chart|at work|nothing|good for|good over|class|vacation|dentist|sick|happy for')
const SO_FAR = rx('now|still|its at|update|by #t|btw|later')
const WHY_AGAIN = rx('why|didnt|again $')

/** "Stop above it", "target the pdh": how it was set up, whatever words it is told in. */
const PRAISED = /(?<=^ (?:(?:#t|and|then|a|really|very|super|pretty|such) )*)(?:good|great|perfect|clean|textbook|easy|beautiful|solid|gorgeous) (?=(?:\w+ ){0,2}?(?:long|short) )/
const SET_UP = /^ (?:(?:and|with|the|my|a|full|tight) )*(?:stop|stops|sl|target|targets|tp|risk|risking) /

/** "It took the low", "they bought it up". */
const THE_MARKET_DID = new RegExp(`(?<![^ ])${MARKET} (?:at #p |at #t |from #p )?(?:(?:just|then|finally|never|had|has|have|also|all|got|gets) )*$`)
const NEVER = (): boolean => false
/** He got in here, on which side; `exits`: with a verb that ends a trade on the other side as well. `laterOn` and `ofBoth` are asked of a log line alone. */
function getsIn(beat: Beat, before: Beat | undefined, after: Beat | undefined, laterOn = NEVER, own = true, ofBoth = NEVER, wasNot: (wide: boolean) => boolean = NEVER, wasIn: () => 'outright' | 'points' | null = () => null): { side: Direction | null; log: boolean; exits: boolean; priced: boolean; of: string; refers?: boolean } | null {
  const s = beat.s
  const priced = beat.words.some((word) => word.said?.kind === 'p')
  // "9:05 long +40 ticks", "9:05 long, +40 ticks": what it made him, with its sign.
  const tally = signed(beat) ? TALLY.exec(s) : null
  // ("Took pdh short 9:50 +10" says outright that it was taken, whatever list it stands in.)
  if (tally && !beat.asks) return { side: tally[1] as Direction, log: !/ took /.test(s), exits: false, priced, of: '' }
  const made = own && after !== undefined && after.sentence <= beat.sentence + 1 && signed(after) && /^ (?:for |and |out |out for |took |made )?#n(?: (?:ticks?|points?|pts?|handles?|r))?(?: (?:on it|out|and out|done|nice|win|loss|scalp|clean|easy|quick|only|finally|total|thanks|thank you|target|tp|sl|boom|baby))? $/.test(after.s)
  // "Clean long at 10:13, +18", "good long at 10:37, hit target": with what it made, that praises the trade and no longer the setup.
  const line = (s.includes('long') || s.includes('short')) && PRAISED.test(s) && (made || (own && after !== undefined && after.para === beat.para && after.sentence <= beat.sentence + 1 && (AT_ITS_END.test(after.s) || GOT_MINE.test(after.s)))) && !wasNot(true) ? s.replace(PRAISED, 'nice ') : s
  const logged = LOGGED.exec(line)
  const rest = logged ? line.slice(logged.index + logged[0].length) : ''
  const lead = logged ? line.slice(0, logged[0].length) : ''
  if (logged && !beat.asks && !SEEN.test(rest) && !SEEN.test(lead.replace(/ same (?:idea|setup)(?= )/, ' same')) && !/(?<![^ ])(?:one more|the)(?= (?:long|short))/.test(lead)) {
    const alone = /(?:long|short) (?:again )?$/.test(s)
    const [later, both] = [laterOn(), ofBoth()]
    // (`both`: "pdh short 9:50 and gap long 10:15, both worked" says of two setups that they did, and not whether they were taken.)
    const told = OUT_AT.test(s) || OUT_EARLY.test(s) || HOW_IT_WENT.test(s) || FOR_SO_MUCH.test(s) || (later && !both) || made || signed(beat) || / (?:long|short) (?:at #t )?taken $/.test(s) || (own && after !== undefined && after.sentence === beat.sentence && THIS_ONE_WENT.test(after.s)) || (own && after !== undefined && after.sentence <= beat.sentence + 1 && !(/ (?:both|all) /.test(after.s) && (ALL_WENT.test(after.s) || ON_BOTH.test(after.s))) && (STOPPED.test(after.s) || ENDED.test(after.s) || NOT_AT_TARGET.test(after.s) || SL_ALONE.test(after.s) || SCARED_IN.test(after.s) || (after.sentence === beat.sentence && CLICKED.test(after.s))))
    const ends = told || later || (after !== undefined && after.sentence <= beat.sentence + 1 && after.words[0]?.said?.kind === 'p')
    const seen = after && after.sentence === beat.sentence && ((SEEN.test(after.s) && !SET_UP.test(after.s)) || (GONE.test(after.s) && !manages(after.s))) && !ends
    // ("Pdh short 9:50 / gap long 10:15": line under line, that is a log.)
    const inList = beat.opens && BARE_LINE.test(s) && [before, after].some((near) => near !== undefined && near.opens && near.sentence !== beat.sentence && BARE_LINE.test(near.s))
    // "A short from the weekly level" is one he saw, till he says how it ended.
    // (So is "pdh sweep short at 9:42", with a price or without, and the second of "the 9:05 long and 9:40 short off the high".)
    const named = (!told && /^ (?:and|then) (?:(?:and|then|at|around) )*#t /.test(s)) || (/ a (?:\w+ )?(?:long|short)$/.test(logged[0]) && !ends && !priced) || (!told && ((NAMES_WHAT.test(logged[0]) && !inList) || SAID_BEHIND.test(rest)) && !SO_MANY.test(s) && wasIn() === null)
    if (!seen && !named && (!alone || ends || wasIn() === 'outright') && (priced || ends || beat.words.some((word) => word.said?.kind === 't') || /(?:long|short) (?:again )?(?:from|off|at|on) /.test(s))) return { side: logged[1] as Direction, log: true, exits: false, priced, of: '' }
  }
  for (const [find, side] of GETS_IN) {
    const found = find.exec(s)
    if (!found) continue
    const head = s.slice(0, found.index)
    if (NOT_BEFORE.test(head)) continue
    // The market's: "it took the low", "they bought it up".
    if (/(?<![^ ])(?:he|she|they|buddy|friend|guy|everyone) (?:(?:just|also|already|finally|then) )*$/.test(head)) continue
    if (THE_MARKET_DID.test(head) && !/(?<![^ ])(?:i|and i) $/.test(head)) continue
    if (/(?<![^ ])(?:that|which|who|whoever|one) $/.test(head) && !/ (?:i was|im) the (?:\w+ )?(?:guy|one|idiot|person|genius|fool) who $/.test(head)) continue
    // A question to himself, and what he sold by halves, is no new one.
    if (/\?/.test(s)) continue
    const own = found[0]
    const verb = own.trim().split(' ')[0]!
    // "Take", "sell", "buy" as he tells it now: only of himself ("and then i go long").
    if (/^(?:buy|buying|sell|selling|short(?:ing)?|long(?:ing)?|fade|fading|take|taking|grab|catch|enter|go|goes|going|flip|get|be)$/.test(verb) && !/(?<![^ ])(?:i|im|and|then|so) $/.test(head)) continue
    if (/^(?:get|be|taking|going|buying|selling|shorting|longing)$/.test(verb) && !/(?<![^ ])im $/.test(head)) continue
    if (verb === 'hit' && !/(?<![^ ])(?:i|and|then|finally|#t|$)\s?$/.test(head)) continue
    if (verb === 'had' && !/ (?:a|one|my) /.test(own)) continue
    if (/^in(?: |$)/.test(own.trim()) && /(?<![^ ])(?:typed|punched|put|order|ticket|limit|bid|alert|size) $/.test(head)) continue
    if (/^(?:had|got)$/.test(verb) && !/ fill/.test(own) && (SEEN.test(s.slice(found.index + own.length)) || (after && after.sentence === beat.sentence && /(?<![^ ])(?:marked|ready|lined up|circled|drawn)(?![^ ])|^ (?:and |but |then )*(?:i )?(?:didnt|never|couldnt|did not) (?:even |ever )?(?:take|took|click|clicked|trust|press|get in|got in|pull the trigger)(?: it| that| in| the trigger)?(?![^ ])/.test(after.s)))) continue
    if (/^(?:and|its|now|then|back|still|already|in|was)$/.test(verb) && !/(?<![^ ])(?:in|im|i|back) (?:long|short) $|^in /.test(`${own} `) && !/(?<![^ ])(?:i|im|and|#t) $/.test(head) && head.trim() !== '' && !/^ $/.test(head)) continue
    if (/^(?:and|its|now|then)$/.test(verb) && !/ in (?:long|short)/.test(own)) continue
    const named = side ?? (/^ ?(?:lost|won) (?:a trade|one|another|my|the first one|the only one)/.test(own) ? sideWord(s.slice(found.index)) : null) ?? (/^ ?(shorted|longed)$/.test(own.trim()) ? (own.trim() === 'shorted' ? 'short' : 'long') : null) ?? sideWord(` ${own} `) ?? sideWord(s.slice(found.index))
    const of = /^ (?:the|a|another) (?:\w+ ){0,3}?(?:highs?|lows?|open|gap|dip|pop|block|breaker|bounce|rip|drop|retest|reclaim|sweep|bottom|top|pullback|push|spike|close|range|move)(?= )/.exec(s.slice(found.index + verb.length))?.[0] ?? ''
    return { side: named, log: verb === 'entry', exits: /^(?:sold|bought|sell|buy)$/.test(verb), priced, of }
  }
  // "At 8:42 i was, from the high": he has just said that he was not, at another.
  if (/^ (?:and |but )?(?:at #t |#t )?i was $/.test(s) && beat.words.some((word) => word.said?.kind === 't') && before) return { side: null, log: false, exits: false, priced, of: '' }
  const lost = /(?<![^ ])(?:lost|loss|stopped|money|burned|smoked|cooked)(?: (?:a|the|my|on|out|some|one|full))*(?: (?:trade|money|one|points?|#n|loss))* (?:chasing|trying to (?:short|long|buy|sell|fade|catch|chase)|shorting|longing|buying|selling|fading|forcing|catching) /.exec(s)
  if (lost && !NOT_BEFORE.test(s.slice(0, lost.index))) return { side: sideWord(s.slice(lost.index)) ?? (/(?:shorting|short|sell|selling|fade|fading) $/.test(lost[0]) ? 'short' : null), log: false, exits: false, priced, of: lost[0] }
  // "Too scared to click it at 9:05, ended up chasing it at 9:11".
  const ended = /(?<![^ ])(?:ended|wound) up (?:just )?(?:chasing|taking|buying|selling|shorting|longing|fading|entering|clicking|getting in|going (?:long|short)|in (?:a|the|it))(?= )/.exec(s)
  if (ended && !beat.asks && !NOT_BEFORE.test(s.slice(0, ended.index))) return { side: sideWord(s.slice(ended.index)) ?? (/(?:shorting|selling|fading) $/.test(`${ended[0]} `) ? 'short' : /(?:longing|buying) $/.test(`${ended[0]} `) ? 'long' : null), log: false, exits: false, priced, of: '' }
  // "The short lost 6", "i'd take that 9:22 long again", "happy with my short".
  const did = REGRETS.exec(s)
  if (did) return { side: sideWord(s), log: false, exits: false, priced, of: '', refers: true }
  const done = /(?<![^ ])(long|short) (?:at #t |from #p |off \w+ )?(?:that )?i (?:did $|(?:took|caught|traded|had|was in)(?= )(?! (?:on|been|wanted|marked|planned|drawn|my eye)))/.exec(s)
  if (done) return { side: done[1] as Direction, log: false, exits: false, priced, of: '' }
  const spokenOf = /^ (?:and |but |so )?(?:the|that|my) (?:\w+ |#t ){0,2}?(long|short) (?:lost|won|got stopped|stopped me|cost me|paid me|scratched|was (?:a |my )?(?:\w+ )?(?:loss|win|scratch|loser|winner|mistake))(?= )/.exec(s)
    ?? /(?<![^ ])(?:(?:id|i would|would|ill) take|proud of|happy (?:with|about)|loved|love|regret|like|liked) (?:that|the|my|this) (?:\w+ |#t ){0,3}?(long|short) (?:again |today |trade |one |all day |every time |tomorrow )*$/.exec(s)
  if (spokenOf && (/^ (?:\w+ )?(?:the|that|my)/.test(spokenOf[0]) || / again (?:tomorrow )?$| my /.test(s))) return { side: spokenOf[1] as Direction, log: false, exits: false, priced, of: '', refers: true }
  const tells = ENDED_ON.exec(s)
  // ("I wouldve gotten stopped at 9:05 on that long": he was not in it.)
  if (tells && !NOT_BEFORE.test(s.slice(0, tells.index)) && !/(?<![^ ])(?:would|wouldve|couldve|mightve|might|probably) (?:have |just |probably )*(?:got|gotten|get|been|be) $/.test(s.slice(0, tells.index))) return { side: tells[3] as Direction, log: false, exits: false, priced, of: tells[0], refers: /^(?:that|this|the|my)$/.test(tells[1] ?? '') && !/(?:first|second|third|last|other|next)/.test(tells[2]!) }
  return null
}

/** "This one worked +24", behind a line of a log. */
const THIS_ONE_WENT = /^ (?:(?:and|but|then) )*(?:this|that) (?:one|time) (?:\w+ )?(?:worked|paid|won|lost|hit|stopped|failed|ran)(?: .*)? $/
/** "Pdh short 9:50 win", "9:39 long tp". */
/** "Short at 10:16 for 14 points". */
const FOR_SO_MUCH = / (?:long|short) (?:(?:at |around )?#t )?for (?:like |about |around |a (?:quick|easy|nice) )?#n (?:points?|pts?|ticks?|handles?) $/
const HOW_IT_WENT = / (?:(?:long|short)(?: (?:at |around )?#t)?|#t) (?:(?:for )?(?:a )?(?:small |quick |nice |full )?(?:win|winner|loss|loser)|tp|tpd|sl|won|lost|be|b e|breakeven|scratch|scratched|stopped|green|red) $/

/** A number with its plus or minus. */
const signed = (beat: Beat): boolean => beat.words.some((word) => word.said?.kind === 'n' && (word.said.plus || word.said.minus))

export const OUT_WORDS = OUT_AT
/** A trade as a log has it, with its price. */
export const isLogged = (beat: Beat): boolean => LOGGED.test(beat.s) && beat.words.some((word) => word.said?.kind === 'p')
/** "+18", "for +5", "-5 points": and nothing else. */
const ONLY_ITS_FIGURE = /^ (?:(?:and|for|made|got|took|banked|out|lost) )*#n(?: (?:points?|pts?|ticks?|handles?|r))? $/
const NOT_STOPPED = /^ (?:(?:and|but|it|i|so|just) )*(?:didnt|did not|never|wasnt|not|almost|nearly) (?:(?:get|got|getting|even|ever|been|come close to getting) )*(?:stopped|tagged|wicked|knocked|taken)(?: (?:me|out|either|tho|once|today|by #n ticks?))* $/
const STOP_TO_BE = / (?:moved?|moving|trailed|brought|put|slid|dragged|stop|sl) (?:(?:my|the|it|stop|sl|up|down|was|is) )*(?:to|at) (?:be|b e|breakeven|break even|entry|my entry)(?![^ ])/
const STOPPED_AT_BE = / (?:stopped|stop (?:got |was )?(?:hit|tagged|taken)|tagged|knocked|kicked|taken|out|closed|exited) (?:(?:out|me|it|hit|at|for|on) )*(?:be|b e|breakeven|break even|entry|my entry) /
const OF_THE_REST = /^ (?:(?:and|then|the|my|last) )*(?:runner|runners|rest|other half|last (?:one|con|contract)) | (?:on|for|with) (?:(?:the|my) )?(?:runner|runners|rest|other half|last (?:one|con|contract)) /
function closing(one: Open, s: string, beat?: Beat, planned = false): void {
  const signed = planned ? undefined : beat?.words.find((word) => word.said?.kind === 'n' && (word.said.plus || word.said.minus))
  const nothing = one.outcome === null
  const at = (): void => {
    if (nothing && one.outcome !== null && beat) one.endedIn = beat
  }
  if (signed && one.log) {
    one.closed = true
    one.tallied = true
    // ("Trailed to 6906 / stopped at 6906, +6": what the stop came to is what it made.)
    if (one.atStop === true && ONLY_ITS_FIGURE.test(s)) [one.outcome, one.atStop] = [null, false]
    one.outcome ??= signed.said!.minus ? 'loss' : 'win'
    // ("Stopped out +4 on the day": the figure is of the day.)
    return STOPPED.test(s) || / (?:on|for|in) the (?:day|week|month|session) | (?:overall|total|so far|combined) /.test(s) ? undefined : at()
  }
  // ("I was long from 9:42, +15", "got back in at 9:51, held it to pdh, +18".)
  if (signed && one.took && one.plain && ONLY_ITS_FIGURE.test(s)) {
    one.closed = true
    one.outcome ??= signed.said!.minus ? 'loss' : 'win'
    return at()
  }
  if (OUT_EARLY.test(s) || HOW_IT_WENT.test(s)) one.closed = true
  // ("9:40 long tp", "10:01 long win".)
  if (one.log && HOW_IT_WENT.test(s)) {
    one.outcome ??= howOf(s.trim().split(' ').at(-1)!)
    at()
  }
  // "Long 7311 to 7318".
  if (one.log && / #p (?:to|-) #p /.test(s)) one.closed = true
  if (one.log && !planned && /^ (?:#t )?stop #p $/.test(s)) [one.closed, one.outcome] = [true, 'loss']
  if (SL_ALONE.test(s)) {
    one.closed = true
    one.outcome ??= 'loss'
  }
  if (/^ (?:and |but )?(?:it|that|that one|this one) (?:worked|did not|didnt|paid|failed|did)(?: (?:not|out|great|fine|well|work|nicely|perfectly|for both))* $/.test(s)) one.closed = true
  // ("Didnt get stopped", "almost got stopped": still in it.)
  if (NOT_STOPPED.test(s) || NOT_AT_TARGET.test(s) || OF_THE_MARKET.test(s)) return
  one.atStop = one.outcome === null && / stopped (?:out )?(?:at|by|for) #p $/.test(s)
  if (STOP_TO_BE.test(s)) one.stopAtBe = true
  if (STOPPED.test(s) || ENDED.test(s)) {
    if (STOPPED.test(s) || !/(?<![^ ])(?:half|partials?|some|most)(?![^ ])/.test(s)) one.closed = true
    // ("Stopped be", "moved stop to be after the second push, stopped out"; "scaled out / runner stopped" is of what was left of it.)
    if (!OF_THE_REST.test(s)) one.outcome ??= STOPPED_AT_BE.test(s) || (one.stopAtBe === true && STOPPED.test(s) && !signed && !/ (?:lows?|highs?|pdh|pdl|pwh|pwl|targets?|tp|levels?|gap|liquidity|eql|eqh) /.test(s)) ? 'breakeven' : endedIn(s)
    // ("2r win", "a small loss".)
    if (/^ (?:(?:and|a|an|the|for|full|small|nice|easy|quick|another|first|second|#n|r) )*(?:win|winner|loss|loser) $/.test(s)) at()
  }
}

/** One told before that these words go back to: by its level, its side, or its time. */
function known(s: string, beat: Beat, told: readonly Open[], here: Open | null): Open | null {
  const gone = told.filter((one) => !one.took)
  if (gone.length === 0 && !here) return null
  const price = beat.words.find((word) => word.said?.kind === 'p')?.said?.value
  const all = here && !here.took ? [...gone, here] : gone
  if (price !== undefined) {
    const same = all.filter((one) => one.price === price)
    if (same.length === 1 && !(here && here !== same[0] && !here.took && here.let === 0)) return same[0]!
  }
  const side = sideWord(s)
  const goes = LEFT.test(s) || /(?<![^ ])(?:that|the) (?:\w+ ){0,3}?(?:long|short|one)(?![^ ])/.test(s)
  if (side && goes && (!ANEW.test(s) || /(?<![^ ])(?:that|the) (?:second|third|other|last) (?:one|long|short)(?![^ ])/.test(s))) {
    const same = all.filter((one) => one.side === side)
    if (same.length === 1 && /(?<![^ ])(?:that|the|this|long|short) (?:\w+ ){0,4}?(?:did|ran|went|was|made|from|i (?:missed|skipped|passed)|would|paid|dropped|is|today|this)(?![^ ])/.test(s)) return same[0]!
  }
  return null
}

/** "All of them were longs". */
function allOf(beats: readonly Beat[], scopes: readonly Scope[]): Direction | null {
  const line = beats.find((beat, i) => scopes[i] === 'his' && /(?<![^ ])(?:all|both|each)(?: of)?(?: them)?(?: \w+)? (?:longs?|shorts?)(?![^ ])/.test(beat.s))
  return line ? sideWord(line.s) : null
}

const IT_RAN = new RegExp(`(?<![^ ])(?:${RAN}|up|down|another|over|by|for|further|plus)(?: [^ ]+){0,6} $`)

/** How far it went without him: "35 points", "it did 15", "+37 without me", "200 ticks". */
interface Move { points: number; before: string; behind: string }
/** "One ran 40 the other one ran 25": the points of each, in his order. */
const ranEach = (beat: Beat): Move[] => beat.words.flatMap(({ said }) => (said?.kind === 'n' && said.unit !== 'other' && said.value >= 3 ? [{ points: said.unit === 'ticks' ? said.value / 4 : said.value, before: ' ', behind: ' ' }] : []))
function ranIn(beat: Beat, alone = false, ahead = ''): Move | null {
  let far: Move | null = null
  // "It worked anyway, 23."
  if (alone && /^ (?:and |another )?#n $/.test(beat.s)) {
    const only = beat.words.find((word) => word.said)!.said!
    if (only.unit === null && only.value >= 5 && only.value <= 300) return { points: only.value, before: ' ', behind: ' ' }
  }
  for (const word of beat.words) {
    const said = word.said as Said | null
    if (said?.kind !== 'n' || said.unit === 'other') continue
    const at = beat.words.indexOf(word)
    const before = ` ${beat.words.slice(0, at).map((other) => other.w).join(' ')} `
    const after = ` ${beat.words.slice(at + 1).map((other) => other.w).join(' ')} `
    if (/^ (?:(?:points?|pts?|handles?|ticks?) )?(?:stop|stops|above me|below me|away|above|gap|fvg|candle|minute|min|m|range|of risk|of heat|fib)(?= )/.test(after)) continue
    if (/ (?:stop|sl|risk|risking|target|tp|heat|within|off by|missed by|by|the|0|at|size|only had|turned|turns|turning|came|like) (?:(?:of|was|is|by|at|a|one|like|about|within) )*$/.test(before) && !/ (?:argument|worked|won|went|moved|dropped|up|down|ran) (?:\w+ )*by $/.test(before) && said.unit !== 'points') continue
    if (/ (?:stop|sl|risk|risking|target|tp|heat|within|missed by) (?:(?:of|was|is|by|at|a|one|like|about|would|wouldve|have|been) )*$/.test(before)) continue
    if (noMove(before, after, ahead)) continue
    const verb = IT_RAN.test(before)
    const points = said.unit === 'ticks' ? said.value / 4 : said.value
    if (points < 3 || points > 500 || / on the day /.test(after) || (hisOwn(beat) && / (?:up|down) (?:\w+ ){0,2}$/.test(before)) || (said.unit === null && /^ to #n /.test(after))) continue
    if (said.unit === null && !said.plus && !said.minus && !verb && !/ would(?:ve)? (?:have )?(?:been|made|paid|done|given) (?:\w+ )?$/.test(before) && !(/^ $/.test(before) && /^ (?:$|down|up|easy)/.test(after)) && !/^ (?:down|up|without|lower|higher|in it)/.test(after)) continue
    if (said.unit === 'ticks' && said.value < 12) continue
    if (far === null || points > far.points) far = { points, before, behind: after }
  }
  return far
}

/** "Did i take it. no. did it go 50. yes": what he asks himself and answers is told. */
function answered(beats: Beat[]): Beat[] {
  beats.forEach((beat, i) => {
    const asked = /^ (?:and |but |so )?did (i|it|price) ((?:take|click|press|get in|buy|sell|short|long|do|pull|go|run|drop|work|pay)(?: .*)?) $/.exec(beat.s)
    const answer = asked && beats[i + 1] && /^ (no|nope|nah|never|yes|yep|yup|of course|of course not|i did|i did not|i didnt|it did|it didnt)(?: (?:not|sir|it|lol|again))* $/.exec(beats[i + 1]!.s)
    if (!asked || !answer) return
    const yes = !/(?:^no|nah|never|not|didnt)/.test(answer[1]!)
    const past: Record<string, string> = { take: 'took', click: 'clicked', press: 'pressed', get: 'got', buy: 'bought', sell: 'sold', short: 'shorted', long: 'longed', do: 'did', pull: 'pulled', go: 'went', run: 'ran', drop: 'dropped', work: 'worked', pay: 'paid' }
    const verb = asked[2]!.split(' ')[0]!
    beat.s = yes ? ` ${asked[1]} ${past[verb]}${asked[2]!.slice(verb.length)} ` : ` ${asked[1]} didnt ${asked[2]} `
    beat.asks = false
  })
  return beats
}

const ONE_MORE_PLANNED = /^ (?:(?:and|or|then|plus|a|the) )*(?:long|short) (?:(?!i |it |was |went )\w+ ){0,4}#t $/
function scopesOf(beats: readonly Beat[], toks: readonly Tok[]): Scope[] {
  const out: Scope[] = []
  const lists = listsUnder(toks, toks.map((tok) => (tok.kind === 'word' ? unquoted(tok.w) : tok.raw)))
  let gone = false
  let head: 'plan' | 'talk' | null = null
  const toldLine = (i: number): boolean => {
    const beat = beats[i]!
    if (!beat.opens || sideWord(beat.s) === null || (beat.stamp === null && !/^ (?:trade|setup) (?:one|two|three|four|#n) #t /.test(beat.s)) || !LOGGED.test(beat.s) || IF.test(beat.s) || IF_IT.test(beat.s)) return false
    for (let n = i; n < beats.length && beats[n]!.sentence === beat.sentence && n <= i + 3; n++) if (signed(beats[n]!) || /(?<![^ ])(?:win|winner|loss|loser|won|lost|stopped(?: out)?|be|breakeven|scratch(?:ed)?|didnt take it|missed(?: it)?|skipped(?: it)?)(?= $)/.test(beats[n]!.s)) return !beats.slice(i, n + 1).some((near) => IF.test(near.s) || COND.test(near.s))
    return false
  }
  /** Is clause i one of a sentence that names a level for either side, with nothing said of what came of it? */
  const toEitherSide = (i: number): boolean => {
    const [beat, all] = [beats[i]!, beats.filter((one) => one.sentence === beats[i]!.sentence)]
    if (!all.every((one) => EITHER_SIDE.test(one.s))) return false
    const [line, after] = [all.map((one) => one.s).join(''), beats.find((one) => one.sentence > beat.sentence)]
    return / longs? /.test(line) && / shorts? /.test(line) && !(after && (signed(after) || STOPPED.test(after.s) || ENDED.test(after.s) || / both /.test(after.s) || eachWay(after)))
  }
  let headPara = -1
  beats.forEach((beat, i) => {
    const s = beat.s
    // "Jakes trades today", "yesterdays trades", "plan for tomorrow", and the list under it.
    const list = lists.find(({ t0, t1 }) => beat.t0 >= t0 && beat.t0 < t1)
    if (list) { out.push(list.of === 'theirs' ? 'theirs' : list.of === 'to come' ? 'plan' : 'gone'); return }
    const [before, was] = [beats[i - 1], out[i - 1]]
    const same = before?.sentence === beat.sentence
    const next = same && before
    if (gone && LIVE_AGAIN.test(s) && !PRACTICE.test(s)) gone = false
    if (PRACTICE.test(s)) {
      gone = true
      // "Long 5012 on sim": all of its sentence is.
      for (let j = i - 1; j >= 0 && beats[j]!.sentence === beat.sentence; j--) if (!LIVE_AGAIN.test(beats[j]!.s)) out[j] = 'gone'
    }
    if (/(?<![^ ])(?:review(?:ing|ed)?(?: of)?|looking back (?:at|on)|(?:going|went) (?:back )?(?:over|through)|reading back|recap(?:ping)?(?: of)?|notes (?:from|on))(?![^ ])/.test(s) && OTHER_DAY.test(s.replace(OLD_LEVEL, ' _ '))) gone = true
    if (gone) { out.push('gone'); return }
    // "9:55 long at 6915 off plan, -5", "trade one 9:46 short, 1r loss" under "goals:": a line that says when, which way and what it made is of what was done.
    if (toldLine(i)) { head = null; out.push('his'); return }
    // "Mon: long, win. tue: nothing": his week, a day at a time.
    if (beat.opens && /^ (?:mon|tues?|wed|thu|thur|thurs|fri|monday|tuesday|wednesday|thursday|friday) $/.test(s) && toks[beat.t1 - 1]?.raw === ':') { out.push('gone'); return }
    // "Last tuesday was this exact spot, froze on the long": the rest of the sentence with it.
    if (was === 'gone' && next && !gone && /^ (?:mon|tues?|wed|thu|thur|thurs|fri|monday|tuesday|wednesday|thursday|friday) $/.test(beats.find((first) => first.sentence === beat.sentence)!.s)) { out.push('gone'); return }
    if (was === 'gone' && next && !gone && !BREAKS_PLAN.test(s) && !/(?<![^ ])(?:today|this morning|now)(?![^ ])/.test(s) && !LOGGED.test(s) && !/^ (?:but|so) /.test(s)) { out.push('gone'); return }
    // ("Long 6902 short 6940": what is looked for on either side.)
    if (toEitherSide(i)) { out.push('plan'); return }
    // ("Long there, my bias was short, let it pass": why, and nothing that is planned.)
    if (next && was === 'his' && /^ (?:(?:but|and|cause|because|since|so|cuz) )*(?:my|the) bias (?:was|is|says|said) (?:still |all )?(?:long|short|longs|shorts|bullish|bearish|up|down|neutral|the other way)(?: (?:today|all day|all morning|still|tho|though))* $|^ (?:(?:but|and|cause|because|since|so|it|was|thats) )*(?:not|against|wasnt|isnt) my (?:bias|side|way|direction|plan|setup|model)(?: (?:today|tho|though|lol))* $/.test(s)) { out.push('his'); return }
    // ("There was a short but i dont short on fridays": why this one was let go.)
    if (next && was === 'his' && sideWord(before!.s) !== null && / i (?:dont|never) (?:short|long|trade|take|buy|sell|touch) (?:\w+ )?(?:on|during|after|before) (?:mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|sundays?)(?= )/.test(s.replace(/^ (?:but|and|so) /, ' '))) { out.push('his'); return }
    if (!/ again tomorrow $/.test(s) && OTHER_DAY.test(s.replace(OLD_LEVEL, ' _ ')) && !/(?<![^ ])(?:today|this morning)(?![^ ])/.test(s)) { out.push(/(?<![^ ])(?:tomorrows?|tmrw|tmr|tmw|next)(?![^ ])/.test(s) ? 'plan' : 'gone'); return }
    // A heading, and what stands under it: "rules:", "planned: short from 5140 ...".
    if (/^ (?:(?:the|my|what i|i|game|trade|for today|todays|premarket) )*(?:planned|plan|gameplan|premarket|watching|watchlist|levels|key levels|scenarios?|the read|bias)(?: today| for today| is| was)? $/.test(s) && beats[i + 1] && !THE_PAST.test(s)) { head = 'plan'; headPara = beat.sentence }
    if (RULES_HEAD.test(s) && beat.opens) { head = 'talk'; headPara = beat.sentence }
    if (head && beat.sentence !== headPara) {
      if (/^ (?:(?:the|my|what i|i) )*(?:did|took|result|results|actual|actually|reality|happened|today)(?: |$)/.test(s) || beat.para !== before?.para || beat.stamp !== before?.stamp || THE_PAST.test(s)) head = null
    }
    if (head) { out.push(head); return }
    if (THEIRS.test(s) && !/^ (?:\w+ )?(?:i|im|my) /.test(s.replace(/^ (?:my|and my|but my) /, ' ')) && !/(?<![^ ])(?:but me|except me|but i|and i|when i|while i|as i|before i|until i|right when im)(?![^ ])/.test(s)) { out.push('theirs'); return }
    if (was === 'theirs' && (next || beat.sentence === before!.sentence + 1) && !HE_IS_BACK.test(s) && !BREAKS_PLAN.test(s) && (next ? !/(?<![^ ])(?:it|price|market)(?![^ ])/.test(s) || THEY_ON.test(s) : THEY_ON.test(s))) { out.push('theirs'); return }
    if (/^ (?:\w+ )?(?:he|she|they) (?:said|says|told)/.test(s)) { out.push('theirs'); return }
    if (RULE.test(s) && !/^ (?:and |but )?never put (?:it|that|this|one) on /.test(s)) { out.push('talk'); return }
    if (HABIT.test(s) && !/(?<![^ ])(?:today|this morning|this time)(?![^ ])/.test(s)) { out.push('talk'); return }
    // What he always does, told on in the present: "i see it, i wait, its gone".
    if (was === 'talk' && !THE_PAST.test(s) && !/(?<![^ ])(?:first|second|third) (?:one|trade)(?![^ ])|(?<![^ ])i (?:go|flip|get|take|buy|sell)(?: \w+)? (?:long|short)(?![^ ])|(?<![^ ])im (?:long|short|in)(?![^ ])|#n #n/.test(s) && !beat.words.some((word) => word.said?.kind === 't' || word.said?.kind === 'p') && beat.para === before!.para && (next || /^ (?:i|it|its|then|and|you|need|maybe) /.test(s))) { out.push('talk'); return }
    if (/(?<![^ ])i would (?:short|long|buy|sell|take)(?![^ ])/.test(s) || /^ (?:could|can|should|would|will) (?:we|it|i|they|this|that) /.test(s)) { out.push('plan'); return }
    // ("Missed the long when pdl held" is told of the past.)
    const oneGone = /^ (?:(?:and|but|i|also|then|again) )*(?:missed|skipped|passed on|didnt (?:take|get|click)|never (?:took|got)) /.test(s) && !/ (?:if|unless) /.test(s)
    if (IF.test(s) && !oneGone && !/^ (?:\w+ )*?(?:when|once) (?:i|it|the|we|they|price|my) (?:\w+ )*?(?:was|got|looked|came|saw|went|took|hit|finally|bounced|swept|dropped|tapped|left|woke|sat)(?![^ ])/.test(s) || (IF_IT.test(s) && !/(?<![^ ])(?:i (?:took|bought|sold|shorted)|asking|asked|checked|if the|if it was|if i was|if i (?:had|would|took|held))(?![^ ])/.test(s))) { out.push('plan'); return }
    // "If we sweep pdl im long at 9:45": with its time it is a plan as well.
    // ("... swept it, +12": then it was taken.)
    const cameOfIt = (): boolean => beats.slice(i + 1, i + 4).some((one) => one.sentence <= beat.sentence + 1 && (signed(one) || STOPPED.test(one.s) || ENDED.test(one.s) || AT_ITS_END.test(one.s)))
    if (was === 'plan' && before!.sentence === beat.sentence && / if /.test(before!.s) && /^ (?:(?:then|and) )*(?:im|i|ill|id) (?:(?:am|go|get|gonna|going|be|taking|take|looking|to|in|the|a) )*(?:long|short|buy|sell|buying|selling|shorting|longing) /.test(s) && !cameOfIt()) { out.push('plan'); return }
    if (was === 'plan' && next && !BREAKS_PLAN.test(s) && !/^ (?:and |then |now )*(?:im in|in it|got the fill|got filled|filled|hit it|got it|took it|got in)(?= )/.test(s) && !THE_PAST.test(s) && !beat.words.some((word) => word.said?.kind === 't') && !/^ (?:and |but )?(?:it|price) (?:\w+s|goes) /.test(s)) { out.push('plan'); return }
    // "Plan is long at 9:40 and short at 10:20", unless it goes on to say how the second went.
    const after = beats[i + 1]
    if (was === 'plan' && next && ONE_MORE_PLANNED.test(s) && sideWord(before!.s) !== null && timeIn(before!) !== null && !(after?.sentence === beat.sentence && (signed(after) || STOPPED.test(after.s) || ENDED.test(after.s) || AT_ITS_END.test(after.s)))) { out.push('plan'); return }
    // "... first. then long to 5075": the plan goes on.
    if (was === 'plan' && beat.para === before!.para && beat.sentence === before!.sentence + 1 && !THE_PAST.test(s) && !beat.words.some((word) => word.said?.kind === 't') && /^ (?:then |after that |otherwise |without |only |long |short |longs |shorts |target |stop )/.test(s) && !GONE.test(s) && !STOPPED.test(beats[i + 1]?.s ?? '')) { out.push('plan'); return }
    if (WANTS.test(s) && !/(?<![^ ])would(?:ve| have)(?![^ ])/.test(s) && !THE_PAST.test(s.replace(/(?<![^ ])was(?= )/, ' ')) && !GONE.test(s) && !/(?<![^ ])i was (?:in|long|short)(?![^ ])/.test(s)) { out.push('plan'); return }
    // "Eyeing the short at 6915.5, im in".
    if (was === 'plan' && next && /(?<![^ ])(?:eyeing|stalking|waiting|watching|looking)(?![^ ])/.test(before!.s) && /^ (?:and |then |now )*(?:im in|in it|got the fill|got filled|filled|hit it|got it|took it|got in)(?= )/.test(s)) out[i - 1] = 'his'
    out.push('his')
  })
  return out
}
