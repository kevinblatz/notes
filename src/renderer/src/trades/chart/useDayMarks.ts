/** The day's trades as marks with their texts, numbered as the day's cards number them. */
import { useMemo } from 'react'
import type { ChartFit } from '@shared/trades/chart'
import type { DayKey, Entry } from '@shared/trades/types'
import { useDayTrades, useQueryContext, useUnit } from '../select'
import { useTrades } from '../store'
import type { DrawnTrade } from './Drawing'
import { markOf, textsOf, type MarkTexts } from './marks'
import { heldBox } from './scene'

export interface DayMark {
  entry: Entry
  mark: NonNullable<ReturnType<typeof markOf>>
  number: number
  texts: MarkTexts
}

export function useDayMarks(day: DayKey): DayMark[] {
  const trades = useDayTrades(day)
  const zone = useTrades((s) => s.config.profile.timeZone)
  const ctx = useQueryContext()
  const unit = useUnit()
  return useMemo(() => {
    const out: DayMark[] = []
    trades.forEach((entry, index) => {
      const mark = markOf(entry, zone)
      if (mark) out.push({ entry, mark, number: index + 1, texts: textsOf(entry, index + 1, ctx, unit) })
    })
    return out
  }, [trades, zone, ctx, unit])
}

/** The marks a fit holds, as the drawing takes them. */
export function drawnOn(fit: ChartFit, marks: readonly DayMark[]): DrawnTrade[] {
  const out: DrawnTrade[] = []
  for (const { mark, texts } of marks) {
    const box = heldBox(fit, mark)
    if (box) out.push({ mark, box, texts })
  }
  return out
}
