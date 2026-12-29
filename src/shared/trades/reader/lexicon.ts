/**
 * The words the trade reader knows. Every table is
 * plain data: "a|b|multi word alias". Aliases are written as the reader sees them: lower case,
 * after the spelling corrector (didnt -> didn't, bc -> because), apostrophes straight.
 *
 * The trader's own lists (setups, confluences, mindset states, mistakes, rules, accounts) are
 * passed in the context; the defaults here are what a new profile starts with.
 */

import { byWord } from '../../byWord'

export interface ListItem {
  id: string
  name: string
  /** "alias|alias two|..."; the name itself always counts. */
  aliases?: string
  /** Mindset only: an unmistakable feeling word (fomo, tilted): no "I felt" needed next to it. */
  strong?: string
}

export interface RuleItem {
  id: string
  /** The rule as the trader wrote it: "Waited for the killzone", "Did not move the stop". */
  text: string
  /** "Also written as": other wordings of the same rule, each read the way the text is. */
  aliases?: string
}

export interface InstrumentInfo {
  key: string
  aliases: string
  /** ES and MES are one family (same price scale). */
  family: string
  micro: boolean
  /** Prices a number may be for this instrument, in points. A recent chart price narrows it. */
  band: [number, number]
  /** Tick size in hundredths of a point (ES 25, CL 1, GC 10). */
  tick100: number
}

export type AccountKind = 'evaluation' | 'funded' | 'personal' | 'sim'

export interface Account {
  id: string
  name: string
  firm: string | null
  kind: AccountKind
  /** Nominal size in dollars (50000), when the trader gave one. */
  size: number | null
  archived: boolean
  /** His own words for it, matched like its name ("e1|the big one"), when he gave any. */
  aliases?: string
}

/**
 * The shorthand for an account of each kind, before the number its name ends in: "e1", "eval2",
 * "pa1", "funded2". Read only when exactly one account of that kind ends in that number.
 */
export const ACCOUNT_SHORTHAND: Partial<Record<AccountKind, string[]>> = {
  evaluation: ['e', 'eval', 'evaluation'],
  funded: ['pa', 'funded']
}

export interface AccountGroup {
  id: string
  name: string
  accountIds: string[]
}

export const DEFAULT_INSTRUMENTS: InstrumentInfo[] = [
  { key: 'ES', aliases: 'es|es1!|emini|eminis|e mini|spoos|s&p|sp500', family: 'ES', micro: false, band: [3000, 9999], tick100: 25 },
  { key: 'MES', aliases: 'mes|mes1!|micro es|micro s&p|micro emini|micro spoos', family: 'ES', micro: true, band: [3000, 9999], tick100: 25 },
  { key: 'NQ', aliases: 'nq|nq1!|nas|nasdaq|naz|nas100', family: 'NQ', micro: false, band: [10000, 49999], tick100: 25 },
  { key: 'MNQ', aliases: 'mnq|mnq1!|micro nq|micro nas|micro nasdaq', family: 'NQ', micro: true, band: [10000, 49999], tick100: 25 }
]

/**
 * Markets that are none of his four, said as typed: "got long gold at 2650", "1 mgc", "short ym at
 * 44210". Traded (next to a number, a direction or a trade verb), nothing is filled for the market,
 * no instrument is put in by default, its prices are read as typed and "1 mgc" is a size.
 */
export const OTHER_MARKETS = 'gold|gc|mgc|silver|sil|ym|mym|dow|rty|m2k|russell|cl|mcl|crude|oil|6e|euro|btc|bitcoin|mbt|eth|ether|zb|bonds|nikkei|dax'
/**
 * Indexes and funds said of the market, by the family of his markets they stand for: "spy looking heavy" (the S&P, as ES),
 * "qqq dumping", "tech looking weak" (the Nasdaq, as NQ). Named, never traded.
 */
export const INDEX_MARKETS = byWord<string>({ spy: 'ES', spx: 'ES', qqq: 'NQ', ndx: 'NQ', tech: 'NQ' })
/** A contract written with its month and year ("MNQZ6", "ESH27", "MESZ6"): his market, read as its name. */
export const CONTRACT_CODE = /^(m?nq|m?es)[fghjkmnquvxz]\d{1,2}$/
/** Before "to <market>" these say the trading moved there: "then switched to es". Both markets were traded. */
export const INSTRUMENT_SWITCH_PREV = 'switched|switch|switching|moved|swapped|flipped|rotated|went|over|hopped|jumped'
/** Words for a class of instrument rather than one: "on the micros". */
export const INSTRUMENT_CLASS = { micro: 'micros|micro', mini: 'minis|mini' }

export const DIRECTION = {
  long: { strong: 'long|longs|longed|longing', weak: 'bought|buy|buying' },
  short: { strong: 'short|shorts|shorted|shorting', weak: 'sold|sell|selling' }
}
/** "long day", "long wick", "short term": not a direction. */
export const NOT_DIRECTION_NEXT = 'term|time|day|days|way|wick|wicks|story|run|as|ago|enough|squeeze|lived|covering|while|of|week|weekend|session|candle|candles|body|tail|shadow|hours|hour|night|morning|pressure|power|climax|volume|programs|program|answer|version|list|notes|summary|circuit|sleeve|straw|end|fuse|sighted'
/** "too long", "all day long", "cut short", "fell short". */
export const NOT_DIRECTION_PREV = 'too|so|how|as|very|for|day|pretty|way|cut|fell|falls|came|coming|up|no|that'

export const BIAS = { bullish: 'bullish|bull|bulls', bearish: 'bearish|bear|bears', neutral: 'neutral' }

export const SESSIONS: Record<string, string> = {
  asia: 'asia|asian|asia session|asian session|tokyo|tokyo session',
  london: 'london|lon|ldn|london session|london open|london killzone|london kz|lokz',
  'ny-am': 'ny am|new york am|ny morning|am session|ny open|new york open|nyo|ny killzone|ny kz|nykz|ny am killzone|ny am kz|ny am session|morning session|930 open|9:30 open|cash open|opening bell',
  'ny-lunch': 'ny lunch|lunch|lunch hour|lunchtime|lunch chop',
  'ny-pm': 'ny pm|new york pm|pm session|afternoon session|ny afternoon|power hour'
}
/** After a session word these make it a level ("asia low"), not the time of the trade. */
export const SESSION_LEVEL_NEXT = 'high|highs|low|lows|range|eql|eqh|eq|liquidity|liq|ssl|bsl|session high|session low'
/** After a session word these make it the one that did something ("london swept ..."). */
/** A market named beside the one he trades (reading/beside.ts): what compares two, and what one of them did meanwhile. */
export const MARKET_BESIDE = {
  compared: 'smt|divergence|divergences|diverged|diverging|div|divs|correlation|correlated|correlating|decoupled|decoupling|vs|versus|compared|relative',
  links: 'with|on|to|between|from|against|w|the|and|es|mes|nq|mnq|ym',
  leads: 'leading|lagging|lagged|led|lead|weak|weaker|weakest|strong|stronger|strongest|heavy|ripping|dumping|pumping|pushing|selling|failing|refusing|sweeping|making|holding|bleeding|crying|flying|green|red|bid|diverging|slower|behind|ahead|dragging'
} as const
export const SESSION_AGENT_NEXT =
  'swept|took|made|ran|raided|reversed|dumped|pumped|sold|bought|rallied|dropped|gave|did|had|opened|closed|expanded|consolidated|printed|created|left|pushed|broke|held|set|formed|delivered|went|came|put|sweep|sweeps|takes|makes|runs|lead|led|leads'
export const SESSION_ATTACH_PREV = 'in|during|for|traded|trade|trading|took|scalped|scalping|caught|entered|through|at'
export const SESSION_ATTACH_NEXT = 'trade|trades|scalp|scalps|entry|entries|setup|long|short|longs|shorts'
/** After a session word these say it had not begun ("lunch was coming"); before it, the same ("closed before lunch"). */
export const SESSION_AHEAD_NEXT = 'was coming|is coming|coming up|was about|was close|was near|was approaching|approaching|soon'
export const SESSION_AHEAD_PREV = 'before|until|til|till|ahead of'

/** minutes -> id. Anything else ("7 min") is a length of time, not a chart timeframe. */
export const TIMEFRAME_MINUTES: Record<number, string> = { 1: '1m', 2: '2m', 3: '3m', 5: '5m', 15: '15m', 30: '30m', 60: '1h', 240: '4h' }
/** Both tables only name timeframes of the journal's fixed list (`TIMEFRAMES` in the data contract). */
export const TIMEFRAME_WORDS = byWord<string>({ daily: 'D', weekly: 'W', hourly: '1h' })
/** After one of those, these make it a level of the stretch, not a chart read: "off the weekly open", "the daily high". */
export const TIMEFRAME_WORD_LEVELS = 'open|opening|close|high|highs|low|lows|range|profile|vwap'
/** A timeframe names one of these: "5 min fvg", "daily bias", "15m chart". */
export const STRUCTURE_NOUNS =
  'fvg|fvgs|ifvg|ifvgs|ob|obs|breaker|bpr|mss|choch|cisd|bos|chart|charts|candle|candles|tf|timeframe|close|closure|high|highs|low|lows|gap|bias|structure|sweep|swing|range|level|trend|bisi|sibi|displacement|imbalance|wick|open|order|fair|smt|eql|eqh|block|inversion|setup|entry|confirmation'
/** Before "15 min" these make it a length of time: "first 15 min", "held for 5 min". */
export const DURATION_PREV = 'first|last|for|after|within|every|about|around|waited|wait|held|hold|took|lasted|in|next|another|past|only|like|maybe|over|under|than'

export const DEFAULT_SETUPS: ListItem[] = [
  { id: 'silver-bullet', name: 'Silver Bullet', aliases: 'silver bullet|silverbullet' },
  { id: 'unicorn', name: 'Unicorn', aliases: 'unicorn|unicorn model|unicorn setup' },
  { id: 'turtle-soup', name: 'Turtle Soup', aliases: 'turtle soup' },
  { id: 'judas', name: 'Judas Swing', aliases: 'judas|judas swing' },
  { id: 'model-2022', name: '2022 Model', aliases: '2022 model|22 model|ict 2022' },
  { id: 'po3', name: 'AMD / Power of 3', aliases: 'po3|power of 3|power of three|amd' },
  { id: 'continuation', name: 'Continuation', aliases: 'continuation|continuations|trend continuation' },
  { id: 'reversal', name: 'Reversal', aliases: 'reversal|reversals' },
  { id: 'orb', name: 'Opening range breakout', aliases: 'orb|opening range breakout|opening range break' },
  { id: 'mmxm', name: 'Market maker model', aliases: 'mmxm|mmbm|mmsm|market maker buy model|market maker sell model' }
]
/** Next to a setup name these say it was the trade: "silver bullet setup", "took the unicorn". */
/**
 * Slips that are real words, so no corrector catches them: read as meant only inside the phrase
 * ("sliver bullet" is Silver Bullet; "sliver" alone stays). Offered, like any word read past a typo.
 */
export const REAL_WORD_SLIPS: Record<string, string> = { 'sliver bullet': 'silver bullet', 'silver bulet': 'silver bullet', 'kill zone': 'killzone', 'order clock': 'order block', 'fair value cap': 'fair value gap', 'breaker black': 'breaker block' }
export const SETUP_ATTACH_PREV = 'took|take|taking|traded|trading|classic|textbook|my|a|an|another|clean|perfect|was|is'
export const SETUP_ATTACH_NEXT = 'setup|setups|model|play|entry|trade|trades|long|short|scalp|scalps|scalping|worked|hit'

export const DEFAULT_CONFLUENCES: ListItem[] = [
  { id: 'fvg', name: 'FVG', aliases: 'fvg|fvgs|fair value gap|fair value gaps|bisi|sibi|imbalance|imbalances' },
  { id: 'ifvg', name: 'IFVG', aliases: 'ifvg|ifvgs|inverse fvg|inversion fvg|inverted fvg|inversion|inverse fair value gap|inversion fair value gap|inverted fair value gap' },
  { id: 'ob', name: 'Order block', aliases: 'ob|obs|order block|order blocks|orderblock' },
  { id: 'breaker', name: 'Breaker', aliases: 'breaker|breakers|breaker block|bb' },
  { id: 'bpr', name: 'BPR', aliases: 'bpr|balanced price range' },
  {
    id: 'sweep',
    name: 'Liquidity sweep',
    aliases: 'sweep|sweeps|swept|sweeped|sweeping|liquidity sweep|liq sweep|liquidity sweeps|sweep of liquidity|raid|raided|raids|purge|purged|stop hunt|stop run|liquidity grab|liq grab|grabbed liquidity|took liquidity'
  },
  { id: 'mss', name: 'MSS', aliases: 'mss|market structure shift|structure shift|shift in structure|shift in market structure' },
  { id: 'choch', name: 'CHoCH', aliases: 'choch|change of character' },
  { id: 'cisd', name: 'CISD', aliases: 'cisd|change in state of delivery|change in the state of delivery' },
  { id: 'bos', name: 'BOS', aliases: 'bos|break of structure|broke structure|structure break' },
  { id: 'displacement', name: 'Displacement', aliases: 'displacement|displaced|displacing|displace|displaces|displacements' },
  { id: 'smt', name: 'SMT', aliases: 'smt|smt divergence' },
  { id: 'ote', name: 'OTE', aliases: 'ote|optimal trade entry' },
  { id: 'nwog', name: 'NWOG', aliases: 'nwog|new week opening gap|new weekly opening gap' },
  { id: 'ndog', name: 'NDOG', aliases: 'ndog|new day opening gap|new daily opening gap' },
  { id: 'pdh', name: 'PDH', aliases: "pdh|previous day high|prev day high|prior day high|yesterday's high|yesterdays high|yesterday high" },
  { id: 'pdl', name: 'PDL', aliases: "pdl|previous day low|prev day low|prior day low|yesterday's low|yesterdays low|yesterday low" },
  { id: 'pwh', name: 'PWH', aliases: "pwh|previous week high|last week's high|last weeks high" },
  { id: 'pwl', name: 'PWL', aliases: "pwl|previous week low|last week's low|last weeks low" },
  { id: 'onh', name: 'ONH', aliases: 'onh|overnight high' },
  { id: 'onl', name: 'ONL', aliases: 'onl|overnight low' },
  { id: 'hod', name: 'HOD', aliases: 'hod|high of day|high of the day' },
  { id: 'lod', name: 'LOD', aliases: 'lod|low of day|low of the day' },
  { id: 'eqh', name: 'Equal highs', aliases: 'eqh|eqhs|equal highs|equal high|eq highs|eq high|relative equal highs' },
  { id: 'eql', name: 'Equal lows', aliases: 'eql|eqls|equal lows|equal low|eq lows|eq low|relative equal lows' },
  { id: 'ssl', name: 'Sell-side liquidity', aliases: 'ssl|sell side liquidity|sellside liquidity|sellside|sell side' },
  { id: 'bsl', name: 'Buy-side liquidity', aliases: 'bsl|buy side liquidity|buyside liquidity|buyside|buy side' },
  { id: 'dol', name: 'Draw on liquidity', aliases: 'dol|draw on liquidity' },
  { id: 'session-hl', name: 'Session high / low', aliases: 'asia high|asia low|asian high|asian low|asia highs|asia lows|london high|london low|london highs|london lows|ny high|ny low|ny highs|ny lows|session high|session low|session highs|session lows' },
  { id: 'premium-discount', name: 'Premium / discount', aliases: 'premium|discount|pd array|pd arrays|equilibrium' },
  { id: 'killzone', name: 'Killzone', aliases: 'killzone|killzones|kz' },
  { id: 'macro', name: 'Macro', aliases: 'macro|macros' },
  { id: 'vwap', name: 'VWAP', aliases: 'vwap' },
  { id: 'htf-aligned', name: 'HTF aligned', aliases: 'htf aligned|aligned with htf|with the htf|in line with htf|with htf bias|htf alignment|with the daily bias|in line with the daily' }
]
/** "10am highs", "the 8:30 low": the high or low of a clock hour is the confluence with this id, when his list holds it. */
export const HOUR_LEVEL = { conf: 'session-hl', nouns: 'high|highs|low|lows' }
/** Short codes that are also English: a confluence only in a market sentence or in capitals. */
export const AMBIGUOUS_CODES = 'ob|obs|bb|ce|macro|macros|premium|discount|raid|purge|imbalance|inversion|equilibrium'
/** "took out the asia low", "ran the highs", "ssl taken": a sweep however it is said. */
export const SWEEP_VERBS = 'took|taken|take|takes|ran|run|raided|swept|grabbed|cleared|purged|hunted|tagged|wicked'
export const SWEEP_OBJECTS = 'high|highs|low|lows|liquidity|liq|stops|ssl|bsl|eql|eqh|pdh|pdl|pwh|pwl|onh|onl|hod|lod|buyside|sellside'
/** Confluences that are a level a sweep can be of: "swept pdh" has both. */
export const SWEPT_LEVELS = 'pdh|pdl|pwh|pwl|onh|onl|hod|lod|eqh|eql|ssl|bsl|session-hl'
/** "the inverse gap": an IFVG by its short name. */
export const INVERSE_GAP = 'inverse|inversed|inverted|inversion'
export const SWEEP_BETWEEN = 'out|the|that|those|these|asia|asian|london|ny|pd|session|overnight|equal|old|prior|previous|recent|a|an|some|all|day|week|of|below|above|under|over|side'

