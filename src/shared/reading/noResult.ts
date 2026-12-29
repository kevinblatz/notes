/**
 * Words with a win or a loss in them that tell none of his trades: a goal ("one more win"), a trade before
 * this one ("after a loss"), something else he lost ("lost the plot"), "scratch that". Both readers ask here.
 */
import * as LX from '../trades/reader/lexicon'

const NONE = new RegExp(`(?<![\\w'’])(?:${Object.values(LX.NO_RESULT).join('|')})(?![\\w'’])`, 'g')

/** Of the words of one sentence, lower case: the ones that only look like a result. */
export function noResultAt(words: readonly string[]): Set<number> {
  const out = new Set<number>()
  const text = words.join(' ')
  if (!/\b(?:one|1|need|want|got|hop|pray|go|look|hunt|til|until|after|since|follow|com|b?c|cuz|because|from|off|lost|won|back|closed|scratch)/.test(text)) return out
  for (const match of text.matchAll(NONE)) {
    const first = match.index === 0 ? 0 : text.slice(0, match.index).trimEnd().split(' ').length
    for (let i = 0; i < match[0].split(' ').length; i++) out.add(first + i)
  }
  return out
}
/** "Runner is still on, 7312", in the words of one sentence or more: no way out and no result yet. */
export const stillOn = (words: string): boolean => STILL_ON.test(words)
const STILL_ON = new RegExp(LX.STILL_ON)

/** The words with those left out. */
export const withoutNoResult = (words: string): string => words.replace(NONE, ' ')
