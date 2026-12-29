/**
 * Where the q switch is obeyed (shared/qSwitch.ts, Contract A): every path that reads a note's
 * words or pictures on its own asks `qReads`, and a note switched off gives it nothing.
 *
 * Two paths read notes with nothing asked: the Trades tab's session-log lookup
 * (trades/sessionLogs.ts), which puts a day's log on that day's page and links it from that
 * day's trades, and Q's reader of his notes (q/notes/collect.ts: his market reads and "what
 * happened between X and Y", tested in q-notes.test.ts). The rest of q reads the journal, its own
 * Memory and the News snapshot, never a note; the paths that do touch a note are his own acts.
 * The guard at the end keeps it so: a new file anywhere in src that reads notes fails here until
 * it is gated or named, with its reason.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setQ } from '@shared/qSwitch'
import { entryFromNote } from '@shared/trades/noteToEntry'
import type { Note } from '@shared/types'
import { entriesIn, itemOf, pictureAt } from '../../src/renderer/src/q/notes/collect'
import { indexSessionLogs, sessionLogOf } from '../../src/renderer/src/trades/sessionLogs'
import { getState, setState } from '../../src/renderer/src/state/store'
import { cleanupTempDirs, tempDir } from './helpers'

const ROOT = resolve(__dirname, '../..')
const doc = (text: string): Note['content'] => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

function note(id: string, patch: Partial<Note> = {}): Note {
  const text = patch.plainText ?? 'Asia swept the highs, waiting for NY.'
  return {
    id,
    kind: 'note',
    title: null,
    content: doc(text),
    plainText: text,
    captions: '',
    tags: [],
    collapsed: false,
    createdAt: Date.UTC(2026, 10, 16, 14, 0),
    updatedAt: Date.UTC(2026, 10, 16, 15, 0),
    deletedAt: null,
    revision: 1,
    extra: {},
    ...patch
  }
}

/** The days the Trades tab finds a session log for, as its Calendar sees them. */
function logDays(): string[] {
  const notes = getState().notes
  indexSessionLogs(notes)
  return ['2026-11-13', '2026-11-16', '2026-11-17'].filter((day) => sessionLogOf(day) !== null)
}

const switched = (n: Note, on: boolean): Note => ({ ...n, revision: n.revision + 1, extra: setQ(n, on, Date.UTC(2026, 10, 16, 16, 0)) })

describe('the session log on the trade page (trades/sessionLogs.ts)', () => {
  const monday = note('log-mon-00000001', { title: 'Session log · Mon 16 Nov', extra: { sessionLog: '2026-11-16' } })
  const friday = note('log-fri-00000001', { title: 'Session log · Fri 13 Nov', extra: { sessionLog: '2026-11-13' } })
  const lecture = note('lecture-00000001', { title: 'Order block lecture notes', plainText: 'Judas swing at the midnight open' })

  beforeEach(() => {
    setState({ notes: { [monday.id]: monday, [friday.id]: friday, [lecture.id]: lecture } })
  })

  it('a session log is on by default: its day finds it', () => {
    expect(logDays()).toEqual(['2026-11-13', '2026-11-16'])
    expect(sessionLogOf('2026-11-16')?.id).toBe(monday.id)
  })

  it('a log switched off gives the day nothing: no page shows it, no trade links it', () => {
    setState((s) => ({ notes: { ...s.notes, [monday.id]: switched(monday, false) } }))
    expect(sessionLogOf('2026-11-16')).toBeNull()
    expect(logDays()).toEqual(['2026-11-13'])
  })

  it('switched on again, it is back at once (nothing was kept while it was off)', () => {
    const off = switched(monday, false)
    setState((s) => ({ notes: { ...s.notes, [monday.id]: off } }))
    expect(sessionLogOf('2026-11-16')).toBeNull()
    setState((s) => ({ notes: { ...s.notes, [monday.id]: switched(off, true) } }))
    expect(sessionLogOf('2026-11-16')?.id).toBe(monday.id)
  })

  it('switching it off changes none of his words', () => {
    const off = switched(monday, false)
    expect({ ...off, extra: {}, revision: 1 }).toEqual({ ...monday, extra: {} })
    expect(off.extra).toEqual({ sessionLog: '2026-11-16', q: { on: false, at: Date.UTC(2026, 10, 16, 16, 0) } })
  })

  it('an ordinary note is never taken for a session log, whatever its switch says', () => {
    const tradeNote = note('trade-note-0001', { title: '11/16 Trade notes', extra: { q: { on: true, at: 1 } } })
    setState((s) => ({ notes: { ...s.notes, [tradeNote.id]: tradeNote, [lecture.id]: switched(lecture, true) } }))
    expect(sessionLogOf('2026-11-16')?.id).toBe(monday.id)
  })

  it('a log in Trash stays out, as before', () => {
    setState((s) => ({ notes: { ...s.notes, [friday.id]: { ...friday, deletedAt: Date.UTC(2026, 10, 14) } } }))
    expect(logDays()).toEqual(['2026-11-16'])
  })
})

