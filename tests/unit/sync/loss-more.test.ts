/** What was once lost, doubled or stuck when two computers met, and is not any more (more in loss-engine.test.ts). */
import { copyFileSync, existsSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { mergeEntry } from '@shared/sync/mergeEntry'
import { mergeNote } from '@shared/sync/mergeNote'
import type { NoteValue } from '@shared/sync/values'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { cleanupTempDirs, makePng, tempDir } from '../helpers'
import type { Computer } from './computer'
import { doc, MINUTE, two } from './loss-made'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
afterEach(cleanupTempDirs)

const pictures = (c: Computer): string => join(c.cloudDir, 'Trading Notes Sync', 'pictures')
const withPicture = (c: Computer, id: string): string => {
  const picture = c.library.importImage({ bytes: makePng(6, 4, [9, 9, 9]), name: 'chart.png', width: 6, height: 4, preview: null }).id
  const note = c.library.db.getNote(id)!
  c.library.saveNote({ id, expectedRevision: note.revision, content: { type: 'doc', content: [{ type: IMAGE_NODE, attrs: { attachmentId: picture, width: 100, naturalWidth: 6, naturalHeight: 4 } }] } })
  return picture
}

describe('the notes file of the PC is damaged, and its copy of this morning takes its place', () => {
  it('what he wrote on a trade since, and the Mac still has, is not overwritten there', () => {
    const now = Date.UTC(2026, 10, 16, 15)
    return two(({ pc }) => void pc.library.createEntry({ id: 'entry-1-here', data: sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: now, rawText: 'long' } as never, now) }), async ({ pc, mac, rounds }) => {
      const copy = join(tempDir(), 'notes.db')
      await pc.library.db.copyTo(copy)
      const entry = pc.library.db.getEntry('entry-1-here')!
      pc.library.saveEntry({ id: entry.id, expectedRevision: entry.revision, data: { ...entry.data, rawText: 'long, and the whole story of it' } })
      await rounds()
      expect(mac.library.db.getEntry(entry.id)!.data.rawText).toBe('long, and the whole story of it')
      await pc.close()
      for (const name of readdirSync(pc.dir)) if (name.startsWith('notes.db')) rmSync(join(pc.dir, name))
      copyFileSync(copy, join(pc.dir, 'notes.db'))
      await pc.open()
      await rounds()
      expect(mac.library.db.listAllEntries().map((one) => one.data.rawText).join(' | ')).toContain('the whole story of it')
    })
  })
})

describe('whole backups', () => {
  it('are made once for one heap of notes thrown away, however long he is busy on the Mac', () =>
    two(({ write, pc }) => {
      for (let n = 0; n < 25; n++) write(pc, `many-${n}-here`, `one of many ${n}`)
    }, async ({ pc, mac, clock, write }) => {
      for (let n = 0; n < 25; n++) pc.library.trashNote(`many-${n}-here`)
      // A recording, or the backup panel left open: the window says "not now".
      mac.busy = 1000
      for (let n = 0; n < 8; n++) {
        write(pc, 'note-1-here', `line ${n} of the evening`)
        for (const c of [pc, mac]) {
          clock.now += MINUTE
          await c.tick('now')
        }
      }
      const kept = (): string[] => (existsSync(mac.library.backupDir) ? readdirSync(mac.library.backupDir).filter((name) => name.startsWith('before-sync-')) : [])
      expect(kept()).toEqual([])
      mac.busy = 0
      for (let n = 0; n < 4; n++) {
        write(pc, 'note-1-here', `line ${n} of the night`)
        await pc.tick('now')
        clock.now += MINUTE
        await mac.tick('now')
      }
      expect(mac.library.db.countLive()).toBe(6)
      expect(kept()).toHaveLength(1)
    }))
})

describe('the clock', () => {
  it('was an hour fast and is put right: what he writes still goes over within minutes', () =>
    two(() => undefined, async ({ pc, mac, clock, write }) => {
      pc.skew = 60 * MINUTE
      write(pc, 'note-1-here', 'line 1', 'one')
      await pc.tick('quiet')
      pc.skew = 0
      write(pc, 'note-1-here', 'line 1', 'one', 'two')
      for (let n = 0; n < 60; n++) {
        clock.now += 10_000
        await pc.tick('quiet')
        await mac.tick('quiet')
      }
      expect(mac.library.db.getNote('note-1-here')!.plainText).toBe('line 1\none\ntwo')
    }))
})

