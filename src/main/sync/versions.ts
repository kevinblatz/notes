/**
 * What this computer knows of the versions of each item (docs/SYNC.md, "Versions"), in a file of its
 * own beside the notes file: library/sync.db. The notes file knows nothing of it, and neither do the
 * daily copies: with this file gone the computer only forgets which versions it had, and the next
 * comparison finds the same words again.
 *
 * A version's name is `<run>.<number>`: the run is new at every start of the app, so a copied or a
 * restored profile never gives two versions one name. Within one run every later version of an item
 * was made from the earlier ones, so of each run only the last name has to be kept in `seen`.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { decide } from '@shared/sync/decide'
import type { ItemKey, Verdict, VersionMark } from '@shared/sync/types'
import type { PictureRef } from '@shared/sync/values'
import { saysDamaged } from '../store/notesCheck'

export const MOST_SEEN = 200

/** What says which version it is. */
export interface Named {
  v: string
  h: string
  at: number
  seen: string[]
}

/** A version that another computer has had: where this one and that one last said the same. */
export interface Based extends Named {
  /** Which computer; '' for one of ours that others may have had. */
  of: string
}

/** A version without its value. */
export interface Mark extends VersionMark {
  /** Deleted for good. */
  gone: boolean
  binned: boolean
  /** The newest version of each computer that this one has had too, the last heard first. */
  bases: Based[]
}

/** What is kept in memory of each item: its values stay in the file. */
export interface Kept extends Mark {
  /** What the notes file says, when that is not word for word what the version says (it was put in, and reads back a little differently). */
  local: string | null
  /** What `items.ts` said of it when it was last looked at. */
  stamp: string
  /** The version the other computers were last given. */
  sent: string | null
}

export interface Change extends Kept {
  /** As canon.ts writes it; undefined leaves what is there. */
  value?: string
  /** Each with its value, unless that is kept already. */
  bases: Array<Based & { value?: string | null }>
}

export const hashOf = (text: string): string => createHash('sha256').update(text).digest('base64url').slice(0, 32)

const runOf = (v: string): { run: string; n: number } => {
  const dot = v.lastIndexOf('.')
  return { run: v.slice(0, dot), n: Number(v.slice(dot + 1)) }
}

/** Whether the one was made from version `v`, or is it. */
export function knows(mark: Pick<VersionMark, 'v' | 'seen'>, v: string): boolean {
  if (mark.v === v) return true
  const { run, n } = runOf(v)
  return [mark.v, ...mark.seen].some((name) => {
    const other = runOf(name)
    return name === v || (other.run === run && other.n >= n)
  })
}

/** Of each run the last name, the newest last. */
export function short(names: readonly string[], v: string): string[] {
  const last = new Map<string, number>()
  for (const name of names) {
    const { run, n } = runOf(name)
    const before = last.get(run) ?? -1
    last.delete(run)
    last.set(run, Math.max(before, n))
  }
  return [...last].map(([run, n]) => `${run}.${n}`).filter((name) => name !== v).slice(-MOST_SEEN)
}

/** decide.ts, with what `short` left out put back. */
export function verdict(here: VersionMark | undefined, theirs: VersionMark): Verdict {
  if (!here) return 'take'
  const full = (a: VersionMark, b: VersionMark): VersionMark => (knows(a, b.v) && a.v !== b.v ? { ...a, seen: [...a.seen, b.v] } : a)
  return decide(full(here, theirs), full(theirs, here))
}

interface Row {
  key: string
  v: string
  h: string
  at: number
  seen: string
  gone: number
  binned: number
  bases: string
  local: string | null
  stamp: string
  sent: string | null
}

const COLUMNS = 'key, v, h, at, seen, gone, binned, bases, local, stamp, sent'

export class Versions {
  private db: DatabaseSync
  private readonly statements = new Map<string, StatementSync>()
  readonly items = new Map<ItemKey, Kept>()
  /** The pictures of the items, by the id a note or a trade shows them under. `missing`: its file has not come yet. */
  readonly pictures = new Map<string, { ref: PictureRef; missing: boolean }>()
  private run = randomBytes(6).toString('hex')
  private last = 0
  private closed = false
  /** Something may be in `expected`. */
  private waits = true

