/**
 * What 0.3.0 adds to the stored data (IMPORT.md, section 2), and the figures that read it: the
 * sanitiser keeps every new field, a net from a file without fees reads "before fees", the
 * journal's own CSV says "from file", and entries can be told apart by whether they have notes.
 */
import { describe, expect, it } from 'vitest'
import { entriesToCsv } from '@shared/trades/csv'
import { BUILT_IN_VIEWS, defaultJournalConfig } from '@shared/trades/defaults'
import { parseCsv } from '@shared/trades/import/csv'
import { entryNet, legNet } from '@shared/trades/math'
import { ALL_DIMENSIONS, facetCounts, filterEntries, groupKeysOf, isNoted, labelOf } from '@shared/trades/query'
import { MAX_DISMISSED, MAX_MARK_TRADES, MAX_PLATFORM_IDS, sanitizeEntryData, sanitizeJournalConfig } from '@shared/trades/sanitize'
import type { ImportMark, JournalConfig } from '@shared/trades/types'
import { dimensionName } from '../../../src/renderer/src/trades/format'
import { FILTER_ORDER } from '../../../src/renderer/src/trades/log/filters'
import { contextFor, entry, filed, journal, money, TODAY } from './fixtures'
import { PLAIN, blankData, leg } from './harness'

const NOW = Date.UTC(2026, 11, 1, 22, 0)
const T_IN = Date.UTC(2026, 11, 1, 14, 38, 7)
const T_OUT = Date.UTC(2026, 11, 1, 14, 57, 12)
const mark = (patch: Partial<ImportMark> = {}): ImportMark => ({ source: 'tradovate', at: NOW, contract: 'MESZ6', trades: [{ account: 'APEX-000000-01', key: 'APEX-000000-01|MES|long|2026-12-01T14:38:07Z' }], tIn: T_IN, tOut: T_OUT, ...patch })

describe('sanitising an imported entry', () => {
  it('keeps the mark of an import exactly', () => {
    const data = blankData({ imported: mark() })
    expect(sanitizeEntryData(data, NOW)).toEqual(data)
    const open = blankData({ imported: mark({ tOut: null, trades: [{ account: 'APEX-000000-01', key: 'k1' }, { account: 'APEX-000000-02', key: 'k2' }] }) })
    expect(sanitizeEntryData(open, NOW)).toEqual(open)
  })

  it('adds no key to an entry that was not imported', () => {
    expect('imported' in sanitizeEntryData(blankData(), NOW)).toBe(false)
    expect('imported' in sanitizeEntryData(blankData({ imported: null }), NOW)).toBe(false)
    expect('imported' in sanitizeEntryData({ ...blankData(), imported: 'yes' }, NOW)).toBe(false)
  })

  it('drops a mark with no source or no opening moment: it is no mark at all', () => {
    expect('imported' in sanitizeEntryData({ ...blankData(), imported: { ...mark(), source: 'other' } }, NOW)).toBe(false)
    expect('imported' in sanitizeEntryData({ ...blankData(), imported: { ...mark(), tIn: null } }, NOW)).toBe(false)
    expect('imported' in sanitizeEntryData({ ...blankData(), imported: { ...mark(), tIn: 1.5 } }, NOW)).toBe(false)
    expect('imported' in sanitizeEntryData({ ...blankData(), imported: { ...mark(), tIn: -1 } }, NOW)).toBe(false)
  })

  it('cleans what is inside a mark', () => {
    const dirty = {
      ...mark(),
      at: 'now',
      contract: `  MES\nZ6 ${'x'.repeat(100)}`,
      tOut: T_IN - 1,
      trades: [
        { account: '  APEX-000000-01 ', key: 'k1', more: 1 },
        { account: 'APEX-000000-01', key: 'k1' },
        { account: 'APEX-000000-02', key: '' },
        { account: 7, key: 'k3' },
        { key: 'k4' },
        'k5',
        { account: 'APEX-000000-03', key: ' k6 ' }
      ]
    }
    const clean = sanitizeEntryData({ ...blankData(), imported: dirty }, NOW).imported!
    expect(Object.keys(clean).sort()).toEqual(['at', 'contract', 'source', 'tIn', 'tOut', 'trades'])
    expect(clean.at).toBe(0)
    expect(clean.contract).toHaveLength(40)
    expect(clean.contract.startsWith('MES Z6 x')).toBe(true)
    // A trade cannot close before it opened.
    expect(clean.tOut).toBeNull()
    // Each key once; a key is kept exactly as it is (it is compared on the next import) or not at all.
    expect(clean.trades).toEqual([
      { account: 'APEX-000000-01', key: 'k1' },
      { account: 'APEX-000000-03', key: ' k6 ' }
    ])
  })

  it('caps the accounts of one mark', () => {
    const many = Array.from({ length: MAX_MARK_TRADES + 10 }, (_, index) => ({ account: `APEX-000000-${index}`, key: `key-${index}` }))
    expect(sanitizeEntryData(blankData({ imported: mark({ trades: many }) }), NOW).imported!.trades).toHaveLength(MAX_MARK_TRADES)
    expect(MAX_MARK_TRADES).toBe(64)
  })

  it('keeps a leg’s net from a file, and drops the word without a net', () => {
    const fromFile = leg('leg-1', 'acct-1', { netCents: 13876, netFrom: 'file', feesCents: 124, contracts: 2 })
    expect(sanitizeEntryData(blankData({ legs: [fromFile] }), NOW).legs[0]).toEqual(fromFile)
    const noFees = leg('leg-1', 'acct-1', { netCents: -4625, netFrom: 'file' })
    expect(sanitizeEntryData(blankData({ legs: [noFees] }), NOW).legs[0]).toEqual(noFees)
    expect(sanitizeEntryData(blankData({ legs: [leg('leg-1', 'acct-1', { netFrom: 'file' })] }), NOW).legs[0]!.netFrom).toBeNull()
    expect(sanitizeEntryData({ ...blankData(), legs: [{ ...fromFile, netFrom: 'platform' }] }, NOW).legs[0]!.netFrom).toBeNull()
  })
})