export const DEFAULT_MINDSET: ListItem[] = [
  { id: 'calm', name: 'Calm', aliases: 'calm|relaxed|chill|composed|at peace|level headed|collected|at ease|calmer|calmed down|calmed me down|zen', strong: 'calmed me down|zen' },
  { id: 'confident', name: 'Confident', aliases: 'confident|confidence|sure of myself|conviction' },
  { id: 'patient', name: 'Patient', aliases: 'patient|patience|patiently' },
  { id: 'focused', name: 'Focused', aliases: 'focused|locked in|dialed in|in the zone' },
  { id: 'disciplined', name: 'Disciplined', aliases: 'disciplined|discipline' },
  { id: 'anxious', name: 'Anxious', aliases: 'anxious|anxiety|nervous|nerves|jittery|shaky|on edge|uneasy|worried', strong: 'anxious|anxiety|nervous|jittery|on edge' },
  {
    id: 'fearful',
    name: 'Fearful',
    aliases: 'scared|afraid|fear|fearful|spooked|terrified|panicked|panicking|panic|scared out|scared out of it|scared me out|shook out|shook me out|shaken out|got shook|spooked out',
    strong: 'scared|afraid|fearful|spooked|terrified|panicked|panicking|scared out|scared out of it|scared me out|shook me out|shaken out|got shook|spooked out'
  },
  {
    id: 'hesitant',
    name: 'Hesitant',
    aliases: 'hesitant|hesitated|hesitation|hesitating|hesitate|froze|second guessed|second guessing|second guess|doubted|doubting|self doubt|selfdoubt|self doubting|doubting myself|doubted myself|doubt myself|doubt in myself|unsure|unsure of myself|not sure of myself|unconfident',
    strong: 'hesitant|hesitated|hesitation|hesitating|second guessed|second guessing|second guess|self doubt|selfdoubt|self doubting|doubting myself|doubted myself|doubt myself|doubt in myself|unsure of myself|not sure of myself|unconfident'
  },
  { id: 'fomo', name: 'FOMO', aliases: "fomo|fomoed|fomo'd|fomod|fear of missing out", strong: "fomo|fomoed|fomo'd|fomod|fear of missing out" },
  { id: 'greedy', name: 'Greedy', aliases: 'greedy|greed|got greedy', strong: 'greedy|got greedy' },
  {
    id: 'impatient',
    name: 'Impatient',
    // Late or rushed for reasons outside the chart lives here too: "rushed" always did, and one idea keeps one home.
    aliases: "impatient|impatience|antsy|couldn't wait|rushed|rushing|in a rush|in a hurry|woke up late|waking up late|woken up late|got up late|overslept|late to the desk|late to my desk|running late",
    strong: 'impatient|impatience|antsy|in a hurry|woke up late|waking up late|woken up late|got up late|overslept|late to the desk|late to my desk|running late'
  },
  {
    id: 'impulsive',
    name: 'Impulsive',
    aliases: 'impulsive|impulsively|impulse|on impulse|impulsion|adrenaline|adrenaline rush|itchy|itchy finger|itchy fingers|trigger happy',
    strong: 'on impulse|impulsively|adrenaline|adrenaline rush|itchy|itchy finger|itchy fingers|trigger happy'
  },
  { id: 'frustrated', name: 'Frustrated', aliases: 'frustrated|frustrating|frustration|annoyed|irritated', strong: 'frustrated|frustration|annoyed|irritated' },
  { id: 'angry', name: 'Angry / tilted', aliases: 'angry|anger|mad|furious|rage|raging|pissed|pissed off|livid|tilted|tilt|on tilt|tilting', strong: 'angry|anger|furious|pissed|pissed off|livid|tilted|on tilt|tilting' },
  { id: 'bored', name: 'Bored', aliases: 'bored|boredom', strong: 'bored|boredom' },
  { id: 'tired', name: 'Tired', aliases: "tired|exhausted|sleepy|drained|no sleep|didn't sleep|barely slept|no energy|burnt out|burned out", strong: "exhausted|no sleep|didn't sleep|barely slept" },
  { id: 'distracted', name: 'Distracted', aliases: "distracted|distraction|couldn't focus|can't focus|unfocused", strong: "distracted|couldn't focus|can't focus|unfocused" },
  { id: 'overconfident', name: 'Overconfident', aliases: 'overconfident|cocky|invincible', strong: 'overconfident|cocky' },
  { id: 'euphoric', name: 'Euphoric', aliases: 'euphoric|euphoria|hyped|ecstatic|on cloud nine', strong: 'euphoric|euphoria|ecstatic|on cloud nine' },
  { id: 'stressed', name: 'Stressed', aliases: 'stressed|stress|stressful|overwhelmed', strong: 'stressed|overwhelmed' },
  { id: 'relieved', name: 'Relieved', aliases: 'relieved|relief', strong: 'relieved' },
  { id: 'proud', name: 'Proud', aliases: 'proud', strong: 'proud' },
  { id: 'disappointed', name: 'Disappointed', aliases: 'disappointed|disappointing|bummed|gutted|upset', strong: 'disappointed|bummed|gutted' }
]
/** "slept 4 hours", "3 hrs of sleep": this many hours or fewer is short sleep, read as the state with this id. */
export const SHORT_SLEEP = { state: 'tired', hours: 5, verbs: 'slept|sleep', hourNouns: 'hour|hours|hr|hrs', between: 'only|like|maybe|about|around|for|just|barely' }
/**
 * Ways of speaking that point at a state without naming it ("happy with it" is close to proud,
 * "feels unreal" to euphoric): the state with that id is offered, never filled.
 */
export const MINDSET_MAYBE: Record<string, string> = {
  proud: 'happy with it|happy with that|happy with this one|happy with how|happy with my|happy with the',
  euphoric: 'feels unreal|felt unreal|feeling unreal|feels amazing|felt amazing|on top of the world',
  frustrated: 'annoying|so annoying|was annoying|super annoying'
}
/**
 * The lack of a state is another state: "wasnt confident", "no confidence", "lost my confidence" are
 * Hesitant. Read for every one-word spelling of the state lacked, after one of LACK_LEADS, with at
 * most one of LACK_BETWEEN in between ("wasnt that confident"), or before one of LACK_TAILS. Only
 * when his lists hold both states.
 */
export const MINDSET_LACK: Record<string, string> = { confident: 'hesitant' }
export const LACK_LEADS = "not|wasn't|weren't|isn't|ain't|never|no|zero|little|low|lost|lacked|lacking|lack of|without|didn't feel|don't feel|not feeling|wasn't feeling"
export const LACK_BETWEEN = 'very|that|too|so|super|all|any|much|as|fully|really|my|the|real|feeling'
/** ... and the same said after it: "my confidence was low", "confidence took a hit". */
export const LACK_TAILS = "was low|was gone|was shot|was shaky|was lacking|was not there|wasn't there|took a hit|dropped|left me"

/**
 * A feeling he acted out of needs no "i felt": "took it out of anger", "from pure impulse", "on tilt".
 * Before the state word, with at most one of FEELING_FRAME_BETWEEN in between.
 */
export const FEELING_FRAME_PREV = 'out of|from|because of|due to|driven by'
export const FEELING_FRAME_BETWEEN = 'pure|sheer|my|some|the|just|i|straight|total|all|that'
/**
 * A word that is no word, one or two letters off a state word and as close to other real words
 * ("scard": scared, scar, card), is the state word only where a feeling is named: after one of
 * these, or joined by "and" to a state word.
 */
export const FEELING_SLOT_PREV = 'of|from|felt|feel|feeling|got|getting|pure'
/** Straight after a state word these say it is the market's, not his: "impulsive move", "calm tape", "panic selling". */
export const MARKET_NEXT = 'move|moves|leg|legs|candle|candles|wave|waves|push|rally|selloff|drop|pump|dump|price|price action|pa|tape|sellers|buyers'
/** These state words also name a move on the chart: after one of `prev` they do ("i saw the impulse", "a bullish impulsive leg"), unless his own doing follows ("an impulse entry"). */
export const MARKET_SENSE = { words: 'impulse|impulsive|impulsion|rush|panic', prev: 'the|an|a|that|this|another|big|strong|huge|nice|clean|bullish|bearish|first|second|initial|same|one|each|every' }
/** Whole phrases in which a state word is the market's: read from the state word on. */
export const MARKET_PHRASES = 'panic selling|panic buying|panic sell|panic sold|panic bought|fear and greed|greed index'
/** Straight after a feeling word these are his own doing, so the feeling is his: "patient entry for once", "impatient exit". */
export const OWN_ACT_NEXT = 'entry|entries|execution|exit|exits|trade|trading|management'
/** Words that say the feeling is the trader's own: "i was calm", "felt patient", "my patience". */
export const EXPERIENCER = "i|i'm|im|i've|ive|felt|feel|feeling|feelings|mentally|emotionally|mindset|myself|me|my|head|mind|mood|stayed|kept|got|was|am|been|being|remained|waited|sat|woke"
/** A clause about these is about the market, not the trader: "price was calm". */
export const MARKET_SUBJECTS = 'price|market|markets|nq|es|mnq|mes|candle|candles|algo|algos|volume|volatility|chart|tape|session|london|asia|ny'
/** A feeling said of these is theirs, not his: "sellers got scared", "everyone was greedy". */
export const OTHER_FEELERS = 'sellers|buyers|bulls|bears|longs|shorts|retail|everyone|everybody|they|traders|people|guys|chat|twitter|discord'
/** "nervous after yesterday", "tilted since monday": the cue points at another day, not at a moment of this trade. */
export const PHASE_NOT_NEXT = "yesterday|yesterday's|last|monday|tuesday|wednesday|thursday|friday|saturday|sunday"
export const PHASE_CUES = {
  before: 'before|beforehand|going in|going into|coming in|coming into|woke up|premarket|pre market|pre trade|start of|started the day|at the start|into the open|walking in',
  during: 'during|in the trade|while|when it|as it|holding|in drawdown|mid trade|once in|in it|watching it',
  after: 'after|afterwards|afterward|now|rn|end of day|eod|at the end|later|post trade|since then|walked away|once it hit|when it hit'
}

export const DEFAULT_MISTAKES: ListItem[] = [
  { id: 'chased', name: 'Chased', aliases: 'chased|chasing|chase|chased it|chasing price' },
  { id: 'early-entry', name: 'Entered early', aliases: "too early|early entry|entered early|got in early|jumped in|jumped the gun|front ran|front run|didn't wait for confirmation" },
  { id: 'late-entry', name: 'Entered late', aliases: 'too late|late entry|entered late|got in late' },
  { id: 'fomo-entry', name: 'FOMO entry', aliases: "fomo entry|fomoed in|fomo'd in|fomod in|fomoed into|fomo'd into|fomo trade|fomo long|fomo short" },
  { id: 'revenge', name: 'Revenge trade', aliases: 'revenge|revenge trade|revenge traded|revenge trading|revenge trades|revenge entry|win it back|make it back|get it back|make it all back|get it all back|making it back|getting it back|get my money back' },
  { id: 'overtraded', name: 'Overtraded', aliases: "overtraded|overtrading|overtrade|too many trades|kept trading|couldn't stop trading" },
  { id: 'oversized', name: 'Oversized', aliases: 'oversized|oversize|oversizing|too big|too much size|too many contracts|size was too big|too heavy|doubled size|doubled my size' },
  {
    id: 'moved-stop',
    name: 'Moved stop',
    aliases: 'moved my stop|moved stop|moved the stop|widened my stop|widened stop|widened the stop|pulled my stop|pulled stop|pulled the stop|moving my stop|removed my stop|took my stop off|move my stop|move the stop|move stop'
  },
  { id: 'no-stop', name: 'No stop', aliases: "no stop|no sl|without a stop|no stop loss|didn't have a stop|didn't use a stop|didn't set a stop" },
  {
    id: 'cut-early',
    name: 'Cut winner early',
    aliases: 'cut it early|cut early|closed early|closed too early|exited early|exited too early|got out early|got out too early|took profit too early|took profits too early|paper hands|paperhanded|cut my winner|cut the winner|left money on the table'
  },
  { id: 'held-loser', name: 'Held a loser', aliases: "held too long|held on too long|held and hoped|didn't cut|didn't cut it|let it run against me" },
  { id: 'against-bias', name: 'Against bias', aliases: 'against my bias|against bias|against the bias|counter trend|countertrend|against the trend|against htf|against the htf|ignored the htf|ignored htf|ignored my bias|ignored the bias|ignored the daily' },
  { id: 'traded-news', name: 'Traded news', aliases: 'traded news|traded the news|traded through news|into news|during news|during cpi|during fomc|during nfp|traded cpi|traded fomc|traded nfp' },
  { id: 'no-plan', name: 'No plan', aliases: 'no plan|random trade|gambled|gambling|yolo|yoloed|for no reason|forced it|forced a trade|forcing trades|forcing it' },
  { id: 'missed-entry', name: 'Missed entry', aliases: "missed my entry|missed the entry|missed entry|didn't pull the trigger|couldn't pull the trigger" },
  { id: 'broke-limit', name: 'Broke loss limit', aliases: 'hit my daily loss|hit daily loss|hit max loss|blew the account|blew my account|blew an account|blown account|blew up|blown up|blew it up' }
]
/**
 * Said of a trade, these are a mistake only sometimes ("sized up" can be the plan): the mistake
 * with that id is offered, never filled.
 */
export const MISTAKE_MAYBE: Record<string, string> = {
  oversized: 'sized up|sizing up|upped size|upped my size|upped the size|went heavier|bigger size|added size',
  'no-plan': "no confluence|zero confluence|no real reason|idk why i took|don't know why i took|dont know why i took|no idea why i took"
}
/** "forced 3 trades", "forcing a few entries": trades that were not there (the "No plan" mistake). */
export const FORCE_VERBS = 'forced|forcing|force'
export const FORCE_BETWEEN = 'a|an|the|some|few|couple|more|another|my|these|those|of|bad|dumb'
/**
 * Wished for afterwards ("should have held", "if i had just let it run"): the mistake with that id is
 * the thing not done. Offered, never filled. Not before REGRET_NOT_NEXT ("should have held off").
 */
export const MISTAKE_REGRET_NOT: Record<string, string> = {
  'cut-early': 'held|held it|held on|held longer|held the runner|let it run|let it ride|let it play out|stayed in|trusted it|trusted the trade'
}
export const REGRET_NOT_NEXT = 'off|back|my|the|a|for|until|til|till|out'
/** "moved stop to be": managing the trade, not the mistake. A stop-out told after it is breakeven, unless a loss is told in figures. */
export const STOP_TO_BE = 'to be|to breakeven|to break even|to b/e|to entry|up to be|to my entry'
/**
 * An R said as the point where the trade was managed, not its result: after one of `prev`
 * ("trailed my stop to be after 1r", "once 2r"), or after "at" when the stop was moved (`verbs`)
 * to one of `movedTo` just before ("moved to be at 1r").
 */
export const R_MANAGED = {
  prev: 'after|once|past|beyond',
  movedTo: 'be|breakeven|entry|b/e',
  verbs: 'moved|move|moving|trailed|trail|trailing|put|dragged|pulled|bumped'
}

/** A rule a new journal starts with. The reader only needs `id`, `text` and `aliases`. */
export interface DefaultRule extends RuleItem {
  /** A rule the app can answer itself (see `Rule.auto` in the data contract). */
  auto: 'time-window' | 'with-bias' | null
  /** Only active rules are put on new entries, and only those are read. */
  active: boolean
}

export const DEFAULT_RULES: DefaultRule[] = [
  { id: 'sweep-first', text: 'Liquidity swept first', auto: null, active: true },
  { id: 'killzone', text: 'Waited for the killzone', auto: null, active: true },
  { id: 'htf-bias', text: 'HTF bias aligned', auto: 'with-bias', active: true },
  { id: 'risk-planned', text: 'Risk as planned', auto: null, active: true },
  { id: 'no-move-stop', text: 'Did not move the stop', auto: null, active: true },
  // Answered from the In time once the trader has set his hours; switched off until then.
  { id: 'time-window', text: 'Inside my time window', auto: 'time-window', active: false }
]
/** Word -> concept, so a rule and a sentence meet whatever form the word takes. */
export const RULE_CONCEPTS: Record<string, string> = {
  wait: 'wait|waited|waiting|patient|patiently',
  killzone: 'killzone|killzones|kz|lokz|nykz',
  sweep: 'sweep|sweeps|swept|sweeped|sweeping|raid|raided|purge|purged|liquidity|liq',
  bias: 'bias',
  htf: 'htf|daily|weekly|higher timeframe',
  align: 'aligned|align|alignment|line',
  risk: 'risk|risked|risking|size|sized|sizing',
  plan: 'planned|plan|usual|normal',
  move: 'move|moved|moving|widen|widened|widening|pulled|pull|touch|touched|touching',
  stop: 'stop|sl|stoploss',
  chase: 'chase|chased|chasing',
  revenge: 'revenge',
  news: 'news|cpi|fomc|nfp|ppi',
  overtrade: 'overtrade|overtraded|overtrading',
  mss: 'mss|choch|cisd|bos',
  confirm: 'confirmation|confirm|confirmed',
  trade: 'trade|trades|traded|trading|entry|entries|enter|entered',
  first: 'first|opening',
  minute: 'min|mins|minute|minutes',
  loss: 'loss|losses|loser|losers',
  lunch: 'lunch',
  fomo: "fomo|fomoed|fomo'd"
}
/** "broke my rule about waiting for the killzone": the rule named after it was broken; "kept my rule about ..." followed. */
export const RULE_BROKEN_VERBS = 'broke|broken|break|breaking|violated|ignored|disrespected'
export const RULE_KEPT_VERBS = 'followed|kept|respected|honored|obeyed'
export const RULE_OWNERS = 'my|the|a|that|another|own'
/** In a rule's text these make it a rule about NOT doing something. */
export const RULE_NEGATORS = "no|not|never|don't|dont|didn't|didnt|did not|without|avoid|avoided"
/** Rule words that carry no meaning of their own. */
export const RULE_STOPWORDS = 'the|a|an|my|to|for|of|as|i|is|was|be|in|on|at|and|or|did|do|it|that|this|with|before|after|only|always|every|any|all|when|then|than|into|out|up|down|have|has|had|take|took|taking|get|got|per|day|made|make'

export const OUTCOME = {
  win: "hit it|winner|won|win|tp hit|hit tp|hit my tp|hit target|hit my target|target hit|hit the target|full tp|took profit|took profits|tp'd|tpd|tped|tp'ed|paid|printed|banked|worked|worked out|played out|green|closed green|hit tp1|tp1 hit|tp2 hit|hit tp2|ran to target|ran to tp|reached target",
  loss: "stopped out|got stopped|was stopped|stopped for|stopped on|stop hit|hit my stop|hit stop|hit the stop|sl hit|hit sl|full stop|loser|loss|lost|took the l|took an l|took a l|didn't work|red|closed red|full loss|stop out|stopout|wicked out|got wicked out|tagged my stop|tagged the stop|stopped me|stopped me out",
  breakeven:
    "breakeven|break even|b/e|got out even|out even|closed it even|got out flat|scratch|scratched|stopped out at be|stopped at be|stopped out at breakeven|stopped at breakeven|got stopped at be|got stopped out at be|stopped out be|got out at be|out at be|closed at be|be trade|went be|ended be|be'd|at be|at breakeven|for be|stopped at entry|got stopped at entry|stopped out at entry|got stopped out at entry|stopped at my entry|out at entry|closed at entry|out for nothing|be stop hit|be stop got hit|be stop was hit|be stop got tagged|be stop tagged|be stop got taken|be stop got ran|breakeven stop hit|breakeven stop got hit|b/e stop hit|stopped be|hit my be stop|hit be stop|hit the be stop|be stop out|be stopped me out"
}
/** What "lost the ...", "won my ..." is a trade's result of. Any other thing he lost or won is no trade: "lost my notes", "won the football pool". */
export const RESULT_OF = 'trade|trades|long|longs|short|shorts|scalp|scalps|one|ones|first|second|third|1st|2nd|3rd|last|next|other|others|session|day|week|month|morning|afternoon|open|am|pm|battle|fight|half|rest|runner|most|money|cash|profit|profits|gains|gain|points|pts|ticks|r|rs|same|exact|setup|entry|re-entry|reentry|both|two|three|amount|bit|lot|little|ass|shirt|bucks|few|couple|full|max|daily|minimum|usual|other'
/** "green candle", "red folder", "win rate", "loss limit": not how the trade went. */
export const NOT_OUTCOME_NEXT = 'candle|candles|folder|news|rate|limit|day|days|week|on|streak|line|zone'
export const NOT_OUTCOME_PREV = 'daily|max|weekly|trailing|a|the'
/** "be on the first one", "loss on the second": a result told of one trade among several. Words that may follow "on". */
export const RESULT_ON_NEXT = 'the first|the second|the third|the last|the other|the next|first|second|third|that one|this one|it|both'
/** "stop at be", "sl now at breakeven": where the stop sits on a trade still open, not how it ended. Words that may stand between. */
export const STOP_AT_BE_BETWEEN = 'is|was|now|still|sitting|sits|set|moved|trailed|up|down|my|the|already|locked|parked'
/** A breakeven phrase made only of these says a place ("at be"), with no verb of ending in it. */
export const BE_PLACE_WORDS = 'at|to|for|be|breakeven|break|even|b/e'
/** Before "a win" / "a loss" these make it a way of speaking, not a result: "which is a win", "call it a win". */
export const FIGURATIVE_RESULT_PREV = "which is|which was|that's|thats|that is|as|call it|calling it|counts as|count as|count that as|take that as|taking that as|in itself"
/**
 * One trade taken off in two halves: "took half off at 1r and let the rest run to 3r". The first
 * word stands before the first R, one of the second before the other.
 */
