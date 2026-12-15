import type { ReplaySegment } from '@shared/qReplay'
import { momentsOf } from '@shared/trades/import/entry'
import type { Entry } from '@shared/trades/types'
import { receiptText } from '../research/decisions'

export const minute = 60_000
export const gib = 1024 ** 3
export const segmentMs = 30_000
export type Mark = {
  id: string
  /** The moment the bookmark marks. */
  at: number
  /** When he wrote it. Missing on older bookmarks. */
  writtenAt?: number
  kind: 'idea' | 'entry' | 'exit' | 'pass' | 'note'
  text: string
  entryId?: string
  symbol?: string
  image?: boolean
  imageAt?: number
  /** An imported fill (sessionMarkers): its time is the broker's own, a fact rather than a bookmark. */
  fill?: true
}
/**
 * The receipt line under a mark in the player: a bookmark's ("Written live", "Hindsight · written …",
 * "Written time unknown"), never an imported fill's, whose time comes from the broker's file.
 */
export const markReceipt = (m: Mark): string | undefined => (m.fill ? undefined : receiptText(m))
export interface Interval {
  start: number
  end: number
}
export interface Piece extends Interval {
  segment: ReplaySegment
}
export type Clip = Interval & {
  id: string
  pieces: Piece[]
  marks: Mark[]
  entry?: Entry
  entryAt?: number
  exitAt?: number
  /** A note's timestamp is never interpreted as an execution. */
  basis: 'import' | 'journal' | 'bookmark' | 'session'
  gaps: Interval[]
}
export type Plan = Pick<Clip, 'basis' | 'entry' | 'entryAt' | 'exitAt' | 'marks' | 'id' | 'start' | 'end'>
export function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  return [Math.floor(s / 3600) || null, Math.floor(s / 60) % 60, s % 60]
    .filter((n) => n !== null)
    .map((n, i) => String(n).padStart(i === 0 ? 1 : 2, '0'))
    .join(':')
}
export function bytes(n: number) {
  if (!Number.isFinite(n) || n < 0) return 'Unknown'
  if (n < 1024 ** 2) return Math.round(n / 1024) + ' KB'
  if (n < gib) return (n / 1024 ** 2).toFixed(1) + ' MB'
  return (n / gib).toFixed(1) + ' GB'
}
const clocks = new Map<string, Intl.DateTimeFormat>()
export function clock(at: number, zone: string, includeDate = false) {
  const key = zone + (includeDate ? '#date' : '')
  let fmt = clocks.get(key)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      ...(includeDate ? ({ month: 'short', day: 'numeric', year: 'numeric' } as const) : {}),
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
    clocks.set(key, fmt)
  }
  return fmt.format(at)
}

const formatter = new Map<string, Intl.DateTimeFormat>()
export function withinSchedule(at: number, from: string, to: string, zone: string, weekdays: boolean): boolean {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(to) || from === to) return false
  let f = formatter.get(zone)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      })
      formatter.set(zone, f)
    } catch {
      return false
    }
  }
  const parts = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]))
  const time = parts.hour + ':' + parts.minute
  const overnight = from > to
  const included = overnight ? time >= from || time < to : time >= from && time < to
  if (!included || !weekdays) return included
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday!)
  // Midnight belongs to the start weekday when a range spans two dates.
  const startDay = overnight && time < to ? (day + 6) % 7 : day
  return startDay > 0 && startDay < 6
}

