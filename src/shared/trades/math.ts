/**
 * The journal's arithmetic: points, R, outcome, money on legs, scope and the plan. Everything is
 * worked in whole hundredths and whole cents. Nothing here guesses: a figure whose parts are not
 * known comes back as null (or `known: false`), never as zero.
 */
import { INSTRUMENTS, tickValueCents } from '../risk'
import { inWindow } from './time'
import type { Cents, Entry, EntryData, Hundredths, JournalConfig, Leg, Outcome, Profile, R100, RuleAnswer, ScalarField, Scope } from './types'

/**
 * Through what a trade is looked at: his lists and his profile (the fee and the usual stop he
 * set), the accounts in view, and inside one account's group that account alone. The money, the
 * result (win, loss or flat) and the R of a trade from a file are all worked out for the same
 * view, so a W never stands beside a minus. A `QueryContext` (query.ts) is one.
 */
export interface View {
  config: Pick<JournalConfig, 'accounts' | 'groups' | 'profile'>
  /** The accounts in view; missing: every account. */
  scope?: Scope
  /** Inside one account's group: that account's id, or 'unnamed'. */
  account?: string | null
}

/**
 * A trade or a run: anything but a trading day's own record (DAY.md 3). The window keeps day
 * records apart from the entries; this is the second guard, used by every function that takes
 * entries (query, stats, similar, csv), so a day record that reached one changes no list, count,
 * figure, look-alike or export.
 */
export function isTradeLike(entry: Entry | EntryData): boolean {
  return ('data' in entry ? entry.data : entry).kind !== 'day'
}

/**
 * The single values only a trade he took has, by the field their origin is kept under: a side, a
 * price, a stop or a target, a time, a result (points, R, a win or a loss), a size, a count of
 * trades. The paragraph reader's own "fact about a trade of his own" (reader/read.ts
 * `resolveMissed`). Not a market, a setup or a confluence: what he only saw has those too ("nice
 * fvg on the 1m", "silver bullet window opens at 10", "nq 15m fvg"), and an observation is never
 * an execution.
 */
const TRADE_VALUES: ReadonlyArray<readonly [ScalarField, (data: EntryData) => boolean]> = [
  ['direction', (data) => data.direction !== null],
  ['entryPrice', (data) => data.entryPrice !== null],
  ['stopPrice', (data) => data.stopPrice !== null],
  ['targetPrice', (data) => data.targetPrice !== null],
  ['exitPrice', (data) => data.exitPrice !== null],
  ['stopDistance', (data) => data.stopDistance !== null],
  ['resultPoints', (data) => data.resultPoints !== null],
  ['entryMin', (data) => data.entryMin !== null],
  ['exitMin', (data) => data.exitMin !== null],
  ['window', (data) => data.windowStartMin !== null || data.windowEndMin !== null],
  ['tradeCount', (data) => data.tradeCountMin !== null || data.tradeCountMax !== null],
  ['winners', (data) => data.winners !== null],
  ['losers', (data) => data.losers !== null],
  ['breakevens', (data) => data.breakevens !== null],
  ['outcome', (data) => data.outcome !== null],
  ['r', (data) => data.r !== null],
  ['risk', (data) => data.riskCents !== null],
  ['contracts', (data) => data.contracts !== null]
]

/**
 * Readings turned down on an entry when he says outright that it is a trade: the not-taken one
 * by "I took it" (the reader's `MISSED_KEY`, reader/read.ts), and the run one by "One trade" chosen
 * by hand (box/reading.ts `setKindByHand`). Restated here so this file stays free of the reader.
 */
export const TOOK_IT_KEY = 'missed:true'
export const ONE_TRADE_KEY = 'kind:run'

/**
 * Whether his words or his hand tell a trade he took: a side, a price, a stop or a target, a time,
 * a result, a size, a count of trades, or an account of his own (named in his words or by hand,
 * skipped, missed by the copier, or with money on it). Or he said so outright: a run ("took 4-5
 * trades in the hour"), "I took it" on a setup kept as not taken, "One trade" chosen by hand, or
 * an entry made from a note with "Log as a trade" (it keeps the note's link, `noteIds`; a note he
 * links to an entry by hand says the same). A value the app put in by default (last time's market
 * and accounts, the day) is not his. "long MES 6915, stopped out" and "nice win on the eval" tell
 * one; "felt tired today", "watching for the sweep", "nice fvg on the 1m" and "silver bullet
 * window opens at 10" tell none: a market, a setup or a confluence alone is what he saw.
 */