describe('a picture and the words under it, for Q (q/notes/collect.ts)', () => {
  it('a note switched off gives neither, also for a line and a picture known from before', () => {
    const made = note('chart-note-00001', { title: '11/16 Trade notes', plainText: 'long off the gap', extra: { q: { on: true, at: 1 } } })
    const his: Note = { ...made, content: { type: 'doc', content: [{ type: 'noteImage', attrs: { attachmentId: 'chart-a', caption: '' } }, ...made.content.content!] } }
    setState({ notes: { [his.id]: his } })
    const [picture, line] = entriesIn(his.id)!
    expect(itemOf(his.id, line!)).toEqual({ pictures: [picture], words: [line] })
    expect(pictureAt(his.id, picture!)).toEqual({ doc: his.content, nth: 0 })
    setState({ notes: { [his.id]: switched(his, false) } })
    expect([entriesIn(his.id), itemOf(his.id, line!), itemOf(his.id, picture!), pictureAt(his.id, picture!)]).toEqual([null, null, null, null])
  })
})

describe('his own acts are not gated', () => {
  it('"Log as a trade" on a note q leaves alone still copies its words and pictures: he asked for it', () => {
    const lecture = note('lecture-00000002', { title: 'Order block lecture notes', plainText: 'Judas swing at the midnight open', extra: { q: { on: false, at: 1 } } })
    const seed = entryFromNote(lecture, { newId: () => 'shot-1' })
    expect(seed.rawText).toBe('Order block lecture notes\nJudas swing at the midnight open')
  })
})

// ---------------------------------------------------------------- the guard

afterEach(cleanupTempDirs)

/**
 * Every file in src that reads notes, and how it keeps the switch:
 *   'gated'              it asks qReads or takes its notes from qNotes;
 *   'his act: …'         he does it on purpose himself, on the note he picks;
 *   'the notes app: …'   the notes app itself, which shows, saves, finds and backs up his notes;
 *   'not his notes: …'   something else called "notes" (note ids, Q's check-ins).
 * A file of q's own is never 'the notes app' (see Q_OWN).
 */
