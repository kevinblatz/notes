export const fieldwork: Record<string, { test: string; warning: string }> = {
  rejection: {
    test: 'Mark the upper wick from the top of the body to the high at the candle close. Compare first and later visits. How often does price close below the top of that body within three bars?',
    warning:
      'A close above the original wick high invalidates this resistance test. Record an intrabar spike separately. For a lower wick, reverse the comparisons.'
  },
  order: {
    test: 'Mark the last opposite candle before a strong close through a swing. Compare how often price revisits its body and its full range. Include breaks with no return.',
    warning:
      'For a bullish block drawn from low to high, a close below the original low invalidates the zone. A rally without a qualifying swing break leaves the block unconfirmed.'
  },
  gap: {
    test: 'After the third close, measure the share of cases reaching the near edge, midpoint and far edge within ten bars. Count untouched gaps too.',
    warning:
      'Wait for the third candle to close. If its low reaches or crosses the first high, no bullish gap remains. Reverse the test for a bearish gap.'
  },
  inverse: {
    test: 'Mark a confirmed bullish gap. Compare a wick below its lower edge with a close below that edge. On the first return from below, record whether the bar closes below, inside or above the gap.',
    warning:
      'A close back above the upper edge defeats the resistance hypothesis. If price never returns, mark the zone untested.'
  },
  sweep: {
    test: 'Mark equal highs before the revisit. Split one-tick breaches from larger excursions, then count how often each group closes back inside on that same bar.',
    warning:
      'A touch of the marked high fails the breach test. A close at or above that high fails the same-bar reclaim test. Reverse the comparisons at a low.'
  },
  displacement: {
    test: 'Mark a swing high. Compare breaks with bodies at least twice the median of the ten prior completed bodies against smaller breaks at the same time of day. Count how often all three subsequent closes stay above the swing.',
    warning:
      'Measure the body from open to close. A long wick can cross the swing even when the body is small and the close stays inside.'
  },
  structure: {
    test: 'Mark confirmed swing points using two bars on either side. Timestamp each pivot when the second following bar closes. Compare breaks of those pivots with breaks of minor internal lows.',
    warning:
      'A dip below the marked swing low that recovers before the close fails a close-through rule. Record a later reclaim separately from the original break.'
  },
  cisd: {
    test: 'Mark the first open of the down-candle run into a new low. Decide whether a flat candle interrupts the run. Compare the first close above that open with the timing of a break above the prior swing high.',
    warning: 'Moving the reference open after a bounce changes the test. A wick through the original open alone does not qualify.'
  },
  breaker: {
    test: 'Keep the original block ID, failure time and return time. Compare returns from below after a structure break with ordinary pullbacks into a still-valid block.',
    warning:
      'For a failed bullish block tested from below, a close above its upper edge reclaims the whole block. Confirm the original block and its failure before studying the retest.'
  },
  mitigation: {
    test: 'Mark the prior high and the pullback low. Separate second pushes that form a lower high from those that sweep the prior high. After a close below the pullback low, track returns to the last up candle for five bars.',
    warning:
      'An equal or higher second high fails this lower-high definition. A revisit before the pullback low breaks is too early.'
  },
  range: {
    test: 'Mark a confirmed swing low and high, then draw their midpoint. Compare first visits to the upper and lower halves by measuring the next five bars of movement as a share of the original range.',
    warning:
      'A move outside the anchors ends this range test. Redrawing a boundary after the move changes which prices qualified as premium or discount.'
  },
  balanced: {
    test: 'Record both gap formation times. Begin the study only after the second gap is confirmed. Compare overlap width as a share of the narrower gap.',
    warning:
      'Compare the higher of the two lower edges with the lower of the two upper edges. If they are equal, the gaps touch at a single price and share no width.'
  },
  draw: {
    test: 'At a fixed time, record the distance to each untouched reference. Compare which is reached first among cases with similar starting distances, including neither by session end.',
    warning:
      'A turn just short of a marked extreme leaves that reference unreached. Keep sessions where neither reference traded.'
  },
  smt: {
    test: 'Align contract months, session settings and completed five-minute bars. Count how often the lagging market catches up within three bars versus both markets turning lower.',
    warning:
      'A stale quote or different session cutoff can create a false divergence. Record when the lagging market reaches its own reference, even if it happens on the next bar.'
  },
  po3: {
    test: 'Set a fixed clock window for the range, then give the first break a maximum reclaim time. Count reclaimed breaks that reach the opposite edge before revisiting the probe low.',
    warning:
      'Several closes below the range low without a timely reclaim fail the false-break rule. Record continued expansion separately.'
  },
  sessions: {
    test: 'Define the session window in its market’s local time. For a New York window, convert timestamps using America/New_York. Compare the same setup, product and risk unit inside and outside that window on later sessions.',
    warning:
      'Using a fixed UTC offset can shift trades by an hour around daylight saving changes. Morning news can also dominate a small sample.'
  },
  overnight: {
    test: 'Use the last trade and first trade of the same contract across the closure. Compare time to half fill and full fill, separating regular weekends from holiday and roll weeks.',
    warning:
      'Reaching the midpoint leaves half of the opening gap unfilled. A contract change or a back-adjusted series can also distort the measured gap.'
  },
  turtle: {
    test: 'Freeze the rolling high immediately before the breach. Compare same-bar reversals with reversals within two bars, keeping the original reference constant.',
    warning:
      'If price stays above your rolling high past the chosen deadline, the setup expires. A later reversal belongs to a separate observation.'
  },
  unicorn: {
    test: 'Verify the block failure and three-bar gap independently. Start timing at the later confirmation and compare first returns with similar breakers lacking any overlap.',
    warning:
      'A return to only one zone misses their intersection. A block must first fail and meet your breaker rule before its overlap with a gap can qualify.'
  },
  model2022: {
    test: 'Save separate timestamps for sweep, shift, gap confirmation and first return. Compare complete sequences against shifts with no earlier sweep, using the same forward horizon.',
    warning: 'The third candle can erase a developing gap before it closes. Start counting retests on the following candle.'
  },
  void: {
    test: 'Use prints from the same minutes to total volume at each price. Compare per-tick volume inside the corridor with equally wide bands on both sides.',
    warning:
      'Heavy trading inside the marked corridor contradicts a low-volume explanation. Candle bodies alone cannot tell you how many contracts traded at each price.'
  },
  propulsion: {
    test: 'Mark a confirmed bullish block and the high of the move away. Measure how far the next down candle enters the block. Compare returns that lead to a strong close above that high with returns that stall below it.',
    warning:
      'Overlap alone leaves the setup unconfirmed. A close through the original block low before the renewed break invalidates this bullish version.'
  },
  opening: {
    test: 'Pick an opening print and a five-minute decision window. Compare the size of the first move against the maximum move in the opposite direction before minute five.',
    warning:
      'An early push that gives back the opening price inside your window fails a sustained drive rule. Classifying from the final daily candle misses that reversal.'
  },
  relative: {
    test: 'Compare the same completed five minutes against the preceding 20 normal sessions. Split scheduled release days from ordinary days and check whether unusually high activity persists.',
    warning:
      'A holiday-shortened baseline or a contract losing volume before expiry can inflate this ratio without unusual activity in the active market.'
  },
  internals: {
    test: 'Save index change and advancing share at the same minute each day. Compare index gains with fewer than half of stocks advancing against gains with broad participation.',
    warning:
      'Comparing a Nasdaq index with an unrelated stock universe can manufacture a disagreement. A negative reading alone cannot time a reversal.'
  },
  intraday: {
    test: 'Mark the first rotation’s high and low. After the first close outside them, compare immediate returns with two or more consecutive closes outside. Keep sessions with no break in your count.',
    warning:
      'A close back inside on the next bar fails a two-close continuation rule, even if the initial break traveled far beyond the range.'
  },
  patterns: {
    test: 'Choose a maximum two-tick difference between peaks and set a minimum number of bars between them. Mark the intervening low as the neckline. Count every matching pair before checking for a break.',
    warning:
      'A new high beyond the tolerance before a close below the neckline invalidates this double-top test. Similar peaks alone remain candidates.'
  },
  higher: {
    test: 'Join each one-minute observation to the last fully closed 30-minute candle by end time. Track cases where the live partial candle and prior completed candle suggest different contexts.',
    warning:
      'The final high, low and close of a slower candle become available only after it ends. Using them for an earlier decision introduces future information.'
  },
  expansion: {
    test: 'Require three successively smaller ranges. Separate wick-only breaks from closes outside the original range, then compare the next five bars’ distance from the boundary.',
    warning:
      'A wider candle can break both boundaries and close back inside. Record expansion and the direction of the close separately.'
  },
  vwap: {
    test: 'Choose the anchor before calculating. Replay the same trades from both the session open and a scheduled release, then compare where price first crosses each developing average.',
    warning:
      'Each trade contributes in proportion to its quantity. An average of candle closes ignores those weights. A bar-based estimate can also differ from VWAP calculated from individual trades.'
  },
  wyckoff: {
    test: 'Compare volume on the probe and first retest using equal-duration bars. Track how often a lower-volume test holds the range versus a higher-volume one.',
    warning:
      'Repeated closes below the original range low weaken the spring interpretation. For an upthrust, check for sustained trade above the original range high.'
  },
  migration: {
    test: 'Save the developing profile every 15 minutes from a fixed open. Flag a one-row move only when the new leader survives two snapshots. Starting at the second snapshot, count how often the next 30 minutes close above the old leader.',
    warning:
      'If the earlier leader retakes first place at the second snapshot, the shift did not persist. A replay built from the final profile would hide that reversal.'
  },
  volume: {
    test: 'Fix the session before looking. Build one profile from individual prints using one-tick rows and a second using four-tick rows. Check whether the one-tick peak still sits inside the busiest wider band.',
    warning:
      'If the peak shifts outside that band, your conclusion depends on how prices were grouped. Do not label one exact price as a stable level.'
  },
  value: {
    test: 'Mark the prior session’s value area high and low. Define acceptance above value as two consecutive five-minute closes above the prior high of value. After confirmation, count returns into value over the next six bars.',
    warning:
      'A close back inside on the second bar fails this test. Keep the prior session’s boundaries fixed as the new profile develops.'
  },
  nodes: {
    test: 'Freeze the completed profile. Define a thin row as less than half of both adjacent rows. Compare time spent there on first revisits with time spent at matched busy rows in the same trading hour.',
    warning:
      'A previously thin row can attract heavy trading on a revisit. Measure actual time at that price before concluding that the market crossed it quickly.'
  },
  tpo: {
    test: 'Using the same tape, calculate the most frequently visited price and the largest volume row. Then double the bracket duration without changing the start time. Record whether the two peaks still disagree.',
    warning:
      'Two adjacent brackets can merge into a single visit. If the distinction disappears, time grouping explains part of the apparent disagreement.'
  },
  excess: {
    test: 'At the end of a time bracket, mark the consecutive single-print rows at one extreme. Track the next two brackets. Record first contact with the tail separately from a move through every row.',
    warning:
      'A later bracket trading in a marked row gives it a second time print. Recheck the tail’s width after each bracket. One time print may represent many contracts.'
  },
  shape: {
    test: 'Split a completed range into thirds and calculate each third’s volume share. Compare the strongest third across individual sessions and the combined profile with identical price bins.',
    warning:
      'A composite can show two bulges because separate days traded at different prices. A P shape alone cannot establish that short sellers covered positions.'
  },
  flow: {
    test: 'With synchronized quotes and trades, classify prints at the prevailing offer as buyer-initiated and prints at the bid as seller-initiated. Compare with the exchange aggressor flag when available and report how many prints remain ambiguous.',
    warning:
      'A print inside the spread, a locked market or a delayed quote can defeat the classification rule. Leave uncertain trades unclassified.'
  },
  delta: {
    test: 'Reset at a declared session boundary. Independently sum each bar’s buyer-initiated minus seller-initiated volume. Check that each change in the running line equals that bar’s delta.',
    warning:
      'An unexplained jump at a reconnect, contract roll or reset can look like sudden buying. Reconcile the missing interval before interpreting the change.'
  },
  divergence: {
    test: 'Compare price and cumulative volume delta at the same two swing times on one venue. Confirm each swing with two later bars. Starting only after confirmation, count recoveries above the first low in the next five bars.',
    warning:
      'Price can continue lower despite improving delta. A new low without a recovery inside your five-bar window is a failed reversal hypothesis.'
  },
  ratio: {
    test: 'For fixed one-minute windows, group positive delta percentages above 50% by total volume. Compare price movement in the next minute for the busiest and quietest groups at the same hour.',
    warning:
      'A few prints can produce a large percentage in a quiet interval. With zero volume the percentage is undefined, so drop that observation.'
  },
  unfinished: {
    test: 'At each completed five-minute bar high, separate two-sided prints from zero-bid highs. Compare the share revisited within ten bars, matching for bar range and time of day. Repeat independently at lows using zero asks.',
    warning:
      'Combining several ticks into one row can manufacture a two-sided extreme. Even an accurately measured unfinished high may remain untouched.'
  },
  footprint: {
    test: 'Sum every row’s bid and ask prints and compare with the bar’s reported volume. Then sum the row deltas and check the change in cumulative delta over the same window.',
    warning:
      'A mismatch may mean missing trades, unclassified prints or different bar boundaries. Neither column measures orders still waiting in the book.'
  },
  stacked: {
    test: 'Fix one-tick rows, a 3× threshold and a minimum of 20 contracts on the smaller side. Require three adjacent ratios inside one completed bar. Compare the next three closes against bars with isolated imbalances.',
    warning:
      'A missing middle row breaks the stack. An empty opposite side leaves a zero denominator, so this exercise excludes it instead of treating the ratio as infinite.'
  },
  absorption: {
    test: 'At a premarked high, compare 30 seconds of aggressive buying with the same time window on prior sessions. Flag top-decile buying with no more than one tick of net progress. Check whether price holds beyond the high for the following minute.',
    warning:
      'If price holds above the high and the next pullback stays above it, the initial stall did not stop the move. The prints cannot identify one particular seller.'
  },
  exhaustion: {
    test: 'Require three equal windows with rising last prices and declining aggressive buys. Compare the final count with the usual count for this time of day. Track whether the next two windows restore participation.',
    warning:
      'Fresh buying can appear immediately after a lull. If volume recovers and price continues higher, the slowdown did not lead to a reversal.'
  },
  depth: {
    test: 'Replay synchronized depth events and prints at the same price. Starting size plus additions minus executions and cancellations should equal ending size. Check the event sequence for gaps before assigning a cause.',
    warning:
      'A decline in displayed size greater than the executed quantity can reflect cancellations or replacements. Missing updates can also prevent the depth changes from balancing.'
  },
  iceberg: {
    test: 'Use market-by-order events when available. Match each execution to an order ID and measure how quickly size returns at that price. Check how the venue handles refreshes and queue priority before grouping fills.',
    warning:
      'Multiple traders can replenish a price with separate orders. Aggregated market-by-price updates alone cannot prove that a single hidden order existed.'
  },
  sweepbook: {
    test: 'Save the best offer at order arrival. For buys, subtract it from the quantity-weighted average fill and divide by tick size. Compare that cost by order size relative to displayed depth. Reverse the subtraction for sells.',
    warning:
      'A quote captured after the first fill changes the reference. Two unrelated prints at different prices also cannot establish that one order swept the book.'
  },
  rotation: {
    test: 'On a 30-minute chart, start a count after the second higher low. Mark the first bar that touches or breaks the last low. Check where price closes two bars later. Track pauses and full reversals separately.',
    warning:
      'A higher close can hide a lower low. A break ends this count, but it does not tell you whether the trend has reversed.'
  },
  amt: {
    test: 'Freeze yesterday’s range. After the first trade above it, count the next six five-minute closes above the high and the share of contracts traded there. Compare four or more closes and over half the volume with brief visits. Check the following 30 minutes separately.',
    warning:
      'A fast move can cross many prices without trading much there. Measure volume at price from trades. A bar’s total volume cannot tell you exactly where it traded.'
  },
  acceptance: {
    test: 'Start at a five-minute boundary and write down the level. Count closes above it at 20 minutes. For every four-for-four hold, check the close at 60 minutes. Compare that result with cases where a bar closed back inside during the first 20 minutes.',
    warning: 'Switching from 20 to 60 minutes after seeing the result changes the question. Keep each reading with its timestamp.'
  },
  participants: {
    test: 'Use the same prior session and profile settings each day. At the first move above value, note the next three five-minute closes. Compare three closes above with a close back inside. Measure distance from the boundary 15 minutes later.',
    warning:
      'The same green candle can appear in either case. Price location gives these labels meaning, but it cannot reveal who placed the orders or why.'
  },
  inventory: {
    test: 'Pick one closing print and one overnight window. For each session divide contracts traded strictly above the close by all overnight contracts. Compare nights above 80% with nights near 50%. Count returns to the close within 30 minutes of the open.',
    warning:
      'Every execution has a buyer and a seller. The share of volume above the prior close describes where contracts traded. It cannot reveal how many traders still hold long positions.'
  },
  initial: {
    test: 'Mark the high and low of the first full hour after your chosen session open. Divide the next hour’s extension by that opening width when it is positive. Count how often the first close outside is followed by a close back inside within two bars.',
    warning:
      'Keep the initial balance fixed once the first hour ends. Moving its boundary after a breakout hides the extension. Verify whether your chart labels bars by start or end time.'
  },
  days: {
    test: 'At midday, save the edges already crossed and where price has spent the most time. At the close, record which other edge broke and the close’s position within the full range. Check how often your midday label changed.',
    warning:
      'A two-sided day can still close at an extreme. A single extension alone also doesn’t establish a trend. Keep the path and the close alongside the label.'
  },
  sample: {
    test: 'Write one clear setup rule, then collect the next 30 trade ideas, including losers. Count each copied idea once. Compare the average before and after fees, then check the same rule on the next 30 ideas without changing it.',
    warning:
      'Removing the biggest loser because it looks unusual can turn a loss into a profit on paper. Keep the full result beside any version that leaves a trade out.'
  },
  risk: {
    test: 'Save your planned size, stop and dollar risk before entry. Log each later stop change. Compare net results divided by original risk on trades that stayed within your limit and on trades that exceeded it. Keep unknown original risk blank.',
    warning:
      'Using a wider stop to recalculate your original risk makes a loss look smaller in R. Keep the original denominator and record slippage separately.'
  },
  review: {
    test: 'Save the first exit and next entry to the second. Before looking at the result, check whether the retry condition was written in advance and met. Compare quick reentries with and without that record for the same setup and session.',
    warning:
      'A blank note means the reason is unknown. Calling every quick retry “revenge” can hide a planned second attempt or a mistake made after a longer pause.'
  }
}
