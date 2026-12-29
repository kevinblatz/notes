/**
 * Fills become trades. Per account and contract the fills are put in time order and walked from
 * flat to flat: each stretch is one trade. Adding to a position (a scale-in) and taking part of
 * it off (a scale-out) stay inside their trade; a fill that takes the position through zero is
 * shared between the trade it closes and the one it opens; a position still open when the fills
 * end is a trade without an exit and without money.
 *
 * All money is whole-number arithmetic: prices are integers of 1/10,000 of a point, a fill's
 * worth is price × quantity, and the gross is (sells − buys) × the point value in cents, divided
 * by 10,000 once at the end. Nothing is assumed: fees are the fills' own or unknown, a product
 * with no known point value has no money unless a report states its P&L.
 */
import { splitTotal } from '../math'
import type { Cents } from '../types'
import { compareIds } from './position'
import { contractRoot, instrumentOf, pointValueCents, tick4Of } from './products'
import { joinPages } from './tradesyncer'
import type { ExportSource, FileFill, FileOrder, FilePair, FileTrade, ParsedFile, Price4 } from './types'

/** An order placed up to a second before a trade's first fill, or after its last, still belongs to it (clocks of one platform, read to the second). */
const ORDER_TOLERANCE_MS = 1000

const SEPARATOR = '\u0000'
const slot = (account: string, contract: string): string => `${account}${SEPARATOR}${contract}`

/** Time order; fills of one moment by fill id, else by order id (an order placed later was sent later), else as the file has them. */
function inTimeOrder(fills: readonly FileFill[]): FileFill[] {
  return fills
    .map((fill, index) => ({ fill, index }))
    .sort((a, b) => {
      if (a.fill.t !== b.fill.t) return a.fill.t - b.fill.t
      // The file's own structure (an entry before the exit bracketed with it) comes before any id.
      if (a.fill.seq !== undefined && b.fill.seq !== undefined && a.fill.seq !== b.fill.seq) return a.fill.seq - b.fill.seq
      if (a.fill.fillId !== null && b.fill.fillId !== null) return compareIds(a.fill.fillId, b.fill.fillId) || a.index - b.index
      if (a.fill.orderId !== null && b.fill.orderId !== null) return compareIds(a.fill.orderId, b.fill.orderId) || a.index - b.index
      return a.index - b.index
    })
    .map((item) => item.fill)
}

/** A whole-number division rounded to the nearest, a half away from zero. `den` is positive. */
function divRound(num: bigint, den: bigint): bigint {
  const sign = num < 0n ? -1n : 1n
  const abs = num < 0n ? -num : num
  return sign * ((2n * abs + den) / (2n * den))
}

/** An average price: a sum of price × quantity over the quantity, to the nearest 1/10,000 (a half goes up; prices are positive). */
function average(notional: number, qty: number): Price4 {
  return Number(divRound(BigInt(notional), BigInt(qty)))
}

/**
 * What a fill is worth: price × quantity, in Price4 units.
 *
 * An Orders report gives one average price for an order filled in several pieces, rounded to the
 * digits it shows (three contracts at 7380.25, 7380.25 and 7380.50 read 7380.3333). The true sum
 * of the pieces is a whole number of ticks, and the rounded average times the quantity is within
 * half a unit per contract of it, so while the quantity is smaller than the tick there is exactly
 * one sum it can have been: that one is used, and the money is exact again. A worth that cannot
 * be put right this way is kept as it is and reported as off its tick.
 */
function worth(price: Price4, qty: number, tick: Price4 | null, whole: boolean): { value: number; offTick: boolean } {
  const value = price * qty
  if (tick === null || value % tick === 0) return { value, offTick: false }
  if (whole && qty > 1 && qty < tick) {
    const nearest = Math.round(value / tick) * tick
    if (Math.abs(nearest - value) * 2 <= qty) return { value: nearest, offTick: false }
  }
  return { value, offTick: true }
}

