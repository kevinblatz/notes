/**
 * Allow-lists for everything the journal stores. The main process runs these on every write and
 * on every import, so what reaches the database is always a complete, well-formed EntryData or
 * JournalConfig whatever the window, a backup file or an older version sent.
 *
 * The rules are the same everywhere: a field that is not of its type becomes empty (null, '',
 * false or an empty list), never a guess; a number outside its range is dropped, not pulled to
 * the edge (a price of 9 billion is a slip, not 1,000,000); text is capped; lists are capped and
 * hold each item once.
 *
 * A key this file does not name was written by a newer version of the app: an entry, its legs,
 * pictures, review and import mark, and the config keep such a key as it is (`withUnknown`), so his notes
 * file and a backup go through an older version with nothing lost.
 *
 * Pure, and free of the other trades modules: it needs only the contract, the defaults and the
 * check of a chart's fit.
 */
import { INSTRUMENT_KEYS, type InstrumentKey } from '../risk'
import { cleanFit } from './chart/geometry'
import { BUILT_IN_VIEWS, DEFAULT_ARRANGEMENT, DEFAULT_LENS, DEFAULT_TIME_ZONE, defaultJournalConfig } from './defaults'
import { MAX_NOTES_AROUND_MIN } from './notesAround'
import {
  ACCOUNT_COLORS,
  ACCOUNT_KINDS,
  DAY_SHOT_ROLES,
  SHOT_ROLES,
  TIMEFRAMES,
  type Account,
  type AccountGroup,
  type AccountKind,
  type Arrangement,
  type ColumnKey,
  type DayKey,
  type DayNotes,
  type Dimension,
  type EntryConfluence,
  type EntryData,
  type EntryMistake,
  type EntryRule,
  type EntryState,
  type EntryTimeframe,
  type Filter,
  type HeadingKey,
  type ImportMark,
  type ImportPrefs,
  type JournalConfig,
  type JournalUi,
  type Leg,
  type Lens,
  type ListItem,
  type Origin,
  type Period,
  type Phase,
  type Profile,
  type ReaderRecord,
  type SaidMark,
  type Review,
  type Rule,
  type RuleAnswer,
  type SavedView,
  type ScalarField,
  type Scope,
  type Shot,
  type ShotRole,
  type SortField,
  type SortKey,
  type Span,
  type StatsPage,
  type TimeWindow,
  type Timeframe,
  type TradesViewKey,
  type WindowKind,
  type WriteUp
} from './types'

// ---------------------------------------------------------------- limits

/**
 * The paragraph as typed. Far more than a day dictated in one go: nobody is meant to meet it. Words
 * over it are never cut without a word: the window does not send them (`tooLong`), keeps them where
 * he typed them and says so.
 */
export const MAX_PARAGRAPH = 200_000
/** All the words of one entry together (a day and its write-ups). */
const MAX_ENTRY_WORDS = 8_000_000
/** Names: an account, a firm, a list item, a view, the trader. */
export const MAX_NAME = 80
/** A picture's caption, and the one lesson line added in Study. */
export const MAX_CAPTION = 2_000
/** A rule in the trader's words. */
export const MAX_RULE_TEXT = 200
/** A reader key ("pnl:140000/total") or a filter value. */
export const MAX_KEY = 200
export const MAX_LEGS = 200
export const MAX_SHOTS = 40
/** Items in one list field of an entry (confluences, states, mistakes, rules, linked notes). */
export const MAX_ENTRY_LIST = 60
/** Items in one list of the config (rules, setups, windows, views and so on). */
export const MAX_CONFIG_LIST = 500
export const MAX_ACCOUNTS = 200
/** "Also written as" words on one item. */
export const MAX_ALIASES = 40
/** Reader keys remembered on one entry. */
export const MAX_READER_KEYS = 400
/** Prices in hundredths: up to 1,000,000.00 points. */
export const MAX_PRICE = 100_000_000
/** A stop distance or a result in hundredths of a point. */
export const MAX_POINTS = 10_000_000
/** R in hundredths: up to 1,000R either way. */
export const MAX_R100 = 100_000
/** Money in cents: up to a billion dollars either way. */
export const MAX_MONEY_CENTS = 100_000_000_000
/** Contracts on one account. */
export const MAX_ENTRY_CONTRACTS = 100_000
/** Trades in one run, and accounts counted in one unnamed leg. */
export const MAX_COUNT = 1_000
/** The breakeven band: up to 1R. */
export const MAX_BREAKEVEN_BAND = 100
/** The latest moment a JavaScript date can hold. */
const MAX_MOMENT = 8.64e15
/** Accounts whose files supplied one trade (ImportMark.trades). */
export const MAX_MARK_TRADES = 64
/** The names one account has in the platform's files. */
export const MAX_PLATFORM_IDS = 8
/** A contract as a file names it ("MESZ6"). */
const MAX_CONTRACT = 40
/** Chart clocks remembered, and files in Downloads he said "not now" to. */
const MAX_CHART_OFFSETS = 8
export const MAX_DISMISSED = 40
/** "name|size|mtime" of a file: a long file name fits. */
const MAX_FILE_KEY = 400
/** Write-ups kept on one day (each as long as a paragraph may be). */
export const MAX_WRITE_UPS = 1_000
/** Commission and fees for one contract, one side: up to $50. */
export const MAX_FEE_PER_SIDE = 5_000

// ---------------------------------------------------------------- small readers

type Bag = Record<string, unknown>

function bag(value: unknown): Bag | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Bag) : null
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** A whole number from `min` to `max`, or null. Never rounded and never pulled into range. */
function int(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : null
}

