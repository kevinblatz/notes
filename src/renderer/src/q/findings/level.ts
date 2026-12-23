/**
 * What Q may call a pattern, and the words for it. "So far", "best", "worst", "works better" and
 * "too close to call" are said nowhere in Q but from here (tests/unit/q-verdict-words.test.ts), so no
 * screen and no answer can claim more than his trades allow.
 *
 * Four levels:
 *   count    the counts alone, without a word on which is better. Needs nothing.
 *   early    "so far": the cut passed the luck gate (luck.ts), with 10 trades on each side over 4 days.
 *   holds    "best", "worst", "works better": 30 on each side over 5 days, and the trades since it was
 *            first early say the same in money and in wins, 10 of them on each side over 4 days.
 *   faded    it was told, and the newer trades point the other way: "I told you …. The last 14 say no."
 * Money and wins that point opposite ways are said just so, and nothing is called better.
 *
 * Q looks only when his trades reach a set number (looksAt): looking every night would find something
 * false sooner or later. Each look is taken with the trades as they were then, one after another, so a
 * journal read for the first time gets the levels it would have had all along, and any day in the past
 * can be read as it stood that day (`upTo`).
 *
 *   findingsOf(table, limits, options)  the patterns, and two ways to ask about others (Findings)
 *   reading(…)                          the same, in pieces, for the window's idle moments
 *   verdict, leader, soFar, faded       what may be said of one; '' when nothing may
 *   onlySoFar, callsAt                  the caution about few trades, and what a best needs
 *   one, bestWas, worstWas              one trade or one day out of some: a fact, not a pattern
 */
import { chooseBasis, moneyOf, totals, type Observation } from '../insights/model'
import { MIN_SAMPLE, enoughGroup, wilson } from '../sample'
import { ownCuts, searchCuts, sidesOf, type Cut, type Kind, type Limits } from './cuts'
import { SIDE_DAYS, SIDE_MIN, lookAt, scoreBeside, scoresOf, type Look, type Score, type Sides } from './luck'
import type { DayKey } from '@shared/trades/types'
import type { Row, Table } from './table'

export type Level = 'count' | 'early' | 'holds' | 'faded'
/** The levels there is something to say at. */
export type Told = Exclude<Level, 'count'>

/** One side of a cut. Figures are worked out from its ids (insights/model.ts `totals`), so a number and the trades it opens never differ. */
export interface Side {
  /** As it stands inside a sentence: "longs", "after 10", "Mondays". */
  name: string
  /** Newest first. */
  ids: string[]
  days: number
}

export interface Finding {
  /** The cut (cuts.ts): no words. */
  id: string
  version: number
  level: Level
  /** One of his own limits: tell these first. */
  own: boolean
  /** The trades the cut is about, and the ones they are weighed against. */
  a: Side
  b: Side
  /** A setup's cut: the trades with no setup written. Counted apart, never as "without". */
  apart: Side | null
  /** The side that does better, in money and in wins; null: neither may be named, and `why` says why. */
  leads: 'a' | 'b' | null
  /** few: not enough to say anything · close: it was looked at and nothing stood out · split: money and wins point opposite ways. */
  why: 'few' | 'close' | 'split' | null
  /** split: the side with fewer wins and more money. faded: the side that led when it was told. */
  side: 'a' | 'b' | null
  /** Side `a` lost money: without that nothing is a worst. */
  lost: boolean
  /** It rests on words he mostly wrote after the trades. */
  late: boolean
  /** The day it was first early, and the trades since. */
  seen: DayKey | null
  newer: { a: Side; b: Side } | null
}

/** A level a cut reached, and the day of the look that gave it. */
export interface Step {
  day: DayKey
  level: Level
}

