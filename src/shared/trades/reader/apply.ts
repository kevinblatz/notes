/**
 * Putting what was read into an entry, and taking it back out. This is the only code that turns
 * a `Suggestion` into field values, so every reader (this one, or any later one) fills an entry
 * the same way.
 *
 * Who owns a value is written beside it:
 *   words     `origin {from: 'words', key}`: the suggestion `key` put it there. Its words are in
 *             `reader.spans[key]` and the key is in `reader.applied`.
 *   default   `origin {from: 'default'}`: carried over or worked out by the app.
 *   by hand   no origin. Nothing here ever changes a value set by hand.
 * A value from words replaces a default or an older value from words, never one set by hand.
 *
 * Money is the one value with no origin of its own (it lives on the legs): while a `pnl:` key is
 * in `reader.applied`, the nets on the legs are that reading shared out, and they are shared out
 * again whenever the legs change. A net typed onto a leg by hand ends that: the key is dropped
 * and every net then stands as typed.
 *
 * An entry whose numbers came from the platform's file (`imported`) is read like any other, with
 * four guards (docs/trade-journal/IMPORT.md 3.2), because the file is a fact and his words are his:
 *   1  it never becomes a run, a trade he did not take or another day, and no count of trades
 *      is put on it;
 *   2  its legs are never added to, removed, resized or given money by words. One exception: an
 *      account said to be skipped or missed by the copier gets that status on its leg when the
 *      leg is not from a file (and is taken again when the words go), or a status leg of its own
 *      when it has none here;
 *   3  outcome, points and money are never filled from words, and R only when it cannot be
 *      worked out from the file's prices and a stop;
 *   4  defaults from "last time" (accounts, size, market) are never put on it or taken off it.
 *
 * Every function returns a new entry and leaves its input alone.
 */
import { everydayEnd } from '../../reading/everydayEnd'
import { INSTRUMENT_KEYS, type InstrumentKey } from '../../risk'
import { DEFAULT_TIME_ZONE } from '../defaults'
import { NO_USUAL_STOP_KEY, autoAnswers, legSize, splitTotal, stopDistanceOf, usualStopOf } from '../math'
import { dayOfTold, isDayKey, parseClock, tradingDayAt } from '../time'
import {
  TIMEFRAMES,
  type AccountKind,
  type Bias,
  type Cents,
  type ClockMinutes,
  type DayKey,
  type Direction,
  type Entry,
  type EntryConfluence,
  type EntryData,
  type EntryKind,
  type EntryMistake,
  type EntryRule,
  type EntryState,
  type EntryTimeframe,
  type Hundredths,
  type JournalConfig,
  type Leg,
  type Outcome,
  type Phase,
  type R100,
  type Rule,
  type ScalarField,
  type Timeframe
} from '../types'
import * as LX from './lexicon'
import { MISSED_KEY, readEntry, reconcile, type AccountsValue, type Field, type Provenance, type ReaderContext, type Reading, type Suggestion } from './read'
import { organizeWriteUp, voteFromFields } from './writeUp'

export interface ApplyOptions {
  /** Makes the id of a new leg or rule. Without it: `crypto.randomUUID()`. */
  newId?: () => string
}

type ConfigForApply = Pick<JournalConfig, 'profile' | 'rules' | 'accounts' | 'setups' | 'confluences' | 'states' | 'mistakes' | 'windows'>

const idMaker = (options?: ApplyOptions): (() => string) => options?.newId ?? (() => globalThis.crypto.randomUUID())

/** All four contracts trade in quarter points. */
const TICK_HUNDREDTHS = 25
/** In `reader.dismissed`: a default he cleared by hand, so it is not put back at the next reading. */
export const defaultMarker = (field: 'instrument' | 'contracts'): string => `default:${field}`

// ---------------------------------------------------------------- single-valued fields

/** The single-valued field each kind of suggestion fills. The others add to a list, build legs or put money on them. */
export const SCALAR_OF: Partial<Record<Field, ScalarField>> = {
  kind: 'kind',
  missed: 'missed',
  date: 'day',
  instrument: 'instrument',
  direction: 'direction',
  bias: 'bias',
  session: 'session',
  setup: 'setup',
  entryPrice: 'entryPrice',
  stopPrice: 'stopPrice',
  targetPrice: 'targetPrice',
  exitPrice: 'exitPrice',
  stopDistance: 'stopDistance',
  resultPoints: 'resultPoints',
  entryTime: 'entryMin',
  exitTime: 'exitMin',
  window: 'window',
  contracts: 'contracts',
  risk: 'risk',
  r: 'r',
  outcome: 'outcome',
  tradeCount: 'tradeCount',
  winners: 'winners',
  losers: 'losers',
  breakevens: 'breakevens'
}

/** What `setByHand` takes for each field. A list is given whole, as it should now be. */
export interface HandValues {
  kind: EntryKind
  missed: boolean
  day: DayKey
  entryMin: ClockMinutes | null
  exitMin: ClockMinutes | null
  window: { startMin: ClockMinutes; endMin: ClockMinutes } | null
  instrument: InstrumentKey | null
  direction: Direction | null
  bias: Bias | null
  session: string | null
  setup: string | null
  entryPrice: Hundredths | null
  stopPrice: Hundredths | null
  targetPrice: Hundredths | null
  exitPrice: Hundredths | null
  stopDistance: Hundredths | null
  resultPoints: Hundredths | null
  outcome: Outcome | null
  r: R100 | null
  risk: Cents | null
  contracts: number | null
  tradeCount: { min: number; max: number } | null
  winners: number | null
  losers: number | null
  breakevens: number | null
  timeframes: EntryTimeframe[]
  confluences: EntryConfluence[]
  states: EntryState[]
  mistakes: EntryMistake[]
  rules: EntryRule[]
  legs: Leg[]
}
export type HandField = keyof HandValues
type ListField = 'timeframes' | 'confluences' | 'states' | 'mistakes' | 'rules' | 'legs'
const LIST_FIELDS: ReadonlySet<string> = new Set<ListField>(['timeframes', 'confluences', 'states', 'mistakes', 'rules', 'legs'])

/** The stored value of a single-valued field, in the shape `HandValues` gives it. */
function scalarOf(data: EntryData, field: ScalarField): HandValues[ScalarField] {
  switch (field) {
    case 'window':
      return data.windowStartMin !== null && data.windowEndMin !== null ? { startMin: data.windowStartMin, endMin: data.windowEndMin } : null
    case 'tradeCount':
      return data.tradeCountMin !== null && data.tradeCountMax !== null ? { min: data.tradeCountMin, max: data.tradeCountMax } : null
    case 'risk':
      return data.riskCents
    default:
      return data[field]
  }
}

/** Write a single-valued field. `null` empties it (a trade again, not missed); the day is never emptied here. */
function writeScalar<F extends ScalarField>(draft: EntryData, field: F, value: HandValues[F]): void {
  switch (field as ScalarField) {
    case 'kind':
      draft.kind = value === 'run' ? 'run' : 'trade'
      return
    case 'missed':
      draft.missed = value === true
      return
    case 'day':
      if (isDayKey(value)) draft.day = value
      return
    case 'window': {
      const window = value as HandValues['window']
      draft.windowStartMin = window ? window.startMin : null
      draft.windowEndMin = window ? window.endMin : null
      return
    }
    case 'tradeCount': {
      const count = value as HandValues['tradeCount']
      draft.tradeCountMin = count ? count.min : null
      draft.tradeCountMax = count ? count.max : null
      return
    }
    case 'risk':
      draft.riskCents = value as Cents | null
      return
    default:
      ;(draft as unknown as Record<string, unknown>)[field] = value
  }
}

