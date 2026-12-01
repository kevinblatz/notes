/**
 * Tradesyncer's "Orders history" export (docs/trade-journal/DAY.md 4.1): one file that holds the
 * orders of every account the copier runs, newest first, at most 100 a page.
 *
 * Reading it has two halves.
 *
 * The rows. Columns are found by their header names, in any order; columns this reader does not
 * know are ignored. Every row becomes a FileOrder. Times are UTC. A price is read as the exact
 * decimal it is (7408.875 is 74,088,750 in Price4); one that Price4 cannot hold is never rounded:
 * its row is left out and named. A Filled order is one fill of `quantity` at `fillPrice`
 * (`fillSize` may be the last partial fill only); a Canceled order with a `fillSize` above zero
 * filled that much; any other status is read as not filled, counted and named in a warning.
 *
 * The brackets. A trade is an entry and, on the other side, a stop and a limit target placed in
 * the same second as the entry (the leader) or as the entry's fill (a copy). Each order is linked
 * to its entry (`entryId`), which is what tells a stop and a target apart from an entry, and what
 * shows that a file starts in the middle of a trade: the export holds the latest orders only, so
 * its oldest rows can be the exits of a trade whose entry is on an earlier page. Read naively such
 * an exit opens a position the next real entry "closes", and every later trade comes out
 * inverted. So per account the oldest fills are left out when both say so: the bracket structure
 * (an exit whose entry is not in the file) and the position (the reading under which every entry
 * opens, every exit closes, and the account is flat after its last fill, never holding more than
 * its orders' size). Orders left out are still in `orders` (and named in `cut`), never in `fills`:
 * they cannot become a trade. `completeFrom` says from what moment the file is whole.
 *
 * Several pages of one export are put together by `joinPages` before trades are built: an order
 * seen on two pages counts once, and an exit whose entry is on the other page is whole again.
 */
import { journalClock } from '../time'
import { readCsv } from './csv'
import { contractRoot, isFine } from './products'
import type { FileFill, FileOrder, ParsedFile, ParseFailure, Price4 } from './types'

/** Tradesyncer exports this many orders at a time. */
export const TRADESYNCER_PAGE = 100
/** Larger than any export of orders a person makes; a text beyond it is not read at all. */
const MAX_CHARS = 8_000_000
/** Orders of one bracket are placed in the same second; the accounts' clocks were seen a second apart. */
const SAME_SECOND_MS = 1000

const NEEDED = ['id', 'accountName', 'symbol', 'side', 'type', 'price', 'stopPrice', 'status', 'quantity', 'openTime', 'fillTime', 'fillPrice', 'fillSize'] as const
const KNOWN = [...NEEDED, 'account', 'leaderOrderId', 'contract', 'note'] as const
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

/** "2026-12-01 16:17:46" (UTC, no zone mark; a T, a fraction and a Z are taken too) to ms; null when it is not a time. */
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

/** A whole number of contracts ("8", "8.0"); null otherwise. */
function contracts(cell: string): number | null {
  const m = /^(\d{1,7})(?:\.0*)?$/.exec(cell)
  return m ? Number(m[1]) : null
}

