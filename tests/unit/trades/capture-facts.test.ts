import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { newEntryData, setByHand } from '@shared/trades/reader/apply'
import type { Account, EntryData, EntryRule, JournalConfig, Leg } from '@shared/trades/types'
import { planReading } from '../../../src/renderer/src/trades/box/reading'
import { accountsLine, addChoices, factRows, legDots, listIdFor, netArithmetic, netFact, parsePoints, parseR, planLine } from '../../../src/renderer/src/trades/facts/model'
import { SAMPLE_NOTE } from './corpus'
import { fileMark } from './fixtures'
import { speller } from './harness'

const NOW = Date.UTC(2026, 10, 27, 15, 30)
const account = (id: string, name: string, patch: Partial<Account> = {}): Account => ({ id, name, firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false, ...patch })
const config: JournalConfig = { ...defaultJournalConfig(), accounts: [account('e1', 'Eval 1'), account('e2', 'Eval 2', { color: 'violet' }), account('e3', 'Eval 3', { color: 'pink' }), account('pa', 'PA 1', { kind: 'funded', color: 'amber' })] }
const extras: { today: string; unit: 'money' | 'r'; tells: string[] } = { today: '2026-11-27', unit: 'money', tells: [] }

function counter(): { newId: () => string } {
  let next = 0
  return { newId: () => `id-${++next}` }
}
function read(rawText: string, cfg: JournalConfig = config): EntryData {
  return planReading({ id: 'entry', data: { ...newEntryData(NOW, cfg, null, counter()), draft: false, rawText } }, cfg, [], speller, counter()).data
}
/**
 * The same entry once his copier's file confirmed it: only an import makes a trade (math.ts
 * `isSaidOnly`), so its money is in the lines below only then. What his words alone show is in
 * said-typed.test.ts.
 */
const onFile = (data: EntryData): EntryData => ({ ...data, imported: fileMark('entry', data) })
const leg = (id: string, accountId: string | null, patch: Partial<Leg> = {}): Leg => ({ id, accountId, unnamed: accountId ? null : { count: 3, kind: 'evaluation', firm: null }, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null, ...patch })
const texts = (data: EntryData, row: string, more: Partial<typeof extras & { ruleChips: boolean }> = {}): string[] => factRows(data, config, { ...extras, ...more }).find((item) => item.id === row)?.facts.map((fact) => fact.text) ?? []

const SINGLE = 'took a long on mes at 6104 got in at 942 after ssl got swept, 5 min fvg + mss, stop 96 tp 20, out 6120. 2 cons on all 3 evals. hit tp +2r. felt calm didnt move my stop, think it was a silver bullet idk'

describe('the accounts line', () => {
  it('is from his words when the only reading on last time\'s accounts is one that did not take it', () => {
    const data: EntryData = {
      ...newEntryData(NOW, config, null, counter()),
      draft: false,
      rawText: 'copier didnt fire on the pa',
      legs: [leg('l1', 'e1', { origin: { from: 'default' } }), leg('l2', 'pa', { status: 'copier-missed', origin: { from: 'default' } })],
      reader: { applied: ['leg:copier-missed:pa'], dismissed: [], spans: {} }
    }
    const fact = factRows(data, config, extras).find((row) => row.id === 'accounts')!.facts.find((item) => item.field === 'legs')!
    expect(fact).toMatchObject({ state: 'words', key: 'leg:copier-missed:pa' })
    // Without the reading the same legs are plain defaults.
    const plain = factRows({ ...data, reader: { applied: [], dismissed: [], spans: {} } }, config, extras).find((row) => row.id === 'accounts')!.facts.find((item) => item.field === 'legs')!
    expect(plain).toMatchObject({ state: 'dim', key: null })
  })
})

