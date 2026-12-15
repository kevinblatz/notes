/**
 * The cuts of the Edge page's breakdown (DAY.md 5.8): the group keys behind them (query.ts
 * `togetherKeysOf`, `nameKey`, the 'name' dimension), the rows (stats.ts `cutBreakdown`,
 * `cutFilters`) and the words the page uses (trades/stats/cuts.ts). All on made-up entries.
 */
import { describe, expect, it } from 'vitest'
import { filterEntries, groupKeysOf, isCounted, nameKey, togetherIds, togetherKeysOf, togetherLabel } from '@shared/trades/query'
import { CUT_AT_LEAST, breakdown, computeOverview, cutBreakdown, cutFilters, type Cut } from '@shared/trades/stats'
import type { Entry, EntryData, Lens } from '@shared/trades/types'
import { CUT_LEAD, CUT_LINE, atLeastText, cutGroups, cutName, emptyText, firstCut, offersCut } from '../../../src/renderer/src/trades/stats/cuts'
import { logFilters } from '../../../src/renderer/src/trades/stats/figures'
import { contextFor, entry, filed, generated, journal, money, trade } from './fixtures'

const config = journal()
const [A, B, C, D] = config.confluences.map((item) => item.id) as [string, string, string, string]
const nameOf = (id: string): string => config.confluences.find((item) => item.id === id)!.name
const withConfluences = (...ids: string[]): Pick<EntryData, 'confluences'> => ({ confluences: ids.map((id) => ({ id, tf: null })) })
/** A trade that made `cents`, with these confluences. */
const tagged = (id: string, cents: number, ids: string[], patch: Partial<EntryData> = {}): Entry => trade(id, cents > 0 ? 100 : -100, cents, { ...withConfluences(...ids), ...patch })
const key = (...ids: string[]): string => [...ids].sort().join('+')
const cut = (list: Entry[], by: Cut) => cutBreakdown(list, by, contextFor(list, config))

describe('confluences together: the keys', () => {
  it('gives nothing under two confluences, one pair for two, three pairs and the triple for three', () => {
    expect(togetherKeysOf(withConfluences())).toEqual([])
    expect(togetherKeysOf(withConfluences(A))).toEqual([])
    expect(togetherKeysOf(withConfluences(A, B))).toEqual([key(A, B)])
    expect(new Set(togetherKeysOf(withConfluences(A, B, C)))).toEqual(new Set([key(A, B), key(A, C), key(B, C), key(A, B, C)]))
  })

  it('gives every pair and every triple of four, and nothing larger', () => {
    const keys = togetherKeysOf(withConfluences(A, B, C, D))
    expect(keys.filter((item) => togetherIds(item).length === 2)).toHaveLength(6)
    expect(keys.filter((item) => togetherIds(item).length === 3)).toHaveLength(4)
    expect(keys).toHaveLength(10)
    expect(new Set(keys).size).toBe(10)
  })

  it('is the same key whatever order he wrote them in, and counts a confluence written twice once', () => {
    expect(togetherKeysOf(withConfluences(B, A))).toEqual(togetherKeysOf(withConfluences(A, B)))
    expect(togetherKeysOf(withConfluences(A, B, A, B))).toEqual([key(A, B)])
  })

  it('names a combination by its confluences in the order of his list', () => {
    const ctx = contextFor([], config)
    expect(togetherLabel(key(A, B), ctx)).toBe(`${nameOf(A)} + ${nameOf(B)}`)
    expect(togetherLabel(key(C, A, B), ctx)).toBe(`${nameOf(A)} + ${nameOf(B)} + ${nameOf(C)}`)
    // A confluence since removed from his list is shown as it is, after the ones still there.
    expect(togetherLabel(key('gone-one', A), ctx)).toBe(`${nameOf(A)} + gone-one`)
  })

  it('opens as one filter per confluence', () => {
    expect(cutFilters('together', key(A, B))).toEqual(togetherIds(key(A, B)).map((id) => ({ dim: 'confluence', values: [id], not: false })))
    expect(cutFilters('together', key(A, B, C))).toHaveLength(3)
    expect(cutFilters('direction', 'long')).toEqual([{ dim: 'direction', values: ['long'], not: false }])
  })
})

