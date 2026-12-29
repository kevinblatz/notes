/**
 * What the calendar's month line and the day page show, as worked out by the pure helpers
 * (trades/calendar/month.ts additions, trades/day/model.ts): every figure is the stored entry's
 * own, through math.ts and query.ts; nothing is added up or guessed in the views.
 */
import { describe, expect, it } from 'vitest'
import { entryNet } from '@shared/trades/math'
import { summarize } from '@shared/trades/query'
import { sanitizeEntryData } from '@shared/trades/sanitize'
import type { Lens } from '@shared/trades/types'
import { dayOf, dayToOpen, entriesByCell, hasStar, hiddenBy, monthOf, monthSummary, winShare } from '../../../src/renderer/src/trades/calendar/month'
import { accountFigures, accountsOfDay, answerLine, cardOf, chartOn, madeFromWords, neighbourDays, picturesOn, planOn, runToSplit, splitLine, takenOn, toldOn, withoutWords, wordsOnDay } from '../../../src/renderer/src/trades/day/model'
import { account, contextFor, entry, filed as onFile, journal, money, trade } from './fixtures'

const DAY = '2026-11-25'

describe('the month line and a cell', () => {
  const a = trade('a', 200, 40_000, { day: DAY, entryMin: 600 })
  const b = trade('b', -100, -20_000, { day: DAY, entryMin: 570, starredAt: 5 })
  const c = trade('c', 0, 0, { day: '2026-11-24' })
  const next = trade('d', 100, 10_000, { day: '2026-12-01' })
  const missed = entry('e', { day: '2026-11-23', missed: true, r: 300 })
  const all = [a, b, c, next, missed]
  const ctx = contextFor(all)
  const page = monthOf('2026-11', entriesByCell(all), ctx)

  it('what the month made is summarize over the entries on its own days, never the grey days at its edges', () => {
    expect(page.weeks.some((week) => week.days.some((cell) => cell.day === '2026-12-01' && !cell.inMonth && cell.entries.length === 1))).toBe(true)
    expect(monthSummary(page, ctx)).toEqual(summarize([a, b, c, missed], ctx))
    expect(monthSummary(page, ctx).net).toBe(20_000)
  })
  it('the share won counts the trades won or lost, as Stats does, and only from the one minimum of 30', () => {
    expect(winShare({ wins: 24, losses: 8 })).toBe(0.75)
    expect(winShare({ wins: 15, losses: 15 })).toBe(0.5)
    // A month of 4 decided trades says how many; "75% won" would be a rate from 4.
    expect(winShare({ wins: 3, losses: 1 })).toBeNull()
    expect(winShare({ wins: 20, losses: 9 })).toBeNull()
    expect(winShare({ wins: 0, losses: 0 })).toBeNull()
    expect(winShare(summarize([a, b, c], ctx))).toBeNull()
  })
  it('a month with trades that his accounts or his filters hide never says it has nothing', () => {
    const evals: Lens['scope'] = { type: 'kind', kind: 'evaluation' }
    const shorts: Lens['filters'] = [{ dim: 'direction', values: ['short'], not: false }]
    const everything: Lens['scope'] = { type: 'all' }
    expect(hiddenBy('2026-11', [a], { scope: evals, filters: [] })).toBe('accounts')
    expect(hiddenBy('2026-11', [a], { scope: everything, filters: shorts })).toBe('filters')
    expect(hiddenBy('2026-11', [a], { scope: evals, filters: shorts })).toBe('both')
    // Nothing in that month of this calendar: the plain line, whatever the lens.
    expect(hiddenBy('2026-10', [a, next], { scope: evals, filters: shorts })).toBeNull()
    expect(hiddenBy('2026-11', [], { scope: evals, filters: [] })).toBeNull()
    // The month of the cell it is drawn in: a Sunday 1 November dated by hand is on Friday 30 October.
    const sunday = trade('w', 100, null, { day: '2026-11-01', entryMin: 600 })
    expect(hiddenBy('2026-11', [sunday], { scope: evals, filters: [] })).toBeNull()
    expect(hiddenBy('2026-10', [sunday], { scope: evals, filters: [] })).toBe('accounts')
  })
  it('a cell has a star when a trade of the day is starred', () => {
    expect(hasStar([a, b])).toBe(true)
    expect(hasStar([a, c])).toBe(false)
    expect(hasStar([trade('z', 100, null, { starredAt: null })])).toBe(false)
  })
  it('a cell opens its own day, or the weekend day everything in it was dated on by hand', () => {
    expect(dayToOpen(dayOf(DAY, [a, b], ctx))).toBe(DAY)
    expect(dayToOpen(dayOf('2026-11-26', [], ctx))).toBe('2026-11-26')
    const saturday = trade('s', 100, null, { day: '2026-11-28' })
    expect(dayToOpen(dayOf('2026-11-27', [saturday], ctx))).toBe('2026-11-28')
    expect(dayToOpen(dayOf('2026-11-27', [saturday, trade('f', 100, null, { day: '2026-11-27' })], ctx))).toBe('2026-11-27')
  })
})

