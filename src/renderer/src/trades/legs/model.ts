/**
 * What the legs editor does to an entry's legs, as plain functions (no React, no store).
 *
 * Every function takes the entry's data as it is and returns the legs as they should now be;
 * the editor hands them to `setByHand(data, 'legs', legs)`, so provenance and the end of a total
 * read from words stay solved in reader/apply.ts. Money is in cents and is only ever shared out
 * by math.ts `splitTotal` (largest remainder), so the parts always add up to the cent.
 *
 * Sizes and sharing (spec 3.4):
 *   - an account's stepper at 0 takes the account off the entry; above 0 it is on, with that size;
 *   - a net that was shared out of a total (`netFrom: 'split'`) is shared again whenever a size
 *     changes; a typed net is never touched;
 *   - a total typed on the All row is shared out by size over the legs that took it.
 *
 * Fees: a leg from a file keeps what its fills add up to whatever is typed as its fee, so a fee
 * typed, changed or emptied here changes the net by exactly that. Until one is typed, and when the
 * file has none, the fee is his setting's (math.ts `legNet`): shown grey, never stored here.
 */

type Fees = Pick<Profile, 'feePerSide'>
import { entryNet, fileGross, inNoFigure, isSaidOnly, legAccounts, legContracts, legNet, legSize, splitTotal, usualFee, type LegNet } from '@shared/trades/math'
import { ACCOUNT_COLORS, type Account, type AccountColor, type AccountGroup, type AccountKind, type Entry, type EntryData, type JournalConfig, type Leg, type Profile } from '@shared/trades/types'
import { amount, count, money, type Unit } from '../format'

export type LegStatus = Leg['status']
export type MakeId = () => string

export const STATUS_WORDS: Record<LegStatus, string> = { taken: 'Taken', skipped: 'Skipped', 'copier-missed': 'Copier missed' }
export const LEG_STATUSES: readonly LegStatus[] = ['taken', 'skipped', 'copier-missed']

/** The most contracts a stepper goes to: well past any prop account's limit, short of a typo's 2000. */
export const MAX_CONTRACTS = 999

const clampContracts = (value: number): number => Math.max(0, Math.min(MAX_CONTRACTS, Math.round(value)))

function blankLeg(id: string, accountId: string, contracts: number): Leg {
  return { id, accountId, unnamed: null, contracts, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null }
}

// ---------------------------------------------------------------- what the editor lists

export interface AccountRow {
  account: Account
  /** The entry's leg on this account; null when the account is not on it. */
  leg: Leg | null
}

/**
 * Every account he can put on the entry, in his own order: the ones not archived, and an
 * archived one only when this entry already uses it (archived accounts leave the pickers).
 */
export function accountRows(data: Pick<EntryData, 'legs'>, config: Pick<JournalConfig, 'accounts'>): AccountRow[] {
  const legOf = new Map(data.legs.filter((leg) => leg.accountId !== null).map((leg) => [leg.accountId!, leg]))
  return config.accounts.filter((account) => !account.archived || legOf.has(account.id)).map((account) => ({ account, leg: legOf.get(account.id) ?? null }))
}

/**
 * The setup as the editor of a trade in both calendars needs it: `seen` is what the calendar showing
 * sees of the `whole` (shared/trades/book.ts). An account that took it in the other calendar is
 * changed there, so it is not offered here as one that did not.
 */
export function configHere<C extends Pick<JournalConfig, 'accounts'>>(config: C, whole: Pick<EntryData, 'legs'>, seen: Pick<EntryData, 'legs'>): C {
  const own = new Set(seen.legs.map((leg) => leg.id))
  const elsewhere = new Set(whole.legs.filter((leg) => !own.has(leg.id)).map((leg) => leg.accountId))
  return elsewhere.size === 0 ? config : { ...config, accounts: config.accounts.filter((account) => !elsewhere.has(account.id)) }
}

