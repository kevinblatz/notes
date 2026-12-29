/**
 * One account's orders in one contract, read as positions (docs/trade-journal/DAY.md 4.1).
 *
 * The export lists orders newest first by the moment each was done with, 100 to a page. So every
 * fill after its oldest row is in it, and the one thing a file can hide is what the account held at
 * its start. That is the first thing decided here (`readSlots`):
 *
 *   - Flat, always, unless something says the file is cut: its oldest page is full, or an account's
 *     oldest orders are exits tied to an entry that is not in the file (a stop and a target placed
 *     together with no entry beside them, or a stop that is the first fill of all).
 *   - In a file that is cut, the start the orders themselves call for (`against`): a stop or a
 *     bracket protects a position on its own side, and when the last one goes with a fill the
 *     position is over; the accounts of one copier hold the same side after the same order; nothing
 *     is held through the hour the market is shut; a stop still working means a trade still open.
 *   - When nothing but "flat at the end" speaks for a start, it is not taken: he may as well have
 *     exported with a trade open, and then every trade would come out the wrong way round. That
 *     account is left out whole and named (`unclear`), never guessed.
 *
 * From there the fills are plain arithmetic, and no bracket overrules them. What the cut hides is
 * the end of the trade it was in: the fills until the position is first flat (`hidden`).
 *
 * The second thing decided is which trade every stop and target belongs to (`owner`): the entry it
 * was placed with, else the one trade that was open when he placed it by hand, else the entry that
 * was still waiting to fill. An order that two trades could own is given to neither.
 *
 * Two starts no page can tell apart, both rare: a page cut in the very second an account did more
 * than one thing, and one cut inside a trade of plain orders and exported inside another of exactly
 * the same size (flat at both ends for all it shows).
 */
import { tradingDayAt } from '../time'
import type { FileOrder } from './types'

/** Orders of one bracket are placed in the same second; the accounts' clocks were seen a second apart. */
const SAME_SECOND_MS = 1000
/** A copy's bracket can reach the platform this much before its entry shows as filled. */
const AHEAD_MS = 5000
/** What is taken back this soon after the file's oldest row can have gone with an exit the file no longer shows. */
const TAIL_MS = 3000
/** The market's own clock: a trading day ends with the hour it is shut. */
const MARKET_ZONE = 'America/Chicago'

const isStop = (order: FileOrder): boolean => order.type === 'stop' || order.type === 'stop-limit' || order.type === 'trailing-stop'
const isFilled = (order: FileOrder): boolean => order.filledQty > 0 && order.avgFill !== null && order.filledAt !== null
/** Whether an order was taken back with a fill: in its second, or the next two. */
const withFill = (order: FileOrder, t: number): boolean => order.doneAt != null && order.doneAt >= t - SAME_SECOND_MS && order.doneAt <= t + 2 * SAME_SECOND_MS
const near = (a: number, b: number | null): boolean => b !== null && Math.abs(a - b) <= SAME_SECOND_MS

/** Ids are numbers written as text: the shorter is the smaller, equal lengths compare as text. Anything else compares as text. */
export function compareIds(a: string, b: string): number {
  if (/^\d+$/.test(a) && /^\d+$/.test(b) && a.length !== b.length) return a.length - b.length
  return a < b ? -1 : a > b ? 1 : 0
}

interface Node {
  order: FileOrder
  /** The entry it was placed with. */
  parent: Node | null
  children: Node[]
  /** A stop and a limit placed together on one side: the two legs of a bracket. */
  paired: boolean
}

/** One fill, in the order it happened. */
interface Step {
  node: Node
  t: number
  /** Contracts, bought above zero and sold below. */
  signed: number
}

/** What a stop or a bracket says of the position when it was placed. */
interface Guard {
  node: Node
  /** The side of the position it protects: 1 a long, -1 a short. */
  side: 1 | -1
  weight: number
  /** It was placed with this step's order: the position after it. */
  after: number | null
  /** Otherwise the positions it can have seen: before step `from` up to before step `to`. */
  from: number
  to: number
  /** Its own fill. */
  own: number | null
}

