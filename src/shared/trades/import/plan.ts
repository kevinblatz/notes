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
 *   back     it is in Trash: it comes back with everything of his when he ticks it;
 *   new      a new entry.
 * Trades of several accounts in one import that are one copied trade become one entry, also when
 * one of them copies in the other contract of the family (ES where the leader has MES).
 *
 * A trade still open at the end of the file is not imported: it has no result, and its numbers may
 * still change. One line says so, and the next file brings it whole.
 *
 * An entry an earlier import read wrong (the file holds its moments and has no such trade) becomes
 * the trade the file has there, with his words, instead of standing beside it (again.ts). A part
 * worked out by size, on an account whose own orders are in the files without this trade, goes.
 *
 * Nothing is matched on a guess: where two entries, or two trades, could equally be meant, the
 * trade becomes a new entry and the plan says why.
 *
 * Eval | Funded (book.ts): a copied trade is one trade, whatever accounts it was on, and each
 * account's part of it is in the calendar of that account's kind (entry.ts). So a trade is found
 * again, and another account's fill `joins` it, wherever it is; the part joins in its own calendar,
 * and the parts that were there stay in theirs. What he typed is looked for in the trade's own
 * calendar first (the one showing, `options.book`, when it is in both), and in the other one only
 * for a trade nothing there fits.
 *
 * A trade he did not take is never his trade to fill: an entry marked so, and one whose own words
 * tell a setup he saw and passed on ("missed the short off the eqh sweep, didnt take it"), unless
 * he said it was a trade after all.
 */
import { INSTRUMENT_KEYS, type InstrumentKey } from '../../risk'
import { bookOf, bookOfKind, BOOKS, calendarNames, calendarsOf, inBoth, legBook, otherBook, seenIn, standsIn } from '../book'
import { fileGross } from '../math'
import { isNoted, realStartMin } from '../query'
import { contextFor } from '../reader/apply'
import { readerContext } from '../reader/context'
import { MISSED_KEY, readEntry, type NotTaken, type Reading } from '../reader/read'
import { toldOneByOne } from '../tally'
import { journalClock, momentOf, tradingDayAt } from '../time'
import { ACCOUNT_COLORS, type Account, type AccountKind, type Book, type Cents, type DayKey, type Entry, type EntryData, type JournalConfig, type Leg } from '../types'
import { buildTrades } from './build'
import { coverOf, readAgain } from './again'
import { alike, filledOf, nearEnough, oneFamily, overlapping } from './copies'
import { accountIdOf, entryFromTrades, feesOf, fileNet, importedRoot, inCalendars, leadOf, mergeTrades, platformName, pricesFit, toHundredths, type Wrong } from './entry'
import { equal, hasHisOwn, orderKey, orderKeys } from './once'
import { joinPages } from './tradesyncer'
import { contractRoot, familyOf, pointValueCents } from './products'
import type { FileTrade, ImportAction, ImportPlan, ParsedFile, PlannedEntry, PlanOptions } from './types'

/** An order canceled this soon after a trade closed was still that trade's. */
const AFTER_CLOSE_MS = 5_000
/** A time he typed is his trade's when it is within this of the file's (Q uses the same rule for a trade told after the file is in). */
export const TYPED_WINDOW_MS = 5 * 60_000
/** A thought saved this soon after a trade closed is still about it. */
const HELD_GRACE_MS = 60_000

const listed = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]!}`)

/** "9:42", "14:05": a time on the journal's clock, as the window writes it. */
const clock = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`

/**
 * Whether two versions of an entry hold the same numbers from the file: what an import writes
 * (day, times, market, direction, prices, size, legs, the mark), leaving aside the moment of the
 * import. Everything else on the entry is his, and no reason to call a trade changed. Neither is
 * his fee: what an import wrote down from it is worked out again whenever the money is read
 * (math.ts `legNet`), so a fee set since then does not make every trade of an old file new again.
 */
