/**
 * The open note takes in words written on his other computer without being opened again: only the
 * blocks that differ are replaced, so the caret, what is selected, the scroll place and Ctrl+Z stay
 * his. It is no step of his own: Ctrl+Z never takes the other computer's words out.
 */
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import { KEEP_TIMES } from './entryTimes'
import { freeSpan, standAt } from './freeLine'

const blocksOf = (doc: PMNode): PMNode[] => Array.from({ length: doc.childCount }, (_, index) => doc.child(index))

interface Hunk {
  /** Blocks `from` to `to` of what is here become `nextFrom` to `nextTo` of what is to be. */
  from: number
  to: number
  nextFrom: number
  nextTo: number
}

/** Where two lists of blocks differ, the longest run of blocks both have kept as it is. */
function differences(here: readonly PMNode[], next: readonly PMNode[]): Hunk[] {
  let start = 0
  while (start < here.length && start < next.length && here[start]!.eq(next[start]!)) start++
  let end = 0
  while (end < here.length - start && end < next.length - start && here[here.length - 1 - end]!.eq(next[next.length - 1 - end]!)) end++
  const rows = here.length - end - start
  const cols = next.length - end - start
  if (rows === 0 && cols === 0) return []
  const whole = { from: start, to: here.length - end, nextFrom: start, nextTo: next.length - end }
  // Two notes with nothing in common: worked out block by block it would take seconds and find nothing.
  if (rows === 0 || cols === 0 || rows * cols > 1_000_000) return [whole]
  const same = (row: number, col: number): boolean => here[start + row]!.eq(next[start + col]!)
  const longest = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1))
  for (let row = rows - 1; row >= 0; row--)
    for (let col = cols - 1; col >= 0; col--) longest[row]![col] = same(row, col) ? longest[row + 1]![col + 1]! + 1 : Math.max(longest[row + 1]![col]!, longest[row]![col + 1]!)
  const hunks: Hunk[] = []
  let [row, col] = [0, 0]
  while (row < rows || col < cols) {
    const [rowFrom, colFrom] = [row, col]
    while (row < rows || col < cols) {
      if (row < rows && col < cols && same(row, col)) break
      if (col >= cols || (row < rows && longest[row + 1]![col]! >= longest[row]![col + 1]!)) row++
      else col++
    }
    if (row > rowFrom || col > colFrom) hunks.push({ from: start + rowFrom, to: start + row, nextFrom: start + colFrom, nextTo: start + col })
    while (row < rows && col < cols && same(row, col)) {
      row++
      col++
    }
  }
  return hunks
}

const startsOf = (blocks: readonly PMNode[]): number[] => {
  const starts = [0]
  for (const block of blocks) starts.push(starts[starts.length - 1]! + block.nodeSize)
  return starts
}

/** The change that makes the note say `next`; null when it does already. */
export function changeTo(state: EditorState, next: PMNode): Transaction | null {
  const [here, wanted] = [blocksOf(state.doc), blocksOf(next)]
  const hunks = differences(here, wanted)
  if (hunks.length === 0) return null
  const [starts, nextStarts] = [startsOf(here), startsOf(wanted)]
  const { tr } = state
  // From the last to the first, so that the places of those before stay as they are.
  for (const hunk of hunks.reverse()) {
    let [from, to] = [starts[hunk.from]!, starts[hunk.to]!]
    let [nextFrom, nextTo] = [nextStarts[hunk.nextFrom]!, nextStarts[hunk.nextTo]!]
    // One block that says something else now: only the words in it that changed.
    if (hunk.to - hunk.from === 1 && hunk.nextTo - hunk.nextFrom === 1 && here[hunk.from]!.sameMarkup(wanted[hunk.nextFrom]!)) {
      const [old, now] = [here[hunk.from]!, wanted[hunk.nextFrom]!]
      const first = old.content.findDiffStart(now.content)
      const last = old.content.findDiffEnd(now.content as Parameters<typeof old.content.findDiffEnd>[0])
      if (first !== null && last) {
        const overlap = first - Math.min(last.a, last.b)
        const more = Math.max(0, overlap)
        ;[to, nextTo] = [from + 1 + last.a + more, nextFrom + 1 + last.b + more]
        ;[from, nextFrom] = [from + 1 + first, nextFrom + 1 + first]
      }
    }
    tr.replace(from, to, next.slice(nextFrom, nextTo))
  }
  // Only a hair's breadth of a cut can go wrong here; then the whole note is put in.
  if (!tr.doc.eq(next)) return state.tr.replaceWith(0, state.doc.content.size, next.content)
  return tr
}

