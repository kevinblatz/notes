import { describe, expect, it } from 'vitest'
import { queryContext } from '@shared/trades/query'
import {
  LUCK_LINE,
  accountCards,
  breakdown,
  computeOverview,
  dailySeries,
  equitySeries,
  leftOutText,
  meanInterval,
  processMatrix,
  rDistribution,
  ruleTable,
  tValue95,
  tellTable,
  tierOf,
  wentWith,
  wilson,
  type Figure
} from '@shared/trades/stats'
import type { Entry } from '@shared/trades/types'
import { leg } from './harness'
import { TODAY, contextFor, entry, filed, generated, journal, money, rules, trade, trades } from './fixtures'
import { within } from '../pace'

const config = journal()
const overview = (list: Entry[]): ReturnType<typeof computeOverview> => computeOverview(list, contextFor(list, config))
const shape = (figure: Figure): Array<number | string | null> => [figure.value, figure.n, figure.tier]

describe('tiers', () => {
  it('turns at 10 and at 30', () => {
    expect([0, 1, 9, 10, 29, 30, 500].map(tierOf)).toEqual(['few', 'few', 'few', 'early', 'early', 'ok', 'ok'])
  })

  it('holds for every tiered figure at 9, 10, 29 and 30 trades; a rate has no early tier', () => {
    for (const [count, tier, rate] of [[9, 'few', 'few'], [10, 'early', 'few'], [29, 'early', 'few'], [30, 'ok', 'ok']] as const) {
      const list = trades('t', count, 100, 5000, { rules: rules('followed') })
      const result = overview(list)
      // A rate (the win rate, the plan followed) shows only from the app's one minimum, as q's does.
      expect([result.winRate.n, result.winRate.tier], `win rate at ${count}`).toEqual([count, rate])
      expect([result.averageR.n, result.averageR.tier], `average R at ${count}`).toEqual([count, tier])
      expect([result.averageWin.n, result.averageWin.tier], `average win at ${count}`).toEqual([count, tier])
      expect([result.profitFactor.n, result.profitFactor.tier], `profit factor at ${count}`).toEqual([count, tier])
      expect([result.plan.n, result.plan.tier], `plan at ${count}`).toEqual([count, rate])
      // A total is a fact whatever the count.
      expect([result.net.value, result.net.fact, result.winRate.fact]).toEqual([count * 5000, true, false])
    }
  })

  it('counts the tier on what the figure used, not on the entries', () => {
    // 30 entries, 9 of them with an R: the win rate has enough, the average R does not.
    const list = [...trades('with', 9, 100), ...trades('without', 21, null, null, { outcome: 'win' })]
    const result = overview(list)
    expect(shape(result.winRate)).toEqual([1, 30, 'ok'])
    expect(shape(result.averageR)).toEqual([100, 9, 'few'])
    expect(result.averageR.leftOut).toEqual([{ reason: 'no-r', count: 21 }])
  })
})

describe('ranges', () => {
  it('gives the Wilson range of a rate', () => {
    const half = wilson(5, 10)!
    expect(half.low).toBeCloseTo(0.2366, 4)
    expect(half.high).toBeCloseTo(0.7634, 4)
    const all = wilson(10, 10)!
    expect(all.low).toBeCloseTo(0.7225, 4)
    expect(all.high).toBe(1)
    const none = wilson(0, 10)!
    expect(none.low).toBe(0)
    expect(none.high).toBeCloseTo(0.2775, 4)
    expect(wilson(0, 0)).toBeNull()
    // More trades, a narrower range around the same rate.
    expect(wilson(50, 100)!.low).toBeGreaterThan(half.low)
  })

  it('knows the two-sided 95 % t values', () => {
    expect([1, 2, 5, 9, 10, 20, 29, 30].map(tValue95)).toEqual([12.706, 4.303, 2.571, 2.262, 2.228, 2.086, 2.045, 2.042])
    expect([40, 60, 120].map((df) => Number(tValue95(df).toFixed(3)))).toEqual([2.021, 2.0, 1.98])
    expect(tValue95(Infinity)).toBeCloseTo(1.96, 6)
    // Between the rows it follows 1/df: 50 lies 0.6 of the way from 40 to 60 (true value 2.009).
    expect(tValue95(50)).toBeCloseTo(2.0084, 4)
    expect(tValue95(1000)).toBeCloseTo(1.9624, 4)
    // It only ever falls as the sample grows.
    for (let df = 2; df <= 200; df++) expect(tValue95(df)).toBeLessThanOrEqual(tValue95(df - 1))
    expect(tValue95(0)).toBeNaN()
  })

  it('gives a mean with mean ± t × s ÷ √n', () => {
    const interval = meanInterval([100, 200, 300])!
    // s = 100, t(2) = 4.303, half = 4.303 × 100 ÷ √3 = 248.43.
    expect(interval.mean).toBe(200)
    expect(interval.low).toBeCloseTo(-48.43, 2)
    expect(interval.high).toBeCloseTo(448.43, 2)
    expect(meanInterval([150])).toEqual({ mean: 150, low: null, high: null, n: 1 })
    expect(meanInterval([70, 70, 70])).toEqual({ mean: 70, low: 70, high: 70, n: 3 })
    expect(meanInterval([])).toBeNull()
  })
})

