/**
 * Local word search over titles, body text, image captions and tags.
 * Pure and synchronous: results never touch the board order. Screenshot pixels are not
 * searched (there is no OCR), only the words typed into notes and captions.
 */
import { ctParts } from './bias/clock'
import { extractPlainText, IMAGE_NODE, noteLabel, storedTime, WRITTEN_AT } from './content'
import { setsOf } from './pictureWords'
import { dayNamed } from './timeWindow'
import { looseTerm, namesOfCode } from './tradingTerms'
import type { Note, RichDoc, RichNode } from './types'

export interface Segment {
  text: string
  match: boolean
}

export interface SearchResult {
  id: string
  label: Segment[]
  snippet: Segment[]
  /** Where the snippet text came from. */
  source: 'body' | 'caption' | 'title' | 'tag'
  tags: string[]
  /** Tags that contain a query word or equal the tag filter; shown first so the match is visible. */
  matchedTags: string[]
  updatedAt: number
  score: number
  /** What was looked for, for the place in the note where it stands (`placeOf`). */
  terms: readonly Term[]
}

const SNIPPET_BEFORE = 40
const SNIPPET_LENGTH = 150

/** Case- and accent-insensitive form used for matching. Same length as the input. */
export function fold(text: string): string {
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase()
  let out = ''
  for (const ch of text) {
    const stripped = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    if (stripped.length === ch.length) out += stripped
    else {
      // Keep offsets aligned with the original string so match ranges can be mapped back.
      const lower = ch.toLowerCase()
      out += lower.length === ch.length ? lower : ch
    }
  }
  return out
}

interface Folded {
  title: string
  body: string
  captions: string
  tags: string[]
}
/** Each note's words as they are matched, kept while the note is the same (a save makes a new one). */
const foldedNotes = new WeakMap<Note, Folded>()
function foldedOf(note: Note): Folded {
  let known = foldedNotes.get(note)
  if (!known) foldedNotes.set(note, (known = { title: fold(note.title ?? ''), body: fold(note.plainText), captions: fold(note.captions), tags: note.tags.map(fold) }))
  return known
}

/** The Chicago days a note was started and written on; kept like its words. */
const noteDays = new WeakMap<Note, Set<string>>()
function daysOf(note: Note): Set<string> {
  let known = noteDays.get(note)
  if (!known) {
    noteDays.set(note, (known = new Set([ctParts(note.createdAt).day])))
    for (const { day } of writtenDays(note.content)) known.add(day)
  }
  return known
}

/** Each top-level block of a note with a time on it, and the day of that time. */
function* writtenDays(doc: RichDoc): Generator<{ blockIndex: number; day: string }> {
  let last = { from: 0, to: 0, day: '' }
  const day = (at: number): string => {
    // Lines written one after the other are of the same day: their minutes are not worked out again.
    if (at < last.from || at >= last.to) last = { from: Math.floor(at / 900_000) * 900_000, to: Math.floor(at / 900_000) * 900_000 + 900_000, day: ctParts(at).day }
    return last.day
  }
  function* of(node: RichNode, blockIndex: number): Generator<{ blockIndex: number; day: string }> {
    const at = storedTime(node.attrs?.[WRITTEN_AT])
    if (at !== null) yield { blockIndex, day: day(at) }
    for (const child of node.content ?? []) yield* of(child, blockIndex)
  }
  for (const [index, block] of (doc.content ?? []).entries()) yield* of(block, index)
}

export function tokenize(query: string): string[] {
  return [...new Set(fold(query).split(/\s+/).filter((t) => t.length > 0))]
}

// ---------------------------------------------------------------- what he looks for