/** Legs on accounts the journal no longer has (removed since): shown by name "Account removed", never dropped silently. */
export function orphanLegs(data: Pick<EntryData, 'legs'>, config: Pick<JournalConfig, 'accounts'>): Leg[] {
  return data.legs.filter((leg) => leg.accountId !== null && !config.accounts.some((account) => account.id === leg.accountId))
}

export function unnamedLegs(data: Pick<EntryData, 'legs'>): Leg[] {
  return data.legs.filter((leg) => leg.accountId === null && leg.unnamed !== null)
}

/**
 * The money a leg with no net of its own works out to, the Net field's grey hint ("+$45"). None
 * for an entry with no money of its own (math.ts `inNoFigure`): a trade no file brought yet is his
 * words, not a fill, and a setup he did not take was never on an account.
 */
export function workedNet(leg: Leg, data: EntryData, profile: Fees): LegNet | null {
  return leg.netCents !== null || inNoFigure(data) ? null : legNet(leg, data, profile)
}

/** What the Net field of a leg holds: the money it is counted with (a file's leg less its fee), null when none is typed or brought by a file. */
export function netField(leg: Leg, data: EntryData, profile: Fees): number | null {
  return leg.netCents === null ? null : (legNet(leg, data, profile)?.cents ?? leg.netCents)
}

/** What the Fees field of a leg holds: the file's fee or the one he typed; and, grey while there is none, what his fee setting takes off. */
export function feesField(leg: Leg, data: EntryData, profile: Fees): { cents: number | null; usual: number | null } {
  if (leg.feesCents !== null && leg.feesFrom !== 'setting') return { cents: leg.feesCents, usual: null }
  const counted = leg.netCents !== null ? leg.netFrom === 'file' : workedNet(leg, data, profile) !== null
  return { cents: null, usual: counted ? usualFee(leg, data, profile) : null }
}

/** A leg with fees typed on it, or emptied (null). What a file's fills add up to stays: only the fee taken off it changes. */
function withFees(leg: Leg, cents: number | null): Leg {
  const gross = fileGross(leg)
  const { feesFrom: _setting, ...rest } = leg
  return { ...rest, feesCents: cents, ...(gross === null ? {} : { netCents: gross - (cents ?? 0) }) }
}

/** A leg whose net he now says himself: a fee only the setting gave it is no part of that. */
function withNet(leg: Leg, netCents: number | null, netFrom: Leg['netFrom']): Leg {
  const { feesFrom, ...rest } = leg
  return { ...rest, netCents, netFrom, feesCents: feesFrom === 'setting' ? null : leg.feesCents }
}

// ---------------------------------------------------------------- sizes

/** Shares the nets that were shared out of a total again, by the sizes the legs have now. */
export function reshare(legs: readonly Leg[], data: Pick<EntryData, 'contracts'>): Leg[] {
  const split = legs.filter((leg) => leg.netFrom === 'split' && leg.netCents !== null && leg.status === 'taken')
  if (split.length < 2) return [...legs]
  const total = split.reduce((sum, leg) => sum + leg.netCents!, 0)
  const parts = splitTotal(total, split.map((leg) => legSize(leg, data)))
  const shared = new Map(split.map((leg, index) => [leg.id, parts[index]!]))
  return legs.map((leg) => (shared.has(leg.id) && shared.get(leg.id) !== leg.netCents ? { ...leg, netCents: shared.get(leg.id)! } : leg))
}

/** An account's stepper: 0 takes it off the entry, more puts it on with that size. */
export function setAccountContracts(data: EntryData, accountId: string, contracts: number, makeId: MakeId): Leg[] {
  const size = clampContracts(contracts)
  const at = data.legs.findIndex((leg) => leg.accountId === accountId)
  let legs: Leg[]
  if (size === 0) legs = data.legs.filter((leg) => leg.accountId !== accountId)
  else if (at < 0) legs = [...data.legs, blankLeg(makeId(), accountId, size)]
  else legs = data.legs.map((leg, index) => (index === at ? { ...leg, contracts: size } : leg))
  return reshare(legs, data)
}

