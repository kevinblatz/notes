/**
 * The chart window's pure parts (src/renderer/src/trades/chart/): an entry as a mark and its
 * words, where tags go, what a view shows, the reader's hints, a fit set by hand, and the words
 * under a chart. The trades and the chart here are made up.
 */
import { describe, expect, it } from 'vitest'
import { tOf, tradeBoxes, viewOf, xOf, type ChartFit, type TradeMark } from '@shared/trades/chart'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { momentsOf } from '@shared/trades/import/entry'
import type { Entry, EntryData, Shot } from '@shared/trades/types'
import { handFitOf, readMoment, readPrice } from '../../../src/renderer/src/trades/chart/handScales'
import { dayChartRecordFor } from '../../../src/renderer/src/trades/chart/dayRecord'
import { fillsOf, fingerprint, offsetsFor, refusalWords, withFit } from '../../../src/renderer/src/trades/chart/hints'
import { anyOverlap, placeTags, type TagSpec } from '../../../src/renderer/src/trades/chart/layout'
import { drawable, markOf, stopPriceOf, textsOf } from '../../../src/renderer/src/trades/chart/marks'
import { chartsHolding, coverage, cropOf, entryCut, heldBox, missingLines, tradesWord } from '../../../src/renderer/src/trades/chart/scene'
import { chartTime, clockName, fitLine } from '../../../src/renderer/src/trades/chart/words'
import { getTrades, splitDayRecords, type TradesState } from '../../../src/renderer/src/trades/store'

const MIN = 60_000
const at = (hm: string): number => Date.parse(`2026-12-01T${hm}:00Z`)
const ZONE = 'America/Chicago'

/** A 1-minute chart, Chicago's clock: 15:30 UTC (9:30) at x 766.5, 10 px a minute; 7,200.00 at y 98.5, 10 px a point. */
const fit: ChartFit = {
  v: 1,
  plot: { x0: 14, y0: 36, x1: 1718, y1: 815 },
  price: { y0: 98.5, p0: 720000, y1: 778.5, p1: 713200 },
  time: { x0: 766.5, t0: at('15:30'), x1: 1366.5, t1: at('16:30') },
  barMs: MIN,
  offsetMin: -360,
  by: 'auto'
}
const picture = { width: 1920, height: 1080 }

function data(patch: Partial<EntryData> = {}): EntryData {
  return {
    draft: false,
    kind: 'trade',
    missed: false,
    day: '2026-12-01',
    loggedAt: 0,
    entryMin: null,
    exitMin: null,
    windowStartMin: null,
    windowEndMin: null,
    instrument: 'MES',
    direction: 'long',
    bias: null,
    session: null,
    setup: null,
    timeframes: [],
    confluences: [],
    entryPrice: 717150,
    stopPrice: null,
    targetPrice: null,
    exitPrice: 718500,
    stopDistance: null,
    resultPoints: null,
    outcome: null,
    r: null,
    riskCents: null,
    contracts: 6,
    legs: [],
    tradeCountMin: null,
    tradeCountMax: null,
    winners: null,
    losers: null,
    breakevens: null,
    rules: [],
    mistakes: [],
    states: [],
    rawText: '',
    writeUp: null,
    shots: [],
    noteIds: [],
    review: { lookedAt: null, takeAgain: null, model: false, lesson: '' },
    reader: { applied: [], dismissed: [], spans: {} },
    origins: {},
    imported: { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [{ account: 'a', key: 'k' }], tIn: at('15:36') + 20_000, tOut: at('15:47') + 5_000 },
    ...patch
  }
}
const entry = (id: string, patch: Partial<EntryData> = {}): Entry => ({ id, createdAt: 0, updatedAt: 0, data: data(patch) }) as Entry

