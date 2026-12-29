/**
 * Earlier versions of his notes, so that a slip of the keyboard (Ctrl+A and a letter, a bad paste)
 * is never the end of a note.
 *
 * They are kept in a file of their own beside the notes file, note-history.sqlite: the notes file
 * keeps its shape, so an older version of the app opens it as before and leaves this one alone.
 * Keeping a version never stands in the way of a save: when this file cannot be written, the save
 * goes on, and the version stays in memory and is tried again with the next one.
 *
 * What is kept (`replacing`, asked before every edit is stored):
 *
 *   the note as it was before an edit took a good part of it away: about a third of its words, or
 *   forty of them, or a picture. Taken away a little at a time counts too: what is measured is the
 *   fullest the note was, and that is what is kept, once, until he has written on;
 *
 *   the note as it was when he came back to it: before the first edit after half an hour, on a new
 *   day, or in this run of the app. So the last version of every day is there.
 *
 * Deleting a note for good deletes its versions with it.
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { collectAttachmentIds, countImages, emptyDoc, extractCaptions, extractPlainText, sanitizeDoc, sanitizeTags, sanitizeTitle } from '@shared/content'
import { localDateKey } from '@shared/sessionLog'
import type { NoteVersion, RichDoc } from '@shared/types'
import { saysDamaged } from './notesCheck'

export const HISTORY_FILE = 'note-history.sqlite'
/** Versions kept of one note. Over it the oldest go first, the last one of each day last. */
export const MAX_VERSIONS = 60
/** He came back to the note after this long. */
export const SITTING_MS = 30 * 60 * 1000
const MIN_WORDS_LOST = 3
const PART_LOST = 0.3
const MANY_WORDS_LOST = 40

export interface VersionContent {
  title: string | null
  content: RichDoc
  tags: string[]
}

interface Text extends VersionContent {
  words: Map<string, number>
  count: number
  pictures: Set<string>
  at: number
}

/** One note as this run of the app has seen it being edited. */
interface Seen {
  /** The fullest it was since he last wrote on. */
  fullest: Text
  /** `fullest` is in the file. */
  kept: boolean
  /** How many words it had at the last edit. */
  count: number
  editedAt: number
}

function textOf(note: VersionContent, at: number): Text {
  const words = new Map<string, number>()
  let count = 0
  for (const word of `${note.title ?? ''} ${extractPlainText(note.content)} ${extractCaptions(note.content)}`.split(/\s+/)) {
    if (word === '') continue
    words.set(word, (words.get(word) ?? 0) + 1)
    count++
  }
  return { title: note.title, content: note.content, tags: note.tags, words, count, pictures: new Set(collectAttachmentIds(note.content)), at }
}

const holdsAnything = (text: Text): boolean => text.count > 0 || text.pictures.size > 0

/** How many words of `before` are not in `after`. */
function wordsLost(before: Text, after: Text): number {
  let lost = 0
  for (const [word, times] of before.words) lost += Math.max(0, times - (after.words.get(word) ?? 0))
  return lost
}

const picturesLost = (before: Text, after: Text): boolean => [...before.pictures].some((picture) => !after.pictures.has(picture))
const holdsAll = (whole: Text, part: Text): boolean => wordsLost(part, whole) === 0 && !picturesLost(part, whole)

/** Whether a good part of `before` is not in `after`. */
function lostMuch(before: Text, after: Text): boolean {
  if (picturesLost(before, after)) return true
  const lost = wordsLost(before, after)
  if (lost === 0) return false
  // All of a word or two: only when something shorter took its place (a word being typed or corrected is not a loss).
  if (lost === before.count && after.count < before.count) return true
  return lost >= MANY_WORDS_LOST || (lost >= MIN_WORDS_LOST && lost >= before.count * PART_LOST)
}

export class NoteHistory {
  private db: DatabaseSync
  private readonly seen = new Map<string, Seen>()

  constructor(
    file: string,
    private readonly now: () => number = Date.now
  ) {
    this.db = open(file)
  }

