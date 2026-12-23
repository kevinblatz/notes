/**
 * Everything the interface can do, in one place. Components call these; they never talk to
 * the main process directly.
 */
import { isNoteEmpty, noteLabel, setTaskChecked } from '@shared/content'
import { anchorOf, describePosition, findNote, keyboardMove, layoutsEqual, moveNote, placeByAnchor, type MoveDirection } from '@shared/layout'
import { clampOpacity, formatOpacity, stepOpacity } from '@shared/preferences'
import { setQ, type QMark } from '@shared/qSwitch'
import type { Term } from '@shared/search'
import type { BoardLayout, Note, Placement, Preferences, RichNode } from '@shared/types'
import { api } from '../lib/api'
import { captureBoardPositions } from '../lib/flip'
import { newId } from '../lib/ids'
import { picturesArrived } from '../lib/images'
import { finishOpenFields } from '../lib/leaving'
import { cleanMessage, sameWords, type NoteSaver, type SaveState } from './saver'
import { mergingReady } from './merging'
import { receiveDrafts } from './drafts'
import { startPageStore } from './pageStore'
import { appNow, getState, setState, useStore, type CaretHint, type NoteBehind, type Panel, type Pasted, type Tab, type Toast, type UndoEntry, type View } from './store'

const MAX_UNDO = 30
let toastCounter = 0
let spotlightCounter = 0

/** The saver of the note currently open in the editor, registered by the editor itself. */
let activeSaver: NoteSaver | null = null
export function setActiveSaver(saver: NoteSaver | null): void {
  activeSaver = saver
}

/** What the session log needs from the open editor. */
export interface EditorHandle {
  noteId: string
  /** The stored revision the editor opened with. */
  openedAt: number
  /** Add log entries at the end (before empty lines left there), without moving the caret. */
  appendBlocks(blocks: RichNode[]): void
  /** Take a picture out of the note again, wherever it is in it by now. */
  removePicture(attachmentId: string): void
  /**
   * Take the caret from the page into the editor's own state before the keyboard leaves. The
   * browser moves the caret for arrow keys and the editor reads it a moment later; the hotkey
   * may come in between.
   */
  captureSelection(): void
  /** Put the keyboard back into the text, with the caret where it was. */
  restoreFocus(): void
  /** Caret to the very end, ready to write. */
  focusEnd(): void
  /** Where the caret is, to open the note there again. */
  caret(): CaretHint | null
}

let activeEditor: EditorHandle | null = null
export function setActiveEditor(handle: EditorHandle | null): void {
  activeEditor = handle
}
/** The open editor, when it is showing this note. */
export function editorFor(noteId: string): EditorHandle | null {
  return activeEditor && activeEditor.noteId === noteId ? activeEditor : null
}
export function currentEditor(): EditorHandle | null {
  return activeEditor
}

let reportedUnsaved = false
type UnsavedSource = 'note' | 'journal' | 'drafts' | `box-${number}`
const unsavedSources = new Set<UnsavedSource>()
/**
 * Keep the main process informed about whether the window holds writing that is not stored
 * yet: the open note, the trade journal, or a box he is typing in (lib/soon.ts). When Windows
 * shuts down there is no time to ask, so it goes by the last report. One report covers all of
 * them; it is true while any has something.
 */
export function reportUnsavedFrom(source: UnsavedSource, unsaved: boolean): void {
  if (unsaved) unsavedSources.add(source)
  else unsavedSources.delete(source)
  const any = unsavedSources.size > 0
  if (any === reportedUnsaved) return
  reportedUnsaved = any
  api.reportUnsaved(any)
}

export function noteSaveState(state: SaveState): void {
  reportUnsavedFrom('note', state.kind === 'pending' || state.kind === 'saving' || state.kind === 'error')
}

// ---------------------------------------------------------------- the trade journal's side
//
// The journal's actions (and the paragraph reader behind them) are a separate piece of code
// that loads on first use, never at start-up. The notes' actions reach it through these two.

type JournalActions = typeof import('../trades/actions')
let journalModule: JournalActions | null = null

/** The journal's actions, loading their code if this is the first use. */
export function journal(): Promise<JournalActions> {
  return import('../trades/actions').then((module) => (journalModule = module))
}

/** The journal's actions when their code is already here; null before the first use (nothing to do then). */
export function journalIfLoaded(): JournalActions | null {
  return journalModule
}

const flushers = new Set<() => Promise<boolean>>()
/**
 * Add something `flushAll` must write before the window hides, the app quits or a backup runs.
 * `flush` resolves false when something could not be written. Returns the way to take it out again.
 */
export function registerFlusher(flush: () => Promise<boolean>): () => void {
  flushers.add(flush)
  return () => {
    flushers.delete(flush)
  }
}

