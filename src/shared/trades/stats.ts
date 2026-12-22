/**
 * The journal's statistics (spec 4.1). The input is always the lens result, and every number is
 * worked out from his own entries on the spot: nothing is stored, nothing is pre-filled.
 *
 * Honest numbers, in three ways:
 *   - every figure says how many it counted (`n`) and what it left out, with the reason;
 *   - a figure from under 10 is not a figure yet (`few`), from 10 to 29 it is `early`, and from
 *     30 on it is shown with its range; totals and counts are facts and always show;
 *   - a rate (a share, like the win rate) has no early tier: under the app's one minimum of 30
 *     (shared/sampleSize.ts, the same as q's) only its counts show, from 30 the rate and its range;
 *   - something he watched and did not take, a draft and a trashed entry are in none of them.
 *
 * Units: money in cents, R in hundredths, rates as a fraction from 0 to 1, the profit factor in
 * hundredths (1.85 is 185). Averages are rounded to the whole cent and the whole hundredth.
 */
import { inNoFigure, isSaidOnly, legAccounts, legNet, inScope, markOf, planOf } from './math'
import { TELLS, compareWhen, groupContext, groupEntries, groupKeysOf, isCounted, isLive, labelOf, netOf, tallyOf, togetherIds, togetherKeysOf, togetherLabel, tradeR, tradesIn, type QueryContext, type Tell } from './query'
import type { AccountKind, Cents, DayKey, Dimension, Entry, Filter, R100 } from './types'
import { MIN_SAMPLE } from '../sampleSize'

// ---------------------------------------------------------------- tiers and ranges

export type Tier = 'few' | 'early' | 'ok'

/** Under 10: counts only, "too few trades to say". 10 to 29: early. 30 or more: the value with its range. */
export function tierOf(n: number): Tier {
  return n < 10 ? 'few' : n < 30 ? 'early' : 'ok'
}

/** A rate's tier: counts only under the one minimum (shared/sampleSize.ts), the rate with its range from it. */
export function rateTierOf(n: number): Tier {
  return n < MIN_SAMPLE ? 'few' : 'ok'
}

export type LeftOutReason =
  | 'no-money' // entries with no money result
  | 'no-outcome' // trades with no outcome
  | 'run-without-counts' // runs whose winners and losers were not stated
  | 'no-r' // trades with no stop to measure R against
  | 'run' // runs: many trades, no single R
  | 'no-losing-entries' // nothing to divide by yet
  | 'unanswered' // entries with no rule answered
  | 'breakeven' // neither won nor lost
  | 'no-result' // nothing to tell won from lost

export interface LeftOut {
  reason: LeftOutReason
  count: number
}

export interface Figure {
  /** null: nothing to work it out from. */
  value: number | null
  /** How many it counted. */
  n: number
  tier: Tier
  /** The 95 % range, when the figure has one. */
  low: number | null
  high: number | null
  leftOut: LeftOut[]
  /** A total or a count: a fact, shown whatever `n` is. */
  fact: boolean
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** What a tile says about the entries a figure could not use. Plain and calm: it is a count, not a fault. */
export function leftOutText(item: LeftOut): string {
  switch (item.reason) {
    case 'no-money':
      return `${plural(item.count, 'entry', 'entries')} with no money result`
    case 'no-outcome':
      return `${plural(item.count, 'trade', 'trades')} with no outcome`
    case 'run-without-counts':
      return `${plural(item.count, 'run', 'runs')} without winners and losers`
    case 'no-r':
      return `${plural(item.count, 'trade', 'trades')} without a stop`
    case 'run':
      return plural(item.count, 'run', 'runs')
    case 'no-losing-entries':
      return 'no losing entries yet'
    case 'unanswered':
      return `${plural(item.count, 'entry', 'entries')} with no rule answered`
    case 'breakeven':
      return plural(item.count, 'breakeven', 'breakevens')
    case 'no-result':
      return `${plural(item.count, 'entry', 'entries')} with no result`
  }
}

/** Only the reasons that left something out (a reason with nothing behind it is not said). */
function reasons(...items: Array<[LeftOutReason, number]>): LeftOut[] {
  return items.filter(([, count]) => count > 0).map(([reason, count]) => ({ reason, count }))
}

/** The 97.5th percentile of the normal distribution: two-sided 95 %. */
const Z95 = 1.959964

/**
 * The 95 % Wilson range of a rate of k out of n, as fractions. Unlike the textbook range it
 * never leaves 0 to 1 and stays honest for small n and for rates of 0 and 1. Null with nothing counted.
 */
export function wilson(k: number, n: number): { low: number; high: number } | null {
  if (n <= 0) return null
  const p = k / n
  const z2 = Z95 * Z95
  const centre = p + z2 / (2 * n)
  const half = Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))
  const denom = 1 + z2 / n
  // At the ends the formula gives 0 and 1 exactly; say so rather than 0.9999999.
  return { low: k === 0 ? 0 : Math.max(0, (centre - half) / denom), high: k === n ? 1 : Math.min(1, (centre + half) / denom) }
}

