/**
 * Writes the synthetic Tradesyncer "Orders history" files beside it:
 *
 *   node tests/fixtures/tradesyncer/make-fixtures.mjs
 *
 * Everything in them is made up (accounts, ids, the connection, the days, the prices); only the
 * layout is the real export's: the 24 columns, newest row first, CR LF, no last line break,
 * numbers without trailing zeros and 0 where an order has no such price. README.md beside this
 * file says what each file is and what a careful reader works out from it by hand.
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const HEADER = 'id,account,leaderOrderId,contract,symbol,side,type,price,stopPrice,status,notifyType,currency,quantity,openTime,modifyTime,closingTime,fillTime,fillPrice,fillSize,ssboe,note,connectionId,connectionName,accountName'.split(',')
const ACCOUNTS = ['APEX-000000-01', 'APEX-000000-02', 'APEX-000000-03', 'APEX-000000-04']
const NUMBER = { 'APEX-000000-01': '10000001', 'APEX-000000-02': '10000002', 'APEX-000000-03': '10000003', 'APEX-000000-04': '10000004' }
const LEADER = ACCOUNTS[0]

/** "14:35:10" plus seconds. */
const plus = (clock, seconds) => {
  const [h, m, s] = clock.split(':').map(Number)
  const total = h * 3600 + m * 60 + s + seconds
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

/**
 * One copied trade as rows. `t`:
 *   side 'long' | 'short', qty, type 'limit' | 'market', placed, filled (clock times of the leader's entry),
 *   entry (the leader's fill price), stop (the level when it closed), target, out (clock time of the exit),
 *   exit 'stop' | 'target', and optionally:
 *   stopFill (the stop filled away from its level), movedStop / movedTarget (clock times he moved them),
 *   follower: { entry, fillSize, late: [accounts filled a second later], unlinked: [accounts whose entry row names no leader] },
 *   leaderOutLate (the leader's exit a second after the copies').
 */
function tradeRows(day, nextId, t, accounts = ACCOUNTS) {
  const rows = []
  const other = t.side === 'long' ? 'short' : 'long'
  const ids = {}
  for (const account of accounts) ids[account] = { entry: nextId(), target: nextId(), stop: nextId() }
  const at = (clock) => (clock ? `${day} ${clock}` : '')
  for (const account of accounts) {
    const lead = account === LEADER
    const copy = t.follower ?? {}
    const entryPrice = lead ? t.entry : copy.entry ?? t.entry
    const filled = !lead && (copy.late ?? []).includes(account) ? plus(t.filled, 1) : !lead && t.type === 'market' && t.marketLag ? plus(t.filled, 1) : t.filled
    const placed = lead || t.type === 'market' ? (lead ? t.placed : filled) : plus(t.placed, 1)
    // The leader's bracket is placed with its entry; a copy's when the copied entry fills.
    const bracketPlaced = lead ? t.placed : t.type === 'market' ? filled : t.filled
    const out = lead && t.leaderOutLate ? plus(t.out, 1) : t.out
    const linked = (kind) => (lead || !accounts.includes(LEADER) || (kind === 'entry' && (copy.unlinked ?? []).includes(account)) ? '' : ids[LEADER][kind])
    const base = { account: NUMBER[account], contract: 'MES', symbol: 'MESZ6', currency: 'USD', ssboe: 0, note: '', connectionId: '00000000-0000-4000-8000-000000000001', connectionName: 'Demo', accountName: account, quantity: t.qty }
    rows.push({
      ...base, id: ids[account].entry, leaderOrderId: linked('entry'), side: t.side, type: t.type, price: entryPrice, stopPrice: 0, status: 'Filled', notifyType: 2,
      openTime: at(placed), modifyTime: '', closingTime: at(filled), fillTime: at(filled), fillPrice: entryPrice, fillSize: lead ? t.qty : copy.fillSize ?? t.qty
    })
    const targetHit = t.exit === 'target'
    rows.push({
      ...base, id: ids[account].target, leaderOrderId: linked('target'), side: other, type: 'limit', price: t.target, stopPrice: 0, status: targetHit ? 'Filled' : 'Canceled', notifyType: targetHit ? 2 : 3,
      openTime: at(bracketPlaced), modifyTime: at(t.movedTarget), closingTime: at(out), fillTime: targetHit ? at(out) : '', fillPrice: targetHit ? t.target : 0, fillSize: targetHit ? t.qty : 0
    })
    const stopFill = t.stopFill ?? t.stop
    rows.push({
      ...base, id: ids[account].stop, leaderOrderId: linked('stop'), side: other, type: 'stop', price: targetHit ? t.stop : stopFill, stopPrice: t.stop, status: targetHit ? 'Canceled' : 'Filled', notifyType: targetHit ? 3 : 2,
      openTime: at(bracketPlaced), modifyTime: at(t.movedStop), closingTime: at(out), fillTime: targetHit ? '' : at(out), fillPrice: targetHit ? 0 : stopFill, fillSize: targetHit ? 0 : t.qty
    })
  }
  return rows
}

/** Newest first by closing time, as the export is; rows of one second keep a fixed, mixed order. */
function page(rows) {
  const mixed = rows.map((row, index) => ({ row, mix: (index * 7) % 11 }))
  mixed.sort((a, b) => (a.row.closingTime < b.row.closingTime ? 1 : a.row.closingTime > b.row.closingTime ? -1 : a.mix - b.mix || (a.row.id < b.row.id ? 1 : -1)))
  return mixed.map((item) => item.row)
}

const csv = (rows, header = HEADER) => [header.join(','), ...rows.map((row) => header.map((name) => String(row[name] ?? '')).join(','))].join('\r\n')
const write = (name, text) => writeFileSync(join(here, name), text)
const counter = (from) => {
  let next = from
  return () => String(next++)
}

/** The eight trades of a day (README.md lists what each one shows). */
const DAY_TRADES = [
  { side: 'long', qty: 5, type: 'limit', placed: '14:35:10', filled: '14:35:40', entry: 6902, stop: 6898, target: 6912, out: '14:41:15', exit: 'target' },
  { side: 'short', qty: 5, type: 'market', placed: '14:44:02', filled: '14:44:02', entry: 6915.5, follower: { entry: 6915.25 }, stop: 6913, movedStop: '14:47:21', target: 6905.5, out: '14:47:30', exit: 'stop' },
  { side: 'long', qty: 5, type: 'limit', placed: '14:50:00', filled: '14:50:20', entry: 6909.75, stop: 6906.75, stopFill: 6906.5, target: 6917.75, out: '14:52:05', exit: 'stop' },
  { side: 'short', qty: 5, type: 'limit', placed: '14:55:00', filled: '14:55:30', entry: 6904, stop: 6907, target: 6896, movedTarget: '14:56:12', out: '14:58:10', exit: 'stop' },
  { side: 'long', qty: 5, type: 'limit', placed: '15:05:36', filled: '15:05:39', entry: 6908, follower: { unlinked: ['APEX-000000-02', 'APEX-000000-04'] }, stop: 6908, movedStop: '15:07:23', target: 6920, out: '15:09:44', exit: 'stop' },
  { side: 'long', qty: 6, type: 'market', placed: '15:20:05', filled: '15:20:05', marketLag: true, entry: 6911, follower: { entry: 6910.875, fillSize: 3 }, stop: 6913.5, movedStop: '15:31:22', target: 6925, movedTarget: '15:24:10', out: '15:31:40', exit: 'stop' },
  { side: 'short', qty: 5, type: 'limit', placed: '15:38:30', filled: '15:39:03', entry: 6914.25, stop: 6916.75, target: 6906.25, out: '15:40:11', leaderOutLate: true, exit: 'stop' },
  { side: 'short', qty: 7, type: 'limit', placed: '15:50:35', filled: '15:50:46', entry: 6918, follower: { late: ['APEX-000000-03'] }, stop: 6915.5, movedStop: '15:52:13', target: 6908, movedTarget: '15:51:38', out: '15:52:20', exit: 'stop' }
]
/** Two earlier trades of the second day: the first whole on page 2, the second cut in two by the page of 100. */
const EARLIER = [
  { side: 'short', qty: 5, type: 'limit', placed: '14:20:02', filled: '14:20:10', entry: 6897, stop: 6900, target: 6889, out: '14:23:41', exit: 'stop' },
  { side: 'long', qty: 5, type: 'limit', placed: '14:30:02', filled: '14:30:26', entry: 6899.75, stop: 6903, movedStop: '14:31:44', target: 6905.25, movedTarget: '14:31:54', out: '14:31:55', exit: 'stop' }
]

// (a) one day, four accounts, eight trades, one page (96 rows).
{
  const id = counter(100000000001)
  write('day-four-accounts.csv', csv(page(DAY_TRADES.flatMap((t) => tradeRows('2026-11-18', id, t)))))
}

// (c) the same day as the leader alone exports it (24 rows): the same order ids as in (a).
{
  const id = counter(100000000001)
  write('leader-alone.csv', csv(page(DAY_TRADES.flatMap((t) => tradeRows('2026-11-18', id, t)).filter((row) => row.accountName === LEADER))))
}

// (b) and (d): another day with ten trades. Page 1 is the newest 100 rows: the eight trades and, of the trade before
// them, three copies' filled stops and one canceled target (its entries and the leader's rows are on page 2).
{
  const id = counter(200000000001)
  const earlier = EARLIER.flatMap((t) => tradeRows('2026-11-19', id, t))
  const day = DAY_TRADES.flatMap((t) => tradeRows('2026-11-19', id, t))
  const cut = earlier.slice(12)
  const tail = [
    ...cut.filter((row) => row.accountName !== LEADER && row.type === 'stop' && row.status === 'Filled'),
    cut.find((row) => row.accountName === 'APEX-000000-02' && row.type === 'limit' && row.status === 'Canceled')
  ]
  const first = page([...day, ...tail])
  if (first.length !== 100) throw new Error(`page 1 has ${first.length} rows`)
  write('page-1-of-2.csv', csv(first))
  write('page-2-of-2.csv', csv(page(earlier)))
}

// (e) statuses the reader does not know: an order still working (with nothing filled) and a rejected one, beside one whole trade.
{
  const id = counter(300000000001)
  const rows = tradeRows('2026-11-20', id, DAY_TRADES[0], [LEADER])
  const base = { ...rows[0], leaderOrderId: '', modifyTime: '', fillTime: '', fillPrice: 0, fillSize: 0, notifyType: 1 }
  rows.push({ ...base, id: id(), side: 'short', type: 'limit', price: 6930, status: 'Working', openTime: '2026-11-20 15:10:00', closingTime: '' })
  rows.push({ ...base, id: id(), side: 'long', type: 'limit', price: 6890, status: 'Rejected', openTime: '2026-11-20 15:12:00', closingTime: '2026-11-20 15:12:00' })
  write('unknown-status.csv', csv(page(rows)))
}

// (f) the leader's day without two columns the reader needs.
{
  const id = counter(100000000001)
  const rows = DAY_TRADES.flatMap((t) => tradeRows('2026-11-18', id, t, [LEADER]))
  write('missing-columns.csv', csv(page(rows), HEADER.filter((name) => name !== 'fillPrice' && name !== 'accountName')))
}

// (g) not a CSV at all: what a browser saves when the export link is opened signed out.
write('not-a-csv.csv', '<!doctype html>\n<html><head><title>Sign in</title></head>\n<body><p>Please sign in to export your orders history.</p></body></html>\n')
