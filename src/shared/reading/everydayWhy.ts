/**
 * Why he let a setup go, in the everyday words no cue of the reader's covers: "was late", "wasnt sure", "didnt like it".
 * Read only in the words of one that is let go already, and only where nothing else there gives a reason.
 */
type Everyday = 'fear' | 'froze' | 'doubt' | 'choice' | 'neverCame' | 'away'

/** Single words between single spaces, so that a pattern is bounded by them; where a clause ends is not needed here. */
const plain = (text: string): string => ` ${text.toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `
/** Of the market, and not of him: "the market was late to react", "price was busy going sideways". */
const NOT_THE_MARKET = '(?<! (?:market|price|volume|news|data|candle|es|nq|mes|mnq|buyers|sellers|bulls|bears|move|session|they|he|she) (?:was |is |were |got |came |just |a |\\w+ing )?)'
/** "Wasnt too scared", "dont be so nervous next time". */
const NOT_SO = '(?<! (?:not|wasnt|isnt|aint|never|dont be|dont get|stop being|less|if im|when im) (?:\\w+ )?)'
const rx = (words: string): RegExp => new RegExp(`(?<= )(?:${words})(?= )`)

const FEARED = rx(`(?:fear|(?:my |the )?nerves) (?:got|took|won|kicked)(?: \\w+){0,2}|scared money|${NOT_THE_MARKET}${NOT_SO}(?:(?:was|got|im|felt|feeling|too|so) (?:a |\\w+ ){0,2}(?:scared|afraid|spooked|shaky)|nervous|anxious)`)
const DOUBTED = rx(
  '(?:wasnt|was not|not|isnt|aint|never|werent) (?:\\w+ )?(?:sure|certain|confident|convinced)(?! (?:why|what|how|when|where|who|if i|whether i|if (?:this|that|it) counts?|which) )' +
    '|(?:no|zero|lacked|lacking|lack of|little|low|less|lost|losing|without) (?:(?:\\w+ )?(?:conviction|confidence)|faith in)' +
    '|second guess\\w*|(?<! (?:no|without a|without) )doubt(?:ed|ing|s)?|unsure|unconfident|overthought|overthinking' +
    '|(?:didnt|dont|did not|couldnt|never) (?:\\w+ )?(?:trust|believe|believed|trusted)(?: in)? (?:it|that|the|this|my|myself)' +
    '|(?:looked|seemed|felt) (?:\\w+ )?(?:sketchy|iffy|off|risky|sus|fishy)|too risky'
)
const CHOSE = rx(
  'on purpose|purposely|deliberately|intentionally' +
    '|(?:didnt|dont|did not) (?:\\w+ )?(?:like|love) (?:it|that|the|this|how|where|what|my)|(?:wasnt|not) (?:\\w+ )?(?:a fan|liking it|loving it)' +
    '|too choppy|stop (?:\\w+ ){0,3}too (?:big|wide|large|far)|too (?:big|wide|large) (?:of )?a stop' +
    '|(?:didnt|doesnt|did not) (?:\\w+ )?(?:meet|fit|match|check|tick) (?:\\w+ ){0,3}(?:rules?|plan|model|criteria|box|boxes|checklist|playbook)' +
    '|(?:not|wasnt|isnt) (?:really |quite |exactly )?(?:in |part of |on )?my (?:setup|model|plan|playbook|list|kind of \\w+)|(?:against|outside) my (?:rules?|plan|bias|model|window|hours|time)' +
    '|(?:max|daily) (?:loss|limit|trades?|drawdown)|maxed out|(?:daily|days|day) (?:goal|target)|(?:had|hit|made|got|reached) my (?:goal|number|money|target (?:already|for the day|for today))' +
    `|${NOT_THE_MARKET}(?:was |already |im |being ){1,2}green (?:on|for) the (?:day|week)|(?:was|already) (?:done|finished) (?:(?:for|with) (?:the day|today|trading)|by then)` +
    '|waiting (?:for|on) (?:\\w+ ){0,3}(?:confirmation|shift|mss|cisd|displacement|close|signal|news|trigger)'
)
const NEVER_CAME = rx('waiting (?:for|on) (?:\\w+ ){0,3}(?:entry|pullback|retrace|retracement|retest|dip|bounce|tap|price)')
const LATE = rx(
  `${NOT_THE_MARKET}(?:(?:was|im|am|got|being|came|showed up|woke up|got up|got there|got to it|a bit|a little|a minute|a second|always|just) (?:\\w+ )?late|late (?:to|on|for) (?:the|it|that|my|this))(?! (?:entry|exit|entries|morning|night|afternoon|session|in|day|enough|london|news) )` +
    '|(?<!never )too late(?! in )' +
    `|${NOT_THE_MARKET}(?:(?:was|got|too|im|i|were) (?:\\w+ )?busy|busy (?:with|at|doing))` +
    '|slept (?:in|late|through|past)|overslept|just woke up|(?:still|was) (?:asleep|sleeping|in bed)' +
    '|(?:wasnt|not) (?:\\w+ )?(?:ready|paying attention|watching|looking|focused|awake|around|home)(?! (?:good|great|bad|clean|like|for|to|at all good) )|distracted|looked away|zoned out|spaced out|forgot(?! to (?!set|turn|check|look|watch|put|place|mark|refresh|log|open|switch|unmute|adjust|change|move|enable|click|press|pull|enter|arm|charge))|lost track' +
    `|${NOT_THE_MARKET}(?:was|im|too|just|so) slow` +
    '|(?:saw|noticed|caught|spotted) it (?:\\w+ )?late' +
    '|(?:in|at|on) (?:a|the|my) (?:meeting|call|class|shower|gym|bathroom|toilet|phone|store|dentist|doctors?|appointment|interview)|(?:was|while) (?:at work|at lunch|at school|in class|driving)|afk|away from (?:my|the) (?:desk|screens?|computer|pc|charts?|keyboard)'
)
/** The computer's, and none of his: "platform froze", "tradovate crashed". */
const MACHINE = rx('(?:platform|tradovate|tradingview|chart|charts|internet|wifi|computer|pc|laptop|connection|app|screen|dom|power|mouse|phone) (?:\\w+ ){0,2}?(?:crashed|froze|frozen|lagged|lagging|died|down|disconnected|locked up|out|updating|restarting|loading|slow)|disconnected')
/** That he did not get himself to do it, whatever else he says of it. */
const STALLED = rx('hesita\\w+|froze|frozen|freez\\w+|choked|locked up|(?:couldnt|didnt|cant) (?:\\w+ )?(?:click|press|pull)(?: \\w+){0,2}|(?:just|only) (?:watched|stared at) (?:it|that|them)|just (?:sat|stood) there' +
    '|waited (?:\\w+ )?too long|took (?:me )?(?:\\w+ )?too long to (?:click|enter|decide|pull|press|take|get in|react|act)|(?:thought|thinking|stared|staring|sat|watched) (?:\\w+ ){0,3}too long')