export const PARTIAL_HALF = { first: 'half', rest: 'rest|runner|runners|remainder|half|other' }
/**
 * A part taken off in profit (`profit`), then the rest (`rest`): "got tp1 then be on the runner",
 * "took partials at 2r and the runner got stopped at entry" are a win (offered); "took half at 1r
 * then the rest got stopped out" leaves both the result and its R unsaid.
 */
export const PARTIAL_REST = { profit: 'tp1|partial|partials|half|trimmed|trim|scaled', rest: 'rest|runner|runners|remainder' }
/** "out at +1.8r when it tagged the asia high": after an exit, these lead in the level it was taken off at, which is no sweep before the entry. */
export const EXIT_LEVEL_LINKS = 'when|once|as|until|til|till|where'
/** ...unless "then" leads the link in, or one of these follows: "got out, then when it swept the low i re entered" (a sweep before the next entry). "re" counts before entered or entry. */
export const REENTRY_WORDS = 'reentered|re-entered|reentry|re-entry|re|rentered'
/**
 * "entered early on the 2022 model before the mss even printed": a structure after `prev` is no
 * reason for the entry when one of `next` follows it, or one of `entry` stands earlier in the clause.
 * "swept the low before the mss" keeps both.
 */
/** "expected a sweep but it kept going": looked for, and the "but" says it did not come. Not a confluence of the trade. */
export const CONFLUENCE_EXPECTED = { prev: 'anticipated|anticipating|expected|expecting|hoped|hoping|wanted|waiting|waited', between: 'the|a|an|another|for|some|that|more|to|see', next: 'but|though|however|instead|yet' }
export const CONFLUENCE_NOT_YET = {
  prev: 'before',
  next: 'even|printed|formed|confirmed|closed|showed|happened|came|shifted|appeared|printing|forming|confirming|was|had|did|could',
  entry: 'entered|entry|jumped|hopped|aped|chased|got in|went in|early|front-ran|frontran'
}
/**
 * The plan said as a ratio and then said to have come in: "rr was 1 to 3 on this one and i actually
 * got it". The ratio alone is never a result; with one of `got` after it in the sentence, a win of
 * that many R is offered.
 */
export const PLANNED_RR = {
  words: 'rr|r:r|r/r|risk reward|risk to reward',
  between: 'was|is|of|at|about|like|a|around|the|on|this|one|trade',
  got: 'got it|got all of it|got the full|got the whole|got the full thing|hit it|it hit|got there|it delivered|it paid|got paid in full|took it all|it got there|caught all of it|caught the whole'
}
/** Said of the day, not of one trade. */
export const DAY_RESULT = 'green day|red day|green on the day|red on the day|green week|red week'

/** A burst of trades told together. */
export const RUN_PHRASES =
  'hit a few|lost a few|won a few|won some|lost some|few winners|few losers|couple winners|couple losers|all scalps|a pull|per trade|each trade|every trade|each time|per pull|mixed bag|few trades|bunch of trades|several trades|multiple trades|some scalps|few scalps|bunch of scalps|a few scalps|couple scalps|couple trades|re entered|re-entered|reentered|second entry|second trade|third trade|2nd entry|2nd trade|another one|second attempt|second try|second one|third one|first one|first trade|first entry|first time|second time'
export const TRADE_NOUNS = 'trade|trades|scalp|scalps|entries|positions|position|attempts|attempt|tries|shots|pulls|setups'
/** After "2 trade(s)" these make it a limit he set himself, not a count of trades taken: "my 2 trade max". */
export const TRADE_LIMIT_NEXT = 'max|maximum|limit|cap|rule'
/** After a bare number these make it the size of each trade: "10 a pull". */
export const PER_TRADE_NEXT = 'a pull|per pull|a trade|per trade|each trade|every trade|each time|a pop|a clip'
/** Direction words in the plural count trades: "took 2 longs", "3 shorts". */
export const DIRECTION_PLURALS = 'longs|shorts'
export const CONTRACT_NOUNS = 'contract|contracts|con|cons|car|cars|lot|lots|micro|micros|mini|minis'
export const ACCOUNT_NOUNS = 'account|accounts|acct|accts|acc|accs'
export const WIN_NOUNS = 'win|wins|winner|winners|w|ws'
export const LOSS_NOUNS = 'loss|losses|loser|losers|l|ls|stopouts|stops'
export const BE_NOUNS = 'breakeven|breakevens|be|scratches|scratch'
export const POINT_NOUNS = 'pt|pts|point|points|handle|handles'
export const TICK_NOUNS = 'tick|ticks'
/** Between a count and what it counts: "2 quick losses", "3 small wins", "two nq shorts" (a market may stand there too). */
export const COUNT_ADJECTIVES = 'quick|small|tiny|big|full|straight|clean|nice|solid|easy|dumb|stupid|bad|ugly|good|consecutive|little|separate|different'
export const NUMBER_WORDS = byWord<number>({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, both: 2, couple: 2 })

export const ACCOUNT_KINDS: Record<AccountKind, string> = {
  evaluation: 'eval|evals|evaluation|evaluations|combine|combines|challenge|challenges',
  funded: 'funded|pa|pas|performance account|performance accounts|xfa|xfas|live funded',
  personal: 'personal|my own account|cash account|own money',
  sim: 'sim|demo|paper|practice'
}
/** Firms as traders call them; a firm in the trader's own account list always counts under its own name too. */
export const FIRM_ALIASES: Record<string, string> = {
  apex: 'apex|apex trader funding|atf',
  topstep: 'topstep|tst|topstepx',
  'my funded futures': 'my funded futures|mffu|mff',
  'take profit trader': 'take profit trader|tpt',
  tradeify: 'tradeify',
  lucid: 'lucid|lucid trading',
  bulenox: 'bulenox',
  'alpha futures': 'alpha futures|alpha',
  'elite trader funding': 'elite trader funding|etf',
  fundednext: 'fundednext|funded next',
  tradovate: 'tradovate'
}

// ---------------------------------------------------------------- cue words around numbers

export const ENTRY_CUES = 'entered|enter|entry|filled|fill|bought|sold|avg|average|in|took|got|longed|shorted|long|short|longs|shorts|reentered|re-entered|chased|jumped|hopped'
export const EXIT_CUES = 'out|exit|exited|closed|covered|trimmed|flattened|stopped|profit|profits'
export const STOP_CUES = 'stop|sl|stoploss|invalidation'
export const TARGET_CUES = 'tp|tp1|tp2|tp3|target|targets|tgt|targeting|targeted|aiming|aimed'
export const MONEY_UP = 'up|made|profit|gained|banked|netted|net|green|won|plus|pocketed|earned|secured|bagged|booked|collected|scored|snagged'
export const MONEY_DOWN = 'down|lost|loss|red|minus|gave|cost|lose|donated|bled|torched|burned|burnt'
export const MONEY_NEUTRAL = 'pnl|p&l|p/l|total|result|finished|ended|closed|for'
/** Dollars that are not the result of the trade. */
/** After an amount these make it the running total of a longer stretch, not this entry's result: "up 2100 on the week". */
/** Last after an amount or an R, it is of a trade before or after the one he tells: "gave back 200 before that". */
export const OTHER_TIME_NEXT = 'before that|before this|before it|before then|beforehand|earlier|after that|after this'
export const MONEY_PERIOD_NEXT = 'on the week|for the week|this week|on the month|for the month|this month|on the year|for the year|this year|wtd|mtd|ytd|all time|overall this'
/** The same said before it, up to five words back and with no word for the day between: "week total is +2400", "on the month im up 3k". */
export const MONEY_PERIOD_PREV = 'week|weekly|month|monthly|year|yearly|wtd|mtd|ytd|lifetime'
/** "first win this week made 300", "best trade this month": "this <period>" after one of these only says which trade. */
export const MONEY_PERIOD_OWNER = 'win|winner|trade|dub|w|green|one|scalp|long|short|trades|wins'
/** "the 150k is up 2k", "my eval's now up 3k": an account, these, then up or down: where the account stands, not this trade's result. */
export const ACCOUNT_STANDING_VERBS = "is|was|now|sits|sitting|at|still|currently|'s|are|were|stands|standing|already"

/** Straight before an amount these say where he stands, not what this trade made: "im at +800 on the eval after this one". */
export const SELF_STANDING_PREV = "i'm at|im at|i am at|sitting at|i'm now at|im now at|now at|currently at|i'm up to|im up to|i'm down to|im down to|back to|back at|that puts me at|puts me at|brings me to|that's me at"
/** After an amount these say it is this trade's own result: "+100 on the trade". */
export const MONEY_TRADE_NEXT = 'on the trade|on that trade|on this trade|on this one|on that one|on it|for the trade|on the position'
export const MONEY_DAY_WORDS = 'today|day|session|trade|morning|afternoon'
/** Earlier in the clause of an amount these make it the price of something bought: "bought a new 100k eval for 150 bucks". */
export const PURCHASE_VERBS = 'bought|purchased|spent|renewed|subscribed|buying|ordered'
export const NOT_PNL = 'balance|drawdown|dd|limit|need|needed|away|pass|passing|payout|payouts|buffer|trailing|threshold|withdraw|withdrew|withdrawal|target|goal|fee|fees|comms|commission|commissions|reset|account|max'
/**
 * The same said after the amount: "$1500 payout", "800 from the trailing dd", "500 away from passing".
 * Only the words of NOT_PNL_BETWEEN may stand between the amount and one of these.
 */
export const NOT_PNL_AFTER = 'payout|payouts|drawdown|dd|buffer|withdrawal|withdrawals|fee|fees|commission|commissions|comms|reset|resets|away|threshold|balance|limit|cushion|short of'
export const NOT_PNL_BETWEEN = 'from|the|of|in|a|an|my|to|left|until|til|till|trailing|max|daily|weekly|on|for|is|as|first|second|next|in fees|more'
/** After "<kind> <account>" verbs like these tell what became of the account, not that the trade was on it: "passed my apex eval". */
export const ACCOUNT_EVENT_PREV = 'passed|passing|pass|failed|failing|blew|blown|reset|resetting|bought|purchased|started|activated|busted|breached'
/** Next to a firm or an account these say money moved out of it, which is no trade: "payout from topstep". */
export const ACCOUNT_PAYOUT_WORDS = 'payout|payouts|withdrawal|withdrawals|withdrew|withdraw|paid out|cashed out'
/**
 * An account that did not take the trade (a leg with a status), read in the clause that names it.
 * copier-missed: the copier with a failure as typed ("the copier missed eval 2") or an act of it
 * denied ("copier didn't fire on eval 3"), or a copy denied with no copier named ("eval 3 didn't
 * copy", "failed to copy to PA2"). skipped: a skip verb as typed before the account ("skipped PA2"),
 * a leave verb with out or off ("left the topstep out", "took PA1 off"), or a take verb denied
 * before "on" ("didn't take it on the personal"). Said almost, wished or planned, none of these
 * counts ("almost skipped it", "should have skipped PA2", "next time skip PA2"). The copier, a
 * copy and a skip verb are sure words: with an account named outright the leg is filled; the
 * leave and take wordings, and accounts told by a kind or a firm, are offered.
 */
export const LEG_STATUS = {
  copier: 'copier|copiers|copytrader|replicator|tradesyncer|syncer',
  copierFailed: 'missed|miss|failed|skipped|glitched|bugged|lagged|dropped',
  copierActs: 'fire|fired|work|worked|copy|copied|pick|picked|catch|caught|trigger|triggered|send|sent|take|took|go|went|fill|filled|place|placed|execute|executed|connect|connected|mirror|mirrored',
  copyVerbs: 'copy|copied|mirror|mirrored|sync|synced|replicate|replicated',
  skipVerbs: 'skipped|skip|skipping|excluded|exclude|benched',
  leaveVerbs: 'left|leave|leaving|kept|keep|sat|took|turned|had',
  leaveParticles: 'out|off',
  takeVerbs: 'take|took|taken|trade|traded|run|ran|put|place|placed|enter|entered',
  /** All that may stand between those words and the account (besides other accounts): "didn't take it on the personal". */
  between: "on|to|for|the|my|over|onto|into|it|at|didn't|did|not|never|wasn't|was|this|that|a|and|or|both|either|even|again|also|copy|fire|work|go|out|off"
}
export const RISK_CUES = 'risk|risked|risking'
export const SIZE_CUES = 'size|sized|sizing'
/** Said as done, the size changed while in the trade ("added at 6068", "3 micros then 6 after the add"): the size is offered, with the other as a choice. */
export const SIZE_ADDED = 'added|add|adding|doubled|scaled|averaged|pyramided'
export const TIME_PREV = 'at|around|by|til|till|until|before|after|from|about|like'
/** Straight after a clock-shaped number these make it the time of getting in or out: "1345 entry at 21705". */
export const TIME_OF_NEXT = { entry: 'entry|entered|fill|filled', exit: 'exit|exited' }
/** Of these, the ones that say when something was done ("shorted ... around 145"), not what it came before or after. */
export const TIME_AT = 'at|around|about|like'
/** After a clock-shaped number these make it a moment of the day being talked about ("the 930 opening range", "the 10 candle"), never a price or the time in. */
export const CLOCK_NOUNS = 'open|opening|news|cpi|fomc|nfp|ppi|pce|candle|close|macro|bell|orb|range|high|highs|low|lows|session|killzone|kz'
/** A price cue said after its number: "had 21480 as target", "6096 was my stop". Words that may stand between. */
export const CUE_AFTER_BETWEEN = 'as|was|is|for|my|the|a|first|final|main|original'
/** Words a cue may be separated from its number by: "stop was at 6096". */
export const CUE_FILLERS = 'the|a|an|my|was|is|at|around|about|like|right|of|to|just|roughly|approx|were|be|near|exactly|set|placed|sitting|sat|still|were|it|its|price|level|for|on|up|down|back|below|above|under|over|behind|past|into|another|by|more|only|like|maybe|almost|nearly|roughly|anyway|again|there|here|finally|instead|from|then|early|late'
/** Between a stop and its level these say the stop is only near it: "stop above the high at 6095". */
export const RELATIONAL = 'above|below|under|over|behind|past|beyond|near'
export const LEVEL_NOUNS = 'high|highs|low|lows|open|opening|gap|level|levels|draw|eq|midpoint|wick|wicks|close|range|swing|area|zone|array|line|block|imbalance'
export const NARRATIVE_VERBS = 'swept|tapped|rejected|reversed|bounced|opened|wicked|filled|respected|held|broke|touched|mitigated|rebalanced|printed|formed|created|made|left|rallied|dumped|raided|taken|hit'
export const MOVE_VERBS = 'ran|worked|went|pushed|dropped|moved|rallied|traded|came|ripped|flew|sold|melted|ran'
export const TRADE_VERBS =
  'took|take|taking|entered|enter|traded|trading|scalped|scalping|shorted|longed|bought|sold|got|went|opened|caught|sent|jumped|hopped|reentered|re-entered|trade|trades|long|short|longs|shorts|entry|filled'

// ---------------------------------------------------------------- negation, hedging, plans (after NegEx / ConText)

/**
 * Contain a trigger word but are not one. They take precedence over every trigger. Among them a late
 * log ("forgot to log wednesday:", "didnt log this yesterday"): what follows is the trade, and its day is read.
 */
export const PSEUDO_TRIGGERS =
  "actually no|no actually|wait no|no wait|no sorry|not only|no doubt|not gonna lie|no cap|no joke|no wonder|no matter|can't complain|can't wait|nothing but|no brainer|not bad|no way|no shit|no lie|no kidding|not gonna front|not gonna cap|not gon lie|not gonna sugarcoat it|not gonna sugarcoat|if anything|if i remember right|if i remember correctly|if i remember|if i recall|if memory serves|if i'm honest|if im honest|if i'm being honest|if im being honest|as if|what if|even if|would do again|could not be happier|couldn't be happier|no more|not even mad|forgot to log|forgot to add this|forgot to add it|forgot to add that|forgot to add the trade|forgot to add my trade|forgot to put this|forgot to put it|forgot to put that|forgot to put in this|forgot to put in my trade|forgot to put in the trade|forgot to journal|forgot to write|forgot to enter|forgot to post|forgot to record|forgot to note|didn't log|didn't get to log|never logged|never got to log|didn't journal|late log|logging late|logging this late"
/** Negation that reaches forward to the end of the clause (at most six words). */
export const NEG_FORWARD =
  "didn't|did not|don't|do not|doesn't|never|not|wasn't|weren't|isn't|aren't|couldn't|can't|cannot|won't|wouldn't|haven't|hadn't|hasn't|ain't|failed to|forgot to|refused to|avoided|skipped|resisted|zero|nor|neither|instead of|rather than|stopped myself from|held back from|kept myself from|didnt|dont|wasnt|couldnt|cant|wont|havent"
/** Negation that reaches the next three words only. */
export const NEG_SHORT = 'no|without'
/** After the thing they deny: "the sweep never came". Reaches back three words. */
export const NEG_BACKWARD =
  "never came|never happened|never formed|never showed|never did|never filled|didn't come|didn't happen|didn't form|didn't show|didn't trigger|didn't fill|didn't play out|wasn't there|was not there|didn't exist"
/** It did not happen, and the trader wishes it had: "should have waited". */
export const COUNTERFACTUAL =
  "should have|should've|shoulda|should of|could have|could've|coulda|could of|would have|would've|woulda|would of|wish i|wish i'd|if only|supposed to|meant to|had i|if i had|if i'd"
/** It did happen, and the trader wishes it had not: "shouldn't have chased". */
export const COUNTERFACTUAL_NEG =
  "shouldn't have|shouldn't of|shouldn't've|should not have|should never have|shouldnt have|shouldnt of|wish i hadn't|wish i didn't|wish i hadnt|wish i didnt|regret|regretted|dumb of me|stupid of me|my bad for"
/** A plan, a wish or what comes next: not something that happened. Reaches the end of the clause. */
export const HYPOTHETICAL =
  "wanted to|want to|wanna|was going to|was gonna|gonna|going to|will|i'll|would|if|plan|planning|planned|hoping|hopefully|hope|looking for|look for|looking to|waiting for|wait for|waiting on|expect|expecting|expected|anticipate|anticipating|should|need to|needs to|have to|gotta|must|try to|thinking about|thinking of|thought about|considering|considered|tempted|might|may|could|can get|can be|ready to|let's|lets|goal is|goal was|unless|until|til|till"
/**
 * What he only watches: "watching MNQ", "eyeing the NQ short", "stalking the MES short at 7412",
 * "spotted a MES short setup at 7412". An observation is never his execution: what follows in its
 * clause is no trade of his, unless his sentence goes on to say he took one (`took`: "stalking the MES
 * short at 7412 and got filled", "eyeing the MES short at 7412, im in", "was watching the screen when i
 * shorted MES"), or what he watches is the trade he is in (`own`: "watching my short work", "eyeing my
 * tp on the MES short", "watching the MES short from 7412 hit my target"): then the words read as
 * before. What he watched ends at "and" or "then" before a side and its number ("watching the 5m and
 * short from 7412"). Both readers read it (reader/read.ts, dayreader/scan.ts).
 *   words  the words he watches with
 *   took   besides the words of a trade he took (EXECUTED), these say he is in what he watched
 *   own    after "my", these are his own position or its orders
 *   manage words of managing the trade he is in, said "on the short" or "for tp" ("watching for the
 *          target on the short", "eyeing 6913 for tp")
 */