/** What an open sheet or strip still has to put into a note, in the order it is to be done. */
const finishers = new Map<() => Promise<boolean>, 'note' | 'end'>()
/**
 * Add something that belongs in a note and is not in it yet: a drawing on the sheet over the open
 * note (`note`: it goes in when that note is left, and when the app ends), a quick note not sent
 * (`end`: when the app ends). The note is saved after it. `finish` resolves false when it could
 * not be put there. Returns the way to take it out again.
 */
export function registerFinisher(finish: () => Promise<boolean>, when: 'note' | 'end'): () => void {
  finishers.set(finish, when)
  return () => {
    finishers.delete(finish)
  }
}

async function finishAll(when: 'note' | 'end'): Promise<boolean> {
  let done = true
  for (const [finish, needs] of [...finishers]) if ((when === 'end' || needs === 'note') && !(await finish().catch(() => false))) done = false
  return done
}

// ---------------------------------------------------------------- startup

/**
 * Load everything from the main process. `restoreSession` is true only for the first load
 * after start-up, when the note that was open last time is reopened; a reload after an
 * import must show the board, not jump back into that note.
 */
export async function initialize(restoreSession = true): Promise<void> {
  try {
    const snapshot = await api.loadSnapshot()
    receiveDrafts(snapshot.drafts)
    startPageStore()
    setState({
      ready: true,
      loadError: null,
      notes: Object.fromEntries(snapshot.notes.map((n) => [n.id, n])),
      layout: snapshot.layout,
      pins: snapshot.pins,
      trashCount: snapshot.trashCount,
      prefs: snapshot.preferences,
      shortcut: snapshot.shortcut,
      hotkeys: snapshot.hotkeys,
      windowStatus: snapshot.window,
      app: snapshot.app,
      clockOffsetMs: snapshot.clockOffsetMs
    })
    const open = restoreSession ? snapshot.session.openNoteId : null
    if (open && snapshot.notes.some((n) => n.id === open)) {
      setState({
        tab: 'notes',
        view: { mode: 'note', noteId: open, isNew: false, placement: null, caret: null, initialFiles: [] },
        recoveredNotice: snapshot.session.recoveredFromUncleanExit
      })
    }
  } catch (error) {
    setState({ ready: true, loadError: cleanMessage(error) })
  }
}

/** Words from his other computer, for the note that is open: they go into its editor, in place. */
export const takeIntoEditor = (note: Note): void => activeSaver?.takeIn(note)

/** He has written in the open note since it was last stored. */
export const openNoteWaits = (): boolean => activeSaver?.waiting === true

/** The open note was taken away on his other computer: the board shows (sync.ts says where it went). */
export function openNoteGone(): void {
  activeSaver = null
  activeEditor = null
  noteSaveState({ kind: 'idle' })
  setState({ view: { mode: 'board' } })
  void api.setSession(null)
}

/** The arrangement he has just changed is on its way to the notes file. */
export const layoutStored = (): Promise<void> => layoutChain

/** A backup is being put in place. */
export const isRestoring = (): boolean => restoring

/** Reload everything after an import replaced or extended the collection. */
export async function reloadAfterImport(): Promise<void> {
  activeSaver = null
  activeEditor = null
  noteSaveState({ kind: 'idle' })
  setState({ view: { mode: 'board' }, undo: [], preview: null, recoveredNotice: false })
  void api.setSession(null)
  await initialize(false)
  // The import replaced or extended the journal too: what the window held of it is out of date.
  await journalModule?.resetJournal()
}

// ---------------------------------------------------------------- toasts / announcements

export function toast(message: string, options: { kind?: Toast['kind']; action?: Toast['action']; duration?: number } = {}): number {
  const id = ++toastCounter
  setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, kind: options.kind ?? 'info', action: options.action }] }))
  window.setTimeout(() => dismissToast(id), options.duration ?? (options.action ? 8000 : 5000))
  return id
}

