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
import { EDITED_AT, IMAGE_NODE, isValidId, safeLinkHref, WRITTEN_AT } from '@shared/content'
import { keptUnder } from '@shared/pictureWords'
import type { RichDoc, RichNode } from '@shared/types'
import { drawingScaleAttr } from '@shared/drawing'
import { pictureForNote } from '../../lib/images'
import { appNow, type CaretHint } from '../../state/store'
import { EntryTimes, KEEP_TIMES, pictureLabel } from './entryTimes'
import { freeLine } from './freeLine'
import { ImageNodeView } from './ImageNodeView'
import { pictureDrag } from './pictureDrag'
import { pictureSheets } from './pictureSheets'
import { afterItsWords, isPicture, kindIn, kindsIn, ON_TOP, picturesApart, TYPED_FOR_IT } from './pictureWords'
import { syncSelectionFromPage } from './selection'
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
export function caretAfterPicture(state: EditorState): Transaction | null {
  const { selection } = state
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== IMAGE_NODE) return null
  const tr = state.tr
  const after = selection.to
  const next = tr.doc.resolve(after).nodeAfter
  if (!next || !next.isTextblock || next.content.size > 0) tr.insert(after, state.schema.nodes.paragraph!.create())
  return tr.setSelection(TextSelection.create(tr.doc, after + 1))
}

/** The words the caret stands right before, a line of the note itself; -1 when it stands anywhere else. */
function beforeWords({ doc, selection }: EditorState): number {
  const { $from, empty } = selection
  if (!empty || $from.depth !== 1 || $from.parentOffset !== 0 || $from.parent.type.name !== 'paragraph') return -1
  return kindIn(doc.child($from.index(0))) === 'words' ? $from.index(0) : -1
}

/** Enter at the start of the first line under a picture takes it off the sheet, as it does with any other line of it: one empty line there is only the one kept for the picture's words, so two go in. */
function offItsSheet(state: EditorState): Transaction | null {
  const { doc, schema, selection, tr } = state
  const index = beforeWords(state)
  if (index < 1 || !isPicture(doc.child(index - 1))) return null
  return tr.insert(selection.$from.before(), [schema.nodes.paragraph!.create(), schema.nodes.paragraph!.create()])
}

/** Backspace is the way back: a line two empty lines under a bare picture goes right under it, and no gap stays on the sheet. */
function ontoTheSheet(state: EditorState): Transaction | null {
  const { doc, selection, tr } = state
  const index = beforeWords(state)
  if (index < 3 || !isPicture(doc.child(index - 3)) || !isEmptyLine(doc.child(index - 2)) || !isEmptyLine(doc.child(index - 1))) return null
  return tr.delete(selection.$from.before() - 2 * EMPTY_LINE, selection.$from.before())
}

/**
 * Typing, pasting text, Enter (or Shift+Enter) and an input method never take the place of a selected
 * picture: the words go on the line under it. Only Backspace, Delete and Cut remove one. Pressed against a
 * picture from the line beside it, Backspace and Delete outline it first and the next press removes
 * it; held down, they stop at it.
 */
