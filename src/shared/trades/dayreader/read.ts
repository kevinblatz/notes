/**
 * The day reader (docs/trade-journal/DAY.md 4.2): one write-up of a day, typed fast and in the
 * order things happened, becomes pieces, each belonging to one trade or to the day.
 * Deterministic and local: scan.ts finds the words, numbers and clauses, tell.ts decides which
 * trade each clause tells, made.ts reads the trades the journal does not have.
 *
 * A setup he saw and did not take (reading/pass.ts) is no trade: its words are taken out before the
 * trades are told, so neither its price nor its side can move one, and they make a piece of their own.
 * So are the words that are not his (reading/whose.ts): a friend's trade, what a bot called, "we", a
 * replay. They stay with the day. What he only asks or supposes ("did i short 7320?", "if i held ...")
 * makes no trade and moves none, but stays beside the trade it is about. A plan and his levels (ahead.ts) stay with the day.
 *
 * A line that puts another right (reading/correction.ts) is no trade either. It goes to the trade it
 * puts right: one told before it in these words, which is then told with the new value, or the one
 * trade of the day that holds the old one. With none, or two, it stays with the day.
 *
 * Every character that is not white space ends up in exactly one piece, as typed.
 */
import { byResult } from '../../reading/byResult'
import { readCorrections, type Correction, type CorrectionReading, type Edit } from '../../reading/correction'
import { readPasses, type Pass } from '../../reading/pass'
import { readUndone, tookAfterAll, type Undone } from '../../reading/undone'
import { namesOf, whichSetup, type SetupTold } from '../../reading/sameSetup'
import { whoseWords, type WhoseSpan } from '../../reading/whose'
import { momentOf } from '../time'
import type { Hundredths } from '../types'
import { aheadIn } from './ahead'
import { asWritten, NO_TRADE, wordTrade, type RawTrade } from './made'
import { marketOf, namedThatDay } from './market'
import { clausesOf, factsOf, levelOf, tokenize, type Clause, type Tok } from './scan'
import { settle } from './settle'
import { onceMore, sameTarget, tell, type Known, type Target } from './tell'
import { togetherIn, type ListTrade, type Tally, type Together } from './together'
import type { DayContext, DayPiece, DayReading, DayTrade, PieceWhy, WordPass, WordTrade } from './types'
import { bothTold } from './ways'

const WHY_ORDER: readonly PieceWhy[] = ['ordinal', 'time', 'price', 'side', 'size', 'cue', 'order', 'carry']
/** What places words on a trade by itself; a side does when no other trade of the day has it. */
const OWN: readonly PieceWhy[] = ['ordinal', 'time', 'price', 'size']

const clockMinute = (ms: number, offset: number): number => ((Math.floor(ms / 60_000 + offset) % 1440) + 1440) % 1440

/** How far the journal's clock is ahead of UTC at noon of the day, in minutes; 0 for a day that is not a date. */
export function zoneOffsetOn(day: string, zone: string): number {
  const noon = momentOf(day, 720, zone)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match || !Number.isFinite(noon)) return 0
  return Math.round((Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) - noon) / 60_000)
}

/** Two tellings of one setup are no further apart than this: a point of a level (four of the Nasdaq's), a quarter of an hour. */
const nearLevel = (a: Hundredths, b: Hundredths): boolean => Math.abs(a - b) <= (a >= 1_000_000 ? 400 : 100)
const NEAR_MINUTES = 15
/** A setup with a side, a level or a name of its own is kept, and one he comes back to with its time or how far it went; "had one more, didnt take it" says none, and stays with the day. */
const saysWhat = (pass: Pass): boolean => pass.when === true || pass.side !== null || pass.price !== null || pass.keys.length > 0 || (pass.told === 'known' && (pass.minute !== null || pass.after !== null))

/** His words with what he put right in its place: "out 7311. typo, out 7317" tells the Out as 7317. */
function putRight(toks: Tok[], edits: readonly Edit[]): Tok[] {
  if (edits.length === 0) return toks
  const by = new Map(edits.map((edit) => [edit.at, edit]))
  return toks.map((tok) => {
    const edit = by.get(tok.from)
    if (!edit) return tok
    if (edit.kind === 'price') return { ...tok, value: (edit.now as number) / 100, whole: (edit.now as number) % 100 === 0 }
    if (edit.kind === 'size') return { ...tok, value: edit.now as number }
    if (edit.kind === 'time') return tok.kind === 'num' ? { ...tok, value: Math.floor((edit.now as number) / 60) * 100 + ((edit.now as number) % 60) } : { ...tok, min: edit.now as number }
    return edit.kind === 'side' ? { ...tok, w: `${edit.now}${/ed$/.test(tok.w) ? 'ed' : /s$/.test(tok.w) ? 's' : ''}` } : tok
  })
}

/** "Oops, long 7304 out 7313" after a box with "long 7304 out 7311": that trade told again, which puts right what differs, and is no other one. */
function toldAgain(right: CorrectionReading, trades: readonly DayTrade[]): CorrectionReading {
  const dead = [...right.dead]
  const open = [...right.open]
  for (const { from, to, side, prices } of right.again) {
    const same = trades.filter((trade) => (side === null || trade.direction === side) && prices.some(({ role, value }) => (role === 'entry' || role === 'exit') && trade[role] === value))
    const differ = same.length === 1 ? prices.filter(({ role, value }) => same[0]![role] !== null && same[0]![role] !== value) : []
    if (differ.length === 0) continue
    open.push(...differ.map(({ role, value }) => ({ kind: 'price' as const, role, was: same[0]![role] ?? null, now: value, ordinal: null, from, to })))
    if (!dead.some((span) => span.from === from)) dead.push({ from, to, why: 'fix' })
  }
  return { ...right, dead, open }
}

