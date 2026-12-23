/** What can happen to the notes file of a computer that has a cloud folder. */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { openSync } from '../../../src/main/sync/engine'
import { cleanupTempDirs, makePng, tempDir } from '../helpers'
import { madeDay } from '../made-candles'
import { Computer } from './computer'

afterEach(cleanupTempDirs)

const MINUTE = 60_000
const doc = (text: string): { type: 'doc'; content: Array<{ type: string; content: Array<{ type: string; text: string }> }> } => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

async function two(how: (pc: Computer, mac: Computer, rounds: (count?: number) => Promise<void>) => Promise<void>): Promise<void> {
  const clock = { now: Date.UTC(2026, 10, 16, 15) }
  const cloudDir = join(tempDir(), 'OneDrive')
  mkdirSync(cloudDir)
  const pc = new Computer('PC', 'win32', tempDir(), cloudDir, clock, openSync)
  const mac = new Computer('Mac', 'darwin', tempDir(), cloudDir, clock, openSync)
  const rounds = async (count = 6): Promise<void> => {
    for (let n = 0; n < count; n++)
      for (const c of [pc, mac]) {
        clock.now += MINUTE
        await c.tick('now')
      }
  }
  await pc.open()
  await mac.open()
  for (let n = 0; n < 6; n++) pc.library.createNote({ id: `note-${n}-here`, title: null, content: doc(`line ${n}`), tags: [], placement: { kind: 'row', index: 99 } })
  pc.library.db.putEntry({ id: 'entry-1-here', data: sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: clock.now, rawText: 'long from the low' } as never, clock.now), createdAt: clock.now, updatedAt: clock.now, deletedAt: null, revision: 1 } as never)
  await pc.link()
  await mac.link()
  await rounds()
  try {
    await how(pc, mac, rounds)
    expect(pc.thrown.concat(mac.thrown)).toEqual([])
  } finally {
    for (const c of [pc, mac]) {
      if (c.sync) await c.close()
      c.gone()
    }
  }
}

