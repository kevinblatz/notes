/**
 * Tradesyncer's "Orders history" export (docs/trade-journal/DAY.md 4.1): one file that holds the
 * orders of every account the copier runs, newest first. A file has been seen to stop at exactly
 * 100 rows, and others to hold more: one of exactly 100 may be cut there, any other is whole
 * unless its orders say otherwise.
 *
 * Reading it has two halves.
 *
 * The rows. Columns are found by their header names, in any order; columns this reader does not
 * know are ignored. Every row becomes a FileOrder. Times are UTC. A level (a limit, a stop) is read
 * as the exact decimal it is; one that Price4 cannot hold is never rounded: its row is left out and
 * named. A Filled order is one fill of `quantity` at `fillPrice`: the average of its pieces, to as
 * many digits as it takes (6902.527777778), read by `averageFill`, which also proves the quantity.
 * `fillSize` is not that quantity: it has been seen to hold less, the size of one piece. A Canceled order with a `fillSize` above zero filled at least that much, and says so;
 * any other status is read as not filled, counted and named in a warning.
 *
 * A filled order that cannot be read is a hole: without it everything its account does in that
 * contract afterwards would be paired wrongly and come to money that looks right. So the trade
 * open at that moment and the ones after it are left out and named, never shown with a result
 * (nor called "still open": the file has its end, only not in a form this reader can use).
 *
 * The positions (position.ts). The export is sorted by when each order was done with, so what a
 * file can hide is only what an account held at its start. That is decided first, from evidence,
 * and never because it would make the day end flat; from there the fills are arithmetic. Every
 * stop and target is given to the trade it was placed for (`entryId`), also one placed by hand
 * later. Orders of a trade the file does not begin are still in `orders` (and named in `cut`),
 * never in `fills`: they cannot become a trade. `completeFrom` says from what moment the file is
 * whole. An account whose start the file does not show is left out whole and named (`unclear`).
 *
 * Several pages of one export are put together by `joinPages` before trades are built: an order
 * seen on two pages counts once, and an exit whose entry is on the other page is whole again.
 */
import { journalClock } from '../time'
import { readCsv } from './csv'
import { readSlots } from './position'
import { contractRoot, isFine, tick4Of } from './products'
import type { FileFill, FileHole, FileOrder, ParsedFile, ParseFailure, Price4 } from './types'

/** A file with exactly this many orders may have been cut there. */
export const TRADESYNCER_PAGE = 100
/** Larger than any export of orders a person makes; a text beyond it is not read at all. */
const MAX_CHARS = 8_000_000

const NEEDED = ['id', 'accountName', 'symbol', 'side', 'type', 'price', 'stopPrice', 'status', 'quantity', 'openTime', 'fillTime', 'fillPrice', 'fillSize'] as const
const KNOWN = [...NEEDED, 'account', 'leaderOrderId', 'contract', 'note', 'modifyTime', 'closingTime'] as const
type Column = (typeof KNOWN)[number]

const SEPARATOR = '\u0000'
const slotOf = (order: Pick<FileOrder, 'account' | 'contract'>): string => `${order.account}${SEPARATOR}${order.contract}`
const orderKey = (order: Pick<FileOrder, 'account' | 'id'>): string => `${order.account}${SEPARATOR}${order.id}`

// ---------------------------------------------------------------- cells

const headerCells = (line: string): string[] => (readCsv(line).rows[0] ?? []).map((cell) => cell.trim().toLowerCase())

/** Whether a file's first line is the header of an export this reader knows (the cheap check for the Downloads scan). */
export function looksLikeExport(firstLine: string): boolean {
  const cells = new Set(headerCells(firstLine.split(/\r\n|\n|\r/)[0] ?? ''))
  return NEEDED.every((name) => cells.has(name.toLowerCase()))
}

/** "2026-11-18 15:20:05" (UTC, no zone mark; a T, a fraction and a Z are taken too) to ms; null when it is not a time. */
function utc(cell: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3})\d*)?Z?$/.exec(cell)
  if (!m) return null
  const [year, month, day, hour, minute, second] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(Number) as [number, number, number, number, number, number]
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, m[7] ? Number(m[7].padEnd(3, '0')) : 0)
  return Number.isFinite(ms) && new Date(ms).getUTCDate() === day ? ms : null
}

