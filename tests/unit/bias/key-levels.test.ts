/**
 * The Key Levels indicator (src/shared/map/key-levels.pine).
 *
 * Its windows are held against the app's rules, like Session Map's. Then its own code is run on
 * made-up half-hour bars (tests/unit/bias/pine.ts) and what it draws is held against the same
 * levels worked out a second way (tests/unit/bias/key-levels-truth.ts): by looking through all
 * the bars for each session, week and month, with none of the script's bookkeeping.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DAY_MS, GLOBEX_OPEN_MIN, MINUTE_MS, ctMinutes, tradeDay, weekdayOfDay } from '@shared/bias/clock'
import { DEFAULT_RULES, inWindow, sessionLevels } from '@shared/bias/levels'
import type { Bar } from '@shared/bias/types'
import { dateWords, drawnAs, expected, madeUp, reference, weekdays, type Found, type Reference } from './key-levels-truth'
import { runPine, type Drawn } from './pine'

const code = readFileSync(join(__dirname, '../../../src/shared/map/key-levels.pine'), 'utf8').replace(/\r\n/g, '\n')

const constant = (name: string): number => {
  const found = new RegExp(`const int\\s+${name}\\s*=\\s*(\\d+)`).exec(code)
  if (!found) throw new Error(`no constant named ${name}`)
  return Number(found[1])
}

/**
 * Holds the corner's two lines against the nearest untaken level each side of price, and says how
 * many of the two are not drawn on the chart.
 */
function checkCorner(drawn: Drawn, ref: Reference, where: string): number {
  const counted = ref.levels.filter((level) => level.group !== 'none' && level.state === 'open')
  const above = counted.filter((level) => level.price > ref.close).sort((a, b) => a.price - b.price)[0]
  const below = counted.filter((level) => level.price < ref.close).sort((a, b) => b.price - a.price)[0]
  const [top, bottom] = drawn.corner
  let undrawn = 0
  if (above) {
    expect(top, where).toMatch(new RegExp(`^Next high: .*${above.name}.*  ${above.price.toFixed(2)}  \\(${(above.price - ref.close).toFixed(2)} away\\)$`))
    if (!drawn.labels.some((label) => label.y === above.price)) undrawn++
  } else expect(top, where).toBe('Next high: none left above price')
  if (below) {
    expect(bottom, where).toMatch(new RegExp(`^Next low: .*${below.name}.*  ${below.price.toFixed(2)}  \\(${(ref.close - below.price).toFixed(2)} away\\)$`))
    if (!drawn.labels.some((label) => label.y === below.price)) undrawn++
  } else expect(bottom, where).toBe('Next low: none left below price')
  return undrawn
}

// Eleven weeks that hold a clock change (1 November 2026), a holiday's short day and two whole months.
const DAYS = weekdays('2026-09-28', '2026-12-11')
const BARS = madeUp(DAYS, 7, ['2026-11-26'])

