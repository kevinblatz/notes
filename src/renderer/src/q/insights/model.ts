/**
 * Q reads the journal. It never writes a signal, a grade, or the model's guess back as a fact.
 * One idea = one observation however many accounts, or calendars (Eval | Funded), it was on. Net,
 * gross, R and missing values stay separate, and so do the dollars of the two calendars.
 * No embeddings, account identifiers, raw paragraphs or attachments leave this module.
 */
import { BOOK_NAME, bookOf, entryIn, inBoth, shownIn } from '@shared/trades/book'
import { momentsOf } from '@shared/trades/import/entry'
import { CT } from '@shared/bias/clock'
import { timeFilters, inTimeFilter } from './timeFilters'
import { entryNet, isSaidOnly, legNet, outcomeOf, planOf, realizedR, riskStopOf } from '@shared/trades/math'
import { hasTradeFacts, isCounted, isLive } from '@shared/trades/query'
import { addDays, clockText, momentOf, periodRange, journalClock, tradingDayAt } from '@shared/trades/time'
import { joinTwins } from '@shared/trades/twins'
import type { Book, Entry, JournalConfig, ListItem, Outcome, Period } from '@shared/trades/types'
import { moneyText, rText } from '@shared/trades/similar'
import { shortTally } from '../../trades/format'
import { MIN_SAMPLE, rate as rateText } from '../sample'

export type Basis = 'net' | 'gross' | 'r'
export type Range = Extract<Period['type'], 'all' | 'week' | 'month' | 'today' | 'last-month'> | 'last-week'
export const ranges: Record<Range, string> = {
  all: 'All time',
  today: 'Today',
  week: 'This week',
  'last-week': 'Last week',
  month: 'This month',
  'last-month': 'Last month'
}
/** The shared minimum (q/sample.ts). No rate, and no best or worst group, below it. */
export const minimum = MIN_SAMPLE

export interface Observation {
  id: string
  day: string
  title: string
  minute: number | null
  start: number | null
  end: number | null
  outcome: Outcome | null
  net: number | null
  gross: number | null
  r: number | null
  accounts: number
  mixedFees?: boolean
  fees?: number | null
  size?: number | null
  symbol?: string
  tags: string[]
  cues: string[]
  mistakes: string[]
  rules: string[]
  setups: string[]
  framed: string[]
  fromFile: boolean
  /** It is in Funded and not in Eval: where to look for it, and whose its dollars are. */
  funded?: true
  /** It is in both calendars; its result here is the part of the one showing. */
  both?: true
  /**
   * The calendar its dollars are of, on every row when the journal has to say so: some trade of it is not in
   * the calendar showing, or not in that one alone. Every trade counts, once; dollars are only ever added
   * within one calendar (`moneyOf`). Missing: there is one calendar to speak of, and nothing is said of it.
   */
  of?: Book
  /** It is not in the calendar showing, so its dollars wait outside that one's. */
  away?: true
}
export interface Journal {
  rows: Observation[]
  runs: Set<string>
  unit: 'money' | 'r'
  today: string
  zone: string
  trackRules: boolean
  scope: string
  lists: Map<string, string>
  indicators: Set<string>
  /** When the first trade written ahead of its time counts: until then, and within the same trading day, the same entries read the same. */
  ahead: number
}
const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 80)
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const unique = (names: string[]) => [...new Set(names.filter(Boolean))]
const fromList = (items: ListItem[]) => new Map(items.map((item) => [item.id, clean(item.name)]))

/** Recognize custom journal labels and aliases. Longer phrases win (inverse FVG vs FVG). */
function vocabulary(config: JournalConfig) {
  const words = new Map<string, string>()
  for (const item of [...config.setups, ...config.confluences, ...config.mistakes, ...config.states]) {
    for (const token of [item.name, ...item.aliases]) {
      const key = normalize(token)
      if (key.length >= 2) words.set(key, clean(item.name))
    }
  }
  for (const key of ['MES', 'ES', 'MNQ', 'NQ']) words.set(key.toLowerCase(), key)
  for (const side of ['long', 'short']) for (const suffix of ['', 's', 'ed']) words.set(side + suffix, side)
  for (const min of [1, 2, 3, 5, 15, 30, 60, 240]) {
    for (const spelling of [min + 'm', min + ' min', min + ' minute', min + ' minutes']) {
      words.set(spelling, min >= 60 ? min / 60 + 'h' : min + 'm')
    }
  }
  for (const hour of [1, 4]) words.set(hour + 'h', hour + 'h')
  return words
}
export function cuesOf(text: string, vocabulary: Map<string, string>): string[] {
  const words = normalize(text.slice(0, 1500)).split(' ')
  const cues: string[] = []
  for (let i = 0; i < words.length; i++) {
    for (let n = Math.min(9, words.length - i); n > 0; n--) {
      const tag = vocabulary.get(words.slice(i, i + n).join(' '))
      if (!tag) continue
      if (/^\d[mh]$|^\d\d[mh]$/.test(tag) && /^(after|for|last|first|within|over|wait|waited|held)$/.test(words[i - 1] ?? ''))
        continue
      const before = words.slice(Math.max(0, i - 3), i).join(' ')
      if (
        !/\b(no|not|without|never|didn t|lacked|missing)( a| an| the| see| get| have)?$/.test(before) &&
        !(tag === 'long' && /^(time|term|wick|day|ago)$/.test(words[i + 1] ?? ''))
      )
        cues.push(tag)
      i += n - 1
      break
    }
  }
  return unique(cues)
}

