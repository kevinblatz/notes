/** He stands on an empty line of the open note, one he clicked or one of the note's own, when the note comes in from his other computer (editor/inPlace.ts): what he types next is a line of its own, at its place. With the editor's own schema and plugins; made-up words only. */
import { Editor } from '@tiptap/core'
import { splitBlock } from '@tiptap/pm/commands'
import { closeHistory, redo, undo } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { describe, expect, it, vi } from 'vitest'
import type { RichNode } from '@shared/types'
import { buildExtensions } from '../../../src/renderer/src/components/editor/extensions'
import { freeSpan, lineFor, noteIn } from '../../../src/renderer/src/components/editor/freeLine'
import { putInPlace } from '../../../src/renderer/src/components/editor/inPlace'
import { blockStart, kindsIn } from '../../../src/renderer/src/components/editor/pictureWords'

vi.mock('../../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../../src/renderer/src/lib/images', () => ({ pictureForNote: async () => null }))

const AT = Date.UTC(2026, 11, 17, 15, 41, 7)
const made = new Editor({ extensions: buildExtensions({ onSubmit: () => undefined, createdAt: () => AT } as unknown as Parameters<typeof buildExtensions>[0]), content: { type: 'doc', content: [{ type: 'paragraph' }] } })
const { schema } = made
const { plugins } = made.extensionManager
const keepPictures = plugins.find((plugin) => (plugin as unknown as { key: string }).key.startsWith('keepPictures'))!

const words = (text: string): RichNode => (text ? { type: 'paragraph', attrs: { writtenAt: AT }, content: [{ type: 'text', text }] } : { type: 'paragraph' })
const chart = (n: number, caption = '', width = 100): RichNode => ({ type: 'noteImage', attrs: { attachmentId: `pict-0000-${1000 + n}`, width, caption, naturalWidth: 1600, naturalHeight: 860, writtenAt: AT } })
const docOf = (blocks: RichNode[]): PMNode => schema.nodeFromJSON({ type: 'doc', content: blocks.length > 0 ? blocks : [words('')] })

/** A block in a word: "C1" or "C1(its caption)" a chart, "_" an empty line. */
function said(node: PMNode): string {
  if (node.type.name === 'noteImage') return `C${Number(String(node.attrs.attachmentId).slice(-4)) - 1000}${node.attrs.caption ? `(${String(node.attrs.caption)})` : ''}`
  return node.type.name === 'paragraph' ? node.textContent || '_' : `${node.type.name}:${node.textContent}`
}
const read = (doc: PMNode): string[] => Array.from({ length: doc.childCount }, (_, index) => said(doc.child(index)))
const written = (doc: PMNode): string[] => read(doc).filter((text) => text !== '_')

function open(blocks: RichNode[]) {
  let state = EditorState.create({ doc: docOf(blocks), schema, plugins })
  const dispatch = (tr: Transaction): void => void (state = state.apply(tr))
  const editor = { isDestroyed: false, get state() { return state }, view: { dom: { closest: () => null }, dispatch } } as unknown as Editor
  return {
    get state() { return state },
    dispatch,
    /** A click above block `before`, as `writeThere` answers it. False: it gives no line to write on. */
    click(before: number): boolean {
      const line = lineFor(kindsIn(state.doc), before)
      if (!line) return false
      const from = blockStart(state.doc, line.add > 0 ? line.at - line.add + 1 : line.at)
      const { tr } = state
      if (line.add > 0) {
        tr.insert(from, Array.from({ length: line.add }, () => schema.nodes.paragraph!.create()))
        tr.setMeta('freeLine$', { from, to: from + line.add * 2 }).setMeta('addToHistory', false).setMeta('preventUpdate', true)
      }
      dispatch(tr.setSelection(TextSelection.create(tr.doc, from + Math.max(0, line.add - 1) * 2 + 1)))
      return true
    },
    /** The caret on the last line, or at the end of line `index`. */
    toEnd: () => dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.doc.content.size - 1))),
    toLine: (index: number) => dispatch(state.tr.setSelection(TextSelection.create(state.doc, blockStart(state.doc, index + 1) - 1))),
    enter: () => splitBlock(state, dispatch),
    /** Half a second without a key: what he does next is a step by itself. */
    pause: () => dispatch(closeHistory(state.tr)),
    comesIn: (next: RichNode[]) => putInPlace(editor, docOf(next).toJSON()),
    stored: () => noteIn(editor).content as RichNode[],
    /** As he presses the keys: on an outlined chart he writes under it (extensions.ts, `keepPictures`). */
    type(text: string): void {
      const { from, to } = state.selection
      if (!keepPictures.props.handleTextInput!.call(keepPictures, { state, dispatch } as never, from, to, text, () => state.tr)) dispatch(state.tr.insertText(text))
    },
    undo: () => undo(state, dispatch),
    redo: () => redo(state, dispatch)
  }
}