/** What is said of now, or of what is next, in a sentence of its own: "too choppy now", "waiting for a pullback", "nervous for the next one". */
const OF_HIMSELF = '(?:(?:always|just|such|so|too|a|way|still|honestly) )*(?:scared|slow|late|nervous|afraid|hesitant|soft|weak|a (?:pussy|bitch|coward)|such a)|(?:have the|know why|trust my|believe in my|pull|click|press|commit|get myself|bring myself)'
const NOT_OF_THEN = new RegExp(
  ' (?:now|next|tomorrow|tonight|later|from here|after (?:that|this|lunch)|rest of|gonna|going to|will|ill|lets|need to|have to|should|gotta|until|till|hope|hopefully) |^ (?:(?:still|just|im|i am|so|and|but|ok|alright) )*(?:waiting|watching|looking|done|sitting|staying|holding|hoping|out) ' +
    `|^ (?:(?:still|so|and|but|ok|i|just) )*(?:im|i am|its|theres|dont|cant|still) (?!${OF_HIMSELF})`
)
/** The words of a sentence that stands behind the one that tells it, where they are of then. */
export const ofThen = (sentence: string): string => (NOT_OF_THEN.test(plain(sentence)) ? '' : sentence)

export interface EverydayWhy {
  /** The words are a doubt, and he does not say that he froze: "no conviction", "second guessed it". */
  doubted: boolean
  machine: boolean
  why: Everyday | null
}

export function everydayWhy(text: string): EverydayWhy {
  const [first = '', ...more] = text.split(/(?<=[.!?\n])\s+(?=\S)/)
  const s = plain([first, ...more.map(ofThen)].join(' '))
  const machine = MACHINE.test(s)
  const doubted = DOUBTED.test(s) && !STALLED.test(s)
  return { machine, doubted, why: FEARED.test(s) ? 'fear' : STALLED.test(s) && !machine ? 'froze' : DOUBTED.test(s) ? 'doubt' : CHOSE.test(s) ? 'choice' : NEVER_CAME.test(s) ? 'neverCame' : machine || LATE.test(s) ? 'away' : null }
}
