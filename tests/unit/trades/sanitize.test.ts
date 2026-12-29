import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import {
  entryAttachmentIds,
  isEmptyEntry,
  MAX_ACCOUNTS,
  MAX_CAPTION,
  MAX_CONFIG_LIST,
  MAX_ENTRY_LIST,
  MAX_LEGS,
  MAX_NAME,
  MAX_PARAGRAPH,
  MAX_SHOTS,
  sanitizeEntryData,
  sanitizeJournalConfig
} from '@shared/trades/sanitize'
import type { EntryData, JournalConfig } from '@shared/trades/types'

const NOW = Date.UTC(2026, 10, 19, 15, 0) // Thu 19 Nov 2026, 10:00 in New York
const ATTACHMENT = 'att-00000001'

/** An entry with every field holding something. */
function fullEntry(): EntryData {
  return {
    draft: false,
    kind: 'trade',
    missed: false,
    day: '2026-11-19',
    loggedAt: NOW,
    entryMin: 582,
    exitMin: 601,
    windowStartMin: null,
    windowEndMin: null,
    instrument: 'MES',
    direction: 'long',
    bias: 'bullish',
    session: 'ny-am',
    setup: 'fvg',
    timeframes: [{ id: '5m', origin: { from: 'words', key: 'timeframe:5m' } }, { id: '1h' }],
    confluences: [{ id: 'fvg', tf: '5m', origin: { from: 'words', key: 'confluence:fvg' } }, { id: 'sweep', tf: null }],
    entryPrice: 610425,
    stopPrice: 609825,
    targetPrice: 612025,
    exitPrice: 612025,
    stopDistance: 600,
    resultPoints: 1600,
    outcome: 'win',
    r: 267,
    riskCents: 15000,
    contracts: 2,
    legs: [
      { id: 'leg-1', accountId: 'acct-eval-1', unnamed: null, contracts: 2, instrument: null, status: 'taken', netCents: 16000, netFrom: 'split', feesCents: 248, origin: { from: 'default' } },
      { id: 'leg-2', accountId: null, unnamed: { count: 2, kind: 'evaluation', firm: 'Apex' }, contracts: null, instrument: 'MNQ', status: 'copier-missed', netCents: null, netFrom: null, feesCents: null }
    ],
    tradeCountMin: null,
    tradeCountMax: null,
    winners: null,
    losers: null,
    breakevens: null,
    rules: [
      { ruleId: 'sweep-first', text: 'Liquidity swept first', answer: 'followed', origin: { from: 'words', key: 'rule:sweep-first:followed' } },
      { ruleId: 'risk', text: 'Risk as planned', answer: null }
    ],
    mistakes: [{ id: 'moved-stop' }],
    states: [{ id: 'calm', phase: 'before', origin: { from: 'words', key: 'mindset:calm' } }, { id: 'calm', phase: 'after' }],
    rawText: '  took mes long at 6104.25 after the sweep, felt calm  ',
    writeUp: { tidy: 'Took MES long at 6104.25 after the sweep. Felt calm.', sections: [{ heading: 'happened', sentences: ['Took MES long at 6104.25 after the sweep.'] }, { heading: null, sentences: ['Felt calm.'] }], wordsFixed: 1 },
    shots: [{ id: 'shot-1', attachmentId: ATTACHMENT, role: 'before', caption: 'The sweep', width: 800, height: 600 }],
    noteIds: ['note-00000001'],
    review: { lookedAt: NOW, takeAgain: 'change', model: true, lesson: 'Wait for the close.' },
    reader: { applied: ['timeframe:5m', 'confluence:fvg'], dismissed: ['pnl:16000/total'], spans: { 'timeframe:5m': [{ from: 7, to: 10 }] } },
    origins: { instrument: { from: 'words', key: 'instrument:MES' }, day: { from: 'default' } }
  }
}

