import { describe, expect, it } from 'vitest'
import { readDay, type DayReading } from '@shared/trades/dayreader'
import { parseClock } from '@shared/trades/time'
import { CORPUS, contextOf, expectWhole } from './dayreader-corpus'

const clock = (value: string | null): number | null => (value === null ? null : parseClock(value))

describe('the day reader on the corpus', () => {
  it('holds at least twelve days', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(12)
  })

  for (const day of CORPUS) {
    it(day.name, () => {
      const reading = readDay(day.text, day.trades, contextOf(day))
      expectWhole(day.text, reading)
      expect(reading.clock).toBe(day.clock)
      expect(reading.silent).toEqual(day.silent)
      const textOf = (match: (piece: DayReading['pieces'][number]) => boolean): string => reading.pieces.filter(match).map((piece) => piece.text).join('  ')
      const wrong: string[] = []
      for (const [id, phrases] of Object.entries(day.pieces)) {
        const own = textOf((piece) => piece.to.type === 'trade' && piece.to.id === id)
        for (const phrase of phrases) if (!own.includes(phrase)) wrong.push(`${id} lacks «${phrase}»`)
      }
      const got = reading.made.map((made) => [made.direction, made.contracts, made.entry, made.exit, made.entryMin, made.exitMin])
      expect(got).toEqual(day.made.map(([direction, contracts, entry, exit, timeIn, timeOut]) => [direction, contracts, entry, exit, clock(timeIn), clock(timeOut)]))
      reading.made.forEach((made, index) => expect(made.index).toBe(index))
      ;(day.madePhrases ?? []).forEach((phrases, index) => {
        const own = textOf((piece) => piece.to.type === 'new' && piece.to.index === index)
        for (const phrase of phrases) if (!own.includes(phrase)) wrong.push(`made ${index} lacks «${phrase}»`)
      })
      ;(day.madeOutcome ?? []).forEach((outcome, index) => expect(reading.made[index]!.outcome, `made ${index}`).toBe(outcome))
      if (day.madeMarket) expect(reading.made.map((made) => (made.market === null ? null : `${made.market.key}${made.market.from === 'words' ? '' : '?'}`))).toEqual(day.madeMarket)
      // Several trades told as one only where the day says so.
      expect(reading.made.map((made) => made.group && [made.group.count, made.group.winners, made.group.losers, made.group.from, made.group.to])).toEqual(
        (day.madeGroup ?? day.made.map(() => null)).map((group) => group && [group[0], group[1], group[2], clock(group[3]), clock(group[4])])
      )
      const forDay = textOf((piece) => piece.to.type === 'day')
      for (const phrase of day.day_) if (!forDay.includes(phrase)) wrong.push(`the day lacks «${phrase}»`)
      if (day.day_.length === 0 && forDay !== '') wrong.push(`on the day: «${forDay}»`)
      expect(reading.passed.map((pass) => [pass.side, pass.price])).toEqual((day.passed ?? []).map(([side, price]) => [side, price]))
      ;(day.passed ?? []).forEach(([, , phrase], index) => {
        const own = textOf((piece) => piece.to.type === 'passed' && piece.to.index === index)
        if (!own.includes(phrase)) wrong.push(`passed ${index} lacks «${phrase}»`)
      })
      expect(wrong).toEqual([])
      // Each made trade has its piece, each trade piece a known trade.
      const ids = new Set(day.trades.map((trade) => trade.id))
      for (const piece of reading.pieces) {
        if (piece.to.type === 'trade') expect(ids.has(piece.to.id)).toBe(true)
        if (piece.to.type === 'new') expect(reading.made[piece.to.index]).toBeDefined()
      }
      const unsure = reading.pieces.filter((piece) => !piece.sure).map((piece) => (piece.to.type === 'trade' ? piece.to.id : piece.to.type))
      expect(unsure).toEqual(day.unsure ?? [])
    })
  }

  it('reads the same text the same way twice', () => {
    for (const day of CORPUS) expect(readDay(day.text, day.trades, contextOf(day))).toEqual(readDay(day.text, day.trades, contextOf(day)))
  })
})