const SIDES: Record<string, 'buy' | 'sell'> = { long: 'buy', buy: 'buy', short: 'sell', sell: 'sell' }
const TYPES: Record<string, FileOrder['type']> = { market: 'market', limit: 'limit', stop: 'stop', stoplimit: 'stop-limit', trailingstop: 'trailing-stop' }
const STATUSES: Record<string, FileOrder['status']> = { filled: 'filled', canceled: 'canceled', cancelled: 'canceled', rejected: 'rejected', working: 'working', expired: 'expired' }
const letters = (cell: string): string => cell.toLowerCase().replace(/[^a-z]/g, '')

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
const listed = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`)

// ---------------------------------------------------------------- brackets and the start of the file

const isStopType = (type: FileOrder['type']): boolean => type === 'stop' || type === 'stop-limit' || type === 'trailing-stop'
const isStop = (order: FileOrder): boolean => isStopType(order.type)
const filled = (order: FileOrder): boolean => order.filledQty > 0 && order.avgFill !== null && order.filledAt !== null

interface Node {
  order: FileOrder
  /** The entry it protects. */
  parent: Node | null
  children: number
  /** A limit placed in the same second and on the same side as a stop: the two legs of a bracket. */
  paired: boolean
}

/**
 * Link each order of one account and contract to its entry. Orders are taken in the order they
 * were placed, an entry before the legs placed with it; a leg is an order on the other side of
 * an entry, placed in the same second as the entry or as the entry's fill, that did not fill
 * before it. A stop order counts as an entry only for orders placed together with it.
 */
function link(orders: readonly FileOrder[]): Node[] {
  const nodes: Node[] = orders.map((order) => ({
    order,
    parent: null,
    children: 0,
    paired: !isStop(order) && order.placedAt !== null && orders.some((other) => other !== order && isStop(other) && other.side === order.side && other.placedAt === order.placedAt)
  }))
  const late = Number.POSITIVE_INFINITY
  nodes.sort(
    (a, b) =>
      (a.order.placedAt ?? late) - (b.order.placedAt ?? late) ||
      Number(isStop(a.order)) - Number(isStop(b.order)) ||
      Number(a.paired) - Number(b.paired) ||
      (a.order.filledAt ?? late) - (b.order.filledAt ?? late) ||
      (a.order.id < b.order.id ? -1 : a.order.id > b.order.id ? 1 : 0)
  )
  const near = (a: number, b: number | null): boolean => b !== null && Math.abs(a - b) <= SAME_SECOND_MS
  for (let at = 0; at < nodes.length; at++) {
    const node = nodes[at]!
    const placed = node.order.placedAt
    if (placed === null) continue
    let best: Node | null = null
    let bestGap = late
    for (let before = 0; before < at; before++) {
      const entry = nodes[before]!
      if (entry.parent !== null || entry.order.side === node.order.side || entry.order.placedAt === null) continue
      const together = near(placed, entry.order.placedAt)
      const onFill = !isStop(entry.order) && filled(entry.order) && near(placed, entry.order.filledAt)
      if (!together && !onFill) continue
      // What filled was protecting something that filled no later than it did.
      if (filled(node.order) && (!filled(entry.order) || entry.order.filledAt! > node.order.filledAt!)) continue
      const gap = Math.min(Math.abs(placed - entry.order.placedAt), filled(entry.order) ? Math.abs(placed - entry.order.filledAt!) : late)
      // The nearest; of two equally near, the one placed last.
      if (gap <= bestGap) {
        best = entry
        bestGap = gap
      }
    }
    if (best) {
      node.parent = best
      best.children++
    }
  }
  return nodes
}

type Role = 'entry' | 'exit' | 'orphan' | 'free'

/** What the bracket structure says a filled order is: an entry with legs, an exit of an entry in the file, an exit whose entry is not in the file, or nothing (a bare order). */
function roleOf(node: Node): Role {
  if (node.parent) return 'exit'
  if (node.children > 0) return 'entry'
  return isStop(node.order) || node.paired ? 'orphan' : 'free'
}

interface Reading {
  sound: boolean
  flat: boolean
  bounded: boolean
}

/** Walk fills from flat: every entry opens or adds, every exit closes part of what is held and never more. */
function walk(fills: ReadonlyArray<{ node: Node; role: Role }>, from: number, largestOrder: number): Reading {
  let position = 0
  let most = 0
  let sound = true
  for (let at = from; at < fills.length; at++) {
    const { node, role } = fills[at]!
    const signed = (node.order.side === 'buy' ? 1 : -1) * node.order.filledQty
    if (role === 'entry' && position !== 0 && Math.sign(position) !== Math.sign(signed)) sound = false
    if ((role === 'exit' || role === 'orphan') && (position === 0 || Math.sign(position) === Math.sign(signed) || Math.abs(signed) > Math.abs(position))) sound = false
    position += signed
    most = Math.max(most, Math.abs(position))
  }
  return { sound, flat: position === 0, bounded: most <= largestOrder }
}

interface SlotRead {
  /** Every order of the account and contract, linked. */
  nodes: Node[]
  /** Filled orders that count, in the order they happened. */
  kept: Node[]
  /** Filled orders left out: the end of a trade whose entry is not in the file. */
  dropped: Node[]
  /** Orders that never filled and whose entry is not in the file either (the canceled half of such a bracket). */
  loose: Node[]
  /** No reading of this account's orders has every entry open and every exit close: the first moment that does not fit. */
  unsoundAt: number | null
  /**
   * How many of the fills left out are bare orders (no bracket says they were exits): they were
   * left out on the position alone, because only so is the account flat after its last fill.
   */
  bare: number
}

function readSlot(orders: readonly FileOrder[]): SlotRead {
  const nodes = link(orders)
  const fills = nodes
    .filter((node) => filled(node.order))
    .map((node) => {
      const role = roleOf(node)
      const t = node.order.filledAt!
      // Of one moment: what closes an older trade first, then what opens, then the exit of what opened in this very second.
      const rank = role === 'orphan' ? 0 : role === 'exit' ? (node.parent!.order.filledAt! < t ? 0 : 2) : 1
      return { node, role, t, rank }
    })
    .sort((a, b) => a.t - b.t || a.rank - b.rank || (a.node.order.placedAt ?? 0) - (b.node.order.placedAt ?? 0) || (a.node.order.id < b.node.order.id ? -1 : 1))
  const largestOrder = orders.reduce((most, order) => Math.max(most, order.qty), 0)

  // Only the oldest fills can be the end of a trade the file does not hold, and never one that is tied to an entry in the file.
  let mostDropped = 0
  while (mostDropped < fills.length && (fills[mostDropped]!.role === 'orphan' || fills[mostDropped]!.role === 'free')) mostDropped++
  let orphans = 0
  while (orphans < fills.length && fills[orphans]!.role === 'orphan') orphans++

  // The reading that leaves out the fewest fills among the best kind there is: sound, flat and within its orders' size; sound and flat; sound.
  let chosen: number | null = null
  let best = 0
  for (let drop = 0; drop <= mostDropped; drop++) {
    const reading = walk(fills, drop, largestOrder)
    if (!reading.sound) continue
    const score = reading.flat ? (reading.bounded ? 3 : 2) : 1
    if (score > best) {
      best = score
      chosen = drop
    }
  }
  let unsoundAt: number | null = null
  if (chosen === null) {
    // Nothing fits. What the structure alone says is still left out; the rest is read as it stands, and said.
    chosen = orphans
    let position = 0
    for (let at = chosen; at < fills.length && unsoundAt === null; at++) {
      const { node, role, t } = fills[at]!
      const signed = (node.order.side === 'buy' ? 1 : -1) * node.order.filledQty
      if (role === 'entry' && position !== 0 && Math.sign(position) !== Math.sign(signed)) unsoundAt = t
      if ((role === 'exit' || role === 'orphan') && (position === 0 || Math.sign(position) === Math.sign(signed) || Math.abs(signed) > Math.abs(position))) unsoundAt = t
      position += signed
    }
    unsoundAt ??= fills[chosen]?.t ?? null
  }

  const dropped = fills.slice(0, chosen).map((fill) => fill.node)
  const kept = fills.slice(chosen).map((fill) => fill.node)
  // The canceled half of a bracket whose entry is not in the file: older than every entry the file does hold.
  const firstEntry = nodes.reduce((first, node) => (node.children > 0 && node.order.placedAt !== null ? Math.min(first, node.order.placedAt) : first), Number.POSITIVE_INFINITY)
  const loose = nodes.filter((node) => !filled(node.order) && roleOf(node) === 'orphan' && node.order.placedAt !== null && node.order.placedAt < firstEntry)
  const bare = fills.slice(0, chosen).filter((fill) => fill.role === 'free').length
  return { nodes, kept, dropped, loose, unsoundAt, bare }
}

/** "9:36": a moment on a clock. */
function clockTime(ms: number, zone: string): string {
  const { minutes } = journalClock(ms, zone)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

interface Analysis {
  orders: FileOrder[]
  fills: FileFill[]
  completeFrom: number | null
  cut: { orders: string[]; warning: string } | null
  warnings: string[]
}

/**
 * The orders of one export (one page, or several put together): each linked to its entry, the
 * fills that count, and whether the export starts in the middle of a trade. `oldestPageRows` is
 * how many rows the page with the oldest orders has: exactly a full page means more was cut off.
 */
function analyse(orders: readonly FileOrder[], zone: string, oldestPageRows: number): Analysis {
  const slots = new Map<string, FileOrder[]>()
  for (const order of orders) {
    const held = slots.get(slotOf(order))
    if (held) held.push(order)
    else slots.set(slotOf(order), [order])
  }
  const entryOf = new Map<FileOrder, string | null>()
  const kept: Node[] = []
  const cutOff: Node[] = []
  const warnings: string[] = []
  for (const own of slots.values()) {
    const read = readSlot(own)
    for (const node of read.nodes) entryOf.set(node.order, node.parent?.order.id ?? null)
    kept.push(...read.kept)
    cutOff.push(...read.dropped, ...read.loose)
    if (read.bare > 0) {
      warnings.push(
        `${own[0]!.account}: its first ${read.bare === 1 ? 'fill has' : `${read.bare} fills have`} no entry in the file and ${read.bare === 1 ? 'was' : 'were'} read as the end of an earlier trade, because only so is the account flat after its last fill. If a trade was still open when you exported, check this account's trades against the platform.`
      )
    }
    if (read.unsoundAt !== null) warnings.push(`${own[0]!.account}: its orders around ${clockTime(read.unsoundAt, zone)} do not fit together as entries and exits. Check this account's trades against the platform.`)
  }

  let completeFrom: number | null = null
  let cut: Analysis['cut'] = null
  if (cutOff.length > 0) {
    const gone = new Set(cutOff.map((node) => node.order))
    const lastCut = cutOff.reduce((last, node) => Math.max(last, node.order.filledAt ?? node.order.placedAt ?? 0), 0)
    const next = orders.reduce((first, order) => (!gone.has(order) && order.placedAt !== null && order.placedAt > lastCut ? Math.min(first, order.placedAt) : first), Number.POSITIVE_INFINITY)
    completeFrom = Number.isFinite(next) ? next : lastCut + 1000
    const page =
      oldestPageRows === TRADESYNCER_PAGE
        ? ` It has exactly ${TRADESYNCER_PAGE} orders, the most Tradesyncer exports at a time, so the day had more: export the next page too and drop it here with this one.`
        : ' Export the earlier orders too if those trades should be in the journal.'
    const warning = `This file starts in the middle of a trade. It is complete from ${clockTime(completeFrom, zone)} on: the orders before that are missing, and ${plural(cutOff.length, 'order')} that ended an earlier trade ${cutOff.length === 1 ? 'was' : 'were'} left out.${page}`
    cut = { orders: cutOff.map((node) => node.order.id), warning }
    warnings.push(warning)
  } else if (oldestPageRows === TRADESYNCER_PAGE) {
    warnings.push(`This file has exactly ${TRADESYNCER_PAGE} orders, the most Tradesyncer exports at a time: if the day had more, export the next page too and drop it here with this one.`)
  }

  kept.sort((a, b) => a.order.filledAt! - b.order.filledAt!)
  // Within one account the walk's order stands (a stable sort keeps it); `seq` carries it to the trade builder.
  const fills = kept.map((node, seq): FileFill => ({
    t: node.order.filledAt!,
    account: node.order.account,
    contract: node.order.contract,
    side: node.order.side,
    qty: node.order.filledQty,
    price: node.order.avgFill!,
    fillId: null,
    orderId: node.order.id,
    feeCents: null,
    seq
  }))
  return { orders: orders.map((order) => ({ ...order, entryId: entryOf.get(order) ?? null })), fills, completeFrom, cut, warnings }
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
  const unknownStatus = new Map<string, number>()
  let unknownWithFill = 0
  let twice = 0
  const fine = new Set<string>()
  const rows = csv.rows.slice(1)

  rows.forEach((row, index) => {
    const cell = (name: Column): string => (row[columnAt.get(name.toLowerCase()) ?? -1] ?? '').trim()
    const where = `row ${index + 2}`
    const skip = (why: string): void => {
      unread.push(`${where} (${why})`)
    }
    const id = cell('id')
    const account = cell('accountName') || cell('account')
    const contract = cell('symbol') || cell('contract')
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
    const price = price4(cell('price'))
    const stopPrice = price4(cell('stopPrice'))
    const fillPrice = price4(cell('fillPrice'))
    if (price === 'unreadable' || stopPrice === 'unreadable' || fillPrice === 'unreadable') return skip('a price that cannot be read exactly')
    const statusCell = cell('status')
    const known = STATUSES[letters(statusCell)]
    const status: FileOrder['status'] = known ?? 'other'
    const fillSize = contracts(cell('fillSize')) ?? 0
    const filledAt = utc(cell('fillTime'))
    let filledQty = 0
    if (status === 'filled') filledQty = qty
    else if (status === 'canceled') filledQty = Math.min(fillSize, qty)
    else {
      unknownStatus.set(statusCell || '(empty)', (unknownStatus.get(statusCell || '(empty)') ?? 0) + 1)
      if (fillSize > 0) unknownWithFill++
    }
    if (filledQty > 0 && (fillPrice === 'none' || filledAt === null)) return skip(status === 'filled' ? 'filled, with no fill price or time' : 'partly filled, with no fill price or time')
    const key = `${account}${SEPARATOR}${id}`
    if (seen.has(key)) {
      twice++
      return
    }
    seen.add(key)
    if (!accounts.includes(account)) accounts.push(account)
    orders.push({
      id,
      account,
      contract,
      side,
      type,
      qty,
      limit: type === 'limit' || type === 'stop-limit' ? (price === 'none' ? null : price) : null,
      // A stop's level is `stopPrice`; `price` has been seen to hold the price it filled at.
      stop: isStopType(type) ? (stopPrice === 'none' ? null : stopPrice) : null,
      status,
      placedAt: utc(cell('openTime')),
      filledAt: filledQty > 0 ? filledAt : null,
      filledQty,
      avgFill: filledQty > 0 && fillPrice !== 'none' ? fillPrice : null,
      text: cell('note'),
      leaderId: cell('leaderOrderId') || null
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
  if (rows.length === 0) warnings.push('The file has its header and no orders.')

  const read = analyse(orders, options.zone, rows.length)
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
    const own = analyse(page.orders, page.clock ?? 'UTC', page.rows).warnings
    for (const warning of page.warnings) if (!own.includes(warning)) warnings.push(page.name ? `${page.name}: ${warning}` : warning)
    for (const order of page.orders) {
      const held = orders.get(orderKey(order))
      if (!held || (held.filledQty === 0 && order.filledQty > 0)) orders.set(orderKey(order), order)
      const at = order.placedAt ?? order.filledAt
      if (at !== null && (oldest === null || at < oldest.at)) oldest = { at, rows: page.rows }
    }
  }
  const first = pages[0]!
  const read = analyse([...orders.values()], first.clock ?? 'UTC', oldest?.rows ?? 0)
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
