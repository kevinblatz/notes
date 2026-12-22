import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { autoAnswers, entryInScope, entryNet, inScope, legAccounts, legNet, legSize, markOf, outcomeOf, planOf, plannedRR, pointsOf, realizedR, splitTotal, stopDistanceOf } from '@shared/trades/math'
import type { Account, EntryRule, ImportMark, JournalConfig, Scope } from '@shared/trades/types'
import { PLAIN, banded, blankData, leg } from './harness'

/**
 * The mark a platform's file leaves on a trade it brought. Only a broker or copier import makes a
 * trade (math.ts `isSaidOnly`): a trade whose mark or money these tests read carries one, so it
 * counts as it did when every trade counted. What a trade he only typed gets is in the rule's own
 * tests below ("said only, and what counts").
 */
const FILE: ImportMark = { source: 'tradesyncer', at: 0, contract: 'MESZ6', trades: [{ account: 'Sample-1', key: 'Sample-1|MES|long|1' }], tIn: 0, tOut: 60_000 }

const account = (id: string, patch: Partial<Account> = {}): Account => ({ id, name: id, firm: 'Apex', kind: 'evaluation', sizeCents: null, color: 'blue', archived: false, ...patch })

function configWith(): JournalConfig {
  const config = defaultJournalConfig()
  config.accounts = [account('acct-eval-1'), account('acct-eval-2'), account('acct-pa-1', { kind: 'funded' }), account('acct-ts-1', { firm: 'Topstep' }), account('acct-own', { firm: '', kind: 'personal' })]
  config.groups = [{ id: 'group-copy', name: 'copy', members: [{ accountId: 'acct-eval-1', contracts: 2 }, { accountId: 'acct-pa-1', contracts: null }] }]
  return config
}

/** Long MES from 6104.25, stop 6096.25 (8 points), out 6120.25 (16 points, +2R), brought by his copier's file. */
const longTrade = blankData({ instrument: 'MES', direction: 'long', entryPrice: 610425, stopPrice: 609625, targetPrice: 613025, exitPrice: 612025, contracts: 2, imported: FILE })

