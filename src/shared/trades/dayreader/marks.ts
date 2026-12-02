/**
 * The words worth marking in a piece of his writing (DAY.md 4.2, 5.3, 5.4): his list items
 * (setups, confluences, states of mind, mistakes) exactly where the one-trade reader finds them,
 * and the clause that says why. Marks are for showing: they change nothing and never overlap.
 *
 * How a mark reads:
 *   One matcher, two uses: an item is marked where the one-trade reader fills it, and nowhere else.
 *   A reason is one clause from its cue to its end. A list item inside it keeps its own mark and
 *   the reason is marked around it, in pieces that each hold at least one whole word.
 *   A mark starts and ends on a word: never inside one, never on a space or a point.
 *   A piece of a reason is at least three characters, and the end of a reason is not left hanging
 *   on a small word ("... a reaction at", "... the same level i").
 *   The marks depend on the words alone: the same words give the same marks on any trade.
 */
import { editDistance } from '../../dictionary'
import type { Speller } from '../../spelling'
import { readerContext } from '../reader/context'
import { readEntry, type Field, type ReaderContext } from '../reader/read'
import type { JournalConfig } from '../types'
import { tokenize, type Tok } from './scan'
import type { MarkKind, TextMark } from './types'
import { set } from './words'

const KIND_OF: Partial<Record<Field, MarkKind>> = { setup: 'setup', confluence: 'confluence', mindset: 'state', mistake: 'mistake' }

const contexts = new WeakMap<JournalConfig, { speller: Speller | null; context: ReaderContext }>()
function contextFor(config: JournalConfig, speller: Speller | null): ReaderContext {
  const held = contexts.get(config)
  if (held && held.speller === speller) return held.context
  const context = readerContext(config, [], 0, speller)
  contexts.set(config, { speller, context })
  return context
}

/** One word that opens a reason. */
const WHY_WORDS = set('because|bc|cause|cuz|cus|cuse|coz|since|anticipated|anticipating|thought|figured|wanted|want|wanting|needed|expecting|expected|hoping')
/** Two or three words that do: the last word decides with the ones before it. */
const WHY_PHRASES = ['after seeing', 'reacting out of', 'reacted out of', 'i knew', 'due to', 'looking for', 'waiting for', 'waited for']
/** "so i took the long": the reason is what comes before. */
const SO_NEXT = set('i|we')
const FEELINGS = ['anger', 'frustration', 'fear', 'boredom', 'fomo', 'greed', 'impulse', 'revenge', 'spite', 'habit', 'adrenaline', 'panic', 'desperation', 'impatience', 'tilt', 'nowhere', 'excitement']
const STOP_WORDS = set('but|then|bought|sold|selling|buying|entered|enter|took|shorted|longed|exited|closed|stopped|which')
/** A reason does not end on one of these: the clause was cut there, or the word only joins. */
const HANGING = set('and|or|at|the|a|an|of|to|in|on|for|with|so|as|i|we|it|my|from|by|that|was|is|were|some|another|this|these|those|out|into|bc|because|cause|cuz|since')
/** After a number these make it part of the words: "went 40 ticks", "held 3 candles". */
const MEASURES = set('tick|ticks|point|points|pt|pts|handle|handles|min|mins|minute|minutes|sec|secs|second|seconds|hour|hours|hr|hrs|candle|candles|bar|bars|times|trades|days|r')
/** After a clock time these make it a level or a moment of the chart, not of the trade: "10am highs", "the 9:30 open". */
const CLOCK_NOUNS = set('high|highs|low|lows|open|close|candle|session|range|killzone|kz|macro|news|hour')
const MAX_WORDS = 14
/** "5m fvg", "30s gap": a number with its unit is part of the words. */
const UNIT_SUFFIX = /^(?:s|m|min|mins|h|hr)$/
const MEASURE_SUFFIX = /^(?:secs?|hrs|ticks?|pts?|r|rr|x)$/

const named = (word: string): boolean => FEELINGS.some((name) => name === word || (word.length >= 4 && Math.abs(name.length - word.length) <= 2 && editDistance(word, name) <= (name.length >= 8 ? 2 : 1)))

/** The token index a reason phrase starting at `i` ends on, or -1. `felt` says whether a token lies in a state or a mistake the reader found. */
function whyAtToken(toks: Tok[], i: number, felt: (tok: Tok) => boolean): number {
  const feeling = (offset: number): boolean => {
    const other = toks[i + offset]
    return !!other && other.kind === 'word' && other.sentence === toks[i]!.sentence && (felt(other) || named(other.w))
  }
  const tok = toks[i]!
  if (tok.kind !== 'word') return -1
  const word = (offset: number): string => {
    const other = toks[i + offset]
    return other && other.kind === 'word' && other.sentence === tok.sentence ? other.w : ''
  }
  for (const phrase of WHY_PHRASES) {
    const parts = phrase.split(' ')
    if (parts.every((part, offset) => word(offset) === part || (offset === 0 && tok.w === part))) return i + parts.length - 1
  }
  if (tok.w === 'out' && word(1) === 'of' && [2, 3, 4].some(feeling)) return i + 1
  // "got out from pure impulse": what he acted from.
  if (tok.w === 'from' && [1, 2].some(feeling)) return i
  if (tok.w === 'since' && word(1) === 'then') return -1
  return WHY_WORDS.has(tok.w) ? i : -1
}

