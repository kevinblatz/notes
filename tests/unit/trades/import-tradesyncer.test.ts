/**
 * Tradesyncer's "Orders history" (DAY.md 4.1) on synthetic files of the real layout
 * (tests/fixtures/tradesyncer/README.md has every number below worked out by hand).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { buildTrades, joinPages, looksLikeExport, newAccountsFor, parseFile, planImport, tradesOf, type FileFill, type FileTrade, type ImportPlan, type ParsedFile, type ParseFailure, type PlanOptions } from '@shared/trades/import'
import type { Entry, JournalConfig } from '@shared/trades/types'
import { blankData } from './harness'

const ZONE = 'America/Chicago'
const NOW = Date.UTC(2026, 10, 20, 22, 0, 0)
const [A1, A2, A3, A4] = ['APEX-000000-01', 'APEX-000000-02', 'APEX-000000-03', 'APEX-000000-04'] as const
const ALL = [A1, A2, A3, A4]

const text = (name: string): string => readFileSync(resolve(__dirname, '../../fixtures/tradesyncer', name), 'utf8')
const parse = (content: string, name = 'orders.csv'): ParsedFile | ParseFailure => parseFile(content, { name, zone: ZONE })
function read(name: string): ParsedFile {
  const parsed = parse(text(name), name)
  if ('error' in parsed) throw new Error(`${name}: ${parsed.error}`)
  return parsed
}
function failed(content: string): ParseFailure {
  const parsed = parse(content)
  if (!('error' in parsed)) throw new Error('read, where a failure was expected')
  return parsed
}
const p = (price: number): number => Math.round(price * 10_000)
const utc = (day: number, clock: string): number => {
  const [h, m, s] = clock.split(':').map(Number) as [number, number, number]
  return Date.UTC(2026, 10, day, h, m, s)
}

/** The eight trades of the day, worked out by hand (README.md): [direction, size, leader in, copies in, in at, out, out at, leader cents, copies cents, exit by, stop, target]. */
const DAY: Array<['long' | 'short', number, number, number, string, number, string, number, number, 'stop' | 'target', number | null, number]> = [
  ['long', 5, 6902, 6902, '14:35:40', 6912, '14:41:15', 25000, 25000, 'target', 6898, 6912],
  ['short', 5, 6915.5, 6915.25, '14:44:02', 6913, '14:47:30', 6250, 5625, 'stop', null, 6905.5],
  ['long', 5, 6909.75, 6909.75, '14:50:20', 6906.5, '14:52:05', -8125, -8125, 'stop', 6906.75, 6917.75],
  ['short', 5, 6904, 6904, '14:55:30', 6907, '14:58:10', -7500, -7500, 'stop', 6907, 6896],
  ['long', 5, 6908, 6908, '15:05:39', 6908, '15:09:44', 0, 0, 'stop', null, 6920],
  ['long', 6, 6911, 6910.875, '15:20:05', 6913.5, '15:31:40', 7500, 7875, 'stop', null, 6925],
  ['short', 5, 6914.25, 6914.25, '15:39:03', 6916.75, '15:40:12', -6250, -6250, 'stop', 6916.75, 6906.25],
  ['short', 7, 6918, 6918, '15:50:46', 6915.5, '15:52:20', 8750, 8750, 'stop', null, 6908]
]
const LEADER_DAY = 25625
const COPY_DAY = 25375

/** One account's trades against the table: every price, moment and cent. */
function expectDay(trades: readonly FileTrade[], account: string, day: number): void {
  const own = trades.filter((trade) => trade.account === account)
  expect(own).toHaveLength(8)
  const lead = account === A1
  DAY.forEach(([direction, qty, leaderIn, copyIn, inAt, out, outAt, leaderCents, copyCents, exitBy, stop, target], index) => {
    const trade = own[index]!
    const label = `${account} trade ${index + 1}`
    expect(trade.direction, label).toBe(direction)
    expect(trade.qty, label).toBe(qty)
    expect(trade.entry, label).toBe(p(lead ? leaderIn : copyIn))
    expect(trade.exit, label).toBe(p(out))
    expect(trade.grossCents, label).toBe(lead ? leaderCents : copyCents)
    expect(trade.feesCents, label).toBeNull()
    expect(trade.exitBy, label).toBe(exitBy)
    expect(trade.stop, label).toBe(stop === null ? null : p(stop))
    expect(trade.target, label).toBe(p(target))
    expect(trade.warnings, label).toEqual([])
    expect(trade.contract).toBe('MESZ6')
    expect(trade.instrument).toBe('MES')
    expect(trade.source).toBe('tradesyncer')
    // The moments are the account's own: a copy can fill a second after the leader, or leave a second before it.
    const late = (index === 5 && !lead) || (index === 7 && account === A3) ? 1000 : 0
    expect(trade.tIn, label).toBe(utc(day, inAt) + late)
    expect(trade.tOut, label).toBe(utc(day, outAt) - (index === 6 && !lead ? 1000 : 0))
  })
  expect(own.reduce((sum, trade) => sum + trade.grossCents!, 0)).toBe(lead ? LEADER_DAY : COPY_DAY)
}