describe('a trade as its card', () => {
  const config = { ...journal(), accounts: [account('one', { name: 'Eval one' }), account('two', { name: 'Eval two' })] }
  const filed = onFile(entry('t1', {
    day: DAY,
    entryMin: 8 * 60 + 35,
    exitMin: 8 * 60 + 41,
    instrument: 'MES',
    direction: 'long',
    contracts: 5,
    entryPrice: 690_200,
    exitPrice: 691_200,
    legs: [money(25_000, 'one'), money(25_000, 'two')],
    confluences: [{ id: 'fvg', tf: null }],
    rawText: 'long off the fvg'
  }))
  const ctx = contextFor([filed], config)

  it('carries the entry’s own numbers and the money under the lens', () => {
    const card = cardOf(filed, 3, ctx)
    expect(card).toMatchObject({ id: 't1', number: 3, kind: 'trade', missed: false, startMin: 515, endMin: 521, direction: 'long', contracts: 5, instrument: 'MES', entryPrice: 690_200, exitPrice: 691_200, points: 1_000, outcome: 'win', tone: 'gain', starred: false, words: 'long off the fvg', fromWords: false })
    expect(card.cents).toBe(entryNet(filed.data, { config }).cents)
    expect(card.cents).toBe(50_000)
    expect(card.confluences).toEqual([{ id: 'fvg', label: config.confluences.find((item) => item.id === 'fvg')?.name ?? 'fvg' }])
    // One account in the lens: that account's money alone.
    const one = contextFor([filed], config, { type: 'accounts', accountIds: ['one'] })
    expect(cardOf(filed, 1, one).cents).toBe(25_000)
  })
  it('a missed trade carries no money, no mark and no edge', () => {
    const missed = entry('m', { day: DAY, missed: true, direction: 'long', entryPrice: 690_000, exitPrice: 691_000, legs: [money(10_000, 'one')] })
    expect(cardOf(missed, 1, ctx)).toMatchObject({ missed: true, cents: null, outcome: null, tone: null })
  })
  it('a trade with no money known shows none, and is still marked by its outcome', () => {
    const bare = onFile(entry('b', { day: DAY, outcome: 'loss' }))
    expect(cardOf(bare, 1, ctx)).toMatchObject({ cents: null, outcome: 'loss', tone: 'loss' })
    expect(cardOf(entry('w', { day: DAY, rawText: 'slept badly' }), 1, ctx)).toMatchObject({ cents: null, outcome: null, tone: null, words: 'slept badly' })
  })
  it('a run is one card with what it has: its window, its count, its tally and its money', () => {
    const run = onFile(entry('r', { day: DAY, kind: 'run', windowStartMin: 570, windowEndMin: 615, instrument: 'MNQ', tradeCountMin: 4, tradeCountMax: 4, winners: 3, losers: 1, legs: [money(18_000, 'one'), money(-2_000, 'two')], origins: { window: { from: 'words' } } as never }))
    const card = cardOf(run, 2, ctx)
    expect(card).toMatchObject({ kind: 'run', startMin: 570, endMin: 615, direction: null, entryPrice: null, points: null, runCount: '4 trades', runTally: { wins: 3, losses: 1 }, cents: 16_000, outcome: null, tone: 'gain' })
    expect(cardOf(onFile(entry('r2', { day: DAY, kind: 'run', tradeCountMin: 3, tradeCountMax: 5 })), 1, ctx)).toMatchObject({ runCount: '3 to 5 trades', runTally: null, tone: null })
  })
  it('a trade the day reader made says so: no file brought it, and it was made as a write-up was placed', () => {
    const record = { data: sanitizeEntryData({ kind: 'day', day: DAY, loggedAt: 1, dayNotes: { morning: '', writeUps: [{ id: 'w', at: 1_700_000_000_000, text: 'first one 8:20 shorted 5' }] } }, 1) }
    expect(madeFromWords({ kind: 'trade', imported: null, loggedAt: 1_700_000_000_000 }, record)).toBe(true)
    expect(madeFromWords({ kind: 'trade', imported: null, loggedAt: 1_700_000_000_001 }, record)).toBe(false)
    expect(madeFromWords({ kind: 'trade', imported: { source: 'tradesyncer' } as never, loggedAt: 1_700_000_000_000 }, record)).toBe(false)
    expect(madeFromWords({ kind: 'run', imported: null, loggedAt: 1_700_000_000_000 }, record)).toBe(false)
    expect(madeFromWords({ kind: 'trade', imported: null, loggedAt: 1_700_000_000_000 }, null)).toBe(false)
    expect(cardOf(entry('made', { day: DAY, loggedAt: 1_700_000_000_000 }), 1, ctx, record).fromWords).toBe(true)
  })
})

