/**
 * A picture of the open note and its words, whatever is done to it: no line passes to another
 * picture by itself, nothing is lost, one undo puts it back, and nothing is stored for it
 * (editor/pictureWords.ts, pictureDrag.ts, extensions.ts). And where the app itself puts a line of
 * the log. The editor's own extensions, headless. Made-up words only.
 */
import { Editor, getSchema, type AnyExtension } from '@tiptap/core'
import { closeHistory, history, undo } from '@tiptap/pm/history'
import type { Node as PMNode, Schema } from '@tiptap/pm/model'
import { EditorState, NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { pictureSets } from '@shared/pictureWords'
import { appendLogBlocks, logImage, logParagraph, quickNoteLine } from '@shared/sessionLog'
import type { RichDoc, RichNode } from '@shared/types'

vi.mock('../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../src/renderer/src/lib/images', () => ({ pictureForNote: async () => ({ attachmentId: 'pict-0000-1117', width: 100 }) }))

type Attrs = Record<string, unknown> & { drawing: number }
const { appendLogEntries, buildExtensions, insertDrawingNode, insertImageFiles, insertMarkedNode, removeImageNode } = await vi.importActual<{
  appendLogEntries: (editor: Editor, blocks: RichNode[]) => void
  buildExtensions: (options: { onSubmit: () => void; createdAt?: () => number | null }) => AnyExtension[]
  insertDrawingNode: (editor: Editor, attrs: Attrs) => void
  insertImageFiles: (editor: Editor, files: File[]) => Promise<string[]>
  insertMarkedNode: (editor: Editor, attachmentId: string, hint: number | undefined, attrs: Record<string, unknown>) => void
  removeImageNode: (editor: Editor, attachmentId: string) => void
}>('../../src/renderer/src/components/editor/extensions')
const { afterItsWords, blockStart, kindsIn, picturesApart, picturesBefore } = await vi.importActual<typeof import('../../src/renderer/src/components/editor/pictureWords')>('../../src/renderer/src/components/editor/pictureWords')
const { carriedWith, moveBlocks } = await vi.importActual<{
  carriedWith: (doc: PMNode, index: number) => { from: number; to: number }
  moveBlocks: (state: EditorState, span: { from: number; to: number }, pos: number) => Transaction
}>('../../src/renderer/src/components/editor/pictureDrag')

const MINUTE = 60_000
/** 9:41:07 AM in Chicago on Thursday 17 December 2026. */
const T = Date.UTC(2026, 11, 17, 15, 41, 7)

/** A note as one line a block: `P1` a picture, `_` an empty line, `# H` a heading, anything else his words, written a minute apart. */
const blocksOf = (lines: string[]): RichNode[] =>
  lines.map((line, index) => {
    const writtenAt = T + index * MINUTE
    if (/^P\d$/.test(line)) return { type: 'noteImage', attrs: { attachmentId: `pict-0000-111${line[1]}`, width: 100, caption: '', naturalWidth: 1600, naturalHeight: 860, writtenAt } }
    if (line === '_') return { type: 'paragraph' }
    if (line.startsWith('# ')) return { type: 'heading', attrs: { level: 2, writtenAt }, content: [{ type: 'text', text: line.slice(2) }] }
    return { type: 'paragraph', attrs: { writtenAt }, content: [{ type: 'text', text: line }] }
  })
const read = (doc: PMNode): string => {
  const lines: string[] = []
  doc.forEach((node) => void lines.push(node.type.name === 'noteImage' ? `P${String(node.attrs.attachmentId).at(-1)}` : node.type.name === 'heading' ? `# ${node.textContent}` : node.textContent || '_'))
  return lines.join(' / ')
}

const opened: Editor[] = []
/** The editor as the app builds it, with its plugins running (it adds them only when it is shown on a page). */
function open(...lines: string[]): Editor {
  const editor = new Editor({ extensions: buildExtensions({ onSubmit: () => undefined, createdAt: () => T }), content: { type: 'doc', content: blocksOf(lines) } })
  editor.view.updateState(editor.state.reconfigure({ plugins: editor.extensionManager.plugins }))
  // Without a page it says it is gone.
  Object.defineProperty(editor, 'isDestroyed', { get: () => false })
  opened.push(editor)
  return editor
}
beforeEach(() => void vi.useFakeTimers({ now: T + 60 * MINUTE }))
afterEach(() => {
  while (opened.length > 0) opened.pop()!.destroy()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const indexOf = (editor: Editor, line: string): number => read(editor.state.doc).split(' / ').indexOf(line)
const placeOf = (editor: Editor, line: string): number => blockStart(editor.state.doc, indexOf(editor, line))
const cut = (editor: Editor, from: string, upTo = from): void => editor.view.dispatch(editor.state.tr.delete(placeOf(editor, from), blockStart(editor.state.doc, indexOf(editor, upTo) + 1)))
/** Drag a picture right above `line`, or to the end of the note. */
const drag = (editor: Editor, picture: string, line: string | null): void => {
  const { state, view } = editor
  view.dispatch(moveBlocks(state, carriedWith(state.doc, indexOf(editor, picture)), line === null ? state.doc.content.size : placeOf(editor, line)))
}
const caret = (editor: Editor, line: string, offset: number): void => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, placeOf(editor, line) + 1 + offset)))
const picture = (n: number): Attrs => ({ attachmentId: `pict-0000-111${n}`, width: 100, naturalWidth: 640, naturalHeight: 360, drawing: 1 })

