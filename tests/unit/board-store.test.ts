/**
 * The board in the notes file: one note moved, made or thrown away is a few rows written, however
 * many notes there are, and what is stored is always the whole board exactly as it was asked for.
 */
import { afterEach, expect, it } from 'vitest'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { insertNote, keyboardMove, moveNote, normalizeLayout, removeNote } from '@shared/layout'
import type { BoardLayout } from '@shared/types'
import { placesToWrite, ROOM } from '../../src/main/store/boardRows'
import { NotesDb } from '../../src/main/store/db'
import { cleanupTempDirs, tempDir, text } from './helpers'

afterEach(cleanupTempDirs)

const id = (n: number): string => `note-${String(n).padStart(8, '0')}`
const atEnd = { kind: 'row' as const, index: 9999 }

/** The board as every version so far reads it: rows by position, notes by slot. */
function asRead(file: string): BoardLayout {
  const raw = new DatabaseSync(file, { readOnly: true })
  const rows = raw.prepare('SELECT id FROM board_rows ORDER BY position').all() as Array<{ id: string }>
  const slots = raw.prepare('SELECT note_id, row_id FROM board_slots ORDER BY slot').all() as Array<{ note_id: string; row_id: string }>
  raw.close()
  return { rows: rows.map((row) => ({ id: row.id, notes: slots.filter((slot) => slot.row_id === row.id).map((slot) => slot.note_id) })) }
}

/** How many rows of the file `run` changes. */
function changed(db: NotesDb, run: () => unknown): number {
  const count = (): number => (db as unknown as { db: DatabaseSync }).db.prepare('SELECT total_changes() AS n').get()!.n as number
  const before = count()
  run()
  return count() - before
}

function board(notes: number): { db: NotesDb; file: string } {
  const file = join(tempDir(), 'notes.db')
  const db = new NotesDb(file)
  db.transaction(() => {
    for (let n = 1; n <= notes; n++) db.createNote({ id: id(n), title: null, content: text(`note ${n}`), tags: [], placement: atEnd })
  })
  return { db, file }
}

it('one note moved, made, thrown away or brought back writes a few rows of a board of 600', () => {
  const { db, file } = board(600)
  const down = keyboardMove(db.getLayout(), id(300), 'down', () => 'made-row-1')!
  expect(changed(db, () => db.saveLayout(down))).toBeLessThanOrEqual(2)
  const far = moveNote(db.getLayout(), id(500), { kind: 'row', index: 3 }, () => 'made-row-2')
  expect(changed(db, () => db.saveLayout(far))).toBeLessThanOrEqual(3)
  const paired = moveNote(db.getLayout(), id(20), { kind: 'slot', rowId: db.getLayout().rows[100]!.id, index: 0 }, () => 'made-row-3')
  expect(changed(db, () => db.saveLayout(paired))).toBeLessThanOrEqual(4)
  // The note itself, its row and its place in it.
  expect(changed(db, () => db.createNote({ id: id(601), title: null, content: text('new'), tags: [], placement: { kind: 'row', index: 0 } }))).toBeLessThanOrEqual(4)
  expect(changed(db, () => db.trashNote(id(450)))).toBeLessThanOrEqual(4)
  expect(changed(db, () => db.restoreNote(id(450)))).toBeLessThanOrEqual(5)
  expect(changed(db, () => db.saveLayout(db.getLayout()))).toBe(0)
  expect(asRead(file)).toEqual(db.getLayout())
  expect(db.getLayout().rows.flatMap((row) => row.notes)).toHaveLength(601)
  db.close()
})

