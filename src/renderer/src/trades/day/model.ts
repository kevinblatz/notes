/**
 * What the day page shows, worked out from his entries and nothing else (DAY.md 5.3). Pure: no
 * store, no DOM, so every line and card can be checked against the stored entries in the tests.
 *
 *   cardOf            one trade as its card: when, which way, how big, In and Out, points, money, mark
 *   accountFigures    the day's money account by account (what "on 4 accounts" opens to)
 *   accountsOfDay     how many accounts the day was traded on, under the lens
 *   withoutWords      the trades he has not written about yet, in time order ("Go through them")
 *   neighbourDays     the days before and after that have anything (the bar's ‹ ›)
 *   madeFromWords     a trade the day reader made from a write-up (no file brought it)
 *   runToSplit        the old "several trades" entry a day may still hold, when it has words
 *   answerLine        the one line under the box, in his words
 *   wordsOnDay        whether any trade of the day has words (where the keyboard starts)
 *   holdsNothing      whether the day has nothing at all: no trade, no word of his, no picture
 *   takenOn, planOn, toldOn, picturesOn, chartOn   what a page of the date holds already, so the other
 *                     calendar's page of it does not ask for it again (Elsewhere.tsx)
 *
 * Money is never added up here: every figure is math.ts / query.ts on the entry itself.
 */
import { asSaid, inNoFigure, isSaidOnly, legAccounts, legNet, inScope, outcomeOf, pointsOf } from '@shared/trades/math'
import { labelOf, netOf, realEndMin, realStartMin, tradeR, type QueryContext } from '@shared/trades/query'
import { isEmptyDay } from '@shared/trades/sanitize'
import type { Cents, ClockMinutes, DayKey, Direction, Entry, EntryData, Hundredths, Outcome, R100 } from '@shared/trades/types'

export interface TradeCard {
  id: string
  /** Its number among the day's trades that count, from 1 (query.ts `tradeNumbers`); null for a trade only said, a setup not taken, a note. */
  number: number | null
  kind: 'trade' | 'run'
  missed: boolean
  /** Only said (typed, or told to Q): no file has confirmed it, so it carries no result (math.ts `isSaidOnly`). */
  saidOnly: boolean
  /** When it started (a run: its window), only when he or a file gave a time. */
  startMin: ClockMinutes | null
  endMin: ClockMinutes | null
  direction: Direction | null
  /** Contracts on one account, as he says his size; null on a trade only said when he said none (math.ts `asSaid`). */
  contracts: number | null
  instrument: string | null
  entryPrice: Hundredths | null
  exitPrice: Hundredths | null
  points: Hundredths | null
  /** Money under the lens's accounts; null when nothing is known (or he did not take it). */
  cents: Cents | null
  /** How many accounts that money is over (the size beside it is one account's). */
  accounts: number
  beforeFees: boolean
  r: R100 | null
  outcome: Outcome | null
  /** Which way the card's edge is coloured: by the outcome, a run by its money. Null: no result. */
  tone: 'gain' | 'loss' | 'flat' | null
  starred: boolean
  /** A run's trades as he counted them: "4 trades", "3 to 5 trades"; null when he gave no count. */
  runCount: string | null
  runTally: { wins: number; losses: number; flats: number } | null
  words: string
  confluences: Array<{ id: string; label: string }>
  fromWords: boolean
}

function runCountOf(data: EntryData): string | null {
  const { tradeCountMin: low, tradeCountMax: high } = data
  if (low === null && high === null) return null
  const from = low ?? high!
  const to = high ?? low!
  return from === to ? `${from} ${from === 1 ? 'trade' : 'trades'}` : `${from} to ${to} trades`
}

/**
 * True for a trade the day reader made from a write-up: no file brought it, and it was made at
 * the very moment one of the day's write-ups was placed (plan.ts stamps both with the same now).
 */
export function madeFromWords(data: Pick<EntryData, 'kind' | 'imported' | 'loggedAt'>, dayRecord: Pick<Entry, 'data'> | null): boolean {
  if (data.kind !== 'trade' || data.imported) return false
  return (dayRecord?.data.dayNotes?.writeUps ?? []).some((writeUp) => writeUp.at === data.loggedAt)
}

