/**
 * What he wants, told from the line that is left once the slots are off it (slots.ts): "how was D", "what is
 * my best setup", "T S". The groups below are asked in turn and the first that fits is it; what stands higher
 * is surer, or stops what stands under it. Null when nothing fits: Q then says so, and never picks for him.
 *
 *   wantOf       what he is after
 *   measureOf    what he wants to hear of them: a rate, points, fees, how it ended
 *   unitOf       trades, or whole days, weeks and months
 *   ruleOf       the rule of a "what if": two losses and done, never on a Friday, up $300
 */
import type { Sessions } from '@shared/timeWindow'
import { namesIn } from '../learn/catalog'
import { partIn } from '../learn/simply'
import { A_NUMBER, numberOf, short, type Line } from './line'
import { NTH, NTHS, type Found } from './slots'
import type { Ask, Measure, Rule, Want } from './types'
import { readClocks, type Clock } from './when'
import { LEVELS } from './words'

/** Several ways to say one thing, each of them whole words. */
const any = (...ways: string[]): RegExp => new RegExp(String.raw`(?<![\w'])(?:${ways.join('|')})(?![\w'])`)
/** The same, at the head of the line. */
const starts = (...ways: string[]): RegExp => new RegExp(String.raw`^(?:${ways.join('|')})(?![\w'])`)
/** The same, and nothing else on the line. */
const whole = (...ways: string[]): RegExp => new RegExp(String.raw`^(?:${ways.join('|')})$`)

/** What stands before a question and asks nothing: "hey q", "ok so", "can you tell me". */
const HEAD = /^(?:(?:hey|yo|hi|ok|and|so|but|well|now|q|also|um|uh|hmm|lol|bro|bruh|man|dude|damn|wait|like|please|just|yeah|yea|nah|no|alright|sup|aight|question|honestly|actually|then|\||i do not know|tell me|let me know|i (?:want|need) to know|do you know|you know|can you tell me|could you tell me|can you|could you|will you|would you) )+/
const headless = (text: string): string => text.replace(HEAD, '')

/** The line as the groups look at it. */
interface Look {
  found: Found
  follow: boolean
  /** The line with one capital for each slot, and the same without its head. */
  text: string
  at: string
  /** Looks at `at`, and at his own words with no capitals. */
  is: (pattern: RegExp) => boolean
  says: (pattern: RegExp) => boolean
  /** "My", "I", "today": about him, and no question of what a word means. */
  mine: boolean
  /** His own words, with no capitals and without what stands before the question. */
  words: string
}
type Group = (q: Look) => Want | null | undefined

export function wantOf(line: Line, found: Found, asked: { follow: boolean }): Want | null {
  const text = short(line.text)
  const at = headless(text)
  const words = headless(line.words)
  const q: Look = { found, follow: asked.follow, text, at, is: (pattern) => pattern.test(at), says: (pattern) => pattern.test(words), mine: any('my|i|mine|today|yesterday').test(words), words }
  for (const group of GROUPS) {
    const want = group(q)
    if (want !== undefined) return want
  }
  return null
}

const several = <T>(list: readonly T[]): boolean => new Set(list).size > 1

// ---------------------------------------------------------------- said to Q, not asked of his trades

const KIND_WORDS = 'best|goat|good|great|awesome|funny|cool|smart|useless|dumb|stupid|trash|annoying|wrong|right|amazing|welcome'
const ABOUT_Q = new RegExp(String.raw`^(?:q |lol |ok )*(?:how are you(?: doing| today)?$|you (?:there|here|up|awake|on)$|you are (?:the |an? |so |really )*(?:${KIND_WORDS})|(?:good|great|nice) (?:job|bot|work|one)|i love you|love you|who (?:made|built|are|is) (?:you|q)|what are you|are you (?:there|ok|real|a (?:bot|robot|human)|awake|alive|working|sure))\b`)

/** Things done to the app, an order or a trade. Q does none of them. */
const ACT = new RegExp(
  String.raw`^(?:(?:go|lets|let us|ahead|and|just|to|please) )*(?:${[
    'delete|remove|erase|cancel|undo|rename|edit|hide|restart|submit|get rid of',
    'flatten|liquidate|sell|buy(?! ?side)|execute|get me (?:in|out|long|short|flat)|put me (?:in|long|short)|trade (?:for|it for) me|take (?:the|this) trade for me',
    'exit(?= now$|$)|get out(?= now$|$)|close (?:my|the|it|everything|all|out|this|that)',
    'set (?:an?|my|the) (?:stop|target|alert|alarm|reminder|limit|order|timer)|put (?:an?|my|the) (?:stop|target|order|limit)|move (?:my|the) (?:stop|target)(?: (?:to|up|down)\\b)?|trail (?:my|the)',
    'change (?:the|my|that|this|it)|fix (?:the|my|that|this) (?:S|M|R|trade|entry|time|price)|make (?:the|my|that|this) .*\\b(?:winner|loser|win|loss|short|long|breakeven)$|(?:mark|tag|label|flag|count|save) (?:this|that|it|the|my)',
    'text|email|call (?:my|him|her|them|mom|dad)|send|post|tweet|play|google|order|book|schedule|turn (?:on|off|my|the)|open tradingview',
    'alert me|notify|wake me|remind me (?:at|in|to|when|before|if|tomorrow|every)',
    '(?:write|draft|make|build|create|give) me an? (?:\\w+ )?(?:plan|strategy|checklist|indicator|script|bot|algo)'
  ].join('|')})\b`
)
/** "Take out the revenge trades and where am I" is a what-if, and no act. */
const AND_THEN = any('(?:where|what|how) (?:am|is|are|do|does|would) (?:i|my|it)')

/** How he feels, said to Q. */
const FEELS = /^(?:i am|i feel|i felt|feeling|i hate|i suck|i can not|i give up|i quit|i want to (?:quit|cry|smash|punch|scream|give up|throw)|i need (?:a break|help|to stop)|i keep (?:losing|fucking|messing|screwing)|i lost it|i blew|fml|ugh+|argh+|fuck(?: this| me| it| D)?(?: |$)|this (?:sucks|is (?:bs|bullshit|annoying|rough|brutal))|kill me|rough (?:day|D)|bad day|good day|great day|what an? (?:day|mess|joke)|not (?:my day|feeling it)|so done)/
const FEELS_SO = /^(?:i |so |really |very |just |super |kind of |a bit |a little |still |too |be |being )*(?:E|P|X)(?: (?:D|right now|now|again|today|as|hell))*$/
const ASKS = starts('how|what|which|where|when|why|who|did|do|does|am|is|are|was|were|can|could|should|would|will|have|has|any|show|give|list|find|read|recap|whose')

/** Kept elsewhere in the app: what the market did is in the News tab, recordings and practice are in the Lab. */
const ELSEWHERE = any(
  '(?:happen(?:ed|ing|s)?|going on|new) (?:in|on|with) the markets?|(?:what|how) (?:did|does|is|has|was) the markets? (?:do|doing|done|up to|look\\w*)|how (?:is|was|are|were) the markets?',
  '(?:open|watch|show|play|pull up|bring up|find|see) (?:me )?(?:the |my |a )?(?:(?:last|latest) )?(?:(?:session|trade|chart|market) )?(?:replays?|recordings?|videos?|footage)|replay clips?',
  '(?:launch|start|open|try|practice|run) (?:the |a )?(?:time machine|blind (?:replay|session)|practice session)'
)
/** "Talk me through yesterday" is that day, "through a breaker" a lesson; "through patience" is open talk. */
const THROUGH = /^(?:talk|walk|run|take|guide|coach) (?:me |us )?through\b/

