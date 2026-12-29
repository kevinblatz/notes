/**
 * Q stays on all day behind the window. Each minute it looks at the clock, and goes through his
 * trades again only when the clock changed what they say (`clockChanged`). These hold the two
 * halves of that together: as long as it says no, the trades read the same at any moment.
 */
import { describe, expect, it } from 'vitest'
import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { momentOf, tradingDayAt } from '@shared/trades/time'
import type { Entry, EntryData, JournalConfig } from '@shared/trades/types'
import { clockChanged, indexJournal, type Journal } from '../../src/renderer/src/q/insights/model'

const MINUTE = 60_000
/** Thursday Dec 10 2026, 9:30 AM in Chicago. */
const morning = Date.parse('2026-12-10T15:30Z')
const config = defaultJournalConfig(CT, morning)

/** A trade from a file: in and out at these minutes of the day, out null while it still shows open. */
function trade(id: string, day: string, inAt: number, outAt: number | null, patch: Partial<EntryData> = {}): Entry {
  const data: EntryData = {
    ...newEntryData(morning, config),
    draft: false,
    day,
    entryMin: inAt,
    exitMin: outAt,
    instrument: 'MES',
    direction: 'long',
    legs: [{ id: `leg-${id}`, accountId: 'Sample-1', unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: 12_500, netFrom: 'file', feesCents: 0 }],
    imported: { source: 'tradesyncer', at: morning, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn: momentOf(day, inAt, CT), tOut: outAt === null ? null : momentOf(day, outAt, CT) },
    ...patch
  }
  return { id, revision: 1, createdAt: morning, updatedAt: morning, deletedAt: null, data }
}

const read = (entries: Entry[], now: number, settings: JournalConfig = config): Journal => indexJournal(entries, settings, tradingDayAt(now, CT), now, CT)
const ids = (journal: Journal): string[] => journal.rows.map((row) => row.id).sort()

describe('a minute that passes', () => {
  const entries = [
    trade('yesterday', '2026-12-09', 570, 575),
    trade('early', '2026-12-10', 560, 566),
    trade('in now, out later', '2026-12-10', 569, 640),
    trade('later', '2026-12-10', 600, 620),
    trade('tomorrow', '2026-12-11', 570, 580)
  ]

  it('goes through nothing again while the day is the same and no trade is ahead of the clock', () => {
    const journal = read(entries.slice(0, 2), morning)
    expect(journal.ahead).toBe(Infinity)
    expect(clockChanged(journal, morning, morning + MINUTE)).toBe(false)
    expect(clockChanged(journal, morning, momentOf('2026-12-10', 16 * 60 + 59, CT))).toBe(false)
    // 5:00 PM in Chicago: the next trading day.
    expect(clockChanged(journal, morning, momentOf('2026-12-10', 17 * 60, CT))).toBe(true)
  })

  it('goes through them again when the first trade written ahead of its time has come, both in and out', () => {
    const journal = read(entries, morning)
    expect(ids(journal)).toEqual(['early', 'yesterday'])
    expect(journal.ahead).toBe(momentOf('2026-12-10', 620, CT))
    expect(clockChanged(journal, morning, journal.ahead - 1)).toBe(false)
    expect(clockChanged(journal, morning, journal.ahead)).toBe(true)
    expect(ids(read(entries, journal.ahead - 1))).toEqual(['early', 'yesterday'])
    expect(ids(read(entries, journal.ahead))).toEqual(['early', 'later', 'yesterday'])
  })

  it('goes through them again when the clock was put back', () => {
    const journal = read(entries, momentOf('2026-12-10', 700, CT))
    expect(ids(journal)).toEqual(['early', 'in now, out later', 'later', 'yesterday'])
    expect(clockChanged(journal, momentOf('2026-12-10', 700, CT), momentOf('2026-12-10', 600, CT))).toBe(true)
  })

  it('as long as nothing is asked for, the trades read the same at every minute of three days', () => {
    let at = morning
    let journal = read(entries, at)
    let again = 0
    for (let now = morning; now < morning + 3 * 1440 * MINUTE; now += 7 * MINUTE) {
      if (clockChanged(journal, at, now)) {
        journal = read(entries, now)
        at = now
        again++
      }
      const fresh = read(entries, now)
      expect({ rows: journal.rows, runs: journal.runs, today: journal.today }).toEqual({ rows: fresh.rows, runs: fresh.runs, today: fresh.today })
    }
    // Two trades and an evening that came, and three turns of the day: not the 617 minutes looked at.
    expect(again).toBeGreaterThan(3)
    expect(again).toBeLessThan(8)
  })
})

describe('what of the settings the trades are read with', () => {
  it('is his lists, his profile, the unit and the calendar showing: a view, a month or a filter in Trades is no reason to go through them again', () => {
    const asked = new Set<string>()
    const settings = new Proxy(config, {
      get(target, key, receiver) {
        asked.add(String(key))
        return Reflect.get(target, key, receiver) as unknown
      }
    })
    const askedOfUi = new Set<string>()
    const ui = new Proxy(config.ui, {
      get(target, key, receiver) {
        askedOfUi.add(String(key))
        return Reflect.get(target, key, receiver) as unknown
      }
    })
    const entries = [trade('a', '2026-12-09', 570, 575), trade('b', '2026-12-10', 560, 566, { setup: config.setups[0]?.id ?? null, stopPrice: 600_000, entryPrice: 601_000 })]
    indexJournal(entries, new Proxy(settings, { get: (target, key, receiver) => (key === 'ui' ? ui : (Reflect.get(target, key, receiver) as unknown)) }), '2026-12-10', morning, CT)
    // The dependencies of useJournal (q/insights/evidence.ts), and nothing more.
    expect([...asked].sort()).toEqual(['confluences', 'mistakes', 'profile', 'setups', 'states'])
    expect([...askedOfUi].sort()).toEqual(['book', 'lens'])
  })
})
