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
 *   tooClose                            what may be said of a kind (`rank`) that was looked at and has no best
 *   caution, onlySoFar, callsAt         the one caution it carries, or few trades do, and what a best needs
 *   one, bestWas, worstWas              one trade or one day out of some: a fact, not a pattern
 */
import { chooseBasis, moneyOf, totals, type Observation } from '../insights/model'
import { MIN_SAMPLE, enoughGroup, wilson } from '../sample'
import { ownCuts, searchCuts, sidesOf, type Cut, type Kind, type Limits } from './cuts'
import { keyOf } from './ledger'
import { SIDE_DAYS, SIDE_MIN, lookAt, scoreBeside, scoresOf, type Look, type Score, type Sides } from './luck'
import type { DayKey } from '@shared/trades/types'
import type { Row, Table } from './table'

export type Level = 'count' | 'early' | 'holds' | 'faded'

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
  /** Side `a` lost money: without that nothing is a worst, and with it nothing is a best. */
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
  /** The same patterns with what his notes prove he had in mind before a trade (table.ts `knownWhen`): each `late`, and their order. */
  knowing(words: Words): Findings
  /** Every cut that was ever early, with the first day it was and its level now: what the ledger keeps. */
  found: Array<{ id: string; version: number; seen: DayKey; level: Level }>
  /** Every level each cut has had, oldest first. */
  steps: ReadonlyMap<string, Step[]>
  /** The last day read; null when there is no trade. */
  upTo: DayKey | null
}

/** The names of the setups he had in mind before a trade, as far as his notes prove it. */
export type Words = (row: Row) => ReadonlySet<string>

/** What Q kept of its patterns (ledger.ts), as far as a level needs it. */
export interface Held {
  /** The last day it had read, the time before. */
  ran: DayKey | null
  /** By id and version (ledger.ts `keyOf`): the day it was first seen, and whether he was told. */
  rows: ReadonlyMap<string, { firstSeen: DayKey; told: boolean }>
}

export interface Options {
  held?: Held
  /** Read as it stood at the end of this day. */
  upTo?: DayKey
}

/** Once in a hundred journals: the luck a pattern may have, in each of the two lists. */
export const GATE = 0.01
/** The newer trades by themselves: a cut nobody had to search for. */
const AGREE = 0.1
/** At a later look, more luck than this in all his trades and Q lets it go. */
const GONE = 0.2
/** A pattern with this share of its trades on one side of a stronger one is that one told again, unless it passes the gate there too. */
const SAME_TRADES = 0.7
/** This share of the trades he asks about may be on neither side of a listed cut, and it is still that cut he asks about: an evening trade is not "after 10" there. */
const ASIDE = 0.1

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
  const side = () => ({ n: 0, decided: 0, wins: 0, made: 0, days: new Set<DayKey>() })
  const [b, a] = [side(), side()]
  for (let i = from; i < to; i++) {
    const at = sides[i]!
    const row = rows[i]!
    if (at < 0 || row.unit === null) continue
    const into = at ? a : b
    into.n++
    into.made += row.unit
    into.days.add(row.day)
    // A share of wins is out of those won or lost, as everywhere he sees one.
    if (row.outcome === 'win' || row.outcome === 'loss') into.decided++
    if (row.outcome === 'win') into.wins++
  }
  return {
    a: a.n,
    b: b.n,
    told: a.n >= SIDE_MIN && b.n >= SIDE_MIN && a.days.size >= SIDE_DAYS && b.days.size >= SIDE_DAYS,
    many: enoughGroup(a.n, a.days.size) && enoughGroup(b.n, b.days.size),
    // Compared in whole numbers: 6 of 9 and 4 of 6 are the same.
    wins: a.decided && b.decided ? way(a.wins * b.decided - b.wins * a.decided) : 0,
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
  /** The first day it was early, and the last time it became so. */
  first: DayKey | null
  seen: DayKey | null
  /** The day after which trades are newer: when it was found, or when it held. */
  since: DayKey | null
  /** It could be looked at the last time. */
  looked: boolean
  steps: Step[]
}

