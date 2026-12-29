/**
 * Answers made of his trades: how some of them went, what stands out among them, two sides of something, the
 * one that cost the most, averages, counts, how long he holds and at what size.
 *
 * Each says what it counted (say.ts `scopeFor`) and gives its numbers in one or two sentences. What is better
 * is only ever said by findings/level.ts: here two sides stand beside each other, with one caution at most.
 */
import { CT } from '@shared/bias/clock'
import { BOOK_NAME, otherBook } from '@shared/trades/book'
import { pointsOf } from '@shared/trades/math'
import { addDays, momentOf, monthKey, mondayOf, weekdayOf } from '@shared/trades/time'
import type { DayKey } from '@shared/trades/types'
import { clockName, SHORT_SLEEP } from '../findings/cuts'
import { bestWas, callsAt, caution, leader, one, tooClose, verdict, worstWas, type Finding } from '../findings/level'
import { evenWords, valueText } from '../insights/model'
import { countOf, enough } from '../sample'
import { groupsBy, KIND, slotOf, type Group } from './groups'
import {
  allOpen, amountWords, askedOf, capital, chosen, count, dateOf, dayWords, didWords, fewWords, figuresOf, leftOpen, letGo, listed, made, moneyIn, noneOn, notesTell, notYet, ofAWay, onDay, outside, partly, resultWords, say, scopeFor, spelled, sumWords, times, tradeWords, under, wonWords, writtenOn,
  type Figures, type Money, type Of
} from './say'
import { limitRule } from './limits'
import { aTag, scopeOf, sideOf, thingsOf } from './scope'
import { pick, type Taken } from './trades'
import { EMPTY, FILTER_SLOTS, isSet, type Answer, type Ask, type Filters } from './types'
import type { Days } from './when'

const answer = (...sentences: Array<string | false | null | undefined>): Answer => ({ text: say(...sentences) })
const daysOf = (rows: readonly Taken[]): number => new Set(rows.map((row) => row.day)).size
const byIds = (ids: readonly string[], of: Of): Taken[] => {
  const has = new Set(ids)
  return of.taken.filter((row) => has.has(row.id))
}
const isDay = (ask: Partial<Filters>): boolean => !!ask.days && ask.days.from === ask.days.to
const slotsIn = (filters: Partial<Filters>): Array<keyof Filters> => FILTER_SLOTS.filter((slot) => isSet(filters[slot]) && slot !== 'nth' && slot !== 'onward' && slot !== 'taken')

// ---------------------------------------------------------------- nothing there

/** What a slot leaves in, as it stands behind "none of them": "on Fridays", "after 10", "with a sweep". */
function missing(slot: keyof Filters, ask: Ask, of: Of): string {
  if (slot === 'side') return ask.side!
  if (slot === 'market') return `on ${ask.market}`
  if (slot === 'tf') return `on the ${ask.tf}`
  if (slot === 'tags') return `with ${listed(ask.tags.map((id) => aTag(id, of.config)))}`
  // "That won", "that hit your stop": none of them did.
  return scopeOf({ [slot]: ask[slot], ...(slot === 'order' ? { nth: ask.nth, onward: ask.onward } : {}) }, of.config).replace(/^trades (?:that )?/, '')
}
/** He asked what goes against it all the same: he may have passed on some, or the last one was before those days. */
const DROPS: ReadonlyArray<keyof Filters> = ['without', 'tf', 'side', 'market', 'order', 'weekday', 'clock', 'state', 'mistake', 'outcome', 'ended', 'held', 'size', 'sleep', 'but', 'tags']

/** No trade fits: which part of it there is none of, never a figure of something else. */
export function none(ask: Ask, of: Of): Answer {
  const passes = letGo(ask, of).length
  const passed = passes > 0 && `You passed on ${passes}.`
  if (of.starts === null || !of.taken.length) {
    const told = notesTell(ask.days, of)
    if (ask.days?.part) return answer(`No trade in your journal ${scopeOf({ days: ask.days }, of.config)}.`)
    return answer(told && isDay(ask) ? noneOn(ask.days!.from, of) : notYet(of, told), told, passed)
  }
  const since = `since ${dateOf(of.starts, of.today)}`
  if (ask.book && !of.taken.some((row) => row.books === 'both' || row.books === ask.book)) return answer(`Nothing in ${BOOK_NAME[ask.book]} yet.`, of.taken.length > 0 && `Every trade I have is on ${BOOK_NAME[otherBook(ask.book)]}.`)
  // "Last night" and "this morning" are one thing he named, its day and its hours.
  const part = ask.days?.part && ask.clock?.label === '' ? ask.days : null
  const slots = slotsIn(ask).filter((slot) => slot !== 'clock' || !part)
  if (part && slots.length === 1) return answer(`No trades ${scopeOf({ days: part }, of.config)}.`, passed)
  const { open } = chosen(ask, of)
  // "How many of my last 20 were longs": none of those.
  if (ask.last !== null && ask.among) {
    const { rows } = chosen({ ...ask, ...EMPTY, ...ask.among }, of)
    const those = scopeFor(ask, of, ask.among)
    if (rows.length) return answer(allOpen(open, rows.length, those) || under(those, `no ${scopeOf(askedOf(ask), of.config, true)}.`), open.length > 0 && !allOpen(open, rows.length, those) && leftOpen(open))
  }
  // Never written on any trade, and that is all Q can say of it.
  const unseen = ask.tags.filter((id) => !of.taken.some((row) => row.tags.includes(id)))
  if (unseen.length) return answer('None that you wrote down.', `No trade ${since} names ${listed(unseen.map((id) => aTag(id, of.config)))}.`, passes > 0 && `You passed on ${passes}${ask.days ? ` ${scopeOf({ days: ask.days }, of.config)}` : ''}.`)
  if (slots.length === 1 && ask.days) {
    if (!isDay(ask)) return answer(`No trades ${scopeOf({ days: ask.days }, of.config)}.`, passed, partly(ask.days, of))
    const { from: day } = ask.days
    const [from, to] = spanOf(ask.days.label === 'today' ? (ask.days.written ?? day) : day)
    const noted = notesTell(ask.days, of)
    if (noted) return answer(noneOn(day, of), noted, passed)
    const wrote = of.lines(from, to).length
    const told = of.told.filter((entry) => entry.data.day === day).length
    return answer(`Nothing in your file for ${day === of.today ? 'today' : ask.days.label}${wrote || told || passes ? '' : ', and no notes'}.`, told > 0 && `You told me about ${count(told, 'trade')}.`, passed, wrote > 0 && `You wrote ${count(wrote, 'line')} ${ask.days.label === 'today' ? 'today' : 'that day'}.`)
  }
  const some = (slot: keyof Filters): Taken[] => pick(of.taken, { ...ask, [slot]: EMPTY[slot], ...(slot === 'order' ? { nth: null, onward: null } : {}) }, of.usual).rows
  const days = slots.includes('days') && some('days')
  // "None yesterday" is only so when he took none at all that day.
  if (days && days.length) return answer(chosen({ ...ask, ...EMPTY, days: ask.days, book: ask.book, last: null }, of).rows.length ? `No ${scopeOf(ask, of.config, true)}.` : `None ${scopeOf({ days: ask.days }, of.config)}.`, `The last one was ${onDay(days.at(-1)!.day, of)}.`, passed)
  for (const slot of slots.length > 1 ? DROPS : []) {
    const rest = slots.includes(slot) ? some(slot) : []
    if (!rest.length) continue
    const things = scopeOf({ ...ask, [slot]: EMPTY[slot] }, of.config, true)
    if (slot === 'without') return answer('None.', open.length ? leftOpen(open) : rest.length === 1 ? `Your one ${things.replace(/\b(trade|long|short)s\b/, '$1')} had ${listed(ask.without.map((id) => aTag(id, of.config)))}.` : `All ${rest.length} of your ${things} ${ask.without.join() === 'sweep' ? 'came after a sweep' : `had ${listed(ask.without.map((id) => aTag(id, of.config)))}`}.`, passed)
    const kept = { ...ask, [slot]: EMPTY[slot], ...(slot === 'order' ? { nth: null, onward: null } : {}) }
    // Not one of them says it: Q cannot tell, which is not "none".
    const cannot = allOpen(open, rest.length, thingsOf(rest.length, kept, of.config))
    if (cannot) return answer(cannot, passed)
    return answer('None.', `You have ${thingsOf(rest.length, kept, of.config)}, ${rest.length === 1 ? 'but not one' : 'none of them'} ${missing(slot, ask, of)}.`, leftOpen(open), passed)
  }
  // The span he named is what he asked for; without one, it is all there is.
  return answer(`No ${scopeOf(ask, of.config, true)}${part ? '' : ` ${since}`}.`, leftOpen(open), passed)
}
/** One day from midnight to midnight, Chicago. */
export const spanOf = (from: DayKey, to: DayKey = from): [number, number] => [atMidnight(from), atMidnight(addDays(to, 1))]
const atMidnight = (day: DayKey): number => momentOf(day, 0, CT)
/** A minute of a date as the clock on the wall has it: 8 PM on Tuesday is Tuesday's, though a trade of then is Wednesday's. Below 0 it is the evening before, from 1440 on the night after. */
export function onDate(day: DayKey, minutes: number): number {
  const date = addDays(day, Math.floor(minutes / 1440))
  const minute = ((minutes % 1440) + 1440) % 1440
  return momentOf(minute >= 17 * 60 ? addDays(date, 1) : date, minute, CT)
}