interface Slot {
  nodes: Node[]
  steps: Step[]
  /** The position before each step when it starts flat; the last is the position at the end. */
  sums: number[]
  guards: Guard[]
  /** Resting stops and brackets taken back as the file begins: of a trade that ended just before, or of the one it begins in. */
  tail: Set<Node>
  /** Steps that begin a new trading day: the position before each was held while the market was shut. */
  breaks: number[]
  /** Steps after which the last stop or bracket on a side was gone: what it protected was over with that fill. */
  over: Array<{ step: number; side: 1 | -1; weight: number }>
  /** How many steps are of the very second the file begins in: other fills of that second can be missing. */
  torn: number
  /** The contracts the stops resting as the file begins protect, signed; 0: none rests. */
  resting: number
  /** The same of the stops still working as the file ends: the trade is open. */
  working: number
}

export interface SlotRead {
  /** For each order: the entry order of the trade it protects or closes; null: none in the file. */
  owner: Map<FileOrder, string | null>
  /** The fills that count, in the order they happened; one that ends the cut trade and opens another has its opening part. */
  fills: Array<{ order: FileOrder; qty: number }>
  /** The end of a trade the file does not begin: its fills, and the stops and targets that went with it. */
  hidden: FileOrder[]
  /** The file does not say what this account held at its start: nothing of it is read. */
  unclear: boolean
  /** The first moment its orders do not fit together as entries and exits, when it is not flat at the end either. */
  oddAt: number | null
}

const sideOf = (order: FileOrder): 1 | -1 => (order.side === 'buy' ? 1 : -1)
/** A stop, or a leg of a bracket, that the platform took. */
const protects = ({ order, paired }: Node): boolean => order.status !== 'rejected' && (isStop(order) || paired)

/**
 * Tie the orders of a bracket to their entry: a stop or a limit on the other side, placed in the
 * same second as the entry or as the entry's fill, that did not fill before it. A market order
 * protects nothing, and the legs of a bracket are no entry. A stop order counts as an entry only
 * for orders placed together with it.
 */
function link(orders: readonly FileOrder[]): Node[] {
  const placed = orders.filter((order) => order.placedAt !== null)
  const withOther = (order: FileOrder): boolean =>
    order.type !== 'market' && order.placedAt !== null && placed.some((other) => other !== order && other.side === order.side && other.type !== 'market' && isStop(other) !== isStop(order) && near(order.placedAt!, other.placedAt))
  const nodes: Node[] = orders.map((order) => ({ order, parent: null, children: [], paired: withOther(order) }))
  const late = Number.POSITIVE_INFINITY
  nodes.sort(
    (a, b) =>
      (a.order.placedAt ?? late) - (b.order.placedAt ?? late) ||
      Number(a.paired) - Number(b.paired) ||
      Number(isStop(a.order)) - Number(isStop(b.order)) ||
      (a.order.filledAt ?? late) - (b.order.filledAt ?? late) ||
      compareIds(a.order.id, b.order.id)
  )
  for (const [at, node] of nodes.entries()) {
    const when = node.order.placedAt
    if (when === null || node.order.type === 'market') continue
    let best: Node | null = null
    let bestGap = late
    for (let before = 0; before < at; before++) {
      const entry = nodes[before]!
      if (entry.parent !== null || entry.paired || entry.order.side === node.order.side || entry.order.placedAt === null) continue
      const together = near(when, entry.order.placedAt)
      const onFill = !isStop(entry.order) && isFilled(entry.order) && near(when, entry.order.filledAt)
      if (!together && !onFill) continue
      // What filled was protecting something that filled no later than it did.
      if (isFilled(node.order) && (!isFilled(entry.order) || entry.order.filledAt! > node.order.filledAt!)) continue
      const gap = Math.min(Math.abs(when - entry.order.placedAt), isFilled(entry.order) ? Math.abs(when - entry.order.filledAt!) : late)
      // The nearest; of two equally near, the one placed last.
      if (gap <= bestGap) {
        best = entry
        bestGap = gap
      }
    }
    if (best) {
      node.parent = best
      best.children.push(node)
    }
  }
  return nodes
}

/**
 * The fills in the order they happened. Of one second: what closes an older trade (a leg whose
 * entry filled before, a stop) first, then what was placed first, then the leg of an entry that
 * filled in this very second.
 */
function stepsOf(nodes: readonly Node[]): Step[] {
  return nodes
    .filter((node) => isFilled(node.order))
    .map((node) => {
      const t = node.order.filledAt!
      const rank = node.parent ? (node.parent.order.filledAt! < t ? 0 : 2) : node.children.length === 0 && isStop(node.order) ? 0 : 1
      return { node, t, rank, signed: sideOf(node.order) * node.order.filledQty }
    })
    .sort((a, b) => a.t - b.t || a.rank - b.rank || (a.node.order.placedAt ?? 0) - (b.node.order.placedAt ?? 0) || compareIds(a.node.order.id, b.node.order.id))
}

