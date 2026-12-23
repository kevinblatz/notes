import { describe, expect, it } from 'vitest'
import { dayContextFor, dayTradesFor, planDay, readDay, type DayContext, type DayPlanInput } from '@shared/trades/dayreader'
import { planImport } from '@shared/trades/import/plan'
import type { FileFill, ParsedFile } from '@shared/trades/import/types'
import { isSaidOnly, legNet, outcomeOf } from '@shared/trades/math'
import { journalClock } from '@shared/trades/time'
import type { Entry } from '@shared/trades/types'
import { CORPUS, contextOf, type CorpusDay } from './dayreader-corpus'
import { entry, journal } from './fixtures'
import { PLAIN, leg, speller } from './harness'

const NOW = Date.UTC(2026, 10, 19, 21, 0)
const ids = (): (() => string) => {
  let serial = 0
  return () => `id-${++serial}`
}

/** The day's known trades as the journal holds them after an import: the file's numbers (no origin), two accounts. */
function journalOf(day: CorpusDay, words: Record<string, string> = {}): { input: DayPlanInput; context: DayContext } {
  const config = journal()
  const context = { ...contextOf(day), config }
  const entries: Entry[] = day.trades.map((trade) =>
    entry(trade.id, {
      day: day.day, instrument: 'MES', direction: trade.direction, contracts: trade.contracts, entryPrice: trade.entry, exitPrice: trade.exit,
      entryMin: journalClock(trade.tIn!, day.zone).minutes, exitMin: journalClock(trade.tOut!, day.zone).minutes, rawText: words[trade.id] ?? '',
      legs: [leg(`${trade.id}-a`, 'acct-eval-1', { contracts: trade.contracts, netCents: 12_500, netFrom: 'file' }), leg(`${trade.id}-b`, 'acct-pa-1', { contracts: trade.contracts, netCents: 12_500, netFrom: 'file' })],
      imported: { source: 'tradesyncer', at: NOW, contract: 'MESZ6', trades: [{ account: 'APEX-000000-01', key: trade.id }], tIn: trade.tIn!, tOut: trade.tOut }
    })
  )
  return { input: { entries, dayRecord: null, config, context }, context }
}

const cut = CORPUS.find((day) => day.name.startsWith('the file was cut'))!

