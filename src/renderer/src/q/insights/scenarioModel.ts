/** Alternate stopping policies on exactly the same set of historical trading days.
 * Decision inputs are strictly earlier retained exits, never later trades or their outcomes. */
import { addDays, periodRange } from '@shared/trades/time'
import {
  basisText,
  chooseBasis,
  cuesOf,
  rangeOf,
  ranges,
  valueText,
  type Basis,
  type Journal,
  type Observation,
  type Range
} from './model'

export const policies = ['losses', 'trades', 'cooldown', 'drawdown'] as const
export type Policy = (typeof policies)[number]
/** The drawdown threshold is integer cents or hundredths of R. All other thresholds are whole numbers. */
export interface Rule {
  kind: Policy
  amount: number
}
type Fill = Pick<Observation, 'id' | 'title' | 'minute'> & { start: number; end: number; amount: number }
export interface Sample {
  basis: Basis
  period: Range
  days: { day: string; trades: Fill[] }[]
  excluded: { day: string; reason: string }[]
}
export const labels: Record<Policy, string> = {
  losses: 'Losing streak',
  trades: 'Trade limit',
  cooldown: 'Pause after loss',
  drawdown: 'Daily drawdown'
}

export function sampleFor(j: Journal, period: Range, preferred?: Basis): Sample {
  const span =
    period === 'last-week' ? periodRange({ type: 'week' }, addDays(j.today, -7)) : periodRange({ type: period }, j.today)
  const within = (day: string) => day <= j.today && (!span || (day >= span.from && day <= span.to))
  const rows = j.rows.filter((r) => within(r.day))
  const basis =
    j.unit === 'r'
      ? 'r'
      : (preferred ??
        chooseBasis(
          j,
          rows.filter((r) => r.day < j.today)
        ))
  const buckets = new Map<string, Observation[]>()
  for (const row of rows) {
    if (!buckets.has(row.day)) buckets.set(row.day, [])
    buckets.get(row.day)!.push(row)
  }
  for (const day of j.runs) if (within(day) && !buckets.has(day)) buckets.set(day, [])
  const days: Sample['days'] = [],
    excluded: Sample['excluded'] = []
  for (const [day, items] of Array.from(buckets).sort(([a], [b]) => b.localeCompare(a))) {
    const trades: Fill[] = []
    let reason = day === j.today ? 'Current trading day' : j.runs.has(day) ? 'Grouped or incomplete trades' : ''
    if (!reason) {
      items.sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
      for (const { id, title, minute, start, end, mixedFees, [basis]: amount } of items) {
        if (start === null || end === null || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
          reason = 'Missing or invalid times'
          break
        }
        if (amount === null || !Number.isSafeInteger(amount)) {
          reason = mixedFees && basis !== 'r' ? 'Mixed known and unknown fees' : 'Missing result ' + basisText(basis)
          break
        }
        if (trades.length && start <= trades.at(-1)!.end) {
          reason = 'Overlapping or tied trades'
          break
        }
        trades.push({ id, title, minute, start, end, amount })
      }
    }
    if (reason) excluded.push({ day, reason })
    else days.push({ day, trades })
  }
  return { basis, period, days, excluded }
}