export interface Findings {
  /** Early, holding and faded, each pattern once: his own limits first, then what was known before the trade, then what he wrote after it. */
  list: Finding[]
  /** Two groups of trades he asks about, held to the same bar as Q's own list. */
  weigh(a: Iterable<string>, b: Iterable<string>, names: readonly [string, string]): Finding
  /** The best and the worst of a kind: "best setup", "worst weekday". In both, side `a` is the one meant. */
  rank(kind: Kind): { best: Finding | null; worst: Finding | null; why: 'few' | 'close' | null }
  /** Every cut that is early, holds or faded now, folded or not: what the ledger keeps. */
  found: Array<{ id: string; version: number; seen: DayKey; level: Told }>
  /** Every level each cut has had, oldest first. */
  steps: ReadonlyMap<string, Step[]>
  /** The last day read; null when there is no trade. */
  upTo: DayKey | null
}

/** What Q kept of its patterns (ledger.ts), as far as a level needs it. */
export interface Held {
  /** The last day it had read, the time before. */
  ran: DayKey | null
  /** By id and version (`keyOf`): the day it was first seen, and whether he was told. */
  rows: ReadonlyMap<string, { firstSeen: DayKey; told: boolean }>
}
export const keyOf = (cut: { id: string; version: number }): string => `${cut.id}@${cut.version}`

export interface Options {
  held?: Held
  /** Read as it stood at the end of this day. */
  upTo?: DayKey
  /** The names of the setups his notes prove he had in mind before a trade (table.ts `knownWhen`). */
  words?: (row: Row) => ReadonlySet<string>
}

/** Once in a hundred journals: the luck a pattern may have, in each of the two lists. */
export const GATE = 0.01
/** The newer trades by themselves: a cut nobody had to search for. */
const AGREE = 0.1
/** At a later look, more luck than this in all his trades and Q lets it go. */
const GONE = 0.2
/** A pattern with this share of its trades on one side of a stronger one is that one told again, unless it passes the gate there too. */
const SAME_TRADES = 0.7

/** The numbers of trades at which Q looks, up to `trades` of them. */
export function looksAt(trades: number): number[] {
  const sizes: number[] = []
  for (let size = 40, i = 0; size <= trades; i++) {
    sizes.push(size)
    size = [60, 90, 135, 200, 300, 450, 675][i] ?? Math.round(size * 1.5)
  }
  return sizes
}

/** The trades up to one of those numbers, to the end of that day. */
interface Taken {
  day: DayKey
  count: number
  look: Look
  scores: ReadonlyMap<string, Score | null>
  /** The largest score luck gave on the search list, flip by flip. */
  largest: Float64Array
}

type Way = -1 | 0 | 1
const way = (n: number): Way => (n > 0 ? 1 : n < 0 ? -1 : 0)

/** Which side did better among some trades, in wins and in money, one contract each. */
interface Tally {
  a: number
  b: number
  /** Enough on both sides to say so. */
  told: boolean
  /** Thirty on both sides, over five days. */
  many: boolean
  wins: Way
  money: Way
}

function tally(rows: readonly Row[], sides: Sides, from: number, to: number): Tally {
  const side = () => ({ n: 0, known: 0, wins: 0, made: 0, days: new Set<DayKey>() })
  const [b, a] = [side(), side()]
  for (let i = from; i < to; i++) {
    const at = sides[i]!
    const row = rows[i]!
    if (at < 0 || row.unit === null) continue
    const into = at ? a : b
    into.n++
    into.made += row.unit
    into.days.add(row.day)
    if (row.outcome !== null) into.known++
    if (row.outcome === 'win') into.wins++
  }
  return {
    a: a.n,
    b: b.n,
    told: a.n >= SIDE_MIN && b.n >= SIDE_MIN && a.days.size >= SIDE_DAYS && b.days.size >= SIDE_DAYS,
    many: enoughGroup(a.n, a.days.size) && enoughGroup(b.n, b.days.size),
    // Compared in whole numbers: 6 of 9 and 4 of 6 are the same.
    wins: a.known && b.known ? way(a.wins * b.known - b.wins * a.known) : 0,
    money: a.n && b.n ? way(a.made / a.n - b.made / b.n) : 0
  }
}

/** A cut as the looks left it. */
interface Track {
  cut: Cut
  sides: Sides
  level: Level
  /** 1: its own trades did better when it was found; -1: the other side. */
  leads: Way
  /** How strong it was at the last look. */
  z: number
  seen: DayKey | null
  /** The day after which trades are newer: when it was found, or when it held. */
  since: DayKey | null
  /** It could be looked at the last time. */
  looked: boolean
  steps: Step[]
}