describe('points and R', () => {
  it('counts points on the trade’s side', () => {
    expect(pointsOf(longTrade)).toBe(1600)
    expect(pointsOf({ ...longTrade, direction: 'short' })).toBe(-1600)
    expect(pointsOf(blankData({ direction: 'short', entryPrice: 2145000, exitPrice: 2140000 }))).toBe(5000)
    expect(Object.is(pointsOf(blankData({ direction: 'short', entryPrice: 610000, exitPrice: 610000 })), 0)).toBe(true)
  })

  it('falls back to the points said in words with no Out, no In or no direction', () => {
    expect(pointsOf(blankData({ direction: 'long', entryPrice: 610425, resultPoints: 2200 }))).toBe(2200)
    expect(pointsOf(blankData({ direction: 'long', exitPrice: 610425, resultPoints: -400 }))).toBe(-400)
    expect(pointsOf(blankData({ entryPrice: 610425, exitPrice: 612025, resultPoints: 1600 }))).toBe(1600)
    expect(pointsOf(blankData({ direction: 'long', entryPrice: 610425 }))).toBeNull()
    expect(pointsOf(blankData({ entryPrice: 610425, exitPrice: 612025 }))).toBeNull()
    // In and Out win over a stale "+22 points".
    expect(pointsOf({ ...longTrade, resultPoints: 2200 })).toBe(1600)
  })

  it('measures the stop from the In price, else takes the distance said', () => {
    expect(stopDistanceOf(longTrade)).toBe(800)
    expect(stopDistanceOf({ ...longTrade, stopPrice: 611225 })).toBe(800)
    expect(stopDistanceOf(blankData({ stopDistance: 1000 }))).toBe(1000)
    expect(stopDistanceOf(blankData({ entryPrice: 610425, stopDistance: 1000 }))).toBe(1000)
    expect(stopDistanceOf(blankData({ stopPrice: 609625 }))).toBeNull()
    expect(stopDistanceOf(blankData())).toBeNull()
    // A stop at the In price is no distance to divide by.
    expect(stopDistanceOf(blankData({ entryPrice: 610425, stopPrice: 610425 }))).toBeNull()
    expect(stopDistanceOf(blankData({ stopDistance: 0 }))).toBeNull()
  })

  it('works out the planned reward to risk', () => {
    expect(plannedRR(longTrade)).toBe(325)
    expect(plannedRR(blankData({ entryPrice: 610000, targetPrice: 613000, stopDistance: 1000 }))).toBe(300)
    expect(plannedRR({ ...longTrade, stopPrice: null })).toBeNull()
    expect(plannedRR({ ...longTrade, targetPrice: null })).toBeNull()
    expect(plannedRR(blankData({ targetPrice: 613000, stopDistance: 1000 }))).toBeNull()
  })

  it('takes R as typed, else points over the stop', () => {
    expect(realizedR(longTrade, PLAIN)).toBe(200)
    expect(realizedR({ ...longTrade, r: 180 }, PLAIN)).toBe(180)
    expect(realizedR({ ...longTrade, exitPrice: 609625 }, PLAIN)).toBe(-100)
    expect(realizedR(blankData({ resultPoints: 2200, stopDistance: 1000 }), PLAIN)).toBe(220)
    // A third of a point over a three-point stop rounds to the nearest hundredth of R.
    expect(realizedR(blankData({ resultPoints: 100, stopDistance: 300 }), PLAIN)).toBe(33)
    expect(realizedR(blankData({ resultPoints: -200, stopDistance: 300 }), PLAIN)).toBe(-67)
  })

  it('lets an R read from his words yield to the R his In, Out and stop work out, and keeps one he set by hand', () => {
    const said = { ...longTrade, r: 200, origins: { r: { from: 'words' as const, key: 'r:200' } } }
    // "+2r" read from his words; the file's Out says otherwise: the numbers tell.
    expect(realizedR({ ...said, exitPrice: 609625 }, PLAIN)).toBe(-100)
    expect(realizedR({ ...said, exitPrice: 611625 }, PLAIN)).toBe(150)
    // Nothing else tells the R: his words do.
    expect(realizedR({ ...said, stopPrice: null }, PLAIN)).toBe(200)
    expect(realizedR({ ...said, exitPrice: null }, PLAIN)).toBe(200)
    // Set by hand: it stands over the numbers.
    expect(realizedR({ ...longTrade, r: 180, origins: {} }, PLAIN)).toBe(180)
    expect(outcomeOf({ ...said, exitPrice: 609625 }, PLAIN)).toBe('loss')
  })

  it('never lets an R read from his words stand against the trade’s own numbers, even with no stop to work one out', () => {
    const said = { ...longTrade, r: 200, origins: { r: { from: 'words' as const, key: 'r:200' } } }
    // "+2r", no stop, and an Out under the In: no R, and the points tell how it went.
    const lost = { ...said, stopPrice: null, exitPrice: longTrade.entryPrice! - 550 }
    expect(realizedR(lost, PLAIN)).toBeNull()
    expect(outcomeOf(lost, PLAIN)).toBe('loss')
    expect(markOf(lost, PLAIN)).toBe('down')
    // No prices, money the other way ("+2r", the file's −$27.50 on the leg): no R, a loss.
    const money = blankData({ r: 200, origins: { r: { from: 'words', key: 'r:200' } }, legs: [leg('leg-00001', 'acct-eval-1', { netCents: -2750, netFrom: 'file' })] })
    expect([realizedR(money, PLAIN), outcomeOf(money, PLAIN)]).toEqual([null, 'loss'])
    // The same way as the numbers, it stands: "+2r" on a trade 5.5 points up, "-1r" on one down.
    expect(realizedR({ ...said, stopPrice: null, exitPrice: longTrade.entryPrice! + 550 }, PLAIN)).toBe(200)
    expect(realizedR({ ...lost, r: -100, origins: { r: { from: 'words' as const, key: 'r:-100' } } }, PLAIN)).toBe(-100)
    // Nothing tells how it went but his words: they stand.
    expect(realizedR({ ...said, stopPrice: null, exitPrice: null }, PLAIN)).toBe(200)
    // Set by hand it stands, as before (a value he chose, not a reading).
    expect(realizedR({ ...lost, origins: {} }, PLAIN)).toBe(200)
  })

  it('has no R without a stop, without an Out, or for a run that did not state one', () => {
    expect(realizedR({ ...longTrade, stopPrice: null }, PLAIN)).toBeNull()
    expect(realizedR({ ...longTrade, exitPrice: null }, PLAIN)).toBeNull()
    expect(realizedR(blankData(), PLAIN)).toBeNull()
    expect(realizedR(blankData({ kind: 'run', resultPoints: 2200, stopDistance: 1000 }), PLAIN)).toBeNull()
    expect(realizedR(blankData({ kind: 'run', r: 250 }), PLAIN)).toBe(250)
  })
})