const said: Group = ({ at, text, is, says, found }) => {
  if (says(ELSEWHERE)) return null
  if (is(THROUGH)) return found.days.length || found.trade || found.last !== null || is(any('my (?:day|week|month|session|trades?|G)')) ? 'recap' : found.tags.length ? 'define' : null
  if (ABOUT_Q.test(text)) return 'chat'
  // An act: at the head of the line, never inside a question, and never the first word of a name ("order block").
  if (!/^[A-Z](?![a-z])/.test(at) && !says(AND_THEN) && says(ACT) && !is(starts('(?:sell|buy) (?:here|now|this|it|off|from|into)'))) return 'act'
  if (is(/^R (?:should be|was|is) (?:an? )?(?:S|G|T)$/)) return 'act'
  // "Would you take this": his call, before "would you" is only politeness.
  if (/^(?:(?:ok|so|hey|q|and|but) )*would you (?:take|buy|sell|S|hold|trade|enter|close|get|do|wait|short|long|be)\b/.test(text) && !found.last) return 'should'

  if (is(/^why do i (?:even |still |ever )*(?:trade|bother|do this|try)(?: (?:anymore|any more|at all|this|man|bro))*$/)) return 'feeling'
  if (is(/^(?:that|this|it) (?:one |trade |R |S )?(?:really |still |just |kind of )*(?:hurts?|stung|stings|sucks|sucked|was (?:so |really |pretty |a )*(?:bad|rough|brutal|painful|clean|nice|good|sick|easy|dumb|stupid|ugly|perfect|beautiful|tough)(?: one)?)$/)) return 'feeling'
  if (!is(ASKS)) {
    const only = is(FEELS_SO) && found.states.length > 0 && !/^(?:fomo|greedy|bored)$/.test(found.states[0]!.id) && found.days.every((d) => d.label === 'today')
    if ((is(FEELS) || only) && !is(/\b(?:how|what|why|which|should|record|rate|trades?|S|T)\b(?!.*\b(?:take|this)\b)/) && !is(/^i can not (?:see|find|open|import|get it to)\b/)) return 'feeling'
    if (is(starts('i (?:should|could|would) (?:not )?have')) && !is(any('taken|took|been in|S|M'))) return 'feeling'
  }
  if (is(whole('(?:i am )?(?:done|out|cooked|over it|so done)(?: D| for (?:the day|D|today))?'))) return 'feeling'

  // He says a count of Q's is off.
  if (is(any('(?:you|it|q|D|calendar|page) (?:said|says?|show|shows|showing|have|has|got|counted) (?:only |just )?(?:\\d|one|two|three|four|five)', 'missing (?:a|one|my) (?:S |M |T )*trade', '(?:where is|where did) my (?:S |M |T |other |last )*trade', 'trade is missing', 'not showing|did not count|is not there'))) return 'count'
  return undefined
}

// ---------------------------------------------------------------- what a word means, and where price will go

/** "Whats the CE", "what is a mean threshold", "what does vwap mean again": all of it is a name Learn has a line for. */
const A_NAME = /^what (?:is|are|does|do) (?:an? |the )?(.+?)(?: (?:again|exactly|really|mean|then|called|even|in (?:ict|trading)|(?:of|in|on) (?:an? |the )?(?:gap|fvg|ifvg|order block|ob|range|move|leg|swing|chart|day|session)))*$/
const inLearn = (name: string): boolean => {
  const plain = name.replace(/[^a-z0-9]+/g, ' ').trim()
  return partIn(plain)?.join(' ') === plain || namesIn(plain).some((one) => one === plain.replace(/(?<=\w{3})s\b/g, ''))
}

const meaning: Group = ({ is, mine, found, words }) => {
  const worth = any('(?:ticks?|points?|handles?)\\b.*\\b(?:worth|value|in an? (?:tick|point|handle))', 'per (?:point|tick|handle)', '(?:tick|point) value', 'how much is (?:an?|one|1) (?:M )?(?:tick|point|handle)')
  if (is(worth) && !is(any('(?:did|do|am|was|have) i', 'my'))) return 'define'
  if (is(any('define|definition|meaning|stands? for|teach me|lesson on|(?:quiz|test) me on', 'what (?:does|do) (?:an? |the )?\\S+(?: \\S+)? mean', 'means what', 'remind me what (?:an? |the )?T'))) return 'define'
  if (is(/^explain\b(?!.*\b(?:my|day|D)\b)/)) return 'define'
  if (is(/^how (?:does|do) (?:an? |the )?T(?: \w+)? work$/)) return 'define'
  if (is(/^how do (?:i|you) (?:spot|find|draw|use|mark|identify|read|enter|trade) (?:an? |the )?T/) && !found.days.length) return 'define'
  if (mine) return undefined
  const name = A_NAME.exec(words)?.[1]
  if (name && inLearn(name)) return 'define'
  if (is(/^what is the difference (?:between|in|of)\b.*T/)) return 'define'
  if (is(/^what (?:is|are) (?:an? |the )?(?:T|N|E|P|X|r|r multiples?|expectancy|profit factor|risk reward|drawdown)(?: (?:again|exactly|really|mean|then|setup|trade|swing|in (?:ict|trading)|called|even))*$/) && !found.days.length) return 'define'
  if (is(/^what (?:is|are) (?:an? )[a-z]+(?: again)?$/)) return 'define'
  return undefined
}

const COMING = /^(?:tomorrow|next week|next month|next weekend)$/
const PRICE = 'M|price|the market|market|it|we|they|this'
const WILL_DO = '(?:going to|headed|heading|about to|going (?:up|down|higher|lower)|bullish|bearish|go\\b|hold|bounce|break|reverse|hit|reach|tap|run|be\\b|continue|drop|rip|dump|pump|close|fill|S|Y)'

const ahead: Group = ({ is, says, found }) => {
  if (is(new RegExp(String.raw`\bwhere (?:(?:is|are|does|do|will|you think) )*(?:${PRICE})\b.*(?:going|headed|heading|go\b|end|D)`))) return 'future'
  if (is(/^will (?!i\b|you\b)/) || is(starts(`(?:you )?(?:think|reckon|guess|figure|bet) (?:${PRICE})`))) return 'future'
  if (is(new RegExp(String.raw`^(?:are we|is (?:it|M|price|this|that|the market|D)|does (?:it|this)) ${WILL_DO}`))) return 'future'
  if (is(/^(?:is|are) (?!i\b)[a-z]+ going to\b/) || is(/^(?:does|do) (?:it|this|that|M|price|the market|things) look (?:like )?(?:bullish|bearish|weak|strong|heavy|S)\b/)) return 'future'
  if (is(/^what (?:is|are) (?:the )?(?:market|price|M) (?:doing|at|trading)\b(?!.*\b(?:me|my)\b)/)) return 'future'
  if (is(/^(?:M )?(?:bullish|bearish)(?: or (?:bullish|bearish))?(?: (?:D|here|now|M|on M|right now))*$/)) return 'future'
  if (is(any('targets? (?:for|on) (?:M|D|today|tomorrow|price)', 'what (?:is|will|does) (?:the )?(?:market|price|M|D|it) (?:going to|gonna|do|look like|be)', 'predict|prediction|forecast|outlook'))) return 'future'
  if (is(/^(?:will|am) i (?:be |going to )/) && !says(any('pass|passed|passing|eval|funded|payout|target')) && !is(/\bdown\b|\bup\b.*C/)) return 'future'
  if (found.days.some((d) => COMING.test(d.label) && d.label !== 'tomorrow') && !says(any('plan|write|wrote|say|said|rule|remind|payout'))) return 'future'
  return undefined
}

// ---------------------------------------------------------------- his rules, his call, his account

/** Fear in as many words: why he let one go, or how he felt on one he took. */
const AFRAID = 'too scared|scared|afraid'
/** He let a setup go, every way he says it; the fear in his lists stands beside them as P. */
const LET_GO = [
  'skip(?:s|ped|ping)?|pass(?:ed|ing|es)? (?:on|up)|pass(?:ed)?(?= R\\b)|passed(?= (?:S|T|M|setups?|trades?|ones?)\\b)',
  '(?<=(?:what|which|how many|ones?|setups?|trades?|S|T)(?: \\w+)? (?:(?:did|have) )?i )pass(?:ed)?',
  'miss(?:ed|ing|es)?(?: out(?: on)?)?|(?:that |which )?got away(?: from me)?',
  '(?:let|letting|lets) (?:S |M |T |R |it |them |one |some |that |this |anything |something )*(?:go|slide|get away|pass)',
  'hesitat(?:e|es|ed|ing|ion)|freez(?:e|es|ing)(?: up)?|froze(?:n)?(?: up)?|chicken(?:s|ed|ing)?(?: out)?|(?:pussie[sd]|pussy|pussying|bitch(?:ed|ing)?)(?: out)?',
  '(?:turn|turned|turning) down|(?:sat|sit|sitting|stayed|staying) out|back(?:ed|ing) out(?: of)?|psyched (?:myself )?out(?: of)?|talk(?:ed|ing)? myself out(?: of)?',
  'did (?:i )?not (?:i )?(?:end up )?(?:take|taking|enter|pull(?: the trigger)?|get in|trade it|fill|go)|do not (?:take|pull the trigger)|(?:not|without) tak(?:ing|en)|never (?:took|take|got in|entered)|(?<=\\b(?:but|and) )(?:did )?not (?:take|taken|enter|get in)',
  '(?:stop(?:s|ped|ping)?|keep(?:s|ing)?|kept|h[eo]ld(?:s|ing)?) me from (?:taking|entering|getting in|pulling the trigger|clicking)',
  '(?:should|could) have (?:taken|took|been in)|would have taken'
].join('|')
export const PASS_ON = `${LET_GO}|${AFRAID}`
const PASSED = any(PASS_ON, 'P')
const LET_ONE_GO = any(LET_GO)