/** How much of two blocks reads the same, from the front and from the back: 0 to 1. */
function alike(a: string, b: string): number {
  const least = Math.min(a.length, b.length)
  let front = 0
  while (front < least && a[front] === b[front]) front++
  let back = 0
  while (back < least - front && a[a.length - 1 - back] === b[b.length - 1 - back]) back++
  return (front + back) / Math.max(a.length, b.length, 1)
}

/**
 * Where a place in the note is once `tr` is done. Words that came in right at the caret go after it:
 * he writes on where he was. In a block that was replaced whole, it is the same place in the block
 * that says most of the same.
 */
export function placeAfter(state: EditorState, tr: Transaction, pos: number): number {
  const moved = Math.min(tr.mapping.map(pos, -1), tr.doc.content.size)
  const here = state.doc.resolve(pos)
  if (here.depth === 0 || !tr.mapping.mapResult(pos, -1).deletedAcross) return moved
  const old = here.node(1)
  const text = old.textContent
  let best = { score: 0.4, start: -1, node: old }
  tr.doc.forEach((node, start) => {
    if (node.type !== old.type) return
    const score = alike(text, node.textContent)
    if (score > best.score) best = { score, start, node }
  })
  if (best.start < 0) return moved
  const offset = pos - here.start(1)
  const first = old.content.findDiffStart(best.node.content)
  const last = old.content.findDiffEnd(best.node.content as Parameters<typeof old.content.findDiffEnd>[0])
  const inside = first === null || offset <= first ? offset : last && offset >= last.a ? offset - last.a + last.b : first
  return Math.min(best.start + 1 + inside, tr.doc.content.size)
}

/** Put `content` in the open note, the caret and what he sees staying where they are. */
export function putInPlace(editor: Editor, content: unknown): void {
  if (editor.isDestroyed) return
  const { state, view } = editor
  const came = state.schema.nodeFromJSON(content)
  // An empty line he clicked is not in what came: it stays above the same picture or words, under what
  // was written there at that very place, which belongs to the picture before it.
  const free = freeSpan(state)
  let at = 0
  let next: PMNode = came
  if (free) {
    const bare = EditorState.create({ doc: state.tr.delete(free.from, free.to).doc })
    const place = came.resolve(Math.min(changeTo(bare, came)?.mapping.map(free.from, 1) ?? free.from, came.content.size))
    at = place.depth === 0 ? place.pos : place.after(1)
    next = new Transform(came).insert(at, state.doc.slice(free.from, free.to).content).doc
  }
  const tr = changeTo(state, next)
  if (!tr) return
  const { selection } = state
  if (free) standAt(tr, { from: at, to: at + free.to - free.from })
  if (free && selection.from >= free.from && selection.to <= free.to) tr.setSelection(TextSelection.create(tr.doc, at + selection.from - free.from))
  else if (selection instanceof TextSelection) {
    const now = (pos: number): number => placeAfter(state, tr, pos)
    tr.setSelection(TextSelection.between(tr.doc.resolve(now(selection.anchor)), tr.doc.resolve(now(selection.head)), -1))
  }
  tr.setMeta(KEEP_TIMES, true).setMeta('addToHistory', false)

  const scroller = view.dom.closest<HTMLElement>('.focus-scroll')
  const anchor = scroller && scroller.scrollTop > 0 ? firstInSight(scroller, view.dom) : null
  const block = anchor && blockAt(state.doc, view.posAtDOM(anchor.element, 0))
  const put = block === null ? null : blockAt(tr.doc, placeAfter(state, tr, Math.min(block + 1, state.doc.content.size)))
  view.dispatch(tr)
  if (!scroller || !anchor) return
  // What he reads stays where it is on the screen. By its place in the note: the editor may have put
  // another line into the very element it was in.
  const now = put === null ? anchor.element : view.nodeDOM(put)
  if (now instanceof HTMLElement && now.isConnected) scroller.scrollTop += now.getBoundingClientRect().top - anchor.top
}

/** Where the note's own block at `pos` begins. */
function blockAt(doc: PMNode, pos: number): number | null {
  const { index, offset } = doc.childBefore(Math.min(pos + 1, doc.content.size))
  return index < doc.childCount ? offset : null
}

function firstInSight(scroller: HTMLElement, text: HTMLElement): { element: Element; top: number } | null {
  const from = scroller.getBoundingClientRect().top
  for (const element of text.children) {
    const { top, bottom } = element.getBoundingClientRect()
    if (bottom > from) return { element, top }
  }
  return null
}
