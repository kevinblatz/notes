import { useEffect, useMemo } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { useStore } from '../../state/store'
import { useConfig } from '../../trades/select'
import { loadMoments, useMoments } from '../research/moments'
import { FrameReview } from './FrameReview'
import { frameKey, framePlan } from './framePlan'
import { refresh, useTape } from './controller'
import { clipFor, coverageText, playable, tradePlans } from './timeline'

interface Props {
  entry: Entry
  onWatch: (entryId: string) => void
}

/** Automatic coverage is metadata only. Extracting pictures is a separate opt-in. */
export function ReplayCoverage({ entry, onWatch }: Props) {
  // Trades remains mounted behind Q. Never open a decoder in the hidden tab.
  const visible = useStore((s) => s.tab === 'trades')
  const info = useTape((s) => s.info)
  const prefs = useTape((s) => s.prefs)
  const issue = useTape((s) => s.problem)
  const recording = useTape((s) => s.phase === 'recording' || s.phase === 'stopping')
  const zone = useConfig().profile.timeZone
  const marks = useMoments()
  const eligible = entry.data.kind === 'trade' && !entry.data.missed && !entry.data.draft && entry.deletedAt === null
  useEffect(() => {
    if (!eligible) return
    if (!useTape.getState().info) void refresh()
    void loadMoments().catch(() => {})
  }, [eligible])
  const sorted = useMemo(() => (info ? playable(info.segments) : undefined), [info?.segments])
  const clip = useMemo(() => {
    if (!eligible || !sorted) return
    const plan = tradePlans([entry], marks, zone, prefs.before, prefs.after)[0]
    return plan && clipFor(plan, sorted)
  }, [eligible, sorted, entry, marks, zone, prefs.before, prefs.after])
  const targets = useMemo(() => (clip?.pieces.length && info ? framePlan(clip, info.segments) : []), [clip, info])
  if (!eligible) return null
  let text = 'No automatic video for this trade. Start Session replay before trading.'
  if (!info) text = issue ? 'Couldn’t check the replay folder.' : 'Checking session recordings…'
  else if (clip?.pieces.length) text = 'Q recording · ' + coverageText(clip)
  else if (recording) text = 'No saved match yet. Q saves video every 30 seconds.'
  else if (info.segments.length) text = 'No recording overlaps this trade in the current replay folder.'
  return (
    <>
      <div className="entry-section-head" data-testid="replay-coverage">
        <span className="entry-section-title">{text}</span>
        {!!clip?.pieces.length && (
          <button className="link-button qt-watch-replay" type="button" onClick={() => onWatch(entry.id)}>
            Watch replay <ArrowUpRight size={14} aria-hidden />
          </button>
        )}
      </div>
      {visible && clip && info && targets.length > 0 && (
        <FrameReview clip={clip} entry={entry} targets={targets} stamp={frameKey(info.folder, targets)} />
      )}
    </>
  )
}