describe('the notes file of one computer', () => {
  it('is gone and the record beside it is not: everything comes back, and nothing goes on the other', () =>
    two(async (pc, mac, rounds) => {
      await pc.close()
      for (const name of readdirSync(pc.dir)) if (/^(notes|history)\.db/.test(name)) rmSync(join(pc.dir, name))
      await pc.open()
      expect(pc.library.listLive()).toHaveLength(0)
      await rounds()
      for (const c of [pc, mac]) {
        expect(c.library.listLive().map((note) => note.id).sort()).toEqual(Array.from({ length: 6 }, (_, n) => `note-${n}-here`))
        expect(c.library.listTrash()).toEqual([])
        expect(c.library.loadJournal().entries).toHaveLength(1)
      }
    }))

  it('and the other say the same of a lesson in another order: nobody writes for that', () =>
    two(async (pc, mac, rounds) => {
      pc.library.savePageStore({ 'tn.q.study.v2': '{"done":[],"notes":{"a":"one","b":"two"}}' })
      await rounds()
      mac.library.savePageStore({ 'tn.q.study.v2': '{"notes":{"b":"two","a":"one"},"done":[]}' })
      const states = (): string[] => readdirSync(pc.cloudDir, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tnsync')).sort()
      const before = states()
      expect(before.length).toBeGreaterThan(0)
      await rounds()
      expect(states()).toEqual(before)
    }))

  it('has a picture whose file is gone from this disk: it comes out of the cloud folder again', () =>
    two(async (pc, mac, rounds) => {
      const { id } = pc.library.importImage({ bytes: makePng(6, 4, [9, 9, 9]), name: 'chart.png', width: 6, height: 4, preview: null })
      const note = pc.library.db.getNote('note-1-here')!
      pc.library.saveNote({ id: note.id, expectedRevision: note.revision, content: { type: 'doc', content: [{ type: IMAGE_NODE, attrs: { attachmentId: id, width: 100, naturalWidth: 6, naturalHeight: 4 } }] } })
      await rounds()
      const file = (c: Computer): string => c.library.attachments.originalPath(c.library.db.getAttachment(id)!)
      expect(existsSync(file(mac))).toBe(true)
      const here = file(pc)
      await pc.close()
      rmSync(here)
      await pc.open()
      await rounds()
      expect(readFileSync(here)).toEqual(readFileSync(file(mac)))
    }))

  it('is empty on a new computer, that has kept more minutes of a day by itself: the fuller day is on both', () =>
    two(async (pc, mac, rounds) => {
      const day = '2026-11-12'
      const all = madeDay(day)
      await mac.close()
      for (const name of readdirSync(mac.dir)) if (/^(notes|history|sync)\.db/.test(name)) rmSync(join(mac.dir, name))
      await mac.open()
      mac.library.db.candles.keep(day, 'MES=F', all, 1)
      pc.library.db.candles.keep(day, 'MES=F', all.slice(0, -50), 1)
      await pc.tick('now')
      await mac.link()
      await rounds()
      for (const c of [pc, mac]) expect(c.library.db.candles.packed(day, 'MES=F')!.minutes).toBe(all.length)
    }))

  it('and the record beside it is gone or damaged: they find each other again, and nothing doubles', () =>
    two(async (pc, mac, rounds) => {
      await mac.close()
      for (const name of readdirSync(mac.dir)) if (name.startsWith('sync.db')) rmSync(join(mac.dir, name))
      await mac.open()
      await mac.link()
      mac.library.saveNote({ id: 'note-2-here', expectedRevision: mac.library.db.getNote('note-2-here')!.revision, content: doc('line 2 and more') })
      await rounds()
      for (const c of [pc, mac]) {
        expect(c.library.listLive()).toHaveLength(6)
        expect(c.library.db.getNote('note-2-here')!.plainText).toBe('line 2 and more')
        expect(c.library.loadJournal().entries).toHaveLength(1)
      }
    }))

  it('is locked by another program for a moment: that round is lost, and the next one is not', () =>
    two(async (pc, mac, rounds) => {
      pc.library.saveNote({ id: 'note-3-here', expectedRevision: pc.library.db.getNote('note-3-here')!.revision, content: doc('line 3 once more') })
      const other = new DatabaseSync(join(mac.dir, 'notes.db'))
      other.exec('PRAGMA busy_timeout = 0; BEGIN IMMEDIATE')
      await pc.tick('now')
      await mac.tick('now')
      other.exec('ROLLBACK')
      other.close()
      mac.thrown.splice(0)
      await rounds()
      for (const c of [pc, mac]) expect(c.library.db.getNote('note-3-here')!.plainText).toBe('line 3 once more')
    }), 30_000)

  it('has something new in it and the program is killed before it wrote that down: thrown away on the other since, it goes here too', () =>
    two(async (pc, mac, rounds) => {
      pc.library.createNote({ id: 'note-new-there', title: null, content: doc('a new line'), tags: [], placement: { kind: 'row', index: 0 } })
      await pc.tick('now')
      const { db } = mac.library
      const real = db.transaction.bind(db)
      let photo = ''
      let depth = 0
      db.transaction = ((fn: () => unknown) => {
        depth++
        try {
          return real(fn)
        } finally {
          // The moment after it is in his notes: what is on the disk now is all there is at the next start.
          if (--depth === 0 && photo === '' && db.getNote('note-new-there')) mac.photograph((photo = tempDir()))
        }
      }) as typeof db.transaction
      await mac.tick('now')
      expect(photo).not.toBe('')
      await mac.die(photo)
      pc.library.trashNote('note-new-there')
      await pc.tick('now')
      await mac.open()
      expect(mac.library.db.getNote('note-new-there')?.deletedAt).toBeNull()
      await rounds()
      for (const c of [pc, mac]) expect(c.library.listTrash().map((item) => item.id)).toEqual(['note-new-there'])
    }))
})
