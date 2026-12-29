/**
 * The same trade kept twice, once in each calendar, from before one trade could stand in both
 * (twins.ts): whoever counts his decisions over both calendars reads the two as one, and the
 * journal keeps them as they are.
 */
import { describe, expect, it } from 'vitest'
import { calendarsOf, entriesIn, legBook, seenIn } from '@shared/trades/book'
import { queryContext, summarize } from '@shared/trades/query'
import { joinTwins } from '@shared/trades/twins'
import type { Entry, EntryData, EntryRule, Shot } from '@shared/trades/types'
import { TODAY, entry, journal } from './fixtures'
import { leg } from './harness'

const AT = Date.UTC(2026, 10, 27, 14, 30, 0)

/** A trade a file brought on these accounts, `late` seconds after 9:30 in New York, held ten minutes. */
function filled(id: string, book: 'eval' | 'funded', late: number, accounts: string[], patch: Partial<EntryData> = {}, contract = 'MESZ6'): Entry {
  const tIn = AT + late * 1000
  const direction = patch.direction ?? 'long'
  return entry(id, {
    instrument: 'MES',
    direction,
    contracts: 2,
    entryMin: 9 * 60 + 30 + Math.floor(late / 60),
    legs: accounts.map((account, index) => leg(`${id}-l${index}`, account, { netCents: 10_000, netFrom: 'file' })),
    imported: { source: 'tradesyncer', at: tIn + 600_000, contract, trades: accounts.map((account) => ({ account: `P-${account}`, key: `P-${account}|${contract.slice(0, -2)}|${direction}|${id}` })), tIn, tOut: tIn + 600_000 },
    ...(book === 'funded' ? { book: 'funded' as const } : {}),
    ...patch
  })
}
const ids = (list: readonly Entry[]): string[] => list.map((item) => item.id)

