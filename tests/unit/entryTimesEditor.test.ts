/**
 * When each entry of a note was written, in the editor itself: the real extensions in a headless
 * editor (no window). TipTap adds its plugins only when it is shown on the page, so they are added
 * here the same way; the app's clock is a fake one the tests move.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/components/editor/ImageNodeView', () => ({ ImageNodeView: () => null }))
vi.mock('../../src/renderer/src/lib/images', () => ({
  importImageFile: async () => {
    throw new Error('not in node')
  }
}))

import { Editor, type AnyExtension } from '@tiptap/core'
import { closeHistory, redo, undo } from '@tiptap/pm/history'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type EditorState } from '@tiptap/pm/state'
import { dropPoint } from '@tiptap/pm/transform'
import type { Decoration, DecorationSet, EditorView } from '@tiptap/pm/view'
// The commands the editor's extensions add (setHeading, toggleBulletList …), for their types.
import type {} from '@tiptap/starter-kit'
import { sanitizeDoc } from '@shared/content'
import { clockTime, logImage, logParagraph, quickNoteLine } from '@shared/sessionLog'
import type { RichDoc, RichNode } from '@shared/types'

// The editor's own modules, after replacing their window-only parts above. Node tests have no DOM.
const { appendLogEntries, buildExtensions, insertDrawingNode, replaceDrawingNode } = await vi.importActual<{
  appendLogEntries: (editor: Editor, blocks: RichNode[]) => void
  buildExtensions: (options: { onSubmit: () => void; createdAt?: () => number | null }) => AnyExtension[]
  insertDrawingNode: (editor: Editor, attrs: Record<string, unknown> & { drawing: number }) => void
  replaceDrawingNode: (editor: Editor, previousAttachmentId: string, hint: number | undefined, attrs: Record<string, unknown> & { drawing: number }) => boolean
}>('../../src/renderer/src/components/editor/extensions')
const { KEEP_TIMES, pictureLabel } = await vi.importActual<{
  KEEP_TIMES: string
  pictureLabel: (decorations: readonly Decoration[]) => { time: string } | null
}>('../../src/renderer/src/components/editor/entryTimes')

const MINUTE = 60_000
/** 9:41:07 AM in Chicago on Thursday 17 December 2026. */
const T0 = Date.UTC(2026, 11, 17, 15, 41, 7)
const T1 = T0 + 5 * MINUTE
const PICTURE = 'pict-0000-1111-2222'
const OLD_PICTURE = 'olds-0000-1111-2222'
const REDRAWN = 'redr-0000-1111-2222'
const REDRAWN_TIMED = 'redt-0000-1111-2222'

const p = (text: string, writtenAt?: number): RichNode => ({
  type: 'paragraph',
  ...(writtenAt === undefined ? {} : { attrs: { writtenAt } }),
  ...(text ? { content: [{ type: 'text', text }] } : {})
})
const doc = (...content: RichNode[]): RichDoc => ({ type: 'doc', content })

const opened: Editor[] = []

/** The editor as the app builds it, with its plugins running. */
function open(content: RichDoc, createdAt: number | null = null): Editor {
  const made = new Editor({ extensions: buildExtensions({ onSubmit() {}, createdAt: () => createdAt }), content })
  made.view.updateState(made.state.reconfigure({ plugins: made.extensionManager.plugins }))
  opened.push(made)
  return made
}

/** The app's clock reads `ms` from now on. */
const clockAt = (ms: number): void => {
  vi.setSystemTime(ms)
}

/** Each timed block in order: its words (or the picture) and its time. */
function times(e: Editor): Array<[string, number | null]> {
  const out: Array<[string, number | null]> = []
  e.state.doc.descendants((node) => {
    if (!['paragraph', 'heading', 'codeBlock', 'noteImage'].includes(node.type.name)) return true
    out.push([node.type.name === 'noteImage' ? `[${String(node.attrs.attachmentId)}]` : node.textContent, (node.attrs.writtenAt as number | null) ?? null])
    return false
  })
  return out
}

