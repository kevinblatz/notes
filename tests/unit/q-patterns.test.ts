import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import type { Entry, Leg } from '@shared/trades/types'
import { indexJournal, type Observation } from '../../src/renderer/src/q/insights/model'
import { buildPatterns, patternBrief } from '../../src/renderer/src/q/insights/patterns'

const today = '2026-12-10'
const start = Date.parse('2026-12-10T12:00Z')
const config = defaultJournalConfig('America/New_York', start)
const journal = (rows: Observation[]) => ({ ...indexJournal([], config, today), rows })
function row(n: number, net: number | null, fields: Partial<Observation> = {}): Observation {
  return {
    id: 'fill-' + n,
    day: today,
    title: 'MES long',
    start: start + n * 60000,
    end: start + (n + 2) * 60000,
    minute: 420 + n,
    net,
    gross: null,
    r: null,
    outcome: null,
    accounts: 1,
    cues: ['long', 'MES'],
    tags: [],
    mistakes: [],
    setups: [],
    rules: [],
    framed: [],
    fromFile: true,
    ...fields
  }
}
const answers = (rows: Observation[], blocked: string[] = []) => buildPatterns(rows, new Set(blocked), 'net')
const get = (id: string, rows: Observation[]) => answers(rows).find((p) => p.id === id)

describe('Q patterns on individual journal fills', () => {
  it('measures contribution from winning days only and compares complete days in date order', () => {
    const rows = [row(5, 805), row(0, 195), row(2, -300, { day: '2026-12-09' }), row(1, 3000, { day: '2026-12-08' })]
    const focus = get('focus', rows)!
    expect(focus.line).toContain('75.0%')
    expect(focus.line).toContain('+$7')
    expect(focus.detail).toContain('+$37')
    const split = get('split', rows)!
    expect(split.line).toContain('+$30')
    expect(split.line).toContain('+$3.50')
    expect(split.limited).toBe(true)
  })
  it('uses only closed trades for giveback, including days turning red', () => {
    const rows = [row(8, -300), row(4, -500), row(0, 600)]
    const result = get('fade', rows)!
    expect(result.line).toContain('1 ended red')
    expect(result.detail).toContain('−$8')
    expect(result.groups[0]!.items.map((t) => t.id)).toEqual(['fill-0', 'fill-4', 'fill-8'])
    expect(answers(rows, [today]).some((p) => p.id === 'fade')).toBe(false)
  })
  it('measures the gap after exit, includes equality at 5 minutes and never crosses days', () => {
    const rows = [row(20, 400), row(7, -200), row(0, -300), row(0, -500, { day: '2026-12-09' })]
    const result = get('pace', rows)!
    expect(result.groups.map((group) => group.items.map((t) => t.id))).toEqual([['fill-7'], ['fill-20']])
    expect(result.line).toContain('−$2')
    expect(result.line).toContain('+$4')
    expect(get('pace', [row(4, 500), row(0, -900, { day: '2026-12-09' })])).toBeUndefined()
  })
  it('excludes ambiguous timing and incomplete days from session results', () => {
    for (const fields of [{ net: null }, { start: null }, { end: null }, { start: start + 60000 }]) {
      const rows = [row(24, 550), row(12, -200), row(5, -100, fields), row(0, 500)]
      expect(get('fade', rows)).toBeUndefined()
      expect(get('pace', rows)).toBeUndefined()
    }
  })
  it('records fees only if each copy is known and never combines unequal contract sizes', () => {
    const leg = (id: string, cents: number, fees: number | null, contracts: number): Leg => ({
      id,
      accountId: id,
      unnamed: null,
      contracts,
      instrument: null,
      status: 'taken',
      netCents: cents,
      netFrom: 'file',
      feesCents: fees
    })
    const trade = (n: number, legs: Leg[]): Entry => ({
      id: 't' + n,
      revision: 1,
      createdAt: start,
      updatedAt: start,
      deletedAt: null,
      data: {
        ...newEntryData(start, config),
        day: today,
        draft: false,
        entryMin: 360 + n,
        exitMin: 361 + n,
        instrument: 'MES',
        direction: 'long',
        legs
      }
    })
    const j = indexJournal(
      [
        trade(0, [leg('a', 200, 100, 2), leg('b', 100, 200, 2)]),
        trade(3, [leg('a', 100, 50, 1), leg('b', 100, null, 2)]),
        trade(6, [leg('a', 500, 40, 1), leg('b', 100, 60, 4)])
      ],
      config,
      today
    )
    expect(j.rows.map((t) => t.size)).toEqual([null, null, 2])
    expect(j.rows.map((t) => t.fees)).toEqual([100, null, 300])
    const answer = patternBrief(j, 'How much did I pay in fees?')
    expect(answer).toContain('−$4')
    expect(answer).toContain('+$13')
    expect(answer).toContain('+$9')
    expect(answer).toContain('2 of 3')
    expect(patternBrief({ ...j, unit: 'r' }, 'fees')).not.toContain('$')
  })
  it('isolates the most common instrument and its own median size', () => {
    const result = get('size', [
      row(15, 500, { symbol: 'MNQ', size: 20 }),
      row(10, -100, { symbol: 'MES', size: 4 }),
      row(5, 500, { symbol: 'MES', size: 2 }),
      row(0, 500, { symbol: 'MES', size: 1 })
    ])!
    expect(result.line).toContain('MES')
    expect(result.line).not.toContain('MNQ')
    expect(result.groups.map((g) => g.items.length)).toEqual([2, 1])
  })
  it('orders well-supported comparisons by absolute average difference and keeps small samples separate', () => {
    const rows = Array.from({ length: 24 }, (_, n) => row(25 - n, n < 12 ? 1000 : -300, { cues: [n < 12 ? 'long' : 'short'] }))
    const result = answers(rows)
    expect(result[0]!.id).toBe('side')
    expect(result[0]!.limited).toBe(false)
    expect(result[0]!.score).toBe(1300)
    expect(patternBrief(journal(rows), 'Show hidden patterns')).toContain('Long or short')
    expect(patternBrief(journal(rows), 'How do my longs vs shorts compare?')).toContain('+$10')
  })
  it('returns an empty answer outside the supported queries and respects last month', () => {
    const j = journal([row(0, 100)])
    expect(patternBrief(j, 'Teach me chart patterns')).toBe('')
    expect(patternBrief(j, 'What if I stopped after a loss?')).toBe('')
    expect(patternBrief(j, 'This trade needs a chart')).toBe('')
    expect(patternBrief(j, 'My best day last month')).toContain('Last month')
  })
})

it('leaves an open session out of full-day comparisons', () => {
  const rows = [row(0, 100000), row(0, -300, { day: '2026-12-09' }), row(0, 500, { day: '2026-12-08' })]
  const brief = patternBrief(journal(rows), 'Show my best day')
  expect(brief).toContain('2026-12-08')
  expect(brief).not.toContain('2026-12-10')
  expect(brief).not.toContain('1,000')
})
