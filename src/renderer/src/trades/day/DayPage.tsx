/**
 * STUB (shell). Stage B2 "Calendar and stats" replaces this file; the name and the props are the contract.
 *
 * One trading day's page (spec 6.5), opened over the strip by `openDay(day)`: the day's facts,
 * entries and pictures, its session log read-only, and "Review this day". It fills
 * <Page testId="day-page" bar={<PageBar … />}>.
 */
import '../../styles/trades-stats.css'
import type { DayKey } from '@shared/trades/types'
import { dayLong } from '../format'
import { useToday } from '../select'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'

export interface DayPageProps {
  day: DayKey
}

export function DayPage({ day }: DayPageProps) {
  const today = useToday()
  return (
    <Page testId="day-page" bar={<PageBar backLabel="Back">{dayLong(day, today)}</PageBar>}>
      {null}
    </Page>
  )
}
