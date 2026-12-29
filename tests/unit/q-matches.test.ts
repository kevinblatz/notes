import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { momentOf } from '@shared/trades/time'
import type { Entry, EntryData } from '@shared/trades/types'
import type { Findings } from '../../src/renderer/src/q/findings/level'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { pictureShape, pictureSimilarity, validPicture } from '../../src/renderer/src/q/matches/pixels'
import {
  structureAt,
  structuralSimilarity,
  adverseR,
  contextBars,
  type History
} from '../../src/renderer/src/q/matches/structure'
import { references, chooseReference, initialSource, referencePictures } from '../../src/renderer/src/q/matches/references'
import { stamp, localInput, decisionTime, spanLabel } from '../../src/renderer/src/q/matches/context'
import {
  compareSetup,
  extraContext,
  rank,
  savedSetup,
  priorTrades,
  indexMarks,
  describe as describeMatches,
  summary,
  words,
  type Setup,
  type VoiceMark
} from '../../src/renderer/src/q/matches/model'

const now = Date.parse('2026-12-10T21:00Z')
const day = '2026-12-10'
const at = Date.parse(day + 'T15:00Z')
const cfg = defaultJournalConfig('America/New_York', now)
const minute = 60_000
/** A luck gate (q/findings) that finds the same side better whatever the trades; null: never either of them. */
const always =
  (leads: 'a' | 'b' | null): Findings['weigh'] =>
  (a, b, names) => {
    const [first, second] = [a, b].map((ids, i) => ({ name: names[i]!, ids: [...ids], days: 5 }))
    return { id: 'asked', version: 1, level: leads ? 'early' : 'count', own: false, a: first!, b: second!, apart: null, leads, why: leads ? null : 'close', side: null, lost: false, late: false, seen: null, newer: null }
  }
/**
 * A trade his copier's file brought, at its own minutes on the journal's clock, in its market's
 * December contract: only an import makes a trade (math.ts `isSaidOnly`), so Q compares it. A setup
 * he did not take, an entry with no time of its own and a patch that names `imported` have no such mark.
 */
function entry(id: string, start: number, extra: Partial<EntryData> = {}): Entry {
  const data: EntryData = {
    ...newEntryData(now, cfg),
    draft: false,
    day,
    entryMin: start,
    exitMin: start + 2,
    instrument: 'MES',
    direction: 'long',
    r: 100,
    outcome: 'win',
    ...extra
  }
  if (!('imported' in extra) && !data.missed && data.entryMin !== null) {
    const zone = cfg.profile.timeZone
    const tIn = momentOf(data.day, data.entryMin, zone)
    data.imported = { source: 'tradesyncer', at: tIn, contract: `${data.instrument ?? 'MES'}Z6`, trades: [{ account: 'Sample-1', key: id }], tIn, tOut: data.exitMin === null ? null : momentOf(data.day, data.exitMin, zone) }
  }
  return { id, revision: 1, createdAt: now, updatedAt: now, deletedAt: null, data }
}
const journals = (e: Entry[]) => indexJournal(e, cfg, day, now, 'America/Chicago')
const setup = (extra: Partial<Setup> = {}): Setup => ({
  symbol: 'MES',
  side: 'long',
  at,
  tags: [],
  charts: [],
  geometry: null,
  session: '',
  ...extra
})
const history = (fall = false, base = at - 48 * minute): History => ({
  symbol: 'MES',
  intervalMs: minute,
  bars: Array.from({ length: 60 }, (_, i) => {
    const open = 6000 + (fall ? -1 : 1) * (i * 0.25 + Math.round(Math.sin(i / 4)) * 1.25)
    return { time: base + i * minute, open, high: open + 1, low: open - 1, close: open + (fall ? -0.75 : 0.75), volume: 500 }
  })
})