describe('a line he clicked', () => {
  it('between two charts, while the words above it and the caption of the next chart changed there: it stays between them', () => {
    const note = open([chart(1), words('sweep of the low'), chart(2), words('entry at the gap'), words('')])
    expect(note.click(2)).toBe(true)
    note.comesIn([chart(1), words('sweep of the low, at ten'), chart(2, 'five minutes'), words('entry at the gap'), words('')])
    note.type('mine')
    expect(written(note.state.doc)).toEqual(['C1', 'sweep of the low, at ten', 'mine', 'C2(five minutes)', 'entry at the gap'])
  })
  it('above the first chart, while words came in there and that chart is smaller now: right above the chart', () => {
    const note = open([chart(1), chart(2), chart(3), words('')])
    expect(note.click(0)).toBe(true)
    note.comesIn([words('before the open'), chart(1, '', 60), chart(2), chart(3), words('')])
    note.type('mine')
    expect(written(note.state.doc)).toEqual(['before the open', 'mine', 'C1', 'C2', 'C3'])
  })
  it('under words, while the words before them went and the chart below changed: under the same words', () => {
    const note = open([chart(1), chart(2), words('first'), words('second'), words(''), chart(3), words('')])
    expect(note.click(5)).toBe(true)
    note.comesIn([chart(1), words(''), words('second'), chart(3, 'one minute'), words('')])
    note.type('mine')
    expect(written(note.state.doc)).toEqual(['C1', 'second', 'mine', 'C3(one minute)'])
  })
  it('above two charts that belong together: not between them', () => {
    const note = open([chart(1), words('one'), chart(2), chart(3), words('')])
    expect(note.click(2)).toBe(true)
    note.comesIn([chart(1), words('one more'), chart(2, 'one minute'), chart(3), words('')])
    note.type('mine')
    expect(written(note.state.doc)).toEqual(['C1', 'one more', 'mine', 'C2(one minute)', 'C3'])
  })
})

describe('an empty line of the note', () => {
  it('on which he wrote there: he gets one under those words', () => {
    const note = open([chart(1), words('')])
    note.toEnd()
    note.comesIn([chart(1), words('theirs')])
    note.type('mine')
    expect(written(note.state.doc)).toEqual(['C1', 'theirs', 'mine'])
  })
  it('the only one of a new note, and words come in', () => {
    const note = open([words('')])
    note.toEnd()
    note.comesIn([words('theirs')])
    note.type('mine')
    expect(written(note.state.doc)).toEqual(['theirs', 'mine'])
  })
  it('that is still empty there: no second one is put in', () => {
    const note = open([chart(1), words('')])
    note.toEnd()
    note.comesIn([words('before the open'), chart(1), words('')])
    expect(read(note.state.doc)).toEqual(['before the open', 'C1', '_'])
    expect(freeSpan(note.state)).toBe(null)
  })
  it.each([
    ['the very same', [words('sweep of the low'), chart(1)]],
    ['other words above', [words('sweep of the low, at ten'), chart(1)]],
    ['the chart alone', [chart(1)]]
  ])('the last one, under a chart, and what comes in ends with the chart (%s): he is still under it', (_what, next) => {
    const note = open([words('sweep of the low'), chart(1), words('')])
    note.toEnd()
    note.comesIn(next)
    note.type('mine')
    expect(written(note.state.doc)).toEqual([...written(docOf(next)), 'mine'])
  })
})

describe('on one of two empty lines, one of which went there while a line was written further up', () => {
  it.each([
    ['under a chart', [chart(1), words(''), words(''), words('entry at the gap')], [words('theirs'), chart(1), words(''), words('entry at the gap')], ['theirs', 'C1', 'mine', 'entry at the gap']],
    ['under words, at the end of the note', [words('sweep of the low'), words(''), words('')], [words('theirs'), words('sweep of the low'), words('')], ['theirs', 'sweep of the low', 'mine']]
  ])('%s: what he types is a line by itself', (_where, blocks, next, then) => {
    const note = open(blocks)
    note.toLine(1)
    note.comesIn(next)
    note.type('mine')
    expect(written(note.state.doc)).toEqual(then)
  })
})

describe('Ctrl+Z after something came in', () => {
  it.each([
    ['theirs', [words('theirs')]],
    ['theirs, and Enter', [words('theirs'), words('')]]
  ])('he had pressed Enter, and on that empty line there is now %s: it stays, however often he presses', (_what, more) => {
    const note = open([words('sweep of the low')])
    note.toEnd()
    note.enter()
    note.comesIn([words('sweep of the low'), ...more])
    note.pause()
    note.type('mine')
    while (note.undo());
    expect(written(note.state.doc)).toEqual(['sweep of the low', 'theirs'])
    while (note.redo());
    expect(written(note.state.doc)).toEqual(['sweep of the low', 'theirs', 'mine'])
  })
  it('what he wrote before it can still be taken back where nothing of theirs is in it', () => {
    const note = open([words('sweep of the low'), words('entry')])
    note.toEnd()
    note.type(' at the gap')
    note.comesIn([words('theirs'), words('sweep of the low, at ten'), note.stored()[1]!, words('and below')])
    note.pause()
    note.type(', late')
    expect(written(note.state.doc)).toEqual(['theirs', 'sweep of the low, at ten', 'entry at the gap, late', 'and below'])
    while (note.undo());
    expect(written(note.state.doc)).toEqual(['theirs', 'sweep of the low, at ten', 'entry', 'and below'])
  })
})

