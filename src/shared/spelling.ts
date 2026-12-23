/**
 * The app's own spelling checker: offline, and aware of trading notes. It decides which words
 * are underlined, what a misspelled word becomes when autocorrected (by Organize, and as it is
 * typed when the checker is certain), and what is suggested on right-click.
 *
 * Never underlined and never changed: numbers, prices ($500, 6,123.25), times (9:30, 10am),
 * percentages, timeframes and R multiples (5m, 4H, +2R), tickers (ES1!), web addresses and
 * emails, ALL-CAPS acronyms of 2 to 6 letters, words with a capital inside (TradingView), the
 * user's own words, a hyphenated word that is a known word without its hyphens (intra-day),
 * a common name (names.ts: tyler, chicago, chatgpt), a word with its last g left off (waitin),
 * and a capitalised word in the middle of a sentence that the word list does not know (a name).
 * Trading terms are never underlined either; autocorrect only writes them in their usual form
 * (fvg -> FVG).
 */
import { Dictionary, editDistance, parseWordList } from './dictionary'
import { isDoubtfulName, KNOWN_NAMES } from './names'
import { AMBIGUOUS_TERMS, CANONICAL_TERMS, CASUAL_WORD_SET, CASUAL_WORDS, lookupTerm, SESSION_NEIGHBOURS, TRADING_WORD_SET, TRADING_WORDS } from './tradingTerms'
import { ABBREVIATIONS, ENGLISH_EXTRAS, WORD_FIXES } from './wordFixes'

// ---------------------------------------------------------------- letter case

const UPPER = /\p{Lu}/u
const LOWER = /\p{Ll}/u
const LETTER = /\p{L}/u

export function letterCount(word: string): number {
  let count = 0
  for (const ch of word) if (LETTER.test(ch)) count++
  return count
}

/** Every letter is a capital ("FVG", "DONT"). */
export function isAllCaps(word: string): boolean {
  return UPPER.test(word) && !LOWER.test(word)
}

/** A capital first, then only small letters ("London", "Dont"). */
export function isCapitalised(word: string): boolean {
  const first = word.charAt(0)
  return UPPER.test(first) && !UPPER.test(word.slice(1)) && LOWER.test(word.slice(1))
}

/** A capital after the first letter, with small letters too: TradingView, iPhone, McDonald. */
export function hasInnerCapital(word: string): boolean {
  return UPPER.test(word.slice(1)) && LOWER.test(word)
}

export function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

/**
 * Write `replacement` with the letter case `original` was typed in: "Dont" -> "Don't",
 * "DISPLACMENT" -> "DISPLACEMENT". A replacement with capitals of its own (London, I'm, FVG)
 * keeps them.
 */
export function matchCase(original: string, replacement: string): string {
  if (isAllCaps(original) && letterCount(original) > 1) return replacement.toUpperCase()
  if (UPPER.test(replacement)) return replacement
  if (UPPER.test(original.charAt(0))) return capitalise(replacement)
  return replacement
}

// ---------------------------------------------------------------- words in text

export type TokenKind = 'word' | 'protected' | 'rmultiple'

export interface Token {
  /** Position of the word itself in the text, without punctuation around it. */
  from: number
  to: number
  text: string
  kind: TokenKind
  /** First in the text, after . ! ? or a line break, or the first word after a log time stamp. */
  sentenceStart: boolean
  /** Which sentence of the text it is in, counting from 0. */
  sentence: number
  /** Part of a hyphenated word (re-entered): each part is checked on its own. */
  hyphenPart: boolean
}