describe('the overview', () => {
  const list = [
    trade('w1', 200, 30000),
    trade('w2', 100, 10000),
    trade('l1', -100, -12000),
    trade('be', 0, 0),
    trade('nostop', null, 5000, { outcome: 'win' }),
    filed(entry('run', { kind: 'run', winners: 2, losers: 1, r: 300, legs: [money(20000)] })),
    filed(entry('runbare', { kind: 'run', legs: [money(-3000)] })),
    trade('nothing', null),
    trade('missed', 500, 99999, { missed: true }),
    trade('draft', 500, 99999, { draft: true }),
    filed(entry('trashed', { r: 500, legs: [money(99999)] }, { deletedAt: 4 }))
  ]
  const result = overview(list)

  it('counts what he took, and says what he did not', () => {
    expect([result.entries, result.missed, result.accountResults]).toEqual([8, 1, 7])
    expect([result.wins, result.losses, result.breakevens]).toEqual([5, 2, 1])
  })

  it('adds the net over the entries with money', () => {
    expect(result.net).toEqual({ value: 50000, n: 7, tier: 'few', low: null, high: null, leftOut: [{ reason: 'no-money', count: 1 }], fact: true })
  })

  it('works the win rate over wins and losses, a run adding the ones he stated', () => {
    expect(result.winRate.value).toBeCloseTo(5 / 7, 10)
    expect(result.winRate.n).toBe(7)
    expect(result.winRate.low).toBeCloseTo(wilson(5, 7)!.low, 10)
    expect(result.winRate.high).toBeCloseTo(wilson(5, 7)!.high, 10)
    expect(result.winRate.leftOut).toEqual([{ reason: 'run-without-counts', count: 1 }, { reason: 'no-outcome', count: 1 }])
  })

  it('averages R over single trades with a stop, runs left out even with a typed R', () => {
    // 200, 100, −100, 0: mean 50, s = 129.10, t(3) = 3.182, half = 205.40.
    expect(result.averageR).toEqual({ value: 50, n: 4, tier: 'few', low: -155, high: 255, leftOut: [{ reason: 'no-r', count: 2 }, { reason: 'run', count: 2 }], fact: false })
  })

  it('divides gross winning money by gross losing money, by entry', () => {
    // 65,000 ÷ 15,000 = 4.33.
    expect(shape(result.profitFactor)).toEqual([433, 7, 'few'])
    // The single trades the counts call won and lost: several logged as one are not one win.
    expect(shape(result.averageWin)).toEqual([15000, 3, 'few'])
    expect(shape(result.averageLoss)).toEqual([-12000, 1, 'few'])
  })

  it('says when nothing was answered; a fall inside one day is a fall', () => {
    expect(result.plan).toMatchObject({ value: null, n: 0, followed: 0, leftOut: [{ reason: 'unanswered', count: 8 }] })
    expect(result.drawdown).toMatchObject({ value: -12000, n: 7, leftOut: [], fact: true })
    expect(result.drawdown.from).toBe(result.drawdown.to)
  })

  it('works the plan over the entries with an answered rule', () => {
    const answered = [
      filed(entry('a', { rules: rules('followed', 'followed', 'na') })),
      filed(entry('b', { rules: rules('followed', 'broken') })),
      filed(entry('c', { rules: rules('followed', null) })),
      filed(entry('d', { rules: rules(null, 'na') })),
      filed(entry('e', { missed: true, rules: rules('broken') }))
    ]
    const plan = overview(answered).plan
    expect(plan.value).toBeCloseTo(2 / 3, 10)
    expect([plan.n, plan.followed]).toEqual([3, 2])
    expect(plan.leftOut).toEqual([{ reason: 'unanswered', count: 1 }])
    expect(plan.high).toBeCloseTo(wilson(2, 3)!.high, 10)
  })

  it('adds money over the lens’s accounts only', () => {
    const both = filed(entry('both', { r: 100, legs: [money(10000, 'acct-eval-1'), money(-4000, 'acct-pa-1')] }))
    const funded = computeOverview([both], contextFor([both], config, { type: 'kind', kind: 'funded' }))
    expect([funded.net.value, funded.accountResults, funded.averageLoss.value]).toEqual([-4000, 1, -4000])
    expect(overview([both]).net.value).toBe(6000)
  })

  it('says when money is partly unknown or before fees', () => {
    const priced = filed(entry('priced', { instrument: 'MES', direction: 'long', entryPrice: 610000, exitPrice: 611000, contracts: 1, legs: [leg('l1', 'acct-eval-1'), leg('l2', 'acct-eval-2', { contracts: null })] }))
    expect(overview([priced])).toMatchObject({ beforeFees: true, partial: false })
    const half = filed(entry('half', { kind: 'run', legs: [money(100, 'acct-eval-1'), leg('l2', 'acct-eval-2')] }))
    expect(overview([half])).toMatchObject({ beforeFees: false, partial: true })
  })
})

