/**
 * A backup added to the journal ("Add to my notes"): what becomes of each of its entries beside the
 * ones here. A trade, a day page and their money are in the journal once, whatever is added and
 * however often:
 *
 *   - the entry here stays as it is. It only gains what it has nothing of: his words on a trade
 *     that has none, the file's numbers for accounts it lacks;
 *   - where the backup says something the one here does not, the backup's version goes to Trash,
 *     once, and he is told how many;
 *   - a day has one page in each calendar: another computer's page of the day is added to it, and
 *     goes to Trash as the window has always done with a second record of a day.
 *
 * A trade a file brought is known by the file's own key, whatever its id (import/once.ts). One he
 * typed is known by its id, and by its minute, market, side and money when he logged it on two
 * computers.
 */
import { bookOf, calendarsOf, seenIn, standsIn } from './book'
import { mergeDayData } from './dayTogether'
import { platformName } from './import/entry'
import { equal, hasHisOwn, holding, orderKeys, withNumbersOf } from './import/once'
import { isSaidOnly } from './math'
import type { Account, Entry, EntryData, JournalConfig } from './types'

export type Beside =
  /** Not here: it comes in. (A trade of a file is asked again when it is stored, import/once.ts `broughtIn`.) */
  | { is: 'new' }
  /** Here, with everything of the backup's. */
  | { is: 'here' }
  /** Here in Trash, and nothing live has its trade: he can bring it back. `spare`: the backup's version says something it does not, and goes to Trash too. */
  | { is: 'in trash'; spare: boolean }
  /** The one here (`id`) is `data` from now on; `spare`: the backup's entry goes to Trash. */
  | { is: 'gains'; id: string; data: EntryData; spare: boolean }
  /** The one here stays; the backup's version, which says something else, goes to Trash. */
  | { is: 'other' }

const plain = (words: string): string => words.replace(/\s+/g, ' ').trim()
const wordsOf = (data: EntryData): string[] =>
  [data.rawText, data.label ?? '', data.review.lesson, data.dayNotes?.morning ?? '', ...(data.dayNotes?.writeUps ?? []).map((item) => item.text), ...data.shots.map((shot) => shot.caption)].map(plain).filter((words) => words !== '')

/** What the entry says, without what the app keeps for itself about it. */
const said = (data: EntryData): unknown => ({ ...data, loggedAt: 0, reader: null, origins: null, writeUp: null, review: { ...data.review, lookedAt: null }, imported: data.imported ? orderKeys(data) : null })

/**
 * Whether the backup's version has something of his the one here has not: words, a picture. Of a
 * version changed later than the one here (another computer's), any difference counts; an earlier
 * one is only how it was before he changed it here.
 */
export function saysMore(here: Entry, theirs: Entry): boolean {
  const all = wordsOf(here.data).join('\n')
  if (wordsOf(theirs.data).some((words) => !all.includes(words))) return true
  const pictures = new Set(here.data.shots.map((shot) => shot.attachmentId))
  if (theirs.data.shots.some((shot) => !pictures.has(shot.attachmentId))) return true
  return theirs.data.kind !== 'day' && theirs.updatedAt > here.updatedAt && !equal(said(here.data), said(theirs.data))
}

const netOf = (data: EntryData): number | null => {
  const known = data.legs.filter((leg) => leg.status === 'taken' && leg.netCents !== null)
  return known.length === 0 ? null : known.reduce((sum, leg) => sum + leg.netCents!, 0)
}

/** One trade typed on two computers: the same minute, market and side, and the same money or prices. Never two a file brought: those have keys. */
function typedTwice(a: EntryData, b: EntryData): boolean {
  if (a.draft || b.draft || a.kind === 'day') return false
  if (equal(a, b)) return true
  if (a.kind !== 'trade' || b.kind !== 'trade' || (a.imported && b.imported) || a.missed !== b.missed || a.day !== b.day) return false
  if (a.entryMin === null || a.instrument === null || a.direction === null) return false
  if (a.entryMin !== b.entryMin || a.instrument !== b.instrument || a.direction !== b.direction) return false
  // In a calendar both stand in, as that one sees them.
  return calendarsOf(a).some((book) => standsIn(b, book) && sameNumbers(seenIn(a, book), seenIn(b, book)))
}

