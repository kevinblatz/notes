/**
 * Where he clicks in the open note he writes. On a line the editor sees to it. Everywhere else it is
 * seen to here: beside a line he writes on that line, on or beside a picture right under it, and in the
 * free room above, between and under the sheets right there, on a line of its own that is on none of
 * them. While the mouse is in that room a thin line shows where it would be.
 *
 * Where he presses is what counts, as it stood then: the press alone moves the caret, which can move
 * what lies under the mouse, and a hand slips a little before it lets go.
 *
 * Such a line is only there for him to write on. As long as it is empty it is no part of the note:
 * the click changes and saves nothing, is no step of undo, and the line goes when he goes elsewhere.
 * One he wrote on and cleared goes with the step that cleared it: the undo that brings his words back
 * brings back the line they stood on.
 */
import type { Editor } from '@tiptap/core'
import { isHistoryTransaction, redoDepth } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { BlockKind, PictureSet } from '@shared/pictureWords'
import type { RichDoc } from '@shared/types'
import { NEAR } from '../../lib/hand'
import { sheetsKey } from './pictureSheets'
import { blockStart, isPicture, kindsIn, setAround, sheetAt } from './pictureWords'
import { syncSelectionFromPage } from './selection'

/** From where to where in the note: the lines put in for him. */
interface Span {
  from: number
  to: number
}
interface Put extends Span {
  /** There is nothing on them. */
  empty: boolean
  /** There was. */
  written: boolean
  /** So many they were when they went, with a step of his that can bring them back; 0 while they stand. */
  gone: number
}
type Point = Pick<MouseEvent, 'clientX' | 'clientY'>

const freeLineKey = new PluginKey<readonly Put[]>('freeLine')
const EMPTY_LINE = 2

function nothingOn(doc: PMNode, { from, to }: Span): boolean {
  let empty = true
  doc.nodesBetween(from, to, (node) => ((empty &&= node.type.name === 'paragraph' && node.content.size === 0), false))
  return empty
}

const isOn = ({ selection }: EditorState, { from, to }: Span): boolean => selection.from >= from && selection.to <= to
const emptyOnes = (state: EditorState): Put[] => (freeLineKey.getState(state) ?? []).filter(({ empty }) => empty)

/** Where the lines put in for him stand that he is on, while there is nothing on them, and the word that they stand there. */
export const freeSpan = (state: EditorState): (Span & Pick<Put, 'written'>) | null => emptyOnes(state).find((put) => isOn(state, put)) ?? null
export const standAt = (tr: Transaction, { from, to }: Span, written = false): Transaction => tr.setMeta(freeLineKey, { from, to, written })

/**
 * Takes off lines put in for him that he has left with nothing on them; null when there are none. Those he wrote on and
 * cleared go with the last step, as the history takes in what is said to come of another change; and while what he took
 * back can still be done again they stay, for it is done where they stand.
 */
export function leaving(state: EditorState): Transaction | null {
  const put = emptyOnes(state).find((one) => !isOn(state, one) && !(one.written && redoDepth(state) > 0))
  if (!put) return null
  const tr = state.tr.delete(put.from, put.to).setMeta('preventUpdate', true)
  return put.written ? tr.setMeta('appendedTransaction', state.tr) : tr.setMeta('addToHistory', false)
}

/** The open note as it is stored: without the lines put in for him that have nothing on them. */
export function noteIn({ state }: Editor): RichDoc {
  const { tr } = state
  let start = Infinity
  // From the last to the first; one can stand among the lines of another.
  for (const { from, to } of emptyOnes(state).sort((a, b) => b.to - a.to || a.from - b.from)) {
    if (from >= start) continue
    tr.delete(from, Math.min(to, start))
    start = from
  }
  return tr.doc.toJSON() as RichDoc
}

/** An empty line that lies on no sheet, whatever is written on it. */
const isFree = (kinds: readonly BlockKind[], index: number): boolean => kinds[index] === 'empty' && sheetAt(kinds, index) < 0

/** The line for the first words of pictures that have none: the empty one under them, or one put in. */
const firstWords = ({ pictures, end }: PictureSet): { at: number; add: number } => {
  const at = pictures.at(-1)! + 1
  return { at, add: at < end ? 0 : 1 }
}

