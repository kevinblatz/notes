import { describe, it, expect } from 'vitest'
import { parseChart } from '@shared/bias/quotes'
import { CT, ctParts } from '@shared/bias/clock'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry } from '@shared/trades/types'
import { readDecision, observed, buildDecision, reconcileMoments, type Moment } from '../../src/renderer/src/q/research/decisions'
import { coversMarket, parseDataset, mergeBars, describeSeries, practiceBars } from '../../src/renderer/src/q/research/series'

const start = Date.parse('2026-01-05T08:30:00-06:00')
const config = defaultJournalConfig('America/New_York', start)
function fill(at = start, id = 'trade'): Entry {
  const d = newEntryData(at, config)
  return {
    id,
    deletedAt: null,
    createdAt: at,
    updatedAt: at,
    revision: 1,
    data: {
      ...d,
      draft: false,
      kind: 'trade',
      instrument: 'MNQ',
      direction: 'long',
      outcome: 'win',
      entryMin: 570,
      exitMin: 580,
      imported: { tIn: at, tOut: at + 600000, source: 'tradesyncer', at: at + 600000, contract: 'MNQH6', trades: [] }
    }
  }
}
const idea = buildDecision('idea', 'Looking at an MNQ long', start - 60000, [], 'a')
const entry = buildDecision('entry', "I'm in.", start, [idea], 'b')
const exit = buildDecision('exit', "I'm out", start + 600000, [idea, entry], 'c')
const group = [idea, entry, exit]
describe('Local decisions', () => {
  it('recognizes explicit speech without treating questions or casual speech as orders', () => {
    for (const words of [
      'I’m in a meeting',
      'I’m out of ideas',
      'What if I’m in?',
      'I’m looking at an MNQ long, should I enter',
      'Hey Q, can you mark my entry?',
      "I'm in London",
      'Never mind'
    ])
      expect(readDecision(words), words).toBeUndefined()
    for (const [words, kind] of [
      ['Hey Q, looking at an MNQ long', 'idea'],
      ['I’m in.', 'entry'],
      ['Cue, I’m passing.', 'pass'],
      ['I am out at 15400', 'exit'],
      ['bookmark this', 'note']
    ])
      expect(readDecision(words!), words).toBe(kind)
    expect(observed('NQ or MNQ? Long then short')).toEqual({ symbol: undefined, direction: undefined })
  })
  it('carries one unambiguous idea into entry and exit', () => {
    expect(exit).toMatchObject({ group: 'a', symbol: 'MNQ', direction: 'long' })
    const f = fill()
    const snapshot = JSON.stringify(f)
    expect(reconcileMoments(group, [f]).map((m) => m.entryId)).toEqual(['trade', 'trade', 'trade'])
    expect(JSON.stringify(f)).toBe(snapshot)
    expect(group.some((m) => m.entryId)).toBe(false)
    expect(buildDecision('entry', "I'm in", start + 650000, group, 'next').symbol).toBeUndefined()
  })
  it('blocks two candidate ideas, competing imported fills, late fills and time conflicts', () => {
    const rival = { ...idea, id: 'rival', group: 'rival' }
    expect(buildDecision('entry', "I'm in", start, [idea, rival], 'b').symbol).toBeUndefined()
    for (const [marks, fills] of [
      [[idea, rival], [fill()]],
      [group, [fill(), fill(start + 20000, 'other')]],
      [group, [fill(start + 121000)]],
      [[idea], [fill(start + 45 * 60000)]],
      [[idea, entry, { ...exit, at: start + 850000 }], [fill()]],
      [[idea, { ...idea, kind: 'pass' }], [fill()]],
      [group, [{ ...fill(), deletedAt: 100 }]]
    ] as [Moment[], Entry[]][])
      expect(reconcileMoments(marks, fills).some((m) => m.entryId)).toBe(false)
  })
  it('honors manual correction, unlink and changes in evidence', () => {
    const manual = { ...idea, manual: true, entryId: 'mine' }
    expect(reconcileMoments([manual], [fill(), fill(start + 999999, 'mine')])[0]?.entryId).toBe('mine')
    expect(reconcileMoments([manual], [fill()])[0]?.entryId).toBeUndefined()
    expect(reconcileMoments([{ ...idea, manual: true }], [fill()])[0]?.entryId).toBeUndefined()
    expect(reconcileMoments(reconcileMoments(group, [fill()]), []).every((m) => !m.entryId && !m.auto)).toBe(true)
  })
})
describe('Research price history', () => {
  const price = (minutes: number[], name = 'CME_MINI:MNQ1!', close = 108) =>
    'time,open,high,low,close,volume,symbol\n' +
    minutes.map((m) => [start / 1000 + m * 60, 101, 111, 100, close, 18, name].join(',')).join('\n')
  it('merges agreeing overlaps with missing time left as a gap, without modifying earlier history', () => {
    const a = parseDataset(price([0, 1, 2]), 'MNQ')
    const b = parseDataset(price([2, 3, 6]), 'mnq')
    const saved = JSON.stringify(a)
    const combined = mergeBars([b, a])
    expect(JSON.stringify(a)).toBe(saved)
    expect(describeSeries({ ...combined, id: 'new' }, 'data', start)).toMatchObject({
      symbol: 'MNQ',
      intervalMs: 60000,
      count: 5,
      gaps: 1,
      first: start,
      last: start + 360000
    })
  })
  it('rejects ambiguous market, bad time order, and conflicts before writing', () => {
    const a = parseDataset(price([0, 1, 2]), 'MNQ')
    expect(() => parseDataset(price([0, 1, 2], 'MES'), 'MNQ')).toThrow(/instrument/)
    expect(() => parseDataset(price([0, 1, 2]).replace('MNQ', 'MES'), 'MNQ')).toThrow(/instrument/)
    expect(() => parseDataset(price([0, 0, 2]), 'MNQ')).toThrow(/duplicated/)
    expect(() => parseDataset(price([0, 2, 5]), 'MNQ')).toThrow(/interval/)
    expect(() => mergeBars([a, parseDataset(price([1, 2, 3], 'MNQ', 104), 'MNQ')])).toThrow(/disagree/)
    expect(() => mergeBars([a, parseDataset(price([3, 8, 13]), 'MNQ')])).toThrow(/same symbol/)
  })
  it('discards the unconfirmed final candle on request', () => {
    expect(parseDataset(price([0, 1, 2, 3]), 'MNQ', true).bars.at(-1)?.time).toBe(start + 120000)
  })
  it('checks the expiration on dated contracts', () => {
    expect(coversMarket('MESZ2026', 'MES', 'MESZ6')).toBe(true)
    expect(coversMarket('MESZ26', 'MES', 'MESH6')).toBe(false)
    expect(coversMarket('MESZ26', 'MES', 'ESZ26')).toBe(false)
    expect(coversMarket('MESZ26', 'MES')).toBe(false)
  })
  it('strict News history never fabricates a missing high, patches impossible candles or accepts a partial-minute stamp', () => {
    const data = {
      chart: {
        result: [
          {
            timestamp: [60, 120, 180, 240, 305],
            indicators: {
              quote: [
                {
                  open: [2, 2, 2, 2, 2],
                  high: [3, null, 1, 4, 3],
                  low: [1, 1, 1, 1, 1],
                  close: [2, 2, 2, 2, 2],
                  volume: [13, 11, 14, null, 4]
                }
              ]
            }
          }
        ]
      }
    }
    expect(parseChart(data, true)).toEqual([
      { t: 60000, o: 2, h: 3, l: 1, c: 2, v: 13 },
      { t: 240000, o: 2, h: 4, l: 1, c: 2 }
    ])
    expect(parseChart(data)).toHaveLength(5)
  })
  it('keeps practice history distinct and labels all four Chicago opens', () => {
    const s = practiceBars()
    expect(s.id).toBe('practice')
    expect(s.bars.length).toBe(72)
    expect(s.bars.filter((b) => ctParts(b.time).minutes === 510).length).toBe(4)
  })
})
describe('Chicago Q statistics', () => {
  for (const [season, instant] of [
    ['winter', '2026-01-05T14:30:00Z'],
    ['summer', '2026-07-06T13:30:00Z']
  ] as const) {
    it('uses the same source instant during ' + season + ' for a New York journal', () => {
      const at = Date.parse(instant)
      const e = fill(at)
      const x = indexJournal([e], config, e.data.day, at + 600000, CT)
      expect(x.zone).toBe(CT)
      expect(x.rows[0]).toMatchObject({ start: at, minute: 510 })
      expect(e.data.entryMin).toBe(570)
      const manual = { ...e, data: { ...e.data, imported: undefined } }
      expect(indexJournal([manual], config, e.data.day, at + 600000, CT).rows[0]).toMatchObject({ start: at, minute: 510 })
    })
  }
})
