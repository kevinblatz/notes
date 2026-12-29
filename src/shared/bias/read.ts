/**
 * The written read under the chart: what the bars say, in plain sentences. Which session highs
 * and lows were taken and what price did after (how far it ran through, whether it is back
 * inside, how many five-minute bars closed beyond), the nearest highs and lows still untaken
 * (earlier days' sessions and last week's among them), the week so far and the week before, the
 * opening prices the feed has an exact bar for, the day's range against its usual size, and the
 * other index at the same levels.
 *
 * Every line is a measurement from the bars given, as of their last minute (the free feed runs
 * behind, and the read says the minute it is from). Nothing here is a forecast or a signal, and
 * nothing is filled in: an open the feed has no bar for is left out, not guessed.
 *
 * No lookahead: only what is at or before the last one-minute bar is read. Hourly bars stand in
 * for the stretch before the one-minute bars begin and for nothing after it, a five-minute close
 * counts only once its five minutes are over, and the two indexes are compared through the last
 * moment both have bars for.
 */
import { clockLabel, ctClockLabel, ctMinutes, ctParts, dateLabel, dayLabel, daysBetween, GLOBEX_OPEN_MIN, HOUR_MS, MINUTE_MS, shiftDay, tradeDay, weekdayLabel, weekdayOfDay, whenLabel, whoseDay } from './clock'
import { sessionPhase } from './dates'
import { priceText, signed } from './lean'
import { DEFAULT_RULES, sessionLevels, widen, type SessionRules } from './levels'
import type { Bar, ChartRead, Level, LevelKey, LevelSet, MapSymbol, ReadGroup, ReadItem } from './types'

export interface ReadSeries {
  symbol: MapSymbol
  /** Digits after the point in its prices. */
  digits: number
  /** Bars in time order: one-minute bars for the contract on the chart; one- or five-minute bars for the other. */
  bars: readonly Bar[]
  /** How many minutes each of `bars` covers. */
  minutes: 1 | 5
  /** Hourly bars reaching back about a month; may be empty. */
  hourly: readonly Bar[]
  /** Since the close of the trading day before, in percent; null when unknown. */
  changePct: number | null
  /** When that close was; null or absent when unknown. */
  closeAt?: number | null
}

export interface ReadInput {
  /** The contract on the chart. Its bars are one-minute bars. */
  chart: ReadSeries
  /** The other index, when there is anything held for it. */
  other: ReadSeries | null
  /** The moment it is read at, for the words that name a day; the last bar's when it is not said. */
  now?: number
  rules?: SessionRules
}

const FIVE_MS = 5 * MINUTE_MS
/** How many finished trading days the usual range is averaged over, and the fewest it is said for. */
const USUAL_DAYS = 10
const USUAL_MIN_DAYS = 5
/**
 * A day counts toward the usual range when the feed covers at least this much of it. A full day
 * is 23 hours, so its bars begin at least 22 apart (hourly ones exactly that); a holiday that
 * stops at noon is 19 and is left out.
 */
const FULL_DAY_MS = 21 * HOUR_MS
/** Under this many percent apart the two indexes are moving together. */
const TOGETHER_PCT = 0.05

const HIGHS: ReadonlySet<LevelKey> = new Set<LevelKey>(['pdh', 'asiaHigh', 'londonHigh'])
const LEVEL_ORDER: readonly LevelKey[] = ['pdh', 'pdl', 'asiaHigh', 'asiaLow', 'londonHigh', 'londonLow']

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** "9:35 AM" on the same Chicago day as `asOf`, "Tue 9:35 AM" on another. */
function when(ms: number, asOf: number): string {
  const day = ctParts(ms).day
  return day === ctParts(asOf).day ? ctClockLabel(ms) : `${weekdayLabel(day)} ${ctClockLabel(ms)}`
}

/** The same after a price: "at 9:35 AM", or "Tue 9:35 AM". */
function atWhen(ms: number, asOf: number): string {
  return ctParts(ms).day === ctParts(asOf).day ? `at ${ctClockLabel(ms)}` : when(ms, asOf)
}

/** "Tue 9:35 AM" for a minute bar's moment; "Tue in the hour from 9:00 AM" for an hourly bar's. */
function weekWhen(ms: number, exact: boolean): string {
  const parts = ctParts(ms)
  return `${weekdayLabel(parts.day)} ${exact ? '' : 'in the hour from '}${clockLabel(parts.minutes)}`
}

