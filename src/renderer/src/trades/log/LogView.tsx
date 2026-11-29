/**
 * STUB (shell). Stage B1 "Log" replaces this file; the name is the contract (no props).
 *
 * The Log (spec 6.4): the box on top (<CaptureBox variant="inline" onDone={inlineBoxDone} />),
 * then the view bar, the summary line and the table or the pictures. The root carries
 * data-testid="log". The shell draws the strip, the lens and the filter chips above it.
 *
 * This stand-in lists the lens's entries as plain rows (day, first words, result) that open the
 * entry page, so the shell can be used and tested before the real Log exists.
 */
import '../../styles/trades-log.css'
import { useMemo } from 'react'
import { markOf } from '@shared/trades/math'
import { netOf, sortEntries, tradeR } from '@shared/trades/query'
import { CaptureBox } from '../box/CaptureBox'
import { clearFilters, inlineBoxDone, openEntry } from '../actions'
import { day, result, summaryLine } from '../format'
import { useArrangement, useConfig, useLens, useLensEntries, useLensSummary, useQueryContext, useToday } from '../select'
import { EmptyState } from '../ui/EmptyState'
import { Mark } from '../ui/Mark'
import { Num } from '../ui/Num'

export function LogView() {
  const entries = useLensEntries()
  const summary = useLensSummary()
  const ctx = useQueryContext()
  const lens = useLens()
  const arrangement = useArrangement()
  const today = useToday()
  const name = useConfig().profile.name
  const rows = useMemo(() => sortEntries(entries, arrangement.sort, ctx), [entries, arrangement.sort, ctx])
  const filtered = lens.filters.length > 0 || lens.period.type !== 'all' || lens.scope.type !== 'all'
  return (
    <div className="stub-log" data-testid="log">
      <CaptureBox variant="inline" onDone={inlineBoxDone} />
      {rows.length === 0 ? (
        filtered ? (
          <EmptyState testId="log-empty" action={lens.filters.length > 0 ? { label: 'Clear filters', run: clearFilters } : undefined}>
            Nothing matches.
          </EmptyState>
        ) : (
          <EmptyState testId="log-empty">Nothing logged yet{name ? `, ${name}` : ''}. Type what happened and press Enter.</EmptyState>
        )
      ) : (
        <>
          <p className="stub-summary" data-testid="log-summary">
            {summaryLine(summary, lens.unit)}
          </p>
          <div className="stub-rows" role="list">
            {rows.map((entry) => (
              <div key={entry.id} role="listitem">
                <button type="button" className="stub-row" data-testid="log-row" onClick={() => openEntry(entry.id)}>
                  <Mark mark={markOf(entry, ctx.config.profile.breakevenBandR100)} run={entry.data.kind === 'run'} />
                  <span className="stub-row-day">{day(entry.data.day, today)}</span>
                  <span className="stub-row-words">{entry.data.rawText.trim().split('\n')[0] || 'Picture only'}</span>
                  <Num strong>{result(netOf(entry, ctx), tradeR(entry), lens.unit)}</Num>
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