const RULES = any(
  'rules?|disciplin\\w*',
  '(?:supposed|meant|allowed) to (?:stop|quit|be done|trade)|(?:when|what (?:time|hour)) do i (?:stop|quit|have to stop)',
  '(?:my|the) (?:daily )?(?:stop|limit|max|loss) (?:for )?(?:D|the day)|(?:daily|day) (?:stop|limit|max|loss)|(?:over|past|under|at|hit|hits|hitting|near) (?:my|the) (?:max|limit)',
  '(?:follow|stick to|stuck to|kept to|keep to|followed) (?:the |my )?(?:plan|cutoff)',
  'how many (?:more )?(?:trades? |S )?(?:do i have |have i got |can i take |are )?left|trades? left',
  '(?:max|maximum) (?:daily |day )?loss(?:es)?(?= *(?:$|\\||\\?|a day|per day|for D|for the day))|how much (?:more )?(?:can|may|am) i (?:still |allowed to )*(?:lose|risk)(?: D| a day| per day)?$'
)
const HIS_LIMITS = any('cutoff|cut off|max trades|trades? limit|loss limit|daily (?:max|limit)|max loss')

const isPassed = (q: Look): boolean => q.is(PASSED)

/** "What am I doing good", and never one trade, one setup or one day of his: how that went is another question. */
const DOING_GOOD = any(
  '(?:what|anything|something|which things) (?:am|are|have|do) (?:i|we) (?:\\w+ )?(?:been )?(?:doing|do) (?:\\w+ )?(?:good|well|right|great)',
  'am i doing (?:anything|something) (?:good|well|right)',
  'what (?:is|has been) (?:going (?:good|well|right|great)|working)(?: for me)?(?: (?:lately|right now|now|these days|so far|D))*$',
  '(?:what|which) (?:are|is) my strengths?',
  'tell me (?:something|what i do) (?:good|well|right)'
)
/** Setups let go in ways the words for one do not have: "left on the table", unless he asks how much money, and "keep my eye open for". */
const ON_THE_TABLE = any('(?:what|which|how many)(?: \\w+)* (?:leave|left|leaving)(?: \\w+)* on the table')
const LEFT_MONEY = any('how (?:much|many) (?:money|dollars|cash)(?: \\w+)* (?:leave|left|leaving)(?: \\w+)* on the table')
const EYE_OPEN = any('(?:keep|have) (?:my|an) eyes? (?:open|out|on|peeled)')
const early: Group = ({ is, found }) => {
  // "How much money did I leave on the table": on the ones he let go, unless he names a trade he was in.
  if (is(LEFT_MONEY) && !found.trade && !found.outcome && !is(any('trades?|back'))) return 'passes'
  if (is(ON_THE_TABLE) && !is(any('how much|money|dollars|points?|profit'))) return 'passes'
  // "How far did they go": only what he was not in has gone anywhere without him.
  if (is(any('how far (?:did|have|would) (?:they|those|these|the ones?)(?: \\w+){0,4} (?:go|gone|went|run|ran|move|moved)'))) return 'passes'
  if (is(EYE_OPEN) && !is(any('price|level|market'))) return 'passes'
  const narrowed = found.tags.length + found.sides.length + found.markets.length + found.clocks.length + found.weekdays.length + found.states.length + found.mistakes.length > 0 || found.trade !== null || found.last !== null
  return is(DOING_GOOD) && !narrowed ? 'good' : undefined
}

const rules: Group = (q) => {
  const { is, says, found } = q
  const passed = isPassed(q)
  // What he wrote, when he says so in as many words: before the rules, the skips and the "what if" it may be about.
  const told = is(any('i (?:said|wrote|noted|told|set)', '(?:thing|rule|line|note|words?) (?:i|for|on|about)', 'told myself|my rule|did i (?:say|write)'))
  // "What rule do I have on Fridays" is his rule; "what have I said of my rule" what he wrote of it.
  if (told && !says(/^what if\b/) && (passed || is(any('if i')) || (is(any('my rule')) && is(any('i (?:said|say|wrote|write|noted|told)')))) && !is(any('follow|broke|break|stick|stuck'))) return 'quote'
  if (is(any('what (?:should|can|do|could) i (?:need to )?(?:stop doing|fix|work on|change|improve|do better|do different(?:ly)?|focus on)'))) return 'why'
  // "Should I bother with MNQ, how have I done on it": the record is what he asks for.
  if (is(any('my (?:record|stats?|win rate|numbers)')) && is(/^should i\b/)) return 'record'

  if (is(RULES) || found.states.some((state) => state.id === 'disciplined')) return 'rules'
  // "Did I stop on time yesterday", "did I quit when I was supposed to".
  if (says(/\bdid i (?:stop|quit|finish|shut it down|walk away|get out) (?:trading )?(?:on time|when i (?:should|was supposed|said|planned|had to))/)) return 'rules'
  if ((is(HIS_LIMITS) || (says(any('max loss')) && !is(any('was|were|ever|single|one')) && !found.days.length)) && !says(any('eval|evals|evaluation|funded|payout|payouts|challenge|combine|phase|account'))) return 'rules'
  if (is(any('how many (?:more )?(?:trades?|S) (?:can|may|am i|do i get)')) && !is(any('taken|took'))) return 'rules'
  if (is(any('what did i do (?:wrong|right|bad|good|well)')) && found.days.length > 0) return 'rules'

  if (is(any('what (?:all |else )?(?:do|have|did|are) you (?:remember|remembered|remembering|saved?|keep|kept)', '(?:your|my) (?:memory|memories)', 'what (?:have|did) i (?:tell|told|ask|asked) you to (?:remember|keep|save)')) || is(/^memory$/)) return 'memory'
  if (is(any('what (?:is|are) (?:my|the) (?:\\w+ )?(?:patterns?|habits|tendenc\\w+)|(?:any|what|which|see|find|spot) (?:any |my |the )?patterns?|(?:what|anything)\\b.*\\bstands? out|what do you see in my (?:trades?|trading|journal|history)'))) return 'me'
  if (is(any('what (?:do you|all do you|have you) (?:know about me|got on me|learned? (?:about|on) me)', 'know (?:about )?me')) || is(/\bhow i trade$/)) return 'me'

  // "Should have" looks back, and is judged by what he wrote.
  const looksBack = is(/^(?:was|were) (?:i|it) (?:right|wrong|smart|dumb|stupid)\b|^(?:good|bad|right|smart|dumb) (?:call|move|idea) \w+ing\b|^good call P/) || is(any('should (?:i|we) (?:not )?(?:have|not have)', 'should not i have', 'i should not have'))
  if (looksBack) return passed || is(any('should (?:i|we) have (?:taken|traded|entered|been in|S|gone)')) ? 'passes' : 'rules'
  if (is(any('which (?:of |ones? )?(?:D |of |them |trades? )*(?:was|were) (?:dumb|bad|stupid|mistakes?|good)'))) return 'rules'
  return undefined
}

const HIS_CALL = [
  /^(?:is|would|will) (?:it|that) (?:be )?(?:a )?(?:dumb|stupid|smart|bad|ok|okay|good|fine|worth|wise)(?: idea| move| time)? (?:to|if)\b/,
  /^(?:do|can|could) i (?:take|S|hold|close|get (?:in|out)|enter|buy|sell|add|trim|cut|size|wait|re ?enter|go|scale|trust|chase) ?(?:(?:it|this|that|here|now|again|one|another|up|down|yet|R|T|in|out|S|more|the T|or)\b.*)?$/,
  /\bdo i (?:S|take|buy|sell|enter|hold|close|chase) (?:it|this|that|here|now)\b/,
  /^where (?:should|do|would|can) (?:i|my) (?:stop|target|put|place|set|get|take|move)\b/,
  /^(?:the |T |M )*(?:(?:S|buy|sell) (?:here|now|this|it)|(?:buy|sell) (?:off|from|into))\b/,
  /^take (?:the |this |that )?(?:S|T|it|trade)\b/,
  /^(?:is|are|was) (?:this|that|it|here|there|these)(?: even| really)? (?:an? |the )?(?:good|bad|clean|valid|nice|decent|solid|worth|ok|smart|great|time|T|S|E|X|a\+)/,
  /^(?:good|nice|decent|bad|valid|clean) (?:spot|place|time|entry|S|T|idea|level|area)/,
  /^am i (?:good|clear|ok|safe|allowed|done|supposed|ready|fine)\b/,
  /^(?:can|may|do) i (?:size up|trade more|take (?:another|one more|this|it|more)|go bigger|keep (?:trading|going)|trade (?:now|D|today))/,
  /^(?:ready|time) (?:for|to) (?:more )?(?:size|size up|go bigger)\b/,
  /^would you\b|^what would you do\b/,
  /^(?:hold|wait|take it|get out|get in|stay)(?: (?:or|here|it|now|in|out)\b.*)?$/
]
/** "Which setups should I drop": the ones that lose, from his own trades. */
const SHOULD_DROP = 'should i (?:(?:just|really|maybe|probably|even|ever) )*(?:drop|avoid|cut|ditch|skip|not|stop (?:trading|taking) (?:S|T|M|K))'

