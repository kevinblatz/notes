import type { Entry, JournalConfig, Shot } from '@shared/trades/types'
import { importedRoot, momentsOf } from '@shared/trades/import/entry'
import { withoutQuotedNotes } from '@shared/trades/quotedNotes'
import { stamp, intervalLabel } from './context'
import { ctMinutes } from '@shared/bias/clock'
import { clockText, journalClock, windowsAt } from '@shared/trades/time'
import { cuesOf, totals, valueText, winsAndLosses, type Journal, type Observation } from '../insights/model'
import { pictureSimilarity, type PictureShape } from './pixels'
import { adverseR, structuralSimilarity, structureAt, type History, type Structure } from './structure'
import { writtenBefore } from '../research/decisions'
import { MIN_SAMPLE, rate } from '../sample'

export interface VoiceMark {
  id: string
  kind: string
  at: number
  /** When he wrote it. Only a mark written before the entry can describe the setup before it. */
  writtenAt?: number
  text: string
  symbol?: string
  entryId?: string
  image?: boolean
  imageAt?: number
  direction?: string
}
/** `noteAt`: when he put it in a note, for one that is in his notes and not on the trade. */
export type Picture = { kind: 'shot' | 'voice' | 'query'; id: string; intervalMs?: number; noteAt?: number }
export const keyOf = (pic: Picture) => pic.kind + '/' + pic.id
export interface Setup {
  symbol: string
  side: string
  at: number
  tags: string[]
  session: string
  charts: Picture[]
  geometry: Structure | null
}
export interface Source {
  entry: Entry
  row: Observation
  end: number
  setup: Setup
}
export interface Match extends Source {
  score: number
  picture: number | null
  candles: number | null
  context: number | null
  common: string[]
  chart?: Picture
}

const unique = (values: string[]) => [...new Set(values.filter(Boolean))]
const symbols = ['MNQ', 'NQ', 'MES', 'ES']
const additionalMarkets = /\b(?:MCL|CL|MGC|GC|YM|MYM|M2K|RTY)\b/g
const sides = ['short', 'long']
const shared = (a: string[], b: string[]) => a.filter((x) => b.includes(x))
const when = (at: number, config: JournalConfig) =>
  windowsAt(journalClock(at, config.profile.timeZone).minutes, config.windows, 'session')[0]?.name ?? ''

// These are the only words used to describe a setup. The user can add aliases
// in Trades. Never feed whole journal paragraphs, outcomes or lessons to search.
export function words(text: string, journal: Journal, config: JournalConfig) {
  const requested = cuesOf(text, journal.lists)
  const usable = new Set([...config.setups, ...config.confluences, ...config.states].map((item) => item.name))
  const names = requested.filter((x) => usable.has(x) || /^(?:[0-9]+[mh]|D|W)$/.test(x))
  const session = config.windows.find((x) => x.kind === 'session' && text.toLowerCase().includes(x.name.toLowerCase()))?.name
  const markets = unique([
    ...requested.filter((x) => symbols.includes(x)),
    ...(text.toUpperCase().match(additionalMarkets) ?? [])
  ])
  const directions = requested.filter((x) => sides.includes(x))
  return {
    ambiguous: markets.length > 1 || directions.length > 1,
    symbol: markets[0] ?? '',
    side: directions[0] ?? '',
    session: session ?? '',
    tags: unique(names)
  }
}

/** The markets and the sides a text names ("NQ weak, short bias": NQ, short), by the words `words` reads them with. */
export function namedIn(text: string, journal: Journal): { markets: string[]; sides: string[] } {
  const requested = cuesOf(text, journal.lists)
  return {
    markets: unique([...requested.filter((x) => symbols.includes(x)), ...(text.toUpperCase().match(additionalMarkets) ?? [])]),
    sides: unique(requested.filter((x) => sides.includes(x)))
  }
}

/** A market and its micro are one market: MES is ES, MNQ is NQ. */
const MICROS: Readonly<Record<string, string>> = { MES: 'ES', MNQ: 'NQ', MYM: 'YM', M2K: 'RTY', MGC: 'GC', MCL: 'CL' }
const marketOf = (symbol: string): string => MICROS[symbol] ?? symbol