describe('the rows of one trade', () => {
  const data = onFile(read(SINGLE))

  it('draws only the rows that hold something, each chip saying where it came from', () => {
    const rows = factRows(data, config, { ...extras, ruleChips: true })
    expect(rows.map((row) => row.id)).toEqual(['trade', 'prices', 'result', 'accounts', 'plan', 'mind', 'worked'])
    // The setup he was not sure of ("think it was a silver bullet idk") is asked in the Not sure row, not drawn here.
    expect(texts(data, 'trade')).toEqual(['MES', 'Long', '5m', 'Liquidity sweep', 'Sell-side liquidity', 'FVG 5m', 'MSS'])
    expect(texts(data, 'prices')).toEqual(['In 6104.00', '9:42', 'Stop 6096.00', 'Target 6120.00', 'Out 6120.00'])
    expect(texts(data, 'mind')).toEqual(['Calm'])
    const market = rows[0]!.facts[0]!
    expect(market).toMatchObject({ id: 'instrument', field: 'instrument', state: 'words', key: 'instrument:MES' })
    expect(rows.find((row) => row.id === 'worked')!.facts.every((fact) => fact.field === null && fact.state === 'dim')).toBe(true)
    expect(texts(data, 'worked')).toEqual(['NY AM (from 9:42)', 'NY AM killzone', 'Planned 2R'])
  })

  it('a value set by hand is plain and has no key; a rule his words answered is a chip only on the receipt', () => {
    const hand = setByHand(data, 'stopPrice', 609500, config)
    const stop = factRows(hand, config, extras).find((row) => row.id === 'prices')!.facts.find((fact) => fact.id === 'stopPrice')!
    expect(stop).toMatchObject({ text: 'Stop 6095.00', state: 'plain', key: null })
    expect(texts(data, 'plan')).toEqual([])
    expect(texts(data, 'plan', { ruleChips: true })).toEqual(['Liquidity swept first: followed', 'Did not move the stop: followed'])
    expect(planLine(data)).toBe('2 of 2 followed · 3 open')
  })

  it('says the accounts in one line and shows the arithmetic math.ts did', () => {
    expect(accountsLine(data, config, 'money')).toBe('Eval 1, Eval 2, Eval 3 × 2 MES, +$160 each')
    expect(netFact(data, config, 'money')).toMatchObject({ text: '+$480 across 3 accounts, before fees', state: 'plain', key: null })
    expect(netArithmetic(data, config)).toEqual(['16 pts × $5 × 2 × 3 accounts = +$480, before fees'])
    // The size is in the line, so it is not said twice.
    expect(texts(data, 'accounts')).toEqual(['Eval 1, Eval 2, Eval 3 × 2 MES, +$160 each'])
    expect(legDots(data, config).map((dot) => dot.color)).toEqual(['blue', 'violet', 'pink'])
  })

  it('with the lens on R no dollar figure is written anywhere', () => {
    expect(accountsLine(data, config, 'r')).toBe('Eval 1, Eval 2, Eval 3 × 2 MES')
    expect(netFact(data, config, 'r')).toBeNull()
    expect(texts(data, 'result', { unit: 'r' })).toEqual(['Win', '+2R'])
  })

  it('a worked-out result is dim until he sets one', () => {
    // Once his copier's file confirmed it: a trade only said has no result worked out (said-typed.test.ts).
    const bare = onFile(read('long es 6100 stop 6090 out 6110'))
    const result = factRows(bare, config, extras).find((row) => row.id === 'result')!.facts
    expect(result.map((fact) => [fact.text, fact.state])).toEqual([
      ['Win', 'dim'],
      ['+1R', 'dim']
    ])
  })
})

describe('a run', () => {
  const data = onFile(read(SAMPLE_NOTE))

  it('has no prices: the window, the count and the money', () => {
    const rows = factRows(data, config, extras)
    expect(rows.find((row) => row.id === 'prices')).toMatchObject({ label: 'Run' })
    expect(texts(data, 'prices')).toEqual(['Tue Nov 24', '9:35–10:20', '6–7 trades'])
    expect(texts(data, 'result')).toEqual(['+$1,275 across 3 accounts'])
    expect(netFact(data, config, 'money')).toMatchObject({ state: 'words', key: 'pnl:127500/total' })
    expect(netArithmetic(data, config)).toEqual(['+$1,275 from your words across 3 accounts, split by size'])
  })
})