describe('sanitising what importing adds to the config', () => {
  const base = (): JournalConfig => journal()

  it('keeps an account’s names in the platform’s files, cleaned, each once, at most eight', () => {
    const config = base()
    const sent = { ...config, accounts: [{ ...config.accounts[0]!, platformIds: ['APEX-000000-01', ' APEX-000000-01 ', 'apex-000000-01', '', 7, 'APEX-000000-07', 'x'.repeat(200)] }, config.accounts[1]!] }
    const clean = sanitizeJournalConfig(sent)
    expect(clean.accounts[0]!.platformIds).toEqual(['APEX-000000-01', 'APEX-000000-07', 'x'.repeat(80)])
    // An account without any stays exactly as it was stored before they existed.
    expect('platformIds' in clean.accounts[1]!).toBe(false)
    expect('platformIds' in sanitizeJournalConfig({ ...config, accounts: [{ ...config.accounts[0]!, platformIds: [] }] }).accounts[0]!).toBe(false)
    const many = Array.from({ length: 20 }, (_, index) => `APEX-000000-${index}`)
    expect(sanitizeJournalConfig({ ...config, accounts: [{ ...config.accounts[0]!, platformIds: many }] }).accounts[0]!.platformIds).toHaveLength(MAX_PLATFORM_IDS)
    expect(MAX_PLATFORM_IDS).toBe(8)
  })

  it('keeps "my usual stop", and adds none to a profile of before', () => {
    const config = base()
    expect('usualStop' in sanitizeJournalConfig(config).profile).toBe(false)
    const withStop = { ...config, profile: { ...config.profile, usualStop: { sp: 1000, nq: null } } }
    expect(sanitizeJournalConfig(withStop).profile.usualStop).toEqual({ sp: 1000, nq: null })
    expect(sanitizeJournalConfig(withStop)).toEqual(withStop)
    // Whole hundredths above nothing, or empty.
    const odd = { ...config, profile: { ...config.profile, usualStop: { sp: 0, nq: 12.5, es: 5 } } }
    expect(sanitizeJournalConfig(odd).profile.usualStop).toEqual({ sp: null, nq: null })
    expect('usualStop' in sanitizeJournalConfig({ ...config, profile: { ...config.profile, usualStop: 10 } }).profile).toBe(false)
  })

  it('keeps what importing remembers, and adds nothing to a config that never imported', () => {
    const config = base()
    expect('importing' in sanitizeJournalConfig(config)).toBe(false)
    expect('importing' in sanitizeJournalConfig({ ...config, importing: null })).toBe(false)
    const importing = { copyTo: 'group-copy', zone: 'America/Chicago', chartOffsets: [-360, -300], dismissed: ['Orders.csv|2048|1796140800000'] }
    expect(sanitizeJournalConfig({ ...config, importing }).importing).toEqual(importing)
    expect(sanitizeJournalConfig({ ...config, importing })).toEqual({ ...config, importing })
    expect(sanitizeJournalConfig({ ...config, importing: {} }).importing).toEqual({ copyTo: null, zone: null, chartOffsets: [], dismissed: [] })
  })

  it('holds what importing remembers to real values', () => {
    const config = base()
    const clean = sanitizeJournalConfig({
      ...config,
      importing: {
        copyTo: 'group-gone',
        zone: 'Mars/Olympus',
        chartOffsets: [-360, -360, 99999, 1.5, '60', 0, 840, -720, 841],
        dismissed: ['a|1|1', 'a|1|1', '', 5, 'x'.repeat(401), 'b|2|2'],
        more: true
      }
    }).importing!
    expect(clean).toEqual({ copyTo: null, zone: null, chartOffsets: [-360, 0, 840, -720], dismissed: ['a|1|1', 'b|2|2'] })
  })

  it('keeps the newest forty files he said "not now" to', () => {
    const config = base()
    const dismissed = Array.from({ length: 55 }, (_, index) => `Orders (${index}).csv|100|${index}`)
    const kept = sanitizeJournalConfig({ ...config, importing: { copyTo: null, zone: null, chartOffsets: [], dismissed } }).importing!.dismissed
    expect(kept).toHaveLength(MAX_DISMISSED)
    expect(kept[0]).toBe('Orders (15).csv|100|15')
    expect(kept[39]).toBe('Orders (54).csv|100|54')
  })

  it('forgets a copy group that is no longer a group', () => {
    const config = base()
    const sent = { ...config, groups: [], importing: { copyTo: 'group-copy', zone: null, chartOffsets: [], dismissed: [] } }
    expect(sanitizeJournalConfig(sent).importing!.copyTo).toBeNull()
  })
})