export function* reading(table: Table, limits: Limits = {}, { held, upTo, words }: Options = {}): Generator<void, Findings, void> {
  const rows = upTo === undefined ? table.rows : table.rows.filter((row) => row.day <= upTo)
  // Only a trade whose result for one contract is known can be weighed; the others count in the figures.
  const weighed = rows.filter((row) => row.unit !== null)
  const last = rows.at(-1)?.day ?? null
  const own = ownCuts(limits)
  const cuts = new Map<string, Cut>()
  const sides = new Map<string, Sides>()
  const known = (cut: Cut): Sides => {
    if (!sides.has(cut.id)) {
      cuts.set(cut.id, cut)
      sides.set(cut.id, sidesOf(cut, weighed))
    }
    return sides.get(cut.id)!
  }

  const taken: Taken[] = []
  for (const size of looksAt(weighed.length)) {
    const day = weighed[size - 1]!.day
    if (day === taken.at(-1)?.day) continue
    let count = size
    while (count < weighed.length && weighed[count]!.day === day) count++
    const seen = weighed.slice(0, count)
    const look = lookAt(seen, size)
    const scores = new Map<string, Score | null>()
    const weigh = (list: readonly Cut[]): Float64Array => {
      const found = scoresOf(look, list.map((cut) => ({ sides: known(cut), across: cut.across })))
      list.forEach((cut, i) => scores.set(cut.id, found.scores[i]!))
      return found.largest
    }
    weigh(own)
    taken.push({ day, count, look, scores, largest: weigh(searchCuts(seen, table.names)) })
    yield
  }

  /** The number of trades up to the end of a day. */
  const through = (day: DayKey, limit = weighed.length): number => {
    let to = limit
    while (to > 0 && weighed[to - 1]!.day > day) to--
    return to
  }
  /** The luck of one cut by itself among some trades. */
  const alone = (of: readonly Row[], at: Sides, across?: boolean): Score | null => (of.length === 0 ? null : scoresOf(lookAt(of, of.length), [{ sides: at, across }]).scores[0]!)

  /** The day a pattern counts as found: never earlier than Q did find it, or than he set the limit. */
  const found = (cut: Cut, day: DayKey): DayKey => {
    const later = (a: DayKey, b: DayKey): DayKey => (a > b ? a : b)
    const kept = held?.rows.get(keyOf(cut))
    if (kept) return later(kept.firstSeen, day)
    if (cut.since) return later(cut.since, day)
    // A limit from who knows when may have been picked by looking at these very trades. And one that shows up
    // in days Q had read without it comes from words he added since, or from trades put right.
    if (cut.since === null || (held?.ran && day <= held.ran)) return last!
    return day
  }

  const walk = (cut: Cut, at: Sides, scoreAt: (look: Taken) => Score | null): Track => {
    const track: Track = { cut, sides: at, level: 'count', leads: 0, z: 0, seen: null, since: null, looked: false, steps: [] }
    const go = (level: Level, day: DayKey): void => {
      track.level = level
      track.steps.push({ day, level })
    }
    for (const look of taken) {
      const score = scoreAt(look)
      track.looked = score !== null
      // Told once, then dropped.
      if (track.level === 'faded') go('count', look.day)
      if (track.level === 'early' || track.level === 'holds') {
        const from = through(track.since!, look.count)
        const newer = tally(weighed, at, from, look.count)
        if (newer.told && newer.wins === -track.leads && newer.money === -track.leads) {
          go('faded', look.day)
          continue
        }
        if (!score || score.luck > GONE || way(score.z) !== track.leads) {
          go('count', look.day)
          continue
        }
        track.z = score.z
        if (track.level !== 'early' || !newer.told || newer.wins !== track.leads || newer.money !== track.leads) continue
        const all = tally(weighed, at, 0, look.count)
        if (!all.many || all.wins !== track.leads || all.money !== track.leads) continue
        const fresh = alone(weighed.slice(from, look.count), at.subarray(from, look.count), cut.across)
        if (!fresh || fresh.luck > AGREE || way(fresh.z) !== track.leads) continue
        track.since = look.day
        go('holds', look.day)
        continue
      }
      if (!score || score.luck > GATE) continue
      track.leads = way(score.z)
      track.z = score.z
      track.seen = track.since = found(cut, look.day)
      go('early', look.day)
    }
    // Read as of a day before Q had found it.
    if (track.seen !== null && track.seen > last! && track.level !== 'count') track.level = 'count'
    return track
  }

  const tracks: Track[] = []
  for (const cut of cuts.values()) {
    if (!taken.some((look) => (look.scores.get(cut.id)?.luck ?? 1) <= GATE)) continue
    // A setup can leave the list of the ones he writes most; it is held to the same bar all the same.
    const beside = (look: Taken): Score | null => (look.scores.has(cut.id) ? look.scores.get(cut.id)! : scoreBeside(look.look, { sides: known(cut), across: cut.across }, look.largest))
    tracks.push(walk(cut, known(cut), beside))
  }
  yield

  const basis = chooseBasis(table.journal, rows.map((row) => row.seen))
  const of = moneyOf(rows.map((row) => row.seen).reverse(), basis)
  const figures = (some: readonly Row[]) => totals(some.map((row) => row.seen), basis, of)
  const sideOf = (name: string, some: readonly Row[]): Side => ({ name, ids: some.map((row) => row.id).reverse(), days: new Set(some.map((row) => row.day)).size })
  /** Whether the words a pattern rests on were mostly written once the trades were over. */
  const late = (tags: readonly string[] | undefined, some: readonly Row[]): boolean =>
    !!tags && some.filter((row) => tags.every((tag) => words?.(row).has(table.names.get(tag) ?? ''))).length * 2 < some.length

  /** The finding of a cut as his trades stand now, in the names given. */
  const tell = (track: Track, names: readonly [string, string] = [track.cut.a, track.cut.b]): Finding => {
    const { cut } = track
    const on = rows.map(cut.side)
    const [a, b] = [rows.filter((_, i) => on[i] === true), rows.filter((_, i) => on[i] === false)]
    const now = tally(weighed, track.sides, 0, weighed.length)
    const [shownA, shownB] = [figures(a), figures(b)]
    // The dollars he sees are his size and all his accounts; a word that did not fit them would read as a mistake.
    const shown = shownA.mean === null || shownB.mean === null ? now.money : way(shownA.mean - shownB.mean)
    const told = !!held?.rows.get(keyOf(cut))?.told
    const newer = track.since === null || track.level === 'count' ? null : rows.map((row, i) => (row.day > track.since! ? i : -1)).filter((i) => i >= 0)
    const turned = newer && tally(weighed, track.sides, through(track.since!), weighed.length)
    // Between two looks: newer trades that already say the opposite take the word away before the next look does.
    const against = !!turned && turned.told && turned.wins === -track.leads && turned.money === -track.leads
    const level: Level = track.level === 'faded' ? (told ? 'faded' : 'count') : against ? 'count' : track.level
    const finding: Finding = {
      id: cut.id,
      version: cut.version,
      level,
      own: cut.own,
      a: sideOf(names[0], a),
      b: sideOf(names[1], b),
      apart: cut.tags ? sideOf('no setup written', rows.filter((_, i) => on[i] === null)) : null,
      leads: null,
      why: null,
      side: null,
      lost: shownA.total !== null && shownA.total < 0,
      late: late(cut.tags, a),
      seen: level === 'count' ? null : track.seen,
      newer: level === 'count' || !newer ? null : { a: sideOf(names[0], newer.filter((i) => on[i] === true).map((i) => rows[i]!)), b: sideOf(names[1], newer.filter((i) => on[i] === false).map((i) => rows[i]!)) }
    }
    if (level === 'faded') return { ...finding, side: track.leads > 0 ? 'a' : 'b' }
    if (level === 'count') {
      const ranges = [shownA, shownB].map((side) => wilson(side.wins, side.known))
      const overlap = ranges[0]![0] <= ranges[1]![1] && ranges[1]![0] <= ranges[0]![1]
      // A gap this wide that luck still explains is not close, and not told either: only the counts are.
      return { ...finding, why: track.looked && overlap ? 'close' : 'few' }
    }
    if (now.wins && shown && now.wins !== shown) return { ...finding, why: 'split', side: shown > 0 ? 'a' : 'b' }
    if (now.wins !== track.leads || shown !== track.leads || now.money !== track.leads) return { ...finding, why: 'close' }
    return { ...finding, leads: track.leads > 0 ? 'a' : 'b' }
  }

  const strongest = (a: Track, b: Track): number => Number(b.level === 'holds') - Number(a.level === 'holds') || Math.abs(b.z) - Math.abs(a.z) || (a.cut.id < b.cut.id ? -1 : 1)
  const alive = tracks.filter((track) => track.level !== 'count')
  const told = new Map(alive.map((track) => [track, tell(track)]))
  const standing = alive.filter((track) => told.get(track)!.level !== 'count' && (told.get(track)!.leads || told.get(track)!.why === 'split')).sort((a, b) => Number(b.cut.own) - Number(a.cut.own) || strongest(a, b))

  /** Whether `weaker` is `stronger` over again: most of its trades sit on one side of it, and it shows nothing of its own there. */
  const same = (stronger: Track, weaker: Track): boolean =>
    [1, 0].some((side) => {
      const mine = weighed.map((_, i) => i).filter((i) => weaker.sides[i] === 1)
      if (mine.filter((i) => stronger.sides[i] === side).length < SAME_TRADES * mine.length) return false
      const inside = weighed.map((_, i) => i).filter((i) => stronger.sides[i] === side)
      const score = alone(inside.map((i) => weighed[i]!), Int8Array.from(inside, (i) => weaker.sides[i]!), weaker.cut.across)
      return !score || score.luck > GATE
    })
  const kept: Track[] = []
  for (const track of standing) if (!kept.some((stronger) => same(stronger, track))) kept.push(track)
  yield

  const turned = alive.filter((track) => told.get(track)!.level === 'faded')
  const list = [...kept.sort((a, b) => Number(b.cut.own) - Number(a.cut.own) || Number(told.get(a)!.late) - Number(told.get(b)!.late) || strongest(a, b)), ...turned.sort(strongest)].map((track) => told.get(track)!)
  const flipped = (f: Finding): Finding => {
    const [a, b] = [f.b, f.a]
    const over = (side: Finding['leads']): Finding['leads'] => (side === null ? null : side === 'a' ? 'b' : 'a')
    const total = figures(rows.filter((row) => new Set(a.ids).has(row.id))).total
    return { ...f, a, b, leads: over(f.leads), side: over(f.side), lost: total !== null && total < 0, newer: f.newer && { a: f.newer.b, b: f.newer.a } }
  }

  return {
    list,
    weigh(first, second, names) {
      const [a, b] = [new Set(first), new Set(second)]
      const asked = (row: Row): boolean | null => (a.has(row.id) === b.has(row.id) ? null : a.has(row.id))
      const at = sidesOf({ side: asked }, weighed)
      // The same question as one of the lists': the same answer. Trades that cut leaves out make no difference to that.
      for (const track of [...tracks, ...own.filter((cut) => !tracks.some((held) => held.cut === cut)).map((cut) => walk(cut, known(cut), (look) => look.scores.get(cut.id) ?? null))])
        for (const turn of [false, true]) if (track.sides.some((side) => side >= 0) && track.sides.every((side, i) => side < 0 || at[i] === (turn ? 1 - side : side))) return turn ? flipped(tell(track, [names[1], names[0]])) : tell(track, names)
      const cut: Cut = { id: 'asked', version: 1, own: false, kind: 'side', a: names[0], b: names[1], side: asked }
      return tell(walk(cut, at, (look) => scoreBeside(look.look, { sides: at }, look.largest)))
    },
    rank(kind) {
      const of = alive.filter((track) => track.cut.kind === kind && told.get(track)!.leads !== null).sort(strongest)
      const each = of.map((track) => ({ track, finding: told.get(track)! }))
      const pick = (lead: 'a' | 'b'): Finding[] => each.flatMap(({ track, finding }) => (finding.leads === lead ? [finding] : track.cut.pair ? [flipped(finding)] : []))
      const [best, worst] = [pick('a')[0] ?? null, pick('b').find((finding) => finding.lost) ?? null]
      const final = taken.at(-1)
      const looked = !!final && [...cuts.values()].some((cut) => cut.kind === kind && final.scores.get(cut.id))
      return { best, worst, why: best || worst ? null : looked ? 'close' : 'few' }
    },
    found: tracks.flatMap(({ cut, seen, level }) => (level === 'count' ? [] : [{ id: cut.id, version: cut.version, seen: seen!, level }])),
    steps: new Map(tracks.map((track) => [track.cut.id, track.steps])),
    upTo: last
  }
}