/**
 * A price cell as a Price4, exactly. 'none': empty or zero (the file writes 0 where an order has
 * no such price). 'unreadable': not a plain positive decimal, or finer than 1/10,000.
 */
function price4(cell: string): Price4 | 'none' | 'unreadable' {
  if (cell === '') return 'none'
  const m = /^(\d{1,9})(?:\.(\d*))?$/.exec(cell)
  if (!m) return 'unreadable'
  const fraction = (m[2] ?? '').replace(/0+$/, '')
  if (fraction.length > 4) return 'unreadable'
  const value = Number(m[1]) * 10_000 + Number(fraction.padEnd(4, '0'))
  return value === 0 ? 'none' : value
}

/** An average is good to at least this many decimals, however many it is written with: a platform may have rounded it again at every piece. */
const SURE_DIGITS = 7

/**
 * The average price of a filled order as a Price4. An order filled in several pieces has an average
 * finer than any tick (2 at 6901.75 and 7 at 6902.75 is 6902.527777778), and that is no reason to
 * leave it out, nor to move it to a tick or to make up its pieces: each piece was on the tick, so
 * the average times the contracts is a whole number of ticks. When it is, within the last digit the
 * file writes, that is the sum of the pieces, and the average is the nearest 1/10,000 of that sum over
 * its contracts, from which the builder finds the same sum again (build.ts `worth`): the money is
 * exact. When it is not, the file does not say how many contracts this price is of ('other-size'),
 * and nothing is made of it.
 */
function averageFill(cell: string, qty: number, tick: Price4 | null): Price4 | 'none' | 'unreadable' | 'other-size' {
  const plain = price4(cell)
  if (plain !== 'unreadable') return plain
  const m = /^(\d{1,9})\.(\d{5,20})$/.exec(cell)
  if (!m) return 'unreadable'
  const digits = m[2]!.replace(/0+$/, '')
  const nearest = (num: bigint, den: bigint): bigint => (2n * num + den) / (2n * den)
  const unit = 10n ** BigInt(digits.length - 4)
  const value = BigInt(m[1]! + digits)
  // A product whose tick is not known has no money here either: only its position counts.
  if (tick === null) return Number(nearest(value, unit))
  const size = BigInt(qty)
  const step = BigInt(tick) * unit
  const steps = nearest(value * size, step)
  const off = value * size - steps * step
  const slack = size * 10n ** BigInt(Math.max(0, digits.length - SURE_DIGITS))
  if (slack * 2n >= step || off > slack || -off > slack) return 'other-size'
  // From the sum itself, not from the digits: those are rounded once already.
  return Number(nearest(steps * BigInt(tick), size))
}

/** A whole number of contracts ("8", "8.0"); null otherwise. */
function contracts(cell: string): number | null {
  const m = /^(\d{1,7})(?:\.0*)?$/.exec(cell)
  return m ? Number(m[1]) : null
}

/** A plain decimal, however fine. */
const DECIMAL = /^\d{1,9}\.\d+$/

