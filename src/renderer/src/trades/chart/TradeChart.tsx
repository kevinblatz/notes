/**
 * One entry drawn on its day (DAY.md 3 and 5.4, IMPORT.md 5.2): on the day's chart he pasted, else on
 * the day's candles the app kept by itself.
 *
 * His chart pictures live on the day's own record, each with its fit (how its pixels map to prices
 * and moments); Eval | Funded: on the page of the trade's own calendar, or the other one's when only
 * that holds it. The one drawn on is the picture whose fit holds the trade's In, the finest candles
 * first. The candles (feed.ts) are asked for only when no picture of his holds the trade, and drawn
 * only when his fills lie in them. Neither is ever changed: the trade is drawn over it, live, from the
 * entry's own numbers.
 *
 *   'trade'   the part around this trade with room around it: entry, exit, stop and target drawn
 *   'before'  the same up to the entry: what he saw when he took it. A picture is cut at the entry
 *             candle; candles end with the last whole minute before the In.
 *
 * Renders nothing when there is neither, or when the entry cannot be drawn (a run, a missed trade, no
 * In price). The trade page then shows the trade's own pictures.
 */
import '../../styles/trades-chart.css'
import { useEffect, useMemo, useState } from 'react'
import { beforeStretch, minuteOf, pictureOf, tradeStretch } from '@shared/candles/picture'
import type { TradeMark } from '@shared/trades/chart'
import { zoneOffsetMinutes } from '@shared/trades/time'
import type { Entry, Shot } from '@shared/trades/types'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { entrySeen, useEntry, useQueryContext, useTradeNumber, useUnit } from '../select'
import { useTrades, type TradesState } from '../store'
import type { CandleShot } from './Candles'
import { dayChartRecordFor } from './dayRecord'
import { Drawing, type DrawnTrade } from './Drawing'
import { feedDayOf, feedOf, useFeedDay, type FeedMarket } from './feed'
import type { Rect } from './layout'
import { markOf, textsOf } from './marks'
import { sizeOf } from './pixels'
import { chartsHolding, cropOf, heldBox, type ChartShot } from './scene'

export interface EntryChartProps {
  /** The entry's id: the component reads the entry and the day's record itself and redraws when either changes. */
  entryId: string
  view: 'trade' | 'before'
  /** Makes the picture a button (the trade page's stage opens it large). */
  onOpen?: () => void
  /** Width over height the crop aims for. Default 16 / 10. */
  aspect?: number
  /** A thumbnail or a tile: candles without their scales. */
  bare?: boolean
  className?: string
  testId?: string
}

/** What a trade is drawn on: a chart he pasted, or the candles the app kept. */
export type DrawnOn = 'his' | 'feed'

const DEFAULT_ASPECT = 16 / 10

