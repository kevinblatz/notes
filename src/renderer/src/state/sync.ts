/**
 * Keeping his computers the same, on the window's side: whether something may come in just now, and
 * what came in put where he sees it. Nothing else moves: the tab, the scroll place, an open menu, the
 * open note's caret and the open trade stay. How it works: docs/SYNC.md.
 */
import { flushSync } from 'react-dom'
import type { ItemKey, SyncApplied, SyncPage, SyncPlace } from '@shared/sync/types'
import type { Note } from '@shared/types'
import { noteLabel } from '@shared/content'
import { layoutsEqual } from '@shared/layout'
import { api } from '../lib/api'
import { picturesCame } from '../lib/latePictures'
import { hold } from '../lib/reveal'
import { useDrawingSession } from '../components/editor/drawingSession'
import { flushAll, isRestoring, journalIfLoaded, layoutStored, openNoteGone, openNoteWaits, openPanel, restoreNote, takeIntoEditor, toast } from './actions'
import { mergingReady } from './merging'
import { pageSettled, replacePageStore, takePageStore } from './pageStore'
import { cleanMessage } from './saver'
import { getState, setState } from './store'

/** He has stopped typing when no key was pressed for this long. */
const QUIET_MS = 3000
const LET_GO_MS = 20_000

let lastKey = -Infinity
let composing = false
let pressed = false
let dragging = false

/** He is in the middle of something: nothing may change under his hands. */
function busy(): boolean {
  const root = document.documentElement
  return (
    performance.now() - lastKey < QUIET_MS ||
    composing ||
    pressed ||
    dragging ||
    root.hasAttribute('data-dragging-note') ||
    root.hasAttribute('data-recording') ||
    isRestoring() ||
    // A backup is open there, or an import here.
    root.hasAttribute('data-backup-open') ||
    journalIfLoaded()?.isImporting() === true
  )
}

/** What may not change just now, though the rest may. */
function inHand(): ItemKey[] {
  const { view, tab } = getState()
  const leave: ItemKey[] = []
  // The sheet lies over a picture at its place in the note.
  if (view.mode === 'note' && useDrawingSession.getState().target) leave.push(`note/${view.noteId}`)
  const journal = journalIfLoaded()
  if (journal) {
    for (const id of journal.notStored()) leave.push(`entry/${id}`)
    const active = document.activeElement
    const writing = tab === 'trades' && active instanceof HTMLElement && (active.isContentEditable || active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement)
    // The day's own fields take in what comes with the caret in them (useSavedField.ts), once he has let go of them a while.
    const letGo = journal.isDayPage() && performance.now() - lastKey > LET_GO_MS
    if (writing && !letGo) for (const id of journal.onPage()) leave.push(`entry/${id}`)
    if (journal.setupOpen()) leave.push('config/all')
  }
  return leave
}

/** Everything he typed is stored, and here is what has to wait. */
async function settle(token: string): Promise<void> {
  let free = !busy()
  if (free) {
    // What cannot be stored is left alone below (`notStored`); an open note that cannot stays as it is.
    const saved = await flushAll().catch(() => false)
    const { view } = getState()
    free = !busy()
    pageSettled()
    api.syncSettled({ token, busy: !free, leave: free ? [...inHand(), ...(!saved && view.mode === 'note' ? [`note/${view.noteId}`] : [])] : [] })
    return
  }
  api.syncSettled({ token, busy: true, leave: [] })
}

/** The card at the top of what he sees of the board, unless he is at its very top. */
function cardInSight(): { scroller: HTMLElement; id: string; top: number } | null {
  const scroller = document.querySelector<HTMLElement>('.board-scroll')
  if (!scroller || scroller.closest('[hidden]') || scroller.scrollTop < 8) return null
  const from = scroller.getBoundingClientRect().top
  for (const card of scroller.querySelectorAll<HTMLElement>('.board > [data-note-id]')) {
    const { top, bottom } = card.getBoundingClientRect()
    if (bottom > from) return { scroller, id: card.dataset.noteId!, top }
  }
  return null
}

async function takeIn(what: SyncApplied): Promise<void> {
  if (what.notes.length > 0 || what.notesGone.length > 0 || what.board || what.pins || what.journal) {
    await Promise.all([layoutStored(), mergingReady()])
    const read = await api.syncRead(what.notes)
    const came = new Map(read.notes.map((note) => [note.id, note]))
    const gone = [...what.notesGone, ...what.notes].filter((id) => !came.has(id))
    const place = cardInSight()
    const { view: before, notes: had } = getState()
    const open = before.mode === 'note' ? had[before.noteId] : undefined
    flushSync(() =>
      setState((s) => {
        const notes = { ...s.notes }
        for (const id of gone) delete notes[id]
        // One he has saved again since it was read is newer.
        for (const [id, note] of came) if ((notes[id]?.revision ?? -1) <= note.revision) notes[id] = note
        return {
          notes,
          layout: layoutsEqual(s.layout, read.layout) ? s.layout : read.layout,
          pins: JSON.stringify(s.pins) === JSON.stringify(read.pins) ? s.pins : read.pins,
          trashCount: read.trashCount,
          // A step that is about a note as it was before does not go over what it says now. What he deleted still comes back.
          undo: s.undo.filter((step) => step.kind === 'trash' || !step.noteId || !(came.has(step.noteId) || gone.includes(step.noteId)))
        }
      })
    )
    const card = place && place.scroller.querySelector<HTMLElement>(`.board > [data-note-id="${CSS.escape(place.id)}"]`)
    if (place && card) hold(place.scroller, card, place.top)

    const { view } = getState()
    if (view.mode === 'note') {
      const note = came.get(view.noteId)
      if (note) takeIntoEditor(note)
      else if (gone.includes(view.noteId)) await openNoteLeft(view.noteId, open)
    }
  }
  if (what.journal) await journalIfLoaded()?.takeInJournal()
  picturesCame()
}

