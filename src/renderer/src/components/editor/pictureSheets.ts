/**
 * The sheet a picture and its words lie on in the open note: class names on the blocks (app.css
 * draws it), so nothing is stored for it.
 *
 * Every block with a class of its own costs the editor a little at every key, and a long note has
 * thousands of blocks. So only the exceptions have one, and only what a change touched is drawn anew.
 */
import type { Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { pictureSets, type BlockKind } from '@shared/pictureWords'
import { blockStart, kindIn, kindsIn, sheetAt } from './pictureWords'

export interface Sheets {
  kinds: readonly BlockKind[]
  /** The empty line the caret stands on right under a sheet, or -1: what he writes there is on it, so the line is part of the sheet for as long as the caret is there. */
  caret: number
  /** The first picture of the sheet he writes on, or -1: that one alone shows it. */
  here: number
  /** Most blocks lie on sheets: the note says so itself, and the marked ones are those that do not. */
  most: boolean
  classes: readonly string[]
  drawn: DecorationSet
}
export const sheetsKey = new PluginKey<Sheets>('pictureSheets')

/** These classes are the blocks' own and never reach inside one. Said here, because the editor would ask every one of them about every block at every key. */
const flat = (set: DecorationSet): DecorationSet => (set === DecorationSet.empty ? set : Object.assign(set, { forChild: () => DecorationSet.empty }))

/** The kinds after a change: only the blocks that are not the same objects are read; the same list when none changed. */
function kindsAfter(kinds: readonly BlockKind[], before: PMNode, doc: PMNode): readonly BlockKind[] {
  const most = Math.min(before.childCount, doc.childCount)
  let head = 0
  while (head < most && doc.child(head) === before.child(head)) head++
  let tail = 0
  while (tail < most - head && doc.child(doc.childCount - 1 - tail) === before.child(before.childCount - 1 - tail)) tail++
  const now: BlockKind[] = []
  for (let index = head; index < doc.childCount - tail; index++) now.push(kindIn(doc.child(index)))
  if (before.childCount === doc.childCount && now.every((kind, i) => kind === kinds[head + i])) return kinds
  return [...kinds.slice(0, head), ...now, ...kinds.slice(kinds.length - tail)]
}

/** The empty line right under a sheet the caret is on, and the sheet he writes on, by its first picture; -1 for none. */
function whereHeWrites({ selection }: EditorState, kinds: readonly BlockKind[]): Pick<Sheets, 'caret' | 'here'> {
  const { $from, $to, empty } = selection
  if (selection instanceof NodeSelection) return { caret: -1, here: sheetAt(kinds, $from.index(0)) }
  if (!(selection instanceof TextSelection)) return { caret: -1, here: -1 }
  const index = $from.index(0)
  const here = sheetAt(kinds, index)
  if (!empty) return { caret: -1, here: here === sheetAt(kinds, $to.index(0)) ? here : -1 }
  const under = here >= 0 && $from.depth === 1 && kinds[index] === 'empty' && kinds[index - 1] !== 'picture' && kinds[index - 1] !== 'snapshot'
  return { caret: under ? index : -1, here }
}

/**
 * The class of each block: `picset` on a sheet, with `picset-top` and `picset-foot` for its first
 * and last, and `picset-next` for the empty line under it. The sheet he writes on has `picset-here`
 * on those two: a line down its side is drawn from the one to the other. Once most of the note lies on
 * sheets the note itself has `picsets`: then a block in the middle of a sheet needs none, and one
 * on no sheet has `picset-off`.
 */
function classesFor(kinds: readonly BlockKind[], { caret, here }: Pick<Sheets, 'caret' | 'here'>, wasMost: boolean): Pick<Sheets, 'most' | 'classes'> {
  const classes: string[] = kinds.map(() => '')
  let on = 0
  for (const { pictures, end } of pictureSets(kinds)) {
    const top = pictures[0]!
    const foot = caret === end ? end : end - 1
    for (let index = top; index <= foot; index++) {
      const ends = `${index === top ? ' picset-top' : ''}${index === foot ? ' picset-foot' : ''}`
      classes[index] = `picset${ends}${ends && top === here ? ' picset-here' : ''}`
    }
    on += foot - top + 1
    // It has the room of a line on the sheet already: the caret coming to it moves nothing.
    if (foot < end && kinds[end] === 'empty') classes[end] = 'picset-next'
  }
  // Not back and forth at every Enter when it is about half.
  const most = on > kinds.length * (wasMost ? 0.4 : 0.6)
  if (!most) return { most, classes }
  return { most, classes: classes.map((name) => (name === 'picset' ? '' : name.startsWith('picset ') ? name : `picset-off ${name}`.trim())) }
}

const marked = (from: number, to: number, name: string): Decoration => Decoration.node(from, to, { class: name }, { name })

function draw(doc: PMNode, classes: readonly string[]): DecorationSet {
  const all: Decoration[] = []
  doc.forEach((node, from, index) => {
    if (classes[index]) all.push(marked(from, from + node.nodeSize, classes[index]!))
  })
  return flat(DecorationSet.create(doc, all))
}

/** The numbers of the blocks a change touched, from the first to the one after the last; none when it changed no words. */
function touched(tr: Transaction, doc: PMNode): { from: number; to: number } {
  let start = Infinity
  let stop = -1
  tr.mapping.maps.forEach((map, index) => {
    const after = tr.mapping.slice(index + 1)
    map.forEach((_from, _to, from, to) => {
      start = Math.min(start, after.map(from, -1))
      stop = Math.max(stop, after.map(to, 1))
    })
  })
  let from = doc.childCount
  let to = 0
  doc.forEach((node, pos, index) => {
    if (pos > stop || pos + node.nodeSize < start) return
    from = Math.min(from, index)
    to = index + 1
  })
  return { from, to }
}

/** So many blocks are drawn quicker all anew. */
const MANY = 100

/** Only the blocks whose class changed, and those a change touched (one that is given its time is a whole new block), are drawn again. */
function redraw({ classes: old, drawn }: Sheets, tr: Transaction, doc: PMNode, classes: readonly string[]): DecorationSet {
  const more = classes.length - old.length
  let { from, to } = touched(tr, doc)
  for (let index = 0; index < from; index++) if (classes[index] !== old[index]) from = index
  for (let index = classes.length - 1; index >= to; index--) if (classes[index] !== old[index - more]) to = index + 1
  if (drawn === DecorationSet.empty || to - from > MANY) return draw(doc, classes)
  const mapped = tr.docChanged ? drawn.map(tr.mapping, doc) : drawn
  if (from >= to) return flat(mapped)
  const start = blockStart(doc, from)
  const wanted = new Map<number, { end: number; name: string }>()
  let stop = start
  for (let index = from; index < to; index++) {
    const end = stop + doc.child(index).nodeSize
    if (classes[index]) wanted.set(stop, { end, name: classes[index]! })
    stop = end
  }
  const stale = mapped.find(start, stop).filter((one) => {
    if (one.from < start || one.to > stop) return false
    const right = wanted.get(one.from)
    if (right?.end !== one.to || right.name !== one.spec.name) return true
    wanted.delete(one.from)
    return false
  })
  if (stale.length === 0 && wanted.size === 0) return flat(mapped)
  return flat(mapped.remove(stale).add(doc, [...wanted].map(([at, { end, name }]) => marked(at, end, name))))
}

export const pictureSheets = (): Plugin<Sheets> =>
  new Plugin<Sheets>({
    key: sheetsKey,
    state: {
      init: (_config, state) => {
        const kinds = kindsIn(state.doc)
        const writes = whereHeWrites(state, kinds)
        const { most, classes } = classesFor(kinds, writes, false)
        return { kinds, ...writes, most, classes, drawn: draw(state.doc, classes) }
      },
      apply: (tr, value, old, state) => {
        if (!tr.docChanged && !tr.selectionSet) return value
        const kinds = tr.docChanged ? kindsAfter(value.kinds, old.doc, state.doc) : value.kinds
        const writes = whereHeWrites(state, kinds)
        const same = kinds === value.kinds && writes.caret === value.caret && writes.here === value.here
        if (same && !tr.docChanged) return value
        const { most, classes } = same ? value : classesFor(kinds, writes, value.most)
        return { kinds, ...writes, most, classes, drawn: redraw(value, tr, state.doc, classes) }
      }
    },
    props: {
      attributes: (state): Record<string, string> => (sheetsKey.getState(state)?.most ? { class: 'picsets' } : {}),
      decorations: (state) => sheetsKey.getState(state)?.drawn
    }
  })
