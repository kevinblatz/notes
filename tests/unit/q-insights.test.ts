import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { momentOf } from '@shared/trades/time'
import type { Entry, EntryData, ImportMark, Leg } from '@shared/trades/types'
import {
  analyze,
  cuesOf,
  findMatches,
  heldOutHour,
  indexJournal,
  mostOften,
  reportEvidence,
  type Journal
} from '../../src/renderer/src/q/insights/model'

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

/**
 * The mark his copier's file leaves on a trade: only an import makes a trade (math.ts `isSaidOnly`),
 * so Q reads it. Its moments are the trade's own minutes on the journal's clock; no Out minute is a
 * position the file still shows open.
 */
function fileOf(data: EntryData, id: string): ImportMark {
  const zone = config.profile.timeZone
  const tIn = data.entryMin === null ? data.loggedAt : momentOf(data.day, data.entryMin, zone)
  return { source: 'tradesyncer', at: now, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: id }], tIn, tOut: data.exitMin === null ? null : momentOf(data.day, data.exitMin, zone) }
}

/** A trade his file brought, unless the patch says what `imported` is. */
function trade(minute: number, cents: number | null, patch: Partial<EntryData> = {}): Entry {
  const data: EntryData = {
    ...newEntryData(now, config),
    draft: false,
    entryMin: minute,
    exitMin: minute + 1,
    instrument: 'MES' as const,
    legs: [leg(cents)],
    direction: 'long' as const,
    ...patch
  }
  const id = data.day + '-' + minute
  if (!('imported' in patch)) data.imported = fileOf(data, id)
  return { id, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, data }
}
const entries = (rows: Entry[]): Journal => indexJournal(rows, config, day, now)
const bucket = (hour: number, n: number, cents: number) => Array.from({ length: n }, (_, i) => trade(hour * 60 + i * 2, cents))
/** One past day: per hour, `count` trades of `cents` each. */
const session = (date: string, plan: [hour: number, count: number, cents: number][]) =>
  plan.flatMap(([hour, count, cents]) => Array.from({ length: count }, (_, i) => trade(hour * 60 + i * 2, cents, { day: date })))