export function dismissToast(id: number): void {
  setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

/** Open a link of his note in the browser, or an address in the mail program; one that is refused says so (shared/content.ts `openableUrl`). */
export async function openLink(href: string): Promise<void> {
  if (!(await api.openExternal(href))) toast('That link was not opened: its address does not look right.', { kind: 'error' })
}

export function announce(message: string): void {
  // Changing the text is what makes assistive tech read it; clear first so repeats are spoken.
  setState({ announcement: '' })
  window.setTimeout(() => setState({ announcement: message }), 30)
}

function reportError(prefix: string, error: unknown): void {
  toast(`${prefix} ${cleanMessage(error)}`, { kind: 'error', duration: 9000 })
}

// ---------------------------------------------------------------- panels

export function openPanel(panel: Panel): void {
  if (restoring) return
  // Where he is in the note, while the keyboard is still in it: Find may lead away and back.
  activeEditor?.captureSelection()
  setState({ panel, gearOpen: false })
}

export function closePanel(): void {
  if (restoring) return
  setState({ panel: null })
}

/** A backup is being put in place: the panel stays, so nothing is written into notes that are about to be replaced. */
let restoring = false
export async function whileRestoring<T>(work: () => Promise<T>): Promise<T> {
  restoring = true
  try {
    return await work()
  } finally {
    restoring = false
  }
}

export function setGearOpen(open: boolean): void {
  setState({ gearOpen: open })
}

export function openImagePreview(attachmentId: string, caption: string): void {
  setState({ preview: { attachmentId, caption } })
}

export function closeImagePreview(): void {
  setState({ preview: null })
}

// ---------------------------------------------------------------- tabs

// Whatever brings another tab to the front, the field he was in is left: a price, a tag, a size stores what it
// holds. (What is under the other tab is only hidden, and a hidden field says nothing of being left.)
useStore.subscribe((now, before) => {
  if (now.tab !== before.tab) finishOpenFields()
})

/**
 * Notes, Trades, News or Q in front. Leaving Notes first writes the open note; when that write
 * fails the note stays in front (with its toast) and the tab does not change. The note stays open
 * under the other tab, with the caret and Ctrl+Z as they were; one with nothing left in it is
 * done with, as when he leaves it. The journal is fetched the first time Trades shows. Q is told
 * which note was open, its id only: what he means by "this".
 */
export async function switchTab(tab: Tab): Promise<boolean> {
  if (getState().tab === tab) return true
  if (restoring) return false
  if (tab === 'notes') {
    setState({ tab: 'notes', gearOpen: false })
    const { view } = getState()
    if (view.mode === 'note') void api.setSession(view.noteId)
  } else {
    const { view, tab: from } = getState()
    const open = from === 'notes' && view.mode === 'note' ? view.noteId : null
    if (!(await settleNote())) return false
    const stored = open === null ? undefined : getState().notes[open]
    if (stored && isNoteEmpty(stored) && !(await closeNote())) return false
    setState({ tab, gearOpen: false, ...(tab === 'q' ? { noteBesideQ: open } : {}) })
    void api.setSession(null)
    if (tab === 'trades') void journal().then((actions) => actions.ensureJournalLoaded())
  }
  announce(tab === 'trades' ? 'Trades' : tab === 'news' ? 'News' : tab === 'q' ? 'Q' : 'Notes')
  return true
}

// ---------------------------------------------------------------- board <-> focused note

/** Click on empty board space: open a blank draft that will land at `placement`, with pictures or pasted words in it. */
export function startDraft(placement: Placement, files: File[] = [], pasted?: Pasted): void {
  if (getState().view.mode !== 'board' || restoring) return
  const noteId = newId()
  setState({ tab: 'notes', view: { mode: 'note', noteId, isNew: true, placement, caret: null, initialFiles: files, pasted }, panel: null, gearOpen: false })
  void api.setSession(noteId)
}

/** The next note, at the end of the board; the one he is in is logged first. */
export async function nextNote(files?: File[], pasted?: Pasted): Promise<void> {
  if (await closeNote()) startDraft({ kind: 'row', index: Number.MAX_SAFE_INTEGER }, files, pasted)
}

/** The + at the top of the window: a new note, from wherever he is. */
export async function newNote(): Promise<void> {
  if (!(await switchTab('notes'))) return
  closeImagePreview()
  await nextNote()
}

/**
 * Files dropped on the notes that are for the journal: the copier's export goes to its import
 * sheet, as if it had been dropped on Trades. False when there are none.
 */
export function giveExport(files: readonly File[]): boolean {
  const exports = files.filter((file) => /\.csv$/i.test(file.name) || file.type === 'text/csv')
  if (exports.length === 0) return false
  void (async () => {
    closePanel()
    if (!(await switchTab('trades')) || !(await (await journal()).ensureJournalLoaded())) return
    await (await import('../trades/import/given')).giveFiles(exports)
  })()
  return true
}

export function openNote(noteId: string, caret: CaretHint | null = null, options: { versions?: boolean; behind?: NoteBehind | null; initialFiles?: File[] } = {}): void {
  const { notes, view, tab } = getState()
  if (!notes[noteId] || restoring) return
  if (view.mode === 'note' && view.noteId !== noteId) {
    // Another one is open: in front it is his; under another tab it is saved and this one opens over it.
    if (tab !== 'notes') void goToNote(noteId, caret)
    return
  }
  // Whatever opens a note brings the Notes tab to the front with it.
  const next: View = view.mode === 'note' ? { ...view, caret: caret ?? view.caret } : { mode: 'note', noteId, isNew: false, placement: null, caret, initialFiles: [], ...options }
  setState({ tab: 'notes', view: next, panel: null, gearOpen: false })
  void api.setSession(noteId)
}

/** The note that is open, as the one behind the next (`noteId`, which is then not behind itself). */
function behindNow(noteId: string): NoteBehind | null {
  const { view } = getState()
  if (view.mode !== 'note') return null
  const without = (from: NoteBehind | null): NoteBehind | null => from && (from.noteId === noteId ? without(from.behind) : { ...from, behind: without(from.behind) })
  return without({ noteId: view.noteId, caret: activeEditor?.caret() ?? null, behind: view.behind ?? null })
}

/**
 * Open a note from anywhere but the board (Find, a trade, Q). The note he was in is saved and is
 * behind this one: leaving this one goes back to it.
 */
export async function goToNote(noteId: string, caret: CaretHint | null = null): Promise<void> {
  const { view, notes } = getState()
  if (!notes[noteId] || restoring) return
  if (view.mode === 'board' || view.noteId === noteId) return openNote(noteId, caret)
  const behind = behindNow(noteId)
  if (await closeNote()) openNote(noteId, caret, { behind })
}

/** Called by the saver whenever the open note has been written. */
export function noteSaved(note: Note, layout: BoardLayout | null): void {
  setState((s) => ({
    notes: { ...s.notes, [note.id]: note },
    layout: layout ?? s.layout,
    view: s.view.mode === 'note' && s.view.noteId === note.id && s.view.isNew ? { ...s.view, isNew: false } : s.view,
    // He wrote since: Ctrl+Z on the board no longer moves or ticks what he did before that. What he deleted still comes back.
    undo: s.undo.some((u) => u.kind !== 'trash') ? s.undo.filter((u) => u.kind === 'trash') : s.undo
  }))
}

/**
 * Back / Log note / Ctrl+Enter / Esc. Writes pending edits first. If that write fails the
 * editor stays open with the text intact; nothing is discarded. Then the note he came from
 * (`goToNote`), or the board.
 */
let returning: Promise<boolean> | null = null

export function leaveNote(): Promise<boolean> {
  return leaving(true)
}

/** The same, to the board whatever he came from: something else is about to show. */
export function closeNote(): Promise<boolean> {
  return leaving(false)
}

function leaving(back: boolean): Promise<boolean> {
  // Back, Log note, Ctrl+Enter and Esc can arrive together; they share one return.
  returning ??= leaveOpenNote(back).finally(() => {
    returning = null
  })
  return returning
}

/** Everything the open note still waits for goes into it, and it is written. False: it could not be, and he was told. */
async function settleNote(): Promise<boolean> {
  if (getState().view.mode !== 'note') return true
  // The caret is where he sees it, also when he pressed an arrow a moment before.
  activeEditor?.captureSelection()
  const saver = activeSaver
  // A drawing on its open sheet goes into the note first (it says so itself when it cannot).
  if (!(await finishAll('note'))) return false
  if (saver) {
    // A picture he just pasted goes into the note before it closes.
    await picturesArrived()
    const ok = await saver.flush()
    if (!ok) {
      toast('This note could not be saved yet, so it stays open. Your text is still here.', { kind: 'error', duration: 9000 })
      return false
    }
  }
  return true
}

/**
 * The open note could not be drawn and is about to be drawn again (components/ErrorBoundary.tsx):
 * from what is stored, so what he typed is stored first. What he opened it with (a picture, pasted
 * words) is in it by then and does not go in twice. False: it could not be stored yet.
 */
export async function redrawNote(): Promise<boolean> {
  if (!(await settleNote())) return false
  setState((s) => (s.view.mode === 'note' && s.notes[s.view.noteId] ? { view: { ...s.view, initialFiles: [], pasted: undefined } } : s))
  return true
}

async function leaveOpenNote(back: boolean): Promise<boolean> {
  const { view } = getState()
  if (view.mode !== 'note') return true
  const { noteId } = view
  if (!(await settleNote())) return false
  const note = getState().notes[noteId]
  let spotlightId: string | null = noteId
  if (!note) {
    // A draft that never held anything: nothing was stored, nothing to remove.
    spotlightId = null
  } else if (isNoteEmpty(note)) {
    // Stored once, then emptied again. Remove it; the main process re-checks that it is empty.
    try {
      const result = await api.discardNote(noteId)
      if (result.discarded) {
        setState((s) => {
          const { [noteId]: _gone, ...rest } = s.notes
          return { notes: rest, layout: result.layout, pins: result.pins, trashCount: result.trashCount }
        })
        spotlightId = null
        if (result.trashed) saidTrashed(noteId, 'Moved to Trash')
      }
    } catch (error) {
      reportError('The empty note could not be removed.', error)
    }
  }
  activeSaver = null
  activeEditor = null
  let behind = back ? (view.behind ?? null) : null
  while (behind && !getState().notes[behind.noteId]) behind = behind.behind
  if (behind) {
    setState({ view: { mode: 'note', noteId: behind.noteId, isNew: false, placement: null, caret: behind.caret, initialFiles: [], behind: behind.behind }, recoveredNotice: false })
  } else {
    setState({ view: { mode: 'board' }, recoveredNotice: false, spotlight: spotlightId ? { noteId: spotlightId, token: ++spotlightCounter } : null })
  }
  void api.setSession(behind && getState().tab === 'notes' ? behind.noteId : null)
  return true
}

/** Scroll the board to a note and outline it briefly. Leaves the editor first if needed, with the way back to it. `find`: what he looked for (Board.tsx). */
export async function revealNote(noteId: string, find?: readonly Term[]): Promise<void> {
  if (!getState().notes[noteId] || restoring) return
  const from = behindNow(noteId)
  if (!(await closeNote())) return
  setState({ tab: 'notes', panel: null, gearOpen: false, spotlight: { noteId, token: ++spotlightCounter, find, behind: from } })
  if (from && getState().notes[from.noteId]) toast(`Saved "${noteLabelOf(from.noteId)}"`, { action: { label: 'Back to it', run: () => (getState().view.mode === 'board' ? openNote(from.noteId, from.caret, { behind: from.behind }) : void goToNote(from.noteId, from.caret)) } })
}

/**
 * Write whatever is pending. Used before the window hides, the app quits, or a backup runs.
 * Resolves false when the note being edited, or anything a registered flusher holds (the
 * trade journal), could not be written. `last`: the app is about to end, so a field he is still
 * in (a price, a tag) is done with; before that it is his, and only looked away from.
 */
export async function flushAll(last = false): Promise<boolean> {
  let saved = true
  if (last) {
    finishOpenFields()
    saved = await finishAll('end')
  }
  try {
    await picturesArrived()
    if (activeSaver && !(await activeSaver.flush())) saved = false
    await layoutChain
  } catch {
    saved = false
  }
  // Every flusher runs, also after a failure: one thing that cannot be written must not keep the rest unwritten.
  const results = await Promise.all([...flushers].map((flush) => flush().catch(() => false)))
  if (results.includes(false)) saved = false
  // An opacity picked with the wheel or the keys a moment ago is not stored yet either.
  await commitOpacity()
  return saved
}

// ---------------------------------------------------------------- layout

let layoutChain: Promise<void> = Promise.resolve()

function persistLayout(layout: BoardLayout): void {
  // Layout writes are queued so they reach the main process in the order they happened.
  layoutChain = layoutChain.then(async () => {
    try {
      const stored = await api.saveLayout(layout)
      // The main process may have repaired the layout; adopt its version if ours is still current.
      if (stored && layoutsEqual(getState().layout, layout)) setState({ layout: stored })
    } catch (error) {
      reportError('The new arrangement could not be saved.', error)
    }
  })
}

function pushUndo(entry: UndoEntry): void {
  setState((s) => ({ undo: [...s.undo.slice(-(MAX_UNDO - 1)), entry] }))
}

/** Replace the board layout, animating notes to their new places. */
export function applyLayout(next: BoardLayout, options: { undoLabel?: string; movedNoteId?: string; follow?: boolean; toast?: number } = {}): void {
  const before = getState().layout
  if (layoutsEqual(before, next)) return
  captureBoardPositions(options.follow ? options.movedNoteId : null)
  if (options.undoLabel) {
    const noteId = options.movedNoteId ?? null
    pushUndo({ kind: 'layout', before, after: next, noteId, anchor: noteId ? anchorOf(before, noteId) : null, label: options.undoLabel, toast: options.toast })
  }
  setState({ layout: next })
  persistLayout(next)
}

/** Drop a dragged note at `placement` (interpreted against the board without that note). */
export function dropNote(noteId: string, placement: Placement): void {
  const next = moveNote(getState().layout, noteId, placement, newId)
  if (layoutsEqual(next, getState().layout)) return
  const said = toast('Note moved', { action: { label: 'Undo', run: () => void undoLast(said) }, duration: 5000 })
  applyLayout(next, { undoLabel: 'Move', movedNoteId: noteId, toast: said })
  announce(`Moved "${noteLabelOf(noteId)}" to ${describePosition(next, noteId)}.`)
}

/** Alt+Arrow on a focused note, or the Move items in its menu. */
export function moveNoteByKeyboard(noteId: string, direction: MoveDirection): void {
  const next = keyboardMove(getState().layout, noteId, direction, newId)
  if (!next) {
    announce(`Cannot move ${direction} from here.`)
    return
  }
  applyLayout(next, { undoLabel: 'Move', movedNoteId: noteId, follow: true })
  announce(`Moved to ${describePosition(next, noteId)}.`)
}

/** Take back what he did last on the board; `said`: the step that toast spoke of. */
export async function undoLast(said?: number): Promise<void> {
  const state = getState()
  const entry = said === undefined ? state.undo.at(-1) : state.undo.find((step) => step.toast === said)
  if (!entry) return
  setState({ undo: state.undo.filter((step) => step !== entry) })
  if (entry.toast !== undefined) dismissToast(entry.toast)
  if (entry.kind === 'layout') {
    // If the board is exactly as the move left it, restore the earlier arrangement as it was.
    // If anything has changed since (a note written, deleted or recovered), only the moved
    // note goes back, next to its old neighbours; every other note stays where it is now.
    const current = state.layout
    let target = entry.before
    if (!layoutsEqual(current, entry.after)) {
      target = entry.noteId && entry.anchor && findNote(current, entry.noteId) ? placeByAnchor(current, entry.noteId, entry.anchor, newId) : current
    }
    captureBoardPositions()
    setState({ layout: target })
    persistLayout(target)
  } else if (entry.kind === 'change') {
    if (!state.notes[entry.noteId]) return
    entry.back()
  } else {
    return restoreNote(entry.noteId)
  }
  // Said in one line: what it took back may be outside what he sees.
  toast(`${entry.label} undone`, { duration: 2500 })
  announce(`${entry.label} undone.`)
}

// ---------------------------------------------------------------- note actions on the board

function noteLabelOf(noteId: string): string {
  const note = getState().notes[noteId]
  return note ? noteLabel(note, 40) : 'note'
}

function applyLayoutResult(result: { layout: BoardLayout; pins: string[]; trashCount: number }): void {
  captureBoardPositions()
  setState({ layout: result.layout, pins: result.pins, trashCount: result.trashCount })
}

function saidTrashed(noteId: string, words: string): void {
  const said = toast(words, { action: { label: 'Undo', run: () => void restoreNote(noteId) } })
  pushUndo({ kind: 'trash', noteId, label: 'Delete', toast: said })
  announce(`${words}.`)
}

export async function trashNote(noteId: string): Promise<void> {
  const note = getState().notes[noteId]
  if (!note) return
  try {
    const result = await api.trashNote(noteId)
    setState((s) => {
      const { [noteId]: _gone, ...rest } = s.notes
      return { notes: rest }
    })
    applyLayoutResult(result)
    saidTrashed(noteId, 'Note moved to Trash')
  } catch (error) {
    reportError('The note could not be moved to Trash.', error)
  }
}

export async function restoreNote(noteId: string): Promise<void> {
  try {
    const result = await api.restoreNote(noteId)
    if (!result) return
    setState((s) => ({ notes: { ...s.notes, [result.note.id]: result.note }, undo: s.undo.filter((u) => !(u.kind === 'trash' && u.noteId === noteId)) }))
    applyLayoutResult(result)
    setState({ spotlight: { noteId, token: ++spotlightCounter } })
    announce('Note restored.')
  } catch (error) {
    reportError('The note could not be restored.', error)
  }
}

/** Delete from Trash for good. The ids may name notes, journal entries or both. */
export async function purgeNotes(ids: string[] | 'all'): Promise<void> {
  try {
    const result = await api.purge(ids)
    setState((s) => ({
      layout: result.layout,
      pins: result.pins,
      trashCount: result.trashCount,
      undo: s.undo.filter((u) => u.kind !== 'trash' || (ids !== 'all' && !ids.includes(u.noteId)))
    }))
    // An entry that is gone for good can no longer be brought back by the journal's Undo.
    journalModule?.entriesPurged(ids)
  } catch (error) {
    reportError('Trash could not be emptied.', error)
  }
}

/** Restore a journal entry from the Trash panel. */
export async function restoreTrashedEntry(entryId: string): Promise<void> {
  await (await journal()).restoreEntry(entryId)
}

/**
 * Save a change to a stored note outside its editor's words (checklist tick, collapse, the q
 * switch). Resolves false when nothing was saved (the change is then taken back).
 */
async function patchNote(noteId: string, patch: { content?: Note['content']; collapsed?: boolean; q?: QMark }): Promise<boolean> {
  const note = getState().notes[noteId]
  if (!note) return false
  // Show the change immediately; roll back if the write fails. The q switch lives in extra.q.
  const { q, ...fields } = patch
  const shown: Note = { ...note, ...fields, ...(q ? { extra: setQ(note, q.on, q.at) } : {}) }
  setState((s) => ({ notes: { ...s.notes, [noteId]: shown } }))
  try {
    let result = await api.saveNote({ id: noteId, expectedRevision: note.revision, ...patch })
    if (!result.ok && result.reason === 'stale') {
      const { current } = result
      // Words that came from his other computer meanwhile stay: only the tick goes on top.
      const words = patch.content && !sameWords(note, current) ? { content: (await mergingReady()).wordsTogether(note, { ...note, content: patch.content }, current).content } : {}
      result = await api.saveNote({ id: noteId, expectedRevision: current.revision, ...patch, ...words })
    }
    if (!result.ok) throw new Error('The note changed elsewhere.')
    const saved = result.note
    setState((s) => ({ notes: { ...s.notes, [noteId]: saved } }))
    return true
  } catch (error) {
    setState((s) => ({ notes: { ...s.notes, [noteId]: note } }))
    reportError('That change could not be saved.', error)
    return false
  }
}

export function toggleTask(noteId: string, taskIndex: number, checked: boolean): void {
  const tick = (on: boolean): void => {
    const note = getState().notes[noteId]
    if (note) void patchNote(noteId, { content: setTaskChecked(note.content, taskIndex, on) })
  }
  pushUndo({ kind: 'change', noteId, label: 'Tick', back: () => tick(!checked) })
  tick(checked)
}

export function setCollapsed(noteId: string, collapsed: boolean): void {
  const fold = (on: boolean): void => {
    captureBoardPositions()
    void patchNote(noteId, { collapsed: on })
  }
  pushUndo({ kind: 'change', noteId, label: collapsed ? 'Collapse' : 'Expand', back: () => fold(!collapsed) })
  fold(collapsed)
}

/**
 * Store the q switch of a stored note (shared/qSwitch.ts): only the switch is sent, never the
 * words, with the revision it is based on (a stale save is tried again on top of the stored
 * note). Resolves false when it could not be saved; it is then taken back and he is told.
 */
export function saveNoteQ(noteId: string, mark: QMark): Promise<boolean> {
  return patchNote(noteId, { q: mark })
}

/** The q switch flipped from the board (the card's menu). An open note flips it at its top. */
export function setNoteQ(noteId: string, on: boolean): void {
  const flip = (to: boolean): void => void saveNoteQ(noteId, { on: to, at: Math.trunc(appNow()) })
  pushUndo({ kind: 'change', noteId, label: 'q switch', back: () => flip(!on) })
  flip(on)
  announce(on ? 'q keeps this note in its logs.' : 'q leaves this note alone.')
}

// ---------------------------------------------------------------- pins

async function savePins(next: string[]): Promise<void> {
  const before = getState().pins
  setState({ pins: next })
  try {
    setState({ pins: await api.setPins(next) })
  } catch (error) {
    setState({ pins: before })
    reportError('Pinned notes could not be updated.', error)
  }
}

/** Pinning adds a reference to the pinned index; the note itself does not move. */
export function togglePin(noteId: string): void {
  const pins = getState().pins
  const pinned = pins.includes(noteId)
  // Taken back to its own place in the list, whatever else was pinned since.
  const back = (): void => {
    const without = getState().pins.filter((id) => id !== noteId)
    if (pinned) without.splice(pins.indexOf(noteId), 0, noteId)
    void savePins(without)
  }
  pushUndo({ kind: 'change', noteId, label: pinned ? 'Unpin' : 'Pin', back })
  void savePins(pinned ? pins.filter((id) => id !== noteId) : [...pins, noteId])
  announce(pinned ? 'Unpinned.' : 'Pinned.')
}

export function reorderPins(next: string[]): void {
  void savePins(next)
}

// ---------------------------------------------------------------- preferences & window

export async function updatePreferences(patch: Partial<Preferences>): Promise<void> {
  const before = getState().prefs
  setState({ prefs: { ...before, ...patch } })
  try {
    setState({ prefs: await api.setPreferences(patch) })
  } catch (error) {
    setState({ prefs: before })
    reportError('That setting could not be saved.', error)
  }
}

export function isOnBoard(noteId: string): boolean {
  return findNote(getState().layout, noteId) !== null
}

// ---------------------------------------------------------------- window opacity
//
// While the user adjusts the opacity, the window shows the value as it is (a preview that
// wins over "solid while I use it", which would otherwise hide what they are adjusting), and
// the value is stored once they stop. The value being adjusted lives here rather than in the
// store, so a slider moving once a frame re-renders only the controls that show it.

/** How long the window keeps showing a newly adjusted value before "solid while I use it" applies again. */
const OPACITY_HOLD_MS = 1500
/** A value adjusted with keys or the wheel is stored once adjusting pauses this long. */
const OPACITY_COMMIT_MS = 450

export interface OpacityLive {
  /** A value being adjusted that is not stored yet; null when the stored preference is current. */
  draft: number | null
  /** Counts quick adjustments (wheel, shortcut), so the title bar can briefly show the new value. */
  flash: number
}

let opacityLive: OpacityLive = { draft: null, flash: 0 }
const opacityListeners = new Set<() => void>()
/** Open controls (the title bar popover) and drags in progress; while any, the window previews. */
let opacityControls = 0
let opacityHold: number | null = null
let opacityCommit: number | null = null
let opacityFrame: number | null = null
/** The preview the main process was last given; null when there is none. */
let opacitySent: number | null = null

function setOpacityLive(next: OpacityLive): void {
  opacityLive = next
  for (const listener of opacityListeners) listener()
}

/** For useSyncExternalStore. */
export function subscribeOpacity(listener: () => void): () => void {
  opacityListeners.add(listener)
  return () => {
    opacityListeners.delete(listener)
  }
}

export function getOpacityLive(): OpacityLive {
  return opacityLive
}

/** The opacity the controls show: the value being adjusted, or else the stored one. */
export function shownOpacity(): number {
  return opacityLive.draft ?? getState().prefs.windowOpacity
}

function opacityPreviewing(): boolean {
  return opacityControls > 0 || opacityHold !== null
}

/** Tell the main process what the window should show: at most once a frame while it changes. */
function syncOpacityPreview(): void {
  if (!opacityPreviewing()) {
    // The end is sent at once: a frame callback does not run while the window is hidden.
    if (opacityFrame !== null) {
      cancelAnimationFrame(opacityFrame)
      opacityFrame = null
    }
    if (opacitySent !== null) {
      opacitySent = null
      api.previewOpacity(null)
    }
    return
  }
  if (opacityFrame !== null) return
  opacityFrame = requestAnimationFrame(() => {
    opacityFrame = null
    const value = opacityPreviewing() ? shownOpacity() : null
    if (value === opacitySent) return
    opacitySent = value
    api.previewOpacity(value)
  })
}

/** Keep showing the adjusted value for a moment after the last change. */
function holdOpacityPreview(): void {
  if (opacityHold !== null) window.clearTimeout(opacityHold)
  opacityHold = window.setTimeout(() => {
    opacityHold = null
    syncOpacityPreview()
  }, OPACITY_HOLD_MS)
}

function cancelOpacityCommit(): void {
  if (opacityCommit === null) return
  window.clearTimeout(opacityCommit)
  opacityCommit = null
}

/**
 * A control that adjusts the opacity opened (the title bar popover) or a drag began. Until
 * the returned function is called, the window shows the value as it is; after that, for a
 * moment more, and the value is stored.
 */
export function beginOpacityAdjust(): () => void {
  opacityControls++
  if (opacityHold !== null) {
    window.clearTimeout(opacityHold)
    opacityHold = null
  }
  syncOpacityPreview()
  let ended = false
  return () => {
    if (ended) return
    ended = true
    opacityControls = Math.max(0, opacityControls - 1)
    if (opacityControls === 0) holdOpacityPreview()
    void commitOpacity()
  }
}

/**
 * Show `value` now. `store` says when it is stored: 'now' (a preset), 'soon' once adjusting
 * pauses (arrow keys, wheel, shortcut), or 'later', by the caller (a drag stores on release).
 */
export function adjustOpacity(value: number, store: 'now' | 'soon' | 'later', options: { flash?: boolean } = {}): void {
  const next = clampOpacity(value)
  if (next !== opacityLive.draft || options.flash) setOpacityLive({ draft: next, flash: opacityLive.flash + (options.flash ? 1 : 0) })
  if (opacityControls === 0) holdOpacityPreview()
  syncOpacityPreview()
  cancelOpacityCommit()
  if (store === 'now') void commitOpacity()
  else if (store === 'soon') {
    opacityCommit = window.setTimeout(() => {
      opacityCommit = null
      void commitOpacity()
    }, OPACITY_COMMIT_MS)
  }
}

/** Store the value being adjusted, if there is one. */
export async function commitOpacity(): Promise<void> {
  cancelOpacityCommit()
  const value = opacityLive.draft
  if (value === null) return
  if (value !== getState().prefs.windowOpacity) await updatePreferences({ windowOpacity: value })
  // Adjusting may have carried on in the meantime: only a value that is now stored stops being a draft.
  if (opacityLive.draft === value && opacityCommit === null) setOpacityLive({ ...opacityLive, draft: null })
}

/** The wheel over the title bar icon, or the keyboard shortcut: whole 5 % steps (+ more solid). */
export function stepWindowOpacity(steps: number, source: 'wheel' | 'shortcut'): void {
  if (steps === 0) return
  const next = stepOpacity(shownOpacity(), steps)
  adjustOpacity(next, 'soon', { flash: true })
  if (source === 'shortcut') announce(`Window opacity ${formatOpacity(next)}`)
}

/** Briefly show the opacity under the title bar icon (after the see-through hotkey changed it). */
export function flashOpacityReadout(): void {
  setOpacityLive({ ...opacityLive, flash: opacityLive.flash + 1 })
}

export function setSolidWhileInUse(on: boolean): void {
  void updatePreferences({ opacitySolidOnHover: on })
}

/**
 * The stored opacity can change outside these controls (the tray menu). While the window is
 * showing a preview and nothing is being adjusted, the preview follows it, so the window shows
 * what the open control says.
 */
export function followStoredOpacity(): () => void {
  return useStore.subscribe((state, previous) => {
    if (state.prefs.windowOpacity !== previous.prefs.windowOpacity && opacityLive.draft === null && opacityPreviewing()) syncOpacityPreview()
  })
}

/**
 * Tell the main process when the pointer comes onto the page and leaves it ("solid while I
 * use it"). Chromium sends these to a window that does not have the keyboard too. Every event
 * is passed on, so the main process can never be left believing a stale state.
 */
export function trackPointerForOpacity(): () => void {
  const root = document.documentElement
  const enter = (): void => api.reportPointer(true)
  const leave = (): void => api.reportPointer(false)
  root.addEventListener('mouseenter', enter)
  root.addEventListener('mouseleave', leave)
  // The pointer may already be over the window when it loads.
  if (root.matches(':hover')) enter()
  return () => {
    root.removeEventListener('mouseenter', enter)
    root.removeEventListener('mouseleave', leave)
  }
}
