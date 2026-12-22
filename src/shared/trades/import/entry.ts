/**
 * What an imported trade puts on a journal entry (IMPORT.md 3.1), as pure functions that return
 * a new EntryData and change nothing.
 *
 * The file is a fact, his words are his. The numbers a file gives (day, times, market, direction,
 * prices, size, legs) carry no origin: to the paragraph reader they look set by hand, so it never
 * overwrites them. Everything of his (the paragraph, setup, confluences, timeframes, feelings,
 * mistakes, rule answers, pictures, review, a typed R) is passed through untouched.
 *
 * Eval | Funded (book.ts): the trade is one, and each account's part of it goes to the calendar of
 * that account's kind when it comes in. A part an earlier import brought stays where it is.
 */
import { bookOf, bookOfKind, legBook, withPartBooks } from '../book'
import { MAX_PRICE } from '../sanitize'
import { fileGross, usualStopOf } from '../math'
import { realEndMin, realStartMin } from '../query'
import { newEntryData, withdrawKeys } from '../reader/apply'
import { addDays, hasLegacyTradingDay, journalClock, momentOf, tradingDayAt } from '../time'
import type { InstrumentKey } from '../../risk'
import type { Book, Cents, EntryData, Hundredths, ImportMark, JournalConfig, Leg } from '../types'
import { contractRoot, ticksInHundredths } from './products'
import type { FileTrade, PlanOptions, Price4 } from './types'

/** A platform account's name as it is compared: spaces evened out, capitals ignored. */
export function platformName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** The journal account that claims a platform account's name (Account.platformIds); null: none yet. */
export function accountIdOf(platformAccount: string, config: Pick<JournalConfig, 'accounts'>): string | null {
  const wanted = platformName(platformAccount)
  if (wanted === '') return null
  return config.accounts.find((account) => (account.platformIds ?? []).some((id) => platformName(id) === wanted))?.id ?? null
}

/** A Price4 to the journal's hundredths of a point, a half away from zero. */
export function toHundredths(price: Price4): Hundredths {
  const rounded = Math.round(Math.abs(price) / 100)
  return price < 0 ? -rounded : rounded
}

/**
 * Whether the journal's prices can hold this trade's prices: its product ticks in whole
 * hundredths of a point (an average of fills is then rounded to the cent of a point, which is
 * harmless). For a product this journal does not know, every fill must already be whole
 * hundredths. Silver or a currency is not held: a rounded price would read as "no move".
 */
export function pricesFit(trade: FileTrade): boolean {
  return ticksInHundredths(trade.root) ?? trade.fills.every((fill) => fill.price % 100 === 0)
}

/** A price for the entry: null when the journal cannot hold it (finer than hundredths, or out of its range). */
function entryPrice(trade: FileTrade, price: Price4 | null): Hundredths | null {
  if (price === null || !pricesFit(trade)) return null
  const hundredths = toHundredths(price)
  return hundredths >= 1 && hundredths <= MAX_PRICE ? hundredths : null
}

/**
 * A closed trade's fees and where they are from: the file's own when it gave them; otherwise his
 * fee for one contract, one side, in this market (Profile.feePerSide; DAY.md 3) times every
 * contract bought and every contract sold (a round trip of 8 is 8 × 2 sides). Null: not known
 * (no fees in the file and no setting for the market), and for a trade with no result yet.
 */
export function feesOf(trade: Pick<FileTrade, 'grossCents' | 'feesCents' | 'instrument' | 'fills'>, profile?: Pick<JournalConfig['profile'], 'feePerSide'>): { cents: Cents; from: 'file' | 'setting' } | null {
  if (trade.grossCents === null) return null
  if (trade.feesCents !== null) return { cents: trade.feesCents, from: 'file' }
  const perSide = trade.instrument === null ? undefined : profile?.feePerSide?.[trade.instrument]
  if (perSide === undefined || !Number.isSafeInteger(perSide) || perSide < 0) return null
  return { cents: sidesOf(trade) * perSide, from: 'setting' }
}

/** Every contract bought and every contract sold on a trade: what a fee is paid on. */
const sidesOf = (trade: Pick<FileTrade, 'fills'>): number => trade.fills.reduce((sides, fill) => sides + fill.qty, 0)

