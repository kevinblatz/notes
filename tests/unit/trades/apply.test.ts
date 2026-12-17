import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { entryNet } from '@shared/trades/math'
import { applySuggestions, chooseAlternative, dismissSuggestion, hasTradeFacts, newEntryData, provenanceOf, readInto, ruleFromWords, setByHand, settleDefaults, takeBack, withdrawKeys } from '@shared/trades/reader/apply'
import { readEntry, reconcile, type Field, type Suggestion } from '@shared/trades/reader/read'
import type { Account, EntryData, JournalConfig, Leg } from '@shared/trades/types'
import { ACCOUNTS, CORPUS, GROUPS } from './corpus'
import { fileMark } from './fixtures'
import { blankData, journalContext, leg, NOW } from './harness'

/** His accounts as the journal stores them (the corpus keeps them in the reader's shape). */
function configWithAccounts(): JournalConfig {
  const config = defaultJournalConfig()
  config.accounts = ACCOUNTS.map((account): Account => ({ id: account.id, name: account.name, firm: account.firm ?? '', kind: account.kind, sizeCents: account.size === null ? null : account.size * 100, color: 'blue', archived: account.archived }))
  config.groups = GROUPS.map((group) => ({ id: group.id, name: group.name, members: group.accountIds.map((accountId) => ({ accountId, contracts: null })) }))
  return config
}

/** Ids that count up, so two runs of the same steps give the same entry. */
function counter(prefix = 'made'): { newId: () => string } {
  let next = 0
  return { newId: () => `${prefix}-${String(++next).padStart(4, '0')}` }
}

const config = defaultJournalConfig()
const sug = (field: Field, valueKey: string, value: unknown, patch: Partial<Suggestion> = {}): Suggestion => ({ key: `${field}:${valueKey}`, field, value, label: valueKey, confidence: 'high', spans: [{ from: 0, to: 4 }], why: 'test', ...patch })
const fresh = (patch: Partial<EntryData> = {}): EntryData => ({ ...newEntryData(NOW, config, null, counter('new')), draft: false, ...patch })
/**
 * The money on an entry's legs as the journal adds it up once his copier's file has confirmed the
 * trade. His words alone count nowhere (math.ts `isSaidOnly`), so the sum the words put on the
 * legs is read through the file's mark.
 */
const sumOnFile = (data: EntryData, cfg: JournalConfig): number => entryNet({ ...data, imported: fileMark('entry', data) }, { type: 'all' }, cfg).cents
const apply = (data: EntryData, suggestions: Suggestion[], cfg: JournalConfig = config): EntryData => applySuggestions(data, suggestions, cfg, counter())
const words = (key: string): { from: 'words'; key: string } => ({ from: 'words', key })
const wordsKey = (item: Leg): string | null => (item.origin?.from === 'words' ? item.origin.key ?? null : null)

describe('a new entry', () => {
  it('starts as a draft with today’s trading day, the active rules unanswered, and nothing else', () => {
    const data = newEntryData(NOW, config)
    expect(data).toEqual(
      blankData({
        draft: true,
        rules: [
          { ruleId: 'sweep-first', text: 'Liquidity swept first', answer: null },
          { ruleId: 'killzone', text: 'Waited for the killzone', answer: null },
          { ruleId: 'htf-bias', text: 'HTF bias aligned', answer: null },
          { ruleId: 'risk-planned', text: 'Risk as planned', answer: null },
          { ruleId: 'no-move-stop', text: 'Did not move the stop', answer: null }
        ],
        origins: { day: { from: 'default' } }
      })
    )
    // The In time is never filled silently.
    expect(data.entryMin).toBeNull()
    expect(data.instrument).toBeNull()
  })

  it('takes the day from the journal’s clock: Sunday evening is Monday', () => {
    expect(newEntryData(Date.UTC(2026, 10, 29, 23, 30), config).day).toBe('2026-11-30')
    expect(newEntryData(Date.UTC(2026, 10, 26, 2, 0), config).day).toBe('2026-11-26')
    const tokyo = defaultJournalConfig()
    tokyo.profile.timeZone = 'Asia/Tokyo'
    expect(newEntryData(Date.UTC(2026, 10, 26, 2, 0), tokyo).day).toBe('2026-11-26')
    expect(newEntryData(Date.UTC(2026, 10, 25, 14, 0), tokyo).day).toBe('2026-11-26')
  })

  it('leaves archived and inactive rules off', () => {
    const own = defaultJournalConfig()
    own.rules[1]!.archived = true
    own.rules[4]!.active = false
    expect(newEntryData(NOW, own).rules.map((rule) => rule.ruleId)).toEqual(['sweep-first', 'htf-bias', 'risk-planned'])
  })

  it('carries over the accounts and size of the last entry with legs: statuses reset, no results, marked as a default', () => {
    const cfg = configWithAccounts()
    const last = blankData({
      contracts: 2,
      legs: [
        leg('leg-old-1', 'apex1', { netCents: 16000, netFrom: 'split', feesCents: 300, origin: words('accounts:ids:apex1,apex2') }),
        leg('leg-old-2', 'apex2', { status: 'copier-missed', contracts: 3 }),
        leg('leg-old-3', 'old', { netCents: 100 }),
        leg('leg-old-4', 'gone-account'),
        leg('leg-old-5', null, { unnamed: { count: 2, kind: 'funded', firm: 'Apex' }, instrument: 'MNQ', netCents: -500, netFrom: 'typed' })
      ]
    })
    const data = newEntryData(NOW, cfg, last, counter('new'))
    expect(data.legs).toEqual([
      leg('new-0001', 'apex1', { origin: { from: 'default' } }),
      leg('new-0002', 'apex2', { contracts: 3, origin: { from: 'default' } }),
      leg('new-0003', null, { unnamed: { count: 2, kind: 'funded', firm: 'Apex' }, instrument: 'MNQ', origin: { from: 'default' } })
    ])
    expect(data.contracts).toBe(2)
    expect(data.origins).toEqual({ day: { from: 'default' }, contracts: { from: 'default' } })
    // An entry is accepted as well as its data, and the last entry is not changed.
    expect(newEntryData(NOW, cfg, { id: 'entry-0001', revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null, data: last }, counter('new')).legs).toEqual(data.legs)
    expect(last.legs[0]!.netCents).toBe(16000)
    // No legs carried: no size carried either.
    expect(newEntryData(NOW, config, blankData({ contracts: 2, legs: [leg('leg-old-4', 'gone-account')] })).contracts).toBeNull()
  })
})

