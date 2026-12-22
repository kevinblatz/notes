import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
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
