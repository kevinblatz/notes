/** What was once lost, doubled or changed under his hands when two computers met, and is not any more. */
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { EntryData } from '@shared/trades/types'
import { BackupReader, exportBackup, importBackup } from '../../../src/main/store/backup'
import { cleanupTempDirs, makePng, tempDir } from '../helpers'
import { doc, MINUTE, two } from './loss-made'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
afterEach(cleanupTempDirs)

const account = (id: string, name: string) => ({ id, name, firm: 'Sim', kind: 'sim' as const, sizeCents: null, color: 'blue', archived: false })
const trade = (more: Partial<EntryData>, now: number): EntryData => sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: now, rawText: '', ...more } as never, now)
const leg = (accountId: string, netCents: number) => ({ id: 'leg-1', accountId, unnamed: null, contracts: 1, instrument: null, status: 'taken' as const, netCents, netFrom: 'file' as const, feesCents: null })

describe('what the window says has to wait', () => {
  // The window (state/sync.ts `inHand`), types.ts and syncHost.ts give ItemKeys: 'note/<id>', 'entry/<id>', 'config/all'.
  it('a note named as the window names it does not change', () =>
    two(() => undefined, async ({ pc, mac, rounds, write }) => {
      mac.leave = new Set(['note/note-1-here'])
      write(pc, 'note-1-here', 'line 1', 'from the PC')
      await rounds()
      expect(mac.library.db.getNote('note-1-here')!.plainText).toBe('line 1')
    }))
  it('nor a trade', () =>
    two(({ pc, clock }) => void pc.library.createEntry({ id: 'entry-1-here', data: trade({ rawText: 'long' }, clock.now) }), async ({ pc, mac, rounds }) => {
      mac.leave = new Set(['entry/entry-1-here'])
      const entry = pc.library.db.getEntry('entry-1-here')!
      pc.library.saveEntry({ id: entry.id, expectedRevision: entry.revision, data: { ...entry.data, rawText: 'long from the low' } })
      await rounds()
      expect(mac.library.db.getEntry('entry-1-here')!.data.rawText).toBe('long')
    }))
  it('nor the setup', () =>
    two(() => undefined, async ({ pc, mac, rounds }) => {
      mac.leave = new Set(['config/all'])
      const config = pc.library.getJournalConfig()
      pc.library.saveJournalConfig({ ...config, accounts: [account('acct-one-x', 'Sim one')] })
      await rounds()
      expect(mac.library.getJournalConfig().accounts).toEqual([])
    }))
})

describe('accounts', () => {
  it('one taken out on the PC while the Mac logs a trade on it is still there for that trade', () =>
    two(({ pc }) => void pc.library.saveJournalConfig({ ...pc.library.getJournalConfig(), accounts: [account('acct-one-x', 'Sim one'), account('acct-two-x', 'Sim two')] }), async ({ pc, mac, rounds, clock }) => {
      expect(mac.library.getJournalConfig().accounts).toHaveLength(2)
      mac.library.createEntry({ id: 'entry-mac-x', data: trade({ rawText: 'on two', legs: [leg('acct-two-x', 5000)] }, clock.now) })
      const config = pc.library.getJournalConfig()
      pc.library.saveJournalConfig({ ...config, accounts: config.accounts.filter((one) => one.id !== 'acct-two-x') })
      await rounds()
      for (const c of [pc, mac]) {
        const known = c.library.getJournalConfig().accounts.map((one) => one.id)
        for (const entry of c.library.loadJournal().entries) for (const one of entry.data.legs) expect(known, `${c.name}: the account of ${entry.id}`).toContain(one.accountId)
      }
    }))
  it('one account of a file that was brought in on both is one account', () => {
    const file = (id: string, now: number, nth: number) => {
      const tIn = Date.UTC(2026, 10, 16, 14, nth)
      return trade({ entryMin: 540 + nth, legs: [leg(id, 5000)], imported: { source: 'tradesyncer', at: now, contract: 'MESZ6', tIn, tOut: tIn + 30_000, trades: [{ account: 'SIM-000000-01', key: `SIM-000000-01|MES|long|${tIn}` }] } } as never, now)
    }
    return two(({ pc, mac, clock }) => {
      for (const [c, id, names] of [[pc, 'acct-of-pc', ['b', 'a']], [mac, 'acct-of-mac', ['a', 'b']]] as const) {
        c.library.saveJournalConfig({ ...c.library.getJournalConfig(), accounts: [{ ...account(id, 'SIM-000000-01'), platformIds: ['SIM-000000-01'] }] })
        for (const nth of [0, 1]) c.library.createEntry({ id: `${names[nth]}-import-${nth}-${c.name}`, data: file(id, clock.now, nth) })
      }
    }, async ({ mac }) => {
      const { entries, config } = mac.library.loadJournal()
      expect(entries).toHaveLength(2)
      expect({ accounts: config.accounts.map((one) => one.name), used: new Set(entries.flatMap((entry) => entry.data.legs.map((one) => one.accountId))).size }).toEqual({ accounts: ['SIM-000000-01'], used: 1 })
    })
  })
})

