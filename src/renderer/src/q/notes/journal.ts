/**
 * His journal beside his notes: how a trade is labelled and placed in time, and one trading day's
 * trades and what he told Q at the chart, counted. Only a platform's file makes a trade taken: a trade he only
 * said, or a setup he missed, is labelled so, never called a fill, and no rate is given.
 *
 *   tradeKind(data)                      'from your file', 'said only', 'missed' or 'journal note'
 *   tradeMoment(data, zone)              when it was, or null
 *   tally(entries, told)                 entries counted by label
 *   dayInJournal(day, entries, moments)  that trading day, counted by label
 *   journalWords(day)                    "2 trades (1 said only), 1 missed setup, 1 line to Q"
 */
import { tradeDay } from '@shared/bias/clock'
import { isSaidOnly } from '@shared/trades/math'
import { isLive } from '@shared/trades/query'
import { momentOf } from '@shared/trades/time'
import { joinTwins } from '@shared/trades/twins'
import type { Entry, EntryData } from '@shared/trades/types'
import type { Moment } from '../research/decisions'
import { toldApart } from './around'

/** "1 trade", "2 trades". */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** How a journal entry is labelled: only a platform's file makes a trade taken. */
export function tradeKind(data: EntryData): 'from your file' | 'said only' | 'missed' | 'journal note' {
  if (data.missed) return 'missed'
  if (data.imported) return 'from your file'
  return isSaidOnly(data) ? 'said only' : 'journal note'
}

/** When a trade was: its fill time from the file, else the entry time typed on the journal's clock; null when neither is known. */
export function tradeMoment(data: EntryData, zone: string): number | null {
  if (data.imported) return data.imported.tIn
  if (data.entryMin === null) return null
  const at = momentOf(data.day, data.entryMin, zone)
  return Number.isFinite(at) ? at : null
}

export interface JournalDay {
  fromFile: number
  said: number
  missed: number
  /** Journal entries of words with no trade in them. */
  wordsOnly: number
  /** Lines he told Q that no entry holds. */
  told: number
}

/** Journal entries counted by label, with a number of lines he told Q. */
export function tally(entries: readonly Entry[], told: number): JournalDay {
  const out: JournalDay = { fromFile: 0, said: 0, missed: 0, wordsOnly: 0, told }
  for (const entry of entries) {
    const kind = tradeKind(entry.data)
    if (kind === 'from your file') out.fromFile++
    else if (kind === 'said only') out.said++
    else if (kind === 'missed') out.missed++
    else out.wordsOnly++
  }
  return out
}

/** A trading day's journal: its entries by label (a trade his Eval and Funded calendars each hold is one), and what he told Q. */
export function dayInJournal(day: string, entries: readonly Entry[], moments: readonly Moment[]): JournalDay {
  return tally(
    joinTwins(entries.filter((entry) => isLive(entry) && entry.data.day === day), 'eval'),
    toldApart(moments.filter((moment) => tradeDay(moment.at) === day), (id) => entries.find((entry) => entry.id === id)?.data.rawText ?? '').length
  )
}

/** "2 trades (1 said only), 1 missed setup, 1 line to Q": every number with what it counts. */
export function journalWords(day: JournalDay): string[] {
  const trades = day.fromFile + day.said
  return [
    trades > 0 && `${count(trades, 'trade')}${day.said ? ` (${day.said} said only)` : ''}`,
    day.missed > 0 && count(day.missed, 'missed setup'),
    day.wordsOnly > 0 && count(day.wordsOnly, 'journal note'),
    day.told > 0 && count(day.told, 'line to Q', 'lines to Q')
  ].filter((part): part is string => typeof part === 'string')
}
