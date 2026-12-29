import { describe, expect, it } from 'vitest'
import { FlowBuilder, flowSummary } from '@shared/qOrderFlow'

const market = [
  'time,price,size,side,symbol',
  '2025-04-10T10:00:00-04:00,100.00,1,sell,MES',
  '2025-04-10T14:00:01Z,100.25,4,buy,MES',
  '2025-04-10T14:00:01Z,100.25,4,buy,MES',
  '2025-04-10T14:30:00Z,100.00,1,sell,MES'
].join('\r\n')
function parse(text: string) {
  const parser = new FlowBuilder(0.25, 30)
  parser.push(text)
  return parser.finish()
}

describe('Q market tape', () => {
  it('accepts fragmented CSV, preserves equal prints and normalizes clock offsets', () => {
    const b = new FlowBuilder(0.25, 30)
    for (const c of market) b.push(c)
    const result = b.finish()
    expect(result).toEqual(parse(market))
    expect(result).toMatchObject({
      count: 4,
      volume: 10,
      delta: 6,
      symbol: 'MES',
      first: Date.parse('2025-04-10T14:00:00Z'),
      v: { poc: 100.25, low: 100.25, high: 100.25, share: 0.8 },
      t: { poc: 100, low: 100, high: 100.25, share: 1 }
    })
    expect(result.levels[1]).toMatchObject({ tpo: 1, volume: 8, buying: true })
    expect(result.levels[0]).toMatchObject({ tpo: 2, volume: 2, selling: false })
    expect(flowSummary(result)).toContain('buying imbalance at 1 level (100.25)')
    expect(flowSummary(result, 1)).toContain('Selected price 100.25 · 8 contracts')
  })

  it('keeps unsupported inferences out of incomplete and unsigned prints', () => {
    for (const text of [market.replace(',sell,', ',,'), 'time,price,size\n1700000000,101,4']) {
      const result = parse(text)
      expect(result.delta).toBeNull()
      expect(result.levels.every((r) => !r.buying && !r.selling)).toBe(true)
      expect(flowSummary(result)).toContain('No delta or imbalance inference')
    }
  })

  it('does not count a zero as diagonal imbalance or interpolate skipped prices', () => {
    const result = parse('timestamp,price,quantity,side\n1700000000,101,5,sell\n1700000001000,100.5,50,buy')
    expect(result.levels[1]).toMatchObject({ volume: 0, tpo: 0 })
    expect(result.levels.every((r) => !r.buying && !r.selling)).toBe(true)
    expect(result.delta).toBe(45)
    expect(result.last - result.first).toBe(1000)
  })

  it('flags a 3:1 sell imbalance and takes equal neighbors together', () => {
    const result = parse('time,price,size,side\n1700000000,101,5,buy\n1700000001,100.75,15,sell\n1700000002,100.50,5,sell')
    expect(result.levels[1]).toMatchObject({ selling: true })
    expect(result.v).toEqual({ poc: 100.75, low: 100.5, high: 101, share: 1 })
    expect(result.t.poc).toBe(100.75)
  })

  it('labels practice data and handles a quoted single print', () => {
    const result = parse('"time",price,qty,symbol\n"2025-04-10T13:00:00Z",100,4,DEMO')
    expect(result.t).toEqual({ poc: 100, low: 100, high: 100, share: 1 })
    expect(flowSummary(result)).toMatch(/^Synthetic practice tape/)
  })

  it('preserves fragmented quoted numbers and normalizes the maximum UTC offset across dates', () => {
    const b = new FlowBuilder(0.25, 30)
    const csv = '\ufeff"time","price","size"\r\n"2026-02-01T00:00:00.123456+14:00","101.25","50"'
    for (const char of csv) b.push(char)
    const flow = b.finish()
    expect(flow.first).toBe(Date.parse('2026-01-31T10:00:00.123Z'))
    expect(flow.v.poc).toBe(101.25)
    expect(flow.volume).toBe(50)
  })

  it.each(['"10"1,50', '101,"5"0', '101,5"0', '101,"50', '"101" ,50'])(
    'rejects malformed quoted print fields %s before decoding numbers',
    (fields) => expect(() => parse('time,price,size\n1700000000,' + fields)).toThrow(/quotes on print record 2/)
  )

  it.each(['+23:59', '-14:01', '+15:00', '+12:60'])('rejects invalid UTC offsets %s', (offset) => {
    expect(() => parse(market.replace('-04:00', offset))).toThrow(/timezone/)
  })

  it.each([
    ['mixed symbols', market.replace('MES', 'MNQ')],
    ['unknown side', market.replace('sell', 'xx')],
    ['off-tick', market.replace('100.00', '100.02')],
    ['impossible date', market.replace('04-10', '02-30')],
    ['missing timezone', market.replace('-04:00', '')],
    ['negative volume', market.replace(',1,sell', ',-1,sell')],
    ['no data', 'time,price,size'],
    ['broker records', 'account,time,size,side,price\n0001,1700000000,3,buy,101']
  ])('rejects %s without silently dropping records', (_, csv) => expect(() => parse(csv)).toThrow())
})
