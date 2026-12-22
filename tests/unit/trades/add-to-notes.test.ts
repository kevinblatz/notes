/**
 * "Add to my notes" never doubles a trade, a day page or money, however often it is done and
 * whichever computer the backup is from (shared/trades/together.ts). Everything here is made up.
 */
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { entriesIn } from '@shared/trades/book'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Account, Book, Entry, EntryData, JournalConfig, Leg } from '@shared/trades/types'
import type { ImportResult } from '@shared/types'
import { BackupReader, exportBackup, importBackup } from '../../../src/main/store/backup'
import { Library } from '../../../src/main/store/library'
import { cleanupTempDirs, makePng, tempDir } from '../helpers'

const opened: Library[] = []
afterEach(() => {
  for (const lib of opened.splice(0)) lib.close()
  cleanupTempDirs()
})

const APP = { appVersion: '0.0.0-test' }
const NOW = Date.UTC(2026, 11, 14, 21, 0)
const DAY = '2026-12-14'
let tick = NOW
const open = (): Library => {
  const lib = new Library(tempDir(), { now: () => (tick += 1000) })
  opened.push(lib)
  return lib
}
const id = (n: number | string): string => `entry-000000${n}`
const leg = (netCents: number, accountId = 'acct-1', legId = 'l1'): Leg => ({ id: legId, accountId, unnamed: null, contracts: 2, instrument: null, status: 'taken', netCents, netFrom: 'typed', feesCents: null })
const typed = (n: number, netCents: number, over: Partial<EntryData> = {}): EntryData =>
  sanitizeEntryData({ day: DAY, loggedAt: NOW + n, rawText: `made-up trade ${n}`, instrument: 'MES', direction: 'long', entryMin: 540 + n, exitMin: 550 + n, legs: [leg(netCents)], ...over }, NOW)
const fromFile = (n: number, netCents: number, over: Partial<EntryData> = {}): EntryData =>
  typed(n, netCents, { rawText: '', imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'SAMPLE-1', key: `k${n}` }], tIn: NOW + n * 60_000, tOut: null }, ...over })
const page = (over: Partial<EntryData> = {}): EntryData => sanitizeEntryData({ kind: 'day', day: DAY, loggedAt: NOW, ...over }, NOW)
const writeUp = (n: number, words: string) => ({ id: `w${n}`, at: NOW + n * 60_000, text: words })

async function backup(lib: Library): Promise<string> {
  const file = join(tempDir(), 'made.tnbackup')
  await exportBackup(lib, file, APP.appVersion)
  return file
}
async function add(lib: Library, file: string): Promise<ImportResult> {
  const reader = await BackupReader.open(file)
  try {
    return await importBackup(lib, reader, 'merge', APP)
  } finally {
    reader.close()
  }
}
const trades = (lib: Library): Entry[] => lib.db.listLiveEntries().filter((entry) => entry.data.kind !== 'day')
const pages = (lib: Library): Entry[] => lib.db.listLiveEntries().filter((entry) => entry.data.kind === 'day')
const net = (lib: Library): number => trades(lib).reduce((sum, entry) => sum + entry.data.legs.reduce((all, item) => all + (item.netCents ?? 0), 0), 0)
const trashed = (lib: Library): string[] => lib.db.listTrashedEntries().map((entry) => entry.data.rawText).sort()
const change = (lib: Library, n: number, over: Partial<EntryData>): void => {
  const now = lib.db.getEntry(id(n))!
  expect(lib.saveEntry({ id: id(n), expectedRevision: now.revision, data: { ...now.data, ...over } }).status).toBe('ok')
}

describe.each([
  ['typed', typed],
  ['from a file', fromFile]
] as const)('trades %s', (_, trade) => {
  it('last week’s backup, after he wrote on them: same trades, same money, his words, and nothing in Trash', async () => {
    const lib = open()
    for (let n = 1; n <= 5; n++) lib.createEntry({ id: id(n), data: trade(n, n === 3 ? -9000 : 12500) })
    const file = await backup(lib)
    for (let n = 1; n <= 5; n++) change(lib, n, { rawText: `${lib.db.getEntry(id(n))!.data.rawText} and what he thought of it`, setup: 'fvg' })
    for (let time = 0; time < 3; time++) {
      expect(await add(lib, file)).toMatchObject({ entriesAdded: 0, entriesSkipped: 5, entriesCopied: 0, inTrash: { notes: [], entries: [] } })
      expect([trades(lib).length, net(lib), trashed(lib)]).toEqual([5, 41000, []])
    }
    expect(trades(lib).every((entry) => entry.data.setup === 'fvg')).toBe(true)
  })

  it('where the backup says something else, the one here stays and the backup’s version is in Trash, once', async () => {
    const lib = open()
    lib.createEntry({ id: id(1), data: trade(1, 12500, { rawText: 'the first words' }) })
    const file = await backup(lib)
    change(lib, 1, { rawText: 'written anew' })
    expect(await add(lib, file)).toMatchObject({ entriesAdded: 0, entriesCopied: 1 })
    expect(await add(lib, file)).toMatchObject({ entriesAdded: 0, entriesCopied: 0 })
    expect([trades(lib).map((entry) => entry.data.rawText), net(lib), trashed(lib)]).toEqual([['written anew'], 12500, ['the first words']])
  })
})