export function tellsATrade(data: EntryData): boolean {
  if (data.kind === 'run') return true
  if (TRADE_VALUES.some(([field, has]) => has(data) && data.origins[field]?.from !== 'default')) return true
  if (data.legs.some((leg) => leg.origin?.from !== 'default' || leg.status !== 'taken' || leg.netCents !== null)) return true
  return data.reader.dismissed.includes(TOOK_IT_KEY) || data.reader.dismissed.includes(ONE_TRADE_KEY) || data.noteIds.length > 0
}

/**
 * Said only: a trade from his words alone, that no platform's file has confirmed. Only a broker or
 * copier import makes a trade, so his words are not a fill, whether he told Q ("Log a trade. Long
 * MES after the London sweep", types.ts `SaidMark`) or typed it in the journal himself: in the
 * quick box or the day's box ("long MES 6915, out at 6920", "took 4-5 trades in the hour"), from a
 * note ("Log as a trade"), with "I took it", or by hand on the trade page. That is an entry whose
 * words or hand tell a trade he took (`tellsATrade`), or one Q kept as a trade. It stays in the
 * lists with its words, pictures and tags, and is in no count, money, win-rate or R figure until
 * an import brings its numbers (`imported`): from then on it is one trade like any other, counted
 * once. Not one: a setup he did not take (a missed setup), and words with no trade of his in them
 * ("felt tired today", "nice fvg on the 1m"), which stay what they are: notes. The said mark is
 * the record of how he told Q, not the rule: the rule is worked out every time from what the entry
 * holds, and nothing is stored for it, so a journal opened by 0.8.1 reads as it always did.
 */
export function isSaidOnly(data: EntryData): boolean {
  if (data.imported || data.missed || !isTradeLike(data)) return false
  return !!data.said || tellsATrade(data)
}

/** He said of an account that it did not take the trade ("copier didnt fire on the PA"): a status read onto last time's accounts. */
const SAID_OF_AN_ACCOUNT = /^leg:(skipped|copier-missed):/

/**
 * A trade only said, with only what he said, for showing it. The size, the market and the accounts
 * of his last trade are kept on it for the file to check (reader/apply.ts `newEntryData`), and he
 * never typed them: the size and the market are left out, and the accounts unless he named one.
 * Any other trade comes back as it is.
 */
export function asSaid(data: EntryData): EntryData {
  if (!isSaidOnly(data)) return data
  const carried = (field: 'contracts' | 'instrument'): boolean => data.origins[field]?.from === 'default'
  const named = data.legs.some((leg) => leg.origin?.from !== 'default') || data.reader.applied.some((key) => SAID_OF_AN_ACCOUNT.test(key))
  const legs = !named ? [] : carried('contracts') ? data.legs.map((leg) => (leg.origin?.from === 'default' ? { ...leg, contracts: null } : leg)) : data.legs
  return { ...data, contracts: carried('contracts') ? null : data.contracts, instrument: carried('instrument') ? null : data.instrument, legs }
}

/** Said only, and typed by him in the journal rather than told to Q (no said mark): "long MES 6915, out at 6920" in the quick box. */
export function isTypedSaidOnly(data: EntryData): boolean {
  return !data.said && isSaidOnly(data)
}

/**
 * In no money, win-rate or R figure, and in no count of trades: anything no platform's file
 * brought (a trade he only typed or told Q, and words with no trade in them), and a setup he did
 * not take. Only an import makes a trade.
 */
export function inNoFigure(data: Pick<EntryData, 'imported' | 'missed'>): boolean {
  return data.missed || !data.imported
}

/** |R| at or under this is breakeven when the profile says nothing else (0.10R). */
export const DEFAULT_BREAKEVEN_BAND_R100 = 10

const sideOf = (data: Pick<EntryData, 'direction'>): 1 | -1 | null => (data.direction === 'long' ? 1 : data.direction === 'short' ? -1 : null)

/** Points made or lost, signed: (Out − In) on the trade's side; otherwise the points said in words. */
export function pointsOf(data: Pick<EntryData, 'direction' | 'entryPrice' | 'exitPrice' | 'resultPoints'>): Hundredths | null {
  const side = sideOf(data)
  if (side === null || data.entryPrice === null || data.exitPrice === null) return data.resultPoints
  const points = (data.exitPrice - data.entryPrice) * side
  // Out at the In price on a short is 0, not -0.
  return points === 0 ? 0 : points
}

