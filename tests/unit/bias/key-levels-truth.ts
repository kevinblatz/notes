/**
 * The levels the Key Levels indicator should show, found a second way: by looking through all
 * the bars for each session, week and month, one question at a time, with none of the script's
 * bookkeeping. Also the made-up bars the indicator's tests run on.
 */
import { GLOBEX_OPEN_MIN, MINUTE_MS, ctMinutes, ctMoment, shiftDay, tradeDay, weekdayOfDay } from '@shared/bias/clock'
import { DEFAULT_RULES, inWindow } from '@shared/bias/levels'
import type { Bar } from '@shared/bias/types'
import type { Drawn } from './pine'

export const HALF_HOUR = 30 * MINUTE_MS

// ----------------------------------------------------------------------------- Made-up bars

/** The same numbers every run. */
export function dice(seed: number): () => number {
  let state = seed >>> 0
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
}

/** Every weekday from one calendar day to another. */
export function weekdays(from: string, to: string): string[] {
  const out: string[] = []
  for (let day = from; day <= to; day = shiftDay(day, 1)) if (weekdayOfDay(day) >= 1 && weekdayOfDay(day) <= 5) out.push(day)
  return out
}

/**
 * Half-hour bars for the trading days given: each from 5:00 PM the evening before to 4:00 PM,
 * prices on a quarter-point grid. A day in `short` stops at noon, as on a holiday. The price
 * leans one way for some days and then the other, so that highs and lows get left behind, and
 * about two days in three open away from the close before.
 */
export function madeUp(days: string[], seed: number, short: string[] = [], leanOf: (dayIndex: number) => number = (dayIndex) => Math.sin(dayIndex / 2.5) * 0.12): Bar[] {
  const roll = dice(seed)
  const bars: Bar[] = []
  let price = 5000
  days.forEach((day, dayIndex) => {
    const opens = ctMoment(shiftDay(day, -1), GLOBEX_OPEN_MIN)
    const count = short.includes(day) ? 38 : 46
    const lean = leanOf(dayIndex)
    if (dayIndex > 0 && roll() < 0.67) price += Math.round((roll() - 0.5) * 12) * 0.25
    for (let k = 0; k < count; k++) {
      const o = price
      const c = o + Math.round((roll() - 0.5 + lean) * 24) * 0.25
      const h = Math.max(o, c) + Math.floor(roll() * 5) * 0.25
      const l = Math.min(o, c) - Math.floor(roll() * 5) * 0.25
      bars.push({ t: opens + k * HALF_HOUR, o, h, l, c })
      price = c
    }
  })
  return bars
}

// ----------------------------------------------------------------------------- The second way

export interface Found {
  name: string
  price: number
  madeAt: number
  /** How many trading days ago (0 = today). */
  age: number
  high: boolean
  state: 'open' | 'taken' | 'forming'
  group: 'today' | 'earlier' | 'week' | 'far' | 'none'
}

export interface Gap {
  ofWeek: boolean
  top: number
  bottom: number
  openedAt: number
}

export interface Reference {
  levels: Found[]
  gaps: Gap[]
  averageDay: number
  weekStart: number
  close: number
}

export const mondayOf = (day: string): string => shiftDay(day, -((weekdayOfDay(day) + 6) % 7))

/** A bar's trading day and its minute on a Chicago clock, asked of the clock once. */
const clocks = new Map<number, { day: string; minutes: number }>()
function clockOf(ms: number): { day: string; minutes: number } {
  let found = clocks.get(ms)
  if (!found) {
    found = { day: tradeDay(ms), minutes: ctMinutes(ms) }
    clocks.set(ms, found)
  }
  return found
}

/**
 * Every level the indicator knows of, found by looking through the bars: no running state, one
 * question at a time. `closed` says the newest bar has closed.
 */
