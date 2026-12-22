/**
 * A day of candles as a few thousand bytes. Each candle is written as its distance from the one
 * before, in ticks where every price of the day is a whole tick: the minutes since it, then the open
 * from the last close, the close from the open, and how far the wicks reach past the body. Those are
 * small numbers, so nearly every one takes a single byte. A minute the feed left out is a larger step
 * in the first number: a hole stays a hole.
 *
 * Read back it is the same to the hundredth. Anything that does not read back whole gives null: a
 * damaged day is no day, never a wrong one.
 */
import { MINUTE_MS } from '../bias/clock'
import type { Candle } from './day'

/** One contract's candles of a day, as they cross to the window. */
export interface PackedCandles {
  /** The feed's own name of the contract (contract.ts). */
  symbol: string
  bytes: Uint8Array
}

const VERSION = 1
const TICK = 25
/** Far past any real day, so that damaged bytes cannot ask for an endless list. */
const MOST = 2000
const MOST_BYTES = MOST * 5 * 6

function write(out: number[], value: number): void {
  let left = value
  while (left >= 128) {
    out.push((left % 128) + 128)
    left = Math.floor(left / 128)
  }
  out.push(left)
}

/** A signed step as a whole number: 0, -1, 1, -2, 2 become 0, 1, 2, 3, 4. */
const folded = (value: number): number => (value >= 0 ? value * 2 : -value * 2 - 1)
const unfolded = (value: number): number => (value % 2 === 0 ? value / 2 : -(value + 1) / 2)

export function packCandles(candles: readonly Candle[]): Uint8Array {
  const unit = candles.every((item) => [item.o, item.h, item.l, item.c].every((price) => price % TICK === 0)) ? TICK : 1
  const out: number[] = [VERSION]
  write(out, unit)
  write(out, candles.length)
  let minute = 0
  let close = 0
  for (const { t, o, h, l, c } of candles) {
    write(out, t / MINUTE_MS - minute)
    write(out, folded((o - close) / unit))
    write(out, folded((c - o) / unit))
    write(out, (h - Math.max(o, c)) / unit)
    write(out, (Math.min(o, c) - l) / unit)
    minute = t / MINUTE_MS
    close = c
  }
  return Uint8Array.from(out)
}

export function unpackCandles(bytes: Uint8Array): Candle[] | null {
  if (bytes.length > MOST_BYTES || bytes[0] !== VERSION) return null
  let at = 1
  const read = (): number => {
    let value = 0
    for (let scale = 1; at < bytes.length; scale *= 128) {
      const byte = bytes[at++]!
      value += (byte % 128) * scale
      if (byte < 128) return Number.isSafeInteger(value) ? value : Number.NaN
    }
    return Number.NaN
  }
  const unit = read()
  const count = read()
  if (!(unit === TICK || unit === 1) || !(count <= MOST)) return null
  const candles: Candle[] = []
  let minute = 0
  let close = 0
  for (let index = 0; index < count; index++) {
    const step = read()
    const o = close + unfolded(read()) * unit
    const c = o + unfolded(read()) * unit
    const h = Math.max(o, c) + read() * unit
    const l = Math.min(o, c) - read() * unit
    if (!(step > 0) || !Number.isFinite(h) || !(l > 0)) return null
    minute += step
    close = c
    candles.push({ t: minute * MINUTE_MS, o, h, l, c })
  }
  return at === bytes.length ? candles : null
}