/** The stepper of one leg (an unnamed leg: contracts on each of its accounts). 0 takes the leg off. */
export function setLegContracts(data: EntryData, legId: string, contracts: number): Leg[] {
  const size = clampContracts(contracts)
  const legs = size === 0 ? data.legs.filter((leg) => leg.id !== legId) : data.legs.map((leg) => (leg.id === legId ? { ...leg, contracts: size } : leg))
  return reshare(legs, data)
}

/** The All row's stepper: every leg the same size (at least one contract: All never takes every account off). */
export function setAllContracts(data: EntryData, contracts: number): Leg[] {
  const size = Math.max(1, clampContracts(contracts))
  return reshare(
    data.legs.map((leg) => (leg.contracts === size ? leg : { ...leg, contracts: size })),
    data
  )
}

/** What the All row's stepper shows: the size every leg has, or null when they differ. */
export function commonContracts(data: Pick<EntryData, 'legs' | 'contracts'>): number | null {
  const sizes = new Set(data.legs.map((leg) => legContracts(leg, data)))
  if (sizes.size !== 1) return null
  return [...sizes][0] ?? null
}

// ---------------------------------------------------------------- status

export function setLegStatus(data: EntryData, legId: string, status: LegStatus): Leg[] {
  return data.legs.map((leg) => (leg.id === legId && leg.status !== status ? { ...leg, status } : leg))
}

export function setAllStatus(data: EntryData, status: LegStatus): Leg[] {
  return data.legs.map((leg) => (leg.status === status ? leg : { ...leg, status }))
}

/** The status every leg has, or null when they differ. */
export function commonStatus(data: Pick<EntryData, 'legs'>): LegStatus | null {
  const statuses = new Set(data.legs.map((leg) => leg.status))
  return statuses.size === 1 ? ([...statuses][0] ?? null) : null
}

// ---------------------------------------------------------------- money

/** A net typed on one leg: it wins over anything worked out or shared out. Emptied: worked out again. */
export function setLegNet(data: EntryData, legId: string, cents: number | null): Leg[] {
  return data.legs.map((leg) => (leg.id === legId ? withNet(leg, cents, cents === null ? null : 'typed') : leg))
}

/**
 * A total typed on the All row: shared out by size over the legs that took it, each marked
 * "split by size" until typed over. Emptied: every net is worked out again.
 */
export function shareTotal(data: EntryData, totalCents: number | null): Leg[] {
  if (totalCents === null) return data.legs.map((leg) => (leg.netCents === null && leg.netFrom === null ? leg : withNet(leg, null, null)))
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  if (taken.length === 0) return [...data.legs]
  const parts = splitTotal(totalCents, taken.map((leg) => legSize(leg, data)))
  const shared = new Map(taken.map((leg, index) => [leg.id, parts[index]!]))
  return data.legs.map((leg) => (shared.has(leg.id) ? withNet(leg, shared.get(leg.id)!, taken.length > 1 ? 'split' : 'typed') : leg))
}

/** The All row's net: the sum of the legs that took it, when every one of them has a net typed, shared or from a file. */
export function typedTotal(data: EntryData, profile: Fees): number | null {
  const nets = data.legs.filter((leg) => leg.status === 'taken').map((leg) => netField(leg, data, profile))
  return nets.length === 0 || nets.some((cents) => cents === null) ? null : nets.reduce((sum: number, cents) => sum + cents!, 0)
}

/** Fees of one whole leg; empty is unknown (results then read "before fees"), never zero. */
export function setLegFees(data: EntryData, legId: string, cents: number | null): Leg[] {
  return data.legs.map((leg) => (leg.id === legId ? withFees(leg, cents === null ? null : Math.abs(cents)) : leg))
}

/** Fees typed on the All row are fees on each account: a leg of three accounts pays three times. */
export function setAllFees(data: EntryData, eachCents: number | null): Leg[] {
  return data.legs.map((leg) => withFees(leg, eachCents === null ? null : Math.abs(eachCents) * Math.max(1, legAccounts(leg))))
}