const KeepPictures = Extension.create({
  name: 'keepPictures',
  priority: 1100,
  addProseMirrorPlugins() {
    const { editor } = this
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
            if (event.isComposing) return false
            // A key pressed right after a click acts where he clicked, not on the picture that was outlined till then.
            syncSelectionFromPage(editor)
            if (event.key === 'Enter' && !event.ctrlKey && !event.altKey && !event.metaKey) {
              const tr = caretAfterPicture(view.state) ?? (event.shiftKey ? null : offItsSheet(view.state))
              if (tr) view.dispatch(tr.scrollIntoView())
              return tr !== null
            }
            const back = event.key === 'Backspace'
            // Shift+Delete cuts.
            if (!back && (event.key !== 'Delete' || event.shiftKey)) return false
            const { selection, doc, tr } = view.state
            if (selection instanceof NodeSelection) return event.repeat && isPicture(selection.node)
            const { $from, empty } = selection
            if (!empty || !$from.parent.isTextblock || $from.parentOffset !== (back ? 0 : $from.parent.content.size)) return false
            const onto = back && !event.repeat ? ontoTheSheet(view.state) : null
            if (onto) {
              view.dispatch(onto.scrollIntoView())
              return true
            }
            const edge = doc.resolve(back ? $from.before() : $from.after())
            const picture = back ? edge.nodeBefore : edge.nodeAfter
            if (!isPicture(picture)) return false
            if (event.repeat) return true
            // An empty line goes, and the picture is outlined: the editor does that itself.
            if ($from.parent.content.size === 0) return false
            view.dispatch(tr.setSelection(NodeSelection.create(doc, back ? edge.pos - picture.nodeSize : edge.pos)).scrollIntoView())
            return true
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

/** A picture and the words under it are one thing: on one sheet, dragged together, and no line passes to another picture by itself. A click outside a sheet writes outside it. */
const PictureWords = Extension.create({
  name: 'pictureWords',
  addProseMirrorPlugins: () => [pictureSheets(), pictureDrag(), picturesApart(), freeLine()]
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
    PictureWords,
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

/** A picture with no words yet keeps the empty line under it when the next one comes this much later: they are not one set. */
const LATER_MS = 20 * 60_000

/** Where a picture goes, and how it came. */
interface Placing {
  /** Where; at the caret when left out, and with a picture outlined under that one's words. */
  position?: number
  ownUndoStep?: boolean
  /** From where to where he typed on while the picture was read in: words for it, and his caret stays with them. */
  typed?: { from: number; to: number } | null
  /** A copy of the picture right above: it stands with that one and its words. */
  copy?: boolean
  /** Put there with the mouse. */
  dropped?: boolean
  /** He types in a box beside the note by now: the keyboard stays there. */
  quiet?: boolean
  /** He writes somewhere else in the note by now: his caret stays there. */
  away?: boolean
}

const EMPTY_LINE = 2
const isEmptyLine = (node: PMNode | null | undefined): boolean => node?.type.name === 'paragraph' && node.content.size === 0
const isLongAgo = (picture: PMNode): boolean => typeof picture.attrs[WRITTEN_AT] !== 'number' || appNow() - picture.attrs[WRITTEN_AT] > LATER_MS

/** Put the picture in at `at` and say where it stands: in place of an empty line, else beside the line or between its two halves. Null when it fits nowhere. */
function placePicture(tr: Transaction, at: number, picture: PMNode, { typed = null, copy = false }: Placing): number | null {
  const $at = tr.doc.resolve(at)
  const between = $at.depth === 0
  // The empty line it takes the place of: the one the caret is on, or the one kept under the picture above.
  const line = $at.depth === 1 && isEmptyLine($at.parent) ? $at.before() : between && isPicture($at.nodeBefore) && isEmptyLine($at.nodeAfter) ? at : null
  // Right under a picture that has no words of its own, from well before: an empty line stays between the two.
  const top = line ?? (between ? at : typed && $at.depth === 1 && $at.parentOffset === 0 ? $at.before() : null)
  if (top !== null && !copy) {
    const { nodeBefore: above, nodeAfter: below } = tr.doc.resolve(top)
    if (isPicture(above) && (line !== null || typed || !below || isPicture(below)) && isLongAgo(above)) {
      if (line === null) tr.insert(top, tr.doc.type.schema.nodes.paragraph!.create())
      tr.insert(top + EMPTY_LINE, picture)
      return top + EMPTY_LINE
    }
  }
  if (line !== null) {
    tr.replaceWith(line, line + EMPTY_LINE, picture)
    return line
  }
  // Between two words: the blank at the cut goes, or the second half would stand a little to the right of every other line.
  if (!between && $at.parentOffset > 0 && !$at.parent.type.spec.code) {
    const [blank] = /^\s*/.exec($at.parent.textBetween($at.parentOffset, $at.parent.content.size, undefined, '\ufffc'))!
    if (blank) tr.delete(at, at + blank.length)
  }
  const steps = tr.steps.length
  tr.replaceRangeWith(at, at, picture)
  // Found where the step put it, not by its attachment: the same picture may stand further up as well.
  let placed: number | null = null
  const look = (node: PMNode, pos: number): void => void (node.eq(picture) && (placed = pos))
  for (const map of tr.mapping.maps.slice(steps)) map.forEach((_from, _to, from, to) => tr.doc.nodesBetween(from, to, look))
  return placed
}

/**
 * Insert one image block and leave the caret on an empty line of its own under it, so what he types
 * next, or another picture, goes there and never runs into older words. Returns the place right
 * after the picture, or null when it could not go in.
 */
function insertImageNode(editor: Editor, attrs: Record<string, unknown>, placing: Placing = {}): number | null {
  let after: number | null = null
  const chain = editor.chain()
  ;(placing.quiet || placing.away ? chain : chain.focus())
    .command(({ tr, state }) => {
      const type = state.schema.nodes[IMAGE_NODE]
      const paragraph = state.schema.nodes.paragraph
      if (!type || !paragraph) return false
      const { position, ownUndoStep, typed, copy, dropped, away } = placing
      // Not merged into the typing just before it: one Ctrl+Z takes away exactly this image.
      if (ownUndoStep) closeHistory(tr)
      // Copied out of a note: it keeps its time, and one from before times were kept keeps having none.
      if (WRITTEN_AT in attrs) tr.setMeta(KEEP_TIMES, true)
      const asked = position ?? selectedPlace(state)
      const at = Math.max(0, Math.min(asked, tr.doc.content.size))
      const $at = tr.doc.resolve(at)
      // Right on top of a line, dropped there or with the caret at its very start: that line is its words (one of another picture never is: keepApart).
      const onTop = !copy && !typed && ($at.depth === 0 ? dropped === true && !!$at.nodeAfter && kindIn($at.nodeAfter) === 'words' : $at.depth === 1 && $at.parentOffset === 0 && !isEmptyLine($at.parent))
      const inserted = placePicture(tr, at, type.create(attrs), placing)
      if (inserted === null) return true
      after = inserted + 1
      if (onTop) tr.setMeta(ON_TOP, true)
      tr.setMeta(PICTURE_PLACED, { at: asked, after } satisfies Placed)
      const below = tr.doc.resolve(after).nodeAfter
      if (typed) {
        tr.setMeta(TYPED_FOR_IT, typed)
        // The end of an older line that is only what he typed for the picture: written now, not when that line was.
        if ($at.depth > 0 && $at.parentOffset > 0 && typed.to >= $at.end() && below?.type === paragraph && !isEmptyLine(below)) tr.setNodeMarkup(after, undefined, { ...below.attrs, [WRITTEN_AT]: appNow(), [EDITED_AT]: null })
      } else if (away) {
        // The line for its words, and no more.
        if (!isEmptyLine(below)) tr.insert(after, paragraph.create())
      } else if ((copy || (dropped && onTop)) && below && !isEmptyLine(below)) {
        tr.setSelection(NodeSelection.create(tr.doc, inserted))
      } else {
        if (!isEmptyLine(below)) tr.insert(after, paragraph.create())
        tr.setSelection(TextSelection.create(tr.doc, after + 1))
      }
      if (!away) tr.scrollIntoView()
      return true
    })
    .run()
  return after
}

/** Where a picture goes that is given no place: at the caret; with a picture outlined, under that one's words. */
function selectedPlace({ doc, selection }: EditorState): number {
  if (!(selection instanceof NodeSelection)) return selection.from
  return isPicture(selection.node) ? afterItsWords(doc, selection.from) : selection.to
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
  insertImageNode(editor, { caption: '', ...attrs }, { ownUndoStep: true })
  endUndoStep(editor)
}

/** A copy of a picture with his ink on it, under the picture it was drawn on (at the caret when that one is gone), as an undo step of its own. */
export function insertMarkedNode(editor: Editor, attachmentId: string, hint: number | undefined, attrs: Record<string, unknown>): void {
  const original = findImage(editor, attachmentId, hint)
  insertImageNode(editor, { caption: '', width: original?.node.attrs.width ?? 100, ...attrs }, { position: original ? original.pos + original.node.nodeSize : undefined, ownUndoStep: true, copy: original !== null })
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
  // The empty line kept under his last picture stays his, and so does the one his caret is on right under a picture or words.
  const kinds = kindsIn(doc)
  const { $head } = editor.state.selection
  const line = $head.depth === 1 ? $head.index(0) : -1
  const his = kinds[line] === 'empty' && ['picture', 'snapshot', 'words'].includes(kinds[line - 1] ?? '')
  index = Math.max(index, keptUnder(kinds), his ? line + 1 : 0)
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

/** Marks the step that put a picture in the note. */
const PICTURE_PLACED = 'picturePlaced'
/** Where a picture was asked for, before it went in, and the place right after it. */
interface Placed {
  at: number
  after: number
}

/** The box beside the note he types in (its title, a caption, the quick note strip), null when it is none. */
const boxHeIsIn = (): Element | null => (typeof document === 'undefined' || !document.activeElement?.matches('input, textarea') ? null : document.activeElement)

/** Right on the empty line that begins at a place between two blocks, when there is one; else that place. */
const ontoLine = (doc: PMNode, at: number): number => (doc.resolve(at).depth === 0 && isEmptyLine(doc.resolve(at).nodeAfter) ? at + 1 : at)

/**
 * The line his caret is on stays where it is on the screen while a picture goes in somewhere above it,
 * as far as the note scrolls. The picture takes its room a moment after it is in the note: to be called
 * again then.
 */
function holdCaret(editor: Editor): () => void {
  const scroller = editor.view.dom.closest<HTMLElement>('.focus-scroll')
  const top = (): number => editor.view.coordsAtPos(editor.state.selection.head).top
  if (!scroller) return () => undefined
  const was = top()
  return () => {
    if (!editor.isDestroyed) scroller.scrollTop += top() - was
  }
}

/** Pictures go in one at a time, in the order they were given. */
let importing: Promise<unknown> = Promise.resolve()

/** Import image files and insert them as image blocks, one after another, where the caret was (or at `position`) when they were given. */
export function insertImageFiles(editor: Editor, files: File[], position?: number, dropped = false): Promise<string[]> {
  /** Where the next one goes. Words he types there meanwhile come after it, and are for it: they end at `until`. */
  let at = ontoLine(editor.state.doc, position ?? selectedPlace(editor.state))
  let until = at
  const box = boxHeIsIn()
  /** His caret as it was then, and whether he has put it somewhere else since: there it stays. */
  let { selection: still } = editor.state
  let away = false
  const follow = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions: Transaction[] }): void => {
    // Another picture pasted before this one stays before it.
    const placed = transaction.getMeta(PICTURE_PLACED) as Placed | undefined
    for (const tr of [transaction, ...appendedTransactions]) {
      if (!tr.docChanged) continue
      still = still.map(tr.doc, tr.mapping)
      until = tr.mapping.map(until, 1)
      at = tr === transaction && placed?.at === at ? ontoLine(tr.doc, placed.after) : tr.mapping.map(at, placed ? 1 : -1)
      until = Math.max(until, at)
    }
    const { selection } = editor.state
    const writes = transaction.docChanged && !placed && transaction.getMeta('addToHistory') !== false
    if (placed && !away) still = selection
    else if (transaction.selectionSet || transaction.docChanged) away = (selection.from < at || selection.to > until) && (writes || !selection.eq(still))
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
          const typed = editor.state.doc.textBetween(at, until).trim() ? { from: at, to: until } : null
          // Reading a big one takes a moment: a box he went to meanwhile keeps the keyboard, or half a word would end up in the note.
          const now = boxHeIsIn()
          const quiet = now !== null && now !== box
          // The same when he went on in another line of the note: his caret stays there, and that line where he sees it.
          if (!quiet && editor.isInitialized) syncSelectionFromPage(editor)
          const goesOn = away && !quiet
          const steady = goesOn ? holdCaret(editor) : null
          insertImageNode(editor, attrs, { position: at, ownUndoStep: true, typed, dropped, quiet, away: goesOn })
          if (steady) {
            steady()
            requestAnimationFrame(() => requestAnimationFrame(steady))
          }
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
        if (!editor.isDestroyed && !away) editor.view.dispatch(editor.state.tr.scrollIntoView().setMeta('addToHistory', false))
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
