/** A Q journal thought uses the existing trade reader and remains eligible for Tradesyncer matching.
 * Only descriptive tags and an explicit date/time are recorded. The export supplies executions.
 */
import { letGoAfter } from '@shared/reading/pass'
import { readUndone } from '@shared/reading/undone'
import type { Speller } from '@shared/spelling'
import { applySuggestions, newEntryData, provenanceOf } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import { readEntry, reconcile, type Field, type ReaderContext, type Reading } from '@shared/trades/reader/read'
import { organizeWriteUp, voteFromFields } from '@shared/trades/reader/writeUp'
import { clockText, parseClock, sameClock } from '@shared/trades/time'
import { isLive, realStartMin } from '@shared/trades/query'
import { blankQuotedNotes } from '@shared/trades/quotedNotes'
import { MAX_PARAGRAPH } from '@shared/trades/sanitize'
import { isSaidOnly } from '@shared/trades/math'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { clock, zoneName, tradeName } from '../../trades/format'
import type { OnFile } from '../../trades/said/model'

const tags = new Set<Field>(['setup', 'bias', 'session', 'timeframe', 'confluence', 'mindset', 'mistake', 'rule', 'rulesAll'])
const identifying = new Set<Field>(['instrument', 'direction', 'date', 'entryTime'])

/**
 * His words say he did not take the one trade they are about. The journal's own reading decides (the quick
 * box and the day box ask the same): a setup he passed on, or "no trade" said of the side he names. Added to
 * a trade he told before, they must be about that one: "Actually I did not take it", "never got filled".
 */
function notTaken(words: string, reading: Reading, context: ReaderContext, prior?: EntryData): boolean {
  if (!prior) return reading.letGo === true || reading.notTaken?.setup === true
  // "then i passed on a short at 7330", told of his long, or of another market, is another setup.
  const family = (market: string): string => market.replace(/^M(?=ES$|NQ$)/, '')
  const { sides, markets } = reading.named
  if (prior.direction && sides.length > 0 && !sides.includes(prior.direction)) return false
  if (prior.instrument && markets.length > 0 && !markets.some((market) => family(market) === family(prior.instrument!))) return false
  if (reading.letGo) return true
  // "That was sim", "order got rejected", "i froze and didnt click": the one he just told, taken back.
  const undone = readUndone(words, { speller: context.speller })
  if (undone.length > 0 && undone.every((one) => (one.side === null || prior.direction === null || one.side === prior.direction) && (one.minute === null || prior.entryMin === null || one.minute % 720 === prior.entryMin % 720))) return true
  // His notes quoted in the earlier words are blanked, as in the new ones.
  return letGoAfter(blankQuotedNotes(prior.rawText), words, { side: prior.direction, market: prior.instrument, minute: prior.entryMin }, { speller: context.speller, instrument: prior.instrument })
}

// Check the explicit identity before reconciliation. A filled field is protected by the reader,
// but quietly discarding a different market or side would still put the words on the wrong trade.
function conflict(prior: EntryData, reading: Reading): string | undefined {
  const certain = reading.suggestions.filter((s) => s.confidence === 'high' && !s.alternatives)
  const field = (name: Field) => certain.find((s) => s.field === name)?.value
  const instrument = field('instrument')
  const direction = field('direction')
  const time = field('entryTime')
  if (instrument && prior.instrument && instrument !== prior.instrument) return 'market'
  if (direction && prior.direction && direction !== prior.direction) return 'direction'
  if (typeof time === 'string' && prior.entryMin !== null && parseClock(time) !== prior.entryMin) return 'entry time'
  const date = field('date')
  if (date && (instrument || direction || time) && date !== prior.day) return 'date'
}

const clocks = [
  [/^(?:e[sd]?t|eastern|new york(?!\s+(?:session|open|close|high|low|lunch|killzone)\b))\b/i, 'America/New_York'],
  [/^(?:c[sd]?t|central|chicago)\b/i, 'America/Chicago'],
  [/^(?:m[sd]?t|mountain)\b/i, 'America/Denver'],
  [/^(?:p[sd]?t|pacific)\b/i, 'America/Los_Angeles'],
  [/^(?:utc|gmt)\b/i, 'UTC']
] as const

