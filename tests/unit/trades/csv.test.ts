import { describe, expect, it } from 'vitest'
import { CSV_COLUMNS, entriesToCsv, neutralise } from '@shared/trades/csv'
import type { Entry } from '@shared/trades/types'
import { leg } from './harness'
import { entry, filed, journal, money, rules } from './fixtures'

const config = journal()

/** A small RFC 4180 reader, so the tests check what a spreadsheet would see. */
function parse(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < csv.length; index++) {
    const ch = csv[index]!
    if (quoted) {
      if (ch === '"' && csv[index + 1] === '"') {
        cell += '"'
        index++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\r' && csv[index + 1] === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
      index++
    } else cell += ch
  }
  return rows
}

function table(entries: Entry[]): Array<Record<string, string>> {
  const [header, ...rows] = parse(entriesToCsv(entries, config).slice(1))
  return rows.map((row) => Object.fromEntries(header!.map((name, index) => [name, row[index] ?? ''])))
}

const full = filed(entry('entry-full', {
  day: '2026-11-19',
  // 16:02 in New York.
  loggedAt: Date.UTC(2026, 10, 19, 21, 2),
  entryMin: 9 * 60 + 42,
  exitMin: 10 * 60 + 5,
  instrument: 'MES',
  direction: 'long',
  bias: 'bullish',
  setup: 'silver-bullet',
  confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }],
  timeframes: [{ id: '5m' }, { id: '1h' }],
  entryPrice: 610425,
  stopPrice: 609625,
  targetPrice: 613025,
  exitPrice: 612025,
  contracts: 2,
  legs: [
    leg('l1', 'acct-eval-1', { feesCents: 248 }),
    leg('l2', 'acct-pa-1', { netCents: 15000, netFrom: 'typed', contracts: 3 }),
    leg('l3', null, { unnamed: { count: 3, kind: 'evaluation', firm: 'Topstep' }, netCents: -4550, netFrom: 'split' }),
    leg('l4', 'acct-own', { status: 'skipped' }),
    leg('l5', 'acct-ts-1', { status: 'copier-missed' }),
    leg('l6', 'acct-eval-2', { instrument: 'ES' })
  ],
  rules: [...rules('followed', 'broken', 'na', null), { ruleId: 'rule-x', text: 'Waited, for "the" killzone', answer: 'broken' }],
  mistakes: [{ id: 'chased' }, { id: 'moved-stop' }],
  states: [{ id: 'calm', phase: 'before' }, { id: 'fomo', phase: 'during' }, { id: 'relieved', phase: 'after' }, { id: 'tired', phase: null }],
  review: { lookedAt: Date.UTC(2026, 10, 20, 14, 30), takeAgain: 'change', model: true, lesson: '' },
  shots: [{ id: 'shot-1', attachmentId: 'att-00000001', role: 'entry', caption: '', width: null, height: null }],
  rawText: 'took the long, "textbook" entry\nheld to target'
}))

describe('the file', () => {
  it('starts with a byte-order mark, ends every line with CRLF, and has the columns of the spec', () => {
    const csv = entriesToCsv([full], config)
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.endsWith('\r\n')).toBe(true)
    // The only bare line feeds are the one he typed inside the paragraph, once on each of the six rows.
    expect(csv.replace(/\r\n/g, '').split('\n')).toHaveLength(1 + 6)
    expect(parse(csv.slice(1))[0]).toEqual(CSV_COLUMNS)
    expect(CSV_COLUMNS).toEqual([
      'entry id', 'day', 'weekday', 'kind', 'calendar', 'missed', 'time in', 'time out', 'session', 'instrument', 'direction', 'bias', 'setup', 'confluences', 'timeframes', 'in', 'stop',
      'target', 'out', 'points', 'R', 'outcome', 'trades in run', 'winners', 'losers', 'account', 'account kind', 'firm', 'accounts in row', 'contracts', 'net', 'net basis',
      'fees', 'plan followed', 'plan answered', 'rules broken', 'mistakes', 'states', 'states before', 'states during', 'states after', 'take again', 'model', 'looked at',
      'logged at', 'pictures', 'paragraph'
    ])
  })

  it('says which calendar each entry is in: Eval, or Funded (book.ts), right after its kind', () => {
    const rows = table([filed(entry('entry-eval', { rawText: 'an eval trade' })), filed(entry('entry-funded', { rawText: 'a funded trade', book: 'funded' }))])
    expect(rows.map((row) => [row['entry id'], row.kind, row.calendar])).toEqual([
      ['entry-eval', 'trade', 'Eval'],
      ['entry-funded', 'trade', 'Funded']
    ])
    expect(CSV_COLUMNS.indexOf('calendar')).toBe(CSV_COLUMNS.indexOf('kind') + 1)
    // His words stay the last cell of the row.
    expect(entriesToCsv([filed(entry('entry-funded-plain', { rawText: 'plain words', book: 'funded' }))], config)).toContain(',Funded,')
    expect(entriesToCsv([filed(entry('entry-funded-plain', { rawText: 'plain words', book: 'funded' }))], config)).toContain(',plain words\r\n')
  })

  it('writes just the header for no entries, and never a draft or a trashed entry', () => {
    expect(entriesToCsv([], config)).toBe(`﻿${CSV_COLUMNS.join(',')}\r\n`)
    expect(table([filed(entry('draft', { draft: true, rawText: 'unsent' })), filed(entry('trashed', {}, { deletedAt: 3 }))])).toEqual([])
  })
})

