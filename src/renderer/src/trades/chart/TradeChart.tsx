/**
 * One entry drawn on the day's chart (DAY.md 3 and 5.4, IMPORT.md 5.2). The day's chart pictures
 * live on the day's own record, each with its fit (how its pixels map to prices and moments);
 * Eval | Funded: on the page of the trade's own calendar, or the other one's when only that holds it.
 * The picture is never changed: the trade is drawn over it, live, from the entry's own numbers.
 *
 *   'trade'   the picture cropped around this trade with room around it: entry, exit, stop and target drawn
 *   'before'  cropped the same way and cut at the entry candle: what he saw when he took it
 *
 * The picture drawn on is the day's chart picture whose fit holds the trade's In (the finest
 * candles first). Renders nothing when there is none, or when the entry cannot be drawn (a run,
 * a missed trade, no In price). The trade page then shows the trade's own pictures.
 */
import '../../styles/trades-chart.css'
import { useEffect, useMemo, useState } from 'react'
import type { Entry, Shot } from '@shared/trades/types'
import { entrySeen, useEntry, useQueryContext, useTradeNumber, useUnit } from '../select'
import { useTrades, type TradesState } from '../store'
import { dayChartRecordFor } from './dayRecord'
import { Drawing, type DrawnTrade } from './Drawing'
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
  className?: string
  testId?: string
}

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

/** The chart picture this entry is drawn on, or null: the store's own answer, so a selector can ask it. */
function chartOfEntry(entry: Entry | null, state: TradesState): { shot: ChartShot; mark: NonNullable<ReturnType<typeof markOf>> } | null {
  if (!entry) return null
  const mark = markOf(entry, state.config.profile.timeZone)
  if (!mark) return null
  // The day's chart pictures are on that day's page: in the trade's own calendar, else the other one's (dayRecord.ts).
  const record = dayChartRecordFor(entry, state)
  if (!record) return null
  const shot = chartsHolding(record.data.shots, mark)[0]
  return shot ? { shot, mark } : null
}

/** The day page this entry's chart is read from (dayRecord.ts): the same answer for the drawing and for the pictures that stand in. */
export const useDayChartRecord = (entryId: string): Entry | null => useTrades((state) => dayChartRecordFor(entrySeen(entryId, state), state))

/** `useHasEntryChart` for one of many, outside a hook. */
export const hasEntryChart = (entry: Entry, state: TradesState): boolean => chartOfEntry(entry, state) !== null

/** Whether EntryChart would draw something for this entry (so a page can lay itself out before it does). */
export function useHasEntryChart(entryId: string): boolean {
  return useTrades((state) => chartOfEntry(entrySeen(entryId, state), state) !== null)
}

export function EntryChart({ entryId, view, onOpen, aspect = DEFAULT_ASPECT, className, testId }: EntryChartProps) {
  const entry = useEntry(entryId)
  const record = useDayChartRecord(entryId)
  const zone = useTrades((state) => state.config.profile.timeZone)
  const ctx = useQueryContext()
  const unit = useUnit()
  const number = useTradeNumber(entryId)

  const found = useMemo(() => {
    if (!entry || !record) return null
    const mark = markOf(entry, zone)
    if (!mark) return null
    const shot = chartsHolding(record.data.shots, mark)[0]
    if (!shot) return null
    const box = heldBox(shot.chart, mark)
    return box ? { shot, mark, box } : null
  }, [entry, record, zone])
  const size = usePictureSize(found?.shot ?? null)

  const drawn = useMemo((): DrawnTrade[] => {
    if (!found || !entry) return []
    // Before the reveal nothing of the result is even worked out into words.
    const texts = textsOf(entry, number, ctx, unit)
    const safe = view === 'before' ? { ...texts, outText: null, stopText: null, targetText: null, tone: null, name: texts.nameBefore } : texts
    return [{ mark: view === 'before' ? { ...found.mark, tOut: null, exit: null } : found.mark, box: found.box, texts: safe }]
  }, [found, entry, number, ctx, unit, view])

  if (!found || !size || drawn.length === 0) return null
  const crop = cropOf(found.shot.chart, found.mark, found.box, size, aspect, view)
  const label = view === 'before' ? `${drawn[0]!.texts.nameBefore}, on the day’s chart before the entry` : `${drawn[0]!.texts.name}, drawn on the day’s chart`
  const drawing = (
    <Drawing
      shot={found.shot}
      size={size}
      crop={crop}
      view={view}
      trades={drawn}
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
