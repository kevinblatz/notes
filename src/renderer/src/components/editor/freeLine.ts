/**
 * A click in the open note that is on no line and no picture. What he clicks is what he gets: on a
 * picture's sheet he writes on it, and above, between or under the sheets he writes right there, on
 * a line of its own that is on none of them.
 *
 * Such a line is only there for him to write on. As long as it is empty it is no part of the note:
 * the click changes and saves nothing, is no step of undo, and the line goes when he goes elsewhere.
 */
import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, Selection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { pictureSets, type BlockKind } from '@shared/pictureWords'
import type { RichDoc } from '@shared/types'
import { blockStart, isPicture, kindsIn } from './pictureWords'
import { syncSelectionFromPage } from './selection'

/** From where to where in the note: the lines put in for him, while there is nothing on them. */
interface Span {
  from: number
  to: number
}
type Point = Pick<MouseEvent, 'clientX' | 'clientY'>

const freeLineKey = new PluginKey<Span | null>('freeLine')
const EMPTY_LINE = 2

function nothingOn(doc: PMNode, { from, to }: Span): boolean {
  let empty = to > from
  doc.nodesBetween(from, to, (node) => ((empty &&= node.type.name === 'paragraph' && node.content.size === 0), false))
  return empty
}

/** Where the lines put in for him stand, while they do, and the word that they stand there. */
export const freeSpan = (state: EditorState): Span | null => freeLineKey.getState(state) ?? null
export const standAt = (tr: Transaction, span: Span): Transaction => tr.setMeta(freeLineKey, span)

/** The open note as it is stored: without the lines put in for him that have nothing on them yet. */
export function noteIn({ state }: Editor): RichDoc {
  const span = freeLineKey.getState(state)
  return (span ? state.tr.delete(span.from, span.to).doc : state.doc).toJSON() as RichDoc
}

/**
 * The line for a click between two blocks, right before block `index`: which block it is once `add`
 * empty lines are put in there. Null when no sheet is next to it, and the editor knows what to do.
 */
export function lineFor(kinds: readonly BlockKind[], index: number): { at: number; add: number } | null {
  if (index === 0) return kinds[0] === 'picture' || kinds[0] === 'snapshot' ? { at: 0, add: 1 } : null
  const above = index - 1
  const set = pictureSets(kinds).find(({ pictures, words, end }) => above >= pictures[0]! && above < end + (words.length > 0 && kinds[end] === 'empty' ? 1 : 0))
  if (!set) return null
  const { pictures, words, end } = set
  if (words.length === 0) {
    // A picture with no words yet gets them first.
    const line = pictures.at(-1)! + 1
    return { at: line, add: line < end ? 0 : 1 }
  }
  if (above === end) return { at: index, add: kinds[index] === 'empty' ? 0 : 1 }
  if (above < end - 1) return null
  return kinds[end] === 'empty' ? lineFor(kinds, end + 1) : { at: end + 1, add: 2 }
}

const boxOf = (view: EditorView, pos: number): DOMRect | undefined => (view.nodeDOM(pos) as HTMLElement | null)?.getBoundingClientRect()

/** The first block that ends under a height on the screen, by halving, so only a few are measured; the number of blocks when all end above it. */
function blockAt(view: EditorView, y: number): { index: number; top: number } {
  const starts: number[] = []
  view.state.doc.forEach((_node, pos) => starts.push(pos))
  let low = 0
  let high = starts.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((boxOf(view, starts[middle]!)?.bottom ?? y) <= y) low = middle + 1
    else high = middle
  }
  return { index: low, top: low < starts.length ? (boxOf(view, starts[low]!)?.top ?? y) : Infinity }
}