describe('the edges of the overview', () => {
  it('has nothing to say about no entries', () => {
    const result = overview([])
    expect([result.entries, result.missed, result.accountResults]).toEqual([0, 0, 0])
    for (const figure of [result.net, result.winRate, result.averageR, result.profitFactor, result.averageWin, result.averageLoss, result.plan]) {
      expect(figure).toMatchObject({ value: null, n: 0, tier: 'few', low: null, high: null, leftOut: [] })
    }
    expect(result.drawdown).toMatchObject({ value: null, n: 0 })
    expect(equitySeries([], contextFor([], config)).points).toEqual([])
    expect(dailySeries([], contextFor([], config))).toEqual([])
    expect(rDistribution([], contextFor([], config)).dots).toEqual([])
    expect(processMatrix([], contextFor([], config)).boxes.map((box) => box.count)).toEqual([0, 0, 0, 0])
  })

  it('gives one entry its value and no range', () => {
    const result = overview([trade('only', 150, 7500)])
    expect(result.averageR).toEqual({ value: 150, n: 1, tier: 'few', low: null, high: null, leftOut: [], fact: false })
    expect(result.winRate).toMatchObject({ value: 1, n: 1, tier: 'few', high: 1 })
    expect(result.winRate.low).toBeCloseTo(0.2065, 4)
    expect(result.net.value).toBe(7500)
    expect(result.averageWin).toMatchObject({ value: 7500, n: 1, low: null })
  })

  it('never divides by zero losses', () => {
    const result = overview(trades('w', 12, 150, 6000))
    expect(result.profitFactor).toMatchObject({ value: null, n: 12, tier: 'early', leftOut: [{ reason: 'no-losing-entries', count: 0 }] })
    expect(leftOutText(result.profitFactor.leftOut[0]!)).toBe('no losing entries yet')
    expect(result.averageLoss).toMatchObject({ value: null, n: 0, tier: 'few' })
    expect(result.winRate).toMatchObject({ value: 1, n: 12, high: 1 })
    // Every R the same: the range closes on the mean.
    expect(result.averageR).toMatchObject({ value: 150, low: 150, high: 150 })
    expect(result.drawdown).toMatchObject({ value: 0, from: null, to: null })
  })

  it('has no win rate when every trade was a breakeven', () => {
    const result = overview(trades('be', 11, 0, 0))
    expect([result.wins, result.losses, result.breakevens]).toEqual([0, 0, 11])
    expect(result.winRate).toMatchObject({ value: null, n: 0, tier: 'few', low: null, high: null, leftOut: [] })
    expect(result.averageR).toMatchObject({ value: 0, n: 11, tier: 'early', low: 0, high: 0 })
    expect(result.net).toMatchObject({ value: 0, n: 11 })
    expect(result.profitFactor).toMatchObject({ value: null, leftOut: [{ reason: 'no-losing-entries', count: 0 }] })
    expect(Object.is(result.averageR.value, 0)).toBe(true)
  })

  it('leaves out everything he did not take, however it would have gone', () => {
    const result = overview([trade('m1', 500, 90000, { missed: true, outcome: 'win', rules: rules('broken') }), filed(entry('m2', { missed: true, kind: 'run', winners: 4 }))])
    expect([result.entries, result.missed, result.wins, result.net.value, result.averageR.n, result.plan.n]).toEqual([0, 2, 0, null, 0, 0])
  })
})

