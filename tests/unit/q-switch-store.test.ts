/**
 * The q switch is kept with the note (Contract A): in extra.q, through the note's own save and
 * its revision rule, so it survives a restart, a backup and a merge. Flipping it is not an edit:
 * his words, the Edited stamp and the rest of extra (a session log's date) stay as they were.
 */
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { qMarkOf, qReads, type QMark } from '@shared/qSwitch'
import type { CreateNoteInput, ImportResult, Note, SaveNoteInput } from '@shared/types'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { NotesDb } from '../../src/main/store/db'
import { Library } from '../../src/main/store/library'
import { getState, setState } from '../../src/renderer/src/state/store'
import { sessionLogOf } from '../../src/renderer/src/trades/sessionLogs'
import { cleanupTempDirs, tempDir, text } from './helpers'

afterEach(cleanupTempDirs)

const id = (n: number): string => `note-${String(n).padStart(8, '0')}`
const atEnd = { kind: 'row' as const, index: 9999 }
const APP = { appVersion: '0.0.0-test' }
const AT = Date.UTC(2026, 10, 16, 16, 5)

describe('the database keeps the switch in extra.q', () => {
  it('a save with the switch stores it, keeps the session log’s date, and is not an edit', () => {
    let clock = 1000
    const db = new NotesDb(join(tempDir(), 'n.db'), { now: () => clock })
    db.createNote({ id: id(1), title: 'Session log · Mon 16 Nov', content: text('09:31 — swept the London low'), tags: [], placement: atEnd }, { sessionLog: '2026-11-16' })
    clock = 5000
    const result = db.saveNote({ id: id(1), expectedRevision: 1, q: { on: false, at: AT } })
    expect(result.ok).toBe(true)
    const saved = (result as { ok: true; note: Note }).note
    expect(saved.extra).toEqual({ sessionLog: '2026-11-16', q: { on: false, at: AT } })
    expect(saved).toMatchObject({ revision: 2, updatedAt: 1000, title: 'Session log · Mon 16 Nov', plainText: '09:31 — swept the London low' })
    expect(qReads(saved)).toBe(false)
    db.close()
  })

  it('a save without the switch leaves extra alone', () => {
    const db = new NotesDb(join(tempDir(), 'n.db'))
    db.createNote({ id: id(1), title: 'Order block lecture notes', content: text('judas swing'), tags: [], placement: atEnd })
    db.saveNote({ id: id(1), expectedRevision: 1, q: { on: true, at: AT } })
    const result = db.saveNote({ id: id(1), expectedRevision: 2, content: text('judas swing at the open') })
    expect(result.ok && result.note.extra).toEqual({ q: { on: true, at: AT } })
    db.close()
  })

  it('a stale flip is refused like a stale edit, and changes nothing', () => {
    const db = new NotesDb(join(tempDir(), 'n.db'))
    db.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES'), tags: [], placement: atEnd })
    expect(db.saveNote({ id: id(1), expectedRevision: 1, content: text('long MES off the sweep') }).ok).toBe(true)
    const stale = db.saveNote({ id: id(1), expectedRevision: 1, q: { on: false, at: AT } })
    expect(stale).toMatchObject({ ok: false, reason: 'stale' })
    expect(db.getNote(id(1))!.extra).toEqual({})
    expect(db.saveNote({ id: id(99), expectedRevision: 1, q: { on: false, at: AT } })).toEqual({ ok: false, reason: 'missing' })
    db.close()
  })

  it('a draft flipped before it was first written is created with the switch', () => {
    const db = new NotesDb(join(tempDir(), 'n.db'))
    const input: CreateNoteInput = { id: id(1), title: 'Order block lecture notes', content: text('judas swing'), tags: [], placement: atEnd, q: { on: true, at: AT } }
    expect(db.createNote(input).note.extra).toEqual({ q: { on: true, at: AT } })
    db.close()
  })

  it('survives a restart', () => {
    const dir = tempDir()
    let lib = new Library(dir)
    lib.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES'), tags: [], placement: atEnd })
    lib.saveNote({ id: id(1), expectedRevision: 1, q: { on: false, at: AT } })
    lib.close()
    lib = new Library(dir)
    const [stored] = lib.listLive()
    expect(stored!.extra).toEqual({ q: { on: false, at: AT } })
    expect(qReads(stored!)).toBe(false)
    lib.close()
  })
})

