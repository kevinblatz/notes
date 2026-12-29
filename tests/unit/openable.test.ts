/**
 * A note always opens with its words in it. A block where the editor cannot have one (from a backup
 * made by something else, a damaged row, another version) used to open as an empty page: the first
 * key was then saved over what was there.
 */
import { expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../src/renderer/src/lib/images', () => ({
  importImageFile: async () => {
    throw new Error('not in node')
  }
}))

import { getSchema, type AnyExtension } from '@tiptap/core'
import { extractPlainText, sanitizeDoc } from '@shared/content'
import type { RichDoc, RichNode } from '@shared/types'

const { buildExtensions, openable } = await vi.importActual<{
  buildExtensions: (options: { onSubmit: () => void }) => AnyExtension[]
  openable: (note: { content: RichDoc; plainText: string }) => RichDoc
}>('../../src/renderer/src/components/editor/extensions')

const schema = getSchema(buildExtensions({ onSubmit: () => undefined }))
const PICTURE = 'a'.repeat(32)
const say = (text: string, ...marks: string[]): RichNode => ({ type: 'text', text, ...(marks.length > 0 ? { marks: marks.map((type) => ({ type })) } : {}) })
const block = (type: string, ...content: RichNode[]): RichNode => ({ type, content })
const doc = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

/** All the text and pictures in reading order, whatever they are inside. */
function inOrder(nodes: RichNode[] | undefined): string[] {
  return (nodes ?? []).flatMap((node) => (node.type === 'text' ? [node.text ?? ''] : node.type === 'noteImage' ? [`[${String(node.attrs?.attachmentId)}]`] : inOrder(node.content)))
}

const picture: RichNode = { type: 'noteImage', attrs: { attachmentId: PICTURE, width: 100, caption: '' } }

const CASES: Array<[string, RichDoc]> = [
  ['a paragraph inside a heading', doc(block('heading', block('paragraph', say('inside the heading'))))],
  ['words, a paragraph and words in one heading', doc(block('heading', say('before'), block('paragraph', say('between')), say('after')))],
  ['words straight under the note', doc(say('loose'), { type: 'hardBreak' }, say('words'), block('paragraph', say('a line')), say('at the end'))],
  ['list items with no list', doc(block('listItem', block('paragraph', say('one'))), block('listItem', block('paragraph', say('two'))), block('taskItem', block('paragraph', say('to do'))))],
  ['words straight in a list, an item and a quote', doc(block('bulletList', say('in the list')), block('bulletList', block('listItem', say('in the item'))), block('blockquote', say('in the quote')))],
  ['an item that starts with a list', doc(block('orderedList', block('listItem', block('bulletList', block('listItem', block('paragraph', say('deep')))))))],
  ['the wrong item in a list', doc(block('taskList', block('listItem', block('paragraph', say('not a task')))))],
  ['a picture inside a paragraph', doc(block('paragraph', say('above'), picture, say('below')))],
  ['bold words and a break in code', doc(block('codeBlock', say('let a', 'bold'), { type: 'hardBreak' }, say('let b')))],
  ['a list in a line in a quote', doc(block('blockquote', block('paragraph', say('quote'), block('bulletList', block('listItem', block('paragraph', say('item')))))))],
  ['code marks beside others, and a mark twice', doc(block('paragraph', say('code', 'code', 'bold'), say('twice', 'bold', 'bold')))]
]

it.each(CASES)('%s: every word and picture is there, in order, and the editor opens it', (_name, given) => {
  const stored = sanitizeDoc(given)
  expect(inOrder(stored.content).filter((part) => part !== '\n')).toEqual(inOrder(given.content))
  expect(() => schema.nodeFromJSON(stored).check()).not.toThrow()
  // Once put in place it stays: nothing changes at the next load or save.
  expect(sanitizeDoc(stored)).toEqual(stored)
})

it('empty lists and quotes hold no words and do not keep a note from opening', () => {
  const stored = sanitizeDoc(doc(block('bulletList'), block('blockquote'), block('paragraph', say('words'))))
  expect(inOrder(stored.content)).toEqual(['words'])
  expect(() => schema.nodeFromJSON(stored).check()).not.toThrow()
})

it('a note that is as it should be is stored as it is', () => {
  const good = doc(
    { type: 'heading', attrs: { level: 2 }, content: [say('Plan')] },
    block('paragraph', say('a line'), { type: 'hardBreak' }, say('and more', 'bold')),
    { type: 'paragraph' },
    block('bulletList', block('listItem', block('paragraph', say('one')), block('bulletList', block('listItem', block('paragraph', say('nested')))))),
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [block('paragraph', say('done'))] }] },
    block('blockquote', block('paragraph', say('quoted')), picture),
    { type: 'codeBlock', attrs: { language: null }, content: [say('x = 1')] },
    { type: 'horizontalRule' }
  )
  const stored = sanitizeDoc(good)
  expect(inOrder(stored.content)).toEqual(inOrder(good.content))
  expect(stored.content!.map((node) => node.type)).toEqual(good.content!.map((node) => node.type))
  expect(openable({ content: stored, plainText: extractPlainText(stored) })).toBe(stored)
})

it('whatever is inside whatever, the note opens with its words', () => {
  const kinds = ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'codeBlock']
  let seed = 7
  const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % below
  let words = 0
  const any = (depth: number): RichNode => (depth === 0 || next(3) === 0 ? (next(6) === 0 ? picture : say(`w${words++}`)) : block(kinds[next(kinds.length)]!, ...Array.from({ length: next(4) }, () => any(depth - 1))))
  for (let round = 0; round < 600; round++) {
    const given = doc(...Array.from({ length: 1 + next(4) }, () => any(4)))
    const stored = sanitizeDoc(given)
    expect(inOrder(stored.content), JSON.stringify(given)).toEqual(inOrder(given.content))
    expect(() => schema.nodeFromJSON(stored).check(), JSON.stringify(given)).not.toThrow()
    expect(sanitizeDoc(stored)).toEqual(stored)
  }
})

it('a stored note of a kind the editor does not know opens as plain lines, with its pictures', () => {
  const strange = doc(block('newerKind', block('paragraph', say('first line'))), block('heading', block('paragraph', say('second line'))), picture)
  const shown = openable({ content: strange, plainText: 'first line\n\nsecond line' })
  expect(inOrder(shown.content)).toEqual(['first line', 'second line', `[${PICTURE}]`])
  expect(() => schema.nodeFromJSON(shown).check()).not.toThrow()
})