  /** Beside it: where he syncs and as which computer, so that a damaged record never ends it without a word. */
  private readonly placeFile: string

  constructor(file: string) {
    this.placeFile = join(dirname(file), 'sync-place.json')
    this.db = open(file)
    if (this.get('computer') === undefined) this.startAgain()
    for (const row of this.stmt(`SELECT ${COLUMNS} FROM items`).all() as unknown as Row[]) {
      this.items.set(row.key as ItemKey, {
        v: row.v, h: row.h, at: row.at, seen: JSON.parse(row.seen) as string[], gone: row.gone === 1, binned: row.binned === 1,
        bases: JSON.parse(row.bases) as Based[], local: row.local, stamp: row.stamp, sent: row.sent
      })
    }
    for (const row of this.stmt('SELECT id, ref, missing FROM pictures').all() as Array<{ id: string; ref: string; missing: number }>) {
      this.pictures.set(row.id, { ref: JSON.parse(row.ref) as PictureRef, missing: row.missing === 1 })
    }
  }

  /** The record is new and he was syncing: it goes on, as a new computer, with what the old one left in the folder. */
  private startAgain(): void {
    try {
      const { place, computer } = JSON.parse(readFileSync(this.placeFile, 'utf8')) as { place?: { name?: unknown; path?: unknown } | null; computer?: unknown }
      if (typeof place?.name !== 'string' || typeof place.path !== 'string') return
      this.set('place', { name: place.name, path: place.path })
      this.set('last', { name: place.name, path: place.path })
      if (typeof computer === 'string') this.set('was', [{ id: computer, at: Date.now() }])
    } catch {
      // Never synced here.
    }
  }

  /** Beside the record. A disk that is full says so elsewhere. */
  keepPlace(place: { name: string; path: string } | null, computer: string): void {
    const temp = `${this.placeFile}.tmp`
    try {
      writeFileSync(temp, JSON.stringify({ place, computer }), { flush: true })
      renameSync(temp, this.placeFile)
    } catch {
      rmSync(temp, { force: true })
    }
  }

  keepPicture(id: string, ref: PictureRef, missing = false): void {
    this.stmt('INSERT INTO pictures (id, ref, missing) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET ref = excluded.ref, missing = excluded.missing').run(id, JSON.stringify(ref), Number(missing))
    this.pictures.set(id, { ref, missing })
  }

  /** The items in the order of their keys, with their values, a few at a time. */
  page(after: string, count: number): Array<{ key: ItemKey; value: string | null; base: string | null }> {
    return this.stmt('SELECT key, value, base FROM items WHERE key > ? ORDER BY key LIMIT ?').all(after, count) as Array<{ key: ItemKey; value: string | null; base: string | null }>
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.statements.clear()
    this.db.close()
  }

  private stmt(sql: string): StatementSync {
    let statement = this.statements.get(sql)
    if (!statement) this.statements.set(sql, (statement = this.db.prepare(sql)))
    return statement
  }

  nextName(): string {
    return `${this.run}.${++this.last}`
  }

  /** Whether another computer can have this one: it was sent, or it is from before the app was started, and the profile was copied since. */
  mayBeThere(known: Kept): boolean {
    return !known.gone && (known.sent === known.v || !known.v.startsWith(`${this.run}.`))
  }