export function indexJournal(
  entries: readonly Entry[],
  config: JournalConfig,
  today: string,
  now = Infinity,
  displayZone?: string
): Journal {
  const rows: Observation[] = []
  const runs = new Set<string>()
  let ahead = Infinity
  const setups = fromList(config.setups),
    conf = fromList(config.confluences),
    states = fromList(config.states),
    mistakes = fromList(config.mistakes)
  const zone = config.profile.timeZone
  const trackRules = config.profile.trackRules === true
  /** The calendar showing in Trades: a trade in both is read with that one's accounts and money. */
  const showing = bookOf(config.ui)
  for (const whole of joinTwins(entries, showing)) {
    const entry = entryIn(whole, shownIn(whole.data, showing))
    const d = entry.data
    // A trade only said to Q is in no figure, but it is a trade of its day with no result on file
    // yet: like a trade with no result, it marks that day as not complete (`runs`), so today's
    // loss streak and the strict checks never read a day as done while it waits for its file.
    const saidOnly = isLive(entry) && isSaidOnly(d)
    if ((!isCounted(entry) && !saidOnly) || (d.legs.length && d.legs.every((l) => l.status !== 'taken'))) continue
    const minute = d.origins.entryMin?.from === 'default' ? null : d.entryMin
    const endMinute = d.origins.exitMin?.from === 'default' ? null : d.exitMin
    const timestamp = (minutes: number | null) => (minutes === null ? null : momentOf(d.day, minutes, zone))
    const execution = d.imported || minute !== null ? momentsOf(d, zone) : null
    const start = execution?.tIn ?? timestamp(minute)
    const end = execution ? execution.tOut : timestamp(endMinute)
    // Resolve the original wall time once. All Q views use Chicago while saved notes stay intact.
    const placed = start ?? (d.kind === 'run' ? timestamp(d.windowStartMin) : null)
    const day = displayZone && placed !== null && Number.isFinite(placed) ? tradingDayAt(placed, displayZone) : d.day
    if (day > today) continue
    if (d.kind === 'run') {
      runs.add(day)
      continue
    }
    if (!hasTradeFacts(d)) continue
    const later = Math.max(start !== null && start > now ? start : 0, end !== null && end > now ? end : 0)
    if (later > 0) {
      ahead = Math.min(ahead, later)
      continue
    }
    if (saidOnly) {
      runs.add(day)
      continue
    }
    const net = entryNet(d, { config })
    // entryNet.beforeFees means at least one copy is gross. Preserve the
    // trade for coverage counts while excluding mixed amounts and signs.
    const mixed = net.beforeFees && net.afterFees
    const incomplete = net.partial || mixed || !Number.isSafeInteger(net.cents)
    const amount = net.known && !incomplete ? net.cents : null
    const result = outcomeOf(incomplete ? { ...d, legs: [] } : d, { config })
    // No provisional execution or words-only idea in retrospective matches or performance.
    if ((d.imported && end === null) || (!mixed && amount === null && result === null)) {
      runs.add(day)
      continue
    }
    const setup = d.setup && d.origins.setup?.from !== 'default' ? (setups.get(d.setup) ?? '') : ''
    const instrument = d.origins.instrument?.from === 'default' ? '' : (d.instrument ?? '')
    const side = d.origins.direction?.from === 'default' ? '' : (d.direction ?? '')
    const confluences = d.confluences.filter((x) => x.origin?.from !== 'default').map((x) => conf.get(x.id) ?? '')
    const errors = unique(d.mistakes.filter((x) => x.origin?.from !== 'default').map((x) => mistakes.get(x.id) ?? ''))
    const mood = d.states.filter((x) => x.origin?.from !== 'default').map((x) => states.get(x.id) ?? '')
    const status = trackRules ? planOf(d).status : 'none'
    const strategy = unique([setup, ...confluences])
    const periods = unique([
      ...d.timeframes.filter((x) => x.origin?.from !== 'default').map((x) => x.id),
      ...d.confluences.filter((x) => x.origin?.from !== 'default').map((x) => x.tf ?? '')
    ])
    const tags = unique([...strategy, ...errors, ...mood])
    const taken = d.legs.filter((leg) => leg.status === 'taken')
    const costs = taken.map((leg) => legNet(leg, d, config.profile)?.fees ?? leg.feesCents)
    const fees = costs.length && costs.every((cost) => cost !== null) ? costs.reduce((sum: number, cost) => sum + cost!, 0) : null
    // Compare like contracts only. Adding more copies must never look like increasing size.
    const sizes = taken.map((l) => l.contracts ?? (d.origins.contracts?.from === 'default' ? null : d.contracts))
    const size =
      instrument &&
      taken.length &&
      taken.every((l) => !l.instrument || l.instrument === instrument) &&
      sizes.every((n) => n !== null && n === sizes[0])
        ? sizes[0]
        : null
    const title = [instrument, side].filter(Boolean).join(' ') || 'Trade'
    rows.push({
      id: entry.id,
      day,
      minute: displayZone && start !== null && Number.isFinite(start) ? journalClock(start, displayZone).minutes : minute,
      start,
      end,
      title,
      outcome: result,
      accounts: net.accountResults,
      ...(mixed ? { mixedFees: true } : {}),
      symbol: instrument,
      size,
      fees,
      net: net.beforeFees ? null : amount,
      gross: net.beforeFees ? amount : null,
      r:
        d.r === null && (riskStopOf(d, config.profile)?.usual || d.origins.stopPrice?.from === 'default')
          ? null
          : realizedR(d, { config }),
      cues: unique([instrument, side, ...tags, ...periods]),
      tags,
      mistakes: errors,
      setups: strategy,
      rules: status === 'none' ? [] : [status === 'broke' ? 'Rule broken' : 'Followed marked rules'],
      framed: d.confluences.filter((c) => c.origin?.from !== 'default' && c.tf).map((c) => c.tf + ' ' + (conf.get(c.id) ?? '')),
      fromFile: !!d.imported,
      ...(inBoth(whole.data) ? { both: true as const } : bookOf(d) === 'funded' ? { funded: true as const } : {})
    })
  }
  const calendar = (row: Observation): Book => (row.both ? showing : row.funded ? 'funded' : 'eval')
  if (rows.some((row) => row.both || calendar(row) !== showing)) {
    for (const row of rows) {
      row.of = calendar(row)
      if (row.of !== showing) row.away = true
    }
  }
  rows.sort((a, b) => b.day.localeCompare(a.day) || (b.start ?? 0) - (a.start ?? 0) || a.id.localeCompare(b.id))
  return {
    rows,
    runs,
    unit: config.ui.lens.unit,
    today,
    zone: displayZone ?? zone,
    trackRules,
    scope: 'All accounts, including sim',
    lists: vocabulary(config),
    indicators: new Set(conf.values()),
    ahead
  }
}