describe('no line passes to another picture by itself', () => {
  test.each<[string, string[], (editor: Editor) => void, string]>([
    ['a chart cut away: its words stay, not under the chart above', ['P1', 'a', 'P2', 'b'], (e) => cut(e, 'P2'), 'P1 / a / _ / b'],
    ['nor under a bare one above, whose empty line is its own', ['P1', '_', 'P2', 'b'], (e) => cut(e, 'P2'), 'P1 / _ / _ / b'],
    ['nor under one with nothing between', ['P1', 'P2', 'b', 'c'], (e) => cut(e, 'P2'), 'P1 / b / c'],
    ['cut with its first words: what is left of them stays apart', ['P1', 'a', 'P2', 'b', 'c'], (e) => cut(e, 'P2', 'b'), 'P1 / a / _ / c'],
    ['a chart from above, all its words cut with it', ['P1', 'a', 'b', '_', 'c'], (e) => cut(e, 'P1', 'b'), '_ / c'],
    ['the only chart cut away: its words stand where they stood', ['P1', 'a', '_', 'c'], (e) => cut(e, 'P1'), 'a / _ / c'],
    ['one of two charts: the words stay with the other', ['P1', 'P2', 'a'], (e) => cut(e, 'P1'), 'P2 / a'],
    ['a chart taken back out by the app', ['P1', 'a', 'P2', 'b'], (e) => removeImageNode(e, 'pict-0000-1112'), 'P1 / a / _ / b'],
    ['a chart dragged up over another takes its words along', ['P1', 'a', '_', 'P2', 'b', '_', 'c'], (e) => drag(e, 'P2', 'P1'), 'P2 / b / P1 / a / _ / _ / c'],
    ['and down to the end', ['P1', 'a', 'P2', 'b', '_', 'c'], (e) => drag(e, 'P1', null), 'P2 / b / _ / c / P1 / a'],
    ['between loose lines: the one below it stays apart', ['a', 'b', 'P1', 'x'], (e) => drag(e, 'P1', 'b'), 'a / P1 / x / _ / b'],
    ['one of two charts dragged away goes alone', ['P1', 'P2', 'a', '_', 'c'], (e) => drag(e, 'P1', null), 'P2 / a / _ / c / P1 / _'],
    ['a bare chart takes its empty line along', ['P1', '_', 'P2', 'a'], (e) => drag(e, 'P1', null), 'P2 / a / P1 / _'],
    ['a bare one put right on top of a loose line: that line is its words', ['a', '_', 'b', '# H', 'P1', 'P2', 'x'], (e) => drag(e, 'P1', 'b'), 'a / _ / P1 / b / # H / P2 / x'],
    ['put above the empty line over a loose one it stands by itself', ['P1', 'a', '_', 'b', 'P2', 'P3', 'x'], (e) => drag(e, 'P2', '_'), 'P1 / a / P2 / _ / _ / b / P3 / x'],
    ['but never a line of another chart', ['P1', 'a', 'b', '# H', 'P2', 'P3', 'x'], (e) => drag(e, 'P2', 'b'), 'P1 / a / P2 / _ / _ / b / # H / P3 / x']
  ])('%s', (_name, note, act, want) => {
    const editor = open(...note)
    act(editor)
    expect(read(editor.state.doc)).toBe(want)
    // One undo, and the note is as it was.
    editor.commands.undo()
    expect(read(editor.state.doc)).toBe(note.join(' / '))
  })

  test('taking the empty line out joins them, and it stays so', () => {
    const editor = open('P1', 'a', 'P2', 'b')
    cut(editor, 'P2')
    caret(editor, 'b', 0)
    // The empty line above goes, as Backspace does it.
    editor.view.dispatch(editor.state.tr.delete(placeOf(editor, '_'), placeOf(editor, 'b')))
    expect(read(editor.state.doc)).toBe('P1 / a / b')
    editor.view.dispatch(editor.state.tr.insertText('x', placeOf(editor, 'b') + 2))
    expect(read(editor.state.doc)).toBe('P1 / a / bx')
  })

  test('an earlier version put back in place of the whole note is exactly that version', () => {
    const editor = open('a', 'b', 'P1', 'c', '_')
    const version = editor.schema.nodeFromJSON({ type: 'doc', content: blocksOf(['P2', 'a', 'c', 'P1', 'b']) })
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, version.content))
    expect(read(editor.state.doc)).toBe('P2 / a / c / P1 / b')
  })

  test('nor does a time or an edited mark change: not with the empty line, not with a drag', () => {
    const editor = open('P1', 'a', 'P2', 'b')
    // Written before times were kept: it has none, and gets none by being moved.
    editor.view.dispatch(editor.state.tr.setNodeAttribute(placeOf(editor, 'a'), 'writtenAt', null).setMeta('entryTimes.keep', true))
    const marks = (): unknown[] => {
      const all: unknown[] = []
      editor.state.doc.forEach((node) => void ((node.isAtom || node.content.size > 0) && all.push([node.attrs.attachmentId ?? node.textContent, node.attrs.writtenAt, node.attrs.editedAt])))
      return all
    }
    const before = marks().filter((_mark, index) => index !== 2)
    expect(before[1]).toEqual(['a', null, null])
    cut(editor, 'P2')
    expect(read(editor.state.doc)).toBe('P1 / a / _ / b')
    expect(marks()).toEqual(before)
    drag(editor, 'P1', null)
    expect(marks().sort()).toEqual([...before].sort())
  })
})