describe('a picture in the cloud folder', () => {
  it('that arrived damaged there is written again by the computer that has it whole', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds, write }) => {
      const id = withPicture(pc, 'note-1-here')
      await pc.tick('now')
      for (const name of readdirSync(pictures(pc))) truncateSync(join(pictures(pc), name), 20)
      await rounds(5)
      write(pc, 'note-2-here', 'something else since')
      await rounds(5)
      clock.now += 60 * MINUTE
      await rounds(3)
      expect(readdirSync(mac.library.attachments.dir).filter((name) => name.startsWith(id))).toHaveLength(1)
    }))

  it('that never answers does not keep every note away for ever', { timeout: 20_000 }, () =>
    two(() => undefined, async ({ pc, mac, clock, write }) => {
      withPicture(pc, 'note-1-here')
      write(pc, 'note-2-here', 'line 2', 'words with no picture')
      await pc.tick('now')
      const name = readdirSync(pictures(pc))[0]!
      // OneDrive answers for this one file only after the time limit, with an error; everything else is fine.
      const { CloudFolder, TooSlow } = await import('../../../src/main/sync/folder')
      const read = CloudFolder.prototype.read
      CloudFolder.prototype.read = async function (...parts: string[]) {
        if (parts[1] === name) throw new TooSlow('The folder did not answer in time.')
        return read.apply(this, parts)
      }
      try {
        for (let n = 0; n < 30; n++) {
          clock.now += MINUTE
          await mac.tick('now')
        }
        expect(mac.library.db.getNote('note-2-here')!.plainText).toBe('line 2\nwords with no picture')
      } finally {
        CloudFolder.prototype.read = read
      }
    }))
})

describe('merging', () => {
  const value = (tags: string[], ...lines: string[]): NoteValue => ({ kind: 'note', title: null, content: doc(...lines) as never, tags, createdAt: 1, deletedAt: null, trashOrigin: null, extra: {}, pictures: {} })
  it('tags put on by both stay, also when they are more than twelve', () => {
    const tags = (from: string): string[] => Array.from({ length: 8 }, (_, n) => `${from}${n}`)
    const { value: out } = mergeNote({ base: value([], 'x'), here: value(tags('pc'), 'x'), hereAt: 1, theirs: value(tags('mac'), 'x'), theirsAt: 2 })
    expect(out.tags).toHaveLength(16)
  })
  it('a number he put right on one, with Enter after it, stays when the line went on after the old one on the other (SYNC_SEED=70052)', () => {
    const line = (text: string) => ({ type: 'paragraph', attrs: { writtenAt: 1_794_837_614_340 }, content: [{ type: 'text', text }] })
    const note = (...content: object[]): NoteValue => ({ ...value([]), content: { type: 'doc', content } as never })
    const { value: out } = mergeNote({ base: note(line('risk 15')), here: note(line('risk 1'), { type: 'paragraph' }), hereAt: 1, theirs: note(line('risk 15 on MES')), theirsAt: 2 })
    const said = (out.content.content ?? []).map((block) => block.content?.[0]?.text)
    expect(said).toContain('risk 1')
    expect(said).toContain('risk 15 on MES')
  })
  it('the words of a trade written anew on both: "1 contract" is not in "11 contracts"', () => {
    const now = Date.UTC(2026, 10, 16, 15)
    const side = (rawText: string) => ({ data: sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: now, rawText } as never, now), createdAt: 1, deletedAt: null, pictures: {} })
    const { value: out, spare } = mergeEntry({ base: side('size open'), here: side('1 contract'), hereAt: 1, theirs: side('11 contracts'), theirsAt: 2 })
    expect(`${out.data.rawText} | ${spare?.data.rawText ?? 'nothing in Trash'}`).toMatch(/(^|\| )1 contract( \||$)/m)
  })
  it('of two long notes does not hold the app for seconds', { timeout: 60_000 }, () => {
    const lines = (from: string): string[] => Array.from({ length: 8000 }, (_, n) => `${from} line ${n} swept the low and went`)
    const from = performance.now()
    mergeNote({ base: null, here: value([], ...lines('pc')), hereAt: 1, theirs: value([], ...lines('mac')), theirsAt: 2 })
    expect(performance.now() - from).toBeLessThan(2000)
  })
})

describe('turned out well', () => {
  it('quitting while the folder hangs takes no longer than it may', { timeout: 20_000 }, () =>
    two(() => undefined, async ({ pc, write }) => {
      write(pc, 'note-1-here', 'line 1', 'last words')
      pc.cloud.fault = 'hung'
      const from = Date.now()
      await pc.sync!.close(1500)
      expect(Date.now() - from).toBeLessThan(2000)
      pc.cloud.fault = null
      for (const go of pc.cloud.release.splice(0)) go()
      await new Promise((resolve) => setTimeout(resolve, 50))
    }))
  it('a half-written file of a round cut short is cleaned up some day', () =>
    two(() => undefined, async ({ pc, mac, rounds, write }) => {
      const all = readdirSync(join(pc.cloudDir, 'Trading Notes Sync', 'computers')).map((id) => join(pc.cloudDir, 'Trading Notes Sync', 'computers', id))
      for (const own of all) writeFileSync(join(own, 'state-0000000002.tnsync.0a1b2c3d.tmp'), 'half')
      write(pc, 'note-1-here', 'line 1', 'more')
      await rounds()
      for (const c of [pc, mac]) {
        await c.close()
        await c.open()
      }
      await rounds()
      for (const own of all) expect(readdirSync(own).filter((name) => name.endsWith('.tmp'))).toEqual([])
    }))
})