describe('planDay', () => {
  it('puts his words on the trades, makes the trades the file did not hold, and writes the day record', () => {
    const { input, context } = journalOf(cut)
    const reading = readDay(cut.text, cut.trades, context)
    const plan = planDay(reading, cut.text, input, { now: NOW, newId: ids(), speller })
    expect(plan.already).toBe(false)
    expect(plan.counts).toEqual({ onTrades: 4, made: 2, passed: 0, toDay: true, silent: 0 })

    // The four known trades: his words, and the file's numbers untouched.
    expect(plan.update.map((item) => item.id)).toEqual(['c3', 'c4', 'c5', 'c6'])
    for (const item of plan.update) {
      const before = input.entries.find((other) => other.id === item.id)!.data
      const piece = reading.pieces.find((other) => other.to.type === 'trade' && other.to.id === item.id)!
      expect(item.data.rawText).toBe(piece.text)
      for (const field of ['direction', 'contracts', 'entryPrice', 'exitPrice', 'entryMin', 'exitMin', 'instrument', 'day'] as const) expect(item.data[field], `${item.id} ${field}`).toEqual(before[field])
      expect(item.data.legs.map((one) => [one.accountId, one.netCents, one.netFrom])).toEqual(before.legs.map((one) => [one.accountId, one.netCents, one.netFrom]))
      expect(item.data.imported).toEqual(before.imported)
    }
    // The one-trade reader ran on them: what he said about the trade is on it, as read from his words.
    const c4 = plan.update.find((item) => item.id === 'c4')!.data
    expect(c4.confluences.map((item) => item.id).sort()).toEqual(['eqh', 'fvg'])
    expect(c4.confluences.every((item) => item.origin?.from === 'words')).toBe(true)
    expect(plan.update.find((item) => item.id === 'c5')!.data.mistakes.map((item) => item.id)).toEqual(['chased'])

    // The two trades the file was cut before, then the day record.
    expect(plan.create.map((data) => data.kind)).toEqual(['trade', 'trade', 'day'])
    const [first, second, dayRecord] = plan.create as [Entry['data'], Entry['data'], Entry['data']]
    expect([first.direction, first.contracts, first.entryPrice, first.exitPrice, first.entryMin, first.exitMin, first.outcome]).toEqual(['short', 5, 671225, 671600, 8 * 60 + 33, null, 'loss'])
    expect([second.direction, second.contracts, second.entryPrice, second.exitPrice, second.entryMin, second.exitMin, second.outcome]).toEqual(['long', 5, 671650, 672175, 8 * 60 + 36, 8 * 60 + 41, null])
    // A result said in words is read from them, not set by hand: the numbers tell over it.
    expect(first.origins.outcome).toEqual({ from: 'words', key: 'outcome:loss' })
    // Its numbers later say otherwise (the file filled it, or he corrected the Out): the numbers tell.
    expect(outcomeOf({ ...first, exitPrice: first.entryPrice! - 100 }, PLAIN)).toBe('win')
    for (const made of [first, second]) {
      expect([made.draft, made.day, made.instrument, made.missed]).toEqual([false, cut.day, 'MES', false])
      // His own: no origin on any number the words gave, so no later reading overwrites it.
      for (const field of ['direction', 'contracts', 'entryPrice', 'exitPrice', 'entryMin', 'exitMin', 'day'] as const) expect(made.origins[field], field).toBeUndefined()
      // Its market is read, from its prices here: no number he gave, and never one put in for him.
      expect(made.origins.instrument).toEqual({ from: 'words', key: 'instrument:MES' })
      // The accounts of the day's other trades, by default, no money typed: the money is worked out.
      expect(made.legs.map((one) => [one.accountId, one.contracts, one.status, one.netCents, one.netFrom, one.origin])).toEqual([['acct-eval-1', null, 'taken', null, null, { from: 'default' }], ['acct-pa-1', null, 'taken', null, null, { from: 'default' }]])
      expect(made.imported ?? null).toBeNull()
    }
    // Short 5 MES from 6712.25 to 6716.00: 3.75 points against him at $5 a point.
    expect(legNet(first.legs[0]!, first, PLAIN.config.profile)?.cents).toBe(-9375)
    expect(first.rawText).toBe(reading.pieces.find((piece) => piece.to.type === 'new' && piece.to.index === 0)!.text)
    expect(second.confluences.map((item) => item.id)).toEqual(['displacement'])

    expect(plan.dayRecord).toEqual({ id: null, data: dayRecord })
    expect([dayRecord.day, dayRecord.draft, dayRecord.legs, dayRecord.rules, dayRecord.contracts]).toEqual([cut.day, false, [], [], null])
    expect(dayRecord.rawText).toBe('woke up late again and rushed to the desk.')
    expect(dayRecord.dayNotes).toEqual({ morning: '', writeUps: [{ id: expect.any(String), at: NOW, text: cut.text }] })
  })

  it('changes nothing when the same write-up is already on the day', () => {
    const { input, context } = journalOf(cut)
    const reading = readDay(cut.text, cut.trades, context)
    const plan = planDay(reading, cut.text, input, { now: NOW, newId: ids() })
    const record = entry('day-1', plan.dayRecord.data)
    const again = planDay(reading, cut.text, { ...input, dayRecord: record }, { now: NOW + 60_000, newId: ids() })
    expect(again).toEqual({ already: true, create: [], update: [], dayRecord: { id: 'day-1', data: record.data }, counts: { onTrades: 0, made: 0, passed: 0, toDay: false, silent: 0 } })
    // Other words on the same day are a new write-up: the record is updated, never made twice.
    const more = 'c4 was the one to hold'
    const next = planDay(readDay(more, cut.trades, context), more, { ...input, dayRecord: record }, { now: NOW + 60_000, newId: ids() })
    expect(next.create).toEqual([])
    expect(next.update.map((item) => item.id)).toEqual(['day-1'])
    expect(next.dayRecord.data.dayNotes!.writeUps.map((writeUp) => writeUp.text)).toEqual([cut.text, more])
    expect(next.dayRecord.data.rawText).toBe(`woke up late again and rushed to the desk.\n\n${more}`)
    // Nothing at all from empty words.
    const none = planDay(readDay(' ', cut.trades, context), ' ', input, { now: NOW, newId: ids() })
    expect([none.already, none.create, none.update]).toEqual([false, [], []])
  })

  it('adds to the words a trade already has, as a new paragraph, also on the entry as it stands later', () => {
    const equal = CORPUS.find((day) => day.name.startsWith('words for one of two equal trades'))!
    const { input, context } = journalOf(equal, { m1: 'first note on this one', m2: 'had a note' })
    const reading = readDay(equal.text, equal.trades, context)
    const plan = planDay(reading, equal.text, input, { now: NOW, newId: ids(), speller })
    expect(plan.update.map((item) => item.id)).toEqual(['m2'])
    expect(plan.update[0]!.data.rawText).toBe(`had a note\n\n${equal.text}`)
    expect(plan.create.map((data) => data.kind)).toEqual(['day'])
    expect(plan.create[0]!.rawText).toBe('')
    expect(plan.counts).toEqual({ onTrades: 1, made: 0, passed: 0, toDay: false, silent: 1 })
    // The recipe does the same step on the entry as the store holds it then.
    const current = { ...input.entries[1]!.data, rawText: 'had a note, edited since' }
    expect(plan.update[0]!.recipe(current).rawText).toBe(`had a note, edited since\n\n${equal.text}`)
    expect(current.rawText).toBe('had a note, edited since')
  })

  it('keeps his words on the day when the trade they were for is gone', () => {
    const { input, context } = journalOf(cut)
    const reading = readDay(cut.text, cut.trades, context)
    const without = { ...input, entries: input.entries.filter((item) => item.id !== 'c6') }
    const plan = planDay(reading, cut.text, without, { now: NOW, newId: ids() })
    expect(plan.update.map((item) => item.id)).toEqual(['c3', 'c4', 'c5'])
    expect(plan.dayRecord.data.rawText).toContain('last trade shorted 3 at 6729.75 9:25')
  })

  it('lets the numbers tell how a trade made from words went', () => {
    const { input, context } = journalOf(cut)
    const none = { ...input, entries: [] }
    const text = 'shorted 4 at 6650.25 9:40 and stopped myself out at 6650.25. then long 4 at 6651 stopped out 6655.50 on the trail'
    const plan = planDay(readDay(text, [], context), text, none, { now: NOW, newId: ids(), speller })
    const [flat, win] = plan.create
    expect([flat!.entryPrice, flat!.exitPrice, outcomeOf(flat!, PLAIN)]).toEqual([665025, 665025, 'breakeven'])
    expect([win!.entryPrice, win!.exitPrice, outcomeOf(win!, PLAIN)]).toEqual([665100, 665550, 'win'])
  })

  it('never puts a size on a made trade’s legs: the trade’s own size decides, and with none no money is worked out', () => {
    const { input, context } = journalOf(cut)
    // The day's other trade: 8 on one account, 4 on the copy.
    const other = entry('k1', { day: cut.day, instrument: 'MES', direction: 'long', contracts: 8, entryPrice: 671000, exitPrice: 671200, entryMin: 8 * 60 + 50, legs: [leg('k1-a', 'acct-eval-1', { contracts: 8 }), leg('k1-b', 'acct-pa-1', { contracts: 4 })] })
    const text = 'short 10 at 6712.25 at 8:33 and bought back at 6711.50. then long at 6716.50 sold 6721.75'
    const plan = planDay(readDay(text, [], context), text, { ...input, entries: [other] }, { now: NOW, newId: ids(), speller })
    const [ten, unsaid] = plan.create
    expect([ten!.contracts, unsaid!.contracts]).toEqual([10, null])
    for (const made of [ten!, unsaid!]) expect(made.legs.map((one) => [one.accountId, one.contracts])).toEqual([['acct-eval-1', null], ['acct-pa-1', null]])
    // 0.75 points on 10 MES; no size said: no money.
    expect(legNet(ten!.legs[0]!, ten!, PLAIN.config.profile)?.cents).toBe(3750)
    expect(legNet(unsaid!.legs[0]!, unsaid!, PLAIN.config.profile)).toBeNull()
  })

  it('gives the trades split out of an old run the run’s accounts, without its size', () => {
    const { input, context } = journalOf(cut)
    const run = entry('run1', { kind: 'run', day: cut.day, instrument: 'MES', contracts: 8, legs: [leg('run1-a', 'acct-eval-1', { contracts: 8, netCents: 54_000, netFrom: 'typed' })] })
    const text = 'short 10 at 6712.25 at 8:33 and bought back at 6711.50. then long at 6716.50 sold 6721.75'
    const plan = planDay(readDay(text, [], context), text, { ...input, entries: [], accountsFrom: run }, { now: NOW, newId: ids(), speller })
    const [ten, unsaid] = plan.create
    for (const made of [ten!, unsaid!]) expect(made.legs.map((one) => [one.accountId, one.contracts, one.netCents, one.netFrom, one.status])).toEqual([['acct-eval-1', null, null, null, 'taken']])
    expect(legNet(ten!.legs[0]!, ten!, PLAIN.config.profile)?.cents).toBe(3750)
    expect(legNet(unsaid!.legs[0]!, unsaid!, PLAIN.config.profile)).toBeNull()
  })

  it('makes one trade of a piece with one In and one Out, whatever "some scalps" says', () => {
    const { input, context } = journalOf(cut)
    const text = 'long 4 at 6700 at 8:40 sold at 6706.25 nice. after that some scalps once the high got taken, bought shorts 4 at 6712.25. Bought at 6710.50. then 8:52 short 4 at 6711 stopped out 6714'
    const plan = planDay(readDay(text, [], context), text, { ...input, entries: [] }, { now: NOW, newId: ids(), speller })
    const trades = plan.create.filter((data) => data.kind !== 'day')
    expect(trades.map((data) => [data.kind, data.direction, data.contracts, data.entryPrice, data.exitPrice])).toEqual([
      ['trade', 'long', 4, 670000, 670625],
      ['trade', 'short', 4, 671225, 671050],
      ['trade', 'short', 4, 671100, 671400]
    ])
    expect(trades[1]!.origins.kind).toBeUndefined()
    expect(legNet({ ...leg('x', null, { unnamed: { count: 1, kind: null, firm: null } }) }, trades[1]!, PLAIN.config.profile)?.cents).toBe(3500)
  })

  it('makes every trade from the words when the journal has none that day, on the journal\'s clock', () => {
    const other = CORPUS.find((day) => day.name.startsWith('he writes Chicago times'))!
    const { input, context } = journalOf(other)
    const reading = readDay(other.text, other.trades, context)
    const plan = planDay(reading, other.text, input, { now: NOW, newId: ids() })
    const made = plan.create.find((data) => data.kind === 'trade')!
    // 8:55 on his clock is 9:55 on the journal's.
    expect([made.entryMin, made.exitMin]).toEqual([9 * 60 + 55, 9 * 60 + 59])
    const alone = CORPUS.find((day) => day.name.startsWith('no file at all'))!
    const blank = journalOf(alone)
    const all = planDay(readDay(alone.text, [], blank.context), alone.text, blank.input, { now: NOW, newId: ids() })
    expect(all.create.map((data) => data.kind)).toEqual(['trade', 'trade', 'trade', 'trade', 'day'])
    // "short 2 nq": the contract he names, as the quick box reads it, for the day's other prices of that family too.
    expect(all.create.slice(0, 4).map((data) => [data.instrument, data.direction, data.contracts, data.entryPrice, data.exitPrice, data.legs.length])).toEqual([
      ['NQ', 'short', 2, 2541250, 2539825, 0], ['NQ', 'long', 2, 2540100, 2538975, 0], ['NQ', 'short', 2, 2539550, 2537100, 0], ['NQ', 'long', 3, 2536825, 2538175, 0]
    ])
    expect(all.update).toEqual([])
  })
})