describe('the built-in view "Needs your notes"', () => {
  it('is entries without notes, oldest first, placed after "Not looked at yet"', () => {
    const ids = BUILT_IN_VIEWS.map((view) => view.id)
    expect(ids).toEqual(['all', 'week', 'by-setup', 'not-looked-at', 'needs-notes', 'mistakes', 'got-away', 'missed'])
    const view = BUILT_IN_VIEWS.find((item) => item.id === 'needs-notes')!
    expect(view).toMatchObject({ name: 'Needs your notes', builtIn: true, lens: { filters: [{ dim: 'noted', values: ['no'], not: false }], scope: { type: 'all' }, period: { type: 'all' } }, arrangement: { sort: [{ by: 'when', dir: 'asc' }] } })
    expect(defaultJournalConfig().views.map((item) => item.id)).toEqual(ids)
    // The sanitiser keeps it as it is.
    expect(sanitizeJournalConfig(defaultJournalConfig()).views.find((item) => item.id === 'needs-notes')).toEqual(view)
  })

  it('is added to a list stored before it existed, next to its neighbour, once', () => {
    const before = defaultJournalConfig()
    before.views = before.views.filter((view) => view.id !== 'needs-notes')
    before.views.push({ ...before.views[0]!, id: 'view-own', name: 'Mine', builtIn: false })
    const after = sanitizeJournalConfig(before)
    expect(after.views.map((view) => view.id)).toEqual(['all', 'week', 'by-setup', 'not-looked-at', 'needs-notes', 'mistakes', 'got-away', 'missed', 'view-own'])
    expect(sanitizeJournalConfig(after).views).toEqual(after.views)
  })

  it('is not put into a list he emptied, or one without its neighbour', () => {
    expect(sanitizeJournalConfig({ ...defaultJournalConfig(), views: [] }).views).toEqual([])
    const own = { ...defaultJournalConfig().views[0]!, id: 'view-own', name: 'Mine', builtIn: false }
    expect(sanitizeJournalConfig({ ...defaultJournalConfig(), views: [own] }).views.map((view) => view.id)).toEqual(['view-own'])
    // A view of his own that happens to be called not-looked-at is not the neighbour.
    expect(sanitizeJournalConfig({ ...defaultJournalConfig(), views: [{ ...own, id: 'not-looked-at' }] }).views.map((view) => view.id)).toEqual(['not-looked-at'])
  })
})

