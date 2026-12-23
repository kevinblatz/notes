/**
 * Keeps the one-minute candles of every finished trading day, once and without a word, so that a day
 * can be drawn from them later: the feed itself forgets them within a month.
 *
 * - Most days cost no request: News holds the last eight days in memory while the app runs, and a
 *   day that is over is taken from there.
 * - A day that is not in there (the first start, or the PC was off for longer) is asked for, as far
 *   back as the feed goes: a week at a time, one request at a time, a few a day at most. The feed's
 *   "too many requests" is shared with News (bias.ts `minutesBetween`).
 * - Which contract: the one his file names for that day, else the one that was in front. The feed
 *   drops a contract soon after it expires, so for a day past the continuous name is asked next.
 *   A day is kept under the name it was asked by, and whether it is the right one is told by his own
 *   fills (shared/candles/fits.ts): when they do not lie in what is held, the file's own contract is
 *   asked for.
 * - A minute the feed left out is left out here.
 *
 * Nothing about him is in a request: an address names a contract and two moments.
 */
import type { Bar, MapSymbol } from '@shared/bias/types'
import { DAY_MS, HOUR_MS, MINUTE_MS, tradeDay } from '@shared/bias/clock'
import { continuousName, datedName, frontName, rootOfName } from '@shared/candles/contract'
import { ASK_SPAN_MS, daysInReach, FEED_BEHIND_MS, hoursOf, isOver, ofDay, type DayCandles } from '@shared/candles/day'
import { fillsOn, fits, type DayFills } from '@shared/candles/fits'
import type { InstrumentKey } from '@shared/risk'
import { contractRoot, instrumentOf } from '@shared/trades/import/products'
import type { Entry } from '@shared/trades/types'
import type { CandleRows } from './store/candles'

export interface Feed {
  minutes(symbol: MapSymbol): { bars: readonly Bar[]; at: number } | null
  minutesBetween(name: string, from: number, to: number): Promise<{ bars: Bar[] } | 'none' | 'later'>
}

export interface KeeperOptions {
  rows: CandleRows
  feed: Feed
  /** The journal's live entries, read again only when `stamp` says that one of them changed. */
  entries: () => readonly Entry[]
  stamp: () => string
  now: () => number
}

/** The markets News can hold one-minute bars of. */
const HELD: readonly MapSymbol[] = ['MES', 'MNQ']
/** What is asked for in a day, at most: a first start needs about half of it. */
const MOST_ASKS = 12
/** After an answer that said nothing. */
const LATER_MS = 10 * MINUTE_MS
/** "Nothing under that name" is asked once more after this long: a source can have a bad hour. */
const AGAIN_MS = 20 * HOUR_MS
/** Today's own contract, while his fills do not lie in what News holds. */
const TODAY_EVERY_MS = 30 * MINUTE_MS

interface Ask {
  name: string
  days: string[]
}

/** What the keeper has to know of his journal. */
interface Journal {
  stamp: string
  /** The trades his files brought, by the trading day they were opened on. */
  byDay: Map<string, Entry[]>
  /** The market he trades: the one of his latest trade out of a file. */
  home: InstrumentKey
}

export class CandleKeeper {
  private busy: Promise<void> | null = null
  private waitUntil = 0
  private asks: number[] = []
  private read: Journal | null = null
  /** Counts what was written. With the rest of what a turn goes by it says whether there is anything new to look at. */
  private written = 0
  private settled = ''
  private readonly taken = new Map<MapSymbol, string>()
  /** A day that is not over, of a contract News does not hold. */
  private today: (DayCandles & { at: number }) | null = null

  constructor(private readonly options: KeeperOptions) {}

  /** One turn: keep what is over, and ask for one thing that is missing. Never throws. */
  tick(): Promise<void> {
    this.busy ??= this.turn()
      .catch(() => {
        // The notes file is held by another program, or the app is closing: the next turn finds the same work.
      })
      .finally(() => {
        this.busy = null
      })
    return this.busy
  }

  /** What there is of a trading day, kept or still in memory: a dated contract before the continuous name. */
  day(day: string): DayCandles[] {
    const found = new Map(this.options.rows.of(day).map((item) => [item.symbol, item]))
    const offer = (item: DayCandles): void => {
      if (item.candles.length > (found.get(item.symbol)?.candles.length ?? 0)) found.set(item.symbol, item)
    }
    for (const symbol of HELD) offer({ day, symbol: continuousName(symbol), candles: ofDay(this.options.feed.minutes(symbol)?.bars ?? [], day) })
    if (this.today?.day === day) offer({ day, symbol: this.today.symbol, candles: this.today.candles })
    return [...found.values()].sort((a, b) => Number(a.symbol.endsWith('=F')) - Number(b.symbol.endsWith('=F')) || (a.symbol < b.symbol ? -1 : 1))
  }

  private async turn(): Promise<void> {
    const now = this.options.now()
    // Until News has had its eight days, nobody knows what is missing.
    if (!HELD.some((symbol) => this.options.feed.minutes(symbol))) return
    const days = daysInReach(now)
    if (days.length === 0) return
    this.keepHeld(days, now)
    if (now < this.waitUntil && this.waitUntil - now <= LATER_MS) return
    this.asks = this.asks.filter((at) => at <= now && now - at < DAY_MS)
    if (this.asks.length >= MOST_ASKS) return
    const state = [this.options.stamp(), this.written, days[days.length - 1], Math.floor(now / (5 * MINUTE_MS))].join('|')
    if (state === this.settled) return
    const ask = this.missing(days, now) ?? this.missingToday(now)
    if (!ask) {
      this.settled = state
      return
    }
    this.asks.push(now)
    await this.fetch(ask, now)
  }

