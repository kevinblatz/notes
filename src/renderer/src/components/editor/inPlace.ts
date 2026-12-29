/**
 * The open note takes in words written on his other computer without being opened again: only the
 * blocks that differ are replaced, so the caret, what is selected, the scroll place and Ctrl+Z stay
 * his. It is no step of his own: Ctrl+Z never takes the other computer's words out.
 */
import type { Editor } from '@tiptap/core'
import { redo, undo } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Plugin, type Transaction } from '@tiptap/pm/state'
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

interface Line {
  from: number
  to: number
}
const isEmptyLine = (node: PMNode | null | undefined): boolean => node?.type.name === 'paragraph' && node.content.size === 0

/** The editor keeps a line to write on under a picture that ends the note, and he may stand on it: what came without one gets it. */
function withLastLine(note: PMNode, came: PMNode): PMNode {
  return isEmptyLine(note.lastChild) && came.lastChild?.type.name !== 'paragraph' ? came.copy(came.content.addToEnd(note.lastChild!)) : came
}

/** The empty line of the note he stands on, when in what came there are words on it or it is gone: from now on it is his alone. */
function takenLine(state: EditorState, came: PMNode): Line | null {
  const { empty, $from } = state.selection
  if (!empty || $from.depth !== 1 || !isEmptyLine($from.parent)) return null
  const change = changeTo(state, came)
  if (!change) return null
  const place = change.doc.resolve(placeAfter(state, change, $from.pos))
  return isEmptyLine(place.parent) ? null : { from: $from.before(), to: $from.after() }
}

/**
 * Where in what came a line of his own goes that stood at `pos` of the note (which is without it here), so that what he
 * writes next is in nobody else's line: above the same picture or words as before, or else under the same ones. And under
 * what was written there at that very place, which belongs to the picture before it.
 */
function placeFor(note: PMNode, pos: number, came: PMNode): number {
  if (note.childCount === 1 && isEmptyLine(note.firstChild)) return came.content.size
  const change = changeTo(EditorState.create({ doc: note }), came)
  const place = came.resolve(Math.min(change?.mapping.map(pos, 1) ?? pos, came.content.size))
  const at = place.depth === 0 ? place.pos : place.after(1)
  const same = (block: PMNode | null): Line | null => {
    if (!block || isEmptyLine(block)) return null
    const id: unknown = block.attrs.attachmentId
    const found: Line[] = []
    came.forEach((one, from) => void ((id ? one.attrs.attachmentId === id : one.eq(block)) && found.push({ from, to: from + one.nodeSize })))
    return found.length === 1 ? found[0]! : null
  }
  const { nodeBefore, nodeAfter } = note.resolve(Math.min(pos, note.content.size))
  const [above, below] = [same(nodeBefore), same(nodeAfter)]
  // They stand the other way round there: nothing to go by.
  if (above && below && above.to > below.from) return at
  return below?.from ?? Math.max(above?.to ?? 0, at)
}

const stepsOf = (state: EditorState): Plugin | undefined => state.plugins.find((plugin) => (plugin as unknown as { key: string }).key === 'history$')
/** `state` with these steps to take back and do again, and no others. */
const withSteps = (state: EditorState, history: Plugin, steps: unknown): Transaction => state.tr.setMeta(history, { redo: false, historyState: steps }).setMeta('addToHistory', false)

/**
 * Whether Ctrl+Z or Ctrl+Y, pressed on and on, would take out something of what `tr` puts in: he pressed Enter, and what
 * came stands between the two halves of his line now. Tried on the words alone, without the page.
 */
function wouldTakeOut(state: EditorState, tr: Transaction, history: Plugin): boolean {
  let start = EditorState.create({ doc: state.doc, plugins: [history] })
  start = start.apply(withSteps(start, history, history.getState(state)))
  const change = start.tr.setMeta('addToHistory', false)
  let came: Line[] = []
  for (const step of tr.steps) {
    const map = step.getMap()
    came = came.map(({ from, to }) => ({ from: map.map(from, -1), to: map.map(to, 1) }))
    map.forEach((_oldFrom, _oldTo, from, to) => void (to > from && came.push({ from, to })))
    change.step(step)
  }
  start = start.apply(change)
  return [undo, redo].some((press) => {
    let [now, places] = [start, came]
    for (;;) {
      let next: Transaction | null = null
      press(now, (one) => (next = one))
      if (!next) return false
      const { mapping } = next as Transaction
      for (const map of mapping.maps) {
        let takes = false
        map.forEach((from, to) => void (takes ||= places.some((place) => from < place.to && to > place.from)))
        if (takes) return true
        places = places.map(({ from, to }) => ({ from: map.map(from, 1), to: map.map(to, -1) }))
      }
      now = now.apply(next)
    }
  })
}

/** Put `content` in the open note, the caret and what he sees staying where they are. */
export function putInPlace(editor: Editor, content: unknown): void {
  if (editor.isDestroyed) return
  const { state, view } = editor
  const without = (line: Line | null): PMNode => (line ? state.tr.delete(line.from, line.to).doc : state.doc)
  const clicked = freeSpan(state)
  const came = withLastLine(without(clicked), state.schema.nodeFromJSON(content))
  // A line that is no part of what came, for he has only clicked it, or has yet to write on it.
  const own = clicked ?? takenLine(state, came)
  const at = own ? placeFor(without(own), own.from, came) : 0
  const tr = changeTo(state, own ? new Transform(came).insert(at, state.doc.slice(own.from, own.to).content).doc : came)
  if (!tr) return
  const { selection } = state
  if (own) standAt(tr, { from: at, to: at + own.to - own.from }, clicked?.written)
  if (own && selection.from >= own.from && selection.to <= own.to) tr.setSelection(TextSelection.create(tr.doc, at + selection.from - own.from))
  else if (selection instanceof TextSelection) {
    const now = (pos: number): number => placeAfter(state, tr, pos)
    tr.setSelection(TextSelection.between(tr.doc.resolve(now(selection.anchor)), tr.doc.resolve(now(selection.head)), -1))
  }
  tr.setMeta(KEEP_TIMES, true).setMeta('addToHistory', false)

  const scroller = view.dom.closest<HTMLElement>('.focus-scroll')
  const anchor = scroller && scroller.scrollTop > 0 ? firstInSight(scroller, view.dom) : null
  const block = anchor && blockAt(state.doc, view.posAtDOM(anchor.element, 0))
  const put = block === null ? null : blockAt(tr.doc, placeAfter(state, tr, Math.min(block + 1, state.doc.content.size)))
  const history = stepsOf(state)
  const startsAnew = history && wouldTakeOut(state, tr, history)
  view.dispatch(tr)
  // He can take back what he writes from now on.
  if (startsAnew) view.dispatch(withSteps(editor.state, history, history.spec.state!.init({}, state)))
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