function journal(patch: (config: JournalConfig) => void = () => {}): JournalConfig {
  const config = defaultJournalConfig()
  config.profile.timeZone = ZONE
  patch(config)
  return config
}
/** His four accounts already in the journal, each claiming its platform name. */
function withAccounts(config: JournalConfig): void {
  config.accounts = ALL.map((name, index) => ({ id: `acc-${index + 1}`, name: `Eval ${index + 1}`, firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false, platformIds: [name] }))
}
function options(more: Partial<PlanOptions> = {}): PlanOptions {
  let n = 0
  return { now: NOW, newId: () => `new-${++n}`, ...more }
}
let nextEntry = 0
/** What the window does with a plan: new entries are stored, changed ones replaced. */
function applied(entries: readonly Entry[], plan: ImportPlan): Entry[] {
  const next = [...entries]
  for (const item of plan.entries) {
    if (item.entryId === null) next.push({ id: `entry-${++nextEntry}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data: item.data })
    else next[next.findIndex((entry) => entry.id === item.entryId)] = { ...next.find((entry) => entry.id === item.entryId)!, data: item.data }
  }
  return next
}
const legLine = (plan: ImportPlan, index: number): string[] => plan.entries[index]!.data.legs.map((leg) => `${leg.accountId ?? `unnamed×${leg.unnamed?.count}`} ${leg.contracts} ${leg.netCents} ${leg.netFrom} ${leg.feesCents}`)

// ---------------------------------------------------------------- the rows

describe('the rows of the file', () => {
  const file = read('day-four-accounts.csv')

  it('reads every row as an order and every fill as a fill', () => {
    expect(file).toMatchObject({ kind: 'orders', source: 'tradesyncer', name: 'day-four-accounts.csv', rows: 96, skipped: 0, zoned: false, completeFrom: null, warnings: [], pairs: [] })
    expect(file.cut ?? null).toBeNull()
    expect([...file.accounts].sort()).toEqual(ALL)
    expect(file.orders).toHaveLength(96)
    // Eight trades on four accounts: an entry and an exit each.
    expect(file.fills).toHaveLength(64)
    expect(file.fills.every((fill) => fill.feeCents === null && fill.fillId === null && fill.orderId !== null)).toBe(true)
  })

  it('long buys and short sells; times are UTC; a canceled order has no fill', () => {
    const entry = file.orders.find((order) => order.id === '100000000001')!
    expect(entry).toMatchObject({ account: A1, contract: 'MESZ6', side: 'buy', type: 'limit', qty: 5, limit: p(6902), stop: null, status: 'filled', filledQty: 5, avgFill: p(6902), leaderId: null, entryId: null })
    expect(entry.placedAt).toBe(utc(18, '14:35:10'))
    expect(entry.filledAt).toBe(utc(18, '14:35:40'))
    const stop = file.orders.find((order) => order.id === '100000000003')!
    expect(stop).toMatchObject({ side: 'sell', type: 'stop', stop: p(6898), limit: null, status: 'canceled', filledQty: 0, avgFill: null, filledAt: null, entryId: '100000000001' })
    const target = file.orders.find((order) => order.id === '100000000002')!
    expect(target).toMatchObject({ side: 'sell', type: 'limit', limit: p(6912), status: 'filled', filledQty: 5, avgFill: p(6912), entryId: '100000000001' })
  })

  it('a stop’s level is stopPrice, whatever price holds', () => {
    const stops = file.orders.filter((order) => order.type === 'stop' && order.avgFill === p(6906.5))
    expect(stops).toHaveLength(4)
    expect(stops.every((order) => order.stop === p(6906.75) && order.limit === null)).toBe(true)
  })

  it('a price finer than the tick is exact, and a filled order is its whole quantity whatever fillSize says', () => {
    const fine = file.orders.filter((order) => order.avgFill === p(6910.875))
    expect(fine.map((order) => order.account).sort()).toEqual([A2, A3, A4])
    expect(fine.every((order) => order.avgFill === 69_108_750 && order.filledQty === 6 && order.qty === 6)).toBe(true)
    expect(file.fills.filter((fill) => fill.price === 69_108_750).every((fill) => fill.qty === 6)).toBe(true)
  })

  it('links every stop and target to its entry, on the leader (placed together) and on the copies (placed at the fill)', () => {
    for (const account of ALL) {
      const own = file.orders.filter((order) => order.account === account)
      const entries = own.filter((order) => order.entryId === null)
      expect(entries, account).toHaveLength(8)
      expect(entries.every((order) => order.type !== 'stop' && order.status === 'filled')).toBe(true)
      for (const entry of entries) {
        const legs = own.filter((order) => order.entryId === entry.id)
        expect(legs.map((order) => order.type).sort(), `${account} ${entry.id}`).toEqual(['limit', 'stop'])
        expect(legs.every((order) => order.side !== entry.side && order.qty === entry.qty)).toBe(true)
      }
    }
  })

  it('names the leader’s order on a copy, and keeps an empty one empty', () => {
    const copies = file.orders.filter((order) => order.account !== A1)
    expect(copies.filter((order) => order.leaderId === null)).toHaveLength(2)
    expect(file.orders.filter((order) => order.account === A1).every((order) => order.leaderId === null)).toBe(true)
  })

  it('finds its columns by name: any order, unknown columns ignored, a BOM and a last line break taken', () => {
    const lines = text('day-four-accounts.csv').split('\r\n').map((line) => line.split(','))
    const order = lines[0]!.map((_, index) => index).reverse()
    const shuffled = lines.map((cells, row) => [...order.map((index) => cells[index]!), row === 0 ? 'somethingNew' : 'x']).map((cells) => cells.join(',')).join('\n')
    const again = parse(`﻿${shuffled}\n`, 'day-four-accounts.csv') as ParsedFile
    expect(again.orders).toEqual(file.orders)
    expect(again.fills).toEqual(file.fills)
    expect(again.warnings).toEqual([])
  })

  it('knows its own header from a first line', () => {
    expect(looksLikeExport(text('day-four-accounts.csv').split('\r\n')[0]!)).toBe(true)
    expect(looksLikeExport(text('day-four-accounts.csv'))).toBe(true)
    expect(looksLikeExport('orderId,Account,Contract,B/S,Qty,Status,Fill Time,Avg Fill Price')).toBe(false)
    expect(looksLikeExport(text('missing-columns.csv').split('\r\n')[0]!)).toBe(false)
    expect(looksLikeExport('<!doctype html>')).toBe(false)
    expect(looksLikeExport('')).toBe(false)
  })
})

// ---------------------------------------------------------------- what cannot be read

describe('what cannot be read is refused or named, never guessed', () => {
  it('a needed column missing: the failure names it', () => {
    const failure = failed(text('missing-columns.csv'))
    expect(failure.error).toBe('unknown-columns')
    expect(failure.missing).toEqual(['accountName', 'fillPrice'])
    expect(failure.header.startsWith('id,account,leaderOrderId,contract,symbol')).toBe(true)
  })

  it('not a CSV at all, nothing at all, far too much', () => {
    expect(failed(text('not-a-csv.csv'))).toEqual({ error: 'not-csv', header: '<!doctype html>' })
    expect(failed('').error).toBe('empty')
    expect(failed(' \r\n\n').error).toBe('empty')
    expect(failed('PK\u0003\u0004\u0000\u0000binary,stuff').error).toBe('not-csv')
    expect(failed('just one sentence').error).toBe('not-csv')
    expect(failed('Account,Date,Amount\nA,2026-11-18,5').error).toBe('unknown-columns')
    expect(failed(`id,accountName\n${'1,APEX-000000-01\n'.repeat(520_000)}`).error).toBe('too-large')
  })

  it('a status other than Filled and Canceled is read as not filled, counted and named', () => {
    const file = read('unknown-status.csv')
    expect(file.rows).toBe(5)
    expect(file.orders.map((order) => order.status).sort()).toEqual(['canceled', 'filled', 'filled', 'rejected', 'working'])
    expect(file.fills).toHaveLength(2)
    expect(file.warnings).toEqual(['2 orders have a status other than Filled or Canceled (Rejected and Working) and were read as not filled.'])
    const trades = buildTrades([file])
    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({ direction: 'long', qty: 5, grossCents: 25000, exitBy: 'target', stop: p(6898) })
    expect(file.completeFrom).toBeNull()
  })

  const header = 'id,accountName,leaderOrderId,symbol,side,type,price,stopPrice,status,quantity,openTime,fillTime,fillPrice,fillSize'
  const row = (id: string, side: string, type: string, price: string, stopPrice: string, status: string, qty: string, open: string, fillTime: string, fillPrice: string, fillSize: string, account: string = A1): string =>
    [id, account, '', 'MESZ6', side, type, price, stopPrice, status, qty, open && `2026-11-18 ${open}`, fillTime && `2026-11-18 ${fillTime}`, fillPrice, fillSize].join(',')
  const small = (...rows: string[]): ParsedFile => parse([header, ...rows].join('\n')) as ParsedFile

  it('a row it cannot read exactly is left out and said: a price finer than it holds, a fill with no time, a side it does not know', () => {
    const file = small(
      row('1', 'long', 'market', '6900', '0', 'Filled', '2', '15:00:00', '15:00:00', '6900', '2'),
      row('2', 'short', 'limit', '6910', '0', 'Filled', '2', '15:00:00', '15:04:00', '6910', '2'),
      row('3', 'short', 'stop', '6895', '6895', 'Canceled', '2', '15:00:00', '', '0', '0'),
      row('4', 'long', 'limit', '6900.12345', '0', 'Canceled', '2', '15:10:00', '', '0', '0'),
      row('5', 'long', 'market', '6901', '0', 'Filled', '2', '15:11:00', '', '6901', '2'),
      row('6', 'both', 'market', '6901', '0', 'Filled', '2', '15:12:00', '15:12:00', '6901', '2'),
      row('7', 'long', 'market', '6901', '0', 'Filled', 'two', '15:13:00', '15:13:00', '6901', '2'),
      row('1', 'long', 'market', '6900', '0', 'Filled', '2', '15:00:00', '15:00:00', '6900', '2')
    )
    expect(file.rows).toBe(8)
    expect(file.skipped).toBe(4)
    expect(file.orders.map((order) => order.id)).toEqual(['1', '2', '3'])
    expect(file.warnings).toEqual([
      '4 rows could not be read and were left out: row 5 (a price that cannot be read exactly), row 6 (filled, with no fill price or time), row 7 (side “both”), row 8 (quantity “two”).',
      '1 order is in the file twice and was counted once.',
      `${A1}: 3 filled orders (row 6, row 7 and row 8) could not be read, so its MES trades that were open at 9:11 or came later are left out: without them their money would be wrong.`
    ])
    // The trade that was over before them is untouched.
    expect(buildTrades([file]).map((trade) => trade.grossCents)).toEqual([10000])
  })

  it('a canceled order with a fill size filled that much', () => {
    const file = small(
      row('1', 'long', 'limit', '6900', '0', 'Canceled', '4', '15:00:00', '15:00:30', '6900', '3'),
      row('2', 'short', 'limit', '6910', '0', 'Canceled', '4', '15:00:00', '', '0', '0'),
      row('3', 'short', 'stop', '6896', '6896', 'Canceled', '4', '15:00:00', '', '0', '0'),
      row('4', 'short', 'market', '6904', '0', 'Filled', '3', '15:06:00', '15:06:00', '6904', '3')
    )
    expect(file.fills.map((fill) => `${fill.side} ${fill.qty} ${fill.price / 10_000}`)).toEqual(['buy 3 6900', 'sell 3 6904'])
    const [trade] = buildTrades([file])
    // 3 contracts, 4.00 points, $5 a point; closed by hand, with the stop he had.
    expect(trade).toMatchObject({ direction: 'long', qty: 3, grossCents: 6000, exitBy: 'market', stop: p(6896), target: p(6910) })
  })

  it('an entry and its stop filled in the same second are read in that order', () => {
    const file = small(
      row('9', 'short', 'stop', '6898', '6898', 'Filled', '2', '15:00:00', '15:00:00', '6898', '2'),
      row('8', 'short', 'limit', '6910', '0', 'Canceled', '2', '15:00:00', '', '0', '0'),
      row('7', 'long', 'market', '6900', '0', 'Filled', '2', '15:00:00', '15:00:00', '6900', '2')
    )
    const trades = buildTrades([file])
    expect(trades).toHaveLength(1)
    expect(trades[0]).toMatchObject({ direction: 'long', grossCents: -2000, exitBy: 'stop', stop: p(6898), warnings: [] })
    expect(file.completeFrom).toBeNull()
  })

  it('a trade still open when he exported has no exit and no money, and is not taken for a cut-off start', () => {
    const file = small(
      row('1', 'long', 'market', '6900', '0', 'Filled', '2', '15:00:00', '15:00:00', '6900', '2'),
      row('2', 'short', 'limit', '6910', '0', 'Working', '2', '15:00:00', '', '0', '0'),
      row('3', 'short', 'stop', '6895', '6895', 'Working', '2', '15:00:00', '', '0', '0')
    )
    expect(file.completeFrom).toBeNull()
    expect(file.warnings).toEqual(['2 orders have a status other than Filled or Canceled (Working × 2) and were read as not filled.'])
    expect(buildTrades([file])).toMatchObject([{ direction: 'long', tOut: null, exit: null, grossCents: null }])
  })

  it('orders that fit no reading are said so, per account', () => {
    // Two entries with their brackets, and the second entry is on the other side while the first is still held.
    const file = small(
      row('1', 'long', 'market', '6900', '0', 'Filled', '2', '15:00:00', '15:00:00', '6900', '2'),
      row('2', 'short', 'stop', '6895', '6895', 'Canceled', '2', '15:00:00', '', '0', '0'),
      row('3', 'short', 'market', '6902', '0', 'Filled', '2', '15:05:00', '15:05:00', '6902', '2'),
      row('4', 'long', 'stop', '6906', '6906', 'Filled', '2', '15:05:00', '15:07:00', '6906', '2')
    )
    expect(file.warnings).toEqual([`${A1}: its orders around 9:05 do not fit together as entries and exits. Check this account's trades against the platform.`])
    expect(file.completeFrom).toBeNull()
  })
})