const dispatch = (e: Editor, act: (state: EditorState) => ReturnType<EditorState['tr']['insertText']>): void => e.view.dispatch(act(e.state))
const caret = (e: Editor, pos: number): void => dispatch(e, (state) => state.tr.setSelection(TextSelection.create(state.doc, pos)))
/** Type `text` at the caret, as its own step in the undo history. */
const type = (e: Editor, text: string): void => dispatch(e, (state) => closeHistory(state.tr.insertText(text)))
/** The position just inside the start of the block holding `text`. */
function startOf(e: Editor, text: string): number {
  let found = -1
  e.state.doc.descendants((node, pos) => {
    if (found === -1 && node.isTextblock && node.textContent === text) found = pos + 1
    return found === -1
  })
  if (found === -1) throw new Error(`no block reads "${text}"`)
  return found
}

/** Select the words of the line that reads `text`, as a triple click does. */
function selectLine(e: Editor, text: string): void {
  const start = startOf(e, text)
  dispatch(e, (state) => state.tr.setSelection(TextSelection.create(state.doc, start, start + text.length)))
}

/** Where the picture of `id` is. */
function pictureAt(e: Editor, id: string): number {
  let found = -1
  e.state.doc.descendants((node, pos) => {
    if (found === -1 && node.attrs.attachmentId === id) found = pos
    return found === -1
  })
  if (found === -1) throw new Error(`no picture ${id}`)
  return found
}

/**
 * What the editor does with what it copies, cuts or starts to drag, and with what is pasted or
 * dropped into it: it hands the slice to each plugin that takes one, in turn.
 */
function handed(e: Editor, prop: 'transformCopied' | 'transformPasted', slice: Slice): Slice {
  for (const plugin of e.state.plugins) {
    const take = plugin.props[prop] as ((this: unknown, slice: Slice, view: EditorView, plain: boolean) => Slice) | undefined
    if (take) slice = take.call(plugin, slice, e.view, false)
  }
  return slice
}

/**
 * Copy the selection, as Ctrl+C does: what the clipboard holds. Read back in a note, it is the
 * same entries, each with the time its copy says it has (none for one without).
 */
const copyOut = (e: Editor): unknown => handed(e, 'transformCopied', e.state.selection.content()).toJSON()

/** Cut the selection, as Ctrl+X does. */
function cutOut(e: Editor): unknown {
  const copied = copyOut(e)
  dispatch(e, (state) => state.tr.deleteSelection().setMeta('uiEvent', 'cut'))
  return copied
}

/** Paste what the clipboard holds at the selection, as Ctrl+V does (ProseMirror's own paste). */
function pasteIn(e: Editor, clipboard: unknown): void {
  const landing = handed(e, 'transformPasted', Slice.fromJSON(e.state.schema, clipboard))
  const single = landing.openStart === 0 && landing.openEnd === 0 && landing.content.childCount === 1 ? landing.content.firstChild : null
  dispatch(e, (state) => (single ? state.tr.replaceSelectionWith(single, false) : state.tr.replaceSelection(landing)).setMeta('paste', true).setMeta('uiEvent', 'paste'))
}

/** Drag the selection and drop it at `at`, as the mouse moves it (ProseMirror's own drop: one change). */
function dragTo(e: Editor, at: number): void {
  const slice = handed(e, 'transformPasted', handed(e, 'transformCopied', e.state.selection.content()))
  dispatch(e, (state) => {
    const tr = state.tr
    const insertAt = dropPoint(state.doc, at, slice) ?? at
    tr.deleteSelection()
    const pos = tr.mapping.map(insertAt)
    const whole = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1
    if (whole) tr.replaceRangeWith(pos, pos, slice.content.firstChild!)
    else tr.replaceRange(pos, pos, slice)
    return tr.setMeta('uiEvent', 'drop')
  })
}

/** The editor as shown on a page, for the commands that ask: not destroyed, and taking the keyboard does nothing here. */
function onPage(e: Editor): void {
  const view = e.view
  Object.defineProperty(e, 'isDestroyed', { get: () => false, configurable: true })
  Object.defineProperty(e, 'view', { get: () => new Proxy(view, { get: (target, key) => (key === 'focus' ? () => undefined : Reflect.get(target, key)) }), configurable: true })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  clockAt(T0)
})
afterEach(() => {
  for (const made of opened.splice(0)) made.destroy()
  vi.useRealTimers()
})