// Half-open UTC intervals. Always use recorded wall time, never derive a
// segment's timestamp from an assumed frame rate or a file's modification date.
export function playable(segments: readonly ReplaySegment[]): ReplaySegment[] {
  return segments.filter((s) => s.end > s.start && s.bytes > 0).sort((a, b) => a.start - b.start || b.end - a.end)
}
// Keep the rightmost end seen so far. A recovered recording can overlap
// multiple shorter files when the system clock has moved backwards.
const endIndex = new WeakMap<readonly ReplaySegment[], number[]>()
export function clipFor(plan: Plan, sorted: readonly ReplaySegment[]): Clip {
  const pieces: Piece[] = [],
    gaps: Interval[] = []
  let cursor = plan.start
  let ends = endIndex.get(sorted)
  if (!ends) {
    let last = -Infinity
    ends = sorted.map((segment) => (last = Math.max(last, segment.end)))
    endIndex.set(sorted, ends)
  }
  let a = 0,
    b = sorted.length
  while (a < b) {
    const mid = Math.floor((a + b) / 2)
    if (ends[mid]! <= cursor) a = mid + 1
    else b = mid
  }
  for (; a < sorted.length; a++) {
    const segment = sorted[a]!
    if (segment.start >= plan.end || cursor >= plan.end) break
    if (segment.end <= cursor) continue
    const start = Math.max(cursor, segment.start)
    if (start > cursor) gaps.push({ start: cursor, end: start })
    const end = Math.min(plan.end, segment.end)
    pieces.push({ start, end, segment })
    cursor = end
  }
  if (cursor < plan.end) gaps.push({ start: cursor, end: plan.end })
  return { ...plan, pieces, gaps }
}
export function findPiece(pieces: readonly Piece[], at: number) {
  return pieces.findIndex((p) => p.start <= at && p.end > at)
}
// Describe available recording times separately from trade outcomes. A partial
// match in the lead-in or follow-through does not imply the fill is visible.
export function coverageText(clip: Clip) {
  if (!clip.pieces.length) return 'No saved recording overlaps this time.'
  const ms = clip.pieces.reduce((n, p) => n + p.end - p.start, 0)
  const available = (ms < 1000 ? ms + ' ms' : duration(ms)) + ' of video'
  const parts = [available]
  if (clip.entryAt != null) {
    const entry = findPiece(clip.pieces, clip.entryAt) !== -1
    const exit = clip.exitAt != null ? findPiece(clip.pieces, clip.exitAt) !== -1 : undefined
    if (exit === undefined) parts.push(entry ? 'entry covered' : 'entry missing', 'no exit time')
    else
      parts.push(entry ? (exit ? 'entry and exit covered' : 'exit missing') : exit ? 'entry missing' : 'entry and exit missing')
    if (clip.basis === 'journal') parts.push('journal time')
  } else if (clip.basis === 'bookmark') parts.push('near note time')
  if (clip.gaps.some((g) => g.end - g.start > 500)) parts.push('gaps')
  if (clip.pieces.some((p) => p.segment.recovered)) parts.push('interrupted recording')
  return parts.join(' · ')
}
// Imported fills are read-only session markers. Keep these separate from
// conversational notes, particularly when the trader said "in" before a fill.
export function sessionMarkers(plans: readonly Plan[], notes: readonly Mark[]): Mark[] {
  const markers: Mark[] = [...notes]
  for (const plan of plans) {
    if (plan.basis !== 'import' || !plan.entry) continue
    const symbol = plan.entry.data.imported?.contract
    for (const kind of ['entry', 'exit'] as const) {
      const at = kind === 'entry' ? plan.entryAt : plan.exitAt
      if (at === undefined) continue
      markers.push({
        id: 'fill-' + plan.id + '-' + kind,
        at,
        kind,
        entryId: plan.id,
        symbol,
        text: [symbol, plan.entry.data.direction, 'imported fill'].filter(Boolean).join(' · '),
        fill: true
      })
    }
  }
  return markers.sort((a, b) => a.at - b.at)
}
export function sessions(sorted: readonly ReplaySegment[], marks: readonly Mark[]): Clip[] {
  const spans: Interval[] = []
  for (const segment of sorted) {
    const last = spans.at(-1)
    if (!last || segment.start - last.end > minute) spans.push({ start: segment.start, end: segment.end })
    else last.end = Math.max(last.end, segment.end)
  }
  const ordered = [...marks].sort((a, b) => a.at - b.at)
  let position = 0
  return spans
    .map((span) => {
      while (position < ordered.length && ordered[position]!.at < span.start) position++
      const first = position
      while (position < ordered.length && ordered[position]!.at < span.end) position++
      return clipFor({ ...span, id: 'session-' + span.start, basis: 'session', marks: ordered.slice(first, position) }, sorted)
    })
    .reverse()
}