// A time with another clock attached must not be used as local time for a CSV match.
function unclearTime(text: string, reading: Reading, zone: string, now: number): boolean {
  const time = reading.suggestions.find((s) => s.field === 'entryTime' && s.confidence === 'high')
  if (!time) return false
  return time.spans.some((span) => {
    let suffix = text
      .slice(span.to)
      .trimStart()
      .replace(/^(?:in\s+)?\(?\s*/i, '')
    const clock = clocks.find(([pattern]) => pattern.test(suffix))
    if (clock) {
      if (!sameClock(zone, clock[1], now)) return true
      suffix = suffix.replace(clock[0], '').replace(/^(?:\s+time)?\)?\s*/i, '')
    }
    // A second possible time needs clarification. A result like "8:35 -2R" doesn't.
    return /^(?:or\s+[0-2]?\d[0-5]\d|(?:or\s+|[/-]\s*)(?:[0-2]?\d:[0-5]\d|[01]?\d\s*[ap]m))\b/i.test(suffix)
  })
}

/** Read only the appended words. Re-reading the full paragraph could withdraw older values, or
 * turn a correction about a hypothetical exit into an execution. Keep highlight offsets valid.
 *
 * His notes around a trade quoted in them ("Add context with Q" starts its draft with them:
 * shared/trades/quotedNotes.ts) go onto the trade with his words and are read as nothing: what he
 * wrote in his notes then is not what he says now about this trade, so a line of them never makes
 * the trade a missed setup, never stands against its time, market or side, and puts no tag on it.
 */
export function prepareThought(
  text: string,
  now: number,
  config: JournalConfig,
  speller: Speller | null,
  prior?: EntryData
): { data: EntryData; warning?: string } {
  const data = prior ?? newEntryData(now, config)
  const prefix = data.rawText && text ? data.rawText + '\n' : data.rawText
  const rawText = prefix + text
  if (rawText.length > MAX_PARAGRAPH) throw new Error('Too long for one journal entry')
  if (!text) return { data: { ...data, draft: false } }
  // His own words: a block of his notes quoted in them is blanked, every offset kept.
  const own = blankQuotedNotes(text)
  // Never carry over another trade's market, size or accounts.
  const context = readerContext(config, [], now, speller)
  // The reader recognizes "entry was 8:35" and "1:35pm". Preserve offsets and
  // highlights in the original note, including a space or periods in "1:35 p.m.".
  const ends = new Map<number, number>()
  const normalized = own
    .replace(/\b(entry\s+)time\b/gi, '$1    ')
    .replace(/\b((?:0?[1-9]|1[0-2]):[0-5]\d)[ \t]+([ap])\.?m\b\.?/gi, (word, clock, half, at) => {
      const joined = clock + half + 'm'
      ends.set(at + joined.length, at + word.length)
      return joined.padEnd(word.length)
    })
  const reading = readEntry(normalized, context)
  for (const item of reading.suggestions) for (const span of item.spans) span.to = ends.get(span.to) ?? span.to
  if (unclearTime(own, reading, config.profile.timeZone, now))
    return {
      data,
      warning: `Give one entry time in ${zoneName(config.profile.timeZone)} time so I can match the trade. Nothing saved.`
    }
  if (prior) {
    // A ticker by itself is an explicit answer to "Which market?" The same ticker in a
    // discussion of a correlated market is only a mention.
    const symbol = own.trim().replace(/[.!]$/, '').toUpperCase()
    for (const s of reading.suggestions)
      if (s.field === 'instrument' && s.value === symbol && !s.alternatives) s.confidence = 'high'
    const mismatch = conflict(prior, reading)
    if (mismatch)
      return {
        data: prior,
        warning: `That ${mismatch} differs from ${tradeName(prior)} on ${prior.day}. Nothing saved. Start a new trade with “Log trade” or edit the original in Trades.`
      }
  }
  const { fill } = reconcile(reading, data.reader, provenanceOf(data))
  const picks = fill
    .filter(
      ({ field }) =>
        tags.has(field) ||
        (!prior && identifying.has(field)) ||
        (!data.imported &&
          ((field === 'instrument' && data.instrument === null) ||
            (field === 'direction' && data.direction === null) ||
            (field === 'entryTime' && data.entryMin === null)))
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
    notTaken(own, reading, context, prior)
  )
    next.missed = true
  if (prior) next.legs = prior.legs
  next.writeUp = speller?.ready
    ? organizeWriteUp(rawText, speller, (sentence) =>
        voteFromFields(readEntry(sentence, context).suggestions.map((s) => s.field))
      )
    : null
  return { data: next }
}

