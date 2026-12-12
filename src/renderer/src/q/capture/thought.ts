/** A Q journal thought uses the existing trade reader and remains eligible for Tradesyncer matching.
 * Only descriptive tags and an explicit date/time are recorded. The export supplies executions.
 */
import type { Speller } from '@shared/spelling'
import { applySuggestions, newEntryData, provenanceOf } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry, reconcile, type Field } from '@shared/trades/reader/read'
import { organizeWriteUp, voteFromFields } from '@shared/trades/reader/writeUp'
import { clockText } from '@shared/trades/time'
import { isLive } from '@shared/trades/query'
import { MAX_PARAGRAPH } from '@shared/trades/sanitize'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { zoneName, tradeName } from '../../trades/format'

const tags = new Set<Field>(['setup', 'bias', 'session', 'timeframe', 'confluence', 'mindset', 'mistake', 'rule', 'rulesAll'])
const identifying = new Set<Field>(['instrument', 'direction', 'date', 'entryTime'])

// The journal reader suppresses its "missed" suggestion when there's a side or entry time.
// Those details can describe a setup the trader explicitly says they didn't take.
function explicitlySkipped(text: string, suggested: boolean): boolean {
  const words = text.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ')
  // The reader also offers "missed" for a bare "missed my exit" or "did not take profit".
  const management = /\b(?:missed|take) (?:(?:the|my|a) )?(?:exit|stop|target|profits?|partials?|tp|sl)\b/.test(words)
  return (
    (suggested && !management && !words.includes('stayed out of trouble')) ||
    /\b(?:did not|didn'?t|never) (?:trade|enter|get in|take (?:it|(?:a|the|that|this) (?:trade|entry|setup|one)))\b/.test(
      words
    ) ||
    /(?:^|[.,!?] *|\bi )(?:missed|skipped|passed on) (?:it|(?:a|the|that|this) (?:trade|entry|setup))\b/.test(words) ||
    /\b(?:no trades?(?= today| taken|$|\s*[-–—.,!?;:])|hypothetical only|stayed out(?! of trouble)|sat (?:it |this one )?out)\b/.test(
      words
    )
  )
}

/** Read only the appended words. Re-reading the full paragraph could withdraw older values, or
 * turn a correction about a hypothetical exit into an execution. Keep highlight offsets valid.
 */
export function thought(text: string, now: number, config: JournalConfig, speller: Speller | null, prior?: EntryData): EntryData {
  const data = prior ?? newEntryData(now, config)
  const prefix = data.rawText && text ? data.rawText + '\n' : data.rawText
  const rawText = prefix + text
  if (rawText.length > MAX_PARAGRAPH) throw new Error('Too long for one journal entry')
  if (!text) return { ...data, draft: false }
  // Never carry over another trade's market, size or accounts.
  const context = readerContext(config, [], data.loggedAt, speller)
  const reading = readEntry(text, context)
  const { fill } = reconcile(reading, data.reader, provenanceOf(data))
  const picks = fill
    .filter(
      ({ field }) =>
        tags.has(field) ||
        (!prior && identifying.has(field)) ||
        (!data.imported &&
          ((field === 'instrument' && data.instrument === null) || (field === 'direction' && data.direction === null)))
    )
    .map((item) => ({
      ...item,
      spans: item.spans.map(({ from, to }) => ({ from: prefix.length + from, to: prefix.length + to }))
    }))
  const next = applySuggestions({ ...data, draft: false, rawText }, picks, config)
  // A correction can mark an unfilled thought as missed, but must never hide an execution.
  if (
    !data.imported &&
    !data.legs.length &&
    data.contracts === null &&
    data.entryPrice === null &&
    data.exitPrice === null &&
    data.resultPoints === null &&
    data.outcome === null &&
    data.r === null &&
    explicitlySkipped(text, !prior && reading.suggestions.some((s) => s.field === 'missed'))
  )
    next.missed = true
  if (prior) next.legs = prior.legs
  next.writeUp = speller?.ready
    ? organizeWriteUp(rawText, speller, (sentence) =>
        voteFromFields(readEntry(sentence, context).suggestions.map((s) => s.field))
      )
    : null
  return next
}

/** A second Enter, a repeated voice result, or the same words after import. */
export function alreadySaid(data: EntryData, text: string): boolean {
  const line = text.trim()
  return !!line && ('\n' + data.rawText.trim() + '\n').includes('\n' + line + '\n')
}

/** Attach to a trade already on file only with an unambiguous, exact identification. A time of
 * day typed in the note is stronger evidence than the time at which the note was submitted. */
export function matchingEntries(note: EntryData, entries: readonly Entry[]): Entry[] {
  const day = entries.filter(
    (e) => isLive(e) && e.data.kind === 'trade' && e.data.day === note.day && e.data.missed === note.missed
  )
  if (!note.rawText.trim() && note.shots.length) {
    return day.filter((e) => note.shots.every((shot) => e.data.shots.some((prior) => prior.id === shot.id)))
  }
  const matches = day.filter(({ data }) => {
    if (note.missed || !note.instrument || !note.direction) return false
    if (data.instrument !== note.instrument || data.direction !== note.direction) return false
    if (note.entryMin !== null) return data.entryMin === note.entryMin
    const mark = data.imported
    return !!mark && mark.tOut !== null && note.loggedAt >= mark.tIn && note.loggedAt <= mark.tOut
  })
  if (matches.length) return matches
  // Repeated dictation can be a retry, but the same words later can describe a new trade.
  return day.filter(({ data }) => {
    const elapsed = note.loggedAt - data.loggedAt
    return elapsed >= 0 && elapsed <= 10_000 && alreadySaid(data, note.rawText)
  })
}

export function missingDetail(data: EntryData): string {
  if (!data.instrument) return 'Which market was this?'
  if (!data.direction) return 'Were you long or short?'
  if (
    !data.stopPrice &&
    !data.stopDistance &&
    !/\b(stop|sl|invalidation|invalidat\w*|risk(?:ed)?|below|above)\b/i.test(data.rawText)
  ) {
    return 'Where was your planned stop, or what would have invalidated the trade?'
  }
  if (
    !data.setup &&
    !data.confluences.length &&
    !/\b(because|thesis|reason|setup|sweep|breakout|retest|entry trigger)\b/i.test(data.rawText)
  ) {
    return 'What made you take this trade?'
  }
  return ''
}

export function receipt(data: EntryData, config: JournalConfig, added: boolean): string {
  const setup = config.setups.find((item) => item.id === data.setup)?.name
  const tags = data.confluences.map((tag) => config.confluences.find((item) => item.id === tag.id)?.name)
  const summary = [
    tradeName(data),
    setup,
    ...tags.slice(0, 3),
    data.day,
    data.entryMin !== null ? clockText(data.entryMin) + ' ' + zoneName(config.profile.timeZone) : ''
  ]
    .filter(Boolean)
    .join(' · ')
  if (data.missed) return summary + '\nSaved as “Didn’t take it” in Trades. Excluded from results and import matching.'
  const status = added
    ? 'Added to the same trade. Execution details stayed unchanged.'
    : 'Saved in Trades. Import your Tradesyncer CSV to match fills.'
  return [summary, status, added ? '' : missingDetail(data)].filter(Boolean).join('\n')
}
