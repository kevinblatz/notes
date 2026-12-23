/**
 * Earlier versions of a note (main/store/history.ts): what one slip of the keyboard takes is kept,
 * an emptied note goes to Trash with its words, ordinary writing keeps next to nothing, and what is
 * deleted for good is gone from here too.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { HISTORY_FILE, MAX_VERSIONS, SITTING_MS } from '../../src/main/store/history'
import { Library, ORPHAN_GRACE_MS } from '../../src/main/store/library'
import type { RichDoc } from '../../src/shared/types'
import { cleanupTempDirs, makePng, tempDir, text, startDaily } from './helpers'

afterEach(cleanupTempDirs)

const DAY = 24 * 60 * 60 * 1000
const ID = 'note-history-1'
const PLAN = 'plan for the day wait for the sweep of london low then the shift and the gap into it no trades before the open'

/** A collection whose clock the test moves, with one note in it, and his typing: each call is one save of the open note. */
function writing(first = PLAN, dir = tempDir()): { lib: Library; dir: string; type: (words: string | RichDoc, title?: string | null) => void; clock: { at: number }; kept: () => string[] } {
  const clock = { at: new Date(2026, 11, 21, 8, 0).getTime() }
  const lib = new Library(dir, { now: () => clock.at })
  if (!lib.db.getNote(ID)) lib.createNote({ id: ID, title: null, content: text(first), tags: [], placement: { kind: 'row', index: 0 } })
  return {
    lib,
    dir,
    clock,
    type: (words, title = null) => {
      clock.at += 1000
      const saved = lib.saveNote({ id: ID, expectedRevision: lib.db.getNote(ID)!.revision, title, content: typeof words === 'string' ? text(words) : words, tags: [] })
      expect(saved.ok).toBe(true)
    },
    kept: () => lib.noteVersions(ID).map((version) => version.text)
  }
}

describe('what is kept', () => {
  it('the whole note, when all of it is typed over with one letter', () => {
    const { lib, type, kept } = writing()
    type(`${PLAN} and one more line`)
    type('s')
    type('so')
    expect(kept()[0]).toBe(`${PLAN} and one more line`)
    const version = lib.noteVersions(ID)[0]!
    expect(lib.noteVersion(ID, version.id)?.content).toEqual(text(`${PLAN} and one more line`))
    lib.close()
  })

  it('the fullest, when it goes a word at a time', () => {
    const { lib, type, kept } = writing()
    const full = `${PLAN} and one more line`
    type(full)
    const words = full.split(' ')
    for (let left = words.length - 1; left >= 0; left--) type(words.slice(0, left).join(' '))
    // Once, not once a word; the version of when he came to it is there as well.
    expect(kept()).toEqual([full, PLAN])
    lib.close()
  })

  it('a picture taken out', () => {
    const { lib, type } = writing()
    const picture = lib.importImage({ bytes: makePng(4, 4, [10, 20, 30]), name: 'a.png', width: 4, height: 4, preview: null })
    const withPicture: RichDoc = { type: 'doc', content: [...text(PLAN).content!, { type: 'noteImage', attrs: { attachmentId: picture.id } }] }
    type(withPicture)
    type(PLAN)
    expect(lib.noteVersions(ID)[0]!.pictures).toBe(1)
    lib.close()
  })

  it('next to nothing while he writes, and fixes what he wrote', () => {
    const { lib, type, kept } = writing('')
    let so = ''
    for (const word of `${PLAN} ${PLAN}`.split(' ')) {
      type((so += ` ${word}x`))
      type((so = so.slice(0, -1)))
    }
    expect(kept()).toEqual([])
    lib.close()
  })

  it('the note as it was each time he came back to it, and at the end of every day', () => {
    const { lib, type, clock, kept } = writing('monday')
    type('monday one')
    clock.at += SITTING_MS
    type('monday one two')
    clock.at += DAY
    type('monday one two tuesday')
    expect(kept()).toEqual(['monday one two', 'monday one', 'monday'])
    lib.close()
  })

  it('no more than so many of one note: the last of every day stays longest', () => {
    const { lib, type, clock } = writing('start')
    for (let day = 0; day < 20; day++) {
      clock.at += DAY
      for (let sitting = 0; sitting < 5; sitting++) {
        clock.at += SITTING_MS
        type(`day ${day} sitting ${sitting}`)
      }
    }
    const kept = lib.noteVersions(ID)
    expect(kept).toHaveLength(MAX_VERSIONS)
    for (let day = 0; day < 19; day++) expect(kept.map((version) => version.text)).toContain(`day ${day} sitting 4`)
    lib.close()
  })
})