/** "Which of those is there more of", "more longs or shorts", "how many longs vs shorts": how many there are of each. */
const MORE_OF = /\b(?:do|did|am|have|was) i (?:(?:even|ever|usually|really|always|mostly|just|been) )*(?:trad(?:e|ing|ed)|tak(?:e|ing|en)|do|doing|done|use|S)\b.*\b(?:more|less|fewer)\b(?! than (?:\d|N\b))/
const moreOf: Group = (q) => {
  const { is, found } = q
  const parted = twoSides(q) || found.order !== null || found.states.length + found.mistakes.length + found.weekdays.length + found.clocks.length + found.sides.length + found.markets.length + found.tags.length + found.books.length > 0
  if (is(MORE_OF) && !isPassed(q)) return parted || is(/\b(?:which|what)\b/) ? 'count' : undefined
  return twoSides(q) && !isPassed(q) && is(/^how many\b/) && !is(any('G|won|win|lose|lost|worked|paid|percent|days?|weeks?|points?|r')) ? 'count' : undefined
}

const hisCall: Group = ({ is, found }) => {
  // "How long do I hold it", "do I hold longs longer than shorts": what he does, not what to do.
  if (is(/^(?:(?:and|so|ok) )*how long (?:do|did|does|am|was)\b|\bdo i hold\b.*\b(?:longer|than|too long|long enough|too short)\b/)) return undefined
  // "How should I think about next week" asks for talk, and Q has none of its own.
  if (is(any('how (?:should|do|would) (?:i|we|you) (?:think|feel|approach|look at|go about|handle|deal with)(?! (?:when|after|on))'))) return null
  if (is(any('should (?:i|we)')) && !is(any(`(?:what|which|when)\\b.*\\b${SHOULD_DROP}`))) return 'should'
  if (HIS_CALL.some(is)) return 'should'
  if (is(any('worth (?:it|taking|trading|holding|a (?:shot|try))')) && !found.clocks.length) return 'should'
  if (is(any('(?:thoughts|opinion|think|feel) (?:on|about|of) (?:this|that|it|taking|(?:the |an? )?(?:S|T|chart))')) && !is(/\b(?:did|was|were|my) i?\b/)) return 'should'
  // What he plans for a day that is still to come.
  const next = found.days.some((d) => COMING.test(d.label))
  if (is(/\b(?:plan|look for|watch|expect|focus on|levels)\b.*\b(?:D|tomorrow)\b/) && (next || (found.days.some((d) => d.weekday) && is(any('is|should|do i')) && !is(any('was|did|had'))))) return next && is(any('levels?')) ? 'level' : 'should'
  if (is(/^(?:game ?)?plan (?:for )?D$/) && found.days[0]?.weekday) return 'should'
  return undefined
}

const account: Group = (q) => {
  const { is, found } = q
  if (isWhatIf(q)) return undefined
  if (is(any('(?:left|need|needed|remaining|to go)\\b.*\\b(?:B|account)', '(?:B|account)\\b.*\\b(?:left|remaining|to go)'))) return 'account'
  if (is(any('payouts?|paid out|balance|trading days (?:do i|left|to)|consistency', 'can i (?:still )?lose \\d+', 'get(?:ting)? funded', 'how much (?:can i|do i (?:have|need))', '(?:hit|lose|losing|blow|blew|blown|blowing|fail|failed) (?:my |the |this |an? )?(?:eval|account|funded|evaluation)'))) return 'account'
  const passing = is(/\b(?:pass|passing|passed)\b(?! (?:on|up|S|T|M|R|setups?|trades?|ones?)\b)/)
  if (passing && !is(/\b(?:what|which|how many|ones?|setups?|trades?|S|T)(?: \w+)? (?:(?:did|have) )?i pass/)) return 'account'
  if (is(any('room|buffer|cushion')) && is(any('left|do i have|much|more'))) return 'account'
  if (is(any('target')) && is(any('how far|how much|how close|away|off|left|from')) && !found.trade && !isPassed(q)) return 'account'
  if (is(any('drawdown')) && is(any('my|left|trailing|room|at|limit|eval|how much|how close')) && !is(any('(?:max|biggest|worst|deepest) drawdown'))) return 'account'
  return undefined
}

// ---------------------------------------------------------------- a what-if, and the setups he let go

const WHAT_IF = [
  /^(?:simulate|replay|re ?run)\b(?! (?:the |my |a )?(?:session|recording|video|clip|footage))/,
  /^(?:take out|take away|remove|drop|leave out|cut out|strip out)\b.*\b(?:where|what|how) (?:am|is|are|do|does|would)\b/,
  /^cut (?:everything|all|out)\b.*\bwhat\b/,
  /\band done\b.*\bwhat\b/,
  any(
    'what if',
    '(?:how|where|what) would (?:i|my \\w+|it) (?:be|look|have|stand|do)|what would (?:that|it|this) (?:look|be|have)|what would (?:i|my|it|that) .*\\b(?:be|look|have)',
    'if i (?:had |have |would |just |only |never |always |simply )*(?:only|never|stopped|stop|quit|skip\\w*|cut|took|take|traded|held|was done|was|did not|left|kept|sat|capped|ended|had|traded|walked)',
    'would i (?:still )?(?:be|have been|have made) (?:up|down|better|green|profitable|more|at|worse)'
  )
]
const isWhatIf = (q: Look): boolean => WHAT_IF.some(q.is)

const passes: Group = (q) => {
  const { is } = q
  if (is(any('cost|costs|costing')) && is(any('being (?:an? )?(?:pussy|bitch|chicken|coward)'))) return 'passes'
  if (!isPassed(q) || is(/\bmiss(?:ed|ing)? (?:my |the )?(?:target|stop|G)\b/)) return undefined
  // "Took it scared" is a trade he took; "those I skipped" is none, whatever else he says.
  const took = is(any('took|taken|take it|entered|got in|traded')) && !is(/\b(?:not|never) (?:\w+ )?(?:taken|took|take)\b|should have/)
  if (took && !is(any('cost|costing|how many|which|skip\\w*|pass(?:ed)? on|miss\\w*'))) return undefined
  if (isWhatIf(q) && !is(any('(?:ones?|setups?|trades?|S|T) i', 'cost|costing'))) return undefined
  // "Am I any good when I'm scared" is about the trades he took that way.
  const only = !is(LET_ONE_GO) && is(/\b(?:when|where|if|while|because|whenever) i (?:am|was|get|got|feel|felt) (?:too |so |a bit )?(?:P|scared|afraid)\b(?!.*\b(?:cost|skip|pass|miss|how many)\b)/)
  return only ? undefined : 'passes'
}

// ---------------------------------------------------------------- his notes

const WROTE = [
  'write|wrote|written|writing|say|said|saying|note|noted|tell|told|put|keep (?:telling|saying|writing)|log|mark|marked',
  'thinking|think|feeling|feel|planning|plan|planned|want to|looking (?:for|at)|learn|learned|figure|remind|promise|promised',
  'seeing|see|watching|watch|eyeing|expecting|expect|hoping|notice|noticed|noticing'
].join('|')
const NOTES = [
  any(`what (?:did|have|was|were|do|am|had) i (?:\\w+ )?(?:${WROTE})`),
  any('(?:what|when|where) (?:else )?i (?:said|say|wrote|write|noted|told (?:you|myself))'),
  any('notes?|wrote|written|write|lessons?|my (?:head|mind)|headspace|do you remember|i told you|i was (?:thinking|feeling)|where i (?:said|wrote|noted)'),
  any('(?:did|have|was) i (?:ever |even |also )*(?:say|said|mention|mentioned|note|noted|call|called|bullish|bearish|feeling|thinking|promise|promised)'),
  any('(?:my|the|any|a) (?:plan|bias|ideas?|thoughts?|lessons?|mindset|mood|journal|gameplan|game plan|levels|read|take|view|outlook|call|write ?ups?)'),
  any('how (?:was|did) i (?:feel|feeling|sleep|slept)', 'how (?:much|long|many hours) did i sleep'),
  any('why did (?:i|we) (?:take|enter|S|get (?:in|out)|close|hold|cut|exit)')
]
const TAKEN = any('traded?|taken?|took|played|done|been in')
const SEEN = any(
  'have (?:i|we) (?:ever )?(?:seen|(?:traded|had|done|taken|been in) (?:this|that|it|one))',
  '(?:last|other) times? i (?:saw|seen|marked|noted|see|had) .*|when did i last (?:see|have|mark|note|draw)|(?:pull|bring) up my last|similar',
  'reminds? (?:you|me) of(?!.*rule)',
  '(?:trades?|S|T|setups?|reads?|notes?|ones?|days?|anything|something) like (?:this|that|it|these)'
)