describe('the largest drawdown', () => {
  const days = (...nets: number[]): Entry[] => nets.map((cents, index) => trade(`d${index + 1}`, null, cents, { day: `2026-11-${String(index + 2).padStart(2, '0')}` }))

  it('is the deepest fall from the highest point so far, with its dates', () => {
    // Running: 100, −200, −150, −250, 250, 230. The fall from 100 to −250 is the deepest.
    expect(overview(days(10000, -30000, 5000, -10000, 50000, -2000)).drawdown).toEqual({ value: -35000, n: 6, tier: 'few', low: null, high: null, leftOut: [], fact: true, from: '2026-11-02', to: '2026-11-05' })
  })

  it('counts a losing start as a fall from zero', () => {
    expect(overview(days(-10000, 5000)).drawdown).toMatchObject({ value: -10000, n: 2, from: '2026-11-02', to: '2026-11-02' })
    // From the start, over several days.
    expect(overview(days(-10000, -5000)).drawdown).toMatchObject({ value: -15000, n: 2, from: null, to: '2026-11-03' })
  })

  it('is zero when the net never fell', () => {
    expect(overview(days(10000, 10000, 0)).drawdown).toMatchObject({ value: 0, from: null, to: null, leftOut: [] })
  })

  it('is the deepest point of the strip under the line, which goes trade by trade as well (one deepest figure on the page)', () => {
    // A day that dips to −$300 and ends at zero: the line he sees fell $400 there, more than the two losing days after it.
    const list = [
      trade('a', null, 10000, { day: '2026-11-02', entryMin: 600 }),
      trade('b', null, -40000, { day: '2026-11-03', entryMin: 600 }),
      trade('c', null, 30000, { day: '2026-11-03', entryMin: 660 }),
      trade('d', null, -15000, { day: '2026-11-04', entryMin: 600 }),
      trade('e', null, -5000, { day: '2026-11-05', entryMin: 600 })
    ]
    const ctx = contextFor(list, config)
    const tile = computeOverview(list, ctx).drawdown
    const strip = equitySeries(list, ctx).points
    expect(tile).toMatchObject({ value: -40000, n: 5, from: '2026-11-02', to: '2026-11-03' })
    expect(Math.min(...strip.map((point) => point.under))).toBe(tile.value)
    expect(strip.map((point) => point.under)).toEqual([0, -40000, -10000, -25000, -30000])
  })

  it('does not hide a fall inside a day that ended up', () => {
    const list = [trade('a', null, -5000, { day: '2026-11-02' }), trade('b', null, 9000, { day: '2026-11-02' }), trade('c', null, -1000, { day: '2026-11-03' })]
    expect(overview(list).drawdown).toMatchObject({ value: -5000, n: 3, from: '2026-11-02', to: '2026-11-02' })
  })
})

