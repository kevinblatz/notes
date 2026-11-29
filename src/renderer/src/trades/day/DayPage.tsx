/**
 * One trading day's page (spec 6.5), opened over the strip by `openDay(day)`: the day's facts,
 * entries and pictures, its session log read-only, and "Review this day" (day/DayContent.tsx,
 * which the Calendar's day pane shares). It fills <Page testId="day-page" bar={<PageBar … />}>.
 *
 * The heading is the long date. His name, when the journal has one, is said here once, quietly
 * above it ("Kev’s day"): spec 7 allows it in three places and this is one of them.
 */
import '../../styles/trades-stats.css'
import type { DayKey } from '@shared/trades/types'
import { day as dayShort, dayLong } from '../format'
import { useConfig, useToday } from '../select'
import { Page } from '../ui/Page'
import { PageBar } from '../ui/PageBar'
import { DayContent } from './DayContent'

export interface DayPageProps {
  day: DayKey
}

export function DayPage({ day }: DayPageProps) {
  const today = useToday()
  const name = useConfig().profile.name.trim()
  return (
    <Page testId="day-page" bar={<PageBar backLabel="Back">{dayShort(day, today)}</PageBar>}>
      <article className="day-page">
        <header className="day-heading">
          {name !== '' ? <p className="day-kicker">{name}’s day</p> : null}
          <h1>{dayLong(day, today)}</h1>
        </header>
        <DayContent day={day} />
      </article>
    </Page>
  )
}