it('two computers, one file: the trades are there once, and the words of both are kept', async () => {
  const desk = open()
  const laptop = open()
  for (let n = 1; n <= 3; n++) {
    desk.createEntry({ id: id(n), data: fromFile(n, 12500) })
    laptop.createEntry({ id: id(`9${n}`), data: fromFile(n, 12500, n === 2 ? { rawText: 'written on the laptop' } : {}) })
  }
  const file = await backup(laptop)
  for (let time = 0; time < 2; time++) {
    await add(desk, file)
    expect([trades(desk).length, net(desk)]).toEqual([3, 37500])
  }
  expect(desk.db.getEntry(id(2))!.data.rawText).toBe('written on the laptop')
})

it('a trade he typed on both computers is one trade; two alike on one computer stay two', async () => {
  const desk = open()
  const laptop = open()
  desk.createEntry({ id: id(1), data: typed(1, 5000, { rawText: 'long mes, swept the low' }) })
  laptop.createEntry({ id: id(91), data: typed(1, 5000, { rawText: 'mes long +50', loggedAt: NOW + 99_000 }) })
  // Two scalps in one minute with one result, both on the laptop.
  laptop.createEntry({ id: id(92), data: typed(7, 2500) })
  laptop.createEntry({ id: id(93), data: typed(7, 2500, { rawText: 'again' }) })
  // The same minute and money on the other side of the market is another trade.
  desk.createEntry({ id: id(4), data: typed(8, 1000, { direction: 'short' }) })
  laptop.createEntry({ id: id(94), data: typed(8, 1000) })
  const file = await backup(laptop)
  const first = await add(desk, file)
  expect(first).toMatchObject({ entriesAdded: 3, entriesSkipped: 1, entriesCopied: 1 })
  expect([trades(desk).length, net(desk)]).toEqual([5, 5000 + 2500 * 2 + 1000 * 2])
  expect(trashed(desk)).toEqual(['mes long +50'])
  expect(await add(desk, file)).toMatchObject({ entriesAdded: 0, entriesCopied: 0, inTrash: { notes: [], entries: [] } })
  expect(net(desk)).toBe(5000 + 2500 * 2 + 1000 * 2)
})

it('the file’s numbers from the other computer come onto the trade he only told here, with his words kept', async () => {
  const desk = open()
  desk.createEntry({ id: id(1), data: typed(1, 5000, { rawText: 'long mes about +50' }) })
  const file = await backup(desk)
  const laptop = open()
  await add(laptop, file)
  const held = laptop.db.getEntry(id(1))!
  laptop.saveEntry({ id: id(1), expectedRevision: held.revision, data: { ...held.data, legs: [leg(4872)], entryPrice: 690000, imported: fromFile(1, 0).imported } })
  const back = await backup(laptop)
  await add(desk, back)
  expect(trades(desk)).toHaveLength(1)
  expect(desk.db.getEntry(id(1))!.data).toMatchObject({ rawText: 'long mes about +50', entryPrice: 690000, legs: [{ netCents: 4872 }], imported: { source: 'tradesyncer' } })
  expect(await add(desk, back)).toMatchObject({ entriesAdded: 0, entriesCopied: 0 })
})