/**
 * Whose dollars stand for these trades when they are of both calendars: the one showing's when any of
 * them is in it, else the other's. Undefined when there is nothing to say, and for R: that is the
 * trade's own, whatever account it was on.
 */
export const moneyOf = (rows: readonly Observation[], basis: Basis): Book | undefined =>
  basis === 'r' ? undefined : (rows.find((row) => !row.away) ?? rows[0])?.of
/** The trades whose dollars can be added. */
const addable = (rows: readonly Observation[], of: Book | undefined) => rows.filter((row) => of === undefined || row.of === of)

/**
 * Whether the clock alone changes what a journal says: the trading day turned (or the clock was
 * put back), or a trade written ahead of its time has come. `at`: the moment it was gone through.
 */
export const clockChanged = (journal: Pick<Journal, 'today' | 'zone' | 'ahead'>, at: number, now: number): boolean =>
  now < at || now >= journal.ahead || tradingDayAt(now, journal.zone) !== journal.today

export type Totals = ReturnType<typeof totals>
/** Counts and outcomes over all of them (`decided`: won or lost, what a win rate is of; `flats`: the breakevens, named beside it); the sum over those with a result in `of`'s dollars. Compared groups are given one `of`. */
export function totals(rows: Observation[], basis: Basis, of = moneyOf(rows, basis)) {
  let wins = 0,
    known = 0,
    losses = 0,
    measured = 0,
    sum = 0
  for (const row of rows) {
    if (row.outcome !== null) known++
    if (row.outcome === 'win') wins++
    if (row.outcome === 'loss') losses++
    if (row[basis] !== null && (of === undefined || row.of === of)) {
      sum += row[basis]
      measured++
    }
  }
  const total = measured && Number.isSafeInteger(sum) ? sum : null
  const decided = wins + losses
  return { n: rows.length, known, decided, flats: known - decided, wins, losses, measured, total, mean: total === null ? null : total / measured, of }
}
export const valueText = (n: number | null, basis: Basis) =>
  n === null ? '—' : basis === 'r' ? rText(Math.round(n)) : moneyText(Math.round(n))
