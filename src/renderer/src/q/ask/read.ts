/**
 * What he asks Q, read into what it names: `readAsk(question, world)` gives an `Ask`, and nothing in it is a
 * guess. Every word he types fills a slot, is on a closed list (words.ts), or stands in `missed`.
 *
 *   want       what he is after: his record, the best of something, what he wrote, a trade, a rule …
 *   the slots  what it leaves in: days, clock, weekday, market, side, tags, chart, mindset, mistake, taken or
 *              passed on, first or after a loss, a win or a loss, size, calendar, sleep
 *   versus     the two sides of "longs vs shorts", each with the slot it changes
 *   trade      "the 9:21 long": one trade, by its time
 *   missed     words of substance no slot took, as he typed them; `stops` when one stands where a slot
 *              would ("on flurbs", "my zorp longs"), so that no figure is given for the wrong thing
 *   carried    slots taken over from the question before it: "and just the shorts"
 *   then       the second question of one line: "how was today and which ones did I skip"
 *
 * How it works: his words are written out ("hows" is "how is") and stand on one line; each reader takes
 * its words off that line and leaves a capital in their place (S a side, T a tag, D days, C a clock …);
 * what he wants is told from the line that is left ("how was D", "what is my best setup"), and every
 * word still on it is then accounted for. Pure: the same question on the same journal reads the same.
 */
import { ctParts } from '@shared/bias/clock'
import { dayName } from '@shared/timeWindow'
import { addDays, mondayOf, weekdayOf } from '@shared/trades/time'
import { namesIn } from '../learn/catalog'
import { partIn } from '../learn/simply'
import { BREAK, each, lineOf, meant, namesOf, NUMBERS, short, tokens, type Line, type Mark, type Names, type Token } from './line'
import { byItself, carryOver, daysAround, FOLLOWS, LOOKS_FOR, NEXT_TO, ofOne, pointing, restOf } from './follow'
import { FEAR, takeSlots, type Found } from './slots'
import { EMPTY, FILTER_SLOTS, isSet, type Ask, type AskWorld, type Axis, type Filters, type Want } from './types'
import { EACH_DAY, fromThenOn, untilThen, MEASURED, measureOf, PASS_ON, ruleOf, unitOf, wantOf } from './want'
import { ahead, lastSession, readDays, type Days } from './when'
import { A_RULE, GREETING, OF, OF_TRADES, SHORT, SMALL, unknown } from './words'

export type { Ask, AskWorld, Axis, Filters, Measure, Rule, Slot, Want } from './types'

// ---------------------------------------------------------------- one question

const ALL_TIME = /\b(?:all ?time|overall|in total|lifetime|altogether|since i started|ever)\b/
/** Wants that count his trades: a clause Q did not get would leave some of them out. */
const COUNTS: ReadonlySet<Want> = new Set(['record', 'best', 'worst', 'compare', 'biggest', 'average', 'count', 'hold', 'size', 'recap', 'habits', 'why', 'good', 'me'])
/** Nothing is counted for these: a word left over changes nothing Q says. */
const NO_FIGURES: ReadonlySet<Want> = new Set(['act', 'feeling', 'future', 'chat'])

