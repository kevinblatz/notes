import { describe, it, expect } from 'vitest'
import {
  ct,
  calendarSpan,
  frames,
  levels,
  linkedSession,
  minute,
  pickSession,
  recentRanges,
  rollup,
  structure,
  timeline,
  type Bar
} from '../../src/renderer/src/q/machine/timeline'
import {
  evaluate,
  evaluationProblem,
  positionProblem,
  summarize,
  type Attempt,
  type Bias,
  type Position
} from '../../src/renderer/src/q/machine/grade'
import { parseTape, profileReader } from '../../src/renderer/src/q/machine/tape'
import { practiceBars } from '../../src/renderer/src/q/research/series'

const base = Date.parse('2026-04-07T13:30:00Z')
const make = (i: number, close = 100, high = close + 1, low = close - 1, open = close): Bar => ({
  time: base + minute * i,
  open,
  close,
  high,
  low,
  volume: 10
})
const rows = (n: number) => Array.from({ length: n }, (_, i) => make(i))
// Made-up practice days (learn/practice.ts), not market data.
const practice = practiceBars()
const mes = timeline(practice.bars, practice.intervalMs)

describe('Time Machine chronology', () => {
  it('offers four made-up practice days with prior days and a 09:00 CT cutoff', () => {
    expect(mes.sessions).toHaveLength(4)
    for (const s of mes.sessions) {
      expect(s.last - s.first + 1).toBe(18)
      expect(ct(mes.bars[s.start]!.time + mes.step)).toBe('09:00')
      const prefix = rollup(mes, s, s.start, mes.step)
      expect(prefix.filter((b) => b.session)).toHaveLength(6)
      expect(prefix.filter((b) => !b.session)).toHaveLength(s.first)
      expect(prefix.at(-1)?.time).toBe(mes.bars[s.start]!.time)
    }
    const [a, b, c, d] = mes.sessions
    expect(pickSession(mes.sessions, [], undefined, 0)).toEqual(b)
    expect(pickSession(mes.sessions, [b!.day, c!.day], d!.day, 0)).toEqual(a)
    expect(
      pickSession(
        mes.sessions,
        mes.sessions.map((s) => s.day),
        d!.day,
        0.999
      )
    ).not.toEqual(d)
    expect(() => pickSession([], [], undefined)).toThrow()
  })
  it('takes DST offsets, repeated hours and 17:00 CT rollover from the Chicago clock', () => {
    const stamps = [
      '2026-03-08T07:59Z',
      '2026-03-08T08:00Z',
      '2026-03-08T21:59Z',
      '2026-03-08T22:00Z',
      '2026-03-08T22:01Z',
      '2026-03-09T05:01Z',
      '2026-11-01T06:59Z',
      '2026-11-01T07:00Z',
      '2026-11-01T07:30Z'
    ]
    const t = timeline(
      stamps.map((s) => ({ ...make(0), time: Date.parse(s) })),
      minute
    )
    expect(t.minutes).toEqual([119, 180, 1019, 1020, 1021, 1, 119, 60, 90])
    expect(t.ends.map((end, i) => (end - t.starts[i]!) / 3600000)).toEqual([23, 24, 25])
    for (const s of t.sessions) {
      const daily = rollup(t, s, s.last, 1440 * minute)
      expect(daily.at(-1)!.count).toBe(3)
      expect(ct(daily.at(-1)!.time)).toBe('17:00')
    }
    expect(t.sessions.map((s) => s.day)).toEqual(['2026-03-08', '2026-03-09', '2026-11-01'])
  })
  it('defaults a longer file to the last closed candle by 08:25 CT', () => {
    const t = timeline(
      rows(90).map((_, i) => make(i - 30)),
      minute
    )
    expect(ct(t.bars[t.sessions[0]!.start]!.time + minute)).toBe('08:25')
  })
  it('hides the linked fill candle and refuses different dates, first bars, or missing intervals', () => {
    const t = timeline(
      rows(60).filter((_, i) => i !== 40),
      minute
    )
    const at = base + 35 * minute + 36000
    const s = linkedSession(t, at)!
    expect(t.bars[s.start]!.time + minute).toBe(base + 15 * minute)
    expect(linkedSession(t, base)).toBeNull()
    expect(linkedSession(t, base + 40 * minute + 1000)).toBeNull()
    expect(linkedSession(t, base + 60 * minute)).toBeNull()
    expect(linkedSession(t, base + 86400000)).toBeNull()
  })
  it('rejects overlaps, fractional seconds and incompatible aggregation', () => {
    expect(() => timeline([make(1), make(1)], minute)).toThrow()
    expect(() => timeline([make(0.005)], minute)).toThrow()
    expect(() => timeline(rows(3), 86400000)).toThrow()
    expect(frames(mes)).toEqual([5, 10, 15, 30, 60, 120, 240, 1440].map((n) => n * minute))
    const t = timeline([make(0), make(2), make(4)], 2 * minute)
    expect(frames(t)).not.toContain(3 * minute)
    expect(() => rollup(t, t.sessions[0]!, 2, 3 * minute)).toThrow()
    expect(() => rollup(t, t.sessions[0]!, 3, 2 * minute)).toThrow()
  })
  it('does not use unrevealed prices or volume at any resolution', () => {
    const bars = rows(30)
    bars[5] = make(5, 105)
    bars[6] = { ...make(6, 106), volume: 20 }
    const original = timeline(bars, minute)
    const changed = timeline(
      bars.map((b, i) => (i <= 6 ? b : { ...make(i, 50000), volume: 500000 })),
      minute
    )
    for (const ms of frames(original)) {
      const prefix = rollup(original, original.sessions[0]!, 6, ms)
      expect(prefix).toEqual(rollup(changed, changed.sessions[0]!, 6, ms))
      expect(prefix.at(-1)!.vwap).toBeCloseTo((500 + 105 + 212) / 8)
    }
    const current = rollup(original, original.sessions[0]!, 6, 5 * minute).at(-1)!
    expect(current).toMatchObject({
      time: base + 5 * minute,
      open: 105,
      close: 106,
      high: 107,
      low: 104,
      volume: 30,
      partial: true
    })
    expect(rollup(original, original.sessions[0]!, 9, 5 * minute).at(-1)?.partial).toBe(false)
    expect(recentRanges(original, original.sessions[0]!, 6)).toEqual(recentRanges(changed, changed.sessions[0]!, 6))
    expect(levels(original, original.sessions[0]!, 6)).toEqual(levels(changed, changed.sessions[0]!, 6))
  })
  it('anchors higher intervals to 17:00 CT and identifies partial source coverage without lookahead', () => {
    const s = mes.sessions.at(-1)!
    const ranges = recentRanges(mes, s, s.start)
    expect(ranges.map((r) => r.count)).toEqual([6, 18, 18, 18])
    expect(ct(ranges[0]!.last + mes.step)).toBe('09:00')
    const daily = rollup(mes, s, s.start, 1440 * minute)
    expect(daily.map((b) => b.ago)).toEqual([3, 2, 1, 0])
    expect(daily.map((b) => b.count)).toEqual([18, 18, 18, 6])
    const recent = daily.at(-1)!
    expect(recent).toMatchObject({ partial: true, session: true, cashOpen: true })
    expect(ct(recent.from)).toBe('08:30')
    expect(ct(recent.through)).toBe('09:00')
    expect(ct(recent.time)).toBe('17:00')
    const hours = rollup(mes, s, s.start, 240 * minute)
    expect(ct(hours.at(-1)!.time)).toBe('05:00')
    expect(hours.at(-1)!.close).toBe(mes.bars[s.start]!.close)
  })
  it('resets VWAP across sessions and suppresses it when source volume is missing', () => {
    const t = timeline(
      [
        ...rows(3).map((b) => ({ ...b, time: b.time - 86400000, volume: null })),
        make(0, 110),
        { ...make(1), volume: null },
        make(2)
      ],
      minute
    )
    const prefix = rollup(t, t.sessions[1]!, 5, minute)
    expect(prefix.map((b) => b.vwap)).toEqual([null, null, null, 110, null, null])
    expect(rollup(t, t.sessions[1]!, 5, 5 * minute).at(-1)!.volume).toBeNull()
    expect(levels(t, t.sessions[1]!, 3).map((l) => l.name)).toEqual(['Prior H', 'Prior L', 'US open H', 'US open L'])
  })
  it('does not create or extend structure through missing or still-forming bars', () => {
    const t = timeline([make(0), make(1, 103), make(2, 105), make(3, 103), make(5, 120)], minute)
    const chart = rollup(t, t.sessions[0]!, 4, minute)
    const prefix = chart.slice(0, 3)
    expect(structure(prefix, minute).gaps[0]).toMatchObject({ low: 101, high: 104, up: true })
    expect(structure([...prefix.slice(0, 2), { ...prefix[2]!, partial: true }], minute).gaps).toEqual([])
    expect(structure(chart.slice(0, 4), minute).gaps).toEqual([])
    expect(structure(chart, minute).gaps).toEqual([])
  })
  it('distinguishes close-through breaks from wick-only sweeps after a confirmed pivot', () => {
    const bars = [make(0), make(1), make(2, 100, 108), make(3), make(4)]
    for (const [c, label] of [
      [109, 'Break'],
      [104, 'Sweep']
    ] as const) {
      const t = timeline([...bars, make(5, c, 110)], minute)
      expect(structure(rollup(t, t.sessions[0]!, 4, minute), minute).events).toEqual([])
      expect(structure(rollup(t, t.sessions[0]!, 5, minute), minute).events).toEqual([
        { time: base + 5 * minute, label, up: label === 'Break' }
      ])
    }
  })
})

