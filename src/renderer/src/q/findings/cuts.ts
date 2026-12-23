/**
 * The fixed list of cuts: every way Q splits his trades in two to see whether one part does better
 * (level.ts weighs them). Fixed in advance, so that luck can be reckoned with: a search over
 * anything at all always finds something.
 *
 *   ownCuts(limits)          his own limits, and going straight back in after a loss: a short list of its own
 *   searchCuts(rows, names)  everything else, 60 at most: side, market, hours, weekdays, place in the day,
 *                            sleep, a plan, the calendar, and the setups he writes most, alone, with a side
 *                            and in pairs. Chosen by how often they occur, never by how they went
 *   sidesOf(cut, rows)       which side of a cut each trade is on
 *
 * Cuts Q never makes, because they lie:
 *   - the last trade of the day: he stops because of how it went;
 *   - busy days against quiet ones: a losing day makes him trade more;
 *   - time held against the result: the stop ends the losers fast;
 *   - a mistake or a mood he tagged: the tag was written knowing the result;
 *   - setups he passed on, in money: nothing was filled;
 *   - the best day or hour picked and scored on the same trades: it always looks good.
 *
 * A setup is weighed only among the trades he wrote one on: a trade with nothing written may well
 * have had it. A change to what a cut means is a new version of it (docs/Q.md keeps the list): what
 * Q found under the old meaning says nothing of the new one.
 */
import { QUICK_REENTRY_MIN } from '@shared/trades/query'
import type { ClockMinutes, DayKey } from '@shared/trades/types'
import type { Row } from './table'

/** What a cut is about, for "which setup is my best" (level.ts `rank`). */
export type Kind = 'setup' | 'clock' | 'weekday' | 'side' | 'market' | 'order' | 'calendar' | 'day' | 'size'

export interface Cut {
  /** What it cuts by, in ids and numbers: "after:600", "tag:sweep". Never a word he wrote. */
  id: string
  version: number
  /** One of his own limits. */
  own: boolean
  kind: Kind
  /** The two sides, as they stand inside a sentence. */
  a: string
  b: string
  /** true: in it; false: on the other side; null: not known, or not a trade this cut is about. */
  side: (row: Row) => boolean | null
  /** The setups it rests on: words he wrote, most of them after the trade. */
  tags?: readonly string[]
  /** The other side is a thing by itself ("shorts", "before 10"), not only the rest: it can be the best one. */
  pair?: true
  /** It compares markets, so results are ranked across them (luck.ts). */
  across?: true
  /** The day he set the limit; null when that is not known. Missing: it was always there. */
  since?: DayKey | null
}

/** His own limits, on the Chicago clock. Each is a cut only when he has set it. */
export interface Limits {
  /** Trades a day. */
  max?: number
  /** Done by this minute of the day. */
  cutoff?: ClockMinutes
  /** Not before this minute of the day. */
  start?: ClockMinutes
  /** Done after this many losses in a row. */
  losses?: number
  /** The day each was set, when it is known: a limit picked by looking at his trades is confirmed only by later ones. */
  since?: Partial<Record<'max' | 'cutoff' | 'start' | 'losses', DayKey>>
}

/** The session opens at 5 PM: an evening trade is early in its trading day, neither past a morning cutoff nor "before 9". */
const EVENING: ClockMinutes = 17 * 60
/** At least this much more on each account is a bigger size. */
const BIGGER = 1.5

/** "8:30", "10", "1:40": the clock as he says it. */
export function clockName(minute: ClockMinutes): string {
  const hour = Math.floor(minute / 60)
  const past = minute % 60
  return `${hour % 12 === 0 ? 12 : hour % 12}${past ? `:${String(past).padStart(2, '0')}` : ''}`
}