describe('where a new picture goes', () => {
  const put = (editor: Editor, n: number): string => {
    insertDrawingNode(editor, picture(n))
    const { $from } = editor.state.selection
    // The caret is on the empty line under it.
    expect($from.parent.content.size).toBe(0)
    expect(read(editor.state.doc).split(' / ')[$from.index(0) - 1]).toBe(`P${n}`)
    return read(editor.state.doc)
  }

  test('with its own empty line; an older line below it stays apart', () => {
    const editor = open('a', 'b')
    caret(editor, 'a', 1)
    expect(put(editor, 7)).toBe('a / P7 / _ / _ / b')
  })
  test('in the middle of a line: both halves stay, the second apart', () => {
    const editor = open('P1', 'swept low')
    caret(editor, 'swept low', 5)
    expect(put(editor, 7)).toBe('P1 / swept / P7 / _ / _ / low')
  })
  test('under a bare one, on its empty line: one set, unless that one is long ago', () => {
    const late = open('P1', '_')
    caret(late, '_', 0)
    expect(put(late, 7)).toBe('P1 / _ / P7 / _')
    vi.setSystemTime(T + 5 * MINUTE)
    const soon = open('P1', '_')
    caret(soon, '_', 0)
    expect(put(soon, 7)).toBe('P1 / P7 / _')
  })
  test('what he types while it is read in are its words, with their own time; the older line below stays apart', async () => {
    // Only for bringing the caret into view once the picture has its height.
    vi.stubGlobal('requestAnimationFrame', () => 0)
    const editor = open('a', '_', 'b')
    caret(editor, '_', 0)
    const done = insertImageFiles(editor, [new File([], 'chart.png')])
    editor.view.dispatch(editor.state.tr.insertText('x'))
    vi.setSystemTime(T + 61 * MINUTE)
    expect(await done).toEqual([])
    expect(read(editor.state.doc)).toBe('a / P7 / x / _ / b')
    expect(editor.state.doc.child(2).attrs.writtenAt).toBe(T + 60 * MINUTE)
    expect(editor.state.selection.$from.parent.textContent).toBe('x')
  })
  test('with a chart outlined: under that one’s words', () => {
    const editor = open('P1', 'a', 'b', '_', 'c')
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    expect(put(editor, 7)).toBe('P1 / a / b / P7 / _ / _ / c')
  })
  test('the same chart once more: the caret is under the new one', () => {
    const editor = open('P1', 'a', '_')
    caret(editor, '_', 0)
    expect(put(editor, 1)).toBe('P1 / a / P1 / _')
    expect(editor.state.selection.$from.index(0)).toBe(3)
    expect([0, 1, 2].map((index) => picturesBefore(editor.state.doc, blockStart(editor.state.doc, index)))).toEqual([0, 1, 1])
  })
  test('a copy with his ink on it goes right under its chart and shares its words', () => {
    const editor = open('P1', 'a')
    insertMarkedNode(editor, 'pict-0000-1111', 0, picture(7))
    expect(read(editor.state.doc)).toBe('P1 / P7 / a')
  })
  test('the place under a picture’s words: after them, on the empty line when it has none, and right after one inside a quote', () => {
    const { doc } = open('P1', 'a', 'b', '_', 'P2', '_').state
    expect(afterItsWords(doc, 0)).toBe(blockStart(doc, 3))
    expect(afterItsWords(doc, blockStart(doc, 4))).toBe(blockStart(doc, 5))
    const quoted = doc.type.create(null, doc.type.schema.nodes.blockquote!.create(null, [doc.child(1), doc.child(0), doc.child(2)]))
    expect(quoted.nodeAt(4)!.type.name).toBe('noteImage')
    expect(afterItsWords(quoted, 4)).toBe(5)
  })
})