/** A read about this market and this side: one that names another market only, or the other side only, is not. */
function aboutTrade(text: string, journal: Journal, symbol: string, side: string): boolean {
  const named = namedIn(text, journal)
  if (symbol && named.markets.length > 0 && !named.markets.some((market) => marketOf(market) === marketOf(symbol))) return false
  return !side || named.sides.length === 0 || named.sides.includes(side)
}

export function indexMarks(marks: readonly VoiceMark[]) {
  const map = new Map<string, VoiceMark[]>()
  for (const mark of marks) {
    if (!mark.entryId || (mark.kind !== 'idea' && mark.kind !== 'note')) continue
    const list = map.get(mark.entryId) ?? []
    list.push(mark)
    map.set(mark.entryId, list)
  }
  return map
}

/**
 * What he had read of the market in his notes before a moment: his market reads in his notes with
 * q on (q/notes/collect.ts `readsBefore`), written since the session before it closed, read from
 * only the words provably written before it, one string to a read. `charts`: the pictures he had
 * put in them by then, in the same stretch (`chartsBefore`). Left out, notes add nothing.
 */
export interface NotesBefore {
  (at: number): readonly string[]
  charts?: (at: number) => ReadonlyArray<{ attachmentId: string; at: number; caption: string }>
}

/** How many charts from his notes stand for one entry: the last ones he put in before it. */
export const NOTE_CHARTS = 6

/** Whether the time scale read from a chart says that all of it is from before a moment, its last candle closed. */
function endsBefore(chart: Shot['chart'], at: number): boolean {
  if (!chart) return false
  const { time, barMs, plot } = chart
  if (!(barMs && barMs > 0 && time.x1 > time.x0 && time.t1 > time.t0)) return false
  const right = time.t0 + ((plot.x1 - time.x0) * (time.t1 - time.t0)) / (time.x1 - time.x0)
  return Number.isFinite(right) && right + barMs <= at
}

export function savedSetup(
  entry: Entry,
  journal: Journal,
  config: JournalConfig,
  series: History | undefined,
  marks: Map<string, VoiceMark[]>,
  notesBefore?: NotesBefore
): Setup | null {
  const d = entry.data
  if (entry.deletedAt !== null || d.kind !== 'trade' || d.draft) return null
  const at = momentsOf(d, config.profile.timeZone)?.tIn
  if (at === undefined || !Number.isFinite(at)) return null
  const symbol = importedRoot(d) || (d.origins.instrument?.from === 'default' ? '' : (d.instrument ?? ''))
  const side = d.origins.direction?.from === 'default' ? '' : (d.direction ?? '')
  // Written before the entry, provably: a replay bookmark added later, or an older note with no
  // written time (it may be one), would let the result leak into the setup. An older idea was saved
  // as he said it, so it counts at its moment (research/decisions.ts writtenTime).
  const before = (marks.get(entry.id) ?? [])
    .filter(
      (m) =>
        m.at < at &&
        writtenBefore(m, at) &&
        m.at >= at - 86_400_000 &&
        (!m.symbol || !symbol || m.symbol === symbol) &&
        (!m.direction || !side || m.direction === side)
    )
    .sort((a, b) => b.at - a.at)
  const tags = before.flatMap((m) => words(m.text, journal, config).tags)
  // A market read he wrote in his notes before the entry is part of what he saw before it, like a
  // Before picture: only words written, and never changed, before the entry (collect.ts
  // `readsBefore`), and only a read about this market and this side, as a Decisions mark is above.
  if (notesBefore) for (const text of notesBefore(at)) if (aboutTrade(text, journal, symbol, side)) tags.push(...words(text, journal, config).tags)
  // A journal setup or confluence can be edited after exit. Without a
  // timestamped pre-entry version we can't use those labels as inputs.
  // His notes quoted in his words (shared/trades/quotedNotes.ts) are none of his words about the trade.
  if (entry.updatedAt > 0 && entry.updatedAt < at && d.loggedAt < at) tags.push(...words(withoutQuotedNotes(d.rawText), journal, config).tags)
  const charts: Picture[] = before.filter((m) => m.image && (m.imageAt ?? m.at) < at).map((m) => ({ kind: 'voice', id: m.id }))
  // Of the trade's own pictures, the ones he labeled Before, and any whose own time scale says it
  // ends before the entry. Another one may show the result.
  for (const shot of d.shots) {
    if (!shot.attachmentId || (shot.role !== 'before' && !shot.chart)) continue
    // If a corrected fill or a relabel moves replay evidence past entry,
    // it can remain in the journal but must never enter a blind comparison.
    const time = /^qs-(?:before|entry|exit)-(\d+)$/.exec(shot.id)
    if (time && Number(time[1]) >= at) continue
    if (shot.chart && !endsBefore(shot.chart, at)) continue
    charts.push({ kind: 'shot', id: shot.attachmentId, intervalMs: shot.chart?.barMs ?? undefined })
  }
  // A chart he had put in a note by then was on his screen before the entry: its time says so, and
  // he is asked for no label. One whose caption names another market or the other side is not this
  // trade's, and of a morning with twenty charts the last few before the entry are the setup's.
  const noted: Picture[] = []
  for (const { attachmentId: id, at: noteAt, caption } of notesBefore?.charts?.(at) ?? []) {
    if (noted.length === NOTE_CHARTS) break
    if (![...charts, ...noted].some((pic) => pic.kind === 'shot' && pic.id === id) && aboutTrade(caption, journal, symbol, side)) noted.push({ kind: 'shot', id, noteAt })
  }
  charts.push(...noted)
  return { symbol, side, at, session: when(at, config), tags: unique(tags), geometry: structureAt(series, symbol, at), charts }
}