/** n past days from Oct 1, all before today. */
const pastDays = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10))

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
  it('compares clock hours only once each has the shared minimum of measured results', () => {
    const j = entries([...bucket(9, 30, 566), ...bucket(10, 30, 211), ...bucket(11, 29, 10000)])
    const e = reportEvidence(j, 'Which time is most profitable?')
    expect(e.answer).toContain('09:00')
    expect(e.answer).toContain('10:00')
    expect(e.answer).not.toContain('11:00')
    // One day of trades is never a reminder: nothing is held out to test it.
    expect(e.bestHour).toBeNull()
    const few = reportEvidence(entries([...bucket(9, 29, 566), ...bucket(10, 29, 211)]), 'Which time is most profitable?')
    expect(few.answer).toContain('I can compare two hours once each has 30 results.')
    expect(few.answer).not.toContain('Your best average')
    expect(reportEvidence(entries([...bucket(9, 30, 311), ...bucket(11, 30, 311)]), '').bestHour).toBeNull()
    expect(reportEvidence(entries([...bucket(9, 30, -500), ...bucket(11, 30, -300)]), '').bestHour).toBeNull()
  })
  it('reminds of a best hour only when it led on older days and held up on the latest 30% of days', () => {
    const days = pastDays(40)
    // 40 past days: the first 28 teach, the latest 12 test. Three trades an hour a day.
    const build = (test: { nine: number; other: number; count?: number }) =>
      entries(
        days.flatMap((date, i) =>
          i < 28
            ? session(date, [
                [9, 3, 5000],
                [10, 3, -1000],
                [11, 3, 500]
              ])
            : session(date, [
                [9, test.count ?? 3, test.nine],
                [10, 3, test.other],
                [11, 3, test.other]
              ])
        )
      )
    const held = build({ nine: 4000, other: 100 })
    const hour = heldOutHour(held)!
    expect(hour).toMatchObject({
      label: '09:00',
      split: days[28],
      learned: { mean: 5000, measured: 84 },
      held: { mean: 4000, measured: 36 },
      rest: { mean: 100, measured: 72 }
    })
    const e = reportEvidence(held, '')
    expect(e.bestHour).toBe('09:00')
    expect(e.bestHourNote).toContain('Before ' + days[28] + ' it had your best average, +$50 net across 84 trades.')
    expect(e.bestHourNote).toContain('held: +$40 net across 36, against +$1 net across 72 in your other hours. No forecast.')
    // Led on older days but not on the held-out ones: no reminder.
    expect(heldOutHour(build({ nine: -200, other: 100 }))).toBeNull()
    expect(heldOutHour(build({ nine: 50, other: 100 }))).toBeNull()
    expect(reportEvidence(build({ nine: -200, other: 100 }), '').bestHour).toBeNull()
    // Too few held-out trades in that hour: 24 of 30.
    expect(heldOutHour(build({ nine: 4000, other: 100, count: 2 }))).toBeNull()
    // Today's trades are in neither set.
    const today = entries(bucket(9, 40, -90000))
    expect(today.rows.every((r) => r.day === day)).toBe(true)
    expect(heldOutHour({ ...held, rows: [...held.rows, ...today.rows] })).toEqual(hour)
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
    // No file behind it: only his words, kept as said only.
    const told = trade(11 * 60 + 30, null, { exitMin: null, legs: [], rawText: 'Long MES after the sweep, entered at 11:30', imported: null })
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
  it('a trade he only typed in the journal is said only too: its day stays open and it is in no figure, until a file confirms it', () => {
    const losses = [trade(9 * 60 + 40, -5000), trade(10 * 60 + 5, -6000)]
    // "long MES 11:30, took 50 on it": typed in the quick box, no file, no mark of Q's.
    const typed = trade(11 * 60 + 30, 5000, { imported: null, rawText: 'long MES 11:30, took 50 on it' })
    const j = entries([...losses, typed])
    expect(j.runs.has(day)).toBe(true)
    expect(j.rows.map((row) => row.id).sort()).toEqual(losses.map((row) => row.id).sort())
    expect(analyze(j).figures).toMatchObject({ n: 2, total: -11000 })
    expect(reportEvidence(j, 'how did I do today')).toMatchObject({ lossStreak: 0, reminder: null })
    // His file brings it: the same entry, now with the file's mark, is a trade like any other.
    const filed = entries([...losses, trade(11 * 60 + 30, 5000, { rawText: 'long MES 11:30, took 50 on it' })])
    expect(filed.runs.has(day)).toBe(false)
    expect(filed.rows).toHaveLength(3)
    expect(analyze(filed).figures).toMatchObject({ n: 3, total: -6000 })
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
  it('reports wins over known outcomes including flat, and withholds the rate below the shared minimum', () => {
    const report = reportEvidence(entries([trade(580, 110), trade(600, 0), trade(615, -133)]), 'What is my win rate?')
    expect(report.answer).toContain('You won 1 of 3 trades with results. That includes flat trades.')
    expect(report.answer).toContain('Win rate: not enough yet: 3 of 30.')
    expect(report.answer).toContain('Too early to call it a pattern.')
    expect(report.answer).not.toMatch(/\d%/)
    // Thirty results: the rate shows, with its 95% range.
    const thirty = Array.from({ length: 30 }, (_, i) => trade(500 + i * 2, i < 12 ? 100 : -100))
    const rate = reportEvidence(entries(thirty), 'What is my win rate?').answer
    expect(rate).toContain('You won 12 of 30 trades with results.')
    expect(rate).toContain('Win rate: 40%, range 24–58%.')
    expect(rate).not.toContain('Too early')
  })
})

describe('Comparisons stay independent', () => {
  it('says "most often" only for a strict lead of two trades or more, never for a tie or one trade', () => {
    const tagged = (minute: number, ...ids: string[]) => trade(minute, -100, { day: '2026-12-08', mistakes: ids.map((id) => ({ id })) })
    const recap = (rows: Entry[]) => reportEvidence(entries(rows), 'give me a recap').answer
    // One chase and one revenge trade: a 1-1 tie is no ranking, and one trade ranks nothing.
    const tie = recap([tagged(570, 'chased'), tagged(580, 'revenge')])
    expect(tie).not.toContain('most often')
    expect(tie).toContain('Chased (1 trade')
    expect(tie).toContain('Revenge trade (1 trade')
    expect(tie).toContain('No single mistake leads.')
    const one = recap([tagged(570, 'chased')])
    expect(one).not.toContain('most often')
    expect(one).toContain('You flagged Chased (1 trade')
    expect(one).not.toContain('No single mistake leads.')
    // Two chases against one revenge trade: that is a lead, said with its counts.
    expect(recap([tagged(570, 'chased'), tagged(580, 'chased'), tagged(590, 'revenge')])).toContain('You flagged Chased (2 trades')
    expect(recap([tagged(570, 'chased'), tagged(580, 'chased'), tagged(590, 'revenge')])).toContain('most often')
    const rows = analyze(entries([tagged(570, 'chased'), tagged(580, 'chased'), tagged(590, 'revenge'), tagged(600, 'revenge')])).mistakes
    expect(mostOften(rows)).toBeUndefined()
  })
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