function whySpans(text: string, speller: Speller | null, items: readonly TextMark[]): Array<{ start: number; end: number }> {
  const toks = tokenize(text, speller)
  const spans: Array<{ start: number; end: number }> = []
  const felt = (tok: Tok): boolean => items.some((item) => (item.kind === 'state' || item.kind === 'mistake') && tok.from >= item.start && tok.to <= item.end)
  const whyAt = (all: Tok[], i: number): number => whyAtToken(all, i, felt)
  /** A number that belongs to the words: "45s fvg", "40 ticks", "10am highs", "the 9:30 open". */
  const worded = (tok: Tok): boolean => {
    const after = toks[tok.i + 1]
    const next = after && after.kind === 'word' && after.sentence === tok.sentence ? after.w : ''
    if (tok.kind === 'time' || (tok.kind === 'num' && (tok.suffix === 'am' || tok.suffix === 'pm'))) return CLOCK_NOUNS.has(next)
    return UNIT_SUFFIX.test(tok.suffix) || MEASURE_SUFFIX.test(tok.suffix) || (tok.whole && tok.mark === '' && tok.suffix === '' && tok.value < 1000 && MEASURES.has(next))
  }
  const ends = (tok: Tok, first: Tok): boolean => tok.sentence !== first.sentence || ((tok.kind === 'num' || tok.kind === 'time') && !worded(tok)) || (tok.kind === 'punct' && /^[,;:().!?]$/.test(tok.raw)) || (tok.kind === 'word' && STOP_WORDS.has(tok.w))
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    // "... so i took the long": back to where the clause began.
    if (tok.kind === 'word' && tok.w === 'so' && toks[i + 1]?.kind === 'word' && SO_NEXT.has(toks[i + 1]!.w) && toks[i + 1]!.sentence === tok.sentence) {
      let from = i
      while (from > 0 && i - from < MAX_WORDS && !ends(toks[from - 1]!, tok) && whyAt(toks, from - 1) < 0) from--
      if (i - from >= 2) spans.push({ start: toks[from]!.from, end: toks[i - 1]!.to })
      continue
    }
    const head = whyAt(toks, i)
    if (head < 0) continue
    let to = head
    while (to + 1 < toks.length && to - i < MAX_WORDS && !ends(toks[to + 1]!, tok) && whyAt(toks, to + 1) < 0 && !(toks[to + 1]!.w === 'so' && SO_NEXT.has(toks[to + 2]?.w ?? '')) && !(toks[to + 1]!.w === 'and' && SO_NEXT.has(toks[to + 2]?.w ?? ''))) to++
    if (to > head) spans.push({ start: tok.from, end: toks[to]!.to })
    i = to
  }
  return spans
}

export function marksOf(text: string, config: JournalConfig, speller: Speller | null = null): TextMark[] {
  if (!/\p{L}/u.test(text)) return []
  const marks: TextMark[] = []
  for (const suggestion of readEntry(text, contextFor(config, speller)).suggestions) {
    const kind = KIND_OF[suggestion.field]
    // Only what the reader would put on the trade itself: an item it merely offers is not marked.
    if (!kind || suggestion.confidence !== 'high') continue
    const value = suggestion.value as string | { id?: unknown } | null
    const id = typeof value === 'string' ? value : value && typeof value.id === 'string' ? value.id : null
    if (id === null) continue
    for (const span of suggestion.spans) marks.push({ start: span.from, end: span.to, kind, id })
  }
  marks.sort((a, b) => a.start - b.start || b.end - a.end)
  const items: TextMark[] = []
  for (const mark of marks.map((item) => onWords(text, item)).filter((item): item is TextMark => item !== null)) if (items.length === 0 || mark.start >= items[items.length - 1]!.end) items.push(mark)
  // A reason holds its list items: it is marked around them.
  const out = [...items]
  for (const span of whySpans(text, speller, items)) {
    let from = span.start
    const inside = items.filter((item) => item.end > span.start && item.start < span.end)
    for (const item of [...inside, null]) {
      const until = item ? item.start : span.end
      let piece = onWords(text, { start: from, end: Math.min(until, span.end), kind: 'why', id: null })
      // The end of the reason is not left on a small word; a piece that runs up to an item is.
      if (piece && !item) piece = settled(text, piece)
      if (piece && piece.end - piece.start >= MIN_PIECE && !out.some((other) => other.end > piece.start && other.start < piece.end)) out.push(piece)
      if (item) from = Math.max(from, item.end)
    }
  }
  return out.sort((a, b) => a.start - b.start)
}

const MIN_PIECE = 3
const WORD_CHAR = /[\p{L}\p{N}]/u
/** Letters and digits with what joins them inside a word: "wasn't", "6805.25", "b/e". */
const inWord = (text: string, at: number): boolean => at > 0 && at < text.length && WORD_CHAR.test(text[at - 1]!) && WORD_CHAR.test(text[at]!)

/** The mark on whole words: grown to the end of a word it cuts, without spaces or points at either end. Null when no word is left. */
function onWords(text: string, mark: TextMark): TextMark | null {
  let { start, end } = mark
  start = Math.max(0, start)
  end = Math.min(text.length, end)
  while (start < end && !WORD_CHAR.test(text[start]!)) start++
  while (end > start && !WORD_CHAR.test(text[end - 1]!)) end--
  if (end <= start) return null
  while (inWord(text, start)) start--
  while (inWord(text, end)) end++
  return { ...mark, start, end }
}

/** A reason without the small words it was left hanging on. */
function settled(text: string, mark: TextMark): TextMark | null {
  let end = mark.end
  for (;;) {
    const before = text.slice(mark.start, end)
    const last = /([\p{L}\p{N}'’]+)[^\p{L}\p{N}]*$/u.exec(before)
    if (!last || !HANGING.has(last[1]!.toLowerCase())) break
    end = mark.start + last.index
  }
  return onWords(text, { ...mark, end })
}