describe('defaults that wait for the reading', () => {
  const cfg = configWithAccounts()
  const last = blankData({ contracts: 2, legs: [leg('leg-old-1', 'apex1'), leg('leg-old-2', 'apex2')] })
  const start = (): EntryData => newEntryData(NOW, cfg, last, counter('new'))
  const settled = (text: string, lastInstrument: string | null = 'MES', from: EntryData = start()): EntryData => settleDefaults(from, readEntry(text, journalContext(cfg, [], { lastInstrument })), lastInstrument, cfg, counter())

  it('keeps last time’s accounts and size while the paragraph says nothing about either', () => {
    const data = settled('took a long at 6104 after the sweep, hit tp')
    expect(data.legs.map((item) => item.accountId)).toEqual(['apex1', 'apex2'])
    expect(data.contracts).toBe(2)
  })

  it('drops both as soon as the paragraph says anything about accounts or size, even unsure', () => {
    for (const text of ['long es 6104, 3 cons, hit tp', 'long es at 6104 on the PA, hit tp', 'long es 6104 across 3 accounts', 'long es, i think 3 contracts']) {
      const data = settled(text)
      expect(data.legs, text).toEqual([])
      expect(data.contracts, text).toBeNull()
      expect(data.origins.contracts, text).toBeUndefined()
    }
  })

  it('drops last time’s accounts, size and instrument when the words hold no trade at all; the day and the rules stay', () => {
    for (const text of ['honestly idk whats wrong with me today, felt anxous all morning ... tired, didnt sleep good', 'rough day mentally, frustrated with myself', 'just a note: need to journal more']) {
      const data = settled(text, 'MES', { ...start(), rawText: text })
      expect([data.legs, data.contracts, data.instrument, data.origins.instrument], text).toEqual([[], null, null, undefined])
      expect(data.day, text).toBe(start().day)
      expect(data.rules, text).toEqual(start().rules)
    }
    // Through the step behind Enter: his feelings are filled, nothing else.
    const read = readInto({ ...start(), rawText: 'honestly idk whats wrong with me today, felt anxous all morning ... tired, didnt sleep good' }, journalContext(cfg, [], { lastInstrument: 'MES' }), cfg, counter())
    expect([read.data.legs, read.data.instrument, read.data.contracts]).toEqual([[], null, null])
    expect(read.data.states.map((state) => state.id)).toEqual(['anxious', 'tired'])
    // One fact of a trade, read or typed by hand, keeps them.
    expect(settled('felt anxious, took a long at 6104', 'MES', { ...start(), rawText: 'felt anxious, took a long at 6104' }).legs.map((item) => item.accountId)).toEqual(['apex1', 'apex2'])
    expect(settled('felt anxious all morning', 'MES', { ...setByHand(start(), 'direction', 'long'), rawText: 'felt anxious all morning' }).legs.map((item) => item.accountId)).toEqual(['apex1', 'apex2'])
    // An empty paragraph (a picture only) keeps them too.
    expect(settled('').legs.map((item) => item.accountId)).toEqual(['apex1', 'apex2'])
  })

  it('tells whether an entry holds a trade fact, leaving defaults, the day, rules and feelings out', () => {
    const cfg = configWithAccounts()
    const carried = newEntryData(NOW, cfg, blankData({ contracts: 2, legs: [leg('leg-old-1', 'apex1')] }), counter('new'))
    expect(hasTradeFacts(carried)).toBe(false)
    expect(hasTradeFacts({ ...carried, instrument: 'MES', origins: { ...carried.origins, instrument: { from: 'default' } } })).toBe(false)
    expect(hasTradeFacts({ ...carried, states: [{ id: 'anxious', phase: null }], mistakes: [{ id: 'chased' }], rules: carried.rules.map((rule) => ({ ...rule, answer: 'followed' as const })) })).toBe(false)
    expect(hasTradeFacts({ ...carried, instrument: 'MES', origins: { ...carried.origins, instrument: words('instrument:MES') } })).toBe(true)
    expect(hasTradeFacts({ ...carried, entryMin: 600 })).toBe(true)
    expect(hasTradeFacts({ ...carried, kind: 'run', origins: { ...carried.origins, kind: words('kind:run') } })).toBe(true)
    expect(hasTradeFacts({ ...carried, confluences: [{ id: 'fvg', tf: null }] })).toBe(true)
    expect(hasTradeFacts({ ...carried, legs: [leg('mine', 'pa1')] })).toBe(true)
    expect(hasTradeFacts({ ...carried, contracts: 3, origins: { ...carried.origins, contracts: words('contracts:3') } })).toBe(true)
  })

  it('never drops legs or a size he set by hand', () => {
    const own = setByHand(setByHand(start(), 'contracts', 4), 'legs', [leg('leg-mine-1', 'pa1')])
    const data = settled('long es 6104, 3 cons on both evals, hit tp', 'MES', own)
    expect(data.legs).toEqual([leg('leg-mine-1', 'pa1')])
    expect(data.contracts).toBe(4)
  })

  it('puts in the last instrument, dim, when the paragraph names none and every price fits it', () => {
    expect(settled('took a long at 6104 stop 6096, hit tp').instrument).toBe('MES')
    expect(settled('took a long at 6104 stop 6096, hit tp').origins.instrument).toEqual({ from: 'default' })
    expect(settled('felt calm, hit tp').instrument).toBe('MES')
    // No last entry: nothing to carry.
    expect(settled('took a long at 6104 stop 6096, hit tp', null).instrument).toBeNull()
  })

  it('does not when an instrument is named, a choice is offered, or a price is off its scale', () => {
    expect(settled('took a long on nq at 21450, hit tp').instrument).toBeNull()
    expect(settled('up 300 on the micros').instrument).toBeNull()
    // 21450 is no ES price: the reader offers NQ or MNQ instead.
    expect(settled('took a long at 21450 stop 21430, hit tp').instrument).toBeNull()
  })

  it('takes its default back when the next reading names an instrument, and leaves his own alone', () => {
    const first = settled('took a long at 6104 stop 6096, hit tp')
    expect(settled('took a long on es at 6104 stop 6096, hit tp', 'MES', first).instrument).toBeNull()
    const own = setByHand(first, 'instrument', 'ES')
    expect(settled('took a long on nq at 21450, hit tp', 'MES', own).instrument).toBe('ES')
    // A default once put in is not swapped when the last instrument has since changed.
    expect(settled('took a long at 6104 stop 6096, hit tp', 'ES', first).instrument).toBe('MES')
    // A default he cleared by hand is not put back.
    const cleared = setByHand(first, 'instrument', null)
    expect(settled('took a long at 6104 stop 6096, hit tp', 'MES', cleared).instrument).toBeNull()
  })
})

