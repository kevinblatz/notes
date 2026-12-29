/**
 * The legs editor's arithmetic (trades/legs/model.ts): steppers, the All row, statuses, typed
 * and shared nets that add up to the cent, groups, "Same as last time", Name them, and the line
 * that says what the legs add up to.
 */
import { describe, expect, it } from 'vitest'
import { entryNet, legNet } from '@shared/trades/math'
import type { AccountGroup, EntryData, JournalConfig, Leg } from '@shared/trades/types'
import {
  accountRows,
  commonContracts,
  commonFees,
  defaultNames,
  freshColors,
  groupState,
  isSameAs,
  lastWithLegs,
  nameThem,
  reshare,
  sameAsLast,
  setAccountContracts,
  setAllContracts,
  setAllFees,
  setAllStatus,
  setLegContracts,
  setLegFees,
  setLegNet,
  setLegStatus,
  shareTotal,
  toggleGroup,
  totalLine,
  typedTotal,
  unnamedWords
} from '../../../src/renderer/src/trades/legs/model'
import { account, entry, filed, journal } from './fixtures'
import { PLAIN } from './harness'

let serial = 0
const makeId = (): string => `new-${++serial}`

function leg(id: string, accountId: string | null, patch: Partial<Leg> = {}): Leg {
  return { id, accountId, unnamed: accountId === null ? { count: 3, kind: 'evaluation', firm: null } : null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...patch }
}

function config(): JournalConfig {
  return {
    ...journal(),
    accounts: [account('e1', { name: 'Apex Eval 1' }), account('e2', { name: 'Apex Eval 2', color: 'violet' }), account('pa', { name: 'Apex PA', kind: 'funded', color: 'amber' }), account('old', { name: 'Old eval', archived: true, color: 'gray' })]
  }
}

/** A long MES trade of 16 points (6104 to 6120), brought by his copier's file so its money counts. */
function trade(legs: Leg[], patch: Partial<EntryData> = {}): EntryData {
  return filed(entry('t', { instrument: 'MES', direction: 'long', entryPrice: 610400, exitPrice: 612000, legs, ...patch })).data
}

const nets = (legs: readonly Leg[]): Array<number | null> => legs.map((item) => item.netCents)
const sum = (values: ReadonlyArray<number | null>): number => values.reduce<number>((total, value) => total + (value ?? 0), 0)

describe('the accounts listed', () => {
  it('lists every account he can use, and an archived one only when this entry uses it', () => {
    expect(accountRows(trade([]), config()).map((row) => row.account.id)).toEqual(['e1', 'e2', 'pa'])
    const rows = accountRows(trade([leg('a', 'old')]), config())
    expect(rows.map((row) => row.account.id)).toEqual(['e1', 'e2', 'pa', 'old'])
    expect(rows[3]!.leg?.id).toBe('a')
  })
})

describe('steppers', () => {
  it('puts an account on from 0, changes its size, and takes it off at 0', () => {
    let data = trade([])
    data = { ...data, legs: setAccountContracts(data, 'e1', 1, makeId) }
    expect(data.legs).toHaveLength(1)
    expect(data.legs[0]).toMatchObject({ accountId: 'e1', contracts: 1, status: 'taken', netCents: null, netFrom: null, feesCents: null, unnamed: null })
    data = { ...data, legs: setAccountContracts(data, 'e1', 2, makeId) }
    expect(data.legs[0]!.contracts).toBe(2)
    data = { ...data, legs: setAccountContracts(data, 'e1', 0, makeId) }
    expect(data.legs).toEqual([])
  })

  it('never goes below 0 or past the most a stepper allows', () => {
    const data = trade([leg('a', 'e1', { contracts: 2 })])
    expect(setAccountContracts(data, 'e1', -3, makeId)).toEqual([])
    expect(setAccountContracts(data, 'e1', 5000, makeId)[0]!.contracts).toBe(999)
  })

  it('an unnamed leg steps its contracts per account and leaves at 0', () => {
    const data = trade([leg('u', null, { contracts: 2 })])
    expect(setLegContracts(data, 'u', 3)[0]!.contracts).toBe(3)
    expect(setLegContracts(data, 'u', 0)).toEqual([])
  })

  it('the All row sets every leg, never to 0, and reads the common size', () => {
    const data = trade([leg('a', 'e1', { contracts: 2 }), leg('b', 'pa', { contracts: 1 }), leg('u', null)], { contracts: 4 })
    expect(commonContracts(data)).toBeNull()
    const all = { ...data, legs: setAllContracts(data, 2) }
    expect(all.legs.map((item) => item.contracts)).toEqual([2, 2, 2])
    expect(commonContracts(all)).toBe(2)
    expect(setAllContracts(data, 0).map((item) => item.contracts)).toEqual([1, 1, 1])
    // A leg without a size of its own follows the entry's.
    expect(commonContracts(trade([leg('a', 'e1'), leg('b', 'e2', { contracts: 4 })], { contracts: 4 }))).toBe(4)
  })
})