describe('series', () => {
  const at = (hours: number, minutes = 0): number => hours * 60 + minutes
  const list = [
    trade('late', -100, -4000, { day: '2026-11-25', entryMin: at(10, 30) }),
    trade('early', 200, 10000, { day: '2026-11-25', entryMin: at(9, 35) }),
    trade('next', 50, null, { day: '2026-11-26' }),
    filed(entry('run', { day: '2026-11-26', kind: 'run', r: 300, legs: [money(7000)] })),
    trade('missed', 900, 90000, { day: '2026-11-26', missed: true }),
    trade('noresult', null, null, { day: '2026-11-27' })
  ]
  const ctx = contextFor(list, config)

  it('steps the running net by entry in time order, with how far under its high it is each time', () => {
    const series = equitySeries(list, ctx)
    expect(series.points).toEqual([
      { id: 'early', day: '2026-11-25', change: 10000, value: 10000, under: 0 },
      { id: 'late', day: '2026-11-25', change: -4000, value: 6000, under: -4000 },
      { id: 'run', day: '2026-11-26', change: 7000, value: 13000, under: 0 }
    ])
    expect([series.unit, series.n, series.leftOut]).toEqual(['money', 3, [{ reason: 'no-money', count: 2 }]])
  })

  it('steps R over the single trades that have one', () => {
    const series = equitySeries(list, ctx, 'r')
    expect(series.points.map((point) => [point.id, point.change, point.value, point.under])).toEqual([['early', 200, 200, 0], ['late', -100, 100, -100], ['next', 50, 150, -50]])
    expect(series.leftOut).toEqual([{ reason: 'no-r', count: 1 }, { reason: 'run', count: 1 }])
  })

  it('adds each trading day, oldest first', () => {
    expect(dailySeries(list, ctx)).toEqual([
      { day: '2026-11-25', entries: 2, trades: 2, net: 6000, moneyEntries: 2, r: 100, rTrades: 2 },
      { day: '2026-11-26', entries: 2, trades: 2, net: 7000, moneyEntries: 1, r: 50, rTrades: 1 },
      { day: '2026-11-27', entries: 1, trades: 1, net: 0, moneyEntries: 0, r: 0, rTrades: 0 }
    ])
  })

  it('puts one dot per trade in half-R bins', () => {
    const rs = [-120, -100, 0, 49, 50, 230, -1, 249]
    const dots = rDistribution(rs.map((r, index) => trade(`r${index}`, r, null, { day: '2026-11-25', entryMin: 600 + index })), ctx)
    expect(dots.dots.map((dot) => [dot.r, dot.bin, dot.stack])).toEqual([[-120, -150, 0], [-100, -100, 0], [0, 0, 0], [49, 0, 1], [50, 50, 0], [230, 200, 0], [-1, -50, 0], [249, 200, 1]])
    expect(dots.mean).toMatchObject({ value: 45, n: 8, tier: 'few' })
    expect(rDistribution(list, ctx).dots.map((dot) => dot.id)).toEqual(['early', 'late', 'next'])
  })
})

describe('edge: the breakdown', () => {
  it('has a row per heading with its tally, win rate, average R and net, sorted by count', () => {
    const list = [
      ...trades('sb', 10, 100, 2000, { setup: 'silver-bullet' }),
      ...trades('sbl', 2, -100, -1000, { setup: 'silver-bullet' }),
      trade('uni', 400, 50000, { setup: 'unicorn' }),
      trade('bare', -100, -500),
      trade('bare2', null, null),
      trade('seen', 300, null, { setup: 'judas', missed: true })
    ]
    const table = breakdown(list, 'setup', contextFor(list, config))
    expect(table.rows.map((row) => [row.key, row.label, row.entries, `${row.wins}-${row.losses}-${row.breakevens}`, row.net.value])).toEqual([
      ['silver-bullet', 'Silver Bullet', 12, '10-2-0', 18000],
      // The one great trade does not jump the queue: rows go by count.
      ['none', 'No setup', 2, '0-1-0', -500],
      ['unicorn', 'Unicorn', 1, '1-0-0', 50000]
    ])
    const [silver, none] = table.rows
    // 10 of 12: the counts, and the rate held back until the one minimum.
    expect(shape(silver!.winRate)).toEqual([10 / 12, 12, 'few'])
    expect(shape(silver!.averageR)).toEqual([67, 12, 'early'])
    expect(shape(none!.averageR)).toEqual([-100, 1, 'few'])
    expect(none!.averageR.leftOut).toEqual([{ reason: 'no-r', count: 1 }])
    expect(silver!.ids).toHaveLength(12)
    expect([table.multi, table.overlapping]).toEqual([false, false])
    expect(LUCK_LINE).toBe('With this many rows, some look good or bad by luck.')
  })

  it('says when rows overlap', () => {
    const list = [trade('a', 100, 1000, { confluences: [{ id: 'fvg', tf: null }, { id: 'sweep', tf: null }] }), trade('b', -100, -500, { confluences: [{ id: 'fvg', tf: null }] })]
    const table = breakdown(list, 'confluence', contextFor(list, config))
    expect([table.multi, table.overlapping]).toEqual([true, true])
    expect(table.rows.map((row) => [row.key, row.entries, row.net.value])).toEqual([['fvg', 2, 500], ['sweep', 1, 1000]])
  })

  it('gives an account’s row that account’s money', () => {
    const list = [filed(entry('both', { r: 200, legs: [money(10000, 'acct-eval-1'), money(30000, 'acct-pa-1')] })), filed(entry('pa', { r: -100, legs: [money(-4000, 'acct-pa-1')] }))]
    const table = breakdown(list, 'account', contextFor(list, config))
    expect(table.rows.map((row) => [row.label, row.entries, row.net.value, row.averageR.value])).toEqual([['PA 1', 2, 26000, 50], ['Eval 1', 1, 10000, 200]])
  })

  it('uses real times only for the hour, the rest under "No time"', () => {
    const list = [trade('a', 100, null, { entryMin: 9 * 60 + 42 }), trade('b', 100, null, { entryMin: 9 * 60 + 50, origins: { entryMin: { from: 'default' } } }), trade('c', 100)]
    expect(breakdown(list, 'hour', contextFor(list, config)).rows.map((row) => [row.label, row.entries])).toEqual([['No time', 2], ['09:00', 1]])
  })
})