describe('writing gives an entry the time it was written', () => {
  it('a new line gets the moment it first holds words; a line written before times were kept stays without one while it is written on', () => {
    const e = open(doc(p('written long ago'), p('')))
    caret(e, e.state.doc.content.size - 1)
    type(e, 'Swept the Asia low')
    expect(times(e)).toEqual([['written long ago', null], ['Swept the Asia low', T0]])
    clockAt(T1)
    caret(e, startOf(e, 'written long ago') + 7)
    type(e, ' very')
    expect(times(e)).toEqual([['written very long ago', null], ['Swept the Asia low', T0]])
    // More words on the new line later keep the moment it was started.
    caret(e, e.state.doc.content.size - 1)
    type(e, ', then displaced')
    expect(times(e)).toEqual([['written very long ago', null], ['Swept the Asia low, then displaced', T0]])
  })

  it('Enter at the end of a line starts a line with no time until it is written on', () => {
    const e = open(doc(p('first', T0)))
    caret(e, startOf(e, 'first') + 5)
    clockAt(T1)
    e.commands.splitBlock()
    expect(times(e)).toEqual([['first', T0], ['', null]])
    clockAt(T1 + 30_000)
    type(e, 'second')
    expect(times(e)).toEqual([['first', T0], ['second', T1 + 30_000]])
  })

  it('Enter at the start of a line: the empty line above it does not keep a copy of its time, and what is written there is new', () => {
    const e = open(doc(p('the old line', T0)))
    caret(e, startOf(e, 'the old line'))
    clockAt(T1)
    e.commands.splitBlock()
    expect(times(e)).toEqual([['', null], ['the old line', T0]])
    caret(e, 1)
    type(e, 'a line above')
    expect(times(e)).toEqual([['a line above', T1], ['the old line', T0]])
  })

  it('splitting a line keeps the time of its words in both halves, none for words written before times were kept', () => {
    const e = open(doc(p('first half second half', T0), p('legacy first legacy second')))
    clockAt(T1)
    caret(e, startOf(e, 'first half second half') + 'first half'.length)
    e.commands.splitBlock()
    caret(e, startOf(e, 'legacy first legacy second') + 'legacy first'.length)
    e.commands.splitBlock()
    caret(e, startOf(e, 'legacy first') + 'legacy'.length)
    expect(times(e)).toEqual([['first half', T0], [' second half', T0], ['legacy first', null], [' legacy second', null]])
    // Enter at the start of an old line leaves its words as they were too.
    e.commands.splitBlock()
    expect(times(e).slice(2)).toEqual([['legacy', null], [' first', null], [' legacy second', null]])
  })

  it('a line turned into a heading or a code block keeps its time, several at once and by "# " too', () => {
    const e = open(doc(p('one', T0), p('two', T1), p('legacy')))
    clockAt(T1 + 10 * MINUTE)
    // Two lines at once (TipTap drops their attributes when the selection spans blocks).
    dispatch(e, (state) => state.tr.setSelection(TextSelection.create(state.doc, 2, startOf(e, 'two') + 1)))
    e.commands.setHeading({ level: 2 })
    expect(times(e)).toEqual([['one', T0], ['two', T1], ['legacy', null]])
    caret(e, startOf(e, 'legacy') + 1)
    e.commands.toggleCodeBlock()
    // (A code block at the very end gets an empty line after it to write on.)
    expect(times(e)).toEqual([['one', T0], ['two', T1], ['legacy', null], ['', null]])
    expect(e.state.doc.child(2).type.name).toBe('codeBlock')
    // "# " typed at the start of a line, as the input rule changes it: the two characters go and the line becomes a heading.
    const f = open(doc(p('# Plan', T0), p('# Old plan'), p('')))
    for (const line of ['# Plan', '# Old plan']) {
      dispatch(f, (state) => {
        const start = startOf(f, line)
        return state.tr.delete(start, start + 2).setBlockType(start, start, state.schema.nodes.heading!, { level: 1 })
      })
    }
    expect([f.state.doc.child(0).type.name, f.state.doc.child(1).type.name]).toEqual(['heading', 'heading'])
    expect(times(f)).toEqual([['Plan', T0], ['Old plan', null], ['', null]])
  })

  it('list and checklist items keep their time on their own line: made into a list, split at the start, joined', () => {
    const e = open(doc(p('item one', T0), p('item two', T1), p('')))
    dispatch(e, (state) => state.tr.setSelection(TextSelection.create(state.doc, 2, startOf(e, 'item two') + 1)))
    e.commands.toggleBulletList()
    expect(times(e)).toEqual([['item one', T0], ['item two', T1], ['', null]])
    clockAt(T1 + MINUTE)
    caret(e, startOf(e, 'item two'))
    e.commands.splitListItem('listItem')
    expect(times(e)).toEqual([['item one', T0], ['', null], ['item two', T1], ['', null]])
    // Backspace at the start of a line joins it to the line above, which keeps its own time.
    caret(e, startOf(e, 'item two'))
    e.commands.joinBackward()
    expect(times(e).filter(([text]) => text)).toEqual([['item one', T0], ['item two', T1]])
    const lines = open(doc(p('upper', T0), p('lower', T1)))
    caret(lines, startOf(lines, 'lower'))
    lines.commands.joinBackward()
    expect(times(lines)).toEqual([['upperlower', T0]])
    const f = open(doc({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('done', T0)] }] }, p('')))
    caret(f, startOf(f, 'done') + 4)
    f.commands.splitListItem('taskItem')
    clockAt(T1 + 2 * MINUTE)
    type(f, 'next')
    expect(times(f)).toEqual([['done', T0], ['next', T1 + 2 * MINUTE], ['', null]])
  })

  it('an emptied line loses its time; undo brings back its words with their time and gives out none, redo empties it again', () => {
    const e = open(doc(p('')))
    caret(e, 1)
    type(e, 'a thought')
    expect(times(e)).toEqual([['a thought', T0]])
    clockAt(T1)
    dispatch(e, (state) => closeHistory(state.tr.delete(1, 1 + 'a thought'.length)))
    expect(times(e)).toEqual([['', null]])
    clockAt(T1 + MINUTE)
    undo(e.state, e.view.dispatch)
    expect(times(e)).toEqual([['a thought', T0]])
    redo(e.state, e.view.dispatch)
    expect(times(e)).toEqual([['', null]])
    undo(e.state, e.view.dispatch)
    undo(e.state, e.view.dispatch)
    expect(times(e)).toEqual([['', null]])
    redo(e.state, e.view.dispatch)
    expect(times(e)).toEqual([['a thought', T0]])
  })

  it('a rewrite of the whole note that keeps the times (Organize) keeps every one and gives the old lines none', () => {
    const e = open(doc(p('legacy line'), p('written line', T0)))
    const before = e.getJSON() as RichDoc
    const tidied = { ...before, content: before.content!.map((block) => ({ ...block, content: [{ type: 'text', text: `${block.content?.[0]?.text ?? ''}.` }] })) }
    clockAt(T1)
    dispatch(e, (state) => closeHistory(state.tr.replaceWith(0, state.doc.content.size, state.schema.nodeFromJSON(tidied).content)).setMeta(KEEP_TIMES, true))
    expect(times(e)).toEqual([['legacy line.', null], ['written line.', T0]])
    undo(e.state, e.view.dispatch)
    expect(times(e)).toEqual([['legacy line', null], ['written line', T0]])
  })

  it('text pasted from outside is written now; a line cut and pasted inside the app keeps its time; words pasted into a line join it', () => {
    const e = open(doc(p('here', T0), p('')))
    clockAt(T1)
    const paste = (nodes: RichNode[], openStart = 0, openEnd = 0): void =>
      dispatch(e, (state) => state.tr.replaceSelection(new Slice(Fragment.fromArray(nodes.map((node) => state.schema.nodeFromJSON(node))), openStart, openEnd)))
    caret(e, e.state.doc.content.size - 1)
    paste([p('from a website'), p('kept from earlier', T0 - 60 * MINUTE)])
    expect(times(e)).toEqual([['here', T0], ['from a website', T1], ['kept from earlier', T0 - 60 * MINUTE]])
    caret(e, startOf(e, 'here') + 4)
    paste([p(' and there')], 1, 1)
    expect(times(e)[0]).toEqual(['here and there', T0])
  })

  it('a line copied in the app and pasted onto an empty line keeps the time it was written', () => {
    const e = open(doc(p('kept line', T0), p('')))
    clockAt(T1)
    caret(e, e.state.doc.content.size - 1)
    // A copy of the words of one line: the slice is open on both sides, so they go into the empty
    // line. The editor hands it to the plugins first, then puts it in, as a paste does.
    const stamping = e.state.plugins.find((plugin) => (plugin as unknown as { key: string }).key.startsWith('entryTimesStamp'))!
    const paste = (node: RichNode): void => {
      const slice = new Slice(Fragment.from(e.state.schema.nodeFromJSON(node)), 1, 1)
      const landing = stamping.props.transformPasted!.call(stamping, slice, e.view, false)
      dispatch(e, (state) => state.tr.replaceSelection(landing).setMeta('uiEvent', 'paste'))
    }
    paste(p('moved here', T0 - 30 * MINUTE))
    expect(times(e)).toEqual([['kept line', T0], ['moved here', T0 - 30 * MINUTE]])
    e.commands.splitBlock()
    paste(p('from a website'))
    expect(times(e)[2]).toEqual(['from a website', T1])
  })
})