export function cardOf(entry: Entry, number: number | null, ctx: QueryContext, dayRecord: Pick<Entry, 'data'> | null = null): TradeCard {
  const data = asSaid(entry.data)
  const kind = data.kind === 'run' ? 'run' : 'trade'
  const net = netOf(entry, ctx)
  const aside = inNoFigure(data)
  const cents = !aside && net.known ? net.cents : null
  const outcome = aside ? null : outcomeOf(data, ctx)
  const tone: TradeCard['tone'] = aside
    ? null
    : outcome !== null
      ? outcome === 'win'
        ? 'gain'
        : outcome === 'loss'
          ? 'loss'
          : 'flat'
      : cents !== null
        ? cents > 0
          ? 'gain'
          : cents < 0
            ? 'loss'
            : 'flat'
        : null
  // A run's winners and losers are its result: none while it is only said ("took 4-5 trades in the hour, 3 winners 1 loser").
  const counted = kind === 'run' && !isSaidOnly(data) && (data.winners !== null || data.losers !== null)
  return {
    id: entry.id,
    number,
    kind,
    missed: data.missed,
    saidOnly: isSaidOnly(data),
    startMin: realStartMin(data),
    endMin: realEndMin(data),
    direction: kind === 'run' ? null : data.direction,
    contracts: data.contracts,
    instrument: data.instrument,
    entryPrice: kind === 'run' ? null : data.entryPrice,
    exitPrice: kind === 'run' ? null : data.exitPrice,
    // A trade only said (typed, or told to Q) has no result yet: its points are its result.
    points: kind === 'run' || isSaidOnly(data) ? null : pointsOf(data),
    cents,
    accounts: cents !== null ? net.accountResults : 0,
    beforeFees: cents !== null && net.beforeFees,
    r: tradeR(entry, ctx),
    outcome,
    tone,
    starred: data.starredAt != null,
    runCount: kind === 'run' ? runCountOf(data) : null,
    runTally: counted ? { wins: data.winners ?? 0, losses: data.losers ?? 0, flats: data.breakevens ?? 0 } : null,
    words: data.rawText,
    confluences: data.confluences.map((item) => ({ id: item.id, label: labelOf('confluence', item.id, ctx) })),
    fromWords: madeFromWords(data, dayRecord)
  }
}

export interface AccountFigure {
  /** The account's id; 'unnamed' for accounts he only counted. */
  key: string
  name: string
  /** Null: traded there, and no money is known. */
  cents: Cents | null
  beforeFees: boolean
  trades: number
}

/**
 * The day's money on each account under the lens, in the order of his accounts list; accounts he
 * only counted ("on 3 evals") come last, together. An account is listed once it took a trade.
 */
export function accountFigures(trades: readonly Entry[], ctx: QueryContext): AccountFigure[] {
  const byKey = new Map<string, AccountFigure>()
  const { config, scope } = ctx
  for (const entry of trades) {
    const data = entry.data
    if (inNoFigure(data) || entry.deletedAt !== null) continue
    for (const leg of data.legs) {
      if (leg.status !== 'taken' || !inScope(leg, scope, config)) continue
      const key = leg.accountId ?? 'unnamed'
      let figure = byKey.get(key)
      if (!figure) {
        const count = legAccounts(leg)
        const name = leg.accountId !== null ? (config.accounts.find((account) => account.id === leg.accountId)?.name ?? 'An account') : count === 1 ? 'One account' : 'Other accounts'
        figure = { key, name, cents: null, beforeFees: false, trades: 0 }
        byKey.set(key, figure)
      } else if (key === 'unnamed') figure.name = 'Other accounts'
      figure.trades++
      const net = legNet(leg, data, config.profile)
      if (!net) continue
      figure.cents = (figure.cents ?? 0) + net.cents
      figure.beforeFees ||= net.beforeFees
    }
  }
  const order = new Map(config.accounts.map((account, index) => [account.id, index]))
  return [...byKey.values()].sort((a, b) => (order.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.key) ?? Number.MAX_SAFE_INTEGER))
}

/** How many accounts the day was traded on under the lens (counted ones included). */
export function accountsOfDay(trades: readonly Entry[], ctx: QueryContext): number {
  const named = new Set<string>()
  let counted = 0
  for (const entry of trades) {
    if (inNoFigure(entry.data)) continue
    let here = 0
    for (const leg of entry.data.legs) {
      if (leg.status !== 'taken' || !inScope(leg, ctx.scope, ctx.config)) continue
      if (leg.accountId !== null) named.add(leg.accountId)
      else here += legAccounts(leg)
    }
    // Accounts without a name cannot be told apart from trade to trade: the most seen on one trade.
    counted = Math.max(counted, here)
  }
  return named.size + counted
}

/** The ids of the day's trades he has not written about, in the order given (time order). */
export function withoutWords(trades: readonly Entry[]): string[] {
  return trades.filter((entry) => entry.data.rawText.trim() === '').map((entry) => entry.id)
}

/** True when some trade of the day has words. */
export function wordsOnDay(trades: readonly Entry[]): boolean {
  return trades.some((entry) => entry.data.rawText.trim() !== '')
}

/** True when there is nothing on the day: only then does its page say so. */
export function holdsNothing(trades: readonly Entry[], record: PageRecord): boolean {
  return trades.length === 0 && (record === null || isEmptyDay(record.data))
}

type PageRecord = Pick<Entry, 'data'> | null

/** The trades he took on the page, as the start of "Your trades are in Funded"; null when it has none. */
export function takenOn(trades: readonly Entry[]): string | null {
  const count = trades.filter((entry) => !entry.data.missed).length
  return count === 0 ? null : count === 1 ? 'Your trade is' : 'Your trades are'
}

/** True when the page has his plan for the day. */
export function planOn(record: PageRecord): boolean {
  return (record?.data.dayNotes?.morning ?? '').trim() !== ''
}