describe('outcome and mark', () => {
  it('keeps a typed outcome over everything', () => {
    expect(outcomeOf({ ...longTrade, outcome: 'loss' }, PLAIN)).toBe('loss')
  })

  it('an outcome read from his words never goes against the trade\'s own numbers', () => {
    const words = { from: 'words', key: 'outcome:win' } as const
    // "the short worked", with typed money that says it lost: the money wins.
    const lost = blankData({ outcome: 'win', origins: { outcome: words }, legs: [leg('leg-00001', 'acct-eval-1', { netCents: -40000, netFrom: 'typed' })], imported: FILE })
    expect(outcomeOf(lost, PLAIN)).toBe('loss')
    expect(markOf(lost, PLAIN)).toBe('down')
    // Points against the word.
    expect(outcomeOf(blankData({ outcome: 'loss', origins: { outcome: words }, direction: 'long', entryPrice: 610000, exitPrice: 610400 }), PLAIN)).toBe('win')
    // Nothing else known: the word is all there is.
    expect(outcomeOf(blankData({ outcome: 'loss', origins: { outcome: words } }), PLAIN)).toBe('loss')
    // Breakeven said stays for a scratch with no R, and inside the band; R far outside the band wins.
    expect(outcomeOf(blankData({ outcome: 'breakeven', origins: { outcome: words }, direction: 'long', entryPrice: 610000, exitPrice: 610025 }), PLAIN)).toBe('breakeven')
    expect(outcomeOf(blankData({ outcome: 'breakeven', origins: { outcome: words }, r: 5 }), PLAIN)).toBe('breakeven')
    expect(outcomeOf(blankData({ outcome: 'breakeven', origins: { outcome: words }, r: -100 }), PLAIN)).toBe('loss')
    // Set by hand (no origin): his choice stands even against the numbers.
    expect(outcomeOf(blankData({ outcome: 'win', legs: [leg('leg-00001', 'acct-eval-1', { netCents: -40000, netFrom: 'typed' })] }), PLAIN)).toBe('win')
  })

  it('reads R through the breakeven band, edges included', () => {
    const at = (r: number, band = 10): string | null => outcomeOf(blankData({ r }), banded(band))
    expect(at(11)).toBe('win')
    expect(at(10)).toBe('breakeven')
    expect(at(0)).toBe('breakeven')
    expect(at(-10)).toBe('breakeven')
    expect(at(-11)).toBe('loss')
    expect(at(25, 25)).toBe('breakeven')
    expect(at(26, 25)).toBe('win')
    expect(at(-26, 25)).toBe('loss')
    // No band at all: only exactly 0 is breakeven.
    expect(at(1, 0)).toBe('win')
    expect(at(0, 0)).toBe('breakeven')
    expect(at(-1, 0)).toBe('loss')
    // From prices: stopped one tick better than a full stop is still a loss; out one tick from the In is inside a 0.10R band on a wide stop.
    expect(outcomeOf(blankData({ direction: 'long', entryPrice: 610000, stopPrice: 607500, exitPrice: 610025 }), PLAIN)).toBe('breakeven')
    expect(outcomeOf(blankData({ direction: 'long', entryPrice: 610000, stopPrice: 609000, exitPrice: 610125 }), PLAIN)).toBe('win')
  })

  it('falls back to the sign of points, then of money', () => {
    // No stop: no R, so the points decide.
    expect(outcomeOf({ ...longTrade, stopPrice: null }, PLAIN)).toBe('win')
    expect(outcomeOf(blankData({ resultPoints: -400 }), PLAIN)).toBe('loss')
    expect(outcomeOf(blankData({ resultPoints: 0 }), PLAIN)).toBe('breakeven')
    // No Out and no points: the money on the legs.
    expect(outcomeOf(blankData({ legs: [leg('leg-00001', 'acct-eval-1', { netCents: 45000, netFrom: 'typed' })] }), PLAIN)).toBe('win')
    expect(outcomeOf(blankData({ legs: [leg('leg-00001', 'acct-eval-1', { netCents: 20000 }), leg('leg-00002', 'acct-eval-2', { netCents: -50000 })] }), PLAIN)).toBe('loss')
    expect(outcomeOf(blankData({ legs: [leg('leg-00001', 'acct-eval-1', { netCents: 0 })] }), PLAIN)).toBe('breakeven')
    // Money on a leg that was skipped is no result.
    expect(outcomeOf(blankData({ legs: [leg('leg-00001', 'acct-eval-1', { netCents: 45000, status: 'skipped' })] }), PLAIN)).toBeNull()
    expect(outcomeOf(blankData({ direction: 'long', entryPrice: 610000, stopPrice: 609000 }), PLAIN)).toBeNull()
    expect(outcomeOf(blankData(), PLAIN)).toBeNull()
  })

  it('gives a run no single outcome, and marks it by its money, else its typed R', () => {
    const run = blankData({ kind: 'run', outcome: 'win', r: -100, legs: [leg('leg-00001', null, { unnamed: { count: 3, kind: 'evaluation', firm: null }, netCents: 140000, netFrom: 'typed' })], imported: FILE })
    expect(outcomeOf(run, PLAIN)).toBeNull()
    expect(markOf(run, PLAIN)).toBe('up')
    expect(markOf({ ...run, legs: [] }, PLAIN)).toBe('down')
    expect(markOf({ ...run, legs: [], r: 0 }, PLAIN)).toBe('flat')
    expect(markOf({ ...run, legs: [], r: null }, PLAIN)).toBe('none')
    expect(markOf({ ...run, legs: [leg('leg-00001', 'acct-eval-1', { netCents: -30000 })] }, PLAIN)).toBe('down')
  })

  it('marks a trade by its outcome and takes an entry or its data', () => {
    expect(markOf(longTrade, PLAIN)).toBe('up')
    expect(markOf({ ...longTrade, exitPrice: 609625 }, PLAIN)).toBe('down')
    expect(markOf(blankData({ r: 5, imported: FILE }), PLAIN)).toBe('flat')
    expect(markOf(blankData({ r: 5, imported: FILE }), banded(0))).toBe('up')
    expect(markOf(blankData({ imported: FILE }), PLAIN)).toBe('none')
    expect(markOf({ id: 'entry-0001', revision: 1, createdAt: 0, updatedAt: 0, deletedAt: null, data: longTrade }, PLAIN)).toBe('up')
    // Watched, not taken: no result of his own.
    expect(markOf({ ...longTrade, missed: true }, PLAIN)).toBe('none')
  })
})