describe('words written onto a line well after it was written', () => {
  const LATER = T0 + 4 * 60 * MINUTE
  /** Each timed block: its words, when it was written, and when its words were last changed later. */
  function edits(e: Editor): Array<[string, number | null, number | null]> {
    const out: Array<[string, number | null, number | null]> = []
    e.state.doc.descendants((node) => {
      if (!node.isTextblock) return true
      out.push([node.textContent, (node.attrs.writtenAt as number | null) ?? null, (node.attrs.editedAt as number | null) ?? null])
      return false
    })
    return out
  }

  it('are marked with when they were written; words added while the line is still being written are not', () => {
    const e = open(doc(p('')))
    caret(e, 1)
    type(e, 'Swept the Asia low')
    clockAt(T0 + 3 * MINUTE)
    type(e, ', 4H FVG below')
    expect(edits(e)).toEqual([['Swept the Asia low, 4H FVG below', T0, null]])
    clockAt(LATER)
    type(e, ', then it dumped')
    expect(edits(e)).toEqual([['Swept the Asia low, 4H FVG below, then it dumped', T0, LATER]])
    // Kept with the note, and undone with the words.
    expect(sanitizeDoc(e.getJSON() as RichDoc).content![0]!.attrs).toEqual({ writtenAt: T0, editedAt: LATER })
    undo(e.state, e.view.dispatch)
    expect(edits(e)).toEqual([['Swept the Asia low, 4H FVG below', T0, null]])
    // Words taken out later change the line too; a line from before times were kept has no time to change.
    const f = open(doc(p('Range from the overnight high, 4H FVG below', T0), p('written long ago')))
    clockAt(LATER)
    dispatch(f, (state) => closeHistory(state.tr.delete(startOf(f, 'Range from the overnight high, 4H FVG below') + 29, startOf(f, 'Range from the overnight high, 4H FVG below') + 43)))
    caret(f, startOf(f, 'written long ago') + 7)
    type(f, ' very')
    expect(edits(f)).toEqual([['Range from the overnight high', T0, LATER], ['written very long ago', null, null]])
  })

  it('a line moved or made a heading is not changed, and keeps the mark it has; split in two later, the half split off keeps the mark and the half that lost words is marked then', () => {
    const e = open(doc(p('Changed line', T0), p('Plain line', T0 + MINUTE), p('')))
    clockAt(LATER)
    caret(e, startOf(e, 'Changed line') + 'Changed line'.length)
    type(e, ' later')
    clockAt(LATER + 60 * MINUTE)
    selectLine(e, 'Changed line later')
    dragTo(e, e.state.doc.content.size - 1)
    caret(e, startOf(e, 'Plain line') + 1)
    e.commands.setHeading({ level: 2 })
    expect(edits(e)).toEqual([['', null, null], ['Plain line', T0 + MINUTE, null], ['Changed line later', T0, LATER]])
    caret(e, startOf(e, 'Changed line later') + 'Changed'.length)
    e.commands.splitBlock()
    expect(edits(e).slice(2)).toEqual([['Changed', T0, LATER + 60 * MINUTE], [' line later', T0, LATER]])
  })
})

