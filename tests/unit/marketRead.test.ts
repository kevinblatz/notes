/**
 * The market-read recogniser (shared/marketRead.ts): made-up sentences, each with every key it
 * gives and whether he saw it or expects it. What the owner asked Q to recognise is here, in other
 * words (a range, a 4-hour candle trading into it and closing over the 0.79, a triple top, a 4H
 * FVG, a close over the OTE, and a two-way expectation: up, or a sweep of the internal liquidity
 * and lower), with the hypotheticals a trade reader would take for facts, and notes that read
 * nothing.
 */
import { describe, expect, it } from 'vitest'
import { featureWeight, labelOf, overlap, readMarket, sameFeature, type Feature } from '@shared/marketRead'

type Modes = Record<string, 'seen' | 'expect'>
const S = 'seen' as const
const E = 'expect' as const

const TABLE: Array<[string, Modes | null]> = [
  // His request, reworded.
  [
    'Drew the range off the overnight high, and the 4 hour candle traded down into it, yet closed over the 0.79.',
    { range: S, 'level:onh': S, 'tf:4h': S, 'candle@4h:dip-into:range': S, 'candle@4h:close-above:fib:0.79': S, 'candle@4h:close-above:ote': S, 'fib:0.79': S, ote: S }
  ],
  ['Either price rips from here or it runs the internal liquidity first and heads lower.', { 'expect:up': E, sweep: E, 'sweep:liq:internal': E, 'liq:internal': E, 'expect:down': E }],
  ['Spotted a triple top, a 4H fair value gap, and a close over the OTE zone.', { 'triple-top': S, eqh: S, 'tf:4h': S, 'fvg@4h': S, 'candle:close-above:ote': S, ote: S }],
  ['Triple top on the 15m right under the high, 4H FVG below.', { 'triple-top@15m': S, 'eqh@15m': S, 'tf:15m': S, 'tf:4h': S, 'fvg@4h': S, 'fvg@4h:below': S }],
  ['Price closed above 79% of the dealing range.', { 'candle:close-above:fib:0.79': S, 'candle:close-above:ote': S, 'fib:0.79': S, ote: S, range: S }],
  ['Closed back above .79 on the 4h.', { 'candle@4h:close-above:fib:0.79': S, 'candle@4h:close-above:ote': S, 'fib:0.79': S, ote: S, 'tf:4h': S }],
  ['The 4H candle traded down into the 4H FVG and closed back inside it.', { 'tf:4h': S, 'candle@4h:dip-into:fvg@4h': S, 'fvg@4h': S, 'candle@4h:close-inside:fvg@4h': S }],
  // Gaps and blocks, their side and state.
  ['4H FVG below us, overnight high above.', { 'tf:4h': S, 'fvg@4h': S, 'fvg@4h:below': S, 'level:onh': S }],
  ['NWOG below, NDOG above.', { nwog: S, 'nwog:below': S, ndog: S, 'ndog:above': S }],
  ['IFVG on the 5m held.', { 'ifvg@5m': S, 'ifvg@5m:respected': S, 'tf:5m': S }],
  ['The 15m FVG got filled.', { 'tf:15m': S, 'fvg@15m': S, 'fvg@15m:filled': S }],
  ['4H order block respected.', { 'tf:4h': S, 'ob@4h': S, 'ob@4h:respected': S }],
  ['15m BPR inverted.', { 'tf:15m': S, 'bpr@15m': S, 'bpr@15m:inverted': S }],
  ['Breaker block on the 1H.', { 'breaker@1h': S, 'tf:1h': S }],
  ['Bullish FVG on the 1m.', { 'fvg@1m': S, 'fvg@1m:bull': S, 'tf:1m': S }],
  ['Daily bias bullish, weekly FVG above.', { 'tf:d': S, 'tf:w': S, 'fvg@w': S, 'fvg@w:above': S }],
  // Liquidity, sweeps and patterns.
  ['Equal highs on the 15m above us.', { 'eqh@15m': S, 'tf:15m': S }],
  ['Double bottom on the 5m at the Asia low.', { 'double-bottom@5m': S, 'eql@5m': S, 'tf:5m': S, 'level:asia-low': S }],
  ['Swept the buy side liquidity above the Asia high.', { sweep: S, 'sweep:bsl': S, bsl: S, 'level:asia-high': S }],
  ['Took the London low and the previous day low.', { sweep: S, 'sweep:level:london-low': S, 'level:london-low': S, 'level:pdl': S }],
  ['Ran the highs into the 4H FVG.', { sweep: S, 'sweep:bsl': S, 'tf:4h': S, 'fvg@4h': S }],
  ['Asia low got swept, waiting for NY.', { 'level:asia-low': S, sweep: S, 'sweep:level:asia-low': S }],
  ['Sweep of the Asia high then a 1H close below the midnight open.', { sweep: S, 'sweep:level:asia-high': S, 'level:asia-high': S, 'tf:1h': S, 'candle@1h:close-below:level:midnight-open': S, 'level:midnight-open': S }],
  // Levels, range and fib.
  ['Range from the overnight high to the London low.', { range: S, 'range:from-onh-to-london-low': S, 'level:onh': S, 'level:london-low': S }],
  ['Overnight high to London low range again.', { 'level:onh': S, 'level:london-low': S, range: S, 'range:from-onh-to-london-low': S }],
  ['Price swept above the NY open and rejected.', { sweep: S, 'sweep:level:ny-open': S, 'level:ny-open': S }],
  ['Midnight open is the line in the sand.', { 'level:midnight-open': S }],
  ['Price is in premium, above equilibrium.', { premium: S, equilibrium: S }],
  ['Bought the discount array at the 62% retracement.', { discount: S, 'fib:0.62': S, ote: S }],
  ['Closed above the 0.5 of the range.', { 'candle:close-above:fib:0.5': S, 'fib:0.5': S, equilibrium: S, range: S }],
  // Candle events by timeframe.
  ['The 4H closed inside the range.', { 'tf:4h': S, 'candle@4h:close-inside:range': S, range: S }],
  ['1H candle closed below the PDL.', { 'tf:1h': S, 'candle@1h:close-below:level:pdl': S, 'level:pdl': S }],
  ['15m candle rejected the overnight high.', { 'tf:15m': S, 'candle@15m:reject:level:onh': S, 'level:onh': S }],
  ['The 4H wicked into the 1H FVG.', { 'tf:4h': S, 'candle@4h:wick-into:fvg@1h': S, 'tf:1h': S, 'fvg@1h': S }],
  ['4 hour candle closed in discount.', { 'tf:4h': S, 'candle@4h:close-inside:discount': S, discount: S }],
  ['Waited 15 minutes for the 5m close above the London high.', { 'tf:5m': S, 'candle@5m:close-above:level:london-high': S, 'level:london-high': S }],
  ['Price traded into the 1H FVG, then displaced through the ONH.', { 'candle:dip-into:fvg@1h': S, 'tf:1h': S, 'fvg@1h': S, 'candle:displace-through:level:onh': S, displacement: S, 'level:onh': S }],
  // Structure.
  ['5m MSS after the sweep of the London low.', { 'tf:5m': S, 'mss@5m': S, sweep: S, 'sweep:level:london-low': S, 'level:london-low': S }],
  ['1m displaced through the 15m FVG.', { 'tf:1m': S, 'candle@1m:displace-through:fvg@15m': S, 'displacement@1m': S, 'tf:15m': S, 'fvg@15m': S }],
  ['SMT with NQ at the London high.', { smt: S, 'level:london-high': S }],
  ['CHoCH on the 15m, then BOS on the 1h.', { 'choch@15m': S, 'tf:15m': S, 'bos@1h': S, 'tf:1h': S }],
  // The New York open at a time is not a level.
  ['CISD at the NY open.', { cisd: S }],
  // Expectations are never read as what happened.
  ['Expecting a run on the overnight high.', { sweep: E, 'sweep:level:onh': E, 'level:onh': E }],
  ['If we sweep the lows then we rip.', { sweep: E, 'sweep:ssl': E, 'expect:up': E }],
  ['I expected a pump but we dumped.', { 'expect:up': E }],
  ['Looking for a sell off into the PDL.', { 'expect:down': E, 'level:pdl': E }],
  ['Should melt up to the PWH.', { 'expect:up': E, 'level:pwh': E }],
  ['We’ll probably wick into the NWOG.', { 'candle:wick-into:nwog': E, nwog: E }],
  ['Next time I see a 4h close above the OTE, wait for the sweep.', { 'tf:4h': E, 'candle@4h:close-above:ote': E, ote: E, sweep: E }],
  ['We could pump or dump from here, but the 15m triple top says down.', { 'expect:up': E, 'expect:down': E, 'tf:15m': S, 'triple-top@15m': S, 'eqh@15m': S }],
  // Negated: the event is not read, the level still is.
  ['The 4H didn’t close above the 0.79.', { 'tf:4h': S, 'fib:0.79': S, ote: S }],
  // Nothing to read: diary lines, study notes, a trade, sizes.
  ['Felt tired today, slept badly.', null],
  ['Lunch with the family, back at 2.', null],
  ['Call the broker about the margin email.', null],
  ['Lecture notes: a fair value gap is three candles with a gap between the wicks.', null],
  ['Order blocks are the last opposing candle before a displacement.', null],
  ['An FVG is a three candle pattern.', null],
  ['Took the long at 9:42, out at break even.', null],
  ['Watched the open from the gym.', null],
  ['No sweep yet.', null],
  ['Risked 0.5 R on it.', null],
  // Move words, a sweep and a range about his day, not the market.
  ['Should drop the kids off at 3.', null],
  ['We should drop the kids off at 3.', null],
  ['Might go for a run after the close.', null],
  ['We might go for a run after the close.', null],
  ['Gonna squeeze in a workout before the open.', null],
  ['Need to crash early tonight.', null],
  ['I swept the kitchen floor before the open.', null],
  ['My range of emotions today was wide.', null],
  // A move counts in a read about the market: on its own line too, never with a plain object.
  ['4H FVG below.\nShould rip from here.', { 'tf:4h': S, 'fvg@4h': S, 'fvg@4h:below': S, 'expect:up': E }],
  ['Price could rip from here.', { 'expect:up': E }],
  ['Triple top on the 15m. Should drop the kids off at 3.', { 'triple-top@15m': S, 'eqh@15m': S, 'tf:15m': S }],
  // What the market takes is never a plain object: its own (the shorts, the longs, the open, the high
  // of the day), or anything in a sentence that names the market, says it moves, or sweeps something.
  ['Price could squeeze the shorts.', { 'expect:up': E }],
  ['Should flush the longs into the PDL.', { 'expect:down': E, 'level:pdl': E }],
  ['4H FVG below, gonna squeeze the bears out.', { 'tf:4h': S, 'fvg@4h': S, 'fvg@4h:below': S, 'expect:up': E }],
  ['Triple top on the 15m, expecting it to dump the open.', { 'triple-top@15m': S, 'eqh@15m': S, 'tf:15m': S, 'expect:down': E }],
  ['NQ could tank the whole session.', { 'expect:down': E }],
  ['Could drop off a cliff after the sweep of the lows.', { 'expect:down': E, sweep: E, 'sweep:ssl': E }],
  ['Swept the high of the day.', { sweep: S }],
  ['We should drop the kids off at 3 and swing by the store.', null]
]

