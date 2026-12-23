/** The journal's setup, the arrangement of the board, the pins and the kept candles, changed on both computers (docs/SYNC.md). */
import { DEFAULT_TIME_ZONE, defaultJournalConfig } from '../trades/defaults'
import { sameAccounts } from '../trades/together'
import type { AccountGroup, ImportPrefs, JournalConfig, ListItem } from '../trades/types'
import { canon } from './canon'
import { inOrder, mergeKeyed, mergeSet, pickEach, same } from './three'
import type { Merged, Sides } from './types'
import type { BoardValue } from './values'

/** A day of candles as the store packs it (main/store/candles.ts). */
interface PackedDay {
  day: string
  symbol: string
  minutes: number
  bytes: Uint8Array
}

const byId = (item: { id: string }): string => item.id

/** One thing of a list he edits: each field from the side that changed it, its other spellings from both. */
function item<T extends object>(base: T | undefined, a: T, b: T): T {
  const merged = pickEach(base, a, b) as Record<string, unknown>
  const [was, one, two] = [base, a, b] as Array<Record<string, unknown> | undefined>
  for (const field of ['aliases', 'strong', 'platformIds']) {
    if (Array.isArray(one![field]) && Array.isArray(two![field])) merged[field] = mergeSet(was?.[field] as string[] | undefined, one![field] as string[], two![field] as string[])
  }
  return merged as T
}

const group = (base: AccountGroup | undefined, a: AccountGroup, b: AccountGroup): AccountGroup => ({
  ...pickEach(base, a, b),
  members: mergeKeyed(base?.members, a.members, b.members, (member) => member.accountId, (was, one, two) => pickEach(was, one, two))
})

/** At most what the app keeps of each (types.ts `ImportPrefs`). */
const MOST_DISMISSED = 40

function importing(base: ImportPrefs | undefined, a: ImportPrefs | undefined, b: ImportPrefs | undefined): ImportPrefs | undefined {
  if (!a || !b) return a ?? b
  return { ...pickEach(base, a, b), dismissed: mergeSet(base?.dismissed, a.dismissed, b.dismissed).slice(-MOST_DISMISSED) }
}

/**
 * An account each computer made for itself (the same file brought in on both) is one: the smaller id
 * stays. By the id that goes.
 */
function oneAccount(a: JournalConfig, b: JournalConfig): Map<string, string> {
  const found = new Map<string, string>()
  for (const [id, other] of sameAccounts(a.accounts, b.accounts)) found.set(id > other ? id : other, id > other ? other : id)
  return found
}

/** The same with those ids in it. */
export const withIds = <T>(value: T, map: ReadonlyMap<string, string>): T => JSON.parse(JSON.stringify(value), (_name, said: unknown) => (typeof said === 'string' ? (map.get(said) ?? said) : said)) as T

function onIds(config: JournalConfig, map: ReadonlyMap<string, string>): JournalConfig {
  const { accounts } = config
  const now = (id: string): string => map.get(id) ?? id
  return {
    ...config,
    accounts: accounts.map((account) => ({ ...account, id: now(account.id) })).filter((account, index, all) => all.findIndex((one) => one.id === account.id) === index),
    groups: config.groups.map((group) => ({ ...group, members: group.members.map((member) => ({ ...member, accountId: now(member.accountId) })) })),
    // What a kept view shows can be one account.
    views: withIds(config.views, map)
  }
}

/**
 * With no version both have had, the setup every journal starts with is the one: what he took out of
 * the starting lists on one computer does not come back from the other, where nobody touched them.
 */
export function mergeConfig(sides: Sides<JournalConfig>): Merged<JournalConfig> {
  const sorted = inOrder(sides)
  if (same(sorted.a, sorted.b)) return { value: sorted.b }
  const ids = oneAccount(sorted.a, sorted.b)
  const [a, b, was] = [sorted.a, sorted.b, sorted.base ?? defaultJournalConfig(DEFAULT_TIME_ZONE, 0)].map((config) => (ids.size > 0 ? onIds(config, ids) : config)) as [JournalConfig, JournalConfig, JournalConfig]
  const words = (list: 'setups' | 'confluences' | 'states' | 'mistakes'): ListItem[] => mergeKeyed(was[list], a[list], b[list], byId, item)
  const value: JournalConfig = {
    ...pickEach(was, a, b),
    profile: pickEach(was.profile, a.profile, b.profile),
    accounts: mergeKeyed(was.accounts, a.accounts, b.accounts, byId, item),
    groups: mergeKeyed(was.groups, a.groups, b.groups, byId, group),
    rules: mergeKeyed(was.rules, a.rules, b.rules, byId, item),
    setups: words('setups'),
    confluences: words('confluences'),
    states: words('states'),
    mistakes: words('mistakes'),
    windows: mergeKeyed(was.windows, a.windows, b.windows, byId, item),
    views: mergeKeyed(was.views, a.views, b.views, byId, item),
    ui: pickEach(was.ui, a.ui, b.ui)
  }
  // A group holds only accounts there are: one may have been taken out on the other computer.
  const accounts = new Set(value.accounts.map(byId))
  value.groups = value.groups.map((one) => (one.members.every((member) => accounts.has(member.accountId)) ? one : { ...one, members: one.members.filter((member) => accounts.has(member.accountId)) }))
  const imports = importing(was.importing, a.importing, b.importing)
  if (imports) value.importing = imports
  return { value }
}

/**
 * The later arrangement, with the notes it lacks after the neighbour they had. Every note either has
 * is in it, also one that is in Trash by now: who puts it on the board leaves those out, and knows
 * better than an arrangement which notes live.
 */
export function mergeBoard(sides: Sides<BoardValue>): Merged<BoardValue> {
  const { a, b } = inOrder(sides)
  const rows = b.map((row) => [...row])
  const has = new Set(rows.flat())
  let after = -1
  for (const row of a) {
    const lacks = row.filter((id) => !has.has(id))
    const beside = rows.findIndex((other) => other.some((id) => row.includes(id)))
    if (beside >= 0) after = beside
    if (lacks.length === 0) continue
    lacks.forEach((id) => has.add(id))
    // It stood side by side with a note that is alone in its row now.
    if (beside >= 0 && lacks.length === 1 && rows[beside]!.length === 1) rows[beside] = [...row]
    else rows.splice(++after, 0, lacks)
  }
  return { value: rows }
}

/** What either has pinned, but for what one of them unpinned. */
export function mergePins(sides: Sides<string[]>): Merged<string[]> {
  const { base, a, b } = inOrder(sides)
  return { value: mergeSet(base, a, b) }
}

/** The fuller day. */
export function mergeCandles({ here, theirs }: Sides<PackedDay>): Merged<PackedDay> {
  if (here.minutes !== theirs.minutes) return { value: here.minutes > theirs.minutes ? here : theirs }
  return { value: canon(here) >= canon(theirs) ? here : theirs }
}