describe('a day page', () => {
  it('of the same day on another computer: one page with the words of both, however often it is added and whatever he changes on it since', async () => {
    const desk = open()
    const laptop = open()
    const picture = laptop.importImage({ bytes: makePng(4, 4, [30, 60, 90]), name: null, width: 4, height: 4, preview: null }).id
    desk.createEntry({ id: id(1), data: page({ rawText: 'desk words', dayNotes: { morning: 'plan at the desk', writeUps: [writeUp(1, 'first')] } }) })
    laptop.createEntry({
      id: id(9),
      data: page({ rawText: 'laptop wrods', dayNotes: { morning: 'plan at the desk', writeUps: [writeUp(1, 'first'), writeUp(2, 'second')] }, shots: [{ id: 's1', attachmentId: picture, role: 'chart', caption: '', width: null, height: null }] })
    })
    const file = await backup(laptop)
    expect(await add(desk, file)).toMatchObject({ entriesAdded: 1, entriesCopied: 0, attachmentsImported: 1 })
    expect(pages(desk).map((entry) => [entry.id, entry.data.rawText, entry.data.dayNotes!.morning, entry.data.dayNotes!.writeUps.map((item) => item.text), entry.data.shots.length])).toEqual([
      [id(1), 'desk words\n\nlaptop wrods', 'plan at the desk', ['first', 'second'], 1]
    ])
    expect(desk.attachments.hasOriginal(desk.getAttachment(picture)!)).toBe(true)
    change(desk, 1, { rawText: 'desk words\n\nlaptop words' })
    expect(await add(desk, file)).toMatchObject({ entriesAdded: 0, entriesCopied: 0, inTrash: { notes: [], entries: [] } })
    expect(pages(desk).map((entry) => entry.data.rawText)).toEqual(['desk words\n\nlaptop words'])
  })

  it('from an earlier backup: his later words stay as they are and nothing comes twice', async () => {
    const lib = open()
    lib.createEntry({ id: id(1), data: page({ rawText: 'folowed the plan', dayNotes: { morning: '', writeUps: [writeUp(1, 'first')] } }) })
    const file = await backup(lib)
    change(lib, 1, { rawText: 'followed the plan', dayNotes: { morning: 'wait for ten', writeUps: [writeUp(1, 'first'), writeUp(3, 'third')] } })
    for (let time = 0; time < 2; time++) {
      await add(lib, file)
      expect(pages(lib).map((entry) => [entry.data.rawText, entry.data.dayNotes!.morning, entry.data.dayNotes!.writeUps.map((item) => item.text)])).toEqual([['followed the plan', 'wait for ten', ['first', 'third']]])
    }
    expect(trashed(lib)).toEqual(['folowed the plan'])
  })

  it('in Eval and in Funded are two pages', async () => {
    const lib = open()
    const other = open()
    lib.createEntry({ id: id(1), data: page({ rawText: 'eval page' }) })
    other.createEntry({ id: id(2), data: page({ rawText: 'funded page', book: 'funded' }) })
    await add(lib, await backup(other))
    expect(pages(lib).map((entry) => [entry.data.book ?? 'eval', entry.data.rawText])).toEqual([['eval', 'eval page'], ['funded', 'funded page']])
  })
})

