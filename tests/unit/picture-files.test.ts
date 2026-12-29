/** When a picture's file goes from the folder, and when it must not (src/main/store/library.ts). Everything here is made up. */
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ctMoment } from '@shared/bias/clock'
import { dailyCopyAtStart } from '../../src/main/store/dailyCopy'
import { Library } from '../../src/main/store/library'
import { listCopies } from '../../src/main/store/upgradeCopy'
import { cleanupTempDirs, makePng, startDaily, tempDir } from './helpers'

afterEach(cleanupTempDirs)

const NOW = ctMoment('2026-12-14', 8 * 60)
const DAY = 86_400_000
const NOTE = 'note-with-picture-1'

function withPicture() {
  const profile = tempDir()
  const lib = new Library(join(profile, 'library'), { now: () => NOW })
  const picture = lib.importImage({ bytes: makePng(8, 6, [1, 2, 3]), name: 'made-up.png', width: 8, height: 6, preview: { bytes: makePng(4, 3, [1, 2, 3]), width: 4, height: 3 } })
  lib.createNote({ id: NOTE, title: 'With a picture', content: { type: 'doc', content: [{ type: 'noteImage', attrs: { attachmentId: picture.id } }] }, tags: [], placement: { kind: 'row', index: 0 } })
  const files = (): string[] => readdirSync(join(profile, 'library', 'attachments')).filter((name) => name.startsWith(picture.id)).sort()
  return { profile, lib, picture, files }
}

describe('a picture he cut to paste later', () => {
  it('outlives a start with the clock two months ahead, and one with it back again', () => {
    const { lib, picture, files } = withPicture()
    const saved = lib.saveNote({ id: NOTE, expectedRevision: 1, content: { type: 'doc', content: [{ type: 'paragraph' }] } })
    expect(saved.ok).toBe(true)
    // It is still in the note's earlier version: taken from there too, it is nobody's.
    lib.history.forget([NOTE])
    lib.collectGarbage(NOW)
    expect(lib.collectGarbage(NOW + 60 * DAY)).toEqual({ removed: 0, waiting: 1 })
    expect(lib.collectGarbage(NOW + DAY)).toEqual({ removed: 0, waiting: 1 })
    expect(lib.collectGarbage(NOW - 400 * DAY)).toEqual({ removed: 0, waiting: 1 })
    expect(files()).toHaveLength(2)
    expect(lib.getAttachment(picture.id)).not.toBeNull()
    // Two weeks of days in the app, and it goes.
    expect(startDaily(lib, NOW - 400 * DAY, 14)).toEqual({ removed: 1, waiting: 0 })
    expect(files()).toEqual([])
    lib.close()
  })
})

describe('Empty Trash', () => {
  it('with a picture another program holds: done, no error, and the file goes at a later start', () => {
    const { lib, picture, files } = withPicture()
    // Windows refuses to delete a file a program holds; a folder of its name is refused the same way here.
    const file = lib.attachments.originalPath(lib.getAttachment(picture.id)!)
    rmSync(file)
    mkdirSync(file)
    writeFileSync(join(file, 'held'), '')
    lib.trashNote(NOTE)
    expect(lib.purge('all').trashCount).toBe(0)
    expect(lib.db.listAttachments()).toEqual([])
    lib.collectGarbage(NOW)
    startDaily(lib, NOW, 20)
    expect(files().length).toBeGreaterThan(0)
    rmSync(join(file, 'held'))
    rmdirSync(file)
    writeFileSync(file, makePng(8, 6, [1, 2, 3]))
    expect(startDaily(lib, NOW + 20 * DAY, 1)).toEqual({ removed: 0, waiting: 0 })
    expect(files()).toEqual([])
    lib.close()
  })

  it('leaves the picture of a kept copy where it is, so the copy shows it when it is put back; it goes with the last copy', () => {
    const { profile, lib, files } = withPicture()
    lib.close()
    expect(dailyCopyAtStart({ profile, version: '1.0.0', now: NOW }).state).toBe('made')
    const again = new Library(join(profile, 'library'), { now: () => NOW })
    again.trashNote(NOTE)
    again.purge('all')
    expect(files()).toHaveLength(2)
    startDaily(again, NOW, 30)
    expect(files()).toHaveLength(2)
    for (const copy of listCopies(profile)) rmSync(copy.dir, { recursive: true })
    startDaily(again, NOW + 30 * DAY, 1)
    expect(files()).toEqual([])
    again.close()
  })

  it('no other file in the folder is touched, and with no copy a picture deleted for good is gone at once', () => {
    const { lib, files } = withPicture()
    const his = join(lib.dataDir, 'attachments', 'my own.png')
    writeFileSync(his, 'his')
    lib.trashNote(NOTE)
    lib.purge('all')
    expect(files()).toEqual([])
    startDaily(lib, NOW, 30)
    expect(existsSync(his)).toBe(true)
    lib.close()
  })
})
