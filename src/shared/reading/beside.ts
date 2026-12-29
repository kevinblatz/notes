/**
 * A market he names and did not trade: the one he compares with ("smt with nq", "divergence on nq"), or the one that led or lagged
 * ("with nq leading"). And one whose prices these are not: "did this on nq, long 7304" was no Nasdaq trade, so the name is not
 * stored. The quick box, the day box and a setup let go ask here.
 */
import * as LX from '../trades/reader/lexicon'

const set = (list: string): Set<string> => new Set(list.split('|'))
const COMPARED = set(LX.MARKET_BESIDE.compared)
const LEADS = set(LX.MARKET_BESIDE.leads)
const LINKS = set(LX.MARKET_BESIDE.links)

/** The market at `i` of the words (lower case, marks as they stand) is only compared with, or said to lead or lag. */
export function besideOnly(words: readonly string[], i: number): boolean {
  let back = i - 1
  while (back >= 0 && back > i - 4 && LINKS.has(words[back]!)) back--
  if (back >= 0 && back < i - 1 && COMPARED.has(words[back]!)) return true
  // "smt nq", "es vs nq".
  if (COMPARED.has(words[i - 1] ?? '')) return true
  let after = i + 1
  while (after < words.length && after < i + 3 && ['was', 'is', 'looking', 'being', 'super', 'really', 'so', 'the', 'just', 'still'].includes(words[after]!)) after++
  if (!LEADS.has(words[after] ?? '')) return false
  // "Nq weak, shorted it": his all the same when he goes on to trade it; only the market held beside another is meant.
  return ['with', 'while', 'when', 'and', 'as', 'since', 'cuz', 'because', 'bc', 'but', ',', '.'].includes(words[i - 1] ?? '')
}

const BAND: Record<'ES' | 'NQ', readonly [number, number]> = { ES: [3000, 9999], NQ: [10_000, 49_999] }
/** None of the prices (in points) is on the scale of the family named, and one is on the other's. */
export const otherScale = (family: string, prices: readonly number[]): boolean => {
  const on = (of: 'ES' | 'NQ'): boolean => prices.some((price) => price >= BAND[of][0] && price <= BAND[of][1])
  return family === 'NQ' ? on('ES') && !on('NQ') : family === 'ES' ? on('NQ') && !on('ES') : false
}