interface Session {
  day: string
  actual: number
  replay: number
  delta: number
  skipped: Fill[]
  drawdown: number
  replayDrawdown: number
}
export function runScenario(sample: Sample, rule: Rule) {
  const { kind, amount } = rule
  if (!Number.isSafeInteger(amount) || amount < 1 || (kind === 'cooldown' && amount > 1440)) return null
  let actual = 0,
    replay = 0,
    count = 0,
    skipped = 0,
    missed = 0,
    avoided = 0
  let saved = 0,
    givenUp = 0,
    improved = 0,
    worse = 0,
    maxDrop = 0,
    replayDrop = 0
  const changed: Session[] = []
  for (const { day, trades } of sample.days) {
    let a = 0,
      r = 0,
      priorHigh = 0,
      high = 0,
      admitted = 0,
      streak = 0,
      until = -Infinity
    let drawdown = 0,
      replayDrawdown = 0
    const passed: Fill[] = []
    for (const trade of trades) {
      const skip =
        kind === 'trades'
          ? admitted >= amount
          : kind === 'losses'
            ? streak >= amount
            : kind === 'cooldown'
              ? trade.start < until
              : high - r >= amount
      count++
      a += trade.amount
      priorHigh = Math.max(priorHigh, a)
      drawdown = Math.max(drawdown, priorHigh - a)
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(drawdown)) return null
      if (skip) {
        passed.push(trade)
        skipped++
        if (trade.amount > 0) {
          missed++
          givenUp += trade.amount
        }
        if (trade.amount < 0) {
          avoided++
          saved -= trade.amount
        }
        continue
      }
      admitted++
      r += trade.amount
      high = Math.max(high, r)
      replayDrawdown = Math.max(replayDrawdown, high - r)
      if (!Number.isSafeInteger(r) || !Number.isSafeInteger(replayDrawdown)) return null
      streak = trade.amount < 0 ? streak + 1 : 0
      if (kind === 'cooldown' && trade.amount < 0) until = trade.end + amount * 60_000
    }
    actual += a
    replay += r
    maxDrop = Math.max(maxDrop, drawdown)
    replayDrop = Math.max(replayDrop, replayDrawdown)
    if (![actual, replay, r - a, replay - actual, givenUp, saved].every(Number.isSafeInteger)) return null
    if (passed.length) {
      if (r > a) improved++
      if (r < a) worse++
      changed.push({ day, actual: a, replay: r, delta: r - a, skipped: passed, drawdown, replayDrawdown })
    }
  }
  return {
    actual,
    replay,
    delta: replay - actual,
    maxDrop,
    replayDrop,
    count,
    skipped,
    missed,
    avoided,
    saved,
    givenUp,
    improved,
    worse,
    changed
  }
}

