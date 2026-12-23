/**
 * The geometry of the Stats charts (trades/stats/charts.ts) and how a figure is worded in its
 * three tiers (trades/stats/figures.ts). Every value here comes from stats.ts on made-up entries.
 */
import { describe, expect, it } from 'vitest'
import { computeOverview, dailySeries } from '@shared/trades/stats'
import { binSpan, columnsOf, extentWithZero, linear, niceAxis, niceStep, pileDots, steppedPath, underwaterPath } from '../../../src/renderer/src/trades/stats/chartGeometry'
import { cellText, daysWent, logFilters, madeForEach, meanCents, moneyRange, percent, rateRange, rateToGo, rRange, shown, streakText, TAKEN_ONLY } from '../../../src/renderer/src/trades/stats/figures'
import { shortTally } from '../../../src/renderer/src/trades/format'
import { filterEntries, groupKeysOf, labelOf } from '@shared/trades/query'
import type { Filter, Lens } from '@shared/trades/types'
import { contextFor, entry, filed, trade, trades } from './fixtures'

function averageRFigureFor(rs: number[]) {
  const entries = rs.map((value, index) => trade(`v-${index}`, value))
  return computeOverview(entries, contextFor(entries)).averageR
}

describe('scales and axes', () => {
  it('linear maps the domain onto pixels, a one-value domain onto the middle', () => {
    const y = linear(0, 100, 100, 0)
    expect(y(0)).toBe(100)
    expect(y(25)).toBe(75)
    expect(linear(5, 5, 0, 10)(5)).toBe(5)
  })
  it('the extent always takes in zero', () => {
    expect(extentWithZero([])).toEqual([0, 0])
    expect(extentWithZero([300, 900])).toEqual([0, 900])
    expect(extentWithZero([-200, 50])).toEqual([-200, 50])
  })
  it('round steps of 1, 2 and 5', () => {
    expect(niceStep(577_000, 4)).toBe(200_000)
    expect(niceStep(90, 3)).toBe(50)
    expect(niceStep(0)).toBe(1)
  })
  it('an axis keeps the data’s span, with a little room, and labels only round values inside it, zero among them', () => {
    const axis = niceAxis(-30_000, 577_000, 4, 100)
    expect(axis.min).toBeLessThan(-30_000)
    expect(axis.min).toBeGreaterThan(-100_000)
    expect(axis.max).toBeGreaterThan(577_000)
    expect(axis.ticks).toEqual([0, 200_000, 400_000, 600_000])
    expect(niceAxis(0, 0, 3, 100).ticks).toContain(0)
    const losing = niceAxis(-250, 0, 3, 50)
    expect(losing.max).toBe(0)
    expect(losing.ticks[losing.ticks.length - 1]).toBe(0)
  })
})

describe('the stepped line and its underwater strip', () => {
  const x = (i: number): number => i * 10
  const y = (v: number): number => -v
  it('starts at zero and steps to each running total', () => {
    expect(steppedPath([], x, y)).toBe('')
    expect(steppedPath([5, 3], x, y)).toBe('M0 0 H10 V-5 H20 V-3 H30')
  })
  it('the strip is drawn only where the total sat under its best', () => {
    expect(underwaterPath([0, 0], x, y)).toBe('')
    expect(underwaterPath([0, -2], x, y)).toBe('M0 0 H10 V0 H20 V2 H30 V0 Z')
  })
})

describe('day columns and R piles', () => {
  const y = linear(-100, 100, 100, 0)
  it('a gain stands on the zero line, a loss hangs from it, a flat day is a short tick', () => {
    const [gain, loss, flat] = columnsOf([100, -50, 0], 300, y)
    expect(gain).toMatchObject({ sign: 1, y: 0, height: 50 })
    expect(loss).toMatchObject({ sign: -1, y: 50, height: 25 })
    expect(flat).toMatchObject({ sign: 0, y: 49, height: 2 })
    expect(gain!.x).toBeLessThan(loss!.x)
    expect(columnsOf([], 300, y)).toEqual([])
  })
  it('the bins always take in both sides of zero; dots pile upwards inside the chart', () => {
    expect(binSpan([], 50)).toEqual({ from: -50, to: 0 })
    expect(binSpan([-150, 200], 50)).toEqual({ from: -150, to: 200 })
    const dots = Array.from({ length: 30 }, (_, stack) => ({ bin: 0, stack }))
    const places = pileDots(dots, -50, 0, 50, 100, 80, 4)
    expect(places.every((place) => place.cy >= 4 && place.cy <= 76)).toBe(true)
    expect(places[1]!.cy).toBeLessThan(places[0]!.cy)
    // A short pile is one column in the middle of its bin.
    const three = pileDots(dots.slice(0, 3), -50, 0, 50, 100, 80, 4)
    expect(three.map((place) => place.cx)).toEqual([75, 75, 75])
  })
  it('folds a tall pile into columns inside its bin, every dot apart and inside the bin', () => {
    // 14 trades at about −1R: two columns of at most 8, side by side, centred on the bin.
    const dots = [...Array.from({ length: 14 }, (_, stack) => ({ bin: -100, stack })), { bin: 100, stack: 0 }]
    const places = pileDots(dots, -150, 100, 50, 600, 108, 3.5)
    const pile = places.slice(0, 14)
    const columns = [...new Set(pile.map((place) => place.cx))].sort((a, b) => a - b)
    expect(columns).toHaveLength(2)
    expect(new Set(pile.map((place) => place.cy)).size).toBe(8)
    // Centred on the bin (slot 100 wide, the −1R bin is the second: centre 150) and inside it.
    expect((columns[0]! + columns[1]!) / 2).toBeCloseTo(150, 0)
    expect(columns[0]! - 3.5).toBeGreaterThan(100)
    expect(columns[1]! + 3.5).toBeLessThan(200)
    // No two dots on the same spot.
    expect(new Set(pile.map((place) => `${place.cx},${place.cy}`)).size).toBe(14)
    // A lone dot elsewhere stays in the middle of its bin, at the bottom.
    expect(places[14]).toMatchObject({ cx: 550, cy: 104.5 })
    // The oldest are on the left, bottom up.
    expect(pile[0]!.cx).toBe(columns[0])
    expect(pile[8]!.cx).toBe(columns[1])
  })
})