/** Nothing in the field: null, or the state every entry starts in (one trade, taken). The day is never empty. */
function isEmptyScalar(data: EntryData, field: ScalarField): boolean {
  if (field === 'kind') return data.kind === 'trade'
  if (field === 'missed') return !data.missed
  if (field === 'day') return false
  return scalarOf(data, field) === null
}

function emptyScalar(draft: EntryData, field: ScalarField, zone: string): void {
  if (field === 'day') {
    // The day a default gave it: the trading day it was logged on.
    draft.day = tradingDayAt(draft.loggedAt, zone)
    draft.origins.day = { from: 'default' }
    return
  }
  writeScalar(draft, field, (field === 'kind' ? 'trade' : field === 'missed' ? false : null) as never)
  delete draft.origins[field]
}

const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
const isTimeframe = (value: unknown): value is Timeframe => (TIMEFRAMES as readonly unknown[]).includes(value)

function pointsValue(value: unknown): Hundredths | null {
  const read = value as { value?: unknown; unit?: unknown } | null
  if (!read || typeof read.value !== 'number' || !Number.isFinite(read.value)) return null
  return Math.round(read.unit === 'ticks' ? read.value * TICK_HUNDREDTHS : read.value * 100)
}

/** A suggestion's value as the stored value of its single field; undefined when it is not one the journal can hold. */
function scalarValue(suggestion: Suggestion, config: ConfigForApply): HandValues[ScalarField] | undefined {
  const value = suggestion.value
  switch (suggestion.field) {
    case 'kind':
      return value === 'run' || value === 'trade' ? value : undefined
    case 'missed':
      return value === true ? true : undefined
    case 'date':
      return isDayKey(value) ? value : undefined
    case 'instrument':
      return (INSTRUMENT_KEYS as readonly unknown[]).includes(value) ? (value as InstrumentKey) : undefined
    case 'direction':
      return value === 'long' || value === 'short' ? value : undefined
    case 'bias':
      return value === 'bullish' || value === 'bearish' || value === 'neutral' ? value : undefined
    case 'outcome':
      return value === 'win' || value === 'loss' || value === 'breakeven' ? value : undefined
    case 'session':
      return config.windows.some((window) => window.kind === 'session' && window.id === value) ? (value as string) : undefined
    case 'setup':
      return config.setups.some((item) => item.id === value) ? (value as string) : undefined
    case 'entryPrice':
    case 'stopPrice':
    case 'targetPrice':
    case 'exitPrice':
      return isInt(value) && value > 0 ? value : undefined
    case 'stopDistance': {
      const distance = pointsValue(value)
      return distance !== null && distance > 0 ? distance : undefined
    }
    case 'resultPoints':
      return pointsValue(value) ?? undefined
    case 'entryTime':
    case 'exitTime':
      return (typeof value === 'string' ? parseClock(value) : null) ?? undefined
    case 'window': {
      const read = value as { from?: unknown; to?: unknown } | null
      const startMin = typeof read?.from === 'string' ? parseClock(read.from) : null
      const endMin = typeof read?.to === 'string' ? parseClock(read.to) : null
      return startMin !== null && endMin !== null ? { startMin, endMin } : undefined
    }
    case 'risk':
      return isInt(value) && value > 0 ? value : undefined
    case 'r':
      return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : undefined
    case 'tradeCount': {
      const read = value as { min?: unknown; max?: unknown } | null
      return isInt(read?.min) && isInt(read?.max) && read.min >= 1 && read.max >= read.min ? { min: read.min, max: read.max } : undefined
    }
    case 'winners':
    case 'losers':
    case 'breakevens':
      return isInt(value) && value >= 0 ? value : undefined
    default:
      return undefined
  }
}

// ---------------------------------------------------------------- keys and what they own

const wordsKey = (origin: { from: string; key?: string } | undefined): string | null => (origin && origin.from === 'words' && origin.key ? origin.key : null)

/** Every key that still has a value of its own somewhere in the entry. */
function ownedKeys(data: EntryData): Set<string> {
  const owned = new Set<string>()
  const note = (origin: { from: string; key?: string } | undefined): void => {
    const key = wordsKey(origin)
    if (key) owned.add(key)
  }
  for (const origin of Object.values(data.origins)) note(origin)
  for (const list of [data.timeframes, data.confluences, data.states, data.mistakes, data.rules, data.legs]) for (const item of list) note(item.origin)
  // A status the words set on one of last time's accounts is owned by its key while that leg carries it.
  for (const key of data.reader.applied) if (data.legs.some((leg) => carriesStatusOf(leg, key, data))) owned.add(key)
  return owned
}

const isMoneyKey = (key: string): boolean => key.startsWith('pnl:')
const isNewRuleKey = (key: string): boolean => key.startsWith('newRule:')

/** The applied money reading, when there is one. */
function moneyKey(data: EntryData): string | null {
  return [...data.reader.applied].reverse().find(isMoneyKey) ?? null
}

/** "pnl:140000/total", "pnl:45000", "pnl:-30000/account". */
function parseMoneyKey(key: string): { cents: Cents; per: 'account' | 'total' | null } | null {
  const match = /^pnl:(-?\d+)(?:\/(account|total))?$/.exec(key)
  return match ? { cents: Number(match[1]), per: (match[2] as 'account' | 'total' | undefined) ?? null } : null
}

/** "leg:skipped:pa2", "leg:copier-missed:kind=evaluation": an account the words say did not take the trade. */
const isStatusKey = (key: string): boolean => key.startsWith('leg:skipped:') || key.startsWith('leg:copier-missed:')
const isStatusLeg = (leg: Leg): boolean => leg.status !== 'taken' && isStatusKey(wordsKey(leg.origin) ?? '')

/** The status and the accounts a status key names ("leg:copier-missed:pa2,pa3"); null when it names them by kind or firm. */
function statusKeyIds(key: string): { status: Leg['status']; ids: string[] } | null {
  const match = /^leg:(skipped|copier-missed):([^=&]+)$/.exec(key)
  return match ? { status: match[1] as Leg['status'], ids: match[2]!.split(',') } : null
}

/**
 * One of last time's accounts (a default leg) that the words say did not take it this time: the
 * leg stays where it is, a default, with the status of that key. Withdrawing the key makes it
 * taken again, so the accounts that did take it are never lost.
 */
function carriesStatusOf(leg: Leg, key: string, data?: Pick<EntryData, 'imported'>): boolean {
  if (leg.accountId === null || leg.status === 'taken') return false
  // On an imported entry it is a leg that was there before the words: any leg this key did not make itself.
  if (data?.imported ? wordsKey(leg.origin) === key || leg.origin?.from === 'default' : leg.origin?.from !== 'default') return false
  const named = statusKeyIds(key)
  return !!named && named.status === leg.status && named.ids.includes(leg.accountId)
}

// ---------------------------------------------------------------- an entry from the platform's file

/** A platform account's name as it is compared (as import/entry.ts `platformName`). */
const platformName = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * Whether a leg of an imported entry is what a file says an account made: it carries the file's
 * net, or its account is one of those whose files supplied the trade (a trade still open has a
 * file leg with no net yet). Words never touch such a leg.
 */
function isFileLeg(leg: Leg, data: Pick<EntryData, 'imported'>, config: Pick<JournalConfig, 'accounts'>): boolean {
  if (leg.netFrom === 'file') return true
  if (!data.imported || leg.accountId === null) return false
  const names = new Set((config.accounts.find((account) => account.id === leg.accountId)?.platformIds ?? []).map(platformName))
  return data.imported.trades.some((trade) => names.has(platformName(trade.account)))
}