describe('the accounts line', () => {
  const base = onFile(newEntryData(NOW, config, null, counter()))

  it('counts unnamed accounts in words and splits money that divides', () => {
    const data: EntryData = { ...base, contracts: 2, instrument: 'MES', legs: [leg('l1', null, { netCents: 48000, netFrom: 'typed' })] }
    expect(accountsLine(data, config, 'money')).toBe('3 evals × 2 MES, +$160 each')
    expect(legDots(data, config)).toEqual([
      { id: 'l1:0', color: null },
      { id: 'l1:1', color: null },
      { id: 'l1:2', color: null }
    ])
  })

  it('falls back to a count past three names, and to a total when the shares differ', () => {
    const data: EntryData = { ...base, legs: [leg('a', 'e1', { netCents: 10000, netFrom: 'typed' }), leg('b', 'e2', { netCents: 10000, netFrom: 'typed' }), leg('c', 'e3', { netCents: 10000, netFrom: 'typed' }), leg('d', 'pa', { netCents: -5000, netFrom: 'typed' })] }
    expect(accountsLine(data, config, 'money')).toBe('4 accounts, +$250 in total')
    expect(netArithmetic(data, config)).toEqual(['+$250 as typed across 4 accounts'])
  })

  it('says when an account did not take it, and nothing when there are no legs', () => {
    const data: EntryData = { ...base, legs: [leg('a', 'e1'), leg('b', 'e2', { status: 'skipped' })] }
    expect(accountsLine(data, config, 'money')).toBe('Eval 1, 1 not taken')
    expect(accountsLine(base, config, 'money')).toBe('')
    expect(netArithmetic(base, config)).toEqual([])
  })
})

describe('what can still be added', () => {
  it('offers the empty fields of each row; lists always take one more', () => {
    const empty = newEntryData(NOW, config, null, counter())
    const choices = addChoices(empty)
    expect(choices.map((group) => group.row)).toEqual(['trade', 'prices', 'result', 'accounts', 'mind', 'mistakes'])
    expect(choices[0]!.choices.map((choice) => choice.label)).toEqual(['Market', 'Direction', 'Timeframe', 'Setup', 'Confluence', 'Bias', 'Session', 'Did not take it'])
    const full = read(SINGLE)
    expect(addChoices(full).find((group) => group.row === 'trade')!.choices.map((choice) => choice.label)).toEqual(['Timeframe', 'Setup', 'Confluence', 'Bias', 'Session', 'Did not take it'])
    expect(addChoices(full).find((group) => group.row === 'prices')!.choices.map((choice) => choice.label)).toEqual(['Time out', 'Day'])
    const run = read(SAMPLE_NOTE)
    expect(addChoices(run).find((group) => group.row === 'prices')!.choices.map((choice) => choice.label)).toEqual(['Winners', 'Losers', 'Breakeven'])
  })
})

describe('typed values', () => {
  it('reads R as he types it', () => {
    expect(parseR('2')).toBe(200)
    expect(parseR('+2.3')).toBe(230)
    expect(parseR('-1')).toBe(-100)
    expect(parseR('−0.5r')).toBe(-50)
    expect(parseR('1,25R')).toBe(125)
    expect(parseR('-0')).toBe(0)
    expect(parseR('two')).toBeNull()
    expect(parseR('1.234')).toBeNull()
    expect(parseR('')).toBeNull()
  })

  it('reads signed points', () => {
    expect(parsePoints('22')).toBe(2200)
    expect(parsePoints('-4.25')).toBe(-425)
    expect(parsePoints('+16 pts')).toBe(1600)
    expect(parsePoints('abc')).toBeNull()
  })

  it('makes a short, unique id for a new list item', () => {
    expect(listIdFor('Opening Range Break!', [])).toBe('opening-range-break')
    expect(listIdFor('FVG', [{ id: 'fvg' }, { id: 'fvg-2' }])).toBe('fvg-3')
    expect(listIdFor('???', [])).toBe('item')
  })
})