  get<T>(key: string): T | undefined {
    const row = this.stmt('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    return row ? (JSON.parse(row.value) as T) : undefined
  }

  set(key: string, value: unknown): void {
    this.stmt('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value ?? null))
  }

  /** The value of an item as it is kept, and of its base; null when it is deleted for good (or has none). */
  value(key: ItemKey): string | null {
    return (this.stmt('SELECT value FROM items WHERE key = ?').get(key) as { value: string | null } | undefined)?.value ?? null
  }

  /** The values of the bases of an item, in their order; null for one that says what the item says. */
  baseValues(key: ItemKey): unknown[] {
    const text = (this.stmt('SELECT base FROM items WHERE key = ?').get(key) as { base: string | null } | undefined)?.base
    return text ? (JSON.parse(text) as unknown[]) : []
  }

  /** What is about to be in the notes file, before it is: `write` follows when it is, or the next start finds it here. */
  expect(changes: ReadonlyMap<ItemKey, Change>): void {
    if (changes.size === 0) return
    this.set('expected', [...changes].map(([key, change]) => [key, change.value === undefined && !change.gone ? { ...change, value: this.value(key) ?? undefined } : change]))
    this.waits = true
  }

  expected(): Array<[ItemKey, Change]> {
    return this.waits ? (this.get<Array<[ItemKey, Change]> | null>('expected') ?? []) : []
  }

  /** `done`: nothing is expected any more. */
  write(changes: ReadonlyMap<ItemKey, Change>, done = false): void {
    if (changes.size === 0 && !(done && this.waits)) return
    this.together(() => {
      if (done && this.waits) this.set('expected', null)
      const put = this.stmt(
        `INSERT INTO items (${COLUMNS}, value, base) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET v = excluded.v, h = excluded.h, at = excluded.at, seen = excluded.seen, gone = excluded.gone, binned = excluded.binned,
           bases = excluded.bases, local = excluded.local, stamp = excluded.stamp, sent = excluded.sent, value = excluded.value, base = excluded.base`
      )
      for (const [key, change] of changes) {
        const value = change.gone ? null : change.value !== undefined ? change.value : this.value(key)
        const bases = change.bases.map(({ value: _value, ...base }) => base)
        put.run(key, change.v, change.h, change.at, JSON.stringify(change.seen), Number(change.gone), Number(change.binned), JSON.stringify(bases), change.local, change.stamp, change.sent, value, this.baseText(key, change))
      }
    })
    if (done) this.waits = false
    for (const [key, { value: _value, ...kept }] of changes) this.items.set(key, { ...kept, bases: kept.bases.map(({ value: _said, ...base }) => base) })
  }

  /** The values of the bases as they are kept: those that are not here yet, and the others from where they are. */
  private baseText(key: ItemKey, change: Change): string | null {
    if (change.bases.every((base) => base.h === change.h)) return null
    const old = this.items.get(key)
    let there: unknown[] | null = null
    const texts = change.bases.map((base) => {
      if (base.h === change.h) return 'null'
      if (base.value !== undefined) return base.value ?? 'null'
      const nth = old?.bases.findIndex((one) => one.v === base.v) ?? -1
      if (base.h === old?.h) return this.value(key) ?? 'null'
      return nth < 0 ? 'null' : JSON.stringify((there ??= this.baseValues(key))[nth] ?? null)
    })
    return `[${texts.join(',')}]`
  }

  /** The version every item has now is with the others. */
  allSent(names: Iterable<readonly [ItemKey, string]>): void {
    this.together(() => {
      const mark = this.stmt('UPDATE items SET sent = ? WHERE key = ?')
      for (const [key, v] of names) {
        const item = this.items.get(key)
        if (!item || item.sent === v) continue
        mark.run(v, key)
        item.sent = v
      }
    })
  }

  /** Whatever was known of the items is forgotten. */
  forget(): void {
    this.db.exec('DELETE FROM items')
    this.set('expected', null)
    this.items.clear()
    // What is made from here on was not made from what came before.
    this.run = randomBytes(6).toString('hex')
  }

  together<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }
}

/** The file; a damaged one is put aside for a new one. */
function open(file: string): DatabaseSync {
  try {
    return prepared(file)
  } catch (error) {
    if (!saysDamaged(error) || !existsSync(file)) throw error
    rmSync(`${file}.unreadable`, { force: true })
    renameSync(file, `${file}.unreadable`)
    for (const end of ['-wal', '-shm']) rmSync(file + end, { force: true })
    return prepared(file)
  }
}

function prepared(file: string): DatabaseSync {
  const db = new DatabaseSync(file)
  try {
    db.exec(`PRAGMA busy_timeout = 250; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS items (
        key TEXT PRIMARY KEY, v TEXT NOT NULL, h TEXT NOT NULL, at INTEGER NOT NULL, seen TEXT NOT NULL,
        gone INTEGER NOT NULL, binned INTEGER NOT NULL, bases TEXT NOT NULL, local TEXT, stamp TEXT NOT NULL, sent TEXT,
        value TEXT, base TEXT
      );
      CREATE TABLE IF NOT EXISTS pictures (id TEXT PRIMARY KEY, ref TEXT NOT NULL, missing INTEGER NOT NULL DEFAULT 0);`)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