/** What this account made on the trade: the fills' gross less its fees when they are known (the file's, or his fee per side); null without a result. */
export function fileNet(trade: Pick<FileTrade, 'grossCents' | 'feesCents' | 'instrument' | 'fills'>, profile?: Pick<JournalConfig['profile'], 'feePerSide'>): Cents | null {
  return trade.grossCents === null ? null : trade.grossCents - (feesOf(trade, profile)?.cents ?? 0)
}

/**
 * The leg of an account whose own file supplied the trade. An account no journal account claims yet
 * is one unnamed account. `market`: the entry's; an account that traded another one of the family
 * (ES where the leader has MES) keeps its own on the leg.
 */
function fileLeg(id: string, trade: FileTrade, market: InstrumentKey | null, config: Pick<JournalConfig, 'accounts' | 'profile'>): Leg {
  const accountId = accountIdOf(trade.account, config)
  const netCents = fileNet(trade, config.profile)
  const fees = feesOf(trade, config.profile)
  return {
    id,
    accountId,
    unnamed: accountId === null ? { count: 1, kind: null, firm: null } : null,
    contracts: trade.qty,
    instrument: trade.instrument === market ? null : trade.instrument,
    status: 'taken',
    netCents,
    netFrom: netCents === null ? null : 'file',
    feesCents: fees?.cents ?? null,
    ...(fees ? { feesFrom: fees.from } : {}),
    ...(trade.tOut !== null && sidesOf(trade) !== trade.qty * 2 ? { sides: sidesOf(trade) } : {})
  }
}

/**
 * The fees he typed on this account's part stay when its trade is brought up to date from a file
 * that has none: nothing in the file says otherwise. A file with fees of its own, or a trade that
 * is another size now, is read as it is.
 */
function withHisFees(leg: Leg, was: Leg | null, trade: Pick<FileTrade, 'feesCents'>): Leg {
  if (was === null || was.netFrom !== 'file' || was.feesCents === null || was.feesFrom || trade.feesCents !== null || was.contracts !== leg.contracts) return leg
  const { feesFrom: _setting, ...rest } = leg
  const gross = fileGross(leg)
  return gross === null ? leg : { ...rest, netCents: gross - was.feesCents, feesCents: was.feesCents }
}

/**
 * How many contracts a copied account had: its usual size in the group, scaled when the lead
 * traded another size than its own usual one and the scaled size is whole (usual 2 and 2, the
 * lead trades 1: the copy trades 1); with no usual size, the lead's size.
 */
function copySize(member: { contracts: number | null }, lead: { contracts: number | null }, leadQty: number): number {
  if (member.contracts === null) return leadQty
  if (lead.contracts === null || lead.contracts === leadQty) return member.contracts
  const scaled = (member.contracts * leadQty) / lead.contracts
  return Number.isInteger(scaled) && scaled >= 1 ? scaled : member.contracts
}

/**
 * The legs of the other accounts of the copy group, when a file's account is a member: one per
 * member that is not archived and has no leg yet, with a size and no money (math.ts works the
 * money out from the prices and says "worked out"). Never on an account he left out of the import.
 *
 * Not for files of several accounts (`options.copies` false): only beside a file of one account do
 * the boxes on the sheet say which accounts copy it. A file with several accounts in it is the whole truth: an account that has no
 * trade there did not take it, and nothing is added.
 */
function copyLegs(trades: readonly FileTrade[], taken: ReadonlySet<string>, config: JournalConfig, options: Pick<PlanOptions, 'newId' | 'without' | 'copies'>): Leg[] {
  if (options.copies === false) return []
  const group = config.groups.find((item) => item.id === (config.importing?.copyTo ?? null))
  if (!group) return []
  const lead = trades.map((trade) => ({ trade, member: group.members.find((member) => member.accountId === accountIdOf(trade.account, config)) })).find((item) => item.member)
  if (!lead || !lead.member) return []
  const leftOut = new Set([...(options.without ?? [])].map((name) => accountIdOf(name, config)))
  const legs: Leg[] = []
  for (const member of group.members) {
    if (taken.has(member.accountId) || leftOut.has(member.accountId)) continue
    const account = config.accounts.find((item) => item.id === member.accountId)
    if (!account || account.archived) continue
    legs.push({ id: options.newId(), accountId: member.accountId, unnamed: null, contracts: copySize(member, lead.member, lead.trade.qty), instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null })
  }
  return legs
}

