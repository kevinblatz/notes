/**
 * Stats (spec 6.6, 4.1): Overview, Edge, Process, Accounts over `useLensEntries()`, the page kept
 * in `config.ui.statsPage` (`setStatsPage`). The root carries data-testid="stats". It is unmounted
 * whenever it is not showing. A row, box, dot or bar opens its entries with `showInLog(filters)`.
 *
 * Fewer, honest numbers: every figure is stats.ts over his own entries, says what it left out,
 * and is not shown under its smallest sample. Nothing is ranked best or worst; rows sort by how
 * many trades they hold.
 *
 * The header says once how many trades the page rests on ("40 trades · 2 not taken"). The view measures
 * its width once (one ResizeObserver for every chart on every page) and hands it down.
 */
import '../../styles/trades-stats.css'
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { summarize } from '@shared/trades/query'
import type { StatsPage } from '@shared/trades/types'
import { clearFilters, setPeriod, setStatsPage } from '../actions'
import { tradesLine } from '../format'
import { useConfig, useLens, useLensEntries, useQueryContext } from '../select'
import { EmptyState } from '../ui/EmptyState'
import { AccountsPage } from './AccountsPage'
import { EdgePage } from './EdgePage'
import { OverviewPage } from './OverviewPage'
import { ProcessPage } from './ProcessPage'

const PAGES: ReadonlyArray<{ key: StatsPage; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'edge', label: 'Edge' },
  { key: 'process', label: 'Process' },
  { key: 'accounts', label: 'Accounts' }
]

/** The width the charts are drawn to. Observed, never polled; it settles with the window. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setWidth(Math.floor(element.clientWidth))
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry?.contentRect.width ?? 0)
      setWidth((last) => (last === next ? last : next))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

function PageTabs({ page }: { page: StatsPage }) {
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    const at = PAGES.findIndex((item) => item.key === page)
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step === 0 && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? PAGES.length - 1 : (at + step + PAGES.length) % PAGES.length
    setStatsPage(PAGES[next]!.key)
    requestAnimationFrame(() => document.getElementById(`stats-tab-${PAGES[next]!.key}`)?.focus())
  }
  return (
    <div className="palette-tabs stats-tabs" role="tablist" aria-label="Stats pages" onKeyDown={onKeyDown}>
      {PAGES.map((item) => (
        <button
          key={item.key}
          id={`stats-tab-${item.key}`}
          type="button"
          role="tab"
          aria-selected={page === item.key}
          aria-controls="stats-page"
          tabIndex={page === item.key ? 0 : -1}
          className={page === item.key ? 'is-selected' : ''}
          onClick={() => setStatsPage(item.key)}
          data-testid={`stats-tab-${item.key}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export function StatsView() {
  const page = useConfig().ui.statsPage
  const entries = useLensEntries()
  const ctx = useQueryContext()
  const lens = useLens()
  const summary = useMemo(() => summarize(entries, ctx), [entries, ctx])
  const [measure, width] = useWidth()

  return (
    <div className="stats" data-testid="stats" data-page={page}>
      <div className="stats-bar">
        <PageTabs page={page} />
        {/* How many trades the page rests on, said here once: "40 trades · 2 not taken". A figure that rests on fewer says what it left out. */}
        <p className="stats-rests" title={summary.missed + summary.said > 0 ? 'What you did not take, and what you only said, is in no figure here.' : undefined} data-testid="stats-rests-on">
          {tradesLine(summary)}
        </p>
      </div>
      <div ref={measure} className="stats-page" id="stats-page" role="tabpanel" aria-labelledby={`stats-tab-${page}`}>
        {summary.entries === 0 ? (
          <EmptyState
            testId="stats-empty"
            action={lens.filters.length > 0 ? { label: 'Clear filters', run: clearFilters } : lens.period.type !== 'all' ? { label: 'Show all time', run: () => setPeriod({ type: 'all' }) } : undefined}
          >
            Nothing to count here yet.
          </EmptyState>
        ) : width === 0 ? null : page === 'overview' ? (
          <OverviewPage width={width} />
        ) : page === 'edge' ? (
          <EdgePage width={width} />
        ) : page === 'process' ? (
          <ProcessPage />
        ) : (
          <AccountsPage width={width} />
        )}
      </div>
    </div>
  )
}