describe('backup and merge keep the switch', () => {
  async function backupOf(): Promise<string> {
    const source = new Library(tempDir())
    source.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES'), tags: [], placement: atEnd })
    source.createNote({ id: id(2), title: 'Order block lecture notes', content: text('judas swing'), tags: [], placement: atEnd })
    source.saveNote({ id: id(1), expectedRevision: 1, q: { on: false, at: AT } })
    source.saveNote({ id: id(2), expectedRevision: 1, q: { on: true, at: AT + 1 } })
    const file = join(tempDir(), 'q.tnbackup')
    await exportBackup(source, file, APP.appVersion)
    source.close()
    return file
  }

  const switches = (lib: Library): Record<string, unknown> => Object.fromEntries(lib.listLive().map((note) => [note.title, note.extra.q ?? null]))

  it('a restore brings each note back with its switch', async () => {
    const file = await backupOf()
    const target = new Library(tempDir())
    const reader = await BackupReader.open(file)
    await importBackup(target, reader, 'replace', APP)
    reader.close()
    expect(switches(target)).toEqual({ '11/16 Trade notes': { on: false, at: AT }, 'Order block lecture notes': { on: true, at: AT + 1 } })
    target.close()
  })

  it('a merge brings new notes in with their switch, and leaves the switch of a note he has here alone', async () => {
    const file = await backupOf()
    const target = new Library(tempDir())
    // The same note, same words, switched the other way here: it is skipped, and his choice here stays.
    target.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES'), tags: [], placement: atEnd })
    target.saveNote({ id: id(1), expectedRevision: 1, q: { on: true, at: AT + 9 } })
    const reader = await BackupReader.open(file)
    const result = await importBackup(target, reader, 'merge', APP)
    reader.close()
    expect(result).toMatchObject({ added: 1, skipped: 1, copied: 0 })
    expect(switches(target)).toEqual({ '11/16 Trade notes': { on: true, at: AT + 9 }, 'Order block lecture notes': { on: true, at: AT + 1 } })
    target.close()
  })
})