const modesOf = (text: string): Modes | null => {
  const read = readMarket(text)
  return read ? Object.fromEntries(read.features.map((f) => [f.key, f.mode])) : null
}

describe('readMarket: what a read names, seen or expected', () => {
  it('has a table of at least forty made-up sentences', () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(40)
  })

  it.each(TABLE)('%s', (text, expected) => {
    expect(modesOf(text)).toEqual(expected)
  })

  it('reads a whole note of his kind of read: one set of keys, the expectation kept apart from what he saw', () => {
    const note = [
      '12/17 trades.',
      'Drew the range from the overnight high to the London low, and the 4-hour candle traded down into it, then closed back over the .79.',
      'I figured we either rip from here, or we run the internal liquidity first and then head lower.',
      'Triple top on the 15m, 4H fair value gap below.'
    ].join('\n')
    const read = readMarket(note)!
    const seen = read.features.filter((f) => f.mode === 'seen').map((f) => f.key)
    const expected = read.features.filter((f) => f.mode === 'expect').map((f) => f.key)
    expect(seen).toEqual(
      expect.arrayContaining(['range', 'range:from-onh-to-london-low', 'candle@4h:dip-into:range', 'candle@4h:close-above:fib:0.79', 'candle@4h:close-above:ote', 'triple-top@15m', 'eqh@15m', 'fvg@4h', 'fvg@4h:below'])
    )
    expect(expected.sort()).toEqual(['expect:down', 'expect:up', 'liq:internal', 'sweep', 'sweep:liq:internal'])
    expect(read.timeframes).toEqual(['4h', '15m'])
    expect(read.scenarios.map(({ direction, via }) => ({ direction, via }))).toEqual([
      { direction: 'up', via: [] },
      { direction: 'down', via: ['sweep:liq:internal'] }
    ])
    // Each scenario points at its own words.
    expect(read.scenarios.map((s) => note.slice(s.from, s.to))).toEqual(['rip from here', 'we run the internal liquidity first and then head lower'])
  })

  it('an "if … then" is one scenario, with what it goes through', () => {
    expect(readMarket('If we sweep the lows then we rip.')!.scenarios.map(({ direction, via }) => ({ direction, via }))).toEqual([{ direction: 'up', via: ['sweep:ssl'] }])
    expect(readMarket('Looking for a sell off into the PDL.')!.scenarios.map(({ direction, via }) => ({ direction, via }))).toEqual([{ direction: 'down', via: ['level:pdl'] }])
    expect(readMarket('Triple top on the 15m.')!.scenarios).toEqual([])
    // A move about his day is no scenario.
    expect(readMarket('Triple top on the 15m. Should drop the kids off at 3.')!.scenarios).toEqual([])
  })

  it('reads a fib level however it is written', () => {
    for (const text of ['closed above the 0.79', 'closed above .79', 'closed above the 79%', 'closed above the 79', 'closed above the 0.786', 'closed above 79 percent of the range']) {
      expect(modesOf(text), text).toMatchObject({ 'fib:0.79': S, 'candle:close-above:fib:0.79': S })
    }
    expect(modesOf('back to the 0.62 and the 0.705')).toMatchObject({ 'fib:0.62': S, 'fib:0.705': S, ote: S })
    // A size, a result or a win rate is not a fib level.
    for (const text of ['sized down to 0.5 contracts', 'a 79% win rate', 'the 50 EMA held']) expect(readMarket(text)?.features.some((f) => f.key.startsWith('fib:')) ?? false, text).toBe(false)
  })

  it('a timeframe is a chart, not a stretch of time', () => {
    expect(readMarket('Waited 15m for the London low sweep')!.timeframes).toEqual([])
    expect(readMarket('the first 15m after the open swept the Asia low')!.timeframes).toEqual([])
    expect(readMarket('4-hour, H4 and 15 minute FVGs')!.timeframes).toEqual(['4h', '15m'])
  })

  it('every feature says where it is in the text and has plain words', () => {
    const text = 'Triple top on the 15m, 4H FVG below.'
    const read = readMarket(text)!
    expect(read.features.map((f) => [f.key, text.slice(f.from, f.to), f.label])).toEqual([
      ['triple-top@15m', 'Triple top', '15m triple top'],
      ['eqh@15m', 'Triple top', '15m equal highs'],
      ['tf:15m', '15m', '15m'],
      ['tf:4h', '4H', '4H'],
      ['fvg@4h', 'FVG', '4H FVG'],
      ['fvg@4h:below', 'FVG', '4H FVG below']
    ])
    expect(labelOf('candle@4h:close-above:fib:0.79')).toBe('4H candle closed above fib 0.79')
    expect(labelOf('sweep:liq:internal')).toBe('Sweep of internal liquidity')
    expect(labelOf('range:from-onh-to-london-low')).toBe('Range from overnight high to London low')
    expect(labelOf('expect:down')).toBe('Expecting lower')
  })
})