/** What the All row's fees show: the fees on each account when every leg pays the same, else none (`feesField` for all of them). */
export function commonFees(data: EntryData, profile: Fees): { cents: number | null; usual: number | null } {
  const common = (key: 'cents' | 'usual'): number | null => {
    const each = data.legs.map((leg) => {
      const cents = feesField(leg, data, profile)[key]
      return cents === null ? null : cents / Math.max(1, legAccounts(leg))
    })
    return each.length > 0 && each.every((value) => value !== null && value === each[0] && Number.isInteger(value)) ? each[0]! : null
  }
  return { cents: common('cents'), usual: common('usual') }
}

// ---------------------------------------------------------------- groups and last time

export type GroupState = 'all' | 'some' | 'none'

/** Whether every account of a group is on the entry (as a named leg), some are, or none. */
export function groupState(data: Pick<EntryData, 'legs'>, group: AccountGroup, config: Pick<JournalConfig, 'accounts'>): GroupState {
  const members = liveMembers(group, config)
  if (members.length === 0) return 'none'
  const on = members.filter((member) => data.legs.some((leg) => leg.accountId === member.accountId)).length
  return on === 0 ? 'none' : on === members.length ? 'all' : 'some'
}

function liveMembers(group: AccountGroup, config: Pick<JournalConfig, 'accounts'>): AccountGroup['members'] {
  return group.members.filter((member) => config.accounts.some((account) => account.id === member.accountId && !account.archived))
}

/**
 * One click on a group: when all of it is on the entry, it comes off; otherwise every account
 * of it goes on with the group's usual size (or the size it already had, or one contract).
 */
export function toggleGroup(data: EntryData, group: AccountGroup, config: Pick<JournalConfig, 'accounts'>, makeId: MakeId): Leg[] {
  const members = liveMembers(group, config)
  if (groupState(data, group, config) === 'all') {
    const ids = new Set(members.map((member) => member.accountId))
    return reshare(
      data.legs.filter((leg) => leg.accountId === null || !ids.has(leg.accountId)),
      data
    )
  }
  let legs = [...data.legs]
  for (const member of members) {
    const at = legs.findIndex((leg) => leg.accountId === member.accountId)
    if (at < 0) legs.push(blankLeg(makeId(), member.accountId, member.contracts ?? data.contracts ?? 1))
    else if (member.contracts !== null && legContracts(legs[at]!, data) !== member.contracts) legs[at] = { ...legs[at]!, contracts: member.contracts }
  }
  legs = reshare(legs, data)
  return legs
}

/** The entry logged last before this one that had accounts on it (any other one when none was before). */
export function lastWithLegs(entries: readonly Entry[], current: Pick<Entry, 'id' | 'data'>): Entry | null {
  let before: Entry | null = null
  let any: Entry | null = null
  for (const entry of entries) {
    if (entry.id === current.id || entry.data.legs.length === 0 || entry.data.draft) continue
    if (!any || entry.data.loggedAt > any.data.loggedAt) any = entry
    if (entry.data.loggedAt <= current.data.loggedAt && (!before || entry.data.loggedAt > before.data.loggedAt)) before = entry
  }
  return before ?? any
}

/**
 * "Same as last time": the accounts and sizes of that entry, taken, with no results of their
 * own. Accounts archived or removed since are left out. Null when nothing would be left.
 */
export function sameAsLast(last: Pick<EntryData, 'legs' | 'contracts'> | null, config: Pick<JournalConfig, 'accounts'>, makeId: MakeId): Leg[] | null {
  if (!last) return null
  const legs: Leg[] = []
  for (const leg of last.legs) {
    if (leg.accountId !== null && !config.accounts.some((account) => account.id === leg.accountId && !account.archived)) continue
    if (leg.accountId === null && (!leg.unnamed || leg.unnamed.count < 1)) continue
    legs.push({ id: makeId(), accountId: leg.accountId, unnamed: leg.unnamed ? { ...leg.unnamed } : null, contracts: legContracts(leg, last), instrument: leg.instrument, status: 'taken', netCents: null, netFrom: null, feesCents: null })
  }
  return legs.length > 0 ? legs : null
}

