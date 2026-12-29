/**
 * The day reader's view of the journal (DAY.md 4.2): the day's entries as the trades it aligns a
 * write-up to, and the clocks and the market it reads the words with. Pure; the window only
 * supplies the computer's zone and the corrector.
 */
import { readMarket } from '../../marketRead'
import type { InstrumentKey } from '../../risk'
import type { Speller } from '../../spelling'
import { momentsOf } from '../import/entry'
import { isTradeLike, outcomeOf } from '../math'
import { lastInstrumentOf } from '../reader/context'
import { zoneOffsetMinutes } from '../time'
import type { DayKey, Entry, JournalConfig } from '../types'
import { familyOfKey } from './market'
import type { DayContext, DayTrade } from './types'

const live = (entry: Entry): boolean => entry.deletedAt === null && !entry.data.draft && isTradeLike(entry)

/** The live trades of one day, in the order the journal shows them (by their moment, then as logged). Ids are the entries' ids. */
export function dayTradesFor(entries: readonly Entry[], day: DayKey, config: JournalConfig): DayTrade[] {
  const zone = config.profile.timeZone
  return entries
    .filter((entry) => live(entry) && entry.data.day === day && entry.data.kind === 'trade')
    .map((entry) => ({ entry, moments: momentsOf(entry.data, zone) }))
    .sort((a, b) => (a.moments?.tIn ?? Number.POSITIVE_INFINITY) - (b.moments?.tIn ?? Number.POSITIVE_INFINITY) || a.entry.data.loggedAt - b.entry.data.loggedAt)
    .map(({ entry, moments }) => {
      const data = entry.data
      const outcome = data.missed ? null : outcomeOf(data, { config })
      return {
        id: entry.id,
        tIn: moments?.tIn ?? null,
        tOut: moments?.tOut ?? null,
        direction: data.direction,
        contracts: data.contracts,
        entry: data.entryPrice,
        exit: data.exitPrice,
        outcome: outcome === 'win' || outcome === 'loss' || outcome === 'breakeven' ? outcome : null,
        hasWords: data.rawText.trim() !== '',
        stop: data.stopPrice,
        target: data.targetPrice,
        market: data.instrument,
        ...(data.imported ? {} : { said: data.rawText }),
        // A setup he let go is no trade to the reader: only the same setup told again goes to it.
        ...(data.missed ? { missed: true, keys: (readMarket(data.rawText)?.features ?? []).filter((feature) => !feature.key.startsWith('tf:')).map((feature) => feature.key) } : {})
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
  return { day, zone: config.profile.timeZone, offsets: dayOffsets(day, config, options.computerZone ?? null), instrument, usual: usualContracts(entries, day), config, speller: options.speller ?? null }
}

/**
 * The contract he usually trades of each family by that day: the day's own first, else the one most of his trades up to then
 * were in (of two as often, the later). Nothing after the day is counted: what he traded later never changes how it is read.
 */
function usualContracts(entries: readonly Entry[], day: DayKey): NonNullable<DayContext['usual']> {
  const usual: NonNullable<DayContext['usual']> = {}
  for (const family of ['ES', 'NQ'] as const) {
    const traded = entries.filter((entry) => live(entry) && !entry.data.missed && entry.data.day <= day && familyOfKey(entry.data.instrument) === family && entry.data.origins.instrument?.from !== 'default')
    const ofDay = traded.filter((entry) => entry.data.day === day)
    const counts = new Map<InstrumentKey, { count: number; at: string }>()
    for (const entry of ofDay.length > 0 ? ofDay : traded) {
      const key = entry.data.instrument as InstrumentKey
      const at = `${entry.data.day} ${String(entry.data.entryMin ?? 0).padStart(4, '0')}`
      const had = counts.get(key)
      counts.set(key, { count: (had?.count ?? 0) + 1, at: had && had.at > at ? had.at : at })
    }
    const best = [...counts].sort((a, b) => b[1].count - a[1].count || (b[1].at > a[1].at ? 1 : -1))[0]
    if (best) usual[family] = best[0]
  }
  return usual
}

const MARKETS = ['ES', 'MES', 'NQ', 'MNQ'] as const
function instrumentKey(value: string | null): DayContext['instrument'] {
  return (MARKETS as readonly string[]).includes(value ?? '') ? (value as DayContext['instrument']) : null
}