describe('process', () => {
  const won = (id: string, plan: 'followed' | 'broken'): Entry => trade(id, 100, null, { rules: rules('followed', plan) })
  const lost = (id: string, plan: 'followed' | 'broken'): Entry => trade(id, -100, null, { rules: rules('followed', plan) })

  it('sets the plan against the result, counts only until a box holds 10 and the four hold 30', () => {
    const list = [
      ...Array.from({ length: 10 }, (_, index) => won(`gw${index}`, 'followed')),
      ...Array.from({ length: 9 }, (_, index) => lost(`gl${index}`, 'followed')),
      won('away', 'broken'),
      // A run is placed by the sign of its money.
      filed(entry('tuition', { kind: 'run', rules: rules('broken'), legs: [money(-9000)] })),
      trade('flat', 0, null, { rules: rules('followed') }),
      trade('open', null, null, { rules: rules('followed') }),
      trade('silent', 300),
      trade('seen', 300, null, { missed: true, rules: rules('followed') })
    ]
    const matrix = processMatrix(list, contextFor(list, config))
    // 10 in a box, but 21 in all four: a share of 21 is a rate under the one minimum, so counts only.
    expect(matrix.boxes.map((box) => [box.key, box.label, box.count, box.enough])).toEqual([
      ['followed-won', 'Good trade', 10, false],
      ['followed-lost', 'Good trade, normal loss', 9, false],
      ['broke-won', 'Got away with it', 1, false],
      ['broke-lost', 'Tuition', 1, false]
    ])
    expect(matrix.n).toBe(21)
    expect(matrix.boxes.map((box) => box.share)).toEqual([null, null, null, null])
    expect(matrix.boxes[3]!.ids).toEqual(['tuition'])
    expect(matrix.leftOut).toEqual([{ reason: 'unanswered', count: 1 }, { reason: 'breakeven', count: 1 }, { reason: 'no-result', count: 1 }])
    // Nine more good trades make 30 in all: the boxes that hold 10 show their share; the others still count.
    const more = [...list, ...Array.from({ length: 9 }, (_, index) => won(`more${index}`, 'followed'))]
    const full = processMatrix(more, contextFor(more, config))
    expect(full.n).toBe(30)
    expect(full.boxes.map((box) => box.share)).toEqual([19 / 30, null, null, null])
    const one = more.filter((item) => item.id !== 'more0')
    expect(processMatrix(one, contextFor(one, config)).boxes.map((box) => box.share)).toEqual([null, null, null, null])
  })

  it('gives each rule its followed and not-this-time counts with the average R each way', () => {
    const [first, second] = config.rules
    const answer = (a: 'followed' | 'broken' | 'na' | null, b: 'followed' | 'broken' | 'na' | null) => [{ ruleId: second!.id, text: 'old words', answer: b }, { ruleId: first!.id, text: first!.text, answer: a }, { ruleId: 'rule-gone', text: 'A rule he removed', answer: 'followed' as const }]
    const list = [
      trade('a', 200, null, { rules: answer('followed', 'broken') }),
      trade('b', 100, null, { rules: answer('followed', 'na') }),
      trade('c', -100, null, { rules: answer('broken', null) }),
      filed(entry('run', { kind: 'run', r: 900, rules: answer('followed', 'followed') })),
      trade('seen', 900, null, { missed: true, rules: answer('broken', 'broken') })
    ]
    const table = ruleTable(list, contextFor(list, config))
    expect(table.map((row) => row.ruleId)).toEqual([first!.id, second!.id, 'rule-gone'])
    expect(table[0]).toMatchObject({ text: first!.text, followed: { n: 3 }, broken: { n: 1 }, na: 0, unanswered: 0 })
    // Three entries followed it; the run has no R of its own, so the average is over two trades.
    expect(shape(table[0]!.followed.averageR)).toEqual([150, 2, 'few'])
    expect(table[0]!.followed.averageR.leftOut).toEqual([{ reason: 'run', count: 1 }])
    expect(shape(table[0]!.broken.averageR)).toEqual([-100, 1, 'few'])
    // The rule is shown as he words it now.
    expect(table[1]).toMatchObject({ text: second!.text, followed: { n: 1 }, broken: { n: 1 }, na: 1, unanswered: 1 })
    expect(table[2]).toMatchObject({ text: 'A rule he removed', followed: { n: 4 } })
  })

  it('says what a mistake or a state went with: in k of n, average R with and without', () => {
    const list = [
      trade('a', -100, null, { mistakes: [{ id: 'chased' }], states: [{ id: 'fomo', phase: 'before' }, { id: 'fomo', phase: 'during' }] }),
      trade('b', -50, null, { mistakes: [{ id: 'chased' }, { id: 'moved-stop' }] }),
      trade('c', 200, null, { states: [{ id: 'calm', phase: null }] }),
      trade('d', 100),
      trade('seen', 900, null, { missed: true, mistakes: [{ id: 'chased' }] })
    ]
    const ctx = contextFor(list, config)
    const mistakes = wentWith(list, 'mistake', ctx)
    expect(mistakes.map((row) => [row.key, row.label, row.k, row.n, row.with.value, row.with.n, row.without.value, row.without.n])).toEqual([
      ['chased', 'Chased', 2, 4, -75, 2, 150, 2],
      ['moved-stop', 'Moved stop', 1, 4, -50, 1, 67, 3]
    ])
    expect(wentWith(list, 'state', ctx).map((row) => [row.key, row.k, row.with.value])).toEqual([['fomo', 1, -100], ['calm', 1, 200]])
    expect(wentWith([], 'mistake', ctx)).toEqual([])
  })

  it('lists the tells with their entries and net', () => {
    const at = (hours: number, minutes = 0): number => hours * 60 + minutes
    const list = [
      trade('one', -100, -5000, { entryMin: at(9, 35), exitMin: at(9, 50) }),
      trade('two', -50, -2000, { entryMin: at(9, 55) }),
      trade('three', 200, 9000, { entryMin: at(10, 40) }),
      trade('seen', 100, null, { missed: true, entryMin: at(10, 45) })
    ]
    const table = tellTable(list, contextFor(list, config))
    expect(table.map((row) => [row.tell, row.label, row.entries, row.net.value, row.averageR.value])).toEqual([
      ['first', 'First of the day', 1, -5000, -100],
      ['second', 'Second of the day', 1, -2000, -50],
      ['third-plus', 'Third or later', 1, 9000, 200],
      ['after-loss', 'After a loss', 2, 7000, 75],
      ['quick-reentry', 'Back in within 15 minutes', 1, -2000, -50]
    ])
    // The tells come from all his entries, even when the lens shows only some.
    const shown = [list[2]!]
    expect(tellTable(shown, queryContext(config, list, TODAY)).map((row) => row.tell)).toEqual(['third-plus', 'after-loss'])
  })
})

