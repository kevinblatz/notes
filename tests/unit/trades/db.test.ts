import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Account, EntryData, JournalConfig, Leg, Shot } from '@shared/trades/types'
import type { RichDoc } from '@shared/types'
import { NotesDb, SCHEMA_VERSION } from '../../../src/main/store/db'
import { entryTrashLabel, Library, ORPHAN_GRACE_MS } from '../../../src/main/store/library'
import { cleanupTempDirs, makePng, tempDir, text, startDaily } from '../helpers'
import { within } from '../pace'

afterEach(cleanupTempDirs)

/** The schema exactly as version 0.1 of the app created it (schema version 1). */
const SCHEMA_V1 = `
  CREATE TABLE notes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'note',
    title TEXT,
    content_json TEXT NOT NULL,
    plain_text TEXT NOT NULL DEFAULT '',
    captions_text TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    collapsed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    trash_origin_json TEXT,
    revision INTEGER NOT NULL DEFAULT 1,
    extra_json TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX notes_deleted_at ON notes(deleted_at);
  CREATE TABLE board_rows (id TEXT PRIMARY KEY, position INTEGER NOT NULL);
  CREATE TABLE board_slots (
    note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
    row_id TEXT NOT NULL REFERENCES board_rows(id) ON DELETE CASCADE,
    slot INTEGER NOT NULL
  );
  CREATE TABLE pins (note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE, position INTEGER NOT NULL);
  CREATE TABLE attachments (
    id TEXT PRIMARY KEY,
    file_name TEXT NOT NULL,
    preview_name TEXT,
    original_name TEXT,
    mime TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    sha256 TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE note_attachments (
    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    attachment_id TEXT NOT NULL,
    PRIMARY KEY (note_id, attachment_id)
  );
  CREATE INDEX note_attachments_attachment ON note_attachments(attachment_id);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
  PRAGMA user_version = 1;
`

