/**
 * Twins: the same line with one small change, and what may change in the reading because of it.
 * Lower case, no apostrophes or a slip in a long word change nothing. Prices and times moved move
 * what was read by just as much. "My buddy" for "i", a question, an "if", "in replay" and "didnt take
 * it" take the trade away. And "i froze but i was already in" on a real trade leaves it a trade.
 *
 * Pure text and pure comparing: nothing here reads. A line that does not suit a change (two
 * sentences, no "i" in front, no price) has no twin of that kind.
 */

export const TWINS = {
  lower: 'all lower case: the same',
  bare: 'no apostrophes: the same',
  typo: 'two letters swapped in one long word: the same',
  prices: 'every price 100 MES or 500 MNQ points higher: the same, moved',
  times: 'every time 7 minutes later: the same, moved',
  buddy: '“my buddy” for “i”: nothing of his',
  did: '“did” in front: nothing seen',
  asked: '“?” at the end: nothing seen',
  ifOnly: '“if” in front: nothing done',
  replay: '“in replay” added: nothing counted',
  passed: '“, didnt take it” added: a setup he passed on, no trade',
  held: '“, i froze but i was already in, out” on a real trade: still that trade'
} as const
export type TwinKind = keyof typeof TWINS
export const TWIN_KINDS = Object.keys(TWINS) as TwinKind[]

/** What a reading comes down to here: doors.ts gives it, and so can anything else that reads. */
export interface Told {
  kept: Array<{ as: 'took' | 'passed' | 'words'; values: Record<string, string | number>; tags: readonly string[]; states: readonly string[]; mistakes: readonly string[] }>
  /** Market keys, "(expects)" after what is not seen yet. */
  market: readonly string[]
}
export interface Twin {
  kind: TwinKind
  text: string
}

const PRICES = ['in', 'out', 'stop', 'target']
const RESULTS = ['out', 'result', 'points', 'r', 'dollars', 'to', 'trades']
/** A number in the scale of a market he trades: how far to move it, 0 when it is no price. */
const step = (value: number): number => (value >= 5_000 && value < 10_000 ? 100 : value >= 15_000 && value < 40_000 ? 500 : 0)
const NUMBER = /(?<![\d.:/$%])(\d{4,5})(\.\d{1,2})?(?![\d:%/]|\.\d)/g
/** How he would ask it: "did i take", never "did i took". */
const ASKED: Record<string, string> = { took: 'take', shorted: 'short', longed: 'long', bought: 'buy', sold: 'sell', went: 'go', got: 'get', passed: 'pass', caught: 'catch' }
/** The line starts the way a trade is told: "i", a side or a verb of his. */
const OPENS = /^(?:i\s+)?(long|short|took|shorted|longed|bought|sold|went|got|passed|caught)\b/i
const asked = (text: string): string | null => (OPENS.test(text) ? text.replace(OPENS, (_, word: string) => ASKED[word.toLowerCase()] ?? word) : null)
const oneSentence = (text: string): boolean => !/\n|[.!?;]\s+\S|[?!]$/.test(text.trim())
const minutesOf = (clock: unknown): number | null => {
  const m = /^(\d{1,2}):?(\d\d)$/.exec(String(clock))
  if (!m || Number(m[2]) > 59 || Number(m[1]) > 23) return null
  return Number(m[1]) * 60 + Number(m[2])
}
const clockAt = (minutes: number, colon: boolean, twelve: boolean): string => {
  const hour = Math.floor(minutes / 60) % 24
  return `${twelve && hour > 12 ? hour - 12 : hour}${colon ? ':' : ''}${String(minutes % 60).padStart(2, '0')}`
}
const took = (told: Told): Told['kept'] => told.kept.filter((kept) => kept.as === 'took')
const seen = (told: Told): string[] => told.market.filter((key) => !key.endsWith(')'))

/** The long word to slip in, and where: the longest of seven letters or more, two different letters inside it swapped. */
function slipped(text: string): string | null {
  const words = [...text.matchAll(/(?<![\w.'’@/-])[a-z]{7,}(?![\w'’@/-])/gi)].sort((a, b) => b[0].length - a[0].length)
  for (const word of words) {
    const middle = Math.floor(word[0].length / 2)
    for (const at of [middle, middle - 1, middle + 1]) {
      const [a, b] = [word[0][at]!, word[0][at + 1]!]
      if (a !== b) return `${text.slice(0, word.index + at)}${b}${a}${text.slice(word.index + at + 2)}`
    }
  }
  return null
}

/** Every number that is a time of the reading, or is written as one, 7 minutes later. */
function later(text: string, told: Told): string | null {
  const known = new Set(told.kept.flatMap((kept) => [kept.values.from, kept.values.to]).map((clock) => (clock === undefined ? null : minutesOf(clock))))
  let moved = false
  const out = text.replace(/(?<![\d.$/>-])(\d{1,2})(:?)(\d\d)(?![\d:%/]|\.\d)/g, (all, hour: string, colon: string, minute: string) => {
    const at = minutesOf(`${hour}:${minute}`)
    if (at === null) return all
    const isKnown = known.has(at) || known.has(at + 720)
    if (!colon && !isKnown) return all
    moved ||= isKnown
    return clockAt(at + 7, colon !== '', Number(hour) <= 12)
  })
  return moved ? out : null
}