/** `startedAt`: the moment of the file's oldest row. An order placed before it was resting when the file begins. */
function slotOf(orders: readonly FileOrder[], startedAt: number | null): Slot {
  const nodes = link(orders)
  const steps = stepsOf(nodes)
  const sums = [0]
  for (const step of steps) sums.push(sums[sums.length - 1]! + step.signed)
  const at = new Map(steps.map((step, index) => [step.node, index]))
  const guards: Guard[] = []
  const tail = new Set<Node>()
  for (const node of nodes) {
    const { order } = node
    if (order.type === 'market' || order.placedAt === null || node.children.length > 0) continue
    const base = { node, side: sideOf(order) === 1 ? (-1 as const) : (1 as const), own: at.get(node) ?? null }
    if (node.parent) {
      const parent = at.get(node.parent)
      // An entry that never filled had nothing to protect; a target alone says less than a stop does.
      if (parent !== undefined && node.parent.children[0] === node) guards.push({ ...base, weight: node.parent.children.some((leg) => isStop(leg.order)) ? 3 : 1, after: parent, from: 0, to: 0 })
      continue
    }
    if (!protects(node)) continue
    const when = order.placedAt
    let from = 0
    while (from < steps.length && steps[from]!.t < when) from++
    let to = from
    while (to < steps.length && steps[to]!.t <= when) to++
    // A stop that was taken back in the moment a trade ended, or was resting as the file begins, was that trade's stop.
    const ended = order.doneAt != null && steps.some((step) => step.node.order.side === order.side && step.node !== node && withFill(order, step.t))
    const resting = startedAt !== null && when <= startedAt
    // Taken back as the file begins, with no exit to go with it: the trade it protected can have ended just before.
    if (startedAt !== null && resting && !ended && !isFilled(order) && order.doneAt != null && order.doneAt - startedAt <= TAIL_MS) {
      tail.add(node)
      continue
    }
    guards.push({ ...base, weight: node.paired ? 3 : ended || resting ? 2 : 1, after: null, from, to })
  }
  const torn = steps.filter((step) => step.t === startedAt).length
  const over: Slot['over'] = []
  steps.forEach((step, index) => {
    // Of several fills of one moment, the last.
    if (steps[index + 1]?.t === step.t) return
    const sameSide = nodes.filter((node) => node.order.side === step.node.order.side && node !== step.node && node.order.placedAt !== null && protects(node))
    const gone = sameSide.filter(({ order }) => !isFilled(order) && order.placedAt! < step.t && withFill(order, step.t))
    if (gone.length === 0 || sameSide.some(({ order }) => order.placedAt! <= step.t + AHEAD_MS && (order.doneAt == null || order.doneAt > step.t + 2 * SAME_SECOND_MS))) return
    // The other leg of the bracket that filled goes with it whatever else is held; anything else goes when the trade is over.
    const sibling = gone.every(({ order }) => near(order.placedAt!, step.node.order.placedAt))
    over.push({ step: index, side: step.node.order.side === 'buy' ? -1 : 1, weight: sibling ? 1 : 2 })
  })
  const resting = startedAt === null ? 0 : nodes.reduce((sum, { order, parent }) => (isStop(order) && order.status !== 'rejected' && parent === null && order.placedAt !== null && order.placedAt < startedAt && (order.doneAt == null || order.doneAt > startedAt + TAIL_MS) ? sum - sideOf(order) * order.qty : sum), 0)
  // A bracket of an entry that is still waiting protects nothing yet.
  const working = nodes.reduce((sum, { order, parent }) => (isStop(order) && order.status === 'working' && (parent === null || isFilled(parent.order)) ? sum - sideOf(order) * order.qty : sum), 0)
  const breaks: number[] = []
  for (let step = 1; step < steps.length; step++) if (tradingDayAt(steps[step]!.t, MARKET_ZONE) !== tradingDayAt(steps[step - 1]!.t, MARKET_ZONE)) breaks.push(step)
  return { nodes, steps, sums, guards, tail, breaks, over, torn, resting, working }
}

/** The entry an order was placed ahead of, when the account was flat: one resting on the other side, or one that filled a moment later. */
function awaited(slot: Slot, node: Node, to: number): Step | 'unfilled' | null {
  const when = node.order.placedAt!
  const next = slot.steps[to]
  if (next && next.node.order.side !== node.order.side && ((next.node.order.placedAt ?? next.t) <= when + SAME_SECOND_MS || next.t - when <= AHEAD_MS)) return next
  const waiting = slot.nodes.some(({ order }) => order.side !== node.order.side && order.type !== 'market' && !isFilled(order) && order.placedAt !== null && order.placedAt <= when && (order.doneAt ?? order.placedAt) >= when)
  return waiting ? 'unfilled' : null
}