export function tradePlans(entries: readonly Entry[], marks: readonly Mark[], zone: string, pre = 5, post = 5): Plan[] {
  const plans: Plan[] = []
  const relevant = new Map<string, Mark[]>()
  for (const mark of marks) {
    if (!mark.entryId) continue
    const group = relevant.get(mark.entryId) ?? []
    group.push(mark)
    relevant.set(mark.entryId, group)
  }
  for (const entry of entries) {
    const d = entry.data
    if (d.draft || entry.deletedAt != null || d.kind !== 'trade' || d.missed) continue
    const linked = relevant.get(entry.id) ?? []
    const moments = momentsOf(d, zone)
    const anchor = moments?.tIn ?? linked.find((m) => m.kind === 'entry')?.at ?? d.loggedAt
    const last = moments?.tOut ?? anchor
    if (!Number.isFinite(anchor) || !Number.isFinite(last) || last < anchor) continue
    // A retrospective note may be written days later. Keep the execution
    // window bounded. Outlying bookmarks have their own clips and protection.
    const start = anchor - pre * minute
    const end = Math.max(last + post * minute, anchor + 1_000)
    plans.push({
      start,
      end,
      entry,
      id: entry.id,
      marks: linked.filter((m) => m.at >= start && m.at < end).sort((a, b) => a.at - b.at),
      basis: d.imported ? 'import' : moments ? 'journal' : 'bookmark',
      entryAt: moments?.tIn,
      exitAt: moments?.tOut ?? undefined
    })
  }
  return plans.sort((a, b) => b.start - a.start)
}
export function momentPlans(marks: readonly Mark[], pre = 5, post = 5): Plan[] {
  return marks
    .map((mark) => ({
      id: 'moment-' + mark.id,
      start: mark.at - pre * minute,
      end: mark.at + Math.max(post * minute, 1000),
      basis: 'bookmark' as const,
      marks: [mark]
    }))
    .sort((a, b) => b.start - a.start)
}

// Never auto-remove a matched file. In particular, an unfinished import
// protects the remainder of its session until a later export supplies an exit.
// A day without completed trades requires manual review.
export function reviewForCleanup(session: Clip, plans: readonly Plan[]) {
  const protect = new Set<string>()
  let completed = 0
  let open = false
  const files = session.pieces.map((p) => p.segment)
  for (const plan of plans) {
    if (plan.start >= session.end) continue
    const unclosed = plan.basis === 'import' && plan.exitAt === undefined
    if (plan.end <= session.start && !unclosed) continue
    if (unclosed && plan.entryAt !== undefined && plan.entryAt < session.end) {
      // An open position could span any number of sessions.
      open = true
      for (const file of files) if (file.end > plan.start) protect.add(file.id)
    }
    if (plan.basis === 'import' && plan.exitAt !== undefined && plan.exitAt >= session.start && plan.exitAt < session.end)
      completed++
    for (const file of files) if (plan.start < file.end && plan.end > file.start) protect.add(file.id)
  }
  const saved = files.filter((f) => protect.has(f.id) || f.recovered)
  const remove = files.filter((f) => !protect.has(f.id) && !f.recovered)
  return { saved, remove, open, completed }
}

export function searchClip(clip: Clip, query: string, zone: string): boolean {
  const d = clip.entry?.data
  const bag = [
    d?.day,
    d?.direction,
    d?.label,
    d?.rawText,
    d?.instrument,
    d?.imported?.contract,
    d?.outcome,
    clip.basis,
    clock(clip.entryAt ?? clip.start, zone, true),
    ...clip.marks.flatMap((m) => [m.kind, m.text, m.symbol, clock(m.at, zone)])
  ]
    .join(' ')
    .toLowerCase()
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((term) => bag.includes(term))
}