/**
 * What words never fill on an imported entry: it stays one trade, taken, on its day (guard 1);
 * its accounts and size are the file's (guard 2); so is its result (guard 3). The market, the
 * direction and the In and Out are the file's too, even where the file left one empty (a trade
 * still open has no Out yet; a market the journal does not know has no contract): words about
 * them would put a guess beside facts.
 */
const NEVER_ON_IMPORTED: ReadonlySet<Field> = new Set<Field>([
  'kind', 'missed', 'date', 'window', 'tradeCount', 'winners', 'losers', 'breakevens',
  'accounts', 'contracts',
  'outcome', 'resultPoints', 'pnl',
  'instrument', 'direction', 'entryPrice', 'exitPrice', 'entryTime', 'exitTime'
])

/** Whether R follows from the entry's own prices and a stop that is more than a stand-in ("my usual stop" is replaced by anything said). */
function rWorksOut(data: EntryData): boolean {
  if (data.direction === null || data.entryPrice === null || data.exitPrice === null) return false
  if (data.stopPrice === null && data.origins.stopDistance?.from === 'default') return false
  return stopDistanceOf(data) !== null
}

/** A leg read with its own result ("+450 on apex and -200 on topstep") keeps it whatever the total says. */
const hasOwnMoney = (leg: Leg): boolean => !isStatusLeg(leg) && /^leg:.*:-?\d+$/.test(wordsKey(leg.origin) ?? '')

/**
 * Drop from the record every key that no longer owns anything (its value was replaced or edited
 * by hand). A money reading and a rule he added stay until they are taken back themselves.
 */
function prune(draft: EntryData): void {
  const owned = ownedKeys(draft)
  const money = moneyKey(draft)
  draft.reader.applied = draft.reader.applied.filter((key, index, all) => all.indexOf(key) === index && (owned.has(key) || key === money || isNewRuleKey(key)))
  const applied = new Set(draft.reader.applied)
  for (const key of Object.keys(draft.reader.spans)) if (!applied.has(key)) delete draft.reader.spans[key]
}

function markApplied(draft: EntryData, suggestion: Suggestion): void {
  if (!draft.reader.applied.includes(suggestion.key)) draft.reader.applied.push(suggestion.key)
  draft.reader.spans[suggestion.key] = suggestion.spans.map((span) => ({ from: span.from, to: span.to }))
}

function dismissKey(draft: EntryData, key: string): void {
  if (!draft.reader.dismissed.includes(key)) draft.reader.dismissed.push(key)
}

// ---------------------------------------------------------------- money on legs

/** A leg that stands only for a result said with no account at all. */
const madeForMoney = (leg: Leg): boolean => isMoneyKey(wordsKey(leg.origin) ?? '')

/**
 * Share the applied money reading over the legs that were taken (spec 3.4): "each" sets every
 * leg; a total goes whole onto one leg and is shared by size over several, to the cent. With no
 * leg at all the money gets one unnamed account to live on.
 */
function shareMoney(draft: EntryData, newId: () => string): void {
  // The money of an imported entry is the file's: no reading is ever shared over its legs.
  if (draft.imported) return
  const key = moneyKey(draft)
  const money = key ? parseMoneyKey(key) : null
  if (!key || !money) {
    draft.legs = draft.legs.filter((leg) => !madeForMoney(leg))
    return
  }
  // Its own leg is only needed while no other leg took the trade.
  if (draft.legs.some((leg) => !madeForMoney(leg) && leg.status === 'taken')) draft.legs = draft.legs.filter((leg) => !madeForMoney(leg))
  if (!draft.legs.some((leg) => leg.status === 'taken')) draft.legs.push({ id: newId(), accountId: null, unnamed: { count: 1, kind: null, firm: null }, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, origin: { from: 'words', key } })
  for (const leg of draft.legs) if (madeForMoney(leg)) leg.origin = { from: 'words', key }
  if (draft.legs.some(hasOwnMoney)) return
  const taken = draft.legs.filter((leg) => leg.status === 'taken')
  for (const leg of draft.legs) {
    leg.netCents = null
    leg.netFrom = null
  }
  if (taken.length === 0) return
  if (money.per === 'account') {
    for (const leg of taken) {
      leg.netCents = money.cents * (leg.accountId !== null ? 1 : Math.max(1, leg.unnamed?.count ?? 1))
      leg.netFrom = 'typed'
    }
    return
  }
  const parts = splitTotal(money.cents, taken.map((leg) => legSize(leg, draft)))
  taken.forEach((leg, index) => {
    leg.netCents = parts[index] ?? 0
    leg.netFrom = taken.length === 1 ? 'typed' : 'split'
  })
}

/** Take the shared-out money off the legs again (a leg read with its own result keeps it). */
function clearSharedMoney(draft: EntryData): void {
  for (const leg of draft.legs) {
    if (hasOwnMoney(leg)) continue
    leg.netCents = null
    leg.netFrom = null
  }
  draft.legs = draft.legs.filter((leg) => !madeForMoney(leg))
}

// ---------------------------------------------------------------- rules the app answers itself

/** Give the rules the app can work out their answer (origin default), and take a worked-out answer back when it no longer holds. */
function refreshAuto(draft: EntryData, config: Pick<JournalConfig, 'rules' | 'profile'> | undefined): void {
  if (!config) return
  const answers = autoAnswers(draft, config)
  for (const rule of draft.rules) {
    const worked = rule.origin?.from === 'default'
    if (rule.answer !== null && !worked) continue
    const answer = answers[rule.ruleId]
    if (answer) {
      rule.answer = answer
      rule.origin = { from: 'default' }
    } else if (worked) {
      rule.answer = null
      delete rule.origin
    }
  }
}

function settle(draft: EntryData, config: Pick<JournalConfig, 'rules' | 'profile'> | undefined, newId: () => string): EntryData {
  // A money reading is never remembered on an imported entry as if its legs carried it.
  if (draft.imported) draft.reader.applied = draft.reader.applied.filter((key) => !isMoneyKey(key))
  prune(draft)
  shareMoney(draft, newId)
  refreshAuto(draft, config)
  return draft
}

// ---------------------------------------------------------------- applying

/** The order suggestions are put in: accounts before sizes before money, one rule before "every rule". */
const ORDER: readonly Field[] = [
  'kind', 'missed', 'date', 'instrument', 'direction', 'bias', 'session', 'setup', 'timeframe', 'confluence',
  'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints', 'entryTime', 'exitTime', 'window',
  'tradeCount', 'winners', 'losers', 'breakevens', 'outcome', 'r', 'risk',
  'accounts', 'leg', 'contracts', 'pnl', 'mindset', 'mistake', 'rule', 'rulesAll', 'newRule'
]

const blankLeg = (id: string, key: string): Leg => ({ id, accountId: null, unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, origin: { from: 'words', key } })

/** A firm as he spells it in his account list, else with a capital. */
function firmName(firm: string | null, config: ConfigForApply): string | null {
  if (!firm) return null
  const own = config.accounts.find((account) => account.firm.trim().toLowerCase() === firm.toLowerCase())
  return own ? own.firm.trim() : `${firm.charAt(0).toUpperCase()}${firm.slice(1)}`
}

const isKind = (value: unknown): value is AccountKind => value === 'evaluation' || value === 'funded' || value === 'personal' || value === 'sim'

/** Legs set by hand are never rebuilt; legs from a default or from earlier words make way. */
function legsOpen(draft: EntryData): boolean {
  return draft.legs.every((leg) => leg.origin !== undefined)
}

