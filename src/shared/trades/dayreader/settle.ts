/**
 * The trades of a day with nothing in the file yet, settled between two readings: the one here, which knows the shorthand of a log and every
 * number in it ("long 2 7304 out 7311"), and the day as he tells it (reading/account.ts), which knows a trade told with no number at all
 * ("won on a long, gave it back on a short before lunch") and a plan, a friend's or a chart lesson that only sounds like one.
 *
 * Numbers go by the first: a trade it has with an In and an Out is taken away only where he wished for it, or where the idea never came to
 * anything. What is told in words alone goes by the second.
 */
import { BOUGHT_MORE, EITHER_SIDE, OUT_WORDS, sideWord, type Account, type Told } from '../../reading/account'
import { aDay, pricedIn } from '../../reading/agree'
import type { Tok } from './scan'
import type { DayPiece, WordTrade } from './types'

type Span = { start: number; end: number }

export function settle(pieces: DayPiece[], made: WordTrade[], account: Account, toks: readonly Tok[], text: string, market: WordTrade['market'], lists: boolean): { pieces: DayPiece[]; made: WordTrade[] } {
  const { beats, scopes, told } = account
  const day = aDay(account)
  const mine = told.filter((one) => one.took)
  const spanOf = (i: number): Span => ({ start: toks[beats[i]!.t0]!.from, end: toks[beats[i]!.t1 - 1]!.to })
  const meets = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end
  /** The clauses that stand in a stretch. */
  const within = (spans: readonly Span[]): number[] => beats.flatMap((_, i) => (spans.some((span) => meets(span, spanOf(i))) ? [i] : []))
  const spansOf = (trade: WordTrade): Span[] => pieces.filter((piece) => piece.to.type === 'new' && piece.to.index === trade.index).flatMap((piece) => piece.spans)
  const priceIn = (i: number): number | null => beats[i]!.words.find((word) => word.said?.kind === 'p')?.said?.value ?? null
  const priced = (trade: WordTrade): boolean => trade.entry !== null && trade.exit !== null

  // A tally ("14 trades, 9 winners") is one line for all of them, and stays that, unless they were practice or somebody else's.
  const tallies = made.filter((trade) => trade.group !== null)
  // ("Took two longs at 9:42 and 10:05": one at each of them, and not two from the one to the other.)
  const eachAt = (trade: WordTrade): boolean => mine.length === trade.group!.count && new Set(mine.map((one) => one.minute)).size === mine.length && [trade.group!.from, trade.group!.to].every((minute) => minute !== null && mine.some((one) => one.minute === minute))
  // Two or three that he names a side for are so many trades: "took two longs, both lost".
  const parted = (trade: WordTrade): boolean => trade.group!.count <= 3 && trade.contracts === null && (trade.group!.from === null || eachAt(trade)) && (mine.length === trade.group!.count || (mine.length > 0 && mine.every((one) => one.several))) && made.length === 1 && mine.every((one) => one.sided)
  if (tallies.some((trade) => !parted(trade) && within(spansOf(trade)).some((i) => scopes[i] === 'his' || scopes[i] === 'talk'))) return { pieces, made }
  // Lists that match ("+95 -45 -45. in at 838 851 1003") are read as lists, unless he tells of more than they hold.
  // ("Long at 9:40 and short at 10:20, first one green second one red": such a list has no side and no time, and the day as told has both.)
  const bare = mine.length > 0 && made.every((trade) => trade.direction === null && trade.entryMin === null && trade.entry === null) && mine.every((one) => one.sided && one.minute !== null)
  const listed = lists && tallies.length === 0 && mine.length <= made.length && !mine.some((one) => one.several) && !bare

  const free = made.map((trade) => ({ trade, spans: spansOf(trade) }))
  type Had = (typeof free)[number]
  const pairs = new Map<Told, WordTrade>()
  const pair = (fits: (one: Told, had: Had) => boolean): void => {
    for (const one of mine) if (!pairs.has(one) && tallies.length === 0) {
      const at = free.findIndex((had) => fits(one, had))
      if (at >= 0) pairs.set(one, free.splice(at, 1)[0]!.trade)
    }
  }
  const alike = (one: Told, had: Had): boolean => one.side === null || had.trade.direction === null || one.side === had.trade.direction
  const says = (one: Told, had: Had): boolean => had.spans.some((span) => meets(span, spanOf(one.cue)))
  pair((one, had) => alike(one, had) && says(one, had))
  pair((one, had) => alike(one, had) && within(had.spans).some((i) => one.beats.includes(i)))
  pair(says)
  pair((one, had) => one.side !== null && one.side === had.trade.direction)

  // ---- What is none of his today: every clause that names it is a plan, a rule, a friend's, a day gone by.
  const notHis = (spans: readonly Span[]): boolean => {
    const names = within(spans).filter((i) => NAMES_A_SIDE.test(beats[i]!.s))
    return names.length > 0 && names.every((i) => scopes[i] !== 'his')
  }
  const wished = (spans: readonly Span[]): boolean => {
    const at = within(spans)
    return at.length > 0 && ((at.every((i) => scopes[i] === 'plan') && WISHES.test(beats[at[0]!]!.s)) || NEVER_WAS.test(beats[at[0]!]!.s))
  }
  const logged = (spans: readonly Span[]): boolean => within(spans).some((i) => STILL_HIS.test(beats[i]!.s))
  const letGo = (spans: readonly Span[], entry: number | null = null): boolean => day && told.some((one) => !one.took && spans.some((span) => meets(span, spanOf(one.cue)) || (one.price !== null && one.price === entry && one.beats.some((i) => meets(span, spanOf(i))))))
  // "There was a long at 11:30 in the group. he took it and won": somebody else was in it, and nothing says the trader was.
  const takenByAnother = (spans: readonly Span[]): boolean => {
    const at = within(spans)
    return at.some((i) => scopes[i] === 'theirs' && TAKES.test(beats[i]!.s)) && !at.some((i) => scopes[i] === 'his' && (GETS_IN.test(beats[i]!.s) || GOT_OUT.test(beats[i]!.s) || TAKES.test(beats[i]!.s)))
  }
  const isNone = ({ trade, spans }: Had): boolean => {
    if (trade.group !== null || wished(spans)) return true
    // ("Sold the rest at 21432" is out of the long told before it, "didnt get the short, price never got to 6935" is no short.)
    const at = within(spans)
    if (at.length > 0 && PART_OUT.test(beats[at[0]!]!.s) && !at.slice(1).some((i) => NAMES_A_SIDE.test(beats[i]!.s) && !PART_OUT.test(beats[i]!.s)) && mine.some((one) => one.cue < at[0]! && one.side !== null && one.side !== trade.direction)) return true
    if (!priced(trade) && at.some((i) => scopes[i] === 'his' && DIDNT_GET.test(beats[i]!.s)) && !mine.some((one) => at.includes(one.cue))) return true
    // ("Long 6902 short 6940": what is looked for on either side, and no trade from the one to the other.)
    if (at.length > 0 && at.every((i) => scopes[i] === 'plan' && EITHER_SIDE.test(beats[i]!.s))) return true
    // ("9:45 sold one more at 6934 / covered all at 6920": of the short told before it.)
    if (at.length > 0 && BOUGHT_MORE.test(beats[at[0]!]!.s) && mine.some((one) => one.cue < at[0]! && one.side === trade.direction && one.beats.includes(at[0]!))) return true
    if (priced(trade)) return false
    if (trade.entry !== null) return !listed && (letGo(spans, trade.entry) || (notHis(spans) && !logged(spans)))
    if (takenByAnother(spans)) return true
    // Told in words alone, it is one only if the day as he tells it has it.
    return notHis(spans) || (day && !listed && !(!mine.some((one) => says(one, { trade, spans })) && trade.entryMin !== null && within(spans).some((i) => scopes[i] === 'his' && ONE_OF_HIS.test(beats[i]!.s))))
  }
  const dropped = new Set(free.filter(isNone).map(({ trade }) => trade.index))

  // ---- What the day tells and the log reader has not.
  const withPrice = pricedIn(account)
  const full = made.filter(priced).flatMap(spansOf)
  // ("Long at 9:40 and short at 10:20", read there as one: each has a side and a time of its own.)
  const beside = (one: Told): boolean => one.log && one.sided && one.minute !== null && NAMES_A_SIDE.test(beats[one.cue]!.s) && beats[one.cue]!.words.some((word) => word.said?.kind === 't' && word.said.value === one.minute)
    && [...pairs].some(([other, trade]) => other.minute !== null && other.minute !== one.minute && !priced(trade) && trade.group === null && spansOf(trade).some((span) => meets(span, spanOf(one.cue))))
  const adds = (one: Told): boolean => !pairs.has(one) && (one.side !== null || one.unsided === true) && (one.plain || beside(one))
    && (day || (one.own === true && one.minute !== null) || !one.beats.some((i) => withPrice.has(beats[i]!.sentence)))
    && !full.some((span) => meets(span, spanOf(one.cue)))
  const outOf = (one: Told): number | null => one.beats.filter((i) => i > one.cue && !BOUGHT_MORE.test(beats[i]!.s)).map(priceIn).find((price) => price !== null) ?? null
  // "Bought 5031, puked it at 5027, bought 5029 at 9:03, sold 5048" is read there as one with the In of the first and the Out of the last.
  const parts = new Map<Told, WordTrade>()
  for (const trade of listed ? [] : made.filter(priced)) {
    const at = within(spansOf(trade))
    const inside = mine.filter((one) => at.includes(one.cue) && one.sided && one.price !== null && priceIn(one.cue) === one.price)
    if (inside.length < 2 || inside[0]!.price !== trade.entry || !inside.slice(0, -1).every((one) => one.ended && outOf(one) !== null) || at.some((i) => IN_PARTS.test(beats[i]!.s)) || made.some((other) => other !== trade && inside.some((one) => within(spansOf(other)).includes(one.cue)))) continue
    for (const one of inside) parts.set(one, trade)
  }
  const added = listed ? [] : mine.filter((one) => (parts.has(one) && parts.get(one)!.entry !== one.price) || (adds(one) && !parts.has(one)))
  const turned = new Map<number, Told>()
  if (!listed) for (const [one, trade] of pairs) if (one.side !== null && trade.direction !== one.side && !priced(trade) && (one.sided || (trade.direction === null && trade.entry === null))) turned.set(trade.index, one)
  // "8:46 sold 5091. 8:59 tp 5078", with no long before it: that is where he got in, and not out of the level he named above.
  const opened = new Map<number, Pick<WordTrade, 'direction' | 'entry' | 'exit'>>()
  for (const [one, trade] of pairs) {
    const at = priceIn(one.cue)
    if (one.side === null || !one.sided || at === null || !priced(trade) || trade.direction === one.side || trade.exit !== at || !/ (?:sold|bought|shorted|longed) /.test(beats[one.cue]!.s)) continue
    if (within(spansOf(trade)).some((i) => sideWord(beats[i]!.s) === trade.direction)) continue
    opened.set(trade.index, { direction: one.side, entry: at, exit: outOf(one) })
  }
  for (const [one, trade] of parts) if (one.price === trade.entry) opened.set(trade.index, { direction: one.side, entry: one.price, exit: outOf(one) })
  // ("9:37 long, stop 6894 / 9:50 at 6912, trailed to 6906": where price was by then, and not where it was taken.)
  const later = new Map<number, number>()
  const stays = new Map<number, number>()
  if (!listed) for (const [one, trade] of pairs) {
    if (one.minute === null || trade.entry === null || trade.entryMin === null || trade.entryMin <= one.minute || !NAMES_A_SIDE.test(beats[one.cue]!.s) || opened.has(trade.index)) continue
    if (!beats.some((beat, i) => i > one.cue && beat.opens && beat.stamp === trade.entryMin && / #t (?:(?:its|it was|was|now|price|at|up) )*#p $/.test(beat.s) && beat.words.some((word) => word.said?.kind === 'p' && word.said.value === trade.entry))) continue
    opened.set(trade.index, { direction: one.side, entry: one.price, exit: trade.exit })
    later.set(trade.index, one.minute)
  }
  // (... and what more of it cost is not where it was sold.)
  if (!listed) for (const [one, trade] of pairs) {
    const more = one.beats.filter((i) => i > one.cue && BOUGHT_MORE.test(beats[i]!.s))
    if (one.side === null || trade.direction !== one.side || trade.entry === null || more.length === 0 || opened.has(trade.index) || (trade.exit !== null && !more.some((i) => priceIn(i) === trade.exit))) continue
    opened.set(trade.index, { direction: one.side, entry: trade.entry, exit: outOf(one) })
    if (one.minute !== null) later.set(trade.index, one.minute)
  }
  // ("9:58 sold the rest at 6920 / 10:20 sold the 6931 retest", read there as one from the one to the other.)
  if (!listed) for (const [one, trade] of pairs) {
    const first = within(spansOf(trade))[0]
    if (one.minute === null || one.price === null || trade.entry === null || trade.entry === one.price || first === undefined || first >= one.cue || opened.has(trade.index) || !PART_OUT.test(beats[first]!.s)) continue
    opened.set(trade.index, { direction: one.side, entry: one.price, exit: outOf(one) })
    later.set(trade.index, one.minute)
  }
  // "Stopped on the 8:50 short": when he got in, where the clause that says it is the one that names the time.
  // ("Hesitated at 9:05, got in at 9:09" is read there as in at the one and out at the other.)
  const timed = later
  if (!listed) for (const [one, trade] of pairs) {
    const cue = beats[one.cue]!
    if (one.several && one.minute !== null && !priced(trade)) { timed.set(trade.index, one.minute); continue }
    // ("The setup came at 9:57, short off the breaker": the time right ahead of the clause that says the side.)
    const ahead = beats[one.cue - 1]
    if (one.minute !== null && trade.entryMin !== one.minute && (trade.entryMin === null || beats.some((beat, i) => i > one.cue && beat.words.some((word) => word.said?.kind === 't' && word.said.value === trade.entryMin))) && [ahead, beats[one.cue - 2]].some((near) => near !== undefined && near.sentence === cue.sentence && (/ (?:setup|setups|entry|signal|trigger|chance)(?= )/.test(near.s) || (near === ahead && trade.entryMin === null && trade.exitMin === null)) && near.words.some((word) => word.said?.kind === 't' && word.said.value === one.minute))) { timed.set(trade.index, one.minute); continue }
    if (one.minute === null || !cue.words.some((word) => word.said?.kind === 't' && word.said.value === one.minute)) continue
    // "One was a long at 9:05 and the other one a short at 9:40": the time of the other is not when he got out of the first.
    const says = (i: number, minute: number | null): boolean => beats[i]!.words.some((word) => word.said?.kind === 't' && word.said.value === minute)
    const others = mine.some((other) => other !== one && other.minute === trade.exitMin && other.minute !== one.minute && says(other.cue, other.minute) && (NAMES_A_SIDE.test(beats[other.cue]!.s) || NEXT_ONE.test(beats[other.cue]!.s)) && !OUT_WORDS.test(beats[other.cue]!.s))
    if (trade.exitMin !== null && trade.exit === null && trade.entryMin === one.minute && others && !beats.some((beat, i) => says(i, trade.exitMin) && GOT_OUT.test(beat.s))) { timed.set(trade.index, one.minute); continue }
    // "Closed the 9:42 short before it filled the gap": that is the name of it, and so when it was taken.
    if (trade.entryMin === null && trade.exitMin === one.minute && trade.exit === null && BY_ITS_TIME.test(cue.s)) { timed.set(trade.index, one.minute); continue }
    // ("9:37 long, stop 6894 / 10:02 stopped at 6906", read there without the time it was taken.)
    if (trade.entryMin === null && trade.exitMin !== null && one.minute < trade.exitMin && NAMES_A_SIDE.test(cue.s) && beats.some((beat, i) => i > one.cue && beat.stamp === trade.exitMin && OUT_WORDS.test(beat.s))) { timed.set(trade.index, one.minute); stays.set(trade.index, trade.exitMin); continue }
    if (trade.entryMin === null && trade.exitMin === null ? NAMES_A_SIDE.test(cue.s) : trade.exitMin === one.minute && one.minute !== trade.entryMin && GETS_IN.test(cue.s) && !OUT_WORDS.test(cue.s)) timed.set(trade.index, one.minute)
  }
  // ("9:40 long and 10:20 short", read there as one of 9:40: with the side of the other goes its time.)
  for (const trade of made) {
    const one = turned.get(trade.index)
    if (one && one.minute !== null && trade.direction !== null && trade.entryMin !== null && trade.entryMin !== one.minute && !timed.has(trade.index)) timed.set(trade.index, one.minute)
  }
  // ("9:40 long / 10:20 short / 10:45 long. last one was the only winner", read there as one of 9:40: the one that is told stands under its own time.)
  const namesAt = (minute: number): number => beats.findIndex((beat, i) => scopes[i] === 'his' && NAMES_A_SIDE.test(beat.s) && beat.words.some((word) => word.said?.kind === 't' && word.said.value === minute))
  for (const [one, trade] of pairs) {
    if (!one.log || !one.sided || one.minute === null || trade.entryMin === null || trade.entryMin === one.minute || priced(trade) || timed.has(trade.index)) continue
    const [own, other] = [namesAt(one.minute), namesAt(trade.entryMin)]
    if (own === one.cue && other >= 0 && other !== own && !mine.some((each) => each !== one && each.minute === trade.entryMin)) timed.set(trade.index, one.minute)
  }
  // ("Another short at 9:58, stopped. 10:12 gap short +12", read there as one of 10:12: that is the time of the one parted from it.)
  for (const [one, trade] of pairs) {
    if (one.minute !== null && trade.entryMin !== null && trade.entryMin !== one.minute && !priced(trade) && !timed.has(trade.index) && added.some((other) => other.minute === trade.entryMin && other.cue !== one.cue)) timed.set(trade.index, one.minute)
  }
  // "2 longs and a short, all green": how it went is said of each.
  const went = new Map([...pairs].flatMap(([one, trade]) => ((one.alike || (one.outcome !== null && one.several && trade.outcome === null)) && !priced(trade) ? [[trade.index, one] as const] : [])))
  // ("Last one made my day. then at 2:31 long 4 at …": what names another time and its side is another trade's, with all behind it.)
  const endsBefore = (one: Told, minute: number | null): number => {
    const next = beats.findIndex((beat, i) => i > one.cue && beat.sentence > beats[one.cue]!.sentence && NAMES_A_SIDE.test(beat.s) && beat.words.some((word) => word.said?.kind === 't' && word.said.value !== minute) && beat.words.some((word) => word.said?.kind === 'p'))
    return next < 0 ? beats.length : next
  }
  const seemsOf = (one: Told, minute = one.minute): NonNullable<WordTrade['seems']> => ({ ended: one.outcome!, own: one.own === true, words: beats.slice(0, endsBefore(one, minute)).flatMap((beat, i) => (i === one.cue || one.beats.includes(i) || (i > one.cue && beat.sentence === beats[one.cue]!.sentence && !told.some((other) => other !== one && (other.cue === i || other.beats.includes(i)))) ? [i] : [])).map((i, n, all) => (n === 0 ? '' : beats[all[n - 1]!]!.sentence === beats[i]!.sentence ? ', ' : '\n') + text.slice(spanOf(i).start, spanOf(i).end)).join('').replace(/[\s.,;]+$/, '') })
  // ("Lost the first, won the next two": how a list went is not how one of it did.)
  const paired = new Set([...pairs.values()].map((trade) => trade.index))
  const ofMore = (one: Told): boolean => made.some((other) => !paired.has(other.index) && !dropped.has(other.index) && within(spansOf(other)).some((i) => one.beats.includes(i)))
  const seems = new Map([...pairs].flatMap(([one, trade]) => (one.outcome !== null && !one.alike && !ofMore(one) ? [[trade.index, seemsOf(one, trade.entryMin)] as const] : [])))
  const known = made.map((trade): WordTrade => (seems.has(trade.index) ? { ...trade, seems: seems.get(trade.index)! } : trade))
  if (went.size === 0 && opened.size === 0 && dropped.size === 0 && added.length === 0 && turned.size === 0 && timed.size === 0) return { pieces, made: known }

  const trades: WordTrade[] = []
  const now = new Map<number, number>()
  for (const trade of known) if (!dropped.has(trade.index)) {
    now.set(trade.index, trades.length)
    trades.push({ ...trade, index: trades.length, direction: turned.get(trade.index)?.side ?? trade.direction, entryMin: timed.get(trade.index) ?? trade.entryMin, outcome: went.has(trade.index) ? went.get(trade.index)!.outcome : trade.outcome, ...(went.get(trade.index)?.alike ? { toldApart: true as const } : {}), exitMin: timed.has(trade.index) ? (stays.get(trade.index) ?? null) : trade.exitMin, ...opened.get(trade.index) })
  }
  let out = pieces.map((piece): DayPiece => (piece.to.type !== 'new' ? piece : dropped.has(piece.to.index) ? { ...piece, to: { type: 'day' }, why: [], sure: true } : { ...piece, to: { type: 'new', index: now.get(piece.to.index)! } }))
  const tradeOf = (one: Told, index: number): WordTrade => ({ index, direction: one.side, contracts: null, entry: one.price, exit: parts.has(one) ? outOf(one) : null, entryMin: one.minute, exitMin: null, outcome: one.outcome, ...(one.alike ? { toldApart: true as const } : one.outcome !== null ? { seems: seemsOf(one) } : {}), r: null, market, group: null })
  const taken = new Set<number>()
  for (const one of added) {
    const of = trades.length
    // Its words: the clause that says it, and where another has that one ("two longs, both stopped"), the next about them.
    const words = [one.cue, ...one.beats, ...mine.filter((other) => other.cue === one.cue).flatMap((other) => other.beats), ...beats.flatMap((beat, i) => (i > one.cue && beat.sentence === beats[one.cue]!.sentence && scopes[i] === 'his' ? [i] : []))]
    // ("A long and a short": each has the words that name it, and the second of "2 longs" a half of them.)
    const own = one.several && withMarks(text, { start: toks[one.several.from]!.from, end: toks[one.several.to - 1]!.to })
    const apart = own && without(out, own, text)
    const half = own && !apart ? inTwo(out, own, text, of, 1) : null
    if (own && (apart || half)) {
      out = half ?? [...apart!, { spans: [own], text: text.slice(own.start, own.end), to: { type: 'new', index: of }, why: [], sure: true }]
      trades.push(tradeOf(one, of))
      continue
    }
    for (const i of words) {
      if (taken.has(i)) continue
      const span = withMarks(text, spanOf(i))
      const rest = without(out, span, text)
      if (!rest) continue
      // The one whose words these were told in, by a reading that did not know this one.
      const from = out.find((piece) => piece.spans.some((own) => meets(own, span)))!.to
      taken.add(i)
      let spans = [span]
      out = rest
      // What is said on about it is of it too, and how it ended with it: "shouldnt have taken the 9:42 long, -6".
      for (const n of one.beats) {
        if (n <= i || taken.has(n) || mine.some((other) => other !== one && other.beats.includes(n))) continue
        const more = withMarks(text, spanOf(n))
        const behind = text.slice(spans.at(-1)!.end, more.start).trim() === ''
        const left = out.every(({ to, spans: own }) => to.type === 'day' || (behind && to.type === 'new') || (to.type === 'new' && from.type === 'new' && to.index === from.index) || !own.some((one) => meets(one, more))) ? without(out, more, text) : null
        if (!left) break
        taken.add(n)
        out = left
        const last = spans.at(-1)!
        spans = text.slice(last.end, more.start).trim() === '' ? [...spans.slice(0, -1), { start: last.start, end: more.end }] : [...spans, more]
      }
      out = [...out, { spans, text: spans.map((own) => text.slice(own.start, own.end)).join(' '), to: { type: 'new', index: trades.length }, why: [], sure: true }]
      trades.push(tradeOf(one, of))
      break
    }
    // "Got chopped twice on the long side": two in one clause, and each gets a half of it.
    const halves = trades.length === of ? inTwo(out, spanOf(one.cue), text, of) : null
    if (halves) {
      out = halves
      trades.push(tradeOf(one, of))
    }
  }
  return { pieces: out.sort((a, b) => a.spans[0]!.start - b.spans[0]!.start), made: trades }
}

const GETS_IN = / (?:got in|took|entered|clicked|bought|shorted|longed|chased|chasing|jumped in|in at|(?:went|got|flipped|i was) (?:long|short)|(?:one|other|second|last|next) (?:one )?(?:was|is) (?:a|an|the) (?:\w+ )?(?:long|short)) /
/** "Sold the other", "9:55 21432 sold the rest". */
const PART_OUT = /^ (?:(?:and|then|i|at|#t|#p) )*(?:sold|closed|covered|trimmed|dumped|exited|bought(?= (?:\w+ )*back ))(?: (?:the|my|other|another|last|rest|half|runner|remaining|one|both|all|everything|them|#n|of|it|back|cons?|contracts?|micros?))+(?: (?:at|for|here|there|#p|#t|#n|be|points?|pts?|ticks?|up))* $/
const DIDNT_GET = / (?:didnt|never|couldnt) (?:get|got|take|took|catch|have|had) (?:the|a|that|my|this) (?:[\w#]+ ){0,2}?(?:long|short) $/
const TAKES = / (?:took|takes|got|caught|nailed|grabbed|entered|bought|sold|shorted|longed|traded|won|lost|made|banked) /
const GOT_OUT = / (?:out|covered|closed|exited|sold|stopped|flat|tp|cut) /
/** A side by name, in what he says of a trade. */
/** "The 9:40 one", "another at 9:40": a trade more, on the side of the one before it. */
const NEXT_ONE = / (?:the|another|other|second|next) (?:#t (?:one|trade)|(?:one |trade )?(?:at |around )?#t) /
const BY_ITS_TIME = /(?<![^ ])(?:the|my|that|this) #t (?:[\w#]+ ){0,3}?(?:long|short)(?![^ ])/
const NAMES_A_SIDE = / (?:longs?|shorts?|bought|sold|longed|shorted) /
/** One trade by parts of it, and not one after another. */
const IN_PARTS = / (?:add|added|adding|avg|average|averaged|scaled|half|more|partials?) /
const WISHES = / (?:want|wanna|need|would like|hoping|hope) /
/** An idea that came to nothing. */
const NEVER_WAS = / (?:long|short) (?:idea|setup|plan) (?:.* )?(?:invalidated|(?:never|didnt|before it) (?:trigger|triggered|set up)) /
/** "The copier skipped the short on one account", "short 7327 stop 7332": his, whatever stands before it. */
const STILL_HIS = / (?:copier|pa|accounts?|accts?|evals?) (?:[^ ]+ ){0,2}?(?:skipped|missed|didnt|never) | (?:long|short) (?:.* )?stop #p /
const ONE_OF_HIS = / (?:first|second|third|fourth|last|only) (?:one|trade) /

/** A stretch with the marks right behind it, which would else be left over. */
function withMarks(text: string, { start, end }: Span): Span {
  while (end < text.length && /[^\p{L}\p{N}\s]/u.test(text[end]!)) end++
  return { start, end }
}

/** The pieces with these words taken out of them; null where a trade or a setup would be left with none. */
function without(pieces: readonly DayPiece[], span: Span, text: string): DayPiece[] | null {
  const out: DayPiece[] = []
  for (const piece of pieces) {
    if (!piece.spans.some((own) => own.start < span.end && span.start < own.end)) { out.push(piece); continue }
    if (piece.to.type === 'passed') return null
    const spans = piece.spans.flatMap((own) => (own.start < span.end && span.start < own.end
      ? [{ start: own.start, end: Math.min(own.end, span.start) }, { start: Math.max(own.start, span.end), end: own.end }].map((part) => trimmed(text, part)).filter((part) => part.end > part.start)
      : [own]))
    if (spans.length > 0) out.push({ ...piece, spans, text: spans.map((own) => text.slice(own.start, own.end)).join(' ') })
    else if (piece.to.type !== 'day') return null
  }
  return out
}

/** The trade whose words these are gives the later half of them to another; null where they are too few. */
function inTwo(pieces: readonly DayPiece[], span: Span, text: string, index: number, least = 2): DayPiece[] | null {
  const whose = pieces.find((piece) => piece.to.type === 'new' && piece.spans.some((own) => own.start < span.end && span.start < own.end))
  const own = whose?.spans.find((one) => one.start < span.end && span.start < one.end)
  if (!whose || !own) return null
  const gaps = [...text.slice(own.start, own.end).matchAll(/\s+/g)].map((gap) => ({ at: own.start + gap.index, to: own.start + gap.index + gap[0].length }))
  const gap = gaps[gaps.length >> 1]
  if (!gap || gaps.length < least) return null
  const halved = whose.spans.flatMap((one) => (one === own ? [{ start: own.start, end: gap.at }] : [one]))
  const kept = { ...whose, spans: halved, text: halved.map((one) => text.slice(one.start, one.end)).join(' ') }
  return [...pieces.map((piece) => (piece === whose ? kept : piece)), { spans: [{ start: gap.to, end: own.end }], text: text.slice(gap.to, own.end), to: { type: 'new', index }, why: [], sure: true }]
}

function trimmed(text: string, { start, end }: Span): Span {
  while (start < end && /\s/.test(text[start]!)) start++
  while (end > start && /\s/.test(text[end - 1]!)) end--
  return { start, end }
}