/**
 * The line for a click between two blocks, right before block `index`: which block it is once `add`
 * empty lines are put in there. It is on no sheet, so under one an empty line comes before it. Null
 * between two lines with no sheet next to them: the nearer of the two is meant.
 */
export function lineFor(kinds: readonly BlockKind[], index: number): { at: number; add: number } | null {
  const above = index - 1
  const set = setAround(kinds, above)
  // Under it all, the last picture has no words yet: it gets them first.
  if (index === kinds.length && set?.words.length === 0) return firstWords(set)
  const under = set !== undefined || (kinds[above] === 'empty' && !isFree(kinds, above))
  if ((index < kinds.length || index === 0) && !under && kinds[index] !== 'picture' && kinds[index] !== 'snapshot') return null
  // Inside a sheet.
  if (set && index < set.end) return null
  if (isFree(kinds, above)) return { at: above, add: 0 }
  if (isFree(kinds, index)) return { at: index, add: 0 }
  if (kinds[index] === 'empty') return lineFor(kinds, index + 1)
  // An empty line ends the words above; right under a picture the first one is kept for its words.
  const apart = !set ? 0 : set.words.length > 0 || kinds[above] === 'empty' ? 1 : 2
  return { at: index + apart, add: apart + 1 }
}

const elementAt = (view: EditorView, index: number): HTMLElement | null => (index >= 0 && index < view.state.doc.childCount ? (view.nodeDOM(blockStart(view.state.doc, index)) as HTMLElement | null) : null)
const boxAt = (view: EditorView, index: number): DOMRect | undefined => elementAt(view, index)?.getBoundingClientRect()

/** The first block that ends under a height on the screen, by halving, so only a few are measured; the number of blocks when all end above it. */
function blockAt(view: EditorView, y: number): { index: number; top: number } {
  const starts: number[] = []
  view.state.doc.forEach((_node, pos) => starts.push(pos))
  const box = (index: number): DOMRect | undefined => (view.nodeDOM(starts[index]!) as HTMLElement | null)?.getBoundingClientRect()
  let low = 0
  let high = starts.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((box(middle)?.bottom ?? y) <= y) low = middle + 1
    else high = middle
  }
  return { index: low, top: low < starts.length ? (box(low)?.top ?? y) : Infinity }
}

/** A line of his own for a click, as `lineFor` has it, and between which two heights it is free there. */
interface Free {
  at: number
  add: number
  top: number
  bottom: number
}

/** The line that is his for a click at this height. Null on a line or a picture, and where the nearest line is meant. */
function freeAt(view: EditorView, y: number): Free | null {
  const { doc } = view.state
  const sheets = sheetsKey.getState(view.state)
  const kinds = sheets?.kinds ?? kindsIn(doc)
  const { index, top } = blockAt(view, y)
  let before = index
  if (top <= y) {
    // The empty line under a sheet is free room for him as well, unless he is on it already.
    if (kinds[index] !== 'empty' || isFree(kinds, index) || setAround(kinds, index) || sheets?.caret === index) return null
    before = index + 1
  }
  const line = lineFor(kinds, before)
  if (!line) return null
  const gap = before - (top <= y ? 2 : 1)
  const from = boxAt(view, gap)?.bottom ?? -Infinity
  // So close under the last line he means that line.
  if (before === doc.childCount && !setAround(kinds, gap) && kinds[gap] !== 'empty' && y - from < NEAR) return null
  return { ...line, top: from, bottom: boxAt(view, before)?.top ?? Infinity }
}

/** What stands there stays where it is on the screen while something above it changes, as far as the note scrolls. */
function hold(view: EditorView, index: number, change: () => void): void {
  const [element, scroller] = [elementAt(view, index), view.dom.closest<HTMLElement>('.focus-scroll')]
  const top = element?.getBoundingClientRect().top
  change()
  if (scroller && element?.isConnected && top !== undefined) scroller.scrollTop += element.getBoundingClientRect().top - top
}

