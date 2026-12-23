/**
 * What the answers have in common: the trades a question leaves in, and the small sentences an answer is made
 * of, so a count, an amount and a day read alike in every one.
 *
 *   chosen(ask, of)       the trades of a question, its "last 5" too, and how many the journal leaves open
 *   scopeFor(ask, of)     what was counted, in words: it heads every answer with a figure in it
 *   outside, partly       days his journal does not have, or only in part
 *   figuresOf(of, rows)   wins and money of some trades, in the money of the whole answer (`moneyIn`)
 *   wonWords, sumWords    "6 of 10 won", with the rate and its range from 30 on · "+$479", "+$479 in Eval"
 *   dayWords, clockWords  "today", "Tuesday" this last week, "Nov 5" · "8:47"
 *   tradeWords            "Tuesday’s 9:24 long", "the 8:44 MNQ short on Nov 5"
 */
import { dayName } from '@shared/timeWindow'
import { BOOK_NAME } from '@shared/trades/book'
import { addDays, weekdayOf } from '@shared/trades/time'
import type { Book, DayKey } from '@shared/trades/types'
import { capital, onlySoFar } from '../findings/level'
import { chooseBasis, evenWords, moneyOf, totals, valueText, type Basis, type Totals } from '../insights/model'
import { enough, rate } from '../sample'
import type { Of } from './of'
import { scopeOf, tagName } from './scope'
import { pick, type Idea, type Passed, type Picked, type Taken } from './trades'
import { FILTER_SLOTS, isSet, type Ask, type Filters } from './types'
import type { Days } from './when'

export type { NoteLine, Of } from './of'

// ---------------------------------------------------------------- the trades of a question

export const lastOf = <T>(rows: readonly T[], last: number | null): T[] => (last === null ? [...rows] : last < 0 ? rows.slice(0, -last) : rows.slice(-last))
export function chosen(ask: Ask, of: Of, over: Partial<Filters> = {}): Picked<Taken> {
  // "How many of my last 20 were longs": those 20 first, then what he asks of them.
  if (ask.last !== null && ask.among) return pick(lastOf(pick(of.taken, ask.among, of.usual).rows, ask.last), { ...ask, ...over }, of.usual)
  const { rows, open } = pick(of.taken, { ...ask, ...over }, of.usual)
  return { rows: lastOf(rows, ask.last), open }
}
/** The setups he let go that fit the question: what only a trade has (how it went, its size) leaves none out. */
export const letGo = (ask: Ask, of: Of): Passed[] => pick(of.passed, { ...ask, taken: null, order: null, nth: null, onward: null, outcome: null, size: null, sleep: null, ended: null, held: null }, of.usual).rows

/** "last 5 longs after 10", "this week", "5m 0.79 trades": '' when nothing is left out. */
export function scopeFor(ask: Ask, of: Of, filters: Partial<Filters> = ask): string {
  if (ask.last === null) return scopeOf(filters, of.config).replace(/^(?:on|in) (?=[A-Z0-9])(?!Eval|Funded)/, '')
  const n = Math.abs(ask.last)
  const those = `${ask.last < 0 ? 'first' : 'last'} ${n === 1 ? '' : `${n} `}${scopeOf(ask.among ?? filters, of.config, true)}`
  const rest = ask.among ? scopeOf(askedOf(ask, filters), of.config) : ''
  return rest ? `${those}, ${rest}` : those
}
/** What he asks of his last ones, without what they are of. */
export function askedOf(ask: Ask, filters: Partial<Filters> = ask): Partial<Filters> {
  const own = ask.among ?? {}
  return Object.fromEntries(FILTER_SLOTS.flatMap((slot): Array<[string, unknown]> => {
    const want = filters[slot]
    if (!isSet(want)) return []
    if (Array.isArray(want)) return [[slot, want.filter((id) => !(own[slot] as string[] | undefined)?.includes(id as string))]]
    return JSON.stringify(own[slot]) === JSON.stringify(want) ? [] : [[slot, want]]
  }))
}