// ---------------------------------------------------------------- how some of them went

/** What stands on the other side of a loss, a win, and a day that is up. */
const TURNED: Partial<Record<NonNullable<Filters['order']>, readonly [NonNullable<Filters['order']>, string]>> = { afterLoss: ['afterWin', 'after a win'], afterWin: ['afterLoss', 'after a loss'], whenUp: ['whenDown', 'while down'], whenDown: ['whenUp', 'while up'] }
/** The other half of it, when his question has one: after a win beside after a loss, the rest beside a mistake. */
function besideIt(ask: Ask, of: Of, rows: readonly Taken[], money: Money): string {
  const turned = ask.order && !ask.nth ? TURNED[ask.order] : undefined
  if (turned) {
    const other = chosen(ask, of, { order: turned[0] }).rows
    return other.length ? `${capital(turned[1])}: ${resultWords(figuresOf(of, other, money))}.` : ''
  }
  if (slotsIn(ask).length !== 1 || !(ask.mistake || ask.state)) return ''
  const mine = new Set(rows.map((row) => row.id))
  const rest = figuresOf(of, of.taken.filter((row) => !mine.has(row.id)), money)
  return rest.t.total === null ? '' : `The other ${rest.n}: ${sumWords(rest)}.`
}
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
/** A mistake or a mood that came on one weekday only. */
function sameWeekday(ask: Ask, rows: readonly Taken[]): string {
  if (!(ask.mistake || ask.state) || ask.weekday !== null || rows.length < 3 || daysOf(rows) < 2) return ''
  const days = new Set(rows.map((row) => weekdayOf(row.day)))
  return days.size === 1 ? `All ${rows.length} on ${WEEKDAYS[[...days][0]!]}.` : ''
}

/** "How much": the fees, the points, the R of them. */
function sumOf(ask: Ask, rows: readonly Taken[], of: Of): string {
  if (ask.measure === 'fees') {
    const { book } = moneyIn(of, rows, 'net')
    const paid = rows.filter((row) => (book === undefined || row.seen.of === book) && typeof row.seen.fees === 'number')
    if (!paid.length) return 'I don’t have the fees on these.'
    const cents = paid.reduce((sum, row) => sum + row.seen.fees!, 0)
    return `${valueText(-Math.abs(cents), 'net')} in fees on ${countOf(paid.length, rows.length)}${book ? ` in ${BOOK_NAME[book]}` : ''}.`
  }
  if (ask.measure === 'points') {
    const known = rows.map((row) => (row.entry ? pointsOf(row.entry.data) : null)).filter((points): points is number => points !== null)
    if (!known.length) return 'I don’t have the prices of these.'
    const sum = known.reduce((all, points) => all + points, 0)
    return `${sum > 0 ? '+' : sum < 0 ? '−' : ''}${String(Math.abs(sum) / 100)} points on ${known.length === rows.length ? count(rows.length, 'trade') : countOf(known.length, rows.length)}.`
  }
  const inR = figuresOf(of, rows, moneyIn(of, rows, 'r'))
  if (inR.t.measured === 0) return 'I don’t know your stop on any of these, so there’s no R.'
  return say(`${valueText(inR.t.total, 'r')} on ${count(inR.t.measured, 'trade')}.`, inR.t.measured < rows.length && `The other ${rows.length - inR.t.measured} have no stop I know of.`)
}

/** He asks for the money, so it comes first. */
const MONEY = /\b(?:how much|pnl|profits?|money|dollars|bucks|net|gross|up|down|made?|making|earn(?:ed)?)\b/

