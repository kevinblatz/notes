/**
 * Journal setup's pure part: every change the sheet makes to the config is one of these
 * functions, so each can be tested without a window. Nothing here deletes what an entry uses:
 * accounts and list items in use are archived, and resets archive what they cannot put back.
 *
 * The limits are sanitize.ts's (main applies them again on every write); they are applied here
 * too so that what the sheet shows is what will be stored.
 */
import type { InstrumentKey } from '@shared/risk'
import { legBook } from '@shared/trades/book'
import { MAX_ACCOUNTS, MAX_ALIASES, MAX_CONFIG_LIST, MAX_FEE_PER_SIDE, MAX_MONEY_CENTS, MAX_NAME, MAX_POINTS, MAX_RULE_TEXT } from '@shared/trades/sanitize'
import {
  ACCOUNT_COLORS,
  type Account,
  type AccountColor,
  type AccountGroup,
  type AccountKind,
  type Book,
  type Entry,
  type JournalConfig,
  type ListItem,
  type Rule,
  type Scope,
  type TimeWindow,
  type WindowKind
} from '@shared/trades/types'

/** The four word lists he edits under Lists. */
export type ListKey = 'setups' | 'confluences' | 'states' | 'mistakes'

/** The list the Lists section opens on: the one a picker's "Edit list…" names, else the one he saw last. */
export function openingList(asked: ListKey | null, last: ListKey): ListKey {
  return asked ?? last
}
export const LIST_KEYS: readonly ListKey[] = ['setups', 'confluences', 'states', 'mistakes']

/** How each list is named: the tab, one item ("a setup"), and the list in a sentence. */
export const LIST_NAMES: Record<ListKey, { tab: string; one: string; many: string }> = {
  setups: { tab: 'Setups', one: 'setup', many: 'setups' },
  confluences: { tab: 'Confluences', one: 'confluence', many: 'confluences' },
  states: { tab: 'States', one: 'state of mind', many: 'states of mind' },
  mistakes: { tab: 'Mistakes', one: 'mistake', many: 'mistakes' }
}

export const KIND_NAMES: Record<AccountKind, string> = { evaluation: 'Evaluation', funded: 'Funded', personal: 'Personal', sim: 'Sim' }
/** The kind as the start of a made-up name: "Apex Eval 1". */
const KIND_IN_NAMES: Record<AccountKind, string> = { evaluation: 'Eval', funded: 'Funded', personal: 'Personal', sim: 'Sim' }

export const COLOR_NAMES: Record<AccountColor, string> = { blue: 'Blue', violet: 'Violet', pink: 'Pink', amber: 'Amber', orange: 'Orange', gray: 'Gray' }

// ---------------------------------------------------------------- words

/** One line, as sanitize.ts stores it: spaces collapsed, ends trimmed, length capped. */
export function oneLine(text: string, max = MAX_NAME): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * "Also written as", typed as one line with commas between: "fvg, fair value gap, imbalance".
 * Each word once (whatever its case), never the name itself (the name always counts).
 */
export function splitAliases(text: string, name: string): string[] {
  const seen = new Set<string>([readKey(name)])
  const out: string[] = []
  for (const part of text.split(/[,;\n]/)) {
    const alias = oneLine(part)
    const key = readKey(alias)
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    out.push(alias)
    if (out.length >= MAX_ALIASES) break
  }
  return out
}

export function aliasText(aliases: readonly string[]): string {
  return aliases.join(', ')
}

/**
 * The words a name or an alias makes the reader look for, the way the reader splits them
 * (lower case, straight apostrophes, broken at anything but letters, digits and ' & ! / +).
 * Two items with the same key read the same words.
 */