describe('a merge keeps his later switch for a note that is both here and in the backup', () => {
  async function merge(target: Library, file: string): Promise<ImportResult> {
    const reader = await BackupReader.open(file)
    try {
      return await importBackup(target, reader, 'merge', APP)
    } finally {
      reader.close()
    }
  }

  /** A backup of a library that `fill` writes. */
  async function backupOf(fill: (source: Library) => void): Promise<string> {
    const source = new Library(tempDir())
    fill(source)
    const file = join(tempDir(), 'q.tnbackup')
    await exportBackup(source, file, APP.appVersion)
    source.close()
    return file
  }

  const byText = (lib: Library): Record<string, Note> => Object.fromEntries(lib.listLive().map((note) => [note.plainText, note]))

  it('an older copy of a session log he switched off comes in off: Monday’s page and its trades stay without it', async () => {
    const lib = new Library(tempDir())
    lib.db.createNote({ id: id(1), title: 'Session log · Mon 16 Nov', content: text('09:31 — swept the London low'), tags: [], placement: atEnd }, { sessionLog: '2026-11-16' })
    // Last night's backup, then a line rewritten and a new one, then he switches the log off.
    const file = join(tempDir(), 'nightly.tnbackup')
    await exportBackup(lib, file, APP.appVersion)
    expect(lib.saveNote({ id: id(1), expectedRevision: 1, content: text('09:31 — took the London low\n10:02 — out early, tilted') }).ok).toBe(true)
    expect(lib.saveNote({ id: id(1), expectedRevision: 2, q: { on: false, at: AT } }).ok).toBe(true)

    expect(await merge(lib, file)).toMatchObject({ added: 0, skipped: 0, copied: 1 })
    const notes = lib.listLive()
    expect(notes).toHaveLength(2)
    for (const note of notes) {
      expect(note.extra).toEqual({ sessionLog: '2026-11-16', q: { on: false, at: AT } })
      expect(qReads(note)).toBe(false)
    }
    // The day page and the trade page find no log for Monday: neither the note nor its copy.
    setState({ notes: Object.fromEntries(notes.map((note) => [note.id, note])) })
    expect(sessionLogOf('2026-11-16')).toBeNull()
    lib.close()
  })

  it('an older copy of any note he switched off here comes in off too', async () => {
    const lib = new Library(tempDir())
    lib.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
    const file = join(tempDir(), 'nightly.tnbackup')
    await exportBackup(lib, file, APP.appVersion)
    lib.saveNote({ id: id(1), expectedRevision: 1, content: text('long MES off the low, then the words he keeps to himself') })
    lib.saveNote({ id: id(1), expectedRevision: 2, q: { on: false, at: AT } })

    expect(await merge(lib, file)).toMatchObject({ copied: 1 })
    const notes = byText(lib)
    expect(qMarkOf(notes['long MES off the sweep']!)).toEqual({ on: false, at: AT })
    expect(qMarkOf(notes['long MES off the low, then the words he keeps to himself']!)).toEqual({ on: false, at: AT })
    lib.close()
  })

  it('his "off" in the backup reaches the same note here, which he never switched; it is not an edit', async () => {
    const file = await backupOf((source) => {
      source.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
      source.saveNote({ id: id(1), expectedRevision: 1, q: { on: false, at: AT } })
    })
    const target = new Library(tempDir())
    target.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
    const [before] = target.listLive()
    expect(qReads(before!)).toBe(true)

    expect(await merge(target, file)).toMatchObject({ added: 0, skipped: 1, copied: 0 })
    const [after] = target.listLive()
    expect(after!.extra).toEqual({ q: { on: false, at: AT } })
    expect(qReads(after!)).toBe(false)
    // His words and the Edited stamp stay; the revision moves on, so an open copy saves on top of it.
    expect({ ...after!, extra: {}, revision: 0 }).toEqual({ ...before!, extra: {}, revision: 0 })
    expect(after!.revision).toBe(before!.revision + 1)
    target.close()
  })

  it('of two settings, the later one holds; set at the same time, off', async () => {
    const cases: Array<{ here: QMark; backup: QMark; kept: QMark }> = [
      { here: { on: true, at: AT }, backup: { on: false, at: AT + 5 }, kept: { on: false, at: AT + 5 } },
      { here: { on: false, at: AT + 5 }, backup: { on: true, at: AT }, kept: { on: false, at: AT + 5 } },
      { here: { on: false, at: AT }, backup: { on: true, at: AT + 5 }, kept: { on: true, at: AT + 5 } },
      { here: { on: true, at: AT }, backup: { on: false, at: AT }, kept: { on: false, at: AT } }
    ]
    for (const { here, backup, kept } of cases) {
      const file = await backupOf((source) => {
        source.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
        source.saveNote({ id: id(1), expectedRevision: 1, q: backup })
      })
      const target = new Library(tempDir())
      target.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
      target.saveNote({ id: id(1), expectedRevision: 1, q: here })
      await merge(target, file)
      expect(qMarkOf(target.listLive()[0]!), JSON.stringify({ here, backup })).toEqual(kept)
      target.close()
    }
  })

  it('his "on" in the backup reaches the note here too; with no setting on either side, nothing is stored', async () => {
    const file = await backupOf((source) => {
      source.createNote({ id: id(1), title: 'Order block lecture notes', content: text('judas swing'), tags: [], placement: atEnd })
      source.createNote({ id: id(2), title: '11/16 Trade notes', content: text('long MES, older words'), tags: [], placement: atEnd })
      source.saveNote({ id: id(1), expectedRevision: 1, q: { on: true, at: AT } })
    })
    const target = new Library(tempDir())
    target.createNote({ id: id(1), title: 'Order block lecture notes', content: text('judas swing'), tags: [], placement: atEnd })
    target.createNote({ id: id(2), title: '11/16 Trade notes', content: text('long MES, newer words'), tags: [], placement: atEnd })

    expect(await merge(target, file)).toMatchObject({ skipped: 1, copied: 1 })
    const notes = byText(target)
    expect(notes['judas swing']!.extra).toEqual({ q: { on: true, at: AT } })
    // Neither side was ever switched: the note and its copy keep following their heading.
    expect(notes['long MES, newer words']!.extra).toEqual({})
    expect(notes['long MES, older words']!.extra).toEqual({})
    expect(qReads(notes['long MES, older words']!)).toBe(true)
    target.close()
  })

  it('a note here in the Trash keeps his later setting, for when he restores it', async () => {
    const file = await backupOf((source) => {
      source.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
      source.saveNote({ id: id(1), expectedRevision: 1, q: { on: false, at: AT } })
    })
    const target = new Library(tempDir())
    target.createNote({ id: id(1), title: '11/16 Trade notes', content: text('long MES off the sweep'), tags: [], placement: atEnd })
    target.trashNote(id(1))
    await merge(target, file)
    expect(target.restoreNote(id(1))).not.toBeNull()
    expect(qMarkOf(target.listLive()[0]!)).toEqual({ on: false, at: AT })
    target.close()
  })
})