export function twinsOf(text: string, told: Told): Twin[] {
  const out: Twin[] = []
  const add = (kind: TwinKind, twin: string | null): void => void (twin !== null && twin !== text && out.push({ kind, text: twin }))
  const his = told.kept.some((kept) => kept.as !== 'words')
  const single = oneSentence(text)
  const end = text.trimEnd().replace(/[.,]$/, '')
  add('lower', text.toLowerCase())
  add('bare', text.replace(/(?<=\w)['’](?=\w)/g, ''))
  add('typo', slipped(text))
  add('prices', text.replace(NUMBER, (all, whole: string, part: string | undefined) => (step(Number(whole)) ? `${Number(whole) + step(Number(whole))}${part ?? ''}` : all)))
  if (told.kept.length) add('times', later(text, told))
  if (his && single && /^i\b/i.test(text.trim())) add('buddy', text.trim().replace(/\bi\b(?!['’])/gi, 'my buddy').replace(/\bi['’]m\b|\bim\b/gi, 'my buddy is').replace(/\bi['’]?ve\b/gi, 'my buddy has'))
  if (his && single) {
    const question = asked(text.trim())
    if (question) add('did', `did i ${question}`)
    if (OPENS.test(text.trim())) add('ifOnly', `if i ${text.trim().replace(/^i\s+/i, '')}`)
    add('replay', `${end} in replay`)
  }
  if ((his || seen(told).length) && single) add('asked', `${end}?`)
  if (!his && single && seen(told).length) add('ifOnly', `if ${text.trim()}`)
  const [only] = took(told)
  if (only && told.kept.length === 1) {
    if (single && !RESULTS.some((name) => only.values[name] !== undefined)) add('passed', `${end}, didnt take it`)
    if (only.values.in !== undefined || only.values.side !== undefined) add('held', `${end}, i froze but i was already in, out`)
  }
  return out
}

const list = (items: readonly string[]): string => [...new Set(items)].sort().join(', ') || 'none'
function differs(base: Told, twin: Told, move: (name: string, value: string | number) => string | number, loose = false): string[] {
  const a = base.kept.filter((kept) => kept.as !== 'words'), b = twin.kept.filter((kept) => kept.as !== 'words')
  if (a.length !== b.length) return [`${b.length} kept, not ${a.length}`]
  const out: string[] = []
  a.forEach((one, index) => {
    const other = b[index]!
    if (one.as !== other.as) out.push(`${other.as}, not ${one.as}`)
    for (const name of new Set([...Object.keys(one.values), ...Object.keys(other.values)])) {
      const want = one.values[name] === undefined ? undefined : move(name, one.values[name]!)
      if (want !== other.values[name]) out.push(`${name} ${other.values[name] ?? 'gone'}, not ${want ?? 'there'}`)
    }
    if (loose) return
    for (const name of ['tags', 'states', 'mistakes'] as const) if (list(one[name]) !== list(other[name])) out.push(`${name} ${list(other[name])}, not ${list(one[name])}`)
  })
  if (!loose && list(base.market) !== list(twin.market)) out.push(`reads ${list(twin.market)}, not ${list(base.market)}`)
  return out
}
const none = (twin: Told, ...as: Array<'took' | 'passed'>): string[] => twin.kept.filter((kept) => as.includes(kept.as as 'took')).map((kept) => `kept as ${kept.as}`)

/** What changed in the reading that this change does not allow. Empty: it changed exactly so. */
export function twinBreaks(kind: TwinKind, base: Told, twin: Told): string[] {
  switch (kind) {
    case 'lower': case 'bare': case 'typo': return differs(base, twin, (_, value) => value)
    case 'prices': return differs(base, twin, (name, value) => (PRICES.includes(name) ? Number(value) + step(Number(value)) : value))
    case 'times': return differs(base, twin, (name, value) => (name === 'from' || name === 'to' ? clockAt((minutesOf(value) ?? 0) + 7, true, false) : value))
    case 'buddy': return [...none(twin, 'took', 'passed'), ...twin.kept.flatMap((kept) => [...kept.states, ...kept.mistakes].map((id) => `${id} is not his`))]
    case 'did': case 'asked': return [...none(twin, 'took', 'passed'), ...seen(twin).map((key) => `saw ${key}`)]
    case 'ifOnly': return [...none(twin, 'took', 'passed'), ...seen(twin).filter((key) => /^(?:sweep|candle)/.test(key)).map((key) => `saw ${key}`)]
    case 'replay': return none(twin, 'took', 'passed')
    case 'passed': return [...none(twin, 'took'), ...(twin.kept.some((kept) => kept.as === 'passed') ? [] : ['not kept as passed on'])]
    // What he adds may be a state of mind on it. The trade stays what it was.
    case 'held': return differs(base, twin, (_, value) => value, true)
  }
}
