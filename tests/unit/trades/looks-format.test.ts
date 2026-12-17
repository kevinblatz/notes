import { describe, expect, it } from 'vitest'
import { wholeMoney } from '../../../src/renderer/src/trades/format'

describe('wholeMoney: a result in whole dollars for a narrow cell', () => {
  it('rounds half away from zero, never truncates', () => {
    expect(wholeMoney(101750)).toBe('+$1,018')
    expect(wholeMoney(101749)).toBe('+$1,017')
    expect(wholeMoney(-101750)).toBe('−$1,018')
    expect(wholeMoney(150)).toBe('+$2')
    expect(wholeMoney(-250)).toBe('−$3')
    expect(wholeMoney(100000)).toBe('+$1,000')
    expect(wholeMoney(-123456789)).toBe('−$1,234,568')
  })

  it('says "$0" only for zero', () => {
    expect(wholeMoney(0)).toBe('$0')
    expect(wholeMoney(-50)).toBe('−$1')
    expect(wholeMoney(-49)).toBe('−$1')
    expect(wholeMoney(1)).toBe('+$1')
  })
})
