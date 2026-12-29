/**
 * The pictures of the open note and the words that stand with them, on the editor's own document
 * (shared/pictureWords.ts says which words are whose; nothing is stored for it), and the one guard:
 * whatever happens to a picture, no line passes to another one by itself. Where one would, an empty
 * line is put above it, in the same step of undo. Taking that line out is his way of saying that
 * they belong together.
 */
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Mapping, ReplaceAroundStep, ReplaceStep, type Mappable } from '@tiptap/pm/transform'
import { IMAGE_NODE } from '@shared/content'
import { kindOf, pictureSets, type BlockKind, type PictureSet } from '@shared/pictureWords'
import type { RichNode } from '@shared/types'

export const isPicture = (node: PMNode | null | undefined): node is PMNode => node?.type.name === IMAGE_NODE

function holdsPicture(node: PMNode): boolean {
  let found = false
  if (!node.isTextblock) node.descendants((child) => ((found ||= isPicture(child)), !found))
  return found
}

/** A block that a change did not touch is the same object, so each is read once. */
const known = new WeakMap<PMNode, BlockKind>()
export function kindIn(node: PMNode): BlockKind {
  let kind = known.get(node)
  if (!kind) known.set(node, (kind = kindOf(node.type.name, node.type.name === 'paragraph' ? node.textContent : '', holdsPicture(node), node.attrs.caption)))
  return kind
}

export function kindsIn(doc: PMNode): BlockKind[] {
  const kinds: BlockKind[] = []
  for (let index = 0; index < doc.childCount; index++) kinds.push(kindIn(doc.child(index)))
  return kinds
}

/** The pictures and words a block is one of, their empty line counted in. */
export const setAround = (kinds: readonly BlockKind[], index: number): PictureSet | undefined => pictureSets(kinds).find((set) => index >= set.pictures[0]! && index < set.end)

const isPictureKind = (kind: BlockKind | undefined): boolean => kind === 'picture' || kind === 'snapshot'

/**
 * The first picture of the sheet that block `index` is on, -1 when it is on none. An empty line counts as
 * what is written on it would: one straight under a picture or its words is on their sheet. Found from
 * the block up, so that it costs nothing at a key, however long the note.
 */
export function sheetAt(kinds: readonly BlockKind[], index: number): number {
  let at = kinds[index] === 'empty' ? index - 1 : index
  while (kinds[at] === 'words') at--
  // The one kept for a picture's words ends nothing.
  if (kinds[at] === 'empty') at--
  if (!isPictureKind(kinds[at])) return -1
  while (kinds[at] === 'picture' && isPictureKind(kinds[at - 1])) at--
  return at
}

/** Where a top-level block starts. */
export function blockStart(doc: PMNode, index: number): number {
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  return pos
}

/** The place under a picture and its words. One inside a quote or a list: right after it. */
export function afterItsWords(doc: PMNode, pos: number): number {
  const $pos = doc.resolve(pos)
  const set = $pos.depth === 0 ? setAround(kindsIn(doc), $pos.index()) : undefined
  if (!set) return pos + doc.nodeAt(pos)!.nodeSize
  // The empty line kept for its words is still free: the next picture stands on it.
  return blockStart(doc, set.words.length > 0 ? set.end : set.pictures.at(-1)! + 1)
}

/** The words that stand with the picture at a place, as the note holds them. */
export function wordsUnder(doc: PMNode, pos: number): RichNode[] {
  const $pos = doc.resolve(pos)
  const set = $pos.depth === 0 ? setAround(kindsIn(doc), $pos.index()) : undefined
  return (set?.words ?? []).map((index) => doc.child(index).toJSON() as RichNode)
}

/** How many of the note's pictures stand before a place: which one the picture there is. */
export function picturesBefore(doc: PMNode, pos: number): number {
  let count = 0
  doc.nodesBetween(0, pos, (node) => void (isPicture(node) && count++))
  return count
}

// ---------------------------------------------------------------- no line passes to another picture by itself

/** Set on the step that puts a picture in over what he typed for it while it was read: from where to where, in the note before it. */
export const TYPED_FOR_IT = 'pictureWords.typed'
/** Set on the step in which he put a picture that brings no words right on top of a line himself: a line that stood with no picture is its words. */
export const ON_TOP = 'pictureWords.onTop'

