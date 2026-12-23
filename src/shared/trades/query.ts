/**
 * The questions every view asks of the entries: which ones (the lens), in what order, under which
 * headings, and what they add up to. Pure and synchronous: the window holds every entry and works
 * all of this out on the spot, so nothing derived is ever stored.
 *
 * Three rules hold in every function here:
 *   - a draft or a trashed entry is never in a result, and neither is a trading day's own record;
 *   - something he watched and did not take is in the lists, and in no money, win-rate or R sum;
 *     so is a trade only said (math.ts `isSaidOnly`: typed by him or told to Q) until a file
 *     confirms it, and so are words with no trade in them: only an import makes a trade;
 *   - a time only counts when he gave it (a default time places nothing).
 */
import { INSTRUMENT_KEYS, type InstrumentKey } from '../risk'
import { fold, highlight, tokenize, type Segment } from '../search'
import { accountKey, entryInScope, entryNet, inNoFigure, inScope, isSaidOnly, isTradeLike, legAccounts, legContracts, markOf, outcomeOf, planOf, realizedR, type EntryNet, type View } from './math'
import { MINUTES_PER_DAY, WEEKDAY_KEYS, addDays, dayRollMinutes, hasLegacyTradingDay, inWindow, journalClock, mondayOf, monthKey, periodRange, sessionOf, tradingDayAt, weekKey, weekdayOf, windowsAt } from './time'
import { TIMEFRAMES, type Cents, type ClockMinutes, type DayKey, type Dimension, type Entry, type EntryData, type Filter, type JournalConfig, type Leg, type Lens, type R100, type ScalarField, type Scope, type SortField, type SortKey } from './types'

// ---------------------------------------------------------------- the context

export type Tell = 'first' | 'second' | 'third-plus' | 'after-loss' | 'quick-reentry' | 'big-size' | 'outside-window'
export const TELLS: readonly Tell[] = ['first', 'second', 'third-plus', 'after-loss', 'quick-reentry', 'big-size', 'outside-window']

/** What the functions here need to know besides the entries themselves. Make one with `queryContext`. */
export interface QueryContext {
  config: JournalConfig
  /** Today's trading day: the period of the lens is counted from it. */
  today: DayKey
  /** The lens's accounts: money is added over these, and only these are account groups. */
  scope: Scope
  /** Set inside one account's group (an account id, or 'unnamed'): only that account's legs carry money there. */
  account: string | null
  /** The tells of every entry, by id, worked out once over all his entries (they need the entries around each one). */
  tells: ReadonlyMap<string, readonly Tell[]>
}

const ALL: Scope = { type: 'all' }

/** `entries` is everything he has logged (not the lens result): tells look at the day and at the trades before. */
export function queryContext(config: JournalConfig, entries: readonly Entry[], today: DayKey, scope: Scope = ALL): QueryContext {
  return { config, today, scope, account: null, tells: allTells(entries, { config, scope }) }
}

/** In no view and no figure: the unsent text of the box, anything in the Trash, and a day's own record (math.ts `isTradeLike`). */
export const isLive = (entry: Entry): boolean => entry.deletedAt === null && !entry.data.draft && isTradeLike(entry)

/**
 * Counted in money, win rate and R: live and actually taken, which only a platform's file shows
 * (not a missed setup, not a trade only said, not words with no trade in them: math.ts `inNoFigure`).
 */
export const isCounted = (entry: Entry): boolean => isLive(entry) && !inNoFigure(entry.data)

/**
 * The number each trade of one day goes by, "Trade 2", from that day's entries in time order: the
 * trades that count (`isCounted`), from 1, the ones the day's count and its tells ("first") count.
 * A trade only said, a setup he did not take and a note are in the day's list with no number: on
 * a day of "short MES 6918 at 9:35" (typed), "felt tired today" and a long from the file at 10:05,
 * the long is Trade 1 of 1.
 */
export function tradeNumbers(dayEntries: readonly Entry[]): Map<string, number> {
  const numbers = new Map<string, number>()
  for (const entry of dayEntries) if (isCounted(entry)) numbers.set(entry.id, numbers.size + 1)
  return numbers
}

// ---------------------------------------------------------------- time of an entry

const given = (data: EntryData, field: 'entryMin' | 'exitMin' | 'window', value: ClockMinutes | null): ClockMinutes | null => (value !== null && data.origins[field]?.from !== 'default' ? value : null)

/** When it started, if he gave a time: the In time of a trade, the start of a run's window. */
export function realStartMin(data: EntryData): ClockMinutes | null {
  const entry = given(data, 'entryMin', data.entryMin)
  const window = given(data, 'window', data.windowStartMin)
  return data.kind === 'run' ? window ?? entry : entry ?? window
}

/** When it ended, if he gave a time. */
export function realEndMin(data: EntryData): ClockMinutes | null {
  const exit = given(data, 'exitMin', data.exitMin)
  const window = given(data, 'window', data.windowEndMin)
  return data.kind === 'run' ? window ?? exit : exit ?? window
}