  close(): void {
    try {
      this.db.close()
    } catch {
      // Closed already.
    }
  }

  /** An edit of the note is about to be stored: `before` is what is stored now. */
  replacing(noteId: string, stored: VersionContent, next: VersionContent, storedAt: number): void {
    const at = this.now()
    const after = textOf(next, at)
    let seen = this.seen.get(noteId)
    if (!seen) {
      const before = textOf(stored, storedAt)
      seen = { fullest: before, kept: false, count: before.count, editedAt: 0 }
      this.seen.set(noteId, seen)
    }
    const cameBack = at - seen.editedAt >= SITTING_MS || localDateKey(at) !== localDateKey(seen.editedAt)
    if (cameBack && seen.editedAt !== 0) Object.assign(seen, { fullest: textOf(stored, storedAt), kept: false })
    const lost = lostMuch(seen.fullest, after)
    if (!seen.kept && holdsAnything(seen.fullest) && (cameBack || lost)) {
      // What he wrote since the fullest, when this edit takes that too.
      const latest = lost ? textOf(stored, storedAt) : null
      if (latest && holdsAnything(latest) && !holdsAll(seen.fullest, latest) && lostMuch(latest, after)) this.keep(noteId, latest)
      seen.kept = this.keep(noteId, seen.fullest)
    }
    // He has written on: from here on that is what must not be lost.
    if ((seen.kept && after.count > seen.count) || ((seen.kept || !lost) && after.count >= seen.fullest.count)) Object.assign(seen, { fullest: after, kept: false })
    seen.count = after.count
    seen.editedAt = at
  }

  /** Keep the note as it is stored now: something else is about to be put in its place. */
  keepNow(noteId: string, stored: VersionContent, storedAt: number): void {
    const text = textOf(stored, storedAt)
    if (holdsAnything(text)) this.keep(noteId, text)
  }

  /**
   * The note is empty now: what it held before that, the fullest there is from the last time he was
   * in it (emptied, a letter typed by mistake and taken away again, it is still the whole note).
   * Null when it never held anything.
   */
  lastWords(noteId: string): VersionContent | null {
    const inMemory = this.seen.get(noteId)?.fullest
    const last = inMemory && holdsAnything(inMemory) ? [inMemory] : []
    try {
      const rows = this.db.prepare('SELECT * FROM versions WHERE note_id = ? ORDER BY kept_at DESC, id DESC LIMIT 20').all(noteId) as unknown as VersionRow[]
      last.push(...rows.filter((row) => row.kept_at >= rows[0]!.kept_at - SITTING_MS).map((row) => textOf(contentOf(row), row.at)))
    } catch {
      // What this run has seen is all there is.
    }
    const size = (text: Text): number => text.count + text.pictures.size * 20
    return last.reduce<Text | null>((fullest, text) => (fullest && size(fullest) >= size(text) ? fullest : text), null)
  }

  /** The note's earlier versions, the newest first. */
  list(noteId: string): NoteVersion[] {
    return (this.db.prepare('SELECT * FROM versions WHERE note_id = ? ORDER BY at DESC, id DESC').all(noteId) as unknown as VersionRow[]).map((row) => {
      const { title, content } = contentOf(row)
      const text = extractPlainText(content)
      return { id: row.id, at: row.at, title, text: text.trim() || extractCaptions(content), words: row.words, pictures: countImages(content) }
    })
  }

  get(noteId: string, id: number): VersionContent | null {
    const row = this.db.prepare('SELECT * FROM versions WHERE note_id = ? AND id = ?').get(noteId, id) as VersionRow | undefined
    return row ? contentOf(row) : null
  }

  /** The pictures earlier versions show, of the notes `of` answers yes for: they stay on the disk while the version is kept. */
  pictures(of: (noteId: string) => boolean = () => true): Set<string> {
    const rows = this.db.prepare('SELECT DISTINCT p.value AS id, v.note_id AS note FROM versions v, json_each(v.pictures_json) p').all() as Array<{ id: string; note: string }>
    return new Set(rows.filter((row) => of(row.note)).map((row) => row.id))
  }

