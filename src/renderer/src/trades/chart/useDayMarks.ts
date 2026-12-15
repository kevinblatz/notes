/** The day's trades as marks with their texts, numbered as the day's cards number them. */
import { useMemo } from 'react'
import type { ChartFit } from '@shared/trades/chart'
import { tradeNumbers } from '@shared/trades/query'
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
    // Only a trade that counts is drawn, by its number among those (query.ts `tradeNumbers`).
    const numbers = tradeNumbers(trades)
    for (const entry of trades) {
      const mark = markOf(entry, zone)
      const number = numbers.get(entry.id)
      if (mark && number !== undefined) out.push({ entry, mark, number, texts: textsOf(entry, number, ctx, unit) })
    }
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
