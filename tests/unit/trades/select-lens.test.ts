import { describe, expect, it } from 'vitest'
import { lensEntries, lensSummary, scopeEntries } from '../../../src/renderer/src/trades/select'
import { setTrades, getTrades } from '../../../src/renderer/src/trades/store'
import type { Lens } from '@shared/trades/types'
import { entry, journal } from './fixtures'

/** The lens as a change to it leaves it: a new object, its other parts kept (actions.ts setLens). */
function setLens(patch: Partial<Lens>): void {
  const config = getTrades().config
  setTrades({ config: { ...config, ui: { ...config.ui, lens: { ...config.ui.lens, ...patch } } } })
}

describe('the lens entries', () => {
  const entries = [entry('a', { instrument: 'MES', r: 200 }), entry('b', { instrument: 'NQ', r: -100 }), entry('c', { instrument: 'MES', missed: true })]
  setTrades({ loaded: true, config: journal(), entries: Object.fromEntries(entries.map((item) => [item.id, item])) })

  it('$ | R leaves the same entries array, so nothing is filtered or drawn again', () => {
    setLens({ unit: 'money', filters: [{ dim: 'instrument', values: ['MES'], not: false }] })
    const before = lensEntries()
    const scoped = scopeEntries()
    const summary = lensSummary()
    expect(before.map((item) => item.id).sort()).toEqual(['a', 'c'])
    setLens({ unit: 'r' })
    expect(lensEntries()).toBe(before)
    expect(scopeEntries()).toBe(scoped)
    expect(lensSummary()).toBe(summary)
    setLens({ unit: 'money' })
    expect(lensEntries()).toBe(before)
  })

  it('a change to what the lens lets through is filtered again', () => {
    const before = lensEntries()
    setLens({ filters: [] })
    expect(lensEntries()).not.toBe(before)
    expect(lensEntries().map((item) => item.id).sort()).toEqual(['a', 'b', 'c'])
  })
})