/** When he began and when he stopped, on a day or as a rule. */
export const ITS_HOURS = any('(?:when|what time|how (?:late|early)) (?:did|do) i (?:usually |normally |typically |tend to |mostly )*(?:stop|start|finish|begin|quit|trade)(?! (?:M|S|T|losing|winning|best|worst|better|worse|well))')
/** "How often is my bias right", "was I wrong on direction": how his call went, and nothing he wrote. */
const HIS_READ = /\b(?:bias|reads?|direction|calls?)\b.*\b(?:right|correct|wrong|accurate|accuracy)\b|\b(?:right|correct|wrong) (?:on|about|with) (?:my |the )?(?:bias|read|direction)\b/
const notes: Group = (q) => {
  const { is, found } = q
  if (is(HIS_READ) && !is(any('why|what (?:was|is|did)'))) return undefined
  if (is(ITS_HOURS)) return is(any('do i')) ? 'record' : 'recap'

  // The number of a level.
  const level = found.tags.some((tag) => LEVELS.has(tag.id) || tag.id.startsWith('session-hl'))
  if (level && (is(any('(?:what|which) (?:price|number)')) || is(/^(?:the )?T(?: number| level| price)?(?: D| from my notes| in my notes)*$/))) return 'level'
  if (level && is(/\bwhat (?:did i have|was|is|do i have)(?: (?:for|as|the|my))* (?:F )?T(?: (?:D|at|i wrote|i had|i have|i marked|price|level|for))*(?:$| D| i | at)/)) return 'level'
  if (is(/\bwhere (?:is|was|are|were|did i (?:have|mark|draw|put|see)) (?:the |my )?(?:F )?T/)) return 'level'
  if (is(any('(?:what|which)(?: is the| are the| is my| are my)?(?: F)? levels?', 'levels? (?:(?:was |am |were )?i (?:had|have|marked|wrote|am|was|watching|watch|looking|drew)|for|D)'))) return 'level'

  // What he saw before, and what price did then.
  if (!isWhatIf(q)) {
    // "Have I taken this breaker short before" asks for his trades, and how many they were; what he saw is in his notes.
    if (is(SEEN)) return is(TAKEN) && found.tags.length ? 'count' : 'seen'
    if (is(any('seen? (?:this|that|it|one|these|something|anything|an?|the|T|like)')) && is(any('before|like|have i|ever'))) return 'seen'
    if (is(any('looks? (?:like|familiar)')) && !is(any('how (?:does|do|did|is)')) && !is(starts('what|show'))) return 'seen'
    if (is(/\blast time\b.*\b(?:we|it|price|M|the F|T|this|happened|closed|broke|F|i (?:had|saw|got))\b|\blast time$/) && !found.last) return 'seen'
  }
  // How he feels when he loses is told by the moods he tagged.
  if (found.outcome && is(any('(?:note|noted|tag|tagged|log|logged|mark|marked|write|wrote) (?:down )?(?:my |a )?(?:mood|mindset|headspace|feelings?|state)'))) return found.outcome === 'win' ? 'best' : 'worst'
  if (is(/\b(?:mood|mindset|headspace|feelings?)\b.*\bwhen i (?:\w+ )?(?:win|lose|am (?:winning|losing|G))\b/)) return is(any('win|winning')) ? 'best' : 'worst'
  if (NOTES.some(is) || (is(any('what was different')) && is(any('day')))) return 'quote'
  return isWhatIf(q) ? 'whatIf' : undefined
}

// ---------------------------------------------------------------- figures from his trades

const GOOD_AT = any(
  'top (?:\\w+ )?(?:setups?|T|trades?|days?|hours?|times?|markets?)',
  'best|strongest|favorite|most profitable|most (?:of my )?(?:money|wins|profit)|my edge|make (?:the |me )*(?:the )?most|mak(?:es|ing) me (?:the )?most',
  'rank(?:ed)?(?: \\w+)? (?:setups?|T|hours?|days?|markets?|sessions?)',
  '(?:what|which|whats)(?! (?:did|do|have|will|am) i)(?: \\w+){0,4} (?:works?|working|pays?|paying|making me money|makes me money)|what (?:am|do) i (?:good|do well|best)'
)
const BAD_AT = any(
  'worst|weakest|lose (?:the |me )*(?:the )?most|losing (?:the )?most|least profitable|not working|what sucks|where (?:do|am) i los(?:e|ing)',
  '(?:hurts?|hurting|killing|kills|costs?|costing|sucks?|bleed(?:s|ing)?)(?: me)? (?:the )?most',
  '(?:what|which)(?: \\w+){0,3} (?:is|are|does|do) not (?:work|working|pay|paying)|what (?:am|do) i (?:bad|worst|terrible|weak|weakest|do worst)',
  '(?:what|which)(?: (?!(?:did|does|do|has|have|would|was|is)\\b)\\w+){0,3} (?:hurts?|kills?|sucks?|costs?|loses?)|(?:what|which)(?: \\w+){0,3} (?:is|are) (?:killing|hurting|costing|bleeding) me',
  '(?:what|which|when)\\b.*\\bshould i (?:(?:just|really|maybe|probably|even|ever) )*(?:drop|avoid|cut|ditch|skip|not)|(?:what|which|should)\\b.*\\bstop trading|what (?:should i|do i) stop (?:trading|taking)|what (?:would|should) you (?:cut|drop|avoid|ditch|skip)',
  '(?:what|which|when|where)\\b.*\\b(?:screw|mess|fuck) up'
)
/** Two sides named with a word that weighs them. */
const AGAINST = [any('versus|compar(?:e|ed|ing|ison)|difference|than(?! \\d)|better or worse|beats?|beating'), /\b(?:S|M|T|C|K|B|O|D) or (?:the |an? |on |in |with |is it )*(?:S|M|T|C|K|B|O|D|N)\b/]

/** Two sides of one slot: longs and shorts, two markets, two clocks, a tag with and without it. */
const twoSides = ({ found, follow, is }: Look): boolean =>
  several(found.sides.map((s) => s.side)) ||
  several(found.markets.map((m) => m.key)) ||
  several(found.books.map((b) => b.book)) ||
  several(found.weekdays.map((w) => w.weekday)) ||
  found.clocks.length > 1 ||
  found.tfs.length > 1 ||
  found.both ||
  (found.days.length > 1 && !follow) ||
  found.without.some((gone) => found.tags.some((tag) => tag.id === gone.id)) ||
  (is(any('versus|or|than')) && (several(found.states.map((e) => e.id)) || several(found.mistakes.map((x) => x.id))))

const biggest: Group = ({ is, found }) => {
  // "Is 9 to 10 my best hour", "are Fridays my worst day": that one beside the others.
  if (is(/^(?:is|are|was|were) (?:(?:the|my|an?|trades?|ones?|setups?|on|in) )*(?:[KCTSMBEXO] )+(?:(?:really|still|actually|always|even|trades?|setups?) )*(?:my |the |one of my )(?:best|worst|strongest|weakest)\b/)) return 'compare'
  if (is(any('(?:highest|best|top|strongest) (?:win|hit) rate'))) return 'best'
  if (is(any('(?:lowest|worst|weakest) (?:win|hit) rate'))) return 'worst'
  if (is(any('(?:what|which) (?:emotions?|moods?|feelings?|mindsets?|states?)', 'how (?:do|did|am) i (?:usually |normally )?(?:feel|feeling) (?:when i|(?:on|in) (?:an? |my |the )?G)'))) return found.outcome === 'win' || is(any('win|wins|winning|won|make|best')) ? 'best' : 'worst'
  if (is(any('(?:what|which) (?:mistakes?|X)\\b.*\\b(?:cost|costs|costing|hurts?|hurting|los\\w+)'))) return 'worst'
  if (is(any('(?:what|which) (?:trade|one|S|fill)\\b.*\\b(?:hurts?|hurting|cost|costs|killed|killing) (?:me |us )?(?:the )?most'))) return 'biggest'
  // "Which setup is my best this week": a setup, and no trade of the week.
  if (is(/^(?:(?:what|which) (?:setup|model|side|market|session)s?|(?:what|which) of my (?:setups|models)) (?:is|are|was|were) (?:my |the )?(?:best|worst)\b/) && !is(any('S or|M or'))) return is(any('worst')) ? 'worst' : 'best'
  // The biggest there was, never the most he allows himself.
  // "The worst of my last ten": that one trade.
  if (is(/\b(?:best|worst|biggest|smallest)(?: (?:ones?|trades?))? L/) && Math.abs(found.last ?? 1) > 1) return 'biggest'
  if (is(any('max (?:S |M )*(?:G|loss|win|gain|profit)')) && (is(any('was|single|ever|one')) || found.days.length)) return 'biggest'
  if (is(any('(?:biggest|largest|fattest|smallest|highest|lowest|juiciest) (?:single |ever |S |M |T |E |X )*(?:G|trade|day|gain|profit|win|loss|drawdown|hit|r|week|month|D)', '(?:best|worst) (?:single |ever |S |M |T )*(?:trade(?! to)|G|one ever|fill|entry|week|month|D)'))) return 'biggest'
  if (!found.weekdays.length && is(any('(?:best|worst|biggest|greenest|reddest|largest|most) (?:single |ever |trading |G |green |red )*day(?! of the week| to trade)'))) return 'biggest'
  if (is(any('in a (?:single )?day|streaks?|in a row|consecutive|drawdown|most trades'))) return 'biggest'
  if (is(any('most (?:i |i have |i ever |have i |money )*(?:ever )?(?:lost|made|won|lose|make|down|up)')) && !is(any('setup|time|hour|day of'))) return 'biggest'
  return undefined
}

