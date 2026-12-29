import { useEffect, useMemo, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { CT } from '@shared/bias/clock'
import type { Entry } from '@shared/trades/types'
import { isLive } from '@shared/trades/query'
import { tradingDayAt } from '@shared/trades/time'
import { ctStamp } from '@shared/timeWindow'
import { appNow } from '../../state/store'
import { useConfig } from '../../trades/select'
import { indexJournal } from '../insights/model'
import { useMoments, useMomentsLoaded } from '../research/moments'
import { checkinText, keepSight, tradeKey } from './checkins'
import { useCheckins } from './Editor'
import { firstSight, givenAgain, linkedTo, pageSays, settle, tradeSide, type Difference } from './report'
import './trade-checkin.css'

/**
 * Q no longer asks for a check-in on a trade: the trade's own page holds how he felt, his
 * mistakes and rules, and what he wrote, and Q reads them there (report.ts). A check-in he saved
 * before stays: it is shown here as he gave it, read only, and never deleted. Where it and this
 * page, or what he told Q at the moment (a bookmark linked to the trade), say different things,
 * each is listed with which of the two counts: the side Behavior compares, built once
 * (report.ts `tradeSide`), and his later word, decided at first sight (report.ts `settle`), so
 * nothing he said changes in silence and he settles it here, on the page. Nothing is drawn for a
 * trade without one.
 */
export function TradeCheckin({ entry }: { entry: Entry }) {
  if (!isLive(entry) || entry.data.kind !== 'trade' || entry.data.missed) return null
  return <EarlierCheckin key={tradeKey(entry)} entry={entry} />
}

/** "Your check-in said No revenge; this page says Revenge. This page counts: …" */
function differenceText(item: Difference): string {
  if (item.told) {
    const both = `Your check-in said ${item.checkin}; you told Q ${item.page} at the moment.`
    return `${both} ${item.counts === 'page' ? 'That counts: this trade changed after you saved the check-in.' : 'Your check-in counts: you saved it later.'}`
  }
  const both = `Your check-in said ${item.checkin}; this page says ${item.page}.`
  return `${both} ${item.counts === 'page' ? 'This page counts: it changed after you saved the check-in.' : 'Your check-in counts: you saved it later. Change this answer on the page to settle it.'}`
}

function EarlierCheckin({ entry }: { entry: Entry }) {
  const input = useCheckins()
  const config = useConfig()
  const moments = useMoments()
  const momentsRead = useMomentsLoaded()
  const saved = input.notes.trades[tradeKey(entry)]
  // The trade as Behavior reads it: its place in the journal, and the bookmarks linked to it.
  const seen = useMemo(() => {
    const now = appNow()
    const journal = indexJournal([entry], config, tradingDayAt(now, CT), now, CT)
    const linked = linkedTo(entry.id, moments, now)
    return { journal, linked, now, side: tradeSide(entry, journal.rows[0], linked) }
  }, [entry, config, moments])
  // First sight, when nothing kept it yet (behavior/Editor.tsx `seeEarlierCheckins`): before this
  // page changes, kept with the check-in, so a picture or a star added here moves none of its answers.
  // Tried once while the page is open.
  const sighted = useRef(false)
  const { ok, save } = input
  useEffect(() => {
    if (sighted.current || !saved || saved.seen || !ok || !momentsRead) return
    sighted.current = true
    const sight = firstSight({ journal: seen.journal, entries: [entry], config, notes: { version: 1, days: {}, trades: { [tradeKey(entry)]: saved } }, moments: seen.linked, now: seen.now })
    if (Object.keys(sight.trades).length) save((next) => void keepSight(next, { trades: sight.trades, days: {} }))
  }, [saved, ok, save, momentsRead, seen, entry, config])
  // An answer he takes off this page and gives again is his later word (report.ts `givenAgain`).
  const before = useRef(entry)
  useEffect(() => {
    const was = before.current
    before.current = entry
    if (was === entry || !saved?.seen || !ok) return
    const next = givenAgain(saved.seen, pageSays(was.data), pageSays(entry.data), seen.side.page)
    if (next) save((notes) => void (notes.trades[tradeKey(entry)] && (notes.trades[tradeKey(entry)]!.seen = next)))
  }, [entry, saved, ok, save, seen])
  if (!saved && !input.error) return null
  const differs = saved ? settle(seen.side.page, saved, entry.updatedAt, seen.side.told).differs : []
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
          rules go on this page, and Behavior reads them here. Where this page, and what you told Q at the moment, say nothing,
          this answer counts; where they say something different, the later of the two does, until that answer changes here.
        </small>
      )}
    </details>
  )
}