/** Whether a stop or a bracket makes sense when the account held `start` as the file begins. */
function holds(slot: Slot, guard: Guard, start: number): boolean {
  const on = (step: number): boolean => Math.sign(start + slot.sums[step]!) === guard.side
  if (guard.own !== null && !on(guard.own)) return false
  if (guard.after !== null) return on(guard.after + 1)
  if (guard.own !== null && Math.abs(start + slot.sums[guard.own]!) < guard.node.order.filledQty) return false
  for (let step = guard.from; step <= guard.to; step++) if (on(step)) return true
  return start + slot.sums[guard.to]! === 0 && awaited(slot, guard.node, guard.to) !== null
}

/** Whether the first orders of the account are exits tied to an entry that is not in the file. */
function startsInside(slot: Slot): boolean {
  if (slot.guards.some((guard) => guard.node.paired && guard.after === null && guard.to === 0 && !holds(slot, guard, 0))) return true
  const [first, ...rest] = slot.steps
  // A stop is the first fill, it opened nothing he then closed, and everything after it is an entry with its bracket.
  return first !== undefined && isStop(first.node.order) && first.node.parent === null && first.node.children.length === 0 && slot.sums[slot.sums.length - 1] !== 0 && rest.every((step) => step.node.parent !== null || step.node.children.length > 0)
}

/** Another account's fill of the same order of the copier: the side it held after it. */
type Seen = ReadonlyMap<number, number>

/**
 * How much speaks against the account holding `start` as the file begins, "not flat at the end"
 * left aside. What does not fit in the very second the file begins in weighs little: a fill of
 * that second can be missing (`torn`: that is then so).
 */
function against(slot: Slot, start: number, seen: Seen): { sum: number; torn: boolean } {
  const after = (step: number): number => Math.sign(start + slot.sums[step + 1]!)
  let sum = 0
  let early = 0
  const add = (step: number, weight: number): void => {
    if (step < slot.torn) early += weight
    else sum += weight
  }
  for (const guard of slot.guards) if (!holds(slot, guard, start)) add(guard.after ?? guard.own ?? guard.to, guard.weight)
  for (const step of slot.breaks) if (start + slot.sums[step]! !== 0) add(step, 3)
  for (const { step, side, weight } of slot.over) if (after(step) === side) add(step, weight)
  if (slot.resting !== 0 && start !== slot.resting) add(0, Math.sign(start) === Math.sign(slot.resting) ? 1 : 2)
  if (slot.working !== 0 && Math.sign(start + slot.sums[slot.sums.length - 1]!) !== Math.sign(slot.working)) add(slot.steps.length, 3)
  // Accounts of one copier hold the same side after the same order.
  for (const [step, side] of seen) if (after(step) !== side) add(step, 2)
  return { sum: sum + Math.min(early, 1), torn: early > 0 }
}

/** How many stops he set himself are for another size than he then held: mostly they are for all of it. */
const misfits = (slot: Slot, start: number): number => slot.guards.filter((guard) => guard.after === null && isStop(guard.node.order) && start + slot.sums[guard.to]! !== guard.side * guard.node.order.qty).length

/** Whether something in the orders says how much was held, not only on which side: the stops for it, the fill that ended it, or the close of the day. */
const sized = (slot: Slot, start: number, seen: Seen): boolean =>
  start === slot.resting ||
  slot.breaks.some((step) => start + slot.sums[step]! === 0) ||
  slot.over.some(({ step }) => start + slot.sums[step + 1]! === 0) ||
  slot.guards.some((guard) => guard.after === null && isStop(guard.node.order) && start + slot.sums[guard.own ?? guard.to]! === guard.side * guard.node.order.qty) ||
  [...seen].some(([step, side]) => side === 0 && start + slot.sums[step + 1]! === 0)

/**
 * What the account held at the start of a file that is cut, and how much more speaks for it than
 * for anything else. null: the file does not say.
 */