describe('a setup he passed on, beside his trades', () => {
  const day = CORPUS[0]!
  const { input, context } = journalOf({ ...day, trades: [] })
  const planned = (text: string) => planDay(readDay(text, [], context), text, input, { now: NOW, newId: ids(), speller })

  it('a pass and a later real trade at nearly the same price stay two: one is counted, one is not', () => {
    for (const text of [
      'froze on the 7331 short at 935, went 9 without me. short 7330.25 at 1006 out 7322',
      'passed on the 7331 short. then it came right back to it and got short 7330.5 at 1006, out 7322',
      'short 7330.25 at 1006 out 7322. before that i chickened out of the 7331 short'
    ]) {
      const plan = planned(text)
      expect(plan.counts, text).toMatchObject({ made: 1, passed: 1, onTrades: 0 })
      const trades = plan.create.filter((data) => data.kind === 'trade')
      const [pass] = trades.filter((data) => data.missed)
      const [trade] = trades.filter((data) => !data.missed)
      expect([pass!.direction, pass!.entryPrice, pass!.exitPrice, pass!.legs], text).toEqual(['short', 733_100, null, []])
      expect([trade!.direction, trade!.exitPrice], text).toEqual(['short', 732_200])
      expect(outcomeOf(pass!, PLAIN), text).toBeNull()
      expect(outcomeOf(trade!, PLAIN), text).toBe('win')
    }
  })

  it('one batch: the setups he passed on, his trades and the day are created together, his words whole and once', () => {
    const text = 'slept ok. froze on the 7331 short at 935. long 7318 at 1010 out 7326. chickened out of the 7340 short'
    const plan = planned(text)
    expect(plan.create.map((data) => [data.kind, data.missed])).toEqual([['trade', true], ['trade', false], ['trade', true], ['day', false]])
    expect(plan.create.slice(0, 3).map((data) => data.rawText)).toEqual(['froze on the 7331 short at 935.', 'long 7318 at 1010 out 7326.', 'chickened out of the 7340 short'])
    // Told again word for word, nothing is added.
    const entries = plan.create.filter((data) => data.kind === 'trade').map((data, i) => entry(`e${i}`, data))
    const dayRecord = entry('day', plan.create.at(-1)!)
    const again = planDay(readDay(text, [], context), text, { ...input, entries, dayRecord }, { now: NOW, newId: ids(), speller })
    expect(again.already).toBe(true)
    expect([again.create, again.update]).toEqual([[], []])
  })
})

