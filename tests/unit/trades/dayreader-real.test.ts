/**
 * The private acceptance test: his own write-up of one day, read with the trades the platform's
 * file holds and read alone. It runs only when DAY_REAL names the folder that holds the three
 * files (they are his own material and are never committed):
 *
 *   DAY_REAL=/path/to/folder npx vitest run tests/unit/trades/dayreader-real.test.ts
 *
 * Nothing of his stands in this file: every phrase and number checked comes from the folder.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readDay, type DayContext, type DayReading, type DayTrade } from '@shared/trades/dayreader'
import { parseClock } from '@shared/trades/time'

const dir = process.env.DAY_REAL ?? ''
const has = dir !== '' && ['day-narrative-1.txt', 'day-trades-1.json', 'day-expect-1.json'].every((name) => existsSync(join(dir, name)))

interface ExpectMade {
  direction: string | null
  contracts: number | null
  entry: number | null
  exit: number | null
  entryClock?: string
  exitClock?: string
  phrases: string[]
}
interface Expect {
  clock: number
  withKnown: { made: ExpectMade[]; pieces: Record<string, string[]>; lenient: string[] }
  alone: { made: Array<[string | null, number | null, number | null, number | null, string | null, string | null]> }
}

describe.runIf(has)('the day reader on his real write-up', () => {
  const load = (): { text: string; trades: DayTrade[]; context: DayContext; truth: Expect } => {
    const text = readFileSync(join(dir, 'day-narrative-1.txt'), 'utf8')
    const file = JSON.parse(readFileSync(join(dir, 'day-trades-1.json'), 'utf8')) as { day: string; zone: string; offsets: number[]; instrument: DayContext['instrument']; trades: DayTrade[] }
    const truth = JSON.parse(readFileSync(join(dir, 'day-expect-1.json'), 'utf8')) as Expect
    return { text, trades: file.trades, truth, context: { day: file.day, zone: file.zone, offsets: file.offsets, instrument: file.instrument, config: defaultJournalConfig() } }
  }
  /** Each character that is not white space lies in exactly one piece, and a piece's text is its spans as typed. */
  const whole = (text: string, reading: DayReading): void => {
    const count = new Array<number>(text.length).fill(0)
    for (const piece of reading.pieces) {
      expect(piece.text).toBe(piece.spans.map((span) => text.slice(span.start, span.end)).join(' '))
      for (const span of piece.spans) for (let i = span.start; i < span.end; i++) count[i]!++
    }
    for (let i = 0; i < text.length; i++) if (/\S/.test(text[i]!)) expect(count[i], `character ${i}`).toBe(1)
  }
  const clock = (value: string | null | undefined): number | null => (value ? parseClock(value) : null)

  it('with the known trades: every phrase on its trade, the missing trades made from the words', () => {
    const { text, trades, context, truth } = load()
    const reading = readDay(text, trades, context)
    whole(text, reading)
    expect(reading.clock).toBe(truth.clock)
    expect(reading.silent).toEqual([])
    const wrong: string[] = []
    const pieceOf = (to: (piece: DayReading['pieces'][number]) => boolean): string => reading.pieces.filter(to).map((piece) => piece.text).join(' ')
    for (const [id, phrases] of Object.entries(truth.withKnown.pieces)) {
      const own = pieceOf((piece) => piece.to.type === 'trade' && piece.to.id === id)
      for (const phrase of phrases) if (!own.includes(phrase)) wrong.push(`${id}: a phrase ${phrase.length} long is elsewhere`)
    }
    expect(reading.made).toHaveLength(truth.withKnown.made.length)
    truth.withKnown.made.forEach((want, index) => {
      const got = reading.made[index]!
      expect({ direction: got.direction, contracts: got.contracts, entry: got.entry, exit: got.exit }, `made ${index}`).toEqual({ direction: want.direction, contracts: want.contracts, entry: want.entry, exit: want.exit })
      if (want.entryClock) expect(got.entryMin, `made ${index} in`).toBe(clock(want.entryClock))
      if (want.exitClock) expect(got.exitMin, `made ${index} out`).toBe(clock(want.exitClock))
      const own = pieceOf((piece) => piece.to.type === 'new' && piece.to.index === index)
      for (const phrase of want.phrases) if (!own.includes(phrase)) wrong.push(`made ${index}: a phrase ${phrase.length} long is elsewhere`)
    })
    // A lenient phrase lies whole in one piece, of a trade (either neighbour).
    for (const phrase of truth.withKnown.lenient) {
      const holder = reading.pieces.filter((piece) => piece.text.includes(phrase))
      if (holder.length !== 1 || holder[0]!.to.type === 'day') wrong.push(`lenient: a phrase ${phrase.length} long is on the day or cut`)
    }
    expect(wrong).toEqual([])
    for (const piece of reading.pieces) expect(piece.sure, piece.to.type).toBe(true)
  })

  it('alone: every trade is made from the words, in order', () => {
    const { text, context, truth } = load()
    const reading = readDay(text, [], context)
    whole(text, reading)
    expect(reading.clock).toBeNull()
    expect(reading.made).toHaveLength(truth.alone.made.length)
    truth.alone.made.forEach(([direction, contracts, entry, exit, entryClock, exitClock], index) => {
      const got = reading.made[index]!
      expect([got.direction, got.entry, got.exit], `made ${index}`).toEqual([direction, entry, exit])
      // null in the truth: not said in the words.
      expect(got.contracts, `made ${index} size`).toBe(contracts)
      expect(got.entryMin, `made ${index} in`).toBe(clock(entryClock))
      expect(got.exitMin, `made ${index} out`).toBe(clock(exitClock))
    })
    expect(reading.pieces.filter((piece) => piece.to.type === 'day')).toEqual([])
  })
})
