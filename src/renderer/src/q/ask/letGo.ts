/**
 * The setups he let go, each once: the ones in his journal, and the ones he tells of in the notes q may read
 * (notes/told.ts). The one list behind Q's answers, what Q says by itself, and Trade insights.
 */
import { CT } from '@shared/bias/clock'
import { tradingDayAt } from '@shared/trades/time'
import { useMemo } from 'react'
import { appNow } from '../../state/store'
import { allEntries, useAllEntries, useConfig, useToday } from '../../trades/select'
import { getTrades } from '../../trades/store'
import { toldBetween, toldVersion, useTold } from '../notes/told'
import { passedOf, type Passed } from './trades'

let last: { of: readonly unknown[]; rows: readonly Passed[] } | null = null
/**
 * Oldest first, up to today, as far as the notes are worked out (told.ts `toldReady`). One of a note has `note`, and is
 * opened with `openTold(id)`. His trades are gone through again only when they, what he tells or the day have changed:
 * the morning reminder asks every few moments.
 */
export function letGoNow(): readonly Passed[] {
  const state = getTrades()
  const today = tradingDayAt(appNow(), CT)
  const of = [state.entries, state.config, today, toldVersion()]
  if (!last || last.of.some((one, i) => one !== of[i])) last = { of, rows: passedOf(allEntries(state), state.config, today, toldBetween('', today)) }
  return last.rows
}
/** The same for a view, drawn again when the journal or the notes change. */
export function useLetGo(): readonly Passed[] {
  const entries = useAllEntries()
  const config = useConfig()
  const today = useToday()
  const told = useTold()
  return useMemo(() => letGoNow(), [entries, config, today, told])
}
