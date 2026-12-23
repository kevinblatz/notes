/**
 * What the entry page works out about one entry, as plain functions (no React, no store): where
 * Back leads, "3 of 23", the headline, and the pictures in the order the filmstrip walks them.
 * Every figure comes from math.ts and query.ts; nothing here invents one.
 */
import { hasTradeFacts } from '@shared/trades/reader/apply'
import { entryNet, inNoFigure, isSaidOnly, legAccounts, markOf, realizedR, toldMark, type Mark, type View } from '@shared/trades/math'
import { dayLabel, headlineOf, type QueryContext } from '@shared/trades/query'
import { MAX_CAPTION } from '@shared/trades/sanitize'
import { SHOT_ROLES, type AccountColor, type Entry, type EntryData, type JournalConfig, type R100, type Shot, type ShotRole, type TradesViewKey } from '@shared/trades/types'
import { count, dayNear, money, r, type Unit } from '../format'
import { firstWords } from '../log/facts'
import type { TradesPage, WayBack } from '../store'

// ---------------------------------------------------------------- the back bar

const VIEW_NAMES: Record<TradesViewKey, string> = { log: 'Trades', calendar: 'Calendar', stats: 'Stats', study: 'Study' }

/**
 * Where Back leads: the page under this one when there is one ("Fri Nov 27", "Study"), else the view
 * of the strip. `way`: the way back to the other calendar, when this page flipped Eval | Funded to
 * open (store.ts `WayBack`).
 */
export function backLabel(pages: readonly TradesPage[], view: TradesViewKey, today: string, way?: WayBack): string {
  const under = way?.depth === pages.length ? way.pages[way.pages.length - 1] : pages[pages.length - 2]
  if (!under) return VIEW_NAMES[view]
  if (under.kind === 'day') return dayNear(under.day, today)
  if (under.kind === 'study') return 'Study'
  if (under.kind === 'compare') return 'Side by side'
  return 'Entry'
}

export interface Position {
  index: number
  total: number
  previous: string | null
  next: string | null
}

/**
 * What the bar says of an entry's place in its day, by the day's trades that count (query.ts
 * `tradeNumbers`): "Trade 2 of 3". An entry no figure counts says what it is instead: "Said only"
 * ("short MES 6918 at 9:35", typed), "Not taken", "Note" ("felt tired today"). It is in the day's
 * list and ‹ › step through it, and it is no trade of the day's count.
 */
export function placeInDay(data: EntryData, number: number | null, trades: number): { label: string | null; index: number; total: number } {
  if (number !== null) return { label: null, index: number - 1, total: trades }
  return { label: data.missed ? 'Not taken' : isSaidOnly(data) ? 'Said only' : 'Note', index: 0, total: trades }
}

/** "3 of 23" in the Log's order, with the entries either side; null when the Log does not show this one. */
export function positionIn(order: readonly string[], id: string): Position | null {
  const index = order.indexOf(id)
  if (index < 0) return null
  return { index, total: order.length, previous: order[index - 1] ?? null, next: order[index + 1] ?? null }
}

// ---------------------------------------------------------------- the headline

export interface Headline {
  /** "Wed Nov 25 · MES long · Silver Bullet"; just the day when nothing else is known. */
  title: string
  mark: Mark
  run: boolean
  missed: boolean
  /** Only said (typed, or told to Q): no file has confirmed it yet, so it has no result (math.ts `isSaidOnly`). */
  saidOnly: boolean
  /** "+$480" (null when unknown or when dollars are hidden). */
  net: string | null
  /** "before fees", "so far": what the net leaves out. */
  netNote: string | null
  /** "+2R" for one trade he took; null otherwise. */
  r: string | null
  rValue: R100 | null
  /** "3 accounts", when more than one took it. */
  accounts: string | null
  /**
   * Why no result shows: 'yet' for a trade with no result yet (said in words: "no result yet"),
   * 'no-trade' for words with no trade in them (nothing is said, no mark is drawn); null when a
   * result, a figure, "Not taken" or "Said only" shows.
   */
  noResult: 'yet' | 'no-trade' | null
  dots: Array<{ id: string; color: AccountColor | null }>
}

/** One dot per account that took it, hollow when not named yet (the Accounts row's dots). */
export function entryDots(data: Pick<EntryData, 'legs'>, config: Pick<JournalConfig, 'accounts'>): Headline['dots'] {
  const dots: Headline['dots'] = []
  for (const leg of data.legs) {
    if (leg.status !== 'taken') continue
    if (leg.accountId !== null) dots.push({ id: leg.accountId, color: config.accounts.find((account) => account.id === leg.accountId)?.color ?? 'gray' })
    else for (let n = 0; n < Math.min(legAccounts(leg), 12); n++) dots.push({ id: `${leg.id}:${n}`, color: null })
  }
  return dots
}

const TITLE_WORDS = 60

/**
 * His first words as a title: up to the first full stop or comma when that is long enough to say
 * something, else cut at a word near 60 characters. '' when there are no words.
 */