// Simulate only pixel properties. No sample trade, image or metric is shown in the UI.
function pixels({ dark = false, flip = false, blank = false, shift = 0 } = {}) {
  const width = 384,
    height = 216
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    const grade = dark ? 18 : 245
    data.set([grade, grade, grade, 255], i)
  }
  for (let i = 0; i < 48 && !blank; i++) {
    const y = height * 0.5 + (flip ? -1 : 1) * (50 - 2.25 * i + 16 * Math.sin(i / 3.8))
    for (let x = 24 + i * 6; x < 28 + i * 6; x++)
      for (let dy = -8; dy <= 8; dy++) {
        if (x !== 25 + i * 6 && Math.abs(dy) > 4) continue
        data.set(i % 5 ? [0, 157, 131, 255] : [200, 70, 30, 255], ((Math.round(y) + dy) * width + x + shift) * 4)
      }
  }
  return { width, height, data }
}
describe('local screenshot similarity', () => {
  it('recognizes the same path across background changes and panning while separating a flipped chart', () => {
    const a = pictureShape(pixels())!,
      b = pictureShape(pixels({ dark: true, shift: 6 }))!,
      c = pictureShape(pixels({ flip: true }))!
    expect(validPicture(a)).toBe(true)
    expect(pictureSimilarity(a, a)).toBeCloseTo(1)
    expect(pictureSimilarity(a, b)).toBeGreaterThan(0.9)
    expect(pictureSimilarity(a, c)).toBeLessThan(0.6)
  })
  it('never treats a blank, corrupt or tiny image as a visual match', () => {
    expect(pictureShape(pixels({ blank: true }))).toBeNull()
    expect(pictureShape({ ...pixels(), width: 10 })).toBeNull()
    expect(validPicture({ ...pictureShape(pixels())!, track: [NaN] })).toBe(false)
  })
  it('selects the strongest eligible screenshot per idea, with no visual fallback to session labels', () => {
    const a = pictureShape(pixels())!,
      b = pictureShape(pixels({ flip: true }))!
    const ref = setup({ charts: [{ id: 'q', kind: 'query' }], session: 'London' })
    const chart = setup({
      charts: [
        { id: 'b', kind: 'shot' },
        { id: 'a', kind: 'shot' }
      ],
      session: 'London'
    })
    const map = new Map([
      ['query/q', a],
      ['shot/a', a],
      ['shot/b', b]
    ])
    const fit = compareSetup(ref, chart, map, 'visual')
    expect(fit?.score).toBeCloseTo(1)
    expect(fit?.chart?.id).toBe('a')
    expect(compareSetup(ref, ref, map, 'visual')).toBeNull()
    expect(compareSetup(ref, setup({ session: 'London' }), map, 'blend')).toBeNull()
    expect(compareSetup(setup({ session: 'London' }), chart, map, 'blend')).toBeNull()
  })
})
describe('Chicago chart context', () => {
  it('shows and parses Chicago time in summer and winter regardless of the host or journal clock', () => {
    const summer = Date.parse('2026-07-01T13:30:00Z')
    expect(stamp(at)).toBe('Dec 10, 2026 · 09:00 CT')
    expect(localInput(summer)).toBe('2026-07-01T08:30')
    expect(decisionTime('2026-07-01T08:30')).toBe(summer)
    expect(decisionTime('2026-12-10T09:00')).toBe(at)
    expect(() => decisionTime('2026-03-08T02:30')).toThrow()
    expect(() => decisionTime('2026-11-01T01:30')).toThrow()
    expect(spanLabel(at - 24 * minute, at, minute)).toBe('1m · 08:36–09:00 CT')
    const entryDay = entry('a', 600)
    const original = savedSetup(entryDay, journals([entryDay]), cfg, undefined, new Map())!
    expect(original.at).toBe(at)
  })
  it('names no half hour as the highest, from 30 trades a group either: picked and scored on the same trades, one always looks good', () => {
    const reference = setup({ tags: ['FVG'] })
    // Two trades a minute: `each` from 9:00 ET (8:00 CT) at 2R, `each` from 9:30 ET (8:30 CT) at 1R.
    const groups = (each: number) => {
      const records = Array.from({ length: 2 * each }, (_, i) =>
        entry('s' + i, i < each ? 540 + Math.floor(i / 2) : 570 + Math.floor((i - each) / 2), { r: i < each ? 200 : 100 })
      )
      const prior = priorTrades(records, journals(records), cfg, undefined, new Map(), reference)
      return rank(
        reference,
        prior.map((m) => ({ ...m, setup: { ...m.setup, tags: ['FVG'] } })),
        new Map(),
        'tags'
      )
    }
    for (const each of [30, 29]) {
      const matches = groups(each)
      expect(describeMatches(matches).r).toMatchObject({ measured: 2 * each, mean: 150 })
      const said = summary(matches, undefined, reference, always('a'))
      expect(said).toContain(`Average +1.5R across ${2 * each} measured.`)
      expect(said).not.toMatch(/highest|08:00|08:30|half hour/i)
    }
  })
  it('resamples wider views from closed bars only, with no fabricated volume or gap fills', () => {
    const s = history()
    const end = at + 4 * minute + 37000
    const bars = contextBars(s, end, 5 * minute)
    expect(bars.at(-1)).toMatchObject({ time: at - 5 * minute, open: s.bars[43]!.open, close: s.bars[47]!.close, volume: 2500 })
    expect(
      contextBars({ ...s, bars: s.bars.map((b, i) => (i === 47 ? { ...b, volume: null } : b)) }, end, 5 * minute).at(-1)!.volume
    ).toBeNull()
    expect(contextBars({ ...s, bars: s.bars.filter((_, i) => i !== 40) }, end, 5 * minute)).toHaveLength(1)
    expect(contextBars({ ...s, bars: s.bars.map((b) => (b.time >= at ? { ...b, high: 90001 } : b)) }, end, 5 * minute)).toEqual(
      bars
    )
    expect(contextBars(s, end, minute / 2)).toEqual([])
  })
})
describe('pre-entry geometry', () => {
  it('includes only closed bars and rejects stale, incomplete or cross-market series', () => {
    const s = history()
    const shape = structureAt(s, 'MES', at + 30000)!
    expect(shape.bars).toHaveLength(24)
    expect(shape.bars.at(-1)!.time).toBe(at - minute)
    expect(structureAt({ ...s, bars: s.bars.filter((_, i) => i !== 44) }, 'MES', at)).toBeNull()
    expect(structureAt(s, 'ES', at)).toBeNull()
    expect(structureAt(s, 'MES', at - 30 * minute)).toBeNull()
    expect(structureAt(s, 'MES', at + 20 * minute)).toBeNull()
    expect(
      structureAt(
        { ...s, bars: s.bars.map((b) => (b.time >= at ? { ...b, high: 200000, close: 192343 } : b)) },
        'MES',
        at + 30000
      )
    ).toEqual(shape)
  })
  it('matches translated patterns while separating a trend reversal', () => {
    const s = history()
    const shape = structureAt(s, 'MES', at)!
    const copy = structureAt(
      {
        ...s,
        bars: s.bars.map((b) => ({ ...b, open: b.open + 9000, close: b.close + 9000, high: b.high + 9000, low: b.low + 9000 }))
      },
      'MES',
      at
    )!
    expect(structuralSimilarity(shape, copy)).toBeCloseTo(1)
    expect(structuralSimilarity(shape, structureAt(history(true), 'MES', at)!)).toBeLessThan(0.66)
  })
  it('computes levels only from a full 17:00 Chicago session to date and requires volume for VWAP', () => {
    const s = history(false, Date.parse('2026-12-09T23:00:00Z'))
    const when = s.bars[48]!.time
    expect(structureAt(s, 'MES', when)!.vwapDistance).not.toBeNull()
    expect(structureAt({ ...s, bars: s.bars.slice(2) }, 'MES', when)!.highDistance).toBeNull()
    expect(structureAt({ ...s, bars: s.bars.map((b) => ({ ...b, volume: null })) }, 'MES', when)!.vwapDistance).toBeNull()
  })
  it('measures MAE only on fully held bars with complete coverage and explicit risk', () => {
    const s = history()
    const bars = s.bars.map((b, i) => ({ ...b, low: i === 49 ? 5998 : 5900 }))
    const record = entry('test', 600, { entryPrice: 600000, stopPrice: 599600 }).data
    const calc = (data: EntryData, tape: History = { ...s, bars }) => adverseR(tape, data, 'MES', at + 1, at + 3 * minute - 1)
    expect(calc(record)).toBe(0.5)
    expect(calc({ ...record, origins: { stopPrice: { from: 'default' } } })).toBeNull()
    expect(calc(record, { ...s, bars: bars.filter((_, i) => i !== 49) })).toBeNull()
    expect(adverseR(s, record, 'MES', at + 1, at + minute)).toBeNull()
  })
})
describe('historical matching integrity', () => {
  it('keeps the captured decision image as the reference and excludes the linked trade and later results', () => {
    const capture = at + 4567
    const inputs = [
      ['earlier', at - 8 * minute],
      ['reference', at - 1],
      ['atCapture', capture],
      ['later', capture + 1]
    ] as const
    const records = inputs.map(([id, tOut]) =>
      entry(id, 550, {
        imported: {
          source: 'tradesyncer',
          at: now,
          contract: 'MESZ6',
          trades: [{ account: 'a', key: id }],
          tIn: tOut - minute,
          tOut
        },
        shots: [{ id, attachmentId: id, role: 'before', caption: '', width: null, height: null }]
      })
    )
    const query = setup({ at: capture, charts: [{ kind: 'query', id: 'local' }] })
    const pool = priorTrades(records, journals(records), cfg, undefined, new Map(), query, 'reference')
    const vector = pictureShape(pixels())!
    const pictures = new Map(['query/local', ...records.map((e) => 'shot/' + e.id)].map((key) => [key, vector]))
    const matches = rank(query, pool, pictures, 'visual')
    expect(matches.map((m) => m.row.id)).toEqual(['earlier'])
  })
  it('uses only linked pre-entry words, independently timed images, and pictures explicitly marked Before', () => {
    const e = entry('a', 600, {
      rawText: 'My trade hit a fair value gap at exit. I made $450.',
      shots: ['before', 'entry', 'exit', 'htf', 'after'].map((role) => ({
        id: role,
        role: role as 'before',
        attachmentId: role,
        caption: '',
        width: null,
        height: null
      }))
    })
    const j = journals([e])
    const idea: VoiceMark = {
      id: 'sweep',
      entryId: 'a',
      kind: 'idea',
      text: 'Long MES after a liquidity sweep',
      at: at - 5000,
      writtenAt: at - 5000,
      image: true
    }
    const marks = indexMarks([
      idea,
      { ...idea, id: 'late capture', imageAt: at + 1000 },
      { ...idea, id: 'after', text: 'FVG', at: at + 1 },
      { ...idea, id: 'conflict', symbol: 'ES' },
      { ...idea, id: 'exit', kind: 'exit', text: 'FVG' },
      { ...idea, id: 'other', entryId: 'b' },
      { ...idea, id: 'unlinked', entryId: undefined },
      // About a pre-entry moment, but written in replay after the fill, or with no written time.
      { ...idea, id: 'hindsight', text: 'FVG', kind: 'note', writtenAt: at + 60_000 },
      { ...idea, id: 'unknown', text: 'FVG', kind: 'note', writtenAt: undefined }
    ])
    const actual = savedSetup(e, j, cfg, undefined, marks)!
    expect(actual.charts.map((p) => p.id)).toEqual(['sweep', 'before'])
    expect(actual.tags).toEqual(['Liquidity sweep'])
    expect(words('MES long without FVG', j, cfg).tags).toEqual([])
    expect(words('MES short or NQ long', j, cfg).ambiguous).toBe(true)
    expect(words('MES long after a FVG', j, cfg)).toMatchObject({ symbol: 'MES', side: 'long', tags: ['FVG'] })
  })
  it('rejects a labeled Before chart whose calibrated candles extend past entry', () => {
    const e = entry('a', 600, {
      shots: [
        {
          id: 'a',
          attachmentId: 'test',
          role: 'before',
          caption: '',
          width: 900,
          height: 600,
          chart: {
            v: 1,
            by: 'hand',
            barMs: minute,
            offsetMin: 0,
            plot: { x0: 0, x1: 700, y0: 0, y1: 500 },
            price: { y0: 0, p0: 600100, y1: 500, p1: 600000 },
            time: { x0: 0, x1: 700, t0: at - 80 * minute, t1: at - 1 }
          }
        }
      ]
    })
    const j = journals([e])
    expect(savedSetup(e, j, cfg, undefined, new Map())!.charts).toEqual([])
    e.data.shots[0]!.chart!.time.t1 = at - minute
    expect(savedSetup(e, j, cfg, undefined, new Map())!.charts).toHaveLength(1)
  })
  it('uses exact imported fills and counts a trade copied to multiple accounts once', () => {
    const accounts = ['one', 'two']
    const imported: NonNullable<EntryData['imported']> = {
      source: 'tradesyncer',
      at: now,
      contract: 'MESZ6',
      trades: accounts.map((key) => ({ account: key, key })),
      tIn: at - 51_000,
      tOut: at - 1
    }
    const e = entry('exact', 599, {
      exitMin: 599,
      imported,
      legs: accounts.map((id) => ({
        id,
        accountId: null,
        unnamed: { count: 1, kind: null, firm: null },
        contracts: 1,
        instrument: null,
        status: 'taken',
        netCents: 200,
        netFrom: 'file',
        feesCents: 0
      }))
    })
    const pool = () => priorTrades([e], journals([e]), cfg, undefined, new Map(), setup())
    expect(pool()).toHaveLength(1)
    expect(pool()[0]!.setup.at).toBe(imported.tIn)
    expect(pool()[0]!.end).toBe(at - 1)
    imported.tOut = at
    expect(pool()).toEqual([])
    imported.tOut = null
    expect(pool()).toEqual([])
  })
  it('compares added signals only where each group has the shared minimum of measured examples, and only what beat luck', () => {
    const reference = setup({ geometry: structureAt(history(), 'MES', at) })
    function split(each: number) {
      const n = 2 * each + 1
      const entries = Array.from({ length: n }, (_, i) => entry('a' + i, 480 + i, { r: i < each ? 100 : -50 }))
      const pool = priorTrades(entries, journals(entries), cfg, undefined, new Map(), reference)
      const fitted = pool.map((item) => ({ ...item, setup: { ...item.setup, geometry: reference.geometry } }))
      const matches = rank(reference, fitted, new Map(), 'structure')
      matches.forEach((m, i) => {
        m.setup.geometry = {
          ...m.setup.geometry!,
          vwapDistance: i === n - 1 ? null : i < each ? 1 : -1,
          features: i === n - 1 ? [] : i < each ? ['Above VWAP'] : ['Below VWAP']
        }
      })
      return matches
    }
    // Five a group used to be enough to name a difference. Now it says nothing.
    expect(extraContext(split(5), reference, always('a'))).toBeUndefined()
    const matches = split(30)
    expect(extraContext(matches.slice(0, 59), reference, always('a'))).toBeUndefined()
    expect(extraContext(matches, reference, always('a'))).toContain('Below VWAP')
    expect(extraContext(matches, reference, always('a'))).toContain('without (30)')
    // Not when luck could have done it, not when it does worse, and not before the gate has been read.
    expect(extraContext(matches, reference, always(null))).toBeUndefined()
    expect(extraContext(matches, reference, always('b'))).toBeUndefined()
    expect(extraContext(matches, reference)).toBeUndefined()
    matches[0]!.row.r = null
    expect(extraContext(matches, reference, always('a'))).toBeUndefined()
  })
  it('excludes self, missing exit, open, future, overlapping, missed, deleted, other market and other side', () => {
    const records = [
      entry('earlier', 570),
      entry('excluded', 560),
      entry('open', 578, { exitMin: null }),
      entry('future', 630),
      entry('overlap', 599),
      entry('missed', 590, { missed: true }),
      { ...entry('trash', 588), deletedAt: now },
      entry('symbol', 562, { instrument: 'ES' }),
      entry('short', 572, { direction: 'short' })
    ]
    const pool = priorTrades(records, journals(records), cfg, undefined, new Map(), setup(), 'excluded')
    expect(pool.map((m) => m.row.id)).toEqual(['earlier'])
  })
  it('never compares with a trade he only typed: it is said only until a file confirms it', () => {
    // "long MES 9:35, took 2R", typed in the journal with no file behind it.
    const records = [entry('earlier', 570), entry('typed', 575, { imported: null, rawText: 'long MES 9:35, took 2R' })]
    expect(priorTrades(records, journals(records), cfg, undefined, new Map(), setup()).map((m) => m.row.id)).toEqual(['earlier'])
    // His file brings it: then it is one more trade to compare with.
    const filed = [entry('earlier', 570), entry('typed', 575, { rawText: 'long MES 9:35, took 2R' })]
    expect(priorTrades(filed, journals(filed), cfg, undefined, new Map(), setup()).map((m) => m.row.id).sort()).toEqual(['earlier', 'typed'])
  })
  it('ranks solely on pre-entry information regardless of return or review wording', () => {
    const records = [entry('a', 570), entry('b', 580)]
    const marks = indexMarks(
      records.map((e) => ({
        id: e.id,
        entryId: e.id,
        at: at - 40 * minute,
        writtenAt: at - 40 * minute,
        text: 'MES long on a liquidity sweep',
        kind: 'idea'
      }))
    )
    const reference = setup({ tags: ['Liquidity sweep'] })
    function order(all: Entry[]) {
      return rank(reference, priorTrades(all, journals(all), cfg, undefined, marks, reference), new Map(), 'blend')
    }
    expect(order(records).map((x) => x.row.id)).toEqual(['b', 'a'])
    const revised = order([
      records[0]!,
      entry('b', 580, { outcome: 'loss', r: -200, rawText: 'Took the wrong side. FVG. My stop hit.' })
    ])
    expect(revised.map((x) => x.row.id)).toEqual(['b', 'a'])
    expect(describeMatches(revised)).toMatchObject({ win: 'not enough yet: 2 of 30', r: { measured: 2, mean: -50 }, adverseN: 0 })
    expect(summary(revised)).toContain('1 W 1 L. Win rate: not enough yet: 2 of 30.')
    expect(summary(revised)).not.toMatch(/\d%/)
    expect(summary(revised)).toContain('Small sample')
    expect(summary(revised)).toContain('Closest match · MES long · Dec 10, 2026 · 08:40 CT')
  })
})

