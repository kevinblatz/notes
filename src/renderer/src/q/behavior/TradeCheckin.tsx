import { ChevronDown } from 'lucide-react'
import type { Entry } from '@shared/trades/types'
import { isLive } from '@shared/trades/query'
import { ctStamp } from '@shared/timeWindow'
import { checkinText, tradeKey } from './checkins'
import { useCheckins } from './Editor'
import './trade-checkin.css'

/**
 * Q no longer asks for a check-in on a trade: the trade's own page holds how he felt, his
 * mistakes and rules, and what he wrote, and Q reads them there (report.ts). A check-in he saved
 * before stays: it is shown here as he gave it, read only, and never deleted. Nothing is drawn for
 * a trade without one.
 */
export function TradeCheckin({ entry }: { entry: Entry }) {
  if (!isLive(entry) || entry.data.kind !== 'trade' || entry.data.missed) return null
  return <EarlierCheckin key={tradeKey(entry)} entry={entry} />
}

function EarlierCheckin({ entry }: { entry: Entry }) {
  const input = useCheckins()
  const saved = input.notes.trades[tradeKey(entry)]
  if (!saved && !input.error) return null
  return (
    <details className="trade-checkin" data-testid="earlier-checkin">
      <summary>
        <ChevronDown size={15} aria-hidden="true" />
        <b>Earlier check-in</b>
        <span>{saved ? checkinText(saved) : ''}</span>
      </summary>
      {input.error && <p role="alert">{input.error}</p>}
      {saved && (
        <small>
          You saved this in Q on {ctStamp(saved.at)}. Q no longer asks for check-ins: how you felt, your mistakes and your
          rules go on this page, and Behavior reads them here. This answer still counts where the page says nothing.
        </small>
      )}
    </details>
  )
}