export function titleWords(rawText: string): string {
  const line = firstWords(rawText).replace(/…$/, '')
  if (line === '') return ''
  const clause = /^(.{12,}?)[.,;!?](\s|$)/.exec(line)
  if (clause && clause[1]!.length <= TITLE_WORDS) return clause[1]!.trim()
  if (line.length <= TITLE_WORDS) return line.replace(/[.,;!?\s]+$/, '')
  const cut = line.slice(0, TITLE_WORDS + 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > 20 ? cut.slice(0, space) : cut.slice(0, TITLE_WORDS)).replace(/[.,;!?\s]+$/, '')}…`
}

/**
 * "Wed Nov 25 · MES long · Silver Bullet". Words with no trade in them are titled from those
 * words ("Fri Nov 20 · didnt trade today"): last time's market is not a trade he took.
 */
export function entryTitle(entry: Entry, ctx: Pick<QueryContext, 'config' | 'today'>): string {
  const words = hasTradeFacts(entry.data) ? '' : titleWords(entry.data.rawText)
  return words ? `${dayLabel(entry.data.day, ctx.today)} · ${words}` : headlineOf(entry, ctx)
}

export function headlineOfEntry(entry: Entry, ctx: Pick<QueryContext, 'config' | 'today'>, unit: Unit): Headline {
  const data = entry.data
  const config = ctx.config
  const net = entryNet(data, { config })
  const written = net.known ? money(net.cents, unit) : null
  const rValue = inNoFigure(data) || data.kind !== 'trade' ? null : realizedR(data, { config })
  const notes = [net.beforeFees ? 'before fees' : '', net.partial ? 'so far' : ''].filter(Boolean)
  const mark = markOf(data, { config })
  return {
    title: entryTitle(entry, ctx),
    mark,
    run: data.kind === 'run',
    missed: data.missed,
    saidOnly: isSaidOnly(data),
    net: written,
    netNote: written && notes.length > 0 ? notes.join(', ') : null,
    r: rValue === null ? null : r(rValue),
    rValue,
    accounts: net.accountResults > 1 ? count(net.accountResults, 'account', 'accounts') : null,
    // "Not taken" and "Said only" say why there is no result; words with no trade in them say nothing at all.
    noResult: data.missed || isSaidOnly(data) || mark !== 'none' || written !== null || rValue !== null ? null : hasTradeFacts(data) ? 'yet' : 'no-trade',
    dots: entryDots(data, config)
  }
}

// ---------------------------------------------------------------- pictures

export const ROLE_NAMES: Record<ShotRole, string> = { htf: 'HTF', before: 'Before', entry: 'Entry', exit: 'Exit', after: 'After', morning: 'Before the open', chart: 'The day’s chart' }

/**
 * The role a picture gets as it arrives on an entry: 'entry' while the entry tells no result,
 * 'after' once it does (Study shows an 'after' picture only after the reveal). The result is the
 * one the entry tells, counted or not: a trade only said ("long mes off the asia low, hit my
 * target", "took the long, +2r") has it in his words, and the import later gives it the file's
 * numbers without touching its pictures. An Out price is a result too. A setup he did not take
 * goes by its Out price alone, as before.
 */
export function arrivalRole(data: EntryData, config: View['config']): ShotRole {
  return (!data.missed && toldMark(data, { config }) !== 'none') || data.exitPrice !== null ? 'after' : 'entry'
}

/** The pictures in the order the filmstrip walks them: by role (HTF to After), then as added. */
export function orderedShots(shots: readonly Shot[]): Shot[] {
  return SHOT_ROLES.flatMap((role) => shots.filter((shot) => shot.role === role))
}

/** How many pictures each role holds. */
export function roleCounts(shots: readonly Shot[]): Record<ShotRole, number> {
  const counts: Record<ShotRole, number> = { htf: 0, before: 0, entry: 0, exit: 0, after: 0, morning: 0, chart: 0 }
  for (const shot of shots) counts[shot.role] += 1
  return counts
}

/** The picture showing: the one asked for while it is there, else the first of the role asked for, else the first. */
export function shownShot(shots: readonly Shot[], wantedId: string | null, wantedRole: ShotRole | null): Shot | null {
  const ordered = orderedShots(shots)
  return ordered.find((shot) => shot.id === wantedId) ?? (wantedRole ? ordered.find((shot) => shot.role === wantedRole) : undefined) ?? ordered[0] ?? null
}

/** One step through the pictures (← →), stopping at the ends. */
export function stepShot(shots: readonly Shot[], currentId: string | null, delta: -1 | 1): Shot | null {
  const ordered = orderedShots(shots)
  const at = ordered.findIndex((shot) => shot.id === currentId)
  return ordered[Math.max(0, Math.min(ordered.length - 1, (at < 0 ? 0 : at) + delta))] ?? null
}

export function withShotRole(data: EntryData, shotId: string, role: ShotRole): EntryData {
  const shot = data.shots.find((item) => item.id === shotId)
  if (!shot || shot.role === role) return data
  return { ...data, shots: data.shots.map((item) => (item.id === shotId ? { ...item, role } : item)) }
}

/** A line as the store keeps it. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** A caption as he types it: one line, at most MAX_CAPTION characters (what the store keeps). */
export function withShotCaption(data: EntryData, shotId: string, caption: string): EntryData {
  const clean = caption.replace(/[\r\n]+/g, ' ').slice(0, MAX_CAPTION)
  const shot = data.shots.find((item) => item.id === shotId)
  if (!shot || shot.caption === clean) return data
  return { ...data, shots: data.shots.map((item) => (item.id === shotId ? { ...item, caption: clean } : item)) }
}

export function withoutShot(data: EntryData, shotId: string): EntryData {
  return data.shots.some((shot) => shot.id === shotId) ? { ...data, shots: data.shots.filter((shot) => shot.id !== shotId) } : data
}

/** A removed picture put back where it was (Undo on the toast), unless it is there already. */
export function withShotBack(data: EntryData, shot: Shot, index: number): EntryData {
  if (data.shots.some((item) => item.id === shot.id)) return data
  const shots = [...data.shots]
  shots.splice(Math.max(0, Math.min(index, shots.length)), 0, shot)
  return { ...data, shots }
}
