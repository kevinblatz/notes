/**
 * "Long at 9:40 and short at 10:20, both hit tp" ends the first trade by words that stand with the second. When the first one's
 * own words are put right later and tell another end, the old one goes with them. Words that say nothing of the end take nothing back.
 */
import { describe, expect, it } from 'vitest'
import { dayContextFor, planDay, readDay } from '@shared/trades/dayreader'
import { defaultJournalConfig } from '@shared/trades/defaults'
import { readInto } from '@shared/trades/reader/apply'
import { readerContext } from '@shared/trades/reader/context'
import type { Direction, EntryData } from '@shared/trades/types'
import { speller } from '../ask-made'

const config = defaultJournalConfig('America/Chicago')
const now = Date.parse('2026-11-05T15:10:00-06:00')

/** What the day's box makes of these words, one entry a trade. */
function made(text: string): EntryData[] {
  let n = 0
  const context = { ...dayContextFor('2026-11-05', [], config, { computerZone: 'America/Chicago' }), speller }
  return planDay(readDay(text, [], context), text, { entries: [], dayRecord: null, config, context }, { now, newId: () => `n${++n}`, speller }).create.filter((one) => one.kind === 'trade')
}
const ofSide = (text: string, side: Direction): EntryData => made(text).find((one) => one.direction === side)!
/** The same entry with other words in it, read as Enter reads them. */
const reworded = (data: EntryData, words: string): EntryData => readInto({ ...data, rawText: words }, readerContext(config, [], now, speller), config).data

describe('an end told with another trade, put right later', () => {
  const both = 'long at 9:40 and short at 10:20, both hit tp'

  it('is told of both first', () => {
    expect(made(both).map((one) => [one.direction, one.outcome])).toEqual([['long', 'win'], ['short', 'win']])
  })

  it.each(['stopped', '-6', 'lost 6', 'be'])('goes when its own words say "%s"', (end) => {
    expect(reworded(ofSide(both, 'long'), `long at 9:40, ${end}`).outcome).toBeNull()
    expect(reworded(ofSide(both, 'short'), `short at 10:20, ${end}`).outcome).toBeNull()
  })

  it.each([['stopped out', 'loss'], ['loss', 'loss'], ['hit tp', 'win']])('gives way to "%s"', (end, outcome) => {
    expect(reworded(ofSide(both, 'long'), `long at 9:40, ${end}`).outcome).toBe(outcome)
  })

  it.each(['long at 9:40', 'long at 9:40, felt good', 'long at 9:40 off pdl', 'long at 9:40, +4'])('stays with "%s"', (words) => {
    expect(reworded(ofSide(both, 'long'), words).outcome).toBe('win')
  })

  it('stays where the words of both sound otherwise from the start', () => {
    const first = ofSide('9:40 long and 10:20 short. stopped on the first, tp on the second', 'short')
    expect(first.outcome).toBe('win')
    expect(reworded(first, first.rawText).outcome).toBe('win')
  })
})

describe('so much on the first, so much on the second', () => {
  it.each([
    '9:40 long off pdl and 10:20 short off pdh, +8 on the first, -4 on the second',
    '9:40 long and 10:20 short, made 8 on the first, lost 4 on the second'
  ])('each keeps its own figure: %s', (text) => {
    const [first, second] = made(text)
    expect([first!.outcome, second!.outcome]).toEqual(['win', 'loss'])
    expect(second!.rawText).toMatch(/4 on the second$/)
    expect(first!.rawText).not.toMatch(/-4|lost 4/)
  })
})
