/** Two computers that meet: what he had, threw away and wrote before and between. */
import { copyFileSync, existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeConfig } from '@shared/sync/mergeLists'
import { holds } from '@shared/sync/holds'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import { BackupReader, exportBackup, importBackup } from '../../../src/main/store/backup'
import { PUT_BACK_FILE } from '../../../src/main/store/recover'
import { cleanupTempDirs, tempDir } from '../helpers'
import type { Computer } from './computer'
import { doc, two } from './loss-made'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
afterEach(cleanupTempDirs)

const now = Date.UTC(2026, 10, 16, 15)
const trade = (more: Partial<EntryData>): EntryData => sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: now, rawText: '', ...more } as never, now)
const words = (c: Computer, id: string, rawText: string): void => {
  const entry = c.library.db.getEntry(id)!
  c.library.saveEntry({ id, expectedRevision: entry.revision, data: { ...entry.data, rawText } })
}
const saysOn = (c: Computer, id: string): string | undefined => c.library.db.getEntry(id)?.data.rawText

describe('his Mac was set up from a backup of the PC, and they meet later', () => {
  const backedUp = (since: (pc: Computer, mac: Computer) => void, then: (pc: Computer, mac: Computer) => void) =>
    two(async ({ pc, mac, clock }) => {
      pc.library.createEntry({ id: 'entry-1-here', data: trade({ rawText: 'long' }) })
      const path = join(tempDir(), 'notes.tnbackup')
      await exportBackup(pc.library, path, '1.1.0')
      const reader = await BackupReader.open(path)
      await importBackup(mac.library, reader, 'replace', { appVersion: '1.1.0' })
      reader.close()
      clock.now += 60_000
      since(pc, mac)
    }, async ({ pc, mac }) => then(pc, mac))

  it('what he threw away on the PC since, and nobody touched on the Mac, is in Trash on both', () =>
    backedUp((pc) => {
      pc.library.trashNote('note-3-here')
      pc.library.trashEntry('entry-1-here')
    }, (pc, mac) => {
      for (const c of [pc, mac]) expect(c.library.listTrash().map((item) => item.id).sort(), c.name).toEqual(['entry-1-here', 'note-3-here'])
    }))

  it('unless he went on with it on the Mac: then it lives', () =>
    backedUp((pc, mac) => {
      pc.library.trashNote('note-3-here')
      const note = mac.library.db.getNote('note-3-here')!
      mac.library.saveNote({ id: note.id, expectedRevision: note.revision, content: doc('line 3', 'and what the Mac wrote') })
    }, (pc, mac) => {
      for (const c of [pc, mac]) expect(c.library.db.getNote('note-3-here'), c.name).toMatchObject({ deletedAt: null, plainText: 'line 3\nand what the Mac wrote' })
    }))
})

describe('one trade written on from both', () => {
  it('has the words of both, and Trash is empty', () =>
    two(({ pc }) => void pc.library.createEntry({ id: 'entry-1-here', data: trade({ rawText: 'swept the low.' }) }), async ({ pc, mac, rounds }) => {
      words(pc, 'entry-1-here', 'swept the low. PC: moved my stop.')
      words(mac, 'entry-1-here', 'swept the low. MAC: felt rushed.')
      await rounds()
      for (const c of [pc, mac]) {
        expect(saysOn(c, 'entry-1-here')).toContain('PC: moved my stop.')
        expect(saysOn(c, 'entry-1-here')).toContain('MAC: felt rushed.')
        expect(c.library.listTrash()).toEqual([])
      }
      expect(saysOn(pc, 'entry-1-here')).toBe(saysOn(mac, 'entry-1-here'))
    }))
})

