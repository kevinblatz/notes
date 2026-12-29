import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { addDays, momentOf } from '@shared/trades/time'
import type { Entry, EntryData } from '@shared/trades/types'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { advancedScenarioAnswer, initialStudy, isPriceScenario, readExperiment } from '../../src/renderer/src/q/scenarios/answer'
import { policyStudy, scope } from '../../src/renderer/src/q/scenarios/research'
import { HELD_OUT_SHARE, heldOutFrom } from '../../src/renderer/src/q/scenarios/holdout'
import { priceStudy, basePlan, type CandleSource, type Plan } from '../../src/renderer/src/q/scenarios/prices'
import { MIN_SAMPLE } from '../../src/renderer/src/q/sample'

const now = Date.UTC(2026, 4, 11, 15)
const config = defaultJournalConfig('America/New_York', now)
config.ui.lens.unit = 'r'
const early = '2026-05-04',
  late = '2026-05-05'
const nowDay = '2026-05-11'
const open = momentOf(early, 570, config.profile.timeZone)!
/**
 * A trade his copier's file brought (only an import makes a trade: math.ts `isSaidOnly`), at its own
 * minutes on the journal's clock, in the June contract of its day. A patch that names `imported`
 * is taken as it is.
 */
function trade(day = early, minute = 570, r = 50, changes: Partial<EntryData> = {}): Entry {
  const at = momentOf(day, minute, config.profile.timeZone)!
  const data: EntryData = {
    ...newEntryData(at, config),
    draft: false,
    entryMin: minute,
    exitMin: minute + 2,
    day,
    r,
    instrument: 'MES',
    direction: 'long',
    entryPrice: 10000,
    stopPrice: 9900,
    targetPrice: 10200,
    exitPrice: 10000 + r,
    legs: [],
    origins: {},
    ...changes
  }
  if (!('imported' in changes) && data.entryMin !== null) data.imported = fileAt(data, config.profile.timeZone, day + '-' + minute)
  return { id: day + '-' + minute, revision: 1, createdAt: at, updatedAt: at, data, deletedAt: null }
}
/** The file's mark at the trade's own minutes on the clock `zone`; no Out minute is a position the file still shows open. */
function fileAt(data: Pick<EntryData, 'day' | 'entryMin' | 'exitMin'>, zone: string, key: string): NonNullable<EntryData['imported']> {
  const tIn = momentOf(data.day, data.entryMin!, zone)
  return { source: 'tradesyncer', at: tIn, contract: 'MESM6', trades: [{ account: 'Sample-1', key }], tIn, tOut: data.exitMin === null ? null : momentOf(data.day, data.exitMin, zone) }
}
const journal = (rows: Entry[]) => indexJournal(rows, config, nowDay, now)