export function readDay(text: string, given: readonly DayTrade[], context: DayContext): DayReading {
  const trades = given.filter((trade) => !trade.missed)
  const sorted = trades.map((trade, at) => ({ trade, at })).sort((a, b) => (a.trade.tIn ?? Infinity) - (b.trade.tIn ?? Infinity) || a.at - b.at).map((item) => item.trade)
  const typed = tokenize(text, context.speller ?? null)
  const right = toldAgain(readCorrections(text, { speller: context.speller ?? null, toks: typed, day: context.day }), sorted)
  const toks = putRight(typed, right.edits)
  if (toks.length === 0) return { pieces: [], made: [], passed: [], clock: null, silent: sorted.map((trade) => trade.id) }
  const knownPrices = sorted.flatMap((trade) => [trade.entry, trade.exit]).filter((value): value is number => value !== null)
  const family = context.instrument === 'NQ' || context.instrument === 'MNQ' ? 'NQ' : context.instrument === 'ES' || context.instrument === 'MES' ? 'ES' : null
  const whoseIn = whoseWords(text, { speller: context.speller ?? null, toks })
  const byHow = byResult(toks)
  // The setups he let go, by the token: which of them its word belongs to, or 'day' for one that is asked, practised or of another day.
  const { passes: letGone, held, first, account } = readPasses(text, { speller: context.speller ?? null, instrument: context.instrument, prices: knownPrices, toks, written: context.written, day: true, known: { whose: whoseIn, results: byHow } })
  // "Froze on the 7330 short, shouldve cut it sooner", "the 9:20 short i overthought": said as often of a trade he is in. Where the
  // day has that one, they are its words, and nothing was let go.
  const itsTrade = (pass: Pass): boolean => {
    if (!pass.soft || pass.another || (pass.side === null && pass.price === null)) return false
    // Written before he got into that one: it is of another.
    const own = pass.spans.map((span) => context.written?.filter((one) => one.from < span.to && span.from < one.to) ?? [])
    const by = own.every((lines) => lines.length > 0 && lines.every((one) => one.at !== undefined)) ? Math.max(...own.flat().map((one) => one.at!)) : Infinity
    const near = (trade: DayTrade): boolean => pass.minute === null || (trade.tIn !== null && context.offsets.some((offset) => Math.abs((clockMinute(trade.tIn!, offset) % 720) - (pass.minute! % 720)) <= NEAR_MINUTES))
    const fits = sorted.filter((trade) => (pass.side === null || trade.direction === null || trade.direction === pass.side) && (pass.price === null || (trade.entry !== null && nearLevel(pass.price, trade.entry))) && near(trade) && !(trade.tIn !== null && trade.tIn > by + 60_000))
    if (fits.some((trade) => tells(trade, pass.spans))) return false
    return pass.price === null && pass.minute === null ? fits.length === 1 : fits.length > 0
  }
  /** Words that stand in a trade told by words alone: that one, placed again with more. */
  const squeezed = (words: string): string => words.replace(/\s+/g, ' ').trim()
  function tells(trade: DayTrade, spans: Pass['spans']): boolean {
    const own = squeezed(spans.map((span) => text.slice(span.from, span.to)).join(' '))
    return trade.said !== undefined && own !== '' && squeezed(trade.said).includes(own)
  }
  const passes = letGone.filter((pass) => !itsTrade(pass))
  const undone = undoneOf(readUndone(text, { speller: context.speller ?? null, toks }), sorted, context.offsets)
  const whose = whoseIn(context.day)
  const notHis = whose.filter((span) => span.who !== 'asked' && span.who !== 'supposed')
  const read = factsOf(toks, levelOf(toks, knownPrices, family))
  const ahead = aheadIn(toks, read, knownPrices)
  const passOf: Array<number | undefined> = []
  /** The tokens of a stretch of the words. */
  const inside = (span: { from: number; to: number }): number[] => {
    let [low, high] = [0, toks.length]
    while (low < high) {
      const mid = (low + high) >> 1
      if (toks[mid]!.from < span.from) low = mid + 1
      else high = mid
    }
    const own: number[] = []
    for (let i = low; i < toks.length && toks[i]!.to <= span.to; i++) own.push(i)
    return own
  }
  passes.forEach((pass, at) => pass.spans.forEach((span) => inside(span).forEach((i) => { passOf[i] ??= at })))
  const goneTo = toks.map((tok, i): number | 'day' | 'undone' | `fix${number}` | null => {
    const inside = (span: { from: number; to: number }): boolean => tok.from >= span.from && tok.to <= span.to
    if (undone && inside(undone)) return undone.how === 'letGo' ? 'undone' : 'day'
    // A line that puts another right, by its place among them; a trade he took back stays with the day.
    const fix = right.dead.findIndex(inside)
    if (fix >= 0) return right.dead[fix]!.why === 'fix' ? `fix${fix}` : 'day'
    const at = passOf[i] ?? -1
    return at >= 0 ? (saysWhat(passes[at]!) ? at : 'day') : held.some(inside) || notHis.some(inside) || ahead[i] ? 'day' : null
  })
  const notTaken = [...passes.flatMap((pass) => pass.spans), ...held]
  const letGo = toks.map(() => false)
  for (const span of notTaken) for (const i of inside(span)) letGo[i] = true
  /** Where words of a setup let go begin or end, and with them where any stretch of the words does. */
  const edges = new Set(toks.flatMap((_, i) => (i > 0 && letGo[i] !== letGo[i - 1] ? [i] : [])))
  const told = read.filter((fact) => goneTo[fact.tok] === null && ![...right.notThat, ...first].some((span) => toks[fact.tok]!.from >= span.from && toks[fact.tok]!.to <= span.to))
  // Asked or supposed: nothing of a trade, unless it names a price of one he has ("why did i close the 7304 long so early?").
  const names = (span: WhoseSpan): boolean => told.some((fact) => fact.kind === 'price' && knownPrices.includes(fact.value) && toks[fact.tok]!.from >= span.from && toks[fact.tok]!.to <= span.to)
  const thought = whose.filter((span) => !notHis.includes(span) && !names(span))
  const onlyThought = toks.map(() => false)
  for (const span of thought) for (const i of inside(span)) onlyThought[i] = true
  // Beside a line that only puts another right, a number is no trade by itself: "makes it a 4 pt stop".
  const loneFix = new Set(right.open.map((fix) => toks.find((tok) => tok.from >= fix.from)!.line).filter((line) => told.filter((fact) => toks[fact.tok]!.line === line && (fact.kind === 'price' || fact.kind === 'side')).length < 2))
  const facts = told.filter((fact) => !onlyThought[fact.tok] && !loneFix.has(toks[fact.tok]!.line))

  // The clock his times are on: the one on which the most trades have a minute he wrote.
  const times = facts.filter((fact) => fact.kind === 'time')
  const fits = (offset: number): number =>
    sorted.filter((trade) =>
      [trade.tIn, trade.tOut].some((ms) => ms !== null && times.some((time) => time.kind === 'time' && (time.fixed ? time.min === clockMinute(ms, offset) : time.min % 720 === clockMinute(ms, offset) % 720)))
    ).length
  let clock: number | null = null
  let most = 0
  for (const offset of context.offsets) {
    const count = fits(offset)
    if (count > most) {
      most = count
      clock = offset
    }
  }
  const known: Known[] = sorted.map((trade) => ({
    entry: trade.entry, exit: trade.exit, direction: trade.direction, contracts: trade.contracts, hasWords: trade.hasWords, said: trade.said !== undefined,
    inMin: clock !== null && trade.tIn !== null ? clockMinute(trade.tIn, clock) : null,
    outMin: clock !== null && trade.tOut !== null ? clockMinute(trade.tOut, clock) : null
  }))

  // The trades are told by the clauses that are left, as if the setups let go had not been written.
  const cuts = new Set(toks.flatMap((_, i) => (i > 0 && (goneTo[i] !== goneTo[i - 1] || letGo[i] !== letGo[i - 1] || onlyThought[i] !== onlyThought[i - 1]) ? [i] : [])))
  // What he tells of several trades in one go: lists, a tally, words said once for all of them.
  const together = togetherIn(toks, facts, (i) => goneTo[i] !== null || onlyThought[i]! || loneFix.has(toks[i]!.line))
  const owner = ownersOf(together, toks)
  toks.forEach((_, i) => {
    if (i > 0 && owner[i] !== owner[i - 1]) cuts.add(i)
  })
  const mood = moodsIn(context.config)
  const every = clausesOf(text, toks, facts, cuts).map((clause) => (onlyThought[clause.t0] ? { ...clause, cue: null, took: false, closing: false, entryWord: false, words: '' } : { ...clause, mood: mood.test(clause.words) }))
  // "Lost one forcing a long that never set up": his side and how it went tell a trade, with no number at all.
  const results = byHow.filter(({ side }) => goneTo[side] === null && !onlyThought[side])
  const clauses = every.filter((clause) => goneTo[clause.t0] === null).map((clause, i) => {
    const own = results.find(({ side }) => side >= clause.t0 && side < clause.t1)
    if (!own) return { ...clause, i }
    // (Where the day has one on that side, or any, "that short" and "the 9:20 long" may still be it.)
    const points = sorted.some((trade) => trade.direction === own.direction) ? clause.points : null
    return { ...clause, i, side: clause.side ?? own.direction, took: true, entryWord: true, points, pointsAt: sorted.length > 0 ? clause.pointsAt : null, dayCue: false, closing: clause.closing || own.outcome !== null }
  })
  const placed = placeShared(together, owner, clauses, toks, sorted, known, clock !== null)
  // A clock no trade of his is near: another trade's. Told by words alone they are on his clock; the file's may be told on any he writes in.
  const awayFrom = (time: { min: number; fixed: boolean }, offset: number, near: number): boolean => sorted.every((trade) => [trade.tIn, trade.tOut].every((ms) => {
    const span = time.fixed ? 1440 : 720
    const gap = ms === null ? near : (((time.min - clockMinute(ms, offset)) % span) + span) % span
    return Math.min(gap, span - gap) >= near
  }))
  const byWords = sorted.every((trade) => trade.said !== undefined)
  const isApart = (time: { min: number; fixed: boolean }): boolean => (byWords ? awayFrom(time, zoneOffsetOn(context.day, context.zone), NEAR_MINUTES) : context.offsets.every((offset) => awayFrom(time, offset, 2 * NEAR_MINUTES)))
  const apart = new Set(clock === null && sorted.some((trade) => trade.tIn !== null) ? times.flatMap((time) => (time.kind === 'time' && isApart(time) ? [time.tok] : [])) : [])
  const story = tell(clauses, known, clock !== null, placed.pins, apart)
  const targets = story.targets
  turnedAway(clauses, targets, story.why, edges)

  // The trades made from words, in the order told. One whose In and Out are a known trade's is that trade.
  const journalOffset = zoneOffsetOn(context.day, context.zone)
  const shift = clock === null ? 0 : journalOffset - clock
  const toJournal = (min: number | null): number | null => (min === null ? null : (((min + shift) % 1440) + 1440) % 1440)
  const own = (target: Target): Clause[] => clauses.filter((clause) => sameTarget(targets[clause.i]!, target))
  const raws: RawTrade[] = []
  const markets: Array<WordTrade['market']> = []
  const traded = { ...context, usual: namedThatDay(toks, clauses, context.usual) }
  const madeOf = new Map<number, number>()
  const make = (n: number, raw: RawTrade): void => {
    madeOf.set(n, raws.length)
    raws.push(raw)
    const words = own({ type: 'new', n })
    const market = marketOf(toks, words, [raw.entry, raw.exit], together.all.market, traded)
    // "Long again, out for a win": most likely in the market of the long before it.
    const same = market?.from === 'default' && words[0] && onceMore(clauses, words[0]) ? [...sorted.filter((trade) => trade.direction === raw.direction).map((trade) => trade.market), ...raws.flatMap((other, index) => (other !== raw && other.direction === raw.direction ? [markets[index]?.key ?? null] : []))] : []
    markets.push(same.length > 0 && same[0] && same.every((key) => key === same[0]) ? { key: same[0], from: 'default' } : market)
    before = raw.exitMin ?? raw.entryMin ?? before
  }
  let before: number | null = null
  const seen = new Set<string>()
  for (const clause of clauses) {
    const target = targets[clause.i]!
    if (target.type === 'day') continue
    const key = target.type === 'trade' ? `t${target.j}` : `n${target.n}`
    if (seen.has(key)) continue
    seen.add(key)
    if (target.type === 'trade') {
      const trade = known[target.j]!
      // On the clock he writes in when it is known, else on the journal's.
      const at = sorted[target.j]!.tOut ?? sorted[target.j]!.tIn
      before = trade.outMin ?? trade.inMin ?? (at === null ? null : clockMinute(at, journalOffset))
      continue
    }
    // Of a list, all its trades at once, in its order.
    const several = placed.made.find((list) => list.some((one) => one.n === target.n))
    if (several) {
      for (const one of several) {
        seen.add(`n${one.n}`)
        make(one.n, one.raw)
      }
      continue
    }
    const raw = filled(wordTrade(own(target).filter((clause) => !placed.pins.has(clause.i)), toks, before), placed.fills.get(target.n))
    const twin = (trade: { entry: Hundredths | null; exit: Hundredths | null; direction: RawTrade['direction'] }): boolean =>
      raw.entry !== null && raw.exit !== null && trade.entry === raw.entry && trade.exit === raw.exit && (raw.direction === null || trade.direction === null || trade.direction === raw.direction)
    const same = known.findIndex(twin)
    if (same >= 0) {
      for (const item of own(target)) targets[item.i] = { type: 'trade', j: same }
      story.unsure.add(same)
      before = known[same]!.outMin ?? known[same]!.inMin
      continue
    }
    // Told a second time, at the same prices, no other time and no word of a new one: the trade he told before.
    const again = clause.cue !== null || clause.row ? -1 : raws.findIndex((trade) => trade.group === null && twin(trade) && (raw.entryMin === null || trade.entryMin === null || trade.entryMin === raw.entryMin))
    if (again >= 0) {
      const first = [...madeOf].find(([, index]) => index === again)![0]
      for (const item of own(target)) targets[item.i] = { type: 'new', n: first }
      continue
    }
    // Told in passing first, and then in full: "a short 7326 that i got out of.. wait, that one came first. short 7326 stopped 7329".
    const begun = clause.cue !== null ? -1 : raws.findIndex((trade) => trade.group === null && trade.direction !== null && trade.direction === raw.direction && trade.entry !== null && trade.entry === raw.entry && raw.exit !== null
      && trade.exit === null && trade.outcome === null && trade.r === null && (raw.entryMin === null || trade.entryMin === null || trade.entryMin === raw.entryMin))
    if (begun >= 0) {
      const had = raws[begun]!
      raws[begun] = { ...raw, contracts: had.contracts ?? raw.contracts, entryMin: had.entryMin ?? raw.entryMin }
      const first = [...madeOf].find(([, index]) => index === begun)![0]
      for (const item of own(target)) targets[item.i] = { type: 'new', n: first }
      continue
    }
    make(target.n, raw)
  }
  for (const [n, index] of madeOf) raws[index]!.direction ??= sideOfSeveral(own({ type: 'new', n }), toks)
  // "Got smoked on a long": lost, in a word that only tells it beside the side he was on.
  for (const [n, index] of madeOf) if (raws[index]!.entry === null && raws[index]!.exit === null) raws[index]!.outcome ??= results.find(({ side, outcome }) => outcome !== null && own({ type: 'new', n }).some((clause) => side >= clause.t0 && side < clause.t1))?.outcome ?? null
  // "Long 7304 out 7311 and again at 7306 out 7314": in one breath, the same side as the one before it.
  for (const [n, index] of madeOf) {
    const [first] = own({ type: 'new', n })
    const last = first && clauses.findLast((clause) => clause.i < first.i && targets[clause.i]!.type !== 'day')
    // "Same thing again, higher", "one more at 7341": as the one before it, a sentence on too.
    const alike = /^(?:(?:and|then|so|but|i|did|took|the|had) )*(?:same (?:idea|thing|trade|setup|spot|play|level|side|entry|one|again)|one more)\b/.test(first?.words ?? '')
    if (raws[index]!.direction !== null || !last || (last.sentence !== first.sentence && !alike) || !(alike || /^(?:(?:and|then|so|i|went|got|back|in|did|took|it|same) )*(?:again|back in)\b/.test(first.words)) || first.verb !== null) continue
    const target = targets[last.i]!
    raws[index]!.direction = target.type === 'trade' ? known[target.j]!.direction : target.type === 'new' ? raws[madeOf.get(target.n) ?? -1]?.direction ?? null : null
  }
  forAll(raws, markets, together, placed.sizes)
  // A setup let go told again is the one the day has, by the same rule as one told twice in these words (reading/sameSetup.ts).
  const waiting = given.filter((trade) => trade.missed)
  const minuteIn = (ms: number | null): number | null => (ms === null ? null : clockMinute(ms, journalOffset))
  const had = passes.length === 0 ? [] : waiting.map((trade): SetupTold => {
    const [told] = trade.said === undefined ? [] : readPasses(trade.said, { speller: context.speller ?? null, instrument: context.instrument }).passes
    return { side: trade.direction, price: trade.entry, minute: minuteIn(trade.tIn), names: told?.names ?? namesOf(trade.keys ?? []), told: told?.told ?? 'plain' }
  })
  const passed: WordPass[] = []
  const lift: string[] = undone?.how === 'gone' ? [undone.id] : []
  // "Ok took it. 7318 out 7311", after a box with "too nervous for the 7319 short": he took that one after all.
  const after = raws.length === 1 && raws[0]!.group === null ? tookAfterAll(text, { speller: context.speller ?? null, toks }) : null
  if (after) {
    const [raw] = raws as [RawTrade]
    const it = waiting.filter((trade) => trade.said !== undefined && (raw.direction === null || trade.direction === null || trade.direction === raw.direction) && raw.entry !== null && trade.entry !== null && Math.abs(raw.entry - trade.entry) <= (raw.entry >= 1_000_000 ? 4000 : 1000))
    if (it.length === 1) {
      lift.push(it[0]!.id)
      raw.direction ??= it[0]!.direction
    }
  }
  // "Missed two longs today": those the day has are among them, each once, and the ones told by themselves have theirs first.
  const thatDay = new Set<number>()
  const passTo: Array<DayPiece['to'] | null> = passes.map(() => null)
  const goesTo = (pass: Pass): DayPiece['to'] | null => {
    if (!saysWhat(pass)) return null
    const minute = toJournal(pass.minute)
    const which = pass.counted ? had.findIndex(({ side }, i) => !thatDay.has(i) && (side === null || pass.side === null || side === pass.side)) : whichSetup(had, { side: pass.side, price: pass.price, minute, names: pass.names, told: pass.told })
    if (which >= 0) {
      thatDay.add(which)
      return { type: 'trade', id: waiting[which]!.id }
    }
    // Kept as a trade once, by an older reading of the same words.
    const old = pass.counted ? undefined : given.find((trade) => !trade.missed && tells(trade, pass.spans))
    if (old) return { type: 'trade', id: old.id }
    passed.push({ index: passed.length, side: pass.side, price: pass.price, minute, market: pass.market, why: pass.why, ...(pass.after !== null ? { after: pass.after } : {}), ...(pass.counted ? { counted: true } : {}) })
    return { type: 'passed', index: passed.length - 1 }
  }
  for (const counted of [false, true]) passes.forEach((pass, at) => { if (!!pass.counted === counted) passTo[at] = goesTo(pass) })
  // Where each line that puts another right goes.
  const holds = (trade: DayTrade, fix: Correction): boolean => {
    if (fix.was === null) return false
    if (fix.kind === 'side') return trade.direction === fix.was
    if (fix.kind === 'size') return trade.contracts === fix.was
    if (fix.kind === 'market') return trade.market === fix.was
    if (fix.kind === 'time') return [fix.role === 'exit' ? null : trade.tIn, fix.role === 'entry' ? null : trade.tOut].some((ms) => ms !== null && clockMinute(ms, clock ?? journalOffset) % 720 === (fix.was as number) % 720)
    const by = { entry: trade.entry, exit: trade.exit, stop: trade.stop, target: trade.target }
    return fix.role === null ? Object.values(by).includes(fix.was as number) : by[fix.role] === fix.was
  }
  const fixesOf = new Map<string, Correction[]>()
  const fixTo = right.dead.map((span): Target => {
    const inside = (at: number): boolean => at >= span.from && at < span.to
    const edit = right.edits.find((one) => inside(one.by))
    const clause = edit && clauses.find((one) => one.from <= edit.at && edit.at < one.to)
    if (clause) return targets[clause.i]!
    const own = right.open.filter((fix) => inside(fix.from))
    // "The one i missed at 9:20 was a short not a long": it puts that one right, and no trade he took.
    if (passes.some((pass) => pass.spans.some((one) => one.from < span.from && (one.to >= span.to || (one.to <= span.from && /^[\s,;:–—-]*(?:(?:it|that|and|which)\s+)*$/i.test(text.slice(one.to, span.from))))))) return { type: 'day' }
    const fits = sorted.flatMap((trade, j) => (own.length > 0 && own.every((fix) => (fix.ordinal === null || fix.ordinal === j + 1 || sorted.length < fix.ordinal) && holds(trade, fix)) ? [j] : []))
    if (fits.length !== 1) return { type: 'day' }
    fixesOf.set(sorted[fits[0]!]!.id, [...(fixesOf.get(sorted[fits[0]!]!.id) ?? []), ...own])
    return { type: 'trade', j: fits[0]! }
  })
  // What he says after it on its line, with nothing of a trade in it, goes with it: "fat finger".
  for (const clause of clauses) {
    if (targets[clause.i]!.type !== 'day' || !loneFix.has(toks[clause.t0]!.line)) continue
    const before = right.dead.findLastIndex((span) => span.why === 'fix' && span.to <= toks[clause.t0]!.from && toks.find((tok) => tok.from >= span.from)!.line === toks[clause.t0]!.line)
    if (before >= 0) targets[clause.i] = fixTo[before]!
  }
  right.dead.forEach((span, k) => {
    if (span.why === 'fix' && fixTo[k]!.type === 'day' && k > 0 && loneFix.has(toks.find((tok) => tok.from >= span.from)!.line) && !right.open.some((fix) => fix.from === span.from)) fixTo[k] = fixTo[k - 1]!
  })
  const made: WordTrade[] = raws.map((raw, index) => ({ index, direction: raw.direction, contracts: raw.contracts, entry: raw.entry, exit: raw.exit, entryMin: toJournal(raw.entryMin), exitMin: toJournal(raw.exitMin), outcome: raw.outcome, r: raw.r, market: markets[index]!, group: raw.group && { ...raw.group, from: toJournal(raw.group.from), to: toJournal(raw.group.to) } }))
  // A side is evidence of a trade's own only when no other trade of the day has it.
  const sides = [...known, ...raws].map((trade) => trade.direction)
  const onlySide = (to: DayPiece['to']): boolean => {
    const side = to.type === 'trade' ? sorted.find((trade) => trade.id === to.id)?.direction : to.type === 'new' ? raws[to.index]!.direction : null
    return !!side && sides.filter((other) => other === side).length === 1
  }

  // Pieces: a trade's clauses together (one span per stretch); the day's, stretch by stretch.
  const pieces: DayPiece[] = []
  const pieceOf = (indexes: number[], to: DayPiece['to'], unsure: boolean): DayPiece => {
    const spans: DayPiece['spans'] = []
    const why = new Set<PieceWhy>()
    let lastIndex = -2
    for (const i of indexes) {
      const clause = every[i]!
      if (i === lastIndex + 1) spans[spans.length - 1]!.end = clause.to
      else spans.push({ start: clause.from, end: clause.to })
      lastIndex = i
      for (const kind of whyOf.get(clause.t0) ?? []) why.add(kind)
    }
    const given = to.type === 'day' || indexes.every((i) => goneTo[every[i]!.t0] !== null)
    const own = OWN.some((kind) => why.has(kind)) || (why.has('side') && onlySide(to))
    if (!given && !own) why.add('order')
    return { spans, text: spans.map((span) => text.slice(span.start, span.end)).join(' '), to, why: given ? [] : WHY_ORDER.filter((kind) => why.has(kind)), sure: given || (own && !unsure) }
  }
  const whyOf = new Map(clauses.map((clause) => [clause.t0, story.why[clause.i]!]))
  const targetOf = new Map(clauses.map((clause) => [clause.t0, targets[clause.i]!]))
  const byKey = new Map<string, { to: DayPiece['to']; indexes: number[]; unsure: boolean; cue?: DayPiece['cue'] }>()
  let dayRun: number[] = []
  const closeDay = (): void => {
    if (dayRun.length > 0) pieces.push(pieceOf(dayRun, { type: 'day' }, false))
    dayRun = []
  }
  for (const clause of every) {
    const gone = goneTo[clause.t0]!
    const target: Target = typeof gone === 'string' && gone !== 'day' ? fixTo[Number(gone.slice(3))]! : targetOf.get(clause.t0) ?? { type: 'day' }
    if (typeof gone === 'number' || gone === 'undone') {
      closeDay()
      const to: DayPiece['to'] = gone === 'undone' ? { type: 'trade', id: undone!.id } : passTo[gone]!
      const key = to.type === 'trade' ? `m${to.id}` : `p${gone}`
      const had = byKey.get(key)
      if (had) had.indexes.push(clause.i)
      else {
        const says = typeof gone === 'number' ? passes[gone]!.firstCue ?? passes[gone]!.cue : null
        byKey.set(key, { to, indexes: [clause.i], unsure: false, ...(says ? { cue: { start: says.from, end: says.to } } : {}) })
      }
      continue
    }
    if (target.type === 'day') {
      dayRun.push(clause.i)
      continue
    }
    closeDay()
    const key = target.type === 'trade' ? `t${target.j}` : `n${target.n}`
    const had = byKey.get(key)
    if (had) had.indexes.push(clause.i)
    else byKey.set(key, { to: target.type === 'trade' ? { type: 'trade', id: sorted[target.j]!.id } : { type: 'new', index: madeOf.get(target.n)! }, indexes: [clause.i], unsure: target.type === 'trade' && story.unsure.has(target.j) })
  }
  closeDay()
  // "Missed two longs today": the second is told in the very words of the first.
  passes.forEach((pass, at) => {
    const to = passTo[at]
    if (!pass.counted || to?.type !== 'passed' || byKey.has(`p${at}`)) return
    const indexes = every.flatMap((clause) => (pass.spans.some((span) => clause.from >= span.from && clause.to <= span.to) ? [clause.i] : []))
    if (indexes.length > 0) byKey.set(`p${at}`, { to, indexes, unsure: false, cue: { start: pass.cue.from, end: pass.cue.to } })
  })
  for (const { indexes, to, unsure, cue } of byKey.values()) pieces.push({ ...pieceOf(indexes, to, unsure), ...(cue ? { cue } : {}) })
  for (const piece of pieces) if (piece.to.type === 'trade' && fixesOf.has(piece.to.id)) piece.fixes = fixesOf.get(piece.to.id)!
  for (const [key, { to, indexes }] of byKey) {
    const piece = key.startsWith('m') && to.type === 'trade' && sorted.some((trade) => trade.id === to.id) ? pieces.find((one) => one.to === to && one.spans[0]!.start === every[indexes[0]!]!.from) : undefined
    if (piece) piece.letGo = true
  }
  pieces.sort((a, b) => a.spans[0]!.start - b.spans[0]!.start)
  const spoken = new Set(pieces.map((piece) => (piece.to.type === 'trade' ? piece.to.id : '')))
  if (account && given.length === 0 && right.dead.length === 0 && !undone) {
    const settled = settle(pieces, made, account, toks, text, marketOf(toks, [], [], together.all.market, { ...context, usual: namedThatDay(toks, clauses, context.usual) }), together.lists.length > 0)
    return { ...settled, passed, clock, silent: [] }
  }
  return { pieces, made, passed, clock, silent: sorted.filter((trade) => !spoken.has(trade.id) && !lift.includes(trade.id)).map((trade) => trade.id), ...(lift.length > 0 ? { lift } : {}) }
}