/** Minutes since the evening open on the journal's clock. */
function intoDay(min: ClockMinutes, zone: string, data: EntryData): number {
  const place = (min - dayRollMinutes(zone) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  // An older Chicago import filed at 17:xx on the prior day stays after that day's morning.
  return place < 60 && hasLegacyTradingDay(data, zone) ? place + MINUTES_PER_DAY : place
}

const placeCache = new WeakMap<EntryData, { zone: string; place: number }>()

/**
 * Where an entry sits inside its trading day: by the time he gave; without one, by the moment he
 * logged it when that was the same trading day (he logs close to the trade); otherwise at the end.
 * Remembered per entry, since reading the journal's clock is the slow part of sorting (an entry's
 * data is replaced on every edit, never changed in place, so what is remembered cannot go stale).
 */
function placeInDay(data: EntryData, zone: string): number {
  const cached = placeCache.get(data)
  if (cached && cached.zone === zone) return cached.place
  const start = realStartMin(data)
  let place = 2 * MINUTES_PER_DAY
  if (start !== null) place = intoDay(start, zone, data)
  else if (tradingDayAt(data.loggedAt, zone) === data.day) place = intoDay(journalClock(data.loggedAt, zone).minutes, zone, data)
  placeCache.set(data, { zone, place })
  return place
}

/** Time order: the trading day, the place in it, then the order he logged them in. */
export function compareWhen(a: Entry, b: Entry, zone: string): number {
  if (a.data.day !== b.data.day) return a.data.day < b.data.day ? -1 : 1
  return placeInDay(a.data, zone) - placeInDay(b.data, zone) || a.data.loggedAt - b.data.loggedAt
}

// ---------------------------------------------------------------- tells

/** Minis count ten micros, so a size can be compared across the two. */
export const microsPer = (instrument: InstrumentKey | null): number => (instrument === 'ES' || instrument === 'NQ' ? 10 : 1)

/** How big he traded, in micro contracts over every account taken; null when a size is not known. */
export function sizeOf(data: EntryData): number | null {
  const taken = data.legs.filter((leg) => leg.status === 'taken')
  if (taken.length === 0) return data.contracts === null ? null : data.contracts * microsPer(data.instrument)
  let size = 0
  for (const leg of taken) {
    const contracts = legContracts(leg, data)
    if (contracts === null) return null
    size += contracts * legAccounts(leg) * microsPer(leg.instrument ?? data.instrument)
  }
  return size
}

/** Back in quickly: under this many minutes after the last exit. The one meaning of it in Stats and in Q. */
export const QUICK_REENTRY_MIN = 15
const BIG_SIZE_LOOKS_BACK = 20
const BIG_SIZE_NEEDS = 5

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** A value he said or typed: one the app filled in by default (last time's contract, the log time) is not his. */
const said = (data: EntryData, field: ScalarField, value: unknown): boolean => value !== null && data.origins[field]?.from !== 'default'

/**
 * Whether an entry is about a trade at all: a contract, a direction, a price, a time, a result,
 * a setup, a confluence, a count of trades, or an account whose part is not the default (skipped,
 * missed by the copier, or with its own money). A paragraph about how the morning felt has none,
 * and takes no place in the day's order.
 */
export function hasTradeFacts(data: EntryData): boolean {
  if (realStartMin(data) !== null || realEndMin(data) !== null) return true
  const scalars: Array<[ScalarField, unknown]> = [
    ['instrument', data.instrument], ['direction', data.direction], ['setup', data.setup],
    ['entryPrice', data.entryPrice], ['stopPrice', data.stopPrice], ['targetPrice', data.targetPrice], ['exitPrice', data.exitPrice],
    ['stopDistance', data.stopDistance], ['resultPoints', data.resultPoints], ['outcome', data.outcome], ['r', data.r],
    ['tradeCount', data.tradeCountMin], ['winners', data.winners], ['losers', data.losers], ['breakevens', data.breakevens]
  ]
  if (scalars.some(([field, value]) => said(data, field, value))) return true
  if (data.confluences.some((item) => item.origin?.from !== 'default')) return true
  return data.legs.some((leg) => leg.status !== 'taken' || leg.netCents !== null)
}

/** In the day's order (first, second, after a loss, back in quickly): about a trade, and at a time he gave. */
const inSequence = (entry: Entry): boolean => realStartMin(entry.data) !== null && hasTradeFacts(entry.data)

/**
 * The tells of one entry, given where it stands: its place among the day's timed trades (0 first;
 * null when it has no time of its own, so no place can be known), the timed trade before it that
 * day, and the sizes of the (up to 20) entries before it, unknown sizes as null.
 */
function tellsAt(entry: Entry, place: number | null, before: Entry | null, sizesBefore: ReadonlyArray<number | null>, view: View): Tell[] {
  const tells: Tell[] = []
  const { profile } = view.config
  const start = realStartMin(entry.data)
  if (place !== null && start !== null) {
    tells.push(place === 0 ? 'first' : place === 1 ? 'second' : 'third-plus')
    if (before) {
      if (markOf(before, view) === 'down') tells.push('after-loss')
      const last = realEndMin(before.data) ?? realStartMin(before.data)
      if (last !== null) {
        const zone = profile.timeZone
        const gap = intoDay(start, zone, entry.data) - intoDay(last, zone, before.data)
        if (gap >= 0 && gap < QUICK_REENTRY_MIN) tells.push('quick-reentry')
      }
    }
  }
  const size = sizeOf(entry.data)
  const known = sizesBefore.filter((value): value is number => value !== null)
  // At least 1.5 times the median, compared in whole numbers.
  if (size !== null && known.length >= BIG_SIZE_NEEDS && size * 2 >= median(known) * 3) tells.push('big-size')
  const window = profile.tradingWindow
  if (window && start !== null && !inWindow(start, window)) tells.push('outside-window')
  return tells
}

/** Every counted entry's tells in one pass over the entries in time order. A loss is one of the accounts in view, as the row above it shows. */
function allTells(entries: readonly Entry[], view: View): Map<string, Tell[]> {
  const zone = view.config.profile.timeZone
  const ordered = entries.filter((entry) => isCounted(entry) && hasTradeFacts(entry.data)).sort((a, b) => compareWhen(a, b, zone))
  const tells = new Map<string, Tell[]>()
  const sizes: Array<number | null> = []
  let before: Entry | null = null
  let place = 0
  for (const entry of ordered) {
    if (before && before.data.day !== entry.data.day) {
      before = null
      place = 0
    }
    const timed = inSequence(entry)
    tells.set(entry.id, tellsAt(entry, timed ? place : null, timed ? before : null, sizes.slice(-BIG_SIZE_LOOKS_BACK), view))
    sizes.push(sizeOf(entry.data))
    if (timed) {
      before = entry
      place++
    }
  }
  return tells
}

/**
 * Things about an entry that are only visible next to the others:
 *   first, second, third-plus   its place among that day's timed trades;
 *   after-loss      the timed trade before it that day lost;
 *   quick-reentry   under 15 minutes after the last one;
 *   big-size        at least 1.5 times the median size of the 20 entries before it (5 must have a size);
 *   outside-window  its time is outside "my time window".
 * The first three need a time he gave, on this entry and on the ones it is placed among: a time
 * guessed from when he logged it would put trades in an order he never said. An entry with no
 * trade in it (hasTradeFacts) has no tells and takes no place.
 * `dayEntries` are that day's entries, `history` everything logged (only what came before is used).
 * Something he did not take has no tells.
 */
export function tellsOf(entry: Entry, dayEntries: readonly Entry[], history: readonly Entry[], config: View['config']): Tell[] {
  if (!isCounted(entry) || !hasTradeFacts(entry.data)) return []
  const zone = config.profile.timeZone
  const earlier = (other: Entry): boolean => other.id !== entry.id && isCounted(other) && hasTradeFacts(other.data) && compareWhen(other, entry, zone) < 0
  const sameDay = dayEntries.filter((other) => other.data.day === entry.data.day && inSequence(other) && earlier(other)).sort((a, b) => compareWhen(a, b, zone))
  const sizes = history
    .filter(earlier)
    .sort((a, b) => compareWhen(a, b, zone))
    .slice(-BIG_SIZE_LOOKS_BACK)
    .map((other) => sizeOf(other.data))
  const timed = inSequence(entry)
  return tellsAt(entry, timed ? sameDay.length : null, timed ? sameDay[sameDay.length - 1] ?? null : null, sizes, { config })
}

// ---------------------------------------------------------------- group keys

export const ALL_DIMENSIONS: readonly Dimension[] = [
  'day', 'week', 'month', 'weekday', 'hour', 'setup', 'confluence', 'timeframe', 'session', 'killzone', 'account', 'market',
  'instrument', 'direction', 'bias', 'outcome', 'mark', 'plan', 'rule', 'state', 'mistake', 'kind', 'reviewed', 'tell', 'pictures', 'noted'
]

/** Dimensions where one entry can stand under several headings, so groups overlap and their totals must not be added. */
export const MULTI_VALUED: ReadonlySet<Dimension> = new Set<Dimension>(['confluence', 'timeframe', 'killzone', 'account', 'rule', 'state', 'mistake', 'tell'])

const NONE = ['none']
const pad = (value: number): string => String(value).padStart(2, '0')
const unique = (keys: string[]): string[] => (keys.length === 0 ? NONE : [...new Set(keys)])

/**
 * The headings an entry stands under for a dimension. Always at least one key: an entry with
 * nothing to say for the dimension is under 'none' (a plan with no answer: 'unanswered'), so
 * grouping never loses a row and "not this" filters can name the empty case.
 */
export function groupKeysOf(entry: Entry, dim: Dimension, ctx: QueryContext): string[] {
  const data = entry.data
  switch (dim) {
    case 'day':
      return [data.day]
    case 'week':
      return [weekKey(data.day)]
    case 'month':
      return [monthKey(data.day)]
    case 'weekday':
      return [WEEKDAY_KEYS[weekdayOf(data.day)]!]
    case 'hour': {
      const start = realStartMin(data)
      return start === null ? NONE : [pad(Math.floor(start / 60))]
    }
    case 'setup':
      return data.setup === null ? NONE : [data.setup]
    case 'confluence':
      return unique(data.confluences.map((item) => item.id))
    case 'timeframe':
      return unique(data.timeframes.map((item) => item.id))
    case 'state':
      return unique(data.states.map((item) => item.id))
    case 'mistake':
      return unique(data.mistakes.map((item) => item.id))
    case 'session':
      return [sessionKey(data, ctx.config) ?? 'none']
    case 'killzone': {
      const start = realStartMin(data)
      if (start === null) return NONE
      const zones = windowsAt(start, ctx.config.windows, 'killzone')
      return zones.length === 0 ? ['outside'] : zones.map((zone) => zone.id)
    }
    case 'account':
      return unique(data.legs.filter((leg) => leg.status === 'taken' && inScope(leg, ctx.scope, ctx.config)).map(accountKey))
    case 'market':
      return [data.instrument === 'ES' || data.instrument === 'MES' ? 'sp' : data.instrument === 'NQ' || data.instrument === 'MNQ' ? 'nq' : 'none']
    case 'instrument':
      return [data.instrument ?? 'none']
    case 'direction':
      return [data.direction ?? 'none']
    case 'bias':
      return [data.bias ?? 'none']
    case 'outcome':
      // Something he did not take has no result of his own, whatever the paragraph says it would have done;
      // a trade only said (typed, or told to Q) has none until a file confirms it.
      return [inNoFigure(data) ? 'none' : data.kind === 'run' ? 'run' : outcomeOf(data, ctx) ?? 'none']
    case 'mark':
      // Up, down or flat as the tape and the Process boxes have it: a run by the sign of its money, else of its R.
      return [markOf(data, ctx)]
    case 'plan': {
      const status = planOf(data).status
      return [status === 'none' ? 'unanswered' : status]
    }
    case 'rule':
      return unique(data.rules.filter((rule) => rule.answer === 'followed' || rule.answer === 'broken').map((rule) => `${rule.ruleId}:${rule.answer}`))
    case 'kind':
      // What the entry is to the figures: one he did not take, one only said (typed, or told to Q:
      // math.ts `isSaidOnly`), words with no trade in them (a note), else one trade or several.
      return [data.missed ? 'missed' : isSaidOnly(data) ? 'said' : inNoFigure(data) ? 'note' : data.kind]
    case 'reviewed':
      return [data.review.lookedAt !== null ? 'yes' : 'no']
    case 'pictures':
      return [data.shots.length > 0 ? 'yes' : 'no']
    case 'noted':
      return [isNoted(data) ? 'yes' : 'no']
    case 'starred':
      return [data.starredAt != null ? 'yes' : 'no']
    case 'name':
      return [nameKey(data) ?? 'none']
    case 'tell':
      return unique([...(ctx.tells.get(entry.id) ?? [])])
  }
}

/**
 * The key his own name for a trade is grouped under: the name without regard to case, accents or
 * spacing, so "London sweep" and "london  sweep" stand together. Null for a trade he has not named.
 */
export function nameKey(data: Pick<EntryData, 'label'>): string | null {
  const key = fold(data.label ?? '').replace(/\s+/g, ' ').trim()
  return key === '' || key === 'none' ? null : key
}

/** What joins the confluences of a combination in its key. No list id can hold it (sanitize.ts LIST_ID). */
const TOGETHER_JOIN = '+'

/**
 * "Confluences together": every pair and every triple of the confluences an entry holds, each as
 * one key (the ids in order, joined by '+'). An entry with two confluences gives one key, with
 * three it gives four (three pairs and the triple), and with fewer than two it gives none. A
 * confluence written twice on an entry counts once, so an entry is under a combination once.
 */
export function togetherKeysOf(data: Pick<EntryData, 'confluences'>): string[] {
  const ids = [...new Set(data.confluences.map((item) => item.id))].sort()
  const keys: string[] = []
  for (let a = 0; a < ids.length; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      keys.push(`${ids[a]}${TOGETHER_JOIN}${ids[b]}`)
    }
  }
  for (let a = 0; a < ids.length; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      for (let c = b + 1; c < ids.length; c++) keys.push(`${ids[a]}${TOGETHER_JOIN}${ids[b]}${TOGETHER_JOIN}${ids[c]}`)
    }
  }
  return keys
}

