/**
 * The way back when the notes file is missing, empty or damaged (notesCheck.ts), before anything
 * opens it.
 *
 * `prepareRecovery` builds the notes to go on with, beside everything else: the newest copy that
 * reads through whole, and over it every note, trade, picture and setting the damaged file still
 * gives that the copy has not or has older. A damaged file is usually one bad spot, so a day's
 * writing since the copy is mostly still there. `finishRecovery` puts that in place once he has
 * said so. The damaged file is moved into a folder of its own beside the copies, never deleted.
 */
import { fsyncSync, mkdirSync, openSync, closeSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { collectAttachmentIds, isValidId, sanitizeDoc } from '@shared/content'
import { entryAttachmentIds, isRowId, sanitizeEntryData } from '@shared/trades/sanitize'
import type { CopyCounts, NotesDamage } from '@shared/upgrade'
import { timestampForFile } from './backup'
import { CandleRows } from './candles'
import { NotesDb } from './db'
import { checkNotesFile, openToRead, schemaInHeader } from './notesCheck'
import { backupDirOf, checkCopy, copyHashed, DAMAGED_PREFIX, holdsBytes, listCopies, notesFile, notesFileIn, remove, withFoldedNotes, type StoredCopy } from './upgradeCopy'
import { renameRetrying } from './rename'

export interface Recovery {
  damage: NotesDamage
  /** The copy it goes back to. Null: there is no good one, only what the damaged file still gives. */
  copy: StoredCopy | null
  /** What there will be. */
  counts: CopyCounts
  /** Of that, what came from the damaged file: written or changed after the copy. */
  since: CopyCounts
}

/** Beside the notes file: it is an older copy that took the place of a damaged one (sync/engine.ts `putBack`). */
export const PUT_BACK_FILE = 'sync-put-back'
/** In the backups folder: the notes to go on with, until he has said so. */
const PREPARED = '.tn-recover'
const SIDECARS = ['-wal', '-shm', '-journal'] as const

const preparedFile = (profile: string): string => join(backupDirOf(profile), PREPARED, 'notes.db')

/** The newest copy whose notes read through whole. What a restore replaced comes last: he put something else in its place. */
export function newestGoodCopy(profile: string): StoredCopy | null {
  const copies = listCopies(profile)
  const replaced = (copy: StoredCopy): boolean => copy.manifest.kind === 'before-restore'
  for (const copy of [...copies.filter((copy) => !replaced(copy)), ...copies.filter(replaced)]) {
    if (!copy.manifest.items.some((item) => item.id === 'notes' && item.state === 'copied')) continue
    try {
      if (checkCopy(copy, false) !== null) continue
      checkNotesFile(notesFileIn(copy))
      return copy
    } catch {
      // Not this one.
    }
  }
  return null
}

type Row = Record<string, unknown>

/**
 * Every row of a table a damaged file still gives. The numbers of the rows come from the index of
 * their ids, which lies elsewhere in the file, and from the table itself as far as it can be
 * walked; then each row is asked for by its number, so one bad page costs the rows on it and no more.
 */
function rowsOf(db: DatabaseSync, table: string, key: string): Row[] {
  const numbers = new Set<number>()
  const walk = (sql: string): void => {
    try {
      for (const row of db.prepare(sql).iterate() as Iterable<{ r: number }>) numbers.add(row.r)
    } catch {
      // As far as it goes.
    }
  }
  walk(`SELECT rowid AS r FROM ${table} ORDER BY ${key}`)
  walk(`SELECT rowid AS r FROM ${table} NOT INDEXED ORDER BY rowid`)
  walk(`SELECT rowid AS r FROM ${table} NOT INDEXED ORDER BY rowid DESC`)
  const rows: Row[] = []
  let get: StatementSync
  try {
    get = db.prepare(`SELECT * FROM ${table} NOT INDEXED WHERE rowid = ?`)
  } catch {
    return rows
  }
  for (const number of [...numbers].sort((a, b) => a - b)) {
    try {
      const row = get.get(number) as Row | undefined
      if (row) rows.push(row)
    } catch {
      // On the bad page.
    }
  }
  return rows
}

const moment = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const json = (value: unknown): unknown => {
  try {
    return typeof value === 'string' ? JSON.parse(value) : undefined
  } catch {
    return undefined
  }
}
const isObject = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Put what `from` still gives into `into`, where it is not there or older there. */
function bringOver(from: DatabaseSync, into: DatabaseSync): CopyCounts {
  const since: CopyCounts = { notes: 0, trades: 0 }
  const put = (table: string, row: Row): void => {
    const columns = (into.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as Array<{ name: string }>).map((column) => column.name).filter((name) => name in row)
    const set = columns.map((name) => `${name} = excluded.${name}`).join(', ')
    const key = table === 'settings' ? 'key' : 'id'
    into.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ON CONFLICT(${key}) DO UPDATE SET ${set}`).run(...columns.map((name) => row[name] as string | number | null))
  }
  const link = (table: 'note_attachments' | 'trade_attachments', column: string, id: string, pictures: readonly string[]): void => {
    into.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(id)
    for (const picture of new Set(pictures)) into.prepare(`INSERT INTO ${table} (${column}, attachment_id) VALUES (?, ?)`).run(id, picture)
  }
  /** Whole, and not here yet or changed since. */
  const newer = (table: 'notes' | 'trades', row: Row): boolean => {
    if (!moment(row.created_at) || !moment(row.updated_at) || !moment(row.revision) || (row.deleted_at !== null && !moment(row.deleted_at))) return false
    const here = into.prepare(`SELECT revision, updated_at, deleted_at FROM ${table} WHERE id = ?`).get(String(row.id)) as Row | undefined
    return !here || here.revision !== row.revision || here.updated_at !== row.updated_at || here.deleted_at !== row.deleted_at
  }

  for (const row of rowsOf(from, 'attachments', 'id')) if (isValidId(row.id) && typeof row.file_name === 'string' && typeof row.sha256 === 'string') put('attachments', row)
  for (const row of rowsOf(from, 'settings', 'key')) if (typeof row.key === 'string' && json(row.value_json) !== undefined) put('settings', row)
  for (const row of rowsOf(from, 'notes', 'id')) {
    const doc = json(row.content_json)
    if (!isValidId(row.id) || !isObject(doc) || !newer('notes', row)) continue
    put('notes', row)
    link('note_attachments', 'note_id', row.id, collectAttachmentIds(sanitizeDoc(doc)))
    if (row.deleted_at === null) since.notes++
  }
  for (const row of rowsOf(from, 'trades', 'id')) {
    const data = json(row.data_json)
    if (!isRowId(row.id) || !isObject(data) || !newer('trades', row)) continue
    put('trades', row)
    link('trade_attachments', 'trade_id', row.id, entryAttachmentIds(sanitizeEntryData(data, row.created_at as number)))
    if (row.deleted_at === null && data.kind !== 'day' && data.draft !== true) since.trades++
  }
  const candles = rowsOf(from, 'day_candles', 'day').flatMap(({ day, symbol, minutes, candles: bytes }) =>
    typeof day === 'string' && typeof symbol === 'string' && moment(minutes) && bytes instanceof Uint8Array ? [{ day, symbol, minutes, bytes }] : []
  )
  new CandleRows(into).bringIn(candles, Date.now())
  bringBoard(from, into)
  return since
}

/** The board and the pins as they were last, when all of it can be read; else the copy's, and the app puts what is not on it at its end. */
function bringBoard(from: DatabaseSync, into: DatabaseSync): void {
  into.exec('SAVEPOINT board')
  try {
    for (const table of ['board_slots', 'board_rows', 'pins']) into.exec(`DELETE FROM ${table}`)
    const all = (sql: string): Row[] => from.prepare(sql).all() as Row[]
    for (const row of all('SELECT id, position FROM board_rows')) into.prepare('INSERT INTO board_rows (id, position) VALUES (?, ?)').run(row.id as string, row.position as number)
    const here = into.prepare('SELECT 1 FROM notes WHERE id = ?')
    for (const row of all('SELECT note_id, row_id, slot FROM board_slots')) {
      if (here.get(row.note_id as string)) into.prepare('INSERT INTO board_slots (note_id, row_id, slot) VALUES (?, ?, ?)').run(row.note_id as string, row.row_id as string, row.slot as number)
    }
    for (const row of all('SELECT note_id, position FROM pins')) if (here.get(row.note_id as string)) into.prepare('INSERT INTO pins (note_id, position) VALUES (?, ?)').run(row.note_id as string, row.position as number)
  } catch {
    into.exec('ROLLBACK TO board')
  }
  into.exec('RELEASE board')
}

/** The notes to go on with, built beside everything else. Nothing of his is changed by it. */
export function prepareRecovery(profile: string, damage: NotesDamage): Recovery {
  const prepared = preparedFile(profile)
  const copy = newestGoodCopy(profile)
  const begin = (): void => {
    remove(join(backupDirOf(profile), PREPARED))
    if (copy) copyHashed(notesFileIn(copy), prepared, true)
    // Of the version that runs now, whatever wrote the copy: an earlier copy is brought up to it first.
    new NotesDb(prepared, { backupDir: join(backupDirOf(profile), PREPARED) }).close()
  }
  begin()
  let since: CopyCounts = { notes: 0, trades: 0 }
  if (damage === 'damaged' && schemaInHeader(notesFile(profile)) === schemaInHeader(prepared)) {
    try {
      since = withDamaged(profile, (from) => {
        const into = new DatabaseSync(prepared)
        try {
          into.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE')
          const brought = bringOver(from, into)
          into.exec('COMMIT; PRAGMA wal_checkpoint(TRUNCATE)')
          return brought
        } finally {
          into.close()
        }
      })
      checkNotesFile(prepared)
    } catch {
      // Nothing more to be had from it: the copy as it is.
      since = { notes: 0, trades: 0 }
      begin()
    }
  }
  return { damage, copy, counts: checkNotesFile(prepared), since }
}

/** The damaged file, with what a crash left beside it when the two still go together, else as it is alone. */
function withDamaged<T>(profile: string, use: (from: DatabaseSync) => T): T {
  const read = (db: DatabaseSync): T => {
    try {
      return use(db)
    } finally {
      db.close()
    }
  }
  if (['-wal', '-journal'].some((suffix) => holdsBytes(notesFile(profile) + suffix))) {
    let done: { value: T } | null = null
    try {
      withFoldedNotes(profile, (file) => {
        done = { value: read(new DatabaseSync(file)) }
      })
    } catch {
      // Read alone below.
    }
    if (done) return (done as { value: T }).value
  }
  return read(openToRead(notesFile(profile)))
}

/** Put it in place. The damaged file, when there is one, goes into a folder of its own beside the copies; its name is returned. */
export function finishRecovery(profile: string, now: number): string | null {
  const prepared = preparedFile(profile)
  checkNotesFile(prepared)
  const handle = openSync(prepared, 'r+')
  try {
    fsyncSync(handle)
  } finally {
    closeSync(handle)
  }
  const live = notesFile(profile)
  const there = ['', ...SIDECARS].map((suffix) => live + suffix).filter(holdsBytes)
  let aside: string | null = null
  if (there.length > 0) {
    const wanted = `${DAMAGED_PREFIX}${timestampForFile(now)}`
    for (let n = 1; aside === null; n++) {
      const name = n === 1 ? wanted : `${wanted}-${n}`
      try {
        mkdirSync(join(backupDirOf(profile), name))
        aside = name
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
    const folder = join(backupDirOf(profile), aside)
    // The file itself last: until then a start cut short finds it as it was.
    for (const file of [...there].reverse()) renameRetrying(file, join(folder, basename(file)))
    try {
      writeFileSync(join(folder, 'READ ME.txt'), 'Your notes file as Trading Notes found it, damaged. It went on with your newest good copy and what could still be read here.\r\nNothing uses this folder any more. You can delete it.\r\n')
    } catch {
      // Only words.
    }
  }
  for (const suffix of ['', ...SIDECARS]) remove(live + suffix)
  // The syncing has what he wrote since that copy was made, and must not take the older one for a change of his.
  try {
    writeFileSync(join(dirname(live), PUT_BACK_FILE), '')
  } catch {
    // Then the older one goes over like any change, and what it lacks lands in Trash.
  }
  renameRetrying(prepared, live)
  try {
    remove(join(backupDirOf(profile), PREPARED))
  } catch {
    // Removed the next time.
  }
  return aside
}
