/**
 * The open note and the tabs (state/actions.ts): a look at Trades, News or Q saves the note and
 * leaves it open under the tab; a note opened from Find or a trade has the one he was in behind it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Note } from '@shared/types'

const disk = vi.hoisted(() => ({ session: [] as Array<string | null>, discarded: [] as string[] }))
vi.stubGlobal('window', globalThis)
vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    setSession: async (noteId: string | null) => void disk.session.push(noteId),
    reportUnsaved: () => undefined,
    discardNote: async (noteId: string) => {
      disk.discarded.push(noteId)
      return { discarded: true, trashed: false, layout: { rows: [] }, pins: [], trashCount: 0 }
    }
  }
}))
vi.mock('../../src/renderer/src/lib/flip', () => ({ captureBoardPositions: () => undefined }))
vi.mock('../../src/renderer/src/lib/images', () => ({ picturesArrived: async () => undefined }))
vi.mock('../../src/renderer/src/lib/leaving', () => ({ finishOpenFields: () => undefined }))
vi.mock('../../src/renderer/src/trades/actions', () => ({ ensureJournalLoaded: async () => true }))

const actions = await vi.importActual<{
  closeNote: () => Promise<boolean>
  goToNote: (noteId: string, caret?: unknown) => Promise<void>
  leaveNote: () => Promise<boolean>
  openNote: (noteId: string, caret?: unknown) => void
  revealNote: (noteId: string) => Promise<void>
  setActiveEditor: (handle: unknown) => void
  setActiveSaver: (saver: unknown) => void
  switchTab: (tab: string) => Promise<boolean>
}>('../../src/renderer/src/state/actions')
const { getState, setState } = await import('../../src/renderer/src/state/store')

const note = (id: string, words: string): Note =>
  ({ id, title: null, content: { type: 'doc', content: [{ type: 'paragraph', ...(words ? { content: [{ type: 'text', text: words }] } : {}) }] }, plainText: words, tags: [], revision: 1, collapsed: false, createdAt: 1, updatedAt: 1, deletedAt: null, extra: {} }) as unknown as Note
const caret = (blockIndex: number): { blockIndex: number; textOffset: number } => ({ blockIndex, textOffset: 3 })
/** The editor of the open note, with the caret where the test puts it. */
const editing = (noteId: string, at: unknown, saves = true): void => {
  actions.setActiveEditor({ noteId, caret: () => at, captureSelection: () => undefined })
  actions.setActiveSaver({ flush: async () => saves })
}
const shown = (): string => {
  const { tab, view } = getState()
  return `${tab}: ${view.mode === 'note' ? view.noteId : 'board'}`
}

beforeEach(() => {
  setState({ tab: 'notes', view: { mode: 'board' }, notes: { a: note('a', 'first'), b: note('b', 'second'), c: note('c', 'third'), empty: note('empty', '') }, toasts: [], noteBesideQ: null })
  actions.setActiveEditor(null)
  actions.setActiveSaver(null)
  disk.session.length = 0
  disk.discarded.length = 0
})

describe('a look at another tab', () => {
  it('leaves the note open, and Notes shows it again', async () => {
    actions.openNote('a')
    const open = getState().view
    editing('a', caret(0))
    for (const tab of ['trades', 'news', 'q']) {
      expect(await actions.switchTab(tab)).toBe(true)
      expect(shown()).toBe(`${tab}: a`)
      expect(await actions.switchTab('notes')).toBe(true)
      // The same view: the editor is not made anew, so its caret and undo are what they were.
      expect(getState().view).toBe(open)
    }
    // At the next start after quitting on another tab, the app opens where it always did.
    expect(disk.session).toEqual(['a', null, 'a', null, 'a', null, 'a'])
  })

  it('does not happen when the note cannot be saved', async () => {
    actions.openNote('a')
    editing('a', caret(0), false)
    expect(await actions.switchTab('trades')).toBe(false)
    expect(shown()).toBe('notes: a')
    expect(getState().toasts.at(-1)!.message).toContain('could not be saved yet')
  })

  it('closes a note that was emptied, as leaving it does; a draft with nothing in it yet waits', async () => {
    actions.openNote('empty')
    editing('empty', null)
    expect(await actions.switchTab('trades')).toBe(true)
    expect(shown()).toBe('trades: board')
    expect(disk.discarded).toEqual(['empty'])
    setState({ tab: 'notes', view: { mode: 'note', noteId: 'draft', isNew: true, placement: null, caret: null, initialFiles: [] } })
    expect(await actions.switchTab('trades')).toBe(true)
    expect(shown()).toBe('trades: draft')
  })

  it('Q is told the note he came from, and only when he came from it', async () => {
    actions.openNote('a')
    await actions.switchTab('q')
    expect(getState().noteBesideQ).toBe('a')
    await actions.switchTab('trades')
    await actions.switchTab('q')
    expect(getState().noteBesideQ).toBeNull()
  })
})

describe('the way back', () => {
  it('a note opened from Find has the one he was in behind it, with the caret; leaving goes back one at a time', async () => {
    actions.openNote('a')
    editing('a', caret(4))
    await actions.goToNote('b')
    expect(shown()).toBe('notes: b')
    editing('b', caret(1))
    await actions.goToNote('c', caret(2))
    expect(getState().view).toMatchObject({ noteId: 'c', caret: caret(2) })
    await actions.leaveNote()
    expect(getState().view).toMatchObject({ noteId: 'b', caret: caret(1) })
    await actions.leaveNote()
    expect(getState().view).toMatchObject({ noteId: 'a', caret: caret(4) })
    await actions.leaveNote()
    expect(shown()).toBe('notes: board')
  })

  it('never goes round in a circle, and passes over a note that is gone', async () => {
    actions.openNote('a')
    editing('a', caret(4))
    await actions.goToNote('b')
    editing('b', caret(1))
    await actions.goToNote('a')
    await actions.leaveNote()
    expect(shown()).toBe('notes: b')
    await actions.leaveNote()
    expect(shown()).toBe('notes: board')
    actions.openNote('a')
    await actions.goToNote('b')
    await actions.goToNote('c')
    setState((s) => ({ notes: { a: s.notes.a!, c: s.notes.c! } }))
    await actions.leaveNote()
    expect(shown()).toBe('notes: a')
  })

  it('a link in Trades opens its note over the one that is open under the tab; the same one just shows', async () => {
    actions.openNote('a')
    editing('a', caret(4))
    await actions.switchTab('trades')
    actions.openNote('a')
    expect(shown()).toBe('notes: a')
    await actions.switchTab('trades')
    actions.openNote('b')
    await vi.waitFor(() => expect(shown()).toBe('notes: b'))
    await actions.leaveNote()
    expect(shown()).toBe('notes: a')
    // Clicked on the board under an open note, nothing opens: that one is his.
    actions.openNote('b')
    expect(shown()).toBe('notes: a')
  })

  it('Find that shows a note on the board offers the way back to the one he was in', async () => {
    actions.openNote('a')
    editing('a', caret(4))
    await actions.revealNote('b')
    expect(shown()).toBe('notes: board')
    const toast = getState().toasts.at(-1)!
    expect([toast.message, toast.action?.label]).toEqual(['Saved "first"', 'Back to it'])
    toast.action!.run()
    expect(getState().view).toMatchObject({ noteId: 'a', caret: caret(4) })
    // From the board there is nothing to go back to.
    await actions.closeNote()
    setState({ toasts: [] })
    await actions.revealNote('b')
    expect(getState().toasts).toEqual([])
  })
})
