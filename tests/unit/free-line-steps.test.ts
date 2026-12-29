/**
 * Lines put in for him where he clicked (editor/freeLine.ts) and the steps of undo: whatever he writes on them, rubs out,
 * leaves and goes back to, all of it undone is the note as it was, all of it done again the note as he had it, and what
 * is stored never holds a line he only clicked. Random runs, the editor's own extensions, made-up words only.
 */
import { Editor } from '@tiptap/core'
import { splitBlock } from '@tiptap/pm/commands'
import { closeHistory, redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { describe, expect, it, vi } from 'vitest'
import type { RichDoc, RichNode } from '@shared/types'
import { buildExtensions } from '../../src/renderer/src/components/editor/extensions'
import { leaving, lineFor, noteIn, standAt } from '../../src/renderer/src/components/editor/freeLine'
import { blockStart, kindsIn } from '../../src/renderer/src/components/editor/pictureWords'

vi.mock('../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../src/renderer/src/lib/images', () => ({ pictureForNote: async () => null }))

const AT = Date.UTC(2026, 11, 17, 15, 41, 7)
const made = new Editor({ extensions: buildExtensions({ onSubmit: () => undefined, createdAt: () => AT } as unknown as Parameters<typeof buildExtensions>[0]), content: { type: 'doc', content: [{ type: 'paragraph' }] } })
const words = (text: string): RichNode => (text ? { type: 'paragraph', attrs: { writtenAt: AT }, content: [{ type: 'text', text }] } : { type: 'paragraph' })
const chart = (n: number): RichNode => ({ type: 'noteImage', attrs: { attachmentId: `pict-0000-${1000 + n}`, width: 100, caption: '', naturalWidth: 1600, naturalHeight: 860, writtenAt: AT } })
const NOTE = [words('plan'), chart(1), words('one long'), words('one more'), chart(2), words('two short'), words(''), words('water'), chart(3), words('')]
const read = ({ content }: RichDoc): string => (content ?? []).map((node) => (node.type === 'noteImage' ? `[${Number(String(node.attrs!.attachmentId).slice(-4)) - 1000}]` : (node.content ?? []).map(({ text }) => text).join('') || '_')).join(' / ')

function open() {
  let state = EditorState.create({ doc: made.schema.nodeFromJSON({ type: 'doc', content: NOTE }), schema: made.schema, plugins: made.extensionManager.plugins })
  const dispatch = (tr: Transaction): void => {
    state = state.apply(tr)
    // As the plugin does whenever the note or the caret has changed.
    for (let left = leaving(state); left; left = leaving(state)) state = state.apply(left)
  }
  const go = (pos: number): void => dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)))
  return {
    /** A click above block `before`, as `writeFree` answers it. */
    click(before: number): void {
      const line = lineFor(kindsIn(state.doc), before)
      if (!line) return
      const { at, add } = line
      const from = blockStart(state.doc, add > 0 ? at - add + 1 : at)
      if (add === 0) return go(from + 1)
      const tr = state.tr.insert(from, Array.from({ length: add }, () => made.schema.nodes.paragraph!.create()))
      dispatch(standAt(tr, { from, to: from + add * 2 }).setMeta('addToHistory', false).setMeta('preventUpdate', true).setSelection(TextSelection.create(tr.doc, from + (add - 1) * 2 + 1)))
    },
    /** The caret at the end of block `index`, where it has words. */
    to(index: number): void {
      if (state.doc.child(index).isTextblock) go(blockStart(state.doc, index + 1) - 1)
    },
    type: (text: string) => dispatch(state.tr.insertText(text)),
    /** Rubs out what stands before the caret on its line, or so many letters of it. */
    rub(letters: number): void {
      const { $head } = state.selection
      const from = Math.max($head.start(), $head.pos - letters)
      if (from < $head.pos) dispatch(state.tr.delete(from, $head.pos))
    },
    enter: () => splitBlock(state, dispatch),
    pause: () => dispatch(closeHistory(state.tr)),
    undo: () => undo(state, dispatch),
    redo: () => redo(state, dispatch),
    blocks: () => state.doc.childCount,
    steps: () => [undoDepth(state), redoDepth(state)] as const,
    stored: (): RichDoc => noteIn({ state } as Editor),
    shown: () => read(state.doc.toJSON() as RichDoc)
  }
}

describe('lines put in for him, and the steps of undo', () => {
  it('what he cut from between two charts comes back between them, not with the chart above', () => {
    const note = open()
    note.click(4)
    note.type('chop all morning')
    const had = '[1] / one long / one more / _ / chop all morning / [2]'
    expect(note.shown()).toContain(had)
    note.pause()
    note.rub(99)
    note.to(0)
    expect(note.shown()).toBe('plan / [1] / one long / one more / [2] / two short / _ / water / [3] / _')
    note.undo()
    expect(note.shown()).toContain(had)
    note.redo()
    expect(note.shown()).toContain('one more / [2]')
    note.undo()
    note.undo()
    expect(read(note.stored()), 'all of it back').toBe('plan / [1] / one long / one more / [2] / two short / _ / water / [3] / _')
    note.redo()
    expect(note.shown()).toContain(had)
  })

  it('undone it is the note as it was, done again as he had it', () => {
    const wrong: string[] = []
    for (let seed = 1; seed <= 400; seed++) {
      let x = seed * 2654435761
      const pick = (n: number): number => {
        x = Math.imul(x ^ (x >>> 15), 2246822519) + seed
        return ((x >>> 8) & 0xffff) % n
      }
      const note = open()
      const before = JSON.stringify(note.stored())
      const did: string[] = []
      for (let step = 0; step < 14; step++) {
        const at = pick(note.blocks() + 1)
        const what = pick(12)
        const [name, act] = (
          [
            [`click ${at}`, () => note.click(at)], [`click ${at}`, () => note.click(at)], [`click ${at}`, () => note.click(at)],
            [`type w${step}`, () => note.type(`w${step}`)], [`type w${step}`, () => note.type(`w${step}`)], [`type w${step}`, () => note.type(`w${step}`)],
            ['rub all', () => note.rub(99)], ['rub 1', () => note.rub(1)],
            [`to ${at % note.blocks()}`, () => note.to(at % note.blocks())],
            ['pause', () => note.pause()], ['undo', () => note.undo()], ['redo', () => note.redo()]
          ] as Array<[string, () => void]>
        )[what]!
        act()
        did.push(`${name} -> ${note.shown()}`)
      }
      const had = JSON.stringify(note.stored())
      const back = note.steps()[1]
      while (note.undo());
      const undone = JSON.stringify(note.stored())
      while (note.steps()[1] > back && note.redo());
      const again = JSON.stringify(note.stored())
      if (undone !== before) wrong.push(`${seed} undone: ${read(JSON.parse(undone) as RichDoc)}\n  ${did.join('\n  ')}`)
      else if (again !== had) wrong.push(`${seed} again: ${read(JSON.parse(again) as RichDoc)}, not ${read(JSON.parse(had) as RichDoc)}\n  ${did.join('\n  ')}`)
    }
    expect(wrong.slice(0, 2).join('\n'), `${wrong.length} of 400`).toBe('')
  })
})
