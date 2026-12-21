import { ChevronDown } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { isLive } from '@shared/trades/query'
import { ctStamp } from '@shared/timeWindow'
import { checkinText, tradeKey } from './checkins'
import { useCheckins } from './Editor'
import { pageSays, settle, type Difference } from './report'
import './trade-checkin.css'

/**
 * Q no longer asks for a check-in on a trade: the trade's own page holds how he felt, his
 * mistakes and rules, and what he wrote, and Q reads them there (report.ts). A check-in he saved
 * before stays: it is shown here as he gave it, read only, and never deleted. Where it and this
 * page say different things, each is listed with which of the two counts (the later: report.ts
 * `settle`), so nothing he said changes in silence and he settles it here, on the page. Nothing is
 * drawn for a trade without one.
 */
export function TradeCheckin({ entry }: { entry: Entry }) {
  if (!isLive(entry) || entry.data.kind !== 'trade' || entry.data.missed) return null
  return <EarlierCheckin key={tradeKey(entry)} entry={entry} />
}

/** "Your check-in said No revenge; this page says Revenge. This page counts: …" */
function differenceText(item: Difference): string {
  const both = `Your check-in said ${item.checkin}; this page says ${item.page}.`
  return item.counts === 'page'
    ? `${both} This page counts: it changed after you saved the check-in.`
    : `${both} Your check-in counts: you saved it after this page last changed. Edit this page to settle it.`
}

function EarlierCheckin({ entry }: { entry: Entry }) {
  const input = useCheckins()
  const saved = input.notes.trades[tradeKey(entry)]
  if (!saved && !input.error) return null
  const differs = saved ? settle(pageSays(entry.data), saved, entry.updatedAt).differs : []
  return (
    <details className="trade-checkin" data-testid="earlier-checkin" open={differs.length > 0 ? true : undefined}>
      <summary>
        <ChevronDown size={15} aria-hidden="true" />
        <b>Earlier check-in</b>
        <span>{saved ? checkinText(saved) : ''}</span>
      </summary>
      {input.error && <p role="alert">{input.error}</p>}
      {differs.length > 0 && (
        <ul className="trade-checkin-differs" data-testid="earlier-checkin-differs">
          {differs.map((item) => (
            <li key={item.field} data-counts={item.counts}>
              {differenceText(item)}
            </li>
          ))}
        </ul>
      )}
      {saved && (
        <small>
          You saved this in Q on {ctStamp(saved.at)}. Q no longer asks for check-ins: how you felt, your mistakes and your
          rules go on this page, and Behavior reads them here. Where this page says nothing, this answer counts; where both
          say something different, the later of the two does.
        </small>
      )}
    </details>
  )
}