/** How far the stop is from the In price; otherwise the distance said in words. Null without a stop, and for a stop at the In price. */
export function stopDistanceOf(data: Pick<EntryData, 'entryPrice' | 'stopPrice' | 'stopDistance'>): Hundredths | null {
  const distance = data.entryPrice !== null && data.stopPrice !== null ? Math.abs(data.entryPrice - data.stopPrice) : data.stopDistance
  return distance !== null && distance > 0 ? distance : null
}

/** The plan's reward for one unit of risk, in hundredths (1:3 is 300). Needs In, Target and a stop. */
export function plannedRR(data: Pick<EntryData, 'entryPrice' | 'stopPrice' | 'stopDistance' | 'targetPrice'>): R100 | null {
  const stop = stopDistanceOf(data)
  if (stop === null || data.entryPrice === null || data.targetPrice === null) return null
  return Math.round((Math.abs(data.targetPrice - data.entryPrice) * 100) / stop)
}

/** "My usual stop" for the entry's market, in hundredths of a point; null when none is set. */
export function usualStopOf(data: Pick<EntryData, 'instrument'>, profile: Pick<Profile, 'usualStop'> | undefined): Hundredths | null {
  const usual = data.instrument === 'ES' || data.instrument === 'MES' ? profile?.usualStop?.sp : data.instrument === 'NQ' || data.instrument === 'MNQ' ? profile?.usualStop?.nq : null
  return usual != null && usual > 0 ? usual : null
}

/** What the reader's record keeps when he empties the usual stop of one trade by hand: it is not filled in again there. */
export const NO_USUAL_STOP_KEY = 'default:stopDistance'

/**
 * The stop R is worked out from: the trade's own (the one he said or typed, else the one the file
 * shows he took the trade with); for a trade from a file with none, "my usual stop" of its market
 * (`usual`: shown dim, and left out where he emptied it by hand). Null: no R can be worked out.
 */
export function riskStopOf(data: EntryData, profile: Pick<Profile, 'usualStop'>): { distance: Hundredths; usual: boolean } | null {
  const own = stopDistanceOf(data)
  if (own !== null) return { distance: own, usual: data.origins.stopDistance?.from === 'default' && data.stopPrice === null }
  if (data.kind !== 'trade' || inNoFigure(data) || data.reader.dismissed.includes(NO_USUAL_STOP_KEY)) return null
  const usual = usualStopOf(data, profile)
  return usual === null ? null : { distance: usual, usual: true }
}

/** The money typed or read onto the legs that were taken, added up; null when no leg has any. */
function typedMoney(data: Pick<EntryData, 'legs'>): Cents | null {
  let sum: Cents | null = null
  for (const leg of data.legs) if (leg.status === 'taken' && leg.netCents !== null) sum = (sum ?? 0) + leg.netCents
  return sum
}

/** A result one way, and the trade's own numbers the other: "+2r" on a trade 5.5 points down. */
const against = (value: number, numbers: number | null): boolean => numbers !== null && ((value > 0 && numbers < 0) || (value < 0 && numbers > 0))

/**
 * R as set by hand; for one trade, points over the stop distance (over an R only read from his
 * words); else an R read. Null without either. The stop is `riskStopOf`'s, so a stop he moved is
 * never the risk. An R only read from his words never stands against the trade's own numbers, its
 * points or else its money: "+2r" on a trade whose file says out 5.5 points under the In
 * (−$27.50) is no R of it. A word cannot make a losing trade a winning one, and on a trade from a
 * file nothing makes its R say the other thing than its money: a copy that lost what the leader
 * made is worked out from the money of the accounts in view.
 */
export function realizedR(data: EntryData, view: View): R100 | null {
  const r = ownR(data, view)
  if (r === null || r === 0 || data.kind === 'run') return r
  const money = weigh(data, view)
  if (money === null || (r > 0 ? money.cents >= 0 : money.cents <= 0)) return r
  // The money went the other way: flat money denies nothing, a win or a loss does.
  if (resultOf(money, view.config.profile) === 'breakeven') return r
  return money.risked === null ? null : Math.round((money.cents * 100) / money.risked)
}

