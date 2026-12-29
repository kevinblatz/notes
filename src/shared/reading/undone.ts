/**
 * Words that take back a trade he told before: it was practice or someone else's ("that was sim", "that was my friends trade not
 * mine"), it is to go ("delete that, didnt happen"), or he never took it ("never got filled on that", "i didnt take the 902
 * short"). Read as whole clauses at the head of what he adds, and of a trade told before it: which one is the caller's to find
 * (dayreader/read.ts, the Q chat), and only among those told by his words. A trade of the file is never taken back by words.
 */
import type { Speller } from '../spelling'
import { tokenize, type Tok } from '../trades/dayreader/scan'
import * as LX from '../trades/reader/lexicon'
import type { Direction, Hundredths } from '../trades/types'

export interface Undone {
  from: number
  to: number
  /** `gone`: it was no trade of his, so nothing of it stays but the words. `letGo`: a setup he saw and did not take. */
  how: 'gone' | 'letGo'
  /** It says which trade, or takes one back in so many words. Without that it counts only right after a trade told to Q ("chickened out"). */
  plain: boolean
  side: Direction | null
  price: Hundredths | null
  /** As he wrote it, on a twelve-hour clock. */
  minute: number | null
}

const NUMBER = '#[ptn]'
const WHICH = `(?:(?:the|that|this|my) (?:last |first |second |third |${NUMBER} |mes |mnq |es |nq )*(?:long|short|trade|one)(?: (?:at |from )?${NUMBER})?|it|that|this)`
const LEAD = '(?:(?:ok|oh|wait|nvm|so|and|but|lol|oops|sorry|actually|no|yeah|well|scratch that|my bad)(?: ?[,.])? ?)*'
const HOW = '(?:actually |really |even |ever |just |only |all |technically |lol )*'
const ENDS = '(?= ?(?:$|[.,!;]))'
const PRACTICE = '(?:replay|the replay|sim|the sim|paper|practice|demo|backtesting|a backtest|a test)'
const clause = (source: string): RegExp => new RegExp(`^${LEAD}(?:${source})${ENDS}`)
const RULES: ReadonlyArray<{ how: Undone['how']; plain: boolean; find: RegExp }> = [
  { how: 'gone', plain: true, find: clause(`(?:${WHICH} (?:was|is|were)|thats|(?:i )?(?:was|were)) ${HOW}(?:in |on |a |from )*${PRACTICE}(?: (?:trade|trades|one|account|mode|lol|tho))*`) },
  { how: 'gone', plain: true, find: clause(`(?:${WHICH} (?:was|is)|thats) ${HOW}(?:my |a |some )?(?:${LX.PASS_OTHERS})s?(?: (?:trade|short|long|one))?(?: (?:not|and not) (?:mine|my trade|me))?`) },
  { how: 'gone', plain: true, find: clause(`${WHICH} (?:wasnt|isnt|was not) (?:mine|my trade|a real trade|real)`) },
  { how: 'gone', plain: true, find: clause(`(?:delete|remove|ignore|erase|scrap|disregard|take out) ${WHICH}`) },
  { how: 'gone', plain: true, find: clause(`(?:${WHICH} )?(?:didnt|never|did not) ${HOW}happen(?:ed)?`) },
  { how: 'letGo', plain: true, find: clause(`(?:i )?(?:didnt|did not|never) ${HOW}(?:take|took|do|did|enter|entered|get in on|got in on) ${WHICH}(?: (?:in the end|after all|tho|lol))?`) },
  { how: 'letGo', plain: true, find: clause(`(?:i )?(?:never|didnt|did not) ${HOW}(?:get|got) filled(?: on ${WHICH})?|${WHICH} (?:never|didnt) ${HOW}(?:fill|filled|get filled|got filled)`) },
  { how: 'letGo', plain: false, find: clause(`(?:i )?(?:cancell?ed|pulled) (?:it|that|the order|my order|my limit)(?: before (?:it|they) (?:filled|hit|got there|triggered))?`) },
  { how: 'letGo', plain: false, find: clause('(?:the |my )?(?:order|limit) (?:got |was |just )*(?:rejected|denied)') },
  { how: 'letGo', plain: false, find: clause('(?:it|that|price) (?:just )?(?:left|ran|went|took off) without me') },
  { how: 'letGo', plain: false, find: clause(`(?:i )?(?:just )?froze (?:and|so i|then|,) ?(?:i )?(?:just )?(?:didnt|couldnt|never) (?:click|clicked|press|pressed|enter|take it|took it|get in|got in|do it)(?: it)?`) },
  { how: 'letGo', plain: false, find: clause('(?:i )?(?:just )?(?:chickened|bitched|pussied|wimped) out') },
  { how: 'letGo', plain: false, find: clause('(?:i )?was (?:just|only) watching(?: (?:it|that) from the sidelines)?') },
  { how: 'letGo', plain: false, find: clause('(?:i )?(?:just )?(?:passed|skipped)(?: on)?(?: (?:it|that|that one|this one))?') }
]