const URL_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+$/i
const DOMAIN_RE = /^[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|co|ai|app|dev|gov|edu|uk|us|me|tv|gg|xyz|info|ly)(?:[/:?#]\S*)?$/i
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i
const TICKER_RE = /^[A-Za-z]{1,6}\d{1,2}!$/
const LEAD_PUNCT = /^[("'“‘[{<*_¿¡,;:.!?…—–]+/
const TRAIL_PUNCT = /[)"'”’\]}>.,;:!?…*_]+$/
const R_MULTIPLE_RE = /^[+\-−]?\d+(?:[.,]\d+)?[rR]$/
const DOTTED_ABBREVIATION = /^(?:\p{L}\.){1,4}\p{L}?$/u
/** Marks inside a word that make it something else than a plain word: "level(s)", "sweep+ifvg", "a_b". */
const CODE_LIKE = /[_=#@\\<>|~^`{}()[\]*$%&+]/
/** A log line's time stamp ("09:31:05") or any clock time. */
export const TIME_RE = /^\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?$/i
const CHUNK_RE = /[^\s￼]+/g

/** Shorthand and trading terms that contain a digit ("b4", "po3", "tp1"): words, not numbers. */
const DIGIT_WORDS = new Set([...WORD_FIXES.keys(), ...CANONICAL_TERMS.map((t) => t.toLowerCase())].filter((w) => /\d/.test(w)))

function isSentenceGap(gap: string, previous: Token | null, previousIsLineStart: boolean): boolean {
  if (!previous) return true
  if (gap.includes('\n')) return true
  // A log line, "09:31:05 — text": the text after the stamp starts a statement.
  if (previousIsLineStart && previous.kind === 'protected' && TIME_RE.test(previous.text) && /^\s*[—–-]\s*$/.test(gap)) return true
  const plain = gap.replace(/\.{2,}|…/g, '')
  if (!/[.!?]/.test(plain)) return false
  if (ABBREVIATIONS.has(previous.text.toLowerCase()) && plain.trimStart().startsWith('.')) return false
  return true
}

/**
 * Split text into the words a spelling checker looks at. Everything that is not a plain word
 * (a price, a time, a web address, "+2R") comes back as a protected token, so sentences and
 * neighbours can still be worked out around it.
 */
export function tokenize(text: string, isKnownWhole: (word: string) => boolean = () => false): Token[] {
  const tokens: Token[] = []
  let sentence = -1
  let lineStartIndex = 0
  const push = (from: number, to: number, kind: TokenKind, hyphenPart = false): void => {
    const previous = tokens[tokens.length - 1] ?? null
    const gap = text.slice(previous ? previous.to : 0, from)
    if (!previous || gap.includes('\n')) lineStartIndex = tokens.length
    const previousIsLineStart = previous !== null && tokens.length - 1 === lineStartIndex
    const sentenceStart = isSentenceGap(gap, previous, previousIsLineStart)
    if (sentenceStart) sentence++
    tokens.push({ from, to, text: text.slice(from, to), kind, sentenceStart, sentence: Math.max(0, sentence), hyphenPart })
  }

  for (const match of text.matchAll(CHUNK_RE)) {
    const raw = match[0]
    const start = match.index
    const lead = LEAD_PUNCT.exec(raw)?.[0].length ?? 0
    const afterLead = raw.slice(lead)
    if (URL_RE.test(afterLead) || EMAIL_RE.test(afterLead.replace(TRAIL_PUNCT, '')) || DOMAIN_RE.test(afterLead.replace(TRAIL_PUNCT, ''))) {
      const core = afterLead.replace(/[).,;:!?'"”’\]]+$/, '')
      push(start + lead, start + lead + core.length, 'protected')
      continue
    }
    let trail = TRAIL_PUNCT.exec(afterLead)?.[0].length ?? 0
    let core = afterLead.slice(0, afterLead.length - trail)
    // "ES1!" keeps its "!".
    if (trail > 0 && afterLead[core.length] === '!' && TICKER_RE.test(`${core}!`)) {
      core += '!'
      trail--
    }
    if (!core) continue
    const from = start + lead
    const lower = core.toLowerCase()
    if (/\d/.test(core)) {
      if (DIGIT_WORDS.has(lower)) push(from, from + core.length, 'word')
      else push(from, from + core.length, R_MULTIPLE_RE.test(core) ? 'rmultiple' : 'protected')
      continue
    }
    if (!LETTER.test(core) || CODE_LIKE.test(core.replace(/^&|&$/g, '')) || DOTTED_ABBREVIATION.test(core)) {
      if (LETTER.test(core)) push(from, from + core.length, 'protected')
      continue
    }
    splitWord(core, from, WORD_FIXES.has(lower), isKnownWhole, push)
  }
  return tokens
}

function splitWord(core: string, from: number, whole: boolean, isKnownWhole: (word: string) => boolean, push: (from: number, to: number, kind: TokenKind, hyphenPart?: boolean) => void): void {
  if (whole) return push(from, from + core.length, 'word')
  // "long/short", "time.then": each side is a word of its own.
  const separator = /[/.]/.exec(core)
  if (separator) {
    let offset = 0
    for (const part of core.split(/[/.]/)) {
      if (part && LETTER.test(part)) splitWord(part, from + offset, WORD_FIXES.has(part.toLowerCase()), isKnownWhole, push)
      offset += part.length + 1
    }
    return
  }
  if (core.includes('-') && !isKnownWhole(core)) {
    let offset = 0
    for (const part of core.split('-')) {
      if (part && LETTER.test(part)) push(from + offset, from + offset + part.length, 'word', true)
      offset += part.length + 1
    }
    return
  }
  push(from, from + core.length, 'word')
}

// ---------------------------------------------------------------- the checker

/** What the checker knows about where a word stands. */
export interface WordContext {
  sentenceStart: boolean
  /** The sentence mentions a price, a time, a timeframe or another trading term. */
  marketSentence: boolean
  /** The words right before and after it (lower case), when only spaces separate them. */
  previous: string | null
  next: string | null
}

export const NO_CONTEXT: WordContext = { sentenceStart: false, marketSentence: false, previous: null, next: null }

/** Words that make a sentence about the market, besides the trading terms. */
const MARKET_WORDS = new Set(['entry', 'entered', 'stop', 'stopped', 'target', 'liquidity', 'sweep', 'swept', 'displacement', 'bullish', 'bearish', 'long', 'short', 'killzone', 'killzones', 'session', 'premarket', 'imbalance', 'structure', 'futures', 'contracts', 'trade', 'traded', 'scalp', 'chart', 'candle'])
const AMBIGUOUS = new Set(AMBIGUOUS_TERMS.flatMap((t) => [t.toLowerCase(), `${t.toLowerCase()}s`]))
/** The codes among them that are also names or titles: Val, Dom, Vi, Dr, Mt. */
const NAME_CODES = new Set(['val', 'vals', 'dom', 'doms', 'vi', 'dr', 'drs', 'mt', 'mts'])
const PRICE_RE = /^[+\-−]?\$?\d{1,3}(?:[,.\s]\d{3})*(?:\.\d+)?$|^[+\-−]?\$?\d{3,}(?:\.\d+)?$/
const TIMEFRAME_RE = /^\d{1,3}(?:s|m|min|h|hr|d|w|mo)$|^[mhdw]\d{1,3}$/i

const POSSESSIVE_RE = /^(.+?)(['’]s)$/

/**
 * The American spelling of a British one ("colour" -> "color", "realised" -> "realized",
 * "analysed" -> "analyzed", "centre" -> "center", "travelled" -> "traveled", "grey" -> "gray"),
 * when `isWord` knows it; otherwise null. The word list is American, and a correct
 * British spelling is neither underlined nor changed.
 */
export function americanSpelling(lower: string, isWord: (word: string) => boolean): string | null {
  const special = BRITISH_WORDS.get(lower)
  if (special) return isWord(special) ? special : null
  const tries = [
    lower.replace(/(?<=^[a-z]{2,})our(?=$|s$|ed$|ing$|ite$|ites$|ful$|fully$|able$|ably$|er$|ers$|less$|hood$|hoods$|ism$)/, 'or'),
    lower.replace(/(?<=^[a-z]{3,})is(?=e$|es$|ed$|ing$|ation$|ations$|er$|ers$|able$)/, 'iz'),
    lower.replace(/(?<=^[a-z]{3,})ys(?=e$|es$|ed$|ing$|er$|ers$)/, 'yz'),
    lower.replace(/(?<=^[a-z]{2,}[tb])re(?=$|s$)/, 'er'),
    lower.replace(/(?<=^[a-z]{3,}[aeiou])ll(?=ed$|ing$|er$|ers$)/, 'l'),
    lower.replace(/(?<=^[a-z]{3,})ogue(?=$|s$)/, 'og')
  ]
  for (const american of tries) if (american !== lower && isWord(american)) return american
  return null
}

/** British spellings that no rule covers. */
const BRITISH_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    grey: 'gray', greys: 'grays', mum: 'mom', mums: 'moms', practise: 'practice', practised: 'practiced', practising: 'practicing',
    programme: 'program', programmes: 'programs', tyre: 'tire', tyres: 'tires', cheque: 'check', cheques: 'checks', maths: 'math',
    whilst: 'while', learnt: 'learned', spelt: 'spelled', dreamt: 'dreamed', burnt: 'burned', aeroplane: 'airplane',
    judgement: 'judgment', ageing: 'aging', fulfil: 'fulfill', skilful: 'skillful', jewellery: 'jewelry', storey: 'story',
    defence: 'defense', offence: 'offense', licence: 'license', pretence: 'pretense'
  })
)

/** QWERTY key positions, for "a neighbouring key was hit". */
const KEY_POSITIONS: ReadonlyMap<string, [number, number]> = (() => {
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']
  const offsets = [0, 0.25, 0.75]
  const map = new Map<string, [number, number]>()
  rows.forEach((row, r) => [...row].forEach((ch, c) => map.set(ch, [c + offsets[r]!, r])))
  return map
})()

function adjacentKeys(a: string, b: string): boolean {
  const p = KEY_POSITIONS.get(a)
  const q = KEY_POSITIONS.get(b)
  if (!p || !q) return false
  return Math.hypot(p[0] - q[0], p[1] - q[1]) <= 1.3
}

/**
 * How likely a one-edit slip is, lower being likelier: two neighbours swapped, a letter left
 * out, or a doubled letter (1); a neighbouring key, or any other extra letter (2); any other
 * wrong letter (3). Left-out letters are the commonest typing slip ("enterd" is "entered",
 * not "enters").
 */
export function slipCost(typed: string, word: string): number {
  const a = typed.toLowerCase()
  const b = word.toLowerCase()
  if (a.length === b.length) {
    const diff: number[] = []
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i)
    if (diff.length === 2 && diff[1] === diff[0]! + 1 && a[diff[0]!] === b[diff[1]!] && a[diff[1]!] === b[diff[0]!]) return 1
    if (diff.length === 1) return adjacentKeys(a[diff[0]!]!, b[diff[0]!]!) ? 2 : 3
    return 4
  }
  const [longer, shorter] = a.length > b.length ? [a, b] : [b, a]
  if (longer.length - shorter.length !== 1) return 4
  let i = 0
  while (i < shorter.length && longer[i] === shorter[i]) i++
  if (longer.slice(i + 1) !== shorter.slice(i)) return 4
  const extra = longer[i]
  const doubled = extra === longer[i - 1] || extra === longer[i + 1]
  // The typed word is the shorter one: a letter was left out.
  if (doubled || a.length < b.length) return 1
  return 2
}

/** Two neighbouring letters swapped, nothing else: "lnog" / "long". */
export function isSwap(typed: string, word: string): boolean {
  if (typed.length !== word.length) return false
  const diff: number[] = []
  for (let i = 0; i < typed.length; i++) if (typed[i] !== word[i]) diff.push(i)
  return diff.length === 2 && diff[1] === diff[0]! + 1 && typed[diff[0]!] === word[diff[1]!] && typed[diff[1]!] === word[diff[0]!]
}

const ENDINGS = ['s', 'es', 'd', 'ed', 'ing', 'er', 'ers', 'ly']

/** A word with each common ending it could have taken away (a "-d" only after an "e": traded, not enterd). */
function stems(word: string): string[] {
  const out = [word]
  for (const ending of ENDINGS) {
    if (!word.endsWith(ending) || word.length - ending.length < 3) continue
    const stem = word.slice(0, -ending.length)
    if (ending === 'd' && !stem.endsWith('e')) continue
    out.push(stem)
  }
  return out
}

/**
 * The two words are one word with different endings ("overtrade" / "overtraded", "scalps" /
 * "scalped"): a typed word like that is most likely a real word the list lacks.
 */
export function isInflectionOf(a: string, b: string): boolean {
  const fromA = new Set(stems(a))
  return stems(b).some((stem) => fromA.has(stem))
}

/**
 * The right ways to put an ending on a word: "opportunity" + "s" is "opportunities", "trade" +
 * "ing" is "trading", "stop" + "ed" is "stopped" (or "stoped" as in "visited": both are kept).
 */
function withEnding(stem: string, ending: string): string[] {
  const consonantY = /[^aeiou]y$/.test(stem)
  if (ending === 's' || ending === 'es') return consonantY ? [`${stem.slice(0, -1)}ies`] : /(?:s|x|z|ch|sh|o)$/.test(stem) ? [`${stem}es`, `${stem}s`] : [`${stem}s`]
  if (ending === 'ly') return consonantY ? [`${stem.slice(0, -1)}ily`] : stem.endsWith('le') ? [`${stem.slice(0, -1)}y`] : [`${stem}ly`]
  const rest = ending === 'd' ? 'ed' : ending
  if (rest === 'ing' && stem.endsWith('ie')) return [`${stem.slice(0, -2)}ying`]
  if (stem.endsWith('e')) return [rest === 'ing' && /[eoy]e$/.test(stem) ? `${stem}ing` : `${stem.slice(0, -1)}${rest}`]
  if (consonantY && rest !== 'ing') return [`${stem.slice(0, -1)}i${rest}`]
  const forms = [`${stem}${rest}`]
  if (/[^aeiou][aeiou][bdgklmnprtvz]$/.test(stem)) forms.push(`${stem}${stem.slice(-1)}${rest}`)
  return forms
}

/**
 * A word's consonant skeleton after a light normalisation of how it sounds: "opportunity",
 * "opertunaty" and "oprtunaty" all come to "oprtnt". A badly misspelled word usually keeps the
 * skeleton of the word that was meant.
 */
export function shapeKey(word: string): string {
  const sounds = word
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/dge/g, 'j')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/z/g, 's')
    .replace(/x/g, 'ks')
    .replace(/(.)\1+/g, '$1')
  const lead = /^[aeiou]/.test(sounds) ? sounds.charAt(0) : ''
  return lead + sounds.slice(lead.length).replace(/[aeiouy]/g, '')
}

/**
 * The typed word's skeleton is the word's, in order, with letters perhaps left out: it has the
 * word's vowels wrong or lacks some of its letters (opertunity, opptunity -> opportunity), not
 * other consonants of its own (chatgpt is not catgut, linkedin is not linked).
 */
function keepsSkeleton(typed: string, word: string): boolean {
  const own = shapeKey(typed)
  let found = 0
  for (const sound of shapeKey(word)) if (sound === own[found]) found++
  return found === own.length
}

interface Candidate {
  word: string
  distance: number
  boosted: boolean
  level: number
  cost: number
}

/** The word a misspelling most likely stands for. `sure`: enough so to write it into his text. */
interface Guess {
  word: string
  sure: boolean
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return a.distance - b.distance || Number(b.boosted) - Number(a.boosted) || a.level - b.level || a.cost - b.cost
}

/**
 * Build the dictionary from the bundled word lists (src/shared/words: the English list, then
 * the trading vocabulary), plus what the lists leave out: names of days and months,
 * contractions, and the trading terms.
 */
export function buildDictionary(...wordLists: string[]): Dictionary {
  const dictionary = new Dictionary()
  for (const list of wordLists) parseWordList(list, dictionary)
  return addSpellingExtras(dictionary)
}

/** Words up to this commonness level are everyday English. */
const COMMON_LEVEL = 35
/** Words up to this level (the list's 10 and 20) are the core of everyday English. */
const CORE_LEVEL = 20
/** In the dictionary (ENGLISH_EXTRAS) only as the first part of a hyphenated word: pre-market, un-filled, co-pilot. */
const HYPHEN_STARTS = new Set(['pre', 'un', 'co'])

/** Word starts that make a new word of a known one: "re" + "watched", "back" + "test". */
const PREFIXES = ['re', 'pre', 'over', 'under', 'non', 'mis', 'un', 'back', 'out', 'fore', 'sub', 'super', 'semi', 'anti', 'counter', 'cross', 'inter', 'post', 'self', 'multi', 'mid', 'up', 'down']
/** Endings a known word takes: "journal" + "ing", "stop" + "ed". */
const SUFFIXES = new Set(['s', 'es', 'd', 'ed', 'ing', 'er', 'ers', 'ly'])

/** Is `rest` an ending, possibly after the last letter of `stem` doubled ("stop" + "ped")? */
function isEnding(stem: string, rest: string): boolean {
  if (SUFFIXES.has(rest)) return true
  return rest.length >= 2 && rest.charAt(0) === stem.charAt(stem.length - 1) && SUFFIXES.has(rest.slice(1))
}

/** What the English list leaves out, added to a dictionary read from it. */
export function addSpellingExtras(dictionary: Dictionary): Dictionary {
  for (const word of ENGLISH_EXTRAS) dictionary.add(word, word.includes("'") ? 10 : 20)
  for (const word of TRADING_WORDS) dictionary.add(word, 35)
  for (const term of CANONICAL_TERMS) if (!/\d/.test(term)) dictionary.add(term, 40)
  for (const word of CASUAL_WORDS) dictionary.add(word, 60)
  return dictionary
}

export class Speller {
  private readonly user: Set<string>
  private readonly userList: string[]
  private readonly guesses = new Map<string, Guess | null>()
  private readonly searches = new Map<string, Candidate[]>()

  constructor(
    readonly dictionary: Dictionary | null,
    userWords: Iterable<string> = []
  ) {
    this.userList = [...userWords]
    this.user = new Set(this.userList.map((word) => word.toLowerCase()))
  }

  /** False until the word list has loaded: nothing is underlined or corrected before that. */
  get ready(): boolean {
    return this.dictionary !== null
  }

  isUserWord(word: string): boolean {
    return this.user.has(word.toLowerCase())
  }

  /** A hyphenated word the dictionary knows as a whole ("x-ray"), or as one word without its hyphens ("intra-day"). */
  knowsWhole = (word: string): boolean => this.dictionary?.level(word) !== undefined || lookupTerm(word) !== null || this.knowsJoined(word.toLowerCase())

  /** A word the checker knows (lower case): in the list, a trading term, shorthand or the user's. */
  private knows = (lower: string): boolean => this.dictionary?.level(lower) !== undefined || lookupTerm(lower) !== null || CASUAL_WORD_SET.has(lower) || this.user.has(lower)

  /**
   * A common name or brand the word list does not hold (names.ts), as it is written; null for a
   * name one slip from a trading word (marco, trent), which stays doubtful.
   */
  private nameOf(lower: string): string | null {
    const name = KNOWN_NAMES.get(lower)
    return name === undefined || isDoubtfulName(lower) ? null : name
  }

  /** A word said without its last g, "waitin", "holdin": how it is said, not a slip. */
  private dropsG(lower: string): boolean {
    return lower.length >= 4 && /[a-z]{2}in$/.test(lower) && this.dictionary?.level(`${lower}g`) !== undefined
  }

  /** Known as a part of a longer word. Two or three letters of shorthand (res, dev, cos) are not: "resarch" is one word misspelled. */
  private isPart = (lower: string): boolean => this.dictionary?.level(lower) !== undefined || lookupTerm(lower) !== null || this.user.has(lower) || (lower.length >= 4 && CASUAL_WORD_SET.has(lower))

  /** A hyphenated word that is a known word with its hyphens taken out: "intra-day", "pre-market", "e-mini". */
  private knowsJoined(lower: string): boolean {
    return /^\p{L}[\p{L}'’]*(?:-\p{L}[\p{L}'’]*)+$/u.test(lower) && this.knows(lower.replace(/-/g, ''))
  }

  /** A correct British spelling of a word the list has in its American spelling. */
  private isBritish(lower: string): boolean {
    return this.dictionary !== null && americanSpelling(lower, (word) => this.dictionary!.level(word) !== undefined) !== null
  }

  /**
   * The ways a word is made of known parts: a prefix and a word ("re" + "watched"), two words
   * ("fake" + "out", "back" + "test"), or a word and an ending ("journal" + "ing"). Such a word
   * is most likely meant as typed even when the list lacks it.
   */
  private compoundSplits(lower: string): Array<{ head: string; tail: string; prefix: boolean }> {
    const out: Array<{ head: string; tail: string; prefix: boolean }> = []
    for (let i = 2; i <= lower.length - 1; i++) {
      const head = lower.slice(0, i)
      const tail = lower.slice(i)
      const prefix = PREFIXES.includes(head)
      if (prefix && tail.length >= 3 && this.isPart(tail)) out.push({ head, tail, prefix })
      else if (head.length >= 3 && this.isPart(head) && ((tail.length >= 3 && this.isPart(tail)) || SUFFIXES.has(tail))) out.push({ head, tail, prefix: false })
    }
    return out
  }

  /**
   * May a word made of known parts be corrected to `word`? Only when the correction keeps the
   * first part and changes no more than its ending: "enterring" -> "entering", "stoped" ->
   * "stopped", "transfering" -> "transferring", but never "journaling" -> "journalist",
   * "backtest" -> "backrest" or "rewatched" -> "reached".
   */
  private keepsParts(lower: string, word: string): boolean {
    const splits = this.compoundSplits(lower)
    if (splits.length === 0) return true
    const target = word.toLowerCase()
    return splits.some(({ head, prefix }) => {
      if (prefix) return false
      const stems = [head, ...(head.endsWith('e') ? [head.slice(0, -1)] : []), ...(head.endsWith('y') ? [`${head.slice(0, -1)}i`] : [])]
      return stems.some((stem) => target.startsWith(stem) && isEnding(stem, target.slice(stem.length)))
    })
  }

  /** Is this word fine as typed? */
  check(word: string, context: WordContext = NO_CONTEXT): boolean {
    if (!this.dictionary || !LETTER.test(word)) return true
    if (word.includes('’')) return this.check(word.replace(/’/g, "'"), context)
    const lower = word.toLowerCase()
    if (this.user.has(lower) || lookupTerm(word)) return true
    if (WORD_FIXES.has(lower)) return isAllCaps(word) && letterCount(word) <= 6
    const possessive = POSSESSIVE_RE.exec(word)
    if (possessive) return this.check(possessive[1]!, context)
    if (CASUAL_WORD_SET.has(lower)) return true
    if (isAllCaps(word) && letterCount(word) <= 6) return true
    if (hasInnerCapital(word)) return true
    if (lower === 'i') return word === 'I'
    const form = this.dictionary.form(lower)
    if (form !== undefined) return form === lower || word === form || isAllCaps(word)
    if (this.knowsJoined(lower) || this.isBritish(lower) || this.nameOf(lower) !== null || this.dropsG(lower)) return true
    // Not a known word. A capitalised one mid-sentence is a name; at the start of a sentence
    // it is only flagged when it is clearly a misspelling ("Imapatient").
    if (isCapitalised(word) && !context.sentenceStart) return true
    if (isCapitalised(word) || isAllCaps(word)) return this.fix(word, context) === null
    return false
  }

  /**
   * A word said without its last g, with it: "waitin" is waiting. What he wrote stays (`fix` leaves
   * it); this is for whoever reads it. Null for any other word, and for a name ("Rollin said").
   */
  withG(word: string, context: WordContext = NO_CONTEXT): string | null {
    const lower = word.toLowerCase()
    if (!this.dropsG(lower) || this.dictionary?.level(lower) !== undefined || this.user.has(lower) || lookupTerm(word) || CASUAL_WORD_SET.has(lower) || KNOWN_NAMES.has(lower)) return null
    if ((isCapitalised(word) && !context.sentenceStart) || (isAllCaps(word) && letterCount(word) <= 6)) return null
    return `${lower}g`
  }

  /**
   * What autocorrect writes instead of `word`, or null to leave it as it is. Only what is sure is
   * written; whoever only reads his words says which ones it goes by (`goesBy`) and is told those
   * on a likely guess too: "overiszed" is oversized to the trade reader, which knows that mistake.
   */
  fix(word: string, context: WordContext = NO_CONTEXT, goesBy?: (word: string) => boolean): string | null {
    if (!LETTER.test(word)) return null
    // Typed with a curly apostrophe: looked up with a straight one, written back curly.
    if (word.includes('’')) return this.fix(word.replace(/’/g, "'"), context, goesBy)?.replace(/'/g, '’') ?? null
    const lower = word.toLowerCase()
    if (this.user.has(lower)) return null
    const term = lookupTerm(word)
    if (term) {
      if (isAllCaps(word) && letterCount(word) > 1) return null
      if (term.canonical === word) return null
      // A code that is also a word or a name stays as typed outside a market sentence, and one
      // that is also a name stays so capitalised in the middle of a sentence ("Val said", "Dom
      // was right"); any other gets its capitals there ("long Es at 6100" is ES).
      if (AMBIGUOUS.has(lower) && (!this.ambiguousIsTerm(lower, context) || (NAME_CODES.has(lower) && isCapitalised(word) && !context.sentenceStart))) return null
      return term.canonical
    }
    if (isAllCaps(word) && letterCount(word) <= 6) return null
    const fixed = WORD_FIXES.get(lower)
    if (fixed) return matchCase(word, fixed)
    const possessive = POSSESSIVE_RE.exec(word)
    if (possessive) {
      const base = this.fix(possessive[1]!, context, goesBy)
      return base === null ? null : `${base}${possessive[2]}`
    }
    if (CASUAL_WORD_SET.has(lower)) return null
    if (lower === 'i') return word === 'I' ? null : 'I'
    if (hasInnerCapital(word) || !this.dictionary) return null
    const form = this.dictionary.form(lower)
    if (form !== undefined) return form === lower || word === form || isAllCaps(word) ? null : form
    if (this.knowsJoined(lower) || this.isBritish(lower) || this.dropsG(lower)) return null
    const name = this.nameOf(lower)
    if (name !== null) return name === word || isAllCaps(word) ? null : name
    if (KNOWN_NAMES.has(lower)) return null
    if (isCapitalised(word) && !context.sentenceStart) return null
    if (letterCount(word) <= 2) return null
    const guess = this.guess(lower)
    return guess !== null && (guess.sure || goesBy?.(guess.word)) ? matchCase(word, guess.word) : null
  }

  /**
   * What autocorrect writes while he types, or null: only what is certain, so far stricter than
   * `fix`. The rest of the sentence is not typed yet and nothing is checked afterwards, so a
   * code that is also a word (am, es, ob) is never changed, and neither is a name, a word with
   * a digit or a capital inside, or one of his own words (a fix he took back is one).
   * Certain are: the fixed lists (teh, dont, bc), a lone i, the usual form of a known word or
   * trading term (london -> London, fvg -> FVG), and a misspelling of five letters or more that
   * is one word, of the same first letter, closer than every other candidate (two edits away
   * only for six letters or more, and only with the word's skeleton: `keepsSkeleton`), neither
   * the word with another ending nor made of known parts, and only into a word that may be
   * written on a guess (`isSafeGuess`). A badly misspelled word is fixed by the distance-3 rule
   * of `fix`. At the start of a sentence a capitalised word the list lacks is a name as often as
   * a slip (Tyler, Steven): only a core trading word is written in its place there.
   */
  sureFix(word: string, context: WordContext = NO_CONTEXT): string | null {
    if (!LETTER.test(word) || /\d/.test(word)) return null
    if (word.includes('’')) return this.sureFix(word.replace(/’/g, "'"), context)?.replace(/'/g, '’') ?? null
    const lower = word.toLowerCase()
    if (this.user.has(lower) || AMBIGUOUS.has(lower) || hasInnerCapital(word)) return null
    if ((isAllCaps(word) && letterCount(word) <= 6) || (isCapitalised(word) && !context.sentenceStart)) return null
    const possessive = POSSESSIVE_RE.exec(word)
    if (possessive) {
      const base = this.sureFix(possessive[1]!, context)
      return base === null ? null : `${base}${possessive[2]}`
    }
    if (lookupTerm(word) || WORD_FIXES.has(lower) || lower === 'i' || this.dictionary?.level(lower) !== undefined) return this.fix(word, context)
    if (!this.dictionary || CASUAL_WORD_SET.has(lower) || this.knowsJoined(lower) || this.isBritish(lower) || letterCount(word) < 5) return null
    if (KNOWN_NAMES.has(lower) || this.dropsG(lower)) return null
    const guess = this.sureGuess(lower)
    if (guess === null || (isCapitalised(word) && !TRADING_WORD_SET.has(guess))) return null
    return matchCase(word, guess)
  }

  private sureGuess(lower: string): string | null {
    const candidates = this.candidates(lower, 2)
    const [best, second] = candidates
    if (!best) return this.farGuess(lower)
    if ((second && second.distance <= best.distance) || (best.distance === 2 && (letterCount(lower) < 6 || !keepsSkeleton(lower, best.word)))) return null
    if (best.word.charAt(0).toLowerCase() !== lower.charAt(0)) return null
    if (isInflectionOf(lower, best.word.toLowerCase()) || this.compoundSplits(lower).length > 0) return null
    return this.isSafeGuess(best.word) ? best.word : null
  }

  /**
   * May a guess that nothing around it confirms (as he types, or three edits away) write `word`?
   * Only an everyday word or a core trading word, in lower case: a word the list lacks is as
   * often a name or a brand as a slip, and a rare or capitalised word is no safer a guess
   * (tyler is not tiler, brittany is not Britain, madeleine is not midline). His own words are
   * not in the list, so a misspelling he kept is never written into another typo.
   */
  private isSafeGuess(word: string): boolean {
    return word === word.toLowerCase() && (TRADING_WORD_SET.has(word) || (this.dictionary?.level(word) ?? Infinity) <= CORE_LEVEL)
  }

  /**
   * Up to `limit` replacements for the right-click menu, best first: the correction, the words
   * one edit away, two known words run together ("atleast" -> "at least"), the words two edits
   * away (for words of five letters or more), and for a word of six letters or more with too
   * few of those, the words three edits away that look most like it (opertunaty ->
   * opportunity). A split is only ever suggested, never made by autocorrect.
   */
  suggest(word: string, context: WordContext = NO_CONTEXT, limit = 4): string[] {
    const out: string[] = []
    const add = (value: string | null): void => {
      if (value && value !== word && !out.includes(value) && out.length < limit) out.push(value)
    }
    add(this.fix(word, context))
    const lower = word.toLowerCase()
    if (!this.dictionary || !LETTER.test(word)) return out
    const possessive = POSSESSIVE_RE.exec(word)
    if (possessive) {
      for (const base of this.suggest(possessive[1]!, context, limit)) add(`${base}${possessive[2]}`)
      return out
    }
    const letters = letterCount(lower)
    const near = this.candidates(lower, letters >= 5 ? 2 : 1)
    for (const candidate of near) if (candidate.distance === 1) add(matchCase(word, candidate.word))
    for (const split of this.splits(lower)) add(matchCase(word, split))
    for (const candidate of near) add(matchCase(word, candidate.word))
    if (out.length < limit && letters >= 6) for (const candidate of this.farCandidates(lower)) add(matchCase(word, candidate.word))
    return out
  }

  /**
   * Two known words run together, at least one of them common: "atleast" -> "at least",
   * "londonsession" -> "London session". Rarer pairs last. A code (ATL) or a word the list
   * holds only as the start of a hyphenated one (un, pre, co) is no part of a split.
   */
  private splits(lower: string): string[] {
    const dictionary = this.dictionary
    if (!dictionary || !/^\p{L}+$/u.test(lower)) return []
    const part = (text: string): { form: string; level: number } | null => {
      const level = dictionary.level(text)
      const form = dictionary.form(text)
      return level === undefined || form === undefined || HYPHEN_STARTS.has(text) || isAllCaps(form) ? null : { form, level }
    }
    const found: Array<{ text: string; rarer: number }> = []
    for (let i = 2; i <= lower.length - 2; i++) {
      const head = part(lower.slice(0, i))
      const tail = part(lower.slice(i))
      if (head && tail && Math.min(head.level, tail.level) <= COMMON_LEVEL) found.push({ text: `${head.form} ${tail.form}`, rarer: Math.max(head.level, tail.level) })
    }
    return found.sort((a, b) => a.rarer - b.rarer).map((split) => split.text)
  }

  /** The words three edits away, the likeliest first: the same first letter, the same skeleton (`shapeKey`), the length nearest, the commonest. */
  private farCandidates(lower: string): Candidate[] {
    const key = shapeKey(lower)
    const rank = (candidate: Candidate): number[] => [
      candidate.word.charAt(0).toLowerCase() === lower.charAt(0) ? 0 : 1,
      shapeKey(candidate.word) === key ? 0 : 1,
      Math.abs(candidate.word.length - lower.length),
      candidate.level
    ]
    const ranked = this.candidates(lower, 3)
      .filter((candidate) => candidate.distance === 3)
      .map((candidate) => ({ candidate, rank: rank(candidate) }))
    ranked.sort((a, b) => {
      for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i]! - b.rank[i]!
      return 0
    })
    return ranked.map((entry) => entry.candidate)
  }

  /**
   * A badly misspelled word, three edits from the word meant (opertunaty -> opportunity): only
   * for seven letters or more, with nothing within two edits, only when exactly one word three
   * edits away has the same first letter and skeleton and a length within two, and only when
   * that word may be written on a guess (`isSafeGuess`). A word made of known parts stays as
   * typed.
   */
  private farGuess(lower: string): string | null {
    if (letterCount(lower) < 7 || this.compoundSplits(lower).length > 0) return null
    const key = shapeKey(lower)
    const alike = this.candidates(lower, 3).filter(
      (candidate) => candidate.distance === 3 && candidate.word.charAt(0).toLowerCase() === lower.charAt(0) && Math.abs(candidate.word.length - lower.length) <= 2 && shapeKey(candidate.word) === key
    )
    return alike.length === 1 && this.isSafeGuess(alike[0]!.word) ? alike[0]!.word : null
  }

  /**
   * "opportunitys" -> "opportunities": a known word with an ending put on the wrong way, when
   * exactly one candidate is that word with the ending put on right. A word that is a known word
   * with its ending put on right ("overtraded", "rewatches") is a real word the list lacks, and
   * stays as typed.
   */
  private endingFix(lower: string, candidates: Candidate[]): string | null {
    const right = new Set<string>()
    for (const ending of ENDINGS) {
      if (!lower.endsWith(ending) || lower.length - ending.length < 3) continue
      const stem = lower.slice(0, -ending.length)
      if ((ending === 'd' && !stem.endsWith('e')) || this.dictionary?.level(stem) === undefined) continue
      for (const form of withEnding(stem, ending)) right.add(form)
    }
    if (right.size === 0 || right.has(lower)) return null
    const found = candidates.filter((candidate) => right.has(candidate.word.toLowerCase()))
    return found.length === 1 ? found[0]!.word : null
  }

  private ambiguousIsTerm(lower: string, context: WordContext): boolean {
    if (lower === 'am' || lower === 'pm') return (context.previous !== null && SESSION_NEIGHBOURS.has(context.previous)) || (context.next !== null && SESSION_NEIGHBOURS.has(context.next))
    // "pd array" is always the PD array.
    if ((lower === 'pd' || lower === 'pds') && (context.next === 'array' || context.next === 'arrays')) return true
    return context.marketSentence
  }

  /** Every known word close enough to be meant, best first. */
  private candidates(lower: string, maxDistance: number): Candidate[] {
    if (!this.dictionary) return []
    // The menu, `fix` and the distance-3 rule often ask about the same word in a row.
    const key = `${maxDistance}:${lower}`
    const searched = this.searches.get(key)
    if (searched) return searched
    if (this.searches.size >= 8) this.searches.clear()
    const found: Candidate[] = this.dictionary
      .near(lower, maxDistance)
      .filter((near) => near.word.toLowerCase() !== lower && letterCount(near.word) >= 2)
      .map((near) => ({ word: near.word, distance: near.distance, level: near.level, boosted: TRADING_WORD_SET.has(near.word), cost: near.distance === 1 ? slipCost(lower, near.word) : 4 }))
    for (const own of this.userList) {
      const distance = editDistance(lower, own.toLowerCase())
      if (distance > 0 && distance <= maxDistance) found.push({ word: own, distance, level: 10, boosted: false, cost: distance === 1 ? slipCost(lower, own) : 4 })
    }
    const ranked = found.sort(compareCandidates)
    this.searches.set(key, ranked)
    return ranked
  }

  /** An everyday word, a core trading word, a trading term or one of his own words. */
  private isKnownEnough(candidate: Candidate): boolean {
    return candidate.boosted || candidate.level <= COMMON_LEVEL || lookupTerm(candidate.word) !== null
  }

  /**
   * The one word a misspelling most likely stands for, or null when no candidate clearly
   * wins: within one edit, or two for words of five letters or more; closest first, then
   * trading words, then the more common word, then the likelier slip of the finger. With
   * nothing within two edits, a long word may still be badly misspelled (`farGuess`). A rare word
   * is never written: a word this close to one is as often a name or a coinage the list lacks
   * (imma is not imam), so it is underlined and offered in the menu instead (not `sure`).
   */
  private guess(lower: string): Guess | null {
    const cached = this.guesses.get(lower)
    if (cached !== undefined) return cached
    if (this.guesses.size > 4000) this.guesses.clear()
    const sure = (word: string | null): Guess | null => (word === null ? null : { word, sure: true })
    let result: Guess | null = null
    const letters = letterCount(lower)
    const near = this.candidates(lower, letters >= 5 ? 2 : 1)
    if (near.length === 0) {
      result = sure(this.farGuess(lower))
      this.guesses.set(lower, result)
      return result
    }
    const ranked = near.filter((c) => c.distance === 1 || c.word.charAt(0).toLowerCase() === lower.charAt(0))
    const [best, second] = ranked
    // The typed word is the candidate with another ending ("overtrade" for "overtraded"):
    // most likely a real word the list lacks, so it is left alone, unless its own ending is
    // put on wrong ("opportunitys").
    if (best && isInflectionOf(lower, best.word.toLowerCase())) {
      result = sure(this.endingFix(lower, ranked))
      this.guesses.set(lower, result)
      return result
    }
    if (best && (!second || compareCandidates(best, second) < 0)) {
      // Two edits away, a win on finger slips alone is not enough to be sure, and a
      // five-letter word with two letters replaced ("becuz") is too far gone to guess.
      const unsure =
        best.distance === 2 &&
        ((second !== undefined && second.distance === 2 && second.boosted === best.boosted && second.level === best.level) || (letters < 6 && best.word.length === lower.length))
      // A word of four letters or fewer is shorthand as often as a slip ("avg", "vol", "acct",
      // "eval"): only two neighbouring letters swapped ("lnog", "liek") is fixed; anything else
      // is underlined and suggested, never changed.
      const short = letters <= 4 && !isSwap(lower, best.word.toLowerCase())
      // A word made of known parts ("journaling", "backtest", "fakeout") is kept as typed,
      // unless the correction only fixes its ending ("stoped" -> "stopped").
      if (!unsure && !short) result = { word: best.word, sure: this.isKnownEnough(best) && this.keepsParts(lower, best.word) }
    }
    this.guesses.set(lower, result)
    return result
  }
}

// ---------------------------------------------------------------- reading a whole text

export interface CheckedWord {
  token: Token
  context: WordContext
}

/** The word tokens of a text with what the checker needs to know about where each stands. */
export function wordsWithContext(text: string, speller: Speller): { tokens: Token[]; words: CheckedWord[] } {
  const tokens = tokenize(text, speller.knowsWhole)
  const market = new Set<number>()
  for (const token of tokens) {
    if (market.has(token.sentence)) continue
    const lower = token.text.toLowerCase()
    const signal =
      token.kind === 'rmultiple' ||
      (token.kind === 'protected' && (PRICE_RE.test(token.text) || TIME_RE.test(token.text) || TIMEFRAME_RE.test(token.text) || TICKER_RE.test(token.text))) ||
      (token.kind === 'word' && ((lookupTerm(token.text) !== null && !AMBIGUOUS.has(lower)) || MARKET_WORDS.has(lower)))
    if (signal) market.add(token.sentence)
  }
  const neighbour = (index: number, step: -1 | 1): string | null => {
    const here = tokens[index]!
    const other = tokens[index + step]
    if (!other) return null
    const gap = step === -1 ? text.slice(other.to, here.from) : text.slice(here.to, other.from)
    return /^ +$/.test(gap) ? other.text.toLowerCase() : null
  }
  const words: CheckedWord[] = []
  tokens.forEach((token, index) => {
    if (token.kind !== 'word') return
    words.push({ token, context: { sentenceStart: token.sentenceStart, marketSentence: market.has(token.sentence), previous: neighbour(index, -1), next: neighbour(index, 1) } })
  })
  return { tokens, words }
}

export interface TextRange {
  from: number
  to: number
}

/**
 * The words to underline in a text. `skip` leaves out ranges the checker must not judge
 * (link and code marks).
 */
export function findMisses(text: string, speller: Speller, skip?: (from: number, to: number) => boolean): TextRange[] {
  if (!speller.ready || !LETTER.test(text)) return []
  const misses: TextRange[] = []
  for (const { token, context } of wordsWithContext(text, speller).words) {
    if (skip?.(token.from, token.to)) continue
    if (!speller.check(token.text, context)) misses.push({ from: token.from, to: token.to })
  }
  return misses
}

/** The word at `offset` in a text (for the right-click menu), with its context, or null. */
export function wordAt(text: string, offset: number, speller: Speller): CheckedWord | null {
  for (const word of wordsWithContext(text, speller).words) if (word.token.from <= offset && offset <= word.token.to) return word
  return null
}

// ---------------------------------------------------------------- fixing as he types

/**
 * A character that finishes the word before it as it is typed: a space or a mark of
 * punctuation. Not one that may go on into the same word: an apostrophe ("doesn" is not
 * finished in "doesn't"), a full stop or a colon (tradingview.com, i.e., https:); the word
 * before those is fixed at the next space or Enter, when the whole of it is there. Not a line
 * break either: Enter is a key of its own to the editor and the fields.
 */
export function finishesWord(typed: string): boolean {
  return /^(?:[^\S\n\r]|[,;!?)\]}"”…])$/.test(typed)
}

/** The word to learn when he takes back a fix: a possessive's own word ("displacment's" -> "displacment"). */
export function ownWord(word: string): string {
  return POSSESSIVE_RE.exec(word)?.[1] ?? word
}

/** `word` still stands at `from` in a text, whole: nothing cut from it and nothing added on to it. */
export function standsWhole(text: string, from: number, word: string): boolean {
  return text.slice(from, from + word.length) === word && !/[\p{L}\p{N}'’]/u.test(text.charAt(from - 1) + text.charAt(from + word.length))
}

/** Closing marks that may stand between a word and the key that finished it ("teh," then a space). */
const CLOSING = /^[)"'”’\]}>.,;:!?…*_]*$/

export interface TypedFix {
  /** Where the word is in the text. */
  from: number
  to: number
  /** The word as typed, and what autocorrect writes instead. */
  word: string
  fix: string
}

/**
 * The word a key has just finished, with what autocorrect writes instead, or null (see
 * `Speller.sureFix`). `before` is the text up to that key (a space, a mark of punctuation,
 * Enter) and `after` the text after it. Only `before` is read for the word's context: the rest
 * of the sentence is not typed yet. A key typed inside a word (`after` goes on with a letter)
 * finishes nothing, and `skip` leaves out ranges that must stay as they are (links, code).
 */
export function fixAsTyped(before: string, after: string, speller: Speller, skip?: (from: number, to: number) => boolean): TypedFix | null {
  if (/^[\p{L}\p{N}]/u.test(after) || !LETTER.test(before)) return null
  const { tokens, words } = wordsWithContext(before, speller)
  const last = words[words.length - 1]
  if (!last || tokens[tokens.length - 1] !== last.token || !CLOSING.test(before.slice(last.token.to)) || skip?.(last.token.from, last.token.to)) return null
  const fix = speller.sureFix(last.token.text, last.context)
  return fix === null || fix === last.token.text ? null : { from: last.token.from, to: last.token.to, word: last.token.text, fix }
}

/** What stands right after a word that is done: a space, a mark, or closing marks and then a space or the end. */
const AFTER_FINISHED = /^(?:[^\S\n\r]|[\n\r,;!?)\]}"”…]|[)"'”’\]}>.,;:!?…*_]+(?:\s|$))/

/**
 * Every finished word between two places of a text that the checker is certain about, first to
 * last: for words that came in at once (dictated, or put in by a text expander) and for those
 * typed before the word list was in. A word at the very end counts only when `ended` (he is not
 * still writing it).
 */
export function fixesBetween(text: string, from: number, to: number, speller: Speller, ended: boolean, skip?: (from: number, to: number) => boolean): TypedFix[] {
  if (!LETTER.test(text)) return []
  const out: TypedFix[] = []
  for (const { token, context } of wordsWithContext(text, speller).words) {
    if (token.to <= from || token.from >= to || skip?.(token.from, token.to)) continue
    const rest = text.slice(token.to, token.to + 12)
    if (rest === '' ? !ended : !AFTER_FINISHED.test(rest)) continue
    const fix = speller.sureFix(token.text, context)
    if (fix !== null && fix !== token.text) out.push({ from: token.from, to: token.to, word: token.text, fix })
  }
  return out
}

/**
 * What a key does right after Backspace took a fix back. Backspace there is meant for the space
 * more often than for the fix ("didn't " and then a comma), so while the space still stands:
 *   - a mark closes up to the word, which is fixed again: "didnt " and "," make "didn't,";
 *   - a space is the one already there: "teh " stays "teh ", not two spaces.
 * `text` has the key in it, at `at`. Null for any other key, and once the word or the space is gone.
 */
export function keyAfterPutBack(text: string, at: number, put: Pick<TypedFix, 'from' | 'word' | 'fix'>): { from: number; to: number; text: string; fixed: boolean } | null {
  const space = put.from + put.word.length
  if (at !== space + 1 || text.charAt(space) !== ' ' || !standsWhole(text, put.from, put.word)) return null
  const key = text.charAt(at)
  if (key === ' ') return { from: space, to: at, text: '', fixed: false }
  return /^[,;:.!?)\]}"”…]$/.test(key) ? { from: put.from, to: at, text: put.fix, fixed: true } : null
}