/** The picture's own size: as stored, else read from the file once. */
export function usePictureSize(shot: Pick<Shot, 'attachmentId' | 'width' | 'height'> | null): { width: number; height: number } | null {
  const known = shot && shot.width && shot.height ? { width: shot.width, height: shot.height } : null
  const [read, setRead] = useState<{ id: string; size: { width: number; height: number } } | null>(null)
  const id = shot?.attachmentId ?? null
  useEffect(() => {
    if (known || id === null) return
    let live = true
    sizeOf(id).then(
      (size) => {
        if (live && size.width > 0) setRead({ id, size })
      },
      () => undefined
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, known === null])
  return known ?? (read && read.id === id ? read.size : null)
}

/** The chart of his this entry is drawn on, or null: the store's own answer, so a selector can ask it. */
function chartOfEntry(entry: Entry | null, state: TradesState): { shot: ChartShot; mark: TradeMark } | null {
  if (!entry) return null
  const mark = markOf(entry, state.config.profile.timeZone)
  if (!mark) return null
  // The day's chart pictures are on that day's page: in the trade's own calendar, else the other one's (dayRecord.ts).
  const record = dayChartRecordFor(entry, state)
  if (!record) return null
  const shot = chartsHolding(record.data.shots, mark)[0]
  return shot ? { shot, mark } : null
}

/** The kept candles this entry is drawn on, or null. */
const candlesOfEntry = (entry: Entry | null, state: TradesState, held?: Parameters<typeof feedOf>[2]): FeedMarket | null => (entry && markOf(entry, state.config.profile.timeZone) ? feedOf(entry, state, held) : null)

/** The day page this entry's chart is read from (dayRecord.ts): the same answer for the drawing and for the pictures that stand in. */
export const useDayChartRecord = (entryId: string): Entry | null => useTrades((state) => dayChartRecordFor(entrySeen(entryId, state), state))

/** `useHasEntryChart` for one of many, outside a hook: the candles it knows of so far. */
export const hasEntryChart = (entry: Entry, state: TradesState): boolean => chartOfEntry(entry, state) !== null || candlesOfEntry(entry, state) !== null

/** The kept candles for an entry that no chart of his holds, asked for while the caller is on screen. */
function useEntryCandles(entryId: string): { his: boolean; market: FeedMarket | null } {
  const his = useTrades((state) => chartOfEntry(entrySeen(entryId, state), state) !== null)
  const day = useTrades((state) => (his ? null : feedDayOf(entrySeen(entryId, state)?.data)))
  const held = useFeedDay(day)
  return { his, market: useTrades((state) => (his ? null : candlesOfEntry(entrySeen(entryId, state), state, held))) }
}

/** What EntryChart draws this entry on; null when it would draw nothing (so a page can lay itself out before it does). His own chart always wins. */
export function useDrawnOn(entryId: string): DrawnOn | null {
  const { his, market } = useEntryCandles(entryId)
  return his ? 'his' : market ? 'feed' : null
}

/** Whether EntryChart would draw something for this entry. */
export const useHasEntryChart = (entryId: string): boolean => useDrawnOn(entryId) !== null

const known = (price: number | null): price is number => price !== null

/** One trade on the kept candles: the stretch around it, or the one before it with nothing of how it went. */
function candleView({ candles, day }: FeedMarket, mark: TradeMark, view: 'trade' | 'before', aspect: number, zone: string): { shot: CandleShot; size: { width: number; height: number } } | null {
  const before = view === 'before'
  const picture = pictureOf(before ? candles.filter((candle) => candle.t < minuteOf(mark.tIn)) : candles, {
    ...(before ? beforeStretch(day, mark) : tradeStretch(day, mark)),
    aspect,
    offsetMin: zoneOffsetMinutes(mark.tIn, zone),
    prices: before ? [mark.entry] : [mark.entry, mark.exit, mark.stop, mark.target].filter(known)
  })
  return picture && { shot: { id: `feed-${mark.id}`, chart: picture.fit, candles: picture.candles }, size: picture.size }
}

interface Found {
  shot: ChartShot | CandleShot
  mark: TradeMark
  /** The picture's size when it is known without reading the file. */
  size: { width: number; height: number } | null
}

/** One that cannot be drawn is none: whatever it stands on is as it is. */
export function EntryChart(props: EntryChartProps) {
  return (
    <ErrorBoundary key={props.entryId} where="a trade’s chart" instead={null}>
      <DrawnEntry {...props} />
    </ErrorBoundary>
  )
}

function DrawnEntry({ entryId, view, onOpen, aspect = DEFAULT_ASPECT, bare = false, className, testId }: EntryChartProps) {
  const entry = useEntry(entryId)
  const record = useDayChartRecord(entryId)
  const zone = useTrades((state) => state.config.profile.timeZone)
  const ctx = useQueryContext()
  const unit = useUnit()
  const number = useTradeNumber(entryId)
  const { market } = useEntryCandles(entryId)

  const found = useMemo((): Found | null => {
    const mark = entry ? markOf(entry, zone) : null
    if (!mark) return null
    const shot = record ? chartsHolding(record.data.shots, mark)[0] : undefined
    if (shot) return { shot, mark, size: null }
    const candles = market ? candleView(market, mark, view, aspect, zone) : null
    return candles && { ...candles, mark }
  }, [entry, record, zone, market, view, aspect])
  const read = usePictureSize(found && 'attachmentId' in found.shot ? found.shot : null)
  const size = found?.size ?? read
  const box = useMemo(() => (found ? heldBox(found.shot.chart, found.mark) : null), [found])

  const drawn = useMemo((): DrawnTrade[] => {
    if (!found || !box || !entry) return []
    // Before the reveal nothing of the result is even worked out into words.
    const texts = textsOf(entry, number, ctx, unit)
    const safe = view === 'before' ? { ...texts, outText: null, stopText: null, targetText: null, tone: null, name: texts.nameBefore } : texts
    return [{ mark: view === 'before' ? { ...found.mark, tOut: null, exit: null } : found.mark, box, texts: safe }]
  }, [found, box, entry, number, ctx, unit, view])

  if (!found || !box || !size || drawn.length === 0) return null
  const { plot } = found.shot.chart
  // Candles were made for this trade: all of them show. A picture is cut around it.
  const crop: Rect = 'candles' in found.shot ? (bare ? { x: plot.x0, y: plot.y0, width: plot.x1 - plot.x0, height: plot.y1 - plot.y0 } : { x: 0, y: 0, ...size }) : cropOf(found.shot.chart, found.mark, box, size, aspect, view)
  const label = view === 'before' ? `${drawn[0]!.texts.nameBefore}, on the day’s chart before the entry` : `${drawn[0]!.texts.name}, drawn on the day’s chart`
  const drawing = (
    <Drawing
      shot={found.shot}
      size={size}
      crop={crop}
      view={view}
      trades={drawn}
      bare={bare}
      label={label}
      className={onOpen ? undefined : className}
      testId={onOpen ? undefined : testId ?? 'entry-chart'}
    />
  )
  if (!onOpen) return drawing
  return (
    <button type="button" className={`tc-open${className ? ` ${className}` : ''}`} data-testid={testId ?? 'entry-chart'} data-view={view} aria-label={`${label}. Open it large`} onClick={onOpen}>
      {drawing}
    </button>
  )
}