describe('Time Machine call and entry scoring', () => {
  const bias: Bias = { index: 0, target: 105, confidence: 3, thesis: '', trigger: 102 }
  const entry: Position = { index: 0, stop: 98, reason: '' }
  const t = timeline([make(0, 100, 110, 85), make(1, 102), make(2, 103), make(3, 105, 106, 100)], minute)
  it('starts at the decision close, never the wick of the decision candle', () => {
    expect(evaluate(t, bias, entry, 0)).toMatchObject({
      firstHit: null,
      triggerHit: null,
      trade: { exit: 'open', adverse: 0, favorable: 0, r: null }
    })
    expect(evaluate(t, bias, entry, 1)).toMatchObject({ triggerHit: null, trade: { exit: 'open' } })
    expect(evaluate(t, bias, entry, 3)).toMatchObject({
      firstHit: 3,
      triggerHit: 2,
      trade: { exit: 'draw', r: 2.5, followed: false, adverse: 0, favorable: 5 }
    })
    expect(evaluate(t, bias, { ...entry, index: 2 }, 3).trade).toMatchObject({ entry: 103, exit: 'draw', r: 0.4, followed: true })
  })
  it('recognizes early entries independently from correct direction for a short', () => {
    const short = timeline([make(0), make(1, 102), make(2, 98), make(3, 94)], minute)
    const score = evaluate(short, { ...bias, target: 95, trigger: 98 }, { ...entry, stop: 102 }, 3)
    expect(score).toMatchObject({ up: false, firstHit: 3, trade: { exit: 'stop', last: 1, r: -1, adverse: 2, favorable: 0 } })
  })
  it('rejects invalid target, confirmation and stop levels and late entries', () => {
    expect(evaluationProblem(t, { ...bias, target: 100 })).toBeTruthy()
    expect(evaluationProblem(t, { ...bias, trigger: 105 })).toBeTruthy()
    expect(positionProblem(t, bias, { ...entry, stop: 100 })).toBeTruthy()
    expect(positionProblem(t, bias, { ...entry, index: 3 })).toBeTruthy()
    expect(() => evaluate(t, bias, { ...entry, stop: 101 }, 3)).toThrow()
  })
  it('leaves unknowable intrabar order unscored and models stop gaps conservatively', () => {
    for (const [open, exit, r] of [
      [100, 'ambiguous', null],
      [97, 'stop', -1.5],
      [106, 'draw', 2.5]
    ] as const) {
      const source = timeline([make(0), make(1, 101, 109, 94, open), make(2)], minute)
      expect(evaluate(source, bias, entry, 2).trade).toMatchObject({ exit, r })
    }
    const source = timeline([make(0), make(2, 106), make(3)], minute)
    expect(evaluate(source, bias, entry, 2)).toMatchObject({ firstHit: 1, discontinuous: true, trade: { exit: 'gap', r: null } })
  })
  it('counts one first blind call per instrument and session and excludes gaps and journal replays', () => {
    const a: Attempt = {
      id: 'a',
      at: 1,
      day: '2026-04-07',
      blind: true,
      symbol: 'ES',
      start: base,
      call: base,
      up: true,
      target: 105,
      confidence: 3,
      thesis: '',
      hit: true,
      gap: false,
      trade: { time: base, entry: 100, stop: 98, reason: '', adverse: 2, favorable: 0, followed: false, exit: 'stop', r: -1 }
    }
    const later = { ...a, id: 'b', at: 2, trade: undefined }
    const unscored = { ...a, symbol: 'CL', trade: { ...a.trade!, exit: 'ambiguous' as const, r: null, followed: null } }
    expect(
      summarize([
        later,
        a,
        unscored,
        { ...a, symbol: 'NQ', blind: false },
        { ...a, symbol: 'YM', entryId: 'x' },
        { ...a, symbol: 'GC', gap: true }
      ])
    ).toEqual({ calls: 2, hit: 2, resolved: 1, won: 0, early: 1, rules: 1, followed: 0 })
  })
})

