/** What another program holds (a virus scan, a copy tool, a viewer) for a moment: the notes file at start, a picture at an export or a restore. */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import { BackupReader, exportBackup, importBackup } from '../../src/main/store/backup'
import { isHeldElsewhere } from '../../src/main/store/db'
import { Library } from '../../src/main/store/library'
import { cleanupTempDirs, makePng, tempDir, text } from './helpers'

afterEach(cleanupTempDirs)

const APP = { appVersion: '0.0.0-test' }
const atEnd = { kind: 'row' as const, index: 9999 }
const withPicture = (lib: Library, id: string, words: string): string => {
  const picture = lib.importImage({ bytes: makePng(8, 6, [200, 30, words.length]), name: null, width: 8, height: 6, preview: null })
  lib.createNote({ id, title: null, content: { type: 'doc', content: [...text(words).content!, { type: 'noteImage', attrs: { attachmentId: picture.id } }] }, tags: [], placement: atEnd })
  return picture.id
}

it('the notes file held for a moment at the start is waited for', async () => {
  const dir = tempDir()
  const first = new Library(dir)
  first.createNote({ id: 'his-own-note-01', title: null, content: text('his own words'), tags: [], placement: atEnd })
  first.close()
  const holder = spawn(process.execPath, ['-e', `const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(process.argv[1])
    db.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE')
    console.log('held')
    setTimeout(() => { db.exec('COMMIT'); db.close() }, 600)`, join(dir, 'notes.db')], { stdio: ['ignore', 'pipe', 'ignore'] })
  const ended = new Promise((resolve) => holder.once('exit', resolve))
  await new Promise((resolve) => holder.stdout.once('data', resolve))
  const lib = new Library(dir)
  expect(lib.listLive().map((note) => note.plainText)).toEqual(['his own words'])
  lib.close()
  await ended
})

it('held while the app runs, a write gives up soon and nothing of it is stored: the app is not stopped for seconds', async () => {
  const dir = tempDir()
  const lib = new Library(dir)
  lib.createNote({ id: 'his-own-note-01', title: null, content: text('his own words'), tags: [], placement: atEnd })
  const other = new DatabaseSync(join(dir, 'notes.db'))
  other.exec('BEGIN IMMEDIATE')
  const started = performance.now()
  let refused: unknown = null
  try {
    lib.saveNote({ id: 'his-own-note-01', expectedRevision: 1, title: null, content: text('more'), tags: [] })
  } catch (error) {
    refused = error
  }
  expect(performance.now() - started).toBeLessThan(1500)
  expect(isHeldElsewhere(refused)).toBe(true)
  expect(isHeldElsewhere(new Error('The disk is full.'))).toBe(false)
  other.exec('COMMIT')
  other.close()
  expect(lib.saveNote({ id: 'his-own-note-01', expectedRevision: 1, title: null, content: text('more'), tags: [] }).ok).toBe(true)
  lib.close()
})

it('an export that cannot read a picture ends, says so, and leaves no half file', async () => {
  const lib = new Library(tempDir())
  const path = lib.attachments.originalPath(lib.getAttachment(withPicture(lib, 'note-00000001', 'a chart'))!)
  // Stands in for a file another program holds: it is there, and cannot be read as a file.
  rmSync(path)
  mkdirSync(path)
  const file = join(tempDir(), 'my.tnbackup')
  await expect(exportBackup(lib, file, APP.appVersion)).rejects.toThrow()
  expect([existsSync(file), existsSync(`${file}.partial`)]).toEqual([false, false])
  lib.close()
}, 10_000)

it('Replace is done when an old picture cannot be removed: the file is left over, nothing else', async () => {
  const source = new Library(tempDir())
  source.createNote({ id: 'from-backup-0001', title: null, content: text('from the backup'), tags: [], placement: atEnd })
  const file = join(tempDir(), 'my.tnbackup')
  await exportBackup(source, file, APP.appVersion)
  source.close()

  const lib = new Library(tempDir())
  withPicture(lib, 'note-00000001', 'replaced')
  const remove = vi.spyOn(lib.attachments, 'remove').mockImplementation(() => {
    throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
  })
  const reader = await BackupReader.open(file)
  const result = await importBackup(lib, reader, 'replace', APP)
  reader.close()
  expect(remove).toHaveBeenCalled()
  expect(result).toMatchObject({ ok: true, added: 1 })
  expect(lib.listLive().map((note) => note.plainText)).toEqual(['from the backup'])
  lib.close()
})