/** A journal with trades from files on the days before, one entry a day, and the box's words planned on `DAY` against it. */
const DAY = '2026-11-19'
const A1 = 'DEMO-000000-01'
type Before = ReadonlyArray<[day: string, market: 'MES' | 'MNQ' | 'ES' | 'NQ']>
function box(text: string, before: Before) {
  const config = journal()
  config.profile.timeZone = 'America/Chicago'
  config.accounts[0]!.platformIds = [A1]
  const entries: Entry[] = before.map(([day, market], index) => {
    const tIn = Date.parse(`${day}T15:30:00Z`)
    const price = /NQ/.test(market) ? 2_530_000 : 690_000
    return {
      ...entry(`b${index}`, { day, instrument: market, direction: 'long', contracts: 2, entryPrice: price, exitPrice: price + 500, entryMin: 570, exitMin: 575, loggedAt: tIn, imported: { source: 'tradesyncer', at: tIn, contract: `${market}Z6`, trades: [{ account: A1, key: `b${index}` }], tIn, tOut: tIn + 300_000 } }),
      createdAt: tIn, updatedAt: tIn
    }
  })
  const context = dayContextFor(DAY, entries, config, { computerZone: 'America/Chicago', speller })
  const reading = readDay(text, dayTradesFor(entries, DAY, config), context)
  const plan = planDay(reading, text, { entries, dayRecord: null, config, context }, { now: NOW, newId: ids(), speller })
  const made = plan.create.filter((data) => data.kind !== 'day')
  return { config, entries, reading, plan, made, markets: made.map((data) => [data.instrument, data.origins.instrument?.from ?? null]) }
}
const MES_WEEK: Before = [['2026-11-13', 'MES'], ['2026-11-16', 'MES'], ['2026-11-17', 'MES'], ['2026-11-18', 'MES']]
const MNQ_WEEK: Before = MES_WEEK.map(([day]) => [day, 'MNQ'])