/**
 * The trade that gives an entry its numbers: the copier's leader when the file names one (the
 * account the others copy), else the first to open, then by account name.
 */
export function leadOf(trades: readonly FileTrade[]): FileTrade {
  return [...trades].sort((a, b) => Number(b.leader === true) - Number(a.leader === true) || a.tIn - b.tIn || (a.account < b.account ? -1 : a.account > b.account ? 1 : 0))[0]!
}

/** What the mark keeps of a trade as a whole: its moments, its contract, and that its stop was moved when the file shows it. */
function marked(lead: FileTrade): Pick<ImportMark, 'contract' | 'tIn' | 'tOut' | 'stopMoved'> {
  const moved = lead.stopMoved
  return { contract: lead.contract, tIn: lead.tIn, tOut: lead.tOut, ...(moved ? { stopMoved: { first: entryPrice(lead, moved.first), last: entryPrice(lead, moved.levels[moved.levels.length - 1] ?? null) } } : {}) }
}

const markOf = (trade: FileTrade): { account: string; key: string } => ({ account: trade.account, key: trade.key })

/**
 * Put the lead trade's numbers on an entry: day, times, market, direction, In and Out, size, and
 * a stop and a target from the file's orders when it has them.
 *
 * `first` is the first time a file's numbers reach this entry: the file's stop and target then
 * replace what is there, and with no stop price at all "my usual stop" for the market stands in
 * as a default distance (dim, replaced by anything typed or read). On a later import of the same
 * trade a stop or a target only fills an empty place (one he typed since is his), and the
 * stand-in distance is left as it was put: changing "my usual stop" does not rewrite old trades.
 *
 * A stop he moved is not the risk he took. The stop he said or typed for that trade stands then,
 * else the first one when the file still tells it, else none, and the usual stop stands in. An
 * entry brought in by a version that wrote the moved stop down (`wasMoved`: one of the levels the
 * file has at the end, on an entry whose mark does not say it was moved) loses it on the next drop.
 */
function putNumbers(draft: EntryData, lead: FileTrade, config: JournalConfig, first: boolean): void {
  const overwrite = first
  const zone = config.profile.timeZone
  if (draft.imported?.tIn !== lead.tIn || !hasLegacyTradingDay(draft, zone)) draft.day = tradingDayAt(lead.tIn, zone)
  draft.entryMin = journalClock(lead.tIn, zone).minutes
  draft.exitMin = lead.tOut === null ? null : journalClock(lead.tOut, zone).minutes
  draft.instrument = lead.instrument
  draft.direction = lead.direction
  draft.entryPrice = entryPrice(lead, lead.entry)
  draft.exitPrice = entryPrice(lead, lead.exit)
  draft.contracts = lead.qty
  for (const field of ['day', 'entryMin', 'exitMin', 'instrument', 'direction', 'entryPrice', 'exitPrice', 'contracts'] as const) delete draft.origins[field]

  const stop = entryPrice(lead, lead.stop)
  const target = entryPrice(lead, lead.target)
  const moved = lead.stopMoved?.levels.map((level) => entryPrice(lead, level)) ?? []
  const wasMoved = !first && !draft.imported?.stopMoved && draft.stopPrice !== stop && draft.origins.stopPrice === undefined && moved.includes(draft.stopPrice)
  if (wasMoved) draft.stopPrice = null
  const his = draft.stopPrice !== null || (draft.stopDistance !== null && draft.origins.stopDistance?.from !== 'default')
  if (stop !== null && (lead.stopMoved ? !his : overwrite || draft.stopPrice === null)) {
    draft.stopPrice = stop
    delete draft.origins.stopPrice
  }
  if (target !== null && (overwrite || draft.targetPrice === null)) {
    draft.targetPrice = target
    delete draft.origins.targetPrice
  }
  if (draft.stopPrice !== null) {
    // A stop price is known: a stand-in distance has nothing left to say.
    if (draft.origins.stopDistance?.from === 'default') {
      draft.stopDistance = null
      delete draft.origins.stopDistance
    }
  } else if ((first || wasMoved) && (draft.stopDistance === null || draft.origins.stopDistance?.from === 'default')) {
    const usual = usualStopOf(lead, config.profile)
    if (usual !== null) {
      draft.stopDistance = usual
      draft.origins.stopDistance = { from: 'default' }
    } else if (draft.origins.stopDistance?.from === 'default') {
      draft.stopDistance = null
      delete draft.origins.stopDistance
    }
  }
}

