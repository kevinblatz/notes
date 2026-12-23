/**
 * Made-up trading days, and a second, independent way to work out their trades.
 *
 * `makeDay` plays days of a trader and his copier: market and limit entries, brackets, stops and
 * targets placed by hand 0 to 60 seconds later, a stop moved or cancelled and placed again, adds,
 * partial exits, reversals through zero, several accounts and contracts, a trade still open at the
 * end. It writes the orders down as the copier's export lists them (tests/fixtures/tradesyncer) and
 * keeps the fills in the order they really happened, which the file does not say.
 *
 * `matchFills` is the other matcher: one contract at a time, first in first out, from flat. It shares
 * no code with src/shared/trades/import on purpose.
 *
 * Nothing here is real: accounts, ids, days and prices are made up.
 */
export const HEADER = 'id,account,leaderOrderId,contract,symbol,side,type,price,stopPrice,status,notifyType,currency,quantity,openTime,modifyTime,closingTime,fillTime,fillPrice,fillSize,ssboe,note,connectionId,connectionName,accountName'

/** Dollars for one point of one contract, in cents. */
export const POINT: Record<string, number> = { MES: 500, ES: 5000, MNQ: 200, NQ: 2000 }

export interface MadeOrder {
  id: string
  account: string
  leader: string
  root: string
  symbol: string
  side: 'buy' | 'sell'
  type: 'market' | 'limit' | 'stop'
  /** A limit's price, or a stop's level as the file ends up with it. */
  level: number
  status: 'Filled' | 'Canceled' | 'Working'
  qty: number
  open: number
  modified: number | null
  close: number | null
  fill: { at: number; price: number } | null
  /** The one piece of it the file names, when it filled in several. */
  piece?: number
  /** The trade (index within its account and contract) it was placed for, and the one it opened. */
  trade: number
  opens: number | null
  /** A stop or a target; the level it was placed at. */
  protective: boolean
  firstLevel: number
}

export interface MadeFill {
  id: string
  account: string
  symbol: string
  root: string
  side: 'buy' | 'sell'
  qty: number
  price: number
  at: number
}

export interface MadeDay {
  orders: MadeOrder[]
  /** In the order they happened, per account and contract. */
  fills: MadeFill[]
}

export interface MatchedTrade {
  account: string
  symbol: string
  direction: 'long' | 'short'
  /** The largest position held. */
  qty: number
  tIn: number
  tOut: number | null
  /** Average prices in 1/10,000 of a point. */
  entry: number
  exit: number | null
  cents: number | null
  ids: string[]
}

/** A small repeatable random source. */
export function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------- the other matcher

/** One contract at a time from `start` contracts held (0: flat): a trade is flat to flat. What closes contracts held from before is nobody's trade. */
export function matchFills(fills: readonly MadeFill[], start = 0): MatchedTrade[] {
  const slots = new Map<string, MadeFill[]>()
  for (const fill of fills) slots.set(`${fill.account} ${fill.symbol}`, [...(slots.get(`${fill.account} ${fill.symbol}`) ?? []), fill])
  const out: MatchedTrade[] = []
  for (const own of slots.values()) {
    let before = start
    let held = 0
    let most = 0
    let dir = 0
    let ins: number[] = []
    let outs: number[] = []
    let ids = new Set<string>()
    let tIn = 0
    const close = (tOut: number | null, first: MadeFill): void => {
      const mean = (prices: number[]): number => Math.round((prices.reduce((sum, price) => sum + Math.round(price * 10_000), 0) / prices.length))
      const cents = tOut === null ? null : Math.round(outs.reduce((sum, price) => sum + price, 0) * 100 - ins.reduce((sum, price) => sum + price, 0) * 100) * dir * (POINT[first.root]! / 100)
      out.push({ account: first.account, symbol: first.symbol, direction: dir > 0 ? 'long' : 'short', qty: most, tIn, tOut, entry: mean(ins), exit: tOut === null ? null : mean(outs), cents, ids: [...ids] })
      held = 0
      most = 0
      dir = 0
      ins = []
      outs = []
      ids = new Set()
    }
    for (const fill of own) {
      const side = fill.side === 'buy' ? 1 : -1
      for (let unit = 0; unit < fill.qty; unit++) {
        if (before !== 0 && Math.sign(before) !== side) {
          before += side
          continue
        }
        if (before !== 0) {
          before += side
          continue
        }
        if (dir === 0) {
          dir = side
          tIn = fill.at
        }
        ids.add(fill.id)
        if (side === dir) {
          held++
          most = Math.max(most, held)
          ins.push(fill.price)
        } else {
          held--
          outs.push(fill.price)
          if (held === 0) close(fill.at, fill)
        }
      }
    }
    if (dir !== 0) close(null, own[own.length - 1]!)
  }
  return out.sort((a, b) => a.tIn - b.tIn || (a.account < b.account ? -1 : a.account > b.account ? 1 : 0) || (a.symbol < b.symbol ? -1 : 1))
}