describe('rows', () => {
  const rows = table([full])

  it('has one row per leg, the entry’s facts on each', () => {
    expect(rows).toHaveLength(6)
    for (const row of rows) {
      expect(row).toMatchObject({
        'entry id': 'entry-full', day: '2026-11-19', weekday: 'Thu', kind: 'trade', missed: 'no', 'time in': '09:42', 'time out': '10:05', session: 'NY AM', direction: 'long', bias: 'bullish',
        setup: 'Silver Bullet', confluences: '5m FVG; Liquidity sweep', timeframes: '5m; 1h', in: '6104.25', stop: '6096.25', target: '6130.25', out: '6120.25', points: '16', R: '2', outcome: 'win',
        'trades in run': '', winners: '', losers: '', 'plan followed': '1', 'plan answered': '3', 'rules broken': 'Rule 2; Waited, for "the" killzone', mistakes: 'Chased; Moved stop',
        states: 'Tired', 'states before': 'Calm', 'states during': 'FOMO', 'states after': 'Relieved', 'take again': 'with a change', model: 'yes', 'looked at': '2026-11-20 09:30',
        'logged at': '2026-11-19 16:02', pictures: '1', paragraph: 'took the long, "textbook" entry\nheld to target'
      })
    }
  })

  it('gives each leg its account, size, net and how the net is known', () => {
    const legs = rows.map((row) => [row.account, row['account kind'], row.firm, row['accounts in row'], row.instrument, row.contracts, row.net, row['net basis'], row.fees])
    expect(legs).toEqual([
      // 16 points × $5 × 2 contracts, less $2.48 of fees.
      ['Eval 1', 'evaluation', 'Apex', '1', 'MES', '2', '157.52', 'worked out', '2.48'],
      ['PA 1', 'funded', 'Apex', '1', 'MES', '3', '150.00', 'typed', ''],
      ['not named', 'evaluation', 'Topstep', '3', 'MES', '2', '-45.50', 'split by size', ''],
      ['Own', 'personal', '', '1', 'MES', '2', '', 'skipped', ''],
      ['Topstep 1', 'evaluation', 'Topstep', '1', 'MES', '2', '', 'copier missed', ''],
      // Minis on this account: 16 points × $50 × 2, fees not known.
      ['Eval 2', 'evaluation', 'Apex', '1', 'ES', '2', '1600.00', 'worked out, before fees', '']
    ])
  })

  it('writes one row for an entry without legs, and leaves what is not known empty', () => {
    const [row] = table([filed(entry('entry-bare', { rawText: 'just words' }))])
    expect(row).toMatchObject({ 'entry id': 'entry-bare', kind: 'trade', account: '', 'accounts in row': '', net: '', 'net basis': '', in: '', R: '', outcome: '', 'plan followed': '', 'plan answered': '', 'looked at': '', 'take again': '', model: 'no', pictures: '0', paragraph: 'just words' })
    expect(table([filed(entry('a')), filed(entry('b', { legs: [money(100), money(200)] }))])).toHaveLength(3)
  })

  it('writes a run with its window and counts, and something not taken as missed', () => {
    const [run] = table([filed(entry('entry-run', { kind: 'run', windowStartMin: 570, windowEndMin: 615, tradeCountMin: 4, tradeCountMax: 5, winners: 3, losers: 1, r: -150, legs: [money(140000, 'acct-pa-1')] }))])
    expect(run).toMatchObject({ kind: 'run', 'time in': '09:30', 'time out': '10:15', 'trades in run': '4 to 5', winners: '3', losers: '1', R: '-1.5', outcome: '', net: '1400.00', 'net basis': 'typed' })
    expect(table([filed(entry('exact', { kind: 'run', tradeCountMin: 4, tradeCountMax: 4 }))])[0]!['trades in run']).toBe('4')
    expect(table([filed(entry('seen', { missed: true }))])[0]!.missed).toBe('yes')
  })

  it('writes no money for something he did not take, as the journal shows none', () => {
    // The accounts and size carried over from the last entry, and the prices he watched.
    const watched = filed(entry('entry-watched', { missed: true, instrument: 'MES', direction: 'long', entryPrice: 610000, stopPrice: 609500, exitPrice: 611000, contracts: 2, legs: [leg('l-carried', 'acct-eval-1'), money(25000, 'acct-eval-2')] }))
    const rows = table([watched])
    expect(rows.map((row) => [row.account, row.net, row['net basis']])).toEqual([
      ['Eval 1', '', 'not taken'],
      ['Eval 2', '', 'not taken']
    ])
    // The facts of what he watched stay.
    expect(rows[0]).toMatchObject({ missed: 'yes', points: '10', in: '6100', stop: '6095', out: '6110' })
    // Nor a result of his own: no R and no outcome, as the Log and the entry page show it.
    expect(rows[0]).toMatchObject({ R: '', outcome: '' })
  })
})