/** One line of text: line breaks and tabs become spaces, the ends are trimmed, the length is capped. */
function line(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null
}

/**
 * The app's id alphabet. Ids made by the window (entries, legs, shots, accounts) are UUIDs; ids
 * of the starting lists are short words ('asia', 'fvg', 'all'), so one character is enough here.
 * Entries, pictures and notes are held to the stricter length below.
 */
const LIST_ID = /^[A-Za-z0-9_-]{1,64}$/
/** The same pattern notes and attachments use (content.ts). */
const ROW_ID = /^[A-Za-z0-9_-]{8,64}$/

export function isListId(value: unknown): value is string {
  return typeof value === 'string' && LIST_ID.test(value)
}

/** An id of an entry, an attachment or a note. */
export function isRowId(value: unknown): value is string {
  return typeof value === 'string' && ROW_ID.test(value)
}

/** A name a version of the app would give a key. */
const KEY_NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/
/** The unknown keys of one thing together, as JSON. */
const MAX_UNKNOWN = 64 * 1024
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** `clean` with the keys of `raw` this version does not know. `optional`: the ones it knows and leaves out when they say nothing. */
function withUnknown<T extends object>(clean: T, raw: Bag, optional: readonly string[]): T {
  let extra: Bag | null = null
  let size = 0
  for (const key of Object.keys(raw).sort()) {
    if (key in clean || optional.includes(key) || UNSAFE_KEYS.has(key) || !KEY_NAME.test(key)) continue
    const json = JSON.stringify(raw[key]) as string | undefined
    if (json === undefined || (size += json.length) > MAX_UNKNOWN) continue
    ;(extra ??= {})[key] = JSON.parse(json) as unknown
  }
  return extra ? { ...clean, ...extra } : clean
}

const listId = (value: unknown): string | null => (isListId(value) ? value : null)

/** 'YYYY-MM-DD' naming a day that exists. */
export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return year >= 1970 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * The calendar date of `ms` on the starting clock (New York). Only a stand-in for a day that was
 * missing or unreadable: the window always sends the trading day it worked out itself.
 */
function fallbackDay(ms: number): DayKey {
  try {
    // en-CA writes dates as YYYY-MM-DD.
    const text = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
    if (isDayKey(text)) return text
  } catch {
    // Fall through to the plain date below.
  }
  return new Date(ms).toISOString().slice(0, 10)
}

function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

const minutes = (value: unknown): number | null => int(value, 0, 1439)
const price = (value: unknown): number | null => int(value, 1, MAX_PRICE)
const money = (value: unknown): number | null => int(value, -MAX_MONEY_CENTS, MAX_MONEY_CENTS)
const contracts = (value: unknown): number | null => int(value, 1, MAX_ENTRY_CONTRACTS)
const count = (value: unknown, min: number): number | null => int(value, min, MAX_COUNT)
const instrument = (value: unknown): InstrumentKey | null => oneOf(value, INSTRUMENT_KEYS)
const timeframe = (value: unknown): Timeframe | null => oneOf(value, TIMEFRAMES)
const accountKind = (value: unknown): AccountKind | null => oneOf(value, ACCOUNT_KINDS)

/**
 * Sanitise each item, drop the ones that are not usable, keep the first of any two that share a
 * key, and stop at `max`.
 */