describe('confluences together: the rows', () => {
  it('shows a combination from 3 trades, not from 2', () => {
    expect(CUT_AT_LEAST.together).toBe(3)
    const two = [tagged('a', 5000, [A, B]), tagged('b', -2000, [A, B])]
    expect(cut(two, 'together')).toMatchObject({ rows: [], empty: 'too-few', atLeast: 3 })
    const three = [...two, tagged('c', 7000, [B, A])]
    const table = cut(three, 'together')
    expect(table.empty).toBeNull()
    expect(table.rows.map((row) => [row.key, row.label, row.entries, row.wins, row.losses, row.net.value])).toEqual([[key(A, B), `${nameOf(A)} + ${nameOf(B)}`, 3, 2, 1, 10000]])
    expect(table.rows[0]!.average).toMatchObject({ value: 3333, n: 3, tier: 'few' })
  })

  it('counts a trade in every combination it holds', () => {
    const list = [tagged('a', 5000, [A, B, C]), tagged('b', 3000, [A, B, C]), tagged('c', -1000, [A, B, C]), tagged('d', 2000, [A, B]), tagged('e', 100, [A])]
    const table = cut(list, 'together')
    const rows = Object.fromEntries(table.rows.map((row) => [row.key, [row.entries, row.net.value]]))
    expect(rows).toEqual({ [key(A, B)]: [4, 9000], [key(A, C)]: [3, 7000], [key(B, C)]: [3, 7000], [key(A, B, C)]: [3, 7000] })
    // Most trades first; on a tie the pairs before the triple.
    expect(table.rows[0]!.key).toBe(key(A, B))
    expect(table.rows[3]!.key).toBe(key(A, B, C))
    expect(table.overlapping).toBe(true)
  })

  it('never counts a trade twice inside one row', () => {
    const list = [tagged('a', 5000, [A, B, A, B]), tagged('b', 3000, [B, A, B]), tagged('c', -1000, [A, B])]
    const [row] = cut(list, 'together').rows
    expect(row).toMatchObject({ entries: 3, ids: ['a', 'b', 'c'], wins: 2, losses: 1 })
    expect(row!.net.value).toBe(7000)
    expect(cut(list, 'together').overlapping).toBe(false)
  })

  it('leaves out what he did not take, drafts and the Trash, also from the 3', () => {
    const list = [tagged('a', 5000, [A, B]), tagged('b', 3000, [A, B]), tagged('missed', 9000, [A, B], { missed: true }), entry('draft', { ...withConfluences(A, B), draft: true }), entry('gone', withConfluences(A, B), { deletedAt: 5 })]
    expect(cut(list, 'together')).toMatchObject({ rows: [], empty: 'too-few' })
  })

  it('says why there is nothing: no trades, no trade with two confluences, or nothing shared by 3', () => {
    expect(cut([], 'together').empty).toBe('no-trades')
    expect(cut([entry('m', { missed: true })], 'together').empty).toBe('no-trades')
    expect(cut([tagged('a', 100, [A]), tagged('b', 100, [])], 'together').empty).toBe('no-tags')
    expect(cut([tagged('a', 100, [A, B]), tagged('b', 100, [A, C])], 'together').empty).toBe('too-few')
  })
})

describe('the name of a trade', () => {
  it('groups without regard to case, accents or spacing; a trade with no name has none', () => {
    expect(nameKey({ label: 'London  Sweep' })).toBe('london sweep')
    expect(nameKey({ label: ' london sweep ' })).toBe(nameKey({ label: 'LONDON SWEEP' }))
    expect(nameKey({ label: 'Café fade' })).toBe('cafe fade')
    expect(nameKey({})).toBeNull()
    expect(nameKey({ label: '   ' })).toBeNull()
    const ctx = contextFor([], config)
    expect(groupKeysOf(entry('n', { label: 'London Sweep' }), 'name', ctx)).toEqual(['london sweep'])
    expect(groupKeysOf(entry('u'), 'name', ctx)).toEqual(['none'])
  })

  it('shows a name from 2 trades, written as he wrote it most often', () => {
    expect(CUT_AT_LEAST.name).toBe(2)
    const list = [
      trade('a', 100, 4000, { label: 'London sweep' }),
      trade('b', -100, -1500, { label: 'london sweep' }),
      trade('c', 100, 2500, { label: 'London sweep' }),
      trade('d', 100, 900, { label: 'One of a kind' }),
      trade('e', 100, 700)
    ]
    const table = cut(list, 'name')
    expect(table.rows.map((row) => [row.key, row.label, row.entries, row.wins, row.losses, row.net.value])).toEqual([['london sweep', 'London sweep', 3, 2, 1, 5000]])
    expect(table).toMatchObject({ atLeast: 2, empty: null, overlapping: false })
  })

  it('says why there is nothing: no name yet, or no name on 2 trades', () => {
    expect(cut([trade('a', 100, 100)], 'name').empty).toBe('no-tags')
    expect(cut([trade('a', 100, 100, { label: 'One' }), trade('b', 100, 100, { label: 'Other' })], 'name').empty).toBe('too-few')
  })
})