interface Running {
  side: 1 | -1
  fills: FileFill[]
  position: number
  largest: number
  inQty: number
  inWorth: number
  outQty: number
  outWorth: number
  /** The fills' fees so far; null from the first fill that has none. */
  fees: Cents | null
  offTick: boolean
  tied: boolean
  lastClose: FileFill | null
}

const dollars = (cents: Cents): string => `${cents < 0 ? '-' : ''}$${Math.trunc(Math.abs(cents) / 100).toLocaleString('en-US')}.${String(Math.abs(cents) % 100).padStart(2, '0')}`

/** "…T14:38:07Z": the second a trade opened, the same whatever fraction of it the file gave. */
function openingSecond(ms: number): string {
  return `${new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(0, 19)}Z`
}

/** A trade's key: account | root | direction | the opening second. */
export function tradeKey(account: string, root: string, direction: 'long' | 'short', tIn: number): string {
  return `${account}|${root}|${direction}|${openingSecond(tIn)}`
}

function finish(run: Running, account: string, contract: string): FileTrade {
  const root = contractRoot(contract)
  const direction = run.side === 1 ? 'long' : 'short'
  const first = run.fills[0]!
  const closed = run.position === 0
  const warnings: string[] = []
  let grossCents: Cents | null = null
  if (closed) {
    const pointValue = pointValueCents(root)
    if (pointValue !== null) {
      // Sells less buys: what came out less what went in on a long, the other way round on a short.
      const scaled = BigInt((run.outWorth - run.inWorth) * run.side) * BigInt(pointValue)
      grossCents = Number(divRound(scaled, 10_000n))
      if (scaled % 10_000n !== 0n) warnings.push('Its prices do not come to a whole cent: the money is rounded to the nearest cent.')
    }
    if (run.offTick) warnings.push(`A price in it is not on ${root}'s tick: check it against the platform.`)
  } else {
    warnings.push('Still open at the end of the file (or the file begins in the middle of a trade): it has no exit and no money.')
  }
  if (run.tied) warnings.push('Two of its fills share one moment and the file does not say which came first.')
  return {
    key: tradeKey(account, root, direction, first.t),
    account,
    contract,
    root,
    instrument: instrumentOf(root),
    direction,
    qty: run.largest,
    tIn: first.t,
    tOut: closed ? run.lastClose?.t ?? null : null,
    entry: average(run.inWorth, run.inQty),
    exit: closed && run.outQty > 0 ? average(run.outWorth, run.outQty) : null,
    fills: run.fills,
    grossCents,
    // An open trade has no money at all: half a trade's fees beside no result would read as a loss.
    feesCents: closed ? run.fees : null,
    stop: null,
    target: null,
    exitBy: null,
    warnings
  }
}

/** One account's fills in one contract, flat to flat. */
function roundTrips(account: string, contract: string, fills: readonly FileFill[]): FileTrade[] {
  const tick = tick4Of(contractRoot(contract))
  const trades: FileTrade[] = []
  // The trade being walked; null while flat.
  const now: { run: Running | null } = { run: null }
  let previous: FileFill | null = null

  const take = (fill: FileFill, whole: boolean): void => {
    const side = fill.side === 'buy' ? 1 : -1
    const run = (now.run ??= { side, fills: [], position: 0, largest: 0, inQty: 0, inWorth: 0, outQty: 0, outWorth: 0, fees: 0, offTick: false, tied: false, lastClose: null })
    const value = worth(fill.price, fill.qty, tick, whole)
    run.fills.push(fill)
    run.offTick ||= value.offTick
    run.fees = run.fees === null || fill.feeCents === null ? null : run.fees + fill.feeCents
    // Two fills of one moment on opposite sides, with no id to order them by.
    if (previous !== null && previous.t === fill.t && previous.side !== fill.side && (previous.fillId === null || fill.fillId === null) && (previous.orderId === null || fill.orderId === null)) run.tied = true
    if (side === run.side) {
      run.position += fill.qty
      run.largest = Math.max(run.largest, run.position)
      run.inQty += fill.qty
      run.inWorth += value.value
    } else {
      run.position -= fill.qty
      run.outQty += fill.qty
      run.outWorth += value.value
      run.lastClose = fill
    }
    if (run.position === 0) {
      trades.push(finish(run, account, contract))
      now.run = null
    }
  }

  for (const fill of inTimeOrder(fills)) {
    if (!(fill.qty > 0) || !Number.isSafeInteger(fill.qty)) continue
    const open = now.run
    const side = fill.side === 'buy' ? 1 : -1
    if (open !== null && side !== open.side && fill.qty > open.position) {
      // Through zero: the part that closes, then the part that opens. Its fee goes with the contracts.
      const closing = open.position
      const opening = fill.qty - closing
      const fees = fill.feeCents === null ? [null, null] : splitTotal(fill.feeCents, [closing, opening])
      take({ ...fill, qty: closing, feeCents: fees[0] ?? null }, false)
      take({ ...fill, qty: opening, feeCents: fees[1] ?? null }, false)
    } else take(fill, true)
    previous = fill
  }
  if (now.run !== null) trades.push(finish(now.run, account, contract))
  return trades
}