describe('the Key Levels indicator', () => {
  it('is Pine version 6 and is named Key Levels', () => {
    expect(code.startsWith('//@version=6\nindicator("Key Levels"')).toBe(true)
  })

  it('measures the same three windows as the app and Session Map, in Chicago time', () => {
    expect([constant('DAY_A'), constant('DAY_B')]).toEqual([DEFAULT_RULES.dayStart, DEFAULT_RULES.dayEnd])
    expect([constant('ASIA_A'), constant('ASIA_B')]).toEqual([DEFAULT_RULES.asiaStart, DEFAULT_RULES.asiaEnd])
    expect([constant('LON_A'), constant('LON_B')]).toEqual([DEFAULT_RULES.londonStart, DEFAULT_RULES.londonEnd])
    expect(code).toContain('const string TZ          = "America/Chicago"')
    // Adding this to a time moves 5:00 PM onto midnight, so the calendar day is the trading day.
    expect(constant('DAY_SHIFT')).toBe(DAY_MS - GLOBEX_OPEN_MIN * MINUTE_MS)
    // Every window starts and ends on a half hour, so half-hour bars measure it exactly.
    for (const name of ['DAY_A', 'DAY_B', 'ASIA_A', 'ASIA_B', 'LON_A', 'LON_B']) expect(constant(name) % 30).toBe(0)
  })

  it('has no tabs and no line that needs wrapping: Pine reads indentation in fours', () => {
    expect(code).not.toContain('\t')
    for (const line of code.split('\n')) expect((line.length - line.trimStart().length) % 4, line).toBe(0)
  })

  it('names nothing after a word Pine keeps for itself', () => {
    const taken = ['session', 'second', 'minute', 'hour', 'month', 'year', 'time', 'open', 'high', 'low', 'close', 'volume', 'label', 'line', 'box', 'table', 'color', 'size', 'text', 'position', 'format', 'chart', 'range', 'step', 'timestamp', 'dayofweek', 'dayofmonth']
    const made = [...code.matchAll(/^\s*(?:var\s+)?(?:array<\w+>|int|float|bool|string|color|line|label|box|table|Mark)\s+([A-Za-z_]\w*)\s*=/gm)].map((found) => found[1]!)
    expect(made.length).toBeGreaterThan(100)
    expect(made.filter((name) => taken.includes(name))).toEqual([])
  })

  it('draws, at every stop through three weeks, exactly the levels a search of all the bars finds', () => {
    // Every third bar of the last three weeks, read while the newest bar is still printing.
    const first = BARS.findIndex((bar) => tradeDay(bar.t) === '2026-11-23')
    const stops: number[] = []
    for (let at = first; at < BARS.length; at += 3) stops.push(at)
    const drawn = runPine(code, BARS, { stops, settings: { dateStyle: 'None' } })
    expect(drawn).toHaveLength(stops.length)
    let lines = 0
    stops.forEach((stop, index) => {
      const want = expected(reference(BARS.slice(0, stop + 1), false))
      expect(drawnAs(drawn[index]!), `after bar ${stop}`).toEqual(want)
      lines += want.length
    })
    // The made-up bars do leave levels standing: this is not a run of empty charts.
    expect(lines / stops.length).toBeGreaterThan(6)
  })

  it('draws the same when the newest candle has closed: a session is over at its own end and not before', () => {
    // Every bar of the last three days, each read as if the market had shut right after it.
    const stops = BARS.map((_, at) => at).filter((at) => at >= BARS.length - 46 * 3)
    const drawn = runPine(code, BARS, { stops, closed: true, settings: { dateStyle: 'None' } })
    stops.forEach((stop, index) => {
      const ref = reference(BARS.slice(0, stop + 1), true)
      expect(drawnAs(drawn[index]!), `after bar ${stop}`).toEqual(expected(ref))
      // A session still running is not yet a level to be taken: the corner does not name it.
      checkCorner(drawn[index]!, ref, `after bar ${stop}`)
    })
  })

  it('says nothing of last week or last month until a whole one is in the data', () => {
    // The first four weeks of the bars: the first week and the first month may have started before them.
    const stops: number[] = []
    for (let at = 20; at < 46 * 20; at += 7) stops.push(at)
    const drawn = runPine(code, BARS, { stops, settings: { dateStyle: 'None', nearDays: 10 } })
    const seen = new Set<string>()
    stops.forEach((stop, index) => {
      const ref = reference(BARS.slice(0, stop + 1), false)
      expect(drawnAs(drawn[index]!), `after bar ${stop}`).toEqual(expected(ref, 3, 10))
      const week = Math.floor(stop / (46 * 5))
      for (const label of drawn[index]!.labels) for (const name of label.text.split(' + ')) seen.add(`${week} ${name}`)
    })
    // Week two has no "last week" yet; week three has one, and no two-week or monthly level.
    expect([...seen].filter((entry) => /^[01] (PW|2W|PM)/.test(entry))).toEqual([])
    expect([...seen].some((entry) => /^2 PW[HL]$/.test(entry))).toBe(true)
    expect([...seen].filter((entry) => /^2 (2W|PM)/.test(entry))).toEqual([])
  })

  it('takes "near" from the average range of whole days: a holiday’s short day is left out', () => {
    // The days after the short day of 26 November: a two-week or monthly level that still stands
    // is drawn when it is just inside the distance, and not when it is just outside.
    // These bars climb, so the lows of two weeks ago and of last month are left standing.
    const climbing = madeUp(DAYS, 11, ['2026-11-26'], () => 0.06)
    const first = climbing.findIndex((bar) => tradeDay(bar.t) === '2026-11-27')
    const end = climbing.findIndex((bar) => tradeDay(bar.t) === '2026-12-04')
    let tried = 0
    for (let stop = first; stop < end && tried < 6; stop += 5) {
      const bars = climbing.slice(0, stop + 1)
      const ref = reference(bars, false)
      const far = ref.levels.find((level) => level.group === 'far' && level.state === 'open' && level.price !== ref.close && !ref.levels.some((other) => other !== level && other.price === level.price))
      if (!far) continue
      tried++
      const away = Math.abs(far.price - ref.close) / ref.averageDay
      const [inside] = runPine(code, bars, { settings: { dateStyle: 'None', nearDays: away * 1.002 } })
      expect(inside!.labels.some((label) => label.y === far.price && label.text === far.name), `${far.name} after bar ${stop}`).toBe(true)
      const [outside] = runPine(code, bars, { settings: { dateStyle: 'None', nearDays: away * 0.998 } })
      expect(outside!.labels.some((label) => label.y === far.price), `${far.name} after bar ${stop}`).toBe(false)
    }
    expect(tried).toBeGreaterThan(2)
  })

  it('agrees with the app on today’s six levels and on which of them price has taken', () => {
    const first = BARS.findIndex((bar) => tradeDay(bar.t) === '2026-12-01')
    const stops: number[] = []
    for (let at = first; at < BARS.length; at += 5) stops.push(at)
    const drawn = runPine(code, BARS, { stops, settings: { dateStyle: 'None', showPrev: false, showWeek: false, showFar: false, weekGapCount: 0, dayGapCount: 0 } })
    let compared = 0
    stops.forEach((stop, index) => {
      const set = sessionLevels(BARS.slice(0, stop + 1))!
      const want = new Map<number, string[]>()
      for (const level of set.levels) if (level.takenAt === null) want.set(level.price, [...(want.get(level.price) ?? []), level.label])
      expect(drawnAs(drawn[index]!), `after bar ${stop}`).toEqual([...want].map(([price, names]) => `${price}: ${names.sort().join(' + ')}`).sort())
      compared += set.levels.length
    })
    expect(compared).toBeGreaterThan(300)
  })

  it('keeps today’s levels after they are taken when he asks, and only then', () => {
    const stop = BARS.length - 1
    const set = sessionLevels(BARS)!
    const taken = set.levels.filter((level) => level.takenAt !== null)
    expect(taken.length).toBeGreaterThan(0)
    const only = { dateStyle: 'None', showPrev: false, showWeek: false, showFar: false, weekGapCount: 0, dayGapCount: 0 }
    const [kept] = runPine(code, BARS, { stops: [stop], settings: { ...only, keepTaken: true } })
    expect(kept!.labels).toHaveLength(new Set(set.levels.map((level) => level.price)).size)
    const [plain] = runPine(code, BARS, { stops: [stop], settings: only })
    expect(plain!.labels).toHaveLength(new Set(set.levels.filter((level) => level.takenAt === null).map((level) => level.price)).size)
  })

  it('writes the trading day beside each level, and a level that is two things says both', () => {
    // Ten days of the usual bars, and the first hours of each Monday of bars that climb: there a
    // week tends to end at its high, so Friday's high is last week's high as well.
    const climbing = madeUp(DAYS, 11, [], () => 0.06)
    const mondays = climbing.map((_, at) => at).filter((at) => weekdayOfDay(tradeDay(climbing[at]!.t)) === 1 && ctMinutes(climbing[at]!.t) >= GLOBEX_OPEN_MIN && at > 46 * 15)
    // How much a level matters, and the colour that goes with it: the month's and the two weeks'
    // first, then last week's, then today's, then an earlier day's.
    const weight = (level: Found): number => (level.group === 'far' ? (level.name.startsWith('PM') ? 4 : 3) : level.group === 'week' ? 2 : level.group === 'today' ? 1 : 0)
    const colours = ['#1f5f8b@45', '#2f2d28@45', '#8a4b08@45', '#8a4b08@45', '#8a4b08@45']
    let joined = 0
    let mixed = 0
    const sets: Array<[Bar[], number[]]> = [
      [BARS, BARS.map((_, at) => at).filter((at) => at > BARS.length - 46 * 10 && at % 3 === 0)],
      [climbing, mondays]
    ]
    for (const [bars, stops] of sets) {
      const dated = runPine(code, bars, { stops })
      stops.forEach((stop, index) => {
        const ref = reference(bars.slice(0, stop + 1), false)
        for (const label of dated[index]!.labels) {
          if (/^N[WD]OG /.test(label.text)) continue
          const names = label.text.includes(' + ') ? label.text.split(' + ') : [label.text]
          if (names.length > 1) joined++
          // Each name carries a date, or the last one carries the date they share.
          const shared = / (\d+\/\d+)$/.exec(label.text)?.[1]
          const weights: number[] = []
          for (const part of names) {
            const [, name, own] = /^(.*?)(?: (\d+\/\d+))?$/.exec(part)!
            const found = ref.levels.find((level) => level.name === name && level.price === label.y && level.state !== 'taken')
            expect(found, `${label.text} after bar ${stop}`).toBeDefined()
            expect(own ?? shared, `${label.text} after bar ${stop}`).toBe(dateWords(found!.madeAt))
            weights.push(weight(found!))
          }
          // The one that matters more is named first, and the line takes its colour.
          expect(weights, `${label.text} after bar ${stop}`).toEqual([...weights].sort((a, b) => b - a))
          expect(label.textcolor, `${label.text} after bar ${stop}`).toBe(colours[weights[0]!])
          if (new Set(weights).size > 1) mixed++
        }
      })
    }
    // The made-up bars do put two levels on one price, and two that do not matter the same.
    expect(joined).toBeGreaterThan(0)
    expect(mixed).toBeGreaterThan(0)
  })

  it('calls the session that just ended the previous day once its last candle has closed, through the weekend', () => {
    // Friday 4 December 2026, after the 3:30 PM bar.
    const stop = BARS.findIndex((bar) => tradeDay(bar.t) === '2026-12-07') - 1
    expect(ctMinutes(BARS[stop]!.t)).toBe(930)
    const friday = reference(BARS.slice(0, stop + 1), true).levels.filter((level) => level.group === 'today' && (level.name === 'PDH' || level.name === 'PDL'))
    expect(friday.map((level) => tradeDay(level.madeAt))).toEqual(['2026-12-04', '2026-12-04'])
    const settings = { showPrev: false, showWeek: false, showFar: false, weekGapCount: 0, dayGapCount: 0, keepTaken: true }
    const [shut] = runPine(code, BARS, { stops: [stop], closed: true, settings })
    expect(shut!.labels.filter((label) => /^PD[HL]/.test(label.text)).map((label) => `${label.text} ${label.y}`).sort()).toEqual([`PDH 12/4 ${friday[0]!.price}`, `PDL 12/4 ${friday[1]!.price}`])
    // While that last candle is still printing, the previous day is still Thursday's.
    const [printing] = runPine(code, BARS, { stops: [stop], closed: false, settings })
    expect(printing!.labels.filter((label) => /^PD[HL]/.test(label.text)).map((label) => label.text).sort()).toEqual(['PDH 12/3', 'PDL 12/3'])
    // And the whole chart at the weekend is what a search of the bars finds.
    const [weekend] = runPine(code, BARS, { stops: [stop], closed: true, settings: { dateStyle: 'None' } })
    expect(drawnAs(weekend!)).toEqual(expected(reference(BARS.slice(0, stop + 1), true)))
  })

  it('names the nearest untaken high and low in the corner, also one too far away to be drawn', () => {
    const first = BARS.findIndex((bar) => tradeDay(bar.t) === '2026-11-30')
    const stops: number[] = []
    for (let at = first; at < BARS.length; at += 7) stops.push(at)
    const drawn = runPine(code, BARS, { stops, settings: { dateStyle: 'None' } })
    let far = 0
    stops.forEach((stop, index) => {
      far += checkCorner(drawn[index]!, reference(BARS.slice(0, stop + 1), false), `after bar ${stop}`)
    })
    expect(far).toBeGreaterThan(0)
  })

  it('draws each opening gap as a box from its open with its middle marked, and starts each line where its level was made', () => {
    const stop = BARS.length - 1
    const ref = reference(BARS, false)
    const [drawn] = runPine(code, BARS, { stops: [stop], settings: { weekGapCount: 2, dayGapCount: 2 } })
    const newest = [...ref.gaps].reverse()
    const gaps = [...newest.filter((gap) => gap.ofWeek).slice(0, 2), ...newest.filter((gap) => !gap.ofWeek && gap.openedAt >= ref.weekStart).slice(0, 2)]
    expect(gaps.length).toBeGreaterThanOrEqual(3)
    expect(drawn!.boxes.map((box) => [box.left, box.top, box.bottom]).sort()).toEqual(gaps.map((gap) => [gap.openedAt, gap.top, gap.bottom]).sort())
    for (const gap of gaps) {
      const words = `${gap.ofWeek ? 'NWOG' : 'NDOG'} ${dateWords(gap.openedAt)}`
      expect(drawn!.labels.filter((label) => label.text === words && label.y === (gap.top + gap.bottom) / 2)).toHaveLength(1)
      expect(drawn!.lines.filter((line) => line.style === 'dotted' && line.y1 === (gap.top + gap.bottom) / 2 && line.x1 === gap.openedAt)).toHaveLength(1)
    }
    // A level's line starts at the half hour that made it and runs right, level with itself.
    const levelLines = drawn!.lines.filter((line) => line.style !== 'dotted')
    expect(levelLines.length).toBeGreaterThan(3)
    for (const line of levelLines) {
      expect(line.y1).toBe(line.y2)
      expect(line.extend).toBe('right')
      expect(line.x2).toBe(BARS[stop]!.t)
      const makers = ref.levels.filter((level) => level.price === line.y1 && level.state !== 'taken' && level.group !== 'none')
      expect(makers.length, `a line at ${line.y1}`).toBeGreaterThan(0)
      expect(line.x1).toBe(Math.min(...makers.map((level) => level.madeAt), BARS[stop - 1]!.t))
    }
  })

  it('asks for five months of half hours and no more, and draws from those what it draws from any number of them', () => {
    // TradingView keeps the list of every one of those bars in memory.
    const asked = Number(/request\.security\(syminfo\.tickerid, "30", keyLevels\(\), calc_bars_count = (\d+)\)/.exec(code)?.[1])
    expect(asked).toBe(5000)
    const long = madeUp(weekdays('2026-03-02', '2026-12-11'), 11)
    expect(long.length).toBeGreaterThan(asked + 3000)
    for (const settings of [{}, { lookDays: 10, perSide: 12, weekGapCount: 5, dayGapCount: 5, keepTaken: true }]) {
      const [all] = runPine(code, long, { settings })
      const [some] = runPine(code, long.slice(-asked), { settings })
      expect(drawnAs(all!).length).toBeGreaterThan(3)
      expect(drawnAs(some!)).toEqual(drawnAs(all!))
      expect(some!.corner).toEqual(all!.corner)
      expect(some!.boxes).toEqual(all!.boxes)
    }
  })

  it('says so in the corner when the chart has no overnight bars', () => {
    const dayOnly = BARS.filter((bar) => inWindow(ctMinutes(bar.t), DEFAULT_RULES.dayStart, DEFAULT_RULES.dayEnd))
    const [drawn] = runPine(code, dayOnly)
    expect(drawn!.corner[0]).toBe('No overnight bars here: switch the chart to the electronic (ETH) session')
  })
})
