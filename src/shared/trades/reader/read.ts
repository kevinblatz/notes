/**
 * The trade reader: one messy paragraph in,
 * a typed list of suggestions out. Pure, offline, deterministic: no AI service, no network.
 *
 *   1. lex        the app's own tokenizer and spelling corrector give the words (the stored text
 *                 is never changed: every token keeps its offsets in the text as typed); numbers
 *                 are read into typed quantities ("935-1020", "+2r", "$1,275", "5mnq", "10am").
 *   2. segment    sentences from the tokenizer, clauses at punctuation and at "but / then / so /
 *                 because / and I ..." when there is none.
 *   3. match      longest-first phrase matching against the alias tables, the trader's own lists
 *                 and account names; ICT terms written out count as their codes.
 *   4. modality   after NegEx / ConText: trigger words with a scope decide whether a mention is
 *                 a fact, denied, a plan, a regret, a near miss, a hedge, missed, or a rule.
 *   5. resolve    one resolver per field turns mentions into suggestions with a confidence;
 *                 numbers get a role from their unit, their cue word, their order and whether
 *                 they fit the instrument's price scale.
 *
 * It never invents: a value comes from words in the text (its `spans`), or it is not suggested.
 */
import { byWord } from '../../byWord'
import { editDistance } from '../../dictionary'
import { isInflectionOf, tokenize, wordsWithContext, type Speller, type WordContext } from '../../spelling'
import { spelledOutTerms } from '../../tradingTerms'
import { CONTRACTIONS, IRREGULAR_PAST, TOO_WORDS } from '../../wordFixes'
import * as LX from './lexicon'
import type { Account, AccountGroup, AccountKind, InstrumentInfo, ListItem, RuleItem } from './lexicon'
import { plainMinus } from '../minus'
import { blankQuotedNotes } from '../quotedNotes'
import { readPasses, type PassReading, type Span as PassSpan } from '../../reading/pass'
import { readWhose, type Who } from '../../reading/whose'
import { readCorrections, type CorrectionReading } from '../../reading/correction'
import { noResultAt, stillOn } from '../../reading/noResult'
import { partOfAPoint, takesOne, tokenize as dayTokens, type Tok as DayTok } from '../dayreader/scan'
import { HOW, namesTrade, notGot, outsOf, partOff, setAndHit } from '../dayreader/ways'
import { oneTold } from '../dayreader/read'
import { besideOnly, otherScale } from '../../reading/beside'
import type { InstrumentKey } from '../../risk'
import type { Span } from '../types'

export type { Span }

// ---------------------------------------------------------------- what comes out

/** high: goes straight into the field, marked "from your words". medium: offered, never filled. */
export type Confidence = 'high' | 'medium'

export type Field =
  | 'kind' | 'missed' | 'date' | 'instrument' | 'direction' | 'bias' | 'session' | 'timeframe' | 'setup' | 'confluence'
  | 'entryPrice' | 'stopPrice' | 'targetPrice' | 'exitPrice' | 'stopDistance' | 'resultPoints'
  | 'entryTime' | 'exitTime' | 'window' | 'contracts' | 'accounts' | 'leg' | 'pnl' | 'risk' | 'r' | 'outcome'
  | 'tradeCount' | 'winners' | 'losers' | 'breakevens' | 'mindset' | 'mistake' | 'rule' | 'rulesAll' | 'newRule'

export interface AccountsValue {
  /** How many accounts, when a number was given ("across 3 accounts", "both"). */
  count: number | null
  kind: AccountKind | null
  firm: string | null
  /** A size said in place of a name ("the 150k"), in dollars. */
  size: number | null
  /** The trader's own accounts, when the words pin them down; null when only a count or a kind is known. */
  ids: string[] | null
}

export interface Alternative {
  key: string
  value: unknown
  label: string
}

export interface Suggestion {
  /** Stable identity: the field and the value, never the position in the text. */
  key: string
  field: Field
  value: unknown
  /** The value in plain words, for the chip. */
  label: string
  confidence: Confidence
  /** The words it came from, in text order. */
  spans: Span[]
  /** Why, as a short code: "cue:stop", "unit:contracts", "order", "regret", "derived:bias+direction". */
  why: string
  /** Two readings the words allow: the trader picks one. `value` is the first. */
  alternatives?: Alternative[]
}

export interface Reading {
  suggestions: Suggestion[]
  /** Numbers the reader saw but could not give a role (shown only when the trader looks). */
  unplaced: Span[]
  /** A market traded that is none of his ("gold", "ym"), as typed: no instrument is filled or put in by default. */
  otherMarket?: string
  /** Set with the not-taken reading (`MISSED_KEY`): what its words say. */
  notTaken?: NotTaken
  /**
   * Every market and every side his words name, whatever is said of them (a fact, a setup not taken,
   * a plan): "watching MNQ" names MNQ, "missed the MES long at 6915.50" names MES and long, "I took the
   * MES short, then saw a MNQ long but passed on it" names MES, MNQ, short and long. A market is one of
   * his four (or a contract of one: "MNQZ6"), an index that stands for one ("spy", "qqq") or a market
   * that is none of them ("gold", "YM"). A side is a strong word ("short", "longed"), "calls" or "puts",
   * or a buy or a sell said as a trade ("skipped the buy at 6915.5", "would buy here"); not "bullish",
   * not "bought", not "long day", not the crowd ("faded the longs"). What words name and what a trade is
   * must agree before an import gives the trade to them (import/plan.ts).
   */
  named: { markets: string[]; sides: Array<'long' | 'short'> }
  /**
   * Every side the words name is one he only watches, plans or nearly took: "eyeing the MES short", "if MES gets to 6915.5 I'll
   * short", "almost shorted MES at 6915.5". No trade of his is told: such words are no thought in a trade he is in (import/plan.ts).
   */
  looking?: true
  /**
   * What the words tell of a trade is not his, or not said to be (reading/whose.ts): "my buddy shorted 7324", "the bot called a
   * long", "we longed 7304", "sim: long 7304", "did i short 7320 today", "every short this week paid". Such words are never given
   * the numbers of a file's trade by themselves (import/plan.ts).
   */
  others?: true
  /**
   * The words say of the setup they tell that he did not take it, whatever they name of it: "MES long, no trade", "I missed this
   * trade. MES long.", "I didn’t take this one" (LX.LET_GO_THIS), with no way out and no result beside it. For words that are
   * known to be about one trade (q/capture/thought.ts); a day of trades is read by reading/pass.ts.
   */
  letGo?: true
  /** The words of a setup he let go name its market ("froze on the nq short"): it is no trade in the last market he traded. */
  letGoMarket?: true
}

/** The key of the not-taken reading: "missed the short off the eqh sweep, didnt take it". */
export const MISSED_KEY = 'missed:true'

/**
 * What the words of a trade not taken say.
 *   setup     they say what was not taken: a side, a market, a price or a result, a trade, an entry
 *             or a move of the market, one of his setups or confluences; or the cue is about trading
 *             by itself ("didnt take it", "sat out", "passed on it", "no trades"). False for a bare
 *             "missed" or "missing" ("missed my alarm", "missing the old days"): words about his
 *             day, perhaps, and no setup.
 *   markets   every market the paragraph names, read or not ("missed the mnq long": MNQ, which the
 *             not-taken words keep out of the instrument).
 */
export interface NotTaken {
  setup: boolean
  markets: string[]
}

export interface ReaderContext {
  /** The moment of logging, for "yesterday", "friday", "11/25". */
  now: number
  /** Today's calendar date on the journal's clock ('YYYY-MM-DD'); without it, the date of `now` on this machine's clock. */
  today?: string
  /** The app's spelling corrector; null before the word list has loaded (typos are then read as typed). */
  speller: Speller | null
  instruments: InstrumentInfo[]
  /** The instrument of the last entry: decides between MES and MNQ for "micros", never fills on its own. */
  lastInstrument: string | null
  /** A recent chart price per instrument in hundredths (from a snapshot caption), to expand "stop 96". */
  refPrice100?: Record<string, number>
  accounts: Account[]
  groups: AccountGroup[]
  setups: ListItem[]
  confluences: ListItem[]
  mindset: ListItem[]
  mistakes: ListItem[]
  rules: RuleItem[]
  /**
   * He said he took it ("I took it": `MISSED_KEY` dismissed on the entry): words of a setup not taken
   * are read as his trade's ("missed the MES long at 6915.50": MES, long, 6915.50), and no not-taken
   * reading is made. Words that would not be read as a setup not taken read as they would without it
   * (readEntry): a setup he passed on beside his own trade stays out of it.
   */
  taken?: boolean
  /** Words are his whoever is named in them: which values an edit only holds back because someone was named (reader/apply.ts `withdrawn`). */
  everyone?: boolean
  /** The words stand on a trade already (a file's, one of his hand, one the day box told): a time, a size or a stop in them is that trade's. */
  trade?: boolean
}

export function defaultContext(now: number, speller: Speller | null): ReaderContext {
  return {
    now,
    speller,
    instruments: LX.DEFAULT_INSTRUMENTS,
    lastInstrument: null,
    accounts: [],
    groups: [],
    setups: LX.DEFAULT_SETUPS,
    confluences: LX.DEFAULT_CONFLUENCES,
    mindset: LX.DEFAULT_MINDSET,
    mistakes: LX.DEFAULT_MISTAKES,
    rules: LX.DEFAULT_RULES.filter((rule) => rule.active)
  }
}

// ---------------------------------------------------------------- small helpers

const set = (list: string): Set<string> => new Set(list.split('|'))
const wordLists0 = (list: string): string[][] => list.split('|').map((phrase) => phrase.split(' '))
const pad = (n: number): string => String(n).padStart(2, '0')
const straight = (s: string): string => s.replace(/’/g, "'")

const S = {
  notDirNext: set(LX.NOT_DIRECTION_NEXT),
  notDirPrev: set(LX.NOT_DIRECTION_PREV),
  sessionLevelNext: set(LX.SESSION_LEVEL_NEXT),
  sessionAgentNext: set(LX.SESSION_AGENT_NEXT),
  sessionAttachPrev: set(LX.SESSION_ATTACH_PREV),
  sessionAttachNext: set(LX.SESSION_ATTACH_NEXT),
  structure: set(LX.STRUCTURE_NOUNS),
  durationPrev: set(LX.DURATION_PREV),
  setupPrev: set(LX.SETUP_ATTACH_PREV),
  setupNext: set(LX.SETUP_ATTACH_NEXT),
  ambiguousCodes: set(LX.AMBIGUOUS_CODES),
  sweepVerbs: set(LX.SWEEP_VERBS),
  sweepObjects: set(LX.SWEEP_OBJECTS),
  sweepBetween: set(LX.SWEEP_BETWEEN),
  sweptLevels: set(LX.SWEPT_LEVELS),
  inverseGap: set(LX.INVERSE_GAP),
  experiencer: set(LX.EXPERIENCER),
  marketSubjects: set(LX.MARKET_SUBJECTS),
  otherFeelers: set(LX.OTHER_FEELERS),
  marketNext: wordLists0(LX.MARKET_NEXT),
  lackBetween: set(LX.LACK_BETWEEN),
  feelingSlotPrev: set(LX.FEELING_SLOT_PREV),
  feelingFrameBetween: set(LX.FEELING_FRAME_BETWEEN),
  notOutcomeNext: set(LX.NOT_OUTCOME_NEXT),
  notOutcomePrev: set(LX.NOT_OUTCOME_PREV),
  tradeNouns: set(LX.TRADE_NOUNS),
  missedTrading: set(LX.MISSED_TRADING),
  letGoIt: set(LX.LET_GO_THIS.it),
  letGoAlone: set(LX.LET_GO_THIS.alone),
  letGoThe: set(LX.LET_GO_THIS.the),
  letGoTail: set(LX.LET_GO_THIS.tail),
  notTakenObjects: set(LX.NOT_TAKEN_OBJECTS),
  contractNouns: set(LX.CONTRACT_NOUNS),
  accountNouns: set(LX.ACCOUNT_NOUNS),
  winNouns: set(LX.WIN_NOUNS),
  lossNouns: set(LX.LOSS_NOUNS),
  beNouns: set(LX.BE_NOUNS),
  pointNouns: set(LX.POINT_NOUNS),
  tickNouns: set(LX.TICK_NOUNS),
  entryCues: set(LX.ENTRY_CUES),
  exitCues: set(LX.EXIT_CUES),
  stopCues: set(LX.STOP_CUES),
  targetCues: set(LX.TARGET_CUES),
  moneyUp: set(LX.MONEY_UP),
  moneyDown: set(LX.MONEY_DOWN),
  moneyNeutral: set(LX.MONEY_NEUTRAL),
  notPnl: set(LX.NOT_PNL),
  riskCues: set(LX.RISK_CUES),
  sizeCues: set(LX.SIZE_CUES),
  timePrev: set(LX.TIME_PREV),
  fillers: set(LX.CUE_FILLERS),
  relational: set(LX.RELATIONAL),
  levelNouns: set(LX.LEVEL_NOUNS),
  narrativeVerbs: set(LX.NARRATIVE_VERBS),
  moveVerbs: set(LX.MOVE_VERBS),
  tradeVerbs: set(LX.TRADE_VERBS),
  clauseStarters: set(LX.CLAUSE_STARTERS),
  soStarts: set(LX.SO_STARTS),
  subjects: set(LX.SUBJECTS),
  ruleStop: set(LX.RULE_STOPWORDS),
  ruleNeg: set(LX.RULE_NEGATORS),
  stopAtBeBetween: set(LX.STOP_AT_BE_BETWEEN),
  bePlace: set(LX.BE_PLACE_WORDS),
  forceVerbs: set(LX.FORCE_VERBS),
  forceBetween: set(LX.FORCE_BETWEEN),
  sleepVerbs: set(LX.SHORT_SLEEP.verbs),
  sleepBetween: set(LX.SHORT_SLEEP.between),
  hourNouns: set(LX.SHORT_SLEEP.hourNouns),
  ruleBroken: set(LX.RULE_BROKEN_VERBS),
  ruleKept: set(LX.RULE_KEPT_VERBS),
  ruleOwners: set(LX.RULE_OWNERS),
  directionPlurals: set(LX.DIRECTION_PLURALS),
  tradeLimitNext: set(LX.TRADE_LIMIT_NEXT),
  clockNouns: set(LX.CLOCK_NOUNS),
  cueAfterBetween: set(LX.CUE_AFTER_BETWEEN),
  timeAt: set(LX.TIME_AT),
  phaseNotNext: set(LX.PHASE_NOT_NEXT),
  sessionAheadPrev: set(LX.SESSION_AHEAD_PREV),
  instrumentSwitchPrev: set(LX.INSTRUMENT_SWITCH_PREV),
  notPnlBetween: set(LX.NOT_PNL_BETWEEN),
  accountEventPrev: set(LX.ACCOUNT_EVENT_PREV),
  countAdjectives: set(LX.COUNT_ADJECTIVES),
  moneyPeriodPrev: set(LX.MONEY_PERIOD_PREV),
  moneyDayWords: set(LX.MONEY_DAY_WORDS),
  purchaseVerbs: set(LX.PURCHASE_VERBS),
  ownActNext: set(LX.OWN_ACT_NEXT),
  regretNotNext: set(LX.REGRET_NOT_NEXT),
  halfFirst: set(LX.PARTIAL_HALF.first),
  halfRest: set(LX.PARTIAL_HALF.rest),
  exitLevelLinks: set(LX.EXIT_LEVEL_LINKS),
  timeOfEntry: set(LX.TIME_OF_NEXT.entry),
  timeOfExit: set(LX.TIME_OF_NEXT.exit),
  copier: set(LX.LEG_STATUS.copier),
  copierFailed: set(LX.LEG_STATUS.copierFailed),
  copierActs: set(LX.LEG_STATUS.copierActs),
  copyVerbs: set(LX.LEG_STATUS.copyVerbs),
  skipVerbs: set(LX.LEG_STATUS.skipVerbs),
  leaveVerbs: set(LX.LEG_STATUS.leaveVerbs),
  leaveParticles: set(LX.LEG_STATUS.leaveParticles),
  takeVerbs: set(LX.LEG_STATUS.takeVerbs),
  legStatusBetween: set(LX.LEG_STATUS.between),
  notYetPrev: set(LX.CONFLUENCE_NOT_YET.prev),
  notYetNext: set(LX.CONFLUENCE_NOT_YET.next),
  notYetEntry: set(LX.CONFLUENCE_NOT_YET.entry),
  reentry: set(LX.REENTRY_WORDS),
  rTriggerPrev: set(LX.R_MANAGED.prev),
  stopMovedTo: set(LX.R_MANAGED.movedTo),
  stopMoveVerbs: set(LX.R_MANAGED.verbs),
  partialProfit: set(LX.PARTIAL_REST.profit),
  partialRest: set(LX.PARTIAL_REST.rest),
  moneyPeriodOwner: set(LX.MONEY_PERIOD_OWNER),
  standingVerbs: set(LX.ACCOUNT_STANDING_VERBS),
  otherMarkets: set(LX.OTHER_MARKETS),
  tfLevelNext: set(LX.TIMEFRAME_WORD_LEVELS),
  sizeAdded: set(LX.SIZE_ADDED),
  roughPrev: set(LX.ROUGH_PREV)
}
const wordLists = (list: string): string[][] => list.split('|').map((phrase) => phrase.split(' '))
const SESSION_AHEAD_NEXT = wordLists(LX.SESSION_AHEAD_NEXT)
/** After "stopped for": the trader stopped, and no stop was hit. */
const DONE_FOR = /^(?:(?:the|this) (?:day|week|month|morning|session|night|afternoon|evening|rest)|today|tonight|now|good|lunch|breakfast|coffee|a (?:bit|while|break|minute|sec|second|few))(?: |$)/
const ELSE_COLOURED = set('candles|bar|bars|day|everything|futures|premarket|stocks|tech|spy|qqq|dow|open|week|pnl')
const FOR_A_WHILE = /^(?:at (?:first|one|the)|first|initially|early|earlier|before|until|till|for|then|but|all|most|when|while|and (?:then|it|came|went|gave|turned))(?: |$)/
const RESULT_ON_NEXT = wordLists(LX.RESULT_ON_NEXT)
const PER_TRADE_NEXT = wordLists(LX.PER_TRADE_NEXT)
const MONEY_PERIOD_NEXT = wordLists(LX.MONEY_PERIOD_NEXT)
const OTHER_TIME_NEXT = wordLists(LX.OTHER_TIME_NEXT)
const TRADED = new Set(['bought', 'sold', 'covered', 'entered', 'exited', 'longed', 'shorted', 'closed', 'fired', 'buying', 'selling', 'covering'])
/** Straight before a number they make it a price. */
const TOLD_AS_PRICE = new Set(['in', 'out', 'at', 'from', 'entry', 'entered', 'covered', 'stopped', 'closed', 'exited', 'filled', 'sl', 'tp', 'stop', 'target'])
const SELF_STANDING_PREV = wordLists(LX.SELF_STANDING_PREV)
const MONEY_TRADE_NEXT = wordLists(LX.MONEY_TRADE_NEXT)
const NOT_PNL_AFTER = wordLists(LX.NOT_PNL_AFTER)
const ACCOUNT_PAYOUT_WORDS = wordLists(LX.ACCOUNT_PAYOUT_WORDS)
const PLANNED_RR_WORDS = wordLists(LX.PLANNED_RR.words)
const PLANNED_RR_GOT = wordLists(LX.PLANNED_RR.got)
const PLANNED_RR_BETWEEN = new Set(LX.PLANNED_RR.between.split('|'))
const FIGURATIVE_RESULT = LX.FIGURATIVE_RESULT_PREV.split('|').map((phrase) => phrase.split(' '))

const FEELING_FRAMES = wordLists(LX.FEELING_FRAME_PREV)
const MARKET_PHRASES = wordLists(LX.MARKET_PHRASES)
const CONF_EXPECTED = { prev: new Set(LX.CONFLUENCE_EXPECTED.prev.split('|')), between: new Set(LX.CONFLUENCE_EXPECTED.between.split('|')), next: new Set(LX.CONFLUENCE_EXPECTED.next.split('|')) }
const MACHINES = new Set('computer|pc|laptop|mac|phone|screen|platform|tradingview|tv|chart|charts|app|dom|broker|feed|data|internet|wifi|mouse|everything'.split('|'))
const MARKET_SENSE_WORDS = new Set(LX.MARKET_SENSE.words.split('|'))
const MARKET_SENSE_PREV = new Set(LX.MARKET_SENSE.prev.split('|'))
/** A number glued to a chart unit: "30s", "45sec", "90m", "2h". */
const OTHER_CHART = /^\d{1,3}(?:s|sec|secs|m|min|mins|h|hr)$/i
const HOUR_LEVEL_NOUNS = new Set(LX.HOUR_LEVEL.nouns.split('|'))
const SLIPS = Object.entries(LX.REAL_WORD_SLIPS).map(([typed, meant]) => ({ typed: typed.split(' '), meant: meant.split(' ') }))
/** REAL_WORD_SLIPS: a real word typed for another inside a phrase the reader knows. */
function fixSlips(toks: Tok[]): Tok[] {
  for (let i = 0; i < toks.length; i++) {
    for (const slip of SLIPS) {
      if (!slip.typed.every((part, offset) => toks[i + offset]?.norm === part && (offset === 0 || toks[i + offset]!.gap.trim() === ''))) continue
      slip.typed.forEach((part, offset) => {
        const tok = toks[i + offset]!
        if (slip.meant[offset] && slip.meant[offset] !== part) {
          tok.norm = slip.meant[offset]!
          tok.fuzzy = true
        }
      })
    }
  }
  return toks
}

/** The same letters with one pair of neighbours swapped: "revnege" for "revenge". */
function transposed(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false
  let i = 0
  while (a[i] === b[i]) i++
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
}

const isVerbLike = (w: string): boolean => /ed$/.test(w) || IRREGULAR_PAST.has(w)

// ---------------------------------------------------------------- 1. lexing

type NumKind = 'plain' | 'money' | 'k' | 'r' | 'time' | 'timeRange' | 'range' | 'tf' | 'date' | 'ratio' | 'percent' | 'ordinal' | 'qty' | 'outOf'

interface Clock {
  h: number
  m: number
  /** am / pm was typed, or the hour is 13 to 23. */
  fixed: boolean
}

interface Num {
  kind: NumKind
  value: number
  sign: -1 | 0 | 1
  /** Digits after the decimal point, as typed. */
  decimals: number
  /** Digits before it. */
  intDigits: number
  grouped: boolean
  approx: boolean
  a?: number
  b?: number
  ta?: Clock
  tb?: Clock
  /** qty: the instrument code glued to the number ("5mnq"). outOf: what it is, 'rating' or 'share', when the words say. */
  unit?: string
}

interface Tok {
  i: number
  from: number
  to: number
  raw: string
  /** The word as the reader matches it: lower case, corrected, apostrophes straight. */
  norm: string
  kind: 'word' | 'num'
  num?: Num
  sentence: number
  sentenceStart: boolean
  clause: number
  /** The text between the token before and this one. */
  gap: string
  /** Read through the reader's own near-match (the corrector had no answer): never more than "medium". */
  fuzzy: boolean
  market: boolean
  caps: boolean
  line: number
}

function clockOf(text: string): Clock | null {
  let m = /^(\d{1,2}):(\d{2})(?::\d{2})?(am|pm)?$/.exec(text)
  if (!m) {
    const bare = /^(\d{1,2})(am|pm)$/.exec(text)
    if (bare) m = [bare[0], bare[1]!, '00', bare[2]!] as unknown as RegExpExecArray
  }
  if (!m) {
    // "942", and "330am".
    const packed = /^(\d{1,2})(\d{2})(am|pm)?$/.exec(text)
    if (packed) m = [packed[0], packed[1]!, packed[2]!, packed[3]] as unknown as RegExpExecArray
  }
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2])
  const half = m[3] as string | undefined
  if (min > 59 || h > 23) return null
  if (half) {
    if (h < 1 || h > 12) return null
    if (half === 'pm' && h < 12) h += 12
    if (half === 'am' && h === 12) h = 0
  }
  return { h, m: min, fixed: !!half || h >= 13 || h === 0 }
}

/** A clock time without am or pm: 7 to 12 are the morning session, 1 to 6 the afternoon unless the words say overnight. */
function clock24(clock: Clock, overnight: boolean): { text: string; sure: boolean } {
  if (clock.fixed || clock.h >= 7) return { text: `${pad(clock.h)}:${pad(clock.m)}`, sure: true }
  return overnight ? { text: `${pad(clock.h)}:${pad(clock.m)}`, sure: true } : { text: `${pad(clock.h + 12)}:${pad(clock.m)}`, sure: false }
}

function parseNum(rawIn: string, instrumentKeys: string[]): Num | null {
  let s = straight(rawIn).toLowerCase().replace(/−/g, '-')
  let approx = false
  if (s.startsWith('~')) {
    approx = true
    s = s.slice(1)
  }
  if (/\dish$/.test(s)) {
    approx = true
    s = s.slice(0, -3)
  }
  const base = { sign: 0 as -1 | 0 | 1, decimals: 0, intDigits: 0, grouped: false, approx }
  const sign = (text: string | undefined): -1 | 0 | 1 => (text === '+' ? 1 : text === '-' ? -1 : 0)
  let m: RegExpExecArray | null
  if ((m = /^([+-])?(\d+(?:[.,]\d+)?|\.\d+)r$/.exec(s))) return { ...base, kind: 'r', value: parseFloat(m[2]!.replace(',', '.')), sign: sign(m[1]) }
  if ((m = /^(\d{1,2}(?::\d{2})?(?:am|pm)?|\d{3,4})-(\d{1,2}(?::\d{2})?(?:am|pm)?|\d{3,4})$/.exec(s))) {
    const written = (part: string): boolean => /:|am|pm/.test(part) || part.length >= 3
    const ta = clockOf(/^\d{1,2}$/.test(m[1]!) ? `${m[1]}:00` : m[1]!)
    const tb = clockOf(/^\d{1,2}$/.test(m[2]!) ? `${m[2]}:00` : m[2]!)
    if (ta && tb && written(m[1]!) && written(m[2]!)) return { ...base, kind: 'timeRange', value: 0, ta, tb }
    if (/^\d+$/.test(m[1]!) && /^\d+$/.test(m[2]!)) return { ...base, kind: 'range', value: 0, a: Number(m[1]), b: Number(m[2]), ta: ta ?? undefined, tb: tb ?? undefined }
    return null
  }
  if (/^\d{1,2}:\d{2}(?::\d{2})?(?:am|pm)?$/.test(s) || /^\d{1,4}(?:am|pm)$/.test(s)) {
    const clock = clockOf(s)
    return clock ? { ...base, kind: 'time', value: 0, ta: clock } : null
  }
  if ((m = /^(\d{1,3})(m|min|mins|h|hr|hrs)$/.exec(s))) return { ...base, kind: 'tf', value: Number(m[1]) * (m[2]!.startsWith('h') ? 60 : 1) }
  if ((m = /^([mh])(\d{1,3})$/.exec(s))) return { ...base, kind: 'tf', value: Number(m[2]) * (m[1] === 'h' ? 60 : 1) }
  if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s))) return { ...base, kind: 'date', value: m[3] ? Number(m[3]) : 0, a: Number(m[1]), b: Number(m[2]) }
  if (/^\d+:\d+$/.test(s)) return { ...base, kind: 'ratio', value: 0 }
  if ((m = /^([+-])?(\d+(?:\.\d+)?|\.\d+)%$/.exec(s))) return { ...base, kind: 'percent', value: parseFloat(m[2]!), sign: sign(m[1]) }
  if (/%$/.test(s)) return { ...base, kind: 'percent', value: 0 }
  if (/^\d+(?:st|nd|rd|th)$/.test(s)) return { ...base, kind: 'ordinal', value: parseInt(s, 10) }
  if ((m = /^(\d+)x$/.exec(s)) || (m = /^x(\d+)$/.exec(s))) return { ...base, kind: 'qty', value: Number(m[1]) }
  if ((m = new RegExp(`^(\\d+)(${instrumentKeys.join('|')})$`).exec(s))) return { ...base, kind: 'qty', value: Number(m[1]), unit: m[2]!.toUpperCase() }
  if ((m = /^([+-])?\$(\d[\d,]*(?:\.\d+)?)(k)?$/.exec(s)) || (m = /^([+-])?(\d[\d,]*(?:\.\d+)?)()\$$/.exec(s))) {
    return { ...base, kind: 'money', value: parseFloat(m[2]!.replace(/,/g, '')) * (m[3] ? 1000 : 1), sign: sign(m[1]) }
  }
  if ((m = /^([+-])?(\d+(?:\.\d+)?)k$/.exec(s))) return { ...base, kind: 'k', value: parseFloat(m[2]!) * 1000, sign: sign(m[1]) }
  if ((m = /^([+-])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(s))) {
    const whole = m[2]!.replace(/,/g, '')
    return { ...base, kind: 'plain', value: parseFloat(`${whole}.${m[3] ?? '0'}`), sign: sign(m[1]), decimals: (m[3] ?? '').length, intDigits: whole.length, grouped: m[2]!.includes(',') }
  }
  return null
}

const OUT_OF = { words: new Set(LX.OUT_OF.words.split('|')), between: new Set(LX.OUT_OF.between.split('|')), next: new Set(LX.OUT_OF.share.next.split('|')), prev: new Set(LX.OUT_OF.share.prev.split('|')) }
const DATE_SAID = { prev: new Set(LX.DATE_SAID.prev.split('|')), weekdayPrev: new Set(LX.DATE_SAID.weekdayPrev.split('|')) }
const WEEKDAY = /^(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat|(?:sun|mon|tues|wednes|thurs|fri|satur)day)$/

/**
 * "4/5", "2/3", "11/24": a rating, a share of his size, or a day (LX.OUT_OF, LX.DATE_SAID). A rating or a share is no date, and
 * a number out of five or ten is one only after "on", "from", "log" or a weekday. "A 6 outta 10 setup" is a rating too.
 */
function outOf(toks: Tok[]): void {
  const word = (i: number, j: number): string => (toks[j]?.kind === 'word' && toks[j]!.sentence === toks[i]!.sentence ? toks[j]!.norm : '')
  const rates = (from: number, to: number): boolean => [1, 2, 3, 4].some((step) => OUT_OF.words.has(word(from, from - step)) || OUT_OF.words.has(word(to, to + step)))
  toks.forEach((tok, i) => {
    const num = tok.num
    if (tok.kind !== 'num' || !num) return
    if (num.kind === 'date' && num.value === 0) {
      const five = num.b === 5 || num.b === 10
      const before = word(i, i - 1)
      // "11/12 trading days done": how far he is.
      const days = num.a! <= num.b! && [1, 2, 3].some((step) => word(i, i + step) === 'days' && word(i, i + step + 1) !== 'ago')
      if (days) {
        Object.assign(num, { kind: 'outOf', unit: 'share' })
        return
      }
      const share = num.a! < num.b! && (OUT_OF.next.has(word(i, i + 1)) || OUT_OF.prev.has(before))
      if (share) num.kind = 'outOf'
      else if (five && num.a! <= num.b! && rates(i, i)) num.kind = 'outOf'
      else if (five && !(before !== 'for' && DATE_SAID.prev.has(before)) && !WEEKDAY.test(before)) num.kind = 'outOf'
      if (num.kind === 'outOf') num.unit = share ? 'share' : five && num.a! <= num.b! && rates(i, i) ? 'rating' : undefined
      return
    }
    const at = word(i, i + 1) === 'outta' ? i + 2 : word(i, i + 1) === 'out' && word(i, i + 2) === 'of' ? i + 3 : -1
    const of = toks[at]?.sentence === tok.sentence ? toks[at]?.num : undefined
    if (num.kind !== 'plain' || !of || of.kind !== 'plain' || !(of.value === 5 || of.value === 10) || num.value > of.value || !rates(i, at)) return
    for (const one of [num, of]) Object.assign(one, { kind: 'outOf', unit: 'rating' })
  })
}

const WRITING = new Set(LX.WRITING.split('|'))
const SAME_UNIT = new Set(LX.SAME_UNIT.split('|'))
/** "He made 4r, i made 1.2", "she made 20 points, i made 8": his number is counted in what theirs was. */
function sameUnit(toks: Tok[]): void {
  toks.forEach((tok, i) => {
    const num = tok.num
    if (num?.kind !== 'plain' || num.unit || num.value > 100 || toks[i - 2]?.norm !== 'i' || !SAME_UNIT.has(toks[i - 1]!.norm)) return
    const next = toks[i + 1]
    if (next && next.sentence === tok.sentence && !/[,;]/.test(next.gap) && !['and', 'but', 'lol', 'lmao', 'so', 'tho', 'though', 'smh', 'on', 'ngl', 'then', 'haha', 'again', 'only'].includes(next.norm)) return
    let j = i - 3
    if (toks[j] && ['and', 'but', 'while', 'then', 'so'].includes(toks[j]!.norm)) j--
    // "Got 20 points", "got 4r": theirs, its noun or its letter with it.
    const noun = toks[j]?.kind === 'word' && S.pointNouns.has(toks[j]!.norm) ? toks[j--]!.norm : null
    const theirs = toks[j]?.num
    if (!theirs || toks[j]!.sentence !== tok.sentence || !toks.slice(Math.max(0, j - 3), j).some((one) => SAME_UNIT.has(one.norm)) || toks.slice(Math.max(0, j - 4), j).some((one) => one.norm === 'i')) return
    if (theirs.kind === 'r') Object.assign(num, { kind: 'r', unit: theirs.unit })
    else if (noun !== null || theirs.unit) num.unit = theirs.unit ?? 'pts'
  })
}

const PRAISE = { states: new Set(LX.PRAISE.states.split('|')), own: new Set(LX.PRAISE.own.split('|')), jokes: phrasesOf(LX.PRAISE.jokes) }
/**
 * Lines that put another right (reading/correction.ts): "stop was 7299 not 7298" reads 7299 where 7298 stood, and says nothing
 * else. Returns the pairs as `correct` and `correctWords` do. A word that is taken back is found by its hit once those are made.
 */
function putRight(toks: Tok[], fixes: CorrectionReading): Array<[number, number]> {
  const pairs: Array<[number, number]> = []
  for (const { kind, at, by } of fixes.edits) {
    const first = toks.find((tok) => tok.from <= at && at < tok.to)
    const second = toks.find((tok) => tok.from <= by && by < tok.to)
    if (!first || !second || (kind !== 'side' && kind !== 'market' && (!first.num || !second.num))) continue
    if (first.num && second.num) first.num = { ...second.num, unit: second.num.unit ?? first.num.unit }
    pairs.push([first.i, second.i])
  }
  return pairs
}

const CORRECTION_MARKERS = phrasesOf(LX.CORRECTION.markers)
const CORRECTION_ALONE = new Set(LX.CORRECTION.alone.split('|'))
const CORRECTION_BETWEEN = new Set(LX.CORRECTION.between.split('|'))
function phrasesOf(list: string): string[][] {
  return list.split('|').map((phrase) => phrase.split(' ')).sort((a, b) => b.length - a.length)
}

/**
 * CORRECTION: "at 21412 actually no 21414". The number taken back gets the value of the one that
 * replaces it (so it keeps its own cue and role), and the replacing number is a word from then on.
 * Returns each pair as [taken back, replacing].
 */
function correct(toks: Tok[]): Array<[number, number]> {
  const pairs: Array<[number, number]> = []
  const alike = (a: Num, b: Num): boolean => {
    if (a.kind === 'time' && b.kind === 'time') return true
    if (!(a.kind === b.kind || (a.kind === 'qty' && b.kind === 'plain')) || a.value === b.value) return false
    return a.value > 0 && b.value > 0 && a.value >= 100 === b.value >= 100 && Math.max(a.value, b.value) / Math.min(a.value, b.value) <= 2
  }
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    const length = CORRECTION_MARKERS.find((phrase) => phrase.every((part, offset) => toks[i + offset]?.norm === part && toks[i + offset]!.sentence === tok.sentence))?.length ?? 0
    if (length === 0) continue
    let j = i + length
    while (toks[j] && toks[j]!.kind === 'word' && toks[j]!.sentence === tok.sentence && CORRECTION_BETWEEN.has(toks[j]!.norm) && j - (i + length) < 4) j++
    const second = toks[j]
    if (!second || second.kind !== 'num' || second.sentence !== tok.sentence) continue
    let first: Tok | null = null
    for (let k = i - 1; k >= 0 && k >= i - 6 && toks[k]!.sentence === tok.sentence; k--) {
      if (toks[k]!.kind === 'num') {
        first = toks[k]!
        break
      }
    }
    // "wait it was 3" needs its words; "21412 actually 21414" stands straight after the number.
    const lone = length === 1 && (CORRECTION_ALONE.has(tok.norm) ? first?.i !== i - 1 : j === i + 1)
    if (!first || lone || !alike(first.num!, second.num!)) continue
    first.num = first.num!.kind === second.num!.kind ? { ...second.num! } : { ...first.num!, value: second.num!.value }
    // (Set, not deleted: every token keeps the same shape, which the reader's hot loops rely on.)
    second.kind = 'word'
    second.num = undefined
    pairs.push([first.i, second.i])
    i = j
  }
  return pairs
}

/** What a word can be taken back as: "long, wait no short", "es i mean nq", "on e1 actually e2". */
const WORD_CORRECTED: ReadonlySet<HitType> = new Set<HitType>(['dir', 'inst', 'setup', 'conf', 'session', 'account'])

/**
 * CORRECTION of a word: "long wait no short at 6120". The word taken back reads as the one that
 * replaces it (it keeps its own place, and so its role: "long es 6100, wait no short" is a short at
 * 6100), and the replacing word is no longer read on its own. Returns each pair as [taken back, replacing].
 */
function correctWords(toks: Tok[], hits: Hit[]): Array<[Hit, Hit]> {
  const pairs: Array<[Hit, Hit]> = []
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    const length = CORRECTION_MARKERS.find((phrase) => phrase.every((part, offset) => toks[i + offset]?.norm === part && toks[i + offset]!.sentence === tok.sentence))?.length ?? 0
    if (length === 0) continue
    let j = i + length
    while (toks[j] && toks[j]!.kind === 'word' && toks[j]!.sentence === tok.sentence && (CORRECTION_BETWEEN.has(toks[j]!.norm) || ['the', 'a', 'an'].includes(toks[j]!.norm)) && j - (i + length) < 2) j++
    const second = hits.find((hit) => hit.start === j && WORD_CORRECTED.has(hit.type) && toks[j]!.sentence === tok.sentence)
    if (!second) continue
    // The word taken back is the last of its kind before the marker, a few words back at most ("long es 6100, wait no short").
    const first = hits.filter((hit) => hit.type === second.type && hit.end < i && hit.end >= i - 4 && toks[hit.start]!.sentence === tok.sentence && hit.id !== second.id).sort((a, b) => b.end - a.end)[0]
    // "actually", "sorry", "wait" alone: only straight between the two words.
    const lone = length === 1 && (first?.end !== i - 1 || j !== i + 1)
    if (!first || lone || (first.type === 'dir' && second.weak && !first.weak)) continue
    // The word taken back reads as the one that replaced it, in its own place (and the replacing word as itself).
    first.id = second.id
    first.strong = second.strong
    first.weak = second.weak
    pairs.push([first, second])
    i = second.end
  }
  return pairs
}

/** The words of each phrase table: made once for a context, as the table is. */
const vocabularies = new WeakMap<PhraseTable, ReadonlySet<string>>()

/** Every single word the reader's own tables use: a typed word found here is never "corrected" away. */
function vocabulary(ctx: ReaderContext, table: PhraseTable): ReadonlySet<string> {
  const made = vocabularies.get(table)
  if (made) return made
  const words = new Set<string>()
  for (const [first, entries] of table) {
    words.add(first)
    for (const entry of entries) for (const token of entry.tokens) words.add(token)
  }
  const lists = [
    LX.NEG_FORWARD, LX.NEG_SHORT, LX.NEG_BACKWARD, LX.COUNTERFACTUAL, LX.COUNTERFACTUAL_NEG, LX.HYPOTHETICAL, LX.HYPOTHETICAL_SENTENCE, LX.ALMOST, LX.HEDGES, LX.MISSED, LX.MISSED_RESULT,
    LX.GENERAL_SENTENCE, LX.GENERAL_CLAUSE, LX.PSEUDO_TRIGGERS, LX.ENTRY_CUES, LX.EXIT_CUES, LX.STOP_CUES, LX.TARGET_CUES, LX.MONEY_UP, LX.MONEY_DOWN, LX.MONEY_NEUTRAL,
    LX.TRADE_NOUNS, LX.CONTRACT_NOUNS, LX.ACCOUNT_NOUNS, LX.TRADE_VERBS, LX.SWEEP_VERBS, LX.SWEEP_OBJECTS, LX.CLAUSE_STARTERS, LX.RISK_CUES, LX.SIZE_CUES, LX.POINT_NOUNS, LX.TICK_NOUNS,
    ...Object.values(LX.RULE_CONCEPTS), ...Object.values(LX.PHASE_CUES), LX.PLANNED_RR.words, LX.PLANNED_RR.got, LX.NOT_PNL_AFTER
  ]
  for (const list of lists) for (const phrase of list.split('|')) for (const word of phrase.split(' ')) words.add(word)
  for (const rule of ctx.rules) for (const word of straight(`${rule.text} ${rule.aliases ?? ''}`).toLowerCase().split(/[^a-z0-9']+/)) if (word) words.add(word)
  vocabularies.set(table, words)
  return words
}

/**
 * A word that is no word, one letter off a state word of his list (two for a word of eight letters
 * or more), is that state word when no real word is closer. Where a real word is as close ("scard":
 * scared, scar, card), only where a feeling is named (LX.FEELING_SLOT_PREV, or "and" with a state
 * word on its other side). A real word is never turned into a state.
 */
function nearStateWords(toks: Tok[], unknown: Array<{ tok: Tok; typed: string }>, ctx: ReaderContext, vocab: ReadonlySet<string>, speller: Speller, table: PhraseTable): void {
  const stateOf = new Map<string, string>()
  for (const item of ctx.mindset) for (const alias of [item.name.toLowerCase(), ...(item.aliases ?? '').split('|')]) if (/^[a-z]{4,}$/.test(alias) && !stateOf.has(alias)) stateOf.set(alias, item.id)
  const INTENSIFIERS = new Set(['very', 'so', 'really', 'pretty', 'too', 'kinda', 'super', 'pure', 'just', 'a', 'bit', 'my'])
  const phrases = [...table.values()].flat().filter((entry) => entry.type === 'mind' && entry.tokens.length > 1)
  for (const { tok, typed } of unknown) {
    // The corrector's own answer stands when the reader knows it; a loose match (lex) may be made sure here.
    if (vocab.has(tok.norm) && !tok.fuzzy) continue
    // "adrenaline rsh": the next word of a state's own phrase, one letter off, right after the words before it.
    const at = toks.indexOf(tok)
    const next = phrases.flatMap((entry) => entry.tokens.map((word, k) => ({ entry, word, k }))).find(({ entry, word, k }) => k > 0 && word.length >= 4 && Math.abs(word.length - typed.length) <= 1 && editDistance(typed, word) === 1 && entry.tokens.slice(0, k).every((part, j) => toks[at - k + j]?.norm === part && toks[at - k + j]!.sentence === tok.sentence))
    if (next) {
      tok.norm = next.word
      tok.fuzzy = false
      continue
    }
    if (typed.length < 4) continue
    const limit = typed.length >= 8 ? 2 : 1
    let best: string[] = []
    let bestDistance = limit + 1
    for (const word of stateOf.keys()) {
      if (Math.abs(word.length - typed.length) > limit) continue
      const distance = editDistance(typed, word)
      if (distance < bestDistance) {
        best = [word]
        bestDistance = distance
      } else if (distance === bestDistance) best.push(word)
    }
    if (best.length === 0 || bestDistance > limit || best.some((word) => stateOf.get(word) !== stateOf.get(best[0]!))) continue
    const real = speller.dictionary!.near(typed, bestDistance).map((near) => ({ word: near.word.toLowerCase(), distance: near.distance }))
    if (real.some((near) => near.distance < bestDistance)) continue
    if (real.some((near) => !stateOf.has(near.word))) {
      const same = (other: Tok | undefined): other is Tok => !!other && other.sentence === tok.sentence
      let before = toks[at - 1]
      if (same(before) && INTENSIFIERS.has(before.norm)) before = toks[at - 2]
      const after = toks[at + 1]
      const named = same(before) && S.feelingSlotPrev.has(before.norm)
      const joined = (same(before) && before.norm === 'and' && same(toks[toks.indexOf(before) - 1]) && stateOf.has(toks[toks.indexOf(before) - 1]!.norm)) || (same(after) && after.norm === 'and' && same(toks[at + 2]) && stateOf.has(toks[at + 2]!.norm))
      if (!named && !joined) continue
    }
    tok.norm = best[0]!
    tok.fuzzy = false
  }
}

function lex(text: string, ctx: ReaderContext, table: PhraseTable): Tok[] {
  const speller = ctx.speller && ctx.speller.ready ? ctx.speller : null
  const base = speller ? wordsWithContext(text, speller) : { tokens: tokenize(text), words: [] }
  const contexts = new Map<unknown, WordContext>(base.words.map((word) => [word.token, word.context]))
  const vocab = vocabulary(ctx, table)
  const fuzzyWords = [...vocab].filter((word) => word.length >= 5 && /^[a-z]+$/.test(word))
  const instrumentKeys = ctx.instruments.map((instrument) => instrument.key.toLowerCase())
  const toks: Tok[] = []
  const unknown: Array<{ tok: Tok; typed: string }> = []
  let previousEnd = 0
  for (const token of base.tokens) {
    const gap = text.slice(previousEnd, token.from)
    previousEnd = token.to
    const raw = token.text
    const typed = straight(raw).toLowerCase()
    // "didnt", "shouldve", "im": read with the apostrophe (wordFixes.ts CONTRACTIONS), word list or not.
    // "MNQZ6", "ESH27": a contract with its month and year is that market (LX.CONTRACT_CODE).
    const lower = token.kind === 'word' && CONTRACTIONS[typed] ? CONTRACTIONS[typed]!.toLowerCase() : (LX.CONTRACT_CODE.exec(typed)?.[1] ?? typed)
    const context = contexts.get(token)
    const tok: Tok = {
      i: toks.length, from: token.from, to: token.to, raw, norm: lower, kind: 'word', sentence: token.sentence, sentenceStart: token.sentenceStart, clause: 0, gap,
      fuzzy: false, market: context?.marketSentence ?? false, caps: /\p{Lu}/u.test(raw) && !/\p{Ll}/u.test(raw) && raw.length > 1, line: 0
    }
    if (token.kind !== 'word') {
      const num = parseNum(raw, instrumentKeys)
      if (num) {
        tok.kind = 'num'
        tok.num = num
      }
    } else if (!vocab.has(lower)) {
      // The corrector's answer, unless the reader knows the word as typed ("shoulda", "fomod", "tpd"). What it is not sure enough of
      // to write, and what he says without its g, is read here when it is one of the reader's words: "overiszed", "forcin it".
      const fixed = speller ? speller.withG(raw, context) ?? speller.fix(raw, context, (word) => vocab.has(word)) : null
      if (speller && /^[a-z]{3,}$/.test(lower) && !speller.check(raw, context)) unknown.push({ tok, typed: lower })
      if (fixed) tok.norm = straight(fixed).toLowerCase()
      else if (speller && lower.length >= 5 && !speller.check(raw, context)) {
        // Unknown and uncorrected ("sweeped", "swep"): the nearest word the reader itself uses.
        const limit = lower.length >= 8 ? 2 : 1
        let best: string[] = []
        let bestDistance = limit + 1
        for (const word of fuzzyWords) {
          if (Math.abs(word.length - lower.length) > limit || (word[0] !== lower[0] && limit === 2)) continue
          // Two letters swapped ("revnege") is one slip of the fingers.
          const distance = transposed(lower, word) ? 1 : editDistance(lower, word)
          if (distance < bestDistance) {
            best = [word]
            bestDistance = distance
          } else if (distance === bestDistance) best.push(word)
        }
        if (best.length > 0 && bestDistance <= limit && best.every((word) => word === best[0] || isInflectionOf(word, best[0]!) || word.slice(0, 4) === best[0]!.slice(0, 4))) {
          tok.norm = best[0]!
          tok.fuzzy = true
        }
      }
    }
    toks.push(tok)
  }
  if (speller && speller.dictionary) nearStateWords(toks, unknown, ctx, vocab, speller, table)
  // "b/e" is two word tokens for the tokenizer: one word for the reader.
  for (let i = 0; i + 1 < toks.length; i++) {
    const a = toks[i]!
    const b = toks[i + 1]!
    if (a.norm === 'b' && b.norm === 'e' && b.gap === '/') {
      a.norm = 'b/e'
      a.to = b.to
      a.raw = text.slice(a.from, a.to)
      toks.splice(i + 1, 1)
    }
  }
  // "7304 and a half": one price.
  for (let i = 0; i < toks.length; i++) {
    const a = toks[i]!
    const part = a.kind === 'num' && a.num!.kind === 'plain' && a.num!.intDigits >= 4 && a.num!.decimals === 0 ? partOfAPoint(text, a.to) : null
    const num = part ? parseNum(`${a.raw}${String(part.value).slice(1)}`, instrumentKeys) : null
    if (!part || !num) continue
    a.num = num
    a.to += part.length
    a.raw = text.slice(a.from, a.to)
    while (toks[i + 1] && toks[i + 1]!.from < a.to) toks.splice(i + 1, 1)
  }
  // "tp 1 at 6120": the 1 names the target.
  for (let i = 0; i + 1 < toks.length; i++) {
    const a = toks[i]!
    const b = toks[i + 1]!
    if (a.norm === 'tp' && b.kind === 'num' && b.num!.kind === 'plain' && b.num!.intDigits === 1 && b.num!.decimals === 0 && b.num!.value >= 1 && b.num!.value <= 3 && b.gap === ' ' && b.sentence === a.sentence) {
      a.norm = `tp${b.num!.value}`
      a.to = b.to
      a.raw = text.slice(a.from, a.to)
      toks.splice(i + 1, 1)
    }
  }
  // "re entered to early": the corrector writes "too" (wordFixes.ts TOO_WORDS); the reader reads it so.
  toks.forEach((tok, i) => {
    const after = toks[i + 1]
    if (tok.norm === 'to' && after && after.sentence === tok.sentence && TOO_WORDS.has(after.norm) && !['slow', 'high', 'low'].includes(after.norm)) tok.norm = 'too'
  })
  let line = 0
  let cursor = 0
  toks.forEach((tok, i) => {
    tok.i = i
    for (; cursor < tok.from; cursor++) if (text[cursor] === '\n') line++
    tok.line = line
  })
  return toks
}

/** 2. Clauses: at punctuation, and where a new clause plainly starts without any. */
function segment(toks: Tok[]): void {
  let clause = -1
  toks.forEach((tok, i) => {
    const next = toks[i + 1]
    const nextWord = next && next.sentence === tok.sentence ? next.norm : ''
    let starts = i === 0 || tok.sentenceStart || /[,;:()—–]|\s-\s|\.\.\./.test(tok.gap)
    if (!starts && tok.kind === 'word') {
      if (tok.norm === 'so') starts = S.soStarts.has(nextWord)
      else if (S.clauseStarters.has(tok.norm)) starts = true
      else if (tok.norm === 'and' || tok.norm === 'or') starts = S.subjects.has(nextWord) || isVerbLike(nextWord)
    }
    if (starts) clause++
    tok.clause = Math.max(0, clause)
  })
}

// ---------------------------------------------------------------- 3. phrase matching

type HitType = 'inst' | 'instClass' | 'dir' | 'biasw' | 'session' | 'setup' | 'conf' | 'mind' | 'mistake' | 'outcome' | 'dayresult' | 'runphrase' | 'firm' | 'akind' | 'account' | 'group'

interface PhraseEntry {
  type: HitType
  id: string
  tokens: string[]
  strong: boolean
  weak: boolean
  /** The alias has a negation word of its own ("no stop", "didn't sleep"): it is not negated by it. */
  selfNeg: boolean
  /** Made from LX.MINDSET_LACK ("wasn't" + "confident"): one word of LX.LACK_BETWEEN may stand inside. */
  lack?: boolean
}

interface Hit {
  type: HitType
  id: string
  start: number
  end: number
  strong: boolean
  weak: boolean
  selfNeg: boolean
}

type PhraseTable = Map<string, PhraseEntry[]>

const EMPHASIS = new Set(['way', 'really', 'just', 'kinda', 'far', 'fucking', 'freaking', 'literally', 'basically', 'totally', 'completely', 'it'])
const NEG_WORDS = new Set(["no", "not", "never", "without", "didn't", "couldn't", "can't", "don't", "wasn't"])
const tables = new WeakMap<ReaderContext, PhraseTable>()
/** A word shaped like account shorthand ("e1", "pa2"): LX.ACCOUNT_SHORTHAND and a number. */
const SHORTHAND = new RegExp(`^(?:${Object.values(LX.ACCOUNT_SHORTHAND).flat().join('|')})\\d{1,2}$`)

const words = (text: string): string[] => straight(text).toLowerCase().split(/[^a-z0-9'&!/+]+/).filter(Boolean)

function phraseTable(ctx: ReaderContext): PhraseTable {
  const cached = tables.get(ctx)
  if (cached) return cached
  const table: PhraseTable = new Map()
  const add = (type: HitType, id: string, aliases: string, options: { strong?: string; weak?: boolean } = {}): void => {
    const strong = new Set((options.strong ?? '').split('|'))
    for (const alias of aliases.split('|')) {
      const tokens = words(alias)
      if (tokens.length === 0) continue
      const entry: PhraseEntry = { type, id, tokens, strong: strong.has(alias), weak: options.weak ?? false, selfNeg: tokens.some((token) => NEG_WORDS.has(token)) }
      const list = table.get(tokens[0]!) ?? []
      if (!list.some((other) => other.type === type && other.id === id && other.tokens.join(' ') === tokens.join(' '))) list.push(entry)
      table.set(tokens[0]!, list)
    }
  }
  for (const instrument of ctx.instruments) add('inst', instrument.key, `${instrument.key.toLowerCase()}|${instrument.aliases}`)
  add('instClass', 'micro', LX.INSTRUMENT_CLASS.micro)
  add('instClass', 'mini', LX.INSTRUMENT_CLASS.mini)
  add('dir', 'long', LX.DIRECTION.long.strong)
  add('dir', 'long', LX.DIRECTION.long.weak, { weak: true })
  add('dir', 'short', LX.DIRECTION.short.strong)
  add('dir', 'short', LX.DIRECTION.short.weak, { weak: true })
  for (const [id, aliases] of Object.entries(LX.BIAS)) add('biasw', id, aliases)
  for (const [id, aliases] of Object.entries(LX.SESSIONS)) add('session', id, aliases)
  const list = (type: HitType, items: ListItem[]): void => {
    for (const item of items) add(type, item.id, `${item.name.toLowerCase()}${item.aliases ? `|${item.aliases}` : ''}`, { strong: item.strong })
  }
  list('setup', ctx.setups)
  list('conf', ctx.confluences)
  list('mind', ctx.mindset)
  // "wasnt confident", "no confidence": the lack of one state, read as another (LX.MINDSET_LACK).
  for (const [lacked, readAs] of Object.entries(LX.MINDSET_LACK)) {
    const from = ctx.mindset.find((item) => item.id === lacked)
    if (!from || !ctx.mindset.some((item) => item.id === readAs)) continue
    const spellings = [from.name.toLowerCase(), ...(from.aliases ?? '').split('|')].filter((alias) => /^[a-z]+$/.test(alias))
    for (const lead of LX.LACK_LEADS.split('|')) {
      for (const spelling of new Set(spellings)) {
        const tokens = [...lead.split(' '), spelling]
        const entries = table.get(tokens[0]!) ?? []
        entries.push({ type: 'mind', id: readAs, tokens, strong: true, weak: false, selfNeg: true, lack: true })
        table.set(tokens[0]!, entries)
      }
    }
    for (const tail of LX.LACK_TAILS.split('|')) {
      for (const spelling of new Set(spellings)) {
        const entries = table.get(spelling) ?? []
        entries.push({ type: 'mind', id: readAs, tokens: [spelling, ...tail.split(' ')], strong: true, weak: false, selfNeg: true })
        table.set(spelling, entries)
      }
    }
  }
  for (const [id, aliases] of Object.entries(LX.MINDSET_MAYBE)) if (ctx.mindset.some((item) => item.id === id)) add('mind', id, aliases, { strong: aliases, weak: true })
  list('mistake', ctx.mistakes)
  for (const [id, aliases] of Object.entries(LX.MISTAKE_MAYBE)) if (ctx.mistakes.some((item) => item.id === id)) add('mistake', id, aliases, { weak: true })
  for (const [id, aliases] of Object.entries(LX.OUTCOME)) add('outcome', id, aliases)
  add('dayresult', 'day', LX.DAY_RESULT)
  add('runphrase', 'run', LX.RUN_PHRASES)
  for (const [kind, aliases] of Object.entries(LX.ACCOUNT_KINDS)) add('akind', kind, aliases)
  const firms = new Set(ctx.accounts.filter((account) => !account.archived).map((account) => account.firm?.toLowerCase()).filter((firm): firm is string => !!firm))
  for (const [firm, aliases] of Object.entries(LX.FIRM_ALIASES)) add('firm', firm, aliases)
  for (const firm of firms) if (!LX.FIRM_ALIASES[firm]) add('firm', firm, firm)
  const active = ctx.accounts.filter((account) => !account.archived)
  const parts = new Map<string, Set<string>>()
  for (const account of active) {
    const tokens = words(account.name)
    for (let from = 0; from < tokens.length; from++) {
      for (let to = from + 2; to <= tokens.length; to++) {
        const slice = tokens.slice(from, to)
        // "PA 1" is as often typed "PA1": a name's letters and the number after them, written as one word.
        const glued = slice.reduce<string[]>((joined, token) => {
          const last = joined[joined.length - 1]
          if (last !== undefined && /^[a-z]+$/.test(last) && /^\d+$/.test(token)) joined[joined.length - 1] = last + token
          else joined.push(token)
          return joined
        }, [])
        for (const part of new Set([slice.join(' '), glued.join(' ')])) parts.set(part, (parts.get(part) ?? new Set()).add(account.id))
      }
    }
  }
  for (const account of active) add('account', account.id, account.name.toLowerCase())
  for (const [part, ids] of parts) if (ids.size === 1) add('account', [...ids][0]!, part)
  // His own words for an account ("e1", "the big one") are its names, when they name only that one.
  const own = new Map<string, Set<string>>()
  for (const account of active) for (const alias of (account.aliases ?? '').split('|').map((text) => words(text).join(' ')).filter(Boolean)) own.set(alias, (own.get(alias) ?? new Set()).add(account.id))
  for (const [alias, ids] of own) if (ids.size === 1) add('account', [...ids][0]!, alias)
  // "e1", "eval2", "pa1", "funded2": the one account of that kind whose name ends in that number.
  const short = new Map<string, Set<string>>()
  for (const account of active) {
    const number = words(account.name).slice(-1)[0] ?? ''
    if (!/^\d{1,2}$/.test(number)) continue
    for (const stem of LX.ACCOUNT_SHORTHAND[account.kind] ?? []) short.set(`${stem}${number}`, (short.get(`${stem}${number}`) ?? new Set()).add(account.id))
  }
  const taken = new Set([...own.keys(), ...active.map((account) => words(account.name).join(' ')), ...[...parts.keys()]])
  for (const [alias, ids] of short) if (ids.size === 1 && !taken.has(alias)) add('account', [...ids][0]!, alias)
  for (const group of ctx.groups) add('group', group.id, group.name.toLowerCase())
  tables.set(ctx, table)
  return table
}

/** One of `list` stands right after token `i`, in its sentence: its length in words, else 0. */
function wordsFollow(toks: Tok[], i: number, list: string[][]): number {
  for (const phrase of list) {
    if (phrase.every((part, offset) => toks[i + 1 + offset]?.norm === part && toks[i + 1 + offset]!.sentence === toks[i]!.sentence)) return phrase.length
  }
  return 0
}

function matchPhrases(text: string, toks: Tok[], table: PhraseTable): Hit[] {
  const found: Hit[] = []
  for (let i = 0; i < toks.length; i++) {
    const first = toks[i]!
    const keys = [first.norm, first.norm.replace(/'s$/, '')]
    for (const key of new Set(keys)) {
      for (const entry of table.get(key) ?? []) {
        let ok = true
        let at = i
        let skipped = false
        for (let j = 1; j < entry.tokens.length && ok; j++) {
          let tok = toks[++at]
          // One word of emphasis inside a phrase is looked through: "took profit way too early".
          if (tok && !skipped && tok.norm !== entry.tokens[j] && ((EMPHASIS.has(tok.norm) && ['mistake', 'mind', 'outcome'].includes(entry.type)) || (entry.lack === true && j === entry.tokens.length - 1 && S.lackBetween.has(tok.norm)))) {
            skipped = true
            tok = toks[++at]
          }
          // A phrase does not run across a comma: "went to the PA, 2 cons each" does not name "PA 2".
          ok = !!tok && tok.sentence === first.sentence && !/[,;:()]/.test(tok.gap) && (tok.norm === entry.tokens[j] || tok.norm.replace(/'s$/, '') === entry.tokens[j])
        }
        if (ok) found.push({ type: entry.type, id: entry.id, start: i, end: at, strong: entry.strong, weak: entry.weak, selfNeg: entry.selfNeg })
      }
    }
  }
  // ICT terms written out, however they are spaced or hyphenated ("buy-side liquidity").
  const SPELLED: Record<string, string> = { bisi: 'fvg', sibi: 'fvg', bb: 'breaker' }
  for (const term of spelledOutTerms(text)) {
    const inside = toks.filter((tok) => tok.from >= term.from && tok.to <= term.to)
    if (inside.length === 0) continue
    const id = SPELLED[term.code.toLowerCase()] ?? term.code.toLowerCase()
    found.push({ type: 'conf', id, start: inside[0]!.i, end: inside[inside.length - 1]!.i, strong: false, weak: false, selfNeg: false })
  }
  // "took out the asia low", "ran the highs", "london high taken".
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    if (S.sweepVerbs.has(tok.norm)) {
      for (let j = i + 1; j <= i + 5 && toks[j] && toks[j]!.clause === tok.clause; j++) {
        const word = toks[j]!.norm
        if (S.sweepObjects.has(word)) {
          found.push({ type: 'conf', id: 'sweep', start: i, end: j, strong: false, weak: false, selfNeg: false })
          break
        }
        if (!S.sweepBetween.has(word)) break
      }
    }
    if (S.sweepObjects.has(tok.norm)) {
      const next = toks[i + 1]
      const after = next && ['got', 'was', 'were', 'is', 'get', 'gets'].includes(next.norm) ? toks[i + 2] : next
      if (after && after.clause === tok.clause && ['taken', 'swept', 'raided', 'purged', 'cleared', 'ran', 'run'].includes(after.norm)) {
        found.push({ type: 'conf', id: 'sweep', start: i, end: after.i, strong: false, weak: false, selfNeg: false })
      }
    }
  }
  // "10am highs", "the 8:30 low": the high or low of a clock hour, a level like a session's (LX.HOUR_LEVEL).
  if ([...table.values()].some((entries) => entries.some((entry) => entry.type === 'conf' && entry.id === LX.HOUR_LEVEL.conf))) {
    toks.forEach((tok, i) => {
      // An hour is named by its start: 9am, 9:00, 8:30. "9:42" is a moment of the trade.
      if (tok.kind !== 'num' || tok.num!.kind !== 'time' || !tok.num!.ta || tok.num!.ta.m % 30 !== 0) return
      let noun = toks[i + 1]
      if (noun && ['am', 'pm', "o'clock", 'oclock'].includes(noun.norm)) noun = toks[i + 2]
      if (!noun || noun.sentence !== tok.sentence || noun.gap.trim() !== '' || !HOUR_LEVEL_NOUNS.has(noun.norm)) return
      found.push({ type: 'conf', id: LX.HOUR_LEVEL.conf, start: i, end: noun.i, strong: false, weak: false, selfNeg: false })
    })
  }
  // "be on the first one": breakeven, said as the first word of its clause and of one trade among several.
  toks.forEach((tok, i) => {
    const on = toks[i + 1]
    if (tok.norm !== 'be' || (i > 0 && toks[i - 1]!.clause === tok.clause) || !on || on.norm !== 'on' || on.clause !== tok.clause) return
    if (wordsFollow(toks, i + 1, RESULT_ON_NEXT)) found.push({ type: 'outcome', id: 'breakeven', start: i, end: i, strong: false, weak: false, selfNeg: false })
  })
  // Longest first within a type; a shorter hit of the same type inside a longer one goes.
  const kept: Hit[] = []
  for (const hit of found.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start)) {
    // "swept pdh", "took out the asia low": the sweep, and the level it was of, which is a confluence of its own.
    const level = hit.type === 'conf' && S.sweptLevels.has(hit.id)
    const clash = kept.some((other) => other.type === hit.type && hit.start <= other.end && other.start <= hit.end && !(level && other.id === 'sweep') && (other.id !== hit.id || (hit.start >= other.start && hit.end <= other.end)))
    if (!clash) kept.push(hit)
  }
  const inside = (hit: Hit, type: HitType): boolean => kept.some((other) => other.type === type && other !== hit && hit.start >= other.start && hit.end <= other.end)
  return kept
    .filter((hit) => {
      if (hit.type === 'instClass') return !inside(hit, 'inst')
      if (hit.type === 'outcome') return !inside(hit, 'runphrase') && !inside(hit, 'dayresult') && !inside(hit, 'mistake') && !ofAnotherThing(toks, hit)
      if (hit.type === 'session') return !inside(hit, 'conf')
      if (hit.type === 'akind') return !inside(hit, 'account')
      if (hit.type === 'firm') return !inside(hit, 'account')
      return true
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)
}

// ---------------------------------------------------------------- 4. modality

const RESULT_OF = set(LX.RESULT_OF)
const PAYS = set('lost|won|paid|stopped|got stopped|was stopped')
const BY_PRICE = /^(?:[a-z0-9]+ )?(?:ticks?|hair|points?|pts?|wick|candle|news|spike|sweep|move|dump|pump|pop|drop|retrace|bounce|low|lows|high|highs|market|fomc|cpi|few|couple|half|single|one)(?: |$)/
/** "Lost my notes", "won the football pool", "paid 98 for the reset", "got stopped by a cop", "lost pa1 to the drawdown": no trade's result. */
function ofAnotherThing(toks: readonly Tok[], hit: Hit): boolean {
  if (!PAYS.has(toks.slice(hit.start, hit.end + 1).map((tok) => tok.norm).join(' '))) return false
  const next = (step: number): string => (toks[hit.end + step]?.sentence === toks[hit.end]!.sentence && !/[,;:(–—]/.test(toks[hit.end + step]!.gap) ? toks[hit.end + step]!.norm : '')
  const verb = toks[hit.end]!.norm
  // ("Got stopped by 2 ticks", "by a hair", "by the news candle" is how his trade ended.)
  if (next(1) === 'by') return verb === 'stopped' && ['a', 'the', 'my', 'some', 'an'].includes(next(2)) && !BY_PRICE.test(toks.slice(hit.end + 3, hit.end + 6).map((tok) => tok.norm).join(' '))
  const he = ['', 'i', 'and', 'just', 'had', 'to', 'also', 'already'].includes(toks[hit.start - 1]?.sentence === toks[hit.start]!.sentence ? toks[hit.start - 1]!.norm : '')
  if (verb === 'paid') return ['up', 'attention', 'respect', 'commission', 'commissions', 'fees'].includes(next(1)) || (he && (next(1) === 'for' || (next(2) === 'for' && toks[hit.end + 1]!.kind === 'num')))
  if (verb === 'stopped') return false
  let step = 1
  while (['my', 'the', 'a', 'an', 'our', 'his', 'her', 'their', 'another', 'some', 'all', 'that', 'this', 'whole', 'fucking', 'damn'].includes(next(step))) step++
  const thing = toks[hit.end + step]
  if (step === 1 || !thing || next(step) === '' || thing.kind !== 'word') return !!thing && step === 1 && /^(?:pa|eval|e|acct?|xfa)\d+$/.test(next(1))
  return !RESULT_OF.has(thing.norm)
}

const NEG = 1
const CF = 2
const CFNEG = 4
const HYP = 8
const ALMOST = 16
const HEDGE = 32
const MISSED = 64
const GENERAL = 128
/** A softener (SOFTENERS): a hedge for facts, nothing for feelings. */
const SOFT = 256
/** With HYP: a plan, a wish or something only watched ("I'll short", "eyeing the MES short"), not a time ("until 6915.5"). */
const PLAN = 512
/** Someone else's, a tool's call or a replay's (reading/whose.ts): with GENERAL, so no fact of his, no feeling and no slip. */
const OTHER = 1024
/** "We", asked or supposed: his perhaps. */
const DOUBT = 2048
/** What the reader makes of words by whose they are: not his at all, his perhaps (offered), or only supposed. */
const WHO_FLAGS: Record<Who, number> = { other: GENERAL | OTHER, tool: GENERAL | OTHER, crowd: GENERAL | OTHER, practice: GENERAL | OTHER, we: HEDGE | DOUBT, asked: HEDGE | DOUBT, supposed: HYP | PLAN | DOUBT, tally: GENERAL | OTHER, count: 0, 'other day': 0 }

/** Someone else, a tool, or a "we": words held back because of who is named in them. */
const NAMED: ReadonlySet<Who> = new Set<Who>(['other', 'tool', 'we'])

export type Modality = 'fact' | 'neg' | 'cf' | 'cfneg' | 'hyp' | 'almost' | 'missed' | 'general' | 'hedge'

function modalityOfFlags(flags: number): Modality {
  if (flags & CFNEG) return 'cfneg'
  if (flags & CF) return 'cf'
  if (flags & NEG) return 'neg'
  if (flags & MISSED) return 'missed'
  if (flags & ALMOST) return 'almost'
  if (flags & HYP) return 'hyp'
  if (flags & GENERAL) return 'general'
  if (flags & (HEDGE | SOFT)) return 'hedge'
  return 'fact'
}

const phrases = (list: string): string[][] => list.split('|').map((phrase) => phrase.split(' ')).sort((a, b) => b.length - a.length)
const TRIGGERS = {
  pseudo: phrases(LX.PSEUDO_TRIGGERS),
  letGoNotReal: phrases(LX.LET_GO_THIS.notReal),
  negBack: phrases(LX.NEG_BACKWARD),
  cfNeg: phrases(LX.COUNTERFACTUAL_NEG),
  cf: phrases(LX.COUNTERFACTUAL),
  neg: phrases(LX.NEG_FORWARD),
  negShort: phrases(LX.NEG_SHORT),
  hyp: phrases(LX.HYPOTHETICAL),
  hypSentence: phrases(LX.HYPOTHETICAL_SENTENCE),
  watch: phrases(LX.WATCHING.words),
  watchTook: phrases(LX.WATCHING.took),
  almost: phrases(LX.ALMOST),
  hedge: phrases(LX.HEDGES),
  soft: phrases(LX.SOFTENERS),
  missed: phrases(LX.MISSED),
  /** Of LX.MISSED, an order of his that did not fill ("my limit didnt fill"), read before "didnt fill" is read as a level's. */
  unfilled: phrases(LX.MISSED).filter((phrase) => ['limit', 'order', 'orders', 'bid', 'offer'].includes(phrase[0]!)),
  missedResultBack: phrases(LX.MISSED_RESULT_BACK),
  generalSentence: phrases(LX.GENERAL_SENTENCE),
  generalClause: phrases(LX.GENERAL_CLAUSE)
}
/** "idea: short MES at 6915.5", "potential MES short": a sentence that is a plan (LX.IDEA_HEADS). */
const IDEA_HEADS = phrases(LX.IDEA_HEADS)
/** What he watches is his own after "my" ("watching my short work"), or its managing ("eyeing my tp", "for tp"): LX.WATCHING. */
const WATCH_OWN = new Set(LX.WATCHING.own.split('|'))
const WATCH_MANAGE = new Set(LX.WATCHING.manage.split('|'))
const HEDGE_CLOSERS = LX.HEDGE_CLOSERS.split('|').map((phrase) => phrase.split(' '))
const MISSED_WHOLE_CLAUSE = new Set(['sat', 'stayed', 'sidelined', 'on', "didn't", 'no', 'did', 'passed'])
const TAKE_DENIED = new Set(["didn't", 'did'])
/** A missed cue that points back at what was told before it ("but passed on it", "sat it out", "didnt pull the trigger": LX.LET_GO_BACK)... */
const MISSED_BACK = new Set(LX.LET_GO_BACK)
/** ... and those that point back only when they end their clause ("MES short 6915.5, skipped": LX.LET_GO.backBare)... */
const MISSED_BARE = new Set(LX.LET_GO.backBare.split('|'))
/** ... when the clause ends there, or only these follow. */
const MISSED_BACK_AFTER = phrases(LX.LET_GO_BACK_AFTER)
/** After a cue, he took it in the end: "didn't pull the trigger until 6915.5". */
const TAKEN_LATER = phrases(LX.TAKEN_LATER)
/** Before a cue, it nearly happened, so it did not: "almost didn't take the MES short" is his trade. */
const ALMOST_BEFORE = new Set(['almost', 'nearly'])
/** What a cue reaches ends before these: "skipped the MES short after I exited my MNQ long". */
const LET_GO_ENDS = new Set(LX.LET_GO_ENDS.split('|'))
/** After "didn't take" with no object, time: "it didn't take long to hit tp". */
const TAKE_TIME = new Set(['long', 'much', 'too', 'ages', 'forever'])
const MANAGED = { cues: new Set(LX.MISSED_MANAGED.cues.split('|')), owners: new Set(LX.MISSED_MANAGED.owners.split('|')), order: new Set(LX.MISSED_MANAGED.order.split('|')), words: phrases(LX.MISSED_MANAGED.words), notAfter: new Set(LX.MISSED_MANAGED.notAfter.split('|')) }
/** After what was managed, a noun of it ("the be move at 6910") and the words that lead in its price ("my exit at 6900"). */
const MANAGED_NOUNS = new Set(['move', 'level', 'price', 'point', 'area'])
const PRICE_LEADS = new Set(['at', '@', 'of', 'near', 'around', 'to'])
/** Between what was managed and a side, these say the side is the trade he was in ("missed my exit on the MES short"), not a setup's name ("missed the add short"). */
const PREPOSITIONS = new Set(['on', 'in', 'at', 'by', 'for', 'to', 'from', 'of', 'with', '@', 'into', 'off'])
const EXECUTED = {
  words: new Set(LX.EXECUTED.words.split('|')),
  pairs: new Set(LX.EXECUTED.pairs.split('|')),
  tookNot: phrases(LX.EXECUTED.tookNot),
  him: new Set(LX.EXECUTED.by.him.split('|')),
  between: new Set(LX.EXECUTED.by.between.split('|')),
  own: new Set(LX.EXECUTED.by.own.split('|'))
}
const MANAGED_BACK = { levels: new Set(LX.MANAGED_BACK.levels.split('|')), after: phrases(LX.MANAGED_BACK.after) }
const TOLD_OUT = { out: new Set(LX.TOLD_OUT.out.split('|')), setupResults: new Set(LX.TOLD_OUT.setupResults.split('|')), others: new Set(LX.TOLD_OUT.others.split('|')) }
const OTHER_SUBJECTS = new Set(LX.OTHER_SUBJECTS.split('|'))
const OTHER_PEOPLE = new Set(LX.OTHER_PEOPLE.split('|'))
const MARKET_MISSES = { cues: new Set(LX.MARKET_MISSES.cues.split('|')), orders: new Set(LX.MARKET_MISSES.orders.split('|')) }
/** Before a market that is the subject of its clause, only these: "the es skipped the fvg", "and price missed my tp". */
const SUBJECT_LEADS = new Set(['the', 'and', 'but', 'so', 'then', 'just', 'also', 'ok', 'well', 'lol'])
/** Between the subject and its verb: "price just missed my tp", "PA2 also skipped it", "eval 2 didnt take it". */
const SUBJECT_BETWEEN = new Set(['just', 'also', 'still', 'again', 'barely', 'only', 'literally', 'totally', 'completely', 'basically', 'even', 'kinda', 'prob', 'probably'])
/** After a skip, the market's way of moving: "price skipped over the fvg". */
const SKIP_PAST = new Set(['over', 'past', 'through'])
/** A cue led by one of these was a denial before it was a cue, and is read as one again when it is not his or it manages his trade ("price skipped the fvg", "never took partials"). */
const NEG_LED = new Set(['skipped', 'never', "didn't", 'did', 'not'])
/** "wanted to short 7412 but chickened out": a wish, up to its "but" (resolveMissed)... */
const WISHES = [['wanted', 'to'], ['was', 'going', 'to'], ['was', 'gonna']]
/** ... or up to one of these after a comma, an "and" or a full stop: "wanted to short MES at 6915.5, chickened out", "was gonna short mes at 6915.5. didnt". */
const WISH_MANAGES = new Set(['add', 'cut', 'close', 'cover', 'hold', 'move', 'trail', 'trim', 'scale', 'exit', 'flatten'])
/** After a side that stands behind a price: "7304 short of the high", "7331 long gone", "7319 short squeeze". */
const SIDE_GOES_ON = new Set(['of', 'gone', 'ago', 'time', 'squeeze', 'covering', 'interest', 'sellers', 'buyers', 'traders', 'side', 'before', 'after', 'wick', 'wicks', 'term', 'bias', 'signal', 'signals', 'alert'])
/** Closing what is said of a price, and before one: he got out there. */
const CLOSED_THERE = new Set(['covered', 'cover', 'done', 'closed', 'exited', 'flat', 'flattened', 'cashed'])
const GOT_OUT = new Set(['bailed', 'bail', 'puked', 'cashed', 'unloaded', 'cut', 'scratched', 'dumped', 'covering', 'rode', 'trailed'])
const WISH_ENDS = new Set(['chickened', 'hesitated', 'froze', 'bailed', "didn't", 'did', 'never', 'passed', 'skipped', 'missed', 'scared', 'got', 'was'])
const WISH_ENDS_AFTER = new Map([['got', 'scared'], ['was', 'scared'], ['did', 'not']])
const IN_TRADE = {
  phrases: phrases(LX.IN_TRADE.phrases),
  places: new Set(LX.IN_TRADE.places.split('|')),
  objects: new Set(LX.IN_TRADE.objects.split('|')),
  trade: new Set(LX.IN_TRADE.trade.split('|')),
  not: new Set(LX.IN_TRADE.not.split('|'))
}
const DETERMINERS = new Set(['the', 'my', 'a', 'an', 'this', 'that', 'his', 'our'])
/** Before an account, these make it where he saw it, not who did not take it: "saw the short on eval didnt take it". */
const PLACE_LEADS = new Set(['on', 'in', 'for', 'with'])
/** Before a plain "buy" or "sell", words that make it a trade he names: "would buy here", "looking to buy the dip". */
const SIDE_VERB_LEADS = new Set(['would', 'to', 'will', "i'll", 'gonna', 'wanna', 'should', 'could', 'might', 'gotta'])
/** Before "longs" or "shorts", words that make them the crowd: "faded the longs", "trapped shorts". */
const CROWD_PREV = new Set(['the', 'trapped', 'faded', 'fade', 'fading', 'against', 'squeezed', 'squeezing', 'liquidated', 'late'])

/** The tokens of an account, a kind, a firm, a group, the copier or shorthand ("PA2"): one of his accounts, not he. */
function accountAt(toks: Tok[], hits: readonly Hit[], k: number): boolean {
  const tok = toks[k]!
  return S.copier.has(tok.norm) || S.accountNouns.has(tok.norm) || SHORTHAND.test(tok.norm) || hits.some((hit) => ['account', 'akind', 'firm', 'group'].includes(hit.type) && hit.start <= k && k <= hit.end)
}

/**
 * Nearly, or in the end: the not-taken cue of `n` words at `i` is no setup let go. "almost didn't take
 * the MES short", "nearly passed on it" (he took it); "didn't pull the trigger until 6915.5", "... right
 * away on the MES short, got in late" (he did, later); "it didn't take long to hit tp" (time). The words
 * before "almost" ("almost", "nearly"): 1 when one stands there, else 0, and -1 when the cue is not one
 * for the other reasons.
 */
function tookItAnyway(toks: Tok[], i: number, n: number): number {
  const tok = toks[i]!
  if (i > 0 && toks[i - 1]!.sentence === tok.sentence && ALMOST_BEFORE.has(toks[i - 1]!.norm)) return 1
  // "Wish i never took it": he did.
  if (i > 1 && toks[i - 2]!.sentence === tok.sentence && toks[i - 1]!.norm === 'i' && /^wish(?:ed)?$/.test(toks[i - 2]!.norm)) return -1
  for (let k = i + n - 1; k + 1 < toks.length && toks[k + 1]!.clause === tok.clause; k++) if (wordsFollow(toks, k, TAKEN_LATER) > 0) return -1
  const after = toks[i + n]
  if ((tok.norm === "didn't" || tok.norm === 'did') && n <= 3 && toks[i + n - 1]!.norm === 'take' && after && after.clause === tok.clause && TAKE_TIME.has(after.norm)) return -1
  return 0
}

/**
 * "missed my exit on the MES short", "never took partials on the MES short", "didn't take the first tp",
 * "skipped my checklist on this short": the managing of a trade he was in (LX.MISSED_MANAGED), never a
 * setup he did not take. The last token of what it manages (its word, and a price said with it: "missed
 * my exit at 6900"), or -1. Not "missed the stop hunt long", "missed the stop sweep short", "missed the
 * add short at 7412": a setup, named by those words or by its side.
 */
function managed(toks: Tok[], hits: readonly Hit[], i: number, n: number): number {
  const same = (k: number): boolean => !!toks[k] && toks[k]!.sentence === toks[i]!.sentence && toks[k]!.clause === toks[i]!.clause
  if (!MANAGED.cues.has(toks.slice(i, i + n).map((tok) => tok.norm).join(' '))) return -1
  let at = i + n - 1
  // "my first tp", "half my size", "the 1m confirmation": an owner and an order (or a timeframe), either way round.
  for (let step = 0; step < 2; step++) {
    if (same(at + 1) && MANAGED.owners.has(toks[at + 1]!.norm)) at++
    if (same(at + 1) && (MANAGED.order.has(toks[at + 1]!.norm) || toks[at + 1]!.num?.kind === 'tf')) at++
  }
  const length = same(at + 1) ? wordsFollow(toks, at, MANAGED.words) : 0
  if (length === 0) return -1
  let end = at + length
  if (same(end + 1) && MANAGED.notAfter.has(toks[end + 1]!.norm)) return -1
  for (let k = end + 1; k <= end + 2 && same(k) && !PREPOSITIONS.has(toks[k]!.norm) && toks[k]!.kind !== 'num'; k++) {
    if (hits.some((hit) => hit.type === 'dir' && !hit.weak && hit.start === k)) return -1
  }
  if (same(end + 1) && MANAGED_NOUNS.has(toks[end + 1]!.norm)) end++
  if (same(end + 1) && PRICE_LEADS.has(toks[end + 1]!.norm) && same(end + 2) && toks[end + 2]!.kind === 'num') end += 2
  else if (same(end + 1) && toks[end + 1]!.num?.kind === 'plain') end++
  return end
}

/**
 * Not his, the not-taken cue of `n` words at `i`: who did not take it is someone else. The word before it
 * in its clause (past "just", "also" and numbers) is one of his accounts, the copier or a person ("PA2
 * didnt take it", "eval 2 didnt take it", "one account passed on it", "he passed on it"), or price or a
 * market that opens its clause, with a verb a market does (LX.MARKET_MISSES: "price missed my tp by 2
 * ticks", "es skipped the fvg and ran"), unless what it missed is an order of his ("price missed my entry
 * by a tick" is a trade he did not get). "short MES didn't take it" is his: the market is his setup's. A
 * skip is not his either when an account, a kind, a firm or a group follows it in its clause ("skipped PA
 * 1", "skipped it on PA2"), or it is the market moving past a level ("skipped over the fvg").
 */
function notHis(toks: Tok[], hits: readonly Hit[], i: number, n: number): boolean {
  const tok = toks[i]!
  let k = i - 1
  while (k >= 0 && toks[k]!.clause === tok.clause && (toks[k]!.kind === 'num' || SUBJECT_BETWEEN.has(toks[k]!.norm))) k--
  const before = k >= 0 && toks[k]!.clause === tok.clause ? toks[k]! : null
  // "saw the short at 6915.5 on eval didnt take it": where he saw it, not who did not take it.
  let lead = before ? (hits.find((hit) => hit.start <= before.i && before.i <= hit.end)?.start ?? before.i) - 1 : -1
  while (lead >= 0 && ['my', 'the', 'a'].includes(toks[lead]!.norm)) lead--
  const place = lead >= 0 && toks[lead]!.clause === tok.clause && PLACE_LEADS.has(toks[lead]!.norm)
  if (before && !place && (accountAt(toks, hits, before.i) || OTHER_PEOPLE.has(before.norm))) return true
  if (before && (MARKET_MISSES.cues.has(tok.norm) || MARKET_MISSES.cues.has(toks.slice(i, i + 2).map((part) => part.norm).join(' ')))) {
    const market = hits.find((hit) => (hit.type === 'inst' || hit.type === 'instClass') && hit.start <= before.i && before.i <= hit.end)
    let start = market ? market.start : before.i
    while (start > 0 && toks[start - 1]!.clause === tok.clause && SUBJECT_LEADS.has(toks[start - 1]!.norm)) start--
    const subject = (OTHER_SUBJECTS.has(before.norm) || !!market) && (start === 0 || toks[start - 1]!.clause !== tok.clause)
    if (subject && !ordersAfter(toks, hits, i + n)) return true
  }
  if (tok.norm !== 'skipped') return false
  const after = toks[i + n]
  if (after && after.sentence === tok.sentence && after.clause === tok.clause && n === 1 && SKIP_PAST.has(after.norm)) return true
  for (let j = i + n; j < toks.length && toks[j]!.clause === tok.clause; j++) if (accountAt(toks, hits, j)) return true
  return false
}

/**
 * He is who did what the `length` words at `k` say (LX.EXECUTED.by): the clause opens with them ("took the MES short", "8:44
 * shorted MES", "still holding"), or "i", "and", "so" stand before them, or his own order or position does ("my order got
 * filled"), or it was done to his ("filled my order", "stopped me out"). "my buddy took the MES short", "the room took it", "es
 * took the highs", "longs got stopped out", "price is still in the range", "we entered the fvg" are someone else's.
 */
function doneByHim(toks: Tok[], k: number, length = 1): boolean {
  const clause = toks[k]!.clause
  const then = toks[k + length]
  if (then && then.clause === clause && (then.norm === 'me' || (then.norm === 'my' && EXECUTED.own.has(toks[k + length + 1]?.norm ?? '')))) return true
  for (let j = k - 1; j >= 0 && toks[j]!.clause === clause; j--) {
    const word = toks[j]!.norm
    // "So i market sold 7332.5": how he got in, not what the market did.
    if (j === k - 1 && word === 'market' && ['i', 'just'].includes(toks[j - 1]?.norm ?? '') && toks[j - 1]!.clause === clause) return true
    if (EXECUTED.him.has(word)) return true
    if (toks[j]!.kind === 'num' || EXECUTED.between.has(word) || (['at', '@', 'around', 'about'].includes(word) && toks[j + 1]?.kind === 'num')) continue
    return EXECUTED.own.has(word) && toks[j - 1]?.norm === 'my' && toks[j - 1]!.clause === clause
  }
  return true
}

/** From `j` in its clause, past "my", "the", a side or a market, an order of his: "my entry", "my short entry", "the entry on the es short", "me". */
function ordersAfter(toks: Tok[], hits: readonly Hit[], j: number): boolean {
  const clause = toks[j - 1]?.clause
  for (let k = j; k < toks.length && toks[k]!.clause === clause && k < j + 4; k++) {
    if (MARKET_MISSES.orders.has(toks[k]!.norm)) return true
    if (!DETERMINERS.has(toks[k]!.norm) && !hits.some((hit) => (hit.type === 'dir' || hit.type === 'inst') && hit.start <= k && k <= hit.end)) return false
  }
  return false
}
const QUESTION_OPENERS = new Set(LX.QUESTION_OPENERS.split('|'))
const QUESTION_SUBJECTS = new Set(LX.QUESTION_SUBJECTS.split('|'))
const LABEL_OPENERS = new Set(['rule', 'rules', 'lesson', 'lessons', 'reminder', 'takeaway', 'note'])
const STUDY = new Set(LX.STUDY_WORDS.split('|'))

/** `asks`: the words he only asks with (reading/whose.ts). In a sentence that tells a trade beside them ("long 7304 out 7311, good trade or luck?"), nothing else is in doubt. */
function modalityFlags(toks: Tok[], hits: Hit[], text = '', taken = false, asks: readonly PassSpan[] = []): number[] {
  const flags = toks.map(() => 0)
  const asking = toks.map((tok) => asks.some((span) => tok.from >= span.from && tok.to <= span.to))
  const toldBeside = (i: number): boolean => {
    const beside = toks.filter((tok, k) => tok.sentence === toks[i]!.sentence && !asking[k])
    return asking.some((one, k) => one && toks[k]!.sentence === toks[i]!.sentence) && beside.some((tok) => tok.num?.kind === 'plain' && tok.num.value >= 1000) && beside.some((tok) => hits.some((hit) => hit.type === 'dir' && hit.start === tok.i))
  }
  /** The not-taken cues read (their tokens); the ones that point back at what was told before them; and those that head what follows them ("Missed: MES short 6915.5"). */
  const cueToks = new Set<number>()
  const backs: Array<{ i: number; n: number; bare: boolean }> = []
  const heads: number[] = []
  const used = toks.map(() => false)
  // A lexicon alias with its own negation word keeps it ("no stop", "didn't sleep"). Not from the not-taken cues: "didnt pull the trigger" is one.
  const own = toks.map(() => false)
  for (const hit of hits) if (hit.selfNeg) for (let i = hit.start; i <= hit.end; i++) own[i] = true
  const matchAt = (i: number, list: string[][], through = false): number => {
    for (const phrase of list) {
      let ok = true
      for (let j = 0; j < phrase.length && ok; j++) {
        const tok = toks[i + j]
        ok = !!tok && !used[i + j] && (through || !own[i + j]) && tok.sentence === toks[i]!.sentence && tok.norm === phrase[j]
      }
      if (ok) return phrase.length
    }
    return 0
  }
  const clauseStart = (i: number): number => {
    let j = i
    while (j > 0 && toks[j - 1]!.clause === toks[i]!.clause) j--
    return j
  }
  const clauseEnd = (i: number): number => {
    let j = i
    while (j + 1 < toks.length && toks[j + 1]!.clause === toks[i]!.clause) j++
    return j
  }
  const sentenceStart = (i: number): number => {
    let j = i
    while (j > 0 && toks[j - 1]!.sentence === toks[i]!.sentence) j--
    return j
  }
  const sentenceEnd = (i: number): number => {
    let j = i
    while (j + 1 < toks.length && toks[j + 1]!.sentence === toks[i]!.sentence) j++
    return j
  }
  const mark = (from: number, to: number, flag: number): void => {
    for (let i = Math.max(0, from); i <= Math.min(toks.length - 1, to); i++) flags[i]! |= flag
  }
  const claim = (i: number, length: number): void => {
    for (let j = i; j < i + length; j++) used[j] = true
  }
  const pass = (list: string[][], apply: (i: number, length: number) => void, keep = false, through = false): void => {
    for (let i = 0; i < toks.length; i++) {
      const length = matchAt(i, list, through)
      if (length === 0) continue
      apply(i, length)
      if (!keep) claim(i, length)
      i += length - 1
    }
  }
  /** What a not-taken cue reaches ends before a word that starts another thought: "skipped the MES short after I exited my MNQ long". */
  const reach = (from: number, to: number): number => {
    for (let k = from; k <= to; k++) if (LET_GO_ENDS.has(toks[k]!.norm)) return k - 1
    return to
  }
  // A not-taken cue (LX.MISSED): what it says was not taken, what it points back at, or what it heads.
  const letGo = (i: number, n: number): void => {
    const lead = toks[i]!.norm
    const neg = NEG_LED.has(lead)
    // "almost didn't take the MES short", "didn't pull the trigger until 6915.5": he took it after all. Its words read as facts.
    const after = tookItAnyway(toks, i, n)
    if (after !== 0) {
      if (after > 0) used[i - 1] = true
      return
    }
    // "missed my exit on the MES short", "never took partials": the trade he was in, managed. A denial reads as one, and what was
    // managed ("missed my exit at 6900") is no fill; the rest reads as it stands.
    const end = managed(toks, hits, i, n)
    if (end >= 0) {
      if (neg) mark(i + 1, Math.min(clauseEnd(i), i + 6), NEG)
      else mark(i, end, NEG)
      return
    }
    // "price skipped the fvg", "PA2 didnt take it", "the copier never took it on PA2": not his, read as the denial it was before it was a cue.
    if (notHis(toks, hits, i, n)) {
      if (neg) mark(i + 1, Math.min(clauseEnd(i), i + 6), NEG)
      return
    }
    // "didnt take it on the personal": an account left out (resolveLegStatus), not a trade not taken. "didn't pull the trigger on the MES short" is one.
    if (TAKE_DENIED.has(lead) && toks[i + n]?.norm === 'on' && toks[i + n]!.clause === toks[i]!.clause && [1, 2, 3].some((step) => toks[i + n + step]?.clause === toks[i]!.clause && accountAt(toks, hits, i + n + step))) {
      mark(i + 1, Math.min(clauseEnd(i), i + 6), NEG)
      return
    }
    for (let j = i; j < i + n; j++) cueToks.add(j)
    // He said he took it after all ("I took it"): the cue is read, and nothing it says of a trade is held back.
    if (taken) return
    if (MISSED_WHOLE_CLAUSE.has(lead)) mark(clauseStart(i), reach(i + n, clauseEnd(i)), MISSED)
    else {
      // "missed the stop entry on the MES short at 6915.5": the price told with the setup is the setup's, past the seven words.
      let to = reach(i + n, Math.min(clauseEnd(i), i + n + 7))
      if (to < clauseEnd(i) && ['at', '@'].includes(toks[to]!.norm) && toks[to + 1]?.kind === 'num') to += 1
      else if (to + 1 < clauseEnd(i) && ['at', '@'].includes(toks[to + 1]!.norm) && toks[to + 2]?.kind === 'num' && toks[to + 2]!.clause === toks[i]!.clause) to += 2
      mark(i + n, to, MISSED)
    }
    // "never shorted MES at 6915.5": the side in the cue itself is the one not taken.
    if (hits.some((hit) => hit.type === 'dir' && hit.start >= i && hit.end < i + n)) mark(i, i + n - 1, MISSED)
    const phrase = toks.slice(i, i + n).map((tok) => tok.norm).join(' ')
    const last = toks[i + n - 1]!
    const next = toks[i + n]
    const ends = !next || next.sentence !== last.sentence || next.clause !== last.clause
    // "saw a short at 6120 but passed on it", "the judas at 9:35, didnt take it", "MES short 6915.5, skipped": "it" is what was said before (resolved below).
    if ((MISSED_BACK.has(phrase) || MISSED_BARE.has(phrase)) && (ends || wordsFollow(toks, i + n - 1, MISSED_BACK_AFTER) > 0)) backs.push({ i, n, bare: !MISSED_BACK.has(phrase) })
    // "Missed: MES short 6915.5", "no entry, MES short 6915.5", "sat that one out, MES short 6915.5": it heads the rest of its sentence.
    if (ends && next && next.sentence === last.sentence && clauseStart(i) === sentenceStart(i) && (/:/.test(next.gap) || (/,/.test(next.gap) && S.missedTrading.has(phrase)))) heads.push(i + n)
  }
  pass(TRIGGERS.pseudo, () => undefined)
  // "my limit didnt fill on the MES short": before "didnt fill" is read as a level that never filled ("the fvg never filled"), an order of his that did not.
  pass(TRIGGERS.unfilled, letGo, false, true)
  pass(TRIGGERS.negBack, (i) => mark(Math.max(clauseStart(i), i - 3), i - 1, NEG))
  pass(TRIGGERS.cfNeg, (i, n) => mark(i + n, Math.min(clauseEnd(i), i + n + 9), CFNEG))
  pass(TRIGGERS.cf, (i, n) => mark(i + n, Math.min(clauseEnd(i), i + n + 9), CF))
  // "idk either way i longed it": the doubt is about what came before.
  pass(TRIGGERS.hedge, (i, n) => mark(clauseStart(i), wordsFollow(toks, i + n - 1, HEDGE_CLOSERS) > 0 ? i + n - 1 : clauseEnd(i), HEDGE))
  pass(TRIGGERS.soft, (i) => mark(clauseStart(i), clauseEnd(i), SOFT))
  pass(TRIGGERS.missed, letGo, false, true)
  pass(TRIGGERS.neg, (i, n) => mark(i + n, Math.min(clauseEnd(i), i + n + 5), NEG))
  pass(TRIGGERS.negShort, (i, n) => mark(i + n, Math.min(clauseEnd(i), i + n + 2), NEG))
  pass(TRIGGERS.hypSentence, (i) => {
    let end = clauseEnd(i)
    while (toks[end + 1] && toks[end + 1]!.sentence === toks[i]!.sentence && ['and', 'then', 'or', 'also', 'plus'].includes(toks[end + 1]!.norm)) end = clauseEnd(end + 1)
    mark(clauseStart(i), end, HYP | PLAN)
  })
  pass(TRIGGERS.almost, (i, n) => mark(i + n, Math.min(clauseEnd(i), i + n + 5), ALMOST))
  pass(TRIGGERS.hyp, (i, n) => mark(i + n, clauseEnd(i), ['until', 'til', 'till'].includes(toks[i]!.norm) ? HYP : HYP | PLAN), true)
  pass(
    TRIGGERS.generalSentence,
    (i) => {
      let end = clauseEnd(i)
      while (toks[end + 1] && toks[end + 1]!.sentence === toks[i]!.sentence && !['but', 'tho', 'though', 'however', 'so', 'although', 'except'].includes(toks[end + 1]!.norm)) end = clauseEnd(end + 1)
      mark(i, end, GENERAL)
    },
    true
  )
  pass(TRIGGERS.generalClause, (i, n) => (toks[i]!.norm === 'max' ? mark(i, i + n + 2, GENERAL) : mark(clauseStart(i), clauseEnd(i), GENERAL)), true)
  // "idea: short MES at 6915.5", "potential MES short at 6915.5": the sentence is a plan, not what happened (LX.IDEA_HEADS).
  toks.forEach((tok, i) => {
    const length = tok.sentenceStart ? IDEA_HEADS.find((parts) => parts.every((part, offset) => toks[i + offset]?.norm === part && toks[i + offset]!.sentence === tok.sentence))?.length ?? 0 : 0
    const next = toks[i + length]
    // "plan: ...", "potential short ...": the head, then a colon or a market or side of the setup.
    if (length > 0 && next && next.sentence === tok.sentence && (/:/.test(next.gap) || hits.some((hit) => (hit.type === 'inst' || hit.type === 'dir') && hit.start === next.i))) mark(i, sentenceEnd(i), HYP | PLAN)
  })
  // "Rule: ...", "Lesson ...", "always ...", "remember ...": the sentence is an instruction, not what happened.
  toks.forEach((tok, i) => {
    if (!tok.sentenceStart || tok.kind !== 'word') return
    if (LABEL_OPENERS.has(tok.norm) || ['always', 'remember', 'avoid'].includes(tok.norm)) mark(i, sentenceEnd(i), GENERAL)
    // "stop chasing after 10am"
    if (tok.norm === 'stop' && /ing$/.test(toks[i + 1]?.norm ?? '') && toks[i + 1]!.sentence === tok.sentence) mark(i, sentenceEnd(i), GENERAL)
  })
  // "was that a breaker or an ob idk", "is it a judas swing lol": a question typed without its "?" (a clause
  // that opens with the verb before "that", "it", "this" or "i") says nothing for sure either.
  toks.forEach((tok, i) => {
    const next = toks[i + 1]
    if (clauseStart(i) !== i || !QUESTION_OPENERS.has(tok.norm) || !next || next.clause !== tok.clause || !QUESTION_SUBJECTS.has(next.norm)) return
    // "was it a win" asks; "is it ok to ..." and "was i up" tell nothing different, so a clause of two words is left alone.
    if (clauseEnd(i) - i < 2) return
    if (toldBeside(i)) return
    mark(i, clauseEnd(i), HEDGE)
  })
  // "was that a breaker or an ob?": a question he asks himself says nothing for sure.
  toks.forEach((tok, i) => {
    const next = toks[i + 1]
    if (next ? next.sentence !== tok.sentence && next.gap.includes('?') : text.slice(tok.to).includes('?')) {
      if (toldBeside(i)) return
      let start = i
      while (start > 0 && toks[start - 1]!.sentence === tok.sentence) start--
      mark(start, i, HEDGE)
    }
  })
  // A sentence about a backtest, a replay or a video is study, not a trade taken.
  toks.forEach((tok, i) => {
    if (STUDY.has(tok.norm)) {
      let start = i
      while (start > 0 && toks[start - 1]!.sentence === tok.sentence) start--
      mark(start, sentenceEnd(i), GENERAL)
    }
  })
  const fact = (k: number): boolean => (flags[k]! & (NEG | CF | CFNEG | HYP | ALMOST | GENERAL | MISSED)) === 0
  const hitAt = (k: number, types: readonly HitType[]): Hit | undefined => hits.find((hit) => types.includes(hit.type) && hit.start <= k && k <= hit.end)
  const his = (k: number, length = 1): boolean => doneByHim(toks, k, length)
  // A word of a trade he took (LX.EXECUTED), said as a fact and as his own: no "didnt take it" points back past it.
  const executed = (k: number): boolean => {
    const tok = toks[k]!
    const next = toks[k + 1] && toks[k + 1]!.sentence === tok.sentence ? toks[k + 1]! : null
    const pair = !!next && EXECUTED.pairs.has(`${tok.norm} ${next.norm}`)
    if (!EXECUTED.words.has(tok.norm) && !pair) return false
    if (cueToks.has(k) || !fact(k)) return false
    // "took a look", "took a quick break", "took forever": no trade ("took a second long" is one).
    if (tok.norm === 'took') {
      let j = k
      if (['a', 'my', 'some', 'its'].includes(toks[j + 1]?.norm ?? '')) j++
      if (['quick', 'little', 'short'].includes(toks[j + 1]?.norm ?? '') && j > k) j++
      const length = toks[j + 1]?.sentence === tok.sentence ? wordsFollow(toks, j, EXECUTED.tookNot) : 0
      const then = toks[j + 1 + length]
      if (length > 0 && !(then && then.sentence === tok.sentence && (hits.some((hit) => hit.type === 'dir' && hit.start === then.i) || S.tradeNouns.has(then.norm)))) return false
    }
    // "market sold off", "the fvg filled": the market's.
    if (next?.norm === 'off' || hits.some((hit) => hit.type === 'conf' && hit.id === 'sweep' && hit.start <= k && k <= hit.end)) return false
    return his(k, pair ? 2 : 1)
  }
  // The end of a trade, or its result, said as a fact (LX.TOLD_OUT): "MES short 6915.5 out 6913", "tp hit", "for a loss", "+$10".
  const toldOut = (k: number): boolean => {
    const tok = toks[k]!
    if (!fact(k)) return false
    const next = toks[k + 1]
    if (TOLD_OUT.out.has(tok.norm) && next && next.sentence === tok.sentence && (next.kind === 'num' || (['at', '@'].includes(next.norm) && toks[k + 2]?.kind === 'num'))) return true
    if (tok.kind === 'num') return (tok.num!.kind === 'money' || tok.num!.kind === 'r') && tok.num!.sign !== 0
    // "for 8 pts", "for 2r": a result.
    if (tok.norm === 'for' && next?.kind === 'num' && (next.num!.kind === 'r' || next.num!.kind === 'money' || S.pointNouns.has(toks[k + 2]?.norm ?? '') || S.tickNouns.has(toks[k + 2]?.norm ?? ''))) return true
    const result = hitAt(k, ['outcome'])
    if (!result || result.start !== k || TOLD_OUT.setupResults.has(toks.slice(result.start, result.end + 1).map((part) => part.norm).join(' '))) return false
    // "longs got stopped out and the MES short at 6915.5 showed up": the crowd's, not his.
    const before = toks[k - 1]
    return !(before && before.clause === tok.clause && (TOLD_OUT.others.has(before.norm) || OTHER_PEOPLE.has(before.norm)))
  }
  /** Of [from, to): nothing says anything of a trade (no number, market, side, setup, confluence, trade word, execution or account). */
  const saysNothing = (from: number, to: number): boolean => {
    for (let k = from; k < to; k++) {
      const tok = toks[k]!
      if (tok.kind === 'num' || hitAt(k, ['inst', 'instClass', 'dir', 'setup', 'conf', 'account', 'akind', 'firm', 'group']) || S.tradeNouns.has(tok.norm) || S.notTakenObjects.has(tok.norm) || EXECUTED.words.has(tok.norm)) return false
    }
    return true
  }
  // Watched, and then in it: "eyeing the MES short at 6915.5, im in", "stalking the short at 6915.5 on MES, got it".
  const tookHere = (k: number): boolean => {
    if (executed(k)) return true
    const length = wordsFollow(toks, k - 1, TRIGGERS.watchTook)
    return length > 0 && fact(k) && (['im', "i'm"].includes(toks[k]!.norm) || his(k, length))
  }
  // What he watches is his own position or its managing: "watching my short work", "eyeing my tp on the MES short", "watching for
  // the target on the short", "eyeing 6913 for tp", "watching the MES short from 6915.5".
  const ownWatched = (from: number, to: number): boolean => {
    for (let k = from; k <= to; k++) {
      const tok = toks[k]!
      const owned = toks[k + 1] && hits.some((hit) => hit.type === 'inst' && hit.start === k + 1) ? k + 2 : k + 1
      if (tok.norm === 'my' && owned <= to && WATCH_OWN.has(toks[owned]!.norm)) return true
      if (hits.some((hit) => hit.type === 'dir' && !hit.weak && hit.end === k) && toks[k + 1]?.norm === 'from' && toks[k + 2]?.kind === 'num' && k + 2 <= to) return true
      if (WATCH_MANAGE.has(tok.norm) && (toks[k - 1]?.norm === 'for' || toks[k - 2]?.norm === 'for' || toks[k + 1]?.norm === 'on')) return true
    }
    return false
  }
  // "watching the 5m and short from 6915.5": after "and" or "then", a side and its number are no longer what he watched.
  const sideAndNumber = (k: number): boolean => {
    let j = k
    if (toks[j]?.norm === 'in') j++
    if (!toks[j] || toks[j]!.sentence !== toks[k]!.sentence || !hits.some((hit) => hit.type === 'dir' && !hit.weak && hit.start === j)) return false
    for (let m = j + 1; m <= j + 3 && toks[m] && toks[m]!.sentence === toks[k]!.sentence; m++) if (toks[m]!.kind === 'num') return true
    return false
  }
  // "eyeing the NQ short", "watching MNQ", "spotted a MES short setup at 7412": what he only watches is no trade of his, to the end of
  // its clause (LX.WATCHING). Unless he goes on to tell one he took, in his sentence or at the head of the next ("stalking the MES
  // short at 7412 and got filled", "saw a short at 6915.5. Took it."), or he watches his own position ("watching my short work"):
  // then the words read as before. A not-taken cue in its sentence reads what he watched with it ("saw a short on es at 6120 but
  // passed on it").
  pass(TRIGGERS.watch, (i, n) => {
    const sentence = toks[i]!.sentence
    if ([...cueToks].some((k) => toks[k]!.sentence === sentence)) return
    let end = clauseEnd(i)
    if (ownWatched(i + n, end)) return
    const nextHead = (k: number): boolean => toks[k]!.sentence === sentence + 1 && toks[k]!.clause === toks[sentenceStart(k)]!.clause
    for (let k = i + n; k < toks.length && (toks[k]!.sentence === sentence || nextHead(k)); k++) if (tookHere(k)) return
    for (let k = i + n; k < end; k++) {
      if (['and', 'then'].includes(toks[k]!.norm) && sideAndNumber(k + 1)) {
        end = k - 1
        break
      }
    }
    mark(i + n, end, HYP | PLAN)
  }, true)
  // "the MES short at 6915.5 would have worked", "MES short at 6915.5 would have been +2R": the setup a result he would have had is
  // said of, in its clause, is one he did not take (LX.MISSED_RESULT_BACK). Not past a trade he took or its end ("long 6902 out
  // 6910, would have been +20 more if i held"), and not a setup told before it in another clause, which keeps what he saw in it.
  toks.forEach((tok, i) => {
    const length = TRIGGERS.missedResultBack.find((parts) => parts.every((part, offset) => toks[i + offset]?.norm === part && toks[i + offset]!.sentence === tok.sentence))?.length ?? 0
    if (length === 0 || taken || (flags[i]! & (HYP | ALMOST | GENERAL)) !== 0) return
    let from = clauseStart(i)
    for (let k = i - 1; k >= from; k--) {
      if (!executed(k) && !toldOut(k)) continue
      from = k + 1
      break
    }
    if (from < i) mark(from, i - 1, MISSED)
  })
  // What each "didnt take it" points back at: the sentence before it in its own (a bare "skipped", "not taken": the words before it
  // in its clause, and the clause before when those say nothing of a trade; not a stop or a target there: "tp at 6905, missed"), or
  // (when nothing of its own stands before it there: "MES short 6915.5. I didn’t take it.", "MES short 6915.5, stop 6920. Scared,
  // didnt take it.") the sentence before; never when "again" follows ("MES short 6915.5 out 6913. Didnt take it again.": he took it
  // once), or that sentence ends on a level and he says it was that (LX.MANAGED_BACK: "short 6915.5 sl 6920 tp 6905. didnt take it
  // tho": the tp he did not take). Never past a trade he took, its end or its result ("I took the MES short at 6915.50, then saw a
  // MNQ long but passed on it", "Short MES 6915.50 out 6913, then saw a long at 6908. Didnt take it.": only the long is not taken).
  // "short 6915.5 sl 6920 tp 6905. didnt take it tho": the tp told last is what he did not take (LX.MANAGED_BACK).
  const managedBack = (i: number, n: number, end: number): boolean => {
    if (!toks.slice(clauseStart(end), end + 1).some((tok) => MANAGED_BACK.levels.has(tok.norm))) return false
    for (let k = i + n; k < toks.length && toks[k]!.sentence === toks[i]!.sentence; k++) if (wordsFollow(toks, k - 1, MANAGED_BACK.after) > 0) return true
    return false
  }
  for (const { i, n, bare } of backs) {
    const head = sentenceStart(i)
    let from = head
    if (bare) {
      from = clauseStart(i)
      if (from > head && saysNothing(from, i)) from = clauseStart(from - 1)
      // "tp at 6905, missed": the target he missed, in a trade he managed.
      if (toks.slice(from, i).some((tok) => WATCH_MANAGE.has(tok.norm))) continue
    }
    if (head > 0 && saysNothing(head, i) && toks[i + n]?.norm !== 'again') {
      const end = head - 1
      if (managedBack(i, n, end)) continue
      from = sentenceStart(end)
    }
    for (let k = i - 1; k >= from; k--) {
      if (!executed(k) && !toldOut(k)) continue
      from = clauseEnd(k) + 1
      break
    }
    mark(from, clauseEnd(i), MISSED)
  }
  // What each "Missed:" heads: the rest of its sentence, up to a trade he took.
  for (const start of heads) {
    let end = sentenceEnd(start)
    for (let k = start; k <= end; k++) {
      if (!executed(k)) continue
      end = clauseStart(k) - 1
      break
    }
    mark(start, end, MISSED)
  }
  return flags
}

// ---------------------------------------------------------------- 5. resolving

type PriceRole = 'entry' | 'stop' | 'target' | 'exit' | 'level' | 'reached' | 'none'

interface PriceFact {
  tok: Tok
  /** Price in hundredths of a point. */
  value: number
  role: PriceRole
  cue: Tok | null
  /** The stop is only said to be near this level: "stop above the high at 6095". */
  near: boolean
  /** Typed in short ("stop 96"): expanded against a full price. */
  short: boolean
}

interface MoneyFact {
  tok: Tok
  cents: number
  /** A plus, a minus, or a word like "up" / "lost" gave the sign. */
  signed: boolean
  /** 3: a dollar sign or a money word. 2: a result word. 1: a bare "+450". */
  strength: number
  per: 'account' | 'total' | null
  cue: Tok | null
}

interface AccountRef {
  start: number
  end: number
  ids: string[]
  kind: AccountKind | null
  firm: string | null
  size: number | null
  /** "the eval", "my PA": one account. */
  singular: boolean
  /** Said as a fact (or with a hedge), not denied, wished or planned. */
  real?: boolean
  /** An account named outright: its name, or its kind with its number ("eval 3"). */
  named?: boolean
}

interface Evidence {
  outcome: 'win' | 'loss' | 'breakeven'
  toks: number[]
  r: number | null
}

/** In the clause of an R these say it is the total of several trades: "net +.5r on the day", "down 3r". */
const R_NET = new Set(['up', 'down', 'net', 'netted', 'total', 'overall', 'ended', 'finished', 'day', 'session', 'morning', 'week'])
const SESSION_LABELS: Record<string, string> = { asia: 'Asia', london: 'London', 'ny-am': 'NY AM', 'ny-lunch': 'NY lunch', 'ny-pm': 'NY PM' }

/** A not-taken cue as tokens [start, end]. `trading`: about trading by itself (LX.MISSED_TRADING). `result`: a result he would have had. */
interface MissedCue {
  start: number
  end: number
  trading: boolean
  result: boolean
}

class Read {
  readonly out = new Map<string, Suggestion>()
  flags: number[]
  /** Number tokens that were given a role. */
  readonly placed = new Set<number>()
  /** Word tokens another reading has taken ("bias long" is not a direction). */
  readonly taken = new Set<number>()
  /** Word tokens that replaced another as he typed ("short" in "long wait no short"), read in its place: correctWords. */
  readonly takenBack = new Set<number>()
  direction: 'long' | 'short' | null = null
  bias: string | null = null
  isRun = false
  /** Two results or two directions were told: perhaps two trades. */
  maybeRun = false
  instrument: InstrumentInfo | null = null
  /** `Reading.letGo`. */
  letGo = false
  /** With the not-taken reading: what its words say (resolveMissed). */
  notTaken: NotTaken | null = null
  /** The setups he let go, by the other ways he says it (reading/pass.ts): "froze on the 7319 short", "was a skip". */
  readonly passes: PassReading['passes']
  /** A verb says that he got into a trade, or out of one. */
  private readonly takesOne: boolean
  /** Setups let go are all he tells: nothing in his words is a trade he took. */
  private readonly onlyPassed: boolean
  /** The words of a setup let go that he only asks about ("so i never got in?"): no fact, so no setup is offered. */
  private readonly asked: PassSpan[]
  /** The words kept out of the trade by those alone. */
  private readonly byPass = new Set<number>()
  /** Of those, the words that are no setup of his: a friend's, a practice one, the numbers of a day he took nothing. */
  private readonly inHeld = new Set<number>()

  constructor(
    readonly text: string,
    readonly toks: Tok[],
    readonly hits: Hit[],
    readonly ctx: ReaderContext,
    words: DayTok[],
    fixes: CorrectionReading
  ) {
    this.takesOne = words.some((_, k) => takesOne(words, k))
    const whose = readWhose(text, { speller: ctx.speller, toks: words }).filter((span) => !(ctx.everyone && NAMED.has(span.who)))
    this.flags = modalityFlags(toks, hits, text, ctx.taken === true, whose.filter((span) => span.who === 'asked'))
    for (const span of whose) for (const i of this.within(span)) this.flags[i] = this.flags[i]! | WHO_FLAGS[span.who]
    this.putAside(fixes)
    // "Writing this at 1:15": no time of a trade.
    toks.forEach((tok, i) => {
      if (tok.kind !== 'num' || toks[i - 1]?.norm !== 'at') return
      for (let j = i - 2; j >= 0 && j >= i - 5 && toks[j]!.sentence === tok.sentence; j--) if (WRITING.has(toks[j]!.norm)) this.flags[i] = this.flags[i]! | GENERAL
    })
    // Their words are no trade's, whatever price or side they name. Those let go by LX.MISSED are flagged above.
    const letGone = ctx.taken ? null : readPasses(text, { speller: ctx.speller, instrument: ctx.lastInstrument, othersOnly: true, toks: words })
    // One let go by LX.LET_GO counts here too where nothing he tells is a trade: "missed trade: long mes 7334, 15m ob".
    this.passes = letGone?.passes.filter((pass) => !pass.known || letGone.alone) ?? []
    this.onlyPassed = letGone?.alone === true
    this.asked = letGone?.held.filter((span) => span.asked) ?? []
    // "No fill at 7334 so i market sold 7332.5": the first price is none of the trade's.
    const priced = words.flatMap((tok, i) => (tok.kind === 'num' && tok.value >= 1000 && !tok.suffix && !tok.mark ? [i] : []))
    const wished = [...notGot(words, priced)].map((i) => words[i]!)
    this.outs = (stillOn(text) ? [] : outsOf(words, priced)).filter((list) => list.length > 1 || !partOff(words, list[0]!)).map((list) => list.flatMap((i) => this.within(words[i]!)))
    this.byIn = priced.filter((i) => namesTrade(words, i)).flatMap((i) => this.within(words[i]!))
    this.reached = priced.filter((i) => setAndHit(words, i)).flatMap((i) => this.within(words[i]!))
    for (const span of [...(letGone?.first ?? []), ...wished]) for (const i of this.within(span)) this.flags[i] = this.flags[i]! | GENERAL | OTHER
    // "I missed this trade. MES long.": where the words that let it go name no setup, what stands beside them is that one's.
    const unnamed = letGone?.passes.length === 0 && this.flags.some((flag) => (flag & MISSED) !== 0)
    const held = unnamed ? [] : letGone?.held.filter((span) => !span.known) ?? []
    for (const span of [...this.passes.flatMap((pass) => [...pass.spans, ...(pass.heading ? [pass.heading] : [])]), ...held]) {
      for (const i of this.within(span)) {
        if ((this.flags[i]! & MISSED) === 0) {
          this.byPass.add(i)
          if (held.some((one) => one === span)) this.inHeld.add(i)
        }
        this.flags[i] = this.flags[i]! | MISSED
      }
    }
  }

  /** The word that says the trade told before it is another day's (reading/correction.ts). */
  private otherDay: number | null = null
  /**
   * A line that puts another right tells no trade, nor do the numbers beside it ("makes it a 4 pt stop"), unless one is told
   * there in full. Of a trade he took back, its side, its numbers and its result go; how he felt stays.
   */
  private putAside(fixes: CorrectionReading): void {
    for (const span of fixes.notThat) for (const i of this.within(span)) this.flags[i] = this.flags[i]! | GENERAL | OTHER
    if (fixes.dead.length === 0) return
    const tells = (i: number): boolean => this.toks[i]!.kind === 'num' || this.hits.some((hit) => (hit.type === 'dir' || hit.type === 'outcome') && hit.start <= i && i <= hit.end)
    const flag = (i: number, flags: number): void => void (this.flags[i] = this.flags[i]! | flags)
    // "Longed 7309, out 7317. oops, that was yesterday": that day's trade, and what he then tells of this one is not mixed into it.
    const day = fixes.otherDay
    const its = day && /day/.test(day.day) ? day : null
    if (its) {
      this.otherDay = this.toks.find((tok) => tok.from <= its.at && its.at < tok.to)?.i ?? null
      this.toks.forEach((tok, i) => void (tok.from >= its.to && i !== this.otherDay && tells(i) && flag(i, GENERAL | OTHER)))
    }
    for (const span of fixes.dead) if (!(its && span.why === 'taken back' && span.from === its.from)) for (const i of this.within(span)) if ((span.why === 'fix' && i !== this.otherDay) || (span.why !== 'fix' && tells(i))) flag(i, GENERAL | OTHER)
    for (const fix of fixes.open) {
      const line = this.toks[this.within(fix)[0] ?? 0]!.line
      const rest = this.toks.filter((tok, i) => tok.line === line && tells(i) && !(this.flags[i]! & OTHER))
      const side = rest.some((tok) => tok.kind === 'word')
      if (rest.filter((tok) => tok.num?.kind === 'plain' && this.plausiblePrice(tok.num.value)).length + (side ? 1 : 0) >= 2) continue
      for (const tok of rest) flag(tok.i, HEDGE | DOUBT)
    }
  }

  /** "after the last loss", "after 2 losses", "the loss before": a result that came before what he tells. */
  private otherTrades(from: number, to: number): boolean {
    const sentence = this.toks[from]!.sentence
    const near = (i: number): string => (this.toks[i]?.sentence === sentence ? this.toks[i]!.norm : '')
    return ['before', 'earlier', 'yesterday'].includes(near(to + 1)) || [1, 2, 3, 4].some((back) => ['after', 'from', 'since', 'already', 'had'].includes(near(from - back)))
  }

  /** The tokens that stand in a stretch of the text. */
  private within(span: PassSpan): number[] {
    return this.toks.flatMap((tok, i) => (tok.from >= span.from && tok.to <= span.to ? [i] : []))
  }

  // ---- reading around a token

  mod(i: number): Modality {
    return modalityOfFlags(this.flags[i] ?? 0)
  }
  modHit(hit: Hit): Modality {
    return hit.selfNeg ? modalityOfFlags((this.flags[hit.start] ?? 0) & ~NEG) : this.mod(hit.start)
  }
  /** A fact, or a fact said with a hedge. */
  real(i: number): boolean {
    const mod = this.mod(i)
    return mod === 'fact' || mod === 'hedge'
  }
  prev(i: number, steps = 1): Tok | null {
    const tok = this.toks[i - steps]
    return tok && tok.clause === this.toks[i]!.clause ? tok : null
  }
  next(i: number, steps = 1): Tok | null {
    const tok = this.toks[i + steps]
    return tok && tok.clause === this.toks[i]!.clause ? tok : null
  }
  /** Any of the `count` tokens before `i` in its clause is in `words`. */
  prevIn(i: number, wordSet: Set<string>, count: number): Tok | null {
    for (let step = 1; step <= count; step++) {
      const tok = this.prev(i, step)
      if (!tok) return null
      if (wordSet.has(tok.norm)) return tok
    }
    return null
  }
  nextIn(i: number, wordSet: Set<string>, count: number): Tok | null {
    for (let step = 1; step <= count; step++) {
      const tok = this.next(i, step)
      if (!tok) return null
      if (wordSet.has(tok.norm)) return tok
    }
    return null
  }
  hitAt(i: number, type: HitType): Hit | null {
    return this.hits.find((hit) => hit.type === type && hit.start <= i && i <= hit.end) ?? null
  }
  sentenceToks(i: number): Tok[] {
    return this.toks.filter((tok) => tok.sentence === this.toks[i]!.sentence)
  }
  clauseToks(i: number): Tok[] {
    return this.toks.filter((tok) => tok.clause === this.toks[i]!.clause)
  }
  span(a: number, b: number = a): Span {
    return { from: this.toks[a]!.from, to: this.toks[b]!.to }
  }
  hitSpan(hit: Hit): Span {
    return this.span(hit.start, hit.end)
  }
  hitConfidence(hit: Hit, base: Confidence): Confidence {
    for (let i = hit.start; i <= hit.end; i++) if (this.toks[i]!.fuzzy) return 'medium'
    return this.modHit(hit) === 'hedge' ? 'medium' : base
  }
  tokConfidence(i: number, base: Confidence): Confidence {
    return this.toks[i]!.fuzzy || this.mod(i) === 'hedge' ? 'medium' : base
  }

  /** "around 6100", "like 6075", "~6090", "6090ish": a number said roughly (ROUGH_PREV). */
  rough(i: number): boolean {
    return this.toks[i]!.num?.approx === true || S.roughPrev.has(this.prev(i)?.norm ?? '') || this.next(i)?.norm === 'ish'
  }

  add(field: Field, valueKey: string, value: unknown, label: string, confidence: Confidence, spans: Span[], why: string, alternatives?: Alternative[]): void {
    const key = `${field}:${valueKey}`
    const existing = this.out.get(key)
    if (existing) {
      existing.spans = mergeSpans([...existing.spans, ...spans])
      if (confidence === 'high') existing.confidence = 'high'
      return
    }
    const suggestion: Suggestion = { key, field, value, label, confidence, spans: mergeSpans(spans), why }
    if (alternatives) suggestion.alternatives = alternatives
    this.out.set(key, suggestion)
  }

  // ---- instrument

  resolveInstrument(): void {
    const byKey = new Map(this.ctx.instruments.map((instrument) => [instrument.key, instrument]))
    const mentions = this.hits.filter((hit) => hit.type === 'inst' && this.real(hit.start))
    const attachedTo = (hit: Hit): boolean => {
      const i = hit.start
      const before = this.prev(i)
      const after = this.next(hit.end)
      if (before && (before.kind === 'num' || this.hitAt(before.i, 'dir') || S.tradeVerbs.has(before.norm) || ['on', 'trading', 'traded', 'scalping', 'scalped'].includes(before.norm))) return true
      // "then switched to es": the trading moved to this market.
      if (before && before.norm === 'to' && S.instrumentSwitchPrev.has(this.prev(i, 2)?.norm ?? '')) return true
      if (this.prevIn(i, S.tradeVerbs, 3)) return true
      if (after && (this.hitAt(after.i, 'dir') || (after.kind === 'num' && after.num!.kind === 'plain') || S.tradeNouns.has(after.norm))) return true
      // "es, stop 6106": the market, then (in the same sentence) a price told by its word.
      const then = this.toks[hit.end + 1]
      if (then && then.sentence === this.toks[i]!.sentence && (S.stopCues.has(then.norm) || S.targetCues.has(then.norm) || ['entry', 'entered', 'filled'].includes(then.norm)) && this.next(then.i)?.kind === 'num') return true
      return this.toks[i]!.sentenceStart && !!after && after.kind === 'num'
    }
    const norms = this.toks.map((tok) => tok.norm)
    const told = this.toks.flatMap((tok, i) => (tok.kind === 'num' && tok.num!.kind === 'plain' && this.real(i) && (tok.num!.decimals > 0 || !!this.hitAt(i - 1, 'dir') || TOLD_AS_PRICE.has(this.prev(i)?.norm ?? '')) ? [tok.num!.value] : []))
    const usable = mentions.filter((hit) => {
      const tok = this.toks[hit.start]!
      // "Smt with nq", "with nq leading", "did this on nq, long 7304": named, and not the one he traded.
      if (besideOnly(norms.map((norm, i) => (this.toks[i]!.sentence === tok.sentence ? norm : '')), hit.start) || otherScale(byKey.get(hit.id)?.family ?? '', told)) return false
      // "es" is also a word: an instrument in capitals, in a market sentence, or next to a trade.
      if (hit.start === hit.end && tok.norm === 'es') return tok.caps || tok.market || attachedTo(hit)
      return true
    })
    const glued = this.toks.filter((tok) => tok.kind === 'num' && tok.num!.kind === 'qty' && tok.num!.unit && this.real(tok.i))
    const attached = new Map<string, Span[]>()
    const loose = new Map<string, Span[]>()
    for (const hit of usable) {
      const after = this.next(hit.end)
      // "nq lead es", "watching nq rip": what the market did, not what was traded.
      if (!attachedTo(hit) && after && (S.sessionAgentNext.has(after.norm) || ['rip', 'ripped', 'ripping', 'dump', 'dumping', 'lagged', 'lagging', 'was', 'is', 'looked', 'kept', 'just'].includes(after.norm))) continue
      const target = attachedTo(hit) ? attached : loose
      target.set(hit.id, [...(target.get(hit.id) ?? []), this.hitSpan(hit)])
    }
    for (const tok of glued) attached.set(tok.num!.unit!, [...(attached.get(tok.num!.unit!) ?? []), this.span(tok.i)])
    const classes = this.hits.filter((hit) => hit.type === 'instClass' && this.real(hit.start))
    const label = (key: string): string => key
    let chosen: string | null = null
    if (attached.size === 1) {
      const [key, spans] = [...attached][0]!
      chosen = key
      this.add('instrument', key, key, label(key), 'high', [...spans, ...(loose.get(key) ?? [])], 'attached')
    } else if (attached.size === 2) {
      const keys = [...attached.keys()]
      this.add('instrument', keys.join('|'), keys[0], keys.map(label).join(' or '), 'medium', [...attached.values()].flat(), 'two-instruments', keys.map((key) => ({ key: `instrument:${key}`, value: key, label: label(key) })))
    } else if (attached.size === 0 && loose.size === 1) {
      const [key, spans] = [...loose][0]!
      chosen = key
      this.add('instrument', key, key, label(key), 'medium', spans, 'mentioned')
    }
    // "on the micros": the micro of the family named, or a choice between the micros.
    if (classes.length > 0) {
      const micro = classes[0]!.id === 'micro'
      const family = chosen ? byKey.get(chosen)?.family : null
      const pool = this.ctx.instruments.filter((instrument) => instrument.micro === micro && (!family || instrument.family === family))
      const spans = classes.map((hit) => this.hitSpan(hit))
      if (chosen && byKey.get(chosen)?.micro === micro) {
        // Already the right kind ("2 mnq ... on the micros").
      } else if (pool.length === 1) {
        if (chosen) this.out.delete(`instrument:${chosen}`)
        chosen = pool[0]!.key
        this.add('instrument', chosen, chosen, label(chosen), 'medium', spans, 'class+family')
      } else if (pool.length > 1 && !chosen && attached.size === 0) {
        const ordered = [...pool].sort((a, b) => Number(b.key === this.ctx.lastInstrument) - Number(a.key === this.ctx.lastInstrument))
        const keys = ordered.map((instrument) => instrument.key)
        this.add('instrument', keys.join('|'), keys[0], keys.join(' or '), 'medium', spans, 'class', keys.map((key) => ({ key: `instrument:${key}`, value: key, label: label(key) })))
      }
    }
    this.instrument = chosen ? byKey.get(chosen) ?? null : null
    this.instrumentSaid = chosen !== null
    // "got long gold at 2650", "short ym at 44210": a market that is not one of his. Nothing is filled for it,
    // and its prices are taken as typed.
    if (!chosen && attached.size === 0) {
      this.otherMarket = this.toks.find((tok, i) => {
        if (!S.otherMarkets.has(tok.norm) || !this.real(i)) return false
        const before = this.prev(i)
        const after = this.next(i)
        return (!!before && (before.kind === 'num' || !!this.hitAt(before.i, 'dir') || S.tradeVerbs.has(before.norm) || ['trading', 'traded', 'scalping', 'scalped'].includes(before.norm))) || (!!after && (after.kind === 'num' || after.norm === 'at'))
      }) ?? null
    }
  }
  instrumentSaid = false
  otherMarket: Tok | null = null

  /** Could this number be a price of the instrument traded (of any known instrument when none is known)? */
  plausiblePrice(value: number): boolean {
    if (this.otherMarket && !this.instrument) return value > 0
    const bands = this.instrument ? [this.instrument.band] : this.ctx.instruments.map((instrument) => instrument.band)
    return bands.some(([low, high]) => value >= low && value <= high)
  }

  // ---- direction and bias

  resolveBias(): void {
    const found = new Map<string, { confidence: Confidence; spans: Span[] }>()
    const put = (id: string, confidence: Confidence, span: Span): void => {
      const entry = found.get(id) ?? { confidence: 'medium' as Confidence, spans: [] }
      if (confidence === 'high') entry.confidence = 'high'
      entry.spans.push(span)
      found.set(id, entry)
    }
    const HTF = new Set(['htf', 'daily', 'weekly', '4h', 'h4', '1h', 'overall', 'premarket'])
    for (const hit of this.hits.filter((candidate) => candidate.type === 'biasw')) {
      const i = hit.start
      const tok = this.toks[i]!
      const mod = this.mod(i)
      if (mod !== 'fact' && mod !== 'hedge') continue
      const clause = this.clauseToks(i)
      const hasBias = clause.some((other) => other.norm === 'bias' && Math.abs(other.i - i) <= 4)
      const short = ['bull', 'bulls', 'bear', 'bears'].includes(tok.norm)
      const after = this.next(i)
      if (short && !hasBias) continue
      if (after && (S.structure.has(after.norm) || ['engulfing', 'move', 'push', 'momentum', 'pressure', 'leg', 'run', 'reaction', 'orderflow', 'flow'].includes(after.norm)) && after.norm !== 'bias') continue
      const subject = this.prevIn(i, new Set(['i', "i'm", 'im']), 3)
      const htf = clause.some((other) => HTF.has(other.norm) || (other.kind === 'num' && other.num!.kind === 'tf' && other.num!.value >= 60))
      const base: Confidence = hasBias || subject || htf ? 'high' : 'medium'
      const biasWord = clause.find((other) => other.norm === 'bias' && Math.abs(other.i - i) <= 4)
      put(hit.id, this.hitConfidence(hit, base), biasWord ? this.span(Math.min(i, biasWord.i), Math.max(i, biasWord.i)) : this.span(i))
      if (biasWord) this.taken.add(biasWord.i)
    }
    this.toks.forEach((tok, i) => {
      // "bias long", "bias was short"
      if (tok.norm === 'bias' && this.real(i)) {
        const after = this.next(i)
        const word = after && ['was', 'is', 'still'].includes(after.norm) ? this.next(i, 2) : after
        const side = word && (['long', 'up', 'higher', 'longs'].includes(word.norm) ? 'bullish' : ['short', 'down', 'lower', 'shorts'].includes(word.norm) ? 'bearish' : null)
        if (word && side) {
          put(side, 'high', this.span(i, word.i))
          this.taken.add(word.i)
        }
      }
      // "looking for longs", "expecting lower": a bias by nature is what was expected.
      if (['looking', 'expecting', 'expected', 'wanted', 'anticipating'].includes(tok.norm)) {
        const mod = this.mod(i)
        if (mod === 'neg' || mod === 'cf' || mod === 'cfneg') return
        let j = i + 1
        while (this.toks[j] && this.toks[j]!.clause === tok.clause && ['for', 'to', 'see', 'a', 'the', 'more', 'some', 'go', 'price', 'prices', 'it'].includes(this.toks[j]!.norm)) j++
        const word = this.toks[j]
        if (!word || word.clause !== tok.clause) return
        const side = ['longs', 'higher', 'buys', 'upside', 'bullish'].includes(word.norm) ? 'bullish' : ['shorts', 'lower', 'sells', 'downside', 'bearish'].includes(word.norm) ? 'bearish' : null
        if (side && found.size === 0) {
          put(side, 'medium', this.span(i, word.i))
          this.taken.add(word.i)
        }
      }
    })
    const label = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1)
    if (found.size === 1) {
      const [id, entry] = [...found][0]!
      this.bias = id
      this.add('bias', id, id, label(id), entry.confidence, entry.spans, 'bias')
    } else if (found.size === 2) {
      const ids = [...found.keys()]
      this.add('bias', ids.join('|'), ids[0], ids.map(label).join(' or '), 'medium', [...found.values()].flatMap((entry) => entry.spans), 'two-biases', ids.map((id) => ({ key: `bias:${id}`, value: id, label: label(id) })))
    }
  }

  dirAttached = new Map<string, Span[]>()
  dirLoose = new Map<string, Span[]>()
  dirWeak = new Map<string, Span[]>()

  collectDirection(): void {
    const attached = this.dirAttached
    const loose = this.dirLoose
    const weak = this.dirWeak
    const ATTACH_PREV = new Set(['took', 'take', 'taking', 'went', 'go', 'got', 'entered', 'enter', 'was', 'am', "i'm", 'opened', 'sent', 'a', 'an', 'the', 'my', 'another', 'first', 'second', 'quick', 'small', 'one', 'that', 'this', 'in', 'reentered', 're-entered', 'still'])
    const ATTACH_NEXT = new Set(['at', 'from', 'on', 'in', 'into', 'off', 'here', 'there', 'position', 'trade', 'entry', 'scalp', 'again', 'and'])
    const PLURAL_PREV = new Set(['took', 'taking', 'take', 'few', 'some', 'couple', 'two', 'three', 'all', 'only', 'more', 'multiple', 'both'])
    for (const hit of this.hits.filter((candidate) => candidate.type === 'dir')) {
      const i = hit.start
      const tok = this.toks[i]!
      if (this.taken.has(i) || !this.real(i)) continue
      const before = this.prev(i)
      const after = this.next(i)
      // "way short" is an amount; "either way short nq" is a direction after "either way".
      const wayOf = !!before && before.norm === 'way' && ['either', 'any', 'anyway', 'whichever'].includes(this.prev(before.i)?.norm ?? '')
      if ((tok.norm === 'long' || tok.norm === 'short') && ((after && S.notDirNext.has(after.norm)) || (before && S.notDirPrev.has(before.norm) && !wayOf))) continue
      // "held 2 hours which is long for me": how long, said of something.
      if ((tok.norm === 'long' || tok.norm === 'short') && before && ['is', 'was', 'felt', 'feels', 'seemed'].includes(before.norm) && after && after.norm === 'for' && ['me', 'him', 'once', 'a', 'my'].includes(this.next(i, 2)?.norm ?? '')) continue
      if (hit.weak) {
        weak.set(hit.id, [...(weak.get(hit.id) ?? []), this.span(i)])
        continue
      }
      const plural = tok.norm === 'longs' || tok.norm === 'shorts'
      let isAttached = ['longed', 'shorted', 'shorting', 'longing'].includes(tok.norm) || this.clauseToks(i).length === 1
      if (plural) isAttached = !!this.prevIn(i, PLURAL_PREV, 2) || (!!before && before.kind === 'num')
      else if (!isAttached) {
        isAttached =
          !!this.prevIn(i, ATTACH_PREV, 2) ||
          (!!before && (!!this.hitAt(before.i, 'inst') || !!this.hitAt(before.i, 'setup'))) ||
          (!!before && before.kind === 'num' && before.num!.kind === 'plain' && this.plausiblePrice(before.num!.value)) ||
          (!!after && (ATTACH_NEXT.has(after.norm) || !!this.hitAt(after.i, 'inst') || (!!this.otherMarket && S.otherMarkets.has(after.norm)) || (after.kind === 'num' && ['plain', 'qty'].includes(after.num!.kind)))) ||
          (!!this.toks[i + 1] && this.toks[i + 1]!.gap.includes('@'))
      }
      const target = isAttached ? attached : loose
      target.set(hit.id, [...(target.get(hit.id) ?? []), this.span(i)])
    }
    // Both a long and a short were taken: more than one trade.
    if (attached.size === 2) this.bothDirections = [...attached.values()].flat()
  }

  resolveDirection(): void {
    const attached = this.dirAttached
    const loose = this.dirLoose
    const weak = this.dirWeak
    const label = (id: string): string => (id === 'long' ? 'Long' : 'Short')
    const pick = (map: Map<string, Span[]>, confidence: Confidence, why: string): boolean => {
      if (map.size !== 1) return false
      const [id, spans] = [...map][0]!
      this.direction = id as 'long' | 'short'
      const fuzzy = spans.some((span) => this.toks.some((tok) => tok.from === span.from && (tok.fuzzy || this.mod(tok.i) === 'hedge')))
      this.add('direction', id, id, label(id), fuzzy ? 'medium' : confidence, [...spans, ...(map === attached ? loose.get(id) ?? [] : [])], why)
      return true
    }
    // Two directions taken, or a run that names both: no direction is picked.
    const named = new Set([...attached.keys(), ...loose.keys()])
    if (attached.size === 2 || (this.isRun && named.size === 2)) return
    if (pick(attached, named.size === 2 ? 'medium' : 'high', 'attached')) return
    if (loose.size === 2) return
    if (pick(loose, 'medium', 'mentioned')) return
    if (weak.size === 2) {
      // "bought 6088 sold 6101": the first one said is the way in.
      const first = [...weak].sort((a, b) => a[1][0]!.from - b[1][0]!.from)[0]!
      weak.clear()
      weak.set(first[0], first[1])
    }
    // "Chat was screaming short at 7304 so i bought it": his side against theirs, straight after it.
    const own = this.toks.findIndex((tok, i) => ['bought', 'sold'].includes(tok.norm) && ['it', 'that'].includes(this.toks[i + 1]?.norm ?? '') && this.real(i))
    const against = own > 0 && this.hits.some((hit) => hit.type === 'dir' && !hit.weak && hit.start < own && this.toks[hit.start]!.sentence === this.toks[own]!.sentence && ((this.flags[hit.start] ?? 0) & OTHER) !== 0)
    pick(weak, against ? 'high' : 'medium', 'bought/sold')
  }
  bothDirections: Span[] | null = null

  // ---- sessions, timeframes, setups, confluences

  resolveSession(): void {
    const attached = new Map<string, Span[]>()
    const loose = new Map<string, Span[]>()
    const sure = new Set<string>()
    for (const hit of this.hits.filter((candidate) => candidate.type === 'session')) {
      if (!this.real(hit.start)) continue
      const after = this.next(hit.end)
      const first = this.toks[hit.start]!
      if (after && S.sessionLevelNext.has(after.norm)) continue
      const single = hit.start === hit.end
      if (after && single && S.sessionAgentNext.has(after.norm)) continue
      // "bc lunch was coming", "closed before lunch": it had not begun.
      const lead = this.prev(hit.start)
      if (wordsFollow(this.toks, hit.end, SESSION_AHEAD_NEXT) || (lead && (S.sessionAheadPrev.has(lead.norm) || (lead.norm === 'of' && this.prev(hit.start, 2)?.norm === 'ahead')))) continue
      // A bare "asia" or "london" or "lunch" is the time of the trade only when something ties it to the trade.
      const ownClause = !single && this.clauseToks(hit.start).length === hit.end - hit.start + 1
      const timeBefore = this.prev(hit.start)
      const afterTime = !!timeBefore && timeBefore.kind === 'num' && (['time', 'timeRange'].includes(timeBefore.num!.kind) || this.windows.some((window) => (window.end ?? window.tok.i) === timeBefore.i))
      const isAttached = ownClause || afterTime || !!this.prevIn(hit.start, S.sessionAttachPrev, 3) || (!!after && S.sessionAttachNext.has(after.norm))
      if (single && !isAttached && ['asia', 'asian', 'london', 'lon', 'ldn', 'tokyo', 'lunch'].includes(first.norm) && this.prevIn(hit.start, new Set(['the', 'that', 'this']), 1) === null && after && after.kind === 'word' && !['was', 'is', 'session', 'killzone', 'kz'].includes(after.norm)) continue
      const target = isAttached ? attached : loose
      target.set(hit.id, [...(target.get(hit.id) ?? []), this.hitSpan(hit)])
      if (this.hitConfidence(hit, 'high') === 'high') sure.add(hit.id)
    }
    const label = (id: string): string => SESSION_LABELS[id] ?? id
    if (attached.size === 1) {
      const [id, spans] = [...attached][0]!
      this.add('session', id, id, label(id), sure.has(id) ? 'high' : 'medium', spans, sure.has(id) ? 'attached' : 'hedged')
    } else if (attached.size === 2) {
      const ids = [...attached.keys()]
      this.add('session', ids.join('|'), ids[0], ids.map(label).join(' or '), 'medium', [...attached.values()].flat(), 'two-sessions', ids.map((id) => ({ key: `session:${id}`, value: id, label: label(id) })))
    } else if (attached.size === 0 && loose.size === 1) {
      const [id, spans] = [...loose][0]!
      this.add('session', id, id, label(id), 'medium', spans, 'mentioned')
    }
  }

  /** The chart timeframe a token names ("5m", "5" + "min", "daily" before a structure word), or null. */
  timeframeAt(i: number): { id: string; end: number } | null {
    const tok = this.toks[i]
    if (!tok) return null
    const structureAfter = (j: number): boolean => {
      const after = this.toks[j]
      return !!after && after.sentence === tok.sentence && (S.structure.has(after.norm) || !!this.hitAt(after.i, 'conf'))
    }
    if (tok.kind === 'word') {
      const id = LX.TIMEFRAME_WORDS[tok.norm]
      // "off the weekly open", "the daily high": a level of that stretch, not a chart he read.
      return id && structureAfter(i + 1) && !S.tfLevelNext.has(this.toks[i + 1]!.norm) ? { id, end: i } : null
    }
    const num = tok.num!
    let minutes: number | null = null
    let end = i
    if (num.kind === 'tf') minutes = num.value
    else if (num.kind === 'plain' && num.decimals === 0 && num.sign === 0) {
      const unit = this.toks[i + 1]
      if (unit && unit.sentence === tok.sentence && unit.gap.trim() === '') {
        if (['min', 'mins', 'minute', 'minutes', 'm'].includes(unit.norm)) minutes = num.value
        else if (['hr', 'hrs', 'hour', 'hours', 'h'].includes(unit.norm)) minutes = num.value * 60
        if (minutes !== null) end = i + 1
      }
    }
    if (minutes === null && num.kind === 'plain' && num.decimals === 0 && num.sign === 0 && num.intDigits <= 2 && LX.TIMEFRAME_MINUTES[num.value] && !this.next(i)) {
      // "left a sibi on the 5": the chart named by its minutes alone, straight after the structure and closing the clause.
      const what = this.prev(i, 3)
      if (this.prev(i)?.norm === 'the' && this.prev(i, 2)?.norm === 'on' && what && this.hitAt(what.i, 'conf')?.end === what.i) return { id: LX.TIMEFRAME_MINUTES[num.value]!, end: i }
    }
    if (minutes === null) return null
    const id = LX.TIMEFRAME_MINUTES[minutes]
    if (!id) return null
    const before = this.prev(i)
    const named = structureAfter(end + 1)
    const onThe = !!before && (before.norm === 'on' || (before.norm === 'the' && this.prev(i, 2)?.norm === 'on'))
    // "first 15 min", "held for 5 min": a length of time, unless a structure word follows.
    if (!named && before && S.durationPrev.has(before.norm) && !onThe) return null
    if (!named && !onThe && end !== i) return null
    return { id, end }
  }

  timeframeToks = new Map<number, string>()

  resolveTimeframes(): Map<number, string> {
    const at = this.timeframeToks
    const found = new Map<string, Span[]>()
    const sure = new Set<string>()
    for (let i = 0; i < this.toks.length; i++) {
      const timeframe = this.timeframeAt(i)
      if (!timeframe) continue
      for (let j = i; j <= timeframe.end; j++) {
        at.set(j, timeframe.id)
        if (this.toks[j]!.kind === 'num') this.placed.add(j)
      }
      if (this.real(i)) {
        found.set(timeframe.id, [...(found.get(timeframe.id) ?? []), this.span(i, timeframe.end)])
        if (this.mod(i) === 'fact') sure.add(timeframe.id)
      }
      i = timeframe.end
    }
    for (const [id, spans] of found) this.add('timeframe', id, id, id, sure.has(id) ? 'high' : 'medium', spans, 'timeframe')
    return at
  }

  resolveSetup(): void {
    const titleLine = this.toks.some((tok) => tok.line > 0) && this.toks.filter((tok) => tok.line === 0).length <= 14
    const attached = new Map<string, Span[]>()
    const loose = new Map<string, Span[]>()
    const sure = new Set<string>()
    for (const hit of this.hits.filter((candidate) => candidate.type === 'setup')) {
      if (!this.real(hit.start)) continue
      const before = this.prev(hit.start)
      const after = this.next(hit.end)
      const isAttached = (titleLine && this.toks[hit.start]!.line === 0) || (!!before && S.setupPrev.has(before.norm)) || (!!after && S.setupNext.has(after.norm)) || this.toks[hit.start]!.sentenceStart
      const target = isAttached ? attached : loose
      target.set(hit.id, [...(target.get(hit.id) ?? []), this.hitSpan(hit)])
      // "think it was a silver bullet idk": named, but not as certain.
      if (this.hitConfidence(hit, 'high') === 'high') sure.add(hit.id)
    }
    const name = (id: string): string => this.ctx.setups.find((item) => item.id === id)?.name ?? id
    if (attached.size === 1) {
      const [id, spans] = [...attached][0]!
      this.add('setup', id, id, name(id), sure.has(id) ? 'high' : 'medium', [...spans, ...(loose.get(id) ?? [])], sure.has(id) ? 'attached' : 'hedged')
    } else if (attached.size === 2 || (attached.size === 0 && loose.size === 2)) {
      const ids = [...(attached.size === 2 ? attached : loose).keys()]
      this.add('setup', ids.join('|'), ids[0], ids.map(name).join(' or '), 'medium', [...(attached.size === 2 ? attached : loose).values()].flat(), 'two-setups', ids.map((id) => ({ key: `setup:${id}`, value: id, label: name(id) })))
    } else if (attached.size === 0 && loose.size === 1) {
      const [id, spans] = [...loose][0]!
      this.add('setup', id, id, name(id), 'medium', spans, 'mentioned')
    }
  }

  /** "out at +1.8r when it tagged the asia high": the level the trade was taken off at, told after the exit. Not a sweep before the entry. */
  exitLevel(hit: Hit): boolean {
    if (!S.sweepVerbs.has(this.toks[hit.start]!.norm)) return false
    let at = hit.start - 1
    if (this.toks[at] && ['it', 'price', 'we', 'they'].includes(this.toks[at]!.norm)) at--
    const link = this.toks[at]
    if (!link || link.sentence !== this.toks[hit.start]!.sentence || !S.exitLevelLinks.has(link.norm)) return false
    // "got out, then when it swept the low i re entered": the sweep came after the exit, before the next entry.
    if (this.toks[at - 1]?.norm === 'then' || this.toks.some((tok) => tok.sentence === link.sentence && tok.i > hit.end && S.reentry.has(tok.norm) && (tok.norm !== 're' || ['entered', 'entry', 'enter'].includes(this.toks[tok.i + 1]?.norm ?? '')))) return false
    return this.toks.some((tok) => tok.sentence === link.sentence && tok.i < link.i && this.real(tok.i) && (S.exitCues.has(tok.norm) || S.targetCues.has(tok.norm) || this.hitAt(tok.i, 'outcome')?.id === 'win'))
  }

  /** "entered early before the mss even printed": a structure that came after the entry is none of its reasons (CONFLUENCE_NOT_YET). */
  notYet(hit: Hit): boolean {
    let at = hit.start - 1
    while (this.toks[at] && ['the', 'a', 'an', 'any', 'my', 'that', 'its'].includes(this.toks[at]!.norm)) at--
    const before = this.toks[at]
    if (!before || before.clause !== this.toks[hit.start]!.clause || !S.notYetPrev.has(before.norm)) return false
    const after = this.next(hit.end)
    if (after && S.notYetNext.has(after.norm)) return true
    return this.toks.some((tok) => tok.clause === before.clause && tok.i < before.i && S.notYetEntry.has(tok.norm) && this.real(tok.i))
  }

  /** LX.CONFLUENCE_EXPECTED: "expected a sweep but it kept going". */
  expectedOnly(hit: Hit): boolean {
    // "a sweep of the lows but": what was to be swept may stand between (up to three words after "of").
    let next = hit.end + 1
    if (this.toks[next]?.norm === 'of') {
      const last = next + 3
      next++
      while (next <= last && this.toks[next] && this.toks[next]!.sentence === this.toks[hit.end]!.sentence && !CONF_EXPECTED.next.has(this.toks[next]!.norm) && !['and', 'then', 'so'].includes(this.toks[next]!.norm)) next++
    }
    const after = this.toks[next]
    if (!after || after.sentence !== this.toks[hit.end]!.sentence || !CONF_EXPECTED.next.has(after.norm)) return false
    let at = hit.start - 1
    while (this.toks[at] && hit.start - at <= 3 && CONF_EXPECTED.between.has(this.toks[at]!.norm)) at--
    const before = this.toks[at]
    return !!before && before.sentence === this.toks[hit.start]!.sentence && CONF_EXPECTED.prev.has(before.norm)
  }

  /** "short into a 15m bullish fvg", "2 longs into a bearish ob": a structure of the other side stood against him; it is no reason for the trade. "Kept shorting into it" tells no one trade, and keeps it. */
  tradedInto(hit: Hit, timeframes: ReadonlyMap<number, string>): boolean {
    const sentence = this.toks[hit.start]!.sentence
    let at = hit.start - 1
    let bias: string | null = null
    for (; this.toks[at]?.sentence === sentence && hit.start - at <= 6; at--) {
      const word = this.hitAt(at, 'biasw')
      if (word) bias = word.id
      else if (!timeframes.has(at) && !['a', 'an', 'the', 'that', 'some', 'big'].includes(this.toks[at]!.norm)) break
    }
    if (bias === null || this.toks[at]?.sentence !== sentence || this.toks[at]!.norm !== 'into') return false
    for (let back = at - 1; back >= at - 3 && this.toks[back]?.sentence === sentence; back--) {
      const side = /^(long|short)(?:s|ed)?$/.exec(this.toks[back]!.norm)?.[1]
      if (side) return (side === 'long') === (bias === 'bearish')
    }
    return false
  }

  /** "the 5m gap", "a 15 min bullish gap", "that inverse gap": on a chart a gap is the fair value gap. With no chart, or the day's or the week's, it may be the one between two sessions. */
  chartGaps(timeframes: ReadonlyMap<number, string>): Hit[] {
    const has = (id: string): boolean => this.ctx.confluences.some((item) => item.id === id)
    return this.toks.flatMap((tok): Hit[] => {
      if ((tok.norm !== 'gap' && tok.norm !== 'gaps') || this.hitAt(tok.i, 'conf')) return []
      let at = tok.i - 1
      let id = 'fvg'
      let start = tok.i
      for (; this.toks[at]?.sentence === tok.sentence && tok.i - at <= 2 && !timeframes.has(at); at--) {
        if (S.inverseGap.has(this.toks[at]!.norm)) [id, start] = ['ifvg', at]
        else if (!this.hitAt(at, 'biasw')) break
      }
      const chart = this.toks[at]?.sentence === tok.sentence ? timeframes.get(at) : undefined
      if (!has(id) || (id === 'fvg' && (chart === undefined || !/^\d+[mh]$/.test(chart)))) return []
      return [{ type: 'conf', id, start, end: tok.i, strong: false, weak: false, selfNeg: false }]
    })
  }

  resolveConfluences(timeframes: Map<number, string>): void {
    const found = new Map<string, { confidence: Confidence; spans: Span[]; tf: string | null }>()
    const hits = [...this.hits.filter((candidate) => candidate.type === 'conf'), ...this.chartGaps(timeframes)]
    const exits = hits.filter((hit) => hit.id === 'sweep' && this.exitLevel(hit))
    for (const hit of hits) {
      const mod = this.modHit(hit)
      if (mod !== 'fact' && mod !== 'hedge') continue
      const first = this.toks[hit.start]!
      if (hit.start === hit.end && S.ambiguousCodes.has(first.norm) && !first.market && !first.caps) continue
      if (exits.some((exit) => hit.start >= exit.start && hit.end <= exit.end)) continue
      if (this.notYet(hit) || this.expectedOnly(hit) || this.tradedInto(hit, timeframes)) continue
      const entry = found.get(hit.id) ?? { confidence: 'medium' as Confidence, spans: [], tf: null }
      if (this.hitConfidence(hit, 'high') === 'high') entry.confidence = 'high'
      // "5 min fvg", "fvg on the 5m"
      // "15m bullish ob": the side may stand between the chart and the structure.
      let lead = hit.start - 1
      if (!timeframes.has(lead) && this.hitAt(lead, 'biasw') && timeframes.has(lead - 1) && this.toks[lead - 1]!.sentence === first.sentence) lead--
      let tf = timeframes.get(lead) ?? null
      if (!tf) {
        const on = this.toks[hit.end + 1]
        if (on && on.norm === 'on' && on.sentence === first.sentence) tf = timeframes.get(hit.end + 2) ?? (this.toks[hit.end + 2]?.norm === 'the' ? timeframes.get(hit.end + 3) ?? null : null)
      }
      let start = hit.start
      if (timeframes.has(lead)) {
        start = lead + 1
        while (start > 0 && timeframes.has(start - 1)) start--
      } else if (lead === hit.start - 1 && lead >= 0 && this.toks[lead]!.sentence === first.sentence && first.gap.trim() === '' && OTHER_CHART.test(this.toks[lead]!.raw)) {
        // "30s fvg", "90m fvg": a chart that is not one of the journal's timeframes still belongs to the words.
        start = lead
      }
      entry.spans.push(this.span(start, hit.end))
      entry.tf ??= tf
      found.set(hit.id, entry)
    }
    for (const [id, entry] of found) {
      const name = this.ctx.confluences.find((item) => item.id === id)?.name ?? id.toUpperCase()
      this.add('confluence', id, { id, tf: entry.tf }, entry.tf ? `${entry.tf} ${name}` : name, entry.confidence, entry.spans, 'named')
    }
  }

  // ---- numbers

  prices: PriceFact[] = []
  /** The prices told as ways out, list by list (dayreader/ways.ts), by their tokens. */
  private outs: number[][] = []
  /** The prices that name a trade by its In: "the 7304 long". */
  private byIn: number[] = []
  /** The prices he had set and got out at: "tp 7311.75 hit". */
  private reached: number[] = []
  /** Clock-shaped numbers that name a moment of the day ("the 930 opening range"): looked through by the cue search. */
  clockRefs = new Set<number>()
  clockTold: Array<{ tok: Tok; clock: Clock; overnight: boolean }> = []
  rValues: Array<{ tok: Tok; value: number; signed: boolean }> = []
  moneyValues: MoneyFact[] = []

  /** "Closed manually 7309", "got out by hand at 7309": how many words before the price only say how he got out. */
  howOut(i: number): number {
    let step = 1
    const glued = (tok: Tok | null): boolean => !!tok && !/[^\s@]/.test(tok.gap)
    if (!glued(this.toks[i]!)) return 0
    while (step <= 5 && glued(this.prev(i, step)) && ['at', '@', 'around', 'near', 'like'].includes(this.prev(i, step)!.norm)) step++
    const first = step
    while (step <= 6 && glued(this.prev(i, step)) && HOW.has(this.prev(i, step)!.norm)) step++
    if (step === first) return 0
    const at = ['it', 'them', 'that', 'half', 'some'].includes(this.prev(i, step)?.norm ?? '') ? step + 1 : step
    return S.exitCues.has(this.prev(i, at)?.norm ?? '') ? step - 1 : 0
  }

  /** The cue word that governs the number at `i`, looking back over filler words. */
  cueOf(i: number): { role: PriceRole | 'money+' | 'money-' | 'money' | 'risk' | 'size' | 'notpnl'; cue: Tok | null; near: boolean; sawAt: boolean } {
    let level: Tok | null = null
    let near = false
    let sawAt = this.toks[i]!.gap.includes('@')
    let sawTo = false
    const or = this.prev(i)
    const first = this.prev(i, 2)
    if (or && or.norm === 'or' && first && first.kind === 'num' && first.num!.kind === this.toks[i]!.num!.kind) return this.cueOf(first.i)
    // "down 3r and 750 bucks": the up or down said of the R goes for the money after "and" as well.
    if (or && or.norm === 'and' && first && first.kind === 'num' && first.num!.kind === 'r' && this.toks[i]!.num!.kind !== 'r') {
      const shared = this.cueOf(first.i)
      if (shared.role === 'money+' || shared.role === 'money-') return shared
    }
    // Seven words back, and further only across the words that name a level ("target was the 930 opening range low at 6102").
    let reach = 7
    const how = this.howOut(i)
    for (let step = 1; step <= how; step++) if (this.prev(i, step)?.norm === 'at') sawAt = true
    for (let step = 1 + how; step <= reach + how; step++) {
      const tok = this.prev(i, step)
      if (!tok) break
      const word = tok.norm
      if (level !== null && reach < 10 && (S.levelNouns.has(word) || this.clockRefs.has(tok.i))) reach++
      if (this.timeframeToks.has(tok.i) || this.clockRefs.has(tok.i)) continue
      if (tok.kind === 'num') break
      if (S.relational.has(word)) near = true
      if (word === 'at') sawAt = true
      if (word === 'to') sawTo = true
      if (S.notPnl.has(word) && !S.targetCues.has(word)) return { role: 'notpnl', cue: tok, near, sawAt }
      if (S.stopCues.has(word)) return { role: 'stop', cue: tok, near: near && level !== null, sawAt }
      if (S.targetCues.has(word)) return { role: 'target', cue: tok, near: false, sawAt }
      if (S.riskCues.has(word)) return { role: 'risk', cue: tok, near, sawAt }
      if (S.sizeCues.has(word)) return { role: 'size', cue: tok, near, sawAt }
      if (level === null) {
        if (S.moneyUp.has(word) && !(word === 'up' && sawTo)) return { role: 'money+', cue: tok, near, sawAt }
        if (S.moneyDown.has(word) && !(word === 'down' && sawTo)) return { role: 'money-', cue: tok, near, sawAt }
        if (S.moveVerbs.has(word) && sawTo) return { role: 'reached', cue: tok, near, sawAt }
        // "out like 6105", "out around 6105": only a rough word between.
        const roughOnly = step === 2 && S.roughPrev.has(this.prev(i)?.norm ?? '')
        if (S.exitCues.has(word) && (sawAt || step === 1 + how || roughOnly || word !== 'out')) return { role: 'exit', cue: tok, near, sawAt }
        // "Bailed 7331", "cut it at 7307": words that are as often about something else, right before their price.
        if (GOT_OUT.has(word) && step <= 3 + how) return { role: 'exit', cue: tok, near, sawAt }
        if (S.entryCues.has(word) && !(['in', 'got', 'took', 'chased', 'jumped', 'hopped'].includes(word) && !sawAt && !(word === 'in' && step === 1))) return { role: 'entry', cue: tok, near, sawAt }
        if (word === 'pnl' || word === 'p&l' || word === 'p/l' || word === 'ended' || word === 'finished') return { role: 'money', cue: tok, near, sawAt }
      } else if (S.exitCues.has(word) || S.entryCues.has(word) || S.moveVerbs.has(word) || S.narrativeVerbs.has(word)) break
      if (S.levelNouns.has(word) || this.hitAt(tok.i, 'conf') || this.hitAt(tok.i, 'session')) {
        level ??= tok
        continue
      }
      if (S.narrativeVerbs.has(word)) return { role: 'level', cue: tok, near, sawAt }
      if (this.hitAt(tok.i, 'inst') || (!!this.otherMarket && S.otherMarkets.has(word))) continue
      if (S.fillers.has(word) || word === 'out' || word === 'in' || word === 'got' || word === 'took' || word === 'and') continue
      break
    }
    return { role: level ? 'level' : 'none', cue: level, near, sawAt }
  }

  /** "Long 7304 out 7311, gave back 200 before that": made or lost on another trade, and nothing of this one. */
  leaveOtherTimes(): void {
    const others = ({ tok }: { tok: Tok }): boolean => {
      const unit = this.next(tok.i)
      const from = unit && ['pnl', 'p&l', 'profit', 'dollars', 'bucks', 'usd', 'r'].includes(unit.norm) ? unit.i : tok.i
      const said = wordsFollow(this.toks, from, OTHER_TIME_NEXT)
      // "Got 2.2r before it reversed": how far this one went, and no other trade.
      const then = this.toks[from + said + 1]
      return said > 0 && (!then || then.sentence !== tok.sentence || then.kind !== 'word' || ['and', 'but', 'so', 'then', 'lol', 'smh', 'tho', 'though'].includes(then.norm))
    }
    this.moneyValues = this.moneyValues.filter((item) => !others(item))
    this.rValues = this.rValues.filter((item) => !others(item))
  }

  resolveNumbers(timeframes: Map<number, string>): void {
    const overnightWords = new Set(['london', 'asia', 'asian', 'overnight', 'lokz', 'globex'])
    for (const tok of this.toks) {
      if (tok.kind !== 'num' || timeframes.has(tok.i)) continue
      const num = tok.num!
      const i = tok.i
      const after = this.toks[i + 1] && this.toks[i + 1]!.sentence === tok.sentence ? this.toks[i + 1]! : null
      const before = this.prev(i)
      const real = this.real(i)
      const overnight = this.sentenceToks(i).some((other) => overnightWords.has(other.norm))
      if (num.kind === 'percent' || num.kind === 'ordinal' || num.kind === 'ratio') {
        this.placed.add(i)
        continue
      }
      if (num.kind === 'r') {
        this.placed.add(i)
        // "target 2r", "looking for 3r": the plan, not the result.
        const one = this.prev(i)
        const two = this.prev(i, 2)
        const PLAN = new Set([...S.targetCues, 'rr', 'r:r', 'reward'])
        const afterOutcome = !!one && !!this.hitAt(one.i, 'outcome')
        // "held for the 3r target": the plan again, unless it was reached ("hit the 3r target").
        const namedAfter = !!after && PLAN.has(after.norm) && !this.prevIn(i, new Set(['hit', 'got', 'reached', 'made', 'banked']), 2)
        const planned = !afterOutcome && num.sign === 0 && ((!!one && PLAN.has(one.norm)) || (!!one && !!two && ['was', 'is', 'of', 'at', 'a', 'the', 'like'].includes(one.norm) && PLAN.has(two.norm)) || namedAfter)
        // "trailed my stop to be after 1r", "moved to be at 1r": where the trade was managed, not how it ended.
        const managed = num.sign === 0 && !!one && (S.rTriggerPrev.has(one.norm) || (one.norm === 'at' && !!this.prevIn(i, S.stopMovedTo, 3) && this.clauseToks(i).some((other) => other.i < i && S.stopMoveVerbs.has(other.norm))))
        if (real && !planned && !managed) this.rValues.push({ tok, value: num.sign === -1 ? -num.value : num.value, signed: num.sign !== 0 })
        continue
      }
      if (num.kind === 'date') {
        this.dates.push(tok)
        continue
      }
      // "4/5 setup", "trimmed 2/3": known for what it is. A bare "2/5" is a number the words say nothing of.
      if (num.kind === 'outOf') {
        if (num.unit) this.placed.add(i)
        continue
      }
      // "between 930 and 1015", "from 9:30 to 10:15": a window of time.
      if (before && ['between', 'from'].includes(before.norm) && (num.kind === 'time' || num.kind === 'plain')) {
        const joiner = this.toks[i + 1]
        const second = this.toks[i + 2]
        const clockAt = (candidate: Tok | undefined): Clock | null => {
          if (!candidate || candidate.kind !== 'num') return null
          if (candidate.num!.kind === 'time') return candidate.num!.ta!
          const plain = candidate.num!
          if (plain.kind !== 'plain' || plain.decimals !== 0 || plain.sign !== 0 || plain.grouped || this.plausiblePrice(plain.value)) return null
          return plain.intDigits >= 3 ? clockOf(String(plain.value)) : plain.value >= 1 && plain.value <= 12 ? clockOf(`${plain.value}:00`) : null
        }
        const a = clockAt(tok)
        const b = clockAt(second)
        if (a && b && joiner && ['and', 'to', 'til', 'till', 'until'].includes(joiner.norm) && (num.kind === 'time' || second!.num!.kind === 'time' || (num.intDigits >= 3 && second!.num!.intDigits >= 3))) {
          this.placed.add(i)
          this.placed.add(second!.i)
          if (real) this.windows.push({ tok, a, b, overnight, end: second!.i })
          continue
        }
      }
      if (num.kind === 'time') {
        this.placed.add(i)
        const beside = this.timeBesideSide(i)
        if (beside) this.clockRefs.add(i)
        if (real) this.times.push({ tok, clock: num.ta!, overnight, ...(beside ? { role: 'entry' as const } : {}) })
        continue
      }
      if (num.kind === 'timeRange') {
        this.placed.add(i)
        if (real && !this.prevIn(i, new Set(['bullet', 'macro', 'killzone', 'kz']), 2)) this.windows.push({ tok, a: num.ta!, b: num.tb!, overnight })
        continue
      }
      if (num.kind === 'tf') continue
      if (num.kind === 'qty') {
        this.placed.add(i)
        if (real) this.contracts.push({ tok, count: num.value, end: i })
        continue
      }
      // "2 or 3 trades": a count between the two.
      if (num.kind === 'plain' && num.decimals === 0 && num.sign === 0 && after && after.norm === 'or' && this.toks[i + 2]?.kind === 'num' && this.toks[i + 2]!.num!.kind === 'plain' && S.tradeNouns.has(this.toks[i + 3]?.norm ?? '')) {
        this.placed.add(i)
        this.placed.add(i + 2)
        if (real) this.tradeCounts.push({ min: Math.min(num.value, this.toks[i + 2]!.num!.value), max: Math.max(num.value, this.toks[i + 2]!.num!.value), from: i, to: i + 3 })
        continue
      }
      // "went 3 for 4": three winners of four trades.
      if (num.kind === 'plain' && num.decimals === 0 && num.sign === 0 && after && after.norm === 'for' && this.toks[i + 2]?.kind === 'num' && this.toks[i + 2]!.num!.kind === 'plain' && this.toks[i + 2]!.num!.decimals === 0 && this.toks[i + 2]!.num!.value >= num.value && this.toks[i + 2]!.num!.value <= 30 && !S.pointNouns.has(this.toks[i + 3]?.norm ?? '') && !this.prevIn(i, new Set([...S.entryCues, ...S.exitCues, ...S.stopCues, ...S.targetCues, 'at']), 2)) {
        this.placed.add(i)
        this.placed.add(i + 2)
        if (real) {
          this.winCounts.push({ count: num.value, from: i, to: i + 2, of: this.toks[i + 2]!.num!.value })
          this.tradeCounts.push({ min: this.toks[i + 2]!.num!.value, max: this.toks[i + 2]!.num!.value, from: i, to: i + 2 })
        }
        continue
      }
      if (this.placed.has(i)) continue
      if (num.kind === 'range') {
        if (after && S.tradeNouns.has(after.norm)) {
          this.placed.add(i)
          if (real) this.tradeCounts.push({ min: num.a!, max: num.b!, from: i, to: after.i })
        } else if (num.ta && num.tb && this.prevIn(i, new Set(['between', 'from', 'of', 'window']), 2) && !this.prevIn(i, new Set(['bullet', 'macro']), 2)) {
          this.placed.add(i)
          if (real) this.windows.push({ tok, a: num.ta, b: num.tb, overnight })
        } else if (this.prevIn(i, new Set(['bullet', 'macro', 'killzone', 'kz']), 2)) this.placed.add(i)
        continue
      }
      if (num.kind === 'money' || num.kind === 'k') {
        const cue = this.cueOf(i)
        const accountContext = !!this.hitAt(before?.i ?? -1, 'firm') || !!this.hitAt(before?.i ?? -1, 'akind') || (!!after && (S.accountNouns.has(after.norm) || !!this.hitAt(after.i, 'akind') || !!this.hitAt(after.i, 'firm')))
        if (num.kind === 'k' && (accountContext || (num.value >= 25000 && cue.role !== 'money+' && cue.role !== 'money-'))) {
          this.placed.add(i)
          this.accountSizes.push({ tok, size: num.value })
          continue
        }
        if (cue.role === 'notpnl' || this.notPnlAfter(i)) {
          this.placed.add(i)
          continue
        }
        if (cue.role === 'risk') {
          this.placed.add(i)
          if (real) this.add('risk', String(Math.round(num.value * 100)), Math.round(num.value * 100), `Risk $${num.value}`, this.tokConfidence(i, 'high'), [this.span(cue.cue!.i, i)], 'cue:risk')
          continue
        }
        const sign = num.sign !== 0 ? num.sign : cue.role === 'money-' ? -1 : cue.role === 'money+' ? 1 : 0
        if (num.kind === 'k' && sign === 0 && cue.role !== 'money') continue
        this.placed.add(i)
        if (real) this.moneyValues.push({ tok, cents: Math.round(num.value * 100) * (sign === -1 ? -1 : 1), signed: sign !== 0, strength: num.kind === 'money' || cue.cue ? 3 : 2, per: null, cue: cue.cue })
        continue
      }
      // "She made 20 points, i made 8" (sameUnit).
      if (num.kind === 'plain' && num.unit === 'pts') {
        this.placed.add(i)
        const sign = this.cueOf(i).role === 'money-' || ['lost', 'dropped'].includes(this.toks[i - 1]?.norm ?? '') || this.costHim(i) ? -1 : 1
        if (real) this.add('resultPoints', `${sign * Math.round(num.value * 100)}:points`, { value: sign * num.value, unit: 'points' }, `${sign > 0 ? '+' : '-'}${num.value} pts`, this.tokConfidence(i, 'high'), [this.span(i)], 'unit:points')
        continue
      }
      // ---- a plain number: its unit word first
      const count = num.decimals === 0 && num.sign === 0 ? num.value : null
      const unit = after && after.gap.trim() === '' ? after : null
      // "10 a pull": the size of each trade, with no word for contracts. A cue before it says otherwise ("risked 150 a trade").
      if (unit && count !== null && count >= 1 && count <= 500 && wordsFollow(this.toks, i, PER_TRADE_NEXT) && ['none', 'size', 'level'].includes(this.cueOf(i).role)) {
        this.placed.add(i)
        if (real) this.contracts.push({ tok, count, end: i })
        continue
      }
      if (unit && count !== null) {
        const instrumentAfter = this.hitAt(unit.i, 'inst')
        // "2 nq shorts", "2 quick losses": what is counted stands after a market or a word that describes it.
        const counted = this.countedAfter(i)
        if (S.contractNouns.has(unit.norm) || (!!this.otherMarket && S.otherMarkets.has(unit.norm) && count <= 100) || (instrumentAfter && instrumentAfter.start === unit.i && !(counted && counted.i > instrumentAfter.end && (S.directionPlurals.has(counted.norm) || S.tradeNouns.has(counted.norm))))) {
          this.placed.add(i)
          if (real) this.contracts.push({ tok, count, end: instrumentAfter ? instrumentAfter.end : unit.i })
          continue
        }
        const kindAfter = this.hitAt(unit.i, 'akind')
        const firmAfter = this.hitAt(unit.i, 'firm')
        if (S.accountNouns.has(unit.norm) || kindAfter || firmAfter) {
          this.placed.add(i)
          let end = unit.i
          while (this.toks[end + 1] && this.toks[end + 1]!.clause === tok.clause && (S.accountNouns.has(this.toks[end + 1]!.norm) || !!this.hitAt(end + 1, 'akind') || !!this.hitAt(end + 1, 'firm'))) end++
          if (real) this.accountCounts.push({ tok, count, end })
          continue
        }
        // "4 trades", and "2 longs": directions in the plural count trades too.
        const thing = counted ?? unit
        if (S.tradeNouns.has(thing.norm) || (S.directionPlurals.has(thing.norm) && count >= 2 && count <= 30)) {
          this.placed.add(i)
          // "my 2 trade max": a limit he set himself, not trades taken. "4 setups today" may all have been watched.
          const limit = S.tradeLimitNext.has(this.next(thing.i)?.norm ?? '') || (thing.norm === 'setups' && !this.clauseToks(i).some((other) => other.i < i && SETUPS_TAKEN.has(other.norm)))
          if (real && !limit) this.tradeCounts.push({ min: count, max: count, from: i, to: thing.i })
          continue
        }
        if (S.winNouns.has(thing.norm) || S.lossNouns.has(thing.norm) || S.beNouns.has(thing.norm)) {
          // "3 wins", "2 losers" (not "1 loss limit", and "2 l" only next to its "3 w").
          const single = thing.norm.length <= 2
          const partner = this.sentenceToks(i).some((other) => other.i !== thing.i && (S.winNouns.has(other.norm) || S.lossNouns.has(other.norm)) && other.norm.length <= 2)
          if ((!single || partner) && !(thing !== unit && count > 1 && !/s$/.test(thing.norm))) {
            this.placed.add(i)
            if (real && !(this.onlyPassed && this.otherTrades(i, thing.i))) (S.winNouns.has(thing.norm) ? this.winCounts : S.lossNouns.has(thing.norm) ? this.lossCounts : this.beCounts).push({ count, from: i, to: thing.i })
            continue
          }
        }
        if (unit.norm === 'r') {
          this.placed.add(i)
          if (real) this.rValues.push({ tok, value: num.value, signed: false })
          continue
        }
        if (['am', 'pm'].includes(unit.norm) && ((count >= 1 && count <= 12) || (count >= 100 && count <= 1259 && !this.plausiblePrice(count)))) {
          this.placed.add(i)
          const clock = clockOf(`${count}${unit.norm}`)
          if (real && clock) this.times.push({ tok, clock, overnight, end: unit.i })
          continue
        }
        if (['dollars', 'bucks', 'usd'].includes(unit.norm)) {
          const cue = this.cueOf(i)
          this.placed.add(i)
          const sign = cue.role === 'money-' ? -1 : cue.role === 'money+' ? 1 : 0
          if (real && cue.role !== 'notpnl' && !this.notPnlAfter(i)) this.moneyValues.push({ tok, cents: Math.round(num.value * 100) * (sign === -1 ? -1 : 1), signed: sign !== 0, strength: 3, per: null, cue: cue.cue })
          continue
        }
        if (unit.norm === 'times' && count >= 2 && count <= 30 && this.clauseToks(i).some((other) => other.i < i && (S.tradeVerbs.has(other.norm) || !!this.hitAt(other.i, 'dir')))) {
          this.placed.add(i)
          if (real) this.tradeCounts.push({ min: count, max: count, from: i, to: unit.i })
          continue
        }
        if (['min', 'mins', 'minute', 'minutes', 'sec', 'secs', 'seconds', 'hr', 'hrs', 'hour', 'hours', 'days', 'day', 'weeks', 'week', 'months', 'times', 'years'].includes(unit.norm)) {
          this.placed.add(i)
          continue
        }
      }
      if (unit && (S.pointNouns.has(unit.norm) || S.tickNouns.has(unit.norm))) {
        this.placed.add(i)
        if (!real) continue
        const ticks = S.tickNouns.has(unit.norm)
        const cue = this.cueOf(i)
        const stopAfter = this.next(unit.i)
        // "8 tick stop", "risked 10 points", "20 points risk": the distance to the stop.
        const stopWord = (word: string | undefined): boolean => !!word && (S.stopCues.has(word) || word === 'risk')
        if (cue.role === 'stop' || cue.role === 'risk' || stopWord(stopAfter?.norm)) {
          this.add('stopDistance', `${Math.round(num.value * 100)}:${ticks ? 'ticks' : 'points'}`, { value: num.value, unit: ticks ? 'ticks' : 'points' }, `Stop ${num.value} ${ticks ? 'ticks' : 'pts'}`, this.tokConfidence(i, 'high'), [this.span(Math.min(i, cue.role === 'stop' || cue.role === 'risk' ? cue.cue!.i : i), Math.max(unit.i, stopAfter && stopWord(stopAfter.norm) ? stopAfter.i : unit.i))], 'unit:points')
        } else if (cue.role !== 'target' && !this.marketsMove(i, unit.i) && (num.sign !== 0 || cue.role === 'money+' || cue.role === 'money-' || this.prevIn(i, new Set(['caught', 'got', 'for', 'grabbed', 'took', 'made', 'banked']), 2))) {
          const sign = num.sign === -1 || cue.role === 'money-' || (num.sign === 0 && this.costHim(i)) ? -1 : 1
          this.add('resultPoints', `${sign * Math.round(num.value * 100)}:${ticks ? 'ticks' : 'points'}`, { value: sign * num.value, unit: ticks ? 'ticks' : 'points' }, `${sign > 0 ? '+' : '-'}${num.value} ${ticks ? 'ticks' : 'pts'}`, this.tokConfidence(i, 'high'), [this.span(i, unit.i)], 'unit:points')
        }
        continue
      }
      // ---- then its cue word
      const cue = this.cueOf(i)
      const value100 = Math.round(num.value * 100)
      const full = this.plausiblePrice(num.value)
      const clock = num.decimals === 0 && num.sign === 0 && num.intDigits >= 3 && num.intDigits <= 4 && !num.grouped ? clockOf(String(num.value)) : null
      if (cue.role === 'notpnl' || (!full && !['stop', 'target', 'entry', 'exit'].includes(cue.role) && this.notPnlAfter(i))) {
        this.placed.add(i)
        continue
      }
      if (cue.role === 'size' && count !== null && count <= 500) {
        this.placed.add(i)
        if (real) this.contracts.push({ tok, count, end: i })
        // "sized 4 4 and 6": each number that follows is a size too.
        for (let j = i + 1; this.toks[j] && this.toks[j]!.sentence === tok.sentence; j++) {
          const other = this.toks[j]!
          if (other.norm === 'and') continue
          if (other.kind !== 'num' || other.num!.kind !== 'plain' || other.num!.decimals !== 0 || other.num!.value > 500) break
          this.placed.add(j)
          if (real) this.contracts.push({ tok: other, count: other.num!.value, end: j })
        }
        continue
      }
      if (this.placed.has(i)) continue
      if (cue.role === 'risk' && !full && num.sign === 0 && num.value > 0) {
        // Dollars, unless the paragraph speaks in points ("caught 22 points ... risked 10"): settled below.
        this.placed.add(i)
        if (real) this.bareRisk.push({ tok, cue: cue.cue!, value: num.value })
        continue
      }
      if (cue.role === 'exit' && !full && cue.cue && ['closed', 'finished', 'ended'].includes(cue.cue.norm) && num.sign === 0 && num.value >= 20 && !clock) {
        this.placed.add(i)
        const down = this.clauseToks(i).some((other) => other.i < i && i - other.i <= 3 && S.moneyDown.has(other.norm))
        if (real) this.moneyValues.push({ tok, cents: value100 * (down ? -1 : 1), signed: down, strength: 2, per: null, cue: cue.cue })
        continue
      }
      if ((cue.role === 'money+' || cue.role === 'money-' || cue.role === 'money') && !full) {
        const pair = this.wonLostPair(i, cue.cue!)
        if (pair) continue
        this.placed.add(i)
        const sign = num.sign !== 0 ? num.sign : cue.role === 'money-' ? -1 : cue.role === 'money+' ? 1 : 0
        if (real && num.value >= 20) this.moneyValues.push({ tok, cents: value100 * (sign === -1 ? -1 : 1), signed: sign !== 0, strength: 2, per: null, cue: cue.cue })
        continue
      }
      // "1275 pnl", "450 profit": the cue after the number.
      if (after && ['pnl', 'p&l', 'profit', 'loss', 'p/l'].includes(after.norm) && after.gap.trim() === '' && !full) {
        this.placed.add(i)
        const sign = num.sign !== 0 ? num.sign : after.norm === 'loss' ? -1 : after.norm === 'profit' ? 1 : cue.role === 'money-' ? -1 : cue.role === 'money+' ? 1 : 0
        if (real) this.moneyValues.push({ tok, cents: value100 * (sign === -1 ? -1 : 1), signed: sign !== 0, strength: 3, per: null, cue: after })
        continue
      }
      if (num.sign !== 0 && !full) {
        // "+450", "-300": money by the trader's habit, when it is too big to be points or R.
        this.placed.add(i)
        // "long on mnq for +310": the result, said with "for" right before it.
        const said = (!!cue.cue && (S.moneyNeutral.has(cue.cue.norm) || S.exitCues.has(cue.cue.norm))) || before?.norm === 'for'
        if (real && num.value >= 50 && num.decimals !== 1) this.moneyValues.push({ tok, cents: value100 * num.sign, signed: true, strength: said ? 2 : 1, per: null, cue: said && cue.cue && (S.moneyNeutral.has(cue.cue.norm) || S.exitCues.has(cue.cue.norm)) ? cue.cue : null })
        continue
      }
      if (clock && !full && after && S.clockNouns.has(after.norm)) {
        this.placed.add(i)
        this.clockRefs.add(i)
        // "shorted nq at the 950 macro": the time named by what happens then, in the clause of the entry.
        const lead = before && before.norm === 'the' ? this.prev(i, 2) : before
        if (real && lead && S.timeAt.has(lead.norm) && ['macro', 'macros', 'open', 'opening', 'bell', 'candle', 'killzone', 'kz'].includes(after.norm) && this.clauseToks(i).some((other) => other.i < i && this.real(other.i) && (!!this.hitAt(other.i, 'dir') || ['entered', 'reentered', 're-entered', 'took'].includes(other.norm)))) this.clockTold.push({ tok, clock, overnight })
        continue
      }
      // "out 1022 at 21546", "in 1005 @ 21504": the time between the word for getting in or out and the price.
      const nextNum = this.toks[i + 2]
      if (clock && !full && before && (S.timeOfEntry.has(before.norm) || S.timeOfExit.has(before.norm) || ['in', 'out'].includes(before.norm)) && after && after.norm === 'at' && nextNum && nextNum.clause === tok.clause && nextNum.kind === 'num' && nextNum.num!.kind === 'plain' && this.plausiblePrice(nextNum.num!.value)) {
        this.placed.add(i)
        this.clockRefs.add(i)
        if (real) this.times.push({ tok, clock, overnight, role: S.timeOfExit.has(before.norm) || before.norm === 'out' ? 'exit' : 'entry' })
        continue
      }
      // "long mes 835 at 6902", "short 855 from 6904", "835 long 6902": a bare time between the side and its price, or first of all before the side.
      if (clock && !full && ['none', 'entry'].includes(cue.role) && this.timeBesideSide(i)) {
        this.placed.add(i)
        this.clockRefs.add(i)
        if (real) this.times.push({ tok, clock, overnight, role: 'entry' })
        continue
      }
      // "1345 entry at 21705": the time, said right before the word for getting in (or out).
      if (clock && !full && after && (S.timeOfEntry.has(after.norm) || S.timeOfExit.has(after.norm)) && ['none', 'level'].includes(cue.role)) {
        this.placed.add(i)
        if (real) this.times.push({ tok, clock, overnight, role: S.timeOfExit.has(after.norm) ? 'exit' : 'entry' })
        continue
      }
      if (clock && !full && before && S.timePrev.has(before.norm) && cue.role !== 'stop' && cue.role !== 'target') {
        this.placed.add(i)
        if (real) this.times.push({ tok, clock, overnight })
        continue
      }
      if (full && num.sign === 0) {
        const role: PriceRole = cue.role === 'money+' || cue.role === 'money-' || cue.role === 'money' || cue.role === 'risk' || cue.role === 'size' ? 'none' : (cue.role as PriceRole)
        // "had 21480 as target", "6096 was my stop": the cue comes after the number.
        const labelled = this.labels.get(i)
        const said = labelled ?? (role === 'none' || role === 'level' ? this.cueAfter(i, role === 'none' && !cue.sawAt) : null)
        if (cue.role === 'level' && !said) this.placed.add(i)
        if (real) this.prices.push(said ? { tok, value: value100, role: said.role, cue: said.cue, near: false, short: false } : { tok, value: value100, role, cue: cue.cue, near: cue.near, short: false })
        continue
      }
      // A short number after a price cue: "stop 96", "tp 30", "in at 04.50".
      if (!full && num.sign === 0 && num.value < 1000 && ['stop', 'target', 'exit', 'entry'].includes(cue.role) && !(cue.role === 'entry' && !cue.sawAt && !['entered', 'entry', 'filled', 'avg', 'average'].includes(cue.cue!.norm))) {
        if (real) this.prices.push({ tok, value: value100, role: cue.role as PriceRole, cue: cue.cue, near: false, short: true })
        continue
      }
      if (count !== null && count >= 1 && count <= 12 && after && ["o'clock", 'oclock'].includes(after.norm)) {
        this.placed.add(i)
        const hour = clockOf(`${count}:00`)
        if (real && hour) this.times.push({ tok, clock: hour, overnight, end: after.i })
      }
    }
  }
  bareRisk: Array<{ tok: Tok; cue: Tok; value: number }> = []

  /** The next few words of its sentence, over a comma too. */
  private wordsAfter(i: number, count: number): string {
    return this.toks.slice(i + 1, i + 1 + count).filter((tok) => tok.sentence === this.toks[i]!.sentence).map((tok) => tok.norm).join(' ')
  }

  /** "Market was red", "the candle closed green": how something else went. "Was green at first", "went red then ...": how it stood for a while. */
  private notItsColour(hit: Hit): boolean {
    const verb = hit.start === hit.end ? this.prev(hit.start) : this.toks[hit.start]!
    const whose = verb && this.prev(verb.i)
    if (whose && (S.marketSubjects.has(whose.norm) || S.structure.has(whose.norm) || ELSE_COLOURED.has(whose.norm) || this.hitAt(whose.i, 'inst'))) return true
    return !!verb && ['was', 'went', 'stayed'].includes(verb.norm) && FOR_A_WHILE.test(this.wordsAfter(hit.end, 3))
  }

  /** "Stopped for 8 points", "stopped out for 8 points", "took a 7 point loss": the points at `i` are what it cost, and no win. */
  private costHim(i: number): boolean {
    if (/^(?:(?:pts?|points?|ticks?|handles?) )?(?:loss|losses|loser|l|haircut|hit(?! (?:my|the|it|tp|target|that)(?: |$)))(?: |$)/.test(this.wordsAfter(i, 3))) return true
    let at = i - 1
    while (at > i - 4 && /^(?:for|about|like|only|just|a|full|by|around)$/.test(this.toks[at]?.norm ?? '')) at--
    return !!this.toks[at] && this.toks[at]!.sentence === this.toks[i]!.sentence && this.hitAt(at, 'outcome')?.id === 'loss'
  }

  /** "Lost a short and then it just ran up 30 points without me": how far price went once he was out, and no result of his. */
  private marketsMove(i: number, unit: number): boolean {
    const words = (from: number, to: number): string => this.toks.slice(Math.max(0, from), to).map((tok) => tok.norm).join(' ')
    if (/^without (?:me|us)$/.test(words(unit + 1, unit + 3))) return true
    return /(?:^| )(?:it|price|market|that|just|then|and) (?:just |then )?(?:ran|went|ripped|shot|flew|moved|popped|climbed|bounced|squeezed|dropped|dumped|fell|tanked)(?: (?:right|straight|back|another|like))* (?:up|down)$/.test(words(i - 6, i))
      && this.toks.slice(Math.max(0, i - 25), i).some((tok) => /^(?:lost|stopped|smoked|loss|loser)$/.test(tok.norm) && tok.sentence >= this.toks[i]!.sentence - 1)
  }

  /**
   * "risked 150" is dollars. "caught 22 points ... risked 10" is the stop in points: filled when the R
   * said agrees with the two (22 / 10 is "a little over 2r"), offered when the number is too small for dollars.
   */
  resolveBareRisk(): void {
    const points = [...this.out.values()].find((suggestion) => suggestion.field === 'resultPoints' && (suggestion.value as { unit: string }).unit === 'points')
    const gained = points ? Math.abs((points.value as { value: number }).value) : null
    for (const item of this.bareRisk) {
      const i = item.tok.i
      const agrees = gained !== null && this.rValues.some((r) => Math.abs(gained / item.value - Math.abs(r.value)) <= 0.35)
      if (gained !== null && (agrees || item.value < 20)) {
        this.add('stopDistance', `${Math.round(item.value * 100)}:points`, { value: item.value, unit: 'points' }, `Stop ${item.value} pts`, agrees ? this.tokConfidence(i, 'high') : 'medium', [this.span(item.cue.i, i)], agrees ? 'risk:points=result/R' : 'risk:points')
      } else if (item.value >= 20) {
        const value100 = Math.round(item.value * 100)
        // Beside a result in points and with no R to settle it, the number may be points as well: offered.
        this.add('risk', String(value100), value100, `Risk $${item.value}`, gained !== null ? 'medium' : this.tokConfidence(i, 'high'), [this.span(item.cue.i, i)], 'cue:risk')
      }
    }
  }

  dates: Tok[] = []
  times: Array<{ tok: Tok; clock: Clock; overnight: boolean; end?: number; role?: 'entry' | 'exit' }> = []
  windows: Array<{ tok: Tok; a: Clock; b: Clock; overnight: boolean; end?: number }> = []
  contracts: Array<{ tok: Tok; count: number; end: number }> = []
  accountCounts: Array<{ tok: Tok; count: number; end: number }> = []
  accountSizes: Array<{ tok: Tok; size: number }> = []
  tradeCounts: Array<{ min: number; max: number; from: number; to: number }> = []
  /** `of`: said as "2 for 3", the winners of every trade taken; other counts of winners then tell the same ones again. */
  winCounts: Array<{ count: number; from: number; to: number; of?: number }> = []
  lossCounts: Array<{ count: number; from: number; to: number }> = []
  beCounts: Array<{ count: number; from: number; to: number }> = []

  /** The word a count at `i` counts, past a market and describing words: "2 [nq] [quick] shorts". Null when nothing stands between. */
  countedAfter(i: number): Tok | null {
    let at = this.next(i)
    const first = at
    const market = at ? this.hitAt(at.i, 'inst') : null
    if (at && market && market.start === at.i) at = this.next(market.end)
    for (let hop = 0; hop < 2 && at && S.countAdjectives.has(at.norm); hop++) at = this.next(at.i)
    return at && at !== first ? at : null
  }

  /** "$1500 payout", "800 from the trailing dd": the words after the amount at `i` say it is no trade result. */
  notPnlAfter(i: number): boolean {
    // "bought a new 100k eval for 150 bucks": what something cost.
    if (this.clauseToks(i).some((tok) => tok.i < i && S.purchaseVerbs.has(tok.norm))) return true
    let at = i
    const unit = this.next(at)
    if (unit && ['dollars', 'bucks', 'usd'].includes(unit.norm)) at = unit.i
    for (let step = 0; step < 4; step++) {
      if (wordsFollow(this.toks, at, NOT_PNL_AFTER) > 0) return true
      const tok = this.next(at)
      if (!tok || !S.notPnlBetween.has(tok.norm)) return false
      at = tok.i
    }
    return false
  }

  /**
   * "7311 long 7307 stop 7325 target", "7304 in, 7300 sl, 7312 tp": a row of prices, each with its word behind it. Told so by its
   * two ends: it opens with a price and closes with a word.
   */
  readLabels(): void {
    const roleOf = (tok: Tok): PriceRole | null => {
      const dir = this.hitAt(tok.i, 'dir')
      if (dir && !dir.weak) return 'entry'
      if (S.stopCues.has(tok.norm)) return 'stop'
      if (S.targetCues.has(tok.norm)) return 'target'
      return ['in', 'entry'].includes(tok.norm) ? 'entry' : ['out', 'exit'].includes(tok.norm) ? 'exit' : null
    }
    let row: Array<{ price: Tok | null; role: PriceRole | null; tok: Tok }> = []
    const close = (): void => {
      const pairs = row.length / 2
      if (pairs >= 2 && Number.isInteger(pairs) && row.every((one, k) => (k % 2 === 0) === (one.price !== null))) {
        const roles = row.filter((_, k) => k % 2 === 1).map((one) => one.role)
        if (new Set(roles).size === roles.length) for (let k = 0; k < row.length; k += 2) this.labels.set(row[k]!.tok.i, { role: row[k + 1]!.role!, cue: row[k + 1]!.tok })
      }
      row = []
    }
    this.toks.forEach((tok, i) => {
      // (A comma may stand in the row, or behind it: "7311 long 7307 stop, 7325 filled".)
      if (i > 0 && (this.toks[i - 1]!.sentence !== tok.sentence || (this.toks[i - 1]!.clause !== tok.clause && row.length >= 4 && row.length % 2 === 0 && !roleOf(this.toks[i + 1] ?? tok)))) close()
      if (tok.kind === 'num' && tok.num!.kind === 'plain' && tok.num!.sign === 0 && this.plausiblePrice(tok.num!.value)) row.push({ price: tok, role: null, tok })
      else if (roleOf(tok)) row.push({ price: null, role: roleOf(tok), tok })
      else if (!(tok.kind === 'num' ? tok.num!.kind === 'time' || tok.num!.value <= 60 : ['and', 'a', 'the', 'my', 'full', ...S.contractNouns].includes(tok.norm) || !!this.hitAt(i, 'inst'))) close()
    })
    close()
  }
  labels = new Map<number, { role: PriceRole; cue: Tok }>()

  /** The number at `i` stands beside the side he took and its price follows, with nothing else between them but the market and "at" or "from". */
  timeBesideSide(i: number): boolean {
    const clause = this.toks[i]!.clause
    const sideOrMarket = (at: number): 'dir' | 'inst' | null => (this.toks[at]?.clause !== clause ? null : this.hitAt(at, 'dir') ? 'dir' : this.hitAt(at, 'inst') ? 'inst' : null)
    let from = i - 1
    let side = false
    for (let kind = sideOrMarket(from); kind; kind = sideOrMarket(--from)) side ||= kind === 'dir'
    // "took profit on my long 920 at 6911", "closed short 955 at 6911": the time and price of something else.
    if (side && this.toks[from]?.clause === clause && !['a', 'an', 'another', 'quick', 'then', 'went', 'took', 'again'].includes(this.toks[from]!.norm)) return false
    let to = i + 1
    // The time first: nothing of the sentence stands before it.
    if (!side && this.toks[i - 1]?.sentence !== this.toks[i]!.sentence) for (let kind = sideOrMarket(to); kind; kind = sideOrMarket(++to)) side ||= kind === 'dir'
    if (['at', '@', 'from'].includes(this.toks[to]?.norm ?? '')) to++
    const price = this.toks[to]
    return side && price?.clause === clause && price.kind === 'num' && price.num!.kind === 'plain' && price.num!.sign === 0 && this.plausiblePrice(price.num!.value)
  }

  /** The price cue said after the number at `i`: "<price> as my target", "<price> was the stop". `bare`: nothing before it says what it is. */
  cueAfter(i: number, bare = false): { role: PriceRole; cue: Tok } | null {
    const link = this.next(i)
    // "7304 long", "mes 7336 short 2 contracts": straight before the side it is his way in. Not "2 points short of it", nor where the side
    // has a price with a word of its own behind it ("7304 long at 7306").
    const side = link && link.gap.trim() === '' ? this.hitAt(link.i, 'dir') : null
    if (bare && link && side && !side.weak && side.start === link.i) {
      const then = this.next(side.end)
      if (!then || !(SIDE_GOES_ON.has(then.norm) || (['at', '@', 'from', 'in'].includes(then.norm) && this.next(then.i)?.kind === 'num'))) return { role: 'entry', cue: link }
    }
    // "During the 7319 short", "that 7304 long": the trade by its price.
    if (link && link.gap.trim() === '' && ['long', 'short'].includes(link.norm) && ['the', 'my', 'that', 'this', 'a', 'one'].includes(this.prev(i)?.norm ?? '')) return { role: 'entry', cue: link }
    // "21733 entry", "6110 exit": the word for it straight after the price.
    if (link && link.gap.trim() === '' && ['entry', 'fill', 'exit'].includes(link.norm)) return { role: link.norm === 'exit' ? 'exit' : 'entry', cue: link }
    // "6104.5 in, 6098.5 sl, 6116.5 tp": the same with the short words, when the word closes what it says.
    const closes = !!link && link.gap.trim() === '' && this.toks[link.i + 1]?.clause !== link.clause
    // "7333 covered", "7310 done": the way out, by the word that closes it.
    if (closes && CLOSED_THERE.has(link!.norm)) return { role: 'exit', cue: link! }
    if (closes && ['in', 'out', ...S.stopCues, ...S.targetCues].includes(link!.norm)) return { role: link!.norm === 'in' ? 'entry' : link!.norm === 'out' ? 'exit' : S.stopCues.has(link!.norm) ? 'stop' : 'target', cue: link! }
    if (!link || !['as', 'was', 'is', 'for'].includes(link.norm)) return null
    for (let step = 2; step <= 4; step++) {
      const tok = this.next(i, step)
      if (!tok) return null
      if (S.stopCues.has(tok.norm)) return { role: 'stop', cue: tok }
      if (S.targetCues.has(tok.norm)) return { role: 'target', cue: tok }
      if (['entry', 'fill'].includes(tok.norm)) return { role: 'entry', cue: tok }
      if (tok.norm === 'exit') return { role: 'exit', cue: tok }
      if (!S.cueAfterBetween.has(tok.norm)) return null
    }
    return null
  }

  /** "won 3 lost 2": counts, not dollars. */
  wonLostPair(i: number, cue: Tok): boolean {
    const num = this.toks[i]!.num!
    if (num.decimals !== 0 || num.sign !== 0 || num.value > 30 || !['won', 'lost'].includes(cue.norm)) return false
    const other = cue.norm === 'won' ? 'lost' : 'won'
    const partner = this.sentenceToks(i).find((tok) => tok.norm === other && this.toks[tok.i + 1]?.kind === 'num' && this.toks[tok.i + 1]!.num!.kind === 'plain' && this.toks[tok.i + 1]!.num!.value <= 30)
    const nounAfter = this.toks[i + 1] && (S.tradeNouns.has(this.toks[i + 1]!.norm) || ['of', 'out'].includes(this.toks[i + 1]!.norm))
    if (!partner && !nounAfter) return false
    this.placed.add(i)
    if (this.real(i)) (cue.norm === 'won' ? this.winCounts : this.lossCounts).push({ count: num.value, from: cue.i, to: i })
    return true
  }

  // ---- prices

  pricesSay: 'win' | 'loss' | null = null

  /**
   * "Bought 2 mes 7302 sold 7312", "7316 long to 7322": where these rules leave his In or his Out without a part, or take one for the
   * other, the day box's reading of the same words says which is which. After a bare "to" the Out stays offered: it may be a plan.
   */
  private asInTheDay(full: readonly PriceFact[]): void {
    const real = full.filter((price) => this.real(price.tok.i))
    const [ins, outs] = [real.filter((price) => price.role === 'entry'), real.filter((price) => price.role === 'exit')]
    if (this.ctx.trade || this.ctx.taken || this.passes.length > 0 || this.onlyPassed || this.isRun || this.maybeRun || real.length < 2 || (ins.length === 1 && outs.length === 1)) return
    const now = new Date(this.ctx.now)
    const told = oneTold(this.text, { day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, instrument: (this.instrument?.key ?? this.ctx.lastInstrument) as InstrumentKey | null, speller: this.ctx.speller })
    if (!told) return
    // "Got 7311.5, sold 7319": the side of a "sold" he got out with is not his.
    const sides = [...this.out.values()].filter((one) => one.field === 'direction')
    const byVerb = told.cued && sides.every((one) => one.why === 'bought/sold')
    if (!byVerb && this.direction !== null && this.direction !== told.trade.direction) return
    const [entry, exit] = [real.find((price) => price.tok.from === told.entry), real.find((price) => price.tok.from === told.exit)]
    if (!entry || !exit || [entry, exit].some((price) => ['stop', 'target'].includes(price.role)) || [...ins, ...outs].some((price) => price !== entry && price !== exit)) return
    // A third price nobody has placed: which of them is his is for him to say.
    if (real.some((price) => price !== entry && price !== exit && price.role === 'none')) return
    // "7302 to 7312", "7302 > 7312" may be the plan as well: its own rule, below. Only an In read off the wrong end is put right:
    // "7335 short to 7327".
    if (/^\s*(?:to|-|–|—|>|→|->)\s*$/.test(this.text.slice(entry.tok.to, exit.tok.from).replace(/\b(?:long|short|es|mes|nq|mnq)\b/gi, ''))) {
      if (exit.role === 'entry' && entry.role !== 'entry') {
        Object.assign(entry, { role: 'entry', near: false })
        Object.assign(exit, { role: 'exit', near: true })
      }
      return
    }
    if (!told.cued) return
    Object.assign(entry, { role: 'entry', near: false })
    Object.assign(exit, { role: 'exit', near: false })
    // "Bought 2 mes 7302 sold 7312": the first of the two is the way in, so the side is told as surely as they are.
    const side = told.trade.direction!
    const word = this.hits.find((hit) => hit.type === 'dir' && (hit.id === side || (byVerb && hit.weak)) && this.real(hit.start) && !this.toks[hit.start]!.fuzzy && this.mod(hit.start) !== 'hedge')
    if (!word) return
    for (const one of sides) if (one.value !== side) this.out.delete(one.key)
    this.direction = side
    this.add('direction', side, side, side === 'long' ? 'Long' : 'Short', 'high', [this.span(word.start, word.end)], 'day')
  }

  resolvePrices(): void {
    const label = (value: number): string => (value % 100 === 0 ? String(value / 100) : (value / 100).toFixed(2))
    // "Out 7308, 7311 and the rest at 7316": out of one trade, and the last of them is its Out. "Closed the long at 7311" is no In.
    for (const list of this.outs) {
      const told = list.map((i) => this.prices.find((price) => price.tok.i === i && !price.short))
      if (told.some((price) => !price || !['exit', 'entry', 'none'].includes(price.role) || !this.real(price.tok.i))) continue
      told.forEach((price, k) => Object.assign(price!, k === told.length - 1 ? { role: 'exit' } : { role: 'level' }))
    }
    // "Tp 7311.75 hit", "full stop 7336": out there, unless he says another way out. Of two targets hit, the last.
    const hit = this.reached.flatMap((i) => this.prices.filter((price) => price.tok.i === i && !price.short && ['target', 'stop', 'none', 'level', 'exit'].includes(price.role) && this.real(i)))
    if (hit.length > 0 && !this.prices.some((price) => price.role === 'exit' && !hit.includes(price))) hit.forEach((price, k) => Object.assign(price, { role: k === hit.length - 1 ? 'exit' : 'level' }))
    // "Closed the 7304 long at 7311": the trade by its In.
    for (const price of this.prices) if (this.byIn.includes(price.tok.i) && !price.short && price.role === 'exit' && this.real(price.tok.i)) price.role = 'entry'
    const full = this.prices.filter((price) => !price.short)
    // "shorted the retrace into the fvg at 6138, stop 6146, target 6110": the price before the stop is the entry.
    const hasEntry = (): boolean => full.some((price) => price.role === 'entry')
    let orderEntry: PriceFact | null = null
    if (!hasEntry()) {
      const firstManaged = this.prices.find((price) => price.role === 'stop' || price.role === 'target' || price.role === 'exit')
      if (firstManaged) {
        const candidate = [...full].reverse().find((price) => price.tok.i < firstManaged.tok.i && price.tok.sentence === firstManaged.tok.sentence && (price.role === 'level' || price.role === 'none'))
        // ... or the market straight before it, with the direction told elsewhere: "i longed it. mes 6066, out 6074".
        const marketFirst = !!candidate && this.direction !== null && !!this.hitAt(candidate.tok.i - 1, 'inst') && this.real(candidate.tok.i)
        const traded = candidate && (marketFirst || this.sentenceToks(candidate.tok.i).some((tok) => tok.i < candidate.tok.i && (S.tradeVerbs.has(tok.norm) || !!this.hitAt(tok.i, 'dir')) && this.real(tok.i)))
        if (candidate && traded) {
          candidate.role = 'entry'
          orderEntry = candidate
        }
      }
    }
    // "Alert fired at 7304, longed it, out 7311", "the room called the top at 7319, i shorted it": the one price he points back at.
    if (!hasEntry()) {
      const points = this.toks.find((tok, i) => ['longed', 'shorted', 'bought', 'sold'].includes(tok.norm) && ['it', 'that', 'there'].includes(this.next(i)?.norm ?? '') && this.next(i, 2)?.kind !== 'num' && this.real(i))
      const before = points ? full.filter((price) => price.tok.i < points.i && price.tok.sentence === points.sentence && this.real(price.tok.i)) : []
      if (points && before.length === 1 && (before[0]!.role === 'none' || ['hit', 'tapped', 'tagged', 'triggered'].includes(before[0]!.cue?.norm ?? ''))) Object.assign(before[0]!, { role: 'entry', cue: points })
    }
    // "7304 long 7311": one side between two prices. The first is his way in; the second most likely his way out, and may be the plan.
    for (const price of full) {
      const own = price.role === 'entry' && price.cue && price.cue.i > price.tok.i ? full.find((other) => other !== price && other.role === 'entry' && other.cue === price.cue && other.tok.i > price.tok.i) : undefined
      if (own) Object.assign(own, { role: 'exit', near: this.cueAfter(own.tok.i)?.role !== 'exit' })
    }
    // "So theres the short. 7336.": a price by itself, right after the side.
    if (!hasEntry() && this.direction !== null) {
      const alone = full.filter((price) => price.role === 'none' && this.real(price.tok.i) && this.sentenceToks(price.tok.i).length === 1 && !!this.hitAt(price.tok.i - 1, 'dir'))
      if (alone.length === 1) alone[0]!.role = 'entry'
    }
    const traded = full.filter((price) => price.role === 'entry' && price.cue && ['bought', 'sold'].includes(price.cue.norm))
    if (traded.length === 2 && traded[0]!.cue!.norm !== traded[1]!.cue!.norm) traded[1]!.role = 'exit'
    // "one short on nq off the 4h fvg, 21810 to 21770": two bare prices joined by "to" in the sentence that
    // tells the trade, and no other entry: in and out, offered.
    if (!full.some((price) => price.role === 'entry')) {
      for (const price of full) {
        const to = this.toks[price.tok.i + 1]
        const other = full.find((candidate) => candidate.tok.i === price.tok.i + 2)
        if (price.role !== 'none' || !other || other.role !== 'none' || !to || to.norm !== 'to' || to.clause !== price.tok.clause || !this.real(price.tok.i)) continue
        if (!this.sentenceToks(price.tok.i).some((tok) => !!this.hitAt(tok.i, 'dir') && this.real(tok.i))) continue
        price.role = 'entry'
        price.near = true
        other.role = 'exit'
        other.cue = to
        other.near = true
        break
      }
    }
    this.asInTheDay(full)
    const entries = full.filter((price) => price.role === 'entry')
    const reference = this.instrument?.key ?? this.ctx.lastInstrument
    const anchor = entries[0]?.value ?? full[0]?.value ?? (reference ? this.ctx.refPrice100?.[reference] : undefined) ?? null
    const anchorFromText = entries.length > 0 || full.length > 0
    // Short prices: "stop 96" beside "long 6104" is 6096.
    const alternatives = new Map<PriceFact, number>()
    for (const price of this.prices.filter((candidate) => candidate.short)) {
      const num = price.tok.num!
      if (anchor === null) {
        price.role = 'none'
        continue
      }
      const digits = num.intDigits
      const step = 10 ** digits * 100
      const base = Math.floor(anchor / step) * step
      const options = [base - step + price.value, base + price.value, base + step + price.value]
      const expanded = options.reduce((best, option) => (Math.abs(option - anchor) < Math.abs(best - anchor) ? option : best))
      // The same number read as a distance in points ("stop 30" on NQ).
      const distancePlausible = price.role === 'stop' && num.decimals === 0 && price.value <= anchor * 0.0075
      const side = this.direction === null ? null : price.role === 'stop' ? (this.direction === 'long' ? expanded < anchor : expanded > anchor) : price.role === 'target' ? (this.direction === 'long' ? expanded > anchor : expanded < anchor) : null
      if (side === false && distancePlausible) {
        this.placed.add(price.tok.i)
        this.add('stopDistance', `${price.value}:points`, { value: price.value / 100, unit: 'points' }, `Stop ${price.value / 100} pts`, 'medium', [this.span(price.cue!.i, price.tok.i)], 'short:distance')
        price.role = 'none'
        continue
      }
      if (side === false) {
        price.role = 'none'
        continue
      }
      if (distancePlausible) alternatives.set(price, price.value)
      price.value = expanded
      price.near = !anchorFromText || side === null
    }
    // "long from 21340 to 21388": the price after "to" is where it was taken off. Sure only when it lies on the winning side.
    for (const price of full) {
      // "es long 6119 → 6131": an arrow from the entry says where it was taken off, as "from ... to" does.
      const arrow = /→|->|=>|⇒/.test(price.tok.gap) && !!this.prev(price.tok.i) && entries.some((candidate) => candidate.tok.i === price.tok.i - 1)
      const to = arrow ? price.tok : this.prev(price.tok.i)
      const from = arrow ? this.prev(price.tok.i) : this.prev(price.tok.i, 2)
      const entry = from ? entries.find((candidate) => candidate.tok.i === from.i) : undefined
      // ... and "short mnq 21555 to 21530": the same, with the entry told by its direction or its market.
      const withFrom = !!entry && (arrow || this.prev(entry.tok.i)?.norm === 'from')
      const told = withFrom || (!!entry && !!entry.cue && (!!this.hitAt(entry.cue.i, 'dir') || S.entryCues.has(entry.cue.norm)) && entry.tok.i - entry.cue.i <= 3)
      if (price.role !== 'none' || !to || (to.norm !== 'to' && !arrow) || !entry || !told || !this.real(price.tok.i)) continue
      const losing = this.direction === null || (this.direction === 'long' ? price.value <= entry.value : price.value >= entry.value)
      if (!withFrom) {
        // Without "from" it may be the plan as well ("long es 6100 to 6120 was the plan but got stopped"):
        // never against the result that is told, and sure only beside a win that is.
        // A win told in words, or in figures: "+400 on the trade", "+2r".
        const said = (outcome: string): boolean =>
          this.hits.some((hit) => hit.type === 'outcome' && hit.id === outcome && this.real(hit.start)) ||
          (outcome === 'win' && (this.rValues.some((r) => r.signed && r.value > 0) || this.moneyValues.some((item) => item.signed && item.cents > 0))) ||
          (outcome === 'loss' && (this.rValues.some((r) => r.signed && r.value < 0) || this.moneyValues.some((item) => item.signed && item.cents < 0)))
        const after = this.next(price.tok.i)
        if ((!losing && (said('loss') || said('breakeven'))) || (after && ['was', 'is', 'as'].includes(after.norm))) continue
        price.role = 'exit'
        price.cue = to
        price.near = losing || !said('win')
        continue
      }
      price.role = 'exit'
      price.cue = to
      price.near = losing
    }
    const emit = (field: 'entryPrice' | 'stopPrice' | 'targetPrice' | 'exitPrice', role: PriceRole, word: string): void => {
      const all = this.prices.filter((price) => price.role === role || (field === 'exitPrice' && price.role === 'reached'))
      if (all.length === 0) return
      const values = [...new Set(all.map((price) => price.value))]
      const span = (price: PriceFact): Span => (price.cue && price.cue.i > price.tok.i && price.cue.i - price.tok.i <= 4 ? this.span(price.tok.i, price.cue.i) : this.span(price.cue && price.cue.i < price.tok.i && price.tok.i - price.cue.i <= 6 && role !== 'reached' ? price.cue.i : price.tok.i, price.tok.i))
      for (const price of all) this.placed.add(price.tok.i)
      const instrument = this.instrument
      const offGrid = (price: PriceFact): boolean => !!instrument && price.value % instrument.tick100 !== 0
      if (values.length === 1) {
        const first = all[0]!
        const wrongSide =
          this.direction !== null && entries[0] && field !== 'entryPrice' && field !== 'exitPrice' && (field === 'stopPrice' ? (this.direction === 'long' ? first.value >= entries[0].value : first.value <= entries[0].value) : this.direction === 'long' ? first.value <= entries[0].value : first.value >= entries[0].value)
        // "from 6090ish", "~6090", "around 6090": a price said roughly is offered.
        const rough = (price: PriceFact): boolean => this.rough(price.tok.i)
        // In a run each trade has its own prices: one price told is one trade's, offered.
        let confidence: Confidence = this.maybeRun || first.near || first.role === 'reached' || first === orderEntry || wrongSide || offGrid(first) || all.some((price) => price.tok.fuzzy || this.mod(price.tok.i) === 'hedge' || rough(price)) ? 'medium' : 'high'
        const distance = alternatives.get(first)
        if (first === orderEntry) {
          // The entry immediately followed by its stop: as good as a cue.
          const after = this.toks[first.tok.i + 1]
          if (after && S.stopCues.has(after.norm) && !offGrid(first)) confidence = 'high'
        }
        if (distance !== undefined) {
          this.add(field, `${first.value}|distance:${distance}`, first.value, `${word} ${label(first.value)} or a ${distance / 100} pt stop`, 'medium', all.map(span), 'short:two-readings', [
            { key: `${field}:${first.value}`, value: first.value, label: `${word} ${label(first.value)}` },
            { key: `stopDistance:${distance}:points`, value: { value: distance / 100, unit: 'points' }, label: `Stop ${distance / 100} pts` }
          ])
        } else this.add(field, String(first.value), first.value, `${word} ${label(first.value)}`, confidence, all.map(span), first.short ? 'short:expanded' : first === orderEntry ? 'order' : first.role === 'reached' ? 'reached' : `cue:${role}`)
      } else if (values.length === 2 && !this.isRun && !this.maybeRun) {
        this.add(field, values.join('|'), values[0], values.map((value) => `${word} ${label(value)}`).join(' or '), 'medium', all.map(span), 'two-prices', values.map((value) => ({ key: `${field}:${value}`, value, label: `${word} ${label(value)}` })))
      }
    }
    emit('entryPrice', 'entry', 'Entry')
    emit('stopPrice', 'stop', 'Stop')
    emit('targetPrice', 'target', 'Target')
    emit('exitPrice', 'exit', 'Exit')
    // What the prices say of the result, when one entry and one exit are plainly read with a direction.
    const exits = full.filter((price) => price.role === 'exit' && !price.near)
    const sureEntries = entries.filter((price) => !price.near)
    if (this.direction && sureEntries.length === 1 && exits.length === 1 && exits[0]!.value !== sureEntries[0]!.value) this.pricesSay = (exits[0]!.value > sureEntries[0]!.value) === (this.direction === 'long') ? 'win' : 'loss'
    // No instrument was named and the prices fit only another family than the last one traded.
    if (!this.instrumentSaid && !this.otherMarket && entries.length > 0) {
      const families = [...new Set(this.ctx.instruments.map((instrument) => instrument.family))].filter((family) => {
        const band = this.ctx.instruments.find((instrument) => instrument.family === family)!.band
        return entries.every((price) => price.value / 100 >= band[0] && price.value / 100 <= band[1])
      })
      const last = this.ctx.instruments.find((instrument) => instrument.key === this.ctx.lastInstrument)
      const offered = [...this.out.values()].find((suggestion) => suggestion.field === 'instrument')
      if (families.length === 1 && offered?.alternatives) {
        // "micros" and prices that fit one family: the micro of that family.
        const fits = offered.alternatives.filter((alternative) => this.ctx.instruments.find((instrument) => instrument.key === alternative.value)?.family === families[0])
        if (fits.length === 1) {
          this.out.delete(offered.key)
          this.add('instrument', String(fits[0]!.value), fits[0]!.value, fits[0]!.label, 'medium', [...offered.spans, ...entries.map((price) => this.span(price.tok.i))], 'class+price-scale')
        }
      } else if (families.length === 1 && (!last || last.family !== families[0]) && !offered) {
        const keys = this.ctx.instruments.filter((instrument) => instrument.family === families[0]).map((instrument) => instrument.key)
        this.add('instrument', keys.join('|'), keys[0], keys.join(' or '), 'medium', entries.map((price) => this.span(price.tok.i)), 'price-scale', keys.map((key) => ({ key: `instrument:${key}`, value: key, label: key })))
      }
    }
  }

  // ---- times and dates

  resolveTimes(): void {
    const ENTRY_BEFORE = new Set(['entered', 'entry', 'in', 'took', 'filled', 'long', 'short', 'longed', 'shorted', 'got', 'trade', 'reentered'])
    const EXIT_BEFORE = new Set(['out', 'exited', 'exit', 'closed', 'stopped', 'covered', 'flat', 'done'])
    const NARRATIVE_AFTER = S.clockNouns
    const entry: Array<{ text: string; sure: boolean; span: Span; confidence: Confidence }> = []
    const exit: Array<{ text: string; sure: boolean; span: Span; confidence: Confidence }> = []
    const told: typeof entry = []
    for (const time of this.times) {
      const i = time.tok.i
      const end = time.end ?? i
      const after = this.next(end)
      const read = clock24(time.clock, time.overnight)
      if (after && NARRATIVE_AFTER.has(after.norm)) continue
      let role: 'entry' | 'exit' | null = time.role ?? null
      let cueAt = i
      for (let step = 1; step <= 4 && !time.role; step++) {
        const tok = this.prev(i, step)
        // "in at 21504 at 1005": the time of the price said just before it.
        const price = tok && tok.kind === 'num' && step <= 2 ? this.prices.find((candidate) => candidate.tok.i === tok.i && (candidate.role === 'entry' || candidate.role === 'exit')) : undefined
        if (price) {
          role = price.role === 'exit' ? 'exit' : 'entry'
          cueAt = tok!.i
          break
        }
        if (!tok || tok.kind === 'num') break
        if (EXIT_BEFORE.has(tok.norm) || (tok.norm === 'hit' && [this.prev(tok.i)?.norm, this.next(tok.i)?.norm].some((word) => !!word && (S.targetCues.has(word) || S.stopCues.has(word))))) {
          role = 'exit'
          cueAt = tok.i
          break
        }
        if (ENTRY_BEFORE.has(tok.norm) || this.hitAt(tok.i, 'dir')) {
          role = 'entry'
          cueAt = tok.i
          break
        }
        // "short on es at 1012": the market stands between.
        if (this.hitAt(tok.i, 'inst')) continue
        if (!S.fillers.has(tok.norm) && !['it', 'a', 'the', 'my', 'this', 'that', 'one', 'by'].includes(tok.norm)) break
      }
      const item = { text: read.text, sure: read.sure, span: this.span(i, end), confidence: (read.sure && !this.rough(i) ? this.tokConfidence(i, 'high') : 'medium') as Confidence }
      if (role === 'exit') exit.push(item)
      else if (role === 'entry') entry.push(item)
      else {
        // "got it at 9:42 entered short": a time right before the entry.
        const soon = this.nextIn(end, new Set(['entered', 'took', 'shorted', 'longed', 'went']), 2)
        const at = this.prev(i)
        if (soon) entry.push({ ...item, confidence: 'medium' })
        // "shorted the sweep of the lunch high around 145": a time said in the clause that tells the trade.
        else if (at && S.timeAt.has(at.norm) && this.clauseToks(i).some((tok) => tok.i < i && this.real(tok.i) && (['entered', 'reentered', 're-entered', 'chased', 'took', 'scalped'].includes(tok.norm) || (!!this.hitAt(tok.i, 'dir') && !this.taken.has(tok.i))))) told.push({ ...item, confidence: 'medium' })
      }
      void cueAt
    }
    if (entry.length === 0 && told.length === 0 && this.clockTold.length === 1) {
      const named = this.clockTold[0]!
      told.push({ text: clock24(named.clock, named.overnight).text, sure: false, span: this.span(named.tok.i), confidence: 'medium' })
    }
    if (entry.length === 0 && told.length === 1) entry.push(told[0]!)
    if (entry.length === 1 || new Set(entry.map((item) => item.text)).size === 1) {
      if (entry[0]) this.add('entryTime', entry[0].text, entry[0].text, `In ${entry[0].text}`, entry[0].confidence, entry.map((item) => item.span), 'cue:entry')
    }
    if (exit.length === 1) this.add('exitTime', exit[0]!.text, exit[0]!.text, `Out ${exit[0]!.text}`, exit[0]!.confidence, [exit[0]!.span], 'cue:exit')
    if (this.windows.length === 1) {
      const window = this.windows[0]!
      const from = clock24(window.a, window.overnight)
      const to = clock24(window.b, window.overnight)
      const value = { from: from.text, to: to.text }
      this.add('window', `${from.text}-${to.text}`, value, `${from.text}–${to.text}`, this.isRun && from.sure && to.sure ? 'high' : 'medium', [this.span(window.tok.i, window.end ?? window.tok.i)], 'range')
    }
  }

  resolveDate(): void {
    const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    const SHORT = byWord<number>({ sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 })
    const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    const today = new Date(this.ctx.now)
    const given = /^(\d{4})-(\d{2})-(\d{2})$/.exec(this.ctx.today ?? '')
    const midnight = given ? new Date(Number(given[1]), Number(given[2]) - 1, Number(given[3])) : new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const key = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    const show = (date: Date): string => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()]} ${date.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getMonth()]}`
    const weekdayAt = (i: number): number | null => {
      const tok = this.toks[i]
      if (!tok || tok.kind !== 'word') return null
      const full = DAYS.indexOf(tok.norm)
      return full !== -1 ? full : SHORT[tok.norm] ?? null
    }
    /**
     * It opens its line, and what follows is a mark, the line's end or words of a trade or of a whole day: "11/24: long ...",
     * "tuesday short 7326 ...", "tuesday was rough", "thursday recap: ...". Further on, only a sentence it heads: "wednesday: one short".
     */
    const heads = (i: number): boolean => {
      const tok = this.toks[i]!
      let after = this.toks[i + 1]
      // "Logging this today, 12/3 long 7304": it opens its clause, right before the trade.
      const opensTrade = /[,;]/.test(tok.gap) && !!after && after.clause === tok.clause && this.hits.some((hit) => hit.type === 'dir' && !hit.weak && hit.start === after!.i)
      if (i > 0 && this.toks[i - 1]!.line === tok.line) return opensTrade || (tok.sentenceStart && !!after && after.sentence === tok.sentence && /[,:]/.test(after.gap))
      if (!after || after.line !== tok.line || /[,:;.–—-]/.test(after.gap) || ['was', 'recap', 'log', 'review'].includes(after.norm)) return true
      if (after.norm === 'i') after = this.toks[i + 2]
      return !!after && (after.kind === 'num' || S.tradeVerbs.has(after.norm) || EXECUTED.words.has(after.norm) || this.hits.some((hit) => ['dir', 'inst', 'instClass', 'session', 'akind', 'firm'].includes(hit.type) && hit.start === after.i))
    }
    const early = (i: number): boolean => this.toks[i]!.sentence === 0
    const isTrade = (tok: Tok): boolean => (tok.num?.kind === 'plain' && tok.num.value >= 1000) || this.hits.some((hit) => hit.type === 'dir' && !hit.weak && hit.start === tok.i)
    /** "12/3 was a mess but today was fine, long 7306", "last friday i wouldve held. long 7304": he speaks of that day, and the trade he then tells is today's. */
    const onlySpokenOf = (i: number): boolean => {
      const trade = this.toks.find((tok) => tok.i > i && isTrade(tok))
      if (!trade || trade.clause === this.toks[i]!.clause) return false
      const back = this.toks.some((tok) => ['today', 'todays', 'tonight'].includes(tok.norm) && tok.i > i && (tok.i < trade.i || tok.clause === trade.clause))
      const wished = this.clauseToks(i).some((tok) => ['cf', 'cfneg'].includes(this.mod(tok.i)) || ['wouldve', "would've", "i'd", 'couldve', "could've", 'shouldve', "should've"].includes(tok.norm) || (tok.norm === 'id' && this.next(tok.i)?.norm === 'have'))
      return back || wished
    }
    /** "Monday to friday", "from monday to now": a stretch of days. */
    const stretch = (i: number): boolean => ['to', 'thru', 'through', 'til', 'till', 'until'].includes(this.next(i)?.norm ?? '') || (['to', 'thru', 'through'].includes(this.prev(i)?.norm ?? '') && weekdayAt(i - 2) !== null)
    const usable = (i: number): boolean => this.real(i)
    const saysToday = this.toks.some((tok) => ['today', 'tonight'].includes(tok.norm))
    /** The latest date on or before today with this month and day. */
    const recent = (month: number, day: number, year: number): Date | null => {
      if (month < 1 || month > 12 || day < 1 || day > 31) return null
      let date = new Date(year || midnight.getFullYear(), month - 1, day)
      if (date.getMonth() !== month - 1) return null
      if (!year && date.getTime() > midnight.getTime()) date = new Date(midnight.getFullYear() - 1, month - 1, day)
      return date.getTime() > midnight.getTime() ? null : date
    }
    // "Oops, that was yesterday": said outright.
    if (this.otherDay !== null) {
      const word = this.toks[this.otherDay]!.norm.replace(/['’]?s$/, '')
      const weekday = DAYS.indexOf(word)
      const back = weekday < 0 ? 1 : (midnight.getDay() - weekday + 7) % 7 || 7
      const date = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - back)
      this.add('date', key(date), key(date), show(date), 'high', [this.span(this.otherDay)], weekday < 0 ? 'yesterday' : 'weekday')
      return
    }
    // "11/24", "tuesday 11/24", "nov 24"
    for (const tok of this.dates) {
      const i = tok.i
      const before = this.prev(i)
      const cued = !!before && (weekdayAt(before.i) !== null || DATE_SAID.prev.has(before.norm))
      const year = tok.num!.value ? (tok.num!.value < 100 ? 2000 + tok.num!.value : tok.num!.value) : 0
      if (year) this.placed.add(i)
      if (!usable(i) || !(cued || heads(i) || (year && early(i))) || onlySpokenOf(i)) continue
      const date = recent(tok.num!.a!, tok.num!.b!, year)
      // Typed without its year, a day long gone is no day of a trade he logs now ("the 3/4 of it").
      if (!date || (!year && midnight.getTime() - date.getTime() > (LX.DATE_SAID.days + 0.5) * 86_400_000)) continue
      this.placed.add(i)
      const weekday = before ? weekdayAt(before.i) : null
      const agrees = weekday === null || weekday === date.getDay()
      this.add('date', key(date), key(date), show(date), agrees ? 'high' : 'medium', [this.span(weekday !== null ? before!.i : i, i)], weekday !== null ? 'weekday+date' : 'date')
      return
    }
    for (let i = 0; i < this.toks.length; i++) {
      const tok = this.toks[i]!
      const month = tok.kind === 'word' ? MONTHS.indexOf(tok.norm.slice(0, 3)) : -1
      const day = this.toks[i + 1]
      if (month !== -1 && ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].includes(tok.norm) && day && day.kind === 'num' && (day.num!.kind === 'plain' || day.num!.kind === 'ordinal') && usable(i) && early(i)) {
        const date = recent(month + 1, day.num!.value, 0)
        if (!date) continue
        this.placed.add(day.i)
        this.add('date', key(date), key(date), show(date), 'high', [this.span(i, day.i)], 'month+day')
        return
      }
    }
    for (let i = 0; i < this.toks.length; i++) {
      const tok = this.toks[i]!
      if (!usable(i) || onlySpokenOf(i) || (weekdayAt(i) !== null && stretch(i))) continue
      // "nervous after yesterday", "better than yesterday": another day talked about, not the day of this entry.
      if ((tok.norm === 'yesterday' || tok.norm === 'yday') && !saysToday && !this.prevIn(i, new Set(['after', 'since', 'than', 'like', 'as', 'before', 'until', 'of']), 1)) {
        const date = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - 1)
        this.add('date', key(date), key(date), show(date), early(i) ? 'high' : 'medium', [this.span(i)], 'yesterday')
        return
      }
      const weekday = weekdayAt(i)
      if (weekday !== null && DAYS.includes(tok.norm) && !saysToday) {
        const before = this.prev(i)
        // "Monday me would have held", "tuesday's range", "felt like a thursday": a word of the week, not the day of the trade.
        const cued = !!before && DATE_SAID.weekdayPrev.has(before.norm)
        if (this.toks[i + 1]?.norm === 'me' || !(cued || heads(i))) continue
        const back = (midnight.getDay() - weekday + 7) % 7 || (before?.norm === 'last' ? 7 : 0)
        const date = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - back)
        this.add('date', key(date), key(date), show(date), early(i) || cued ? 'high' : 'medium', [this.span(i)], 'weekday')
        return
      }
    }
  }

  // ---- size, accounts, money

  resolveContracts(): void {
    // "two contracts on three evals", "three micros": a size typed as a word.
    this.toks.forEach((tok, i) => {
      const count = LX.NUMBER_WORDS[tok.norm]
      const unit = this.next(i)
      if (count === undefined || ['both', 'couple'].includes(tok.norm) || !unit || !S.contractNouns.has(unit.norm) || !this.real(i)) return
      if ((count > 1) !== /s$/.test(unit.norm) || this.contracts.some((size) => size.tok.i === i)) return
      this.contracts.push({ tok, count, end: unit.i })
    })
    if (this.contracts.length === 0) return
    // "3 micros then 6 after the add": the size changed while in it, so either is his to pick.
    const added = this.toks.some((tok, i) => S.sizeAdded.has(tok.norm) && this.real(i))
    if (added) {
      for (const size of [...this.contracts]) {
        const link = this.toks[size.end + 1]
        const other = this.toks[size.end + 2]
        if (!link || !other || !['then', 'to'].includes(link.norm) || other.clause !== size.tok.clause || other.kind !== 'num' || other.num!.kind !== 'plain' || other.num!.decimals !== 0 || other.num!.sign !== 0 || other.num!.value > 100 || this.placed.has(other.i)) continue
        this.placed.add(other.i)
        this.contracts.push({ tok: other, count: other.num!.value, end: other.i })
      }
    }
    const perOf = (end: number): 'trade' | 'account' | 'total' | null => {
      const a = this.toks[end + 1]?.norm
      const b = this.toks[end + 2]?.norm
      const two = `${a} ${b}`
      if (['a pull', 'per trade', 'each trade', 'a trade', 'per pull', 'every trade', 'each time', 'a pop', 'a clip'].includes(two)) return 'trade'
      if (['per account', 'each account', 'an account', 'on each', 'per acct'].includes(two) || a === 'each') return 'account'
      if (a === 'total' || two === 'in total' || a === 'combined') return 'total'
      return null
    }
    // Sizes tied to an account ("2 on the PA") are legs, read with the accounts.
    const free = this.contracts.filter((size) => !this.legSizes.has(size.tok.i))
    const values = [...new Set(free.map((size) => size.count))]
    if (values.length === 1) {
      const first = free[0]!
      const per = perOf(first.end)
      const extra = per ? (per === 'trade' ? 2 : per === 'account' && this.toks[first.end + 1]?.norm === 'each' ? 1 : 2) : 0
      const label = `${first.count} ${first.count === 1 ? 'contract' : 'contracts'}${per === 'trade' ? ' a trade' : per === 'account' ? ' per account' : per === 'total' ? ' in total' : ''}`
      this.add('contracts', `${first.count}${per ? `/${per}` : ''}`, { count: first.count, per }, label, this.tokConfidence(first.tok.i, first.count > 100 || added ? 'medium' : 'high'), free.map((size) => this.span(size.tok.i, size === first ? first.end + extra : size.end)), 'unit:contracts')
    } else if (values.length === 2 && !this.isRun && !this.maybeRun) {
      this.add('contracts', values.join('|'), { count: values[0], per: null }, values.map((value) => `${value} contracts`).join(' or '), 'medium', free.map((size) => this.span(size.tok.i, size.end)), 'two-sizes', values.map((value) => ({ key: `contracts:${value}`, value: { count: value, per: null }, label: `${value} contracts` })))
    }
  }
  legSizes = new Set<number>()
  /** Every place the text points at accounts, kept for the money said beside them. */
  refs: AccountRef[] = []

  resolveAccounts(): void {
    const active = this.ctx.accounts.filter((account) => !account.archived)
    const every = this.accountRefs()
    // "skipped PA2", "copier didn't fire on eval 3": accounts that did not take it are legs of their own.
    const left = this.resolveLegStatus(every, active)
    const leftIds = new Set(left.flatMap((ref) => ref.ids))
    const refs = every.filter((ref) => ref.real && !left.includes(ref))
    this.refs = refs
    const counts: Array<{ count: number; from: number; to: number }> = this.accountCounts.map((item) => ({ count: item.count, from: item.tok.i, to: item.end }))
    // "both PAs", "two accounts", "three evals"
    this.toks.forEach((tok, i) => {
      const count = LX.NUMBER_WORDS[tok.norm]
      const after = this.next(i)
      if (count === undefined || !after || !this.real(i)) return
      const noun = ['my', 'the', 'of'].includes(after.norm) ? this.next(i, 2) : after
      if (noun && (S.accountNouns.has(noun.norm) || this.hitAt(noun.i, 'akind') || this.hitAt(noun.i, 'firm'))) counts.push({ count, from: i, to: noun.i })
    })
    // "all my apex accounts", "every account", "all evals"
    const allSpans: Span[] = []
    this.toks.forEach((tok, i) => {
      if (!['all', 'every'].includes(tok.norm) || !this.real(i)) return
      for (let step = 1; step <= 3; step++) {
        const after = this.toks[i + step]
        if (!after || after.sentence !== tok.sentence) return
        if (S.accountNouns.has(after.norm) || this.hitAt(after.i, 'akind') || this.hitAt(after.i, 'firm')) {
          let end = after.i
          while (this.toks[end + 1] && this.toks[end + 1]!.clause === tok.clause && (S.accountNouns.has(this.toks[end + 1]!.norm) || !!this.hitAt(end + 1, 'akind') || this.accountSizes.some((item) => item.tok.i === end + 1))) end++
          allSpans.push(this.span(i, end))
          return
        }
        if (!['my', 'the', 'of', 'these', 'those', 'three', 'two', 'four', 'five'].includes(after.norm) && after.kind !== 'num') return
      }
    })
    if (refs.length + counts.length + allSpans.length === 0) return
    if (this.resolveLegs(refs, active)) return
    const spans: Span[] = [...allSpans, ...counts.map((item) => this.span(item.from, item.to)), ...refs.map((ref) => this.span(ref.start, ref.end))]
    const ids = new Set(refs.flatMap((ref) => ref.ids))
    const one = <T>(values: Array<T | null>): T | null => {
      const set = [...new Set(values.filter((value): value is T => value !== null))]
      return set.length === 1 ? set[0]! : null
    }
    const kindCount = new Set(refs.map((ref) => ref.kind).filter(Boolean)).size
    const kind = one(refs.map((ref) => ref.kind))
    const firm = one(refs.map((ref) => ref.firm))
    const size = one(refs.map((ref) => ref.size))
    let count = counts[0]?.count ?? null
    // "the eval", "my PA": one account.
    if (count === null && refs.length === 1 && refs[0]!.singular) count = 1
    // "eval 3 and eval 4", neither on his list by that number: two accounts all the same.
    const unnamed = refs.filter((ref) => ref.ids.length === 0)
    if (count === null && refs.length >= 2 && refs.every((ref) => ref.singular) && unnamed.length > 0 && new Set(refs.map((ref) => ref.kind)).size === 1) {
      count = refs.length
      ids.clear()
    }
    if (kindCount > 1 && ids.size === 0) {
      // Two kinds named without sizes ("evals and the PA"): only a count can be kept.
      if (count !== null) this.add('accounts', `count:${count}`, { count, kind: null, firm: null, size: null, ids: null } satisfies AccountsValue, `${count} accounts`, 'high', spans, 'count')
      // "started on the eval then went to the PA": one account of each kind, offered as a leg each.
      else if (refs.every((ref) => ref.kind !== null && !/s$/.test(this.toks[ref.end]!.norm)) && [...new Set(refs.map((ref) => ref.kind))].every((kind) => refs.some((ref) => ref.kind === kind && ref.singular))) {
        for (const ref of refs.filter((candidate, index) => candidate.singular && refs.findIndex((other) => other.singular && other.kind === candidate.kind) === index)) {
          const pool = active.filter((account) => account.kind === ref.kind && (ref.firm === null || (account.firm ?? '').toLowerCase() === ref.firm))
          const own = pool.length === 1 ? [pool[0]!.id] : null
          const refKey = own ? own.join(',') : [`kind=${ref.kind}`, ref.firm ? `firm=${ref.firm}` : null].filter(Boolean).join('&')
          const name = own ? pool[0]!.name : this.text.slice(this.toks[ref.start]!.from, this.toks[ref.end]!.to)
          this.add('leg', `${refKey}::`, { ids: own, kind: ref.kind, firm: ref.firm, count: 1, contracts: null, pnlCents: null }, `${name}: one account`, 'medium', [this.span(ref.start, ref.end)], 'one-of-each-kind')
        }
      }
      return
    }
    const filtered = kind !== null || firm !== null || size !== null
    const pool = active.filter((account) => (kind === null || account.kind === kind) && (firm === null || (account.firm ?? '').toLowerCase() === firm) && (size === null || account.size === size))
    let resolved: string[] | null = null
    if (ids.size > 0) resolved = [...ids]
    else if (filtered && pool.length > 0 && (count === null || count === pool.length)) resolved = pool.map((account) => account.id)
    else if (!filtered && count !== null && count === active.length) resolved = active.map((account) => account.id)
    // "on all 3 evals, the copier missed eval 3": the one that missed is not among those that took it.
    if (resolved && leftIds.size > 0) {
      resolved = resolved.filter((id) => !leftIds.has(id))
      if (resolved.length === 0) return
      count = resolved.length
    }
    // ... and when accounts said as a set ("all 3 evals") lose one told only by its kind ("eval 3", not on his
    // list by that number): one fewer took it, which one is not said.
    const fits = (ref: AccountRef, id: string): boolean => {
      const account = active.find((candidate) => candidate.id === id)
      return !!account && (ref.kind === null || account.kind === ref.kind) && (ref.firm === null || (account.firm ?? '').toLowerCase() === ref.firm) && (ref.size === null || account.size === ref.size)
    }
    const unpinned = resolved && ids.size === 0 ? left.filter((ref) => ref.ids.length === 0 && (ref.kind !== null || ref.firm !== null || ref.size !== null) && resolved!.some((id) => fits(ref, id))) : []
    if (resolved && unpinned.length > 0) {
      if (!unpinned.every((ref) => ref.singular)) return
      count = resolved.length - unpinned.length
      if (count <= 0) return
      resolved = null
      ids.clear()
    }
    const quantified = allSpans.length > 0 || count !== null || ids.size > 0
    const stated = refs.some((ref) => !!this.prevIn(ref.start, new Set(['all', 'on', 'the', 'my', 'both', 'these', 'those', 'across', 'in']), 2))
    const kindWord: Record<AccountKind, string> = { evaluation: 'eval', funded: 'funded', personal: 'personal', sim: 'sim' }
    const what = `${size ? `${size / 1000}k ` : ''}${kind ? `${kindWord[kind]} ` : ''}${firm ? `${firm.charAt(0).toUpperCase()}${firm.slice(1)} ` : ''}`
    const nameOf = (id: string): string => active.find((account) => account.id === id)?.name ?? id
    const label = resolved ? resolved.map(nameOf).join(', ') : count !== null ? `${count} ${what}account${count === 1 ? '' : 's'}` : `${allSpans.length > 0 ? 'all ' : ''}${what}accounts`.replace(/^./, (ch) => ch.toUpperCase())
    const valueKey = resolved ? `ids:${resolved.join(',')}` : `${count !== null ? `count:${count}` : 'count:?'}${kind ? `:${kind}` : ''}${firm ? `:${firm}` : ''}${size ? `:${size / 1000}k` : ''}`
    // A firm or a kind alone with several accounts to choose from, and no "all" or "both": offered, not filled.
    // "passed my apex eval": what became of the account, which does not say the trade was on it. Offered.
    const event = refs.length > 0 && refs.every((ref) => !!this.prevIn(ref.start, S.accountEventPrev, 3))
    // "on pa1 and e2" with no account he calls pa1: the accounts read are not all he named. Offered.
    const stray = this.toks.some((tok) => SHORTHAND.test(tok.norm) && this.real(tok.i) && !this.hitAt(tok.i, 'account') && !this.takenBack.has(tok.i))
    const confidence: Confidence = event || stray ? 'medium' : resolved !== null ? (quantified || resolved.length === 1 ? 'high' : 'medium') : count !== null || stated ? 'high' : 'medium'
    this.add('accounts', valueKey, { count: count ?? (resolved ? resolved.length : null), kind, firm, size, ids: resolved } satisfies AccountsValue, label, confidence, spans, resolved ? 'registry' : 'count')
  }

  /** Each place the text points at accounts: a name, a group, a firm, a kind, a size, or several of these together ("apex 50k", "apex PAs"). */
  /**
   * Accounts the words say did not take the trade (LEG_STATUS): each becomes a leg with its
   * status, never with money or a size. Returns the refs so used.
   */
  resolveLegStatus(refs: AccountRef[], active: Account[]): AccountRef[] {
    const used: AccountRef[] = []
    const asTyped = (i: number): boolean => this.real(i)
    const inRef = (i: number): boolean => refs.some((other) => i >= other.start && i <= other.end)
    // Only these, other accounts and "and" may stand between the words and the account they are about.
    const joins = S.legStatusBetween
    const near = (a: number, b: number): boolean => {
      for (let j = Math.min(a, b) + 1; j < Math.max(a, b); j++) if (!joins.has(this.toks[j]!.norm) && !inRef(j)) return false
      return true
    }
    for (const ref of refs) {
      const clause = this.toks[ref.start]!.clause
      // "PA1 got it", "e1 and e2 got it": an account that is the subject of its own verb is told about there.
      let end = ref.end
      for (let joined = this.next(end); joined && ['and', '&', 'n'].includes(joined.norm) && joined.clause === this.toks[end]!.clause; joined = this.next(end)) {
        const other = refs.find((candidate) => candidate.start === joined!.i + 1)
        if (!other) break
        end = other.end
      }
      const after = this.next(end)
      if (after && ['got', 'took', 'had', 'filled', 'did', 'was', 'made', 'hit'].includes(after.norm) && this.real(after.i)) continue
      const around = this.toks.filter((tok) => tok.clause === clause && (tok.i < ref.start || tok.i > ref.end) && near(tok.i, tok.i < ref.start ? ref.start : ref.end))
      let status: 'skipped' | 'copier-missed' | null = null
      let sure = false
      let cue: Tok[] = []
      const failed = around.find((tok) => S.copierFailed.has(tok.norm) && asTyped(tok.i))
      // "the copier, which usually works fine, missed eval 2": the copier earlier in the sentence is the subject
      // of a failure word that opens its own clause.
      const denied = around.find((tok) => S.copierActs.has(tok.norm) && this.mod(tok.i) === 'neg')
      const opens = (tok: Tok | undefined): boolean => !!tok && (tok.i === 0 || this.toks[tok.i - 1]!.clause !== tok.clause)
      // ... or of an act denied there ("copier, as usual, didnt fire on PA2").
      const verb = opens(failed) ? failed : denied && opens(this.toks[denied.i - 1]) && NEG_WORDS.has(this.toks[denied.i - 1]!.norm.replace(/^didnt$/, "didn't")) ? denied : undefined
      const copier = this.toks.find((tok) => tok.clause === clause && S.copier.has(tok.norm)) ?? (verb ? this.toks.find((tok) => tok.sentence === this.toks[ref.start]!.sentence && tok.i < verb.i && S.copier.has(tok.norm)) : undefined)
      const copyDenied = around.find((tok) => S.copyVerbs.has(tok.norm) && (this.mod(tok.i) === 'neg' || (this.prev(tok.i)?.norm === 'to' && S.copierFailed.has(this.prev(tok.i, 2)?.norm ?? '') && asTyped(tok.i - 2))))
      const skip = around.find((tok) => tok.i < ref.start && S.skipVerbs.has(tok.norm) && asTyped(tok.i))
      const leave = around.find((tok) => tok.i < ref.start && S.leaveVerbs.has(tok.norm) && asTyped(tok.i) && this.toks.some((other) => other.clause === clause && other.i > tok.i && other.i <= ref.end + 1 && S.leaveParticles.has(other.norm) && (other.i === tok.i + 1 || other.i === ref.end + 1)))
      const take = around.find((tok) => tok.i < ref.start && S.takeVerbs.has(tok.norm) && this.mod(tok.i) === 'neg' && !!this.prevIn(ref.start, new Set(['on']), 3))
      // The nearest of the words that apply tells it.
      const dist = (tok: Tok | undefined): number => (tok ? Math.min(Math.abs(tok.i - ref.start), Math.abs(tok.i - ref.end)) : Infinity)
      const viaCopier = copier && (failed || denied) ? (failed ?? denied)! : undefined
      const options: Array<{ tok: Tok | undefined; status: 'skipped' | 'copier-missed'; sure: boolean; cue: Tok[] }> = [
        { tok: copyDenied, status: 'copier-missed', sure: true, cue: copyDenied ? [copyDenied] : [] },
        { tok: viaCopier, status: 'copier-missed', sure: true, cue: viaCopier ? [copier!, viaCopier] : [] },
        { tok: skip, status: 'skipped', sure: !!skip && this.mod(skip.i) === 'fact', cue: skip ? [skip] : [] },
        { tok: leave, status: 'skipped', sure: false, cue: leave ? [leave] : [] },
        { tok: take, status: 'skipped', sure: false, cue: take ? [take] : [] }
      ]
      const best = options.filter((option) => option.tok).sort((a, b) => dist(a.tok) - dist(b.tok))[0]
      if (best) {
        status = best.status
        sure = best.sure
        cue = [...new Set(best.cue)]
      }
      if (!status) continue
      const pool = active.filter((account) => (ref.kind === null || account.kind === ref.kind) && (ref.firm === null || (account.firm ?? '').toLowerCase() === ref.firm) && (ref.size === null || account.size === ref.size))
      // A kind or a firm stands for every such account only said in the plural ("the evals"), or when he has just one.
      const plural = /s$/.test(this.toks[ref.end]!.norm)
      const ids = ref.ids.length > 0 ? [...new Set(ref.ids)] : (ref.kind !== null || ref.firm !== null || ref.size !== null) && (pool.length === 1 || (pool.length > 1 && plural && !ref.singular)) ? pool.map((account) => account.id) : null
      const refKey = ids ? ids.join(',') : [ref.kind ? `kind=${ref.kind}` : null, ref.firm ? `firm=${ref.firm}` : null, ref.size ? `size=${ref.size}` : null].filter(Boolean).join('&')
      const name = ids ? ids.map((id) => active.find((account) => account.id === id)?.name ?? id).join(', ') : this.text.slice(this.toks[ref.start]!.from, this.toks[ref.end]!.to)
      const confidence: Confidence = sure && ref.named && ids !== null ? 'high' : 'medium'
      const spans = [...cue.map((tok) => this.span(tok.i)), this.span(ref.start, ref.end)].sort((a, b) => a.from - b.from)
      used.push(ref)
      this.add('leg', `${status}:${refKey}`, { ids, kind: ref.kind, firm: ref.firm, count: ids ? ids.length : plural ? null : 1, contracts: null, pnlCents: null, status }, `${name}: ${status === 'skipped' ? 'skipped' : 'the copier missed it'}`, confidence, spans, 'leg-status')
    }
    return used
  }

  accountRefs(): AccountRef[] {
    const SINGULAR = new Set(['eval', 'evaluation', 'combine', 'challenge', 'pa', 'xfa'])
    const NEEDS_CONTEXT = new Set(['funded', 'personal', 'sim', 'demo', 'paper', 'practice', 'challenge', 'challenges', 'combine', 'combines', 'pa', 'alpha', 'lucid'])
    // "got my first payout from topstep": money taken out of an account is no trade on it.
    const paidOut = (hit: Hit): boolean => {
      for (let j = Math.max(0, hit.start - 5); j <= hit.end + 2 && j < this.toks.length; j++) {
        if (j >= hit.start && j <= hit.end) continue
        if (this.toks[j]!.clause === this.toks[hit.start]!.clause && ACCOUNT_PAYOUT_WORDS.some((phrase) => phrase.every((part, offset) => this.toks[j + offset]?.norm === part && this.toks[j + offset]!.sentence === this.toks[j]!.sentence))) return true
      }
      return false
    }
    const hits = this.hits
      .filter((hit) => ['account', 'group', 'firm', 'akind'].includes(hit.type) && !paidOut(hit))
      .filter((hit) => {
        const word = this.toks[hit.start]!.norm
        if (hit.start !== hit.end || !NEEDS_CONTEXT.has(word)) return true
        // "funded", "sim", "pa": accounts only where accounts are being talked about.
        const after = this.next(hit.end)
        const before = this.prev(hit.start)
        // "the 2 funded", "the 150k funded": a count or a size before it says accounts as well.
        const counted = !!before && before.kind === 'num' && (this.accountCounts.some((item) => item.tok.i === before.i) || this.accountSizes.some((item) => item.tok.i === before.i))
        return (!!after && (S.accountNouns.has(after.norm) || !!this.hitAt(after.i, 'akind'))) || (!!before && (!!this.hitAt(before.i, 'firm') || ['on', 'my', 'the', 'both', 'all', 'two', 'three', 'a', 'an'].includes(before.norm))) || counted || this.toks[hit.start]!.caps
      })
      .sort((a, b) => a.start - b.start)
    const refs: AccountRef[] = []
    for (const hit of hits) {
      const last = refs[refs.length - 1]
      const sizeBetween = !!last && hit.start === last.end + 2 && this.accountSizes.some((item) => item.tok.i === last.end + 1)
      // "pa1, e1": two accounts listed, not one told in two words.
      const listed = !!last && hit.start === last.end + 1 && /[,;:]/.test(this.toks[hit.start]!.gap)
      const ref = last && (hit.start <= last.end + 1 || sizeBetween) && !listed ? last : { start: hit.start, end: hit.end, ids: [], kind: null, firm: null, size: null, singular: false }
      if (ref !== last) refs.push(ref)
      ref.end = Math.max(ref.end, hit.end)
      if (this.real(hit.start)) ref.real = true
      if (hit.type === 'account') {
        ref.ids.push(hit.id)
        ref.named = true
      }
      if (hit.type === 'group') ref.ids.push(...(this.ctx.groups.find((group) => group.id === hit.id)?.accountIds ?? []).filter((id) => this.ctx.accounts.some((account) => account.id === id && !account.archived)))
      if (hit.type === 'firm') ref.firm = hit.id
      if (hit.type === 'akind') {
        ref.kind = hit.id as AccountKind
        const word = this.toks[hit.start]!.norm
        const before = this.prev(ref.start)
        const after = this.next(hit.end)
        ref.singular = SINGULAR.has(word) && !!before && ['the', 'my', 'an', 'a', 'one', 'this', 'that'].includes(before.norm) && !(after && after.norm === 'accounts')
      }
    }
    // A group said with a firm or a kind of its own ("the apex evals" where a group is called "Evals"):
    // only the group's accounts of that firm and kind. A firm or kind word that is part of the group's
    // own name ("the evals" for that group) narrows nothing; accounts he named outright never are.
    for (const ref of refs) {
      if (ref.named || ref.ids.length === 0) continue
      const inRef = hits.filter((hit) => hit.start >= ref.start && hit.end <= ref.end)
      const groupTokens = new Set(inRef.filter((hit) => hit.type === 'group').flatMap((hit) => Array.from({ length: hit.end - hit.start + 1 }, (_, k) => hit.start + k)))
      if (groupTokens.size === 0) continue
      const own = (hit: { start: number; end: number }): boolean => !Array.from({ length: hit.end - hit.start + 1 }, (_, k) => hit.start + k).some((i) => groupTokens.has(i))
      const firm = inRef.find((hit) => hit.type === 'firm' && own(hit))?.id ?? null
      const kind = (inRef.find((hit) => hit.type === 'akind' && own(hit))?.id ?? null) as AccountKind | null
      if (firm === null && kind === null) continue
      ref.ids = ref.ids.filter((id) => {
        const account = this.ctx.accounts.find((item) => item.id === id)
        return !!account && (firm === null || (account.firm ?? '').toLowerCase() === firm) && (kind === null || account.kind === kind)
      })
    }
    // "eval 1", "pa 2": the account of that kind with that number closing its name ("Apex 50k 1"), when there is exactly one.
    for (const ref of refs) {
      const number = this.toks[ref.end + 1]
      if (ref.ids.length > 0 || ref.kind === null || !number || number.clause !== this.toks[ref.end]!.clause || number.kind !== 'num' || this.placed.has(number.i)) continue
      const num = number.num!
      const follows = this.next(number.i)
      if (num.kind !== 'plain' || num.decimals !== 0 || num.sign !== 0 || num.value < 1 || num.value > 20 || (follows && follows.kind === 'word' && follows.gap.trim() === '' && !['and', 'or', 'so', 'but', 'then', 'today', 'too', 'only', 'for', 'on', 'at', 'with', "didn't", 'never', 'did', 'was', 'got', 'missed', 'skipped', 'copied', 'is', "wasn't", 'again', 'either', 'too', 'also'].includes(follows.norm))) continue
      const named = this.ctx.accounts.filter((account) => !account.archived && account.kind === ref.kind && (ref.firm === null || (account.firm ?? '').toLowerCase() === ref.firm) && words(account.name).slice(-1)[0] === String(num.value))
      ref.end = number.i
      ref.singular = true
      this.placed.add(number.i)
      if (named.length === 1) {
        ref.ids.push(named[0]!.id)
        ref.named = true
      }
    }
    // A size on its own ("on the 150k") points at accounts when it is said like one.
    for (const item of this.accountSizes) {
      if (refs.some((ref) => item.tok.i >= ref.start - 1 && item.tok.i <= ref.end + 1)) continue
      if (this.prevIn(item.tok.i, new Set(['on', 'my', 'the', 'both']), 2)) refs.push({ start: item.tok.i, end: item.tok.i, ids: [], kind: null, firm: null, size: item.size, singular: !!this.prevIn(item.tok.i, new Set(['the', 'my']), 1), real: this.real(item.tok.i) })
    }
    refs.sort((a, b) => a.start - b.start)
    for (const ref of refs) {
      const noun = this.next(ref.end)
      const before = this.prev(ref.start)
      if (noun && ['account', 'acct', 'acc'].includes(noun.norm) && before && ['the', 'my', 'an', 'a', 'one', 'this', 'that'].includes(before.norm)) {
        ref.singular = true
        ref.end = noun.i
      }
    }
    for (const ref of refs) {
      const sizeAfter = this.accountSizes.find((item) => item.tok.i === ref.end + 1 || item.tok.i === ref.start - 1 || (item.tok.i > ref.start && item.tok.i < ref.end))
      if (sizeAfter) {
        ref.size = sizeAfter.size
        ref.start = Math.min(ref.start, sizeAfter.tok.i)
        ref.end = Math.max(ref.end, sizeAfter.tok.i)
        // "the 50k eval", "my 150k funded": one account, told by its size, unless the words are plural.
        const lead = this.prev(ref.start)
        const plural = /s$/.test(this.toks[ref.end]!.norm) || /s$/.test(this.next(ref.end)?.norm ?? '')
        // ... and "50k eval" said on its own, at the start of what it says.
        const alone = !lead || lead.clause !== this.toks[ref.start]!.clause
        if (sizeAfter.tok.i === ref.start && ref.ids.length === 0 && ((lead && ['the', 'my', 'this', 'that'].includes(lead.norm)) || alone) && !plural && ref.kind !== null) ref.singular = true
      }
    }
    return refs
  }

  /**
   * Sizes and results tied to different accounts: "3 mes on both PAs and 2 on apex 50k", "+450 on
   * apex and -200 on topstep". True when the legs carry the accounts (two or more of them).
   */
  resolveLegs(refs: AccountRef[], active: Account[]): boolean {
    interface Leg {
      ref: AccountRef
      number: Tok
      size: { tok: Tok; count: number; end: number } | null
      bare: boolean
      money: MoneyFact | null
      count: number | null
    }
    const legs: Leg[] = []
    for (const ref of refs) {
      // "<number> [contracts] on [both|the|my|each] <ref>"
      let j = ref.start - 1
      // "both PAs", "the two evals": how many, for accounts his list does not pin down.
      let said: number | null = ref.singular ? 1 : null
      while (j >= 0 && this.toks[j]!.clause === this.toks[ref.start]!.clause && ['both', 'the', 'my', 'each', 'all', 'of', 'two', 'three'].includes(this.toks[j]!.norm)) {
        said = LX.NUMBER_WORDS[this.toks[j]!.norm] ?? said
        j--
      }
      const on = this.toks[j]
      if (!on || on.norm !== 'on' || on.clause !== this.toks[ref.start]!.clause) continue
      let k = j - 1
      while (k >= 0 && this.toks[k]!.clause === on.clause && (S.contractNouns.has(this.toks[k]!.norm) || !!this.hitAt(k, 'inst'))) k--
      const number = this.toks[k]
      if (!number || number.kind !== 'num' || number.clause !== on.clause) continue
      const known = this.contracts.find((item) => item.tok.i === number.i) ?? null
      const bare = !known && number.num!.kind === 'plain' && number.num!.decimals === 0 && number.num!.sign === 0 && number.num!.value <= 200 && !this.placed.has(number.i)
      const size = known ?? (bare ? { tok: number, count: number.num!.value, end: number.i } : null)
      let money = this.moneyValues.find((item) => item.tok.i === number.i) ?? null
      // "bagged 620 on the PAs and 310 on the eval": a bare amount told the same way as the one before it is money too.
      const before = legs[legs.length - 1]
      if (!money && !known && before && before.money && !before.size && number.num!.kind === 'plain' && number.num!.sign === 0 && !this.placed.has(number.i) && this.prev(number.i)?.norm === 'and' && this.prev(number.i, 2)?.i === before.ref.end && number.sentence === before.number.sentence) {
        money = { tok: number, cents: Math.round(number.num!.value * 100) * (before.money.cents < 0 ? -1 : 1), signed: before.money.signed, strength: before.money.strength, per: null, cue: before.money.cue }
        this.moneyValues.push(money)
      }
      if ((size && !(bare && before?.money && !before.size)) || money) legs.push({ ref, number, size: money && !known ? null : size, bare, money, count: said })
    }
    if (legs.length < 2) {
      // One group of accounts: a bare number tied to it is simply the size ("2 on both PAs").
      for (const leg of legs) {
        if (leg.size && leg.bare) {
          this.contracts.push(leg.size)
          this.placed.add(leg.number.i)
        }
      }
      return false
    }
    for (const leg of legs) {
      const ref = leg.ref
      const pool = active.filter((account) => (ref.kind === null || account.kind === ref.kind) && (ref.firm === null || (account.firm ?? '').toLowerCase() === ref.firm) && (ref.size === null || account.size === ref.size))
      // "the PA" with two PAs on his list is one of them, not both: a count with its kind.
      const ids = ref.ids.length > 0 ? ref.ids : pool.length > 0 && !(ref.singular && pool.length > 1) ? pool.map((account) => account.id) : null
      const refKey = ids ? ids.join(',') : [ref.kind ? `kind=${ref.kind}` : null, ref.firm ? `firm=${ref.firm}` : null, ref.size ? `size=${ref.size}` : null].filter(Boolean).join('&')
      const name = ids ? ids.map((id) => active.find((account) => account.id === id)?.name ?? id).join(', ') : this.text.slice(this.toks[ref.start]!.from, this.toks[ref.end]!.to)
      const parts = [leg.size ? `${leg.size.count} contract${leg.size.count === 1 ? '' : 's'}` : null, leg.money ? money(leg.money.cents) : null].filter(Boolean).join(', ')
      this.placed.add(leg.number.i)
      if (leg.size) this.legSizes.add(leg.number.i)
      if (leg.money) this.legMoney.add(leg.number.i)
      this.add('leg', `${refKey}:${leg.size ? leg.size.count : ''}:${leg.money ? leg.money.cents : ''}`, { ids, kind: ref.kind, firm: ref.firm, count: ids ? ids.length : leg.count, contracts: leg.size ? leg.size.count : null, pnlCents: leg.money ? leg.money.cents : null }, `${name}: ${parts}`, 'high', [this.span(leg.number.i, ref.end)], 'per-account')
    }
    return true
  }
  legMoney = new Set<number>()

  resolveMoney(): void {
    // "up 2100 on the week": the running total of a longer stretch is not this entry's result.
    const period = (item: MoneyFact): boolean => {
      const unit = this.next(item.tok.i)
      // "week total is +2400", "on the month im up 3k": the stretch named before the amount.
      for (let step = 1; step <= 5; step++) {
        const tok = this.prev(item.tok.i, step)
        if (!tok || tok.kind === 'num' || S.moneyDayWords.has(tok.norm)) break
        // "first win this week made 300": the week only says which win; the amount is its result.
        if (S.moneyPeriodPrev.has(tok.norm) && this.prev(tok.i)?.norm === 'this' && S.moneyPeriodOwner.has(this.prev(tok.i, 2)?.norm ?? '')) break
        if (S.moneyPeriodPrev.has(tok.norm)) return true
      }
      return wordsFollow(this.toks, unit && ['pnl', 'p&l', 'profit', 'dollars', 'bucks'].includes(unit.norm) ? unit.i : item.tok.i, MONEY_PERIOD_NEXT) > 0
    }
    // "2 quick losses -$120 each": each of the trades just counted, which is neither the entry's result nor an account's.
    const eachTrade = (item: MoneyFact): boolean =>
      this.next(item.tok.i)?.norm === 'each' && [...this.winCounts, ...this.lossCounts, ...this.beCounts, ...this.tradeCounts].some((count) => count.to < item.tok.i && item.tok.i - count.to <= 3 && this.toks[count.to]!.sentence === item.tok.sentence)
    // "the 150k is up 2k after this", "the eval is up 3k now": where an account stands, not what this trade made.
    const standing = (item: MoneyFact): boolean => {
      if (SELF_STANDING_PREV.some((phrase) => phrase.every((part, offset) => this.toks[item.tok.i - phrase.length + offset]?.norm === part && this.toks[item.tok.i - phrase.length + offset]!.sentence === item.tok.sentence))) return true
      const cue = item.cue && item.cue.i < item.tok.i ? item.cue : null
      if (!cue) return false
      let at = cue.i - 1
      while (this.toks[at] && this.toks[at]!.clause === item.tok.clause && S.standingVerbs.has(this.toks[at]!.norm)) at--
      if (at === cue.i - 1) return false
      return this.refs.some((ref) => ref.end === at || (ref.end === at - 1 && ['account', 'acct', 'acc'].includes(this.toks[at]!.norm)))
    }
    const values = this.moneyValues.filter((item) => !this.legMoney.has(item.tok.i) && !period(item) && !eachTrade(item) && !standing(item))
    if (values.length === 0) return
    const NET = new Set(['net', 'netted', 'total', 'overall', 'ended', 'finished', 'closed'])
    const perOf = (i: number): 'account' | 'total' | null => {
      const clause = this.clauseToks(i).filter((tok) => tok.i > i)
      const text = clause.map((tok) => tok.norm).join(' ')
      if (/^(?:pnl |profit |dollars |bucks )?(?:each|per account|per acct|an account|a piece|apiece|on each)\b/.test(text)) return 'account'
      if (/\b(?:across|total|combined|altogether|all together|between)\b/.test(text) || this.prevIn(i, new Set(['total', 'combined', 'net', 'netted']), 3)) return 'total'
      return null
    }
    // The day's result: said with "net / ended / finished / total", or followed by "on the day".
    const netOf = (item: MoneyFact): boolean => {
      if (item.cue && NET.has(item.cue.norm)) return true
      if (this.prevIn(item.tok.i, NET, 3)) return true
      const after = this.clauseToks(item.tok.i).filter((tok) => tok.i > item.tok.i).slice(0, 4).map((tok) => tok.norm).join(' ')
      return /^(?:pnl |profit |dollars |bucks )?(?:on the day|for the day|total|net|overall|all in|today|in total|across|on the session)\b/.test(after)
    }
    const scored = values.map((item) => ({ ...item, net: netOf(item), per: perOf(item.tok.i) }))
    const distinct = [...new Set(scored.map((item) => item.cents))]
    const describe = (cents: number, per: 'account' | 'total' | null): string => `${money(cents)}${per === 'account' ? ' per account' : per === 'total' ? ' in total' : ''}`
    const spanOf = (item: (typeof scored)[number]): Span => {
      let from = item.tok.i
      let to = item.tok.i
      if (item.cue && Math.abs(item.cue.i - item.tok.i) <= 3) {
        from = Math.min(from, item.cue.i)
        to = Math.max(to, item.cue.i)
      }
      const after = this.toks[to + 1]
      if (after && after.clause === item.tok.clause && ['pnl', 'p&l', 'profit', 'dollars', 'bucks'].includes(after.norm)) to++
      const then = this.toks[to + 1]
      if (then && then.clause === item.tok.clause && ['each', 'total', 'combined'].includes(then.norm)) to++
      return this.span(from, to)
    }
    const added = scored.filter((item) => !!this.prevIn(item.tok.i, new Set(['another', 'more', 'additional', 'extra']), 2) || ['more'].includes(this.toks[item.tok.i + 1]?.norm ?? ''))
    if (scored.length === 2 && added.length === 1 && scored.every((item) => item.signed)) {
      const sum = scored[0]!.cents + scored[1]!.cents
      this.add('pnl', String(sum), { cents: sum, per: null }, `${money(sum)} (${scored.map((item) => money(item.cents)).join(' and ')})`, 'medium', scored.map(spanOf), 'sum')
      return
    }
    // An amount said beside the accounts it was made on ("+125 on the PA") is money, cue word or not.
    const tied = (item: MoneyFact): boolean => this.refs.some((ref) => this.toks[ref.start]!.sentence === item.tok.sentence) || this.accountCounts.some((count) => count.tok.sentence === item.tok.sentence)
    const accounts = ([...this.out.values()].find((suggestion) => suggestion.field === 'accounts')?.value as AccountsValue | undefined)?.count ?? null
    if (distinct.length === 2 && scored.length === 2 && scored.every((item) => item.signed) && accounts !== null && accounts >= 2) {
      // "-150 each = -600" on four accounts: one result said both ways. Kept as the total, to the cent.
      const each = scored.find((item) => item.per === 'account')
      const total = scored.find((item) => item !== each)
      if (each && total && total.per !== 'account' && each.cents * accounts === total.cents) {
        const sure = scored.every((item) => this.mod(item.tok.i) === 'fact' && !item.tok.fuzzy)
        this.add('pnl', `${total.cents}/total`, { cents: total.cents, per: 'total' }, describe(total.cents, 'total'), sure ? 'high' : 'medium', scored.map(spanOf), 'each×accounts')
        return
      }
    }
    let chosen = distinct.length === 1 ? scored[0]! : null
    if (!chosen && scored.length >= 3 && distinct.length === scored.length && scored.every((item) => item.signed)) {
      // "ended +880 ... gave back 300 ... so net 580": the net that the amounts before it add up to.
      const sums = scored.filter((item) => item.net && scored.filter((other) => other !== item).reduce((sum, other) => sum + other.cents, 0) === item.cents)
      if (sums.length === 1) chosen = sums[0]!
    }
    if (!chosen) {
      const net = scored.filter((item) => item.net)
      if (net.length === 1) chosen = net[0]!
    }
    if (chosen) {
      const same = scored.filter((item) => item.cents === chosen!.cents)
      const ownTrade = wordsFollow(this.toks, chosen.tok.i, MONEY_TRADE_NEXT) > 0
      const confidence: Confidence = chosen.signed && (chosen.strength >= 2 || chosen.net || chosen.per !== null || tied(chosen) || ownTrade) && same.every((item) => this.mod(item.tok.i) === 'fact' && !item.tok.fuzzy) ? 'high' : 'medium'
      this.add('pnl', `${chosen.cents}${chosen.per ? `/${chosen.per}` : ''}`, { cents: chosen.cents, per: chosen.per }, describe(chosen.cents, chosen.per), confidence, same.map(spanOf), chosen.signed ? 'cue:money' : 'sign-assumed')
    } else if (distinct.length === 2) {
      this.add('pnl', distinct.join('|'), { cents: distinct[0], per: null }, distinct.map((cents) => money(cents)).join(' or '), 'medium', scored.map(spanOf), 'two-amounts', distinct.map((cents) => ({ key: `pnl:${cents}`, value: { cents, per: null }, label: money(cents) })))
    }
  }

  // ---- how it went

  /** The words with a win or a loss in them that tell none of this trade's (reading/noResult.ts): "after a loss", "lost the plot". */
  private readonly noResult = new Set<number>()
  private findNoResult(): void {
    for (let i = 0; i < this.toks.length; ) {
      const sentence = this.sentenceToks(i)
      for (const at of noResultAt(sentence.map((tok) => tok.norm.replace(/ /g, '_')))) this.noResult.add(i + at)
      i += sentence.length
    }
  }

  evidence(): Evidence[] {
    this.findNoResult()
    const list: Evidence[] = []
    const usedR = new Set<number>()
    for (const hit of this.hits.filter((candidate) => candidate.type === 'outcome')) {
      const mod = this.modHit(hit)
      if (mod !== 'fact' && mod !== 'hedge') continue
      if (this.noResult.has(hit.start)) continue
      const first = this.toks[hit.start]!
      const before = this.prev(hit.start)
      const after = this.next(hit.end)
      // "froze on the 6903 long after the last loss": with no trade of his told, that loss is another trade's.
      if (this.onlyPassed && this.otherTrades(hit.start, hit.end)) continue
      // "loss limit", "red on the day" are not a trade's result; "loss on the second one" is.
      if (after && S.notOutcomeNext.has(after.norm) && hit.start === hit.end && !(after.norm === 'on' && wordsFollow(this.toks, after.i, RESULT_ON_NEXT))) continue
      // "stop at be" on a trade still open says where the stop sits; "which is a win" is a way of speaking.
      if (hit.id === 'breakeven' && this.stopSitsThere(hit)) continue
      if (hit.start === hit.end && this.figurative(hit.start)) continue
      if (before && hit.start === hit.end && ['loss', 'win', 'green', 'red'].includes(first.norm) && ['daily', 'max', 'weekly', 'trailing'].includes(before.norm)) continue
      // "stop loss at 7311", "my stop loss needs to be 6 pts": where the stop sits.
      if (before && hit.start === hit.end && first.norm === 'loss' && before.norm === 'stop' && after?.norm !== 'hit') continue
      // "lost 300" / "lost 2 trades" are read as numbers; "worked on my patience" is not a result.
      if (['worked', 'paid'].includes(first.norm) && after && ['on', 'for'].includes(after.norm) && this.next(hit.end, 2)?.kind !== 'num') continue
      if (['lost', 'won', 'loss', 'win'].includes(first.norm) && hit.start === hit.end && after && after.kind === 'num') continue
      if (['green', 'red'].includes(first.norm) && hit.start === hit.end && !(before && ['closed', 'finished', 'ended', 'was', 'went', 'stayed', 'day'].includes(before.norm))) continue
      if (['green', 'red'].includes(this.toks[hit.end]!.norm) && this.notItsColour(hit)) continue
      // "Stopped for the day": the trader did.
      if (first.norm === 'stopped' && this.toks[hit.end]!.norm === 'for' && DONE_FOR.test(this.wordsAfter(hit.end, 3))) continue
      if (['paid', 'printed', 'banked', 'worked', 'win', 'loss', 'lost', 'won'].includes(first.norm) && hit.start === hit.end && this.clauseToks(hit.start).some((tok) => (S.marketSubjects.has(tok.norm) || S.structure.has(tok.norm) || !!this.hitAt(tok.i, 'conf')) && tok.i < hit.start && hit.start - tok.i <= 2)) continue
      // "target 6102, hit it": "it" is the target only when the last price word before it is one.
      if (hit.id === 'win' && this.toks.slice(hit.start, hit.end + 1).map((tok) => tok.norm).join(' ') === 'hit it') {
        const word = this.toks.slice(0, hit.start).reverse().find((tok) => tok.sentence === first.sentence && (S.stopCues.has(tok.norm) || S.targetCues.has(tok.norm)))
        if (!word || !S.targetCues.has(word.norm)) continue
      }
      const r = this.rValues.find((value) => value.tok.clause === first.clause && !usedR.has(value.tok.i))
      if (r) usedR.add(r.tok.i)
      const toks = []
      for (let i = hit.start; i <= hit.end; i++) toks.push(i)
      list.push({ outcome: hit.id as Evidence['outcome'], toks, r: r ? r.value : null })
    }
    const looseR = this.rValues.filter((r) => !usedR.has(r.tok.i) && r.signed)
    for (const r of looseR) {
      // "first one -1r, then the second one ran +3r. net +2r": the net that the others add up to is no trade of its own.
      const others = this.rValues.filter((other) => other !== r && other.signed)
      const netWord = [this.prev(r.tok.i), this.prev(r.tok.i, 2), this.next(r.tok.i)].some((tok) => !!tok && R_NET.has(tok.norm))
      if (netWord && others.length >= 2 && Math.abs(others.reduce((sum, other) => sum + other.value, 0) - r.value) < 0.001) continue
      list.push({ outcome: r.value > 0 ? 'win' : r.value < 0 ? 'loss' : 'breakeven', toks: [r.tok.i], r: r.value })
    }
    // "trailed my stop to be ... and it tagged me out": a stop-out after the stop went to entry is breakeven,
    // unless a loss is told in figures.
    const movedAt = this.stopMovedToEntry()
    if (movedAt !== null && !this.rValues.some((r) => r.value < 0) && !this.moneyValues.some((item) => item.cents < 0)) {
      for (const item of list) if (item.outcome === 'loss' && item.toks[0]! > movedAt && item.r === null) item.outcome = 'breakeven'
    }
    // "stopped out at be" in one clause is one trade: breakeven wins over the stop.
    const AGAIN = new Set(['second', 'another', 'again', 'then', 're-entered', 'reentered', 'next', 'also', 'twice', 'both', 'first', 'third', '2nd', '3rd', 'other', 'last', 're', 'revenge', 'flipped'])
    const merged: Evidence[] = []
    // "took an L on the first one, first one stopped for -1r": a result told again of the trade named by the same place.
    const ORDINAL = new Set(['first', 'second', 'third', 'fourth', 'last', '1st', '2nd', '3rd', '4th'])
    const ordinals = new Map<number, string[]>()
    for (const tok of this.toks) if (ORDINAL.has(tok.norm)) ordinals.set(tok.clause, [...(ordinals.get(tok.clause) ?? []), tok.norm])
    const places = new Map<Evidence, string | null>()
    const placeOf = (item: Evidence): string | null => {
      if (places.has(item)) return places.get(item)!
      const words = ordinals.get(this.toks[item.toks[0]!]!.clause) ?? []
      const place = words.length !== 1 ? null : ({ '1st': 'first', '2nd': 'second', '3rd': 'third', '4th': 'fourth' } as Record<string, string>)[words[0]!] ?? words[0]!
      places.set(item, place)
      return place
    }
    for (const item of list.sort((a, b) => a.toks[0]! - b.toks[0]!)) {
      const place = placeOf(item)
      const same = place ? merged.find((other) => placeOf(other) === place && other.outcome === item.outcome && (other.r === null || item.r === null)) : undefined
      if (same) {
        same.toks.push(...item.toks)
        same.r ??= item.r
        continue
      }
      const last = merged[merged.length - 1]
      const a = last ? this.toks[last.toks[last.toks.length - 1]!]! : null
      const b = this.toks[item.toks[0]!]!
      const sameClause = !!a && a.clause === b.clause
      // The same result said twice in a sentence ("stopped out -1r, lost 300") is one trade, unless the words say "again".
      const sameSentence = !!a && !this.toks.slice(a.i + 1, b.i + 3).some((tok) => AGAIN.has(tok.norm)) && !(last!.r !== null && item.r !== null)
      if (last && ((sameClause && (last.outcome === 'breakeven' || item.outcome === 'breakeven')) || ((sameClause || sameSentence) && last.outcome === item.outcome))) {
        if (item.outcome === 'breakeven') last.outcome = 'breakeven'
        last.toks.push(...item.toks)
        last.r ??= item.r
      } else merged.push(item)
    }
    return merged
  }

  /** Where "moved / trailed my stop to be" is said as done (STOP_TO_BE after a stop word and a move verb), or null. */
  stopMovedToEntry(): number | null {
    const phrases = LX.STOP_TO_BE.split('|').map((phrase) => phrase.split(' '))
    for (let i = 0; i < this.toks.length; i++) {
      if (!S.stopCues.has(this.toks[i]!.norm) || !this.real(i)) continue
      const verb = this.prevIn(i, S.stopMoveVerbs, 3) ?? this.nextIn(i, S.stopMoveVerbs, 1)
      if (!verb || this.mod(verb.i) !== 'fact') continue
      let at = i + 1
      if (this.toks[at] && S.stopMoveVerbs.has(this.toks[at]!.norm)) at++
      if (phrases.some((phrase) => phrase.every((part, offset) => this.toks[at + offset]?.norm === part && this.toks[at + offset]!.sentence === this.toks[i]!.sentence))) return i
    }
    return null
  }

  /** A breakeven phrase that only names a place ("at be"), straight after the stop: the stop was moved there. */
  stopSitsThere(hit: Hit): boolean {
    for (let i = hit.start; i <= hit.end; i++) if (!S.bePlace.has(this.toks[i]!.norm)) return false
    for (let step = 1; step <= 4; step++) {
      const tok = this.prev(hit.start, step)
      if (!tok) return false
      if (S.stopCues.has(tok.norm)) return true
      if (!S.stopAtBeBetween.has(tok.norm)) return false
    }
    return false
  }

  /** "which is a win", "call it a win": the word is praise or blame for something else, not this trade's result. */
  figurative(i: number): boolean {
    let at = i - 1
    if (this.toks[at] && ['a', 'an', 'the', 'my'].includes(this.toks[at]!.norm)) at--
    return FIGURATIVE_RESULT.some((phrase) => phrase.every((part, offset) => {
      const tok = this.toks[at - (phrase.length - 1) + offset]
      return !!tok && tok.sentence === this.toks[i]!.sentence && tok.norm === part
    }))
  }

  resolveRun(evidence: Evidence[]): void {
    const spans: Span[] = []
    let strong = false
    // "two trades", "three longs", "two nq shorts": a count of trades said in words.
    this.toks.forEach((tok, i) => {
      const count = LX.NUMBER_WORDS[tok.norm]
      if (count === undefined || count < 2 || tok.norm === 'couple' || tok.norm === 'both' || !this.real(i)) return
      const thing = this.countedAfter(i) ?? this.next(i)
      // Only words for trades taken: "two setups" may have been watched.
      if (!thing || !(['trades', 'scalps', 'entries'].includes(thing.norm) || S.directionPlurals.has(thing.norm))) return
      if (S.tradeLimitNext.has(this.next(thing.i)?.norm ?? '') || this.hitAt(i, 'runphrase')) return
      this.tradeCounts.push({ min: count, max: count, from: i, to: thing.i })
    })
    const explicit = this.tradeCounts.filter((count) => count.max >= 2)
    for (const count of explicit) spans.push(this.span(count.from, count.to))
    if (explicit.length > 0) strong = true
    const STRONG_PHRASES = /^(?:hit a few|lost a few|won a few|won some|lost some|few winners|few losers|couple winners|couple losers|all scalps|a pull|per trade|each trade|every trade|each time|per pull|mixed bag|few trades|bunch of trades|several trades|multiple trades|some scalps|few scalps|bunch of scalps|a few scalps|couple scalps|couple trades)$/
    const weak: Span[] = []
    for (const hit of this.hits.filter((candidate) => candidate.type === 'runphrase')) {
      if (!this.real(hit.start)) continue
      const phrase = this.toks.slice(hit.start, hit.end + 1).map((tok) => tok.norm).join(' ')
      if (STRONG_PHRASES.test(phrase)) {
        strong = true
        spans.push(this.hitSpan(hit))
      } else weak.push(this.hitSpan(hit))
    }
    // "first two were losers", "three winners": counts said in words.
    this.toks.forEach((tok, i) => {
      const count = LX.NUMBER_WORDS[tok.norm]
      // "both winners" speaks of a count already given: read with it below.
      if (count === undefined || tok.norm === 'couple' || tok.norm === 'both' || !this.real(i)) return
      const link = this.countedAfter(i) ?? this.next(i)
      const noun = link && ['were', 'was', 'are'].includes(link.norm) ? this.next(i, 2) : link
      // "one L one W": a single letter counts beside its partner, as "1 L 1 W" does.
      const partner = !!noun && noun.norm.length <= 2 && this.sentenceToks(i).some((other) => other.i !== noun.i && (S.winNouns.has(other.norm) || S.lossNouns.has(other.norm)) && other.norm.length <= 2 && S.winNouns.has(other.norm) !== S.winNouns.has(noun.norm))
      if (!noun || (noun.norm.length <= 2 && !partner) || noun.norm === 'stops' || (count > 1 && !/s$/.test(noun.norm))) return
      const list = S.winNouns.has(noun.norm) ? this.winCounts : S.lossNouns.has(noun.norm) ? this.lossCounts : S.beNouns.has(noun.norm) ? this.beCounts : null
      // "one winner" counts; "that one loss", "one win away from passing" do not.
      const loose = count === 1 && (!!this.prevIn(i, new Set(['that', 'the', 'this', 'my', 'another']), 1) || ['away', 'from', 'short'].includes(this.next(noun.i)?.norm ?? ''))
      if (list && !loose) list.push({ count, from: i, to: noun.i })
    })
    if (this.winCounts.length + this.lossCounts.length > 0) {
      strong = true
      for (const count of [...this.winCounts, ...this.lossCounts, ...this.beCounts]) spans.push(this.span(count.from, count.to))
    }
    // "scalps", "trades", "longs" in the plural after "took": several.
    this.toks.forEach((tok, i) => {
      if (!['scalps', 'trades'].includes(tok.norm) || !this.real(i)) return
      const before = this.prev(i)
      if (before && ['took', 'few', 'some', 'several', 'multiple', 'many', 'all', 'these', 'those', 'my'].includes(before.norm) && !explicit.some((count) => count.to === i) && !this.hitAt(i, 'runphrase')) {
        if (['took', 'few', 'some', 'several', 'multiple', 'many', 'all'].includes(before.norm)) {
          strong = true
          spans.push(this.span(before.i, i))
        }
      }
    })
    const twoOutcomes = evidence.length >= 2 && !this.partials()
    if (!strong && !twoOutcomes && !this.bothDirections && weak.length === 0) return
    if (!strong && weak.length > 0 && !twoOutcomes && !this.bothDirections) {
      // "re-entered", "second entry" alone: perhaps two trades.
      if (!weak.some((span) => /re.?entered|second|2nd|third|another/i.test(this.text.slice(span.from, span.to)))) return
    }
    this.isRun = strong
    this.maybeRun = true
    const all = [...spans, ...(strong ? [] : weak), ...(strong ? [] : this.bothDirections ?? []), ...(strong || !twoOutcomes ? [] : evidence.map((item) => this.span(Math.min(...item.toks), Math.max(...item.toks))))]
    this.add('kind', 'run', 'run', 'Several trades (a run)', strong ? 'high' : 'medium', all, strong ? 'several-trades' : 'looks-like-two')
    if (explicit.length === 1 || new Set(explicit.map((count) => `${count.min}-${count.max}`)).size === 1) {
      const count = explicit[0]
      if (count) this.add('tradeCount', `${count.min}-${count.max}`, { min: count.min, max: count.max }, count.min === count.max ? `${count.min} trades` : `${count.min}–${count.max} trades`, this.tokConfidence(count.from, 'high'), explicit.map((item) => this.span(item.from, item.to)), 'count')
    }
    // "3 trades, all losers": every one of a stated number.
    const exact = explicit.length === 1 && explicit[0]!.min === explicit[0]!.max ? explicit[0]! : null
    if (exact && this.winCounts.length + this.lossCounts.length === 0) {
      this.toks.forEach((tok, i) => {
        const after = this.toks[i + 1]
        // "all stopped", and "both stopped" of exactly two.
        if (!(tok.norm === 'all' || (tok.norm === 'both' && exact.min === 2)) || !after || after.sentence !== tok.sentence || !this.real(i)) return
        const field = ['losers', 'losses', 'red', 'stopped'].includes(after.norm) ? 'losers' : ['winners', 'wins', 'green'].includes(after.norm) ? 'winners' : null
        if (field) this.add(field, String(exact.min), exact.min, `${exact.min} ${field}`, 'high', [this.span(exact.from, exact.to), this.span(i, after.i)], 'all-of-count')
      })
    }
    // "went 2 for 3 ... then 2 winners": the winners of the whole run were said once; the rest tells them again.
    const forOf = this.winCounts.find((item) => item.of !== undefined)
    const total = (list: Array<{ count: number; from: number; to: number }>): number => (list === this.winCounts && forOf ? forOf.count : list.reduce((sum, item) => sum + item.count, 0))
    const retold = forOf ? this.winCounts.filter((item) => item !== forOf).reduce((sum, item) => sum + item.count, 0) : 0
    if (this.winCounts.length > 0) this.add('winners', String(total(this.winCounts)), total(this.winCounts), `${total(this.winCounts)} winner${total(this.winCounts) === 1 ? '' : 's'}`, forOf && retold > forOf.count ? 'medium' : 'high', this.winCounts.map((item) => this.span(item.from, item.to)), 'count')
    // ... and when a loss is told as well ("first long stopped"), the trades that were not winners are the losers: offered.
    if (forOf && forOf.of! > forOf.count && this.lossCounts.length + this.beCounts.length === 0 && !evidence.some((item) => item.outcome === 'breakeven')) {
      const rest = forOf.of! - forOf.count
      const lost = evidence.filter((item) => item.outcome === 'loss').map((item) => this.span(Math.min(...item.toks), Math.max(...item.toks)))
      const STOPPED_NEXT = new Set(['out', 'on', 'for', 'again', 'too', 'and', 'then', 'also', 'immediately', 'quick', 'quickly', 'fast', 'instantly'])
      for (const tok of this.toks) if (tok.norm === 'stopped' && this.real(tok.i) && !this.hitAt(tok.i, 'outcome') && (!this.next(tok.i) || STOPPED_NEXT.has(this.next(tok.i)!.norm))) lost.push(this.span(tok.i))
      if (lost.length > 0) this.add('losers', String(rest), rest, `${rest} loser${rest === 1 ? '' : 's'}`, 'medium', [this.span(forOf.from, forOf.to), ...lost], 'counted')
    }
    if (this.lossCounts.length > 0) this.add('losers', String(total(this.lossCounts)), total(this.lossCounts), `${total(this.lossCounts)} loser${total(this.lossCounts) === 1 ? '' : 's'}`, 'high', this.lossCounts.map((item) => this.span(item.from, item.to)), 'count')
    if (this.beCounts.length > 0) this.add('breakevens', String(total(this.beCounts)), total(this.beCounts), `${total(this.beCounts)} breakeven`, 'high', this.beCounts.map((item) => this.span(item.from, item.to)), 'count')
    // "3 trades, first two were losers, third one ran 2.5r": the trades left over, when each has its own R on the other side.
    if (exact && this.beCounts.length === 0 && (this.winCounts.length === 0) !== (this.lossCounts.length === 0)) {
      const gains = this.winCounts.length === 0
      const rest = exact.min - total(gains ? this.lossCounts : this.winCounts)
      const told = this.rValues.filter((r) => this.signedR(r).value > 0 === gains && this.next(r.tok.i)?.norm !== 'each' && !this.clauseToks(r.tok.i).some((tok) => R_NET.has(tok.norm)))
      if (rest >= 1 && told.length === rest) this.add(gains ? 'winners' : 'losers', String(rest), rest, `${rest} ${gains ? 'winner' : 'loser'}${rest === 1 ? '' : 's'}`, 'medium', told.map((r) => this.span(r.tok.i)), 'counted')
    }
    // Each trade's result told in turn ("first one stopped out for -1r second one +3r").
    const stated = explicit[0]
    // "first one 2r second one 1.5r": an R said of each trade by its place, signed or not.
    const ORDINALS = new Set(['first', 'second', 'third', 'fourth', 'last', 'next', 'other', '1st', '2nd', '3rd'])
    const placedR = this.rValues.every((r) => r.signed || !!this.prevIn(r.tok.i, ORDINALS, 3)) && this.rValues.some((r) => !r.signed)
    const signedR = placedR ? this.rValues.map((r) => ({ ...r, value: this.signedR(r).value })) : this.rValues.filter((r) => r.signed)
    if (exact && signedR.length === exact.min && this.winCounts.length + this.lossCounts.length === 0) {
      // "3 times ... +1r +1.5r -1r": one R for each trade said.
      const spans = (list: typeof signedR): Span[] => list.map((r) => this.span(r.tok.i))
      const wins = signedR.filter((r) => r.value > 0)
      const losses = signedR.filter((r) => r.value < 0)
      if (wins.length > 0) this.add('winners', String(wins.length), wins.length, `${wins.length} winner${wins.length === 1 ? '' : 's'}`, 'medium', spans(wins), 'counted')
      if (losses.length > 0) this.add('losers', String(losses.length), losses.length, `${losses.length} loser${losses.length === 1 ? '' : 's'}`, 'medium', spans(losses), 'counted')
      this.rPerTrade = true
    } else
    if (twoOutcomes && this.winCounts.length + this.lossCounts.length === 0 && (!stated || (stated.min === stated.max && stated.min === evidence.length))) {
      const of = (outcome: Evidence['outcome']): Evidence[] => evidence.filter((item) => item.outcome === outcome)
      const span = (items: Evidence[]): Span[] => items.map((item) => this.span(Math.min(...item.toks), Math.max(...item.toks)))
      if (!stated) this.add('tradeCount', `${evidence.length}-${evidence.length}`, { min: evidence.length, max: evidence.length }, `${evidence.length} trades`, 'medium', span(evidence), 'counted')
      if (of('win').length > 0) this.add('winners', String(of('win').length), of('win').length, `${of('win').length} winner${of('win').length === 1 ? '' : 's'}`, 'medium', span(of('win')), 'counted')
      if (of('loss').length > 0) this.add('losers', String(of('loss').length), of('loss').length, `${of('loss').length} loser${of('loss').length === 1 ? '' : 's'}`, 'medium', span(of('loss')), 'counted')
      if (of('breakeven').length > 0) this.add('breakevens', String(of('breakeven').length), of('breakeven').length, `${of('breakeven').length} breakeven`, 'medium', span(of('breakeven')), 'counted')
    }
  }

  rPerTrade = false

  /**
   * An R typed without its sign, read with it: "stopped me for the full 1r" is -1R, "caught 2r" +2R.
   * Words that only lead up to a number ("for", "got", "hit") say a gain when nothing says a loss;
   * `sure` is false when the words do not settle it.
   */
  signedR(r: { tok: Tok; value: number; signed: boolean }): { value: number; sure: boolean } {
    if (r.signed) return { value: r.value, sure: true }
    const i = r.tok.i
    const said = (outcome: string): boolean => this.clauseToks(i).some((tok) => this.hitAt(tok.i, 'outcome')?.id === outcome)
    // "es long 6119 → 6131 ... 3r": the prices tell which way it went.
    const win = !!this.prevIn(i, new Set(['made', 'caught', 'up', 'banked', 'worked', 'paid']), 3) || said('win') || this.pricesSay === 'win'
    const loss = !!this.prevIn(i, new Set(['lost', 'down', 'loss', 'minus']), 3) || said('loss') || (!win && !!this.prevIn(i, new Set(['full']), 3)) || this.pricesSay === 'loss'
    if (loss && !win) return { value: -r.value, sure: true }
    if (win && !loss) return { value: r.value, sure: true }
    return { value: r.value, sure: !loss && !!this.prevIn(i, new Set(['for', 'got', 'hit']), 3) }
  }

  /** A part taken off in profit, then what became of the rest (PARTIAL_REST): flat, or stopped out. Null when the words do not tell both. */
  partialThenRest(evidence: Evidence[]): { flat: boolean; spans: Span[] } | null {
    const profit = this.toks.find((tok, i) => S.partialProfit.has(tok.norm) && this.real(i))
    if (!profit) return null
    const rest = this.toks.find((tok, i) => i > profit.i && S.partialRest.has(tok.norm) && this.real(i))
    if (!rest) return null
    if (evidence.some((item) => item.outcome === 'win' && item.toks[0]! > rest.i)) return null
    const flatSaid = evidence.find((item) => item.outcome === 'breakeven' && item.toks[0]! > profit.i)
    const flatWord = this.toks.find((tok) => tok.clause === rest.clause && Math.abs(tok.i - rest.i) <= 3 && S.bePlace.has(tok.norm) && ['be', 'breakeven', 'b/e', 'entry'].includes(tok.norm) && this.real(tok.i))
    const lost = evidence.find((item) => item.outcome === 'loss' && item.toks[0]! > profit.i)
    if (flatSaid || flatWord) {
      const at = flatSaid ? this.span(Math.min(...flatSaid.toks), Math.max(...flatSaid.toks)) : this.span(flatWord!.i)
      return { flat: true, spans: [this.span(profit.i), this.span(rest.i), at].sort((a, b) => a.from - b.from).filter((span, index, all) => index === 0 || span.from >= all[index - 1]!.to) }
    }
    return lost ? { flat: false, spans: [] } : null
  }

  /** "tp1 hit, runner stopped at be": one trade taken off in parts. */
  partials(): boolean {
    if (this.toks.some((tok, i) => ['runner', 'runners', 'partial', 'partials', 'tp1', 'tp2', 'trimmed', 'scaled'].includes(tok.norm) && this.real(i))) return true
    // "took half at 1r then the rest got stopped at entry": one trade in two parts (PARTIAL_HALF).
    const half = this.toks.find((tok, i) => S.halfFirst.has(tok.norm) && this.real(i))
    return !!half && this.toks.some((tok, i) => i > half.i && S.halfRest.has(tok.norm) && this.real(i))
  }

  /**
   * "took half off at 1r and let the rest run to 3r": one trade, a win, and its R is the two halves
   * together (offered: the halves are his words, the sum is the reader's). "half off at 1r, rest at be" likewise.
   */
  resolveHalves(evidence: Evidence[]): boolean {
    if (this.isRun || evidence.some((item) => item.outcome === 'loss')) return false
    const rs = this.rValues
    const first = rs.find((r) => r.value > 0 && !!this.prevIn(r.tok.i, S.halfFirst, 5))
    if (!first || rs.length > 3) return false
    const second = rs.find((r) => r !== first && r.tok.i > first.tok.i && r.value > 0 && !!this.prevIn(r.tok.i, S.halfRest, 5)) ?? null
    const flat = evidence.find((item) => item.outcome === 'breakeven' && item.toks[0]! > first.tok.i) ?? null
    const blend = Math.round(((first.value + (second ? second.value : 0)) / 2) * 100) / 100
    // "took half at 1r then the rest got stopped at entry. so +.5r": the two together, said by him as well.
    const total = rs.find((r) => r !== first && r !== second && r.tok.i > first.tok.i && r.value > 0 && Math.abs(r.value - blend) < 0.005) ?? null
    if ((second === null) === (flat === null) || rs.length !== (second ? 2 : 1) + (total ? 1 : 0)) return false
    const spans = [this.span(first.tok.i), second ? this.span(second.tok.i) : this.span(Math.min(...flat!.toks), Math.max(...flat!.toks)), ...(total ? [this.span(total.tok.i)] : [])]
    this.add('outcome', 'win', 'win', 'Win (partials)', second && [first, second].every((r) => this.mod(r.tok.i) === 'fact') ? 'high' : 'medium', spans, 'partials')
    this.add('r', String(Math.round(blend * 100)), blend, `+${blend}R (half at ${first.value}R, half at ${second ? `${second.value}R` : 'breakeven'})`, 'medium', spans, 'partials:sum of the halves')
    return true
  }

  /**
   * "rr was 1 to 3 on this one and i actually got it": the plan, and that it came in. A win of that
   * many R, offered: neither is said outright. The ratio alone gives nothing.
   */
  resolvePlannedRR(evidence: Evidence[]): boolean {
    if (this.isRun || evidence.length > 0 || this.rValues.length > 0) return false
    for (let i = 0; i < this.toks.length; i++) {
      const length = i > 0 ? wordsFollow(this.toks, i - 1, PLANNED_RR_WORDS) : this.toks[0]!.norm === 'rr' ? 1 : 0
      if (length === 0 || this.mod(i) !== 'fact') continue
      // The ratio stands after the word ("rr was 1 to 3") or right before it ("1:3 rr").
      const ratioAt = (j: number): { multiple: number; from: number; to: number } | null => {
        const tok = this.toks[j]
        if (!tok || tok.kind !== 'num' || tok.sentence !== this.toks[i]!.sentence) return null
        const pair = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(tok.raw)
        const to = this.toks[j + 1]
        const other = this.toks[j + 2]
        const parts = pair ? [Number(pair[1]), Number(pair[2])] : tok.num!.kind === 'plain' && to && ['to', ':'].includes(to.norm) && other && other.kind === 'num' && other.num!.kind === 'plain' ? [tok.num!.value, other.num!.value] : null
        if (!parts || Math.min(...parts) !== 1 || Math.max(...parts) > 20) return null
        return { multiple: Math.max(...parts), from: j, to: pair ? j : j + 2 }
      }
      let ratio = ratioAt(i - 1) ?? (this.toks[i - 3] ? ratioAt(i - 3) : null)
      for (let j = i + length; !ratio && j <= i + length + 3 && this.toks[j]; j++) {
        ratio = ratioAt(j)
        if (!ratio && !PLANNED_RR_BETWEEN.has(this.toks[j]!.norm)) break
      }
      if (!ratio || ratio.multiple <= 1) continue
      for (let j = ratio.from; j <= ratio.to; j++) this.placed.add(j)
      for (let j = Math.max(i + length, ratio.to + 1); this.toks[j] && this.toks[j]!.sentence === this.toks[i]!.sentence; j++) {
        const got = wordsFollow(this.toks, j - 1, PLANNED_RR_GOT)
        if (got === 0 || this.mod(j) !== 'fact') continue
        const spans = [this.span(Math.min(i, ratio.from), Math.max(i + length - 1, ratio.to)), this.span(j, j + got - 1)]
        this.add('outcome', 'win', 'win', 'Win', 'medium', spans, 'rr:got-it')
        this.add('r', String(Math.round(ratio.multiple * 100)), ratio.multiple, `+${ratio.multiple}R`, 'medium', spans, 'rr:got-it')
        return true
      }
    }
    return false
  }

  /**
   * "risked 1% on the personal and made about 2.5%": a result said as a share of the account. With
   * the risk said the same way it is an R; either way it tells win or loss. Offered: what he means
   * by the percent is his.
   */
  resolvePercent(): void {
    if (this.isRun || [...this.out.values()].some((suggestion) => suggestion.field === 'r' || suggestion.field === 'outcome')) return
    const percents = this.toks.filter((tok) => tok.kind === 'num' && tok.num!.kind === 'percent' && this.real(tok.i))
    const risk = percents.find((tok) => !!this.prevIn(tok.i, S.riskCues, 2))
    const results = percents.filter((tok) => tok !== risk && (!!this.prevIn(tok.i, S.moneyUp, 3) || !!this.prevIn(tok.i, S.moneyDown, 3) || tok.num!.sign !== 0))
    if (results.length !== 1) return
    const result = results[0]!
    const sign = result.num!.sign !== 0 ? result.num!.sign : this.prevIn(result.i, S.moneyDown, 3) ? -1 : 1
    const cue = this.prevIn(result.i, sign < 0 ? S.moneyDown : S.moneyUp, 3)
    const spans = [...(risk ? [this.span(risk.i)] : []), this.span(cue ? cue.i : result.i, result.i)]
    const outcome = sign > 0 ? 'win' : 'loss'
    this.add('outcome', outcome, outcome, sign > 0 ? 'Win' : 'Loss', 'medium', spans, 'percent')
    if (!risk || risk.num!.value <= 0) return
    const r = Math.round((sign * result.num!.value / risk.num!.value) * 100) / 100
    this.add('r', String(Math.round(r * 100)), r, `${r > 0 ? '+' : ''}${r}R (${result.num!.value}% on ${risk.num!.value}% risked)`, 'medium', spans, 'percent:sum')
  }

  /** "Long 7303 out 7298 after the last loss": the word is another trade's, and his own numbers say the same of this one. */
  resultFromNumbers(): void {
    if (this.noResult.size === 0 || this.isRun || [...this.out.values()].some((one) => one.field === 'outcome')) return
    const sure = <T>(field: Field): T | null => {
      const all = [...this.out.values()].filter((one) => one.field === field && one.confidence === 'high')
      return all.length === 1 ? (all[0]!.value as T) : null
    }
    const [side, entered, left] = [sure<string>('direction'), sure<number>('entryPrice'), sure<number>('exitPrice')]
    if (side === null || typeof entered !== 'number' || typeof left !== 'number' || entered === left) return
    const outcome = left > entered === (side === 'long') ? 'win' : 'loss'
    const hit = this.hits.find((one) => one.type === 'outcome' && one.id === outcome && this.noResult.has(one.start))
    if (hit) this.add('outcome', outcome, outcome, outcome === 'win' ? 'Win' : 'Loss', 'high', [this.span(hit.start, hit.end)], 'derived:prices')
  }

  resolveResult(evidence: Evidence[]): void {
    if (this.resolveHalves(evidence)) return
    if (this.resolvePlannedRR(evidence)) return
    if (this.partials() && !this.isRun && evidence.length >= 2) {
      const win = evidence.find((item) => item.outcome === 'win')
      if (win) this.add('outcome', 'win', 'win', 'Win (partials)', 'medium', [this.span(Math.min(...win.toks), Math.max(...win.toks))], 'partials')
      if (this.rValues.length === 1) {
        const r = this.rValues[0]!
        this.add('r', String(Math.round(r.value * 100)), r.value, `${r.value > 0 ? '+' : ''}${r.value}R`, r.signed ? 'high' : 'medium', [this.span(r.tok.i)], 'r')
      }
      return
    }
    // "got tp1 then be on the runner", "took half at 1r then the rest got stopped out": a part taken in
    // profit and the rest flat is a win (offered); the rest stopped out leaves the whole unknown.
    const rest = this.isRun ? null : this.partialThenRest(evidence)
    if (rest) {
      if (rest.flat) this.add('outcome', 'win', 'win', 'Win (partials)', 'medium', rest.spans, 'partials')
      return
    }
    const several = evidence.length >= 2 || this.isRun
    // R: one result is the result; several are each a trade's.
    const rs = this.rValues
    const showR = (value: number): string => `${value > 0 ? '+' : ''}${value}R`
    if (rs.length === 1 && !several) {
      const r = rs[0]!
      const { value, sure } = this.signedR(r)
      this.add('r', String(Math.round(value * 100)), value, showR(value), sure ? this.tokConfidence(r.tok.i, 'high') : 'medium', [this.span(r.tok.i)], r.signed ? 'r' : 'r:sign-from-words')
    } else if (rs.length >= 1 && several) {
      const everyTrade = this.rPerTrade || (evidence.length >= 2 && evidence.every((item) => item.r !== null) && rs.every((r) => r.signed))
      if (everyTrade) {
        const sum = Math.round((this.rPerTrade ? rs.reduce((total, r) => total + this.signedR(r).value, 0) : evidence.reduce((total, item) => total + (item.r ?? 0), 0)) * 100) / 100
        this.add('r', String(Math.round(sum * 100)), sum, `${showR(sum)} net`, 'medium', rs.map((r) => this.span(r.tok.i)), 'r:sum')
      } else {
        // One R is the one to weigh; among several in a run, the one said as the day's total ("-1r each. down 3r").
        const saidNet = rs.filter((candidate) => this.clauseToks(candidate.tok.i).some((tok) => R_NET.has(tok.norm)))
        const r = rs.length === 1 ? rs[0]! : saidNet.length === 1 ? saidNet[0]! : null
        if (!r) return
        const net = saidNet.includes(r)
        const { value, sure } = this.signedR(r)
        if (net) this.add('r', String(Math.round(value * 100)), value, `${showR(value)} net`, sure ? this.tokConfidence(r.tok.i, 'high') : 'medium', [this.span(r.tok.i)], 'r:net')
        else this.add('r', String(Math.round(value * 100)), value, `${showR(value)} (one of the trades)`, 'medium', [this.span(r.tok.i)], 'r:one-of-several')
      }
    } else if (rs.length === 2 && !several) {
      const values = [...new Set(rs.map((r) => r.value))]
      if (values.length === 1) this.add('r', String(Math.round(values[0]! * 100)), values[0], showR(values[0]!), 'high', rs.map((r) => this.span(r.tok.i)), 'r')
    }
    if (several) return
    const outcomes = [...new Set(evidence.filter((item) => item.toks.some((i) => this.hitAt(i, 'outcome'))).map((item) => item.outcome))]
    if (outcomes.length !== 1) return
    const item = evidence.find((candidate) => candidate.outcome === outcomes[0] && candidate.toks.some((i) => this.hitAt(i, 'outcome')))!
    const hitsOf = item.toks.map((i) => this.hitAt(i, 'outcome')).filter((hit): hit is Hit => !!hit)
    const label = { win: 'Win', loss: 'Loss', breakeven: 'Breakeven' }[outcomes[0]!]
    // Words and numbers must agree: "stopped out" with "+2R" is two trades or a partial.
    const sign = this.rValues[0] ? this.signedR(this.rValues[0]).value : this.moneyValues[0] ? this.moneyValues[0].cents : 0
    const disagree = (outcomes[0] === 'loss' && sign > 0) || (outcomes[0] === 'win' && sign < 0)
    const confidence: Confidence = disagree || hitsOf.some((hit) => this.hitConfidence(hit, 'high') === 'medium') ? 'medium' : 'high'
    this.add('outcome', outcomes[0]!, outcomes[0], label, confidence, [...new Set(hitsOf)].map((hit) => this.hitSpan(hit)), 'said')
  }

  // ---- mindset, mistakes, rules

  /** "kinda nervous", "sort of bored": a softener says how strong the feeling was, not whether he had it. */
  resolveMindset(): void {
    const flags = this.flags
    this.flags = flags.map((flag) => flag & ~SOFT)
    try {
      this.readMindset()
    } finally {
      this.flags = flags
    }
  }

  /** "took it out of anger", "from pure impulse": the feeling he acted out of (LX.FEELING_FRAME_PREV). */
  actedOutOf(hit: Hit): boolean {
    let at = hit.start - 1
    // "out of anger and frustration": the frame holds for each feeling joined to the first.
    while (this.toks[at]?.norm === 'and' && this.hitAt(at - 1, 'mind') && this.toks[at]!.sentence === this.toks[hit.start]!.sentence) at = this.hitAt(at - 1, 'mind')!.start - 1
    if (this.toks[at] && S.feelingFrameBetween.has(this.toks[at]!.norm)) at--
    return FEELING_FRAMES.some((frame) => frame.every((part, offset) => this.toks[at - frame.length + 1 + offset]?.norm === part && this.toks[at - frame.length + 1 + offset]!.sentence === this.toks[hit.start]!.sentence))
  }

  /** "Confidence 1/5", "discipline: 4/5", "conf maybe 3 outta 10": the word says what the number rates, not how he felt. */
  private rated(hit: Hit): boolean {
    const { sentence, line } = this.toks[hit.start]!
    for (const step of [1, -1]) {
      let i = step === 1 ? hit.end + 1 : hit.start - 1
      while (this.toks[i]?.sentence === sentence && this.toks[i]!.kind === 'word' && OUT_OF.between.has(this.toks[i]!.norm)) i += step
      const at = this.toks[i]
      if (at?.num?.kind !== 'outOf' || at.line !== line) continue
      const then = this.toks[i + 1]?.sentence === at.sentence ? this.toks[i + 1]! : undefined
      // "Confidence? 2/10": the rating stands by itself after the word it rates.
      if (at.sentence !== sentence && (step === -1 || then)) continue
      // "Confident today, 3/5 setup": the number has a word of its own.
      if (step === 1 && then && OUT_OF.words.has(then.norm) && !/[,;.]/.test(then.gap) && /[,;.]/.test(at.gap)) continue
      return true
    }
    return false
  }

  /** "10/10 discipline lol, stopped out", "so patient. shorted the low, full stop": a good word beside a loss, a slip, a pass or a joke (LX.PRAISE). */
  private praised(hit: Hit): boolean {
    if (!PRAISE.states.has(hit.id) || this.clauseToks(hit.start).some((tok) => (tok.i < hit.start ? PRAISE.own.has(tok.norm) : tok.i > hit.end && ['today', 'after', 'throughout', 'now'].includes(tok.norm)))) return false
    const { sentence, line } = this.toks[hit.start]!
    const near = (i: number): boolean => this.toks[i]!.line === line && Math.abs(this.toks[i]!.sentence - sentence) <= 1
    if (this.hits.some((other) => ((other.type === 'outcome' && other.id === 'loss') || other.type === 'mistake') && near(other.start) && this.real(other.start) && !this.noResult.has(other.start))) return true
    if (this.toks.some((tok, i) => near(i) && (this.flags[i]! & MISSED) !== 0 && !(this.flags[i]! & GENERAL) && !this.inHeld.has(i))) return true
    if (this.sentenceToks(hit.start).some((tok) => PRAISE.jokes.some((phrase) => phrase.every((part, offset) => this.toks[tok.i + offset]?.norm === part && this.toks[tok.i + offset]!.sentence === sentence)))) return true
    // His numbers say it lost: "10/10 patience. long 7319 out 7312".
    return this.out.get('outcome:loss')?.confidence === 'high' && this.toks[hit.start]!.sentence !== this.toks[this.toks.length - 1]!.sentence
  }

  readMindset(): void {
    const phaseAt = (hit: Hit): 'before' | 'during' | 'after' | null => {
      const clause = this.clauseToks(hit.start)
      let best: { phase: 'before' | 'during' | 'after'; distance: number } | null = null
      for (const [phase, list] of Object.entries(LX.PHASE_CUES) as Array<['before' | 'during' | 'after', string]>) {
        for (const cue of list.split('|')) {
          const parts = cue.split(' ')
          for (const tok of clause) {
            if (tok.i >= hit.start && tok.i <= hit.end) continue
            if (parts.every((part, offset) => this.toks[tok.i + offset]?.norm === part && this.toks[tok.i + offset]!.clause === tok.clause)) {
              // "nervous after yesterday": another day, not a moment of this trade.
              if (S.phaseNotNext.has(this.toks[tok.i + parts.length]?.norm ?? '')) continue
              // "at the desk by 9:40 after waking up late": the state came first, the cue points at the trade.
              if ((cue === 'after' || cue === 'before') && tok.i === hit.start - 1) continue
              const distance = Math.min(Math.abs(tok.i - hit.start), Math.abs(tok.i - hit.end))
              if (distance <= 7 && (!best || distance < best.distance)) best = { phase, distance }
            }
          }
        }
      }
      return best ? best.phase : null
    }
    const found = new Map<string, { id: string; confidence: Confidence; spans: Span[]; phase: 'before' | 'during' | 'after' | null }>()
    for (const hit of this.hits.filter((candidate) => candidate.type === 'mind')) {
      // A feeling about a trade not taken ("proud i stayed out") is still his feeling.
      const mod = modalityOfFlags((this.flags[hit.start] ?? 0) & ~MISSED & (hit.selfNeg ? ~NEG : ~0))
      if (mod !== 'fact' && mod !== 'hedge') continue
      if (this.rated(hit) || this.praised(hit)) continue
      // "My computer froze": the machine, not him.
      if (/^fr(?:oze|ozen|eezing)$/.test(this.toks[hit.start]!.norm) && MACHINES.has(this.prev(hit.start)?.norm ?? '')) continue
      if (this.hitAt(hit.start, 'mistake') && this.hitAt(hit.start, 'mistake')!.end > hit.end) continue
      const clause = this.clauseToks(hit.start)
      const before = clause.filter((tok) => tok.i < hit.start)
      // "the market was scared", "sellers got greedy": someone else's feeling.
      const subject = before.find((tok) => !['the', 'a', 'and', 'but', 'then', 'so', 'when', 'as', 'while', 'because', 'all', 'these', 'those'].includes(tok.norm))
      const marketSubject = !!subject && (S.marketSubjects.has(subject.norm) || S.otherFeelers.has(subject.norm)) && !before.some((tok) => ['i', "i'm", 'im', 'my', 'me'].includes(tok.norm))
      // ... unless it is what he acted out of, or the clause has long moved on ("bc the level broke and we kept going, sized up this time out of anger").
      if (marketSubject && !this.actedOutOf(hit) && hit.start - subject.i <= 6) continue
      // "impulsive move up", "panic selling", "price rushed through": said of the market.
      if (wordsFollow(this.toks, hit.end, S.marketNext) > 0 && this.toks[hit.end + 1]!.clause === this.toks[hit.end]!.clause && !/[,;:()]/.test(this.toks[hit.end + 1]!.gap)) continue
      if (hit.start > 0 ? wordsFollow(this.toks, hit.start - 1, MARKET_PHRASES) > 0 : MARKET_PHRASES.some((phrase) => phrase.every((part, offset) => this.toks[offset]?.norm === part))) continue
      if (!hit.strong && !this.actedOutOf(hit)) {
        const near = clause.some((tok) => S.experiencer.has(tok.norm) && Math.abs(tok.i - hit.start) <= 5 && (tok.i < hit.start || ['mentally', 'emotionally', 'mindset'].includes(tok.norm)))
        const starter = before.length === 1 && ['but', 'and', 'then', 'so', 'also'].includes(before[0]!.norm)
        const earlier = starter ? this.toks.filter((tok) => tok.sentence === this.toks[hit.start]!.sentence && tok.clause === this.toks[hit.start]!.clause - 1) : []
        const carried = earlier.some((tok) => ['i', "i'm", 'im', 'felt', 'feeling'].includes(tok.norm))
        const FILL = new Set(['and', 'but', 'today', 'tho', 'af', 'overall', 'mostly', 'all', 'day', 'the', 'whole', 'time', 'very', 'pretty', 'kinda', 'super', 'really', 'so', 'just', 'still', 'again', 'mentally', 'morning', 'session', 'throughout', 'lol', 'fr', 'ngl', 'tbh', 'honestly', 'af.'])
        const onlyFeelings = this.sentenceToks(hit.start).every((tok) => FILL.has(tok.norm) || !!this.hitAt(tok.i, 'mind'))
        // "calm the whole time, ..." opening a sentence: said of himself, with the "i was" left out.
        const opens = before.length === 0 && this.toks[hit.start]!.sentenceStart && (clause.length <= 3 || clause.filter((tok) => tok.i > hit.end).every((tok) => FILL.has(tok.norm)))
        const alone = carried || onlyFeelings || clause.length === hit.end - hit.start + 1 || opens
        // "patient entry for once": said of what he did.
        // ... also with "the", "my", "that first" in between: "rushed the first entry".
        let act = this.next(hit.end)
        for (let step = 2; act && step <= 3 && ['the', 'my', 'this', 'that', 'a', 'first', 'second', 'last', 'next'].includes(act.norm); step++) act = this.next(hit.end, step)
        const ownAct = !!act && S.ownActNext.has(act.norm)
        if (!ownAct && hit.start === hit.end && MARKET_SENSE_WORDS.has(this.toks[hit.start]!.norm) && MARKET_SENSE_PREV.has(this.prev(hit.start)?.norm ?? '')) continue
        if (!near && !alone && !ownAct) continue
        // "was calm" needs someone it is said of: "i was calm", not "the open was calm".
        const was = before.filter((tok) => ['was', 'got', 'stayed', 'kept', 'been', 'being', 'remained', 'am'].includes(tok.norm))
        const self = before.some((tok) => ['i', "i'm", 'im', "i've", 'ive', 'felt', 'feel', 'feeling', 'mentally', 'emotionally', 'myself', 'my', 'me', 'mindset', 'mood', 'head', 'mind'].includes(tok.norm))
        if (was.length > 0 && !self && before.some((tok) => tok.kind === 'word' && !S.experiencer.has(tok.norm) && !['the', 'a', 'and', 'so', 'just', 'really', 'very', 'pretty', 'kinda', 'super', 'too', 'still', 'also', 'but', 'then'].includes(tok.norm))) continue
      }
      const phase = phaseAt(hit)
      const key = `${hit.id}${phase ? `@${phase}` : ''}`
      const entry = found.get(key) ?? { id: hit.id, confidence: 'medium' as Confidence, spans: [], phase }
      if (!hit.weak && this.hitConfidence(hit, 'high') === 'high') entry.confidence = 'high'
      entry.spans.push(this.hitSpan(hit))
      found.set(key, entry)
    }
    // "slept 4 hours", "3 hrs of sleep": short sleep, said in numbers.
    const sleepy = LX.SHORT_SLEEP
    if (this.ctx.mindset.some((item) => item.id === sleepy.state)) {
      this.toks.forEach((tok, i) => {
        const unit = this.toks[i + 1]
        if (tok.kind !== 'num' || tok.num!.kind !== 'plain' || tok.num!.sign !== 0 || tok.num!.value > sleepy.hours || !unit || unit.sentence !== tok.sentence || !S.hourNouns.has(unit.norm) || !this.real(i)) return
        let start = i - 1
        while (this.toks[start] && this.toks[start]!.sentence === tok.sentence && S.sleepBetween.has(this.toks[start]!.norm)) start--
        const verb = this.toks[start] && this.toks[start]!.sentence === tok.sentence && S.sleepVerbs.has(this.toks[start]!.norm) ? this.toks[start]! : null
        const of = this.toks[i + 2]?.norm === 'of' ? this.toks[i + 3] : this.toks[i + 2]
        const noun = of && of.sentence === tok.sentence && of.norm === 'sleep' ? of : null
        if (!verb && !noun) return
        const hit: Hit = { type: 'mind', id: sleepy.state, start: verb ? verb.i : i, end: noun ? noun.i : unit.i, strong: true, weak: false, selfNeg: false }
        if (!this.real(hit.start)) return
        const phase = phaseAt(hit)
        const key = `${hit.id}${phase ? `@${phase}` : ''}`
        const entry = found.get(key) ?? { id: hit.id, confidence: this.tokConfidence(i, 'high'), spans: [], phase }
        entry.spans.push(this.hitSpan(hit))
        found.set(key, entry)
      })
    }
    for (const [key, entry] of found) {
      // "felt calm ... calm after it hit": the one with its moment says it all.
      if (entry.phase === null && [...found.values()].some((other) => other.id === entry.id && other.phase !== null)) continue
      // ... and every place the state is said stays with it (marks.ts shows them all).
      if (entry.phase !== null) {
        const bare = found.get(entry.id)
        const firstPhased = [...found.values()].find((other) => other.id === entry.id && other.phase !== null)
        if (bare && firstPhased === entry) entry.spans = mergeSpans([...entry.spans, ...bare.spans])
      }
      const name = this.ctx.mindset.find((item) => item.id === entry.id)?.name ?? entry.id
      this.add('mindset', key, { id: entry.id, phase: entry.phase }, entry.phase ? `${name} (${entry.phase})` : name, entry.confidence, entry.spans, entry.phase ? `phase:${entry.phase}` : 'felt')
    }
  }

  mistakesFound = new Set<string>()

  /** A level stands right after token `i`: "(the|those|10am|london) highs". */
  levelAfter(i: number): boolean {
    for (let step = 1; step <= 4; step++) {
      const tok = this.next(i, step)
      if (!tok) return false
      if (S.sweepObjects.has(tok.norm) || this.hitAt(tok.i, 'conf')) return true
      if (!(tok.kind === 'num' && tok.num!.kind === 'time') && !S.sweepBetween.has(tok.norm) && !this.hitAt(tok.i, 'session')) return false
    }
    return false
  }

  /**
   * "Moved my stop higher" on a long, "lower" on a short, "in", "up to lock 5", "to 7309" past his entry: closer to the price, to
   * protect the trade. `at` is the token after the stop.
   */
  private stopCloser(at: number): boolean {
    const own = this.toks[at - 1]!
    const first = this.toks[at]
    if (!first || first.sentence !== own.sentence) return false
    const ways = new Set(this.hits.filter((other) => other.type === 'dir' && this.real(other.start)).map((other) => other.id))
    const way = ways.size === 1 ? [...ways][0] : null
    if (way !== null && ['up', 'higher', 'down', 'lower'].includes(first.norm)) return way === (['up', 'higher'].includes(first.norm) ? 'long' : 'short')
    if (['closer', 'tighter', 'in'].includes(first.norm)) return first.norm !== 'in' || !this.toks[at + 1] || this.toks[at + 1]!.clause !== first.clause || ['profit', 'the', 'green', 'too', 'and', 'closer'].includes(this.toks[at + 1]!.norm)
    if (this.toks.slice(at, at + 5).some((tok) => tok.sentence === own.sentence && ['lock', 'locked', 'protect', 'secure', 'locking', 'protecting'].includes(tok.norm))) return true
    // "To 7309" on a long from 7304: past the entry it can only be to keep some of it.
    const to = ['to', 'at'].includes(first.norm) ? this.toks[at + 1] : null
    const entry = [...this.out.values()].find((suggestion) => suggestion.field === 'entryPrice')?.value
    return !!to && to.kind === 'num' && way !== null && typeof entry === 'number' && Math.abs(to.num!.value * 100 - entry) < 10_000 && (way === 'long' ? to.num!.value * 100 > entry : to.num!.value * 100 < entry)
  }

  resolveMistakes(): void {
    const stopToBe = LX.STOP_TO_BE.split('|').map((phrase) => phrase.split(' '))
    for (const hit of this.hits.filter((candidate) => candidate.type === 'mistake')) {
      // "missed my entry by 2 ticks then watched it run without me": the one mistake that is of the setup let go.
      const mod = hit.id === 'missed-entry' && this.byPass.has(hit.start) ? modalityOfFlags(this.flags[hit.start]! & ~MISSED & (hit.selfNeg ? ~NEG : ~0)) : this.modHit(hit)
      if (mod !== 'fact' && mod !== 'hedge' && mod !== 'cfneg') continue
      const after = this.next(hit.end)
      if (hit.id === 'moved-stop' && stopToBe.some((phrase) => phrase.every((part, offset) => this.toks[hit.end + 1 + offset]?.norm === part))) continue
      // "moved my stop higher" on a long, "lower" on a short: closer to the price, to protect it.
      if (hit.id === 'moved-stop' && this.stopCloser(hit.end + 1)) continue
      if ((hit.id === 'early-entry' || hit.id === 'late-entry') && after && ['to', 'for'].includes(after.norm)) continue
      const bare = this.toks.slice(hit.start, hit.end + 1).map((tok) => tok.norm).join(' ')
      if ((bare === 'too early' || bare === 'too late') && !this.clauseToks(hit.start).some((tok) => ['entered', 'enter', 'entry', 'in', 'got', 'jumped', 'hopped', 'took', 're', 'reentered', 're-entered', 'long', 'short', 'longed', 'shorted', 'bought', 'sold', 'chased', 'was', 'trade'].includes(tok.norm))) continue
      if (hit.id === 'revenge' && hit.start === hit.end && after && !['traded', 'trade', 'trading', 'trades', 'entry', 'long', 'short', 'after', 'again', 'scalp', 'scalped', 'entered', 'took', 'then', 'for'].includes(after.norm) && !this.prevIn(hit.start, new Set(['a', 'pure', 'total', 'was', 'straight', 'of', 'for']), 2)) continue
      // "price was chasing the 10am highs", "chasing the lows": the market going for a level, not his entry.
      if (hit.id === 'chased' && this.levelAfter(hit.end)) continue
      // "chasing 4 ticks": how little he went for, not a price he ran after.
      if (hit.id === 'chased' && after?.kind === 'num' && ['tick', 'ticks', 'pt', 'pts', 'point', 'points', 'bucks', 'dollars'].includes(this.next(after.i)?.norm ?? after.num?.unit ?? '')) continue
      const subject = this.prev(hit.start)
      if (subject && S.marketSubjects.has(subject.norm)) continue
      const name = this.ctx.mistakes.find((item) => item.id === hit.id)?.name ?? hit.id
      this.mistakesFound.add(hit.id)
      this.add('mistake', hit.id, hit.id, name, mod === 'cfneg' || hit.weak ? 'medium' : this.hitConfidence(hit, 'high'), [this.hitSpan(hit)], mod === 'cfneg' ? 'regret' : hit.weak ? 'maybe' : 'said')
    }
  }

  /** "should have held", "if i had just let it run": the mistake is the thing not done. Offered. */
  resolveRegrets(): void {
    for (const [id, list] of Object.entries(LX.MISTAKE_REGRET_NOT)) {
      const item = this.ctx.mistakes.find((mistake) => mistake.id === id)
      if (!item || this.mistakesFound.has(id)) continue
      const phrases = wordLists(list).sort((a, b) => b.length - a.length)
      for (let i = 0; i < this.toks.length; i++) {
        if (i === 0 || this.mod(i) !== 'cf') continue
        const length = wordsFollow(this.toks, i - 1, phrases)
        if (length === 0) continue
        const after = this.next(i + length - 1)
        if (after && S.regretNotNext.has(after.norm)) continue
        this.mistakesFound.add(id)
        this.add('mistake', id, id, item.name, 'medium', [this.span(i, i + length - 1)], 'regret:not-done')
        break
      }
    }
  }

  /** "forced 3 trades", "forcing a few entries": trades that were not there. */
  resolveForced(): void {
    if (!this.ctx.mistakes.some((item) => item.id === 'no-plan')) return
    this.toks.forEach((tok, i) => {
      if (!S.forceVerbs.has(tok.norm)) return
      const mod = this.mod(i)
      if (mod !== 'fact' && mod !== 'hedge' && mod !== 'cfneg') return
      let end = i + 1
      while (this.toks[end] && this.toks[end]!.clause === tok.clause && end - i <= 3 && (this.toks[end]!.kind === 'num' || S.forceBetween.has(this.toks[end]!.norm))) end++
      const noun = this.toks[end]
      if (!noun || noun.clause !== tok.clause || !(S.tradeNouns.has(noun.norm) || S.directionPlurals.has(noun.norm) || ['entry', 'entries', 'long', 'short'].includes(noun.norm))) return
      const name = this.ctx.mistakes.find((item) => item.id === 'no-plan')!.name
      this.mistakesFound.add('no-plan')
      this.add('mistake', 'no-plan', 'no-plan', name, mod === 'cfneg' || tok.fuzzy ? 'medium' : mod === 'hedge' ? 'medium' : 'high', [this.span(i, noun.i)], mod === 'cfneg' ? 'regret' : 'said')
    })
  }

  resolveRules(): void {
    const conceptOf = new Map<string, string>()
    for (const [concept, list] of Object.entries(LX.RULE_CONCEPTS)) for (const word of list.split('|')) conceptOf.set(word, concept)
    const DOMAIN = new Set(['killzone', 'sweep', 'bias', 'htf', 'stop', 'chase', 'revenge', 'news', 'overtrade', 'mss', 'risk', 'lunch', 'fomo', 'confirm'])
    const concept = (word: string): string => conceptOf.get(word) ?? word
    const cuesOf = (wording: string): { need: string[]; negative: boolean } => {
      const all = words(wording)
      const negative = all.some((word) => S.ruleNeg.has(word))
      let need = [...new Set(all.filter((word) => !S.ruleStop.has(word) && !S.ruleNeg.has(word)).map(concept))]
      if (need.some((item) => DOMAIN.has(item))) need = need.filter((item) => item !== 'first' && item !== 'plan' || !need.some((other) => other !== item && DOMAIN.has(other)) || item === 'plan')
      if (need.includes('sweep')) need = need.filter((item) => item !== 'first')
      if (need.includes('bias') && need.includes('htf')) need = need.filter((item) => item !== 'htf')
      return { need, negative }
    }
    const MISTAKE_BREAKS: Record<string, string[]> = { oversized: ['risk'], 'moved-stop': ['move', 'stop'], chased: ['chase'], revenge: ['revenge'], overtraded: ['overtrade'], 'traded-news': ['news'], 'against-bias': ['bias'] }
    const sentences = [...new Set(this.toks.map((tok) => tok.sentence))]
    const status = new Map<string, { status: 'followed' | 'broken' | 'mentioned'; confidence: Confidence; spans: Span[]; why: string }>()
    const put = (id: string, value: 'followed' | 'broken' | 'mentioned', confidence: Confidence, spans: Span[], why: string): void => {
      const existing = status.get(id)
      if (existing && (existing.status !== 'mentioned' || value === 'mentioned')) return
      status.set(id, { status: value, confidence, spans, why })
    }
    // "broke my rule about waiting for the killzone": said outright, whatever the words after "about" would mean alone.
    this.toks.forEach((verb, i) => {
      const broke = S.ruleBroken.has(verb.norm)
      if (!broke && !S.ruleKept.has(verb.norm)) return
      const owner = this.toks[i + 1]
      const noun = this.toks[i + 2]
      const about = this.toks[i + 3]
      if (!owner || !noun || !about || about.sentence !== verb.sentence || !S.ruleOwners.has(owner.norm) || !['rule', 'rules'].includes(noun.norm) || !['about', 'of', 'on', 'for', 'to', 'that', 'where'].includes(about.norm)) return
      const flags = this.flags[i] ?? 0
      if (flags & (CF | CFNEG | HYP | ALMOST | GENERAL | MISSED)) return
      const happened = !(flags & NEG)
      const rest = this.toks.filter((tok) => tok.sentence === verb.sentence && tok.i > about.i && tok.i <= about.i + 12)
      for (const rule of this.ctx.rules) {
        for (const wording of [rule.text, ...(rule.aliases ?? '').split('|')].filter((text) => text.trim())) {
          const { need } = cuesOf(wording)
          if (need.length === 0) continue
          const matched = need.map((item) => rest.find((candidate) => concept(candidate.norm) === item || (candidate.kind === 'num' && String(candidate.num!.value) === item)))
          if (matched.some((tok) => !tok)) continue
          put(rule.id, broke === happened ? 'broken' : 'followed', this.tokConfidence(i, 'high'), [this.span(i, Math.max(...matched.map((tok) => tok!.i)))], broke ? 'said:broke-rule' : 'said:kept-rule')
          break
        }
      }
    })
    // A rule is read in each of its wordings (its text, then "also written as"); the first that says something decides.
    const wordings: Array<{ rule: RuleItem; wording: string }> = this.ctx.rules.flatMap((rule) => [rule.text, ...(rule.aliases ?? '').split('|')].filter((wording) => wording.trim()).map((wording) => ({ rule, wording })))
    for (const { rule, wording } of wordings) {
      if (status.has(rule.id) && status.get(rule.id)!.status !== 'mentioned') continue
      const { need, negative } = cuesOf(wording)
      if (need.length === 0) continue
      // The words of a rule must meet in one clause ("planned, risked 150" is not "risk as planned").
      const groups: Tok[][] = [...new Set(this.toks.map((tok) => tok.clause))].map((clause) => this.toks.filter((tok) => tok.clause === clause && !((this.flags[tok.i] ?? 0) & OTHER)))
      for (const group of groups) {
        const matched: Tok[] = []
        const ok = need.every((item) => {
          const tok = group.find((candidate) => concept(candidate.norm) === item || (candidate.kind === 'num' && String(candidate.num!.value) === item))
          if (tok) matched.push(tok)
          return !!tok
        })
        if (!ok) continue
        // "anticipated a sweep of the lows but we just ran": looked for, not seen (LX.CONFLUENCE_EXPECTED, as for the confluence).
        if (matched.some((tok) => this.hits.some((hit) => hit.type === 'conf' && hit.start <= tok.i && tok.i <= hit.end && this.expectedOnly(hit)))) continue
        const stopAt = matched.find((tok) => concept(tok.norm) === 'stop')
        // "moved my stop to be", "sl moved to be": managing the trade, not moving the stop away.
        const toBeAt = stopAt && S.stopMoveVerbs.has(this.toks[stopAt.i + 1]?.norm ?? '') ? stopAt.i + 2 : (stopAt?.i ?? 0) + 1
        if (stopAt && need.includes('move') && LX.STOP_TO_BE.split('|').some((phrase) => phrase.split(' ').every((part, offset) => this.toks[toBeAt + offset]?.norm === part))) continue
        if (stopAt && need.includes('move') && this.stopCloser(toBeAt)) continue
        const mods = matched.map((tok) => ((this.flags[tok.i] ?? 0) & GENERAL ? 'general' : this.mod(tok.i)))
        const order: Modality[] = ['general', 'cfneg', 'cf', 'neg', 'missed', 'almost', 'hyp', 'hedge', 'fact']
        const mod = order.find((candidate) => mods.includes(candidate))!
        let from = Math.min(...matched.map((tok) => tok.i))
        if (mod === 'neg' || mod === 'cf' || mod === 'cfneg' || mod === 'general') {
          for (let j = from - 1; j >= Math.max(0, from - (mod === 'general' ? 3 : 6)) && this.toks[j]!.sentence === this.toks[from]!.sentence; j--) {
            if (/^(?:didn't|didnt|never|not|no|without|should|shouldn't|shouldnt|shoulda|should've|wish|couldn't|coulda|could|instead)$/.test(this.toks[j]!.norm)) {
              from = j
              break
            }
          }
        }
        const spans = [this.span(from, Math.max(...matched.map((tok) => tok.i)))]
        const done = (happened: boolean): 'followed' | 'broken' => (happened !== negative ? 'followed' : 'broken')
        // Said two ways in one paragraph ("after the sweep ... should have waited for the sweep on the first one"):
        // kept on one trade and not on another. A rule broken once is broken; offered, never filled.
        const earlier = status.get(rule.id)
        if (earlier && earlier.status !== 'mentioned') {
          const now = mod === 'fact' || mod === 'hedge' || mod === 'cfneg' ? done(true) : mod === 'neg' || mod === 'cf' ? done(false) : null
          if (now !== null && now !== earlier.status && ['said', 'hedged', 'denied', 'regret'].includes(earlier.why)) status.set(rule.id, { status: 'broken', confidence: 'medium', spans: now === 'broken' ? spans : earlier.spans, why: 'mixed' })
          continue
        }
        if (mod === 'general') put(rule.id, 'mentioned', 'medium', spans, 'rule-stated')
        else if (mod === 'fact') put(rule.id, done(true), 'high', spans, 'said')
        else if (mod === 'hedge') put(rule.id, done(true), 'medium', spans, 'hedged')
        else if (mod === 'neg') put(rule.id, done(false), 'high', spans, 'denied')
        else if (mod === 'cf') put(rule.id, done(false), 'medium', spans, 'regret')
        else if (mod === 'cfneg') put(rule.id, done(true), 'medium', spans, 'regret')
        if (status.get(rule.id)?.status === 'mentioned') break
      }
      // A tagged mistake breaks the rule about it.
      if (!status.has(rule.id) || status.get(rule.id)!.status === 'mentioned') {
        for (const [mistake, concepts] of Object.entries(MISTAKE_BREAKS)) {
          const suggestion = this.out.get(`mistake:${mistake}`)
          if (suggestion && concepts.every((item) => need.includes(item)) && need.filter((item) => DOMAIN.has(item) || item === 'move').every((item) => concepts.includes(item) || item === 'plan')) put(rule.id, 'broken', 'medium', suggestion.spans, 'derived:mistake')
        }
      }
      // "HTF bias aligned": the bias and the direction read above agree or do not.
      if (!status.has(rule.id) && need.includes('bias') && need.includes('align') && this.bias && this.direction && this.bias !== 'neutral') {
        const aligned = (this.bias === 'bullish') === (this.direction === 'long')
        const spans = [...(this.out.get(`bias:${this.bias}`)?.spans ?? []), ...(this.out.get(`direction:${this.direction}`)?.spans ?? [])]
        if (this.out.get(`bias:${this.bias}`)?.confidence === 'high') put(rule.id, aligned ? 'followed' : 'broken', 'medium', spans, 'derived:bias+direction')
      }
    }
    for (const [id, entry] of status) {
      const rule = this.ctx.rules.find((item) => item.id === id)!
      this.add('rule', `${id}:${entry.status}`, { id, status: entry.status === 'mentioned' ? null : entry.status }, `${rule.text}: ${entry.status === 'mentioned' ? 'followed or broken?' : entry.status}`, entry.confidence, entry.spans, entry.why, entry.status === 'mentioned' ? [
        { key: `rule:${id}:followed`, value: { id, status: 'followed' }, label: 'Followed' },
        { key: `rule:${id}:broken`, value: { id, status: 'broken' }, label: 'Broken' }
      ] : undefined)
    }
    // "followed my plan", "stuck to my rules": every rule at once, offered.
    const ALL = [/\b(?:followed|stuck to|traded|respected|kept to) (?:my|the|all my|all the|every) (?:plan|rules|rule|process)\b/, /\ball rules followed\b/, /\bby the book\b/]
    for (const sentence of sentences) {
      const inSentence = this.toks.filter((tok) => tok.sentence === sentence)
      const text = inSentence.map((tok) => tok.norm).join(' ')
      const match = ALL.map((pattern) => pattern.exec(text)).find(Boolean)
      if (!match) continue
      const startWord = text.slice(0, match.index).split(' ').filter(Boolean).length
      const length = match[0].split(' ').length
      const first = inSentence[startWord]
      const last = inSentence[startWord + length - 1]
      if (!first || !last || this.mod(first.i) !== 'fact' || this.mod(last.i) !== 'fact') continue
      this.add('rulesAll', 'followed', 'followed', 'Every rule followed', 'medium', [this.span(first.i, last.i)], 'said')
    }
    // "my rule is to skip the opening 15 min but ...": a rule of the trader's that is not on the list yet.
    for (let i = 0; i < this.toks.length; i++) {
      const tok = this.toks[i]!
      // "my rule is ...", "rule: ...", and "rule is ..." opening a sentence.
      const opens = (tok.norm === 'rule' && ['is', 'was'].includes(this.toks[i + 1]?.norm ?? '') && (this.toks[i - 1]?.norm === 'my' || tok.sentenceStart)) || (tok.norm === 'rule' && tok.sentenceStart && /^\s*:/.test(this.toks[i + 1]?.gap ?? ''))
      if (!opens) continue
      const start = ['is', 'was'].includes(this.toks[i + 1]?.norm ?? '') ? i + 2 : i + 1
      let end = start
      while (this.toks[end + 1] && this.toks[end + 1]!.sentence === tok.sentence && !['but', 'tho', 'though', 'however', 'so', 'and'].includes(this.toks[end + 1]!.norm) && !/[,;.]/.test(this.toks[end + 1]!.gap)) end++
      if (!this.toks[start] || this.toks[start]!.sentence !== tok.sentence || end - start < 1) continue
      const covered = [...status.values()].some((entry) => entry.spans.some((span) => span.from >= this.toks[start]!.from && span.to <= this.toks[end]!.to))
      if (covered) continue
      const text = this.text.slice(this.toks[start]!.from, this.toks[end]!.to)
      this.add('newRule', text.toLowerCase(), { text }, `Add to your rules: “${text}”`, 'medium', [this.span(start, end)], 'rule-stated')
    }
  }

  /**
   * Seen, not taken: the words say "missed / sat out / no trades" and nothing in the paragraph is
   * a fact about a trade of his own. Offered, never filled.
   */
  resolveMissed(): void {
    // He said he took it: no not-taken reading (ReaderContext.taken).
    if (this.ctx.taken) return
    const { spans, cues } = this.missedCues()
    this.letGo = this.saysThisOne(cues)
    const TRADE_FACTS = new Set<Field>(['kind', 'direction', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints', 'entryTime', 'exitTime', 'window', 'contracts', 'accounts', 'leg', 'pnl', 'risk', 'r', 'outcome', 'tradeCount', 'winners', 'losers', 'breakevens'])
    // An account only offered ("apex 50k eval, need 1200 more to pass") is talk about the account, not a trade on it.
    const talk = (suggestion: Suggestion): boolean => suggestion.field === 'accounts' && suggestion.confidence === 'medium'
    for (const suggestion of this.out.values()) {
      if ((TRADE_FACTS.has(suggestion.field) && !talk(suggestion)) || (suggestion.field === 'mistake' && suggestion.value !== 'missed-entry')) return
    }
    // "froze on the 7319 short", "limit long 7288, low was 7288.75": the setup he let go, by its cue (reading/pass.ts).
    // Where other words read here say it too, those are the ones shown for it.
    const byItsCue: Span[] = []
    for (const pass of this.passes) {
      const own = this.within(pass.cue)
      if (own.length === 0) continue
      byItsCue.push(this.span(own[0]!, own[own.length - 1]!))
      cues.push({ start: own[0]!, end: own[own.length - 1]!, trading: true, result: false })
    }
    // "wouldve been +3r", "the MES short at 6915.5 would have worked": a result he would have had, with no trade of his own beside it.
    this.toks.forEach((tok, i) => {
      const phrase = TRIGGERS.missedResultBack.find((parts) => parts.every((part, offset) => this.toks[i + offset]?.norm === part && this.toks[i + offset]!.sentence === tok.sentence))
      if (phrase && !((this.flags[i] ?? 0) & (HYP | ALMOST | GENERAL))) {
        spans.push(this.span(i, i + phrase.length - 1))
        cues.push({ start: i, end: i + phrase.length - 1, trading: false, result: true })
      }
    })
    // "wanted to short 7412 but chickened out", "was gonna long the fvg but hesitated": a setup only wished for, up to the
    // "but", when nothing else is a cue and the wish names one; or up to a comma, an "and" or a full stop before he says he did
    // not ("wanted to short MES at 6915.5, chickened out", "was gonna short mes at 6915.5. didnt"). A regret ("should have
    // shorted higher") is no such thing: it is as often about the trade he is in.
    if (cues.length === 0) {
      const wishes: typeof cues = []
      const closes = (k: number): boolean => {
        const tok = this.toks[k]
        if (!tok || !WISH_ENDS.has(tok.norm)) return false
        const then = WISH_ENDS_AFTER.get(tok.norm)
        return then === undefined || this.toks[k + 1]?.norm === then
      }
      this.toks.forEach((tok, i) => {
        const wish = WISHES.find((parts) => parts.every((part, offset) => this.toks[i + offset]?.norm === part && this.toks[i + offset]!.sentence === tok.sentence))
        if (!wish || (this.flags[i] ?? 0) & (CF | CFNEG | HYP | ALMOST | GENERAL)) return
        // "was gonna cut the 7304 long but i couldnt": what he meant to do with a trade he is in.
        if (WISH_MANAGES.has(this.toks[i + wish.length]?.norm ?? '')) return
        let end = -1
        let k = i + wish.length
        for (; this.toks[k] && this.toks[k]!.sentence === tok.sentence; k++) {
          if (this.toks[k]!.norm === 'but') end = k - 1
          // ", chickened out", "and chickened out": the wish ends where he says he did not.
          else if (k > i + wish.length && closes(k) && (/[,;]/.test(this.toks[k]!.gap) || this.toks[k - 1]!.norm === 'and')) end = this.toks[k - 1]!.norm === 'and' ? k - 2 : k - 1
          if (end >= 0) break
        }
        // ". didnt": or at the head of the next sentence.
        if (end < 0 && this.toks[k] && this.toks[k]!.sentence === tok.sentence + 1 && closes(k)) end = k - 1
        if (end >= i + wish.length) wishes.push({ start: i, end, trading: false, result: false })
      })
      if (wishes.length > 0 && this.namesNotTaken(wishes)) {
        cues.push(...wishes)
        spans.push(...wishes.map((cue) => this.span(cue.start, cue.end)))
      }
    }
    if (spans.length === 0) spans.push(...byItsCue)
    if (spans.length === 0) return
    this.add('missed', 'true', true, 'Did not take it', 'medium', mergeSpans(spans), 'missed')
    const markets: string[] = []
    for (const hit of this.hits) if (hit.type === 'inst' && !markets.includes(hit.id)) markets.push(hit.id)
    this.notTaken = { setup: this.namesNotTaken(cues), markets }
    // A trade not taken follows no rule and breaks none.
    for (const suggestion of [...this.out.values()]) if (suggestion.field === 'rule' || suggestion.field === 'rulesAll') this.out.delete(suggestion.key)
    for (const suggestion of [...this.out.values()]) if (talk(suggestion)) this.out.delete(suggestion.key)
    // What he watched and did not take is offered with it, never filled: no trade of his own stands behind it.
    const IDEA = new Set<Field>(['instrument', 'bias', 'session', 'timeframe', 'setup', 'confluence'])
    for (const suggestion of this.out.values()) if (IDEA.has(suggestion.field)) suggestion.confidence = 'medium'
    this.itsTags()
  }

  /**
   * A size, a stop, a target, an account or the time something was over says how a trade was; it tells none. "1 con only this week",
   * "targets 7345 then 7352", "power went out at 10:12": with nothing else of a trade in his words (a side, where or when he got in, how
   * it went, a verb of taking one) such a value is offered and never filled, so it makes none.
   */
  resolveNoTrade(): void {
    if (this.ctx.taken || this.ctx.trade) return
    const all = [...this.out.values()]
    // "Sat out the 7336 short. down 2 trades already, max is 2": the numbers beside a setup he let go are of other trades.
    if (this.onlyPassed && !all.some((suggestion) => PRICED.has(suggestion.field))) for (const suggestion of all) if (COUNTS.has(suggestion.field) || SAYS_HOW.has(suggestion.field)) suggestion.confidence = 'medium'
    if (this.passes.length > 0) return
    if (all.some((suggestion) => TELLS_ONE.has(suggestion.field)) || this.takesOne) return
    // "2022 model on the 5, 22 ticks, 2 cons": his setup and his size are one trade told short.
    if (all.some((suggestion) => suggestion.field === 'setup' && suggestion.confidence === 'high') && all.some((suggestion) => suggestion.field === 'contracts')) return
    for (const suggestion of all) if (SAYS_HOW.has(suggestion.field)) suggestion.confidence = 'medium'
  }

  /** The tags in the words of a setup he let go (reading/pass.ts) are its own: "froze on that short off the 15m ob". Read last, so they reach no trade. */
  private itsTags(): void {
    if (this.byPass.size === 0) return
    const told = new Map(this.out)
    const flags = [...this.flags]
    for (const i of this.byPass) this.flags[i] = this.flags[i]! & ~MISSED
    this.out.clear()
    // Told by the market alone, in words both readers always knew ("saw the 5m gap on nq but didnt take the trade"): the market is offered with it, as before.
    if (this.instrument === null && this.passes.some((pass) => pass.known && pass.side === null && pass.price === null && pass.market !== null)) this.resolveInstrument()
    const timeframes = this.resolveTimeframes()
    this.resolveSetup()
    this.resolveConfluences(timeframes)
    const own = [...this.out].filter(([, { spans }]) => spans.every((span) => this.passes.some((pass) => pass.spans.some((words) => span.from >= words.from && span.to <= words.to))))
    // Beside the words both readers always knew, or of a setup told with no side and no level, they are offered, as before.
    for (const [, suggestion] of own) if (!suggestion.spans.every((span) => this.passes.some((pass) => !pass.known && (pass.side !== null || pass.price !== null) && pass.spans.some((words) => span.from >= words.from && span.to <= words.to)))) suggestion.confidence = 'medium'
    this.flags = flags
    this.out.clear()
    for (const [key, suggestion] of [...told, ...own]) this.out.set(key, suggestion)
  }

  /** The words that say he did not take something (LX.MISSED): his, a fact, and not the managing of a trade he is in. */
  private missedCues(): { spans: Span[]; cues: MissedCue[] } {
    const spans: Span[] = []
    /** The cues read, as tokens: what was not taken is read from their words (`notTaken`). */
    const cues: MissedCue[] = []
    this.toks.forEach((tok, i) => {
      const phrase = TRIGGERS.missed.find((parts) => parts.every((part, offset) => this.toks[i + offset]?.norm === part && this.toks[i + offset]!.sentence === tok.sentence))
      // A bare "miss" is as often longing as a trade not taken ("i miss trading the open").
      if (!phrase || (phrase.length === 1 && phrase[0] === 'miss') || (this.flags[i] ?? 0) & (CF | CFNEG | HYP | ALMOST | GENERAL)) return
      if (this.asked.some((span) => tok.from >= span.from && tok.to <= span.to)) return
      // "the copier missed eval 2": the copier missed, not he.
      if (this.clauseToks(i).some((other) => S.copier.has(other.norm))) return
      // "almost didn't take the MES short", "didn't pull the trigger until 6915.5": he took it after all.
      if (tookItAnyway(this.toks, i, phrase.length) !== 0) return
      // "missed my exit", "missed the target by 2 ticks", "never took partials": the managing of a trade he was in.
      if (managed(this.toks, this.hits, i, phrase.length) >= 0) return
      // "price missed my tp", "es skipped the fvg", "PA2 didnt take it", "one account passed on it": someone else, not he.
      if (notHis(this.toks, this.hits, i, phrase.length)) return
      // "didn't miss it", "not missing out": denied, unless the phrase carries its own "no" or "didn't".
      if ((this.flags[i] ?? 0) & NEG && !phrase.some((part) => NEG_WORDS.has(part))) return
      spans.push(this.span(i, i + phrase.length - 1))
      cues.push({ start: i, end: i + phrase.length - 1, trading: S.missedTrading.has(phrase.join(' ')), result: false })
    })
    return { spans, cues }
  }

  /** `Reading.letGo`: one of the cues is about the setup being told, and nothing says how a trade of his ended. */
  private saysThisOne(cues: readonly MissedCue[]): boolean {
    const ENDED = new Set<Field>(['exitPrice', 'exitTime', 'window', 'resultPoints', 'outcome', 'r', 'pnl'])
    if ([...this.out.values()].some((suggestion) => ENDED.has(suggestion.field))) return false
    if (this.toks.some((_, i) => TRIGGERS.letGoNotReal.some((parts) => parts.every((part, offset) => this.toks[i + offset]?.norm === part)))) return true
    const ends = (i: number): boolean => {
      const next = this.next(i)
      return !next || /[-–—,.:;!?(]/.test(next.gap) || S.letGoTail.has(next.norm) || (next.norm === 'in' && this.next(i, 2)?.norm === 'the' && this.next(i, 3)?.norm === 'end')
    }
    const said = (cue: MissedCue): string => this.toks.slice(cue.start, cue.end + 1).map((tok) => tok.norm).join(' ')
    // "had 7310 as my target, missed it": what he missed is part of a trade he is in.
    const ofATrade = (cue: MissedCue): boolean => this.sentenceToks(cue.start).some((tok) => tok.i < cue.start && (S.stopCues.has(tok.norm) || S.targetCues.has(tok.norm) || S.exitCues.has(tok.norm)))
    const own = cues.filter((cue) => {
      if (cue.trading && ends(cue.end)) return true
      if (/ it$/.test(said(cue)) && ends(cue.end)) return !ofATrade(cue)
      let end = cue.end
      if (S.letGoAlone.has(said(cue))) {
        if (this.next(end)?.norm === 'of') end++
        return (end === cue.end && ends(end)) || (['it', 'this', 'that'].includes(this.next(end)?.norm ?? '') && ends(end + 1))
      }
      if (S.letGoThe.has(this.next(end)?.norm ?? '')) end++
      // "missed this", "skipped the setup", "did not take it".
      if (S.letGoIt.has(this.next(end)?.norm ?? '')) end++
      return (end > cue.end || cue.trading) && S.letGoIt.has(this.toks[end]!.norm) && ends(end)
    })
    return own.length > 0 && this.namesNotTaken(own.map((cue) => ({ ...cue, trading: true })))
  }

  /**
   * Whether the words of a trade not taken say what it was (`NotTaken.setup`): a cue about trading
   * by itself ("didnt take it", "sat out"), or, in the words the cues cover (the cue, what its scope
   * reaches in its sentence, the result after "wouldve been"), a side, a market, one of his setups
   * or confluences, a trade, an entry or a move of the market, a price or a result. A session alone
   * says nothing of one ("missed lunch"), and neither does "long" in "long day".
   */
  namesNotTaken(cues: readonly MissedCue[]): boolean {
    // Words of a trade he is in or took, outside the not-taken words (LX.IN_TRADE): the cue is about that trade
    // ("missed the first entry, in on the retest", "took partials, missed the runner"), and no setup was let go.
    // His, and of a trade: "still in the short", "got in on the retest", never "price is still in the range", "we entered the fvg",
    // "got in late to the desk", "still holding cash".
    const off = (i: number): boolean => cues.some((cue) => i >= cue.start && i <= cue.end) || ((this.flags[i] ?? 0) & (MISSED | NEG | HYP | ALMOST | GENERAL)) !== 0
    const said = (i: number, words: readonly string[]): boolean => words.every((word, offset) => !off(i + offset) && this.toks[i + offset]?.norm === word && this.toks[i + offset]!.sentence === this.toks[i]!.sentence) && doneByHim(this.toks, i, words.length) && this.inTrade(i + words.length, words.join(' '))
    for (let i = 0; i < this.toks.length; i++) if (IN_TRADE.phrases.some((words) => said(i, words))) return false
    if (cues.some((cue) => cue.trading)) return true
    // The cues' sentences, and the sentence before one that points back across ("MES short 6915.5. Not taken.").
    const sentences = new Set(cues.flatMap((cue) => [this.toks[cue.start]!.sentence, this.toks[cue.start]!.sentence - 1]))
    const scope = new Set<number>()
    for (const cue of cues) {
      for (let i = cue.start; i <= cue.end; i++) scope.add(i)
      if (cue.result) for (let i = cue.end + 1; i < this.toks.length && this.toks[i]!.clause === this.toks[cue.end]!.clause; i++) scope.add(i)
    }
    this.toks.forEach((tok, i) => {
      if ((this.flags[i] ?? 0) & MISSED && sentences.has(tok.sentence)) scope.add(i)
    })
    for (const i of scope) {
      const tok = this.toks[i]!
      if (S.notTakenObjects.has(tok.norm)) return true
      if (this.hitAt(i, 'inst') || this.hitAt(i, 'instClass') || this.hitAt(i, 'setup') || this.hitAt(i, 'conf')) return true
      const side = this.hitAt(i, 'dir')
      if (side && !side.weak) {
        const before = this.prev(i)
        const after = this.next(i)
        if (!((tok.norm === 'long' || tok.norm === 'short') && ((after && S.notDirNext.has(after.norm)) || (before && S.notDirPrev.has(before.norm))))) return true
      }
      if (tok.kind === 'num') {
        const num = tok.num!
        if (num.kind === 'money' || num.kind === 'k' || num.kind === 'r' || num.kind === 'qty') return true
        const after = this.next(i)
        if (num.kind === 'plain' && (this.plausiblePrice(num.value) || (!!after && (S.pointNouns.has(after.norm) || S.tickNouns.has(after.norm))))) return true
      }
    }
    return false
  }

  /**
   * After words of a place he is in (LX.IN_TRADE.places), what follows at `j` is a trade's: nothing, "it", a side, a number, "at",
   * "on the retest", "the short", "my long" (LX.IN_TRADE.objects, .trade); never a range, a trend, cash or the desk (.not, "late to").
   */
  inTrade(j: number, phrase: string): boolean {
    if (!IN_TRADE.places.has(phrase)) return true
    const clause = this.toks[j - 1]!.clause
    const at = (k: number): Tok | null => (this.toks[k] && this.toks[k]!.clause === clause ? this.toks[k]! : null)
    const next = at(j)
    if (!next) return true
    if (IN_TRADE.not.has(next.norm) || (['late', 'early'].includes(next.norm) && at(j + 1)?.norm === 'to') || (['on', 'at', 'in'].includes(next.norm) && IN_TRADE.not.has(at(j + 1)?.norm ?? ''))) return false
    if (IN_TRADE.objects.has(next.norm) || next.kind === 'num' || this.hitAt(j, 'dir') || this.hitAt(j, 'inst')) return true
    if (!DETERMINERS.has(next.norm)) return false
    for (let k = j + 1; k <= j + 3 && at(k); k++) {
      if (IN_TRADE.not.has(at(k)!.norm) || this.hitAt(k, 'conf')) return false
      if (IN_TRADE.trade.has(at(k)!.norm) || this.hitAt(k, 'dir') || this.hitAt(k, 'inst')) return true
    }
    return false
  }

  /**
   * Every market and every side the words name, whatever is said of them (`Reading.named`). A market of his four, one that is
   * none of them ("watching gold", "YM looking heavy": LX.OTHER_MARKETS, by its own name) or an index that stands for one
   * ("spy", "qqq", "tech": LX.INDEX_MARKETS). A side is a strong word ("short", "longed"), "calls" or "puts", or a buy or a sell
   * said as a trade ("the buy at 6915.5", "the MES buy", "would buy here", "passed on buying MES"); never "bought" or "sold" (an
   * exit as often), a "buy stop", "long day", or the crowd ("faded the longs", "trapped shorts").
   */
  named(): Reading['named'] {
    const markets: string[] = []
    for (const hit of this.hits) if (hit.type === 'inst' && !markets.includes(hit.id)) markets.push(hit.id)
    for (const tok of this.toks) {
      // "watching gold", "spy looking heavy"; not "the silver bullet", a setup of his.
      const market = S.otherMarkets.has(tok.norm) ? tok.norm.toUpperCase() : LX.INDEX_MARKETS[tok.norm]
      if (market && !markets.includes(market) && !this.hits.some((hit) => hit.type !== 'inst' && hit.start <= tok.i && tok.i <= hit.end)) markets.push(market)
    }
    const sides: Array<'long' | 'short'> = []
    for (const { side } of this.sidesNamed()) if (!sides.includes(side)) sides.push(side)
    return { markets, sides }
  }

  /** Where the words name a side (`named`), and which. */
  sidesNamed(): Array<{ i: number; side: 'long' | 'short' }> {
    const out: Array<{ i: number; side: 'long' | 'short' }> = []
    for (const hit of this.hits) {
      if (hit.type !== 'dir' || this.taken.has(hit.start)) continue
      const tok = this.toks[hit.start]!
      const before = this.prev(hit.start)
      const after = this.next(hit.start)
      const side = hit.id === 'long' ? 'long' : 'short'
      if (hit.weak) {
        // "skipped the buy at 6915.5", "missed the MES buy", "would buy here", "passed on buying MES": a buy or a sell named as a trade.
        const noun = ['buy', 'sell', 'buys', 'sells'].includes(tok.norm) && !!before && (DETERMINERS.has(before.norm) || SIDE_VERB_LEADS.has(before.norm) || !!this.hitAt(before.i, 'inst'))
        const gerund = ['buying', 'selling'].includes(tok.norm) && !!before && ['on', 'of', 'about'].includes(before.norm)
        if ((noun || gerund) && !(after && ['stop', 'stops'].includes(after.norm))) out.push({ i: hit.start, side })
        continue
      }
      // "long day", "too long", "short term", "which is long for me": no side.
      if ((tok.norm === 'long' || tok.norm === 'short') && ((after && S.notDirNext.has(after.norm)) || (before && S.notDirPrev.has(before.norm)))) continue
      if ((tok.norm === 'long' || tok.norm === 'short') && before && ['is', 'was', 'felt', 'feels', 'seemed'].includes(before.norm) && after?.norm === 'for') continue
      // "faded the longs", "trapped shorts", "the longs got stopped out": the crowd, no side of his.
      if ((tok.norm === 'longs' || tok.norm === 'shorts') && before && CROWD_PREV.has(before.norm) && !(this.prev(hit.start, 2)?.kind === 'num')) continue
      out.push({ i: hit.start, side })
    }
    this.toks.forEach((tok, i) => {
      if (tok.norm === 'calls') out.push({ i, side: 'long' })
      if (tok.norm === 'puts') out.push({ i, side: 'short' })
    })
    return out
  }

  /**
   * Every side the words name is one he only watches, plans or nearly took (`Reading.looking`): "eyeing the MES short", "if MES
   * gets to 6915.5 I'll short", "almost shorted MES at 6915.5". Not a regret ("should have shorted higher": as often the trade
   * he is in), and not words with a side of his own beside it.
   */
  looking(): boolean {
    const sides = this.sidesNamed()
    return sides.length > 0 && sides.every(({ i }) => (this.mod(i) === 'hyp' && ((this.flags[i] ?? 0) & PLAN) !== 0) || this.mod(i) === 'almost')
  }

  /** Every side, price and market the words name stands in words that are not his, or not said to be (`Reading.others`). */
  notHis(): boolean {
    const said = [...this.sidesNamed().map(({ i }) => i), ...this.toks.filter((tok) => tok.num?.kind === 'plain' && this.plausiblePrice(tok.num.value)).map((tok) => tok.i), ...this.hits.filter((hit) => hit.type === 'outcome').map((hit) => hit.start)]
    // "Our mentor sold it", "the bot covered": what someone else did, with no side, price or result named at all.
    const did = said.length === 0 ? this.toks.filter((tok) => TRADED.has(tok.norm)).map((tok) => tok.i) : []
    if (did.length > 0 && did.every((i) => ((this.flags[i] ?? 0) & OTHER) !== 0)) return true
    if (said.length === 0) return this.flags.some((flags) => (flags & DOUBT) !== 0) || (this.toks.length > 0 && this.toks.some((tok, i) => tok.kind === 'num' && (this.flags[i]! & OTHER) !== 0) && !this.toks.some((tok, i) => tok.kind === 'num' && !(this.flags[i]! & OTHER)))
    return said.every((i) => ((this.flags[i] ?? 0) & (OTHER | DOUBT)) !== 0)
  }

  unplaced(): Span[] {
    for (const hit of this.hits) for (let i = hit.start; i <= hit.end; i++) this.placed.add(i)
    return this.toks.filter((tok) => tok.kind === 'num' && !this.placed.has(tok.i) && this.real(tok.i)).map((tok) => this.span(tok.i))
  }
}

/** In text order, with spans that overlap (or lie inside one another) made one. */
function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = []
  for (const span of [...spans].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = out[out.length - 1]
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to)
    else out.push({ ...span })
  }
  return out
}

function money(cents: number): string {
  const abs = Math.abs(cents)
  const text = abs % 100 === 0 ? (abs / 100).toLocaleString('en-US') : (abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${cents < 0 ? '-' : '+'}$${text}`
}

const FIELD_ORDER: Field[] = [
  'kind', 'missed', 'date', 'instrument', 'direction', 'bias', 'session', 'timeframe', 'setup', 'confluence', 'entryTime', 'exitTime', 'window', 'entryPrice', 'stopPrice', 'targetPrice',
  'exitPrice', 'stopDistance', 'contracts', 'accounts', 'leg', 'tradeCount', 'winners', 'losers', 'breakevens', 'outcome', 'r', 'resultPoints', 'pnl', 'risk', 'mindset', 'mistake', 'rule', 'rulesAll', 'newRule'
]

/** Characters of one trade's words that are read for its numbers. */
const READ_LENGTH = 30_000

/**
 * Read one paragraph (or a title line and paragraphs) into suggestions. Pure: the same text and context give the same reading.
 * Once he said he took it (`ReaderContext.taken`), words read as a setup not taken are read as his trade's ("missed the MES long
 * at 6915.50": MES, long, 6915.50); words that read otherwise read as they would without it ("took the MES short at 6915.50,
 * passed on the MNQ long at 21450 after" keeps the MNQ long out of his trade).
 *
 * His notes around a trade quoted in the text (quotedNotes.ts: the block "Add context with Q" puts
 * in its draft) are read as nothing: they are what he wrote in his notes then, not what he says of
 * this trade. They are blanked, so every span still points into the text as typed.
 */
export function readEntry(given: string, ctx: ReaderContext): Reading {
  // His words are kept to the last one (sanitize.ts); a trade is told in the first pages of them,
  // and reading a whole book for its numbers would hold the window up.
  const text = plainMinus(blankQuotedNotes(given.length > READ_LENGTH ? given.slice(0, READ_LENGTH) : given))
  if (ctx.taken) {
    const before = readOnce(text, { ...ctx, taken: false })
    if (!before.notTaken?.setup) return before
  }
  return readOnce(text, ctx)
}

function readOnce(text: string, ctx: ReaderContext): Reading {
  if (!/\p{L}|\d/u.test(text)) return { suggestions: [], unplaced: [], named: { markets: [], sides: [] } }
  const table = phraseTable(ctx)
  const toks = fixSlips(lex(text, ctx, table))
  segment(toks)
  outOf(toks)
  sameUnit(toks)
  const words = dayTokens(text, ctx.speller)
  const today = new Date(ctx.now)
  const fixes = readCorrections(text, { speller: ctx.speller, toks: words, day: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}` })
  const right = putRight(toks, fixes)
  const corrections = [...right, ...correct(toks)]
  const hits = matchPhrases(text, toks, table)
  for (const [first, second] of right) {
    const was = hits.filter((hit) => ['dir', 'inst'].includes(hit.type) && hit.start === first)
    const now = hits.find((hit) => ['dir', 'inst'].includes(hit.type) && hit.start === second)
    if (now) for (const hit of was) Object.assign(hit, { id: now.id, strong: now.strong, weak: now.weak })
  }
  const wordCorrections = correctWords(toks, hits)
  const read = new Read(text, toks, hits, ctx, words, fixes)
  for (const [, second] of wordCorrections) for (let i = second.start; i <= second.end; i++) read.takenBack.add(i)
  const timeframes = read.resolveTimeframes()
  read.resolveInstrument()
  read.resolveBias()
  read.collectDirection()
  read.readLabels()
  read.resolveNumbers(timeframes)
  read.leaveOtherTimes()
  read.resolveBareRisk()
  const evidence = read.evidence()
  read.resolveRun(evidence)
  read.resolveDirection()
  read.resolveSession()
  read.resolveSetup()
  read.resolveConfluences(timeframes)
  read.resolveDate()
  read.resolveTimes()
  read.resolveAccounts()
  read.resolveContracts()
  read.resolvePrices()
  read.resolveMoney()
  read.resolveResult(evidence)
  read.resultFromNumbers()
  read.resolvePercent()
  read.resolveMindset()
  read.resolveMistakes()
  read.resolveRegrets()
  read.resolveForced()
  read.resolveRules()
  read.resolveMissed()
  read.resolveNoTrade()
  // A number taken back and the one that replaced it: the words of both stand behind what was read.
  for (const [first, second] of corrections) {
    const was = read.span(first)
    for (const suggestion of read.out.values()) if (suggestion.spans.some((span) => span.from <= was.from && span.to >= was.to)) suggestion.spans = mergeSpans([...suggestion.spans, read.span(second)])
  }
  for (const [first, second] of wordCorrections) {
    const was = read.span(first.start, first.end)
    for (const suggestion of read.out.values()) if (suggestion.spans.some((span) => span.from <= was.from && span.to >= was.to)) suggestion.spans = mergeSpans([...suggestion.spans, read.span(second.start, second.end)])
  }
  const suggestions = [...read.out.values()].sort((a, b) => FIELD_ORDER.indexOf(a.field) - FIELD_ORDER.indexOf(b.field) || (a.spans[0]?.from ?? 0) - (b.spans[0]?.from ?? 0))
  const reading: Reading = { suggestions, unplaced: read.unplaced(), named: read.named() }
  if (read.otherMarket) reading.otherMarket = read.otherMarket.norm
  if (read.notTaken) reading.notTaken = read.notTaken
  if (read.looking()) reading.looking = true
  if (read.notHis()) reading.others = true
  if (read.letGo) reading.letGo = true
  if (read.passes.some((pass) => pass.market !== null)) reading.letGoMarket = true
  return reading
}

/** How the reader saw each word: for tests, and for a "why did it read that?" view. */
export function readTokens(text: string, ctx: ReaderContext): Array<{ text: string; norm: string; clause: number; modality: Modality; fuzzy: boolean }> {
  const table = phraseTable(ctx)
  const toks = fixSlips(lex(text, ctx, table))
  segment(toks)
  const flags = modalityFlags(toks, matchPhrases(text, toks, table), text)
  return toks.map((tok, i) => ({ text: tok.raw, norm: tok.norm, clause: tok.clause, modality: (flags[i] ?? 0) & GENERAL && !((flags[i] ?? 0) & (CF | CFNEG)) ? 'general' : modalityOfFlags(flags[i] ?? 0), fuzzy: tok.fuzzy }))
}

// ---------------------------------------------------------------- reading again after an edit

/** Where a field's value came from. Only "words" values follow the text when it is read again. */
export type Provenance = 'hand' | 'words' | 'default'

export interface ReaderState {
  /** Suggestion keys the trader dismissed: never offered again for this entry. */
  dismissed: string[]
  /** Suggestion keys now in the fields because the reader put them there (filled or accepted). */
  applied: string[]
}

export interface Reconciled {
  /** Put into the fields now (confident, the field is empty, a default, or held an older reading). */
  fill: Suggestion[]
  /** Offered: the trader accepts or dismisses. */
  ask: Suggestion[]
  /** Keys applied earlier whose words are gone from the text: their values are taken back out. */
  withdraw: string[]
  /** Already in the fields from an earlier reading, with fresh spans for the highlight. */
  kept: Suggestion[]
}

/** What tells a trade by itself, and what only says how one was (`resolveNoTrade`). */
const TELLS_ONE: ReadonlySet<Field> = new Set<Field>(['kind', 'missed', 'direction', 'entryPrice', 'exitPrice', 'resultPoints', 'entryTime', 'window', 'pnl', 'leg', 'r', 'outcome', 'tradeCount', 'winners', 'losers', 'breakevens'])
const SETUPS_TAKEN = set('took|taken|traded|played|hit|caught|executed|take|trading|done')
const PRICED: ReadonlySet<Field> = new Set<Field>(['entryPrice', 'exitPrice', 'pnl', 'leg', 'resultPoints', 'r', 'window'])
const COUNTS: ReadonlySet<Field> = new Set<Field>(['kind', 'outcome', 'tradeCount', 'winners', 'losers', 'breakevens'])
const SAYS_HOW: ReadonlySet<Field> = new Set<Field>(['stopPrice', 'targetPrice', 'stopDistance', 'exitTime', 'contracts', 'accounts', 'risk'])

const MULTI: ReadonlySet<Field> = new Set(['timeframe', 'confluence', 'mindset', 'mistake', 'rule', 'leg'])
const FIELDS: ReadonlySet<string> = new Set<Field>([
  'kind', 'missed', 'date', 'instrument', 'direction', 'bias', 'session', 'timeframe', 'setup', 'confluence',
  'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints', 'entryTime', 'exitTime', 'window',
  'contracts', 'accounts', 'leg', 'pnl', 'risk', 'r', 'outcome', 'tradeCount', 'winners', 'losers', 'breakevens',
  'mindset', 'mistake', 'rule', 'rulesAll', 'newRule'
])

/**
 * Merge a new reading with what the trader already did. `provenance` says, for each single-valued
 * field, where its present value came from; a field set by hand is never touched.
 */
export function reconcile(reading: Reading, state: ReaderState, provenance: Partial<Record<Field, Provenance>>): Reconciled {
  const dismissed = new Set(state.dismissed)
  const applied = new Set(state.applied)
  const result: Reconciled = { fill: [], ask: [], withdraw: [], kept: [] }
  const seen = new Set<string>()
  for (const suggestion of reading.suggestions) {
    seen.add(suggestion.key)
    if (applied.has(suggestion.key)) {
      result.kept.push(suggestion)
      continue
    }
    // One side of a choice was picked earlier: while the words still allow it, it is kept like any applied reading.
    const picked = suggestion.alternatives?.find((alternative) => applied.has(alternative.key))
    if (picked) {
      seen.add(picked.key)
      const field = picked.key.slice(0, picked.key.indexOf(':')) as Field
      result.kept.push({ key: picked.key, field: FIELDS.has(field) ? field : suggestion.field, value: picked.value, label: picked.label, confidence: suggestion.confidence, spans: suggestion.spans, why: suggestion.why })
      continue
    }
    if (dismissed.has(suggestion.key)) continue
    if (suggestion.alternatives && suggestion.alternatives.every((alternative) => dismissed.has(alternative.key))) continue
    if (!MULTI.has(suggestion.field) && provenance[suggestion.field] === 'hand') continue
    if (suggestion.confidence === 'high' && !suggestion.alternatives) result.fill.push(suggestion)
    else result.ask.push(suggestion)
  }
  for (const key of applied) if (!seen.has(key)) result.withdraw.push(key)
  return result
}
