/**
 * Trades already in the journal that the files at hand contradict. A file that holds a stretch of
 * an account's orders whole says every trade of that stretch; an entry an earlier import made
 * there, whose trade is not among them, was read wrong (an older version turned some days round),
 * or is the same trade seconds apart in another platform's file. It is never left beside the right
 * one: it becomes the trade the file has there, with everything of his kept.
 *
 *   coverOf    whether the files hold a stretch of an account's orders whole;
 *   readAgain  for each such entry, which of its accounts' trades are not in the files, and which
 *              of the files' trades it is.
 */
import type { Entry } from '../types'
import { platformName } from './entry'
import type { FileTrade, ParsedFile } from './types'

/** One trade in two platforms' files: the same account, side and root, opened within this. */
const SAME_TRADE_MS = 5_000

/** The files' own stretch for each account, from the first order done with to the last. Accounts a file leaves out are in none. */
export function coverOf(files: readonly ParsedFile[]): (account: string, from: number, to: number) => boolean {
  const spans: Array<{ accounts: Set<string>; from: number; to: number; holes: Map<string, number> }> = []
  for (const file of files) {
    if (file.kind !== 'orders' && file.kind !== 'fills') continue
    let from = Number.POSITIVE_INFINITY
    let to = Number.NEGATIVE_INFINITY
    const see = (at: number | null | undefined): void => {
      if (at == null) return
      from = Math.min(from, at)
      to = Math.max(to, at)
    }
    for (const order of file.orders) see(order.filledAt ?? order.doneAt)
    for (const fill of file.fills) see(fill.t)
    if (from > to) continue
    const unclear = new Set((file.unclear ?? []).map(platformName))
    // An account with a filled order that could not be read is whole only before it.
    const holes = new Map<string, number>()
    for (const hole of file.holes ?? []) holes.set(platformName(hole.account), Math.min(holes.get(platformName(hole.account)) ?? Number.POSITIVE_INFINITY, hole.from ?? Number.NEGATIVE_INFINITY))
    spans.push({ accounts: new Set(file.accounts.map(platformName).filter((name) => !unclear.has(name))), from: Math.max(from, file.completeFrom ?? from), to, holes })
  }
  return (account, from, to) => spans.some((span) => span.accounts.has(platformName(account)) && span.from <= from && to <= span.to && to < (span.holes.get(platformName(account)) ?? Number.POSITIVE_INFINITY))
}

/** What a trade's key says of it (build.ts `tradeKey`: account | root | direction | second); null for a key of another shape. */
function said(key: string): { root: string; direction: string; at: number } | null {
  const [root, direction, second] = key.replace(/#\d+$/, '').split('|').slice(-3)
  const at = Date.parse(second ?? '')
  return root !== undefined && direction !== undefined && Number.isFinite(at) ? { root, direction, at } : null
}

export interface ReadAgain {
  /** The accounts (as names are compared) of an entry's mark whose trade is not in the files, though they should have it. */
  gone: (entry: Entry) => ReadonlySet<string>
  /** The entry a group of the files' trades is, that an earlier import read wrong; null: none. */
  entryOf: (group: readonly FileTrade[]) => Entry | null
}

const NONE: ReadonlySet<string> = new Set()

/**
 * `groups`: the files' copied trades none of which is on an entry, in time order. `all`: every
 * trade of the files, the open ones too. An entry is given to one group, and a group one entry.
 */
export function readAgain(entries: readonly Entry[], groups: ReadonlyArray<readonly FileTrade[]>, all: readonly FileTrade[], covers: ReturnType<typeof coverOf>): ReadAgain {
  const known = new Set(all.map((trade) => `${platformName(trade.account)}|${trade.key}`))
  const named = new Set(all.map((trade) => platformName(trade.account)))
  interface Lost {
    entry: Entry
    name: string
    root: string
    direction: string
    at: number
    out: number
    /** The files hold its whole stretch: it is not there. Else it may only be a trade seconds away. */
    sure: boolean
  }
  const lost: Lost[] = []
  for (const entry of entries) {
    const mark = entry.data.imported
    if (!mark) continue
    for (const { account, key } of mark.trades) {
      const name = platformName(account)
      const own = known.has(`${name}|${key}`) || !named.has(name) ? null : said(key)
      if (!own) continue
      const out = Math.max(own.at, mark.tOut ?? own.at)
      lost.push({ entry, name, ...own, out, sure: covers(account, own.at, out) })
    }
  }
  lost.sort((a, b) => a.at - b.at)

  const given = new Map<readonly FileTrade[], Entry>()
  const used = new Set<Entry>()
  const near = new Map<Entry, Set<string>>()
  const pair = (fits: (item: Lost, trade: FileTrade) => boolean): void => {
    for (const group of groups) {
      if (given.has(group)) continue
      const item = lost.find((one) => !used.has(one.entry) && group.some((trade) => platformName(trade.account) === one.name && trade.root === one.root && fits(one, trade)))
      if (!item) continue
      given.set(group, item.entry)
      used.add(item.entry)
      near.set(item.entry, new Set(lost.filter((one) => one.entry === item.entry && (one.sure || group.some((trade) => platformName(trade.account) === one.name))).map((one) => one.name)))
    }
  }
  pair((item, trade) => item.direction === trade.direction && Math.abs(item.at - trade.tIn) <= SAME_TRADE_MS)
  // Read wrong from the same platform's orders: what it was made of are this trade's moments.
  pair((item, trade) => item.sure && item.entry.data.imported!.source === (trade.source ?? 'tradovate') && item.at <= (trade.tOut ?? trade.tIn) && trade.tIn <= item.out)

  const gone = new Map<Entry, Set<string>>()
  for (const item of lost) if (item.sure) gone.set(item.entry, (gone.get(item.entry) ?? new Set()).add(item.name))
  for (const [entry, names] of near) gone.set(entry, new Set([...(gone.get(entry) ?? []), ...names]))
  return { gone: (entry) => gone.get(entry) ?? NONE, entryOf: (group) => given.get(group) ?? null }
}