function collect<T>(value: unknown, max: number, read: (item: unknown) => T | null, keyOf: (item: T) => string): T[] {
  const out: T[] = []
  const seen = new Set<string>()
  for (const raw of list(value)) {
    if (out.length >= max) break
    const item = read(raw)
    if (item === null) continue
    const key = keyOf(item)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

/** Short words, each once (ignoring case), empty ones dropped. */
function words(value: unknown, max: number, maxLength: number): string[] {
  return collect(
    value,
    max,
    (item) => line(item, maxLength) || null,
    (item) => item.toLowerCase()
  )
}

/** Free-form keys (reader keys, filter values): kept exactly, only their length is checked. */
function keys(value: unknown, max: number): string[] {
  return collect(
    value,
    max,
    (item) => (typeof item === 'string' && item.length > 0 && item.length <= MAX_KEY ? item : null),
    (item) => item
  )
}

// ---------------------------------------------------------------- an entry

function origin(value: unknown): Origin | undefined {
  const o = bag(value)
  if (!o) return undefined
  if (o.from === 'default') return { from: 'default' }
  if (o.from === 'words' && typeof o.key === 'string' && o.key.length > 0 && o.key.length <= MAX_KEY) return { from: 'words', key: o.key }
  return undefined
}

/** Adds `origin` only when there is one, so an item set by hand has no such key at all. */
function withOrigin<T extends object>(item: T, value: unknown): T & { origin?: Origin } {
  const from = origin(value)
  return from ? { ...item, origin: from } : item
}

function entryTimeframe(value: unknown): EntryTimeframe | null {
  const t = bag(value)
  const id = timeframe(t?.id)
  return t && id ? withOrigin({ id }, t.origin) : null
}

function entryConfluence(value: unknown): EntryConfluence | null {
  const c = bag(value)
  const id = listId(c?.id)
  return c && id ? withOrigin({ id, tf: timeframe(c.tf) }, c.origin) : null
}

const PHASES: readonly Phase[] = ['before', 'during', 'after']

function entryState(value: unknown): EntryState | null {
  const s = bag(value)
  const id = listId(s?.id)
  return s && id ? withOrigin({ id, phase: oneOf(s.phase, PHASES) }, s.origin) : null
}

function entryMistake(value: unknown): EntryMistake | null {
  const m = bag(value)
  const id = listId(m?.id)
  return m && id ? withOrigin({ id }, m.origin) : null
}

const RULE_ANSWERS: readonly RuleAnswer[] = ['followed', 'broken', 'na']

function entryRule(value: unknown): EntryRule | null {
  const r = bag(value)
  const ruleId = listId(r?.ruleId)
  return r && ruleId ? withOrigin({ ruleId, text: line(r.text, MAX_RULE_TEXT), answer: oneOf(r.answer, RULE_ANSWERS) }, r.origin) : null
}

const LEG_STATUSES: readonly Leg['status'][] = ['taken', 'skipped', 'copier-missed']

/** A leg is a named account or a count of unnamed ones, never both; one that is neither is dropped. */
function leg(value: unknown): Leg | null {
  const l = bag(value)
  const id = listId(l?.id)
  if (!l || !id) return null
  const accountId = listId(l.accountId)
  const u = accountId ? null : bag(l.unnamed)
  const unnamedCount = u ? count(u.count, 1) : null
  if (!accountId && unnamedCount === null) return null
  const netCents = money(l.netCents)
  const feesCents = int(l.feesCents, 0, MAX_MONEY_CENTS)
  // Where fees came from means nothing without the fees.
  const feesFrom = feesCents === null ? null : oneOf(l.feesFrom, ['file', 'setting'] as const)
  const sides = count(l.sides, 1)
  const clean = withOrigin(
    {
      id,
      accountId,
      unnamed: u && unnamedCount !== null ? { count: unnamedCount, kind: accountKind(u.kind), firm: line(u.firm, MAX_NAME) || null } : null,
      contracts: contracts(l.contracts),
      instrument: instrument(l.instrument),
      status: oneOf(l.status, LEG_STATUSES) ?? 'taken',
      netCents,
      // Where a net came from means nothing without the net.
      netFrom: netCents === null ? null : oneOf(l.netFrom, ['typed', 'split', 'file'] as const),
      feesCents,
      ...(feesFrom ? { feesFrom } : {}),
      ...(sides !== null ? { sides } : {}),
      // Only Funded is written, as on the entry: a leg of before has no such key at all.
      ...(l.book === 'funded' ? { book: 'funded' as const } : {})
    },
    l.origin
  )
  return withUnknown(clean, l, ['feesFrom', 'sides', 'book', 'origin'])
}

const pixels = (value: unknown): number | null => int(value, 1, 99_999)

const EVERY_SHOT_ROLE: readonly ShotRole[] = [...SHOT_ROLES, ...DAY_SHOT_ROLES]

/**
 * A picture must name a real attachment id; its role falls back to the plainest one. `roles` are
 * the roles its entry may give a picture: 'morning' and 'chart' belong to a day record only.
 * A chart's fit is kept only when every number of it holds (chart/geometry.ts `cleanFit`); a
 * picture without one has no such key, as before fits existed.
 */
function shot(value: unknown, roles: readonly ShotRole[]): Shot | null {
  const s = bag(value)
  const id = listId(s?.id)
  if (!s || !id || !isRowId(s.attachmentId)) return null
  const chart = cleanFit(s.chart)
  const clean = {
    id,
    attachmentId: s.attachmentId,
    role: oneOf(s.role, roles) ?? 'entry',
    caption: line(s.caption, MAX_CAPTION),
    width: pixels(s.width),
    height: pixels(s.height),
    ...(chart ? { chart } : {})
  }
  return withUnknown(clean, s, ['chart'])
}

const tradeShot = (value: unknown): Shot | null => shot(value, SHOT_ROLES)
const dayShot = (value: unknown): Shot | null => shot(value, EVERY_SHOT_ROLE)

const HEADINGS: readonly HeadingKey[] = ['saw', 'why', 'happened', 'felt', 'lesson', 'also']
/** Six headings and the one without a heading; twice that leaves room for a section met twice. */
const MAX_SECTIONS = 14
const MAX_SENTENCES = 4_000

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function writeUp(value: unknown): WriteUp | null {
  const w = bag(value)
  if (!w) return null
  const sections: WriteUp['sections'] = []
  for (const raw of list(w.sections).slice(0, MAX_SECTIONS)) {
    const s = bag(raw)
    if (!s) continue
    const sentences = list(s.sentences)
      .filter((sentence): sentence is string => typeof sentence === 'string' && sentence.length > 0)
      .slice(0, MAX_SENTENCES)
      .map((sentence) => sentence.slice(0, MAX_PARAGRAPH))
    if (sentences.length > 0) sections.push({ heading: oneOf(s.heading, HEADINGS), sentences })
  }
  // Tidying may add a little (a full stop, a fixed word), so it gets some room over the paragraph.
  return { tidy: text(w.tidy, MAX_PARAGRAPH + 2_000), sections, wordsFixed: int(w.wordsFixed, 0, MAX_PARAGRAPH) ?? 0 }
}

function span(value: unknown): Span | null {
  const s = bag(value)
  const from = int(s?.from, 0, MAX_PARAGRAPH)
  const to = int(s?.to, 0, MAX_PARAGRAPH)
  return from !== null && to !== null && from <= to ? { from, to } : null
}

/** Names an object must never take as its own key. */
function readerRecord(value: unknown): ReaderRecord {
  const r = bag(value) ?? {}
  const spans: Record<string, Span[]> = {}
  let kept = 0
  for (const [key, raw] of Object.entries(bag(r.spans) ?? {})) {
    if (kept >= MAX_READER_KEYS) break
    if (key.length === 0 || key.length > MAX_KEY || UNSAFE_KEYS.has(key)) continue
    spans[key] = list(raw)
      .map(span)
      .filter((s): s is Span => s !== null)
      .slice(0, MAX_ENTRY_LIST)
    kept++
  }
  return { applied: keys(r.applied, MAX_READER_KEYS), dismissed: keys(r.dismissed, MAX_READER_KEYS), spans }
}

function review(value: unknown): Review {
  const r = bag(value) ?? {}
  const clean: Review = {
    lookedAt: int(r.lookedAt, 0, MAX_MOMENT),
    takeAgain: oneOf(r.takeAgain, ['yes', 'change', 'no'] as const),
    model: r.model === true,
    lesson: line(r.lesson, MAX_CAPTION)
  }
  return withUnknown(clean, r, [])
}

/** Every single-valued field, so a new one in types.ts cannot be forgotten here. */
const SCALAR_FIELDS: Record<ScalarField, true> = {
  kind: true, missed: true, day: true, entryMin: true, exitMin: true, window: true,
  instrument: true, direction: true, bias: true, session: true, setup: true,
  entryPrice: true, stopPrice: true, targetPrice: true, exitPrice: true, stopDistance: true, resultPoints: true,
  outcome: true, r: true, risk: true, contracts: true, tradeCount: true, winners: true, losers: true, breakevens: true
}

function origins(value: unknown): EntryData['origins'] {
  const o = bag(value) ?? {}
  const out: EntryData['origins'] = {}
  for (const field of Object.keys(SCALAR_FIELDS) as ScalarField[]) {
    const from = Object.hasOwn(o, field) ? origin(o[field]) : undefined
    if (from) out[field] = from
  }
  return out
}

/**
 * The mark of an entry whose numbers a platform's file supplied. It needs its source and the
 * trade's opening moment; anything less is no mark at all (the entry is then an ordinary one).
 */
function importMark(value: unknown): ImportMark | null {
  const m = bag(value)
  const tIn = int(m?.tIn, 0, MAX_MOMENT)
  const source = oneOf(m?.source, ['tradovate', 'tradesyncer'] as const)
  if (!m || source === null || tIn === null) return null
  const tOut = int(m.tOut, 0, MAX_MOMENT)
  const moved = bag(m.stopMoved)
  const clean: ImportMark = {
    source,
    at: int(m.at, 0, MAX_MOMENT) ?? 0,
    contract: line(m.contract, MAX_CONTRACT),
    trades: collect(
      m.trades,
      MAX_MARK_TRADES,
      (raw) => {
        const t = bag(raw)
        // The key is compared exactly on the next import, so it is kept exactly or not at all.
        const key = typeof t?.key === 'string' && t.key.length > 0 && t.key.length <= MAX_KEY ? t.key : null
        return t && key !== null && typeof t.account === 'string' ? { account: line(t.account, MAX_NAME), key } : null
      },
      (t) => t.key
    ),
    tIn,
    // A trade cannot close before it opened.
    tOut: tOut !== null && tOut >= tIn ? tOut : null,
    ...(moved ? { stopMoved: { first: price(moved.first), last: price(moved.last) } } : {}),
    ...(m.undone === true ? { undone: true as const } : {})
  }
  return withUnknown(clean, m, ['stopMoved', 'undone'])
}

/** Q's mark on a trade it kept from his words alone (types.ts `SaidMark`): kept whole or not at all. */
function saidMark(value: unknown): SaidMark | null {
  const m = bag(value)
  const at = moment(m?.at)
  const via = oneOf(m?.via, ['voice', 'typed'] as const)
  return m && at !== null && via !== null ? { at, via } : null
}

/** A moment (ms): any finite number in a date's range, to the whole millisecond; null otherwise. */
function moment(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_MOMENT ? Math.round(value) : null
}

/**
 * A day's own notes: the plan before the open, and every write-up exactly as typed, oldest
 * first (not trimmed: the day reader's spans count from the first character). A write-up with no
 * words, or without an id, is dropped.
 */
function dayNotes(value: unknown, fallbackNow: number): DayNotes {
  const n = bag(value) ?? {}
  const writeUps = collect(
    n.writeUps,
    MAX_WRITE_UPS,
    (raw) => {
      const w = bag(raw)
      const id = listId(w?.id)
      const words = text(w?.text, MAX_PARAGRAPH)
      return w && id && words.trim() !== '' ? { id, at: moment(w.at) ?? fallbackNow, text: words } : null
    },
    (w) => w.id
  )
  // Oldest first; two of the same moment stay in the order sent.
  const ordered = writeUps.map((item, index) => ({ item, index })).sort((a, b) => a.item.at - b.item.at || a.index - b.index)
  return { morning: text(n.morning, MAX_PARAGRAPH), writeUps: ordered.map((each) => each.item) }
}

/** Whether storing this entry would cut words of his: they are more than an entry can keep. */
export function tooLong(data: EntryData): boolean {
  const writeUps = data.dayNotes?.writeUps ?? []
  const words = [data.rawText, data.dayNotes?.morning ?? '', ...writeUps.map((item) => item.text)]
  return writeUps.length > MAX_WRITE_UPS || words.some((part) => part.length > MAX_PARAGRAPH) || words.reduce((sum, part) => sum + part.length, 0) > MAX_ENTRY_WORDS
}

export function emptyDayNotes(): DayNotes {
  return { morning: '', writeUps: [] }
}

/** Keys of an entry that are only there when they say something. */
const OPTIONAL_KEYS: ReadonlyArray<keyof EntryData> = ['imported', 'said', 'starredAt', 'label', 'dayNotes', 'book']

/**
 * A trading day's own record (DAY.md 3): its day, his words about the day as a whole, its
 * pictures and its notes. It is never a trade and never a draft, so every trade field is the
 * empty default whatever was sent.
 */
function dayRecord(d: Bag, fallbackNow: number): EntryData {
  const loggedAt = int(d.loggedAt, 0, MAX_MOMENT) ?? fallbackNow
  const clean: EntryData = {
    draft: false,
    kind: 'day',
    missed: false,
    day: isDayKey(d.day) ? d.day : fallbackDay(loggedAt),
    loggedAt,
    entryMin: null,
    exitMin: null,
    windowStartMin: null,
    windowEndMin: null,
    instrument: null,
    direction: null,
    bias: null,
    session: null,
    setup: null,
    timeframes: [],
    confluences: [],
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
    exitPrice: null,
    stopDistance: null,
    resultPoints: null,
    outcome: null,
    r: null,
    riskCents: null,
    contracts: null,
    legs: [],
    tradeCountMin: null,
    tradeCountMax: null,
    winners: null,
    losers: null,
    breakevens: null,
    rules: [],
    mistakes: [],
    states: [],
    rawText: text(d.rawText, MAX_PARAGRAPH),
    writeUp: null,
    shots: collect(d.shots, MAX_SHOTS, dayShot, (s) => s.id),
    noteIds: [],
    review: review(null),
    reader: readerRecord(null),
    origins: {},
    dayNotes: dayNotes(d.dayNotes, loggedAt),
    // Its calendar (book.ts): only Funded is written, so an Eval page of before comes out as it went in.
    ...(d.book === 'funded' ? { book: 'funded' as const } : {})
  }
  return withUnknown(clean, d, OPTIONAL_KEYS)
}

/**
 * A complete EntryData from anything. `fallbackNow` stands in for a missing log time, and gives
 * the day when none was sent. Ids of setups, sessions, confluences, states, mistakes, rules and
 * accounts are not checked against the config: the lists change over time and an old entry keeps
 * what it had.
 *
 * What 0.3.0 added (a star, a name, an import mark, a chart's fit), Q's said-only mark and the
 * Funded calendar (book.ts) are written only when they are there, so an entry of before comes out
 * exactly as it went in.
 */
export function sanitizeEntryData(input: unknown, fallbackNow: number): EntryData {
  const d = bag(input) ?? {}
  if (d.kind === 'day') return dayRecord(d, fallbackNow)
  const imported = importMark(d.imported)
  const said = saidMark(d.said)
  const starredAt = moment(d.starredAt)
  const label = line(d.label, MAX_NAME)
  const loggedAt = int(d.loggedAt, 0, MAX_MOMENT) ?? fallbackNow
  const tradeCountMin = count(d.tradeCountMin, 1)
  const tradeCountMax = count(d.tradeCountMax, 1)
  const clean: EntryData = {
    draft: d.draft === true,
    kind: d.kind === 'run' ? 'run' : 'trade',
    missed: d.missed === true,

    day: isDayKey(d.day) ? d.day : fallbackDay(loggedAt),
    loggedAt,
    entryMin: minutes(d.entryMin),
    exitMin: minutes(d.exitMin),
    windowStartMin: minutes(d.windowStartMin),
    windowEndMin: minutes(d.windowEndMin),

    instrument: instrument(d.instrument),
    direction: oneOf(d.direction, ['long', 'short'] as const),
    bias: oneOf(d.bias, ['bullish', 'bearish', 'neutral'] as const),
    session: listId(d.session),
    setup: listId(d.setup),
    timeframes: collect(d.timeframes, MAX_ENTRY_LIST, entryTimeframe, (t) => t.id),
    // The same confluence may be there on two timeframes ("5m FVG" and "15m FVG").
    confluences: collect(d.confluences, MAX_ENTRY_LIST, entryConfluence, (c) => `${c.id} ${c.tf ?? ''}`),

    entryPrice: price(d.entryPrice),
    stopPrice: price(d.stopPrice),
    targetPrice: price(d.targetPrice),
    exitPrice: price(d.exitPrice),
    stopDistance: int(d.stopDistance, 1, MAX_POINTS),
    resultPoints: int(d.resultPoints, -MAX_POINTS, MAX_POINTS),

    outcome: oneOf(d.outcome, ['win', 'loss', 'breakeven'] as const),
    r: int(d.r, -MAX_R100, MAX_R100),
    riskCents: int(d.riskCents, 1, MAX_MONEY_CENTS),
    contracts: contracts(d.contracts),
    legs: collect(d.legs, MAX_LEGS, leg, (l) => l.id),

    tradeCountMin,
    // "4 to 5 trades" never reads "5 to 4".
    tradeCountMax: tradeCountMin !== null && tradeCountMax !== null && tradeCountMax < tradeCountMin ? tradeCountMin : tradeCountMax,
    winners: count(d.winners, 0),
    losers: count(d.losers, 0),
    breakevens: count(d.breakevens, 0),

    rules: collect(d.rules, MAX_ENTRY_LIST, entryRule, (r) => r.ruleId),
    mistakes: collect(d.mistakes, MAX_ENTRY_LIST, entryMistake, (m) => m.id),
    // A state may be felt at more than one time ("anxious before, anxious after").
    states: collect(d.states, MAX_ENTRY_LIST, entryState, (s) => `${s.id} ${s.phase ?? ''}`),

    // Exactly as typed: not trimmed, because the reader's spans count from its first character.
    rawText: text(d.rawText, MAX_PARAGRAPH),
    writeUp: writeUp(d.writeUp),
    shots: collect(d.shots, MAX_SHOTS, tradeShot, (s) => s.id),
    noteIds: collect(
      d.noteIds,
      MAX_ENTRY_LIST,
      (id) => (isRowId(id) ? id : null),
      (id) => id
    ),

    review: review(d.review),
    reader: readerRecord(d.reader),
    origins: origins(d.origins),
    // Only when a file supplied the numbers: an entry of before has no such key at all.
    ...(imported ? { imported } : {}),
    ...(said ? { said } : {}),
    ...(starredAt !== null ? { starredAt } : {}),
    ...(label !== '' ? { label } : {}),
    // Only Funded is written: missing is Eval, and any other value reads as Eval.
    ...(d.book === 'funded' ? { book: 'funded' as const } : {})
  }
  return withUnknown(clean, d, OPTIONAL_KEYS)
}

/** Nothing typed and no picture: the only kind of entry that may be thrown away without asking. */
export function isEmptyEntry(data: Pick<EntryData, 'rawText' | 'shots'>): boolean {
  return data.rawText.trim().length === 0 && data.shots.length === 0
}

/** A day record with nothing on it (no words, no pictures, no plan, no write-up): it is shown nowhere. */
export function isEmptyDay(data: Pick<EntryData, 'rawText' | 'shots' | 'dayNotes'>): boolean {
  return isEmptyEntry(data) && (data.dayNotes?.morning ?? '').trim().length === 0 && (data.dayNotes?.writeUps.length ?? 0) === 0
}

/** One line of his naming a trade: line breaks become spaces, the ends are trimmed, at most 80 characters. */
export function cleanLabel(value: string): string {
  return line(value, MAX_NAME)
}

/** The attachments an entry's pictures use, each once. */
export function entryAttachmentIds(data: Pick<EntryData, 'shots'>): string[] {
  return [...new Set(data.shots.map((s) => s.attachmentId))]
}

// ---------------------------------------------------------------- the config

function account(value: unknown): Account | null {
  const a = bag(value)
  const id = listId(a?.id)
  const kind = accountKind(a?.kind)
  if (!a || !id || !kind) return null
  // His own words for the account are kept only when there are some: an account without them
  // stays exactly as it was stored before they existed.
  const aliases = words(a.aliases, MAX_ALIASES, MAX_NAME)
  // The same for its names in the platform's files.
  const platformIds = words(a.platformIds, MAX_PLATFORM_IDS, MAX_NAME)
  const clean: Account = {
    id,
    name: line(a.name, MAX_NAME),
    firm: line(a.firm, MAX_NAME),
    kind,
    sizeCents: int(a.sizeCents, 1, MAX_MONEY_CENTS),
    color: oneOf(a.color, ACCOUNT_COLORS) ?? 'gray',
    archived: a.archived === true,
    ...(aliases.length > 0 ? { aliases } : {}),
    ...(platformIds.length > 0 ? { platformIds } : {})
  }
  return withUnknown(clean, a, ['aliases', 'platformIds'])
}

/** A group lists accounts of this config only, each once. */
function group(value: unknown, known: ReadonlySet<string>): AccountGroup | null {
  const g = bag(value)
  const id = listId(g?.id)
  if (!g || !id) return null
  const members = collect(
    g.members,
    MAX_ACCOUNTS,
    (raw) => {
      const m = bag(raw)
      const accountId = listId(m?.accountId)
      return m && accountId && known.has(accountId) ? { accountId, contracts: contracts(m.contracts) } : null
    },
    (m) => m.accountId
  )
  return { id, name: line(g.name, MAX_NAME), members }
}

function rule(value: unknown): Rule | null {
  const r = bag(value)
  const id = listId(r?.id)
  if (!r || !id) return null
  return {
    id,
    text: line(r.text, MAX_RULE_TEXT),
    aliases: words(r.aliases, MAX_ALIASES, MAX_NAME),
    active: r.active === true,
    archived: r.archived === true,
    auto: oneOf(r.auto, ['time-window', 'with-bias'] as const)
  }
}

function listItem(value: unknown): ListItem | null {
  const i = bag(value)
  const id = listId(i?.id)
  if (!i || !id) return null
  const item: ListItem = { id, name: line(i.name, MAX_NAME), aliases: words(i.aliases, MAX_ALIASES, MAX_NAME), archived: i.archived === true }
  if (Array.isArray(i.strong)) item.strong = words(i.strong, MAX_ALIASES, MAX_NAME)
  return item
}

const WINDOW_KINDS: readonly WindowKind[] = ['session', 'killzone', 'macro']

function timeWindow(value: unknown): TimeWindow | null {
  const w = bag(value)
  const id = listId(w?.id)
  const kind = oneOf(w?.kind, WINDOW_KINDS)
  const startMin = minutes(w?.startMin)
  const endMin = minutes(w?.endMin)
  if (!w || !id || !kind || startMin === null || endMin === null) return null
  return { id, name: line(w.name, MAX_NAME), kind, startMin, endMin }
}

/** Every dimension, so a new one in types.ts cannot be forgotten here. */
const DIMENSIONS: Record<Dimension, true> = {
  starred: true,
  name: true,
  day: true, week: true, month: true, weekday: true, hour: true,
  setup: true, confluence: true, timeframe: true, session: true, killzone: true,
  account: true, market: true, instrument: true, direction: true, bias: true,
  outcome: true, mark: true, plan: true, rule: true, state: true, mistake: true, kind: true, reviewed: true, tell: true, pictures: true, noted: true
}
const SORT_FIELDS: Record<SortField, true> = { when: true, net: true, r: true, setup: true, market: true, plan: true, accounts: true, logged: true }
const COLUMNS: Record<ColumnKey, true> = {
  date: true, time: true, market: true, setup: true, confluences: true, accounts: true, plan: true, mind: true, mistakes: true, r: true, net: true
}
// 'bias' was a view here until 0.4.2 (it is the News tab now): a journal that was left on it opens on the default.
const VIEW_KEYS: readonly TradesViewKey[] = ['log', 'calendar', 'stats', 'study']
const STATS_PAGES: readonly StatsPage[] = ['overview', 'edge', 'process', 'accounts']

function member<T extends string>(value: unknown, table: Record<T, true>): T | null {
  return typeof value === 'string' && Object.hasOwn(table, value) ? (value as T) : null
}

/** A scope that cannot be read is "all accounts": the widest, so nothing is hidden by a slip. */
function scope(value: unknown): Scope {
  const s = bag(value)
  if (s?.type === 'kind') {
    const kind = accountKind(s.kind)
    if (kind) return { type: 'kind', kind }
  } else if (s?.type === 'firm') {
    const firm = line(s.firm, MAX_NAME)
    if (firm) return { type: 'firm', firm }
  } else if (s?.type === 'group') {
    const groupId = listId(s.groupId)
    if (groupId) return { type: 'group', groupId }
  } else if (s?.type === 'accounts') {
    return { type: 'accounts', accountIds: collect(s.accountIds, MAX_ACCOUNTS, listId, (id) => id) }
  }
  return { type: 'all' }
}

const SIMPLE_PERIODS = ['all', 'today', 'week', 'month', 'last-month', 'year'] as const

function period(value: unknown): Period {
  const p = bag(value)
  const simple = oneOf(p?.type, SIMPLE_PERIODS)
  if (simple) return { type: simple }
  if (p?.type === 'range' && isDayKey(p.from) && isDayKey(p.to)) return p.from <= p.to ? { type: 'range', from: p.from, to: p.to } : { type: 'range', from: p.to, to: p.from }
  return { type: 'all' }
}

function filter(value: unknown): Filter | null {
  const f = bag(value)
  const dim = member(f?.dim, DIMENSIONS)
  return f && dim ? { dim, values: keys(f.values, MAX_CONFIG_LIST), not: f.not === true } : null
}

function lens(value: unknown): Lens {
  const l = bag(value)
  if (!l) return structuredClone(DEFAULT_LENS)
  return {
    scope: scope(l.scope),
    period: period(l.period),
    filters: list(l.filters)
      .map(filter)
      .filter((f): f is Filter => f !== null)
      .slice(0, MAX_ENTRY_LIST),
    unit: l.unit === 'r' ? 'r' : 'money'
  }
}

function sortKey(value: unknown): SortKey | null {
  const s = bag(value)
  const by = member(s?.by, SORT_FIELDS)
  return s && by ? { by, dir: s.dir === 'asc' ? 'asc' : 'desc' } : null
}

function arrangement(value: unknown): Arrangement {
  const a = bag(value)
  if (!a) return structuredClone(DEFAULT_ARRANGEMENT)
  return {
    group: member(a.group, DIMENSIONS),
    sort: collect(a.sort, Object.keys(SORT_FIELDS).length, sortKey, (s) => s.by),
    layout: a.layout === 'pictures' ? 'pictures' : 'table',
    columns: Array.isArray(a.columns)
      ? collect(
          a.columns,
          Object.keys(COLUMNS).length,
          (c) => member(c, COLUMNS),
          (c) => c
        )
      : null
  }
}

function savedView(value: unknown): SavedView | null {
  const v = bag(value)
  const id = listId(v?.id)
  if (!v || !id) return null
  return { id, name: line(v.name, MAX_NAME), lens: lens(v.lens), arrangement: arrangement(v.arrangement), builtIn: v.builtIn === true }
}

function profile(value: unknown, base: Profile): Profile {
  const p = bag(value)
  if (!p) return base
  const next: Profile = { ...base }
  if (typeof p.name === 'string') next.name = line(p.name, MAX_NAME)
  if (isTimeZone(p.timeZone)) next.timeZone = p.timeZone
  const band = int(p.breakevenBandR100, 0, MAX_BREAKEVEN_BAND)
  if (band !== null) next.breakevenBandR100 = band
  if (p.tradingWindow === null) next.tradingWindow = null
  else {
    const w = bag(p.tradingWindow)
    const startMin = minutes(w?.startMin)
    const endMin = minutes(w?.endMin)
    if (startMin !== null && endMin !== null) next.tradingWindow = { startMin, endMin }
  }
  // "My usual stop": only when it was sent, so a profile of before stays as it was stored.
  const stop = bag(p.usualStop)
  if (stop) next.usualStop = { sp: int(stop.sp, 1, MAX_POINTS), nq: int(stop.nq, 1, MAX_POINTS) }
  // What 0.3.0 added, each only when it was sent: fees per contract and side for the markets the
  // journal knows, whether his rules are tracked, and whether the clock was compared once.
  const fees = bag(p.feePerSide)
  if (fees) {
    const feePerSide: NonNullable<Profile['feePerSide']> = {}
    for (const key of INSTRUMENT_KEYS) {
      const cents = Object.hasOwn(fees, key) ? int(fees[key], 0, MAX_FEE_PER_SIDE) : null
      if (cents !== null) feePerSide[key] = cents
    }
    next.feePerSide = feePerSide
  }
  if (typeof p.trackRules === 'boolean') next.trackRules = p.trackRules
  if (typeof p.clockChecked === 'boolean') next.clockChecked = p.clockChecked
  // His notes around a trade (notesAround.ts): only when it was sent, both sides whole minutes in range.
  const around = bag(p.notesAround)
  if (around) {
    const beforeMin = int(around.beforeMin, 0, MAX_NOTES_AROUND_MIN)
    const afterMin = int(around.afterMin, 0, MAX_NOTES_AROUND_MIN)
    if (beforeMin !== null && afterMin !== null) next.notesAround = { beforeMin, afterMin }
  }
  return withUnknown(next, p, ['usualStop', 'feePerSide', 'trackRules', 'clockChecked', 'notesAround'])
}

/** What importing remembers. A copy group must be a group of this config; a clock must be one the runtime knows. */
function importPrefs(value: unknown, groups: ReadonlySet<string>): ImportPrefs | null {
  const i = bag(value)
  if (!i) return null
  const copyTo = listId(i.copyTo)
  const dismissed = collect(
    i.dismissed,
    MAX_CONFIG_LIST,
    (item) => (typeof item === 'string' && item.length > 0 && item.length <= MAX_FILE_KEY ? item : null),
    (item) => item
  )
  return {
    copyTo: copyTo !== null && groups.has(copyTo) ? copyTo : null,
    zone: isTimeZone(i.zone) ? i.zone : null,
    // Minutes ahead of UTC: from UTC-12 to UTC+14, most recent first.
    chartOffsets: collect(
      i.chartOffsets,
      MAX_CHART_OFFSETS,
      (item) => int(item, -12 * 60, 14 * 60),
      (item) => String(item)
    ),
    // Newest last: the oldest are the ones let go.
    dismissed: dismissed.slice(-MAX_DISMISSED)
  }
}

/**
 * The saved views as sent, with one addition: a list stored before "Needs your notes" existed
 * gets it, next to its neighbour "Not looked at yet". Built-in views cannot be removed, so a
 * list that has the neighbour and not the new one is simply an older list.
 */
function withNewBuiltIns(views: SavedView[]): SavedView[] {
  const neighbour = views.findIndex((view) => view.builtIn && view.id === 'not-looked-at')
  const added = BUILT_IN_VIEWS.find((view) => view.id === 'needs-notes')
  if (neighbour === -1 || !added || views.some((view) => view.id === 'needs-notes') || views.length >= MAX_CONFIG_LIST) return views
  return [...views.slice(0, neighbour + 1), structuredClone(added), ...views.slice(neighbour + 1)]
}

function ui(value: unknown, base: JournalUi): JournalUi {
  const u = bag(value)
  if (!u) return base
  const clean: JournalUi = {
    view: oneOf(u.view, VIEW_KEYS) ?? base.view,
    lens: u.lens === undefined ? base.lens : lens(u.lens),
    arrangement: u.arrangement === undefined ? base.arrangement : arrangement(u.arrangement),
    activeViewId: u.activeViewId === null ? null : (listId(u.activeViewId) ?? base.activeViewId),
    calendarTint: u.calendarTint === 'plan' ? 'plan' : u.calendarTint === 'money' ? 'money' : base.calendarTint,
    statsPage: oneOf(u.statsPage, STATS_PAGES) ?? base.statsPage,
    // The calendar showing (book.ts): only Funded is written, so a config of before stays as it was stored.
    ...(u.book === 'funded' ? { book: 'funded' as const } : {})
  }
  return withUnknown(clean, u, ['book'])
}

const byId = (item: { id: string }): string => item.id

/**
 * A complete JournalConfig from anything. A part that is missing, or is not of its type, is what
 * a new journal starts with (defaults.ts); a list that is there is taken as sent, so a list the
 * trader emptied stays empty.
 */
export function sanitizeJournalConfig(input: unknown): JournalConfig {
  const base = defaultJournalConfig()
  const c = bag(input)
  if (!c) return base
  const accounts = Array.isArray(c.accounts) ? collect(c.accounts, MAX_ACCOUNTS, account, byId) : base.accounts
  const known = new Set(accounts.map(byId))
  const groups = collect(Array.isArray(c.groups) ? c.groups : base.groups, MAX_CONFIG_LIST, (g) => group(g, known), byId)
  const importing = importPrefs(c.importing, new Set(groups.map(byId)))
  const clean: JournalConfig = {
    version: 1,
    profile: profile(c.profile, base.profile),
    accounts,
    groups,
    rules: Array.isArray(c.rules) ? collect(c.rules, MAX_CONFIG_LIST, rule, byId) : base.rules,
    setups: Array.isArray(c.setups) ? collect(c.setups, MAX_CONFIG_LIST, listItem, byId) : base.setups,
    confluences: Array.isArray(c.confluences) ? collect(c.confluences, MAX_CONFIG_LIST, listItem, byId) : base.confluences,
    states: Array.isArray(c.states) ? collect(c.states, MAX_CONFIG_LIST, listItem, byId) : base.states,
    mistakes: Array.isArray(c.mistakes) ? collect(c.mistakes, MAX_CONFIG_LIST, listItem, byId) : base.mistakes,
    windows: Array.isArray(c.windows) ? collect(c.windows, MAX_CONFIG_LIST, timeWindow, byId) : base.windows,
    views: Array.isArray(c.views) ? withNewBuiltIns(collect(c.views, MAX_CONFIG_LIST, savedView, byId)) : base.views,
    ui: ui(c.ui, base.ui),
    // Missing until he imports for the first time.
    ...(importing ? { importing } : {})
  }
  return withUnknown(clean, c, ['importing'])
}