describe('the same trade kept once in each calendar', () => {
  it('is one trade, by its entry in the calendar showing, with the accounts of both and each in its own calendar', () => {
    const [inEval, inFunded] = [filled('e', 'eval', 0, ['acct-eval-1', 'acct-eval-2']), filled('f', 'funded', 2, ['acct-pa-1'])]
    const list = [inEval, inFunded]
    const [one] = joinTwins(list, 'eval')
    expect(ids(joinTwins(list, 'eval'))).toEqual(['e'])
    expect(ids(joinTwins(list, 'funded'))).toEqual(['f'])
    expect(calendarsOf(one!.data)).toEqual(['eval', 'funded'])
    expect(one!.data.legs.map((part) => [part.accountId, legBook(part, one!.data)])).toEqual([['acct-eval-1', 'eval'], ['acct-eval-2', 'eval'], ['acct-pa-1', 'funded']])
    // Each calendar's figures are what they were, and over both it is one trade.
    const ctx = queryContext(journal(), [], TODAY)
    for (const book of ['eval', 'funded'] as const) {
      const [before, after] = [entriesIn(list, book), entriesIn(joinTwins(list, 'eval'), book)].map((own) => summarize(own, ctx))
      expect([after!.trades, after!.wins, after!.net], book).toEqual([before!.trades, before!.wins, before!.net])
    }
    expect(summarize(joinTwins(list, 'eval'), ctx)).toMatchObject({ trades: 1, wins: 1, net: 30_000 })
    // What is stored is as it was, and the answer is the same one each time.
    expect([inEval.data.legs.length, inFunded.data.legs.length, inFunded.data.book]).toEqual([2, 1, 'funded'])
    expect(joinTwins(list, 'eval')[0]).toBe(one)
  })

  it('what he wrote, tagged and answered on either is on the one', () => {
    const rule = (ruleId: string, answer: EntryRule['answer']): EntryRule => ({ ruleId, text: ruleId, answer })
    const shot = (id: string): Shot => ({ id, attachmentId: `picture-${id}`, role: 'entry', caption: '', width: null, height: null })
    const a = filled('e', 'eval', 0, ['acct-eval-1'], { rawText: 'took the sweep', confluences: [{ id: 'fvg', tf: '5m' }], rules: [rule('r1', null), rule('r2', 'followed')], shots: [shot('s1')] })
    const b = filled('f', 'funded', 1, ['acct-pa-1'], { rawText: 'calm on this one', setup: 'judas', confluences: [{ id: 'fvg', tf: '5m' }, { id: 'sweep', tf: null }], rules: [rule('r1', 'broken'), rule('r2', 'broken')], shots: [shot('s2')] })
    const one = joinTwins([a, b], 'eval')[0]!.data
    expect([one.rawText, one.setup]).toEqual(['took the sweep\n\ncalm on this one', 'judas'])
    expect(one.confluences.map((item) => item.id)).toEqual(['fvg', 'sweep'])
    expect(one.rules.map((item) => [item.ruleId, item.answer])).toEqual([['r1', 'broken'], ['r2', 'followed']])
    expect(one.shots.map((item) => item.id)).toEqual(['s1', 's2'])
    // The same words on both are said once.
    const again = joinTwins([a, filled('f', 'funded', 1, ['acct-pa-1'], { rawText: 'took the sweep' })], 'eval')[0]!.data
    expect(again.rawText).toBe('took the sweep')
    // Another size on the funded account stays its own.
    const small = joinTwins([a, filled('f', 'funded', 1, ['acct-pa-1'], { contracts: 1 })], 'eval')[0]!.data
    expect([seenIn(small, 'eval').contracts, seenIn(small, 'funded').contracts]).toEqual([2, 1])
  })

  it('two trades stay two: another side, another market, too far apart, an account on both, one calendar, no file, a setup not taken', () => {
    const base = filled('e', 'eval', 0, ['acct-eval-1'])
    const alone = (other: Entry): void => {
      const list = [base, other]
      expect(joinTwins(list, 'eval'), other.id).toBe(list)
    }
    alone(filled('short', 'funded', 1, ['acct-pa-1'], { direction: 'short' }))
    alone(filled('nasdaq', 'funded', 1, ['acct-pa-1'], { instrument: 'MNQ' }, 'MNQZ6'))
    alone(filled('later', 'funded', 91, ['acct-pa-1']))
    alone(filled('same-account', 'funded', 1, ['acct-eval-1']))
    alone(filled('same-calendar', 'eval', 1, ['acct-pa-1']))
    alone(filled('typed', 'funded', 1, ['acct-pa-1'], { imported: undefined }))
    alone(filled('missed', 'funded', 1, ['acct-pa-1'], { missed: true }))
    // One that stands in both already is one trade: nothing is joined to it.
    const both = filled('both', 'eval', 0, ['acct-eval-1', 'acct-pa-9'])
    const whole = { ...both, data: { ...both.data, legs: both.data.legs.map((part, index) => (index === 1 ? { ...part, book: 'funded' as const } : part)) } }
    const list = [whole, filled('f', 'funded', 1, ['acct-pa-1'])]
    expect(joinTwins(list, 'eval')).toBe(list)
  })

  it('two quick trades taken on both stay two, each with the nearest; everything else is left in its place', () => {
    const list = [
      filled('f2', 'funded', 61, ['acct-pa-1']),
      filled('e1', 'eval', 0, ['acct-eval-1']),
      entry('note', { rawText: 'slow open' }),
      filled('e2', 'eval', 60, ['acct-eval-1']),
      filled('f1', 'funded', 2, ['acct-pa-1']),
      filled('alone', 'funded', 1200, ['acct-pa-1'])
    ]
    expect(ids(joinTwins(list, 'eval'))).toEqual(['e1', 'note', 'e2', 'alone'])
    expect(ids(joinTwins(list, 'funded'))).toEqual(['f2', 'note', 'f1', 'alone'])
    for (const showing of ['eval', 'funded'] as const) {
      const legs = joinTwins(list, showing).filter((item) => item.data.legs.length === 2).map((item) => item.data.legs.map((part) => part.id.slice(0, 2)).sort())
      expect(new Set(legs.map(String)), showing).toEqual(new Set(['e1,f1', 'e2,f2']))
    }
  })
})
