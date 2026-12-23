/**
 * What he only means to do is no trade: a plan for tomorrow, his levels, "if we open above ...".
 * The words stay with the day, whole, and a trade he did take beside them is still read. Invented lines.
 */
import { describe, expect, it } from 'vitest'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readDay, type DayContext, type DayTrade } from '@shared/trades/dayreader'

const config = defaultJournalConfig()
config.profile.timeZone = 'America/Chicago'
const context: DayContext = { day: '2026-11-19', zone: 'America/Chicago', offsets: [-360], instrument: 'MES', config }
const read = (text: string, trades: DayTrade[] = []) => readDay(text, trades, context)
const made = (text: string): unknown[] => read(text).made.map((one) => [one.direction, one.entry, one.exit])

describe('what he only means to do', () => {
  it('a plan for a day to come makes no trade, on one line or as a list', () => {
    for (const text of [
      'levels for tomorrow: 6953 short, 6941.50 long, 6926 long',
      'levels for tomorrow:\n6953 short\n6941.50 long\n6926 long',
      'plan for tomorrow: short 6953 to 6941, long 6926 to 6938',
      'plan for tomorrow: short 6953 to 6941. long 6926 to 6938',
      'tmrw: short 6953 target 6941, long 6926 target 6938',
      'watching for next week: 6953 short, 6941.50 long',
      'tomorrow looking at shorts from 6953, longs from 6926',
      'want shorts from 6953 to 6941 tomorrow, longs 6926',
      'ideas for tomorrow - short 6953 to 6941, long 6926'
    ]) expect(made(text), text).toEqual([])
  })

  it('nor do his levels or the plan of the day, under their heading', () => {
    for (const text of [
      'key levels: 6953 short, 6941.50 long',
      'my homework: short 6953, long 6926',
      'game plan: short 6953 to 6941, long 6926 to 6938',
      'watchlist:\n- short 6953\n- long 6926'
    ]) expect(made(text), text).toEqual([])
  })

  it('nor does "if we open above ...", with the other side of it in the next sentence', () => {
    expect(made('if we open above 6953 long to 6967. below 6941 short to 6923')).toEqual([])
  })

  it('a trade he took beside the plan is read, and only that', () => {
    expect(made('premarket plan: short 6953 to 6941, long 6926 to 6938. took one, short 6952.50 to 6943')).toEqual([['short', 695250, 694300]])
    expect(made('levels i had: 6953, 6941, 6926. shorted the first one 6952.50 out 6943')).toEqual([['short', 695250, 694300]])
    expect(made('levels for today:\n6953 short\n6926 long\n\n9:12 short 6952.50 to 6943')).toEqual([['short', 695250, 694300]])
    expect(made('9:12 short 6952.50 to 6943. levels for tomorrow: 6936 long, 6960 short')).toEqual([['short', 695250, 694300]])
    expect(made('levels for tomorrow: 6936 long, 6960 short\ntoday: 9:12 short 6952.50 to 6943')).toEqual([['short', 695250, 694300]])
  })

  it('a trade told right after such a word is still his', () => {
    for (const text of [
      'the plan paid, short 6952.50 out 6943',
      'stuck to the plan: short 6952.50 at 9:12, out 6943',
      'short 6952.50 to 6943, same again tomorrow',
      'off tomorrow, today: short 6952.50 to 6943',
      'my levels were good: shorted 6952.50, covered 6943',
      'if it was not for the news id have held, short 6952.50 out 6943',
      'no trading tomorrow. short 6952.50 to 6943'
    ]) expect(made(text), text).toEqual([['short', 695250, 694300]])
  })

  it('a plan that names a trade of the file stays beside that trade', () => {
    const at = Date.parse('2026-11-19T15:12:00Z')
    const trade: DayTrade = { id: 'a', tIn: at, tOut: at + 600_000, direction: 'short', contracts: 2, entry: 695_250, exit: 694_300, outcome: 'win', hasWords: false }
    const reading = read('key levels: 6952.50 short, 6931 long', [trade])
    expect(reading.made).toEqual([])
    expect(reading.pieces.map((piece) => piece.to)).toEqual([{ type: 'trade', id: 'a' }, { type: 'day' }])
  })

  it('every word of it is kept, as he typed it', () => {
    const text = 'levels for tomorrow:\n6953 short\n6941.50 long\n\n9:12 short 6952.50 to 6943'
    expect(read(text).pieces.map((piece) => piece.text).join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''))
  })

  it('words of a plan added after a trade change nothing of it', () => {
    const trade = '9:12 short 6952.50 to 6943.'
    for (const plan of ['levels for tomorrow: 6936 long, 6960 short', 'plan for tomorrow: long 6936 to 6950', 'tmrw: long 6936 target 6950']) expect(read(`${trade} ${plan}`).made, plan).toEqual(read(trade).made)
  })
})
