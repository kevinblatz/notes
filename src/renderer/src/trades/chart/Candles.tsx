/**
 * The candles under a drawn trade when no picture of his is there: drawn from the numbers the app
 * kept (shared/candles/picture.ts), so they are sharp at any zoom and in the theme's own inks. As on
 * his chart a light body went up and a dark one went down; green and red stay the trades'.
 *
 * Squeezed to under two pixels a candle they are joined into the next longer ones (5 minutes, then
 * 15); the corner under the prices says which these are. A small copy (a thumbnail, a tile) has no
 * scales.
 */
import { memo, useMemo } from 'react'
import { MINUTE_MS } from '@shared/bias/clock'
import { joined, stepOf, type CandlePicture } from '@shared/candles/picture'
import { barWidthOf, xOf, yOf, type ChartFit } from '@shared/trades/chart'
import { chartTime } from './words'

/** What a drawing takes in place of a picture of his. */
export interface CandleShot {
  id: string
  chart: ChartFit
  candles: CandlePicture['candles']
}

/** Minutes in a candle. */
const LENGTHS = [1, 5, 15, 30]
/** Screen pixels from one candle to the next, at least. */
const LEAST_CANDLE = 2
/** Hundredths of a point between two lines, and minutes between two times. */
const PRICE_STEPS = [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]
const TIME_STEPS = [5, 10, 15, 30, 60, 120, 240]
const FONT = 10

/** `u`: picture units in a screen pixel. */
export const Candles = memo(function Candles({ shot, u, bare }: { shot: CandleShot; u: number; bare: boolean }) {
  const { candles, chart: fit } = shot
  const { plot } = fit
  const bar = barWidthOf(fit)!
  const minutes = stepOf(LENGTHS, bar / u, LEAST_CANDLE)

  const paths = useMemo(() => {
    const half = (bar * minutes * 0.68) / 2
    const out = { up: { body: '', wick: '' }, down: { body: '', wick: '' } }
    const n = (value: number): string => value.toFixed(2)
    for (const candle of joined(candles, minutes)) {
      const x = xOf(fit, candle.t) + (bar * (minutes - 1)) / 2
      const to = out[candle.c >= candle.o ? 'up' : 'down']
      const top = yOf(fit, Math.max(candle.o, candle.c))
      const bottom = yOf(fit, Math.min(candle.o, candle.c))
      to.wick += `M${n(x)} ${n(yOf(fit, candle.h))}V${n(top)}M${n(x)} ${n(bottom)}V${n(yOf(fit, candle.l))}`
      to.body += `M${n(x - half)} ${n(top)}H${n(x + half)}V${n(bottom)}H${n(x - half)}Z`
    }
    return out
  }, [candles, fit, bar, minutes])

  const prices = useMemo(() => {
    const { p0, p1 } = fit.price
    const step = stepOf(PRICE_STEPS, (plot.y1 - plot.y0) / (p0 - p1) / u, 44)
    const out: number[] = []
    for (let price = Math.ceil(p1 / step) * step; price <= p0; price += step) out.push(price)
    // A label needs its own height inside the picture.
    return out.filter((price) => yOf(fit, price) > plot.y0 + FONT * u * 0.6 && yOf(fit, price) < plot.y1 - FONT * u * 0.6)
  }, [fit, plot, u])

  const times = useMemo(() => {
    const step = stepOf(TIME_STEPS, bar / u, 58)
    const out: Array<{ x: number; text: string }> = []
    const { t0, t1 } = fit.time
    const clock = t0 / MINUTE_MS + fit.offsetMin
    for (let t = t0 + (Math.ceil(clock / step) * step - clock) * MINUTE_MS; t <= t1; t += step * MINUTE_MS) out.push({ x: xOf(fit, t), text: chartTime(t, fit.offsetMin) })
    const room = FONT * u * 1.6
    return out.filter(({ x }) => x > plot.x0 + room && x < plot.x1 - room)
  }, [fit, plot, bar, u])

  const text = { fontSize: FONT * u }
  return (
    <g className="tc-candles" data-testid="chart-candles" data-minutes={minutes} data-count={candles.length} data-first={candles[0]?.t} data-last={candles[candles.length - 1]?.t}>
      {bare ? null : (
        <g className="tc-scales" aria-hidden="true">
          {prices.map((price) => (
            <g key={price}>
              <line x1={plot.x0} x2={plot.x1} y1={yOf(fit, price)} y2={yOf(fit, price)} />
              <text x={plot.x1 + 6 * u} y={yOf(fit, price)} dy="0.35em" style={text}>
                {price / 100}
              </text>
            </g>
          ))}
          {times.map(({ x, text: at }) => (
            <text key={at} className="is-time" x={x} y={plot.y1 + 15 * u} style={text}>
              {at}
            </text>
          ))}
          <text x={plot.x1 + 6 * u} y={plot.y1 + 15 * u} style={text}>
            {minutes}m
          </text>
        </g>
      )}
      {(['up', 'down'] as const).map((way) => (
        <g key={way} className={`tc-candle is-${way}`}>
          <path className="tc-wick" d={paths[way].wick} />
          <path className="tc-body" d={paths[way].body} />
        </g>
      ))}
    </g>
  )
})
