/**
 * One trade of a file is on one live entry, whatever path writes it (shared import/once.ts, asked
 * by every write in src/main/store/db.ts): an import, Trash, a backup put together with the
 * journal, and a journal an older version left with a trade in it twice.
 */
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { hasHisOwn, orderKeys } from '@shared/trades/import'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, EntryData, Leg } from '@shared/trades/types'
import { BackupReader, exportBackup, importBackup } from '../../../src/main/store/backup'
import { Library } from '../../../src/main/store/library'
import { cleanupTempDirs, tempDir } from '../helpers'
import { within } from '../pace'

afterEach(cleanupTempDirs)

const NOW = Date.UTC(2026, 10, 18, 22, 0)
const APP = { appVersion: '0.0.0-test' }
const IN = Date.UTC(2026, 10, 18, 14, 35)
const NAMES = ['APEX-000000-01', 'APEX-000000-02', 'APEX-000000-03'] as const
const keyOf = (account: string, at = IN): string => `${account}|MES|long|${new Date(at).toISOString().slice(0, 19)}Z`
const leg = (n: number): Leg => ({ id: `leg-${n}`, accountId: `acct-0000000${n}`, unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: 5000 * n, netFrom: 'file', feesCents: null })

/** The trade as a file of the first `accounts` accounts makes it: +$50 on the first, $100 on the second, $150 on the third. */
function trade(accounts = 1, over: Partial<EntryData> = {}, at = IN): EntryData {
  const legs = NAMES.slice(0, accounts).map((_, n) => leg(n + 1))
  return sanitizeEntryData({
    kind: 'trade', day: '2026-11-18', loggedAt: NOW, instrument: 'MES', direction: 'long', entryPrice: 690000, exitPrice: 691000, entryMin: 515, exitMin: 520, contracts: 1, legs,
    imported: { source: 'tradesyncer', tIn: at, tOut: at + 300_000, at: NOW, trades: NAMES.slice(0, accounts).map((account) => ({ account, key: keyOf(account, at) })) },
    ...over
  } as Partial<EntryData>, NOW)
}

let tick = NOW
const open = (dir = tempDir()): Library => new Library(dir, { now: () => (tick += 1000) })
const id = (n: number): string => `entry-0000000${n}`
const live = (lib: Library): Entry[] => lib.loadJournal().entries
const net = (lib: Library): number => live(lib).reduce((sum, entry) => sum + entry.data.legs.reduce((all, item) => all + (item.netCents ?? 0), 0), 0)
const trash = (lib: Library): string[] => lib.db.listTrashedEntries().map((entry) => entry.id).sort()