const wordNumbers: Record<string, number> = {
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
  five: 5,
  fifth: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  sixty: 60
}
export function readThreshold(kind: Policy, text: string): number | null {
  if (kind !== 'drawdown') {
    const n = Number(text)
    return /^\d{1,5}$/.test(text) && n > 0 && (kind !== 'cooldown' || n <= 1440) ? n : null
  }
  if (!/^(?:\d{1,10}(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null
  const [whole, part = ''] = text.split('.')
  return Number(whole) * 100 + Number(part.padEnd(2, '0')) || null
}

export function requestedRule(query: string): (Rule & { unit?: 'r' | 'money' }) | null {
  const normalized = query
    .toLowerCase()
    .replace(/\ba (loss|trade)\b/g, '1 $1')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(
      /\b(one|first|two|second|three|third|four|fourth|five|fifth|six|seven|eight|nine|ten|fifteen|twenty|thirty|sixty)\b/g,
      (w) => String(wordNumbers[w])
    )
  const scenario =
    /\b(what if|if i|would|rule|limit|stop|stopping|stopped|simulate|replay|cap|only|pause|paused|wait|waited|cooldown|cool off|break)\b/.test(
      normalized
    )
  if (
    !scenario ||
    /%|\b(?:percent(?:age)?|pct|yesterday|tonight|ytd|last night|past week|past month|previous week|previous month|jan(?:uary)?|feb(?:ruary)?|march|april|may|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|morning|afternoon|noon|evening|fridays?|mondays?|tuesdays?|wednesdays?|thursdays?|weekends?|last year|this year|weeks|months|hours?|seconds?)\b|\d:\d/.test(
      normalized
    )
  )
    return null
  if ((normalized.match(/\b(?:today|(?:last|this) (?:week|month))\b/g)?.length ?? 0) > 1) return null
  const drawdown = /\b(?:drawdown|draw down|giveback|give back|gave back|from (?:my |the )?(?:peak|high))\b/.test(normalized)
  const loss = /\b(?:loss(?:es)?|losing|lost|losers?)\b/.test(normalized)
  const minutes = /\b(\d+)[ -]?(?:m|mins?|minutes?)\b/.exec(normalized)
  const streak =
    /\b(\d+)(?:st|nd|rd|th)?\s+(?:(?:consecutive|straight|back[- ]to[- ]back)\s+)?(?:loss(?:es)?|losers?|losing trades?)\b/.exec(
      normalized
    )
  const tradeCount = /\b(\d+)(?:st|nd|rd|th)?\s+(?:trades?|entries|positions?)\b/.exec(normalized)
  // Never pick the first number from a combined rule, date or unsupported time window.
  const quantities = normalized.match(/(?:\d+(?:\.\d+)?|\.\d+)/g) ?? []
  if (drawdown) {
    if (quantities.length !== 1 || /\d+\s*(?:k|m|points?|ticks?)\b/.test(normalized)) return null
    const limit = /(?:\$\s*)?(?:\d+(?:\.\d+)?|\.\d+)\s*(?:r\b|dollars?\b|usd\b)?/.exec(normalized)
    if (!limit) return null
    const raw = limit[0]
    const unit = /r\b/.test(raw) ? 'r' : /\$|dollar|usd/.test(raw) ? 'money' : undefined
    const amount = readThreshold('drawdown', raw.replace(/[^0-9.]/g, ''))
    return amount ? { kind: 'drawdown', amount, unit } : null
  }
  if (/\$|\d\s*(?:r|dollars?|usd)\b|\d\.\d/.test(normalized)) return null
  if (quantities.length > 1 && !(minutes && quantities.length === 2 && streak?.[1] === '1')) return null
  const kind = minutes && (loss || /cooldown/.test(normalized)) ? 'cooldown' : streak ? 'losses' : tradeCount ? 'trades' : null
  const value = kind === 'cooldown' ? minutes : kind === 'losses' ? streak : tradeCount
  const amount = kind && value ? readThreshold(kind, value[1]!) : null
  return kind && amount ? { kind, amount } : null
}

export function describeRule(rule: Rule, basis: Basis) {
  const n = rule.amount
  switch (rule.kind) {
    case 'trades':
      return 'Stop after ' + n + (n === 1 ? ' trade' : ' trades')
    case 'losses':
      return n === 1 ? 'Stop after the first loss' : 'Stop after ' + n + ' consecutive losses'
    case 'cooldown':
      return 'Wait ' + n + (n === 1 ? ' minute' : ' minutes') + ' after each loss closes'
    case 'drawdown':
      return 'Stop after a ' + valueText(n, basis).replace(/^\+/, '') + ' decline from the day’s closed P/L high'
  }
}

export function scenarioAnswer(j: Journal, query: string): string {
  const rule = requestedRule(query)
  if (!rule) return ''
  const filter = rule.kind === 'cooldown' ? query.replace(/\b\d+[ -]?(?:m|mins?|minutes?)\b/gi, '') : query
  if (
    cuesOf(filter, j.lists).length ||
    /\b(?:MES|MNQ|NQ|ES|longs?|shorts?|setups?|live|sim|funded|paper|evaluation|demo|accounts?)\b/i.test(filter)
  )
    return 'I replay whole days across all accounts. I can’t isolate a symbol, side or setup without changing the trade sequence. Ask without those filters.'
  const sample = sampleFor(j, rangeOf(query), rule.unit === 'r' ? 'r' : undefined)
  const { basis } = sample
  if (rule.unit === 'money' && basis === 'r')
    return 'This replay uses R. Enter a drawdown in R or switch to money with complete financial results.'
  const result = runScenario(sample, rule)
  const intro = ranges[sample.period] + ' · ' + describeRule(rule, basis) + ' each day. '
  if (!result) return intro + 'These values exceed the safe calculation range.'
  if (!sample.days.length)
    return (
      intro +
      'I need a completed day with separate, timed trades and known results in one unit. ' +
      sample.excluded.length +
      (sample.excluded.length === 1 ? ' day excluded.' : ' days excluded.')
    )
  const fmt = (n: number) => valueText(n, basis)
  return (
    intro +
    'Actual ' +
    fmt(result.actual) +
    ' → replay ' +
    fmt(result.replay) +
    ' ' +
    basisText(basis) +
    '. Difference ' +
    fmt(result.delta) +
    ' across ' +
    sample.days.length +
    (sample.days.length === 1 ? ' eligible day (' : ' eligible days (') +
    sample.excluded.length +
    ' excluded).' +
    ' Skipped ' +
    result.skipped +
    ' of ' +
    result.count +
    ' trades, including ' +
    result.missed +
    (result.missed === 1 ? ' gain missed and ' : ' gains missed and ') +
    result.avoided +
    (result.avoided === 1 ? ' loss avoided.' : ' losses avoided.') +
    ' Largest closed intraday drawdown ' +
    fmt(-result.maxDrop) +
    ' → ' +
    fmt(-result.replayDrop) +
    '. Historical replay only. Missing export pages can change the result.'
  )
}