describe('every field mapping', () => {
  it('fills the single-valued fields, each with its origin, key and words', () => {
    const cases: Array<[Suggestion, Partial<EntryData>, keyof EntryData['origins']]> = [
      [sug('kind', 'run', 'run'), { kind: 'run' }, 'kind'],
      [sug('missed', 'true', true), { missed: true }, 'missed'],
      [sug('date', '2026-11-25', '2026-11-25'), { day: '2026-11-25' }, 'day'],
      [sug('instrument', 'MNQ', 'MNQ'), { instrument: 'MNQ' }, 'instrument'],
      [sug('direction', 'short', 'short'), { direction: 'short' }, 'direction'],
      [sug('bias', 'bearish', 'bearish'), { bias: 'bearish' }, 'bias'],
      [sug('session', 'ny-am', 'ny-am'), { session: 'ny-am' }, 'session'],
      [sug('setup', 'silver-bullet', 'silver-bullet'), { setup: 'silver-bullet' }, 'setup'],
      [sug('outcome', 'loss', 'loss'), { outcome: 'loss' }, 'outcome'],
      [sug('r', '230', 2.3), { r: 230 }, 'r'],
      [sug('r', '-100', -1), { r: -100 }, 'r'],
      [sug('risk', '15000', 15000), { riskCents: 15000 }, 'risk'],
      [sug('entryPrice', '610425', 610425), { entryPrice: 610425 }, 'entryPrice'],
      [sug('stopPrice', '609600', 609600), { stopPrice: 609600 }, 'stopPrice'],
      [sug('targetPrice', '613000', 613000), { targetPrice: 613000 }, 'targetPrice'],
      [sug('exitPrice', '612025', 612025), { exitPrice: 612025 }, 'exitPrice'],
      [sug('stopDistance', '1000:points', { value: 10, unit: 'points' }), { stopDistance: 1000 }, 'stopDistance'],
      [sug('stopDistance', '1200:ticks', { value: 12, unit: 'ticks' }), { stopDistance: 300 }, 'stopDistance'],
      [sug('resultPoints', '2200:points', { value: 22, unit: 'points' }), { resultPoints: 2200 }, 'resultPoints'],
      [sug('resultPoints', '-450:points', { value: -4.5, unit: 'points' }), { resultPoints: -450 }, 'resultPoints'],
      [sug('resultPoints', '-800:ticks', { value: -8, unit: 'ticks' }), { resultPoints: -200 }, 'resultPoints'],
      [sug('entryTime', '09:42', '09:42'), { entryMin: 582 }, 'entryMin'],
      [sug('exitTime', '10:05', '10:05'), { exitMin: 605 }, 'exitMin'],
      [sug('window', '08:45-09:30', { from: '08:45', to: '09:30' }), { windowStartMin: 525, windowEndMin: 570 }, 'window'],
      [sug('tradeCount', '4-5', { min: 4, max: 5 }), { tradeCountMin: 4, tradeCountMax: 5 }, 'tradeCount'],
      [sug('winners', '4', 4), { winners: 4 }, 'winners'],
      [sug('losers', '2', 2), { losers: 2 }, 'losers'],
      [sug('breakevens', '1', 1), { breakevens: 1 }, 'breakevens'],
      [sug('contracts', '10/trade', { count: 10, per: 'trade' }), { contracts: 10 }, 'contracts'],
      [sug('contracts', '2/account', { count: 2, per: 'account' }), { contracts: 2 }, 'contracts'],
      [sug('contracts', '3', { count: 3, per: null }), { contracts: 3 }, 'contracts']
    ]
    for (const [suggestion, expected, field] of cases) {
      const data = apply(fresh(), [suggestion])
      expect(data, suggestion.key).toMatchObject(expected)
      expect(data.origins[field], suggestion.key).toEqual(words(suggestion.key))
      expect(data.reader.applied, suggestion.key).toEqual([suggestion.key])
      expect(data.reader.spans, suggestion.key).toEqual({ [suggestion.key]: [{ from: 0, to: 4 }] })
    }
  })

  it('passes over a value the journal cannot hold, and records nothing for it', () => {
    const bad: Suggestion[] = [
      sug('instrument', 'CL', 'CL'),
      sug('direction', 'sideways', 'sideways'),
      sug('date', '2026-02-30', '2026-02-30'),
      sug('session', 'sydney', 'sydney'),
      sug('setup', 'not-on-his-list', 'not-on-his-list'),
      sug('entryPrice', '0', 0),
      sug('entryTime', '25:00', '25:00'),
      sug('window', 'x', { from: '08:45' }),
      sug('tradeCount', '5-4', { min: 5, max: 4 }),
      sug('winners', '-1', -1),
      sug('contracts', '0', { count: 0, per: null }),
      sug('stopDistance', '0:points', { value: 0, unit: 'points' }),
      sug('timeframe', '10m', '10m'),
      sug('confluence', 'nope', { id: 'nope', tf: null }),
      sug('mindset', 'nope', { id: 'nope', phase: null }),
      sug('mistake', 'nope', 'nope'),
      sug('rule', 'nope:followed', { id: 'nope', status: 'followed' }),
      sug('pnl', 'lots', { cents: 1, per: null })
    ]
    const start = fresh()
    expect(apply(start, bad)).toEqual(start)
  })

  it('adds timeframes, confluences, states and mistakes to their lists', () => {
    const data = apply(fresh(), [
      sug('timeframe', '15m', '15m'),
      sug('timeframe', '1m', '1m'),
      sug('confluence', 'fvg', { id: 'fvg', tf: '5m' }),
      sug('confluence', 'sweep', { id: 'sweep', tf: null }),
      sug('mindset', 'anxious@before', { id: 'anxious', phase: 'before' }),
      sug('mindset', 'anxious@during', { id: 'anxious', phase: 'during' }),
      sug('mindset', 'calm', { id: 'calm', phase: null }),
      sug('mistake', 'chased', 'chased')
    ])
    // Timeframes stay smallest first.
    expect(data.timeframes).toEqual([{ id: '1m', origin: words('timeframe:1m') }, { id: '15m', origin: words('timeframe:15m') }])
    expect(data.confluences).toEqual([{ id: 'fvg', tf: '5m', origin: words('confluence:fvg') }, { id: 'sweep', tf: null, origin: words('confluence:sweep') }])
    expect(data.states).toEqual([
      { id: 'anxious', phase: 'before', origin: words('mindset:anxious@before') },
      { id: 'anxious', phase: 'during', origin: words('mindset:anxious@during') },
      { id: 'calm', phase: null, origin: words('mindset:calm') }
    ])
    expect(data.mistakes).toEqual([{ id: 'chased', origin: words('mistake:chased') }])
    expect(data.reader.applied).toHaveLength(8)
  })

  it('answers one rule, then every unanswered one', () => {
    const data = apply(fresh(), [sug('rulesAll', 'followed', 'followed'), sug('rule', 'no-move-stop:broken', { id: 'no-move-stop', status: 'broken' })])
    expect(data.rules.map((rule) => [rule.ruleId, rule.answer, rule.origin])).toEqual([
      ['sweep-first', 'followed', words('rulesAll:followed')],
      ['killzone', 'followed', words('rulesAll:followed')],
      ['htf-bias', 'followed', words('rulesAll:followed')],
      ['risk-planned', 'followed', words('rulesAll:followed')],
      ['no-move-stop', 'broken', words('rule:no-move-stop:broken')]
    ])
    // A "followed or broken?" mention fills nothing until one side is picked.
    const mention = sug('rule', 'killzone:mentioned', { id: 'killzone', status: null }, { confidence: 'medium', alternatives: [{ key: 'rule:killzone:followed', value: { id: 'killzone', status: 'followed' }, label: 'Followed' }, { key: 'rule:killzone:broken', value: { id: 'killzone', status: 'broken' }, label: 'Broken' }] })
    expect(apply(fresh(), [mention])).toEqual(fresh())
    const picked = chooseAlternative(mention, 'rule:killzone:broken')!
    expect(apply(fresh(), [picked]).rules[1]).toEqual({ ruleId: 'killzone', text: 'Waited for the killzone', answer: 'broken', origin: words('rule:killzone:broken') })
    expect(chooseAlternative(mention, 'rule:killzone:maybe')).toBeNull()
  })

  it('sets contracts said "in total" per account only when the accounts are known and it divides', () => {
    const cfg = configWithAccounts()
    const accounts = sug('accounts', 'count:3', { count: 3, kind: null, firm: null, size: null, ids: null })
    expect(apply(fresh(), [accounts, sug('contracts', '6/total', { count: 6, per: 'total' })], cfg).contracts).toBe(2)
    expect(apply(fresh(), [accounts, sug('contracts', '10/total', { count: 10, per: 'total' })], cfg).contracts).toBeNull()
    expect(apply(fresh(), [sug('contracts', '10/total', { count: 10, per: 'total' })], cfg).contracts).toBe(10)
  })

  it('builds named legs when the words pin his accounts down, else counted ones', () => {
    const cfg = configWithAccounts()
    const named = apply(fresh(), [sug('accounts', 'ids:apex1,apex2,ts1', { count: 3, kind: 'evaluation', firm: null, size: null, ids: ['apex1', 'apex2', 'ts1'] })], cfg)
    expect(named.legs).toEqual([
      leg('made-0001', 'apex1', { origin: words('accounts:ids:apex1,apex2,ts1') }),
      leg('made-0002', 'apex2', { origin: words('accounts:ids:apex1,apex2,ts1') }),
      leg('made-0003', 'ts1', { origin: words('accounts:ids:apex1,apex2,ts1') })
    ])
    const counted = apply(fresh(), [sug('accounts', 'count:3:evaluation:apex', { count: 3, kind: 'evaluation', firm: 'apex', size: null, ids: null })], cfg)
    expect(counted.legs).toEqual([leg('made-0001', null, { unnamed: { count: 3, kind: 'evaluation', firm: 'Apex' }, origin: words('accounts:count:3:evaluation:apex') })])
    // A kind with no number: one account is all that was said.
    const bare = apply(fresh(), [sug('accounts', 'count:?:funded', { count: null, kind: 'funded', firm: null, size: null, ids: null })], cfg)
    expect(bare.legs[0]!.unnamed).toEqual({ count: 1, kind: 'funded', firm: null })
    // Applying the same reading again keeps the same legs (their ids do not churn).
    expect(apply(named, [sug('accounts', 'ids:apex1,apex2,ts1', { count: 3, kind: 'evaluation', firm: null, size: null, ids: ['apex1', 'apex2', 'ts1'] })], cfg)).toEqual(named)
  })

  it('builds a leg for each group of accounts told apart, with its own size and result', () => {
    const cfg = configWithAccounts()
    const data = apply(fresh(), [
      sug('leg', 'pa1,pa2:3:', { ids: ['pa1', 'pa2'], kind: 'funded', firm: null, count: 2, contracts: 3, pnlCents: null }),
      sug('leg', 'kind=evaluation:2:-25001', { ids: null, kind: 'evaluation', firm: 'apex', count: 2, contracts: 2, pnlCents: -25001 }),
      sug('leg', 'apex1,apex2::45001', { ids: ['apex1', 'apex2'], kind: null, firm: null, count: 2, contracts: null, pnlCents: 45001 })
    ], cfg)
    expect(data.legs).toEqual([
      leg('made-0001', 'pa1', { contracts: 3, origin: words('leg:pa1,pa2:3:') }),
      leg('made-0002', 'pa2', { contracts: 3, origin: words('leg:pa1,pa2:3:') }),
      leg('made-0003', null, { unnamed: { count: 2, kind: 'evaluation', firm: 'Apex' }, contracts: 2, netCents: -25001, netFrom: 'typed', origin: words('leg:kind=evaluation:2:-25001') }),
      leg('made-0004', 'apex1', { netCents: 22501, netFrom: 'split', origin: words('leg:apex1,apex2::45001') }),
      leg('made-0005', 'apex2', { netCents: 22500, netFrom: 'split', origin: words('leg:apex1,apex2::45001') })
    ])
    // A total read beside them is recorded as read, and does not overwrite what each leg said.
    const total = apply(data, [sug('pnl', '20000/total', { cents: 20000, per: 'total' })], cfg)
    expect(total.legs).toEqual(data.legs)
    expect(total.reader.applied).toContain('pnl:20000/total')
  })

  it('puts an account that did not take it beside the others, with its status and never money or size', () => {
    const cfg = configWithAccounts()
    const skipped = sug('leg', 'skipped:pa2', { ids: ['pa2'], kind: null, firm: null, count: 1, contracts: null, pnlCents: null, status: 'skipped' })
    const missed = sug('leg', 'copier-missed:kind=evaluation', { ids: null, kind: 'evaluation', firm: null, count: 1, contracts: null, pnlCents: null, status: 'copier-missed' }, { confidence: 'medium' })
    const data = apply(fresh(), [sug('accounts', 'ids:pa1', { count: 1, ids: ['pa1'] }), skipped, missed, sug('contracts', '2', { count: 2, per: null }), sug('pnl', '42000', { cents: 42000, per: null })], cfg)
    expect(data.legs).toEqual([
      leg('made-0001', 'pa1', { netCents: 42000, netFrom: 'typed', origin: words('accounts:ids:pa1') }),
      leg('made-0002', 'pa2', { status: 'skipped', origin: words('leg:skipped:pa2') }),
      leg('made-0003', null, { unnamed: { count: 1, kind: 'evaluation', firm: null }, status: 'copier-missed', origin: words('leg:copier-missed:kind=evaluation') })
    ])
    expect(sumOnFile(data, cfg)).toBe(42000)
    // In either order: the accounts that took it do not push the others out, and a total is shared only over those that took it.
    const reversed = apply(fresh(), [skipped, sug('accounts', 'ids:apex1,apex2', { count: 2, ids: ['apex1', 'apex2'] }), sug('contracts', '10/total', { count: 10, per: 'total' }), sug('pnl', '30000/total', { cents: 30000, per: 'total' })], cfg)
    expect(reversed.legs.map((item) => [item.accountId, item.status, item.netCents])).toEqual([['apex1', 'taken', 15000], ['apex2', 'taken', 15000], ['pa2', 'skipped', null]])
    expect(reversed.contracts).toBe(5)
    // A result with only a skipped account still has an account of its own to live on.
    const alone = apply(fresh(), [skipped, sug('pnl', '42000', { cents: 42000, per: null })], cfg)
    expect(alone.legs.map((item) => [item.accountId, item.status, item.netCents])).toEqual([['pa2', 'skipped', null], [null, 'taken', 42000]])
    // Taken back, it goes and is never offered again; withdrawn, the entry is as before; a status on a key that is not a status key is refused.
    const back = takeBack(data, 'leg:skipped:pa2', cfg)
    expect(back.legs.map((item) => item.accountId)).toEqual(['pa1', null])
    expect(back.reader.dismissed).toEqual(['leg:skipped:pa2'])
    expect(withdrawKeys(data, data.reader.applied, cfg, counter())).toEqual(withdrawKeys(fresh(), [], cfg, counter()))
    expect(apply(fresh(), [sug('leg', 'pa2::', { ids: ['pa2'], status: 'skipped' })], cfg).legs).toEqual([])
    // Legs he set by hand are never rebuilt for it.
    const own = setByHand(data, 'legs', [leg('mine', 'pa2')], cfg)
    expect(apply(own, [skipped, missed], cfg).legs).toEqual(own.legs)
  })

  it('marks one of last time’s accounts that did not take it, and keeps the others taken (never "no account took it")', () => {
    const cfg = configWithAccounts()
    const last = blankData({ contracts: 2, legs: [leg('leg-old-1', 'apex1'), leg('leg-old-2', 'apex2'), leg('leg-old-3', 'pa1', { contracts: 1 })] })
    const start = (): EntryData => newEntryData(NOW, cfg, last, counter('new'))
    const missed = sug('leg', 'copier-missed:pa1', { ids: ['pa1'], kind: null, firm: null, count: 1, contracts: null, pnlCents: null, status: 'copier-missed' })
    const skipped = sug('leg', 'skipped:ts1', { ids: ['ts1'], kind: null, firm: null, count: 1, contracts: null, pnlCents: null, status: 'skipped' })
    const text = 'long es 6118 out 6126 +1.5r, copier didnt fire on PA1'
    const reading = readEntry(text, journalContext(cfg, [], { lastInstrument: 'MES' }))
    expect(reading.suggestions.map((suggestion) => suggestion.key)).toContain('leg:copier-missed:pa1')
    // Read alone, it leaves last time's accounts where they are.
    const settled = settleDefaults({ ...start(), rawText: text }, reading, 'MES', cfg, counter())
    expect(settled.legs.map((item) => item.accountId)).toEqual(['apex1', 'apex2', 'pa1'])
    expect(settled.contracts).toBe(2)
    const data = apply(settled, [missed, sug('pnl', '30000/total', { cents: 30000, per: 'total' })], cfg)
    expect(data.legs.map((item) => [item.accountId, item.status, item.contracts, item.netCents])).toEqual([['apex1', 'taken', null, 15000], ['apex2', 'taken', null, 15000], ['pa1', 'copier-missed', 1, null]])
    expect(data.reader.applied).toContain('leg:copier-missed:pa1')
    expect(sumOnFile(data, cfg)).toBe(30000)
    // An account that was not among them is added, not taken.
    const both = apply(data, [skipped], cfg)
    expect(both.legs.map((item) => [item.accountId, item.status])).toEqual([['apex1', 'taken'], ['apex2', 'taken'], ['pa1', 'copier-missed'], ['ts1', 'skipped']])
    // Taken back or withdrawn, the account took it again; the added one goes.
    expect(takeBack(both, 'leg:copier-missed:pa1', cfg).legs.map((item) => [item.accountId, item.status])).toEqual([['apex1', 'taken'], ['apex2', 'taken'], ['pa1', 'taken'], ['ts1', 'skipped']])
    expect(withdrawKeys(both, ['leg:skipped:ts1', 'leg:copier-missed:pa1'], cfg, counter()).legs.map((item) => [item.accountId, item.status])).toEqual([['apex1', 'taken'], ['apex2', 'taken'], ['pa1', 'taken']])
    expect(withdrawKeys(both, both.reader.applied, cfg, counter())).toEqual(withdrawKeys(settled, [], cfg, counter()))
    // The whole step behind Enter, and reading the same words again.
    const ctx = journalContext(cfg, [], { lastInstrument: 'MES' })
    const once = readInto({ ...start(), rawText: text }, ctx, cfg, counter())
    expect(once.data.legs.map((item) => [item.accountId, item.status])).toEqual([['apex1', 'taken'], ['apex2', 'taken'], ['pa1', 'copier-missed']])
    expect(readInto(once.data, ctx, cfg, counter()).data).toEqual(once.data)
    const gone = readInto({ ...once.data, rawText: 'long es 6118 out 6126 +1.5r' }, ctx, cfg, counter())
    expect(gone.withdrawn).toEqual(['leg:copier-missed:pa1'])
    expect(gone.data.legs.map((item) => [item.accountId, item.status])).toEqual([['apex1', 'taken'], ['apex2', 'taken'], ['pa1', 'taken']])
    // Accounts said as well: they are the ones that took it, the missed one beside them.
    const said = readInto({ ...start(), rawText: 'long es 6118 out 6126 on apex 50k 1 and apex 50k 2, copier didnt fire on PA1' }, ctx, cfg, counter())
    expect(said.data.legs.map((item) => [item.accountId, item.status])).toEqual([['apex1', 'taken'], ['apex2', 'taken'], ['pa1', 'copier-missed']])
    // ... and in his shorthand, as the tester typed it.
    const short = readInto({ ...start(), rawText: 'long es 6118 out 6126 +1.5r, copier didnt fire on PA1 so only e1 and e2 got it' }, ctx, cfg, counter())
    expect(short.data.legs.map((item) => [item.accountId, item.status, item.origin?.from])).toEqual([['apex1', 'taken', 'words'], ['apex2', 'taken', 'words'], ['pa1', 'copier-missed', 'words']])
  })

  it('never carries forward an entry no account took', () => {
    const cfg = configWithAccounts()
    const none = blankData({ contracts: 2, legs: [leg('leg-old-1', 'pa1', { status: 'copier-missed', origin: words('leg:copier-missed:pa1') })] })
    expect(newEntryData(NOW, cfg, none, counter('new')).legs).toEqual([])
    expect(newEntryData(NOW, cfg, none, counter('new')).contracts).toBeNull()
    const skippedAll = blankData({ legs: [leg('leg-old-1', 'pa1', { status: 'skipped' }), leg('leg-old-2', 'pa2', { status: 'copier-missed' })] })
    expect(newEntryData(NOW, cfg, skippedAll, counter('new')).legs).toEqual([])
  })

  it('puts money on legs: one leg whole, several by size to the cent, "each" on every leg, and an unnamed account when there is none', () => {
    const cfg = configWithAccounts()
    const total = sug('pnl', '140000/total', { cents: 140000, per: 'total' })
    // No leg at all: the money gets one unnamed account.
    const alone = apply(fresh(), [total], cfg)
    expect(alone.legs).toEqual([leg('made-0001', null, { unnamed: { count: 1, kind: null, firm: null }, netCents: 140000, netFrom: 'typed', origin: words('pnl:140000/total') })])
    expect(alone.reader.applied).toEqual(['pnl:140000/total'])
    // "up 1400 across 3 accounts": one counted leg holds the whole total.
    const counted = apply(fresh(), [sug('accounts', 'count:3:evaluation', { count: 3, kind: 'evaluation', firm: null, size: null, ids: null }), total], cfg)
    expect(counted.legs.map((item) => [item.unnamed?.count, item.netCents, item.netFrom])).toEqual([[3, 140000, 'typed']])
    // Three named accounts: shared, adding up exactly.
    const named = apply(fresh(), [sug('accounts', 'ids:apex1,apex2,ts1', { count: 3, kind: null, firm: null, size: null, ids: ['apex1', 'apex2', 'ts1'] }), total], cfg)
    expect(named.legs.map((item) => [item.netCents, item.netFrom])).toEqual([[46667, 'split'], [46667, 'split'], [46666, 'split']])
    expect(sumOnFile(named, cfg)).toBe(140000)
    // By size: 3 contracts on the PAs, 2 on the evals.
    const sized = apply(fresh(), [sug('leg', 'pa1,pa2:3:', { ids: ['pa1', 'pa2'], contracts: 3, pnlCents: null }), sug('leg', 'apex1,apex2:2:', { ids: ['apex1', 'apex2'], contracts: 2, pnlCents: null }), sug('pnl', '100000', { cents: 100000, per: null })], cfg)
    expect(sized.legs.map((item) => item.netCents)).toEqual([30000, 30000, 20000, 20000])
    // "+450 each": every leg, times its accounts.
    const each = apply(fresh(), [sug('accounts', 'ids:apex1,apex2', { count: 2, ids: ['apex1', 'apex2'] }), sug('pnl', '45000/account', { cents: 45000, per: 'account' })], cfg)
    expect(each.legs.map((item) => [item.netCents, item.netFrom])).toEqual([[45000, 'typed'], [45000, 'typed']])
    const eachCounted = apply(fresh(), [sug('accounts', 'count:5', { count: 5, ids: null }), sug('pnl', '12000/account', { cents: 12000, per: 'account' })], cfg)
    expect(eachCounted.legs[0]!.netCents).toBe(60000)
    // A loss is shared the same way.
    const loss = apply(fresh(), [sug('accounts', 'ids:apex1,apex2,ts1', { count: 3, ids: ['apex1', 'apex2', 'ts1'] }), sug('pnl', '-60001/total', { cents: -60001, per: 'total' })], cfg)
    expect(loss.legs.map((item) => item.netCents)).toEqual([-20001, -20000, -20000])
  })

  it('shares money onto last time’s accounts when the paragraph named none, and moves it when it does', () => {
    const cfg = configWithAccounts()
    const start: EntryData = { ...newEntryData(NOW, cfg, blankData({ contracts: 2, legs: [leg('leg-old-1', 'apex1'), leg('leg-old-2', 'apex2')] }), counter('new')), draft: false }
    const money = apply(start, [sug('pnl', '30000', { cents: 30000, per: null })], cfg)
    expect(money.legs.map((item) => [item.accountId, item.netCents, item.netFrom, item.origin])).toEqual([['apex1', 15000, 'split', { from: 'default' }], ['apex2', 15000, 'split', { from: 'default' }]])
    // Taking the money back leaves the default legs as they were.
    expect(withdrawKeys(money, ['pnl:30000'], cfg)).toEqual(start)
    // Accounts read later replace the default legs, and the same money is shared over the new ones.
    const moved = apply(money, [sug('accounts', 'ids:pa1', { count: 1, ids: ['pa1'] })], cfg)
    expect(moved.legs.map((item) => [item.accountId, item.netCents, item.netFrom])).toEqual([['pa1', 30000, 'typed']])
  })

  it('offers a new rule only; taken, it joins the config and this entry, unanswered', () => {
    const offer = sug('newRule', 'skip the opening 15 min', { text: 'skip the opening 15 min' }, { confidence: 'medium' })
    const before = defaultJournalConfig()
    const after = ruleFromWords(before, offer, counter('rule'))
    expect(after.rules.at(-1)).toEqual({ id: 'rule-0001', text: 'Skip the opening 15 min', aliases: [], active: true, archived: false, auto: null })
    expect(before.rules).toHaveLength(6)
    // The same words twice add one rule.
    expect(ruleFromWords(after, offer, counter('rule'))).toBe(after)
    expect(ruleFromWords(before, sug('mistake', 'chased', 'chased'))).toBe(before)
    const data = apply(fresh(), [offer], after)
    expect(data.rules.at(-1)).toEqual({ ruleId: 'rule-0001', text: 'Skip the opening 15 min', answer: null, origin: words('newRule:skip the opening 15 min') })
    expect(data.reader.applied).toEqual(['newRule:skip the opening 15 min'])
    expect(withdrawKeys(data, data.reader.applied, after)).toEqual(fresh())
  })

  it('answers the rules the app can work out, dim, and lets words or a hand answer win', () => {
    const data = apply(fresh(), [sug('bias', 'bullish', 'bullish'), sug('direction', 'short', 'short')])
    expect(data.rules.find((rule) => rule.ruleId === 'htf-bias')).toEqual({ ruleId: 'htf-bias', text: 'HTF bias aligned', answer: 'broken', origin: { from: 'default' } })
    // Words about the rule replace the worked-out answer.
    const said = apply(data, [sug('rule', 'htf-bias:followed', { id: 'htf-bias', status: 'followed' })])
    expect(said.rules.find((rule) => rule.ruleId === 'htf-bias')!.origin).toEqual(words('rule:htf-bias:followed'))
    // The direction goes: so does the worked-out answer.
    expect(withdrawKeys(data, ['direction:short'], config).rules.find((rule) => rule.ruleId === 'htf-bias')).toEqual({ ruleId: 'htf-bias', text: 'HTF bias aligned', answer: null })
    // "Every rule followed" leaves a worked-out answer alone.
    expect(apply(data, [sug('rulesAll', 'followed', 'followed')]).rules.find((rule) => rule.ruleId === 'htf-bias')!.answer).toBe('broken')
  })
})

