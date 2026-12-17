import { ctMinutes } from '@shared/bias/clock'
import { inWindow, isDayKey, tradingDayAt } from '@shared/trades/time'
import { legNet } from '@shared/trades/math'
import type { Entry, Direction } from '@shared/trades/types'
import { chooseBasis, type Basis, type Journal, type Observation } from '../insights/model'
import { sampleFor, type Rule } from '../insights/scenarioModel'
import { heldOutFrom } from './holdout'
import { MIN_SAMPLE } from '../sample'

export interface Case {
  id: string
  day: string
  time: number
  title: string
  actual: number
  replay: number
  skipped: boolean
  reason: string
  detail?: string
}

export interface Omission {
  day: string
  reason: string
  id?: string
}

export interface Span {
  from?: string
  to?: string
  testFrom?: string
}

export interface Day {
  day: string
  actual: number
  replay: number
  delta: number
  rows: Case[]
}

export interface RuleSet {
  /** Chicago local minutes, derived from each entry's instant including DST. */
  window?: { startMin: number; endMin: number }
  symbol?: string
  side?: Direction
  stop?: Rule & { unit?: 'r' | 'money' }
  drop?: { count: number; minimum: number }
}

export interface Dropped {
  key: string
  name: string
  mean: number
  count: number
}

export interface Outcome {
  basis: Basis
  split: string | null
  excluded: Omission[]
  training: Summary | null
  test: Summary | null
  dropped: Dropped[]
  error?: string
}

export function scope(j: Journal, span: Span) {
  const inRange = (day: string) => day < j.today && (!span.from || day >= span.from) && (!span.to || day <= span.to)
  const rows = j.rows.filter((t) => inRange(t.day))
  const runs = new Set(Array.from(j.runs).filter(inRange))
  const days = Array.from(new Set([...runs, ...rows.map((t) => t.day)])).sort()
  // Split calendar days before checking results or data availability. Ties and
  // copies can never move individual trades between development and test sets.
  const split = span.testFrom || heldOutFrom(days)
  const earlier = (day: string) => !split || day < split
  const invalid =
    [span.from, span.to, span.testFrom].some((date) => date && !isDayKey(date)) ||
    (span.from && span.to && span.from > span.to) ||
    (span.testFrom && ((span.from && span.testFrom <= span.from) || (span.to && span.testFrom > span.to)))
  return { sub: { ...j, rows, runs }, split, earlier, invalid: Boolean(invalid) }
}

export function blank(basis: Basis, split: string | null, error?: string): Outcome {
  return { basis, split, dropped: [], excluded: [], training: null, test: null, error }
}

/** Every amount in the journal is hundredths of R or cents. Never add dissimilar units. */
function summarize(rows: Case[]) {
  if (!rows.length) return null
  const byDay = new Map<string, Day>()
  let actual = 0,
    replay = 0,
    skipped = 0,
    avoided = 0,
    missed = 0,
    improvement = 0,
    sacrifice = 0
  let changed = 0,
    baselineWins = 0,
    scenarioWins = 0
  for (const row of rows) {
    const day = byDay.get(row.day) ?? ({ day: row.day, rows: [], actual: 0, replay: 0, delta: 0 } as Day)
    day.actual += row.actual
    day.replay += row.replay
    day.delta = day.replay - day.actual
    day.rows.push(row)
    byDay.set(row.day, day)
    actual += row.actual
    replay += row.replay
    if (row.actual > 0) baselineWins++
    if (row.replay > 0) scenarioWins++
    const delta = row.replay - row.actual
    if (row.skipped) {
      skipped++
      if (row.actual < 0) avoided++
      if (row.actual > 0) missed++
    }
    if (delta || row.skipped) changed++
    improvement += Math.max(0, delta)
    sacrifice -= Math.min(0, delta)
    if (
      ![actual, replay, actual - replay, day.actual, day.replay, day.delta, improvement, sacrifice, row.actual, row.replay].every(
        Number.isSafeInteger
      )
    )
      throw new RangeError('Amount out of bounds')
  }
  const days = Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day))
  let high = 0,
    balance = 0,
    maxDrop = 0,
    altHigh = 0,
    alt = 0,
    altDrop = 0,
    better = 0,
    worse = 0,
    best = 0
  for (const day of days) {
    day.rows.sort((a, b) => a.time - b.time)
    balance += day.actual
    alt += day.replay
    high = Math.max(high, balance)
    altHigh = Math.max(altHigh, alt)
    maxDrop = Math.max(maxDrop, high - balance)
    altDrop = Math.max(altDrop, altHigh - alt)
    best = Math.max(best, day.delta)
    if (day.delta > 0) better++
    if (day.delta < 0) worse++
    if (![balance, alt, maxDrop, altDrop].every(Number.isSafeInteger)) throw new RangeError('Amount out of bounds')
  }
  const delta = replay - actual
  return {
    days,
    count: rows.length,
    actual,
    replay,
    delta,
    skipped,
    avoided,
    missed,
    improvement,
    sacrifice,
    changed,
    baselineWins,
    scenarioWins,
    better,
    worse,
    maxDrop,
    altDrop,
    withoutBest: delta - best
  }
}