// ---------------------------------------------------------------- trades

describe('the trades of a day on four accounts', () => {
  const file = read('day-four-accounts.csv')
  const trades = buildTrades([file])

  it('every account’s eight trades are exact from its own fills', () => {
    expect(trades).toHaveLength(32)
    for (const account of ALL) expectDay(trades, account, 18)
    // The day on all four accounts: +$256.25 and three times +$253.75.
    expect(trades.reduce((sum, trade) => sum + trade.grossCents!, 0)).toBe(101_750)
  })

  it('the account the others copy is the leader, also where a copy’s row does not name it', () => {
    expect(trades.filter((trade) => trade.leader).map((trade) => trade.account)).toEqual(Array(8).fill(A1))
    expect(trades.filter((trade) => trade.account !== A1).every((trade) => trade.leader === undefined)).toBe(true)
  })

  it('a stop on the wrong side of the entry was moved: it is the exit, not his risk', () => {
    const stopless = trades.filter((trade) => trade.account === A1 && trade.stop === null)
    expect(stopless.map((trade) => trade.exitBy)).toEqual(['stop', 'stop', 'stop', 'stop'])
    // On a copy filled a tick away the same level is judged against the copy's own entry.
    expect(trades.filter((trade) => trade.account === A2 && trade.stop === null)).toHaveLength(4)
  })

  it('keys are the account, the root, the direction and the opening second', () => {
    expect(trades.find((trade) => trade.account === A1)!.key).toBe(`${A1}|MES|long|2026-11-18T14:35:40Z`)
    expect(trades.filter((trade) => trade.account === A3)[7]!.key).toBe(`${A3}|MES|short|2026-11-18T15:50:47Z`)
    expect(new Set(trades.map((trade) => trade.key)).size).toBe(32)
  })

  it('the leader alone gives the same eight trades, with no leader named', () => {
    const alone = read('leader-alone.csv')
    expect(alone).toMatchObject({ rows: 24, accounts: [A1], completeFrom: null, warnings: [] })
    const own = buildTrades([alone])
    expectDay(own, A1, 18)
    expect(own.every((trade) => trade.leader === undefined)).toBe(true)
    expect(own.map((trade) => trade.key)).toEqual(trades.filter((trade) => trade.account === A1).map((trade) => trade.key))
  })
})

