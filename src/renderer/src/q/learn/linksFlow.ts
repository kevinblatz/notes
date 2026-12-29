export const linksFlow: Record<string, { url: string; title: string; look: string }> = {
  migration: {
    url: 'https://atas.net/blog/using-the-dynamic-levels-indicator/',
    title: 'A moving point of control',
    look: 'In Example 2, follow the dashed line upward. Did the highest-volume price shift before the breakout or only after more trading above the level?'
  },
  volume: {
    url: 'https://atas.net/blog/fixed-range-volume-profile-definition-and-trading-strategies/#h-example-of-fixed-range-volume-profile',
    title: 'A fixed range on Nasdaq futures',
    look: 'Find the start and end of the decline covered by the profile. Trace the longest horizontal bar across to price. Which candles traded there?'
  },
  value: {
    url: 'https://atas.net/blog/volume-profile-strategy-nq-futures/#h-reading-market-balance-vah-poc-and-val-on-daily-rth-profiles',
    title: 'Value shifting lower on NQ',
    look: 'In Figure 1, compare the high and low of each regular session’s value area. Where do the ranges still overlap as the point of control moves down?'
  },
  nodes: {
    url: 'https://atas.net/blog/volume-profile-strategy-nq-futures/#h-high-volume-node-vs-low-volume-node-how-zone-a-was-defined',
    title: 'How a volume shelf defines a zone',
    look: 'In Figure 2, find Zone A, the lower green band at 30,079–30,109. Trace the profile above it. Where do the bars suddenly widen?'
  },
  tpo: {
    url: 'https://atas.net/blog/tpo-charts-in-atas-how-to-trade/',
    title: 'Blocks and letters on five-year Treasury futures',
    look: 'Find the ZF chart. Choose one row and match each colored block on the left to a letter on the right. How many time brackets traded there?'
  },
  excess: {
    url: 'https://atas.net/blog/volume-profile-strategy-nq-futures/#h-adding-weekly-context-with-a-tpo-profile-and-single-prints',
    title: 'Single prints in a weekly profile',
    look: 'In Figure 3, compare the narrow rows of the rightmost weekly TPO with the volume profile on the left. Match by price, since the two scales differ.'
  },
  shape: {
    url: 'https://atas.net/blog/tpo-charts-in-atas-how-to-trade/',
    title: 'Reading the shape of a day’s auction',
    look: 'Read “Symmetricity, anomalies and convexities,” then inspect the daily charts below. Is the widest part near the middle or near an extreme?'
  },
  flow: {
    url: 'https://atas.net/blog/what-is-delta/',
    title: 'Who crossed the spread in crude oil?',
    look: 'On Chart 1, pick a green cell and a red cell in the five-minute CL footprint. At which price did buyers lift more offers than sellers hit bids?'
  },
  delta: {
    url: 'https://atas.net/blog/what-is-delta/',
    title: 'One bar’s delta versus the running total',
    look: 'Under “Cumulative delta,” find 14:05. Add that bar’s Delta to the previous Session Delta. Does your answer match the new running total?'
  },
  divergence: {
    url: 'https://atas.net/blog/volume-profile-strategy-nq-futures/#h-the-divergence-in-this-trade',
    title: 'More buying, less progress on NQ',
    look: 'Compare the two highs in Figure 6. Trace each down to cumulative delta. Which line set a higher peak while the other fell short?'
  },
  ratio: {
    url: 'https://www.tradingview.com/support/solutions/43000726164-volume-footprint-charts-a-complete-guide/#Show-summary-info',
    title: 'Checking delta as a percentage',
    look: 'In the Apple summary table, find the 3.49M volume column. Divide Delta by Volume and multiply by 100. How close are you to the displayed percentage?'
  },
  unfinished: {
    url: 'https://www.tradingview.com/support/solutions/43000726164-volume-footprint-charts-a-complete-guide/#Excess-trades-at-extreme-price-levels',
    title: 'Unfinished highs and lows',
    look: 'Follow a pink band from a high where both sides traded. Does the band end when a later bar reaches that price, or is it still open?'
  },
  footprint: {
    url: 'https://atas.net/blog/es-order-flow-trading/#h-2-look-for-signs-of-absorption',
    title: 'Reading an ES footprint row by row',
    look: 'Find 379 × 222 at 10:58. The left count is contracts sold at the bid and the right is contracts bought at the ask. Which side was more aggressive?'
  },
  stacked: {
    url: 'https://atas.net/blog/es-order-flow-trading/#h-3-check-imbalances-on-the-next-approach',
    title: 'Three diagonal imbalances at 12:07',
    look: 'Scroll to the chart in step 4. At 12:07, compare each bid to the ask one tick higher. Find 32 versus 6, 160 versus 27 and 146 versus 36.'
  },
  absorption: {
    url: 'https://atas.net/blog/es-order-flow-trading/#h-2-look-for-signs-of-absorption',
    title: 'Heavy selling into ES support',
    look: 'Compare 10:51 with the 10:58 retest on the one-minute footprint. How much lower did the sellers push price on each attempt?'
  },
  exhaustion: {
    url: 'https://atas.net/blog/nq-futures-order-flow-guide/#h-exhaustion',
    title: 'Buyers running out of steam on NQ',
    look: 'Compare buying at the first high with buying as price returns to it. Where does the second push lose participation?'
  },
  depth: {
    url: 'https://atas.net/blog/es-order-flow-trading/#h-depth-of-market-dom',
    title: 'Reading the ES order book',
    look: 'Find the resting bids and offers in Smart DOM. In the 300-contract example, what would distinguish a cancellation from an actual fill?'
  },
  iceberg: {
    url: 'https://bookmap.com/knowledgebase/docs/Addons-Stops-And-Icebergs-On-Chart-Indicator#icebergs-visual-appearance',
    title: 'Iceberg orders on the heatmap',
    look: 'Follow the dotted lines from T(7), T(1) and T(4) to the trade dots. What does E:32 tell you that those three trades alone cannot?'
  },
  sweepbook: {
    url: 'https://bookmap.com/knowledgebase/docs/KB-Indicators-Sweeps#what-is-the-sweeps-indicator-add-on',
    title: 'A sweep across multiple price levels',
    look: 'Compare the two arrows labeled “Sell levels were breached” with the arrow at the buy level. Which way did price move through each level?'
  }
}