export type Summary = NonNullable<ReturnType<typeof summarize>>

export function summarizeCases(base: Outcome, rows: Case[]): Outcome {
  if (base.error) return base
  const { split } = base
  try {
    return {
      ...base,
      training: summarize(rows.filter((r) => !split || r.day < split)),
      test: split ? summarize(rows.filter((r) => r.day >= split)) : null
    }
  } catch {
    return { ...base, error: 'The totals exceeded the safe calculation range.' }
  }
}

export function mismatchedLimit(stop: RuleSet['stop'], basis: Basis) {
  return stop?.kind === 'drawdown' && !!stop.unit && (stop.unit === 'r') !== (basis === 'r')
}

function validRule(rules: RuleSet, basis: Basis) {
  const { window, stop, drop } = rules
  if (
    window &&
    (![window.startMin, window.endMin].every((n) => Number.isInteger(n) && n >= 0 && n < 1440) ||
      window.startMin === window.endMin)
  )
    return 'Choose different start and end times for the entry window.'
  if (mismatchedLimit(stop, basis)) return 'The drawdown amount uses a different unit. Set a new limit for this result unit.'
  if (stop && (!Number.isSafeInteger(stop.amount) || stop.amount < 1 || (stop.kind === 'cooldown' && stop.amount > 1440)))
    return 'Choose a positive daily limit. A pause can be up to 1,440 minutes.'
  // Calling a setup the weakest is a ranking claim: it needs the shared minimum (q/sample.ts).
  if (drop && (![drop.minimum, drop.count].every((n) => Number.isSafeInteger(n) && n >= 1) || drop.minimum < MIN_SAMPLE))
    return 'Choose at least ' + MIN_SAMPLE + ' earlier examples per setup and a positive number of setups.'
  return undefined
}

