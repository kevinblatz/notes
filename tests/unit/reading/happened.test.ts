/**
 * Did it happen (happened.ts): what he names is kept as his trade only when he did it. A setup he let go has no Out, no
 * result and no size, and the next import never fills it.
 */
import { describe, expect, it } from 'vitest'
import { fits, importFills, lineOf, read, withPass } from './doors'
import { HAPPENED } from './happened'

const NOT_ON_A_PASS = ['size', 'out', 'result', 'points', 'r', 'dollars', 'to', 'trades']

describe('did it happen', () => {
  for (const [family, lines] of Object.entries(HAPPENED)) {
    describe(family, () => {
      for (const { door, text, keeps } of lines) {
        it(`${door}: ${text.replaceAll('\n', ' / ')}`, () => {
          const kept = read(text, door).kept.map(withPass).filter((one) => one.as !== 'words')
          const told = kept.map((one) => lineOf(one).replaceAll('?', ''))
          expect(told.length === keeps.length && keeps.every((pattern, index) => fits(pattern, told[index]!)) ? [] : { kept: told, not: keeps }).toEqual([])
          for (const one of kept.filter(({ as }) => as === 'passed')) {
            expect(NOT_ON_A_PASS.filter((name) => one.values[name] !== undefined), 'on a setup he let go').toEqual([])
            expect(importFills(one), 'the next import fills a setup he let go').toBe(false)
          }
        })
      }
    })
  }
})
