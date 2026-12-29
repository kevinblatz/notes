/**
 * Focused Note: one note fills the window. The other notes are hidden, and the only controls
 * on screen are the ones needed to write. Nothing here reacts to the window losing focus, so
 * checking the chart leaves the draft, the caret and any open control exactly as they were.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor } from '@tiptap/react'
import { ArrowLeft, Pencil, Plus, Tag, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { emptyDoc, extractCaptions, extractPlainText, IMAGE_NODE, MAX_TAGS, storedTime, SUGGESTED_TAGS, sanitizeTags } from '@shared/content'
import { drawingScaleAttr } from '@shared/drawing'
import { sentencesOf } from '@shared/notMissed'
import { qDefault, qMarkOf, type QMark } from '@shared/qSwitch'
import { collectTags } from '@shared/search'
import type { Note, NoteVersion, RichDoc, RichNode } from '@shared/types'
import { api } from '../../lib/api'
import { overlayDepth, useEscape } from '../../lib/escape'
import { glow } from '../../lib/glow'
import { ACCEPT_ATTRIBUTE, hasFiles, imageFilesFrom, picturesToPaste } from '../../lib/images'
import { useLeaving } from '../../lib/leaving'
import { sanitizePastedHtml } from '../../lib/pasteSanitizer'
import { getSpeller, loadSpelling, useSpeller } from '../../lib/spelling'
import { leaveNote, noteSaved, noteSaveState, openLink, saveNoteQ, setActiveEditor, setActiveSaver, toast, type EditorHandle } from '../../state/actions'
import { cleanMessage, NoteSaver, type SaveState } from '../../state/saver'
import { wordsTogether } from '../../state/merging'
import type { Words } from '../../state/together'
import { appNow, getState, useStore, type CaretHint, type View } from '../../state/store'
import { editEntries, openedFromKeyboard, spellingEntries } from '../editMenu'
import { ErrorBoundary } from '../ErrorBoundary'
import { NoteStamps } from '../NoteStamps'
import { copyNotePicture, openNotePictures, pictureEntries, type NotePicture } from '../pictureMenu'
import { QSwitch } from '../QSwitch'
import { caretOnLastLine, SpellInput, SpellTextArea } from '../SpellInput'
import { MenuList, Popover } from '../ui'
import { autocorrectExtension } from './autocorrect'
import { openDrawing, useDrawingSession } from './drawingSession'
import { bringBack, versionEntries } from './earlierVersions'
import { appendLogEntries, buildExtensions, caretAfterPicture, hintAt, openable, positionFromHint, removeImageNode } from './extensions'
import { FormatBar, SelectionBubble } from './FormatBar'
import { clickAround, noteIn, writeFromTitle } from './freeLine'
import { keys } from '../../lib/platform'
import { putInPlace } from './inPlace'
import { useKeyboardHome } from './keyboardHome'
import { pasteImageFiles } from './pasteImages'
import { dropPlace } from './pictureDrag'
import { isPicture, picturesBefore, wordsUnder } from './pictureWords'
import { followTitleThroughUndo, isOrganizeShortcut, organizeOpenNote, type TitleAccess } from './organizeAction'
import { syncSelectionFromPage } from './selection'
import { spellingExtension, spellKey, wordAtPosition } from './spelling'

/**
 * "q has seen this before" has the whole reader of his market words behind it, so it is no part of the
 * start: it says nothing until a moment after a note was last saved, and is loaded when the window is
 * idle.
 */
const SeenBefore = lazy(async () => {
  await new Promise((resolve) => requestIdleCallback(resolve, { timeout: 2000 }))
  return { default: (await import('../../q/notes/SeenBefore')).SeenBefore }
})

/** A sentence of the note: its line, where it starts in it, and when that line was written, where that was kept. */
interface Sentence {
  at: number | null
  line: string
  start: number
}

type NoteView = Extract<View, { mode: 'note' }>

/** A misspelled word in the note text the context menu was opened on, with what it could be instead. */
interface SpellingTarget {
  from: number
  to: number
  word: string
  suggestions: string[]
}

function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.kind === 'idle') return <span className="save-status" aria-live="polite" />
  if (state.kind === 'error') {
    return (
      <span className="save-status is-error" role="alert">
        <strong>Not saved.</strong> <span className="save-error-text">{state.message}</span>{' '}
        <button type="button" className="link-button" onClick={onRetry}>
          Try again
        </button>
      </span>
    )
  }
  return (
    <span className="save-status" aria-live="polite" data-state={state.kind}>
      {state.kind === 'saved' ? 'Saved' : 'Saving…'}
    </span>
  )
}

/**
 * The note's tags. The field narrows the known tags as he types, and Enter takes the first of
 * them; clicked away, what he typed is the tag. `onDone`: the field is closed, and nothing else
 * has the keyboard.
 */
