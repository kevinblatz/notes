import { describe, expect, it, vi } from 'vitest'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MIN_SAMPLE } from '../../src/renderer/src/q/sample'
import type { Journal, Observation } from '../../src/renderer/src/q/insights/model'
import {
  readThreshold,
  requestedRule,
  runScenario,
  sampleFor,
  scenarioAnswer,
  type Policy
} from '../../src/renderer/src/q/insights/scenarioModel'

const previous = '2026-12-09'
const today = '2026-12-10'
function row(net: number | null, minute: number, patch: Partial<Observation> = {}): Observation {
  return {
    day: previous,
    id: 'trade-' + minute,
    title: 'MNQ',
    minute,
    start: minute * 60_000,
    end: (minute + 1) * 60_000,
    net,
    gross: null,
    r: null,
    accounts: 3,
    fromFile: true,
    outcome: null,
    tags: [],
    cues: [],
    mistakes: [],
    rules: [],
    setups: [],
    framed: [],
    ...patch
  }
}
function journal(rows: Observation[], patch: Partial<Journal> = {}): Journal {
  return {
    rows,
    runs: new Set(),
    unit: 'money',
    today,
    zone: 'America/New_York',
    trackRules: true,
    scope: 'All',
    lists: new Map(),
    indicators: new Set(),
    ahead: Infinity,
    ...patch
  }
}
const series = (values: number[]) => values.map((n, i) => row(n, i * 10))
const replay = (rows: Observation[], kind: Policy, amount: number) =>
  runScenario(sampleFor(journal(rows), 'all'), { kind, amount })