describe('an emptied note', () => {
  it('goes to Trash with what it held, and comes back whole', () => {
    const { lib, type } = writing()
    type('')
    const left = lib.discardEmptyNote(ID)
    expect(left).toMatchObject({ discarded: true, trashed: true, trashCount: 1 })
    expect(lib.listLive()).toEqual([])
    expect(lib.restoreNote(ID)?.note.content).toEqual(text(PLAN))
    lib.close()
  })

  it('also after a letter typed by mistake and taken away again, and after the app was started in between', () => {
    const first = writing()
    first.type('s')
    first.type('')
    first.lib.close()
    const { lib } = writing(PLAN, first.dir)
    expect(lib.discardEmptyNote(ID).trashed).toBe(true)
    expect(lib.listTrash()[0]!.snippet).toBe(PLAN)
    lib.close()
  })

  it('that never held anything leaves nothing behind', () => {
    const { lib, type } = writing('')
    type('  ')
    expect(lib.discardEmptyNote(ID)).toMatchObject({ discarded: true, trashed: false, trashCount: 0 })
    lib.close()
  })
})

describe('the pictures and the end of it', () => {
  it('a picture only an earlier version shows stays on the disk, and goes with the note', () => {
    const { lib, type, clock, dir } = writing()
    const picture = lib.importImage({ bytes: makePng(4, 4, [10, 20, 30]), name: 'a.png', width: 4, height: 4, preview: null })
    type({ type: 'doc', content: [...text(PLAN).content!, { type: 'noteImage', attrs: { attachmentId: picture.id } }] })
    type(PLAN)
    startDaily(lib, clock.at, 30)
    expect(lib.getAttachment(picture.id)).not.toBeNull()
    lib.trashNote(ID)
    lib.purge([ID])
    expect(lib.getAttachment(picture.id)).toBeNull()
    expect(lib.noteVersions(ID)).toEqual([])
    lib.close()
    expect(readdirSync(dir, { recursive: true }).filter((name) => String(name).endsWith('.png'))).toEqual([])
  })

  it('words deleted for good cannot be read back from the file', () => {
    const { lib, type, dir } = writing('ZEBRAWORD one two three')
    type('gone')
    expect(lib.noteVersions(ID)).toHaveLength(1)
    lib.trashNote(ID)
    lib.purge('all')
    lib.close()
    for (const name of readdirSync(dir).filter((file) => file.startsWith(HISTORY_FILE))) expect(readFileSync(join(dir, name)).includes('ZEBRAWORD')).toBe(false)
  })

  it('versions of notes that are not in the collection any more go after a while', () => {
    const { lib, type, clock } = writing()
    type('s')
    lib.db.clearCollection()
    lib.collectGarbage(clock.at)
    expect(lib.noteVersions(ID)).toHaveLength(1)
    lib.collectGarbage(clock.at + 2 * ORPHAN_GRACE_MS)
    expect(lib.noteVersions(ID)).toEqual([])
    lib.close()
  })

  it('a file that cannot be read is put aside: the notes open and are saved', () => {
    const dir = tempDir()
    writeFileSync(join(dir, HISTORY_FILE), 'this is no database, and long enough to be looked at as one '.repeat(20))
    const { lib, type, kept } = writing(PLAN, dir)
    type('s')
    expect(kept()).toEqual([PLAN])
    expect(existsSync(join(dir, `${HISTORY_FILE}.unreadable`))).toBe(true)
    lib.close()
  })

  it('a file another program holds at the start is no unreadable one: the versions are there at the next start', () => {
    const first = writing()
    first.type('s')
    first.lib.close()
    const other = new DatabaseSync(join(first.dir, HISTORY_FILE))
    other.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE')
    writing(PLAN, first.dir).lib.close()
    other.close()
    const again = writing(PLAN, first.dir)
    expect(again.kept()).toEqual([PLAN])
    expect(existsSync(join(first.dir, `${HISTORY_FILE}.unreadable`))).toBe(false)
    again.lib.close()
  })

  it('when it cannot be written, the save goes on and the version is kept with the next one', () => {
    const { lib, type, kept } = writing()
    const history = lib.history as unknown as { db: { prepare: (sql: string) => unknown } }
    const real = history.db
    history.db = { prepare: () => { throw new Error('database is locked') } }
    type('s')
    expect(lib.db.getNote(ID)!.plainText).toBe('s')
    history.db = real
    type('so')
    expect(kept()).toEqual([PLAN])
    lib.close()
  })
})