describe('direction, hour of the day and starred', () => {
  const list = [
    trade('a', 100, 4000, { direction: 'long', entryMin: 9 * 60 + 38, starredAt: 1 }),
    trade('b', -100, -1500, { direction: 'short', entryMin: 9 * 60 + 59 }),
    trade('c', 100, 2500, { direction: 'long', entryMin: 10 * 60 }),
    trade('d', 100, 900, { entryMin: null })
  ]

  it('cuts by direction, with a row for the trades that have none', () => {
    expect(cut(list, 'direction').rows.map((row) => [row.label, row.entries, row.net.value])).toEqual([['Long', 2, 6500], ['Short', 1, -1500], ['No direction', 1, 900]])
  })

  it('cuts by the hour on his clock, and only by a time he gave', () => {
    expect(cut(list, 'hour').rows.map((row) => [row.key, row.label, row.entries, row.net.value])).toEqual([['09', '09:00', 2, 2500], ['10', '10:00', 1, 2500], ['none', 'No time', 1, 900]])
  })

  it('cuts by the star; with no starred trade there is nothing to cut by', () => {
    expect(cut(list, 'starred').rows.map((row) => [row.key, row.label, row.entries, row.net.value])).toEqual([['no', 'Not starred', 3, 1900], ['yes', 'Starred', 1, 4000]])
    expect(cut(list.slice(1), 'starred')).toMatchObject({ rows: [], empty: 'no-tags' })
  })
})