export function reference(bars: readonly Bar[], closed: boolean, lookDays = 5): Reference {
  const days: string[] = []
  const dayOf = bars.map((bar) => clockOf(bar.t).day)
  for (const day of dayOf) if (days[days.length - 1] !== day) days.push(day)
  const today = days[days.length - 1]!
  const last = bars[bars.length - 1]!
  const levels: Found[] = []

  const takenAfter = (index: number, price: number, high: boolean): boolean => bars.some((bar, at) => at > index && (high ? bar.h > price : bar.l < price))
  const firstAt = (indexes: number[], price: number, high: boolean): number => bars[indexes.find((at) => (high ? bars[at]!.h : bars[at]!.l) === price)!]!.t

  // The three sessions of every day.
  const windows: Array<[string, string, number, number]> = [
    ['Asia High', 'Asia Low', DEFAULT_RULES.asiaStart, DEFAULT_RULES.asiaEnd],
    ['London High', 'London Low', DEFAULT_RULES.londonStart, DEFAULT_RULES.londonEnd],
    ['NY High', 'NY Low', DEFAULT_RULES.dayStart, DEFAULT_RULES.dayEnd]
  ]
  const sessions: Array<{ day: string; newYork: boolean; highs: Found; lows: Found }> = []
  const inside = new Map<string, number[]>()
  bars.forEach((bar, at) => {
    windows.forEach(([, , from, to], which) => {
      if (!inWindow(clockOf(bar.t).minutes, from, to)) return
      const key = `${dayOf[at]} ${which}`
      inside.set(key, [...(inside.get(key) ?? []), at])
    })
  })
  for (const day of days) {
    for (const [which, [highName, lowName, from, to]] of windows.entries()) {
      const indexes = inside.get(`${day} ${which}`)
      if (!indexes) continue
      const end = indexes[indexes.length - 1]!
      const ends = bars[end]!.t + (to - clockOf(bars[end]!.t).minutes) * MINUTE_MS
      const running = end === bars.length - 1 && !(closed && last.t + HALF_HOUR >= ends)
      const hi = Math.max(...indexes.map((at) => bars[at]!.h))
      const lo = Math.min(...indexes.map((at) => bars[at]!.l))
      const age = days.length - 1 - days.indexOf(day)
      const make = (name: string, price: number, high: boolean): Found => ({
        name,
        price,
        madeAt: firstAt(indexes, price, high),
        age,
        high,
        state: running ? 'forming' : takenAfter(end, price, high) ? 'taken' : 'open',
        group: 'none'
      })
      sessions.push({ day, newYork: from === DEFAULT_RULES.dayStart, highs: make(highName, hi, true), lows: make(lowName, lo, false) })
    }
  }
  // "Previous day" is the newest New York session that is over.
  const previous = [...sessions].reverse().find((session) => session.newYork && session.highs.state !== 'forming')
  for (const session of sessions) {
    for (const found of [session.highs, session.lows]) {
      if (session === previous) {
        found.name = found.high ? 'PDH' : 'PDL'
        found.group = 'today'
      } else if (!session.newYork && session.day === today) found.group = 'today'
      else if (found.state !== 'forming' && found.age >= 1 && found.age <= lookDays) found.group = 'earlier'
      levels.push(found)
    }
  }

  // Whole weeks and whole months: the first of each in the data may have started before the data.
  const span = (keyOf: (day: string) => string): Array<{ key: string; indexes: number[] }> => {
    const out: Array<{ key: string; indexes: number[] }> = []
    bars.forEach((_, at) => {
      const key = keyOf(dayOf[at]!)
      if (out[out.length - 1]?.key !== key) out.push({ key, indexes: [] })
      out[out.length - 1]!.indexes.push(at)
    })
    return out
  }
  const extremes = (indexes: number[], highName: string, lowName: string, group: Found['group']): void => {
    const end = indexes[indexes.length - 1]!
    const hi = Math.max(...indexes.map((at) => bars[at]!.h))
    const lo = Math.min(...indexes.map((at) => bars[at]!.l))
    levels.push({ name: highName, price: hi, madeAt: firstAt(indexes, hi, true), age: 0, high: true, state: takenAfter(end, hi, true) ? 'taken' : 'open', group })
    levels.push({ name: lowName, price: lo, madeAt: firstAt(indexes, lo, false), age: 0, high: false, state: takenAfter(end, lo, false) ? 'taken' : 'open', group })
  }
  const weeks = span(mondayOf)
  const months = span((day) => day.slice(0, 7))
  if (weeks.length >= 3) extremes(weeks[weeks.length - 2]!.indexes, 'PWH', 'PWL', 'week')
  if (weeks.length >= 4) extremes(weeks[weeks.length - 3]!.indexes, '2W High', '2W Low', 'far')
  if (months.length >= 3) extremes(months[months.length - 2]!.indexes, 'PMH', 'PML', 'far')

  // Opening gaps: a day's first price against the close before it.
  const gaps: Gap[] = []
  for (let at = 1; at < bars.length; at++) {
    if (dayOf[at] === dayOf[at - 1]) continue
    const open = bars[at]!.o
    const before = bars[at - 1]!.c
    if (open !== before) gaps.push({ ofWeek: mondayOf(dayOf[at]!) !== mondayOf(dayOf[at - 1]!), top: Math.max(open, before), bottom: Math.min(open, before), openedAt: bars[at]!.t })
  }

  // The average range of the last five whole days that are over.
  const ranges: number[] = []
  let most = 0
  for (const day of days.slice(0, -1)) {
    const own = bars.filter((_, at) => dayOf[at] === day)
    most = Math.max(most, own.length)
    if (own.length >= most * 0.9) ranges.push(Math.max(...own.map((bar) => bar.h)) - Math.min(...own.map((bar) => bar.l)))
  }
  const lastFive = ranges.slice(-5)
  return {
    levels,
    gaps,
    averageDay: lastFive.length > 0 ? lastFive.reduce((sum, value) => sum + value, 0) / lastFive.length : Number.NaN,
    weekStart: weeks.length >= 2 ? bars[weeks[weeks.length - 1]!.indexes[0]!]!.t : 0,
    close: last.c
  }
}