/** True when the entry's accounts and sizes are already what "Same as last time" would make them. */
export function isSameAs(data: Pick<EntryData, 'legs' | 'contracts'>, legs: readonly Leg[]): boolean {
  const shape = (list: readonly Leg[], sizeOf: (leg: Leg) => number | null): string =>
    list
      .map((leg) => `${leg.accountId ?? `${leg.unnamed?.count}:${leg.unnamed?.kind}:${leg.unnamed?.firm}`}×${sizeOf(leg)}`)
      .sort()
      .join('|')
  return shape(data.legs, (leg) => legContracts(leg, data)) === shape(legs, (leg) => leg.contracts)
}

// ---------------------------------------------------------------- naming counted accounts

const KIND_NAME: Record<AccountKind, string> = { evaluation: 'Eval', funded: 'Funded', personal: 'Personal', sim: 'Sim' }

/** "Eval 1" to "Eval 3" by kind ("Account 1" without one), skipping names he already uses. */
export function defaultNames(howMany: number, kind: AccountKind | null, taken: readonly string[]): string[] {
  const base = kind ? KIND_NAME[kind] : 'Account'
  const used = new Set(taken.map((name) => name.trim().toLowerCase()))
  const names: string[] = []
  for (let n = 1; names.length < howMany; n++) {
    const name = `${base} ${n}`
    if (!used.has(name.toLowerCase())) names.push(name)
  }
  return names
}

/** "3 evals", "3 Apex evals", "1 account": how a leg not named yet is said. */
export function unnamedWords(unnamed: NonNullable<Leg['unnamed']>): string {
  const what = unnamed.kind ? kindPlural(unnamed.kind, unnamed.count) : unnamed.count === 1 ? 'account' : 'accounts'
  return `${unnamed.count} ${unnamed.firm ? `${unnamed.firm} ` : ''}${what}`
}

const KIND_ONE: Record<AccountKind, string> = { evaluation: 'eval', funded: 'funded account', personal: 'personal account', sim: 'sim account' }
const KIND_MANY: Record<AccountKind, string> = { evaluation: 'evals', funded: 'funded accounts', personal: 'personal accounts', sim: 'sim accounts' }
const kindPlural = (kind: AccountKind, n: number): string => (n === 1 ? KIND_ONE[kind] : KIND_MANY[kind])

/** Colours for new accounts: the least used first, in the palette's order. */
export function freshColors(howMany: number, accounts: readonly Pick<Account, 'color'>[]): AccountColor[] {
  const uses = new Map<AccountColor, number>(ACCOUNT_COLORS.map((color) => [color, 0]))
  for (const account of accounts) uses.set(account.color, (uses.get(account.color) ?? 0) + 1)
  const colors: AccountColor[] = []
  for (let n = 0; n < howMany; n++) {
    const next = [...ACCOUNT_COLORS].sort((a, b) => uses.get(a)! - uses.get(b)! || ACCOUNT_COLORS.indexOf(a) - ACCOUNT_COLORS.indexOf(b))[0]!
    colors.push(next)
    uses.set(next, uses.get(next)! + 1)
  }
  return colors
}

export interface NamePlan {
  names: string[]
  kind: AccountKind
  firm: string
  /** A new group of them, or null for none. */
  groupName: string | null
}

export interface Named {
  accounts: Account[]
  group: AccountGroup | null
  /** The entry's legs with the counted leg replaced, in its place, by one leg per new account. */
  legs: Leg[]
}

/**
 * "Name them": the accounts to make, an optional group of them, and the legs that replace the
 * counted one. Its net and fees are shared evenly by size (every new account has the leg's
 * size), so they add up to the cent; the shared nets read "split by size" until typed over.
 * Null when the leg is not a counted one or the names are not one per account.
 */