export function priorTrades(
  entries: readonly Entry[],
  journal: Journal,
  config: JournalConfig,
  series: History | undefined,
  marks: Map<string, VoiceMark[]>,
  query: Setup,
  excludeId?: string,
  notesBefore?: NotesBefore
) {
  const candidates: Source[] = []
  const byId = new Map(entries.map((e) => [e.id, e]))
  const used = new Set<string>()
  for (const row of journal.rows) {
    if (row.id === excludeId || used.has(row.id)) continue
    const entry = byId.get(row.id)
    if (!entry || entry.data.missed) continue
    const time = momentsOf(entry.data, config.profile.timeZone)
    if (!time || !(time.tIn < query.at) || time.tOut === null || !(time.tOut >= time.tIn && time.tOut < query.at)) continue
    if (!entry.data.imported && time.tOut + 59_999 >= query.at) continue
    if (query.symbol && query.symbol !== (importedRoot(entry.data) || row.symbol)) continue
    if (query.side && (query.side !== entry.data.direction || entry.data.origins.direction?.from === 'default')) continue
    const setup = savedSetup(entry, journal, config, series, marks, notesBefore)
    if (!setup) continue
    used.add(row.id)
    candidates.push({ entry, row, end: time.tOut, setup })
  }
  return candidates
}

export type Channel = 'blend' | 'visual' | 'structure' | 'tags'
export const minScore = 0.66
/** How many close matches the list shows to browse, closest first. Counts and comparisons use them all. */
export const limit = 50

/** No result or review fields are available to compareSetup. Similarity is a
 * ranking heuristic, never a likelihood of success. Missing layers cost some
 * confidence but do not become negative examples. */