describe('every cut', () => {
  it('has the rows of the breakdown for a dimension, unchanged', () => {
    const list = generated(300, config)
    const ctx = contextFor(list, config)
    for (const dim of ['session', 'killzone', 'setup', 'confluence', 'direction', 'market', 'state', 'mistake', 'account', 'plan', 'rule'] as const) {
      expect(cutBreakdown(list, dim, ctx), dim).toMatchObject({ rows: breakdown(list, dim, ctx).rows, order: 'count' })
    }
  })

  it('reads the hours as the clock goes and the weekdays from Monday, whatever each holds; no time comes last', () => {
    const list = generated(300, config)
    const ctx = contextFor(list, config)
    for (const dim of ['hour', 'weekday'] as const) {
      const table = cutBreakdown(list, dim, ctx)
      const plain = breakdown(list, dim, ctx).rows
      expect(table.order).toBe('clock')
      expect([...table.rows].sort((a, b) => (a.key < b.key ? -1 : 1)), dim).toEqual([...plain].sort((a, b) => (a.key < b.key ? -1 : 1)))
    }
    expect(cutBreakdown(list, 'hour', ctx).rows.map((row) => row.key)).toEqual(['09', '10', '11', 'none'])
    expect(cutBreakdown(list, 'weekday', ctx).rows.map((row) => row.key)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri'])
    // Not by count: the busiest hour is not the first row here.
    const late = [trade('a', 100, 100, { entryMin: 14 * 60 }), trade('b', 100, 100, { entryMin: 14 * 60 + 5 }), trade('c', 100, 100, { entryMin: 9 * 60 + 30 }), trade('d', 100, 100)]
    expect(cut(late, 'hour').rows.map((row) => [row.key, row.entries])).toEqual([['09', 1], ['14', 2], ['none', 1]])
  })

  it('shows a tag cut with no tag on any trade as nothing to cut by, and the others with their rows', () => {
    const bare = [trade('a', 100, 100, { entryMin: 600 }), trade('b', -100, -100, { entryMin: 615 })]
    for (const by of ['setup', 'confluence', 'together', 'state', 'mistake', 'starred', 'name', 'plan', 'rule'] as const) expect(cut(bare, by), by).toMatchObject({ rows: [], empty: 'no-tags' })
    for (const by of ['session', 'killzone', 'hour', 'weekday', 'direction', 'market', 'account'] as const) {
      const table = cut(bare, by)
      expect(table.empty, by).toBeNull()
      expect(table.rows.reduce((sum, row) => sum + row.entries, 0), by).toBeGreaterThanOrEqual(2)
    }
  })

  it('has rows whose trades, wins, losses and money are those of its filters applied by hand', () => {
    const base = generated(400, config)
    // Names, stars and a triple seen often, which the generator does not give.
    const names = ['Silver bullet am', 'silver bullet AM', 'Judas swing', 'One off']
    const list = base.map((item, index): Entry => ({ ...item, data: { ...item.data, ...(index % 7 === 0 ? { label: names[index % 3]! } : {}), ...(index === 11 ? { label: names[3]! } : {}), ...(index % 5 === 0 ? { starredAt: 1 } : {}), ...(index % 13 === 0 ? withConfluences(A, B, C) : {}) } }))
    const ctx = contextFor(list, config)
    const lens: Lens = { scope: { type: 'all' }, period: { type: 'all' }, filters: [], unit: 'money' }
    let checked = 0
    for (const by of ['together', 'name', 'direction', 'hour', 'starred', 'confluence', 'session', 'state'] as const) {
      const table = cutBreakdown(list, by, ctx)
      expect(table.rows.length, by).toBeGreaterThan(0)
      for (const row of table.rows) {
        const byHand = filterEntries(list, { ...lens, filters: logFilters([], cutFilters(by, row.key)) }, ctx)
        expect(byHand.map((item) => item.id).sort(), `${by} ${row.key}`).toEqual([...row.ids].sort())
        expect(new Set(row.ids).size, `${by} ${row.key}: no trade twice`).toBe(row.ids.length)
        const overview = computeOverview(byHand, ctx)
        expect([row.entries, row.wins, row.losses, row.breakevens, row.net.value, row.net.n], `${by} ${row.key}`).toEqual([overview.entries, overview.wins, overview.losses, overview.breakevens, overview.net.value, overview.net.n])
        expect(row.winRate, `${by} ${row.key}`).toEqual(overview.winRate)
        expect(row.averageR, `${by} ${row.key}`).toEqual(overview.averageR)
        if (table.atLeast > 1) expect(row.entries, `${by} ${row.key}`).toBeGreaterThanOrEqual(table.atLeast)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(30)
    // Every combination on 3 or more taken trades has its row: nothing is dropped on the way.
    const counts = new Map<string, number>()
    for (const item of list.filter(isCounted)) for (const combo of togetherKeysOf(item.data)) counts.set(combo, (counts.get(combo) ?? 0) + 1)
    const expected = [...counts].filter(([, times]) => times >= 3).map(([combo]) => combo)
    expect(cutBreakdown(list, 'together', ctx).rows.map((row) => row.key).sort()).toEqual(expected.sort())
    expect(expected.some((combo) => togetherIds(combo).length === 3)).toBe(true)
  })

  it('gives the average of the money per trade with its tier, beside the total', () => {
    const list = [...Array.from({ length: 6 }, (_, index) => trade(`w-${index}`, 100, 3000, { direction: 'long' })), ...Array.from({ length: 4 }, (_, index) => trade(`l-${index}`, -100, -2000, { direction: 'long' })), trade('none', 100, null, { direction: 'long' }), trade('s', 100, 5000, { direction: 'short' })]
    const [long, short] = cut(list, 'direction').rows
    expect(long!.net).toMatchObject({ value: 10000, n: 10, fact: true })
    expect(long!.average).toMatchObject({ value: 1000, n: 10, tier: 'early', fact: false, leftOut: [{ reason: 'no-money', count: 1 }] })
    expect(long!.average.low).toBeLessThan(1000)
    expect(long!.average.high).toBeGreaterThan(1000)
    expect(short!.average).toMatchObject({ value: 5000, n: 1, tier: 'few', low: null, high: null })
  })
})

describe('the words of the breakdown', () => {
  it('asks in his words and says what a row is', () => {
    expect(CUT_LEAD).toBe('Break my results down by')
    expect(CUT_LINE).toBe('Each row is the trades that share it, and what they made.')
  })

  it('groups the cuts under When, What, Me and Accounts; the plan and the rules only when he tracks rules', () => {
    expect(cutGroups(false)).toEqual([
      { name: 'When', cuts: ['session', 'killzone', 'hour', 'weekday'] },
      { name: 'What', cuts: ['setup', 'confluence', 'together', 'direction', 'market'] },
      { name: 'Me', cuts: ['state', 'mistake', 'starred', 'name'] },
      { name: 'Accounts', cuts: ['account'] }
    ])
    expect(cutGroups(true).find((group) => group.name === 'Me')!.cuts).toEqual(['state', 'mistake', 'starred', 'name', 'plan', 'rule'])
    expect([offersCut('rule', false), offersCut('rule', true), offersCut('together', false)]).toEqual([false, true, true])
    const all = cutGroups(true).flatMap((group) => group.cuts)
    expect(new Set(all).size).toBe(all.length)
    expect(all.map(cutName)).toEqual(['Session', 'Killzone', 'Hour of the day', 'Day of the week', 'Setup', 'Confluence', 'Confluences together', 'Direction', 'Market', 'State of mind', 'Mistake', 'Starred', 'Name', 'Plan', 'Rule', 'Account'])
  })

  it('opens on his setups, else his confluences, else the session', () => {
    expect(firstCut([trade('a', 100, 100, { setup: config.setups[0]!.id })])).toBe('setup')
    expect(firstCut([tagged('a', 100, [A])])).toBe('confluence')
    expect(firstCut([trade('a', 100, 100)])).toBe('session')
    expect(firstCut([])).toBe('session')
    // What he did not take, a draft and the Trash do not decide it.
    expect(firstCut([entry('m', { setup: config.setups[0]!.id, missed: true }), entry('g', withConfluences(A), { deletedAt: 3 })])).toBe('session')
  })

  it('says what to do when a cut has nothing yet, and nothing when it has rows', () => {
    expect(emptyText({ cut: 'setup', empty: null, atLeast: 1 })).toBeNull()
    expect(emptyText({ cut: 'session', empty: 'no-trades', atLeast: 1 })).toBe('No trades in this view yet.')
    for (const by of cutGroups(true).flatMap((group) => group.cuts)) {
      const text = emptyText({ cut: by, empty: 'no-tags', atLeast: CUT_AT_LEAST[by] ?? 1 })!
      expect(text.length, by).toBeGreaterThan(10)
      expect(text.endsWith('.'), by).toBe(true)
    }
    expect(emptyText({ cut: 'confluence', empty: 'no-tags', atLeast: 1 })).toContain('Write about a day')
    expect(emptyText({ cut: 'together', empty: 'too-few', atLeast: 3 })).toBe('No two confluences are on 3 trades together yet. A combination shows up from 3.')
    expect(emptyText({ cut: 'name', empty: 'too-few', atLeast: 2 })).toContain('No name is on 2 trades yet.')
  })

  it('says what a row needs where rows are left out', () => {
    expect(atLeastText({ cut: 'setup', atLeast: 1 })).toBeNull()
    expect(atLeastText({ cut: 'together', atLeast: 3 })).toBe('Pairs and threes of confluences that at least 3 trades share. A trade is in every combination it holds.')
    expect(atLeastText({ cut: 'name', atLeast: 2 })).toBe('Names that at least 2 trades share.')
  })
})

describe('a combination on named accounts', () => {
  it('adds the money of every account in scope, once per trade', () => {
    const on = (id: string, cents: number): Entry => filed(entry(id, { r: 100, outcome: 'win', legs: [money(cents, 'acct-eval-1'), money(cents, 'acct-pa-1')], ...withConfluences(A, B) }))
    const list = [on('a', 1000), on('b', 2000), on('c', 3000)]
    const [row] = cut(list, 'together').rows
    expect([row!.entries, row!.net.value, row!.net.n]).toEqual([3, 12000, 3])
  })
})