const schema = getSchema(buildExtensions({ onSubmit: () => undefined }))

test('nothing of it is stored: the blocks of a note have the same attributes without it', () => {
  const without = getSchema(buildExtensions({ onSubmit: () => undefined }).filter((one) => one.name !== 'pictureWords'))
  const attributes = (one: Schema): Record<string, string[]> => Object.fromEntries(Object.entries(one.nodes).map(([name, type]) => [name, Object.keys(type.spec.attrs ?? {})]))
  expect(attributes(schema)).toEqual(attributes(without))
})

describe('what the app adds by itself', () => {
  const words = quickNoteLine(T, 'out at the high')
  const line = logParagraph(words, T)
  const shown = (text: string): string => text.replace(words, 'log')
  /** The same note, open and not. */
  const both = (...note: string[]): string[] => {
    const editor = open(...note)
    caret(editor, note.find((one) => one !== '_' && !one.startsWith('P')) ?? '_', 0)
    appendLogEntries(editor, [line])
    const closed: RichDoc = appendLogBlocks({ type: 'doc', content: blocksOf(note) }, [line])
    return [shown(read(editor.state.doc)), shown(read(schema.nodeFromJSON(closed)))]
  }

  test('a quick note goes under the empty line kept for his last chart, in an open note and in one that is not', () => {
    // His words go right under the chart after it.
    expect(both('P1', '_')).toEqual(['P1 / _ / log', 'P1 / _ / log'])
    expect(both('P1', 'a')).toEqual(['P1 / a / log', 'P1 / a / log'])
    // His caret further up.
    expect(both('a', 'P1', '_')).toEqual(['a / P1 / _ / log', 'a / P1 / _ / log'])
    expect(both('a')).toEqual(['a / log', 'a / log'])
  })
  test('an empty line that is kept for nothing stays below it, as ever', () => {
    expect(both('a', '_')[0]).toBe('a / log / _')
    expect(both('P1', 'a', '_')[0]).toBe('P1 / a / log / _')
  })
  test('and under the empty line his caret is on, right under his words', () => {
    const editor = open('P1', 'a', '_')
    caret(editor, '_', 0)
    appendLogEntries(editor, [line])
    expect(shown(read(editor.state.doc))).toBe('P1 / a / _ / log')
    expect(editor.state.selection.$from.index(0)).toBe(2)
  })
  test('a snapshot starts a set of its own', () => {
    const editor = open('P1', 'a')
    appendLogEntries(editor, [logImage({ attachmentId: 'pict-0000-1119', caption: '09:42:00 · ES1! 1,234.25', width: 1600, height: 860 }, T)])
    expect(read(editor.state.doc)).toBe('P1 / a / P9 / _')
    expect(pictureSets(kindsIn(editor.state.doc)).map((set) => set.pictures)).toEqual([[0], [2]])
  })
})

