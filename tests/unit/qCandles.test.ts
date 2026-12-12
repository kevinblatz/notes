import { describe, expect, it } from 'vitest'
import { analyzeCandles, type CandleMarker } from '../../src/shared/qCandles'
import { tapes } from '../../src/renderer/src/q/learn/recordings'

const t = Date.UTC(2026, 11, 8, 14, 30)
type Row = number[]
function csv(rows: Row[], times = rows.map((_, i) => String(t + i * 300000))) {
  return [
    'time,open,high,low,close' + (rows[0]!.length === 5 ? ',Volume' : ''),
    ...rows.map((b, i) => times[i] + ',' + b.join(','))
  ].join('\n')
}
const detailed = tapes.mes8.map((b) => b.slice(0, 5) as number[])
const rising = Array.from({ length: 25 }, (_, i) => [i + 1, i + 2, i, i + 1, i === 0 ? 0 : 1])
const key = ({ kind, start, confirmed, direction, low, high }: CandleMarker) => [kind, start, confirmed, direction, low, high]

describe('Q historical candle review', () => {
  it('accepts quoted TradingView exports, zone offsets, epoch times and additional indicators without exposing their contents', () => {
    const source =
      '\ufeff"time",Open,High,Low,Close,Volume,"Extra, field",Symbol\r\n' +
      ['2026-12-08T08:30:00-06:00', String((t + 300000) / 1000), String(t + 600000)]
        .map((s) => [s, 1, 2, 0, 1, 7, '"ignored, private"', 'personal'].join(','))
        .join('\r\n')
    const report = analyzeCandles(source, { timeZone: 'UTC' })
    expect(report.bars.map((b) => b.time)).toEqual([t, t + 300000, t + 600000])
    expect(report.context).not.toMatch(/ignored|personal|private/)
    expect(report.timeZone).toBe('UTC')
    expect(() => analyzeCandles(source.replace('personal', 'second'))).toThrow(/instrument/)
  })
  it('rejects broken CSV, invalid OHLC, timestamps, volume, zone, duplicates and unclosed quotes', () => {
    const valid = csv(rising.slice(0, 4))
    for (const bad of [
      valid.replace(String(t), '2026-12-08T08:30:00'),
      valid.replace(String(t), '2026-02-30T08:30:00Z'),
      valid.replace(String(t), '2026-12-08T08:30:00+14:01'),
      valid.replace(String(t), '2026-12-08T08:30:00+23:59'),
      valid.replace(String(t), String(t + 300000)),
      valid.replace('open', 'high'),
      valid.replace('1,2,0,1,0', '1,2,0,1,-1'),
      valid.replace('1,2,0,1,0', '1,2,0,3,0'),
      valid.replace('1,2,0,1,0', '1,2,0,,0'),
      valid.replace('1,2,0,1,0', '1,NaN,0,1,0'),
      valid.replace('1,2,0,1,0', '1,2,0,1'),
      valid.replace('1,2,0,1,0', '1,"2"3,0,1,0'),
      valid + '\n"truncated'
    ])
      expect(() => analyzeCandles(bad)).toThrow()
    expect(() => analyzeCandles(valid, { timeZone: 'Nonesuch/XYZ' })).toThrow(/zone/)
    expect(() => analyzeCandles(csv(rising.slice(0, 3)), { excludeLast: true })).toThrow(/three/)
  })
  it('calculates a file VWAP, SMA-seeded EMA and Wilder ATR only after sufficient data', () => {
    const report = analyzeCandles(csv(rising))
    expect(report.bars[0]!.vwap).toBeNull()
    expect(report.bars[3]!.vwap).toBeCloseTo(3)
    expect(report.bars[7]!.ema9).toBeNull()
    expect(report.bars[8]!.ema9).toBeCloseTo(5)
    expect(report.bars[20]!.ema21).toBeCloseTo(11)
    expect(report.bars[21]!.ema21).toBeCloseTo(12)
    expect(report.bars[12]!.atr).toBeNull()
    expect(report.bars.at(-1)!.atr).toBeCloseTo(2)
    expect(analyzeCandles(csv(rising.map((b) => b.slice(0, 4)))).bars.at(-1)?.vwap).toBeNull()
  })
  it('does not let an excluded bar invert the 08:50 gap or change earlier observations', () => {
    const clip = detailed.slice(0, 6)
    const partial = analyzeCandles(csv(clip), { excludeLast: true })
    const closed = analyzeCandles(csv(clip))
    expect(partial.markers).toEqual(analyzeCandles(csv(clip.slice(0, -1))).markers)
    expect(partial.markers).toContainEqual(
      expect.objectContaining({ kind: 'fvg', status: 'active', low: 7264.5, high: 7269, confirmed: 4 })
    )
    expect(closed.markers).toContainEqual(
      expect.objectContaining({ kind: 'ifvg', direction: 'bearish', low: 7264.5, high: 7269, confirmed: 5 })
    )
    expect(closed.markers).toContainEqual(
      expect.objectContaining({ kind: 'break', direction: 'bullish', high: 7264.5, confirmed: 3 })
    )
    const all = analyzeCandles(csv(detailed))
    for (let i = 3; i <= detailed.length; i++) {
      const shorter = analyzeCandles(csv(detailed.slice(0, i)))
      if (i < detailed.length) {
        const forming = analyzeCandles(csv(detailed.slice(0, i + 1)), { excludeLast: true })
        expect(forming.bars).toEqual(shorter.bars)
        expect(forming.markers).toEqual(shorter.markers)
      }
      expect(shorter.markers.map(key)).toEqual(all.markers.filter((m) => m.confirmed < i).map(key))
      expect(shorter.bars).toEqual(all.bars.slice(0, i))
    }
  })
  it('separates touch, inversion, rejection and displacement through a confirmed pivot', () => {
    const gap = analyzeCandles(
      csv([
        [9, 10, 8, 10],
        [10, 13, 10, 13],
        [13, 14, 12, 13],
        [13, 14, 11, 12],
        [12, 13, 11, 12],
        [11, 12, 8, 9]
      ])
    )
    expect(gap.markers.filter((m) => m.kind === 'mitigation' && m.high === 12)).toHaveLength(1)
    expect(gap.markers).toContainEqual(expect.objectContaining({ kind: 'ifvg', low: 10, high: 12, confirmed: 5 }))
    const chart = analyzeCandles(
      csv([
        [10, 11, 9, 10],
        [10, 12, 9, 11],
        [11, 15, 10, 11],
        [11, 12, 8, 11],
        [11, 12, 9, 11],
        [11, 16, 9, 10],
        [10, 18, 10, 18],
        [18, 18, 5, 6]
      ])
    )
    expect(chart.markers).toContainEqual(expect.objectContaining({ kind: 'sweep', start: 2, confirmed: 5 }))
    expect(chart.markers).toContainEqual(expect.objectContaining({ kind: 'rejection', confirmed: 5 }))
    expect(chart.markers).toContainEqual(expect.objectContaining({ kind: 'bos', start: 2, confirmed: 6 }))
    expect(chart.markers).toContainEqual(expect.objectContaining({ kind: 'ob', start: 5, confirmed: 6 }))
    expect(chart.markers).toContainEqual(expect.objectContaining({ kind: 'mss', direction: 'bearish', confirmed: 7 }))
  })
  it('does not mark gaps over missing intervals or equal wick boundaries', () => {
    const rows = [
      [10, 11, 9, 10],
      [11, 14, 11, 14],
      [14, 15, 13, 14],
      [14, 17, 14, 17],
      [18, 19, 17, 18]
    ]
    const checked = analyzeCandles(
      csv(
        rows,
        [0, 1, 10, 11, 12].map((i) => String(t + i * 300000))
      )
    )
    expect(checked.markers.filter((m) => m.kind === 'fvg').map((m) => m.confirmed)).toEqual([4])
    expect(checked.notices.join(' ')).toContain('spacing')
    expect(
      analyzeCandles(
        csv([
          [9, 10, 8, 10],
          [10, 11, 9, 11],
          [11, 12, 10, 11]
        ])
      ).markers.some((m) => m.kind === 'fvg')
    ).toBe(false)
  })
})
