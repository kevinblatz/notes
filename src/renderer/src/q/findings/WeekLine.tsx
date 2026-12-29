/**
 * The one line under the week he is in, in the calendar: what he let go in it, when that is two setups or more
 * (ask/keeps.ts `weekWords`). A click opens "What you let go" on Trade insights. A week without any has no line.
 *
 * The calendar loads it when the window has nothing else to do (CalendarView.tsx): his notes stand behind it.
 */
import { useEffect, useState } from 'react'
import { useConfig, useToday } from '../../trades/select'
import { weekWords } from '../ask/keeps'
import { useLetGo } from '../ask/letGo'
import { openLetGo } from '../insights/open'
import { toldDone, toldReady } from '../notes/told'

/** Once his notes are read: what the journal alone has of the week may be less, and is a year of trades to go through. */
export function WeekLine() {
  const [read, setRead] = useState(toldDone)
  useEffect(() => {
    let here = true
    const done = (): void => void (here && setRead(true))
    void toldReady().then(done, done)
    return () => {
      here = false
    }
  }, [])
  return read ? <WeekSaid /> : null
}

function WeekSaid() {
  const passed = useLetGo()
  const config = useConfig()
  const today = useToday()
  const words = weekWords(passed, today, config)
  if (!words) return null
  return (
    <div className="month-said" role="row">
      <span role="gridcell" aria-colspan={6}>
        <button
          type="button"
          className="link-button"
          data-testid="calendar-week-said"
          // Its own Enter and Space: the grid around it opens a day with them.
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
          }}
          onClick={() => void openLetGo()}
        >
          {words}
        </button>
      </span>
    </div>
  )
}