describe('which market a trade made from words was in', () => {
  it('Nasdaq words after a week of MES, and MES words after a week of the Nasdaq', () => {
    expect(box('short mnq 25410.50 at 9:05 out 25388', MES_WEEK).markets).toEqual([['MNQ', 'words']])
    expect(box('short 25410.50 at 9:05 out 25388', MES_WEEK).markets).toEqual([['MNQ', 'words']])
    expect(box('long 6911.25 at 9:05 out 6917', MNQ_WEEK).markets).toEqual([['MES', 'words']])
    expect(box('all longs on mes today. 9:05 out for a win, 9:40 got in again and stopped', MNQ_WEEK).markets.every(([market, from]) => market === 'MES' && from === 'words')).toBe(true)
  })

  it('both in one day, each by its own words or price', () => {
    expect(box('8:50 long mes 6931.25 out 6938. 9:22 short 25410 out 25388.75. 10:05 short 6941 out 6943.50', MNQ_WEEK).markets).toEqual([['MES', 'words'], ['MNQ', 'words'], ['MES', 'words']])
  })

  it('the contract he usually trades of that family, not the last one', () => {
    const before: Before = [['2026-11-12', 'NQ'], ['2026-11-13', 'NQ'], ['2026-11-16', 'NQ'], ['2026-11-17', 'MNQ'], ['2026-11-18', 'MES']]
    expect(box('short 25410.50 at 9:05 out 25388', before).markets).toEqual([['NQ', 'words']])
    // What he traded after that day never changes how the day is read.
    expect(box('short 25410.50 at 9:05 out 25388', [...before, ['2026-11-20', 'MNQ'], ['2026-11-23', 'MNQ'], ['2026-11-24', 'MNQ'], ['2026-11-25', 'MNQ']]).markets).toEqual([['NQ', 'words']])
  })

  it('a price that fits neither leaves the market empty; no price and no name, the last one only stands in', () => {
    for (const text of ['went long gold 2655.50 at 9:20, out 2661 at 9:33', 'took a short 2310.50 at 9:20, out 2304 at 9:33']) {
      const { made } = box(text, MES_WEEK)
      expect(made.map((data) => [data.instrument, data.origins.instrument]), text).toEqual([[null, undefined]])
    }
    expect(box('took a short at 9:20, out at 9:33 for a win', MES_WEEK).markets).toEqual([['MES', 'default']])
  })
})