describe('an older backup put back', () => {
  it('a log begun anew after one of that name was deleted for good goes to Trash on the other, not for good', () =>
    two(() => undefined, async ({ pc, mac, rounds, clock }) => {
      const path = join(tempDir(), 'morning.tnbackup')
      await exportBackup(pc.library, path, '1.1.0')
      const first = pc.library.ensureSessionLog(clock.now).note
      pc.library.trashNote(first.id)
      pc.library.purge([first.id])
      const log = pc.library.ensureSessionLog(clock.now).note
      expect(log.id).toBe(first.id)
      pc.library.saveNote({ id: log.id, expectedRevision: log.revision, content: doc('a whole day of writing') })
      await rounds()
      expect(mac.library.db.getNote(log.id)!.plainText).toBe('a whole day of writing')
      const reader = await BackupReader.open(path)
      await importBackup(pc.library, reader, 'replace', { appVersion: '1.1.0' })
      reader.close()
      await rounds()
      expect(mac.library.listTrash().map((item) => item.id)).toEqual([log.id])
    }))
})

describe('pictures', () => {
  const pictured = (id: string) => ({ type: 'doc' as const, content: [{ type: IMAGE_NODE, attrs: { attachmentId: id, width: 100, naturalWidth: 6, naturalHeight: 4 } }] })
  it('one whose small preview is gone from the disk still gets to the other', () => {
    let id = ''
    return two(({ pc }) => {
      id = pc.library.importImage({ bytes: makePng(6, 4, [9, 9, 9]), name: 'chart.png', width: 6, height: 4, preview: { bytes: makePng(3, 2, [9, 9, 9]), width: 3, height: 2 } }).id
    }, async ({ pc, mac, rounds, clock }) => {
      const note = pc.library.db.getNote('note-1-here')!
      pc.library.saveNote({ id: note.id, expectedRevision: note.revision, content: pictured(id) })
      // The note is looked at while the cloud folder is away; the preview goes before it is back.
      pc.cloud.fault = 'gone'
      await pc.tick('now')
      const row = pc.library.db.getAttachment(id)!
      rmSync(join(pc.library.attachments.dir, row.previewName!))
      pc.cloud.fault = null
      await rounds(10)
      clock.now += 10 * MINUTE
      await rounds(4)
      expect(existsSync(pc.library.attachments.originalPath(row))).toBe(true)
      expect(existsSync(join(mac.library.attachments.dir, mac.library.db.getAttachment(id)!.fileName))).toBe(true)
    })
  })
})

describe('the record beside the notes', () => {
  it('damaged by a power cut: the syncing goes on, or he is told', () =>
    two(() => undefined, async ({ pc, mac, rounds, write }) => {
      await mac.close()
      for (const name of readdirSync(mac.dir)) if (name.startsWith('sync.db')) rmSync(join(mac.dir, name))
      writeFileSync(join(mac.dir, 'sync.db'), Buffer.alloc(40_960, 7))
      await mac.open()
      write(pc, 'note-1-here', 'line 1', 'written since')
      await rounds()
      const { on, trouble } = mac.sync!.state()
      expect(on || trouble !== null, JSON.stringify({ on, trouble, says: mac.library.db.getNote('note-1-here')!.plainText })).toBe(true)
    }))
})