// ---------------------------------------------------------------- a made-up day

export type Style = 'bare' | 'bracket' | 'hand' | 'mixed'
export interface MakeOptions {
  seed: number
  accounts?: number
  /** Contracts the leader trades ("MESZ6"). */
  symbols?: string[]
  trades?: number
  style?: Style
  /** The last trade of each contract is still open at the export. */
  open?: boolean
  /** Whether an open trade's resting orders are in the file ("Working"). */
  working?: boolean
  adds?: number
  flips?: number
  partials?: number
  /** ms UTC of the first possible order. */
  from?: number
}

export const NAMES = ['APEX-000000-01', 'APEX-000000-02', 'APEX-000000-03', 'APEX-000000-04']

export function makeDay(options: MakeOptions): MadeDay {
  const next = random(options.seed)
  const int = (low: number, high: number): number => low + Math.floor(next() * (high - low + 1))
  const chance = (p: number): boolean => next() < p
  const accounts = NAMES.slice(0, options.accounts ?? 1)
  const symbols = options.symbols ?? ['MESZ6']
  const from = options.from ?? Date.UTC(2026, 10, 18, 14, 30, 0)
  let id = 500_000_000_000 + (options.seed % 1000) * 1_000_000
  const orders: MadeOrder[] = []
  const fills: MadeFill[] = []

  for (const symbol of symbols) {
    const root = symbol.slice(0, -2)
    const leaderOrders: MadeOrder[] = []
    const leaderFills: MadeOrder[] = []
    let t = from + int(0, 600) * 1000
    let last = -1
    let price = root.endsWith('NQ') ? 25_000 : 6_900
    const step = (): number => {
      price += int(-24, 24) * 0.25
      return price
    }
    /** A moment for a fill: never two of one contract in the same second, unless meant. */
    const later = (gap: number): number => {
      t = Math.max(t + gap * 1000, last + 1000)
      return t
    }
    const make = (patch: Partial<MadeOrder> & Pick<MadeOrder, 'side' | 'type' | 'qty' | 'open'>): MadeOrder => {
      const order: MadeOrder = { id: String(++id), account: accounts[0]!, leader: '', root, symbol, level: 0, status: 'Canceled', modified: null, close: null, fill: null, trade: 0, opens: null, protective: false, firstLevel: 0, ...patch }
      leaderOrders.push(order)
      return order
    }
    const fillIt = (order: MadeOrder, at: number, at_price: number): void => {
      order.status = 'Filled'
      order.fill = { at, price: at_price }
      order.close = at
      last = at
      t = at
      leaderFills.push(order)
    }
    const count = options.trades ?? int(1, 6)
    /** A reversal: the order that closed the last trade opened this one. */
    let carried: { side: 'buy' | 'sell'; qty: number; at: number } | null = null
    for (let trade = 0; trade < count; trade++) {
      const styles: Style[] = options.style && options.style !== 'mixed' ? [options.style] : ['bare', 'bracket', 'hand']
      const style = styles[int(0, styles.length - 1)]!
      const stillOpen = options.open === true && trade === count - 1
      const resting: MadeOrder[] = []
      let side: 'buy' | 'sell'
      let held: number
      let placed: number
      let bracketAt: number
      if (carried) {
        side = carried.side
        held = carried.qty
        placed = carried.at
        bracketAt = carried.at
        carried = null
      } else {
        side = chance(0.5) ? 'buy' : 'sell'
        held = int(1, 4)
        // Out and back in within the same second happens; otherwise some time passes.
        const again = trade > 0 && chance(0.06)
        if (!again) later(int(1, 900))
        if (!again && chance(0.35)) {
          placed = t
          const entry = make({ side, type: 'limit', qty: held, open: placed, level: step(), trade, opens: trade })
          t += int(1, 240) * 1000
          fillIt(entry, t, entry.level)
          // A bracket comes with the entry order, or when it fills.
          bracketAt = chance(0.5) ? placed : t
        } else {
          placed = t
          const entry = make({ side, type: 'market', qty: held, open: t, trade, opens: trade })
          fillIt(entry, t, step())
          bracketAt = t
        }
      }
      const out: 'buy' | 'sell' = side === 'buy' ? 'sell' : 'buy'
      const sign = side === 'buy' ? 1 : -1
      const openedAt = last
      const protect = (type: 'stop' | 'limit', at: number, qty: number, level: number): MadeOrder => {
        const order = make({ side: out, type, qty, open: at, level, trade, protective: true })
        order.firstLevel = level
        resting.push(order)
        return order
      }
      if (style === 'bracket') {
        if (chance(0.92)) protect('stop', bracketAt, held, price - sign * int(8, 40) * 0.25)
        protect('limit', bracketAt, held, price + sign * int(12, 80) * 0.25)
      } else if (style === 'hand') {
        const both = next()
        const at = openedAt + int(0, 60) * 1000
        if (both < 0.75) protect('stop', at, held, price - sign * int(8, 40) * 0.25)
        if (both > 0.35) protect('limit', chance(0.4) ? at : openedAt + int(0, 60) * 1000, held, price + sign * int(12, 80) * 0.25)
        t = Math.max(t, ...resting.map((order) => order.open))
      }
      // While it is open: adds, a stop moved, a stop cancelled and placed again, parts taken off.
      const adds = chance(options.adds ?? 0.3) ? int(1, 2) : 0
      for (let add = 0; add < adds; add++) {
        const qty = int(1, 2)
        later(int(1, 300))
        const order = make({ side, type: chance(0.8) ? 'market' : 'limit', qty, open: t, trade })
        if (order.type === 'limit') {
          order.level = step()
          t += int(1, 60) * 1000
          fillIt(order, t, order.level)
        } else fillIt(order, t, step())
        held += qty
        if (style === 'bracket' && chance(0.5)) {
          protect('stop', t, qty, price - sign * int(8, 40) * 0.25)
          protect('limit', t, qty, price + sign * int(12, 80) * 0.25)
        }
      }
      const stop = resting.find((order) => order.type === 'stop')
      if (stop && chance(0.25)) {
        later(int(1, 200))
        stop.modified = t
        stop.level += sign * int(1, 30) * 0.25
      } else if (stop && chance(0.25)) {
        later(int(1, 200))
        stop.close = t
        resting.splice(resting.indexOf(stop), 1)
        t += int(0, 3) * 1000
        protect('stop', t, held, stop.level + sign * int(1, 30) * 0.25)
      }
      if (stillOpen) {
        for (const order of resting) order.status = 'Working'
        if (chance(options.partials ?? 0.3) && held > 1) {
          later(int(1, 200))
          const part = int(1, held - 1)
          fillIt(make({ side: out, type: 'market', qty: part, open: t, trade }), t, step())
        }
        break
      }
      const parts = held > 1 && chance(options.partials ?? 0.35) ? Math.min(held, int(2, 3)) : 1
      for (let part = 1; part <= parts; part++) {
        const final = part === parts
        const qty = final ? held : int(1, held - (parts - part))
        later(int(1, 700))
        const candidates = resting.filter((order) => order.type === 'limit' || final)
        const flipping = final && trade < count - 1 && chance(options.flips ?? 0.12)
        if (!flipping && candidates.length > 0 && chance(0.7)) {
          const order = candidates[int(0, candidates.length - 1)]!
          order.qty = qty
          resting.splice(resting.indexOf(order), 1)
          fillIt(order, t, order.type === 'stop' && chance(0.2) ? order.level - sign * 0.25 : order.level)
          price = order.fill!.price
        } else {
          const turn = flipping ? int(1, 3) : 0
          fillIt(make({ side: out, type: 'market', qty: qty + turn, open: t, trade, opens: turn > 0 ? trade + 1 : null }), t, step())
          if (turn > 0) carried = { side: out, qty: turn, at: t }
        }
        held -= qty
      }
      for (const order of resting) order.close = last + (chance(0.2) ? 1000 : 0)
    }

    // The copies: the leader's orders a moment later, at their own price and size, sometimes without naming his order, sometimes a trade missed.
    const chained = new Set<number>()
    let held = 0
    for (const order of leaderFills) {
      const signed = order.side === 'buy' ? order.qty : -order.qty
      if (held !== 0 && Math.sign(held + signed) === -Math.sign(held)) {
        chained.add(order.trade)
        chained.add(order.trade + 1)
      }
      held += signed
    }
    orders.push(...leaderOrders)
    fills.push(...leaderFills.map(asFill))
    accounts.slice(1).forEach((account) => {
      const times = chance(0.25) ? 2 : 1
      const copyOf = new Map<MadeOrder, MadeOrder>()
      const missed = new Set<number>()
      const lag = new Map<number, number>()
      const trades = [...new Set(leaderOrders.map((order) => order.trade))]
      // One lag for a chain of trades that hold together, so the copy keeps the leader's order of things.
      let own = 0
      for (const trade of trades) {
        if (!chained.has(trade) && !sameSecond(leaderFills, trade)) {
          own = chance(0.3) ? 1000 : 0
          if (chance(0.08)) missed.add(trade)
        }
        lag.set(trade, own)
      }
      for (const order of leaderOrders) {
        if (missed.has(order.trade)) continue
        const late = lag.get(order.trade)!
        const slip = order.fill && order.type !== 'limit' && chance(0.3) ? (chance(0.5) ? 0.25 : -0.25) : 0
        // A copy's bracket is placed when its entry fills.
        const entry = order.protective ? leaderFills.find((fill) => fill.trade === order.trade && fill.side !== order.side) : undefined
        const open = order.protective && entry && order.open < entry.fill!.at ? entry.fill!.at : order.open
        copyOf.set(order, {
          ...order,
          id: String(++id),
          account,
          leader: chance(0.85) ? order.id : '',
          qty: order.qty * times,
          open: open + late,
          modified: order.modified === null ? null : order.modified + late,
          close: order.close === null ? null : order.close + late,
          fill: order.fill ? { at: order.fill.at + late, price: order.fill.price + slip } : null
        })
      }
      orders.push(...copyOf.values())
      for (const order of leaderFills) if (copyOf.has(order)) fills.push(asFill(copyOf.get(order)!))
    })
  }
  return { orders, fills }
}

