/**
 * The market-read recogniser (shared/marketRead.ts): made-up sentences, each with every key it
 * gives and whether he saw it or expects it. What the owner asked Q to recognise is here, in other
 * words (a range, a 4-hour candle trading into it and closing over the 0.79, a triple top, a 4H
 * FVG, a close over the OTE, and a two-way expectation: up, or a sweep of the internal liquidity
 * and lower), with the hypotheticals a trade reader would take for facts, and notes that read
 * nothing.
 */
import { describe, expect, it } from 'vitest'
import { featureWeight, labelOf, overlap, readMarket, sameFeature, type Feature } from '@shared/marketRead'
import { S, TABLE, type Modes } from './marketRead-lines'

const modesOf = (text: string): Modes | null => {
  const read = readMarket(text)
  return read ? Object.fromEntries(read.features.map((f) => [f.key, f.mode])) : null
}

describe('readMarket: what a read names, seen or expected', () => {
  it('has a table of at least forty made-up sentences', () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(40)
  })

  it.each(TABLE)('%s', (text, expected) => {
    expect(modesOf(text)).toEqual(expected)
  })

  it('reads a word without its last g as the word it is', () => {
    const own = [
      'sweeping the overnight low then closing back above the 0.79', 'waiting for the 4h fvg to hold, expecting a pump', 'price kept dropping into the 15m fvg and rejecting it',
      'looking for it to keep pushing higher off the 15m fvg', 'they are raiding the asia high before dumping', 'the 4h candle is wicking into the range', 'nothing in the way, hoping it keeps running to the pdh'
    ]
    for (const text of own) expect(modesOf(text), text).not.toBeNull()
    const table = [...TABLE.filter(([text]) => /[a-z]{2}ing\b/.test(text)), ...own.map((text) => [text, modesOf(text)] as const)]
    expect(table.length).toBeGreaterThanOrEqual(14)
    for (const [text, expected] of table) {
      const said = text.replace(/(?<=[a-z]{2}in)g\b/g, '')
      expect(modesOf(said), said).toEqual(expected)
    }
    // A word of its own gets no g.
    expect(modesOf('margin in the cabin again')).toBeNull()
  })

  it('reads a whole note of his kind of read: one set of keys, the expectation kept apart from what he saw', () => {
    const note = [
      '12/17 trades.',
      'Drew the range from the overnight high to the London low, and the 4-hour candle traded down into it, then closed back over the .79.',
      'I figured we either rip from here, or we run the internal liquidity first and then head lower.',
      'Triple top on the 15m, 4H fair value gap below.'
    ].join('\n')
    const read = readMarket(note)!
    const seen = read.features.filter((f) => f.mode === 'seen').map((f) => f.key)
    const expected = read.features.filter((f) => f.mode === 'expect').map((f) => f.key)
    expect(seen).toEqual(
      expect.arrayContaining(['range', 'range:from-onh-to-london-low', 'candle@4h:dip-into:range', 'candle@4h:close-above:fib:0.79', 'candle@4h:close-above:ote', 'triple-top@15m', 'eqh@15m', 'fvg@4h', 'fvg@4h:below'])
    )
    expect(expected.sort()).toEqual(['expect:down', 'expect:up', 'liq:internal', 'sweep', 'sweep:liq:internal'])
    expect(read.timeframes).toEqual(['4h', '15m'])
    expect(read.scenarios.map(({ direction, via }) => ({ direction, via }))).toEqual([
      { direction: 'up', via: [] },
      { direction: 'down', via: ['sweep:liq:internal'] }
    ])
    // Each scenario points at its own words.
    expect(read.scenarios.map((s) => note.slice(s.from, s.to))).toEqual(['rip from here', 'we run the internal liquidity first and then head lower'])
  })

  it('an "if … then" is one scenario, with what it goes through', () => {
    expect(readMarket('If we sweep the lows then we rip.')!.scenarios.map(({ direction, via }) => ({ direction, via }))).toEqual([{ direction: 'up', via: ['sweep:ssl'] }])
    expect(readMarket('Looking for a sell off into the PDL.')!.scenarios.map(({ direction, via }) => ({ direction, via }))).toEqual([{ direction: 'down', via: ['level:pdl'] }])
    expect(readMarket('Triple top on the 15m.')!.scenarios).toEqual([])
    // A move about his day is no scenario.
    expect(readMarket('Triple top on the 15m. Should drop the kids off at 3.')!.scenarios).toEqual([])
  })

  it('reads a fib level however it is written', () => {
    for (const text of ['closed above the 0.79', 'closed above .79', 'closed above the 79%', 'closed above the 79', 'closed above the 0.786', 'closed above 79 percent of the range']) {
      expect(modesOf(text), text).toMatchObject({ 'fib:0.79': S, 'candle:close-above:fib:0.79': S })
    }
    expect(modesOf('back to the 0.62 and the 0.705')).toMatchObject({ 'fib:0.62': S, 'fib:0.705': S, ote: S })
    // A size, a result or a win rate is not a fib level.
    for (const text of ['sized down to 0.5 contracts', 'a 79% win rate', 'the 50 EMA held']) expect(readMarket(text)?.features.some((f) => f.key.startsWith('fib:')) ?? false, text).toBe(false)
  })

  it('a timeframe is a chart, not a stretch of time', () => {
    expect(readMarket('Waited 15m for the London low sweep')!.timeframes).toEqual([])
    expect(readMarket('the first 15m after the open swept the Asia low')!.timeframes).toEqual([])
    expect(readMarket('4-hour, H4 and 15 minute FVGs')!.timeframes).toEqual(['4h', '15m'])
  })

  it('every feature says where it is in the text and has plain words', () => {
    const text = 'Triple top on the 15m, 4H FVG below.'
    const read = readMarket(text)!
    expect(read.features.map((f) => [f.key, text.slice(f.from, f.to), f.label])).toEqual([
      ['triple-top@15m', 'Triple top', '15m triple top'],
      ['eqh@15m', 'Triple top', '15m equal highs'],
      ['tf:15m', '15m', '15m'],
      ['tf:4h', '4H', '4H'],
      ['fvg@4h', 'FVG', '4H FVG'],
      ['fvg@4h:below', 'FVG', '4H FVG below']
    ])
    expect(labelOf('candle@4h:close-above:fib:0.79')).toBe('4H candle closed above fib 0.79')
    expect(labelOf('sweep:liq:internal')).toBe('Sweep of internal liquidity')
    expect(labelOf('range:from-onh-to-london-low')).toBe('Range from overnight high to London low')
    expect(labelOf('expect:down')).toBe('Expecting lower')
  })
})

