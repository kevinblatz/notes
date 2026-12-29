/**
 * Is a notes file whole? Looked at before anything opens it, and before a copy of it counts.
 *
 * SQLite's own quick_check reads every page (about 10 ms for a year of notes). His own file is
 * only read: with "immutable" SQLite makes no file beside it and removes none, and when a crash
 * left a write-ahead file, the check reads a copy the two were folded into.
 */
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import type { CopyCounts, NotesDamage } from '@shared/upgrade'
import { SCHEMA_VERSION } from './db'

export class DamagedNotesError extends Error {
  constructor() {
    super('The notes file is damaged.')
  }
}

const MAGIC = 'SQLite format 3\u0000'

/** SQLite's words for a file it cannot read: damaged (11), not a database (26), a page the drive does not give (10). */
export function saysDamaged(error: unknown): boolean {
  if (error instanceof DamagedNotesError) return true
  const code = (error as { errcode?: number } | null)?.errcode
  return typeof code === 'number' && [10, 11, 26].includes(code & 0xff)
}

/** A database file opened to be read only, with nothing made or removed beside it. */
export function openToRead(file: string): DatabaseSync {
  return new DatabaseSync(new URL(`${pathToFileURL(file).href}?immutable=1`), { readOnly: true })
}

const COUNTED = `deleted_at IS NULL AND json_valid(data_json) AND coalesce(json_extract(data_json, '$.kind'), 'trade') != 'day' AND NOT coalesce(json_extract(data_json, '$.draft'), 0)`

const tables = (db: DatabaseSync): Set<string> => new Set((db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as Array<{ name: string }>).map((row) => row.name))

/** Every page read and found in order, and what is in it. Throws `DamagedNotesError` when it is not in order. */
export function checkOpenNotes(db: DatabaseSync): CopyCounts {
  try {
    const found = db.prepare('PRAGMA quick_check(1)').get() as { quick_check?: unknown } | undefined
    if (found?.quick_check !== 'ok') throw new DamagedNotesError()
    const there = tables(db)
    const count = (sql: string): number => Number((db.prepare(sql).get() as { n: number }).n)
    return {
      notes: there.has('notes') ? count('SELECT count(*) AS n FROM notes WHERE deleted_at IS NULL') : 0,
      trades: there.has('trades') ? count(`SELECT count(*) AS n FROM trades WHERE ${COUNTED}`) : 0
    }
  } catch (error) {
    throw saysDamaged(error) ? new DamagedNotesError() : error
  }
}

/** The same for a file nothing has open (a copy). */
export function checkNotesFile(file: string): CopyCounts {
  let db: DatabaseSync
  try {
    db = openToRead(file)
  } catch (error) {
    throw saysDamaged(error) ? new DamagedNotesError() : error
  }
  try {
    return checkOpenNotes(db)
  } finally {
    db.close()
  }
}

/** The first bytes of a database: its schema version, or null when it is not a database at all. */
export function schemaInHeader(file: string): number | null {
  try {
    const head = Buffer.alloc(100)
    const handle = openSync(file, 'r')
    try {
      if (readSync(handle, head, 0, 100, 0) < 64) return null
    } finally {
      closeSync(handle)
    }
    return head.toString('latin1', 0, 16) === MAGIC ? head.readUInt32BE(60) : null
  } catch {
    return null
  }
}

const sizeOf = (file: string): number | null => {
  try {
    return statSync(file).size
  } catch {
    return null
  }
}

/** A picture of his in the folder beside the notes file. */
function hasPictures(library: string): boolean {
  try {
    return readdirSync(join(library, 'attachments')).some((name) => !name.endsWith('.tmp'))
  } catch {
    return false
  }
}

/**
 * What is wrong with the notes file in `library`, or null. A file that is missing or empty is only
 * wrong when there were notes: pictures beside it, or a copy of it (`copied`). `folded`: opens the
 * file with what a crash left beside it, from a copy of both (upgradeCopy.ts), and says what it holds.
 * One a newer version wrote, or one another program holds, is not damaged: opening it says so.
 */
export function damageOf(library: string, copied: () => boolean, folded: (read: (file: string) => void) => void): NotesDamage | null {
  const file = join(library, 'notes.db')
  const size = sizeOf(file)
  const had = (): boolean => hasPictures(library) || copied()
  if (size === null) return had() ? 'missing' : null
  const beside = ['-wal', '-journal'].some((suffix) => (sizeOf(file + suffix) ?? 0) > 0)
  if (size === 0 && !beside) return had() ? 'empty' : null
  const schema = schemaInHeader(file)
  if (schema !== null && schema > SCHEMA_VERSION) return null
  let nothing = false
  const look = (db: DatabaseSync): void => {
    try {
      checkOpenNotes(db)
      nothing = !tables(db).has('notes')
    } finally {
      db.close()
    }
  }
  try {
    if (beside) folded((path) => look(new DatabaseSync(path)))
    else look(openToRead(file))
  } catch (error) {
    return saysDamaged(error) || schema === null ? 'damaged' : null
  }
  return nothing && had() ? 'empty' : null
}