describe('daily simulations with later evaluation days', () => {
  it('splits on distinct whole journal days before exclusions, excluding the live day', () => {
    const days = [early, late, '2026-05-06', '2026-05-07', '2026-05-08', nowDay]
    const j = journal(days.flatMap((d) => [trade(d), trade(d, 600)]))
    j.runs.add(late)
    const result = policyStudy(j, [], {}, { stop: { kind: 'trades', amount: 1 } })
    expect(result.split).toBe('2026-05-07')
    expect(result.training).toMatchObject({ count: 4, skipped: 2, actual: 200, replay: 100 })
    expect(result.test).toMatchObject({ count: 4, skipped: 2, actual: 200, replay: 100 })
    expect(result.excluded).toEqual([{ day: late, reason: 'Grouped or incomplete trades' }])
    expect(scope(j, { from: late, to: early }).invalid).toBe(true)
    expect(scope(j, { from: early, testFrom: early }).invalid).toBe(true)
  })
  it('checks overlapping fills and unknown stops without treating them as zeros', () => {
    const rows = [
      trade(early),
      trade(early, 572),
      // Still open in the file: no exit yet, so its day is left out, never read as a zero.
      trade(late, 600, 100, { exitMin: null }),
      trade('2026-05-06', 620, -50, { origins: { stopPrice: { from: 'default' } }, r: null }),
      // A file's moments that cannot be (out before in).
      trade('2026-05-07', 630, 100, { imported: { ...fileAt({ day: '2026-05-07', entryMin: 630, exitMin: 632 }, config.profile.timeZone, 'bad'), tOut: momentOf('2026-05-07', 629, config.profile.timeZone) } })
    ]
    const result = policyStudy(journal(rows), rows, {}, {})
    expect(result.training).toBeNull()
    expect(result.test).toBeNull()
    expect(result.excluded.map((e) => e.reason)).toEqual(
      expect.arrayContaining(['Overlapping or tied trades', 'Grouped or incomplete trades', 'Missing or invalid times', 'Missing result in R'])
    )
  })
  it('streak, cooldown, and drawdown only see earlier kept results, including at a pause boundary', () => {
    const rows = [
      trade(early, 570, -200),
      trade(early, 580, -100),
      trade(early, 590, 150),
      trade(early, 597, 200),
      trade(early, 620, -50)
    ]
    const j = journal(rows)
    const study = (kind: 'losses' | 'cooldown' | 'drawdown', amount: number) =>
      policyStudy(j, rows, {}, { stop: { kind, amount }, window: { startMin: 520, endMin: 560 } }).training
    expect(study('losses', 1)).toMatchObject({ count: 5, actual: 0, replay: -100, avoided: 2, missed: 2, skipped: 4, changed: 4 })
    expect(study('cooldown', 15)).toMatchObject({ count: 5, actual: 0, replay: 100, avoided: 2, missed: 1, skipped: 3 })
    expect(study('drawdown', 100)).toMatchObject({ count: 5, actual: 0, replay: -100, avoided: 2, missed: 2, skipped: 4 })
  })
  it('supports midnight windows, one retained trade per day, and verified side/instrument filters', () => {
    const rows = [
      trade(early, 1320, 100),
      trade(early, 55, -200),
      trade(early, 105, 100),
      trade(early, 123, 200),
      trade(early, 585, 200)
    ]
    const result = policyStudy(
      journal(rows),
      rows,
      {},
      { window: { startMin: 1260, endMin: 63 }, side: 'long', symbol: 'MES', stop: { kind: 'trades', amount: 1 } }
    )
    expect(result.training).toMatchObject({ actual: 400, replay: 100, skipped: 4 })
    expect(result.training?.days[0]?.rows[0]?.time).toBe(rows[0]?.createdAt)
  })
  it('uses Chicago wall-clock entry windows on both sides of DST and honors the end boundary', () => {
    const winter = '2026-03-06'
    const summer = '2026-03-09'
    const rows = [winter, summer].flatMap((day) => [trade(day, 570, 100), trade(day, 585, -200)])
    const rules = { window: { startMin: 510, endMin: 525 } }
    const j = journal(rows)
    const study = policyStudy(j, rows, {}, rules)
    expect(study.training).toMatchObject({ actual: -100, replay: 100, skipped: 1 })
    expect(study.test).toMatchObject({ actual: -100, replay: 100, skipped: 1 })
    expect(study.training?.days[0]?.rows[0]?.time).toBe(Date.UTC(2026, 2, 6, 14, 30))
    expect(study.test?.days[0]?.rows[0]?.time).toBe(Date.UTC(2026, 2, 9, 13, 30))
    expect(advancedScenarioAnswer('What if I only traded between 8:30 and 8:45 Chicago time?', j, rows)).toContain(
      'America/Chicago'
    )
    expect(readExperiment('What if I only traded between 8:30 and 8:45 CT?')).toMatchObject({ rules })
    expect(readExperiment('What if I only traded between 8:30 and 8:45 ET?')).toEqual({ mode: 'custom' })
    const central = defaultJournalConfig('America/Chicago', now)
    // On a Chicago journal the file's moments are the same minutes on Chicago's clock.
    const onChicago = (day: string, minute: number, r: number) => trade(day, minute, r, { imported: fileAt({ day, entryMin: minute, exitMin: minute + 2 }, 'America/Chicago', day + '-' + minute) })
    const local = [winter, summer].flatMap((day) => [onChicago(day, 510, 100), onChicago(day, 525, -200)])
    const here = indexJournal(local, central, nowDay, now)
    expect(policyStudy(here, local, {}, rules).test).toMatchObject({ actual: -100, replay: 100, skipped: 1 })
  })
  it('matches CT evening starts to their following trading date through the fall clock change', () => {
    const days = ['2026-10-30', '2026-11-02']
    const rows = days.flatMap((day) => [trade(day, 1080, 100), trade(day, 1095, -200)])
    const study = policyStudy(
      indexJournal(rows, config, '2026-11-03', Date.UTC(2026, 10, 3)),
      rows,
      {},
      { window: { startMin: 1020, endMin: 1035 } }
    )
    expect(study.training).toMatchObject({ actual: -100, replay: 100, skipped: 1 })
    expect(study.test).toMatchObject({ actual: -100, replay: 100, skipped: 1 })
    expect(study.training?.days[0]?.rows[0]?.time).toBe(Date.UTC(2026, 9, 29, 22))
    expect(study.test?.days[0]?.rows[0]?.time).toBe(Date.UTC(2026, 10, 1, 23))
  })
  it('freezes primary setup rankings and selected units using earlier dates only', () => {
    const setup = config.setups[0]!.id,
      other = config.setups[1]!.id
    // A setup is called weakest only from the shared minimum of earlier examples (q/sample.ts).
    const weak = (n: number) => Array.from({ length: n }, (_, i) => trade(early, 300 + i * 3, -100, { setup }))
    const rest = [
      trade(early, 560, 100, { setup: other }),
      trade(early, 570, 50, { setup: other }),
      trade(late, 530, 500, { setup }),
      trade(late, 550, -900, { setup: other }),
      trade(late, 570, 50, { setup, origins: { setup: { from: 'default' } } })
    ]
    const study = (rows: Entry[]) => {
      const j = journal(rows)
      j.unit = 'money'
      for (const row of j.rows) if (row.day === late) row.net = 12345
      return policyStudy(j, rows, { testFrom: late }, { drop: { count: 2, minimum: MIN_SAMPLE } })
    }
    const r = study([...weak(30), ...rest])
    expect(r.basis).toBe('r')
    expect(r.dropped).toMatchObject([{ key: setup, count: 30, mean: -100 }])
    expect(r.training).toMatchObject({ actual: -2850, replay: 150, delta: 3000 })
    expect(r.test).toMatchObject({ actual: -350, replay: -850, delta: -500 })
    // 29 earlier examples: nothing is named weakest, nothing is skipped.
    const few = study([...weak(29), ...rest])
    expect(few.dropped).toEqual([])
    expect(few.test).toMatchObject({ actual: -350, replay: -350, delta: 0 })
    // A smaller minimum than the shared one is refused.
    const j = journal([...weak(30), ...rest])
    expect(policyStudy(j, [], { testFrom: late }, { drop: { count: 2, minimum: 2 } }).error).toMatch(/30/)
  })
  it('counts a copied idea once and excludes mixed before-fee and after-fee copies', () => {
    const leg = (id: string, netCents: number, feesCents: number | null): EntryData['legs'][number] => ({
      id,
      accountId: id,
      unnamed: null,
      contracts: 1,
      instrument: null,
      status: 'taken',
      netCents,
      feesCents,
      netFrom: 'file'
    })
    const rows = [
      trade(early, 570, 50, { legs: [leg('A', 500, null), leg('B', 300, null)] }),
      trade(late, 570, 50, { legs: [leg('A', 500, null), leg('B', 290, 10)] })
    ]
    const j = journal(rows)
    j.unit = 'money'
    const out = policyStudy(j, rows, {}, {})
    expect(out.basis).toBe('gross')
    expect(out.training).toMatchObject({ count: 1, actual: 800 })
    expect(out.test).toBeNull()
    expect(out.excluded).toEqual([{ day: late, reason: 'Mixed known and unknown fees' }])
  })
  it('rejects invalid limits and overflows, never showing invented partial totals', () => {
    const rows = [trade(early), trade(early, 600)]
    const j = journal(rows)
    expect(policyStudy(j, rows, {}, { window: { startMin: 7, endMin: 7 } }).error).toBeTruthy()
    expect(policyStudy(j, rows, {}, { stop: { kind: 'losses', amount: 0 } }).error).toBeTruthy()
    j.rows[0]!.r = Number.MAX_SAFE_INTEGER
    expect(policyStudy(j, rows, {}, {}).error).toBeTruthy()
  })
})

