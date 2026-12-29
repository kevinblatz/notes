/**
 * Lines that put another one right: "wrong, stop was 7304 not 7340", "sorry that was mnq not mes",
 * "typo, out 7317", "scratch that, meant long". Both readers ask here.
 *
 *   - By itself such a line is no trade and fills nothing, whatever prices and sides stand in it.
 *   - Where the old value stands before it in the same words, the new one is read in its place.
 *   - Where it does not, the day box looks for the one trade of the day that holds it (`Correction.was`).
 *   - A whole trade told after "scratch that" or "wait no" takes the place of the one told before it.
 *
 * Only words that say so count: an opener with the value straight after it, or "X not Y" with two of a
 * kind side by side. "Not mad about it", "sorry for the late log" and "wrong side again" are none.
 * "X not Y" with no opener puts a value right only where it is all its clause says ("stop was 7299 not
 * 7298"): not in what he wishes ("shouldve been short not long"), thinks ("my bias is short not long"),
 * plans ("tmrw shorts not longs") or says of a level ("pdh is 7318 not 7311"). There the trade stays as told.
 *
 * Worked out from the words each time, never stored.
 */
import type { Speller } from '../spelling'
import { tokenize, type Tok } from '../trades/dayreader/scan'
import * as LX from '../trades/reader/lexicon'
import { phraseAt, phraseList } from './phraseList'
import { unslip } from './slip'

export type FixKind = 'price' | 'side' | 'market' | 'size' | 'time'
export type FixRole = 'entry' | 'exit' | 'stop' | 'target' | null
/** Prices in hundredths, times in minutes after midnight as he wrote them, sides and markets by name. */
export interface Correction {
  kind: FixKind
  role: FixRole
  /** The value it takes the place of; null when he only says the new one. */
  was: number | string | null
  now: number | string
  /** "The second one was on mnq": which one he names. */
  ordinal: number | null
  /** Where he says it, from its opener to its last value. */
  from: number
  to: number
}
/** An earlier word of the same text that reads as another: the token at `at` as the one at `by`. */
export interface Edit {
  kind: FixKind
  at: number
  by: number
  now: number | string
}
export interface CorrectionReading {
  /** Those whose old value does not stand before them in these words. */
  open: Correction[]
  edits: Edit[]
  /** Words that tell no trade: the lines that put right (`fix`), and a trade he took back (`taken back`). */
  dead: Array<{ from: number; to: number; why: 'fix' | 'taken back' }>
  /** In a trade as he tells it, the value it was not: "out 7322 not 7318". */
  notThat: Array<{ from: number; to: number }>
  /** The trade he took back is another day's: "oops, that was yesterday". The word that says which, and where the trade stands. */
  otherDay: { day: string; at: number; from: number; to: number } | null
  /**
   * A trade told in full after an opener, with none before it in these words: "oops, long 7304 out 7313". It may tell one of the
   * day's again (the day box looks: `opener` to `to` then only puts that one right), and else it is a trade of its own.
   */
  again: Array<{ from: number; to: number; side: 'long' | 'short' | null; prices: Array<{ role: Exclude<FixRole, null>; value: number }> }>
}