describe('cells', () => {
  it('leaves numbers as numbers: no quotes, no apostrophe, a plain minus', () => {
    const csv = entriesToCsv([filed(entry('entry-loss', { direction: 'short', entryPrice: 2145050, exitPrice: 2150000, stopDistance: 3300, legs: [money(-120050)] }))], config)
    const line = csv.split('\r\n')[1]!
    expect(line).toContain(',21450.5,')
    expect(line).toContain(',-49.5,-1.5,loss,')
    expect(line).toContain(',-1200.50,typed,')
    expect(line).not.toContain("'-")
  })

  it('makes a text cell that looks like a formula harmless', () => {
    for (const start of ['=', '+', '-', '@']) {
      const [row] = table([filed(entry('entry-formula', { rawText: `${start}SUM(A1:A9)` }))])
      expect(row!.paragraph).toBe(`'${start}SUM(A1:A9)`)
    }
    expect(neutralise('=cmd|x')).toBe("'=cmd|x")
    expect(neutralise('\t=1+1')).toBe("'\t=1+1")
    expect(neutralise('up 1400 = good')).toBe('up 1400 = good')
    expect(neutralise('')).toBe('')
    // His own list names and captions are text too.
    const named = journal()
    named.accounts[0]!.name = '=HYPERLINK("http://x","y")'
    named.setups[0]!.name = '@home'
    const csv = entriesToCsv([filed(entry('entry-named', { setup: named.setups[0]!.id, legs: [money(100, 'acct-eval-1')] }))], named)
    const [, row] = parse(csv.slice(1))
    expect(row).toContain('\'=HYPERLINK("http://x","y")')
    expect(row).toContain("'@home")
  })

  it('quotes commas, quotes and line breaks, doubling the quotes', () => {
    const csv = entriesToCsv([filed(entry('entry-quote', { rawText: 'said "wait", then\r\nwent' }))], config)
    expect(csv).toContain(',"said ""wait"", then\r\nwent"\r\n')
    expect(table([filed(entry('entry-quote', { rawText: 'said "wait", then\r\nwent' }))])[0]!.paragraph).toBe('said "wait", then\r\nwent')
    // Plain text needs no quotes.
    expect(entriesToCsv([filed(entry('entry-plain', { rawText: 'plain words' }))], config)).toContain(',plain words\r\n')
  })
})