describe('an entry as a mark', () => {
  it('takes the file’s moments and the four prices; a stop distance becomes a stop on the losing side', () => {
    const mark = markOf(entry('a', { stopDistance: 2050 }), ZONE)!
    expect(mark).toEqual({ id: 'a', direction: 'long', tIn: at('15:36') + 20_000, tOut: at('15:47') + 5_000, entry: 717150, exit: 718500, stop: 717150 - 2050, target: null })
    expect(stopPriceOf({ entryPrice: 717150, stopPrice: null, stopDistance: 1000, direction: 'short' })).toBe(718150)
    // A typed stop price wins over a distance.
    expect(stopPriceOf({ entryPrice: 717150, stopPrice: 715100, stopDistance: 1000, direction: 'long' })).toBe(715100)
    // A distance without a side says nothing.
    expect(stopPriceOf({ entryPrice: 717150, stopPrice: null, stopDistance: 1000, direction: null })).toBeNull()
  })

  it('has none for a run, a missed trade, an entry without an In price or without an In moment', () => {
    expect(markOf(entry('r', { kind: 'run' }), ZONE)).toBeNull()
    expect(markOf(entry('m', { missed: true }), ZONE)).toBeNull()
    expect(markOf(entry('p', { entryPrice: null }), ZONE)).toBeNull()
    expect(markOf(entry('t', { imported: null, entryMin: null }), ZONE)).toBeNull()
    expect(drawable(data({ draft: true }))).toBe(false)
  })

  it('draws no trade he only typed: no file gave its moments, so it is no fill, and its typed time reads on the journal’s clock', () => {
    // Said only (math.ts `isSaidOnly`): only a broker or copier import makes a trade, so none is drawn.
    const typed = entry('w', { imported: null, entryMin: 9 * 60 + 36, exitMin: 9 * 60 + 47 })
    expect(drawable(typed.data)).toBe(false)
    expect(markOf(typed, ZONE)).toBeNull()
    // The moments it will be placed at are the journal's clock all the same, as the import reads them.
    expect(momentsOf(typed.data, ZONE)).toEqual({ tIn: at('15:36'), tOut: at('15:47') })
  })

  it('words its tags with two decimals, the journal’s times, the money and R; the before-name says nothing of the result', () => {
    const config = defaultJournalConfig(ZONE, at('12:00'))
    const leg = (netCents: number | null): EntryData['legs'][number] => ({ id: 'l', accountId: null, unnamed: { count: 1, kind: null, firm: null }, contracts: null, instrument: null, status: 'taken', netCents, netFrom: netCents === null ? null : 'typed', feesCents: null })
    const e = entry('a', { entryMin: 9 * 60 + 36, exitMin: 9 * 60 + 47, stopPrice: 715100, targetPrice: 719675, legs: [leg(40500)] })
    const texts = textsOf(e, 3, { config, scope: { type: 'all' }, account: null })
    expect(texts.side).toBe('Long 6 MES')
    expect(texts.inText).toBe('In 7171.50 · 9:36')
    // 13.5 points up on 6 MES at $5 a point is $405; 13.5 of the 20.5 points risked is 0.66R.
    expect(texts.outText).toBe('Out 7185.00 · 9:47 · +$405 · +0.66R')
    expect(texts.stopText).toBe('Stop 7151.00')
    expect(texts.targetText).toBe('Target 7196.75')
    expect(texts.tone).toBe('gain')
    expect(texts.nameBefore).toBe('Trade 3 · Long 6 MES at 9:36')
    expect(texts.name).toBe('Trade 3 · Long 6 MES at 9:36 · +$405 · +0.66R')
    expect(texts.nameBefore).not.toMatch(/\$|R\b|7185/)
    // The money he typed is what the points and the size make: the same words with no money typed say the same.
    const worked = textsOf(entry('a', { entryMin: 9 * 60 + 36, exitMin: 9 * 60 + 47, stopPrice: 715100, targetPrice: 719675, legs: [leg(null)] }), 3, { config, scope: { type: 'all' }, account: null })
    expect(worked.outText).toBe(texts.outText)
  })
})