describe('Time Machine market prints', () => {
  const text = [
    'timestamp,price,size,aggressor,symbol',
    base + minute + ',100.25,5,buy,MES',
    '"2026-04-07T13:30:00Z",100,2,sell,MES',
    base / 1000 + ',100,2,sell,MES',
    base + 2 * minute + ',100.5,1,,MES'
  ].join('\r\n')
  it('retains duplicate prints and never exposes a print on the next candle boundary', () => {
    const read = profileReader(parseTape(text, 0.25, 'MES'))
    expect(read(base, base)).toBeUndefined()
    expect(read(base, base + minute)).toMatchObject({ count: 2, volume: 4, delta: -4, v: { poc: 100 } })
    expect(read(base, base + minute * 2)).toMatchObject({ count: 3, volume: 9, delta: 1, v: { poc: 100.25 } })
    expect(read(base, base + minute * 3)).toMatchObject({ count: 4, volume: 10, delta: null })
    expect(read(base, base + minute)).toMatchObject({ count: 2, volume: 4, delta: -4 })
    expect(read(base + minute, base + minute * 2)).toMatchObject({ count: 1, volume: 5, delta: 5 })
  })
  it('rejects a mismatched market, incorrect tick size or unzoned clock', () => {
    expect(() => parseTape(text, 0.25, 'NQ')).toThrow(/symbols differ/)
    expect(() => parseTape(text, 0.5, 'MES')).toThrow(/off tick/)
    expect(() => parseTape(text.replace('00Z', '00'), 0.25, 'MES')).toThrow(/timezone/)
  })
})

it('identifies Chicago calendar dates on both sides of overnight session ranges', () => {
  expect(calendarSpan(Date.parse('2026-12-07T23:00Z'), Date.parse('2026-12-08T14:35Z'))).toBe('Dec 7–8')
  expect(calendarSpan(Date.parse('2026-06-30T22:00Z'), Date.parse('2026-07-01T13:35Z'))).toBe('Jun 30–Jul 1')
  expect(calendarSpan(Date.parse('2026-12-10T14:30Z'), Date.parse('2026-12-10T15:05Z'))).toBe('Dec 10')
})