function startOf(slot: Slot, seen: Seen): { start: number; torn: boolean; margin: number } | null {
  const last = slot.sums[slot.sums.length - 1]!
  const starts = new Set([0, -last, slot.resting, slot.working - last, ...slot.breaks.map((step) => -slot.sums[step]!), ...slot.over.map(({ step }) => -slot.sums[step + 1]!)])
  for (const [step, side] of seen) if (side === 0) starts.add(-slot.sums[step + 1]!)
  let low = Number.NEGATIVE_INFINITY
  let high = Number.POSITIVE_INFINITY
  for (const guard of slot.guards) {
    if (guard.after === null && guard.own === null) continue
    const step = guard.after !== null ? guard.after + 1 : guard.own!
    const need = guard.after !== null ? 1 : guard.node.order.filledQty
    if (guard.side === 1) low = Math.max(low, need - slot.sums[step]!)
    else high = Math.min(high, -need - slot.sums[step]!)
  }
  if (Number.isFinite(low)) starts.add(low)
  if (Number.isFinite(high)) starts.add(high)
  for (const guard of slot.guards) if (guard.after === null && isStop(guard.node.order)) starts.add(guard.side * guard.node.order.qty - slot.sums[guard.to]!)
  const costs = [...starts].map((start) => {
    const { sum: evidence, torn } = against(slot, start, seen)
    // He exports when he is done, unless a stop is still working.
    return { start, torn, evidence, sum: evidence + (start + last === slot.working ? 0 : 1) }
  })
  costs.sort((a, b) => a.sum - b.sum || Math.abs(a.start) - Math.abs(b.start))
  const best = costs[0]!
  if (best.start !== 0 && !sized(slot, best.start, seen)) return null
  let margin = Number.POSITIVE_INFINITY
  for (const other of costs.slice(1)) {
    // Held the same side at the start: only how much is open, and that is what a flat end tells.
    if (best.start !== 0 && best.start === -last && Math.sign(other.start) === Math.sign(best.start) && other.sum > best.sum && misfits(slot, other.start) >= misfits(slot, best.start)) continue
    // Where only its flat end speaks for it, he may as well have exported with a trade open.
    margin = Math.min(margin, best.start === 0 ? other.sum - best.sum : Math.min(other.sum - best.sum, other.evidence - best.evidence))
  }
  return margin > 0 ? { start: best.start, torn: best.torn, margin } : null
}

interface Span {
  side: 1 | -1
  openers: Set<Node>
  closers: Set<Node>
  first: Node
  tIn: number
  tOut: number
}

/** The slot read from the position it started with. `from`: the first step the file holds whole. */
function readFrom(slot: Slot, start: number, cut: boolean, from = 0): SlotRead {
  const fills: SlotRead['fills'] = []
  const hidden: FileOrder[] = []
  const spans: Span[] = []
  let before = start + slot.sums[from]!
  let position = 0
  let hiddenUntil = Number.NEGATIVE_INFINITY
  let now: Span | null = null
  for (const { node, t } of slot.steps.slice(0, from)) {
    hidden.push(node.order)
    hiddenUntil = t
  }
  for (const { node, t, signed } of slot.steps.slice(from)) {
    let left = signed
    if (before !== 0) {
      const after = before + signed
      // Through zero: what is left of it opens a trade of its own.
      left = Math.sign(after) === -Math.sign(before) ? after : 0
      before = Math.sign(after) === Math.sign(before) ? after : 0
      hiddenUntil = t
      if (left === 0) {
        hidden.push(node.order)
        continue
      }
    }
    fills.push({ order: node.order, qty: Math.abs(left) })
    const after: number = position + left
    if (now === null) {
      now = { side: Math.sign(left) as 1 | -1, openers: new Set([node]), closers: new Set(), first: node, tIn: t, tOut: Number.POSITIVE_INFINITY }
      spans.push(now)
    } else if (Math.sign(left) === now.side) now.openers.add(node)
    else {
      now.closers.add(node)
      if (Math.sign(after) !== now.side) {
        now.tOut = t
        now = null
        if (after !== 0) {
          now = { side: Math.sign(after) as 1 | -1, openers: new Set([node]), closers: new Set(), first: node, tIn: t, tOut: Number.POSITIVE_INFINITY }
          spans.push(now)
        }
      }
    }
    position = after
  }

  // Whose each order is.
  const opened = new Map<Node, Span>()
  const closed = new Map<Node, Span>()
  for (const span of spans) {
    for (const node of span.openers) opened.set(node, span)
    for (const node of span.closers) closed.set(node, span)
  }
  const owner = new Map<FileOrder, string | null>()
  const spanOf = (node: Node): Span | null => {
    const { order } = node
    const ends = closed.get(node)
    if (ends) return ends
    // It opened a trade, or was the end of one the file does not begin.
    if (isFilled(order) || order.type === 'market') return null
    const with_ = node.parent ? opened.get(node.parent) : undefined
    if (with_ && with_.side === -sideOf(order)) return with_
    if (node.parent && !isFilled(node.parent.order) && node.paired) return null
    const when = order.placedAt
    if (when === null || when <= hiddenUntil) return null
    const during = spans.filter((span) => span.side === -sideOf(order) && span.tIn <= when && when <= span.tOut)
    if (during.length > 0) return during.length === 1 ? during[0]! : null
    if (!isStop(order) && !node.paired) return null
    const to = slot.steps.findIndex((step) => step.t > when)
    const next = to === -1 ? null : awaited(slot, node, to)
    return next && next !== 'unfilled' ? (opened.get(next.node) ?? null) : null
  }
  for (const node of slot.nodes) {
    const span = spanOf(node)
    const entry = span ? (node.parent && span.openers.has(node.parent) ? node.parent : span.first) : node.parent && !isFilled(node.parent.order) ? node.parent : null
    owner.set(node.order, entry ? entry.order.id : null)
  }

  // The stops and targets that went with the hidden trade: placed before it was over, for a position on its side.
  if (cut) {
    for (const node of slot.tail) if (owner.get(node.order) === null) hidden.push(node.order)
    for (const guard of slot.guards) {
      const { order } = guard.node
      if (start !== 0 && !isFilled(order) && guard.after === null && owner.get(order) === null && guard.side === Math.sign(start) && order.placedAt! <= hiddenUntil) hidden.push(order)
    }
  }
  const odd = position === 0 ? undefined : slot.guards.find((guard) => guard.weight === 3 && !holds(slot, guard, start))
  const oddAt = odd === undefined ? null : odd.after !== null ? slot.steps[odd.after]!.t : odd.node.order.placedAt
  return { owner, fills, hidden, unclear: false, oddAt }
}