describe('a damaged notes file, and an older copy in its place', () => {
  it('nothing he wrote since goes back, here or there', () =>
    two(({ pc }) => void pc.library.createEntry({ id: 'entry-1-here', data: trade({ rawText: 'long' }) }), async ({ pc, mac, rounds, write }) => {
      const copy = join(tempDir(), 'notes.db')
      await pc.library.db.copyTo(copy)
      words(pc, 'entry-1-here', 'long, and the whole story')
      write(pc, 'note-1-here', 'line 1', 'an afternoon of writing')
      write(pc, 'note-new-here', 'a new one')
      pc.library.trashNote('note-2-here')
      pc.library.trashNote('note-3-here')
      pc.library.purge(['note-3-here'])
      await rounds()
      await pc.close()
      for (const name of readdirSync(pc.dir)) if (name.startsWith('notes.db')) rmSync(join(pc.dir, name))
      copyFileSync(copy, join(pc.dir, 'notes.db'))
      writeFileSync(join(pc.dir, PUT_BACK_FILE), '')
      await pc.open()
      await rounds()
      for (const c of [pc, mac]) {
        expect(saysOn(c, 'entry-1-here'), c.name).toBe('long, and the whole story')
        expect(c.library.db.getNote('note-1-here')!.plainText).toBe('line 1\nan afternoon of writing')
        expect(c.library.db.getNote('note-new-here')!.plainText).toBe('a new one')
        expect(c.library.db.getNote('note-2-here')!.deletedAt).not.toBeNull()
        expect(c.library.db.getNote('note-3-here')?.deletedAt).not.toBeNull()
      }
      expect(existsSync(join(pc.dir, PUT_BACK_FILE))).toBe(false)
    }))
})

describe('a record of the syncing that cannot be read', () => {
  it('is begun anew: nothing stands twice, and what he writes goes over', () =>
    two(() => undefined, async ({ pc, mac, rounds, write }) => {
      write(pc, 'note-1-here', 'line 1', 'then this')
      await rounds()
      await mac.close()
      for (const name of readdirSync(mac.dir)) if (name.startsWith('sync.db')) rmSync(join(mac.dir, name))
      writeFileSync(join(mac.dir, 'sync.db'), Buffer.alloc(40_960, 7))
      write(pc, 'note-1-here', 'line one', 'then that')
      await mac.open()
      await rounds()
      for (const c of [pc, mac]) expect(c.library.db.getNote('note-1-here')!.plainText).toBe('line one\nthen that')
      expect(pc.sync!.state().peers.map((peer) => peer.name)).toEqual(['Mac'])
      expect(mac.sync!.state().peers.map((peer) => peer.name)).toEqual(['PC'])
    }))
})

describe('merging', () => {
  it('knows words from pieces of words and numbers', () => {
    expect([holds('11 contracts', '1 contract'), holds('risk 1.5', 'risk 1'), holds('risk 1, then out', 'risk 1'), holds('sold 1 contract.', '1 contract'), holds('2.5 points', '5 points')]).toEqual([false, false, true, true, false])
  })

  it('an account each computer made for one file is one, whichever computer puts the two together', () => {
    const config = (id: string) => {
      const start = defaultJournalConfig('America/New_York', 0)
      return { ...start, accounts: [{ id, name: 'SIM-000000-01', firm: '', kind: 'sim' as const, sizeCents: null, color: 'blue' as const, archived: false, platformIds: ['SIM-000000-01'] }], groups: [{ id: `group-${id}`, name: 'Mine', members: [{ accountId: id, contracts: 1 }] }] }
    }
    const [pc, mac] = [config('acct-b'), config('acct-a')]
    const one = mergeConfig({ base: null, here: pc, hereAt: 1, theirs: mac, theirsAt: 2 }).value
    expect(one).toEqual(mergeConfig({ base: null, here: mac, hereAt: 2, theirs: pc, theirsAt: 1 }).value)
    expect(one.accounts.map((account) => account.id)).toEqual(['acct-a'])
    expect(one.groups.flatMap((group) => group.members.map((member) => member.accountId))).toEqual(['acct-a', 'acct-a'])
  })
})