// ---------------------------------------------------------------- the window's save paths

vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    createNote: vi.fn(async (input: CreateNoteInput) => ({ note: { id: input.id, revision: 1 }, layout: { rows: [] } })),
    saveNote: vi.fn()
  }
}))
// The window's modules are loaded by path, after their window-only bridge is replaced (node has no DOM).
interface Snapshot {
  title: string | null
  content: Note['content']
  tags: string[]
  q?: QMark
}
interface SaverLike {
  touch(): void
  flush(): Promise<boolean>
  dispose(): void
}
type SaverOptions = { id: string; existing: Note | null; placement: null; read: () => Snapshot; onState: (state: unknown) => void; onSaved: (note: Note, layout: unknown) => void }
const { api } = await vi.importMock<{ api: { createNote: ReturnType<typeof vi.fn>; saveNote: ReturnType<typeof vi.fn> } }>('../../src/renderer/src/lib/api')
const { NoteSaver } = await vi.importActual<{ NoteSaver: new (options: SaverOptions) => SaverLike }>('../../src/renderer/src/state/saver')
const { saveNoteQ, setNoteQ } = await vi.importActual<{ saveNoteQ: (noteId: string, mark: QMark) => Promise<boolean>; setNoteQ: (noteId: string, on: boolean) => void }>('../../src/renderer/src/state/actions')

function storedNote(patch: Partial<Note> = {}): Note {
  return {
    id: id(7),
    kind: 'note',
    title: 'Order block lecture notes',
    content: text('judas swing'),
    plainText: 'judas swing',
    captions: '',
    tags: [],
    collapsed: false,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    revision: 3,
    extra: {},
    ...patch
  }
}