export const WATCHING = {
  words: 'watching|eyeing|eying|stalking|watched|eyed|stalked|saw|spotted|noticed|looking at|keeping an eye on|keep an eye on|kept an eye on|alert set for|alert at|alerts at|set an alert at|set alert at',
  took: "i'm in|im in|in it|got the fill|got it|hit it|got long|got short|in long|in short|got in|got filled|finally in",
  own: 'short|long|position|trade|stop|sl|stoploss|tp|tp1|tp2|target|entry|exit|runner|runners|partials|size',
  manage: 'tp|tp1|tp2|target|targets|stop|sl|stoploss|exit'
}
/** At the head of a sentence, these make all of it a plan or an idea: "idea: short MES at 6915.5", "potential MES short at 6915.5", "on watch: MES short 6915.5". */
export const IDEA_HEADS = 'idea|ideas|plan|plans|potential|possible|on watch|watchlist|watch list|setup idea|trade idea'
/** ... the whole sentence. */
export const HYPOTHETICAL_SENTENCE = 'next time|tomorrow|next week|next session|from now on|going forward|moving forward|in the future|for next time|note to self'
/** It nearly happened. */
export const ALMOST = 'almost|nearly|about to|close to|this close to|on the verge|damn near|urge to|tempted to|was tempted'
/** Said, but not as certain. */
export const HEDGES = "maybe|i think|think|iirc|if i remember right|i reckon|i guess|idk|not sure|probably|prob|prolly|perhaps|possibly|supposedly|i believe|pretty sure|might have|may have|could be|or was it|not 100|so far|for now|still on|still in it|still open"
/** A softener: doubt about a fact ("kinda looked like a breaker"), but only a way of saying a feeling ("kinda nervous"). */
export const SOFTENERS = 'kinda|kind of|sorta|sort of'
/**
 * He takes a number back as he types: "at 21412 actually no 21414", "2 cons, wait no it was 3". After
 * a number, one of `markers` and at most four of `between` lead in the number that replaces it (of the
 * same kind and size): the second is read in the place of the first, which is never filled. "actually"
 * and "sorry" alone count only straight after the number.
 */
export const CORRECTION = {
  markers: "actually no|no actually|wait no|no wait|nah wait|wait|actually|i mean|sorry|correction|scratch that|or rather|my bad|no sorry",
  alone: 'actually|sorry',
  between: "it|was|it's|its|make|that|more|like|no|is|i|had|got|filled|at|in|was"
}
/**
 * A line that puts another right (reading/correction.ts, asked by both readers): "wrong, stop was 7304 not 7340", "typo, out 7317",
 * "scratch that, meant long". `openers`: how it starts. `back`: of them, those that take back a whole trade when another is
 * told after them ("wait no, short 7331 out 7325"). `lead`: words between the opener and the new value.
 */
export const PUTS_RIGHT = {
  openers: 'wrong|sorry|correction|i meant|meant|i meant to say|my bad|my mistake|typo|type o|nvm|nevermind|never mind|scratch that|scratch this|wait no|no wait|nah wait|wait nah|actually no|no actually|oops|whoops|oh wait|fix|edit|i mean',
  back: 'scratch that|scratch this|typo|wait no|no wait|nah wait|wait nah|actually no|no actually|nvm|nevermind|never mind|correction|i meant|i meant to say|i mean',
  /** "Actually no stop on this one", "wait no fill": what there was none of, no line put right. */
  none: 'stop|stops|sl|target|tp|fill|fills|trade|trades|entry|setup|setups|sweep|plan|fvg|reason|confirmation|idea|clue|more',
  lead: 'it|that|this|one|was|is|its|thats|were|be|should|shouldve|been|supposed|the|a|an|i|my|at|of|meant|mean|to|say|actually|like|only|had|got|make|made|really|no|in|on|for|both|just|trade|price|trades|first|second|third|1st|2nd|3rd|last|other|fill|filled|typed|put|wrote|said|both|size|with|had',
  roles: {
    stop: 'stop|stops|sl|stoploss|sl was',
    target: 'target|tgt|tp|targets|tp1',
    exit: 'out|exit|exited|closed|covered|close|cover|sold out|got out',
    entry: 'in|entry|entered|enter|from|filled|fill|got in'
  },
  /** With one of these before it, "X not Y" is what he wishes or plans, and puts nothing right ("shouldve been short not long"), unless it is about the typing. */
  wishes: 'should|shouldve|supposed|be|like|only|make',
  typed: 'said|say|typed|put|wrote',
  /** After the last value they add nothing: "7317 not 7319 lol". */
  tail: 'lol|lmao|smh|tho|though|ugh|sorry|typo|btw|actually|fr|ngl|my|bad|oops',
  /** "Wrong entry, long 7304 out 7299", "my bad read": how the trade was. */
  notAfter: 'entry|entries|exit|exits|size|sizing|read|trade|trades|side|call|idea|decision|move|setup|timing',
  /** "Oops, that was yesterday": the trade told before it is another day's. */
  notToday: 'yesterdays|yesterday|yday|mondays|tuesdays|wednesdays|thursdays|fridays|monday|tuesday|wednesday|thursday|friday|last weeks|last week|the wrong day|wrong day|another day|the other day'
} as const
/** A clause that opens with one of these and then one of QUESTION_SUBJECTS is a question, "?" or not: "was that a breaker idk". */
export const QUESTION_OPENERS = 'was|is|were|are|did|does|do|could|would|am'
export const QUESTION_SUBJECTS = "that|it|this|i|these|those|there"
/** After a hedge these say the doubt was about what came before, not what follows: "idk either way i longed it". */
export const HEDGE_CLOSERS = 'either way|regardless|anyway|anyways|whatever|but'
/** Before a number (or "~6090", "6090ish") these say it is rough: a price or a time said so is offered, never filled. */
export const ROUGH_PREV = 'around|about|roughly|approx|approximately|like|abt|bout|round'
/**
 * A setup he saw and let go, in the words both readers read it from: the entry reader (MISSED and
 * MISSED_TRADING below) and the day reader (dayreader/scan.ts NOT_TAKEN and BACK), so the quick box
 * and the day box cannot read them apart. Written with the apostrophe: the entry reader reads "didnt"
 * so, and the day reader adds the spelling without it.
 *   ahead      what follows in its clause is what he did not take, and the words are about trading by
 *              themselves: "sat out the london long", "never got in on the short at 7412"
 *   aheadOf    the same, but they have to say what was not taken: "passed on the long at 7400",
 *              "skipped the 9:50 short", never "skipped breakfast", "passed on lunch", "stayed out late"
 *   back       with one of `objects` after it, it points back at what was told just before: "saw a long
 *              at 7390 but passed on it", "MES short 6915.5. I didn’t take it.", "skipped that one"
 *   backWhole  these point back by themselves: "saw a long at 7390 and sat it out", "saw a short at 7412
 *              and didnt pull the trigger", "hesitated on the MES short and never got in"
 *   backBare   these point back only when they end their clause ("MES short 6915.5, skipped", "MES short
 *              6915.5 (missed)", "MES short 6915.5. Not taken."); anywhere else they say nothing by
 *              themselves ("missed it by a tick", "not taken personally")
 */
export const LET_GO = {
  ahead:
    "sat out|sat it out|didn't enter|did not enter|didn't get in|did not get in|never got in|never entered|didn't short|did not short|never shorted|didn't long|did not long|never longed|didn't go short|didn't go long|didn't get short|didn't get long|never got short|never got long|didn't get filled|did not get filled|never got filled|wasn't filled|was not filled|no fill|no entry|limit didn't fill|limit did not fill|limit never filled|order didn't fill|order did not fill|order never filled|orders didn't fill|bid didn't fill|offer didn't fill",
  aheadOf: 'passed on|skipped|stayed out|cancelled|canceled',
  back: "didn't take|did not take|never took|passed on|skipped|not to take",
  objects: 'it|that|this|that one|this one|them|those',
  backWhole: "sat it out|sat that one out|sat this one out|sat them out|didn't pull the trigger|did not pull the trigger|never pulled the trigger|never got in|didn't get in|did not get in",
  backBare: "didn't take|did not take|never took|not taken|skipped|missed|missed it|missed that one|missed this one|stayed out|sat out|not taking it"
}
/** Every phrase of LET_GO that points back by itself: each verb of `back` with each of `objects`, and `backWhole`. */
export const LET_GO_BACK: readonly string[] = [...LET_GO.back.split('|').flatMap((verb) => LET_GO.objects.split('|').map((object) => `${verb} ${object}`)), ...LET_GO.backWhole.split('|')]
/**
 * After a cue that points back, words that end what it says: "passed on it tho", "didnt take it bc of
 * news", "skipped it completely", "skipped it out of fear". "again" ends it too ("didnt take it again"),
 * but only in its own sentence: a sentence before was a trade he took ("MES short 6915.5 out 6913.
 * Didnt take it again.").
 */
export const LET_GO_BACK_AFTER = "tho|though|today|again|either|lol|smh|ngl|tbh|because|bc|cause|cuz|due|completely|entirely|totally|altogether|deliberately|intentionally|purposely|on purpose|out of|this time|for now|at all|anyway|anyways"
/**
 * After a not-taken cue, these say he took it in the end: "didn't pull the trigger until 6915.5", "didn't
 * pull the trigger right away on the MES short, got in late".
 */
export const TAKEN_LATER = 'until|till|til|right away|immediately|at first|initially|straight away'
/** What a not-taken cue reaches ends before these: "skipped the MES short after I exited my MNQ long". */
export const LET_GO_ENDS = 'after|since|because|bc|cause|cuz|while|when|once|whereas'
/** In the market, without the trader. */
export const MISSED = [...new Set([
  ..."missed|missing|miss|sat this one out|sidelined|on the sidelines|didn't trade|did not trade|didn't take a trade|didn't take the trade|didn't take that trade|didn't take this trade|didn't take the|did not take|never took|no trade|no trades".split('|'),
  ...LET_GO.ahead.split('|'), ...LET_GO.aheadOf.split('|'), ...LET_GO_BACK, ...LET_GO.backBare.split('|')
])].join('|')
/** A result he would have had: a trade not taken when nothing else in the paragraph is a trade of his own ("wouldve been +3r"). */
export const MISSED_RESULT = "would've been|would have been|woulda been|would of been|could've been|could have been|coulda been"
/** The same said of the setup before it, which it points back at: "the MES short at 6915.5 would have worked", "MES short at 6915.5 would have been +2R". */
export const MISSED_RESULT_BACK = `${MISSED_RESULT}|would have worked|would've worked|wouldve worked|woulda worked|would have paid|would've paid|wouldve paid|would have hit|would've hit|wouldve hit`
/**
 * The cues of MISSED that are about trading by themselves. The others ("missed", "missing", "passed
 * on", "skipped", "never took", "did not take", "stayed out", and LET_GO.backBare) have to say what was
 * not taken: "missed my alarm", "skipped breakfast" is no setup.
 */
export const MISSED_TRADING = [...new Set([
  ..."sat this one out|sidelined|on the sidelines|didn't trade|did not trade|didn't take a trade|didn't take the trade|didn't take that trade|didn't take this trade|no trade|no trades".split('|'),
  ...LET_GO.ahead.split('|'), ...LET_GO_BACK
])].join('|')
/**
 * A not-taken cue about the one setup being told, and no other: with one of `it` after it ("didnt take
 * this trade", "skipped it", "missed the setup"), or by itself ("no trade", "stayed out"), and then
 * the end of what it says, or one of `tail` ("no trade today", "didnt take it in the end"). Not "didnt take the second setup",
 * "no trades after that", "stayed out of trouble". `alone`: said of trading by itself. `notReal`: he says
 * that it was no trade at all.
 */
export const LET_GO_THIS = { it: 'it|this|that|one|trade|trades|setup|entry', the: 'the|this|that|a|any', tail: 'today|taken|tho|though|lol|actually|either|sadly|this|bc|because|cuz|cause|since', alone: 'stayed out', notReal: 'hypothetical only|only hypothetical|just hypothetical|purely hypothetical' }
/**
 * After one of `cues` (and one of `owners`, one of `order`), these make it the managing of a trade he
 * was in, not a setup not taken: "missed my exit on the MES short", "missed the target by 2 ticks",
 * "skipped the be move", "missed the better fill by 2 ticks", "never took partials on the MES short",
 * "didn't take the first tp", "skipped my checklist on this short". "missed my entry", "missed the
 * fill", "missed the move" are not taken, and so is a setup named with one of them (`notAfter`, or a
 * side right after it): "missed the stop hunt long at 7400", "missed the stop sweep short", "missed the
 * stop order short", "missed the add short at 7412".
 */
export const MISSED_MANAGED = {
  cues: "missed|missing|miss|skipped|never took|did not take|didn't take|didn't take the|cancelled|canceled",
  owners: 'my|the|his|our|a|an',
  order: 'first|second|third|last|final|1st|2nd|3rd|next|other|full|whole|entire|half|usual|normal',
  words:
    'exit|exits|stop|stops|stoploss|sl|target|targets|tp|tp1|tp2|tp3|take profit|profit target|profit|profits|loss|it off|partial|partials|scale|scale out|breakeven|be|b/e|trail|trailing stop|add|adds|better fill|better entry|better price|rules|rule|checklist|confirmation|routine|process|eyes|size',
  notAfter: 'hunt|hunts|run|runs|raid|raids|grab|grabs|sweep|sweeps|swept|purge|purged|order|orders|entry|entries|limit|limits'
}
/**
 * The other ways he says he saw a setup and did not take it (shared/reading/pass.ts), read by both
 * boxes. Each is a pattern over his words in lower case with their apostrophes left out ("couldnt"),
 * one space between them; `#p` stands for a price, `#t` for a time, `#n` for any other number. No cue
 * makes a setup let go by itself: one has to be named beside it, with nothing of a trade he took.
 *   why   what kept him out
 *   firm  it says he never got in, so the setup may be told as a trade is ("short at 7334 was a
 *         skip"). Any other cue is said of a trade he is in as often ("only stared at it"), and
 *         needs words that name a setup: "the 7334 short", "saw a short at 7334"
 *   back  it says nothing of its own: it closes a wish told before it ("wanted to short 7334, froze")
 *   near  it is half of it: the other half stands in its sentence or the next ("hesitated on the 7334
 *         short" may be a late entry; "... and it was gone" is not)
 *   order it is said of an order he left in the market, and only there of a setup ("pulled it")
 *   quiet it counts only where nothing in his words is a trade he took, or is told as one ("froze" may as well be on the way out)
 *   regret  it says what he would rather have done, which he says as often of a trade he took: it
 *         counts only where no trade of his on that side is told ("should have taken the 7334 short")
 */