/** Two-sided 95 % values of Student's t: exact to three places for 1 to 30 degrees of freedom, then 40, 60 and 120. */
const T95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056,
  2.052, 2.048, 2.045, 2.042
] as const
const T95_BEYOND: ReadonlyArray<readonly [number, number]> = [[30, 2.042], [40, 2.021], [60, 2.0], [120, 1.98], [Infinity, 1.96]]

/**
 * The two-sided 95 % t value for a number of degrees of freedom. Between the table's rows past 30
 * it is read off a straight line in 1/df, which is how the printed tables are meant to be used.
 */
export function tValue95(df: number): number {
  if (!(df >= 1)) return NaN
  if (df <= 30) return T95[Math.floor(df) - 1]!
  for (let index = 1; index < T95_BEYOND.length; index++) {
    const [lowDf, lowT] = T95_BEYOND[index - 1]!
    const [highDf, highT] = T95_BEYOND[index]!
    if (df <= highDf) return lowT + ((1 / lowDf - 1 / df) / (1 / lowDf - 1 / highDf)) * (highT - lowT)
  }
  return 1.96
}

export interface MeanInterval {
  mean: number
  /** mean ± t × s ÷ √n; null for a single value, which has no spread to measure. */
  low: number | null
  high: number | null
  n: number
}

/** The mean of some values with its 95 % range (Student's t on n − 1). Null with no values. */
export function meanInterval(values: readonly number[]): MeanInterval | null {
  const n = values.length
  if (n === 0) return null
  const mean = values.reduce((a, b) => a + b, 0) / n
  if (n === 1) return { mean, low: null, high: null, n }
  const spread = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1))
  const half = (tValue95(n - 1) * spread) / Math.sqrt(n)
  return { mean, low: mean - half, high: mean + half, n }
}

const whole = (value: number): number => {
  const rounded = Math.round(value)
  return rounded === 0 ? 0 : rounded
}

/** An average (of R, or of money) as a figure, rounded to the whole unit. */
function meanFigure(values: readonly number[], leftOut: LeftOut[]): Figure {
  const interval = meanInterval(values)
  if (!interval) return { value: null, n: 0, tier: 'few', low: null, high: null, leftOut, fact: false }
  return { value: whole(interval.mean), n: interval.n, tier: tierOf(interval.n), low: interval.low === null ? null : whole(interval.low), high: interval.high === null ? null : whole(interval.high), leftOut, fact: false }
}

/** A rate of k out of n as a figure with its Wilson range; "7 of 12" stays counts (rateTierOf). */
function rateFigure(k: number, n: number, leftOut: LeftOut[]): Figure {
  const range = wilson(k, n)
  return { value: range ? k / n : null, n, tier: rateTierOf(n), low: range?.low ?? null, high: range?.high ?? null, leftOut, fact: false }
}

/** A total: a fact with no range. Null while nothing has been added to it. */
function totalFigure(value: number, n: number, leftOut: LeftOut[]): Figure {
  return { value: n === 0 ? null : value, n, tier: tierOf(n), low: null, high: null, leftOut, fact: true }
}

// ---------------------------------------------------------------- one pass over the entries

interface Gathered {
  counted: Entry[]
  /** The trades they are (query.ts `tradesIn`). */
  trades: number
  missed: number
  /** Only said (typed by him or told to Q), not confirmed by a file: in the lists, in none of the figures. */
  said: number
  /** Words with no trade in them, no file behind them: in the lists, in none of the figures. */
  wordsOnly: number
  /** Entries with a money result, with it, and how it counts when it is one trade that won or lost. */
  money: Array<{ entry: Entry; cents: Cents; went: 'win' | 'loss' | null }>
  noMoney: number
  accountResults: number
  partial: boolean
  beforeFees: boolean
  afterFees: boolean
  wins: number
  losses: number
  breakevens: number
  runsWithoutCounts: number
  noOutcome: number
  /** The R of every single trade that has one. */
  rs: Array<{ entry: Entry; r: R100 }>
  noR: number
  runs: number
  planFollowed: number
  planAnswered: number
  planUnanswered: number
}

