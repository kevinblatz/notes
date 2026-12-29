/**
 * A line over a list that says whose it is, or of which day: "jakes trades today", "yesterdays trades", "plan for tomorrow". What stands
 * under it, line by line to the next empty one, is no trade of this day: whose.ts marks it for the day reader and for the boxes, and
 * account.ts leaves it out.
 *
 * It has to be said in so many words. "Copied jakes trades" and "trades from jake" can as well be the trader's own, and stay so; so does a
 * list under "monday" or "12/1", as the day it was written on is headed like that too.
 *
 * So does what stands under "plan for today" or "game plan", up to the first line that tells of something done: a time, a result, "took".
 */
import type { Tok } from '../trades/dayreader/scan'
import * as LX from '../trades/reader/lexicon'
import { NAMES } from './names'

export type ListOf = 'theirs' | 'other day' | 'to come'
/** [t0, t1): its words, with the line that says so. */
export interface List {
  t0: number
  t1: number
  of: ListOf
}

const PLACES = ['chat', 'discord', 'room', 'group', 'stream', 'telegram', 'server', 'twitter', 'people']
/** Whose trades are called by the bare name too: "discord calls", "jake trades today". */
const NAMED = new Set([...PLACES, ...NAMES])
const SOMEONE = new Set([...LX.WHOSE.people.split('|'), 'else', ...NAMED])
const TRADES = '(?:trades?|calls|alerts|signals|entries|setups|list|log|results?|longs|shorts|plays)'
const OF_A_DAY = `(?:${TRADES}|day|session|recap|journal|pnl)`
const NOW = '(?: (?:today|this morning|for today|so far|lol))*'
const END = '(?: [:.-])?$'
const SO_MANY = '(?:(?:all|both|of|two|three|four|a couple|a few|some|#) ?)'
/** "Jakes trades today", "my buddys calls", "discord calls", "jake took these", "the room called 2 today", "jake had a good day", "buddy:", "jake today:". (#x: someone, #y: one of NAMED, #xs: someone's.) */
const THEIRS = new RegExp(`^(?:(?:my|the|this|that|a|an|some|here are|these are|this is|and|other|old|good) )*(?:#[xy] )*(?:(?:#xs (?:\\w+ )??${OF_A_DAY}|#y ${TRADES})${NOW}|#[xy] (?:(?:just|also|only|already|actually) )*(?:(?:took|traded|had|called|posted|got|hit|sent|shared) (?:${SO_MANY}*(?:these|them|those|this)|${SO_MANY}+(?:${TRADES})?)|had (?:a|an) (?:\\w+ ){0,2}?(?:day|morning|session)|(?:sent|posted|shared|showed|texted|gave)(?: me| us)? (?:his|her|their|the) (?:\\w+ )?${TRADES})${NOW})${END}|^(?:(?:my|the) )*(?:#[xy] )*#[xy](?: today| this morning)? :$`)
/** "Jake", "discord today", "what the room took", over a list: whose it is, and nothing else. */
const BARE_OWNER = new RegExp(`^(?:(?:my|the|this is|these are|here are|what|and|then|now|for|from|ok) )*(?:#[xy] )*(?:#[xy]|#xs)(?: (?:took|called|had|got|traded|did|posted|made|only|also))*${NOW}${END}`)
/** "Copied from the discord": pasted from there. */
const PASTED = new RegExp(`^(?:(?:i|just|all) )*(?:copied|pasted|copy pasted|copy and pasted)(?: (?:this|these|them|it|straight|right))* from (?:(?:the|a|my) )?(?:\\w+ )?(?:${PLACES.filter((place) => place !== 'people').join('|')})${NOW}${END}`)
const DAY = '(?:yesterdays?|yday|last weeks?|last (?:mon|tues|wednes|thurs|fri)days?|the day before|the other day)'
/** "Yesterdays trades", "trades from last week", "yesterday i took these". */
const ANOTHER_DAY = new RegExp(`^(?:(?:i|just|was|been|also) )*(?:(?:went (?:back )?(?:over|through)|going (?:back )?(?:over|through)|review(?:ed|ing)|look(?:ed|ing) (?:back )?(?:at|over)|log(?:ged|ging)|forgot to log|writing down|adding|catching up on) )?(?:(?:my|the|all|some|here are|these are|this is|and) )*(?:${DAY}(?: ${OF_A_DAY}){0,2}|(?:${OF_A_DAY}|these|those) (?:(?:i (?:took|had)|are|were) )?(?:from|of) ${DAY}|from ${DAY}|${DAY} i (?:took|had|traded|got) (?:these|those|them|this))${END}`)
/** "Plan for tomorrow", "tomorrow:". */
const TO_COME = new RegExp(`^(?:(?:my|the|a|quick|game|trade|trading|rough|some|early|and) )*(?:(?:plans?|gameplan|setups|levels|ideas?|trades|watchlist|prep|looking|watching|scenarios?|targets?|notes?) (?:to (?:take|watch|look for) )?(?:for|on) )?(?:tomorrows?|tmrw|tmr|tmw|next week)(?: (?:plans?|gameplan|setups|levels|ideas?|trades|watchlist|prep|morning))?${END}`)
/** "Plan", "plan for today:", "game plan", "looking for": what the trader would take, and has not yet. */
const PLAN = new RegExp(`^(?:(?:my|the|a|quick|game|trade|trading|rough|some|morning|am|pm|pre|premarket|market|early|todays|daily|and) )*(?:plans?|gameplan|watchlist|scenarios?|playbook|(?:setups?|trades?|longs?|shorts?|levels?|areas?|entries|ideas?) (?:to (?:take|watch|look for)|(?:i|im) (?:want|like|watch|watching|looking for|eyeing|stalking)|for (?:today|the day|the open|ny|this morning))|(?:im )?(?:looking|waiting|watching) for|(?:what )?im (?:looking|waiting|watching) for)(?: (?:for|of|into) (?:today|the day|the open|ny|new york|this morning|the session|the am|the pm|nyo))?(?: today)?${END}`)
/** A line under it that is of what happened: with a time at its head, with what it made, or with a word for what was done. */
const DONE = /(?:^| )(?:took|taken|got|made|lost|won|stopped|hit|missed|skipped|didnt|couldnt|wasnt|was|were|filled|froze|hesitated|ran|went|came|closed|held|cut|sold|bought|shorted|longed|entered|clicked|watched|saw|win|loss|be|breakeven|sl|scratch|worked|failed|passed|let|done|had|in (?:at|it))(?= |$)/
/** "Out 6910", "stopped", "tp hit": how the trade in the line above went, and so that one was no plan. */
const HOW_IT_WENT = /^(?:(?:and|then|got|was) )*(?:out|stopped|tp|tpd|sl|closed|covered|target hit|hit|filled|im in|in it|sold|exited|flat|win|loss|winner|loser|be|breakeven|[+-] ?#)(?= |$)/
/** "Trades", "results:", "what i did": and the plan is over. */
const TOLD = /^(?:(?:my|the|todays|actual|and|then|what|all) )*(?:trades?|results?|recap|taken|took|executions?|execution|journal|log|review|actual|reality|i (?:did|took|traded)|happened|pnl)(?: (?:today|taken|i took|so far))?(?: [:.-])?$/
/** "Bias long today", "htf bias: short": which way, and no setup. */
const BIAS = /^(?:(?:my|the|am|pm|daily|htf|ltf|overall|weekly|morning|general|main|todays|today) )*bias (?:(?:is|was|still|for|today|the|day|week|:|-|=|slightly|leaning|mostly|stays|remains|only|a|bit|more) )*(?:long|short|longs|shorts|bullish|bearish|neutral|up|down)(?= |$)/
/** The trader is back at this day, or speaks of themselves: "mine", "today:", "i took the 9:50 long". */
const BACK = /^(?:(?:and|but|so|ok|then|now|anyway|meanwhile) )*(?:i|im|ive|me|mine|my|we|today|todays|this|live|real)(?= |$)/
/** The longest of them, in words. */
const MOST = 10
/** A side, a time or a number begins a line of a list. */
const ITEM = /^(?:[-–—•*] ?)?(?:long|short|#)(?= |$)/

/** Whether these words are such a heading: every one plain, "#" for a number. */
function ofWords(words: readonly string[], overItems = false): ListOf | null {
  if (words.length > MOST) return null
  const line = words.map((word) => (NAMED.has(word) ? '#y' : SOMEONE.has(word) ? '#x' : word.endsWith('s') && SOMEONE.has(word.slice(0, -1)) ? '#xs' : word)).join(' ')
  return THEIRS.test(line) || PASTED.test(words.join(' ')) || (overItems && BARE_OWNER.test(line)) ? 'theirs' : ANOTHER_DAY.test(line) ? 'other day' : TO_COME.test(line) ? 'to come' : null
}
const wordsOf = (line: string): string[] => line.toLowerCase().replace(/['’]/g, '').match(/[a-z]+|\d[\d:.]*|[^\s\w]/g)?.map((word) => (/^\d/.test(word) ? '#' : word)) ?? []
/** A line of a note by itself: is it such a heading, and nothing else? */
export const headsAList = (line: string, under = ''): boolean => line.length < 80 && ofWords(wordsOf(line), ITEM.test(itemOf(under))) !== null
const itemOf = (line: string): string => wordsOf(line).slice(0, 4).join(' ')
/** "No trades today, plan for tomorrow": what stands last in its line is the heading. */
const lastOf = (words: readonly string[]): string[] => {
  const at = words.findLastIndex((word, k) => k < words.length - 1 && /^[,.;!]$/.test(word))
  return words.slice(at + 1)
}
/** "Plan for today", "plan for tomorrow". */
export const headsAPlan = (line: string): 'today' | 'to come' | null => {
  if (line.length > 80) return null
  const words = lastOf(wordsOf(line))
  return ofWords(words) === 'to come' ? 'to come' : PLAN.test(words.join(' ')) ? 'today' : null
}
/** A line under it that goes on with what is planned: no time of a trade, no result, nothing done. */
export const goesOnPlanning = (line: string): boolean => {
  const words = wordsOf(line).join(' ')
  return !/^\s*(?:at |@ ?)?\d{1,2}[:.]?\d{2}\b(?![.\d])/.test(line) && !/(?:^|[\s,(])[+−-]\s?\d/.test(line.replace(/\d\s?[-–]\s?\d/g, '')) && !DONE.test(words) && !TOLD.test(words) && !HOW_IT_WENT.test(words)
}

/** `n`: every word plain. */
export function listsUnder(toks: readonly Tok[], n: readonly string[]): List[] {
  const lists: List[] = []
  const plain = (k: number): string => (toks[k]!.kind === 'word' ? n[k]! : toks[k]!.kind === 'punct' ? toks[k]!.raw : '#')
  const lineFrom = (t0: number): number => {
    let t1 = t0
    while (t1 < toks.length && toks[t1]!.line === toks[t0]!.line) t1++
    return t1
  }
  for (let t0 = 0, t1 = 0; t0 < toks.length; t0 = t1) {
    t1 = lineFrom(t0)
    const { of, to } = headOf(t0, t1)
    if (of === null) {
      const line = Array.from({ length: Math.min(t1 - t0, MOST + 4) }, (_, step) => plain(t0 + step)).join(' ')
      const timed = (from: number, till: number): boolean => toks.slice(from, till).some((tok) => tok.kind === 'time')
      // ("Bias long today", over "9:31 short off pdh, didnt take it": the long is no setup that was let go.)
      if (BIAS.test(line) && !timed(t0, t1) && !DONE.test(line.replace(BIAS, ''))) lists.push({ t0, t1, of: 'to come' })
      const tail = lastOf(Array.from({ length: Math.min(t1 - t0, 24) }, (_, step) => plain(t0 + step)))
      const tomorrow = tail.length < t1 - t0 && t1 - t0 < 24 && ofWords(tail) === 'to come'
      if (!PLAN.test(tail.join(' ')) && !tomorrow) continue
      let [last, end] = [t1, t1]
      while (end < toks.length) {
        const next = lineFrom(end)
        const words = Array.from({ length: next - end }, (_, step) => plain(end + step)).join(' ')
        const gap = toks[end]!.line - toks[end - 1]!.line
        if (gap > 2 || (gap === 2 && end !== t1) || toks[end]!.kind === 'time' || toks.slice(end, next).some((tok) => tok.kind === 'num' && tok.mark !== '' && /^[+-−]$/.test(tok.mark)) || DONE.test(words) || TOLD.test(words) || HOW_IT_WENT.test(words) || headOf(end, next).of !== null) {
          // ("Long 6902. out 6910": the line above was the trade itself.)
          if (HOW_IT_WENT.test(words) && gap <= 2 && end > t1 && /(?:^| )(?:long|short|buy|sell|bought|sold)(?= |$)/.test(Array.from({ length: end - last }, (_, step) => plain(last + step)).join(' '))) end = last
          break
        }
        ;[last, end] = [end, next]
      }
      lists.push({ t0: t1 - tail.length, t1: end, of: 'to come' })
      t1 = end
      continue
    }
    // "Sams trades: 9:42 long, 10:05 short" is all in one line. Else the lines under it: an empty one ends them, or one of an earlier time.
    let [end, late] = [t1, -1]
    while (to === t1 && end < toks.length) {
      const next = lineFrom(end)
      const line = Array.from({ length: Math.min(next - end, 4) }, (_, step) => plain(end + step)).join(' ')
      const away = toks[end]!.line - toks[end - 1]!.line
      if (away > 2 || (away === 2 && !(end === t1 && ITEM.test(line))) || BACK.test(line) || headOf(end, next).of !== null) break
      const at = toks.slice(end, next).find((tok) => tok.kind === 'time')?.min ?? late
      if (at < late && late - at < 6 * 60) break
      ;[end, late] = [next, at]
    }
    // ("Jake 9:42 long tp. me nothing": from there on it is the trader's again.)
    if (to < t1) for (let k = to + 1; k < t1; k++) if (toks[k]!.sentence !== toks[k - 1]!.sentence && BACK.test(plain(k))) { end = k; break }
    if (end > to) lists.push({ t0, t1: end, of })
    t1 = end
  }
  return lists

  /** What the line [from, t1) heads, and where the heading ends: with the line, or at its colon. */
  function headOf(from: number, t1: number): { of: ListOf | null; to: number } {
    const said: string[] = []
    let to = from
    for (; to < t1 && said.length <= MOST && said.at(-1) !== ':'; to++) {
      const { kind, mark, value } = toks[to]!
      const word = plain(to)
      // A heading names no trade itself, and most lines have a side, a time or a price at their head.
      // ("Jake 9:42 long tp" and "jake sent me his trades, 9:42 long tp" tell whose they are, and go on.)
      if (kind === 'time' || word === 'long' || word === 'short' || (kind === 'num' && (mark !== '' || value >= 100))) {
        const [head, last] = [said.filter((one) => one !== ','), said.at(-1)]
        if (kind === 'time' && head.length > 0 && head.length < 3 && NAMES.has(head.at(-1)!) && (head.length === 1 || SOMEONE.has(head[0]!) || head[0] === 'my')) return { of: 'theirs', to }
        return last === ',' ? { of: ofWords(head), to } : { of: null, to }
      }
      said.push(word)
    }
    // ("Jake" by itself is a heading where the lines under it are a log.)
    const under = to === t1 && t1 < toks.length && toks[t1]!.line - toks[t1 - 1]!.line <= 2 && ITEM.test(Array.from({ length: Math.min(lineFrom(t1) - t1, 4) }, (_, step) => plain(t1 + step)).join(' '))
    return { of: to < t1 && said.at(-1) !== ':' ? null : ofWords(said, under), to }
  }
}
