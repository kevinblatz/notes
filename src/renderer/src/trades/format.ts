/**
 * How the Trades tab writes numbers, times and days. One place, so every view agrees.
 *
 * Results always carry a sign and use the true minus (U+2212); money shows cents only when
 * there are some; nothing here invents a value: an unknown one is null and the caller draws
 * nothing. With the lens on R, `money` and `result` give no dollar figure at all.
 *
 * CONTRACT for the views (stage B): use these, never toFixed or toLocaleString of your own.
 *
 * For the day rebuild (DAY.md 5): `toneOf` (which way a figure is coloured), `shortTally` ("2 W 1 L",
 * the one way wins and losses are written), `dayLine` (a day's trades with it), `rShare` ("4 of 8
 * trades have R"), `heldFor` (how long a trade was held), `pts` (points
 * with their unit), `tradeName` and `tradeTitle` (a trade in one line), `zoneName` (a clock by
 * its city).
 */
import { JOINED_MINUS, MINUS } from '@shared/trades/minus'
import { dayLabel, partOfR, realStartMin, type Summary } from '@shared/trades/query'
import { moneyText, rText } from '@shared/trades/similar'
import { addDays, weekdayOf } from '@shared/trades/time'
import type { AccountKind, Cents, ClockMinutes, DayKey, Dimension, EntryData, Hundredths, JournalConfig, Lens, Period, R100, Scope } from '@shared/trades/types'

export { MINUS }

export type Unit = Lens['unit']

const grouped = (whole: string): string => whole.replace(/\B(?=(\d{3})+$)/g, ',')

/** Hundredths as a plain number: "6104.25", "21684", "0.5". No sign, no grouping. */
function plain(value: number): string {
  const text = (Math.abs(value) / 100).toFixed(2)
  return text.replace(/\.?0+$/, '')
}

const signOf = (value: number): string => (value > 0 ? '+' : value < 0 ? MINUS : '')

/**
 * A result in whole dollars, for a cell too narrow for cents: rounded half away from zero, so
 * "+$1,017.50" reads "+$1,018" and "−$0.50" reads "−$1". Only zero reads "$0": a result under
 * 50¢ still reads "+$1" / "−$1", never a zero that is not one. The exact `money` figure stays
 * in the cell's name and title.
 */
export function wholeMoney(cents: Cents): string {
  if (cents === 0) return '$0'
  const dollars = Math.max(1, Math.round(Math.abs(cents) / 100))
  return `${signOf(cents)}$${grouped(String(dollars))}`
}

/** A result in dollars: "+$480", "−$1,250.50", "$0". Null when the lens hides dollars. */
export function money(cents: Cents, unit: Unit = 'money'): string | null {
  return unit === 'r' ? null : moneyText(cents)
}

/** An amount that is not a result (an account's size, a risk): "$50,000", "$150.50". */
export function amount(cents: Cents): string {
  const [whole, fraction] = (Math.abs(cents) / 100).toFixed(cents % 100 === 0 ? 0 : 2).split('.')
  return `${cents < 0 ? JOINED_MINUS : ''}$${grouped(whole!)}${fraction ? `.${fraction}` : ''}`
}

/** A result in R: "+2.3R", "−1R", "0R". */
export function r(value: R100): string {
  return rText(value)
}

/** An R he typed or said himself, as he gave it: "+2.25R". */
export function rGiven(value: R100): string {
  return `${signOf(value)}${plain(value)}R`
}

/** An average in R, always with its one decimal: "+1.0R" under "+1.5R". */
export function rAverage(value: number): string {
  const tenths = Math.round(Math.abs(value) / 10)
  return `${tenths === 0 ? '' : signOf(value)}${(tenths / 10).toFixed(1)}R`
}

/** "4 of 8 trades have R": said beside every R that is added up over only a part of the trades; null when all of them have one, or none. */
export function rShare(summary: Pick<Summary, 'rTrades' | 'trades'>): string | null {
  return partOfR(summary) ? `${summary.rTrades} of ${summary.trades} trades have R` : null
}

