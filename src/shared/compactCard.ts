/**
 * What a compact card on the board leaves out: the air in a note. An empty line (a paragraph
 * with nothing to read in it) and the extra line breaks in a run are "gaps". The card still
 * renders them and only hides them, so a note is never changed by being shown, the board and
 * the editor agree on which block is which, and switching "Compact cards" off shows them again.
 *
 * And how the blocks of any card stand to each other: a picture's words close under it, and room
 * before whatever starts next (`blockPlaces`).
 *
 * Pure functions of a note's content, shared with the unit tests.
 */
import { IMAGE_NODE, isBlank } from './content'
import { kindsOf, pictureSets } from './pictureWords'
import type { RichDoc, RichNode } from './types'

function isBlankInline(node: RichNode): boolean {
  if (node.type === 'hardBreak') return true
  if (node.type === 'text') return isBlank(node.text ?? '')
  return false
}

/** Blocks that only hold other blocks: a gap exactly when everything in them is one. */
const CONTAINERS = new Set(['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote'])

/**
 * True for a block with nothing in it to read or look at: an empty paragraph or heading (or one
 * of only spaces and line breaks), an empty code block, and a list, list item or quote made of
 * nothing else. A picture, a rule and anything unknown are never gaps.
 */
export function isGapBlock(node: RichNode): boolean {
  if (node.type === 'paragraph' || node.type === 'heading') return (node.content ?? []).every(isBlankInline)
  if (node.type === 'codeBlock') return isBlank((node.content ?? []).map((child) => child.text ?? '').join(''))
  if (CONTAINERS.has(node.type)) return (node.content ?? []).every(isGapBlock)
  return false
}

/**
 * For the inline content of one block, which nodes are gaps: a line break at the very start or
 * end of the text, every line break after the first in a run (so a run reads as one new line),
 * and blank text caught in between. One flag per node, in order.
 */
export function gapInlines(nodes: readonly RichNode[]): boolean[] {
  const flags: boolean[] = nodes.map(() => false)
  let first = 0
  while (first < nodes.length && isBlankInline(nodes[first]!)) first++
  let last = nodes.length - 1
  while (last >= first && isBlankInline(nodes[last]!)) last--
  for (let i = 0; i < nodes.length; i++) {
    if (i < first || i > last) flags[i] = true
  }
  // Between the first and last words: of each run of breaks (with blank text among them), the
  // first break stays and the rest of the run goes.
  let i = first
  while (i <= last) {
    if (nodes[i]!.type !== 'hardBreak') {
      i++
      continue
    }
    let end = i + 1
    while (end <= last && isBlankInline(nodes[end]!)) end++
    for (let j = i + 1; j < end; j++) flags[j] = true
    i = end
  }
  return flags
}

/**
 * How each block of a card stands (shared/pictureWords.ts says which words are whose), as class names
 * for the style sheet; '' stands as ever.
 *
 *  - `has-words`      a picture with words under it, and `is-first-word` the first block of those
 *  - `is-apart`       what starts anew after a picture and its words
 *  - `is-row-end`     the empty line under a picture without words: a compact card does not show it,
 *                     but the next picture does not stand in this one's row
 */
export function blockPlaces(blocks: RichNode[]): string[] {
  const kinds = kindsOf({ type: 'doc', content: blocks })
  const places = kinds.map(() => '')
  const isPicture = (index: number): boolean => kinds[index] === 'picture' || kinds[index] === 'snapshot'
  /** Something above is closed, by its words or by an empty line of its own: from there on, what starts anew starts apart. */
  let closed = false
  let apart = false
  for (const { pictures, words, end } of pictureSets(kinds)) {
    // A snapshot of the log right behind another picture stands in its row.
    if (!isPicture(pictures[0]! - 1)) apart = closed
    for (const index of pictures) places[index] = [apart ? 'is-apart' : '', words.length > 0 ? 'has-words' : ''].filter(Boolean).join(' ')
    if (words.length > 0) places[words[0]!] = 'is-first-word'
    else if (kinds[end - 1] === 'empty') places[end - 1] = 'is-row-end'
    else continue
    closed = true
    let next = end
    while (next < blocks.length && isGapBlock(blocks[next]!)) next++
    if (next < blocks.length) places[next] = 'is-apart'
  }
  return places
}

/** True when the note holds a picture anywhere: such a card is given room for it and for text. */
export function hasPicture(doc: RichDoc | RichNode): boolean {
  return (doc.content ?? []).some((node) => node.type === IMAGE_NODE || (node.content !== undefined && hasPicture(node)))
}
