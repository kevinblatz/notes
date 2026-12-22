import { describe, expect, it, vi } from 'vitest'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData } from '@shared/trades/reader/apply'
import { momentOf } from '@shared/trades/time'
import type { Entry, Leg } from '@shared/trades/types'
import { analyze, indexJournal, type Observation } from '../../src/renderer/src/q/insights/model'
import { buildPatterns, patternBrief } from '../../src/renderer/src/q/insights/patterns'
import { MIN_SAMPLE } from '../../src/renderer/src/q/sample'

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
    // Three days: the amounts with their n, and the share held back until the shared minimum.
    expect(focus.line).toContain('2026-12-08 made +$30 of the +$40 your 2 days in profit made.')
    expect(focus.line).toContain('Share: not enough yet: 3 of 30 days.')
    expect(focus.line).not.toMatch(/\d%/)
    expect(focus.line).toContain('+$7')
    expect(focus.detail).toContain('+$37')
    expect(focus.limited).toBe(true)
    // Thirty complete days: now the share of the whole shows.
    const month = Array.from({ length: 30 }, (_, i) =>
      row(0, i === 0 ? 3000 : 100, { id: 'day-' + i, day: '2026-11-' + String(i + 1).padStart(2, '0') })
    )
    const wide = get('focus', month)!
    expect(wide.line).toContain('2026-11-01 made +$30 of the +$59 your 30 days in profit made. That is 51% of it.')
    expect(wide.limited).toBe(false)
    const split = get('split', rows)!
    expect(split.line).toContain('+$30')
    expect(split.line).toContain('+$3.50')
    expect(split.limited).toBe(true)
  })
  it('uses only closed trades for giveback, including days turning red', () => {
    const rows = [row(8, -300), row(4, -500), row(0, 600)]
    const result = get('fade', rows)!
    expect(result.line).toContain('1 ended red')
    expect(result.detail).toContain('−\u2060$8')
    expect(result.groups[0]!.items.map((t) => t.id)).toEqual(['fill-0', 'fill-4', 'fill-8'])
    expect(answers(rows, [today]).some((p) => p.id === 'fade')).toBe(false)
  })
  it('measures the gap after exit, includes equality at 5 minutes and never crosses days', () => {
    const rows = [row(20, 400), row(7, -200), row(0, -300), row(0, -500, { day: '2026-12-09' })]
    const result = get('pace', rows)!
    expect(result.groups.map((group) => group.items.map((t) => t.id))).toEqual([['fill-7'], ['fill-20']])
    expect(result.line).toContain('−\u2060$2')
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
        legs,
        // His copier's file brought it (only an import makes a trade): at its own minutes on the journal's clock.
        imported: { source: 'tradesyncer', at: start, contract: 'MESZ6', trades: [{ account: 'a', key: 't' + n }], tIn: momentOf(today, 360 + n, config.profile.timeZone), tOut: momentOf(today, 361 + n, config.profile.timeZone) }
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
    expect(answer).toContain('−\u2060$4')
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
    // The shared minimum is 30 a side (q/sample.ts). 29 a side stays a limited, unranked lead.
    const sides = (each: number) =>
      Array.from({ length: 2 * each }, (_, n) => row(2 * each + 1 - n, n < each ? 1000 : -300, { cues: [n < each ? 'long' : 'short'] }))
    const short = answers(sides(29)).find((p) => p.id === 'side')!
    expect(short.limited).toBe(true)
    expect(short.score).toBe(0)
    const rows = sides(30)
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

it('says the shared minimum where the Patterns panel explains an early look', async () => {
  // Through vi.importActual: the node project has no JSX, so its type check does not follow the panel.
  const { default: Patterns } = await vi.importActual<{ default: FunctionComponent<Record<string, unknown>> }>(
    '../../src/renderer/src/q/insights/PatternPanel'
  )
  // Fifteen past days, each a loss then a re-entry 2 min later, and a loss then one 37 min later: 15 a side, under 30.
  const at = (day: string, minute: number, net: number, id: string) => {
    const start = Date.parse(day + 'T00:00:00Z') + (minute + 360) * 60_000 // CST, UTC-6
    return row(0, net, { id, day, minute, start, end: start + 3 * 60_000, outcome: net > 0 ? 'win' : 'loss' })
  }
  const rows = Array.from({ length: 15 }, (_, i) => {
    const day = '2026-11-' + String(i + 2).padStart(2, '0')
    return [at(day, 570, -100, 'a' + i), at(day, 575, 50, 'b' + i), at(day, 600, -100, 'c' + i), at(day, 640, 80, 'd' + i)]
  })
    .flat()
    .sort((a, b) => b.day.localeCompare(a.day) || b.start! - a.start!) // newest first, as the journal keeps them
  const j = journal(rows)
  const report = analyze(j)
  const pace = buildPatterns(report.rows, j.runs, report.basis, j.today).find((p) => p.id === 'pace')!
  expect(pace.limited).toBe(true)
  expect(pace.groups.map((g) => g.items.length)).toEqual([15, 15])
  const html = renderToStaticMarkup(createElement(Patterns, { journal: j, report, query: 'after a loss', showTrades: () => null }))
  expect(html).toContain('Early look')
  const said = [...html.matchAll(/fewer than (\d+) examples/g)].map((m) => Number(m[1]))
  expect(said.length).toBeGreaterThanOrEqual(2)
  expect(new Set(said)).toEqual(new Set([MIN_SAMPLE]))
})