describe('words, defaults and his own hand', () => {
  it('replaces a default and an older reading, never a value set by hand', () => {
    const first = apply(fresh(), [sug('direction', 'long', 'long'), sug('date', '2026-11-25', '2026-11-25')])
    expect(first.day).toBe('2026-11-25')
    const second = apply(first, [sug('direction', 'short', 'short')])
    expect(second.direction).toBe('short')
    // The older reading no longer owns anything: it leaves the record with its words.
    expect(second.reader.applied).toEqual(['date:2026-11-25', 'direction:short'])
    expect(Object.keys(second.reader.spans).sort()).toEqual(['date:2026-11-25', 'direction:short'])
    const own = setByHand(second, 'direction', 'long')
    expect(own.origins.direction).toBeUndefined()
    expect(apply(own, [sug('direction', 'short', 'short')])).toEqual(own)
  })

  it('withdraws exactly what the keys put in', () => {
    const start = setByHand(fresh(), 'setup', 'unicorn')
    const data = apply(start, [sug('direction', 'long', 'long'), sug('entryPrice', '610400', 610400), sug('confluence', 'fvg', { id: 'fvg', tf: '5m' }), sug('mindset', 'calm', { id: 'calm', phase: null }), sug('date', '2026-11-25', '2026-11-25'), sug('kind', 'run', 'run')])
    const less = withdrawKeys(data, ['direction:long', 'confluence:fvg', 'date:2026-11-25', 'kind:run', 'not:there'], config)
    expect(less.direction).toBeNull()
    expect(less.confluences).toEqual([])
    expect(less.kind).toBe('trade')
    // The day goes back to the trading day it was logged on, as a default.
    expect(less.day).toBe('2026-11-27')
    expect(less.origins).toEqual({ day: { from: 'default' }, entryPrice: words('entryPrice:610400') })
    expect(less.entryPrice).toBe(610400)
    expect(less.states).toHaveLength(1)
    expect(less.setup).toBe('unicorn')
    expect(less.reader.applied).toEqual(['entryPrice:610400', 'mindset:calm'])
    expect(less.reader.dismissed).toEqual([])
    expect(withdrawKeys(less, less.reader.applied, config)).toEqual(start)
  })

  it('takes a reading back for good', () => {
    const data = apply(fresh(), [sug('mindset', 'calm', { id: 'calm', phase: null }), sug('direction', 'long', 'long')])
    const back = takeBack(data, 'mindset:calm', config)
    expect(back.states).toEqual([])
    expect(back.reader.dismissed).toEqual(['mindset:calm'])
    expect(back.reader.applied).toEqual(['direction:long'])
    expect(takeBack(back, 'mindset:calm', config)).toEqual(back)
  })

  it('remembers both sides of an offer he turned down', () => {
    const offer = sug('instrument', 'MES|MNQ', 'MES', { confidence: 'medium', alternatives: [{ key: 'instrument:MES', value: 'MES', label: 'MES' }, { key: 'instrument:MNQ', value: 'MNQ', label: 'MNQ' }] })
    expect(dismissSuggestion(fresh(), offer).reader.dismissed).toEqual(['instrument:MES|MNQ', 'instrument:MES', 'instrument:MNQ'])
  })

  it('sets a field by hand: the origin goes, and an overridden reading is not offered again', () => {
    const data = apply(fresh(), [sug('direction', 'long', 'long'), sug('window', '08:45-09:30', { from: '08:45', to: '09:30' }), sug('tradeCount', '4-5', { min: 4, max: 5 }), sug('risk', '15000', 15000)])
    let own = setByHand(data, 'direction', null)
    expect(own.direction).toBeNull()
    expect(own.reader.dismissed).toEqual(['direction:long'])
    expect(own.reader.applied).not.toContain('direction:long')
    own = setByHand(own, 'window', { startMin: 540, endMin: 600 })
    own = setByHand(own, 'tradeCount', { min: 3, max: 3 })
    own = setByHand(own, 'risk', 20000)
    own = setByHand(own, 'entryMin', 582)
    own = setByHand(own, 'kind', 'run')
    own = setByHand(own, 'day', '2026-11-20')
    expect(own).toMatchObject({ windowStartMin: 540, windowEndMin: 600, tradeCountMin: 3, tradeCountMax: 3, riskCents: 20000, entryMin: 582, kind: 'run', day: '2026-11-20' })
    expect(own.origins).toEqual({})
    expect(own.reader.applied).toEqual([])
    expect(provenanceOf(own)).toMatchObject({ window: 'hand', tradeCount: 'hand', risk: 'hand', entryTime: 'hand', kind: 'hand', date: 'hand' })
    expect(provenanceOf(own).direction).toBeUndefined()
    expect(setByHand(own, 'window', null)).toMatchObject({ windowStartMin: null, windowEndMin: null })
  })

  it('sets a list by hand: untouched items keep where they came from, changed and new ones are his', () => {
    const data = apply(fresh(), [sug('confluence', 'fvg', { id: 'fvg', tf: '5m' }), sug('confluence', 'sweep', { id: 'sweep', tf: null }), sug('confluence', 'mss', { id: 'mss', tf: null })])
    const own = setByHand(data, 'confluences', [data.confluences[0]!, { ...data.confluences[1]!, tf: '15m' }, { id: 'ob', tf: null }])
    expect(own.confluences).toEqual([{ id: 'fvg', tf: '5m', origin: words('confluence:fvg') }, { id: 'sweep', tf: '15m' }, { id: 'ob', tf: null }])
    expect(own.reader.applied).toEqual(['confluence:fvg'])
    // The one he changed and the one he removed are not read back in.
    expect(own.reader.dismissed.sort()).toEqual(['confluence:mss', 'confluence:sweep'])
    expect(apply(own, [sug('confluence', 'sweep', { id: 'sweep', tf: null }), sug('confluence', 'ob', { id: 'ob', tf: '1h' })])).toEqual(own)
    // A rule answered by hand stays; one whose answer he cleared can be answered again.
    const rules = setByHand(fresh(), 'rules', fresh().rules.map((rule, index) => (index === 0 ? { ...rule, answer: 'broken' as const } : rule)))
    const read = apply(rules, [sug('rulesAll', 'followed', 'followed'), sug('rule', 'sweep-first:followed', { id: 'sweep-first', status: 'followed' })])
    expect(read.rules.map((rule) => rule.answer)).toEqual(['broken', 'followed', 'followed', 'followed', 'followed'])
    expect(read.rules[0]!.origin).toBeUndefined()
  })

  it('never rebuilds legs he set by hand, and a net typed by hand ends the sharing of a total', () => {
    const cfg = configWithAccounts()
    const read = apply(fresh(), [sug('accounts', 'ids:apex1,apex2,ts1', { count: 3, ids: ['apex1', 'apex2', 'ts1'] }), sug('pnl', '140000/total', { cents: 140000, per: 'total' })], cfg)
    // Skipping one account is not a money edit: the total is shared over the two that took it.
    const skipped = setByHand(read, 'legs', read.legs.map((item, index): Leg => (index === 2 ? { ...item, status: 'skipped' } : item)), cfg)
    expect(skipped.legs.map((item) => [item.status, item.netCents, item.netFrom])).toEqual([['taken', 70000, 'split'], ['taken', 70000, 'split'], ['skipped', null, null]])
    expect(skipped.reader.applied).toContain('pnl:140000/total')
    expect(skipped.legs[2]!.origin).toBeUndefined()
    expect(provenanceOf(skipped)).toMatchObject({ accounts: 'hand', pnl: 'words' })
    // Typing a net over one leg: the others keep what they had, and nothing is shared again.
    const typed = setByHand(read, 'legs', read.legs.map((item, index): Leg => (index === 0 ? { ...item, netCents: 50000, netFrom: 'typed' } : item)), cfg)
    expect(typed.legs.map((item) => [item.netCents, item.netFrom, item.origin])).toEqual([[50000, 'typed', undefined], [46667, 'split', undefined], [46666, 'split', undefined]])
    expect(typed.reader.applied).toEqual([])
    expect(typed.reader.dismissed).toEqual(['pnl:140000/total', 'accounts:ids:apex1,apex2,ts1'])
    expect(provenanceOf(typed)).toMatchObject({ accounts: 'hand', pnl: 'hand' })
    const again = apply(typed, [sug('accounts', 'count:2', { count: 2, ids: null }), sug('pnl', '99900', { cents: 99900, per: null }), sug('leg', 'pa1::100', { ids: ['pa1'], contracts: null, pnlCents: 100 })], cfg)
    expect(again).toEqual(typed)
  })

  it('says where each field came from', () => {
    const cfg = configWithAccounts()
    expect(provenanceOf(fresh())).toEqual({ date: 'default' })
    const data = apply(setByHand(fresh(), 'setup', 'unicorn'), [sug('direction', 'long', 'long'), sug('accounts', 'count:3', { count: 3, ids: null })], cfg)
    expect(provenanceOf(data)).toEqual({ date: 'default', setup: 'hand', direction: 'words', accounts: 'words' })
    const defaults = newEntryData(NOW, cfg, blankData({ contracts: 2, legs: [leg('leg-old-1', 'apex1')] }))
    expect(provenanceOf(defaults)).toEqual({ date: 'default', contracts: 'default', accounts: 'default' })
  })

  it('leaves its input alone', () => {
    const start = fresh()
    const copy = structuredClone(start)
    const data = apply(start, [sug('direction', 'long', 'long'), sug('pnl', '100', { cents: 100, per: null })])
    setByHand(data, 'direction', 'short')
    withdrawKeys(data, data.reader.applied, config)
    takeBack(data, 'direction:long', config)
    expect(start).toEqual(copy)
    expect(data.direction).toBe('long')
  })
})