/**
 * The one thing words may say about the accounts of an imported entry (guard 2): that an account
 * was skipped, or that the copier missed it. A leg that is not from a file (worked out by size,
 * or his own) gets that status and keeps its size, so it is simply taken again when the words go;
 * an account with no leg here gets a status leg; the file's own leg is left alone, whatever the
 * words say. Where he already set a status by hand, his hand stands and the words add nothing.
 */
function applyStatusToImported(draft: EntryData, suggestion: Suggestion, config: ConfigForApply, newId: () => string): boolean {
  const key = suggestion.key
  const read = suggestion.value as { ids?: unknown; kind?: unknown; firm?: unknown; count?: unknown; status?: unknown } | null
  if (!read || (read.status !== 'skipped' && read.status !== 'copier-missed') || !isStatusKey(key)) return false
  const status = read.status
  // Already said and applied: nothing changes.
  if (draft.legs.some((leg) => wordsKey(leg.origin) === key) || (draft.reader.applied.includes(key) && draft.legs.some((leg) => carriesStatusOf(leg, key, draft)))) return true
  const ids = Array.isArray(read.ids) ? [...new Set(read.ids.filter((id): id is string => typeof id === 'string' && config.accounts.some((account) => account.id === id)))] : []
  if (ids.length === 0) {
    // "The copier missed one eval": an account he does not name gets a status leg of its own, as on any entry.
    const count = isInt(read.count) && read.count >= 1 ? read.count : 1
    draft.legs.push({ ...blankLeg(newId(), key), unnamed: { count, kind: isKind(read.kind) ? read.kind : null, firm: firmName(typeof read.firm === 'string' ? read.firm : null, config) }, status })
    return true
  }
  const named = statusKeyIds(key)
  const legsOf = (id: string): Leg[] => draft.legs.filter((leg) => leg.accountId === id)
  // A status he set by hand on one of these accounts is his: the words then change nothing here.
  if (ids.some((id) => legsOf(id).some((leg) => leg.status !== 'taken' && !isFileLeg(leg, draft, config)))) return false
  let any = false
  for (const id of ids) {
    const own = legsOf(id)
    if (own.some((leg) => isFileLeg(leg, draft, config))) continue
    if (own.length === 0) draft.legs.push({ ...blankLeg(newId(), key), accountId: id, status })
    else if (named && named.ids.includes(id)) for (const leg of own) leg.status = status
    else continue
    any = true
  }
  return any
}

function applyOne(draft: EntryData, suggestion: Suggestion, config: ConfigForApply, newId: () => string): boolean {
  const key = suggestion.key
  const origin = { from: 'words' as const, key }
  const scalar = SCALAR_OF[suggestion.field]

  if (draft.imported) {
    if (NEVER_ON_IMPORTED.has(suggestion.field)) return false
    if (suggestion.field === 'r' && rWorksOut(draft)) return false
    if (suggestion.field === 'leg') return applyStatusToImported(draft, suggestion, config, newId)
  }

  if (suggestion.field === 'contracts') {
    const read = suggestion.value as { count?: unknown; per?: unknown } | null
    if (!isInt(read?.count) || read.count < 1) return false
    let count = read.count
    if (read.per === 'total') {
      // "10 contracts in total": per account only when the accounts are known and it divides.
      const accounts = draft.legs.filter((leg) => leg.status === 'taken').reduce((sum, leg) => sum + (leg.accountId !== null ? 1 : leg.unnamed?.count ?? 0), 0)
      if (accounts > 1) {
        if (count % accounts !== 0) return false
        count = count / accounts
      }
    }
    if (!draft.origins.contracts && draft.contracts !== null) return false
    draft.contracts = count
    draft.origins.contracts = origin
    return true
  }

  if (scalar) {
    const value = scalarValue(suggestion, config)
    if (value === undefined) return false
    if (!draft.origins[scalar] && !isEmptyScalar(draft, scalar)) return false
    writeScalar(draft, scalar, value as never)
    draft.origins[scalar] = origin
    return true
  }

  switch (suggestion.field) {
    case 'timeframe': {
      if (!isTimeframe(suggestion.value)) return false
      const id = suggestion.value
      const existing = draft.timeframes.find((item) => item.id === id)
      if (existing && !existing.origin) return false
      if (existing) existing.origin = origin
      else {
        draft.timeframes.push({ id, origin })
        draft.timeframes.sort((a, b) => TIMEFRAMES.indexOf(a.id) - TIMEFRAMES.indexOf(b.id))
      }
      return true
    }
    case 'confluence': {
      const read = suggestion.value as { id?: unknown; tf?: unknown } | null
      const id = read?.id
      if (typeof id !== 'string' || !config.confluences.some((item) => item.id === id)) return false
      const tf = isTimeframe(read?.tf) ? read.tf : null
      const existing = draft.confluences.find((item) => item.id === id)
      if (existing && !existing.origin) return false
      if (existing) Object.assign(existing, { tf, origin })
      else draft.confluences.push({ id, tf, origin })
      return true
    }
    case 'mindset': {
      const read = suggestion.value as { id?: unknown; phase?: unknown } | null
      const id = read?.id
      if (typeof id !== 'string' || !config.states.some((item) => item.id === id)) return false
      const phase: Phase | null = read?.phase === 'before' || read?.phase === 'during' || read?.phase === 'after' ? read.phase : null
      // A state he set by hand already says it, whenever it was felt.
      if (draft.states.some((item) => item.id === id && !item.origin)) return false
      const existing = draft.states.find((item) => wordsKey(item.origin) === key)
      if (existing) existing.phase = phase
      else draft.states.push({ id, phase, origin })
      return true
    }
    case 'mistake': {
      const id = suggestion.value
      if (typeof id !== 'string' || !config.mistakes.some((item) => item.id === id)) return false
      const existing = draft.mistakes.find((item) => item.id === id)
      if (existing && !existing.origin) return false
      if (existing) existing.origin = origin
      else draft.mistakes.push({ id, origin })
      return true
    }
    case 'rule': {
      const read = suggestion.value as { id?: unknown; status?: unknown } | null
      const rule = draft.rules.find((item) => item.ruleId === read?.id)
      if (!rule || (read?.status !== 'followed' && read?.status !== 'broken')) return false
      if (rule.answer !== null && !rule.origin) return false
      rule.answer = read.status
      rule.origin = origin
      return true
    }
    case 'rulesAll': {
      if (suggestion.value !== 'followed') return false
      let any = false
      for (const rule of draft.rules) {
        if (rule.answer !== null && wordsKey(rule.origin) !== key) continue
        rule.answer = 'followed'
        rule.origin = origin
        any = true
      }
      return any
    }
    case 'newRule': {
      // The rule itself is added to the config by `ruleFromWords`; once it is there, this entry carries it, unanswered.
      const text = (suggestion.value as { text?: unknown } | null)?.text
      if (typeof text !== 'string' || !text.trim()) return false
      const rule = config.rules.find((item) => !item.archived && item.text.trim().toLowerCase() === text.trim().toLowerCase())
      if (rule && !draft.rules.some((item) => item.ruleId === rule.id)) draft.rules.push({ ruleId: rule.id, text: rule.text, answer: null, origin })
      return true
    }
    case 'accounts': {
      if (!legsOpen(draft)) return false
      if (draft.legs.some((leg) => wordsKey(leg.origin) === key)) return true
      const read = suggestion.value as Partial<AccountsValue> | null
      if (!read) return false
      const ids = Array.isArray(read.ids) ? read.ids.filter((id): id is string => typeof id === 'string' && config.accounts.some((account) => account.id === id)) : []
      // Accounts read as left out or missed stay beside the ones that took it.
      const left = draft.legs.filter(isStatusLeg)
      const made: Leg[] = []
      if (ids.length > 0) for (const id of [...new Set(ids)]) made.push({ ...blankLeg(newId(), key), accountId: id })
      else {
        const count = isInt(read.count) && read.count >= 1 ? read.count : 1
        made.push({ ...blankLeg(newId(), key), unnamed: { count, kind: isKind(read.kind) ? read.kind : null, firm: firmName(typeof read.firm === 'string' ? read.firm : null, config) } })
      }
      draft.legs = [...made, ...left]
      return true
    }
    case 'leg': {
      if (!legsOpen(draft)) return false
      if (draft.legs.some((leg) => wordsKey(leg.origin) === key)) return true
      const read = suggestion.value as { ids?: unknown; kind?: unknown; firm?: unknown; count?: unknown; contracts?: unknown; pnlCents?: unknown; status?: unknown } | null
      if (!read) return false
      if (read.status === 'skipped' || read.status === 'copier-missed') {
        // An account that did not take it: a leg of its own, with no size and no money, beside the others.
        // One of last time's accounts keeps its leg with that status; the rest of them still took it.
        if (!isStatusKey(key)) return false
        const status = read.status
        const ids = Array.isArray(read.ids) ? [...new Set(read.ids.filter((id): id is string => typeof id === 'string' && config.accounts.some((account) => account.id === id)))] : []
        const named = statusKeyIds(key)
        for (const id of ids) {
          const carried = named && named.ids.includes(id) ? draft.legs.find((leg) => leg.origin?.from === 'default' && leg.accountId === id) : undefined
          if (carried) Object.assign(carried, { status, netCents: null, netFrom: null })
          else draft.legs.push({ ...blankLeg(newId(), key), accountId: id, status })
        }
        if (ids.length === 0) {
          const count = isInt(read.count) && read.count >= 1 ? read.count : 1
          draft.legs.push({ ...blankLeg(newId(), key), unnamed: { count, kind: isKind(read.kind) ? read.kind : null, firm: firmName(typeof read.firm === 'string' ? read.firm : null, config) }, status })
        }
        return true
      }
      // Legs that came from a default, from "across 3 accounts" or from money alone make way; other legs read the same way stay.
      draft.legs = draft.legs.filter((leg) => (wordsKey(leg.origin) ?? '').startsWith('leg:'))
      const contracts = isInt(read.contracts) && read.contracts >= 1 ? read.contracts : null
      const money = isInt(read.pnlCents) ? read.pnlCents : null
      const ids = Array.isArray(read.ids) ? [...new Set(read.ids.filter((id): id is string => typeof id === 'string' && config.accounts.some((account) => account.id === id)))] : []
      if (ids.length > 0) {
        const parts = money === null ? [] : splitTotal(money, ids.map(() => 1))
        ids.forEach((id, index) => draft.legs.push({ ...blankLeg(newId(), key), accountId: id, contracts, netCents: money === null ? null : parts[index] ?? 0, netFrom: money === null ? null : ids.length === 1 ? 'typed' : 'split' }))
      } else {
        const count = isInt(read.count) && read.count >= 1 ? read.count : 1
        draft.legs.push({ ...blankLeg(newId(), key), unnamed: { count, kind: isKind(read.kind) ? read.kind : null, firm: firmName(typeof read.firm === 'string' ? read.firm : null, config) }, contracts, netCents: money, netFrom: money === null ? null : 'typed' })
      }
      return true
    }
    case 'pnl': {
      if (!parseMoneyKey(key)) return false
      const current = moneyKey(draft)
      // Money typed onto a leg by hand stands.
      if (!current && draft.legs.some((leg) => leg.netCents !== null && !hasOwnMoney(leg))) return false
      draft.reader.applied = draft.reader.applied.filter((other) => !isMoneyKey(other) || other === key)
      return true
    }
    default:
      return false
  }
}