/** The app's own rule answers worked out again, and the reader's record cleared of keys that own nothing now. */
function settled(draft: EntryData, config: JournalConfig, options: PlanOptions): EntryData {
  return withdrawKeys(draft, [], config, { newId: options.newId })
}

/**
 * Every part in its calendar: the one it is in already (`had`, by its id), else the one its account's
 * kind says, else `otherwise` (an account of neither kind, or with no name yet).
 */
export function inCalendars(data: EntryData, config: Pick<JournalConfig, 'accounts'>, otherwise: Book, had: ReadonlyMap<string, Book> = new Map()): EntryData {
  return withPartBooks(data, (leg) => had.get(leg.id) ?? bookOfKind(config.accounts.find((account) => account.id === leg.accountId)?.kind, otherwise))
}

/**
 * A new entry from one copied trade: one FileTrade per account whose file holds it. The rules
 * are the active ones, unanswered, as any new entry gets them (the app's own answers included).
 */
export function entryFromTrades(trades: readonly FileTrade[], config: JournalConfig, options: PlanOptions): EntryData {
  const lead = leadOf(trades)
  const ordered = [lead, ...trades.filter((trade) => trade !== lead)]
  const draft = newEntryData(options.now, config, null, { newId: options.newId })
  draft.draft = false
  draft.origins = {}
  putNumbers(draft, lead, config, true)
  const legs = ordered.map((trade) => fileLeg(options.newId(), trade, lead.instrument, config))
  const taken = new Set(legs.map((leg) => leg.accountId).filter((id): id is string => id !== null))
  draft.legs = [...legs, ...copyLegs(ordered, taken, config, options)]
  draft.imported = { source: lead.source ?? 'tradovate', at: options.now, trades: ordered.map(markOf), ...marked(lead) }
  return inCalendars(settled(draft, config, options), config, options.book ?? 'eval')
}

const isMoneyKey = (key: string): boolean => key.startsWith('pnl:')

/**
 * The file's numbers put into an entry he typed himself. His words, setup, confluences,
 * timeframes, feelings, mistakes, rule answers, pictures, review and typed R stay exactly as
 * they are; times, prices, size and legs become the file's.
 *
 * The legs become the file's. Of his, only what carries something of his own on an account the
 * file does not name stays: a status (skipped, missed by the copier), money he typed for that
 * account, and an account he named in his words (its money, when it was only a share of a total,
 * left to be worked out). A leg with no account, last time's accounts (defaults) and accounts a
 * trade only had by default (an old run's, split into its trades) go.
 *
 * It then stands in the calendars of the accounts that took it, whichever he typed it in.
 */
function fillTyped(before: EntryData, trades: readonly FileTrade[], config: JournalConfig, options: PlanOptions): EntryData {
  const lead = leadOf(trades)
  const ordered = [lead, ...trades.filter((trade) => trade !== lead)]
  const draft = structuredClone(before)
  draft.kind = 'trade'
  draft.missed = false
  delete draft.origins.kind
  delete draft.origins.missed
  putNumbers(draft, lead, config, true)

  // A total read from his words ("+450 each") is no longer what is on the legs.
  const shared = draft.reader.applied.some(isMoneyKey)
  draft.reader.applied = draft.reader.applied.filter((key) => !isMoneyKey(key))

  const fromFile = ordered.map((trade) => fileLeg(options.newId(), trade, lead.instrument, config))
  const named = new Set(fromFile.map((leg) => leg.accountId).filter((id): id is string => id !== null))
  const his: Leg[] = []
  for (const leg of draft.legs) {
    // The file says who took it: a leg with no account, or on an account the file names, goes.
    if (leg.accountId === null || named.has(leg.accountId)) continue
    if (leg.origin?.from === 'default') continue
    if (leg.origin?.from === 'words' && isMoneyKey(leg.origin.key)) continue
    // Something of his own on another account stays: a status (skipped, missed by the copier) ...
    if (leg.status !== 'taken') {
      his.push(leg)
      continue
    }
    // ... money he typed or read for that account alone (a share of a total read from his words is not) ...
    const ownReading = leg.origin?.from === 'words' && /^leg:.*:-?\d+$/.test(leg.origin.key)
    const ownMoney = leg.netCents !== null && leg.netFrom === 'typed' && (!shared || ownReading)
    if (ownMoney) his.push(leg)
    // ... an account he named in his words, its money to be worked out. A leg he only had by
    // default (a run's accounts, split into its trades) goes, its size with it.
    else if (leg.origin?.from === 'words') his.push({ ...leg, netCents: null, netFrom: null })
  }
  const hisAccounts = new Set(his.map((leg) => leg.accountId).filter((id): id is string => id !== null))
  const copies = copyLegs(ordered, new Set([...named, ...hisAccounts]), config, options)
  draft.legs = [...fromFile, ...copies, ...his]
  draft.imported = { source: lead.source ?? 'tradovate', at: options.now, trades: ordered.map(markOf), ...marked(lead) }
  return inCalendars(settled(draft, config, options), config, bookOf(before))
}