describe('reading again after the text changed', () => {
  const cfg = configWithAccounts()
  const ctx = journalContext(cfg)
  const begin = (rawText: string): EntryData => ({ ...newEntryData(NOW, cfg, null, counter('new')), draft: false, rawText })
  const read = (data: EntryData, rawText = data.rawText): ReturnType<typeof readInto> => readInto({ ...data, rawText }, ctx, cfg, counter())
  const first = 'took a long on es at 6104 stop 6096, felt calm'

  it('fills what is plainly said, with the words behind each value, and builds the write-up', () => {
    const result = read(begin(first))
    expect(result.filled.map((suggestion) => suggestion.key)).toEqual(['instrument:ES', 'direction:long', 'entryPrice:610400', 'stopPrice:609600', 'mindset:calm'])
    expect(result.ask).toEqual([])
    expect(result.data).toMatchObject({ instrument: 'ES', direction: 'long', entryPrice: 610400, stopPrice: 609600 })
    expect(result.data.states).toEqual([{ id: 'calm', phase: null, origin: words('mindset:calm') }])
    for (const key of result.data.reader.applied) expect(result.data.reader.spans[key]!.length, key).toBeGreaterThan(0)
    expect(first.slice(result.data.reader.spans['direction:long']![0]!.from, result.data.reader.spans['direction:long']![0]!.to)).toBe('long')
    expect(result.data.writeUp?.tidy).toBe('Took a long on ES at 6104 stop 6096, felt calm.')
    // Without the word list the entry is still read; the write-up waits.
    expect(readInto(begin(first), { ...ctx, speller: null }, cfg, counter()).data.writeUp).toBeNull()
  })

  it('reading the same words again changes nothing', () => {
    const once = read(begin(first)).data
    const twice = read(once)
    expect(twice.data).toEqual(once)
    expect(twice.filled).toEqual([])
    expect(twice.withdrawn).toEqual([])
  })

  it('keeps what is still said, with fresh spans, and adds only what is new', () => {
    const once = read(begin(first)).data
    const edited = `ok so ${first} and tp 6130. hit tp`
    const result = read(once, edited)
    expect(result.filled.map((suggestion) => suggestion.key)).toEqual(['targetPrice:613000', 'outcome:win'])
    expect(result.withdrawn).toEqual([])
    expect(result.data.reader.applied).toEqual([...once.reader.applied, 'targetPrice:613000', 'outcome:win'])
    const span = result.data.reader.spans['direction:long']![0]!
    expect(edited.slice(span.from, span.to)).toBe('long')
    expect(result.data.writeUp?.tidy).toBe('Ok so took a long on ES at 6104 stop 6096, felt calm and TP 6130. Hit TP.')
  })

  it('withdraws a value whose words are gone, and reads the new words', () => {
    const once = read(begin(first)).data
    const result = read(once, first.replace('long', 'short').replace(', felt calm', ''))
    expect(result.withdrawn.sort()).toEqual(['direction:long', 'mindset:calm'])
    expect(result.data.direction).toBe('short')
    expect(result.data.states).toEqual([])
    expect(result.data.reader.applied).toEqual(['instrument:ES', 'entryPrice:610400', 'stopPrice:609600', 'direction:short'])
    expect(Object.keys(result.data.reader.spans).sort()).toEqual([...result.data.reader.applied].sort())
    expect(result.data.reader.dismissed).toEqual([])
  })

  it('never offers a dismissed reading again, wherever its words move', () => {
    const once = takeBack(read(begin(first)).data, 'mindset:calm', cfg)
    const result = read(once, `felt calm. ${first.replace(', felt calm', '')} hit tp`)
    expect(result.data.states).toEqual([])
    expect([...result.filled, ...result.ask].map((suggestion) => suggestion.key)).toEqual(['outcome:win'])
    expect(result.data.reader.dismissed).toEqual(['mindset:calm'])
  })

  it('reads an account left out or missed by the copier, and withdraws it when its words go', () => {
    const text = 'long es 6100, 2 cons on PA1, skipped PA2 on this one. the copier missed eval 2'
    const once = read(begin(text))
    expect(once.filled.map((suggestion) => suggestion.key)).toEqual(expect.arrayContaining(['accounts:ids:pa1', 'leg:skipped:pa2', 'leg:copier-missed:apex2']))
    expect(once.data.legs.map((item) => [item.accountId, item.status])).toEqual([['pa1', 'taken'], ['pa2', 'skipped'], ['apex2', 'copier-missed']])
    expect(read(once.data).data).toEqual(once.data)
    const gone = read(once.data, 'long es 6100, 2 cons on PA1')
    expect(gone.withdrawn.sort()).toEqual(['leg:copier-missed:apex2', 'leg:skipped:pa2'])
    expect(gone.data.legs.map((item) => [item.accountId, item.status])).toEqual([['pa1', 'taken']])
    // Taken back, it stays out however often the words are read.
    const back = takeBack(once.data, 'leg:skipped:pa2', cfg)
    expect(read(back).data.legs.map((item) => item.accountId)).toEqual(['pa1', 'apex2'])
    // An offer turned down is never offered again.
    const offered = read(begin('2 cons on PA1, left the topstep out'))
    const offer = offered.ask.find((suggestion) => suggestion.key === 'leg:skipped:ts1')!
    expect(offer.confidence).toBe('medium')
    expect(offered.data.legs.map((item) => item.accountId)).toEqual(['pa1'])
    const dismissed = dismissSuggestion(offered.data, offer)
    expect(read(dismissed).ask.map((suggestion) => suggestion.key)).not.toContain('leg:skipped:ts1')
  })

  it('leaves everything set by hand untouched', () => {
    let own = read(begin(first)).data
    own = setByHand(own, 'direction', 'short', cfg)
    own = setByHand(own, 'entryPrice', 610450, cfg)
    own = setByHand(own, 'states', [{ id: 'anxious', phase: 'during' }], cfg)
    const result = read(own, `${first}, actually long from 6104.25, anxious in the trade, calm after`)
    expect(result.data.direction).toBe('short')
    expect(result.data.entryPrice).toBe(610450)
    expect(result.data.states[0]).toEqual({ id: 'anxious', phase: 'during' })
    expect(result.data.origins.direction).toBeUndefined()
    expect(result.filled.map((suggestion) => suggestion.field)).not.toContain('direction')
    expect(result.filled.map((suggestion) => suggestion.field)).not.toContain('entryPrice')
  })

  it('keeps one side of a choice he picked, and withdraws it when its words go', () => {
    const start = read(begin('up 300 on the micros'))
    expect(start.ask.map((suggestion) => suggestion.key)).toEqual(['instrument:MES|MNQ'])
    expect(start.data.instrument).toBeNull()
    const picked = applySuggestions(start.data, [chooseAlternative(start.ask[0]!, 'instrument:MNQ')!], cfg, counter())
    expect(picked.instrument).toBe('MNQ')
    const again = read(picked, 'up 300 on the micros, felt calm')
    expect(again.data.instrument).toBe('MNQ')
    expect(again.ask).toEqual([])
    expect(again.withdrawn).toEqual([])
    expect(again.data.reader.spans['instrument:MNQ']).toEqual(start.ask[0]!.spans)
    const gone = read(again.data, 'up 300, felt calm')
    expect(gone.withdrawn).toEqual(['instrument:MNQ'])
    expect(gone.data.instrument).toBeNull()
    // The applied alternative is reported as kept by reconcile, not as missing.
    const result = reconcile(readEntry('up 300 on the micros', ctx), { applied: ['instrument:MNQ'], dismissed: [] }, {})
    expect(result.kept.map((suggestion) => [suggestion.key, suggestion.field, suggestion.value])).toEqual([['instrument:MNQ', 'instrument', 'MNQ']])
    expect(result.withdraw).toEqual([])
  })

  it('offers a morning he sat out as not taken, and marks it only when he says yes', () => {
    const result = read(begin('missed the whole move bc i was on the phone. no trades. kinda annoyed but not chasing'))
    expect(result.data.missed).toBe(false)
    expect(result.ask.map((suggestion) => suggestion.key)).toEqual(['missed:true'])
    const taken = applySuggestions(result.data, result.ask, cfg, counter())
    expect(taken.missed).toBe(true)
    expect(taken.origins.missed).toEqual(words('missed:true'))
    // Turned down instead, it is not offered again.
    const declined = dismissSuggestion(result.data, result.ask[0]!)
    expect(read(declined).ask).toEqual([])
  })

  it('puts a late log on the day it names: "forgot to log wednesday:"', () => {
    const result = readInto(begin('forgot to log wednesday: short es at 6095 at 10:15 after bsl sweep, out 6085 +2r'), ctx, cfg, counter())
    expect(result.data.day).toBe('2026-11-25')
    expect(result.data.origins.day).toEqual(words('date:2026-11-25'))
    expect([result.data.direction, result.data.entryPrice, result.data.entryMin]).toEqual(['short', 609500, 615])
  })

  it('reads the sample day note into a run with its money on three counted evals', () => {
    const note = CORPUS[0]!
    const result = readInto(begin(note.text), journalContext(defaultJournalConfig()), defaultJournalConfig(), counter())
    expect(result.data).toMatchObject({ kind: 'run', day: '2026-11-24', windowStartMin: 575, windowEndMin: 620, contracts: 5, tradeCountMin: 6, tradeCountMax: 7, setup: 'continuation', instrument: null, direction: null, outcome: null, entryMin: null })
    expect(result.data.legs).toEqual([leg('made-0001', null, { unnamed: { count: 3, kind: 'evaluation', firm: null }, netCents: 127500, netFrom: 'typed', origin: words('accounts:count:3:evaluation') })])
    expect(result.data.timeframes).toEqual([{ id: '5m', origin: words('timeframe:5m') }])
    expect(result.data.confluences).toEqual([{ id: 'fvg', tf: '5m', origin: words('confluence:fvg') }])
    expect(result.filled).toHaveLength(10)
    expect(result.ask.map((suggestion) => suggestion.field)).toEqual(['instrument', 'newRule'])
    // The title line he typed above the paragraph is part of the words, and lands under "What I saw".
    expect(result.data.writeUp?.sections.map((section) => section.heading)).toEqual(['saw', 'why', 'happened', 'felt', 'lesson'])
  })
})

