/**
 * Whose words they are. Both boxes ask here, so they cannot read a friend's trade apart: the entry
 * reader (trades/reader/read.ts) holds these stretches back from the trade, and the day reader
 * (trades/dayreader/read.ts) leaves them with the day.
 *
 *   other     someone else's: "my buddy shorted 7324 and covered 7315", "he was short"
 *   tool      an indicator's, a bot's or a signal's call: "the oracle calls a short, 7333"
 *   we        "we shorted 7326": his, or a room's. Only offered, never filled ("we swept the lows" is the market's, and stays)
 *   practice  a replay, a backtest, a sim: it counts in nothing. Opened with another day ("replay of last tuesday."), all that follows
 *   asked     asked of himself: "did i short 7320 today", "long from 7304?"
 *   supposed  "if i shorted 7330 out 7318 id be done"
 *   tally     a week or a month counted up: "shorts went 3 for 4 this week", "every long lately paid"
 *   count     the day counted up: "4 for 5 today". A run of trades for the hotkey's box, never one trade
 *   crowd     what the market's players did, or the market itself with a side: "smart money sold 7336", "price went long from 7308". No
 *             trade of his; to a note it is a read like any other
 *   other day a trade of the day before, in a write-up of this one: "yesterday i shorted 7330". The hotkey's box dates it so
 *
 * Someone else's words run to where the sentence turns back to him ("i", "me short", "my long"), or to
 * its end, and into the next one only when that goes on with their trade ("he shorted 7324. got smoked").
 * What is his all the same is never marked: a trade he copied, took or followed them into ("copied the
 * discord long"), an account of his ("both evals took it"), and "dude i shorted", which is only talk.
 *
 * Worked out from the words each time, never stored. A new line is his again.
 */
import { byWord } from '../byWord'
import type { Speller } from '../spelling'
import { tokenize, type Tok } from '../trades/dayreader/scan'
import * as LX from '../trades/reader/lexicon'
import { listsUnder } from './listHead'
import { mayBeNamed, NAMES, personAt } from './names'
import { phraseAt, phraseList } from './phraseList'
import { unquoted, unslip } from './slip'

export type Who = 'other' | 'tool' | 'we' | 'practice' | 'asked' | 'supposed' | 'tally' | 'count' | 'crowd' | 'other day'
export interface WhoseSpan {
  from: number
  to: number
  who: Who
}
export interface WhoseContext {
  speller?: Speller | null
  /** His words as the day reader has them, when it asks: they are not cut up twice. */
  toks?: Tok[]
  /** The day a write-up is of ('YYYY-MM-DD'): a trade he says was another date's or weekday's ("12/1 short 7288 out 7281", "from thursday, ...") is not that day's. */
  day?: string
}

const set = (...lists: string[]): Set<string> => new Set(lists.join('|').split('|'))
const PEOPLE = set(LX.WHOSE.people)
const TALK = set(LX.WHOSE.talk)
const PLACES = set(LX.WHOSE.places)
const TOOLS = set(LX.WHOSE.tools)
const TOOL_VERBS = set(LX.WHOSE.toolVerbs)
const TRADES = set(LX.WHOSE.trades)
const SAYS = set(LX.WHOSE.says)
const slipped = unslip([...PEOPLE, ...PLACES, ...TOOLS, ...LX.PRACTICE.words.split(/[| ]/)])
const VERBS = set(LX.WHOSE.verbs, LX.WHOSE.trades, LX.WHOSE.says)
const STATES = set(LX.WHOSE.states)
const WITH = set(LX.WHOSE.with)
const HIS = set(LX.WHOSE.his)
/** "Long 7304, my buddy hated it, out 7312": he told his way in, someone only said or felt something, and the way out is his. */
const WAY_OUT = set('out|exit|closed|covered')
const GOES_ON = set(LX.WHOSE.after)
const RINGS = set(LX.WHOSE.rings)
const RINGS_TOOL = set(LX.WHOSE.ringsTool)
const RINGS_WITH = set(LX.WHOSE.ringsWith)
const RINGS_IN = set(LX.WHOSE.ringsIn)
const CALLERS = set(LX.WHOSE.callers)
const MOVES = set(LX.WHOSE.moves)
const SHOUTS = set(LX.WHOSE.shouts)
const longest = (list: string): string[][] => list.split('|').map((phrase) => phrase.split(' ')).sort((a, b) => b.length - a.length)
const FOLLOWED = longest(LX.WHOSE.followed)
const FOLLOWED_SIDE = longest(LX.WHOSE.followedSide)
/** How theirs went, after "my buddy called, ...": still theirs. */
const THEIR_RESULT = set('made|lost|won|banked|up|down|netted')
const TRADE_NOUNS = set('trade|trades|setup|setups|entry|one|position')
/** Between who it is and what they do, and before a verb of his. */
const ADVERBS = set('just|also|still|again|already|always|never|def|definitely|literally|actually|really|basically|apparently|prob|probably|only|even|finally|then|later|all|both|def|ofc|obviously|somehow|kinda|totally|once|now|immediately|instantly')
const COPULA = set('was|were|is|are|am|got|get|gets|went|go|goes|stayed|been|being|had|has|have|sits|sat')
const MODIFIERS = set('my|a|an|the|this|that|some|one|another|other|same|old|random|best|good|few|couple|these|those|his|her|our|your|trading|every|any|of|crypto|futures|fib|ict|yt|youtube|x|twitter|discord|chat|stream|room|new|custom|free|paid|dumb|stupid|fancy|lecture|course')
const PRONOUNS = set('he|she|hes|shes|hed')
/** "Him long 7304 out 7311, me flat", "his short got squeezed": theirs with a side after it. */
const THEM = set('him|her|them')
const THEIRS = set('his|her|their|theirs')
const ME = set('i|im|ive|id|ill|mine|myself')
/** "a trader i follow", "the guy i talk to": his "i" there says who they are. */
const RELATIVE = set('follow|know|watch|talk|trade|met|copy|like|respect|pay|work|listen|mentioned|told|watched|followed|used')
const POINTED = set('this|that|some|a|one|another|the|other|my|random|same|every|old')
const BREAK_WORDS = set('and|but|so|then|because|bc|cuz|while|though|tho|yet|or|anyway|anyways')
const LINKS = set('and|but|so|then|because|bc|cuz|while|though|tho|yet|anyway|anyways|lol|lmao|ok|okay|yeah|ngl|well|plus|also|meanwhile|after that')
/** What he can own in a trade: "my short", "my stop", "my eval". Not "my buddy". */
const MARKS_OPEN = set('"|“|«')
const SAY_QUOTE = set('goes|said|says|say|like|posted|typed|yelled|yells|asks|asked|wrote|writes|screamed')
const SIDE = set('long|longs|short|shorts|longed|shorted')
const MONEY_NEXT = set('k|grand|bucks|dollars|pts|pt|points|point|r|ticks|handles')

const PRACTICE_WORDS = phraseList(LX.PRACTICE.words.split('|').map((phrase) => phrase.split(' ')))
const PRACTICE_NOT = phraseList(LX.PRACTICE.not.split('|').map((phrase) => phrase.split(' ')))
const BESIDE = set(LX.PRACTICE.beside)
const PRACTICE_SAYS = set(LX.PRACTICE.says)
const PRACTICE_ENDS = set(LX.PRACTICE.ends)
const OPENS = set(LX.ASKED_HIMSELF.opens)
const ASKS_OF = byWord<Set<string>>({
  is: set('that|this|it|there|price|he|she|the|es|nq'), are: set('we|they|these|those|you|the'), was: set('that|this|it|there'), were: set('we|they|these|those|there'),
  did: set('we|they|price|anyone|es|nq|he|she|you'), does: set('it|this|that|price|anyone|es|nq|he|she'), do: set('we|they|you'), has: set('it|price|anyone|he|she'), have: set('we|they|you'),
  will: set('it|we|price|this|that|es|nq'), should: set('we|it'), could: set('it|we|this|that'), would: set('it|that|this|you')
})
const WHY_DID_I = /^(?:why|how come|how)(?: (?:tf|the fuck|the hell|on earth|in the world|the heck))? (?:did|do|am|was) i (?!not )/
const ANSWERED = set(LX.ASKED_HIMSELF.answered)
const DENIED = set(LX.ASKED_HIMSELF.denied)
const ASK_WORDS = set(LX.ASKED_HIMSELF.words)
/** A question that is the trade itself: which day it was, whose it was, whether it was one. */
const OF_ITSELF = /^(?:or )?(?:(?:was|is|were) (?:it|that|this|those) (?:on |from |really |even )?(?:today|yesterday|yday|\w+day|last|sim|demo|replay|paper|real|mine|his|hers|theirs|me)|(?:today|yesterday|yday|(?:mon|tues|wednes|thurs|fri)day) |did i |maybe )/
/** "..., shouldve held?", "... like really?", "... any stop?": asked about the trade that is told. */
const ASKS_BESIDE = set(LX.ASKED_HIMSELF.beside)
const ASKED_FACTS = set(LX.ASKED_HIMSELF.facts)
const JUDGES = set(LX.SUPPOSED.judges)
const SUPPOSED_NOT = LX.SUPPOSED.not.split('|').map((phrase) => phrase.split(' '))
const SUPPOSED_ENDS = set(...LX.SUPPOSED.ends.split('|').filter((word) => !word.includes(' ')))
/** Nothing here without one of these: most lines are done at a glance. */
const ANY = new RegExp(
  `\\?|(?<![\\p{L}])(?:yesterday|yday|last night|day before|other day|he|she|he['’]?s|she['’]?s|he['’]d|him|her|them|his|their|they|model [a-z]|said|says|saying|screamed|screams|we|we['’]re|every|each|all|most|longs|shorts|trades|setups|entries|\\d+ +(?:for|out of) +\\d+|did|does|is|are|has|will|was|am|should|could|would|do|dont|don['’]t|never|always|only|no|max|per|unless|until|imagine|picture|suppose|lets|everything|above|below|over|under|waiting|need|then|went|ran|tomorrow|tmrw|tmr|tmw|limits?|scenarios?|plans?|gameplan|watchlist|prep|looking|watching|bias|dol|levels?|zones?|ladder|range|alert|signal|callout|=|model|rules?|checklist|criteria|playbook|recipe|strategy|mantra|reminder|lessons?|goals?|routine|have|had|can|were|if|${[LX.WHOSE.people, LX.WHOSE.places, LX.WHOSE.tools, LX.WHOSE.crowd, 'price|market'].join('|')}|${LX.PRACTICE.words})['’]?s?(?![\\p{L}])`,
  'iu'
)