  private journal(): Journal {
    const stamp = this.options.stamp()
    if (this.read?.stamp === stamp) return this.read
    const byDay = new Map<string, Entry[]>()
    let home: InstrumentKey = 'MES'
    let latest = 0
    for (const entry of this.options.entries()) {
      const mark = entry.data.imported
      if (!mark) continue
      const day = tradeDay(mark.tIn)
      const there = byDay.get(day)
      if (there) there.push(entry)
      else byDay.set(day, [entry])
      const root = instrumentOf(contractRoot(mark.contract))
      if (root !== null && mark.tIn > latest) [home, latest] = [root, mark.tIn]
    }
    return (this.read = { stamp, byDay, home })
  }

  /** The markets a day is wanted of: those his file has fills in, else the one he trades. */
  private wanted(day: string): Array<Pick<DayFills, 'root' | 'contracts'> & { of: DayFills | null }> {
    const { byDay, home } = this.journal()
    const traded = fillsOn(byDay.get(day) ?? [], day)
    return traded.length > 0 ? traded.map((of) => ({ root: of.root, contracts: of.contracts, of })) : [{ root: home, contracts: [], of: null }]
  }

  /** The days that are over, out of what News holds. A day it holds only the end of is not one. */
  private keepHeld(days: readonly string[], now: number): void {
    const { rows, feed } = this.options
    const { stamp } = this.journal()
    const kept = rows.held(days[0]!)
    for (const symbol of HELD) {
      const held = feed.minutes(symbol)
      const state = [held?.at, stamp, days[days.length - 1]].join('|')
      if (!held || this.taken.get(symbol) === state) continue
      const name = continuousName(symbol)
      for (const day of days) {
        // The last answer has to be from after the end of the day, or it may not hold all of it.
        if (held.bars[0]!.t > hoursOf(day)!.open || !isOver(day, held.at) || !this.wanted(day).some((want) => want.root === symbol)) continue
        const candles = ofDay(held.bars, day)
        if (candles.length > (kept.get(day)?.get(name)?.minutes ?? 0) && rows.keep(day, name, candles, now)) this.written++
      }
      this.taken.set(symbol, state)
    }
  }

  /** The first days with nothing that will do, oldest first (they are the next to be gone), and the name to ask them by. */
  private missing(days: readonly string[], now: number): Ask | null {
    const kept = this.options.rows.held(days[0]!)
    let ask: Ask | null = null
    for (const day of days) {
      if (ask && hoursOf(day)!.stop - hoursOf(ask.days[0]!)!.open > ASK_SPAN_MS) break
      for (const want of this.wanted(day)) {
        const name = this.nameToAsk(day, want, kept.get(day), now)
        if (name === null || (ask && ask.name !== name)) continue
        ask ??= { name, days: [] }
        if (!ask.days.includes(day)) ask.days.push(day)
      }
    }
    return ask
  }

  private nameToAsk(day: string, { root, contracts, of }: { root: InstrumentKey; contracts: readonly string[]; of: DayFills | null }, kept: ReadonlyMap<string, { minutes: number; at: number }> | undefined, now: number): string | null {
    const held = [...(kept ?? [])].filter(([name, row]) => row.minutes > 0 && rootOfName(name) === root)
    if (held.length > 0 && (of === null || this.options.rows.of(day).some((item) => rootOfName(item.symbol) === root && fits(item.candles, of)))) return null
    const dated = contracts.map((contract) => datedName(contract, day)).filter((name) => name !== null)
    for (const name of [...(dated.length > 0 ? dated : [frontName(root, day)]), continuousName(root)]) {
      const row = kept?.get(name)
      if (!row || (row.minutes === 0 && now - row.at >= AGAIN_MS)) return name
    }
    return null
  }

  /** Today, once the feed has caught up with his last fill and the fills do not lie in what News holds: the contract his file names. */
  private missingToday(now: number): Ask | null {
    const day = tradeDay(now)
    if (!hoursOf(day) || isOver(day, now)) return null
    const traded = fillsOn(this.journal().byDay.get(day) ?? [], day)
    if (traded.length === 0 || Math.max(...traded.flatMap((of) => of.fills.map((fill) => fill.to))) + FEED_BEHIND_MS > now) return null
    const there = this.day(day)
    for (const of of traded) {
      if (there.some((item) => rootOfName(item.symbol) === of.root && fits(item.candles, of))) continue
      const name = of.contracts.map((contract) => datedName(contract, day)).find((item) => item !== null)
      if (!name || (this.today?.symbol === name && this.today.day === day && now - this.today.at < TODAY_EVERY_MS)) continue
      return { name, days: [day] }
    }
    return null
  }

  private async fetch({ name, days }: Ask, now: number): Promise<void> {
    const from = hoursOf(days[0]!)!.open
    const to = Math.min(hoursOf(days[days.length - 1]!)!.stop, now)
    const got = await this.options.feed.minutesBetween(name, from, to)
    if (got === 'later') {
      this.waitUntil = now + LATER_MS
      return
    }
    const bars = got === 'none' ? [] : got.bars
    for (const day of days) {
      const candles = ofDay(bars, day)
      if (!isOver(day, now)) this.today = { day, symbol: name, candles, at: now }
      else if (this.options.rows.keep(day, name, candles, now)) this.written++
    }
  }
}
