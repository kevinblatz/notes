/**
 * The paragraph reader on an entry whose numbers came from the platform's file (IMPORT.md 3.2):
 * the entry is read like any other, and four guards keep his words off the file's facts.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { entryFromTrades, tradesOf, type FileFill, type FileOrder } from '@shared/trades/import'
import { readInto, setByHand, settleDefaults } from '@shared/trades/reader/apply'
import { readEntry } from '@shared/trades/reader/read'
import type { Account, EntryData, JournalConfig } from '@shared/trades/types'
import { setKindByHand, tookIt } from '../../../src/renderer/src/trades/box/reading'
import { ACCOUNTS, GROUPS } from './corpus'
import { journalContext, NOW } from './harness'

const A1 = 'APEX-000000-01'
const at = (minute: number, second: number): number => Date.UTC(2026, 10, 27, 14, 30 + minute, second)

function counter(prefix = 'made'): { newId: () => string } {
  let next = 0
  return { newId: () => `${prefix}-${String(++next).padStart(4, '0')}` }
}

/** His accounts, the first claimed by the platform account of the file, three of them one copy group the import copies to. */
function journal(patch: (config: JournalConfig) => void = () => {}): JournalConfig {
  const config = defaultJournalConfig()
  config.accounts = ACCOUNTS.map((account): Account => ({ id: account.id, name: account.name, firm: account.firm ?? '', kind: account.kind, sizeCents: account.size === null ? null : account.size * 100, color: 'blue', archived: account.archived }))
  config.accounts[0]!.platformIds = [A1]
  config.groups = GROUPS.map((group) => ({ id: group.id, name: group.name, members: group.accountIds.map((accountId) => ({ accountId, contracts: null })) }))
  config.importing = { copyTo: 'g-copy', zone: null, chartOffsets: [], dismissed: [] }
  patch(config)
  return config
}

const fill = (t: number, side: 'buy' | 'sell', price: number, orderId: string): FileFill => ({ t, account: A1, contract: 'MESZ6', side, qty: 2, price: price * 10_000, fillId: null, orderId, feeCents: null })
const stopOrder = (level: number): FileOrder => ({ id: '3', account: A1, contract: 'MESZ6', side: 'sell', type: 'stop', qty: 2, limit: null, stop: level * 10_000, status: 'canceled', placedAt: at(8, 7), filledAt: null, filledQty: 0, avgFill: null, text: '' })

/** MES long 2, in 7380.00 at 14:38:07 UTC, out 7388.00 at 14:57:12: +$80.00 on the file's account, copied to two more. */
function imported(config: JournalConfig, orders: FileOrder[] = []): EntryData {
  const trades = tradesOf([fill(at(8, 7), 'buy', 7380, '1'), fill(at(27, 12), 'sell', 7388, '2')], orders)
  return entryFromTrades(trades, config, { now: NOW, ...counter('imp') })
}

const read = (data: EntryData, text: string, config: JournalConfig, lastInstrument: string | null = null): EntryData =>
  readInto({ ...data, rawText: text }, journalContext(config, [], { lastInstrument }), config, counter()).data

/** What a file put on the entry: nothing words may change. */
const facts = (data: EntryData): unknown => ({
  kind: data.kind, missed: data.missed, day: data.day, entryMin: data.entryMin, exitMin: data.exitMin, window: [data.windowStartMin, data.windowEndMin],
  instrument: data.instrument, direction: data.direction, entryPrice: data.entryPrice, exitPrice: data.exitPrice, contracts: data.contracts,
  counts: [data.tradeCountMin, data.tradeCountMax, data.winners, data.losers, data.breakevens],
  outcome: data.outcome, resultPoints: data.resultPoints, imported: data.imported
})
const legsOf = (data: EntryData): string[] => data.legs.map((leg) => `${leg.accountId ?? 'unnamed'} ${leg.status} ${leg.contracts ?? '-'} ${leg.netCents ?? '-'} ${leg.netFrom ?? '-'}`)