/**
 * The one trade his words tell, when they tell one and nothing else, and where its In and its Out stand. The quick box asks here where its
 * own rules leave one of the two without a part, so that a line reads the same in both boxes: "bought 2 mes 7302 sold 7312".
 */
export function oneTold(text: string, context: Pick<DayContext, 'day' | 'instrument' | 'speller'>): { trade: WordTrade; entry: number; exit: number; cued: boolean } | null {
  const { made, passed } = readDay(text, [], { ...context, zone: 'UTC', offsets: [0], config: { states: [] } })
  const trade = made[0]
  if (made.length !== 1 || passed.length > 0 || !trade || trade.group !== null || trade.entry === null || trade.exit === null || trade.direction === null) return null
  const toks = tokenize(text, context.speller ?? null)
  const prices = toks.filter((tok) => tok.kind === 'num')
  const entry = prices.find((tok) => Math.round(tok.value * 100) === trade.entry)
  const exit = prices.findLast((tok) => Math.round(tok.value * 100) === trade.exit)
  return entry && exit && entry !== exit ? { trade, entry: entry.from, exit: exit.from, cued: bothTold(toks, entry.i, exit.i) } : null
}

/** The one trade told by his words that he takes back ("i didnt take the 902 short", "delete that, didnt happen"), and what of it stays. Never one the file has; with none that fits, or two, null. */
function undoneOf(read: readonly Undone[], trades: readonly DayTrade[], offsets: readonly number[]): { from: number; to: number; how: Undone['how']; id: string } | null {
  if (!read.some((one) => one.plain)) return null
  const fits = trades.filter((trade) => trade.said !== undefined && read.every((one) =>
    (one.side === null || trade.direction === null || trade.direction === one.side) && (one.price === null || [trade.entry, trade.exit].some((price) => price !== null && nearLevel(price, one.price!)))
    && (one.minute === null || [trade.tIn, trade.tOut].some((ms) => ms !== null && offsets.some((offset) => Math.abs((clockMinute(ms, offset) % 720) - (one.minute! % 720)) <= 2)))))
  return fits.length === 1 ? { from: read[0]!.from, to: read[read.length - 1]!.to, how: read[0]!.how, id: fits[0]!.id } : null
}