const set = (list: string): Set<string> => new Set(list.split('|'))
const phrases = (list: string): string[][] => list.split('|').map((phrase) => phrase.split(' ')).sort((a, b) => b.length - a.length)
const OPENERS = phrases(LX.PUTS_RIGHT.openers)
const OPENED = phraseList(OPENERS)
const BACK = phraseList(phrases(LX.PUTS_RIGHT.back))
const slipped = unslip([...OPENERS, ...phrases(LX.PUTS_RIGHT.notToday)].flat())
const LEAD = set(LX.PUTS_RIGHT.lead)
const NOT_TODAY = phrases(LX.PUTS_RIGHT.notToday)
const ANOTHER_DAY = phraseList(NOT_TODAY)
const ROLES = Object.entries(LX.PUTS_RIGHT.roles).map(([role, list]) => [role as Exclude<FixRole, null>, set(list)] as const)
const SIDES: Record<string, 'long' | 'short'> = { long: 'long', longs: 'long', longed: 'long', short: 'short', shorts: 'short', shorted: 'short' }
const MARKETS: Record<string, string> = { es: 'ES', mes: 'MES', nq: 'NQ', mnq: 'MNQ' }
const SIZE_NOUNS = set('contract|contracts|con|cons|cont|conts|lot|lots|car|cars|micro|micros|mini|minis')
const POINT_NOUNS = set('pt|pts|point|points|tick|ticks|handle|handles|r')
const ORDINALS: Record<string, number> = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4 }
const SOFT_LEADS = set('oh|ok|okay|ugh|and|but|so|also|lol|shit|damn|crap|hmm|ah|yeah|update')
/** What he wishes, thinks or looks at, not what was typed wrong: "shouldve been short not long". */
const WISHES = set(LX.PUTS_RIGHT.wishes)
/** ... unless it is about the typing: "shouldve said 7312 not 7311". */
const TYPED = set(LX.PUTS_RIGHT.typed)
/** After the last value these add nothing: "7317 not 7319 lol". */
const TAIL = set(LX.PUTS_RIGHT.tail)
/** "Wrong entry, long 7304 out 7299", "my bad read": how the trade was, nothing put right. */
const OF_HIS = set(LX.PUTS_RIGHT.notAfter)
const COUNTED = set('trade|trades|longs|shorts|wins|winners|losses|losers|setups')
const BETWEEN_NO = set('to|at|sorry|wait|uh|um')
const ANY = new Set(['not', 'no', 'actually', ...OPENERS.map((phrase) => phrase[0]!), ...NOT_TODAY.map((phrase) => phrase[0]!)])

/** After a side: where the trade stood among the others, not what it was. */
const ORDER = /^(?:one |trade )?(?:was |came |is |went |were )(?:actually |really |the )?(?:first|second|third|last|before|after|earlier|later|1st|2nd|3rd)\b/

interface Value {
  kind: FixKind | 'points'
  value: number | string
  /** Its token, and the last one that belongs to it ("3 contracts"). */
  tok: number
  end: number
}

const NONE = set(LX.PUTS_RIGHT.none)
const NOT_A_SIDE = set(LX.NOT_DIRECTION_NEXT)
const MEANT_TO = set('meant|mean')