function history(): CandleSource {
  const bars = Array.from({ length: 60 }, (_, i) => ({
    time: open + i * 60_000,
    open: 100,
    high: 100.25,
    low: 99.75,
    close: 100
  }))
  return { bars, intervalMs: 60000, symbol: 'MES' }
}
function run(source: CandleSource, p: Partial<Plan> = {}, d: Partial<EntryData> = {}) {
  const rows = [trade(early, 570, 50, d)]
  return priceStudy(journal(rows), rows, {}, source, { ...basePlan, horizonMin: 10, ...p }, now)
}
function bars(change: Record<number, Partial<CandleSource['bars'][number]>>) {
  const source = history()
  return { ...source, bars: source.bars.map((b, i) => ({ ...b, ...change[i] })) }
}

describe('price paths on actual entries', () => {
  it('compares an unchanged stop with a stop armed after the prior bar and includes adverse gap risk', () => {
    const s = bars({ 1: { high: 101 }, 2: { open: 99.75 }, 5: { high: 102 } })
    expect(run(s).training).toMatchObject({ actual: 50, replay: 200 })
    expect(run(s).training?.days[0]?.rows[0]?.detail).toContain('Entry 100 at 08:30 CT')
    expect(run(s).training?.days[0]?.rows[0]?.detail).toContain('Target 102 · 08:35 CT')
    expect(run(s, { kind: 'breakeven' }).training).toMatchObject({ actual: 50, replay: -25 })
    expect(run(s, { kind: 'breakeven', friction: 1 }).training?.replay).toBe(-50)
    expect(run(bars({ 1: { high: 101 }, 2: { open: 100 } }), { kind: 'breakeven' }).training?.replay).toBe(0)
    expect(run(bars({ 1: { high: 101, low: 99 } }), { kind: 'breakeven' }).training?.replay).toBe(-100)
  })
  it('prices short trades and limits target credit on gap opens including a target override', () => {
    const d: Partial<EntryData> = { direction: 'short', stopPrice: 10100, targetPrice: 9800, exitPrice: 9950 }
    const s = bars({ 2: { open: 97, low: 96, high: 102 } })
    expect(run(s, {}, d).training).toMatchObject({ actual: 50, replay: 200 })
    expect(run(s, { targetR100: 112 }, { ...d, targetPrice: null }).training?.replay).toBe(125)
    expect(run(bars({ 4: { open: 102, high: 102, low: 98 } }), {}, d).training?.replay).toBe(-200)
  })
  it('uses the open after a full 5-minute boundary and skips if the plan ends while waiting', () => {
    const s = bars({ 4: { close: 100.25 }, 5: { open: 100.5, high: 101 }, 8: { high: 102 } })
    expect(run(s, { kind: 'delay' }).training?.replay).toBe(150)
    expect(run(bars({ 3: { low: 99 }, 8: { high: 102 } }), { kind: 'delay', friction: 2 }).training).toMatchObject({
      replay: 0,
      skipped: 1
    })
    const aligned = bars({ 2: { high: 102 } })
    expect(run(aligned, { kind: 'delay' }).training?.skipped).toBe(1)
  })
  it('permits exactly one re-entry following a later confirming close and applies two friction charges', () => {
    const s = bars({
      2: { low: 99, close: 100.25 },
      3: { open: 99.75, close: 100.25 },
      4: { open: 100.5, high: 101 },
      6: { high: 102 }
    })
    expect(run(s, { kind: 'retry' }).training?.replay).toBe(50)
    expect(run(s, { kind: 'retry', friction: 1 }).training?.replay).toBe(0)
    expect(run(bars({ 2: { low: 99 }, 4: { low: 99 }, 8: { high: 102 } }), { kind: 'retry' }).training?.replay).toBe(-200)
  })
  it('uses the horizon close, ignores later data, and rejects gaps even after an early target', () => {
    const s = bars({ 9: { close: 100.25 }, 10: { high: 102 } })
    expect(run(s).training?.replay).toBe(25)
    const broken = bars({ 1: { high: 102 } })
    broken.bars.splice(7, 1)
    expect(run(broken).excluded[0]?.reason).toContain('Missing bars')
    expect(run({ ...s, bars: [...s.bars].reverse() }).error).toContain('ordered')
    expect(run({ ...s, intervalMs: 120000 }).error).toBeTruthy()
  })
  it('keeps practice candles out, checks actual bar lengths and ignores inactive inputs', () => {
    const s = history()
    expect(run({ ...s, id: 'practice' }).error).toContain('Load completed candles')
    expect(run({ ...s, intervalMs: 150000 }).error).toContain('five-minute')
    expect(run(s, { kind: 'breakeven', triggerR100: NaN }).error).toBeTruthy()
    expect(run(s, { kind: 'hold', triggerR100: NaN }).error).toBeUndefined()
    const five = { ...s, intervalMs: 300000, bars: s.bars.filter((_, i) => i % 5 === 0) }
    expect(run(five, { kind: 'delay' }).training).toMatchObject({ actual: 50, replay: 0, skipped: 0 })
  })
  it('rejects ambiguous paths, default stops, wrong markets and invalid bar prices', () => {
    const s = history()
    expect(run(bars({ 2: { high: 102, low: 99 } })).excluded[0]?.reason).toContain('Both exits')
    expect(run(s, {}, { origins: { stopPrice: { from: 'default' } } }).excluded[0]?.reason).toContain('explicit')
    expect(run({ ...s, symbol: 'ES' }).excluded[0]?.reason).toContain('contract')
    expect(run(bars({ 2: { close: 103 } })).excluded[0]?.reason).toContain('Invalid')
    const imported = {
      source: 'tradesyncer',
      contract: 'MESM6',
      at: now,
      trades: [],
      tIn: open + 5_000,
      tOut: open + 100_000
    } as const
    const actual = { ...imported, trades: [] }
    expect(run(bars({ 0: { high: 102 } }), {}, { imported: actual }).excluded[0]?.reason).toContain('Entry candle')
    expect(run({ ...s, symbol: 'MESZ26' }, {}, { imported: actual }).excluded[0]?.reason).toContain('contract')
    expect(run({ ...s, symbol: 'MESM2026' }, {}, { imported: actual }).training?.count).toBe(1)
  })
})