/**
 * "short 7340 out 7333. froze on the long at 7318. felt sick after": what follows a setup let go, and names
 * nothing of a trade, is not the earlier trade's. It stays with the day, unless it tells how a trade ended or
 * that he took one, or the words go back to that trade after it.
 */
function turnedAway(clauses: readonly Clause[], targets: Target[], why: ReadonlyArray<ReadonlySet<PieceWhy>>, edges: ReadonlySet<number>): void {
  if (edges.size === 0) return
  const carried = (i: number): boolean => targets[i]!.type !== 'day' && ![...why[i]!].some((kind) => kind !== 'carry')
  for (const clause of clauses) {
    if (!carried(clause.i) || clause.closing || clause.took) continue
    let last = clause.i - 1
    while (last >= 0 && (targets[last]!.type === 'day' || carried(last))) last--
    if (last < 0 || !sameTarget(targets[last]!, targets[clause.i]!)) continue
    const from = clauses[last]!.t1
    if (![...edges].some((edge) => edge >= from && edge <= clause.t0)) continue
    const next = clauses.find((other) => other.i > clause.i && targets[other.i]!.type !== 'day' && !carried(other.i))
    if (next && sameTarget(targets[next.i]!, targets[clause.i]!)) continue
    targets[clause.i] = { type: 'day' }
  }
}