it('whatever is done to it, the file holds the board as it was asked for', () => {
  const { db, file } = board(40)
  let made = 40
  let rowId = 0
  let seed = 11
  const random = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n
  const newRow = (): string => `made-row-${++rowId}`
  const gone: string[] = []
  for (let step = 0; step < 400; step++) {
    const now = db.getLayout()
    const notes = now.rows.flatMap((row) => row.notes)
    const one = notes[random(notes.length)]!
    const place = random(2) === 0 ? { kind: 'row' as const, index: random(now.rows.length + 1) } : { kind: 'slot' as const, rowId: now.rows[random(now.rows.length)]!.id, index: random(3) }
    let expected: BoardLayout | null = null
    switch (random(8)) {
      case 0: {
        const note = id(++made)
        const layout = db.createNote({ id: note, title: null, content: text('new'), tags: [], placement: place }).layout
        // The rows it made have ids of their own: the same notes in the same places.
        expect(layout.rows.map((row) => row.notes)).toEqual(insertNote(now, note, place, newRow).rows.map((row) => row.notes))
        break
      }
      case 1:
        if (notes.length > 5) {
          expect(db.trashNote(one)).toEqual(removeNote(now, one))
          gone.push(one)
        }
        break
      case 2:
        if (gone.length > 0) db.restoreNote(gone.splice(random(gone.length), 1)[0]!)
        break
      case 3:
        expected = { rows: [...now.rows].sort(() => random(3) - 1) }
        break
      case 4:
        expected = { rows: now.rows.map((row) => ({ id: row.id, notes: [...row.notes].reverse() })) }
        break
      default:
        expected = moveNote(now, one, place, newRow)
    }
    if (expected) expect(db.saveLayout(expected)).toEqual(normalizeLayout(expected, notes, newRow))
    expect(asRead(file)).toEqual(db.getLayout())
  }
  expect(new Set(db.getLayout().rows.flatMap((row) => row.notes))).toEqual(new Set(db.liveIds()))
  db.close()
})

it('a board an older version wrote (0, 1, 2, ...) is numbered with room once; after that a move is one row', () => {
  const { db, file } = board(200)
  db.close()
  const raw = new DatabaseSync(file)
  raw.exec('UPDATE board_rows SET position = (SELECT COUNT(*) FROM board_rows b WHERE b.position < board_rows.position)')
  raw.close()
  const again = new NotesDb(file)
  const first = keyboardMove(again.getLayout(), id(100), 'down', () => 'x')!
  expect(changed(again, () => again.saveLayout(first))).toBe(200)
  expect(asRead(file)).toEqual(first)
  const next = keyboardMove(again.getLayout(), id(100), 'down', () => 'x')!
  expect(changed(again, () => again.saveLayout(next))).toBe(1)
  expect(asRead(file)).toEqual(next)
  again.close()
})

it('places: only of rows that moved or are new, between their neighbours, and all anew when there is no room', () => {
  const stored = new Map([['a', 0], ['b', ROOM], ['c', 2 * ROOM], ['d', 3 * ROOM]])
  expect(placesToWrite(['a', 'b', 'c', 'd'], stored)).toEqual(new Map())
  expect(placesToWrite(['a', 'c', 'd'], stored)).toEqual(new Map())
  expect(placesToWrite(['d', 'a', 'b', 'c'], stored)).toEqual(new Map([['d', -ROOM]]))
  expect(placesToWrite(['a', 'x', 'b', 'c', 'd', 'y'], stored)).toEqual(new Map([['x', ROOM / 2], ['y', 4 * ROOM]]))
  expect(placesToWrite(['a', 'b', 'c'], new Map())).toEqual(new Map([['a', 0], ['b', ROOM], ['c', 2 * ROOM]]))
  expect(placesToWrite(['a', 'x', 'b'], new Map([['a', 5], ['b', 6]]))).toEqual(new Map([['a', 0], ['x', ROOM], ['b', 2 * ROOM]]))
  // Rows put above the same one again and again: the room halves each time, then all are numbered once.
  const places = new Map(stored)
  const order = ['a', 'b', 'c', 'd']
  let whole = 0
  for (let n = 0; n < 100; n++) {
    order.splice(1, 0, `n${n}`)
    const write = placesToWrite(order, places)
    for (const [row, place] of write) places.set(row, place)
    if (write.size > 1) whole++
    expect([...places].sort((a, b) => a[1] - b[1]).map(([row]) => row)).toEqual(order)
    expect([...places.values()].every(Number.isSafeInteger)).toBe(true)
  }
  expect(whole).toBeLessThanOrEqual(6)
})