// ---------------------------------------------------------------- stops, targets and what closed it

const RESTED: ReadonlySet<FileOrder['status']> = new Set(['filled', 'canceled', 'working', 'expired'])

/**
 * The protective stop and the target of a trade, from the orders of its account and contract: an
 * order on the closing side, placed while the trade was open, that rested in the market. A stop
 * on the losing side of the entry is the stop; one at or beyond the entry was moved to breakeven
 * (or trails a profit) and is not the stop the trade was taken with, so it is left out. Neither is
 * one he moved: what the file has then is where the stop was at the end, not what he risked, so
 * the stop is the one he placed first when the file still tells it, and none otherwise. A limit
 * on the winning side is the target. With several, the first placed. In a bracket the leg that
 * was canceled still tells the level he had; the one that filled is the exit.
 */
function withOrders(trade: FileTrade, orders: readonly FileOrder[]): FileTrade {
  const closingSide = trade.direction === 'long' ? 'sell' : 'buy'
  const side = trade.direction === 'long' ? 1 : -1
  const from = trade.tIn - ORDER_TOLERANCE_MS
  const to = (trade.tOut ?? trade.fills[trade.fills.length - 1]!.t) + ORDER_TOLERANCE_MS
  const during = orders
    .filter((order) => order.side === closingSide && order.placedAt !== null && order.placedAt >= from && order.placedAt <= to && RESTED.has(order.status))
    .sort((a, b) => a.placedAt! - b.placedAt! || compareIds(a.id, b.id))
  // A file that links each bracket to its entry (FileOrder.entryId) says outright which stop and target are this trade's:
  // the legs of the orders that opened it, whenever they were placed (a resting entry's bracket is older than its fill).
  const bracketed = orders.some((order) => order.entryId !== undefined)
  const opening = new Set(trade.fills.filter((fill) => fill.side !== closingSide && fill.orderId !== null).map((fill) => fill.orderId!))
  const legs = bracketed
    ? orders.filter((order) => order.side === closingSide && order.entryId != null && opening.has(order.entryId) && RESTED.has(order.status)).sort((a, b) => (a.placedAt ?? 0) - (b.placedAt ?? 0) || compareIds(a.id, b.id))
    : during
  const resting = legs.find((order) => (order.type === 'stop' || order.type === 'stop-limit') && order.stop !== null && (trade.entry - order.stop) * side > 0)?.stop ?? null
  const target = legs.find((order) => order.type === 'limit' && order.limit !== null && (order.limit - trade.entry) * side > 0)?.limit ?? null

  // Changed since he was in, or taken back and placed again at another level: the stop of the file is not the one he
  // took the trade with. The one he placed first still tells it, unless that one was changed itself. One changed while the
  // entry was still waiting is the stop he was in with.
  const stops = legs.filter((order) => (order.type === 'stop' || order.type === 'stop-limit' || order.type === 'trailing-stop') && order.stop !== null)
  const changed = (order: FileOrder): boolean => order.type === 'trailing-stop' || (order.changedAt != null && order.placedAt !== null && order.changedAt > Math.max(order.placedAt, trade.tIn))
  const replaced = stops.some((order) => order.status !== 'filled' && order.doneAt != null && stops.some((later) => later.stop !== order.stop && later.placedAt !== null && later.placedAt > order.placedAt! && later.placedAt >= order.doneAt! - ORDER_TOLERANCE_MS))
  const stopMoved = replaced || stops.some(changed) ? { first: changed(stops[0]!) ? null : stops[0]!.stop, levels: stops.map((order) => order.stop!) } : null
  const stop = stopMoved === null ? resting : stopMoved.first !== null && (trade.entry - stopMoved.first) * side > 0 ? stopMoved.first : null

  let exitBy: FileTrade['exitBy'] = null
  if (trade.tOut !== null) {
    const closingId = [...trade.fills].reverse().find((fill) => fill.side === closingSide)?.orderId ?? null
    const closer = closingId === null ? null : orders.find((order) => order.id === closingId) ?? null
    if (closer) exitBy = closer.type === 'stop' || closer.type === 'stop-limit' || closer.type === 'trailing-stop' ? 'stop' : closer.type === 'limit' ? 'target' : closer.type === 'market' ? 'market' : null
  }
  return { ...trade, stop, target, exitBy, ...(stopMoved ? { stopMoved } : {}) }
}