function gather(entries: readonly Entry[], ctx: QueryContext): Gathered {
  const g: Gathered = {
    counted: [], trades: 0, missed: 0, said: 0, wordsOnly: 0, money: [], noMoney: 0, accountResults: 0, partial: false, beforeFees: false, afterFees: false, wins: 0, losses: 0, breakevens: 0,
    runsWithoutCounts: 0, noOutcome: 0, rs: [], noR: 0, runs: 0, planFollowed: 0, planAnswered: 0, planUnanswered: 0
  }
  for (const entry of entries) {
    if (!isLive(entry)) continue
    if (entry.data.missed) {
      g.missed++
      continue
    }
    if (isSaidOnly(entry.data)) {
      g.said++
      continue
    }
    // Only an import makes a trade: words with no trade in them are a note, counted nowhere.
    if (inNoFigure(entry.data)) {
      g.wordsOnly++
      continue
    }
    g.counted.push(entry)
    g.trades += tradesIn(entry)
    const tally = tallyOf(entry, ctx)
    const net = netOf(entry, ctx)
    if (net.known) {
      g.money.push({ entry, cents: net.cents, went: entry.data.kind === 'run' ? null : tally.wins > 0 ? 'win' : tally.losses > 0 ? 'loss' : null })
      g.accountResults += net.accountResults
      g.partial ||= net.partial
      g.beforeFees ||= net.beforeFees
      g.afterFees ||= net.afterFees
    } else g.noMoney++

    g.wins += tally.wins
    g.losses += tally.losses
    g.breakevens += tally.breakevens
    if (!tally.counted) {
      if (entry.data.kind === 'run') g.runsWithoutCounts++
      else g.noOutcome++
    }

    if (entry.data.kind === 'run') g.runs++
    else {
      const r = tradeR(entry, ctx)
      if (r === null) g.noR++
      else g.rs.push({ entry, r })
    }

    const plan = planOf(entry.data)
    if (plan.status === 'none') g.planUnanswered++
    else {
      g.planAnswered++
      if (plan.status === 'followed') g.planFollowed++
    }
  }
  return g
}

const netFigure = (g: Gathered): Figure => totalFigure(g.money.reduce((sum, item) => sum + item.cents, 0), g.money.length, reasons(['no-money', g.noMoney]))
const winRateFigure = (g: Gathered): Figure => rateFigure(g.wins, g.wins + g.losses, reasons(['run-without-counts', g.runsWithoutCounts], ['no-outcome', g.noOutcome]))
const averageRFigure = (g: Gathered): Figure => meanFigure(g.rs.map((item) => item.r), reasons(['no-r', g.noR], ['run', g.runs]))
/** What a trade made on average: the money over the trades it came from. Several logged as one count as the trades they were, each with its share. */
const averageMoneyFigure = (g: Gathered): Figure =>
  meanFigure(
    g.money.flatMap(({ entry, cents }) => {
      const all = tradesIn(entry)
      return Array.from({ length: all }, () => cents / all)
    }),
    reasons(['no-money', g.noMoney])
  )

// ---------------------------------------------------------------- overview

export interface Overview {
  /** Entries he took: what the figures are about. */
  entries: number
  /** The trades they are: several logged as one count as how many they were. */
  trades: number
  /** Seen and not taken: in the lists, in none of the figures. */
  missed: number
  /** Only said (typed by him or told to Q), no file has confirmed them yet: in the lists, in none of the figures. */
  said: number
  /** Words with no trade in them, no file behind them: in the lists, in none of the figures. */
  wordsOnly: number
  accountResults: number
  wins: number
  losses: number
  breakevens: number
  /** Some of the money is not the whole story (a taken leg without a result). */
  partial: boolean
  /** Some of the money is before fees; with `afterFees`, only some of it. */
  beforeFees: boolean
  afterFees: boolean
  /** The sum of the money in scope, in cents. n: entries with money. */
  net: Figure
  /** Wins ÷ (wins + losses), with its Wilson range. n: wins + losses (a run adds the ones he stated). */
  winRate: Figure
  /** The mean R of single trades, in hundredths, with its t range. n: trades with R. */
  averageR: Figure
  /** The mean money of a trade, the flat ones too: what one more trade like these is worth. n: the trades with money. */
  averageTrade: Figure
  /** Money made ÷ money lost, trade by trade, in hundredths: 180 is $1.80 made for each $1 lost. Null while no trade has lost. */
  profitFactor: Figure
  /** Mean money of the trades that won and of the ones that lost (the same wins and losses the counts have), each with its own n and tier. */
  averageWin: Figure
  averageLoss: Figure
  /** The deepest fall of the running net from its highest point, trade by trade as the equity line goes, in cents (0 or below). n: the trades in it. */
  drawdown: Figure & { from: DayKey | null; to: DayKey | null }
  /** Entries with every answered rule followed ÷ entries with an answered rule. */
  plan: Figure & { followed: number }
  /** How many of his last trades in a row went the same way; null when the last one did not win or lose. */
  streak: { outcome: 'win' | 'loss'; n: number } | null
}

