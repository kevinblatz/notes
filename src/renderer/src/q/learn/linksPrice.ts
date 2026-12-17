// Public examples. A page can change after verification, so each cue names the chart to find.
export const linksPrice: Record<string, { url: string; title: string; look: string }> = {
  opening: {
    url: 'https://www.tradingsim.com/blog/opening-range#Strategy_2_-_Chart_Pattern_Gap_Pullback_Buy',
    title: 'TradingSim · Three ways to trade the opening range',
    look: 'Compare the Citigroup pullback in Strategy 2 with Boeing in Strategy 3. Which opening gap held its direction, and where did the other reverse?'
  },
  relative: {
    url: 'https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/relative-volume-rvol#relative_volume_-_time_of_day_rvol-tod',
    title: 'StockCharts · Relative volume by time of day',
    look: 'Find the RVOL-TOD chart. For a five-minute bar at 9:30, explain why comparing earlier 9:30 bars changes what counts as unusually heavy trading.'
  },
  internals: {
    url: 'https://chartschool.stockcharts.com/table-of-contents/market-indicators/advance-decline-line#bearish_divergence',
    title: 'StockCharts · The advance-decline line',
    look: 'On Chart 3, trace the NYSE Composite highs in July and October 2007. Did the advance-decline line make the same highs?'
  },
  intraday: {
    url: 'https://www.tradingsetupsreview.com/15-minute-opening-range-scalp-trade/#trading-examples---opening-range-scalp-trade',
    title: 'Trading Setups Review · The 15-minute opening range',
    look: 'Compare the two one-minute E-mini S&P charts. Mark the first 15 minutes, then see how far price traveled in the minute after each break.'
  },
  patterns: {
    url: 'https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-patterns/double-top-reversal',
    title: 'StockCharts · Double top reversal',
    look: 'Find Ford’s five-month double top. Mark the low between the peaks, then follow the June break and the rebound toward $32. When did the pattern first qualify?'
  },
  higher: {
    url: 'https://www.tradingsetupsreview.com/swing-trading-multiple-time-frames/#example-1-triangle-bullish-breakout',
    title: 'Trading Setups Review · Multiple time frames',
    look: 'In Example 1, compare Red Hat’s two daily pullbacks with the slope of the weekly average. Then see how the weekly bars warned against the ICE short in Example 2.'
  },
  expansion: {
    url: 'https://chartschool.stockcharts.com/table-of-contents/trading-strategies-and-models/trading-strategies/bollinger-band-squeeze#trading_signals',
    title: 'StockCharts · Bollinger Band squeeze',
    look: 'Find the Starbucks chart. Compare the early lower-band breaks that held above March support with the July move that broke both the band and support.'
  },
  vwap: {
    url: 'https://www.tradingsetupsreview.com/first-guide-trading-volume-weighted-average-price-vwap/#trending-session-chart-example',
    title: 'Trading Setups Review · Reading VWAP through a session',
    look: 'Compare the trending and ranging chart examples. Follow the slope of VWAP, then count how often price crossed back through it in each session.'
  },
  wyckoff: {
    url: 'https://chartschool.stockcharts.com/table-of-contents/market-analysis/wyckoff-analysis-articles/the-wyckoff-method-a-tutorial#accumulationwyckoff_phases',
    title: 'StockCharts · Springs and upthrusts in the Wyckoff method',
    look: 'Compare the spring below support with the upthrust above resistance in Phase C. Then inspect Apple’s buying-tests chart. Which lows recovered, and what did volume do?'
  }
}