/**
 * Every account and contract of one export (one page, or several put together). `full`: the page
 * with the oldest orders holds as many as a page can, so older ones may be missing.
 */
export function readSlots(slots: ReadonlyMap<string, readonly FileOrder[]>, full: boolean): Map<string, SlotRead> {
  let startedAt: number | null = null
  for (const orders of slots.values()) for (const order of orders) if (order.doneAt != null) startedAt = Math.min(startedAt ?? order.doneAt, order.doneAt)
  const made = new Map([...slots].map(([key, orders]) => [key, slotOf(orders, startedAt)]))
  const out = new Map<string, SlotRead>()
  const cut = full || [...made.values()].some(startsInside)
  if (!cut) {
    for (const [key, slot] of made) out.set(key, readFrom(slot, 0, false))
    return out
  }

  // The account whose own orders say it most clearly first, then the others also by what it held after the same orders.
  const groupOf = (order: FileOrder): string => order.leaderId ?? order.id
  const groups = new Map<string, Array<{ key: string; step: number }>>()
  for (const [key, slot] of made) slot.steps.forEach((step, index) => groups.set(groupOf(step.node.order), [...(groups.get(groupOf(step.node.order)) ?? []), { key, step: index }]))
  const starts = new Map<string, { start: number; torn: boolean }>()
  const seenBy = (key: string): Seen => {
    const seen = new Map<number, number>()
    made.get(key)!.steps.forEach((step, index) => {
      const known = groups.get(groupOf(step.node.order))!.find((other) => other.key !== key && starts.has(other.key))
      if (!known) return
      const { start, torn } = starts.get(known.key)!
      if (!torn || known.step >= made.get(known.key)!.torn) seen.set(index, Math.sign(start + made.get(known.key)!.sums[known.step + 1]!))
    })
    return seen
  }
  for (;;) {
    let next: { key: string; start: number; torn: boolean; margin: number } | null = null
    for (const [key, slot] of made) {
      if (starts.has(key)) continue
      const found = startOf(slot, seenBy(key))
      if (found && (next === null || found.margin > next.margin)) next = { key, ...found }
    }
    if (next === null) break
    starts.set(next.key, next)
  }
  for (const [key, slot] of made) {
    const read = starts.get(key)
    out.set(key, read === undefined ? { owner: new Map(slot.nodes.map((node) => [node.order, null])), fills: [], hidden: [], unclear: true, oddAt: null } : readFrom(slot, read.start, true, read.torn ? slot.torn : 0))
  }
  return out
}