function TagRow({ tags, onChange, onSubmit, onDone }: { tags: string[]; onChange: (next: string[]) => void; onSubmit: () => void; onDone: () => void }) {
  const [adding, setAdding] = useState(false)
  const [value, setValue] = useState('')
  const notes = useStore((s) => s.notes)
  const suggestions = useMemo(() => {
    const known = [...SUGGESTED_TAGS, ...collectTags(Object.values(notes))]
    const taken = new Set(tags.map((t) => t.toLowerCase()))
    const seen = new Set<string>()
    return known.filter((t) => !taken.has(t.toLowerCase()) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
  }, [notes, tags])
  const typed = value.replace(/^#+\s*/, '').trim().toLowerCase()
  const matches = typed ? suggestions.filter((t) => t.toLowerCase().startsWith(typed)) : suggestions
  // Esc gives a half typed tag up, as it does a half typed figure; every other way out keeps it.
  useEscape(adding, () => {
    setAdding(false)
    setValue('')
  })
  const add = (raw: string): void => {
    const next = sanitizeTags([...tags, raw], Math.max(MAX_TAGS, tags.length))
    if (next.length !== tags.length) onChange(next)
    setValue('')
  }
  /** Enter: the first known tag that starts as typed, else the words themselves. */
  const take = (): void => add((typed && (matches.find((t) => t.toLowerCase() === typed) ?? matches[0])) || value)
  const wasAdding = useRef(false)
  useLayoutEffect(() => {
    if (wasAdding.current && !adding && document.activeElement === document.body) onDone()
    wasAdding.current = adding
  })
  const field = useRef<HTMLInputElement>(null)
  const leaving = useLeaving(field, () => {
    if (value.trim()) add(value)
    setAdding(false)
  })
  return (
    <div className="tag-row" aria-label="Tags">
      {tags.map((tag) => (
        <span key={tag} className="tag-chip">
          {tag}
          <button type="button" aria-label={`Remove tag ${tag}`} onMouseDown={(event) => event.preventDefault()} onClick={() => onChange(tags.filter((t) => t !== tag))}>
            <X size={12} />
          </button>
        </span>
      ))}
      {adding ? (
        <span className="tag-adder">
          <SpellInput
            ref={field}
            fieldClassName="tag-input-field"
            fixAsYouType={false}
            autoFocus
            type="text"
            value={value}
            maxLength={32}
            placeholder="Tag name"
            aria-label="New tag"
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              if (event.ctrlKey || event.metaKey) {
                // Ctrl+Enter keeps the tag as Enter does and logs the note.
                if (value.trim()) take()
                setAdding(false)
                onSubmit()
              } else if (value.trim()) take()
              else setAdding(false)
            }}
            {...leaving}
          />
          {matches.slice(0, 8).map((tag, index) => (
            <button
              key={tag}
              type="button"
              className={`tag-suggestion${typed && index === 0 ? ' is-next' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                add(tag)
                setAdding(false)
              }}
            >
              {tag}
            </button>
          ))}
        </span>
      ) : (
        <button type="button" className="tag-add" onClick={() => setAdding(true)}>
          {tags.length === 0 ? <Tag size={13} /> : <Plus size={13} />}
          {tags.length === 0 ? 'Add tag' : 'Tag'}
        </button>
      )}
    </div>
  )
}

/**
 * The text of the note up to its first line with words in it, or with no words its picture
 * captions: all the q switch's default reads when the note has no title (shared/qSwitch.ts, the
 * "heading", which is what the board shows as the note's name). The first blocks are looked at
 * first, so this stays cheap on every keystroke in a long note.
 */
function headText(editor: Editor): string {
  const doc = editor.state.doc
  for (let index = 0; index < doc.childCount && index < 60; index++) {
    const text = extractPlainText({ type: 'doc', content: [doc.child(index).toJSON() as RichNode] })
    if (text.trim()) return text
  }
  return headOf(editor.getJSON() as RichDoc)
}

/** A stored or written note's words, or with none its picture captions ("12/14 trades: the entry"). */
function headOf(doc: RichDoc, plainText = extractPlainText(doc)): string {
  return plainText.trim() ? plainText : extractCaptions(doc)
}

/** Where nothing of the note stands: around its text, and what is empty of the rows above and under it. */
const OPEN_SPACE = '.focus-column, .note-q, .tag-row, .note-stamps'

const NO_EXTRA: Record<string, unknown> = {}

/** The open note's stamps. They are read from the stored note, so they follow every save. */
function OpenNoteStamps({ noteId }: { noteId: string }) {
  const note = useStore((s) => s.notes[noteId] ?? null)
  return note ? <NoteStamps createdAt={note.createdAt} updatedAt={note.updatedAt} /> : null
}

/** `hidden`: another tab is in front. The note stays as it is, and nothing here answers the keyboard. */
export function NoteEditor({ view, hidden }: { view: NoteView; hidden: boolean }) {
  // The stored note as it was when the editor opened. Later saves must not reset the editor.
  const initial = useRef(getState().notes[view.noteId] ?? null).current
  const recovered = useStore((s) => s.recoveredNotice)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [tags, setTags] = useState<string[]>(initial?.tags ?? [])
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' })
  const [dropActive, setDropActive] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; keyboard: boolean; spelling: SpellingTarget | null; picture?: { pos: number; attrs: NotePicture }; sentence?: Sentence | null } | null>(null)
  /** The list of earlier versions, where the menu that led to it was; `list` null while it is read. */
  const [versions, setVersions] = useState<{ x: number; y: number; list: NoteVersion[] | null } | null>(null)
  // The q switch: his own setting (as stored, or as he just flipped it), and the start of the
  // text, which the default reads when there is no title. Until he flips it, nothing is sent:
  // the note keeps following the default, as every q reader sees it.
  const [qMark, setQMark] = useState<QMark | null>(() => (initial ? qMarkOf(initial) : null))
  const [head, setHead] = useState(() => (initial ? headOf(initial.content, initial.plainText) : ''))
  const qFlipped = useRef<QMark | null>(null)
  const titleRef = useRef(title)
  const tagsRef = useRef(tags)
  const saverRef = useRef<NoteSaver | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const menuAnchor = useRef<HTMLSpanElement>(null)
  const versionsAnchor = useRef<HTMLSpanElement>(null)
  titleRef.current = title
  tagsRef.current = tags
  const hiddenNow = useRef(hidden)
  hiddenNow.current = hidden
  const section = useRef<HTMLElement>(null)
  /** The box he was last in (the title, a tag, a caption), or null for the text. */
  const lastBox = useRef<HTMLElement | null>(null)

  const editorRef = useRef<Editor | null>(null)
  /** Words from his other computer are going in: they are stored already, and nothing he wrote. */
  const takingIn = useRef(false)
  const extensions = useMemo(
    () => [
      ...buildExtensions({
        onSubmit: () => {
          // With a menu open above the note, Ctrl+Enter belongs to that menu, not to the note.
          if (overlayDepth() <= 1) void leaveNote()
        },
        createdAt: () => getState().notes[view.noteId]?.createdAt ?? null
      }),
      spellingExtension(() => ({ speller: getSpeller(), enabled: getState().prefs.spellcheck })),
      autocorrectExtension()
    ],
    []
  )

  const editor = useEditor({
    extensions,
    content: initial ? openable(initial) : emptyDoc(),
    editorProps: {
      // The line being written keeps some room under it, clear of the bar.
      scrollMargin: { top: 24, bottom: 110, left: 0, right: 0 },
      scrollThreshold: { top: 24, bottom: 90, left: 0, right: 0 },
      // The app's own spelling checker underlines; Chromium's would flag every FVG and NWOG.
      attributes: { class: 'prose editor-prose', 'aria-label': 'Note text', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'false' },
      transformPastedHTML: sanitizePastedHtml,
      handlePaste: (_view, event) => {
        // Read the clipboard only now, at the moment of pasting.
        const files = picturesToPaste(event.clipboardData)
        if (files.length === 0) return false
        event.preventDefault()
        const current = editorRef.current
        if (current) pasteImageFiles(current, files)
        return true
      },
      handleDrop: (pmView, event, _slice, moved) => {
        if (moved) return false
        const files = imageFilesFrom(event.dataTransfer)
        if (files.length === 0) return false
        event.preventDefault()
        const position = dropPlace(pmView, event)
        const current = editorRef.current
        if (current) pasteImageFiles(current, files, position, true)
        return true
      },
      handleDOMEvents: {
        // A picture copied is the picture, for any app; pasted in a note again it is as it was here.
        copy: (pmView, event) => {
          const { selection } = pmView.state
          if (!(selection instanceof NodeSelection) || selection.node.type.name !== IMAGE_NODE) return false
          event.preventDefault()
          void copyNotePicture({ ...(selection.node.attrs as NotePicture), words: wordsUnder(pmView.state.doc, selection.from) }, true)
          return true
        }
      },
      handleClick: (pmView, pos, event) => {
        if (!(event.ctrlKey || event.metaKey)) return false
        const link = pmView.state.doc.resolve(pos).marks().find((mark) => mark.type.name === 'link')
        if (!link) return false
        void openLink(String(link.attrs.href))
        return true
      }
    },
    onUpdate: ({ editor: current }) => {
      if (!takingIn.current) saverRef.current?.touch()
      tagsBefore.current = null
      setHead(headText(current))
    }
  })
  editorRef.current = editor

  /** The title changed under him: his caret stays where it was in it. */
  const putTitle = (next: string): void => {
    const box = document.activeElement instanceof HTMLTextAreaElement && document.activeElement.classList.contains('focus-title') ? document.activeElement : null
    const [from, to] = [box?.selectionStart ?? 0, box?.selectionEnd ?? 0]
    setTitle(next)
    titleRef.current = next
    if (box) requestAnimationFrame(() => box.setSelectionRange(from, to))
  }

  // The title as Organize (and its undo) reads and writes it.
  const titleAccess = useRef<TitleAccess>({
    get: () => titleRef.current,
    set: (next) => {
      setTitle(next)
      titleRef.current = next
      saverRef.current?.touch()
    }
  }).current

  // The word list loads the first time a note opens; the underlines follow it, the user's own
  // words and the underline switch in Settings.
  const speller = useSpeller()
  const spellingOn = useStore((s) => s.prefs.spellcheck)
  useEffect(() => {
    void loadSpelling().catch(() => undefined)
  }, [])
  useEffect(() => {
    if (editor.isDestroyed) return
    const current = spellKey.getState(editor.state)
    if (current && current.speller === speller && current.enabled === spellingOn) return
    editor.view.dispatch(editor.state.tr.setMeta(spellKey, { speller, enabled: spellingOn }).setMeta('addToHistory', false))
  }, [editor, speller, spellingOn])

  useEffect(() => followTitleThroughUndo(editor, titleAccess), [editor, titleAccess])

  const organizing = useRef(false)
  const organize = (): void => {
    if (organizing.current || editor.isDestroyed) return
    organizing.current = true
    void organizeOpenNote(editor, titleAccess).finally(() => {
      organizing.current = false
    })
  }
  const organizeNow = useRef(organize)
  organizeNow.current = organize
  // Ctrl+Shift+O works wherever the keyboard is in the note, bar shown or folded away, like
  // Ctrl+Shift+D. It waits while a menu or the drawing space is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (hiddenNow.current || event.defaultPrevented || event.isComposing || !isOrganizeShortcut(event)) return
      event.preventDefault()
      if (overlayDepth() > 1 || useDrawingSession.getState().target) return
      organizeNow.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // One saver per editing session.
  useEffect(() => {
    /** The note was closed before its last save came back, and his other computer had written in it: both, together. */
    let left: Words | null = null
    const saver = new NoteSaver({
      id: view.noteId,
      existing: initial,
      placement: view.placement,
      read: () => ({
        ...(left ?? { title: titleRef.current.trim() || null, content: noteIn(editor), tags: tagsRef.current }),
        ...(qFlipped.current ? { q: qFlipped.current } : {})
      }),
      onState: (state) => {
        setSaveState(state)
        noteSaveState(state)
      },
      onSaved: noteSaved,
      onTakeIn: (theirs, base, typed) => {
        const doc = (note: Pick<Note, 'content'>, plainText: string): RichDoc => editor.schema.nodeFromJSON(openable({ content: note.content, plainText })).toJSON() as RichDoc
        const came = { title: theirs.title, content: doc(theirs, theirs.plainText), tags: theirs.tags }
        const here = left ?? { title: titleRef.current.trim() || null, content: noteIn(editor), tags: tagsRef.current }
        const next = typed ? wordsTogether({ ...base, content: doc(base, base.plainText) }, here, { ...theirs, ...came }) : came
        const more = typed && JSON.stringify([next.title, next.tags, next.content]) !== JSON.stringify([came.title, came.tags, came.content])
        if (editor.isDestroyed) {
          left = next
          return more
        }
        takingIn.current = true
        try {
          putInPlace(editor, doc(next, extractPlainText(next.content)))
        } finally {
          takingIn.current = false
        }
        if (next.title !== here.title) putTitle(next.title ?? '')
        setTags(next.tags)
        tagsRef.current = next.tags
        if (!qFlipped.current) setQMark(qMarkOf(theirs))
        return more
      }
    })
    saverRef.current = saver
    setActiveSaver(saver)
    return () => {
      saver.dispose()
      saverRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, view.noteId])

  // What the session log needs from the editor while this note is open: entries added
  // through the editor, so it and its saver stay the source of truth for this note.
  useEffect(() => {
    const handle: EditorHandle = {
      noteId: view.noteId,
      openedAt: initial?.revision ?? 0,
      appendBlocks: (blocks) => appendLogEntries(editor, blocks),
      removePicture: (attachmentId) => removeImageNode(editor, attachmentId),
      captureSelection: () => syncSelectionFromPage(editor),
      restoreFocus: () => {
        if (!editor.isDestroyed) editor.view.focus()
      },
      focusEnd: () => {
        if (editor.isDestroyed) return
        editor.commands.focus('end', { scrollIntoView: true })
        editor.view.focus()
      },
      caret: () => {
        if (editor.isDestroyed) return null
        syncSelectionFromPage(editor)
        return hintAt(editor.state.doc, editor.state.selection.head)
      }
    }
    setActiveEditor(handle)
    return () => {
      setActiveEditor(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, view.noteId])

  // Place the caret: where the user clicked on the board, or at the end, or at the start of a new draft.
  // Focus happens in the same frame the editor appears, so typing can start immediately
  // after the click without losing the first keystrokes.
  // In front again after another tab, he is where he was, or at the place something pointed him to.
  const placed = useRef<{ caret: CaretHint | null } | null>(null)
  useLayoutEffect(() => {
    if (editor.isDestroyed) return
    if (hidden) {
      const active = document.activeElement
      if (active instanceof HTMLElement && section.current?.contains(active)) active.blur()
      setMenu(null)
      setVersions(null)
      return
    }
    const before = placed.current
    placed.current = { caret: view.caret }
    if (before && before.caret === view.caret) {
      if (lastBox.current?.isConnected) lastBox.current.focus({ preventScroll: true })
      else editor.view.focus()
      return
    }
    const hinted = positionFromHint(editor.state.doc, view.caret)
    if (hinted !== null && isPicture(editor.state.doc.nodeAt(hinted))) editor.chain().setNodeSelection(hinted).focus().scrollIntoView().run()
    else editor.commands.focus(hinted ?? (view.isNew ? 'start' : 'end'), { scrollIntoView: true })
    // A note that ends with a picture: he sees the caret on the line under it, not only an outlined picture.
    const under = hinted === null ? caretAfterPicture(editor.state) : null
    if (under && !under.docChanged) editor.view.dispatch(under.scrollIntoView())
    // The command above moves keyboard focus on the next frame; do it now as well.
    editor.view.focus()
    if (view.caret?.length !== undefined && hinted !== null) {
      // What Find found: in the middle of the window, and it glows for a moment.
      const { node, offset } = editor.view.domAtPos(hinted)
      const line = node instanceof HTMLElement ? ((node.childNodes[offset] as HTMLElement | undefined) ?? node) : node.parentElement
      requestAnimationFrame(() => line?.scrollIntoView?.({ block: 'center' }))
      const range = document.createRange()
      range.setStart(node, offset)
      const end = editor.view.domAtPos(hinted + view.caret.length, -1)
      range.setEnd(end.node, end.offset)
      if (view.caret.length > 0) glow(range)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, hidden, view.caret])

  useEffect(() => {
    if (view.initialFiles.length > 0) pasteImageFiles(editor, view.initialFiles)
    if (view.pasted) {
      if (view.pasted.html) editor.view.pasteHTML(view.pasted.html)
      else editor.view.pasteText(view.pasted.text)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  const showVersions = (x: number, y: number): void => {
    setVersions({ x, y, list: null })
    void (async () => {
      // What he just changed is stored first, so that a slip of a moment ago is in the list.
      await saverRef.current?.flush()
      const list = await api.noteVersions(view.noteId)
      setVersions((open) => open && { ...open, list })
    })().catch((error) => {
      setVersions(null)
      toast(`The earlier versions could not be read. ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
    })
  }
  // Asked for on the board: under the top of the note.
  useEffect(() => {
    if (view.versions) showVersions(24, 56)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEscape(!hidden, () => void leaveNote())

  // Ctrl+Enter logs the note whenever this view is showing, wherever keyboard focus happens
  // to be (in the text, the title, a caption, on a toolbar button, or nowhere at all just
  // after a menu closed). Skipped when the editor already handled it or a menu is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (hiddenNow.current || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.defaultPrevented || event.isComposing) return
      if (overlayDepth() > 1) return
      event.preventDefault()
      void leaveNote()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const changed = (): void => saverRef.current?.touch()

  /** The tags before the last change to them, while nothing was written since: Ctrl+Z brings them back. */
  const tagsBefore = useRef<string[] | null>(null)
  const putTags = (next: string[]): void => {
    setTags(next)
    tagsRef.current = next
    changed()
  }
  const undoTags = useRef<() => boolean>(() => false)
  undoTags.current = () => {
    const before = tagsBefore.current
    if (hiddenNow.current || before === null) return false
    // In a box Ctrl+Z is the box's own; the tag field with nothing in it has nothing of its own to take back.
    const box = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : null
    const tagField = box !== null && box.closest('.tag-adder') !== null && box.value === ''
    if ((box && !tagField) || overlayDepth() > (tagField ? 2 : 1)) return false
    tagsBefore.current = null
    putTags(before)
    return true
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z' || !undoTags.current()) return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])
  useKeyboardHome(editor, () => hiddenNow.current || overlayDepth() > 1 || useDrawingSession.getState().target !== null || getState().capture !== null)

  // On or off as every q reader sees this note: his setting, else the default for its heading
  // (the title as typed, or with none the first line) and for a session log.
  const qOn = qMark?.on ?? qDefault({ title: title.trim() || null, plainText: head, extra: initial?.extra ?? NO_EXTRA })
  /**
   * He flipped the switch. A stored note saves it at once, and only it: none of his words are
   * sent with it. A draft keeps it and is written with it, once it has words. Every later save
   * from here carries his latest choice.
   */
  const flipQ = (on: boolean): void => {
    const before = { mark: qMark, flipped: qFlipped.current }
    const mark: QMark = { on, at: Math.trunc(appNow()) }
    setQMark(mark)
    qFlipped.current = mark
    const saver = saverRef.current
    if (saver?.created) {
      void saveNoteQ(view.noteId, mark).then((saved) => {
        // Not stored (he was told): the switch goes back to what is stored, unless he flipped it again since.
        if (saved || qFlipped.current !== mark) return
        qFlipped.current = before.flipped
        setQMark(before.mark)
      })
    } else {
      saver?.touch()
      void saver?.flush()
    }
  }

  const onContainerDrop = (event: DragEvent<HTMLDivElement>): void => {
    setDropActive(false)
    if (event.defaultPrevented) return
    const files = imageFilesFrom(event.dataTransfer)
    if (files.length === 0) return
    event.preventDefault()
    // Dropped beside the text rather than into it: add at the end of the note.
    pasteImageFiles(editor, files, editor.state.doc.content.size)
  }

  /** The misspelled word at a position in the note text, if spelling is on. */
  const spellingTargetAt = (pos: number | null): SpellingTarget | null => {
    const checker = getSpeller()
    if (pos === null || !checker.ready || !getState().prefs.spellcheck) return null
    const word = wordAtPosition(editor.state, pos, checker)
    if (!word?.misspelled) return null
    return { from: word.from, to: word.to, word: word.word, suggestions: checker.suggest(word.word, word.context) }
  }

  /** The picture of the note an element belongs to. */
  const pictureAt = (element: HTMLElement): { pos: number; attrs: NotePicture } | null => {
    const shown = element.closest('.image-node')
    let found: { pos: number; attrs: NotePicture } | null = null
    if (shown) {
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === IMAGE_NODE && editor.view.nodeDOM(pos)?.contains(shown)) found = { pos, attrs: node.attrs as NotePicture }
        return found === null
      })
    }
    return found
  }

  /** The sentence at a place in the text, or the one his marked words start in. */
  const sentenceAt = (pos: number | null): Sentence | null => {
    if (pos === null) return null
    const { doc, selection } = editor.state
    const $at = selection.empty || pos < selection.from || pos > selection.to ? doc.resolve(pos) : selection.$from
    const line = $at.parent
    if (!line.isTextblock) return null
    const words = line.textBetween(0, line.content.size, undefined, '\n')
    const sentences = sentencesOf(words)
    const own = sentences.findLast(({ start }) => start <= $at.parentOffset) ?? sentences[0]
    return own ? { at: storedTime(line.attrs.writtenAt), line: words, start: own.start } : null
  }
  /** "Count as a missed trade": on his word, where q sees none in what he wrote. */
  const countMissed = async ({ at, line, start }: Sentence): Promise<void> => {
    await saverRef.current?.flush()
    const [{ countLine, countTold }, { ensureJournalLoaded }] = await Promise.all([import('../../q/notes/told'), import('../../trades/actions')])
    await ensureJournalLoaded()
    const counted = await countLine(view.noteId, at, line, start)
    if (counted === 'dateless') return void toast('q doesn’t know what day that line is from, so it can’t count it.')
    if (!counted) return void toast('q can’t count that line.', { kind: 'error' })
    const { told, had } = counted
    const { whatWords } = await import('../../q/notes/SeenBefore')
    const what = whatWords(told).replace(/^./, (first) => first.toLowerCase())
    if (told.known !== null) return void toast(`That one is in your journal already: ${what}.`)
    if (!had) return void toast('Counted as a missed trade.', { action: { label: 'Undo', run: () => void countTold(told, false) } })
    toast(`q has that one already: ${what}.`, { action: { label: 'Not a missed trade', run: () => void countTold(told, false) } })
  }

  const onContextMenu = (event: ReactMouseEvent): void => {
    const target = event.target as HTMLElement
    // The title, captions and the tag field have menus of their own (SpellInput).
    if (!target.closest('.ProseMirror') || target.closest('.spell-field')) return
    event.preventDefault()
    if (openedFromKeyboard(event)) {
      // The menu key or Shift+F10: the menu opens at the caret and takes the keyboard. The caret
      // is read from the page: the editor learns of a move by arrow key a moment later.
      let head = editor.state.selection.head
      const caret = window.getSelection()
      if (caret?.isCollapsed && caret.focusNode && editor.view.dom.contains(caret.focusNode)) {
        try {
          head = editor.view.posAtDOM(caret.focusNode, caret.focusOffset)
          // ... and told now, so the caret is where it was when the menu gives the keyboard back.
          if (head !== editor.state.selection.head) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, head)))
        } catch {
          // Keep the editor's own idea of the caret.
        }
      }
      const at = editor.view.coordsAtPos(head)
      setMenu({ x: at.left, y: at.bottom, keyboard: true, spelling: spellingTargetAt(head), sentence: sentenceAt(head) })
      return
    }
    const picture = pictureAt(target)
    if (picture) {
      setMenu({ x: event.clientX, y: event.clientY, keyboard: false, spelling: null, picture })
      return
    }
    const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
    setMenu({ x: event.clientX, y: event.clientY, keyboard: false, spelling: spellingTargetAt(at?.pos ?? null), sentence: sentenceAt(at?.pos ?? null) })
  }

  /** Replace a misspelled word with a suggestion: one undo step in the text. */
  const replaceWord = (spelling: SpellingTarget, replacement: string): void => {
    if (editor.isDestroyed || editor.state.doc.textBetween(spelling.from, spelling.to) !== spelling.word) return
    editor.view.dispatch(closeHistory(editor.state.tr.insertText(replacement, spelling.from, spelling.to)))
    editor.view.dispatch(closeHistory(editor.state.tr))
    editor.view.focus()
  }

  const hasSelection = !editor.state.selection.empty
  const refocusText = (): void => {
    if (!editor.isDestroyed) editor.view.focus()
  }
  const closeMenu = (): void => {
    if (menu?.keyboard) refocusText()
    setMenu(null)
  }
  const closeVersions = (): void => {
    setVersions(null)
    refocusText()
  }
  const spelling = menu?.spelling ?? null
  const picture = menu?.picture ?? null

  return (
    <section
      ref={section}
      className="focus-view"
      aria-label="Note"
      data-testid="focus-view"
      hidden={hidden}
      onFocus={(event) => {
        lastBox.current = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement ? event.target : null
      }}
    >
      <header className="focus-bar">
        <button type="button" className="ghost-button" onClick={() => void leaveNote()} title="Back to the board (Esc)">
          <ArrowLeft size={16} />
          Back
        </button>
        <SaveStatus state={saveState} onRetry={() => void saverRef.current?.flush()} />
        <button type="button" className="primary-button" onClick={() => void leaveNote()} title={keys('Log note and return to the board (Ctrl+Enter)')}>
          Log note
          <kbd>{keys('Ctrl ↵')}</kbd>
        </button>
      </header>

      <div
        className={`focus-scroll${dropActive ? ' is-drop-target' : ''}`}
        onDragOver={(event) => {
          if (!hasFiles(event.dataTransfer)) return
          event.preventDefault()
          setDropActive(true)
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={onContainerDrop}
        onContextMenu={onContextMenu}
        onMouseDown={(event) => {
          // A click in the open space of the note writes right there (freeLine.ts), beside the title in the title; on the scroll bar it scrolls.
          const { target, currentTarget, nativeEvent } = event
          if (event.button !== 0 || (target !== currentTarget && !(target as HTMLElement).matches(OPEN_SPACE))) return
          if (target === currentTarget && nativeEvent.offsetX >= currentTarget.clientWidth) return
          event.preventDefault()
          const titleBox = currentTarget.querySelector<HTMLTextAreaElement>('.focus-title')
          const at = titleBox?.getBoundingClientRect()
          if (titleBox && at && nativeEvent.clientY <= at.bottom) {
            const caret = nativeEvent.clientX < at.left ? 0 : titleBox.value.length
            titleBox.focus({ preventScroll: true })
            titleBox.setSelectionRange(caret, caret)
          } else clickAround(editor.view, nativeEvent)
        }}
      >
        <div className="focus-column">
          {recovered ? (
            <p className="notice" role="status">
              The app did not close normally last time. This is the note you had open, as it was last saved; anything typed in the final moment before it closed may be missing.
            </p>
          ) : null}
          {/* At the top of the note: whether q keeps it in its logs. */}
          <QSwitch on={qOn} onChange={flipQ} />
          {/* One line of text that wraps onto as many lines as it needs: never cut off in a narrow window. */}
          <SpellTextArea
            fieldClassName="focus-title-field"
            className="focus-title"
            value={title}
            placeholder="Title (optional)"
            aria-label="Title (optional)"
            maxLength={200}
            onChange={(event) => {
              setTitle(event.target.value)
              titleRef.current = event.target.value
              changed()
            }}
            onPaste={(event) => {
              // A picture goes to the top of the text, right under the title; words go in the title.
              const files = picturesToPaste(event.clipboardData)
              if (files.length === 0) return
              event.preventDefault()
              pasteImageFiles(editor, files, 0)
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              // Enter, or the down arrow on the title's last line, goes on into the note text.
              const intoText = (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) || (event.key === 'ArrowDown' && !event.shiftKey && caretOnLastLine(event.currentTarget))
              if (intoText) {
                event.preventDefault()
                if (event.key !== 'Enter' || !writeFromTitle(editor.view)) editor.commands.focus('start')
                // Now, not a frame later: a quick first letter belongs in the text.
                editor.view.focus()
              } else if (event.key === 'Enter') {
                event.preventDefault()
                void leaveNote()
              }
            }}
          />
          <EditorContent editor={editor} className="focus-editor" />
          <TagRow
            onSubmit={() => void leaveNote()}
            tags={tags}
            onDone={refocusText}
            onChange={(next) => {
              tagsBefore.current = tagsRef.current
              putTags(next)
            }}
          />
          {/* Under the text and the tags, so a stamp that changes while he types moves nothing he is reading. */}
          <OpenNoteStamps noteId={view.noteId} />
          {/* Under the stamps: when q may read this note and has seen its latest read before. Where that line cannot be loaded or drawn, the note is without it. */}
          <ErrorBoundary where="what q has seen before" instead={null}>
            <Suspense fallback={null}>
              <SeenBefore noteId={view.noteId} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>

      {hidden ? null : (
        <>
          <FormatBar editor={editor} noteId={view.noteId} onAddImage={() => fileInput.current?.click()} onOrganize={organize} />
          <SelectionBubble editor={editor} />
        </>
      )}

      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        multiple
        hidden
        data-testid="image-input"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length > 0) pasteImageFiles(editor, files)
        }}
      />

      <span ref={menuAnchor} className="context-anchor" style={menu ? { left: menu.x, top: menu.y } : undefined} />
      <Popover anchor={menuAnchor.current} open={menu !== null} onClose={closeMenu} role="menu" label="Edit" keepFocus={!menu?.keyboard} closeOnScroll>
        <MenuList
          onDone={closeMenu}
          keepFocus={!menu?.keyboard}
          entries={[
            ...(picture
              ? [
                  ...pictureEntries({ ...picture.attrs, words: wordsUnder(editor.state.doc, picture.pos) }, () => openNotePictures(editor.getJSON() as RichDoc, picturesBefore(editor.state.doc, picture.pos), view.noteId)),
                  ...(drawingScaleAttr(picture.attrs.drawing) === null ? [{ label: 'Draw on this', icon: <Pencil size={15} />, onSelect: () => openDrawing({ kind: 'mark', attachmentId: picture.attrs.attachmentId, getPos: () => picture.pos }) }] : []),
                  { kind: 'separator' as const }
                ]
              : []),
            ...spellingEntries(spelling, (replacement) => spelling && replaceWord(spelling, replacement)),
            ...(picture
              ? // Cut is for the picture he clicked on; it has a Copy of its own above.
                editEntries(true, refocusText)
                  .filter((entry) => !('label' in entry) || entry.label !== 'Copy')
                  .map((entry) =>
                    'onSelect' in entry && entry.label === 'Cut'
                      ? { ...entry, onSelect: () => (editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, picture.pos))), entry.onSelect()) }
                      : entry
                  )
              : editEntries(hasSelection, refocusText)),
            { kind: 'separator' },
            // The journal's code is fetched only when this is first used; the note is written and closed first. On a picture: that one, with the words under it.
            { label: 'Log as a trade', onSelect: () => void import('../../trades/links/noteToTrade').then((module) => module.logNoteAsTrade(view.noteId, picture ? picturesBefore(editor.state.doc, picture.pos) : undefined)) },
            ...(qOn && menu?.sentence ? [{ label: 'Count as a missed trade', onSelect: () => menu.sentence && void countMissed(menu.sentence) }] : []),
            { label: 'Earlier versions', onSelect: () => menu && showVersions(menu.x, menu.y) }
          ]}
        />
      </Popover>
      <span ref={versionsAnchor} className="context-anchor" style={versions ? { left: versions.x, top: versions.y } : undefined} />
      <Popover
        // Drawn again once the list is there: placed for its size, with the keyboard on its first entry.
        key={versions?.list ? 'list' : 'reading'}
        anchor={versionsAnchor.current}
        open={versions !== null && versions.list !== null}
        onClose={closeVersions}
        role="menu"
        label="Earlier versions"
      >
        <MenuList onDone={() => setVersions(null)} entries={versionEntries(versions?.list ?? null, (version) => void bringBack(editor, titleAccess, view.noteId, version))} />
      </Popover>
    </section>
  )
}
