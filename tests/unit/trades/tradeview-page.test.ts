/**
 * What the trade page works out (trades/entry/tradeview.ts): the rows of numbers, how long a
 * trade was held, its session and killzone, the one question a trade from words may be asked,
 * the chips he ticks (order, ticking, what the reader remembers), what a marked word's trades
 * made, and the line after going through a day. The figures are math.ts's and query.ts's own.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { filterEntries, summarize } from '@shared/trades/query'
import type { EntryData, Lens } from '@shared/trades/types'
import {
  contractHint,
  hasNumbers,
  heldMs,
  markFilter,
  markStats,
  numberRows,
  placeLine,
  placeParts,
  placeOf,
  sizeLine,
  sizeQuestion,
  tickChip,
  tickChips,
  tickLabel,
  usageOf,
  walkLine
} from '../../../src/renderer/src/trades/entry/tradeview'
import { contextFor, entry, filed, journal, money, trade } from './fixtures'
import { blankData, PLAIN } from './harness'

const data = (patch: Partial<EntryData> = {}): EntryData => blankData({ day: '2026-11-27', ...patch })
const texts = (rows: ReturnType<typeof numberRows>): Record<string, string[]> => Object.fromEntries(rows.map((row) => [row.id, row.cells.map((cell) => cell.text)]))

describe('the rows of numbers', () => {
  it('a trade: In and Out with their times, stop and target, and how long it was held', () => {
    const rows = numberRows(data({ entryPrice: 621425, exitPrice: 620650, entryMin: 578, exitMin: 589, stopPrice: 621825, targetPrice: 620600 }), PLAIN.config.profile)
    expect(rows.map((row) => row.label)).toEqual(['In', 'Out', 'Stop', 'Target'])
    expect(texts(rows)).toEqual({ in: ['6214.25', '9:38'], out: ['6206.50', '9:49'], stop: ['6218.25'], target: ['6206.00'] })
    expect(rows.find((row) => row.id === 'out')!.note).toBe('11 min')
    expect(rows.every((row) => row.cells.every((cell) => !cell.dim && cell.key === null))).toBe(true)
  })

  it('a number the trade does not have is an empty cell with its editor, never a made-up value', () => {
    const rows = numberRows(data({ entryPrice: 621425 }), PLAIN.config.profile)
    expect(texts(rows)).toEqual({ in: ['6214.25', ''], out: ['', ''], stop: [''], target: [''] })
    expect(rows.flatMap((row) => row.cells.map((cell) => cell.field))).toEqual(['entryPrice', 'entryMin', 'exitPrice', 'exitMin', 'stopPrice', 'targetPrice'])
    expect(rows.find((row) => row.id === 'out')!.note).toBeNull()
  })

  it('his usual stop is a distance, and dim; a stop read from his words carries its reading', () => {
    const usual = numberRows(data({ stopDistance: 400, origins: { stopDistance: { from: 'default' } } }), PLAIN.config.profile).find((row) => row.id === 'stop')!
    expect(usual.cells[0]).toMatchObject({ field: 'stopDistance', text: '4 pts', dim: true, key: null })
    const read = numberRows(data({ stopPrice: 739525, origins: { stopPrice: { from: 'words', key: 'stop:739525' } } }), PLAIN.config.profile).find((row) => row.id === 'stop')!
    expect(read.cells[0]).toMatchObject({ field: 'stopPrice', text: '7395.25', dim: false, key: 'stop:739525' })
  })

  it('a run has its window and its counts, and no In or Out', () => {
    const rows = numberRows(data({ kind: 'run', windowStartMin: 570, windowEndMin: 615, tradeCountMin: 4, tradeCountMax: 4, winners: 3, losers: 1 }), PLAIN.config.profile)
    expect(rows.map((row) => row.id)).toEqual(['window', 'count'])
    expect(texts(rows)).toEqual({ window: ['9:30–10:15'], count: ['4 trades', '3 winners', '1 loser'] })
    const bare = numberRows(data({ kind: 'run' }), PLAIN.config.profile)
    expect(texts(bare)).toEqual({ window: [''], count: [''] })
  })

  it('held: exact from the file, else from the two times; over midnight; unknown without both', () => {
    expect(heldMs({ imported: null, entryMin: 578, exitMin: 589 })).toBe(11 * 60_000)
    expect(heldMs({ imported: { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [], tIn: 1_000_000, tOut: 1_052_000 }, entryMin: 578, exitMin: 578 })).toBe(52_000)
    expect(heldMs({ imported: null, entryMin: 23 * 60 + 50, exitMin: 5 })).toBe(15 * 60_000)
    expect(heldMs({ imported: null, entryMin: 578, exitMin: null })).toBeNull()
    expect(heldMs({ imported: { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [], tIn: 1_000_000, tOut: null }, entryMin: null, exitMin: null })).toBeNull()
  })

  it('the rows are drawn at once for a trade with facts, a run, anything from a file; words alone wait to be asked', () => {
    expect(hasNumbers(data({ rawText: 'felt tired today' }))).toBe(false)
    expect(hasNumbers(data({ direction: 'short' }))).toBe(true)
    expect(hasNumbers(data({ kind: 'run' }))).toBe(true)
    expect(hasNumbers(data({ imported: { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [], tIn: 1, tOut: 2 } }))).toBe(true)
  })

  it('size and market on one line', () => {
    expect(sizeLine({ contracts: 3, instrument: 'MES' })).toBe('3 MES')
    expect(sizeLine({ contracts: null, instrument: 'NQ' })).toBe('NQ')
    expect(sizeLine({ contracts: 1, instrument: null })).toBe('1 contract')
    expect(sizeLine({ contracts: null, instrument: null })).toBeNull()
  })
})

describe('the place', () => {
  const config = defaultJournalConfig()

  it('the session and killzone the time falls in; nothing without a time', () => {
    const place = placeOf(data({ entryMin: 9 * 60 + 52 }), config)
    expect(place).toEqual({ session: 'NY AM', sessionSaid: false, killzones: ['NY AM killzone'] })
    // The session is not said twice when the killzone's name begins with it.
    expect(placeLine(place)).toBe('NY AM killzone')
    expect(placeLine({ ...place, session: 'London' })).toBe('London · NY AM killzone')
    expect(placeLine(placeOf(data(), config))).toBe('')
  })

  it('a session he said wins over the time, and says it was said', () => {
    const place = placeOf(data({ entryMin: 9 * 60 + 52, session: 'london' }), config)
    expect(place.session).toBe('London')
    expect(place.sessionSaid).toBe(true)
    // On the page the session is a button with the killzones after it: said once there too, by the killzone that says it.
    expect(placeParts(place)).toEqual(['London', 'NY AM killzone'])
    expect(placeParts(placeOf(data({ entryMin: 9 * 60 + 52, session: 'ny-am' }), config))).toEqual(['NY AM killzone'])
    expect(placeParts({ session: 'NY AM', sessionSaid: true, killzones: ['Silver bullet', 'NY AM killzone'] })).toEqual(['NY AM killzone', 'Silver bullet'])
  })

  it('a time that is only when it was logged places nothing', () => {
    expect(placeLine(placeOf(data({ entryMin: 9 * 60 + 52, origins: { entryMin: { from: 'default' } } }), config))).toBe('')
  })
})

describe('micro or mini', () => {
  it('asked only of a trade made from words that does not say the contract', () => {
    expect(sizeQuestion(data({ direction: 'short', entryPrice: 621425 }))).toEqual(['MES', 'ES', 'MNQ', 'NQ'])
    expect(sizeQuestion(data({ direction: 'short', instrument: 'MES', origins: { instrument: { from: 'default' } } }))).toEqual(['MES', 'ES'])
    expect(sizeQuestion(data({ direction: 'short', instrument: 'NQ', origins: { instrument: { from: 'default' } } }))).toEqual(['MNQ', 'NQ'])
  })

  it('never of a trade that says it, a file\'s trade, a run, something not taken, or words with no trade', () => {
    expect(sizeQuestion(data({ direction: 'short', instrument: 'MES' }))).toBeNull()
    expect(sizeQuestion(data({ direction: 'short', instrument: 'MES', origins: { instrument: { from: 'words', key: 'instrument:MES' } } }))).toBeNull()
    expect(sizeQuestion(data({ direction: 'short', imported: { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [], tIn: 1, tOut: 2 } }))).toBeNull()
    expect(sizeQuestion(data({ kind: 'run', tradeCountMin: 3, tradeCountMax: 3 }))).toBeNull()
    expect(sizeQuestion(data({ direction: 'short', missed: true }))).toBeNull()
    expect(sizeQuestion(data({ rawText: 'slept badly' }))).toBeNull()
  })

  it('each choice says what it is worth', () => {
    expect(contractHint('MES')).toBe('Micro, $5 a point')
    expect(contractHint('ES')).toBe('Mini, $50 a point')
    expect(contractHint('MNQ')).toBe('Micro, $2 a point')
    expect(contractHint('NQ')).toBe('Mini, $20 a point')
  })
})

describe('the chips', () => {
  const config = defaultJournalConfig()
  const history = [
    entry('a', { confluences: [{ id: 'sweep', tf: null }, { id: 'fvg', tf: '5m' }], setup: 'judas' }),
    entry('b', { confluences: [{ id: 'sweep', tf: null }], setup: 'judas', mistakes: [{ id: 'chased' }] }),
    entry('c', { confluences: [{ id: 'sweep', tf: '1m' }, { id: 'sweep', tf: '5m' }, { id: 'mss', tf: null }], setup: 'unicorn' }),
    entry('draft', { draft: true, confluences: [{ id: 'ob', tf: null }] }),
    entry('day', { kind: 'day', confluences: [{ id: 'ob', tf: null }] })
  ]

  it('counts each entry once for an item, and never a draft or a day record', () => {
    const counts = usageOf(history, 'confluences')
    expect(counts.get('sweep')).toBe(3)
    expect(counts.get('fvg')).toBe(1)
    expect(counts.get('ob')).toBeUndefined()
    expect(usageOf(history, 'setups').get('judas')).toBe(2)
    expect(usageOf(history, 'mistakes').get('chased')).toBe(1)
  })

  it('the ones on first, in the order they were put on; then the rest, most used first, the list\'s order on a tie', () => {
    const chips = tickChips(data({ confluences: [{ id: 'mss', tf: null }, { id: 'fvg', tf: '5m', origin: { from: 'words', key: 'confluence:fvg' } }] }), config, 'confluences', usageOf(history, 'confluences'))
    expect(chips.slice(0, 2)).toEqual([
      { id: 'mss', key: 'mss@', text: 'MSS', on: true, fromWords: false },
      { id: 'fvg', key: 'fvg@5m', text: 'FVG 5m', on: true, fromWords: true }
    ])
    const rest = chips.slice(2)
    expect(rest.every((chip) => !chip.on)).toBe(true)
    expect(rest[0]!.id).toBe('sweep')
    expect(rest.some((chip) => chip.id === 'mss' || chip.id === 'fvg')).toBe(false)
    // Unused items keep the list's own order.
    const unused = rest.slice(1).map((chip) => chip.id)
    const listOrder = config.confluences.filter((item) => !item.archived && !['mss', 'fvg', 'sweep'].includes(item.id)).map((item) => item.id)
    expect(unused).toEqual(listOrder)
  })

  it('an archived item is offered no more, but stays on a trade that has it', () => {
    const archived = { ...config, confluences: config.confluences.map((item) => (item.id === 'smt' || item.id === 'ob' ? { ...item, archived: true } : item)) }
    const chips = tickChips(data({ confluences: [{ id: 'ob', tf: null }] }), archived, 'confluences', new Map())
    expect(chips[0]).toMatchObject({ id: 'ob', on: true })
    expect(chips.some((chip) => chip.id === 'smt')).toBe(false)
  })

  it('a tick puts it on by hand; an untick takes that one off', () => {
    const start = data({ confluences: [{ id: 'fvg', tf: '5m' }, { id: 'fvg', tf: '1m' }] })
    const on = tickChip(start, 'confluences', { id: 'sweep', key: 'sweep', on: false }, config)
    expect(on.confluences).toEqual([{ id: 'fvg', tf: '5m' }, { id: 'fvg', tf: '1m' }, { id: 'sweep', tf: null }])
    const off = tickChip(on, 'confluences', { id: 'fvg', key: 'fvg@1m', on: true }, config)
    expect(off.confluences).toEqual([{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }])
  })

  it('what the reader ticked and he unticked is remembered as turned down', () => {
    const start = data({ confluences: [{ id: 'fvg', tf: '5m', origin: { from: 'words', key: 'confluence:fvg@5m' } }], reader: { applied: ['confluence:fvg@5m'], dismissed: [], spans: {} } })
    const off = tickChip(start, 'confluences', { id: 'fvg', key: 'fvg@5m', on: true }, config)
    expect(off.confluences).toEqual([])
    expect(off.reader.dismissed).toContain('confluence:fvg@5m')
    expect(off.reader.applied).not.toContain('confluence:fvg@5m')
  })

  it('a setup is one of: ticking another replaces it, ticking it again clears it', () => {
    const start = data({ setup: 'judas', origins: { setup: { from: 'words', key: 'setup:judas' } }, reader: { applied: ['setup:judas'], dismissed: [], spans: {} } })
    const other = tickChip(start, 'setups', { id: 'unicorn', key: 'unicorn', on: false }, config)
    expect(other.setup).toBe('unicorn')
    expect(other.origins.setup).toBeUndefined()
    expect(other.reader.dismissed).toContain('setup:judas')
    expect(tickChip(other, 'setups', { id: 'unicorn', key: 'unicorn', on: true }, config).setup).toBeNull()
    expect(tickChips(other, config, 'setups', new Map()).filter((chip) => chip.on).map((chip) => chip.id)).toEqual(['unicorn'])
  })

  it('states and mistakes tick the same way', () => {
    const state = tickChip(data(), 'states', { id: 'calm', key: 'calm', on: false }, config)
    expect(state.states).toEqual([{ id: 'calm', phase: null }])
    expect(tickChips(state, config, 'states', new Map())[0]).toMatchObject({ id: 'calm', key: 'calm@', on: true })
    expect(tickChip(state, 'states', { id: 'calm', key: 'calm@', on: true }, config).states).toEqual([])
    const mistake = tickChip(data(), 'mistakes', { id: 'chased', key: 'chased', on: false }, config)
    expect(mistake.mistakes).toEqual([{ id: 'chased' }])
    expect(tickChip(mistake, 'mistakes', { id: 'chased', key: 'chased', on: true }, config).mistakes).toEqual([])
  })

  it('the undo step is named for the chip', () => {
    expect(tickLabel({ text: 'FVG', on: false })).toBe('Tick FVG')
    expect(tickLabel({ text: 'FVG 5m', on: true })).toBe('Untick FVG 5m')
  })
})

describe('a mark on his words', () => {
  const config = journal()
  const entries = [
    trade('w1', 200, 40000, { confluences: [{ id: 'fvg', tf: '5m' }], setup: 'judas' }),
    trade('w2', 100, 20000, { confluences: [{ id: 'fvg', tf: null }, { id: 'sweep', tf: null }] }),
    trade('l1', -100, -15000, { confluences: [{ id: 'fvg', tf: '1m' }], day: '2026-11-20' }),
    trade('other', 300, 90000, { confluences: [{ id: 'sweep', tf: null }] }),
    entry('missed', { missed: true, confluences: [{ id: 'fvg', tf: null }] }),
    filed(entry('old', { day: '2026-10-01', confluences: [{ id: 'fvg', tf: null }], r: 100, outcome: 'win', legs: [money(5000)] }))
  ]
  const ctx = contextFor(entries, config)
  const all: Pick<Lens, 'scope' | 'period'> = { scope: { type: 'all' }, period: { type: 'all' } }

  it('the filter is the tag itself; a "why" mark or one with no id is no tag', () => {
    expect(markFilter({ kind: 'confluence', id: 'fvg' })).toEqual({ dim: 'confluence', values: ['fvg'], not: false })
    expect(markFilter({ kind: 'setup', id: 'judas' })).toEqual({ dim: 'setup', values: ['judas'], not: false })
    expect(markFilter({ kind: 'mistake', id: 'chased' })?.dim).toBe('mistake')
    expect(markFilter({ kind: 'state', id: 'calm' })?.dim).toBe('state')
    expect(markFilter({ kind: 'why', id: null })).toBeNull()
    expect(markFilter({ kind: 'confluence', id: null })).toBeNull()
    expect(markStats({ kind: 'why', id: null }, entries, all, ctx)).toBeNull()
  })

  it('the figures are summarize() over exactly the trades the filter shows', () => {
    const stats = markStats({ kind: 'confluence', id: 'fvg' }, entries, all, ctx)!
    const shown = filterEntries(entries, { ...all, filters: [stats.filter], unit: 'money' }, ctx)
    expect(shown.map((item) => item.id).sort()).toEqual(['l1', 'missed', 'old', 'w1', 'w2'])
    expect(stats.summary).toEqual(summarize(shown, ctx))
    expect(stats).toMatchObject({ name: 'FVG', trades: 4, wins: 3, losses: 1, netCents: 50000 })
  })

  it('it follows the lens\'s period, and says nothing of money when none of the trades has any', () => {
    const week: Pick<Lens, 'scope' | 'period'> = { scope: { type: 'all' }, period: { type: 'range', from: '2026-11-23', to: '2026-11-27' } }
    expect(markStats({ kind: 'confluence', id: 'fvg' }, entries, week, ctx)).toMatchObject({ trades: 2, wins: 2, losses: 0, netCents: 60000 })
    const bare = [filed(entry('x', { setup: 'unicorn' }))]
    expect(markStats({ kind: 'setup', id: 'unicorn' }, bare, all, contextFor(bare, config))).toMatchObject({ name: 'Unicorn', trades: 1, wins: 0, losses: 0, netCents: null })
  })
})

describe('going through the day', () => {
  it('one line on what was done', () => {
    expect(walkLine({ written: 3, skipped: 2 })).toBe('Notes on 3 trades. 2 skipped.')
    expect(walkLine({ written: 1, skipped: 0 })).toBe('Notes on 1 trade.')
    expect(walkLine({ written: 0, skipped: 4 })).toBe('No notes added. 4 skipped.')
  })
})