describe('writing moved in the app keeps its time, and writing from before times were kept keeps having none', () => {
  it('lines dragged elsewhere: onto an empty line, and several at once, one a whole line of its own', () => {
    const e = open(doc(p('Old plan line one'), p('Old plan line two'), p('Timed line', T0), p(''), p('')))
    clockAt(T1)
    selectLine(e, 'Old plan line two')
    dragTo(e, e.state.doc.content.size - 1)
    expect(times(e)).toEqual([['Old plan line one', null], ['', null], ['Timed line', T0], ['', null], ['Old plan line two', null]])
    // Three lines onto an empty line: the first goes into it, the second lands as a line of its
    // own, the last keeps the time it has.
    const f = open(doc(p('Old plan line one'), p('Old plan line two'), p('Timed line', T0), p('')))
    dispatch(f, (state) => state.tr.setSelection(TextSelection.create(state.doc, startOf(f, 'Old plan line one'), startOf(f, 'Timed line') + 'Timed line'.length)))
    dragTo(f, f.state.doc.content.size - 1)
    expect(times(f)).toEqual([['', null], ['Old plan line one', null], ['Old plan line two', null], ['Timed line', T0]])
  })

  it('a line cut or copied and pasted, in the same note or another: its time, or none for old writing; words from elsewhere are written now', () => {
    const e = open(doc(p('Old plan line one'), p('Old plan line two'), p('Timed line', T0), p('')))
    clockAt(T1)
    selectLine(e, 'Old plan line one')
    const cut = cutOut(e)
    caret(e, e.state.doc.content.size - 1)
    pasteIn(e, cut)
    expect(times(e)).toEqual([['', null], ['Old plan line two', null], ['Timed line', T0], ['Old plan line one', null]])
    selectLine(e, 'Old plan line two')
    const copy = copyOut(e)
    caret(e, 1)
    pasteIn(e, copy)
    expect(times(e)[0]).toEqual(['Old plan line two', null])
    // Into another note, a line at a time.
    const other = open(doc(p('')))
    for (const line of ['Old plan line two', 'Timed line']) {
      selectLine(e, line)
      pasteIn(other, copyOut(e))
      other.commands.splitBlock()
    }
    pasteIn(other, { content: [p('Old plan line, typed elsewhere')], openStart: 1, openEnd: 1 })
    expect(times(other)).toEqual([['Old plan line two', null], ['Timed line', T0], ['Old plan line, typed elsewhere', T1]])
  })

  it('a picture cut and pasted keeps its time, none for one from before; a drawing drawn on again keeps its time too', () => {
    const picture = (id: string, writtenAt?: number): RichNode => ({ type: 'noteImage', attrs: { attachmentId: id, width: 100, caption: '', drawing: 1.5, ...(writtenAt === undefined ? {} : { writtenAt }) } })
    const e = open(doc(picture(OLD_PICTURE), picture(PICTURE, T0), p('below', T0)))
    const pictures = (): Array<[string, number | null]> => times(e).filter(([what]) => what.startsWith('['))
    clockAt(T1)
    for (const id of [OLD_PICTURE, PICTURE]) {
      dispatch(e, (state) => state.tr.setSelection(NodeSelection.create(state.doc, pictureAt(e, id))))
      const cut = cutOut(e)
      caret(e, startOf(e, 'below') + 'below'.length)
      pasteIn(e, cut)
    }
    expect(times(e)[0]).toEqual(['below', T0])
    // (Each is pasted just after "below", so the last one pasted comes first.)
    expect(pictures()).toEqual([[`[${PICTURE}]`, T0], [`[${OLD_PICTURE}]`, null]])
    onPage(e)
    expect(replaceDrawingNode(e, OLD_PICTURE, pictureAt(e, OLD_PICTURE), { attachmentId: REDRAWN, naturalWidth: 640, naturalHeight: 360, drawing: 2 })).toBe(true)
    expect(replaceDrawingNode(e, PICTURE, pictureAt(e, PICTURE), { attachmentId: REDRAWN_TIMED, naturalWidth: 640, naturalHeight: 360, drawing: 2 })).toBe(true)
    expect(pictures()).toEqual([[`[${REDRAWN_TIMED}]`, T0], [`[${REDRAWN}]`, null]])
  })
})