describe('several trades told as one', () => {
  const text = 'chopped around from 9:00 to 9:45, 6 trades, 2w 4l, mes 3 lots. after that one good one, 10:12 short 6960.25 to 6948'
  it('is one entry of several trades, said only, with the count and the window, and no In or Out', () => {
    const { made, plan } = box(text, MNQ_WEEK)
    // Two entries, seven trades of his.
    expect(made.length).toBe(2)
    expect(plan.counts).toMatchObject({ made: 7, onTrades: 0 })
    const [run, trade] = made
    expect([run!.kind, run!.tradeCountMin, run!.tradeCountMax, run!.winners, run!.losers, run!.windowStartMin, run!.windowEndMin, run!.contracts, run!.instrument]).toEqual(['run', 6, 6, 2, 4, 540, 585, 3, 'MES'])
    expect([run!.entryPrice, run!.exitPrice, run!.entryMin, run!.exitMin]).toEqual([null, null, null, null])
    expect([trade!.kind, trade!.entryPrice, trade!.exitPrice, trade!.tradeCountMin]).toEqual(['trade', 696_025, 694_800, null])
    expect(made.every((data) => isSaidOnly(data))).toBe(true)
  })

  it('is not made beside the trades of a file: the count is the day’s', () => {
    const words = '2 trades, 1w 1l, mes'
    const { config, entries } = box(words, [[DAY, 'MES'], ...MES_WEEK])
    const context = dayContextFor(DAY, entries, config, { speller })
    const reading = readDay(words, dayTradesFor(entries, DAY, config), context)
    expect(reading.made).toEqual([])
    expect(reading.pieces.map((piece) => piece.to.type)).toEqual(['day'])
  })
})