/** What he asks for by name, and how many of that kind stand on the line: two setups are the comparison itself. */
const BY_NAME: ReadonlyArray<[named: RegExp, sides: (found: Found) => number]> = [
  [/\b(?:best|worst|top|strongest|weakest) (?:setup|model)\b/, ({ tags }) => tags.length],
  [/\b(?:best|worst|top) (?:hour|time)\b/, ({ clocks }) => clocks.length],
  [/\b(?:best|worst) (?:trading )?day\b/, ({ weekdays, days }) => weekdays.length + days.filter(({ from, to }) => from === to).length],
  [/\b(?:best|worst) (?:market|instrument|ticker)\b/, ({ markets }) => markets.length],
  [/\bhow many (?:green |red |good |bad |winning |losing |losers |winners )?(?:days|weeks)\b|\bwhat size\b|\bhow many (?:contracts|micros|minis)\b|\bby day\b|\bbiggest \w+/, () => 0]
]

const weighed: Group = (q) => {
  const { is, found, at } = q
  // "My best setup this week or last week": that one for each side, not which side does better.
  if (twoSides(q) && BY_NAME.some(([named, sides]) => q.says(named) && sides(found) < 2)) return undefined
  // "My average winner on longs or shorts": that figure for each side, not which side does better.
  if (is(/\b(?:average|avg|typical|usual) G\b/)) return undefined
  // "How fast am I back in after a loss": until the next one, and not how long he holds.
  if (is(any('how (?:quick|quickly|fast|soon)\\b.*\\b(?:back in|another|again|re ?enter|next)'))) return undefined
  if (is(any('how (?:long|quick|quickly|fast|soon|many (?:minutes|hours))', 'hold(?:ing)? times?|(?:average|typical|usual|normal|longest|shortest) hold|time in (?:a )?(?:trades?|G)', '(?:longest|shortest)\\b.*\\b(?:held|hold|holding|trade|been in|was in|in a)', '(?:hold|holding|stay in|sit in|held) (?:my |the |on to |onto )?G|(?:hold|held)(?: [SMTFK])? (?:longer|shorter|too long)|cut (?:my |the )?(?:losers|losses)|let(?:ting)? (?:my |the |a )?(?:G|it|them|trades?)(?: \\w+)? run'))) return 'hold'
  if (found.mistakes.some((m) => m.id === 'held-loser')) return 'hold'

  const narrowed = found.tags.length + found.states.length + found.mistakes.length + found.clocks.length + found.weekdays.length + found.sides.length + found.without.length > 0 || found.order !== null || found.size !== null
  // "Does a sweep matter", "does sleeping bad hurt me": with it beside without it.
  if (narrowed && is(any('matters?|make (?:an?|any) difference|change anything|(?:helps?|hurts?|affects?)(?: me| my \\w+)?')) && is(starts('do|does|did|is|are|how much (?:do|does|did)'))) return 'compare'
  if ((AGAINST.some(is) || (twoSides(q) && !is(starts('recap|how (?:was|were)')))) && !is(/\bmore than \d/)) return is(any('average|how big are|bigger|smaller|larger')) && found.both && !found.order ? 'average' : 'compare'
  // After "which setup is my best": "and the worst".
  if (q.follow && is(whole('(?:the )?(?:best|good ones|worst|bad ones)'))) return /worst|bad/.test(at) ? 'worst' : 'best'
  return undefined
}

const sizeAndAverage: Group = ({ is, found }) => {
  if (is(any('(?:most|max|biggest|largest|highest) (?:size|contracts|lots|micros|minis|cars)', 'what size|how many M (?:did|do|was|am|had|have) i (?:have|got|on|in|hold)|every size|size (?:do|did|was|am) i|how big (?:do|did|am|was|are|is)|how many (?:Z|contracts|micros|minis|lots|cars)', '(?:usual|normal|average|typical|regular) size|my (?:usual |normal )?size', 'traded? (?:more|bigger|over) (?:than )?\\d+')) || is(/^size\b/)) return 'size'
  if (found.size !== null && !found.size.than && is(/^(?:have|did) i (?:ever |even )?/)) return 'size'
  if (is(any('g(?:ive|ave|iven|iving)\\b.*\\bback', '(?:leave|left|leaving) (?:\\w+ )*on the table', '(?:was|were|did) i ever (?:go |get )?(?:up|green|positive|in profit|ahead|G)(?! on (?:an?|my|the) (?:trade|S|M|T))|(?:was|were|did) i (?:go |get )?(?:up|green|positive|in profit|ahead|G)(?: \\w+)?(?: (?:at all|at (?:any|some|one) point))', 'my (?:high|peak)|(?<!shows |show |showing |came |comes |come )(?:up|green) (?:at )?(?:the )?(?:most|any point)|round ?trip\\w*|peaked?|high(?:est)? (?:of|on|for) (?:the|my) day|what was i up|up .* at the most|at (?:my )?(?:peak|best|high)|off (?:my|the) high'))) return found.order || found.nth ? 'record' : 'giveback'
  // "How much did I lose on my losers this week": all of them together.
  if (is(/\bdid i (?:lose|make|win|gain) (?:on|with|from|in) (?:all )?(?:of )?(?:my |the )?G/) && found.days.length > 0) return 'record'
  if (is(any('(?:on|in) (?:an? |my |the )?(?:G|(?:good|bad|typical|normal|usual) (?:day|week|month))', '(?:do|does|is|are) (?:my |an? |the )*(?:G|(?:good|bad|typical|normal|usual|average) (?:days?|weeks?|months?)) (?:usually |normally |typically )?(?:look|like)'))) return 'average'
  if (is(/^how (?:often|frequently|much) (?:do|am) i (?:usually |normally )?(?:trade|trading|take trades?|take a trade)$/)) return 'average'
  if (is(any('average|avg|expectancy|profit factor|risk (?:to )?reward|rr|my r|what r|r multiple|typical(?:ly)?|expected value|(?:normal|usual) (?:G|L|trade|day|week|month|(?:green|red|good|bad|winning|losing) (?:one|trade|day|week|month))', 'per (?:trade|day|week|month)|trades? (?:a|per|each|every) day|(?:make|made|lose|earn|do) (?:a|per|each|every) (?:day|week|month|trade)|(?:take|trade|get|put on) (?:a|per|each|every) (?:day|week|month)|how many\\b.*\\b(?:a|per|each|every) (?:day|week|month)|a (?:day|week|month) (?:do|am|on)'))) return 'average'
  return undefined
}

const why: Group = ({ is, found }) => {
  if (is(starts('(?:show|give|list|tell|get|see)(?: me)?(?: all)?(?: my| the)? mistakes?|(?:my |the |all my )?mistakes?|where (?:is|are) my (?:biggest |main )?(?:leaks?|problems?|weakness(?:es)?|weak spots?|mistakes?)'))) return 'why'
  if (is(any('why|how come|in common|same in|what keeps|(?:hurting|killing|holding) me|wins? (?:all|always) doing right|green ones\\b.*\\bsame'))) return 'why'
  if (is(any('what (?:am|was) i doing (?:wrong|differently|right)', 'one thing\\b.*\\b(?:fix|change|work on|improve)', 'how (?:do|can) i (?:fix|improve|get better)', '(?:what|which) (?:mistakes?|X)|biggest (?:mistake|leak|problem|weakness)', 'what (?:went|goes) (?:wrong|right)|what did i do (?:wrong|right|bad|good|well)|what\\b.*\\bG (?:all )?(?:doing|do|have|had|share)'))) return 'why'
  if (is(/\bwhat (?:is|are) (?:my |the )?(?:biggest |main |real |number one |worst |most common |one )?(?:problems?|leaks?|issues?|weakness(?:es)?|weak spots?|mistakes?|X|thing)\b(?!.*\bcost)/)) return 'why'

  if (is(any('trade count\\b.*\\bproblem|overtrad\\w*|too many (?:trades|S|T|setups)|trad(?:e|ing) too much|take too many|how often do i X')) || is(/^(?:do|am|did) i (?:always |often |usually |ever |still |just |keep |really )*(?:X|forcing|disciplined)\b/)) return 'habits'
  return found.mistakes.some((m) => m.id === 'overtraded') || found.sleep !== null ? 'habits' : undefined
}