export function readKey(text: string): string {
  return text
    .replace(/[‘’ʼ]/g, "'")
    .toLowerCase()
    .split(/[^a-z0-9'&!/+]+/)
    .filter(Boolean)
    .join(' ')
}

/** One word of an item that another item also answers to. */
export interface Clash {
  /** The words as he typed them on this item. */
  word: string
  otherList: ListKey
  otherName: string
}

/**
 * Items that would read the same words as another item, in the same list or another of the four.
 * Only items the reader uses count (archived ones are not read).
 */
export function listClashes(config: Pick<JournalConfig, ListKey>): Map<string, Clash[]> {
  const owners = new Map<string, Array<{ list: ListKey; item: ListItem; word: string }>>()
  for (const list of LIST_KEYS) {
    for (const item of config[list]) {
      if (item.archived) continue
      const keys = new Set<string>()
      for (const word of [item.name, ...item.aliases]) {
        const key = readKey(word)
        if (key === '' || keys.has(key)) continue
        keys.add(key)
        owners.set(key, [...(owners.get(key) ?? []), { list, item, word }])
      }
    }
  }
  const clashes = new Map<string, Clash[]>()
  for (const holders of owners.values()) {
    if (holders.length < 2) continue
    for (const holder of holders) {
      const others = holders.filter((other) => other !== holder)
      const found = clashes.get(`${holder.list}:${holder.item.id}`) ?? []
      for (const other of others) found.push({ word: holder.word, otherList: other.list, otherName: other.item.name })
      clashes.set(`${holder.list}:${holder.item.id}`, found)
    }
  }
  return clashes
}

/** The item of `list` already called `name` (or answering to it), if any. */
export function itemNamed(items: readonly ListItem[], name: string): ListItem | null {
  const key = readKey(name)
  if (key === '') return null
  return items.find((item) => readKey(item.name) === key) ?? null
}

// ---------------------------------------------------------------- accounts

/** How many live entries have a leg on each account. */
export function accountUse(entries: readonly Entry[]): Map<string, number> {
  const use = new Map<string, number>()
  for (const entry of entries) {
    const ids = new Set(entry.data.legs.map((leg) => leg.accountId).filter((id): id is string => id !== null))
    for (const id of ids) use.set(id, (use.get(id) ?? 0) + 1)
  }
  return use
}

/**
 * The trades from files whose part on this account is in `book`: what stays there when the account's
 * kind says the other calendar from now on. A trade he typed is in the calendar he made it in.
 */
export function accountTradesIn(entries: readonly Entry[], accountId: string, book: Book): Entry[] {
  return entries.filter(({ data }) => data.imported && data.legs.some((leg) => leg.accountId === accountId && legBook(leg, data) === book))
}

/** The colour fewest accounts wear (the six in their order on a tie), so new dots stay told apart. */
export function nextColor(accounts: readonly Pick<Account, 'color'>[]): AccountColor {
  let best: AccountColor = ACCOUNT_COLORS[0]!
  let fewest = Infinity
  for (const color of ACCOUNT_COLORS) {
    const worn = accounts.filter((account) => account.color === color).length
    if (worn < fewest) {
      fewest = worn
      best = color
    }
  }
  return best
}

const taken = (accounts: readonly Pick<Account, 'name'>[]): Set<string> => new Set(accounts.map((account) => account.name.trim().toLowerCase()))

/** "Apex Eval 1" to "Apex Eval 5": `count` names that are not taken yet, numbered from 1, skipping the taken ones. */
export function namesFor(firm: string, kind: AccountKind, count: number, accounts: readonly Pick<Account, 'name'>[]): string[] {
  const used = taken(accounts)
  const stem = oneLine(`${oneLine(firm)} ${KIND_IN_NAMES[kind]}`, MAX_NAME - 6)
  const names: string[] = []
  for (let n = 1; names.length < count && n < 100_000; n++) {
    const name = `${stem} ${n}`
    if (!used.has(name.toLowerCase())) names.push(name)
  }
  return names
}

/** A new account with a name nobody has yet ("Account 6") and the least worn colour. */
export function withNewAccount(config: JournalConfig, id: string): JournalConfig {
  if (config.accounts.length >= MAX_ACCOUNTS) return config
  const used = taken(config.accounts)
  let n = config.accounts.length + 1
  while (used.has(`account ${n}`)) n++
  const account: Account = { id, name: `Account ${n}`, firm: '', kind: 'evaluation', sizeCents: null, color: nextColor(config.accounts), archived: false }
  return { ...config, accounts: [...config.accounts, account] }
}

export interface SeveralAccounts {
  firm: string
  kind: AccountKind
  sizeCents: number | null
  count: number
}

/** "Add several…": `count` accounts of one firm, kind and size, named by `namesFor`, within the 200-account limit. */
export function withSeveralAccounts(config: JournalConfig, several: SeveralAccounts, makeId: () => string): JournalConfig {
  const room = Math.max(0, MAX_ACCOUNTS - config.accounts.length)
  const count = Math.min(Math.max(0, Math.floor(several.count)), room)
  if (count === 0) return config
  const accounts = [...config.accounts]
  for (const name of namesFor(several.firm, several.kind, count, config.accounts)) {
    accounts.push({ id: makeId(), name, firm: oneLine(several.firm), kind: several.kind, sizeCents: several.sizeCents, color: nextColor(accounts), archived: false })
  }
  return { ...config, accounts }
}

export function withAccount(config: JournalConfig, id: string, patch: Partial<Omit<Account, 'id'>>): JournalConfig {
  const at = config.accounts.findIndex((account) => account.id === id)
  if (at === -1) return config
  const accounts = [...config.accounts]
  accounts[at] = { ...accounts[at]!, ...patch }
  return { ...config, accounts }
}

/**
 * An account's "also written as" ("e1" for "Apex Eval 1"), split as a list item's are. Kept on
 * the account only when he gives some: emptied, the field goes (as the sanitiser stores it).
 */
export function withAccountAliases(config: JournalConfig, id: string, text: string): JournalConfig {
  const at = config.accounts.findIndex((account) => account.id === id)
  if (at === -1) return config
  const { aliases: _old, ...rest } = config.accounts[at]!
  const aliases = splitAliases(text, rest.name)
  const accounts = [...config.accounts]
  accounts[at] = aliases.length > 0 ? { ...rest, aliases } : rest
  return { ...config, accounts }
}

/**
 * An account without one of the names it has in imported files (Account.platformIds). The field
 * goes with its last name, as the sanitiser stores it; the next file with that account asks again.
 */
export function withoutPlatformId(config: JournalConfig, id: string, platformId: string): JournalConfig {
  const at = config.accounts.findIndex((account) => account.id === id)
  if (at === -1) return config
  const { platformIds: before, ...rest } = config.accounts[at]!
  if (!before?.includes(platformId)) return config
  const platformIds = before.filter((each) => each !== platformId)
  const accounts = [...config.accounts]
  accounts[at] = platformIds.length > 0 ? { ...rest, platformIds } : rest
  return { ...config, accounts }
}

/**
 * The lens after an account or a group it was on has gone: a lens on nothing would show no entry
 * anywhere in the tab, with nothing to say why. It falls back to the accounts left, or to all.
 */
function lensWithout(config: JournalConfig, gone: { accountId?: string; groupId?: string }): JournalConfig['ui'] {
  const scope = config.ui.lens.scope
  let next: Scope | null = null
  if (scope.type === 'group' && scope.groupId === gone.groupId) next = { type: 'all' }
  if (scope.type === 'accounts' && gone.accountId !== undefined && scope.accountIds.includes(gone.accountId)) {
    const left = scope.accountIds.filter((id) => id !== gone.accountId)
    next = left.length > 0 ? { type: 'accounts', accountIds: left } : { type: 'all' }
  }
  return next === null ? config.ui : { ...config.ui, lens: { ...config.ui.lens, scope: next }, activeViewId: null }
}

/** Remove an account no entry uses; it leaves every group and the lens too. (Main refuses it anyway while an entry uses it.) */
export function withoutAccount(config: JournalConfig, id: string): JournalConfig {
  if (!config.accounts.some((account) => account.id === id)) return config
  return {
    ...config,
    ui: lensWithout(config, { accountId: id }),
    accounts: config.accounts.filter((account) => account.id !== id),
    groups: config.groups.map((group) => (group.members.some((member) => member.accountId === id) ? { ...group, members: group.members.filter((member) => member.accountId !== id) } : group))
  }
}

// ---------------------------------------------------------------- groups

export function withNewGroup(config: JournalConfig, id: string): JournalConfig {
  if (config.groups.length >= MAX_CONFIG_LIST) return config
  const used = new Set(config.groups.map((group) => group.name.trim().toLowerCase()))
  let n = config.groups.length + 1
  while (used.has(`group ${n}`)) n++
  return { ...config, groups: [...config.groups, { id, name: `Group ${n}`, members: [] }] }
}

export function withGroup(config: JournalConfig, id: string, change: (group: AccountGroup) => AccountGroup): JournalConfig {
  const at = config.groups.findIndex((group) => group.id === id)
  if (at === -1) return config
  const next = change(config.groups[at]!)
  if (next === config.groups[at]) return config
  const groups = [...config.groups]
  groups[at] = next
  return { ...config, groups }
}

export function withoutGroup(config: JournalConfig, id: string): JournalConfig {
  return config.groups.some((group) => group.id === id) ? { ...config, groups: config.groups.filter((group) => group.id !== id), ui: lensWithout(config, { groupId: id }) } : config
}

export function withMember(group: AccountGroup, accountId: string): AccountGroup {
  return group.members.some((member) => member.accountId === accountId) ? group : { ...group, members: [...group.members, { accountId, contracts: null }] }
}

export function withoutMember(group: AccountGroup, accountId: string): AccountGroup {
  return group.members.some((member) => member.accountId === accountId) ? { ...group, members: group.members.filter((member) => member.accountId !== accountId) } : group
}

/** A member's usual size; null (or anything under 1) means "the entry's size". */
export function withMemberSize(group: AccountGroup, accountId: string, contracts: number | null): AccountGroup {
  const size = contracts === null || contracts < 1 ? null : Math.min(Math.floor(contracts), 100_000)
  return { ...group, members: group.members.map((member) => (member.accountId === accountId ? { ...member, contracts: size } : member)) }
}

// ---------------------------------------------------------------- rules

/** Past this many rules on, a quiet note (never a block): more rules than this are hard to keep in mind at once. */
export const RULES_SOFT_CEILING = 7

export const activeRuleCount = (rules: readonly Rule[]): number => rules.filter((rule) => rule.active && !rule.archived).length

export function withRule(config: JournalConfig, id: string, patch: Partial<Omit<Rule, 'id' | 'auto'>>): JournalConfig {
  const at = config.rules.findIndex((rule) => rule.id === id)
  if (at === -1) return config
  const rules = [...config.rules]
  const next = { ...rules[at]!, ...patch }
  // The time-window rule answers itself from his hours, so it stays off until they are set.
  if (next.auto === 'time-window' && config.profile.tradingWindow === null) next.active = false
  // An archived rule is never put on new entries.
  if (next.archived) next.active = false
  rules[at] = next
  return { ...config, rules }
}

/** A rule he wrote, on from the start (that is why he wrote it). */
export function withNewRule(config: JournalConfig, id: string, text: string): JournalConfig {
  const clean = oneLine(text, MAX_RULE_TEXT)
  if (clean === '' || config.rules.length >= MAX_CONFIG_LIST) return config
  return { ...config, rules: [...config.rules, { id, text: clean, aliases: [], active: true, archived: false, auto: null }] }
}

/** Move an item one place up (-1) or down (+1) among the items that are shown with it (`among`). */
export function moved<T extends { id: string }>(items: readonly T[], id: string, delta: -1 | 1, among: (item: T) => boolean = () => true): T[] {
  const shown = items.filter(among)
  const at = shown.findIndex((item) => item.id === id)
  const swap = shown[at + delta]
  if (at === -1 || !swap) return items as T[]
  const out = [...items]
  const a = out.indexOf(shown[at]!)
  const b = out.indexOf(swap)
  ;[out[a], out[b]] = [out[b]!, out[a]!]
  return out
}

/** His hours for the time-window rule. Clearing them switches that rule off. */
export function withTradingWindow(config: JournalConfig, window: { startMin: number; endMin: number } | null): JournalConfig {
  const next = { ...config, profile: { ...config.profile, tradingWindow: window } }
  if (window !== null) return next
  return { ...next, rules: config.rules.map((rule) => (rule.auto === 'time-window' && rule.active ? { ...rule, active: false } : rule)) }
}

// ---------------------------------------------------------------- lists

export function withItem(config: JournalConfig, list: ListKey, id: string, patch: Partial<Omit<ListItem, 'id'>>): JournalConfig {
  const at = config[list].findIndex((item) => item.id === id)
  if (at === -1) return config
  const items = [...config[list]]
  items[at] = { ...items[at]!, ...patch }
  return { ...config, [list]: items }
}

/**
 * Add an item by name. A name the list already has is not added twice: the item it names is
 * brought back instead when it was archived (`existing` says which).
 */
export function withNewItem(config: JournalConfig, list: ListKey, id: string, name: string): { config: JournalConfig; existing: ListItem | null } {
  const clean = oneLine(name)
  if (clean === '') return { config, existing: null }
  const existing = itemNamed(config[list], clean)
  if (existing) return { config: existing.archived ? withItem(config, list, existing.id, { archived: false }) : config, existing }
  if (config[list].length >= MAX_CONFIG_LIST) return { config, existing: null }
  return { config: { ...config, [list]: [...config[list], { id, name: clean, aliases: [], archived: false }] }, existing: null }
}

/**
 * "Reset to the starting list": the starting items as they first were (same ids, so old entries
 * follow), in their first order; every item he added stays, archived, so old entries still show it.
 */
export function resetList(items: readonly ListItem[], starting: readonly ListItem[]): ListItem[] {
  const startIds = new Set(starting.map((item) => item.id))
  const added = items.filter((item) => !startIds.has(item.id)).map((item) => (item.archived ? item : { ...item, archived: true }))
  return [...structuredClone(starting as ListItem[]), ...added]
}

/** True when the list already is the starting list (nothing to put back). */
export function isStartingList(items: readonly ListItem[], starting: readonly ListItem[]): boolean {
  const byId = new Map(items.map((item) => [item.id, item]))
  const startIds = new Set(starting.map((item) => item.id))
  return starting.every((item) => JSON.stringify(byId.get(item.id)) === JSON.stringify(item)) && items.every((item) => startIds.has(item.id) || item.archived)
}

// ---------------------------------------------------------------- times

export const WINDOW_KINDS: readonly WindowKind[] = ['session', 'killzone', 'macro']
export const WINDOW_NAMES: Record<WindowKind, { title: string; one: string }> = {
  session: { title: 'Sessions', one: 'session' },
  killzone: { title: 'Killzones', one: 'killzone' },
  macro: { title: 'Macros', one: 'macro' }
}

export function withWindow(config: JournalConfig, id: string, patch: Partial<Omit<TimeWindow, 'id' | 'kind'>>): JournalConfig {
  const at = config.windows.findIndex((window) => window.id === id)
  if (at === -1) return config
  const windows = [...config.windows]
  windows[at] = { ...windows[at]!, ...patch }
  return { ...config, windows }
}

export function withNewWindow(config: JournalConfig, id: string, kind: WindowKind): JournalConfig {
  if (config.windows.length >= MAX_CONFIG_LIST) return config
  const used = new Set(config.windows.map((window) => window.name.trim().toLowerCase()))
  const stem = `New ${WINDOW_NAMES[kind].one}`
  let name = stem
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem} ${n}`
  return { ...config, windows: [...config.windows, { id, name, kind, startMin: 9 * 60 + 30, endMin: 10 * 60 + 30 }] }
}

/** Sessions an entry names in words: those must stay, so their entries keep their session. */
export function sessionsInUse(entries: readonly Entry[]): Set<string> {
  return new Set(entries.map((entry) => entry.data.session).filter((id): id is string => id !== null))
}

export function withoutWindow(config: JournalConfig, id: string): JournalConfig {
  return config.windows.some((window) => window.id === id) ? { ...config, windows: config.windows.filter((window) => window.id !== id) } : config
}

/** "Reset to the starting times": the starting windows as they were; a session of his own that an entry names stays. */
export function resetWindows(windows: readonly TimeWindow[], starting: readonly TimeWindow[], inUse: ReadonlySet<string>): TimeWindow[] {
  const startIds = new Set(starting.map((window) => window.id))
  return [...structuredClone(starting as TimeWindow[]), ...windows.filter((window) => !startIds.has(window.id) && inUse.has(window.id))]
}

export function isStartingTimes(windows: readonly TimeWindow[], starting: readonly TimeWindow[]): boolean {
  return JSON.stringify(windows) === JSON.stringify(starting)
}

/** Minutes a window lasts on the clock, crossing midnight when it starts after it ends. */
export function windowLength(window: Pick<TimeWindow, 'startMin' | 'endMin'>): number {
  const length = (window.endMin - window.startMin + 1440) % 1440
  return length === 0 ? 1440 : length
}

// ---------------------------------------------------------------- the clock and the band

/** "New York" from "America/New_York"; "Indiana / Knox" from "America/Indiana/Knox". */
export function zonePlace(zone: string): string {
  const parts = zone.split('/')
  const place = parts.length > 1 ? parts.slice(1) : parts
  return place.map((part) => part.replace(/_/g, ' ')).join(' / ')
}

/** "America" from "America/New_York"; '' for "UTC". */
export function zoneRegion(zone: string): string {
  const parts = zone.split('/')
  return parts.length > 1 ? parts[0]!.replace(/_/g, ' ') : ''
}

/** Every zone the runtime knows (and the one in use), sorted by place, as he would look for it: "New York", not "America/…". */
export function knownZones(supported: readonly string[], current: string): string[] {
  const zones = new Set(supported)
  zones.add(current)
  zones.add('America/New_York')
  return [...zones].sort((a, b) => zonePlace(a).localeCompare(zonePlace(b)) || a.localeCompare(b))
}

/** Choices for the breakeven band, in hundredths of R: 0 to 0.50R by 0.05, and his own value when it is between. */
export function bandChoices(current: number): number[] {
  const choices = Array.from({ length: 11 }, (_, index) => index * 5)
  if (!choices.includes(current)) choices.push(current)
  return choices.sort((a, b) => a - b)
}

/** "0.10R" for 10. */
export function bandText(r100: number): string {
  return `${(r100 / 100).toFixed(2)}R`
}

// ---------------------------------------------------------------- fees and the usual stop

/** The profile with one market's fee per side set; emptied, the market leaves the setting (and the setting goes when none is left). */
export function withFee(config: JournalConfig, market: InstrumentKey, cents: number | null): JournalConfig {
  const { feePerSide: before, ...profile } = config.profile
  const fees = { ...(before ?? {}) }
  if (cents === null) delete fees[market]
  else fees[market] = Math.min(MAX_FEE_PER_SIDE, Math.abs(Math.round(cents)))
  return { ...config, profile: Object.keys(fees).length > 0 ? { ...profile, feePerSide: fees } : profile }
}

/** The profile with "my usual stop" for one family, in hundredths of a point; both emptied, the setting goes. */
export function withUsualStop(config: JournalConfig, family: 'sp' | 'nq', points: number | null): JournalConfig {
  const { usualStop: before, ...profile } = config.profile
  const next = { sp: before?.sp ?? null, nq: before?.nq ?? null, [family]: points === null || points < 1 ? null : Math.min(MAX_POINTS, Math.round(points)) }
  return { ...config, profile: next.sp === null && next.nq === null ? profile : { ...profile, usualStop: next } }
}

// ---------------------------------------------------------------- an account's size

/** "50k", "150K", "$50,000", "50000", "1.5m": an account's nominal size in cents; null when it cannot be read. */
export function parseSize(text: string): number | null {
  const match = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*([km])?$/i.exec(text.trim())
  if (!match) return null
  const whole = Number(match[1]!.replace(/,/g, ''))
  const hundredths = match[2] ? Number(match[2].padEnd(2, '0')) : 0
  const scale = match[3] ? (match[3].toLowerCase() === 'k' ? 1_000 : 1_000_000) : 1
  // Cents stay whole: 1.5k is 150,000 cents; $2,500.50 is 250,050.
  const cents = whole * scale * 100 + hundredths * scale
  return Number.isSafeInteger(cents) && cents >= 1 && cents <= MAX_MONEY_CENTS ? cents : null
}

/** "50k" for 5,000,000 cents; "$2,500" when it is not whole thousands. */
export function sizeText(cents: number | null): string {
  if (cents === null) return ''
  if (cents % 100_000 === 0) return `${cents / 100_000}k`
  return `$${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
}