describe('legs and money', () => {
  const unnamed3 = leg('leg-00009', null, { unnamed: { count: 3, kind: 'evaluation', firm: 'Apex' } })

  it('counts a leg’s accounts and size', () => {
    expect(legAccounts(leg('leg-00001', 'acct-eval-1'))).toBe(1)
    expect(legAccounts(unnamed3)).toBe(3)
    expect(legSize(unnamed3, blankData({ contracts: 2 }))).toBe(6)
    expect(legSize({ ...unnamed3, contracts: 5 }, blankData({ contracts: 2 }))).toBe(15)
    expect(legSize(unnamed3, blankData())).toBe(3)
  })

  it('takes the net on the leg when there is one', () => {
    expect(legNet(leg('leg-00001', 'acct-eval-1', { netCents: -30000, netFrom: 'typed' }), longTrade, PLAIN.config.profile)).toEqual({ cents: -30000, fees: null, beforeFees: false, basis: 'typed' })
    // Shared out of a total counts the same.
    expect(legNet(leg('leg-00001', 'acct-eval-1', { netCents: 46667, netFrom: 'split' }), blankData({ kind: 'run' }), PLAIN.config.profile)).toEqual({ cents: 46667, fees: null, beforeFees: false, basis: 'typed' })
  })

  it('works a trade’s net out from points, point value, contracts and accounts', () => {
    // 16 points × $5 × 2 contracts = $160, before fees.
    expect(legNet(leg('leg-00001', 'acct-eval-1'), longTrade, PLAIN.config.profile)).toEqual({ cents: 16000, fees: null, beforeFees: true, basis: 'worked-out' })
    // 3 accounts: $480; with $7.44 fees known: $472.56.
    expect(legNet(unnamed3, longTrade, PLAIN.config.profile)).toEqual({ cents: 48000, fees: null, beforeFees: true, basis: 'worked-out' })
    expect(legNet({ ...unnamed3, feesCents: 744 }, longTrade, PLAIN.config.profile)).toEqual({ cents: 47256, fees: 744, beforeFees: false, basis: 'worked-out' })
    // The leg's own size and contract win over the entry's: 16 points × $50 × 1.
    expect(legNet(leg('leg-00001', 'acct-pa-1', { contracts: 1, instrument: 'ES' }), longTrade, PLAIN.config.profile)).toEqual({ cents: 80000, fees: null, beforeFees: true, basis: 'worked-out' })
    // A quarter point on MNQ: $0.50 a contract.
    expect(legNet(leg('leg-00001', 'acct-eval-1'), blankData({ instrument: 'MNQ', contracts: 3, resultPoints: -25 }), PLAIN.config.profile)).toEqual({ cents: -150, fees: null, beforeFees: true, basis: 'worked-out' })
  })

  it('leaves the net unknown when a part is missing, never zero', () => {
    const one = leg('leg-00001', 'acct-eval-1')
    expect(legNet(one, { ...longTrade, exitPrice: null }, PLAIN.config.profile)).toBeNull()
    expect(legNet(one, { ...longTrade, contracts: null }, PLAIN.config.profile)).toBeNull()
    expect(legNet(one, { ...longTrade, instrument: null }, PLAIN.config.profile)).toBeNull()
    expect(legNet(one, { ...longTrade, kind: 'run' }, PLAIN.config.profile)).toBeNull()
    expect(legNet(leg('leg-00001', null, { unnamed: { count: 0, kind: null, firm: null } }), longTrade, PLAIN.config.profile)).toBeNull()
  })

  it('counts nothing for a leg that was skipped or that the copier missed', () => {
    expect(legNet(leg('leg-00001', 'acct-eval-1', { status: 'skipped' }), longTrade, PLAIN.config.profile)).toBeNull()
    expect(legNet(leg('leg-00001', 'acct-eval-1', { status: 'copier-missed', netCents: 16000 }), longTrade, PLAIN.config.profile)).toBeNull()
    const data = { ...longTrade, legs: [leg('leg-00001', 'acct-eval-1'), leg('leg-00002', 'acct-eval-2', { status: 'skipped' }), leg('leg-00003', 'acct-pa-1', { status: 'copier-missed', netCents: 99900 })] }
    // One account result, and the two that were not taken do not make it "partial".
    expect(entryNet(data, { config: configWith() })).toEqual({ cents: 16000, known: true, partial: false, beforeFees: true, afterFees: false, accountResults: 1 })
  })

  it('adds an entry’s legs and says what it could not add', () => {
    const config = configWith()
    const data = { ...longTrade, legs: [leg('leg-00001', 'acct-eval-1', { netCents: 15000, netFrom: 'typed' as const }), leg('leg-00002', 'acct-eval-2', { feesCents: 300 }), unnamed3] }
    expect(entryNet(data, { config })).toEqual({ cents: 15000 + 15700 + 48000, known: true, partial: false, beforeFees: true, afterFees: true, accountResults: 5 })
    // No Out: only the typed leg is known.
    expect(entryNet({ ...data, exitPrice: null }, { config })).toEqual({ cents: 15000, known: true, partial: true, beforeFees: false, afterFees: true, accountResults: 1 })
    expect(entryNet({ ...longTrade, exitPrice: null, legs: [leg('leg-00001', 'acct-eval-1')] }, { config })).toEqual({ cents: 0, known: false, partial: false, beforeFees: false, afterFees: false, accountResults: 0 })
    expect(entryNet(longTrade, { config })).toEqual({ cents: 0, known: false, partial: false, beforeFees: false, afterFees: false, accountResults: 0 })
    // Watched, not taken: no money whatever is on it.
    expect(entryNet({ ...data, missed: true }, { config }).known).toBe(false)
  })

  it('puts a named leg in scope when its account is, for each kind of scope', () => {
    const config = configWith()
    const scopes: Array<[Scope, string[]]> = [
      [{ type: 'all' }, ['acct-eval-1', 'acct-eval-2', 'acct-pa-1', 'acct-ts-1', 'acct-own', 'acct-gone']],
      [{ type: 'kind', kind: 'evaluation' }, ['acct-eval-1', 'acct-eval-2', 'acct-ts-1']],
      [{ type: 'kind', kind: 'funded' }, ['acct-pa-1']],
      [{ type: 'kind', kind: 'sim' }, []],
      [{ type: 'firm', firm: 'apex' }, ['acct-eval-1', 'acct-eval-2', 'acct-pa-1']],
      [{ type: 'firm', firm: 'Topstep' }, ['acct-ts-1']],
      [{ type: 'firm', firm: '' }, []],
      [{ type: 'group', groupId: 'group-copy' }, ['acct-eval-1', 'acct-pa-1']],
      [{ type: 'group', groupId: 'group-none' }, []],
      [{ type: 'accounts', accountIds: ['acct-eval-2', 'acct-own'] }, ['acct-eval-2', 'acct-own']],
      [{ type: 'accounts', accountIds: [] }, []]
    ]
    const ids = ['acct-eval-1', 'acct-eval-2', 'acct-pa-1', 'acct-ts-1', 'acct-own', 'acct-gone']
    for (const [scope, expected] of scopes) expect(ids.filter((id) => inScope(leg('leg-00001', id), scope, config)), JSON.stringify(scope)).toEqual(expected)
  })

  it('puts counted, unnamed accounts in scope only for everything, or for a kind or firm they match', () => {
    const config = configWith()
    const bare = leg('leg-00008', null, { unnamed: { count: 2, kind: null, firm: null } })
    expect(inScope(unnamed3, { type: 'all' }, config)).toBe(true)
    expect(inScope(unnamed3, { type: 'kind', kind: 'evaluation' }, config)).toBe(true)
    expect(inScope(unnamed3, { type: 'kind', kind: 'funded' }, config)).toBe(false)
    expect(inScope(unnamed3, { type: 'firm', firm: 'APEX ' }, config)).toBe(true)
    expect(inScope(unnamed3, { type: 'firm', firm: 'Topstep' }, config)).toBe(false)
    expect(inScope(unnamed3, { type: 'group', groupId: 'group-copy' }, config)).toBe(false)
    expect(inScope(unnamed3, { type: 'accounts', accountIds: ['acct-eval-1'] }, config)).toBe(false)
    expect(inScope(bare, { type: 'all' }, config)).toBe(true)
    expect(inScope(bare, { type: 'kind', kind: 'evaluation' }, config)).toBe(false)
    expect(inScope(bare, { type: 'firm', firm: 'Apex' }, config)).toBe(false)
  })

  it('adds only the legs in scope, and leaves an entry with none of them out', () => {
    const config = configWith()
    const data = { ...longTrade, legs: [leg('leg-00001', 'acct-eval-1'), leg('leg-00002', 'acct-pa-1', { netCents: 20000, netFrom: 'typed' as const }), unnamed3, leg('leg-00004', 'acct-ts-1', { status: 'skipped' as const })] }
    expect(entryNet(data, { config, scope: { type: 'kind', kind: 'funded' } })).toEqual({ cents: 20000, known: true, partial: false, beforeFees: false, afterFees: true, accountResults: 1 })
    expect(entryNet(data, { config, scope: { type: 'kind', kind: 'evaluation' } })).toEqual({ cents: 16000 + 48000, known: true, partial: false, beforeFees: true, afterFees: false, accountResults: 4 })
    expect(entryNet(data, { config, scope: { type: 'group', groupId: 'group-copy' } }).cents).toBe(36000)
    expect(entryNet(data, { config, scope: { type: 'accounts', accountIds: ['acct-own'] } }).known).toBe(false)
    expect(entryInScope(data, { type: 'kind', kind: 'funded' }, config)).toBe(true)
    expect(entryInScope(data, { type: 'accounts', accountIds: ['acct-own'] }, config)).toBe(false)
    // The Topstep leg was skipped: that account did not take this trade.
    expect(entryInScope(data, { type: 'firm', firm: 'Topstep' }, config)).toBe(false)
    // Without legs an entry still counts when every account is in scope, and only then.
    expect(entryInScope(longTrade, { type: 'all' }, config)).toBe(true)
    expect(entryInScope(longTrade, { type: 'kind', kind: 'evaluation' }, config)).toBe(false)
  })
})

