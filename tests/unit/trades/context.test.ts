import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFLUENCES, DEFAULT_MISTAKES, DEFAULT_RULES, DEFAULT_SETUPS, DEFAULT_STATES, defaultJournalConfig } from '@shared/trades/defaults'
import { lastInstrumentOf, readerContext } from '@shared/trades/reader/context'
import * as LX from '@shared/trades/reader/lexicon'
import { readEntry } from '@shared/trades/reader/read'
import { TIMEFRAMES, type Account, type Entry, type EntryData, type JournalConfig } from '@shared/trades/types'
import { CORPUS } from './corpus'
import { journalContext, line, NOW, speller } from './harness'

const account = (id: string, name: string, patch: Partial<Account> = {}): Account => ({ id, name, firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false, ...patch })

/** Only what `lastInstrumentOf` looks at. */
const logged = (id: string, loggedAt: number, patch: Partial<EntryData> = {}, deletedAt: number | null = null): Entry => ({
  id,
  revision: 1,
  createdAt: loggedAt,
  updatedAt: loggedAt,
  deletedAt,
  data: { draft: false, instrument: null, loggedAt, ...patch } as EntryData
})

const keys = (text: string, config: JournalConfig, history: Entry[] = []): string[] => readEntry(text, journalContext(config, history)).suggestions.map((suggestion) => `${suggestion.confidence} ${suggestion.key}`)

describe('defaults and the lexicon are one list', () => {
  it('gives every default list the lexicon ids and names, in order', () => {
    const pairs = [
      [DEFAULT_SETUPS, LX.DEFAULT_SETUPS],
      [DEFAULT_CONFLUENCES, LX.DEFAULT_CONFLUENCES],
      [DEFAULT_STATES, LX.DEFAULT_MINDSET],
      [DEFAULT_MISTAKES, LX.DEFAULT_MISTAKES]
    ] as const
    for (const [stored, lexicon] of pairs) {
      expect(stored.map((item) => [item.id, item.name])).toEqual(lexicon.map((item) => [item.id, item.name]))
      for (const item of stored) {
        const source = lexicon.find((other) => other.id === item.id)!
        // Every alias of the lexicon is there, the name itself excepted (it always counts).
        expect([item.name.toLowerCase(), ...item.aliases].sort()).toEqual([...new Set([item.name.toLowerCase(), ...(source.aliases ?? '').split('|')])].sort())
        expect(item.strong ?? []).toEqual((source.strong ?? '').split('|').filter(Boolean))
        expect(item.archived).toBe(false)
      }
    }
  })

  it('starts with the five rules on and the time-window rule waiting', () => {
    expect(DEFAULT_RULES.map((rule) => [rule.text, rule.active, rule.auto])).toEqual([
      ['Liquidity swept first', true, null],
      ['Waited for the killzone', true, null],
      ['HTF bias aligned', true, 'with-bias'],
      ['Risk as planned', true, null],
      ['Did not move the stop', true, null],
      ['Inside my time window', false, 'time-window']
    ])
    expect(DEFAULT_RULES.every((rule) => !rule.archived)).toBe(true)
  })

  it('has unique ids in every list, and a fresh config each call', () => {
    const config = defaultJournalConfig()
    for (const list of [config.rules, config.setups, config.confluences, config.states, config.mistakes, config.windows, config.views]) {
      expect(new Set(list.map((item) => item.id)).size).toBe(list.length)
    }
    config.setups.pop()
    config.rules[0]!.text = 'changed'
    expect(defaultJournalConfig().setups).toHaveLength(LX.DEFAULT_SETUPS.length)
    expect(defaultJournalConfig().rules[0]!.text).toBe('Liquidity swept first')
  })

  it('only knows timeframes of the fixed list', () => {
    for (const id of [...Object.values(LX.TIMEFRAME_MINUTES), ...Object.values(LX.TIMEFRAME_WORDS)]) expect(TIMEFRAMES).toContain(id)
  })

  it('reads the whole corpus the same through a default journal config', () => {
    for (const item of CORPUS) {
      const ctx = journalContext(defaultJournalConfig(), [], item.ctx ?? {})
      const got = readEntry(item.text, ctx).suggestions.map((suggestion) => line(item.text, suggestion))
      expect(got, item.name).toEqual(item.expect)
    }
  })
})

