/**
 * The organized write-up (reference prototype for decision 12b): the trader's own paragraph,
 * tidied by the app's Organize rules and sorted under short headings where the sentences can be
 * told apart. No wording is invented or dropped; the raw text is stored beside it, untouched,
 * and the write-up is always made again from the raw text, never from itself.
 */
import { classifyStatement, organizeNote, sharedKeys } from '@shared/organize'
import { tokenize, type Speller } from '@shared/spelling'
import type { RichDoc, RichNode } from '@shared/types'

export type HeadingKey = 'saw' | 'why' | 'happened' | 'felt' | 'lesson' | 'also'

export const HEADINGS: Record<HeadingKey, string> = {
  saw: 'What I saw',
  why: 'Why I took it',
  happened: 'What happened',
  felt: 'How I felt',
  lesson: 'Lesson',
  also: 'Also'
}
const ORDER: HeadingKey[] = ['saw', 'why', 'happened', 'felt', 'lesson', 'also']

export interface WriteUp {
  /** The whole text tidied (words, capitals, punctuation), in the order it was written. */
  tidy: string
  /** Under headings, when at least two different ones could be told apart; otherwise one section without a heading. */
  sections: Array<{ heading: HeadingKey | null; sentences: string[] }>
  wordsFixed: number
}

/** A sentence that gives the reason for the trade rather than describing the market. */
const WHY = /\b(?:because|since|that's why|thats why|reason|reasoning|bias|expecting|expected|my idea|the idea|plan was|i knew|i figured|i thought|my entry|wanted to see|looking for|so i took|so i went|so i entered|so instead)\b/i
/** A sentence that leans on the one before it stays with it. */
const LEANS = /^(?:after|afterwards|then|still|so|but|and|or|plus|also|it|its|it's|that|that's|this|these|those|they|again|which|because|since|though|tho|instead|same|even)\b/i

function sentencesOf(paragraph: string): string[] {
  const tokens = tokenize(paragraph)
  const out: string[] = []
  let start = 0
  for (const token of tokens) {
    if (!token.sentenceStart || token === tokens[0]) continue
    let cut = token.from
    while (cut > start && !/\s/.test(paragraph[cut - 1]!)) cut--
    const sentence = paragraph.slice(start, cut).trim()
    if (sentence) out.push(sentence)
    start = cut
  }
  const last = paragraph.slice(start).trim()
  if (last) out.push(last)
  return out
}

export function headingOf(sentence: string): HeadingKey | null {
  const { topic, scores } = classifyStatement(sentence)
  if (topic === 'lessons') return 'lesson'
  if (topic === 'mindset') return 'felt'
  if (topic === 'trades') return 'happened'
  if (topic === 'setup') return WHY.test(sentence) ? 'why' : 'saw'
  // No clear winner: a result or a feeling that is at least there.
  if (scores.trades >= 2 && scores.trades > scores.setup) return 'happened'
  return null
}

/** What the trade reader found in one sentence, as a heading: the write-up and the fields then agree. */
export type SentenceVote = (sentence: string) => HeadingKey | null

const HAPPENED = new Set(['kind', 'pnl', 'r', 'outcome', 'winners', 'losers', 'breakevens', 'tradeCount', 'entryPrice', 'exitPrice', 'stopPrice', 'targetPrice', 'contracts', 'accounts', 'leg', 'resultPoints', 'mistake', 'entryTime', 'exitTime', 'window'])
const LESSON = new Set(['rule', 'newRule', 'rulesAll'])
const SAW = new Set(['confluence', 'bias', 'session', 'setup', 'timeframe', 'instrument', 'direction'])

/** The heading the reader's fields give a sentence: results first, then feelings, rules, the market. */
export function voteFromFields(fields: readonly string[]): HeadingKey | null {
  if (fields.some((field) => HAPPENED.has(field))) return 'happened'
  if (fields.includes('mindset')) return 'felt'
  if (fields.some((field) => LESSON.has(field))) return 'lesson'
  if (fields.some((field) => SAW.has(field))) return 'saw'
  return null
}

export function organizeWriteUp(raw: string, speller: Speller, vote: SentenceVote = () => null): WriteUp {
  const paragraphs: RichNode[] = raw.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
  const doc: RichDoc = { type: 'doc', content: paragraphs.length > 0 ? paragraphs : [{ type: 'paragraph' }] }
  const organized = organizeNote({ doc, title: null }, speller, { mode: 'tidy' })
  const lines = (organized.doc.content ?? []).map((node) => (node.content ?? []).map((child) => child.text ?? '').join('')).filter(Boolean)
  const sentences = lines.flatMap(sentencesOf)
  const headings: Array<HeadingKey | null> = []
  let previousKeys = new Set<string>()
  sentences.forEach((sentence, index) => {
    const own = headingOf(sentence)
    const keys = sharedKeys(sentence)
    const previous = index > 0 ? headings[index - 1]! : null
    const continues = [...keys].some((key) => previousKeys.has(key))
    // A sentence with no clear subject goes with the one before it when it leans on it, names the same level, or
    // is only a few words ("BIG HELP."); otherwise where the reader's own reading of it points.
    const few = tokenize(sentence).length <= 3
    const voted = own ?? vote(sentence)
    headings.push(voted ?? (previous && (LEANS.test(sentence) || continues || few) ? previous : null))
    previousKeys = keys
  })
  const tidy = lines.join('\n')
  const distinct = new Set(headings.filter((heading): heading is HeadingKey => heading !== null))
  if (sentences.length < 3 || distinct.size < 2) return { tidy, sections: [{ heading: null, sentences }], wordsFixed: organized.wordsFixed }
  const sections = ORDER.map((heading) => ({ heading, sentences: sentences.filter((_, index) => (headings[index] ?? 'also') === heading) })).filter((section) => section.sentences.length > 0)
  return { tidy, sections, wordsFixed: organized.wordsFixed }
}

/** The write-up as a note document: a small heading and a paragraph per section. */
export function writeUpDoc(writeUp: WriteUp): RichDoc {
  const content: RichNode[] = []
  for (const section of writeUp.sections) {
    if (section.heading) content.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: HEADINGS[section.heading] }] })
    content.push({ type: 'paragraph', content: [{ type: 'text', text: section.sentences.join(' ') }] })
  }
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }
}