const NOT_ABLE = '(?:couldnt|could not|cant|cannot|can not|wasnt able to|unable to)'
const TAKE_IT = '(?:take|short|long|buy|enter|click|press|pull|hit|touch|get in|go (?:long|short)|do|try|commit)'
const FEAR = '(?:scared|nervous|afraid|anxious|chicken|shook|spooked|shaky|timid)'
const COWARD = '(?:bitch|pussy|coward|chicken|wuss|wimp|punk)'
/** One word of the stretch a cue may reach over: never past a mark. */
const ANY = '(?: [^ .!?,]+)'
const TICKS = '(?:tick|ticks|pt|pts|point|points|handle|handles)'
const FEW = '(?:a|an|one|two|three|half a|a couple|a few|couple|few|#n)'
/** Of a trade he is in, never of a setup. */
const ITS_WAY_OUT = '(?:stop|stops|sl|tp|tp1|tp2|target|targets|exit|profit|runner|runners|partials?)'
/** The move left: what makes "hesitated", "waited for a better entry" a setup let go. */
const GONE = "(?:it|that|this|they|price|which|both|long|short|one|move|already|just|then|and|trade)(?: (?:was|is|had|has|already|just|long|then|literally|fucking|straight|immediately))* (?:gone|left|took off|flew|ran|ripped|dumped|dropped|went|sent|bounced|rejected|popped|tanked|melted|rallied|pumped|worked|paid)(?! (?:against|red|back|bad|wrong|to be))|(?<=^)gone(?= ?(?:$|[.,!;]))|without me|missed (?:it|the|out)|too late|by then"
const NOT_COME = 'left|gone|took off|flew|without me|no me|not me|never (?:came|got|gave|pulled|retested|happened|did|confirmed|showed)|didnt (?:come|get|give|happen|confirm|show)|no trade'
/** What he was doing instead. */
const AWAY = '(?:making (?:coffee|food|lunch|breakfast|dinner|tea)|cooking|eating|driving|sleeping|asleep|showering|walking|working out|talking to|at (?:the )?(?:gym|store|doctors?|dentist|bank|airport|church|lunch|dinner|desk job)|in (?:the|a) (?:bathroom|shower|toilet|kitchen|car|gym|meeting|store|call|other room)|on (?:the|a|my)(?: [^ .!?,]+)? (?:phone|call|toilet|zoom|break|walk|drive|flight|plane)|on (?:break|lunch)|watching (?:youtube|tv|netflix|tiktok|videos)|getting (?:coffee|food|lunch|gas|water|dressed)|outside|afk|taking a (?:shit|piss|shower|nap|break|call|dump|leak))'
/** "should have", "couldve", "shoulda": what he did not do. "Would have shorted 7334" waits for its "if". */
const HAD_BETTER = '(?:should|could)(?:ve|a| have| of)'
/** "Shouldve taken profit on the long", "shouldve taken some off": of one he was in. */
export const TAKES_OFF = '(?:taken|took|take) (?:(?:my|some|the|a|his|full|more|any|all|at least|quick|easy|those|these|that|of|like|the damn|early) )*(?:profits?|partials?|gains?|tp|tp1|tp2|money|points?|pts|off|half|loss|losses|l|less|smaller|size|a break|the day off|notes?|pics?|screenshots?)'
const HAD_TAKEN = `(?!${TAKES_OFF}(?![^ .!?,;]))` + '(?:taken|took|shorted|longed|bought|entered|gotten in|got in|clicked|been (?:short|long|in)|gone (?:short|long)|pulled the trigger)'
const LEFT = '(?:left|ran|turned|bounced|reversed|ripped|dumped|dropped|rejected|took off|went|flew|gone|moved|sent it)'
/** A setup named right before, by its side: "7334 short", "short at 7334", a dash after it. */
const ITS_NAME = '(?:^|[ \\n])(?:long|short)(?: (?:at )?#p)? ?(?:[-–—:,] )?'
/** A no before what he does; "did not" is read as "didnt". */
const DIDNT = '(?:didnt|never|wouldnt|wont|havent|hadnt|dont)'
/** Said as it always is, it is a rule of his and no setup of the day: "i dont short before 9", "never long into news", "dont short lows". */
const HIS_RULE = (() => {
  const when = 'mornings?|afternoons?|am|pm|open|close|lunch|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|sundays?|news|overnight|asia|london|premarket|first|trend|uptrend|downtrend|range|chop|fomc|cpi|ppi|pce|nfp|[^ .!?,]+ days'
  const what = 'lows|highs|bottoms|tops|strength|weakness|support|resistance'
  return `(?:never|dont) (?:short|long|trade|take|chase|buy|sell|enter|play|fade)(?:(?: [^ .!?,]+){0,2}? (?:in|into|before|after|during|on|at) (?:the |a |any )?(?:${when})|(?: [^ .!?,]+){0,2}? (?:before|after|until|til|till) (?:#t|#n)|(?: (?:the|at|into|in|any))* (?:${what}|open|close|news))(?![^ ])`
})()
/** Light words between the no and the deed: "couldnt get myself to send it", "never even got around to clicking". */
const LIGHT = '(?: (?:even|just|ever|actually|really|quite|simply|once|to|bring|get|got|make|force|let|have|had|myself|me|my|the|a|fingers?|hands?|mouse|balls|guts|nerves?|heart|courage|it in|end up|ended up|wind up|manage|managed|around|bother|bothered|want|wanted|wanna|dare|remember|able|going|trying|try|tried))*'
/** The words of pressing the button, in every form. */
const PRESS = '(?:click|press|push|smash|mash)(?:ed|ing)?|fir(?:e|ed|ing)(?! alarm)|(?:sen[dt]|sending)(?: (?:it|that|one|the order))?(?= ?(?:$|[.,!;]| (?:bc|because|cuz|tho|in)))|hit (?:it|buy|sell|send|the (?:button|bid|offer))|(?:open|opened|opening) (?:the |my |a )?(?:ticket|order|dom)|mov(?:e|ed) (?:my |a |the )?(?:finger|hand|mouse)s?'
/** What he does to get in, whatever he calls it, in every form: a thing he does, never what price does. */
const DEED = '(?:take|took|taken|taking|(?:short|long|enter|join|trade|chase|play|follow|execute|engage|participate|commit|attack|scalp|fade)(?:d|ed|ted|ing|ting)?|trading|chasing|following|executing|fading|buy|bought|buying|sell|sold|selling|grab|grabbed|catch|caught|place|placed|submit|submitted|act|bite|(?:do|did|done|doing) (?:it|that|this|them|either|any|one)|(?:pull|pulled|pulling) (?:the |that )?trigger|(?:jump|jumped|jumping|hop|hopped|hopping|step|stepped|get|got|gotten|getting) (?:in|on|aboard)|(?:get|got|getting) (?:filled|long|short|one|a fill|any|involved)|(?:go|went|going) (?:in|long|short|for it|through with it|thru with it|with it)|(?:put|putting) (?:it|one|that|this|anything|a trade|size) on)'
/** After a deed these make it something else than getting in: how he did it, more of it, the way out, another word altogether. */
const NOT_THE_DEED = '(?! (?:well|good|great|bad|badly|better|worse|right(?! (?:away|then|there))|wrong|properly|correctly|like|as|my (?!longs? |shorts? |setup|entry|trade|signal|level|limit|order|shot|chance)|much|care|time|long to|out|off|back|over|any (?:heat|partials|profit|more)|heat|a (?:break|picture|screenshot|photo|nap|walk|day|look|note|loss)|notes?|it (?:back|off|out|well|personally|seriously|that far|from me|to (?:the|my|be|breakeven|full|target|tp|#p))|anything (?:wrong|stupid|crazy|else)|the (?:top|bottom|high|low|highs|lows|loss|hint|whole|full|rest|best|time|heat|stop|hit)|more|enough|too|for long|on more|in (?:time|early|earlier|better|lower|higher|at (?:my|a better|the))|partials?|profits?|another add|to (?:be|#p))(?: |$))'
/** Pressing it to get out is no way in. */
const NOT_TO_GET_OUT = '(?!(?: (?:it|the button|sell|buy))? to (?:close|cover|exit|get out|flatten|sell the rest|be|#p)(?: |$))'
/** The end of what he says, or a word that only closes it. */
const ENDS = '(?= ?(?:$|[.,!;:)]| (?:bc|because|cuz|cause|since|tho|though|lol|smh|today|again|either|and|but|so|then|at all|this time)(?: |$)))'
/** What he does for the market: "was watching", "was holding" is no absence of his. */
const AT_THE_DESK = '(?:watch|wait|look|hold|sitt|try|think|hop|feel|go|gonna|trail|add|be|expect|lean|trad|scalp|short|long|buy|sell|do|mak|chas|forc|fight|fad|risk|rid|runn|manag|overthink|overtrad|hesitat|gett|tak|eye|stalk|target|aim|plann|pray|beg|tell|read|follow|test|hav|see|want|star|freez|shak|sweat|los|winn|bleed|giv|lett|clos|cover|cutt|exit|enter|tilt|miss|pass|skipp|count|call|chart|mark|draw|press|click|debat|second guess|wonder|kick|push|pull|drop|ripp|dump|rally|climb|fall|consolidat|chopp|rang|trend|mov|com|hitt|tapp|touch|break|reject|bounc|hang|work|grind|melt|squeez|fill|kill|us|scal|trimm|size|siz|averag|revers|flipp|say|ask|learn|know|get|stay|keep|start|stopp|anticipat|lock|pay|let|catch|fomo|worr|panick|rush|stress|struggl|doubt|consider|assum|guess|hedg|swing|nail|crush|slow|speed|fly|print|spik|turn|sweep|swept|run|play|bull|bear)(?:e|n)?ing'
/** Words that end like something somebody does, and are none: "had it marked and everything". */
const NOTHING_DONE = '(?:everything|anything|nothing|morning|evening|during|boring|amazing|annoying|frustrating|interesting|disappointing|embarrassing|including|according|depending|regarding)'
/** Where he was, when it is nowhere he trades from. */
const NOT_A_PLACE = '(?:it|the (?:long|short|trade|position|money|red|green|zone|range|chop|middle|hole|game|move|right|wrong|clear|same|sidelines?|fence|bid|offer|screen|desk|chart|charts|high|low|highs|lows|top|bottom|level|area|gap|open|close|drawdown|end|beginning|start|mood|hunt)|(?:a|an|my) (?:long|short|trade|position|loss|profit|range|chop|drawdown|zone|hurry|rush|good|bad|great|weird|funk|desk|max|limit|head|screen|chart|charts|hole|spot|winner|loser|scalp|runner|mood|level|entry|stop|target)|long|short|profit|drawdown|trouble|tune|sync|time|control|cash|love|shock|denial|fear|doubt|premium|discount|position|trades?|two|both|one|#n|#p|#t|be|breakeven|even|max|peace|risk|tilt|fire|edge|point|track|sim|replay|demo|es|nq|mes|mnq|that|this|which|there|here|from|with|for|size|full|half|heat|green|red|flat|first|last|all|too|so|no)'
/** His phone, his wifi, someone at home, work: what can call him away. */
const MACHINE = '(?:wifi|wi fi|internet|power|laptop|computer|pc|mac|platform|tradingview|tradovate|tv|broker|feed|data|app|battery|charger|monitor|screens?|charts?|dom|mouse)'
const LIFE = '(?:phone|cell|baby|kid|kids|son|daughter|wife|husband|gf|bf|girlfriend|boyfriend|mom|mum|dad|brother|sister|boss|work|job|doorbell|door|alarm|dog|cat|meeting|teacher|school|doctor|dentist|landlord|neighbor|delivery|toddler|family|roommate|client|customer|coworker)'
const CALLS_AWAY = '(?:died|crashed|froze|frozen|dropped|(?:went|goes) (?:out|off|down|dark|black|dead|offline)|rang|ringing|cut (?:out|off)|closed|shut (?:off|down)|rebooted|rebooting|restarted|restarting|updated|updating|lagged|broke|(?:kicked|logged|booted|locked) me|disconnected|(?:was|were|is|being) (?:dead|down|off|closed|out|laggy|crying|sick|screaming|on silent|charging|loading|in the way|running late)|woke(?: me)? up|called|calls|texted|needed|needs|walked in|came (?:in|home|over|by)|showed up|threw up|cried|started (?:crying|screaming|barking)|wanted (?:me|to talk|something)|ran (?:long|over|late)|had to)'
/** The word for every one of them. */
const ALL_OF = '(?:both|neither|either|all (?:of )?(?:them|em|it|those|these|three|four|five|#n)|(?:none|any|each|every one|half) of (?:them|em|it|those|these)|every (?:single |last )?one)'

