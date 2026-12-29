/** The made-up sentences of marketRead.test.ts, kept apart so the frozen readings (reading/frozen.test.ts) can read them too. */

export type Modes = Record<string, 'seen' | 'expect'>
export const S = 'seen' as const
const E = 'expect' as const

/** Each sentence with every key it gives, seen or expected; null: it reads nothing. */
export const TABLE: Array<[string, Modes | null]> = [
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