/** The confluences of a combination's key, in the key's order. */
export function togetherIds(key: string): string[] {
  return key.split(TOGETHER_JOIN).filter(Boolean)
}

/** "FVG + Liquidity sweep": a combination by its confluences' names, in the order of his list. */
export function togetherLabel(key: string, ctx: Pick<QueryContext, 'config' | 'today'>): string {
  const place = new Map(ctx.config.confluences.map((item, index) => [item.id, index]))
  const at = (id: string): number => place.get(id) ?? ctx.config.confluences.length
  return togetherIds(key)
    .sort((a, b) => at(a) - at(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map((id) => labelOf('confluence', id, ctx))
    .join(' + ')
}

/**
 * Whether an entry has anything of his on it: words, a setup, a confluence, a state or a mistake.
 * An imported trade has its numbers from the file and is not noted until he adds one of these.
 */
export function isNoted(data: Pick<EntryData, 'rawText' | 'setup' | 'confluences' | 'states' | 'mistakes'>): boolean {
  return data.rawText.trim() !== '' || data.setup !== null || data.confluences.length > 0 || data.states.length > 0 || data.mistakes.length > 0
}

/** The session said in words; otherwise the one holding a time he gave. */
export function sessionKey(data: EntryData, config: Pick<JournalConfig, 'windows'>): string | null {
  if (data.session !== null) return data.session
  const start = realStartMin(data)
  return start === null ? null : sessionOf({ session: null, kind: 'trade', entryMin: start, windowStartMin: null }, config.windows)
}

// ---------------------------------------------------------------- labels

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const

/** "Thu Nov 19"; the year is added when it is not the year of `beside` (today, or the entry it is compared with). */
export function dayLabel(day: DayKey, beside?: DayKey): string {
  const month = Number(day.slice(5, 7))
  const text = `${WEEKDAY_SHORT[weekdayOf(day)]} ${MONTH_SHORT[month - 1] ?? day.slice(5, 7)} ${Number(day.slice(8, 10))}`
  return beside !== undefined && beside.slice(0, 4) !== day.slice(0, 4) ? `${text}, ${day.slice(0, 4)}` : text
}

/** The Monday of an ISO week key ('2026-W47'); null when the key is not one. */
export function mondayOfWeek(week: string): DayKey | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(week)
  if (!match) return null
  // 4 January is always in week 1.
  return addDays(mondayOf(`${match[1]}-01-04`), (Number(match[2]) - 1) * 7)
}

const EMPTY_LABEL: Partial<Record<Dimension, string>> = {
  hour: 'No time',
  setup: 'No setup',
  confluence: 'No confluence',
  timeframe: 'No timeframe',
  session: 'No session',
  killzone: 'No time',
  account: 'No account',
  market: 'No market',
  instrument: 'No market',
  direction: 'No direction',
  bias: 'No bias',
  outcome: 'No result',
  mark: 'No result',
  rule: 'No rule answered',
  state: 'No state',
  mistake: 'No mistake',
  tell: 'No tell',
  name: 'No name'
}

const FIXED_LABELS: Partial<Record<Dimension, Record<string, string>>> = {
  market: { sp: 'S&P', nq: 'Nasdaq' },
  direction: { long: 'Long', short: 'Short' },
  bias: { bullish: 'Bullish', bearish: 'Bearish', neutral: 'Neutral' },
  outcome: { win: 'Win', loss: 'Loss', breakeven: 'Breakeven', run: 'Run' },
  mark: { up: 'Up', down: 'Down', flat: 'Flat' },
  plan: { followed: 'Plan followed', broke: 'Broke a rule', unanswered: 'Not answered' },
  kind: { trade: 'One trade', run: 'Several', missed: 'Didn’t take it', said: 'Said only', note: 'Note' },
  reviewed: { yes: 'Looked at', no: 'Not looked at yet' },
  pictures: { yes: 'With pictures', no: 'No pictures' },
  noted: { yes: 'With notes', no: 'Needs notes' },
  starred: { yes: 'Starred', no: 'Not starred' },
  killzone: { outside: 'Outside the killzones' },
  account: { unnamed: 'Not named yet' },
  tell: {
    first: 'First of the day',
    second: 'Second of the day',
    'third-plus': 'Third or later',
    'after-loss': 'After a loss',
    'quick-reentry': 'Back in within 15 minutes',
    'big-size': 'Bigger size than usual',
    'outside-window': 'Outside my time window'
  }
}

const nameIn = (list: ReadonlyArray<{ id: string; name: string }>, id: string): string | undefined => list.find((item) => item.id === id)?.name

/** The words shown for a group key. A key nothing is known about (a list item since removed) is shown as it is. */
export function labelOf(dim: Dimension, key: string, ctx: Pick<QueryContext, 'config' | 'today'>): string {
  if (key === 'none' && EMPTY_LABEL[dim]) return EMPTY_LABEL[dim]
  const fixed = FIXED_LABELS[dim]?.[key]
  if (fixed) return fixed
  const config = ctx.config
  switch (dim) {
    case 'day':
      return dayLabel(key, ctx.today)
    case 'week': {
      const monday = mondayOfWeek(key)
      return monday ? `Week of ${dayLabel(monday, ctx.today).slice(4)}` : key
    }
    case 'month': {
      const month = MONTH_LONG[Number(key.slice(5, 7)) - 1]
      return month ? `${month} ${key.slice(0, 4)}` : key
    }
    case 'weekday': {
      const index = (WEEKDAY_KEYS as readonly string[]).indexOf(key)
      return index === -1 ? key : WEEKDAY_LONG[index]!
    }
    case 'hour':
      return `${key}:00`
    case 'setup':
      return nameIn(config.setups, key) ?? key
    case 'confluence':
      return nameIn(config.confluences, key) ?? key
    case 'state':
      return nameIn(config.states, key) ?? key
    case 'mistake':
      return nameIn(config.mistakes, key) ?? key
    case 'session':
    case 'killzone':
      return nameIn(config.windows, key) ?? key
    case 'account':
      return nameIn(config.accounts, key) ?? key
    case 'rule': {
      const cut = key.lastIndexOf(':')
      const text = config.rules.find((rule) => rule.id === key.slice(0, cut))?.text ?? key.slice(0, cut)
      return `${text}: ${key.slice(cut + 1) === 'followed' ? 'followed' : 'not this time'}`
    }
    default:
      return key
  }
}

// ---------------------------------------------------------------- the lens

function matchesFilter(entry: Entry, filter: Filter, ctx: QueryContext): boolean {
  // A filter with nothing chosen yet filters nothing.
  if (filter.values.length === 0) return true
  const keys = groupKeysOf(entry, filter.dim, ctx)
  return filter.values.some((value) => keys.includes(value)) !== filter.not
}

/** The test a lens puts every entry to: live, with a taken leg on its accounts, in its period, and through every filter. */
function lensTest(lens: Lens, ctx: QueryContext): (entry: Entry) => boolean {
  const range = periodRange(lens.period, ctx.today)
  const scoped = ctx.scope === lens.scope ? ctx : { ...ctx, scope: lens.scope }
  return (entry) => {
    if (!isLive(entry) || !entryInScope(entry.data, lens.scope, ctx.config)) return false
    if (range && (entry.data.day < range.from || entry.data.day > range.to)) return false
    return lens.filters.every((filter) => matchesFilter(entry, filter, scoped))
  }
}

export function matchesLens(entry: Entry, lens: Lens, ctx: QueryContext): boolean {
  return lensTest(lens, ctx)(entry)
}

/** The entries inside the lens, in the order given. */
export function filterEntries(entries: readonly Entry[], lens: Lens, ctx: QueryContext): Entry[] {
  return entries.filter(lensTest(lens, ctx))
}

// ---------------------------------------------------------------- money, R and the tally of one entry

/** An entry's money over the lens's accounts (inside one account's group: on that account alone). */
export function netOf(entry: Entry, ctx: View): EntryNet {
  return entryNet(entry.data, ctx)
}

/** The R of one trade he took. A run has many trades and no single R, so it has none here; nor has a trade only said (typed, or told to Q). */
export function tradeR(entry: Entry, ctx: View): R100 | null {
  return inNoFigure(entry.data) || entry.data.kind !== 'trade' ? null : realizedR(entry.data, ctx)
}

export interface Tally {
  wins: number
  losses: number
  breakevens: number
  /** false: nothing to count (no outcome, a run without its winners and losers, not taken, or no file brought it). */
  counted: boolean
}

/**
 * What an entry adds to "13W 7L 2BE": one trade adds its outcome; a run adds the winners, losers
 * and breakevens he stated, and nothing when he stated none (they are never guessed from its money).
 */
export function tallyOf(entry: Entry, ctx: View): Tally {
  const data = entry.data
  if (inNoFigure(data)) return { wins: 0, losses: 0, breakevens: 0, counted: false }
  if (data.kind === 'run') {
    const counted = data.winners !== null || data.losers !== null || data.breakevens !== null
    return { wins: data.winners ?? 0, losses: data.losers ?? 0, breakevens: data.breakevens ?? 0, counted }
  }
  const outcome = outcomeOf(data, ctx)
  return { wins: outcome === 'win' ? 1 : 0, losses: outcome === 'loss' ? 1 : 0, breakevens: outcome === 'breakeven' ? 1 : 0, counted: outcome !== null }
}

/**
 * How many trades an entry is in a count of trades. One trade is one. Several logged as one count
 * as the number he gave (the least of "4 or 5"), and never as fewer than the winners, losers and
 * breakevens he gave for them: "1 trade, 1 win and 2 losses" cannot be. 0 for what counts nowhere.
 */
export function tradesIn(entry: Entry): number {
  const data = entry.data
  if (inNoFigure(data)) return 0
  if (data.kind !== 'run') return 1
  return Math.max(1, data.tradeCountMin ?? data.tradeCountMax ?? 1, (data.winners ?? 0) + (data.losers ?? 0) + (data.breakevens ?? 0))
}

// ---------------------------------------------------------------- the summary line

/** What a list of entries adds up to: 23 trades, 13 won and 7 lost, +$3,240, and +6.5R from 21 of them. */
export interface Summary {
  /** Every entry in the list, the ones he did not take included. */
  entries: number
  /** Of those, how many he did not take: they are in none of the figures below. */
  missed: number
  /** Of those, how many are only said (typed by him or told to Q), no file has confirmed them yet: they are in none of the figures below either. */
  said: number
  /** Of those, how many hold no trade at all (words or pictures with no trade fact, no file behind them): in none of the figures below. */
  wordsOnly: number
  /** The trades they are, what the figures are about: one each, several logged as one by how many they were (`tradesIn`). Wins, losses and breakevens are never more. */
  trades: number
  /** Accounts with a money result, added over the entries. */
  accountResults: number
  wins: number
  losses: number
  breakevens: number
  /**
   * R added over the single trades that have one (runs have no R of their own), and how many they
   * are. Fewer than `trades`: only a part of the result (`partOfR`), never to be shown as the result.
   */
  r: R100
  rTrades: number
  net: Cents
  /** Entries with any money result. */
  netEntries: number
  /** Some entry's money is not the whole story (a taken leg without a result). */
  partial: boolean
  /** Some of the money is before fees: they are not known, and he has not set his fee. */
  beforeFees: boolean
  /** Some of the money is after its fees (with `beforeFees`: only some of it is before them). */
  afterFees: boolean
}

/**
 * Whether the R of a list tells only a part of it: some of its trades have an R and some have
 * none (no stop is known). Such a total is not how the day went: the day's money tells that. The
 * trades without one are often the ones he managed best, their stop long past the entry.
 */
export function partOfR(summary: Pick<Summary, 'rTrades' | 'trades'>): boolean {
  return summary.rTrades > 0 && summary.rTrades < summary.trades
}

export function summarize(entries: readonly Entry[], ctx: QueryContext): Summary {
  const sum: Summary = { entries: 0, missed: 0, said: 0, wordsOnly: 0, trades: 0, accountResults: 0, wins: 0, losses: 0, breakevens: 0, r: 0, rTrades: 0, net: 0, netEntries: 0, partial: false, beforeFees: false, afterFees: false }
  for (const entry of entries) {
    if (!isLive(entry)) continue
    sum.entries++
    if (entry.data.missed) {
      sum.missed++
      continue
    }
    if (isSaidOnly(entry.data)) {
      sum.said++
      continue
    }
    // Words with no trade in them ("felt tired today"): a note, never a trade.
    if (inNoFigure(entry.data)) {
      sum.wordsOnly++
      continue
    }
    sum.trades += tradesIn(entry)
    const tally = tallyOf(entry, ctx)
    sum.wins += tally.wins
    sum.losses += tally.losses
    sum.breakevens += tally.breakevens
    const r = tradeR(entry, ctx)
    if (r !== null) {
      sum.r += r
      sum.rTrades++
    }
    const net = netOf(entry, ctx)
    if (net.known) {
      sum.net += net.cents
      sum.netEntries++
      sum.accountResults += net.accountResults
      sum.partial ||= net.partial
      sum.beforeFees ||= net.beforeFees
      sum.afterFees ||= net.afterFees
    }
  }
  return sum
}

// ---------------------------------------------------------------- sorting

/** What an entry is sorted by for a field; null (nothing to sort by) always goes last, whichever way the column points. */
function sortValue(entry: Entry, by: SortField, ctx: QueryContext): number | string | null {
  const data = entry.data
  switch (by) {
    case 'when':
      // Handled by compareWhen.
      return null
    case 'logged':
      return data.loggedAt
    case 'net': {
      const net = netOf(entry, ctx)
      return net.known ? net.cents : null
    }
    case 'r':
      return inNoFigure(data) ? null : realizedR(data, ctx)
    case 'setup':
      return data.setup === null ? null : fold(labelOf('setup', data.setup, ctx))
    case 'market':
      return data.instrument
    case 'plan': {
      const plan = planOf(data)
      return plan.answered === 0 ? null : plan.followed / plan.answered
    }
    case 'accounts': {
      let accounts = 0
      for (const leg of data.legs) if (leg.status === 'taken' && inScope(leg, ctx.scope, ctx.config)) accounts += legAccounts(leg)
      return accounts === 0 ? null : accounts
    }
  }
}

/**
 * A new array in the order of the keys: the first key decides, the next breaks its ties, and
 * entries equal on every key keep the order they came in (so sorting twice never shuffles rows).
 */
export function sortEntries(entries: readonly Entry[], keys: readonly SortKey[], ctx: QueryContext): Entry[] {
  const live = entries.filter(isLive)
  if (keys.length === 0) return live
  const zone = ctx.config.profile.timeZone
  const rows = live.map((entry) => ({ entry, values: keys.map((key) => sortValue(entry, key.by, ctx)) }))
  rows.sort((a, b) => {
    for (let index = 0; index < keys.length; index++) {
      const key = keys[index]!
      const turn = key.dir === 'desc' ? -1 : 1
      if (key.by === 'when') {
        const order = compareWhen(a.entry, b.entry, zone)
        if (order !== 0) return order * turn
        continue
      }
      const left = a.values[index] ?? null
      const right = b.values[index] ?? null
      if (left === right) continue
      if (left === null) return 1
      if (right === null) return -1
      return (left < right ? -1 : 1) * turn
    }
    return 0
  })
  return rows.map((row) => row.entry)
}

// ---------------------------------------------------------------- grouping

export interface Group {
  key: string
  label: string
  entries: Entry[]
  /** The group's own summary line. In an account's group the money is that account's alone. */
  summary: Summary
  /** Set for an account's group; `groupContext` narrows the money to it. */
  account: string | null
}

export interface Grouping {
  dim: Dimension
  groups: Group[]
  /** The dimension can put one entry under several headings. */
  multi: boolean
  /** Some entry here is under more than one heading: rows repeat, so the groups do not add up to a grand total. */
  overlapping: boolean
}

/** The context for figures inside one group. */
export function groupContext(group: Pick<Group, 'account'>, ctx: QueryContext): QueryContext {
  return group.account === null ? ctx : { ...ctx, account: group.account }
}

/** Dimensions whose headings follow the order of the rows (so the Log's sort also orders its day groups). */
const TIME_DIMENSIONS: ReadonlySet<Dimension> = new Set<Dimension>(['day', 'week', 'month'])

/** The natural order of a dimension's keys, when it has one. */
function fixedOrder(dim: Dimension, config: JournalConfig): readonly string[] | null {
  switch (dim) {
    case 'weekday':
      return ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
    case 'hour':
      return Array.from({ length: 24 }, (_, hour) => pad(hour))
    case 'timeframe':
      return TIMEFRAMES
    case 'session':
    case 'killzone':
      return config.windows.map((window) => window.id)
    case 'market':
      return ['sp', 'nq']
    case 'instrument':
      return INSTRUMENT_KEYS
    case 'direction':
      return ['long', 'short']
    case 'bias':
      return ['bullish', 'bearish', 'neutral']
    case 'outcome':
      return ['win', 'loss', 'breakeven', 'run']
    case 'mark':
      return ['up', 'down', 'flat']
    case 'plan':
      return ['followed', 'broke', 'unanswered']
    case 'kind':
      return ['trade', 'run', 'missed', 'said', 'note']
    case 'reviewed':
    case 'pictures':
    case 'noted':
    case 'starred':
      return ['yes', 'no']
    case 'tell':
      return TELLS
    default:
      return null
  }
}

/** His own lists have no natural order: their groups go by how many entries they hold, then by the list. */
function listOrder(dim: Dimension, config: JournalConfig): readonly string[] {
  switch (dim) {
    case 'setup':
      return config.setups.map((item) => item.id)
    case 'confluence':
      return config.confluences.map((item) => item.id)
    case 'state':
      return config.states.map((item) => item.id)
    case 'mistake':
      return config.mistakes.map((item) => item.id)
    case 'account':
      return config.accounts.map((item) => item.id)
    case 'rule':
      return config.rules.flatMap((rule) => [`${rule.id}:followed`, `${rule.id}:broken`])
    default:
      return []
  }
}

/** 'none' is always the last heading, 'outside' just before it. */
const tail = (key: string): number => (key === 'none' ? 2 : key === 'outside' ? 1 : 0)

/**
 * The entries under their headings for a dimension. Days, weeks and months come in the order of
 * the rows given; dimensions with a natural order (weekdays, sessions, outcomes) in that order;
 * his own lists by how many entries each heading holds, never by how they performed.
 */
export function groupEntries(entries: readonly Entry[], dim: Dimension, ctx: QueryContext): Grouping {
  const byKey = new Map<string, Entry[]>()
  let overlapping = false
  for (const entry of entries) {
    if (!isLive(entry)) continue
    const keys = groupKeysOf(entry, dim, ctx)
    if (keys.length > 1) overlapping = true
    for (const key of keys) {
      const list = byKey.get(key)
      if (list) list.push(entry)
      else byKey.set(key, [entry])
    }
  }
  const keys = [...byKey.keys()]
  if (!TIME_DIMENSIONS.has(dim)) {
    const fixed = fixedOrder(dim, ctx.config)
    const order = fixed ?? listOrder(dim, ctx.config)
    const rank = new Map(order.map((key, index) => [key, index]))
    const seen = new Map(keys.map((key, index) => [key, index]))
    const at = (key: string): number => rank.get(key) ?? order.length + seen.get(key)!
    keys.sort((a, b) => tail(a) - tail(b) || (fixed ? 0 : byKey.get(b)!.length - byKey.get(a)!.length) || at(a) - at(b))
  }
  const groups = keys.map((key): Group => {
    const account = dim === 'account' && key !== 'none' ? key : null
    const list = byKey.get(key)!
    return { key, label: labelOf(dim, key, ctx), entries: list, summary: summarize(list, groupContext({ account }, ctx)), account }
  })
  return { dim, groups, multi: MULTI_VALUED.has(dim), overlapping }
}

// ---------------------------------------------------------------- facets

export interface Facet {
  dim: Dimension
  key: string
  label: string
  count: number
}

/** Every value the entries have, with how many entries have it: what "+ Filter" offers. Per dimension, the most common first. */
export function facetCounts(entries: readonly Entry[], ctx: QueryContext, dims: readonly Dimension[] = ALL_DIMENSIONS): Facet[] {
  const live = entries.filter(isLive)
  const facets: Facet[] = []
  for (const dim of dims) {
    const counts = new Map<string, number>()
    for (const entry of live) for (const key of groupKeysOf(entry, dim, ctx)) counts.set(key, (counts.get(key) ?? 0) + 1)
    const rows = [...counts].map(([key, count]): Facet => ({ dim, key, label: labelOf(dim, key, ctx), count }))
    // Stable, so equal counts stay in the order they were first met.
    facets.push(...rows.sort((a, b) => b.count - a.count))
  }
  return facets
}

// ---------------------------------------------------------------- search

/** "Thu Nov 19 · MES long · Silver Bullet": only the parts the entry has. */
export function headlineOf(entry: Entry, ctx: Pick<QueryContext, 'config' | 'today'>): string {
  const data = entry.data
  const market = [data.instrument, data.direction].filter(Boolean).join(' ')
  return [dayLabel(data.day, ctx.today), market, data.setup === null ? '' : labelOf('setup', data.setup, ctx)].filter(Boolean).join(' · ')
}

export interface EntrySearchResult {
  id: string
  day: DayKey
  label: Segment[]
  snippet: Segment[]
  /** Where the snippet's words came from. */
  source: 'paragraph' | 'facts' | 'caption'
  score: number
}

export interface EntrySearchOptions {
  limit?: number
}

const SNIPPET_BEFORE = 40
const SNIPPET_LENGTH = 150

/** A stretch of the text around the first query word found, cut at a word where it can be. */
function snippetAround(text: string, tokens: readonly string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= SNIPPET_LENGTH) return flat
  const folded = fold(flat)
  let first = -1
  for (const token of tokens) {
    const at = folded.indexOf(token)
    if (at !== -1 && (first === -1 || at < first)) first = at
  }
  if (first === -1) return `${flat.slice(0, SNIPPET_LENGTH).trimEnd()}…`
  let start = Math.max(0, first - SNIPPET_BEFORE)
  if (start > 0) {
    const space = flat.indexOf(' ', start)
    if (space !== -1 && space < first) start = space + 1
  }
  const end = Math.min(flat.length, start + SNIPPET_LENGTH)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`
}

/**
 * Word search over the paragraphs, the days and the facts (setup, confluences, mistakes, states,
 * session, captions, the lesson line). Every query word must be somewhere in the entry. A match
 * in the headline ranks first, then the facts, then the paragraph; ties go to the more recent
 * trade. With no query words: every entry, the most recent first.
 */
export function searchEntries(entries: readonly Entry[], query: string, ctx: QueryContext, options: EntrySearchOptions = {}): EntrySearchResult[] {
  const tokens = tokenize(query)
  const config = ctx.config
  const found: Array<{ entry: Entry; result: EntrySearchResult }> = []
  for (const entry of entries) {
    if (!isLive(entry)) continue
    const data = entry.data
    const headline = headlineOf(entry, ctx)
    const session = sessionKey(data, config)
    const facts = [
      ...data.confluences.map((item) => `${item.tf ?? ''} ${labelOf('confluence', item.id, ctx)}`.trim()),
      ...data.mistakes.map((item) => labelOf('mistake', item.id, ctx)),
      ...data.states.map((item) => labelOf('state', item.id, ctx)),
      session === null ? '' : labelOf('session', session, ctx)
    ]
      .filter(Boolean)
      .join(', ')
    const captions = [...data.shots.map((shot) => shot.caption.trim()), data.review.lesson.trim()].filter(Boolean).join('\n')
    // The day key itself is searchable ("2026-11-19") without being shown twice.
    const fHeadline = fold(`${headline} ${data.day}`)
    const fFacts = fold(facts)
    const fBody = fold(data.rawText)
    const fCaptions = fold(captions)

    let score = 0
    let matchedAll = true
    for (const token of tokens) {
      const inHeadline = fHeadline.includes(token)
      const inFacts = fFacts.includes(token)
      const inBody = fBody.includes(token)
      const inCaptions = fCaptions.includes(token)
      if (!inHeadline && !inFacts && !inBody && !inCaptions) {
        matchedAll = false
        break
      }
      score += (inHeadline ? 8 : 0) + (inFacts ? 4 : 0) + (inBody ? 2 : 0) + (inCaptions ? 1 : 0)
    }
    if (!matchedAll) continue

    let source: EntrySearchResult['source'] = 'paragraph'
    let snippetText = data.rawText
    if (tokens.length > 0 && !tokens.some((token) => fBody.includes(token))) {
      if (tokens.some((token) => fFacts.includes(token))) {
        source = 'facts'
        snippetText = facts
      } else if (tokens.some((token) => fCaptions.includes(token))) {
        source = 'caption'
        snippetText = captions
      }
    }
    if (!snippetText.trim()) {
      source = facts ? 'facts' : 'caption'
      snippetText = facts || captions
    }
    found.push({ entry, result: { id: entry.id, day: data.day, label: highlight(headline, tokens), snippet: highlight(snippetAround(snippetText, tokens), tokens), source, score } })
  }
  const zone = config.profile.timeZone
  found.sort((a, b) => b.result.score - a.result.score || compareWhen(b.entry, a.entry, zone))
  const results = found.map((item) => item.result)
  return typeof options.limit === 'number' ? results.slice(0, options.limit) : results
}