// ---------------------------------------------------------------- a P&L the file states

/**
 * What the matched pairs of a report say this trade made, when they cover exactly the contracts
 * it closed. Used two ways: as the money of a product whose point value is not known, and as a
 * check on the arithmetic (more than a cent per contract apart is a warning).
 */
function withStatedPnl(trade: FileTrade, pairs: readonly FilePair[]): FileTrade {
  if (trade.tOut === null || pairs.length === 0) return trade
  let qty = 0
  let pnl: Cents | null = 0
  for (const pair of pairs) {
    if (Math.min(pair.boughtAt, pair.soldAt) < trade.tIn - ORDER_TOLERANCE_MS || Math.max(pair.boughtAt, pair.soldAt) > trade.tOut + ORDER_TOLERANCE_MS) continue
    qty += pair.qty
    pnl = pnl === null || pair.pnlCents === null ? null : pnl + pair.pnlCents
  }
  const closed = trade.fills.reduce((sum, fill) => sum + (fill.side === (trade.direction === 'long' ? 'sell' : 'buy') ? fill.qty : 0), 0)
  if (pnl === null || qty !== closed) return trade
  if (trade.grossCents === null) return { ...trade, grossCents: pnl }
  if (Math.abs(trade.grossCents - pnl) > closed) return { ...trade, warnings: [...trade.warnings, `The report states ${dollars(pnl)} for it; its fills add up to ${dollars(trade.grossCents)}.`] }
  return trade
}

// ---------------------------------------------------------------- from fills, orders and pairs

/**
 * The trades of a set of fills (any accounts and contracts, any order), with stops, targets and
 * what closed each from `orders`, and `pairs` as a P&L to check against. Sorted by opening time.
 */