/** A line of words, where it stands, and the pictures it stands with. */
interface Line {
  from: number
  to: number
  ids: ReadonlySet<string>
}
const NO_PICTURE: ReadonlySet<string> = new Set()

function linesOf(doc: PMNode): Line[] {
  const kinds = kindsIn(doc)
  const under = new Map<number, ReadonlySet<string>>()
  for (const { pictures, words } of pictureSets(kinds)) {
    const ids = new Set(pictures.map((index) => String(doc.child(index).attrs.attachmentId)))
    for (const index of words) under.set(index, ids)
  }
  const lines: Line[] = []
  doc.forEach((node, from, index) => {
    if (kinds[index] === 'words') lines.push({ from, to: from + node.nodeSize, ids: under.get(index) ?? NO_PICTURE })
  })
  return lines
}

/** Whether a change put a picture in, took one away or moved one. */
function touchesPicture(transactions: readonly Transaction[]): boolean {
  let found = false
  const look = (node: PMNode): boolean => ((found ||= isPicture(node)), !found)
  for (const tr of transactions) {
    tr.steps.forEach((step, index) => {
      if (found || !(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) return
      step.slice.content.descendants(look)
      if (step.to > step.from) tr.docs[index]!.nodesBetween(step.from, step.to, look)
    })
  }
  return found
}

const isUndo = (tr: Transaction): boolean => isHistoryTransaction((tr.getMeta('appendedTransaction') as Transaction | undefined) ?? tr)

/** A place in a line he did not touch, and the pictures the line stood with. */
interface Watched {
  pos: number
  side: 1 | -1
  ids: ReadonlySet<string>
}

/** Where the first line starts that holds a watched place and now stands only with pictures it did not stand with. Both lists go down the note. */
function firstStray(lines: readonly Line[], watched: readonly Watched[], mapping: Mappable): number | null {
  let next = 0
  for (const { pos, side, ids } of watched) {
    const at = mapping.map(pos, side)
    while (next < lines.length && lines[next]!.to <= at) next++
    const line = lines[next]
    if (line && line.from <= at && line.ids.size > 0 && ![...line.ids].some((id) => ids.has(id))) return line.from
  }
  return null
}

/** After a picture went in, away or somewhere else: a line he did not touch that would now stand with one it did not stand with gets an empty line above it. */
export function keepApart(transactions: readonly Transaction[], before: PMNode, state: EditorState): Transaction | null {
  if (!transactions.some((tr) => tr.docChanged) || !touchesPicture(transactions) || transactions.some(isUndo)) return null
  const typed = transactions.map((tr) => tr.getMeta(TYPED_FOR_IT) as { from: number; to: number } | undefined).find(Boolean)
  const onTop = transactions.some((tr) => tr.getMeta(ON_TOP) === true)
  const mapping = new Mapping(transactions.flatMap((tr) => tr.mapping.maps))
  const watched: Watched[] = []
  const watch = (from: number, side: 1 | -1, ids: Watched['ids']): void => {
    const { pos, deleted } = mapping.mapResult(from, side)
    if (!deleted) watched.push({ pos, side, ids })
  }
  for (const { from, to, ids } of linesOf(before)) {
    if (onTop && ids.size === 0) continue
    // What he typed for the picture goes with it: a whole line, or the end of the line he pasted at.
    const end = to - 1
    const typedEnd = typed !== undefined && end > typed.from && end <= typed.to
    if (!typedEnd || from + 1 < typed.from) watch(from, 1, ids)
    // Its end as well: a picture put in the middle of a line leaves two lines of it.
    if (!typedEnd) watch(end, -1, ids)
  }
  const tr = state.tr
  // Two for a line are enough; the number only keeps a fault from going round for ever.
  for (let round = 0; round < 40; round++) {
    const at = firstStray(linesOf(tr.doc), watched, tr.mapping)
    if (at === null) break
    tr.insert(at, state.schema.nodes.paragraph!.create())
  }
  return tr.docChanged ? tr : null
}

export const picturesApart = (): Plugin =>
  new Plugin({ key: new PluginKey('picturesApart'), appendTransaction: (transactions, old, state) => keepApart(transactions, old.doc, state) })
