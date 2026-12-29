/**
 * Made-up one-minute candles for the tests of the kept days: a walk in whole ticks from a seeded
 * generator. No real price is in here, and no figure says anything about a market.
 */
import { MINUTE_MS } from '@shared/bias/clock'
import { hoursOf, type Candle } from '@shared/candles/day'

const TICK = 25

function dice(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const numberOf = (text: string): number => [...text].reduce((sum, letter) => Math.imul(sum, 31) + letter.charCodeAt(0), 7)

export interface Made {
  /** Where the day opens, in points. */
  at?: number
  /** Minutes the feed left out, as moments. */
  without?: (t: number) => boolean
}

const whole = new Map<string, readonly Candle[]>()

/** One trading day, 5:00 PM to where it stops. The same day and price give the same candles. */
export function madeDay(day: string, { at = 7000, without }: Made = {}): Candle[] {
  const key = `${day}|${at}`
  const candles = whole.get(key) ?? walk(day, at)
  whole.set(key, candles)
  return without ? candles.filter((candle) => !without(candle.t)) : [...candles]
}

function walk(day: string, at: number): Candle[] {
  const { open, stop } = hoursOf(day)!
  const roll = dice(numberOf(`${day}|${at}`))
  const candles: Candle[] = []
  let price = Math.round(at * 4) * TICK
  for (let t = open; t < stop; t += MINUTE_MS) {
    // Quiet through the night, busier from 8:30 on, as a day is.
    const size = t >= stop - 450 * MINUTE_MS ? 9 : 3
    const step = (): number => Math.round((roll() + roll() + roll() - 1.5) * size) * TICK
    const o = price + (roll() < 0.2 ? TICK : 0)
    const c = o + step()
    const h = Math.max(o, c) + Math.floor(roll() * size * 0.6) * TICK
    const l = Math.min(o, c) - Math.floor(roll() * size * 0.6) * TICK
    candles.push({ t, o, h, l, c })
    price = c
  }
  return candles
}

/** The chart feed's answer with these candles. */
export function chartAnswer(candles: readonly Candle[]): string {
  const points = (pick: (candle: Candle) => number): number[] => candles.map((candle) => pick(candle) / 100)
  return JSON.stringify({
    chart: {
      result: [
        {
          meta: { symbol: 'MADE-UP' },
          timestamp: candles.map((candle) => candle.t / 1000),
          indicators: { quote: [{ open: points((item) => item.o), high: points((item) => item.h), low: points((item) => item.l), close: points((item) => item.c), volume: candles.map(() => 1) }] }
        }
      ],
      error: null
    }
  })
}

/** What the feed says of a name it does not know. */
export const NO_SUCH_NAME = JSON.stringify({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } })
