/**
 * Finds a pattern that takes twice as long with every further word: a repeat whose inside reads the same letters in two
 * ways ("that" twice in one list, or "one trade" beside "one" and "trade"). On a row of such words it never comes back,
 * and Q reads no note any more. The inside of each repeat is laid out as a graph of its letters; where two ways round it
 * read the same text, that text is written out and tried for real.
 */
interface Letters { not: boolean; chars: ReadonlySet<string> }
type Part =
  | { t: 'none' }
  | { t: 'letter'; set: Letters }
  | { t: 'ways'; ways: Part[] }
  | { t: 'row'; parts: Part[] }
  | { t: 'repeat'; of: Part; min: number; max: number; text: string }
type Repeat = Extract<Part, { t: 'repeat' }>

const DIGITS = '0123456789'
const SMALL = 'abcdefghijklmnopqrstuvwxyz'
const WORD = `${SMALL}${SMALL.toUpperCase()}${DIGITS}_`
const SPACE = ' \n\t\r\u00a0'
const only = (chars: Iterable<string>, not = false): Letters => ({ not, chars: new Set(chars) })
const CLASSES: Readonly<Record<string, Letters>> = {
  d: only(DIGITS), D: only(DIGITS, true), w: only(WORD), W: only(WORD, true), s: only(SPACE), S: only(SPACE, true),
  n: only('\n'), r: only('\r'), t: only('\t'), f: only('\f'), v: only('\v'), 0: only('\0')
}

function together(sets: readonly Letters[]): Letters {
  const plain = new Set(sets.filter((set) => !set.not).flatMap((set) => [...set.chars]))
  const nots = sets.filter((set) => set.not)
  if (!nots.length) return only(plain)
  return only([...nots[0]!.chars].filter((char) => !plain.has(char) && nots.every((set) => set.chars.has(char))), true)
}

/** Every repeat of a pattern without an end worth speaking of, also those that look ahead or behind. */
function repeatsIn(source: string, flags: string): Repeat[] {
  const found: Repeat[] = []
  const whole = /[uv]/.test(flags)
  let at = 0
  const letter = (set: Letters): Part => ({ t: 'letter', set: flags.includes('i') ? only([...set.chars].flatMap((char) => [char, char.toLowerCase(), char.toUpperCase()]), set.not) : set })
  const plain = (): Letters => {
    const char = whole ? String.fromCodePoint(source.codePointAt(at)!) : source[at]!
    at += char.length
    return only([char])
  }
  const escaped = (): Letters => {
    const char = source[at++]!
    const until = (end: number): string => { const text = source.slice(at, end); at = end; return text }
    if (char === 'u' && source[at] === '{') { const code = until(source.indexOf('}', at)).slice(1); at++; return only([String.fromCodePoint(parseInt(code, 16))]) }
    if (char === 'u' || char === 'x') return only([String.fromCharCode(parseInt(until(at + (char === 'u' ? 4 : 2)), 16))])
    if (char === 'p' || char === 'P') {
      const name = until(source.indexOf('}', at)).slice(1)
      at++
      return only(/^(?:L|Letter|Alphabetic)$/.test(name) ? `${SMALL}${SMALL.toUpperCase()}é` : name === 'Ll' ? SMALL : name === 'Lu' ? SMALL.toUpperCase() : /^Nd?$/.test(name) ? DIGITS : '\u0002', char === 'P')
    }
    return Object.hasOwn(CLASSES, char) ? CLASSES[char]! : only([char])
  }
  const anyOf = (): Letters => {
    const not = source[at] === '^'
    if (not) at++
    const one = (): Letters => { if (source[at] !== '\\') return plain(); at++; return escaped() }
    const sets: Letters[] = []
    while (source[at] !== ']') {
      const from = one()
      if (source[at] !== '-' || source[at + 1] === ']' || from.not || from.chars.size !== 1) { sets.push(from); continue }
      at++
      const [low, high] = [[...from.chars][0]!.codePointAt(0)!, [...one().chars][0]!.codePointAt(0)!]
      sets.push(only(Array.from({ length: Math.min(high - low, 600) + 1 }, (_, i) => String.fromCodePoint(low + i))))
    }
    at++
    const all = together(sets)
    return not ? { ...all, not: !all.not } : all
  }
  const group = (): Part => {
    const looks = /^\?<?[=!]/.exec(source.slice(at, at + 3))
    if (looks) at += looks[0].length
    else if (source[at] === '?') at = source.indexOf(source[at + 1] === '<' ? '>' : ':', at) + 1
    const inside = ways()
    at++
    return looks ? { t: 'none' } : inside
  }
  const one = (): Part => {
    const char = source[at]!
    if (char === '(') { at++; return group() }
    if (char === '[') { at++; return letter(anyOf()) }
    if (char === '^' || char === '$') { at++; return { t: 'none' } }
    if (char === '.') { at++; return letter(only('\n\r', true)) }
    if (char !== '\\') return letter(plain())
    at++
    const back = /^(?:[bB]|[1-9]\d*|k<[^>]*>)/.exec(source.slice(at, at + 40))
    if (!back) return letter(escaped())
    at += back[0].length
    return { t: 'none' }
  }
  const row = (): Part => {
    const parts: Part[] = []
    while (at < source.length && source[at] !== '|' && source[at] !== ')') {
      const from = at
      const of = one()
      const often = /^(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/.exec(source.slice(at, at + 16))
      if (!often) { parts.push(of); continue }
      at += often[0].length
      const [min, max] = often[1] ? [often[1] === '+' ? 1 : 0, often[1] === '?' ? 1 : Infinity] : [Number(often[2]), often[3] ? (often[4] ? Number(often[4]) : Infinity) : Number(often[2])]
      const part: Repeat = { t: 'repeat', of, min, max, text: source.slice(from, at) }
      if (max > 9) found.push(part)
      parts.push(part)
    }
    return { t: 'row', parts }
  }
  const ways = (): Part => {
    const all = [row()]
    while (source[at] === '|') { at++; all.push(row()) }
    return all.length === 1 ? all[0]! : { t: 'ways', ways: all }
  }
  ways()
  return found
}

interface Ends { empty: boolean; first: number[]; last: number[] }
/** Each letter of a part, and which letters can come right behind it. */
function graphOf(part: Part): { letters: Letters[]; next: Array<Map<number, number>>; first: number[] } {
  const letters: Letters[] = []
  const next: Array<Map<number, number>> = []
  const link = (from: readonly number[], to: readonly number[]): void => { for (const a of from) for (const b of to) next[a]!.set(b, (next[a]!.get(b) ?? 0) + 1) }
  const behind = (a: Ends, b: Ends): Ends => {
    link(a.last, b.first)
    return { empty: a.empty && b.empty, first: a.empty ? [...a.first, ...b.first] : a.first, last: b.empty ? [...a.last, ...b.last] : b.last }
  }
  const walk = (one: Part): Ends => {
    if (one.t === 'none') return { empty: true, first: [], last: [] }
    if (one.t === 'letter') { next.push(new Map()); const id = letters.push(one.set) - 1; return { empty: false, first: [id], last: [id] } }
    if (one.t === 'row') return one.parts.map(walk).reduce(behind, { empty: true, first: [], last: [] })
    if (one.t === 'ways') { const all = one.ways.map(walk); return { empty: all.some((way) => way.empty), first: all.flatMap((way) => way.first), last: all.flatMap((way) => way.last) } }
    if (one.max === 0) return { empty: true, first: [], last: [] }
    // x{2,} is x, then x+ ; x{0,3} is (x(x(x)?)?)?, and three of them tell as much as sixty.
    const times = one.max === Infinity ? Math.max(1, Math.min(one.min, 3)) : Math.min(one.max, 3)
    const all = Array.from({ length: times }, () => walk(one.of))
    if (one.max === Infinity) link(all.at(-1)!.last, all.at(-1)!.first)
    const through = all.slice(1).reduce(behind, all[0]!)
    return { empty: one.min === 0 || through.empty, first: through.first, last: all.flatMap((way, i) => (i + 1 >= Math.min(one.min, times) || way.empty ? way.last : [])) }
  }
  const { first } = walk(part)
  return { letters, next, first }
}

/** A letter both of them can be: the first of the liked ones, so that a word made of "any letter" is not always "a". */
function shared(a: Letters, b: Letters, liked: string): string | null {
  const fits = (char: string): boolean => a.chars.has(char) !== a.not && b.chars.has(char) !== b.not
  for (const char of liked) if (fits(char)) return char
  for (const char of a.not ? b.not ? [] : b.chars : a.chars) if (fits(char)) return char
  return null
}

const LIKED = ['bcdq xk5.,', 'z e7a', 'sty9 -']
const MOST = 60
/** Texts that go round a repeat in two ways, as far as the letters alone can say. */
function* rounds(repeat: Repeat): Generator<{ before: string; round: string }> {
  const { letters, next, first } = graphOf({ ...repeat, min: 0, max: Infinity })
  const n = letters.length
  for (const liked of LIKED) {
    const say = (id: number): string => shared(letters[id]!, letters[id]!, liked) ?? ''
    /** The letters of the shortest way from any of these to one that is wanted, that one with them. */
    const way = (starts: readonly number[], wanted: number): string => {
      const from = new Map<number, number>(starts.map((id) => [id, -1]))
      const queue = [...starts]
      for (let i = 0; i < queue.length && !from.has(wanted); i++) for (const id of next[queue[i]!]!.keys()) if (!from.has(id)) { from.set(id, queue[i]!); queue.push(id) }
      let text = ''
      for (let id = wanted; id !== -1; id = from.get(id) ?? -1) text = say(id) + text
      return text
    }
    const round = (start: number, text: string, end: number): { before: string; round: string } =>
      ({ before: way(first, start), round: text + (next[end]!.has(start) ? say(start) : way([...next[end]!.keys()], start)) })
    let told = 0
    const pairs = new Map<number, { from: number; char: string; start: number }>()
    const queue: number[] = []
    const add = (a: number, b: number, char: string, from: number, start: number): void => {
      const pair = Math.min(a, b) * n + Math.max(a, b)
      if (!pairs.has(pair)) { pairs.set(pair, { from, char, start }); queue.push(pair) }
    }
    for (let start = 0; start < n; start++) {
      const ahead = [...next[start]!]
      for (let i = 0; i < ahead.length; i++) {
        if (ahead[i]![1] > 1 && told++ < MOST) yield round(start, say(ahead[i]![0]), ahead[i]![0])
        for (let j = i + 1; j < ahead.length; j++) {
          const char = shared(letters[ahead[i]![0]]!, letters[ahead[j]![0]]!, liked)
          if (char !== null) add(ahead[i]![0], ahead[j]![0], char, -1, start)
        }
      }
    }
    for (let i = 0; i < queue.length && told < MOST && pairs.size < 400_000; i++) {
      const pair = queue[i]!
      const { start } = pairs.get(pair)!
      for (const a of next[Math.floor(pair / n)]!.keys()) for (const b of next[pair % n]!.keys()) {
        const char = shared(letters[a]!, letters[b]!, liked)
        if (char === null) continue
        if (a !== b) { add(a, b, char, pair, start); continue }
        if (told++ >= MOST) break
        let text = char
        for (let at = pair; at !== -1; at = pairs.get(at)!.from) text = pairs.get(at)!.char + text
        yield round(start, text, a)
      }
    }
  }
}

const NOWHERE = '\u0003'
/** Whether a text said again and again takes this repeat at least twice as long each time: no more than some 40 ms are given to it. */
function doubles(repeat: Repeat, flags: string, before: string, round: string): boolean {
  let pattern: RegExp
  // (Told alone, a repeat that speaks of a group outside of it is no pattern.)
  try { pattern = new RegExp(`^${repeat.text.replace(/(?:[*+]|\{\d+,\d*\})\??$/, '*')}${NOWHERE}`, flags.replace(/[gy]/g, '')) } catch { return false }
  const took = (times: number): number => {
    const text = before + round.repeat(times)
    const from = performance.now()
    pattern.test(text)
    return performance.now() - from
  }
  let last = took(2)
  for (let times = 4; times <= 34; times += 2) {
    const now = took(times)
    if (now > 8) return now > last * 2.4 && took(times + 2) > now * 2.4
    last = now
  }
  return false
}

/** The word on which a pattern doubles its time, and the repeat it stands in; null for a sound one. */
export function doublesOn(source: string, flags = ''): { word: string; repeat: string } | null {
  for (const repeat of repeatsIn(source, flags)) {
    const tried = new Set<string>()
    for (const { before, round } of rounds(repeat)) {
      if (tried.has(round)) continue
      tried.add(round)
      // (Asked twice: a machine that was busy for a moment is no fault of the pattern.)
      if (doubles(repeat, flags, before, round) && doubles(repeat, flags, before, round)) return { word: round, repeat: repeat.text }
    }
  }
  return null
}