const SIDES: Record<string, 'buy' | 'sell'> = { long: 'buy', buy: 'buy', short: 'sell', sell: 'sell' }
const TYPES: Record<string, FileOrder['type']> = { market: 'market', limit: 'limit', stop: 'stop', stoplimit: 'stop-limit', trailingstop: 'trailing-stop' }
const STATUSES: Record<string, FileOrder['status']> = { filled: 'filled', canceled: 'canceled', cancelled: 'canceled', rejected: 'rejected', working: 'working', expired: 'expired' }
const letters = (cell: string): string => cell.toLowerCase().replace(/[^a-z]/g, '')

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
const listed = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`)

// ---------------------------------------------------------------- positions and the start of the file

const isStopType = (type: FileOrder['type']): boolean => type === 'stop' || type === 'stop-limit' || type === 'trailing-stop'

/** "9:36": a moment on a clock. */
function clockTime(ms: number, zone: string): string {
  const { minutes } = journalClock(ms, zone)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

interface Analysis {
  orders: FileOrder[]
  fills: FileFill[]
  completeFrom: number | null
  cut: ParsedFile['cut']
  unclear: string[]
  warnings: string[]
}

/** Until when an account's fills in a contract are all there: the moment of its first unread fill; null when none is unread. */
function wholeUntil(holes: readonly FileHole[]): (account: string, contract: string) => number | null {
  const first = new Map<string, number>()
  for (const hole of holes) first.set(slotOf(hole), Math.min(first.get(slotOf(hole)) ?? Number.POSITIVE_INFINITY, hole.from ?? Number.NEGATIVE_INFINITY))
  return (account, contract) => first.get(slotOf({ account, contract })) ?? null
}

/**
 * The orders of one export (one page, or several put together): each with the trade it belongs to,
 * the fills that count, and whether the export starts in the middle of a trade. `oldestPageRows`
 * is how many rows the page with the oldest orders has: exactly a full page means more was cut off.
 */
function analyse(orders: readonly FileOrder[], zone: string, oldestPageRows: number, holes: readonly FileHole[]): Analysis {
  const slots = new Map<string, FileOrder[]>()
  const whole = wholeUntil(holes)
  for (const order of orders) {
    // Done with after an order that could not be read: what it opened, closed or protected is not known.
    const until = whole(order.account, order.contract)
    const last = order.filledAt ?? order.doneAt ?? (order.status === 'working' ? Number.POSITIVE_INFINITY : order.placedAt ?? Number.NEGATIVE_INFINITY)
    if (until !== null && last >= until) continue
    const held = slots.get(slotOf(order))
    if (held) held.push(order)
    else slots.set(slotOf(order), [order])
  }
  const full = oldestPageRows === TRADESYNCER_PAGE
  const owner = new Map<FileOrder, string | null>()
  const kept: Array<{ order: FileOrder; qty: number }> = []
  const cutOff: FileOrder[] = []
  const unclear: string[] = []
  const warnings: string[] = []
  for (const [key, read] of readSlots(slots, full)) {
    const { account } = slots.get(key)![0]!
    for (const [order, entry] of read.owner) owner.set(order, entry)
    kept.push(...read.fills)
    cutOff.push(...read.hidden)
    if (read.unclear && !unclear.includes(account)) {
      unclear.push(account)
      warnings.push(`${account}: the file does not show whether it was in a trade when the file starts, so its trades are left out. Export the earlier orders too and drop them here with this one.`)
    }
    if (read.oddAt !== null) warnings.push(`${account}: its orders around ${clockTime(read.oddAt, zone)} do not fit together as entries and exits. Check this account's trades against the platform.`)
  }

  const told = new Set<string>()
  for (const hole of holes) {
    const slot = slotOf(hole)
    if (told.has(slot)) continue
    told.add(slot)
    const own = holes.filter((other) => slotOf(other) === slot)
    const from = whole(hole.account, hole.contract)
    const since = from !== null && Number.isFinite(from) ? ` that were open at ${clockTime(from, zone)} or came later` : ''
    warnings.push(`${hole.account}: ${own.length === 1 ? 'a filled order' : `${own.length} filled orders`} (${listed(own.map((other) => `row ${other.row}`))}) could not be read, so its ${contractRoot(hole.contract)} trades${since} are left out: without ${own.length === 1 ? 'it' : 'them'} their money would be wrong.`)
  }

  let completeFrom: number | null = null
  let cut: Analysis['cut'] = null
  if (cutOff.length > 0) {
    const gone = new Set(cutOff)
    const lastCut = cutOff.reduce((last, order) => Math.max(last, order.filledAt ?? order.placedAt ?? 0), 0)
    const next = orders.reduce((first, order) => (!gone.has(order) && order.placedAt !== null && order.placedAt > lastCut ? Math.min(first, order.placedAt) : first), Number.POSITIVE_INFINITY)
    completeFrom = Number.isFinite(next) ? next : lastCut + 1000
    const page = full
      ? ` It has exactly ${TRADESYNCER_PAGE} orders, where a Tradesyncer export can stop: export the earlier orders too and drop them here with this one.`
      : ' Export the earlier orders too if those trades should be in the journal.'
    const warning = `This file starts in the middle of a trade. It is complete from ${clockTime(completeFrom, zone)} on: the orders before that are missing, and ${plural(cutOff.length, 'order')} that ended an earlier trade ${cutOff.length === 1 ? 'was' : 'were'} left out.${page}`
    // A copy whose leader's order is not in the file: the leader's own trade is cut off with it.
    const ofOrder = new Map(orders.map((order) => [order.id, order.account]))
    const leaders = new Set(orders.map((order) => (order.leaderId ? ofOrder.get(order.leaderId) : undefined)).filter((account) => account !== undefined))
    const alone = cutOff.some((order) => order.leaderId && !ofOrder.has(order.leaderId))
    cut = { orders: cutOff.map((order) => order.id), accounts: [...new Set([...(alone && leaders.size === 1 ? leaders : []), ...cutOff.map((order) => order.account)])], warning }
    warnings.push(warning)
  } else if (full && unclear.length === 0) {
    warnings.push(`This file has exactly ${TRADESYNCER_PAGE} orders, where a Tradesyncer export can stop: if the day had more, export the earlier orders too and drop them here with this one.`)
  }

  kept.sort((a, b) => a.order.filledAt! - b.order.filledAt!)
  // Within one account the order they happened in stands (a stable sort keeps it); `seq` carries it to the trade builder.
  const fills = kept.map(({ order, qty }, seq): FileFill => ({
    t: order.filledAt!,
    account: order.account,
    contract: order.contract,
    side: order.side,
    qty,
    price: order.avgFill!,
    fillId: null,
    orderId: order.id,
    feeCents: null,
    seq
  }))
  return { orders: orders.map((order) => ({ ...order, entryId: owner.get(order) ?? null })), fills, completeFrom, cut, unclear, warnings }
}