function sameNumbers(a: EntryData, b: EntryData): boolean {
  const leg = ({ feesFrom, ...rest }: Leg): unknown => (feesFrom === 'setting' ? { ...rest, netCents: fileGross({ ...rest }) ?? rest.netCents, feesCents: null } : feesFrom ? { ...rest, feesFrom } : rest)
  const numbers = (data: EntryData): unknown => [
    data.day, data.entryMin, data.exitMin, data.instrument, data.direction, data.entryPrice, data.exitPrice, data.stopPrice, data.targetPrice,
    data.stopDistance, data.contracts, data.legs.map((item) => ({ ...(leg(item) as object), book: legBook(item, data) })), data.origins, data.imported ? { ...data.imported, at: 0 } : null
  ]
  return equal(numbers(a), numbers(b))
}

const linked = (a: FileTrade, b: FileTrade): boolean => !!a.follows && !!b.follows && a.follows.some((id) => b.follows!.includes(id))

/**
 * Trades of several accounts that are one copied trade: the same direction and family, overlapping,
 * and opened by the same order of the leader. Where the file links no order, the nearest one of the
 * same contract opened within 90 seconds, or of the family's other contract within five.
 */
function copiedTrades(trades: readonly FileTrade[]): FileTrade[][] {
  const clusters: FileTrade[][] = []
  for (const trade of trades) {
    const could = clusters.filter((cluster) => {
      return alike(cluster[0]!, trade) && !cluster.some((other) => platformName(other.account) === platformName(trade.account))
    })
    const apart = (cluster: readonly FileTrade[]): number => Math.abs(cluster[0]!.tIn - trade.tIn)
    const near = could
      .filter((cluster) => nearEnough(cluster[0]!, trade))
      .sort((a, b) => Number(b[0]!.root === trade.root) - Number(a[0]!.root === trade.root) || apart(a) - apart(b))
    const home = could.find((cluster) => cluster.some((other) => linked(other, trade))) ?? near[0]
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
/** In Trash with a file's trade on it. One an Undo of its import put there, with nothing of his on it, was never his to look for: the file brings it as new. */
const thrownAway = (entry: Entry): boolean => entry.deletedAt !== null && !entry.data.draft && !!entry.data.imported && !(entry.data.imported.undone && !hasHisOwn(entry.data))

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

const FUNDED_WORDS: readonly string[] = ['funded', 'pa', 'xfa']
const EVALUATION_WORDS: readonly string[] = ['evaluation', 'eval', 'combine', 'challenge']

/**
 * The kind of account a platform's own name plainly says: a word of it is one of these ("PA-…-04" is
 * a performance account, a funded one), or it is another account's name with PA put before it, written
 * as one word. Null when it says neither, or both. `others`: the names of his other accounts.
 */
export function kindInName(platform: string, others: Iterable<string> = []): Extract<AccountKind, 'evaluation' | 'funded'> | null {
  const wordsOf = (name: string): string[] => name.toLowerCase().match(/[a-z]+/g) ?? []
  const words = wordsOf(platform)
  const stem = words[0]?.startsWith('pa') ? words[0].slice(2) : ''
  const funded = words.some((word) => FUNDED_WORDS.includes(word)) || (stem.length > 2 && [...others].some((other) => wordsOf(other)[0] === stem))
  const evaluation = words.some((word) => EVALUATION_WORDS.includes(word))
  return funded === evaluation ? null : funded ? 'funded' : 'evaluation'
}

/** `journal.entries`: the live ones, and the ones in Trash too, so that a trade he threw away is known. */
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
  const read = without.size === 0 ? everyTrade : everyTrade.filter((trade) => !without.has(platformName(trade.account)))
  // Only what is over: a trade still open waits for the next file.
  const trades = read.filter((trade) => trade.tOut !== null)
  const entries = journal.entries.filter(live)
  /** The accounts the files name, in their order. */
  const names: string[] = []
  const note = (name: string): void => {
    if (!names.some((other) => platformName(other) === platformName(name))) names.push(name)
  }
  for (const file of files) for (const name of file.accounts) note(name)
  for (const trade of everyTrade) note(trade.account)
  /** With one account in the files, the boxes of "Also on" say who copies it; with several, the files do. */
  const making: PlanOptions = { ...options, copies: names.length === 1 }
  /** The calendar showing. */
  const into: Book = options.book ?? 'eval'
  const comes = new Map(names.map((name) => [platformName(name), bookOfKind(config.accounts.find((account) => account.id === accountIdOf(name, config))?.kind, into)]))
  /** The calendar an account's part of a trade comes into. */
  const partIn = (trade: FileTrade): Book => comes.get(platformName(trade.account)) ?? into
  /** The one a copied trade is looked for in first: the calendar showing when an account of it is there, else the only one it is in. */
  const firstOf = (cluster: readonly FileTrade[]): Book => (cluster.some((trade) => partIn(trade) === into) ? into : otherBook(into))
  /** Of these entries of one trade, the one its account's part goes to: in the part's own calendar, else in the one showing, else the first. */
  const homeOf = (trade: FileTrade, of: readonly Entry[]): Entry | undefined => [partIn(trade), into].flatMap((book) => of.filter((entry) => standsIn(entry.data, book)))[0] ?? of[0]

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
  /** All his words tell of a trade is a friend's, a bot's, a replay's, or only asked (reading/whose.ts), and nothing of one was put on the entry. */
  const notHis = (entry: Entry): boolean => !entry.data.imported && entry.data.direction === null && entry.data.entryPrice === null && readingOf(entry)?.others === true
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
  const byKey = new Map<string, Entry>()
  /** The accounts on each imported entry's mark, with the ones this plan adds. */
  const onMark = new Map<string, Set<string>>()
  for (const entry of entries) {
    if (!entry.data.imported) continue
    onMark.set(entry.id, new Set(entry.data.imported.trades.map((item) => platformName(item.account))))
    for (const item of entry.data.imported.trades) byKey.set(orderKey(item), entry)
  }
  const keyed = (trade: FileTrade): Entry | null => byKey.get(orderKey(trade)) ?? null

  const resolved: Resolved[] = []
  const pending: FileTrade[][] = []

  /** An entry another account's file made of the same trade, when exactly one is nearest. */
  const joinTarget = (cluster: readonly FileTrade[]): Entry | null => {
    const lead = leadOf(cluster)
    const [first, second] = entries
      .flatMap((entry) => {
        const held = filledOf(entry.data)
        if (!held || !alike(held, lead) || !nearEnough(held, lead)) return []
        const accounts = onMark.get(entry.id)!
        return cluster.some((trade) => accounts.has(platformName(trade.account))) ? [] : [{ entry, held, distance: Math.abs(held.tIn - lead.tIn) }]
      })
      .sort((a, b) => a.distance - b.distance)
    if (!first || !second) return first?.entry ?? null
    // One trade an older version kept twice, once in each calendar: the one in theirs.
    const twice = alike(first.held, second.held) && nearEnough(first.held, second.held) && !calendarsOf(first.entry.data).some((book) => standsIn(second.entry.data, book))
    if (twice) return homeOf(lead, [first.entry, second.entry])!
    return first.distance < second.distance ? first.entry : null
  }

  const queue = copiedTrades(trades)
  const covers = coverOf(files)
  const again = readAgain(
    entries,
    queue.filter((cluster) => !cluster.some(keyed)),
    read,
    covers
  )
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
    // None is: it may be one an earlier import read wrong. That entry is this trade, for every account of its that was.
    const wrong = homes.size === 0 ? again.entryOf(cluster) : null
    if (wrong) homes.set(wrong, [])
    for (const [entry, own] of homes) {
      const gone = again.gone(entry)
      for (const trade of rest.filter((other) => gone.has(platformName(other.account)))) {
        own.push(trade)
        rest.splice(rest.indexOf(trade), 1)
      }
    }
    if (homes.size > 0) {
      // The other accounts of this copied trade join its entry; where an older version kept the trade twice, once in each
      // calendar, the one in theirs.
      const joining = new Map<Entry, FileTrade[]>()
      for (const trade of rest) {
        const home = homeOf(trade, [...homes.keys()])!
        const accounts = onMark.get(home.id)!
        // Unless it already holds another trade of theirs.
        if (accounts.has(platformName(trade.account))) queue.push([trade])
        else {
          accounts.add(platformName(trade.account))
          joining.set(home, [...(joining.get(home) ?? []), trade])
        }
      }
      for (const [entry, own] of homes) {
        const more = joining.get(entry) ?? []
        resolved.push({ action: more.length > 0 ? 'joins' : 'same', entry, trades: [...own, ...more], joining: more })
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

  // The trades still open, one for all the accounts that hold it; not one an older export shows open and the journal has closed.
  // They get nothing and bring nothing, but one of them may be what he typed about: they are weighed with the rest below.
  const waiting = copiedTrades(read.filter((trade) => trade.tOut === null && keyed(trade)?.data.imported?.tOut == null))
  const waits = new Set(waiting)
  const finished = new Set(pending)
  pending.push(...waiting.filter((cluster) => !cluster.some(keyed)))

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
   * he passed on too (only to tell him why one was not given its trade). `stoodIn`: one whose market
   * was never said (the last one traded, put in by default) fits either family too.
   */
  const typedFor = (cluster: readonly FileTrade[], book: Book, passed = false, stoodIn = false): Entry[] => {
    const lead = leadOf(cluster)
    const family = familyOf(lead.instrument)
    if (family === null) return []
    const day = dayOf(cluster)
    return entries.filter((entry) => {
      const data = entry.data
      const market = familyOf(data.instrument) === family || (stoodIn && data.instrument !== null && data.origins.instrument?.from === 'default')
      if (bookOf(data) !== book || data.imported || data.kind !== 'trade' || data.missed || data.day !== day || !market || (data.direction !== null && data.direction !== lead.direction) || (!passed && passedOn(entry))) return false
      if (!nameIt(entry, lead, family, data) || notHis(entry)) return false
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
  const atHisTime = (cluster: readonly FileTrade[], entry: Entry): boolean => {
    const moment = typedAt(entry)
    return moment !== null && Math.abs(moment - minuteOf(cluster)) <= TYPED_WINDOW_MS
  }
  /**
   * His entries at the time he typed. One whose market only stood in ("took a short at 9:20", read on an MES day) is this trade of
   * the other market too, when no trade of the market that stands in was taken then: the file says what he traded.
   */
  const timedFor = (cluster: readonly FileTrade[], book: Book, passed = false): Entry[] => {
    const family = familyOf(leadOf(cluster).instrument)
    return typedFor(cluster, book, passed, true).filter((entry) => {
      if (typedUsed.has(entry.id) || !atHisTime(cluster, entry)) return false
      if (familyOf(entry.data.instrument) === family) return true
      return entry.data.entryPrice === null && !open().some((other) => familyOf(leadOf(other).instrument) !== family && atHisTime(other, entry) && typedFor(other, book, passed).includes(entry))
    })
  }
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
      if (readingOf(entry)?.looking || notHis(entry)) return false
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
  /** Every other trade of that day, family and direction one with no time could have been: in these files, or in its own calendar from an import before. */
  const couldBe = (entry: Entry): number => {
    const own = bookOf(entry.data)
    const family = familyOf(entry.data.instrument)
    const fits = (instrument: EntryData['instrument'], direction: EntryData['direction'], day: DayKey): boolean => day === entry.data.day && familyOf(instrument) === family && (entry.data.direction === null || entry.data.direction === direction)
    const inPlan = new Set(resolved.filter((item) => item.entry && item.action !== 'fills').map((item) => item.entry!.id))
    let count = 0
    for (const item of resolved) if (item.action !== 'fills' && item.entry && standsIn(item.entry.data, own) && fits(leadOf(item.trades).instrument, leadOf(item.trades).direction, dayOf(item.trades))) count++
    for (const cluster of open()) if (fits(leadOf(cluster).instrument, leadOf(cluster).direction, dayOf(cluster))) count++
    for (const other of entries) if (other.data.imported && standsIn(other.data, own) && !inPlan.has(other.id) && fits(other.data.instrument, other.data.direction, other.data.day)) count++
    return count
  }
  /** The entries with no time each trade of the files was weighed against. */
  const untimed = new Map<FileTrade[], Entry[]>()

  /**
   * The trades of `mine` given to his entries of one calendar, by every rule in its order, and the
   * ones nothing in that calendar fits. A trade that fits several of his there is not among those:
   * it stays new with its warning, and is not looked for in the other calendar. `rival`: the trades
   * that could be the ones he typed there, whether or not they are given theirs now.
   */
  const matchIn = (book: Book, mine: ReadonlySet<FileTrade[]>, rival: (cluster: FileTrade[]) => boolean): Set<FileTrade[]> => {
    if (mine.size === 0) return new Set()
    const rivals = (): FileTrade[][] => open().filter(rival)
    // His prices first: a trade of his (typed, or made from his words) whose In, and Out when he
    // gave one, are the file's to the tick is that trade, whatever its time says. Each must be the
    // other's only match.
    const priced = new Map(rivals().map((cluster) => [cluster, pricedFor(cluster, book)]))
    for (const [cluster, matches] of priced) {
      if (!mine.has(cluster) || matches.length !== 1) continue
      const entry = matches[0]!
      if ([...priced.values()].filter((others) => others.includes(entry)).length === 1) fillWith(cluster, entry)
    }

    // Then a time he typed: within five minutes, paired by the nearest minute, one to one. Only a
    // trade with two of his as near, or one of his with two trades as near, is not guessed.
    for (let paired = true; paired; ) {
      paired = false
      for (const cluster of rivals()) {
        if (settledClusters.has(cluster) || !mine.has(cluster)) continue
        const near = nearest(timedFor(cluster, book), (entry) => distance(cluster, entry))
        const one = counting(near)
        if (one.length !== 1) continue
        const entry = one[0]!
        const claimants = nearest(rivals().filter((other) => timedFor(other, book).includes(entry)), (other) => distance(other, entry))
        if (claimants.length !== 1 || claimants[0] !== cluster) continue
        fillCounted(cluster, near, entry)
        paired = true
      }
    }
    /** A trade whose time still fits a typed time of his: it waits for no other rule. */
    const timed = new Map(rivals().map((cluster) => [cluster, timedFor(cluster, book)]))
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
    for (const cluster of rivals()) {
      if (timedLeft(cluster) > 0) continue
      const matches = heldFor(cluster, book)
      if (matches.length === 1) heldClaims.set(matches[0]!.id, [...(heldClaims.get(matches[0]!.id) ?? []), cluster])
    }
    for (const cluster of rivals()) {
      if (!mine.has(cluster) || timedLeft(cluster) > 0) continue
      const matches = heldFor(cluster, book)
      if (matches.length !== 1 || heldClaims.get(matches[0]!.id)!.length !== 1) continue
      fillWith(cluster, matches[0]!)
    }

    // No time typed: only when it is the only candidate either way (couldBe). In a calendar that is not
    // the trade's own, a price of his that is not this trade's says it is another one (his own of that
    // price may just have been given to a trade there).
    const loose = (cluster: FileTrade[]): Entry[] => typedFor(cluster, book).filter((entry) => realStartMin(entry.data) === null && (book === firstOf(cluster) || entry.data.entryPrice === null))
    for (const cluster of pending) if (mine.has(cluster)) untimed.set(cluster, [...(untimed.get(cluster) ?? []), ...loose(cluster)])
    for (const cluster of rivals()) {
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
  // Every trade in its own calendar first, with every rule; only one that nothing there fits is looked for in the other.
  const there = otherBook(into)
  const standing = (book: Book) => (cluster: FileTrade[]): boolean => cluster.some((trade) => partIn(trade) === book)
  const startingIn = (book: Book): Set<FileTrade[]> => new Set([...finished].filter((cluster) => firstOf(cluster) === book))
  const left = { here: matchIn(into, startingIn(into), standing(into)), there: matchIn(there, startingIn(there), standing(there)) }
  matchIn(there, left.here, () => true)
  matchIn(into, left.there, () => true)

  // What nothing in the journal is: thrown away before, or new. In Trash twice, the one with something of his is meant, then
  // the last one he threw away; one whose trade is in the journal already is not looked for.
  const inTrash = new Map<string, Entry>()
  for (const entry of [...journal.entries].filter(thrownAway).sort((a, b) => Number(hasHisOwn(a.data)) - Number(hasHisOwn(b.data)) || a.deletedAt! - b.deletedAt!)) {
    const keys = orderKeys(entry.data)
    if (!keys.some((key) => byKey.has(key))) for (const key of keys) inTrash.set(key, entry)
  }
  for (const cluster of open()) {
    if (waits.has(cluster)) continue
    settledClusters.add(cluster)
    if (!cluster.some((trade) => inTrash.has(orderKey(trade)))) {
      resolved.push({ action: 'new', entry: null, trades: cluster, joining: [] })
      continue
    }
    const found = new Map<Entry, FileTrade[]>()
    const rest: FileTrade[] = []
    for (const trade of cluster) {
      const entry = inTrash.get(orderKey(trade))
      if (entry) found.set(entry, [...(found.get(entry) ?? []), trade])
      else rest.push(trade)
    }
    // The accounts Trash does not know are the same trade: they go with it, unless it holds another trade of theirs.
    const alone: FileTrade[] = []
    for (const trade of rest) {
      const home = homeOf(trade, [...found.keys()].filter((entry) => !entry.data.imported!.trades.some((item) => platformName(item.account) === platformName(trade.account))))
      if (home) found.set(home, [...found.get(home)!, trade])
      else alone.push(trade)
    }
    for (const [entry, own] of found) resolved.push({ action: 'back', entry, trades: own, joining: [] })
    if (alone.length > 0) resolved.push({ action: 'new', entry: null, trades: alone, joining: [] })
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
    const own = wouldIn(firstOf(item.trades))
    const would = own.size > 0 ? own : wouldIn(otherBook(firstOf(item.trades)))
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
    if (!item.entry || !mark || item.action === 'back' || mark.tOut === null || toldOnce.has(item.entry.id) || item.entry.data.reader.dismissed.includes(MISSED_KEY)) continue
    if (item.entry.data.loggedAt < mark.tIn || item.entry.data.loggedAt > mark.tOut + HELD_GRACE_MS || !readingOf(item.entry)?.notTaken?.setup) continue
    toldOnce.add(item.entry.id)
    warn(`Your words on the ${tradeLabel(leadOf(item.trades))} read as a setup you did not take. The trade stays as it is. If they are about another setup, move them to an entry of their own.`)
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
  /** What the files show to be wrong on an entry an import made: accounts read wrong, and parts worked out by size for an account whose own orders say it did not take the trade. */
  const wrongOn = (entry: Entry): Wrong => {
    const mark = entry.data.imported!
    const notTaken = new Set<string>()
    const root = importedRoot(entry.data)!
    const end = mark.tOut ?? mark.tIn
    if (names.length > 1) {
      for (const name of names) {
        const id = accountIdOf(name, config)
        if (id === null || without.has(platformName(name)) || mark.trades.some((item) => platformName(item.account) === platformName(name)) || !covers(name, mark.tIn, end)) continue
        if (!read.some((trade) => platformName(trade.account) === platformName(name) && trade.direction === entry.data.direction && oneFamily(trade.root, root) && overlapping(trade, mark))) notTaken.add(id)
      }
    }
    return { gone: again.gone(entry), notTaken }
  }
  const planned: PlannedEntry[] = []
  for (const item of resolved) {
    const before = item.entry?.data ?? null
    const lead = leadOf(item.trades)
    let data = before === null ? entryFromTrades(item.trades, config, making) : mergeTrades(before, item.trades, config, making, item.entry && before.imported ? wrongOn(item.entry) : null)
    let action: ImportAction = item.action
    if (before !== null && action === 'same' && !sameNumbers(before, data)) action = 'refresh'
    // Nothing differs: the entry stays exactly as it is, the moment of its last import included.
    if (before !== null && action === 'same') data = before
    // Out of Trash it comes in again, and so does each part: in the calendar its account's kind says now.
    if (before !== null && action === 'back') data = inCalendars(data, config, into)
    const gross = item.trades.every((trade) => trade.grossCents !== null) ? item.trades.reduce((sum, trade) => sum + trade.grossCents!, 0) : null
    const note =
      action === 'new' ? 'New'
      : action === 'same' ? 'Already here'
      : action === 'back' ? 'Back from Trash'
      : action === 'refresh' ? 'Updates its numbers'
      : action === 'joins' ? `Adds ${item.joining.map((trade) => accountName(trade.account)).join(' and ')}’s numbers`
      : // A trade he told Q about: the file's fill confirms it, and from now on it is counted (once).
        before?.said ? `Confirms what you told Q: your ${label(item.entry!)}`
      : `Adds numbers to your ${label(item.entry!)}${isNoted(before!) ? '' : ' (no notes yet)'}`
    // A trade that is not in the calendar showing says where it is; one he typed in a calendar none of its accounts is in, where it is from now on.
    const now = calendarsOf(data)
    const leaves = before !== null && !calendarsOf(before).some((book) => now.includes(book))
    const where = now.includes(into) && !leaves ? '' : `, ${leaves ? 'now ' : ''}in ${calendarNames(now)}`
    planned.push({
      action,
      entryId: item.entry?.id ?? null,
      trades: item.trades,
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
  // splits in, the day ends the same. Each calendar (Eval | Funded) by itself: of a trade in both, the
  // accounts it has in this one.
  const alongside: ImportPlan['alongside'] = []
  const inPlan = new Set(planned.map((item) => item.entryId).filter((id): id is string => id !== null))
  for (const day of new Set(planned.map((item) => item.day))) for (const book of BOOKS) {
    const accounts: string[] = []
    for (const item of planned) {
      if (item.day !== day || !standsIn(item.data, book) || item.action === 'back') continue
      for (const leg of seenIn(item.data, book).legs) if (leg.status === 'taken' && leg.accountId !== null && !accounts.includes(leg.accountId)) accounts.push(leg.accountId)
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

  // ---- his counts of those days, whose trades are there now one by one

  // Each calendar by itself: the count stands in one, and is weighed against the trades that one shows of the day once the
  // files are in, wherever a file put them. A count he gave accounts of both kinds is left to him.
  const lifted: ImportPlan['lifted'] = []
  const comesInto = (item: PlannedEntry, book: Book): boolean => standsIn(item.data, book) && (item.before === null || item.action === 'back' || !standsIn(item.before, book))
  for (const day of new Set(planned.map((item) => item.day))) for (const book of BOOKS) {
    const there = planned.filter((item) => item.day === day && standsIn(item.data, book))
    if (!there.some((item) => comesInto(item, book))) continue
    const ofDay = entries.filter((entry) => entry.data.day === day && standsIn(entry.data, book) && !inPlan.has(entry.id))
    // One in Trash is on the day only if he brings it back: the sheet knows (`back`).
    const back = there.filter((item) => item.action === 'back').length
    const singles = ofDay.filter((entry) => entry.data.kind === 'trade' && !entry.data.missed && !passedOn(entry)).length + there.length - back
    const record = ofDay.find((entry) => entry.data.kind === 'day')?.data ?? null
    for (const entry of toldOneByOne(ofDay.filter((one) => !inBoth(one.data)), record, singles + back)) {
      lifted.push({ entryId: entry.id, day, book, words: entry.data.rawText, back: Math.max(0, entry.data.tradeCountMax! - singles) })
    }
  }

  // ---- the sheet's own lines

  const counts: ImportPlan['counts'] = { new: 0, fills: 0, joins: 0, refresh: 0, same: 0 }
  for (const item of planned) counts[item.action] = (counts[item.action] ?? 0) + 1

  const ofAccount = (name: string): FileTrade[] => everyTrade.filter((trade) => trade.tOut !== null && platformName(trade.account) === platformName(name))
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

  // One whose end is in the files but could not be read is not open: the file's own warning names it.
  const lost = (trade: FileTrade): boolean => files.some((file) => (file.holes ?? []).some((hole) => hole.contract === trade.contract && platformName(hole.account) === platformName(trade.account)))
  const unended = waiting.map((cluster) => cluster.filter((trade) => !lost(trade))).filter((cluster) => cluster.length > 0)
  if (unended.length > 0) {
    const on = names.filter((name) => unended.some((cluster) => cluster.some((trade) => platformName(trade.account) === platformName(name))))
    const where = on.length < names.filter((name) => !without.has(platformName(name))).length ? ` on ${listed(on.map(accountName))}` : ''
    warnings.unshift(unended.length === 1 ? `1 trade is still open${where}: import again after it closes.` : `${unended.length} trades are still open${where}: import again after they close.`)
  }
  // An entry the files contradict and have no trade for: his to look at, nothing is done to it.
  const placed = new Set(resolved.map((item) => item.entry))
  for (const entry of entries) {
    const mark = entry.data.imported
    if (!mark || placed.has(entry) || !files.some((file) => (file.source ?? 'tradovate') === mark.source) || !mark.trades.every((item) => again.gone(entry).has(platformName(item.account)))) continue
    warn(`Your ${label(entry)} from an earlier import is not in this file. If it is wrong, move it to Trash.`)
  }

  for (const file of files) for (const warning of file.warnings) warn(file.name ? `${file.name}: ${warning}` : warning)
  const several = names.length > 1
  for (const trade of trades) for (const warning of trade.warnings) warn(`${tradeLabel(trade)}${several && trade.account ? ` on ${accountName(trade.account)}` : ''}: ${warning}`)
  for (const trade of trades) {
    if (trade.grossCents === null && pointValueCents(trade.root) === null) warn(`${trade.root}: this journal does not know what a point of it is worth, so its trades come in without money.`)
    if (!pricesFit(trade)) warn(`${trade.root} ticks finer than the journal's prices (hundredths of a point): its trades get their times and money, no prices.`)
    if (trade.account === '') warn('One file does not say which account it is from: its trades are on an account not named yet.')
  }

  // The accounts whose trade the start of the file cuts, less the ones whose trade is in the journal already: another file brought it.
  const known = (account: string, order: { contract: string; at: number }): boolean =>
    entries.some((entry) => {
      const mark = entry.data.imported
      return !!mark && mark.tOut !== null && mark.tIn <= order.at && order.at <= mark.tOut + AFTER_CLOSE_MS && mark.trades.some((item) => platformName(item.account) === platformName(account) && item.key.includes(`|${contractRoot(order.contract)}|`))
    })
  const cut: string[] = []
  for (const file of files) {
    for (const account of file.cut?.accounts ?? []) {
      const own = file.orders.filter((order) => file.cut!.orders.includes(order.id))
      const left = own.some((order) => order.account === account) ? own.filter((order) => order.account === account) : own
      if (!without.has(platformName(account)) && !left.every((order) => known(account, { contract: order.contract, at: order.filledAt ?? order.doneAt ?? order.placedAt ?? 0 }))) cut.push(account)
    }
  }

  const starts = files.map((file) => file.completeFrom).filter((moment): moment is number => moment !== null)
  return { entries: planned, alongside, lifted, cut, accounts, days: [...new Set(planned.map((item) => item.day))].sort(), counts, totals, warnings, completeFrom: starts.length === 0 ? null : Math.max(...starts) }
}