export function* reading(table: Table, limits: Limits = {}, { held, upTo }: Options = {}): Generator<void, Findings, void> {
  const rows = upTo === undefined ? table.rows : table.rows.filter((row) => row.day <= upTo)
  // Only a trade whose result for one contract is known can be weighed; the others count in the figures.
  const weighed = rows.filter((row) => row.unit !== null)
  const last = rows.at(-1)?.day ?? null
  const final = table.rows.at(-1)?.day ?? ''
  const own = ownCuts(limits)
  const cuts = new Map<string, Cut>()
  const sides = new Map<string, Sides>()
  const placedBy = (cut: Cut): Sides => {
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
      const found = scoresOf(look, list.map((cut) => ({ sides: placedBy(cut), across: cut.across })))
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
    // A limit from who knows when may have been picked by looking at these very trades. And a setup that shows
    // up in days Q had read without it comes from words he added since. Only trades still to come count for them.
    return cut.since === null || (cut.tags && held?.ran && day <= held.ran) ? final : day
  }

  const walk = (cut: Cut, at: Sides, scoreAt: (look: Taken) => Score | null): Track => {
    const track: Track = { cut, sides: at, level: 'count', leads: 0, z: 0, first: null, seen: null, since: null, looked: false, steps: [] }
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
      track.first ??= track.seen
      go('early', look.day)
    }
    // Read as of a day before Q found it.
    if (track.seen !== null && track.seen > last!) track.level = 'count'
    return track
  }

  const tracks: Track[] = []
  for (const cut of cuts.values()) {
    if (!taken.some((look) => (look.scores.get(cut.id)?.luck ?? 1) <= GATE)) continue
    // A setup can leave the list of the ones he writes most; it is held to the same bar all the same.
    const beside = (look: Taken): Score | null => (look.scores.has(cut.id) ? look.scores.get(cut.id)! : scoreBeside(look.look, { sides: placedBy(cut), across: cut.across }, look.largest))
    tracks.push(walk(cut, placedBy(cut), beside))
  }
  yield

  const basis = chooseBasis(table.journal, rows.map((row) => row.seen))
  const of = moneyOf(rows.map((row) => row.seen).reverse(), basis)
  const figures = (some: readonly Row[]) => totals(some.map((row) => row.seen), basis, of)
  const made = (some: readonly Row[]): number => figures(some).total ?? 0
  const sideOf = (name: string, some: readonly Row[]): Side => ({ name, ids: some.map((row) => row.id).reverse(), days: new Set(some.map((row) => row.day)).size })

  /** The finding of a cut as his trades stand now, in the names given. */
  const tell = (track: Track, names: readonly [string, string] = [track.cut.a, track.cut.b]): Finding => {
    const { cut } = track
    const on = rows.map(cut.side)
    const placed = (side: boolean | null, from: DayKey = ''): Row[] => rows.filter((row, i) => on[i] === side && row.day > from)
    const [a, b] = [placed(true), placed(false)]
    const now = tally(weighed, track.sides, 0, weighed.length)
    const [shownA, shownB] = [figures(a), figures(b)]
    // The dollars he sees are his size and all his accounts; a word that did not fit them would read as a mistake.
    const shown = shownA.mean === null || shownB.mean === null ? now.money : way(shownA.mean - shownB.mean)
    // Between two looks: newer trades that already say the opposite take the word away before the next look does.
    const turned = track.since === null ? null : tally(weighed, track.sides, through(track.since), weighed.length)
    const against = !!turned?.told && turned.wins === -track.leads && turned.money === -track.leads
    // Only what he was told is taken back, and never one of size: "I told you a bigger size looked bad" says to go bigger.
    const level: Level = track.level === 'faded' ? (held?.rows.get(keyOf(cut))?.told && cut.kind !== 'size' ? 'faded' : 'count') : against ? 'count' : track.level
    const finding: Finding = {
      id: cut.id,
      version: cut.version,
      level,
      own: cut.own,
      a: sideOf(names[0], a),
      b: sideOf(names[1], b),
      apart: cut.tags ? sideOf('no setup written', placed(null)) : null,
      leads: null,
      why: null,
      side: null,
      lost: made(a) < 0,
      late: !!cut.tags,
      seen: level === 'count' ? null : track.seen,
      newer: level === 'count' ? null : { a: sideOf(names[0], placed(true, track.since!)), b: sideOf(names[1], placed(false, track.since!)) }
    }
    if (level === 'faded') return { ...finding, side: track.leads > 0 ? 'a' : 'b' }
    if (level === 'count') {
      const [one, other] = [wilson(shownA.wins, shownA.decided), wilson(shownB.wins, shownB.decided)]
      // A gap so wide that the ranges part, and luck still explains it: not close, and not told either. Only the counts are.
      return { ...finding, why: track.looked && one[0] <= other[1] && other[0] <= one[1] ? 'close' : 'few' }
    }
    if (now.wins && shown && now.wins !== shown) return { ...finding, why: 'split', side: shown > 0 ? 'a' : 'b' }
    if (now.wins !== track.leads || shown !== track.leads || now.money !== track.leads) return { ...finding, why: 'close' }
    return { ...finding, leads: track.leads > 0 ? 'a' : 'b' }
  }
  const rowsAt = ({ ids }: Side): Row[] => {
    const has = new Set(ids)
    return rows.filter((row) => has.has(row.id))
  }
  /** The same finding, with the other side as the one it is about. */
  const turnedRound = (f: Finding): Finding => {
    const other = (side: 'a' | 'b' | null) => (side === null ? null : side === 'a' ? 'b' : 'a')
    return { ...f, a: f.b, b: f.a, leads: other(f.leads), side: other(f.side), lost: made(rowsAt(f.b)) < 0, newer: f.newer && { a: f.newer.b, b: f.newer.a } }
  }

  const strongest = (a: Track, b: Track): number => Number(b.level === 'holds') - Number(a.level === 'holds') || Math.abs(b.z) - Math.abs(a.z) || (a.cut.id < b.cut.id ? -1 : 1)
  const ownFirst = (a: Track, b: Track): number => Number(b.cut.own) - Number(a.cut.own)
  const told = new Map(tracks.filter((track) => track.level !== 'count').map((track) => [track, tell(track)]))
  const alive = [...told.keys()].sort(strongest)
  const at = (track: Track): Finding => told.get(track)!

  /** Whether `weaker` is `stronger` over again: most of its trades sit on one side of it, and it shows nothing of its own there. */
  const same = (stronger: Track, weaker: Track): boolean =>
    [1, 0].some((side) => {
      const inside: number[] = []
      let [mine, there] = [0, 0]
      for (let i = 0; i < weighed.length; i++) {
        if (stronger.sides[i] === side) inside.push(i)
        if (weaker.sides[i] !== 1) continue
        mine++
        if (stronger.sides[i] === side) there++
      }
      if (there < SAME_TRADES * mine) return false
      const score = alone(inside.map((i) => weighed[i]!), Int8Array.from(inside, (i) => weaker.sides[i]!), weaker.cut.across)
      return !score || score.luck > GATE
    })
  /** Whether two groups he asks about are the two sides of a cut. With a setup, trades with nothing written may be among the others. */
  const alike = ({ cut, sides }: Track, on: Sides): boolean => {
    let [placed, aside] = [0, 0]
    for (let i = 0; i < on.length; i++) {
      if (sides[i]! >= 0) {
        if (on[i] !== sides[i]) return false
        placed++
      } else if (on[i] === 1 || (on[i] === 0 && !cut.tags)) aside++
    }
    return placed > 0 && aside <= ASIDE * (placed + aside)
  }
  /** Size is his call: that a bigger one went better is never brought up. */
  const tellable = (track: Track): boolean => (track.cut.kind === 'size' ? at(track).leads === 'b' : at(track).leads !== null || at(track).why === 'split')
  const kept: Track[] = []
  for (const track of alive.filter(tellable).sort(ownFirst)) if (!kept.some((stronger) => same(stronger, track))) kept.push(track)
  const takenBack = alive.filter((track) => at(track).level === 'faded')
  yield

  const findings = (words: Words | null): Findings => {
    /** Whether the words a pattern rests on were mostly written once the trades were over. */
    const written = new Map<Track, boolean>()
    const late = (track: Track): boolean => {
      const { tags } = track.cut
      if (!tags || !words) return !!tags
      if (!written.has(track)) {
        const names = tags.map((tag) => table.names.get(tag) ?? '')
        const on = rows.filter((row) => track.cut.side(row))
        written.set(track, on.filter((row) => names.every((name) => words(row).has(name))).length * 2 < on.length)
      }
      return written.get(track)!
    }
    const known = (track: Track, finding: Finding): Finding => ({ ...finding, late: late(track) })
    return {
      list: [...[...kept].sort((a, b) => ownFirst(a, b) || Number(late(a)) - Number(late(b))), ...takenBack].map((track) => known(track, at(track))),
      weigh(first, second, names) {
        const [a, b] = [new Set(first), new Set(second)]
        const asked = (row: Row): boolean | null => (a.has(row.id) === b.has(row.id) ? null : a.has(row.id))
        const on = sidesOf({ side: asked }, weighed)
        const turned = on.map((side) => (side < 0 ? side : 1 - side))
        // The same question as one of the lists': the same answer.
        const others = own.filter((cut) => !tracks.some((track) => track.cut === cut)).map((cut) => walk(cut, placedBy(cut), (look) => look.scores.get(cut.id) ?? null))
        for (const track of [...tracks, ...others]) {
          if (alike(track, on)) return known(track, tell(track, names))
          if (alike(track, turned)) return known(track, turnedRound(tell(track, [names[1], names[0]])))
        }
        const cut: Cut = { id: 'asked', version: 1, own: false, kind: 'side', a: names[0], b: names[1], side: asked }
        return tell(walk(cut, on, (look) => scoreBeside(look.look, { sides: on }, look.largest)))
      },
      rank(kind) {
        const of = alive.filter((track) => track.cut.kind === kind && at(track).leads !== null)
        const led = (side: 'a' | 'b'): Finding[] => of.flatMap((track) => (at(track).leads === side ? [known(track, at(track))] : track.cut.pair ? [known(track, turnedRound(at(track)))] : []))
        const best = led('a').find((finding) => made(rowsAt(finding.a)) > 0) ?? null
        const worst = led('b').find((finding) => finding.lost) ?? null
        const looked = [...cuts.values()].some((cut) => cut.kind === kind && taken.at(-1)?.scores.get(cut.id))
        return { best, worst, why: best || worst ? null : looked ? 'close' : 'few' }
      },
      knowing: findings,
      found: tracks.flatMap(({ cut, first, level }) => (first === null ? [] : [{ id: cut.id, version: cut.version, seen: first, level }])),
      steps: new Map(tracks.map((track) => [track.cut.id, track.steps])),
      upTo: last
    }
  }
  return findings(null)
}