describe('a net from a file', () => {
  const config = journal()
  // A trade his copier's file brought: only an import makes a trade (math.ts `isSaidOnly`), so its money counts.
  const data = (legs: ReturnType<typeof leg>[]) => blankData({ instrument: 'MES', direction: 'long', entryPrice: 738000, exitPrice: 740800, contracts: 1, legs, imported: mark() })

  it('is before fees when the file gave no fees', () => {
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 14000, netFrom: 'file' }), data([]), PLAIN.config.profile)).toEqual({ cents: 14000, fees: null, beforeFees: true, basis: 'typed' })
  })

  it('is the net when the file gave fees (already taken off)', () => {
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 13876, netFrom: 'file', feesCents: 124 }), data([]), PLAIN.config.profile)).toEqual({ cents: 13876, fees: 124, beforeFees: false, basis: 'typed' })
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 14000, netFrom: 'file', feesCents: 0 }), data([]), PLAIN.config.profile)).toEqual({ cents: 14000, fees: 0, beforeFees: false, basis: 'typed' })
  })

  it('leaves every other leg as before: typed and split nets are never "before fees"', () => {
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 14000, netFrom: 'typed' }), data([]), PLAIN.config.profile)).toEqual({ cents: 14000, fees: null, beforeFees: false, basis: 'typed' })
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 14000, netFrom: 'split' }), data([]), PLAIN.config.profile)).toEqual({ cents: 14000, fees: null, beforeFees: false, basis: 'typed' })
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 14000, netFrom: null }), data([]), PLAIN.config.profile)).toEqual({ cents: 14000, fees: null, beforeFees: false, basis: 'typed' })
    // Worked out from the prices: 28 points × $5.
    expect(legNet(leg('l', 'acct-eval-1'), data([]), PLAIN.config.profile)).toEqual({ cents: 14000, fees: null, beforeFees: true, basis: 'worked-out' })
    expect(legNet(leg('l', 'acct-eval-1', { feesCents: 124 }), data([]), PLAIN.config.profile)).toEqual({ cents: 13876, fees: 124, beforeFees: false, basis: 'worked-out' })
    // A leg that was not taken has no result, whatever is on it.
    expect(legNet(leg('l', 'acct-eval-1', { netCents: 14000, netFrom: 'file', status: 'copier-missed' }), data([]), PLAIN.config.profile)).toBeNull()
  })

  it('makes the entry’s money "before fees" as soon as one part is', () => {
    const legs = [leg('a', 'acct-eval-1', { netCents: 13876, netFrom: 'file', feesCents: 124 }), leg('b', 'acct-eval-2', { netCents: 14000, netFrom: 'file' })]
    expect(entryNet(data(legs), { config })).toEqual({ cents: 27876, known: true, partial: false, beforeFees: true, afterFees: true, accountResults: 2 })
    expect(entryNet(data([legs[0]!]), { config }).beforeFees).toBe(false)
  })

  it('reads "from file" in the journal’s own CSV', () => {
    const imported = filed(entry('imp', {
      instrument: 'MES',
      direction: 'long',
      entryPrice: 738000,
      exitPrice: 740800,
      contracts: 1,
      legs: [
        leg('a', 'acct-eval-1', { netCents: 13876, netFrom: 'file', feesCents: 124 }),
        leg('b', 'acct-eval-2', { netCents: 14000, netFrom: 'file' }),
        leg('c', 'acct-pa-1'),
        money(5000, 'acct-own'),
        leg('d', 'acct-ts-1', { netCents: 14000, netFrom: 'file', status: 'copier-missed' })
      ]
    }))
    // Read back with the import's own CSV reader.
    const [header, ...cells] = parseCsv(entriesToCsv([imported], config))
    const column = (name: string): string[] => cells.map((row) => row[header!.indexOf(name)]!)
    expect(column('net basis')).toEqual(['from file', 'from file, before fees', 'worked out, before fees', 'typed', 'copier missed'])
    expect(column('net').slice(0, 4)).toEqual(['138.76', '140.00', '140.00', '50.00'])
    expect(column('fees').slice(0, 2)).toEqual(['1.24', ''])
  })
})

