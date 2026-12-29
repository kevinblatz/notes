/**
 * The slots of a question: each reader takes its words off the line (line.ts) and says what they stand for, in
 * an order that matters. How he slept before "no sleep" is a feeling, a trade by its time before the clock,
 * days before "daily" is a chart, and what he leaves out last, once everything it can be is read.
 */
import { byWord } from '@shared/byWord'
import { readFibs } from '@shared/reading/fib'
import { DEFAULT_INSTRUMENTS, DIRECTION, NOT_DIRECTION_NEXT, NOT_DIRECTION_PREV, TIMEFRAME_MINUTES } from '@shared/trades/reader/lexicon'
import type { InstrumentKey } from '@shared/risk'
import type { Book, Direction } from '@shared/trades/types'
import { A_NUMBER, each, escaped, numberOf, put, type Line, type Mark, type Name, type Names } from './line'
import type { Ask, AskWorld, Filters } from './types'
import { readClocks, readDays, readWeekdays, type Clock, type Days } from './when'
import { SESSION_LEVEL } from './words'

/** What was found, in the order he says it. */
export interface Found {
  tags: Array<{ id: string; at: number }>
  without: Array<{ id: string; at: number }>
  states: Array<{ id: string; at: number }>
  mistakes: Array<{ id: string; at: number }>
  days: Array<Days & { at: number }>
  weekdays: Array<{ weekday: number; at: number }>
  clocks: Array<Clock & { at: number }>
  sides: Array<{ side: Direction; at: number }>
  markets: Array<{ key: InstrumentKey; at: number }>
  books: Array<{ book: Book; at: number }>
  /** The chart, and each of them when he names two: "5m breaker vs 15m breaker". */
  tf: string | null
  tfs: string[]
  trade: Ask['trade']
  last: number | null
  order: Ask['order']
  nth: number | null
  onward: true | null
  /** Both sides of it are named: the first trade and the later ones, winners and losers. */
  both: boolean
  outcome: Ask['outcome']
  size: Ask['size']
  sleep: Ask['sleep']
  ended: Ask['ended']
  held: Ask['held']
  but: Partial<Filters> | null
  problem: string | null
}

const TF_MINUTES = Object.keys(TIMEFRAME_MINUTES).map(Number)
const chartOf = (n: number, unit: string): string | null => TIMEFRAME_MINUTES[/^h/.test(unit) ? n * 60 : n] ?? null
const NOT_A_CHART = String.raw`(?<!\b(?:first|last|for|after|within|under|over|than|about|held|hold|holding|wait|waited|every|less|more|only|like|in|past|next|another)\s)`

const BOOKS = '(?:eval|evals|evaluation|evaluations|funded)(?: (?:accounts?|side|calendar|one))?'
/** Fear and doubt: a feeling on a trade he took, or why he let one go. Which of the two is told from the rest of the line. */
export const FEAR = /^(?:fearful|hesitant)$/
/** What he waits for before an entry: a trade can go on without it. */
const CONFIRMS = /^(?:sweep|mss|displacement|smt|choch|bos)$/
/** The market words he uses, longest first. */
const MARKETS = DEFAULT_INSTRUMENTS.map((i) => i.aliases).join('|').split('|').sort((a, b) => b.length - a.length).map(escaped).join('|')
/** "Have I had a bad day", "on a bad day": one that lost, and not how it went. */
const HAD = String.raw`\b(?:(?:have|did) i (?:ever |even )?(?:had|have|get|got)|on|in) (?:an? |any |my |the )?`
const LOST = String.raw`(?:loss(?:es)?|losers?|reds?|red ones?|red trades?|losing(?: trades?| one)?|lose|lost|stop ?outs?|(?:getting |got |get )?stopped(?: out)?|bad (?:one|trade)s?|l)`
const WON = String.raw`(?:wins?|winners?|greens?|green ones?|green trades?|winning(?: trades?| one)?|won|good (?:one|trade)s?|w)`
export const NTH = byWord<number>({ first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5, sixth: 6, '6th': 6 })
export const NTHS = Object.keys(NTH).join('|')
/** What stands before a slot he takes out: "everything but Fridays", "not on MNQ", "without the revenge trades". */
const LEFT_OUT = String.raw`(?:(?:everything|anything|all|every \w+|all \w+|trades?|[A-Z]+) but|(?:(?:everything|anything|all|every \w+|all \w+) )?except(?: for)?|besides|other than|not counting|not including|outside(?: of)?|excluding|leaving out|ignoring|aside from|apart from|minus|without|non|(?<!\b(?:did|do|does|is|am|are|was|were|could|should|would|can|will|have|has|had|may|i|you|it|why|if|or|better|worse) )not)`

