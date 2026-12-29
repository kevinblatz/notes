/**
 * The sheets a picture and its words lie on in the open note (editor/pictureSheets.ts). Only the
 * blocks a change touched are drawn again, so after every change they must be exactly the sheets of
 * the same note opened anew, with none left over. Made-up words only.
 */
import { getSchema, type AnyExtension } from '@tiptap/core'
import { closeHistory, history, redo, undo } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../src/renderer/src/lib/images', () => ({ pictureForNote: async () => ({}) }))

const { buildExtensions } = await vi.importActual<{ buildExtensions: (options: { onSubmit: () => void }) => AnyExtension[] }>('../../src/renderer/src/components/editor/extensions')
const { pictureSheets, sheetsKey } = await vi.importActual<typeof import('../../src/renderer/src/components/editor/pictureSheets')>('../../src/renderer/src/components/editor/pictureSheets')

const schema = getSchema(buildExtensions({ onSubmit: () => undefined }))
const plugin = pictureSheets()

let made = 0
const picture = (): PMNode => schema.nodes.noteImage!.create({ attachmentId: `pict-${String(++made).padStart(8, '0')}` })
const line = (text = `line ${++made}`): PMNode => schema.nodes.paragraph!.create(null, schema.text(text))
const empty = (): PMNode => schema.nodes.paragraph!.create()
const heading = (): PMNode => schema.nodes.heading!.create({ level: 2 }, schema.text(`heading ${++made}`))
const list = (): PMNode => schema.nodes.bulletList!.create(null, schema.nodes.listItem!.create(null, line()))
const note = (...blocks: PMNode[]): PMNode => schema.nodes.doc!.create(null, blocks)

/** Every block in its order: on a sheet or not, its first or last, or the empty line that has the room of one. */
function sheetsOf(state: EditorState): string[] {
  const { most, drawn } = sheetsKey.getState(state)!
  const marks = drawn.find()
  const out: string[] = []
  state.doc.forEach((node, pos) => {
    const here = marks.filter((one) => one.from === pos && one.to === pos + node.nodeSize)
    expect(here.length).toBeLessThanOrEqual(1)
    const names = new Set(String(here[0]?.spec.name ?? '').split(' '))
    const on = names.has('picset') || (most && !names.has('picset-off'))
    expect(on && names.has('picset-next')).toBe(false)
    out.push([on ? 'on' : 'off', ...['top', 'foot', 'next', 'here'].filter((name) => names.has(`picset-${name}`))].join(' '))
    marks.splice(0, marks.length, ...marks.filter((one) => !here.includes(one)))
  })
  // None left over from a block that is gone.
  expect(marks).toEqual([])
  return out
}
/** The same note, opened anew. */
const opened = (state: EditorState): string[] => sheetsOf(EditorState.create({ doc: state.doc, selection: state.selection, plugins: [pictureSheets()] }))
/** Where he writes left out: a note opened anew has its first block chosen. */
const sheets = (...blocks: PMNode[]): string[] => opened(EditorState.create({ doc: note(...blocks) })).map((what) => what.replace(' here', ''))

describe('what lies on a sheet', () => {
  test('a picture and its words, from the picture to the last of them', () => {
    expect(sheets(line(), picture(), line(), list(), empty(), line())).toEqual(['off', 'on top', 'on', 'on foot', 'off next', 'off'])
  })
  test('a bare picture with its own empty line', () => {
    expect(sheets(picture(), empty())).toEqual(['on top', 'on foot'])
    expect(sheets(picture(), empty(), empty(), line())).toEqual(['on top', 'on foot', 'off next', 'off'])
  })
  test('pictures with nothing between them, on one', () => {
    expect(sheets(picture(), picture(), line(), picture())).toEqual(['on top', 'on', 'on foot', 'on top foot'])
  })
  test('the empty line under the words only while the caret is on it', () => {
    const doc = note(picture(), line('swept the low'), empty(), line())
    let state = EditorState.create({ doc, plugins: [plugin] })
    const caretOn = (index: number): string[] => {
      let pos = 1
      for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
      state = state.apply(state.tr.setSelection(TextSelection.create(doc, pos)))
      return sheetsOf(state)
    }
    expect(caretOn(1)).toEqual(['on top here', 'on foot here', 'off next', 'off'])
    expect(caretOn(2)).toEqual(['on top here', 'on', 'on foot here', 'off'])
    expect(caretOn(3)).toEqual(['on top', 'on foot', 'off next', 'off'])
  })
  test('the one he writes on shows it, and before he types: what he writes is on it then', () => {
    const doc = note(line(), picture(), empty(), empty(), empty(), picture(), picture(), line(), line())
    const starts: number[] = []
    doc.forEach((_node, pos) => starts.push(pos))
    const base = EditorState.create({ doc, plugins: [plugin] })
    for (const [index, pos] of starts.entries()) {
      const chosen = doc.child(index).isTextblock ? TextSelection.create(doc, pos + 1) : NodeSelection.create(doc, pos)
      const state = base.apply(base.tr.setSelection(chosen))
      const here = sheetsOf(state).flatMap((what, at) => (what.includes('here') ? [at] : []))
      expect(here, `on block ${index}`).toEqual(index === 0 || index === 4 ? [] : index < 4 ? [1, index === 3 ? 3 : 2] : [5, 8])
      if (!doc.child(index).isTextblock) continue
      const typed = state.apply(state.tr.insertText('x'))
      expect(sheetsOf(typed)[index]!.startsWith('on'), `written on block ${index}`).toBe(here.length > 0)
    }
    // Marked from one sheet into another he writes on neither.
    const both = base.apply(base.tr.setSelection(TextSelection.create(doc, starts[2]! + 1, starts[7]! + 3)))
    expect(sheetsOf(both).filter((what) => what.includes('here'))).toEqual([])
  })
  test('a note without a picture has none, and nothing on it', () => {
    const state = EditorState.create({ doc: note(line(), empty(), list(), heading()), plugins: [plugin] })
    expect(sheetsOf(state)).toEqual(['off', 'off', 'off', 'off'])
    expect(sheetsKey.getState(state)).toMatchObject({ most: false })
    expect(sheetsKey.getState(state)!.drawn.find()).toEqual([])
  })
})