/** "net", "before fees", "in R"; "net in Eval" when both calendars have trades. */
export const basisText = (basis: Basis, of?: Book) =>
  basis === 'r' ? 'in R' : (basis === 'net' ? 'net' : 'before fees') + (of ? ' in ' + BOOK_NAME[of] : '')
/** Nothing won and nothing lost: "came out even", "both came out even", "all 3 came out even". */
export const evenWords = (n: number): string => (n === 1 ? '' : n === 2 ? 'both ' : `all ${n} `) + 'came out even'
/** The same as a sentence of its own: "It came out even", "All 3 came out even". */
export const evenSaid = (n: number): string => (n === 1 ? 'It came out even' : evenWords(n).replace(/^./, (first) => first.toUpperCase()))
/** "You won 32 of 46 trades with results, 10 BE aside": wins out of wins and losses, as Stats counts them. */
const youWon = (t: Totals): string => (t.decided ? `You won ${t.wins} of ${t.decided} trades with results${t.flats ? `, ${t.flats} BE aside` : ''}` : evenSaid(t.flats))
/** "4 W 2 L 1 BE": as Trades writes it. */
export const winsAndLosses = (t: Pick<Totals, 'known' | 'wins' | 'losses'>) =>
  shortTally({ wins: t.wins, losses: t.losses, flats: t.known - t.wins - t.losses })
export function tally(t: Totals, basis: Basis) {
  const result =
    t.total === null ? '' : ` · ${valueText(t.total, basis)} ${basisText(basis, t.of)}${t.measured < t.n ? ' on ' + t.measured : ''}`
  return `${t.n} trade${t.n === 1 ? '' : 's'}${t.known ? ' · ' + winsAndLosses(t) : ''}${result}`
}
export function rowResult(row: Observation, unit: Journal['unit']) {
  if (unit === 'money') {
    if (row.net !== null) return moneyText(row.net) + ' ' + basisText('net', row.of)
    if (row.gross !== null) return moneyText(row.gross) + ' ' + basisText('gross', row.of)
  }
  return row.r === null ? (row.outcome ?? 'No result') : rText(row.r)
}
function bucket(rows: Observation[], key: (t: Observation) => string[]) {
  const map = new Map<string, Observation[]>()
  for (const t of rows)
    for (const label of key(t)) {
      const list = map.get(label)
      if (list) list.push(t)
      else map.set(label, [t])
    }
  return map
}
export function selectPeriod(j: Journal, range: Range) {
  const span = range === 'last-week' ? periodRange({ type: 'week' }, addDays(j.today, -7)) : periodRange({ type: range }, j.today)
  return span ? j.rows.filter((x) => x.day >= span.from && x.day <= span.to) : j.rows
}
export function chooseBasis(j: Journal, rows: Observation[]): Basis {
  const own = addable(rows, moneyOf(rows, 'net'))
  return j.unit === 'r' ? 'r' : own.some((x) => x.net !== null) ? 'net' : own.some((x) => x.gross !== null) ? 'gross' : 'r'
}
export function breakdown(
  rows: Observation[],
  basis: Basis,
  dimension: 'hours' | 'mistakes' | 'setups' | 'rules' | 'days',
  of = moneyOf(rows, basis)
) {
  const by = bucket(rows, (t) =>
    dimension === 'hours'
      ? t.minute === null
        ? []
        : [clockText(Math.floor(t.minute / 60) * 60)]
      : dimension === 'days'
        ? [t.day]
        : t[dimension]
  )
  return Array.from(by, ([label, items]) => ({ label, items, ...totals(items, basis, of) })).sort((a, b) =>
    dimension === 'hours' || dimension === 'days' ? a.label.localeCompare(b.label) : b.n - a.n || a.label.localeCompare(b.label)
  )
}
export type Bucket = ReturnType<typeof breakdown>[number]

/** A strict sensitivity check. Discard whole days with runs, unpriced / overlapping
 * trades, tied fills, unknown fees, unknown close times, or one-sided data. Never use
 * a subsequent outcome to decide whether the current trade would have been skipped. */