describe('the day’s accounts', () => {
  const config = { ...journal(), accounts: [account('one', { name: 'Eval one' }), account('two', { name: 'Eval two', kind: 'funded' })] }
  const a = onFile(entry('a', { day: DAY, legs: [money(25_000, 'one'), money(20_000, 'two')] }))
  const b = onFile(entry('b', { day: DAY, legs: [money(-5_000, 'one'), money(null as never, 'two')] }))
  const skipped = onFile(entry('c', { day: DAY, legs: [money(9_900, 'one', { status: 'skipped' })] }))
  const missed = entry('d', { day: DAY, missed: true, legs: [money(7_700, 'one')] })
  const all = [a, b, skipped, missed]
  const ctx = contextFor(all, config)

  it('each account’s own figure is the sum of its legs’ results; one with no result says so', () => {
    expect(accountFigures(all, ctx)).toEqual([
      { key: 'one', name: 'Eval one', cents: 20_000, beforeFees: false, trades: 2 },
      { key: 'two', name: 'Eval two', cents: 20_000, beforeFees: false, trades: 2 }
    ])
    expect(accountFigures([b], contextFor([b], config, { type: 'accounts', accountIds: ['two'] }))).toEqual([{ key: 'two', name: 'Eval two', cents: null, beforeFees: false, trades: 1 }])
    // Together they are the day's money.
    const total = accountFigures(all, ctx).reduce((sum, figure) => sum + (figure.cents ?? 0), 0)
    expect(total).toBe(summarize(all, ctx).net)
  })
  it('the lens narrows the accounts', () => {
    const funded = contextFor(all, config, { type: 'kind', kind: 'funded' })
    expect(accountFigures(all, funded).map((figure) => figure.key)).toEqual(['two'])
    expect(accountsOfDay(all, funded)).toBe(1)
    expect(accountsOfDay(all, ctx)).toBe(2)
  })
  it('accounts he only counted are listed together, last', () => {
    const counted = onFile(entry('u', { day: DAY, legs: [money(30_000, null, { unnamed: { count: 3, kind: null, firm: null } }), money(1_000, 'one')] }))
    const figures = accountFigures([counted], contextFor([counted], config))
    expect(figures.map((figure) => [figure.key, figure.name, figure.cents])).toEqual([
      ['one', 'Eval one', 1_000],
      ['unnamed', 'Other accounts', 30_000]
    ])
    expect(accountsOfDay([counted], contextFor([counted], config))).toBe(4)
  })
})