/** `realizedR` before it is held against the money of a file's trade. */
function ownR(data: EntryData, view: View): R100 | null {
  // An R he set by hand stands. One only read from his words ("+2r") yields to the R his In, Out
  // and stop work out (as an outcome read from words does in outcomeOf), and tells it otherwise.
  const read = data.r !== null && data.origins.r?.from === 'words'
  if (data.r !== null && !read) return data.r
  if (data.kind !== 'trade') return data.r
  const points = pointsOf(data)
  const said = read && !against(data.r!, points ?? typedMoney(data)) ? data.r : null
  if (read && (data.direction === null || data.entryPrice === null || data.exitPrice === null)) return said
  const stop = riskStopOf(data, view.config.profile)
  // His own word for it beats a stand-in: "+2r" on a trade with no stop is 2R, whatever his usual stop is.
  if (points === null || stop === null || (stop.usual && said !== null)) return said
  const r = Math.round((points * 100) / stop.distance)
  return r === 0 ? 0 : r
}

const signOutcome = (value: number): Outcome => (value > 0 ? 'win' : value < 0 ? 'loss' : 'breakeven')

/** What a trade from a file made on the accounts in view, what they had at risk (null when the stop or a size is not known), and what the trade cost them. */
interface Weighed {
  cents: Cents
  risked: Cents | null
  /** The fees where they are known, else a tick on each contract. */
  cost: Cents
}

/** The three figures a trade's result is told by, over the legs in view that have money; null when none has. */
function weigh(data: EntryData, view: View): Weighed | null {
  if (inNoFigure(data)) return null
  const stop = riskStopOf(data, view.config.profile)
  let known = false
  let cents = 0
  let cost = 0
  let risked: Cents | null = stop === null ? null : 0
  for (const leg of data.legs) {
    const net = inView(leg, view) ? legNet(leg, data, view.config.profile) : null
    if (net === null) continue
    known = true
    cents += net.cents
    const instrument = leg.instrument ?? data.instrument
    const contracts = legContracts(leg, data)
    const accounts = legAccounts(leg)
    if (net.fees !== null) cost += net.fees
    else if (instrument !== null) cost += tickValueCents(instrument) * (contracts ?? 0) * accounts
    if (stop === null || risked === null) continue
    risked = instrument === null || contracts === null ? null : risked + (stop.distance * INSTRUMENTS[instrument].pointValueCents * contracts * accounts) / 100
  }
  return known ? { cents, risked: risked === 0 ? null : risked, cost } : null
}

/**
 * How a trade from a file went, by its money: the money shown, over the accounts in view, after
 * the fees when they are known. Up is a win and down a loss, but inside a small band it is flat:
 * his breakeven band when the money at risk is known, and never less than what the trade cost him
 * (its fees, else about a tick on each contract): a tick made that the fees took back is nobody's
 * win. Null when no money of it is known.
 */
function resultOf(money: Weighed | null, profile: Pick<Profile, 'breakevenBandR100'>): Outcome | null {
  if (money === null) return null
  const band = Math.max(money.cost, money.risked === null ? 0 : (Math.max(0, profile.breakevenBandR100) * money.risked) / 100)
  return Math.abs(money.cents) <= band ? 'breakeven' : signOutcome(money.cents)
}

/**
 * How one trade went. A trade from a file goes by its money (`resultOf`), the same money that
 * is shown beside it, so the sheet, the day, the list, the calendar and Stats count the same wins;
 * what he set by hand stands unless the money says the opposite, and words never decide it. With
 * no money known, and for a trade no file brought, the older rule: an outcome he set by hand
 * stands; else the trade's own numbers tell it: R, where anything inside the breakeven band (its
 * edge included) is breakeven; else the sign of its points; else of its money. An outcome only
 * READ from his words ("the short worked", "got stopped out") is used there when the numbers say
 * nothing, and never against them. "Breakeven" said stays unless R is known and outside the band
 * (a scratch of a tick or two is breakeven to him, whatever its sign). A run has no single outcome
 * (its winners and losers are counted), so it gives null.
 */