// ---------------------------------------------------------------- several trades in one go

/** Which trade of a list, which tally, or that it is said for all, by the token; null for the rest. */
type Owner = { list: number; trade: number } | { tally: number } | 'all' | 'sizes'
function ownersOf(together: Together, toks: readonly Tok[]): Array<Owner | null> {
  const owner = new Array<Owner | null>(toks.length).fill(null)
  together.lists.forEach((list, index) => {
    const of = new Map(list.trades.flatMap((trade, k) => trade.toks.map((tok) => [tok, { list: index, trade: k }] as const)))
    // The words between two of them go with the one before; those that lead up to the first, with the first.
    let at = 0
    while (at < list.toks.length) {
      const sentence = toks[list.toks[at]!]!.sentence
      const run: number[] = []
      while (at < list.toks.length && toks[list.toks[at]!]!.sentence === sentence) run.push(list.toks[at++]!)
      let now = of.get(run.find((tok) => of.has(tok)) ?? -1) ?? null
      for (const tok of run) {
        now = of.get(tok) ?? now
        owner[tok] ??= now
      }
    }
  })
  together.tallies.forEach((tally, index) => {
    const mine = { tally: index }
    for (let tok = tally.t0; tok < tally.t1; tok++) owner[tok] ??= mine
  })
  for (const tok of together.all.toks) owner[tok] ??= 'all'
  for (const tok of together.sizes?.toks ?? []) owner[tok] ??= 'sizes'
  return owner
}