test('random edits: no line passes to another picture, nothing is lost, one undo puts it back', { timeout: 300_000 }, () => {
  let made = 0
  const at = (): number => 1_000_000 + ++made
  const newPicture = (): PMNode => schema.nodes.noteImage!.create({ attachmentId: `pic${++made}`, writtenAt: at() })
  const newLine = (): PMNode => schema.nodes.paragraph!.create({ writtenAt: at() }, schema.text(`line ${++made}`))
  const newEmpty = (): PMNode => schema.nodes.paragraph!.create()
  const newHeading = (): PMNode => schema.nodes.heading!.create({ level: 2 }, schema.text(`heading ${++made}`))
  /** Each line and the pictures it stands with. */
  const standing = (doc: PMNode): Map<string, string[]> => {
    const all = new Map<string, string[]>()
    const kinds = kindsIn(doc)
    kinds.forEach((kind, index) => void (kind === 'words' && all.set(doc.child(index).textContent, [])))
    for (const { pictures, words } of pictureSets(kinds)) for (const index of words) all.set(doc.child(index).textContent, pictures.map((one) => String(doc.child(one).attrs.attachmentId)))
    return all
  }
  const holds = (doc: PMNode): string[] => {
    const all: string[] = []
    doc.forEach((node) => void (node.type.name === 'noteImage' ? all.push(String(node.attrs.attachmentId)) : node.textContent && all.push(node.textContent)))
    return all.sort()
  }

  let steps = 0
  let left = 0
  let joined = 0
  for (let run = 1; run <= 3000; run++) {
    // Numbers that are the same in every run.
    let seed = run
    const roll = (n: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
      return Math.floor((seed / 0x80000000) * n)
    }
    const kinds = [newPicture, newLine, newLine, newLine, newPicture, newEmpty, newHeading]
    let state = EditorState.create({ doc: schema.nodes.doc!.create(null, [...Array.from({ length: 3 + roll(12) }, () => kinds[roll(kinds.length)]!()), newEmpty()]), plugins: [history({ newGroupDelay: 0 }), picturesApart()] })
    for (let step = 0; step < 6; step++) {
      const before = state.doc
      const was = standing(before)
      const had = holds(before)
      const pictures: number[] = []
      before.forEach((node, _pos, index) => void (node.type.name === 'noteImage' && pictures.push(index)))
      let tr = closeHistory(state.tr)
      let gone: string[] = []
      let added: string[] = []
      /** A picture that brings no words, put right on top of a line. */
      let bare = false
      /** A line cut in two, and its halves. */
      let halves: string[] = []
      const what = roll(5)
      if (what === 0) {
        const node = newPicture()
        added = [String(node.attrs.attachmentId)]
        tr.insert(blockStart(before, roll(before.childCount + 1)), node)
      } else if (what === 1) {
        // In the middle of a line.
        const spots: number[] = []
        before.forEach((block, pos) => void (block.type.name === 'paragraph' && block.content.size > 2 && spots.push(pos + 2 + roll(block.content.size - 1))))
        if (spots.length === 0) continue
        const spot = spots[roll(spots.length)]!
        const { parent, parentOffset } = before.resolve(spot)
        const [line, first, second] = [parent.textContent, parent.textContent.slice(0, parentOffset), parent.textContent.slice(parentOffset)]
        // Lines are known by their words here: halves that read like another line are left out.
        if (first === second || [first, second].some((half) => had.includes(half) || !half.trim())) continue
        const node = newPicture()
        added = [String(node.attrs.attachmentId), first, second]
        gone = [line]
        halves = [line, first, second]
        tr.replaceRangeWith(spot, spot, node)
      } else if (what === 2) {
        // Whole blocks marked with the mouse and cut, a picture among them. (An empty line he takes away himself joins what stood apart: that is how he says so.)
        const from = roll(before.childCount)
        const to = Math.min(before.childCount, from + 1 + roll(4))
        if (to - from >= before.childCount || !pictures.some((index) => index >= from && index < to)) continue
        for (let index = from; index < to; index++) {
          const node = before.child(index)
          if (node.type.name === 'noteImage') gone.push(String(node.attrs.attachmentId))
          else if (node.textContent) gone.push(node.textContent)
        }
        tr.delete(blockStart(before, from), blockStart(before, to))
      } else if (pictures.length === 0) continue
      else if (what === 3) {
        const index = pictures[roll(pictures.length)]!
        gone = [String(before.child(index).attrs.attachmentId)]
        tr.delete(blockStart(before, index), blockStart(before, index + 1))
      } else {
        const span = carriedWith(before, pictures[roll(pictures.length)]!)
        const target = blockStart(before, roll(before.childCount + 1))
        if (target >= span.from && target <= span.to) continue
        tr = moveBlocks(state, span, target)
        bare = !before.slice(span.from, span.to).content.content.some((node) => node.isTextblock && node.content.size > 0)
      }
      state = state.applyTransaction(tr).state
      state.doc.check()
      steps++
      for (const [line, ids] of standing(state.doc)) {
        const old = was.get(halves.slice(1).includes(line) ? halves[0]! : line)
        if (!old || ids.length === 0) {
          if (old && old.length > 0 && !old.every((id) => gone.includes(id))) left++
        } else if (bare && old.length === 0) joined++
        else if (!ids.some((id) => old.includes(id))) throw new Error(`run ${run} step ${step}: "${line}" stood with [${old}] and stands with [${ids}]\n${before}\n${state.doc}`)
      }
      expect(holds(state.doc)).toEqual([...had.filter((one) => !gone.includes(one)), ...added].sort())
      if (roll(4) === 0) {
        undo(state, (back) => void (state = state.apply(back)))
        expect(state.doc.eq(before)).toBe(true)
      }
    }
  }
  // It must have met every kind of edit often: lines set apart by a picture put between, and loose ones under a bare picture put on top of them.
  expect(steps).toBeGreaterThan(10_000)
  expect(left).toBeGreaterThan(500)
  expect(joined).toBeGreaterThan(300)
})