/** `tail`: the second half of one question, which goes on with the first: "… and my average winner". */
const todayOf = (now: number): Days => readDays('today', now).map(({ at: _, end: __, ...days }) => days)[0]!
function readOne(all: Token[], world: AskWorld, names: Names, before: Ask | null, tail = false, second = false): Ask {
  const line = lineOf(all.map((token) => ({ ...token, word: token.word === BREAK || /[\d.:$%-]/.test(token.word) ? token.word : meant(token.word, names, world.speller) })))
  const found = takeSlots(line, names, world)
  const previous = before && !tail && byItself(line, before) ? null : before
  const { its, them, back, why: asksWhy, step, judged, follows } = pointing(line, found, previous, { named: !!world.it, tail, second })
  // "Was that a good day": how it went, never a word of praise.
  // "How did that week go": one Q named, so nothing on the line says which.
  const own = (them && judged) || judged === 'days' ? 'recap' : (wantOf(line, found, { follow: follows }) ?? (back && back !== 'it' && /\bhow (?:did|was|is)\b/.test(line.words) ? 'recap' : null))
  let want: Want = own ?? 'chat'
  const text = short(line.text)

  // Passed on or taken, told from what he wants.
  let taken: Ask['taken'] = null
  if (want === 'passes') {
    taken = 'passed'
    each(line, PASS_ON, 'P', () => true)
  } else if (found.trade && new RegExp(String.raw`(?<![\w'])(?:${PASS_ON})(?![\w'])`).test(text)) taken = 'passed'
  else if (found.states.some((state) => FEAR.test(state.id)) && /\b(?:took|taken|take|entered|traded)\b/.test(line.words)) taken = 'taken'

  const unit = unitOf(line, text)

  const ask: Ask = {
    ...EMPTY,
    want,
    tags: [...new Set(found.tags.map((t) => t.id))],
    without: [...new Set(found.without.map((t) => t.id))],
    tf: found.tf,
    state: found.states[0]?.id ?? null,
    mistake: found.mistakes[0]?.id ?? null,
    taken,
    order: found.order,
    nth: found.nth,
    onward: found.onward,
    outcome: found.outcome,
    size: found.size,
    sleep: found.sleep,
    ended: found.ended,
    held: found.held,
    but: found.but,
    trade: found.trade,
    last: found.last,
    among: null,
    its: false,
    back,
    measure: measureOf(line, want),
    fear: want === 'passes' ? (found.states.some((state) => state.id === 'fearful') || /\bbeing (?:an? )?(?:scared|pussy|bitch|chicken|coward)\b/.test(line.words) ? 'fear' : found.states.some((state) => FEAR.test(state.id)) || /\b(?:hesitat|fr[eo]ez|froze)\w*/.test(line.words) ? 'froze' : null) : null,
    axis: null,
    unit,
    on: null,
    versus: null,
    rule: null,
    about: [],
    missed: [],
    stops: false,
    doubts: want === 'count' && /\b(?:said|says?|show|shows|showing|counted|missing|there)\b/.test(line.text) && !/\bdid i\b/.test(line.text),
    carried: [],
    problem: found.problem,
    then: null,
    allTime: ALL_TIME.test(line.words),
    happened: want === 'recap' && WENT_ON.test(line.words),
    lists: false,
    also: null,
    said: line.words,
    lost: own === null
  }
  slotsOf(ask, found, line)
  // "What did I skip that day" after a question about Monday: Monday.
  if (back && back !== 'it' && back !== 'after' && previous?.days && (previous.days.from === previous.days.to || back !== 'day')) {
    const inIt = back !== 'day' && /\brest of that\b/.test(line.words) ? restOf(previous.days, back) : daysAround(previous.days, back)
    if (inIt) [ask.days, ask.back] = [inIt, null]
  }
  if (back === 'after') [ask.order, ask.nth, ask.onward] = [null, null, null]
  // "How did the rest of the week go" after a question about Monday, "how was the rest of the day".
  const rest = /\brest of (?:the|this|my) (day|week|month)\b/.exec(line.words)?.[1] as 'day' | 'week' | 'month' | undefined
  if (rest && !back) {
    const day = previous?.days && previous.days.from === previous.days.to ? previous.days : null
    if (rest === 'day') {
      if (!ask.days && !ask.versus && (/\b(?:did|was|were)\b/.test(line.words) || FOLLOWS.test(line.words))) ask.days = day ?? todayOf(world.now)
    } else ask.days = (day && restOf(day, rest)) ?? ask.days
  }
  // "What percent of my shorts win" asks how often: "win" leaves no trade out. "Of my winners, what percent are longs" does.
  if (ask.measure === 'rate' && unit === 'trade' && ask.outcome && !(/\bof (?:my |the |all )*G\b/.test(text) && FILTER_SLOTS.some((slot) => !/^(?:days|outcome|book|nth|onward)$/.test(slot) && isSet(ask[slot])))) ask.outcome = null
  // "How many of my shorts lost", "how many of today's won".
  if (want === 'count' && !ask.outcome && !ask.measure && /\bhow many\b/.test(text)) {
    const [won, lost] = [/\b(?:won|win|winning|green)\b/.test(text), /\b(?:lost|lose|losing|red)\b/.test(text)]
    if (won !== lost && !/\b(?:until|before|to|when|if) (?:i )?(?:won|win|lost|lose)\b/.test(text)) ask.outcome = won ? 'win' : 'loss'
  }
  // "Where was my pnl at 9:30": what he had made by then, not what he took in that minute.
  const at = line.pieces.find((piece) => piece.mark === 'C')
  if (ask.clock && at && /^(?:record|recap|giveback)$/.test(want) && /^(?:right )?(?:at|by)\b/.test(at.words) && /\b(?:was i|were we|was my|did i have|i was|had i)\b/.test(line.words) && /\b(?:up|down|pnl|green|red|money|much|made|net)\b/.test(line.words)) {
    ask.clock = untilThen(at.words, ask.clock, world.sessions)
    ask.want = want = 'record'
  }
  // "Pnl by day this week": each day of the stretch, one after the other.
  if (EACH_DAY.test(line.words) && /^(?:record|recap|average|count)$/.test(want) && !ask.outcome) {
    ask.want = want = 'record'
    ask.unit = 'day'
    ask.lists = true
    ask.measure = null
  } else if (want === 'record' || want === 'recap' || want === 'count') {
    // "Which setups did I take today": their names, each with how often.
    if (/\b(?:what|which) (?:setups?|models?)\b.*\b(?:did|have|do) i (?:take|took|taken|trade|traded|use|used|get|play|played)\b/.test(text) && !/\b(?:most|least)\b/.test(text)) {
      ask.want = want = 'count'
      ask.axis = 'setup'
    } else ask.lists = unit === 'trade' && !ask.measure && !ask.trade && !ask.versus && LISTS.test(text.replace(/^(?:(?:and|so|ok|q|hey|can|you|please|just) )+/, ''))
  }
  // "Did I take more than 3 trades yesterday": how many he took that day.
  if (ask.want === 'count' && ask.onward && ask.days !== null && ask.days.from === ask.days.to && /^(?:(?:and|so|ok|q|hey) )*(?:did|have|had) i\b.*\b(?:more than|over)\b/.test(line.words)) ask.order = ask.nth = ask.onward = null
  // "Did my 10:06 short hit target" asks how it ended; it leaves none out.
  const oneDay = ask.days !== null && ask.days.from === ask.days.to
  if (ask.ended && ((want === 'recap' && /\b(?:did|was|were|get|or)\b/.test(line.words)) || (want === 'record' && oneDay && /\bdid (?:it|they|my|the|that)\b/.test(line.words)))) {
    ask.want = want = 'recap'
    ask.measure = 'ended'
    ask.ended = null
  }
  // "Did the short hit": its target, or its stop.
  if (!ask.ended && !ask.measure && (want === 'recap' || want === 'record') && /\bhit(?: (?:D|yet|ok|it|or (?:not|no|nah|what)|at all))*$/.test(text) && /^(?:(?:and|so|ok|q|hey) )*did (?:my|the|that|it|they|those|either|any)\b/.test(line.words)) {
    ask.want = want = 'recap'
    ask.measure = 'ended'
  }
  // "Any red days", "days I lost money": how many of them. "Was Monday a red day": how it went.
  if (ask.unit === 'day' && (ask.outcome || oneDay) && (want === 'record' || want === 'recap') && ask.last === null && !ask.trade) {
    ask.want = want = oneDay ? 'recap' : 'count'
    if (oneDay) [ask.outcome, ask.unit] = [null, 'trade']
  }
  // A habit is no thing of one day: "is my friday trade count a problem" is about his Fridays.
  if (want === 'habits' && ask.days?.weekday) {
    ask.weekday = weekdayOf(ask.days.from)
    ask.days = null
  }
  if (ask.days && (want === 'future' || (want === 'should' && !/\b(?:was|were|did|had)\b/.test(line.words)))) ask.days = ahead(ask.days, ctParts(world.now).day)
  // "How many MES did I have on at 9:24": the trade of that minute, not the ones around it.
  if ((want === 'size' || want === 'hold') && ask.clock && !ask.trade && ask.clock.to - ask.clock.from === 11) [ask.trade, ask.clock] = [{ minute: ask.clock.from + 5, ...(ask.side ? { side: ask.side } : {}) }, null]
  if (ask.trade && ask.days && ask.days.from === ask.days.to) ask.trade.day = ask.days.from
  if (want === 'biggest') {
    ask.outcome = /\b(?:worst|loss|losses|loser|losers|lost|losing|red|reddest|down|drawdown|hurts?|hurting|costs?|costing|killed|killing|kills|stung|stings?)\b|\blowest (?:day|week|month|pnl)\b/.test(line.words) ? 'loss' : /\b(?:best|win|wins|winner|winners|winning|won|made|green|greenest|gain|profit|up)\b/.test(line.words) ? 'win' : null
  }
  if (want === 'whatIf') {
    ask.unit = 'trade'
    ask.rule = ruleOf(line, found)
    if (ask.rule && ask.but) {
      Object.assign(ask, ask.but, { but: null })
      if (ask.rule.kind !== 'target') ask.rule = { kind: 'never' }
    }
    if (ask.rule && /^(?:losses|wins|trades|up|down|wait)$/.test(ask.rule.kind)) {
      ask.order = ask.nth = ask.onward = ask.outcome = null
      // "… on my last 20 trades" stays: it asks for some of them only.
      if (!line.pieces.some((piece) => piece.mark === 'L' && /^(?:in|on|of|over|for|from|across)\b/.test(piece.words))) ask.last = null
    }
    if (ask.rule?.kind === 'target') ask.outcome = ask.ended = null
    const until = line.pieces.find((piece) => piece.mark === 'C')
    if (ask.rule?.kind === 'never' && ask.clock && until && /\b(?:stop(?:ped)?|quit|done|out|finished|walked|called it|left|shut it)(?: (?:trading|away|for the day|down|D|every day|each day|it))*\s*$/.test(line.text.slice(0, until.at))) ask.clock = fromThenOn(until.words, ask.clock, world.sessions)
  }
  if (want === 'best' || want === 'worst') {
    ask.axis = axisOf(text, found)
    // "How do I feel when I lose": the moods, each with all its trades.
    if (ask.axis === 'state') [ask.outcome, ask.unit] = [null, 'trade']
    // "Which day was worst" is one of his days; "what day am I best on" is a day of the week.
    if (ask.unit === 'day' && ask.axis === 'weekday' && (/\b(?:was|were|had)\b/.test(line.words) || (ask.days !== null && span(ask.days) <= 7))) {
      ask.outcome = want === 'best' ? 'win' : 'loss'
      ask.want = want = 'biggest'
      ask.axis = null
    } else if (ask.unit === 'day') ask.unit = 'trade'
  }
  // "My max trades a day", "are Fridays my worst day", "do I overtrade every day": no whole day is meant.
  if (NO_UNIT.has(want) || (want === 'compare' && (ask.weekday !== null || ask.versus?.[0].weekday !== undefined))) ask.unit = 'trade'
  // "Longs or shorts, who wins": both sides whole, not only their winners.
  if (want === 'compare' && ask.versus && !ask.versus[0].outcome) ask.outcome = null
  if ((want === 'why' || want === 'count') && /\bmistakes?\b/.test(text)) ask.axis = 'mistake'
  else if (want === 'count' && (/\b(?:most|least)\b/.test(text) || (/\b(?:what|which)\b.*\b(?:more|less)\b/.test(text) && !ask.versus && !previous?.versus) || /^when (?:am|do|was|did) i\b/.test(text))) ask.axis = axisOf(text, found)
  if (want === 'passes') {
    // "Which side do I skip more", "when do I pass on most": counted by it. "Which one ran the most" is one of them.
    const sorted = /\b(?:most|more|mostly|least|usually)\b/.test(text) && /^(?:(?:and|so|ok|q|hey|but) )*(?:what|which|when)\b/.test(text) && !/\b(?:ran|run|runs|went|moved?|far|works?|worked|paid|P (?:the )?most by)\b/.test(text)
    // "What's the most I missed" is the one that went the farthest, and "what do I miss the most" a setup.
    ask.axis = /\bthe most (?:points?|pts|handles?|ticks?|i (?:have |ever )*P)(?![\w'])/.test(short(line.text)) ? null : sorted || /\bpass on most\b|\bskip (?:the )?most\b/.test(text) ? axisOf(text, found) : null
    // Fear is why he lets one go, never a slot that leaves the others out.
    if (ask.state && FEAR.test(ask.state)) ask.state = null
    // "Were they winners": how far they went, by his own words. He was in none of them.
    if (ask.outcome) [ask.measure, ask.outcome] = ['ended', null]
    if (/\b(?:versus|or|against|and|than)\b.*\bP\b|\bP\b.*\b(?:versus|or|against|than)\b/.test(short(line.text)) && /\b(?:take|took|taken)\b/.test(line.text)) {
      ask.versus = [{ taken: 'taken' }, { taken: 'passed' }]
      ask.taken = null
    }
  }

  // "Worst trade today and why", "best trade this week and what setup was it".
  if (want === 'biggest' || (ask.last !== null && Math.abs(ask.last) === 1)) ask.also = /\b(?:and|but) why\b/.test(line.words) ? 'why' : ASKS_SETUP.test(line.words) ? 'setup' : null
  ofThoseLast(ask, found, line)
  accountFor(ask, line, own)
  if (want === 'quote') {
    ask.on = MADE_MOST.test(line.words) ? 'best' : LOST_MOST.test(line.words) ? 'worst' : null
    if (ask.on) {
      ask.unit = 'day'
      ask.about = ask.about.filter((words) => !/^(?:best|worst|most|different|biggest|greenest|reddest|green|red|like|made|lost|day|before)$/.test(words))
    }
  }
  // "Which one was the best" of some trades is one of them, and no setup.
  if (them && (want === 'best' || want === 'worst') && /\bwhich (?:ones?|of them|of those|of these|trade)\b/.test(line.words) && !/^(?:best|worst|compare)$/.test(previous!.want) && !previous!.axis) {
    if (previous!.want === 'passes') return Object.assign(ask, { ...previous, said: line.words, then: null, measure: 'ended', missed: [], stops: false, lost: false })
    ask.outcome = want === 'best' ? 'win' : 'loss'
    ask.want = want = 'biggest'
    ask.unit = previous!.unit
    ask.axis = null
  }
  if (its && ofOne(ask, line, want, { why: asksWhy || judged === 'one', step })) return ask
  // "My stop on the 9:26".
  if ((ask.trade || (ask.last !== null && Math.abs(ask.last) === 1)) && /\b(?:what|where) (?:was|is) (?:my |the )?(?:stop|target|sl|tp)\b/.test(line.words)) {
    ask.also = 'stop'
    ask.missed = ask.missed.filter((raw) => !/^(?:stop|target|sl|tp|loss)$/i.test(raw))
    if (!ask.missed.length) ask.stops = false
  }
  // Read as the stretch it is, or as after the trade Q named.
  const placed = back === 'after' ? /^(?:after|rest)$/i : ask.days?.label.startsWith('the rest of') ? /^rest$/i : null
  if (placed) {
    ask.missed = ask.missed.filter((raw) => !placed.test(raw))
    if (!ask.missed.length) ask.stops = false
  }
  if (judged && own === 'recap') {
    ;[ask.missed, ask.stops, ask.unit] = [[], false, 'trade']
    // "Was that a good week" after one day of it: that week, by its name.
    const stretch = /\b(day|week|month)$/.exec(line.words)?.[1]
    if (stretch && !ask.days) {
      const about = previous?.days ?? null
      const fits = about !== null && (stretch === 'day' ? about.from === about.to : span(about) > 1)
      if (!fits) ask.days = stretch === 'day' ? todayOf(world.now) : readDays(`this ${stretch}`, world.now).map(({ at: _, end: __, ...days }) => days)[0]!
    }
  }
  // "And the day after" with no day before it: nothing in it was read, so nothing wider stands in for it.
  if (ask.missed.length && FOLLOWS.test(line.words) && (own === null || own === 'record') && !FILTER_SLOTS.some((slot) => isSet(ask[slot])) && !ask.versus && !ask.measure) ask.stops = true
  if (previous && follows) {
    want = carryOver(ask, previous, line, own)
    ofEvening(ask)
  }
  // "Pnl by week", "win rate by setup": the whole of it is not what he asked, so that word is said.
  const sorted = /\bby (?:the )?(?:setup|week|month|hour|market|session|side)\b/.exec(line.words)
  if (sorted && (want === 'record' || want === 'recap' || want === 'average') && ask.unit === 'trade' && !ask.axis && !ask.versus) {
    ask.missed = [...ask.missed, sorted[0]]
    ask.stops = true
  }
  if (want === 'biggest') ask.axis = null
  if (want !== 'chat') ask.lost = false
  return ask
}
/** What went on, in as many words: his notes, his trades and what he let go, by the clock. */
const WENT_ON = /\bwhat (?:all |else |even |was |exactly )*(?:happened|happen|went on|going on|happening|(?:did|was|were) (?:i|we) (?:up to|do|doing))\b|\b(?:anything|something) (?:\w+ )?(?:happen|happened|go on|going on)\b|^(?:(?:ok|so|hey|q|and) )*(?:give|show|pull|walk|talk|take|run)\b|^(?:(?:ok|so|and|from|between) )*\d/
/** He wants to see which ones. S, G, L, M, T: a side, winners or losers, his last five, a market, a tag. */
const LISTS = /^(?:(?:show|list|give|pull up|see|find|name|get|bring up)(?: me)?\b(?!.*\b(?:records?|stats?|rate|recap|summary|pnl|numbers|rundown|breakdown|best|worst|biggest|day|days|setups?)\b).*(?:\btrades?\b|\bones\b|\bentries\b|\bfills\b|\b[SGL]\b)|(?:what|which)(?: (?:were|are|was))?(?: all)?(?: my| the)?(?: (?:trades?|ones?|entries|fills|[SGLMT]))+\b(?!.*\b(?:most|least|best|worst|better|hurt|cost|killed)\b)|what did i (?:take|trade|enter)\b)/
const ASKS_SETUP = /\b(?:and|with) (?:what|which) (?:setup|model|entry)\b|\b(?:what|which) (?:setup|model) (?:was|is) (?:it|that|on)\b/
/** Wants that answer over all the days there are, whatever unit he says. */
const NO_UNIT: ReadonlySet<Want> = new Set(['rules', 'habits', 'good', 'me', 'giveback', 'account', 'should', 'define'])
/** Days from the first to the last. */
const span = ({ from, to }: Days): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
const SLOTS_OF: Readonly<Partial<Record<Mark, ReadonlyArray<keyof Filters>>>> = { S: ['side'], M: ['market'], K: ['weekday'], C: ['clock'], D: ['days'], E: ['state'], X: ['mistake'], B: ['book'], G: ['outcome'], Y: ['ended'], O: ['order', 'nth', 'onward'], Z: ['size'], H: ['sleep'], V: ['held'], F: ['tf'], T: ['tags'], N: ['without'] }
/**
 * "How many of my last 20 were longs" is about 20 trades, and "how did my last 20 longs go" about 20 longs: what he
 * says of the last ones, behind a verb or before "in my last 20", is asked of them and does not choose them.
 */
function ofThoseLast(ask: Ask, found: Found, line: Line): void {
  const last = line.pieces.find((piece) => piece.mark === 'L')
  if (ask.last === null || !last) return
  const before = short(line.text.slice(0, last.at))
  const turned = /^(?:(?:and|so|ok|q|hey|but) )*(?:did|do|does|were|was|are|is|had|have|has) *$/.test(before)
  const within = /^(?:in|of|out of|over|from|across|on|for)\b/.test(last.words)
  const asked = line.pieces.filter((piece) => {
    if (!SLOTS_OF[piece.mark] || (piece.at >= last.at && piece.at < last.end)) return false
    if (piece.at < last.at) return within
    const between = short(line.text.slice(last.end, piece.at)).trim()
    if (/^(?:that|which|where|when|while|with|without)\b/.test(between)) return false
    return turned || /\b(?:were|was|are|is|did|had|have|has|got|get|hit|do|does)\b/.test(between) || /^(?:hit|won|lost|got|was|were|did|went|had)\b/.test(piece.words)
  })
  const slots = new Set(asked.flatMap((piece) => SLOTS_OF[piece.mark]!).filter((slot) => isSet(ask[slot])))
  // "How many of my last 20 longs won": told by the verb, so it is asked of them.
  if (ask.outcome && !line.pieces.some((piece) => piece.mark === 'G') && !/\b(?:wins?|winn|won|loss|los|green|red|stopped)/.test(last.words)) slots.add('outcome')
  if (!slots.size && !ask.versus) return
  // One trade answers for itself: its side, its market, whether it won.
  if (Math.abs(ask.last) === 1) {
    if (slots.has('tags') && !ask.also) ask.also = 'setup'
    for (const slot of slots) Object.assign(ask, { [slot]: EMPTY[slot] })
    return
  }
  const inside = (at: number): boolean => asked.some((piece) => at >= piece.at && at < piece.end)
  ask.among = Object.fromEntries(FILTER_SLOTS.filter((slot) => isSet(ask[slot]) && !slots.has(slot)).map((slot) => [slot, ask[slot]]))
  // Some of his tags choose them and some are asked of them: "how many of my last 20 IFVGs had displacement".
  for (const slot of ['tags', 'without'] as const) {
    const own = [...new Set(found[slot].filter((tag) => !inside(tag.at)).map((tag) => tag.id))]
    if (slots.has(slot) && own.length) ask.among[slot] = own
  }
}
/** One day of his, named by how it went. */
const MADE_MOST = /\b(?:best|greenest|biggest green|most profitable) (?:trading |ever )*day\b|\bday (?:that |when )?i (?:made|won) (?:the )?most\b/
const LOST_MOST = /\b(?:worst|reddest|biggest red) (?:trading |ever )*day\b|\bday (?:that |when )?i lost (?:the )?most\b/

/** "Friday this week", "monday last week": the one day of that stretch; null when neither is a part of the other. */
function dayOf(a: Days, b: Days): Days | null {
  const [one, around] = span(a) <= span(b) ? [a, b] : [b, a]
  if (span(one) === span(around)) return null
  if (one.from >= around.from && one.to <= around.to) return one
  if (!one.weekday || span(around) > 7) return null
  const at = addDays(around.from, (weekdayOf(one.from) - weekdayOf(around.from) + 7) % 7)
  return { from: at, to: at, label: dayName(at), weekday: true }
}

/** One value goes in its slot; two are the two sides of a comparison. */
function slotsOf(ask: Ask, found: Found, line: Line): void {
  const first = <T>(all: readonly T[]): T | null => all[0] ?? null
  const day = ({ at: _, ...days }: Days & { at?: number }): Days => days
  const both = found.days.length === 2 && !/\b(?:versus|or|than|to|compared|against|and|then|\|)\b|\|/.test(line.text.slice(found.days[0]!.at, found.days[1]!.at)) ? dayOf(day(found.days[0]!), day(found.days[1]!)) : null
  const days = (both ? [both] : found.days.map(day)).filter((d, n, list) => list.findIndex((o) => o.from === d.from && o.to === d.to) === n)
  const clocks = found.clocks.map(({ from, to, label }) => ({ from, to, label }))
  const sides = [...new Set(found.sides.map((s) => s.side))]
  const markets = [...new Set(found.markets.map((m) => m.key))]
  const weekdays = [...new Set(found.weekdays.map((w) => w.weekday))]
  const books = [...new Set(found.books.map((b) => b.book))]
  const states = [...new Set(found.states.map((e) => e.id))]
  const mistakes = [...new Set(found.mistakes.map((x) => x.id))]
  ask.days = first(days)
  ask.clock = first(clocks) ?? (days[0]?.part ? { from: days[0].part[0], to: days[0].part[1], label: '' } : null)
  ofEvening(ask)
  ask.side = first(sides)
  ask.market = first(markets)
  ask.weekday = first(weekdays)
  ask.book = first(books)
  const between = (a: number, b: number): string => line.text.slice(Math.min(a, b), Math.max(a, b))
  const joined = (a: number, b: number): boolean => /\b(?:versus|or|than|to|compared|against|and)\b/.test(between(a, b))
  if (ask.want === 'hold' && found.both) {
    ask.versus = [{ outcome: 'win' }, { outcome: 'loss' }]
    ask.outcome = null
  } else if (sides.length > 1) {
    ask.versus = [{ side: sides[0]! }, { side: sides[1]! }]
    ask.side = null
  } else if (markets.length > 1) {
    ask.versus = [{ market: markets[0]! }, { market: markets[1]! }]
    ask.market = null
  } else if (books.length > 1) {
    ask.versus = [{ book: 'eval' }, { book: 'funded' }]
    ask.book = null
  } else if (clocks.length > 1) {
    ask.versus = [{ clock: clocks[0]! }, { clock: clocks[1]! }]
    ask.clock = null
  } else if (weekdays.length > 1) {
    ask.versus = [{ weekday: weekdays[0]! }, { weekday: weekdays[1]! }]
    ask.weekday = null
  } else if (ask.want === 'compare' && states.length > 1) {
    ask.versus = [{ state: states[0]! }, { state: states[1]! }]
    ask.state = null
  } else if (ask.want === 'compare' && mistakes.length > 1) {
    ask.versus = [{ mistake: mistakes[0]! }, { mistake: mistakes[1]! }]
    ask.mistake = null
  } else if (found.tfs.length > 1) {
    ask.versus = [{ tf: found.tfs[0]! }, { tf: found.tfs[1]! }]
    ask.tf = null
  } else if (days.length > 1) {
    ask.versus = [{ days: days[0]! }, { days: days[1]! }]
    ask.days = null
  } else if (found.both && found.order) {
    ask.versus = [{ order: 'first' }, { order: 'later', ...(found.nth ? { nth: found.nth, onward: found.onward } : {}) }]
    ask.order = ask.nth = ask.onward = null
  } else if (found.both) {
    ask.versus = [{ outcome: 'win' }, { outcome: 'loss' }]
    ask.outcome = null
  } else if (ask.want === 'compare' && found.tags.length && found.without.length) {
    const shared = found.without[0]!.id
    ask.versus = [{ tags: [shared] }, { without: [shared] }]
    ask.tags = ask.tags.filter((id) => id !== shared)
    ask.without = ask.without.filter((id) => id !== shared)
  } else if (found.tags.length > 1 && (ask.want === 'compare' || (/^(?:average|hold|size|count)$/.test(ask.want) && /\b(?:versus|or|than|against)\b/.test(between(found.tags[0]!.at, found.tags.at(-1)!.at))))) {
    const [a, b] = [found.tags[0]!, found.tags.at(-1)!]
    const cut = found.tags.findIndex((tag, n) => n > 0 && /\b(?:versus|or|than|against)\b/.test(between(found.tags[n - 1]!.at, tag.at)))
    if (cut > 0 || joined(a.at, b.at)) {
      const at = cut > 0 ? cut : 1
      const [left, right] = [found.tags.slice(0, at).map((t) => t.id), found.tags.slice(at).map((t) => t.id)]
      ask.versus = [{ tags: left }, { tags: right }]
      ask.tags = []
    }
  } else if (/^(?:record|recap|count)$/.test(ask.want) && found.tags.length === 2 && /\band\b/.test(between(found.tags[0]!.at, found.tags[1]!.at)) && !/\b(?:with|both|together|plus)\b/.test(line.text) && line.pieces.filter((piece) => piece.mark === 'T').every((piece) => /s$/.test(piece.words))) {
    // "How did IFVGs do this week and breakers": the one kind and the other. "A sweep and a shift" is one trade with both.
    ask.versus = [{ tags: [found.tags[0]!.id] }, { tags: [found.tags[1]!.id] }]
    ask.tags = []
  } else if ((ask.want === 'compare' || ask.want === 'passes') && days.length === 1 && !days[0]!.part && /\bthan\b|\bcompared to\b|\bversus\b/.test(line.text) && /^last/.test(days[0]!.label)) {
    ask.versus = [{ days: after(days[0]!) }, { days: days[0]! }]
    ask.days = null
  }
}
/** An evening's trades, and what he let go then, belong to the trading day after it: "last night" is where today began. What he wrote keeps its date. */
function ofEvening(ask: Ask): void {
  const { days, clock, want } = ask
  if (!days?.part || !clock || clock.label || clock.from < 17 * 60 || !(COUNTS.has(want) || want === 'passes')) return
  const day = addDays(days.from, 1)
  ask.days = { ...days, from: day, to: day }
  ask.clock = { from: clock.from - 1440, to: clock.to - 1440, label: '' }
}
/** "Better than last week": this week beside it. */
const after = (last: Days): Days => {
  const span = (Date.parse(last.to) - Date.parse(last.from)) / 86_400_000 + 1
  const next = new Date(Date.parse(last.to) + 86_400_000).toISOString().slice(0, 10)
  if (last.label === 'last month') {
    const end = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)), 0)).toISOString().slice(0, 10)
    return { from: next, to: end, label: 'this month' }
  }
  return { from: next, to: new Date(Date.parse(next) + (span - 1) * 86_400_000).toISOString().slice(0, 10), label: last.label.replace('last', 'this') }
}