export function findingsOf(table: Table, limits?: Limits, options?: Options): Findings {
  const work = reading(table, limits, options)
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

// ---------------------------------------------------------------- the words

const capital = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1)
/** "Longs work better", "before 10 works better". */
const many = (name: string): boolean => /[a-z]s$/.test(name) ? !/ss$/.test(name) : /^the (?:others|first two)\b|^your first [2-9]/.test(name)
/** "with longs", "on Mondays", "after 10". */
const where = (name: string): string => (/^(?:after|before|from|on|with|without|past|in|later|earlier|back in)\b/.test(name) ? name : /^[A-Z][a-z]+days$/.test(name) ? `on ${name}` : /^\d+(?::\d+)? to /.test(name) ? `from ${name}` : `with ${name}`)

/** The first sentence for "does this or that work better". */
export function verdict(f: Finding): string {
  if (f.leads) {
    const { name } = f[f.leads]
    return f.level === 'holds' ? `${capital(name)} ${many(name) ? 'work' : 'works'} better.` : `${capital(name)}, so far.`
  }
  if (f.why === 'split') return `Fewer wins ${where(f[f.side!].name)}, but more money.`
  return f.why === 'close' ? 'Too close to call.' : ''
}

/** The first sentence for "my best" or "my worst", from `rank`: side `a` is the one meant. */
export function leader(f: Finding): string {
  if (!f.leads || (f.leads === 'b' && !f.lost)) return ''
  return f.level === 'holds' ? `Your ${f.leads === 'a' ? 'best' : 'worst'} is ${f.a.name}.` : `So far, ${f.a.name}.`
}