describe('sanitizeEntryData', () => {
  it('leaves a well-formed entry exactly as it is, whatever fills it', () => {
    expect(sanitizeEntryData(fullEntry(), 1)).toEqual(fullEntry())
    const run: EntryData = { ...fullEntry(), kind: 'run', entryMin: null, exitMin: null, windowStartMin: 570, windowEndMin: 660, tradeCountMin: 4, tradeCountMax: 5, winners: 3, losers: 1, breakevens: 0 }
    expect(sanitizeEntryData(run, 1)).toEqual(run)
  })

  it('makes a complete, empty entry out of nothing at all', () => {
    for (const junk of [undefined, null, 7, 'text', [], () => 1]) {
      const data = sanitizeEntryData(junk, NOW)
      expect(data).toMatchObject({ draft: false, kind: 'trade', missed: false, day: '2026-11-19', loggedAt: NOW, rawText: '', legs: [], shots: [], rules: [], writeUp: null, origins: {} })
      expect(data.review).toEqual({ lookedAt: null, takeAgain: null, model: false, lesson: '' })
      expect(data.reader).toEqual({ applied: [], dismissed: [], spans: {} })
      expect(isEmptyEntry(data)).toBe(true)
      // Nothing is invented: every fact is empty.
      for (const field of ['entryMin', 'instrument', 'direction', 'setup', 'entryPrice', 'outcome', 'r', 'contracts', 'tradeCountMin'] as const) expect(data[field]).toBeNull()
    }
  })

  it('keeps keys a newer version may have written, and never one inside a list of its own names', () => {
    const data = sanitizeEntryData(
      {
        ...fullEntry(),
        net: 99999,
        winRate: 0.9,
        legs: [{ ...fullEntry().legs[0], secret: 1 }],
        shots: [{ ...fullEntry().shots[0], path: 'C:\\Windows' }],
        review: { ...fullEntry().review, score: 10 },
        origins: { instrument: { from: 'words', key: 'instrument:MES', extra: 1 }, madeUp: { from: 'default' } }
      },
      NOW
    )
    expect(data).toMatchObject({ net: 99999, winRate: 0.9, legs: [{ secret: 1 }], shots: [{ path: 'C:\\Windows' }], review: { score: 10 } })
    // Beside them everything is as it is without them.
    expect(sanitizeEntryData(data, NOW)).toEqual(data)
    expect(sanitizeEntryData(fullEntry(), NOW)).toEqual(fullEntry())
    expect(data.origins).toEqual({ instrument: { from: 'words', key: 'instrument:MES' } })
  })

  it('empties numbers that are out of range or not whole instead of pulling them in', () => {
    const data = sanitizeEntryData(
      {
        ...fullEntry(),
        entryMin: 1440,
        exitMin: -1,
        entryPrice: 6104.25,
        stopPrice: 0,
        targetPrice: 1e12,
        exitPrice: '612025',
        stopDistance: -5,
        resultPoints: Number.NaN,
        r: Infinity,
        riskCents: 0,
        contracts: 0,
        winners: -1,
        losers: 5000,
        loggedAt: -3
      },
      NOW
    )
    for (const field of ['entryMin', 'exitMin', 'entryPrice', 'stopPrice', 'targetPrice', 'exitPrice', 'stopDistance', 'resultPoints', 'r', 'riskCents', 'contracts', 'winners', 'losers'] as const) {
      expect(data[field], field).toBeNull()
    }
    expect(data.loggedAt).toBe(NOW)
  })

  it('keeps a loss, a negative R and a negative net', () => {
    const data = sanitizeEntryData({ ...fullEntry(), resultPoints: -1250, r: -100, legs: [{ ...fullEntry().legs[0], netCents: -75000 }] }, NOW)
    expect(data).toMatchObject({ resultPoints: -1250, r: -100 })
    expect(data.legs[0]!.netCents).toBe(-75000)
  })

  it('falls back to the plain values for the few fields that must hold one', () => {
    const data = sanitizeEntryData({ kind: 'scalp', day: '2026-02-30', draft: 'yes', missed: 1, loggedAt: NOW, shots: [{ id: 's1', attachmentId: ATTACHMENT, role: 'chart' }], legs: [{ id: 'l1', accountId: 'a1', status: 'won' }] }, 5)
    expect(data).toMatchObject({ kind: 'trade', day: '2026-11-19', draft: false, missed: false })
    expect(data.shots[0]).toEqual({ id: 's1', attachmentId: ATTACHMENT, role: 'entry', caption: '', width: null, height: null })
    expect(data.legs[0]).toMatchObject({ status: 'taken', netCents: null, netFrom: null, feesCents: null, contracts: null, instrument: null })
  })

  it('keeps the paragraph exactly as typed, up to its cap, and trims captions and names', () => {
    const typed = '  two spaces first\n\nand a blank line  '
    expect(sanitizeEntryData({ rawText: typed }, NOW).rawText).toBe(typed)
    expect(sanitizeEntryData({ rawText: 'x'.repeat(MAX_PARAGRAPH + 50) }, NOW).rawText).toHaveLength(MAX_PARAGRAPH)
    const data = sanitizeEntryData(
      { shots: [{ id: 's1', attachmentId: ATTACHMENT, role: 'after', caption: `  ${'c'.repeat(MAX_CAPTION + 9)}` }], review: { lesson: ' one\nline ' }, legs: [{ id: 'l1', unnamed: { count: 3, kind: 'evaluation', firm: `  ${'F'.repeat(200)}  ` } }] },
      NOW
    )
    expect(data.shots[0]!.caption).toBe('c'.repeat(MAX_CAPTION))
    expect(data.review.lesson).toBe('one line')
    expect(data.legs[0]!.unnamed!.firm).toBe('F'.repeat(MAX_NAME))
  })

  it('caps every list and keeps each item once', () => {
    const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))
    const data = sanitizeEntryData(
      {
        legs: [...many(MAX_LEGS + 20, (i) => ({ id: `leg-${i}`, accountId: `acct-${i}` })), { id: 'leg-0', accountId: 'again' }],
        shots: many(MAX_SHOTS + 5, (i) => ({ id: `shot-${i}`, attachmentId: ATTACHMENT, role: 'entry' })),
        mistakes: many(MAX_ENTRY_LIST + 5, (i) => ({ id: `m${i}` })),
        rules: many(MAX_ENTRY_LIST + 5, (i) => ({ ruleId: `r${i}`, text: 'A rule', answer: 'na' })),
        noteIds: many(MAX_ENTRY_LIST + 5, (i) => `note-${String(i).padStart(8, '0')}`),
        timeframes: [{ id: '5m' }, { id: '5m' }, { id: '7m' }, { id: '15m' }],
        confluences: [{ id: 'fvg', tf: '5m' }, { id: 'fvg', tf: '5m' }, { id: 'fvg', tf: '15m' }, { id: 'fvg', tf: 'soon' }],
        states: [{ id: 'calm', phase: 'before' }, { id: 'calm', phase: 'before' }, { id: 'calm', phase: 'whenever' }]
      },
      NOW
    )
    expect(data.legs).toHaveLength(MAX_LEGS)
    expect(data.shots).toHaveLength(MAX_SHOTS)
    expect(data.mistakes).toHaveLength(MAX_ENTRY_LIST)
    expect(data.rules).toHaveLength(MAX_ENTRY_LIST)
    expect(data.noteIds).toHaveLength(MAX_ENTRY_LIST)
    expect(data.timeframes).toEqual([{ id: '5m' }, { id: '15m' }])
    expect(data.confluences).toEqual([{ id: 'fvg', tf: '5m' }, { id: 'fvg', tf: '15m' }, { id: 'fvg', tf: null }])
    expect(data.states).toEqual([{ id: 'calm', phase: 'before' }, { id: 'calm', phase: null }])
  })

  it('refuses ids that are not ids, and keeps list ids the config no longer knows', () => {
    const data = sanitizeEntryData(
      {
        setup: 'a setup he removed last month'.replace(/ /g, '-'),
        session: '../../etc',
        confluences: [{ id: 'retired-idea', tf: null }, { id: 'has space', tf: null }, { id: '', tf: null }],
        mistakes: [{ id: '<script>' }, { id: 'x' }],
        legs: [{ id: 'l1', accountId: 'drop table' }, { id: 'l2', accountId: 'acct-9' }, { id: 'bad id', accountId: 'acct-9' }],
        shots: [{ id: 's1', attachmentId: 'short' }, { id: 's2', attachmentId: '../secret.png' }, { id: 's3', attachmentId: ATTACHMENT }],
        noteIds: ['note-00000001', 'nope', 42, 'note-00000001']
      },
      NOW
    )
    expect(data.setup).toBe('a-setup-he-removed-last-month')
    expect(data.session).toBeNull()
    expect(data.confluences).toEqual([{ id: 'retired-idea', tf: null }])
    expect(data.mistakes).toEqual([{ id: 'x' }])
    expect(data.legs.map((l) => l.id)).toEqual(['l2'])
    expect(data.shots.map((s) => s.id)).toEqual(['s3'])
    expect(data.noteIds).toEqual(['note-00000001'])
  })

  it('holds a leg to exactly one of a named account and a count', () => {
    const data = sanitizeEntryData(
      {
        legs: [
          { id: 'both', accountId: 'acct-1', unnamed: { count: 3, kind: 'funded', firm: null } },
          { id: 'neither', accountId: null, unnamed: null },
          { id: 'no-count', unnamed: { count: 0, kind: 'funded' } },
          { id: 'counted', unnamed: { count: 3, kind: 'lucky', firm: '' }, netCents: 140000, netFrom: 'guess' }
        ]
      },
      NOW
    )
    expect(data.legs).toEqual([
      { id: 'both', accountId: 'acct-1', unnamed: null, contracts: null, instrument: null, status: 'taken', netCents: null, netFrom: null, feesCents: null },
      { id: 'counted', accountId: null, unnamed: { count: 3, kind: null, firm: null }, contracts: null, instrument: null, status: 'taken', netCents: 140000, netFrom: null, feesCents: null }
    ])
  })

  it('never writes a run as "5 to 4 trades"', () => {
    expect(sanitizeEntryData({ kind: 'run', tradeCountMin: 5, tradeCountMax: 4 }, NOW)).toMatchObject({ tradeCountMin: 5, tradeCountMax: 5 })
    expect(sanitizeEntryData({ kind: 'run', tradeCountMin: 4, tradeCountMax: 5 }, NOW)).toMatchObject({ tradeCountMin: 4, tradeCountMax: 5 })
    expect(sanitizeEntryData({ kind: 'run', tradeCountMax: 5 }, NOW)).toMatchObject({ tradeCountMin: null, tradeCountMax: 5 })
  })

  it('cleans what the reader left behind without losing a key', () => {
    const data = sanitizeEntryData(
      {
        reader: {
          applied: ['pnl:140000/total', 'pnl:140000/total', '', 7, 'k'.repeat(500)],
          dismissed: 'none',
          spans: { 'pnl:140000/total': [{ from: 3, to: 9 }, { from: 9, to: 3 }, { from: -1, to: 2 }, { from: 1.5, to: 2 }, 'x'], ['__proto__']: [{ from: 0, to: 1 }] }
        },
        writeUp: { tidy: 'Up 1400.', sections: [{ heading: 'verdict', sentences: ['Up 1400.', 5, ''] }, { heading: 'felt', sentences: [] }, 'junk'], wordsFixed: -2 },
        origins: { r: { from: 'words' }, outcome: { from: 'guess', key: 'k' }, setup: 'default' }
      },
      NOW
    )
    expect(data.reader).toEqual({ applied: ['pnl:140000/total'], dismissed: [], spans: { 'pnl:140000/total': [{ from: 3, to: 9 }] } })
    expect(Object.getPrototypeOf(data.reader.spans)).toBe(Object.prototype)
    expect(data.writeUp).toEqual({ tidy: 'Up 1400.', sections: [{ heading: null, sentences: ['Up 1400.'] }], wordsFixed: 0 })
    expect(data.origins).toEqual({})
  })

  it('gives the day of the log time on the New York clock when no day was sent', () => {
    // 03:30 UTC on the 20th is still the evening of the 19th in New York.
    expect(sanitizeEntryData({ loggedAt: Date.UTC(2026, 10, 20, 3, 30) }, 1).day).toBe('2026-11-19')
    expect(sanitizeEntryData({}, Date.UTC(2026, 6, 4, 12, 0)).day).toBe('2026-07-04')
  })
})