/** True when the page has his words about the day: those that belong to no trade, or a write-up as he typed it. */
export function toldOn(record: PageRecord): boolean {
  return (record?.data.rawText ?? '').trim() !== '' || (record?.data.dayNotes?.writeUps.length ?? 0) > 0
}

/** True when the page has a picture of the day's chart. */
export function chartOn(record: PageRecord): boolean {
  return (record?.data.shots ?? []).some((shot) => shot.role === 'chart')
}

/** The pictures of the page, as the start of "The day’s chart is in Eval"; null when it has none. */
export function picturesOn(record: PageRecord): string | null {
  const count = record?.data.shots.length ?? 0
  return chartOn(record) ? 'The day’s chart is' : count === 0 ? null : count === 1 ? 'Your picture is' : 'Your pictures are'
}

/**
 * The trading days before and after `day` that have anything: a live entry, a day record that is not
 * empty, or something in his notes (`written`). Null at either end.
 */
export function neighbourDays(day: DayKey, entries: readonly Entry[], days: Readonly<Record<DayKey, Entry>>, written: Iterable<DayKey> = []): { previous: DayKey | null; next: DayKey | null } {
  let previous: DayKey | null = null
  let next: DayKey | null = null
  const see = (other: DayKey): void => {
    if (other < day && (previous === null || other > previous)) previous = other
    if (other > day && (next === null || other < next)) next = other
  }
  for (const entry of entries) if (entry.deletedAt === null && !entry.data.draft && entry.data.kind !== 'day') see(entry.data.day)
  for (const record of Object.values(days)) if (!isEmptyDay(record.data)) see(record.data.day)
  for (const other of written) see(other)
  return { previous, next }
}

/** The old "several trades" entry of a day that can be split into its trades: the first run that has words. */
export function runToSplit(trades: readonly Entry[]): Entry | null {
  return trades.find((entry) => entry.data.kind === 'run' && entry.data.rawText.trim() !== '') ?? null
}

const tradesWord = (n: number): string => `${n} ${n === 1 ? 'trade' : 'trades'}`

export interface Answer {
  /** What happened, as one or two short sentences. */
  text: string
  /** Whether there is a step to take back. */
  undo: boolean
  tone: 'done' | 'quiet' | 'failed'
}

/**
 * The one line under the box (DAY.md 5.3.2), from the plan's counts. `hadFile`: the day already
 * had trades a file brought, so trades made from the words "were not in the file". With setups he
 * let go the line counts both: "2 trades, 1 you didn’t take."
 */
export function answerLine(result: { kind: 'placed'; counts: { onTrades: number; made: number; passed?: number; toDay: boolean }; hadFile: boolean } | { kind: 'already' } | { kind: 'failed' } | { kind: 'undone' }): Answer {
  if (result.kind === 'already') return { text: 'Those words are already on this day. Nothing changed.', undo: false, tone: 'quiet' }
  if (result.kind === 'failed') return { text: 'That could not be saved. Your words are still in the box.', undo: false, tone: 'failed' }
  if (result.kind === 'undone') return { text: 'Taken back. Your words are in the box again.', undo: false, tone: 'quiet' }
  const { onTrades, made, passed = 0, toDay } = result.counts
  if (onTrades === 0 && made === 0 && passed === 0) return { text: 'Kept with the day: nothing in it named a trade.', undo: true, tone: 'done' }
  const parts: string[] = []
  // "2 trades, 1 you didn’t take.": a setup he let go is counted beside the trades, never among them.
  if (passed > 0) {
    const setups = onTrades + made > 0 ? `${tradesWord(onTrades + made)}, ${passed}` : passed === 1 ? '1 setup' : `${passed} setups`
    parts.push(`${setups} you didn’t take.`)
    if (result.hadFile && made > 0) parts.push(`${tradesWord(made)} ${made === 1 ? 'was' : 'were'} not in the file.`)
  } else if (onTrades > 0) parts.push(`Your words are on ${tradesWord(onTrades)}.`)
  if (made > 0 && passed === 0) {
    const were = made === 1 ? 'was' : 'were'
    parts.push(result.hadFile ? `${tradesWord(made)} ${were} not in the file and ${were} made from your words.` : `${tradesWord(made)} ${were} made from your words.`)
  }
  if (toDay) parts.push('The rest is kept with the day.')
  const text = parts.join(' ')
  return { text: text.charAt(0).toUpperCase() + text.slice(1), undo: true, tone: 'done' }
}

/** The line after a run was split: how many trades its words became. */
export function splitLine(counts: { onTrades: number; made: number }): string {
  const parts: string[] = []
  if (counts.made > 0) parts.push(`Split into ${tradesWord(counts.made)}.`)
  if (counts.onTrades > 0) parts.push(`Its words are on ${tradesWord(counts.onTrades)}${counts.made > 0 ? ' more' : ''}.`)
  parts.push('The old entry is in the Trash.')
  return parts.join(' ')
}