describe('where the tags go', () => {
  const bounds = { x: 0, y: 0, width: 600, height: 300 }
  const tag = (key: string, y: number, prefer: 'left' | 'right', patch: Partial<TagSpec> = {}): TagSpec => ({ key, y, prefer, x0: 200, x1: 320, width: 120, height: 20, ...patch })

  it('beside the box at its line, on the side it prefers', () => {
    const [inTag, out] = placeTags([tag('in', 150, 'left'), tag('out', 100, 'right')], bounds, 6)
    expect(inTag).toMatchObject({ side: 'left', x: 200 - 6 - 120, y: 140 })
    expect(out).toMatchObject({ side: 'right', x: 326, y: 90 })
  })

  it('on the other side when there is no room, and inside the view when neither side has it', () => {
    const [a] = placeTags([tag('a', 150, 'right', { x0: 400, x1: 560 })], bounds, 6)
    expect(a!.side).toBe('left')
    const [b] = placeTags([tag('b', 150, 'right', { x0: 60, x1: 540 })], bounds, 6)
    expect(b!.side).toBe('inside')
    expect(b!.x + b!.width).toBeLessThanOrEqual(600)
    expect(b!.x).toBeGreaterThanOrEqual(0)
  })

  it('moves tags apart so none covers another and none leaves the view, whatever their lines', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let r = seed
      const rand = (): number => ((r = (r * 16807) % 2147483647) / 2147483647)
      const tags = ['in', 'out', 'stop', 'target'].map((key, index) => tag(key, rand() * 300, index === 0 ? 'left' : 'right', { width: 80 + rand() * 60 }))
      const placed = placeTags(tags, bounds, 6)
      expect(anyOverlap(placed), `seed ${seed}`).toBe(false)
      for (const each of placed) {
        expect(each.y).toBeGreaterThanOrEqual(0)
        expect(each.y + each.height).toBeLessThanOrEqual(300 + 1e-9)
      }
    }
  })
})