describe('the file of the same day, imported after his words', () => {
  let serial = 0
  const at = (time: string): number => {
    const [h, m, s] = time.split(':').map(Number)
    return Date.UTC(2026, 10, 19, h! + 6, m!, s ?? 0)
  }
  type Traded = [timeIn: string, timeOut: string, side: 'long' | 'short', qty: number, entry: number, exit: number, contract: string]
  const fileOf = (trades: Traded[]): ParsedFile => {
    const fill = (t: number, side: 'buy' | 'sell', qty: number, price: number, contract: string): FileFill => ({ t, account: A1, contract, side, qty, price: Math.round(price * 10_000), fillId: String(++serial), orderId: null, feeCents: null })
    const fills = trades.flatMap(([timeIn, timeOut, side, qty, entryAt, exitAt, contract]) => [fill(at(timeIn), side === 'long' ? 'buy' : 'sell', qty, entryAt, contract), fill(at(timeOut), side === 'long' ? 'sell' : 'buy', qty, exitAt, contract)])
    return { kind: 'fills', name: 'orders_history.csv', accounts: [A1], fills, orders: [], pairs: [], rows: fills.length, skipped: 0, warnings: [], zoned: false, completeFrom: null }
  }
  const importAfter = (words: string, before: Before, trades: Traded[]) => {
    const said = box(words, before)
    const entries: Entry[] = [...said.entries, ...said.plan.create.map((data, index) => ({ id: `made-${index}`, revision: 1, createdAt: NOW, updatedAt: NOW, deletedAt: null, data }))]
    const plan = planImport([fileOf(trades)], { entries, config: said.config }, { now: NOW + 3_600_000, newId: ids() })
    return plan.entries.map((item) => [item.action, item.entryId, item.data.instrument, item.data.entryPrice])
  }

  it('each fill lands on its words, in both markets, and nothing comes in twice', () => {
    const words = '8:50 long mes 6931.25 out 6938. 9:22 short 25410 out 25388.75. 10:05 short 6941 out 6943.50, 2 cons all 3'
    expect(importAfter(words, MES_WEEK, [
      ['8:50:12', '8:56:00', 'long', 2, 6931.25, 6938, 'MESZ6'],
      ['9:22:40', '9:30:10', 'short', 2, 25410, 25388.75, 'MNQZ6'],
      ['10:05:05', '10:09:00', 'short', 2, 6941, 6943.5, 'MESZ6']
    ])).toEqual([['fills', 'made-0', 'MES', 693_125], ['fills', 'made-1', 'MNQ', 2_541_000], ['fills', 'made-2', 'MES', 694_100]])
  })

  it('a market that only stood in is put right by the file, at the time he said', () => {
    const words = 'took a short at 9:20, out at 9:33 for a win'
    expect(importAfter(words, MES_WEEK, [['9:20:30', '9:33:05', 'short', 1, 25410, 25388.75, 'MNQZ6']])).toEqual([['fills', 'made-0', 'MNQ', 2_541_000]])
    // Of two at that minute, the one in the market that stands in is his; the other comes in new.
    expect(importAfter(words, MES_WEEK, [['9:20:30', '9:33:05', 'short', 1, 25410, 25388.75, 'MNQZ6'], ['9:20:40', '9:33:00', 'short', 1, 6931, 6925, 'MESZ6']]).filter(([action]) => action === 'fills')).toEqual([['fills', 'made-0', 'MES', 693_100]])
  })

  it('a market his words named is never overruled by a file of the other one', () => {
    expect(importAfter('shorted mes at 9:20, out at 9:33 for a win', MNQ_WEEK, [['9:20:30', '9:33:05', 'short', 1, 25410, 25388.75, 'MNQZ6']]).map(([action]) => action)).toEqual(['new'])
  })

  it('the entry of several trades is never given one trade’s fill', () => {
    const plan = importAfter('chopped around from 9:00 to 9:45, 3 trades, 1w 2l, mes', MES_WEEK, [['9:02:00', '9:05:00', 'short', 1, 6931, 6925, 'MESZ6'], ['9:20:00', '9:25:00', 'short', 1, 6931, 6935, 'MESZ6'], ['9:40:00', '9:44:00', 'long', 1, 6931, 6928, 'MESZ6']])
    expect(plan.map(([action]) => action)).toEqual(['new', 'new', 'new'])
  })
})
