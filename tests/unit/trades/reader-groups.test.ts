import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readEntry } from '@shared/trades/reader/read'
import type { Account, JournalConfig } from '@shared/trades/types'
import { journalContext } from './harness'

const acct = (id: string, name: string, firm: string, kind: Account['kind'] = 'evaluation'): Account => ({ id, name, firm, kind, sizeCents: 5_000_000, color: 'blue', archived: false })

/** Three Apex accounts and a Topstep eval; a copy group of the Apex ones and a group he called "Evals" across firms. */
const config: JournalConfig = {
  ...defaultJournalConfig(),
  accounts: [acct('e1', 'Apex Eval 1', 'Apex'), acct('e2', 'Apex Eval 2', 'Apex'), acct('pa', 'Apex PA', 'Apex', 'funded'), acct('ts', 'Topstep 50k', 'Topstep')],
  groups: [
    { id: 'g-copy', name: 'Apex copy', members: [{ accountId: 'e1', contracts: 2 }, { accountId: 'e2', contracts: 2 }, { accountId: 'pa', contracts: 1 }] },
    { id: 'g-evals', name: 'Evals', members: [{ accountId: 'e1', contracts: null }, { accountId: 'e2', contracts: null }, { accountId: 'ts', contracts: null }] }
  ]
}

const accountsOf = (text: string): string[] | null => {
  const found = readEntry(text, journalContext(config)).suggestions.find((suggestion) => suggestion.field === 'accounts')
  return ((found?.value as { ids?: string[] | null } | undefined)?.ids ?? null) as string[] | null
}

describe('a group said with a firm or a kind of its own', () => {
  it('keeps only the group\'s accounts of that firm or kind', () => {
    expect(accountsOf('long es 6100 out 6110 on the apex evals')).toEqual(['e1', 'e2'])
    expect(accountsOf('long es 6100 out 6110 on the topstep evals')).toEqual(['ts'])
    expect(accountsOf('long es 6100 out 6110 on the funded apex copy')).toEqual(['pa'])
  })

  it('is the whole group when the firm or kind word is part of its own name', () => {
    expect(accountsOf('long es 6100 out 6110 on the evals')).toEqual(['e1', 'e2', 'ts'])
    expect(accountsOf('long es 6100 out 6110 on the apex copy')).toEqual(['e1', 'e2', 'pa'])
  })
})