/** Whether a trade touches the one before or after it within the same second (a copy then keeps one lag for both). */
function sameSecond(fills: readonly MadeOrder[], trade: number): boolean {
  const own = fills.filter((fill) => fill.trade === trade)
  return fills.some((fill) => fill.trade !== trade && own.some((mine) => Math.abs(mine.fill!.at - fill.fill!.at) <= 1000))
}

const asFill = (order: MadeOrder): MadeFill => ({ id: order.id, account: order.account, symbol: order.symbol, root: order.root, side: order.side, qty: order.qty, price: order.fill!.price, at: order.fill!.at })

// ---------------------------------------------------------------- the file

const clock = (ms: number | null): string => (ms === null ? '' : new Date(ms).toISOString().slice(0, 19).replace('T', ' '))

/** The day's orders as the export lists them: newest first by the time each was done with, rows of one second in no order. */
export function exported(orders: readonly MadeOrder[], seed = 1): MadeOrder[] {
  const next = random(seed)
  return orders
    .map((order) => ({ order, mix: next() }))
    .sort((a, b) => (b.order.close ?? Number.POSITIVE_INFINITY) - (a.order.close ?? Number.POSITIVE_INFINITY) || a.mix - b.mix)
    .map((item) => item.order)
}

export function csvOf(orders: readonly MadeOrder[]): string {
  const rows = orders.map((order) => {
    const filled = order.fill !== null
    return [
      order.id, order.account.replace(/\D/g, ''), order.leader, order.root, order.symbol, order.side === 'buy' ? 'long' : 'short', order.type,
      order.type === 'market' ? (order.fill?.price ?? 0) : order.type === 'stop' && filled ? order.fill!.price : order.level, order.type === 'stop' ? order.level : 0, order.status, filled ? 2 : 3, 'USD', order.qty,
      clock(order.open), clock(order.modified), clock(order.close), filled ? clock(order.fill!.at) : '', filled ? order.fill!.price : 0, filled ? (order.piece ?? order.qty) : 0, 0, '', '00000000-0000-4000-8000-000000000001', 'Demo', order.account
    ].join(',')
  })
  return [HEADER, ...rows].join('\r\n')
}

/** The stops and targets placed for a trade, in the order he placed them (its brackets' and the ones by hand). */
export function protectiveOf(day: MadeDay, trade: MatchedTrade): MadeOrder[] {
  const own = day.orders.filter((order) => order.account === trade.account && order.symbol === trade.symbol)
  const opened = own.find((order) => order.id === trade.ids[0])?.opens
  return own.filter((order) => order.protective && order.trade === opened).sort((a, b) => a.open - b.open || (a.id < b.id ? -1 : 1))
}