describe('statuses', () => {
  it('a skipped leg leaves the net, and the All row sets every status', () => {
    const data = trade([leg('a', 'e1', { contracts: 2 }), leg('b', 'e2', { contracts: 2 }), leg('c', 'pa', { contracts: 1 })])
    // 16 points × $5 × contracts.
    expect(entryNet(data, { config: config() }).cents).toBe(16000 + 16000 + 8000)
    const skipped = { ...data, legs: setLegStatus(data, 'c', 'skipped') }
    expect(entryNet(skipped, { config: config() }).cents).toBe(32000)
    expect(legNet(skipped.legs[2]!, skipped, PLAIN.config.profile)).toBeNull()
    expect(setAllStatus(data, 'copier-missed').every((item) => item.status === 'copier-missed')).toBe(true)
  })
})

describe('money', () => {
  it('a typed net wins over the prices; emptied, it is worked out again', () => {
    const data = trade([leg('a', 'e1', { contracts: 2 })])
    const typed = { ...data, legs: setLegNet(data, 'a', 15550) }
    expect(typed.legs[0]).toMatchObject({ netCents: 15550, netFrom: 'typed' })
    expect(entryNet(typed, { config: config() }).cents).toBe(15550)
    const cleared = { ...typed, legs: setLegNet(typed, 'a', null) }
    expect(cleared.legs[0]).toMatchObject({ netCents: null, netFrom: null })
    expect(entryNet(cleared, { config: config() }).cents).toBe(16000)
  })

  it('a total typed on the All row is shared by size over the legs that took it, to the cent', () => {
    const data = trade([leg('a', 'e1', { contracts: 2 }), leg('b', 'e2', { contracts: 2 }), leg('c', 'pa', { contracts: 1 }), leg('d', 'old', { contracts: 3, status: 'skipped' })])
    const shared = shareTotal(data, 100001)
    expect(nets(shared)).toEqual([40001, 40000, 20000, null])
    expect(sum(nets(shared))).toBe(100001)
    expect(shared.slice(0, 3).every((item) => item.netFrom === 'split')).toBe(true)
    expect(typedTotal({ ...data, legs: shared }, config().profile)).toBe(100001)
    // A loss shares the same way.
    const loss = shareTotal(data, -25003)
    expect(sum(nets(loss))).toBe(-25003)
    // With one leg taken the total is simply that leg's net, typed.
    expect(shareTotal(trade([leg('a', 'e1')]), 4500)[0]).toMatchObject({ netCents: 4500, netFrom: 'typed' })
    // Emptied: every net is worked out again.
    expect(shareTotal({ ...data, legs: shared }, null).every((item) => item.netCents === null && item.netFrom === null)).toBe(true)
  })

  it('changing a size shares again only the nets that were shared out', () => {
    const base = trade([leg('a', 'e1', { contracts: 1 }), leg('b', 'e2', { contracts: 1 }), leg('c', 'pa', { contracts: 1, netCents: 999, netFrom: 'typed' })])
    const shared = { ...base, legs: [...shareTotal({ ...base, legs: base.legs.slice(0, 2) }, 1000), base.legs[2]!] }
    expect(nets(shared.legs)).toEqual([500, 500, 999])
    const bigger = { ...shared, legs: setAccountContracts(shared, 'e1', 3, makeId) }
    expect(nets(bigger.legs)).toEqual([750, 250, 999])
    expect(bigger.legs.map((item) => item.netFrom)).toEqual(['split', 'split', 'typed'])
    expect(nets(reshare(bigger.legs, bigger))).toEqual([750, 250, 999])
    // A net typed over a shared one is his: it no longer moves.
    const typed = { ...bigger, legs: setLegNet(bigger, 'b', 100) }
    expect(nets(setAccountContracts(typed, 'e1', 1, makeId))).toEqual([750, 100, 999])
  })

  it('fees: per leg, and each account on the All row; empty is unknown, never zero', () => {
    const data = trade([leg('a', 'e1'), leg('u', null, { unnamed: { count: 3, kind: 'evaluation', firm: null } })], { contracts: 1 })
    expect(setLegFees(data, 'a', -412)[0]!.feesCents).toBe(412)
    const each = { ...data, legs: setAllFees(data, 400) }
    expect(each.legs.map((item) => item.feesCents)).toEqual([400, 1200])
    expect(commonFees(each, config().profile)).toEqual({ cents: 400, usual: null })
    expect(setAllFees(data, null).every((item) => item.feesCents === null)).toBe(true)
    expect(commonFees(data, config().profile)).toEqual({ cents: null, usual: null })
  })
})

