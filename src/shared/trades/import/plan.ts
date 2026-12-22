/**
 * What an import would do to the journal, without doing it (IMPORT.md 3). Every trade in the
 * files becomes one of:
 *   same     this account's trade is already on an entry and nothing differs;
 *   refresh  it is, and the file's numbers differ from the entry's;
 *   joins    another account's file already made an entry of the same copied trade: this
 *            account's leg there gets its exact numbers;
 *   fills    an entry he typed himself (or told Q) that day is this trade: it gets the numbers,
 *            and keeps every word of his. Said only until then (math.ts `isSaidOnly`), it is a
 *            trade from now on, counted once;
 *   new      a new entry.
 * Trades of several accounts in one import that are one copied trade become one entry.
 *
 * Nothing is matched on a guess: where two entries, or two trades, could equally be meant, the
 * trade becomes a new entry and the plan says why.
 *
 * Eval | Funded (book.ts): a trade found again (`same`, `refresh`) is found in either calendar and
 * stays there. Another account's fill `joins` an entry only inside `options.book`, the calendar the
 * new trades go to: a funded account's money never lands on an Eval trade. What he typed is looked
 * for in that calendar first, and in the other one only for a trade nothing there fits.
 *
 * A trade he did not take is never his trade to fill: an entry marked so, and one whose own words
 * tell a setup he saw and passed on ("missed the short off the eqh sweep, didnt take it"), unless
 * he said it was a trade after all.
 */
import { INSTRUMENT_KEYS, type InstrumentKey } from '../../risk'
import { BOOK_NAME, BOOKS, bookOf, otherBook } from '../book'
import { isNoted, realStartMin } from '../query'
import { contextFor } from '../reader/apply'
import { readerContext } from '../reader/context'
import { MISSED_KEY, readEntry, type NotTaken, type Reading } from '../reader/read'
import { journalClock, momentOf, tradingDayAt } from '../time'
import { ACCOUNT_COLORS, type Account, type AccountKind, type Book, type Cents, type DayKey, type Entry, type EntryData, type JournalConfig } from '../types'
import { buildTrades } from './build'
import { accountIdOf, entryFromTrades, feesOf, fileNet, importedRoot, leadOf, mergeTrades, platformName, pricesFit, toHundredths } from './entry'
import { joinPages } from './tradesyncer'
import { familyOf, pointValueCents } from './products'
import type { FileTrade, ImportAction, ImportPlan, ParsedFile, PlannedEntry, PlanOptions } from './types'

/** Two accounts' trades are one copied trade when they opened within this of each other. */
const COPY_WINDOW_MS = 90_000
/** A copier is a moment behind its lead: two trades of a few seconds still count as overlapping when one ends this shortly before the other begins. */
const COPY_LAG_MS = 5_000
/** A time he typed is his trade's when it is within this of the file's (Q uses the same rule for a trade told after the file is in). */
export const TYPED_WINDOW_MS = 5 * 60_000
/** A thought saved this soon after a trade closed is still about it. */
const HELD_GRACE_MS = 60_000

interface Span {
  tIn: number
  tOut: number | null
}

const overlapping = (a: Span, b: Span): boolean => a.tIn <= (b.tOut ?? Number.POSITIVE_INFINITY) + COPY_LAG_MS && b.tIn <= (a.tOut ?? Number.POSITIVE_INFINITY) + COPY_LAG_MS