/** One thing he looks for: a word, a trading term however it is written, or a day. */
export interface Term {
  /** As he typed it, folded. Found anywhere, also inside a longer word. */
  plain: string
  /** The same written another way: "didn't" for didnt, "order block" for orderblock, "FVG" for fair value gap, "4H" for 4hr. */
  other: string | null
  /** Several words that may also stand apart in the note. */
  words?: Term[]
  /** The Chicago day it names: a note started or written on that day is one too. */
  day?: string
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const WORD_START = '(?<![\\p{L}\\p{N}])'
const WORD_END = '(?![\\p{L}\\p{N}])'
const whole = (source: string): string => `${WORD_START}(?:${source})${WORD_END}`
/** The least of a word written in two that is looked for apart ("kill zone" for killzone). */
const LEAST_PART = 3

/** A word with an apostrophe or a hyphen where he typed none, and a long one written as two. */
function otherSpellings(token: string): string | null {
  const bare = token.replace(/(?<=\p{L})['’-](?=\p{L})/gu, '')
  if (!/^\p{L}{2,}$/u.test(bare)) return null
  const letters = [...bare]
  // A short one only as a whole word: "im" is "I'm", not the "i'm" of nothing else.
  if (letters.length <= 3) return whole(letters.join("['’]?"))
  const ways = [letters.join("['’-]?")]
  // He typed the hyphen himself: it may be a space there.
  if (/-/.test(token)) ways.push(token.split('-').map(escaped).join('[ -]?'))
  else if (letters.length > 2 * LEAST_PART) for (let at = LEAST_PART; at <= letters.length - LEAST_PART; at++) ways.push(`${WORD_START}${bare.slice(0, at)}[ -]${bare.slice(at)}`)
  return ways.join('|')
}

const UNITS: Readonly<Record<string, string>> = { m: 'm|mins?|minutes?', h: 'h|hrs?|hours?', d: 'd|days?', w: 'w|wks?|weeks?' }
const TIMEFRAME = new RegExp(`${WORD_START}(?:(\\d{1,3})[ -]?(${Object.values(UNITS).join('|')})|([hm])(\\d{1,3}))${WORD_END}`, 'u')

const oneWord = (token: string): Term => {
  const names = namesOfCode(token)
  return { plain: token, other: [otherSpellings(token), names && whole(names)].filter(Boolean).join('|') || null }
}

/** What a query asks for, thing by thing; a note has to have every one. */
export function termsOf(query: string, now = Date.now()): Term[] {
  let rest = fold(query).replace(/’/g, "'").replace(/\s+/g, ' ').trim()
  const terms: Term[] = []
  const words = (text: string): Term[] => tokenize(text).map(oneWord)
  const take = (from: number, to: number, term: (said: string) => Term): void => {
    const said = rest.slice(from, to)
    terms.push(term(said))
    rest = `${rest.slice(0, from)} ${rest.slice(to)}`
  }
  const named = /\d|day|dec|mon|tue|wed|thu|fri|sat|sun|morning|afternoon/.test(rest) ? dayNamed(rest, now) : null
  if (named) {
    const at = rest.indexOf(named.words)
    const [year, month, date] = named.day.split('-').map(Number) as [number, number, number]
    const name = MONTHS[month - 1]!
    // The day written out, whatever the year; a name of a weekday or "today" only as the word itself.
    const written = `0?${month}/0?${date}(?:/(?:20)?${year % 100})?|${name}[a-z]*\\.? 0?${date}(?:st|nd|rd|th)?|0?${date}(?:st|nd|rd|th)? (?:of )?${name}[a-z]*`
    if (at !== -1) take(at, at + named.words.length, (said) => ({ plain: said, other: /\d/.test(said) ? whole(written) : null, day: named.day }))
  }
  for (let name = looseTerm(rest); name; name = looseTerm(rest)) {
    const { code, source } = name
    take(name.from, name.to, (said) => ({ plain: said, other: whole(`${source}|${code}s?`), ...(/ /.test(said) ? { words: words(said) } : {}) }))
  }
  for (let frame = TIMEFRAME.exec(rest); frame; frame = TIMEFRAME.exec(rest)) {
    const [text, count, unit, letter, after] = frame
    const kind = (unit ?? letter)![0]!
    take(frame.index, frame.index + text.length, (said) => ({ plain: said, other: whole(`${count ?? after}[ -]?(?:${UNITS[kind]})|${kind}${count ?? after}`), ...(/ /.test(said) ? { words: words(said) } : {}) }))
  }
  return [...terms, ...words(rest)]
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const patterns = new WeakMap<Term, RegExp | null>()
/** The other ways of a term as one pattern, for text already folded. */
function otherOf(term: Term): RegExp | null {
  let known = patterns.get(term)
  if (known === undefined) patterns.set(term, (known = term.other ? new RegExp(term.other, 'gu') : null))
  return known
}

function has(folded: string, term: Term): boolean {
  if (folded === '') return false
  if (folded.includes(term.plain)) return true
  const other = otherOf(term)
  if (!other) return false
  other.lastIndex = 0
  return other.test(folded)
}

/** Where the terms stand in a folded text, in order, none over another. */
function ranges(folded: string, terms: readonly Term[]): Array<[number, number]> {
  const found: Array<[number, number]> = []
  const find = (term: Term): void => {
    const before = found.length
    for (let at = folded.indexOf(term.plain); at !== -1; at = folded.indexOf(term.plain, at + term.plain.length)) found.push([at, at + term.plain.length])
    const other = otherOf(term)
    if (other) other.lastIndex = 0
    if (other) for (const match of folded.matchAll(other)) if (match[0]) found.push([match.index, match.index + match[0].length])
    if (found.length === before) term.words?.forEach(find)
  }
  terms.forEach(find)
  found.sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = []
  for (const range of found) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([range[0], range[1]])
  }
  return merged
}

export function highlight(text: string, terms: ReadonlyArray<string | Term>): Segment[] {
  if (terms.length === 0 || text.length === 0) return text ? [{ text, match: false }] : []
  const segments: Segment[] = []
  let cursor = 0
  for (const [start, end] of ranges(fold(text), terms.map((term) => (typeof term === 'string' ? { plain: term, other: null } : term)))) {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), match: false })
    segments.push({ text: text.slice(start, end), match: true })
    cursor = end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false })
  return segments
}