describe('a figure in its tier', () => {
  const ctx9 = contextFor(trades('t', 9, 100, 1000))
  const nine = computeOverview(trades('t', 9, 100, 1000), ctx9)
  const ten = computeOverview(trades('u', 10, 100, 1000), contextFor(trades('u', 10, 100, 1000)))

  it('under 10 the value is not shown and the range is not given; counts still are', () => {
    expect(nine.winRate.tier).toBe('few')
    expect(shown(nine.winRate, percent)).toBeNull()
    expect(rateRange(nine.winRate)).toBeNull()
    expect(cellText(nine.averageR, String)).toEqual({ text: 'too few', tier: 'few' })
    expect(shortTally(nine)).toBe('9 W')
  })
  it('from 10 an average and its range are shown, marked early; a rate waits for 30', () => {
    expect(ten.averageR.tier).toBe('early')
    expect(shown(ten.averageR, String)).toBe('100')
    // The win rate is a rate: under the app's one minimum it stays counts, as q says it.
    expect(ten.winRate.tier).toBe('few')
    expect(shown(ten.winRate, percent)).toBeNull()
    expect(rateRange(ten.winRate)).toBeNull()
    expect(shortTally(ten)).toBe('10 W')
    expect(rateToGo(ten.winRate)).toBe('Win rate shows from 30 won or lost: 20 to go')
    const thirty = computeOverview(trades('v', 30, 100, 1000), contextFor(trades('v', 30, 100, 1000)))
    expect(thirty.winRate.tier).toBe('ok')
    expect(shown(thirty.winRate, percent)).toBe('100%')
    expect(rateRange(thirty.winRate)).toMatch(/^likely \d+ to 100%$/)
  })
  it('a fact always shows, whatever its n', () => {
    expect(shown(nine.net, String)).toBe('9000')
  })
  it('the R range and the money range, dollars hidden in R', () => {
    const figure = averageRFigureFor([50, 150, 100, 120, 80, 90, 110, 100, 95, 105])
    expect(rRange(figure)).toMatch(/^about \+0\.\d+R to \+1\.\d+R$/)
    expect(moneyRange({ ...figure, low: 40_949, high: 62_290 }, 'money')).toBe('about +$409 to +$623')
    expect(moneyRange(figure, 'r')).toBeNull()
  })
  it('percent, what a dollar lost brought back, the run he is on, and whole dollars', () => {
    expect(percent(0.5749)).toBe('57%')
    // A half goes up, also where the computer's own product falls just under it (0.575 × 100 is 57.49999…).
    expect(percent(23 / 40)).toBe('58%')
    const factor = { ...ten.winRate, value: 180, tier: 'early' as const, leftOut: [] }
    expect(madeForEach(factor)).toBe('$1.80 made for each $1 lost')
    expect(madeForEach({ ...factor, value: 5 })).toBe('$0.05 made for each $1 lost')
    expect(madeForEach({ ...factor, value: null, leftOut: [{ reason: 'no-losing-entries', count: 0 }] })).toBe('no losing trades yet')
    expect(madeForEach({ ...factor, tier: 'few' })).toBeNull()
    expect([streakText(null), streakText({ outcome: 'win', n: 2 }), streakText({ outcome: 'loss', n: 3 }), streakText({ outcome: 'win', n: 4 })]).toEqual([null, null, 'last 3 lost', 'last 4 won'])
    expect(meanCents(51_614)).toBe(51_600)
    expect(meanCents(-34_651)).toBe(-34_700)
    // Under ten dollars the cents are most of it.
    expect([meanCents(340), meanCents(-999)]).toEqual([340, -999])
  })
})