export function ownCuts(limits: Limits): Cut[] {
  const { max, cutoff, start, losses } = limits
  const cuts: Cut[] = []
  const own = (which: keyof NonNullable<Limits['since']>, cut: Omit<Cut, 'version' | 'own' | 'pair' | 'since'>): void => {
    cuts.push({ ...cut, version: 1, own: true, pair: true, since: limits.since?.[which] ?? null })
  }
  if (max) own('max', { id: `past:${max}`, kind: 'order', a: max === 1 ? 'past your first trade' : `past your ${max}`, b: max === 1 ? 'your first trade' : `your first ${max}`, side: (row) => (row.nth === null ? null : row.nth > max) })
  // Hours that run through the evening have no cutoff a trading day could be cut by.
  if (cutoff && cutoff < EVENING && cutoff > (start ?? 0)) own('cutoff', { id: `after:${cutoff}`, kind: 'clock', a: `after ${clockName(cutoff)}`, b: `before ${clockName(cutoff)}`, side: (row) => (row.minute === null || row.minute >= EVENING ? null : row.minute >= cutoff) })
  if (start && start < EVENING) own('start', { id: `before:${start}`, kind: 'clock', a: `before ${clockName(start)}`, b: `from ${clockName(start)} on`, side: (row) => (row.minute === null || row.minute >= EVENING ? null : row.minute < start) })
  if (losses) own('losses', { id: `losses:${losses}`, kind: 'order', a: losses === 1 ? 'after a loss' : `after ${losses} losses in a row`, b: 'your other later trades', side: (row) => (row.nth === null || row.nth <= losses || row.lost === null ? null : row.lost >= losses) })
  const afterLoss = (row: Row): Row | null => (row.prev?.outcome === 'loss' ? row.prev : null)
  cuts.push(
    { id: `back:${QUICK_REENTRY_MIN}`, version: 1, own: true, kind: 'order', a: `going back in within ${QUICK_REENTRY_MIN} minutes of a loss`, b: 'waiting longer after a loss', side: (row) => (afterLoss(row) && row.gapMin !== null ? row.gapMin < QUICK_REENTRY_MIN : null) },
    {
      id: 'bigger:1',
      version: 1,
      own: true,
      kind: 'size',
      a: 'sizing up after a loss',
      b: 'not sizing up after a loss',
      side: (row) => {
        const before = afterLoss(row)
        return !before || row.sizeEach === null || before.sizeEach === null || row.market === null || row.market !== before.market ? null : row.sizeEach >= before.sizeEach * BIGGER
      }
    }
  )
  return cuts
}

/** The search list is never longer: more ways to look are more ways to be fooled. */
export const LIST_MAX = 60
const SETUPS = 12
const PAIRS = 6
/** Short sleep: this many hours or less. */
export const SHORT_SLEEP = 5
const WEEKDAYS = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays']

/** The most frequent first, ties by id, so the list never depends on the order the trades came in. */
const byCount = (counts: ReadonlyMap<string, number>): string[] => [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([key]) => key)
const count = (counts: Map<string, number>, key: string): void => void counts.set(key, (counts.get(key) ?? 0) + 1)

