/**
 * The day reader's view of the journal (DAY.md 4.2): the day's entries as the trades it aligns a
 * write-up to, and the clocks and the market it reads the words with. Pure; the window only
 * supplies the computer's zone and the corrector.
 */
import type { Speller } from '../../spelling'
import { momentsOf } from '../import/entry'
import { isTradeLike, outcomeOf } from '../math'
import { lastInstrumentOf } from '../reader/context'
import { zoneOffsetMinutes } from '../time'
import type { DayKey, Entry, JournalConfig } from '../types'
import type { DayContext, DayTrade } from './types'

const live = (entry: Entry): boolean => entry.deletedAt === null && !entry.data.draft && isTradeLike(entry)

/** The live trades of one day, in the order the journal shows them (by their moment, then as logged). Ids are the entries' ids. */
export function dayTradesFor(entries: readonly Entry[], day: DayKey, config: JournalConfig): DayTrade[] {
  const zone = config.profile.timeZone
  const band = config.profile.breakevenBandR100
  return entries
    .filter((entry) => live(entry) && entry.data.day === day && entry.data.kind === 'trade')
    .map((entry) => ({ entry, moments: momentsOf(entry.data, zone) }))
    .sort((a, b) => (a.moments?.tIn ?? Number.POSITIVE_INFINITY) - (b.moments?.tIn ?? Number.POSITIVE_INFINITY) || a.entry.data.loggedAt - b.entry.data.loggedAt)
    .map(({ entry, moments }) => {
      const data = entry.data
      const outcome = data.missed ? null : outcomeOf(data, band)
      return {
        id: entry.id,
        tIn: moments?.tIn ?? null,
        tOut: moments?.tOut ?? null,
        direction: data.direction,
        contracts: data.contracts,
        entry: data.entryPrice,
        exit: data.exitPrice,
        outcome: outcome === 'win' || outcome === 'loss' || outcome === 'breakeven' ? outcome : null,
        hasWords: data.rawText.trim() !== ''
      }
    })
}

/**
 * The clocks he may be writing his times in, as minutes ahead of UTC on that day, most likely
 * first: the journal's, this computer's, the clocks his charts were read on, and UTC.
 */
export function dayOffsets(day: DayKey, config: JournalConfig, computerZone: string | null): number[] {
  // Noon UTC of the day: the offset the trading hours of that date have, clear of the clock change in the small hours.
  const at = Date.parse(`${day}T12:00:00Z`)
  const offsets = [zoneOffsetMinutes(at, config.profile.timeZone)]
  if (computerZone !== null) offsets.push(zoneOffsetMinutes(at, computerZone))
  offsets.push(...(config.importing?.chartOffsets ?? []), 0)
  return [...new Set(offsets.filter((offset) => Number.isFinite(offset)))]
}

/** Everything the day reader needs to read one day's write-up. */
export function dayContextFor(
  day: DayKey,
  entries: readonly Entry[],
  config: JournalConfig,
  options: { computerZone?: string | null; speller?: Speller | null } = {}
): DayContext {
  const ofDay = entries.filter((entry) => live(entry) && entry.data.day === day)
  // The day's own market first (its trades say what he traded), else what he traded last.
  const instrument = ofDay.find((entry) => entry.data.instrument !== null)?.data.instrument ?? instrumentKey(lastInstrumentOf(entries.filter(live)))
  return { day, zone: config.profile.timeZone, offsets: dayOffsets(day, config, options.computerZone ?? null), instrument, config, speller: options.speller ?? null }
}

const MARKETS = ['ES', 'MES', 'NQ', 'MNQ'] as const
function instrumentKey(value: string | null): DayContext['instrument'] {
  return (MARKETS as readonly string[]).includes(value ?? '') ? (value as DayContext['instrument']) : null
}
