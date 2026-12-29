import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, tempDir, text } from './helpers'

afterEach(cleanupTempDirs)

/** Every file under `dir` in which the word can still be read. */
function filesWith(dir: string, word: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesWith(path, word) : readFileSync(path).includes(word) ? [name] : []
  })
}

it('what is deleted for good cannot be read back from the notes file', () => {
  const dir = tempDir()
  const lib = new Library(dir)
  for (let i = 0; i < 40; i++) lib.createNote({ id: `other-note-${i}`, title: null, content: text('ordinary words '.repeat(60)), tags: [], placement: { kind: 'row', index: 0 } })
  lib.createNote({ id: 'gone-note-0001', title: null, content: text('ZEBRAWORD made up '.repeat(300)), tags: [], placement: { kind: 'row', index: 0 } })
  lib.createEntry({ id: 'gone-entry-0001', data: { kind: 'trade', day: '2026-12-21', rawText: 'QUOKKAWORD made up '.repeat(30) } as never })
  lib.trashNote('gone-note-0001')
  lib.trashEntry('gone-entry-0001')
  lib.purge('all')
  lib.close()
  expect({ note: filesWith(dir, 'ZEBRAWORD'), entry: filesWith(dir, 'QUOKKAWORD') }).toEqual({ note: [], entry: [] })
})

it('what was deleted for good before the app wiped it goes once, at a quit, and nothing else changes', () => {
  const dir = tempDir()
  const make = new Library(dir)
  make.createNote({ id: 'kept-note-0001', title: 'Kept', content: text('Still here.'), tags: [], placement: { kind: 'row', index: 0 } })
  make.createNote({ id: 'gone-note-0001', title: null, content: text('ZEBRAWORD made up '.repeat(300)), tags: [], placement: { kind: 'row', index: 0 } })
  make.close()
  // As a version before 1.0.0 deleted it: the space only marked as free.
  const old = new DatabaseSync(join(dir, 'notes.db'))
  old.exec(`PRAGMA secure_delete = OFF; PRAGMA foreign_keys = ON; DELETE FROM notes WHERE id = 'gone-note-0001'`)
  old.close()
  expect(filesWith(dir, 'ZEBRAWORD')).toEqual(['notes.db'])

  const lib = new Library(dir)
  expect(lib.db.wipeOldRemains()).toBe(true)
  expect(lib.db.wipeOldRemains()).toBe(false)
  lib.close()
  expect(filesWith(dir, 'ZEBRAWORD')).toEqual([])
  const again = new Library(dir)
  expect(again.db.wipeOldRemains()).toBe(false)
  expect(again.listLive().map((note) => note.plainText)).toEqual(['Still here.'])
  expect(again.db.schemaVersion()).toBe(2)
  again.close()
})
