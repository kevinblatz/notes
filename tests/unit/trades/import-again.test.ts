/**
 * The same day given to the import more than once, in every way he can: while a trade is still
 * open, a fuller file after it, an older one again, a day an older version read wrong, a trade he
 * threw away. One trade is one entry, his words stay on it, and nothing is worked out for an
 * account the files speak for themselves. Made-up files only (made-files.ts).
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newAccountsFor, planImport, type ImportPlan, type ParsedFile, type PlanOptions } from '@shared/trades/import'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { A1, A2, A3, A4, file, market, resting } from './made-files'

const NOW = Date.UTC(2026, 10, 18, 22, 0)
const ZONE = 'America/Chicago'

/** A journal that knows these accounts as Eval 1, Eval 2 ..., each trading one contract size with the others when `copies` is on. */
function config(accounts: readonly string[], copies = false): JournalConfig {
  const base = defaultJournalConfig(ZONE, NOW)
  let n = 0
  const made = newAccountsFor(accounts, base, { newId: () => `acct-${++n}` }).map((account, index) => ({ ...account, name: `Eval ${index + 1}` }))
  return { ...base, accounts: made, groups: copies ? [{ id: 'group-1', name: 'All', members: made.map((account) => ({ accountId: account.id, contracts: null })) }] : [], importing: { copyTo: copies ? 'group-1' : null, zone: null, chartOffsets: [], dismissed: [] } }
}

let legs = 0
const plan = (files: ParsedFile[], entries: readonly Entry[], setup: JournalConfig, options: Partial<PlanOptions> = {}): ImportPlan => planImport(files, { entries, config: setup }, { now: NOW, newId: () => `leg-${++legs}`, ...options })