export function computeOverview(entries: readonly Entry[], ctx: QueryContext): Overview {
  const g = gather(entries, ctx)
  const grossWin = g.money.reduce((sum, item) => sum + Math.max(0, item.cents), 0)
  const grossLoss = -g.money.reduce((sum, item) => sum + Math.min(0, item.cents), 0)
  // The trades the counts call won and lost: a scratch is neither, and several logged as one are not one win.
  const went = (way: 'win' | 'loss'): number[] => g.money.filter((item) => item.went === way).map((item) => item.cents)
  const noMoney = reasons(['no-money', g.noMoney])
  const profitFactor: Figure = {
    value: grossLoss > 0 ? Math.round((grossWin * 100) / grossLoss) : null,
    n: g.money.length,
    tier: tierOf(g.money.length),
    low: null,
    high: null,
    leftOut: grossLoss > 0 || g.money.length === 0 ? noMoney : [...noMoney, { reason: 'no-losing-entries', count: 0 }],
    fact: false
  }
  return {
    entries: g.counted.length,
    trades: g.trades,
    missed: g.missed,
    said: g.said,
    wordsOnly: g.wordsOnly,
    accountResults: g.accountResults,
    wins: g.wins,
    losses: g.losses,
    breakevens: g.breakevens,
    partial: g.partial,
    beforeFees: g.beforeFees,
    afterFees: g.afterFees,
    net: netFigure(g),
    winRate: winRateFigure(g),
    averageR: averageRFigure(g),
    averageTrade: averageMoneyFigure(g),
    profitFactor,
    averageWin: meanFigure(went('win'), []),
    averageLoss: meanFigure(went('loss'), []),
    drawdown: drawdownOf(equityOf(g, ctx, 'money').points),
    plan: { ...rateFigure(g.planFollowed, g.planAnswered, reasons(['unanswered', g.planUnanswered])), followed: g.planFollowed },
    streak: streakOf(g.counted, ctx)
  }
}

/** The run of wins or of losses he is in now, back from his last trade. A flat trade, or several logged as one, ends it. */
function streakOf(counted: readonly Entry[], ctx: QueryContext): Overview['streak'] {
  const zone = ctx.config.profile.timeZone
  const latest = [...counted].sort((a, b) => compareWhen(b, a, zone))
  const markAt = (index: number): string => (latest[index]?.data.kind === 'trade' ? markOf(latest[index], ctx) : 'none')
  const last = markAt(0)
  if (last !== 'up' && last !== 'down') return null
  let n = 1
  while (markAt(n) === last) n++
  return { outcome: last === 'up' ? 'win' : 'loss', n }
}

// ---------------------------------------------------------------- series

export interface DayPoint {
  day: DayKey
  /** Entries he took that day, and the trades they are. */
  entries: number
  trades: number
  net: Cents
  /** Entries with money that day. */
  moneyEntries: number
  r: R100
  /** Single trades with R that day. */
  rTrades: number
}

