import { expect, it } from 'vitest'
import { readEntry } from '@shared/trades/reader/read'
import { ACCOUNTS, GROUPS } from './corpus'
import { context, line } from './harness'
import { HELD_OUT } from './heldout'

it('held-out sample reads without throwing', () => {
  for (const text of HELD_OUT) {
    const ctx = context({ accounts: ACCOUNTS, groups: GROUPS, lastInstrument: 'MES' })
    const result = readEntry(text, ctx)
    expect(result.suggestions.map((suggestion) => line(text, suggestion)).length).toBeGreaterThan(0)
  }
})