describe('the entry the tests start from', () => {
  it('is the file’s trade: one exact leg, two worked-out copies', () => {
    const config = journal()
    const data = imported(config)
    expect(data).toMatchObject({ kind: 'trade', day: '2026-11-27', instrument: 'MES', direction: 'long', entryPrice: 738000, exitPrice: 738800, contracts: 2 })
    expect(legsOf(data)).toEqual(['apex1 taken 2 8000 file', 'apex2 taken 2 - -', 'ts1 taken 2 - -'])
  })
})

describe('guard 1: it stays one trade, taken, on its day', () => {
  const config = journal()
  const start = imported(config)
  for (const text of [
    'didnt take it, just watched it run',
    'missed this one completely',
    'took 3 trades today, 2 winners and 1 loser',
    'yesterday in the am session, 5 trades between 9:30 and 11',
    'this was on monday'
  ]) {
    it(`“${text}” changes none of the file’s facts`, () => {
      // The words do say something the reader would put on an ordinary entry.
      expect(readEntry(text, journalContext(config)).suggestions.length).toBeGreaterThan(0)
      const next = read(start, text, config)
      expect(facts(next)).toEqual(facts(start))
      expect(legsOf(next)).toEqual(legsOf(start))
    })
  }
})

describe('guard 1, by hand: nobody turns a trade of the file into something else', () => {
  const config = journal()
  const start = imported(config)

  it('several trades, not taken, another day, a time window: refused, for him and for Q', () => {
    expect(setByHand(start, 'kind', 'run', config)).toBe(start)
    expect(setByHand(start, 'missed', true, config)).toBe(start)
    expect(setByHand(start, 'day', '2026-11-20', config)).toBe(start)
    expect(setByHand(start, 'window', { startMin: 510, endMin: 570 }, config)).toBe(start)
    expect(setKindByHand(start, 'run', config)).toBe(start)
    expect(setKindByHand(start, 'trade', config)).toBe(start)
  })

  it('his own things on it are his as ever, and one an older version let go can be put right', () => {
    expect(setByHand(start, 'stopPrice', 737000, config).stopPrice).toBe(737000)
    expect(setByHand(start, 'setup', 'silver-bullet', config).setup).toBe('silver-bullet')
    expect(tookIt({ ...start, missed: true }, config).missed).toBe(false)
    expect(setKindByHand({ ...start, kind: 'run' }, 'trade', config).kind).toBe('trade')
  })

  it('a trade he logged himself takes all of them', () => {
    const his = { ...start, imported: null }
    expect(setByHand(his, 'kind', 'run', config).kind).toBe('run')
    expect(setByHand(his, 'missed', true, config).missed).toBe(true)
    expect(setByHand(his, 'day', '2026-11-20', config).day).toBe('2026-11-20')
  })
})

describe('guard 2: its legs are the file’s', () => {
  const config = journal()
  const start = imported(config)

  it('words never add, remove, resize or pay a leg', () => {
    for (const text of ['took it on apex pa 1 and apex pa 2 with 4 contracts', 'only on apex 50k 1', 'across 5 accounts, 6 contracts each', '+450 on apex 50k 2 and -200 on topstep', 'made 900 total']) {
      const next = read(start, text, config)
      expect(legsOf(next), text).toEqual(legsOf(start))
      expect(next.contracts, text).toBe(2)
      expect(next.reader.applied.filter((key) => key.startsWith('pnl:')), text).toEqual([])
    }
  })

  it('an account the copier missed gets that status on its worked-out leg, keeps its size, and is taken again when the words go', () => {
    const said = read(start, 'copier didnt fire on apex 50k 2', config)
    expect(legsOf(said)).toEqual(['apex1 taken 2 8000 file', 'apex2 copier-missed 2 - -', 'ts1 taken 2 - -'])
    // Reading the same words again changes nothing.
    expect(read(said, 'copier didnt fire on apex 50k 2', config)).toEqual(said)
    const gone = read(said, 'clean sweep of the lows', config)
    expect(legsOf(gone)).toEqual(legsOf(start))
  })

  it('the file’s own leg is left alone, whatever the words say', () => {
    const said = read(start, 'copier didnt fire on apex 50k 1', config)
    expect(legsOf(said)).toEqual(legsOf(start))
    expect(legsOf(read(start, 'skipped it on apex 50k 1', config))).toEqual(legsOf(start))
  })

  it('an account with no leg here that he says he skipped gets a status leg, which goes with the words', () => {
    const said = read(start, 'skipped it on apex pa 1', config)
    expect(legsOf(said)).toEqual([...legsOf(start), 'pa1 skipped - - -'])
    expect(legsOf(read(said, 'nothing about accounts', config))).toEqual(legsOf(start))
  })

  it('a status he set by hand stands: the words add nothing', () => {
    const byHand = structuredClone(start)
    byHand.legs[1]!.status = 'skipped'
    const said = read(byHand, 'copier didnt fire on apex 50k 2', config)
    expect(legsOf(said)).toEqual(['apex1 taken 2 8000 file', 'apex2 skipped 2 - -', 'ts1 taken 2 - -'])
    // And it is still his when those words go.
    expect(legsOf(read(said, 'ok', config))[1]).toBe('apex2 skipped 2 - -')
  })
})

