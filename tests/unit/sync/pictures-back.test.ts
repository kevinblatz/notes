/** Two computers: a chart whose record is gone here comes back, one that nobody has whole is not asked for for ever, and accounts with nearly one name keep their own money. */
import { readdirSync, rmSync, truncateSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IMAGE_NODE } from '@shared/content'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import { cleanupTempDirs, makePng } from '../helpers'
import type { Computer } from './computer'
import { MINUTE, two } from './loss-made'

vi.mock('node:fs', async (real) => (await import('./guard')).guardedFs(await real()))
vi.mock('node:fs/promises', async (real) => (await import('./guard')).guardedPromises(await real()))
afterEach(cleanupTempDirs)

const pictures = (c: Computer): string => join(c.cloudDir, 'Trading Notes Sync', 'pictures')
const withChart = (id: string) => ({ type: 'doc' as const, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'with a chart' }] }, { type: IMAGE_NODE, attrs: { attachmentId: id, width: 100, naturalWidth: 8, naturalHeight: 8 } }] })
function chartIn(c: Computer, note: string): string {
  const { id } = c.library.importImage({ bytes: makePng(8, 8, [9, 9, 9]), name: 'chart.png', width: 8, height: 8, preview: null })
  c.library.createNote({ id: note, title: null, content: withChart(id), tags: [], placement: { kind: 'row', index: 0 } })
  return id
}
const filesOf = (c: Computer, id: string): number => readdirSync(c.library.attachments.dir).filter((name) => name.startsWith(id)).length

describe('a chart whose record is gone here', () => {
  it('its note, deleted for good there while he wrote in it here (state/sync.ts openNoteLeft): the chart comes out of the folder again', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds }) => {
      const id = chartIn(pc, 'note-chart-here')
      await rounds(4)
      expect([filesOf(pc, id), filesOf(mac, id)]).toEqual([1, 1])
      mac.library.trashNote('note-chart-here')
      mac.library.purge(['note-chart-here'])
      await rounds(4)
      expect(pc.library.db.getNote('note-chart-here')).toBeNull()
      pc.library.createNote({ id: 'note-chart-here', title: null, content: withChart(id), tags: [], placement: { kind: 'row', index: 0 } })
      await rounds(4)
      clock.now += 60 * MINUTE
      await pc.close()
      await pc.open()
      await rounds(4)
      expect(readdirSync(pictures(pc)).length).toBeGreaterThan(0)
      expect({ pc: filesOf(pc, id), mac: filesOf(mac, id) }).toEqual({ pc: 1, mac: 1 })
    }))
})

describe('a chart damaged in the folder that nobody has whole', () => {
  it('the two do not write to each other for ever about it', () =>
    two(() => undefined, async ({ pc, mac, clock, rounds }) => {
      const id = chartIn(pc, 'note-chart-here')
      await rounds(4)
      for (const c of [pc, mac]) {
        await c.close()
        for (const name of readdirSync(c.library.attachments.dir).filter((one) => one.startsWith(id))) rmSync(join(c.library.attachments.dir, name))
      }
      for (const name of readdirSync(pictures(pc))) truncateSync(join(pictures(pc), name), 20)
      for (const c of [pc, mac]) await c.open()
      await rounds(8)
      const states = (): string => readdirSync(join(pc.cloudDir, 'Trading Notes Sync', 'computers'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.tnsync')).sort().join()
      const before = states()
      clock.now += 10 * MINUTE
      await rounds(8)
      expect(states()).toBe(before)
    }))
})

describe('two accounts with nearly one name', () => {
  const account = (id: string, name: string, kind: 'evaluation' | 'funded', more: object = {}) => ({ id, name, firm: 'Sim', kind, sizeCents: null, color: 'blue', archived: false, ...more })
  const trade = (now: number, entryMin: number, legs: Array<[string, number]>) =>
    sanitizeEntryData({ kind: 'trade', day: '2026-11-16', loggedAt: now, rawText: '', entryMin, legs: legs.map(([accountId, netCents], nth) => ({ id: `leg-${nth}`, accountId, unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents, netFrom: 'typed', feesCents: null })) } as never, now)
  const money = (c: Computer): Record<string, number> => {
    const { entries, config } = c.library.loadJournal()
    const out: Record<string, number> = {}
    for (const entry of entries) for (const leg of entry.data.legs) {
      const one = config.accounts.find((item) => item.id === leg.accountId)
      const name = one ? `${one.name}/${one.kind}` : `NO ACCOUNT ${leg.accountId}`
      out[name] = (out[name] ?? 0) + (leg.netCents ?? 0)
    }
    return out
  }

  it('an eval and a funded one of one name, made on both before the first link: the money of each stays its own', () =>
    two(({ pc, mac, clock }) => {
      for (const [c, end] of [[pc, 'pc'], [mac, 'mac']] as const) {
        const ids = [`acct-eval-${end}`, `acct-fund-${end}`] as const
        c.library.saveJournalConfig({ ...c.library.getJournalConfig(), accounts: [account(ids[0], '50K', 'evaluation'), account(ids[1], '50K', 'funded')] })
        c.library.createEntry({ id: `entry-${end}-x`, data: trade(clock.now, end === 'pc' ? 540 : 600, [[ids[0], 100], [ids[1], 7000]]) })
      }
    }, async ({ pc, mac }) => {
      for (const c of [pc, mac]) {
        expect(money(c)).toEqual({ '50K/evaluation': 200, '50K/funded': 14000 })
        expect(c.library.getJournalConfig().accounts).toHaveLength(2)
      }
    }))

  it('one renamed on the PC while the Mac makes a new one of its old name and logs on both', () =>
    two(({ pc }) => void pc.library.saveJournalConfig({ ...pc.library.getJournalConfig(), accounts: [account('acct-old-x', 'Eval 1', 'evaluation')] }), async ({ pc, mac, clock, rounds }) => {
      const config = pc.library.getJournalConfig()
      pc.library.createEntry({ id: 'entry-pc-x', data: trade(clock.now, 540, [['acct-old-x', 100]]) })
      pc.library.saveJournalConfig({ ...config, accounts: [{ ...config.accounts[0]!, name: 'Blown' }] })
      const there = mac.library.getJournalConfig()
      mac.library.saveJournalConfig({ ...there, accounts: [...there.accounts, account('acct-new-x', 'Eval 1', 'evaluation')] as never })
      mac.library.createEntry({ id: 'entry-mac-x', data: trade(clock.now, 600, [['acct-old-x', 20], ['acct-new-x', 7000]]) })
      await rounds()
      for (const c of [pc, mac]) expect(money(c)).toEqual({ 'Blown/evaluation': 120, 'Eval 1/evaluation': 7000 })
    }))
})