describe('plain-language Q routes', () => {
  const rows = [trade(), trade(late)]
  const j = journal(rows)
  it('preserves chat dates and refuses silent drawdown conversions when changing units', () => {
    const seed = initialStudy('What if I stopped after a $200 drawdown last week?', nowDay)
    expect(seed.span).toEqual({ from: early, to: '2026-05-10' })
    expect(seed.rules.stop).toMatchObject({ kind: 'drawdown', amount: 20000, unit: 'money' })
    expect(policyStudy(j, rows, seed.span, seed.rules).error).toContain('different unit')
    const r = initialStudy('What if I stopped after a 2R drawdown?', nowDay)
    expect(r.basis).toBe('r')
    expect(policyStudy(j, rows, r.span, r.rules).error).toBeUndefined()
    expect(policyStudy({ ...j, unit: 'money' }, rows, r.span, r.rules, 'gross').error).toContain('different unit')
  })
  it('gives the early-check caution in chat below the shared minimum of days, as the What if screen does', () => {
    const studyNow = Date.UTC(2026, 11, 14, 22)
    const days = (n: number) => Array.from({ length: n }, (_, i) => addDays('2026-03-02', i))
    const ask = (n: number) => {
      const many = days(n).flatMap((d, i) => [trade(d, 570, i % 3 ? 50 : -100), trade(d, 600, -50)])
      return advancedScenarioAnswer('What if I only traded between 9:30 and 9:45?', indexJournal(many, config, '2026-12-14', studyNow), many)
    }
    // Each period's line carries the caution exactly when it covers fewer than the minimum of days.
    const periods = (answer: string) => {
      const lines = answer.split('\n').filter((l) => /^(?:Earlier days|Separate test from)/.test(l))
      expect(lines).toHaveLength(2)
      return lines.map((l) => {
        const n = Number(/ over (\d+) days?\./.exec(l)![1])
        expect(l.includes('Fewer than ' + MIN_SAMPLE + ' days. Treat this as an early check.'), l).toBe(n < MIN_SAMPLE)
        return n
      })
    }
    // About 50 trading days: 30 or more to learn from, fewer than 30 held out.
    const [learned, held] = periods(ask(70))
    expect(learned).toBeGreaterThanOrEqual(MIN_SAMPLE)
    expect(held).toBeLessThan(MIN_SAMPLE)
    expect(held).toBeGreaterThanOrEqual(10) // the old caution started under 10 and said nothing here
    // About 140 trading days: both periods past the minimum, so neither line is cautioned.
    expect(Math.min(...periods(ask(200)))).toBeGreaterThanOrEqual(MIN_SAMPLE)
  })
  it('maps entry windows and removes only losing setup labels', () => {
    expect(advancedScenarioAnswer('What if I only traded between 9:45 and 10:30?', j, rows)).toContain('09:45 to 10:30')
    expect(advancedScenarioAnswer('What if I eliminated my bottom three setups?', j, rows)).toContain(
      'No qualified losing setups'
    )
    expect(readExperiment('What if I traded from 9:30 AM to 1:30 PM?')).toMatchObject({
      mode: 'policy',
      rules: { window: { startMin: 570, endMin: 810 } }
    })
    expect(readExperiment('What if I traded from 25:30 to 9:30?')).toEqual({ mode: 'custom' })
    expect(readExperiment('What if I only traded between 9:45 and 10:30 on Mondays?')).toEqual({ mode: 'custom' })
    expect(advancedScenarioAnswer('What if I stopped after two losses?', j, rows)).toBe('')
    expect(advancedScenarioAnswer('How was my trading?', j, rows)).toBe('')
  })
  it.each([
    'I waited for a five-minute candle close',
    'I never moved my stop to breakeven',
    'I moved my stop to break even at 0.5R',
    'I re-entered after a stop'
  ])('routes price requests without guessing missing candles for %s', (q) => {
    const query = 'What if ' + q + '?'
    expect(isPriceScenario(query)).toBe(true)
    expect(advancedScenarioAnswer(query, j, rows)).toContain('Load completed candles')
    expect(advancedScenarioAnswer(query, j, rows, history(), now)).toContain('gross price R')
  })
})

describe('the held-out days', () => {
  const days = (n: number) => Array.from({ length: n }, (_, i) => addDays('2026-01-05', i))
  /** How many of n days are held out. */
  const held = (n: number) => {
    const all = days(n)
    const from = heldOutFrom(all)
    return from === null ? 0 : all.length - all.indexOf(from)
  }
  it('holds out the latest HELD_OUT_SHARE of the days, rounded up to whole days, and keeps one to learn from', () => {
    // 90 days hold out 27: a split worked out as 90 × 0.7 in floating point would hold out 28.
    expect([0, 1, 2, 3, 9, 10, 11, 20, 70, 90].map(held)).toEqual([0, 0, 1, 1, 3, 3, 4, 6, 21, 27])
    for (let n = 2; n <= 400; n++) {
      const share = n * HELD_OUT_SHARE
      expect(held(n), String(n)).toBeGreaterThanOrEqual(share - 1e-9)
      expect(held(n) - 1, String(n)).toBeLessThan(share - 1e-9)
      expect(held(n), String(n)).toBeLessThan(n)
    }
  })
})