describe('pictures and the session log', () => {
  it('a picture gets the time it was put in; a new caption or size keeps it; a picture the note held before keeps having none', () => {
    const e = open(doc(p('above', T0), { type: 'noteImage', attrs: { attachmentId: OLD_PICTURE, width: 100, caption: '' } }, p('')))
    clockAt(T1)
    caret(e, e.state.doc.content.size - 1)
    insertDrawingNode(e, { attachmentId: PICTURE, width: 50, naturalWidth: 640, naturalHeight: 360, drawing: 1.5 })
    // The old picture has no words: the empty line kept for them stays between the two (shared/pictureWords.ts).
    expect(times(e)).toEqual([['above', T0], [`[${OLD_PICTURE}]`, null], ['', null], [`[${PICTURE}]`, T1], ['', null]])
    clockAt(T1 + MINUTE)
    const pictureAt = (id: string): { pos: number; node: PMNode } => {
      let found: { pos: number; node: PMNode } | null = null
      e.state.doc.descendants((node, pos) => {
        if (node.attrs.attachmentId === id) found = { pos, node }
        return !found
      })
      return found!
    }
    for (const id of [PICTURE, OLD_PICTURE]) {
      const { pos, node } = pictureAt(id)
      dispatch(e, (state) => state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, caption: 'NQ 5 minute', width: 60 }))
    }
    expect(times(e)).toEqual([['above', T0], [`[${OLD_PICTURE}]`, null], ['', null], [`[${PICTURE}]`, T1], ['', null]])
    // Moved to the top (as dragging it does): still the picture it was.
    const { pos, node } = pictureAt(OLD_PICTURE)
    dispatch(e, (state) => state.tr.delete(pos, pos + node.nodeSize).insert(0, node))
    expect(times(e)[0]).toEqual([`[${OLD_PICTURE}]`, null])
  })

  it('a quick note and a snapshot keep the moment of their hotkey, whenever they reach the note', () => {
    const e = open(doc(p('plan', T0), p('')))
    Object.defineProperty(e, 'isDestroyed', { get: () => false, configurable: true })
    const pressed = T0 + 2 * MINUTE
    clockAt(T1)
    appendLogEntries(e, [logParagraph(quickNoteLine(pressed, 'London high taken'), pressed), logImage({ attachmentId: PICTURE, caption: '09:43:07', width: 1600, height: 900 }, pressed + 1000)])
    expect(times(e).slice(1)).toEqual([[quickNoteLine(pressed, 'London high taken'), pressed], [`[${PICTURE}]`, pressed + 1000], ['', null]])
  })

  it('what the editor writes is stored as it is, and a block without a time is stored as before times were kept', () => {
    const e = open(doc(p('legacy'), p('')))
    caret(e, e.state.doc.content.size - 1)
    type(e, 'new')
    expect(JSON.stringify(sanitizeDoc(e.getJSON()))).toBe(JSON.stringify(doc(p('legacy'), p('new', T0))))
  })
})

