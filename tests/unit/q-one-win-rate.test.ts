/**
 * One win rate for the same trades, wherever he reads it: wins out of wins and losses, the breakevens
 * beside, and no percent under 30 won or lost. The calendar, Stats, Q's answers and Q's older pages are
 * asked about one made-up journal: longs of November (32 won, 14 lost, 10 even), and shorts of December
 * (4 won, 3 lost, 1 even), which are too few for a rate.
 */
import { describe, expect, it } from 'vitest'
import { CT } from '../../src/shared/bias/clock'
import { computeOverview } from '../../src/shared/trades/stats'
import { summarize } from '../../src/shared/trades/query'
import type { Entry } from '../../src/shared/trades/types'
import { emptyCheckins } from '../../src/renderer/src/q/behavior/checkins'
import { brief } from '../../src/renderer/src/q/behavior/questions'
import { report } from '../../src/renderer/src/q/behavior/report'
import { reportEvidence } from '../../src/renderer/src/q/insights/model'
import { describe as describeMatches, summary, type Match } from '../../src/renderer/src/q/matches/model'
import { entriesByCell, monthOf, monthSummary, winShare } from '../../src/renderer/src/trades/calendar/month'
import { asks, at, chicago, journalFrom } from './ask-made'
import { on, took } from './findings-made'
import { account, contextFor } from './trades/fixtures'

const NOVEMBER = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '16', '17', '18', '19', '20', '23', '24', '25', '30'].map((day) => `2026-11-${day}`)
const config = { ...chicago(), accounts: [account('x', { name: 'One' })] }
const now = at('2026-12-10', '15:00')

/** So many won, lost and even, three a day. */
function group(name: string, days: readonly string[], counts: readonly [number, number, number], cents: readonly [number, number], patch: object): Entry[] {
  const results = counts.flatMap((n, kind) => Array.from({ length: n }, (_, i) => ({ made: [cents[0], cents[1], 0][kind]!, turn: (i + 0.5) / n })))
  return results
    .sort((a, b) => a.turn - b.turn)
    .map(({ made }, i) => took(`${name}${i}`, days[Math.floor(i / 3)]!, 540 + (i % 3) * 60, [on('x', made)], { outcome: made > 0 ? 'win' : made < 0 ? 'loss' : 'breakeven', ...patch }))
}
const longs = group('long', NOVEMBER, [32, 14, 10], [5000, -4000], { direction: 'long', confluences: [{ id: 'sweep', tf: null }] })
const shorts = group('short', ['2026-12-02', '2026-12-03', '2026-12-04'], [4, 3, 1], [3000, -4500], { direction: 'short', confluences: [{ id: 'fvg', tf: null }] })
const all = [...longs, ...shorts]
const ctx = contextFor(all, config)
const said = async (question: string, entries = all): Promise<string> => (await asks(question, entries, { now, config })).text
const behavior = (entries: Entry[]) => report({ config, journal: journalFrom(entries, config, now), entries, moments: [], notes: emptyCheckins(), now })
const matched = (entries: Entry[]): Match[] => {
  const rows = new Map(journalFrom(entries, config, now).rows.map((row) => [row.id, row]))
  return entries.map((entry) => ({ row: rows.get(entry.id)!, entry, setup: { at: entry.data.imported!.tIn, symbol: 'MES' }, common: [], picture: null, candles: null }) as unknown as Match)
}

describe('the same trades have one win rate', () => {
  const RATE = '32 of 46 won (70%, range 55–81%), 10 BE'

  it('the calendar and Stats: wins out of wins and losses', () => {
    const month = monthSummary(monthOf('2026-11', entriesByCell(all), ctx), ctx)
    expect(month).toMatchObject({ wins: 32, losses: 14, breakevens: 10 })
    expect(Math.round(winShare(month)! * 100)).toBe(70)
    const stats = computeOverview(longs, ctx)
    expect(stats).toMatchObject({ wins: 32, losses: 14, breakevens: 10, winRate: { n: 46 } })
    expect(Math.round(stats.winRate.value! * 100)).toBe(70)
    expect(winShare(summarize(shorts, ctx))).toBeNull()
    expect(computeOverview(shorts, ctx).winRate.n).toBe(7)
  })

  it('Q’s answers, from 30 won or lost', async () => {
    expect(await said('whats my win rate', longs)).toContain(RATE)
    expect(await said('whats my win rate')).toContain('36 of 53 won (68%, range 54–79%), 11 BE')
    expect(await said('how was november')).toContain('32 won (70%, range 55–81%), 10 BE')
    expect(await said('win rate on longs')).toContain(RATE)
    expect(await said('best setup')).toContain(RATE)
    expect(await said('how many of my longs won')).toContain(RATE)
    expect(await said('how many of my longs lost')).toContain('14 of 46 lost, 10 BE')
  })

  it('Q’s answers under 30: the counts, the breakevens beside, and no percent', async () => {
    const few = await said('win rate on shorts')
    expect(few).toContain('4 of 7 won, 1 BE')
    expect(few).toContain('No rate yet. Only 7 so far.')
    expect(few).not.toContain('%')
    expect(await said('best setup')).toContain('4 of 7 won, 1 BE')
    expect(await said('how many of my last 8 won')).toContain('4 of 7 won, 1 BE')
    expect(await said('how many of my last 8 lost')).toContain('3 of 7 lost, 1 BE')
    // 29 won or lost and 27 even: 56 results, and still no rate.
    const flat = group('flat', NOVEMBER, [20, 9, 27], [5000, -4000], { direction: 'long' })
    expect(await said('whats my win rate', flat)).toMatch(/20 of 29 won, 27 BE.*No rate yet\. Only 29 so far\./)
    expect(await said('how was november', flat)).not.toContain('%')
  })

  it('only breakevens are said plainly', async () => {
    const even = group('even', NOVEMBER, [0, 0, 3], [0, 0], { direction: 'long' })
    expect(await said('win rate on longs', even)).toContain('all 3 came out even')
    expect(behavior(even).summary.winRate).toBe('all 3 came out even')
    expect(reportEvidence(journalFrom(even, config, now), 'What is my win rate?').context).toContain('All 3 came out even.')
    expect(summary(matched(even))).toContain('Win rate: all 3 came out even.')
  })

  it('Behavior', () => {
    expect(behavior(longs).summary).toMatchObject({ wins: 32, decided: 46, flats: 10, winRate: '70%, range 55–81% · 10 BE' })
    expect(behavior(shorts).summary).toMatchObject({ wins: 4, decided: 7, flats: 1, winRate: 'not enough yet: 7 of 30 · 1 BE' })
    const words = brief(behavior(all), 'Do I size up after a loss?')
    expect(words).toMatch(/\d+ wins? from \d+ known results?, \d+ BE aside\./)
  })

  it('the insight', () => {
    const insight = (entries: Entry[]): string => reportEvidence(journalFrom(entries, config, now), 'What is my win rate?').context
    expect(insight(longs)).toContain('You won 32 of 46 trades with results, 10 BE aside. Win rate: 70%, range 55–81%.')
    expect(insight(shorts)).toContain('You won 4 of 7 trades with results, 1 BE aside. Win rate: not enough yet: 7 of 30.')
  })

  it('Similar setups', () => {
    const { r, win } = describeMatches(matched(longs))
    expect([r.wins, r.decided, win]).toEqual([32, 46, '70%, range 55–81%'])
    expect(summary(matched(longs))).toContain('32 W 14 L 10 BE. Win rate: 70%, range 55–81%.')
    expect(summary(matched(shorts))).toContain('4 W 3 L 1 BE. Win rate: not enough yet: 7 of 30.')
  })
})