const ranked: Group = ({ is, found }) => {
  if (is(BAD_AT)) return 'worst'
  if (is(GOOD_AT)) return 'best'
  const sided = found.clocks.length + found.states.length + found.tags.length + found.weekdays.length + found.sides.length + found.markets.length + found.without.length + found.mistakes.length > 0 || found.order !== null || found.size !== null
  const times = found.clocks.length + found.weekdays.length > 0
  if (sided && is(starts('do|am|is|are|does|did')) && (is(any('better|worse|more|less|worst')) || (is(any('bad|good')) && ((times && !is(any('rate'))) || found.order !== null)))) return 'compare'
  if (is(any('better|worse')) && (sided || is(any('improv\\w*|getting')))) return 'compare'
  if (is(any('improv(?:e|ed|ing|ement)|getting (?:better|worse)|progress(?:ing)?'))) return 'compare'

  if (is(any('how many (?:r|points?|pts|ticks?|handles?)', 'how many (?:of (?:them|those|my \\w+) )?(?:worked|won|paid|hit|were (?:G|winners?|green))'))) return 'record'
  if (is(any('(?:what|which)\\b.*\\b(?:do|did) i (?:trade|take|use|get in|enter) (?:the )?(?:most|least|more|less)', 'most (?:traded|common|used)'))) return 'count'
  // "When am I tilted", "when do I chase": by the clock, how often.
  if (is(/^when (?:am|do|was|did) i (?:(?:get|most|usually|normally|feel|feeling|start|always|being|the) )*[EXP]\b/)) return 'count'
  if (is(any('how (?:many|often|frequent(?:ly)?)')) && !is(/\bhow often (?:do|does|did) (?:my |the |an? )?(?:F )?(?:S|T|M|they|it)\b.*\b(?:win|work|hit|pay|Y)/)) return 'count'
  // "Have I had a losing day this week": how many of them there were.
  if (is(/^(?:have|did) i (?:ever |even |really )?(?:had|have|get|got) (?:an? |any |one )?(?:[GL]|good|bad|losing|winning|red|green)\b/)) return 'count'
  if (is(any('number of|count')) || is(/^(?:(?:did|have) i (?:even |ever |actually |only )*|ever )(?:traded?|taken?|take|S)\b/)) return 'count'
  if (found.ended && !found.trade && is(/^(?:do|does|did) (?:(?:my|the|S|T|M|O) )*Y/)) return 'count'
  return undefined
}

// ---------------------------------------------------------------- one trade, one day, or simply how it went

const recap: Group = ({ is, found }) => {
  if (found.trade !== null || found.last !== null) return 'recap'
  // "Where am I at for the month".
  if (is(/^where (?:am|do) i (?:at|stand|standing|sit|sitting)\b/)) return found.days.length === 1 ? 'recap' : 'record'
  if (is(any('recaps?|summary|summarize|rundown|breakdown|overview|highlights|sum (?:up|it up|D up|me up)|review'))) return 'recap'
  const one = found.days.length === 1
  const only = one && !found.tags.length && !found.without.length && !found.sides.length && !found.markets.length && !found.states.length && !found.mistakes.length && !found.clocks.length && !found.weekdays.length && !found.order && !found.outcome
  const howWasIt = /^how (?:was|is|were|did|bad|good)(?: (?:it|my|the|i|bad|good))* ?(?:D|day|it)?(?: (?:go|going|look|looking|was|do|doing|been|end|ended|finish|turn|up|out|D|so far|again))*$/
  if (is(howWasIt) && (only || (!found.days.length && is(/\bday\b|^how (?:was it|did (?:i|it) (?:do|go))$/)))) return 'recap'
  const money = any('rate|pnl|money|profit|make|made|lose|lost|much|net|gross|fees?|paid|up|down|green|red|total|record|percent|percentage')
  if (one && !is(money) && (only || found.clocks.length > 0) && is(/^(?:what (?:did i do|happened|went on|was (?:going on|happening|i doing))|did i (?:trade|do anything)|D\b|how (?:did|was|were|is)|give me (?:D|C)|show me (?:D|C)|C )/)) return 'recap'
  if (is(starts('did (?:anything|something)|what (?:was i doing|did i do)')) || is(any('anything (?:good |bad |big |else )?happen|what happened')) || is(/^(?:open|open up|pull up|bring up|go to|take me to|jump to) (?:the )?D$/)) return 'recap'
  if (is(starts('(?:did|was|were) (?:my |the |that )?(?:R|S|O|L|T|M)')) && (found.ended !== null || is(any('hit|work|win|lose'))) && (found.days.length > 0 || found.trade)) return 'recap'
  return undefined
}

const record: Group = ({ is, found }) => {
  // "Will" and "might" ask what nobody knows; "who", "where" and "when" for something a record is not.
  if (is(any('will|might'))) return 'future'
  if (is(starts('who|whose|where|when (?:is|was|did|do|does|will|are|were)'))) return null
  // A bare setup, a side, a day: how it went (never what it means).
  const slot = found.tags.length + found.without.length + found.sides.length + found.markets.length + found.states.length + found.mistakes.length + found.clocks.length + found.weekdays.length + found.books.length + found.days.length > 0 || [found.order, found.size, found.tf, found.outcome, found.ended, found.but].some((value) => value !== null)
  if (slot || is(starts('how (?:is|are) my|my'))) return 'record'
  return is(any('record|stats?|statistics|win rate|hit rate|scalps?|pnl|profit(?:able|s)?|results?|performance|numbers|net|gross|fees?|commissions?|made|make|making|lost|losing|winning|doing|do i do|did i do|how am i|trades?|setups?|green|red|win|wins|up|down|percent|percentage|total|overall')) ? 'record' : null
}

const GROUPS: readonly Group[] = [said, meaning, ahead, early, rules, moreOf, hisCall, account, passes, notes, biggest, weighed, sizeAndAverage, why, ranked, recap, record]

// ---------------------------------------------------------------- what he wants to hear of them

/** "By day", "day by day", "each day this week": every one of them, and no average. */
export const EACH_DAY = /\bday by day\b|\bby (?:the )?day\b|^(?:how (?:was|were|did) |show (?:me )?)?(?:each|every) (?:single )?day\b|\bdaily (?:pnl|results?|breakdown|totals?)\b/
/** Whole days, weeks or months instead of trades: "worst day", "how many green days", "best month so far". */
export function unitOf(line: Line, text: string): Ask['unit'] {
  const kind = 'best|worst|biggest|good|bad|green|red|winning|losing|average|typical|normal|usual|a|per|each|every'
  for (const unit of ['week', 'month'] as const) if (any(`(?:${kind}) (?:single |ever )?${unit}`, `how many (?:G |green |red |good |bad )?${unit}s`).test(line.words)) return unit
  if (EACH_DAY.test(line.words) || any(`(?:${kind}|trading|many|last|G|most|single|what|which)(?: [a-z])? days?`, 'in (?:a|one|1) (?:single )?day', '(?:streaks?|run) (?:in|of|by) days', 'day streaks?', 'days (?:in a row|straight)').test(text)) return 'day'
  // "How many of my last ten days were green": of those days, not of their trades.
  if (line.pieces.some((piece) => piece.mark === 'D' && /\bdays\b/.test(piece.words)) && any('(?:how many|which|any|most|all) of (?:my |the |these |those )?D|(?:were|are) (?:all )?(?:of )?(?:my |the |these |those )?D (?:all |mostly )?G').test(text)) return 'day'
  return line.pieces.some((piece) => /^[GL]$/.test(piece.mark) && any('days?|sessions?').test(piece.words)) ? 'day' : 'trade'
}

