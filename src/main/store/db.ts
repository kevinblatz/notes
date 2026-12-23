/**
 * SQLite persistence for notes, board layout, pins, journal entries, attachment records and settings.
 *
 * Uses the SQLite engine built into Electron's Node runtime (`node:sqlite`), so there is no
 * native module to compile. Deliberately free of any `electron` import: the same class is
 * exercised directly by the unit tests.
 *
 * All calls are synchronous and run on the main process, which makes writes naturally
 * serialised: two saves can never interleave.
 */
import { backup, DatabaseSync, type StatementSync } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  collectAttachmentIds,
  extractCaptions,
  extractPlainText,
  isContentEmpty,
  isValidId,
  sanitizeDoc,
  sanitizeTags,
  sanitizeTitle
} from '@shared/content'
import { insertNote, normalizeLayout, removeNote, restoreAt, trashOriginOf } from '@shared/layout'
import { setQ, type QMark } from '@shared/qSwitch'
import { withPartBooks } from '@shared/trades/book'
import { defaultJournalConfig, withNewWords, WORD_LISTS_VERSION } from '@shared/trades/defaults'
import { broughtIn, comingBack, doubled, holding, orderKeys } from '@shared/trades/import/once'
import { isSaidOnly, isTypedSaidOnly } from '@shared/trades/math'
import { entryAttachmentIds, isEmptyEntry, isRowId, MAX_ACCOUNTS, sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { Account, AccountGroup, CreateEntryInput, Entry, EntryData, JournalConfig, SaidMark, SaveConfigResult, SaveEntryInput, SaveEntryResult } from '@shared/trades/types'
import type {
  AttachmentMeta,
  BoardLayout,
  CreateNoteInput,
  CreateNoteResult,
  Note,
  RichDoc,
  SaveNoteInput,
  SaveNoteResult,
  TrashOrigin
} from '@shared/types'
import { placesToWrite } from './boardRows'
import { CandleRows } from './candles'
import { lineTimes, readLineTimes, TIMES_ROW, withLineTimes } from './lineTimes'

/** The board as it is stored, its rows in order. */
interface StoredBoard {
  rows: Array<{ id: string; position: number }>
  slots: Array<{ note_id: string; row_id: string; slot: number }>
}

/** Bump when the schema changes and append a migration to MIGRATIONS. */
export const SCHEMA_VERSION = 2

type Migration = (db: DatabaseSync) => void

/**
 * MIGRATIONS[n] upgrades a database from schema version n to n + 1. Each one runs inside a
 * transaction together with the version bump, so a failed upgrade leaves the file untouched.
 * To change the schema later: add a function here and raise SCHEMA_VERSION. Existing
 * databases are copied to backups/ before the first migration touches them.
 */
const MIGRATIONS: Migration[] = [
  (db) => {
    db.exec(`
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

      CREATE TABLE board_rows (
        id TEXT PRIMARY KEY,
        position INTEGER NOT NULL
      );
      CREATE TABLE board_slots (
        note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
        row_id TEXT NOT NULL REFERENCES board_rows(id) ON DELETE CASCADE,
        slot INTEGER NOT NULL
      );

      CREATE TABLE pins (
        note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
        position INTEGER NOT NULL
      );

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

      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
    `)
  },
  // Version 2: the trade journal. An entry is one document (EntryData) in data_json; nothing
  // worked out from it is stored. trade_attachments mirrors data.shots and is rewritten on every
  // save, so "is this image still used" is one indexed lookup, as it is for notes.
  (db) => {
    db.exec(`
      CREATE TABLE trades (
        id TEXT PRIMARY KEY,
        data_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        revision INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX trades_deleted ON trades(deleted_at);
      CREATE TABLE trade_attachments (
        trade_id TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
        attachment_id TEXT NOT NULL,
        PRIMARY KEY (trade_id, attachment_id)
      );
      CREATE INDEX trade_attachments_attachment ON trade_attachments(attachment_id);
    `)
  }
]

export class SchemaTooNewError extends Error {
  constructor(public readonly found: number) {
    super(
      `This notes database was written by a newer version of Trading Notes (schema ${found}, this version understands ${SCHEMA_VERSION}). ` +
        'Update the app to open it. Your notes have not been changed.'
    )
  }
}

export interface AttachmentRow {
  id: string
  fileName: string
  previewName: string | null
  originalName: string | null
  mime: string
  byteSize: number
  width: number | null
  height: number | null
  sha256: string
  createdAt: number
}

export interface NoteRecord extends Note {
  trashOrigin: TrashOrigin | null
}

interface NoteRow {
  id: string
  kind: string
  title: string | null
  content_json: string
  plain_text: string
  captions_text: string
  tags_json: string
  collapsed: number
  created_at: number
  updated_at: number
  deleted_at: number | null
  trash_origin_json: string | null
  revision: number
  extra_json: string
}

interface TradeRow {
  id: string
  data_json: string
  created_at: number
  updated_at: number
  deleted_at: number | null
  revision: number
}

/** The settings row that holds the journal's config (JournalConfig), apart from `preferences`. */
const JOURNAL_SETTING = 'journal'
/** Set once the journal has been opened by 0.3.0 or later: its home (the calendar) was put in place then. */
const JOURNAL_HOME_SETTING = 'journalHome'
/** The version of the built-in word lists this journal has taken in (defaults.ts WORD_LISTS_VERSION). */
export const JOURNAL_WORDS_SETTING = 'journalWords'
/**
 * The said-only mark of every entry that has one ("Log a trade" told to Q), kept beside the entries
 * as `{ version: 1, marks: { [entryId]: SaidMark } }`. Q 0.8.1 knows no such mark: it reads such an
 * entry as a taken trade and drops the mark when it saves it, but leaves this row alone (it never
 * touches a setting it does not know). Kept in step by every write here, in the same transaction;
 * `restoreSaidMarks` puts each mark back at the next start of this version.
 */
const SAID_MARKS_SETTING = 'saidMarks'
/**
 * Set at the first start with the rule that a trade he typed is said only until a file confirms it
 * (math.ts `isSaidOnly`), as `{ version: 1, at, count }`: the moment, and how many trades he had
 * typed with no file behind them then (`noticeTypedSaid`). Only that: nothing of his is changed for
 * the rule, which is worked out from each entry every time. Q 0.8.1 leaves the row alone.
 */
const SAID_TYPED_NOTICE_SETTING = 'saidTypedNotice'
/**
 * The id of every entry in the Funded calendar (shared/trades/book.ts), kept beside the entries as
 * `{ version: 1, ids }`. 0.9.0 and Q 0.8.1 know no calendar: they drop `book` when they save an
 * entry, which would put a Funded trade or day page in Eval without a word. Kept in step by every
 * write here, in the same transaction; `restoreFundedEntries` puts the key back at the next start
 * of this version. Not in backups: `insertImportedEntry` rebuilds it from the entries restored.
 */
const FUNDED_SETTING = 'fundedEntries'
/**
 * The same for a trade that stands in both calendars: the ids of its Funded parts (`Leg.book`), by
 * entry, as `{ version: 1, legs }`. An older version drops those marks with the rest it does not know.
 */
const FUNDED_PARTS_SETTING = 'fundedParts'

/** Set once the file has been written anew without the remains of what was deleted before 1.0.0 (`wipeOldRemains`). */
const WIPED_SETTING = 'wipedRemains'

const isSaidMark = (value: unknown): value is SaidMark => {
  const mark = value as Partial<SaidMark> | null
  return typeof mark === 'object' && mark !== null && typeof mark.at === 'number' && Number.isFinite(mark.at) && (mark.via === 'voice' || mark.via === 'typed')
}

export interface DbOptions {
  now?: () => number
  /** Directory for the pre-migration safety copy. Defaults to "backups" beside the database. */
  backupDir?: string
}

/** How long one statement may wait for another program to let go of the file: at the start, and while the app runs. */
const STARTING_BUSY_MS = 4000
const RUNNING_BUSY_MS = 250

/** Another program holds the notes file at this moment. Nothing was written; the same call can be made again. */
export const isHeldElsewhere = (error: unknown): boolean => error instanceof Error && ((error as { errcode?: number }).errcode === 5 || error.message.includes('database is locked'))

/** What changes with every change to a note or a trade. */
const STAMP = `revision || '.' || updated_at || '.' || created_at || '.' || IFNULL(deleted_at, '')`

export const newRowId = (): string => randomUUID()

export class NotesDb {
  private readonly db: DatabaseSync
  private readonly now: () => number
  private readonly statements = new Map<string, StatementSync>()
  private txDepth = 0
  private closed = false
  /** The kept one-minute candles of each trading day (candles.ts). */
  readonly candles: CandleRows

  constructor(
    public readonly file: string,
    options: DbOptions = {}
  ) {
    this.now = options.now ?? Date.now
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    const existed = file !== ':memory:' && existsSync(file)
    this.db = new DatabaseSync(file)
    // WAL keeps readers and the single writer from blocking each other and survives an app
    // crash; synchronous=FULL additionally asks the OS to flush each commit to disk.
    this.db.exec(`PRAGMA busy_timeout = ${STARTING_BUSY_MS}; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;`)
    this.migrate(existed, options.backupDir ?? (file === ':memory:' ? null : join(dirname(file), 'backups')))
    this.repairNumbers()
    // Not a migration: the file keeps its number, so an older version still opens it.
    this.candles = new CandleRows(this.db)
    // At the start it is worth waiting for a program that holds the file (a virus scan, a backup
    // tool). Once the window is there, waiting would hold up the window and his hotkeys: whoever
    // asked tries again (ipc.ts), and nothing stands still meanwhile.
    this.waitLonger(false)
  }

  private migrate(existed: boolean, backupDir: string | null): void {
    const current = this.userVersion()
    if (current > SCHEMA_VERSION) {
      this.db.close()
      this.closed = true
      throw new SchemaTooNewError(current)
    }
    if (current === SCHEMA_VERSION) return
    if (existed && current > 0 && backupDir) {
      mkdirSync(backupDir, { recursive: true })
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
      copyFileSync(this.file, join(backupDir, `notes-schema-v${current}-${this.now()}.db`))
    }
    for (let version = current; version < SCHEMA_VERSION; version++) {
      const migration = MIGRATIONS[version]
      if (!migration) throw new Error(`Missing migration from schema ${version}.`)
      this.transaction(() => {
        migration(this.db)
        this.db.exec(`PRAGMA user_version = ${version + 1}`)
      })
    }
  }

  /**
   * One number JavaScript cannot hold (a date or a revision past 2^53) makes SQLite's reader refuse
   * the whole list, so every note would be out of reach for the sake of one. Put right at open.
   */
  private repairNumbers(): void {
    const count = (sql: string): number => Number((this.db.prepare(sql).get() as { n: number }).n)
    for (const table of ['notes', 'trades']) {
      for (const column of ['created_at', 'updated_at', 'deleted_at']) {
        const bad = `${column} IS NOT NULL AND (typeof(${column}) != 'integer' OR ${column} NOT BETWEEN 0 AND 8640000000000000)`
        if (count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${bad}`) > 0) this.db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${bad}`).run(this.now())
      }
      const bad = `typeof(revision) != 'integer' OR revision NOT BETWEEN 1 AND 9007199254740991`
      if (count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${bad}`) > 0) this.db.exec(`UPDATE ${table} SET revision = 1 WHERE ${bad}`)
    }
  }

  private userVersion(): number {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
    return Number(row?.user_version ?? 0)
  }

  schemaVersion(): number {
    return this.userVersion()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.statements.clear()
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
    } catch {
      // Checkpointing is best effort; the WAL is replayed on next open either way.
    }
    this.db.close()
  }

  /**
   * Everything in it as it is now, written to a file of its own by SQLite, on another thread and
   * through a door of its own: his saves neither wait for it nor disturb it.
   */
  async copyTo(target: string): Promise<void> {
    const reader = new DatabaseSync(this.file, { readOnly: true })
    try {
      // All its pages in one go: what is saved meanwhile never makes it begin again.
      await backup(reader, target, { rate: 1_000_000_000 })
    } finally {
      reader.close()
    }
  }

  /**
   * What he deleted for good before the app wiped it (secure_delete, 1.0.0) can still lie in the
   * unused parts of the file. Once in the life of a notes file it is written anew without them:
   * at a quit, when nobody waits for it. True when this call did it.
   */
  wipeOldRemains(): boolean {
    if (this.getSetting(WIPED_SETTING)) return false
    this.db.exec('VACUUM')
    this.setSetting(WIPED_SETTING, { at: this.now() })
    return true
  }

  /** Force everything committed so far into the main database file. */
  checkpoint(): void {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
  }

  private stmt(sql: string): StatementSync {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.db.prepare(sql)
      this.statements.set(sql, statement)
    }
    return statement
  }

  /** Run `fn` atomically. Nested calls join the outer transaction. */
  transaction<T>(fn: () => T): T {
    if (this.txDepth > 0) {
      this.txDepth++
      try {
        return fn()
      } finally {
        this.txDepth--
      }
    }
    this.db.exec('BEGIN IMMEDIATE')
    this.txDepth = 1
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // The original error is the one worth reporting.
      }
      // Rows that left the journal are back: where each trade of a file is, is read again.
      this.keyRows = null
      throw error
    } finally {
      this.txDepth = 0
    }
  }

  // ---------------------------------------------------------------- notes

  private toNote(row: NoteRow): NoteRecord {
    let content: RichDoc
    try {
      content = sanitizeDoc(JSON.parse(row.content_json))
    } catch {
      // Never fail to load a note: fall back to its stored plain text.
      content = {
        type: 'doc',
        content: row.plain_text.split('\n').map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' }))
      }
    }
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      content,
      plainText: row.plain_text,
      captions: row.captions_text,
      tags: safeJson<string[]>(row.tags_json, []),
      collapsed: row.collapsed === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      revision: row.revision,
      extra: safeJson<Record<string, unknown>>(row.extra_json, {}),
      trashOrigin: row.trash_origin_json ? safeJson<TrashOrigin | null>(row.trash_origin_json, null) : null
    }
  }

  getNote(id: string): NoteRecord | null {
    const row = this.stmt('SELECT * FROM notes WHERE id = ?').get(id) as NoteRow | undefined
    return row ? this.toNote(row) : null
  }

  listLive(): Note[] {
    const rows = this.stmt('SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY created_at').all() as unknown as NoteRow[]
    return rows.map((r) => stripInternal(this.toNote(r)))
  }

  /** The live note whose extra field `key` holds `value` (the oldest, should there be several). */
  findLiveByExtra(key: string, value: string): Note | null {
    const row = this.stmt(`SELECT * FROM notes WHERE deleted_at IS NULL AND json_valid(extra_json) AND json_extract(extra_json, '$.' || ?) = ? ORDER BY created_at LIMIT 1`).get(key, value) as NoteRow | undefined
    return row ? stripInternal(this.toNote(row)) : null
  }

  listTrash(): NoteRecord[] {
    const rows = this.stmt('SELECT * FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all() as unknown as NoteRow[]
    return rows.map((r) => this.toNote(r))
  }

  listAll(): NoteRecord[] {
    const rows = this.stmt('SELECT * FROM notes ORDER BY created_at').all() as unknown as NoteRow[]
    return rows.map((r) => this.toNote(r))
  }

  liveIds(): string[] {
    return (this.stmt('SELECT id FROM notes WHERE deleted_at IS NULL ORDER BY created_at').all() as Array<{ id: string }>).map((r) => r.id)
  }

  countLive(): number {
    return Number((this.stmt('SELECT COUNT(*) AS n FROM notes WHERE deleted_at IS NULL').get() as { n: number }).n)
  }

  /** Everything in Trash: notes and journal entries together, as the Trash panel shows them. */
  countTrash(): number {
    return Number(
      (this.stmt('SELECT (SELECT COUNT(*) FROM notes WHERE deleted_at IS NOT NULL) + (SELECT COUNT(*) FROM trades WHERE deleted_at IS NOT NULL) AS n').get() as { n: number }).n
    )
  }

  private linkAttachments(noteId: string, doc: RichDoc): void {
    this.stmt('DELETE FROM note_attachments WHERE note_id = ?').run(noteId)
    const insert = this.stmt('INSERT OR IGNORE INTO note_attachments (note_id, attachment_id) VALUES (?, ?)')
    for (const attachmentId of collectAttachmentIds(doc)) insert.run(noteId, attachmentId)
  }

  /**
   * Insert a new note and place it on the board in one transaction. `extra` is set only by the
   * main process itself (the session log marks its date there); the window cannot set it. The
   * one exception is the q switch (`input.q`, shared/qSwitch.ts), when he flipped it before the
   * note was first written: it goes in extra.q, and only there.
   */
  createNote(input: CreateNoteInput, extra: Record<string, unknown> = {}): CreateNoteResult {
    if (!isValidId(input.id)) throw new Error('Invalid note ID.')
    const content = sanitizeDoc(input.content)
    const title = sanitizeTitle(input.title)
    const tags = sanitizeTags(input.tags)
    const stored = input.q ? setQ({ extra }, input.q.on, input.q.at) : extra
    return this.transaction(() => {
      if (this.getNote(input.id)) throw new Error('A note with this ID already exists.')
      const now = this.now()
      this.stmt(
        `INSERT INTO notes (id, kind, title, content_json, plain_text, captions_text, tags_json, created_at, updated_at, revision, extra_json)
         VALUES (?, 'note', ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(input.id, title, JSON.stringify(content), extractPlainText(content), extractCaptions(content), JSON.stringify(tags), now, now, JSON.stringify(stored))
      this.keepTimes(input.id, content, 1)
      this.linkAttachments(input.id, content)
      const live = this.liveIds()
      const board = this.readBoard()
      const before = normalizeLayout(this.layoutOf(board), live.filter((id) => id !== input.id), newRowId)
      const layout = this.writeBoard(board, insertNote(before, input.id, input.placement, newRowId), live)
      return { note: stripInternal(this.getNote(input.id)!), layout }
    })
  }

  /**
   * Save an edit. The caller names the revision its edit was based on; if the stored note
   * has moved on since, the save is stale and is rejected instead of overwriting newer text.
   * `replacing` is told what an edit is about to replace, and with what (store/history.ts).
   */
  saveNote(input: SaveNoteInput, replacing?: (stored: NoteRecord, next: Pick<NoteRecord, 'title' | 'content' | 'tags'>) => void): SaveNoteResult {
    return this.transaction((): SaveNoteResult => {
      const current = this.getNote(input.id)
      if (!current || current.deletedAt !== null) return { ok: false, reason: 'missing' }
      if (current.revision !== input.expectedRevision) return { ok: false, reason: 'stale', current: stripInternal(current) }

      const content = input.content !== undefined ? sanitizeDoc(input.content) : current.content
      const title = input.title !== undefined ? sanitizeTitle(input.title) : current.title
      const tags = input.tags !== undefined ? sanitizeTags(input.tags) : current.tags
      const collapsed = input.collapsed !== undefined ? input.collapsed : current.collapsed
      const contentJson = JSON.stringify(content)
      const tagsJson = JSON.stringify(tags)
      // An edit is a save that leaves the note different: its text, its title or its tags. A save
      // that carries the same words again (typed and taken back, or sent twice) is not one, and
      // neither is collapsing, which is a view preference, nor flipping the q switch, which says
      // whether q may read the note and changes none of its words. Only an edit moves "recently
      // edited" and the note's Edited stamp.
      const edited = contentJson !== JSON.stringify(current.content) || title !== current.title || tagsJson !== JSON.stringify(current.tags)
      const updatedAt = edited ? this.now() : current.updatedAt
      if (edited) replacing?.(current, { title, content, tags })

      this.stmt(
        `UPDATE notes SET title = ?, content_json = ?, plain_text = ?, captions_text = ?, tags_json = ?, collapsed = ?,
           updated_at = ?, revision = revision + 1 WHERE id = ?`
      ).run(title, contentJson, extractPlainText(content), extractCaptions(content), tagsJson, collapsed ? 1 : 0, updatedAt, input.id)
      this.keepTimes(input.id, content, current.revision + 1)
      // The q switch goes in extra.q; whatever else extra holds (a session log's date) stays.
      if (input.q !== undefined) this.stmt('UPDATE notes SET extra_json = ? WHERE id = ?').run(JSON.stringify(setQ(current, input.q.on, input.q.at)), input.id)
      if (input.content !== undefined) this.linkAttachments(input.id, content)
      return { ok: true, note: stripInternal(this.getNote(input.id)!) }
    })
  }

  /** The times of a note's lines beside the note (lineTimes.ts), in step with what is stored of it. */
  private keepTimes(id: string, content: RichDoc, revision: number): void {
    const lines = lineTimes(content)
    if (lines) this.setSetting(TIMES_ROW + id, { version: 1, revision, lines })
    else this.deleteSetting(TIMES_ROW + id)
  }

  /**
   * At start-up: put the time back on every line and picture that an older version saved without it
   * (lineTimes.ts), before Q or the note shows one as if it never had a time. Only the notes that
   * were saved since their row was written are looked at. A note with times and no row yet gets one;
   * the row of a note gone for good goes. The note's time of last change stays: he changed nothing.
   * Returns how many notes got times back.
   */
  restoreLineTimes(): number {
    return this.transaction(() => {
      const rows = this.stmt(
        `SELECT s.key AS key, n.id AS id FROM settings AS s LEFT JOIN notes AS n ON n.id = substr(s.key, ${TIMES_ROW.length + 1})
         WHERE substr(s.key, 1, ${TIMES_ROW.length}) = '${TIMES_ROW}'
           AND (n.id IS NULL OR (CASE WHEN json_valid(s.value_json) THEN json_extract(s.value_json, '$.revision') END) IS NOT n.revision)`
      ).all() as Array<{ key: string; id: string | null }>
      const unlisted = this.stmt(
        `SELECT id FROM notes WHERE instr(content_json, '"writtenAt"') > 0 AND NOT EXISTS (SELECT 1 FROM settings WHERE key = '${TIMES_ROW}' || notes.id)`
      ).all() as Array<{ id: string }>
      let restored = 0
      for (const row of rows) {
        const note = row.id === null ? null : this.getNote(row.id)
        if (!note) {
          this.deleteSetting(row.key)
          continue
        }
        const put = withLineTimes(note.content, readLineTimes(this.getSetting(row.key)))
        const content = put ? sanitizeDoc(put) : note.content
        if (put) {
          this.stmt('UPDATE notes SET content_json = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(content), note.id)
          restored++
        }
        this.keepTimes(note.id, content, note.revision + (put ? 1 : 0))
      }
      for (const { id } of unlisted) {
        const note = this.getNote(id)
        if (note) this.keepTimes(id, note.content, note.revision)
      }
      return restored
    })
  }

  /**
   * Store the q switch a merge restore settled on for a note it found both here and in the
   * backup (backup.ts): only extra.q changes. His words, the Edited stamp and the rest of extra
   * stay; the revision moves on, so a copy open in the window saves on top of it. A note in the
   * Trash keeps it too, for when he restores it. False when there is no such note.
   */
  setNoteQ(id: string, mark: QMark): boolean {
    return this.transaction(() => {
      const current = this.getNote(id)
      if (!current) return false
      this.stmt('UPDATE notes SET extra_json = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(setQ(current, mark.on, mark.at)), id)
      return true
    })
  }

  /**
   * Permanently remove a note that has no content. Refuses to touch a note that still has a
   * title, text or an image, so this path can never destroy writing.
   */
  discardEmptyNote(id: string): boolean {
    return this.transaction(() => {
      const note = this.getNote(id)
      if (!note) return true
      if (!isContentEmpty(note.title, note.content)) return false
      this.stmt('DELETE FROM notes WHERE id = ?').run(id)
      this.saveLayout(this.getLayout())
      return true
    })
  }

  /** Move a note to Trash, remembering its board position. The board without it; null when it is not on the board. */
  trashNote(id: string): BoardLayout | null {
    return this.transaction(() => {
      const note = this.getNote(id)
      if (!note || note.deletedAt !== null) return null
      const live = this.liveIds()
      const board = this.readBoard()
      const before = normalizeLayout(this.layoutOf(board), live, newRowId)
      const origin = trashOriginOf(before, id)
      this.stmt('UPDATE notes SET deleted_at = ?, trash_origin_json = ? WHERE id = ?').run(this.now(), origin ? JSON.stringify(origin) : null, id)
      return this.writeBoard(board, removeNote(before, id), live.filter((liveId) => liveId !== id))
    })
  }

  /** Bring a note back from Trash to (as near as possible) its old board position. The note, and the board with it. */
  restoreNote(id: string): CreateNoteResult | null {
    return this.transaction(() => {
      const note = this.getNote(id)
      if (!note || note.deletedAt === null) return null
      this.stmt('UPDATE notes SET deleted_at = NULL, trash_origin_json = NULL WHERE id = ?').run(id)
      const live = this.liveIds()
      const board = this.readBoard()
      const before = normalizeLayout(this.layoutOf(board), live.filter((liveId) => liveId !== id), newRowId)
      const layout = this.writeBoard(board, restoreAt(before, id, note.trashOrigin, newRowId), live)
      return { note: stripInternal(this.getNote(id)!), layout }
    })
  }

  /**
   * Permanently delete trashed notes. Returns attachment rows that nothing references any more:
   * an image a journal entry also uses stays, and so does one of `kept` (earlier versions of notes
   * show them, store/history.ts).
   */
  purgeNotes(ids: string[] | 'all', kept?: ReadonlySet<string>): AttachmentRow[] {
    return this.transaction(() => {
      const targets = this.purgeable(ids)
      if (targets.length === 0) return []
      const candidates = new Set<string>()
      const linked = this.stmt('SELECT attachment_id FROM note_attachments WHERE note_id = ?')
      const remove = this.stmt('DELETE FROM notes WHERE id = ?')
      for (const id of targets) {
        for (const row of linked.all(id) as Array<{ attachment_id: string }>) candidates.add(row.attachment_id)
        remove.run(id)
      }
      return this.dropUnreferenced(candidates, kept)
    })
  }

  /** Which of these notes are in Trash, so may be deleted for good. */
  purgeable(ids: string[] | 'all'): string[] {
    return ids === 'all' ? this.listTrash().map((n) => n.id) : ids.filter((id) => this.getNote(id)?.deletedAt != null)
  }

  /** Delete the attachment records among `candidates` that nothing refers to any more, and return them. */
  dropUnreferenced(candidates: Iterable<string>, kept?: ReadonlySet<string>): AttachmentRow[] {
    const orphans: AttachmentRow[] = []
    for (const attachmentId of candidates) {
      if (this.isAttachmentReferenced(attachmentId) || kept?.has(attachmentId)) continue
      const row = this.getAttachment(attachmentId)
      if (row) {
        orphans.push(row)
        this.deleteAttachment(attachmentId)
      }
    }
    return orphans
  }

  // ---------------------------------------------------------------- journal entries

  /**
   * A stored entry. Its data is sanitised again on the way out, so a row written by an older
   * version (or damaged by hand) still loads as a complete EntryData and never fails the journal.
   */
  private toEntry(row: TradeRow): Entry {
    return {
      id: row.id,
      revision: row.revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      data: sanitizeEntryData(safeJson<unknown>(row.data_json, null), row.created_at)
    }
  }

  getEntry(id: string): Entry | null {
    const row = this.stmt('SELECT * FROM trades WHERE id = ?').get(id) as TradeRow | undefined
    return row ? this.toEntry(row) : null
  }

  /** Live entries, drafts included, oldest first. */
  listLiveEntries(): Entry[] {
    return (this.stmt('SELECT * FROM trades WHERE deleted_at IS NULL ORDER BY created_at, id').all() as unknown as TradeRow[]).map((r) => this.toEntry(r))
  }

  listTrashedEntries(): Entry[] {
    return (this.stmt('SELECT * FROM trades WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all() as unknown as TradeRow[]).map((r) => this.toEntry(r))
  }

  /** Every entry, Trash included (used by backup). */
  listAllEntries(): Entry[] {
    return (this.stmt('SELECT * FROM trades ORDER BY created_at, id').all() as unknown as TradeRow[]).map((r) => this.toEntry(r))
  }

  countEntries(): number {
    return Number((this.stmt('SELECT COUNT(*) AS n FROM trades').get() as { n: number }).n)
  }

  /**
   * What is derived from an entry's data, with every write of it: trade_attachments always lists
   * exactly the attachments of its pictures, and `keyRows` where the trades of a file are.
   */
  private linkEntry(entryId: string, data: EntryData): void {
    if (this.keyRows) for (const { key } of data.imported?.trades ?? []) this.noteKey(this.keyRows, key, entryId)
    this.stmt('DELETE FROM trade_attachments WHERE trade_id = ?').run(entryId)
    const insert = this.stmt('INSERT OR IGNORE INTO trade_attachments (trade_id, attachment_id) VALUES (?, ?)')
    for (const attachmentId of entryAttachmentIds(data)) insert.run(entryId, attachmentId)
  }

  /**
   * The live entries, other than `id`, that hold one of these trades of a platform's file. One
   * trade is on one live entry, whatever path writes it (shared import/once.ts): every write of an
   * entry here asks.
   */
  private holdersOf(id: string, data: EntryData): Entry[] {
    const keys = (data.imported?.trades ?? []).map((trade) => trade.key)
    if (keys.length === 0) return []
    const rows = (this.keyRows ??= this.readKeyRows())
    const ids = new Set(keys.flatMap((key) => [...(rows.get(key) ?? [])]))
    ids.delete(id)
    return holding({ id, data }, [...ids].flatMap((other) => this.getEntry(other) ?? []))
  }

  /**
   * Which rows hold, or held, a trade of a file, by its key: read once, then kept in step by
   * `linkEntry`. It only says which rows to look at (one since changed, trashed or gone is seen to
   * be so when it is read), so that putting thousands of trades back from a backup does not read
   * the whole journal for each of them.
   */
  private keyRows: Map<string, Set<string>> | null = null

  private readKeyRows(): Map<string, Set<string>> {
    const rows = new Map<string, Set<string>>()
    const stored = this.stmt(
      `SELECT t.id AS id, json_extract(m.value, '$.key') AS key FROM trades AS t, json_each(CASE WHEN json_valid(t.data_json) THEN t.data_json ELSE '{}' END, '$.imported.trades') AS m`
    ).all() as Array<{ id: string; key: unknown }>
    for (const { id, key } of stored) if (typeof key === 'string') this.noteKey(rows, key, id)
    return rows
  }

  private noteKey(rows: Map<string, Set<string>>, key: string, id: string): void {
    const ids = rows.get(key)
    if (ids) ids.add(id)
    else rows.set(key, new Set([id]))
  }

  /** Refuse to write a trade another live entry holds. `before`: what this entry held already (an old journal may hold one twice; writing on it still works). */
  private refuseSecond(id: string, data: EntryData, before: EntryData | null): void {
    const own = new Set(before ? orderKeys(before) : [])
    if (orderKeys(data).every((key) => own.has(key))) return
    const taken = new Set(orderKeys(data).filter((key) => !own.has(key)))
    if (this.holdersOf(id, data).some((other) => orderKeys(other.data).some((key) => taken.has(key)))) throw new Error('This trade is in the journal already.')
  }

  /** Store a new entry. The id is made in the window; the data is sanitised here. */
  createEntry(input: CreateEntryInput): Entry {
    if (!isRowId(input.id)) throw new Error('Invalid entry ID.')
    return this.transaction(() => {
      if (this.getEntry(input.id)) throw new Error('An entry with this ID already exists.')
      const now = this.now()
      const data = sanitizeEntryData(input.data, now)
      this.refuseSecond(input.id, data, null)
      this.stmt('INSERT INTO trades (id, data_json, created_at, updated_at, revision) VALUES (?, ?, ?, ?, 1)').run(input.id, JSON.stringify(data), now, now)
      this.linkEntry(input.id, data)
      this.keepSaidMark(input.id, data.said, null)
      this.keepFunded(input.id, data, null)
      return this.getEntry(input.id)!
    })
  }

  /**
   * Save an entry, as notes are saved: the caller names the revision its edit was based on, and
   * a save based on an older one is turned away with the stored entry instead of overwriting it.
   */
  saveEntry(input: SaveEntryInput): SaveEntryResult {
    return this.transaction((): SaveEntryResult => {
      const current = this.getEntry(input.id)
      if (!current || current.deletedAt !== null) return { status: 'missing' }
      if (current.revision !== input.expectedRevision) return { status: 'stale', current }
      const now = this.now()
      const data = sanitizeEntryData(input.data, now)
      this.refuseSecond(input.id, data, current.data)
      this.writeEntry(current, data, now)
      return { status: 'ok', entry: this.getEntry(input.id)! }
    })
  }

  /** An entry here with what a backup had besides (shared together.ts). */
  gainFromBackup(id: string, data: EntryData): void {
    const entry = this.getEntry(id)
    if (entry) this.writeEntry(entry, sanitizeEntryData(data, entry.createdAt))
  }

  /** The one way a stored entry's data is replaced: its pictures, its said mark and its calendar's row go with it. */
  private writeEntry(current: Entry, data: EntryData, at = this.now()): void {
    this.stmt('UPDATE trades SET data_json = ?, updated_at = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(data), at, current.id)
    this.linkEntry(current.id, data)
    this.keepSaidMark(current.id, data.said, current.data.said)
    this.keepFunded(current.id, data, current.data)
  }

  /** The said-only marks kept beside the entries (SAID_MARKS_SETTING), by entry id. */
  private saidMarks(): Record<string, SaidMark> {
    const stored = this.getSetting<{ marks?: unknown }>(SAID_MARKS_SETTING)
    const marks: Record<string, SaidMark> = {}
    if (typeof stored?.marks !== 'object' || stored.marks === null) return marks
    for (const [id, mark] of Object.entries(stored.marks)) if (isSaidMark(mark)) marks[id] = { at: mark.at, via: mark.via }
    return marks
  }

  /**
   * Keep the marks beside the entries in step with an entry written here: its mark is noted, and a
   * mark this version took away itself goes from the row too. Nothing to do for the many entries
   * that never had one.
   */
  private keepSaidMark(id: string, mark: SaidMark | null | undefined, before: SaidMark | null | undefined): void {
    if (!mark && !before) return
    const marks = this.saidMarks()
    const kept = marks[id]
    if (mark) {
      if (kept && kept.at === mark.at && kept.via === mark.via) return
      marks[id] = { at: mark.at, via: mark.via }
    } else {
      if (!kept) return
      delete marks[id]
    }
    this.setSetting(SAID_MARKS_SETTING, { version: 1, marks })
  }

  /**
   * At start-up: put the said-only mark back on every entry an older version saved without it, so
   * a trade he only told Q keeps the record that he told Q (how the page and the import speak of
   * it). It is in no figure until a file confirms it, with the mark or without it: the rule is
   * worked out from what the entry holds (math.ts `isSaidOnly`), and 0.8.1 counted it. Entries gone
   * for good leave the row. The entry's time of last change stays: he changed nothing. Returns how
   * many are said only again. One whose fill a file brought in the meantime (0.8.1's import) gets
   * its mark back too, as the record that he told Q first, and stays counted.
   */
  restoreSaidMarks(): number {
    const marks = this.saidMarks()
    if (Object.keys(marks).length === 0) return 0
    return this.transaction(() => {
      // Only the entries without a mark now, and the ones that are gone. A row damaged by hand is
      // left exactly as it is.
      const rows = this.stmt(
        `SELECT m.key AS id, t.id IS NULL AS gone FROM json_each(?) AS m LEFT JOIN trades AS t ON t.id = m.key
         WHERE t.id IS NULL OR (CASE WHEN json_valid(t.data_json) THEN json_type(t.data_json, '$.said') IS NOT 'object' ELSE 0 END)`
      ).all(JSON.stringify(marks)) as Array<{ id: string; gone: number }>
      let restored = 0
      let dropped = false
      for (const row of rows) {
        if (row.gone) {
          delete marks[row.id]
          dropped = true
          continue
        }
        const entry = this.getEntry(row.id)
        if (!entry || entry.data.said) continue
        const data = sanitizeEntryData({ ...entry.data, said: marks[row.id] }, entry.createdAt)
        if (!data.said) continue
        this.stmt('UPDATE trades SET data_json = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(data), row.id)
        if (isSaidOnly(data)) restored++
      }
      if (dropped) this.setSetting(SAID_MARKS_SETTING, { version: 1, marks })
      return restored
    })
  }

  /** The entries in the Funded calendar as the row beside them lists them (FUNDED_SETTING). */
  private fundedIds(): string[] {
    const stored = this.getSetting<{ ids?: unknown }>(FUNDED_SETTING)
    if (!stored || !Array.isArray(stored.ids)) return []
    return [...new Set(stored.ids.filter((id): id is string => typeof id === 'string'))]
  }

  /** The Funded parts of trades that stand in both calendars, by entry (FUNDED_PARTS_SETTING). */
  private fundedParts(): Record<string, string[]> {
    const stored = this.getSetting<{ legs?: unknown }>(FUNDED_PARTS_SETTING)
    if (typeof stored?.legs !== 'object' || stored.legs === null) return {}
    const parts = Object.entries(stored.legs).map(([id, legs]): [string, string[]] => [id, Array.isArray(legs) ? legs.filter((leg): leg is string => typeof leg === 'string') : []])
    return Object.fromEntries(parts.filter(([, legs]) => legs.length > 0))
  }

  /**
   * Keep the rows beside the entries in step with an entry written here: a Funded entry is listed,
   * and so are the Funded parts of one that stands in both calendars; what is no longer Funded
   * leaves its row. `before`: what the entry was, or 'listed' when the rows may hold this id already
   * (a backup brings it in). An Eval entry that never was Funded costs nothing.
   */
  private keepFunded(id: string, data: EntryData, before: EntryData | 'listed' | null): void {
    const partsOf = (entry: EntryData): string[] => entry.legs.filter((leg) => leg.book === 'funded').map((leg) => leg.id)
    const touched = (entry: EntryData): boolean => entry.book === 'funded' || partsOf(entry).length > 0
    if (before !== 'listed' && !touched(data) && !(before && touched(before))) return
    const funded = data.book === 'funded'
    const ids = this.fundedIds()
    if (ids.includes(id) !== funded) this.setSetting(FUNDED_SETTING, { version: 1, ids: funded ? [...ids, id] : ids.filter((other) => other !== id) })
    const own = partsOf(data)
    const { [id]: held = [], ...others } = this.fundedParts()
    if (held.join() !== own.join()) this.setSetting(FUNDED_PARTS_SETTING, { version: 1, legs: own.length === 0 ? others : { ...others, [id]: own } })
  }

  /**
   * At start-up: put the Funded calendar back on every entry, and on every account's part of one,
   * that an older version saved without it (0.9.0 and Q 0.8.1 drop the keys they do not know), so a
   * Funded trade or day page never moves to Eval behind his back. Entries gone for good leave the
   * rows. The entry's time of last change stays: he changed nothing. A row damaged by hand is left
   * exactly as it is. Returns how many were put back.
   */
  restoreFundedEntries(): number {
    const ids = this.fundedIds()
    const parts = this.fundedParts()
    if (ids.length === 0 && Object.keys(parts).length === 0) return 0
    return this.transaction(() => {
      // Only the entries that lost the key, and the ones that are gone.
      const rows = this.stmt(
        `SELECT f.value AS id, t.id IS NULL AS gone FROM json_each(?) AS f LEFT JOIN trades AS t ON t.id = f.value
         WHERE t.id IS NULL OR (CASE WHEN json_valid(t.data_json) THEN json_extract(t.data_json, '$.book') IS NOT 'funded' ELSE 0 END)`
      ).all(JSON.stringify(ids)) as Array<{ id: string; gone: number }>
      let restored = 0
      const put = (entry: Entry, data: EntryData): void => {
        this.stmt('UPDATE trades SET data_json = ?, revision = revision + 1 WHERE id = ?').run(JSON.stringify(sanitizeEntryData(data, entry.createdAt)), entry.id)
        restored++
      }
      const gone = new Set<string>()
      for (const row of rows) {
        if (row.gone) {
          gone.add(row.id)
          continue
        }
        const entry = this.getEntry(row.id)
        if (entry && entry.data.book !== 'funded') put(entry, { ...entry.data, book: 'funded' })
      }
      if (gone.size > 0) this.setSetting(FUNDED_SETTING, { version: 1, ids: ids.filter((id) => !gone.has(id)) })

      // Those with a Funded part that say so nowhere now: a save there drops every mark of the entry.
      const lost = this.stmt(
        `SELECT f.key AS id FROM json_each(?) AS f LEFT JOIN trades AS t ON t.id = f.key
         WHERE t.id IS NULL OR (json_valid(t.data_json) AND instr(t.data_json, '"book":"funded"') = 0)`
      ).all(JSON.stringify(parts)) as Array<{ id: string }>
      // One an older version moved to Funded whole is a Funded trade now, and no longer in parts.
      const over = new Set(this.fundedIds().filter((id) => parts[id]))
      for (const row of lost) {
        const entry = this.getEntry(row.id)
        const data = entry && withPartBooks(entry.data, (leg) => (parts[row.id]!.includes(leg.id) ? 'funded' : 'eval'))
        if (!entry || !data || data === entry.data) {
          // Gone, or none of its Funded accounts is on it any more: there is nothing to keep.
          over.add(row.id)
          continue
        }
        put(entry, data)
        // With every account of the other calendar taken off there, it is a Funded trade now, listed as one.
        this.keepFunded(row.id, data, 'listed')
      }
      if (over.size > 0) this.setSetting(FUNDED_PARTS_SETTING, { version: 1, legs: Object.fromEntries(Object.entries(this.fundedParts()).filter(([id]) => !over.has(id))) })
      return restored
    })
  }

  /**
   * At the first start with the rule that a trade he typed is said only until a file confirms it:
   * how many trades from his own words (typed in the journal, or told to Q in 0.8.1, which kept no
   * mark) no file has confirmed, for the one notice that says so ("12 trades from your own words
   * have no copier file behind them, …"). An observation or a thought is no trade (math.ts
   * `isSaidOnly`) and is not counted. Every later start, 0: the notice is said once in a journal's
   * life, even when there was nothing to say. Only its row is written (SAID_TYPED_NOTICE_SETTING);
   * no entry is changed. Run after `restoreSaidMarks`, so a trade he told Q in this version is never
   * counted with them.
   */
  noticeTypedSaid(): number {
    return this.transaction(() => {
      if (this.getSetting<unknown>(SAID_TYPED_NOTICE_SETTING) != null) return 0
      let count = 0
      for (const entry of this.listLiveEntries()) if (!entry.data.draft && isTypedSaidOnly(entry.data)) count++
      this.setSetting(SAID_TYPED_NOTICE_SETTING, { version: 1, at: this.now(), count })
      return count
    })
  }

  /**
   * `undone`: an import he took back moved it, he did not throw it away. It is marked so
   * (ImportMark.undone), and the same file again offers it as new instead of "Back from Trash".
   */
  trashEntry(id: string, undone = false): boolean {
    return this.transaction(() => {
      const entry = undone ? this.getEntry(id) : null
      if (entry?.deletedAt === null && entry.data.imported) this.writeEntry(entry, { ...entry.data, imported: { ...entry.data.imported, undone: true } })
      return this.stmt('UPDATE trades SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(this.now(), id).changes > 0
    })
  }

  /**
   * Bring an entry back from Trash; null when it is not there. When the journal holds its trade
   * already (the same file was imported again since), one of the two is kept (shared
   * import/once.ts `comingBack`): this one takes the place of one that has nothing of his, with
   * that one's numbers, and that one goes to Trash (`instead`); otherwise it stays in Trash
   * (`here`: the one that is the trade).
   */
  restoreEntry(id: string): { entry: Entry; instead: string | null; was: EntryData | null } | { entry: null; here: Entry } | null {
    return this.transaction(() => {
      const entry = this.getEntry(id)
      if (!entry || entry.deletedAt === null) return null
      const back = comingBack(entry, this.holdersOf(id, entry.data))
      if (back.is === 'stays') return { entry: null, here: back.here }
      if (back.is === 'takes') this.trashEntry(back.instead.id)
      this.stmt('UPDATE trades SET deleted_at = NULL WHERE id = ?').run(id)
      const wanted = back.is === 'takes' ? back.data : entry.data
      // Back in the journal, it is no longer one an undone import put away.
      const { undone, ...mark } = wanted.imported ?? {}
      if (back.is === 'takes' || undone) this.writeEntry(entry, sanitizeEntryData({ ...wanted, imported: wanted.imported ? mark : null }, entry.createdAt))
      return { entry: this.getEntry(id)!, instead: back.is === 'takes' ? back.instead.id : null, was: back.is === 'takes' ? entry.data : null }
    })
  }

  /**
   * At start-up: a trade an older version stored twice (its trade was in Trash, came in again from
   * the same file, and was restored) is kept once, and the other copy goes to Trash (shared
   * import/once.ts `doubled`). Returns how many went, for the one line that says so. 0 at nearly
   * every start: nothing here writes a second one.
   */
  settleDoubled(): number {
    return this.transaction(() => {
      const keys = this.stmt(
        `SELECT json_extract(m.value, '$.key') AS key FROM trades AS t, json_each(CASE WHEN json_valid(t.data_json) THEN t.data_json ELSE '{}' END, '$.imported.trades') AS m
         WHERE t.deleted_at IS NULL GROUP BY 1 HAVING COUNT(DISTINCT t.id) > 1`
      ).all() as Array<{ key: string }>
      if (keys.length === 0) return 0
      const wanted = new Set(keys.map((row) => row.key))
      const { keep, drop } = doubled(this.listLiveEntries().filter((entry) => !entry.data.draft && entry.data.imported?.trades.some((item) => wanted.has(item.key))))
      for (const id of drop) this.trashEntry(id)
      for (const { id, data } of keep) this.writeEntry(this.getEntry(id)!, data)
      return drop.length
    })
  }

  /**
   * Permanently remove the unsent text of the box once it holds nothing. Refuses anything else:
   * an entry that was sent, or one that still has a word or a picture, can only go by way of Trash.
   */
  discardEmptyEntry(id: string): boolean {
    return this.transaction(() => {
      const entry = this.getEntry(id)
      if (!entry) return true
      if (!entry.data.draft || !isEmptyEntry(entry.data)) return false
      this.stmt('DELETE FROM trades WHERE id = ?').run(id)
      return true
    })
  }

  /** Permanently delete trashed entries. Returns attachment rows that nothing references any more. */
  purgeEntries(ids: string[] | 'all', kept?: ReadonlySet<string>): AttachmentRow[] {
    return this.transaction(() => {
      const trashed = this.stmt('SELECT id FROM trades WHERE deleted_at IS NOT NULL').all() as Array<{ id: string }>
      const wanted = ids === 'all' ? null : new Set(ids)
      const targets = trashed.map((r) => r.id).filter((id) => wanted === null || wanted.has(id))
      if (targets.length === 0) return []
      const candidates = new Set<string>()
      const linked = this.stmt('SELECT attachment_id FROM trade_attachments WHERE trade_id = ?')
      const remove = this.stmt('DELETE FROM trades WHERE id = ?')
      for (const id of targets) {
        for (const row of linked.all(id) as Array<{ attachment_id: string }>) candidates.add(row.attachment_id)
        remove.run(id)
      }
      return this.dropUnreferenced(candidates, kept)
    })
  }

  // ---------------------------------------------------------------- journal config

  /** Whether no journal was started here: no stored config, and no entry, live or trashed. */
  journalIsNew(): boolean {
    return this.getSetting<unknown>(JOURNAL_SETTING) === undefined && this.countEntries() === 0
  }

  /** The journal's config. What is missing or unreadable is what a new journal starts with. */
  getJournalConfig(): JournalConfig {
    return sanitizeJournalConfig(this.getSetting<unknown>(JOURNAL_SETTING))
  }

  /**
   * The Trades tab is being opened. Three things happen here, each once in a journal's life:
   *
   *   A NEW journal (no stored config and no entry, live or trashed) starts on this computer's
   *   clock, with the sessions and killzones at their New York hours (DAY.md 3), and is stored at
   *   once so its clock never moves with the computer afterwards. A journal that already holds
   *   entries keeps the clock it was written on.
   *
   *   A journal of before 0.3.0 that was last left on the list opens on the calendar this one
   *   time (DAY.md 5.1); from then on the view he chooses is remembered as before.
   *
   *   A stored journal takes in what the built-in word lists have gained since it last did (a new
   *   state, new spellings of an item still his as built): once per version of the lists, so an
   *   item or a spelling he removes afterwards stays removed (defaults.ts `withNewWords`).
   */
  startJournal(zone: string): void {
    this.transaction(() => {
      const stored = this.getSetting<unknown>(JOURNAL_SETTING)
      const firstOpen = this.getSetting<unknown>(JOURNAL_HOME_SETTING) !== true
      if (stored === undefined) {
        if (this.countEntries() === 0) this.setSetting(JOURNAL_SETTING, defaultJournalConfig(zone, this.now()))
      } else if (firstOpen) {
        const config = sanitizeJournalConfig(stored)
        if (config.ui.view === 'log') this.setSetting(JOURNAL_SETTING, { ...config, ui: { ...config.ui, view: 'calendar' } })
      }
      if (firstOpen) this.setSetting(JOURNAL_HOME_SETTING, true)
      const taken = this.getSetting<unknown>(JOURNAL_WORDS_SETTING)
      const from = typeof taken === 'number' && Number.isInteger(taken) && taken >= 0 ? taken : 0
      if (from >= WORD_LISTS_VERSION) return
      const now = this.getSetting<unknown>(JOURNAL_SETTING)
      if (now !== undefined) {
        const config = sanitizeJournalConfig(now)
        const next = withNewWords(config, from)
        if (next !== config) this.setSetting(JOURNAL_SETTING, next)
      }
      this.setSetting(JOURNAL_WORDS_SETTING, WORD_LISTS_VERSION)
    })
  }

  /** Ids of the accounts that any entry, live or trashed, has a leg on. */
  accountIdsInUse(): Set<string> {
    const used = new Set<string>()
    try {
      const rows = this.stmt(
        `SELECT DISTINCT json_extract(leg.value, '$.accountId') AS id FROM trades, json_each(trades.data_json, '$.legs') AS leg`
      ).all() as Array<{ id: unknown }>
      for (const row of rows) if (typeof row.id === 'string') used.add(row.id)
    } catch {
      // A row whose JSON was damaged by hand stops the query above; read the entries one by one instead.
      used.clear()
      for (const entry of this.listAllEntries()) for (const leg of entry.data.legs) if (leg.accountId) used.add(leg.accountId)
    }
    return used
  }

  /**
   * Store the config. An account the request leaves out while an entry (live or trashed) still
   * has a leg on it is kept as it was, and named in `keptAccountIds`: old results must never
   * lose the account they belong to. Archiving is how such an account leaves the pickers.
   */
  saveJournalConfig(input: unknown): SaveConfigResult {
    return this.transaction(() => {
      const before = this.getJournalConfig()
      let config = sanitizeJournalConfig(input)
      const sent = new Set(config.accounts.map((a) => a.id))
      const removed = before.accounts.filter((a) => !sent.has(a.id))
      let kept: Account[] = []
      if (removed.length > 0) {
        const used = this.accountIdsInUse()
        kept = removed.filter((a) => used.has(a.id))
      }
      if (kept.length > 0) {
        // Sanitised again from what was sent, so a group that still lists a kept account keeps it.
        // The kept accounts go last, with room made for them under the cap.
        const raw = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {}
        config = sanitizeJournalConfig({ ...raw, accounts: [...config.accounts.slice(0, MAX_ACCOUNTS - kept.length), ...kept] })
        // And the groups it was in before keep it (the window takes it out of them first).
        config = sanitizeJournalConfig({ ...config, groups: withKeptMembers(config.groups, before.groups, new Set(kept.map((a) => a.id))) })
      }
      this.setSetting(JOURNAL_SETTING, config)
      return { config, keptAccountIds: kept.map((a) => a.id) }
    })
  }

  // ---------------------------------------------------------------- layout

  private readBoard(): StoredBoard {
    return {
      rows: this.stmt('SELECT id, position FROM board_rows ORDER BY position').all() as StoredBoard['rows'],
      slots: this.stmt('SELECT note_id, row_id, slot FROM board_slots ORDER BY slot').all() as StoredBoard['slots']
    }
  }

  private layoutOf({ rows, slots }: StoredBoard): BoardLayout {
    const byRow = new Map<string, string[]>()
    for (const slot of slots) {
      const list = byRow.get(slot.row_id)
      if (list) list.push(slot.note_id)
      else byRow.set(slot.row_id, [slot.note_id])
    }
    return { rows: rows.map((r) => ({ id: r.id, notes: byRow.get(r.id) ?? [] })) }
  }

  /**
   * Current board layout, repaired against the live notes so every live note appears exactly
   * once. `exclude` lists notes that are about to be placed explicitly.
   */
  getLayout(exclude: string[] = []): BoardLayout {
    const skip = new Set(exclude)
    return normalizeLayout(
      this.layoutOf(this.readBoard()),
      this.liveIds().filter((id) => !skip.has(id)),
      newRowId
    )
  }

  /** Persist a layout sent by the window. */
  saveLayout(layout: unknown): BoardLayout {
    return this.transaction(() => this.writeBoard(this.readBoard(), layout, this.liveIds()))
  }

  /**
   * Make `layout` the stored board. It is normalised against the live notes first, so no live note
   * can be dropped by it. Then what differs from the board as it is stored is written, and nothing
   * else (boardRows.ts).
   */
  private writeBoard(stored: StoredBoard, layout: unknown, live: string[]): BoardLayout {
    const board = normalizeLayout(layout, live, newRowId)
    const places = new Map(stored.rows.map((row) => [row.id, row.position]))
    const slots = new Map(stored.slots.map((slot) => [slot.note_id, slot]))
    const gone = new Set(places.keys())
    for (const row of board.rows) gone.delete(row.id)
    // Another board altogether (a backup put back): letting its rows go one by one would take far longer.
    if (gone.size > 100) {
      this.db.exec('DELETE FROM board_slots; DELETE FROM board_rows;')
      for (const known of [gone, places, slots]) known.clear()
    }
    const putRow = this.stmt('INSERT INTO board_rows (id, position) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET position = excluded.position')
    for (const [id, position] of placesToWrite(board.rows.map((row) => row.id), places)) putRow.run(id, position)
    const putSlot = this.stmt('INSERT INTO board_slots (note_id, row_id, slot) VALUES (?, ?, ?) ON CONFLICT (note_id) DO UPDATE SET row_id = excluded.row_id, slot = excluded.slot')
    for (const row of board.rows) {
      row.notes.forEach((noteId, slot) => {
        const known = slots.get(noteId)
        if (known?.row_id !== row.id || known.slot !== slot) putSlot.run(noteId, row.id, slot)
        slots.delete(noteId)
      })
    }
    // What is on the board no more. The rows last: a row takes along what still lies in it.
    for (const noteId of slots.keys()) this.stmt('DELETE FROM board_slots WHERE note_id = ?').run(noteId)
    for (const id of gone) this.stmt('DELETE FROM board_rows WHERE id = ?').run(id)
    return board
  }

  // ---------------------------------------------------------------- pins

  getPins(): string[] {
    const rows = this.stmt(
      `SELECT p.note_id FROM pins p JOIN notes n ON n.id = p.note_id WHERE n.deleted_at IS NULL ORDER BY p.position`
    ).all() as Array<{ note_id: string }>
    return rows.map((r) => r.note_id)
  }

  /** Every pin in order, including pins of notes that are in Trash (used by backup). */
  getAllPins(): string[] {
    return (this.stmt('SELECT note_id FROM pins ORDER BY position').all() as Array<{ note_id: string }>).map((r) => r.note_id)
  }

  /** Replace the whole pin table with the given order, keeping only IDs of notes that exist (live or trashed). */
  importPins(ids: unknown): string[] {
    const known = new Set((this.stmt('SELECT id FROM notes').all() as Array<{ id: string }>).map((r) => r.id))
    const wanted: string[] = []
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string' && known.has(id) && !wanted.includes(id)) wanted.push(id)
    return this.transaction(() => {
      this.db.exec('DELETE FROM pins')
      const insert = this.stmt('INSERT INTO pins (note_id, position) VALUES (?, ?)')
      wanted.forEach((id, position) => insert.run(id, position))
      return this.getPins()
    })
  }

  /** Replace the pinned index (order matters). Pins of trashed notes are kept for a later restore. */
  setPins(ids: unknown): string[] {
    const live = new Set(this.liveIds())
    const wanted: string[] = []
    if (Array.isArray(ids)) {
      for (const id of ids) if (typeof id === 'string' && live.has(id) && !wanted.includes(id)) wanted.push(id)
    }
    return this.transaction(() => {
      const trashedPins = (
        this.stmt('SELECT p.note_id FROM pins p JOIN notes n ON n.id = p.note_id WHERE n.deleted_at IS NOT NULL ORDER BY p.position').all() as Array<{
          note_id: string
        }>
      ).map((r) => r.note_id)
      this.db.exec('DELETE FROM pins')
      const insert = this.stmt('INSERT INTO pins (note_id, position) VALUES (?, ?)')
      ;[...wanted, ...trashedPins].forEach((id, position) => insert.run(id, position))
      return this.getPins()
    })
  }

  // ---------------------------------------------------------------- attachments

  /** A picture whose file was missing or damaged is there again, from a backup: its record says what the file is now. */
  mendAttachment(row: AttachmentRow): void {
    this.stmt('UPDATE attachments SET file_name = ?, preview_name = ?, mime = ?, byte_size = ?, sha256 = ? WHERE id = ?').run(row.fileName, row.previewName, row.mime, row.byteSize, row.sha256, row.id)
  }

  insertAttachment(row: AttachmentRow): void {
    this.stmt(
      `INSERT INTO attachments (id, file_name, preview_name, original_name, mime, byte_size, width, height, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(row.id, row.fileName, row.previewName, row.originalName, row.mime, row.byteSize, row.width, row.height, row.sha256, row.createdAt)
  }

  getAttachment(id: string): AttachmentRow | null {
    const row = this.stmt('SELECT * FROM attachments WHERE id = ?').get(id) as Record<string, unknown> | undefined
    return row ? toAttachmentRow(row) : null
  }

  listAttachments(): AttachmentRow[] {
    return (this.stmt('SELECT * FROM attachments ORDER BY created_at').all() as Array<Record<string, unknown>>).map(toAttachmentRow)
  }

  /**
   * Whether a note or a journal entry, live or trashed, still uses this image. The one place
   * that decides it: purging, startup housekeeping and backup export all ask here.
   */
  isAttachmentReferenced(id: string): boolean {
    return (
      this.stmt(
        `SELECT EXISTS (SELECT 1 FROM note_attachments WHERE attachment_id = ?1) OR EXISTS (SELECT 1 FROM trade_attachments WHERE attachment_id = ?1) AS used`
      ).get(id) as { used: number }
    ).used === 1
  }

  /** Attachment records that no note and no journal entry (live or trashed) refers to. */
  unreferencedAttachments(): AttachmentRow[] {
    return this.listAttachments().filter((row) => !this.isAttachmentReferenced(row.id))
  }

  deleteAttachment(id: string): void {
    this.stmt('DELETE FROM attachments WHERE id = ?').run(id)
  }

  // ---------------------------------------------------------------- settings

  getSetting<T>(key: string): T | undefined {
    const row = this.stmt('SELECT value_json FROM settings WHERE key = ?').get(key) as { value_json: string } | undefined
    if (!row) return undefined
    return safeJson<T | undefined>(row.value_json, undefined)
  }

  setSetting(key: string, value: unknown): void {
    this.stmt('INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json').run(
      key,
      JSON.stringify(value)
    )
  }

  /** Wait four seconds again for a program that holds the file: while a backup is put in place, which is not begun twice. */
  waitLonger(on: boolean): void {
    this.db.exec(`PRAGMA busy_timeout = ${on ? STARTING_BUSY_MS : RUNNING_BUSY_MS}`)
  }

  deleteSetting(key: string): void {
    this.stmt('DELETE FROM settings WHERE key = ?').run(key)
  }

  /** Every setting whose name starts with `prefix`, and none that starts with `but`. */
  settingsUnder(prefix: string, but = '\u0000'): Record<string, unknown> {
    const rows = this.stmt('SELECT key, value_json FROM settings WHERE substr(key, 1, ?) = ? AND substr(key, 1, ?) <> ?').all(
      prefix.length,
      prefix,
      but.length,
      but
    ) as Array<{ key: string; value_json: string }>
    return Object.fromEntries(rows.map((row) => [row.key, safeJson<unknown>(row.value_json, null)]))
  }

  // ---------------------------------------------------------------- bulk (backup / restore)

  /** Insert a fully formed note record as-is (used by import). Content is sanitised again here. */
  insertImportedNote(note: NoteRecord): void {
    const content = sanitizeDoc(note.content)
    this.stmt(
      `INSERT INTO notes (id, kind, title, content_json, plain_text, captions_text, tags_json, collapsed, created_at, updated_at,
         deleted_at, trash_origin_json, revision, extra_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      note.id,
      typeof note.kind === 'string' && note.kind ? note.kind.slice(0, 40) : 'note',
      sanitizeTitle(note.title),
      JSON.stringify(content),
      extractPlainText(content),
      extractCaptions(content),
      JSON.stringify(sanitizeTags(note.tags)),
      note.collapsed ? 1 : 0,
      note.createdAt,
      note.updatedAt,
      note.deletedAt,
      note.trashOrigin ? JSON.stringify(note.trashOrigin) : null,
      Math.max(1, Math.trunc(note.revision) || 1),
      JSON.stringify(note.extra ?? {})
    )
    this.keepTimes(note.id, content, this.getNote(note.id)!.revision)
    this.linkAttachments(note.id, content)
  }

  /**
   * Insert an entry from a backup with its own times and revision. Its data is sanitised again here.
   * A live one whose trade the journal holds already is never a second one (shared import/once.ts
   * `broughtIn`). What became of it:
   *   'in'      stored as it is;
   *   'here'    the trade is here with everything of the backup's: nothing was stored;
   *   'adds'    the one here has what only the backup had now (his words, or an account's numbers);
   *   'trash'   both have something of his: the one here stays, the backup's is in Trash.
   */
  insertImportedEntry(entry: Entry): 'in' | 'here' | 'adds' | 'trash' {
    const data = sanitizeEntryData(entry.data, entry.createdAt)
    if (entry.deletedAt === null) {
      const found = broughtIn({ id: entry.id, data }, this.holdersOf(entry.id, data))
      if (found.is === 'here') return 'here'
      if (found.is === 'adds') {
        this.writeEntry(found.here, found.data)
        return 'adds'
      }
      if (found.is === 'extra') {
        this.insertImportedEntry({ ...entry, deletedAt: this.now() })
        return 'trash'
      }
    }
    this.stmt('INSERT INTO trades (id, data_json, created_at, updated_at, deleted_at, revision) VALUES (?, ?, ?, ?, ?, ?)').run(
      entry.id,
      JSON.stringify(data),
      entry.createdAt,
      entry.updatedAt,
      entry.deletedAt,
      Math.max(1, Math.trunc(entry.revision) || 1)
    )
    this.linkEntry(entry.id, data)
    this.keepSaidMark(entry.id, data.said, null)
    // Always reconciled: a Replace leaves the row in place, so a restored entry may reuse an id it lists.
    this.keepFunded(entry.id, data, 'listed')
    return 'in'
  }

  // ---------------------------------------------------------------- the other computer's versions (main/sync)

  /** Moves with everything that is written here, by whoever: whether it is worth looking again. */
  writes(): string {
    const row = this.stmt('SELECT total_changes() AS n').get() as { n: number }
    return `${row.n}.${(this.stmt('PRAGMA data_version').get() as { data_version: number }).data_version}`
  }

  /** What changes with every change to one of them, by its id. */
  stamps(table: 'notes' | 'trades'): Map<string, string> {
    return new Map((this.stmt(`SELECT id, ${STAMP} AS stamp FROM ${table}`).all() as Array<{ id: string; stamp: string }>).map((row) => [row.id, row.stamp]))
  }

  /** The same of one; null when it is not here. */
  stampOf(table: 'notes' | 'trades', id: string): string | null {
    return (this.stmt(`SELECT ${STAMP} AS stamp FROM ${table} WHERE id = ?`).get(id) as { stamp: string } | undefined)?.stamp ?? null
  }

  /** A setting as it is stored, not read. */
  settingText(key: string): string | null {
    return (this.stmt('SELECT value_json FROM settings WHERE key = ?').get(key) as { value_json: string } | undefined)?.value_json ?? null
  }

  /** The settings whose name starts with `prefix`, as they are stored. */
  settingTexts(prefix: string): Array<[key: string, text: string]> {
    return (this.stmt('SELECT key, value_json FROM settings WHERE substr(key, 1, ?) = ?').all(prefix.length, prefix) as Array<{ key: string; value_json: string }>).map((row) => [row.key, row.value_json])
  }

  /** The notes and the entries, in Trash too, that show a picture. */
  showing(attachmentId: string): { notes: string[]; entries: string[] } {
    const ids = (sql: string): string[] => (this.stmt(sql).all(attachmentId) as Array<{ id: string }>).map((row) => row.id)
    return { notes: ids('SELECT note_id AS id FROM note_attachments WHERE attachment_id = ?'), entries: ids('SELECT trade_id AS id FROM trade_attachments WHERE attachment_id = ?') }
  }

  /**
   * A note as another computer has it: over the one here, or new. Its revision goes up, so a copy
   * open in the window saves on top of it. The board is put right by whoever calls (`saveLayout`),
   * once for all of them.
   */
  putNote(note: Pick<NoteRecord, 'id' | 'kind' | 'title' | 'content' | 'tags' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'trashOrigin' | 'extra'>): void {
    if (!isValidId(note.id)) throw new Error('Invalid note ID.')
    const here = this.getNote(note.id)
    if (!here) return this.insertImportedNote({ ...note, plainText: '', captions: '', collapsed: false, revision: 1 })
    const content = sanitizeDoc(note.content)
    this.stmt(
      `UPDATE notes SET kind = ?, title = ?, content_json = ?, plain_text = ?, captions_text = ?, tags_json = ?, created_at = ?, updated_at = ?,
         deleted_at = ?, trash_origin_json = ?, extra_json = ?, revision = revision + 1 WHERE id = ?`
    ).run(
      typeof note.kind === 'string' && note.kind ? note.kind.slice(0, 40) : 'note',
      sanitizeTitle(note.title),
      JSON.stringify(content),
      extractPlainText(content),
      extractCaptions(content),
      JSON.stringify(sanitizeTags(note.tags)),
      note.createdAt,
      note.updatedAt,
      note.deletedAt,
      note.trashOrigin ? JSON.stringify(note.trashOrigin) : null,
      JSON.stringify(note.extra ?? {}),
      note.id
    )
    this.keepTimes(note.id, content, here.revision + 1)
    this.linkAttachments(note.id, content)
  }

  /**
   * An entry as another computer has it: over the one here, or new. A trade of a file may be on two
   * live entries after it, one from each computer: whoever calls puts the two together
   * (`sameTradeAs`) in the same transaction.
   */
  putEntry(entry: Omit<Entry, 'revision'>): void {
    if (!isRowId(entry.id)) throw new Error('Invalid entry ID.')
    const data = sanitizeEntryData(entry.data, entry.createdAt)
    const here = this.getEntry(entry.id)
    if (here) {
      this.writeEntry(here, data, entry.updatedAt)
      this.stmt('UPDATE trades SET created_at = ?, deleted_at = ? WHERE id = ?').run(entry.createdAt, entry.deletedAt, entry.id)
      return
    }
    this.stmt('INSERT INTO trades (id, data_json, created_at, updated_at, deleted_at, revision) VALUES (?, ?, ?, ?, ?, 1)').run(entry.id, JSON.stringify(data), entry.createdAt, entry.updatedAt, entry.deletedAt)
    this.linkEntry(entry.id, data)
    this.keepSaidMark(entry.id, data.said, null)
    this.keepFunded(entry.id, data, 'listed')
  }

  /** The other live entries that hold a trade of a file this one holds too. */
  sameTradeAs(entry: Pick<Entry, 'id' | 'data'>): Entry[] {
    return this.holdersOf(entry.id, entry.data)
  }

  /** The live records of a trading day (DAY.md 3): one in each calendar, unless two computers made theirs. */
  dayRecords(day: string): Entry[] {
    return (
      this.stmt(`SELECT * FROM trades WHERE deleted_at IS NULL AND CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.kind') = 'day' AND json_extract(data_json, '$.day') = ? ELSE 0 END ORDER BY id`).all(day) as unknown as TradeRow[]
    ).map((row) => this.toEntry(row))
  }

  /** The live notes whose extra field `key` holds `value`. */
  liveWithExtra(key: string, value: string): NoteRecord[] {
    const rows = this.stmt(`SELECT * FROM notes WHERE deleted_at IS NULL AND json_valid(extra_json) AND json_extract(extra_json, '$.' || ?) = ? ORDER BY id`).all(key, value) as unknown as NoteRow[]
    return rows.map((row) => this.toNote(row))
  }

  /** Put a whole config in place (used by import). Unlike a save from the window, nothing is held back. */
  replaceJournalConfig(config: unknown): JournalConfig {
    const next = sanitizeJournalConfig(config)
    this.setSetting(JOURNAL_SETTING, next)
    return next
  }

  /** Changes with every change to a note, a trade or the pictures: whether a copy taken a moment ago is still all of it. */
  collectionStamp(): string {
    const row = this.stmt(
      `SELECT (SELECT COUNT(*) || '.' || TOTAL(revision) || '.' || TOTAL(deleted_at) FROM notes) || '/' ||
              (SELECT COUNT(*) || '.' || TOTAL(revision) || '.' || TOTAL(deleted_at) FROM trades) || '/' ||
              (SELECT COUNT(*) FROM attachments) AS stamp`
    ).get() as { stamp: string }
    return row.stamp
  }

  /** The same for the trades alone. */
  entriesStamp(): string {
    return (this.stmt(`SELECT COUNT(*) || '.' || TOTAL(revision) || '.' || TOTAL(deleted_at) AS stamp FROM trades`).get() as { stamp: string }).stamp
  }

  /** Remove every note, pin, layout row, journal entry and attachment record. Settings and the kept candles are left alone. */
  clearCollection(): void {
    this.transaction(() => {
      this.db.exec(
        'DELETE FROM pins; DELETE FROM board_slots; DELETE FROM board_rows; DELETE FROM note_attachments; DELETE FROM notes; DELETE FROM trade_attachments; DELETE FROM trades; DELETE FROM attachments;'
      )
    })
  }

  replaceLayout(layout: unknown): BoardLayout {
    return this.saveLayout(layout)
  }
}

/**
 * A kept account stays in the groups it was in: the window takes an account out of its groups
 * before it asks to remove it, so the memberships stored before are put back, each at its place
 * and with its usual size. A group the request removed altogether stays removed.
 */
function withKeptMembers(groups: AccountGroup[], before: AccountGroup[], keptIds: ReadonlySet<string>): AccountGroup[] {
  return groups.map((group) => {
    const old = before.find((item) => item.id === group.id)
    if (!old) return group
    const members = [...group.members]
    old.members.forEach((member, index) => {
      if (!keptIds.has(member.accountId) || members.some((item) => item.accountId === member.accountId)) return
      members.splice(Math.min(index, members.length), 0, member)
    })
    return members.length === group.members.length ? group : { ...group, members }
  })
}

export function toAttachmentMeta(row: AttachmentRow): AttachmentMeta {
  return {
    id: row.id,
    mime: row.mime,
    width: row.width,
    height: row.height,
    byteSize: row.byteSize,
    originalName: row.originalName,
    hasPreview: row.previewName !== null,
    createdAt: row.createdAt
  }
}

function toAttachmentRow(row: Record<string, unknown>): AttachmentRow {
  return {
    id: String(row.id),
    fileName: String(row.file_name),
    previewName: row.preview_name === null ? null : String(row.preview_name),
    originalName: row.original_name === null ? null : String(row.original_name),
    mime: String(row.mime),
    byteSize: Number(row.byte_size),
    width: row.width === null ? null : Number(row.width),
    height: row.height === null ? null : Number(row.height),
    sha256: String(row.sha256),
    createdAt: Number(row.created_at)
  }
}

function stripInternal(record: NoteRecord): Note {
  const { trashOrigin: _trashOrigin, ...note } = record
  return note
}

function safeJson<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}