function sameNumbers(a: EntryData, b: EntryData): boolean {
  const net = netOf(a)
  return (net !== null && net === netOf(b)) || (a.entryPrice !== null && a.exitPrice !== null && a.entryPrice === b.entryPrice && a.exitPrice === b.exitPrice && a.contracts === b.contracts)
}

/** Words he kept as a trade, whose trade a file has brought since: they are on that trade now. */
const isIn = (words: EntryData, trade: EntryData): boolean =>
  isSaidOnly(words) && !!trade.imported && words.day === trade.day && plain(words.rawText) !== '' && plain(trade.rawText).includes(plain(words.rawText))

/** The two pages of one day, the same page changed on two sides: what each has besides, and the words here where both changed them. */
function samePage(here: EntryData, theirs: EntryData): EntryData | null {
  const fuller = (mine: string, other: string): string => (plain(other).includes(plain(mine)) ? other : mine)
  const mine = here.dayNotes!
  const other = theirs.dayNotes!
  const next = { ...here, rawText: fuller(here.rawText, theirs.rawText), dayNotes: { ...mine, morning: fuller(mine.morning, other.morning) } }
  return mergeDayData(next, { ...theirs, rawText: '', dayNotes: { ...other, morning: '' } })
}

export class Together {
  private readonly byId: Map<string, Entry>
  /** The live ones by their day, and by each trade of a file they hold. */
  private readonly byDay = new Map<string, Set<string>>()
  private readonly byKey = new Map<string, Set<string>>()
  /** Entries that stand for one of the backup's already, so each answers for one. */
  private readonly taken: Set<string>

  constructor(here: readonly Entry[], theirs: readonly Entry[]) {
    this.byId = new Map(here.map((entry) => [entry.id, entry]))
    for (const entry of here) this.index(entry)
    this.taken = new Set(theirs.filter((entry) => this.byId.has(entry.id)).map((entry) => entry.id))
  }

  private index(entry: Entry): void {
    if (entry.deletedAt !== null || entry.data.draft) return
    const add = (map: Map<string, Set<string>>, key: string): void => void (map.get(key) ?? map.set(key, new Set()).get(key)!).add(entry.id)
    add(this.byDay, entry.data.day)
    for (const key of orderKeys(entry.data)) add(this.byKey, key)
  }

  private liveOn(day: string): Entry[] {
    return [...(this.byDay.get(day) ?? [])].map((id) => this.byId.get(id)!).filter((entry) => entry.data.day === day)
  }

  private holders(entry: Entry): Entry[] {
    const ids = new Set(orderKeys(entry.data).flatMap((key) => [...(this.byKey.get(key) ?? [])]))
    return holding(entry, [...ids].map((id) => this.byId.get(id)!))
  }

  /** What becomes of this one. What it gains, and that it is here, is seen by the next that is asked. */
  beside(theirs: Entry): Beside {
    const found = this.look(theirs)
    const now = found.is === 'gains' ? { ...this.byId.get(found.id)!, data: found.data } : found.is === 'new' ? theirs : null
    if (now) {
      this.byId.set(now.id, now)
      this.index(now)
      this.taken.add(now.id)
    }
    return found
  }

  private look(theirs: Entry): Beside {
    const mine = this.byId.get(theirs.id)
    // Thrown away there, or not sent yet: whatever is here under its id is later.
    if (theirs.deletedAt !== null || theirs.data.draft) return { is: mine ? 'here' : 'new' }
    if (theirs.data.kind === 'day') return this.page(theirs, mine)
    if (mine && mine.deletedAt === null) return this.trade(theirs, mine)
    const that = this.liveOn(theirs.data.day)
    const twin = that.find((entry) => !this.taken.has(entry.id) && typedTwice(entry.data, theirs.data))
    if (twin) this.taken.add(twin.id)
    // With an id of its own, a trade of a file that is here is settled when it is stored.
    const same = twin ?? that.find((entry) => isIn(theirs.data, entry.data)) ?? (mine ? this.holders(theirs)[0] : undefined)
    if (same) return { is: saysMore(same, theirs) && !(mine && !saysMore(mine, theirs)) ? 'other' : 'here' }
    return mine ? { is: 'in trash', spare: saysMore(mine, theirs) } : { is: 'new' }
  }