it('any note, any such line, any other version of it up to three times: his word is on a line of its own, nothing else is lost, doubled or moved, and Ctrl+Z takes back his word alone', () => {
  let seed = 0
  const random = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const below = (n: number): number => Math.floor(random() * n)
  let last = 0
  const some = (): RichNode => {
    const [kind, text] = [below(12), `w${++last}`]
    if (kind < 4) return chart(last % 8000)
    if (kind < 6) return words('')
    if (kind < 9) return words(text)
    if (kind === 9) return { type: 'heading', attrs: { level: 2, writtenAt: AT }, content: [{ type: 'text', text }] }
    if (kind === 10) return { type: 'bulletList', content: [{ type: 'listItem', content: [words(text)] }, { type: 'listItem', content: [words(`${text}b`)] }] }
    return { type: 'blockquote', content: [words(text)] }
  }
  const changed = (blocks: RichNode[], adds = false): RichNode[] => {
    const next = structuredClone(blocks)
    if (adds) for (let times = 1 + below(3); times > 0; times--) next.splice(below(next.length + 1), 0, words(`t${++last}`))
    if (adds) return next
    for (let times = 1 + below(4); times > 0; times--) {
      const [at, what] = [below(next.length + 1), below(9)]
      const block = next[at]
      if (what < 3) next.splice(at, 0, some())
      else if (what < 5) next.splice(at, 1)
      else if (what < 7 && block) next[at] = block.type === 'noteImage' ? { ...block, attrs: { ...block.attrs, caption: `c${++last}` } } : block.type === 'paragraph' ? words(`${block.content?.[0]?.text ?? ''} w${++last}`.trim()) : some()
      else if (what === 7 && next.length > 1) next.splice(below(next.length), 0, ...next.splice(below(next.length), 1))
      else if (what === 8 && below(4) === 0) next.length = 0
    }
    return docOf(next).toJSON().content as RichNode[]
  }
  let lines = 0
  for (let n = 1; n <= 2500; n++) {
    seed = n * 7919
    let blocks = docOf(Array.from({ length: 1 + below(7) }, below(6) === 0 ? () => chart(++last % 8000) : some)).toJSON().content as RichNode[]
    const note = open(blocks)
    if (!note.click(below(blocks.length + 1))) continue
    lines++
    const clicked = freeSpan(note.state) !== null
    for (let rounds = 1 + below(3); rounds > 0; rounds--) {
      blocks = changed(blocks)
      note.comesIn(blocks)
      note.state.doc.check()
      if (!clicked) continue
      const { $from, empty } = note.state.selection
      expect([empty, $from.depth, $from.parent.content.size, freeSpan(note.state) !== null], `note ${n}`).toEqual([true, 1, 0, true])
    }
    const theirs = written(docOf(blocks))
    note.type('mine')
    const now = written(note.state.doc)
    expect(now.filter((text) => text !== 'mine'), `note ${n}`).toEqual(theirs)
    expect(now, `note ${n}`).toHaveLength(theirs.length + 1)
    expect(note.undo(), `note ${n}`).toBe(true)
    expect(written(note.state.doc), `note ${n}`).toEqual(theirs)
    note.redo()
    expect(written(note.state.doc), `note ${n}`).toEqual(now)
  }
  expect(lines).toBeGreaterThan(1000)

  // He writes, presses Enter, goes elsewhere, and something comes in now and then: then Ctrl+Z on and on.
  for (let n = 1; n <= 700; n++) {
    seed = n * 104_729
    const note = open(Array.from({ length: 1 + below(5) }, some))
    const theirs = new Set<string>()
    for (let steps = 3 + below(8); steps > 0; steps--) {
      const what = below(8)
      if (what < 2) note.type(` w${++last} `)
      else if (what < 4) note.enter()
      else if (what === 4) note.toEnd()
      else if (what === 5) note.click(below(note.state.doc.childCount + 1))
      else {
        const next = changed(note.stored(), true)
        for (const word of docOf(next).textBetween(0, docOf(next).content.size, ' ').match(/t\d+/g) ?? []) theirs.add(word)
        note.comesIn(next)
      }
      if (below(2) === 0) note.pause()
    }
    const lost = (): string[] => [...theirs].filter((word) => !new RegExp(`${word}(?!\\d)`).test(note.state.doc.textBetween(0, note.state.doc.content.size, ' ')))
    for (let times = 0; times < 40 && note.undo(); times++) expect(lost(), `note ${n}, ${times + 1} times`).toEqual([])
    for (let times = 0; times < 40 && note.redo(); times++) expect(lost(), `note ${n}, again ${times + 1} times`).toEqual([])
  }
})