const READERS: Record<string, string> = {
  'src/renderer/src/trades/sessionLogs.ts': 'gated',
  'src/renderer/src/q/notes/collect.ts': 'gated',

  'src/renderer/src/trades/links/EntryLinks.tsx': 'his act: the notes he linked to a trade, and the "Link a note" picker he opens (the day’s session log comes through sessionLogs.ts)',
  'src/renderer/src/trades/links/noteToTrade.ts': 'his act: "Log as a trade" from the note’s own menu',
  'src/shared/trades/noteToEntry.ts': 'his act: what "Log as a trade" copies (called from noteToTrade.ts only)',
  'src/renderer/src/q/QSettings.tsx': 'his act: Memory says of an item he saved that it is a copy of a whole note; nothing of a note is shown, kept or taken from there',

  'src/main/index.ts': 'the notes app: reopens the note he had open',
  'src/main/ipc.ts': 'the notes app: the window’s own copy of his notes, his saves and his Trash',
  'src/main/store/db.ts': 'the notes app: the notes database',
  'src/main/store/library.ts': 'the notes app: the database’s front door, and the session log his hotkeys write to',
  'src/main/store/history.ts': 'the notes app: earlier versions of his notes, for its own Trash and “Earlier versions” in the note’s menu',
  'src/main/store/backup.ts': 'the notes app: his backups, a file he saves and restores on his own PC',
  'src/main/store/upgradeCopy.ts': 'the notes app: the safety copy of his notes database before an update, and its restore; it copies the file and reads no note’s words',
  'src/main/store/notesCheck.ts': 'the notes app: whether the notes file reads through whole, and how many notes are in it',
  'src/main/sync/engine.ts': 'the notes app: carries his notes between his own computers through his own cloud folder, once he has turned that on; no Q reads them there',
  'src/main/sync/items.ts': 'the notes app: a note as it goes to his other computer, and back into the notes file',
  'src/shared/sync/values.ts': 'the notes app: only says what a note is made of when it goes to his other computer',
  'src/main/store/recover.ts': 'the notes app: his notes out of a damaged file and the newest good copy, put back at the start',
  'src/shared/sync/types.ts': 'the notes app: the notes that came from his other computer, on their way to the window',
  'src/renderer/src/state/sync.ts': 'the notes app: shows a note that came from his other computer',
  'src/renderer/src/state/together.ts': 'the notes app: a note he writes in while words from his other computer come into it',
  'src/renderer/src/state/store.ts': 'the notes app: the window’s store of his notes',
  'src/renderer/src/state/actions.ts': 'the notes app: what he does to a note on the board (open, tick, pin, trash, its q switch)',
  'src/renderer/src/state/saver.ts': 'the notes app: saves the note he is writing',
  'src/renderer/src/state/sessionLog.ts': 'the notes app: adds his quick notes and snapshots to the day’s session log',
  'src/renderer/src/components/Board.tsx': 'the notes app: the board',
  'src/renderer/src/components/NoteCard.tsx': 'the notes app: one note on the board',
  'src/renderer/src/components/editor/NoteEditor.tsx': 'the notes app: the open note',
  'src/renderer/src/components/editor/earlierVersions.ts': 'the notes app: “Earlier versions” of the open note, for him to bring back',
  'src/renderer/src/components/editor/extensions.ts': 'the notes app: “Earlier versions” of the open note, for him to bring back',
  'src/renderer/src/components/FindPalette.tsx': 'the notes app: Find, for the words he types into it',
  'src/renderer/src/components/TrashPanel.tsx': 'the notes app: Trash',
  'src/renderer/src/components/BackupPanel.tsx': 'the notes app: a backup he adds or restores, and the notes of it he takes out of Trash',
  'src/shared/content.ts': 'the notes app: a note’s words, pictures and name',
  'src/shared/search.ts': 'the notes app: the word search behind Find',
  'src/shared/qSwitch.ts': 'the notes app: the switch itself, which reads a note’s heading and its setting',

  'src/shared/upgrade.ts': 'not his notes: how many notes a copy holds, for the line that says so',
  'src/renderer/src/state/pageStore.ts': 'not his notes: his study notes per lesson, mirrored into the notes file',
  'src/shared/layout.ts': 'not his notes: the board’s rows, which hold note ids only',
  'src/shared/boardGeometry.ts': 'not his notes: where the board’s rows of note ids sit on screen',
  'src/renderer/src/q/behavior/Behavior.tsx': 'not his notes: Q’s day and trade check-ins, kept under the name notes',
  'src/renderer/src/q/behavior/Editor.tsx': 'not his notes: Q’s check-ins',
  'src/renderer/src/q/behavior/TradeCheckin.tsx': 'not his notes: Q’s check-ins',
  'src/renderer/src/q/behavior/report.ts': 'not his notes: Q’s check-ins',
  'src/renderer/src/q/learn/Classroom.tsx': 'not his notes: the Learn section’s own study notes per lesson, typed there'
}