export function nameThem(data: EntryData, legId: string, plan: NamePlan, config: Pick<JournalConfig, 'accounts'>, makeId: MakeId): Named | null {
  const leg = data.legs.find((item) => item.id === legId)
  if (!leg || leg.accountId !== null || !leg.unnamed) return null
  const names = plan.names.map((name) => name.trim())
  if (names.length !== leg.unnamed.count || names.some((name) => name === '')) return null
  const colors = freshColors(names.length, config.accounts)
  const accounts: Account[] = names.map((name, index) => ({ id: makeId(), name, firm: plan.firm.trim(), kind: plan.kind, sizeCents: null, color: colors[index]!, archived: false }))
  const even = names.map(() => 1)
  // A file's leg shared out is still the file's: his fee setting goes on telling its fee.
  const file = leg.netFrom === 'file'
  const nets = leg.netCents === null ? null : splitTotal(leg.netCents, even)
  const fees = leg.feesCents === null ? null : splitTotal(leg.feesCents, even)
  const legs = data.legs.flatMap((item): Leg[] =>
    item.id !== legId
      ? [item]
      : accounts.map((account, index) => ({
          id: makeId(),
          accountId: account.id,
          unnamed: null,
          contracts: leg.contracts,
          instrument: leg.instrument,
          status: leg.status,
          netCents: nets ? nets[index]! : null,
          netFrom: nets ? (names.length > 1 && !file ? 'split' : leg.netFrom ?? 'typed') : null,
          feesCents: fees ? fees[index]! : null,
          ...(leg.feesFrom ? { feesFrom: leg.feesFrom } : {}),
          ...(leg.sides !== undefined ? { sides: leg.sides } : {})
        }))
  )
  const groupName = plan.groupName?.trim() ?? ''
  const group: AccountGroup | null = groupName ? { id: makeId(), name: groupName, members: accounts.map((account) => ({ accountId: account.id, contracts: leg.contracts })) } : null
  return { accounts, group, legs }
}

// ---------------------------------------------------------------- the line at the bottom

/**
 * What the legs add up to, always one line: "3 accounts × 2 MES · +$480 before fees · fees $12 ·
 * 1 skipped". With dollars hidden (the lens on R) no money is written.
 */
export function totalLine(data: EntryData, config: Pick<JournalConfig, 'accounts' | 'groups' | 'profile'>, unit: Unit): string {
  if (data.legs.length === 0) return 'No accounts on this entry yet.'
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  const parts: string[] = []
  if (taken.length === 0) parts.push('No account took it')
  else {
    const accounts = taken.reduce((sum, leg) => sum + legAccounts(leg), 0)
    const sizes = new Set(taken.map((leg) => legContracts(leg, data)))
    const markets = new Set(taken.map((leg) => leg.instrument ?? data.instrument))
    const size = sizes.size === 1 ? [...sizes][0] : undefined
    const market = markets.size === 1 ? [...markets][0] : null
    let who = count(accounts, 'account', 'accounts')
    if (size !== undefined && size !== null) who += ` × ${size}${market ? ` ${market}` : ''}`
    else if (taken.every((leg) => legContracts(leg, data) !== null)) who += `, ${count(taken.reduce((sum, leg) => sum + legSize(leg, data), 0), 'contract', 'contracts')}`
    parts.push(who)
    const net = entryNet(data, { config })
    const written = net.known ? money(net.cents, unit) : null
    if (written) parts.push(`${written}${net.beforeFees ? ' before fees' : ''}${net.partial ? ' so far' : ''}`)
    else if (unit === 'money' && isSaidOnly(data)) parts.push('said only, no result until your file confirms it')
    else if (unit === 'money' && !data.missed) parts.push('no result yet')
    const fees = taken.map((leg) => feesField(leg, data, config.profile)).map((field) => field.cents ?? field.usual).filter((cents) => cents !== null)
    if (unit === 'money' && fees.length > 0) parts.push(`fees ${amount(fees.reduce((sum, cents) => sum + cents, 0))}`)
  }
  const skipped = data.legs.filter((leg) => leg.status === 'skipped').length
  const missed = data.legs.filter((leg) => leg.status === 'copier-missed').length
  if (skipped > 0) parts.push(`${skipped} skipped`)
  if (missed > 0) parts.push(`${missed} copier missed`)
  return parts.join(' · ')
}
