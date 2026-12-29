const tpo = 'https://www.tradingview.com/support/solutions/43000713306-time-price-opportunity-tpo-indicator/'
const profiles = 'https://www.jumpstarttrading.com/volume-profile/'

export const linksAuction: Record<string, { url: string; title: string; look: string }> = {
  rotation: {
    url: 'https://www.marketcalls.in/market-profile/what-traders-really-need-to-understand-about-trend-days-using-market-profile.html',
    title: 'Marketcalls · One-timeframing up and down',
    look: 'Find the two red arrows. Trace the lows of successive columns on the left, then the highs on the right. Where does the sequence break?'
  },
  amt: {
    url: profiles + '#:~:text=Low%20Volume%20Node%20Breakouts',
    title: 'Jumpstart Trading · E-mini S&P 500 auction',
    look: 'In the low-volume breakout chart, follow the move through the upper orange band. Where does the next cluster of volume form?'
  },
  acceptance: {
    url: tpo + '#What-is-the-TPO-indicator',
    title: 'TradingView · Bitcoin time at price',
    look: 'On the first Bitcoin chart, compare the short rows above VAH with the long black row at POC. Which prices kept attracting trade across more time blocks?'
  },
  participants: {
    url: profiles + '#:~:text=High%20Volume%20Node%20Retracements',
    title: 'Jumpstart Trading · A return to the green zone',
    look: 'Compare the two retracement charts linked by the green zone. Did price keep pushing lower or move back up? What can the chart tell you about who bought?'
  },
  inventory: {
    url: 'https://www.sierrachart.com/index.php?page=doc/StudiesReference/TimePriceOpportunityCharts.html#SeparateColorsForDayEveningProfiles',
    title: 'Sierra Chart · Day and evening E-mini profiles',
    look: 'Compare the orange Dec 1 evening profile with the preceding green session’s close marker. Did more time blocks print above or below that close?'
  },
  initial: {
    url: tpo + '#Normal-day-distribution',
    title: 'TradingView · Apple’s opening range',
    look: 'On Apple’s 30-minute chart, find the highest and lowest A and B blocks together. How far do later letters extend beyond that first hour?'
  },
  days: {
    url: tpo + '#Trend-day-distribution',
    title: 'TradingView · Meta and Nvidia day types',
    look: 'Compare Meta’s trend day with Nvidia’s neutral day below it. Check which side of the opening range broke and where each example finished.'
  },
  sample: {
    url: 'https://www.tradezella.com/blog/trading-expectancy',
    title: 'TradeZella · Three setups compared',
    look: 'Compare Breakout Entry and Gap and Go in the setup table. Both win less than half the time. Which has larger wins relative to losses? Check the sample sizes before drawing conclusions.'
  },
  risk: {
    url: 'https://www.tradingview.com/support/solutions/43000475660-how-to-use-long-and-short-position-drawing-tools/',
    title: 'TradingView · Planned risk versus open profit',
    look: 'In the numbered long-position chart, compare the 6.40 stop distance with the open profit of 3.85. Which number fixed the original risk, and which can still change?'
  },
  review: {
    url: 'https://www.tradezella.com/blog/weekly-trade-review-process',
    title: 'TradeZella · Weekly mistakes report',
    look: 'On the mistakes report, compare “overtrade” with “early exit.” Which tag appears more often? Which cost more in total?'
  }
}
