import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildDictionary, Speller } from '@shared/spelling'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readerContext } from '@shared/trades/reader/context'
import { defaultContext, readEntry, type ReaderContext, type Suggestion } from '@shared/trades/reader/read'
import type { Entry, EntryData, JournalConfig, Leg } from '@shared/trades/types'

export const speller = new Speller(buildDictionary(readFileSync(resolve(__dirname, '../../../src/shared/words/en-US.txt'), 'utf8')))

/** Saturday 28 November 2026, 14:00 local: the moment every corpus paragraph is logged at. */
export const NOW = new Date(2026, 10, 28, 14, 0, 0).getTime()

export function context(patch: Partial<ReaderContext> = {}): ReaderContext {
  return { ...defaultContext(NOW, speller), ...patch }
}

/** One suggestion as a line: "high direction:long «took long»". */
export function line(text: string, suggestion: Suggestion): string {
  const value = suggestion.value as { phase?: string | null; tf?: string | null; per?: string | null } | null
  const extra = suggestion.field === 'confluence' && value?.tf ? `@${value.tf}` : ''
  return `${suggestion.confidence} ${suggestion.key}${extra} «${suggestion.spans.map((span) => text.slice(span.from, span.to)).join(' … ')}»`
}

export function reading(text: string, ctx: ReaderContext = context()): string[] {
  return readEntry(text, ctx).suggestions.map((suggestion) => line(text, suggestion))
}

/** The same moment through the journal's own door: a config's lists, adapted for the reader. */
export function journalContext(config: JournalConfig = defaultJournalConfig(), history: Entry[] = [], patch: Partial<ReaderContext> = {}): ReaderContext {
  return { ...readerContext(config, history, NOW, speller), today: '2026-11-28', ...patch }
}

/** An entry with nothing in it, logged at NOW on Friday 27 November 2026 (the trading day a Saturday belongs to). */
export function blankData(patch: Partial<EntryData> = {}): EntryData {
  return {
    draft: false,
    kind: 'trade',
    missed: false,
    day: '2026-11-27',
    loggedAt: NOW,
    entryMin: null,
    exitMin: null,
    windowStartMin: null,
    windowEndMin: null,
    instrument: null,
    direction: null,
    bias: null,
    session: null,
    setup: null,
    timeframes: [],
    confluences: [],
    entryPrice: null,
    stopPrice: null,
    targetPrice: null,
    exitPrice: null,
    stopDistance: null,
    resultPoints: null,
    outcome: null,
    r: null,
    riskCents: null,
    contracts: null,
    legs: [],
    tradeCountMin: null,
    tradeCountMax: null,
    winners: null,
    losers: null,
    breakevens: null,
    rules: [],
    mistakes: [],
    states: [],
    rawText: '',
    writeUp: null,
    shots: [],
    noteIds: [],
    review: { lookedAt: null, takeAgain: null, model: false, lesson: '' },
    reader: { applied: [], dismissed: [], spans: {} },
    origins: {},
    ...patch
  }
}

/** A leg on a named account (pass `accountId: null` and `unnamed` for counted ones). */
export function leg(id: string, accountId: string | null, patch: Partial<Leg> = {}): Leg {
  return { id, accountId, unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...patch }
}