const near3000 = (tok: Tok): boolean => tok.kind === 'num' && !tok.suffix && !tok.mark && tok.value >= 3000 && tok.value <= 49_999
const said = (tok: Tok): string => (tok.kind === 'word' ? tok.w.replace(/'/g, '') : tok.kind === 'time' ? '#t' : tok.kind === 'num' ? (near3000(tok) ? '#p' : '#n') : tok.raw)

/** Every clause at the head of his words that takes a trade back: up to the first that says anything else. */
export function readUndone(text: string, context: { speller?: Speller | null; toks?: Tok[] } = {}): Undone[] {
  const toks = context.toks ?? tokenize(text, context.speller ?? null)
  const out: Undone[] = []
  for (let at = 0; at < toks.length; ) {
    let end = at
    while (toks[end] && toks[end]!.sentence === toks[at]!.sentence) end++
    const line = toks.slice(at, end).map(said).join(' ')
    const rule = toks[at]!.kind === 'punct' ? undefined : RULES.map((one) => ({ ...one, found: one.find.exec(line) })).find((one) => one.found)
    if (toks[at]!.kind === 'punct') {
      at++
      continue
    }
    if (!rule) break
    const own = toks.slice(at, at + rule.found![0].trim().split(' ').length)
    const last = own[own.length - 1]!
    const side = own.find((tok) => tok.w === 'long' || tok.w === 'short')?.w as Direction | undefined
    const price = own.find(near3000)
    const clock = own.find((tok) => tok.kind === 'time' || (tok.kind === 'num' && !near3000(tok) && tok.whole && tok.value >= 100 && tok.value <= 1259 && tok.value % 100 <= 59))
    out.push({
      from: own[0]!.from, to: last.to, how: rule.how, plain: rule.plain, side: side ?? null, price: price ? Math.round(price.value * 100) : null,
      minute: !clock ? null : clock.kind === 'time' ? clock.min : Math.floor(clock.value / 100) * 60 + (clock.value % 100)
    })
    at += own.length
  }
  // "Delete that, i didnt take it": it never was one, where any of them says so.
  return out.some((one) => one.how === 'gone') ? out.map((one) => ({ ...one, how: 'gone' as const })) : out
}

/** "Ok took it", "took it in the end": what he had let go, he took after all. */
const TOOK_IT = /^(?:(?:ok|and|then|so|but|nvm|actually|finally|fuck it|eventually|alright|well)(?: ?,)? ?)*(?:i )?(?:ended up )?(?:just |finally )?(?:took|taking|got|hit|shorted|longed|entered|clicked) (?:it|that|that one)(?: (?:anyway|anyways|tho|after all|in the end|on the retest|now|lol))*(?= ?(?:$|[.,!;:]))/
/** The words open with it: up to where. */
export function tookAfterAll(text: string, context: { speller?: Speller | null; toks?: Tok[] } = {}): { from: number; to: number } | null {
  const toks = context.toks ?? tokenize(text, context.speller ?? null)
  const first = toks.filter((tok) => tok.sentence === toks[0]?.sentence)
  const found = TOOK_IT.exec(first.map(said).join(' '))
  return found ? { from: first[0]!.from, to: first[found[0].trim().split(' ').length - 1]!.to } : null
}