/** The note he has open went to Trash on his other computer. Written on since, it comes back with his words. */
async function openNoteLeft(noteId: string, was: Note | undefined): Promise<void> {
  if (openNoteWaits()) {
    const back = await api.restoreNote(noteId)
    if (back) {
      setState((s) => ({ notes: { ...s.notes, [noteId]: back.note }, layout: back.layout, pins: back.pins, trashCount: back.trashCount }))
      takeIntoEditor(back.note)
      return
    }
    // Deleted for good there: his words of this moment still have their note.
    if (was) {
      const { note, layout } = await api.createNote({ id: noteId, title: was.title, content: was.content, tags: was.tags, placement: { kind: 'row', index: 0 } })
      setState((s) => ({ notes: { ...s.notes, [noteId]: note }, layout }))
      takeIntoEditor(note)
      return
    }
  }
  openNoteGone()
  // He was reading it: a word on where it went.
  const from = getState().sync?.peers ?? []
  const where = from.length === 1 ? `on your ${from[0]!.name}` : 'on your other computer'
  const label = was ? `"${noteLabel(was, 40)}"` : 'The note'
  if ((await api.listTrash()).some((item) => item.id === noteId)) toast(`${label} was moved to Trash ${where}.`, { action: { label: 'Bring it back', run: () => void restoreNote(noteId) }, duration: 9000 })
  else toast(`${label} was deleted ${where}.`, { duration: 9000 })
}

async function takePage({ token, mode, page, gone }: SyncPage): Promise<void> {
  let ok = false
  try {
    ok = await (mode === 'merge' ? takePageStore('merge', page) : replacePageStore(page, gone))
    if (ok) await (await import('../q/notesFile')).openTheirChat(page)
  } catch {
    // Not now: it is asked again.
  }
  api.syncPaged(token, ok)
}

/** One after another, in the order they came. */
let chain: Promise<unknown> = Promise.resolve()
const inTurn = (work: () => Promise<void>): void => {
  chain = chain.then(work).catch((error: unknown) => api.reportError({ where: 'sync', name: 'Error', message: cleanMessage(error), stack: error instanceof Error ? (error.stack ?? '') : '' }))
}

export function startSync(): () => void {
  const onKey = (): void => void (lastKey = performance.now())
  const at = <K extends keyof WindowEventMap>(name: K, run: (event: WindowEventMap[K]) => void): (() => void) => {
    window.addEventListener(name, run, true)
    return () => window.removeEventListener(name, run, true)
  }
  void api.syncState().then((sync) => setState({ sync }), () => undefined)
  const off = [
    at('keydown', onKey),
    // Also what a dictation or the emoji panel puts in, with no key pressed.
    at('input', onKey),
    at('compositionstart', () => (composing = true)),
    at('compositionend', () => (composing = false)),
    at('pointerdown', () => (pressed = true)),
    at('pointerup', () => (pressed = false)),
    at('pointercancel', () => (pressed = false)),
    // Let go outside the window.
    at('pointermove', (event) => event.buttons === 0 && (pressed = false)),
    at('blur', () => (pressed = composing = false)),
    at('dragstart', () => (dragging = true)),
    at('dragend', () => (dragging = false)),
    at('drop', () => (dragging = false)),
    api.on('sync-state', (sync) => setState({ sync })),
    api.on('sync-settle', ({ token }) => inTurn(() => settle(token))),
    api.on('sync-applied', (what) => inTurn(() => takeIn(what))),
    api.on('sync-page', (page) => inTurn(() => takePage(page)))
  ]
  return () => off.forEach((end) => end())
}

// ---------------------------------------------------------------- the panel

export function openSyncPanel(): void {
  openPanel('sync')
  void flushAll()
    .catch(() => false)
    .then(() => api.syncLook())
    .then((sync) => setState({ sync }), () => undefined)
}

/**
 * While the panel is open and nothing is on: the Mac may still be asking him whether the app may use
 * the folder, and the other computer's notes may still be on their way. News comes as 'sync-state'.
 */
export const lookAgain = (): void => void api.syncLook().catch(() => undefined)

/** Null: he picks a folder himself. */
export async function startSyncWith(place: SyncPlace | null): Promise<void> {
  setState({ sync: await api.syncStart(place?.id ?? null) })
}

export async function stopSync(): Promise<void> {
  setState({ sync: await api.syncStop() })
}
