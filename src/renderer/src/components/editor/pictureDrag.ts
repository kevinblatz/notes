/**
 * Dragging a picture of the open note takes its words along, and it lands between two sheets or
 * lines, never inside one; a line shows where. One of several pictures with nothing between them
 * goes alone. A picture file dragged in from outside lands the same way.
 */
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { pictureSets } from '@shared/pictureWords'
import { KEEP_TIMES } from './entryTimes'
import { blockStart, isPicture, kindIn, kindsIn, ON_TOP, setAround } from './pictureWords'

/** From where to where in the note. */
interface Span {
  from: number
  to: number
}
/** A place in the note, and its height on the screen. */
interface Spot {
  pos: number
  y: number
}

/** What a drag of the picture that is block `index` takes along: its whole sheet, or only itself when it is one of several. */
export function carriedWith(doc: PMNode, index: number): Span {
  const set = setAround(kindsIn(doc), index)
  const [first, end] = set?.pictures.length === 1 ? [set.pictures[0]!, set.end] : [index, index + 1]
  return { from: blockStart(doc, first), to: blockStart(doc, end) }
}

/** Move the blocks of `span` to `pos`: one step of undo, every time kept. */
export function moveBlocks(state: EditorState, { from, to }: Span, pos: number): Transaction {
  const carried = state.doc.slice(from, to).content
  const tr = closeHistory(state.tr)
  if (!carried.content.some((node) => kindIn(node) === 'words')) tr.setMeta(ON_TOP, true)
  tr.delete(from, to)
  const at = tr.mapping.map(pos)
  tr.insert(at, carried)
  return tr.setSelection(NodeSelection.create(tr.doc, at)).setMeta(KEEP_TIMES, true).setMeta('uiEvent', 'drop')
}

/** Every place between two sheets or lines, down the note, its start and its end too. */
function edgesOf(doc: PMNode): number[] {
  const inside = new Set<number>()
  for (const { pictures, end } of pictureSets(kindsIn(doc))) for (let index = pictures[0]! + 1; index < end; index++) inside.add(index)
  const edges: number[] = []
  doc.forEach((_node, pos, index) => {
    if (!inside.has(index)) edges.push(pos)
  })
  return [...edges, doc.content.size]
}

/** The middle of the room between the two blocks at an edge, on the screen. */
function heightOf(view: EditorView, edge: number): number {
  const { nodeBefore, nodeAfter } = view.state.doc.resolve(edge)
  const box = (pos: number): DOMRect | undefined => (view.nodeDOM(pos) as HTMLElement | null)?.getBoundingClientRect()
  const above = nodeBefore ? box(edge - nodeBefore.nodeSize)?.bottom : undefined
  const below = nodeAfter ? box(edge)?.top : undefined
  return ((above ?? below ?? 0) + (below ?? above ?? 0)) / 2
}

/** The edge nearest to a height on the screen. They stand one under the other, so it is found by halving: only a few blocks are measured, however long the note. */
function nearestEdge(view: EditorView, y: number): Spot {
  const edges = edgesOf(view.state.doc)
  let low = 0
  let high = edges.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    if (heightOf(view, edges[middle]!) < y) low = middle + 1
    else high = middle
  }
  const under = { pos: edges[low]!, y: heightOf(view, edges[low]!) }
  if (low === 0) return under
  const over = { pos: edges[low - 1]!, y: heightOf(view, edges[low - 1]!) }
  return Math.abs(over.y - y) < Math.abs(under.y - y) ? over : under
}

type Point = Pick<MouseEvent, 'clientX' | 'clientY'>

