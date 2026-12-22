import { fieldwork } from '../../src/renderer/src/q/learn/fieldwork'
import { simply } from '../../src/renderer/src/q/learn/simply'
import { sources, path, tv, instruments, replayHelp } from '../../src/renderer/src/q/learn/sources'
import { describe, expect, it, vi } from 'vitest'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { findLesson, lessons, searchLessons, tracks } from '../../src/renderer/src/q/learn/catalog'
import { profile, exercise, tapeKeys, clock } from '../../src/renderer/src/q/learn/cases'
import { lessons as drawn, practiceWalk, seeded, type Bar } from '../../src/renderer/src/q/learn/practice'
import { wilson } from '../../src/renderer/src/q/sample'
import { analyzeCandles } from '../../src/shared/qCandles'

describe('Q classroom', () => {
  it('opens lessons by ID, headline, alias and voice-style request', () => {
    expect(new Set(lessons.map((l) => l.id)).size).toBe(lessons.length)
    expect(new Set(lessons.map((l) => fieldwork[l.id]?.test)).size).toBe(lessons.length)
    expect(path.every((s) => findLesson(s.id)?.id === s.id)).toBe(true)
    expect(new URL(replayHelp).hostname).toBe('www.tradingview.com')
    for (const symbol of instruments)
      for (const interval of [5, 15, 60] as const) {
        const url = new URL(tv(symbol, interval))
        expect(url.searchParams.get('symbol')).toBe('CME_MINI:' + symbol + '1!')
        expect(url.searchParams.get('interval')).toBe(String(interval))
      }
    for (const l of lessons) {
      expect(findLesson(l.title)?.id).toBe(l.id)
      expect(findLesson(l.id)).toBe(l)
      const ex = sources[l.id]!
      expect(new URL(ex.url).protocol).toBe('https:')
      expect(ex.look.length).toBeGreaterThan(30)
      expect(fieldwork[l.id]!.warning.length).toBeGreaterThan(10)
    }
    for (const track of tracks) expect(searchLessons('', track).length).toBeGreaterThan(1)
    expect(findLesson('teach me about rejection blocks')?.id).toBe('rejection')
    expect(findLesson('Q, walk me through FVGs')?.id).toBe('gap')
    expect(findLesson('what is CVD?')?.id).toBe('delta')
    expect(findLesson('How do I read volume profile?')?.id).toBe('volume')
    expect(findLesson('I need to log a trade')).toBeUndefined()
    expect(searchLessons('time price opportunity', 'ICT')).toHaveLength(0)
  })
  it('says every lesson once more in plain words, with a worked example whose sums are right', () => {
    expect(Object.keys(simply).sort()).toEqual(lessons.map((l) => l.id).sort())
    let sums = 0
    const is = (where: string, said: string, sum: number) => {
      sums++
      expect(Number(said), where).toBe(sum)
    }
    for (const { id, summary } of lessons) {
      const { plain, example } = simply[id]!
      // Other words than the lesson's own, short enough for one look.
      expect(plain, id).not.toBe(summary)
      expect(plain.length, id).toBeLessThanOrEqual(125)
      expect(example.length, id).toBeGreaterThan(1)
      expect(example.length, id).toBeLessThanOrEqual(4)
      for (const step of example) {
        expect(step.length, step).toBeLessThanOrEqual(150)
        // Prices a chart can show; one point is $5 a contract.
        for (const [price] of step.matchAll(/\b\d{4,5}\.\d\d\b/g)) expect(Number(price) * 4, step).toBe(Math.round(Number(price) * 4))
        for (const [, from, to, points] of step.matchAll(/([\d.]+) to ([\d.]+): ([\d.]+) points/g)) is(step, points!, Math.abs(Number(to) - Number(from)))
        for (const [, points, dollars] of step.matchAll(/([\d.]+) points(?: of risk)? \(\$([\d.]+) a contract\)/g)) is(step, dollars!, Number(points) * 5)
        const plainly = step.replaceAll(/(\d),(\d)/g, '$1$2')
        for (const [, part, whole, percent] of plainly.matchAll(/(\d+) ÷ (\d+) is (\d+)%/g)) is(step, percent!, (Number(part) / Number(whole)) * 100)
      }
    }
    expect(sums).toBeGreaterThan(30)
    // The ranges are the ones Q itself gives for a win rate.
    expect([wilson(7, 10), wilson(70, 100)]).toEqual([[39, 90], [60, 79]])
    expect(simply.sample!.example.join(' ')).toMatch(/win 7\. .* from 39% to 90%\..* 70 wins in 100 it is from 60% to 79%/)
  })
  it('keeps every practice bar inside its range, on the quarter-point grid, and says the bars are made up', () => {
    for (const key of tapeKeys) {
      const { bars, flow, start, method } = exercise(key)
      expect(method).toMatch(/^Made-up practice bars, not market data\./)
      expect(method).not.toMatch(/yahoo|binance|finance\.|\bMES=F\b|BTC/i)
      expect(clock(start + bars.length * 5)).toMatch(/^\d\d:00$/)
      for (const [o, h, l, c, v, d, rows] of bars) {
        expect(l).toBeLessThanOrEqual(Math.min(o, c))
        expect(h).toBeGreaterThanOrEqual(Math.max(o, c))
        expect(v).toBeGreaterThan(0)
        for (const p of [o, h, l, c]) expect(Number.isInteger(p * 4)).toBe(true)
        if (!flow) {
          expect(d).toBeUndefined()
          expect(rows).toBeUndefined()
          continue
        }
        expect(Math.abs(d!)).toBeLessThanOrEqual(v)
        expect(rows!.reduce((n, [, q]) => n + q, 0)).toBeCloseTo(v, 7)
        expect(rows!.reduce((n, [, q, buy]) => n + 2 * buy - q, 0)).toBeCloseTo(d!, 7)
        expect(new Set(rows!.map(([p]) => p)).size).toBe(rows!.length)
        // One row for every whole point the bar traded through, and none outside it.
        const span = Array.from({ length: Math.floor(h) - Math.floor(l) + 1 }, (_, i) => Math.floor(l) + i)
        expect(rows!.map(([p]) => p)).toEqual(span)
      }
    }
    expect(profile(drawn.gap.bars)).toEqual([])
  })
  it('draws the same practice bars from the same seed', () => {
    const a = seeded(42),
      b = seeded(42)
    expect(Array.from({ length: 50 }, a)).toEqual(Array.from({ length: 50 }, b))
    expect(Array.from({ length: 5 }, seeded(43))).not.toEqual(Array.from({ length: 5 }, seeded(42)))
    expect(practiceWalk(9, 300)).toEqual(practiceWalk(9, 300))
    expect(practiceWalk(9, 300)).not.toEqual(practiceWalk(10, 300))
  })
  it('recomputes the two order-flow exercises directly from executed volume', () => {
    const tiny: Bar[] = [
      [1, 2, 1, 2, 10, 2, [[1, 4, 3], [2, 6, 3]]],
      [2, 2, 1, 1, 5, -1, [[1, 3, 1], [2, 2, 1]]]
    ]
    expect(profile(tiny)).toEqual([
      { price: 1, volume: 7, visits: 2, buy: 4 },
      { price: 2, volume: 8, visits: 2, buy: 4 }
    ])
    // Time against volume: the rows visited most are not where most traded.
    const rows = profile(drawn.tpo.bars)
    const most = Math.max(...rows.map((r) => r.visits))
    expect(rows.filter((r) => r.visits === most).map((r) => r.price)).toEqual([2000, 2001, 2002, 2003])
    const heaviest = [...rows].sort((a, b) => b.volume - a.volume)[0]!
    expect(heaviest).toMatchObject({ price: 2007, visits: 2 })
    expect(drawn.tpo.bars.slice(0, 9).every((b) => b[2] >= 2000 && b[1] < 2004)).toBe(true)
    // Buying that does not lift price: the hour's delta is positive, the last close is under bar 1's high.
    const delta = drawn.delta.bars
    expect(delta.reduce((sum, b) => sum + b[5]!, 0)).toBeGreaterThan(0)
    expect(delta.filter((b) => b[5]! > 0).length).toBeGreaterThan(delta.length / 2)
    expect(delta.at(-1)![3]).toBeLessThan(delta[0]![1])
  })
  it('draws each candle lesson where its words point, and the candle check finds it', () => {
    const gap = drawn.gap.bars
    expect(gap[3]![3]).toBeGreaterThan(Math.max(...gap.slice(0, 3).map((b) => b[1])))
    expect(gap[4]![2]).toBeGreaterThan(gap[2]![1])
    expect(gap[5]![3]).toBeLessThan(gap[2]![1])
    const retest = drawn.retest.bars
    const level = Math.max(...retest.slice(0, 5).map((b) => b[1]))
    expect(retest[5]![3]).toBeGreaterThan(level)
    expect(retest.slice(6, 15).every((b) => b[2] > level)).toBe(true)
    expect(retest[14]![2]).toBe(level + 0.5)
    expect(retest.at(-1)![2]).toBe(level - 0.25)
    const sweep = drawn.sweep.bars
    expect(sweep[2]![1]).toBeGreaterThan(sweep[1]![1])
    expect(sweep[2]![3]).toBeLessThan(sweep[1]![1])
    const breakout = drawn.breakout.bars
    const high = Math.max(...breakout.slice(0, 12).map((b) => b[1]))
    expect(breakout[12]![3]).toBeGreaterThan(high)
    expect(breakout[13]![3]).toBeGreaterThan(high)
    expect(breakout[13]![2]).toBeLessThan(high)
    const check = (key: keyof typeof drawn) => {
      const { bars, start } = drawn[key]
      const rows = bars.map((b, i) => [new Date(start + i * 300_000).toISOString(), ...b.slice(0, 5)].join(','))
      return analyzeCandles(['time,open,high,low,close,volume', ...rows].join('\n')).markers
    }
    expect(check('gap')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'break', direction: 'bullish', confirmed: 3 }),
        expect.objectContaining({ kind: 'fvg', direction: 'bullish', low: gap[2]![1], high: gap[4]![2], confirmed: 4 }),
        expect.objectContaining({ kind: 'ifvg', direction: 'bearish', confirmed: 5 })
      ])
    )
    expect(check('sweep')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'rejection', direction: 'bearish', confirmed: 2 }),
        expect.objectContaining({ kind: 'sweep', label: 'High sweep', start: 7, confirmed: 11, low: sweep[7]![1] })
      ])
    )
  })
})

