import { readFileSync } from 'node:fs'
import { buildDictionary, Speller } from '@shared/spelling'
import { defaultContext, readEntry, type ReaderContext, type Suggestion } from './tradeReader'

export const speller = new Speller(buildDictionary(readFileSync(new URL('../../src/shared/words/en-US.txt', import.meta.url), 'utf8')))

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