/**
 * Put suggestions into an entry. Each value gets the origin `{from: 'words', key}`, its key goes
 * to `reader.applied` and its words to `reader.spans`. A suggestion is passed over, and its key
 * not recorded, when the field was set by hand, when the journal has no such item (a setup that
 * is not on his list, a rule that is not on this entry), or while it still holds two readings
 * (pick one with `chooseAlternative` first). Applying a key that is already applied changes
 * nothing but its spans.
 */
export function applySuggestions(data: EntryData, suggestions: readonly Suggestion[], config: ConfigForApply, options?: ApplyOptions): EntryData {
  const draft = structuredClone(data)
  const newId = idMaker(options)
  // An account that did not take it comes after the legs that did, so it is never pushed out by them.
  const rank = (suggestion: Suggestion): number => ORDER.indexOf(suggestion.field) + (suggestion.field === 'leg' && isStatusKey(suggestion.key) ? 0.5 : 0)
  const ordered = [...suggestions].sort((a, b) => rank(a) - rank(b))
  for (const suggestion of ordered) {
    if (suggestion.alternatives && suggestion.alternatives.length > 0) continue
    if (applyOne(draft, suggestion, config, newId)) markApplied(draft, suggestion)
  }
  // A day nobody chose follows the time he got in: logged in the evening, 9:35 is this morning's.
  const { timeZone } = config.profile
  if (draft.origins.day?.from === 'default' && !draft.imported && draft.day === tradingDayAt(draft.loggedAt, timeZone)) draft.day = dayOfTold(draft.loggedAt, draft.entryMin, timeZone)
  return settle(draft, config, newId)
}

/** One reading of a two-way suggestion ("MES | MNQ", "stop 21430 | a 30 pt stop"), ready to apply. Null when the key is not one of its readings. */
export function chooseAlternative(suggestion: Suggestion, key: string): Suggestion | null {
  const alternative = suggestion.alternatives?.find((item) => item.key === key)
  if (!alternative) return null
  const field = key.slice(0, key.indexOf(':')) as Field
  return { key, field: ORDER.includes(field) ? field : suggestion.field, value: alternative.value, label: alternative.label, confidence: suggestion.confidence, spans: suggestion.spans, why: suggestion.why }
}

/**
 * The rule a "my rule is ..." reading offers, added to the config when he takes it. Returns the
 * config unchanged when a rule with that text is already there.
 */
export function ruleFromWords(config: JournalConfig, suggestion: Suggestion, options?: ApplyOptions): JournalConfig {
  const text = (suggestion.value as { text?: unknown } | null)?.text
  if (suggestion.field !== 'newRule' || typeof text !== 'string' || !text.trim()) return config
  const clean = text.trim()
  if (config.rules.some((rule) => rule.text.trim().toLowerCase() === clean.toLowerCase())) return config
  const rule: Rule = { id: idMaker(options)(), text: `${clean.charAt(0).toUpperCase()}${clean.slice(1)}`, aliases: [], active: true, archived: false, auto: null }
  return { ...config, rules: [...config.rules, rule] }
}

// ---------------------------------------------------------------- taking back

