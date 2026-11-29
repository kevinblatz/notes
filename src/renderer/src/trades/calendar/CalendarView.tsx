/**
 * STUB (shell). Stage B2 "Calendar and stats" replaces this file; the name is the contract (no props).
 *
 * The Calendar (spec 6.5): Monday to Friday and a week column, paged by month, over
 * `useScopeEntries()` (the lens without its period). The root carries data-testid="calendar".
 * It is unmounted whenever it is not showing. A day opens with `openDay(day)`.
 */
import '../../styles/trades-stats.css'
import { EmptyState } from '../ui/EmptyState'

export function CalendarView() {
  return (
    <div className="trades-stub" data-testid="calendar">
      <EmptyState>The calendar is not here yet.</EmptyState>
    </div>
  )
}