// ---------------------------------------------------------------- a file that starts in the middle of a trade

describe('a file that starts in the middle of a trade', () => {
  const file = read('page-1-of-2.csv')

  it('read naively, the cut-off exits open a position and every trade after comes out wrong', () => {
    const naive: FileFill[] = file.orders
      .filter((order) => order.filledQty > 0)
      .map((order) => ({ t: order.filledAt!, account: order.account, contract: order.contract, side: order.side, qty: order.filledQty, price: order.avgFill!, fillId: null, orderId: order.id, feeCents: null }))
    const wrong = tradesOf(naive).filter((trade) => trade.account === A2)
    expect(wrong[0]).toMatchObject({ direction: 'short', tIn: utc(19, '14:31:55') })
    expect(wrong.some((trade) => trade.tOut === null)).toBe(true)
  })

  it('leaves the orphan exits out, says from when the file is whole, and names the page of 100', () => {
    expect(file.rows).toBe(100)
    expect(file.orders).toHaveLength(100)
    expect(file.completeFrom).toBe(utc(19, '14:35:10'))
    // Three copies' filled stops and the canceled target of one of them; the leader's rows of that trade are not in the file.
    const left = file.orders.filter((order) => file.cut!.orders.includes(order.id))
    expect(left.map((order) => `${order.account} ${order.type} ${order.status}`).sort()).toEqual([`${A2} limit canceled`, `${A2} stop filled`, `${A3} stop filled`, `${A4} stop filled`])
    expect(left.every((order) => order.entryId === null)).toBe(true)
    expect(file.fills).toHaveLength(64)
    expect(file.fills.some((fill) => file.cut!.orders.includes(fill.orderId!))).toBe(false)
    expect(file.fills.every((fill) => fill.t >= file.completeFrom!)).toBe(true)
    expect(file.warnings).toEqual([
      'This file starts in the middle of a trade. It is complete from 8:35 on: the orders before that are missing, and 4 orders that ended an earlier trade were left out. It has exactly 100 orders, where a Tradesyncer export can stop: export the earlier orders too and drop them here with this one.'
    ])
    expect(file.cut!.warning).toBe(file.warnings[0])
  })

  it('the eight trades after it are whole and the right way round on every account, flat at the end', () => {
    const trades = buildTrades([file])
    expect(trades).toHaveLength(32)
    for (const account of ALL) expectDay(trades, account, 19)
    expect(trades.every((trade) => trade.tOut !== null && trade.tIn >= file.completeFrom!)).toBe(true)
  })

  it('wherever the export ends, a trade it gives is a trade of the whole day: never one made from a cut-off exit', () => {
    for (const name of ['day-four-accounts.csv', 'page-1-of-2.csv']) {
      const lines = text(name).split('\r\n')
      const truth = new Map(buildTrades([read(name)]).map((trade) => [trade.key, trade]))
      for (let rows = 1; rows < lines.length; rows++) {
        const cut = parse(lines.slice(0, rows + 1).join('\r\n')) as ParsedFile
        expect(cut.rows).toBe(rows)
        for (const trade of buildTrades([cut])) {
          const whole = truth.get(trade.key)
          expect(whole, `${name} cut to ${rows} rows: ${trade.key}`).toBeDefined()
          expect([trade.direction, trade.qty, trade.entry, trade.exit, trade.tOut, trade.grossCents], `${name} cut to ${rows} rows: ${trade.key}`).toEqual([whole!.direction, whole!.qty, whole!.entry, whole!.exit, whole!.tOut, whole!.grossCents])
        }
        // The only thing a cut file ever says is that it is cut.
        expect(cut.warnings.filter((warning) => !warning.startsWith('This file starts in the middle of a trade.') && !warning.startsWith('This file has exactly 100 orders'))).toEqual([])
      }
    }
  })

  it('without a full page the warning does not blame the page', () => {
    // The newest trade's 12 rows taken away: 88 rows.
    const lines = text('page-1-of-2.csv').split('\r\n')
    const shorter = parse([lines[0]!, ...lines.slice(13)].join('\r\n')) as ParsedFile
    expect(shorter.rows).toBe(88)
    expect(shorter.completeFrom).toBe(utc(19, '14:35:10'))
    expect(shorter.warnings).toEqual(['This file starts in the middle of a trade. It is complete from 8:35 on: the orders before that are missing, and 4 orders that ended an earlier trade were left out. Export the earlier orders too if those trades should be in the journal.'])
    expect(buildTrades([shorter])).toHaveLength(28)
  })

  it('a full page that ends between two trades is whole as far as it shows, and still says it may not be the whole day', () => {
    const lines = text('day-four-accounts.csv').split('\r\n')
    // Four orders that never filled and belong to nothing (a limit he placed and took back).
    const extra = [1, 2, 3, 4].map((n) => `90000000000${n},10000001,,MES,MESZ6,long,limit,6890,0,Canceled,3,USD,5,2026-11-18 16:3${n}:00,,2026-11-18 16:3${n}:30,,0,0,0,,00000000-0000-4000-8000-000000000001,Demo,${A1}`)
    const full = parse([lines[0]!, ...extra, ...lines.slice(1)].join('\r\n')) as ParsedFile
    expect(full.rows).toBe(100)
    expect(full.completeFrom).toBeNull()
    expect(full.warnings).toEqual(['This file has exactly 100 orders, where a Tradesyncer export can stop: if the day had more, export the earlier orders too and drop them here with this one.'])
    expect(buildTrades([full])).toHaveLength(32)
  })

  it('a plain first order is never left out only because the account then ends flat: read from flat, or on a full page not at all', () => {
    const header = 'id,accountName,symbol,side,type,price,stopPrice,status,quantity,openTime,fillTime,fillPrice,fillSize'
    const day = (clock: string): string => `2026-11-18 ${clock}`
    const rows = [
      // A plain sell, then a short with its bracket: the end of an earlier long, or a short he added to and is still in.
      ['1', A1, 'MESZ6', 'short', 'market', '6901', '0', 'Filled', '2', day('15:00:00'), day('15:00:00'), '6901', '2'],
      ['2', A1, 'MESZ6', 'short', 'market', '6905', '0', 'Filled', '2', day('15:10:00'), day('15:10:00'), '6905', '2'],
      ['3', A1, 'MESZ6', 'long', 'stop', '6908', '6908', 'Filled', '2', day('15:10:00'), day('15:12:00'), '6908', '2'],
      ['4', A1, 'MESZ6', 'long', 'limit', '6895', '0', 'Canceled', '2', day('15:10:00'), '', '0', '0']
    ]
    const whole = parse([header, ...rows.map((cells) => cells.join(','))].join('\n')) as ParsedFile
    expect(whole).toMatchObject({ cut: null, completeFrom: null, warnings: [] })
    expect(buildTrades([whole])).toMatchObject([{ direction: 'short', qty: 4, tOut: null, grossCents: null }])

    const idle = Array.from({ length: 96 }, (_, n) => [String(100 + n), A1, 'MESZ6', 'long', 'limit', '6800', '0', 'Canceled', '1', day('16:00:00'), '', '0', '0'])
    const page = parse([header, ...[...rows, ...idle].map((cells) => cells.join(','))].join('\n')) as ParsedFile
    expect(page.rows).toBe(100)
    expect(page.unclear).toEqual([A1])
    expect(page.warnings).toEqual([`${A1}: the file does not show whether it was in a trade when the file starts, so its trades are left out. Export the earlier orders too and drop them here with this one.`])
    expect(buildTrades([page])).toEqual([])
  })
})

