/**
 * The chart reader: from a pasted TradingView screenshot to a fit (where every price and moment
 * lies in the picture), and from a fit to the boxes of the trades. Pure: no DOM, no canvas, no
 * Node; it runs in the window and in the tests alike.
 */
export { MIN_CONFIDENCE } from './types'
export type { ChartFit, ChartHints, ChartImage, ChartReading, ChartRefusal, FillPoint, TradeBox, TradeMark } from './types'
export { readChart } from './read'
export { DEFAULT_MIN_VIEW, OPEN_TRADE_BARS, OPEN_TRADE_PLOT_SHARE, barWidthOf, cleanFit, fitByHand, priceOf, tOf, tradeBoxes, viewOf, xOf, yOf } from './geometry'
