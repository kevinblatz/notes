/**
 * Under his words: the one "Q" button with what Q can do with this trade (add context, similar
 * setups, a review), and "Add a video" beside it. The rest is drawn only when there is something to
 * see: a check-in he wrote before, his videos, a recording of the trade. What he told Q at the chart
 * stands with his notes around the trade (q/notes/AroundTrade.tsx). Every action goes by the trade's
 * own id, never by a second draft.
 */
import { useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { MenuList, Popover } from '../../components/ui'
import { TradeCheckin } from '../../q/behavior/TradeCheckin'
import { TradeVideos, useTradeVideos } from '../../q/clip/TradeVideos'
import { replayInLab, reviewWithQ, similarTo } from '../../q/review'
import { ReplayCoverage } from '../../q/tape/ReplayCoverage'
import './trade-review.css'

export default function TradeReview({ entry }: { entry: Entry }) {
  const { id } = entry
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const videos = useTradeVideos(id)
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
              { label: 'Similar setups', onSelect: () => void similarTo(id) },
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
      <div className="trade-review-media">
        <TradeVideos videos={videos} />
        <ReplayCoverage entry={entry} onWatch={(tradeId) => void replayInLab(tradeId)} />
      </div>
    </section>
  )
}