// ---------------------------------------------------------------- pages

describe('two pages of one day', () => {
  const one = read('page-1-of-2.csv')
  const two = read('page-2-of-2.csv')

  it('the older page alone is whole', () => {
    expect(two).toMatchObject({ rows: 24, completeFrom: null, warnings: [] })
    expect(buildTrades([two]).map((trade) => trade.grossCents)).toEqual([-7500, -7500, -7500, -7500, 8125, 8125, 8125, 8125])
  })

  it('together they are one export: an order on both counts once, the cut-off trade is whole again', () => {
    for (const given of [[one, two], [two, one]]) {
      const [joined, ...rest] = joinPages(given)
      expect(rest).toEqual([])
      expect(joined!.orders).toHaveLength(120)
      expect(new Set(joined!.orders.map((order) => order.id)).size).toBe(120)
      expect(joined!.rows).toBe(124)
      expect(joined!.completeFrom).toBeNull()
      expect(joined!.cut).toBeNull()
      expect(joined!.warnings).toEqual([])
      expect(joined!.fills).toHaveLength(80)

      const trades = buildTrades(given)
      expect(trades).toHaveLength(40)
      for (const account of ALL) {
        const own = trades.filter((trade) => trade.account === account)
        expect(own.slice(0, 2).map((trade) => [trade.direction, trade.entry, trade.exit, trade.grossCents, trade.stop, trade.target])).toEqual([
          ['short', p(6897), p(6900), -7500, p(6900), p(6889)],
          ['long', p(6899.75), p(6903), 8125, null, p(6905.25)]
        ])
        expectDay(own.slice(2), account, 19)
        // -$75.00 + $81.25 on top of the eight.
        expect(own.reduce((sum, trade) => sum + trade.grossCents!, 0)).toBe((account === A1 ? LEADER_DAY : COPY_DAY) + 625)
      }
    }
  })

  it('the same page given twice counts once', () => {
    expect(buildTrades([one, read('page-1-of-2.csv')])).toEqual(buildTrades([one]))
    const plan = planImport([one, one], { entries: [], config: journal(withAccounts) }, options())
    expect(plan.counts.new).toBe(8)
    expect(plan.completeFrom).toBe(utc(19, '14:35:10'))
    expect(plan.warnings.filter((warning) => warning.includes('middle of a trade'))).toHaveLength(1)
  })

  it('the plan of both pages is ten entries and no warning', () => {
    const plan = planImport([one, two], { entries: [], config: journal(withAccounts) }, options())
    expect(plan.counts).toEqual({ new: 10, fills: 0, joins: 0, refresh: 0, same: 0 })
    expect(plan.warnings).toEqual([])
    expect(plan.completeFrom).toBeNull()
    expect(plan.totals.map((total) => [total.account, total.trades, total.grossCents])).toEqual(expect.arrayContaining([[A1, 10, 26250], [A2, 10, 26000], [A3, 10, 26000], [A4, 10, 26000]]))
  })
})