/** What should be on the chart with the settings as they come, as "price: names" lines in order. */
export function expected(ref: Reference, perSide = 3, nearDays = 1, weekGapCount = 2, dayGapCount = 1): string[] {
  const shown: Found[] = []
  for (const found of ref.levels) {
    if (found.group === 'today' && found.state !== 'taken') shown.push(found)
    if (found.group === 'week' && found.state === 'open') shown.push(found)
    if (found.group === 'far' && found.state === 'open' && Math.abs(found.price - ref.close) <= nearDays * ref.averageDay) shown.push(found)
  }
  const earlier = ref.levels.filter((found) => found.group === 'earlier' && found.state === 'open')
  shown.push(
    ...earlier
      .filter((found) => found.high)
      .sort((a, b) => a.price - b.price)
      .slice(0, perSide)
  )
  shown.push(
    ...earlier
      .filter((found) => !found.high)
      .sort((a, b) => b.price - a.price)
      .slice(0, perSide)
  )
  const byPrice = new Map<number, string[]>()
  for (const found of shown) byPrice.set(found.price, [...(byPrice.get(found.price) ?? []), found.name])
  const out = [...byPrice].map(([price, names]) => `${price}: ${names.sort().join(' + ')}`)
  const newest = [...ref.gaps].reverse()
  const gaps = [...newest.filter((gap) => gap.ofWeek).slice(0, weekGapCount), ...newest.filter((gap) => !gap.ofWeek && gap.openedAt >= ref.weekStart).slice(0, dayGapCount)]
  for (const gap of gaps) out.push(`${(gap.top + gap.bottom) / 2}: ${gap.ofWeek ? 'NWOG' : 'NDOG'}`)
  return out.sort()
}

/** What the indicator drew, in the same form. The settings must leave the dates off. */
export const drawnAs = (drawn: Drawn): string[] => drawn.labels.map((label) => `${label.y}: ${label.text.split(' + ').sort().join(' + ')}`).sort()

/** A trading day as the indicator writes it beside a level. */
export const dateWords = (ms: number): string => {
  const [, month, day] = /^\d{4}-(\d{2})-(\d{2})$/.exec(tradeDay(ms))!
  return `${Number(month)}/${Number(day)}`
}