describe('comparing reads: weights and what two reads share', () => {
  const f = (key: string, mode: 'seen' | 'expect' = 'seen'): Feature => ({ key, label: labelOf(key), from: 0, to: 0, mode })

  it('patterns and candle events weigh 3; gaps, liquidity, levels, fib and range 2; structure, expectations and a timeframe 1', () => {
    expect([f('triple-top@15m'), f('candle@4h:close-above:ote'), f('fvg@4h'), f('sweep:liq:internal'), f('level:onh'), f('fib:0.79'), f('range'), f('mss@5m'), f('expect:up'), f('tf:4h')].map(featureWeight)).toEqual([3, 3, 2, 2, 2, 2, 2, 1, 1, 1])
    // Anything only expected weighs 1.
    expect(featureWeight(f('triple-top@15m', 'expect'))).toBe(1)
  })

  it('a feature with no timeframe is the same as one with any; two timeframes must agree', () => {
    expect(sameFeature('fvg', 'fvg@4h')).toBe(true)
    expect(sameFeature('triple-top', 'triple-top@15m')).toBe(true)
    expect(sameFeature('fvg@1h', 'fvg@4h')).toBe(false)
    expect(sameFeature('candle@4h:close-above:ote', 'candle:close-above:ote')).toBe(true)
    expect(sameFeature('sweep:level:asia-low', 'sweep:level:london-low')).toBe(false)
  })

  it('pairs each feature once, at the smaller weight of the two', () => {
    const a = [f('triple-top@15m'), f('fvg@4h'), f('tf:4h'), f('expect:up', 'expect')]
    const b = [f('triple-top'), f('fvg'), f('fvg@4h'), f('expect:up', 'expect'), f('level:onh')]
    expect(overlap(a, b)).toEqual({ shared: 3 + 2 + 1, ownA: 3 + 2 + 1 + 1, ownB: 3 + 2 + 2 + 1 + 2, keys: ['triple-top@15m', 'fvg@4h', 'expect:up'], strong: true })
    expect(overlap([f('tf:4h'), f('mss@5m')], [f('tf:4h'), f('mss')]).strong).toBe(false)
  })
})