export function outcomeOf(data: EntryData, view: View): Outcome | null {
  if (data.kind === 'run') return null
  const read = data.outcome !== null && data.origins.outcome?.from === 'words'
  const money = weigh(data, view)
  const byMoney = resultOf(money, view.config.profile)
  if (data.outcome !== null && !read) {
    if (money === null || byMoney === null || data.outcome === 'breakeven') return data.outcome
    return (data.outcome === 'win' ? money.cents > 0 : money.cents < 0) ? data.outcome : byMoney
  }
  if (byMoney !== null) return byMoney
  const r = realizedR(data, view)
  const fromR = r === null ? null : Math.abs(r) <= Math.max(0, view.config.profile.breakevenBandR100) ? 'breakeven' : signOutcome(r)
  if (read && data.outcome === 'breakeven') return fromR ?? 'breakeven'
  if (fromR !== null) return fromR
  const points = pointsOf(data)
  if (points !== null) return signOutcome(points)
  const typed = typedMoney(data)
  if (typed !== null) return signOutcome(typed)
  return data.outcome
}

export type Mark = 'up' | 'down' | 'flat' | 'none'

/**
 * The candle drawn for an entry: up, down, a dash, or an outline when it has no result. One trade
 * follows its outcome; a run follows the sign of its money, else of its typed R. Something he
 * watched and did not take has no result of his own, and neither has anything no file brought (a
 * trade he only typed or told Q, and words with no trade in them).
 */
export function markOf(entry: Entry | EntryData, view: View): Mark {
  const data = 'data' in entry ? entry.data : entry
  return inNoFigure(data) ? 'none' : toldMark(data, view)
}

/**
 * How the entry itself tells it ended, counted or not: `markOf` before it asks whether a file
 * brought it. A trade only said has its result in his words all the same ("long mes off the asia
 * low, hit my target" is up), which is what a picture that comes after it shows (actions.ts
 * `roleOnArrival`); it is in no figure, so no candle is drawn for it.
 */
export function toldMark(data: EntryData, view: View): Mark {
  if (!isTradeLike(data)) return 'none'
  if (data.kind === 'run') {
    const net = entryNet(data, view)
    const value = net.known ? net.cents : typedMoney(data) ?? data.r
    return value === null ? 'none' : value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  }
  const outcome = outcomeOf(data, view)
  return outcome === 'win' ? 'up' : outcome === 'loss' ? 'down' : outcome === 'breakeven' ? 'flat' : 'none'
}

// ---------------------------------------------------------------- legs and money

/** How many accounts a leg stands for: one when named, its count when not named yet. */
export function legAccounts(leg: Pick<Leg, 'accountId' | 'unnamed'>): number {
  return leg.accountId !== null ? 1 : Math.max(0, leg.unnamed?.count ?? 0)
}

/** Contracts on each account of a leg: its own, else the entry's; null when neither is known. */
export function legContracts(leg: Pick<Leg, 'contracts'>, data: Pick<EntryData, 'contracts'>): number | null {
  return leg.contracts ?? data.contracts
}

/** A leg's weight when a total is shared out: contracts × accounts (the accounts alone when no size is known). */
export function legSize(leg: Leg, data: Pick<EntryData, 'contracts'>): number {
  return (legContracts(leg, data) ?? 1) * legAccounts(leg)
}

/**
 * What a leg costs by his fee for one contract, one side (Profile.feePerSide): that fee times
 * every contract bought and every contract sold, on each of its accounts. The file's own count of
 * them (`Leg.sides`) when he added to the trade on the way, else twice its size. Null: no fee is
 * set for the market, or the size is not known.
 */
export function usualFee(leg: Leg, data: Pick<EntryData, 'contracts' | 'instrument'>, profile: Pick<Profile, 'feePerSide'>): Cents | null {
  const instrument = leg.instrument ?? data.instrument
  const contracts = legContracts(leg, data)
  const perSide = instrument === null ? undefined : profile.feePerSide?.[instrument]
  if (perSide === undefined || contracts === null) return null
  return perSide * (leg.sides ?? contracts * 2) * legAccounts(leg)
}

/**
 * Whether a leg's fees are known by themselves: the file's own, or typed by him. Otherwise his fee
 * setting tells them, read every time and never from what an import wrote down (`feesFrom`
 * 'setting'), so setting or changing the fee corrects every day at once.
 */
const ownFees = (leg: Pick<Leg, 'feesCents' | 'feesFrom'>): boolean => leg.feesCents !== null && leg.feesFrom !== 'setting'

/** What the fills of a file's leg add up to, before any fee; null for a leg whose money is not a file's. */
export function fileGross(leg: Pick<Leg, 'netCents' | 'netFrom' | 'feesCents'>): Cents | null {
  return leg.netCents === null || leg.netFrom !== 'file' ? null : leg.netCents + (leg.feesCents ?? 0)
}

