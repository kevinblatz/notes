import { describe, expect, it, vi } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { addDays, momentOf } from '@shared/trades/time'
import type { Entry, JournalConfig } from '@shared/trades/types'
import { findingsOf } from '../../src/renderer/src/q/findings/level'
import { factsIn, tableOf } from '../../src/renderer/src/q/findings/table'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { describe as describeMatches, extraContext, limit, summary, type Match, type Setup } from '../../src/renderer/src/q/matches/model'
import type { History } from '../../src/renderer/src/q/matches/structure'
import { MIN_SAMPLE } from '../../src/renderer/src/q/sample'

// No decision log in this test: search() reads Q's Moments from IndexedDB, which node has not got.
vi.mock('../../src/renderer/src/q/research/moments', () => ({ loadMoments: async () => {}, readMoments: () => [] }))
type Found = { matches: Match[]; query: Setup; series?: History }
type Series = History & { id: string }
// Through vi.importActual so the node type check does not follow search.ts into the window's IndexedDB code.
const { search } = await vi.importActual<{
  search: (args: { text: string; mode?: 'tags' }, entries: readonly Entry[], config: JournalConfig, history: Series, now: number) => Promise<Found>
}>('../../src/renderer/src/q/matches/search')

const CT = 'America/Chicago'
const minute = 60_000
const first = '2026-09-01'
const now = momentOf('2026-12-14', 15 * 60, CT)
const config = defaultJournalConfig(CT, momentOf(first, 540, CT))

/**
 * One made-up MES long his copier's file brought (only an import makes a trade), its "FVG" written
 * five minutes before the entry, so the word is pre-entry evidence.
 */
function trade(id: string, day: string, minute0: number, r: number): Entry {
  const entered = momentOf(day, minute0, CT)
  const written = entered - 5 * minute
  return {
    id,
    revision: 1,
    createdAt: written,
    updatedAt: written,
    deletedAt: null,
    data: {
      ...newEntryData(written, config),
      draft: false,
      day,
      entryMin: minute0,
      exitMin: minute0 + 1,
      instrument: 'MES',
      direction: 'long',
      r,
      outcome: r > 0 ? 'win' : 'loss',
      rawText: 'FVG',
      legs: [{ id: 'leg-' + id, accountId: 'Sample-1', unnamed: null, contracts: 1, instrument: null, status: 'taken', netCents: r * 10, netFrom: 'file', feesCents: 0 }],
      imported: { source: 'tradesyncer', at: entered + minute, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn: entered, tOut: entered + minute }
    }
  }
}

/** 24 made-up one-minute bars closing at the entry: a steady climb, the last bar sweeping the low when asked. */
function bars(entered: number, sweep: boolean) {
  return Array.from({ length: 24 }, (_, i) => {
    const open = 100 + i
    const close = open + 0.5
    const swept = sweep && i === 23
    return { time: entered - (24 - i) * minute, open, high: close + 0.25, low: swept ? 114 : open - 0.25, close, volume: 10 }
  })
}

describe('Similar setups through search(), at more close matches than the list shows', () => {
  // Forty made-up days: a 9:00 CT long that swept a low and won +2R, and a 9:30 CT long that lost 1R.
  const days = Array.from({ length: 40 }, (_, i) => addDays(first, i))
  const entries = days.flatMap((day, i) => [trade('a' + i, day, 540, 200), trade('b' + i, day, 570, -100)])
  const series: Series = {
    id: 'made-up',
    symbol: 'MES',
    intervalMs: minute,
    bars: days
      .flatMap((day) => [...bars(momentOf(day, 540, CT), true), ...bars(momentOf(day, 570, CT), false)])
      .sort((a, b) => a.time - b.time)
  }

  /** Q's luck gate over the whole journal (q/findings), as the page has it. */
  const gate = (some: readonly Entry[]) => findingsOf(tableOf(indexJournal(some, config, '2026-12-14', now, CT), factsIn(some, config))).weigh

  it('counts every close match, so Worth checking can appear once each group has the minimum and it beat luck', async () => {
    const report = await search({ text: 'MES long FVG', mode: 'tags' }, entries, config, series, now)
    expect(report.matches.length).toBe(80)
    expect(report.matches.length).toBeGreaterThan(limit)
    expect(describeMatches(report.matches, report.series).r).toMatchObject({ known: 80, wins: 40, measured: 80 })
    expect(extraContext(report.matches, report.query, gate(entries))).toBe('Worth checking · Low swept works better. Average +2R with it (40), −1R without (40).')
    const said = summary(report.matches, report.series, report.query, gate(entries))
    expect(said).toContain('80 close prior trades · 40 W 40 L.')
    expect(said).toContain('Worth checking · Low swept')
    expect(said).toMatch(/Win rate: 50%, range \d+–\d+%\./)
    // The half hour that did best is picked and scored on the same trades: it always looks good, and is not told.
    expect(said).not.toMatch(/highest|09:00–09:30/i)
  })

  it('still names nothing while a group is under the minimum, however many matches there are', async () => {
    const few = entries.filter((e) => !(e.id.startsWith('b') && Number(e.id.slice(1)) >= MIN_SAMPLE - 1))
    const report = await search({ text: 'MES long FVG', mode: 'tags' }, few, config, series, now)
    expect(report.matches.length).toBe(40 + MIN_SAMPLE - 1)
    expect(extraContext(report.matches, report.query, gate(few))).toBeUndefined()
  })

  it('names nothing that luck could have done, however wide the gap: a few big days among wins and losses at random', async () => {
    // By turns a win and a loss at both times; six of the swept ones won ten times as much.
    const chance = days.flatMap((day, i) => [trade('a' + i, day, 540, i % 2 ? -100 : i < 12 ? 2000 : 200), trade('b' + i, day, 570, i % 3 ? -100 : 200)])
    const report = await search({ text: 'MES long FVG', mode: 'tags' }, chance, config, series, now)
    expect(report.matches.length).toBe(80)
    expect(extraContext(report.matches, report.query, gate(chance))).toBeUndefined()
  })
})
