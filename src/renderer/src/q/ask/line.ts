/**
 * His question as one line that can be read: his shorthand written out, slips of the keys mended, times he
 * said in words as numbers, and the names in his lists found by their longest spelling. A reader takes its
 * words off the line and leaves a capital in their place, so no word is read twice.
 */
import { byWord } from '@shared/byWord'
import { editDistance } from '@shared/dictionary'
import type { Speller } from '@shared/spelling'
import type { JournalConfig } from '@shared/trades/types'
import { MORE_NAMES, NOT_IN_LISTS, OF, OF_TRADES, SHORT, SMALL, TOGETHER } from './words'

// ---------------------------------------------------------------- his words, written out

export interface Token {
  word: string
  /** As he typed it. */
  raw: string
}
const PIECE = /w\/o?(?![a-z])|p[&/]l\b|b\/e\b|win%|s&p|\$?\.?\d+(?:[.:/,]\d+)*(?:st|nd|rd|th|[a-z]{1,4})?%?|[a-z]+(?:'[a-z]+)*'?|[$%&+@=]|-|[.,;:?!()"\n]+/g
export const BREAK = '|'
export const NUMBERS = byWord<number>({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, thirty: 30, couple: 2, few: 3 })
const TENS = byWord<number>({ ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50 })
export const A_NUMBER = String.raw`\d{1,3}|${Object.keys(NUMBERS).join('|')}`
export const numberOf = (word: string): number => (/^\d/.test(word) ? Number(word) : (NUMBERS[word] ?? 1))

const tidy = (text: string): string =>
  TOGETHER.reduce((line, [from, to]) => line.replace(from, to), text.toLowerCase().replace(/[‘’`´]/g, "'").replace(/[–—−]/g, '-').replace(/\bvs\./g, 'vs').replace(/\ba\.m\b\.?/g, 'am').replace(/\bp\.m\b\.?/g, 'pm'))

/** Two or more letters he runs together or leaves out, by the word beside them. */
function inPlace(word: string, before: string, after: string): string | null {
  if (word === 'r' && before === 'what' && /^(?:am|do|did|is|was|have|multiple|value)$/.test(after)) return 'r'
  if (word === 'r') return /^(?:my|u|you|the|we|they|these|those|ya|our|longs?|shorts?|there)$/.test(after) || /^(?:how|where|why|who|when|u|you|we|they|what)$/.test(before) ? 'are' : 'r'
  if (word === 'w' && (/^(?:biggest|best|last|first|a|another|nice|big|the)$/.test(before) || (after === '' && before !== ''))) return 'win'
  if (word === 'l' && /^(?:asia|london|ny)$/.test(before)) return 'low'
  if (word === 'h' && /^(?:asia|london|ny)$/.test(before)) return 'high'
  if (word === 'min' && /^(?:the|my|a)$/.test(before)) return 'minimum'
  if (word === 'pass' && after === 'up') return 'pass'
  return null
}

export function tokens(text: string): Token[] {
  const line = tidy(text)
  const out: Token[] = []
  const pieces = [...line.matchAll(PIECE)].map((m) => ({ word: m[0], at: m.index }))
  pieces.forEach(({ word, at }, n) => {
    const before = pieces[n - 1]?.word ?? ''
    const after = pieces[n + 1]?.word ?? ''
    if (/^[.,;:?!()"\n]+$/.test(word)) {
      if (out.length && out.at(-1)!.word !== BREAK) out.push({ word: BREAK, raw: word })
      return
    }
    if (word === '-') {
      if (/\d$|[ap]m$/.test(before) && /^\d/.test(after)) out.push({ word, raw: word })
      else if (/\s/.test(line[at - 1] ?? '') && out.length && out.at(-1)!.word !== BREAK) out.push({ word: BREAK, raw: word })
      return
    }
    const bare = word.replace(/'+$/, '')
    const written = inPlace(bare, before, after) ?? SHORT[bare] ?? bare
    for (const each of written.split(' ')) out.push({ word: each, raw: bare })
  })
  while (out.at(-1)?.word === BREAK) out.pop()
  return spokenTimes(out)
}

/** "Nine twenty six" is 9:26, "ten oh five" is 10:05: said, never typed. "Point seven oh five" is the fib. */
function spokenTimes(all: Token[]): Token[] {
  const out: Token[] = []
  for (let n = 0; n < all.length; n++) {
    const hour = NUMBERS[all[n]!.word]
    const next = all[n + 1]?.word ?? ''
    const last = all[n + 2]?.word ?? ''
    if (hour && hour <= 12 && out.at(-1)?.word !== 'point' && !/^(?:couple|few|fifteen|thirty)$/.test(all[n]!.word)) {
      const small = NUMBERS[last]
      const unit = small && small < 10 ? small : 0
      const [minute, used] = /^(?:oh|o)$/.test(next) && unit ? [unit, 3] : TENS[next] ? (TENS[next]! >= 20 && unit ? [TENS[next]! + unit, 3] : [TENS[next]!, 2]) : [null, 0]
      if (minute !== null && !/^(?:minutes?|m|hours?|trades?|contracts?|points?|days?)$/.test(all[n + used]?.word ?? '')) {
        out.push({ word: `${hour}:${String(minute).padStart(2, '0')}`, raw: all.slice(n, n + used).map((t) => t.raw).join(' ') })
        n += used - 1
        continue
      }
    }
    out.push(all[n]!)
  }
  return out
}

// ---------------------------------------------------------------- the names in his lists

export interface Name {
  kind: 'tag' | 'state' | 'mistake'
  id: string
  name: string
}
export interface Names {
  of: Map<string, Name>
  pattern: RegExp
  more: Array<[name: Name, pattern: RegExp]>
  words: Set<string>
}
export const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const made = new WeakMap<JournalConfig, Names>()

/** Every name and "also written as" of his setups, tags, states and mistakes, longest first: matched once, here. */
export function namesOf(config: JournalConfig): Names {
  const kept = made.get(config)
  if (kept) return kept
  const of = new Map<string, Name>()
  const add = (kind: Name['kind'], items: JournalConfig['setups']): void => {
    for (const item of items) {
      for (const written of [item.name, ...item.aliases]) {
        const phrase = tokens(written).map((t) => t.word).filter((w) => w !== BREAK).join(' ')
        if (phrase.length < 2 || NOT_IN_LISTS.has(phrase.replace(/ /g, '~')) || SMALL.has(phrase) || of.has(phrase)) continue
        of.set(phrase, { kind, id: item.id, name: item.name })
      }
    }
  }
  add('tag', config.confluences)
  add('tag', config.setups)
  add('mistake', config.mistakes)
  add('state', config.states)
  const has = { tag: new Set([...config.confluences, ...config.setups].map((i) => i.id)), state: new Set(config.states.map((i) => i.id)), mistake: new Set(config.mistakes.map((i) => i.id)) }
  const phrases = [...of.keys()].sort((a, b) => b.length - a.length).map(escaped)
  const names: Names = {
    of,
    pattern: phrases.length ? new RegExp(String.raw`(?<![\w'.])(${phrases.join('|')})(?:'?s|es)?(?![\w'])`, 'g') : /(?!)/g,
    more: MORE_NAMES.filter(([kind, id]) => has[kind].has(id)).map(([kind, id, name, how]) => [{ kind, id, name }, new RegExp(String.raw`(?<![\w'.])(?:${how})(?![\w'])`, 'g')]),
    words: new Set([...of.keys()].flatMap((phrase) => phrase.split(' ')))
  }
  made.set(config, names)
  return names
}

// ---------------------------------------------------------------- a slip of the keys

const WHEN_WORDS = 'today yesterday tomorrow tonight morning mornings afternoon afternoons evening evenings night week weeks weekly month months monthly year years yearly monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays january february march april june july august september october november december christmas thanksgiving noon lunch open close between before after since until during late early london asia session killzone premarket weekend lately recently'.split(' ')
const MARKET_WORDS = 'nasdaq micros minis longs shorts shorted longed funded eval evaluation'.split(' ')
const COMMON: ReadonlySet<string> = new Set([...SMALL, ...OF_TRADES, ...Object.values(OF).flatMap((set) => [...set]), ...WHEN_WORDS, ...MARKET_WORDS, ...Object.keys(NUMBERS), ...Object.keys(TENS)])
const LONG_COMMON = [...COMMON].filter((word) => word.length >= 5)

/** The word he meant, when his keys slipped and only one word here is near; the word as it is, when it is one or nothing is. */
export function meant(word: string, names: Names, speller: Speller | null | undefined): string {
  const known = (w: string): boolean => COMMON.has(w) || names.words.has(w)
  if (word.length < 3 || !/^[a-z']+$/.test(word) || known(word)) return word
  const base = word.replace(/'?s$/, '')
  if (known(base)) return word
  // Without the word list nothing tells a slip from a word of its own: it stays as he typed it.
  if (!speller?.ready) return word
  const whole = speller.withG(word)?.toLowerCase()
  if (whole) return whole
  if (speller.check(word)) return word
  const fixed = speller.fix(word, undefined, known)?.toLowerCase()
  if (fixed && fixed.split(' ').every(known)) return fixed
  if (word.length >= 4) {
    const near = [...LONG_COMMON, ...names.words].filter((key) => key.length >= 4 && key[0] === word[0] && Math.abs(key.length - word.length) <= 1 && editDistance(word, key) === 1)
    const once = new Set(near)
    if (once.size === 1) return near[0]!
    const swapped = [...once].filter((key) => key.length === word.length && [...key].sort().join('') === [...word].sort().join(''))
    if (swapped.length === 1) return swapped[0]!
  }
  return word
}

// ---------------------------------------------------------------- the line he is read from

/** A capital stands for what was read there; no word of his has one. */
export type Mark = 'T' | 'N' | 'D' | 'K' | 'C' | 'S' | 'M' | 'E' | 'X' | 'R' | 'F' | 'L' | 'O' | 'Z' | 'B' | 'H' | 'P' | 'G' | 'Y' | 'V'
export interface Piece {
  mark: Mark
  at: number
  end: number
  /** His words for it. */
  words: string
}
export interface Line {
  /** One line, a capital for each letter taken. */
  text: string
  /** All his words, written out. */
  words: string
  tokens: Array<Token & { at: number; end: number }>
  pieces: Piece[]
}

export function lineOf(all: Token[]): Line {
  let at = 0
  const placed = all.map((token) => {
    const from = at
    at += token.word.length + 1
    return { ...token, at: from, end: from + token.word.length }
  })
  const words = all.map((t) => t.word).join(' ')
  return { text: words, words, tokens: placed, pieces: [] }
}
export const put = (line: Line, mark: Mark, at: number, end: number): void => {
  line.pieces.push({ mark, at, end, words: line.words.slice(at, end) })
  line.text = line.text.slice(0, at) + mark.repeat(end - at) + line.text.slice(end)
}
/** Every match of a pattern on what is still there; `read` puts it in its slot, or leaves it with false. */
export function each(line: Line, pattern: string | RegExp, mark: Mark, read: (m: RegExpMatchArray) => boolean | void): void {
  const by = typeof pattern === 'string' ? new RegExp(String.raw`(?<![\w'.])(?:${pattern})(?![\w'])`, 'g') : new RegExp(pattern.source, 'g')
  for (const m of line.text.matchAll(by)) if (read(m) !== false) put(line, mark, m.index!, m.index! + m[0].length)
}
/** "how was D": one capital for each thing read. */
export const short = (text: string): string => text.replace(/([A-Z])\1+/g, '$1')