export function compareSetup(query: Setup, other: Setup, pictures: Map<string, PictureShape>, mode: Channel) {
  const visual = mode === 'blend' || mode === 'visual'
  const shape = mode === 'blend' || mode === 'structure'
  const tags = mode === 'blend' || mode === 'tags'
  const ref = visual && query.charts[0] ? pictures.get(keyOf(query.charts[0])) : undefined
  let picture: number | null = null
  let chart: Picture | undefined
  if (ref)
    for (const candidate of other.charts) {
      const vector = pictures.get(keyOf(candidate))
      if (!vector || query.charts.some((p) => keyOf(p) === keyOf(candidate))) continue
      const score = pictureSimilarity(ref, vector)
      if (picture === null || score > picture) {
        picture = score
        chart = candidate
      }
    }
  const candles = shape && query.geometry && other.geometry ? structuralSimilarity(query.geometry, other.geometry) : null
  const overlap = shared(query.tags, other.tags)
  const sameSession = !!query.session && query.session === other.session
  const context =
    tags && query.tags.length && other.tags.length
      ? (0.8 * overlap.length) / query.tags.length + (0.2 * overlap.length) / other.tags.length
      : null
  const needsChart = visual && !!query.charts.length
  const needsBars = shape && !!query.geometry
  if ((mode === 'visual' && picture === null) || (mode === 'structure' && candles === null)) return null
  if ((needsChart || needsBars) && picture === null && candles === null) return null
  if (!needsChart && !needsBars && (!tags || !overlap.length)) return null
  if (needsChart && !ref && !needsBars) return null
  let total = 0,
    value = 0
  function add(layer: number | null, weight: number, requested: boolean) {
    if (!requested) return
    if (layer === null) {
      total += weight * 0.18
      return
    }
    value += layer * weight
    total += weight
  }
  add(picture, 38, needsChart)
  add(candles, 47, needsBars)
  add(context, 15, tags && !!query.tags.length)
  if (mode === 'blend' && query.session && other.session) {
    value += sameSession ? 4 : 0
    total += 4
  }
  if (!total) return null
  const score = value / total
  const common = unique([
    ...(tags ? overlap : []),
    ...(candles !== null ? shared(query.geometry!.features, other.geometry!.features) : []),
    ...(sameSession && mode === 'blend' ? [query.session] : [])
  ])
  return { picture, candles, context, chart, score, common }
}

export function rank(query: Setup, candidates: Source[], pictures: Map<string, PictureShape>, mode: Channel) {
  const ranked: Match[] = []
  for (const source of candidates) {
    const fit = compareSetup(query, source.setup, pictures, mode)
    if (fit) ranked.push({ ...source, ...fit })
  }
  ranked.sort((a, b) => b.score - a.score || b.setup.at - a.setup.at || a.entry.id.localeCompare(b.entry.id))
  return ranked
}

