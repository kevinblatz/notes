import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { NotesDb, SCHEMA_VERSION } from '../../../src/main/store/db'
import { cleanupTempDirs, tempDir, text } from '../helpers'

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
