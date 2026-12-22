/**
 * Editor configuration. Built entirely from Tiptap's free, open-source extensions plus one
 * small custom node for managed images.
 */
import { Extension, getSchema, mergeAttributes, Node, type Editor } from '@tiptap/core'
import { Highlight } from '@tiptap/extension-highlight'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style'
import { Placeholder } from '@tiptap/extensions'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode, Schema, Slice } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { IMAGE_NODE, isValidId, safeLinkHref, WRITTEN_AT } from '@shared/content'
import type { RichDoc, RichNode } from '@shared/types'
import { drawingScaleAttr } from '@shared/drawing'
import { pictureForNote } from '../../lib/images'
import type { CaretHint } from '../../state/store'
import { EntryTimes, KEEP_TIMES, pictureLabel } from './entryTimes'
import { ImageNodeView } from './ImageNodeView'
import { Kit, TypedLists } from './typedLists'

const numberAttr = (name: string, fallback: number | null) => ({
  default: fallback,
  parseHTML: (element: HTMLElement) => {
    const value = Number(element.getAttribute(name))
    return Number.isFinite(value) && value > 0 ? value : fallback
  },
  renderHTML: (attrs: Record<string, unknown>) => {
    const key = name === 'data-width' ? 'width' : name === 'data-natural-width' ? 'naturalWidth' : 'naturalHeight'
    return attrs[key] == null ? {} : { [name]: String(attrs[key]) }
  }
})

/** An image stored in the managed attachments folder, referenced by ID (never by path or data URL). */
export const NoteImage = Node.create({
  name: IMAGE_NODE,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      attachmentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-attachment-id'),
        renderHTML: (attrs) => ({ 'data-attachment-id': attrs.attachmentId as string })
      },
      width: numberAttr('data-width', 100),
      caption: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-caption') ?? '',
        renderHTML: (attrs) => (attrs.caption ? { 'data-caption': attrs.caption as string } : {})
      },
      naturalWidth: numberAttr('data-natural-width', null),
      naturalHeight: numberAttr('data-natural-height', null),
      /**
       * Set on a picture made in the drawing space, which can reopen it for editing: the pixel
       * density it was saved at (pixels per CSS pixel), so it reopens at the size it was drawn.
       */
      drawing: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute('data-drawing')
          if (value === null) return null
          return drawingScaleAttr(value === '' ? true : Number(value))
        },
        renderHTML: (attrs) => {
          const value = drawingScaleAttr(attrs.drawing)
          return value === null ? {} : { 'data-drawing': value === true ? '' : String(value) }
        }
      }
    }
  },

  parseHTML() {
    return [
      {
        tag: 'figure[data-note-image]',
        getAttrs: (element) => (isValidId((element as HTMLElement).getAttribute('data-attachment-id')) ? {} : false)
      }
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes({ 'data-note-image': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageNodeView, {
      // A picture's faint time comes with the decorations around it: a new one draws it again.
      update: ({ oldNode, newNode, oldDecorations, newDecorations, updateProps }) => {
        const [before, after] = [pictureLabel(oldDecorations), pictureLabel(newDecorations)]
        if (newNode !== oldNode || JSON.stringify(before) !== JSON.stringify(after)) updateProps()
        return true
      }
    })
  }
})

/** The caret on a text line of its own after a selected picture: the empty line under it, else a new one. Null when no picture is selected. */
function caretAfterPicture(state: EditorState): Transaction | null {
  const { selection } = state
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== IMAGE_NODE) return null
  const tr = state.tr
  const after = selection.to
  const next = tr.doc.resolve(after).nodeAfter
  if (!next || !next.isTextblock || next.content.size > 0) tr.insert(after, state.schema.nodes.paragraph!.create())
  return tr.setSelection(TextSelection.create(tr.doc, after + 1))
}

/**
 * Typing, pasting text or an input method never takes the place of a selected picture: the words go
 * on the line under it. Only Backspace, Delete and Cut remove one, and a Backspace held down stops at it.
 */