/** The caret on a line of his own. */
function writeFree(view: EditorView, { at, add }: Pick<Free, 'at' | 'add'>): void {
  const { doc, schema, tr } = view.state
  // `at` is where the line stands in the end: of the lines put in it is the last.
  const from = blockStart(doc, add > 0 ? at - add + 1 : at)
  if (add > 0) {
    tr.insert(from, Array.from({ length: add }, () => schema.nodes.paragraph!.create()))
    standAt(tr, { from, to: from + add * EMPTY_LINE })
      .setMeta('addToHistory', false)
      .setMeta('preventUpdate', true)
  }
  view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(from + Math.max(0, add - 1) * EMPTY_LINE + 1))).scrollIntoView())
}

/**
 * On from the title into a note that begins with a picture. One that has no words yet gets them first: he put the chart
 * in, and then named the note. Else he is on a line of his own above it, as a click up there gives him, and not in front
 * of the words under it. False where the note begins with anything else.
 */
export function writeFromTitle(view: EditorView): boolean {
  const kinds = kindsIn(view.state.doc)
  const set = setAround(kinds, 0)
  const line = set && (set.words.length > 0 ? lineFor(kinds, 0) : firstWords(set))
  if (line) writeFree(view, line)
  return !!line
}

const LINES = 'p, h1, h2, h3, pre'
type Side = 'backward' | 'forward'

const awayFrom = (line: Element, y: number): number => {
  const { top, bottom } = line.getBoundingClientRect()
  return Math.max(top - y, y - bottom, 0)
}

/** The line nearest to a height on the screen: one of the block there, between two blocks one of either. */
function lineAt(view: EditorView, y: number): HTMLElement | null {
  const { index, top } = blockAt(view, y)
  let nearest: HTMLElement | null = null
  for (const block of [top <= y ? null : elementAt(view, index - 1), elementAt(view, index)]) {
    for (const line of !block || block.matches('.node-noteImage') ? [] : block.matches(LINES) ? [block] : block.querySelectorAll<HTMLElement>(LINES)) {
      if (!nearest || awayFrom(line, y) < awayFrom(nearest, y)) nearest = line
    }
  }
  return nearest
}

/** A place on a line, or before or after all that stands on that row of it. */
interface Place {
  pos: number
  side: Side | null
}

/** The place on the line nearest to a click beside it: at its start when the click is left of it, at its end right of it. */
function besideAt(view: EditorView, { clientX, clientY }: Point, way?: Side): Place | null {
  const { doc } = view.state
  const line = lineAt(view, clientY)
  if (!line) {
    // A line across has no words: on under it.
    const $under = doc.resolve(blockStart(doc, Math.min(blockAt(view, clientY).index + 1, doc.childCount)))
    const near = Selection.findFrom($under, 1, true) ?? Selection.findFrom($under, -1, true)
    return near && { pos: near.head, side: null }
  }
  // Where its words are, without the room around them.
  const box = line.getBoundingClientRect()
  const room = getComputedStyle(line)
  const [left, right] = [box.left + parseFloat(room.paddingLeft), box.right - parseFloat(room.paddingRight)]
  const [top, bottom] = [box.top + parseFloat(room.paddingTop), box.bottom - parseFloat(room.paddingBottom)]
  const within = (value: number, from: number, to: number): number => Math.max(from + 2, Math.min(value, to - 2))
  const side = way ?? (clientX < left ? 'backward' : clientX > right ? 'forward' : null)
  const $line = doc.resolve(view.posAtDOM(line.querySelector('code') && line.matches('pre') ? line.querySelector('code')! : line, 0))
  const found = view.posAtCoords({ left: side ? left + 2 : within(clientX, left, right), top: within(clientY, top, bottom) })?.pos ?? $line.pos
  return { pos: Math.max($line.start(), Math.min(found, $line.end())), side }
}

/** The caret there. */
function writeAt(view: EditorView, place: Place | null): void {
  if (place) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, place.pos)))
  view.focus()
  if (!place?.side) return
  // Where a row of a long line begins and ends as it is shown only the page knows.
  view.dom.ownerDocument.getSelection()?.modify('move', place.side, 'lineboundary')
  syncSelectionFromPage(view)
}