export function tradesOf(fills: readonly FileFill[], orders: readonly FileOrder[] = [], pairs: ReadonlyArray<FilePair & { account: string }> = []): FileTrade[] {
  const fillsBySlot = new Map<string, FileFill[]>()
  for (const fill of fills) {
    const key = slot(fill.account, fill.contract)
    const held = fillsBySlot.get(key)
    if (held) held.push(fill)
    else fillsBySlot.set(key, [fill])
  }
  const ordersBySlot = new Map<string, FileOrder[]>()
  for (const order of orders) {
    const key = slot(order.account, order.contract)
    const held = ordersBySlot.get(key)
    if (held) held.push(order)
    else ordersBySlot.set(key, [order])
  }
  const pairsBySlot = new Map<string, FilePair[]>()
  for (const pair of pairs) {
    const key = slot(pair.account, pair.contract)
    const held = pairsBySlot.get(key)
    if (held) held.push(pair)
    else pairsBySlot.set(key, [pair])
  }

  const trades: FileTrade[] = []
  for (const [key, held] of fillsBySlot) {
    const first = held[0]!
    for (const trade of roundTrips(first.account, first.contract, held)) trades.push(withStatedPnl(withOrders(trade, ordersBySlot.get(key) ?? []), pairsBySlot.get(key) ?? []))
  }
  trades.sort((a, b) => a.tIn - b.tIn || (a.account < b.account ? -1 : a.account > b.account ? 1 : 0) || (a.contract < b.contract ? -1 : a.contract > b.contract ? 1 : 0))

  // A copier's file: the leader is the account whose orders the other accounts' orders name.
  const owner = new Map<string, string>()
  for (const order of orders) owner.set(order.id, order.account)
  const leaders = new Set<string>()
  for (const order of orders) {
    const leader = order.leaderId ? owner.get(order.leaderId) : undefined
    if (leader !== undefined && leader !== order.account) leaders.add(leader)
  }
  if (leaders.size > 0) {
    const linkOf = new Map<string, string>()
    for (const order of orders) {
      const link = order.leaderId ?? (leaders.has(order.account) ? order.id : null)
      if (link !== null) linkOf.set(`${order.account}${SEPARATOR}${order.id}`, link)
    }
    for (const trade of trades) {
      if (leaders.has(trade.account)) trade.leader = true
      const opened = trade.direction === 'long' ? 'buy' : 'sell'
      const follows = new Set(trade.fills.filter((fill) => fill.side === opened && fill.orderId !== null).map((fill) => linkOf.get(`${fill.account}${SEPARATOR}${fill.orderId}`)))
      follows.delete(undefined)
      if (follows.size > 0) trade.follows = [...follows] as string[]
    }
  }

  // Two contracts of one root opened the same way in the same second on one account would share a key: the later one says so.
  const seen = new Map<string, number>()
  return trades.map((trade) => {
    const count = (seen.get(trade.key) ?? 0) + 1
    seen.set(trade.key, count)
    return count === 1 ? trade : { ...trade, key: `${trade.key}#${count}` }
  })
}

// ---------------------------------------------------------------- from files

/** A fill as two files of one account would both have it: its id, or what it says and which one of its look-alikes in its own file it is. */
function sameAcrossFiles<T>(items: readonly T[], idOf: (item: T) => string | null, faceOf: (item: T) => string): Array<{ item: T; mark: string }> {
  const met = new Map<string, number>()
  return items.map((item) => {
    const id = idOf(item)
    if (id !== null) return { item, mark: `id${SEPARATOR}${id}` }
    const face = faceOf(item)
    const nth = (met.get(face) ?? 0) + 1
    met.set(face, nth)
    return { item, mark: `${face}${SEPARATOR}${nth}` }
  })
}

const fillFace = (fill: FileFill): string => [fill.account, fill.contract, fill.t, fill.side, fill.qty, fill.price].join(SEPARATOR)
const pairFace = (pair: FilePair & { account: string }): string => [pair.account, pair.contract, pair.qty, pair.buy, pair.sell, pair.boughtAt, pair.soldAt].join(SEPARATOR)

function unique<T>(marked: ReadonlyArray<{ item: T; mark: string }>, seen: Set<string>, out: T[]): void {
  const fresh: string[] = []
  for (const { item, mark } of marked) {
    if (seen.has(mark)) continue
    fresh.push(mark)
    out.push(item)
  }
  // Marks of one file are added together, so look-alikes inside one file are all kept.
  for (const mark of fresh) seen.add(mark)
}

/**
 * The trades in a set of files. Reports of one account complement each other:
 *   the Fills report gives the fills themselves (and their fees);
 *   the Orders report gives one fill per filled order, used where the Fills report has none, and
 *   the stops and targets;
 *   the Performance and Position History reports give matched pairs, used as fills only for an
 *   account and contract that has no fills from another file, and otherwise as a P&L to check.
 * The same fill, order or pair in two files is counted once.
 */