  private trade(theirs: Entry, mine: Entry): Beside {
    let data = mine.data
    const own = orderKeys(theirs.data)
    const its = orderKeys(data)
    if (own.length > its.length && its.every((key) => own.includes(key)) && this.holders(theirs).length === 0) data = withNumbersOf(data, theirs.data)
    if (!hasHisOwn(mine.data) && hasHisOwn(theirs.data)) data = withNumbersOf(theirs.data, data)
    if (data !== mine.data) return { is: 'gains', id: mine.id, data, spare: false }
    return { is: saysMore(mine, theirs) ? 'other' : 'here' }
  }

  private page(theirs: Entry, mine: Entry | undefined): Beside {
    const page = this.liveOn(theirs.data.day).find((entry) => entry.data.kind === 'day' && bookOf(entry.data) === bookOf(theirs.data))
    if (!page) return mine ? { is: 'in trash', spare: saysMore(mine, theirs) } : { is: 'new' }
    // Its page was added here before, and is in Trash since.
    if (mine && mine.id !== page.id && !saysMore(mine, theirs)) return { is: 'here' }
    const data = page.id === theirs.id ? samePage(page.data, theirs.data) : mergeDayData(page.data, theirs.data)
    // Too much for one page: nothing of his is cut.
    if (data === null) return { is: 'other' }
    const spare = page.id === theirs.id ? saysMore({ ...page, data }, theirs) : true
    if (equal(data, page.data)) return { is: page.id === theirs.id && spare ? 'other' : 'here' }
    return { is: 'gains', id: page.id, data, spare }
  }
}

// ---------------------------------------------------------------- accounts

/**
 * The backup's accounts that are ones here under another id (an account made on each computer): the
 * same name in the platform's files, or the same name and firm where no file says otherwise.
 */
export function sameAccounts(here: readonly Account[], theirs: readonly Account[]): Map<string, string> {
  const ids = new Set(here.map((account) => account.id))
  const used = new Set(theirs.map((account) => account.id).filter((id) => ids.has(id)))
  const found = new Map<string, string>()
  const names = (account: Account): string[] => (account.platformIds ?? []).map(platformName)
  const alike = (a: Account, b: Account): boolean => {
    if (names(a).length > 0 && names(b).length > 0) return names(a).some((name) => names(b).includes(name))
    return platformName(a.name) === platformName(b.name) && platformName(a.firm) === platformName(b.firm) && a.kind === b.kind
  }
  for (const account of theirs) {
    if (ids.has(account.id)) continue
    const same = here.find((held) => !used.has(held.id) && alike(held, account))
    if (!same) continue
    used.add(same.id)
    found.set(account.id, same.id)
  }
  return found
}

export function onAccounts(data: EntryData, map: ReadonlyMap<string, string>): EntryData {
  if (!data.legs.some((leg) => leg.accountId !== null && map.has(leg.accountId))) return data
  return { ...data, legs: data.legs.map((leg) => (leg.accountId !== null && map.has(leg.accountId) ? { ...leg, accountId: map.get(leg.accountId)! } : leg)) }
}

/** The backup's config with those accounts gone from its list, and its groups pointing at the ones here. */
export function configOnAccounts(config: JournalConfig, map: ReadonlyMap<string, string>): JournalConfig {
  if (map.size === 0) return config
  return {
    ...config,
    accounts: config.accounts.filter((account) => !map.has(account.id)),
    groups: config.groups.map((group) => ({ ...group, members: group.members.map((member) => ({ ...member, accountId: map.get(member.accountId) ?? member.accountId })) }))
  }
}