/** The values he puts right, for a caller that has only the words. */
export const correctionsIn = (text: string, context: { speller?: Speller | null } = {}): Correction[] => readCorrections(text, context).open

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
/** `day`: the day the words are of, YYYY-MM-DD ("that was friday", said of a Friday, is that day's trade all the same). */
export function readCorrections(text: string, context: { speller?: Speller | null; toks?: Tok[]; day?: string } = {}): CorrectionReading {
  const weekday = context.day && /^\d{4}-\d{2}-\d{2}$/.test(context.day) ? WEEKDAYS[new Date(`${context.day}T12:00:00Z`).getUTCDay()]! : null
  const out: CorrectionReading = { open: [], edits: [], dead: [], notThat: [], otherDay: null, again: [] }
  const toks = context.toks ?? tokenize(text, context.speller ?? null)
  const speller = context.speller ?? null
  const n = toks.map((tok) => (tok.kind === 'word' ? slipped(tok.w.replace(/['’]/g, ''), speller) : tok.kind === 'num' ? `${tok.raw.toLowerCase()}` : ''))
  if (!n.some((word) => ANY.has(word))) return out
  const sameLine = (a: number, b: number): boolean => toks[a]?.line === toks[b]?.line

  /** The value said at `k`, past "a" and "the" when `loose`. */
  const valueAt = (k: number, sizeToo = false): Value | null => {
    const tok = toks[k]
    if (!tok) return null
    if (tok.kind === 'time') return { kind: 'time', value: tok.min, tok: k, end: k }
    if (tok.kind === 'word') {
      if (Object.hasOwn(SIDES, n[k]!) && !(NOT_A_SIDE.has(n[k + 1] ?? '') && toks[k + 1]?.sentence === tok.sentence)) return { kind: 'side', value: SIDES[n[k]!]!, tok: k, end: k }
      if (Object.hasOwn(MARKETS, n[k]!)) return { kind: 'market', value: MARKETS[n[k]!]!, tok: k, end: k }
      return null
    }
    if (tok.kind !== 'num' || tok.mark) return null
    if (/^(pt|pts|tick|ticks|r|rr)$/.test(tok.suffix) || (!tok.suffix && POINT_NOUNS.has(n[k + 1] ?? ''))) return { kind: 'points', value: tok.value, tok: k, end: tok.suffix ? k : k + 1 }
    if (tok.suffix) return null
    if (tok.value >= 1000 && tok.value <= 99_999) return { kind: 'price', value: Math.round(tok.value * 100), tok: k, end: k }
    if (tok.whole && tok.value >= 1 && tok.value <= 99 && (sizeToo || SIZE_NOUNS.has(n[k + 1] ?? ''))) return { kind: 'size', value: tok.value, tok: k, end: SIZE_NOUNS.has(n[k + 1] ?? '') ? k + 1 : k }
    return null
  }
  /** A time with no colon, where the words say it is one: "at 915". */
  const clockAt = (k: number, said: boolean): Value | null => {
    const tok = toks[k]
    if (!said || tok?.kind !== 'num' || !tok.whole || tok.suffix || tok.mark || tok.value < 100 || tok.value >= 1300 || tok.value % 100 >= 60) return null
    return { kind: 'time', value: Math.floor(tok.value / 100) * 60 + (tok.value % 100), tok: k, end: k }
  }
  /** What the value at `k` is: "stop was 7304", "in at 9:42". */
  const roleAt = (k: number, floor: number): FixRole => {
    for (let j = k - 1; j >= floor && j >= k - 6; j--) {
      if (toks[j]!.kind === 'punct' && !/^[,@]$/.test(toks[j]!.raw)) return null
      const role = ROLES.find(([, words]) => words.has(n[j]!))?.[0]
      if (role) return role
      if (toks[j]!.kind === 'word' && !LEAD.has(n[j]!) && n[j] !== 'at') return null
      if (toks[j]!.kind === 'num' || toks[j]!.kind === 'time') return null
    }
    return null
  }
  const ordinalIn = (from: number, to: number): number | null => {
    for (let k = from; k < to; k++) if (Object.hasOwn(ORDINALS, n[k]!)) return ORDINALS[n[k]!]!
    return null
  }
  /** "X not Y" (or "not Y, X") with two of a kind side by side, from `k`. */
  const pairAt = (k: number): { now: Value; was: Value; end: number } | null => {
    const small = (j: number): number => (['a', 'the', 'at', 'on', 'to', 'in', 'an'].includes(n[j] ?? '') ? j + 1 : j)
    const comma = (j: number): number => (toks[j]?.raw === ',' ? j + 1 : j)
    const first = valueAt(k, true)
    if (first) {
      // "Not 7304 not 7306": two he turns down. "A 4 pt stop not 12": what it measures stands between.
      if (n[k - 1] === 'not') return null
      const not = comma(first.kind === 'points' && ROLES.some(([, words]) => words.has(n[first.end + 1] ?? '')) ? first.end + 2 : first.end + 1)
      if (n[not] !== 'not' || !sameLine(k, not)) return null
      const second = valueAt(small(not + 1), true)
      if (!second || !sameLine(k, second.tok)) return null
      // "3 contracts not 2", "4 pt stop not 12": the noun of one is the other's.
      if (first.kind === 'points' && second.kind !== 'side' && second.kind !== 'market') return { now: first, was: second, end: second.end }
      if (second.kind !== first.kind || second.value === first.value) return null
      if (first.kind === 'size' && first.end === first.tok && second.end === second.tok) return null
      // "Short, not long ago": a side needs nothing after it that makes it another word.
      if (first.kind === 'side' && ['ago', 'enough', 'before', 'after', 'of', 'term'].includes(n[second.end + 1] ?? '')) return null
      return { now: first, was: second, end: second.end }
    }
    if (n[k] !== 'not') return null
    const old = valueAt(small(k + 1), true)
    if (!old || old.kind === 'points') return null
    let j = comma(old.end + 1)
    for (let step = 0; step < 3 && ['it', 'was', 'its', 'but', 'a', 'the', 'at'].includes(n[j] ?? ''); step++) j++
    if (j === old.end + 1) return null
    const now = valueAt(j, true)
    if (!now || now.kind !== old.kind || now.value === old.value || !sameLine(k, j) || (now.kind === 'size' && now.end === now.tok && old.end === old.tok)) return null
    return { now, was: old, end: now.end }
  }

  /** The values told before token `k` in these words that no line has put right yet, as they now read. */
  let valued: number[] | null = null
  const told = (k: number): Value[] => {
    const values: Value[] = []
    valued ??= toks.flatMap((_, j) => (valueAt(j, true) ? [j] : []))
    for (const j of valued) {
      if (j >= k) break
      if (out.dead.some((span) => toks[j]!.from >= span.from && toks[j]!.to <= span.to)) continue
      const edit = out.edits.filter((one) => one.at === toks[j]!.from).at(-1)
      const value = valueAt(j, true)
      if (value) values.push(edit ? { ...value, value: edit.now } : value)
    }
    return values
  }
  const settle = (kind: FixKind, role: FixRole, was: Value | null, now: Value, from: number, to: number, ordinal: number | null): void => {
    const before = told(from).filter((value) => value.kind === kind)
    const roleOf = (value: Value): FixRole => roleAt(value.tok, 0)
    const fits = before.filter((value) => (was ? value.value === was.value : value.value !== now.value))
    let targets: Value[]
    if (was) targets = role === null ? fits.slice(-1) : fits.filter((value) => roleOf(value) === role).slice(-1)
    // "long 7304 stop 7298", "stop was 7299": a price that says nothing of what it is takes the last of its size.
    else if (kind === 'price') targets = (role === null ? fits : fits.filter((value) => roleOf(value) === role)).filter((value) => Math.abs((value.value as number) - (now.value as number)) <= (now.value as number) * 0.05).slice(-1)
    else targets = fits.slice(-1)
    // An In told with its side only ("short 7326 out 7319 ... in was 7328 not 7326").
    if (was && targets.length === 0 && role !== null) targets = fits.filter((value) => roleOf(value) === null).slice(-1)
    if (targets.length > 0) for (const target of targets) out.edits.push({ kind, at: toks[target.tok]!.from, by: toks[now.tok]!.from, now: now.value })
    else out.open.push({ kind, role, was: was?.value ?? null, now: now.value, ordinal, from: toks[from]!.from, to: toks[to]!.to })
  }

  const starts = (k: number): boolean => k === 0 || toks[k]!.sentenceFirst || toks[k]!.lineFirst || (toks[k - 1]!.kind === 'punct' && /^[,;:–—-]|\.\.+$/.test(toks[k - 1]!.raw)) || SOFT_LEADS.has(n[k - 1]!)
  const endsSentence = (k: number): boolean => k + 1 >= toks.length || toks[k + 1]!.sentence !== toks[k]!.sentence
  /** Past what adds nothing ("lol", "tho"), the words end or a mark stands after token `k`. */
  const endsThere = (k: number): boolean => {
    let last = k
    while (!endsSentence(last) && TAIL.has(n[last + 1]!)) last++
    return endsSentence(last) || toks[last + 1]!.kind === 'punct'
  }
  /** "Oops that was yesterday", "hold on, that one was monday", from `k`: which token says the day, and how many. "Actually that was yesterdays low" goes on, and is none. */
  const dayOff = (k: number): [number, number] | null => {
    let j = k
    while (sameLine(k, j) && (['oh', 'ah', 'hold', 'on', 'wait', 'actually', 'no', 'lol', 'shit', 'damn', 'hm', 'hmm'].includes(n[j] ?? '') || (j > k && toks[j]?.kind === 'punct')) && j < k + 6) j++
    if (j === k && phraseAt(n, k, OPENED) > 0) j += phraseAt(n, k, OPENED)
    while (sameLine(k, j) && toks[j]?.kind === 'punct') j++
    let day = j
    while (['thats', 'that', 'was', 'its', 'is', 'this', 'from', 'one', 'trade'].includes(n[day] ?? '')) day++
    const named = sameLine(k, day) ? phraseAt(n, day, ANOTHER_DAY) : 0
    return named > 0 && ['that', 'thats', 'this'].includes(n[j]!) && ['was', 'is', 'from', 'thats'].includes(n[day - 1]!) && endsThere(day + named - 1) && n[day]!.replace(/s$/, '') !== weekday ? [day, named] : null
  }
  for (let k = 0; k < toks.length; k++) {
    // It is said of the trade told before it, in a sentence of its own.
    const off = toks[k]!.sentenceFirst || toks[k]!.lineFirst ? dayOff(k) : null
    const its = off && lastTrade(k)
    if (off && its) {
      out.dead.push({ ...its, why: 'taken back' })
      out.otherDay = { day: n[off[0]]!, at: toks[off[0]]!.from, ...its }
      out.dead.push({ from: toks[k]!.from, to: toks[off[0] + off[1] - 1]!.to, why: 'fix' })
      k = off[0] + off[1] - 1
      continue
    }
    const opener = starts(k) ? phraseAt(n, k, OPENED) : 0
    if (opener > 0) {
      const back = phraseAt(n, k, BACK) === opener
      let j = k + opener
      while (toks[j]?.kind === 'punct' && sameLine(k, j)) j++
      const opens = j
      // "Actually no stop on this one", "i meant to hold": nothing is put right.
      if (j === k + opener && ((n[j - 1] === 'no' && NONE.has(n[j] ?? '')) || (MEANT_TO.has(n[j - 1]!) && n[j] === 'to') || (['wrong', 'bad'].includes(n[j - 1]!) && OF_HIS.has(n[j] ?? '')))) {
        k += opener - 1
        continue
      }
      // "Nvm, thats mondays": the trade told before is not this day's.
      let day = j
      while (['thats', 'that', 'was', 'its', 'it', 'is', 'this', 'from', 'one'].includes(n[day] ?? '')) day++
      const notToday = back && (day > j || n[day + 1] === 'day' || n[day + 2] === 'day') && sameLine(k, day) ? phraseAt(n, day, ANOTHER_DAY) : 0
      if (notToday > 0) {
        const range = lastTrade(k)
        if (range) out.dead.push({ ...range, why: 'taken back' })
        if (range) out.otherDay = { day: n[day]!, at: toks[day]!.from, ...range }
        out.dead.push({ from: toks[k]!.from, to: toks[day + notToday - 1]!.to, why: 'fix' })
        k = day + notToday - 1
        continue
      }
      // "Correction: 2 trades today not 3": how many there were, no trade told.
      const count = [opens, opens + 1, opens + 2].find((at) => toks[at]?.kind === 'num' && COUNTED.has(n[at + 1] ?? ''))
      const notCount = count === undefined ? -1 : n.findIndex((word, at) => at > count && at <= count + 5 && word === 'not' && toks[at + 1]?.kind === 'num')
      if (notCount > 0 && sameLine(k, notCount + 1)) {
        dieFix(k, notCount + 1)
        k = notCount + 1
        continue
      }
      // "Wait no the long was first": which came before which, no value.
      const aside = [opens, opens + 1, opens + 2].find((at) => Object.hasOwn(SIDES, n[at] ?? '') || ['one', 'trade'].includes(n[at] ?? ''))
      if (aside !== undefined && sameLine(k, aside) && ORDER.test(n.slice(aside + 1, aside + 6).join(' '))) {
        dieFix(k, aside)
        k = aside
        continue
      }
      // The new value, past the words that lead to it.
      for (let step = 0; step < 9 && toks[j] && sameLine(k, j) && !valueAt(j) && pairAt(j) === null; step++) {
        if (toks[j]!.kind === 'punct' ? !/^[,@]$/.test(toks[j]!.raw) : !(LEAD.has(n[j]!) || n[j] === 'at' || ROLES.some(([, words]) => words.has(n[j]!)) || /^\d+$/.test(n[j]!))) break
        j++
      }
      const pair = sameLine(k, j) ? pairAt(j) : null
      const single = pair || !sameLine(k, j) ? null : valueAt(j)
      if (!pair && !single) {
        k += opener - 1
        continue
      }
      if (pair) {
        if (pair.now.kind !== 'points') settle(pair.now.kind, roleAt(j, opens), pair.was, pair.now, k, pair.end, ordinalIn(opens, j))
        dieFix(k, pair.end)
        k = pair.end
        continue
      }
      // Everything told in its sentence: "short 7331 out 7325" is a whole trade, "stop 7299" one value.
      const values: Value[] = []
      let last = j
      for (let at = j; at < toks.length && toks[at]!.sentence === toks[j]!.sentence; at++) {
        const value = valueAt(at)
        if (!value || value.kind === 'points') continue
        values.push(value)
        last = value.end
        at = value.end
      }
      const prices = values.filter((value) => value.kind === 'price')
      // Its In is said: "short, out 7322" only turns the side of the one before.
      const enters = prices.some((value) => [null, 'entry'].includes(roleAt(value.tok, opens)))
      const whole = enters && (prices.length >= 2 || values.some((value) => value.kind === 'side'))
      if (whole) {
        const range = lastTrade(k)
        const old = range === null ? [] : told(k).filter((value) => value.kind === 'price' && toks[value.tok]!.from >= range.from)
        const shares = old.some((value) => prices.some((price) => price.value === value.value))
        // One told to its end stays, unless he scratches it or tells another to its end: "short 7330 out 7322. i mean the 7304 long was right there".
        const firm = old.length < 2 || prices.length >= 2 || ['scratch', 'typo', 'correction'].includes(n[k]!)
        if (range && ((back && firm) || shares)) {
          out.dead.push({ ...range, why: 'taken back' }, { from: toks[k]!.from, to: toks[k + opener - 1]!.to, why: 'fix' })
        } else if (range && back) {
          // The one he only looks at is no trade he told.
          let end = last
          while (!endsSentence(end)) end++
          dieFix(k, end)
          k = end
          continue
        } else if (!range && told(k).length === 0) {
          const roles = prices.map((price, at) => ({ role: roleAt(price.tok, opens) ?? (at === 0 ? 'entry' as const : 'exit' as const), value: price.value as number }))
          out.again.push({ from: toks[k]!.from, to: toks[last]!.to, side: (values.find((value) => value.kind === 'side')?.value as 'long' | 'short' | undefined) ?? null, prices: roles })
          // "Oops, long 7304 out 7299": with nothing before it to put right, his trade.
          if (back && n[k] !== 'nvm' && n[k] !== 'nevermind' && n[k] !== 'never') dieFix(k, last)
        }
        k += opener - 1
        continue
      }
      // "Sorry, es looked heavy": a market or a side by itself puts nothing right unless one was told before.
      const before = told(k)
      if ((single!.kind === 'market' && !before.some((other) => other.kind === 'market' && other.value !== single!.value)) || (single!.kind === 'side' && before.length === 0)) {
        k += opener - 1
        continue
      }
      // "Nvm 7318 got hit too": what a price he gives no name did, none of his.
      if (single!.kind === 'price' && roleAt(single!.tok, opens) === null && !endsThere(single!.end) && valueAt(single!.end + 1) === null) {
        k += opener - 1
        continue
      }
      // What follows the first of them is put right too when he had told it before; "wait no short, out 7322" goes on with the trade.
      const fixed = [single!]
      for (const value of values.slice(1)) {
        const role = roleAt(value.tok, opens)
        if (!before.some((one) => one.kind === value.kind && (value.kind !== 'price' || roleAt(one.tok, 0) === role))) break
        fixed.push(value)
      }
      const end = fixed.at(-1)!.end
      // "Tp was 7318, nvm i closed 7311", "sorry, stop was 7299" where he had told none: the trade is told on, nothing takes another's place.
      const role = roleAt(single!.tok, opens)
      if (single!.kind === 'price' && role !== null && before.some((one) => one.kind === 'side' || one.kind === 'price') && !before.some((one) => one.kind === 'price' && [role, role === 'entry' ? null : role].includes(roleAt(one.tok, 0)))) {
        k += opener - 1
        continue
      }
      for (const value of fixed) settle(value.kind as FixKind, roleAt(value.tok, opens), null, value, k, value.end, ordinalIn(opens, value.tok))
      dieFix(k, end)
      k = again(end)
      continue
    }
    const pair = pairAt(k)
    if (pair) {
      // From where its clause starts: "trade two, mnq not mes".
      let from = k
      while (from > 0 && toks[from - 1]!.sentence === toks[k]!.sentence && (LEAD.has(n[from - 1]!) || n[from - 1] === 'at' || ROLES.some(([, words]) => words.has(n[from - 1]!)) || /^\d(?:st|nd|rd)$/.test(n[from - 1]!)) && !valueAt(from - 1)) from--
      // "Long 7304 not 7300 like i wanted, out 7311": the trade as he tells it, and what it was not.
      const said = n[k] === 'not' ? n.slice(pair.was.end + 1, pair.now.tok).some((word) => ['its', 'it', 'was'].includes(word)) : toks.slice(from, k).some((_, step) => ['was', 'were', 'is', 'its', 'thats', 'shouldve', 'be'].includes(n[from + step]!))
      const others = toks.flatMap((tok, j) => (tok.line === toks[k]!.line && (j < k || j > pair.end) ? [valueAt(j)] : [])).filter((value) => value !== null && (value.kind === 'side' || value.kind === 'price'))
      if (!said && others.length > 0 && !told(k).some((value) => value.kind === pair.was.kind && value.value === pair.was.value)) {
        const [first, last] = n[k] === 'not' ? [k, pair.was.end] : [pair.now.end + 1, pair.end]
        out.notThat.push({ from: toks[first]!.from, to: toks[last]!.to })
        k = pair.end
        continue
      }
      const role = roleAt(k, from)
      const lead = n.slice(from, k)
      const wished = lead.some((word) => WISHES.has(word)) && !lead.some((word) => TYPED.has(word))
      const before = from > 0 && toks[from - 1]!.sentence === toks[from]!.sentence ? from - 1 : -1
      const opens = before < 0 || toks[before]!.kind === 'time' || (toks[before]!.kind === 'punct' && /^[,;:–—-]$/.test(toks[before]!.raw)) || SOFT_LEADS.has(n[before]!) || valueAt(before) !== null
      // "Target was 7318 not 7311" after "out 7311": the old value stands there as something else, so only the new one is told.
      const roles = told(from).filter((value) => value.kind === pair.was.kind && value.value === pair.was.value).map((value) => roleAt(value.tok, 0))
      const itsOwn = role !== null && (roles.includes(role) || roles.includes(null))
      const another = role !== null && roles.length > 0 && !itsOwn
      const goesOn = itsOwn && ['but', 'so', 'and', 'cuz', 'because', 'bc'].includes(n[pair.end + 1] ?? '')
      if (wished || !opens || another || !(endsThere(pair.end) || goesOn)) {
        const kept = another && !wished && opens && n[k] !== 'not'
        out.notThat.push({ from: toks[kept ? pair.now.end + 1 : k]!.from, to: toks[pair.end]!.to })
        k = pair.end
        continue
      }
      dieFix(from, pair.end)
      if (pair.now.kind !== 'points') settle(pair.now.kind, role, pair.was, pair.now, from, pair.end, ordinalIn(from, k))
      k = pair.end
      continue
    }
    // "7304 to.. no 7340, typo", "at 915 no 951", "7328, actually 7328.5": the number typed again, straight after. Not "scared? no"
    // and then a price on the next line, and not what did not come: "out 7311, no 7318 today".
    if (['no', 'actually'].includes(n[k]!) && k > 0) {
      let old = k - 1
      while (old > 0 && sameLine(old, k) && (toks[old]!.kind === 'punct' ? (n[k] === 'no' ? /^[.…-]$/ : /^[.…,-]$/).test(toks[old]!.raw) : BETWEEN_NO.has(n[old]!))) old--
      const dots = toks.slice(old + 1, k).filter((tok) => tok.raw === '.').length
      let next = k + 1
      while (next < k + 3 && ['sorry', 'wait', 'its', 'it', 'was'].includes(n[next] ?? '')) next++
      const was = sameLine(old, k) && dots !== 1 ? (told(k).find((value) => value.tok === old && value.end === old) ?? clockAt(old, ['at', '@', 'around'].includes(n[old - 1] ?? ''))) : null
      const now = was && sameLine(k, next) ? (was.kind === 'time' ? valueAt(next)?.kind === 'time' ? valueAt(next) : clockAt(next, true) : valueAt(next)) : null
      const names = (at: number): boolean => ROLES.some(([, words]) => words.has(n[at]!)) && valueAt(at + 1) !== null
      const alone = now !== null && (endsThere(now.end) || n[now.end + 1] === 'at' || names(now.end + 1))
      if (alone && now && was && now.kind === was.kind && ['price', 'time'].includes(now.kind) && was.value !== now.value && (now.kind === 'time' || Math.abs((was.value as number) - (now.value as number)) <= (now.value as number) * 0.02)) {
        dieFix(k, now.end)
        out.edits.push({ kind: now.kind as FixKind, at: toks[was.tok]!.from, by: toks[now.tok]!.from, now: now.value })
        k = now.end
      }
    }
  }
  return out

  function dieFix(from: number, to: number): void {
    out.dead.push({ from: toks[from]!.from, to: toks[to]!.to, why: 'fix' })
  }
  /** After "scratch that, meant long": "in 7304 out 7311", said again in full, each by its own word. */
  function again(end: number): number {
    let k = end + 1
    while (k < toks.length && !endsSentence(k - 1)) k++
    if (k >= toks.length || !sameLine(end, k)) return end
    const values: Value[] = []
    let last = k
    for (let at = k; at < toks.length && toks[at]!.sentence === toks[k]!.sentence; at++) {
      const value = valueAt(at)
      if (!value) {
        if (toks[at]!.kind === 'word' && !ROLES.some(([, words]) => words.has(n[at]!)) && !LEAD.has(n[at]!) && n[at] !== 'at') return end
        continue
      }
      if (value.kind !== 'price' || roleAt(value.tok, k) === null) return end
      values.push(value)
      last = value.end
    }
    if (values.length < 2) return end
    const before = told(k)
    const old = values.map((value) => {
      const role = roleAt(value.tok, k)
      const prices = before.filter((one) => one.kind === 'price')
      // The In told with its side only: "short 26310 out 26295".
      return prices.filter((one) => roleAt(one.tok, 0) === role).at(-1) ?? (role === 'entry' ? prices.filter((one) => roleAt(one.tok, 0) === null).at(-1) : undefined)
    })
    if (old.some((one) => !one)) return end
    values.forEach((value, i) => out.edits.push({ kind: 'price', at: toks[old[i]!.tok]!.from, by: toks[value.tok]!.from, now: value.value }))
    dieFix(k, last)
    return last
  }
  /** The trade told last before token `k`: back to the sentence that names its side, or else its price. */
  function lastTrade(k: number): { from: number; to: number } | null {
    const values = told(k)
    const at = values.filter((value) => value.kind === 'side').at(-1) ?? values.filter((value) => value.kind === 'price' && [null, 'entry'].includes(roleAt(value.tok, 0))).at(-1)
    if (!at) return null
    let from = at.tok
    while (from > 0 && toks[from - 1]!.sentence === toks[at.tok]!.sentence) from--
    return { from: toks[from]!.from, to: toks[k - 1]!.to }
  }
}
