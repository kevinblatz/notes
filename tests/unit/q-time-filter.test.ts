import { describe, it, expect } from 'vitest'
import { CT } from '@shared/bias/clock'
import { defaultJournalConfig } from '@shared/trades/defaults'
import type { Entry, EntryData, Leg } from '@shared/trades/types'
import { newEntryData } from '@shared/trades/reader/apply'
import { journalClock, tradingDayAt } from '@shared/trades/time'
import { findMatches, indexJournal, reportEvidence } from '../../src/renderer/src/q/insights/model'

const now = Date.parse('2026-12-10T21:00Z')
const cfg = defaultJournalConfig('America/New_York', now)
const leg = (netCents: number, feesCents: number | null = 20, id = 'one'): Leg => ({
  id,
  accountId: 'private-' + id,
  unnamed: null,
  status: 'taken',
  contracts: 1,
  netCents,
  feesCents,
  instrument: null,
  netFrom: 'file'
})
function trade(id: string, stamp: string, pnl = 10000, fields: Partial<EntryData> = {}): Entry {
  const zone = cfg.profile.timeZone
  const tIn = Date.parse(stamp.includes('T') ? stamp : '2026-12-10T' + stamp + 'Z')
  const tOut = tIn + 12000
  const data: EntryData = {
    ...newEntryData(now, cfg),
    draft: false,
    direction: 'long',
    instrument: 'MNQ',
    day: tradingDayAt(tIn, zone),
    entryMin: journalClock(tIn, zone).minutes,
    exitMin: journalClock(tOut, zone).minutes,
    imported: { source: 'tradesyncer', at: now, contract: 'MNQZ6', trades: [{ account: 'private', key: id }], tIn, tOut },
    legs: [leg(pnl)],
    rawText: 'Private trade note. Liquidity sweep and FVG.',
    confluences: [{ id: 'sweep', tf: null }],
    ...fields
  }
  return { id, revision: 1, data, createdAt: now, updatedAt: now, deletedAt: null }
}
const journal = (entries: Entry[], zone?: string) => indexJournal(entries, cfg, '2026-12-10', now, zone ?? CT)
const ask = (entries: Entry[], question: string) => reportEvidence(journal(entries), question)
const short = { instrument: 'MES', direction: 'short' } as const
const morning = 'How did my MNQ longs after a sweep perform before 10 AM Chicago time?'
const range = 'What was my win rate for MES shorts between 8:30 AM and 10 AM CT?'