describe('comparing reads: weights and what two reads share', () => {
  const f = (key: string, mode: 'seen' | 'expect' = 'seen'): Feature => ({ key, label: labelOf(key), from: 0, to: 0, mode })

  it('patterns and candle events weigh 3; gaps, liquidity, levels, fib and range 2; structure, expectations and a timeframe 1', () => {
    expect([f('triple-top@15m'), f('candle@4h:close-above:ote'), f('fvg@4h'), f('sweep:liq:internal'), f('level:onh'), f('fib:0.79'), f('range'), f('mss@5m'), f('expect:up'), f('tf:4h')].map(featureWeight)).toEqual([3, 3, 2, 2, 2, 2, 2, 1, 1, 1])
    // Anything only expected weighs 1.
    expect(featureWeight(f('triple-top@15m', 'expect'))).toBe(1)
  })

  it('a feature with no timeframe is the same as one with any; two timeframes must agree', () => {
    expect(sameFeature('fvg', 'fvg@4h')).toBe(true)
    expect(sameFeature('triple-top', 'triple-top@15m')).toBe(true)
    expect(sameFeature('fvg@1h', 'fvg@4h')).toBe(false)
    expect(sameFeature('candle@4h:close-above:ote', 'candle:close-above:ote')).toBe(true)
    expect(sameFeature('sweep:level:asia-low', 'sweep:level:london-low')).toBe(false)
  })

  it('pairs each feature once, at the smaller weight of the two', () => {
    const a = [f('triple-top@15m'), f('fvg@4h'), f('tf:4h'), f('expect:up', 'expect')]
    const b = [f('triple-top'), f('fvg'), f('fvg@4h'), f('expect:up', 'expect'), f('level:onh')]
    expect(overlap(a, b)).toEqual({ shared: 3 + 2 + 1, ownA: 3 + 2 + 1 + 1, ownB: 3 + 2 + 2 + 1 + 2, keys: ['triple-top@15m', 'fvg@4h', 'expect:up'], strong: true })
    expect(overlap([f('tf:4h'), f('mss@5m')], [f('tf:4h'), f('mss')]).strong).toBe(false)
  })

  it('says for any two reads what going through them key by key says', () => {
    const keyByKey = (a: readonly Feature[], b: readonly Feature[]): ReturnType<typeof overlap> => {
      const used = new Set<number>()
      const keys: string[] = []
      let shared = 0
      let strong = false
      for (const feature of [...a].sort((x, y) => featureWeight(y) - featureWeight(x))) {
        let best = -1
        for (let j = 0; j < b.length; j++) {
          if (used.has(j) || !sameFeature(feature.key, b[j]!.key)) continue
          best = j
          if (b[j]!.key === feature.key) break
        }
        if (best < 0) continue
        used.add(best)
        const weight = Math.min(featureWeight(feature), featureWeight(b[best]!))
        shared += weight
        keys.push(feature.key)
        if (weight >= 2 && !feature.key.startsWith('tf:')) strong = true
      }
      const own = (list: readonly Feature[]): number => list.reduce((sum, each) => sum + featureWeight(each), 0)
      return { shared, ownA: own(a), ownB: own(b), keys, strong }
    }
    const KEYS = ['fvg', 'fvg@4h', 'fvg@15m', 'fvg@4h:below', 'fvg:below', 'triple-top', 'triple-top@15m', 'eqh', 'eqh@15m', 'tf:4h', 'tf:15m', 'mss', 'mss@5m', 'sweep', 'sweep:ssl', 'expect:up', 'expect:down', 'candle:close-above:ote', 'candle@4h:close-above:ote', 'fib:0.79', 'ote', 'level:onh']
    let seed = 7
    const random = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n
    const read = (): Feature[] => KEYS.filter(() => random(3) === 0).sort(() => random(3) - 1).map((key) => ({ key, label: key, from: 0, to: 1, mode: random(4) === 0 ? 'expect' : 'seen' }))
    const reads = Array.from({ length: 60 }, read)
    for (const a of reads) for (const b of reads) expect(overlap(a, b)).toEqual(keyByKey(a, b))
  })
})
