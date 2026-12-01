/**
 * The words worth marking in a piece of his writing (DAY.md 4.2, 5.3, 5.4): his list items
 * (setups, confluences, states of mind, mistakes) exactly where the one-trade reader finds them,
 * and the clause that says why. Marks are for showing: they change nothing and never overlap.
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
const WHY_WORDS = set('because|bc|cause|cuz|cus|cuse|coz|since|anticipated|anticipating|thought|figured|wanted|expecting|expected|hoping')
/** Two or three words that do: the last word decides with the ones before it. */
const WHY_PHRASES = ['after seeing', 'reacting out of', 'reacted out of', 'i knew', 'due to', 'looking for']
/** "so i took the long": the reason is what comes before. */
const SO_NEXT = set('i|we')
const FEELINGS = ['anger', 'frustration', 'fear', 'boredom', 'fomo', 'greed', 'impulse', 'revenge', 'spite', 'habit', 'adrenaline', 'panic', 'desperation', 'impatience', 'tilt', 'nowhere', 'excitement']
const STOP_WORDS = set('but|then|bought|sold|selling|buying|entered|enter|took|shorted|longed|exited|closed|stopped|which')
const MAX_WORDS = 14
/** "5m fvg", "30s gap": a number with its unit is part of the words. */
const UNIT_SUFFIX = /^(?:s|m|min|mins|h|hr)$/

const feeling = (word: string): boolean => FEELINGS.some((name) => name === word || (word.length >= 4 && Math.abs(name.length - word.length) <= 2 && editDistance(word, name) <= (name.length >= 8 ? 2 : 1)))

/** The token index a reason phrase starting at `i` ends on, or -1. */
function whyAt(toks: Tok[], i: number): number {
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
  if (tok.w === 'out' && word(1) === 'of' && [2, 3, 4].some((offset) => feeling(word(offset)))) return i + 1
  if (tok.w === 'since' && word(1) === 'then') return -1
  return WHY_WORDS.has(tok.w) ? i : -1
}

function whySpans(text: string, speller: Speller | null): Array<{ start: number; end: number }> {
  const toks = tokenize(text, speller)
  const spans: Array<{ start: number; end: number }> = []
  const ends = (tok: Tok, first: Tok): boolean => tok.sentence !== first.sentence || (tok.kind === 'num' && !UNIT_SUFFIX.test(tok.suffix)) || tok.kind === 'time' || (tok.kind === 'punct' && /^[,;:()]$/.test(tok.raw)) || (tok.kind === 'word' && STOP_WORDS.has(tok.w))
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
  for (const mark of marks) if (mark.end > mark.start && (items.length === 0 || mark.start >= items[items.length - 1]!.end)) items.push(mark)
  // A reason holds its list items: it is marked around them.
  const out = [...items]
  for (const span of whySpans(text, speller)) {
    let from = span.start
    const inside = items.filter((item) => item.end > span.start && item.start < span.end)
    for (const item of [...inside, null]) {
      const until = item ? item.start : span.end
      let start = from
      let end = Math.min(until, span.end)
      while (start < end && /\s/.test(text[start]!)) start++
      while (end > start && /\s/.test(text[end - 1]!)) end--
      if (end > start && !out.some((other) => other.end > start && other.start < end)) out.push({ start, end, kind: 'why', id: null })
      if (item) from = Math.max(from, item.end)
    }
  }
  return out.sort((a, b) => a.start - b.start)
}