/** The caret on the line that is his for this click. False when he clicked a line or a picture. */
function writeThere(view: EditorView, { clientY }: Point): boolean {
  const { doc, schema, tr } = view.state
  const kinds = kindsIn(doc)
  const { index, top } = blockAt(view, clientY)
  let before = index
  if (top <= clientY) {
    // The empty line under a picture's words is outside the sheet for him as well.
    if (kinds[index] !== 'empty' || !pictureSets(kinds).some(({ words, end }) => words.length > 0 && end === index)) return false
    before = index + 1
  }
  const line = lineFor(kinds, before)
  if (!line) return false
  const { at, add } = line
  // `at` is where the line stands in the end: of the lines put in it is the last.
  let from = blockStart(doc, add > 0 ? at - add + 1 : at)
  if (add > 0) {
    tr.insert(from, Array.from({ length: add }, () => schema.nodes.paragraph!.create()))
    // One he left empty before is gone with it.
    const old = freeLineKey.getState(view.state)
    if (old) tr.delete(tr.mapping.map(old.from), tr.mapping.map(old.to, -1))
    if (old && old.from < from) from -= old.to - old.from
    tr.setMeta(freeLineKey, { from, to: from + add * EMPTY_LINE } satisfies Span)
      .setMeta('addToHistory', false)
      .setMeta('preventUpdate', true)
  }
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(from + Math.max(0, add - 1) * EMPTY_LINE + 1))).scrollIntoView())
  return true
}

/** A click in the open space around the text: under it all he writes on at the end, and beside a line on that line, at the end of it he clicked. */
export function clickAround(editor: Editor, point: Point): void {
  const { view } = editor
  const { doc, tr } = view.state
  if (writeThere(view, point)) return view.focus()
  if (blockAt(view, point.clientY).index === doc.childCount) {
    editor.commands.focus('end')
    return view.focus()
  }
  const text = view.dom.getBoundingClientRect()
  const found = view.posAtCoords({ left: text.left + 1, top: point.clientY })
  if (!found) return view.focus()
  const onPicture = found.inside >= 0 && isPicture(doc.nodeAt(found.inside))
  view.dispatch(tr.setSelection(onPicture ? NodeSelection.create(doc, found.inside) : Selection.near(doc.resolve(found.pos))))
  view.focus()
  if (onPicture || point.clientX < text.right) return
  // Right of it: where the line ends as it is shown, which only the page knows.
  view.dom.ownerDocument.getSelection()?.modify('move', 'forward', 'lineboundary')
  syncSelectionFromPage(editor)
}

export function freeLine(): Plugin<Span | null> {
  /** While the mouse is down nothing moves under it. */
  let pressed = false
  const leave = (view: EditorView): void => {
    if (pressed || view.isDestroyed) return
    const span = freeLineKey.getState(view.state)
    const { from, to } = view.state.selection
    if (!span || (from >= span.from && to <= span.to)) return
    view.dispatch(view.state.tr.delete(span.from, span.to).setMeta(freeLineKey, null).setMeta('addToHistory', false).setMeta('preventUpdate', true))
  }
  return new Plugin<Span | null>({
    key: freeLineKey,
    state: {
      init: () => null,
      apply: (tr, value) => {
        const put = tr.getMeta(freeLineKey) as Span | null | undefined
        if (put !== undefined) return put
        if (!value || !tr.docChanged) return value
        const span = { from: tr.mapping.map(value.from), to: tr.mapping.map(value.to, -1) }
        return nothingOn(tr.doc, span) ? span : null
      }
    },
    props: {
      handleClick: (view, _pos, event) => event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey && writeThere(view, event)
    },
    view: (view) => {
      const page = view.dom.ownerDocument
      const down = (): void => void (pressed = true)
      const up = (): void => {
        pressed = false
        // After the editor has read the click itself.
        setTimeout(() => leave(view))
      }
      page.addEventListener('pointerdown', down, true)
      page.addEventListener('pointerup', up, true)
      page.addEventListener('pointercancel', up, true)
      return {
        update: leave,
        destroy: () => {
          page.removeEventListener('pointerdown', down, true)
          page.removeEventListener('pointerup', up, true)
          page.removeEventListener('pointercancel', up, true)
        }
      }
    }
  })
}