export function thought(...args: Parameters<typeof prepareThought>): EntryData {
  return prepareThought(...args).data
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

/**
 * What Q still asks after "Log a trade": only the market and the side, the two things the import
 * needs to confirm the trade from his file; the answer goes on the same entry in Trades. His plan,
 * his stop and why he took it are his to write on the trade's page whenever he likes: Q does not
 * ask for them (the calendar is where they live).
 */
export function missingDetail(data: EntryData): string {
  if (!data.instrument) return 'Which market was this?'
  if (!data.direction) return 'Were you long or short?'
  return ''
}

function summaryOf(data: EntryData, config: JournalConfig): string {
  const setup = config.setups.find((item) => item.id === data.setup)?.name
  const tags = data.confluences.map((tag) => config.confluences.find((item) => item.id === tag.id)?.name)
  return [
    tradeName(data),
    setup,
    ...tags.slice(0, 3),
    data.day,
    data.entryMin !== null ? clockText(data.entryMin) + ' ' + zoneName(config.profile.timeZone) : ''
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "1 MES long", "2 MES longs", "2 trades": what his words name, counted. */
function trades(n: number, data: Pick<EntryData, 'instrument' | 'direction'>): string {
  const what = [data.instrument, data.direction ?? (data.instrument ? 'trade' : null)].filter(Boolean).join(' ') || 'trade'
  return `${n} ${what}${n === 1 ? '' : 's'}`
}

/**
 * Why a said-only trade waits, once that day's file is in (trades/said/model.ts `onFileFor`): the
 * file will not confirm it by itself, so he links it, or no trade of the file fits it at all.
 * Before that file is in, the import confirms it ("until your import confirms the fill").
 */
function waiting(data: EntryData, file: OnFile): string {
  return file.could.length === 0
    ? 'Your file for that day has no trade that fits it.'
    : `Your file already has ${trades(file.could.length, data)} that day: open this trade in Trades and choose Link.`
}

/**
 * Q's reply once his words are saved. `file`: what that day's file already holds for a said-only
 * trade (null or left out while no file of that day is in).
 */
export function receipt(data: EntryData, config: JournalConfig, added: boolean, file?: OnFile | null): string {
  const summary = summaryOf(data, config)
  if (data.missed) return summary + '\nSaved as “Didn’t take it” in Trades. Excluded from results and import matching.'
  const status = added
    ? data.imported
      ? 'Added to the same trade. Imported fills stayed unchanged.'
      : isSaidOnly(data)
        ? file
          ? `Added to the same trade in Trades. It stays said only. ${waiting(data, file)}`
          : 'Added to the same trade in Trades. It stays said only until your import confirms the fill.'
        : 'Added to the same trade in Trades.'
    : file
      ? `Saved in Trades as said only. It counts in no stat. ${waiting(data, file)}`
      : 'Saved in Trades as said only. It counts in no stat until your Tradesyncer import confirms the fill.'
  return [summary, status, added ? '' : missingDetail(data)].filter(Boolean).join('\n')
}

/** His words went onto a trade his file already brought: "Added to your 10:10 MES long from your file." */
export function onFileReceipt(data: EntryData, config: JournalConfig): string {
  const start = realStartMin(data)
  const what = [start === null ? null : clock(start), data.instrument, data.direction].filter(Boolean).join(' ') || 'trade'
  return `${summaryOf(data, config)}\nAdded to your ${what} from your file. Its numbers stayed the file’s.`
}

/** "Actually it was mnq": the trade as it is now. */
export const changedReceipt = (data: EntryData, config: JournalConfig): string =>
  `${summaryOf(data, config)}\nChanged. ${data.missed ? 'It stays a setup you didn’t take.' : 'It stays said only until your import confirms the fill.'}`

/** Several told in one go, each on its line, and where they went. */
export function severalReceipt(made: readonly Entry[], more: readonly Entry[], config: JournalConfig): string {
  const taken = made.filter(({ data }) => !data.missed).length
  const passed = made.length - taken
  const kept = [taken && `${taken} ${taken === 1 ? 'trade' : 'trades'} saved in Trades as said only`, passed && `${passed} ${passed === 1 ? 'setup' : 'setups'} as “Didn’t take it”`, more.length && `your words added to ${more.length} more`].filter(Boolean)
  const line = [kept.slice(0, -1).join(', '), kept.at(-1)].filter(Boolean).join(' and ') + '.'
  return [...[...made, ...more].map(({ data }) => summaryOf(data, config)), line[0]!.toUpperCase() + line.slice(1), taken > 0 ? 'They count in no stat until your Tradesyncer import confirms the fills.' : ''].filter(Boolean).join('\n')
}