export function policyStudy(j: Journal, entries: readonly Entry[], span: Span, rules: RuleSet, preferred?: Basis): Outcome {
  const { sub, split, earlier, invalid } = scope(j, span)
  const basis =
    j.unit === 'r'
      ? 'r'
      : (preferred ??
        chooseBasis(
          j,
          sub.rows.filter((t) => earlier(t.day))
        ))
  const result = blank(basis, split, invalid ? 'Check the date range and first test day.' : validRule(rules, basis))
  if (result.error) return result
  const observations = new Map(sub.rows.map((t) => [t.id, t]))
  const raw = new Map(entries.map((e) => [e.id, e.data]))
  // The first strategy tag might be a confluence. Require a real primary setup.
  function setup(row: Observation) {
    const d = raw.get(row.id)
    return d?.setup && d.origins.setup?.from !== 'default' ? d.setup : null
  }
  function side(row: Observation) {
    const d = raw.get(row.id)
    return d && d.origins.direction?.from !== 'default' ? d.direction : null
  }
  function filter(row: Observation) {
    if (rules.symbol && row.symbol !== rules.symbol) return 'Different instrument'
    if (rules.side && side(row) !== rules.side) return 'Different side'
    if (rules.window && !inWindow(ctMinutes(row.start!), rules.window)) return 'Outside entry window'
    return ''
  }
  const sample = sampleFor(sub, 'all', basis)
  result.excluded = sample.excluded
  const days = sample.days
    .filter((day) => {
      let problem = ''
      for (const fill of day.trades) {
        const row = observations.get(fill.id)!
        if (tradingDayAt(fill.end, j.zone) !== day.day || tradingDayAt(fill.start, j.zone) !== day.day)
          problem = 'Spans trading days'
        // Journal-wide totals flag "before fees" if *any* account lacks
        // costs. A mixed copied trade is neither pure net nor pure gross.
        const d = raw.get(fill.id)
        if (basis === 'gross' && d?.legs.some((leg) => legNet(leg, d)?.beforeFees === false))
          problem = 'Mixed known and unknown fees'
        if (rules.side && !side(row)) problem = 'Missing direction'
        if (rules.symbol && !row.symbol) problem = 'Missing instrument'
      }
      if (problem) result.excluded.push({ day: day.day, reason: problem })
      return !problem
    })
    .reverse()

  const ranks = new Map<string, { name: string; total: number; count: number }>()
  if (rules.drop) {
    for (const day of days) {
      if (!earlier(day.day)) continue
      for (const fill of day.trades) {
        const row = observations.get(fill.id)!
        const key = setup(row)
        if (!key || filter(row)) continue
        const score = ranks.get(key) ?? { name: row.setups[0] || key, total: 0, count: 0 }
        score.total += fill.amount
        if (!Number.isSafeInteger(score.total)) return { ...result, error: 'The totals exceeded the safe calculation range.' }
        score.count++
        ranks.set(key, score)
      }
    }
    const { minimum, count } = rules.drop
    result.dropped = [...ranks]
      .filter(([, s]) => s.count >= minimum && s.total < 0)
      .map(([key, s]) => ({ key, name: s.name, mean: s.total / s.count, count: s.count }))
      .sort((a, b) => a.mean - b.mean || b.count - a.count || a.key.localeCompare(b.key))
      .slice(0, count)
  }
  const omitted = new Map(result.dropped.map((s) => [s.key, s.name]))
  const stop = rules.stop
  const cases: Case[] = []
  for (const day of days) {
    let kept = 0,
      streak = 0,
      equity = 0,
      high = 0,
      resume = -Infinity
    for (const t of day.trades) {
      const row = observations.get(t.id)!
      const avoid = omitted.get(setup(row) ?? '')
      let reason = filter(row) || (avoid ? 'Skip ' + avoid : '')
      if (!reason && stop) {
        if (stop.kind === 'losses' && streak >= stop.amount) reason = 'Losing streak'
        if (stop.kind === 'trades' && kept >= stop.amount) reason = 'Trade limit'
        if (stop.kind === 'cooldown' && t.start < resume) reason = 'Pause after loss'
        if (stop.kind === 'drawdown' && high - equity >= stop.amount) reason = 'Daily drawdown'
      }
      if (!reason) {
        kept++
        equity += t.amount
        high = Math.max(high, equity)
        if (!Number.isSafeInteger(equity) || !Number.isSafeInteger(high - equity))
          return { ...result, error: 'The totals exceeded the safe calculation range.' }
        streak = t.amount < 0 ? streak + 1 : 0
        if (stop?.kind === 'cooldown' && t.amount < 0) resume = t.end + stop.amount * 60_000
      }
      cases.push({
        id: t.id,
        day: day.day,
        title: t.title,
        time: t.start,
        actual: t.amount,
        replay: reason ? 0 : t.amount,
        skipped: !!reason,
        reason: reason || 'Kept'
      })
    }
  }
  return summarizeCases(result, cases)
}