describe('isEmptyEntry and entryAttachmentIds', () => {
  it('calls an entry empty only with no words and no picture', () => {
    const blank = sanitizeEntryData({}, NOW)
    expect(isEmptyEntry(blank)).toBe(true)
    expect(isEmptyEntry({ ...blank, rawText: ' \n\t ' })).toBe(true)
    expect(isEmptyEntry({ ...blank, rawText: 'x' })).toBe(false)
    expect(isEmptyEntry({ ...blank, shots: fullEntry().shots })).toBe(false)
    // Facts without words or a picture are still an empty box: nothing he typed would be lost.
    const factsOnly: EntryData = { ...blank, instrument: 'ES', legs: fullEntry().legs }
    expect(isEmptyEntry(factsOnly)).toBe(true)
  })

  it('lists each attachment once', () => {
    const shots = [
      { id: 's1', attachmentId: 'att-00000001', role: 'before' as const, caption: '', width: null, height: null },
      { id: 's2', attachmentId: 'att-00000002', role: 'after' as const, caption: '', width: null, height: null },
      { id: 's3', attachmentId: 'att-00000001', role: 'exit' as const, caption: '', width: null, height: null }
    ]
    expect(entryAttachmentIds({ shots })).toEqual(['att-00000001', 'att-00000002'])
    expect(entryAttachmentIds({ shots: [] })).toEqual([])
  })
})