// ---------------------------------------------------------------- the plan

describe('importing the day', () => {
  const file = read('day-four-accounts.csv')

  it('accounts the journal does not know come back unnamed, never dropped: one leg each', () => {
    const plan = planImport([file], { entries: [], config: journal() }, options())
    expect(plan.accounts.map((account) => [account.name, account.accountId, account.trades]).sort()).toEqual(ALL.map((name) => [name, null, 8]))
    expect(plan.counts).toEqual({ new: 8, fills: 0, joins: 0, refresh: 0, same: 0 })
    expect(legLine(plan, 1)).toEqual(['unnamed×1 5 6250 file null', 'unnamed×1 5 5625 file null', 'unnamed×1 5 5625 file null', 'unnamed×1 5 5625 file null'])
  })

  it('four new accounts at once: one entry per trade, a leg per account, each exact, the entry’s own numbers the leader’s', () => {
    const config = journal()
    const first = planImport([file], { entries: [], config }, options())
    const accounts = newAccountsFor(first.accounts.map((account) => account.name), config, { newId: (() => { let n = 0; return () => `acc-${++n}` })(), firm: 'Apex' })
    expect(accounts.map((account) => [account.name, account.kind, account.firm, account.platformIds])).toEqual(first.accounts.map((account) => [account.name, 'evaluation', 'Apex', [account.name]]))
    expect(new Set(accounts.map((account) => account.color)).size).toBe(4)
    const idOf = (name: string): string => accounts.find((account) => account.name === name)!.id

    const plan = planImport([file], { entries: [], config }, options({ accounts }))
    expect(plan.accounts.map((account) => [account.name, account.accountId, account.trades]).sort()).toEqual(ALL.map((name) => [name, idOf(name), 8]))
    expect(plan.counts).toEqual({ new: 8, fills: 0, joins: 0, refresh: 0, same: 0 })
    expect(plan.days).toEqual(['2026-11-18'])
    expect(plan.warnings).toEqual([])
    expect(plan.completeFrom).toBeNull()

    DAY.forEach(([direction, qty, leaderIn, , inAt, out, outAt, leaderCents, copyCents, , stop, target], index) => {
      const item = plan.entries[index]!
      const data = item.data
      const label = `trade ${index + 1}`
      expect(item.action).toBe('new')
      expect(item.trades).toHaveLength(4)
      // The leader's numbers, on his clock (Chicago is six hours behind UTC that day).
      const minutes = (clock: string): number => (Number(clock.slice(0, 2)) - 6) * 60 + Number(clock.slice(3, 5))
      expect(data, label).toMatchObject({
        kind: 'trade', draft: false, day: '2026-11-18', instrument: 'MES', direction, contracts: qty,
        entryPrice: Math.round(leaderIn * 100), exitPrice: Math.round(out * 100), entryMin: minutes(inAt), exitMin: minutes(outAt),
        stopPrice: stop === null ? null : Math.round(stop * 100), targetPrice: Math.round(target * 100), stopDistance: null, origins: {}
      })
      expect(data.imported, label).toMatchObject({ source: 'tradesyncer', contract: 'MESZ6', tIn: utc(18, inAt), tOut: utc(18, outAt) })
      expect(data.imported!.trades[0]!.account).toBe(A1)
      expect(data.imported!.trades.map((trade) => trade.account).sort()).toEqual(ALL)
      // A leg per account, the leader's first, each with what its own fills made.
      expect(data.legs.map((leg) => leg.accountId).sort(), label).toEqual(accounts.map((account) => account.id).sort())
      expect(data.legs[0]!.accountId).toBe(idOf(A1))
      for (const leg of data.legs) {
        expect(leg, label).toMatchObject({ unnamed: null, contracts: qty, status: 'taken', netCents: leg.accountId === idOf(A1) ? leaderCents : copyCents, netFrom: 'file', feesCents: null })
        expect(leg.origin).toBeUndefined()
      }
      expect(item.line, label).toMatchObject({ market: 'MES', direction, qty, entry: Math.round(leaderIn * 100), exit: Math.round(out * 100), grossCents: leaderCents + 3 * copyCents, note: 'New' })
    })
    expect(plan.totals.map((total) => [total.account, total.trades, total.grossCents, total.feesCents, total.feesFrom, total.wins, total.losses]).sort()).toEqual([
      [A1, 8, LEADER_DAY, null, null, 4, 3],
      [A2, 8, COPY_DAY, null, null, 4, 3],
      [A3, 8, COPY_DAY, null, null, 4, 3],
      [A4, 8, COPY_DAY, null, null, 4, 3]
    ])
  })

  it('importing it twice changes nothing: every trade is already here', () => {
    const config = journal(withAccounts)
    const first = planImport([file], { entries: [], config }, options())
    const stored = applied([], first)
    const again = planImport([file], { entries: stored, config }, options({ now: NOW + 60_000 }))
    expect(again.counts).toEqual({ new: 0, fills: 0, joins: 0, refresh: 0, same: 8 })
    expect(again.entries.every((item) => item.data === item.before && item.line.note === 'Already here')).toBe(true)
  })

  it('the leader alone with a copy group gives worked-out legs; the whole file then makes each exact', () => {
    const config = journal((own) => {
      withAccounts(own)
      own.groups = [{ id: 'copy', name: 'Copier', members: own.accounts.map((account) => ({ accountId: account.id, contracts: null })) }]
      own.importing = { copyTo: 'copy', zone: null, chartOffsets: [], dismissed: [] }
    })
    const alone = planImport([read('leader-alone.csv')], { entries: [], config }, options())
    expect(alone.counts.new).toBe(8)
    // The leader's own leg from its file; the three copies by size, their money left to be worked out.
    expect(legLine(alone, 1)).toEqual(['acc-1 5 6250 file null', 'acc-2 5 null null null', 'acc-3 5 null null null', 'acc-4 5 null null null'])
    expect(legLine(alone, 5)).toEqual(['acc-1 6 7500 file null', 'acc-2 6 null null null', 'acc-3 6 null null null', 'acc-4 6 null null null'])
    expect(alone.entries[1]!.data.imported).toMatchObject({ source: 'tradesyncer', trades: [{ account: A1 }] })

    const stored = applied([], alone)
    const whole = planImport([file], { entries: stored, config }, options({ now: NOW + 60_000 }))
    expect(whole.counts).toEqual({ new: 0, fills: 0, joins: 8, refresh: 0, same: 0 })
    expect(whole.entries.map((item) => item.entryId)).toEqual(stored.map((entry) => entry.id))
    expect(legLine(whole, 1)).toEqual(['acc-1 5 6250 file null', 'acc-2 5 5625 file null', 'acc-3 5 5625 file null', 'acc-4 5 5625 file null'])
    expect(legLine(whole, 5)).toEqual(['acc-1 6 7500 file null', 'acc-2 6 7875 file null', 'acc-3 6 7875 file null', 'acc-4 6 7875 file null'])
    // The legs keep their ids (pictures and notes hang on the entry, not on a new one).
    expect(whole.entries[1]!.data.legs.map((leg) => leg.id)).toEqual(alone.entries[1]!.data.legs.map((leg) => leg.id))
    expect(whole.entries[1]!.data.entryPrice).toBe(691550)
    expect(whole.entries[1]!.line.note).toBe('Adds Eval 2 and Eval 3 and Eval 4’s numbers')
    const done = applied(stored, whole)
    expect(planImport([file], { entries: done, config }, options()).counts.same).toBe(8)
  })

  it('copies imported before their leader: the leader’s file then gives the entry its numbers', () => {
    const config = journal(withAccounts)
    const lines = text('day-four-accounts.csv').split('\r\n')
    const copiesOnly = parse([lines[0]!, ...lines.slice(1).filter((line) => !line.endsWith(A1))].join('\r\n')) as ParsedFile
    expect(copiesOnly.rows).toBe(72)
    const first = planImport([copiesOnly], { entries: [], config }, options())
    expect(first.counts.new).toBe(8)
    expect(first.entries[1]!.data.entryPrice).toBe(691525)
    const stored = applied([], first)
    const second = planImport([file], { entries: stored, config }, options())
    expect(second.counts).toEqual({ new: 0, fills: 0, joins: 8, refresh: 0, same: 0 })
    expect(second.entries[1]!.data.entryPrice).toBe(691550)
    expect(second.entries[1]!.data.imported!.trades[0]!.account).toBe(A1)
    expect(legLine(second, 1).sort()).toEqual(['acc-1 5 6250 file null', 'acc-2 5 5625 file null', 'acc-3 5 5625 file null', 'acc-4 5 5625 file null'])
    expect(planImport([file], { entries: applied(stored, second), config }, options()).counts.same).toBe(8)
  })

  it('an entry he typed first gets the numbers and keeps his words', () => {
    const config = journal(withAccounts)
    const his: Entry = {
      id: 'his-1', revision: 3, createdAt: NOW, updatedAt: NOW, deletedAt: null,
      data: blankData({
        day: '2026-11-18', loggedAt: NOW, entryMin: 9 * 60 + 5, instrument: 'MES', direction: 'long',
        rawText: 'long at 9:05 off the 5m fvg, moved my stop to entry too early, annoyed', setup: 'fvg-retrace',
        states: [{ id: 'frustrated', phase: null }], mistakes: [{ id: 'moved-stop' }], review: { lookedAt: NOW, takeAgain: 'yes', model: false, lesson: 'leave the stop alone' },
        origins: { entryMin: { from: 'words', key: 'entryTime:545' }, direction: { from: 'words', key: 'direction:long' } }
      })
    }
    const plan = planImport([file], { entries: [his], config }, options())
    expect(plan.counts).toEqual({ new: 7, fills: 1, joins: 0, refresh: 0, same: 0 })
    const item = plan.entries[4]!
    expect(item).toMatchObject({ action: 'fills', entryId: 'his-1' })
    expect(item.line.note).toBe('Adds numbers to your 9:05 MES long')
    // The file's numbers.
    expect(item.data).toMatchObject({ day: '2026-11-18', entryMin: 545, exitMin: 549, instrument: 'MES', direction: 'long', entryPrice: 690800, exitPrice: 690800, contracts: 5, targetPrice: 692000, stopPrice: null })
    expect(item.data.imported).toMatchObject({ source: 'tradesyncer', tIn: utc(18, '15:05:39') })
    expect(legLine(plan, 4)).toEqual(['acc-1 5 0 file null', 'acc-2 5 0 file null', 'acc-3 5 0 file null', 'acc-4 5 0 file null'])
    expect(item.data.origins).toEqual({})
    // His words.
    expect(item.data).toMatchObject({ rawText: his.data.rawText, setup: 'fvg-retrace', states: his.data.states, mistakes: his.data.mistakes, review: his.data.review })
    expect(item.before).toBe(his.data)
  })

  it('fees from his fee per side where the file has none: contracts × 2 sides, and the net is after them', () => {
    const config = journal((own) => {
      withAccounts(own)
      own.profile.feePerSide = { MES: 62 }
    })
    const plan = planImport([file], { entries: [], config }, options())
    // 5 contracts in and out at $0.62 a side: $6.20; 6: $7.44; 7: $8.68.
    expect(legLine(plan, 0)).toEqual(['acc-1 5 24380 file 620', 'acc-2 5 24380 file 620', 'acc-3 5 24380 file 620', 'acc-4 5 24380 file 620'])
    expect(legLine(plan, 4)[0]).toBe('acc-1 5 -620 file 620')
    expect(legLine(plan, 5)).toEqual(['acc-1 6 6756 file 744', 'acc-2 6 7131 file 744', 'acc-3 6 7131 file 744', 'acc-4 6 7131 file 744'])
    expect(legLine(plan, 7)[0]).toBe('acc-1 7 7882 file 868')
    // The day: 43 contracts round trip on each account, $53.32 of fees; the flat trade is a loss after them.
    expect(plan.totals.map((total) => [total.account, total.grossCents, total.feesCents, total.feesFrom, total.wins, total.losses]).sort()).toEqual([
      [A1, LEADER_DAY, 5332, 'setting', 4, 4],
      [A2, COPY_DAY, 5332, 'setting', 4, 4],
      [A3, COPY_DAY, 5332, 'setting', 4, 4],
      [A4, COPY_DAY, 5332, 'setting', 4, 4]
    ])
    // A fee set for another market only changes nothing here.
    const other = journal((own) => {
      withAccounts(own)
      own.profile.feePerSide = { NQ: 200 }
    })
    expect(legLine(planImport([file], { entries: [], config: other }, options()), 0)[0]).toBe('acc-1 5 25000 file null')
  })
})