describe('what a view shows', () => {
  const mark: TradeMark = { id: 'a', direction: 'long', tIn: at('15:36') + 20_000, tOut: at('15:47'), entry: 717150, exit: 718500, stop: 715100, target: 719675 }
  const box = tradeBoxes(fit, [mark])[0]!

  it('a trade the chart holds has a box; one before it, after it or off its prices has none, and is named', () => {
    expect(heldBox(fit, mark)).toEqual(box)
    const early = { ...mark, id: 'b', tIn: tOf(fit, fit.plot.x0) - 10 * MIN }
    const late = { ...mark, id: 'c', tIn: tOf(fit, fit.plot.x1) + 10 * MIN }
    const high = { ...mark, id: 'd', entry: 738000 }
    expect(heldBox(fit, early)).toBeNull()
    const cover = coverage(fit, [
      { mark: early, number: 1 },
      { mark: { ...early, id: 'e' }, number: 2 },
      { mark, number: 3 },
      { mark: high, number: 4 },
      { mark: late, number: 5 }
    ])
    expect(cover).toEqual({ held: ['a'], before: [1, 2], after: [5], outside: [4] })
    expect(missingLines(cover)).toEqual(['Trades 1 and 2 are before this chart starts', 'Trade 5 is after this chart ends', 'Trade 4 is outside its prices'])
    expect(tradesWord([3, 1, 2])).toBe('Trades 1 to 3')
    expect(tradesWord([1, 4, 6])).toBe('Trades 1, 4 and 6')
  })

  it('the trade view is viewOf; the before view ends at the entry candle’s right edge and is as wide as it can be left of it', () => {
    expect(cropOf(fit, mark, box, picture, 16 / 10, 'trade')).toEqual(viewOf(fit, box, picture, 16 / 10))
    const before = cropOf(fit, mark, box, picture, 16 / 10, 'before')
    const cut = entryCut(fit, mark)
    expect(cut).toBeCloseTo(xOf(fit, mark.tIn) + 5, 6)
    expect(before.x + before.width).toBeCloseTo(cut, 6)
    expect(before.x).toBeGreaterThanOrEqual(fit.plot.x0)
    // Its height does not depend on how the trade went.
    const other = cropOf(fit, { ...mark, exit: 738000, tOut: at('16:20') }, tradeBoxes(fit, [{ ...mark, exit: 738000, tOut: at('16:20') }])[0]!, picture, 16 / 10, 'before')
    expect(other).toEqual(before)
  })

  it('a trade goes with the chart pictures that hold it, the finest candles first', () => {
    const five: ChartFit = { ...fit, barMs: 5 * MIN, time: { ...fit.time, x1: fit.time.x0 + 120 } }
    const shot = (id: string, chart: ChartFit | undefined, role: Shot['role'] = 'chart'): Shot => ({ id, attachmentId: id, role, caption: '', width: 1920, height: 1080, ...(chart ? { chart } : {}) })
    const shots = [shot('five', five), shot('none', undefined), shot('one', fit), shot('morning', fit, 'morning')]
    expect(chartsHolding(shots, mark).map((each) => each.id)).toEqual(['one', 'five'])
    expect(chartsHolding(shots, { ...mark, entry: 900000 })).toEqual([])
  })

  it('Eval | Funded: a trade is drawn on its own calendar’s chart of that date; with none there that holds it, on the other calendar’s', () => {
    const chart = (id: string, held: ChartFit | undefined): Shot => ({ id, attachmentId: id, role: 'chart', caption: '', width: 1920, height: 1080, ...(held ? { chart: held } : {}) })
    const page = (id: string, shots: Shot[], book?: 'funded'): Entry => ({ id, revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null, data: { ...data({ kind: 'day', shots }), ...(book ? { book } : {}) } })
    const state = (...pages: Entry[]): TradesState => ({ ...getTrades(), config: defaultJournalConfig(ZONE), ...splitDayRecords(pages) })
    const imported: EntryData['imported'] = { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [], tIn: mark.tIn, tOut: mark.tOut }
    const inEval = entry('a', { imported })
    const inFunded: Entry = { ...inEval, data: { ...inEval.data, book: 'funded' } }
    const elsewhere: ChartFit = { ...fit, price: { ...fit.price, p0: 900000, p1: 893200 } }
    const evalPage = page('page-eval', [chart('read', fit)])
    const asked = (trade: Entry, ...pages: Entry[]): string | null => dayChartRecordFor(trade, state(...pages))?.id ?? null
    // Moved to Funded, with no Funded page of that date, one with no picture, one whose chart does not hold it.
    expect(asked(inEval, evalPage)).toBe('page-eval')
    expect(asked(inFunded, evalPage)).toBe('page-eval')
    expect(asked(inFunded, evalPage, page('page-funded', [], 'funded'))).toBe('page-eval')
    expect(asked(inFunded, evalPage, page('page-funded', [chart('other', elsewhere)], 'funded'))).toBe('page-eval')
    // Its own calendar's chart comes first, whichever is finer.
    expect(asked(inFunded, evalPage, page('page-funded', [chart('own', { ...fit, barMs: 5 * MIN })], 'funded'))).toBe('page-funded')
    // No chart holds it: its own page's pictures, or the other page's when only that one has a chart.
    expect(asked(inFunded, page('page-eval', [chart('unread', undefined)]), page('page-funded', [chart('unread-too', undefined)], 'funded'))).toBe('page-funded')
    expect(asked(inFunded, page('page-eval', [chart('unread', undefined)]))).toBe('page-eval')
    expect(asked(inFunded, page('page-eval', []), page('page-funded', [], 'funded'))).toBe('page-funded')
    expect(asked(inFunded)).toBeNull()
  })
})