describe('sanitizeJournalConfig', () => {
  it('keeps his own words for an account, cleaned, without repeats, and leaves them out when there are none', () => {
    const base = defaultJournalConfig()
    const config = sanitizeJournalConfig({
      ...base,
      accounts: [
        { id: 'acct-e1', name: 'Apex Eval 1', firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false, aliases: ['e1', ' E1 ', '', 42, 'eval one'] },
        { id: 'acct-e2', name: 'Apex Eval 2', firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'violet', archived: false }
      ]
    })
    expect(config.accounts[0]!.aliases).toEqual(['e1', 'eval one'])
    expect('aliases' in config.accounts[1]!).toBe(false)
  })

  const account = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: `acct-${n}`, name: `Eval ${n}`, firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false, ...over })

  it('gives what a new journal starts with for anything that is not a config', () => {
    for (const junk of [undefined, null, 3, 'journal', []]) expect(sanitizeJournalConfig(junk)).toEqual(defaultJournalConfig())
    expect(sanitizeJournalConfig({})).toEqual(defaultJournalConfig())
  })

  it('leaves the starting config, and a filled one, exactly as they are', () => {
    expect(sanitizeJournalConfig(defaultJournalConfig())).toEqual(defaultJournalConfig())
    const filled: JournalConfig = {
      ...defaultJournalConfig(),
      profile: { name: 'Sam', timeZone: 'America/Chicago', breakevenBandR100: 15, tradingWindow: { startMin: 570, endMin: 690 } },
      accounts: [
        { id: 'acct-1', name: 'Eval 1', firm: 'Apex', kind: 'evaluation', sizeCents: 5_000_000, color: 'blue', archived: false },
        { id: 'acct-2', name: 'Funded', firm: '', kind: 'funded', sizeCents: null, color: 'amber', archived: true }
      ],
      groups: [{ id: 'grp-1', name: 'All evals', members: [{ accountId: 'acct-1', contracts: 2 }, { accountId: 'acct-2', contracts: null }] }],
      rules: [{ id: 'sweep-first', text: 'Liquidity swept first', aliases: ['swept liquidity', 'took the lows'], active: true, archived: false, auto: null }, { id: 'window', text: 'Inside my time window', aliases: [], active: false, archived: false, auto: 'time-window' }],
      setups: [{ id: 'fvg', name: 'FVG', aliases: ['fair value gap'], archived: false }],
      confluences: [{ id: 'sweep', name: 'Liquidity sweep', aliases: [], archived: true }],
      states: [{ id: 'fomo', name: 'FOMO', aliases: ['chasing'], strong: ['fomo'], archived: false }],
      mistakes: [{ id: 'moved-stop', name: 'Moved the stop', aliases: [], archived: false }],
      ui: {
        view: 'stats',
        lens: { scope: { type: 'accounts', accountIds: ['acct-1'] }, period: { type: 'range', from: '2026-11-02', to: '2026-11-20' }, filters: [{ dim: 'rule', values: ['sweep-first:followed'], not: true }], unit: 'r' },
        arrangement: { group: 'setup', sort: [{ by: 'net', dir: 'asc' }, { by: 'when', dir: 'desc' }], layout: 'pictures', columns: ['time', 'net', 'r'] },
        activeViewId: null,
        calendarTint: 'plan',
        statsPage: 'process'
      }
    }
    expect(sanitizeJournalConfig(filled)).toEqual(filled)
  })

  it('keeps a mark filter and a mark grouping, in the lens and in a saved view (a Process box opens with one)', () => {
    const lens = { scope: { type: 'all' }, period: { type: 'all' }, filters: [{ dim: 'plan', values: ['followed'], not: false }, { dim: 'mark', values: ['up'], not: false }], unit: 'money' }
    const arrangement = { group: 'mark', sort: [{ by: 'when', dir: 'desc' }], layout: 'table', columns: null }
    const config = sanitizeJournalConfig({ ui: { lens, arrangement }, views: [{ id: 'v-up', name: 'Up days', lens, arrangement, builtIn: false }] })
    expect(config.ui.lens.filters).toEqual(lens.filters)
    expect(config.ui.arrangement.group).toBe('mark')
    expect(config.views.find((view) => view.id === 'v-up')).toMatchObject({ lens: { filters: lens.filters }, arrangement: { group: 'mark' } })
  })

  it('fills only the parts that are missing', () => {
    const config = sanitizeJournalConfig({ profile: { name: '  Sam  ' }, accounts: [account(1)], ui: { view: 'calendar' } })
    const base = defaultJournalConfig()
    expect(config.profile).toEqual({ ...base.profile, name: 'Sam' })
    expect(config.accounts).toHaveLength(1)
    expect(config.windows).toEqual(base.windows)
    expect(config.views).toEqual(base.views)
    expect(config.ui).toEqual({ ...base.ui, view: 'calendar' })
  })

  it('keeps a list he emptied empty', () => {
    const config = sanitizeJournalConfig({ ...defaultJournalConfig(), windows: [], views: [], rules: [] })
    expect(config.windows).toEqual([])
    expect(config.views).toEqual([])
    expect(config.rules).toEqual([])
  })

  it('drops junk: items without a usable id, bad kinds, repeated ids', () => {
    const config = sanitizeJournalConfig({
      laterOn: true,
      version: 7,
      accounts: [account(1, { color: 'teal', sizeCents: -1 }), account(1, { name: 'Same id again' }), account(2, { kind: 'hedge fund' }), account(3, { id: 'not an id' }), 'acct', null],
      groups: [{ id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-1', contracts: 0 }, { accountId: 'acct-1', contracts: 2 }, { accountId: 'acct-gone', contracts: 1 }] }],
      rules: [{ id: 'r1', text: ' A   rule\nover two lines ', aliases: ['one', 'ONE', ' ', 5, 'two'], active: 'yes', auto: 'by-magic' }],
      setups: [{ id: 'fvg', name: 'FVG', aliases: [], strong: 'no', hidden: true }],
      windows: [{ id: 'w1', name: 'Mine', kind: 'session', startMin: 600, endMin: 1500 }, { id: 'w2', name: 'Odd', kind: 'nap', startMin: 1, endMin: 2 }, { id: 'w3', name: 'Over midnight', kind: 'killzone', startMin: 1200, endMin: 60 }],
      views: [{ id: 'v1', name: 'Mine', lens: { scope: { type: 'kind', kind: 'huge' }, period: { type: 'range', from: '2026-11-20', to: '2026-11-02' }, filters: [{ dim: 'colour', values: ['x'] }, { dim: 'setup', values: ['fvg', 'fvg', 9], not: 'no' }], unit: 'euros' }, arrangement: { group: 'luck', sort: [{ by: 'net', dir: 'up' }, { by: 'net', dir: 'asc' }, { by: 'mood', dir: 'asc' }], layout: 'cards', columns: ['net', 'net', 'secret'] } }]
    })
    // Not junk: a newer version may have written it.
    expect(config).toHaveProperty('laterOn', true)
    expect(config.version).toBe(1)
    expect(config.accounts).toEqual([{ id: 'acct-1', name: 'Eval 1', firm: 'Apex', kind: 'evaluation', sizeCents: null, color: 'gray', archived: false }])
    expect(config.groups).toEqual([{ id: 'grp-1', name: 'Evals', members: [{ accountId: 'acct-1', contracts: null }] }])
    expect(config.rules).toEqual([{ id: 'r1', text: 'A rule over two lines', aliases: ['one', 'two'], active: false, archived: false, auto: null }])
    expect(config.setups).toEqual([{ id: 'fvg', name: 'FVG', aliases: [], archived: false }])
    expect(config.windows.map((w) => w.id)).toEqual(['w3'])
    expect(config.views).toEqual([
      {
        id: 'v1',
        name: 'Mine',
        lens: { scope: { type: 'all' }, period: { type: 'range', from: '2026-11-02', to: '2026-11-20' }, filters: [{ dim: 'setup', values: ['fvg'], not: false }], unit: 'money' },
        arrangement: { group: null, sort: [{ by: 'net', dir: 'desc' }], layout: 'table', columns: ['net'] },
        builtIn: false
      }
    ])
  })

  it('holds the profile to real values', () => {
    const base = defaultJournalConfig().profile
    expect(sanitizeJournalConfig({ profile: { name: 'K'.repeat(300), timeZone: 'Mars/Olympus', breakevenBandR100: 5000, tradingWindow: { startMin: 600, endMin: 2000 } } }).profile).toEqual({ ...base, name: 'K'.repeat(MAX_NAME) })
    expect(sanitizeJournalConfig({ profile: { timeZone: 'Europe/London', breakevenBandR100: 0, tradingWindow: { startMin: 480, endMin: 660 } } }).profile).toEqual({ name: '', timeZone: 'Europe/London', breakevenBandR100: 0, tradingWindow: { startMin: 480, endMin: 660 } })
  })

  it('caps the lists', () => {
    const config = sanitizeJournalConfig({
      accounts: Array.from({ length: MAX_ACCOUNTS + 30 }, (_, i) => account(i)),
      setups: Array.from({ length: MAX_CONFIG_LIST + 30 }, (_, i) => ({ id: `s${i}`, name: `Setup ${i}`, aliases: [], archived: false }))
    })
    expect(config.accounts).toHaveLength(MAX_ACCOUNTS)
    expect(config.setups).toHaveLength(MAX_CONFIG_LIST)
  })
})