describe('time-of-day stats in Q', () => {
  it('applies the symbol, side, recorded sweep and strict Chicago cutoff together', () => {
    const entries = [
      trade('one', '15:59:59.999', 20000),
      trade('two', '14:00', -2500),
      trade('at', '16:00', 30000),
      trade('side', '15:00', 30000, { direction: 'short' }),
      trade('market', '15:05', 30000, { instrument: 'MES' }),
      trade('text-only', '15:07', 30000, { confluences: [] }),
      trade('default', '15:10', 30000, { confluences: [{ id: 'sweep', tf: null, origin: { from: 'default' } }] }),
      trade('untimed', '14:40', 30000, { imported: null, entryMin: null }),
      trade('passed', '13:10', 30000, { missed: true })
    ]
    const report = ask(entries, morning)
    expect(report.timedStats).toBe(true)
    expect(report.matches.map((m) => m.id)).toEqual(['one', 'two'])
    expect(report.context).toContain('before 10:00 CT')
    expect(report.context).toContain('Liquidity sweep')
    expect(report.context).toContain('+$175 net')
    expect(report.context).toContain('You won 1 of 2 trades with results')
    expect(report.context).toContain('Win rate: not enough yet: 2 of 30.')
    expect(report.context).not.toMatch(/\d%/)
    expect(report.summary).toBe(report.context)
    expect(JSON.stringify(report)).not.toMatch(/private|30000|\$300|text-only/i)
    expect(findMatches(journal(entries), journal(entries).rows, morning).items.map((t) => t.id)).toEqual(['one', 'two'])
  })
  it('includes the first minute, excludes the end and counts flats once', () => {
    const all = [
      trade('early', '14:29:59.999', 100, short),
      trade('start', '14:30', 0, short),
      trade('last', '15:59', 200, short),
      trade('end', '16:00', 300, short),
      trade('wrong', '15:00', 400)
    ]
    for (const query of [
      range,
      'MES shorts 08:30–10:00 CT',
      'My MES shorts from 8:30am to 10:00am',
      'Win rate MES shorts between 8:30 a.m. and 10 a.m. Chicago time'
    ]) {
      const stats = ask(all, query)
      expect(
        stats.matches.map((m) => m.id),
        query
      ).toEqual(['last', 'start'])
      expect(stats.context).toContain('You won 1 of 1 trades with results')
      expect(stats.context).toContain('not enough yet: 1 of 30')
      expect(stats.context).toContain('1 W 1 BE')
    }
  })
  it('resolves manual entries on their saved NY clock and imported DST dates from UTC', () => {
    // Typed by hand with no file behind it: said only, in no stat, its day held open on its saved NY clock.
    const manual = trade('manual', '14:30', 100, { imported: null })
    const entries = [
      manual,
      trade('winter', '14:30', 100),
      trade('summer', '2026-07-07T13:30:20Z'),
      trade('outside', '2026-07-07T14:30:00Z')
    ]
    const result = reportEvidence(journal(entries, 'America/New_York'), 'MNQ win rate at 8:30am CT')
    expect(result.matches.map((m) => m.id)).toEqual(['winter', 'summer'])
    expect(ask(entries, 'MNQ stats this week before 10 AM').matches.map((m) => m.id)).toEqual(['winter'])
    expect(journal([manual], 'America/New_York').runs).toEqual(new Set([manual.data.day]))
    expect(journal([manual], 'America/New_York').rows).toEqual([])
  })
  it('keeps imported seconds for strict after, handles noon and ranges crossing midnight', () => {
    const rows = [
      trade('at', '16:00'),
      trade('after', '16:00:00.001'),
      trade('midnight', '06:00'),
      trade('late', '2026-12-10T04:00Z')
    ]
    expect(ask(rows, 'My stats after 10 AM').matches.map((m) => m.id)).toEqual(['after', 'late'])
    expect(ask(rows, 'My results after noon').matches.map((m) => m.id)).toEqual(['late'])
    expect(ask(rows, 'My results between 9 PM and 1 AM').matches.map((m) => m.id)).toEqual(['midnight', 'late'])
  })
  it('checks all labels including the exact timeframe on each confluence', () => {
    const same = trade('good', '15:00', 100, {
      confluences: [
        { id: 'fvg', tf: '5m' },
        { id: 'sweep', tf: '1m' }
      ]
    })
    const wrong = trade('wrong', '15:01', 400, {
      confluences: [
        { id: 'sweep', tf: '5m' },
        { id: 'fvg', tf: '1m' }
      ]
    })
    const inverse = trade('inverse', '15:02', 500, {
      confluences: [
        { id: 'ifvg', tf: '5m' },
        { id: 'sweep', tf: '1m' }
      ]
    })
    expect(ask([same, wrong, inverse], 'My MNQ longs with 5m FVG and a 1m sweep before 10am').matches.map((m) => m.id)).toEqual([
      'good'
    ])
  })
  it('returns no wider history when nothing matched or a condition is unsupported', () => {
    for (const q of [
      range,
      'How did my AAPL longs perform before 10am?',
      'Net profit before 10am ET',
      'How did my MNQ longs without a sweep perform before 10 AM?',
      'My results between 10am and 10am',
      'My sim trades before 10 AM',
      'Win rate after 9 AM and before 10 AM',
      'Win rate before 25:00 CT'
    ]) {
      const result = ask([trade('wrong', '15:00', 550000)], q)
      expect(result.timedStats, q).toBe(true)
      expect(result.count, q).toBe(0)
      expect(result.matches).toEqual([])
      expect(JSON.stringify(result)).not.toMatch(/5,500|5500|100\.0%|wrong/)
    }
  })
  it('uses legNet for copied ideas and never treats combined net and gross copies as a dollar outcome', () => {
    const copies = trade('copies', '15:10', 0, { legs: [leg(1200), leg(900, 20, 'two')] })
    const gross = trade('gross', '15:20', 0, { legs: [leg(5000, null)] })
    const mixed = trade('mixed', '15:30', 0, { legs: [leg(10100, null), leg(1100, 20, 'two')], outcome: 'loss' })
    const none = trade('noOutcome', '15:40', 0, { legs: [leg(10100, null), leg(1100, 20, 'two')] })
    const typed = trade('typed', '15:45', 0, { legs: [{ ...leg(1000, null), netFrom: 'typed' }, leg(300, 20, 'two')] })
    const rows = [copies, gross, mixed, none, typed]
    const j = journal(rows)
    expect(j.rows.map((t) => t.id)).toEqual(['typed', 'noOutcome', 'mixed', 'gross', 'copies'])
    expect(j.rows.find((t) => t.id === 'noOutcome')).toMatchObject({ net: null, gross: null, outcome: null, mixedFees: true })
    expect(j.rows.find((t) => t.id === 'mixed')).toMatchObject({ net: null, gross: null, outcome: 'loss' })
    expect(ask(rows, morning).context).toContain('+$34 net on 2 of 5')
    expect(ask(rows, 'My gross profit before 10 AM').context).toContain('+$50 before fees on 1 of 5')
    expect(ask(rows, 'How much did I pay in fees before 10 AM?').context).toContain('−\u2060$0.40 in fees on 1 of 5')
    expect(ask(rows, 'My MNQ results before 10am').matches.find((m) => m.id === 'gross')?.result).not.toContain('$')
  })
  it('keeps dollar amounts out of a journal showing only R', () => {
    const j = journal([trade('risk', '14:30', 2222, { r: 145 })])
    j.unit = 'r'
    const stats = reportEvidence(j, morning)
    expect(stats.context).toContain('+1.5R')
    expect(JSON.stringify(stats)).not.toContain('$')
    expect(reportEvidence(j, 'My net profit before 10 am').count).toBe(0)
  })
  it.each([
    'What if I stopped after 2 losses before 10 AM?',
    'Review my MNQ long on 2026-12-10 at 09:00',
    'Teach me the 10 AM setup',
    'What was my best hour?',
    'How long do I hold a trade?',
    'How do I perform after 2 losses?',
    'My London session win rate'
  ])('leaves other routes alone for %s', (q) => {
    expect(ask([trade('one', '15:00')], q).timedStats).toBe(false)
  })
})