function axisOf(text: string, found: Found): Axis {
  if (/\b(?:what|which|best|worst) days?\b|\bday of the week\b|\bweekdays?\b/.test(text)) return 'weekday'
  if (/\b(?:what|which|best|worst) (?:times?|hours?|part)\b|\btime of (?:the )?day\b|\bwhen do i\b|\bwhen should(?: i| not)\b|\bwhen am i\b|\bsessions?\b/.test(text)) return 'clock'
  if (/\bmistakes?\b/.test(text)) return 'mistake'
  if (/\b(?:mood|mindset|state|feeling|emotion)s?\b|\bi (?:usually |normally )?feel(?:ing)? when\b/.test(text)) return 'state'
  if (/\b(?:market|instrument|ticker|contract)s?\b/.test(text) || found.markets.length > 1) return 'market'
  if (/\bside\b/.test(text) || found.sides.length > 1) return 'side'
  if (/\b(?:calendar|account)s?\b/.test(text) || found.books.length > 1) return 'book'
  return 'setup'
}

// ---------------------------------------------------------------- every word accounted for

const PLACE = /^(?:in|on|from|during|with|at|without|by|under|over|against|when|if|while|because|about|for|versus|not|no|except|besides|of|an?|the|my|those|these|as|into|near|around|like|than|only)$/
const NOUN = /^(?:[A-Z]|trades?|setups?|days?|weeks?|months?|sessions?|entr(?:y|ies)|wins?|losses|results?|pnl|record|rate|stats?|numbers?|ones?|fills?)$/
/** "When I trade", "if I win": a clause that leaves nothing out. */
const NO_CONDITION = /^(?:i|we) (?:am |do |did |usually |actually |just |go to )*(?:trade|traded|trading|trades|take|took|enter|entered|win|won|lose|lost|winning|losing|do|did|open|start)(?: (?:them|it|a|an|one|any|trades?|the|on|in|that|this|those|G|D|S|M|T|good|bad))*$/
/** The words of a condition that say what it is about, for the line that says Q did not get it. */
const FILLER = /^(?:for|with|i|it|we|they|you|the|a|an|my|is|am|are|was|to|be|of|on|in|at|do|does|did|that|this|not|there|and|or|so|then|just|really|me|get|got)$/