export interface LegNet {
  cents: Cents
  /** The fees that are taken off in `cents`; null when they are not known, or already in a net he typed. */
  fees: Cents | null
  /**
   * The leg's fees are not in the figure and not known: the true net is a little lower. So for a
   * net worked out from the prices, and for one a platform's file supplied without fees, for as
   * long as he has not set his fee for the market.
   */
  beforeFees: boolean
  /** 'typed': on the leg (typed, read, or shared out of a total). 'worked-out': from points, size and the contract. */
  basis: 'typed' | 'worked-out'
}

/**
 * The net result of a whole leg (all its accounts together): what is on the leg when something
 * is (a net from a platform's file is what the fills add up to, less the file's fees, else less
 * his usual fee); otherwise, for one trade with known points, size and contract, points × point
 * value × contracts × accounts, less the same. Null: unknown, or the leg was not taken (skipped,
 * or the copier missed it) and so has no result at all.
 */
export function legNet(leg: Leg, data: EntryData, profile: Pick<Profile, 'feePerSide'>): LegNet | null {
  if (leg.status !== 'taken') return null
  const less = (gross: Cents, basis: LegNet['basis']): LegNet => {
    const fees = ownFees(leg) ? leg.feesCents : usualFee(leg, data, profile)
    return { cents: gross - (fees ?? 0), fees, beforeFees: fees === null, basis }
  }
  const gross = fileGross(leg)
  if (gross !== null) return less(gross, 'typed')
  if (leg.netCents !== null) return { cents: leg.netCents, fees: leg.feesCents, beforeFees: false, basis: 'typed' }
  if (data.kind !== 'trade') return null
  const points = pointsOf(data)
  const contracts = legContracts(leg, data)
  const instrument = leg.instrument ?? data.instrument
  const accounts = legAccounts(leg)
  if (points === null || contracts === null || instrument === null || accounts === 0) return null
  // Point values are whole dollars, so hundredths of a point times cents per point always divides by 100.
  return less(Math.round((points * INSTRUMENTS[instrument].pointValueCents * contracts * accounts) / 100), 'worked-out')
}

const sameFirm = (a: string | null, b: string): boolean => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase() && b.trim() !== ''

/**
 * Whether a leg belongs to a scope. A named leg follows its account. Accounts that are only
 * counted cannot be in a group or a chosen list: they are in scope for everything, or for a kind
 * or a firm they were said to be.
 */
export function inScope(leg: Pick<Leg, 'accountId' | 'unnamed'>, scope: Scope, config: Pick<JournalConfig, 'accounts' | 'groups'>): boolean {
  if (scope.type === 'all') return true
  if (leg.accountId === null) {
    if (!leg.unnamed) return false
    if (scope.type === 'kind') return leg.unnamed.kind === scope.kind
    if (scope.type === 'firm') return sameFirm(leg.unnamed.firm, scope.firm)
    return false
  }
  const account = config.accounts.find((item) => item.id === leg.accountId)
  switch (scope.type) {
    case 'kind':
      return account?.kind === scope.kind
    case 'firm':
      return !!account && sameFirm(account.firm, scope.firm)
    case 'group':
      return !!config.groups.find((group) => group.id === scope.groupId)?.members.some((member) => member.accountId === leg.accountId)
    case 'accounts':
      return scope.accountIds.includes(leg.accountId)
  }
}

/** The key a leg is grouped under: its account, or 'unnamed' for accounts that are only counted. */
export const accountKey = (leg: Pick<Leg, 'accountId'>): string => leg.accountId ?? 'unnamed'

/** Whether a leg's money is in the view: taken, on an account of the scope, and in one account's group only that account's. */
function inView(leg: Leg, view: View): boolean {
  if (leg.status !== 'taken' || (view.account != null && accountKey(leg) !== view.account)) return false
  return view.scope === undefined || inScope(leg, view.scope, view.config)
}

/**
 * Whether an entry counts at all for a scope: it needs a taken leg in it. With every account in
 * scope, an entry without legs still counts for the figures about the idea (win rate, R).
 */
export function entryInScope(data: Pick<EntryData, 'legs'>, scope: Scope, config: Pick<JournalConfig, 'accounts' | 'groups'>): boolean {
  if (scope.type === 'all') return true
  return data.legs.some((leg) => leg.status === 'taken' && inScope(leg, scope, config))
}