describe('guard 3: its result is the file’s', () => {
  it('outcome, points and money are never filled from words', () => {
    const config = journal()
    const start = imported(config)
    for (const text of ['loser, -12 points, lost 600', 'breakeven', 'made $1,250 on it, 20 handles', 'full stop out, -1r, down 400 each']) {
      const next = read(start, text, config)
      expect(facts(next), text).toEqual(facts(start))
      expect(legsOf(next), text).toEqual(legsOf(start))
    }
  })

  it('R is not taken from words when the file’s prices and a stop give it', () => {
    const config = journal()
    const start = imported(config, [stopOrder(7376)])
    expect(start.stopPrice).toBe(737600)
    expect(read(start, 'solid +3r', config).r).toBeNull()
  })

  it('R is taken from words when there is no stop, or only “my usual stop” standing in', () => {
    const config = journal()
    expect(read(imported(config), 'solid +3r', config).r).toBe(300)
    const usual = journal((own) => {
      own.profile.usualStop = { sp: 500, nq: null }
    })
    const start = imported(usual)
    expect(start).toMatchObject({ stopDistance: 500, origins: { stopDistance: { from: 'default' } } })
    expect(read(start, 'solid +3r', usual).r).toBe(300)
  })

  it('a stop said in words replaces “my usual stop”, and the stand-in is back when the words go', () => {
    const usual = journal((own) => {
      own.profile.usualStop = { sp: 500, nq: null }
    })
    const start = imported(usual)
    const said = read(start, '6 point stop', usual)
    expect(said.stopDistance).toBe(600)
    expect(said.origins.stopDistance).toMatchObject({ from: 'words' })
    const gone = read(said, 'calm', usual)
    expect(gone.stopDistance).toBe(500)
    expect(gone.origins.stopDistance).toEqual({ from: 'default' })
  })
})

describe('guard 4: no defaults from last time', () => {
  it('last time’s market, size and accounts are never put on it or taken off it', () => {
    const config = journal()
    const start = imported(config)
    for (const text of ['', 'felt anxious all morning', 'nq was wild today', 'didnt take anything else']) {
      const next = read(start, text, config, 'NQ')
      expect(facts(next), text).toEqual(facts(start))
      expect(legsOf(next), text).toEqual(legsOf(start))
      expect(next.origins, text).toEqual(start.origins)
    }
    const reading = readEntry('felt anxious all morning', journalContext(config))
    expect(settleDefaults(start, reading, 'NQ', config, counter())).toEqual(start)
  })
})

describe('everything else is read as on any entry', () => {
  it('setup, confluences, feelings and a target the file did not have', () => {
    const config = journal()
    const start = imported(config)
    const next = read(start, 'silver bullet, swept the lows into a 5m fvg, felt calm, target was 7395', config)
    expect(facts(next)).toEqual(facts(start))
    expect(legsOf(next)).toEqual(legsOf(start))
    expect(next.targetPrice).toBe(739500)
    expect(next.confluences.length + next.states.length + (next.setup ? 1 : 0)).toBeGreaterThanOrEqual(2)
    // Words about the trade's own prices and times say nothing new: the file's stay.
    const told = read(start, 'short nq at 9:45, in 21400 out 21380', config)
    expect(facts(told)).toEqual(facts(start))
  })
})