describe('sharing a total out', () => {
  const sum = (parts: number[]): number => parts.reduce((a, b) => a + b, 0)

  it('adds up to the cent when the total does not divide', () => {
    expect(splitTotal(140000, [1, 1, 1])).toEqual([46667, 46667, 46666])
    expect(splitTotal(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(splitTotal(1, [1, 1, 1])).toEqual([1, 0, 0])
    expect(splitTotal(2, [1, 1, 1])).toEqual([1, 1, 0])
    expect(splitTotal(-140000, [1, 1, 1])).toEqual([-46667, -46667, -46666])
    expect(sum(splitTotal(-100001, [3, 3, 3, 2, 2, 2, 5]))).toBe(-100001)
  })

  it('shares by size, the largest remainders first', () => {
    // 3 contracts on two accounts and 2 on one: 6 + 2 of 8.
    expect(splitTotal(100000, [6, 2])).toEqual([75000, 25000])
    expect(splitTotal(100001, [6, 2])).toEqual([75001, 25000])
    expect(splitTotal(10, [1, 2])).toEqual([3, 7])
    expect(splitTotal(100, [1, 1, 4])).toEqual([17, 17, 66])
    expect(splitTotal(0, [1, 2])).toEqual([0, 0])
    expect(Object.is(splitTotal(-1, [1, 1])[1], 0)).toBe(true)
  })

  it('shares equally when no size is known, and keeps one part whole', () => {
    expect(splitTotal(90000, [0, 0, 0])).toEqual([30000, 30000, 30000])
    expect(splitTotal(140000, [7])).toEqual([140000])
    expect(splitTotal(140000, [])).toEqual([])
    expect(splitTotal(100, [2, 0])).toEqual([100, 0])
  })

  it('always adds up exactly', () => {
    let seed = 7
    const next = (max: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % max
    }
    for (let round = 0; round < 300; round++) {
      const weights = Array.from({ length: 1 + next(9) }, () => next(12))
      const total = next(5_000_000) - 2_500_000
      const parts = splitTotal(total, weights)
      expect(sum(parts), `${total} over ${weights.join(',')}`).toBe(total)
      expect(parts.every((part) => Number.isInteger(part) && (part === 0 || Math.sign(part) === Math.sign(total)))).toBe(true)
    }
  })
})

describe('the plan', () => {
  const rule = (ruleId: string, answer: EntryRule['answer']): EntryRule => ({ ruleId, text: ruleId, answer })

  it('counts followed over answered, leaving out "did not apply" and unanswered', () => {
    expect(planOf(blankData())).toEqual({ followed: 0, answered: 0, status: 'none' })
    expect(planOf(blankData({ rules: [rule('a', null), rule('b', 'na')] }))).toEqual({ followed: 0, answered: 0, status: 'none' })
    expect(planOf(blankData({ rules: [rule('a', 'followed'), rule('b', 'followed'), rule('c', 'na'), rule('d', null)] }))).toEqual({ followed: 2, answered: 2, status: 'followed' })
    expect(planOf(blankData({ rules: [rule('a', 'followed'), rule('b', 'broken'), rule('c', 'followed')] }))).toEqual({ followed: 2, answered: 3, status: 'broke' })
    expect(planOf(blankData({ rules: [rule('a', 'broken')] }))).toEqual({ followed: 0, answered: 1, status: 'broke' })
  })

  it('answers the bias rule from bias and direction', () => {
    const config = defaultJournalConfig()
    const rules = [rule('htf-bias', null), rule('killzone', null)]
    expect(autoAnswers(blankData({ rules, bias: 'bullish', direction: 'long' }), config)).toEqual({ 'htf-bias': 'followed' })
    expect(autoAnswers(blankData({ rules, bias: 'bearish', direction: 'short' }), config)).toEqual({ 'htf-bias': 'followed' })
    expect(autoAnswers(blankData({ rules, bias: 'bearish', direction: 'long' }), config)).toEqual({ 'htf-bias': 'broken' })
    expect(autoAnswers(blankData({ rules, bias: 'neutral', direction: 'long' }), config)).toEqual({})
    expect(autoAnswers(blankData({ rules, bias: 'bullish' }), config)).toEqual({})
    expect(autoAnswers(blankData({ rules, direction: 'long' }), config)).toEqual({})
    // Only rules that are on the entry.
    expect(autoAnswers(blankData({ rules: [], bias: 'bullish', direction: 'long' }), config)).toEqual({})
  })

  it('answers the time-window rule from the In time once he has set his hours', () => {
    const config = defaultJournalConfig()
    const rules = [rule('time-window', null)]
    expect(autoAnswers(blankData({ rules, entryMin: 582 }), config)).toEqual({})
    config.profile.tradingWindow = { startMin: 570, endMin: 660 }
    expect(autoAnswers(blankData({ rules, entryMin: 582 }), config)).toEqual({ 'time-window': 'followed' })
    expect(autoAnswers(blankData({ rules, entryMin: 570 }), config)).toEqual({ 'time-window': 'followed' })
    expect(autoAnswers(blankData({ rules, entryMin: 660 }), config)).toEqual({ 'time-window': 'broken' })
    expect(autoAnswers(blankData({ rules, entryMin: 525 }), config)).toEqual({ 'time-window': 'broken' })
    // A time that was never given answers nothing.
    expect(autoAnswers(blankData({ rules }), config)).toEqual({})
    // A run is placed by the start of its window.
    expect(autoAnswers(blankData({ rules, kind: 'run', windowStartMin: 525, windowEndMin: 570 }), config)).toEqual({ 'time-window': 'broken' })
  })
})