function commonest(items: string[]) {
  const n = new Map<string, number>()
  for (const s of items) n.set(s, (n.get(s) ?? 0) + 1)
  const top = [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return top[0] && top[0][1] > 1 && top[0][1] !== top[1]?.[1] ? { name: top[0][0], count: top[0][1] } : null
}

// Only compare features that can be checked for every included row. An
// unmentioned word or unavailable session level is never evidence of absence.
// Display both group sizes to keep this exploratory comparison in perspective.
export function extraContext(matches: Match[], query?: Setup) {
  type Split = { name: string; withCount: number; withoutCount: number; meanWith: number; meanWithout: number }
  // The shared minimum on both sides (q/sample.ts) before naming the largest difference.
  if (matches.length < 2 * MIN_SAMPLE) return
  const checks: [
    string,
    keyof Pick<Structure, 'sweep' | 'gap' | 'displacement' | 'alignment' | 'highDistance' | 'lowDistance' | 'vwapDistance'>
  ][] = [
    ['Low swept', 'sweep'],
    ['High swept', 'sweep'],
    ['Bullish FVG', 'gap'],
    ['Bearish FVG', 'gap'],
    ['Strong push up', 'displacement'],
    ['Strong push down', 'displacement'],
    ['Aligned moves', 'alignment'],
    ['Opposing moves', 'alignment'],
    ['Near session high', 'highDistance'],
    ['Near session low', 'lowDistance'],
    ['Near VWAP', 'vwapDistance'],
    ['Above VWAP', 'vwapDistance'],
    ['Below VWAP', 'vwapDistance']
  ]
  let best: Split | undefined
  for (const [name, key] of checks) {
    if (query?.geometry?.features.includes(name)) continue
    let sumWith = 0,
      sumWithout = 0,
      withCount = 0,
      withoutCount = 0
    for (const {
      setup: { geometry },
      row: { r }
    } of matches) {
      if (!geometry || geometry[key] === null || r === null) continue
      if (geometry.features.includes(name)) {
        sumWith += r
        withCount++
      } else {
        sumWithout += r
        withoutCount++
      }
    }
    if (withCount < MIN_SAMPLE || withoutCount < MIN_SAMPLE) continue
    const meanWith = sumWith / withCount,
      meanWithout = sumWithout / withoutCount
    if (meanWith > meanWithout && (!best || meanWith - meanWithout > best.meanWith - best.meanWithout))
      best = { name, withCount, withoutCount, meanWith, meanWithout }
  }
  if (!best) return
  return `Worth checking · ${best.name}. Average ${valueText(best.meanWith, 'r')} with it (${best.withCount}), ${valueText(best.meanWithout, 'r')} without (${best.withoutCount}). Largest observed difference among added signals. This could be chance.`
}

// Use results only after the set and its ordering are fixed. Always record the
// actual denominator for each number, including missing stops and incomplete bars.
export function describe(matches: Match[], history?: History) {
  const rows = matches.map((m) => m.row)
  const r = totals(rows, 'r')
  const mistakes = commonest(rows.flatMap((row) => row.mistakes))
  const recurrent = commonest(matches.flatMap((m) => m.common))
  const adverse = matches
    .map((m) => adverseR(history, m.entry.data, m.setup.symbol, m.setup.at, m.end))
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b)
  const mid = Math.floor(adverse.length / 2)
  const median = adverse.length ? (adverse[mid]! + adverse[Math.floor((adverse.length - 1) / 2)]!) / 2 : null
  const times = new Map<number, number[]>()
  for (const { row, setup } of matches)
    if (row.r !== null) {
      const t = Math.floor(ctMinutes(setup.at) / 30) * 30
      const group = times.get(t) ?? []
      group.push(row.r)
      times.set(t, group)
    }
  const groups = [...times]
    .filter(([, values]) => values.length >= MIN_SAMPLE)
    .map(([start, values]) => ({
      label: clockText(start) + '–' + clockText((start + 30) % 1440) + ' CT',
      count: values.length,
      avg: values.reduce((s, x) => s + x, 0) / values.length
    }))
    .sort((a, b) => b.avg - a.avg)
  const hour = groups.length >= 2 && groups[0]!.avg > groups[1]!.avg ? groups[0] : undefined
  // Wins always come with their n; the rate itself only from the shared minimum.
  const win = rate(r.wins, r.known)
  return { r, win, median, adverseN: adverse.length, hour, mistakes, recurrent }
}

export function summary(matches: Match[], history?: History, query?: Setup) {
  const { r, win, median, hour, mistakes, recurrent, adverseN } = describe(matches, history)
  if (!matches.length) return 'No close matches. Try another setup or another session.'
  const top = matches[0]!
  const example = [
    'Closest match',
    top.row.title,
    stamp(top.setup.at),
    top.picture !== null ? 'chart image' : '',
    top.candles !== null && history ? intervalLabel(history.intervalMs) + ' candles' : '',
    ...top.common.slice(0, 3),
    top.row.r !== null ? valueText(top.row.r, 'r') : (top.row.outcome ?? '')
  ]
    .filter(Boolean)
    .join(' · ')
  return [
    `${matches.length} close prior trade${matches.length === 1 ? '' : 's'} · ${r.known ? winsAndLosses(r) + '. Win rate: ' + win + '.' : 'no results yet.'}`,
    example,
    r.measured ? 'Average ' + valueText(r.mean, 'r') + ' across ' + r.measured + ' measured.' : '',
    median !== null ? 'Median adverse move ' + median.toFixed(2) + 'R on ' + adverseN + ' trades using full bars only.' : '',
    extraContext(matches, query),
    recurrent ? 'Shared ' + recurrent.name + ' on ' + recurrent.count + '.' : '',
    mistakes ? 'Most frequent recorded mistake · ' + mistakes.name + ' on ' + mistakes.count + '.' : '',
    hour ? 'Highest average R · ' + hour.label + ' on ' + hour.count + ' trades.' : '',
    r.known < MIN_SAMPLE ? 'Small sample. Treat these as examples.' : 'This selected history does not predict your next trade.'
  ]
    .filter(Boolean)
    .join('\n')
}
