/**
 * The day reader (docs/trade-journal/DAY.md 4.2): one write-up of a day, typed fast and in the
 * order things happened, becomes pieces, each belonging to one trade or to the day.
 * Deterministic and local: scan.ts finds the words, numbers and clauses, tell.ts decides which
 * trade each clause tells, made.ts reads the trades the journal does not have.
 *
 * Every character that is not white space ends up in exactly one piece, as typed.
 */
import { momentOf } from '../time'
import { wordTrade, type RawTrade } from './made'
import { clausesOf, factsOf, levelOf, tokenize, type Clause } from './scan'
import { tell, type Known, type Target } from './tell'
import type { DayContext, DayPiece, DayReading, DayTrade, PieceWhy, WordTrade } from './types'

const WHY_ORDER: readonly PieceWhy[] = ['ordinal', 'time', 'price', 'side', 'size', 'cue', 'order', 'carry']
const OWN: readonly PieceWhy[] = ['ordinal', 'time', 'price', 'side', 'size']

const clockMinute = (ms: number, offset: number): number => ((Math.floor(ms / 60_000 + offset) % 1440) + 1440) % 1440

/** How far the journal's clock is ahead of UTC at noon of the day, in minutes; 0 for a day that is not a date. */
export function zoneOffsetOn(day: string, zone: string): number {
  const noon = momentOf(day, 720, zone)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match || !Number.isFinite(noon)) return 0
  return Math.round((Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) - noon) / 60_000)
}

export function readDay(text: string, trades: readonly DayTrade[], context: DayContext): DayReading {
  const sorted = trades.map((trade, at) => ({ trade, at })).sort((a, b) => (a.trade.tIn ?? Infinity) - (b.trade.tIn ?? Infinity) || a.at - b.at).map((item) => item.trade)
  const toks = tokenize(text, context.speller ?? null)
  if (toks.length === 0) return { pieces: [], made: [], clock: null, silent: sorted.map((trade) => trade.id) }
  const knownPrices = sorted.flatMap((trade) => [trade.entry, trade.exit]).filter((value): value is number => value !== null)
  const family = context.instrument === 'NQ' || context.instrument === 'MNQ' ? 'NQ' : context.instrument === 'ES' || context.instrument === 'MES' ? 'ES' : null
  const facts = factsOf(toks, levelOf(toks, knownPrices, family))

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
    entry: trade.entry, exit: trade.exit, direction: trade.direction, contracts: trade.contracts, hasWords: trade.hasWords,
    inMin: clock !== null && trade.tIn !== null ? clockMinute(trade.tIn, clock) : null,
    outMin: clock !== null && trade.tOut !== null ? clockMinute(trade.tOut, clock) : null
  }))

  const clauses = clausesOf(text, toks, facts)
  const told = tell(clauses, known, clock !== null)
  const targets = told.targets

  // The trades made from words, in the order told. One whose In and Out are a known trade's is that trade.
  const journalOffset = zoneOffsetOn(context.day, context.zone)
  const shift = clock === null ? 0 : journalOffset - clock
  const toJournal = (min: number | null): number | null => (min === null ? null : (((min + shift) % 1440) + 1440) % 1440)
  const own = (target: Target): Clause[] => clauses.filter((clause) => sameTarget(targets[clause.i]!, target))
  const raws: RawTrade[] = []
  const madeOf = new Map<number, number>()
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
    const raw = wordTrade(own(target), toks, before)
    const same = raw.entry !== null && raw.exit !== null ? known.findIndex((trade) => trade.entry === raw.entry && trade.exit === raw.exit && (raw.direction === null || trade.direction === null || trade.direction === raw.direction)) : -1
    if (same >= 0) {
      for (const item of own(target)) targets[item.i] = { type: 'trade', j: same }
      told.unsure.add(same)
      before = known[same]!.outMin ?? known[same]!.inMin
      continue
    }
    madeOf.set(target.n, raws.length)
    raws.push(raw)
    before = raw.exitMin ?? raw.entryMin ?? before
  }
  const made: WordTrade[] = raws.map((raw, index) => ({ index, direction: raw.direction, contracts: raw.contracts, entry: raw.entry, exit: raw.exit, entryMin: toJournal(raw.entryMin), exitMin: toJournal(raw.exitMin), outcome: raw.outcome }))

  // Pieces: a trade's clauses together (one span per stretch); the day's, stretch by stretch.
  const pieces: DayPiece[] = []
  const pieceOf = (indexes: number[], to: DayPiece['to'], unsure: boolean): DayPiece => {
    const spans: DayPiece['spans'] = []
    const why = new Set<PieceWhy>()
    let lastIndex = -2
    for (const i of indexes) {
      const clause = clauses[i]!
      if (i === lastIndex + 1) spans[spans.length - 1]!.end = clause.to
      else spans.push({ start: clause.from, end: clause.to })
      lastIndex = i
      for (const kind of told.why[i]!) why.add(kind)
    }
    const placed = OWN.some((kind) => why.has(kind))
    if (to.type !== 'day' && !placed) why.add('order')
    return { spans, text: spans.map((span) => text.slice(span.start, span.end)).join(' '), to, why: to.type === 'day' ? [] : WHY_ORDER.filter((kind) => why.has(kind)), sure: to.type === 'day' || (placed && !unsure) }
  }
  const byKey = new Map<string, { to: DayPiece['to']; indexes: number[]; unsure: boolean }>()
  let dayRun: number[] = []
  const closeDay = (): void => {
    if (dayRun.length > 0) pieces.push(pieceOf(dayRun, { type: 'day' }, false))
    dayRun = []
  }
  for (const clause of clauses) {
    const target = targets[clause.i]!
    if (target.type === 'day') {
      dayRun.push(clause.i)
      continue
    }
    closeDay()
    const key = target.type === 'trade' ? `t${target.j}` : `n${target.n}`
    const held = byKey.get(key)
    if (held) held.indexes.push(clause.i)
    else byKey.set(key, { to: target.type === 'trade' ? { type: 'trade', id: sorted[target.j]!.id } : { type: 'new', index: madeOf.get(target.n)! }, indexes: [clause.i], unsure: target.type === 'trade' && told.unsure.has(target.j) })
  }
  closeDay()
  for (const item of byKey.values()) pieces.push(pieceOf(item.indexes, item.to, item.unsure))
  pieces.sort((a, b) => a.spans[0]!.start - b.spans[0]!.start)
  const spoken = new Set(pieces.map((piece) => (piece.to.type === 'trade' ? piece.to.id : '')))
  return { pieces, made, clock, silent: sorted.filter((trade) => !spoken.has(trade.id)).map((trade) => trade.id) }
}

function sameTarget(a: Target, b: Target): boolean {
  return a.type === b.type && (a.type === 'day' || (a.type === 'trade' && b.type === 'trade' && a.j === b.j) || (a.type === 'new' && b.type === 'new' && a.n === b.n))
}