/** Which leg of an imported entry belongs to each platform account of its mark: by the journal account, else in order among the unnamed. */
function legsOfMark(data: EntryData, mark: ImportMark, config: Pick<JournalConfig, 'accounts'>): Map<string, number> {
  const found = new Map<string, number>()
  const used = new Set<number>()
  for (const { account } of mark.trades) {
    const accountId = accountIdOf(account, config)
    const index = accountId === null ? -1 : data.legs.findIndex((leg, at) => leg.accountId === accountId && !used.has(at))
    if (index !== -1) {
      found.set(platformName(account), index)
      used.add(index)
    }
  }
  for (const { account } of mark.trades) {
    if (found.has(platformName(account))) continue
    const index = data.legs.findIndex((leg, at) => !used.has(at) && leg.accountId === null && !leg.origin && leg.unnamed?.count === 1 && leg.status === 'taken')
    if (index !== -1) {
      found.set(platformName(account), index)
      used.add(index)
    }
  }
  return found
}

/** What the files show to be wrong on an entry an import made (again.ts, plan.ts). */
export interface Wrong {
  /** The accounts (as names are compared) whose trade on the mark is not in the files: replaced by the one given now, or taken off. */
  gone: ReadonlySet<string>
  /** Journal accounts with a part only worked out by size, on a trade the files show they did not take. */
  notTaken: ReadonlySet<string>
}

/** A part worked out by size: nobody's word and no file's (copyLegs). */
const workedOut = (leg: Leg): boolean => leg.accountId !== null && leg.status === 'taken' && leg.netCents === null && !leg.origin

/** The stop and target of a trade that was read wrong are not this trade's: they go when the file has its own, or when they cannot be a stop or a target of it. */
function clearOthers(draft: EntryData, trade: FileTrade): void {
  const side = trade.direction === 'long' ? 1 : -1
  const entry = toHundredths(trade.entry)
  const wrong = (level: Hundredths | null, own: Price4 | null, losing: 1 | -1): boolean => level !== null && (own !== null || (entry - level) * side * losing <= 0)
  if (wrong(draft.stopPrice, trade.stop, 1)) {
    draft.stopPrice = null
    delete draft.origins.stopPrice
  }
  if (wrong(draft.targetPrice, trade.target, -1)) {
    draft.targetPrice = null
    delete draft.origins.targetPrice
  }
}

/**
 * A file's trades put onto an entry an import already made: each account's own leg gets its
 * exact numbers (a leg that was only worked out by size becomes the file's; an account that is
 * new to the entry gets a leg), and when the account is the entry's first, the entry's own
 * numbers follow. What the files show to be `wrong` on it goes. Nothing else is touched.
 */
