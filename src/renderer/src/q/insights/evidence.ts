import { CT } from '@shared/bias/clock'
import { useEffect, useMemo, useState } from 'react'
import { appNow } from '../../state/store'
import { ensureJournalLoaded } from '../../trades/actions'
import { allEntries, useAllEntries, useConfig, useToday } from '../../trades/select'
import { getTrades, useTrades } from '../../trades/store'
import { indexJournal, reportEvidence, type Journal } from './model'
import { tradingDayAt } from '@shared/trades/time'

export function useJournal() {
  const loaded = useTrades((s) => s.loaded)
  const error = useTrades((s) => s.loadError)
  const entries = useAllEntries()
  const config = useConfig()
  const today = useToday()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!loaded && !error) void ensureJournalLoaded()
  }, [loaded, error])
  useEffect(() => {
    const id = window.setInterval(() => setTick((x) => x + 1), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const journal = useMemo(
    () => indexJournal(entries, config, tradingDayAt(appNow(), CT), appNow(), CT),
    [entries, config, today, tick]
  )
  return { journal, loaded, error }
}
function evidence(journal: Journal, loaded: boolean, error: string | null, query: string) {
  const data = reportEvidence(journal, query)
  if (!loaded) {
    const status = error ? 'I could not open your journal. Retry from Trades.' : 'Your journal is loading.'
    data.answer = data.summary = data.context = status
  }
  return { ...data, loaded, error, journal }
}
export function useEvidence(query: string) {
  const { journal, loaded, error } = useJournal()
  return useMemo(() => evidence(journal, loaded, error, query), [journal, loaded, error, query])
}
export function getEvidence(query: string) {
  const state = getTrades()
  return evidence(
    indexJournal(allEntries(state), state.config, tradingDayAt(appNow(), CT), appNow(), CT),
    state.loaded,
    state.loadError,
    query
  )
}