function snippetAround(text: string, terms: readonly Term[]): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= SNIPPET_LENGTH) return flat
  const first = ranges(fold(flat), terms)[0]?.[0] ?? -1
  if (first === -1) return `${flat.slice(0, SNIPPET_LENGTH).trimEnd()}…`
  let start = Math.max(0, first - SNIPPET_BEFORE)
  if (start > 0) {
    const space = flat.indexOf(' ', start)
    if (space !== -1 && space < first) start = space + 1
  }
  const end = Math.min(flat.length, start + SNIPPET_LENGTH)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`
}

/** The piece of a text a row shows. When the note is called by the first line of its body, that is not said twice. */
function snippetOf(note: Note, text: string, terms: readonly Term[]): Segment[] {
  const snippet = snippetAround(text, terms)
  const isLabel = !note.title && snippet.replace(/…/g, '').trim() === noteLabel(note).replace(/…/g, '').trim()
  return isLabel ? [] : highlight(snippet, terms)
}

/** A place in a note, as the editor takes one: a block, a character of its text, and how many characters. */
export interface Place {
  blockIndex: number
  textOffset: number
  length: number
}

const textOf = (node: RichNode): string => (node.type === 'text' ? (node.text ?? '') : (node.content ?? []).map(textOf).join(''))
const captionOf = (picture: RichNode): string => String(picture.attrs?.caption ?? '')

/** A block's words as they are matched (a picture's are its caption), kept while the block is the same. */
const foldedBlocks = new WeakMap<RichNode, string>()
function foldedBlock(block: RichNode): string {
  let known = foldedBlocks.get(block)
  if (known === undefined) foldedBlocks.set(block, (known = fold(block.type === IMAGE_NODE ? captionOf(block) : textOf(block))))
  return known
}

/**
 * Where in a note what he looked for stands: the first block that holds the most of it (or the
 * caption of a picture), else the first line written on the day he named. Null when only the
 * title or a tag has it.
 */
export function placeOf(note: Pick<Note, 'content'>, terms: readonly Term[]): Place | null {
  if (terms.length === 0) return null
  const parts = terms.flatMap((term) => [term, ...(term.words ?? [])])
  let best: (Place & { held: number }) | null = null
  for (const [blockIndex, block] of (note.content.content ?? []).entries()) {
    const picture = block.type === IMAGE_NODE
    const folded = foldedBlock(block)
    const held = parts.filter((term) => has(folded, term)).length
    if (held === 0 || (best && held <= best.held)) continue
    const all = ranges(folded, terms)
    const [from] = all[0] ?? [0]
    let [, to] = all[0] ?? [0, 0]
    // Words he typed side by side are one place.
    for (const next of all.slice(1)) if (next[0] === to + 1) to = next[1]
    best = { blockIndex, textOffset: picture ? 0 : from, length: picture ? 0 : to - from, held }
  }
  if (best) return { blockIndex: best.blockIndex, textOffset: best.textOffset, length: best.length }
  const days = terms.map((term) => term.day)
  for (const { blockIndex, day } of writtenDays(note.content)) if (days.includes(day)) return { blockIndex, textOffset: 0, length: 0 }
  return null
}

/** A picture, and the piece of its words or its caption where what he looked for stands. */
export interface PictureMatch {
  attachmentId: string
  /** Its size in pixels, when the note knows it. */
  width?: number
  height?: number
  source: 'body' | 'caption'
  snippet: Segment[]
}

/**
 * The picture whose words hold the place (`placeOf`), for a row of Find: those words alone, so the
 * piece shown never runs on into another picture's. In a caption it is the picture's own. Null when the
 * place stands with no picture, or with one that has no words: the row says what it says without.
 */
export function pictureMatch(note: Note, terms: readonly Term[]): PictureMatch | null {
  const at = placeOf(note, terms)?.blockIndex ?? -1
  const set = setsOf(note.content).find(({ pictures, end }) => at >= pictures[0]! && at < end)
  if (!set) return null
  const blocks = note.content.content ?? []
  // Of several with nothing between them, the one right above the words.
  const picture = blocks[set.pictures.includes(at) ? at : set.pictures.at(-1)!]!
  const words = extractPlainText({ type: 'doc', content: set.words.map((index) => blocks[index]!) })
  const inCaption = blocks[at] === picture && (words === '' || ranges(foldedBlock(picture), terms).length > 0)
  const text = inCaption ? captionOf(picture).trim() : words
  if (text === '') return null
  const { attachmentId, naturalWidth, naturalHeight } = picture.attrs ?? {}
  return {
    attachmentId: String(attachmentId),
    width: Number(naturalWidth) || undefined,
    height: Number(naturalHeight) || undefined,
    source: inCaption ? 'caption' : 'body',
    snippet: snippetOf(note, text, terms)
  }
}

// ---------------------------------------------------------------- one letter wrong

/** Whether two words are one slip apart: a letter more, less or other, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return a === b
  let at = 0
  while (at < a.length && a[at] === b[at]) at++
  if (a.length !== b.length) return a.length > b.length ? a.slice(at + 1) === b.slice(at) : a.slice(at) === b.slice(at + 1)
  return a.slice(at + 1) === b.slice(at + 1) || (a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2))
}

const wordsIn = new WeakMap<Note, Set<string>>()
function vocabulary(note: Note): Set<string> {
  let known = wordsIn.get(note)
  if (!known) {
    const { title, body, captions, tags } = foldedOf(note)
    wordsIn.set(note, (known = new Set(`${title}\n${body}\n${captions}\n${tags.join(' ')}`.match(/\p{L}{3,}/gu) ?? [])))
  }
  return known
}

/** A word no note has, as the words of the notes one letter away from it (also from their start, while he is still typing). */
function repaired(term: Term, notes: readonly Note[]): Term | null {
  if (term.words) {
    const words = term.words.map((word) => (notes.some((note) => inNote(note, word)) ? word : repaired(word, notes)))
    return words.every((word) => word !== null) ? { ...term, words } : null
  }
  const { plain } = term
  if (!/^\p{L}{4,}$/u.test(plain)) return null
  const near = new Set<string>()
  for (const note of notes) {
    for (const word of vocabulary(note)) {
      if (oneSlip(plain, word) || (plain.length > 4 && word.length > plain.length + 1 && [-1, 0, 1].some((more) => oneSlip(plain, word.slice(0, plain.length + more))))) near.add(word)
    }
  }
  return near.size > 0 ? { ...term, other: whole([...near].join('|')) } : null
}

/** Where a note has a term: 0 nowhere, else what it is worth. */
function inNote(note: Note, term: Term): number {
  const { title, body, captions, tags } = foldedOf(note)
  const inTitle = has(title, term)
  const score = (inTitle ? 8 : 0) + (tags.some((t) => has(t, term)) ? 4 : 0) + (has(body, term) ? 2 : 0) + (has(captions, term) ? 1 : 0)
  const day = term.day !== undefined && daysOf(note).has(term.day) ? 6 : 0
  if (score + day > 0) return score + day + (inTitle && title.startsWith(term.plain) ? 2 : 0)
  const apart = term.words?.map((word) => inNote(note, word)) ?? [0]
  return apart.every((each) => each > 0) ? apart.reduce((sum, each) => sum + each, 0) : 0
}

export interface SearchOptions {
  /** Restrict to notes carrying this tag (case-insensitive). */
  tag?: string | null
  limit?: number
  /** The app's clock: what "today" and "monday" are. */
  now?: number
}

/**
 * Every query word must appear somewhere in the note (title, body, captions or tags), written as
 * he typed it or another way: without its apostrophe, as the code or the words of a trading term,
 * 4hr for 4H. A day ("today", "monday", "12/21") is also every note started or written on it.
 * Title matches rank first, then tags, then body; ties go to the most recently edited note.
 */
export function searchNotes(notes: Iterable<Note>, query: string, options: SearchOptions = {}): SearchResult[] {
  let terms = termsOf(query, options.now)
  const tagFilter = options.tag ? fold(options.tag) : null
  const live: Note[] = []
  for (const note of notes) if (note.deletedAt === null && (!tagFilter || note.tags.some((t) => fold(t) === tagFilter))) live.push(note)

  const find = (): Array<{ note: Note; score: number }> => {
    const found: Array<{ note: Note; score: number }> = []
    for (const note of live) {
      let score = 0
      const all = terms.every((term) => {
        const worth = inNote(note, term)
        score += worth
        return worth > 0
      })
      if (all) found.push({ note, score })
    }
    return found
  }
  let found = find()
  if (found.length === 0 && live.length > 0) {
    // Nothing at all: a word that no note has may have one letter wrong.
    const again = terms.map((term) => (live.some((note) => inNote(note, term) > 0) ? term : repaired(term, live)))
    if (again.every((term) => term !== null) && again.some((term, index) => term !== terms[index])) {
      terms = again
      found = find()
    }
  }

  found.sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt)
  const results: SearchResult[] = []
  const some = (folded: string): boolean => terms.some((term) => has(folded, term) || term.words?.some((word) => has(folded, word)))
  for (const { note, score } of typeof options.limit === 'number' ? found.slice(0, options.limit) : found) {
    const { title: fTitle, body: fBody, captions: fCaptions, tags: fTags } = foldedOf(note)
    let source: SearchResult['source'] = 'body'
    let snippetText = note.plainText
    if (terms.length > 0) {
      if (some(fBody)) source = 'body'
      else if (some(fCaptions)) {
        source = 'caption'
        snippetText = note.captions
      } else if (some(fTitle)) source = 'title'
      else if (fTags.some(some)) source = 'tag'
    }
    if (!snippetText.trim() && note.captions.trim()) snippetText = note.captions

    results.push({
      id: note.id,
      label: highlight(noteLabel(note), terms),
      snippet: snippetOf(note, snippetText, terms),
      source,
      tags: note.tags,
      matchedTags: note.tags.filter((t) => fold(t) === tagFilter || some(fold(t))),
      updatedAt: note.updatedAt,
      score,
      terms
    })
  }

  return results
}

/** All tags in use, most used first. */
export function collectTags(notes: Iterable<Note>): string[] {
  const counts = new Map<string, { tag: string; count: number }>()
  for (const note of notes) {
    if (note.deletedAt !== null) continue
    for (const tag of note.tags) {
      const key = fold(tag)
      const entry = counts.get(key)
      if (entry) entry.count++
      else counts.set(key, { tag, count: 1 })
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).map((e) => e.tag)
}
