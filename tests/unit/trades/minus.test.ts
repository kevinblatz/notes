/**
 * The minus of a money figure is never left alone at the end of a line: a "−" there with "$250" on
 * the next line reads as a gain. Every writer of money joins the two (shared/trades/minus.ts), and
 * what he copies out of the app and pastes into his own words is read as he would have typed it.
 */
import { describe, expect, it } from 'vitest'
import { spokenIntro } from '@shared/qSpeak'
import { tokenize } from '@shared/trades/dayreader/scan'
import { plainMinus } from '@shared/trades/minus'
import { moneyText } from '@shared/trades/similar'
import { amount, money, moneyParts } from '../../../src/renderer/src/trades/format'
import { valueText } from '../../../src/renderer/src/q/insights/model'
import { reading, speller } from './harness'

/** A minus with nothing that holds it to the dollars after it. */
const ALONE = /−(?!\u2060)\$/

describe('a minus and its dollars', () => {
  it('are joined by whatever writes money', () => {
    const cents = [-5, -25_000, -125_050, -12_345_678]
    const written = cents.flatMap((value) => [moneyText(value), money(value)!, amount(value), valueText(value, 'net')])
    expect(written).toHaveLength(16)
    for (const text of written) expect(text).not.toMatch(ALONE)
    expect(money(-125_050)).toBe('−\u2060$1,250.50')
    // Drawn in parts (ui/Money.tsx), the parts are one unbroken figure and need no help.
    expect(moneyParts(-125_050)).toEqual({ sign: '−', whole: '$1,250', fraction: '.50' })
    // Nothing is added to a gain or to nothing.
    expect([moneyText(25_000), moneyText(0)]).toEqual(['+$250', '$0'])
  })

  it('keep their sign when he pastes a figure of the app’s into his own words', () => {
    const typed = 'long mes, ended −$1,250.50 on eval 1'
    const pasted = typed.replace('−$', '−\u2060$')
    const facts = (text: string): string[] => reading(text).map((line) => line.replace(/ «.*$/, ''))
    expect(facts(pasted)).toEqual(facts(typed))
    expect(facts(pasted)).toContain('high pnl:-125050')
    // The day box reads the same tokens, each where it stands.
    const tokens = (text: string) => tokenize(text, speller).map((tok) => [tok.kind, tok.mark, tok.value, tok.w])
    expect(tokens(pasted)).toEqual(tokens(typed))
    expect(plainMinus(pasted)).toHaveLength(pasted.length)
  })

  it('are read out without the invisible character', () => {
    expect(spokenIntro(`You are ${moneyText(-25_000)} on the day.`)).toBe('You are −$250 on the day.')
  })
})