describe('accounts', () => {
  const list = [
    filed(entry('a', { day: '2026-11-24', legs: [money(10000, 'acct-eval-1'), money(30000, 'acct-pa-1'), leg('ln', null, { unnamed: { count: 3, kind: 'evaluation', firm: null }, netCents: 9000 })] })),
    filed(entry('b', { day: '2026-11-25', legs: [money(-4000, 'acct-pa-1'), leg('lo', 'acct-own'), leg('ls', 'acct-ts-1', { status: 'skipped', netCents: 777 })] })),
    filed(entry('c', { day: '2026-11-26', legs: [leg('lu', null, { unnamed: { count: 1, kind: null, firm: null }, netCents: -100 })] })),
    filed(entry('seen', { missed: true, legs: [money(5, 'acct-eval-1')] })),
    filed(entry('bare'))
  ]

  it('gives each account its net, entries and line, in the order of his list', () => {
    const cards = accountCards(list, contextFor(list, config))
    expect(cards.accounts.map((card) => [card.key, card.label, card.kind, card.entries, card.net.value, card.net.n])).toEqual([
      ['acct-eval-1', 'Eval 1', 'evaluation', 1, 10000, 1],
      ['acct-pa-1', 'PA 1', 'funded', 2, 26000, 2],
      ['acct-own', 'Own', 'personal', 1, null, 0],
      ['unnamed', 'Not named yet', null, 2, 8900, 2]
    ])
    expect(cards.accounts[1]!.line.map((point) => [point.id, point.value, point.under])).toEqual([['a', 30000, 0], ['b', 26000, -4000]])
    expect(cards.accounts[2]!.net.leftOut).toEqual([{ reason: 'no-money', count: 1 }])
  })

  it('adds nothing up by the kind an account has today: an eval called funded later made nothing else', () => {
    const later = { ...config, accounts: config.accounts.map((account) => (account.id === 'acct-eval-1' ? { ...account, kind: 'funded' as const } : account)) }
    const [before, after] = [accountCards(list, contextFor(list, config)), accountCards(list, contextFor(list, later))]
    expect(Object.keys(after)).toEqual(['accounts'])
    expect(after.accounts.map((card) => ({ ...card, kind: null }))).toEqual(before.accounts.map((card) => ({ ...card, kind: null })))
    expect(after.accounts[0]).toMatchObject({ key: 'acct-eval-1', kind: 'funded', net: { value: 10000 } })
  })

  it('stays inside the lens’s accounts', () => {
    const cards = accountCards(list, contextFor(list, config, { type: 'kind', kind: 'funded' }))
    expect(cards.accounts.map((card) => card.key)).toEqual(['acct-pa-1'])
  })
})

