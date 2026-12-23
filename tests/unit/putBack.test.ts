/**
 * Taking back a fix, and what the key after it says it was meant for (components/editMenu.tsx and
 * shared/spelling.ts): the rules the note and the fields share. The keys themselves are in
 * tests/e2e/autocorrect.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { fixesBetween, keyAfterPutBack, Speller } from '@shared/spelling'
import { isListedSlip } from '@shared/wordFixes'
import { appDictionary } from './wordLists'

const speller = new Speller(appDictionary())

/** The text after the key typed at `at` was settled. */
function settle(text: string, at: number, put: { from: number; word: string; fix: string }): string | null {
  const edit = keyAfterPutBack(text, at, put)
  return edit && text.slice(0, edit.from) + edit.text + text.slice(edit.to)
}

describe('the key right after Backspace took a fix back', () => {
  const didnt = { from: 4, word: 'didnt', fix: "didn't" }

  it('a mark closes up to the fixed word: the Backspace was meant for the space', () => {
    for (const mark of [',', '.', ';', ':', '!', '?', ')', '”']) expect(settle(`and didnt ${mark}`, 10, didnt), mark).toBe(`and didn't${mark}`)
  })

  it('a space is the one already there, not a second one', () => {
    expect(settle('and didnt  ', 10, didnt)).toBe('and didnt ')
  })

  it('a letter, or a key somewhere else, changes nothing', () => {
    expect(settle('and didnt x', 10, didnt)).toBeNull()
    expect(settle('and didnt  ,', 11, didnt)).toBeNull()
    expect(settle('and didn ,', 9, didnt)).toBeNull()
    expect(settle('and didnt,', 9, didnt)).toBeNull()
  })

  it('knows the slips that putting back never makes a word', () => {
    for (const word of ['teh', 'didnt', 'Didnt', 'im', 'thats', 'tmrw']) expect(isListedSlip(word), word).toBe(true)
    for (const word of ['displacment', 'asia', 'fvg']) expect(isListedSlip(word), word).toBe(false)
  })
})

describe('several words at once', () => {
  const fixed = (text: string, from = 0, to = text.length, ended = true): string => {
    let out = text
    for (const fix of fixesBetween(text, from, to, speller, ended).reverse()) out = out.slice(0, fix.from) + fix.fix + out.slice(fix.to)
    return out
  }

  it('fixes every finished word of them, and only what is certain', () => {
    expect(fixed('teh displacment didnt hold, then fvg.')).toBe("the displacement didn't hold, then FVG.")
    expect(fixed('told steven at 7402 (teh low)')).toBe('told steven at 7402 (the low)')
  })

  it('leaves the word he is still writing, and what stands outside the words that came in', () => {
    expect(fixed('teh displacment didnt', 0, 21, false)).toBe('the displacement didnt')
    expect(fixed('teh displacment didnt hold', 4, 15)).toBe('teh displacement didnt hold')
    expect(fixed('see tradingview.com teh', 0, 23)).toBe('see tradingview.com the')
  })

  it('leaves what a caller locks (a link, code)', () => {
    expect(fixesBetween('teh fvg', 0, 7, speller, true, (from) => from === 0).map((fix) => fix.word)).toEqual(['fvg'])
  })
})