export function searchCuts(rows: readonly Row[], names: ReadonlyMap<string, string>): Cut[] {
  const cuts: Cut[] = []
  const add = (kind: Kind, id: string, a: string, b: string, side: Cut['side'], extra: Pick<Cut, 'tags' | 'pair' | 'across'> = {}): void => {
    cuts.push({ id, version: 1, own: false, kind, a, b, side, ...extra })
  }
  add('side', 'side:long', 'longs', 'shorts', (row) => (row.side === null ? null : row.side === 'long'), { pair: true })

  const markets = new Map<string, number>()
  const symbols = new Map<string, Map<string, number>>()
  for (const row of rows) {
    if (row.market === null) continue
    count(markets, row.market)
    if (!symbols.has(row.market)) symbols.set(row.market, new Map())
    if (row.seen.symbol) count(symbols.get(row.market)!, row.seen.symbol)
  }
  const traded = byCount(markets)
  /** A market by what he trades of it: "MES", "MES/ES". */
  const nameOf = (market: string): string => byCount(symbols.get(market)!).join('/') || market
  // Of two markets one cut says it all.
  if (traded.length === 2) add('market', `market:${traded[0]}`, nameOf(traded[0]!), nameOf(traded[1]!), (row) => (row.market === null ? null : row.market === traded[0]), { across: true, pair: true })
  else if (traded.length > 2) for (const market of traded.slice(0, 4)) add('market', `market:${market}`, nameOf(market), 'your other markets', (row) => (row.market === null ? null : row.market === market), { across: true })

  const hours = (id: string, a: string, b: string, from: ClockMinutes, to: ClockMinutes): void => add('clock', id, a, b, (row) => (row.minute === null || row.minute >= EVENING ? null : row.minute >= from && row.minute < to))
  hours('clock:0-540', 'before 9', 'from 9 on', 0, 540)
  hours('clock:540-600', '9 to 10', 'other hours', 540, 600)
  hours('clock:600-660', '10 to 11', 'other hours', 600, 660)
  hours('clock:660-1020', 'after 11', 'before 11', 660, EVENING)
  WEEKDAYS.forEach((name, i) => add('weekday', `weekday:${i + 1}`, name, 'other days', (row) => row.weekday === i + 1))

  const place = (id: string, a: string, b: string, is: (nth: number) => boolean): void => add('order', id, a, b, (row) => (row.nth === null ? null : is(row.nth)))
  place('nth:1', 'the first trade of the day', 'later ones', (nth) => nth === 1)
  place('nth:2', 'the second trade of the day', 'the others', (nth) => nth === 2)
  place('nth:3+', 'trades after the second', 'the first two', (nth) => nth >= 3)
  add('order', 'lost:1', 'after a loss', 'after a win', (row) => (row.prev?.outcome === 'loss' ? true : row.prev?.outcome === 'win' ? false : null), { pair: true })
  add('day', 'sleep:5', `${SHORT_SLEEP} hours of sleep or less`, 'more sleep', (row) => (row.sleep === null ? null : row.sleep <= SHORT_SLEEP))
  add('day', 'plan', 'a plan before the open', 'no plan before the open', (row) => row.plan)
  add('calendar', 'book:eval', 'Eval', 'Funded', (row) => (row.books === 'both' ? null : row.books === 'eval'), { pair: true })

  const named = rows.filter((row) => row.tags.length > 0)
  const written = new Map<string, number>()
  const together = new Map<string, number>()
  for (const row of named) {
    const tags = [...row.tags].sort()
    for (const [i, tag] of tags.entries()) {
      count(written, tag)
      for (const other of tags.slice(i + 1)) count(together, `${tag}+${other}`)
    }
  }
  const most = byCount(written).slice(0, SETUPS)
  const callIt = (tag: string): string => names.get(tag) ?? tag
  const OTHERS = 'the others you wrote up'
  /** Among the trades he wrote a setup on: this one, and the rest of them. */
  const setup = (id: string, a: string, tags: readonly string[], is: (row: Row) => boolean): void => add('setup', id, a, OTHERS, (row) => (row.tags.length === 0 ? null : is(row)), { tags })
  for (const tag of most) setup(`tag:${tag}`, callIt(tag), [tag], (row) => row.tags.includes(tag))
  for (const pair of byCount(together).slice(0, PAIRS)) {
    const [one, two] = pair.split('+') as [string, string]
    setup(`tags:${pair}`, `${callIt(one)} + ${callIt(two)}`, [one, two], (row) => row.tags.includes(one) && row.tags.includes(two))
  }
  for (const tag of most)
    for (const side of ['long', 'short'] as const) setup(`tag:${tag}:${side}`, `${callIt(tag)} ${side}s`, [tag], (row) => row.tags.includes(tag) && row.side === side)
  return cuts.slice(0, LIST_MAX)
}

/** Each trade's side of a cut, for luck.ts: 1 in it, 0 on the other side, -1 left out. */
export function sidesOf(cut: Pick<Cut, 'side'>, rows: readonly Row[]): Int8Array {
  const sides = new Int8Array(rows.length)
  for (let i = 0; i < rows.length; i++) {
    const side = cut.side(rows[i]!)
    sides[i] = side === null ? -1 : side ? 1 : 0
  }
  return sides
}