describe('readerContext', () => {
  it('passes accounts, kinds, firms, sizes and groups in the reader’s shapes', () => {
    const config = defaultJournalConfig()
    config.accounts = [account('acct-eval-1', 'Apex 50k 1'), account('acct-pa-1', 'Apex PA 1', { kind: 'funded', sizeCents: null }), account('acct-own', 'IBKR', { firm: '  ', kind: 'personal', sizeCents: null })]
    config.groups = [{ id: 'group-copy', name: 'copy group', members: [{ accountId: 'acct-eval-1', contracts: 2 }, { accountId: 'acct-pa-1', contracts: null }] }]
    const ctx = readerContext(config, [], NOW, speller, { ES: 612_325 })
    expect(ctx.accounts).toEqual([
      { id: 'acct-eval-1', name: 'Apex 50k 1', firm: 'Apex', kind: 'evaluation', size: 50000, archived: false },
      { id: 'acct-pa-1', name: 'Apex PA 1', firm: 'Apex', kind: 'funded', size: null, archived: false },
      { id: 'acct-own', name: 'IBKR', firm: null, kind: 'personal', size: null, archived: false }
    ])
    expect(ctx.groups).toEqual([{ id: 'group-copy', name: 'copy group', accountIds: ['acct-eval-1', 'acct-pa-1'] }])
    expect(ctx.refPrice100).toEqual({ ES: 612_325 })
    expect(readerContext(config, [], NOW, speller).refPrice100).toBeUndefined()
    expect(readerContext(config, [], NOW, null).speller).toBeNull()
  })

  it('pins a named account, a group and a counted kind down to his own accounts', () => {
    const config = defaultJournalConfig()
    config.accounts = [account('acct-eval-1', 'Apex 50k 1'), account('acct-eval-2', 'Apex 50k 2'), account('acct-pa-1', 'Apex PA 1', { kind: 'funded' }), account('acct-old', 'Apex 50k old', { archived: true })]
    config.groups = [{ id: 'group-copy', name: 'copy group', members: [{ accountId: 'acct-eval-1', contracts: null }, { accountId: 'acct-pa-1', contracts: null }] }]
    expect(keys('long es on the copy group, hit tp', config)).toContain('high accounts:ids:acct-eval-1,acct-pa-1')
    expect(keys('long es on both evals, hit tp', config)).toContain('high accounts:ids:acct-eval-1,acct-eval-2')
    // The archived account has no name the reader knows any more.
    expect(keys('long es on apex 50k old, hit tp', config).join(' ')).not.toContain('acct-old')
  })

  it('passes his own words for an account, and reads them and his shorthand as its name', () => {
    const config = defaultJournalConfig()
    config.accounts = [account('acct-e1', 'Apex Eval 1'), account('acct-e2', 'Apex Eval 2'), account('acct-pa', 'Apex PA', { kind: 'funded', aliases: ['The Big One', ' pa1 ', ''] }), account('acct-ts', 'Topstep 50k', { aliases: ['TS|top'] })]
    const ctx = readerContext(config, [], NOW, speller)
    expect(ctx.accounts.map((item) => [item.id, item.aliases])).toEqual([['acct-e1', undefined], ['acct-e2', undefined], ['acct-pa', 'the big one|pa1'], ['acct-ts', 'ts top']])
    expect(keys('long es on the big one, hit tp', config)).toContain('high accounts:ids:acct-pa')
    expect(keys('long es on pa1, hit tp', config)).toContain('high accounts:ids:acct-pa')
    expect(keys('long es on e1 and e2, hit tp', config)).toContain('high accounts:ids:acct-e1,acct-e2')
    expect(keys('long es on eval2, hit tp', config)).toContain('high accounts:ids:acct-e2')
    // An archived account's words name nothing.
    config.accounts.find((item) => item.id === 'acct-pa')!.archived = true
    expect(keys('long es on the big one, hit tp', config).join(' ')).not.toContain('acct-pa')
    // Two evals ending in 1: "e1" names neither.
    config.accounts.push(account('acct-tf', 'Tradeify 1'))
    expect(keys('long es on e1, hit tp', config).join(' ')).not.toContain('accounts:ids')
  })

  it('does not match archived list items, and matches his own aliases however they are typed in setup', () => {
    const config = defaultJournalConfig()
    config.setups.push({ id: 'setup-open-drive', name: 'Open Drive', aliases: ['The Drive', 'Bob’s play'], archived: false })
    expect(keys('took the open drive long on es', config)).toContain('high setup:setup-open-drive')
    expect(keys("took bob's play long on es", config)).toContain('high setup:setup-open-drive')
    config.setups.find((item) => item.id === 'setup-open-drive')!.archived = true
    expect(keys('took the open drive long on es', config).join(' ')).not.toContain('setup-open-drive')
    config.confluences.find((item) => item.id === 'fvg')!.archived = true
    expect(keys('long es off the 5m fvg after the sweep', config).join(' ')).not.toContain('confluence:fvg')
    expect(keys('long es off the 5m fvg after the sweep', config)).toContain('high confluence:sweep')
  })

  it('reads only active rules, and a rule in any of its wordings', () => {
    const config = defaultJournalConfig()
    expect(keys('long es, didnt move my stop, hit tp', config)).toContain('high rule:no-move-stop:followed')
    config.rules.find((rule) => rule.id === 'no-move-stop')!.active = false
    expect(keys('long es, didnt move my stop, hit tp', config).join(' ')).not.toContain('rule:no-move-stop')
    config.rules.push({ id: 'rule-confirm', text: 'A+ entries only', aliases: ['Waited for confirmation'], active: true, archived: false, auto: null })
    expect(keys('short nq at the open, waited for confirmation, hit tp', config)).toContain('high rule:rule-confirm:followed')
    config.rules.find((rule) => rule.id === 'rule-confirm')!.archived = true
    expect(keys('short nq at the open, waited for confirmation, hit tp', config).join(' ')).not.toContain('rule-confirm')
  })

  it('takes the last instrument from the latest logged entry that has one', () => {
    const history = [
      logged('entry-0001', 100, { instrument: 'MES' }),
      logged('entry-0002', 300, { instrument: 'MNQ' }),
      logged('entry-0003', 400, { instrument: null }),
      logged('entry-0004', 500, { instrument: 'ES', draft: true }),
      logged('entry-0005', 600, { instrument: 'NQ' }, 700)
    ]
    expect(lastInstrumentOf(history)).toBe('MNQ')
    expect(lastInstrumentOf([])).toBeNull()
    expect(readerContext(defaultJournalConfig(), history, NOW, speller).lastInstrument).toBe('MNQ')
    // "micros" alone is never filled: the last instrument only leads the choice.
    const read = readEntry('took a long on the micros, hit tp', journalContext(defaultJournalConfig(), history)).suggestions.find((suggestion) => suggestion.field === 'instrument')
    expect(read?.confidence).toBe('medium')
    expect(read?.key).toBe('instrument:MNQ|MES')
  })

  it('counts "yesterday" from the date on the journal’s clock, not this machine’s', () => {
    // 02:00 UTC on Thursday 26 November is still Wednesday evening in New York.
    const now = Date.UTC(2026, 10, 26, 2, 0)
    const config = defaultJournalConfig()
    expect(readerContext(config, [], now, speller).today).toBe('2026-11-25')
    const dates = (zone: string): string[] => {
      config.profile.timeZone = zone
      return readEntry('yesterday i took a long on es and it hit tp', readerContext(config, [], now, speller)).suggestions.filter((suggestion) => suggestion.field === 'date').map((suggestion) => suggestion.key)
    }
    expect(dates('America/New_York')).toEqual(['date:2026-11-24'])
    expect(dates('Asia/Tokyo')).toEqual(['date:2026-11-25'])
  })
})
