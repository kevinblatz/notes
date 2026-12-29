/**
 * One slip of the fingers on a word these readers go by ("scrtach that", "the indiactor called a short"):
 * two neighbouring letters swapped, in a word of five letters or more that is no word itself. Words of a
 * setup or a trade the speller puts right (trades/dayreader/scan.ts `tokenize`); these it leaves alone,
 * because more than one word is near them.
 */
import { isSwap, type Speller } from '../spelling'

/** A word without its apostrophes: "didn't" as "didnt". */
export const unquoted = (word: string): string => (word.includes("'") || word.includes('’') ? word.replace(/['’]/g, '') : word)

export function unslip(words: Iterable<string>): (typed: string, speller: Speller | null) => string {
  const known = new Set(words)
  const long = [...known].filter((word) => word.length >= 5 && /^[a-z]+$/.test(word))
  return (typed, speller) => {
    if (!speller || typed.length < 5 || known.has(typed)) return typed
    const word = long.find((one) => one.length === typed.length && isSwap(typed, one))
    return word !== undefined && !speller.check(typed) ? word : typed
  }
}