const KeepPictures = Extension.create({
  name: 'keepPictures',
  priority: 1100,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('keepPictures'),
        props: {
          handleTextInput: (view, _from, _to, text) => {
            const tr = caretAfterPicture(view.state)
            if (!tr) return false
            view.dispatch(tr.insertText(text).scrollIntoView())
            return true
          },
          handlePaste: (view) => {
            const tr = caretAfterPicture(view.state)
            if (tr) view.dispatch(tr)
            return false
          },
          handleKeyDown: (view, event) => {
            if (event.key !== 'Backspace' || !event.repeat) return false
            const { selection } = view.state
            if (selection instanceof NodeSelection && selection.node.type.name === IMAGE_NODE) return true
            return selection.empty && selection.$from.parentOffset === 0 && view.state.doc.resolve(selection.$from.before()).nodeBefore?.type.name === IMAGE_NODE
          },
          handleDOMEvents: {
            compositionstart: (view) => {
              const tr = caretAfterPicture(view.state)
              if (tr) view.dispatch(tr)
              return false
            }
          }
        }
      })
    ]
  }
})

/** The words of a copied slice for other apps: one line for each line of the note. */
function copiedText(slice: Slice): string {
  const lines: string[] = []
  slice.content.descendants((node) => {
    if (!node.isTextblock) return true
    lines.push(node.textBetween(0, node.content.size, undefined, (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '')))
    return false
  })
  // The empty line the editor keeps under a list or a picture at the end is not his.
  return lines.join('\n').replace(/\n+$/, '')
}

/** Copied out of the app, lines come one under the other, not with an empty line between them. */
const CopyLines = Extension.create({
  name: 'copyLines',
  priority: 1100,
  addProseMirrorPlugins() {
    return [new Plugin({ key: new PluginKey('copyLines'), props: { clipboardTextSerializer: copiedText } })]
  }
})

let editorSchema: Schema | null = null

/**
 * The stored note as the editor can open it. One it cannot (a block of a kind or in a place it
 * does not know) would open as an empty page, and the first key would be saved over his words:
 * then the words are shown as plain paragraphs, with the pictures under them. Nothing is stored
 * until he changes something.
 */