  /** The notes are deleted for good. */
  forget(noteIds: readonly string[]): void {
    const remove = this.db.prepare('DELETE FROM versions WHERE note_id = ?')
    for (const id of noteIds) {
      this.seen.delete(id)
      remove.run(id)
    }
  }

  /** Versions of notes that are not in the collection any more (another collection was put in its place), once they are old. */
  forgetStrangers(live: ReadonlySet<string>, olderThan: number): void {
    const rows = this.db.prepare('SELECT note_id AS id, MAX(kept_at) AS at FROM versions GROUP BY note_id').all() as Array<{ id: string; at: number }>
    this.forget(rows.filter((row) => !live.has(row.id) && row.at < olderThan).map((row) => row.id))
  }

  /** True once it is in the file (or was already). */
  private keep(noteId: string, text: Text): boolean {
    try {
      const content = JSON.stringify(text.content)
      const newest = this.db.prepare('SELECT title, content_json FROM versions WHERE note_id = ? ORDER BY kept_at DESC, id DESC LIMIT 1').get(noteId) as { title: string | null; content_json: string } | undefined
      if (newest && newest.content_json === content && newest.title === text.title) return true
      this.db
        .prepare('INSERT INTO versions (note_id, at, kept_at, day, title, content_json, tags_json, pictures_json, words) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(noteId, text.at, this.now(), localDateKey(text.at), text.title, content, JSON.stringify(text.tags), JSON.stringify([...text.pictures]), text.count)
      this.prune(noteId)
      return true
    } catch {
      // Tried again with the next edit; the save itself goes on.
      return false
    }
  }

  private prune(noteId: string): void {
    const rows = this.db.prepare('SELECT id, day FROM versions WHERE note_id = ? ORDER BY at DESC, id DESC').all(noteId) as Array<{ id: number; day: string }>
    if (rows.length <= MAX_VERSIONS) return
    const lastOfDay = rows.filter((row, index) => rows[index - 1]?.day !== row.day)
    const others = rows.filter((row) => !lastOfDay.includes(row))
    const remove = this.db.prepare('DELETE FROM versions WHERE id = ?')
    for (const row of [...lastOfDay, ...others].slice(MAX_VERSIONS)) remove.run(row.id)
  }
}

interface VersionRow {
  id: number
  note_id: string
  at: number
  kept_at: number
  title: string | null
  content_json: string
  tags_json: string
  words: number
}

function contentOf(row: VersionRow): VersionContent {
  const read = <T>(json: string, take: (value: unknown) => T, otherwise: T): T => {
    try {
      return take(JSON.parse(json))
    } catch {
      return otherwise
    }
  }
  return { title: sanitizeTitle(row.title), content: read(row.content_json, sanitizeDoc, emptyDoc()), tags: read(row.tags_json, sanitizeTags, []) }
}

/** The file, or when it is damaged a new one (the old one is put aside), or when it cannot be opened just now one in memory. */
function open(file: string): DatabaseSync {
  try {
    return prepared(file)
  } catch (error) {
    try {
      // Held by another program just now, or no room on the disk: his versions stay where they are for the next start.
      if (!saysDamaged(error)) return prepared(':memory:')
      if (existsSync(file)) {
        rmSync(`${file}.unreadable`, { force: true })
        renameSync(file, `${file}.unreadable`)
        for (const end of ['-wal', '-shm']) rmSync(file + end, { force: true })
      }
      return prepared(file)
    } catch {
      return prepared(':memory:')
    }
  }
}

function prepared(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  try {
    db.exec(`PRAGMA busy_timeout = 250; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        kept_at INTEGER NOT NULL,
        day TEXT NOT NULL,
        title TEXT,
        content_json TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        pictures_json TEXT NOT NULL,
        words INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS versions_by_note ON versions (note_id, at);`)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