const DATED = /\d\/\d|(?<!\p{L})(?:mon|tue|tues|wed|weds|thu|thur|thurs|fri|sun|sat|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)(?:\p{L}*day|\p{L}*ary|ch|il|e|y|ust|\p{L}*ber)?(?!\p{L})/iu

/** A first name stands somewhere in it, and may be who did it. */
const namesSomeone = (text: string): boolean => (text.toLowerCase().match(/[a-z]+/g) ?? []).some(mayBeNamed)

/** Every stretch that is not his trade as he tells it, in text order. */
export const readWhose = (text: string, context: WhoseContext = {}): WhoseSpan[] => whoseWords(text, context)(context.day)

/** The same for who asks twice, without the date of the write-up and with it: what the date has no part in is read once. */
export function whoseWords(text: string, context: Omit<WhoseContext, 'day'> = {}): (day?: string) => WhoseSpan[] {
  const some = ANY.test(text) || namesSomeone(text)
  let words: { toks: Tok[]; n: string[]; some: boolean } | undefined
  let owned: Owned | undefined
  return (day) => {
    const any = some || (day !== undefined && DATED.test(text))
    if (!any && !context.speller) return []
    if (!words) {
      const toks = context.toks ?? tokenize(text, context.speller ?? null)
      const n = toks.map((tok) => (tok.kind === 'word' ? slipped(unquoted(tok.w), context.speller ?? null) : tok.kind === 'punct' ? tok.raw : '#'))
      words = { toks, n, some: some || ANY.test(n.join(' ')) }
    }
    if (!any && !words.some) return []
    owned ??= ownersOf(words.toks, words.n)
    const who = [...owned.who]
    otherDay(words.toks, owned.n, owned.sentences, who, day ?? null)
    return spansOf(words.toks, who)
  }
}

/** Whose each word is, before the date is asked, with the words as that read them (a first name is "buddy") and the sentences. */
interface Owned {
  n: string[]
  sentences: Array<[number, number]>
  who: Array<Who | null>
}
function ownersOf(toks: Tok[], typed: readonly string[]): Owned {
  const n = [...typed]
  // "Mike got long 7311": a first name that opens its clause, before what someone does or is, is a person as "my buddy" is.
  const said = [...n]
  n.forEach((word, k) => {
    if (toks[k]!.kind !== 'word' || !mayBeNamed(word)) return
    let [from, to] = [k, k + 1]
    while (from > 0 && toks[from - 1]!.sentence === toks[k]!.sentence) from--
    while (to < toks.length && toks[to]!.sentence === toks[k]!.sentence) to++
    if (personAt(said, k, from, to) === 'he') {
      n[k] = 'buddy'
      return
    }
    if (!NAMES.has(word) || (k > from && !isBreak(toks[k - 1]!, n[k - 1]!)) || (n[k - 1] === 'and' && k - 1 > from && (n[k - 2] === 'me' || ME.has(n[k - 2]!)))) return
    let j = k + 1
    while (ADVERBS.has(n[j] ?? '')) j++
    // ... or before a side with its price: "mike short 7331 to 7318, everybody eating".
    const sided = SIDE.has(n[j] ?? '') && [1, 2, 3].some((step) => toks[j + step]?.kind === 'num' && toks[j + step]!.value >= 1000 && toks[j + step]!.sentence === toks[k]!.sentence)
    if (VERBS.has(n[j] ?? '') || HIS.has(n[j] ?? '') || sided) n[k] = 'buddy'
  })
  const who: Array<Who | null> = toks.map(() => null)
  const sentences: Array<[number, number]> = []
  for (let i = 0; i < toks.length; ) {
    const t0 = i
    while (i < toks.length && toks[i]!.sentence === toks[t0]!.sentence) i++
    sentences.push([t0, i])
  }
  // "Jakes trades today", "plan for tomorrow", and the list under it.
  for (const { t0, t1, of } of listsUnder(toks, typed)) who.fill(of === 'theirs' ? 'other' : 'other day', t0, t1)
  others(toks, n, sentences, who)
  crowds(toks, n, sentences, who)
  followed(toks, n, who)
  asked(toks, n, sentences, who)
  rules(toks, n, sentences, who)
  tallied(toks, n, sentences, who)
  practice(toks, n, sentences, who)
  return { n, sentences, who }
}

function spansOf(toks: Tok[], who: ReadonlyArray<Who | null>): WhoseSpan[] {
  const spans: WhoseSpan[] = []
  who.forEach((one, i) => {
    if (one === null) return
    const last = spans.at(-1)
    if (last && i > 0 && who[i - 1] === one && toks[i - 1]!.line === toks[i]!.line) last.to = toks[i]!.to
    else spans.push({ from: toks[i]!.from, to: toks[i]!.to, who: one })
  })
  return spans
}

const isBreak = (tok: Tok, word: string): boolean => (tok.kind === 'punct' && /^[,;:–—()/-]$/.test(tok.raw)) || BREAK_WORDS.has(word)

// ---------------------------------------------------------------- someone else, a tool, "we"

interface Owner {
  who: 'other' | 'tool' | 'we'
  /** Where their words start, and where the search for the next one goes on. */
  from: number
  next: number
  /** A trade of theirs is told: only "i", "me" or "my" ends it. Else a verb of his after a break does too. */
  holds: boolean
  /** They said how it would go, and no more: after the next break a side with its price is his ("he said it would dump, short 7330"). */
  opinion?: boolean
  /** A heading, "buddy: long 7304 out 7311": theirs to the end of the line. */
  line?: number
}

