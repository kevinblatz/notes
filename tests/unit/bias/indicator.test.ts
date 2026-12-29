/**
 * The TradingView indicator (src/shared/map/session-map.pine) and the app measure the same
 * windows: the indicator's defaults are read from its code and held against the app's rules, so
 * one cannot be changed without the other.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DAY_MS, GLOBEX_OPEN_MIN, MINUTE_MS } from '@shared/bias/clock'
import { DEFAULT_RULES } from '@shared/bias/levels'

const code = readFileSync(join(__dirname, '../../../src/shared/map/session-map.pine'), 'utf8').replace(/\r\n/g, '\n')

/** The default of a session input, as minutes after midnight: [start, end]. */
function session(name: string): [number, number] {
  const found = new RegExp(`string ${name}\\s*= input\\.session\\("(\\d\\d)(\\d\\d)-(\\d\\d)(\\d\\d)"`).exec(code)
  if (!found) throw new Error(`no session input named ${name}`)
  const [, h1, m1, h2, m2] = found
  return [Number(h1) * 60 + Number(m1), Number(h2) * 60 + Number(m2)]
}

const constant = (name: string): number => {
  const found = new RegExp(`const int\\s+${name}\\s*=\\s*(\\d+)`).exec(code)
  if (!found) throw new Error(`no constant named ${name}`)
  return Number(found[1])
}

describe('the TradingView indicator', () => {
  it('is Pine version 6 and is named Session Map', () => {
    expect(code.startsWith('//@version=6\nindicator("Session Map"')).toBe(true)
  })

  it('measures the same three windows as the app, in Chicago time', () => {
    expect(session('daySess')).toEqual([DEFAULT_RULES.dayStart, DEFAULT_RULES.dayEnd])
    expect(session('asiaSess')).toEqual([DEFAULT_RULES.asiaStart, DEFAULT_RULES.asiaEnd])
    expect(session('lonSess')).toEqual([DEFAULT_RULES.londonStart, DEFAULT_RULES.londonEnd])
    expect(code).toContain('const string TZ          = "America/Chicago"')
  })

  it('starts the trading day at 5:00 PM, as the app does', () => {
    expect(constant('GLOBEX_OPEN')).toBe(GLOBEX_OPEN_MIN)
    // Adding this to a time moves 5:00 PM onto midnight, so the calendar day is the trading day.
    expect(constant('DAY_SHIFT')).toBe(DAY_MS - GLOBEX_OPEN_MIN * MINUTE_MS)
  })

  it('takes the previous day from the day session unless he chooses the full day', () => {
    expect(code).toContain('input.string("Day session", "from", options = ["Day session", "Full day"]')
    expect(DEFAULT_RULES.fullDay).toBe(false)
  })

  it('puts the words right of the newest candle unless he asks otherwise, and close lines on opposite sides', () => {
    // A negative label position is to the right, in the empty space where no candle prints.
    const found = /int\s+labelBack\s*= input\.int\((-?\d+),/.exec(code)
    expect(Number(found?.[1])).toBeLessThan(0)
    expect(code).toContain('style = labelStyleOf(labelBack < 0, above)')
    for (const index of [0, 1, 2, 3, 4, 5]) expect(code).toContain(`wordsAbove(${index}, levels, near))`)
  })

  it('has no tabs and no line that needs wrapping: Pine reads indentation in fours', () => {
    expect(code).not.toContain('\t')
    for (const line of code.split('\n')) expect((line.length - line.trimStart().length) % 4, line).toBe(0)
  })
})
