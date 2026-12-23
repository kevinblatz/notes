/**
 * Made-up journals for the tests of Q's luck gate (q/findings): trades drawn from a fixed seed, nobody's.
 * `madeTrades` draws them, with nothing to find in them unless a test plants something. `journalOf` gives
 * them to Q the way `indexJournal` would, thousands in no time; `entriesOf` as the entries a file brings.
 */
import { CT } from '../../src/shared/bias/clock'
import { addDays, momentOf, weekdayOf } from '../../src/shared/trades/time'
import type { Entry, EntryData, Leg } from '../../src/shared/trades/types'
import type { Facts, Source } from '../../src/renderer/src/q/findings/table'
import type { Journal, Observation } from '../../src/renderer/src/q/insights/model'
import { entry } from './trades/fixtures'
import { leg } from './trades/harness'

/** The same numbers from the same seed, from 0 up to 1. */
export function numbers(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const bell = (draw: () => number): number => Math.sqrt(-2 * Math.log(draw() + 1e-12)) * Math.cos(2 * Math.PI * draw())

export interface MadeTrade {
  day: string
  minute: number
  market: 'MES' | 'ES' | 'MNQ'
  side: 'long' | 'short'
  tags: string[]
  /** Its place that day, and how the one before it went. */
  nth: number
  after: 'win' | 'loss' | null
  win: boolean
  /** Dollars on one contract. */
  dollars: number
  size: number
}

/** The confluences of the app's own list that the made-up trader writes, what they are called and how often he does. */
const WRITES: ReadonlyArray<readonly [id: string, name: string, often: number]> = [
  ['sweep', 'Liquidity sweep', 0.42],
  ['ifvg', 'IFVG', 0.3],
  ['pdh', 'PDH', 0.25],
  ['fvg', 'FVG', 0.2],
  ['ote', 'OTE', 0.16],
  ['ob', 'Order block', 0.15],
  ['bos', 'BOS', 0.14],
  ['mss', 'MSS', 0.12],
  ['displacement', 'Displacement', 0.12],
  ['eqh', 'Equal highs', 0.1],
  ['smt', 'SMT', 0.08],
  ['breaker', 'Breaker', 0.06]
]
export const NAMES = new Map(WRITES.map(([id, name]) => [id, name]))

export interface Plan {
  days: number
  /** How likely a trade is to win, whatever its day is like; undefined: nothing planted, the day decides. */
  wins?: (trade: MadeTrade) => number | undefined
  /** How much good and bad days differ. */
  daySpread?: number
}

/** The weekdays from January 5, 2026 on, whatever the exchanges do. */
export function weekdays(count: number): string[] {
  const found: string[] = []
  for (let day = '2026-01-05'; found.length < count; day = addDays(day, 1)) if (weekdayOf(day) % 6 !== 0) found.push(day)
  return found
}

/** About 2.6 trades a day between 8:30 and 1, some days better than others for no reason. */
export function madeTrades(seed: number, { days, wins, daySpread = 0.5 }: Plan): MadeTrade[] {
  const draw = numbers(seed)
  const made: MadeTrade[] = []
  for (const day of weekdays(days)) {
    const count = [1, 1, 2, 2, 2, 3, 3, 3, 4, 5][Math.floor(draw() * 10)]!
    const mood = daySpread * bell(draw)
    const minutes = Array.from({ length: count }, () => 510 + Math.floor(-Math.log(1 - draw() * 0.95) * 55)).sort((a, b) => a - b)
    // Never two in one minute, and never one inside the other: the order of the day stays known.
    for (let i = 1; i < count; i++) minutes[i] = Math.max(minutes[i]!, minutes[i - 1]! + 6)
    let after: MadeTrade['after'] = null
    for (let i = 0; i < count; i++) {
      const trade: MadeTrade = {
        day,
        minute: minutes[i]!,
        market: draw() < 0.85 ? 'MES' : 'MNQ',
        side: draw() < 0.55 ? 'long' : 'short',
        tags: WRITES.filter(([, , often]) => draw() < often).map(([id]) => id),
        nth: i + 1,
        after,
        win: false,
        dollars: 0,
        size: 1 + Math.floor(draw() * 3)
      }
      const chance = wins?.(trade) ?? 1 / (1 + Math.exp(-(mood - 0.08)))
      trade.win = draw() < chance
      trade.dollars = Math.round(100 * (trade.win ? Math.exp(2.9 + 0.35 * bell(draw)) : -Math.exp(2.3 + 0.3 * bell(draw)))) / 100
      after = trade.win ? 'win' : 'loss'
      made.push(trade)
    }
  }
  return made
}

export interface Made {
  journal: Journal
  facts: Map<string, Facts>
  source: Source
}

/** The trades as Q's journal holds them, each on `accounts` accounts, newest first; `days` later ones than the last can be told open. */
export function journalOf(trades: readonly MadeTrade[], { accounts = 1, open = [] as string[] } = {}): Made {
  const facts = new Map<string, Facts>()
  const rows = trades.map((trade, i): Observation => {
    const id = `${trade.day}-${String(i).padStart(4, '0')}`
    const start = Date.parse(`${trade.day}T06:00:00Z`) + trade.minute * 60_000
    const names = trade.tags.map((tag) => NAMES.get(tag)!)
    facts.set(id, { side: trade.side, market: trade.market === 'MNQ' ? 'nq' : 'sp', unit: trade.dollars * 100, sizeEach: trade.size, tags: trade.tags })
    return {
      id,
      day: trade.day,
      title: `${trade.market} ${trade.side}`,
      minute: trade.minute,
      start,
      end: start + 4 * 60_000,
      outcome: trade.win ? 'win' : 'loss',
      net: Math.round(trade.dollars * 100) * trade.size * accounts,
      gross: null,
      r: null,
      accounts,
      size: trade.size,
      symbol: trade.market,
      tags: names,
      cues: [trade.market, trade.side, ...names],
      mistakes: [],
      rules: [],
      setups: names,
      framed: [],
      fromFile: true
    }
  })
  rows.sort((a, b) => b.day.localeCompare(a.day) || b.start! - a.start! || a.id.localeCompare(b.id))
  return {
    facts,
    source: { of: (row) => facts.get(row.id), names: NAMES },
    journal: {
      rows,
      runs: new Set(open),
      unit: 'money',
      today: rows[0]?.day ?? '2026-01-05',
      zone: CT,
      trackRules: false,
      scope: 'All accounts, including sim',
      lists: new Map([...NAMES.values()].map((name) => [name.toLowerCase(), name])),
      indicators: new Set(NAMES.values()),
      ahead: Infinity
    }
  }
}

/** What one account made on a trade, as its file says. */
export const on = (account: string, cents: number, patch: Partial<Leg> = {}): Leg => leg(`leg-${account}`, account, { netCents: cents, netFrom: 'file', feesCents: 0, ...patch })

/** A trade a file brought: in at `minute` on the Chicago clock, held `held` minutes. */
export function took(id: string, day: string, minute: number, legs: Leg[], { held = 4, contract = 'MESZ6', late = 0, ...patch }: Partial<EntryData> & { held?: number; contract?: string; late?: number } = {}): Entry {
  const tIn = momentOf(day, minute, CT) + late * 1000
  return entry(id, {
    day,
    instrument: 'MES',
    direction: 'long',
    contracts: 1,
    entryMin: minute,
    exitMin: minute + held,
    legs,
    imported: { source: 'tradesyncer', at: tIn, contract, trades: legs.map((part) => ({ account: `P-${part.accountId}`, key: `${part.accountId}|${id}` })), tIn, tOut: tIn + held * 60_000 },
    ...patch
  })
}

/** The trades as a file brings them, on one Eval account, with what he wrote on them. */
export const entriesOf = (trades: readonly MadeTrade[]): Entry[] =>
  trades.map((trade, i) =>
    took(`${trade.day}-${String(i).padStart(4, '0')}`, trade.day, trade.minute, [on('x', Math.round(trade.dollars * 100) * trade.size)], {
      instrument: trade.market,
      contract: `${trade.market}Z6`,
      direction: trade.side,
      contracts: trade.size,
      confluences: trade.tags.map((id) => ({ id, tf: null }))
    })
  )