describe('properties, over every corpus paragraph', () => {
  const cfg = configWithAccounts()
  const ctx = journalContext(cfg, [], { lastInstrument: 'MES' })
  const texts = CORPUS.map((item) => item.text)
  const last = blankData({ contracts: 2, legs: [leg('leg-old-1', 'apex1'), leg('leg-old-2', 'pa1', { contracts: 1 })] })
  /** Everything a reading holds, each two-way offer as its first side: more than Enter alone would ever apply. */
  const everything = (text: string): Suggestion[] => readEntry(text, ctx).suggestions.map((suggestion) => (suggestion.alternatives ? chooseAlternative(suggestion, suggestion.alternatives[0]!.key)! : suggestion))

  it('applying and then withdrawing every key returns the entry it started from', () => {
    let keys = 0
    for (const text of texts) {
      for (const carried of [null, last]) {
        const base = settleDefaults({ ...newEntryData(NOW, cfg, carried, counter('new')), rawText: text }, readEntry(text, ctx), 'MES', cfg, counter())
        const applied = applySuggestions(base, everything(text), cfg, counter())
        keys += applied.reader.applied.length
        expect(withdrawKeys(applied, applied.reader.applied, cfg, counter()), text).toEqual(base)
        // And through the one-step reading, as the box does it.
        const read = readInto(base, ctx, cfg, counter()).data
        expect({ ...withdrawKeys(read, read.reader.applied, cfg, counter()), writeUp: null }, text).toEqual(base)
      }
    }
    // The test is about something: hundreds of values went in and came out.
    expect(keys).toBeGreaterThan(600)
  })

  it('no value set by hand changes under any reading', () => {
    const own: EntryData = blankData({
      kind: 'run',
      missed: true,
      day: '2026-11-20',
      entryMin: 600,
      exitMin: 615,
      windowStartMin: 600,
      windowEndMin: 660,
      instrument: 'NQ',
      direction: 'short',
      bias: 'neutral',
      session: 'london',
      setup: 'unicorn',
      timeframes: [{ id: '4h' }],
      confluences: [{ id: 'vwap', tf: null }, { id: 'fvg', tf: '1h' }],
      entryPrice: 2100000,
      stopPrice: 2101000,
      targetPrice: 2095000,
      exitPrice: 2099000,
      stopDistance: 1000,
      resultPoints: 1000,
      outcome: 'breakeven',
      r: 5,
      riskCents: 7700,
      contracts: 7,
      legs: [leg('leg-mine-1', 'pa2', { contracts: 4, netCents: 12345, netFrom: 'typed', feesCents: 400 }), leg('leg-mine-2', null, { unnamed: { count: 2, kind: 'sim', firm: null }, status: 'skipped' })],
      tradeCountMin: 9,
      tradeCountMax: 9,
      winners: 8,
      losers: 1,
      breakevens: 0,
      rules: newEntryData(NOW, cfg).rules.map((rule, index) => ({ ...rule, answer: index % 2 === 0 ? ('broken' as const) : ('na' as const) })),
      mistakes: [{ id: 'traded-news' }, { id: 'chased' }],
      states: [{ id: 'bored', phase: 'after' }, { id: 'calm', phase: null }]
    })
    for (const text of texts) {
      const withText = { ...own, rawText: text }
      for (const data of [applySuggestions(withText, everything(text), cfg, counter()), readInto(withText, ctx, cfg, counter()).data]) {
        const { timeframes, confluences, states, mistakes, reader, writeUp, origins, ...scalars } = data
        const { timeframes: _t, confluences: _c, states: _s, mistakes: _m, reader: _r, writeUp: _w, origins: _o, ...before } = withText
        // Every single field, the legs and the rules are exactly as he left them; nothing of his gained an origin.
        expect(scalars, text).toEqual(before)
        expect(origins, text).toEqual({})
        // His list items are still there, unchanged; a reading may add others beside them.
        for (const item of own.timeframes) expect(timeframes, text).toContainEqual(item)
        for (const item of own.confluences) expect(confluences, text).toContainEqual(item)
        for (const item of own.states) expect(states, text).toContainEqual(item)
        for (const item of own.mistakes) expect(mistakes, text).toContainEqual(item)
        expect(confluences.filter((item) => item.id === 'fvg'), text).toHaveLength(1)
        expect(states.filter((item) => item.id === 'calm'), text).toHaveLength(1)
        expect(mistakes.filter((item) => item.id === 'chased'), text).toHaveLength(1)
      }
    }
  })

  it('a leg read as skipped or missed by the copier carries no money and no size of its own', () => {
    let seen = 0
    for (const text of texts) {
      const data = applySuggestions({ ...newEntryData(NOW, cfg), rawText: text }, everything(text), cfg, counter())
      for (const item of data.legs) {
        if (item.status === 'taken') continue
        seen++
        expect([item.netCents, item.netFrom, item.contracts, item.feesCents], text).toEqual([null, null, null, null])
        expect(wordsKey(item), text).toMatch(/^leg:(skipped|copier-missed):/)
      }
    }
    expect(seen).toBeGreaterThan(3)
  })

  it('every applied key has its words, and they are words of the paragraph', () => {
    for (const text of texts) {
      const data = readInto({ ...newEntryData(NOW, cfg), rawText: text }, ctx, cfg, counter()).data
      expect(Object.keys(data.reader.spans).sort(), text).toEqual([...data.reader.applied].sort())
      for (const spans of Object.values(data.reader.spans)) for (const span of spans) expect(span.from >= 0 && span.to <= text.length && span.to > span.from, text).toBe(true)
    }
  })
})
