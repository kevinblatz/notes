/**
 * The journal's arithmetic: points, R, outcome, money on legs, scope and the plan. Everything is
 * worked in whole hundredths and whole cents. Nothing here guesses: a figure whose parts are not
 * known comes back as null (or `known: false`), never as zero.
 */
import { INSTRUMENTS } from '../risk'
import { inWindow } from './time'
import type { Cents, Entry, EntryData, Hundredths, JournalConfig, Leg, Outcome, R100, RuleAnswer, ScalarField, Scope } from './types'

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
 * words); else an R read. Null without either. An R only read from his words never stands against
 * the trade's own numbers, its points or else its money: "+2r" on a trade whose file says out 5.5
 * points under the In (−$27.50) is no R of it, so it is no win either (`outcomeOf`). A word cannot
 * make a losing trade a winning one.
 */
export function realizedR(data: Pick<EntryData, 'kind' | 'r' | 'direction' | 'entryPrice' | 'exitPrice' | 'resultPoints' | 'stopPrice' | 'stopDistance' | 'legs'> & { origins?: EntryData['origins'] }): R100 | null {
  // An R he set by hand stands. One only read from his words ("+2r") yields to the R his In, Out
  // and stop work out (as an outcome read from words does in outcomeOf), and tells it otherwise.
  const read = data.r !== null && data.origins?.r?.from === 'words'
  if (data.r !== null && !read) return data.r
  if (data.kind !== 'trade') return data.r
  const points = pointsOf(data)
  const said = read && !against(data.r!, points ?? typedMoney(data)) ? data.r : null
  if (read && (data.direction === null || data.entryPrice === null || data.exitPrice === null)) return said
  const stop = stopDistanceOf(data)
  if (points === null || stop === null) return said
  const r = Math.round((points * 100) / stop)
  return r === 0 ? 0 : r
}

const signOutcome = (value: number): Outcome => (value > 0 ? 'win' : value < 0 ? 'loss' : 'breakeven')

/**
 * How one trade went. An outcome he set by hand stands. Otherwise the trade's own numbers tell it:
 * R, where anything inside the breakeven band (its edge included) is breakeven; else the sign of
 * its points; else the sign of its money. An outcome only READ from his words ("the short
 * worked", "got stopped out") is used when the numbers say nothing, and never against them: a
 * word cannot make a losing trade a win. "Breakeven" said stays unless R is known and outside the
 * band (a scratch of a tick or two is breakeven to him, whatever its sign). A run has no single
 * outcome (its winners and losers are counted), so it gives null.
 */
export function outcomeOf(data: EntryData, band: R100 = DEFAULT_BREAKEVEN_BAND_R100): Outcome | null {
  if (data.kind === 'run') return null
  const read = data.outcome !== null && data.origins.outcome?.from === 'words'
  if (data.outcome !== null && !read) return data.outcome
  const r = realizedR(data)
  const fromR = r === null ? null : Math.abs(r) <= Math.max(0, band) ? 'breakeven' : signOutcome(r)
  if (read && data.outcome === 'breakeven') return fromR ?? 'breakeven'
  if (fromR !== null) return fromR
  const points = pointsOf(data)
  if (points !== null) return signOutcome(points)
  const money = typedMoney(data)
  if (money !== null) return signOutcome(money)
  return data.outcome
}

export type Mark = 'up' | 'down' | 'flat' | 'none'

/**
 * The candle drawn for an entry: up, down, a dash, or an outline when it has no result. One trade
 * follows its outcome; a run follows the sign of its money, else of its typed R. Something he
 * watched and did not take has no result of his own, and neither has anything no file brought (a
 * trade he only typed or told Q, and words with no trade in them).
 */
export function markOf(entry: Entry | EntryData, band: R100 = DEFAULT_BREAKEVEN_BAND_R100): Mark {
  const data = 'data' in entry ? entry.data : entry
  return inNoFigure(data) ? 'none' : toldMark(data, band)
}

/**
 * How the entry itself tells it ended, counted or not: `markOf` before it asks whether a file
 * brought it. A trade only said has its result in his words all the same ("long mes off the asia
 * low, hit my target" is up), which is what a picture that comes after it shows (actions.ts
 * `roleOnArrival`); it is in no figure, so no candle is drawn for it.
 */
export function toldMark(data: EntryData, band: R100 = DEFAULT_BREAKEVEN_BAND_R100): Mark {
  if (!isTradeLike(data)) return 'none'
  if (data.kind === 'run') {
    const value = typedMoney(data) ?? data.r
    return value === null ? 'none' : value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  }
  const outcome = outcomeOf(data, band)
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

export interface LegNet {
  cents: Cents
  /**
   * The leg's fees are not in the figure and not known: the true net is a little lower. So for a
   * net worked out from the prices, and for one a platform's file supplied without fees.
   */
  beforeFees: boolean
  /** 'typed': on the leg (typed, read, or shared out of a total). 'worked-out': from points, size and the contract. */
  basis: 'typed' | 'worked-out'
}

/**
 * The net result of a whole leg (all its accounts together): what is on the leg when something
 * is (a net from a platform's file is what the fills add up to: before fees when the file gave
 * none); otherwise, for one trade with known points, size and contract, points × point value ×
 * contracts × accounts, less the leg's fees when they are known. Null: unknown, or the leg was
 * not taken (skipped, or the copier missed it) and so has no result at all.
 */
export function legNet(leg: Leg, data: EntryData): LegNet | null {
  if (leg.status !== 'taken') return null
  if (leg.netCents !== null) return { cents: leg.netCents, beforeFees: leg.netFrom === 'file' && leg.feesCents === null, basis: 'typed' }
  if (data.kind !== 'trade') return null
  const points = pointsOf(data)
  const contracts = legContracts(leg, data)
  const instrument = leg.instrument ?? data.instrument
  const accounts = legAccounts(leg)
  if (points === null || contracts === null || instrument === null || accounts === 0) return null
  // Point values are whole dollars, so hundredths of a point times cents per point always divides by 100.
  const gross = Math.round((points * INSTRUMENTS[instrument].pointValueCents * contracts * accounts) / 100)
  return leg.feesCents === null ? { cents: gross, beforeFees: true, basis: 'worked-out' } : { cents: gross - leg.feesCents, beforeFees: false, basis: 'worked-out' }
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
  /** Some part was worked out from the prices without fees. */
  beforeFees: boolean
  /** How many accounts the sum covers. */
  accountResults: number
}

/** An entry's money over the legs in scope. Something he did not take has none, and a trade no file brought (one he only typed or told Q) has none yet. */
export function entryNet(data: EntryData, scope: Scope, config: Pick<JournalConfig, 'accounts' | 'groups'>): EntryNet {
  const net: EntryNet = { cents: 0, known: false, partial: false, beforeFees: false, accountResults: 0 }
  if (inNoFigure(data)) return net
  let unknown = false
  for (const leg of data.legs) {
    if (leg.status !== 'taken' || !inScope(leg, scope, config)) continue
    const result = legNet(leg, data)
    if (!result) {
      unknown = true
      continue
    }
    net.cents += result.cents
    net.known = true
    net.beforeFees ||= result.beforeFees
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