interface Placed {
  /** Where the clauses of the lists, the tallies and the words for all of them go. */
  pins: Map<number, Target>
  /** The trades they make, a list at a time: `n` is their number as a new trade. */
  made: Array<Array<{ n: number; raw: RawTrade }>>
  /** What a list says of a trade told by itself. */
  fills: Map<number, ListTrade>
  /** Of how many trades, from the first told, its sizes are; 0 when they are of none. */
  sizes: number
}

/** Numbers of the trades told together, clear of those tell.ts gives out. */
const TOGETHER = 1000

/**
 * A list as long as the trades told one by one (or that the file has, when it agrees with how each went) is of those. A tally of as
 * many is of those too, and says nothing new. Otherwise they are trades of their own, where the words keep them apart from the ones
 * told by themselves ("after that ...", another time); where they do not, or the file has the day's trades, they are the day's.
 */
function placeShared(together: Together, owner: ReadonlyArray<Owner | null>, clauses: readonly Clause[], toks: readonly Tok[], sorted: readonly DayTrade[], known: readonly Known[], hasClock: boolean): Placed {
  const placed: Placed = { pins: new Map(), made: [], fills: new Map(), sizes: 0 }
  const of = clauses.map((clause) => owner[clause.t0] ?? null)
  if (of.every((one) => one === null)) return placed
  const day: Target = { type: 'day' }
  const alone = (withSizes: boolean): ReturnType<typeof tell> => tell([...clauses], known, hasClock, new Map(of.flatMap((one, i) => (one !== null && (withSizes || one !== 'sizes') ? [[i, day] as const] : []))))
  let told = alone(true)
  // As many sizes as trades told, up to where he says them or in all.
  const sizes = known.length === 0 ? together.sizes?.values.length ?? 0 : 0
  const upTo = told.groups.filter((group) => group[0]! < of.indexOf('sizes')).length
  placed.sizes = sizes > 0 && [upTo, told.groups.length, ...together.lists.map((list) => list.trades.length)].includes(sizes) ? sizes : 0
  if (!placed.sizes && together.sizes !== null) told = alone(false)
  of.forEach((one, i) => {
    if (one !== null && (one !== 'sizes' || placed.sizes)) placed.pins.set(i, day)
  })
  const copy = [...toks]
  const groups = told.groups.map((group, n) => ({ n, first: group[0]!, raw: wordTrade(group.map((i) => clauses[i]!), copy, null) }))
  const agree = (a: unknown, b: unknown): boolean => a === null || b === null || a === undefined || b === undefined || a === b
  const how = (raw: { entry: Hundredths | null; exit: Hundredths | null; direction: RawTrade['direction']; outcome: DayTrade['outcome'] | RawTrade['outcome'] }): RawTrade['outcome'] => {
    if (raw.direction === null || raw.entry === null || raw.exit === null) return raw.outcome
    const points = (raw.exit - raw.entry) * (raw.direction === 'long' ? 1 : -1)
    return points > 0 ? 'win' : points < 0 ? 'loss' : 'breakeven'
  }
  /** The trades told by themselves stand apart from what starts at clause `first`: those after it open anew, and so does it after those before. */
  const apart = (first: number): boolean => {
    const next = groups.find((group) => group.first > first)
    return (!groups.some((group) => group.first < first) || clauses[first]!.cue !== null) && (!next || clauses[next.first]!.cue !== null || clauses[next.first]!.ordinal !== null)
  }
  let n = TOGETHER
  together.lists.forEach((list, index) => {
    const mine = of.flatMap((one, i) => (one !== null && typeof one === 'object' && 'list' in one && one.list === index ? [{ i, trade: one.trade }] : []))
    const first = mine[0]?.i
    if (first === undefined) return
    const priced = list.trades.every((trade) => trade.entry !== undefined)
    if (known.length > 0 && priced) {
      // Each by where he got in.
      const at = list.trades.map((trade) => sorted.findIndex((one) => one.entry !== null && nearLevel(one.entry, trade.entry!) && agree(one.direction, trade.direction) && agree(one.outcome, trade.outcome)))
      if (at.every((j, k) => j >= 0 && at.indexOf(j) === k)) for (const { i, trade } of mine) placed.pins.set(i, { type: 'trade', j: at[trade]! })
      return
    }
    if (known.length > 0) {
      const fits = list.trades.length === sorted.length && list.trades.every((trade, j) => trade.outcome === sorted[j]!.outcome && agree(trade.direction, sorted[j]!.direction))
      if (fits) for (const { i, trade } of mine) placed.pins.set(i, { type: 'trade', j: trade })
      return
    }
    const before = groups.filter((group) => group.first < first)
    const theirs = [before, groups].find((these) => these.length === list.trades.length && these.every((group, k) => agree(how(group.raw), list.trades[k]!.outcome) && agree(group.raw.direction, list.trades[k]!.direction)))
    if (theirs) {
      for (const { i, trade } of mine) placed.pins.set(i, { type: 'new', n: theirs[trade]!.n })
      theirs.forEach((group, k) => placed.fills.set(group.n, list.trades[k]!))
      return
    }
    if (list.alone) return
    // "Won the first two, lost the last. ... the last one was 6931 to 6934": one of the list, told again by its place in it.
    const placeOf = (group: (typeof groups)[number]): number => {
      const { sentence, ordinal } = clauses[group.first]!
      return ordinal ?? (clauses.some((clause) => clause.last && clause.sentence === sentence && clause.i <= group.first) ? list.trades.length : 0)
    }
    const places = groups.map((group) => placeOf(group) - 1)
    const fitsAt = (k: number, raw: RawTrade): boolean => {
      const said = list.trades[k]
      return !!said && agree(raw.direction, said.direction) && agree(how({ ...raw, direction: raw.direction ?? said.direction }), said.outcome)
    }
    const named = places.filter((k) => k >= 0)
    const within = named.length > 0 && new Set(named).size === named.length && places.every((k, g) => (k >= 0 ? fitsAt(k, groups[g]!.raw) : clauses[groups[g]!.first]!.cue !== null))
    if (groups.length > 0 && !within && !priced && !apart(first)) return
    const from = n
    n += list.trades.length
    const numbers = list.trades.map((_, k) => (within && places.includes(k) ? groups[places.indexOf(k)]!.n : from + k))
    for (const { i, trade } of mine) placed.pins.set(i, { type: 'new', n: numbers[trade]! })
    placed.made.push(list.trades.map((trade, k) => ({ n: numbers[k]!, raw: filled(within && places.includes(k) ? groups[places.indexOf(k)]!.raw : NO_TRADE, trade) })))
  })
  together.tallies.forEach((tally, index) => {
    const mine = of.flatMap((one, i) => (one !== null && typeof one === 'object' && 'tally' in one && one.tally === index ? [i] : []))
    const first = mine[0]
    if (first === undefined || known.length > 0) return
    const before = groups.filter((group) => group.first < first).length
    if ([before, groups.length - before, groups.length].includes(tally.count)) return
    const inside = (min: number | null): boolean => min !== null && min >= asWritten(tally.from!) && min <= asWritten(tally.to!)
    if (groups.length > 0 && !apart(first) && !(tally.from !== null && groups.every((group) => group.raw.entryMin !== null && !inside(group.raw.entryMin)))) return
    for (const i of mine) placed.pins.set(i, { type: 'new', n })
    placed.made.push([{ n, raw: tallied(tally) }])
    n++
  })
  return placed
}