export function findingsOf(table: Table, limits?: Limits, options?: Options): Findings {
  const work = reading(table, limits, options)
  for (;;) {
    const step = work.next()
    if (step.done) return step.value
  }
}

// ---------------------------------------------------------------- the words

/** As it starts a sentence. */
export const capital = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1)
/** "Longs work better", "before 10 works better". */
const many = (name: string): boolean => /^(?:the others|the first two|trades|your first [2-9])\b/.test(name) || (/[A-Za-z]s$/.test(name) && !/(?:ss|us|is|ias|udas)$/.test(name))
const WEEKDAY = /^(?:Mon|Tues|Wednes|Thurs|Fri)days$/
/** The little word a name takes behind "fewer wins"; none when it brings its own ("after 10", "waiting longer after a loss"). */
const LITTLE: ReadonlyArray<readonly [name: RegExp, word: string]> = [
  [/^(?:after|before|past|from|on|in|with|without|this|last|yesterday|today|not)\b|^(?!(?:morning|evening|opening|closing)\b)[a-z]+ing\b/, ''],
  [/^\d+(?::\d\d)? to \d/, 'from '],
  [/hours$|^(?:Eval|Funded)$/, 'in '],
  [/days$|^(?:the (?:first|second|others)|later ones|trades|your (?:first|other later))\b/, 'on ']
]
/** "with longs", "on Mondays", "after 10". */
const where = (name: string): string => (LITTLE.find(([is]) => is.test(name))?.[1] ?? 'with ') + name