function daysOf(g: Gathered): DayPoint[] {
  const days = new Map<DayKey, DayPoint>()
  const at = (day: DayKey): DayPoint => {
    let point = days.get(day)
    if (!point) days.set(day, (point = { day, entries: 0, trades: 0, net: 0, moneyEntries: 0, r: 0, rTrades: 0 }))
    return point
  }
  for (const entry of g.counted) {
    const point = at(entry.data.day)
    point.entries++
    point.trades += tradesIn(entry)
  }
  for (const { entry, cents } of g.money) {
    const point = at(entry.data.day)
    point.net += cents
    point.moneyEntries++
  }
  for (const { entry, r } of g.rs) {
    const point = at(entry.data.day)
    point.r += r
    point.rTrades++
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** Net (and R) per trading day, oldest first: every day he took something. */
export function dailySeries(entries: readonly Entry[], ctx: QueryContext): DayPoint[] {
  return daysOf(gather(entries, ctx))
}

/**
 * The deepest fall of the running net from its highest point, over the points the equity line is
 * drawn through, so the figure is the fall he sees and never misses one inside a day. The running
 * net starts at zero: a losing first trade is a fall from the start (`from` null, unless it ended
 * the day it began).
 */
function drawdownOf(points: readonly EquityPoint[]): Overview['drawdown'] {
  const n = points.length
  let peakDay: DayKey | null = null
  let deepest = 0
  let from: DayKey | null = null
  let to: DayKey | null = null
  for (const point of points) {
    if (point.under === 0) peakDay = point.day
    else if (point.under < deepest) {
      deepest = point.under
      from = peakDay ?? (points[0]!.day === point.day ? point.day : null)
      to = point.day
    }
  }
  return { value: n === 0 ? null : deepest, n, tier: tierOf(n), low: null, high: null, leftOut: [], fact: true, from, to }
}

export interface EquityPoint {
  id: string
  day: DayKey
  /** What this entry added. */
  change: number
  /** The running total after it. */
  value: number
  /** How far the running total after this entry is under its highest so far (0 or below): the strip under the line. Its deepest point is the largest drawdown. */
  under: number
}

export interface EquitySeries {
  unit: 'money' | 'r'
  points: EquityPoint[]
  /** Counted in the line. */
  n: number
  leftOut: LeftOut[]
}

/**
 * The running total by entry, in time order, to be drawn stepped: money over the entries that
 * have any, or (unit 'r') R over the single trades that have one, with how far each point is
 * under the highest before it.
 */
export function equitySeries(entries: readonly Entry[], ctx: QueryContext, unit: 'money' | 'r' = 'money'): EquitySeries {
  return equityOf(gather(entries, ctx), ctx, unit)
}

function equityOf(g: Gathered, ctx: QueryContext, unit: 'money' | 'r'): EquitySeries {
  const zone = ctx.config.profile.timeZone
  const changes = (unit === 'money' ? g.money.map((item) => ({ entry: item.entry, change: item.cents })) : g.rs.map((item) => ({ entry: item.entry, change: item.r }))).sort((a, b) => compareWhen(a.entry, b.entry, zone))
  let value = 0
  let peak = 0
  const points = changes.map(({ entry, change }): EquityPoint => {
    value += change
    peak = Math.max(peak, value)
    return { id: entry.id, day: entry.data.day, change, value, under: value - peak }
  })
  return { unit, points, n: points.length, leftOut: unit === 'money' ? reasons(['no-money', g.noMoney]) : reasons(['no-r', g.noR], ['run', g.runs]) }
}

/** Half an R. */
export const R_BIN = 50

export interface RDot {
  id: string
  r: R100
  /** The lower edge of its half-R bin (−1.2R is in the bin from −1.5R). */
  bin: R100
  /** Its place in the bin's pile, 0 at the bottom, in time order. */
  stack: number
}

export interface RDistribution {
  dots: RDot[]
  /** The mean R with its range, as in the overview. */
  mean: Figure
}

/** One dot per single trade with an R, in half-R bins. */
export function rDistribution(entries: readonly Entry[], ctx: QueryContext): RDistribution {
  const g = gather(entries, ctx)
  const zone = ctx.config.profile.timeZone
  const piles = new Map<number, number>()
  const dots = [...g.rs]
    .sort((a, b) => compareWhen(a.entry, b.entry, zone))
    .map(({ entry, r }): RDot => {
      const bin = Math.floor(r / R_BIN) * R_BIN
      const stack = piles.get(bin) ?? 0
      piles.set(bin, stack + 1)
      return { id: entry.id, r, bin: bin === 0 ? 0 : bin, stack }
    })
  return { dots, mean: averageRFigure(g) }
}

// ---------------------------------------------------------------- edge

export interface BreakdownRow {
  key: string
  label: string
  /** Entries he took under this heading, and the trades they are. */
  entries: number
  trades: number
  ids: string[]
  wins: number
  losses: number
  breakevens: number
  winRate: Figure
  averageR: Figure
  net: Figure
  /** The mean money of a trade, in cents, with its t range. n: the trades with money. */
  average: Figure
}

export interface Breakdown {
  dim: Dimension
  /** By how many entries each row holds, never by how it performed. */
  rows: BreakdownRow[]
  multi: boolean
  /** Rows overlap: an entry is under more than one of them, so they do not add up to the total. */
  overlapping: boolean
}

/** The fixed line under the table. */
export const LUCK_LINE = 'With this many rows, some look good or bad by luck.'

function rowOf(key: string, label: string, entries: readonly Entry[], ctx: QueryContext): BreakdownRow {
  const g = gather(entries, ctx)
  return { key, label, entries: g.counted.length, trades: g.trades, ids: g.counted.map((entry) => entry.id), wins: g.wins, losses: g.losses, breakevens: g.breakevens, winRate: winRateFigure(g), averageR: averageRFigure(g), net: netFigure(g), average: averageMoneyFigure(g) }
}

/** The entries broken down by a dimension. A heading holding only things he did not take has no row. */
export function breakdown(entries: readonly Entry[], dim: Dimension, ctx: QueryContext): Breakdown {
  const grouping = groupEntries(entries, dim, ctx)
  const rows = grouping.groups.map((group) => rowOf(group.key, group.label, group.entries, groupContext(group, ctx))).filter((row) => row.entries > 0)
  // Stable: equal counts keep the grouping's own order.
  rows.sort((a, b) => b.entries - a.entries)
  return { dim, rows, multi: grouping.multi, overlapping: grouping.overlapping }
}

// ---------------------------------------------------------------- edge: the cuts (DAY.md 5.8)

/**
 * What the Edge page can break his results down by: any dimension, or 'together', the
 * confluences that sit on the same trade ("FVG + Liquidity sweep"). 'together' is not a
 * dimension of its own: its rows are the trades holding every confluence of a combination, which
 * is one confluence filter per confluence (`cutFilters`).
 */
export type Cut = Dimension | 'together'

/** A row is shown only from this many trades: a combination from 3, a name from 2 (one trade is not a pattern). */
export const CUT_AT_LEAST: Partial<Record<Cut, number>> = { together: 3, name: 2 }

/** The cuts whose values he gives (by his words or by hand): with none given yet there is nothing to cut by. */
const HIS_TAGS: ReadonlySet<Cut> = new Set<Cut>(['setup', 'confluence', 'together', 'timeframe', 'bias', 'state', 'mistake', 'starred', 'name', 'plan', 'rule'])

const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

/** Cuts read in their own order rather than by count: the hours as the clock goes, the weekdays from Monday. */
const BY_THE_CLOCK: Partial<Record<Cut, (key: string) => number>> = {
  hour: (key) => Number(key),
  weekday: (key) => WEEK.indexOf(key)
}

/** The key a trade stands under when he gave it nothing for the cut. */
const untaggedKey = (cut: Cut): string => (cut === 'starred' ? 'no' : cut === 'plan' ? 'unanswered' : 'none')

/**
 * Why there are no rows to show:
 *   no-trades   nothing he took is in the lens
 *   no-tags     the cut is by something he gives, and no trade here has it yet
 *   too-few     trades have it, but nothing is shared by enough of them (`CUT_AT_LEAST`)
 */
export type CutEmpty = 'no-trades' | 'no-tags' | 'too-few'

export interface CutBreakdown {
  cut: Cut
  /** By how many trades each row holds (hours and weekdays: in their own order), never by how it performed. */
  rows: BreakdownRow[]
  /** Rows overlap: a trade is under more than one of them, so they do not add up to the total. */
  overlapping: boolean
  /** A row needs this many trades to be shown (1: every row is). */
  atLeast: number
  /** How the rows are ordered: most trades first, or as the clock and the week go (hours, weekdays). */
  order: 'count' | 'clock'
  /** Set when there is nothing to show; `rows` is then empty. */
  empty: CutEmpty | null
}

/** The filters that give a row's trades in the list: one per confluence for a combination, else the row's own. */
export function cutFilters(cut: Cut, key: string): Filter[] {
  if (cut === 'together') return togetherIds(key).map((id): Filter => ({ dim: 'confluence', values: [id], not: false }))
  return [{ dim: cut, values: [key], not: false }]
}

/** A name as he wrote it most often among these trades (the first of them on a tie). */
function nameAsWritten(entries: readonly Entry[], fallback: string): string {
  const seen = new Map<string, number>()
  for (const entry of entries) {
    const label = (entry.data.label ?? '').replace(/\s+/g, ' ').trim()
    if (label) seen.set(label, (seen.get(label) ?? 0) + 1)
  }
  let best = fallback
  let most = 0
  for (const [label, times] of seen) {
    if (times > most) {
      best = label
      most = times
    }
  }
  return best
}

/** The rows of "confluences together": every pair and triple, each with the trades holding all of it. */
function togetherRows(entries: readonly Entry[], ctx: QueryContext): BreakdownRow[] {
  const byKey = new Map<string, Entry[]>()
  for (const entry of entries) {
    if (!isCounted(entry)) continue
    for (const key of togetherKeysOf(entry.data)) {
      const list = byKey.get(key)
      if (list) list.push(entry)
      else byKey.set(key, [entry])
    }
  }
  const rows = [...byKey].map(([key, list]) => rowOf(key, togetherLabel(key, ctx), list, ctx))
  // Most trades first; on a tie the pair before the triple that holds it, then by name.
  return rows.sort((a, b) => b.entries - a.entries || togetherIds(a.key).length - togetherIds(b.key).length || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
}

/**
 * His results broken down by a cut, for the Edge page. A dimension gives the rows of `breakdown`
 * (same figures; same order, but for the hours and the weekdays, which go as the clock and the
 * week do); 'together' gives the combinations. Where a row needs several trades
 * (`CUT_AT_LEAST`) the rows under that are left out, and so is the row of the trades with nothing
 * to share (no name, fewer than two confluences). When nothing is left, `empty` says why.
 */
export function cutBreakdown(entries: readonly Entry[], cut: Cut, ctx: QueryContext): CutBreakdown {
  const atLeast = CUT_AT_LEAST[cut] ?? 1
  const none = untaggedKey(cut)
  let all: BreakdownRow[]
  if (cut === 'together') all = togetherRows(entries, ctx)
  else {
    all = breakdown(entries, cut, ctx).rows
    if (cut === 'name') {
      const byId = new Map(entries.map((entry) => [entry.id, entry]))
      all = all.map((row) => (row.key === none ? row : { ...row, label: nameAsWritten(row.ids.map((id) => byId.get(id)!).filter(Boolean), row.label) }))
    }
  }
  const order: CutBreakdown['order'] = BY_THE_CLOCK[cut] ? 'clock' : 'count'
  if (order === 'clock') {
    const place = BY_THE_CLOCK[cut]!
    // 'none' (no time given) stays last.
    all = [...all].sort((a, b) => Number(a.key === none) - Number(b.key === none) || place(a.key) - place(b.key))
  }
  const tagged = all.filter((row) => row.key !== none)
  const rows = atLeast > 1 ? tagged.filter((row) => row.entries >= atLeast) : all
  const held = new Map<string, number>()
  for (const row of rows) for (const id of row.ids) held.set(id, (held.get(id) ?? 0) + 1)
  const overlapping = [...held.values()].some((times) => times > 1)
  const took = entries.some(isCounted)
  const empty: CutEmpty | null = !took ? 'no-trades' : HIS_TAGS.has(cut) && tagged.length === 0 ? 'no-tags' : rows.length === 0 ? 'too-few' : null
  return { cut, rows: empty ? [] : rows, overlapping: empty ? false : overlapping, atLeast, order, empty }
}

// ---------------------------------------------------------------- process

export type ProcessBoxKey = 'followed-won' | 'followed-lost' | 'broke-won' | 'broke-lost'

export interface ProcessBox {
  key: ProcessBoxKey
  label: string
  count: number
  ids: string[]
  /** The box holds 10 or more and the four hold the one minimum (30): until then it shows its count and nothing else. */
  enough: boolean
  /** Its share of the entries in the four boxes, once it holds enough. */
  share: number | null
}

export interface ProcessMatrix {
  /** Plan followed and won, followed and lost, broke a rule and won, broke a rule and lost. */
  boxes: ProcessBox[]
  /** Entries in the four boxes. */
  n: number
  leftOut: LeftOut[]
}

const BOX_LABELS: Record<ProcessBoxKey, string> = {
  'followed-won': 'Good trade',
  'followed-lost': 'Good trade, normal loss',
  'broke-won': 'Got away with it',
  'broke-lost': 'Tuition'
}
const BOX_KEYS: readonly ProcessBoxKey[] = ['followed-won', 'followed-lost', 'broke-won', 'broke-lost']
const BOX_NEEDS = 10

/** The plan (followed, or broke a rule) against the result (won or lost), by entry. */
export function processMatrix(entries: readonly Entry[], ctx: QueryContext): ProcessMatrix {
  const ids: Record<ProcessBoxKey, string[]> = { 'followed-won': [], 'followed-lost': [], 'broke-won': [], 'broke-lost': [] }
  let unanswered = 0
  let breakeven = 0
  let noResult = 0
  for (const entry of entries) {
    if (!isCounted(entry)) continue
    const plan = planOf(entry.data).status
    if (plan === 'none') {
      unanswered++
      continue
    }
    const mark = markOf(entry, ctx)
    if (mark === 'flat') breakeven++
    else if (mark === 'none') noResult++
    else ids[`${plan}-${mark === 'up' ? 'won' : 'lost'}`].push(entry.id)
  }
  const n = BOX_KEYS.reduce((sum, key) => sum + ids[key].length, 0)
  const boxes = BOX_KEYS.map((key): ProcessBox => {
    const count = ids[key].length
    // A share of the four boxes is a rate: it needs the one minimum in all four, as well as 10 of its own.
    const enough = count >= BOX_NEEDS && n >= MIN_SAMPLE
    return { key, label: BOX_LABELS[key], count, ids: ids[key], enough, share: enough ? count / n : null }
  })
  return { boxes, n, leftOut: reasons(['unanswered', unanswered], ['breakeven', breakeven], ['no-result', noResult]) }
}

/** The average R of the single trades among some entries. */
function averageROf(entries: readonly Entry[], ctx: QueryContext): Figure {
  return averageRFigure(gather(entries, ctx))
}

export interface RuleRow {
  ruleId: string
  text: string
  /** Entries where it was followed, and their average R. */
  followed: { n: number; averageR: Figure }
  /** Entries where it was "not this time", and their average R. */
  broken: { n: number; averageR: Figure }
  /** "Did not apply". */
  na: number
  unanswered: number
}

/** Each rule: how often it was followed and not, and the average R each way. His list's order, then rules since removed. */
export function ruleTable(entries: readonly Entry[], ctx: QueryContext): RuleRow[] {
  const rows = new Map<string, { text: string; followed: Entry[]; broken: Entry[]; na: number; unanswered: number }>()
  for (const entry of entries) {
    if (!isCounted(entry)) continue
    for (const rule of entry.data.rules) {
      let row = rows.get(rule.ruleId)
      if (!row) rows.set(rule.ruleId, (row = { text: rule.text, followed: [], broken: [], na: 0, unanswered: 0 }))
      if (rule.answer === 'followed') row.followed.push(entry)
      else if (rule.answer === 'broken') row.broken.push(entry)
      else if (rule.answer === 'na') row.na++
      else row.unanswered++
    }
  }
  const order = new Map(ctx.config.rules.map((rule, index) => [rule.id, index]))
  return [...rows]
    .sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))
    .map(([ruleId, row]) => ({
      ruleId,
      // The rule as he words it now; one since removed keeps the words it had on the entry.
      text: ctx.config.rules.find((rule) => rule.id === ruleId)?.text ?? row.text,
      followed: { n: row.followed.length, averageR: averageROf(row.followed, ctx) },
      broken: { n: row.broken.length, averageR: averageROf(row.broken, ctx) },
      na: row.na,
      unanswered: row.unanswered
    }))
}

export interface WentWithRow {
  key: string
  label: string
  /** In k of n entries. */
  k: number
  n: number
  /** Average R of the trades it went with, and of the ones it did not. Said as "went with", never as a cause. */
  with: Figure
  without: Figure
}

/** For each mistake or state: how many entries it went with, and the average R with and without it. The most common first. */
export function wentWith(entries: readonly Entry[], dim: 'mistake' | 'state', ctx: QueryContext): WentWithRow[] {
  const counted = entries.filter(isCounted)
  const having = new Map<string, Set<string>>()
  for (const entry of counted) {
    for (const key of groupKeysOf(entry, dim, ctx)) {
      if (key === 'none') continue
      const set = having.get(key)
      if (set) set.add(entry.id)
      else having.set(key, new Set([entry.id]))
    }
  }
  const rows = [...having].map(([key, set]): WentWithRow => ({
    key,
    label: labelOf(dim, key, ctx),
    k: set.size,
    n: counted.length,
    with: averageROf(counted.filter((entry) => set.has(entry.id)), ctx),
    without: averageROf(counted.filter((entry) => !set.has(entry.id)), ctx)
  }))
  return rows.sort((a, b) => b.k - a.k)
}

export interface TellRow {
  tell: Tell
  label: string
  entries: number
  trades: number
  ids: string[]
  net: Figure
  averageR: Figure
}

/** Each tell with the entries that carry it and what they added up to. Rows overlap (a trade can be second and after a loss). */
export function tellTable(entries: readonly Entry[], ctx: QueryContext): TellRow[] {
  const rows: TellRow[] = []
  for (const tell of TELLS) {
    const having = entries.filter((entry) => isCounted(entry) && (ctx.tells.get(entry.id) ?? []).includes(tell))
    if (having.length === 0) continue
    const g = gather(having, ctx)
    rows.push({ tell, label: labelOf('tell', tell, ctx), entries: having.length, trades: g.trades, ids: having.map((entry) => entry.id), net: netFigure(g), averageR: averageRFigure(g) })
  }
  return rows
}

// ---------------------------------------------------------------- accounts

export interface AccountCard {
  /** An account id, or 'unnamed' for accounts that are only counted. */
  key: string
  label: string
  kind: AccountKind | null
  firm: string
  entries: number
  trades: number
  net: Figure
  /** The account's running net by entry, to be drawn stepped. */
  line: EquityPoint[]
}

export interface KindTotal {
  kind: AccountKind | 'unknown'
  /** Entries with a taken leg on an account of this kind, and the trades they are. */
  entries: number
  trades: number
  /** Accounts with a money result, added over the entries. */
  accountResults: number
  net: Cents
}

export interface AccountCards {
  /** In the order of his accounts list, accounts not named yet last. */
  accounts: AccountCard[]
  /** Evaluation, funded, personal, sim: only the kinds that have entries. */
  kinds: KindTotal[]
}

const KIND_ORDER: ReadonlyArray<AccountKind | 'unknown'> = ['evaluation', 'funded', 'personal', 'sim', 'unknown']

/** Per account: net, entries and its line; then the totals by kind of account. All inside the lens's accounts. */
export function accountCards(entries: readonly Entry[], ctx: QueryContext): AccountCards {
  const counted = entries.filter(isCounted)
  const config = ctx.config
  const grouping = groupEntries(counted, 'account', ctx)
  const order = new Map(config.accounts.map((account, index) => [account.id, index]))
  const accounts = grouping.groups
    .filter((group) => group.account !== null)
    .sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity))
    .map((group): AccountCard => {
      const inGroup = groupContext(group, ctx)
      const account = config.accounts.find((item) => item.id === group.key)
      const g = gather(group.entries, inGroup)
      return { key: group.key, label: group.label, kind: account?.kind ?? null, firm: account?.firm ?? '', entries: group.entries.length, trades: g.trades, net: netFigure(g), line: equityOf(g, inGroup, 'money').points }
    })

  const totals = new Map<AccountKind | 'unknown', KindTotal>()
  for (const entry of counted) {
    const seen = new Set<AccountKind | 'unknown'>()
    for (const leg of entry.data.legs) {
      if (leg.status !== 'taken' || !inScope(leg, ctx.scope, config)) continue
      const kind = (leg.accountId !== null ? config.accounts.find((item) => item.id === leg.accountId)?.kind : leg.unnamed?.kind) ?? 'unknown'
      let total = totals.get(kind)
      if (!total) totals.set(kind, (total = { kind, entries: 0, trades: 0, accountResults: 0, net: 0 }))
      if (!seen.has(kind)) {
        seen.add(kind)
        total.entries++
        total.trades += tradesIn(entry)
      }
      const net = legNet(leg, entry.data, config.profile)
      if (net) {
        total.net += net.cents
        total.accountResults += legAccounts(leg)
      }
    }
  }
  return { accounts, kinds: KIND_ORDER.flatMap((kind) => totals.get(kind) ?? []) }
}