/** What a click means where it is: a line of his own, a place beside a line, or a place in its words, where the page itself puts the caret. None of them on a picture and on a button. */
interface Meant {
  /** The note it is read from. */
  doc: PMNode
  free?: Free
  beside?: Place
  on?: number
}
function meantAt(view: EditorView, event: MouseEvent): Meant {
  const { doc } = view.state
  const free = freeAt(view, event.clientY)
  if (free) return { doc, free }
  const { index } = blockAt(view, event.clientY)
  if (isPicture(doc.maybeChild(index)) || (event.target instanceof Element && event.target.closest('input, label, button'))) return { doc }
  const box = lineAt(view, event.clientY)?.getBoundingClientRect()
  // On the last pixel of a line the page already means the next one.
  if (box && box.top <= event.clientY && event.clientY < box.bottom - 1 && event.clientX >= box.left) return { doc, on: view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos }
  // Between two lines the nearer one is meant, and a line across is not marked, or the next letter would take its place.
  return { doc, beside: besideAt(view, event) ?? undefined }
}

/** He writes where he clicked, unless it was in the words of a line: there the caret is. */
function writeWhere(view: EditorView, { free, beside }: Meant): boolean {
  if (free) writeFree(view, free)
  else if (beside) writeAt(view, beside)
  return free !== undefined || beside !== undefined
}

/** A click in the open space around the text, and on a line's time: on that line, right under that picture, or on a line of his own in the free room. */
export function clickAround(view: EditorView, point: Point): void {
  const free = freeAt(view, point.clientY)
  if (free) {
    writeFree(view, free)
    return view.focus()
  }
  const { doc, tr } = view.state
  const index = Math.min(blockAt(view, point.clientY).index, doc.childCount - 1)
  if (!isPicture(doc.child(index))) return writeAt(view, besideAt(view, point))
  view.dispatch(tr.setSelection(NodeSelection.create(doc, blockStart(doc, index))))
  view.focus()
}

const plain = (event: MouseEvent): boolean => event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey

/** What is marked reaches from one row into another. */
function overRows(view: EditorView): boolean {
  const { selection } = view.state
  if (!(selection instanceof TextSelection) || selection.empty) return false
  const [first, last] = [view.coordsAtPos(selection.from, 1), view.coordsAtPos(selection.to, -1)]
  return last.top > (first.top + first.bottom) / 2
}

/** A click still, for the editor too: as far as this it hands the press to `handleClick`. */
const SLIP = 4

/** A hand that slips marks a letter, or over the edge of a row up to the next one, and what he types next would take its place. Further along a row he marks. */
const marksBySlip = (view: EditorView, slipped: number): boolean => (slipped <= SLIP && view.state.selection instanceof TextSelection && !view.state.selection.empty) || overRows(view)

/** He clicks once, and nothing is marked by it. */
function clickedOnce(view: EditorView, meant: Meant, slipped: number): boolean {
  if (writeWhere(view, meant)) return true
  if (meant.on === undefined) return false
  syncSelectionFromPage(view)
  if (!marksBySlip(view, slipped)) return false
  writeAt(view, { pos: meant.on, side: null })
  return true
}

/** He clicks twice when nothing seems to happen: where there is no line, or none of its words, that is a click like the first. On a word it marks the word, as everywhere. */
function clickedTwice(view: EditorView, meant: Meant, event: MouseEvent): boolean {
  if (writeWhere(view, meant)) return true
  const { doc, selection } = view.state
  if (isPicture(doc.maybeChild(blockAt(view, event.clientY).index))) {
    // It opens bigger (ImageNodeView), and back in the note he writes under it.
    if (!(selection instanceof NodeSelection)) clickAround(view, event)
    return false
  }
  if (meant.on === undefined) return false
  const caret = view.coordsAtPos(meant.on)
  // As far off as half of the widest letter.
  const wide = Math.max(NEAR, (caret.bottom - caret.top) * 0.6)
  const off = event.clientY < caret.top || event.clientY > caret.bottom || Math.abs(event.clientX - caret.left) > wide
  // The page would mark the last word, and the next letter take its place.
  if (off) writeAt(view, besideAt(view, event, event.clientX < caret.left ? 'backward' : 'forward'))
  return off
}

