/**
 * Builders shared by the tests of the modules behind the views (query, stats, similar, csv).
 * Everything is made by hand or from a seeded generator: no figure here stands for a real trade.
 */
import type { InstrumentKey } from '@shared/risk'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { queryContext, type QueryContext } from '@shared/trades/query'
import { momentOf } from '@shared/trades/time'
import type { Account, Cents, DayKey, Entry, EntryData, EntryRule, ImportMark, JournalConfig, Leg, R100, RuleAnswer, Scope } from '@shared/trades/types'
import { blankData, leg } from './harness'

export const NY = 'America/New_York'
/** Friday 27 November 2026: "today" in these tests. */
export const TODAY: DayKey = '2026-11-27'
/** Friday 27 November 2026, 20:00 in New York: a moment whose trading day is TODAY. */
export const LOGGED = Date.UTC(2026, 10, 28, 1, 0)

export const account = (id: string, patch: Partial<Account> = {}): Account => ({ id, name: id, firm: 'Apex', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch })

/** Two evals and a funded account at Apex, an eval at Topstep, and his own account; one copy group. */
export function journal(): JournalConfig {
  const config = defaultJournalConfig()
  config.accounts = [
    account('acct-eval-1', { name: 'Eval 1' }),
    account('acct-eval-2', { name: 'Eval 2' }),
    account('acct-pa-1', { name: 'PA 1', kind: 'funded' }),
    account('acct-ts-1', { name: 'Topstep 1', firm: 'Topstep' }),
    account('acct-own', { name: 'Own', firm: '', kind: 'personal' })
  ]
  config.groups = [{ id: 'group-copy', name: 'copy', members: [{ accountId: 'acct-eval-1', contracts: 2 }, { accountId: 'acct-pa-1', contracts: null }] }]
  return config
}

let serial = 0

export function entry(id: string, patch: Partial<EntryData> = {}, meta: Partial<Pick<Entry, 'deletedAt' | 'createdAt' | 'updatedAt' | 'revision'>> = {}): Entry {
  serial++
  // Later-built entries are logged a second later, so "the order he logged them in" is the order of the test.
  return { id, revision: 1, createdAt: LOGGED + serial * 1000, updatedAt: LOGGED + serial * 1000, deletedAt: null, ...meta, data: blankData({ day: TODAY, loggedAt: LOGGED + serial * 1000, ...patch }) }
}

/** The contract a made-up file names for each market, in December 2026. */
const CONTRACT: Record<InstrumentKey, string> = { MES: 'MESZ6', ES: 'ESZ6', MNQ: 'MNQZ6', NQ: 'NQZ6' }

/**
 * The mark a platform's file leaves on a trade it brought (types.ts ImportMark). Only a broker or
 * copier import makes a trade (math.ts `isSaidOnly`): a trade he only typed is said only and in
 * no figure, so a test about counting gives the trades it counts this mark. Its moments are the
 * entry's own In and Out on the journal's clock (New York unless given), else the moment it was
 * logged; a trade with no Out time closed a minute after it opened. Its contract is the entry's
 * market (MES when it names none).
 */
export function fileMark(id: string, data: Pick<EntryData, 'day' | 'kind' | 'entryMin' | 'exitMin' | 'windowStartMin' | 'windowEndMin' | 'loggedAt' | 'instrument' | 'direction'>, zone = NY): ImportMark {
  const start = data.kind === 'run' ? (data.windowStartMin ?? data.entryMin) : data.entryMin
  const end = data.kind === 'run' ? (data.windowEndMin ?? data.exitMin) : data.exitMin
  const tIn = start === null ? data.loggedAt : momentOf(data.day, start, zone)
  const tOut = end === null ? tIn + 60_000 : Math.max(tIn, momentOf(data.day, end, zone))
  const contract = CONTRACT[data.instrument ?? 'MES']
  return { source: 'tradesyncer', at: tOut, contract, trades: [{ account: 'Sample-1', key: `Sample-1|${contract.slice(0, -2)}|${data.direction ?? 'long'}|${id}` }], tIn, tOut }
}

/** The entry as an import left it: his words and numbers, with the file's mark (`fileMark`), so it counts. */
export function filed(made: Entry, zone = NY): Entry {
  return { ...made, data: { ...made.data, imported: fileMark(made.id, made.data, zone) } }
}

/** A leg carrying money: on a named account, or on one account not named yet. */
export function money(cents: Cents, accountId: string | null = null, patch: Partial<Leg> = {}): Leg {
  serial++
  return leg(`leg-${serial}`, accountId, { unnamed: accountId === null ? { count: 1, kind: null, firm: null } : null, netCents: cents, netFrom: 'typed', ...patch })
}

/**
 * One trade he took, with a typed R and, when given, money on one account: a trade a file brought
 * (`filed`), so the figures count it. A patch that names `imported` (null: one he only typed) is
 * taken as it is.
 */
