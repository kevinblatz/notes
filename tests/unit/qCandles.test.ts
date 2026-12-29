import { describe, expect, it } from 'vitest'
import { analyzeCandles, asOf, barAt, closes, type CandleMarker, type CandleReport } from '../../src/shared/qCandles'
import { lessons, practiceWalk } from '../../src/renderer/src/q/learn/practice'

const t = Date.UTC(2026, 11, 8, 14, 30)
type Row = number[]
function csv(rows: Row[], times = rows.map((_, i) => String(t + i * 300000))) {
  return [
    'time,open,high,low,close' + (rows[0]!.length === 5 ? ',Volume' : ''),
    ...rows.map((b, i) => times[i] + ',' + b.join(','))
  ].join('\n')
}
// Made-up bars (learn/practice.ts): an opening range, a break, a bullish gap and a close back through it.
const detailed = lessons.gap.bars.map((b) => b.slice(0, 5) as number[])
const gapLow = detailed[2]![1]!,
  gapHigh = detailed[4]![2]!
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
    expect(gapHigh).toBeGreaterThan(gapLow)
    expect(partial.markers).toContainEqual(
      expect.objectContaining({ kind: 'fvg', status: 'active', low: gapLow, high: gapHigh, confirmed: 4 })
    )
    expect(closed.markers).toContainEqual(
      expect.objectContaining({ kind: 'ifvg', direction: 'bearish', low: gapLow, high: gapHigh, confirmed: 5 })
    )
    expect(closed.markers).toContainEqual(
      expect.objectContaining({ kind: 'break', direction: 'bullish', high: gapLow, confirmed: 3 })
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
      // As of the same bar, the whole file says exactly what the shorter file says: status, end and words included.
      expect(asOf(all, i - 1)).toEqual(shorter.markers)
      expect(all.events.filter((e) => e.bar < i)).toEqual(shorter.events)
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

// A long made-up walk of one-minute bars with a gap in the clock, so tracking also restarts once.
function walk(seed: number, count: number, gapAt = 260) {
  return practiceWalk(seed, count).map((b, i) => (i >= gapAt ? { ...b, time: b.time + 7 * 60_000 } : b))
}
type Walk = ReturnType<typeof walk>
const sheet = (bars: Walk) =>
  ['time,open,high,low,close,volume', ...bars.map((b) => [b.time, b.open, b.high, b.low, b.close, b.volume].join(','))].join('\n')
const kinds = (r: CandleReport) => new Set(r.markers.map((m) => (m.kind === 'mss' ? m.label.split(' ').at(-1)! : m.kind)))

describe('Q candle observations as of a moment', () => {
  const bars = walk(7, 420)
  const full = analyzeCandles(sheet(bars))
  it('draws every kind it checks, so the cut points below cover each one', () => {
    for (const kind of ['sweep', 'bos', 'MSS', 'CHoCH', 'fvg', 'ifvg', 'ob', 'mitigation', 'rejection', 'break'])
      expect(kinds(full), kind).toContain(kind)
    const changes = new Set(full.events.map((e) => e.change))
    for (const change of ['formed', 'tested', 'invalidated', 'ended']) expect(changes).toContain(change)
    expect(full.notices.join(' ')).toContain('spacing changed 1 time')
    expect(full.events.filter((e) => e.change === 'ended').some((e) => e.bar === 260)).toBe(true)
    expect(full.events.filter((e) => e.change === 'ended').some((e) => e.bar !== 260)).toBe(true)
  })
  it('gives the same reading at every bar whether or not later bars exist', () => {
    for (let cut = 2; cut < bars.length; cut++) {
      const prefix = analyzeCandles(sheet(bars.slice(0, cut + 1)))
      expect(asOf(full, cut), 'bar ' + cut).toEqual(prefix.markers)
      // Append-only: later bars only add events, they never rewrite one.
      expect(full.events.filter((e) => e.bar <= cut)).toEqual(prefix.events)
    }
  })
  it('never lets later bars change an earlier reading, even when they are wildly different', () => {
    for (const cut of [40, 133, 259, 260, 301, 380]) {
      const rewritten = bars.map((b, i) =>
        i <= cut ? b : { ...b, open: 2000, high: 2600, low: 1500, close: i % 2 ? 1600 : 2500, volume: 99999 }
      )
      const other = analyzeCandles(sheet(rewritten))
      expect(asOf(other, cut)).toEqual(asOf(full, cut))
      expect(other.events.filter((e) => e.bar <= cut)).toEqual(full.events.filter((e) => e.bar <= cut))
      expect(other.markers).not.toEqual(full.markers)
    }
  })
  it('shows a zone active until the bar that touched or closed through it, not before', () => {
    const late = full.events.find(
      (e) =>
        e.change === 'invalidated' &&
        full.events.some((t) => t.marker === e.marker && t.change === 'tested' && t.bar < e.bar - 1) &&
        full.markers[e.marker]!.kind === 'fvg'
    )!
    expect(late).toBeDefined()
    const formed = full.events.find((e) => e.marker === late.marker && e.change === 'formed')!
    const touched = full.events.find((e) => e.marker === late.marker && e.change === 'tested')!
    expect(full.markers[late.marker]).toMatchObject({ status: 'invalidated', end: late.bar })
    expect(asOf(full, formed.bar)[late.marker]).toMatchObject({ status: 'active', end: formed.bar })
    expect(asOf(full, touched.bar - 1)[late.marker]).toMatchObject({ status: 'active', end: touched.bar - 1 })
    expect(asOf(full, touched.bar - 1)[late.marker]!.detail).not.toMatch(/overlap|far edge/)
    expect(asOf(full, touched.bar)[late.marker]).toMatchObject({ status: 'tested', end: touched.bar })
    expect(asOf(full, late.bar - 1)[late.marker]).toMatchObject({ status: 'tested', end: late.bar - 1 })
    expect(asOf(full, late.bar - 1)[late.marker]!.detail).not.toMatch(/far edge/)
    expect(asOf(full, late.bar)[late.marker]).toMatchObject({ status: 'invalidated', end: late.bar })
    expect(asOf(full, formed.bar - 1)[late.marker]).toBeUndefined()
    // Past the last bar is the last bar; before the first, nothing is known.
    expect(asOf(full, full.bars.length + 50)).toEqual(full.markers)
    expect(asOf(full, -1)).toEqual([])
  })
  it('stamps each change with the close that revealed it and reads a clock time the same way', () => {
    const known = closes(full.bars)
    for (const e of full.events) expect(e.knownAt).toBe(known[e.bar])
    // A one-minute bar closes a minute after it opens, the bar after the hole in the clock included.
    for (let i = 1; i < full.bars.length; i++) expect(known[i]).toBe(full.bars[i]!.time + 60_000)
    expect(closes(full.bars.slice(0, 261))).toEqual(known.slice(0, 261))
    expect(barAt(full.bars, full.bars[0]!.time)).toBe(-1)
    expect(barAt(full.bars, known[1]! - 1)).toBe(-1)
    expect(barAt(full.bars, known[1]!)).toBe(1)
    let checked = 0
    for (let at = full.bars[0]!.time; at <= known.at(-1)! + 60_000; at += 389_000) {
      const cut = barAt(full.bars, at)
      for (const e of full.events) expect(e.bar <= cut).toBe(e.knownAt <= at)
      if (cut < 2) continue
      // Only the bars that had closed by then, and nothing after them.
      const then = analyzeCandles(sheet(bars.slice(0, cut + 1)))
      expect(barAt(then.bars, at)).toBe(cut)
      expect(asOf(full, cut)).toEqual(asOf(then, barAt(then.bars, at)))
      checked++
    }
    expect(checked).toBeGreaterThan(50)
  })
})

describe('reading a clock time when the bar length changes', () => {
  // A made-up file that turns from 1m to 5m bars at bar 130, as two exports pasted together do, and one
  // that turns from 5m to 1m. A bar has closed once the bar after it has opened, or one length after
  // it opens when the two bars before it set that length.
  const walk = practiceWalk(23, 140)
  const longer = walk.map((b, i) => (i < 130 ? b : { ...b, time: walk[129]!.time + (i - 129) * 300_000 }))
  const shorter = walk.map((b, i) => (i < 130 ? { ...b, time: walk[0]!.time + i * 300_000 } : { ...b, time: walk[0]!.time + 129 * 300_000 + (i - 129) * 60_000 }))
  const truly = (bars: Walk, i: number) => Math.min(bars[i + 1]?.time ?? Infinity, bars[i]!.time + (i < 130 ? (bars === longer ? 60_000 : 300_000) : bars === longer ? 300_000 : 60_000))

  it('never names a 5m bar a minute after it opens', () => {
    const opens = longer[130]!.time
    expect(longer[131]!.time - opens).toBe(300_000)
    expect(barAt(longer, opens + 60_000)).toBe(129)
    expect(barAt(longer, opens + 299_999)).toBe(129)
    expect(barAt(longer, opens + 300_000)).toBe(130)
    // The 1m bar before the change still closes a minute after it opens.
    expect(barAt(longer, longer[129]!.time + 60_000)).toBe(129)
  })

  it('names every bar once it has closed and never before, either way the length changes', () => {
    for (const bars of [longer, shorter]) {
      let checked = 0
      for (let at = bars[0]!.time; at <= bars.at(-1)!.time + 600_000; at += 17_000) {
        const named = barAt(bars, at)
        if (named >= 0) expect(truly(bars, named), 'bar ' + named + ' at ' + at).toBeLessThanOrEqual(at)
        // And no later than that: the last bar that had truly closed by then is the one named.
        let last = -1
        for (let i = 1; i < bars.length; i++) if (truly(bars, i) <= at) last = i
        if (last >= 2) expect(named, 'at ' + at).toBe(last)
        checked++
      }
      expect(checked).toBeGreaterThan(100)
    }
  })
})
