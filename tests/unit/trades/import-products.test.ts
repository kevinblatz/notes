import { describe, expect, it } from 'vitest'
import { INSTRUMENT_KEYS, INSTRUMENTS, tickValueCents } from '@shared/risk'
import { contractRoot, familyOf, instrumentOf, isFine, pointValueCents, productOf, PRODUCTS, tick4Of, ticksInHundredths } from '@shared/trades/import/products'

describe('a contract symbol’s root', () => {
  it('is what stands before the month code and the year', () => {
    expect(contractRoot('MESZ6')).toBe('MES')
    expect(contractRoot('NQH7')).toBe('NQ')
    expect(contractRoot('MGCG7')).toBe('MGC')
    expect(contractRoot('M2KZ6')).toBe('M2K')
    expect(contractRoot('6EZ6')).toBe('6E')
    expect(contractRoot('ESM6')).toBe('ES')
    expect(contractRoot('MNQU6')).toBe('MNQ')
    expect(contractRoot('CLF7')).toBe('CL')
    expect(contractRoot('MYMZ6')).toBe('MYM')
    expect(contractRoot('M6EH7')).toBe('M6E')
  })

  it('reads a two-digit year, small letters and spaces around', () => {
    expect(contractRoot('ESZ26')).toBe('ES')
    expect(contractRoot('M2KZ26')).toBe('M2K')
    expect(contractRoot(' mesz6 ')).toBe('MES')
  })

  it('reads every month code', () => {
    for (const month of 'FGHJKMNQUVXZ') expect(contractRoot(`ES${month}7`)).toBe('ES')
    // A letter that is no month code is part of no contract: the symbol is its own root.
    expect(contractRoot('ESA7')).toBe('ESA7')
  })

  it('leaves a symbol that is not shaped like a contract as it is', () => {
    expect(contractRoot('MES')).toBe('MES')
    expect(contractRoot('ES')).toBe('ES')
    expect(contractRoot('')).toBe('')
    expect(contractRoot('Z6')).toBe('Z6')
    expect(contractRoot('126')).toBe('126')
    expect(contractRoot('MES Z6')).toBe('MES Z6')
  })
})

describe('the products an import knows', () => {
  it('gives the journal’s own market for its four roots and nothing else', () => {
    expect(instrumentOf('MES')).toBe('MES')
    expect(instrumentOf('ES')).toBe('ES')
    expect(instrumentOf('MNQ')).toBe('MNQ')
    expect(instrumentOf('NQ')).toBe('NQ')
    expect(instrumentOf('MGC')).toBeNull()
    expect(instrumentOf('constructor')).toBeNull()
    expect(familyOf('MES')).toBe('sp')
    expect(familyOf('ES')).toBe('sp')
    expect(familyOf('MNQ')).toBe('nq')
    expect(familyOf('NQ')).toBe('nq')
    expect(familyOf(null)).toBeNull()
  })

  it('agrees with the journal’s own table on its four markets', () => {
    for (const key of INSTRUMENT_KEYS) {
      expect(productOf(key)?.pointValueCents).toBe(INSTRUMENTS[key].pointValueCents)
      expect(pointValueCents(key)).toBe(INSTRUMENTS[key].pointValueCents)
      // A quarter-point tick.
      expect(tick4Of(key)).toBe(2500)
      expect((productOf(key)!.pointValueCents * productOf(key)!.tick4) / 10_000).toBe(tickValueCents(key))
    }
  })

  it('has the tick value the exchange publishes for each product (cents)', () => {
    const tickValue = (root: string): number => (productOf(root)!.pointValueCents * productOf(root)!.tick4) / 10_000
    const published: Record<string, number> = {
      ES: 1250, MES: 125, NQ: 500, MNQ: 50, YM: 500, MYM: 50, RTY: 500, M2K: 50, EMD: 1000, NKD: 2500,
      GC: 1000, MGC: 100, SI: 2500, SIL: 500, HG: 1250, MHG: 125, PL: 500,
      CL: 1000, MCL: 100, QM: 1250, NG: 1000, QG: 1250, MNG: 100, RB: 420, HO: 420,
      '6B': 625, M6E: 125, M6A: 100, '6E': 625, '6A': 500, '6C': 500, '6S': 625, '6J': 625
    }
    expect([...PRODUCTS.keys()].sort()).toEqual(Object.keys(published).sort())
    for (const [root, cents] of Object.entries(published)) expect(tickValue(root), root).toBeCloseTo(cents, 9)
  })

  it('holds point values as whole cents and ticks without float dust', () => {
    for (const item of PRODUCTS.values()) {
      expect(Number.isInteger(item.pointValueCents), item.root).toBe(true)
      expect(item.tick4, item.root).toBeGreaterThan(0)
      expect(Number(item.tick4.toFixed(4)), item.root).toBe(item.tick4)
    }
    expect(productOf('SI')!.tick4).toBe(50)
    expect(productOf('HG')!.tick4).toBe(5)
    expect(productOf('RB')!.tick4).toBe(1)
    expect(productOf('M2K')!.tick4).toBe(1000)
    expect(productOf('6E')!.tick4).toBe(0.5)
    expect(productOf('6J')!.tick4).toBe(0.005)
  })

  it('marks the products that tick finer than 1/10,000 of a point', () => {
    expect(['6E', '6A', '6C', '6S', '6J'].every(isFine)).toBe(true)
    expect(['ES', 'MES', 'NQ', 'MNQ', 'GC', 'CL', 'RB', '6B', 'M6E'].some(isFine)).toBe(false)
    expect(isFine('XYZ')).toBe(false)
    expect(tick4Of('6E')).toBeNull()
    expect(tick4Of('XYZ')).toBeNull()
  })

  it('knows nothing about a root that is not in the table', () => {
    expect(productOf('XYZ')).toBeNull()
    expect(pointValueCents('XYZ')).toBeNull()
    expect(pointValueCents('ZN')).toBeNull()
    expect(ticksInHundredths('XYZ')).toBeNull()
  })

  it('says which products the journal’s hundredths hold exactly', () => {
    for (const root of ['ES', 'MES', 'NQ', 'MNQ', 'YM', 'RTY', 'M2K', 'GC', 'MGC', 'CL', 'MCL', 'PL']) expect(ticksInHundredths(root), root).toBe(true)
    for (const root of ['SI', 'HG', 'NG', 'RB', 'HO', 'QM', '6B', 'M6E', '6E', '6J']) expect(ticksInHundredths(root), root).toBe(false)
  })
})