/** q's own files: they read notes only through the switch, his own acts, or not at all. */
const Q_OWN = [/^src\/renderer\/src\/q\//, /^src\/main\/q[A-Z][^/]*$/, /^src\/preload\/q[A-Z][^/]*$/, /^src\/shared\/q(?!Switch\.ts$)[A-Z][^/]*$/]

/**
 * What reading notes looks like, whatever the names:
 *   - the window's notes: "s.notes", "st.notes", "getState().notes", "x?.notes", "x['notes']",
 *     "const { notes } = getState()", "useStore(({ notes }) => …)";
 *   - the notes database and its doors: "listLive()", "getNote()", "SELECT … FROM notes", its
 *     columns, the window's snapshot;
 *   - a note's words and pictures: ".plainText", ".captions", "noteLabel", "extractPlainText";
 *   - the Note type itself.
 */
const READS_NOTES = [
  /(?:[\w$\])]|\?)\.notes\b/,
  /\[\s*['"`]notes['"`]\s*\]/,
  /\{[^{}]*\bnotes\b[^{}]*\}\s*(?:[=:]|\)\s*=>)/,
  /\.(?:listLive|listAll|listTrash|getNote|findLiveByExtra|restoreNote|loadSnapshot|createNote|saveNote|insertImportedNote|setNoteQ|noteVersions?|lastWords)\(/,
  /\b(?:FROM|JOIN|UPDATE|INTO)\s+notes\b/,
  /\b(?:note_attachments|plain_text|captions_text|content_json)\b/,
  /\.(?:plainText|captions)\b/,
  /\b(?:entryFromNote|noteLabel|extractPlainText|extractCaptions|qHeading)\b/,
  /\bimport\s+(?:type\s+)?\{[^}]*\b(?:Note|NoteRecord|BackupNote)\b[^}]*\}\s*from\s*['"]/
]

const readsNotes = (source: string): boolean => READS_NOTES.some((pattern) => pattern.test(source))

/** Every source file under `dir` of `root`, as a path from `root` with forward slashes. */
function sourceFiles(root: string, dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(join(root, dir))) {
    const path = `${dir}/${name}`
    if (statSync(join(root, path)).isDirectory()) out.push(...sourceFiles(root, path))
    else if (/\.[cm]?[jt]sx?$/.test(name)) out.push(path)
  }
  return out
}

/** The files in `root`'s src that read notes, sorted. Nothing in src is skipped. */
const noteReaders = (root: string): string[] => sourceFiles(root, 'src').filter((path) => readsNotes(readFileSync(join(root, path), 'utf8'))).sort()

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8')

