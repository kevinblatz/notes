/**
 * What a compact card on the board leaves out: the air in a note. An empty line (a paragraph
 * with nothing to read in it) and the extra line breaks in a run are "gaps". The card still
 * renders them and only hides them, so a note is never changed by being shown, the board and
 * the editor agree on which block is which, and switching "Compact cards" off shows them again.
 *
 * Pure functions of a note's content, shared with the unit tests.
 */
import { IMAGE_NODE } from './content'
import type { RichDoc, RichNode } from './types'

/** Spaces of every kind, and the characters that take no room at all. */
const BLANK = /^[\s​‌‍⁠﻿]*$/

function isBlankInline(node: RichNode): boolean {
  if (node.type === 'hardBreak') return true
  if (node.type === 'text') return BLANK.test(node.text ?? '')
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
  if (node.type === 'codeBlock') return BLANK.test((node.content ?? []).map((child) => child.text ?? '').join(''))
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

/** True when the note holds a picture anywhere: such a card is given room for it and for text. */
export function hasPicture(doc: RichDoc | RichNode): boolean {
  return (doc.content ?? []).some((node) => node.type === IMAGE_NODE || (node.content !== undefined && hasPicture(node)))
}
