import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry, EntryData, Leg } from '@shared/trades/types'
import { analyze, cuesOf, findMatches, indexJournal, reportEvidence, type Journal } from '../../src/renderer/src/q/insights/model'

const now = Date.parse('2026-12-10T19:00Z')
const day = '2026-12-10'
const config = defaultJournalConfig('America/New_York', now)

function leg(cents: number | null, name = 'account-123', fees: number | null = 0): Leg {
  return {
    id: 'leg' + name,
    accountId: name,
    unnamed: null,
    contracts: 1,
    instrument: null,
    status: 'taken',
    netCents: cents,
    netFrom: 'file',
    feesCents: fees
  }
}

function trade(minute: number, cents: number | null, patch: Partial<EntryData> = {}): Entry {
  const data = {
    ...newEntryData(now, config),
    draft: false,
    entryMin: minute,
    exitMin: minute + 1,
    instrument: 'MES' as const,
    legs: [leg(cents)],
    direction: 'long' as const,
    ...patch
  }
  return { id: data.day + '-' + minute, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, data }
}
const entries = (rows: Entry[]): Journal => indexJournal(rows, config, day, now)
const bucket = (hour: number, n: number, cents: number) => Array.from({ length: n }, (_, i) => trade(hour * 60 + i * 3, cents))

describe('Q reads only scored trade ideas', () => {
  it('counts a copied idea once, ignores a missed copy and does not subtract fees twice', () => {
    const j = entries([
      trade(529, 0, { legs: [leg(407, 'a', 29), leg(-100, 'b', 88), { ...leg(111, 'c'), status: 'copier-missed' }] })
    ])
    expect(j.rows).toMatchObject([{ net: 307, accounts: 2 }])
    expect(analyze(j).figures).toMatchObject({ n: 1, total: 307, measured: 1 })
  })
  it('never fills missing net with gross, a partial amount, or zero', () => {
    const j = entries([
      trade(500, 123),
      trade(510, 0),
      trade(520, 0, { legs: [leg(234, 'a', null)] }),
      trade(530, 0, { legs: [leg(555, 'a'), leg(null, 'b')], outcome: 'win' })
    ])
    expect(analyze(j).figures).toMatchObject({ n: 4, measured: 2, total: 123 })
    expect(analyze(j, 'all', 'gross').figures).toMatchObject({ measured: 1, total: 234 })
    expect(analyze(j, 'all', 'r').figures.total).toBeNull()
  })
  it('excludes trash, placeholders, missed trades, grouped runs, draft, future and unscored ideas', () => {
    const j = entries([
      trade(501, 123, { draft: true }),
      trade(502, 123, { kind: 'day' }),
      { ...trade(503, 123), deletedAt: 1 },
      trade(504, 123, { missed: true }),
      trade(505, 123, { kind: 'run' }),
      trade(506, 123, { day: '2026-12-11' }),
      trade(507, null),
      trade(1000, 111),
      trade(520, 333)
    ])
    expect(j.rows.map((t) => t.net)).toEqual([333])
    expect(analyze(j).scenario?.days).toBe(0)
  })
  it('ignores default time and never reports default-stop R as recorded risk', () => {
    const j = entries([
      trade(600, 500, {
        entryPrice: 560000,
        exitPrice: 561000,
        stopDistance: 500,
        origins: { entryMin: { from: 'default' }, stopDistance: { from: 'default' } }
      })
    ])
    expect(analyze(j).hours).toEqual([])
    expect(j.rows[0]?.r).toBeNull()
  })
  it('uses measured results per clock hour and no reminder before the threshold', () => {
    const j = entries([...bucket(9, 10, 566), ...bucket(10, 10, 211), ...bucket(11, 9, 10000)])
    const e = reportEvidence(j, 'Which time is most profitable?')
    expect(e.bestHour).toBe('09:00')
    expect(e.answer).toContain('09:00')
    expect(e.answer).toContain('10:00')
    expect(e.answer).not.toContain('11:00')
    expect(reportEvidence(entries([...bucket(9, 10, 566), ...bucket(11, 9, 10000)]), '').bestHour).toBeNull()
    expect(reportEvidence(entries([...bucket(9, 10, 311), ...bucket(11, 10, 311)]), '').bestHour).toBeNull()
    expect(reportEvidence(entries([...bucket(9, 10, -500), ...bucket(11, 10, -300)]), '').bestHour).toBeNull()
  })
  it('shows only R when the journal hides dollar figures, omitting account ids and notes', () => {
    const cfg = structuredClone(config)
    cfg.ui.lens.unit = 'r'
    const j = indexJournal(
      [
        trade(530, 9331, {
          r: 135,
          rawText: 'bank password',
          review: { lesson: 'home address', takeAgain: 'yes', lookedAt: now, model: false }
        })
      ],
      cfg,
      day,
      now
    )
    const answer = reportEvidence(j, 'Review my MES long on 2026-12-10 at 08:50')
    expect(answer.context).toContain('1.35R')
    expect(JSON.stringify(answer)).not.toMatch(/bank password|home address|account-123|\$|9331/)
    expect(analyze(j, 'all', 'net').basis).toBe('r')
  })
  it('recognizes aliases but never counts FVG inside IFVG or assumes missing tags', () => {
    const j = entries([
      trade(500, 50, { confluences: [{ id: 'ifvg', tf: '1m' }] }),
      trade(504, -159, { confluences: [{ id: 'fvg', tf: null }] })
    ])
    const match = findMatches(j, j.rows, 'Have I taken a MES long on an inverse fair value gap?')
    expect(match.cues).toEqual(['MES', 'long', 'IFVG'])
    expect(match.items).toHaveLength(1)
    expect(match.figures.total).toBe(50)
    expect(cuesOf('No FVG', j.lists)).toEqual([])
    expect(findMatches(j, j.rows, 'like this?').items).toEqual([])
    expect(findMatches(j, j.rows, 'MES short IFVG').items).toEqual([])
  })
  it('allows daily, weekly and month to date summaries without recency guesses', () => {
    const j = entries([
      trade(600, 120),
      trade(600, 200, { day: '2026-12-08' }),
      trade(600, 300, { day: '2026-12-01' }),
      trade(600, 410, { day: '2026-11-26' })
    ])
    expect(analyze(j, 'today').figures.total).toBe(120)
    expect(analyze(j, 'week').figures.total).toBe(320)
    expect(analyze(j, 'month').figures.total).toBe(620)
    expect(analyze(j, 'last-month').figures.total).toBe(410)
  })
  it('reviews a trade against past tags only and asks for clarification on tied fills', () => {
    const items = [trade(490, 500), trade(510, -100, { mistakes: [{ id: 'chased' }] }), trade(550, 2000)].map((t) => ({
      ...t,
      data: { ...t.data, confluences: [{ id: 'ifvg', tf: null }] }
    }))
    const prompt = 'Review my MES long on 2026-12-10 at 08:30. What stands out?'
    const reply = reportEvidence(entries(items), prompt).answer
    expect(reply).toContain('Chased')
    expect(reply).toContain('+$5')
    expect(reply).not.toContain('+$20')
    expect(reportEvidence(entries([...items, { ...items[1]!, id: 'duplicate-minute' }]), prompt).answer).toContain(
      'Which setup did you mean?'
    )
  })
})