export interface EntryNet {
  /** The sum of what is known; 0 when nothing is. */
  cents: Cents
  /** At least one leg in scope has a result. */
  known: boolean
  /** Some taken leg in scope has no result, so `cents` is not the whole story. */
  partial: boolean
  /** Some part has no fees taken off, and they are not known. */
  beforeFees: boolean
  /** Some part is after its fees (with `beforeFees`: only some of the money is before fees). */
  afterFees: boolean
  /** How many accounts the sum covers. */
  accountResults: number
}

/** An entry's money over the accounts in view. Something he did not take has none, and a trade no file brought (one he only typed or told Q) has none yet. */
export function entryNet(data: EntryData, view: View): EntryNet {
  const net: EntryNet = { cents: 0, known: false, partial: false, beforeFees: false, afterFees: false, accountResults: 0 }
  if (inNoFigure(data)) return net
  let unknown = false
  for (const leg of data.legs) {
    if (!inView(leg, view)) continue
    const result = legNet(leg, data, view.config.profile)
    if (!result) {
      unknown = true
      continue
    }
    net.cents += result.cents
    net.known = true
    if (result.beforeFees) net.beforeFees = true
    else net.afterFees = true
    net.accountResults += legAccounts(leg)
  }
  net.partial = net.known && unknown
  return net
}

/**
 * Share a total out by weight so the parts add up to it exactly: each part gets its whole cents,
 * and the cents left over go one each to the largest remainders (the earlier part on a tie).
 * With no weight anywhere the parts are equal.
 */
export function splitTotal(totalCents: Cents, weights: readonly number[]): Cents[] {
  if (weights.length === 0) return []
  const clean = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0))
  const sum = clean.reduce((a, b) => a + b, 0)
  const shares = sum > 0 ? clean : clean.map(() => 1)
  const whole = sum > 0 ? sum : shares.length
  const sign = totalCents < 0 ? -1 : 1
  const total = Math.abs(Math.trunc(totalCents))
  const parts = shares.map((share) => Math.floor((total * share) / whole))
  const remainders = shares.map((share, index) => ({ index, left: (total * share) % whole }))
  let left = total - parts.reduce((a, b) => a + b, 0)
  for (const { index } of remainders.sort((a, b) => b.left - a.left || a.index - b.index)) {
    if (left <= 0) break
    parts[index]! += 1
    left -= 1
  }
  return parts.map((part) => (part === 0 ? 0 : part * sign))
}

// ---------------------------------------------------------------- the plan

export interface Plan {
  /** Rules answered "followed". */
  followed: number
  /** Rules answered followed or not this time. "Did not apply" and unanswered rules are left out. */
  answered: number
  /** none: nothing answered. followed: every answered rule followed. broke: at least one was not. */
  status: 'none' | 'followed' | 'broke'
}

export function planOf(data: Pick<EntryData, 'rules'>): Plan {
  let followed = 0
  let answered = 0
  for (const rule of data.rules) {
    if (rule.answer === 'followed') followed++
    if (rule.answer === 'followed' || rule.answer === 'broken') answered++
  }
  return { followed, answered, status: answered === 0 ? 'none' : followed === answered ? 'followed' : 'broke' }
}

/**
 * What the app can answer by itself for the rules on an entry, by rule id:
 *   time-window   from the In time (a run: the start of its window) and "my time window";
 *   with-bias     from the bias and the direction (a neutral bias answers nothing).
 * A rule it cannot work out is simply not in the result.
 */
export function autoAnswers(data: Pick<EntryData, 'rules' | 'kind' | 'entryMin' | 'windowStartMin' | 'bias' | 'direction'>, config: Pick<JournalConfig, 'rules' | 'profile'>): Record<string, RuleAnswer> {
  const answers: Record<string, RuleAnswer> = {}
  for (const rule of data.rules) {
    const auto = config.rules.find((item) => item.id === rule.ruleId)?.auto ?? null
    if (auto === 'time-window') {
      const window = config.profile.tradingWindow
      const min = data.kind === 'run' ? data.windowStartMin ?? data.entryMin : data.entryMin
      if (window && min !== null) answers[rule.ruleId] = inWindow(min, window) ? 'followed' : 'broken'
    } else if (auto === 'with-bias') {
      if (data.direction !== null && (data.bias === 'bullish' || data.bias === 'bearish')) answers[rule.ruleId] = (data.bias === 'bullish') === (data.direction === 'long') ? 'followed' : 'broken'
    }
  }
  return answers
}