describe('the open note saves the switch with its words (state/saver.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('window', { setTimeout, clearTimeout })
    api.saveNote.mockImplementation(async (input: SaveNoteInput) => ({ ok: true, note: storedNote({ revision: input.expectedRevision + 1 }) }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('a draft keeps the switch until it is first written, then it goes with the note', async () => {
    let snapshot: Snapshot = { title: null, content: { type: 'doc', content: [] }, tags: [], q: { on: true, at: AT } }
    const saver = new NoteSaver({ id: id(8), existing: null, placement: null, read: () => snapshot, onState: () => undefined, onSaved: () => undefined })
    saver.touch()
    expect(await saver.flush()).toBe(true)
    expect(api.createNote).not.toHaveBeenCalled()
    snapshot = { ...snapshot, content: text('Lecture: judas swing') }
    saver.touch()
    expect(await saver.flush()).toBe(true)
    expect(api.createNote).toHaveBeenCalledWith(expect.objectContaining({ id: id(8), q: { on: true, at: AT } }))
    saver.dispose()
  })

  it('a stored note sends the switch with the revision it is based on, and again on top of a newer one', async () => {
    api.saveNote.mockResolvedValueOnce({ ok: false, reason: 'stale', current: storedNote({ revision: 5 }) })
    const saver = new NoteSaver({
      id: id(7),
      existing: storedNote(),
      placement: null,
      read: () => ({ title: 'Order block lecture notes', content: text('judas swing'), tags: [], q: { on: true, at: AT } }),
      onState: () => undefined,
      onSaved: () => undefined
    })
    saver.touch()
    expect(await saver.flush()).toBe(true)
    expect(api.saveNote.mock.calls.map(([input]) => [input.expectedRevision, input.q])).toEqual([
      [3, { on: true, at: AT }],
      [5, { on: true, at: AT }]
    ])
    saver.dispose()
  })

  it('a note he did not flip sends no switch: it keeps following its default', async () => {
    const saver = new NoteSaver({ id: id(7), existing: storedNote(), placement: null, read: () => ({ title: 'Order block lecture notes', content: text('judas swing 2'), tags: [] }), onState: () => undefined, onSaved: () => undefined })
    saver.touch()
    await saver.flush()
    expect(api.saveNote.mock.calls[0]![0]).not.toHaveProperty('q')
    saver.dispose()
  })
})

describe('the board flips a closed note (state/actions.ts setNoteQ)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // The screen-reader line and the error toast are timed with the window's clock.
    vi.stubGlobal('window', { setTimeout, clearTimeout })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows it at once, then stores it through the note’s save', async () => {
    const lecture = storedNote()
    setState({ notes: { [lecture.id]: lecture }, clockOffsetMs: AT - Date.now() })
    let finish: (value: unknown) => void = () => undefined
    api.saveNote.mockImplementationOnce((input: SaveNoteInput) => new Promise((resolve) => (finish = () => resolve({ ok: true, note: storedNote({ revision: input.expectedRevision + 1, extra: { q: input.q } }) }))))
    setNoteQ(lecture.id, true)
    expect(qReads(getState().notes[lecture.id]!)).toBe(true)
    expect(api.saveNote).toHaveBeenCalledTimes(1)
    const sent = api.saveNote.mock.calls[0]![0] as SaveNoteInput
    expect(sent).toMatchObject({ id: lecture.id, expectedRevision: 3, q: { on: true } })
    expect(Math.abs(sent.q!.at - AT)).toBeLessThan(5000)
    // Only the switch is sent: none of his words.
    for (const words of ['content', 'title', 'tags', 'collapsed']) expect(sent).not.toHaveProperty(words)
    finish(null)
    await vi.waitFor(() => expect(getState().notes[lecture.id]!.revision).toBe(4))
    expect(getState().notes[lecture.id]!.content).toEqual(lecture.content)
  })

  it('an open note saves only the switch, on top of a newer revision when the editor saved meanwhile', async () => {
    const trade = storedNote({ title: '11/16 Trade notes', revision: 8 })
    setState({ notes: { [trade.id]: trade } })
    api.saveNote
      .mockResolvedValueOnce({ ok: false, reason: 'stale', current: storedNote({ title: '11/16 Trade notes', revision: 9 }) })
      .mockImplementationOnce(async (input: SaveNoteInput) => ({ ok: true, note: storedNote({ title: '11/16 Trade notes', revision: 10, extra: { q: input.q } }) }))
    expect(await saveNoteQ(trade.id, { on: false, at: AT })).toBe(true)
    expect(api.saveNote.mock.calls.map(([input]) => input)).toEqual([
      { id: trade.id, expectedRevision: 8, q: { on: false, at: AT } },
      { id: trade.id, expectedRevision: 9, q: { on: false, at: AT } }
    ])
    expect(getState().notes[trade.id]).toMatchObject({ revision: 10, extra: { q: { on: false, at: AT } } })
  })

  it('puts it back when the save fails', async () => {
    const trade = storedNote({ title: '11/16 Trade notes' })
    setState({ notes: { [trade.id]: trade }, toasts: [] })
    api.saveNote.mockRejectedValueOnce(new Error('disk full'))
    setNoteQ(trade.id, false)
    expect(qReads(getState().notes[trade.id]!)).toBe(false)
    await vi.waitFor(() => expect(qReads(getState().notes[trade.id]!)).toBe(true))
    expect(getState().notes[trade.id]).toEqual(trade)
    api.saveNote.mockRejectedValueOnce(new Error('disk full'))
    expect(await saveNoteQ(trade.id, { on: false, at: AT })).toBe(false)
    expect(getState().notes[trade.id]).toEqual(trade)
  })
})