describe('Q two-loss sensitivity check', () => {
  it('retains both losing trades, skips later gains and losses, and resets by day', () => {
    const j = entries([
      trade(500, -100),
      trade(510, -200),
      trade(520, 420),
      trade(530, -100),
      trade(530, 100, { day: '2026-12-09' })
    ])
    expect(analyze(j).scenario).toMatchObject({
      days: 2,
      affected: 1,
      actual: 120,
      kept: -200,
      delta: -320,
      passedWins: 1,
      avoidedLosses: 1
    })
    expect(reportEvidence(j, '').lossStreak).toBe(1)
  })
  it('ignores incomplete and overlapping days and does not trigger on tied times', () => {
    const j = entries([
      trade(500, -100, { exitMin: 515 }),
      trade(510, -150, { exitMin: 515 }),
      trade(520, 320, { exitMin: null })
    ])
    expect(analyze(j).scenario).toMatchObject({ days: 0, excluded: 1 })
    expect(reportEvidence(j, '').lossStreak).toBe(0)
    expect(reportEvidence(entries([trade(510, -100), trade(520, -120)]), '').lossStreak).toBe(2)
  })
  it('treats a flat as a reset and excludes an entire day when fees are missing in net mode', () => {
    const base = [trade(500, -50), trade(510, 0), trade(520, -90), trade(530, 150)]
    expect(analyze(entries(base)).scenario?.skipped).toHaveLength(0)
    expect(analyze(entries([...base, trade(540, 0, { legs: [leg(300, 'x', null)] })])).scenario?.days).toBe(0)
  })
  it('a trade only said to Q keeps its day open: no loss streak or reminder over it, and it is in no figure', () => {
    // Two losses on file in the morning, then a later trade he told Q about, with no result on file yet.
    const losses = [trade(9 * 60 + 40, -5000), trade(10 * 60 + 5, -6000)]
    const told = trade(11 * 60 + 30, null, { exitMin: null, legs: [], rawText: 'Long MES after the sweep, entered at 11:30' })
    const said = { ...told, data: { ...told.data, said: { at: now - 3_600_000, via: 'voice' as const } } }
    const j = entries([...losses, said])
    expect(j.runs.has(day)).toBe(true)
    expect(j.rows.map((row) => row.id).sort()).toEqual(losses.map((row) => row.id).sort())
    const evidence = reportEvidence(j, 'how did I do today')
    expect(evidence.lossStreak).toBe(0)
    expect(evidence.reminder).toBeNull()
    // The same day stays out of the strict replay, as a day with a trade of no result did before.
    expect(analyze(j).scenario).toMatchObject({ days: 0, excluded: 1 })
    // Without it, the two losses are the day's last trades and the reminder stands.
    const without = reportEvidence(entries(losses), 'how did I do today')
    expect(without.lossStreak).toBe(2)
    expect(without.reminder).toContain('Your last 2 trades logged today were losses')
    // Confirmed by a file (no longer said only), it is a trade like any other: a win after the two losses.
    const tIn = Date.parse('2026-12-10T16:30Z')
    const imported = { source: 'tradesyncer' as const, at: now, contract: 'MESZ6', trades: [], tIn, tOut: tIn + 300_000 }
    const confirmed = { ...said, data: { ...said.data, exitMin: 11 * 60 + 35, legs: [leg(4000)], imported } }
    const filed = entries([...losses, confirmed])
    expect(filed.runs.has(day)).toBe(false)
    expect(filed.rows.map((row) => row.id)).toContain(said.id)
    expect(reportEvidence(filed, 'how did I do today')).toMatchObject({ lossStreak: 0, reminder: null })
    // Trashed, or a setup he did not take, it is nowhere.
    expect(entries([...losses, { ...said, deletedAt: now }]).runs.has(day)).toBe(false)
    const missed = { ...said, data: { ...said.data, missed: true } }
    expect(entries([...losses, missed]).runs.has(day)).toBe(false)
  })
})