describe('Q stopping policy comparisons', () => {
  it('caps decisions, not copied account count, and resets on each trading day', () => {
    const rows = [row(400, 10), row(100, 20), row(-505, 0), row(301, 20, { day: '2026-12-08' })]
    const result = replay(rows, 'trades', 2)
    expect(result).toMatchObject({ actual: 296, replay: 196, delta: -100, missed: 1, avoided: 0, count: 4, skipped: 1, worse: 1 })
    expect(rows[0]?.minute).toBe(10)
  })
  it('freezes after a first loss and ignores skipped outcomes when triggering rules', () => {
    expect(replay(series([-100, 500, -250, 100]), 'losses', 1)).toMatchObject({
      actual: 250,
      replay: -100,
      missed: 2,
      avoided: 1,
      saved: 250,
      givenUp: 600
    })
    expect(replay(series([-100, 0, -200, -100, 1000, -100]), 'losses', 2)).toMatchObject({
      skipped: 2,
      replay: -400,
      delta: -900
    })
  })
  it('bases a cooldown on retained exit time and includes entries at the exact boundary', () => {
    const rows = [row(-25, 1, { end: 10 * 60_000 }), row(-50, 20), row(75, 25), row(75, 27)]
    expect(replay(rows, 'cooldown', 15)).toMatchObject({ actual: 75, replay: 125, skipped: 1, avoided: 1 })
  })
  it('measures a drawdown from the recorded high and includes the trade crossing the limit', () => {
    expect(replay(series([10000, -3000, -2000, -5000, 1200]), 'drawdown', 5000)).toMatchObject({
      actual: 1200,
      replay: 5000,
      maxDrop: 10000,
      replayDrop: 5000,
      skipped: 2,
      improved: 1
    })
    expect(replay(series([-850, 1200]), 'drawdown', 300)).toMatchObject({ replay: -850, replayDrop: 850 })
  })
  it('excludes entire days for unknown prices, missing times, overlaps, ties and incomplete groups', () => {
    const sample = sampleFor(
      journal(
        [
          row(-400, 10),
          row(-800, 11),
          row(250, 10, { day: '2026-12-08' }),
          row(250, 12, { day: '2026-12-08', end: null }),
          row(600, 6, { day: '2026-12-07' }),
          row(null, 20, { day: '2026-12-07', gross: 123 }),
          row(500, 1, { day: '2026-12-06' }),
          row(200, 0, { day: today }),
          row(100, 21, { day: '2026-12-04' }),
          row(50, 15, { day: '2026-12-04', end: 22 * 60_000 })
        ],
        { runs: new Set(['2026-12-06', '2026-12-05']) }
      ),
      'all'
    )
    expect(sample.days).toHaveLength(0)
    expect(sample.excluded).toHaveLength(7)
  })
  it('never leaks money in an R-only journal or combines gross with net', () => {
    const j = journal([row(99999, 0, { r: -100 }), row(-9000, 10, { r: 125 })], { unit: 'r' })
    const answer = scenarioAnswer(j, 'What if I stopped at a 1R daily drawdown?')
    expect(answer).toContain('+0.3R')
    expect(answer).toContain('−1R')
    expect(answer).not.toMatch(/\$|99999|9000/)
    expect(scenarioAnswer(j, 'What if I stopped at a $900 drawdown?')).not.toMatch(/\$|900/)
    expect(sampleFor(j, 'all', 'net').basis).toBe('r')
    const gross = journal([row(null, 1, { gross: -250 }), row(null, 12, { gross: 140 })])
    expect(scenarioAnswer(gross, 'What if I stopped after one loss?')).toContain('before fees')
  })
  it('uses the requested period and suppresses unsupported comparison questions', () => {
    const j = journal([row(-100, 1), row(250, 3), row(999, 3, { day: '2026-12-04' })])
    expect(scenarioAnswer(j, 'What if I stopped after my first loss last week?')).toContain('+$9.99')
    expect(scenarioAnswer(j, 'What if I only took one trade per day this week?')).toContain('−\u2060$2.50')
    expect(scenarioAnswer(j, 'What is my win rate?')).toBe('')
    expect(scenarioAnswer(j, 'What if I traded in the morning?')).toBe('')
    expect(scenarioAnswer(j, 'What if I stopped after 2 consecutive losses today?')).toContain('completed day')
  })
  it('protects thresholds and balances against missing, oversized and fractional limits', () => {
    expect(readThreshold('drawdown', '1.01')).toBe(101)
    expect(readThreshold('drawdown', '.15')).toBe(15)
    for (const text of ['1.200', '-5', 'Infinity', '', '0']) expect(readThreshold('drawdown', text)).toBeNull()
    for (const text of ['1.5', '0', '-2', '1441']) expect(readThreshold('cooldown', text)).toBeNull()
    expect(replay(series([Number.MAX_SAFE_INTEGER, 1]), 'trades', 1)).toBeNull()
  })
  it.each([
    ['What if I stopped after three consecutive losses?', 'losses', 3],
    ['Stop trading after my first loss', 'losses', 1],
    ['What if I only took two trades a day?', 'trades', 2],
    ['What if I waited 15 minutes after a loss?', 'cooldown', 15],
    ['Simulate a 30-minute cooldown', 'cooldown', 30],
    ['Stop after a $1,234.56 drawdown', 'drawdown', 123456],
    ['Stop after a 1.25R drawdown', 'drawdown', 125]
  ])('understands %s', (prompt, kind, amount) => expect(requestedRule(prompt as string)).toMatchObject({ kind, amount }))
})

describe('the simple What if screen', () => {
  // Through vi.importActual: the node project has no JSX, so its type check does not follow the view.
  const view = () => vi.importActual<{ default: FunctionComponent<Record<string, unknown>> }>('../../src/renderer/src/q/insights/Scenarios')
  /** `days` past days, each a loss, a loss and a win, so the rule changes something on every day. */
  const days = (count: number) =>
    Array.from({ length: count }, (_, i) => {
      const day = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)
      return [row(-100, 10, { day, id: day + '-a' }), row(-100, 20, { day, id: day + '-b' }), row(300, 30, { day, id: day + '-c' })]
    }).flat()

  it('gives the same early-check caution as the advanced What if, below the shared minimum of days', async () => {
    const { default: Scenarios } = await view()
    const text = (count: number) => renderToStaticMarkup(createElement(Scenarios, { journal: journal(days(count)), period: 'all' })).replace(/<[^>]+>/g, ' ')
    const few = text(15)
    expect(few).toContain('15 eligible')
    expect(few).toContain('Fewer than ' + MIN_SAMPLE + ' eligible days. Treat this as an early check')
    // Fifteen days used to pass a bar of 10 and read as settled.
    expect(few).not.toContain('Fewer than 10')
    const enough = text(MIN_SAMPLE)
    expect(enough).toContain(MIN_SAMPLE + ' eligible')
    expect(enough).not.toContain('early check')
  })
})