/** Where a picture file from outside lands: in place of an empty line, right above a loose line at its very start, else at the nearest edge. */
function fileSpot(view: EditorView, { clientX, clientY }: Point): Spot {
  const pos = view.posAtCoords({ left: clientX, top: clientY })?.pos
  const $pos = pos === undefined ? null : view.state.doc.resolve(pos)
  if ($pos?.depth === 1 && $pos.parentOffset === 0) {
    const top = $pos.before()
    if (kindIn($pos.parent) === 'empty') {
      const box = (view.nodeDOM(top) as HTMLElement | null)?.getBoundingClientRect()
      return { pos: $pos.pos, y: box ? (box.top + box.bottom) / 2 : clientY }
    }
    if (!setAround(kindsIn(view.state.doc), $pos.index(0))) return { pos: top, y: heightOf(view, top) }
  }
  return nearestEdge(view, clientY)
}
export const dropPlace = (view: EditorView, point: Point): number => fileSpot(view, point).pos

/** Whether a picture is among the files dragged over the note: no other kind lands in it. */
const bringsPicture = (transfer: DataTransfer | null): boolean => Array.from(transfer?.items ?? []).some((item) => item.kind === 'file' && item.type.startsWith('image/'))

const dragKey = new PluginKey<Span | null>('pictureDrag')

export function pictureDrag(): Plugin<Span | null> {
  let carried: Span | null = null
  let line: HTMLElement | null = null
  const showLine = (view: EditorView, y: number): void => {
    const around = view.dom.parentElement!
    if (!line) {
      line = document.createElement('div')
      line.className = 'picset-drop'
      around.appendChild(line)
      view.dom.classList.add('is-placing-picture')
    }
    const box = around.getBoundingClientRect()
    const text = view.dom.getBoundingClientRect()
    Object.assign(line.style, { top: `${y - box.top}px`, left: `${text.left - box.left}px`, width: `${text.width}px` })
  }
  const hideLine = (view: EditorView): void => {
    line?.remove()
    line = null
    view.dom.classList.remove('is-placing-picture')
  }
  const end = (view: EditorView): void => {
    hideLine(view)
    carried = null
    if (dragKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(dragKey, null))
  }
  return new Plugin<Span | null>({
    key: dragKey,
    // What is being carried, only to show it paler; any change of the note ends that.
    state: {
      init: () => null,
      apply: (tr, value) => {
        const next = tr.getMeta(dragKey) as Span | null | undefined
        return next !== undefined ? next : tr.docChanged ? null : value
      }
    },
    props: {
      decorations: (state) => {
        const span = dragKey.getState(state)
        if (!span) return null
        const paler: Decoration[] = []
        state.doc.nodesBetween(span.from, span.to, (node, pos) => {
          paler.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-carried' }))
          return false
        })
        return DecorationSet.create(state.doc, paler)
      },
      handleDrop: (view, event, _slice, moved) => {
        if (!carried || !moved) return false
        const { from, to } = carried
        const { pos } = nearestEdge(view, event.clientY)
        end(view)
        if (pos < from || pos > to) view.dispatch(moveBlocks(view.state, { from, to }, pos).scrollIntoView())
        view.focus()
        return true
      },
      handleDOMEvents: {
        dragstart: (view, event) => {
          const shown = event.target instanceof Element ? event.target.closest('.node-noteImage') : null
          if (!shown) return false
          const { doc } = view.state
          const $pos = doc.resolve(view.posAtDOM(shown, 0))
          // One inside a quote or a list is dragged as ever.
          if ($pos.depth !== 0 || !isPicture($pos.nodeAfter)) return false
          const span = (carried = carriedWith(doc, $pos.index()))
          // A moment later: the picture the pointer carries is taken from the page as it is now.
          window.setTimeout(() => carried === span && view.dispatch(view.state.tr.setMeta(dragKey, span)))
          return false
        },
        dragover: (view, event) => {
          if (!carried && !bringsPicture(event.dataTransfer)) return false
          showLine(view, carried ? nearestEdge(view, event.clientY).y : fileSpot(view, event).y)
          event.preventDefault()
          return false
        },
        dragleave: (view, event) => {
          if (!(event.relatedTarget instanceof Node && view.dom.contains(event.relatedTarget))) hideLine(view)
          return false
        },
        drop: (view) => {
          hideLine(view)
          return false
        },
        dragend: (view) => {
          end(view)
          return false
        }
      }
    }
  })
}