describe('a trade with accounts in both calendars', () => {
  const funded = (netCents: number, legId = 'l2'): Leg => ({ ...leg(netCents, 'acct-pa', legId), book: 'funded' })
  const mark = (n: number, accounts: string[]): Partial<EntryData> => ({ imported: { ...fromFile(n, 0).imported!, trades: accounts.map((account) => ({ account, key: account === 'SAMPLE-1' ? `k${n}` : `f${n}` })) } })
  /** On the evaluation and the funded account; or as it was before: the evaluation alone, and the funded account's own entry. */
  const both = (n: number, over: Partial<EntryData> = {}): EntryData => fromFile(n, 0, { legs: [leg(10000), funded(4000)], ...mark(n, ['SAMPLE-1', 'PA-SAMPLE-4']), ...over })
  const evalOnly = (n: number): EntryData => fromFile(n, 10000)
  const fundedOnly = (n: number): EntryData => fromFile(n, 0, { legs: [leg(4000, 'acct-pa')], book: 'funded', ...mark(n, ['PA-SAMPLE-4']) })
  const money = (lib: Library): Record<Book, [number, number]> => {
    const of = (book: Book): [number, number] => {
      const own = entriesIn(trades(lib), book)
      return [own.length, own.reduce((sum, entry) => sum + entry.data.legs.reduce((all, item) => all + (item.netCents ?? 0), 0), 0)]
    }
    return { eval: of('eval'), funded: of('funded') }
  }

  it('a backup of before its funded account came in, and one of when each calendar had an entry of its own: nothing twice, nothing gone', async () => {
    const [before, apart, lib] = [open(), open(), open()]
    for (let n = 1; n <= 3; n++) {
      before.createEntry({ id: id(n), data: evalOnly(n) })
      apart.createEntry({ id: id(n), data: evalOnly(n) })
      apart.createEntry({ id: id(`5${n}`), data: fundedOnly(n) })
    }
    for (let n = 1; n <= 3; n++) lib.createEntry({ id: id(n), data: both(n) })
    const whole = { eval: [3, 30000], funded: [3, 12000] }
    expect(money(lib)).toEqual(whole)
    for (const file of [await backup(before), await backup(apart), await backup(lib)]) {
      for (let time = 0; time < 2; time++) {
        expect(await add(lib, file)).toMatchObject({ entriesAdded: 0, entriesCopied: 0 })
        expect([money(lib), trashed(lib)]).toEqual([whole, []])
      }
    }
    // The other way: the journal that has each calendar's own entry, given the backup with the one trade.
    const file = await backup(lib)
    await add(apart, file)
    expect([trades(apart).length, money(apart)]).toEqual([6, whole])
    // And one that knows the evaluation's part only gains the funded account's, in Funded.
    await add(before, file)
    expect([trades(before).length, money(before)]).toEqual([3, whole])
    expect(before.db.restoreFundedEntries()).toBe(0)
  })

  it('one he typed on the other computer in either calendar is that trade when that calendar’s money is the same', async () => {
    const lib = open()
    lib.createEntry({ id: id(1), data: both(1) })
    const other = open()
    other.createEntry({ id: id(91), data: typed(1, 4000, { book: 'funded', rawText: '' }) })
    other.createEntry({ id: id(92), data: typed(1, 14000, { rawText: 'another one' }) })
    expect(await add(lib, await backup(other))).toMatchObject({ entriesAdded: 1, entriesSkipped: 1 })
    expect(trades(lib).map((entry) => entry.data.rawText)).toEqual(['', 'another one'])
  })
})

it('what is in Trash here stays there and is told, and comes back when he asks', async () => {
  const lib = open()
  lib.createEntry({ id: id(1), data: typed(1, 5000) })
  lib.createEntry({ id: id(2), data: typed(2, 5000) })
  lib.createEntry({ id: id(3), data: page({ rawText: 'a page' }) })
  const file = await backup(lib)
  lib.trashEntry(id(1))
  lib.trashEntry(id(3))
  const result = await add(lib, file)
  expect(result).toMatchObject({ entriesAdded: 0, entriesCopied: 0, inTrash: { notes: [], entries: [id(1), id(3)] } })
  expect(net(lib)).toBe(5000)
  for (const entry of result.inTrash.entries) lib.restoreEntry(entry)
  expect([net(lib), pages(lib).length]).toEqual([10000, 1])
})

it('an account made on each computer is one account, and the trades that come are on it', async () => {
  const account = (accountId: string, name: string, over: Partial<Account> = {}): Account => ({ id: accountId, name, firm: '', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...over })
  const config = (accounts: Account[], members: string[]): JournalConfig => ({ ...defaultJournalConfig(), accounts, groups: [{ id: `grp-${members[0]}`, name: 'Copies', members: members.map((accountId) => ({ accountId, contracts: 1 })) }] })
  const desk = open()
  const laptop = open()
  desk.saveJournalConfig(config([account('d1', 'Eval 1', { platformIds: ['SAMPLE-1'] }), account('d2', 'Eval 2')], ['d1']))
  laptop.saveJournalConfig(config([account('p1', 'Renamed', { platformIds: ['sample-1'] }), account('p2', 'eval 2'), account('p3', 'Eval 1', { platformIds: ['SAMPLE-3'] })], ['p1', 'p3']))
  laptop.createEntry({ id: id(1), data: typed(1, 5000, { legs: [leg(5000, 'p1'), leg(100, 'p2', 'l2'), leg(7, 'p3', 'l3')] }) })
  const file = await backup(laptop)
  for (let time = 0; time < 2; time++) {
    await add(desk, file)
    expect(desk.getJournalConfig().accounts.map((item) => item.id)).toEqual(['d1', 'd2', 'p3'])
    expect(desk.getJournalConfig().groups.map((group) => group.members.map((member) => member.accountId))).toEqual([['d1'], ['d1', 'p3']])
    expect(desk.db.getEntry(id(1))!.data.legs.map((item) => item.accountId)).toEqual(['d1', 'd2', 'p3'])
  }
  expect(trashed(desk)).toEqual([])
})
