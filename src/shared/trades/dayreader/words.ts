/**
 * Reading his spelling loosely: the handful of words the day reader keys on, matched past a slip
 * of the fingers ("cntacts", "rentered", "bougth"). A word the corrector knows, or one that is a
 * real word of its own, is never read as another.
 */
import { editDistance } from '../../dictionary'
import type { Speller } from '../../spelling'
import * as LX from '../reader/lexicon'

export const set = (list: string): Set<string> => new Set(list.split('|'))

/** The words a slip is read back to (five letters or more). */
const KEY_WORDS = [
  'entered', 'reentered', 'bought', 'short', 'shorts', 'shorted', 'longs', 'longed', 'stopped', 'closed', 'exited', 'another', 'again',
  'because', 'trade', 'trades', 'minutes', 'later', 'after', 'contracts', 'contract', 'cashed', 'covered', 'overall', 'lesson', 'tomorrow', 'selling', 'buying',
  'anticipated', 'thought', 'wanted', 'reacting', 'since', 'seeing', 'anger',
  'first', 'second', 'third', 'everything', 'winner', 'winners', 'loser', 'losers', 'flipped'
]
const KEYS = new Set(KEY_WORDS)

/** Real words one slip away from a key word: read as typed. */
const REAL_WORDS = set(
  'along|shirt|shirts|shore|shot|shots|sort|sorts|sport|snort|shout|trace|traced|tread|grade|grades|tirade|latter|layer|laser|alter|aster|rafter|other|longer|shorter|closer|close|closes|closet|cloned|' +
    'stooped|stepped|shipped|shopped|stomped|slopped|brought|sought|fought|ought|bough|excited|exiled|edited|existed|waited|wasted|panted|canted|crashed|cached|cashes|dashed|mashed|bashed|washed|' +
    'hovered|cowered|coveted|covers|agin|gain|aging|songs|tongs|lungs|logged|lunged|lounged|longer|traded|trader|traders|tirades|minute|mingles|sense|singe|since|sine|seeding|seeking|sewing|angel|angle|' +
    'thoughts|though|through|tough|wonted|hunted|ported|lessen|lessons|leason|entire|centered|entries|reacted|reaching|selling|sealing|setting|telling|busing|burying|bulging|ager|after|later|' +
    'fist|firth|frost|flirt|seconds|thirst|thirsty|thirds|weird|winter|winters|lower|lowers|looser|loner|loners|lover|lovers|lose|loses|flopped|flapped'
)
/** A side or "stop" in four letters or fewer as the fingers leave it, no word of its own: "stp 6951" is a stop, not a fill. */
const SMALL_SLIPS: Readonly<Record<string, string>> = { stp: 'stop', sotp: 'stop', stpo: 'stop', shrt: 'short', shor: 'short', olng: 'long', lnog: 'long', logn: 'long', lnogs: 'longs', logns: 'longs' }

const cache = new Map<string, string>()

function transposed(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let first = -1
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue
    if (first >= 0) return false
    if (a[i] === b[i + 1] && a[i + 1] === b[i]) {
      first = i
      i++
    } else return false
  }
  return first >= 0
}

/** The word as the day reader matches it: lower case, straight apostrophes, a slip read back to its key word. */
export function loosely(raw: string, speller: Speller | null | undefined): string {
  const lower = raw.toLowerCase().replace(/’/g, "'")
  if (Object.hasOwn(SMALL_SLIPS, lower)) return SMALL_SLIPS[lower]!
  if (lower.length < 5 || KEYS.has(lower)) return lower
  // "Waitin", "sellin": how he talks, read with its g.
  const said = speller?.withG(raw)
  if (said) return said
  const known = cache.get(lower)
  if (known !== undefined) return known
  let read = lower
  if (/^[a-z]+$/.test(lower) && !REAL_WORDS.has(lower) && !(speller && speller.ready && speller.check(raw))) {
    const limit = lower.length >= 8 ? 2 : 1
    let best: string | null = null
    let bestDistance = limit + 1
    let tie = false
    for (const word of KEY_WORDS) {
      if (Math.abs(word.length - lower.length) > limit || word[0] !== lower[0]) continue
      const distance = transposed(lower, word) ? 1 : editDistance(lower, word)
      if (distance < bestDistance) {
        best = word
        bestDistance = distance
        tie = false
      } else if (distance === bestDistance && best !== null && word.slice(0, 4) !== best.slice(0, 4)) tie = true
    }
    if (best !== null && bestDistance <= limit && !tie) read = best
  }
  if (cache.size > 4000) cache.clear()
  cache.set(lower, read)
  return read
}

const CONTRACT_NOUNS = set(LX.CONTRACT_NOUNS)

/** "contracts" however it came out: cntacts, cotracts, contrcts, contacts. Only asked of the word after a number. */
export function isContractNoun(word: string): boolean {
  if (CONTRACT_NOUNS.has(word)) return true
  if (word.length < 6 || word.length > 11 || word[0] !== 'c' || !/ts?$/.test(word)) return false
  return editDistance(word, 'contracts') <= 2 || editDistance(word, 'contract') <= 2
}