describe('Q timeframes and journal outcomes', () => {
  it('distinguishes an explicit timeframe from holding duration', () => {
    const j = entries([
      trade(570, 50, { confluences: [{ id: 'ifvg', tf: '5m' }] }),
      trade(580, -10, { confluences: [{ id: 'ifvg', tf: '1m' }] })
    ])
    const m = findMatches(j, j.rows, 'MES long on a 5-minute IFVG held for 1 minute')
    expect(m.cues).toEqual(['MES', 'long', '5m', 'IFVG'])
    expect(m.figures.total).toEqual(50)
  })
  it('reports win rate over known outcomes including flat, with a small-sample warning', () => {
    const report = reportEvidence(entries([trade(580, 110), trade(600, 0), trade(615, -133)]), 'What is my win rate?')
    expect(report.answer).toContain('33.3%')
    expect(report.answer).toContain('Too early to call it a pattern.')
  })
})

describe('Comparisons stay independent', () => {
  it('does not attribute a timeframe belonging to a separate tag', () => {
    const j = entries([
      trade(500, 33, {
        confluences: [
          { id: 'ifvg', tf: '1m' },
          { id: 'smt', tf: '5m' }
        ]
      })
    ])
    expect(findMatches(j, j.rows, '5m IFVG').items).toHaveLength(0)
    expect(findMatches(j, j.rows, '1m IFVG').items).toHaveLength(1)
  })
  it('compares two markets without requiring an impossible match', () => {
    const j = entries([trade(560, 500), trade(575, -500, { instrument: 'MNQ' })])
    const text = reportEvidence(j, 'Compare MNQ vs MES longs').answer
    expect(text).toContain('MNQ · 1 trade')
    expect(text).toContain('MES · 1 trade')
  })
  it('compares equivalent week boundaries', () => {
    const j = entries([trade(560, 500), trade(575, -500, { day: '2026-12-04' })])
    const text = reportEvidence(j, 'Compare my results this week vs last week').answer
    expect(text).toContain('Last week · 1 trade')
    expect(text).toContain('This week · 1 trade')
  })
})