test('in a note that is mostly sheets only their ends and the loose lines have a class', () => {
  const blocks = Array.from({ length: 100 }, () => [picture(), ...Array.from({ length: 20 }, () => line()), empty()]).flat()
  const state = EditorState.create({ doc: note(...blocks), plugins: [plugin] })
  const { most, drawn } = sheetsKey.getState(state)!
  expect(most).toBe(true)
  // A top, a foot and the empty line between: three of twenty-two.
  expect(drawn.find()).toHaveLength(300)
})

test('after any change the sheets are those of the note opened anew', { timeout: 120_000 }, () => {
  let flips = 0
  let marked = 0
  let blocks = 0
  for (let run = 1; run <= 400; run++) {
    // Numbers that are the same in every run.
    let seed = run
    const roll = (n: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
      return Math.floor((seed / 0x80000000) * n)
    }
    const kinds = [picture, line, line, line, line, empty, heading, list]
    let state = EditorState.create({ doc: note(...Array.from({ length: 2 + roll(24) }, () => kinds[roll(8)]!()), empty()), plugins: [history(), plugin] })
    for (let step = 0; step < 40; step++) {
      const { doc } = state
      const starts: number[] = []
      doc.forEach((_node, pos) => void starts.push(pos))
      const index = roll(doc.childCount)
      const block = doc.child(index)
      const pos = starts[index]!
      let tr: Transaction = state.tr
      const what = roll(12)
      if (what === 0 && block.isTextblock) tr.insertText('x', pos + 1 + roll(block.content.size + 1))
      else if (what === 1 && block.isTextblock) tr.split(pos + 1 + roll(block.content.size + 1))
      else if (what === 2 && index > 0 && block.isTextblock && doc.child(index - 1).isTextblock) tr.join(pos)
      else if (what === 3 && doc.childCount > 2) tr.delete(pos, pos + block.nodeSize)
      else if (what === 4) tr.insert(pos, roll(2) === 0 ? picture() : line())
      else if (what === 5) tr.insert(pos, [empty(), picture(), empty()])
      // Given its time, a picture is a new block in place of the old one.
      else if (what === 6 && block.type.name === 'noteImage') tr.setNodeMarkup(pos, null, { ...block.attrs, writtenAt: 1_000_000 + step })
      else if (what === 7 && block.isTextblock) tr.setSelection(TextSelection.create(doc, pos + 1))
      else if (what === 8 && block.isTextblock && block.content.size > 0) tr.delete(pos + 1, pos + 1 + block.content.size)
      else if (what === 9) tr.replaceWith(0, doc.content.size, doc.content)
      else if (what === 10) {
        // Out of its place and in at another.
        tr.delete(pos, pos + block.nodeSize)
        if (tr.doc.childCount > 0) tr.insert(tr.mapping.map(starts[roll(starts.length)]!), block)
      } else (roll(2) === 0 ? undo : redo)(state, (one) => void (tr = one))
      if (roll(3) === 0) closeHistory(tr)
      const was = sheetsKey.getState(state)!.most
      state = state.apply(tr)
      const now = sheetsKey.getState(state)!
      if (now.most !== was) flips++
      marked += now.drawn.find().length
      blocks += state.doc.childCount
      // Whether a note is mostly sheets depends on what it was a moment ago: the marks may differ, what lies on a sheet never.
      expect(sheetsOf(state)).toEqual(opened(state))
    }
  }
  // It must have met what it is for: notes that go over the half and back, and few blocks with a class.
  expect(flips).toBeGreaterThan(50)
  expect(marked / blocks).toBeLessThan(0.6)
})