let rows = 0
/** The journal after an import, as the window's store keeps it. */
function applied(entries: readonly Entry[], done: ImportPlan): Entry[] {
  const next = [...entries]
  for (const item of done.entries) {
    const data = sanitizeEntryData(item.data, NOW)
    const at = next.findIndex((entry) => entry.id === item.entryId)
    if (at < 0) next.push({ id: `entry-${++rows}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data })
    else next[at] = { ...next[at]!, deletedAt: null, data }
  }
  return next
}
const noted = (entry: Entry, words: string): Entry => ({ ...entry, data: { ...entry.data, rawText: words } })
const thrown = (entry: Entry): Entry => ({ ...entry, deletedAt: NOW })
const money = (data: EntryData): Array<number | null> => data.legs.map((leg) => leg.netCents)
const nothing = (done: ImportPlan): void => expect(done.entries.filter((item) => item.action !== 'same').map((item) => [item.action, item.line.minutes])).toEqual([])

/** One round trip of one contract: +10 points on MES is +$50. */
const trip = (inAt: string, outAt: string, more: Parameters<typeof market>[4] = {}, side: 'long' | 'short' = 'long', points = 10): string[] => [
  market(side, 1, inAt, 6900, more),
  market(side === 'long' ? 'short' : 'long', 1, outAt, side === 'long' ? 6900 + points : 6900 - points, more)
]

// ---------------------------------------------------------------- a trade still open

describe('a trade still open at the export', () => {
  const setup = config([A1])
  const closed = trip('14:35:00', '14:40:00')
  const entry = market('short', 2, '14:50:00', 6920)
  const exit = market('long', 2, '15:05:00', 6912)

  it('is not imported: one plain line says so, and the next file brings it whole', () => {
    const early = plan([file([...closed, entry])], [], setup)
    expect(early.entries.map((item) => [item.action, item.line.grossCents])).toEqual([['new', 5000]])
    expect(early.warnings).toEqual(['1 trade is still open: import again after it closes.'])
    expect(early.totals.map((total) => [total.trades, total.grossCents])).toEqual([[1, 5000]])

    const journal = applied([], early).map((item) => noted(item, 'took the sweep'))
    const later = plan([file([...closed, entry, exit])], journal, setup)
    expect(later.warnings).toEqual([])
    expect(later.entries.map((item) => [item.action, item.line.grossCents])).toEqual([['same', 5000], ['new', 8000]])
    const whole = applied(journal, later)
    expect(whole.map((item) => item.data.rawText)).toEqual(['took the sweep', ''])
    // And the early file again after it: nothing, and nothing said about a trade the journal has closed.
    const again = plan([file([...closed, entry])], whole, setup)
    nothing(again)
    expect(again.warnings).toEqual([])
  })

  it('names the accounts when only some are in it, and counts one copied trade once', () => {
    const two = config([A1, A2, A3])
    const others = [A2, A3].flatMap((account) => trip('14:35:00', '14:40:00', { account }))
    const one = plan([file([...closed, ...others, market('short', 1, '14:50:00', 6920, { account: A2 })])], [], two)
    expect(one.warnings).toEqual(['1 trade is still open on Eval 2: import again after it closes.'])
    const all = plan([file([...closed, ...others, entry, ...[A2, A3].map((account) => market('short', 1, '14:50:00', 6920, { account }))])], [], two)
    expect(all.warnings).toEqual(['1 trade is still open: import again after it closes.'])
    const more = plan([file([...closed, entry, market('long', 1, '14:55:00', 25000, { symbol: 'MNQZ6' })])], [], setup)
    expect(more.warnings).toEqual(['2 trades are still open: import again after they close.'])
  })

  it('never gives what he typed about it to another trade of the file', () => {
    // He is in the short and typed it; the only finished short of the day is another one.
    const typed: Entry = { id: 'typed', revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: sanitizeEntryData({ kind: 'trade', day: '2026-11-18', instrument: 'MES', direction: 'short', rawText: 'short from the high', loggedAt: Date.UTC(2026, 10, 18, 14, 52) }, NOW) }
    const early = plan([file([...trip('14:35:00', '14:40:00', {}, 'short'), entry])], [typed], setup)
    expect(early.entries.map((item) => [item.action, item.entryId])).toEqual([['new', null]])
    const later = plan([file([...trip('14:35:00', '14:40:00', {}, 'short'), entry, exit])], applied([typed], early), setup)
    expect(later.entries.map((item) => [item.action, item.entryId === 'typed'])).toEqual([['same', false], ['fills', true]])
  })

  it('one an older version imported while it was open gets its close, with his words', () => {
    const early = plan([file([entry])], [], setup)
    expect(early.entries).toEqual([])
    const whole = plan([file([entry, exit])], [], setup)
    // As the older version stored it: no exit, no money.
    const [made] = applied([], whole)
    const open: Entry = { ...made!, data: { ...made!.data, rawText: 'riding it', exitMin: null, exitPrice: null, legs: made!.data.legs.map((leg) => ({ ...leg, netCents: null })), imported: { ...made!.data.imported!, tOut: null } } }
    const now = plan([file([entry, exit])], [open], setup)
    expect(now.entries.map((item) => [item.action, item.entryId, item.data.rawText, money(item.data), item.data.exitPrice])).toEqual([['refresh', open.id, 'riding it', [8000], 691200]])
    // Still open in the file: it stays as it is, and the line says why.
    const still = plan([file([entry])], [open], setup)
    nothing(still)
    expect(still.warnings).toEqual(['1 trade is still open: import again after it closes.'])
  })
})

// ---------------------------------------------------------------- the same day again

describe('the same day again', () => {
  it('nothing he has written on is lost or doubled by the same file, a fuller one, or an older one', () => {
    const setup = config([A1])
    const morning = [...trip('14:35:00', '14:40:00'), ...trip('14:50:00', '14:55:00', {}, 'short')]
    const whole = [...morning, ...trip('15:10:00', '15:20:00'), ...trip('15:30:00', '15:31:00', {}, 'short', -4)]
    let journal = applied([], plan([file(morning)], [], setup)).map((entry, index) => noted(entry, `words ${index}`))
    nothing(plan([file(morning)], journal, setup))
    const fuller = plan([file(whole)], journal, setup)
    expect(fuller.entries.map((item) => item.action)).toEqual(['same', 'same', 'new', 'new'])
    journal = applied(journal, fuller)
    expect(journal.map((entry) => entry.data.rawText)).toEqual(['words 0', 'words 1', '', ''])
    for (const rows of [morning, whole]) nothing(plan([file(rows)], journal, setup))
  })

  it('a stop he moved after the file was made is brought up to date, once', () => {
    const setup = config([A1])
    const stop = (changed?: string): string[] => [market('long', 1, '14:35:00', 6900), resting('stop', 'short', 1, changed ? 6898 : 6890, '14:35:00', '14:40:00', false, changed ? { changed } : {}), market('short', 1, '14:40:00', 6910)]
    const journal = applied([], plan([file(stop())], [], setup))
    expect(journal[0]!.data.stopPrice).toBe(689000)
    const moved = plan([file(stop('14:37:00'))], journal, setup)
    expect(moved.entries.map((item) => item.action)).toEqual(['refresh'])
    const after = applied(journal, moved)
    expect(after[0]!.data.imported!.stopMoved).toBeDefined()
    nothing(plan([file(stop('14:37:00'))], after, setup))
  })
})

// ---------------------------------------------------------------- a day read wrong before

describe('a day an earlier version read wrong', () => {
  const setup = config([A1])
  const morning = [...trip('14:35:00', '14:40:00'), ...trip('14:50:00', '14:55:00'), ...trip('15:10:00', '15:20:00')]
  const right = (): Entry[] => applied([], plan([file(morning)], [], setup))
  /** What the older version made of it: the gaps between the trades, the other way round. */
  const turned = (entry: Entry, tIn: number, tOut: number, words: string): Entry => ({
    ...entry,
    data: { ...entry.data, direction: 'short', entryMin: new Date(tIn).getUTCHours() * 60 + new Date(tIn).getUTCMinutes() - 360, rawText: words, legs: entry.data.legs.map((leg) => ({ ...leg, netCents: -5000 })), imported: { ...entry.data.imported!, tIn, tOut, trades: [{ account: A1, key: `${A1}|MES|short|${new Date(tIn).toISOString().slice(0, 19)}Z` }] } }
  })
  const at = (hour: number, minute: number): number => Date.UTC(2026, 10, 18, hour, minute)

  it('each wrong trade becomes the right one there, with his words, and none stands beside it', () => {
    const [first, second] = right()
    const wrong = [turned(first!, at(14, 40), at(14, 50), 'first words'), turned(second!, at(14, 55), at(15, 10), 'second words')]
    const healed = plan([file(morning)], wrong, setup)
    expect(healed.entries.map((item) => [item.action, item.data.direction, money(item.data), item.data.rawText])).toEqual([
      ['refresh', 'long', [5000], 'first words'],
      ['refresh', 'long', [5000], 'second words'],
      ['new', 'long', [5000], '']
    ])
    expect(healed.warnings).toEqual([])
    const journal = applied(wrong, healed)
    expect(journal).toHaveLength(3)
    nothing(plan([file(morning)], journal, setup))
  })

  it('one with no trade in the file to become is left as it is, and named', () => {
    const [first] = right()
    // Nothing of the file happens in its stretch, though the file holds the whole morning.
    const lost = turned(first!, at(15, 0), at(15, 5), 'what is this')
    const seen = plan([file(morning)], [lost], setup)
    expect(seen.entries.map((item) => item.action)).toEqual(['new', 'new', 'new'])
    expect(seen.warnings).toEqual(['Your 9:00 MES short from an earlier import is not in this file. If it is wrong, move it to Trash.'])
  })

  it('a file that holds only another part of the day says nothing about it', () => {
    const [first] = right()
    const seen = plan([file(trip('15:10:00', '15:20:00'))], [turned(first!, at(14, 40), at(14, 50), '')], setup)
    expect(seen.entries.map((item) => item.action)).toEqual(['new'])
    expect(seen.warnings).toEqual([])
  })
})

// ---------------------------------------------------------------- in Trash

describe('a trade in Trash', () => {
  const setup = config([A1])
  const day = [...trip('14:35:00', '14:40:00'), ...trip('14:50:00', '14:55:00')]
  const imported = (): Entry[] => applied([], plan([file(day)], [], setup))

  it('is not new: it says Back from Trash, and comes back with his words when he takes it', () => {
    const [kept, gone] = imported()
    const entries = [kept!, thrown(noted(gone!, 'revenge trade'))]
    const again = plan([file(day)], entries, setup)
    expect(again.entries.map((item) => [item.action, item.entryId, item.line.note])).toEqual([['same', kept!.id, 'Already here'], ['back', gone!.id, 'Back from Trash']])
    expect(again.counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 1, back: 1 })
    expect(again.entries[1]!.data.rawText).toBe('revenge trade')
  })

  it('one its own Undo put there, with nothing of his on it, is new', () => {
    const undone = imported().map((entry): Entry => ({ ...thrown(entry), data: { ...entry.data, imported: { ...entry.data.imported!, undone: true } } }))
    expect(plan([file(day)], undone, setup).entries.map((item) => item.action)).toEqual(['new', 'new'])
    const written = plan([file(day)], [noted(undone[0]!, 'words first'), undone[1]!], setup)
    expect(written.entries.map((item) => item.action)).toEqual(['back', 'new'])
    expect(written.entries[0]!.data.imported!.undone).toBeUndefined()
  })

  it('in the journal and in Trash at once: the journal has it', () => {
    const live = imported()
    const copies = live.map((entry): Entry => ({ ...thrown(noted(entry, 'old')), id: `old-${entry.id}` }))
    nothing(plan([file(day)], [...live, ...copies], setup))
  })
})

// ---------------------------------------------------------------- worked-out copies

describe('copies worked out by size', () => {
  const leader = trip('14:35:00', '14:40:00')

  it('are made only from a file of one account', () => {
    const setup = config([A1, A2, A3, A4], true)
    const alone = plan([file(leader)], [], setup)
    expect(alone.entries[0]!.data.legs.map((leg) => leg.accountId)).toEqual(['acct-1', 'acct-2', 'acct-3', 'acct-4'])
    // Two accounts in the file: they are the whole truth. Eval 3 and 4 did not trade.
    const both = plan([file([...leader, ...trip('14:35:01', '14:40:01', { account: A2 })])], [], setup)
    expect(both.entries[0]!.data.legs.map((leg) => [leg.accountId, leg.netCents])).toEqual([['acct-1', 5000], ['acct-2', 5000]])
  })

  it('go when a file with that account’s own orders shows it did not take the trade; one no file is about stays', () => {
    const setup = config([A1, A2, A3], true)
    const journal = applied([], plan([file([...leader, ...trip('14:50:00', '14:55:00')])], [], setup)).map((entry) => noted(entry, 'mine'))
    expect(journal[0]!.data.legs).toHaveLength(3)
    // The whole day of two accounts: Eval 2 missed the first trade.
    const whole = file([...leader, ...trip('14:50:00', '14:55:00'), ...trip('14:30:00', '14:31:00', { account: A2 }), ...trip('14:50:01', '14:55:01', { account: A2 })])
    const next = plan([whole], journal, setup)
    const of = (id: string) => next.entries.find((item) => item.entryId === id)!
    expect(of(journal[0]!.id).data.legs.map((leg) => [leg.accountId, leg.netCents])).toEqual([['acct-1', 5000], ['acct-3', null]])
    expect(of(journal[1]!.id).data.legs.map((leg) => [leg.accountId, leg.netCents])).toEqual([['acct-1', 5000], ['acct-2', 5000], ['acct-3', null]])
    expect(of(journal[0]!.id).data.rawText).toBe('mine')
    nothing(plan([whole], applied(journal, next), setup))
  })
})

// ---------------------------------------------------------------- one trade, two contracts of a family

describe('a copy in the other contract of the family', () => {
  const setup = config([A1, A2, A3])
  const [entry, exit] = trip('14:35:00', '14:40:00')
  const order = (row: string): string => row.split(',')[0]!

  it('is one trade, each account in its own contract, and its money adds up', () => {
    const mini = [market('long', 1, '14:35:01', 6900, { account: A2, symbol: 'ESZ6', leader: order(entry!) }), market('short', 1, '14:40:01', 6910, { account: A2, symbol: 'ESZ6', leader: order(exit!) })]
    const done = plan([file([entry!, exit!, ...mini])], [], setup)
    expect(done.entries).toHaveLength(1)
    const data = done.entries[0]!.data
    expect(data.instrument).toBe('MES')
    expect(data.legs.map((leg) => [leg.accountId, leg.instrument, leg.contracts, leg.netCents])).toEqual([['acct-1', null, 1, 5000], ['acct-2', 'ES', 1, 50000]])
    nothing(plan([file([entry!, exit!, ...mini])], applied([], done), setup))
  })

  it('without the leader’s order on it, only when opened at the same moment', () => {
    const copy = (second: string): string[] => trip(`14:35:${second}`, '14:40:10', { account: A2, symbol: 'ESZ6' })
    expect(plan([file([entry!, exit!, ...copy('03')])], [], setup).entries).toHaveLength(1)
    expect(plan([file([entry!, exit!, ...copy('40')])], [], setup).entries).toHaveLength(2)
  })

  it('the leader’s order says which of two trades close together a copy is of', () => {
    // Out and in again within a minute; the copy of the second one comes in late.
    const first = trip('14:35:00', '14:35:20')
    const second = trip('14:35:40', '14:45:00')
    const copy = [market('long', 1, '14:35:18', 6900, { account: A2, leader: order(first[0]!) }), market('short', 1, '14:36:00', 6910, { account: A2, leader: order(first[1]!) }), market('long', 1, '14:36:05', 6900, { account: A2, leader: order(second[0]!) }), market('short', 1, '14:45:02', 6910, { account: A2, leader: order(second[1]!) })]
    const done = plan([file([...first, ...second, ...copy])], [], setup)
    expect(done.entries.map((item) => item.trades.map((trade) => [trade.account, new Date(trade.tIn).toISOString().slice(14, 19)]))).toEqual([
      [[A1, '35:00'], [A2, '35:18']],
      [[A1, '35:40'], [A2, '36:05']]
    ])
  })
})