describe('the guard: no path reads notes without the switch', () => {
  const readers = noteReaders(ROOT)

  it('reads every source file in src: the notes store, shared code, the window’s state and lib included', () => {
    const files = sourceFiles(ROOT, 'src')
    for (const dir of ['src/main/store/', 'src/main/', 'src/preload/', 'src/shared/', 'src/shared/trades/', 'src/renderer/src/q/', 'src/renderer/src/trades/', 'src/renderer/src/state/', 'src/renderer/src/lib/', 'src/renderer/src/components/']) {
      expect(files.some((path) => path.startsWith(dir)), dir).toBe(true)
    }
    expect(readers.length).toBeGreaterThan(0)
  })

  it('every reader of notes is known: gated, his own act, the notes app, or not his notes', () => {
    const unknown = readers.filter((path) => !(path in READERS))
    expect(unknown, 'A new path reads notes. Gate it with qReads or qNotes (src/shared/qSwitch.ts), or, if it is his own act, the notes app or not his notes, add it to READERS with the reason.').toEqual([])
  })

  it('the list holds no stale names: each still exists and still reads notes', () => {
    expect(Object.keys(READERS).sort()).toEqual(readers)
  })

  it('each name says which kind of reader it is, with its reason', () => {
    for (const [path, how] of Object.entries(READERS)) expect(how, path).toMatch(/^(?:gated$|his act: \S|the notes app: \S|not his notes: \S)/)
  })

  it('a gated reader asks the switch', () => {
    for (const [path, how] of Object.entries(READERS)) {
      if (how !== 'gated') continue
      expect(read(path), path).toMatch(/\bq(?:Reads|Notes)\(/)
    }
  })

  it('a file of q’s own is never filed as the notes app', () => {
    const own = Object.entries(READERS).filter(([path]) => Q_OWN.some((pattern) => pattern.test(path)))
    expect(own.length).toBeGreaterThan(0)
    for (const [path, how] of own) expect(how, path).not.toMatch(/^the notes app/)
  })

  it('catches every way of reading notes, whatever the names', () => {
    const reading = [
      'useStore((st) => Object.values(st.notes).map((note) => note.plainText))',
      'useStore((store) => store.notes)',
      'const { notes } = getState()',
      'const { layout, notes } = useStore.getState()',
      'useStore(({ notes }) => notes)',
      'Object.values(getState().notes)',
      "const all = getState()['notes']",
      'library.db.listLive().map((note) => note.id)',
      "db.prepare('SELECT plain_text FROM notes').all()",
      'const snapshot = await api.loadSnapshot()',
      "notes.map((n) => n.plainText).join('\\n')",
      'const name = noteLabel(note)',
      "import type { Note } from '@shared/types'",
      "import { type Note, type RichDoc } from '../../shared/types'"
    ]
    for (const source of reading) expect(readsNotes(source), source).toBe(true)
    const notReading = ['const entries = getState().entries', 'const ids = layout.rows.map((row) => row.id)', 'const text = entry.data.rawText', '// Notes: say what he wrote']
    for (const source of notReading) expect(readsNotes(source), source).toBe(false)
  })

  it('a new reader anywhere in src is caught: the notes store, q, the window and shared code', () => {
    const root = tempDir()
    const planted: Record<string, string> = {
      'src/main/store/exchange.ts': 'export const words = (library: Library) => library.db.listLive().map((note) => note.id)\n',
      'src/renderer/src/q/track/keeper.ts': 'export const useWords = () => useStore((st) => Object.values(st.notes))\n',
      'src/renderer/src/q/track/receipts.ts': 'export function words() {\n  const { notes } = getState()\n  return Object.values(notes)\n}\n',
      'src/shared/qExchange.ts': "export const digest = (notes: Array<{ plainText: string }>) => notes.map((n) => n.plainText).join('\\n')\n",
      'src/renderer/src/lib/words.ts': "export const all = () => getState()['notes']\n",
      'src/renderer/src/q/track/days.ts': 'export const entries = () => getState().entries\n'
    }
    for (const [path, source] of Object.entries(planted)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), source)
    }
    expect(noteReaders(root)).toEqual(Object.keys(planted).filter((path) => !path.endsWith('/days.ts')).sort())
  })

  it('"Log as a trade"’s copier is called from that one act only', () => {
    const callers = sourceFiles(ROOT, 'src').filter((path) => path !== 'src/shared/trades/noteToEntry.ts' && /\bentryFromNote\(/.test(read(path)))
    expect(callers).toEqual(['src/renderer/src/trades/links/noteToTrade.ts'])
  })

  it('the files that use the session-log lookup reach notes only through it', () => {
    const users = sourceFiles(ROOT, 'src').filter((path) => path !== 'src/renderer/src/trades/sessionLogs.ts' && /\b(?:useSessionLog|sessionLogOf)\b/.test(read(path)))
    expect(users.sort()).toEqual(['src/renderer/src/trades/links/EntryLinks.tsx'])
    for (const path of users) expect(read(path)).toMatch(/from '\.\.\/sessionLogs'/)
  })
})