export function buildTrades(given: readonly ParsedFile[]): FileTrade[] {
  // Pages of one copier export are one export: read together, so an exit finds its entry on the other page.
  const files = joinPages(given)
  const named = new Set<string>()
  for (const file of files) for (const account of file.accounts) named.add(account)
  // A report that does not name its account belongs to the one account the other files name, when there is exactly one.
  const sole = named.size === 1 ? [...named][0]! : ''

  const real: FileFill[] = []
  const fromOrders: FileFill[] = []
  const orders = new Map<string, FileOrder>()
  const pairs: Array<FilePair & { account: string }> = []
  const seenReal = new Set<string>()
  const seenFromOrders = new Set<string>()
  const seenPairs = new Set<string>()

  for (const file of files) {
    if (file.kind === 'fills') unique(sameAcrossFiles(file.fills, (fill) => (fill.fillId === null ? null : `${fill.account}${SEPARATOR}${fill.fillId}`), fillFace), seenReal, real)
    else if (file.kind === 'orders') {
      unique(sameAcrossFiles(file.fills, (fill) => (fill.orderId === null ? null : `${fill.account}${SEPARATOR}${fill.orderId}`), fillFace), seenFromOrders, fromOrders)
      for (const order of file.orders) {
        const key = `${order.account}${SEPARATOR}${order.id}`
        const held = orders.get(key)
        // Two exports of one order: the one that saw it filled knows more.
        if (!held || (held.status !== 'filled' && order.status === 'filled')) orders.set(key, order)
      }
    }
  }
  // Performance before Position History: where both have a pair, the first is kept.
  for (const kind of ['performance', 'positions'] as const) {
    for (const file of files) {
      if (file.kind !== kind) continue
      const own = file.pairs.map((pair) => ({ ...pair, account: pair.account ?? sole }))
      unique(sameAcrossFiles(own, () => null, pairFace), seenPairs, pairs)
    }
  }

  // Real fills first. An order's fill is added only where the Fills report does not already hold it.
  const span = new Map<string, { from: number; to: number; orderIds: Set<string> }>()
  for (const fill of real) {
    const key = slot(fill.account, fill.contract)
    const held = span.get(key) ?? { from: fill.t, to: fill.t, orderIds: new Set<string>() }
    held.from = Math.min(held.from, fill.t)
    held.to = Math.max(held.to, fill.t)
    if (fill.orderId !== null) held.orderIds.add(fill.orderId)
    span.set(key, held)
  }
  const fills = [...real]
  for (const fill of fromOrders) {
    const covered = span.get(slot(fill.account, fill.contract))
    if (!covered) fills.push(fill)
    else if (fill.orderId !== null && covered.orderIds.has(fill.orderId)) continue
    else if (fill.t < covered.from - ORDER_TOLERANCE_MS || fill.t > covered.to + ORDER_TOLERANCE_MS) fills.push(fill)
  }
  // Pairs become fills only for an account and contract with no fills of its own.
  const filled = new Set(fills.map((fill) => slot(fill.account, fill.contract)))
  for (const pair of pairs) {
    if (filled.has(slot(pair.account, pair.contract))) continue
    const base = { account: pair.account, contract: pair.contract, qty: pair.qty, fillId: null, orderId: null, feeCents: null }
    fills.push({ ...base, t: pair.boughtAt, side: 'buy', price: pair.buy }, { ...base, t: pair.soldAt, side: 'sell', price: pair.sell })
  }
  const sources = new Map<string, ExportSource>()
  for (const file of files) if (file.source) for (const account of file.accounts) if (!sources.has(account)) sources.set(account, file.source)
  return tradesOf(fills, [...orders.values()], pairs).map((trade) => (sources.has(trade.account) ? { ...trade, source: sources.get(trade.account)! } : trade))
}