/** A planned reward to risk: "2.5R" (no sign: it is not a result). */
export function rr(value: R100): string {
  return `${plain(value)}R`
}

/** A price as his chart prints it, always with its two decimals: "7171.50", "7185.00". */
export function price(value: Hundredths): string {
  return `${value < 0 ? MINUS : ''}${(Math.abs(value) / 100).toFixed(2)}`
}

/** A result in points: "+16", "−4.25", "0". */
export function points(value: Hundredths): string {
  return `${signOf(value)}${plain(value)}`
}

/** A distance in points (a stop): "10", "4.25". */
export function distance(value: Hundredths): string {
  return plain(value)
}

/** A time on the journal's clock: "9:42", "14:05". */
export function clock(minutes: ClockMinutes): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** "9:30–11:00" (an en dash, as ranges are written). */
export function clockRange(start: ClockMinutes, end: ClockMinutes): string {
  return `${clock(start)}–${clock(end)}`
}

/** "Thu Nov 19"; with the year when it is not today's. */
export function day(key: DayKey, today?: DayKey): string {
  return dayLabel(key, today)
}

/** "Today", "Yesterday" (the trading day before), else "Thu Nov 19". */
export function dayNear(key: DayKey, today: DayKey): string {
  if (key === today) return 'Today'
  // The trading day before a Monday is the Friday.
  const before = addDays(today, weekdayOf(today) === 1 ? -3 : -1)
  return key === before ? 'Yesterday' : dayLabel(key, today)
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const

/** "Thursday, November 19" (a page heading); with the year when it is not today's. */
export function dayLong(key: DayKey, today?: DayKey): string {
  const text = `${WEEKDAYS[weekdayOf(key)]}, ${MONTHS[Number(key.slice(5, 7)) - 1] ?? ''} ${Number(key.slice(8, 10))}`
  return today !== undefined && today.slice(0, 4) !== key.slice(0, 4) ? `${text}, ${key.slice(0, 4)}` : text
}

/** 'YYYY-MM' as "November 2026". */
export function month(key: string): string {
  return `${MONTHS[Number(key.slice(5, 7)) - 1] ?? ''} ${key.slice(0, 4)}`
}

/** "1 entry", "23 entries". */
export function count(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/**
 * The one figure a row shows for an entry's result, in the lens's unit: money when known (R
 * otherwise, so a trade with only an R still shows something), or R alone when dollars are hidden.
 * Null when there is nothing to show.
 */
export function result(net: { cents: Cents; known: boolean } | null, rValue: R100 | null, unit: Unit, pointsMade: Hundredths | null = null): string | null {
  if (unit === 'money' && net?.known) return moneyText(net.cents)
  return rValue !== null ? rText(rValue) : unit === 'r' && pointsMade !== null ? pts(pointsMade) : null
}

const KIND_ONE: Record<AccountKind, string> = { evaluation: 'eval', funded: 'funded account', personal: 'personal account', sim: 'sim account' }
const KIND_MANY: Record<AccountKind, string> = { evaluation: 'evals', funded: 'funded accounts', personal: 'personal accounts', sim: 'sim accounts' }

/** "eval" / "evals": how an account kind is said in a sentence. */
export function kindWord(kind: AccountKind, n = 1): string {
  return n === 1 ? KIND_ONE[kind] : KIND_MANY[kind]
}

/** The label of the lens's Accounts button: "All accounts", "Evals", "Apex", a group's or an account's name, "3 accounts". */
export function scopeLabel(scope: Scope, config: Pick<JournalConfig, 'accounts' | 'groups'>): string {
  if (scope.type === 'all') return 'All accounts'
  if (scope.type === 'kind') return KIND_MANY[scope.kind].replace(/^./, (first) => first.toUpperCase())
  if (scope.type === 'firm') return scope.firm
  if (scope.type === 'group') return config.groups.find((group) => group.id === scope.groupId)?.name ?? 'A group'
  if (scope.accountIds.length === 1) return config.accounts.find((account) => account.id === scope.accountIds[0])?.name ?? '1 account'
  return count(scope.accountIds.length, 'account', 'accounts')
}

/** The label of the lens's Period button: "All time", "Today", "This week", "Nov 3 – Nov 14". */
export function periodLabel(period: Period, today: DayKey): string {
  switch (period.type) {
    case 'all':
      return 'All time'
    case 'today':
      return 'Today'
    case 'week':
      return 'This week'
    case 'month':
      return 'This month'
    case 'last-month':
      return 'Last month'
    case 'year':
      return 'This year'
    case 'range': {
      const short = (key: DayKey): string => dayLabel(key, today).replace(/^\w+ /, '')
      return period.from === period.to ? short(period.from) : `${short(period.from)} – ${short(period.to)}`
    }
  }
}

const DIMENSION_NAMES: Record<Dimension, string> = {
  starred: 'Starred',
  name: 'Name',
  day: 'Day',
  week: 'Week',
  month: 'Month',
  weekday: 'Weekday',
  hour: 'Hour',
  setup: 'Setup',
  confluence: 'Confluence',
  timeframe: 'Timeframe',
  session: 'Session',
  killzone: 'Killzone',
  account: 'Account',
  market: 'Market',
  instrument: 'Contract',
  direction: 'Direction',
  bias: 'Bias',
  outcome: 'Result',
  mark: 'Up or down',
  plan: 'Plan',
  rule: 'Rule',
  state: 'Mind',
  mistake: 'Mistake',
  kind: 'Kind',
  reviewed: 'Looked at',
  tell: 'Tell',
  pictures: 'Pictures',
  noted: 'Notes'
}

/** What a dimension is called on a filter chip, in "Group: …" and in "+ Filter". */
export function dimensionName(dim: Dimension): string {
  return DIMENSION_NAMES[dim]
}

// ---------------------------------------------------------------- the day rebuild (DAY.md 5)

/** Which way a figure is coloured: by its sign, and zero in ink. */
export type Tone = 'gain' | 'loss' | 'flat'

export function toneOf(value: number): Tone {
  return value > 0 ? 'gain' : value < 0 ? 'loss' : 'flat'
}

/** The same for an R, by what is written: an R that reads "0R" has no colour. */
export function toneOfR(value: number): Tone {
  return rText(value) === '0R' ? 'flat' : toneOf(value)
}

/**
 * How the R of a list of trades is coloured. Only an R that is the whole result has a colour: one
 * added up over a part of the trades (`rShare` says of how many) and one that says the opposite of
 * the money (unequal sizes) would make a day look the way it did not go.
 */
export function rToneOf(summary: Pick<Summary, 'r' | 'rTrades' | 'trades' | 'net' | 'netEntries'>): Tone {
  if (partOfR(summary) || (summary.netEntries > 0 && summary.r * summary.net <= 0)) return 'flat'
  return toneOfR(summary.r)
}

/** Whether a list's money is before fees: all of it, 'some' of it, or none. */
export function beforeFeesOf(summary: Pick<Summary, 'beforeFees' | 'afterFees'>): boolean | 'some' {
  return summary.beforeFees && summary.afterFees ? 'some' : summary.beforeFees
}

/** What a list of trades made, as text for a name that is read out: "+$1,880", "+2.6R"; null when there is none. */
export function figureText(summary: Pick<Summary, 'net' | 'netEntries' | 'r' | 'rTrades'>, unit: Unit): string | null {
  if (unit === 'money') return summary.netEntries > 0 ? moneyText(summary.net) : null
  return summary.rTrades > 0 ? rText(summary.r) : null
}

/**
 * A result in dollars in its three parts, for a figure drawn large (ui/Money.tsx): the sign
 * ('+', '−' or '' for zero), the dollars ("$1,250") and the cents (".50", or '' when there are
 * none). The three joined are `money(cents)`, less what holds its minus to the dollars: a figure
 * drawn in parts never breaks (`.money`, trades.css).
 */
export function moneyParts(cents: Cents): { sign: string; whole: string; fraction: string } {
  const match = /^([+−]?)\u2060?(\$[\d,]+)(\.\d+)?$/.exec(moneyText(cents))
  return match ? { sign: match[1]!, whole: match[2]!, fraction: match[3] ?? '' } : { sign: '', whole: moneyText(cents), fraction: '' }
}

/**
 * A day's (or any set's) trades by how they went. `trades` is the ones he took, which a file
 * confirmed, with or without a result: a setup he did not take is an observation, and a trade only
 * said (typed, or told to Q) is his words, so neither is a trade here: they are counted beside it.
 * Words with no trade in them ("felt tired today") are no trade of any kind, and are counted
 * nowhere: they are on the day's page and in the Log with his other words.
 */
export interface Tally {
  trades: number
  wins: number
  losses: number
  flats: number
  /** Setups he saw and did not take: not among `trades`, and in no figure. */
  missed?: number
  /** Trades only said (typed, or told to Q), no file has confirmed them: not among `trades`, and in no figure. */
  said?: number
  /** With the lens on R, when only a part of the trades has one: "4 of 8 trades have R", which says how many there are too. */
  share?: string
}

/** The tally of a `summarize` result (query.ts): the trades he took, then what was not taken and what was only said. */
export function tallyOf(summary: Pick<Summary, 'trades' | 'wins' | 'losses' | 'breakevens'> & Partial<Pick<Summary, 'missed' | 'said' | 'rTrades'>>, unit: Unit = 'money'): Tally {
  const missed = summary.missed ?? 0
  const said = summary.said ?? 0
  const share = unit === 'r' ? rShare({ rTrades: summary.rTrades ?? 0, trades: summary.trades }) : null
  return {
    trades: summary.trades,
    wins: summary.wins,
    losses: summary.losses,
    flats: summary.breakevens,
    ...(missed > 0 ? { missed } : {}),
    ...(said > 0 ? { said } : {}),
    ...(share !== null ? { share } : {})
  }
}

/** What is counted beside the trades, in this order: "1 not taken", "1 said only". */
function besideTrades(missed: number, said: number): string[] {
  return [missed > 0 ? `${missed} not taken` : '', said > 0 ? `${said} said only` : ''].filter(Boolean)
}

/** The parts of `tradesLine`: "3 trades" ('' when there is nothing taken but there is something beside; with the lens on R "2 of 3 trades have R" when that is so), and what is counted beside it. */
export function tradesParts(summary: Pick<Summary, 'trades' | 'missed' | 'said' | 'rTrades'>, unit: Unit = 'money'): { trades: string; beside: string[] } {
  const { trades } = summary
  const beside = besideTrades(summary.missed, summary.said)
  const share = unit === 'r' ? rShare(summary) : null
  return { trades: share ?? (trades > 0 || beside.length === 0 ? count(trades, 'trade', 'trades') : ''), beside }
}

/**
 * "3 trades", and beside them the setups he did not take and the trades only said: "3 trades · 1
 * not taken · 1 said only" ("1 said only" when there is nothing else). Neither is a trade here: a
 * missed setup is an observation, and a trade only said (typed, or told to Q) waits for a file to
 * confirm it. Words with no trade in them are counted nowhere ("felt tired today" alone: "0 trades").
 */
export function tradesLine(summary: Pick<Summary, 'trades' | 'missed' | 'said' | 'rTrades'>, unit: Unit = 'money'): string {
  const { trades, beside } = tradesParts(summary, unit)
  return [trades, ...beside].filter(Boolean).join(' · ')
}

/** The short count of a narrow place (a calendar cell): the trades, or "1 said only" or "1 not taken" when a day has nothing but those. */
export function tradesShort(summary: Pick<Summary, 'trades' | 'missed' | 'said'>): string {
  const { trades } = summary
  if (trades > 0) return count(trades, 'trade', 'trades')
  if (summary.said > 0) return `${summary.said} said only`
  return summary.missed > 0 ? `${summary.missed} not taken` : count(trades, 'trade', 'trades')
}

/** "11 trades · 6 W 4 L 1 BE · 1 not taken · 1 said only": a part with nothing in it is left out. */
export function dayLine(tally: Tally): string {
  const beside = besideTrades(tally.missed ?? 0, tally.said ?? 0)
  const trades = tally.share ?? (tally.trades > 0 || beside.length === 0 ? count(tally.trades, 'trade', 'trades') : '')
  return [trades, shortTally(tally), ...beside].filter(Boolean).join(' · ')
}

/** `dayLine` as it is read out: "11 trades, 6 wins, 4 losses, 1 breakeven, 1 not taken". */
export function daySaid(tally: Tally): string {
  const beside = besideTrades(tally.missed ?? 0, tally.said ?? 0)
  // A day with nothing taken says just what it has ("1 said only", "1 not taken").
  const parts = tally.trades > 0 || beside.length === 0 ? [tally.share ?? count(tally.trades, 'trade', 'trades')] : []
  if (tally.wins > 0) parts.push(count(tally.wins, 'win', 'wins'))
  if (tally.losses > 0) parts.push(count(tally.losses, 'loss', 'losses'))
  if (tally.flats > 0) parts.push(count(tally.flats, 'breakeven', 'breakevens'))
  return [...parts, ...beside].join(', ')
}

/**
 * "6 W 4 L 1 BE": the one way wins, losses and breakevens are written, in every view. Only the
 * parts there are ("2 W", "1 BE"); '' when there is no result to count.
 */
export function shortTally(tally: { wins: number; losses: number; flats?: number; breakevens?: number }): string {
  const part = (n: number, mark: string): string => (n > 0 ? `${n.toLocaleString('en-US')} ${mark}` : '')
  return [part(tally.wins, 'W'), part(tally.losses, 'L'), part(tally.flats ?? tally.breakevens ?? 0, 'BE')].filter(Boolean).join(' ')
}

/** How long a trade was held: "52s", "11 min", "1 h 5 min", "2 h". Null when the two moments do not give a length. */
export function heldFor(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return null
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`
}

/** A result in points with its unit: "+16 pts", "−4.25 pts", "+1 pt", "0 pts". */
export function pts(value: Hundredths): string {
  return `${points(value)} ${Math.abs(value) === 100 ? 'pt' : 'pts'}`
}

/**
 * A trade in one line, from its facts: "MES long at 9:38", "Long at 9:38", "MES short", "Run of
 * trades at 9:30", "Trade". Only a time he gave (or a file did) is said.
 */
export function tradeName(data: Pick<EntryData, 'kind' | 'instrument' | 'direction' | 'entryMin' | 'exitMin' | 'windowStartMin' | 'windowEndMin' | 'origins'>): string {
  const start = realStartMin(data as EntryData)
  const at = start === null ? '' : ` at ${clock(start)}`
  if (data.kind === 'run') return `${data.instrument ? `${data.instrument} run` : 'Run'} of trades${at}`
  const what = [data.instrument, data.direction].filter(Boolean).join(' ')
  const text = `${what === '' ? 'Trade' : what}${at}`
  return text.replace(/^./, (first) => first.toUpperCase())
}

/** His own name for the trade when he gave one, else `tradeName`. */
export function tradeTitle(data: Parameters<typeof tradeName>[0] & Pick<EntryData, 'label'>): string {
  return data.label && data.label.trim() !== '' ? data.label : tradeName(data)
}

/** A clock by its city, as he would say it: "America/New_York" is "New York", "America/Chicago" is "Chicago". */
export function zoneName(zone: string): string {
  const last = zone.split('/').pop() ?? zone
  return last.replace(/_/g, ' ')
}