export function replay(rows: Observation[], runs: Set<string>, basis: Basis) {
  const skipped: Observation[] = []
  let days = 0,
    affected = 0,
    excluded = 0,
    actual = 0,
    kept = 0,
    passedWins = 0,
    avoidedLosses = 0
  const byDay = bucket(rows, (t) => [t.day])
  for (const [day, items] of byDay) {
    const chronological = items.slice().reverse()
    if (
      runs.has(day) ||
      chronological.some(
        (t, i) =>
          t[basis] === null ||
          t.start === null ||
          t.end === null ||
          !Number.isFinite(t.start) ||
          !Number.isFinite(t.end) ||
          t.end < t.start ||
          (i > 0 && t.start <= (chronological[i - 1]!.end ?? Infinity))
      )
    ) {
      excluded++
      continue
    }
    days++
    let losses = 0,
      changed = false
    for (const t of chronological) {
      const amount = t[basis]!
      actual += amount
      if (losses >= 2) {
        skipped.push(t)
        if (amount > 0) passedWins++
        if (amount < 0) avoidedLosses++
        changed = true
      } else {
        kept += amount
        losses = amount < 0 ? losses + 1 : 0
      }
    }
    if (changed) affected++
  }
  if (!Number.isSafeInteger(actual) || !Number.isSafeInteger(kept) || !Number.isSafeInteger(kept - actual)) return null
  return { days, affected, excluded, actual, kept, skipped, delta: kept - actual, passedWins, avoidedLosses }
}

export function analyze(j: Journal, range: Range = 'all', preferred?: Basis) {
  const rows = selectPeriod(j, range)
  const basis = j.unit === 'r' ? 'r' : (preferred ?? chooseBasis(j, rows))
  const hours = breakdown(rows, basis, 'hours')
  const mistakes = breakdown(rows, basis, 'mistakes')
  const setups = breakdown(rows, basis, 'setups')
  const rules = breakdown(rows, basis, 'rules')
  const figures = totals(rows, basis)
  const scenario = replay(addable(rows, figures.of), j.runs, basis)
  return { range, rows, basis, figures, hours, mistakes, setups, rules, scenario }
}
export type Analysis = ReturnType<typeof analyze>

function timedMatches(j: Journal, rows: Observation[], question: string) {
  const window = timeFilters(question, j)
  if (!window) return
  if ('problem' in window) {
    const basis: Basis = j.unit === 'r' ? 'r' : 'net'
    return {
      timedStats: true,
      cues: [] as string[],
      items: [] as Observation[],
      title: window.problem,
      figures: totals([], basis),
      basis
    }
  }
  const items = rows.filter((row) => inTimeFilter(j, row, window))
  const basis = window.basis ?? chooseBasis(j, items)
  const figures = totals(items, basis)
  const { n, known, wins, decided, total, measured, mean } = figures
  const filter = ['Entries ' + window.label, ...window.cues, j.scope].join(' · ')
  const sample = decided < minimum ? 'Small sample. Treat these as examples.' : ''
  const rate = known
    ? `${youWon(figures)}: ${winsAndLosses(figures)}. Win rate: ${rateText(wins, decided)}.`
    : 'No known outcomes for a win rate.'
  const feeRows = window.fees ? addable(items, figures.of).filter((row) => row.net !== null && Number.isSafeInteger(row.fees)) : []
  const fees = feeRows.reduce((acc, row) => acc + row.fees!, 0)
  const amounts = window.fees
    ? feeRows.length && Number.isSafeInteger(fees)
      ? valueText(-fees, 'net') +
        ' in fees' +
        (figures.of ? ' in ' + BOOK_NAME[figures.of] : '') +
        ' on ' +
        feeRows.length +
        ' of ' +
        n +
        ' trades with complete fees.'
      : 'No complete fee records in this group.'
    : total === null
      ? 'No complete results ' + basisText(basis) + ' in this group.'
      : valueText(total, basis) +
        ' ' +
        basisText(basis, figures.of) +
        ' on ' +
        measured +
        ' of ' +
        n +
        ' trades · ' +
        valueText(mean, basis) +
        ' average.'
  const title = [
    filter,
    n
      ? [rate, amounts, sample].filter(Boolean).join(' ')
      : 'I didn’t find a scored trade with a known entry time matching every filter.',
    window.tagged ? 'I used your recorded labels. They can’t verify a chart pattern or the order of events.' : ''
  ]
    .filter(Boolean)
    .join('\n')
  return { timedStats: true, cues: [window.label, ...window.cues], items, title, figures, basis }
}