// ---------------------------------------------------------------- the file

function failure(error: ParseFailure['error'], text: string, missing?: string[]): ParseFailure {
  const first = (text.replace(/^﻿/, '').split(/\r\n|\n|\r/)[0] ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300)
  return missing ? { error, header: first, missing } : { error, header: first }
}

/** Tradesyncer's orders history, read (see the top of this file). `zone` is the clock its warnings tell times on. */
export function parseTradesyncer(text: string, options: { name: string; zone: string }): ParsedFile | ParseFailure {
  if (text.length > MAX_CHARS) return failure('too-large', text.slice(0, 400))
  if (text.replace(/^﻿/, '').trim() === '') return failure('empty', '')
  if (text.includes('\u0000')) return failure('not-csv', text.slice(0, 400))
  const csv = readCsv(text)
  const header = (csv.rows[0] ?? []).map((cell) => cell.trim())
  if (header.length < 2) return failure('not-csv', text)
  const columnAt = new Map<string, number>()
  header.forEach((name, index) => {
    if (!columnAt.has(name.toLowerCase())) columnAt.set(name.toLowerCase(), index)
  })
  const missing = NEEDED.filter((name) => !columnAt.has(name.toLowerCase()))
  if (missing.length > 0) return failure('unknown-columns', text, [...missing])
  if (csv.unclosedQuote) return failure('not-csv', text)

  const warnings: string[] = []
  const orders: FileOrder[] = []
  const accounts: string[] = []
  const seen = new Set<string>()
  const unread: string[] = []
  const holes: FileHole[] = []
  const inPart: Array<{ account: string; root: string; row: number; size: number; qty: number }> = []
  const unknownStatus = new Map<string, number>()
  let unknownWithFill = 0
  let twice = 0
  const fine = new Set<string>()
  const rows = csv.rows.slice(1)

  rows.forEach((row, index) => {
    const cell = (name: Column): string => (row[columnAt.get(name.toLowerCase()) ?? -1] ?? '').trim()
    const where = `row ${index + 2}`
    const id = cell('id')
    const account = cell('accountName') || cell('account')
    const contract = cell('symbol') || cell('contract')
    const statusCell = cell('status')
    const known = STATUSES[letters(statusCell)]
    const status: FileOrder['status'] = known ?? 'other'
    const fillSize = contracts(cell('fillSize')) ?? 0
    const skip = (why: string): void => {
      unread.push(`${where} (${why})`)
      // It filled, so the account's position changed with it: when it filled, or at the earliest when it was placed.
      const filled = status === 'filled' || (status === 'canceled' && fillSize > 0)
      if (filled && account !== '' && contract !== '' && !isFine(contractRoot(contract))) holes.push({ id, account, contract, from: utc(cell('fillTime')) ?? utc(cell('openTime')), row: index + 2 })
    }
    const side = SIDES[letters(cell('side'))]
    const qty = contracts(cell('quantity'))
    if (id === '') return skip('no order id')
    if (account === '') return skip('no account')
    if (contract === '') return skip('no contract')
    if (!side) return skip(`side “${cell('side')}”`)
    if (qty === null || qty < 1) return skip(`quantity “${cell('quantity')}”`)
    if (isFine(contractRoot(contract))) {
      fine.add(contractRoot(contract))
      return skip('a price step this reader cannot hold exactly')
    }
    const type = TYPES[letters(cell('type'))] ?? 'other'
    const filledAt = utc(cell('fillTime'))
    let filledQty = 0
    if (status === 'filled') filledQty = qty
    else if (status === 'canceled') filledQty = Math.min(fillSize, qty)
    else {
      unknownStatus.set(statusCell || '(empty)', (unknownStatus.get(statusCell || '(empty)') ?? 0) + 1)
      if (fillSize > 0) unknownWithFill++
    }
    const fillPrice = averageFill(cell('fillPrice'), Math.max(filledQty, 1), tick4Of(contractRoot(contract)))
    const asLimit = type === 'limit' || type === 'stop-limit'
    /**
     * The level in a column. One the order's type does not use says nothing, however it is written; and on a filled order
     * either column may hold its average again: then the order has no level to tell, and its fill counts all the same.
     */
    const level = (name: 'price' | 'stopPrice', used: boolean): ReturnType<typeof price4> => {
      const read = price4(cell(name))
      return read === 'unreadable' && (filledQty > 0 || !used) && DECIMAL.test(cell(name)) ? 'none' : read
    }
    const price = level('price', asLimit)
    const stopPrice = level('stopPrice', isStopType(type))
    if (price === 'unreadable' || stopPrice === 'unreadable' || (fillPrice === 'unreadable' && filledQty > 0)) return skip('a price that cannot be read exactly')
    if (fillPrice === 'other-size' && filledQty > 0) return skip(`an average price that does not fit ${plural(filledQty, 'contract')}`)
    if (filledQty > 0 && (fillPrice === 'none' || filledAt === null)) return skip(status === 'filled' ? 'filled, with no fill price or time' : 'partly filled, with no fill price or time')
    const key = `${account}${SEPARATOR}${id}`
    if (seen.has(key)) {
      twice++
      return
    }
    seen.add(key)
    if (!accounts.includes(account)) accounts.push(account)
    // An average finer than Price4 has proved its contracts; any other price fits every number of them.
    if (status === 'canceled' && filledQty > 0 && filledQty < qty && price4(cell('fillPrice')) !== 'unreadable') inPart.push({ account, root: contractRoot(contract), row: index + 2, size: filledQty, qty })
    orders.push({
      id,
      account,
      contract,
      side,
      type,
      qty,
      limit: asLimit ? (price === 'none' ? null : price) : null,
      // A stop's level is `stopPrice`; `price` has been seen to hold the price it filled at.
      stop: isStopType(type) ? (stopPrice === 'none' ? null : stopPrice) : null,
      status,
      placedAt: utc(cell('openTime')),
      filledAt: filledQty > 0 ? filledAt : null,
      filledQty,
      avgFill: filledQty > 0 && typeof fillPrice === 'number' ? fillPrice : null,
      text: cell('note'),
      leaderId: cell('leaderOrderId') || null,
      changedAt: utc(cell('modifyTime')),
      doneAt: utc(cell('closingTime'))
    })
  })

  if (unread.length > 0) warnings.push(`${plural(unread.length, 'row')} could not be read and ${unread.length === 1 ? 'was' : 'were'} left out: ${unread.slice(0, 5).join(', ')}${unread.length > 5 ? ` and ${unread.length - 5} more` : ''}.`)
  for (const root of fine) warnings.push(`${root} moves in steps finer than this reader holds exactly: its orders were left out rather than rounded.`)
  if (unknownStatus.size > 0) {
    const count = [...unknownStatus.values()].reduce((sum, n) => sum + n, 0)
    const names = [...unknownStatus].map(([name, n]) => (n > 1 ? `${name} × ${n}` : name))
    warnings.push(
      `${plural(count, 'order')} ${count === 1 ? 'has' : 'have'} a status other than Filled or Canceled (${listed(names)}) and ${count === 1 ? 'was' : 'were'} read as not filled.${unknownWithFill > 0 ? ` ${unknownWithFill === 1 ? 'One of them shows' : `${unknownWithFill} of them show`} a fill size: check that account's trades against the platform.` : ''}`
    )
  }
  if (twice > 0) warnings.push(`${plural(twice, 'order')} ${twice === 1 ? 'is' : 'are'} in the file twice and ${twice === 1 ? 'was' : 'were'} counted once.`)
  for (const { account, root, row, size, qty } of inPart) warnings.push(`${account}: a canceled ${root} order (row ${row}) was filled in part. The file says ${size} of ${qty}, and that can be its last piece alone: check this trade against the platform.`)
  if (rows.length === 0) warnings.push('The file has its header and no orders.')

  const read = analyse(orders, options.zone, rows.length, holes)
  return {
    kind: 'orders',
    source: 'tradesyncer',
    name: options.name,
    accounts,
    fills: read.fills,
    orders: read.orders,
    pairs: [],
    rows: rows.length,
    skipped: unread.length,
    warnings: [...warnings, ...read.warnings],
    zoned: false,
    completeFrom: read.completeFrom,
    cut: read.cut,
    ...(read.unclear.length > 0 ? { unclear: read.unclear } : {}),
    ...(holes.length > 0 ? { holes } : {}),
    clock: options.zone
  }
}

