import { getSchema } from '@tiptap/core'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { describe, expect, it } from 'vitest'
import { changeTo, placeAfter } from '../../src/renderer/src/components/editor/inPlace'

const schema = getSchema([StarterKit])
const doc = (...lines: string[]) => schema.nodeFromJSON({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) })
/** `|` is the caret. */
function after(here: string[], next: string[]): string {
  const line = here.findIndex((text) => text.includes('|'))
  const at = here[line]!.indexOf('|')
  const plain = here.map((text) => text.replace('|', ''))
  const pos = plain.slice(0, line).reduce((sum, text) => sum + text.length + 2, 1) + at
  const start = doc(...plain)
  const state = EditorState.create({ doc: start, selection: TextSelection.create(start, pos) })
  const tr = changeTo(state, doc(...next))!
  expect(tr.doc.eq(doc(...next))).toBe(true)
  const place = tr.doc.resolve(placeAfter(state, tr, pos))
  return `${place.parent.textContent.slice(0, place.parentOffset)}|${place.parent.textContent.slice(place.parentOffset)}`
}

describe('words of the other computer put in the open note', () => {
  it('keeps the caret in its line when lines come above and below', () => {
    expect(after(['one', 'tw|o'], ['zero', 'one', 'two', 'three'])).toBe('tw|o')
  })
  it('keeps the caret in its words when its own line changed', () => {
    expect(after(['bought the |sweep'], ['bought the sweep at ten'])).toBe('bought the |sweep at ten')
    expect(after(['bought the sw|eep'], ['at ten bought the sweep'])).toBe('at ten bought the sw|eep')
  })
  it('finds its line again when that line and ones around it changed', () => {
    expect(after(['first line', 'second l|ine'], ['above', 'first line, longer', 'second line, too', 'below'])).toBe('second l|ine, too')
  })
  it('words that come in at the caret go after it', () => {
    expect(after(['one|'], ['one two'])).toBe('one| two')
  })
  it('says nothing when both say the same', () => {
    expect(changeTo(EditorState.create({ doc: doc('a') }), doc('a'))).toBeNull()
  })
})