describe('groups and last time', () => {
  const apex: AccountGroup = { id: 'g', name: 'Apex copy', members: [{ accountId: 'e1', contracts: 2 }, { accountId: 'e2', contracts: 2 }, { accountId: 'pa', contracts: 1 }, { accountId: 'old', contracts: 5 }] }

  it('one click adds the whole group with its sizes, and the next takes it off', () => {
    let data = trade([leg('x', 'e1', { contracts: 7 })])
    expect(groupState(data, apex, config())).toBe('some')
    data = { ...data, legs: toggleGroup(data, apex, config(), makeId) }
    expect(groupState(data, apex, config())).toBe('all')
    // Archived members are not put on.
    expect(data.legs.map((item) => [item.accountId, item.contracts])).toEqual([['e1', 2], ['e2', 2], ['pa', 1]])
    data = { ...data, legs: toggleGroup(data, apex, config(), makeId) }
    expect(data.legs).toEqual([])
    expect(groupState(data, apex, config())).toBe('none')
  })

  it('Same as last time: the last entry before this one with accounts, sizes kept, results not', () => {
    const older = entry('older', { legs: [leg('o', 'pa', { contracts: 1 })] })
    const last = entry('last', { contracts: 2, legs: [leg('l1', 'e1'), leg('l2', 'old'), leg('l3', null, { contracts: 1, netCents: 300, netFrom: 'typed', status: 'skipped' })] })
    const current = entry('current', { legs: [] })
    const later = entry('later', { legs: [leg('z', 'e2')] })
    expect(lastWithLegs([older, last, current, later], current)?.id).toBe('last')
    const legs = sameAsLast(last.data, config(), makeId)!
    expect(legs.map((item) => [item.accountId, item.contracts, item.status, item.netCents])).toEqual([
      ['e1', 2, 'taken', null],
      [null, 1, 'taken', null]
    ])
    expect(isSameAs({ legs, contracts: null }, legs)).toBe(true)
    expect(isSameAs(current.data, legs)).toBe(false)
    expect(sameAsLast(null, config(), makeId)).toBeNull()
    expect(sameAsLast(entry('gone', { legs: [leg('g', 'old')] }).data, config(), makeId)).toBeNull()
  })
})