describe('legs that carry their own sizes', () => {
  const base: EntryData = { ...newEntryData(NOW, config, null, counter()), instrument: 'MES', contracts: 2 }
  const sizes = (data: EntryData): string[] => factRows(data, config, extras).find((row) => row.id === 'accounts')?.facts.map((fact) => fact.text) ?? []

  it('say each size beside named accounts, and the entry size is not a chip of its own', () => {
    const data: EntryData = { ...base, legs: [leg('a', 'e1', { contracts: 2 }), leg('b', 'e2', { contracts: 2 }), leg('c', 'pa', { contracts: 1 })] }
    expect(sizes(data)).toEqual(['Eval 1, Eval 2, PA 1', '2 · 2 · 1 contracts'])
    expect(sizes(data).join(' ')).not.toMatch(/(^|\s)2 contracts/)
  })

  it('add up past three accounts or with accounts not named yet', () => {
    const data: EntryData = { ...base, legs: [leg('a', 'e1', { contracts: 2 }), leg('b', 'e2', { contracts: 2 }), leg('c', 'e3', { contracts: 2 }), leg('d', 'pa', { contracts: 1 })] }
    expect(sizes(data)).toEqual(['4 accounts', '7 contracts on 4 accounts'])
    const unnamed: EntryData = { ...base, legs: [leg('u', null, { contracts: 1 }), leg('a', 'e1', { contracts: 3 })] }
    expect(sizes(unnamed)).toEqual(['4 accounts', '6 contracts on 4 accounts'])
  })

  it('of one size are said in the line, never contradicted by the entry size', () => {
    const data: EntryData = { ...base, contracts: 1, legs: [leg('a', 'e1', { contracts: 2 }), leg('b', 'e2', { contracts: 2 })] }
    expect(sizes(data)).toEqual(['Eval 1, Eval 2 × 2 MES'])
  })

  it('leave the entry size as a chip while no leg has a size of its own', () => {
    const data: EntryData = { ...base, legs: [leg('a', 'e1'), leg('b', 'e2')] }
    expect(sizes(data)).toEqual(['Eval 1, Eval 2 × 2 MES'])
    expect(sizes({ ...base, legs: [] })).toEqual(['2 contracts'])
  })
})

describe('the plan line', () => {
  const rule = (ruleId: string, answer: EntryRule['answer']): EntryRule => ({ ruleId, text: ruleId, answer })

  it('says the rules left open beside the answered ones, so one answer never reads as the whole plan', () => {
    expect(planLine({ rules: [rule('a', 'followed'), rule('b', null), rule('c', null), rule('d', null), rule('e', null)] })).toBe('1 of 1 followed · 4 open')
    expect(planLine({ rules: [rule('a', 'followed'), rule('b', 'na'), rule('c', 'broken')] })).toBe('1 of 2 followed')
    expect(planLine({ rules: [rule('a', null)] })).toBe('')
  })
})

describe('the row of prices and times', () => {
  const label = (data: EntryData): string | undefined => factRows(data, config, extras).find((row) => row.id === 'prices')?.label
  const base = newEntryData(NOW, config, null, counter())

  it('is named for what it holds: times alone are not prices', () => {
    expect(label({ ...base, entryMin: 640, exitMin: 646 })).toBe('Entry & exit')
    expect(label({ ...base, entryPrice: 2148000, entryMin: 640 })).toBe('Entry & exit')
    expect(label({ ...base, entryPrice: 2148000, stopPrice: 2150000 })).toBe('Prices')
    expect(label({ ...base, day: '2026-11-25', origins: { day: { from: 'words', key: 'day:2026-11-25' } } })).toBe('Day')
  })
})