export function findMatches(j: Journal, rows: Observation[], question: string) {
  const timed = timedMatches(j, rows, question)
  if (timed) return timed
  const cues = cuesOf(question, j.lists)
  // A timeframe attached to a tag must describe *that* tag, not another indicator
  // on the same chart. Free-standing timeframe words are kept as general cues.
  const pairs: string[] = []
  for (const phrase of question.matchAll(/\b(\d{1,3}(?:[hm]\b|[- ](?:min|minute|minutes)\b))\s+([\p{L}\d -]{2,80})/giu)) {
    const tags = cuesOf(phrase[0], j.lists)
    const tf = tags[0],
      tag = tags[1]
    if (
      tf &&
      /^\d+[mh]$/.test(tf) &&
      tag &&
      j.indicators.has(tag) &&
      cues.includes(tf) &&
      cues.includes(tag) &&
      (j.lists.get(normalize(phrase[2]!.split(' ')[0]!)) === tag || normalize(phrase[2]!).startsWith(normalize(tag)))
    )
      pairs.push(tf + ' ' + tag)
  }
  const exact = cues.length
    ? rows.filter((row) => cues.every((c) => row.cues.includes(c)) && pairs.every((pair) => row.framed.includes(pair)))
    : []
  const basis = chooseBasis(j, exact)
  const figures = totals(exact, basis)
  const badge = cues.join(' + ')
  const title = !cues.length
    ? 'What did you trade, long or short, and which setup did you see? Try “MES long IFVG”.'
    : !exact.length
      ? `I didn’t find a trade with results for ${badge}. Try one tag at a time or add tags in Trades.`
      : `${badge} · ${tally(figures, basis)}. ${figures.n < minimum ? 'Too early to call it a pattern. ' : ''}I matched what you logged. I haven’t checked the charts.`
  return { timedStats: false, cues, items: exact, title, figures, basis }
}

export function replayText(report: Analysis) {
  const s = report.scenario
  if (!s?.days)
    return 'I need entry times, exit times and results for each trade. I skip days with missing details or overlapping trades.'
  const format = (n: number) => valueText(n, report.basis)
  return `Stopping after two losses in a row would have changed ${s.affected} of ${s.days} days. Your total would go from ${format(s.actual)} to ${format(s.kept)} ${basisText(report.basis, report.figures.of)}, a change of ${format(s.delta)}. You’d miss ${s.passedWins} wins and avoid ${s.avoidedLosses} losses. Days left out · ${s.excluded}. Check for missing export pages.`
}

/** The bucket tagged on more trades than any other, from 2 trades up; none on a tie or from one trade. */
export function mostOften(buckets: readonly Bucket[]): Bucket | undefined {
  const [top, next] = [...buckets].sort((a, b) => b.n - a.n)
  return top && top.n > 1 && top.n > (next?.n ?? 0) ? top : undefined
}
function bucketLine(b: Bucket, basis: Basis) {
  return b.label + ' (' + tally(b, basis) + ')'
}
export const replayQuestion = /\b(what if|if i stopped|stopped after|simulate|replay|drawdown limit|stop after)\b/i
export const replayHelp =
  'Which daily rule should I replay? I can test a trade limit, consecutive losses, a pause in minutes after a loss, or a drawdown in dollars or R. I use complete past days only.'
export function rangeOf(question: string): Range {
  if (/\blast week\b/i.test(question)) return 'last-week'
  if (/\blast month\b/i.test(question)) return 'last-month'
  if (/\bthis month\b|\bmonthly\b/i.test(question)) return 'month'
  if (/\bthis week\b|\bweekly\b/i.test(question)) return 'week'
  if (/\btoday\b/i.test(question)) return 'today'
  return 'all'
}

/** The “Coach me” control identifies a trade by journal date, time, and known fields.
 * If two fills share a minute, ask before attributing behavior to one of them. */
export function teachingMoment(j: Journal, text: string, entryId?: string) {
  const when = /\bon (\d{4}-\d{2}-\d{2})(?: at (\d{2}:\d{2}))?/i.exec(text)
  if (!when || !/review my|coach me|learn from/i.test(text)) return null
  const cues = cuesOf(text, j.lists)
  const candidates = entryId
    ? j.rows.filter((row) => row.id === entryId)
    : j.rows.filter(
        (row) =>
          row.day === when[1] &&
          (!when[2] || (row.minute !== null && clockText(row.minute) === when[2])) &&
          cues.every((c) => row.cues.includes(c))
      )
  const t = candidates[0]
  if (!t && entryId)
    return 'This trade has no confirmed result available. Check its fill and exit in Trades before reviewing performance.'
  if (!t) return 'I couldn’t find a trade with a result at that time. Could you check the date and entry time?'
  if (candidates.length > 1) return 'I found a few trades at that time. Which setup did you mean?'
  const errors = t.mistakes.length ? 'You flagged ' + t.mistakes.join(', ') + '. ' : ''
  const plan = t.rules.length ? 'Plan · ' + t.rules.join(', ') + '. ' : ''
  const cuesText = t.setups.length ? 'Setup · ' + t.setups.join(', ') + '. ' : ''
  // Q asks for no lesson here: what he takes from the trade is his to write on its page in Trades.
  const untagged = t.setups.length ? '' : 'No setup tagged: with one on the trade’s page, I can compare earlier trades. '
  const preceding = j.rows.filter(
    (x) => x.day < t.day || (x.day === t.day && x.end !== null && t.start !== null && x.end < t.start)
  )
  const peers = t.setups.length ? preceding.filter((x) => t.setups.every((tag) => x.setups.includes(tag))) : []
  const basis = chooseBasis(j, peers)
  const history = peers.length ? ' Earlier trades with all those tags · ' + tally(totals(peers, basis), basis) + '.' : ''
  return (t.title + ' · ' + t.day + ' · ' + rowResult(t, j.unit) + '. ' + cuesText + errors + plan + untagged + history.trim()).trim()
}