/** "9:42", "14:05": a time on the journal's clock, as the window writes it. */
const clock = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`

/**
 * Whether two versions of an entry hold the same numbers from the file: what an import writes
 * (day, times, market, direction, prices, size, legs, the mark), leaving aside the moment of the
 * import. Everything else on the entry is his, and no reason to call a trade changed.
 */
function sameNumbers(a: EntryData, b: EntryData): boolean {
  const numbers = (data: EntryData): unknown => [
    data.day, data.entryMin, data.exitMin, data.instrument, data.direction, data.entryPrice, data.exitPrice, data.stopPrice, data.targetPrice,
    data.stopDistance, data.contracts, data.legs, data.origins, data.imported ? { ...data.imported, at: 0 } : null
  ]
  return equal(numbers(a), numbers(b))
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => equal(item, b[index]))
  const keysOf = (value: object): string[] => Object.keys(value).filter((key) => (value as Record<string, unknown>)[key] !== undefined)
  const keys = keysOf(a)
  return keys.length === keysOf(b).length && keys.every((key) => equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

/** Trades of several accounts that are one copied trade: same root, same direction, opened within 90 seconds, overlapping. */
function copiedTrades(trades: readonly FileTrade[]): FileTrade[][] {
  const clusters: FileTrade[][] = []
  for (const trade of trades) {
    const home = clusters.find((cluster) => {
      const first = cluster[0]!
      return first.root === trade.root && first.direction === trade.direction && Math.abs(first.tIn - trade.tIn) <= COPY_WINDOW_MS && overlapping(first, trade) && !cluster.some((other) => platformName(other.account) === platformName(trade.account))
    })
    if (home) home.push(trade)
    else clusters.push([trade])
  }
  return clusters
}

interface Resolved {
  action: ImportAction
  entry: Entry | null
  trades: FileTrade[]
  /** For "Adds Apex Eval 2's numbers": the accounts that join. */
  joining: FileTrade[]
}

const live = (entry: Entry): boolean => entry.deletedAt === null && !entry.data.draft

/**
 * The accounts an import would add: one for each platform account in the files that no journal
 * account claims yet, named as the file names it until he gives it a name, an evaluation unless
 * said otherwise, of the firm given for all (DAY.md 5.10). Hand them back as `options.accounts`
 * to plan with them, and store them with the entries on Import.
 */
export function newAccountsFor(names: readonly string[], config: Pick<JournalConfig, 'accounts'>, options: { newId: () => string; kind?: AccountKind; firm?: string }): Account[] {
  const made: Account[] = []
  const uses = new Map(ACCOUNT_COLORS.map((color) => [color, config.accounts.filter((account) => account.color === color).length]))
  for (const name of names) {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 80)
    if (clean === '' || accountIdOf(clean, config) !== null || made.some((account) => platformName(account.platformIds![0]!) === platformName(clean))) continue
    // The colour used least so far, as the window picks one for an account added by hand.
    const color = [...ACCOUNT_COLORS].sort((a, b) => uses.get(a)! - uses.get(b)! || ACCOUNT_COLORS.indexOf(a) - ACCOUNT_COLORS.indexOf(b))[0]!
    uses.set(color, uses.get(color)! + 1)
    made.push({ id: options.newId(), name: clean, firm: options.firm ?? '', kind: options.kind ?? 'evaluation', sizeCents: null, color, archived: false, platformIds: [clean] })
  }
  return made
}

export function planImport(given: readonly ParsedFile[], journal: { entries: readonly Entry[]; config: JournalConfig }, options: PlanOptions): ImportPlan {
  // Accounts the window is about to add are part of the journal for this plan: every leg is on its account from the start.
  const adding = (options.accounts ?? []).filter((account) => !journal.config.accounts.some((own) => own.id === account.id))
  const config: JournalConfig = adding.length === 0 ? journal.config : { ...journal.config, accounts: [...journal.config.accounts, ...adding] }
  const zone = config.profile.timeZone
  const files = joinPages(given)
  // A missing page may contain the actual trade. Never use the five-minute
  // tolerance to pull an earlier note across the start of a complete export.
  // Notes specify whole minutes, so e.g. 08:35 still fits an 08:35:10 cutoff.
  const cutoff = files.find((file) => file.source === 'tradesyncer')?.completeFrom
  const firstMinute = cutoff == null ? null : Math.floor(cutoff / 60_000) * 60_000
  // The accounts he left out on the sheet keep their row there (`everyTrade`), and nothing else of theirs is read.
  const everyTrade = buildTrades(files)
  const without = new Set([...(options.without ?? [])].map(platformName))
  const trades = without.size === 0 ? everyTrade : everyTrade.filter((trade) => !without.has(platformName(trade.account)))
  const entries = journal.entries.filter(live)
  /** The calendar the new trades go to. */
  const into: Book = options.book ?? 'eval'

  // What his own words say (reader/read.ts), read once for each entry: what they name, and a trade not taken
  // (none once he said he took it: reader/apply.ts contextFor).
  const reader = readerContext(config, [], options.now, null)
  const readings = new Map<string, Reading | null>()
  const readingOf = (entry: Entry): Reading | null => {
    if (entry.data.rawText.trim() === '') return null
    if (!readings.has(entry.id)) readings.set(entry.id, readEntry(entry.data.rawText, contextFor(entry.data, reader)))
    return readings.get(entry.id) ?? null
  }
  const notTakenOf = (entry: Entry): NotTaken | null => (entry.data.imported ? null : readingOf(entry)?.notTaken ?? null)
  /**
   * His words tell a setup he saw and did not take, and he never said it was a trade after all ("I
   * took it" turns that reading down). The quick box keeps such words as missed; an entry saved as
   * a trade before it did can still hold them.
   */
  const passedOn = (entry: Entry): boolean => !!notTakenOf(entry)?.setup && !entry.data.reader.dismissed.includes(MISSED_KEY)
  const familyOfMarket = (market: string): ReturnType<typeof familyOf> => familyOf((INSTRUMENT_KEYS as readonly string[]).includes(market) ? (market as InstrumentKey) : null)
  /**
   * His words can be about this trade: a market they name is of its family, and a side they name is its
   * side (reader/read.ts `named`, whatever is said of them). "watching MNQ", "MNQ chart looking bullish"
   * are not about an MES trade, and "missed the MES long" (then "I took it") is never an MES short.
   * Words that name none can be ("holding, stop at be": DAY.md 5.6). Decided:
   *   - words that name both families can be about it: "MES short going well, MNQ lagging", typed in the
   *     MES short, is his thought in that trade;
   *   - words that name only another market are not, whatever else they say: "missed my alarm, nq gapped
   *     down" (a look-alike, no setup) stays unmatched like "nq gapped down", where it used to get the open
   *     MES trade's numbers. One rule for every modality: an observation of NQ is never an MES fill.
   * A market or side set on the entry itself (read as a fact, or by hand) is the entry's: then only the
   * other is checked here. The last entry's market put in by default is no word of his ("watching MNQ,
   * short looks good" is not about the MES trade, whatever market he traded last). What his words read
   * as a fact is his too, set or not: after "I took it" ("MES weak too, passed on the NQ short", then "I
   * took it"), the NQ short is his trade, never the MES one.
   */
  const nameIt = (entry: Entry, trade: FileTrade, family: ReturnType<typeof familyOf>, data: Pick<EntryData, 'instrument' | 'direction' | 'origins' | 'reader'> | null = null): boolean => {
    const reading = readingOf(entry)
    if (!reading) return true
    const instrument = data && data.origins.instrument?.from !== 'default' ? data.instrument : null
    const direction = data?.direction ?? null
    const read = (field: 'instrument' | 'direction'): unknown => reading.suggestions.find((suggestion) => suggestion.field === field && suggestion.confidence === 'high' && !data?.reader.dismissed.includes(suggestion.key))?.value
    const market = read('instrument')
    const side = read('direction')
    if (instrument === null && typeof market === 'string' && familyOfMarket(market) !== family) return false
    if (direction === null && (side === 'long' || side === 'short') && side !== trade.direction) return false
    if (instrument === null && reading.named.markets.length > 0 && !reading.named.markets.some((named) => familyOfMarket(named) === family)) return false
    return direction !== null || reading.named.sides.length === 0 || reading.named.sides.includes(trade.direction)
  }

  const warnings: string[] = []
  const warn = (text: string): void => {
    if (!warnings.includes(text)) warnings.push(text)
  }

  // Where each trade already is: by account and key, as an earlier import marked it.
  const SEPARATOR = '\u0000'
  const byKey = new Map<string, Entry>()
  /** The accounts on each imported entry's mark, with the ones this plan adds. */
  const onMark = new Map<string, Set<string>>()
  for (const entry of entries) {
    if (!entry.data.imported) continue
    onMark.set(entry.id, new Set(entry.data.imported.trades.map((item) => platformName(item.account))))
    for (const item of entry.data.imported.trades) byKey.set(`${platformName(item.account)}${SEPARATOR}${item.key}`, entry)
  }
  const keyed = (trade: FileTrade): Entry | null => byKey.get(`${platformName(trade.account)}${SEPARATOR}${trade.key}`) ?? null

  const resolved: Resolved[] = []
  const pending: FileTrade[][] = []

  /** An entry another account's file made of the same trade, in the calendar the new trades go to, when exactly one is nearest. */
  const joinTarget = (cluster: readonly FileTrade[]): Entry | null => {
    const lead = leadOf(cluster)
    const candidates = entries.filter((entry) => {
      const mark = entry.data.imported
      if (!mark || bookOf(entry.data) !== into || importedRoot(entry.data) !== lead.root || entry.data.direction !== lead.direction) return false
      if (Math.abs(mark.tIn - lead.tIn) > COPY_WINDOW_MS || !overlapping(mark, lead)) return false
      const accounts = onMark.get(entry.id)!
      return !cluster.some((trade) => accounts.has(platformName(trade.account)))
    })
    if (candidates.length <= 1) return candidates[0] ?? null
    const byDistance = candidates.map((entry) => ({ entry, distance: Math.abs(entry.data.imported!.tIn - lead.tIn) })).sort((a, b) => a.distance - b.distance)
    return byDistance[0]!.distance < byDistance[1]!.distance ? byDistance[0]!.entry : null
  }

  const queue = copiedTrades(trades)
  for (let at = 0; at < queue.length; at++) {
    const cluster = queue[at]!
    // Already on an entry, by key.
    const homes = new Map<Entry, FileTrade[]>()
    const rest: FileTrade[] = []
    for (const trade of cluster) {
      const entry = keyed(trade)
      if (!entry) rest.push(trade)
      else homes.set(entry, [...(homes.get(entry) ?? []), trade])
    }
    if (homes.size > 0) {
      // The other accounts of this copied trade join its entry in the calendar the new trades go to. With none there
      // (the evals' trades are in Eval, and this is the funded accounts' file, or every account's), they are a trade of their own.
      const home = [...homes.keys()].find((entry) => bookOf(entry.data) === into)
      if (!home && rest.length > 0) queue.push(rest)
      for (const [entry, own] of homes) {
        const joining: FileTrade[] = []
        if (entry === home) {
          // Unless it already holds another trade of theirs.
          for (const trade of rest) {
            const accounts = onMark.get(entry.id)!
            if (accounts.has(platformName(trade.account))) queue.push([trade])
            else {
              accounts.add(platformName(trade.account))
              joining.push(trade)
            }
          }
        }
        resolved.push({ action: joining.length > 0 ? 'joins' : 'same', entry, trades: [...own, ...joining], joining })
      }
      continue
    }
    const target = joinTarget(cluster)
    if (target) {
      const accounts = onMark.get(target.id)!
      for (const trade of cluster) accounts.add(platformName(trade.account))
      resolved.push({ action: 'joins', entry: target, trades: cluster, joining: cluster })
      continue
    }
    pending.push(cluster)
  }

  // ---- entries he typed himself

  const dayOf = (cluster: readonly FileTrade[]): DayKey => tradingDayAt(leadOf(cluster).tIn, zone)
  const typedAt = (entry: Entry): number | null => {
    const start = realStartMin(entry.data)
    return start === null ? null : momentOf(entry.data.day, start, zone)
  }
  /**
   * His own entries in a calendar that could be this trade: that day, the same market family, the
   * direction equal or unsaid (and then no other side named in his words); never words of a setup he
   * passed on, and never a time he typed before a complete export begins. `passed`: words of a setup
   * he passed on too (only to tell him why one was not given its trade).
   */
  const typedFor = (cluster: readonly FileTrade[], book: Book, passed = false): Entry[] => {
    const lead = leadOf(cluster)
    const family = familyOf(lead.instrument)
    if (family === null) return []
    const day = dayOf(cluster)
    return entries.filter((entry) => {
      const data = entry.data
      if (bookOf(data) !== book || data.imported || data.kind !== 'trade' || data.missed || data.day !== day || familyOf(data.instrument) !== family || (data.direction !== null && data.direction !== lead.direction) || (!passed && passedOn(entry))) return false
      if (!nameIt(entry, lead, family, data)) return false
      if (firstMinute !== null && lead.source === 'tradesyncer') {
        const at = typedAt(entry)
        if (at !== null && at < firstMinute) return false
      }
      return true
    })
  }
  const label = (entry: Entry): string => {
    const start = realStartMin(entry.data)
    return [start === null ? null : clock(start), entry.data.instrument, entry.data.direction].filter(Boolean).join(' ') || 'entry'
  }
  const tradeLabel = (trade: FileTrade): string => `${clock(journalClock(trade.tIn, zone).minutes)} ${trade.instrument ?? trade.root} ${trade.direction}`

  const settledClusters = new Set<FileTrade[]>()
  const typedUsed = new Set<string>()
  const fillWith = (cluster: FileTrade[], entry: Entry): void => {
    resolved.push({ action: 'fills', entry, trades: cluster, joining: [] })
    settledClusters.add(cluster)
    typedUsed.add(entry.id)
  }
  const open = (): FileTrade[][] => pending.filter((cluster) => !settledClusters.has(cluster))

  const hundredthsOf = (price: number | null): number | null => (price === null ? null : toHundredths(price))
  const pricedFor = (cluster: readonly FileTrade[], book: Book, passed = false): Entry[] =>
    typedFor(cluster, book, passed).filter((entry) => {
      if (typedUsed.has(entry.id) || entry.data.entryPrice === null) return false
      return cluster.some((trade) => pricesFit(trade) && hundredthsOf(trade.entry) === entry.data.entryPrice && (entry.data.exitPrice === null || trade.exit === null || hundredthsOf(trade.exit) === entry.data.exitPrice))
    })
  const minuteOf = (cluster: readonly FileTrade[]): number => Math.floor(leadOf(cluster).tIn / 60_000) * 60_000
  const timedFor = (cluster: readonly FileTrade[], book: Book, passed = false): Entry[] =>
    typedFor(cluster, book, passed).filter((entry) => {
      const moment = typedAt(entry)
      return !typedUsed.has(entry.id) && moment !== null && Math.abs(moment - minuteOf(cluster)) <= TYPED_WINDOW_MS
    })
  // A thought from the quick box (DAY.md 5.6): no time or price typed, saved while a trade of the
  // file was open. That trade is the one he was in: its numbers come to his words. Each must be
  // the other's only match; a market or a side his words name must be the trade's, whatever they
  // say of it (nameIt: "watching MNQ" is no thought about an MES trade, "missed the mnq long" then
  // "I took it" neither). Words of a setup he did not take are no thought about the trade he was
  // in, whenever he typed them; words that only look like it are ("missed my alarm").
  const heldFor = (cluster: readonly FileTrade[], book: Book, passed = false): Entry[] => {
    const lead = leadOf(cluster)
    const tOut = lead.tOut
    if (tOut === null) return []
    const day = dayOf(cluster)
    const family = familyOf(lead.instrument)
    return entries.filter((entry) => {
      const data = entry.data
      if (bookOf(data) !== book || typedUsed.has(entry.id) || data.imported || data.kind !== 'trade' || data.missed || data.day !== day) return false
      if (realStartMin(data) !== null || data.entryPrice !== null || (data.direction !== null && data.direction !== lead.direction)) return false
      if (data.instrument !== null && familyOf(data.instrument) !== family) return false
      if (data.loggedAt < lead.tIn || data.loggedAt > tOut + HELD_GRACE_MS) return false
      // "eyeing the MES short", "if MES gets to 6915.5 I'll short": a trade he only looks at is no thought in the one he is in.
      if (readingOf(entry)?.looking) return false
      return nameIt(entry, lead, family, data) && (passed || !passedOn(entry))
    })
  }
  const distance = (cluster: readonly FileTrade[], entry: Entry): number => Math.abs(typedAt(entry)! - minuteOf(cluster))
  const nearest = <T>(items: readonly T[], far: (item: T) => number): T[] => {
    const best = Math.min(...items.map(far))
    return items.filter((item) => far(item) === best)
  }
  // One trade he typed (or the day's words made) and told Q about too: of his entries that fit it
  // equally, the one he typed in the journal (no said mark: types.ts `SaidMark`) is this trade and
  // gets its numbers; the ones he told Q are left as they are, said only and in no figure, for him
  // to link on their page, so the trade counts once. Every one of them is said only until now
  // (math.ts `isSaidOnly`): the mark tells which he typed. Two typed ones are still never guessed between.
  const toldToo = new Map<Entry, FileTrade[]>()
  const counting = (near: readonly Entry[]): readonly Entry[] => {
    const typed = near.filter((entry) => !entry.data.said)
    return near.length > 1 && typed.length === 1 ? typed : near
  }
  const fillCounted = (cluster: FileTrade[], near: readonly Entry[], entry: Entry): void => {
    fillWith(cluster, entry)
    for (const other of near) {
      if (other === entry) continue
      typedUsed.add(other.id)
      toldToo.set(other, cluster)
    }
  }
  /** Every other trade of that day, family and direction one with no time could have been: in these files, or imported before into its own calendar. */
  const couldBe = (entry: Entry): number => {
    const own = bookOf(entry.data)
    const family = familyOf(entry.data.instrument)
    const fits = (instrument: EntryData['instrument'], direction: EntryData['direction'], day: DayKey): boolean => day === entry.data.day && familyOf(instrument) === family && (entry.data.direction === null || entry.data.direction === direction)
    const inPlan = new Set(resolved.filter((item) => item.entry && item.action !== 'fills').map((item) => item.entry!.id))
    let count = 0
    for (const item of resolved) if (item.action !== 'fills' && item.entry && bookOf(item.entry.data) === own && fits(leadOf(item.trades).instrument, leadOf(item.trades).direction, dayOf(item.trades))) count++
    for (const cluster of open()) if (fits(leadOf(cluster).instrument, leadOf(cluster).direction, dayOf(cluster))) count++
    for (const other of entries) if (other.data.imported && bookOf(other.data) === own && !inPlan.has(other.id) && fits(other.data.instrument, other.data.direction, other.data.day)) count++
    return count
  }
  /** The entries with no time each trade of the files was weighed against. */
  const untimed = new Map<FileTrade[], Entry[]>()

  /**
   * The trades of `mine` given to his entries of one calendar, by every rule in its order, and the
   * ones nothing in that calendar fits. A trade that fits several of his there is not among those:
   * it stays new with its warning, and is not looked for in the other calendar.
   */
  const matchIn = (book: Book, mine: ReadonlySet<FileTrade[]>): Set<FileTrade[]> => {
    // His prices first: a trade of his (typed, or made from his words) whose In, and Out when he
    // gave one, are the file's to the tick is that trade, whatever its time says. Each must be the
    // other's only match.
    const priced = new Map(open().map((cluster) => [cluster, pricedFor(cluster, book)]))
    for (const [cluster, matches] of priced) {
      if (!mine.has(cluster) || matches.length !== 1) continue
      const entry = matches[0]!
      if ([...priced.values()].filter((others) => others.includes(entry)).length === 1) fillWith(cluster, entry)
    }

    // Then a time he typed: within five minutes, paired by the nearest minute, one to one. Only a
    // trade with two of his as near, or one of his with two trades as near, is not guessed.
    for (let paired = true; paired; ) {
      paired = false
      for (const cluster of open()) {
        if (settledClusters.has(cluster) || !mine.has(cluster)) continue
        const near = nearest(timedFor(cluster, book), (entry) => distance(cluster, entry))
        const one = counting(near)
        if (one.length !== 1) continue
        const entry = one[0]!
        const claimants = nearest(open().filter((other) => timedFor(other, book).includes(entry)), (other) => distance(other, entry))
        if (claimants.length !== 1 || claimants[0] !== cluster) continue
        fillCounted(cluster, near, entry)
        paired = true
      }
    }
    /** A trade whose time still fits a typed time of his: it waits for no other rule. */
    const timed = new Map(open().map((cluster) => [cluster, timedFor(cluster, book)]))
    const timedLeft = (cluster: FileTrade[]): number => timed.get(cluster)?.length ?? 0
    for (const [cluster, matches] of timed) {
      const near = matches.length === 0 || !mine.has(cluster) ? [] : nearest(matches, (entry) => distance(cluster, entry))
      if (near.length > 1) warn(`${tradeLabel(leadOf(cluster))} could be more than one of your entries (${near.map(label).join(', ')}): it comes in as a new entry.`)
    }
    const warnedEntries = new Set<string>()
    for (const [, matches] of timed) {
      for (const entry of matches) {
        if (warnedEntries.has(entry.id)) continue
        const claimants = [...timed.keys()].filter((cluster) => timed.get(cluster)!.includes(entry))
        const near = nearest(claimants, (cluster) => distance(cluster, entry))
        if (near.length > 1) {
          warnedEntries.add(entry.id)
          warn(`Your ${label(entry)} could be more than one trade in the file (${near.map((other) => tradeLabel(leadOf(other))).join(', ')}): it is left as it is.`)
        }
      }
    }

    // Then a thought he saved in the trade he was in (heldFor).
    const heldClaims = new Map<string, FileTrade[][]>()
    for (const cluster of open()) {
      if (timedLeft(cluster) > 0) continue
      const matches = heldFor(cluster, book)
      if (matches.length === 1) heldClaims.set(matches[0]!.id, [...(heldClaims.get(matches[0]!.id) ?? []), cluster])
    }
    for (const cluster of open()) {
      if (!mine.has(cluster) || timedLeft(cluster) > 0) continue
      const matches = heldFor(cluster, book)
      if (matches.length !== 1 || heldClaims.get(matches[0]!.id)!.length !== 1) continue
      fillWith(cluster, matches[0]!)
    }

    // No time typed: only when it is the only candidate either way (couldBe). In the other calendar a
    // price of his that is not this trade's says it is another one (his own of that price may just have
    // been given to a trade of the calendar showing).
    const loose = (cluster: FileTrade[]): Entry[] => typedFor(cluster, book).filter((entry) => realStartMin(entry.data) === null && (book === into || entry.data.entryPrice === null))
    for (const cluster of pending) if (mine.has(cluster)) untimed.set(cluster, [...(untimed.get(cluster) ?? []), ...loose(cluster)])
    for (const cluster of open()) {
      if (!mine.has(cluster)) continue
      const matches = timedLeft(cluster) === 0 ? loose(cluster).filter((entry) => !typedUsed.has(entry.id)) : []
      const one = counting(matches)
      if (one.length === 1 && couldBe(one[0]!) === 1) fillCounted(cluster, matches, one[0]!)
    }

    return new Set(
      open().filter(
        (cluster) =>
          mine.has(cluster) &&
          pricedFor(cluster, book).length === 0 &&
          timedFor(cluster, book).length === 0 &&
          heldFor(cluster, book).length === 0 &&
          !loose(cluster).some((entry) => !typedUsed.has(entry.id) && entry.data.entryPrice === null)
      )
    )
  }
  // The calendar the new trades go to first, with every rule; only a trade nothing there fits is looked for in the other one.
  matchIn(otherBook(into), matchIn(into, new Set(pending)))
  for (const cluster of open()) {
    resolved.push({ action: 'new', entry: null, trades: cluster, joining: [] })
    settledClusters.add(cluster)
  }
  for (const [entry, cluster] of toldToo) {
    warn(`${tradeLabel(leadOf(cluster))}: you also told Q about it (your ${label(entry)}). That entry stays said only, so the trade counts once. Open it in Trades and choose Link.`)
  }

  // A trade that comes in new only because his words read as a setup he did not take: his line is named, so he can say
  // he took it. Nothing is changed for him.
  const lineOf = (entry: Entry): string => {
    const words = entry.data.rawText.replace(/\s+/g, ' ').trim()
    return words.length > 60 ? `${words.slice(0, 59)}…` : words
  }
  for (const item of resolved) {
    if (item.action !== 'new') continue
    const wouldIn = (book: Book): Set<Entry> => new Set([...heldFor(item.trades, book, true), ...pricedFor(item.trades, book, true), ...timedFor(item.trades, book, true)].filter(passedOn))
    const here = wouldIn(into)
    const would = here.size > 0 ? here : wouldIn(otherBook(into))
    if (would.size !== 1) continue
    const entry = [...would][0]!
    warn(`Your line '${lineOf(entry)}' (${clock(journalClock(entry.data.loggedAt, zone).minutes)}) reads as a setup you did not take, so the ${tradeLabel(leadOf(item.trades))} was not given to it. If you took it, open it and choose I took it.`)
  }
  // A trade an import gave such words before they were kept as not taken (the quick box's thought, held for the trade
  // that was open): his words, logged between its In and its Out (and the held grace), read as a setup he did not take
  // ("missed the short off the eqh sweep, didnt take it"), and he never said he took it. Such words hold no fact of a
  // trade (no price, no time: a reading with one is never not taken), and words of a trade he is in are not read so
  // ("took partials, missed the runner"). Only said, once for each entry; nothing is changed.
  const toldOnce = new Set<string>()
  for (const item of resolved) {
    const mark = item.entry?.data.imported
    if (!item.entry || !mark || mark.tOut === null || toldOnce.has(item.entry.id) || item.entry.data.reader.dismissed.includes(MISSED_KEY)) continue
    if (item.entry.data.loggedAt < mark.tIn || item.entry.data.loggedAt > mark.tOut + HELD_GRACE_MS || !readingOf(item.entry)?.notTaken?.setup) continue
    toldOnce.add(item.entry.id)
    warn(`Your words on the ${tradeLabel(leadOf(item.trades))} read as a setup you did not take. Open it to keep them as a missed setup.`)
  }

  // ---- what each becomes

  // A note made away from the chart can fit more than one fill. Explain the split before
  // importing, while the trader can still give the note its time and reopen the review.
  const unmatched = new Set<Entry>()
  for (const item of resolved) {
    if (item.action !== 'new') continue
    for (const entry of untimed.get(item.trades) ?? []) {
      if (!typedUsed.has(entry.id) && entry.data.entryPrice === null && isNoted(entry.data)) unmatched.add(entry)
    }
  }
  for (const entry of unmatched) {
    warn(`Your ${label(entry)} note on ${entry.data.day} has no entry time and will stay separate. If it belongs to a trade below, add its entry time in Trades before importing.`)
  }

  const accountName = (platformAccount: string): string => {
    const id = accountIdOf(platformAccount, config)
    return config.accounts.find((account) => account.id === id)?.name || platformAccount || 'another account'
  }
  const planned: PlannedEntry[] = []
  for (const item of resolved) {
    const before = item.entry?.data ?? null
    // Replaying an older export can show a position as open after we already
    // have its exit. Keep those results, but still review completed accounts.
    const hasResult = before && (before.imported?.tOut != null || before.exitMin !== null || before.exitPrice !== null || before.legs.some((leg) => leg.netCents !== null))
    const usable = hasResult ? item.trades.filter((trade) => trade.tOut !== null) : item.trades
    const held = usable.length !== item.trades.length
    const joining = held ? item.joining.filter((trade) => trade.tOut !== null) : item.joining
    if (held) warn(`${tradeLabel(leadOf(item.trades))}: The file still shows an open position. Its incomplete numbers were left out to protect your saved results. Export again after the position closes.`)
    const shown = usable.length ? usable : item.trades
    const lead = leadOf(shown)
    let data = before === null ? entryFromTrades(usable, config, options) : mergeTrades(before, usable, config, options)
    let action: ImportAction = !usable.length || (item.action === 'joins' && !joining.length) ? 'same' : item.action
    if (before !== null && action === 'same' && !sameNumbers(before, data)) action = 'refresh'
    // Nothing differs: the entry stays exactly as it is, the moment of its last import included.
    if (before !== null && action === 'same') data = before
    const gross = shown.every((trade) => trade.grossCents !== null) ? shown.reduce((sum, trade) => sum + trade.grossCents!, 0) : null
    const note =
      action === 'new' ? 'New'
      : action === 'same' ? held ? 'Kept saved results' : 'Already here'
      : action === 'refresh' ? 'Updates its numbers'
      : action === 'joins' ? `Adds ${joining.map((trade) => accountName(trade.account)).join(' and ')}’s numbers`
      : // A trade he told Q about: the file's fill confirms it, and from now on it is counted (once).
        before?.said ? `Confirms what you told Q: your ${label(item.entry!)}`
      : `Adds numbers to your ${label(item.entry!)}${isNoted(before!) ? '' : ' (no notes yet)'}`
    // A trade that stays in the other calendar says which: what the import does to it is not on the calendar showing.
    const where = before !== null && bookOf(before) !== into ? `, in ${BOOK_NAME[bookOf(before)]}` : ''
    planned.push({
      action,
      entryId: item.entry?.id ?? null,
      trades: shown,
      day: data.day,
      data,
      before,
      line: {
        minutes: journalClock(lead.tIn, zone).minutes,
        market: lead.instrument ?? lead.root,
        direction: lead.direction,
        qty: lead.qty,
        entry: toHundredths(lead.entry),
        exit: lead.exit === null ? null : toHundredths(lead.exit),
        grossCents: gross,
        note: `${note}${where}`
      }
    })
  }
  planned.sort((a, b) => leadOf(a.trades).tIn - leadOf(b.trades).tIn || (leadOf(a.trades).account < leadOf(b.trades).account ? -1 : 1))

  // ---- his trades of those days the file does not hold

  // A trade of his on a day the file brings, on accounts it had only by default (a trade made from
  // his words gets the run's, or the day's other trades', DAY.md 4.2) or on none: the day's
  // accounts are the ones the file's trades were on, so it takes them, by default still, no size
  // and no money (the trade's own size and prices work it out). Whichever order he imports and
  // splits in, the day ends the same. Each calendar (Eval | Funded) by itself: a trade on file is in
  // its own, a new one goes to `options.book`.
  const alongside: ImportPlan['alongside'] = []
  const inPlan = new Set(planned.map((item) => item.entryId).filter((id): id is string => id !== null))
  const homeOf = (item: PlannedEntry): Book => (item.entryId === null ? into : bookOf(item.before ?? item.data))
  for (const day of new Set(planned.map((item) => item.day))) for (const book of BOOKS) {
    const accounts: string[] = []
    for (const item of planned) {
      if (item.day !== day || homeOf(item) !== book) continue
      for (const leg of item.data.legs) if (leg.status === 'taken' && leg.accountId !== null && !accounts.includes(leg.accountId)) accounts.push(leg.accountId)
    }
    if (accounts.length === 0) continue
    for (const entry of entries) {
      const data = entry.data
      if (bookOf(data) !== book || inPlan.has(entry.id) || data.imported || data.kind !== 'trade' || data.missed || data.day !== day || data.entryPrice === null || passedOn(entry)) continue
      if (!data.legs.every((leg) => leg.origin?.from === 'default' && leg.status === 'taken' && leg.netCents === null)) continue
      const now = data.legs.map((leg) => (leg.contracts === null && leg.instrument === null ? leg.accountId : null))
      if (now.length === accounts.length && now.every((id, index) => id === accounts[index])) continue
      const legs = accounts.map((accountId) => ({ id: options.newId(), accountId, unnamed: null, contracts: null, instrument: null, status: 'taken' as const, netCents: null, netFrom: null, feesCents: null, origin: { from: 'default' as const } }))
      alongside.push({ entryId: entry.id, day, before: data, data: { ...data, legs } })
    }
  }

  // ---- the sheet's own lines

  const counts: Record<ImportAction, number> = { new: 0, fills: 0, joins: 0, refresh: 0, same: 0 }
  for (const item of planned) counts[item.action]++

  const names: string[] = []
  const note = (name: string): void => {
    if (!names.some((other) => platformName(other) === platformName(name))) names.push(name)
  }
  for (const file of files) for (const name of file.accounts) note(name)
  for (const trade of everyTrade) note(trade.account)
  const ofAccount = (name: string): FileTrade[] => everyTrade.filter((trade) => platformName(trade.account) === platformName(name))
  const accounts = names.map((name) => ({ name, accountId: accountIdOf(name, config), trades: ofAccount(name).length }))
  const totals = names
    .map((name) => {
      const own = ofAccount(name)
      const withMoney = own.filter((trade) => trade.grossCents !== null)
      const net = (trade: FileTrade): Cents => fileNet(trade, config.profile) ?? 0
      const fees = withMoney.map((trade) => feesOf(trade, config.profile))
      // The fees of the day only when every trade with a result has them: a part of them would read as all of them.
      const known = fees.length > 0 && fees.every((fee) => fee !== null)
      return {
        account: name,
        trades: own.length,
        grossCents: withMoney.length === 0 ? null : withMoney.reduce((sum, trade) => sum + trade.grossCents!, 0),
        feesCents: known ? fees.reduce((sum, fee) => sum + fee!.cents, 0) : null,
        feesFrom: !known ? null : fees.some((fee) => fee!.from === 'setting') ? ('setting' as const) : ('file' as const),
        wins: withMoney.filter((trade) => net(trade) > 0).length,
        losses: withMoney.filter((trade) => net(trade) < 0).length
      }
    })
    .filter((total) => total.trades > 0)

  for (const file of files) for (const warning of file.warnings) warn(file.name ? `${file.name}: ${warning}` : warning)
  const several = names.length > 1
  for (const trade of trades) for (const warning of trade.warnings) warn(`${tradeLabel(trade)}${several && trade.account ? ` on ${accountName(trade.account)}` : ''}: ${warning}`)
  for (const trade of trades) {
    if (trade.tOut !== null && trade.grossCents === null && pointValueCents(trade.root) === null) warn(`${trade.root}: this journal does not know what a point of it is worth, so its trades come in without money.`)
    if (!pricesFit(trade)) warn(`${trade.root} ticks finer than the journal's prices (hundredths of a point): its trades get their times and money, no prices.`)
    if (trade.account === '') warn('One file does not say which account it is from: its trades are on an account not named yet.')
  }

  const starts = files.map((file) => file.completeFrom).filter((moment): moment is number => moment !== null)
  return { entries: planned, alongside, accounts, days: [...new Set(planned.map((item) => item.day))].sort(), counts, totals, warnings, completeFrom: starts.length === 0 ? null : Math.max(...starts) }
}