function others(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>): void {
  let carried = null as Owner | null
  for (const [t0, t1] of sentences) {
    const here = (k: number): string => (k >= t0 && k < t1 ? n[k]! : '')
    const past = (k: number): number => {
      while (k < t1 && ADVERBS.has(n[k]!)) k++
      return k
    }
    const number = (k: number): boolean => k < t1 && (toks[k]!.kind === 'num' || toks[k]!.kind === 'time')
    /** From `k`, a trade is said to be done, or a side held: "shorted", "went long", "was short", "took the 7304 long", "lost 3 grand". */
    const trades = (k: number): boolean => {
      const word = here(k)
      const then = past(k + 1)
      if (['shorted', 'longed', 'shorting', 'longing', 'covered', 'entered', 'scalped', 'exited', 'trimmed', 'traded', 'trading', 'buying', 'selling'].includes(word)) return true
      if (word === 'bought' || word === 'sold') return here(k + 1) !== 'off'
      if (['took', 'take', 'takes', 'taking', 'caught', 'grabbed', 'held', 'flipped', 'closed'].includes(word)) {
        for (let j = k + 1; j < Math.min(t1, k + 7) && !isBreak(toks[j]!, n[j]!); j++) if (SIDE.has(n[j]!) || ['trade', 'trades', 'setup', 'entry', 'retest', 'loss', 'win', 'signal', 'call'].includes(n[j]!)) return true
        return false
      }
      if (COPULA.has(word)) return ['long', 'longs', 'short', 'shorts', 'stopped', 'filled', 'smoked', 'wrecked', 'rekt', 'paid', 'buying', 'selling', 'shorting', 'longing', 'holding', 'trapped'].includes(here(then)) || ((here(then) === 'in' || here(then) === 'out') && (number(then + 1) || (here(then + 1) === 'at' && number(then + 2))))
      if (['made', 'makes', 'lost', 'won', 'banked', 'up', 'down', 'ate'].includes(word)) {
        const at = ['a', 'like', 'about', 'another', 'over', 'almost'].includes(here(k + 1)) ? k + 2 : k + 1
        return (number(at) && (/^(k|r|rr|pts?|ticks?|%)$/.test(toks[at]!.suffix) || !!toks[at]!.mark || MONEY_NEXT.has(here(at + 1)))) || ['loss', 'win'].includes(here(at))
      }
      return false
    }
    /** Someone who is the subject at `k`: where their words start, and how far they were read. */
    const subject = (k: number): Owner | null => {
      const word = here(k)
      if (toks[k]!.kind !== 'word') return null
      // "he was short", "she went long": always theirs. "Like he said" only leads his own words in, and still says what they said.
      if (PRONOUNS.has(word) && here(k + 1) === 'who') return null
      const heading = (at: number): boolean => toks[at]?.raw === ':' && toks[at]!.line === toks[k]!.line && (k === t0 || toks[k]!.lineFirst || isBreak(toks[k - 1]!, n[k - 1]!) || MODIFIERS.has(n[k - 1]!))
      if ((THEM.has(word) || PRONOUNS.has(word)) && heading(k + 1)) return { who: 'other', from: k, next: k + 1, holds: true, line: toks[k]!.line }
      if (THEM.has(word)) return SIDE.has(here(k + 1)) && !WITH.has(here(k - 1)) && here(k - 1) !== 'and' ? { who: 'other', from: k, next: k + 2, holds: true } : null
      if (THEIRS.has(word)) return ['long', 'short', 'longs', 'shorts'].includes(here(k + 1)) && !WITH.has(here(k - 1)) ? { who: 'other', from: k, next: k + 2, holds: true } : null
      if (PRONOUNS.has(word)) return { who: 'other', from: k, next: k + 1, holds: true, opinion: opinionAt(k + 1) }
      if (word === 'they' || word === 'theyre' || word === 'we' || (word === 'were' && /['’]/.test(toks[k]!.raw))) {
        const is = word === 'theyre' || word === 'were'
        const at = past(k + 1)
        const does = is ? ['long', 'longs', 'short', 'shorts', 'buying', 'selling', 'shorting', 'longing'].includes(here(at)) : trades(at) || (['say', 'said', 'think', 'thought', 'called', 'told'].includes(here(at)) && word === 'they')
        // "They stopped me out", "they ran my stop": the market's doing, and his trade.
        const his = [1, 2, 3].some((step) => ['me', 'my'].includes(here(at + step)))
        // "We lost 20 points on that candle", "we made 40 points": how far the market went.
        if (word !== 'they' && ['made', 'makes', 'lost', 'up', 'down'].includes(here(at)) && [1, 2, 3].some((step) => /^(pts?|points?|ticks|handles)$/.test(here(at + step)) || /^(pts?|ticks?)$/.test(toks[at + step]?.suffix ?? ''))) return null
        return does && !(word !== 'we' && his && !SAYS.has(here(at))) ? { who: word === 'we' || word === 'were' ? 'we' : 'other', from: k, next: at + 1, holds: true } : null
      }
      const possessed = toks[k]!.raw.endsWith("'s") || toks[k]!.raw.endsWith('’s') || (word.endsWith('s') && PEOPLE.has(word.slice(0, -1)) && (['long', 'short'].includes(here(k + 1)) || (TRADE_NOUNS.has(here(k + 1)) && here(k + 2) === ':')))
      // "Model b long 7304, tp hit": one of the indicator's own.
      const model = word === 'model' && /^[a-z]$/.test(here(k + 1)) && SIDE.has(here(k + 2)) && (number(k + 3) || (here(k + 3) === 'at' && number(k + 4)))
      const noun = possessed ? word.slice(0, -1) : word
      const tool = TOOLS.has(noun) || model
      const place = PLACES.has(noun)
      if (!tool && !place && !PEOPLE.has(noun)) return null
      let from = k
      while (from > t0 && toks[from - 1]!.kind === 'word' && MODIFIERS.has(n[from - 1]!)) from--
      const pointed = Array.from({ length: k - from }, (_, step) => n[from + step]!).some((one) => POINTED.has(one))
      if (noun === 'signal' && n[from] === 'my') return null
      // "Copied the room", "told my friend", "me and my buddy": named beside what he did.
      const before = here(from - 1)
      if (WITH.has(before) || WITH.has(`${here(from - 2)} ${before}`)) return null
      const titled = possessed && TRADE_NOUNS.has(here(k + 1)) ? k + 2 : k + 1
      if (heading(titled) && (tool || pointed || from === k || possessed || n[from] === 'a')) return { who: tool ? 'tool' : 'other', from, next: titled, holds: true, line: toks[k]!.line }
      if (possessed && !STATES.has(here(k + 1))) return null
      // "Oracle long at 7304 tp 7312 hit": what it called, with its price.
      const side = model ? k + 2 : k + 1
      if (tool && SIDE.has(here(side)) && (number(side + 1) || (here(side + 1) === 'at' && number(side + 2)))) return { who: 'tool', from, next: side + 1, holds: false }
      // Up to the verb: "guy on a stream took", "a trader i follow bought", "someone in chat longed".
      let at = k + 1
      for (let step = 0; step < 6 && at < t1; step++, at++) {
        const next = here(at)
        if (toks[at]!.kind !== 'word' || BREAK_WORDS.has(next)) return null
        if (ADVERBS.has(next)) continue
        if (ME.has(next)) {
          if (next === 'i' && RELATIVE.has(here(at + 1))) {
            at++
            continue
          }
          return null
        }
        if (tool ? TOOL_VERBS.has(next) || ((next === 'was' || next === 'is' || next === 'has' || next === 'had') && [1, 2, 3].some((far) => SIDE.has(here(at + far)))) : VERBS.has(next) || (STATES.has(next) && !place && !['in', 'all', 'max', 'out', 'right'].includes(next)) || /ed$/.test(next)) break
        if (tool && step > 1) return null
      }
      // "Alert went off at pdl": it rang, and called nothing.
      if (tool && here(at + 1) === 'off') return null
      if (at >= t1 || toks[at]!.kind !== 'word') return null
      // "Chat was screaming short at 7304": what they called.
      if (COPULA.has(here(at)) && SHOUTS.has(here(past(at + 1)))) {
        at = past(at + 1)
        if (here(at + 1) !== 'for' && !SIDE.has(here(at + 1)) && !SIDE.has(here(at + 2))) return place ? null : { who: tool ? 'tool' : 'other', from, next: at + 1, holds: false }
        return { who: tool ? 'tool' : 'other', from, next: at + 1, holds: false }
      }
      const verb = here(at)
      if (rang(at, tool, noun) || (MOVES.has(verb) && ['it', 'that', 'price', 'this'].includes(here(at + 1)) && !tool)) return null
      const does = trades(at) || (STATES.has(verb) && !['in', 'all', 'max', 'out', 'right'].includes(verb))
      // "Discord longs from 7304", "the room is cold", "traders were trapped": a place or a crowd only with words of a trade.
      if (place && !((does && here(past(at + 1)) !== 'trapped') || SAYS.has(verb))) return null
      // "Dude shorted the low again" could be either: not filled as his.
      if (TALK.has(noun) && !pointed && at === k + 1 && (!does || (SIDE.has(verb) && number(at + 1)))) return null
      return { who: tool ? 'tool' : 'other', from, next: at + 1, holds: tool ? /^bots?$/.test(noun) && does : does && !SAYS.has(verb), opinion: opinionAt(at) }
    }
    /** From the verb at `k`, only how it would go: "said it would dump", with no side and no price. */
    const opinionAt = (k: number): boolean => {
      if (!['said', 'says', 'saying', 'thinks', 'thought', 'swears', 'swore'].includes(here(k))) return false
      const about = here(k + 1) === 'that' ? k + 2 : k + 1
      if (!['itd', 'itll', 'its', 'wed'].includes(here(about)) && !(['it', 'price', 'we', 'this', 'they'].includes(here(about)) && ['would', 'will', 'gonna', 'could', 'might', 'should', 'is', 'was', 'wont', 'wouldnt', 'looks', 'looked', 'had'].includes(here(about + 1)))) return false
      for (let j = k + 1; j < t1 && !isBreak(toks[j]!, n[j]!); j++) if (SIDE.has(n[j]!) || toks[j]!.kind === 'num') return false
      return true
    }
    /** The verb at `k` says they only called, wrote or knocked, or the tool only went off: no side and no trade in its clause, and no result of theirs after it. */
    const rang = (k: number, tool: boolean, noun: string): boolean => {
      const verb = here(k)
      if (!(tool ? RINGS_TOOL : RINGS).has(verb) || (!tool && /^call/.test(verb) && CALLERS.has(noun))) return false
      const next = here(k + 1) === 'me' ? k + 2 : k + 1
      if (next < t1 && !isBreak(toks[next]!, n[next]!) && !RINGS_WITH.has(here(next)) && toks[next]!.raw !== '.') return false
      // "Called during the 7319 short": from there on he speaks of his.
      if (RINGS_IN.has(here(next)) && !tool) return true
      let end = next
      for (; end < t1 && !isBreak(toks[end]!, n[end]!); end++) if (SIDE.has(n[end]!)) return false
      while (end < t1 && (isBreak(toks[end]!, n[end]!) || ADVERBS.has(n[end]!))) end++
      return tool || !(THEIR_RESULT.has(here(end)) || PRONOUNS.has(here(end)))
    }
    /** At `k`, it is about him again. */
    const back = (k: number, owner: Owner): boolean => {
      const word = here(k)
      if (owner.line !== undefined) return false
      // "He said it would dump, short 7330 out 7322": they had a view, and nobody else is named for the trade.
      if (owner.opinion && k > t0 && isBreak(toks[k - 1]!, n[k - 1]!) && ((SIDE.has(word) && number(k + 1)) || (number(k) && SIDE.has(here(k + 1))))) return true
      if (ME.has(word)) return !(word === 'i' && RELATIVE.has(here(k + 1)) && k < owner.next)
      if (word === 'me') return k === t0 || isBreak(toks[k - 1]!, n[k - 1]!)
      if (word === 'my') {
        let j = k + 1
        while (j < t1 && MODIFIERS.has(n[j]!)) j++
        return !PEOPLE.has(here(j)) && !TOOLS.has(here(j)) && !PLACES.has(here(j))
      }
      // "Retail got smoked at pdh, short 7330 out 7322", "the room was long, short 7330": what they were is told, and then a trade with nobody named.
      if (SIDE.has(word) && number(k + 1) && isBreak(toks[k - 1]!, n[k - 1]!) && !toks.slice(owner.from, k).some((tok) => tok.kind === 'num' && tok.value >= 1000) && n.slice(owner.next - 1, k).some((one) => SIDE.has(one) || STATES.has(one))) return true
      // "The signal printed short, took it at 7326", "my mentor called the long and i ..., grabbed it": nobody named, and a trade taken.
      const price = (from: number, to: number): boolean => toks.slice(from, to).some((tok) => tok.kind === 'num' && tok.value >= 1000)
      const toldHis = price(t0, owner.from) && !price(owner.from, k)
      if (owner.holds || k === t0 || !(HIS.has(word) || (WAY_OUT.has(word) && toldHis && (number(k + 1) || (here(k + 1) === 'at' && number(k + 2)))))) return false
      let j = k - 1
      while (j > t0 && ADVERBS.has(n[j]!)) j--
      return isBreak(toks[j]!, n[j]!)
    }

    /** "Called it": a trade they saw, with nothing said of which. */
    const called = (one: Owner): boolean => ['called', 'calling', 'nailed'].includes(n[one.next - 1] ?? '') && ['it', 'this', 'that'].includes(n[one.next] ?? '') && isBreak(toks[one.next + 1] ?? toks[one.next]!, n[one.next + 1] ?? '')
    let owner = null as Owner | null
    // The sentence before told their trade, and this one goes on with it: "he shorted 7324. got smoked for 6 points".
    if (carried?.line !== undefined && toks[t0]!.line === carried.line) owner = { ...carried, from: t0, next: t0 }
    else if (carried && toks[t0]!.line === toks[t0 - 1]!.line) {
      let first = t0
      while (first < t1 && (toks[first]!.kind === 'punct' || (LINKS.has(n[first]!) && n[first] !== 'and'))) first++
      const word = here(first)
      const signed = first < t1 && toks[first]!.kind === 'num' && !!toks[first]!.mark
      const entered = ['got', 'went'].includes(word) && ['long', 'short', 'in', 'filled'].includes(here(past(first + 1)))
      if ((GOES_ON.has(word) || signed) && !entered && !SIDE.has(here(first + 1))) owner = { ...carried, from: t0, next: first + 1 }
    }
    let quoted = false
    for (let k = t0; k < t1; k++) {
      const tok = toks[k]!
      // What they say in quotes is theirs, "i" and all: dude says "im so long".
      if (owner && tok.kind === 'punct' && (MARKS_OPEN.has(tok.raw) || tok.raw === '”')) {
        quoted = !quoted && (SAY_QUOTE.has(n[k - 1] ?? '') || [2, 3].some((far) => SAY_QUOTE.has(n[k - far] ?? '')))
        who[k] = owner.who
        continue
      }
      if (owner && !quoted && k >= owner.next && back(k, owner)) owner = null
      // "My mentor called it, short 7330 out 7322": his perhaps, and only offered.
      if (owner && !quoted && owner.who !== 'we' && k > owner.next && !owner.holds && called(owner) && isBreak(toks[k - 1]!, n[k - 1]!) && SIDE.has(n[k]!) && number(k + 1)) owner = { who: 'we', from: k, next: k + 1, holds: true }
      if (!quoted && (!owner || k >= owner.next)) {
        const found = subjectFrom(k) ?? saidSide(k)
        if (found) {
          owner = found
          for (let j = found.from; j < k; j++) who[j] = found.who
        }
      }
      if (owner) who[k] = owner.who
    }
    carried = owner && owner.holds ? owner : null
    // "Buddy: long 7304. out 7311": a heading holds to the end of its line.
    if (owner?.line !== undefined && toks[t1]?.line === owner.line) carried = owner

    /** "The ribbon said long", "everything screamed short": whatever said it, the side is not his yet. His own plan and notes speak for him. */
    function saidSide(k: number): Owner | null {
      if (!['said', 'says', 'saying', 'screamed', 'screams'].includes(n[k]!) || !SIDE.has(here(k + 1)) || k === t0) return null
      let from = k
      while (from > t0 && !isBreak(toks[from - 1]!, n[from - 1]!) && toks[from - 1]!.raw !== '.') from--
      if (from === k || n.slice(from, k).some((word) => ME.has(word) || word === 'my' || word === 'me')) return null
      return { who: 'tool', from, next: k + 2, holds: false }
    }
    /** The subject whose noun stands at `k`. */
    function subjectFrom(k: number): Owner | null {
      const found = subject(k)
      return found && (found.from === k || !who.slice(found.from, k).some((one) => one !== null && one !== found.who) || true) ? found : null
    }
  }
}

const CROWD = phraseList(longest(LX.WHOSE.crowd))
const CROWD_HURT = /^((?:(?:and|but|so|then|all|the|those|these|late|early|more|a lot of|lots of) )*)(?:longs|shorts)(?: (?:just|all|both|are|were|is|got|get|gets|getting|about to|gonna|be))* (?:trapped|squeezed|smoked|wrecked|liquidated|rekt|run over|steamrolled|caught|punished|cooked|destroyed|blown out|flushed|rinsed|nuked|toast|in trouble|in pain) /
const CROWD_PAID = /^(?:(?:and|but|so|then|all|only|just|today|again|clean|easy|those|the|es|nq|mes|mnq|every|a lot of) )*(?:(?:longs|shorts|everything (?:long|short)|buyers|sellers)(?: (?:just|all|finally|only|both|really|actually|always))* (?:were|are|paid|pay|worked|work|working|printed|print|printing|ran|got paid|had)|(?:the|that|those) (?:[^ ,.;:!?]+ ){0,4}?(?:long|short) (?:[^ ,.;:!?]+ ){0,4}?(?:ran|went|moved|dropped|ripped|flew) (?:like |for |about |over )*#)(?: [^ ,.;:!?]+)* /
const CROWD_DOES = set(LX.WHOSE.crowdDoes, LX.WHOSE.trades, LX.WHOSE.verbs)
/** "Smart money sold 7336", "sellers stepped in at 7334, covered into 7325", "price went long from 7308 to 7323": the clause, and those after it that go on with what they did. */
function crowds(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>): void {
  for (const [t0, t1] of sentences) {
    // "Longs got trapped at 7344", "shorts are getting squeezed": everyone's, not his.
    const many = CROWD_HURT.exec(`${n.slice(t0, t1).join(' ')} `)
    if (many) {
      const from = t0 + (many[1] ? many[1].trim().split(' ').length : 0)
      let end = from
      while (end < t1 && !ME.has(n[end]!) && n[end] !== 'my' && (end === from || !['and', 'but', 'so'].includes(n[end]!) || !ME.has(n[end + 1] ?? ''))) end++
      for (let k = from; k < end; k++) who[k] ??= 'crowd'
    }
    // "Shorts were the play today", "longs paid all morning", "the 940 short ran 30": what the day gave, with nothing of him in it.
    const day = CROWD_PAID.exec(`${n.slice(t0, t1).join(' ')} `)
    if (day && !n.slice(t0, t1).some((word) => ME.has(word) || ['me', 'my', 'we', 'our'].includes(word))) {
      for (let k = t0; k < t0 + day[0].trim().split(' ').length; k++) who[k] ??= 'crowd'
    }
    for (let k = t0; k < t1; k++) {
      if (who[k] !== null || toks[k]!.kind !== 'word') continue
      const market = ['price', 'market', 'es', 'mes', 'nq', 'mnq'].includes(n[k]!)
      const length = market ? 1 : phraseAt(n, k, CROWD, t1)
      if (length === 0) continue
      let from = k
      while (from > t0 && ['the', 'some', 'those', 'these', 'all', 'more', 'an', 'when', 'once', 'where', 'after'].includes(n[from - 1]!)) from--
      // "Went with the buyers", "faded the sellers": named beside what he did.
      if (from > t0 && !isBreak(toks[from - 1]!, n[from - 1]!)) continue
      let verb = k + length
      while (verb < t1 && ADVERBS.has(n[verb]!)) verb++
      if (market ? !(['went', 'is', 'was', 'got', 'goes'].includes(n[verb] ?? '') && ['long', 'short'].includes(n[verb + 1] ?? '')) : !(CROWD_DOES.has(n[verb] ?? '') || /ed$/.test(n[verb] ?? ''))) continue
      let end = verb
      while (end < t1) {
        while (end < t1 && !isBreak(toks[end]!, n[end]!)) end++
        // "..., covered into 7325", "and sold it at 7323": they go on.
        let next = end
        while (next < t1 && (isBreak(toks[next]!, n[next]!) || ADVERBS.has(n[next]!))) next++
        if (market || next >= t1 || !['covered', 'sold', 'bought', 'took', 'closed', 'trimmed', 'dumped', 'pushed', 'held', 'defended'].includes(n[next]!)) break
        end = next + 1
      }
      // His own words begin where he comes in: "buyers held 7308 with me long from 7309".
      const his = n.findIndex((word, j) => j > verb && j < end && (ME.has(word) || word === 'me' || word === 'my'))
      if (his >= 0) end = his
      const told = Array.from({ length: end - verb }, (_, step) => verb + step)
      if (told.some((j) => SIDE.has(n[j]!) || (toks[j]!.kind === 'num' && toks[j]!.value >= 1000))) for (let j = from; j < end; j++) who[j] ??= 'crowd'
      k = end - 1
    }
  }
}

/**
 * "He said short 7326 and i took it, out 7317", "signal popped for a short 7319, took it": he took what they called, so its side and
 * its price are his. Only where he says so straight after it, and one setup was called.
 */
function followed(toks: Tok[], n: string[], who: Array<Who | null>): void {
  for (let k = 1; k < toks.length; k++) {
    if (who[k] !== null || !['other', 'tool'].includes(who[k - 1] ?? '')) continue
    let from = k - 1
    while (from > 0 && who[from - 1] === who[k - 1] && toks[from - 1]!.line === toks[k - 1]!.line) from--
    let at = k
    while (at < toks.length && toks[at]!.line === toks[k - 1]!.line && (toks[at]!.kind === 'punct' || LINKS.has(n[at]!) || ADVERBS.has(n[at]!) || n[at] === 'i')) at++
    if (toks[at]?.line !== toks[k - 1]!.line) continue
    const his = FOLLOWED_SIDE.some((phrase) => phrase.every((part, step) => n[at + step] === part))
    const length = his ? 0 : FOLLOWED.find((phrase) => phrase.every((part, step) => n[at + step] === part))?.length ?? 0
    const ends = (j: number): boolean => j >= toks.length || toks[j]!.kind === 'punct' || BREAK_WORDS.has(n[j]!) || WAY_OUT.has(n[j]!) || ['at', 'got', 'stopped', 'for', 'there', 'instantly', 'immediately', 'too', 'covered', 'lol'].includes(n[j]!)
    if (!his && (length === 0 || !ends(at + length))) continue
    if (his && toks[at + 2]?.kind === 'num') continue
    // What was called: the last clause of theirs with a price or a side, one setup and nothing said of how theirs went.
    const span = Array.from({ length: k - from }, (_, step) => from + step)
    const sides = span.filter((j) => SIDE.has(n[j]!))
    const prices = span.filter((j) => toks[j]!.kind === 'num' && toks[j]!.value >= 1000 && !toks[j]!.suffix)
    if (prices.length > 1 || new Set(sides.map((j) => n[j]!.replace(/s$|ed$/, ''))).size > 1 || (his ? prices.length === 0 : sides.length === 0)) continue
    for (const j of his ? prices : [...sides, ...prices]) who[j] = null
    // "short at 7319": what stands between a side and its price goes with them.
    if (!his && prices.length === 1 && sides.length > 0) for (let j = Math.min(sides.at(-1)!, prices[0]!); j < Math.max(sides.at(-1)!, prices[0]!); j++) if (['at', '@', 'from', 'the', 'a'].includes(n[j]!)) who[j] = null
  }
}

// ---------------------------------------------------------------- asked, or only supposed

function asked(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>): void {
  for (const [t0, t1] of sentences) {
    const mark = (from: number, to: number, as: Who): void => {
      for (let k = from; k < to; k++) who[k] ??= as
    }
    let first = t0
    while (first < t1 && (toks[first]!.kind === 'punct' || LINKS.has(n[first]!) || n[first] === 'wait')) first++
    if (first >= t1) continue
    /** Where a clause starts: after a mark or a word that joins. */
    const starts = (k: number): boolean => k === first || (k > t0 && isBreak(toks[k - 1]!, n[k - 1]!))
    // "Did i short 7320 today", "was i long from 7304": to the end, or to his answer.
    // "Did i move my stop too early, long 7304 out 7311", "was that a breaker, long 7304": he asks, then tells the trade.
    const asksTo = (): number => {
      const trade = (k: number): boolean => SIDE.has(n[k]!) || (toks[k]!.kind === 'num' && toks[k]!.value >= 1000)
      let told: number | undefined
      for (let k = Math.max(0, first + 1); k < t1 && told === undefined; k++) if ((SIDE.has(n[k]!) || HIS.has(n[k]!) || (n[k] === 'i' && HIS.has(n[k + 1] ?? ''))) && starts(k)) told = k
      return told !== undefined && !toks.slice(first, told).some((_, step) => trade(first + step)) ? told : t1
    }
    // "Was i dumb for the 7319 short? stopped 7323": he took it, and asks what to think of it.
    const taken = ['was', 'am'].includes(n[first]!) && n[first + 1] === 'i' && !STATES.has(n[first + 2] ?? '') && !SIDE.has(n[first + 2] ?? '')
      ? toks.findIndex((_, k) => k > first + 2 && k < t1 && ['the', 'my', 'that'].includes(n[k]!) && ['for', 'on', 'with', 'about', 'take', 'taking'].includes(n[k - 1]!) && [1, 2].some((step) => SIDE.has(n[k + step] ?? '')))
      : -1
    if (taken > 0) {
      mark(first, taken, 'asked')
      continue
    }
    if (OPENS.has(n[first]!) && n[first + 1] === 'i') {
      let end = asksTo()
      for (let k = first + 2; k < t1; k++) {
        if (ANSWERED.has(n[k]!)) end = first
        else if (DENIED.has(n[k]!) && starts(k)) end = Math.min(end, k)
      }
      mark(first, end, 'asked')
    }
    // "Is that a breaker or an order block", "did we take the asia low": asked, with its mark or without. "Did it again" is told.
    if (ASKS_OF[n[first]!]?.has(n[first + 1] ?? '')) mark(first, asksTo(), 'asked')
    // "Is pdh swept yet": with no question mark, its last word asks.
    else if (['is', 'are', 'was', 'has', 'have', 'did'].includes(n[first]!) && n[t1 - 1] === 'yet') mark(first, asksTo(), 'asked')
    // "Did it sweep pdh or just tag it": one or the other.
    else if (n[first] === 'did' && n[first + 1] === 'it' && n.slice(first + 2, asksTo()).some((word, step) => word === 'or' && ['just', 'only', 'not', 'did', 'was', 'no'].includes(n[first + 3 + step] ?? ''))) mark(first, asksTo(), 'asked')
    // "If i shorted 7330 out 7318 id be done": to the end, unless he goes on to what he did ("but i ...").
    const iff = n[first] === 'what' && n[first + 1] === 'if' ? first + 1 : first
    if (n[iff] === 'if' && ['i', 'im', 'id', 'ive'].includes(n[iff + 1] ?? '') && !SUPPOSED_NOT.some((phrase) => phrase.every((part, step) => [iff + 1, iff + 2, iff + 3].some((at) => n[at + step] === part)))) {
      let end = t1
      // "If im right this runs to 7320, long 7304 stop 7299": what he thinks, and then the trade he is in.
      const judges = n[iff + 1] === 'im' && JUDGES.has(n[iff + 2] ?? '')
      for (let k = iff + 2; k < t1 && end === t1; k++) if (SUPPOSED_ENDS.has(n[k]!) || (judges && starts(k) && ((SIDE.has(n[k]!) && toks[k + 1]?.kind === 'num') || HIS.has(n[k]!)))) end = k
      mark(first, end, 'supposed')
    }
    // "... why do i do this?": its last clause asks when that opens like a question; else all of it does ("long from 7304?").
    // "Pdl swept? yes", "7304 long? yes. out 7311": he asks and answers it himself.
    if (toks[t1 - 1]!.raw === '?' && !ANSWERED.has(n[t1] ?? '')) {
      let from = first
      const whole = OPENS.has(n[first]!) || ['why', 'what', 'whats', 'how', 'who', 'when', 'where', 'which', 'is', 'does'].includes(n[first]!)
      for (let k = t1 - 1; k > first && !whole; k--) {
        if (!starts(k) || !ASK_WORDS.has(n[k]!)) continue
        from = k
        break
      }
      // "Why did i close it at 7311?": he did, and asks himself why.
      if (WHY_DID_I.test(`${n.slice(from, t1).join(' ')} `)) continue
      // "Long 7304 out 7311, good trade or luck?", "short 7319 out 7323 like really?": the trade is told, and he asks about it. Not
      // when the question is the trade: "long 7304 out 7311?", "... or was it monday?".
      if (!whole) {
        const priced = Array.from({ length: t1 - first }, (_, step) => first + step).filter((k) => toks[k]!.kind === 'num' && toks[k]!.value >= 1000 && !toks[k]!.suffix)
        const last = priced.filter((k) => k < from || from === first).at(-1)
        const told = last !== undefined && n.slice(first, last + 2).some((word) => SIDE.has(word))
        if (told) {
          let ask = from
          if (from === first) {
            ask = last + 1
            if (SIDE.has(n[ask] ?? '')) ask++
            for (let k = t1 - 1; k > ask; k--) if (starts(k) && toks[k]!.kind === 'word' && n[k - 1] !== 'or') { ask = k; break }
          }
          const asks = n.slice(ask, t1).filter((_, step) => toks[ask + step]!.kind === 'word')
          const numbers = toks.slice(ask, t1).some((tok) => tok.kind === 'num' || tok.kind === 'time')
          const itself = OF_ITSELF.test(`${asks.join(' ')} `)
          // It asks by its words, or is a word or two and no fact ("fomo?"). "Long 7302 out 7309, chickened out of the runner?" is all in doubt.
          // A long one, or what happened with its mark ("..., hit tp?"), is as much in doubt as the trade.
          const beside = asks.length > 0 && asks.length <= 5 && !itself && !numbers && !asks.some((word) => ASKED_FACTS.has(word)) &&
            (ASK_WORDS.has(asks[0]!) || ASKS_BESIDE.has(asks[0]!) || asks.includes('or') || (asks.length <= 2 && toks[ask - 1]?.kind === 'punct'))
          from = beside ? ask : first
        }
      }
      mark(from, t1, 'asked')
    }
  }
}

// ---------------------------------------------------------------- counted up

/** He tells what he did, whatever else the sentence says: "only took the short", "long above 7325, out 7331". */
const DID = set(LX.WHOSE.his, 'got|filled|stopped|out|covered|closed|exited|held|cut|trimmed|made|lost|banked|won|hit|didnt|was|were|had')
const SIDES = '(?:longs?|shorts?|buys?|sells?|longing|shorting|buying|selling|bullish|bearish)'
const RULE_HEAD = /^(?:(?:my|the|todays|new|trading|entry|daily|weekly|golden) )*(?:model|rules?|checklist|criteria|recipe|strategy|playbook|mantra|reminders?|lessons?|note to self|goals?|affirmations?|mindset|process|routine|formula)(?: (?:of the (?:day|week)|for (?:today|tmrw|tomorrow|the week)|today|tmrw|#))* :/
/** What he tells himself to do, or would do: no trade of his, whatever side or price it names. */
const RULES: readonly RegExp[] = [
  /^(?:(?:so|ok|now|just|and|but|like) )*(?:imagine|picture|suppose|supposing|pretend|hypothetically|lets say|let s say|say you) /,
  // "Dont short into support", "never long above vwap", "no longs until we take out 7302", "no trades before 1:30".
  new RegExp(`^(?:(?:and|but|so|ok|also|remember|please|just|seriously|dude|bro) )*(?:(?:dont|do not|never|always|stop|quit|avoid) (?:(?:ever|just|even|fucking) )*(?:${SIDES}|trade|trading|take|taking|chase|chasing|fade|fading|enter|entering|add|adding|revenge|size|risk|hold|fight|fighting|force|forcing)|no (?:more |new |fucking )?(?:${SIDES}|trades?|trading|entries|positions?|fomo|revenge|chasing)(?= (?:until|till|til|unless|before|after|into|above|below|on|during|in|if|when|past|at)|$)) ?`),
  // "Take the long only after the sweep, not before", "only short below vwap".
  new RegExp(`^(?:take|only|trade) (?:.* )?only (?:after|if|when|on|above|below|once|in|with) `), new RegExp(`^only (?:trade|take|${SIDES})(?: .*)? (?:after|if|when|on|above|below|once|in|with) `),
  // "Risk 1% per trade", "2 losses max then the laptop closes".
  /(?:^| )(?:per|a|each|every) trade(?: |$)(?=.*)(?<=^(?:risk|max|only|#).*)/, /^(?:max |maximum )?# ?(?:% )?(?:losses|losers|loss|loser|trades|trade|wins|winners|setups|stops|attempts)(?: (?:a|per) (?:day|session|week))? (?:max|and im done|and done|and stop|then (?:im |i )?(?:done|out|stop|walk|the|close|shut))/, /^max # /,
  // "Long above 7325 targeting 7344".
  new RegExp(`^(?:(?:and|but|so|ok|then|now|im|still|only|leaning|looking) )*${SIDES} (?:only )?(?:above|over|under|below|if|once|when) (?:a |the |we |it |price )*(?:#|retest|reclaim|break|sweep|close|hold|vwap|open)`),
  // "Waiting on cpi then short 7340".
  new RegExp(`^(?:(?:just|still|now|im|and|so|ok) )*(?:waiting|wait|need|needs|watching|looking)(?: (?:on|for|a|the))*(?: [^ ]+){1,8}? (?:then|before i|to) (?:i |we |ill |maybe |go )*${SIDES}(?: |$)`)
]
/** What may come, in words that may name him: "if 7304 holds: entry 7304.5, stop 7299", "tmrw short from 7344", "limits in at 7304 and 7341". */
const TO_COME: readonly RegExp[] = [
  /^(?:(?:and|but|so|ok|then|now|only|a|b|c) (?:: )?)*if (?!(?:i|im|ive|id|only) )/,
  new RegExp(`^(?:(?:for|plan for|on|and|so|ok) )*(?:tomorrow|tmrw|tmr|tmw|tom|2morrow|next week)(?: (?:am|morning|ny|london|open|plan|session))* ?(?::|,|-|${SIDES}|#) `),
  new RegExp(`^(?:(?:my|got|have|the|two|both|putting|setting|leaving|a|resting|buy|sell|orders?) )*limits? (?:(?:orders?|in|at|set|resting|placed|sitting|out|ready|for|is|are|on|long|short|buy|sell) )+(?:the )?#`),
  /^(?:scenario|plan|option|case|path|idea|game plan|playbook)(?: (?:#|[a-d]|one|two))? :/, /^[a-d] : /,
]
/** Told of the day, never of a trade: "bias: long. dol: 7340", "key levels 7298 / 7316", "1r = 4 pts". */
const OF_THE_MAP: readonly RegExp[] = [
  /^(?:(?:my|htf|daily|weekly|overall|todays|the|current|4h|1h) )*(?:bias|lean|dol|draw(?: on liquidity)?|invalidation|invalid|levels?|key levels?|zones?|pois?|areas?|range|ladder|map|targets? for today|watch ?list) (?::|=|is|are|below|above|#|under|over|long|short|bullish|bearish) ?/,
  /^(?:# (?:(?:\/|,|and|-|to) )*){2,}(?:(?:thats|are|is|=|:|for|my|the|todays|key|main|only|-) )+(?:.* )?(?:levels?|ladder|map|zones?|range|grid|lines|list|areas?)(?: |$)/,
  /^(?:(?:down|up|max|at) )?# ?(?:r|rr|pts?|points?|ticks?|bucks|dollars)? = /,
]
/** "Alert long mes 7304 sl 7299 tp 7316", "from the room: short 7341, stop 7345": pasted, or read out. */
const PASTED = new RegExp(`^(?:(?:new|the|another|from|via) )*(?:alert|signal|callout|trade alert|bot|indicator|algo|${LX.WHOSE.places})(?: (?:alert|signal|call|callout|says?|said|bot|id|#))* ?:? (?:.* )?(?:${SIDES}|#)`)

/** What he would do, his rules and his map of the day: words that name sides and prices, and none of them a trade he took. */
function rules(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>): void {
  let headed = -1
  const takes = n.some((word) => DID.has(word))
  for (const [t0, t1] of sentences) {
    const line = `${n.slice(t0, t1).join(' ')} `
    const told = n.slice(t0, t1).some((word) => DID.has(word))
    if (RULE_HEAD.test(line)) headed = toks[t0]!.line
    const itself = n.slice(t0, t1).some((word) => ME.has(word) && word !== 'im')
    const sized = /(?:stop|sl) (?:at )?# .*#|# (?:cons?|contracts?|mes|mnq) /.test(line)
    const goes = !told && (headed === toks[t0]!.line || (!itself && !sized && RULES.some((rule) => rule.test(line))) || TO_COME.some((rule) => rule.test(line)) || (!takes && !itself && OF_THE_MAP.some((rule) => rule.test(line))))
    const pasted = !told && !itself && PASTED.test(line)
    if (goes || pasted) for (let k = t0; k < t1; k++) who[k] ??= pasted ? 'tool' : 'supposed'
  }
}

const PERIOD = phraseList(LX.PERIOD.split('|').map((phrase) => phrase.split(' ')))
const EVERY = set('every|each|all|most|both|none|half')
const MANY = set('longs|shorts|trades|setups|entries')
const COUNTED = set('long|short|longs|shorts|trade|trades|setup|setups|one|entry|call')

/** A sentence that counts trades and tells none: no price stands in it. */
function tallied(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>): void {
  for (const [t0, t1] of sentences) {
    let of = false
    let sum = false
    let price = false
    for (let k = t0; k < t1; k++) {
      const tok = toks[k]!
      if (tok.kind === 'num' && tok.value >= 1000) price = true
      const small = (at: number): boolean => at < t1 && toks[at]!.kind === 'num' && toks[at]!.whole && !toks[at]!.suffix && !toks[at]!.mark && toks[at]!.value <= 50
      if (small(k) && n[k + 1] === 'for' && small(k + 2) && tok.value <= toks[k + 2]!.value) of = true
      if (small(k) && n[k + 1] === 'out' && n[k + 2] === 'of' && small(k + 3)) of = true
      if (EVERY.has(n[k]!) && [1, 2, 3].some((step) => k + step < t1 && COUNTED.has(n[k + step]!))) sum = true
      if (MANY.has(n[k]!)) sum = true
    }
    // "3 for 3 on longs this week, today 7305 to 7312": the count is the week's, to the mark, and the trade today's.
    const periodAt = (from: number, to: number): boolean => Array.from({ length: to - from }, (_, step) => from + step).some((k) => phraseAt(n, k, PERIOD) > 0)
    if (price && of) {
      const cut = toks.findIndex((tok, k) => k > t0 && k < t1 && tok.kind === 'punct' && /^[,;:–—-]$/.test(tok.raw))
      const before = toks.slice(t0, Math.max(t0, cut))
      if (cut > 0 && !before.some((tok) => tok.kind === 'num' && tok.value >= 1000) && before.some((_, step) => n[t0 + step] === 'for') && periodAt(t0, cut)) for (let k = t0; k < cut; k++) who[k] ??= 'tally'
    }
    if (price || !(of || sum)) continue
    const period = Array.from({ length: t1 - t0 }, (_, step) => t0 + step).some((k) => phraseAt(n, k, PERIOD) > 0)
    if (!period && !of) continue
    // "1 for 4. winner was short 7319 out 7308": one of them is told to its end, and it is the trade he writes about.
    const others = toks.filter((tok, k) => (k < t0 || k >= t1) && who[k] === null && tok.kind === 'num' && tok.value >= 1000 && !tok.suffix)
    const sides = new Set(n.filter((word, k) => (k < t0 || k >= t1) && who[k] === null && SIDE.has(word)).map((word) => word.replace(/s$|ed$/, '')))
    const toldOne = others.length === 2 && sides.size === 1
    for (let k = t0; k < t1; k++) who[k] ??= period || toldOne ? 'tally' : 'count'
  }
}

// ---------------------------------------------------------------- the day before

const OTHER_DAY = phraseList(LX.OTHER_DAY.opens.split('|').map((phrase) => phrase.split(' ')))
const TODAY = phraseList(LX.OTHER_DAY.today.split('|').map((phrase) => phrase.split(' ')))

const DATE_LEADS = set('from|on|last|forgot|to|log|logging|add|adding|this|one|late|entry|for|the|trade|also|here|heres|is|was|thats')
/** "... is from monday", "log this from tuesday": the trade is that day's. Not "the high from monday". */
const OF_IT = set('is|are|was|were|this|that|one|trade|trades|these|those|it|its|thats|both')
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const SHORT_DAYS = byWord<number>({ mon: 1, tue: 2, tues: 2, wed: 3, weds: 3, thu: 4, thur: 4, thurs: 4, fri: 5 })
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_FULL = set('january|february|march|april|may|june|july|august|september|october|november|december|sept')
/** How many tokens at `k` name a day other than `day`: "12/1", "dec 2", "thursday". 0 for that day itself, a week ("monday to friday") and a level ("mondays low", "friday high"). */
function dayNamed(toks: Tok[], n: readonly string[], day: string): (k: number) => number {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number]
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay()
  const small = (k: number, max: number): number => (toks[k]?.kind === 'num' && toks[k]!.whole && toks[k]!.value >= 1 && toks[k]!.value <= max && !toks[k]!.mark && ['', 'st', 'nd', 'rd', 'th'].includes(toks[k]!.suffix) ? toks[k]!.value : 0)
  const other = (m: number, d: number): boolean => m !== month || d !== date
  return (k) => {
    if (small(k, 12) && toks[k + 1]?.raw === '/' && small(k + 2, 31) && toks[k + 2]!.from === toks[k]!.to + 1) {
      const long = toks[k + 3]?.raw === '/' && toks[k + 4]?.kind === 'num' ? 5 : 3
      // "11/12 trading days", "9/10 setup": a share.
      const of = [0, 1, 2].some((step) => ['days', 'setup', 'of', 'confidence', 'rating', 'patience', 'execution', 'discipline'].includes(n[k + long + step] ?? '')) || ((small(k + 2, 31) === 5 || small(k + 2, 31) === 10) && toks[k + long]?.raw !== ':')
      return !of && other(small(k, 12), small(k + 2, 31)) ? long : 0
    }
    if ((MONTH_NAMES.includes(n[k]!) || MONTH_FULL.has(n[k]!)) && small(k + 1, 31)) return other(MONTH_NAMES.indexOf(n[k]!.slice(0, 3)) + 1, small(k + 1, 31)) ? 2 : 0
    const named = DAYS.includes(n[k]!) ? DAYS.indexOf(n[k]!) : SHORT_DAYS[n[k]!]
    if (named === undefined || (named === weekday && n[k - 1] !== 'last')) return 0
    return ['to', 'thru', 'through', 'til', 'till', 'until', 'high', 'highs', 'low', 'lows', 'open', 'close', 'range', 'me', 'and'].includes(n[k + 1] ?? '') || ['to', 'thru', 'through', 'since', 'than', 'like', 'after', 'before', 'until', 'til'].includes(n[k - 1] ?? '') || toks[k + 1]?.raw === '-' ? 0 : 1
  }
}

/** "Yesterday was one long 7304 to 7311": the sentence, and the ones that go on with it, to "today" or a trade of its own. Never "yesterdays low". */
function otherDay(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>, day: string | null): void {
  let on = false
  const dated = day === null ? () => 0 : dayNamed(toks, n, day)
  /** The first place in a stretch where it holds, -1 when there is none. Only the stretch is looked at: a day can be long. */
  const firstIn = (from: number, to: number, is: (k: number) => boolean): number => {
    for (let k = from; k < to; k++) if (is(k)) return k
    return -1
  }
  const tells = (k: number): boolean => SIDE.has(n[k]!) || (toks[k]!.kind === 'num' && (toks[k] as { value: number }).value >= 1000)
  for (const [t0, t1] of sentences) {
    let first = t0
    while (first < t1 && (toks[first]!.kind === 'punct' || LINKS.has(n[first]!))) first++
    // "12/1 short 7288 out 7281", "from thursday, short 7309", "forgot to log this from tuesday, long 7290".
    let lead = first
    while (lead < t1 && DATE_LEADS.has(n[lead]!)) lead++
    const said = phraseAt(n, first, OTHER_DAY) || (dated(lead) > 0 ? lead - first + dated(lead) : 0)
    const trade = (from: number): boolean => firstIn(from, t1, tells) >= 0
    const next = n[first + said] ?? ''
    // "Yesterday was rough, long 7304 out 7311": how it was, then a trade of this day.
    const turns = firstIn(first + said + 1, firstIn(first, t1, tells), (k) => isBreak(toks[k]!, n[k]!)) >= 0
    const opens = said > 0 && !['high', 'highs', 'low', 'lows', 'close', 'open', 'range', 'vah', 'val', 'poc'].includes(next) && trade(first) && !turns
    // "Long 7312 on dec 2 out 7317", "long 7306 out 7313 is from monday".
    if (!opens && !on && trade(first)) {
      const at = firstIn(first + 1, t1, (k) => (n[k] === 'on' || n[k] === 'from') && dated(k + 1) > 0 && (n[k] === 'on' ? toks[k - 1]!.kind === 'num' || SIDE.has(n[k - 1]!) : OF_IT.has(n[k - 1]!)))
      if (at > 0) {
        for (let k = t0; k < t1; k++) who[k] ??= 'other day'
        continue
      }
    }
    if (opens) on = true
    else if (on && (toks[t0]!.line !== toks[t0 - 1]?.line || (SIDE.has(n[first] ?? '') && trade(first + 1)))) on = false
    if (!on) continue
    let end = t1
    for (let k = first + said; k < end; k++) if (phraseAt(n, k, TODAY) > 0) end = k
    for (let k = t0; k < end; k++) who[k] ??= 'other day'
    if (end < t1) on = false
  }
}

// ---------------------------------------------------------------- practice


const PRACTICE_NONE = set(LX.PRACTICE.none)
const PRACTICE_NONE_WITH = set(LX.PRACTICE.noneWith)
const PRACTICE_PAST = set(LX.PRACTICE.past)
const RETESTED = set(LX.PRACTICE.retested)
const RETESTS = set(LX.PRACTICE.market)
const WATCHED = set(LX.PRACTICE.watched)
const WATCHED_AFTER = set(LX.PRACTICE.after)
const NOW = set(LX.PRACTICE.now)
const NOT_YET = set(LX.PRACTICE.notYet)
/** A practice word that is no practice: there is none ("no more sim"), the market's own backtest, the replay of his day watched after it, or what it did for him. */
function noPractice(n: readonly string[], k: number, t0: number, t1: number): boolean {
  let j = k - 1
  while (j >= t0 && PRACTICE_PAST.has(n[j]!) && !(PRACTICE_NONE_WITH.has(n[j - 1] ?? '') && n[j] === 'with')) j--
  if (j >= t0 && (PRACTICE_NONE.has(n[j]!) || (n[j] === 'with' && PRACTICE_NONE_WITH.has(n[j - 1] ?? '')))) return true
  const upTo = (word: string): boolean => k + 1 < t1 && n[k + 1] === word
  // "Backtest of the 5m ifvg", "price backtested the breaker": where price went back to. Not a setup he tried out ("the judas short").
  if (/^backtest(?:ed|ing)?$/.test(n[k]!)) {
    let at = upTo('of') ? k + 2 : k + 1
    while (at < t1 && (['the', 'a', 'that', 'my', 'this', 'daily', 'same'].includes(n[at]!) || n[at] === '#')) at++
    const level = at < t1 && RETESTED.has(n[at]!) && ![1, 2].some((step) => SIDE.has(n[at + step] ?? ''))
    if (level && (upTo('of') || RETESTS.has(n[k - 1] ?? ''))) return true
  }
  // "Watched the replay after, ...": of what he had traded.
  if (n[k] === 'replay' && [1, 2, 3].some((back) => k - back >= t0 && WATCHED.has(n[k - back]!)) && WATCHED_AFTER.has(n[k + 1] ?? '')) return true
  // "Replay made me better at this", "all that replay is paying off".
  return ['made', 'helped', 'helps', 'taught', 'paid', 'works', 'worked'].includes(n[k + 1] ?? '') || (n[k + 1] === 'is' && ['paying', 'working', 'helping'].includes(n[k + 2] ?? ''))
}
/** The token of a practice word in [t0, t1), or -1. */
function practiceAt(n: readonly string[], t0: number, t1: number): number {
  for (let k = t0; k < t1; k++) if (phraseAt(n, k, PRACTICE_WORDS) > 0 && phraseAt(n, k, PRACTICE_NOT) === 0 && phraseAt(n, k - 1, PRACTICE_NOT) === 0 && !noPractice(n, k, t0, t1)) return k
  return -1
}
/** "Live now", "the real one": back at the real thing. Not "real quick", "for real". */
const realAt = (n: readonly string[], k: number, t1: number): boolean =>
  PRACTICE_ENDS.has(n[k]!) && !['quick', 'fast', 'good', 'bad', 'nice', 'quickly', 'estate', 'life', 'time', 'chart', 'charts', 'data', 'stream', 'chat', 'news'].includes(k + 1 < t1 ? n[k + 1]! : '') && n[k - 1] !== 'for'

/**
 * "Replay of last tuesday.", "going back over last week on replay": a sentence that says he is at another day, with no trade in it. All
 * that follows is of that day, empty lines and all, until he says that he is back. "Replayed last week", "did replay last night" is what
 * he did before, and heads nothing.
 */
const OF_A_DAY = /(?:^| )(?:(?:of|over|through|on|from) |(?:replaying|backtesting|simming) )(?:(?:all|some|the|of|a|one|day|days|open|week|session|trades|setups) )*(?:last|yesterdays?|yday|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|(?:january|february|march|april|june|july|august|september|october|november|december)s?|#)(?: |$)/
function ofADay(toks: readonly Tok[], n: readonly string[], t0: number, t1: number): boolean {
  if (practiceAt(n, t0, t1) < 0) return false
  const line = Array.from({ length: t1 - t0 }, (_, step) => (toks[t0 + step]!.kind === 'num' ? '#' : n[t0 + step]!)).join(' ')
  return OF_A_DAY.test(line) && !/(?:^| )(?:\w+ed|did|went|was|had|like|than|as|today|before|earlier|first|then|after|later|tonight|will|gonna|want|should|need|tomorrow|says|said|long|longs|short|shorts)(?: |$)/.test(line) && !toks.slice(t0, t1).some((tok) => tok.kind === 'num' && tok.value >= 1000)
}
/** Where he is back: "ok back to today", "live now", "this morning i ...". */
function backAt(toks: readonly Tok[], n: readonly string[], t0: number, t1: number): number {
  for (let k = t0; k < t1; k++) {
    if (!(n[k] === 'today' || n[k] === 'todays' || (n[k] === 'this' && n[k + 1] === 'morning') || realAt(n, k, t1))) continue
    let from = k
    while (from > t0 && !isBreak(toks[from - 1]!, n[from - 1]!)) from--
    return from
  }
  return -1
}

function practice(toks: Tok[], n: string[], sentences: ReadonlyArray<[number, number]>, who: Array<Who | null>): void {
  /** Only words that join stand between two tokens. */
  const past = (from: number, k: number): boolean => n.slice(from, k).every((word) => ADVERBS.has(word) || LINKS.has(word))
  /** A heading ("Sim:", "replay session.") covers what stands under it, to an empty line or to where he says it is real. */
  let heading = false
  let another = false
  sentences.forEach(([t0, t1], index) => {
    const before = sentences[index - 1]
    if (another) {
      const back = backAt(toks, n, t0, t1)
      for (let k = t0; k < (back < 0 ? t1 : back); k++) who[k] = 'practice'
      if (back < 0) return
      another = false
    }
    else if (toks[t0]!.lineFirst && ofADay(toks, n, t0, t1)) {
      another = true
      for (let k = t0; k < t1; k++) who[k] = 'practice'
      return
    }
    if (before && toks[t0]!.line > toks[before[1] - 1]!.line + 1) heading = false
    // "Short 7331 sim didnt take it", "saw it in sim and passed on it": an account of his, and a setup let go (reading/pass.ts).
    const letGo = (k: number): boolean => k >= 0 && n[k] === 'sim' && Array.from({ length: t1 - t0 }, (_, step) => t0 + step).some((j) => ['didnt', 'passed', 'skipped', 'missed', 'pass'].includes(n[j]!) || (n[j] === 'sat' && n[j + 1] === 'out'))
    const named = practiceAt(n, t0, t1)
    /** "Like in my backtest", "same setup as the replay last night", "the backtest says 10am", "backtested this 50 times and it paid". */
    const beside = (k: number): boolean =>
      k >= 0 && ([1, 2, 3].some((back) => k - back >= t0 && BESIDE.has(n[k - back]!) && !toks.slice(k - back, k).some((tok) => tok.kind === 'num')) || [1, 2, 3, 4].some((step) => k + step < t1 && PRACTICE_SAYS.has(n[k + step]!) && (n[k + step] !== 'times' || /^back/.test(n[k]!)) && !toks.slice(k, k + step).some((tok, j) => tok.kind === 'num' && n[k + j + 1] !== 'times')))
    const isTrade = (from: number, to: number): boolean => Array.from({ length: Math.max(0, to - from) }, (_, step) => from + step).some((k) => SIDE.has(n[k]!) || (toks[k]!.kind === 'num' && toks[k]!.value >= 1000))
    // "Like in the replay yesterday, pdl swept and ripped": what he saw there. With a trade of his in it, that is his.
    const at = letGo(named) || (beside(named) && isTrade(t0, t1)) ? -1 : named
    let from = heading ? t0 : t1
    if (at >= 0) {
      from = t0
      // "Mes long 7306 was with real money, the sim short was for fun": his real trade, told before a break, stays.
      const real = Array.from({ length: at - t0 }, (_, step) => t0 + step).find((k) => realAt(n, k, t1))
      if (real !== undefined) for (let k = real; k < at; k++) if (isBreak(toks[k]!, n[k]!)) from = k + 1
      const words = toks.slice(t0, t1).filter((tok) => tok.kind === 'word').length
      const told = toks.slice(t0, t1).some((tok) => tok.kind === 'num' || (tok.kind === 'word' && SIDE.has(tok.w)))
      // "Backtested this all weekend", "did replay last night": what he did before, no heading of what follows.
      const before = !/:$/.test(toks[t1 - 1]!.raw) && (/ed$/.test(n[at]!) || n.slice(t0, t1).some((word) => NOT_NOW.has(word)))
      if (!told && words <= 4 && toks[t0]!.lineFirst && !before && !beside(named)) heading = true
    }
    let to = t1
    // "Studied replay all weekend, today short 7319 out 7312", "did replay last night, short 7330 out 7322 today": the trade is this day's.
    if (at >= 0 && !heading) {
      let clause = at + 1
      while (clause < t1 && !isBreak(toks[clause]!, n[clause]!)) clause++
      const saidNow = n.slice(t0, clause).some((word) => word === 'today' || word === 'todays')
      for (let k = clause + 1; k < t1 && !saidNow && to === t1; k++) {
        if (!NOW.has(n[k]!) || (n[k] !== 'today' && n[k] !== 'funded' && !realAt(n, k, t1))) continue
        let from = k
        let end = k + 1
        while (from > clause + 1 && !isBreak(toks[from - 1]!, n[from - 1]!)) from--
        while (end < t1 && !isBreak(toks[end]!, n[end]!)) end++
        const opens = past(from, k)
        if (n.slice(from, end).some((word) => NOT_YET.has(word)) || !(isTrade(from, end) || (opens && isTrade(k, t1)))) continue
        to = from
      }
    }
    for (let k = Math.max(from, at + 1); k < t1 && to === t1; k++) {
      if (!realAt(n, k, t1) || !(k === t0 || isBreak(toks[k - 1]!, n[k - 1]!) || heading)) continue
      to = k
      heading = false
    }
    for (let k = from; k < to; k++) who[k] = 'practice'
  })
}

const OVER = set(LX.PRACTICE.over)
const NOT_NOW = set(LX.PRACTICE.notNow)
/**
 * Practice in a note, over its lines: what of each is his, null for a line of a replay. From the line that starts one ("replay
 * time") to "real" or "live i took", to where he says it is done, or an hour with nothing written.
 */
export function withoutPractice(lines: ReadonlyArray<{ text: string; at: number | null }>, speller: Speller | null = null): Array<string | null> {
  const HOUR = 60 * 60_000
  let on = false
  /** ... and it is of another day, by the line that starts it. */
  let another = false
  let last: number | null = null
  return lines.map(({ text, at }) => {
    if (on && at !== null && last !== null && Math.abs(at - last) >= HOUR) on = false
    if (!on) another = false
    if (at !== null) last = at
    if (!on && !PRACTICE_ANY.test(text)) return text
    const toks = tokenize(text, speller)
    const n = toks.map((tok) => (tok.kind === 'word' ? unquoted(tok.w) : tok.raw))
    const said = practiceAt(n, 0, n.length)
    if (on && another) {
      const back = backAt(toks, n, 0, n.length)
      if (back < 0) return null
      on = false
      return text.slice(toks[back]!.from)
    }
    const end = toks.findIndex((tok) => tok.sentence !== toks[0]!.sentence)
    if (!on && toks.length > 0 && ofADay(toks, n, 0, end < 0 ? n.length : end) && (end < 0 || backAt(toks, n, end, n.length) < 0)) {
      on = another = true
      return null
    }
    const real = n.findIndex((_, k) => k > said && realAt(n, k, n.length))
    if (said < 0) {
      if (!on) return text
      if (real < 0) return null
      on = false
      return text.slice(toks[real]!.from)
    }
    const sentence = toks.flatMap((tok, k) => (tok.sentence === toks[said]!.sentence ? [n[k]!] : []))
    const over = real >= 0 || sentence.some((word) => OVER.has(word))
    const starts = on || !sentence.some((word) => NOT_NOW.has(word))
    on = starts && !over
    if (on) return null
    // The rest of a line that ends it, or only speaks of one.
    let rest = text
    for (const span of readWhose(text, { speller, toks })) if (span.who === 'practice') rest = rest.slice(0, span.from) + ' '.repeat(span.to - span.from) + rest.slice(span.to)
    return rest.trim() ? rest : null
  })
}
/** One of its words stands in the text: with none in a note, there is nothing to leave out. */
export const saysPractice = (text: string): boolean => PRACTICE_ANY.test(text)
const PRACTICE_ANY = new RegExp(`(?<![\\p{L}])(?:${LX.PRACTICE.words})(?![\\p{L}])`, 'iu')