const tallied = (tally: Tally): RawTrade => ({
  ...NO_TRADE, direction: tally.direction, contracts: tally.contracts,
  group: { count: tally.count, winners: tally.winners, losers: tally.losers, from: tally.from && asWritten(tally.from), to: tally.to && asWritten(tally.to) }
})

/** What a list says of a trade, where the trade's own words say nothing. */
function filled(raw: RawTrade, said: ListTrade | undefined): RawTrade {
  if (!said) return raw
  const numbers = raw.direction !== null && raw.entry !== null && raw.exit !== null
  return { ...raw, direction: raw.direction ?? said.direction, entryMin: raw.entryMin ?? (said.min && asWritten(said.min)), outcome: raw.outcome ?? (numbers ? null : said.outcome), r: raw.r ?? said.r, entry: raw.entry ?? said.entry ?? null, exit: raw.exit ?? said.exit ?? null }
}

/** "Two shorts, 6940 to 6933 and 6938 to 6941": the side its sentence says of several, last before it. Not "after the longs" or "no shorts". */
function sideOfSeveral(own: readonly Clause[], toks: readonly Tok[]): RawTrade['direction'] {
  if (own.length === 0 || own.some((clause) => clause.sentence !== own[0]!.sentence)) return null
  const ahead = toks.slice(0, own[0]!.t0).filter((tok) => tok.sentence === toks[own[0]!.t0]!.sentence)
  const at = ahead.findLastIndex((tok) => /^(?:long|short)(?:s|ed|ing)?$/.test(tok.w))
  const several = /^(long|short)s$/.exec(ahead[at]?.w ?? '')
  return several && !ahead.slice(Math.max(0, at - 3), at).some((tok) => /^(?:the|no|not|without|after|other|these|those|their|his|if)$/.test(tok.w)) ? (several[1] as 'long' | 'short') : null
}