describe('practice examples in the candle check', () => {
  type Review = {
    default: FunctionComponent<Record<string, unknown>>
    sample: (key: (typeof tapeKeys)[number]) => { csv: string; name: string; sample?: string }
    skipsLast: (source: { sample?: string }) => boolean
  }
  // Through vi.importActual: the node project has no JSX, so its type check does not follow the view.
  const review = () => vi.importActual<Review>('../../src/renderer/src/q/candles/CandleReview')

  it('opens with every made-up bar on screen, so each bar the lesson names is there', async () => {
    const { sample, skipsLast } = await review()
    // A file he loads may end in a forming candle and is opened without it.
    expect(skipsLast({})).toBe(true)
    for (const key of tapeKeys) {
      const source = sample(key)
      expect(skipsLast(source), key).toBe(false)
      const shown = analyzeCandles(source.csv, { excludeLast: skipsLast(source) }).bars.length
      expect(shown, key).toBe(exercise(key).bars.length)
      const named = [...exercise(key).method.matchAll(/\bbars? (\d+)(?: to (\d+))?/gi)].map((m) => Number(m[2] ?? m[1]))
      for (const bar of named) expect(bar, key + ' names bar ' + bar).toBeLessThanOrEqual(shown)
    }
    expect(exercise('retest').method).toContain('Bar 18 trades one tick through it.')
  })

  it('calls the made-up bars practice, never a historical file', async () => {
    const { default: CandleReview } = await review()
    const html = renderToStaticMarkup(createElement(CandleReview, { onUse: () => undefined, onBack: () => undefined }))
    expect(html).toContain('practice')
    expect(html).toContain('made-up bars, not market data')
    expect(html).not.toMatch(/historical/i)
  })
})