/** Goes behind a count: `2 of 13 won${soFar(f)}`. */
export const soFar = (f: Finding): string => (f.level === 'early' && f.leads ? ' so far' : '')

/** A pattern he was told that his newer trades take back. */
export const faded = (f: Finding): string => (f.level === 'faded' && f.newer ? `I told you ${f.a.name} looked ${f.side === 'a' ? 'good' : 'bad'}. The last ${f.newer.a.ids.length} say no.` : '')

/** The one caution when the trades are few. */
export const onlySoFar = (n: number): string => `Only ${n} so far.`
export const callsAt = (what: 'best' | 'worst'): string => `I call a ${what} at ${MIN_SAMPLE} trades.`

/** The biggest gain and the biggest loss among some trades or days. Two alike, a best that lost or a worst that gained: none. */
export function one<T>(items: readonly T[], valueOf: (item: T) => number | null): { best: T | null; worst: T | null } {
  const most = (sign: 1 | -1): T | null => {
    let top: T | null = null
    let size = 0
    let alike = false
    for (const item of items) {
      const value = (valueOf(item) ?? 0) * sign
      if (value > size) [top, size, alike] = [item, value, false]
      else if (value > 0 && value === size) alike = true
    }
    return alike ? null : top
  }
  return { best: most(1), worst: most(-1) }
}
export const bestWas = 'Best was'
export const worstWas = 'Worst was'

/** The trades of a side, for its figures. */
export const rowsOf = (side: Side, rows: readonly Observation[]): Observation[] => {
  const ids = new Set(side.ids)
  return rows.filter((row) => ids.has(row.id))
}