describe('the faint labels of the open note', () => {
  /** The labels drawn: for each, the words of the entry it belongs to and what it says. */
  function decorations(e: Editor): Decoration[] {
    const plugin = e.state.plugins.find((one) => (one as unknown as { key: string }).key.startsWith('entryTimeLabels'))!
    return [...(plugin.getState(e.state) as DecorationSet).find()].sort((a, b) => a.from - b.from)
  }
  function labels(e: Editor): Array<[string, string]> {
    return decorations(e).map((decoration) => {
      const node = e.state.doc.nodeAt(decoration.from)
      const block = node && !node.isText ? node : e.state.doc.resolve(decoration.from).parent
      const what = block.type.name === 'noteImage' ? `[${String(block.attrs.attachmentId)}]` : block.textContent
      const picture = pictureLabel([decoration])
      const spec = decoration.spec as { key?: string }
      return [what, picture ? picture.time : (spec.key ?? '')]
    })
  }
  const clock = (ms: number): string => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }).format(ms).replace(/\s/g, ' ')

  it('a letter typed moves the labels that are there; a new entry has them worked out again', () => {
    const e = open(doc(...Array.from({ length: 40 }, (_, k) => p(`line ${k}`, T0 + k * MINUTE))), T0)
    // What a label is made of stays the same thing as long as it is only moved.
    const made = (): unknown[] => decorations(e).map((decoration) => (decoration as unknown as { type: unknown }).type)
    const same = (before: unknown[]): number => made().filter((label) => before.includes(label)).length
    const before = made()
    expect(before).toHaveLength(40)
    clockAt(T0 + 21 * MINUTE)
    caret(e, startOf(e, 'line 20') + 7)
    for (const letter of ' swept') type(e, letter)
    expect(labels(e)[20]![0]).toBe('line 20 swept')
    expect(same(before)).toBe(40)
    caret(e, e.state.doc.content.size - 1)
    e.commands.splitBlock()
    type(e, 'and back')
    expect(labels(e)).toHaveLength(41)
    expect(same(before)).toBe(0)
  })

  it('a line keeps its label when he goes on with it an hour later, and when it becomes another heading', () => {
    const e = open(doc(p('swept the low', T0), p('back above', T1)), T0)
    const [first, second] = labels(e)
    clockAt(T0 + 60 * MINUTE)
    caret(e, startOf(e, 'swept the low') + 13)
    for (const letter of ' twice') type(e, letter)
    expect(labels(e)).toEqual([['swept the low twice', first![1]], second])
    for (const level of [1, 2, 3] as const) {
      e.commands.setHeading({ level })
      expect(labels(e), `heading ${level}`).toEqual([['swept the low twice', first![1]], second])
    }
  })

  it('a picture keeps its label when it gets a caption or another width', () => {
    const e = open(doc(p('swept the low', T0), { type: 'noteImage', attrs: { attachmentId: PICTURE, width: 100, caption: '', writtenAt: T1 } }, p('')), T0)
    const before = labels(e)
    expect(before.map(([what]) => what)).toEqual(['swept the low', `[${PICTURE}]`])
    for (const change of [{ caption: 'the' }, { caption: 'the sweep' }, { width: 60 }]) {
      const at = pictureAt(e, PICTURE)
      dispatch(e, (state) => state.tr.setNodeMarkup(at, undefined, { ...state.doc.nodeAt(at)!.attrs, ...change }))
      expect(labels(e), JSON.stringify(change)).toEqual(before)
    }
  })

  it('one label per minute, none on a line or a picture that shows its own clock, none on an entry with no time', () => {
    const quick = T0 + 3 * MINUTE
    const e = open(
      doc(
        p('first', T0),
        p('same minute', T0 + 20_000),
        p('written before times'),
        { type: 'bulletList', content: [{ type: 'listItem', content: [p('an item', T0 + 2 * MINUTE)] }] },
        p(quickNoteLine(quick, 'quick note'), quick),
        p('same minute as the quick note', quick + 15_000),
        // A clock typed into the words that is not when they were written: it still gets its label.
        p(`${clockTime(T0 - 60 * MINUTE)} - plan for the open`, T0 + 4 * MINUTE),
        { type: 'noteImage', attrs: { attachmentId: PICTURE, width: 100, caption: '', writtenAt: T1 } },
        { type: 'noteImage', attrs: { attachmentId: OLD_PICTURE, width: 100, caption: `${clockTime(T1 + 6 * MINUTE)} · ES1! 6,123.25`, writtenAt: T1 + 6 * MINUTE } },
        p('')
      ),
      T0
    )
    const shown = labels(e)
    expect(shown.map(([what]) => what)).toEqual(['first', 'an item', `${clockTime(T0 - 60 * MINUTE)} - plan for the open`, `[${PICTURE}]`])
    expect(shown[0]![1]).toContain(clock(T0))
    expect(shown[1]![1]).toContain(clock(T0 + 2 * MINUTE))
    expect(shown[2]![1]).toContain(clock(T0 + 4 * MINUTE))
    expect(shown[3]![1]).toBe(clock(T1))
    // A new line in the same minute as the last label gets none; one in a later minute gets its own.
    caret(e, e.state.doc.content.size - 1)
    clockAt(T1 + 6 * MINUTE + 30_000)
    type(e, 'after the snapshot')
    expect(labels(e)).toHaveLength(4)
    e.commands.splitBlock()
    clockAt(T1 + 9 * MINUTE)
    type(e, 'later still')
    expect(labels(e).map(([what]) => what).slice(4)).toEqual(['later still'])
  })
})
