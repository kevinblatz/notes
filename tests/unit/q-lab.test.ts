import { describe, it, expect } from 'vitest'
import { parseChart } from '@shared/bias/quotes'
import { CT, ctParts } from '@shared/bias/clock'
import { indexJournal } from '../../src/renderer/src/q/insights/model'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry } from '@shared/trades/types'
import {
  readDecision,
  observed,
  buildDecision,
  reconcileMoments,
  receiptOf,
  receiptText,
  writtenBefore,
  LIVE_GRACE_MS,
  type Moment
} from '../../src/renderer/src/q/research/decisions'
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
      'Never mind',
      "I'm passing my eval",
      'I’m passing, funded account next week',
      'Pass, eval is done',
      'Passing score is 3000'
    ])
      expect(readDecision(words), words).toBeUndefined()
    for (const [words, kind] of [
      ['Hey Q, looking at an MNQ long', 'idea'],
      ['I’m in.', 'entry'],
      ['Cue, I’m passing.', 'pass'],
      ['I’m passing, no shift yet', 'pass'],
      ['Hey Q I’m passing no shift yet', 'pass'],
      ['Passing on it, too late', 'pass'],
      ['skipped it, chop', 'pass'],
      ['Pass, no displacement', 'pass'],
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
  it('“I’m in” and “I’m out” are enough: the one fill within two minutes of each is the trade, with its market and side', () => {
    const at = start + 20_000
    const out = start + 600_000 - 45_000
    const say = (...said: Array<[Moment['kind'], string, number]>) =>
      said.reduce<Moment[]>((prior, [kind, text, when], i) => [...prior, buildDecision(kind, text, when, prior, 'said-' + i)], [])
    for (const said of [
      say(['entry', 'I’m in', at], ['exit', 'I’m out', out]),
      say(['entry', 'I’m in long', at], ['exit', 'I’m out', out]),
      say(['entry', 'I’m in MNQ', at]),
      say(['exit', 'I’m out', out]),
      say(['exit', 'I’m out of MNQ', out])
    ]) {
      const linked = reconcileMoments(said, [fill(), fill(start + 3_600_000, 'later')])
      expect(linked.map((m) => [m.entryId, m.symbol, m.direction])).toEqual(said.map(() => ['trade', 'MNQ', 'long']))
      // Only in what is shown: what he said stays as he said it.
      expect(said[0]!.direction).toBe(/long/.test(said[0]!.text) ? 'long' : undefined)
    }
  })
  it('a word against it, or two that fit, and nothing is linked', () => {
    const at = start + 20_000
    const out = start + 600_000
    for (const [said, fills] of [
      [[buildDecision('entry', 'I’m in short', at, [], 'a')], [fill()]],
      [[buildDecision('entry', 'I’m in MES', at, [], 'a')], [fill()]],
      [[buildDecision('exit', 'I’m out of MES', out, [], 'a')], [fill()]],
      [[buildDecision('entry', 'I’m in', at, [], 'a')], [fill(), fill(start + 90_000, 'other')]],
      [[buildDecision('exit', 'I’m out', out, [], 'a')], [fill(), fill(start + 90_000, 'other')]],
      [[buildDecision('entry', 'I’m in', start + 121_000, [], 'a')], [fill()]],
      [[buildDecision('exit', 'I’m out', out + 121_000, [], 'a')], [fill()]],
      // Said twice for one trade: which one was it?
      [[buildDecision('entry', 'I’m in', at, [], 'a'), buildDecision('entry', 'I’m in', at + 30_000, [], 'b')], [fill()]],
      [[buildDecision('exit', 'I’m out', out, [], 'a'), buildDecision('exit', 'I’m out', out + 30_000, [], 'b')], [fill()]],
      // An idea comes long before: without its market and side it could be any trade.
      [[buildDecision('idea', 'Looking at a long', start - 60_000, [], 'a')], [fill()]],
      // A trade put in the Trash, or one he did not take, is none.
      [[buildDecision('entry', 'I’m in', at, [], 'a')], [{ ...fill(), deletedAt: 100 }]],
      [[buildDecision('entry', 'I’m in', at, [], 'a')], [{ ...fill(), data: { ...fill().data, missed: true } }]]
    ] as [Moment[], Entry[]][])
      expect(reconcileMoments(said, fills).filter((m) => m.entryId), said.map((m) => m.text).join(', ')).toEqual([])
  })
  it('an “I’m out” he said for one trade is not held against an “I’m in” he never closed', () => {
    const entry = buildDecision('entry', 'I’m in', start, [], 'a')
    // Q puts it with the only open entry; by the clock it closed the second trade.
    const exit = buildDecision('exit', 'I’m out', start + 1_800_000 + 600_000, [entry], 'b')
    expect(exit.group).toBe('a')
    expect(reconcileMoments([entry, exit], [fill(), fill(start + 1_800_000, 'second')]).map((m) => m.entryId)).toEqual(['trade', 'second'])
    // His entry and exit of one trade, and an exit of the same minute besides: the pair keeps it.
    const pair = [entry, buildDecision('exit', 'I’m out', start + 600_000, [entry], 'c')]
    const stray = buildDecision('exit', 'I’m out', start + 610_000, pair, 'd')
    expect(reconcileMoments([...pair, stray], [fill()]).map((m) => m.entryId)).toEqual(['trade', 'trade', undefined])
  })
  it('honors manual correction, unlink and changes in evidence', () => {
    const manual = { ...idea, manual: true, entryId: 'mine' }
    expect(reconcileMoments([manual], [fill(), fill(start + 999999, 'mine')])[0]?.entryId).toBe('mine')
    expect(reconcileMoments([manual], [fill()])[0]?.entryId).toBeUndefined()
    expect(reconcileMoments([{ ...idea, manual: true }], [fill()])[0]?.entryId).toBeUndefined()
    expect(reconcileMoments(reconcileMoments(group, [fill()]), []).every((m) => !m.entryId && !m.auto)).toBe(true)
  })
})
describe('Bookmark receipts', () => {
  const at = Date.parse('2026-12-14T15:09:00Z')
  it('tells a note written at its moment from one written later, and never calls an older note live', () => {
    expect(receiptOf({ at, writtenAt: at })).toBe('live')
    expect(receiptOf({ at, writtenAt: at + LIVE_GRACE_MS })).toBe('live')
    expect(receiptOf({ at, writtenAt: at - 60_000 })).toBe('live')
    // A replay bookmark: the video moment is 9:09, he wrote it at 4:12 PM.
    expect(receiptOf({ at, writtenAt: at + LIVE_GRACE_MS + 1 })).toBe('hindsight')
    expect(receiptOf({ at, writtenAt: Date.parse('2026-12-14T22:12:00Z') })).toBe('hindsight')
    for (const writtenAt of [undefined, NaN, Infinity]) expect(receiptOf({ at, writtenAt })).toBe('unknown')
    expect(receiptOf({ at, kind: 'note' } as Moment)).toBe('unknown')
  })
  it('proves a note came before a fill only by its written time', () => {
    expect(writtenBefore({ at, writtenAt: at }, at + 1)).toBe(true)
    expect(writtenBefore({ at, writtenAt: at + 2 }, at + 1)).toBe(false)
    expect(writtenBefore({ at: at - 60_000 }, at)).toBe(false)
    expect(writtenBefore({ at: at - 60_000, kind: 'note' }, at)).toBe(false)
  })
  // 0.8.1 kept no written time. Its code saved every idea, entry, exit and pass as he said it
  // (coach.ts, `logDecision(kind, body, appNow())`), and a note either live or at a replay's video
  // time (tape/Player.tsx), so only an older note's time is in doubt.
  it('reads a 0.8.1 idea, entry, exit or pass with no written time as written live at its moment; a 0.8.1 note stays unknown', () => {
    for (const kind of ['idea', 'entry', 'exit', 'pass'] as const) {
      const old = { at, kind }
      expect(receiptOf(old), kind).toBe('live')
      expect(receiptText(old), kind).toBe('Written live')
      expect(writtenBefore(old, at + 1), kind).toBe(true)
      expect(writtenBefore(old, at), kind).toBe(false)
    }
    const note = { at, kind: 'note' }
    expect(receiptOf(note)).toBe('unknown')
    expect(receiptText(note)).toBe('Written time unknown')
    expect(writtenBefore(note, at + 86_400_000)).toBe(false)
    // Only a kind 0.8.1 saved as he said it, at a real moment; a written time that is there but no time proves nothing.
    for (const odd of [{ at }, { at, kind: 'fill' }, { at, kind: 'constructor' }, { at: NaN, kind: 'pass' }, { at, kind: 'pass', writtenAt: NaN }])
      expect(receiptOf(odd), JSON.stringify(odd)).toBe('unknown')
  })
  it('reads a Moment that has its written time as before, whatever its kind', () => {
    const late = Date.parse('2026-12-14T22:12:00Z')
    for (const kind of ['idea', 'entry', 'exit', 'pass', 'note'] as const) {
      expect(receiptOf({ at, kind, writtenAt: at }), kind).toBe('live')
      expect(receiptOf({ at, kind, writtenAt: late }), kind).toBe('hindsight')
      expect(receiptText({ at, kind, writtenAt: late }), kind).toBe('Hindsight · written Dec 14, 4:12 PM CST')
      expect(writtenBefore({ at, kind, writtenAt: late }, at + 1), kind).toBe(false)
      expect(writtenBefore({ at, kind, writtenAt: at }, at + 1), kind).toBe(true)
    }
  })
  it('labels each kind in plain words with the Chicago time it was written', () => {
    expect(receiptText({ at, writtenAt: at })).toBe('Written live')
    expect(receiptText({ at })).toBe('Written time unknown')
    expect(receiptText({ at, writtenAt: Date.parse('2026-12-14T22:12:00Z') })).toBe('Hindsight · written Dec 14, 4:12 PM CST')
  })
  it('keeps the written time through linking and automatic matching', () => {
    const idea = { ...buildDecision('idea', 'Looking at an MES long', at, [], 'x'), writtenAt: at }
    expect(idea.writtenAt).toBe(at)
    const [linked] = reconcileMoments([idea], [])
    expect(linked).toMatchObject({ id: 'x', at, writtenAt: at })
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
  it('keeps made-up practice bars distinct and labels all four Chicago opens', () => {
    const s = practiceBars()
    expect(s.id).toBe('practice')
    expect(s.symbol).toBe('PRACTICE')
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
      // The same trade typed by hand, with no file behind it, is said only: in no figure, and its
      // saved New York time places it on the same Chicago trading day, held open for its file.
      const manual = { ...e, data: { ...e.data, imported: undefined } }
      const typed = indexJournal([manual], config, e.data.day, at + 600000, CT)
      expect(typed.rows).toEqual([])
      expect(typed.runs).toEqual(new Set([x.rows[0]!.day]))
    })
  }
})