describe('how his days went', () => {
  it('is said the same way by the tile and the chart, in $ and in R; days without an R are counted, not left out in silence', () => {
    // Four days: up with an R, up with no stop, down, flat.
    const entries = [
      trade('up', 150, 30_000, { day: '2026-11-02' }),
      trade('up-no-stop', null, 20_000, { day: '2026-11-03' }),
      trade('down', -100, -20_000, { day: '2026-11-04' }),
      trade('flat', 0, 0, { day: '2026-11-05' })
    ]
    const days = dailySeries(entries, contextFor(entries))
    expect(daysWent(days, 'money')).toEqual({ days: 4, went: '2 up, 1 down, 1 flat', drawn: '4 days · 2 up, 1 down, 1 flat' })
    expect(daysWent(days, 'r')).toEqual({ days: 4, went: '2 up, 1 down, 1 flat', drawn: '3 of 4 days have R' })
    expect(daysWent(days.filter((point) => point.rTrades > 0), 'r').drawn).toBe('3 days · 1 up, 1 down, 1 flat')
  })
})

describe('opening a figure in the Log', () => {
  it('keeps the lens’s filters, puts the figure’s in place of one on the same dimension, and leaves out what he did not take', () => {
    const lens = [
      { dim: 'setup' as const, values: ['silver-bullet', 'judas'], not: false },
      { dim: 'session' as const, values: ['ny-am'], not: false }
    ]
    expect(logFilters(lens, [{ dim: 'setup', values: ['judas'], not: false }])).toEqual([{ dim: 'session', values: ['ny-am'], not: false }, { dim: 'setup', values: ['judas'], not: false }, TAKEN_ONLY])
    expect(logFilters([TAKEN_ONLY], [])).toEqual([TAKEN_ONLY])
  })
})

describe('a figure opened in the Log shows exactly the entries it counted', () => {
  const cf = (...ids: string[]) => ids.map((id) => ({ id, tf: null }))
  // The figures count what a file brought: a to d came from his copier's file.
  const entries = [
    filed(entry('a', { confluences: cf('fvg', 'ob') })),
    filed(entry('b', { confluences: cf('ob') })),
    filed(entry('c', { confluences: cf('fvg') })),
    filed(entry('d', { kind: 'run', confluences: cf('fvg', 'ob') })),
    entry('e', { missed: true, confluences: cf('fvg', 'ob') }),
    // He only typed f ("short MES 6918 at 9:35 off the fvg and the ob"); g is a note with the same marks.
    entry('f', { instrument: 'MES', direction: 'short', entryPrice: 691_800, entryMin: 9 * 60 + 35, confluences: cf('fvg', 'ob') }),
    entry('g', { rawText: 'fvg and ob both held', confluences: cf('fvg', 'ob') })
  ]
  const ctx = contextFor(entries)
  const lensOf = (filters: Filter[]): Lens => ({ scope: { type: 'all' }, period: { type: 'all' }, filters, unit: 'money' })
  const ids = (filters: Filter[]) => filterEntries(entries, lensOf(filters), ctx).map((item) => item.id)
  const opened = (lens: Filter[], add: Filter[]) => ids(logFilters(lens, add))
  const expected = (lens: Filter[], add: Filter[]) => ids([...lens, ...add, TAKEN_ONLY])

  it('a row of a dimension that holds several values keeps the lens’s filter on it', () => {
    const lens: Filter[] = [{ dim: 'confluence', values: ['fvg'], not: false }]
    const add: Filter[] = [{ dim: 'confluence', values: ['ob'], not: false }]
    expect(opened(lens, add)).toEqual(expected(lens, add))
    expect(opened(lens, add)).toEqual(['a', 'd'])
  })
  it('leaving out what he did not take keeps a lens that leaves out runs', () => {
    const lens: Filter[] = [{ dim: 'kind', values: ['run'], not: true }]
    expect(opened(lens, [])).toEqual(['a', 'b', 'c'])
  })
  it('a trade he only typed and a note are in no figure, so the Log opened from one lists neither', () => {
    const add: Filter[] = [{ dim: 'confluence', values: ['fvg'], not: false }]
    expect(opened([], add)).toEqual(['a', 'c', 'd'])
    expect(groupKeysOf(entries[5]!, 'kind', ctx)).toEqual(['said'])
    expect(groupKeysOf(entries[6]!, 'kind', ctx)).toEqual(['note'])
    expect(groupKeysOf(entries[4]!, 'kind', ctx)).toEqual(['missed'])
    expect(['said', 'note', 'missed'].map((key) => labelOf('kind', key, ctx))).toEqual(['Said only', 'Note', 'Didn’t take it'])
  })
  it('a “not this” of the lens on the same dimension stays', () => {
    const lens: Filter[] = [{ dim: 'confluence', values: ['fvg'], not: true }]
    const add: Filter[] = [{ dim: 'confluence', values: ['fvg'], not: true }, { dim: 'confluence', values: ['ob'], not: false }]
    expect(opened(lens, add)).toEqual(expected(lens, add))
  })
})