function withdrawFrom(draft: EntryData, keys: readonly string[], zone: string, profile?: JournalConfig['profile']): void {
  const gone = new Set(keys)
  const from = (origin: { from: string; key?: string } | undefined): boolean => gone.has(wordsKey(origin) ?? '')
  // On an imported entry a stop said in words stood in for "my usual stop": when the words go, the stand-in is back.
  const usual = draft.imported && draft.stopPrice === null && from(draft.origins.stopDistance) ? usualStopOf(draft, profile) : null
  for (const field of Object.keys(draft.origins) as ScalarField[]) if (from(draft.origins[field])) emptyScalar(draft, field, zone)
  if (usual !== null && draft.stopDistance === null) {
    draft.stopDistance = usual
    draft.origins.stopDistance = { from: 'default' }
  }
  draft.timeframes = draft.timeframes.filter((item) => !from(item.origin))
  draft.confluences = draft.confluences.filter((item) => !from(item.origin))
  draft.states = draft.states.filter((item) => !from(item.origin))
  draft.mistakes = draft.mistakes.filter((item) => !from(item.origin))
  // A rule he added from his words leaves with them; an answer leaves its rule unanswered.
  draft.rules = draft.rules.filter((rule) => !(from(rule.origin) && isNewRuleKey(wordsKey(rule.origin) ?? '')))
  for (const rule of draft.rules) {
    if (!from(rule.origin)) continue
    rule.answer = null
    delete rule.origin
  }
  const money = moneyKey(draft)
  if (money && gone.has(money) && !draft.imported) clearSharedMoney(draft)
  for (const key of gone) for (const leg of draft.legs) if (carriesStatusOf(leg, key, draft)) leg.status = 'taken'
  draft.legs = draft.legs.filter((leg) => !from(leg.origin))
  draft.reader.applied = draft.reader.applied.filter((key) => !gone.has(key))
}

/**
 * Remove exactly the values these keys put in. A field goes back to empty (the day: to the
 * trading day the entry was logged on); a list item, a leg, a rule's answer go. Values from
 * other keys, defaults and anything set by hand stay as they are. Pass the config so the day
 * follows the journal's clock and the rules the app answers itself are worked out again.
 */
export function withdrawKeys(data: EntryData, keys: readonly string[], config?: Pick<JournalConfig, 'rules' | 'profile'>, options?: ApplyOptions): EntryData {
  const draft = structuredClone(data)
  withdrawFrom(draft, keys, config?.profile.timeZone ?? DEFAULT_TIME_ZONE, config?.profile)
  return settle(draft, config, idMaker(options))
}

/** Take one reading back for good: its value goes, and the key is never offered again on this entry. */
export function takeBack(data: EntryData, key: string, config?: Pick<JournalConfig, 'rules' | 'profile'>, options?: ApplyOptions): EntryData {
  const draft = structuredClone(data)
  withdrawFrom(draft, [key], config?.profile.timeZone ?? DEFAULT_TIME_ZONE, config?.profile)
  dismissKey(draft, key)
  return settle(draft, config, idMaker(options))
}

/** Turn an offer down without it ever having been applied ("N" on a Not sure chip): every reading of it is remembered as dismissed. */
export function dismissSuggestion(data: EntryData, suggestion: Suggestion): EntryData {
  const draft = structuredClone(data)
  for (const key of [suggestion.key, ...(suggestion.alternatives ?? []).map((alternative) => alternative.key)]) dismissKey(draft, key)
  return draft
}

// ---------------------------------------------------------------- by hand

const LIST_ID: { [F in ListField]: (item: HandValues[F][number]) => string } = {
  timeframes: (item) => item.id,
  confluences: (item) => item.id,
  states: (item) => `${item.id}@${item.phase ?? ''}`,
  mistakes: (item) => item.id,
  rules: (item) => item.ruleId,
  legs: (item) => item.id
}

/** The same but for where it came from. */
function sameButOrigin(a: object, b: object): boolean {
  const strip = (value: object): string => JSON.stringify({ ...value, origin: undefined })
  return strip(a) === strip(b)
}

/**
 * What nobody sets on a trade from a file, his hand and Q included: it was one trade, it was taken,
 * and it was on its day. Setting it back (from an entry an older version let go) works.
 */
function againstTheFile(data: EntryData, field: HandField, value: unknown): boolean {
  if (!data.imported) return false
  return field === 'day' || field === 'window' || (field === 'kind' && value !== 'trade') || (field === 'missed' && value === true)
}

/**
 * Set a value by hand: it loses its origin, and from then on no reading changes it.
 *   - A single field: the value, or null to empty it.
 *   - A list (timeframes, confluences, states, mistakes, rules, legs): the whole list as it should
 *     now be. Items passed back unchanged keep where they came from; changed and new ones are his.
 * A reading he overrides or removes this way is remembered as dismissed, so it is not offered
 * again. A net typed onto a leg ends the sharing-out of a total read from words: every net then
 * stands as it is. On a trade from a file, what the file settles is refused (`againstTheFile`):
 * the entry comes back as it was.
 */
export function setByHand<F extends HandField>(data: EntryData, field: F, value: HandValues[F], config?: Pick<JournalConfig, 'rules' | 'profile'>, options?: ApplyOptions): EntryData {
  if (againstTheFile(data, field, value)) return data
  const draft = structuredClone(data)
  const before = ownedKeys(draft)
  if (LIST_FIELDS.has(field)) setListByHand(draft, field as ListField, structuredClone(value) as never)
  else {
    const scalar = field as ScalarField
    const origin = draft.origins[scalar]
    if (origin?.from === 'default' && (scalar === 'instrument' || scalar === 'contracts') && value === null) dismissKey(draft, defaultMarker(scalar))
    // His usual stop, emptied on this trade: it is not filled in again here (math.ts `riskStopOf`).
    if (scalar === 'stopDistance' && value === null && draft.imported) dismissKey(draft, NO_USUAL_STOP_KEY)
    writeScalar(draft, scalar, value as never)
    delete draft.origins[scalar]
  }
  // What he overrode is not offered again.
  const after = ownedKeys(draft)
  for (const key of before) if (!after.has(key)) dismissKey(draft, key)
  return settle(draft, config, idMaker(options))
}

function setListByHand<F extends ListField>(draft: EntryData, field: F, next: HandValues[F]): void {
  const idOf = LIST_ID[field] as (item: object) => string
  const old = new Map((draft[field] as object[]).map((item) => [idOf(item), item]))
  const list = (next as Array<{ origin?: unknown }>).map((item) => {
    const existing = old.get(idOf(item))
    if (existing && sameButOrigin(existing, item)) return existing
    const { origin: _origin, ...rest } = item
    return rest
  })
  if (field === 'legs') {
    const legs = list as Leg[]
    const typed = legs.some((leg) => {
      const was = old.get(leg.id) as Leg | undefined
      return was ? was.netCents !== leg.netCents || was.netFrom !== leg.netFrom : leg.netCents !== null
    })
    if (typed) {
      // A net typed, changed or cleared by hand: a total read from words is no longer what is on the legs.
      // Every net now stands as it is, and the legs that carry one are his.
      const key = moneyKey(draft)
      if (key) {
        draft.reader.applied = draft.reader.applied.filter((other) => other !== key)
        dismissKey(draft, key)
      }
      for (const leg of legs) if (leg.netCents !== null || madeForMoney(leg)) delete leg.origin
    }
  }
  ;(draft as unknown as Record<string, unknown>)[field] = list
}

// ---------------------------------------------------------------- reading again

/** Where each field's value came from, as `reconcile` asks: a field set by hand is never offered a reading. */
export function provenanceOf(data: EntryData): Partial<Record<Field, Provenance>> {
  const provenance: Partial<Record<Field, Provenance>> = {}
  for (const [field, scalar] of Object.entries(SCALAR_OF) as Array<[Field, ScalarField]>) {
    const origin = data.origins[scalar]
    if (origin) provenance[field] = origin.from
    else if (!isEmptyScalar(data, scalar)) provenance[field] = 'hand'
  }
  if (data.legs.length > 0) provenance.accounts = data.legs.some((leg) => !leg.origin) ? 'hand' : data.legs.some((leg) => leg.origin?.from === 'words') ? 'words' : 'default'
  if (moneyKey(data)) provenance.pnl = 'words'
  else if (data.legs.some((leg) => leg.netCents !== null && !hasOwnMoney(leg))) provenance.pnl = 'hand'
  return provenance
}

// ---------------------------------------------------------------- a new entry and its defaults

