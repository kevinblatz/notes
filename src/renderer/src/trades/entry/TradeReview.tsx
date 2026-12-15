import { useMemo } from 'react'
import { ScanSearch, ArrowUpRight } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { ctClockSeconds } from '@shared/bias/clock'
import { momentsOf } from '@shared/trades/import/entry'
import { TradeCheckin } from '../../q/behavior/TradeCheckin'
import { TradeVideos } from '../../q/clip/TradeVideos'
import { names, receiptOf, receiptText } from '../../q/research/decisions'
import { useMoments } from '../../q/research/moments'
import { inspectTrade, reviewWithQ, replayInLab } from '../../q/review'
import { ReplayCoverage } from '../../q/tape/ReplayCoverage'
import { useConfig } from '../select'
import './trade-review.css'

/** All actions pass the original journal id, never a second draft. */
export default function TradeReview({ entry }: { entry: Entry }) {
  const { id, data } = entry
  const moments = useMoments()
  const marks = useMemo(() => moments.filter((m) => m.entryId === id && m.kind !== 'note'), [moments, id])
  const zone = useConfig().profile.timeZone
  const at = momentsOf(data, zone)?.tIn
  const before = data.shots.filter((s) => s.role === 'before').length
  return (
    <section className="trade-review" aria-label="Trade review">
      <div className="trade-review-actions">
        <strong>Review this trade</strong>
        <button type="button" className="link-button" onClick={() => void reviewWithQ(id, 'append')}>
          Add context with Q
        </button>
        <button type="button" className="link-button" onClick={() => void inspectTrade(id, 'matches')}>
          <ScanSearch size={15} aria-hidden /> Similar setups
        </button>
        <button type="button" className="link-button" onClick={() => void reviewWithQ(id)}>
          Review with Q <ArrowUpRight size={14} aria-hidden />
        </button>
      </div>
      <div className="trade-review-info">
        {at == null
          ? 'Add the entry time here or import the fill in Trades so Q can compare this setup.'
          : before
            ? before +
              (before === 1 ? ' Before picture linked.' : ' Before pictures linked.') +
              ' Similar setups uses the chart as it looked before entry.'
            : data.shots.length
              ? 'The label under a picture says when it was taken. Choose Before only for charts that show no entry or result.'
              : 'For Similar setups, add a chart above and label it Before. Only use pictures taken before the fill.'}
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
        <TradeVideos entryId={id} />
        <ReplayCoverage entry={entry} onWatch={(tradeId) => void replayInLab(tradeId)} />
      </div>
    </section>
  )
}