describe('one saved trade as the comparison source', () => {
  const photo = (id: string, role: 'before' | 'entry' = 'before') => ({
    id,
    role,
    attachmentId: id,
    caption: '',
    width: null,
    height: null
  })
  it('starts in saved trades unless Q supplied a question or an image', () => {
    expect(initialSource()).toBe('trade')
    expect(initialSource(undefined, '   ')).toBe('trade')
    expect(initialSource(undefined, 'Have I taken this FVG?')).toBe('quick')
    expect(initialSource(undefined, undefined, 'data:image/png;base64,xyz')).toBe('quick')
    expect(initialSource('chosen', 'some text', 'picture')).toBe('trade')
  })
  it('automatically chooses the latest usable actual trade and respects explicit choices', () => {
    const rows = [
      entry('old', 520, { shots: [photo('setup')] }),
      entry('latest', 550, { shots: [photo('a')] }),
      entry('fill', 570, { shots: [photo('entry', 'entry')] }),
      entry('draft', 595, { draft: true }),
      entry('passed', 596, { missed: true, shots: [photo('pass')] }),
      entry('future', 620),
      { ...entry('trash', 555), deletedAt: now },
      entry('run', 590, { kind: 'run' })
    ]
    const list = references(rows, cfg.profile.timeZone, at)
    expect(list.map((r) => r.entry.id)).toEqual(['fill', 'latest', 'old'])
    const resolve = (id?: string) => chooseReference(list, id, journals(rows), cfg, undefined, [])
    expect(resolve()?.ref.entry.id).toBe('latest')
    expect(resolve()?.ref.title).toContain('08:10 CT')
    expect(resolve('old')?.ref.entry.id).toBe('old')
    expect(resolve('fill')?.setup?.charts).toEqual([])
    expect(resolve('deleted')).toBeUndefined()
    expect(references(rows, cfg.profile.timeZone, at, 'passed')[0]?.entry.id).toBe('passed')
  })
  it('reuses existing candles and linked ideas without requiring another note', () => {
    const rows = [entry('recent', 600), entry('earlier', 540, { shots: [photo('a')] })]
    const list = references(rows, cfg.profile.timeZone, now)
    expect(chooseReference(list, '', journals(rows), cfg, history(), [])?.ref.entry.id).toBe('recent')
    const marks = [{ entryId: 'recent', kind: 'idea', id: 'idea', at: at - 1, writtenAt: at - 1, text: 'MES long on a liquidity sweep' }]
    expect(chooseReference(list, '', journals(rows), cfg, undefined, marks)?.setup?.tags).toEqual(['Liquidity sweep'])
    // The same words saved after the fill describe nothing before entry.
    expect(chooseReference(list, '', journals(rows), cfg, undefined, [{ ...marks[0]!, writtenAt: at + 120_000 }])?.setup?.tags).toEqual([])
    // A 0.8.1 idea has no written time but was saved as he said it (research/decisions.ts writtenTime):
    // it still describes the setup after he upgrades. A 0.8.1 note may be a backdated replay bookmark: it does not.
    expect(chooseReference(list, '', journals(rows), cfg, undefined, [{ ...marks[0]!, writtenAt: undefined }])?.setup?.tags).toEqual(['Liquidity sweep'])
    expect(chooseReference(list, '', journals(rows), cfg, undefined, [{ ...marks[0]!, kind: 'note', writtenAt: undefined }])?.setup?.tags).toEqual([])
    expect(chooseReference(list, '', journals(rows), cfg, undefined, [{ ...marks[0]!, kind: 'note' }])?.setup?.tags).toEqual(['Liquidity sweep'])
  })
  it('selects only existing Before photos or pre-trade captures and keeps all IDs for deduplication', () => {
    const row = entry('recent', 600, { shots: [photo('fill', 'entry'), photo('first'), photo('second')] })
    const marks = [{ entryId: row.id, kind: 'idea', id: 'idea', at: at - 1, writtenAt: at - 1, image: true, text: 'MES' }]
    const saved = savedSetup(row, journals([row]), cfg, undefined, indexMarks(marks))!
    expect(referencePictures(saved.charts).map((pic) => pic.id)).toEqual(['first', 'second', 'idea'])
    expect(referencePictures(saved.charts, 'shot/second').map((pic) => pic.id)).toEqual(['second', 'first', 'idea'])
    expect(referencePictures(saved.charts, 'shot/fill').map((pic) => pic.id)).toEqual(['first', 'second', 'idea'])
  })
})