/** The thin line at the left edge of the text that shows where he would write, while the mouse is in the free room. */
function showWhere(view: EditorView): { hide: () => void; destroy: () => void } {
  const page = view.dom.ownerDocument
  let mark: HTMLElement | null = null
  let [x, y] = [-1, -1]
  let waiting = 0
  const hide = (): void => {
    if (waiting) cancelAnimationFrame(waiting)
    waiting = 0
    mark?.remove()
    mark = null
  }
  const show = (): void => {
    waiting = 0
    const line = view.isDestroyed ? null : freeAt(view, y)
    const { selection } = view.state
    // He is there already.
    if (!line || (line.add === 0 && selection instanceof TextSelection && selection.$from.index(0) === line.at)) return hide()
    const around = view.dom.parentElement!
    const [box, text] = [around.getBoundingClientRect(), view.dom.getBoundingClientRect()]
    if (!mark) {
      mark = page.createElement('div')
      mark.className = 'free-here'
      around.appendChild(mark)
    }
    const height = mark.offsetHeight
    // In the middle of the room; under and above it all close to it.
    const own = line.add === 0 ? boxAt(view, line.at) : undefined
    const top = own ? own.top : line.bottom === Infinity ? line.top + 4 : line.top === -Infinity ? line.bottom - 4 - height : (line.top + line.bottom - height) / 2
    Object.assign(mark.style, { top: `${top - box.top}px`, left: `${text.left - box.left}px` })
  }
  const move = (event: MouseEvent): void => {
    // The page says so as well when it moved under the mouse.
    if (event.clientX === x && event.clientY === y) return
    ;[x, y] = [event.clientX, event.clientY]
    const over = event.target instanceof Element ? event.target : null
    const room = event.buttons === 0 && over !== null && (over === view.dom || over.parentElement === view.dom || over.matches('.focus-scroll, .focus-column')) && over.closest('.focus-scroll')?.contains(view.dom)
    if (!room) hide()
    else if (!waiting) waiting = requestAnimationFrame(show)
  }
  page.addEventListener('mousemove', move)
  page.documentElement.addEventListener('mouseleave', hide)
  page.addEventListener('scroll', hide, true)
  return {
    hide,
    destroy: () => {
      hide()
      page.removeEventListener('mousemove', move)
      page.documentElement.removeEventListener('mouseleave', hide)
      page.removeEventListener('scroll', hide, true)
    }
  }
}

/** How many whole lines of the note stand between two places in it; none when one of the two is inside of a line. */
function linesIn(doc: PMNode, { from, to }: Span): number {
  const [$from, $to] = [doc.resolve(from), doc.resolve(to)]
  return $from.depth === 0 && $to.depth === 0 ? $to.index() - $from.index() : 0
}

/** Which of those that went from one place came back to it, so many lines at once: one of them, or the last few together. */
function cameBack(gone: readonly Put[], lines: number): readonly Put[] {
  const one = gone.findLast((put) => put.gone === lines)
  if (one) return [one]
  let first = gone.length
  for (let left = lines; left > 0 && first > 0; ) left -= gone[--first]!.gone
  const together = gone.slice(first)
  return together.reduce((sum, put) => sum + put.gone, 0) === lines ? together : []
}

/** The lines put in for him after a change, in the order they stand in the note. */
function after(tr: Transaction, puts: readonly Put[]): Put[] {
  const { mapping, doc } = tr
  // With words on them they are lines of the note, till he takes the words back: his own steps say that, and the lines put in and taken off here, not what his other computer changes on them.
  const his = tr.getMeta('addToHistory') !== false || tr.getMeta('preventUpdate') === true
  const stand = (span: Span, written: boolean): Put => {
    const empty = nothingOn(doc, span)
    return { ...span, empty, written: written || !empty, gone: 0 }
  }
  const now: Put[] = []
  for (const put of puts) {
    if (put.gone > 0) continue
    const span = { from: mapping.map(put.from), to: mapping.map(put.to, -1) }
    if (span.to <= span.from) {
      if (his && put.written && doc.resolve(span.from).depth === 0) now.push({ from: span.from, to: span.from, empty: false, written: true, gone: linesIn(tr.before, put) })
    } else if (linesIn(doc, span) > 0 && (his || tr.before.slice(put.from, put.to).content.eq(doc.slice(span.from, span.to).content))) now.push(stand(span, put.written))
    // Else they have run together with a line above or below, and are that line's.
  }
  const gone = puts.filter((put) => put.gone > 0)
  for (const place of new Set(gone.map(({ from }) => from))) {
    const here = gone.filter(({ from }) => from === place)
    const span = { from: mapping.map(place, -1), to: mapping.map(place, 1) }
    const back = isHistoryTransaction(tr) ? cameBack(here, linesIn(doc, span)) : []
    let { from } = span
    for (const put of back) {
      const to = blockStart(doc, doc.resolve(from).index() + put.gone)
      now.push(stand({ from, to }, true))
      from = to
    }
    // After what came to stand there, as the history has it.
    if (doc.resolve(span.to).depth === 0) now.push(...here.filter((put) => !back.includes(put)).map((put) => ({ ...put, from: span.to, to: span.to })))
  }
  return now.sort((a, b) => a.from - b.from)
}