/** The Monday of the week a trading day is in: the week's name. */
const weekOf = (day: string): string => shiftDay(day, -((weekdayOfDay(day) + 6) % 7))

/** Where `to` is from `from`: "12.50 above", "3.25 below", "at". */
function away(from: number, to: number, digits: number): string {
  return to === from ? 'at' : `${priceText(Math.abs(to - from), digits)} ${to > from ? 'above' : 'below'}`
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

// ---------------------------------------------------------------- after a level is taken

interface Beyond {
  /** The furthest price beyond the level since it was taken, and the minute of it. */
  far: number
  farAt: number
  /** Finished five-minute bars that closed beyond it, and when the last of them closed. */
  closes: number
  lastCloseAt: number | null
  /** Since when price has been back inside it; null while the last price is beyond it. */
  backAt: number | null
  /** The minute that took it closed back inside, and no minute since closed beyond. */
  sameMinute: boolean
}

/** What price did from the minute a level was taken. `high` says which side is beyond. */
function beyondOf(bars: readonly Bar[], level: number, takenAt: number, high: boolean): Beyond {
  const final = bars[bars.length - 1]!
  let start = bars.length - 1
  while (start > 0 && bars[start - 1]!.t >= takenAt) start--
  let far = high ? bars[start]!.h : bars[start]!.l
  let farAt = bars[start]!.t
  for (let index = start; index < bars.length; index++) {
    const bar = bars[index]!
    if (high ? bar.h > far : bar.l < far) {
      far = high ? bar.h : bar.l
      farAt = bar.t
    }
  }
  // Five-minute bars from the one the take fell in. One still running has not closed: it is not counted.
  const bucket = Math.floor(takenAt / FIVE_MS) * FIVE_MS
  let from = start
  while (from > 0 && bars[from - 1]!.t >= bucket) from--
  let closes = 0
  let lastCloseAt: number | null = null
  for (const five of widen(bars.slice(from), 5)) {
    if (final.t < five.t + FIVE_MS) continue
    if (high ? five.c > level : five.c < level) {
      closes++
      lastCloseAt = five.t + FIVE_MS
    }
  }
  const inside = (bar: Bar): boolean => (high ? bar.c <= level : bar.c >= level)
  let backAt: number | null = null
  let sameMinute = false
  if (inside(final)) {
    let index = bars.length - 1
    while (index > start && inside(bars[index - 1]!)) index--
    backAt = bars[index]!.t
    sameMinute = index === start
  }
  return { far, farAt, closes, lastCloseAt, backAt, sameMinute }
}

function levelItem(level: Level, set: LevelSet, bars: readonly Bar[], digits: number, rules: SessionRules): ReadItem {
  const high = HIGHS.has(level.key)
  const price = priceText(level.price, digits)
  const side = high ? 'above' : 'below'
  const inner = high ? 'under' : 'over'
  const base = { key: level.key, label: level.label, value: price }
  if (level.state === 'forming') {
    const end = level.key.startsWith('asia') ? rules.asiaEnd : rules.londonEnd
    return { ...base, state: 'Forming', tone: 'none', text: `Its session is still running, until ${clockLabel(end)}.` }
  }
  if (level.takenAt === null) {
    return { ...base, state: 'Holding', tone: 'none', text: `Not taken. ${capital(away(set.last, level.price, digits))} the last price; made ${when(level.madeAt, set.lastAt)}.` }
  }
  const after = beyondOf(bars, level.price, level.takenAt, high)
  const ran = `${priceText(Math.abs(after.far - level.price), digits)} through (${priceText(after.far, digits)}${after.farAt === level.takenAt ? '' : ` ${atWhen(after.farAt, set.lastAt)}`})`
  const closes = after.closes === 0 ? `No five-minute close ${side} it.` : `${plural(after.closes, 'five-minute close', 'five-minute closes')} ${side} it, the last ${atWhen(after.lastCloseAt!, set.lastAt)}.`
  if (after.backAt === null) {
    return {
      ...base,
      state: high ? 'Above' : 'Below',
      tone: high ? 'up' : 'down',
      text: `Taken ${when(level.takenAt, set.lastAt)}. Price is ${priceText(Math.abs(set.last - level.price), digits)} ${side} it; the furthest was ${ran}. ${closes}`
    }
  }
  const back = after.sameMinute ? `closed that minute back ${inner} it` : `back ${inner} it since ${when(after.backAt, set.lastAt)}`
  return { ...base, state: 'Swept', tone: 'swept', text: `Taken ${when(level.takenAt, set.lastAt)}. Ran ${ran}, ${back}. ${closes}` }
}

// ---------------------------------------------------------------- weeks and days

interface Stretch {
  key: string
  hi: number
  lo: number
  hiAt: number
  loAt: number
  /** Whether those two moments are a minute bar's (exact) or an hourly bar's. */
  hiExact: boolean
  loExact: boolean
  open: number
  openAt: number
  openExact: boolean
  close: number
  closeAt: number
}

function grow(found: Stretch | undefined, key: string, bar: Bar, exact: boolean): Stretch {
  if (!found) return { key, hi: bar.h, lo: bar.l, hiAt: bar.t, loAt: bar.t, hiExact: exact, loExact: exact, open: bar.o, openAt: bar.t, openExact: exact, close: bar.c, closeAt: bar.t }
  if (bar.h > found.hi) {
    found.hi = bar.h
    found.hiAt = bar.t
    found.hiExact = exact
  }
  if (bar.l < found.lo) {
    found.lo = bar.l
    found.loAt = bar.t
    found.loExact = exact
  }
  found.close = bar.c
  found.closeAt = bar.t
  return found
}

interface Span {
  /** Every bar read, oldest first: the hourly ones from before the others begin, then the others. */
  all: Array<{ bar: Bar; exact: boolean }>
  weeks: Map<string, Stretch>
  days: Map<string, Stretch>
  /** The index in `all` where each week starts. */
  weekStart: Map<string, number>
}

/** The weeks and trading days in a series. Hourly bars are read only where they start before the first of `bars`. */
function spanOf(bars: readonly Bar[], hourly: readonly Bar[]): Span {
  const first = bars[0]?.t ?? Number.POSITIVE_INFINITY
  const all: Span['all'] = []
  for (const bar of hourly) if (bar.t < first) all.push({ bar, exact: false })
  for (const bar of bars) all.push({ bar, exact: true })
  const weeks = new Map<string, Stretch>()
  const days = new Map<string, Stretch>()
  const weekStart = new Map<string, number>()
  let lastDay = ''
  let week = ''
  all.forEach(({ bar, exact }, index) => {
    const day = tradeDay(bar.t)
    if (day !== lastDay) {
      lastDay = day
      week = weekOf(day)
    }
    if (!weekStart.has(week)) weekStart.set(week, index)
    weeks.set(week, grow(weeks.get(week), week, bar, exact))
    days.set(day, grow(days.get(day), day, bar, exact))
  })
  return { all, weeks, days, weekStart }
}

/** The week before `week` that has bars; undefined when the data does not reach one. */
function weekBefore(span: Span, week: string): Stretch | undefined {
  let found: Stretch | undefined
  for (const [key, stretch] of span.weeks) if (key < week && (!found || key > found.key)) found = stretch
  return found
}

/** The first bar of a week that passes a test. */
function firstInWeek(span: Span, week: string, test: (bar: Bar) => boolean): { at: number; exact: boolean } | null {
  for (let index = span.weekStart.get(week) ?? span.all.length; index < span.all.length; index++) {
    const { bar, exact } = span.all[index]!
    if (test(bar)) return { at: bar.t, exact }
  }
  return null
}

/** The first bar of a week that trades through a price: above it for a high, below it for a low. */
function takenInWeek(span: Span, week: string, price: number, high: boolean): { at: number; exact: boolean } | null {
  return firstInWeek(span, week, (bar) => (high ? bar.h > price : bar.l < price))
}

// ---------------------------------------------------------------- the groups

function weekGroup(span: Span, last: number, lastAt: number, digits: number): ReadGroup | null {
  const week = span.weeks.get(weekOf(tradeDay(lastAt)))
  if (!week) return null
  const items: ReadItem[] = []
  const none = { state: '', tone: 'none' as const }
  items.push({
    key: 'range',
    label: 'Week so far',
    value: `${priceText(week.lo, digits)} to ${priceText(week.hi, digits)}`,
    ...none,
    text: `High ${weekWhen(week.hiAt, week.hiExact)}, low ${weekWhen(week.loAt, week.loExact)}: ${priceText(week.hi - week.lo, digits)} points from top to bottom.`
  })
  if (week.hi > week.lo) {
    const middle = (week.hi + week.lo) / 2
    const share = Math.round(((last - week.lo) / (week.hi - week.lo)) * 100)
    const half = last > middle ? 'Upper half of the range (premium)' : last < middle ? 'Lower half of the range (discount)' : 'At the middle of the range'
    items.push({
      key: 'place',
      label: 'Where price is in it',
      value: `${share}%`,
      ...none,
      text: `${half}: ${share}% of the way up from the week's low. The midpoint is ${priceText(middle, digits)}${last === middle ? '' : `, ${away(last, middle, digits)} the last price`}.`
    })
  }
  const opening = ctParts(week.openAt)
  const onTheOpen = week.openExact && opening.weekday === 0 && opening.minutes === GLOBEX_OPEN_MIN
  items.push({
    key: 'open',
    label: onTheOpen ? "Week's open" : "Week's first price",
    value: priceText(week.open, digits),
    ...none,
    text: `${
      onTheOpen
        ? 'Sunday 5:00 PM.'
        : week.openExact
          ? `The feed's first bar of the week is ${weekWhen(week.openAt, true)}, not the open itself.`
          : `From the hourly bar that began ${weekWhen(week.openAt, true)}; the feed can miss the first minutes after the open.`
    } Price is ${away(week.open, last, digits)} it.`
  })
  const before = weekBefore(span, week.key)
  if (before) {
    const gap = week.open - before.close
    let text = `Last week closed at ${priceText(before.close, digits)}; this week's first price was ${priceText(week.open, digits)}.`
    if (gap === 0) text += ' No gap.'
    else {
      // Closed once price trades back to where last week ended: down to it after a gap up, up to it after a gap down.
      const close = before.close
      const back = firstInWeek(span, week.key, (bar) => (gap > 0 ? bar.l <= close : bar.h >= close))
      text += back ? ` Price traded back to last week's close ${weekWhen(back.at, back.exact)}.` : " Price has not traded back to last week's close."
    }
    items.push({ key: 'gap', label: 'Weekend gap', value: gap === 0 ? '0' : signed(gap, digits), ...none, text })
    for (const high of [true, false]) {
      const price = high ? before.hi : before.lo
      const taken = takenInWeek(span, week.key, price, high)
      items.push({
        key: high ? 'pwh' : 'pwl',
        label: high ? "Last week's high" : "Last week's low",
        value: priceText(price, digits),
        state: taken ? 'Taken' : 'Holding',
        tone: 'none',
        text: taken ? `Taken ${weekWhen(taken.at, taken.exact)}. Price is ${away(price, last, digits)} it now.` : `Not taken this week. ${capital(away(last, price, digits))} the last price.`
      })
    }
  }
  return { key: 'week', title: 'The week', items, note: 'A week runs from Sunday 5:00 PM to Friday 4:00 PM Chicago.' }
}

/** The opening prices the feed has a bar for at the exact minute, in the trading day of the last bar. */
function opensGroup(bars: readonly Bar[], last: number, lastAt: number, digits: number): ReadGroup | null {
  const today = tradeDay(lastAt)
  const wanted: ReadonlyArray<readonly [key: string, minute: number, label: string, what: string, missing: string]> = [
    ['day', GLOBEX_OPEN_MIN, '5:00 PM open', 'Where the trading day began.', 'the 5:00 PM open'],
    ['midnight', 23 * 60, 'Midnight open', 'Midnight in New York, 11:00 PM Chicago.', 'the midnight New York open (11:00 PM Chicago)'],
    ['cash', 8 * 60 + 30, '8:30 AM open', 'The New York stock market opens (9:30 AM there).', 'the 8:30 AM open']
  ]
  // Minutes into the trading day, which starts at 5:00 PM.
  const into = (minute: number): number => (minute - GLOBEX_OPEN_MIN + 1440) % 1440
  const nowInto = into(ctMinutes(lastAt))
  const found = new Map<number, Bar>()
  for (let index = bars.length - 1; index >= 0 && tradeDay(bars[index]!.t) === today; index--) {
    const bar = bars[index]!
    // The bar that opens the minute, on the minute.
    if (bar.t % MINUTE_MS === 0) found.set(ctMinutes(bar.t), bar)
  }
  const items: ReadItem[] = []
  const left: string[] = []
  for (const [key, minute, label, what, missing] of wanted) {
    if (into(minute) > nowInto) continue
    const bar = found.get(minute)
    if (!bar) {
      left.push(missing)
      continue
    }
    items.push({ key, label, value: priceText(bar.o, digits), state: '', tone: 'none', text: `${what} Price is ${away(bar.o, last, digits)} it.` })
  }
  if (items.length === 0 && left.length === 0) return null
  const note = left.length === 0 ? '' : `The feed has no bar for ${left.join(' or ')} in this trading day, so ${left.length === 1 ? 'it is' : 'they are'} left out, not estimated.`
  return { key: 'opens', title: 'Opening prices', items, note }
}

function phaseOf(ms: number): string {
  const parts = ctParts(ms)
  return sessionPhase(parts.weekday, parts.minutes)
}

function rangeGroup(span: Span, set: LevelSet, lastAt: number, digits: number): ReadGroup | null {
  const today = tradeDay(lastAt)
  const day = span.days.get(today)
  if (!day) return null
  const items: ReadItem[] = []
  const none = { state: '', tone: 'none' as const }
  const range = day.hi - day.lo
  items.push({
    key: 'day',
    label: 'Today so far',
    value: `${priceText(range, digits)} points`,
    ...none,
    text: `High ${priceText(day.hi, digits)} ${atWhen(day.hiAt, lastAt)} (${phaseOf(day.hiAt)}), low ${priceText(day.lo, digits)} ${atWhen(day.loAt, lastAt)} (${phaseOf(day.loAt)}).`
  })
  const finished = [...span.days.values()].filter((stretch) => stretch.key < today && stretch.closeAt - stretch.openAt >= FULL_DAY_MS).slice(-USUAL_DAYS)
  if (finished.length >= USUAL_MIN_DAYS) {
    const usual = finished.reduce((sum, stretch) => sum + (stretch.hi - stretch.lo), 0) / finished.length
    if (usual > 0) {
      items.push({
        key: 'usual',
        label: 'Against the usual day',
        value: `${Math.round((range / usual) * 100)}%`,
        ...none,
        text: `The last ${finished.length} full trading days averaged ${priceText(usual, digits)} points from high to low. Today has covered ${Math.round((range / usual) * 100)}% of that.`
      })
    }
  }
  const pair = (key: string, label: string, highKey: LevelKey, lowKey: LevelKey, more: string): void => {
    const high = set.levels.find((level) => level.key === highKey)
    const low = set.levels.find((level) => level.key === lowKey)
    if (!high || !low) return
    items.push({
      key,
      label,
      value: `${priceText(high.price - low.price, digits)} points`,
      ...none,
      text: `${priceText(low.price, digits)} to ${priceText(high.price, digits)}${high.state === 'forming' ? ', still forming' : ''}${more}.`
    })
  }
  pair('previous', "Previous day's session", 'pdh', 'pdl', '')
  pair('asia', 'Asia range', 'asiaHigh', 'asiaLow', '')
  pair('london', 'London range', 'londonHigh', 'londonLow', '')
  return { key: 'range', title: 'Range', items, note: 'A trading day runs from 5:00 PM to 4:00 PM Chicago.' }
}

/** The moment a series' bars reach to: the end of its last bar. */
const endOf = (series: ReadSeries): number => {
  const final = series.bars[series.bars.length - 1]
  return final ? Math.floor(final.t / (series.minutes * MINUTE_MS)) * series.minutes * MINUTE_MS + series.minutes * MINUTE_MS : Number.NEGATIVE_INFINITY
}

function pairGroup(chart: ReadSeries, other: ReadSeries, rules: SessionRules, now: number): ReadGroup | null {
  if (other.bars.length === 0) return null
  // Both are read through the same moment: the end of the last whole bar both have.
  const size = Math.max(chart.minutes, other.minutes) * MINUTE_MS
  const cut = Math.floor(Math.min(endOf(chart), endOf(other)) / size) * size
  const upTo = (series: ReadSeries): Bar[] => series.bars.filter((bar) => bar.t + series.minutes * MINUTE_MS <= cut)
  const mineBars = upTo(chart)
  const theirBars = upTo(other)
  const mine = sessionLevels(mineBars, rules)
  const theirs = sessionLevels(theirBars, rules)
  const items: ReadItem[] = []
  const none = { state: '', tone: 'none' as const }
  if (chart.changePct !== null && other.changePct !== null) {
    const pct = (value: number): string => signed(value, 2, '%')
    const apart = Math.abs(chart.changePct - other.changePct)
    const stronger = chart.changePct > other.changePct ? chart.symbol : other.symbol
    items.push({
      key: 'strength',
      label: `Since ${chart.closeAt == null ? "yesterday's" : whoseDay(chart.closeAt, now)} close`,
      value: '',
      ...none,
      text: `${chart.symbol} ${pct(chart.changePct)}, ${other.symbol} ${pct(other.changePct)}: ${apart < TOGETHER_PCT ? 'the two are moving together' : `${stronger} is the stronger of the two`}.`
    })
  }
  if (!mine || !theirs || cut <= 0) return items.length > 0 ? { key: 'pair', title: `${chart.symbol} and ${other.symbol}`, items, note: '' } : null

  interface Side {
    name: string
    price: number
    digits: number
    takenAt: number | null
    /** Whether the time it was taken is a minute's. */
    exact: boolean
    last: number
  }
  const compared: Array<{ label: string; a: Side; b: Side }> = []
  for (const key of LEVEL_ORDER) {
    const a = mine.levels.find((level) => level.key === key)
    const b = theirs.levels.find((level) => level.key === key)
    if (!a || !b || a.state !== 'set' || b.state !== 'set') continue
    compared.push({
      label: a.label,
      a: { name: chart.symbol, price: a.price, digits: chart.digits, takenAt: a.takenAt, exact: chart.minutes === 1, last: mine.last },
      b: { name: other.symbol, price: b.price, digits: other.digits, takenAt: b.takenAt, exact: other.minutes === 1, last: theirs.last }
    })
  }
  // Last week's high and low, where both reach back to it.
  const mineSpan = spanOf(mineBars, chart.hourly)
  const theirSpan = spanOf(theirBars, other.hourly)
  const week = weekOf(tradeDay(mine.lastAt))
  const mineBefore = weekBefore(mineSpan, week)
  const theirBefore = weekBefore(theirSpan, week)
  if (mineBefore && theirBefore && mineBefore.key === theirBefore.key) {
    for (const high of [true, false]) {
      const a = takenInWeek(mineSpan, week, high ? mineBefore.hi : mineBefore.lo, high)
      const b = takenInWeek(theirSpan, week, high ? theirBefore.hi : theirBefore.lo, high)
      compared.push({
        label: high ? "last week's high" : "last week's low",
        a: { name: chart.symbol, price: high ? mineBefore.hi : mineBefore.lo, digits: chart.digits, takenAt: a?.at ?? null, exact: false, last: mine.last },
        b: { name: other.symbol, price: high ? theirBefore.hi : theirBefore.lo, digits: other.digits, takenAt: b?.at ?? null, exact: false, last: theirs.last }
      })
    }
  }
  const both: string[] = []
  const neither: string[] = []
  for (const { label, a, b } of compared) {
    if ((a.takenAt === null) === (b.takenAt === null)) {
      ;(a.takenAt === null ? neither : both).push(label)
      continue
    }
    const took = a.takenAt === null ? b : a
    const left = a.takenAt === null ? a : b
    items.push({
      key: `split-${label}`,
      label: capital(label),
      value: '',
      state: 'Split',
      tone: 'swept',
      text: `${took.name} took its ${label}${took.exact ? ` (${when(took.takenAt!, cut - MINUTE_MS)})` : ''}; ${left.name} has not taken its own (${priceText(left.price, left.digits)}, ${priceText(Math.abs(left.price - left.last), left.digits)} away).`
    })
  }
  if (both.length > 0) items.push({ key: 'both', label: 'Both took', value: '', ...none, text: `${both.join(', ')}.` })
  if (neither.length > 0) items.push({ key: 'neither', label: 'Neither took', value: '', ...none, text: `${neither.join(', ')}.` })
  if (items.length === 0) return null
  const split = items.some((item) => item.state === 'Split')
  return {
    key: 'pair',
    title: `${chart.symbol} and ${other.symbol}`,
    items,
    note: `Each against its own levels, both through ${ctClockLabel(cut)}.${split ? ' One index taking a level the other leaves is what ICT calls an SMT divergence.' : ''}`
  }
}

interface Draw {
  name: string
  price: number
}

/** How many untaken highs and lows are named on each side of the last price. */
const DRAWS_EACH = 3

/**
 * The session highs and lows of the trading days before the last one that no later bar has traded
 * through: "Tue Asia High". The day before's own session is left to PDH and PDL, and a session
 * the bars do not cover from its start is not measured.
 */
function olderDraws(bars: readonly Bar[], rules: SessionRules): { highs: Draw[]; lows: Draw[] } {
  interface Made {
    day: string
    name: string
    hi: number
    lo: number
    end: number
    whole: boolean
  }
  const windows: ReadonlyArray<readonly [name: string, start: number, end: number]> = [
    ['Asia', rules.asiaStart, rules.asiaEnd],
    ['London', rules.londonStart, rules.londonEnd],
    ['NY', rules.dayStart, rules.dayEnd]
  ]
  const made: Made[] = []
  const open = new Map<string, Made>()
  const first = bars[0]
  if (!first) return { highs: [], lows: [] }
  bars.forEach((bar, index) => {
    const day = tradeDay(bar.t)
    const minute = ctMinutes(bar.t)
    for (const [name, start, end] of windows) {
      const inside = start < end ? minute >= start && minute < end : minute >= start || minute < end
      if (!inside) continue
      const key = `${day}\n${name}`
      let span = open.get(key)
      if (!span) {
        // The moment this window opened: the bars must reach back to it, or its high and low are not the session's.
        const opened = bar.t - ((minute - start + 1440) % 1440) * MINUTE_MS
        span = { day, name, hi: bar.h, lo: bar.l, end: index, whole: first.t <= opened }
        open.set(key, span)
        made.push(span)
      }
      if (bar.h > span.hi) span.hi = bar.h
      if (bar.l < span.lo) span.lo = bar.l
      span.end = index
    }
  })
  // The highest high and the lowest low from each bar on.
  const highAfter = new Float64Array(bars.length + 1).fill(Number.NEGATIVE_INFINITY)
  const lowAfter = new Float64Array(bars.length + 1).fill(Number.POSITIVE_INFINITY)
  for (let index = bars.length - 1; index >= 0; index--) {
    highAfter[index] = Math.max(highAfter[index + 1]!, bars[index]!.h)
    lowAfter[index] = Math.min(lowAfter[index + 1]!, bars[index]!.l)
  }
  const today = tradeDay(bars[bars.length - 1]!.t)
  let dayBefore = ''
  for (const span of made) if (span.name === 'NY' && span.day < today && span.day > dayBefore) dayBefore = span.day
  const highs: Draw[] = []
  const lows: Draw[] = []
  for (const span of made) {
    if (!span.whole || span.day >= today || (span.name === 'NY' && span.day === dayBefore)) continue
    // A week ago has the same weekday as today: from there on a day goes by its date.
    const label = `${daysBetween(span.day, today) >= 6 ? dateLabel(span.day) : weekdayLabel(span.day)} ${span.name}`
    if (highAfter[span.end + 1]! <= span.hi) highs.push({ name: `${label} High`, price: span.hi })
    if (lowAfter[span.end + 1]! >= span.lo) lows.push({ name: `${label} Low`, price: span.lo })
  }
  return { highs, lows }
}

/** The highs above and the lows below that price has not traded through, the nearest first. */
function draws(set: LevelSet, span: Span, bars: readonly Bar[], rules: SessionRules, digits: number): ReadItem[] {
  const week = span.weeks.get(weekOf(tradeDay(set.lastAt)))
  const before = week ? weekBefore(span, week.key) : undefined
  const older = olderDraws(bars, rules)
  const pick = (high: boolean): ReadItem => {
    // In the order they are named when two share a price: today's levels, earlier days', the week's, last week's.
    const found: Draw[] = []
    for (const level of set.levels) {
      if (HIGHS.has(level.key) === high && level.state === 'set' && level.takenAt === null) found.push({ name: level.label, price: level.price })
    }
    found.push(...(high ? older.highs : older.lows))
    if (week) found.push({ name: high ? "this week's high" : "this week's low", price: high ? week.hi : week.lo })
    if (week && before && (high ? week.hi <= before.hi : week.lo >= before.lo)) found.push({ name: high ? "last week's high" : "last week's low", price: high ? before.hi : before.lo })
    const sided = found.filter((item) => (high ? item.price > set.last : item.price < set.last))
    // One line a price: the first name given stands for it.
    const seen = new Set<number>()
    const each = sided.filter((item) => (seen.has(item.price) ? false : (seen.add(item.price), true)))
    each.sort((a, b) => (high ? a.price - b.price : b.price - a.price))
    const label = high ? 'Untaken highs above' : 'Untaken lows below'
    const key = high ? 'above' : 'below'
    if (each.length === 0) {
      return { key, label, value: '', state: '', tone: 'none', text: `None. Price is at the ${high ? 'top' : 'bottom'} of everything measured here.` }
    }
    const told = each.slice(0, DRAWS_EACH).map((item, index) => {
      const name = index === 0 ? capital(item.name) : item.name
      return `${name} ${priceText(item.price, digits)} (${priceText(Math.abs(item.price - set.last), digits)} ${high ? 'above' : 'below'})`
    })
    return { key, label, value: priceText(each[0]!.price, digits), state: '', tone: 'none', text: `${told.join('; ')}.` }
  }
  return [pick(true), pick(false)]
}

/**
 * The read for the contract on the chart; null when it has no bars. `chart.bars` are one-minute
 * bars in time order (gaps are fine).
 */
export function chartRead(input: ReadInput): ChartRead | null {
  const { chart, other } = input
  const rules = input.rules ?? DEFAULT_RULES
  const set = sessionLevels(chart.bars, rules)
  if (!set) return null
  const { digits } = chart
  const now = input.now ?? set.lastAt
  const span = spanOf(chart.bars, chart.hourly)
  const groups: ReadGroup[] = []
  groups.push({
    key: 'now',
    title: 'Where price is',
    items: [
      { key: 'last', label: chart.symbol, value: priceText(set.last, digits), state: '', tone: 'none', text: `As of ${whenLabel(set.lastAt, now)} Chicago. ${phaseOf(set.lastAt)}.` },
      ...draws(set, span, chart.bars, rules, digits)
    ],
    note: 'Untaken: no bar has traded through it since it was made. Earlier days go back as far as the one-minute bars do, about seven trading days.'
  })
  const levels = [...set.levels].sort((a, b) => b.price - a.price)
  if (levels.length > 0) {
    groups.push({
      key: 'levels',
      title: 'Session highs and lows',
      items: levels.map((level) => levelItem(level, set, chart.bars, digits, rules)),
      note: 'Taken means traded through, not touched. Swept means taken and back inside. A five-minute close counts once its five minutes are over.'
    })
  }
  const week = weekGroup(span, set.last, set.lastAt, digits)
  if (week) groups.push(week)
  const opens = opensGroup(chart.bars, set.last, set.lastAt, digits)
  if (opens) groups.push(opens)
  const range = rangeGroup(span, set, set.lastAt, digits)
  if (range) groups.push(range)
  const pair = other ? pairGroup(chart, other, rules, now) : null
  if (pair) groups.push(pair)
  return { symbol: chart.symbol, asOf: set.lastAt, groups }
}

/** The read as plain text, to paste into a note. */
export function readText(read: ChartRead): string {
  const lines: string[] = [`${read.symbol}, ${dayLabel(ctParts(read.asOf).day)}, ${ctClockLabel(read.asOf)} Chicago (prices delayed 10 to 15 minutes)`]
  for (const group of read.groups) {
    lines.push('', group.title.toUpperCase())
    for (const item of group.items) {
      const head = [item.label, item.value].filter((part) => part !== '').join(' ')
      lines.push(`${head}${item.state === '' ? '' : ` [${item.state}]`}: ${item.text}`)
    }
    if (group.note !== '') lines.push(`(${group.note})`)
  }
  return lines.join('\n')
}