export const PASS_CUES: ReadonlyArray<{ why: 'fear' | 'froze' | 'doubt' | 'choice' | 'noFill' | 'neverCame' | 'away' | 'said'; firm?: true; back?: true; regret?: true; order?: true; quiet?: true; deed?: true; leaves?: true; rule?: true; answered?: true; near?: string; words: string }> = [
  { why: 'choice', firm: true, deed: true, words: `(?:ended up|end up|wound up) (?:not ${DEED}|skipping|passing|sitting (?:it |that |this )?out)|(?:not|wasnt|isnt|without|instead of)(?: (?:even|ever|about to|gonna|going to))* (?:taking|touching|shorting|longing|buying|entering|chasing|getting in|pulling the trigger|clicking|being in)${NOT_THE_DEED}` },
  { why: 'said', firm: true, words: `(?:(?:had|have|put|with|got|was) )?(?:absolutely |literally )?(?:nothing|zero(?: size| contracts| cons)?|no (?:size|position|contracts|cons|skin)|none) (?:on|in (?:it|the game))${ENDS}` },
  // ---- He turned it down.
  { why: 'choice', firm: true, words: `(?:gave|give|giving|took|take|taking) (?:it|that|this|them|one|that one|this one)? ?a(?: hard| quick| big)? (?:pass|skip|miss)|(?:waved|wave|waving)(?: (?:it|that|this|them|both))? (?:off|by|through)|no (?:thanks?|thank you|sir|shot|way|chance|dice)(?! (?:to|for) )` },
  { why: 'choice', firm: true, words: `(?:so|but|just|i said|said|like|still|hard|hell|its a|was a)(?: a)?(?: hard| hell| fuck)? (?:no|nah|nope|naw)${ENDS}` },
  { why: 'choice', firm: true, words: `(?:sat|sit|sitting|sitted)(?: (?:it|that|this|them|those|one|both|that one|this one|the${ANY}{1,5}?))? out(?! of)` },
  { why: 'choice', firm: true, words: `(?:i|and|just|so i) (?:just |straight up )?(?:said|thought|went|was like|told myself) (?:no|nah|nope|naw|pass|skip|not today|no way|no thanks)(?! (?:longs?|shorts?|trades?|more|way (?:its|it is|they)))` },
  // "Didnt listen", "didnt trust it": of a call, or of what he saw.
  { why: 'choice', firm: true, words: `(?:didnt|wouldnt|never|dont|did not)(?: (?:even|really|actually|just|fully|quite))* (?:listen|listened|follow|followed|act|acted|react|reacted|respond|responded|bite|bit|commit|committed)(?: (?:it|that|them|him|her|to it|to him|to her|on it|to that|on that))*(?= ?(?:$|[.,!;]| (?:and|but|so|cuz|cause|because|bc|lol|again|this time|enough|tho|though)(?: |$)))` },
  // "The 7298 long i left alone".
  { why: 'choice', firm: true, words: `(?:i |just |and )(?:left|leave|leaving) (?:(?:it|that|this|them|that one|this one|those) )?alone${ENDS}` },
  // "Too annoyed to click", "too tired to trade it".
  { why: 'said', firm: true, deed: true, words: `(?:too|2|way too) (?!${FEAR} )[a-z]+(?: and [a-z]+)? to (?:even |actually |ever |just )?(?:${PRESS}|${DEED})${NOT_THE_DEED}` },
  { why: 'fear', firm: true, deed: true, words: `(?:too|2|way too) ${FEAR}(?: and [a-z]+)? to (?:even |actually |ever |just )?(?:${PRESS}|${DEED})${NOT_THE_DEED}` },
  // "Everything except the balls to short it", "no guts": what it takes, and he had none of it.
  { why: 'fear', firm: true, words: `(?:no|zero|0|(?:didnt|dont|never|did not) (?:have|had|got|find)(?: the| any| enough)?|(?:except|but|minus|without|lacked|lost|grow|missing)(?: for)?(?: the| my| any| some)?) (?:balls|guts|nerve|nerves|stones|cojones|courage|stomach|spine|conviction)(?! (?:was|were|is|are|held|hold|racing|got|get|kicked|calm))(?: to (?:${PRESS}|${DEED}))?` },
  { why: 'said', firm: true, words: `(?:not|never) (?:a |one |even one |a single |even a )(?:contract|con|fill|lot|position|micro|mini)${ENDS}|not (?:a |one |even one |a single |even a )(?:contract|con|lot|position|micro|mini) (?:on|in|long|short)${ENDS}|(?:stayed|stays|remained) (?:only |just )?on (?:paper|the chart|my chart|the screen|the drawing board)|on paper(?: is where)? it (?:stayed|stays|remained)` },
  // "My position: zero", "size 0": he had none.
  { why: 'said', firm: true, words: `(?:my |his )?(?:position|size|exposure|contracts|cons|qty|involvement|participation)(?: (?:was|is|:|=|-|–|—))* (?:zero|none|nothing|nada|zip|flat)(?= ?(?:$|[.,!;]))` },
  // "Why did i not take that long", "how could i not just click it".
  { why: 'said', firm: true, deed: true, words: `(?:did|do|could|can|would) i (?:(?:even|really|just|seriously|ever|possibly|once|again) )*(?:not|never) (?:(?:even|just|fucking) )*(?:${PRESS}|${DEED})${NOT_THE_DEED}` },
  // "Why am i not long yet", "why am i just watching": he is not.
  { why: 'said', firm: true, quiet: true, answered: true, words: `why (?:am|was) i (?:(?:even|still|just|only) )*(?:not (?:in|long|short)|watching|sitting|flat|out|waiting)(?: (?:this|it|that|here|there|yet))?` },
  // "The only thing i did right was not short 7336".
  { why: 'said', firm: true, deed: true, words: `(?:did|was|is|to|decision|choice|idea)(?: [^ .!?,]+){0,3} not (?:short|long|buy|sell|take|hit|fade|chase|touch)(?:ing)?(?= (?:it|that|this|the|#p))` },
  // "Did i short it? no": asked by himself, and answered.
  { why: 'said', firm: true, deed: true, answered: true, words: `did i (?:(?:even|actually|ever|really|finally) )*(?:${DEED}|${PRESS})(?: [^ .!?,]+){0,5} ?\\?(?: |\n)*(?:no|nope|nah|naw|negative|never|(?:of course|ofc|obviously|absolutely|hell|fuck) (?:not|no))(?= ?(?:$|[.,!;]))` },
  // "Let 7352 go": the level he named, let go.
  { why: 'choice', firm: true, words: `(?:let|letting|lets) (?:the |that |this |my )?#p (?:level |one |long |short |setup |entry |tap )?(?:go|walk|slip|leave|run|pass|be)(?! (?:to|for|up|down|#p|#n) )` },
  { why: 'choice', firm: true, words: `(?:left|leaving) (?:it|that(?: one)?|this(?: one)?|them|both)(?: (?:alone|be|there|on the table))?${ENDS}|left (?:the|that|this)${ANY}{1,5} (?:alone|on the table)|ignor(?:ed|ing) (?:it|them|both)(?! (?:is|was|were|when|until|till)(?: |$))|ignor(?:ed|ing|e)(?: (?:that|this|all))?${ENDS}` },
  // ---- He did not see it, or only when it was over.
  { why: 'away', firm: true, deed: true, words: `(?:didnt|never)(?: even| ever)? (?:see|saw|seen|notice|noticed|spot|spotted|hear|heard)(?: (?:it|that|that one|the (?:alert|signal|tap|setup)))?(?! coming)${ENDS}` },
  { why: 'away', firm: true, words: `(?:only|just|not) (?:saw|seen|see|noticed|realized|caught|spotted|looked)(?: [^ .!?,]+){0,6}? (?:after(?:wards|ward)?|once|when|later|too late|til|till|until|(?:way |just |long )?now|at (?:lunch|the end|close)|tonight|in hindsight|on the replay)` },
  { why: 'away', words: `(?:saw|noticed|caught|got to|spotted|realized)(?: [^ .!?,]+){0,5}? (?:(?:way |just |#n (?:min|mins|minutes|candles?|bars?) |a (?:bit|little|few min|minute|min) )*(?:too )?late|after (?:it|that|the move|the fact)|on the replay|in hindsight)${ENDS}|${ANY.slice(4, -1)} (?:way |just )?too (?:slow|late)${ENDS}|(?:way |just |a bit )?too slow(?: (?:on|for|with|clicking|to (?:get in|click|enter|catch|react|take|press)))?(?! to)` },
  { why: 'away', words: `(?<![^ \n])(?:by the time i|before i (?:even |ever |could |had |got |was |finally )*(?:sat|sit|woke|wake|looked|look|opened|open|logged|noticed|saw|see|seen|knew|know|turned|started|made it|blinked|realized|pulled up|got (?:to|back|home|up|there|on)|had (?:the|my|a|any)|was (?:up|ready|there|back|on|awake)|there|back|home|ready|awake|on|coffee))` },
  { why: 'froze', firm: true, quiet: true, words: '(?<=^)(?:i |just |and |but )*(?:didnt|couldnt|never did)(?= ?(?:$|[.!]))' },
  // ---- What it would have made him, and his own rule that kept him out.
  { why: 'said', quiet: true, words: '(?:would|could)(?:ve|a| have| of) (?:(?:been|got|gotten|made|paid|given|netted|banked|cost|stopped|saved|worked|run|ran|hit|printed|caught|had)(?= ?(?:$|[.,!;]| ))|(?:easily|easy) [^ .!?,]+)' },
  { why: 'choice', quiet: true, rule: true, words: '(?:(?:my )?rules?|(?:my|the) (?:plan|cutoff|window|limit|max)) (?:says?|said|is|are|was|were)|(?:past|after|outside|before) my (?:cutoff|window|time|hours|session)|(?:hit|at|over|past) (?:my )?(?:max|daily|the max)|(?:so|and|already|but) (?:i )?(?:was|im|am) (?:done|finished|over|out for the day)(?! with)|not allowed(?: to)?|no trades after|cut myself off|max(?:ed)? (?:trades|loss|out)' },
  // ---- One word for all of them.
  { why: 'choice', firm: true, words: `(?:pass(?:ed)?|skip(?:ped)?|sat|ignored|let|left|turned down|avoided)(?: (?:on|out|out on|up on|every))? ${ALL_OF}(?: (?:go|out|alone|by|down|be))?` },
  // ("Missed both", "watched all 3 run": that is no reason, and no choice of his.)
  { why: 'said', firm: true, words: `(?:miss(?:ed)?|watched)(?: (?:out on|on))? ${ALL_OF}(?: (?:go|out|by))?` },
  { why: 'froze', firm: true, words: `(?:hesitated|froze|choked|locked up|stalled|chickened out|bailed)(?: (?:on|of|with|for))? ${ALL_OF}` },
  { why: 'said', firm: true, words: `(?:took|clicked|caught|got|traded|hit|had|was in|entered|bought|sold|pressed)(?: on)? (?:(?:neither|none)(?: of (?:them|it|em|those|these))?|zero(?: of (?:them|it|em|those|these)|${ENDS}))` },
  // ("Almost passed on it, glad i didnt": then he took it.)
  { why: 'choice', firm: true, words: `(?<!(?:pass|passed|skip|skipped|miss|missed|let|bail|bailed|sat)(?: [^ .!?]+){0,8} ?[,.]? ?)(?:(?:so |im |was |pretty )*(?:glad|happy|relieved|thankful|grateful|proud)|thank (?:god|goodness|fuck|the lord)|(?:its a |was a )?good thing|luckily|lucky)(?: that)? (?:i|we) (?:(?:didnt|did not) (?:take|click)|(?:didnt|did not)${ENDS}|skipped|passed on|sat out|left)` },
  // ---- He was somewhere else, or something of his day took him away.
  { why: 'away', leaves: true, words: `(?:(?:my|the|our|a|his|her) )?${LIFE} (?:just |then |of course |also )*${CALLS_AWAY}` },
  // (A machine that fails may as well do it in the middle of a trade.)
  { why: 'away', leaves: true, words: `(?:(?:my|the|our) )?${MACHINE} (?:just |then |of course |also )*${CALLS_AWAY}`, near: `${GONE}|couldnt|cant|never|no trade|missed|by the time|back (?:on|up|in)|(?:the|that|my|a)(?: [^ .!?,]+){0,3} (?:long|short|setup|level)` },
  { why: 'away', leaves: true, words: '(?:shut(?:ting)? (?:it|her|everything) (?:down|off)|(?:closed|shut|slammed|closing|shutting)(?: down)? (?:the |my )?(?:laptop|platform|charts?|app|computer|pc|screen|shop)|walked away|logged (?:off|out)|called it (?:a day|quits|there)|(?:was|were|am|im) (?:already )?(?:done|finished|checked out|gone) (?:for the (?:day|session|morning)|trading|by then|for today)|stepped (?:out|away|outside))(?! (?:on|of the trade))' },
  { why: 'away', quiet: true, leaves: true, words: `(?:i|and|but|so|while|bc|because|cuz|cause|as|when)(?: i)?(?: (?:was|am|were|still|busy|already|out|off|just|literally|too|also|stuck|happened to be))* (?!${AT_THE_DESK}(?: |$)|${NOTHING_DONE}(?: |$))[a-z]{3,}ing(?! (?:long|short|in|at #p|#p)(?: |$))` },
  { why: 'away', quiet: true, leaves: true, words: `(?:i (?:was|am)|im|(?:while|when|but|bc|because|cuz|as) (?:i )?(?:was|im)|(?<=(?:^|\\n|[,;] ))was)(?: (?:still|busy|already|out|off|just|literally|too|also|stuck|like))* (?:in the middle of (?!(?:the |a )?(?:range|chop|move|trade|it|day|morning|session|nowhere)(?: |$))|(?:at|in|on|out (?:for|with|at|getting)|off to|away (?:from|at)) (?!${NOT_A_PLACE}(?: |$|[.,!;])))[a-z]+` },
  { why: 'fear', firm: true, words: `(?:too|so|way too|2|a bit too|just too) ${FEAR} to (?:even |actually )?${TAKE_IT}` },
  { why: 'fear', firm: true, words: `(?:scared|afraid|nervous) to (?:even |actually )?${TAKE_IT}` },
  { why: 'fear', words: `(?:too|so|way too) ${FEAR} for` },
  { why: 'fear', words: `(?:chickened|bitched|pussied|wimped|punked) out(?: of| on)?` },
  { why: 'fear', words: `too (?:much|big) of a(?: fucking| damn)? ${COWARD}` },
  { why: 'fear', words: `(?:was|am|is|being|im|been)(?: such)? a(?: fucking| total| little)? ${COWARD}` },
  { why: 'fear', firm: true, words: `(?:no|zero|not enough|(?:didnt|dont|did not) have (?:the|any)|lacked the|lost my) (?:balls|nuts|guts|courage|stones|nerve)(?: (?:to|for|on)(?: ${TAKE_IT})?)?` },
  { why: 'fear', firm: true, words: `(?:wasnt|not|isnt) (?:even )?(?:brave|ballsy|confident|man) enough (?:for|to(?: ${TAKE_IT})?)` },
  { why: 'fear', firm: true, words: `(?:didnt|dont|did not) have it in me(?: to(?: ${TAKE_IT})?)?` },
  { why: 'fear', words: '(?:hesitation|hesitating|fear|being scared|overthinking|nerves|my nerves) cost me (?:the|that|a|it|this)' },
  { why: 'froze', words: '(?:froze|frozen|freezing)(?: up)? on' },
  { why: 'froze', words: '(?:me )?(?:sat|stood|stand|sitting|standing) (?:here|there) (?:frozen|froze|like an? (?:statue|idiot|moron|clown|dummy|fool))|(?:locked|seized) up|paraly[sz]ed(?: (?:on|for|at|by))?' },
  { why: 'froze', words: `(?:hesitated|hesitating|hesitation|hesitant)(?: (?:again|too long|too much|way too long|a (?:bit|sec|second|little|min|minute)))*(?: (?:on|at|with|for))?`, near: GONE },
  { why: 'froze', words: '(?:just |i )?sat (?:there(?! in (?:the|a|my|it))|on my (?:hands|ass|fingers)(?! and let))' },
  { why: 'froze', words: '(?:did|do|doing|done)(?: absolutely| fucking| literally| just)* (?:nothing|fuck all|jack(?: shit)?|shit all)(?: about it)?(?! (?:wrong|else|after|stupid|crazy|different|special|for))|(?:didnt|did not) (?:even )?do (?:shit|anything|a (?:damn |fucking |single )?thing|jack)(?! (?:wrong|else|stupid|crazy|different|special))' },
  { why: 'froze', words: '(?:just|and|but|i) (?:just )?(?:didnt|couldnt|could not|cant|never did)(?= ?(?:$|[.!,;]))' },
  { why: 'froze', words: '(?:just |only )?(?:stared|staring|stare) (?:right )?at (?:it|that|them|the)' },
  { why: 'froze', words: '(?:hands?|fingers?) (?:just )?(?:wouldnt|would not|didnt|couldnt|wont|refused to) (?:even )?(?:move|click|press|work|do it|go)' },
  { why: 'froze', firm: true, words: 'typed (?:it |in |the |that |a )?[^.!?]{0,40}?(?:(?:deleted|erased|cleared|closed) it|backed out(?! (?:of|at)))' },
  { why: 'froze', firm: true, words: '(?:filled (?:out|in)|pulled up|had|built|set up) (?:the |a |my )?[^.!?]{0,30}?(?:ticket|order)[^.!?]{0,30}? (?:closed (?:it|the (?:window|ticket|dom))(?= ?(?:$|[.,!;]))|never sent(?: it)?|didnt send(?: it)?)' },
  { why: 'said', words: '(?:watched|watching) (?:it|that|them|the whole thing|this) (?:just )?(?:go|run|rip|dump|drop|tap|climb|leave|fly|work|hit|bounce|sell off|rally|move)' },
  { why: 'said', words: '(?:watched|watching|watch)(?: (?!my )[^ .!?,]+){1,7}? (?:go|run|rip|dump|drop|climb|leave|fly|work|bounce|rally|play out|pay|print|melt|tank|pump|take off)(?! (?:red|negative|green|against|to be|back))', near: 'from (?:my|the) (?:chair|couch|bed|phone|car|sofa|kitchen)|like an idiot|like a (?:statue|bitch|pussy|coward)' },
  { why: 'froze', words: '(?:just|only|had to) watch(?:ed)? (?:the|that|this|both|those)' },
  { why: 'said', words: '(?:went|ran|left|gone|go|run|ripped|dumped|dropped|climbed|worked|leave|leaving|moved|flew|pts|points|ticks|handles|#n|#p)(?: right| straight)? without me(?! \S+ing)' },
  { why: 'said', words: '(?:from|on) the sidelines?' },
  { why: 'doubt', firm: true, words: 'talked (?:myself|me) (?:right |straight |completely )?(?:out of|outta)' },
  { why: 'doubt', words: 'second guess(?:ed|ing) (?:it|that|myself|the|this)' },
  { why: 'doubt', words: '(?:didnt|dont|did not|couldnt|never) (?:really |fully |quite )?trust(?:ed)? (?:it|that|the|this|my)' },
  { why: 'doubt', words: 'over ?thought|over ?think(?:ing)?|psyched myself (?:out|outta)|got in my (?:own )?(?:head|way)|(?:too|way too|all|so|was)(?: much| far| deep)? in my(?: own)? head|in my own head' },
  { why: 'choice', words: '(?:wasnt|not|isnt) (?:really |quite )?(?:feeling|sold on|convinced (?:by|on|of)|interested in|comfortable with)|(?:no|zero|0|#n) interest in|(?:want|wanted|wanting) (?:no part|nothing to do)(?: of| with)?' },
  { why: 'choice', firm: true, words: '(?:decided|chose|opted|elected|choosing|deciding) (?:against (?:it|that|the|this|a|taking|shorting|longing)|not to (?:take|do|short|long|buy|enter|chase|touch|trade|click|play)|to (?:skip|pass|sit|leave|stay (?:out|flat|away)))' },
  { why: 'choice', firm: true, words: '(?:hard|easy|big|clear|instant) pass(?: (?:on|for me))?|(?<=(?:^|[\\n]|[,;:–—-] |so |ima |imma |ill |gonna |gotta |had to |have to ))pass(?: (?:on (?:it|that|this|the|a)|for me)|(?= ?(?:$|[\\n.!,;])))' },
  { why: 'choice', firm: true, words: `said (?:no|nah|nope) to|turned (?:it |that |them |this )?down(?= ?(?:$|[.,!;]| (?:the|a|an|that|this|my|bc|because|cuz|for)))|took a (?:hard |quick )?pass(?: on)?|passed (?:once|twice|again|two times|three times|#n times) on|didnt feel right (?:about )?(?:shorting|longing|buying|taking|entering)|no (?:short|long) (?:at |from |off )?#p for me` },
  // "7334 short - no", "7334 short passed": the whole of what he says of the one named right before.
  { why: 'choice', firm: true, words: `(?<=${ITS_NAME})(?:no|nope|nah|pass|passed|skip|skipped)(?= ?(?:$|[\\n.,!;]))` },
  { why: 'froze', words: `(?<=${ITS_NAME})(?:froze|hesitated|couldnt)(?= ?(?:$|[\\n.,!;]))` },
  { why: 'fear', words: `(?<=${ITS_NAME})(?:chickened out|too scared)(?= ?(?:$|[\\n.,!;]))` },
  { why: 'choice', words: '(?:and|but) just(?: \\.)*(?= ?$)', near: '^(?:no|nah|nope)(?= ?(?:$|[.,!;]))' },
  { why: 'choice', words: 'but (?:there was |there were |i got |i had |got |had |still )?no (?:shift|mss|cisd|sweep|confirmation|displacement|trigger|signal|entry|model|fvg|ifvg|retest)', near: '(?:liked|wanted|eyed|eyeing|stalking|lined up|was gonna|was about to|was going to|was looking|was waiting|looking|waiting)' },
  { why: 'choice', firm: true, words: 'skipping (?:it|this|that|the|both|all)|(?:ima|imma|ill|gonna|gotta|had to|going to) (?:skip|pass on|sit out) (?:it|this|that|the|both|all)' },
  { why: 'choice', words: '(?:stayed|stay|staying|kept|steered|steering)(?: the (?:hell|fuck))? (?:away|clear|well clear|far away)(?: from| of)?|(?:avoided|avoiding)(?= (?:the|that|this|it|a|both|all) )' },
  { why: 'choice', words: `let(?:ting)? (?:it|that|this|them|those|that one|this one|both|(?:the|a|that|this)${ANY}{1,6}?) (?:go|slip|walk|pass|slide|leave|get away|fly)(?: (?:by|away|past))?(?: me)?(?! (?:to|till|til|until|at|for|on|in|its|back|red|against|#n|#p))` },
  { why: 'choice', firm: true, words: 'let(?:ting)? (?:another(?: one)?|(?:a|the|my) (?:second|third|fourth|fifth|next|last|first|other|2nd|3rd|4th|5th|1st)(?: one)?|one more) (?:go|slip|walk|pass|slide|leave|run)(?: (?:by|away|past))?(?= (?:at|@|around|near|from|off) #p)' },
  { why: 'choice', words: `let(?:ting)? (?:it|that|this|them|that one|this one) be${ENDS}` },
  { why: 'choice', words: 'passed (?:the|that|this)(?= (?:[^ .!?,]+ ){0,3}(?:long|short|setup)(?: |$))' },
  { why: 'choice', words: '(?:nah|no thanks|no thank you|not for me|nope(?= ?(?:$|[.,!;])))' },
  { why: 'choice', words: '(?:i|just) passed(?= ?(?:$|[.,!;]| (?:bc|because|cuz|since|again|this time)))', near: 'liked|saw|had|set up|setup|was there|looking|watching|wanted|waiting|clean|perfect|nice|bc|because|cuz|since' },
  { why: 'choice', order: true, words: '(?:pulled|cancell?ed|killed|yanked|removed|deleted) (?:it|them|that)(?! to)|took it (?:off|down|out)(?! at)' },
  { why: 'choice', words: '(?:didnt|did not|never|wouldnt) (?:even )?(?:touch|touched|bother|bothered|mess with|fuck with|look at)(?: (?:it|that|the|this|with))?' },
  { why: 'choice', words: 'too close to (?:the )?(?:news|fomc|cpi|ppi|nfp|powell|lunch|close|open|bell|red folder)' },
  { why: 'choice', words: 'already done(?: (?:for the day|for today|trading|by then))?|(?:but|since|bc|because|cuz) (?:i )?(?:was|were|im) done(?: (?:for the day|for today|trading|by then))?|(?:was|were|im) done (?:for the day|for today|trading|by then)(?= (?:so|when|before|by))' },
  { why: 'choice', firm: true, words: `(?:pulled|cancell?ed|killed|yanked|removed|deleted)(?: (?!${ITS_WAY_OUT} )[^ .!?,]+){1,4} (?:limit|limits|order|orders|bid|bids|offer)(?! to (?:cover|close|exit|sell|trim))` },
  { why: 'choice', words: `(?:scratched|scrapped|binned|abandoned|killed|nixed|ditched) (?:the|that|my)${ANY}{0,3}? (?:idea|plan|setup|thesis)|gave up on (?:the|that|it)${ANY}{0,5}? (?:right |just |like )*before (?:it|they)` },
  { why: 'choice', firm: true, words: '(?:was|is|were|are)(?: just)? (?:a|an)(?: easy| clear| hard| no brainer)? skip' },
  { why: 'choice', firm: true, words: 'called (?:it |that |the )?[^.!?,]{0,40}?(?:and|but) (?:i )?(?:didnt|never) touch(?:ed)?(?: it| that)?' },
  { why: 'noFill', firm: true, words: '(?:limit|limits|order|orders|bid|bids|offer|offers)(?: [^ .!?,]+){0,7} (?:never|didnt|did not|not|wasnt)(?: even)?(?: get| got)? (?:fill|filled|hit|tagged|triggered|touched)' },
  { why: 'noFill', firm: true, words: '(?:never(?: even)?(?: got)?|didnt get|did not get|wasnt|not) filled|didnt fill|no fill' },
  { why: 'noFill', firm: true, words: '(?:just )?missed (?:my (?:limit|entry|fill|price)|it|the fill)(?: [^ .!?,]+){0,3} by (?:a|one|two|three|like|just|literally|#n)(?: [^ .!?,]+){0,2} (?:tick|ticks|pt|pts|point|points|handle|handles)' },
  { why: 'noFill', words: `(?:(?:got|get|was|were|been) front ?(?:ran|run)|front ?ran (?:me|us|my (?:limit|order|bid|entry|level|price)))(?: (?:on|by|at))?(?! (?:my|the) ${ITS_WAY_OUT})` },
  { why: 'noFill', firm: true, words: `${FEW} ${TICKS} (?:away|short|off|shy)(?: from| of)? (?:filling|getting filled|a fill|my (?:limit|entry|fill|order|bid|price)|the (?:limit|entry|fill)|getting (?:me )?in)` },
  { why: 'noFill', words: `missed (?:me |it )?by (?:just |like |literally |about |only )*${FEW}(?: [^ .!?,]+)? ${TICKS}` },
  { why: 'noFill', words: `(?:never|didnt|did not)(?: even)?(?: get| got)? (?:tapped|tagged|touched|triggered|trigger|filled me|fill me|me|me in)(?! (?:(?:my|the) ${ITS_WAY_OUT}|out|wrong))` },
  { why: 'away', words: '(?:(?:was|is|were|its|already|just|long) )+gone(?! (?:against|red|bad|wrong|to))' },
  { why: 'neverCame', words: '(?:got|gets|getting|slipped|slips|ran|walked|flew) away(?: from me)?(?= ?(?:$|[.!,;]| again| today| smh| fast| lol))' },
  { why: 'neverCame', words: '(?:left|ran|went|moved|dropped|dumped|ripped|gone|flew|took off|tapped|bounced|sent|popped)(?: (?:right|just|way|even|like))* before (?:i (?:could|got a chance to|had a chance to|even|can)(?: even)? (?:get in|get filled|get short|get long|get an|get the|get my|click|press|enter|take|do anything|react|short|long|buy|place|hit|pull|think|blink)|my (?:order|limit|bid|entry|fill)|i (?:clicked|pressed|noticed|saw|blinked|looked))' },
  { why: 'neverCame', words: '(?:moved|ran|went|dropped|ripped|left|happened|dumped|came|flew|gone) (?:way |just )?too (?:fast|quick|quickly)(?: (?:for me|to (?:get in|click|enter|catch|react|do anything|take(?: it)?|press|get filled)))?(?! to)' },
  { why: 'neverCame', words: '(?:left|leaving) me(?: (?:behind|hanging|standing|there|in the dust))?(?! (?:with|in|a|no))|took off on me' },
  { why: 'choice', words: 'the (?:shift|mss|cisd|sweep|confirmation|displacement|trigger|signal|retest) never (?:came|printed|formed|showed|showed up|happened|confirmed)', near: '(?:liked|wanted|eyed|eyeing|stalking|lined up|was gonna|was about to|was going to|was looking|was waiting|looking|waiting)' },
  { why: 'neverCame', words: `(?:waited|waiting|wait|held out|holding out)(?: [^ .!?,]+){0,3}? for (?:a |the |some |more |my |one more |another )?(?:better|deeper|lower|higher|cheaper|second|confirmation|retest|pullback|shift|close|candle|trigger|perfect|tap|1m|5m|15m|#p)`, near: NOT_COME },
  { why: 'neverCame', firm: true, words: '(?:didnt|did not|never) (?:get|got|gave me|give me|hit|reach|reached|came? (?:back )?to|tag|tagged|touch|touched) my (?:price|level|entry|limit|spot|number)' },
  { why: 'neverCame', words: 'never (?:even )?(?:came|got there|came back|came down|came up|retraced|pulled back|gave (?:me )?(?:an entry|a chance|the retest|a retest))' },
  { why: 'neverCame', words: `came within(?: [^ .!?,]+){1,4} (?:and|then|of it and|before it) (?:just )?${LEFT}` },
  { why: 'away', words: '(?:too |was )busy (?:being|doing|with|watching|thinking|looking|on)|(?:was|still|stuck) (?:thinking about|stuck on|mad about|pissed about|mad at|tilted (?:from|about|over)) (?:the|my|that) (?:last|first|earlier|previous|morning|loss|losses)|(?:was|were|bc|cuz|because)(?: i)?(?: was)? scrolling' },
  { why: 'away', words: `(?:was|were|im|am|still|busy|out|bc|cuz|while)(?: (?:still|busy|out|already|literally|just|i|was))* ${AWAY}|(?<=(?:^|\\n|[,;] ))${AWAY}` },
  { why: 'away', words: '(?:slept|overslept|napped)(?: (?:right|straight|clean))?(?: (?:thru|through|past|in))|overslept|stepped (?:out|away|outside)|(?:went|ran) (?:to (?:the (?:bathroom|gym|store|kitchen)|grab|get (?:coffee|food|lunch|water)|eat|lunch|bed|sleep)|afk|outside|for (?:a walk|lunch|food))' },
  { why: 'away', words: '(?:wasnt|not|stopped|wasnt even) (?:paying attention|looking|watching|focused|awake)', near: `${GONE}|came|tapped|hit|triggered|set up` },
  { why: 'away', words: `(?:noticed|saw|spotted|realized)${ANY}{1,7}? (?:(?:way |just )?too late|after it (?:left|went|ran)|after the fact)|(?:didnt|never) (?:even )?(?:see|saw|notice|noticed|spot)${ANY}{1,6}? (?:til|till|until|before|after) (?:it|that)(?: (?:was|had|already|just))* (?:gone|left|ran|over|too late|moved|dropped|went)` },
  { why: 'away', firm: true, words: '(?<=(?:^|[\\n]|[,;] |was |were |im |way |just |bit |little ))too late (?:for|on|to (?:get in|take|short|long|enter|click|press|buy|catch))(?= (?:the|that|a|my|this|#p|on|it)(?: |$))' },
  { why: 'away', words: '(?:had|have) to (?:go|leave|run|drive|step away|pick up|take a call)' },
  { why: 'away', words: '(?:stepped away|was driving|was away|wasnt (?:here|there|(?:even )?(?:at|near|by|on) (?:the|my) (?:desk|screen|pc|charts|computer))|away from (?:the|my) (?:desk|screen|pc|charts))' },
  { why: 'neverCame', words: '(?:never|didnt|did not) (?:even )?(?:got|get|had|have|found|find) (?:(?:an? |my |the |any )?(?:good |clean |real )?(?:entry|trigger|chance|shot)|(?:an?|my|the|any) (?:good |clean |real )?in)(?= ?(?:$|[.!,;]| (?:on|for|to|bc|because)))' },
  { why: 'said', firm: true, words: '(?:i |and |but )?(?:wasnt|was not|werent|never was|was never)(?: even| actually)? in(?= ?(?:$|[.,!;]))' },
  { why: 'said', words: '(?:wasnt|was not|werent|never was|not|aint)(?: even| actually)? in (?:it|that|that one|this one|on it|the(?= (?:[^ .!?,]+ ){0,4}(?:long|short|trade|move)))' },
  { why: 'said', firm: true, words: 'no (?:trade|position)(?: (?:there|for me|taken|here|on (?:it|that|the)))?(?= ?(?:$|[.!;]| (?:bc|because|cuz|tho)))' },
  { why: 'said', firm: true, words: 'took (?:neither|none)(?: of (?:them|it))?|didnt take (?:either|any)(?: of (?:them|it))?' },
  { why: 'said', firm: true, words: '(?:none|zero|#n) of (?:it|them|those|that)(?: (?:was|were|is))? mine' },
  { why: 'said', words: '(?:stayed|stay|staying|remained) (?:flat|in cash)(?! (?:after|the rest|since|until|till|til|for|from))' },
  { why: 'said', regret: true, words: `(?:${HAD_BETTER}|wish(?:ed)? i(?: (?:had|would have|wouldve|just))?|wish id)(?: (?:just|def|really|at least|have))* ${HAD_TAKEN}(?: (?:it|that|this|the|a))?` },
  { why: 'said', regret: true, words: '(?:would|could)(?:ve|a| have| of) (?:been|paid|had|made|banked|caught|printed|worked|hit)' },
  { why: 'froze', quiet: true, words: `froze(?: up)?|${NOT_ABLE} do it|never (?:even )?(?:clicked|pressed|entered|bought|sold)(?= ?(?:$|[.,!;]))|sitting (?:there|here)?(?: just)? ?on my (?:hands|ass|fingers)|(?:just )?(?:looked|looking) at it(?= ?(?:$|[.,!;]))` },
  { why: 'fear', quiet: true, words: `too (?:fucking |damn )?${FEAR}(?= ?(?:$|[.,!;]| (?:after|bc|because|cuz|from|since|again|today|of|lol|at(?= #p))))|(?:sitting|sat|standing|sit) there ${FEAR}|got cold feet` },
  { why: 'froze', quiet: true, words: '(?:stayed|sat|sit) on my (?:hands|ass|fingers)|(?:zero|no) action(?: (?:from|for) me)?|(?:and |then )?(?:nothing|crickets)(?= ?(?:$|[.!;]))', near: 'finger|fingers|button|hands|action|came|tapped|click|mouse|me|i' },
  { why: 'choice', quiet: true, words: '(?:stood|stepped|stand|standing) (?:aside|down|back)|(?:kept|keeping|keep) my hands (?:off|away)|hands off|(?:wouldnt|didnt|couldnt) let myself(?: (?:take|short|long|buy|click|get in))?|(?:didnt|dont|did not) want (?:it|that|the|this|any)|no (?:short|long|shorts|longs) for me|(?:long|short|setup) passed(?= (?:bc|because|cuz|since))|closed (?:the|my) (?:ticket|order|order window)' },
  { why: 'said', quiet: true, words: '(?:wasnt|was not|not) (?:a participant|participating|part of it|involved)|(?:did not|didnt|never) (?:participate|go(?= ?(?:$|[.,!;]| (?:for it|long|short)))|(?:even )?(?:execute|act)(?: on (?:it|that))?)|sat (?:through|thru) (?:it|the|that|this)' },
  { why: 'said', firm: true, words: '(?<=(?:^|[ \\n])(?:long|short)(?: (?:at )?#p)? )never happened' },
  { why: 'said', quiet: true, words: '(?:i|and) didnt(?= ?(?:$|[.,!;]))', near: '(?:it|price|that) (?:came|hit|tapped|got there|triggered)|planned|on (?:the|my) plan|the plan|was there' },
  { why: 'said', quiet: true, words: '(?:had |was |there was )?no (?:order|limit|alert|bid|offer) (?:in|there|set|out|working|sitting|on it)(?= ?(?:$|[.,!;]| (?:at|for|bc|because)))|forgot (?:to (?:set|place|put|leave|enter|move)|about)(?= (?:the|my|a|an|it|that)(?: |$))' },
  { why: 'choice', quiet: true, words: '(?:i|just|so) passed(?= ?(?:$|[.,!;]))' },
  { why: 'fear', back: true, words: '(?:got|was|too) (?:scared|nervous|spooked|cold feet)|got cold feet|cold feet' },
  { why: 'froze', back: true, words: 'froze(?: up)?|hesitated(?: too long)?|(?:couldnt|could not|cant) do it' },
  { why: 'said', back: true, words: 'bailed|didnt(?: do it)?|never did(?: it)?' },
  // ---- A no, and after it what he does to get in, whatever he calls it. Last: where words of their own say it too, those say why.
  { why: 'froze', firm: true, deed: true, words: `${NOT_ABLE}${LIGHT} (?:(?:${PRESS})${NOT_TO_GET_OUT}|${DEED}${NOT_THE_DEED})` },
  { why: 'froze', firm: true, deed: true, words: `${NOT_ABLE}(?: (?:even|just))* (?:bring|get|make) myself(?: to(?: it)?)?${ENDS}` },
  { why: 'froze', firm: true, deed: true, words: `${DIDNT}${LIGHT} (?:${PRESS})${NOT_TO_GET_OUT}` },
  { why: 'froze', firm: true, words: `(?:button|trigger|mouse|finger) (?:just )?(?:never|didnt|wasnt)(?: even| ever)?(?: got| get| been)? (?:press|pull|click|hit|push|touch|move|budge|go)(?:ed|d)?${ENDS}` },
  // ("I never short in the morning": what he never does.)
  { why: 'said', firm: true, deed: true, words: `(?!${HIS_RULE})${DIDNT}${LIGHT} (?:${DEED}|open(?: (?:it|that|this|one|the trade))|commit|bite)${NOT_THE_DEED}` }
]
/**
 * He took none, of the whole day: "zero trades", "trades taken: none", "not one click today", "took nothing", "live: nothing". A
 * number that is 0 reads "zero". What he names beside it is a setup he let go, and every price is the market's. Never of a part of
 * the day, or of one more: "no trades before 9", "no other trades", "nothing all morning, then ...".
 */