/**
 * A fresh entry as the box starts it: a draft with nothing in it but the defaults of spec 3.3,
 * each marked as a default (shown dim, replaced by anything read or typed):
 *   day     today's trading day on the journal's clock;
 *   rules   a copy of the active rules, unanswered;
 *   legs, contracts   the accounts and size of the last entry that had legs (statuses reset, no
 *           results; accounts since archived or removed are left out; nothing when no account
 *           took that entry).
 * The In time is never filled, and the instrument waits for the first reading (`settleDefaults`).
 */
export function newEntryData(now: number, config: JournalConfig, lastEntryWithLegs: Entry | EntryData | null = null, options?: ApplyOptions): EntryData {
  const newId = idMaker(options)
  const last = lastEntryWithLegs ? ('data' in lastEntryWithLegs ? lastEntryWithLegs.data : lastEntryWithLegs) : null
  const legs: Leg[] = []
  // An entry no account took (a missed copy, a skipped trade) carries no account forward.
  const carried = last && last.legs.some((leg) => leg.status === 'taken') ? last.legs : []
  for (const leg of carried) {
    if (leg.accountId !== null && !config.accounts.some((account) => account.id === leg.accountId && !account.archived)) continue
    if (leg.accountId === null && (!leg.unnamed || leg.unnamed.count < 1)) continue
    legs.push({ id: newId(), accountId: leg.accountId, unnamed: leg.unnamed ? { ...leg.unnamed } : null, contracts: leg.contracts, instrument: leg.instrument, status: 'taken', netCents: null, netFrom: null, feesCents: null, origin: { from: 'default' } })
  }
  const contracts = legs.length > 0 ? last?.contracts ?? null : null
  const data: EntryData = {
    draft: true,
    kind: 'trade',
    missed: false,
    day: tradingDayAt(now, config.profile.timeZone),
    loggedAt: now,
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
    contracts,
    legs,
    tradeCountMin: null,
    tradeCountMax: null,
    winners: null,
    losers: null,
    breakevens: null,
    rules: config.rules.filter((rule) => rule.active && !rule.archived).map((rule) => ({ ruleId: rule.id, text: rule.text, answer: null })),
    mistakes: [],
    states: [],
    rawText: '',
    writeUp: null,
    shots: [],
    noteIds: [],
    review: { lookedAt: null, takeAgain: null, model: false, lesson: '' },
    reader: { applied: [], dismissed: [], spans: {} },
    origins: { day: { from: 'default' } }
  }
  if (contracts !== null) data.origins.contracts = { from: 'default' }
  return data
}

/** What makes words a trade (spec 3.3): an instrument, a direction, a price, a time, a result, a setup, a confluence, a size or an account. */
const FACT_FIELDS: ReadonlySet<Field> = new Set<Field>([
  'kind', 'instrument', 'direction', 'setup', 'confluence', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints',
  'entryTime', 'exitTime', 'window', 'tradeCount', 'winners', 'losers', 'breakevens', 'outcome', 'r', 'risk', 'accounts', 'leg', 'contracts', 'pnl'
])
const FACT_SCALARS: readonly ScalarField[] = [
  'kind', 'instrument', 'direction', 'setup', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints',
  'entryMin', 'exitMin', 'window', 'tradeCount', 'winners', 'losers', 'breakevens', 'outcome', 'r', 'risk', 'contracts'
]

/**
 * Does the entry hold anything that makes it a trade: an instrument, a direction, a price, a time,
 * a result, a setup, a confluence, a size or an account, read or set by hand? Defaults (last time's
 * accounts and instrument, today) do not count, and neither do the day, rules, feelings or mistakes.
 * "honestly idk whats wrong with me today" holds none.
 */
export function hasTradeFacts(data: EntryData): boolean {
  const own = (origin: { from: string } | undefined): boolean => origin?.from !== 'default'
  if (FACT_SCALARS.some((field) => !isEmptyScalar(data, field) && own(data.origins[field]))) return true
  return data.confluences.some((item) => own(item.origin)) || data.legs.some((leg) => own(leg.origin))
}

const PRICE_FIELDS: ReadonlySet<Field> = new Set<Field>(['entryPrice', 'stopPrice', 'targetPrice', 'exitPrice'])
const SIZE_FIELDS: ReadonlySet<Field> = new Set<Field>(['accounts', 'leg', 'contracts'])

/** Every price the reading holds (both sides of a two-way one), in hundredths. */
function pricesRead(reading: Reading): number[] {
  const prices: number[] = []
  for (const suggestion of reading.suggestions) {
    if (!PRICE_FIELDS.has(suggestion.field)) continue
    for (const value of [suggestion.value, ...(suggestion.alternatives ?? []).filter((alternative) => PRICE_FIELDS.has(alternative.key.slice(0, alternative.key.indexOf(':')) as Field)).map((alternative) => alternative.value)]) {
      if (typeof value === 'number') prices.push(value)
    }
  }
  return prices
}

/**
 * Settle the defaults that depend on what the paragraph says (spec 3.3), once a reading is known:
 *   legs, contracts   last time's accounts and size go when the paragraph says anything about
 *                     accounts or size, at any confidence; an account that did not take it
 *                     ("copier didnt fire on the PA") alone keeps them, and gets its status on
 *                     its own leg when applied; a trade not taken (missed offered) has none, and
 *                     neither has a paragraph with no trade fact in it (`hasTradeFacts`);
 *   instrument        the last entry's instrument is put in (dim) only when the paragraph names
 *                     none, offers no choice of one, holds some trade fact, and every price read fits its range; a
 *                     default put in earlier goes when that stops being true.
 * Values from words and by hand are never touched. Call it before applying the reading.
 */
export function settleDefaults(data: EntryData, reading: Reading, lastInstrument: string | null, config?: Pick<JournalConfig, 'rules' | 'profile'>, options?: ApplyOptions): EntryData {
  const draft = structuredClone(data)
  // An imported entry has no defaults from "last time": its accounts, size and market are the file's (guard 4).
  if (draft.imported) return settle(draft, config, idMaker(options))
  // An account that did not take it says nothing about the others: last time's accounts stay, and that one gets its status.
  // A trade he did not take ("didnt take it", offered as missed) is on no account; words with no trade in
  // them at all ("felt anxious all morning") are on no account and no market.
  const notTaken = reading.suggestions.some((suggestion) => suggestion.field === 'missed')
  const noTrade = draft.rawText.trim() !== '' && !reading.suggestions.some((suggestion) => FACT_FIELDS.has(suggestion.field)) && !hasTradeFacts(draft)
  if (notTaken || noTrade || reading.suggestions.some((suggestion) => SIZE_FIELDS.has(suggestion.field) && !(suggestion.field === 'leg' && isStatusKey(suggestion.key)))) {
    draft.legs = draft.legs.filter((leg) => leg.origin?.from !== 'default')
    if (draft.origins.contracts?.from === 'default') emptyScalar(draft, 'contracts', DEFAULT_TIME_ZONE)
  }
  const last = (INSTRUMENT_KEYS as readonly string[]).includes(lastInstrument ?? '') ? (lastInstrument as InstrumentKey) : null
  const named = reading.suggestions.some((suggestion) => suggestion.field === 'instrument') || !!reading.otherMarket || !!reading.letGoMarket
  const prices = pricesRead(reading)
  const fits = (key: InstrumentKey | null): boolean => {
    const band = LX.DEFAULT_INSTRUMENTS.find((instrument) => instrument.key === key)?.band
    return !!band && prices.every((price) => price >= band[0] * 100 && price <= band[1] * 100)
  }
  // A default put in at an earlier reading stays while it still holds; it is never swapped for a newer "last instrument".
  if (draft.origins.instrument?.from === 'default' && (named || noTrade || !fits(draft.instrument))) emptyScalar(draft, 'instrument', DEFAULT_TIME_ZONE)
  if (draft.instrument === null && !draft.origins.instrument && last !== null && !named && !noTrade && fits(last) && !draft.reader.dismissed.includes(defaultMarker('instrument'))) {
    draft.instrument = last
    draft.origins.instrument = { from: 'default' }
  }
  return settle(draft, config, idMaker(options))
}

