import { describe, expect, it } from 'vitest'
import { leftOutLines, leftOutWords } from '../../../src/renderer/src/trades/stats/figures'

describe('what a Stats tile left out, in his words', () => {
  it('says trades, never entries or runs', () => {
    expect(leftOutWords({ reason: 'no-money', count: 1 })).toBe('1 trade without money')
    expect(leftOutWords({ reason: 'no-money', count: 3 })).toBe('3 trades without money')
    expect(leftOutWords({ reason: 'run-without-counts', count: 1 })).toBe('1 group of trades logged as one')
    expect(leftOutWords({ reason: 'run', count: 2 })).toBe('2 groups of trades logged as one')
    expect(leftOutWords({ reason: 'no-r', count: 10 })).toBe('10 trades without a stop')
    expect(leftOutWords({ reason: 'no-losing-entries', count: 0 })).toBe('no losing trades yet')
    expect(leftOutWords({ reason: 'unanswered', count: 6 })).toBe('6 trades with no rule answered')
    expect(leftOutWords({ reason: 'no-result', count: 1 })).toBe('1 trade without a result')
    expect(leftOutWords({ reason: 'too-few-days', count: 1 })).toBe('fewer than 2 days')
  })

  it('puts it in one short line, each thing once, or none', () => {
    expect(leftOutLines([])).toEqual([])
    expect(leftOutLines([{ reason: 'no-r', count: 10 }, { reason: 'run', count: 1 }])).toEqual(['10 trades without a stop · 1 group of trades logged as one'])
    expect(leftOutLines([{ reason: 'no-money', count: 1 }], ['some worked out before fees'])).toEqual(['1 trade without money · some worked out before fees'])
    expect(leftOutLines([{ reason: 'run', count: 1 }, { reason: 'run-without-counts', count: 1 }])).toEqual(['1 group of trades logged as one'])
  })
})
