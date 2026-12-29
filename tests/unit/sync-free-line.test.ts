/** An empty line put in for a click (editor/freeLine.ts) stands in the open note, his caret on it, when the note comes in from his other computer (editor/inPlace.ts). */
import { getSchema, type Editor } from '@tiptap/core'
import { history, redo, undo } from '@tiptap/pm/history'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { describe, expect, it } from 'vitest'
import { freeLine, noteIn } from '../../src/renderer/src/components/editor/freeLine'
import { putInPlace } from '../../src/renderer/src/components/editor/inPlace'

const schema = getSchema([StarterKit])
const doc = (...lines: string[]) => schema.nodeFromJSON({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) })

/** The open note, two empty lines put in after line `above` as `writeThere` does it, the caret on the second. */
function clicked(lines: string[], above: number) {
  let state = EditorState.create({ doc: doc(...lines), plugins: [freeLine(), history()] })
  const dispatch = (tr: Transaction): void => void (state = state.apply(tr))
  const editor = { isDestroyed: false, get state() { return state }, view: { dom: { closest: () => null }, dispatch } } as unknown as Editor
  const from = lines.slice(0, above + 1).reduce((sum, text) => sum + text.length + 2, 0)
  const { tr } = state
  tr.insert(from, [schema.nodes.paragraph!.create(), schema.nodes.paragraph!.create()])
  tr.setMeta('freeLine$', { from, to: from + 4 }).setMeta('addToHistory', false).setMeta('preventUpdate', true)
  dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 3)))
  return {
    editor,
    type: (words: string) => dispatch(state.tr.insertText(words)),
    undo: () => undo(state, dispatch),
    redo: () => redo(state, dispatch),
    leave: () => dispatch(state.tr.setSelection(TextSelection.create(state.doc, 1))),
    lines: () => Array.from({ length: state.doc.childCount }, (_, index) => state.doc.child(index).textContent)
  }
}

describe('a note comes in while he stands on a line he clicked', () => {
  it('is on such a line, which is no part of the note', () => {
    const { editor, lines } = clicked(['one', 'two'], 0)
    expect(lines()).toEqual(['one', '', '', 'two'])
    expect(noteIn(editor)).toEqual(doc('one', 'two').toJSON())
  })
  it('a line far below changed there: what he types next is on a line of its own', () => {
    const { editor, type, lines } = clicked(['one', 'two'], 0)
    putInPlace(editor, doc('one', 'two, longer').toJSON())
    type('mine')
    expect(lines().filter((text) => text !== '')).toEqual(['one', 'mine', 'two, longer'])
  })
  it('a line was written there at that very place: his words are not in it', () => {
    const { editor, type, lines } = clicked(['one', 'two'], 0)
    putInPlace(editor, doc('one', 'theirs', 'two').toJSON())
    expect(lines()).toEqual(['one', 'theirs', '', '', 'two'])
    type('mine')
    expect(lines()).toEqual(['one', 'theirs', '', 'mine', 'two'])
  })
  it('it is still no part of the note, and goes when the caret leaves it', () => {
    const { editor, lines, leave } = clicked(['one', 'two'], 0)
    putInPlace(editor, doc('one, longer', 'two').toJSON())
    expect(lines()).toEqual(['one, longer', '', '', 'two'])
    expect(noteIn(editor)).toEqual(doc('one, longer', 'two').toJSON())
    leave()
    expect(noteIn(editor)).toEqual(doc('one, longer', 'two').toJSON())
  })
  it('the words around it were all replaced there: what he types is still a line of its own', () => {
    const { editor, type, lines } = clicked(['one', 'two'], 0)
    putInPlace(editor, doc('something else').toJSON())
    type('mine')
    expect(lines().filter((text) => text !== '')).toEqual(['something else', 'mine'])
  })
  it('Ctrl+Z takes back only his', () => {
    const { editor, type, undo, lines } = clicked(['one', 'two'], 0)
    putInPlace(editor, doc('one', 'two, longer', 'three').toJSON())
    type('mine')
    undo()
    expect(lines().filter((text) => text !== '')).toEqual(['one', 'two, longer', 'three'])
  })
  it('what he wrote there and took back leaves no empty lines in the note, and can be done again', () => {
    const { editor, type, undo, redo, lines } = clicked(['one', 'two'], 0)
    type('mine')
    expect(noteIn(editor)).toEqual(doc('one', '', 'mine', 'two').toJSON())
    undo()
    expect(noteIn(editor)).toEqual(doc('one', 'two').toJSON())
    redo()
    expect(lines()).toEqual(['one', '', 'mine', 'two'])
    expect(noteIn(editor)).toEqual(doc('one', '', 'mine', 'two').toJSON())
  })
  it('what he wrote there and the other computer took out is not his to take back: its empty lines are the note\'s', () => {
    const { editor, type } = clicked(['one', 'two'], 0)
    type('mine')
    putInPlace(editor, doc('one', '', '', 'two').toJSON())
    expect(noteIn(editor)).toEqual(doc('one', '', '', 'two').toJSON())
  })
})