export function freeLine(): Plugin<readonly Put[]> {
  /** From when the mouse goes down till the editor has read the click nothing moves under it. */
  let pressed = false
  /** Where it went down last, and, in the text, what that meant there and then. */
  let press: { x: number; y: number; meant?: Meant; again?: boolean } | null = null
  const meant = (view: EditorView, event: MouseEvent): Meant => (press?.meant?.doc === view.state.doc ? press.meant : meantAt(view, event))
  /** The second or third in one place, which marks a word or a line: true, for the conditions below. */
  const again = (): boolean => {
    if (press) press.again = true
    return true
  }
  const leave = (view: EditorView): void => {
    const tr = pressed || view.isDestroyed ? null : leaving(view.state)
    if (tr) hold(view, view.state.selection.$from.index(0), () => view.dispatch(tr))
  }
  return new Plugin<readonly Put[]>({
    key: freeLineKey,
    state: {
      init: () => [],
      apply: (tr, value) => {
        const now = tr.docChanged && value.length > 0 ? after(tr, value) : value
        const put = tr.getMeta(freeLineKey) as Span | undefined
        if (!put) return now
        return [{ empty: true, written: false, gone: 0, ...put }, ...now.filter(({ from, to, gone }) => gone > 0 || from < put.from || to > put.to)].sort((a, b) => a.from - b.from)
      }
    },
    props: {
      handleClick: (view, _pos, event) => plain(event) && clickedOnce(view, meant(view, event), 0),
      handleDoubleClick: (view, _pos, event) => again() && plain(event) && clickedTwice(view, meant(view, event), event),
      // Three times beside its words still marks the whole line, as everywhere.
      handleTripleClick: (view, _pos, event) => again() && plain(event) && writeWhere(view, meant(view, event))
    },
    view: (view) => {
      const page = view.dom.ownerDocument
      const where = showWhere(view)
      const down = (event: PointerEvent): void => {
        pressed = true
        where.hide()
        const inText = plain(event) && event.target instanceof Node && view.dom.contains(event.target)
        press = { x: event.clientX, y: event.clientY, ...(inText ? { meant: meantAt(view, event) } : {}) }
      }
      const up = (event: PointerEvent): void => {
        const from = press
        // After the editor has read the click itself.
        setTimeout(() => {
          // Down again already.
          if (press !== from) return
          pressed = false
          // A hand that slips a little still clicks; the editor takes it for marking words.
          const slipped = from ? Math.max(Math.abs(event.clientX - from.x), Math.abs(event.clientY - from.y)) : 0
          // Not when the page took it for a drag.
          if (event.type === 'pointerup' && from?.meant && !from.again && !view.isDestroyed && slipped > 0 && slipped <= NEAR && from.meant.doc === view.state.doc) {
            syncSelectionFromPage(view)
            if ((from.meant.free && slipped > SLIP) || marksBySlip(view, slipped)) clickedOnce(view, from.meant, slipped)
          }
          leave(view)
        })
      }
      page.addEventListener('pointerdown', down, true)
      page.addEventListener('pointerup', up, true)
      page.addEventListener('pointercancel', up, true)
      return {
        update: (now, before) => {
          if (now.state.doc !== before.doc) where.hide()
          leave(now)
        },
        destroy: () => {
          where.destroy()
          page.removeEventListener('pointerdown', down, true)
          page.removeEventListener('pointerup', up, true)
          page.removeEventListener('pointercancel', up, true)
        }
      }
    }
  })
}
