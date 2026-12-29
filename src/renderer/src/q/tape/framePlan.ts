import type { ReplaySegment } from '@shared/qReplay'
import type { ShotRole } from '@shared/trades/types'
import { findPiece, minute, type Clip } from './timeline'

export type FrameRole = Extract<ShotRole, 'before' | 'entry' | 'exit'>
export interface FrameTarget {
  role: FrameRole
  /** Requested UTC time, deliberately distinct from a decoded frame's PTS. */
  at: number
  source?: ReplaySegment
  reason?: string
}
export const frameName: Record<FrameRole, string> = { before: 'Before', entry: 'Entry', exit: 'Exit' }

// Use the exact imported clock only. Never bridge a missing minute with a
// later image or use a note/typed time as evidence of a fill.
export function framePlan(clip: Clip, segments: readonly ReplaySegment[]): FrameTarget[] {
  const entry = clip.entry
  const imported = entry?.data.imported
  if (
    !entry ||
    entry.id !== clip.id ||
    entry.deletedAt !== null ||
    entry.data.draft ||
    entry.data.missed ||
    entry.data.kind !== 'trade' ||
    !imported ||
    clip.basis !== 'import' ||
    clip.entryAt !== imported.tIn ||
    clip.exitAt !== (imported.tOut ?? undefined)
  )
    return []
  const targets: FrameTarget[] = [
    { role: 'before', at: imported.tIn - minute },
    { role: 'entry', at: imported.tIn }
  ]
  if (imported.tOut !== null) targets.push({ role: 'exit', at: imported.tOut })
  return targets.map((target) => {
    const at = target.at
    const piece = clip.pieces[findPiece(clip.pieces, at)]
    if (!piece) return { ...target, reason: 'No recording at this time' }
    const available = segments.filter((s) => s.start <= at && at < s.end && s.bytes > 0)
    const source = available[0]
    if (!source) return { ...target, reason: 'File unavailable' }
    if (available.length !== 1) return { ...target, reason: 'Overlapping recordings' }
    if (source.recovered || piece.segment.recovered) return { ...target, reason: 'Interrupted recording' }
    if (
      source.id !== piece.segment.id ||
      source.start !== piece.segment.start ||
      source.end !== piece.segment.end ||
      source.bytes !== piece.segment.bytes ||
      source.mime !== piece.segment.mime
    )
      return { ...target, reason: 'Recording changed' }
    return { ...target, source }
  })
}

export function frameKey(folder: string, targets: readonly FrameTarget[]) {
  return JSON.stringify([
    folder,
    ...targets.map((t) => [t.role, t.at, t.reason, t.source?.id, t.source?.start, t.source?.end, t.source?.bytes, t.source?.mime])
  ])
}

// currentTime alone can report the requested time even when a decoder kept
// a stale frame. Check the frame actually presented and reject clamped seeks.
export function presentedAt(target: FrameTarget, position: number, mediaTime: number): number | undefined {
  const s = target.source
  if (!s || s.recovered || !Number.isFinite(position) || !Number.isFinite(mediaTime)) return
  const targetMs = target.at - s.start
  const presented = s.start + Math.round(mediaTime * 1000)
  if (target.at < s.start || target.at >= s.end || presented < s.start || presented >= s.end) return
  if (Math.abs(position * 1000 - targetMs) > 20 || Math.abs(presented - target.at) > 200) return
  return presented
}