export function record(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const { rows, open } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const scope = scopeFor(ask, of)
  if (ask.measure === 'fees' || ask.measure === 'points' || ask.measure === 'r') return answer(under(scope, sumOf(ask, rows, of)), partly(ask.days, of))
  const figures = figuresOf(of, rows, moneyIn(of, rows, ask.measure === 'gross' ? 'gross' : undefined))
  if (!scope && ask.measure !== 'rate') return whole(figures, of)
  const { known, decided } = figures.t
  if (rows.length === 1 && ask.measure === 'rate' && known) return { ...answer(under(scope, `${wonWords(figures)}: ${tradeWords(rows[0]!, of, !isDay(ask))}, ${sumWords(figures) || wonWords(figures)}.`), !isDay(ask) && 'One trade says nothing.', leftOpen(open)), counted: [rows[0]!.id] }
  const forMoney = ask.measure !== 'rate' && MONEY.test(ask.said)
  if (rows.length === 1) return { text: say(under(scope, `${isDay(ask) ? 'one' : 'once'}, ${tradeWords(rows[0]!, of, !isDay(ask))}, ${sumWords(figures) || wonWords(figures)}.`), !isDay(ask) && 'One trade says nothing.', leftOpen(open)), entry: rows[0]!.id }
  const few = ask.measure === 'rate' && !enough(decided) ? say('No rate yet.', fewWords(decided)) : ofAWay(ask) && !(ask.mistake || ask.state || isDay(ask)) ? fewWords(decided) : ''
  const beside = say(sameWeekday(ask, rows), besideIt(ask, of, rows, figures.money))
  // What was held to how long says nothing of holding: the stop ends the losers fast.
  const held = ask.held && ask.held.max !== null ? 'Your stop ends the losers fast, so this says little.' : ''
  return { ...answer(under(scope, `${resultWords(figures, forMoney)}.`), partly(ask.days, of), beside, held || (beside ? '' : few), leftOpen(open)), counted: rows.map((row) => row.id) }
}
/** All he has: "+$1,240 after fees since Nov 3, on 52 trades. +$86 of that is this week." */
function whole(figures: Figures, of: Of): Answer {
  const monday = mondayOf(of.today)
  const week = figuresOf(of, of.taken.filter((row) => row.day >= monday), figures.money)
  const after = figures.money.basis === 'net' ? ' after fees' : ''
  const sum = figures.t.total === null ? wonWords(figures) : amountWords(figures.t.total, { ...figures.money, book: undefined }) + after + (figures.money.book ? ` in ${BOOK_NAME[figures.money.book]}` : '')
  return answer(`${sum} since ${dateOf(of.starts!, of.today)}, on ${count(figures.n, 'trade')}.`, week.n > 0 && week.t.total !== null && `${valueText(week.t.total, week.money.basis)} of that is this week.`)
}

// ---------------------------------------------------------------- how many

const HOW_OFTEN = /\bhow (?:often|frequent(?:ly)?)\b/
const WITH_SETUP = /\b(?:were|was|are|is|had|have|with|on) (?:an? |my |actual |real |any )*(?:setups?|models?)$/
/** "How often do I trade MNQ": of all his trades, and on how many of his days. */
function often(ask: Ask, rows: readonly Taken[], of: Of): Answer {
  const all = chosen({ ...ask, ...EMPTY, days: ask.days, book: ask.book, last: null }, of).rows
  const [days, every] = [daysOf(rows), daysOf(all)]
  if (rows.length === all.length) return answer(under(scopeFor(ask, of), `about ${perSpan(rows.length / days)} a day, ${count(rows.length, 'trade')} on ${count(days, 'day')}.`))
  return answer(under(scopeFor(ask, of), `${rows.length} of ${count(all.length, 'trade')}, on ${days} of ${count(every, 'day')}.`))
}

