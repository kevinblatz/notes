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

/**
 * The recording that covers a trade, with the way to watch it; nothing while none does. What
 * covers it is worked out from times alone. Taking pictures out of a recording is his own choice.
 */
export function ReplayCoverage({ entry, onWatch }: Props) {
  // Trades remains mounted behind Q. Never open a decoder in the hidden tab.
  const visible = useStore((s) => s.tab === 'trades')
  const info = useTape((s) => s.info)
  const prefs = useTape((s) => s.prefs)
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
  if (!info || !clip?.pieces.length) return null
  return (
    <>
      <div className="entry-section-head" data-testid="replay-coverage">
        <span className="entry-section-title">{'Q recording · ' + coverageText(clip)}</span>
        <button className="link-button qt-watch-replay" type="button" onClick={() => onWatch(entry.id)}>
          Watch replay <ArrowUpRight size={14} aria-hidden />
        </button>
      </div>
      {visible && targets.length > 0 && (
        <FrameReview clip={clip} entry={entry} targets={targets} stamp={frameKey(info.folder, targets)} />
      )}
    </>
  )
}
