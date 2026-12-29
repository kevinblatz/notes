/**
 * Opening a figure's entries in the Log: the lens keeps its accounts, period and filters, the
 * figure's own filter is added (figures.ts `logFilters`), and what he did not take is left out,
 * so the Log shows the entries the figure counted, the same number of them.
 */
import type { Filter } from '@shared/trades/types'
import { showInLog } from '../actions'
import { getTrades } from '../store'
import { logFilters } from './figures'

export function openInLog(add: readonly Filter[]): void {
  showInLog(logFilters(getTrades().config.ui.lens.filters, add))
}

/** One value of one dimension: the commonest case. */
export function openKey(dim: Filter['dim'], ...values: string[]): void {
  openInLog([{ dim, values, not: false }])
}