/**
 * "Am I any good when I get back in": what he takes in is the clause, and no slot of it was read. The words
 * are small ones by themselves, so the clause as a whole is what Q did not get.
 */
function unread(line: Line): Token[] {
  const out: Token[] = []
  for (const m of line.text.matchAll(/(?<![\w'])(?:when|whenever|while|if|once|unless|because|until|since|after|before) (?=(?:i|we|it|there|the|my|price|they)\b)([^|]*)/g)) {
    const opened = /\s(?:how|what|which|is it|do i|did i|am i|should i|does it)\b/.exec(m[1]!)
    const clause = (opened && opened.index > 4 ? m[1]!.slice(0, opened.index) : m[1]!).trim()
    if (/[A-Z]/.test(clause) || NO_CONDITION.test(clause) || clause.split(' ').length < 2) continue
    const from = m.index + m[0].length - m[1]!.length
    const inside = line.tokens.filter((token) => token.at >= from && token.end <= from + clause.length)
    const words = inside.filter((token) => !FILLER.test(token.word))
    out.push(...(words.length ? words : inside.slice(-1)))
  }
  return out
}

/** Every word still on the line is small, belongs to what he wants, or was missed. */
function accountFor(ask: Ask, line: Line, own: Want | null): void {
  const text = line.text
  const belongs = OF[ask.want]
  const left = line.tokens.filter((token) => token.word !== BREAK && !/^[A-Z]+$/.test(text.slice(token.at, token.end)))
  // "What does mean threshold mean", "what's the CE": the name itself is what he asks about.
  const name = ask.want === 'define' ? new Set([...(partIn(line.words) ?? []), ...namesIn(line.words).flatMap((one) => one.split(' '))]) : null
  let missed = left.filter((token, n) => {
    const word = token.word
    if (name && (name.has(word) || name.has(word.replace(/s$/, '')))) return false
    // "After a sweep", "a shift first": with it.
    if (word === 'after' && /^after (?:(?:an?|the|any|my|price|it|we|they) )*T/.test(text.slice(token.at))) return false
    if (word === 'first' && /T $/.test(text.slice(0, token.at))) return false
    // "How many times was I right but got stopped out": of his call, which no figure here knows.
    if (word === 'right' && /\b(?:i|we|it) (?:am|was|were|had it|called it|got it) $|\b(?:am|was|were|is) (?:i|we|my \w+) $/.test(text.slice(0, token.at)) && !/^right (?:to|after|before|now|in|back|away|at)\b/.test(text.slice(token.at)) && COUNTS.has(ask.want)) return true
    if (SMALL.has(word) || belongs?.has(word)) return false
    if (ask.versus && /^(?:versus|or|than|compared|against|to)$/.test(word)) return false
    if (ask.measure && MEASURED[ask.measure].test(word)) return false
    // "Show my trades on the calendar": his own, where they are.
    if (/^(?:calendar|account)s?$/.test(word) && (ask.book || ask.versus?.[0].book || (word === 'calendar' && /\b(?:my|trades?|S)\b/.test(text)))) return false
    if (/^\$?\d/.test(word) || /^(?:money|a)$/.test(word)) return !((ask.want === 'whatIf' && ask.rule) || ask.want === 'account' || ask.doubts || ask.want === 'should' || ask.want === 'act') && /\d/.test(word)
    if (NUMBERS[word] !== undefined && ((ask.want === 'whatIf' && ask.rule) || ask.doubts)) return false
    if (/^(?:not|no)$/.test(word)) return !(n === 0 || /^(?:passes|why|act|feeling|should|future|chat|rules|define|quote|seen|account|whatIf|habits)$/.test(ask.want) || ask.doubts)
    if (word === '-') return true
    // "Have I taken this breaker short before": ever.
    if (word === 'before' && token.at + word.length >= text.trimEnd().length && /^(?:(?:and|so|ok|hey|q) )*(?:have|did) (?:i|we) /.test(text)) return false
    // "Same but with a sweep": it leaves out nothing.
    if (word === 'but') return /\b(?:everything|anything|nothing|all|every \w+|any \w+|trades?|days?|setups?|[A-Z]+) $/.test(text.slice(0, token.at))
    if (ask.doubts && /^(?:show|shows|showing|says?|said|counted|missing|calendar|page|other|count)$/.test(word)) return false
    return !OF_TRADES.has(word)
  })
  if (COUNTS.has(ask.want)) missed.push(...unread(line).filter((token) => !missed.some((m) => m.at === (token as (typeof missed)[number]).at)) as typeof missed)
  if (LOOKS_FOR.has(ask.want)) {
    ask.about = aboutOf(ask, line, missed)
    // "Did I break my flurbs rules": no rule of his is asked for by it. "A rule about news" is.
    if (!/^(?:rules|should)$/.test(ask.want) || A_RULE.test(line.words)) return
    missed = missed.filter((token) => unknown(token.word))
  }
  if (NO_FIGURES.has(ask.want) && own !== null) return
  const seen = new Set<string>()
  for (const token of missed) {
    if (seen.has(token.raw)) continue
    seen.add(token.raw)
    ask.missed.push(token.raw)
  }
  ask.stops = missed.some((token) => {
    // "Does it matter how many I take": without it nothing of the question is left.
    if (/^matters?$/.test(token.word)) return true
    const n = line.tokens.findIndex((other) => other.at === token.at)
    const word = (index: number): string => {
      const other = line.tokens[index]
      return other ? (/^[A-Z]+$/.test(text.slice(other.at, other.end)) ? text[other.at]! : other.word) : ''
    }
    const before = line.tokens.slice(0, n)
    const after = line.tokens.slice(n + 1)
    // Loose at the very end, after a question that is whole without it; or before one, at the very start.
    const last = after.every((other) => missed.some((m) => m.at === other.at) || other.word === BREAK || /^(?:lol|lmao|bro|man|q|please|though|dude|haha|yo)$/.test(other.word))
    const head = before.every((other) => missed.some((m) => m.at === other.at) || other.word === BREAK || SMALL.has(other.word))
    if (last && before.length >= 2 && !PLACE.test(word(n - 1)) && !before.slice(-4).some((other) => /^(?:when|if|while|because|with|without)$/.test(other.word) && !/^[A-Z]+$/.test(text.slice(other.at, other.end))) && !missed.some((m) => m.at === before.at(-1)!.at && PLACE.test(word(n - 2)))) return false
    if (head && /^(?:how|what|which|did|do|am|is|are|was|show|give|when|where|why|\|)$/.test(word(n + 1)) && !NOUN.test(word(n + 1)) && n <= 2) return false
    return true
  })
}

/** After these stands what he wrote about: "about CPI", "on fridays", "I said size down". */
const WROTE = /\b(?:about|on|regarding|re|for|if i|when i|where i (?:said|wrote|noted)|(?:when|where) did i (?:say|write|note)|i (?:said|wrote|told myself)(?: to)?)\s+/
/** The words he looks for: in what he wrote, among his rules, on the setups he let go. */
function aboutOf(ask: Ask, line: Line, missed: ReadonlyArray<Token & { at: number }>): string[] {
  const looked = ask.want === 'quote' || ask.want === 'seen'
  const said = [...missed.map((token) => ({ at: token.at, words: token.word }))]
  const [days, clock] = [ask.days, ask.clock]
  if (looked) {
    for (const piece of line.pieces) if (/^[TEXMPKSZOGYF]$/.test(piece.mark)) said.push({ at: piece.at, words: piece.words })
    // What a note is about fills no slot of a trade: "what have I said about shorts".
    const quoted = /\b(?:when did i (?:write|say|note)|(?:find|show me|pull up) (?:(?:the |my )?(?:charts?|pictures?|pics?|screenshots?|notes?|lines?) )?where i (?:said|wrote)|where did i (?:say|write))\s+(?!about|on |in |D|C|R)/.exec(line.text)
    if (quoted) {
      const from = quoted.index + quoted[0].length
      Object.assign(ask, EMPTY)
      return [line.words.slice(from).replace(/\s*\|.*$/, '')]
    }
    if (ask.want === 'quote') Object.assign(ask, EMPTY, { days, clock, last: null, versus: null })
  }
  // "My rule on Fridays", "a rule about the sweep": what the rule is about.
  if (ask.want === 'rules' && /\brules?\b/.test(line.words)) for (const piece of line.pieces) if (/^[KTCZ]$/.test(piece.mark) && WROTE.test(line.text.slice(0, piece.at))) said.push({ at: piece.at, words: piece.words })
  if (ask.want === 'rules' || ask.want === 'should') for (const piece of line.pieces) if (/^[EX]$/.test(piece.mark) && !/disciplin/.test(piece.words) && (WROTE.test(line.text.slice(0, piece.at)) || ask.want === 'should')) said.push({ at: piece.at, words: piece.words })
  return [...new Set(said.sort((a, b) => a.at - b.at).map((s) => s.words.replace(/^(?:the|my|an?|on|in|when i|if i) /, '')))].filter((words) => words && !/^(?:write|say|cost|anywhere|y|n)$/.test(words))
}

// ---------------------------------------------------------------- the whole line

/** What he says before a question, and between two. */
const LEADS = '(?:and|also|then|so|ok|okay|but|plus|hey|yo|sup|q|well|alright|cool|nice|damn|bro|man|dude|hmm|wait|no|nah|yeah|yes|please|now)'
const OPENS = new RegExp(`^(?:${LEADS} )*(?:how|what|which|where|when|why|who|did|do|does|am|is|are|was|were|can|could|should|would|will|have|has|recap|show|give|list|any)\\b`)

/** A figure of his by its name: "my average winner", "the worst". */
const FIGURE = String.raw`(?:best|worst|biggest|largest|smallest|average|longest|shortest|highest|lowest|usual|typical)`
const FIGURE_NEXT = new RegExp(String.raw`^(?:(?:also|then|what is|my|the|an?) )*(?:(${FIGURE})\b|(?:win |hit )?rate\b|fees?\b|drawdown\b|profit factor\b|expectancy\b|hold times?\b)`)
/** The one before it stands by itself: "my win rate and …", never "my best and worst day". */
const FIGURE_WHOLE = new RegExp(String.raw`\b(?:rate|record|pnl|factor|expectancy|drawdown|streak|fees?)\b|\b${FIGURE} (?:[a-z\d.]+ )*?(?:trades?|days?|weeks?|months?|setups?|hours?|times?|loss|losses|win|wins|winners?|losers?|size|hold|streak|market|side|session|long|short)\b`)
/** Both ends of one thing: "best and worst day this week". */
const BOTH_ENDS = /\b(?:best|greenest|highest)\b[^|]*\b(?:and|or|versus)\b[^|]*\b(?:worst|reddest|lowest)\b|\b(?:worst|reddest|lowest)\b[^|]*\b(?:and|or|versus)\b[^|]*\b(?:best|greenest|highest)\b/
const goesOn = (so: string, rest: string): boolean => {
  const next = FIGURE_NEXT.exec(rest)
  return next !== null && FIGURE_WHOLE.test(so) && !(next[1] && new RegExp(`\\b${next[1]}\\b`).test(so))
}

/** "Last trade and was it in my rules". */
const ONE_LAST = /\b(?:last|first|latest|previous) (?:one|trade|short|long|win|loss|winner|loser|day|week)\b/

/** A question that starts with nothing before it, as he dictates: "how was today what did I skip". */
const STARTS = /^(?:how (?:did|do|does|was|were|is|are|am|many|much|long|often|far|would)|what (?:did|do|was|were|is|are|am|time|happened|if|would|should|mistakes?|setups?|hour|days?|side|size|percent)|which (?:ones?|setups?|trades?|days?|weekday|hour|side|market|mistakes?|made)|when (?:did|was|do|can|should)|where (?:did|was|do|am)|why (?:did|do|was|am))\b/
/** The same without a question word: only after words that are a question already, never "how many longs did I take". */
const STARTS_BARE = /^(?:(?:did|do|have|was|am|should|can) i \w+|(?:did|do|was|were|is|are) (?:my|it|the|funded|longs|shorts|today|yesterday) \w+)\b/
/** After these the same words go on with what stands before them: "show me how I did", "more than what I made". */
const LEADS_ON = /^(?:tell|show|give|forgot|me|you|see|know|knew|remember|wonder|wondering|ask|asking|say|says|said|about|at|on|of|to|that|and|or|but|than|like|with|from|in|by|for|matter|check|exactly|idea|sure|if|is|was|were|are|be|not|it is|whatever|wrote|write|note|noted|just|only|when|where|how|what|which|why|who|the|my|a|an|versus|compared|depending|between|than|until|before|after)$/
const VERB = /\b(?:did|do|does|was|were|is|are|am|have|has|had|made|went|won|lost|worked|recap|give me|show me)\b/
/** "And when I'm tired" goes on; "and when did I stop" is a question. */
const GOES_WITH = /^(?:when(?! (?:did|do|does|was|were|is|are|am|should|can|have)\b)|if|do not|do i not)\b/
/** "When I was chasing": a clause, whatever question follows it. */
const CLAUSE = new RegExp(`^(?:${LEADS} )*(?:when|whenever|if|where|every time|the times?) (?:i|we|it|my|the|they|price)\\b`)
/** Read from words of its own, where a few slots alone are his record of them. */
const PLAIN: ReadonlySet<Want> = new Set(['record', 'recap', 'count', 'compare'])

/**
 * "How was today and which ones did I skip": two questions, when each stands as one. `alone`: how a part of the
 * line is read by itself. "Mnq shorts and which hour is my best" stays one: a few slots before a question are its own.
 */
function split(all: Token[], alone: (part: Token[]) => Ask): Token[][] {
  const words = all.map((t) => t.word)
  const parts: Token[][] = [[]]
  const stands = (ask: Ask): boolean => !ask.lost && !ask.missed.length && !ask.problem
  /** The part before a question that has no question word of its own: "fomo this month and how often do I hesitate". */
  const apart = (part: Token[], next: Token[], mark: string): boolean => {
    const [first, second] = [alone(part), alone(next)]
    if (!stands(first) || second.lost) return false
    if (mark.includes('?')) return true
    // "I'm always scared of longs, how many have I skipped": what he says first is what he asks about.
    const names = (ask: Ask, slot: keyof Filters): boolean => isSet(ask[slot]) || !!ask.versus?.some((side) => slot in side)
    const other = FILTER_SLOTS.some((slot) => names(first, slot) && names(second, slot) && JSON.stringify(first[slot]) !== JSON.stringify(second[slot]))
    if (first.want === second.want && !other && !first.trade) return false
    if (!PLAIN.has(first.want)) return true
    const points = /\b(?:it|that|those|them|these|they|this(?! (?:morning|afternoon|evening|week|month|year|session)))\b/.test(next.map((t) => t.word).join(' '))
    if (first.trade || (first.last !== null && Math.abs(first.last) === 1)) return !points
    if (!slotsOnly(part)) return true
    // "Tuesdays in december and where was onh today": each has days of its own. "Trades after a loss and what size was the 9:50".
    if (second.trade || other) return true
    // "Mnq shorts and what did I write this morning": no answer about words goes by a side. "Mnq, what did I write" is about MNQ.
    return !points && (mark === 'and' ? !COUNTS.has(second.want) : /^(?:define|act|account|future|level|me|memory)$/.test(second.want)) && FILTER_SLOTS.some((slot) => isSet(first[slot]) && slot !== 'days' && slot !== 'clock' && slot !== 'weekday')
  }
  /** "Should I bother with MNQ, how have I done on it": the record is what he asks for. */
  const same = (first: string, second: string): boolean => new RegExp(`^(?:${LEADS} )*should (?:i|we)\\b`).test(first) && /\b(?:it|them|those|that|these)\b/.test(second)
  all.forEach((token, n) => {
    const part = parts.at(-1)!
    const rest = words.slice(n + 1).join(' ')
    const so = words.slice(0, n).join(' ')
    const own = part.map((t) => t.word).join(' ')
    const ends = token.word === BREAK || (token.word === 'and' && n > 0)
    if (token.word === 'and' && goesOn(so, rest)) {
      parts.push([])
      return
    }
    if (ends && part.length && !same(own, rest) && (OPENS.test(rest) || NEXT_TO.test(rest)) && rest.split(' ').length >= 2 && (token.raw.includes('?') || !GOES_WITH.test(rest)) && !/\b(?:when|if) i$/.test(so)) {
      const whole = part.length >= 2 && (OPENS.test(own) || /^(?:recap|my|the)\b/.test(so) || FIGURE_WHOLE.test(so) || ONE_LAST.test(so)) && !/^(?:is it|did it)\b/.test(rest) && !GOES_WITH.test(rest)
      if (whole || apart(part, all.slice(n + 1), token.raw)) {
        parts.push([])
        return
      }
    }
    // With nothing between them, each half has to be a whole question.
    const stop = words.indexOf(BREAK, n)
    const half = all.slice(n, stop < 0 ? undefined : stop)
    const here = half.map((t) => t.word).join(' ')
    if (!ends && part.length >= 2 && !same(own, here) && (STARTS.test(here) || (STARTS_BARE.test(here) && VERB.test(own))) && !LEADS_ON.test(words[n - 1]!) && !CLAUSE.test(own) && half.length >= 3 && stands(alone(half))) {
      if (OPENS.test(own) && part.length >= 3 ? stands(alone(part)) : apart(part, half, '')) parts.push([])
    }
    parts.at(-1)!.push(token)
  })
  return parts.filter((part) => part.some((t) => t.word !== BREAK))
}
/** Nothing but slots and small words: "mnq shorts", "today", "the ifvgs". */
const slotsOnly = (part: Token[]): boolean => !part.some(({ word }) => VERB.test(word) || /^(?:recap|summary|review|results?|pnl|numbers?|points?|total|record|rate|stats?|going|levels?|thoughts?|explain|define|good|bad|who|won|lost|best|worst|better|worse|biggest)$/.test(word))

/** Words that stand for more than they say, before anything is taken: "before or after 930", "this week vs last". */
function spelledOut(all: Token[]): Token[] {
  const line = all.map((t) => t.word).join(' ')
  const out = line
    .replace(/\b(before|after) (or|and|versus) (before|after) ((?:the )?\S+(?: [ap]m)?)/, '$1 $4 $2 $3 $4')
    .replace(/\b(this|the|my) (week|month|year)( (?:\w+ )?(?:versus|compared to|compared with|against|or|than|to|and)(?: the)?) last(?= *$| \|)/, '$1 $2$3 last $2')
    .replace(/\b(last|previous) (week|month|year)( (?:versus|compared to|compared with|against|or|than|to|and)) this(?= *$| \|)/, '$1 $2$3 this $2')
    .replace(/\b(mon|tues|wednes|thurs|fri)day or\b/g, '$1day versus')
  if (out === line) return all
  const raws = new Map(all.map((t) => [t.word, t.raw]))
  return out.split(' ').map((word) => ({ word, raw: raws.get(word) ?? word }))
}

/** "Remember when I shorted the high", "do you remember that trade on Tuesday": what stands after it is the question. */
const REMEMBER = /^\s*(?:hey\s+)?(?:q[,.:]?\s+)?(?:do (?:you|u) (?:still )?)?remember\b[\s,:]*(?:(?:when|(?:that|the) times? (?:when )?)(?=\s*(?:i|we)\b)|(?=(?:how|what) (?:did |do |i |we |happened|was |were )|(?:that|the|this|last) (?:trade|day|one|week|morning)\b))/i

export function readAsk(question: string, world: AskWorld): Ask {
  const names = namesOf(world.config)
  if (GREETING.test(question)) return readOne([], { ...world, it: null }, names, null)
  const previous = typeof world.previous === 'string' ? readAsk(world.previous, { ...world, previous: null }) : (world.previous ?? null)
  const alone = (part: Token[]): Ask => readOne(part, world, names, null)
  const all = split(spelledOut(tokens(question.slice(0, 1500).replace(REMEMBER, ''))), alone)
  // "I'm so tired, what did I do wrong today": what he wants is the question.
  const parts = all.filter((part, n) => {
    const { want, lost, missed } = alone(part)
    return n === all.length - 1 || lost || missed.length > 0 || !/^(?:feeling|chat)$/.test(want)
  })
  if (!parts.length) return readOne([], world, names, null)
  const wordsOf = (part: Token[] | undefined): string => (part ?? []).map((token) => token.word).join(' ')
  // "And yesterday" after two questions asks both again; "why" and "how long did I hold it" ask of the last one.
  const before = chain(previous)
  if (before.length > 1 && parts.length === 1 && slotsOnly(parts[0]!) && parts[0]!.length <= 6 && !/\b(?:it|that|those|these|them|they|why|ones?)\b/.test(wordsOf(parts[0]))) {
    const again = before.map((one) => readOne(parts[0]!, world, names, one))
    if (again.every((ask) => ask.carried.length || !ask.lost)) return again.reduceRight((then, ask) => ({ ...ask, then }))
  }
  const read: Ask[] = []
  const words: string[] = []
  for (const [n, part] of parts.slice(0, MOST).entries()) {
    const own = wordsOf(part)
    const tail = n > 0 && goesOn(words[n - 1]!, own)
    const ask = readOne(part, world, names, read.at(-1) ?? before.at(-1) ?? null, tail, n > 0)
    // "My win rate and my average winner this month": the month is said once, for both.
    const last = read.at(-1)
    if (tail && last && !last.days && !last.allTime && ask.days && !ask.carried.includes('days')) last.days = ask.days
    // "How was my day", "how did I do": today, unless he was asking about another day.
    if ((ask.want === 'recap' || (ask.want === 'giveback' && /\bdid\b/.test(question.toLowerCase()))) && !ask.days && !ask.trade && !ask.last && !FILTER_SLOTS.some((slot) => slot !== 'clock' && isSet(ask[slot])) && !ask.versus && !ask.allTime && !ask.back) ask.days = todayOf(world.now)
    if (last) sameDays(last, ask, own)
    // "How many shorts and how many longs this week": both of this week.
    if (last && last.want === ask.want && !last.days && !last.allTime && ask.days && !ask.carried.includes('days') && FILTER_SLOTS.some((slot) => slot !== 'days' && isSet(last[slot]) && isSet(ask[slot]) && JSON.stringify(last[slot]) !== JSON.stringify(ask[slot]))) last.days = ask.days
    read.push(ask)
    words.push(own)
  }
  return read.reduceRight<Ask | null>((then, ask, n) => {
    // "… and what setup was it", "… and why": about the one trade the question before it names.
    const about = then && (ask.want === 'biggest' || ((ask.want === 'recap' || ask.want === 'record') && (ask.trade || Math.abs(ask.last ?? 0) === 1))) ? ABOUT_IT.exec(words[n + 1]!) : null
    if (about) return bothEnds({ ...ask, also: about[1] ? 'why' : 'setup', missed: [...ask.missed, ...then!.missed.filter(unknown)] }, words[n]!, then!.then)
    return bothEnds(ask, words[n]!, then && then.want === 'chat' && !then.missed.length ? then.then : then)
  }, null)!
}
/** The questions of one line that are answered; he reads no more than that. */
const MOST = 3
/** A line with more than one question, as the list of them. */
const chain = (ask: Ask | null): Ask[] => (ask ? [{ ...ask, then: null }, ...chain(ask.then)] : [])

/** "How was today and which ones did I skip": both ask of the same days. */
function sameDays(first: Ask, second: Ask, words: string): void {
  // "How was today and how are my breakers": the second is about all of them, by how he asks it.
  const inGeneral = second.want === 'record' && first.days?.from === first.days?.to && FILTER_SLOTS.some((slot) => slot !== 'days' && slot !== 'clock' && isSet(second[slot]) && !second.carried.includes(slot)) && /^(?:(?:and|also|so|ok) )*(?:what is|how (?:is|are|do)|do|does|am|is|are)\b/.test(words)
  if (inGeneral && second.carried.includes('days')) {
    second.days = null
    second.carried = second.carried.filter((slot) => slot !== 'days')
  }
  if (!inGeneral && first.days && !second.days && second.weekday === null && !second.allTime && !second.versus?.[0].days && (OF_THOSE_DAYS.has(second.want) || (HAPPENED.test(words) && ANSWERS_DAYS.has(second.want)))) {
    second.days = first.days
    second.carried.push('days')
  }
}

/** "Best and worst day this week", "biggest win and biggest loss this month": one after the other, then what he asks next. */
function bothEnds(ask: Ask, words: string, then: Ask | null): Ask {
  if ((ask.want === 'biggest' || ask.want === 'best' || ask.want === 'worst') && BOTH_ENDS.test(words)) {
    const [top, low]: Array<Partial<Ask>> = ask.want === 'biggest' ? [{ outcome: 'win' }, { outcome: 'loss' }] : [{ want: 'best' }, { want: 'worst' }]
    return { ...ask, versus: null, ...top, then: { ...ask, versus: null, ...low, then } }
  }
  if (ask.want === 'biggest' && ask.versus?.[0].outcome) return { ...ask, versus: null, outcome: 'win', then: { ...ask, versus: null, outcome: 'loss', then } }
  return { ...ask, then }
}
const ABOUT_IT = /^(?:and |so )*(?:(?:what|which) (?:setups?|models?|entry)\b(?!.*\b(?:best|worst|most|better|least|rate|highest|lowest|should|do i|works?|makes?|pays?)\b).*|what was it(?: on)?|(why)(?: (?:is (?:that|it)|was (?:it|that)|did (?:it|i|that)\b.*))?|(?:what (?:went wrong|did i do wrong)))$/
const OF_THOSE_DAYS: ReadonlySet<Want> = new Set(['passes', 'biggest', 'giveback', 'count', 'record'])
const ANSWERS_DAYS: ReadonlySet<Want> = new Set(['rules', 'quote', 'why', 'hold', 'size', 'average', 'compare', 'habits'])
const HAPPENED = /\b(?:did|was|were|had|won|lost|made|took|broke|worked|wrote)\b/
