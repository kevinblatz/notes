/** What he reads when a file will not do (src/main/store/plainError.ts), from the errors Node and SQLite really give. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { systemName } from '@shared/platform'
import { DISK_FULL, NOTES_DAMAGED, plainError, plainReason, said } from '../../src/main/store/plainError'
import { cleanupTempDirs, tempDir } from './helpers'

afterEach(cleanupTempDirs)

const caught = (run: () => unknown): unknown => {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('it did not fail')
}

describe('errors in plain words', () => {
  it('a full disk, as SQLite says it', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE t(a); PRAGMA max_page_count = 3')
    const error = caught(() => db.exec(`INSERT INTO t VALUES (randomblob(100000))`))
    db.close()
    expect((error as Error).message).toContain('disk is full')
    expect(plainError(error)).toBe('The disk is full.')
  })

  it('a damaged file, one that is no database, and one another program holds', () => {
    const dir = tempDir()
    const file = join(dir, 'a.db')
    writeFileSync(file, 'this is not a database, though it is long enough to be looked at'.repeat(20))
    const open = new DatabaseSync(file)
    expect(plainReason(caught(() => open.exec('SELECT * FROM sqlite_master')))).toBe(NOTES_DAMAGED)
    open.close()

    const held = join(dir, 'b.db')
    const one = new DatabaseSync(held)
    one.exec('CREATE TABLE t(a); BEGIN EXCLUSIVE')
    const two = new DatabaseSync(held)
    expect(plainReason(caught(() => two.exec('INSERT INTO t VALUES (1)')))).toBe('Another program is using a file in the notes folder.')
    two.close()
    one.close()
  })

  it('Node’s own, by their code or by their words once they have crossed to the window', () => {
    const dir = tempDir()
    expect(plainReason(caught(() => readFileSync(join(dir, 'not-there'))))).toBe('The folder or the file is not there any more.')
    mkdirSync(join(dir, 'folder'))
    const full = Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })
    expect(plainReason(full)).toBe(DISK_FULL)
    expect(plainReason(new Error('ENOSPC: no space left on device, write'))).toBe(DISK_FULL)
    expect(plainReason(new Error('EBUSY: resource busy or locked'))).toContain('Another program')
    expect(plainReason(Object.assign(new Error('EPERM'), { code: 'EPERM' }))).toBe(`${systemName(process.platform)} did not allow it in that folder.`)
    // Anything else stays as it is: a message made for him is not swallowed.
    expect(plainReason(new Error('This note is no longer in your collection.'))).toBeNull()
    expect(plainError(new Error('This note is no longer in your collection.'))).toBe('This note is no longer in your collection.')
  })

  it('a note that cannot be stored says that his words are safe; nothing else claims so', () => {
    const full = new Error('ENOSPC: no space left on device, write')
    expect((said(full, true) as Error).message).toBe('The disk is full. Your words are still here; they save by themselves once there is room.')
    expect((said(full, false) as Error).message).toBe('The disk is full.')
    const own = new Error('Request refused.')
    expect(said(own, true)).toBe(own)
  })
})