describe('schema version 2', () => {
  it('upgrades a version 1 file: notes kept, a copy written first, both journal tables there', () => {
    const dir = tempDir()
    const file = join(dir, 'notes.db')
    const raw = new DatabaseSync(file)
    raw.exec(SCHEMA_V1)
    raw
      .prepare(`INSERT INTO notes (id, title, content_json, plain_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run('note-00000001', 'Before the upgrade', JSON.stringify(text('written in 0.1')), 'written in 0.1', 1000, 2000)
    raw.prepare(`INSERT INTO settings (key, value_json) VALUES ('preferences', ?)`).run(JSON.stringify({ fontSize: 19 }))
    raw.close()

    const backups = join(dir, 'backups')
    const db = new NotesDb(file, { now: () => 5000, backupDir: backups })
    expect(SCHEMA_VERSION).toBe(2)
    expect(db.schemaVersion()).toBe(2)

    // The note is exactly as it was.
    const [note] = db.listLive()
    expect(note).toMatchObject({ id: 'note-00000001', title: 'Before the upgrade', plainText: 'written in 0.1', createdAt: 1000, updatedAt: 2000, revision: 1 })
    expect(note!.content).toEqual(text('written in 0.1'))
    expect(db.getLayout().rows.map((row) => row.notes)).toEqual([['note-00000001']])
    expect(db.getSetting('preferences')).toEqual({ fontSize: 19 })
    db.close()

    // The copy made before the upgrade is still a version 1 file holding the note.
    expect(readdirSync(backups)).toEqual(['notes-schema-v1-5000.db'])
    const copy = new DatabaseSync(join(backups, 'notes-schema-v1-5000.db'))
    expect((copy.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(1)
    expect((copy.prepare('SELECT COUNT(*) AS n FROM notes').get() as { n: number }).n).toBe(1)
    expect(copy.prepare(`SELECT name FROM sqlite_master WHERE name = 'trades'`).get()).toBeUndefined()
    copy.close()

    // Both new tables and their indexes exist in the upgraded file.
    const upgraded = new DatabaseSync(file)
    const names = (upgraded.prepare(`SELECT name FROM sqlite_master WHERE name LIKE 'trade%' ORDER BY name`).all() as Array<{ name: string }>).map((r) => r.name)
    expect(names).toEqual(expect.arrayContaining(['trade_attachments', 'trade_attachments_attachment', 'trades', 'trades_deleted']))
    const columns = (upgraded.prepare(`PRAGMA table_info(trades)`).all() as Array<{ name: string }>).map((r) => r.name)
    expect(columns).toEqual(['id', 'data_json', 'created_at', 'updated_at', 'deleted_at', 'revision'])
    upgraded.close()
  })

  it('makes no copy when the file is new', () => {
    const dir = tempDir()
    new NotesDb(join(dir, 'notes.db')).close()
    expect(existsSync(join(dir, 'backups'))).toBe(false)
  })
})

// ---------------------------------------------------------------- entries

const NOW = Date.UTC(2026, 10, 19, 15, 0)
const entryId = (n: number): string => `entry-${String(n).padStart(8, '0')}`
const noteId = (n: number): string => `note-${String(n).padStart(8, '0')}`
const atEnd = { kind: 'row' as const, index: 9999 }
const RED = makePng(8, 6, [200, 30, 30])
const GREEN = makePng(4, 4, [30, 200, 30])

/** A complete entry holding only what is given. */
const entry = (over: Partial<EntryData> = {}): EntryData => sanitizeEntryData({ day: '2026-11-19', loggedAt: NOW, ...over }, NOW)
const shot = (id: string, attachmentId: string, over: Partial<Shot> = {}): Shot => ({ id, attachmentId, role: 'entry', caption: '', width: null, height: null, ...over })
const leg = (id: string, accountId: string, over: Partial<Leg> = {}): Leg => ({ id, accountId, unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...over })
const account = (id: string, name: string, over: Partial<Account> = {}): Account => ({ id, name, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...over })
const imageNote = (attachmentId: string): RichDoc => ({ type: 'doc', content: [{ type: 'noteImage', attrs: { attachmentId, width: 100, caption: '', naturalWidth: 8, naturalHeight: 6 } }] })

/** A library whose clock moves one second on every reading, so every write has its own time. */
function ticking(dir = tempDir()): Library {
  let now = NOW
  return new Library(dir, { now: () => (now += 1000) })
}

describe('journal entries', () => {
  it('creates, saves, and turns away a save based on an older revision', () => {
    const lib = ticking()
    const { entry: created } = lib.createEntry({ id: entryId(1), data: entry({ rawText: 'took mes long', draft: true }) })
    expect(created).toMatchObject({ id: entryId(1), revision: 1, deletedAt: null, createdAt: NOW + 1000, updatedAt: NOW + 1000 })
    expect(created.data).toEqual(entry({ rawText: 'took mes long', draft: true }))

    const saved = lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: entry({ rawText: 'took mes long at 6104.25', instrument: 'MES', direction: 'long', entryPrice: 610425 }) })
    expect(saved.status).toBe('ok')
    if (saved.status !== 'ok') throw new Error('unreachable')
    expect(saved.entry).toMatchObject({ revision: 2, createdAt: NOW + 1000, updatedAt: NOW + 2000 })
    expect(saved.entry.data).toMatchObject({ draft: false, instrument: 'MES', direction: 'long', entryPrice: 610425, rawText: 'took mes long at 6104.25' })

    // A second window state still on revision 1 does not overwrite the newer text.
    const stale = lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: entry({ rawText: 'older words' }) })
    expect(stale).toEqual({ status: 'stale', current: saved.entry })
    expect(lib.loadJournal().entries).toEqual([saved.entry])

    // Retrying on the current revision goes through.
    expect(lib.saveEntry({ id: entryId(1), expectedRevision: 2, data: entry({ rawText: 'older words' }) })).toMatchObject({ status: 'ok', entry: { revision: 3 } })
    lib.close()
  })

  it('reports an entry that is gone or in Trash as missing', () => {
    const lib = ticking()
    expect(lib.saveEntry({ id: entryId(9), expectedRevision: 1, data: entry({ rawText: 'x' }) })).toEqual({ status: 'missing' })
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'x' }) })
    lib.trashEntry(entryId(1))
    expect(lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: entry({ rawText: 'y' }) })).toEqual({ status: 'missing' })
    expect(lib.db.getEntry(entryId(1))!.data.rawText).toBe('x')
    lib.close()
  })

  it('refuses a second entry under the same id, and an id that is not one', () => {
    const lib = ticking()
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'first' }) })
    expect(() => lib.createEntry({ id: entryId(1), data: entry({ rawText: 'second' }) })).toThrow(/already exists/)
    expect(() => lib.createEntry({ id: '../x', data: entry() })).toThrow(/Invalid entry ID/)
    expect(lib.loadJournal().entries.map((e) => e.data.rawText)).toEqual(['first'])
    lib.close()
  })

  it('sanitises what the window sends on create and on save', () => {
    const lib = ticking()
    const junk = { ...entry({ rawText: 'kept' }), entryPrice: 1e15, legs: [{ id: 'bad id', accountId: 'a' }], shots: [{ id: 's', attachmentId: '../x' }] } as unknown as EntryData
    expect(lib.createEntry({ id: entryId(1), data: junk }).entry.data).toEqual(entry({ rawText: 'kept' }))
    const saved = lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: junk })
    expect(saved.status === 'ok' && saved.entry.data).toEqual(entry({ rawText: 'kept' }))
    lib.close()
  })

  it('discards only a draft that holds nothing', () => {
    const lib = ticking()
    const image = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
    lib.createEntry({ id: entryId(1), data: entry({ draft: true }) })
    lib.createEntry({ id: entryId(2), data: entry({ draft: true, rawText: 'half a thought' }) })
    lib.createEntry({ id: entryId(3), data: entry({ draft: true, shots: [shot('s1', image.id)] }) })
    lib.createEntry({ id: entryId(4), data: entry({ draft: false }) })
    lib.createEntry({ id: entryId(5), data: entry({ draft: true, rawText: '  \n ' }) })

    expect(lib.discardEntry(entryId(1))).toEqual({ discarded: true })
    expect(lib.discardEntry(entryId(2))).toEqual({ discarded: false })
    expect(lib.discardEntry(entryId(3))).toEqual({ discarded: false })
    // An entry that was sent is never thrown away here, even when it is empty.
    expect(lib.discardEntry(entryId(4))).toEqual({ discarded: false })
    expect(lib.discardEntry(entryId(5))).toEqual({ discarded: true })
    // Already gone is as good as discarded.
    expect(lib.discardEntry(entryId(1))).toEqual({ discarded: true })
    expect(lib.loadJournal().entries.map((e) => e.id)).toEqual([entryId(2), entryId(3), entryId(4)])
    // A discarded draft leaves nothing in Trash.
    expect(lib.listTrash()).toEqual([])
    lib.close()
  })

  it('keeps an entry that is only words, and one that is only a picture, across a restart', () => {
    const dir = tempDir()
    const lib = ticking(dir)
    const image = lib.importImage({ bytes: RED, name: 'chart.png', width: 8, height: 6, preview: null })
    const words = entry({ rawText: 'Rough feeling day, still up 1275 pnl across all 3 accounts.' })
    const picture = entry({ shots: [shot('shot-1', image.id, { role: 'before', caption: 'NY open', width: 8, height: 6 })] })
    lib.createEntry({ id: entryId(1), data: words })
    lib.createEntry({ id: entryId(2), data: picture })
    lib.close()

    const reopened = new Library(dir)
    const entries = reopened.loadJournal().entries
    expect(entries.map((e) => e.data)).toEqual([words, picture])
    // Nothing was filled in on the way: every fact of both is still empty.
    for (const stored of entries) expect(stored.data).toMatchObject({ instrument: null, direction: null, outcome: null, r: null, legs: [], rules: [], entryMin: null })
    reopened.close()
  })

  it('loads live entries oldest first, drafts included, and leaves trashed ones out', () => {
    const lib = ticking()
    lib.createEntry({ id: entryId(2), data: entry({ rawText: 'first made' }) })
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'second made', draft: true }) })
    lib.createEntry({ id: entryId(3), data: entry({ rawText: 'trashed' }) })
    lib.trashEntry(entryId(3))
    expect(lib.loadJournal().entries.map((e) => e.data.rawText)).toEqual(['first made', 'second made'])
    lib.close()
  })

  it('still loads an entry whose stored JSON is damaged', () => {
    const dir = tempDir()
    const lib = ticking(dir)
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'fine' }) })
    lib.createEntry({ id: entryId(2), data: entry({ rawText: 'to be damaged', legs: [leg('l1', 'acct-1')] }) })
    lib.saveJournalConfig({ ...defaultJournalConfig(), accounts: [account('acct-1', 'Eval 1')] })
    lib.close()
    const raw = new DatabaseSync(join(dir, 'notes.db'))
    raw.prepare(`UPDATE trades SET data_json = '{broken' WHERE id = ?`).run(entryId(2))
    raw.close()
    const reopened = new Library(dir)
    const entries = reopened.loadJournal().entries
    expect(entries.map((e) => e.id)).toEqual([entryId(1), entryId(2)])
    expect(entries[1]!.data).toMatchObject({ rawText: '', legs: [], draft: false })
    // The account check falls back to reading entries one by one and still answers.
    expect(reopened.saveJournalConfig({ ...defaultJournalConfig(), accounts: [] }).keptAccountIds).toEqual([])
    reopened.close()
  })
})

describe('the Funded calendar, kept beside the entries', () => {
  /** The ids the row beside the entries lists (db.ts FUNDED_SETTING), or undefined when there is no row. */
  const listed = (lib: Library): string[] | undefined => lib.db.getSetting<{ ids: string[] }>('fundedEntries')?.ids

  it('Eval entries made and saved leave no row at all', () => {
    const lib = ticking()
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'an eval trade' }) })
    lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: entry({ rawText: 'an eval trade, more words' }) })
    lib.createEntry({ id: entryId(2), data: entry({ kind: 'day', rawText: 'an eval day' }) })
    expect(lib.db.getSetting('fundedEntries')).toBeUndefined()
    lib.close()
  })

  it('a Funded entry is listed; moved to Eval it leaves the row; moved back it is listed again', () => {
    const lib = ticking()
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'an eval trade' }) })
    lib.createEntry({ id: entryId(2), data: entry({ rawText: 'a funded trade', book: 'funded' }) })
    expect(listed(lib)).toEqual([entryId(2)])
    expect(lib.db.getEntry(entryId(2))!.data.book).toBe('funded')
    // Saved again, still Funded: nothing changes in the row.
    lib.saveEntry({ id: entryId(2), expectedRevision: 1, data: entry({ rawText: 'a funded trade, more words', book: 'funded' }) })
    expect(listed(lib)).toEqual([entryId(2)])
    // Moved to Eval.
    lib.saveEntry({ id: entryId(2), expectedRevision: 2, data: entry({ rawText: 'a funded trade, more words' }) })
    expect(listed(lib)).toEqual([])
    expect('book' in lib.db.getEntry(entryId(2))!.data).toBe(false)
    // And back.
    lib.saveEntry({ id: entryId(2), expectedRevision: 3, data: entry({ rawText: 'a funded trade, more words', book: 'funded' }) })
    expect(listed(lib)).toEqual([entryId(2)])
    // A Funded day page is listed too.
    lib.createEntry({ id: entryId(3), data: entry({ kind: 'day', rawText: 'a funded day', book: 'funded' }) })
    expect(listed(lib)).toEqual([entryId(2), entryId(3)])
    expect(lib.db.restoreFundedEntries()).toBe(0)
    lib.close()
  })

  it('a trade in both calendars: its Funded accounts are listed for as long as they are, and it is no Funded entry', () => {
    const parts = (lib: Library): Record<string, string[]> | undefined => lib.db.getSetting<{ legs: Record<string, string[]> }>('fundedParts')?.legs
    const funded = (id: string): Leg => ({ ...leg(id, `acct-${id}`), book: 'funded' })
    const lib = ticking()
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'an eval trade', legs: [leg('l1', 'acct-1')] }) })
    expect(parts(lib)).toBeUndefined()
    lib.createEntry({ id: entryId(2), data: entry({ rawText: 'on both', legs: [leg('l1', 'acct-1'), funded('l2')] }) })
    lib.createEntry({ id: entryId(3), data: entry({ rawText: 'on both too', legs: [leg('l1', 'acct-1'), funded('l2'), funded('l3')] }) })
    expect(parts(lib)).toEqual({ [entryId(2)]: ['l2'], [entryId(3)]: ['l2', 'l3'] })
    expect(listed(lib)).toBeUndefined()
    expect(lib.db.getEntry(entryId(2))!.data.legs.map((one) => one.book)).toEqual([undefined, 'funded'])
    // One account off, then all of it Funded, then all of it Eval.
    const save = (id: string, revision: number, patch: Partial<EntryData>): void => void expect(lib.saveEntry({ id, expectedRevision: revision, data: entry({ rawText: 'changed', ...patch }) })).toMatchObject({ status: 'ok' })
    save(entryId(3), 1, { legs: [leg('l1', 'acct-1'), funded('l3')] })
    expect(parts(lib)).toEqual({ [entryId(2)]: ['l2'], [entryId(3)]: ['l3'] })
    save(entryId(3), 2, { legs: [leg('l1', 'acct-1'), leg('l3', 'acct-l3')], book: 'funded' })
    expect([parts(lib), listed(lib)]).toEqual([{ [entryId(2)]: ['l2'] }, [entryId(3)]])
    save(entryId(2), 1, { legs: [leg('l1', 'acct-1'), leg('l2', 'acct-l2')] })
    expect([parts(lib), listed(lib)]).toEqual([{}, [entryId(3)]])
    expect(lib.db.restoreFundedEntries()).toBe(0)
    lib.close()
  })
})

describe('a large journal', () => {
  it('loads 2,000 entries in one call, quickly', () => {
    const lib = ticking()
    const full = entry({
      rawText: 'took mes long at 6104.25 after the sweep of the lows, 5m fvg, felt calm, up 320 across 2 evals. '.repeat(4),
      instrument: 'MES',
      direction: 'long',
      entryPrice: 610425,
      stopPrice: 609825,
      exitPrice: 612025,
      setup: 'fvg',
      confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }],
      legs: [leg('l1', 'acct-1', { netCents: 16000, netFrom: 'split' }), leg('l2', 'acct-2', { netCents: 16000, netFrom: 'split' })],
      rules: [1, 2, 3, 4, 5].map((n) => ({ ruleId: `rule-${n}`, text: `Rule ${n}`, answer: 'followed' as const })),
      reader: { applied: ['instrument:MES', 'direction:long'], dismissed: [], spans: { 'instrument:MES': [{ from: 5, to: 8 }], 'direction:long': [{ from: 9, to: 13 }] } }
    })
    lib.db.transaction(() => {
      for (let n = 0; n < 2000; n++) lib.createEntry({ id: entryId(n), data: full })
    })
    const started = performance.now()
    const journal = lib.loadJournal()
    const took = performance.now() - started
    expect(journal.entries).toHaveLength(2000)
    expect(journal.entries[1999]!.data).toEqual(full)
    // Far inside what opening the tab may take, with room for a slow machine.
    expect(took).toBeLessThan(within(1500))
    // Saving the config (which the tab does as its arrangement changes) does not read the entries.
    const again = performance.now()
    lib.saveJournalConfig({ ...defaultJournalConfig(), accounts: [account('acct-1', 'Eval 1'), account('acct-2', 'Eval 2')] })
    expect(lib.saveJournalConfig({ ...defaultJournalConfig(), accounts: [account('acct-1', 'Eval 1')] }).keptAccountIds).toEqual(['acct-2'])
    expect(performance.now() - again).toBeLessThan(within(1500))
    lib.close()
  })
})

describe('trash covers notes and entries', () => {
  it('lists both kinds newest first and counts both', () => {
    const lib = ticking()
    const image = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
    lib.createNote({ id: noteId(1), title: 'A note', content: text('note words'), tags: [], placement: atEnd })
    lib.createNote({ id: noteId(2), title: null, content: text('later note'), tags: [], placement: atEnd })
    lib.createEntry({ id: entryId(1), data: entry({ rawText: '  took mes long\tat the open\nsecond line', shots: [shot('s1', image.id), shot('s2', image.id)] }) })
    lib.createEntry({ id: entryId(2), data: entry({ day: '2026-11-20', shots: [shot('s1', image.id)] }) })
    expect(lib.layoutState().trashCount).toBe(0)

    expect(lib.trashEntry(entryId(1))).toEqual({ trashCount: 1 })
    expect(lib.trashNote(noteId(1)).trashCount).toBe(2)
    expect(lib.trashEntry(entryId(2))).toEqual({ trashCount: 3 })
    expect(lib.trashNote(noteId(2)).trashCount).toBe(4)
    // Trashing twice changes nothing.
    expect(lib.trashEntry(entryId(2))).toEqual({ trashCount: 4 })

    expect(lib.listTrash().map(({ deletedAt: _d, ...rest }) => rest)).toEqual([
      { id: noteId(2), kind: 'note', label: 'later note', snippet: 'later note', imageCount: 0 },
      { id: entryId(2), kind: 'entry', label: 'Fri Nov 20 · Picture only', snippet: '', imageCount: 1 },
      { id: noteId(1), kind: 'note', label: 'A note', snippet: 'note words', imageCount: 0 },
      { id: entryId(1), kind: 'entry', label: 'Thu Nov 19 · took mes long at the open', snippet: 'took mes long at the open second line', imageCount: 2 }
    ])
    lib.close()
  })

  it('names a trashed entry by its day and how its paragraph starts', () => {
    expect(entryTrashLabel(entry({ rawText: 'up 860 across 2 accounts' }))).toBe('Thu Nov 19 · up 860 across 2 accounts')
    expect(entryTrashLabel(entry({ day: '2026-01-05', rawText: 'w'.repeat(200) }))).toHaveLength(80)
    expect(entryTrashLabel(entry({ day: '2026-01-05', rawText: 'w'.repeat(200) })).endsWith('…')).toBe(true)
    expect(entryTrashLabel(entry({ day: '2026-03-02' }))).toBe('Mon Mar 2')
  })

  it('says Funded first for an entry of the Funded calendar; an Eval one is named as before', () => {
    expect(entryTrashLabel(entry({ rawText: 'up 860 across 2 accounts', book: 'funded' }))).toBe('Funded · Thu Nov 19 · up 860 across 2 accounts')
    expect(entryTrashLabel(entry({ rawText: 'up 860 across 2 accounts', book: 'funded' })).startsWith('Funded · Thu Nov 19 · ')).toBe(true)
    expect(entryTrashLabel(entry({ day: '2026-01-05', rawText: 'w'.repeat(200), book: 'funded' }))).toHaveLength(80)
    expect(entryTrashLabel(entry({ day: '2026-03-02', book: 'funded' }))).toBe('Funded · Mon Mar 2')
    expect(entryTrashLabel(entry({ kind: 'day', book: 'funded' }))).toBe('Funded · Thu Nov 19 · Notes on the day')
    // One trade on accounts of both is one thing in the Trash.
    expect(entryTrashLabel(entry({ rawText: 'the open', legs: [leg('l1', 'acct-1'), { ...leg('l2', 'acct-2'), book: 'funded' }] }))).toBe('Eval and Funded · Thu Nov 19 · the open')
    expect(entryTrashLabel(entry({ rawText: 'the open', legs: [leg('l1', 'acct-1')] }))).toBe('Thu Nov 19 · the open')
  })

  it('restores an entry with everything it held', () => {
    const lib = ticking()
    const data = entry({ rawText: 'back again', instrument: 'NQ', legs: [leg('l1', 'acct-1', { netCents: 48000, netFrom: 'typed' })] })
    lib.createEntry({ id: entryId(1), data })
    lib.trashEntry(entryId(1))
    expect(lib.loadJournal().entries).toEqual([])
    const restored = lib.restoreEntry(entryId(1))
    expect(restored).toMatchObject({ trashCount: 0, entry: { id: entryId(1), deletedAt: null, revision: 1 } })
    expect(restored!.entry!.data).toEqual(data)
    expect(lib.loadJournal().entries).toEqual([restored!.entry])
    // Nothing to restore: a live entry, or an id that was never there.
    expect(lib.restoreEntry(entryId(1))).toBeNull()
    expect(lib.restoreEntry(entryId(7))).toBeNull()
    lib.close()
  })

  it('purges chosen ids of either kind, and everything with "all"', () => {
    const lib = ticking()
    for (const n of [1, 2, 3]) lib.createNote({ id: noteId(n), title: `n${n}`, content: text('x'), tags: [], placement: atEnd })
    for (const n of [1, 2, 3]) lib.createEntry({ id: entryId(n), data: entry({ rawText: `e${n}` }) })
    for (const n of [1, 2]) {
      lib.trashNote(noteId(n))
      lib.trashEntry(entryId(n))
    }
    // A live entry named in the list is not touched.
    expect(lib.purge([noteId(1), entryId(1), entryId(3)]).trashCount).toBe(2)
    expect(lib.listTrash().map((t) => t.id).sort()).toEqual([entryId(2), noteId(2)])
    expect(lib.loadJournal().entries.map((e) => e.id)).toEqual([entryId(3)])
    expect(lib.purge('all').trashCount).toBe(0)
    expect(lib.listTrash()).toEqual([])
    expect(lib.db.getEntry(entryId(2))).toBeNull()
    expect(lib.listLive().map((n) => n.id)).toEqual([noteId(3)])
    lib.close()
  })
})

describe('pictures shared between notes and entries', () => {
  const fileOf = (lib: Library, id: string): string | null => {
    const row = lib.getAttachment(id)
    return row ? lib.attachments.originalPath(row) : null
  }

  it('keeps an image a note and an entry share until both are purged, whichever goes first', () => {
    for (const first of ['note', 'entry'] as const) {
      const lib = ticking()
      const image = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
      const path = fileOf(lib, image.id)!
      lib.createNote({ id: noteId(1), title: null, content: imageNote(image.id), tags: [], placement: atEnd })
      // "Log as a trade" reuses the note's attachment id: no copy is made.
      lib.createEntry({ id: entryId(1), data: entry({ shots: [shot('s1', image.id)], noteIds: [noteId(1)] }) })
      lib.trashNote(noteId(1))
      lib.trashEntry(entryId(1))

      lib.purge([first === 'note' ? noteId(1) : entryId(1)])
      expect(lib.getAttachment(image.id), `after purging the ${first}`).not.toBeNull()
      expect(existsSync(path)).toBe(true)
      expect(lib.db.isAttachmentReferenced(image.id)).toBe(true)

      lib.purge([first === 'note' ? entryId(1) : noteId(1)])
      expect(lib.getAttachment(image.id)).toBeNull()
      expect(existsSync(path)).toBe(false)
      lib.close()
    }
  })

  it('removes a shared image when the note and the entry are purged together', () => {
    const lib = ticking()
    const image = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
    const path = fileOf(lib, image.id)!
    lib.createNote({ id: noteId(1), title: null, content: imageNote(image.id), tags: [], placement: atEnd })
    lib.createEntry({ id: entryId(1), data: entry({ shots: [shot('s1', image.id)] }) })
    lib.trashNote(noteId(1))
    lib.trashEntry(entryId(1))
    lib.purge('all')
    expect(lib.getAttachment(image.id)).toBeNull()
    expect(existsSync(path)).toBe(false)
    lib.close()
  })

  it('keeps an image while a live note or a live entry still shows it', () => {
    const lib = ticking()
    const image = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
    lib.createNote({ id: noteId(1), title: null, content: imageNote(image.id), tags: [], placement: atEnd })
    lib.createEntry({ id: entryId(1), data: entry({ shots: [shot('s1', image.id)] }) })
    lib.createEntry({ id: entryId(2), data: entry({ shots: [shot('s1', image.id)] }) })
    lib.trashNote(noteId(1))
    lib.trashEntry(entryId(1))
    lib.purge('all')
    expect(existsSync(fileOf(lib, image.id)!)).toBe(true)
    lib.close()
  })

  it('never collects an image only an entry uses, live or trashed, and collects it once the entry lets go', () => {
    const lib = ticking()
    const kept = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
    const trashed = lib.importImage({ bytes: GREEN, name: null, width: 4, height: 4, preview: null })
    lib.createEntry({ id: entryId(1), data: entry({ shots: [shot('s1', kept.id)] }) })
    lib.createEntry({ id: entryId(2), data: entry({ shots: [shot('s1', trashed.id)] }) })
    lib.trashEntry(entryId(2))

    const later = NOW + 10 * ORPHAN_GRACE_MS
    expect(lib.db.unreferencedAttachments()).toEqual([])
    expect(lib.collectGarbage(later)).toEqual({ removed: 0, waiting: 0 })
    expect(startDaily(lib, later, 15)).toEqual({ removed: 0, waiting: 0 })
    expect(existsSync(fileOf(lib, kept.id)!)).toBe(true)
    expect(existsSync(fileOf(lib, trashed.id)!)).toBe(true)

    // The picture is taken off the entry: trade_attachments follows the save, and the image
    // is now unused. It waits out the grace period like any other.
    const path = fileOf(lib, kept.id)!
    expect(lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: entry({ rawText: 'picture removed' }) }).status).toBe('ok')
    expect(lib.db.unreferencedAttachments().map((row) => row.id)).toEqual([kept.id])
    expect(lib.collectGarbage(later)).toEqual({ removed: 0, waiting: 1 })
    expect(startDaily(lib, later, 15)).toEqual({ removed: 1, waiting: 0 })
    expect(existsSync(path)).toBe(false)
    expect(existsSync(fileOf(lib, trashed.id)!)).toBe(true)
    lib.close()
  })

  it('rewrites trade_attachments with every save', () => {
    const dir = tempDir()
    const lib = ticking(dir)
    const a = lib.importImage({ bytes: RED, name: null, width: 8, height: 6, preview: null })
    const b = lib.importImage({ bytes: GREEN, name: null, width: 4, height: 4, preview: null })
    lib.createEntry({ id: entryId(1), data: entry({ shots: [shot('s1', a.id), shot('s2', a.id)] }) })
    lib.saveEntry({ id: entryId(1), expectedRevision: 1, data: entry({ shots: [shot('s2', a.id), shot('s3', b.id)] }) })
    lib.saveEntry({ id: entryId(1), expectedRevision: 2, data: entry({ shots: [shot('s3', b.id)] }) })
    lib.close()
    const raw = new DatabaseSync(join(dir, 'notes.db'))
    expect(raw.prepare('SELECT trade_id, attachment_id FROM trade_attachments').all()).toEqual([{ trade_id: entryId(1), attachment_id: b.id }])
    raw.close()
  })
})

describe('journal config', () => {
  it('is what a new journal starts with until something is saved', () => {
    const lib = ticking()
    expect(lib.loadJournal()).toEqual({ entries: [], config: defaultJournalConfig() })
    lib.close()
  })

  it('is stored sanitised, apart from the preferences, and survives a restart', () => {
    const dir = tempDir()
    const lib = ticking(dir)
    lib.setPreferences({ fontSize: 19 })
    const sent = { ...defaultJournalConfig(), profile: { name: ' Sam ', timeZone: 'Nowhere/Land', breakevenBandR100: 15, tradingWindow: null }, accounts: [account('acct-1', 'Eval 1'), { id: 'bad id', name: 'x', kind: 'evaluation' }], groups: 'none' }
    const result = lib.saveJournalConfig(sent)
    expect(result.keptAccountIds).toEqual([])
    expect(result.config.profile).toEqual({ name: 'Sam', timeZone: 'America/New_York', breakevenBandR100: 15, tradingWindow: null })
    expect(result.config.accounts).toEqual([account('acct-1', 'Eval 1')])
    expect(result.config.groups).toEqual(defaultJournalConfig().groups)
    lib.close()

    const reopened = new Library(dir)
    expect(reopened.getJournalConfig()).toEqual(result.config)
    expect(reopened.getPreferences().fontSize).toBe(19)
    reopened.close()
  })

  it('fills in the parts a stored config is missing', () => {
    const lib = ticking()
    lib.db.setSetting('journal', { profile: { name: 'Sam' }, accounts: [account('acct-1', 'Eval 1')] })
    const config = lib.getJournalConfig()
    expect(config.profile).toEqual({ ...defaultJournalConfig().profile, name: 'Sam' })
    expect(config.accounts).toEqual([account('acct-1', 'Eval 1')])
    expect(config.windows).toEqual(defaultJournalConfig().windows)
    expect(config.ui).toEqual(defaultJournalConfig().ui)
    lib.db.setSetting('journal', 'not a config')
    expect(lib.getJournalConfig()).toEqual(defaultJournalConfig())
    lib.close()
  })

  it('keeps an account while any entry, live or trashed, has a leg on it', () => {
    const lib = ticking()
    const accounts = [account('acct-1', 'Eval 1'), account('acct-2', 'Eval 2', { firm: 'Apex' }), account('acct-3', 'Eval 3'), account('acct-4', 'Never used')]
    const withAccounts: JournalConfig = { ...defaultJournalConfig(), accounts, groups: [{ id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-2', contracts: 2 }, { accountId: 'acct-4', contracts: 1 }] }] }
    expect(lib.saveJournalConfig(withAccounts)).toEqual({ config: withAccounts, keptAccountIds: [] })

    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'live', legs: [leg('l1', 'acct-1'), leg('l2', 'acct-2')] }) })
    lib.createEntry({ id: entryId(2), data: entry({ rawText: 'in trash', legs: [leg('l1', 'acct-3', { status: 'skipped' })] }) })
    lib.trashEntry(entryId(2))

    // The request drops every account. The three in use stay exactly as they were stored.
    const emptied = lib.saveJournalConfig({ ...withAccounts, accounts: [] })
    expect(emptied.keptAccountIds).toEqual(['acct-1', 'acct-2', 'acct-3'])
    expect(emptied.config.accounts).toEqual(accounts.slice(0, 3))
    // The group keeps its member that is still there and loses the one that went.
    expect(emptied.config.groups).toEqual([{ id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-2', contracts: 2 }] }])
    expect(lib.getJournalConfig()).toEqual(emptied.config)

    // Archiving is allowed, and so is renaming: only removal is held back.
    const archived = lib.saveJournalConfig({ ...emptied.config, accounts: emptied.config.accounts.map((a) => ({ ...a, archived: true, name: `${a.name} (old)` })) })
    expect(archived.keptAccountIds).toEqual([])
    expect(archived.config.accounts.map((a) => [a.name, a.archived])).toEqual([['Eval 1 (old)', true], ['Eval 2 (old)', true], ['Eval 3 (old)', true]])

    // Once no entry is left on it, live or trashed, an account can go.
    lib.purge([entryId(2)])
    const after = lib.saveJournalConfig({ ...archived.config, accounts: archived.config.accounts.filter((a) => a.id !== 'acct-3') })
    expect(after.keptAccountIds).toEqual([])
    expect(after.config.accounts.map((a) => a.id)).toEqual(['acct-1', 'acct-2'])
    const still = lib.saveJournalConfig({ ...after.config, accounts: [] })
    expect(still.keptAccountIds).toEqual(['acct-1', 'acct-2'])
    lib.close()
  })

  it('keeps a kept account in its groups, at its place and size, even when the window took it out of them first', () => {
    const lib = ticking()
    const accounts = [account('acct-1', 'Eval 1'), account('acct-2', 'Eval 2'), account('acct-3', 'Eval 3')]
    const groups = [
      { id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-1', contracts: 2 }, { accountId: 'acct-2', contracts: 3 }, { accountId: 'acct-3', contracts: 1 }] },
      { id: 'grp-2', name: 'Big ones', members: [{ accountId: 'acct-2', contracts: null }] },
      { id: 'grp-3', name: 'Gone', members: [{ accountId: 'acct-2', contracts: 1 }] }
    ]
    lib.saveJournalConfig({ ...defaultJournalConfig(), accounts, groups })
    lib.createEntry({ id: entryId(1), data: entry({ rawText: 'in trash', legs: [leg('l1', 'acct-2')] }) })
    lib.trashEntry(entryId(1))

    // What setup sends when he removes Eval 2: the account gone, and gone from every group; one group removed too.
    const sent = {
      ...defaultJournalConfig(),
      accounts: accounts.filter((a) => a.id !== 'acct-2'),
      groups: [
        { id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-1', contracts: 2 }, { accountId: 'acct-3', contracts: 1 }] },
        { id: 'grp-2', name: 'Big ones', members: [] }
      ]
    }
    const result = lib.saveJournalConfig(sent)
    expect(result.keptAccountIds).toEqual(['acct-2'])
    expect(result.config.groups).toEqual(groups.slice(0, 2))
    expect(lib.getJournalConfig().groups).toEqual(groups.slice(0, 2))

    // An account that is not kept leaves its groups as asked.
    const freed = lib.saveJournalConfig({ ...result.config, accounts: result.config.accounts.filter((a) => a.id !== 'acct-3'), groups: [{ ...groups[0]!, members: groups[0]!.members.filter((m) => m.accountId !== 'acct-3') }] })
    expect(freed.keptAccountIds).toEqual([])
    expect(freed.config.groups).toEqual([{ ...groups[0]!, members: groups[0]!.members.slice(0, 2) }])
    lib.close()
  })
})