describe('what was left out, in words', () => {
  it('is a plain count', () => {
    expect(leftOutText({ reason: 'no-money', count: 1 })).toBe('1 entry with no money result')
    expect(leftOutText({ reason: 'no-money', count: 3 })).toBe('3 entries with no money result')
    expect(leftOutText({ reason: 'run-without-counts', count: 2 })).toBe('2 runs without winners and losers')
    expect(leftOutText({ reason: 'no-outcome', count: 1 })).toBe('1 trade with no outcome')
    expect(leftOutText({ reason: 'no-r', count: 4 })).toBe('4 trades without a stop')
    expect(leftOutText({ reason: 'run', count: 1 })).toBe('1 run')
    expect(leftOutText({ reason: 'unanswered', count: 6 })).toBe('6 entries with no rule answered')
    expect(leftOutText({ reason: 'breakeven', count: 2 })).toBe('2 breakevens')
    expect(leftOutText({ reason: 'no-result', count: 1 })).toBe('1 entry with no result')
  })
})

describe('speed', () => {
  it('works out the overview and its charts for 2,000 entries well inside the budget', () => {
    const many = generated(2000, config)
    const ctx = queryContext(config, many, TODAY)
    const started = performance.now()
    const result = computeOverview(many, ctx)
    const equity = equitySeries(many, ctx)
    const days = dailySeries(many, ctx)
    const dots = rDistribution(many, ctx)
    const elapsed = performance.now() - started
    expect(result.entries + result.missed).toBe(2000)
    expect(result.winRate.tier).toBe('ok')
    expect(equity.points.at(-1)!.value).toBe(result.net.value)
    expect(days.reduce((sum, day) => sum + day.net, 0)).toBe(result.net.value)
    expect(dots.dots.length).toBe(result.averageR.n)
    expect(elapsed).toBeLessThan(within(250))
  })

  it('works out the other pages for 2,000 entries inside the budget too', () => {
    const many = generated(2000, config)
    const ctx = queryContext(config, many, TODAY)
    const started = performance.now()
    const edge = breakdown(many, 'confluence', ctx)
    const matrix = processMatrix(many, ctx)
    const table = ruleTable(many, ctx)
    const cards = accountCards(many, ctx)
    const elapsed = performance.now() - started
    expect(edge.rows.length).toBeGreaterThan(5)
    expect(matrix.n).toBeGreaterThan(100)
    expect(table.length).toBe(config.rules.filter((rule) => rule.active).length)
    expect(cards.accounts.length).toBe(config.accounts.length)
    expect(elapsed).toBeLessThan(within(250))
  })
})
