/**
 * STUB (shell). Stage B2 "Calendar and stats" replaces this file; the name is the contract (no props).
 *
 * Stats (spec 6.6): Overview, Edge, Process, Accounts over `useLensEntries()`, the page kept in
 * `config.ui.statsPage` (`setStatsPage`). The root carries data-testid="stats". It is unmounted
 * whenever it is not showing. A row, box, dot or bar opens its entries with `showInLog(filters)`.
 */
import '../../styles/trades-stats.css'
import { EmptyState } from '../ui/EmptyState'

export function StatsView() {
  return (
    <div className="trades-stub" data-testid="stats">
      <EmptyState>Stats are not here yet.</EmptyState>
    </div>
  )
}
