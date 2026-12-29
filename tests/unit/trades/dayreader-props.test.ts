import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readDay, type DayContext, type DayTrade } from '@shared/trades/dayreader'
import { CHICAGO, CORPUS, contextOf, expectWhole, known } from './dayreader-corpus'
import { seededRandom } from './fixtures'
import { speller } from './harness'
import { within } from '../pace'

const context: DayContext = { day: '2026-11-17', zone: CHICAGO, offsets: [-360, -300, 0], instrument: 'MES', config: defaultJournalConfig() }

describe('the day reader: what always holds', () => {
  it('reads nothing from nothing', () => {
    for (const text of ['', '   ', '\n\n', '\t']) {
      const reading = readDay(text, [], context)
      expect(reading).toEqual({ pieces: [], made: [], passed: [], clock: null, silent: [] })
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

  it('what came of a trade stays with it, also behind a “then”, where the next one is told on a line or in a sentence of its own', () => {
    for (const [one, two] of [
      ['took the short at 9:05, then stopped', '\ntook the long at 9:40'],
      ['shorted at 9:05 then got stopped', '\nlonged at 9:40'],
      ['short 6915 at 9:05, up 10 then be', '\n\nlong 6900 at 9:40, tp'],
      ['took the short at 9:05, then took profit.', ' took the long at 9:40']
    ] as const) {
      const reading = readDay(one + two, [], context)
      expectWhole(one + two, reading)
      expect(reading.pieces.map((piece) => piece.text.trim()), one).toEqual([one, two.trim()])
    }
    // On one line without an end between, "then" opens the next: his long, and how it ended.
    expect(readDay('took the short at 9:05 then took the long at 9:40 and got stopped', [], context).pieces.map((piece) => piece.text.trim())).toEqual(['took the short at 9:05', 'then took the long at 9:40 and got stopped'])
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
    // Every day of the corpus, seventy-two times over: slow on a machine with other work.
  }, 60_000)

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

  it('a trade added at the end changes none before it', () => {
    for (const day of CORPUS) {
      const before = readDay(day.text, day.trades, contextOf(day))
      // A tally or a list is of the trades it counts: one more trade told after it is told by itself.
      const price = before.made.find((made) => made.entry !== null)?.entry ?? day.trades[0]?.entry ?? (day.instrument === 'MNQ' ? 2_540_000 : 693_000)
      const at = price / 100 + 7.25
      const text = `${day.text.replace(/[\s,.]+$/, '')}.\nthen at 2:31 long 4 at ${at.toFixed(2)}, out ${(at + 3).toFixed(2)}`
      const after = readDay(text, day.trades, contextOf(day))
      expectWhole(text, after)
      const last = after.made.at(-1)
      expect([last?.direction, last?.contracts, last?.entry, last?.exit], day.name).toEqual(['long', 4, Math.round(at * 100), Math.round(at * 100) + 300])
      expect(after.made.slice(0, -1), day.name).toEqual(before.made)
    }
  })

  it('the same day as rows, as sentences and in one breath gives the same trades', () => {
    const random = seededRandom(20261130)
    const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!
    for (let round = 0; round < 200; round++) {
      const nasdaq = random() < 0.4
      const base = nasdaq ? 25_300 + Math.floor(random() * 300) : 6_900 + Math.floor(random() * 90)
      let minute = 8 * 60 + 31 + Math.floor(random() * 10)
      const trades = Array.from({ length: 1 + Math.floor(random() * 5) }, () => {
        const side = pick(['long', 'short'] as const)
        const entry = base + Math.floor(random() * 80) / 4
        // Never where he got in: a way out at the In is a price said twice.
        const exit = entry + (pick([-1, 1]) * (3 + Math.floor(random() * 40))) / 4
        minute += 4 + Math.floor(random() * 25)
        return { side, entry, exit, minute }
      })
      const colon = (min: number): string => `${Math.floor(min / 60) > 12 ? Math.floor(min / 60) - 12 : Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`
      const bare = (min: number): string => colon(min).replace(':', '')
      const letter = { long: 'L', short: 's' }
      const tellings: Record<string, string> = {
        rows: trades.map((t) => `${colon(t.minute)} ${letter[t.side]} ${t.entry} > ${t.exit}`).join('\n'),
        numbered: trades.map((t, i) => `${i + 1}) ${bare(t.minute)} ${t.side} ${t.entry} - ${t.exit}`).join('\n'),
        sentences: trades.map((t) => `${t.side === 'long' ? 'Longed' : 'Shorted'} ${t.entry} at ${colon(t.minute)}, out ${t.exit}.`).join(' '),
        breath: trades.map((t) => `${bare(t.minute)} ${t.side} ${t.entry} out ${t.exit}`).join(' then '),
        commas: trades.map((t) => `${colon(t.minute)} ${t.side} ${t.entry} to ${t.exit}`).join(', ')
      }
      const wanted = trades.map((t) => [t.side, Math.round(t.entry * 100), Math.round(t.exit * 100), t.minute, nasdaq ? 'MNQ' : 'MES'])
      for (const [how, text] of Object.entries(tellings)) {
        const reading = readDay(text, [], context)
        expectWhole(text, reading)
        expect(reading.made.map((made) => [made.direction, made.entry, made.exit, made.entryMin, made.market?.key]), `${how}: ${text}`).toEqual(wanted)
      }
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
    expect(times[Math.floor(times.length / 2)]!).toBeLessThan(within(20))
  })
})