describe('a second entry of one trade is never written', () => {
  it('not made new, not by a change; another trade, and writing on this one, go on as ever', () => {
    const lib = open()
    const first = lib.createEntry({ id: id(1), data: trade(2) }).entry
    expect(() => lib.createEntry({ id: id(2), data: trade(1) })).toThrow('in the journal already')
    expect(live(lib)).toHaveLength(1)
    const other = lib.createEntry({ id: id(3), data: trade(1, {}, IN + 3_600_000) }).entry
    expect(() => lib.saveEntry({ id: id(3), expectedRevision: other.revision, data: trade(2) })).toThrow('in the journal already')
    expect(lib.saveEntry({ id: id(1), expectedRevision: first.revision, data: { ...first.data, rawText: 'mine' } }).status).toBe('ok')
    // The other account of the first trade joins it: its own keys and one more.
    expect(lib.saveEntry({ id: id(1), expectedRevision: first.revision + 1, data: trade(3, { rawText: 'mine' }) }).status).toBe('ok')
    expect(net(lib)).toBe(5000 + 10000 + 15000 + 5000)
    lib.close()
  })

  it('nor after a step that was taken back halfway', () => {
    const lib = open()
    lib.createEntry({ id: id(1), data: trade(1) })
    lib.close()
    const again = open(lib.dataDir)
    // The first look at where the trades are comes while the journal is empty, and that is then undone.
    expect(() =>
      again.db.transaction(() => {
        again.trashEntry(id(1))
        again.db.purgeEntries([id(1)])
        again.createEntry({ id: id(2), data: trade(1) })
        throw new Error('the disk is full')
      })
    ).toThrow('the disk is full')
    expect(live(again).map((entry) => entry.id)).toEqual([id(1)])
    expect(() => again.createEntry({ id: id(3), data: trade(1) })).toThrow('in the journal already')
    again.close()
  })

  it('and asking costs nothing to speak of, however long the journal: thousands of trades come back from a backup', () => {
    const lib = open()
    const started = performance.now()
    lib.db.transaction(() => {
      for (let n = 0; n < 4000; n++) lib.db.insertImportedEntry({ id: `entry-${String(n).padStart(8, '0')}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: trade(3, { rawText: 'words '.repeat(100) }, IN + n * 60_000) })
    })
    // About half a second; looking through the whole journal for each took over a minute.
    expect(performance.now() - started).toBeLessThan(within(10_000))
    expect(live(lib)).toHaveLength(4000)
    lib.close()
  })
})

describe('back from Trash while the same file brought the trade again', () => {
  /** Thrown away, then in again from the file: one in Trash, one live. */
  function both(old: EntryData, fresh: EntryData): Library {
    const lib = open()
    lib.createEntry({ id: id(1), data: old })
    lib.trashEntry(id(1))
    lib.createEntry({ id: id(2), data: fresh })
    return lib
  }

  it('his words come back onto it: one entry, its money once, the wordless one in Trash', () => {
    const lib = both(trade(1, { rawText: 'took the sweep' }), trade(2))
    const back = lib.restoreEntry(id(1))!
    expect(back).toMatchObject({ entry: { id: id(1), deletedAt: null }, trashCount: 1, instead: { id: id(2) } })
    expect(live(lib).map((entry) => [entry.id, entry.data.rawText, orderKeys(entry.data).length])).toEqual([[id(1), 'took the sweep', 2]])
    expect(net(lib)).toBe(15000)
    expect(trash(lib)).toEqual([id(2)])
    lib.close()
  })

  it('stays in Trash when the one here has words of its own, or when neither has', () => {
    for (const [old, fresh] of [[trade(1, { rawText: 'old' }), trade(1, { rawText: 'new' })], [trade(1), trade(1)]] as const) {
      const lib = both(old, fresh)
      expect(lib.restoreEntry(id(1))).toEqual({ entry: null, trashCount: 1, here: id(2) })
      expect(live(lib).map((entry) => entry.id)).toEqual([id(2)])
      expect(net(lib)).toBe(5000)
      lib.close()
    }
  })

  it('keeps the numbers of the one with more accounts', () => {
    const lib = both(trade(3, { rawText: 'all three' }), trade(1))
    lib.restoreEntry(id(1))
    expect(net(lib)).toBe(30000)
    lib.close()
  })

  it('an undone import is marked so in Trash, and is as it was once it is back', () => {
    const lib = open()
    const { entry } = lib.createEntry({ id: id(1), data: trade(1) })
    lib.trashEntry(id(1), true)
    expect(lib.trashedTrades().map((item) => item.data.imported?.undone)).toEqual([true])
    expect(lib.restoreEntry(id(1))!.entry!.data).toEqual(entry.data)
    // Thrown away by hand: no mark.
    lib.trashEntry(id(1))
    expect(lib.trashedTrades().map((item) => item.data.imported?.undone)).toEqual([undefined])
    lib.close()
  })
})

describe('a journal an older version left with a trade in it twice', () => {
  /** As 0.9 could store it: written past the rule. */
  function twice(...entries: EntryData[]): Library {
    const dir = tempDir()
    const lib = open(dir)
    entries.forEach((data, n) => {
      lib.createEntry({ id: id(n + 1), data })
      lib.trashEntry(id(n + 1))
    })
    lib.close()
    const file = new DatabaseSync(join(dir, 'notes.db'))
    file.exec('UPDATE trades SET deleted_at = NULL')
    file.close()
    return open(dir)
  }

  it('counts once from the next start: the one with his words stays, the other goes to Trash', () => {
    const lib = twice(trade(2), trade(2, { rawText: 'took the sweep' }), trade(1, {}, IN + 3_600_000))
    expect(net(lib)).toBe(35000)
    expect(lib.db.settleDoubled()).toBe(1)
    expect(live(lib).map((entry) => entry.data.rawText).sort()).toEqual(['', 'took the sweep'])
    expect(net(lib)).toBe(20000)
    expect(trash(lib)).toEqual([id(1)])
    // Nothing more at any later start.
    expect(lib.db.settleDoubled()).toBe(0)
    lib.close()
  })

  it('no account’s money goes with the copy that leaves, and both his texts are kept', () => {
    const lib = twice(trade(1, { rawText: 'mine' }), trade(3))
    lib.db.settleDoubled()
    expect(live(lib).map((entry) => entry.data.rawText)).toEqual(['mine'])
    expect(net(lib)).toBe(30000)
    lib.close()
    const two = twice(trade(1, { rawText: 'first' }), trade(1, { rawText: 'second' }))
    two.db.settleDoubled()
    expect([...live(two), ...two.db.listTrashedEntries()].map((entry) => entry.data.rawText).sort()).toEqual(['first', 'second'])
    expect(net(two)).toBe(5000)
    two.close()
  })

  it('writing on one of the two still works before that', () => {
    const lib = twice(trade(1), trade(1))
    const [entry] = live(lib)
    expect(lib.saveEntry({ id: entry!.id, expectedRevision: entry!.revision, data: { ...entry!.data, rawText: 'still mine' } }).status).toBe('ok')
    lib.close()
  })
})

describe('a backup put together with the journal', () => {
  async function merged(here: EntryData | null, theirs: EntryData, mode: 'merge' | 'replace' = 'merge') {
    const from = open()
    from.createEntry({ id: id(1), data: theirs })
    const file = join(tempDir(), 'copy.tnbackup')
    await exportBackup(from, file, APP.appVersion)
    from.close()
    const lib = open()
    if (here) lib.createEntry({ id: id(2), data: here })
    const reader = await BackupReader.open(file)
    const result = await importBackup(lib, reader, mode, APP)
    reader.close()
    expect(result.error ?? null).toBeNull()
    return { lib, result }
  }

  it('a trade that is here already is not added again', async () => {
    const { lib, result } = await merged(trade(1, { rawText: 'mine' }), trade(1))
    expect([result.entriesAdded, result.entriesSkipped, result.entriesCopied]).toEqual([0, 1, 0])
    expect(live(lib).map((entry) => entry.data.rawText)).toEqual(['mine'])
    expect(net(lib)).toBe(5000)
    expect(trash(lib)).toEqual([])
    lib.close()
  })

  it('its words land on the one here when that has none', async () => {
    const { lib } = await merged(trade(2), trade(1, { rawText: 'from the other computer' }))
    expect(live(lib).map((entry) => [entry.id, entry.data.rawText])).toEqual([[id(2), 'from the other computer']])
    expect(net(lib)).toBe(15000)
    lib.close()
  })

  it('an account only the backup has is added to it', async () => {
    const { lib } = await merged(trade(1, { rawText: 'mine' }), trade(3))
    expect(live(lib).map((entry) => entry.data.rawText)).toEqual(['mine'])
    expect(net(lib)).toBe(30000)
    lib.close()
  })

  it('words on both: the one here stays, the backup’s goes to Trash, and its money counts nowhere', async () => {
    const { lib } = await merged(trade(1, { rawText: 'mine' }), trade(1, { rawText: 'theirs' }))
    expect(live(lib).map((entry) => entry.data.rawText)).toEqual(['mine'])
    expect(lib.db.listTrashedEntries().map((entry) => entry.data.rawText)).toEqual(['theirs'])
    expect(net(lib)).toBe(5000)
    lib.close()
  })

  it('an empty journal takes it as it is', async () => {
    const { lib, result } = await merged(null, trade(2, { rawText: 'theirs' }), 'replace')
    expect(result.entriesAdded).toBe(1)
    expect(net(lib)).toBe(15000)
    lib.close()
  })
})

describe('what is his on an entry', () => {
  it('the numbers a file supplies are not; anything he put on it is', () => {
    expect(hasHisOwn(trade(3))).toBe(false)
    for (const over of [{ rawText: 'x' }, { bias: 'bullish' }, { setup: 'silver-bullet' }, { noteIds: ['note-00000001'] }, { starredAt: NOW }, { label: 'first' }] as Array<Partial<EntryData>>) expect(hasHisOwn(trade(1, over)), JSON.stringify(over)).toBe(true)
  })
})