/** Takes everything that has a slot off the line. */
export function takeSlots(line: Line, names: Names, world: AskWorld): Found {
  const found: Found = { tags: [], without: [], states: [], mistakes: [], days: [], weekdays: [], clocks: [], sides: [], markets: [], books: [], tf: null, tfs: [], trade: null, last: null, order: null, nth: null, onward: null, both: false, outcome: null, size: null, sleep: null, ended: null, held: null, but: null, problem: null }
  const keep = (name: Name, m: RegExpMatchArray): Mark => {
    const item = { id: name.id, at: m.index! }
    if (name.kind === 'tag') found.tags.push(item)
    else if (name.kind === 'mistake') found.mistakes.push(item)
    else found.states.push(item)
    return name.kind === 'tag' ? 'T' : name.kind === 'mistake' ? 'X' : FEAR.test(name.id) ? 'P' : 'E'
  }

  const chartRead = (tf: string): void => {
    found.tf = tf
    if (!found.tfs.includes(tf)) found.tfs.push(tf)
  }
  // How he slept, before "no sleep" is a feeling.
  each(line, String.raw`(?:(?:on|with|after|when i (?:get|got|had|have)|if i get) )?(?:like |about |only |just )*(?:no|little|bad|less|more|enough|good|not enough|barely any|not much|\d{1,2}(?:\.\d)?(?: hours| h)?(?: of)?|(?:four|five|six|seven|eight|nine) hours(?: of)?) sleep|(?:when i |after i |if i )?(?:do not|did not|can not|could not|barely) (?:get (?:any |much |enough )?)?(?:sleep|slept)(?: (?:much|well|enough|good|at all))?|(?:when i |if i |after i )?(?:sleep|slept) (?:less|more|bad|badly|enough|well|good|like (?:shit|crap|trash)|(?:like |about |only )*\d{1,2}(?:\.\d)?(?: hours)?)|barely slept|(?:under|over|less than|more than) (?:\d{1,2}|five|six|seven|eight) hours(?: of)? sleep|(?:my )?sleep(?= (?:matter|affect|help|hurt|change|make))`, 'H', (m) => {
    const said = m[0]
    const n = /\d{1,2}(?:\.\d)?|four|five|six|seven|eight|nine/.exec(said)?.[0]
    const hours = n === undefined ? null : /\d/.test(n) ? Number(n) : numberOf(n)
    const more = /\b(?:more|enough|good|well|over)\b/.test(said) && !/\b(?:not|no)\b/.test(said)
    found.sleep = { how: /^(?:my )?sleep$/.test(said) ? 'any' : hours !== null && !/\b(?:less|more|under|over)\b/.test(said) ? 'hours' : more ? 'more' : 'less', hours }
  })

  // Names: a fib first ("on the 5m .79"), one session's own level, then what he calls things, longest first.
  for (const hit of readFibs(line.text)) {
    found.tags.push({ id: hit.level === '0.79' ? 'ote79' : hit.level === '0.705' ? 'ote705' : 'ote62', at: hit.from })
    if (hit.tf) chartRead(hit.tf)
    put(line, 'T', hit.from, hit.to)
  }
  each(line, SESSION_LEVEL, 'T', (m) => {
    const session = m[1] === 'asian' ? 'asia' : m[1] === 'new york' ? 'ny' : m[1]!
    found.tags.push({ id: `session-hl:${session}-${m[2]!.replace(/s$/, '')}`, at: m.index! })
  })
  for (const [name, pattern] of names.more) if (!(name.id === 'cut-early' && /\bhow (?:quick|quickly|fast|soon|long)\b/.test(line.words))) for (const m of line.text.matchAll(pattern)) put(line, keep(name, m), m.index!, m.index! + m[0].length)
  for (const m of line.text.matchAll(names.pattern)) {
    const name = names.of.get(m[1]!)
    // "Silver bullet hour" is an hour of the day, and read with the clock.
    if (name?.id === 'silver-bullet' && /^ (?:window|hours?|time)\b/.test(line.text.slice(m.index! + m[0].length))) continue
    if (name) put(line, keep(name, m), m.index!, m.index! + m[0].length)
  }
  // "Pdh taken", "ran the onl": the sweep of a level, however he says it.
  each(line, String.raw`(?<=T )(?:(?:gets?|got|is|was|being|just|just got) )?(?:taken(?: out)?|ran|run|raided|grabbed|cleared|purged|hunted)`, 'T', (m) => {
    found.tags.push({ id: 'sweep', at: m.index! })
  })
  // "When I waited for an MSS": the trades that have one.
  each(line, String.raw`(?<!\b(?:not|even|never|without|skip|skipped|skipping|to|need) )wait(?:s|ed|ing)? (?:for|on)(?= (?:an? |the |my |that )?T)`, 'T', () => {})
  if (found.tags.some((tag) => /^ote\d/.test(tag.id))) found.tags = found.tags.filter((tag) => tag.id !== 'ote')

  // "Without a sweep", "when I dont wait for the sweep": the tag is not there.
  each(line, String.raw`(?:without|with no|no|not|minus|except(?: for)?|lacking|besides|(?:everything|anything|all|every \w+|all \w+|trades?) but)(?: (?:an?|the|any|my|that|waiting(?: for| on)?|wait for|getting|having|with|on|off|at|after|from|in|of|tagged|marked|really))* T+(?: (?:and|or) (?:an?|the)? ?T+)*|(?:do|did|does) not (?:even )?(?:wait(?:ed)? (?:for|on)|get|have|see|use|had|got) (?:an?|the|any|my) T+|(?:not|never) wait(?:ing|ed) (?:for|on) (?:an?|the|any|my) T+|(?:when|if) i skip(?:ped)? (?:the|waiting for the) T+|skipping (?:the|waiting for the) T+`, 'N', (m) => {
    const end = m.index! + m[0].length
    const inside = found.tags.filter((tag) => tag.at >= m.index! && tag.at < end)
    // "When I skip the sweep" is a trade without one; "when I skip the ifvg" is a setup he let go.
    if (/\bskip/.test(m[0]) && !inside.every((tag) => CONFIRMS.test(tag.id))) return false
    found.without.push(...inside)
    found.tags = found.tags.filter((tag) => !inside.includes(tag))
  })
  // "Must there be a sweep, or will an ifvg do": the second without the first.
  each(line, String.raw`do i (?:really |even )?need (?:an? |the |to wait for (?:an? |the )?)*(T+)(?= or (?:is|are) (?:an? |the )*T+ (?:enough|fine|ok|good))`, 'N', (m) => {
    const inside = found.tags.filter((tag) => tag.at >= m.index! && tag.at < m.index! + m[0].length)
    found.without.push(...inside)
    found.tags = found.tags.filter((tag) => !inside.includes(tag))
  })
  // "With a sweep vs without".
  each(line, String.raw`(?:versus|or|and) (?:when i do not|when i did not|without|not)(?: (?:it|one|that))?(?=$| \|)`, 'N', () => {
    const last = found.tags.at(-1)
    if (!last) return false
    found.without.push({ ...last, at: last.at + 1 })
  })
  // "With no setup": nothing of his lists on it.
  each(line, String.raw`(?:without(?: an?| any)?|with no|(?:had|have|having) no|no|(?:did|do) not have (?:an?|any)) (?:real |actual |clear )?(?:setups?|models?|tags?)|untagged|not tagged`, 'N', (m) => {
    found.without.push({ id: '*', at: m.index! })
  })

  // His markets, his two calendars.
  each(line, String.raw`(${MARKETS})(?:'s)?`, 'M', (m) => {
    const key = DEFAULT_INSTRUMENTS.find((i) => i.aliases.split('|').includes(m[1]!))?.key
    if (!key) return false
    found.markets.push({ key: key as InstrumentKey, at: m.index! })
  })
  each(line, BOOKS, 'B', (m) => {
    // "Pass the eval", "get funded" are about the account, "on funded" is the calendar.
    const before = line.text.slice(0, m.index!)
    if (/\b(?:pass(?:ing|ed)?|blow|blew|fail(?:ed|ing)?|get|getting|got|be|become|becoming|am|not|until|till)(?: (?:my|the|this|an?|me|us|finally))*\s+$/.test(before)) return false
    found.books.push({ book: /^funded/.test(m[0]) ? 'funded' : 'eval', at: m.index! })
  })

  // A chart of a tag, before "daily" and "weekly" are days: "the daily fvg".
  each(line, String.raw`(?:on )?(?:the |a |my )?(daily|weekly|hourly)(?= T| chart| candle| timeframe)(?: chart| candle| timeframe)?`, 'F', (m) => {
    chartRead(m[1] === 'daily' ? 'D' : m[1] === 'weekly' ? 'W' : '1h')
  })

  // One trade by its time, before the times of day.
  const AT = String.raw`(\d{1,2})[:. ]?([0-5]\d)(?: ?([ap])m)?(?:ish| ish)?`
  const WHERE = String.raw`(?:(before|after|since|following|prior to|leading up to|going into|right before|right after|until) (?:(?:i|the|my|that|took|take|entered|got|into|in|on|had) )*)?`
  const reference = (hour: string, minute: string, half: string | undefined, side: string | undefined, when?: string): boolean => {
    let h = Number(hour)
    if (h > 23 || (!half && h === 0)) return false
    if (half ? half === 'p' && h < 12 : h >= 1 && h <= 5) h += 12
    if (found.trade) return false
    const way = side ? (/^s/.test(side) ? 'short' : /^l/.test(side) ? 'long' : null) : null
    found.trade = { minute: h * 60 + Number(minute), ...(way ? { side: way } : {}), ...(when ? { when: /before|prior|leading|going|until/.test(when) ? 'before' : 'after' } : {}) }
    return true
  }
  const TRADE = 'longs?|shorts?|trade|entry|one|setup|fill|scalp|position|loss|loser|win|winner'
  each(line, String.raw`${WHERE}(?:(?:on|in|of|for|about|with) )?(?:the|my|that|this|another) (?:(M+|longs?|shorts?) )?${AT} (?:M+ )?(${TRADE})`, 'R', (m) => reference(m[3]!, m[4]!, m[5], /^M/.test(m[2] ?? '') ? m[6] : (m[2] ?? m[6]), m[1]))
  each(line, String.raw`${WHERE}(?:(?:the|my|that|this) )?(longs?|shorts?|trade|entry|position|one) (?:M+ )?(?:i (?:took|had|got|entered|skipped|missed) )?(?:from|at|around|about) (?:like |about )?${AT}`, 'R', (m) => reference(m[3]!, m[4]!, m[5], m[2], m[1]))
  // "The 855": only a clock of three digits or more, never the start of a stretch or an hour of the market.
  each(line, String.raw`(?<!\b(?:from|between|until|till|by|to) )${WHERE}(?:(?:on|in|of|for|about|with) )?(?:the|my|that) (?:M+ )?${AT}(?! (?:candle|open|bar|news|high|low|range|highs|lows|T+|session|macro|killzone|kz|am|pm|-|to \d|or \d|and \d))`, 'R', (m) => (m[2]!.length + m[3]!.length >= 3 ? reference(m[2]!, m[3]!, m[4], undefined, m[1]) : false))
  each(line, String.raw`${AT} (?:M+ )?(longs?|shorts?|trade|entry)`, 'R', (m) => (m.index === 0 ? reference(m[1]!, m[2]!, m[3], m[4]) : false))
  // "Before that 942", with no article left to hold it.
  if (!found.trade) each(line, String.raw`(before|after) (?:that |this )?${AT}(?=$| \|)`, 'R', (m) => (/\b(?:thinking|feeling|head|mind|mindset|wrote|write|happened|do|did)\b/.test(line.words) && m[2]!.length + m[3]!.length >= 3 && /\b(?:that|this)\b/.test(m[0]) ? reference(m[2]!, m[3]!, m[4], undefined, m[1]) : false))

  // Days, weekdays, the clock.
  for (const plural of readWeekdays(line.text)) {
    found.weekdays.push({ weekday: plural.weekday, at: plural.at })
    put(line, 'K', plural.at, plural.end)
  }
  for (const { at, end, ...days } of readDays(line.text, world.now)) {
    found.days.push({ ...days, at })
    put(line, 'D', at, end)
  }
  for (const clock of readClocks(line.text, world.sessions)) {
    if ('problem' in clock) found.problem ??= clock.problem
    else found.clocks.push({ from: clock.from, to: clock.to, label: clock.label, at: clock.at })
    put(line, 'C', clock.at, clock.end)
  }

  // How long he held them: "trades under 5 minutes", "when I hold over an hour".
  each(line, String.raw`(?:(?:that|which|i|lasting|lasted|held|hold|holding|for|when|are|were) )*(under|less than|shorter than|within|inside(?: of)?|over|more than|longer than|at least|above) (${A_NUMBER}|half an?|a half|an?) ?(m|minutes?|h|hours?)(?! (?:T+|charts?|candles?|timeframes?|ago|of|into|after|before))`, 'V', (m) => {
    // "In under 5 minutes" is his; "wait over 10 minutes" is about waiting, and no slot.
    if (/\b(?:wait|waited|waiting|slept|sleep|sit out|break)\b/.test(line.text.slice(0, m.index!))) return false
    const n = (/half/.test(m[2]!) ? 0.5 : /^an?$/.test(m[2]!) ? 1 : numberOf(m[2]!)) * (/^h/.test(m[3]!) ? 60 : 1)
    found.held = /under|less|shorter|within|inside/.test(m[1]!) ? { min: 0, max: n } : { min: n, max: null }
  })
  // The chart: "5m", "on the 5", "fifteen minute". Never how long something lasted.
  each(line, String.raw`${NOT_A_CHART}(?:(?:on|off|from) )?(?:the |a |my )?(${A_NUMBER})[ -]?(m|minutes?|h|hours?)(?: (?:charts?|timeframes?|candles?|tf))?(?! (?:later|ago|hold|holds|long|before|after|old|of|or (?:less|more|so)|max|in)\b)`, 'F', (m) => {
    const tf = chartOf(numberOf(m[1]!), m[2]!)
    if (!tf) return false
    chartRead(tf)
  })
  each(line, String.raw`(?:on|off|from) the (\d{1,2}|one|five|fifteen)(?=$| \|| (?:T|chart|S|what|how|did|do))(?: charts?)?`, 'F', (m) => {
    const n = numberOf(m[1]!)
    if (!TF_MINUTES.includes(n)) return false
    chartRead(chartOf(n, 'm')!)
  })

  // Long or short: never "how long", "a long day", "cut short".
  each(line, String.raw`(?:(?:going|go|went|the) )?(?:(${DIRECTION.long.strong})|(${DIRECTION.short.strong}))(?: side)?(?:'?s)?`, 'S', (m) => {
    const before = line.text.slice(0, m.index!).trimEnd().split(' ').at(-1) ?? ''
    const after = line.text.slice(m.index! + m[0].length).trimStart().split(' ')[0] ?? ''
    const one = /(?:long|short)$/.test(m[0])
    if (one && (new RegExp(`^(?:${NOT_DIRECTION_NEXT}|hold|holds|on|to|before|after|until)$`).test(after) || new RegExp(`^(?:${NOT_DIRECTION_PREV})$`).test(before)) && !/^(?:on|as|of|day|before|after|to)$/.test(after)) return false
    if (/^long$/.test(m[0]) && /^(?:how|too|so|as|very|day|for|all)$/.test(before)) return false
    if (/^long$/.test(m[0]) && /\b(?:been|last|lasted|wait|waited|waiting|sat|sit|stay|stayed|held|taking|took) (?:this|that) $/.test(line.text.slice(0, m.index!))) return false
    found.sides.push({ side: m[1] ? 'long' : 'short', at: m.index! })
  })

  // A size he names.
  each(line, String.raw`(?:(?:with|at|on|using|for|in|when i (?:trade|take|use)) )?(?:(more than|over|above|bigger than|at least|less than|under|up to|only|like|just) )?(${A_NUMBER}) (?:contracts?|micros?|minis?|lots?|cars?)(?: or more)?|(?:traded?|using|used|use|trading|size) (?:ever )?(more than|over|above|bigger than) (${A_NUMBER})(?! (?:trades?|times|days?|setups?|losses|wins))(?=$| \|| )`, 'Z', (m) => {
    const n = numberOf((m[2] ?? m[4])!)
    const how = m[1] ?? m[3] ?? ''
    found.size = /more|over|above|bigger/.test(how) ? { min: n + 1, max: null } : /at least/.test(how) || /or more$/.test(m[0]) ? { min: n, max: null } : /less|under/.test(how) ? { min: 1, max: n - 1 } : { min: n, max: n }
  })

  each(line, String.raw`(?:(?:with|on|when i|if i|when|after i|using|use|go|going|went|trade|trading|take|taking) )*(?:(?:a )?(?:(more|bigger|larger|extra|heavy|heavier|full)|(less|smaller|small|half|lighter|light)) (?:size|sizes|position size)|siz(?:e|ed|ing) (?:(up)|(down))|(?:go|going|went|trade|traded|trading) (?:(big|bigger|heavy|heavier)|(small|smaller|light|lighter)))(?! (?:contracts?|micros?|than \d))`, 'Z', (m) => {
    // "Should I size up" and "size up now" are his to decide; no trade is asked about.
    if (/\bshould\b|\bcan i\b|\bready\b|\btime to\b/.test(line.text.slice(0, m.index!))) return false
    found.size = { min: 0, max: null, than: m[1] ?? m[3] ?? m[5] ? 'more' : 'less' }
  })
  // His last trade, his last ten, "last time I shorted MNQ".
  const WHAT = '(?:(?:S+|M+|T+|X+|E+|P+|F+|B+|winning|losing|green|red|full|big|real|actual) )*'
  const outcomeOf = (words: string): void => {
    if (/\b(?:wins?|winners?|winning|green|won)\b/.test(words)) found.outcome = 'win'
    else if (/\b(?:loss|losses|losers?|losing|red|lost|stopped)\b/.test(words)) found.outcome = 'loss'
  }
  each(line, String.raw`(?:(?:in|of|on|over|for) )?(?:my |the |our |that )?last (?:(${A_NUMBER}|\d{1,3}) )?${WHAT}(?:trades?|wins?|winners?|loss(?:es)?|losers?|entr(?:y|ies)|ones?|scalps?|setups?|days?|sessions?|S+|T+|M+|B+)`, 'L', (m) => {
    found.last = m[1] ? numberOf(m[1]) : 1
    outcomeOf(m[0])
  })
  // "My last missed trade", "the last thing I let go", "the last 3 I skipped": that they were missed is still to be read.
  each(line, String.raw`(?:(?:in|of|on|over|for) )?(?:my |the |our |that )?last(?: (${A_NUMBER}|\d{1,3}))?(?:(?= (?:missed|skipped|passed|hesitated)(?: on| up)? (?:trades?|ones?|setups?|entr(?:y|ies)|S+|T+|M+)(?![\w']))| (?:things?|ideas?)(?= (?:that )?i (?:(?:did|do) not (?:take|get|click)|never (?:took|take|clicked)|miss|skip|pass|let|sat|hesitat|froze)))`, 'L', (m) => {
    found.last = m[1] ? numberOf(m[1]) : 1
  })
  each(line, String.raw`(?:(?:in|of|out of|over|from|across|on|for) )?(?:all (?:of )?)?(?:my |the |these |those )?last (\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|fifty|few)(?! (?:of (?:the|my) (?:day|session)|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|sessions?|points?|pts?|handles?|ticks?|times?|candles?|bars?|contracts?|micros?|minis?|dollars|bucks|percent|%|T|F|D|C))`, 'L', (m) => {
    found.last = numberOf(m[1]!)
  })
  each(line, String.raw`(?:the )?last time (?:that )?i (?:ever |actually )?(?:traded?|took|take|entered|S+|won|lost|got stopped(?: out)?|was (?:green|red|up|down)|(?:had|made)(?= (?:an? |my )?(?:big |good |bad )?(?:win|winner|loss|loser|green|red|full|money|trade)(?![\w'])))|(?:did|have) i last (?:traded?|taken?|take|enter|win|won|lose|lost|S+|(?:have|had|make|made)(?= (?:an? |my )?(?:big |good |bad )?(?:win|winner|loss|loser|green|red|full|money|trade)(?![\w'])))`, 'L', (m) => {
    found.last = 1
    outcomeOf(m[0].replace(/\bwin\b/, 'won').replace(/\blose\b/, 'lost'))
  })
  // "When did I last miss a long", "the last time I passed on one": what he did with it is still to be read. "The last time I was calm",
  // "when did I last chase": the last one named so, so "was" goes with it and asks nothing of that one.
  each(line, String.raw`(?:(?:the )?last time (?:that )?i(?: ever| actually)?|(?:did|have|was|am) i last)(?:(?= (?:(?:miss|skip|pass|let|sat|sit|hesitat|froze|freeze)[a-z]*|(?:was |got |get )?P+)(?![\w']))|(?: was| felt| feel| got| get| made an?| make an?)?(?= [EX]+(?![\w'])))|(?:the )?last time(?: that)?(?= [EPX])`, 'L', () => {
    found.last = 1
  })

  // "Am I worse the longer the day gets": the later trades beside the first.
  each(line, String.raw`as (?:the|my) (?:day|session) (?:goes|wears|drags|moves|gets)(?: (?:on|by|along|longer|late))?|(?:later|deeper) (?:in|into) (?:the|my) (?:day|session)|the (?:longer|more) i (?:trade|go|keep going)`, 'O', () => {
    found.order = 'later'
  })
  // "My first loss today", "my first 3 trades": counted from the start.
  each(line, String.raw`(?<!\b(?:after|following|off|past|from|once i (?:take|took|get|got|have|had)|if i (?:take|get|have)) )(?:my |the )?(?<!\b(?:after|following|off|past|from) (?:my|the) )first (?:(\d{1,2}|two|three|four|five|six|ten) ${WHAT}(?:trades?|S+|M+|T+|wins?|losses|entries)|${WHAT}(?:loss|loser|win|winner|green (?:one|trade)|red (?:one|trade)|stop ?out))(?! of the day)`, 'L', (m) => {
    found.last = -(m[1] ? numberOf(m[1]) : 1)
    outcomeOf(m[0])
  })

  // After a loss, after two in a row, the first of the day, the second, past the third.
  const LEAD = String.raw`(?:(?:an?|my|the|one|taking|getting|i take|i took|i get|i got|i have|i had|i|big|bad|first|nice|good|early|having|going|being|come off|coming off) )*`
  const order = (which: Ask['order'], nth: number | null, onward = false): void => {
    found.both ||= found.order !== null && found.order !== which && /^(?:first|later)$/.test(found.order) && /^(?:first|later)$/.test(which!)
    found.order = which
    found.nth = nth
    found.onward = onward || null
  }
  // "After a red day", "the day after a big loss": how the day before went is no slot of his trades.
  const HOW = String.raw`(?:(?:an?|my|the|one|i|had|have|took|take|taking|getting|got|having|big|huge|nice|really|very|real|straight|consecutive|${A_NUMBER}) )*`
  const THAT_WAY = String.raw`(?:red|green|losing|winning|profitable|bad|good|rough|worst|best|down|up|great|terrible|big|awful|shit|shitty)`
  each(line, String.raw`(?:on |the |a )*(?:days?|sessions?|weeks?) (?:right |just )?after ${HOW}(?:${THAT_WAY} )*(?:${LOST}|${WON}|days?|weeks?|ones?|cpi|ppi|pce|nfp|fomc|fed|news)\b|(?:come back |bounce back |bouncing back )?after ${HOW}(?:${THAT_WAY} )+(?:days?|weeks?|sessions?)(?: in a row| straight)?`, 'O', (m) => {
    found.problem ??= `I can’t answer that by the ${/week/.test(m[0]) ? 'week' : 'day'} before yet.`
  })
  each(line, String.raw`(?:right )?(?:(?:come|comes|came|coming|bounce|bounced|bouncing|recover|recovered|recovering|fight|fought)(?: back)? (?:after|from|off)|after|following|off|coming off|once i am down) ${LEAD}(?:(${A_NUMBER}) (?:straight )?)?(?:(${LOST})|(${WON}))(?: in a row| straight| back to back| (?:on )?(?:the|my) (?:first|last|previous)(?: (?:one|trade))?(?! of))?|(?:the )?next (?:trade|one) after ${LEAD}(?:(${LOST})|(${WON}))`, 'O', (m) => {
    order((m[2] ?? m[4]) ? 'afterLoss' : 'afterWin', m[1] && numberOf(m[1]) > 1 ? numberOf(m[1]) : null)
  })
  // "When I win the first one", "when my first trade is a loser".
  each(line, String.raw`(?:when|if|once|after|whenever) (?:i (win|won|lose|lost) (?:on )?(?:my |the )?(?:first|1st|last|previous)(?: (?:one|trade|S))?|(?:my |the )?(?:first|1st|last|previous) (?:one|trade|S) (?:is |was |goes |turns out )?(?:an? )?(?:(${LOST}|loses)|(${WON}|wins)))(?: of the day)?`, 'O', (m) => {
    order(m[1] ? (/^w/.test(m[1]) ? 'afterWin' : 'afterLoss') : m[2] ? 'afterLoss' : 'afterWin', null)
  })
  // "When I'm down on the day", "once I'm green": the trades he took while he was.
  each(line, String.raw`(?:(?:after|once|when|if|while|whenever) (?:i (?:am|was|go|get|start(?: off| out)?) )(?:already |still )?|(?:while|when|already) (?=(?:down|red|up|green)(?=$| \||\?| on the day| for the day)))(down|red|up|green)(?! (?:in size|size|early|late))(?: (?:on the day|for the day|on D|D|already|a lot|big))*`, 'O', (m) => {
    order(/down|red/.test(m[1]!) ? 'whenDown' : 'whenUp', null)
  })
  each(line, String.raw`(?:(?:after|past|beyond) (?:my |the )?(${NTHS}|${A_NUMBER})(?: (?:trades?|ones?|entries|entry))|(?:more than|over) (${A_NUMBER}) (?:trades?|times(?= (?:a|per|in a|in one|D))))(?: (?:a|of the|in a|in one|per|that) day)?`, 'O', (m) => {
    const n = m[1] ? (NTH[m[1]] ?? numberOf(m[1])) : numberOf(m[2]!)
    order('later', n > 1 ? n + 1 : null, n > 1)
  })
  each(line, String.raw`(?:(?:my|the|on my|on the|a|his) )?(${NTHS}|later|other) ${WHAT}(?:trades?|ones?|entr(?:y|ies)|scalps?|S+)(?: (?:of the|each|every|in the|a) (?:day|session))?( (?:and|or) (?:after|later|on|up|beyond|more))?|(?:the )?rest(?: of (?:them|my trades|(?:the|that) day))?|trades? (?:number |no )?(\d)(?= of the day|$| (?:and|or) (?:after|later|up|on)| \|)( (?:and|or) (?:after|later|up|on))?`, 'O', (m) => {
    // "The rest of the week" is days, no order of trades (read.ts).
    if (m[1] === 'other' || (/^(?:the )?rest/.test(m[0]) && /\brest of (?:(?:the |that |this |my |last |next )?(?:week|month|year)|today|yesterday|last night|[a-z]+day)\b/.test(line.words))) return false
    // "The first hour vs the rest of the day": the other side of the hour, no order of trades.
    if (/^(?:the )?rest/.test(m[0]) && (found.clocks.length || found.weekdays.length || found.tags.length || found.sides.length || found.markets.length) && /\b(?:versus|or|than|and|against|compared to|to)\s+(?:in |on |for )?$/.test(line.text.slice(0, m.index!))) return false
    const nth = m[1] ? (NTH[m[1]] ?? null) : m[3] ? Number(m[3]) : null
    if (nth === 1) order('first', null)
    else order('later', nth, !!(m[2] ?? m[4]))
  })

  // "My first one or my second": the other side of it, with no word for what it is.
  each(line, String.raw`(?<=O (?:or|versus|than|against|compared to|and) (?:my |the )?)(${NTHS})(?=$| \||\?)`, 'O', (m) => {
    if (found.order !== 'first' || NTH[m[1]!] === 1) return false
    order('later', NTH[m[1]!] ?? null)
  })

  // How it ended. "What if I stopped" is no stop.
  if (!/\bif i (?:had |just |only )*stopped\b/.test(line.words)) {
    each(line, String.raw`(?:(?:that|which|who|where|when|and|i|they|it|we) )*(?:got|gets?|getting|was|were|been|am|being|are)(?: i)? stopped(?: out)?|stopped (?:me )?out|(?:hit|hits|took out|tagged) (?:my |the |its )?stops?|stop ?outs?|(?:my |the )?stops? (?:got |was |were |gets )?hit`, 'Y', () => {
      found.ended = 'stop'
    })
  }
  each(line, String.raw`(?:hits?|reach|reached|reaches|got to|get to|made it to|make it to|tagged|went to|ran to|run to) (?:my |the |its |full )*targets?|(?:my |the |full )?targets? (?:got |get |was |were |gets )?hit|full targets?`, 'Y', () => {
    found.ended = 'target'
  })

  // Winners, losers: never what he does ("do I lose after lunch"), never a rate.
  each(line, String.raw`(?:my |the |all |a |any )?(?:(?:big|small|full) )?(?:(winners?|wins?|winning (?:trades?|days?)|good days|(?<=${HAD})(?:good|great|winning|green) (?:day|week|month)|days i (?:made|won)(?: money)?|greens|green (?:trades?|ones?|days?))|(losers?|loss(?:es)?|losing (?:trades?|days?)|bad days|(?<=${HAD})(?:bad|rough|shitty?|losing|red) (?:day|week|month)|days i lost(?: money)?|reds|red (?:trades?|ones?|days?))|(breakevens?(?: trades?)?))(?! (?:rate|percent|percentage|more|less|limit|most|on red|streak))`, 'G', (m) => {
    const before = line.text.slice(0, m.index!).trimEnd().split(' ').at(-1) ?? ''
    if (/^(?:i|we|ever|to|do|can|would|will|always|usually|should|not|even|it|they|and)$/.test(before) && /^(?:win|loss|lose)$/.test(m[0].trim())) return false
    if (/^(?:win|lose)$/.test(m[0].trim()) && /^(?:[A-Z]+|trades?|setups?|ones|they|these|those)$/.test(before) && /\b(?:do|does|did|will|can|could)\b/.test(line.text.slice(0, m.index!))) return false
    const outcome = m[1] ? 'win' : m[2] ? 'loss' : 'breakeven'
    if (found.outcome && found.outcome !== outcome) {
      found.both = true
      return
    }
    found.outcome = outcome
  })

  // "Which trades did I lose on", "the ones I won".
  each(line, String.raw`(?<=(?:trades?|ones?|S|T|L|setups?|M) (?:did i|have i|that i|i|that|which) )(?:(lost|lose)|(won|win))(?: on| with)?|(?<=(?:which|what) (?:trades?|ones?|S|T|setups?|M) )(?:(lost)|(won))`, 'G', (m) => {
    if (found.outcome) return false
    found.outcome = (m[1] ?? m[3]) ? 'loss' : 'win'
  })

  // "How many of my last 10 were green", "were those days all red".
  each(line, String.raw`(?<=(?:[SLTM]|D|days|trades|ones) (?:were|are|(?:ended|came|finished) (?:up |out )?) ?(?:all |mostly |even |actually )?|\b(?:were|are) (?:all )?(?:of )?(?:my |the |these |those )?[LD]+ (?:all |mostly |even )?)(?:(green|up|profitable|positive)|(red|down|negative))(?=$| \||\?)`, 'G', (m) => {
    if (found.outcome) return false
    found.outcome = m[1] ? 'win' : 'loss'
  })

  // "When I don't chase", "when I'm not tilted": the trades without it.
  each(line, String.raw`(?:(?:when|(?<!\bwhat )if|where|that|while|days|trades) )*(?:i )?(?:do|did|am|was|were|have) not (?:(?:being|feeling|feel|get|got|getting|too|so|really|even) )*([XEP])\1*|(?:without|no|not) (?:(?:being|feeling|getting|any|the) )*([XEP])\2*`, 'N', (m) => {
    const [from, to] = [m.index!, m.index! + m[0].length]
    const list = (m[1] ?? m[2]) === 'X' ? found.mistakes : found.states
    const at = list.findIndex((item) => item.at >= from && item.at < to)
    if (at < 0) return false
    const [gone] = list.splice(at, 1)
    found.but = { ...found.but, ...(list === found.mistakes ? { mistake: gone!.id } : { state: gone!.id }) }
  })
  // "Everything but Fridays", "not on MNQ", "outside the first hour": what is left out.
  each(line, String.raw`${LEFT_OUT}(?: (?:the|my|any|on|in|at|during|with|for|by|from|those|all|that|are|were|is|was|of|trades?|trading|when|i|am|get|got))* ([SMKCDEXPBOZGY])\1*(?: (?:trades?|ones?|days?|setups?))?`, 'N', (m) => {
    const [from, to] = [m.index!, m.index! + m[0].length]
    const inside = (item: { at: number }): boolean => item.at >= from && item.at < to
    const out: Partial<Filters> = {}
    const take = <T extends { at: number }>(list: T[]): T | undefined => {
      const hit = list.findIndex(inside)
      return hit < 0 ? undefined : list.splice(hit, 1)[0]
    }
    const mark = m[1] as Mark
    if (mark === 'S') out.side = take(found.sides)?.side ?? null
    if (mark === 'M') out.market = take(found.markets)?.key ?? null
    if (mark === 'K') out.weekday = take(found.weekdays)?.weekday ?? null
    if (mark === 'C') out.clock = plain(take(found.clocks))
    if (mark === 'D') out.days = plain(take(found.days))
    if (mark === 'E' || mark === 'P') out.state = take(found.states)?.id ?? null
    if (mark === 'X') out.mistake = take(found.mistakes)?.id ?? null
    if (mark === 'B') out.book = take(found.books)?.book ?? null
    if (mark === 'Z') [out.size, found.size] = [found.size, null]
    if (mark === 'G') [out.outcome, found.outcome] = [found.outcome, null]
    if (mark === 'Y') [out.ended, found.ended] = [found.ended, null]
    if (mark === 'O') {
      Object.assign(out, { order: found.order, nth: found.nth, onward: found.onward })
      found.order = found.nth = found.onward = null
    }
    if (!Object.values(out).some((value) => value !== null && value !== undefined)) return false
    found.but = { ...found.but, ...out }
  })
  return found
}
/** Days or a clock without the place they stood in. */
function plain<T extends { at: number }>(item: T | undefined): Omit<T, 'at'> | null {
  if (!item) return null
  const { at: _, ...rest } = item
  return rest
}