describe('Name them', () => {
  it('prefills names by kind, skipping names already taken', () => {
    expect(defaultNames(3, 'evaluation', ['Eval 2', 'apex pa'])).toEqual(['Eval 1', 'Eval 3', 'Eval 4'])
    expect(defaultNames(2, 'funded', [])).toEqual(['Funded 1', 'Funded 2'])
    expect(defaultNames(1, null, ['Account 1'])).toEqual(['Account 2'])
    expect(unnamedWords({ count: 3, kind: 'evaluation', firm: 'Apex' })).toBe('3 Apex evals')
    expect(unnamedWords({ count: 1, kind: null, firm: null })).toBe('1 account')
  })

  it('makes the accounts and a group, and replaces the counted leg in its place, the net shared to the cent', () => {
    const data = trade([leg('a', 'pa'), leg('u', null, { contracts: 2, netCents: 140000, netFrom: 'typed', feesCents: 1001 }), leg('z', 'e1')])
    const named = nameThem(data, 'u', { names: ['Eval 1', ' Eval 2 ', 'Eval 3'], kind: 'evaluation', firm: 'Apex', groupName: 'Apex evals' }, config(), makeId)!
    expect(named.accounts.map((item) => [item.name, item.firm, item.kind, item.archived])).toEqual([
      ['Eval 1', 'Apex', 'evaluation', false],
      ['Eval 2', 'Apex', 'evaluation', false],
      ['Eval 3', 'Apex', 'evaluation', false]
    ])
    expect(new Set(named.accounts.map((item) => item.id)).size).toBe(3)
    expect(named.group).toMatchObject({ name: 'Apex evals', members: named.accounts.map((item) => ({ accountId: item.id, contracts: 2 })) })
    expect(named.legs.map((item) => item.accountId)).toEqual(['pa', ...named.accounts.map((item) => item.id), 'e1'])
    const made = named.legs.slice(1, 4)
    expect(sum(nets(made))).toBe(140000)
    expect(nets(made)).toEqual([46667, 46667, 46666])
    expect(made.every((item) => item.netFrom === 'split' && item.contracts === 2 && item.unnamed === null)).toBe(true)
    expect(sum(made.map((item) => item.feesCents))).toBe(1001)
    // The whole entry adds up to what it did.
    expect(entryNet({ ...data, legs: named.legs }, { config: config() }).cents).toBe(entryNet(data, { config: config() }).cents)
  })

  it('without a group, without money; refuses names that are not one per account', () => {
    const data = trade([leg('u', null, { unnamed: { count: 2, kind: null, firm: null } })])
    const named = nameThem(data, 'u', { names: ['A', 'B'], kind: 'sim', firm: '', groupName: null }, config(), makeId)!
    expect(named.group).toBeNull()
    expect(named.legs.every((item) => item.netCents === null && item.netFrom === null && item.feesCents === null)).toBe(true)
    expect(nameThem(data, 'u', { names: ['A'], kind: 'sim', firm: '', groupName: null }, config(), makeId)).toBeNull()
    expect(nameThem(data, 'u', { names: ['A', '  '], kind: 'sim', firm: '', groupName: null }, config(), makeId)).toBeNull()
    expect(nameThem(trade([leg('n', 'e1')]), 'n', { names: ['A'], kind: 'sim', firm: '', groupName: null }, config(), makeId)).toBeNull()
  })

  it('gives new accounts the colours used least', () => {
    expect(freshColors(3, [{ color: 'blue' }, { color: 'violet' }])).toEqual(['pink', 'amber', 'orange'])
  })
})

describe('the line at the bottom', () => {
  it('says what the legs add up to, money only in dollars mode', () => {
    const data = trade([leg('a', 'e1', { contracts: 2, feesCents: 412 }), leg('b', 'e2', { contracts: 2 }), leg('c', 'pa', { contracts: 2, status: 'skipped' })])
    expect(totalLine(data, config(), 'money')).toBe('2 accounts × 2 MES · +$315.88 before fees · fees $4.12 · 1 skipped')
    expect(totalLine(data, config(), 'r')).toBe('2 accounts × 2 MES · 1 skipped')
    const mixed = trade([leg('a', 'e1', { contracts: 2, netCents: 100, netFrom: 'typed' }), leg('b', 'pa', { contracts: 1, netCents: 50, netFrom: 'typed', status: 'copier-missed' }), leg('d', 'e2', { contracts: 1, netCents: 50, netFrom: 'typed' })])
    expect(totalLine(mixed, config(), 'money')).toBe('2 accounts, 3 contracts · +$1.50 · 1 copier missed')
    expect(totalLine(trade([]), config(), 'money')).toBe('No accounts on this entry yet.')
    expect(totalLine(trade([leg('a', 'e1', { status: 'skipped' })]), config(), 'money')).toBe('No account took it · 1 skipped')
    expect(totalLine(filed(entry('w', { legs: [leg('a', 'e1')] })).data, config(), 'money')).toBe('1 account · no result yet')
  })
})