/** Before his first file there is nothing to count, and what he told Q waits for it. */
export const notYet = (of: Of): string => (of.told.length ? `Nothing from your file yet. You told me about ${count(of.told.length, 'trade')}, and I count ${of.told.length === 1 ? 'it' : 'them'} once that file is in.` : 'There’s no trade in your journal yet.')
/** Days his journal does not have: still to come, or before its first. */
export function outside(days: Days | null, of: Of): string {
  if (of.starts === null) return notYet(of)
  if (!days) return ''
  if (days.from > of.today) return `${capital(days.label)} isn’t here yet.`
  return days.to < of.starts ? `I don’t have ${days.label}. Your journal starts ${dateOf(of.starts, of.today)}.` : ''
}
const TH = ['th', 'st', 'nd', 'rd']
/** "I only have it from the 9th.": a stretch that began before his journal did. */
export function partly(days: Days | null, of: Of): string {
  if (!days || !of.starts || days.from >= of.starts || days.to < of.starts || days.from === days.to) return ''
  const day = Number(of.starts.slice(8))
  const same = days.from.slice(0, 7) === of.starts.slice(0, 7) && days.to.slice(0, 7) === of.starts.slice(0, 7)
  return `I only have it from ${same ? `the ${day}${(day % 100 > 10 && day % 100 < 14 ? '' : TH[day % 10]) || 'th'}` : dateOf(of.starts, of.today)}.`
}
/** What he wrote on one trade himself: its setup, or the mistakes and moods he tagged. Q has no reason of its own. */
export function writtenOn(rows: readonly Taken[], what: Ask['also'], { config }: Of): string {
  const names = (list: ReadonlyArray<{ id: string; name: string }>, ids: readonly string[]): string[] => ids.map((id) => list.find((item) => item.id === id)?.name.trim() ?? id)
  const it = rows.length === 1 ? 'it' : 'them'
  if (what === 'setup') {
    const tags = [...new Set(rows.flatMap((row) => row.tags))].map((id) => tagName(id, config))
    return tags.length ? `You wrote ${listed(tags)} on ${it}.` : `You wrote no setup on ${it}.`
  }
  if (what !== 'why') return ''
  const tagged = [...new Set(rows.flatMap((row) => [...names(config.mistakes, row.mistakes), ...names(config.states, row.states)]))]
  return tagged.length ? `You tagged ${it} ${listed(tagged)}.` : `You tagged no mistake on ${it}.`
}
/** What the journal does not say of the ones left out: "25 more have no setup written." */
const NOT_WRITTEN: Partial<Record<keyof Filters, string>> = {
  clock: 'no entry time', side: 'no side', market: 'no market', without: 'no setup written', tags: 'no chart written', tf: 'no chart written', order: 'no clear place in the day', outcome: 'no result',
  size: 'no size', sleep: 'no sleep written', ended: 'no stop or target', held: 'no time out'
}
export const leftOpen = (open: Picked<Taken>['open']): string => {
  const [first] = [...open].sort((a, b) => b.n - a.n)
  const lacks = first && NOT_WRITTEN[first.slot]
  return lacks ? `${first.n} more ${first.n === 1 ? 'has' : 'have'} ${lacks}.` : ''
}
/** The same of every one of them: "Your 56 longs have no stop or target, so I can’t say." */
export function allOpen(open: Picked<Taken>['open'], n: number, things: string): string {
  const [first] = open
  const lacks = open.length === 1 && first!.n === n && NOT_WRITTEN[first!.slot]
  return lacks ? `Your ${things} ${n === 1 ? 'has' : 'have'} ${lacks}, so I can’t say.` : ''
}
/** He asks about a way of trading, not only about some days: a few trades say little of it. */
export const ofAWay = (ask: Partial<Filters>): boolean => (Object.keys(ask) as Array<keyof Filters>).some((slot) => WAYS.has(slot) && isSet(ask[slot]))
const WAYS: ReadonlySet<keyof Filters> = new Set<keyof Filters>(['clock', 'weekday', 'market', 'side', 'tags', 'without', 'tf', 'state', 'mistake', 'order', 'size', 'sleep', 'ended', 'held', 'but'])

// ---------------------------------------------------------------- money and wins

/** The money one answer speaks: dollars after fees or before them, or R; and whose, when both calendars have trades. */
export interface Money {
  basis: Basis
  book: Book | undefined
}
export function moneyIn(of: Of, rows: readonly Taken[], basis?: Basis): Money {
  const seen = rows.map((row) => row.seen).reverse()
  const by = basis ?? chooseBasis(of.journal, seen)
  return { basis: by, book: moneyOf(seen, by) }
}
export interface Figures {
  n: number
  t: Totals
  money: Money
}
export const figuresOf = (of: Of, rows: readonly Taken[], money: Money = moneyIn(of, rows)): Figures => ({ n: rows.length, t: totals(rows.map((row) => row.seen), money.basis, money.book), money })
/** What one trade made in the money of the answer; null when it is not known, or in the other calendar's. */
export const made = (row: Taken, { basis, book }: Money): number | null => (book !== undefined && row.seen.of !== book ? null : row.seen[basis])