export function trade(id: string, r: R100 | null, cents: Cents | null = null, patch: Partial<EntryData> = {}): Entry {
  const made = entry(id, { r, legs: cents === null ? [] : [money(cents)], ...patch })
  return 'imported' in patch ? made : filed(made)
}

export function rules(...answers: Array<RuleAnswer | null>): EntryRule[] {
  return answers.map((answer, index) => ({ ruleId: `rule-${index + 1}`, text: `Rule ${index + 1}`, answer }))
}

export function contextFor(entries: readonly Entry[], config: JournalConfig = journal(), scope: Scope = { type: 'all' }): QueryContext {
  return queryContext(config, entries, TODAY, scope)
}

/** `count` trades with the same R each, ids `${prefix}-0`…; handy for the small-sample edges (9, 10, 29, 30). */
export function trades(prefix: string, count: number, r: R100 | null, cents: Cents | null = null, patch: Partial<EntryData> = {}): Entry[] {
  return Array.from({ length: count }, (_, index) => trade(`${prefix}-${index}`, r, cents, patch))
}

/** A small seeded generator (mulberry32): the same numbers on every run and every machine. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const addDay = (day: DayKey, count: number): DayKey => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10)

/**
 * Many varied entries for the speed tests: trades with prices, runs, things not taken, several
 * accounts, lists and rules, spread over about two years of weekdays. Each one he took came with
 * a file's mark (`fileMark`), so every figure has them all to count.
 */
export function generated(count: number, config: JournalConfig = journal(), seed = 20261127): Entry[] {
  const random = seededRandom(seed)
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const some = <T,>(list: readonly T[], most: number): T[] => {
    const out = new Set<T>()
    for (let n = Math.floor(random() * (most + 1)); n > 0; n--) out.add(pick(list))
    return [...out]
  }
  const accounts = config.accounts.map((item) => item.id)
  const out: Entry[] = []
  let day: DayKey = '2025-01-02'
  for (let index = 0; index < count; index++) {
    if (random() < 0.4) day = addDay(day, 1)
    while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = addDay(day, 1)
    const kind = random() < 0.12 ? 'run' : 'trade'
    const missed = random() < 0.05
    const direction = random() < 0.5 ? 'long' : 'short'
    const instrument = pick(['MES', 'ES', 'MNQ', 'NQ'] as const)
    const entryPrice = 600000 + Math.floor(random() * 400) * 25
    const stop = (4 + Math.floor(random() * 12)) * 100
    const points = Math.round((random() * 5 - 2) * stop / 25) * 25
    const timed = random() < 0.7
    const legs: Leg[] = missed
      ? []
      : some(accounts, 3).map((accountId, at) => leg(`g${index}-leg-${at}`, accountId, kind === 'run' || random() < 0.3 ? { netCents: Math.round((random() - 0.45) * 80000), netFrom: 'typed' } : {}))
    const data = blankData({
      day,
      loggedAt: Date.parse(`${day}T15:00:00Z`) + index * 60_000,
      kind,
      missed,
      direction,
      instrument,
      contracts: 1 + Math.floor(random() * 3),
      bias: pick(['bullish', 'bearish', 'neutral', null] as const),
      setup: random() < 0.8 ? pick(config.setups).id : null,
      confluences: some(config.confluences, 3).map((item) => ({ id: item.id, tf: random() < 0.5 ? pick(['1m', '5m', '15m'] as const) : null })),
      timeframes: some(['1m', '5m', '15m', '1h'] as const, 2).map((id) => ({ id })),
      mistakes: some(config.mistakes, 1).map((item) => ({ id: item.id })),
      states: some(config.states, 2).map((item) => ({ id: item.id, phase: pick(['before', 'during', 'after', null] as const) })),
      rules: config.rules.filter((rule) => rule.active).map((rule) => ({ ruleId: rule.id, text: rule.text, answer: pick(['followed', 'followed', 'broken', 'na', null] as const) })),
      legs,
      rawText: `generated entry ${index}: took the ${direction} off the level, ${pick(['clean', 'messy', 'late', 'patient'])} entry`,
      review: { lookedAt: random() < 0.3 ? 1 : null, takeAgain: null, model: random() < 0.05, lesson: '' }
    })
    if (kind === 'trade') {
      Object.assign(data, { entryMin: timed ? 9 * 60 + Math.floor(random() * 180) : null, entryPrice, stopPrice: entryPrice - (direction === 'long' ? stop : -stop) })
      if (random() < 0.9) data.exitPrice = entryPrice + (direction === 'long' ? points : -points)
    } else {
      Object.assign(data, { windowStartMin: timed ? 9 * 60 + 30 : null, windowEndMin: timed ? 10 * 60 + 15 : null, tradeCountMin: 3, tradeCountMax: 5 })
      if (random() < 0.6) Object.assign(data, { winners: Math.floor(random() * 4), losers: Math.floor(random() * 3) })
    }
    if (!missed) data.imported = fileMark(`gen-${index}`, data)
    out.push({ id: `gen-${index}`, revision: 1, createdAt: data.loggedAt, updatedAt: data.loggedAt, deletedAt: null, data })
  }
  return out
}