describe('with notes, or needing them', () => {
  const config = journal()
  const bare = entry('bare', { instrument: 'MES', direction: 'long', entryPrice: 738000, exitPrice: 740800, legs: [money(14000, 'acct-eval-1', { netFrom: 'file' })], imported: mark() })
  const ctx = contextFor([bare], config)
  const keys = (patch: Parameters<typeof entry>[1]): string[] => groupKeysOf(entry('e', patch), 'noted', ctx)

  it('is "no" for an entry that holds only numbers, however many', () => {
    expect(groupKeysOf(bare, 'noted', ctx)).toEqual(['no'])
    expect(keys({})).toEqual(['no'])
    expect(keys({ rawText: '  \n ' })).toEqual(['no'])
    // Rule answers, a bias, timeframes and pictures are not notes.
    expect(keys({ bias: 'bullish', timeframes: [{ id: '5m' }], rules: [{ ruleId: 'r', text: 'R', answer: 'followed' }], shots: [{ id: 's', attachmentId: 'att-00000001', role: 'after', caption: '', width: null, height: null }] })).toEqual(['no'])
  })

  it('is "yes" with words, a setup, a confluence, a state or a mistake', () => {
    expect(keys({ rawText: 'silver bullet' })).toEqual(['yes'])
    expect(keys({ setup: 'silver-bullet' })).toEqual(['yes'])
    expect(keys({ confluences: [{ id: 'fvg', tf: null }] })).toEqual(['yes'])
    expect(keys({ states: [{ id: 'calm', phase: null }] })).toEqual(['yes'])
    expect(keys({ mistakes: [{ id: 'moved-stop' }] })).toEqual(['yes'])
    expect(isNoted(blankData({ rawText: 'x' }))).toBe(true)
    expect(isNoted(blankData())).toBe(false)
  })

  it('is a dimension like the others: listed, labelled, filtered, counted and offered', () => {
    expect(ALL_DIMENSIONS).toContain('noted')
    expect(ALL_DIMENSIONS[ALL_DIMENSIONS.length - 1]).toBe('noted')
    expect(labelOf('noted', 'yes', ctx)).toBe('With notes')
    expect(labelOf('noted', 'no', ctx)).toBe('Needs notes')
    expect(dimensionName('noted')).toBe('Notes')
    expect(FILTER_ORDER).toContain('noted')
    // 'starred' is offered as a filter (DAY.md 5.7) whether or not query.ts lists it among its dimensions yet.
    expect([...FILTER_ORDER].sort()).toEqual([...new Set([...ALL_DIMENSIONS, 'starred'])].filter((dim) => dim !== 'mark').sort())

    const noted = entry('noted', { rawText: 'calm, waited for the sweep', day: TODAY })
    const list = [bare, noted]
    const all = contextFor(list, config)
    const lens = BUILT_IN_VIEWS.find((view) => view.id === 'needs-notes')!.lens
    expect(filterEntries(list, lens, all).map((item) => item.id)).toEqual(['bare'])
    expect(facetCounts(list, all, ['noted']).map((facet) => [facet.key, facet.label, facet.count]).sort()).toEqual([
      ['no', 'Needs notes', 1],
      ['yes', 'With notes', 1]
    ])
  })
})