/** "+$479"; "+$479 in Eval" when both calendars have trades, "before fees" when the fees are not known. */
export function amountWords(cents: number | null, { basis, book }: Money): string {
  if (cents === null) return ''
  return valueText(cents, basis) + (basis === 'gross' ? ' before fees' : '') + (book ? ` in ${BOOK_NAME[book]}` : '')
}
export const sumWords = ({ t, money }: Figures): string => amountWords(t.total, money) + (t.total !== null && t.measured < t.n ? ` on ${t.measured}` : '')
/** "+$479 on 7 trades", and "+$479 on 5 of 7 trades" when the money of the others is not known. */
export const sumOnTrades = (figures: Figures, n: number): string => {
  const { t, money } = figures
  return t.total !== null && t.measured < t.n ? `${amountWords(t.total, money)} on ${t.measured} of ${count(n, 'trade')}` : `${sumWords(figures) || wonWords(figures)} on ${count(n, 'trade')}`
}
/** "4 of 7 won, 1 BE", "32 of 46 won (70%, range 55–81%), 10 BE": out of those won or lost, as Stats counts them, the breakevens beside. */
export function wonWords({ t }: Figures): string {
  if (t.known === 0) return 'no results yet'
  if (t.decided === 0) return evenWords(t.flats)
  return `${t.wins} of ${t.decided} won${enough(t.decided) ? ` (${rate(t.wins, t.decided)})` : ''}${t.flats > 0 ? `, ${t.flats} BE` : ''}`
}
/** "6 of 10 won, +$479"; the money first when that is what he asks for. */
export const resultWords = (figures: Figures, moneyFirst = false): string => (moneyFirst ? [sumWords(figures), wonWords(figures)] : [wonWords(figures), sumWords(figures)]).filter(Boolean).join(', ')
/** What one trade did: "made $86", "lost $55", "came out even"; '' when it is not known. */
export function didWords(row: Taken, money: Money): string {
  const cents = made(row, money)
  if (cents === null) return row.outcome === 'win' ? 'won' : row.outcome === 'loss' ? 'lost' : row.outcome === 'breakeven' ? 'came out even' : ''
  if (cents === 0) return 'came out even'
  return `${cents > 0 ? 'made' : 'lost'} ${amountWords(Math.abs(cents), money).replace(/^\+/, '')}`
}
/** The one caution a small group carries. */
export const fewWords = (n: number): string => (n > 1 && !enough(n) ? onlySoFar(n) : '')

// ---------------------------------------------------------------- sentences

/** Sentences to one text: empty ones leave no gap. */
export const say = (...sentences: Array<string | false | null | undefined>): string => sentences.filter(Boolean).join(' ')
/** "Shorts after 10: 0 of 6 won"; with no scope, the words alone. */
export const under = (scope: string, words: string): string => (scope ? `${capital(scope)}: ${words}` : capital(words))
export const listed = (items: readonly string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
export const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
const SPELLED = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
/** A count that starts a sentence: "Four", "13". */
export const spelled = (n: number): string => SPELLED[n] ?? String(n)

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
/** "Nov 5"; with the year when it is not today's. */
export const dateOf = (day: DayKey, today: DayKey): string => dayName(day).replace(/^\S+ /, '') + (day.slice(0, 4) === today.slice(0, 4) ? '' : `, ${day.slice(0, 4)}`)
/** By its name in the last week, else by its date. */
export function dayWords(day: DayKey, today: DayKey): string {
  if (day === today) return 'today'
  if (day === addDays(today, -1)) return 'yesterday'
  return day < today && day > addDays(today, -7) ? WEEKDAYS[weekdayOf(day)]! : dateOf(day, today)
}
/** "today", "on Tuesday", "on Nov 5". */
export const onDay = (day: DayKey, today: DayKey): string => dayWords(day, today).replace(/^(?=[A-Z])/, 'on ')
export const clockWords = (minute: number | null): string => (minute === null ? '' : `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2, '0')}`)
export { capital }

/** One trade by its time and side; `withDay`: with its day too, when that is not what he asked about. */
export function tradeWords(trade: Pick<Idea, 'day' | 'minute' | 'side' | 'symbol'>, of: Of, withDay = true): string {
  const noun = 'why' in trade ? 'setup' : 'trade'
  const several = new Set(of.taken.map((row) => row.symbol).filter(Boolean)).size > 1
  const what = [clockWords(trade.minute), several ? trade.symbol : null, trade.side ?? noun].filter(Boolean).join(' ')
  const day = dayWords(trade.day, of.today)
  // Neither its time nor its side: "a setup", as nothing tells which.
  if (trade.minute === null && trade.side === null) return withDay ? `a ${what} ${/^(?:today|yesterday)$/.test(day) ? day : `on ${day}`}` : `a ${what}`
  if (!withDay) return `the ${what}`
  return /\d/.test(day) ? `the ${what} on ${day}` : `${day}’s ${what}`
}