describe('the day page’s other answers', () => {
  it('the trades without words, in the order given', () => {
    const list = [entry('a', { rawText: 'x' }), entry('b', { rawText: '  ' }), entry('c')]
    expect(withoutWords(list)).toEqual(['b', 'c'])
    expect(wordsOnDay(list)).toBe(true)
    expect(wordsOnDay(list.slice(1))).toBe(false)
    expect(wordsOnDay([])).toBe(false)
  })
  it('what a page of the date holds already, so the other calendar’s page does not ask for it again', () => {
    const shot = (id: string, role: 'morning' | 'chart') => ({ id: `shot-${id}`, attachmentId: `picture-${id}-0001`, role, caption: '', width: 10, height: 10 })
    const page = (patch: object) => ({ data: sanitizeEntryData({ kind: 'day', day: DAY, loggedAt: 1, ...patch }, 1) })
    const notes = (morning: string, writeUps: object[] = []) => ({ dayNotes: { morning, writeUps } })
    for (const none of [null, page({}), page({ rawText: ' ', ...notes('  ') })]) expect([planOn(none), toldOn(none), chartOn(none), picturesOn(none)]).toEqual([false, false, false, null])
    expect([page(notes('wait for the sweep')), page({ ...notes('long only'), shots: [shot('a', 'morning')] }), page({ shots: [shot('a', 'morning')] })].map(planOn)).toEqual([true, true, false])
    expect([page({ shots: [shot('a', 'morning')] }), page({ shots: [shot('a', 'morning'), shot('b', 'morning')] }), page({ shots: [shot('a', 'morning'), shot('b', 'chart')] })].map(picturesOn)).toEqual(['Your picture is', 'Your pictures are', 'The day’s chart is'])
    // The words that belong to no trade, or a write-up that went onto the trades whole.
    expect([page({ rawText: 'tired' }), page(notes('', [{ id: 'w1', at: 5, text: 'took the first one' }])), page(notes('a plan'))].map(toldOn)).toEqual([true, true, false])
    expect([page({ shots: [shot('a', 'chart')] }), page({ shots: [shot('a', 'morning')] })].map(chartOn)).toEqual([true, false])
    // The trades he took: one he let go is none.
    expect([[], [entry('m', { missed: true })], [entry('a'), entry('m', { missed: true })], [entry('a'), entry('b')]].map(takenOn)).toEqual([null, null, 'Your trade is', 'Your trades are'])
  })
  it('the days before and after that have anything: a live entry, or a day record that is not empty', () => {
    const entries = [entry('a', { day: '2026-11-20' }), entry('b', { day: '2026-11-24' }), entry('gone', { day: '2026-11-25' }, { deletedAt: 5 }), entry('draft', { day: '2026-11-26', draft: true }), entry('c', { day: '2026-12-02' })]
    const record = (day: string, rawText: string) => ({ ...entry(`day-${day}`), data: sanitizeEntryData({ kind: 'day', day, loggedAt: 1, rawText }, 1) })
    const days = { '2026-11-30': record('2026-11-30', 'a plan'), '2026-11-23': record('2026-11-23', '') }
    expect(neighbourDays('2026-11-27', entries, days)).toEqual({ previous: '2026-11-24', next: '2026-11-30' })
    expect(neighbourDays('2026-11-20', entries, days)).toEqual({ previous: null, next: '2026-11-24' })
    expect(neighbourDays('2026-12-02', entries, {})).toEqual({ previous: '2026-11-24', next: null })
  })
  it('the run a day offers to split is the first one with words', () => {
    const quiet = entry('q', { kind: 'run' })
    const told = entry('t', { kind: 'run', rawText: 'took 3 trades' })
    expect(runToSplit([entry('a', { rawText: 'words' }), quiet, told])?.id).toBe('t')
    expect(runToSplit([quiet])).toBeNull()
  })
  it('the line under the box says what happened, in his words', () => {
    const placed = (onTrades: number, made: number, toDay: boolean, hadFile = true) => answerLine({ kind: 'placed', counts: { onTrades, made, toDay }, hadFile })
    expect(placed(8, 3, false)).toEqual({ text: 'Your words are on 8 trades. 3 trades were not in the file and were made from your words.', undo: true, tone: 'done' })
    expect(placed(1, 1, false).text).toBe('Your words are on 1 trade. 1 trade was not in the file and was made from your words.')
    expect(placed(0, 2, true, false).text).toBe('2 trades were made from your words. The rest is kept with the day.')
    expect(placed(0, 0, true)).toEqual({ text: 'Kept with the day: nothing in it named a trade.', undo: true, tone: 'done' })
    // A setup he let go is counted beside the trades, never among them.
    const told = (counts: { onTrades: number; made: number; passed: number; toDay: boolean }, hadFile = false) => answerLine({ kind: 'placed', counts, hadFile }).text
    expect(told({ onTrades: 1, made: 1, passed: 1, toDay: false })).toBe('2 trades, 1 you didn’t take.')
    expect(told({ onTrades: 1, made: 0, passed: 2, toDay: true })).toBe('1 trade, 2 you didn’t take. The rest is kept with the day.')
    expect(told({ onTrades: 1, made: 1, passed: 1, toDay: false }, true)).toBe('2 trades, 1 you didn’t take. 1 trade was not in the file.')
    expect(told({ onTrades: 0, made: 0, passed: 1, toDay: false })).toBe('1 setup you didn’t take.')
    expect(told({ onTrades: 0, made: 0, passed: 3, toDay: false }, true)).toBe('3 setups you didn’t take.')
    expect(told({ onTrades: 2, made: 0, passed: 0, toDay: false })).toBe('Your words are on 2 trades.')
    expect(answerLine({ kind: 'already' })).toMatchObject({ undo: false, tone: 'quiet' })
    expect(answerLine({ kind: 'failed' })).toEqual({ text: 'That could not be saved. Your words are still in the box.', undo: false, tone: 'failed' })
    expect(answerLine({ kind: 'undone' }).undo).toBe(false)
    expect(splitLine({ onTrades: 0, made: 3 })).toBe('Split into 3 trades. The old entry is in the Trash.')
    expect(splitLine({ onTrades: 2, made: 1 })).toBe('Split into 1 trade. Its words are on 2 trades more. The old entry is in the Trash.')
  })
})
