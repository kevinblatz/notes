import { fieldwork } from '../../src/renderer/src/q/learn/fieldwork'
import { sources, path, tv, instruments, replayHelp } from '../../src/renderer/src/q/learn/sources'
import { describe, expect, it } from 'vitest'
import { findLesson, lessons, searchLessons, tracks } from '../../src/renderer/src/q/learn/catalog'
import { profile, recording, tapeKeys, clock } from '../../src/renderer/src/q/learn/cases'
import { tapes } from '../../src/renderer/src/q/learn/recordings'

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
  it('preserves historical CSV bar bounds', () => {
    for (const key of tapeKeys) {
      const { bars, spot, start } = recording(key)
      expect(clock(start + bars.length * 5)).toMatch(/^\d\d:00$/)
      for (const [o, h, l, c, v, d, rows] of bars) {
        expect(l).toBeLessThanOrEqual(Math.min(o, c))
        expect(h).toBeGreaterThanOrEqual(Math.max(o, c))
        expect(v).toBeGreaterThan(0)
        if (!spot) {
          expect(d).toBeUndefined()
          expect(rows).toBeUndefined()
          continue
        }
        expect(Math.abs(d!)).toBeLessThanOrEqual(v)
        expect(rows!.reduce((n, [, q]) => n + q, 0)).toBeCloseTo(v, 7)
        expect(rows!.reduce((n, [, q, buy]) => n + 2 * buy - q, 0)).toBeCloseTo(d!, 7)
        expect(new Set(rows!.map(([p]) => p)).size).toBe(rows!.length)
      }
    }
    expect(profile(tapes.mes10)).toEqual([])
  })
  it('recomputes the two historical profile exercises directly from executed volume', () => {
    const early = profile(tapes.btc8)
    expect(early.filter((r) => r.visits === Math.max(...early.map((s) => s.visits))).map((r) => r.price)).toEqual([
      64750, 64800, 64850
    ])
    expect(early.sort((a, b) => b.volume - a.volume)[0]?.price).toBe(65150)
    expect(profile(tapes.btc13).sort((a, b) => b.volume - a.volume)[0]?.price).toBe(65500)
    expect(tapes.btc13.reduce((sum, b) => sum + b[5]!, 0)).toBeCloseTo(350.98, 2)
    expect(tapes.btc13.at(-1)![3]).toBeLessThan(65250.36)
    expect(tapes.btc8.slice(2, 6).every((b) => b[2] > 64300)).toBe(true)
  })
  it('keeps the MES challenge answers consistent with the source data', () => {
    expect(tapes.mes8[4]![2] - tapes.mes8[2]![1]).toBe(4.5)
    expect(tapes.mes8[5]![3]).toBeLessThan(7264.5)
    expect(tapes.mes9[14]![2]).toBeGreaterThan(7267)
    expect(tapes.mes9.at(-1)![2]).toBe(7266.75)
    expect(tapes.mes10[2]![1]).toBeGreaterThan(tapes.mes10[1]![1])
    expect(tapes.mes10[2]![3]).toBeLessThan(tapes.mes10[1]![1])
    const high = Math.max(...tapes.mes11.slice(0, 12).map((b) => b[1]))
    expect(tapes.mes11[12]![3]).toBeGreaterThan(high)
    expect(tapes.mes11[13]![3]).toBeGreaterThan(high)
    expect(tapes.mes11[13]![2]).toBeLessThan(high)
  })
})