const NONE_ENDS = '(?! (?:before|after|until|till|til|past|in|on|at|since|other|besides|except|from|against|yet|off|that|with|where|without|like|left|there|here|between|during|outside|over|under|this (?!morning|session)|and then|then)(?: |$))'
const DAY_LONG = '(?:today|all day|all session|all morning|this morning|live|at all|on the day|the (?:whole|entire) (?:day|session|morning))'
export const PASS_NONE = [
  `(?:no|zero|not (?:a|one)(?: single)?)(?: (?:actual|real|live|single|new))? (?:trades|clicks?|entries|executions?|fills|positions)(?: (?:taken|for me|made|executed|from me|${DAY_LONG}))*${NONE_ENDS}`,
  `(?:no|zero|not (?:a|one)(?: single)?) (?:trade|entry|position|fill) ${DAY_LONG}`,
  `(?:trades?|clicks|entries|setups? i took|setups? taken|took|taken|live|today)(?: (?:taken|today|live|i took|made))*(?: (?:was|were|is))? ?[:=–—-] ?(?:zero|none|nothing|nada|no trades?)(?= ?(?:$|[.,!;\\n]))`,
  `(?:took|taken|traded|clicked|entered|executed|caught)(?: (?:absolutely|literally|basically|exactly|like|really))* (?:nothing|zero|nada|squat|zilch|no trades|zero trades)(?: (?:from it|of it))?(?: ${DAY_LONG})*(?= ?(?:$|[.,!;:\\n]| (?:bc|because|cuz|cause|and|but|so)(?: |$)))`,
  `(?:did|had|got)(?: (?:absolutely|literally|basically))* (?:nothing|zero) ${DAY_LONG}|(?:live|today) i (?:did|took|had|traded) (?:nothing|none|zero)`,
  `nothing(?: (?:for me|from me|taken))* ${DAY_LONG}(?: (?:really|basically|honestly|tho|though|lol|again|sadly|for me|from me))*(?= ?(?:$|[.,!;:\\n]))|nothing (?:from|for) me(?= ?(?:$|[.,!;:\\n]))`,
  `(?:didnt|never|havent|wasnt)(?: (?:even|actually|really|end up|ended up|gonna))* (?:(?:trad(?:e|ed|ing)|participat(?:e|ed|ing))(?: ${DAY_LONG})+|(?:take|took|taken|taking|place|placed|click|clicked) (?:any(?:thing)?|a(?: single)? (?:trade|thing|one)|one|any trades)(?: trades?)?(?: ${DAY_LONG})*(?= ?(?:$|[.,!;:\\n]| (?:bc|because|cuz|cause|and|but|so)(?: |$))))`,
  `(?:flat|sidelined|on the sidelines|in cash|sat out|sat on my hands|stayed out|sitting out|sat it out|out of the market)(?: (?:all (?:day|session|morning|am)|today|the (?:whole|entire) (?:day|session|morning)|start to finish))`
].join('|')
/** The same in fewer words, which stand beside a trade as well ("flat now", "then a short at 7334, stayed out"): only where none is told. */
export const PASS_NONE_WEAK = "(?:flat|no trade|zero trade) day|(?:stay|stayed|staying|sat|sitting) (?:out|flat)|(?:im|i am|still|was) flat|didnt trade|(?<=(?:^|\\n))flat"
/** Said of the live account, where he also tells of practice: every trade told is of that. */
export const PASS_NONE_LIVE = '(?:live|real)(?: (?:account|money|side|trades?))? ?(?:[:=–—-] ?)?(?:i (?:did|took|had|traded) )?(?:nothing|none|zero|no trades|nada)'
/** One word for every setup he named: "passed on both", "clicked neither", "locked up on all three". The number in it, where it holds one. */
export const PASS_ALL = 'both|neither|either(?= ?(?:$|[.,!;]))|all (?:of )?(?:them|em|those|these|the above)|all (three|four|five|#n)|(?:none|any|each|every one) of (?:them|em|those|these)|every (?:single |last |fucking )?one'
/** A sentence or a line that opens with one of these heads the setup he let go: "not taken. long 7334 ...", "missed trade: ...". */
export const PASS_LABELS = "not taken|didnt take(?: it| this(?: one)?| that(?: one)?)?|no trade|skip|skipped(?: it| this(?: one)?)?|pass|missed(?: it| this(?: one)?| trade| setup| one| entry)?|(?:the |a |one )?(?:trade|setup|one) i (?:didnt take|missed|skipped|passed on)|(?:there was |had |saw |only |just |the )*(?:one|1|a|two|three|#n)(?: (?:good|clean|real|nice|decent|a\\+))? (?:setups?|trades?|chance|chances)(?: [^ .!?:]+){0,4}? ?,?(?: (?:and|but))?(?: i)? (?:didnt take (?:it|either|any|them|that)|took (?:neither|none)|missed (?:it|both|them)|skipped (?:it|both|them)|passed on (?:it|both|them)|sat (?:it|them|both) out)"
/** With ":" after it, or a setup's own price and side, it heads every setup on its line: "passed: 7319 short, 7326 short". */
export const PASS_LIST_HEADS = '(?:setups? |trades? )?(?:i )?(?:passed|passes|pass|skipped|skips|missed|misses|didnt take|not taken|no trade|let go|sat out)(?: on| today| setups?| trades?| ones?){0,2}'
/** An order he left in the market at a level. */
export const PASS_LIMITS = 'limit|limits|order|orders|bid|bids|offer|offers'
/** Words that are a slip away in what he types fast, read back to the word a cue needs ("didnt trsut it", "chikened out"). */
export const PASS_KEYWORDS =
  'chickened|pussied|bitched|scared|nervous|afraid|froze|frozen|stared|staring|couldnt|wouldnt|didnt|press|click|trigger|button|ticket|opened|deleted|typed|watched|without|sidelines|talked|myself|second|guessed|trust|trusted|called|touch|touched|taking|ignored|limit|never|filled|missed|price|within|phone|coward|pussy|setup|setups|short|limit|passed|skipped'
/** The cue and then one of these: he took it in the end ("couldnt press it until 7322", "didnt trust it at first"). */
export const PASS_TAKEN_AFTER = `${TAKEN_LATER}|for a sec|for a second|for a minute`
/**
 * After a cue, what he could not do was manage the trade he is in: "too nervous to bank it", "couldnt click out", "chickened
 * out of the runner", "talked myself outta holding". "out" counts only here: "missed out on the short" is a setup let go.
 */
export const PASS_MANAGED = `${MISSED_MANAGED.words}|out|out of it|runner|runners|half|rest|off|more|for more|heat|break|risk|holding|hold|to hold|to let|let it|letting|trim|flat|early|too early|con|contract|last con|last contract|closing|covering|cutting|exiting|trimming|scaling|taking profit|taking profits|taking partials|taking it off|getting out|the close button`
/** A tool or someone else calls the setup: turned down, it is no hesitation of his. */
export const TOOL_CALLS = 'indicator|indicators|oracle|signal|signals|script|algo|bot|alert|alerts'
/** Who else could be the one a cue is about: "my buddy chickened out", "he froze on a short". */
export const PASS_OTHERS = `they|he|she|buddy|friend|friends|bro|brother|guy|guys|homie|mate|wife|girlfriend|gf|mentor|room|chat|discord|server|everyone|everybody|people|nobody|traders|retail|we`

/**
 * Words of a trade he is in or took, said beside a not-taken cue: the cue is about something else in
 * that trade, and the words are no setup not taken ("missed the first entry, in on the retest", "took
 * partials, missed the runner", "missed the fill, entered on the next candle"). Phrases only: "holding
 * off till ny", "in on the next one if it sets up" stay not taken. They are his only when he says them
 * (EXECUTED.by: "price is still in the range", "we entered the fvg" are not), and what follows a place
 * he is in has to be a trade's (`objects`, or one of `trade` after the/my/a): "still in the short",
 * "got in on the retest", never "still in the asia range", "got in late to the desk", "still holding cash".
 */
export const IN_TRADE = {
  phrases:
    "got in|got filled|i'm in|in now|still in|still holding|holding it|took partials|took profit|took profits|out too early|exited|entered|reentered|chased it|got the second|got the next|got the retest|took the second|took the next|took the retest|in on the retest|in on the second|in on the next candle",
  places: 'got in|in now|still in|still holding|entered|exited|reentered',
  objects: 'it|at|@|from|since|with|again|now|here|early|late|on|for|to|till|until|through|short|long|runner|runners',
  trade: 'short|long|trade|position|it|retest|next|second|first|entry|one|pullback|runner|runners|rest|reclaim',
  not: 'cash|off|up|nothing|range|ranges|downtrend|uptrend|trend|chop|consolidation|zone|fvg|gap|box|premium|discount'
}
/**
 * Words of a trade he took: a "didnt take it" never points back past a clause with one ("I took the MES
 * short at 6915.50, then saw a MNQ long but passed on it"). Not "took a look", "took a break", "took
 * forever" (`tookNot`, after a|my|some|its), and not someone else's (`by`): only when the clause opens
 * with it ("took the MES short at 6915.50", "8:44 shorted MES"), or "i", "and", "so" ... stand before it
 * (past `between`), or his own order or position does ("my order got filled", "my short got stopped").
 * "my buddy took the MES short", "the room took it", "es took the highs", "longs got stopped out",
 * "the 5m closed below 6920" are not his.
 */
export const EXECUTED = {
  words: 'took|taken|entered|bought|sold|shorted|longed|filled|reentered|covered|exited|closed|stopped',
  pairs: 'got in|got filled|went long|went short|stopped out|got stopped|got out',
  tookNot:
    'look|looks|peek|peeks|glance|glances|break|breaks|screenshot|screenshots|pic|pics|picture|pictures|note|notes|walk|breather|second|minute|min|sec|moment|nap|step back|forever|ages|while|too long|so long|time|out',
  by: {
    him: "i|i'm|i've|ive|i'd|me|and|so|then|but|plus",
    between: 'just|also|still|again|only|finally|eventually|actually|already|immediately|quickly|instantly|ultimately|really|now|later|first|had|have|has|did|got|was|were|am|def|definitely|literally|basically|even',
    own: 'order|orders|limit|limits|stop|stops|short|long|position|trade|entry|bid|offer|account|accounts|size|runner|runners'
  }
}
/**
 * Words of a trade's end or its result, said as a fact: a "didnt take it" never points back past them
 * either ("MES short 6915.5 out 6913. Didnt take it again.", "MES short 6915.5 hit tp 6905. Didn't take
 * it though, held."). `out` count before a number ("out 6913", "out at 6913", "hit 6913"); results a
 * setup has whoever took it (`setupResults`: "worked", "played out") do not count, and neither do the
 * crowd's (`others`).
 */
export const TOLD_OUT = {
  out: 'out|hit',
  setupResults: 'worked|worked out|played out|paid|printed|green|red|lost',
  /** Before a result, someone else's: "longs got stopped out", "shorts got squeezed". */
  others: 'longs|shorts|bulls|bears|buyers|sellers|everyone|everybody|people|traders|retail'
}
/**
 * A "didnt take it" in the next sentence is about the trade told before, not a setup let go, when that sentence ends on a level
 * it reached or he set (`levels`) and one of `after` follows the cue: "short 6915.5 sl 6920 tp 6905. didnt take it tho", "MES short
 * 6915.5, price tagged my tp at 6905. Didn't take it, held for more.", "Long MES 6902, price tagged 6910. Didnt take it, greedy."
 */
export const MANAGED_BACK = {
  levels: 'tp|tp1|tp2|target|targets|stop|sl|stoploss|exit|tagged|touched|reached|hit',
  after: 'tho|though|held|holding|moved|trailed|greedy|let it run|kept holding'
}
/** Before a not-taken cue (with "just", "also" ... between), these are someone else who did not take it: "price missed my tp", "es skipped the fvg", "he passed on it". */
export const OTHER_SUBJECTS = 'price|market|markets|it|they|he|she|candle|candles|chart|algo|algos|tape'
/** Of OTHER_SUBJECTS, people: whatever the cue, it is not his. The rest is the market, which only misses, skips or never reaches (`MARKET_MISSES`). */
export const OTHER_PEOPLE = 'they|he|she'
/**
 * What a market does, said with a not-taken cue: price or a market can miss, skip or never reach a level
 * ("price missed my tp by 2 ticks", "es skipped the fvg", "price never entered the fvg"), never pass on a
 * trade ("short MES didn't take it" is his). A market is that subject only when it opens its clause.
 * And what price missed is still his not taken when it is an order of his (`orders`): "price missed my
 * entry by a tick", "the market missed my short entry", "price just missed my limit".
 */