/**
 * Pages of Tradesyncer's export given together are one export: their orders are put together (an
 * order on two pages counts once; the page that saw it filled knows more) and read again as one,
 * so an exit on one page finds its entry on the other. Other files pass through unchanged.
 */
export function joinPages(files: readonly ParsedFile[]): ParsedFile[] {
  const pages = files.filter((file) => file.source === 'tradesyncer')
  if (pages.length < 2) return [...files]
  const orders = new Map<string, FileOrder>()
  const accounts: string[] = []
  const warnings: string[] = []
  let oldest: { at: number; rows: number } | null = null
  for (const page of pages) {
    for (const account of page.accounts) if (!accounts.includes(account)) accounts.push(account)
    // What a page said about its own start is asked again of the whole.
    const own = analyse(page.orders, page.clock ?? 'UTC', page.rows, page.holes ?? []).warnings
    for (const warning of page.warnings) if (!own.includes(warning) && !warnings.includes(warning)) warnings.push(warning)
    for (const order of page.orders) {
      const held = orders.get(orderKey(order))
      // The page that saw it filled knows more than the one that saw it waiting, and so does the one that saw it over.
      if (!held || order.filledQty > held.filledQty || (order.filledQty === held.filledQty && held.doneAt === null && order.doneAt !== null)) orders.set(orderKey(order), order)
      // The export is sorted by when each order was done with.
      const at = order.doneAt ?? order.placedAt ?? order.filledAt
      if (at !== null && (oldest === null || at < oldest.at)) oldest = { at, rows: page.rows }
    }
  }
  // An order one file could not tell and another does is no hole; one that no file tells is one hole, on however many it is.
  const holes: FileHole[] = []
  for (const hole of pages.flatMap((page) => page.holes ?? [])) {
    if (hole.id !== '' && ((orders.get(orderKey(hole))?.filledQty ?? 0) > 0 || holes.some((other) => orderKey(other) === orderKey(hole)))) continue
    holes.push(hole)
  }
  const first = pages[0]!
  const read = analyse([...orders.values()], first.clock ?? 'UTC', oldest?.rows ?? 0, holes)
  const joined: ParsedFile = {
    kind: 'orders',
    source: 'tradesyncer',
    name: pages.map((page) => page.name).filter(Boolean).join(' + '),
    accounts,
    fills: read.fills,
    orders: read.orders,
    pairs: [],
    rows: pages.reduce((sum, page) => sum + page.rows, 0),
    skipped: pages.reduce((sum, page) => sum + page.skipped, 0),
    warnings: [...warnings, ...read.warnings],
    zoned: false,
    completeFrom: read.completeFrom,
    cut: read.cut,
    ...(read.unclear.length > 0 ? { unclear: read.unclear } : {}),
    ...(holes.length > 0 ? { holes } : {}),
    clock: first.clock
  }
  const out: ParsedFile[] = []
  let placed = false
  for (const file of files) {
    if (file.source !== 'tradesyncer') out.push(file)
    else if (!placed) {
      out.push(joined)
      placed = true
    }
  }
  return out
}

/**
 * Any export this reader knows, by its header names (today: Tradesyncer's orders history).
 * `name` is the file's name, for messages; `zone` the clock its warnings tell times on, and the
 * clock of a file whose times carry no zone (Tradesyncer's are UTC).
 */
export function parseFile(text: string, options: { name: string; zone: string }): ParsedFile | ParseFailure {
  return parseTradesyncer(text, options)
}