export function measureOf(line: Line, want: Want): Measure | null {
  const marked = short(line.text)
  // "Up at any point" asks for no points.
  const text = line.text.replace(/\bat (?:any|some|one|what|this|that) point\b/g, '')
  if (want === 'passes') return any('cost|costs|costing|on the table').test(text) ? 'cost' : any('how far|work|works|worked|working|hit|run|ran|won|win|winners?|wins|paid|pay|gone|went|do after|did after|happened after|Y|G').test(short(text)) ? 'ended' : null
  if (want === 'quote') return any('learn|learned|learnt|lessons?|figured? out|(?:keep|always) (?:telling|saying|writing|repeating)|(?:tell|remind) myself').test(text) ? 'lessons' : any('ideas?').test(text) ? 'ideas' : null
  if (want === 'biggest') {
    if (any('streaks?|in a row|consecutive|straight').test(text)) return 'streak'
    if (any('drawdown').test(text)) return 'drawdown'
    if (any('(?:smallest|tiniest|lowest|littlest) (?:S |M |T |single )*(?:G|loss|losses|win|wins|winner|loser)').test(marked)) return 'least'
    if (any('most (?:S |M |T )*(?:trades?|S)|(?:trades?|S) in a (?:single )?day').test(text)) return 'count'
  }
  if (want === 'hold' && !any('average|usual|usually|normally|typically').test(text)) {
    if (any('longest').test(text)) return 'most'
    if (any('shortest|quickest|fastest').test(text)) return 'least'
  }
  if (want === 'size') {
    if (any('(?:most|max|maximum|biggest|largest|highest) (?:size|contracts?|lots?|micros?|minis?|cars?|positions?|M|Z|i)').test(marked)) return 'most'
    if (any('(?:least|minimum|smallest|lowest) (?:size|contracts?|lots?|micros?|minis?|cars?|positions?|M|Z|i)').test(marked)) return 'least'
  }
  if (any('profit factor').test(text)) return 'factor'
  if (want === 'average' && any('(?:trades|setups|S) (?:a|per|each|every) (?:day|week|month)|how many\\b.*\\b(?:a|per|each|every) (?:day|week|month)|^how (?:often|frequently|much) (?:do|am) i (?:usually |normally )?(?:trade|trading|take trades?|take a trade)').test(text) && !any('make|made|lose|lost|money|pnl|much (?:do|did|have) i (?:make|made|lose|lost)').test(text)) return 'count'
  if (any('fees?|commissions?').test(text) && !any('(?:after|net of|minus|before|with|including) (?:the |my |all )*(?:fees?|commissions?)').test(text)) return 'fees'
  if (any('gross|before (?:the |my )?(?:fees?|commissions?)').test(text)) return 'gross'
  if (any('points?|pts|ticks?|handles?').test(text)) return 'points'
  if (ITS_HOURS.test(text)) return 'when'
  if ((want === 'average' && any('risk (?:to )?reward').test(text)) || any('rr|r(?! or\\b)').test(text)) return 'r'
  if (any('rates?|percent(?:age)?|how often\\b.*\\b(?:win|wins|work|works|hit|hits|pay|pays)').test(text)) return 'rate'
  return null
}
/** The words of each of them: read, so no word Q would name as missed. */
export const MEASURED: Readonly<Record<Measure, RegExp>> = {
  fees: /^(?:fees?|commissions?|before|paid|pay|pays|paying|spend|spent|spending|charged?|charges|costs?|costing|broker|total)$/,
  gross: /^(?:gross|before|fees?|commissions?)$/,
  points: /^(?:points?|pts|ticks?|handles?)$/,
  r: /^(?:r|rr|risk|reward)$/,
  factor: /^(?:profit|factor)$/,
  most: /^(?:most|max|maximum|biggest|largest|highest|longest|ever)$/,
  least: /^(?:least|minimum|smallest|tiniest|littlest|lowest|shortest|quickest|fastest)$/,
  rate: /^(?:rate|hit|percent|percentage)$/,
  count: /^most$/,
  streak: /^(?:streaks?|row|consecutive|straight|longest)$/,
  drawdown: /^(?:drawdown|deepest)$/,
  cost: /^(?:costs?|costing|table)$/,
  lessons: /^(?:learn|learned|learnt|lessons?|figured?|out)$/,
  ideas: /^ideas?$/,
  ended: /^(?:myself|close|closed)$/,
  when: /^(?:stop|start|started|finish|finished|begin|quit|late|early)$/
}

// ---------------------------------------------------------------- the rule of a "what if"

const RESULT = 'loss(?:es)?|losers?|reds?|red ones?|l|wins?|winners?|greens?|green ones?|trades?'
const kindOf = (word: string): 'losses' | 'wins' | 'trades' => (/^(?:l|loss|loser|red)/.test(word) ? 'losses' : /^t/.test(word) ? 'trades' : 'wins')

/** What he'd have done with a trade he was in: its stop, and where he got out. He took it all the same, and only the prices say how it would have ended. */
const IN_IT = /\b(?:held|hold|let)\b.*\b(?:target|tp|run|runners?|win|longer|them|it)\b|\bstayed in\b|\b(?:moved?|moving|trail(?:ed|ing)?|tightened|widened)\b.*\b(?:stops?|breakeven|break even|be)\b/
const WAY_OUT: ReadonlySet<string> = new Set(['moved-stop', 'cut-early', 'held-loser'])

export function ruleOf(line: Line, found: Found): Rule | null {
  const words = line.words
  const count = (word: string | undefined): number => (word ? (NTH[word] ?? numberOf(word)) : 1)
  // "2 losses, then done", "stopped after my second loss", "max 2 trades".
  const done = new RegExp(String.raw`\b(${NTHS}|${A_NUMBER})\s+(?:straight |full )?(${RESULT})\s+(?:and|then)\s+(?:i am |i was |call it |just |be )*(?:done|out|quit|stop|finished|walk)\b`).exec(words)
    ?? new RegExp(String.raw`\b(?:stop(?:ped)?|quit|done|walk(?:ed)? away|out|call(?:ed)? it)\b.*?\b(?:after|at|once i (?:hit|had|took))\s+(?:my |the |a |an )?(?:(${NTHS}|${A_NUMBER})\s+)?(?:straight |full )?(${RESULT})\b`).exec(words)
  if (done) return { kind: kindOf(done[2]!), n: count(done[1]) }
  const capped = new RegExp(String.raw`\b(?:only (?:took|traded|did|had)|took|traded|(?:capped|cut|called|shut|stopped|ended) (?:it |myself )?(?:off |down |out )?(?:at|to|after)|max(?:ed)?(?: out)?(?: at)?(?: of)?|stuck to|kept it to|limited (?:it|myself) to)\s+(?:only |just )?(${A_NUMBER})\s*(?:trades?|setups?|max|a day|per day|$)`).exec(words)
  if (capped) return { kind: 'trades', n: count(capped[1]) }
  if (/\b(?:only|just) (?:ever )?(?:took|traded) (?:my |the )?first\b/.test(words)) return { kind: 'trades', n: 1 }

  // "Stopped at +300", "quit once I was down 200".
  const amount = (n: string, k?: string): number => Math.round(Number(n) * (k ? 1000 : 1) * 100)
  const money = /\b(?:up|green|made|making|hit|hitting|won|winning|down|lost|losing|red)\s+(?:money )?\$?(\d+(?:\.\d+)?)(k)?\b(?! (?:trades?|loss|losses|wins?|in a row))/.exec(words)
  if (money) return { kind: /\b(?:down|lost|losing|red)\b/.test(money[0]) ? 'down' : 'up', cents: amount(money[1]!, money[2]) }
  // "Stopped after $100 in losses", "a $200 loss limit".
  const losses = /\$(\d+(?:\.\d+)?)(k)? (?:in |of |a day in )?(?:loss|losses|red|daily loss|loss limit)\b|\bloss limit (?:of|at|to|was|is) \$?(\d+(?:\.\d+)?)(k)?\b/.exec(words)
  if (losses) return { kind: 'down', cents: amount(losses[1] ?? losses[3]!, losses[2] ?? losses[4]) }
  // "Waited 10 minutes after each loss".
  const wait = new RegExp(String.raw`\b(?:wait(?:ed)?|paused?|sat out|sat|break|took|off)\b.*?\b(${A_NUMBER}|an?) (minutes?|hours?|min|mins)\b.*\b(?:loss|losses|loser|losing|lost|red)\b`).exec(words)
  if (wait) return { kind: 'wait', minutes: (/^an?$/.test(wait[1]!) ? 1 : numberOf(wait[1]!)) * (wait[2]!.startsWith('h') ? 60 : 1) }
  if (IN_IT.test(words) || WAY_OUT.has(found.but?.mistake ?? '') || found.mistakes.some((mistake) => WAY_OUT.has(mistake.id))) return { kind: 'target' }

  // "Never on a Friday", "only longs", "done by 10".
  if (found.clocks.length && any('stop(?:ped)?|quit|done|out|never|no|not|cut|finished|walked').test(words)) return { kind: 'never' }
  const named = found.mistakes.length + found.states.length + found.weekdays.length + found.sides.length + found.markets.length + found.tags.length + found.without.length + found.clocks.length > 0 || found.order !== null || found.but !== null
  if (!named) return null
  if (any('only|just|nothing but|stuck to').test(words) && !any('never').test(words)) return { kind: 'only' }
  if (found.but || any('never|without|skip\\w*|no|not|stopped|quit|cut|avoided|left out|stayed out|sat out|did not|sat|take out|take away|remove|drop|leave out|strip out').test(words)) return { kind: 'never' }
  return null
}

/** "How much was I up at 10": what came before it. */
export function untilThen(words: string, clock: Clock, sessions?: Sessions): Clock {
  const then = readClocks(words.replace(/^(?:right )?(?:at|by|before|until|around|about|near)(?: like| about| around)? /, 'before '), sessions)[0]
  return then && !('problem' in then) && then.from === 0 ? { from: then.from, to: then.to, label: then.label } : clock
}
/** "Quit at 10", "done by 10", "stopped at lunch": what came from then on. */
export function fromThenOn(words: string, clock: Clock, sessions?: Sessions): Clock {
  if (/\blunch/.test(words)) return { from: clock.from, to: 1440, label: 'from lunch on' }
  const then = readClocks(words.replace(/^(?:right )?(?:at|by|before|until|around|about|near)(?: like| about| around)? /, 'after '), sessions)[0]
  return then && !('problem' in then) && then.to === 1440 ? { from: then.from, to: then.to, label: then.label } : clock
}