function refreshImported(before: EntryData, mark: ImportMark, trades: readonly FileTrade[], config: JournalConfig, options: PlanOptions, wrong: Wrong | null): EntryData {
  const draft = structuredClone(before)
  const market = draft.instrument
  const legs = legsOfMark(draft, mark, config)
  const given = new Set(trades.map((trade) => platformName(trade.account)))
  const dropped = (account: string): boolean => wrong !== null && wrong.gone.has(platformName(account)) && !given.has(platformName(account))
  const off = new Set(mark.trades.filter((item) => dropped(item.account)).map((item) => draft.legs[legs.get(platformName(item.account)) ?? -1]?.id))
  for (const leg of draft.legs) if (workedOut(leg) && wrong?.notTaken.has(leg.accountId!)) off.add(leg.id)
  const { undone: _undone, ...kept } = mark
  const next: ImportMark = { ...kept, trades: mark.trades.filter((item) => !dropped(item.account)).map((item) => ({ ...item })), at: options.now }
  let first = next.trades[0] ? platformName(next.trades[0].account) : null
  // The leader's own trade first: when it joins an entry a copy made, it becomes the entry's first account.
  for (const trade of [...trades].sort((a, b) => Number(b.leader === true) - Number(a.leader === true))) {
    const name = platformName(trade.account)
    const place = next.trades.findIndex((item) => platformName(item.account) === name)
    if (place === -1 && trade.leader === true && name !== first) {
      next.trades.unshift(markOf(trade))
      next.source = trade.source ?? next.source
      first = name
    } else if (place === -1) next.trades.push(markOf(trade))
    else next.trades[place] = markOf(trade)

    const accountId = accountIdOf(trade.account, config)
    let index = legs.get(name) ?? -1
    // An account new to the mark may already have a leg here: worked out by size, or typed by him.
    if (index === -1 && accountId !== null) index = draft.legs.findIndex((leg) => leg.accountId === accountId)
    const was = index === -1 ? null : draft.legs[index]!
    const leg = withHisFees(fileLeg(was?.id ?? options.newId(), trade, market, config), was, trade)
    if (index === -1) draft.legs.push(leg)
    else draft.legs[index] = leg

    if (first === null || name === first || next.trades.length === 1) {
      first ??= name
      if (wrong?.gone.has(name)) clearOthers(draft, trade)
      putNumbers(draft, trade, config, false)
      delete next.stopMoved
      Object.assign(next, marked(trade))
    }
  }
  draft.legs = draft.legs.filter((leg) => !off.has(leg.id))
  // The entry took another market of the family (the leader's, in micros): every part keeps the one it traded.
  if (draft.instrument !== market) {
    for (const leg of draft.legs) {
      const own = leg.instrument ?? market
      leg.instrument = own === draft.instrument ? null : own
    }
  }
  draft.imported = next
  // His accounts' kinds count for what comes in: a part that was here stays in its calendar.
  const had = new Map(before.legs.map((leg) => [leg.id, legBook(leg, before)]))
  return inCalendars(settled(draft, config, options), config, options.book ?? 'eval', had)
}

/**
 * The entry as it will be once these trades are on it. An entry he typed gets the file's numbers
 * and keeps everything of his; an entry an import made gets each account's leg brought up to
 * what its file says.
 */
export function mergeTrades(before: EntryData, trades: readonly FileTrade[], config: JournalConfig, options: PlanOptions, wrong: Wrong | null = null): EntryData {
  if (trades.length === 0) return before
  return before.imported ? refreshImported(before, before.imported, trades, config, options, wrong) : fillTyped(before, trades, config, options)
}

/**
 * The trade's two moments (ms UTC): from the file when it was imported, to the second; otherwise
 * from its day and the clock minutes he gave. An Out time that would lie before the In time is
 * on the next trading day. Null without a time in. A legacy Chicago import can have an older
 * day key for a 17:xx fill. Its recorded timestamps still identify the original trade.
 */
export function momentsOf(data: EntryData, zone: string): { tIn: number; tOut: number | null } | null {
  if (data.imported) return { tIn: data.imported.tIn, tOut: data.imported.tOut }
  const start = realStartMin(data)
  if (start === null) return null
  const tIn = momentOf(data.day, start, zone)
  if (!Number.isFinite(tIn)) return null
  const end = realEndMin(data)
  if (end === null) return { tIn, tOut: null }
  let tOut = momentOf(data.day, end, zone)
  if (tOut < tIn) tOut = momentOf(addDays(data.day, 1), end, zone)
  return { tIn, tOut: Number.isFinite(tOut) && tOut >= tIn ? tOut : null }
}

/** The root of the contract an imported entry was made from; null for an entry that was not imported. */
export function importedRoot(data: Pick<EntryData, 'imported'>): string | null {
  return data.imported ? contractRoot(data.imported.contract) : null
}
