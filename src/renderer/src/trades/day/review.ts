/**
 * "Review this day" in the day's session log (spec 6.5). The review is ordinary note content: a
 * "Review" heading, then each prompt he answered in bold with his answer under it, so the day's
 * notes, snapshots and review stay one document he can read and edit like any note. Pure: the
 * window reads and writes it through day/sessionLogs.ts.
 *
 *   reviewOf(doc)          his answers as stored (null when the day has no review)
 *   withReview(doc, a)     the document with the review replaced (never a second one); with
 *                          nothing answered the review is taken out
 *   withoutReview(doc)     the document as the day page shows it (the review has its own section)
 */
import type { RichDoc, RichNode } from '@shared/types'

/** Good first, on purpose. */
export const REVIEW_PROMPTS = ['What did I do well?', 'What would I do differently?', 'One thing for tomorrow.'] as const
export const REVIEW_HEADING = 'Review'

export type ReviewAnswers = [string, string, string]

const textOf = (node: RichNode): string => (node.text ?? '') + (node.content ?? []).map(textOf).join('')
const levelOf = (node: RichNode): number => Number((node.attrs as { level?: number } | undefined)?.level ?? 2)
const isReviewHeading = (node: RichNode): boolean => node.type === 'heading' && textOf(node).trim() === REVIEW_HEADING

/** Where the review sits: from its heading to the next heading as big or bigger, or the end. */
function reviewRange(blocks: readonly RichNode[]): { from: number; to: number } | null {
  const from = blocks.findIndex(isReviewHeading)
  if (from === -1) return null
  const level = levelOf(blocks[from]!)
  let to = from + 1
  while (to < blocks.length && !(blocks[to]!.type === 'heading' && levelOf(blocks[to]!) <= level)) to++
  return { from, to }
}

export function reviewOf(doc: RichDoc): ReviewAnswers | null {
  const blocks = doc.content ?? []
  const range = reviewRange(blocks)
  if (!range) return null
  const answers: string[][] = [[], [], []]
  let current = -1
  for (const block of blocks.slice(range.from + 1, range.to)) {
    const text = textOf(block)
    const prompt = (REVIEW_PROMPTS as readonly string[]).indexOf(text.trim())
    if (prompt !== -1) current = prompt
    else if (current !== -1) answers[current]!.push(text)
  }
  return answers.map((lines) => lines.join('\n').trim()) as ReviewAnswers
}

/** The review as blocks: only what he answered. Each line of an answer is its own paragraph. */
export function reviewBlocks(answers: ReviewAnswers): RichNode[] {
  const blocks: RichNode[] = []
  answers.forEach((answer, index) => {
    const lines = answer.split(/\r?\n/).map((line) => line.trimEnd())
    if (answer.trim() === '') return
    blocks.push({ type: 'paragraph', content: [{ type: 'text', text: REVIEW_PROMPTS[index]!, marks: [{ type: 'bold' }] }] })
    for (const line of trimBlankEnds(lines)) blocks.push(line === '' ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text: line }] })
  })
  return blocks.length === 0 ? [] : [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: REVIEW_HEADING }] }, ...blocks]
}

function trimBlankEnds(lines: string[]): string[] {
  let start = 0
  let end = lines.length
  while (start < end && lines[start]!.trim() === '') start++
  while (end > start && lines[end - 1]!.trim() === '') end--
  return lines.slice(start, end)
}

const isBlank = (node: RichNode | undefined): boolean => !!node && node.type === 'paragraph' && textOf(node).trim() === ''

/** The document with this review in place of any earlier one; a first review goes at the end. */
export function withReview(doc: RichDoc, answers: ReviewAnswers): RichDoc {
  const blocks = [...(doc.content ?? [])]
  const review = reviewBlocks(answers)
  const range = reviewRange(blocks)
  if (range) {
    blocks.splice(range.from, range.to - range.from, ...review)
  } else {
    while (isBlank(blocks[blocks.length - 1])) blocks.pop()
    blocks.push(...review)
  }
  // The editor keeps an empty line at the end to write on.
  if (blocks.length === 0 || !isBlank(blocks[blocks.length - 1])) blocks.push({ type: 'paragraph' })
  return { type: 'doc', content: blocks }
}

export function withoutReview(doc: RichDoc): RichDoc {
  const blocks = doc.content ?? []
  const range = reviewRange(blocks)
  if (!range) return doc
  return { type: 'doc', content: [...blocks.slice(0, range.from), ...blocks.slice(range.to)] }
}

/** True when the document holds something besides empty lines and the review. */
export function hasWords(doc: RichDoc): boolean {
  return (doc.content ?? []).some((node) => !isBlank(node))
}