function lastLosses(today: Observation[], excluded: boolean) {
  if (excluded || today.some((t) => t.end === null || t.outcome === null)) return 0
  const byClose = [...today].sort((a, b) => b.end! - a.end!)
  let n = 0
  for (const [i, t] of byClose.entries()) {
    if (t.end === byClose[i + 1]?.end) return 0
    if (t.outcome !== 'loss') break
    n++
  }
  return n
}

/** The days a question names (ask/when.ts), when they are more than a period of the list above. */
export interface Stretch {
  from: string
  to: string
  label: string
}
/**
 * What the reminders and a model read of his journal: counts and amounts, none of them called best or worst (what
 * may be is told by findings/level.ts alone). `days`: those the question names, so that a day it does not know
 * by name is never answered with all of them.
 */
export function reportEvidence(j: Journal, question: string, days?: Stretch) {
  const range = days ? 'all' : rangeOf(question)
  const period = days ? days.label : ranges[range]
  const within = days ? { ...j, rows: j.rows.filter((row) => row.day >= days.from && row.day <= days.to) } : j
  const timed = question.trim() ? timedMatches(j, selectPeriod(within, range), question) : undefined
  if (timed) {
    // Every exposed field is scoped. Empty or unsupported filters must never
    // carry an unrelated global figure or a summary into Q's history.
    const answer = period + ' · ' + timed.title
    const matches = timed.items.slice(0, 8).map((t) => ({
      id: t.id,
      title: t.title,
      day: t.day,
      reasons: timed.cues,
      result:
        t[timed.basis] === null
          ? (t.outcome ?? 'No result')
          : valueText(t[timed.basis], timed.basis) + ' ' + basisText(timed.basis, t.of)
    }))
    return {
      timedStats: true,
      count: timed.items.length,
      summary: answer,
      weekly: '',
      monthly: '',
      todayCount: timed.items.filter((t) => t.day === j.today).length,
      lossStreak: 0,
      reminder: null,
      matches,
      context: answer
    }
  }
  const report = analyze(within, range)
  const { basis, rows, mistakes, rules, setups } = report
  const match = findMatches(j, rows, question)
  const periodSummary = (period: Range) => {
    const slice = selectPeriod(j, period)
    const unit = chooseBasis(j, slice)
    return `${ranges[period]} · ${tally(totals(slice, unit), unit)}`
  }
  const summary = j.rows.length ? periodSummary('all') : 'No results yet'
  const weekly = periodSummary('week'),
    monthly = periodSummary('month')
  const today = selectPeriod(j, 'today')
  const lossStreak = lastLosses(today, j.runs.has(j.today))
  const explain = (b: Bucket) => bucketLine(b, basis)
  // "Most often" only for a strict lead, and never from one trade: a tie or a single tag gives the counts.
  const lead = mostOften(mistakes)
  const recurring = lead
    ? `You flagged ${explain(lead)} most often. The tag alone can’t explain the result.`
    : mistakes.length
      ? `You flagged ${mistakes.slice(0, 3).map(explain).join(' · ')}.${mistakes.length > 1 ? ' No single mistake leads.' : ''} The tag alone can’t explain the result.`
      : 'No mistakes tagged here. Mistakes are tags on the trade’s page in Trades.'
  const ruleText = j.trackRules
    ? rules.length
      ? rules.map(explain).join(' · ') + '. I counted only the rules you marked.'
      : 'No rules marked here. Rules are marked on the trade’s page in Trades.'
    : 'Rule tracking is off in Journal setup.'
  // A mistake he tagged on both of his last two trades today: said as it is, with where to look (its
  // button opens today's page in Trades, in the calendar of the last of them: watch.ts). Each calendar
  // has its own page of a day, so one trade in each is said so. Q asks him for no lesson.
  const repeated =
    today.length >= 2 && !j.runs.has(j.today) && today.every((t) => t.start !== null) && today[0]!.start !== today[1]!.start
      ? today[0]!.mistakes.find((m) => today[1]!.mistakes.includes(m))
      : undefined
  const apart = repeated && !today[0]!.both && !today[1]!.both && today[0]!.funded !== today[1]!.funded
  const onPage = apart
    ? `One is on today’s page in ${BOOK_NAME.eval}, one in ${BOOK_NAME.funded}.`
    : 'They are on today’s page in Trades.'
  const reminder =
    lossStreak >= 2
      ? `Your last ${lossStreak} trades logged today were losses. Check your limit. What would tell you the next idea is wrong?`
      : repeated
        ? `You tagged ${repeated} on your last two trades today. ${onPage}`
        : null
  const unit = chooseBasis(j, rows)
  const current = `${period} · ${tally(totals(rows, unit), unit)}`
  const selected = match.cues.length ? match.figures : report.figures
  const rate = selected.known
    ? `${youWon(selected)}. Win rate: ${rateText(selected.wins, selected.decided)}.${selected.decided < minimum ? ' Too early to call it a pattern.' : ''}`
    : 'I need results for those trades to calculate your win rate.'
  const compare = /\b(?:compare|versus|vs|better|worse|more profitable|or)\b/i.test(question)
  const symbols = match.cues.filter((t) => ['MES', 'MNQ', 'ES', 'NQ'].includes(t))
  const axes = symbols.length > 1 ? symbols : match.cues.filter((t) => ['long', 'short'].includes(t))
  const comparison =
    compare && axes.length >= 2
      ? axes
          .map((axis) => {
            const subset = rows.filter(
              (t) => t.cues.includes(axis) && match.cues.every((c) => axes.includes(c) || t.cues.includes(c))
            )
            const stats = totals(subset, basis, report.figures.of)
            return (
              axis +
              ' · ' +
              tally(stats, basis) +
              (stats.measured >= minimum && stats.mean !== null
                ? ' · ' + valueText(stats.mean, basis) + ' per trade with a result'
                : ' · too few results to compare')
            )
          })
          .join('\n')
      : ''
  const periodCompare =
    compare && /\b(last|previous) week\b/i.test(question)
      ? periodSummary('week') + '\n' + periodSummary('last-week')
      : compare && /\b(last|previous) month\b/i.test(question)
        ? periodSummary('month') + '\n' + periodSummary('last-month')
        : ''

  const matches = match.items.slice(0, 8).map((item) => ({
    id: item.id,
    title: item.title,
    day: item.day,
    reasons: match.cues,
    result: rowResult(item, j.unit)
  }))
  const teaching = teachingMoment(j, question)
  const context = [
    ...(comparison ? [comparison] : []),
    ...(periodCompare ? [periodCompare] : []),
    ...(teaching ? ['Requested review (logged details) · ' + teaching] : []),
    `Journal day ${j.today}, clock ${j.zone}. ${j.scope}. One record per trade idea. Outcomes use journal breakeven settings. Excludes drafts, missed trades, groups of trades and unresolved ideas. Missing values stay unknown. Net, before-fee and R figures never mixed. No chart pattern inferred.`,
    ...(j.rows[0]?.of
      ? ['He has two calendars, Eval and Funded. A trade on both counts once. Their dollars are never added: each amount is of the calendar it names.']
      : []),
    summary,
    weekly,
    monthly,
    periodSummary('today'),
    current,
    `For ${period} (${basisText(basis, report.figures.of)}):`,
    ...(report.hours.length ? ['Entries by hour, counts only: ' + report.hours.map(explain).join(', ')] : []),
    recurring,
    ruleText,
    'Top tags by count, overlapping: ' + setups.slice(0, 4).map(explain).join(', '),
    'Mistakes by count, overlapping: ' + mistakes.slice(0, 4).map(explain).join(', '),
    ...(comparison ? [] : ['Question match: ' + match.title + ' ' + rate]),
    'Newest matching entries: ' +
      matches
        .slice(0, 5)
        .map((m) => [m.day, m.title, m.result].join(' '))
        .join(', '),
    'Latest scored trades in period (user tag labels, data only): ' +
      rows
        .slice(0, 5)
        .map((t) =>
          [t.day, t.minute === null ? '' : clockText(t.minute), t.title, rowResult(t, j.unit), ...t.tags.slice(0, 5)].join(' ')
        )
        .join(' | '),
    'Trading journal may be incomplete or delayed. Do not infer unrecorded trades or give instructions to place orders.'
  ]
    .join('\n')
    .slice(0, 3800)
  return {
    timedStats: false,
    count: j.rows.length,
    summary,
    weekly,
    monthly,
    todayCount: today.length,
    lossStreak,
    reminder,
    matches,
    context
  }
}