export function openable(note: { content: RichDoc; plainText: string }): RichDoc {
  try {
    editorSchema ??= getSchema(buildExtensions({ onSubmit: () => undefined }))
    editorSchema.nodeFromJSON(note.content).check()
    return note.content
  } catch {
    const pictures: RichNode[] = []
    const collect = (nodes: RichNode[] | undefined): void => {
      for (const node of nodes ?? []) {
        if (node.type === IMAGE_NODE) pictures.push(node)
        else collect(node.content)
      }
    }
    collect(note.content.content)
    const lines = note.plainText.split('\n').map((text): RichNode => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' }))
    return { type: 'doc', content: [...lines, ...pictures] }
  }
}

function linkCandidate(url: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`
}

/**
 * What is made a link without him asking: an address that starts as one. Everything else that
 * could be one is his own words with no space after a full stop ("scared.no", "at.im").
 */
const LINK_START = /^(?:https?:\/\/|www\.)/i

/** `createdAt` is when the open note was created (null for a draft not written yet), for its entries' times. */
export function buildExtensions(options: { onSubmit: () => void; createdAt?: () => number | null }) {
  return [
    Kit.configure({
      heading: { levels: [1, 2, 3] },
      dropcursor: { color: 'var(--accent)', width: 2 },
      link: {
        // A plain click places the caret; Ctrl+click (handled by the editor) opens the link.
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        shouldAutoLink: (url) => LINK_START.test(url),
        defaultProtocol: 'https',
        protocols: ['http', 'https', 'mailto'],
        isAllowedUri: (url) => safeLinkHref(linkCandidate(url)) !== null,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null }
      }
    }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    Highlight.configure({ multicolor: true }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder: 'Write…' }),
    NoteImage,
    KeepPictures,
    CopyLines,
    TypedLists,
    EntryTimes.configure({ createdAt: options.createdAt ?? (() => null) }),
    Extension.create({
      name: 'tabStays',
      // After the lists' own: Tab moves an item in, and in any other line it does nothing, so a
      // Tab he did not mean never takes the keyboard out of his words. Shift+Tab still leaves them.
      priority: 1,
      addKeyboardShortcuts() {
        return { Tab: ({ editor }) => editor.state.selection instanceof TextSelection }
      }
    }),
    Extension.create({
      name: 'logNoteShortcut',
      priority: 1000,
      addKeyboardShortcuts() {
        return {
          'Mod-Enter': () => {
            options.onSubmit()
            return true
          }
        }
      }
    })
  ]
}

/**
 * Insert one image block at `position` (or at the selection) and leave the caret in the
 * paragraph after it, so typing or adding another image continues below instead of
 * replacing the image that was just added.
 */
function insertImageNode(editor: Editor, attrs: Record<string, unknown>, position?: number, ownUndoStep = false, keepCaret = false): void {
  editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const type = state.schema.nodes[IMAGE_NODE]
      const paragraph = state.schema.nodes.paragraph
      if (!type || !paragraph) return false
      // Not merged into the typing just before it: one Ctrl+Z takes away exactly this image.
      if (ownUndoStep) closeHistory(tr)
      // Copied out of a note: it keeps its time, and one from before times were kept keeps having none.
      if (WRITTEN_AT in attrs) tr.setMeta(KEEP_TIMES, true)
      const selection = tr.selection
      // A selected block (for example another image) is kept; the new image goes after it.
      const reference = position ?? (selection instanceof NodeSelection ? selection.to : selection.from)
      const at = Math.max(0, Math.min(reference, tr.doc.content.size))
      // Places the block before/after the current paragraph when the caret is at its edge,
      // and splits the paragraph when the caret is in the middle of it.
      tr.replaceRangeWith(at, at, type.create(attrs))
      let inserted = -1
      tr.doc.descendants((node, pos) => {
        if (node.type === type && node.attrs.attachmentId === attrs.attachmentId) inserted = pos
        return inserted === -1
      })
      if (inserted === -1) return true
      const after = inserted + 1
      tr.setMeta(PICTURE_PLACED, { at: reference, after } satisfies Placed)
      const next = tr.doc.resolve(after).nodeAfter
      if (!next || !next.isTextblock) tr.insert(after, paragraph.create())
      // He typed on while the picture was read in: his caret stays with his words.
      if (!keepCaret) tr.setSelection(TextSelection.create(tr.doc, after + 1))
      tr.scrollIntoView()
      return true
    })
    .run()
}

/** Start a new undo step with whatever is typed next, so it is not merged into the change just made. */
function endUndoStep(editor: Editor): void {
  if (!editor.isDestroyed) editor.view.dispatch(closeHistory(editor.state.tr))
}

/**
 * Put a finished drawing into the note at the caret, exactly where and how a pasted
 * screenshot goes, as a single undo step of its own.
 */
export function insertDrawingNode(editor: Editor, attrs: Record<string, unknown> & { drawing: number }): void {
  insertImageNode(editor, { caption: '', ...attrs }, undefined, true)
  endUndoStep(editor)
}

/** A copy of a picture with his ink on it, under the picture it was drawn on (at the caret when that one is gone), as an undo step of its own. */
export function insertMarkedNode(editor: Editor, attachmentId: string, hint: number | undefined, attrs: Record<string, unknown>): void {
  const original = findImage(editor, attachmentId, hint)
  insertImageNode(editor, { caption: '', width: original?.node.attrs.width ?? 100, ...attrs }, original ? original.pos + original.node.nodeSize : undefined, true)
  endUndoStep(editor)
}

/** Position of the image block showing `attachmentId`: `hint` when it still is that block, else the first one found. */
function findImage(editor: Editor, attachmentId: string, hint: number | undefined): { pos: number; node: PMNode } | null {
  const { doc, schema } = editor.state
  const type = schema.nodes[IMAGE_NODE]
  if (typeof hint === 'number' && hint >= 0 && hint < doc.content.size) {
    const node = doc.nodeAt(hint)
    if (node && node.type === type && node.attrs.attachmentId === attachmentId) return { pos: hint, node }
  }
  let found: { pos: number; node: PMNode } | null = null
  doc.descendants((node, pos) => {
    if (found) return false
    if (node.type === type && node.attrs.attachmentId === attachmentId) found = { pos, node }
    return !found
  })
  return found
}

/**
 * Swap the picture of an edited drawing in place: same spot, same width, same caption, the same
 * written time (none for one from before times were kept), one undo step. Returns false when
 * that image is no longer in the note.
 */
export function replaceDrawingNode(editor: Editor, previousAttachmentId: string, hint: number | undefined, attrs: Record<string, unknown> & { drawing: number }): boolean {
  if (editor.isDestroyed) return false
  const target = findImage(editor, previousAttachmentId, hint)
  if (!target) return false
  const tr = editor.state.tr.setNodeMarkup(target.pos, undefined, { ...target.node.attrs, ...attrs }).setMeta(KEEP_TIMES, true)
  tr.setSelection(NodeSelection.create(tr.doc, target.pos)).scrollIntoView()
  editor.view.dispatch(closeHistory(tr))
  endUndoStep(editor)
  editor.view.focus()
  return true
}

/** An edited drawing that was cleared and finished empty leaves the note (Ctrl+Z brings it back). */
export function removeDrawingNode(editor: Editor, attachmentId: string, hint: number | undefined): boolean {
  if (editor.isDestroyed) return false
  const target = findImage(editor, attachmentId, hint)
  if (!target) return false
  const tr = editor.state.tr.delete(target.pos, target.pos + target.node.nodeSize).scrollIntoView()
  editor.view.dispatch(closeHistory(tr))
  endUndoStep(editor)
  editor.view.focus()
  return true
}

/**
 * Add session log entries to the open note: after the last block that holds anything (empty
 * lines left at the end stay below them), as one undo step, without moving the caret or
 * scrolling. A picture at the very end gets an empty line after it, as a pasted one does.
 */
export function appendLogEntries(editor: Editor, blocks: RichNode[]): void {
  if (editor.isDestroyed || blocks.length === 0) return
  const { doc, schema } = editor.state
  let index = doc.childCount
  while (index > 0) {
    const child = doc.child(index - 1)
    const empty = child.type.name === 'paragraph' && child.textContent.trim() === '' && child.content.content.every((inline) => inline.isText)
    if (!empty) break
    index--
  }
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  const nodes = blocks.map((block) => schema.nodeFromJSON(block))
  const last = nodes[nodes.length - 1]
  const paragraph = schema.nodes.paragraph
  if (last && !last.isTextblock && index === doc.childCount && paragraph) nodes.push(paragraph.create())
  const tr = editor.state.tr.insert(pos, nodes)
  tr.setMeta('addToHistory', true)
  editor.view.dispatch(closeHistory(tr))
  endUndoStep(editor)
}

/** Take the picture showing `attachmentId` out of the note, as an undo step of its own. */
export function removeImageNode(editor: Editor, attachmentId: string): void {
  const found = editor.isDestroyed ? null : findImage(editor, attachmentId, undefined)
  if (!found) return
  editor.view.dispatch(closeHistory(editor.state.tr.delete(found.pos, found.pos + found.node.nodeSize)))
  endUndoStep(editor)
}

/**
 * Bring the editor's selection in line with the caret the page shows. The browser moves the
 * caret for arrow keys itself and the editor reads it on the next selection event; called just
 * before the keyboard moves elsewhere, so the caret can be put back exactly where it was.
 */
export function syncSelectionFromPage(editor: Editor): void {
  if (editor.isDestroyed) return
  const { view } = editor
  const selection = view.dom.ownerDocument.getSelection()
  const { anchorNode, focusNode } = selection ?? {}
  if (!selection || !anchorNode || !focusNode || !view.dom.contains(anchorNode) || !view.dom.contains(focusNode)) return
  // A selected picture or a caret between blocks is the editor's own; only text carets are read.
  if (!(view.state.selection instanceof TextSelection)) return
  try {
    const anchor = view.posAtDOM(anchorNode, selection.anchorOffset)
    const head = view.posAtDOM(focusNode, selection.focusOffset)
    const current = view.state.selection
    if (current.anchor === anchor && current.head === head) return
    const next = TextSelection.between(view.state.doc.resolve(anchor), view.state.doc.resolve(head))
    view.dispatch(view.state.tr.setSelection(next).setMeta('addToHistory', false))
  } catch {
    // The page's caret is somewhere the editor does not map; keep the editor's own.
  }
}

/** Marks the step that put a picture in the note. */
const PICTURE_PLACED = 'picturePlaced'
/** Where a picture was asked for, before it went in, and the place right after it. */
interface Placed {
  at: number
  after: number
}

/** Pictures go in one at a time, in the order they were given. */
let importing: Promise<unknown> = Promise.resolve()

/** Import image files and insert them as image blocks, one after another, where the caret was (or at `position`) when they were given. */
export function insertImageFiles(editor: Editor, files: File[], position?: number): Promise<string[]> {
  const { selection } = editor.state
  let at = position ?? (selection instanceof NodeSelection ? selection.to : selection.from)
  // Words typed meanwhile at that spot come after the picture.
  let typedOn = false
  const follow = ({ transaction }: { transaction: Transaction }): void => {
    if (!transaction.docChanged) return
    // Another picture pasted before this one stays before it; words typed on stay after it.
    const placed = transaction.getMeta(PICTURE_PLACED) as Placed | undefined
    at = placed?.at === at ? placed.after : transaction.mapping.map(at, placed ? 1 : -1)
    if (!placed) typedOn = true
  }
  editor.on('transaction', follow)
  const run = importing.then(async () => {
    const errors: string[] = []
    try {
      for (const file of files) {
        try {
          const attrs = await pictureForNote(file)
          if (editor.isDestroyed) {
            errors.push('A picture was not added: its note was closed before it was ready.')
            break
          }
          editor.off('transaction', follow)
          insertImageNode(editor, attrs, at, true, typedOn)
          const placed = findImage(editor, attrs.attachmentId, undefined)
          if (placed) at = placed.pos + placed.node.nodeSize
          editor.on('transaction', follow)
        } catch (error) {
          errors.push(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') : String(error))
        }
      }
    } finally {
      editor.off('transaction', follow)
    }
    if (!editor.isDestroyed) {
      endUndoStep(editor)
      // The picture has no height until it is drawn: bring the caret back into view after that.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.scrollIntoView().setMeta('addToHistory', false))
      }))
    }
    return errors
  })
  importing = run.catch(() => undefined)
  return run
}

/** The other way round: a place in the note as a block and a character, to open the note there again. */
export function hintAt(doc: PMNode, pos: number): CaretHint | null {
  if (doc.childCount === 0) return null
  const blockIndex = Math.min(doc.resolve(pos).index(0), doc.childCount - 1)
  let blockStart = 0
  for (let i = 0; i < blockIndex; i++) blockStart += doc.child(i).nodeSize
  let textOffset = 0
  doc.child(blockIndex).descendants((node, at) => {
    if (node.isText) textOffset += Math.max(0, Math.min(node.nodeSize, pos - (blockStart + 1 + at)))
    return true
  })
  return { blockIndex, textOffset }
}

/**
 * Translate "the user clicked block N at character K" (measured on the board's read-only
 * rendering) into a document position, so the editor opens with the caret where they clicked.
 */
export function positionFromHint(doc: PMNode, hint: CaretHint | null): number | null {
  if (!hint || hint.blockIndex < 0 || hint.blockIndex >= doc.childCount) return null
  let blockStart = 0
  for (let i = 0; i < hint.blockIndex; i++) blockStart += doc.child(i).nodeSize
  const block = doc.child(hint.blockIndex)
  if (block.isAtom) return blockStart
  let remaining = hint.textOffset
  let found: number | null = null
  let lastTextEnd: number | null = null
  block.descendants((node, pos) => {
    if (found !== null) return false
    if (node.isText) {
      const length = node.text?.length ?? 0
      const start = blockStart + 1 + pos
      if (remaining <= length) {
        found = start + remaining
        return false
      }
      remaining -= length
      lastTextEnd = start + length
    }
    return true
  })
  return found ?? lastTextEnd ?? blockStart + 1
}