export const MARKET_MISSES = {
  cues: "missed|missing|miss|skipped|never took|never entered|didn't enter|did not enter",
  orders: 'entry|entries|fill|fills|limit|limits|order|orders|bid|bids|offer|offers|me'
}
/**
 * A win or a loss said that is not how a trade of his went (reading/noResult.ts, asked by both readers), over his words with one
 * space between them:
 *   goal     one he still wants: "one more win", "need a green day", "til a winner"
 *   earlier  one before what he tells: "after a loss", "since the first loss", "coming off two losers"
 *   lost     what else he can lose: "lost the plot", "lost count", "lost my patience"
 *   scratch  "scratch that" takes back his words, not the trade
 *   chart    what price does: "after we lost 6900", "lost the low", "sellers lost it"; and "won the coin flip"
 *   back     what was lost before: "made back the loss"
 */
export const NO_RESULT = {
  goal: '(?<!(?:got|took|had|grabbed|banked|made) )(?:one|1) more (?:good |clean )?(?:win|winner|green day|green|w|trade)|(?:need|needs|needed|want|wants|wanted|gotta get|gotta have|hoping for|praying for|going for|looking for|hunting|til|till|until) (?:(?:a|an|one|1|my|the|another|that|more|some|just|big|good|nice|clean|quick|easy|decent|solid|single|real) )*(?:win|winner|green day|green|red day|w)',
  earlier:
    '(?:after|since|following|coming off|because of|bc of|cuz of|from|off) (?:(?:a|an|the|my|that|this|those|these|first|1st|second|2nd|last|both|two|three|2|3|4|couple|few|big|full|early|earlier|previous|prior|morning|opening|yesterdays|yesterday\'s|taking|eating|of|quick|small|biggest|ugly|dumb|stupid|back to back|straight) )+(?:loss|losses|loser|losers|win|wins|winner|winners|l|ls|red day|green day)',
  lost: 'lost (?:(?:all|some|my|the|a|bit|of|any|complete|total|real) )*(?:plot|focus|count|track|patience|cool|mind|marbles|shit|temper|interest|sleep|confidence|discipline|composure|control|thread|feel|rhythm|hope|faith|touch|power|internet|wifi|connection|signal|steam|momentum|respect)',
  back: '(?:made|making|make|got|won|earned) (?:(?:it|all|most|some|half) )*back (?:(?:all|most|some|half|of|the|my|a|that|those|both|first|early|earlier|morning|two|three|2|3) )*(?:loss|losses|loser|losers)',
  chart:
    '(?:after|once|when|until|till|since|as|if|as soon as) (?:we|it|price|es|nq|they) (?:(?:just|finally|had|have|has|then|clearly|cleanly) )*lost|(?:buyers|sellers|bulls|bears|price|market) (?:(?:just|finally|had|have|has|then|all) )*lost|lost (?:(?:the|that|this|our|its|asia|london|ny|session|overnight|daily|hourly|weekly|previous|prior|key|big|last|range|opening) )*(?:level|low|lows|high|highs|gap|fvg|ifvg|vwap|poc|vah|val|block|range|support|resistance|trendline|structure|pdh|pdl|pwh|pwl|onh|onl|hod|lod|midnight open|[4-8]\\d{3}(?:\\.\\d+)?|[12]\\d{4}(?:\\.\\d+)?)(?! (?:dollars|bucks|usd|on|today|long|short|trade|one|scalp|sweep|break|bounce|fade|reversal))|won the (?:coin|toss|bid|auction)|(?:after|once|when) (?:it|we|price|(?:the|a|that) (?:\\S+ )?candle) closed (?:green|red)',
  scratch: 'scratch (?:that|this|all that|what i said|the last|(?:the|my) (?:\\S+ ){0,3}(?:idea|plan|runner|thought|part|bit|target|setup))'
} as const
/**
 * A good word of himself beside a loss, a stop, a slip or a joke is one: "10/10 discipline, stopped out", "so patient. chased it".
 * It is dropped, never turned round. Not where he says it of himself outright (`own`): "stayed patient after the loss".
 */
export const PRAISE = {
  states: 'calm|confident|patient|focused|disciplined|proud',
  own: "i|i'm|im|i've|ive|felt|feel|feeling|stayed|staying|stay|was|were|am|been|being|kept|remained|got|today|finally|actually|mentally|my|me",
  jokes: 'lol|lmao|lmfao|haha|hahaha|smh|genius|einstein|legend|champ|king|sure|totally|clearly|real nice|real smart|big brain|classic'
} as const
/** Said over more than a day: with a count of trades or "every long", the sentence tells the week, no trade: "shorts went 3 for 4 this week". */
export const PERIOD = 'this week|last week|all week|the whole week|this month|last month|all month|this year|all year|lately|these days|recently|in a row|the last few days|the past few days|days straight'
/**
 * "4/5", "7/10", "a 6 outta 10": a number out of five or ten is a rating next to one of `words`, and never a date by itself.
 * "Trimmed 2/3", "3/4 off at 7318" is a share of his size. `between`: words that stand between a rating and what it rates.
 */
export const OUT_OF = {
  words: 'confidence|confident|conf|conviction|execution|setup|setups|grade|graded|trade|day|discipline|disciplined|patience|patient|rating|rated|rate|focus|mood|read|entry|exit|session|psych|mindset|mental',
  between: 'was|is|were|like|a|an|at|on|of|level|my|the|in|about|around|maybe|prob|probably|honestly|only|just|solid|for|kinda|overall|today',
  share: { next: 'off|of|size|out|left|position|runner|runners', prev: 'took|sold|closed|trimmed|covered|scaled|peeled|cut|holding|held|left|banked|out' }
} as const
/** "11/24" is a day after one of these or a weekday, or at the head of a line; and only when it is this many days ago at most. */
export const DATE_SAID = { prev: 'on|from|for|log|logging|date', days: 45, weekdayPrev: 'on|last|from|this|log|logging' } as const
/**
 * Whose words they are (reading/whose.ts, asked by both readers): someone else's trade, a tool's call, "we", practice.
 *   people    who can be the one a clause is about: "my buddy shorted 7324", "some dude on x was short", "a trader i follow"
 *   talk      of them, a way of talking when nothing else says who: "dude i shorted it", "bro i got out"
 *   places    where they talk, and a crowd: only with words of a trade ("the room was long"), never "the room is cold", "the discord long"
 *   tools     what calls a setup by itself; `toolVerbs`: how it does ("printed a short", "fired at 7304")
 *   trades    what someone does in a trade: until he comes back to himself, everything after it is theirs
 *   says      what someone says of one: when he then took it, that is his ("my mentor called the short, took it at 7326")
 *   with      before them, he only names them beside what he did: "copied the room", "told my friend i was out"
 *   his       after a break, a verb with nobody named is his again; `after` them the trade told before goes on ("he shorted 7324. got smoked")
 */
export const WHOSE = {
  people:
    'buddy|buddies|friend|friends|homie|homies|homeboy|boy|boys|gang|crew|squad|lads|guy|guys|dude|dudes|trader|someone|somebody|everyone|everybody|mentor|coach|teacher|streamer|youtuber|influencer|guru|furu|cousin|brother|bro|sister|dad|mom|wife|girlfriend|gf|husband|boyfriend|bf|roommate|coworker|colleague|boss|uncle|neighbor|partner|kid|lady|girl',
  talk: 'dude|dudes|bro|guys|man|brother|homie',
  places: 'room|chat|discord|stream|server|twitter|telegram|people|traders|retail',
  tools: 'indicator|indicators|oracle|signal|signals|script|bot|bots|alert|alerts|chatgpt|gpt|ai',
  toolVerbs:
    'said|says|called|calls|calling|printed|prints|printing|flashed|flashes|flashing|fired|fires|gave|gives|giving|showed|shows|showing|goes|went|told|signaled|popped|triggered|wants|wanted|hit|won|lost|worked|took|shorted|longed|bought|sold|covered|made|got|nailed|caught',
  trades:
    'shorted|shorting|longed|longing|bought|buying|sold|selling|covered|entered|took|takes|taking|caught|grabbed|scalped|exited|trimmed|traded|trades|closed|flipped|held|holding|made|makes|lost|won|banked|got|blew|nailed|killed',
  says: 'said|says|say|saying|told|tells|called|calls|calling|thinks|thought|wants|wanted|likes|liked|posted|posts|posting|sent|shared|goes|flagged|mentioned|warned|yelled|swears|asked|keeps|kept',
  verbs:
    'was|were|is|are|had|has|have|went|go|goes|did|does|didnt|doesnt|wasnt|isnt|cant|couldnt|ran|runs|walked|came|comes|needs|needed|texted|passed|skipped|froze|missed|chickened|watched|stopped|ate|gets|get|stayed|sits|sat|started|decided|got',
  states: 'long|longs|short|shorts|up|down|green|red|flat|in|out|all|max|bullish|bearish|wrong|right|stopped|filled|buying|selling|shorting|longing|holding|smoked|wrecked|rekt|paid',
  with: 'with|for|from|to|by|on|in|of|at|about|like|as|than|copied|copying|copy|followed|following|follow|tailed|tailing|mirrored|took|taking|take|told|tell|asked|asking|showed|showing|texted|sent|fade|faded|fading|beat|vs|against|got|had|saw|seen|waited|waiting|used|using|trusted|trust|trusting|ignored|ignoring|missed|skipped|no|without|via|per|and me|me and|i and',
  his: 'took|shorted|longed|entered|bought|sold|grabbed|caught|jumped|hopped|faded|scalped|chased|aped|passed|skipped|missed|ignored|froze|reentered|traded',
  after: 'got|was|were|made|lost|up|down|hit|ran|paid|won|covered|closed|exited|trimmed|out|stopped|held|still|and',
  /** They only rang or wrote, and the tool only went off: what he does next is his ("wife called mid trade, short 7331 out 7327", "signal hit, long 7304"). */
  rings: 'called|calls|calling|texted|rang|phoned|messaged|facetimed|dmed|knocked|interrupted',
  ringsTool: 'hit|fired|popped|triggered|flashed|rang|buzzed|pinged|dinged|chimed',
  /** What may stand after it, before the comma. */
  ringsWith: 'me|mid|during|while|halfway|right|again|twice|before|after|in|at|on|near|when|as|about|asking',
  /** ... and with them the words are his from there on: "called during the 7319 short". */
  ringsIn: 'mid|during|while|halfway|before|after|when|as|in|right',
  /** These call trades for a living: "my mentor called, short 7330" may be theirs. */
  callers: 'mentor|coach|teacher|streamer|youtuber|influencer|guru|furu|trader',
  /** Someone moved the market: "someone dumped it, long 7304". */
  moves: 'dumped|pumped|slammed|nuked|smashed|pushed|ripped|squeezed|spiked|spoofed',
  /** What a crowd does with a side: "chat was screaming short at 7304". */
  shouts: 'screaming|yelling|calling|saying|spamming|shouting|posting|begging|pumping|telling|hyping',
  /** He took what they called, straight after it: "he said short 7326 and i took it". The side and the price of the call are his. */
  followed: 'took it|took that|took that one|took the trade|took it too|did|did too|did it|did the same|did that|grabbed it|entered|entered it|got in|jumped in|jumped on it|hopped in|hopped on it|copied it|copied that|copied him|followed|followed it|followed him|went with it|so did i|same here',
  /** ... or he says his side, and only the price is theirs: "the room called the top at 7319, i shorted it". */
  /** The market's own players: what they do at a price is no trade of his ("sellers stepped in at 7334, covered into 7325"). */
  crowd: 'buyers|sellers|bulls|bears|algo|algos|whales|institutions|banks|insiders|smart money|big money|dumb money|market makers|hedge funds|big players|big dogs|big guys|big funds',
  crowdDoes: 'stepped|showed|defended|defending|held|holding|hold|piled|loaded|unloaded|stacked|absorbed|rejected|protected|appeared|pushed|slammed|dumped|pumped|trapped|ate|hit|swept|ran|came|jumped',
  followedSide: 'shorted it|longed it|shorted that|longed that|bought it|sold it|bought that|sold that|shorted there|longed there|faded it|faded that'
} as const
/**
 * Practice: a replay, a backtest, a sim or paper trading. It counts in nothing (reading/whose.ts). Never "paper hands", "good on
 * paper", or the "sim funded" stage of a firm's account. `ends`: he is back at the real thing.
 */
export const PRACTICE = {
  words: 'backtest|backtested|backtesting|backtests|replay|replays|replayed|replaying|fxreplay|sim|simulator|simulated|demo|paper trade|paper trades|paper traded|paper trading|paper account|papertrade|papertraded|papertrading|on paper money|not real money|fake money|play money|monopoly money|not real trades|fake trade|fake trades|practice account|practice trade|practice trades|practice mode',
  not: 'sim funded|sim to funded|sim pa|sim payout|video replay|replay video|demo of|demo day|demo call|sales demo|product demo',
  /** Straight before it, past `past`: there is none, or he is done with it ("no more sim", "funded not demo", "first day off the sim", "done with demo"). */
  none: 'no|not|without|off|quit|quitting|leaving|never',
  noneWith: 'done|finished|through|over',
  past: 'more|any|the|a|my|that|all|of|on|in|with|even|just|this',
  /** The market's own backtest, a return to a level: "price backtested the breaker", "a textbook backtest of the ifvg". */
  retested: 'fvg|ifvg|fvgs|bisi|sibi|ob|obs|block|breaker|level|levels|gap|high|highs|low|lows|pdh|pdl|onh|onl|vwap|range|trendline|line|imbalance|void|open|zone|area|poc|vah|val|mitigation|support|resistance|structure',
  market: 'price|it|we|es|mes|nq|mnq|market',
  /** He looked at the replay of his own day: "watched the replay after". */
  watched: 'watched|rewatched|watching|reviewed|checked',
  after: 'after|afterwards|later|back|again',
  /** Back at this day, in the words that tell the trade: "did replay last night, short 7330 out 7322 today". */
  now: 'today|live|real|irl|funded',
  notYet: 'gonna|going|will|tomorrow|tmrw|tmr|wish|should|if|not|before|until|til|try|next|want|wanna',
  /** Only held beside his trade: "like in my backtest", "same setup as the replay last night", "the backtest says 10am", "backtested this 50 times". */
  beside: 'like|as|than|unlike|from',
  says: 'says|said|shows|showed|stats|results|numbers|data|times|setup',
  ends: 'live|real|irl',
  /** In a note: he is done with it, or it is not now ("gonna backtest it this weekend", "backtested it last night"), so the lines after it are his. */
  over: 'closing|closed|done|finished|ending|ended|stopped|enough|over|out',
  notNow: 'gonna|going|will|ill|should|need|want|wanna|plan|planning|tomorrow|tmrw|tmr|later|tonight|weekend|til|until|yesterday|last|saturday|sunday|backtests|said|says|if|would|never|dont|no'
} as const
/** A trade he is still in ("runner is still on", "still in the long"): no way out and no result yet. Never "price is still on the highs". */
export const STILL_ON = "(?:^|[.,;] |\\b(?:runners?|rest|trade|position|longs?|shorts?|it|its|it's|half|other half|one|i|im|i'm|am|is|are|was|and|but|contracts?|cons?|micros?) )(?:is |are |am )?still (?:on|in|open|running|runnin|riding|holding|live|going)(?= (?:from|at|it|this|that|the (?:trade|long|short|runner|rest|position)|my|a|with|long|short|now|rn|atm|and|but|w|here|lol|[.,;])|[.,;]|$)"
/** "7337 and a quarter", "7304 and a half": the part of a point said after a price. Not half of what he holds ("out 7311 and a half at 7314"). */
export const PART_OF_A_POINT = '\\s+and\\s+(a|one|three)\\s+([hq][a-z]{3,8})\\b(?!\\s+(?:at|of|off|size|the|on|out(?!\\s+\\d{4})|cons?|contracts?|micros?|position|r|came|rest|left)\\b|\\s*[\\d@])'
/** "Writing this at 1:15", "logging it at 3": when he writes, no time of a trade. */
export const WRITING = 'writing|typing|logging|posting|journaling|journalling|updating'
/**
 * Another day's trade in a write-up of this one: the sentence opens with it ("yesterday i shorted 7330", "yesterday was one long").
 * `today`: the words after it are this day's again.
 */
export const OTHER_DAY = {
  opens: 'yesterday|yday|yesterdays|last night|day before|the day before|other day|the other day',
  today: 'today|todays|now|this morning|tonight'
} as const
/** The same said of two: "she made 4r, i made 1.2" is 1.2 R. */
export const SAME_UNIT = 'got|made|took|lost|had|won|banked|caught|grabbed|hit'
/** "Did i short 7320", "was i long there": asked of himself. `answered`: he says yes, and it stands. */
export const ASKED_HIMSELF = {
  opens: 'did|was|am|should|could|would|do|have|had|can|were',
  answered: 'yes|yeah|yep|yup|ofc|yea',
  beside: 'shouldve|couldve|wouldve|shoulda|coulda|woulda|any|good|bad|smart|dumb|stupid|lucky|skill|like|really|seriously|wtf|tf|maybe',
  facts: 'hit|tp|tp1|tp2|stopped|out|be|breakeven|won|lost|win|loss|filled|closed|covered|took|got|sold|bought|added|felt|long|short|longed|shorted|mes|es|mnq|nq|yesterday',
  denied: 'no|nah|nope',
  words: 'why|what|whats|how|hows|who|when|where|which|should|is|was|did|do|does|am|are|can|could|would|right|huh|wtf|tf|or|anyone|ok|no|yes|does|has|have|will|worth'
} as const
/** "If i ...": only supposed, to the end of what it leads to. Not "if i remember right", "if im honest". */
export const SUPPOSED = { judges: 'right|wrong|correct|reading', not: 'remember|recall|honest|being honest|being real|look back|counted right|read it right|read that right|got that right|got it right', ends: 'but|instead|anyway|anyways|however|so instead' } as const
/** Near a cue of MISSED, words that say what was not taken: a trade, an entry, a move of the market. (A side, a market, a price or a result, and his setups and confluences say it too.) */
export const NOT_TAKEN_OBJECTS = 'trade|trades|setup|setups|entry|entries|signal|signals|position|positions|scalp|scalps|play|plays|fill|move|moves|push|rally|selloff|drop|pump|dump|reversal|bounce|runner'
/** A rule or a habit stated, not what happened in this trade. To the end of the sentence. */
export const GENERAL_SENTENCE = 'my rule is|my rules are|rule is|rules are|i know my rule|lesson|lessons|reminder|takeaway|takeaways|remember'
/** ... to the end of the clause. */
export const GENERAL_CLAUSE = 'usually|normally|always|every time|everytime|whenever|sometimes|tend to|in general|typically|often|most of the time|most days|max'
/** A sentence with one of these is about studying, not about a trade taken. */
export const STUDY_WORDS = 'backtest|backtested|backtesting|backtests|replay|replayed|fxreplay|rewatched|rewatching|video|videos|vid|vids|studied|studying|mentorship|lecture'
/** A sentence that opens with one of these is an instruction to oneself. */
export const IMPERATIVE_OPENERS = "don't|dont|never|always|remember|avoid|only"
/** Words a new clause starts at when there is no punctuation. */
export const CLAUSE_STARTERS = 'but|then|because|cuz|cause|tho|though|although|however|btw|which|except|so'
/** "so" starts a clause only before these (organize.ts SO_STARTS). */
export const SO_STARTS = "only|just|i|i'm|im|we|you|they|he|she|the|it|it's|its|that|this|there|now|then|my|price|market|today|overall|basically|yeah|ok|okay|hopefully|instead"
/** "and" starts a clause before a subject or a new verb. */
export const SUBJECTS = "i|i'm|im|it|it's|we|they|he|she|price|market|that|this|then|my"