describe('the reader’s hints', () => {
  it('every fill of the day’s trades in time order; runs and missed trades give none', () => {
    const fills = fillsOf([entry('a'), entry('b', { kind: 'run' }), entry('c', { missed: true }), entry('d', { exitPrice: null, imported: { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [], tIn: at('15:00'), tOut: null } })], ZONE)
    expect(fills).toEqual([
      { t: at('15:00'), price: 717150 },
      { t: at('15:36') + 20_000, price: 717150 },
      { t: at('15:47') + 5_000, price: 718500 }
    ])
  })

  it('the clocks: the ones that worked first, then the journal’s, Chicago’s, New York’s and UTC, never twice', () => {
    const offsets = offsetsFor('2026-12-01', 'America/New_York', [-360, 60])
    expect(offsets.slice(0, 3)).toEqual([-360, 60, -300])
    expect(offsets).toContain(0)
    expect(new Set(offsets).size).toBe(offsets.length)
    // Summer: Chicago is UTC-5.
    expect(offsetsFor('2026-07-01', ZONE, [])[0]).toBe(-300)
  })

  it('a refusal is kept for the fills it was read with: other fills, another key', () => {
    const a = fingerprint({ date: '2026-12-01', fills: [{ t: 1, price: 2 }] })
    expect(fingerprint({ date: '2026-12-01', fills: [{ t: 1, price: 2 }] })).toBe(a)
    expect(fingerprint({ date: '2026-12-01', fills: [{ t: 1, price: 3 }] })).not.toBe(a)
    expect(fingerprint({ date: '2026-12-02', fills: [{ t: 1, price: 2 }] })).not.toBe(a)
  })

  it('a fit goes on its picture only, and comes off it', () => {
    const day = data({ kind: 'day', shots: [{ id: 's', attachmentId: 'x', role: 'chart', caption: '', width: 1, height: 1 }, { id: 't', attachmentId: 'y', role: 'morning', caption: '', width: 1, height: 1 }] })
    const set = withFit(day, 's', fit)
    expect(set.shots[0]!.chart).toEqual(fit)
    expect(set.shots[1]).toBe(day.shots[1])
    expect(withFit(set, 's', null).shots[0]).not.toHaveProperty('chart')
    expect(withFit(day, 'nothing', fit)).toBe(day)
    expect(withFit(day, 's', null)).toBe(day)
  })

  it('each refusal has one calm line', () => {
    expect(refusalWords('no-price-scale')).toMatch(/^I could not find this chart’s price scale/)
    expect(refusalWords('prices-do-not-fit', { price: { labels: 9, step: 200, low: 2140000, high: 2170000 } })).toBe('Your trades are not on this chart: its prices run from 21,400 to 21,700.')
    for (const refusal of ['no-time-scale', 'times-do-not-fit', 'not-sure'] as const) expect(refusalWords(refusal).length).toBeGreaterThan(20)
  })
})

describe('the scales set by hand', () => {
  const lines = { y: [98.5, 778.5] as [number, number], x: [766.5, 1366.5] as [number, number] }

  it('reads prices and times as typed, on the chosen clock', () => {
    expect(readPrice('7,171.5')).toBe(717150)
    expect(readPrice('7171')).toBe(717100)
    expect(readPrice('73a1')).toBeNull()
    expect(readMoment('930', '2026-12-01', -360)).toBe(at('15:30'))
    expect(readMoment('9:30', '2026-12-01', 0)).toBe(at('09:30'))
    expect(readMoment('25:00', '2026-12-01', 0)).toBeNull()
  })

  it('makes the same fit as the reader’s two points, by hand, with no candles', () => {
    const made = handFitOf(fit.plot, lines, { prices: ['7200', '7132'], times: ['9:30', '10:30'] }, '2026-12-01', -360)!
    expect(made).toEqual({ ...fit, barMs: null, by: 'hand' })
  })

  it('makes nothing while a value is missing, or when a higher price sits lower or a later time further left', () => {
    expect(handFitOf(fit.plot, lines, { prices: ['7200', ''], times: ['9:30', '10:30'] }, '2026-12-01', -360)).toBeNull()
    expect(handFitOf(fit.plot, lines, { prices: ['7132', '7200'], times: ['9:30', '10:30'] }, '2026-12-01', -360)).toBeNull()
    expect(handFitOf(fit.plot, lines, { prices: ['7200', '7132'], times: ['10:30', '9:30'] }, '2026-12-01', -360)).toBeNull()
  })
})

describe('the words under a chart', () => {
  it('names the clock and the times on it, and the range it shows', () => {
    expect(clockName(-360)).toBe('UTC−6')
    expect(clockName(330)).toBe('UTC+5:30')
    expect(clockName(0)).toBe('UTC')
    expect(chartTime(at('15:30'), -360)).toBe('9:30')
    expect(chartTime(at('00:30'), -360)).toBe('18:30')
    expect(fitLine(fit)).toMatch(/^7,1\d\d to 7,2\d\d · \d+:\d\d to \d+:\d\d · chart clock UTC−6$/)
  })
})