/** What he says once for all of them goes on every trade that says nothing else of it: "3 micros on both", "all longs". */
function forAll(raws: RawTrade[], markets: ReadonlyArray<WordTrade['market']>, together: Together, sizes: number): void {
  const { all } = together
  const inOrder = raws.length >= sizes && raws.slice(0, sizes).every((raw) => raw.group === null)
  // "2 cons on both": of the two that say none of their own.
  const size = all.pair && raws.length > 2 && raws.filter((raw) => raw.contracts === null).length !== 2 ? null : all.contracts
  raws.forEach((raw, k) => {
    if (raw.direction === null && all.direction !== null && (!all.both || raws.length === 2)) raw.direction = all.direction
    if (raw.contracts === null && inOrder && k < sizes) raw.contracts = together.sizes!.values[k] ?? null
    raw.contracts ??= all.each.get(markets[k]?.key ?? '') ?? size
  })
}

// ---------------------------------------------------------------- how he felt

const moods = new WeakMap<object, RegExp>()
/** His words for how he felt, from his own list of states, and "felt". */
function moodsIn(config: DayContext['config']): RegExp {
  let mood = moods.get(config.states)
  if (!mood) {
    const words = config.states.filter((state) => !state.archived).flatMap((state) => [state.name, ...state.aliases]).map((word) => word.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean)
    mood = new RegExp(`\\b(?:${['felt', 'feeling', 'feelings', ...words].join('|')})\\b`)
    moods.set(config.states, mood)
  }
  return mood
}