/**
 * The reader's context for this entry's words. Once he said he took it ("I took it": `MISSED_KEY`
 * turned down on the entry), words of a setup not taken are read as his trade's: "missed the MES
 * long at 6915.50" is MES, long, 6915.50, and it is never read as not taken again; unless he
 * marked it "Did not take it" by hand since, which is then his last word. Every reading of an
 * entry's words goes through here (Enter again, the trade page, the day, an import).
 */
export function contextFor(data: EntryData, context: ReaderContext): ReaderContext {
  const taken = data.reader.dismissed.includes(MISSED_KEY) && !data.missed && !context.taken
  // A file's trade, one Q was told of, one made from a note, or one with a value of his hand on it: his words are about that one.
  const trade = !context.trade && (!!data.imported || !!data.said || data.noteIds.length > 0 || FACT_SCALARS.some((field) => !isEmptyScalar(data, field) && data.origins[field] === undefined))
  return taken || trade ? { ...context, ...(taken ? { taken: true } : {}), ...(trade ? { trade: true } : {}) } : context
}

export interface ReadResult {
  data: EntryData
  reading: Reading
  /** Put in by this reading ("Filled 3 from your words"). */
  filled: Suggestion[]
  /** Offered, not filled: the Not sure row. */
  ask: Suggestion[]
  /** Keys whose words are gone and whose values were taken back out. */
  withdrawn: string[]
}

/** His words under their headings; null until the word list has loaded, and for no words. */
function writeUpOf(rawText: string, context: ReaderContext): EntryData['writeUp'] {
  const speller = context.speller && context.speller.ready ? context.speller : null
  return speller && rawText.trim() ? organizeWriteUp(rawText, speller, (sentence) => voteFromFields(readEntry(sentence, context).suggestions.map((suggestion) => suggestion.field))) : null
}

/** What the words of a setup let go may put on its entry: what he saw, how he felt, and the one mistake that is of a trade not taken. */
const OF_A_PASS: ReadonlySet<Field> = new Set<Field>(['setup', 'timeframe', 'confluence', 'mindset'])
const ofAPass = (suggestion: Suggestion): boolean => OF_A_PASS.has(suggestion.field) || (suggestion.field === 'mistake' && suggestion.value === 'missed-entry')

/**
 * Read the words of a setup he let go into its entry: his tags and states where they are said outright, and
 * nothing of a trade (no price, no time, no result, no size, no account, no rule), whatever numbers stand in them.
 */
export function readPassInto(data: EntryData, given: ReaderContext, config: JournalConfig, options?: ApplyOptions): EntryData {
  const context: ReaderContext = { ...given, taken: true }
  const said = readEntry(data.rawText, context).suggestions.filter((suggestion) => ofAPass(suggestion) && suggestion.confidence === 'high' && !data.reader.dismissed.includes(suggestion.key))
  const next = applySuggestions(data, said, config, options)
  next.writeUp = writeUpOf(data.rawText, context)
  return next
}

/**
 * The same for words he edits: what is read from them is what he saw and how he felt, a value whose words are gone is taken back,
 * and nothing of a trade is read or asked about.
 */
export function readPassAgain(data: EntryData, given: ReaderContext, config: JournalConfig, options?: ApplyOptions): ReadResult {
  const context: ReaderContext = { ...given, taken: true }
  const all = readEntry(data.rawText, context)
  const reading: Reading = { ...all, suggestions: all.suggestions.filter((suggestion) => ofAPass(suggestion) && suggestion.confidence === 'high') }
  const result = reconcile(reading, { dismissed: data.reader.dismissed, applied: data.reader.applied }, provenanceOf(data))
  const gone = withdrawn(data, reading, context)
  const next = applySuggestions(withdrawKeys(data, gone, config, options), [...result.kept, ...result.fill], config, options)
  next.writeUp = writeUpOf(data.rawText, context)
  const [before, now] = [new Set(data.reader.applied), new Set(next.reader.applied)]
  return { data: next, reading, filled: result.fill.filter((suggestion) => now.has(suggestion.key) && !before.has(suggestion.key)), ask: [], withdrawn: gone }
}

/**
 * What this reading takes back out of the entry: the values whose words are gone. Not one whose words still stand there and are
 * only held back because someone else is named beside them now ("... my buddy killed it too"): naming someone never clears a trade.
 */
export function withdrawn(data: EntryData, reading: Reading, context: ReaderContext): string[] {
  const gone = reconcile(reading, { dismissed: data.reader.dismissed, applied: data.reader.applied }, provenanceOf(data)).withdraw
  if (gone.length === 0) return gone
  const all = readEntry(data.rawText, { ...context, everyone: true }).suggestions
  const still = new Set(all.flatMap((suggestion) => [suggestion.key, ...(suggestion.alternatives ?? []).map((other) => other.key)]))
  return gone.filter((key) => !still.has(key))
}

/** How a trade went, where the words of another trade of the day say it ("both hit tp"). */
export const toldKey = (outcome: NonNullable<EntryData['outcome']>): string => `outcome:${outcome}`
/** ... and where its own words have come to say something else since ("long at 9:40, stopped"), that is taken back. */
function goneBySince(data: EntryData): EntryData {
  const { outcome, origins } = data
  if (outcome === null || origins.outcome?.from !== 'words' || origins.outcome.key !== toldKey(outcome) || data.reader.applied.includes(origins.outcome.key)) return data
  const says = everydayEnd(data.rawText)
  if (says === null || says === 'unclear' || says === outcome) return data
  const { outcome: _, ...rest } = origins
  return { ...data, outcome: null, origins: rest }
}

/**
 * Read an entry's paragraph (`data.rawText`) into it: the one step behind Enter in the box, and
 * behind saving edited text. Safe to run again on changed text (spec 4.3): values still read are
 * kept, with fresh spans; a value whose words are gone is withdrawn; dismissed readings are not
 * offered again; anything set by hand is untouched. The write-up is rebuilt from the raw text
 * every time (it stays null until the word list has loaded).
 *
 * The default instrument comes from `context.lastInstrument`: when an older entry is read again,
 * build the context from the entries before it (or with no last instrument), not from today's.
 */
export function readInto(data: EntryData, given: ReaderContext, config: JournalConfig, options?: ApplyOptions): ReadResult {
  const context = contextFor(data, given)
  const reading = readEntry(data.rawText, context)
  const result = reconcile(reading, { dismissed: data.reader.dismissed, applied: data.reader.applied }, provenanceOf(data))
  const gone = withdrawn(data, reading, context)
  let next = withdrawKeys(data, gone, config, options)
  next = settleDefaults(next, reading, context.lastInstrument, config, options)
  next = applySuggestions(next, [...result.kept, ...result.fill], config, options)
  next = goneBySince(next)
  next.writeUp = writeUpOf(data.rawText, context)
  const before = new Set(data.reader.applied)
  const now = new Set(next.reader.applied)
  return {
    data: next,
    reading,
    filled: result.fill.filter((suggestion) => now.has(suggestion.key) && !before.has(suggestion.key)),
    // A reading the entry could not take (the field is his, or his lists have no such item) is not asked about either.
    ask: result.ask,
    withdrawn: gone
  }
}