export function counted(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  if (ask.doubts) return doubted(ask, of)
  const { rows, open } = chosen(ask, of)
  if (!rows.length && ask.unit === 'trade' && !(ask.outcome && chosen(ask, of, { outcome: null }).rows.length)) return none(ask, of)
  if (ask.unit !== 'trade') return spans(ask, of)
  if (ask.axis) return most(ask, rows, of)
  if (HOW_OFTEN.test(ask.said)) return often(ask, rows, of)
  const figures = figuresOf(of, rows)
  // "How many of my trades today were a setup": those he wrote one on.
  if (WITH_SETUP.test(ask.said) && !ask.tags.length && !ask.without.length) {
    const some = rows.filter((row) => row.tags.length > 0)
    return answer(under(scopeFor(ask, of), `${some.length} of ${count(rows.length, 'trade')} ${some.length === 1 ? 'has' : 'have'} a setup written.`))
  }
  // "How many losers today", "how many of my last 20 won": so many of so many.
  if (ask.outcome) {
    const over = chosen(ask, of, { outcome: null }).rows.filter((row) => row.outcome !== null)
    const flats = over.filter((row) => row.outcome === 'breakeven').length
    // Won and lost are out of those two alone, the breakevens beside; how many came out even is of them all.
    const decided = over.length - flats
    const said = ask.outcome === 'breakeven' ? `${rows.length} of ${over.length} came out even` : decided ? `${rows.length} of ${decided} ${ask.outcome === 'win' ? 'won' : 'lost'}${flats ? `, ${flats} BE` : ''}` : flats ? evenWords(flats) : 'no results yet'
    return { ...answer(under(scopeFor(ask, of, { ...ask, outcome: null }), `${said}${sumWords(figures) && rows.length > 0 && ask.outcome !== 'breakeven' ? `, ${sumWords(figures)} on ${rows.length === 1 ? 'that one' : 'those'}` : ''}.`), sameWeekday(ask, rows), partly(ask.days, of), leftOpen(open)), counted: rows.map((row) => row.id) }
  }
  const passes = ask.tags.length ? letGo(ask, of).length : 0
  const won = ask.outcome ? sumWords(figures) && `${sumWords(figures)} in all.` : `${figures.t.wins} won${sumWords(figures) ? `, ${sumWords(figures)} in all` : ''}.`
  if (ask.last !== null) return answer(under(lastFew(ask, of), ask.among ? `${thingsOf(rows.length, askedOf(ask), of.config)}.` : ''), won, leftOpen(open))
  return answer(`${capital(thingsOf(rows.length, ask, of.config))}${slotsIn(ask).length || !of.starts ? '' : ` since ${dateOf(of.starts, of.today)}`}.`, won, sameWeekday(ask, rows), partly(ask.days, of), leftOpen(open), passes > 0 && `You passed on ${passes}.`)
}
/** "Last 20 trades", "last 10 longs": what he asks of them is told behind it. */
const lastFew = (ask: Ask, of: Of): string => scopeFor(ask, of, ask.among ?? ask)
/** "You said 2, I took 3": what the file has, and what he only told Q. */
function doubted(ask: Ask, of: Of): Answer {
  const { rows } = chosen(ask, of, { side: null, tags: [], outcome: null })
  const day = ask.days ? ` for ${isDay(ask) ? dayWords(ask.days.from, of) : ask.days.label}` : ''
  const told = of.told.filter(({ data }) => !ask.days || (data.day >= ask.days.from && data.day <= ask.days.to))
  const head = `Your file has ${rows.length}${day}.`
  if (!told.length) return answer(head, 'If one is missing, it isn’t in the file you brought in.')
  const { data, id } = told.at(-1)!
  const price = (value: number | null): string => (value === null ? '' : String(value / 100))
  const from = [price(data.entryPrice), price(data.exitPrice)].filter(Boolean).join(' to ')
  const name = `the ${data.direction ?? 'trade'}${from ? `, ${from}` : ''}`
  return { text: say(head, told.length === 1 ? `You told me about one more, ${name}.` : `You told me about ${told.length} more, the last ${name}.`, `It isn’t in your file, so I don’t count it. If that file comes in, it counts.`), entry: id }
}
const UNITS = { day: (day: DayKey) => day, week: mondayOf, month: monthKey } as const
interface Span {
  key: string
  rows: Taken[]
  sum: number | null
}
function spansOf(unit: Exclude<Ask['unit'], 'trade'>, rows: readonly Taken[], of: Of, money: Money): Span[] {
  const groups = new Map<string, Taken[]>()
  for (const row of rows) groups.set(UNITS[unit](row.day), [...(groups.get(UNITS[unit](row.day)) ?? []), row])
  return [...groups].map(([key, own]) => ({ key, rows: own, sum: figuresOf(of, own, money).t.total }))
}
const spanName = (unit: Ask['unit'], key: string, of: Of): string => (unit === 'week' ? `the week of ${dateOf(key, of.today)}` : unit === 'month' ? new Date(`${key}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }) : dayWords(key, of))
/** "How many green days", "how many green days in my last 10". */
function spans(ask: Ask, of: Of): Answer {
  const unit = ask.unit as Exclude<Ask['unit'], 'trade'>
  // Of whole days: a day is green by all its trades, not by one.
  const all = chosen({ ...ask, last: null }, of, { outcome: null }).rows
  if (!all.length) return none({ ...ask, last: null, outcome: null }, of)
  const every = spansOf(unit, all, of, moneyIn(of, all))
  const groups = ask.last === null ? every : ask.last < 0 ? every.slice(0, -ask.last) : every.slice(-ask.last)
  const own = scopeOf({ ...ask, outcome: null }, of.config)
  const scope = ask.last !== null ? [`the ${ask.last < 0 ? 'first' : 'last'} ${groups.length === 1 ? unit : `${groups.length} ${unit}s`} you traded`, own].filter(Boolean).join(', ') : own || `since ${dateOf(of.starts!, of.today)}`
  const n = groups.reduce((sum, group) => sum + group.rows.length, 0)
  if (!ask.outcome) return answer(`${capital(count(groups.length, unit))} ${scope}, ${count(n, 'trade')}.`)
  const hits = groups.filter(({ sum }) => sum !== null && (ask.outcome === 'win' ? sum > 0 : ask.outcome === 'loss' ? sum < 0 : sum === 0)).length
  const which = ask.outcome === 'win' ? 'green' : ask.outcome === 'loss' ? 'red' : 'flat'
  if (!hits) return ask.last === null ? answer(`No ${which} ${unit} ${scope}.`, `You traded ${count(groups.length, unit)}.`) : answer(`No ${which} ${unit}, ${scope}.`)
  return answer(`${hits} ${which} ${hits === 1 ? unit : `${unit}s`} of ${groups.length}, ${scope}.`)
}
/** "Pnl by day this week": every day he traded in it, up to a week of them; of a longer stretch the last five. */
export function dayByDay(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const { rows } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const all = figuresOf(of, rows)
  const days = spansOf('day', rows, of, all.money)
  const shown = days.length > 7 ? days.slice(-5) : days
  const each = shown.map((day) => `${dayWords(day.key, of)} ${day.sum === null ? 'no result yet' : valueText(day.sum, all.money.basis)}`).join(', ')
  return answer(under(scopeFor(ask, of), `${sumWords(all)} on ${count(days.length, 'day')}.`), `${days.length > shown.length ? 'The last five: ' : ''}${days.length > shown.length ? each : capital(each)}.`, partly(ask.days, of))
}
/** "Which setup do I take most", "what mistakes do I make". */
function most(ask: Ask, rows: Taken[], of: Of): Answer {
  const groups = [...groupsBy(ask.axis!, rows, of)].sort((a, b) => b.rows.length - a.rows.length).slice(0, 3)
  if (!groups.length) return answer(ask.axis === 'mistake' || ask.axis === 'state' ? 'None tagged on these trades.' : 'Nothing written on these trades to tell by.')
  const money = moneyIn(of, rows)
  return answer(under(scopeFor(ask, of), `${listed(groups.map((group) => `${group.name} ${times(group.rows.length)} (${sumWords(figuresOf(of, group.rows, money)) || 'no results yet'})`))}.`))
}

// ---------------------------------------------------------------- what stands out

const counts = (group: Group, of: Of, money: Money): string => `${capital(group.name)}: ${resultWords(figuresOf(of, group.rows, money))}.`

/** What he tagged on the ones with no setup: "Chased on 10 and Revenge trade on 5." */
function taggedOn(rows: readonly Taken[], of: Of): string {
  const top = groupsBy('mistake', rows, of).filter((group) => group.rows.length > 1).sort((a, b) => b.rows.length - a.rows.length).slice(0, 3)
  return top.length ? `You tagged ${listed(top.map((group) => `${group.name} on ${group.rows.length}`))}.` : ''
}
/** The slots that chose the trades of a question. */
const chosenBy = (ask: Ask): Partial<Filters> => Object.fromEntries(FILTER_SLOTS.filter((slot) => slot !== 'outcome' && isSet(ask[slot])).map((slot) => [slot, ask[slot]]))
/** The days of one day, week or month of his. */
function daysOfSpan(unit: Exclude<Ask['unit'], 'trade'>, key: string, of: Of): Days {
  const from = unit === 'month' ? `${key}-01` : key
  const to = unit === 'day' ? key : unit === 'week' ? addDays(key, 6) : addDays(`${addDays(from, 31).slice(0, 7)}-01`, -1)
  return { from, to, label: spanName(unit, key, of) }
}

export function ranked(ask: Ask, of: Of): Answer {
  const way = ask.want === 'worst' ? 'worst' : 'best'
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const { rows } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const axis = ask.axis ?? 'setup'
  const money = moneyIn(of, rows)
  const all = rows.length === of.taken.length
  const kind = all ? KIND[axis] : undefined
  const { best, worst, why } = kind ? of.findings().rank(kind) : { best: null, worst: null, why: null }
  const each = groupsBy(axis, rows, of)
  // OTE and the 0.79 of the same trades are one thing with two names: it stands once, by the one that is a word.
  const same = (a: Group, b: Group): boolean => a.rows.length === b.rows.length && a.rows.every((row) => b.rows.includes(row))
  const groups = each.filter((group, n) => !each.some((other, m) => m !== n && same(group, other) && (/^\d/.test(group.name) === /^\d/.test(other.name) ? m < n : /^\d/.test(group.name))))
  // "Which setup has the best win rate": the one that leads by its result leads by its wins too, or none is named.
  const share = (some: readonly Taken[]): number => figuresOf(of, some, money).t.wins / Math.max(1, figuresOf(of, some, money).t.decided)
  const leads = way === 'best' ? best : worst
  const beaten = ask.measure === 'rate' && leads !== null && groups.some((group) => group.rows.length * 2 >= leads.a.ids.length && (way === 'best' ? share(group.rows) > share(byIds(leads.a.ids, of)) : share(group.rows) < share(byIds(leads.a.ids, of))))
  const found = beaten ? null : leads
  // The trades with nothing written on them are the first thing to know, when they lose.
  const bare = axis === 'setup' && way === 'worst' ? rows.filter((row) => row.tags.length === 0) : []
  const unwritten = bare.length > 1 ? figuresOf(of, bare, money) : null
  const behind = unwritten?.t.total ?? 0
  const nameless = unwritten && behind < 0 && !groups.some((group) => (figuresOf(of, group.rows, money).t.total ?? 0) < behind) ? `The ${bare.length} with no setup written: ${unwritten.t.wins} won, ${sumWords(unwritten)}.` : ''
  if (found) {
    const own = byIds(found.a.ids, of)
    const slot = slotOf(axis, found.a.name, own, of)
    return { ...answer(nameless, under(rows.length === of.taken.length ? scopeFor(ask, of) : '', leader(found)), resultWords(figuresOf(of, own, money)) + '.', nameless ? '' : found.level === 'early' && !enough(found.a.ids.length) ? callsAt(way) : caution(found)), ...(slot && !nameless ? { names: { ...chosenBy(ask), ...slot } } : {}) }
  }
  if (axis === 'mistake' || axis === 'state') {
    const sums = groups.map((group) => ({ group, sum: figuresOf(of, group.rows, money).t.total ?? 0 })).filter(({ sum }) => (way === 'best' ? sum > 0 : sum < 0)).sort((a, b) => (way === 'best' ? b.sum - a.sum : a.sum - b.sum))
    if (!sums.length) return answer(under(scopeFor(ask, of), `nothing tagged that ${way === 'best' ? 'made' : 'lost'} money.`))
    return answer(under(scopeFor(ask, of), sums.slice(0, 3).map(({ group }) => `${group.name}, ${resultWords(figuresOf(of, group.rows, money))}`).join('. ') + '.'))
  }
  // "What hour should I stop trading": the rule he has for it stands before any count.
  const rule = axis === 'clock' && way === 'worst' && /\bstop\b/.test(ask.said) ? limitRule('time', of) : ''
  // All five weekdays: with three of them, the one that lost the most could be the one left out.
  const shown = groups.length > 5 || axis === 'setup' ? [...groups].sort((a, b) => b.rows.length - a.rows.length).slice(0, 3) : groups
  if (nameless) return answer(nameless, taggedOn(bare, of))
  if (!shown.length) return answer('You wrote no setup on these trades, so there’s nothing to pick from.')
  return answer(rule && `Your rule says “${rule}”.`, under(all ? '' : scopeFor(ask, of), why === 'close' ? tooClose : callsAt(way)), ...shown.map((group) => counts(group, of, money)))
}

// ---------------------------------------------------------------- two sides

/** What stands on the other side of one slot. */
const OTHER: { readonly [S in keyof Filters]?: (ask: Ask, of: Of) => [Partial<Filters>, string] | null } = {
  clock: ({ clock }) => {
    const { from, to } = clock!
    if (to === 1440 && from > 0) return [{ clock: { from: 0, to: from, label: `before ${clockName(from)}` } }, `before ${clockName(from)}`]
    if (from === 0) return [{ clock: { from: to, to: 1440, label: `from ${clockName(to)} on` } }, `from ${clockName(to)} on`]
    return [{ but: { clock } }, 'other hours']
  },
  weekday: ({ weekday }) => [{ but: { weekday } }, 'other days'],
  order: ({ order, nth }) => (order === 'afterLoss' ? [nth ? { but: { order, nth } } : { order: 'afterWin' }, nth ? 'your other trades' : 'after a win'] : order === 'afterWin' ? [{ order: 'afterLoss' }, 'after a loss'] : order === 'whenUp' || order === 'whenDown' ? [{ order: order === 'whenUp' ? 'whenDown' : 'whenUp' }, `while ${order === 'whenUp' ? 'down' : 'up'} on the day`] : order === 'first' ? [{ order: 'later' }, 'later ones'] : nth ? null : [{ order: 'first' }, 'the first trade of the day']),
  tags: ({ tags }) => [{ but: { tags } }, 'the others you wrote up'],
  without: ({ without }, of) => (without.includes('*') ? null : [{ tags: without, without: [] }, `with ${listed(without.map((id) => aTag(id, of.config)))}`]),
  side: ({ side }) => [{ side: side === 'long' ? 'short' : 'long' }, side === 'long' ? 'shorts' : 'longs'],
  market: ({ market }) => [{ but: { market } }, 'your other markets'],
  tf: ({ tf, tags }) => (tags.length ? null : [{ but: { tf } }, 'other charts']),
  state: ({ state }) => [{ but: { state } }, 'the rest'],
  mistake: ({ mistake }) => [{ but: { mistake } }, 'the rest'],
  size: ({ size }) => [{ but: { size } }, 'other sizes'],
  book: ({ book }) => [{ book: otherBook(book!) }, BOOK_NAME[otherBook(book!)]]
}
/** Written knowing how it went, or his own call: their counts only, never that one does better. */
const COUNTS_ONLY: ReadonlySet<keyof Filters> = new Set<keyof Filters>(['mistake', 'state', 'size', 'outcome', 'held', 'ended', 'days', 'taken', 'sleep'])
const AXES: ReadonlyArray<keyof Filters> = ['order', 'clock', 'weekday', 'without', 'tags', 'state', 'mistake', 'side', 'market', 'tf', 'size', 'book']

interface Half {
  filters: Partial<Filters>
  name: string
  rows: Taken[]
}
/** The two sides he asks about: both named, or the one he names and what stands beside it. */
function halves(ask: Ask, of: Of): { a: Half; b: Half; kinds: Array<keyof Filters> } | null {
  // "Longs against shorts, my last 20": both out of the same 20.
  const from = ask.last === null ? of.taken : chosen(ask, of, ask.versus ? {} : Object.fromEntries(AXES.filter((slot) => isSet(ask[slot])).slice(0, 1).map((slot) => [slot, EMPTY[slot]]))).rows
  const half = (filters: Partial<Filters>, name: string): Half => ({ filters, name, rows: pick(from, { ...ask, ...filters }, of.usual).rows })
  if (ask.versus) {
    const [a, b] = ask.versus
    return { a: half(a, sideOf(a, of.config)), b: half(b, sideOf(b, of.config)), kinds: slotsIn(a) }
  }
  for (const slot of AXES) {
    if (!isSet(ask[slot])) continue
    const other = OTHER[slot]!(ask, of)
    if (!other) continue
    const own: Partial<Filters> = { [slot]: ask[slot], ...(slot === 'order' ? { nth: ask.nth, onward: ask.onward } : {}) }
    const b = half({ [slot]: EMPTY[slot], nth: null, onward: null, ...other[0] }, other[1])
    // A trade with no setup written may have had it: it is on neither side.
    if (slot === 'tags') b.rows = b.rows.filter((row) => row.tags.length > 0)
    return { a: half(own, slot === 'clock' && ask.clock!.to === 1440 ? `after ${clockName(ask.clock!.from)}` : sideOf(own, of.config)), b, kinds: [slot] }
  }
  return null
}

export function compared(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const two = halves(ask, of)
  if (!two) return ask.sleep ? bySleep(ask, of) : overTime(ask, of)
  const { a, b, kinds } = two
  for (const { filters } of [a, b]) {
    const gone = filters.days ? outside(filters.days, of) : ''
    if (gone) return answer(gone)
  }
  if (!a.rows.length && !b.rows.length) return none({ ...ask, ...a.filters }, of)
  const money = moneyIn(of, [...a.rows, ...b.rows].sort((x, y) => (x.day < y.day ? -1 : 1)))
  const side = ({ name, rows }: Half): string => (rows.length ? `${capital(name)}: ${resultWords(figuresOf(of, rows, money))}.` : `${capital(name)}: none.`)
  const others = { ...ask, ...Object.fromEntries(kinds.map((slot) => [slot, EMPTY[slot]])), ...(ask.versus ? {} : { nth: null, onward: null }) }
  const rest = ask.last === null ? scopeOf(others, of.config) : scopeFor(ask, of, others)
  let weighed: Finding | null = null
  if (!kinds.some((slot) => COUNTS_ONLY.has(slot)) && a.rows.length && b.rows.length) weighed = of.findings().weigh(a.rows.map((row) => row.id), b.rows.map((row) => row.id), [a.name, b.name])
  const said = weighed ? verdict(weighed) : ''
  // "My first trade against the ones after it", "am I worse the longer the day gets": the first, the second and the rest.
  const open = ['order', 'clock', 'tf'].includes(kinds[0]!) ? leftOpen(pick(of.taken, { ...ask, ...a.filters }, of.usual).open) : ''
  const firstOrLater = ask.versus ? ask.versus[0].order === 'first' && ask.versus[1].order === 'later' && !ask.versus[1].nth : (ask.order === 'later' || ask.order === 'first') && !ask.nth
  const later = kinds[0] === 'order' && firstOrLater ? groupsBy('order', chosen(ask, of, { order: null, nth: null, onward: null }).rows, of) : null
  if (later) return answer(rest && `${capital(rest)}:`, said, ...later.map((group) => `${capital(group.name)}: ${resultWords(figuresOf(of, group.rows, money))}.`), open)
  const fewest = Math.min(a.rows.length, b.rows.length)
  return answer(rest && `${capital(rest)}:`, said, side(a), side(b), weighed && said ? caution(weighed) : fewest > 0 && !kinds.includes('days') ? (a.rows.length === b.rows.length || !enough(Math.max(a.rows.length, b.rows.length)) ? fewWords(fewest) : fewWords(fewest).replace(/^Only (\d+)/, `Only $1 ${/^(?:longs|shorts|[A-Z]{2,4})$/.test((a.rows.length < b.rows.length ? a : b).name) ? (a.rows.length < b.rows.length ? a : b).name : `on ${(a.rows.length < b.rows.length ? a : b).name}`}`)) : '', open)
}
/** Short nights beside the others, of the days he wrote his sleep on. */
export function bySleep(ask: Ask, of: Of): Answer {
  const wrote = chosen(ask, of, { sleep: null }).rows.filter((row) => row.sleep !== null)
  if (!wrote.length) return answer('You haven’t written how you slept on a day you traded, so I can’t say.')
  const hours = ask.sleep?.hours ?? null
  const cut = hours ?? SHORT_SLEEP
  const [short, more] = [wrote.filter((row) => row.sleep! <= cut), wrote.filter((row) => row.sleep! > cut)]
  const money = moneyIn(of, wrote)
  const side = (name: string, rows: Taken[]): string => (rows.length ? `${name}: ${count(daysOf(rows), 'day')}, ${resultWords(figuresOf(of, rows, money))}.` : `${name}: no days.`)
  const onOne = short.length > 0 && new Set(short.map((row) => row.day)).size > 2 ? topWeekday(short) : ''
  return answer(side(`${cut} hours of sleep or less`, short), side('More', more), onOne, `I can read your hours on ${count(daysOf(wrote), 'day')}.`)
}
/** "4 of the 5 were Fridays": most of some days on one weekday, so it may be the day and not the sleep. */
function topWeekday(rows: readonly Taken[]): string {
  const days = [...new Set(rows.map((row) => row.day))]
  const by = new Map<number, number>()
  for (const day of days) by.set(weekdayOf(day), (by.get(weekdayOf(day)) ?? 0) + 1)
  const [top] = [...by].sort((a, b) => b[1] - a[1])
  return top && top[1] >= 3 && top[1] * 2 > days.length ? `${top[1]} of those ${days.length} short nights were before ${WEEKDAYS[top[0]]}, so it may be the day and not the sleep.` : ''
}
/** "Any better than before": month by month, or week by week in his first month. Counts only: no trend is called. */
function overTime(ask: Ask, of: Of): Answer {
  const { rows } = chosen(ask, of)
  if (!rows.length) return none(ask, of)
  const money = moneyIn(of, rows)
  const months = spansOf('month', rows, of, money)
  const unit = months.length > 1 ? 'month' : 'week'
  const shown = (unit === 'month' ? months : spansOf('week', rows, of, money)).slice(-3)
  if (shown.length < 2) return answer('It’s too early to say.', `${capital(spanName(unit, shown[0]!.key, of))}: ${resultWords(figuresOf(of, shown[0]!.rows, money))}.`)
  // Exactly two: whether one stands out at all comes before their counts.
  const two = shown.length === 2 ? of.findings().weigh(shown[0]!.rows.map((row) => row.id), shown[1]!.rows.map((row) => row.id), [spanName(unit, shown[0]!.key, of), spanName(unit, shown[1]!.key, of)]) : null
  return answer(scopeFor(ask, of) && `${capital(scopeFor(ask, of))}:`, two && !two.leads && shown.every(({ rows: own }) => enough(own.length)) && tooClose, ...shown.map(({ key, rows: own }) => `${capital(spanName(unit, key, of))}: ${resultWords(figuresOf(of, own, money))}.`))
}

// ---------------------------------------------------------------- the one that cost the most

export function top(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const { rows } = chosen(ask, of, { outcome: null })
  if (!rows.length) return none(ask, of)
  const scope = scopeFor(ask, of, { ...ask, outcome: null })
  const money = moneyIn(of, rows, ask.measure === 'r' ? 'r' : ask.measure === 'gross' ? 'gross' : undefined)
  const lost = ask.outcome === 'loss'
  if (ask.measure === 'streak') return answer(under(scope, ask.unit === 'day' ? daysInARow(rows, lost, of, money) : streak(rows, lost ? 'loss' : 'win', of)))
  if (ask.measure === 'drawdown') return answer(under(scope, drawdown(rows, of, money)))
  if (ask.unit !== 'trade') {
    const groups = spansOf(ask.unit, rows, of, money)
    if (ask.measure === 'count') {
      const [most] = [...groups].sort((a, b) => b.rows.length - a.rows.length)
      return answer(under(scope, `${count(most!.rows.length, 'trade')} ${ask.unit === 'day' ? onDay(most!.key, of) : `in ${spanName(ask.unit, most!.key, of)}`}, ${sumWords(figuresOf(of, most!.rows, money))}.`))
    }
    const { best, worst } = one(groups, ({ sum }) => sum)
    const it = lost ? worst : best
    if (!it) return answer(under(scope, `no one ${ask.unit} ${lost ? 'lost' : 'made'} the most.`))
    const name = spanName(ask.unit, it.key, of)
    return { ...answer(under(scope, `${scope ? `${name},` : `${capital(name)}:`} ${amountWords(it.sum, money)} on ${count(it.rows.length, 'trade')}.`), ask.also && writtenOn(it.rows, ask.also, of), groups.length < 2 && 'There is no other one yet.'), names: { days: daysOfSpan(ask.unit, it.key, of) } }
  }
  if (ask.measure === 'least') {
    const some = rows.filter((row) => (lost ? (made(row, money) ?? 0) < 0 : (made(row, money) ?? 0) > 0)).sort((a, b) => Math.abs(made(a, money)!) - Math.abs(made(b, money)!))
    if (!some.length) return answer(under(scope, `no ${lost ? 'loss' : 'win'} there.`))
    return { text: under(scope, `${amountWords(made(some[0]!, money), money)}, ${tradeWords(some[0]!, of, !isDay(ask))}.`), entry: some[0]!.id }
  }
  const { best, worst } = one(rows, (row) => made(row, money))
  const it = lost ? worst : best
  if (!it) {
    const values = rows.map((row) => made(row, money)).filter((value): value is number => value !== null && (lost ? value < 0 : value > 0))
    if (!values.length) return answer(under(scope, `no ${lost ? 'loss' : 'win'} there.`))
    const most = lost ? Math.min(...values) : Math.max(...values)
    const alike = rows.filter((row) => made(row, money) === most)
    return answer(under(scope, `${amountWords(most, money)}, ${times(alike.length)}: ${listed(alike.slice(-3).map((row) => tradeWords(row, of, !isDay(ask))))}.`))
  }
  return { text: say(under(scope, `${amountWords(made(it, money), money)}, ${tradeWords(it, of, !isDay(ask))}.`), ask.also && writtenOn([it], ask.also, of)), entry: it.id }
}
/** The longest run of wins or losses, in the order they went. */
function streak(rows: readonly Taken[], outcome: 'win' | 'loss', of: Of): string {
  let run: Taken[] = []
  let most: Taken[] = []
  for (const row of rows) {
    if (row.outcome === outcome) run.push(row)
    else if (row.outcome !== null) run = []
    if (run.length > most.length) most = [...run]
  }
  if (!most.length) return `no ${outcome === 'win' ? 'wins' : 'losses'} there.`
  const [from, to] = [most[0]!.day, most.at(-1)!.day]
  return `${count(most.length, outcome, outcome === 'win' ? 'wins' : 'losses')} in a row, ${from === to ? onDay(from, of) : `${dateOf(from, of.today)} to ${dateOf(to, of.today)}`}. ${capital(sumWords(figuresOf(of, most)))}${sumWords(figuresOf(of, most)) ? '.' : ''}`.trim()
}
/** "How many days in a row was I red": by what the trades of each made together. */
function daysInARow(rows: readonly Taken[], lost: boolean, of: Of, money: Money): string {
  let run: Taken[][] = []
  let most: Taken[][] = []
  for (const { rows: own, sum } of spansOf('day', rows, of, money)) {
    run = sum !== null && (lost ? sum < 0 : sum > 0) ? [...run, own] : []
    if (run.length > most.length) most = run
  }
  if (!most.length) return `no ${lost ? 'red' : 'green'} day there.`
  const [from, to] = [most[0]![0]!.day, most.at(-1)![0]!.day]
  return `${count(most.length, `${lost ? 'red' : 'green'} day`)} in a row, ${from === to ? onDay(from, of) : `${dateOf(from, of.today)} to ${dateOf(to, of.today)}`}. ${sumWords(figuresOf(of, most.flat(), money))}.`
}
/** From the high of his closed trades down to the low after it. */
function drawdown(rows: readonly Taken[], of: Of, money: Money): string {
  let [sum, high, highDay] = [0, 0, rows[0]!.day]
  let deep = { cents: 0, from: highDay, to: highDay }
  for (const row of rows) {
    sum += made(row, money) ?? 0
    if (sum > high) [high, highDay] = [sum, row.day]
    if (high - sum > deep.cents) deep = { cents: high - sum, from: highDay, to: row.day }
  }
  if (!deep.cents) return 'none, on closed trades.'
  return `${amountWords(-deep.cents, money)} from your high, ${deep.from === deep.to ? onDay(deep.from, of) : `${dateOf(deep.from, of.today)} to ${dateOf(deep.to, of.today)}`}, on closed trades.`
}

// ---------------------------------------------------------------- averages, how long, how big

/** An average to the dollar: the cents of one say nothing. Under ten dollars they stay. */
const whole$ = (cents: number): number => (Math.abs(cents) >= 1000 ? Math.round(cents / 100) * 100 : Math.round(cents))

export function averaged(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const { rows } = chosen(ask, of, { outcome: null })
  if (!rows.length) return none(ask, of)
  const scope = scopeFor(ask, of, { ...ask, outcome: null })
  if (ask.measure === 'r') {
    // "My average R on losers": theirs alone.
    const own = ask.outcome ? rows.filter((row) => row.outcome === ask.outcome) : rows
    const ofThem = ask.outcome ? scopeFor(ask, of) : scope
    const inR = own.filter((row) => row.seen.r !== null)
    if (!inR.length) return answer(under(ofThem, 'I don’t know your stop on any of these, so there’s no R.'))
    const mean = inR.reduce((sum, row) => sum + row.seen.r!, 0) / inR.length
    const rest = own.filter((row) => row.seen.r === null)
    if (ask.outcome) return answer(under(ofThem, `${averageR(mean)}, on the ${count(inR.length, 'trade')} where I know your stop.`), rest.length > 0 && `The other ${rest.length} have none.`)
    const { t } = figuresOf(of, rest)
    return answer(under(scope, `${averageR(mean)}, on the ${count(inR.length, 'trade')} where I know your stop.`), rest.length > 0 && `The other ${rest.length} have none, and ${t.flats ? wonWords(figuresOf(of, rest)) : `${t.wins} of them won`}.`)
  }
  const money = moneyIn(of, rows, ask.measure === 'gross' ? 'gross' : undefined)
  // "How often do I trade": so many a day.
  if (ask.unit !== 'trade' || ask.measure === 'count') {
    const unit = ask.unit === 'trade' ? 'day' : ask.unit
    const groups = spansOf(unit, rows, of, money)
    const all = figuresOf(of, rows, money)
    // "How many losers do I take a day": of every day he traded, the ones without one too.
    if (ask.measure === 'count' && ask.outcome) {
      const n = rows.filter((row) => row.outcome === ask.outcome).length / groups.length
      const what = ask.outcome === 'win' ? 'winner' : ask.outcome === 'loss' ? 'loser' : 'breakeven'
      return answer(under(scope, `about ${round(n)} ${round(n) === '1' ? what : `${what}s`} a ${unit}, over ${count(groups.length, unit)}.`))
    }
    if (ask.measure === 'count') return answer(under(scope, `about ${perSpan(rows.length / groups.length)} a ${unit}, over ${count(groups.length, unit)}.`))
    if (ask.outcome) {
      const some = groups.filter(({ sum }) => sum !== null && (ask.outcome === 'win' ? sum > 0 : sum < 0))
      if (!some.length) return answer(under(scope, `no ${ask.outcome === 'win' ? 'green' : 'red'} ${unit} yet.`))
      return answer(under(scope, `a ${ask.outcome === 'win' ? 'green' : 'red'} ${unit} is ${amountWords(whole$(some.reduce((sum, group) => sum + group.sum!, 0) / some.length), money)}, over ${some.length}.`))
    }
    return answer(under(scope, `${amountWords(whole$((all.t.total ?? 0) / groups.length), money)} a ${unit}, over ${count(groups.length, unit)}. About ${perSpan(rows.length / groups.length)} a ${unit}.`))
  }
  const side = (outcome: 'win' | 'loss') => figuresOf(of, rows.filter((row) => row.outcome === outcome), money)
  const [wins, losses] = [side('win'), side('loss')]
  const mean = (figures: Figures): string => (figures.t.mean === null ? 'none yet' : amountWords(whole$(figures.t.mean), money))
  if (ask.measure === 'factor') {
    const [up, down] = [wins.t.total ?? 0, Math.abs(losses.t.total ?? 0)]
    const flat = (cents: number): string => amountWords(cents, money).replace(/^\+/, '')
    // One number for all of them says something from 30 trades on.
    return answer(under(scope, `${enough(wins.n + losses.n) && down > 0 ? `${(up / down).toFixed(1)}. ` : ''}Your winners made ${flat(up)}, your losers lost ${flat(down)}.`), fewWords(wins.n + losses.n))
  }
  if (ask.versus || ask.outcome) return answer(under(scope, `Winners ${mean(wins)}, losers ${mean(losses)}.`), `${wins.n} won, ${losses.n} lost.`)
  const all = figuresOf(of, rows, money)
  return answer(under(scope, `${mean(all)} a trade, over ${all.n}. Winners ${mean(wins)}, losers ${mean(losses)}.`))
}
const round = (n: number): string => (n >= 10 ? String(Math.round(n)) : String(Math.round(n * 2) / 2))
const perSpan = (n: number): string => `${round(n)} ${round(n) === '1' ? 'trade' : 'trades'}`
const averageR = (hundredths: number): string => {
  const tenths = Math.round(Math.abs(hundredths) / 10)
  return `${tenths === 0 ? '' : hundredths > 0 ? '+' : '−'}${(tenths / 10).toFixed(1)}R`
}

/** Minutes held, of the winners and of the losers. What it means for the result is never said: the stop ends the losers fast. */
export function heldFor(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const end = ask.measure === 'most' || ask.measure === 'least' ? ask.measure : null
  const { rows } = chosen(ask, of, end ? {} : { outcome: null })
  if (!rows.length) return none(ask, of)
  const timed = rows.filter((row) => row.held !== null)
  const scope = scopeFor(ask, of, { ...ask, outcome: null })
  if (!timed.length) return answer(under(scope, 'I don’t have the time out on any of these.'))
  if (end) {
    const by = [...timed].sort((a, b) => b.held! - a.held!)
    const it = end === 'most' ? by[0]! : by.at(-1)!
    const minutes = Math.round(it.held!)
    return { text: under(scopeFor(ask, of), `${minutes < 1 ? 'under a minute' : count(minutes, 'minute')}, ${tradeWords(it, of, !isDay(ask))}.`), entry: it.id }
  }
  const about = (some: readonly Taken[]): string => {
    const minutes = Math.round(some.reduce((sum, row) => sum + row.held!, 0) / some.length)
    return minutes < 1 ? 'under a minute' : `about ${count(minutes, 'minute')}`
  }
  const [wins, losses] = (['win', 'loss'] as const).map((outcome) => timed.filter((row) => row.outcome === outcome)) as [Taken[], Taken[]]
  const parts = [wins.length > 0 && `winners ${about(wins)}`, losses.length > 0 && `losers ${about(losses)}`].filter((part): part is string => !!part)
  const longest = [...timed].sort((a, b) => b.held! - a.held!)[0]!
  return answer(under(scope, `${parts.length ? listed(parts).replace(' and ', ', ') : about(timed)}.`), timed.length > 3 && `The longest was ${count(Math.round(longest.held!), 'minute')}, ${tradeWords(longest, of, !isDay(ask))}.`)
}

export function sized(ask: Ask, of: Of): Answer {
  const away = outside(ask.days, of)
  if (away) return answer(away)
  const { rows } = chosen(ask, of, { size: null })
  if (!rows.length) return none(ask, of)
  const known = rows.filter((row) => row.contracts !== null)
  const scope = scopeFor(ask, of, { ...ask, size: null })
  if (!known.length) return answer(under(scope, 'I don’t have the size on any of these.'))
  if (ask.size && !ask.size.than) {
    const hits = pick(known, { size: ask.size }, of.usual).rows
    const name = scopeOf({ size: ask.size }, of.config, true)
    return answer(under(scope, hits.length ? `${name}: ${times(hits.length)}, the last ${onDay(hits.at(-1)!.day, of)}.` : `no ${name}.`), hits.length > 1 && `${capital(resultWords(figuresOf(of, hits)))}.`)
  }
  if (ask.measure === 'most' || ask.measure === 'least') {
    const size = (ask.measure === 'most' ? Math.max : Math.min)(...known.map((row) => row.contracts!))
    const hits = known.filter((row) => row.contracts === size)
    return answer(under(scope, `${count(size, 'contract')}, ${times(hits.length)}, ${hits.length === 1 ? '' : 'the last '}${onDay(hits.at(-1)!.day, of)}.`), `${capital(resultWords(figuresOf(of, hits)))}.`)
  }
  const by = new Map<number, Taken[]>()
  for (const row of known) by.set(row.contracts!, [...(by.get(row.contracts!) ?? []), row])
  const sizes = [...by].sort((a, b) => b[1].length - a[1].length)
  const [[usual, often], ...others] = sizes as [[number, Taken[]], ...Array<[number, Taken[]]>]
  const other = others.slice(0, 2).map(([size, some]) => `${size} on ${some.length}${some.length < 4 && daysOf(some) === 1 ? `, ${some.length === 1 ? '' : some.length === 2 ? 'both ' : 'all '}${onDay(some[0]!.day, of)}` : ''}`)
  return answer(under(scope, `${spelled(usual)}${usual === 1 ? ' contract' : ' contracts'}${known.length === 1 ? '' : often.length === known.length ? ` on all ${known.length} trades` : `, on ${often.length} of ${known.length} trades`}.`), other.length > 0 && `${capital(listed(other))}.`)
}

/** Best and worst of a stretch of days, for a recap. */
export function bestAndWorst(rows: readonly Taken[], of: Of, money: Money, what: 'trade' | 'day'): string[] {
  if (what === 'trade') {
    const { best, worst } = one(rows, (row) => made(row, money))
    return [best && `${bestWas} ${tradeWords(best, of, daysOf(rows) > 1)}, ${amountWords(made(best, money), money)}.`, worst && `${worstWas} ${tradeWords(worst, of, daysOf(rows) > 1)}, ${amountWords(made(worst, money), money)}.`].filter((words): words is string => !!words)
  }
  const { best, worst } = one(spansOf('day', rows, of, money), ({ sum }) => sum)
  return [best && `${bestWas} ${dayWords(best.key, of)}, ${amountWords(best.sum, money)}.`, worst && `${worstWas} ${dayWords(worst.key, of)}, ${amountWords(worst.sum, money)}.`].filter((words): words is string => !!words)
}