/** Q's own cut by size (cuts.ts). His size is his call: its counts may be told, never that one does better. */
const bySize = (f: Finding): boolean => f.id.startsWith('bigger:')

/** The first sentence for "does this or that work better". */
export function verdict(f: Finding): string {
  if (bySize(f)) return ''
  if (f.leads) {
    const { name } = f[f.leads]
    return f.level === 'holds' ? `${capital(name)} ${many(name) ? 'work' : 'works'} better.` : `${capital(name)}, so far.`
  }
  if (f.why === 'split') return `Fewer wins ${where(f[f.side!].name)}, but more money.`
  return f.why === 'close' ? tooClose : ''
}
/** For "my best" when it was looked at and nothing stood out (`rank`, why: close). */
export const tooClose = 'Too close to call.'

/** The first sentence for "my best" or "my worst", from `rank`: side `a` is the one meant. */
export function leader(f: Finding): string {
  if (!f.leads || f.lost !== (f.leads === 'b') || bySize(f)) return ''
  const { name } = f.a
  return f.level === 'holds' ? `Your ${f.leads === 'a' ? 'best' : 'worst'} is ${WEEKDAY.test(name) ? name.slice(0, -1) : name}.` : `So far, ${name}.`
}

/** Goes behind a count: `2 of 13 won${soFar(f)}`. */
export const soFar = (f: Finding): string => (f.level === 'early' && f.leads ? ' so far' : '')

/** A pattern he was told that his newer trades take back. */
export const faded = (f: Finding): string => (f.level === 'faded' && f.newer ? `I told you ${f.a.name} looked ${f.side === 'a' ? 'good' : 'bad'}. The last ${f.newer.a.ids.length} say no.` : '')

/** The one caution of a pattern Q picked by itself; none for his own limits, nor for one that newer trades confirmed. */
export const caution = (f: Finding): string => (f.own || f.level === 'count' ? '' : f.late ? 'You write setups at night, so losers get written up less.' : f.level === 'early' ? 'Found by looking back.' : '')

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
