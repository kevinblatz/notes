import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readDay, type DayContext, type DayTrade } from '@shared/trades/dayreader'
import { CHICAGO, CORPUS, contextOf, expectWhole, known } from './dayreader-corpus'
import { seededRandom } from './fixtures'
import { speller } from './harness'

const context: DayContext = { day: '2026-11-17', zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', config: defaultJournalConfig() }

describe('the day reader: what always holds', () => {
  it('reads nothing from nothing', () => {
    for (const text of ['', '   ', '\n\n', '\t']) {
      const reading = readDay(text, [], context)
      expect(reading).toEqual({ pieces: [], made: [], clock: null, silent: [] })
    }
    const trade = known('x', context.day, -360, '9:00', '9:05', 'long', 2, 6800, 6805)
    expect(readDay('', [trade], context).silent).toEqual(['x'])
  })

  it('puts words with no trade in them on the day', () => {
    for (const text of ['honestly idk whats wrong with me today', 'slept bad. no trades, market was dead. will try again tomorrow', '...', '?!', 'ok']) {
      for (const trades of [[], [known('x', context.day, -360, '9:00', '9:05', 'long', 2, 6800, 6805)]]) {
        const reading = readDay(text, trades, context)
        expectWhole(text, reading)
        expect(reading.made).toEqual([])
        expect(reading.pieces.every((piece) => piece.to.type === 'day')).toBe(true)
        expect(reading.silent).toEqual(trades.map((trade) => trade.id))
      }
    }
  })

  it('loses nothing and doubles nothing, whatever is cut out of or glued onto a write-up', () => {
    const random = seededRandom(20261201)
    for (const day of CORPUS) {
      for (let round = 0; round < 12; round++) {
        const from = Math.floor(random() * day.text.length)
        const to = from + Math.floor(random() * (day.text.length - from))
        const other = CORPUS[Math.floor(random() * CORPUS.length)]!
        for (const text of [day.text.slice(from, to), day.text.slice(0, from) + day.text.slice(to), `${day.text.slice(0, to)} ${other.text.slice(from % other.text.length)}`, day.text.toUpperCase(), day.text.replace(/\. /g, '.'), day.text.replace(/[.,]/g, '')]) {
          for (const trades of [day.trades, []]) {
            const reading = readDay(text, trades, contextOf(day))
            expectWhole(text, reading)
            noDuplicates(reading.made, trades)
          }
        }
      }
    }
  })

  /** A trade made from words is never one the journal already has. */
  function noDuplicates(made: ReturnType<typeof readDay>['made'], trades: readonly DayTrade[]): void {
    for (const trade of made) {
      if (trade.entry === null || trade.exit === null) continue
      expect(trades.some((other) => other.entry === trade.entry && other.exit === trade.exit && (trade.direction === null || other.direction === trade.direction))).toBe(false)
    }
  }

  it('makes no trade the journal already has, also when the clock of the words is unknown', () => {
    for (const day of CORPUS) {
      if (day.trades.length === 0) continue
      const reading = readDay(day.text, day.trades, { ...contextOf(day), offsets: [] })
      expectWhole(day.text, reading)
      expect(reading.clock).toBeNull()
      noDuplicates(reading.made, day.trades)
    }
  })

  it('reads the same with the corrector loaded', () => {
    for (const day of CORPUS) {
      const reading = readDay(day.text, day.trades, { ...contextOf(day), speller })
      expect(reading.made).toEqual(readDay(day.text, day.trades, contextOf(day)).made)
    }
  })

  it('does not throw on 20,000 characters, and stays whole', () => {
    const long = Array.from({ length: 200 }, (_, index) => CORPUS[index % CORPUS.length]!.text).join(' ').slice(0, 20_000)
    expect(long.length).toBe(20_000)
    const reading = readDay(long, CORPUS[0]!.trades, contextOf(CORPUS[0]!))
    expectWhole(long, reading)
    const junk = 'x'.repeat(5000) + ' 6905 '.repeat(1500) + '.,;:!?'.repeat(1000)
    expectWhole(junk, readDay(junk, CORPUS[0]!.trades, contextOf(CORPUS[0]!)))
  })

  it('reads 2,000 characters against 15 trades in under 20 ms', () => {
    const day = CORPUS[0]!
    const trades: DayTrade[] = [...day.trades]
    for (let index = 0; trades.length < 15; index++) trades.push(known(`extra${index}`, day.day, -360, `10:${10 + index * 3}`, `10:${12 + index * 3}`, index % 2 ? 'long' : 'short', 4, 6900 + index * 2.25, 6903 + index * 2.25))
    const text = `${day.text} ${CORPUS[2]!.text} ${CORPUS[5]!.text} ${CORPUS[3]!.text} ${CORPUS[10]!.text} ${CORPUS[8]!.text}`.slice(0, 2000)
    expect(text.length).toBe(2000)
    readDay(text, trades, contextOf(day))
    const times: number[] = []
    for (let round = 0; round < 15; round++) {
      const started = performance.now()
      readDay(text, trades, contextOf(day))
      times.push(performance.now() - started)
    }
    times.sort((a, b) => a - b)
    expect(times[Math.floor(times.length / 2)]!).toBeLessThan(20)
  })
})
