/**
 * The setup by its short names: "the 5m gap" is the FVG of that chart, "swept pdh" is a sweep and the level it was of.
 * What Q counts by setup ("PDH sweep 4 times", "5m FVG twice") stands on these. All words are made up.
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFLUENCES } from '@shared/trades/reader/lexicon'
import { defaultContext, readEntry } from '@shared/trades/reader/read'
import { speller } from '../ask-made'

const NOW = Date.parse('2026-11-05T12:00:00-06:00')
const tagsOf = (text: string, confluences = DEFAULT_CONFLUENCES): string[] =>
  readEntry(text, { ...defaultContext(NOW, speller), confluences })
    .suggestions.filter(({ field }) => field === 'confluence')
    .map(({ value }) => {
      const { id, tf } = value as { id: string; tf: string | null }
      return tf ? `${id}@${tf}` : id
    })
    .sort()

describe('a gap on a chart is the FVG', () => {
  it.each([
    ['short off the 5m gap, stopped out', ['fvg@5m']],
    ['long from the 15 min gap at 9:05', ['fvg@15m']],
    ['took the long out of a 4h bullish gap', ['fvg@4h']],
    ['long off the inverse gap', ['ifvg']],
    ['short from the 1m inverted gap', ['ifvg@1m']],
    ['short off the 5m fvg gap', ['fvg@5m']]
  ])('%s', (text, tags) => expect(tagsOf(text)).toEqual(tags))

  it.each(['long, it wanted to fill the gap from friday', 'short after the gap up', 'long off the weekly gap', 'long, the daily gap held', 'left a 20 point gap and i went long'])('not without a chart of his: %s', (text) => expect(tagsOf(text).filter((tag) => /^i?fvg/.test(tag))).toEqual([]))

  it('not when his list has no FVG', () => expect(tagsOf('short off the 5m gap', DEFAULT_CONFLUENCES.filter(({ id }) => id !== 'fvg'))).toEqual([]))
})

describe('a sweep keeps its level', () => {
  it.each([
    ['swept pdh and i went short', ['pdh', 'sweep']],
    ['long after they took out the london low', ['session-hl', 'sweep']],
    ['the asia high got raided, short', ['session-hl', 'sweep']],
    ['ran the equal lows then long', ['eql', 'sweep']]
  ])('%s', (text, tags) => expect(tagsOf(text)).toEqual(tags))

  it('the level he got out at is neither', () => expect(tagsOf('long nq off the 5m fvg, out at +1.8r when it tagged the asia high')).toEqual(['fvg@5m']))
})
