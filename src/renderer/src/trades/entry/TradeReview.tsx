/**
 * Under his words: the one "Q" button with what Q can do with this trade (add context, similar
 * setups, a review), and "Add a video" beside it. The rest is drawn only when there is something to
 * see: a check-in he wrote before, what he told Q at the chart, his videos, a recording of the
 * trade. Every action goes by the trade's own id, never by a second draft.
 */
import { useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { ctClockSeconds } from '@shared/bias/clock'
import { MenuList, Popover } from '../../components/ui'
import { TradeCheckin } from '../../q/behavior/TradeCheckin'
import { TradeVideos, useTradeVideos } from '../../q/clip/TradeVideos'
import { names, receiptOf, receiptText } from '../../q/research/decisions'
import { useMoments } from '../../q/research/moments'
import { inspectTrade, reviewWithQ, replayInLab } from '../../q/review'
import { ReplayCoverage } from '../../q/tape/ReplayCoverage'
import './trade-review.css'

export default function TradeReview({ entry }: { entry: Entry }) {
  const { id } = entry
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const videos = useTradeVideos(id)
  const moments = useMoments()
  const marks = useMemo(() => moments.filter((m) => m.entryId === id && m.kind !== 'note'), [moments, id])
  return (
    <section className="trade-review" aria-label="Q and videos">
      <div className="trade-review-actions">
        <button ref={button} type="button" className="entry-quiet" aria-label="Q, for this trade" aria-haspopup="menu" aria-expanded={open} data-testid="trade-q" onClick={() => setOpen(!open)}>
          Q
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        <Popover anchor={button.current} open={open} onClose={() => setOpen(false)} role="menu" label="Q">
          <MenuList
            onDone={() => setOpen(false)}
            entries={[
              { label: 'Add context with Q', onSelect: () => void reviewWithQ(id, 'append') },
              { label: 'Similar setups', onSelect: () => void inspectTrade(id, 'matches') },
              { label: 'Review with Q', onSelect: () => void reviewWithQ(id) }
            ]}
          />
        </Popover>
        {videos.clips?.length === 0 ? (
          <button type="button" className="entry-quiet" disabled={videos.busy} data-testid="trade-add-video" onClick={() => void videos.pick()}>
            Add a video
          </button>
        ) : null}
      </div>
      <TradeCheckin entry={entry} />
      {marks.length > 0 && (
        <details className="trade-marks">
          <summary>
            {marks.length} linked {marks.length === 1 ? 'bookmark' : 'bookmarks'} · Chicago time
          </summary>
          {marks.map((m) => (
            <div className="trade-mark" key={m.id}>
              <time>{ctClockSeconds(m.at)} CT</time>
              <b>{names[m.kind]}</b>
              <span>{m.text}</span>
              {receiptOf(m) !== 'live' && <small>{receiptText(m)}</small>}
            </div>
          ))}
          <button type="button" className="link-button" onClick={() => void inspectTrade(id, 'moments')}>
            Check bookmark links ↗
          </button>
        </details>
      )}
      <div className="trade-review-media">
        <TradeVideos videos={videos} />
        <ReplayCoverage entry={entry} onWatch={(tradeId) => void replayInLab(tradeId)} />
      </div>
    </section>
  )
}
